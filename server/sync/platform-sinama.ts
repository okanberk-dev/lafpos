import { eq } from 'drizzle-orm';
import { PLATFORM_LABEL, type PlatformMode } from '@shared/platforms';
import { PANEL_ADI, PANEL_PLATFORMLARI, PANEL_SURUMU, type PanelGorunumu, type PanelPlatform, type PanelSonuc, pdurumOgesi, type SinamaSonucu } from '@shared/platform-panel';
import { type DB, db, schema, type Tx, tx } from '../db/client';
import { PlatformHttpError, transientError } from '../delivery/adapter';
import { adapterFor } from '../delivery/registry';
import { GetirHttpError } from '../delivery/getir';
import { YemeksepetiKayitError, YemeksepetiMerkezError } from '../delivery/yemeksepeti';
import { platformSettings, setPlatformModeBySystem } from '../delivery/service';
import { env } from '../env';
import { Effects } from '../lib/effects';
import { cloudKeys, currentSube, panelParmakIzleri } from '../lib/platform-anahtar';
import { kasaSubesi } from '../lib/sube';

/**
 * Asil yönetim panelinden gelen paket servis anahtarlarının bağlantı sınaması ve kendiliğinden açma (29 Kasım 2026;
 * sözleşme docs/03-ENTEGRASYON.md §4b "Paket servis bağlantıları", anlatım docs/PAKET-PLATFORMLARI.md).
 *
 * - **Sınama:** platformun değerleri panelden ilk kez gelince ya da değişince (parmak izi değişti) kasa platforma tek,
 *   yan etkisiz istek atar (`PlatformAdapter.probe`): Trendyol Go'da yoklamanın ilk isteği (yeni paketlerin listesi, tek
 *   sayfa; yalnız okur), Yemeksepeti'nde middleware'e giriş (jeton alır; siparişe ve gelen kutusuna dokunmaz). Sonuç
 *   sabit bir koddur (`SinamaSonucu`); platformun hata metni saklanmaz, günlüğe yazılmaz.
 * - **Kendiliğinden açma:** sınama geçti, panelin "Anahtar gelince platformu kendiliğinden aç" işareti açık ve platform
 *   Kapalı ise mod Canlı olur (`setPlatformModeBySystem`: elle geçişin koşulları, denetim kaydı ve olay aynı işlemde).
 *   Karar parmak izi başına **bir kez** verilir (`karar`): sahip sonra kasada kapatırsa aynı değerlerle yeniden açılmaz.
 *   Deneme modundaki ya da zaten Canlı olan platformun modu değişmez; sonuç yine raporlanır.
 * - **Yeniden deneme:** yalnız `ag` (ulaşılamadı) ve yarım kalmış `bekliyor` her bağlantı turunda (10 dk) yeniden
 *   sınanır; `yetki`, `eksik` ve `hata` yeni değer gelene ya da "Panelden şimdi al"a basılana dek sınanmaz.
 * - **Bütçe (AGENTS kural 6):** yeni düzenli istek yok. Sınama 10 dakikalık bağlantı turuna bağlıdır, arka planda koşar
 *   (zaman aşımı 5 sn); hata yutulur ve duruma yazılır. Satış ve gün sonu bu yoldan geçmez.
 *
 * Durum `sync_state`'te (`platform.panel`) ve değersizdir: parmak izi (tuzlu özet), sonuç kodu, zaman, iki işaret.
 */
const ANAHTAR = 'platform.panel';
export const SINAMA_ZAMAN_ASIMI_MS = 5_000;

interface PlatformKaydi {
  /** Platformun panelden gelen değerlerinin parmak izi (server/lib/platform-anahtar.ts `panelParmakIzleri`) */
  iz: string;
  sonuc: SinamaSonucu;
  /** Son sınamanın anı */
  at: number | null;
  /** Bu değerlerle kendiliğinden açma kararı verildi (açıldı ya da açılmadı): bir daha verilmez */
  karar: boolean;
  /** Sınama geçtikten sonra platform Canlı görüldü: sonradan Kapalı ise sahip kasada kapatmıştır (`elle`) */
  canli: boolean;
}

