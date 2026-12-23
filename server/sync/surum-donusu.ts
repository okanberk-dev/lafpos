import { eq, sql } from 'drizzle-orm';
import { MENU_KIP_SEVIYESI } from '@shared/panel-menu';
import { ALAN_ADI } from '@shared/eski-adlar';
import { posEnv } from '@shared/pos-env';
import {
  DONUS_NEDENI_EN_COK,
  type DonusDenetimi,
  donusDenetimleri,
  donusEngeli,
  kalmaEngeli,
  type Sabitleme,
  type SurumKaydi,
  type SurumListesi,
  surumAdi,
  surumListesiOku,
} from '@shared/surum-donusu';
import { db, schema } from '../db/client';
import { type AuditEntry, Effects } from '../lib/effects';
import { HttpError } from '../lib/http';
import { ortakAnahtarVar, subeAnahtari } from '../lib/kafe-anahtari';
import { kasaProfilSeviyesi } from '../lib/profil';
import { getSyncState, setSyncState } from '../lib/settings';
import { clearSabit, installedVersion, readSabit, readUpdateStatus, writeSabit, writeUpdateRequest } from '../lib/surum';
import { pavoEodRunning } from '../okc/providers/pavo';
import { getOpenDay } from '../services/orders';
import { panelMenuGerekenKipler } from './panel-menu';
import { underBekci } from './yedek';

/**
 * Önceki sürüme bilinçli dönüş, kasa tarafı (GERİ1; docs/03-ENTEGRASYON.md §4g). Kasada Yönetim › Ayarlar ve yedek › Sürüm
 * ve güncelleme'deki "Önceki sürüme dön" ve AsilPOS Uzaktan'ın `surum.donus` komutu (server/sync/kontrol.ts aynı uca gelir)
 * buradan geçer: denetimler (shared/surum-donusu.ts), dönüşten önce adlı yedek (var olan yedek yolu), sabitleme, denetim
 * kaydı ve güncelleyiciye istek (guncelle.mjs `rollback`).
 *
 * Merkez'e bağlı kasada istek ancak Merkez sabitlemeyi aldıktan sonra yazılır: dönülen eski sürüm sabitlemeyi bilmez,
 * onu Merkez'in hedefi tutar (nabız yanıtı `sabit` alanında sabitlemeyi geri söyler). Bu bekleme `guncelleme.donus`
 * kaydındadır; nabız onaylayınca `donusIsteginiYaz` isteği yazar (yeni düzenli istek yok: kasadaki düğme bir nabzı
 * öne alır, Uzaktan komutundan sonra zaten ek nabız atılır). 30 dakikada onaylanmazsa dönüş bırakılır, sabitleme kalkar.
 */
const BEKLEYEN = 'guncelleme.donus';
const BEKLEME_MS = 30 * 60_000;
const LISTE_ONBELLEK_MS = 60_000;
/** Dönüşün denetim kaydına yazılan sonucu (başarısız ya da reddedilen dönüş sunucu yeniden açılınca bir kez kayda düşer) */
const KAYITLI_SONUC = 'guncelleme.donus.kayit';

interface BekleyenDonus {
  build: number;
  surum: string;
  /** Sabitlemenin anı: Merkez'in onayı bu anla eşleşir */
  sabitAt: number;
  at: number;
}

/** Kanalın sürüm listesinin adresi: kurulumun kanalı (ASILPOS_GUNCELLEME_KANAL'ın ilki), yoksa sitenin kanalı */
export function surumListesiAdresi(vars: Record<string, string | undefined> = process.env): string {
  const ilk = String(posEnv(vars, 'GUNCELLEME_KANAL') ?? '')
    .split(',')
    .map((s) => s.trim())
    .find((s) => {
      try {
        const u = new URL(s);
        return u.protocol === 'https:' || (u.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname));
      } catch {
        return false;
      }
    });
  return new URL('surumler.json', ilk ?? `https://${ALAN_ADI}/guncelleme/surum.json`).href;
}

let onbellek: { at: number; liste: SurumListesi } | null = null;

