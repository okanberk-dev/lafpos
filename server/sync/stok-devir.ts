import { and, eq } from 'drizzle-orm';
import { subeEtiketi } from '@shared/baglanti';
import { STOK_DEVIR_SEVIYESI } from '@shared/stok-belgesi';
import { schema, tx } from '../db/client';
import { env } from '../env';
import { Effects } from '../lib/effects';
import { getSyncState, setSyncState } from '../lib/settings';
import { signedFetch } from '../lib/signature';
import { kasaSubesi } from '../lib/sube';
import { EN_UZUN_BEKLEME_MS, saatFarki, vaktiGeldi } from '../services/stok-belge-hesap';
import { arsivAyrintilariniYaz, ayrintisizSayimlar, gecisAnlariniDuzelt, gecisBildirildi, type GecisKaydi, gecisKaydiMi, type GecisSorunu, siradakiGecis, sorunOku, sorunVar, STOK_DEVIR_HEDEF, uygulandiKuyrukta } from '../services/stok-devir';
import { saatOlcumuYaz } from '../services/stok-saati';
import { httpErrorText, networkErrorText, PANEL_DENEYIN, retryAfterMs, yanlisSubeMetni } from './lafmaliyet';

/**
 * Denemenin devri: istekler (sözleşme docs/03-ENTEGRASYON.md §4l "Denemenin devri"; mesajın kurulması ve arşivden ayrıntı
 * server/services/stok-devir.ts'te). Çağıran server/sync/stok-belgesi.ts'tir: bağlantıyı, konuşulan seviyeyi ve sırayı o
 * bilir. **Konuşulan seviye 4'ün altındayken buradan hiç istek çıkmaz;** bekleyen mesaj kutuda durur, seviye 4 olunca gider.
 *
 * - **Arşiv** (`GET …/uygulananlar`): yalnız ayrıntısı saklanmamış eski sayımlar, belge kimliğiyle (istek başına en çok 100).
 *   Yanıtta olmayan ya da okunamayan sayım için "panelde yok" cevabı saklanır (`stok.arsiv`); aynı bağlantıda bir daha
 *   kendiliğinden sorulmaz, "Panelden belgeleri al"da ve şube, kasa ya da panel adresi değişince yeniden sorulur. Alınamazsa
 *   nedeni de saklanır (`arsivSorunu`, Yönetim › Stok'ta uyarı).
 * - **`gecis`:** kesin sıra. Önce bekleyen `uygulandi` bildirimleri (aynı gönderici, stok-belgesi.ts), sonra en eski mesaj;
 *   bekleyen ya da başarısız mesaj sonrakileri bekletir. 400 ve 413'te mesaj düşmez: günde bir yeniden denenir. Yanıtın `yok`
 *   ve `baskaKasa`'sı kayıtta kalır (Yönetim › Stok'ta kırmızı uyarı, denetim kaydı). Kabul edilen mesajın öbür belgeleri
 *   bildirilmiş sayılır. Anı ileri bulunan mesaj (400 `an`) panelin saati yeniden ölçülüp yeni anla hemen bir kez daha
 *   denenir. 409 `wrong_branch` saatte bir, kırmızı uyarıyla; önceki şubenin mesajları gitmez ve bekletmez.
 */

export const ARSIV_YOLU = '/api/panel/pos/stok/uygulananlar';
export const GECIS_YOLU = '/api/panel/pos/stok/gecis';
/** Panelin 429'unda kaydın hatası: elle yeniden deneme bu kaydın süresini kısaltmaz */
export const HIZ_METNI = 'Asil yönetim paneli çok istek geldiğini söyledi';

/** Panelin 429'unda bekleme: `Retry-After`, en çok bir gün */
export const hizBeklemesi = (headers: Pick<Headers, 'get'> | undefined) => Math.min(retryAfterMs(headers) || 60_000, EN_UZUN_BEKLEME_MS);

const ARSIV_KEY = 'stok.arsiv';
const ARSIV_SORGU_EN_COK = 100;
const SAYFA_EN_COK = 50;
const ARSIV_BEKLE_MS = 10 * 60_000;
const SAATLIK_MS = 3600_000;
const GUNLUK_MS = EN_UZUN_BEKLEME_MS;
/** Bir turda en çok bu kadar mesaj (panelin dakikalık sınırının altında); kalanı sonraki turda */
const GECIS_TUR_EN_COK = 10;