interface PanelKaydi {
  otomatik: boolean;
  platformlar: Partial<Record<PanelPlatform, PlatformKaydi>>;
}

function oku(t: Tx | DB = db): PanelKaydi {
  const v = t.select().from(schema.syncState).where(eq(schema.syncState.key, ANAHTAR)).get()?.value as Partial<PanelKaydi> | undefined;
  return { otomatik: v?.otomatik === true, platformlar: { ...(v?.platformlar ?? {}) } };
}

function yaz(t: Tx | DB, k: PanelKaydi) {
  const now = Date.now();
  t.insert(schema.syncState)
    .values({ key: ANAHTAR, value: k, updatedAt: now })
    .onConflictDoUpdate({ target: schema.syncState.key, set: { value: k, updatedAt: now } })
    .run();
}

/** Ekranlar yenilensin: Yönetim › Paket platformları (`['platforms']`) ve sipariş şeridi */
function duyur(fx = new Effects()) {
  fx.emit({ topic: 'delivery', kind: 'platform.live' });
  fx.flush();
}

/**
 * Panelin son yanıtındaki işaret (`platform.otomatik`; alan yoksa false: eski panel, mod değişmez). Yalnız geçerli ve bu
 * şubenin olan yanıtta yazılır (server/sync/platform-anahtar.ts `applyPanelKeys`)
 */
export function panelOtomatikYaz(otomatik: boolean) {
  const k = oku();
  if (k.otomatik === otomatik) return;
  yaz(db, { ...k, otomatik });
}

/**
 * Platformun değerleri panelden silindi (`applyPanelKeys`'in işleminin içinde): sınama durumu bırakılır; kalan değerlerle
 * (AsilPOS Uzaktan ya da yerel) bağlantı tanımlı değilse ve platform Canlı ise Kapalı yapılır. Değerler yeniden gelirse
 * ilk kez gelmiş sayılır
 */
export function panelSilindi(t: Tx, fx: Effects, platform: PanelPlatform) {
  const k = oku(t);
  if (k.platformlar[platform]) {
    delete k.platformlar[platform];
    yaz(t, k);
  }
  if (platformSettings()[platform].mode === 'canli' && !adapterFor(platform)?.configured()) {
    setPlatformModeBySystem(t, fx, platform, 'kapali', `anahtarlar ${PANEL_ADI}nden silindi`, PANEL_ADI);
  }
}

/** Platformun yanıtı → sabit sonuç kodu (hata metni hiçbir yere taşınmaz) */
export function sinamaKodu(e: unknown): Exclude<SinamaSonucu, 'ok' | 'bekliyor' | 'eksik'> {
  if (e instanceof YemeksepetiMerkezError) return 'merkez';
  if (e instanceof YemeksepetiKayitError) return 'kayit';
  // Getir girişinde tanınmayan uygulama anahtarı (73) ya da restoran (92): bilgiler kabul edilmedi
  if (e instanceof GetirHttpError && e.auth && (e.code === 73 || e.code === 92)) return 'yetki';
  if (!(e instanceof PlatformHttpError)) return 'hata';
  if (e.status === 401 || e.status === 403) return 'yetki';
  // Geçici hata (`transientError`): 0 bağlantı kurulamadı ya da yanıt gelmedi; 408 ve 5xx platform ayakta değil; 429
  // istek sınırı (yoklama da aynı kimlikle soruyor). Sonraki turda (10 dk) yeniden denenir. Hiç çıkmayan istek (ayar
  // hatası) geçici değildir: değerler değişmeden yeniden sınanmaz
  if (transientError(e)) return 'ag';
  return 'hata';
}

/** Bir platformu sınar: bağdaştırıcı tanımlı değilse istek atılmaz (`eksik`) */
export async function platformuSina(platform: PanelPlatform): Promise<Exclude<SinamaSonucu, 'bekliyor'>> {
  const a = adapterFor(platform);
  if (!a?.configured()) return 'eksik';
  if (!a.probe) return 'hata';
  try {
    await a.probe(SINAMA_ZAMAN_ASIMI_MS);
    return 'ok';
  } catch (e) {
    return sinamaKodu(e);
  }
}