/** Kanalın sürüm listesi (yalnız ekran açılınca ve dönüşte okunur; bir dakika bellekte). Okunamazsa 503 */
export async function surumListesi(now = Date.now(), fetchImpl: typeof fetch = globalThis.fetch): Promise<SurumListesi> {
  if (onbellek && now - onbellek.at < LISTE_ONBELLEK_MS) return onbellek.liste;
  let liste: SurumListesi | null = null;
  try {
    const res = await fetchImpl(surumListesiAdresi(), { signal: AbortSignal.timeout(10_000), headers: { 'user-agent': 'AsilPOS-surumler' } });
    liste = res.ok ? surumListesiOku(await res.json()) : null;
  } catch {
    liste = null;
  }
  if (!liste) throw new HttpError(503, 'Güncelleme kanalının sürüm listesi okunamadı (internet yok olabilir); biraz sonra yeniden deneyin', 'internet');
  onbellek = { at: now, liste };
  return liste;
}

/** Testler: listenin önbelleği */
export function surumListesiniUnut() {
  onbellek = null;
}

/** Veritabanına uygulanmış son göç (drizzle `__drizzle_migrations.created_at`); okunamazsa null */
export function dbGocSonu(): number | null {
  try {
    const r = db.get<{ m: number | string | null }>(sql`SELECT max(created_at) AS m FROM __drizzle_migrations`);
    const m = Number(r?.m);
    return Number.isSafeInteger(m) && m > 0 ? m : null;
  } catch {
    return null;
  }
}

/** Kasanın dönüş durumu (denetimlerin girdisi) */
export function donusKasasi(merkez: boolean) {
  return {
    build: installedVersion().build,
    gunAcik: !!getOpenDay(db),
    gocSon: dbGocSonu(),
    gerekenKipler: panelMenuGerekenKipler(),
    menuKipSeviyesi: MENU_KIP_SEVIYESI,
    // Şube profili (KP-4): varsayılan değilse bu derlemenin profil seviyesi, yoksa 0 (hiçbir sürüm engellenmez)
    profilSeviyesi: kasaProfilSeviyesi(),
    // Yalnız şube anahtarıyla çalışan kasa onu tek başına bilmeyen sürüme dönmez
    ...(!ortakAnahtarVar() && subeAnahtari() ? { yalnizSubeAnahtari: true } : {}),
    merkez,
  };
}

export interface DonusSecenegi extends SurumKaydi {
  denetimler: DonusDenetimi[];
  /** İlk geçmeyen denetim; null: dönülebilir */
  engel: string | null;
  kurulu: boolean;
  /** "Bu sürümde kalsın"ın nedeni (shared/surum-donusu.ts kalmaEngeli); null: sabitlenebilir */
  kalEngel: string | null;
}

/** Ekranın listesi: kanalın sürümleri, her biri için denetimler (kurulu ve daha yeni sürümler de görünür, düğmesiz) */
export async function donusSecenekleri(merkez: boolean, now = Date.now()) {
  const liste = await surumListesi(now);
  // Süresi dolmuş bekleme "bekliyor" görünmesin (düğmeler kapalı kalırdı): bırakılır, sabitleme kalkar
  bekleyenDonusuBirak(now);
  const kasa = donusKasasi(merkez);
  const surumler: DonusSecenegi[] = liste.surumler.map((s) => {
    const denetimler = donusDenetimleri(s, kasa, liste.gocler);
    return { ...s, denetimler, engel: donusEngeli(denetimler), kurulu: s.build === kasa.build, kalEngel: kalmaEngeli(s, kasa) };
  });
  return { surumler, kurulu: installedVersion(), sabit: readSabit(), bekleyen: getSyncState<BekleyenDonus>(BEKLEYEN) ?? null, gunAcik: kasa.gunAcik };
}

function kayit(e: AuditEntry) {
  const fx = new Effects();
  fx.audit(db, e);
  fx.flush();
}