export interface DevirBaglami {
  sube: string;
  kasa: string;
  sureMs: number;
}

// ─── Arşiv ──────────────────────────────────────────────────────────────────

interface ArsivDurumu {
  /** Cevapların alındığı bağlantı (panel, şube, kasa) */
  baglanti?: string;
  /** Panelin arşivinde ayrıntısı olmayan sayımlar */
  yok?: number[];
  /** Başarısız denemeden sonra kendiliğinden denenmeyeceği an */
  sonraki?: number;
  /** `sonraki` panelin `Retry-After`'ından: elle istek de bekler */
  hiz?: boolean;
  /** Son denemenin hatası (başarılıysa yok) */
  hata?: string;
}

const arsivOku = (): ArsivDurumu => getSyncState<ArsivDurumu>(ARSIV_KEY) ?? {};

/** Panel, şube ve kasa kimliği: arşivden alınan cevap yalnız bu üçlü için geçerlidir */
export const baglantisi = (b: DevirBaglami) => `${new URL(env.lafmaliyetUrl).host}|${subeEtiketi(b.sube)}|${b.kasa}`;

/** Ayrıntısı saklanmamış sayımlar: panelin "yok" dediği ve henüz cevabı alınmamış olanlar (deneme bitişi cevapsız sayım bırakmaz) */
export function eksikAyrintilar(): { cevapsiz: number[]; yok: number[] } {
  const yok = new Set(arsivOku().yok ?? []);
  const ids = tx((t) => ayrintisizSayimlar(t));
  return { cevapsiz: ids.filter((id) => !yok.has(id)), yok: ids.filter((id) => yok.has(id)) };
}

/** Yönetim › Stok'un uyarısı: son arşiv denemesinin hatası ve cevabı alınmamış sayım sayısı; hata ya da eksik sayım yoksa null */
export function arsivSorunu(): { sayi: number; hata: string } | null {
  const { hata } = arsivOku();
  if (!hata) return null;
  const { cevapsiz, yok } = eksikAyrintilar();
  return cevapsiz.length + yok.length ? { sayi: cevapsiz.length, hata } : null;
}

/** Arşiv işlenirken beklenmeyen hata: nedeni kartta yazar, sonraki soruda yeniden istenir */
export const arsivHatasi = (hata: string) => setSyncState(ARSIV_KEY, { ...arsivOku(), hata } satisfies ArsivDurumu);

/** Arşiv isteği panelin `Retry-After`'ında bekliyor: kalan süre, yoksa 0 */
export function arsivHizBeklemesi(now: number): number {
  const d = arsivOku();
  return d.hiz && !vaktiGeldi(d.sonraki ?? 0, now) ? d.sonraki! - now : 0;
}

type ArsivSonucu = { ok: true } | { ok: false; metin: string; bekle: number; hiz?: boolean };

/**
 * Panelin arşivini sayfa sayfa okur: `ids` verilirse yalnız o belgeler (en çok 100), yoksa bu kasanın uyguladığı bütün
 * belgeler. `sayfa` her geçerli sayfada, belgeler ve o yanıttan ölçülen saat farkıyla (panel − kasa) çağrılır
 */