const SONUC_METNI: Record<Exclude<SinamaSonucu, 'bekliyor'>, string> = {
  ok: 'platform bilgileri kabul etti',
  yetki: 'platform bilgileri kabul etmedi',
  ag: 'platforma ulaşılamadı, yeniden denenecek',
  eksik: 'zorunlu bilgi eksik',
  hata: 'platform beklenmeyen bir yanıt verdi',
  merkez: 'entegratör bilgileri AsilPOS Uzaktan’da tanımlı değil',
  kayit: 'POS kimliği başka şubeye kayıtlı',
};

/**
 * Sınamanın sonucunu yazar ve gerekiyorsa platformu açar; tek veritabanı işlemi. Sınama sürerken değer değiştiyse ya da
 * panelden silindiyse (parmak izi artık bu değil) sonuç eski değerlerindir, yazılmaz
 */
function sonucuIsle(platform: PanelPlatform, iz: string, sonuc: Exclude<SinamaSonucu, 'bekliyor'>, at: number) {
  // Eldeki değerler artık bunlar değil (sınama sürerken yenisi geldi ya da silindi): yenisini sonraki tur sınar
  if (panelParmakIzleri()[platform] !== iz) return;
  const fx = new Effects();
  const yazildi = tx((t) => {
    const k = oku(t);
    const s = k.platformlar[platform];
    if (!s || s.iz !== iz) return false;
    const mod = platformSettings()[platform].mode;
    const next: PlatformKaydi = { ...s, sonuc, at };
    if (sonuc === 'ok') {
      if (!s.karar) {
        next.karar = true;
        if (k.otomatik && mod === 'kapali' && setPlatformModeBySystem(t, fx, platform, 'canli', `${PANEL_ADI}nden anahtar geldi, bağlantı sınandı`, PANEL_ADI)) next.canli = true;
      }
      if (mod === 'canli') next.canli = true;
    }
    k.platformlar[platform] = next;
    yaz(t, k);
    // Sonuç değişince bir satır (her 10 dakikalık yeniden denemede değil); sahibin düzeltmesi gerekenler uyarı
    if (sonuc !== s.sonuc) {
      fx.audit(t, {
        action: 'ayar.platform-sinama',
        severity: sonuc === 'yetki' || sonuc === 'eksik' || sonuc === 'hata' || sonuc === 'kayit' ? 'uyari' : 'info',
        entity: 'platform',
        entityId: platform,
        message: `${PLATFORM_LABEL[platform]} bağlantısı sınandı: ${SONUC_METNI[sonuc]}`,
        data: { sonuc, kaynak: PANEL_ADI },
      });
    }
    return true;
  });
  if (yazildi) duyur(fx);
}

let suren: Promise<void> | null = null;

/**
 * Bir sınama turu (bağlantı turunun ardından; "Panelden şimdi al"da `zorla`): değerleri panelden gelen her platform için
 * parmak izine bakar, gerekenleri sınar. Üst üste binmez: süren tur biter, sonra yenisi koşar. Hata fırlatmaz
 */
export async function panelSinamaTuru(opts: { zorla?: boolean; now?: number } = {}): Promise<void> {
  while (suren) await suren;
  suren = tur(opts)
    .catch(() => {
      // Hata nesnesi günlüğe yazılmaz (yanıt parçası taşıyabilir); durum bir sonraki turda düzelir
      console.error('[platform] bağlantı sınaması tamamlanamadı');
    })
    .finally(() => {
      suren = null;
    });
  return suren;
}