function bekleyen(): BekleyenDonus | null {
  return getSyncState<BekleyenDonus>(BEKLEYEN) ?? null;
}
const bekleyeniSil = () => db.delete(schema.syncState).where(eq(schema.syncState.key, BEKLEYEN)).run();

/**
 * Merkez'in onayını 30 dakikada almayan dönüş bırakılır: bekleme silinir, dönüşün sabitlemesi kalkar, kayda yazılır.
 * Nabzın başarısına bağlı değildir (internet yokken de çalışır): dakikalık tik (server/jobs.ts), nabızdan önce ve sonra,
 * ekranın listesi ve açılış çağırır; Merkez'in geç gelen onayı süresi dolmuş dönüşü başlatmaz. Kasanın saati geri
 * alındıysa (bekleme ileride görünür) de süre dolmuş sayılır. Dönüş: bırakıldı mı
 */
export function bekleyenDonusuBirak(now = Date.now()): boolean {
  const b = bekleyen();
  if (!b || Math.abs(now - b.at) < BEKLEME_MS) return false;
  bekleyeniSil();
  const s = readSabit();
  const sabitKalkti = !!s && s.at === b.sabitAt;
  if (sabitKalkti) clearSabit();
  kayit({
    action: 'guncelleme',
    entity: 'surum',
    message: `Önceki sürüme dönüş (${surumAdi(b)}) başlamadı: Merkez sabitlemeyi 30 dakikada almadı (internet yok olabilir)${sabitKalkti ? '; sabitleme kaldırıldı' : ''}`,
  });
  new Effects().emit({ topic: 'settings', kind: 'guncelleme', message: 'Önceki sürüme dönüş başlamadı' }).flush();
  return true;
}

export interface DonusIstegi {
  build: number;
  neden: string;
  kim: string;
  userId: string;
  /** Kasa Merkez'e bağlı mı: bağlıysa istek Merkez sabitlemeyi onaylayınca yazılır */
  merkez: boolean;
  /** Uzaktan'dan (komut): yedeğin adında ve kayıtta */
  uzaktan?: boolean;
}

/**
 * Önceki sürüme dönüşü başlatır: denetimler (kanalın listesi, gün, veritabanı, menü kipi, şube profili, sabitleme), adlı yedek
 * (alınamazsa dönülmez), sabitleme, denetim kaydı; Merkez'e bağlı değilse güncelleyiciye istek hemen, bağlıysa Merkez
 * sabitlemeyi onaylayınca. Reddedilirse HttpError (nedeniyle). Dönüş: istek yazıldı mı
 */