export async function arsiviOku(b: DevirBaglami, ids: readonly number[] | null, sayfa: (belgeler: unknown[], fark: number) => unknown): Promise<ArsivSonucu> {
  let devam: string | null = null;
  for (let i = 0; i < SAYFA_EN_COK; i++) {
    const url = new URL(ARSIV_YOLU, env.lafmaliyetUrl);
    url.searchParams.set('sube', b.sube);
    url.searchParams.set('kasa', b.kasa);
    url.searchParams.set('v', String(STOK_DEVIR_SEVIYESI));
    if (ids) url.searchParams.set('belge', ids.join(','));
    if (devam) url.searchParams.set('devam', devam);
    const istekAni = Date.now();
    let res: Awaited<ReturnType<typeof signedFetch>>;
    try {
      res = await signedFetch(env.lafmaliyetToken, 'GET', url, undefined, b.sureMs);
    } catch (e) {
      return { ok: false, metin: networkErrorText(e, PANEL_DENEYIN), bekle: ARSIV_BEKLE_MS };
    }
    if (res.status === 429) return { ok: false, metin: HIZ_METNI, bekle: hizBeklemesi(res.headers), hiz: true };
    if (res.status !== 200) return { ok: false, metin: yanlisSubeMi(res.status, res.json) ? yanlisSubeMetni(res.json) : httpErrorText(res.status, res.json, PANEL_DENEYIN), bekle: res.status >= 500 && res.status !== 503 ? ARSIV_BEKLE_MS : SAATLIK_MS };
    const o = (res.json && typeof res.json === 'object' ? res.json : {}) as Record<string, unknown>;
    const simdi = typeof o.simdi === 'string' ? Date.parse(o.simdi) : NaN;
    if (o.v !== STOK_DEVIR_SEVIYESI || typeof o.sube !== 'string' || subeEtiketi(o.sube) !== subeEtiketi(b.sube) || !Number.isFinite(simdi) || !Array.isArray(o.belgeler)) {
      return { ok: false, metin: 'Asil yönetim panelinin belge arşivi beklenen biçimde değil', bekle: SAATLIK_MS };
    }
    const yanitAni = Date.now();
    const fark = saatFarki(simdi, istekAni, yanitAni);
    // Geri getirilen belge defterin bugünkü saatine göre yerleşir: saat son sorudan beri değiştiyse burada görülür
    saatOlcumuYaz({ fark, pay: Math.max(0, yanitAni - istekAni) / 2 }, false);
    sayfa(o.belgeler, fark);
    devam = typeof o.devam === 'string' && o.devam && o.devam.length <= 64 ? o.devam : null;
    if (!devam) return { ok: true };
  }
  return { ok: false, metin: 'Belge arşivi bitmedi (çok sayfa)', bekle: SAATLIK_MS };
}

/**
 * Eski sayımların ayrıntısını panelin arşivinden tamamlar (konuşulan seviye 4 ve üstünde, çağıran bakar). Eksik yoksa istek
 * yok. `elle`: "panelde yok" cevapları da yeniden sorulur, başarısız denemenin beklemesi aşılır (`Retry-After` aşılmaz)
 */
export async function arsivdenTamamla(b: DevirBaglami, elle: boolean, now: number): Promise<void> {
  const baglanti = baglantisi(b);
  let d = arsivOku();
  if (d.baglanti !== baglanti) setSyncState(ARSIV_KEY, (d = { baglanti }));
  if (!vaktiGeldi(d.sonraki ?? 0, now) && (!elle || d.hiz)) return;
  const eksik = eksikAyrintilar();
  const ids = elle ? [...eksik.cevapsiz, ...eksik.yok] : eksik.cevapsiz;
  for (let i = 0; i < ids.length; i += ARSIV_SORGU_EN_COK) {
    const obek = ids.slice(i, i + ARSIV_SORGU_EN_COK);
    const yazilan = new Set<number>();
    const r = await arsiviOku(b, obek, (belgeler, fark) => tx((t) => arsivAyrintilariniYaz(t, belgeler, fark)).forEach((id) => yazilan.add(id)));
    const yok = new Set(arsivOku().yok ?? []);
    for (const id of yazilan) yok.delete(id);
    if (r.ok) for (const id of obek) if (!yazilan.has(id)) yok.add(id);
    setSyncState(ARSIV_KEY, { baglanti, yok: [...yok].sort((x, y) => x - y), ...(r.ok ? {} : { sonraki: now + r.bekle, hata: r.metin, ...(r.hiz ? { hiz: true } : {}) }) } satisfies ArsivDurumu);
    console.info(`[stok belgesi] arsiv sorulan=${obek.length} ayrinti=${yazilan.size}${r.ok ? '' : ` sonuc=${r.metin.slice(0, 160)}`}`);
    if (!r.ok) return;
  }
}

// ─── Gönderim ───────────────────────────────────────────────────────────────

/** `red`: panel mesajı kabul etmedi; `an`: kabul etmediği mesajın anı; `sube`: panel kasayı başka şubenin sayıyor */
type GecisYaniti = { ok: true; sorun: GecisSorunu } | { ok: false; metin: string; bekle: number; red?: boolean; an?: boolean; sube?: boolean };

const yanlisSubeMi = (status: number, json: unknown) => status === 409 && (json as { error?: unknown } | null)?.error === 'wrong_branch';
/** 400 `an`: panel yalnız kendi saatinden ileri anı kabul etmez */
const SAAT_METNI = 'Asil yönetim paneli bildirimi kabul etmedi (alan: an); kasanın saati Asil yönetim panelininkinden ileri görünüyor, saati denetleyin';