async function tur(opts: { zorla?: boolean; now?: number }) {
  const izler = panelParmakIzleri();
  const sinanacak: [PanelPlatform, string][] = [];
  const degisti = tx((t) => {
    const k = oku(t);
    const modlar = platformSettings();
    let changed = false;
    for (const p of PANEL_PLATFORMLARI) {
      const iz = izler[p];
      const s = k.platformlar[p];
      if (!iz) {
        // Değerler artık panelden gelmiyor (şube değişti, yerel kopya silindi): durum bırakılır
        if (s) {
          delete k.platformlar[p];
          changed = true;
        }
        continue;
      }
      if (!s || s.iz !== iz) {
        // İlk kez geldi ya da değişti: yeni deneme
        k.platformlar[p] = { iz, sonuc: 'bekliyor', at: null, karar: false, canli: false };
        changed = true;
        sinanacak.push([p, iz]);
        continue;
      }
      if (s.sonuc === 'ok' && !s.canli && modlar[p].mode === 'canli') {
        k.platformlar[p] = { ...s, canli: true };
        changed = true;
      }
      // `merkez`: entegratörün bilgileri Uzaktan'a girilince sahip bir şey yapmadan sınama geçsin diye her turda yeniden
      if (opts.zorla || s.sonuc === 'ag' || s.sonuc === 'bekliyor' || s.sonuc === 'merkez') sinanacak.push([p, iz]);
    }
    if (changed) yaz(t, k);
    return changed;
  });
  if (degisti) duyur();
  await Promise.all(
    sinanacak.map(async ([p, iz]) => {
      const sonuc = await platformuSina(p);
      sonucuIsle(p, iz, sonuc, opts.now ?? Date.now());
    }),
  );
}

/** Kasa panele bağlı mı: lafmaliyet adresi ve anahtarı tanımlı, şube seçili (bağlantı sorusunun ön koşulları) */
export const panelBagli = () => !!env.lafmaliyetUrl && env.lafmaliyetToken.length >= 32 && !!kasaSubesi();

/** Platformun raporlanan sonucu: sınama geçmiş ve Canlı görülmüş platform şimdi Kapalı ise `elle` */
function raporSonucu(s: PlatformKaydi, mod: PlatformMode): PanelSonuc {
  return s.sonuc === 'ok' && s.canli && mod === 'kapali' ? 'elle' : s.sonuc;
}

/** Değerleri panelden gelen platformların durumu; henüz tura girmemiş (yeni gelmiş) platform `bekliyor` */
function durumlar(): { platform: PanelPlatform; mod: PlatformMode; sonuc: PanelSonuc; at: number | null }[] {
  const izler = panelParmakIzleri();
  const k = oku();
  const modlar = platformSettings();
  const out: ReturnType<typeof durumlar> = [];
  for (const p of PANEL_PLATFORMLARI) {
    const iz = izler[p];
    if (!iz) continue;
    const s = k.platformlar[p];
    const mod = modlar[p].mode;
    // Kayıt başka değerlerin (parmak izi tutmuyor): bu değerler henüz sınanmadı
    if (!s || s.iz !== iz) out.push({ platform: p, mod, sonuc: 'bekliyor', at: null });
    else out.push({ platform: p, mod, sonuc: raporSonucu(s, mod), at: s.at });
  }
  return out;
}

/**
 * Bağlantı sorusuna eklenecek rapor (`psurum`, `pdurum`): kasanın uyguladığı panel sürümü ve platform başına
 * `<platform>:<mod>:<sonuc>`. Kasa panelden değer almadıysa ikisi de yok (eski panel bu alanları hiç görmez). Yalnız
 * sabit kodlar: değer, anahtar ya da serbest metin girmez
 */
export function panelRaporu(): { psurum?: string; pdurum?: string } {
  const panel = cloudKeys().panel;
  const sube = currentSube();
  if (!panel || !sube || panel.sube !== sube || !PANEL_SURUMU.test(panel.surum)) return {};
  const pdurum = durumlar()
    .map((d) => pdurumOgesi(d.platform, d.mod, d.sonuc))
    .join(',');
  return { psurum: panel.surum, ...(pdurum ? { pdurum } : {}) };
}

/** Kasadaki görünüm: Yönetim › Paket platformları ve Bağlantı bilgileri (değersiz) */
export function panelGorunumu(): PanelGorunumu {
  const platformlar: PanelGorunumu['platformlar'] = {};
  for (const d of durumlar()) platformlar[d.platform] = { mod: d.mod, sonuc: d.sonuc, at: d.at };
  return { bagli: panelBagli(), otomatik: oku().otomatik, platformlar };
}