export async function onceSurumeDon(r: DonusIstegi, now = Date.now()): Promise<{ istendi: boolean; hedef: SurumKaydi; yedek: string }> {
  if (!underBekci()) throw new HttpError(409, 'Önceki sürüme dönüş yalnız Windows kurulumunda yapılır; bu sunucu elle güncellenir', 'not_installed');
  const neden = r.neden.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, DONUS_NEDENI_EN_COK);
  if (!neden) throw new HttpError(400, 'Dönüşün nedenini yazın', 'bad_body', { kural: 'donusNedeni' });
  bekleyenDonusuBirak(now);
  const b = bekleyen();
  if (b) throw new HttpError(409, `${surumAdi(b)} sürümüne dönüş zaten bekliyor`, 'donus_bekliyor');
  const durum = readUpdateStatus();
  if (durum?.durum === 'indiriliyor' || durum?.durum === 'kuruluyor') throw new HttpError(409, 'Güncelleyici şu an bir sürüm indiriyor ya da kuruyor; bitince yeniden deneyin', 'busy');
  const liste = await surumListesi(now);
  const hedef = liste.surumler.find((s) => s.build === r.build);
  if (!hedef) throw new HttpError(404, 'Bu sürüm güncelleme kanalının listesinde yok (son 10 sürüm tutulur)', 'not_found');
  const denetimler = donusDenetimleri(hedef, donusKasasi(r.merkez), liste.gocler);
  const engel = donusEngeli(denetimler);
  if (engel) throw new HttpError(409, engel, `donus_${denetimler.find((d) => !d.tamam)!.kod}`);
  if (pavoEodRunning()) throw new HttpError(409, 'Cihazda banka gün sonu sürüyor; birkaç dakika sonra yeniden deneyin', 'eod');
  // Dönüşten önce adlı yedek (var olan yedek yolu: Yönetim › Yedekler'de görünür, oradan geri yüklenir)
  let yedek: string;
  try {
    yedek = await (await import('../jobs')).backupNamed('surum-donusu-oncesi');
  } catch (e) {
    throw new HttpError(409, `Yedek alınamadı, dönülmedi: ${e instanceof Error ? e.message : String(e)}`, 'donus_yedek');
  }
  const sabit: Sabitleme = { build: hedef.build, surum: hedef.surum, at: now, kim: r.kim, neden, donus: true };
  writeSabit(sabit);
  const yedekAdi = yedek.split(/[\\/]/).pop() ?? yedek;
  const fx = new Effects();
  fx.audit(db, {
    userId: r.userId,
    action: 'guncelleme',
    entity: 'surum',
    message: `Önceki sürüme dönüş: ${surumAdi(hedef)}, isteyen ${r.kim}${r.uzaktan ? ' (AsilPOS Uzaktan)' : ''}. Neden: ${neden}. Yedek: ${yedekAdi}. Sürüm sabitlendi`,
    data: { build: hedef.build, surum: hedef.surum, kurulu: installedVersion().build, neden, yedek: yedekAdi, uzaktan: !!r.uzaktan },
  });
  fx.emit({ topic: 'settings', kind: 'guncelleme', message: 'Önceki sürüme dönülüyor', byUserId: r.userId });
  fx.flush();
  if (!r.merkez) {
    writeUpdateRequest({ at: now, by: 'donus', simdi: false, donus: { build: hedef.build, surum: hedef.surum } });
    return { istendi: true, hedef, yedek: yedekAdi };
  }
  setSyncState(BEKLEYEN, { build: hedef.build, surum: hedef.surum, sabitAt: sabit.at, at: now } satisfies BekleyenDonus);
  return { istendi: false, hedef, yedek: yedekAdi };
}

/**
 * Merkez nabzının yanıtından sonra (server/sync/merkez.ts): Uzaktan sabitlemeyi kaldırdıysa (`sabitKaldirildi` bu
 * sabitlemenin anı) kasada da kalkar; bekleyen dönüş varsa ve Merkez sabitlemeyi aldıysa güncelleyiciye istek yazılır,
 * 30 dakikada alınmadıysa (onay gelse de) dönüş bırakılır. Dönüş: istek yazıldı mı
 */
export function nabizSonrasi(yanit: { sabit: { build: number; at: number } | null; sabitKaldirildi: number | null } | null, now = Date.now()): boolean {
  const s = readSabit();
  if (s && yanit?.sabitKaldirildi != null && yanit.sabitKaldirildi === s.at) {
    clearSabit();
    bekleyeniSil();
    kayit({ action: 'guncelleme', entity: 'surum', message: `Sürüm sabitlemesi AsilPOS Uzaktan'dan kaldırıldı (${surumAdi(s)}); otomatik güncelleme yeniden açık` });
    return false;
  }
  // Süre onaydan önce: saatler sonra gelen onay (internet geç döndü) kimse beklemezken dönüşü başlatmaz
  if (bekleyenDonusuBirak(now)) return false;
  const b = bekleyen();
  if (!b) return false;
  if (!s || s.at !== b.sabitAt) {
    // Sabitleme kaldırıldı ya da değişti: dönüş başlamaz
    bekleyeniSil();
    return false;
  }
  if (yanit?.sabit && yanit.sabit.at === b.sabitAt && yanit.sabit.build === b.build) {
    bekleyeniSil();
    writeUpdateRequest({ at: now, by: 'donus', simdi: false, donus: { build: b.build, surum: b.surum } });
    new Effects().emit({ topic: 'settings', kind: 'guncelleme', message: 'Önceki sürüme dönülüyor' }).flush();
    return true;
  }
  return false;
}