function gecisYaniti(status: number, json: unknown, headers: Pick<Headers, 'get'> | undefined, bekleme: number): GecisYaniti {
  const g = (json && typeof json === 'object' ? json : {}) as { ok?: unknown; error?: unknown; field?: unknown; yok?: unknown; baskaKasa?: unknown };
  if (status === 200) return g.ok === true ? { ok: true, sorun: sorunOku(g) } : { ok: false, metin: 'Adresten Asil yönetim paneli yanıtı gelmedi (HTTP 200, beklenen gövde yok)', bekle: bekleme };
  if (status === 400 && g.field === 'an') return { ok: false, metin: SAAT_METNI, bekle: GUNLUK_MS, red: true, an: true };
  if (status === 400) return { ok: false, metin: `Asil yönetim paneli bildirimi kabul etmedi${typeof g.field === 'string' ? ` (alan: ${g.field.slice(0, 40)})` : ''}`, bekle: GUNLUK_MS, red: true };
  if (status === 413) return { ok: false, metin: 'Bildirim Asil yönetim paneli için çok büyük', bekle: GUNLUK_MS, red: true };
  if (status === 429) return { ok: false, metin: HIZ_METNI, bekle: hizBeklemesi(headers) };
  if (yanlisSubeMi(status, json)) return { ok: false, metin: yanlisSubeMetni(json), bekle: SAATLIK_MS, sube: true };
  if (status === 401 || status === 404 || status === 409 || status === 503) return { ok: false, metin: httpErrorText(status, json), bekle: SAATLIK_MS };
  return { ok: false, metin: httpErrorText(status, json), bekle: bekleme };
}

const NEDEN_ADI: Record<GecisKaydi['govde']['neden'], string> = { deneme_bitti: 'deneme bitti', gun_silindi: 'deneme günü silindi', geri_yukle: 'belgeler geri getirildi' };
/** Denetim kaydında ve kartta belge numaraları */
const liste = (ids: readonly number[]) => ids.map((id) => `#${id}`).join(', ');
const ayniSorun = (a: GecisSorunu | undefined, b: GecisSorunu) => !!a && JSON.stringify(a) === JSON.stringify(b);

/** Anı reddedilen mesaj: panelin saati arşiv ucunun yanıtından yeniden ölçülür, gitmemiş ileri anlar düzeltilir. Düzeltildiyse true */
async function anlariDuzelt(g: GecisKaydi['govde'], sureMs: number): Promise<boolean> {
  const farklar: number[] = [];
  const belge = g.belgeler[0]?.[0] ?? g.duzeltmeler[0]?.[0] ?? 1;
  const r = await arsiviOku({ sube: g.sube, kasa: g.kasa, sureMs }, [belge], (_belgeler, f) => farklar.push(f));
  const fark = farklar.at(-1);
  if (!r.ok || fark === undefined) return false;
  const now = Date.now();
  const simdi = now + fark;
  return tx((t) => gecisAnlariniDuzelt(t, g.an, simdi, now));
}

/**
 * Bekleyen `gecis` mesajlarını kesin sırayla gönderir. `seviye`: konuşulan (panel `stok` göndermiyorsa 0). Gövde kayıttandır,
 * her denemede aynı: yanıtı kaybolan mesajı panel `tekrar` diye tanır (yalnız panelin reddettiği an ve onun anahtarı yenilenir)
 */