/** "Sürümü sabitle" (kurulu sürüm) ya da "Sabitlemeyi kaldır"; denetim kaydına yazılır */
export function sabitlemeDegistir(r: { sabit: boolean; neden: string; kim: string; userId: string; uzaktan?: boolean }, now = Date.now()): Sabitleme | null {
  const once = readSabit();
  const fx = new Effects();
  if (!r.sabit) {
    if (!once) return null;
    clearSabit();
    bekleyeniSil();
    fx.audit(db, { userId: r.userId, action: 'guncelleme', entity: 'surum', message: `Sürüm sabitlemesi kaldırıldı (${surumAdi(once)}), kaldıran ${r.kim}; otomatik güncelleme yeniden açık` });
    fx.emit({ topic: 'settings', kind: 'guncelleme', message: 'Sürüm sabitlemesi kaldırıldı', byUserId: r.userId }).flush();
    return null;
  }
  const kurulu = installedVersion();
  if (kurulu.build == null) throw new HttpError(409, 'Bu sunucunun derleme numarası yok (elle güncellenir); sabitlenecek sürüm yok', 'not_installed');
  const neden = r.neden.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, DONUS_NEDENI_EN_COK);
  const s: Sabitleme = { build: kurulu.build, surum: kurulu.version, at: now, kim: r.kim, neden, donus: false };
  writeSabit(s);
  fx.audit(db, { userId: r.userId, action: 'guncelleme', entity: 'surum', message: `Sürüm sabitlendi: ${surumAdi(s)}, sabitleyen ${r.kim}${neden ? `. Neden: ${neden}` : ''}; otomatik güncelleme bu sürümde kalır` });
  fx.emit({ topic: 'settings', kind: 'guncelleme', message: 'Sürüm sabitlendi', byUserId: r.userId }).flush();
  return s;
}

/**
 * "Bu sürümde kalsın" (GERİ1): kanalın listesindeki kurulu ya da daha yeni bir sürüm sabitlenir. Kurulu sürümde
 * `sabitlemeDegistir` ile aynı; daha yenisinde kasa o sürüme gün kapalıyken (ya da "Şimdi güncelle"yle; gün açıkken asla)
 * geçer ve orada kalır (guncelle.mjs `sabitHedefi`: kanalın son sürümü değil, sabitlenen kurulur). Eski sürüm reddedilir
 * (ona yalnız dönüş iner: göç uyumu ve yedekle), menünün kaynağını bilmeyen yeni sürüm de (MO-51a). Bekleyen dönüş varken
 * değiştirilmez. Kasadaki "Sürüm seç" listesi ve AsilPOS Uzaktan'ın `surum.sabit` komutu bu yoldan
 */
export async function surumdeKal(r: { build: number; neden: string; kim: string; userId: string; uzaktan?: boolean }, now = Date.now()): Promise<Sabitleme> {
  if (!underBekci()) throw new HttpError(409, 'Sürüm seçimi yalnız Windows kurulumunda var; bu sunucu elle güncellenir', 'not_installed');
  bekleyenDonusuBirak(now);
  const b = bekleyen();
  if (b) throw new HttpError(409, `${surumAdi(b)} sürümüne dönüş bekliyor; bitince yeniden deneyin`, 'donus_bekliyor');
  const kurulu = installedVersion();
  if (kurulu.build != null && r.build === kurulu.build) {
    const s = sabitlemeDegistir({ sabit: true, neden: r.neden, kim: r.kim, userId: r.userId, uzaktan: r.uzaktan }, now);
    if (!s) throw new HttpError(409, 'Sürüm sabitlenemedi', 'not_installed');
    return s;
  }
  const liste = await surumListesi(now);
  const hedef = liste.surumler.find((s) => s.build === r.build);
  if (!hedef) throw new HttpError(404, 'Bu sürüm güncelleme kanalının listesinde yok (son 10 sürüm tutulur)', 'not_found');
  const engel = kalmaEngeli(hedef, donusKasasi(false));
  if (engel) throw new HttpError(409, engel, 'sabit_engeli');
  const neden = r.neden.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, DONUS_NEDENI_EN_COK);
  const s: Sabitleme = { build: hedef.build, surum: hedef.surum, at: now, kim: r.kim, neden, donus: false };
  writeSabit(s);
  const fx = new Effects();
  fx.audit(db, {
    userId: r.userId,
    action: 'guncelleme',
    entity: 'surum',
    message: `Sürüm seçildi: ${surumAdi(hedef)}, seçen ${r.kim}${r.uzaktan ? ' (AsilPOS Uzaktan)' : ''}${neden ? `. Neden: ${neden}` : ''}. Kasa bu sürüme gün kapalıyken geçer ve orada kalır`,
    data: { build: hedef.build, surum: hedef.surum, kurulu: kurulu.build, neden, uzaktan: !!r.uzaktan },
  });
  fx.emit({ topic: 'settings', kind: 'guncelleme', message: 'Sürüm seçildi', byUserId: r.userId }).flush();
  return s;
}

/**
 * Güncelleyicinin yapmadığı dönüş kayda (durum.json'daki `donus` izi `basarisiz` ya da `reddedildi`; her iz bir kez).
 * Güncelleyici sunucuyu durdurmadan reddettiği dönüşte (gün açık, liste yok, kip engeli, meşgul) sunucu yeniden açılmaz:
 * bu yüzden açılışta değil yalnız, dakikalık tikte de (server/jobs.ts; yerel dosya okuması, ağ isteği yok) bakılır.
 * Dönüş: okunan durum
 */
export function donusSonucunuKaydet() {
  const durum = readUpdateStatus();
  const d = durum?.donus;
  if (d && (d.durum === 'basarisiz' || d.durum === 'reddedildi') && getSyncState<string>(KAYITLI_SONUC) !== `${d.build}:${d.at}`) {
    setSyncState(KAYITLI_SONUC, `${d.build}:${d.at}`);
    kayit({ action: 'guncelleme', entity: 'surum', message: `Önceki sürüme dönüş (${surumAdi(d)}) yapılmadı: ${d.mesaj || 'kurulamadı'}. Kurulu sürüm çalışıyor, sabitleme kaldırıldı` });
    new Effects().emit({ topic: 'settings', kind: 'guncelleme', message: 'Önceki sürüme dönülmedi' }).flush();
  }
  return durum;
}

/** Dakikalık tik (server/jobs.ts): dönüşün sonucu kayda, süresi dolan bekleme bırakılır. Ağ isteği yok */
export function donusTiki(now = Date.now()) {
  donusSonucunuKaydet();
  bekleyenDonusuBirak(now);
}

/**
 * Sunucu açılınca (server/index.ts): (1) dönüşün sonucu kayda (başarısız ya da reddedilen dönüş: kurulu sürüm yeniden
 * açıldı; başarılı dönüşü eski sürüm kaydedemez, kaydı istek anında yazıldı); (2) kalmış sabitleme: sabitlenen derlemeden
 * yeni bir sürüm, sabitlemeden SONRA kuruldu (sabitlemeyi bilmeyen eski sürümde "Şimdi güncelle"): sabitleme kalkar.
 */
export function acilistaDonus(now = Date.now()) {
  const durum = donusSonucunuKaydet();
  bekleyenDonusuBirak(now);
  const s = readSabit();
  const kurulu = installedVersion().build;
  const sonKurulum = durum?.sonKurulum ? Date.parse(durum.sonKurulum) : NaN;
  if (s && kurulu != null && kurulu > s.build && Number.isFinite(sonKurulum) && sonKurulum > s.at && !bekleyen()) {
    clearSabit();
    kayit({ action: 'guncelleme', entity: 'surum', message: `Sürüm sabitlemesi kalktı: sabitlenen ${surumAdi(s)} yerine daha yeni sürüm elle kuruldu` });
  }
}

/** Testler */
export const _test = { BEKLEYEN, BEKLEME_MS };