export async function gecisleriGonder(o: { seviye: number; sureMs: number; bekleme: (deneme: number) => number }): Promise<{ sent: number; failed: number }> {
  let sent = 0;
  let duzeltildi = false;
  if (o.seviye < STOK_DEVIR_SEVIYESI) return { sent, failed: 0 };
  const sube = kasaSubesi();
  for (let i = 0; i < GECIS_TUR_EN_COK; i++) {
    const row = tx((t) => (uygulandiKuyrukta(t, sube) ? null : siradakiGecis(t, sube)));
    // Hiç denenmemiş mesajın beklemesi yoktur: ileri bir an, saat ileriyken yazıldığını gösterir
    if (!row || (row.attempts > 0 && !vaktiGeldi(row.nextAttemptAt, Date.now()))) return { sent, failed: 0 };
    const k = row.payload;
    const deneme = row.attempts + 1;
    let s: GecisYaniti;
    if (!gecisKaydiMi(k)) s = { ok: false, metin: 'Kayıt okunamadı', bekle: GUNLUK_MS, red: true };
    else {
      const url = new URL(GECIS_YOLU, env.lafmaliyetUrl);
      url.searchParams.set('sube', k.govde.sube);
      try {
        const res = await signedFetch(env.lafmaliyetToken, 'POST', url, k.govde, o.sureMs);
        s = gecisYaniti(res.status, res.json, res.headers, o.bekleme(deneme));
      } catch (e) {
        s = { ok: false, metin: networkErrorText(e), bekle: o.bekleme(deneme) };
      }
    }
    if (!s.ok && s.an && !duzeltildi && gecisKaydiMi(k) && (await anlariDuzelt(k.govde, o.sureMs))) {
      duzeltildi = true;
      console.info(`[stok belgesi] bildirim=gecis kayit=${row.id} sonuc=an_duzeltildi`);
      continue;
    }
    const now = Date.now();
    const neden = gecisKaydiMi(k) ? NEDEN_ADI[k.govde.neden] : 'okunamayan kayıt';
    const veri = gecisKaydiMi(k) ? { neden: k.govde.neden, parca: k.ozet.parca, parcaSayisi: k.ozet.parcaSayisi, belge: k.govde.belgeler.length, duzeltme: k.govde.duzeltmeler.length } : {};
    const fx = new Effects();
    tx((t) => {
      const O = schema.outbox;
      const kayit = and(eq(O.id, row.id), eq(O.target, STOK_DEVIR_HEDEF));
      if (s.ok) {
        const sorunlu = sorunVar(s.sorun);
        t.update(O).set({ sentAt: now, attempts: deneme, lastError: null, response: sorunlu ? { ...s.sorun } : null }).where(kayit).run();
        if (gecisKaydiMi(k)) gecisBildirildi(t, k.govde, s.sorun, now);
        if (!sorunlu || (gecisKaydiMi(k) && ayniSorun(k.ozet.sorun, s.sorun))) return;
        const parca = [s.sorun.yok.length ? `panelde yok, iptal edilmiş ya da onaylı değil: ${liste(s.sorun.yok)}` : '', s.sorun.baskaKasa.length ? `panelde başka bir kasaya ait: ${liste(s.sorun.baskaKasa)}` : ''].filter(Boolean).join('; ');
        fx.audit(t, { action: 'stok.gecis_eksik', severity: 'uyari', entity: 'stok_gecis', entityId: String(row.id), message: `Denemenin devri (${neden}): Asil yönetim paneli bazı stok belgelerini gerçek stok saymadı: ${parca}`, data: { ...veri, ...s.sorun } });
        return;
      }
      const ilkRet = s.red === true && row.response?.reddedildi !== true;
      const ilkSube = s.sube === true && row.response?.yanlisSube !== true;
      // Ret, sonraki deneme ağ hatasıyla kalsa da sürer: mesaj hâlâ kabul edilmemiştir
      t.update(O).set({ attempts: deneme, lastError: s.metin, nextAttemptAt: now + s.bekle, response: s.red ? { reddedildi: true } : s.sube ? { yanlisSube: true } : row.response }).where(kayit).run();
      if (ilkRet) fx.audit(t, { action: 'stok.gecis_reddedildi', severity: 'uyari', entity: 'stok_gecis', entityId: String(row.id), message: `Denemenin devri (${neden}) Asil yönetim paneline gitmedi: ${s.metin}. Günde bir yeniden denenir`, data: veri });
      if (ilkSube) fx.audit(t, { action: 'stok.gecis_sube', severity: 'uyari', entity: 'stok_gecis', entityId: String(row.id), message: `Denemenin devri (${neden}) Asil yönetim paneline gitmedi: ${s.metin}. Saatte bir yeniden denenir`, data: veri });
    });
    fx.flush();
    console.info(`[stok belgesi] bildirim=gecis kayit=${row.id} sonuc=${s.ok ? `ok yok=${s.sorun.yok.length} baska_kasa=${s.sorun.baskaKasa.length}` : s.red ? 'ret' : s.sube ? 'sube' : 'bekliyor'}`);
    if (!s.ok) return { sent, failed: 1 };
    sent++;
  }
  return { sent, failed: 0 };
}
