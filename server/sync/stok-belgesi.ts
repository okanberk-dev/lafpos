import { randomUUID } from 'node:crypto';
import { and, asc, desc, eq, gt, inArray, isNotNull, isNull, lte, ne, or } from 'drizzle-orm';
import { subeEtiketi } from '@shared/baglanti';
import {
  STOK_BELGE_EKRAN_MS,
  STOK_BELGE_ELLE_MS,
  STOK_BELGE_SEVIYESI,
  STOK_DEPO_SEVIYESI,
  STOK_DEVIR_SEVIYESI,
  STOK_OKUTMA_TURLERI,
  STOK_OLAY_BEKLE_MS,
  STOK_OLAY_GECIKME_EN_COK_MS,
  STOK_OLAY_TOPLU,
  STOK_SAYIM_KAPSAMLARI,
  okutmaKodu,
  type StokAcikBelgeDTO,
  type StokBekleyenBelgeDTO,
  type StokBelgeDurumuDTO,
  type StokBelgeOkutmalariDTO,
  type StokBelgeTuru,
  type StokOkutmaDTO,
  type StokOkutmaTuru,
  type StokUrunYenilemeDTO,
} from '@shared/stok-belgesi';
import { db, schema, type Tx, tx } from '../db/client';
import { env } from '../env';
import { Effects } from '../lib/effects';
import { bus } from '../lib/events';
import { HttpError, ileti } from '../lib/http';
import { internetState } from '../lib/internet';
import { kasaProfili } from '../lib/profil';
import { getSyncState, setSyncState, trainingMode } from '../lib/settings';
import { MIN_SECRET_LENGTH, signedFetch } from '../lib/signature';
import { kasaSubesi } from '../lib/sube';
import { installedVersion } from '../lib/surum';
import { etiketlikBelgeler } from '../services/etiket-stok';
import { type DepoKaydi, depolariYaz, stokAcik } from '../services/stok';
import { belgeGunlugunuEsitle } from '../services/stok-belge-gunlugu';
import { islemeSirasi, olaganDisiVakit, panelAnina, type SaatDonemi, saatFarki, vaktiGeldi } from '../services/stok-belge-hesap';
import {
  belgeOku,
  belgeOkutmalari,
  bilinmeyenDepolar,
  belgeOkutmasi,
  belgeyiUygula,
  bekleyenOkutma,
  type BildirimBaglami,
  type BildirimKaydi,
  DENEMEDE_UYGULANAN,
  durumuKuyrugaYaz,
  gidecekBildirim,
  OLAY_TURU,
  type OlayKaydi,
  olayKaydiMi,
  kimlikKaydi,
  okutmayiKuyrugaYaz,
  okutulanUrun,
  OZET_TURU,
  type OzetKaydi,
  ozetiKuyrugaYaz,
  ozetKaydiMi,
  type HareketSaati,
  sayimdaEksikUrun,
  type SayimGrubuKaydi,
  sayimSonucu,
  sonucuKuyrugaYaz,
  sonucYazildi,
  STOK_BELGE_HEDEF,
  type StokBelgesi,
  type StokOzetNedeni,
  subeninKaydi,
  urunHaritasi,
  uygulamaKarari,
  uygulandiBildirildi,
  uygulanmis,
} from '../services/stok-belgesi';
import { devirDurumu, gecisleriYenidenDene } from '../services/stok-devir';
import { saatOlcumuYaz, STOK_BELGE_DURUMU } from '../services/stok-saati';
import { kasaKimligi } from './acilis-kasa';
import { httpErrorText, networkErrorText, PANEL_DENEYIN, yanlisSubeMetni } from './lafmaliyet';
import { belgeIcinYenile, menuYenilenir } from './menu-yenile';
import { sayimdanOnceUrunler } from './panel-menu';
import { transferleriGonder } from './stok-transfer';
import { arsivdenTamamla, arsivHatasi, arsivSorunu, type DevirBaglami, eksikAyrintilar, gecisleriGonder, HIZ_METNI, hizBeklemesi } from './stok-devir';
import { eksikleriKarsilastir, eksikUyarisi } from './stok-eksik';

/**
 * Panelden stok belgesi: çekim, sıra ve bildirimlerin gönderimi (KP-16b; sözleşme docs/03-ENTEGRASYON.md §4l, bütçe §5 ve
 * AGENTS.md kural 6). Belgenin okunması, eşleme, sayım sonucu ve uygulama server/services/stok-belgesi.ts'te.
 *
 * - **Yalnız mağaza kasasında:** profil `perakende` ve `stok` özelliği açık, panel bağlantısı ve şube tanımlı. Kafe
 *   kasasının bağlantı sorusu bayt bayt aynıdır (sorguda `stok` yok), yanıttaki `stok`'u okumaz, bu uçlara hiç gitmez
 *   (tests/stok-belgesi-kafe-sabit.test.ts).
 * - **Kısa stok sorusu** (server/sync/stok-sinyali.ts; birkaç saniyede bir) aynı haberi verir ve işaret değiştiyse turu hemen
 *   başlatır (`sinyal`): beklemelere her zaman uyar, bağlantı sorusunun son işlerini (günlük, devir) başlatmaz.
 * - **Bağlantı sorusu yalnız haber verir** (`stokHaber`; `menu` ve `modpos` gibi): işaret, panelin seviyesi ve alanın
 *   geldiği an saklanır. Çekimi turu yapar (`stokBelgeTuru`): bağlantı sorusundan sonra, işaret kasanın son işlediğinden
 *   farklıysa işaret başına bir kez; sayfalı yanıtta aynı turda sonraki sayfa ve işaret ancak son sayfa işlenince
 *   "işlendi". Kasanın derlemesi ya da konuşulan seviye değişince bir kez; `urun_yok` ya da `depo_yok` ile bekleyen belge
 *   varken panel menüsü uygulanınca ve gün açılınca birer kez (`stokBelgeTetik`). Biten sayımda kasada olmayan ürün varsa
 *   sonuç hesaplanmadan önce ürün listesi bir kez (`sayimdanOnceUrunler`). Başarısızlıkta aynı işaret için 2 dk, 10 dk, sonra bağlantı
 *   sorusu başına bir; 401, gövdesiz 404, 409 ve 503 saatte bir; 429 `Retry-After` kadar. Elle: Yönetim › Stok açılınca
 *   (en sık 60 sn; saatlik bekleme ve Retry-After sürerken istek yok) ve "Panelden belgeleri al" (en sık 30 sn; saatlik
 *   beklemeyi aşar, Retry-After'ı aşmaz). Gün kapalıyken de (gece sayımı). O basışta `urun_yok` ile bekleyen belge kaldıysa
 *   ürün listesi de yenilenir ve belgeler bir kez daha alınır ("Ürünleri yenile" aynı işin belge listesiz başlayanı,
 *   `stokUrunleriniYenile`); ürün listesi yalnız bu iki basışta istenir. Kendi zamanlayıcısı yoktur:
 *   dakikalık iş yalnız vakti gelmiş yeniden denemeye ve giden kutusuna bakar.
 * - **Sıra:** aynı listede önce onaylı mal kabul, çıkış ve transfer (onay anına göre), sonra sayımlar. Mal kabul, çıkış ya
 *   da transfer `urun_yok` ya da `depo_yok` ile beklerken sayımın sonucu hesaplanmaz, onaylı sayım uygulanmaz
 *   (`onceki_belge`).
 * - **Depolar (seviye 3):** liste yanıtının `depolar`'ı her sayfada belgelerden önce `stock_locations`'a yazılır (ekleme,
 *   ad, kod ve etkinlik; listede olmayan silinmez; değişince `stock` olayı); konuşulan seviye 3'ün altında okunmaz.
 * - **Saat:** her liste yanıtının `simdi`'sinden fark ölçülür (panel − kasa); bağlantı sorusunun yanıtından da, saniye
 *   hassasiyetinde (`stokSaatiOlc`). Ölçümler, defterin o anki son numarasıyla dönem dönem saklanır (`saatler`):
 *   bir hareketin anı, yazıldığı dönemin farkıyla çevrilir. Kasanın saati sonradan değişse de belge ve satış sayımın aynı
 *   tarafında kalır, onaylı sayım sonuçtaki gibi yeniden hesaplanır.
 * - **Bildirimler** (sonuç, durum, uygulandı) giden kutusundan (hedef `lafmaliyet-stok-belge`), internet yokken denenmez;
 *   tekrar kuralları §4.14'ün aynısı.
 * - Durum `sync_state` `stok.belgeler`'de, kasa kimliği `stok.kasa`'da (ilk çekimde sabitlenir, "Denemeyi bitir" silmez).
 * - Günlüğe belge, sürüm, satır sayısı ve sonuç; satırların içeriği yazılmaz.
 * - **Kasadan okutma (KP-55):** listenin `acik`'indeki sayım, mal kabul ve stok çıkışları (bilinmeyen tür atlanır; depo
 *   transferi okutulmaz) Yönetim › Stok'ta okutulur. Belgenin yeri panelde seçilir, kasada yalnız gösterilir. Kör sayım:
 *   panel başlıkta beklenen adet vermez, kasa da okutma yanıtlarına stok yazmaz. Her okutma bir olaydır
 *   (okutan sayfanın ürettiği uuid; tekrar anahtarı) ve giden kutusuna olay başına bir kayıt olarak yazılır; 20 olayda ya da 2 sn'de
 *   bir belge başına toplu gider (`olaylar`; en çok 100 olay). Gövde her denemede kurulur (`gonderim` imzadan hemen önce),
 *   olayın kimliği ve anı değişmez: yanıtı kaybolan gönderim yeniden gidince panel olayı bir kez yazar (`yinelenen`).
 *   Belgenin en eski bekleyen olayı beklerken sonrakiler de bekler (geri alma asıl olaydan önce gitmez). `belge_kapali`
 *   olayları düşürür ("yazılmadı").
 * - **Stok özeti (KP-24):** gün kapanınca (`stokOzetiGunSonu`, zamanlayıcının olayı), belge uygulamasından sonra (aynı turda
 *   bir) ve "Denemeyi bitir"de (`deneme_bitti`, aynı işlemde) giden kutusuna TEK kayıt olarak yazılır; yenisi eskisinin
 *   yerine (`ozetiKuyrugaYaz`). Yalnız mağaza kasasında (stok açık, panel bağlı, şube seçili); kafede kayıt da istek de yok.
 *   Gövde kayıtta saklanır (`anahtar`, `an` her denemede aynı); `egitim` kasanın o anki deneme kipi (deneme özetini panel
 *   gerçek özetin yerine koymaz). Panel son 24 saatte bağlantı yanıtında `stok` göndermediyse özet gitmez, bekler. 400
 *   (saat kayması: `field: an`) ve 413 kalıcıdır: kayıt bekler, denetim kaydı düşer, sonraki özet onun yerine geçer.
 * - **Denemenin devri (seviye 4; server/sync/stok-devir.ts):** eski sayımların ayrıntısı panelin arşivinden, deneme bitişinin
 *   `gecis` mesajı kendi hedefinden (`lafmaliyet-stok-gecis`) kesin sırayla. Konuşulan seviye 4 olana dek ikisi de uykudadır.
 */

export const STOK_BELGE_YOLU = '/api/panel/pos/stok/belgeler';
const DURUM_KEY = STOK_BELGE_DURUMU;
const KASA_KEY = 'stok.kasa';
const ISARET_RE = /^[0-9A-Za-z_-]{1,32}$/;
const KASA_RE = /^[A-Za-z0-9_-]{8,64}$/;

export const stokBelgeZamanlama = {
  listeSuresiMs: 20_000,
  gonderSuresiMs: 20_000,
  /** Okutmalar 20 olayda ya da bu kadar beklenince toplu gider */
  olayBekleMs: STOK_OLAY_BEKLE_MS,
  /** Liste çekimi başarısız: aynı işaret için 2 dk, 10 dk, sonra bağlantı sorusu başına bir */
  listeBekleme: (sayi: number) => (sayi <= 1 ? 2 * 60_000 : sayi === 2 ? 10 * 60_000 : 0),
  /** Bildirimde ağ hatası ve 5xx: 30 sn, 1, 2, 4 … en çok 30 dk */
  bildirimBekleme: (deneme: number) => Math.min(30 * 60_000, 30_000 * 2 ** Math.min(deneme - 1, 6)),
};
const SAATLIK_MS = 3600_000;
const PARK_MS = 365 * 86400_000;
/** Bir turda en çok bu kadar sayfa (her sayfada en az bir belge; döngüye karşı) */
const SAYFA_EN_COK = 50;

type HataTuru = 'ag' | 'saatlik' | 'hiz';

interface Durum {
  /** Panelin son geçerli bağlantı yanıtı `stok` taşıdı mı */
  alan?: boolean;
  panelIsaret?: string | null;
  panelV?: number;
  /** Panelin `stok` alanını en son gönderdiği an */
  panelAt?: number | null;
  /** Son işlenen işaret (listeninki) ve o çekimin bağlantı işareti */
  islenen?: string | null;
  islenenBaglanti?: string | null;
  islenenBuild?: number | null;
  islenenV?: number | null;
  sonDeneme?: number | null;
  sonBasari?: number | null;
  hata?: string | null;
  hataTuru?: HataTuru | null;
  hataIsaret?: string | null;
  hataSayisi?: number;
  sonraki?: number;
  /** Son ölçülen saat farkı (panel − kasa, ms) */
  saatFarki?: number | null;
  /** Sonucu hesaplanan sayımların birden çok satırı aynı kasa ürününe düşen grupları (belge kimliği → gruplar) */
  gruplar?: Record<string, SayimGrubuKaydi[]>;
  /**
   * Yeniden deneme bayrağı: `urun_yok` ile bekleyen mal kabul, çıkış ya da transfer ya da `depo_yok` ile bekleyen herhangi
   * bir belge var (adı eski: depolardan önceki kayıtla aynı alan)
   */
  urunYok?: boolean;
  /**
   * Bekleyen belge yeniden denenecek (`stokBelgeTetik`), liste henüz alınmadı: alınamazsa ya da kasa o arada kapanırsa işaret
   * işlenmiş olsa da aynı beklemeyle sürer
   */
  yeniden?: boolean;
  bekleyenler?: StokBekleyenBelgeDTO[];
  /** Son alınan listedeki, kasadan okutulabilen açık belgeler (KP-55) */
  acik?: StokAcikBelgeDTO[];
  /** Son alınan listedeki açık sayımların kimlikleri (KS35: kör sayım; "Ürün bul" o sürece stok adedi vermez) */
  acikSayimlar?: number[];
  sonElle?: number;
  sonEkran?: number;
  /** Deneme bitişinde sıfırlandı (kaçıncı kez): o sırada süren tur yarıda kalır, işareti yeniden "işlendi" yazmaz */
  sifirlama?: number;
}

const oku = (): Durum => getSyncState<Durum>(DURUM_KEY) ?? {};
const yaz = (p: Partial<Durum>) => setSyncState(DURUM_KEY, { ...oku(), ...p });
/** Durumu verilen işlemin içinde günceller (sonuç ve uygulamayla aynı işlemde: belgenin grupları) */
function yazT(t: Tx, p: Partial<Durum>) {
  const S = schema.syncState;
  const eski = (t.select({ value: S.value }).from(S).where(eq(S.key, DURUM_KEY)).get()?.value ?? {}) as Durum;
  const value = { ...eski, ...p };
  const now = Date.now();
  t.insert(S).values({ key: DURUM_KEY, value, updatedAt: now }).onConflictDoUpdate({ target: S.key, set: { value, updatedAt: now } }).run();
}

/** Saklanan grupların en yeni belgeleri: iptal edilen sayımın grupları birikmez */
const GRUP_BELGE_SINIRI = 100;
function sonGruplar(g: Record<string, SayimGrubuKaydi[]>): Record<string, SayimGrubuKaydi[]> {
  const ids = Object.keys(g).sort((a, b) => Number(b) - Number(a)).slice(0, GRUP_BELGE_SINIRI);
  return Object.fromEntries(ids.map((k) => [k, g[k]!]));
}

const configured = () => !!env.lafmaliyetUrl && env.lafmaliyetToken.length >= MIN_SECRET_LENGTH;

/** Kasanın profili mağaza mı (sorgudaki `stok` yalnız böyle kasada gider) */
export const stokPerakende = () => kasaProfili(db).isTuru === 'perakende';

/**
 * Bağlantı sorgusunun `stok` alanı (sözleşme › Bağlantı sorusu): yalnız profili `perakende` olan kasada; defter açıksa
 * kasanın seviyesi, kapalıysa `0`. Kafe kasasında null (alan gitmez: sorgu bayt bayt aynı)
 */
export function stokSorgusu(): string | null {
  if (!stokPerakende()) return null;
  return stokAcik(db) ? String(STOK_BELGE_SEVIYESI) : '0';
}

/** Konuşulan seviye: kasanınki ile panelin bildirdiğinin küçüğü */
const konusulan = (d: Durum = oku()) => Math.max(1, Math.min(STOK_BELGE_SEVIYESI, d.panelV ?? 1));

/** Denemenin devri konuşulabiliyor mu: panel `stok` gönderiyor ve iki taraf da seviye 4'ü biliyor */
const devirAcik = (d: Durum = oku()) => !!d.alan && konusulan(d) >= STOK_DEVIR_SEVIYESI;

/** Geçerli yanıtın (`ok: true`) `stok` alanı; alan yoksa ya da işaret okunamıyorsa null. `v` yoksa ya da tam sayı değilse 1 */
export function stokIsaretiOku(json: unknown): { isaret: string; v: number } | null {
  const o = json && typeof json === 'object' ? (json as { ok?: unknown; stok?: unknown }) : null;
  const s = o?.ok === true && o.stok && typeof o.stok === 'object' && !Array.isArray(o.stok) ? (o.stok as { isaret?: unknown; v?: unknown }) : null;
  if (!s || typeof s.isaret !== 'string' || !ISARET_RE.test(s.isaret)) return null;
  return { isaret: s.isaret, v: typeof s.v === 'number' && Number.isInteger(s.v) && s.v >= 1 ? s.v : 1 };
}

/** Aynı işaret bu süre içinde yeniden gelirse durum yazılmaz (kısa stok sorusu birkaç saniyede bir gelir) */
const AYNI_HABER_MS = 60_000;

/**
 * Bağlantı yanıtının ve kısa stok sorusunun `stok: { isaret, v }` alanı (yalnız geçerli yanıtta, yalnız mağaza kasasında):
 * saklanır, istek atmaz. Alan yoksa kasa belge çekmez. Alan yeniden gelince saatlik bekleme kalkar (`perakende_degil`'den
 * sonra "hemen")
 */
export function stokHaber(json: unknown, now = Date.now()): void {
  if (!json || typeof json !== 'object' || (json as { ok?: unknown }).ok !== true || !stokPerakende()) return;
  const d = oku();
  const s = stokIsaretiOku(json);
  if (!s) {
    if (d.alan !== false) yaz({ alan: false });
    return;
  }
  const { isaret, v } = s;
  if (d.alan && d.panelIsaret === isaret && d.panelV === v && d.panelAt != null && now >= d.panelAt && now - d.panelAt < AYNI_HABER_MS) return;
  const geriGeldi = d.alan === false && d.hataTuru === 'saatlik';
  yaz({ alan: true, panelIsaret: isaret, panelV: v, panelAt: now, ...(geriGeldi ? { hataTuru: null, sonraki: 0 } : {}) });
}

/**
 * Bağlantı sorusunun geçerli yanıtından saat ölçümü (yanıtın `Date` başlığı, saniye hassasiyetinde): kasanın saati iki belge
 * listesi arasında değiştiyse on dakika içinde görülür, aradaki satışların hangi saatle yazıldığı belli olur. İstek atmaz;
 * yalnız belge alan mağaza kasasında
 */
export function stokSaatiOlc(date: string | null | undefined, istekAni: number, yanitAni: number): void {
  const an = Date.parse(date ?? '');
  if (!Number.isFinite(an) || yanitAni < istekAni || !stokPerakende() || !hazir() || !oku().alan) return;
  saatOlcumuYaz({ fark: saatFarki(an + 500, istekAni, yanitAni), pay: 500 + (yanitAni - istekAni) / 2 }, false);
}

/** Kasa kimliği (sözleşme › Kasada): ilk çekimde `kasaKimligi()`'nden sabitlenir, sonra hep o */
export function stokKasaKimligi(): string {
  const v = getSyncState<unknown>(KASA_KEY);
  if (typeof v === 'string' && KASA_RE.test(v)) return v;
  const k = kasaKimligi();
  setSyncState(KASA_KEY, k);
  return k;
}

/** Çekim yapılabilir mi: mağaza, stok açık, panel bağlı, şube seçili */
function hazir(): { sube: string } | null {
  if (!configured() || !stokAcik(db)) return null;
  const sube = kasaSubesi();
  return sube ? { sube } : null;
}

/**
 * Kısa stok sorusunun (server/sync/stok-sinyali.ts) sorulacağı şube ve kasanın bildiği son işaret. Sorulmayacak kasada (kafe,
 * stok kapalı, panel ya da şube yok) null
 */
export function stokSinyalKosulu(): { sube: string; isaret: string | null } | null {
  const h = stokPerakende() ? hazir() : null;
  return h && { sube: h.sube, isaret: oku().panelIsaret ?? null };
}

/** Deneme satışlarını stok belgeleri dururken silmenin engeli; hiçbiri yoksa null. İstek atmaz, yazmaz */
export type StokDevirEngeli = 'stok_kapali' | 'panel_eski' | 'sayim_ayrintisi';

/**
 * Uygulanmış stok belgesi varken deneme satışları silinebilir mi (sözleşme §4l "Denemenin devri"): stok açık, panel devri
 * alacağını (seviye 4) duyurmuş, her sayımın ayrıntısı alınmış ya da panel "yok" demiş olmalı. Panelin duyurusu saklanır:
 * internet yokken de bakılabilir, mesaj sonra gider. Belge yoksa çağrılmaz
 */
export function stokDevirEngeli(): StokDevirEngeli | null {
  if (!stokAcik(db)) return 'stok_kapali';
  if (!hazir() || !devirAcik()) return 'panel_eski';
  return eksikAyrintilar().cevapsiz.length ? 'sayim_ayrintisi' : null;
}

/** `gecis` mesajının bağlamı: şube, kasa kimliği ve panelin saatiyle fark. Devir kapalıyken null */
export function stokDevirBaglami(): { sube: string; kasa: string; fark: number } | null {
  const h = hazir();
  const d = oku();
  return h && devirAcik(d) ? { sube: h.sube, kasa: stokKasaKimligi(), fark: d.saatFarki ?? 0 } : null;
}

export type TurNedeni = 'soru' | 'sinyal' | 'zamanlayici' | 'menu' | 'gun' | 'ekran' | 'elle';
export interface TurSecenekleri {
  neden: TurNedeni;
  now?: number;
  /** Kısa stok sorusunun turunda: biten sayımda kasada olmayan ürün varsa ürün listesinden önce menü işaretini getirir */
  menuIsaretiniAl?: () => Promise<void>;
}
export interface TurSonucu {
  cekildi: boolean;
  neden?: string;
  sayfa?: number;
  uygulanan?: number;
  bekleyen?: number;
  sonuc?: number;
}

const buildNow = () => installedVersion().build ?? null;

/** Bu tur listeyi çekmeli mi (bütçe: sözleşme › Sıklık) */
function cekmeli(d: Durum, neden: TurNedeni, now: number): string | null {
  if (!d.alan || !d.panelIsaret) return 'panel stok işareti göndermedi';
  const gerek = !!d.yeniden || (d.panelIsaret !== d.islenen && d.panelIsaret !== d.islenenBaglanti) || d.islenenBuild !== buildNow() || d.islenenV !== konusulan(d);
  const zamanli = d.hataTuru === 'saatlik' || d.hataTuru === 'hiz';
  const vakit = vaktiGeldi(d.sonraki ?? 0, now);
  switch (neden) {
    case 'elle':
      // Kullanıcının açık isteği saatlik beklemeyi aşar (anahtar düzeltildi mi diye), panelin Retry-After'ını aşmaz
      return d.hataTuru === 'hiz' && !vakit ? 'bekleme sürüyor' : null;
    case 'ekran':
      return zamanli && !vakit ? 'bekleme sürüyor' : null;
    case 'menu':
    case 'gun':
      if (!d.urunYok) return 'bekleyen ürün yok';
      return zamanli && !vakit ? 'bekleme sürüyor' : null;
    case 'zamanlayici':
      // Yalnız vakti gelmiş yeniden deneme (2 dk, 10 dk, Retry-After)
      if (!gerek || !d.hataTuru || !vakit) return 'yeniden deneme yok';
      if (d.hataTuru === 'ag' && ((d.hataSayisi ?? 0) >= 3 || d.hataIsaret !== d.panelIsaret)) return 'bağlantı sorusunu bekler';
      if (d.hataTuru === 'saatlik') return 'bağlantı sorusunu bekler';
      return null;
    case 'soru':
      if (!gerek) return 'işaret işlendi';
      if (!d.hataTuru) return null;
      if (zamanli) return vakit ? null : 'bekleme sürüyor';
      // Ağ hatası: yeni işarette hemen; aynı işarette 2 dk ve 10 dk dolunca, sonra her soruda
      if (d.hataIsaret !== d.panelIsaret || (d.hataSayisi ?? 0) >= 3 || vakit) return null;
      return 'bekleme sürüyor';
    case 'sinyal':
      // Kısa stok sorusu birkaç saniyede bir gelir: beklemeyi yeni işaret de kaldırmaz, üçüncü ağ hatasından sonrası bağlantı sorusunun
      if (!gerek) return 'işaret işlendi';
      if (d.hataTuru === 'ag' && (d.hataSayisi ?? 0) >= 3) return 'bağlantı sorusunu bekler';
      return d.hataTuru && !vakit ? 'bekleme sürüyor' : null;
  }
}

let calisan: Promise<TurSonucu> | null = null;
let calisanNeden: TurNedeni | null = null;

/**
 * Belge turu: gerekiyorsa listeyi (sayfa sayfa) çeker ve belgeleri sırayla işler. Aynı anda tek tur; süren tur varsa onu
 * bekler. Hata dışarı çıkmaz (durumda ve sonuçta)
 */
export function stokBelgeTuru(opts: TurSecenekleri): Promise<TurSonucu> {
  // Bağlantı sorusunun son işleri (belge günlüğü, devir) kısa sorunun turuna takılıp atlanmasın: o biter, sonra kendi turu
  if (calisan) return opts.neden === 'soru' && calisanNeden === 'sinyal' ? calisan.then(() => stokBelgeTuru(opts)) : calisan;
  calisanNeden = opts.neden;
  calisan = tur(opts)
    .then(async (r) => {
      if (opts.neden === 'soru') {
        belgeGunlugunuEsitle();
        if (devirAcik()) await devirTuru(false, opts.now);
      }
      return r;
    })
    .catch((e) => {
      console.error('[stok belgesi] tur yarıda kaldı:', e instanceof Error ? e.message : e);
      yaz({ hata: 'Belgeler işlenemedi; sonraki bağlantı sorusunda yeniden denenecek', hataTuru: 'ag', hataIsaret: oku().panelIsaret ?? null, hataSayisi: 3, sonraki: 0 });
      return { cekildi: false, neden: 'hata' };
    })
    .finally(() => {
      calisan = null;
    });
  return calisan;
}

/** Arşiv isteklerinin bağlamı; devir konuşulamıyorken null (istek yok) */
export function stokArsivBaglami(): DevirBaglami | null {
  const h = hazir();
  return h && devirAcik() ? { sube: h.sube, kasa: stokKasaKimligi(), sureMs: stokBelgeZamanlama.listeSuresiMs } : null;
}

/**
 * Seviye 4: önce bekleyen bildirimler, sonra ayrıntısı saklanmamış eski sayımların arşivi (eksik yoksa istek yok), en son
 * panelde olup kasada olmayan belgelerin karşılaştırılması (yalnız gerekince; server/sync/stok-eksik.ts)
 */
async function devirTuru(elle: boolean, now = Date.now()): Promise<void> {
  const b = stokArsivBaglami();
  if (!b) return;
  await stokBelgeKuyrugunuGonder();
  // Arşivin hatası belge turunun sonucunu bozmaz: eksik ayrıntı sonraki soruda yeniden istenir
  await arsivdenTamamla(b, elle, now).catch((e) => {
    console.error('[stok belgesi] arşiv işlenemedi:', e instanceof Error ? e.message : e);
    arsivHatasi('Belge arşivi işlenemedi');
  });
  await eksikleriKarsilastir(b, elle, now).catch((e) => console.error('[stok belgesi] belgeler karşılaştırılamadı:', e instanceof Error ? e.message : e));
}

/**
 * `urun_yok` ya da `depo_yok` ile bekleyen belge varken panel menüsü uygulandı ya da gün açıldı: listeyi bir kez yeniden
 * çeker. Süren tur belgeyi ürünler inmeden denemiş olabilir: önce o biter, belge hâlâ bekliyorsa yenisi başlar
 */
export function stokBelgeTetik(neden: 'menu' | 'gun'): void {
  if (calisan) return void calisan.then(() => stokBelgeTetik(neden));
  try {
    if (!hazir() || !oku().urunYok) return;
    yaz({ yeniden: true });
  } catch {
    return;
  }
  void stokBelgeTuru({ neden });
}

interface ListeYaniti {
  isaret: string;
  /** Şubenin iç depoları (seviye 3; arşivdekiler dahil). null: alan yok, dizi değil ya da konuşulan seviye 3'ün altında */
  depolar: DepoKaydi[] | null;
  belgeler: unknown[];
  acik: StokAcikBelgeDTO[];
  acikSayimlar: number[];
  devam: string | null;
  /** Panelin saati − kasanınki ve yanılma payı (gidiş dönüşün yarısı) */
  fark: number;
  pay: number;
}

const KIMLIK_EN_COK = 2_147_483_647;
/** Liste yanıtındaki `depolar`'ın okunan en çok öğesi (panel bir mağazada 50'den fazlasını açtırmaz) */
const DEPO_LISTESI_EN_COK = 100;
const DEPO_AD_EN_COK = 60;
const DEPO_KOD_EN_COK = 20;

/**
 * Listenin `depolar`'ı (sözleşme §4l, seviye 3): geçerli her öğe `{ id, ad, kod, aktif }`. Geçersiz öğe (kimlik 1 …
 * 2 147 483 647 tam sayı değil, ad boş ya da 60'tan uzun, `aktif` boolean değil, kod 20'den uzun) atlanır; kod metin
 * değilse ya da boşsa null. İlk 100 öğe okunur; aynı kimlik ikinci kez okunmaz. Alan dizi değilse null (depo tablosuna
 * dokunulmaz)
 */
function depolarOku(raw: unknown): DepoKaydi[] | null {
  if (!Array.isArray(raw)) return null;
  const out = new Map<number, DepoKaydi>();
  for (const x of raw.slice(0, DEPO_LISTESI_EN_COK)) {
    const o = x && typeof x === 'object' && !Array.isArray(x) ? (x as { id?: unknown; ad?: unknown; kod?: unknown; aktif?: unknown }) : null;
    if (!o || typeof o.id !== 'number' || !Number.isInteger(o.id) || o.id < 1 || o.id > KIMLIK_EN_COK || out.has(o.id)) continue;
    const ad = typeof o.ad === 'string' ? o.ad.trim() : '';
    const kod = typeof o.kod === 'string' ? o.kod.trim() : '';
    if (!ad || ad.length > DEPO_AD_EN_COK || typeof o.aktif !== 'boolean' || kod.length > DEPO_KOD_EN_COK) continue;
    out.set(o.id, { id: o.id, ad, kod: kod || null, aktif: o.aktif });
  }
  return [...out.values()];
}

/**
 * Listenin `acik`'inden kasadan okutulabilen belgeler: `{ id, tur, kapsam, yer, acildi }`. Bilinmeyen tür (panelin yeni türü,
 * depo transferi) ve bozuk başlık atlanır. İsteğe bağlı alanlar yalnız geçerliyse yazılır: `kapsam` sayımda `tam` ya da
 * `bolum`; `yer` iç deponun adı (Mağaza'daki belgede ve eski panelde yok), 60 karakterden uzunu kısalır
 */
function acikOku(raw: unknown): StokAcikBelgeDTO[] {
  if (!Array.isArray(raw)) return [];
  const out: StokAcikBelgeDTO[] = [];
  for (const x of raw) {
    const o = x && typeof x === 'object' ? (x as { id?: unknown; tur?: unknown; kapsam?: unknown; yer?: unknown; acildi?: unknown }) : null;
    const tur = STOK_OKUTMA_TURLERI.find((t) => t === o?.tur);
    if (!o || !tur || typeof o.id !== 'number' || !Number.isInteger(o.id) || o.id < 1 || o.id > KIMLIK_EN_COK) continue;
    const acildi = typeof o.acildi === 'string' ? Date.parse(o.acildi) : NaN;
    if (!Number.isFinite(acildi) || out.some((b) => b.belge === o.id)) continue;
    const kapsam = tur === 'sayim' ? STOK_SAYIM_KAPSAMLARI.find((k) => k === o.kapsam) : undefined;
    const yer = typeof o.yer === 'string' ? [...o.yer.trim()].slice(0, DEPO_AD_EN_COK).join('').trim() : '';
    out.push({ belge: o.id, tur, ...(kapsam ? { kapsam } : {}), ...(yer ? { yer } : {}), acildi });
  }
  return out.slice(0, 100);
}

/**
 * Listenin `acik`'indeki açık sayımların kimlikleri (KS35; kör sayım). Yalnız kimliğe bakılır: açılış anı okunamayan sayım
 * okutulmaz ama adetleri yine gizler (bölüm sayımının ürünleri ancak bitişte gelir, kasa açık sayımın hangi ürünleri
 * kapsadığını bilmez); kimliği bozuk başlık atlanır
 */
function acikSayimOku(raw: unknown): number[] {
  if (!Array.isArray(raw)) return [];
  const out = new Set<number>();
  for (const x of raw) {
    const o = x && typeof x === 'object' ? (x as { id?: unknown; tur?: unknown }) : null;
    if (o?.tur === 'sayim' && typeof o.id === 'number' && Number.isInteger(o.id) && o.id >= 1 && o.id <= KIMLIK_EN_COK) out.add(o.id);
  }
  return [...out].slice(0, 100);
}

function listeOku(json: unknown, v: number, sube: string, istekAni: number, yanitAni: number): ListeYaniti | null {
  if (!json || typeof json !== 'object' || Array.isArray(json)) return null;
  const o = json as Record<string, unknown>;
  if (o.v !== v || typeof o.sube !== 'string' || subeEtiketi(o.sube) !== subeEtiketi(sube)) return null;
  const simdi = typeof o.simdi === 'string' ? Date.parse(o.simdi) : NaN;
  if (!Number.isFinite(simdi) || typeof o.isaret !== 'string' || !ISARET_RE.test(o.isaret) || !Array.isArray(o.belgeler)) return null;
  const devam = typeof o.devam === 'string' && o.devam && o.devam.length <= 64 ? o.devam : null;
  // Depolar yalnız konuşulan seviye 3 ve üstünde okunur (altında panel yazmaz; yazsa da kasa depo tablosuna dokunmaz)
  const depolar = v >= STOK_DEPO_SEVIYESI ? depolarOku(o.depolar) : null;
  return { isaret: o.isaret, depolar, belgeler: o.belgeler, acik: acikOku(o.acik), acikSayimlar: acikSayimOku(o.acik), devam, fark: saatFarki(simdi, istekAni, yanitAni), pay: (yanitAni - istekAni) / 2 };
}

/** Çekimin hatası: metin ve bekleme türü */
function cekimHatasi(status: number, json: unknown, headers: Pick<Headers, 'get'> | undefined): { metin: string; tur: HataTuru; bekle?: number } {
  const kod = (json as { error?: unknown } | null)?.error;
  if (status === 429) return { metin: 'Asil yönetim paneli çok istek geldiğini söyledi; biraz sonra yeniden denenecek', tur: 'hiz', bekle: hizBeklemesi(headers) };
  if (status === 409 && kod === 'perakende_degil') return { metin: 'Asil yönetim panelinde bu şube mağaza değil ya da stok kapalı', tur: 'saatlik' };
  if (status === 409 && kod === 'wrong_branch') {
    const exp = String((json as { expected?: unknown }).expected ?? '?');
    return { metin: `Asil yönetim paneli bu kasanın anahtarını "${exp}" şubesinin sayıyor: Yönetim › Ayarlar ve yedek › Şube kimliği doğru mu`, tur: 'saatlik' };
  }
  if (status === 401 || status === 404 || status === 409 || status === 503 || status === 400) return { metin: httpErrorText(status, json, PANEL_DENEYIN), tur: 'saatlik' };
  return { metin: httpErrorText(status, json, PANEL_DENEYIN), tur: 'ag' };
}

function hataYaz(d: Durum, h: { metin: string; tur: HataTuru; bekle?: number }, now: number) {
  const ayni = d.hataTuru === 'ag' && d.hataIsaret === d.panelIsaret;
  const sayi = h.tur === 'ag' ? (ayni ? (d.hataSayisi ?? 0) + 1 : 1) : 0;
  const sonraki = h.tur === 'saatlik' ? now + SAATLIK_MS : h.tur === 'hiz' ? now + (h.bekle ?? 60_000) : now + stokBelgeZamanlama.listeBekleme(sayi);
  yaz({ hata: h.metin, hataTuru: h.tur, hataIsaret: d.panelIsaret ?? null, hataSayisi: sayi, sonraki: sayi >= 3 ? 0 : sonraki });
  console.warn(`[stok belgesi] liste alınamadı: ${h.metin.slice(0, 160)}`);
}

async function tur(opts: TurSecenekleri): Promise<TurSonucu> {
  const now = opts.now ?? Date.now();
  const h = hazir();
  if (!h) return { cekildi: false, neden: 'hazır değil' };
  const d = oku();
  const engel = cekmeli(d, opts.neden, now);
  if (engel) return { cekildi: false, neden: engel };
  const kasa = stokKasaKimligi();
  const v = konusulan(d);
  const baglantiIsareti = d.panelIsaret ?? null;
  yaz({ sonDeneme: now });
  const sonuc: TurSonucu = { cekildi: true, sayfa: 0, uygulanan: 0, bekleyen: 0, sonuc: 0 };
  const is = new Islem(h.sube, kasa, v);
  let devam: string | null = null;
  let isaret = '';
  let acik: StokAcikBelgeDTO[] = [];
  let acikSayimlar: number[] = [];
  for (let sayfa = 0; sayfa < SAYFA_EN_COK; sayfa++) {
    const url = new URL(STOK_BELGE_YOLU, env.lafmaliyetUrl);
    url.searchParams.set('sube', h.sube);
    url.searchParams.set('kasa', kasa);
    url.searchParams.set('v', String(v));
    if (devam) url.searchParams.set('devam', devam);
    const istekAni = Date.now();
    let res: { status: number; json: unknown; headers?: Headers };
    try {
      res = await signedFetch(env.lafmaliyetToken, 'GET', url, undefined, stokBelgeZamanlama.listeSuresiMs);
    } catch (e) {
      hataYaz(oku(), { metin: networkErrorText(e, PANEL_DENEYIN), tur: 'ag' }, now);
      is.bitir(false);
      return { ...sonuc, cekildi: false, neden: 'ulaşılamadı' };
    }
    const yanitAni = Date.now();
    if (oku().sifirlama !== d.sifirlama) {
      is.bitir(false);
      return { ...sonuc, cekildi: false, neden: 'deneme bitti' };
    }
    const liste = res.status === 200 ? listeOku(res.json, v, h.sube, istekAni, yanitAni) : null;
    if (!liste) {
      hataYaz(oku(), res.status === 200 ? { metin: 'Asil yönetim panelinin belge listesi beklenen biçimde değil', tur: 'ag' } : cekimHatasi(res.status, res.json, res.headers), now);
      is.bitir(false);
      return { ...sonuc, cekildi: false, neden: `durum ${res.status}` };
    }
    is.saatiOlc(liste);
    const okunan = liste.belgeler.map((x) => belgeOku(x, v));
    if (is.sayimdaEksikUrunVar(okunan)) {
      await opts.menuIsaretiniAl?.();
      await sayimdanOnceUrunler();
      if (oku().sifirlama !== d.sifirlama) {
        is.bitir(false);
        return { ...sonuc, cekildi: false, neden: 'deneme bitti' };
      }
    }
    // Sayfanın depoları belgelerinden önce, tek işlemde (belgenin depo kimliği aynı yanıtın depolarındadır)
    const depolar = liste.depolar;
    if (depolar !== null && tx((t) => depolariYaz(t, depolar, Date.now())) > 0) bus.publish({ topic: 'stock', kind: 'stok.hareket' });
    is.sayfa(okunan);
    sonuc.sayfa = sayfa + 1;
    isaret = liste.isaret;
    acik = liste.acik;
    acikSayimlar = liste.acikSayimlar;
    devam = liste.devam;
    if (!devam) break;
  }
  if (devam) {
    hataYaz(oku(), { metin: 'Belge listesi bitmedi (çok sayfa); sonraki turda sürecek', tur: 'ag' }, now);
    is.bitir(false);
    return { ...sonuc, cekildi: false, neden: 'sayfa sınırı' };
  }
  is.bitir(true);
  yaz({
    islenen: isaret,
    islenenBaglanti: baglantiIsareti,
    islenenBuild: buildNow(),
    islenenV: v,
    yeniden: false,
    acik,
    acikSayimlar,
    sonBasari: Date.now(),
    hata: null,
    hataTuru: null,
    hataIsaret: null,
    hataSayisi: 0,
    sonraki: 0,
  });
  console.info(`[stok belgesi] isaret=${isaret} sayfa=${sonuc.sayfa} uygulanan=${is.uygulananlar.length} sonuc=${is.sonuc} bekleyen=${is.bekleyenler.length}`);
  if (is.uygulananlar.length || is.sonuc || is.yeniBildirim) void stokBelgeKuyrugunuGonder();
  return { ...sonuc, uygulanan: is.uygulananlar.length, bekleyen: is.bekleyenler.length, sonuc: is.sonuc };
}

/**
 * Bir turun işlemesi: sayfaların belgeleri sırayla; bekleyenler ve `urun_yok` ya da `depo_yok` ile bekleyen mal kabul,
 * çıkış ve transfer sayısı tur boyunca
 */
class Islem {
  /** Bu turda ölçülen fark (panel − kasa); bildirimlerin anı bununla yazılır */
  private olculen = 0;
  /** Son dönemin farkı: sayımın anları bununla çevrilir, dönem sürdükçe değişmez */
  private fark = 0;
  private saatler: SaatDonemi[] = [];
  uygulananlar: number[] = [];
  sonuc = 0;
  yeniBildirim = false;
  /** `urun_yok` ya da `depo_yok` ile bekleyen mal kabul, çıkış ve transfer: varken sayımlar `onceki_belge` ile bekler */
  urunYok = 0;
  /** `depo_yok` ile bekleyen sayım: başka sayımı bekletmez, yeniden deneme tetiklerine girer (menü, gün) */
  sayimDepoYok = 0;
  bekleyenler: StokBekleyenBelgeDTO[] = [];
  private readonly denemede: Set<number>;
  private gruplar: Record<string, SayimGrubuKaydi[]>;
  private readonly baslangic: Durum;

  constructor(
    private readonly sube: string,
    private readonly kasa: string,
    private readonly v: number,
  ) {
    const dn = getSyncState<unknown>(DENEMEDE_UYGULANAN);
    this.denemede = new Set(Array.isArray(dn) ? dn.filter((x): x is number => typeof x === 'number') : []);
    this.baslangic = oku();
    this.gruplar = { ...(this.baslangic.gruplar ?? {}) };
  }

  /** Liste yanıtından ölçülen fark: belgeler son dönemin farkıyla işlenir */
  saatiOlc(o: { fark: number; pay: number }) {
    this.olculen = o.fark;
    this.saatler = saatOlcumuYaz(o, true);
    this.fark = this.saatler.at(-1)!.fark;
  }

  private readonly saat: HareketSaati = (yer, an) => panelAnina(this.saatler, yer, an) - this.fark;

  private baglam(): BildirimBaglami {
    return { v: this.v, sube: this.sube, kasa: this.kasa, egitim: trainingMode(), fark: this.olculen };
  }

  private bekle(b: { id: number; surum: number; tur: StokBelgeTuru | null }, neden: StokBekleyenBelgeDTO['neden'], sayi: number | null) {
    const now = Date.now();
    const fx = new Effects();
    const yazdi = tx((t) => durumuKuyrugaYaz(t, fx, b, neden, sayi, this.baglam(), now));
    fx.flush();
    if (yazdi) this.yeniBildirim = true;
    this.bekleyenler.push({ belge: b.id, tur: b.tur, surum: b.surum, neden, sayi, at: now });
    console.info(`[stok belgesi] belge=${b.id} surum=${b.surum} sonuc=bekliyor neden=${neden}${sayi !== null ? ` sayi=${sayi}` : ''}`);
  }

  /** Sayfada sonucu hesaplanacak bir sayımın sayılan ürünü kasada yok mu */
  sayimdaEksikUrunVar(okunan: ReturnType<typeof belgeOku>[]): boolean {
    return okunan.some((x) => x.ok && x.belge.durum === 'kasada' && !this.denemede.has(x.belge.id) && tx((t) => sayimdaEksikUrun(t, x.belge)));
  }

  /** Bir sayfanın belgeleri: önce mal kabul, çıkış ve transfer (onay anına göre), sonra sayımlar */
  sayfa(okunan: ReturnType<typeof belgeOku>[]) {
    const gecerli = okunan.filter((x): x is { ok: true; belge: StokBelgesi } => x.ok).map((x) => x.belge);
    for (const x of okunan) {
      if (x.ok) continue;
      if (x.id !== null && x.surum !== null) this.bekle({ id: x.id, surum: x.surum, tur: x.tur }, x.neden, null);
      else console.warn('[stok belgesi] kimliği okunamayan belge atlandı');
    }
    for (const b of islemeSirasi(gecerli)) this.isle(b);
  }

  private isle(b: StokBelgesi) {
    if (this.denemede.has(b.id)) return;
    const now = Date.now();
    if (b.durum === 'kasada') {
      if (this.urunYok) return this.bekle(b, 'onceki_belge', this.urunYok);
      const fx = new Effects();
      const id = String(b.id);
      const gruplar = { ...this.gruplar };
      const yazdi = tx((t) => {
        if (sonucYazildi(t, b)) return false;
        // Tanınmayan depo: sonuç hesaplanmaz (depo aynı yanıtın listesiyle gelince yeniden denenir)
        const depoYok = bilinmeyenDepolar(t, b);
        if (depoYok) return depoYok;
        const s = sayimSonucu(t, b, this.fark, now, urunHaritasi(t), this.saat);
        sonucuKuyrugaYaz(t, b, s, this.baglam(), now);
        if (s.gruplar.length) gruplar[id] = s.gruplar;
        else delete gruplar[id];
        // Belgenin grupları sonuçla aynı işlemde: onaylı belge aynı bölüşümle yeniden hesaplanır
        yazT(t, { gruplar: sonGruplar(gruplar) });
        console.info(`[stok belgesi] belge=${b.id} surum=${b.surum} sonuc=hesaplandi satir=${s.satirlar.length} kasada_yok=${s.kasadaYok.length} sayilmayan=${s.sayilmayanlar.length}`);
        return true;
      });
      fx.flush();
      if (typeof yazdi === 'number') {
        this.sayimDepoYok++;
        return this.bekle(b, 'depo_yok', yazdi);
      }
      if (yazdi) {
        this.gruplar = sonGruplar(gruplar);
        this.sonuc++;
        this.yeniBildirim = true;
      }
      return;
    }
    if (b.tur === 'sayim' && this.urunYok) {
      if (!tx((t) => uygulanmis(t, b.id))) this.bekle(b, 'onceki_belge', this.urunYok);
      return;
    }
    const fx = new Effects();
    const id = String(b.id);
    const kalanGruplar = { ...this.gruplar };
    delete kalanGruplar[id];
    const r = tx((t) => {
      if (uygulanmis(t, b.id)) return { tur: 'zaten' as const };
      const k = uygulamaKarari(t, b, { fark: this.fark, simdi: now, egitim: trainingMode(), seviye: this.v, harita: urunHaritasi(t), gruplar: b.tur === 'sayim' ? this.gruplar[id] : undefined, saat: this.saat });
      if (k.tur === 'bekle') return k;
      belgeyiUygula(t, fx, b, k, this.baglam(), now);
      if (id in this.gruplar) yazT(t, { gruplar: kalanGruplar });
      return { tur: 'uygulandi' as const, satir: k.uygulanan.length, uygulanmayan: k.uygulanmayan.length };
    });
    fx.flush();
    if (r.tur === 'bekle') {
      if ((r.neden === 'urun_yok' || r.neden === 'depo_yok') && b.tur !== 'sayim') this.urunYok++;
      else if (r.neden === 'depo_yok') this.sayimDepoYok++;
      return this.bekle(b, r.neden, r.sayi);
    }
    if (r.tur === 'uygulandi') {
      this.uygulananlar.push(b.id);
      this.yeniBildirim = true;
      delete this.gruplar[id];
      console.info(`[stok belgesi] belge=${b.id} surum=${b.surum} sonuc=uygulandi satir=${r.satir} uygulanmayan=${r.uygulanmayan}`);
    }
  }

  /**
   * Tur bitti: tamamlandıysa bekleyenler ve yeniden deneme bayrağı (`urun_yok` ya da `depo_yok` ile bekleyen belge) bu
   * turunkiyle değişir; belge uygulandıysa turda bir stok özeti (yarıda kalan turda da: uygulanan belge defterdedir);
   * ekranlara haber
   */
  bitir(tamam: boolean) {
    if (tamam) yaz({ bekleyenler: this.bekleyenler.slice(0, 50), urunYok: this.urunYok + this.sayimDepoYok > 0 });
    if (this.uygulananlar.length) {
      stokOzetiYazGuvenli('belge');
      belgeGunlugunuEsitle(this.uygulananlar);
    }
    if (this.uygulananlar.length || this.sonuc || this.bekleyenler.length || tamam) bus.publish({ topic: 'sync', kind: 'stok.belge' });
  }
}

// ─── Stok özeti (KP-24) ─────────────────────────────────────────────────────

/** Panelin `stok` alanını en son gönderdiği andan sonra özetin gidebildiği süre (sözleşme › Sıklık) */
const OZET_PANEL_MS = 24 * 3600_000;

/**
 * Stok özetini giden kutusuna yazar (sözleşme › Sıklık): yalnız mağaza kasasında, stok açık, panel bağlı ve şube seçiliyken
 * (kafede, stok kapalıyken, panel ya da şube yokken kayıt yok). Panelin `stok` alanını hiç göndermemesi yazmayı
 * engellemez (eski panel: kayıt bekler). Verilen işlemin içinde (`t`; "Denemeyi bitir") ya da kendi işleminde. Yazdıysa true
 */
export function stokOzetiYaz(neden: StokOzetNedeni, opts: { t?: Tx; gun?: string | null; now?: number } = {}): boolean {
  const now = opts.now ?? Date.now();
  const yazici = (t: Tx): boolean => {
    if (!configured() || !stokAcik(t)) return false;
    const sube = kasaSubesi();
    if (!sube) return false;
    const d = oku();
    // Deneme bitti: ayarlar aynı işlemde gerçek kullanıma döndü; özet deneme kipinde sayılmaz
    const egitim = neden === 'deneme_bitti' ? false : trainingMode();
    const k = ozetiKuyrugaYaz(t, { v: konusulan(d), sube, kasa: stokKasaKimligi(), egitim, fark: d.saatFarki ?? 0 }, neden, opts.gun ?? null, now);
    console.info(`[stok belgesi] ozet neden=${neden}${egitim ? ' egitim=1' : ''} urun=${k.ozet.urun} disarida=${k.ozet.disarida}`);
    return true;
  };
  return opts.t ? yazici(opts.t) : tx(yazici);
}

/** Hata dışarı çıkmayan özet yazımı: özet yazılamasa da belge turu, gün sonu ve "Denemeyi bitir" sürer */
export function stokOzetiYazGuvenli(neden: StokOzetNedeni, opts: { t?: Tx; gun?: string | null } = {}): boolean {
  try {
    return stokOzetiYaz(neden, opts);
  } catch (e) {
    console.warn('[stok belgesi] özet yazılamadı:', e instanceof Error ? e.message : e);
    return false;
  }
}

/** Gün kapandı (zamanlayıcının `day.closed` olayı): kapanan iş gününün özeti yazılır ve gönderilir */
export function stokOzetiGunSonu(): void {
  try {
    if (!hazir()) return;
  } catch {
    return;
  }
  const gun =
    db
      .select({ date: schema.businessDays.date })
      .from(schema.businessDays)
      .where(isNotNull(schema.businessDays.closedAt))
      .orderBy(desc(schema.businessDays.closedAt))
      .limit(1)
      .get()?.date ?? null;
  if (stokOzetiYazGuvenli('gun_sonu', { gun })) void stokBelgeKuyrugunuGonder();
}

// ─── Elle ve ekran ──────────────────────────────────────────────────────────

/** Yönetim › Stok açıldı: liste en sık 60 sn'de bir, arka planda */
export function stokBelgeEkranAcildi(now = Date.now()): void {
  if (!hazir()) return;
  const d = oku();
  if (Math.abs(now - (d.sonEkran ?? 0)) < STOK_BELGE_EKRAN_MS || !d.alan) return;
  yaz({ sonEkran: now });
  void stokBelgeTuru({ neden: 'ekran', now });
}

/** "Panelden belgeleri al"a kalan süre; kasanın saati geri alındıysa eski basış ileride kalır, beklenmez */
const elleKalan = (d: Durum, now: number) => Math.max(0, STOK_BELGE_ELLE_MS - Math.abs(now - (d.sonElle ?? 0)));

/** Elle alımın ön koşulu: kasa belge alabiliyor ve panel gönderiyor; değilse 409 */
function elleAlinabilir(): Durum {
  if (!hazir()) throw new HttpError(409, 'Bu kasa Asil yönetim paneline bağlı değil ya da stok kapalı', 'panel_bagli_degil');
  const d = oku();
  if (!d.alan) throw new HttpError(409, 'Asil yönetim paneli bu şubeye henüz stok belgesi göndermiyor; bağlantı sorusunu bekleyin', 'stok_alan_yok');
  return d;
}

/** Ürünü kasada olmadığı için bekleyen belgeler */
const urunuEksikler = () => (oku().bekleyenler ?? []).filter((b) => b.neden === 'urun_yok').map((b) => b.belge);

/**
 * Ürün listesini "Menüyü yenile"nin yoluyla yeniler ve ürünü eksik belgeleri yeniden dener. `listeYeni`: belge listesi bu
 * basışta alındı, ürünlerde değişen olmadıysa bir daha istenmez
 */
async function urunleriYenile(user: { id: string; name: string }, eksik: number[], listeYeni: boolean): Promise<StokUrunYenilemeDTO> {
  const r = await belgeIcinYenile(user);
  if (r.durum !== 'yenilendi') return r;
  if (r.degisti || !listeYeni) {
    // Ürünler inmeden başlamış tur belgeyi eski ürünlerle bırakmış olabilir: biter, sonra yenisi. Ürünlerin uygulanmasıyla
    // başlayan tura (`stokBelgeTetik`) katılınır
    if (calisanNeden !== 'menu') await calisan;
    await stokBelgeTuru({ neden: 'elle' });
  }
  if (oku().hata) return { durum: 'yenilendi', islenen: [], kalan: [] };
  return { durum: 'yenilendi', islenen: tx((t) => eksik.filter((id) => uygulanmis(t, id))), kalan: urunuEksikler() };
}

/** "Panelden belgeleri al": en sık 30 sn; çekimi bekler, durumu döner. Ürünü kasada olmayan belge kaldıysa ürünleri de yeniler */
export async function stokBelgeleriElleAl(user: { id: string; name: string }, now = Date.now()): Promise<StokBelgeDurumuDTO> {
  const d = elleAlinabilir();
  const kalan = elleKalan(d, now);
  // Süre ayrıca sayı olarak gider: İngilizce arayüz iletiyi kendi dilinde, süresiyle yazar (src/lib/api.ts hataCevirisi)
  if (kalan > 0) throw new HttpError(429, `Az önce alındı; ${Math.ceil(kalan / 1000)} saniye sonra yeniden deneyin`, 'rate_limited', { beklemeSn: Math.ceil(kalan / 1000) });
  // Panelin Retry-After'ı sürerken düğme de istek atmaz (saatlik beklemeyi ise aşar: sözleşme §4l "Uygulamada")
  const bekle = d.hataTuru === 'hiz' && !vaktiGeldi(d.sonraki ?? 0, now) ? (d.sonraki ?? 0) - now : 0;
  if (bekle > 0) throw new HttpError(429, `Asil yönetim paneli çok istek geldiğini söyledi; ${Math.ceil(bekle / 1000)} saniye sonra yeniden deneyin`, 'rate_limited', { beklemeSn: Math.ceil(bekle / 1000) });
  yaz({ sonElle: now });
  await stokBelgeTuru({ neden: 'elle', now });
  // Liste alınamadıysa bekleyenler eskidir: ürün listesi istenmez
  const eksik = oku().hata || !menuYenilenir() ? [] : urunuEksikler();
  const urunler = eksik.length ? await urunleriYenile(user, eksik, true) : null;
  if (devirAcik()) {
    tx((t) => gecisleriYenidenDene(t, kasaSubesi(), HIZ_METNI, now));
    await devirTuru(true, now);
  } else await stokBelgeKuyrugunuGonder();
  return { ...stokBelgeDurumu(now), ...(urunler ? { urunler } : {}) };
}

/** "Ürünleri yenile" (ürünü kasada olmayan belgenin satırında): ürünleri yeniler, belgeleri yeniden dener. Bekleyen kalmadıysa istek yok */
export async function stokUrunleriniYenile(user: { id: string; name: string }): Promise<StokBelgeDurumuDTO> {
  elleAlinabilir();
  const eksik = urunuEksikler();
  if (!eksik.length) return stokBelgeDurumu();
  const urunler = await urunleriYenile(user, eksik, false);
  await stokBelgeKuyrugunuGonder();
  return { ...stokBelgeDurumu(), urunler };
}

/** Yönetim › Stok'un "Panelden gelen belgeler" kartı */
export function stokBelgeDurumu(now = Date.now()): StokBelgeDurumuDTO {
  const d = oku();
  // Sayımın ayrıntısı (`detail`) okunmaz: tam sayımda büyüktür, ekranda yeri yok
  const D = schema.stockDocsApplied;
  const uygulananlar = db
    .select({ panelDocId: D.panelDocId, kind: D.kind, isaret: D.isaret, appliedAt: D.appliedAt, egitim: D.egitim, reportedAt: D.reportedAt })
    .from(D)
    .orderBy(desc(schema.stockDocsApplied.appliedAt))
    .limit(20)
    .all()
    .map((r) => {
      const kayit = db
        .select({ payload: schema.outbox.payload })
        .from(schema.outbox)
        .where(and(eq(schema.outbox.target, STOK_BELGE_HEDEF), eq(schema.outbox.dedupeKey, `uygulandi:${r.panelDocId}`)))
        .get()?.payload as BildirimKaydi | undefined;
      return { belge: r.panelDocId, tur: r.kind, surum: r.isaret, at: r.appliedAt, egitim: r.egitim, uygulanmayan: kayit?.ozet.uygulanmayan ?? 0, bildirildi: r.reportedAt != null };
    });
  const etiketlik = etiketlikBelgeler(uygulananlar.map((u) => u.belge));
  const sube = kasaSubesi();
  const devir = tx((t) => devirDurumu(t, sube));
  const arsiv = arsivSorunu();
  const eksik = devirAcik(d) ? eksikUyarisi() : null;
  return {
    bagli: !!hazir(),
    panelStok: !!d.alan,
    sonDeneme: d.sonDeneme ?? null,
    sonBasari: d.sonBasari ?? null,
    hata: d.hata ?? null,
    elleKalan: elleKalan(d, now),
    uygulananlar: uygulananlar.map((u) => (etiketlik.has(u.belge) ? { ...u, etiket: true as const } : u)),
    bekleyenler: d.bekleyenler ?? [],
    gidecek: tx((t) => gidecekBildirim(t, sube)),
    acik: acikBelgeler(d),
    ...(devir ? { devir } : {}),
    ...(arsiv ? { arsiv } : {}),
    ...(eksik ? { eksik } : {}),
  };
}

// ─── Kasadan okutma (KP-55) ─────────────────────────────────────────────────

/** Panelde açık, kasadan okutulabilen belgeler: yalnız kasa hazırken ve panel `stok` alanını gönderirken */
function acikBelgeler(d: Durum = oku()): StokAcikBelgeDTO[] {
  return hazir() && d.alan ? (d.acik ?? []) : [];
}

/**
 * Panelde açık sayım var mı (KS35; kör sayım: sayan, açık sayımın kapsamındaki ürünün beklenen adedini hiçbir yanıtta
 * almaz). Son başarılı listeden; açık belgelerle aynı koşulla (kasa hazır ve panel `stok` alanını gönderiyor). Kasa
 * bölüm sayımının ürünlerini bitişe dek bilmez: herhangi bir açık sayım bütün adetleri gizler
 */
export function stokSayimiAcik(): boolean {
  const d = oku();
  return !!d.acikSayimlar?.length && !!hazir() && !!d.alan;
}

/** Açık olmayan belgenin hata kodu: eski `/mal-kabul` yolunda eski istemcinin bildiği kod */
export type KapaliBelgeKodu = 'belge_kapali' | 'mal_kabul_kapali';

/**
 * Okutulacak belge açık mı: değilse 409 (kasa listeyi yeniden alınca görünür). Deneme modunda (kurulum modu ya da eğitim
 * cihazı) okutma yok: olay gövdesinde `egitim` alanı yok, okutma panelin gerçek belgesine yazılırdı (409 `training_mode`)
 */
function acikBelge(belge: number, kapaliKodu: KapaliBelgeKodu): { sube: string; tur: StokOkutmaTuru } {
  if (trainingMode()) throw new HttpError(409, ileti('hata.okutma_deneme'), 'training_mode');
  const h = hazir();
  if (!h) throw new HttpError(409, 'Bu kasa Asil yönetim paneline bağlı değil ya da stok kapalı', 'panel_bagli_degil');
  const b = acikBelgeler().find((x) => x.belge === belge);
  if (!b) throw new HttpError(409, ileti('hata.belge_kapali', { belge }), kapaliKodu);
  return { sube: h.sube, tur: b.tur };
}

const kisiAdi = (ad: string) => ad.trim().slice(0, 60) || null;

function okutmaDto(k: OlayKaydi, at: number): StokOkutmaDTO {
  return { id: k.olay.id, ad: k.ozet.ad, barkod: k.olay.barkod, adet: k.olay.adet, at, durum: 'bekliyor', geriAlinan: k.olay.geriAlinan, geriAlindi: false };
}

/** Okutmayı yazar, panele haber verir ve toplu gönderimi kurar */
function okutmaYaz(k: OlayKaydi, now: number) {
  tx((t) => okutmayiKuyrugaYaz(t, k, now));
  bus.publish({ topic: 'sync', kind: 'stok.belge' });
  console.info(`[stok belgesi] okutma belge=${k.baglam.belge}${k.olay.geriAlinan ? ' geri_alma' : ''}`);
  olayGonderiminiKur();
}

/** Kasaya gelen okutma: `id` sayfanın ürettiği kimlik (eski sayfada yok), `gecikme` okutmadan bu isteğe geçen süre (ms) */
export interface OkutmaGirdisi {
  kod: string;
  adet: number;
  id?: string;
  gecikme?: number;
}

/**
 * Aynı kimlikle yeniden gelen okutma (yanıtı kaybolan istek, yenilenen sayfa, ikinci sekme): yazılmış kaydın bugünkü hali
 * döner, yeni olay doğmaz. Kimlik okutmanın kendisidir: aynı kasada, aynı belgede, aynı kod ve adetle gelmelidir; değilse
 * 409 `okutma_kimligi`. Kimlik kasada yoksa null
 */
function yazilmisOkutma(belge: number, id: string, kod: string, adet: number): StokOkutmaDTO | null {
  const kasa = stokKasaKimligi();
  return tx((t) => {
    const k = kimlikKaydi(t, id);
    if (!k) return null;
    const ayni = k.baglam.belge === belge && k.baglam.kasa === kasa && !k.olay.geriAlinan && k.olay.barkod === kod && k.olay.adet === adet;
    const o = ayni ? belgeOkutmasi(t, belge, id) : null;
    if (!o) throw new HttpError(409, ileti('hata.okutma_kimligi'), 'okutma_kimligi');
    return { ...okutmaDto(o.kayit, o.at), durum: o.durum, geriAlindi: o.geriAlindi };
  });
}

/**
 * Kasada okutulan kod panelin açık belgesine (POST /api/stock/belge/:belge/okut): olay bir kez kimliklenir, giden kutusuna
 * yazılır. Kasada tek ürüne eşleşen kodda ürünün adı ve perakende kimliği; eşleşmeyen kod yalnız okunduğu gibi gider (panel
 * kendi kataloğuyla eşler). Kimlik belgenin açık olup olmadığından önce sorulur: okutma yazıldıktan sonra kapanan belgede de
 * yeniden gelen istek okutmanın sayıldığını öğrenir. Olayın anı okutmanın anıdır: geç ulaşan okutma `gecikme` kadar geriye
 */
export function belgeyeOkut(user: { name: string }, belge: number, girdi: OkutmaGirdisi, kapaliKodu: KapaliBelgeKodu = 'belge_kapali', now = Date.now()): StokOkutmaDTO {
  const kod = okutmaKodu(girdi.kod);
  const id = girdi.id?.toLowerCase();
  const yazilmis = id ? yazilmisOkutma(belge, id, kod, girdi.adet) : null;
  if (yazilmis) return yazilmis;
  const h = acikBelge(belge, kapaliKodu);
  if (!kod) throw new HttpError(400, ileti('hata.okutma_kod_bos'), 'kod_bos');
  const urun = tx((t) => okutulanUrun(t, kod));
  // Panel kesirli birimli ürünün olayını yazmaz (`adetle_sayilmiyor`, yanıtta sessiz): kasa bildiği ürünü baştan reddeder
  if (urun?.kesirli) throw new HttpError(409, ileti('hata.okutma_kesirli'), 'adetle_sayilmiyor');
  const k: OlayKaydi = {
    yol: OLAY_TURU,
    baglam: { v: konusulan(), sube: h.sube, kasa: stokKasaKimligi(), belge },
    olay: {
      id: id ?? randomUUID(),
      perakendeId: urun?.perakendeId ?? null,
      barkod: kod,
      adet: girdi.adet,
      geriAlinan: null,
      bolum: null,
      kisi: kisiAdi(user.name),
      zaman: new Date(now - Math.min(girdi.gecikme ?? 0, STOK_OLAY_GECIKME_EN_COK_MS)).toISOString(),
    },
    ozet: { ad: urun?.ad ?? null, tur: h.tur },
  };
  okutmaYaz(k, now);
  return okutmaDto(k, now);
}

/** Okutmanın geri alınması (POST /api/stock/belge/:belge/geri-al): asıl olayın eksi adediyle yeni olay (sözleşme › Olay) */
export function okutmayiGeriAl(user: { name: string }, belge: number, olay: string, kapaliKodu: KapaliBelgeKodu = 'belge_kapali', now = Date.now()): StokOkutmaDTO {
  const h = acikBelge(belge, kapaliKodu);
  const o = tx((t) => belgeOkutmasi(t, belge, olay));
  if (!o) throw new HttpError(404, ileti('hata.okutma_yok'), 'okutma_yok');
  if (o.kayit.olay.geriAlinan || o.durum === 'yazilmadi' || o.geriAlindi) throw new HttpError(409, ileti('hata.okutma_geri_alinamaz'), 'okutma_geri_alinamaz');
  const asil = o.kayit.olay;
  const k: OlayKaydi = {
    yol: OLAY_TURU,
    baglam: { v: konusulan(), sube: h.sube, kasa: stokKasaKimligi(), belge },
    olay: { id: randomUUID(), perakendeId: asil.perakendeId, barkod: asil.barkod, adet: -asil.adet, geriAlinan: asil.id, bolum: null, kisi: kisiAdi(user.name), zaman: new Date(now).toISOString() },
    ozet: { ad: o.kayit.ozet.ad, tur: h.tur },
  };
  okutmaYaz(k, now);
  return okutmaDto(k, now);
}

/** Okutma penceresi (GET /api/stock/belge/:belge): yalnız bu kasanın okuttukları (kör sayım: beklenen ve stok yok) */
export function belgeOkutmaDurumu(belge: number): StokBelgeOkutmalariDTO {
  const acik = acikBelgeler().some((b) => b.belge === belge);
  return tx((t) => belgeOkutmalari(t, belge, acik, trainingMode()));
}

let olayZamani: ReturnType<typeof setTimeout> | null = null;

/** Toplu gönderim: 20 bekleyen olayda hemen, yoksa ilk olaydan 2 sn sonra (sözleşme › Sıklık) */
function olayGonderiminiKur() {
  if (tx((t) => bekleyenOkutma(t)) >= STOK_OLAY_TOPLU) {
    if (olayZamani) clearTimeout(olayZamani);
    olayZamani = null;
    void stokBelgeKuyrugunuGonder();
    return;
  }
  if (olayZamani) return;
  olayZamani = setTimeout(() => {
    olayZamani = null;
    void stokBelgeKuyrugunuGonder();
  }, stokBelgeZamanlama.olayBekleMs);
  (olayZamani as { unref?: () => void }).unref?.();
}

// ─── Giden kutusu ───────────────────────────────────────────────────────────

export type BildirimSonucu = { ok: true } | { ok: false; metin: string; bekle: number; kalici?: boolean; dusur?: string };

/** Panelin bildirim yanıtı → kaydın sonucu (sözleşme › Hata kodları, §4.14'ün tekrar kuralları) */
export function stokBildirimYaniti(status: number, json: unknown, headers: Pick<Headers, 'get'> | undefined, deneme: number): BildirimSonucu {
  const b = (json && typeof json === 'object' ? json : {}) as { ok?: unknown; error?: unknown; field?: unknown };
  if (status === 200) {
    if (b.ok === true) return { ok: true };
    return { ok: false, metin: 'Adresten Asil yönetim paneli yanıtı gelmedi (HTTP 200, beklenen gövde yok)', bekle: stokBelgeZamanlama.bildirimBekleme(deneme) };
  }
  const kod = typeof b.error === 'string' ? b.error : null;
  if (status === 404 && kod === 'belge_yok') return { ok: false, metin: 'Belge panelde yok', bekle: PARK_MS, dusur: kod };
  if (status === 409 && (kod === 'belge_degisti' || kod === 'baska_kasa' || kod === 'belge_kapali')) {
    const metin = kod === 'baska_kasa' ? 'Belge başka bir kasaya ait' : kod === 'belge_kapali' ? 'Belge okutmaya kapalı' : 'Belge panelde değişti; yeni sürümüyle yeniden alınacak';
    return { ok: false, metin, bekle: PARK_MS, dusur: kod };
  }
  if (status === 400) return { ok: false, metin: `Asil yönetim paneli bildirimi kabul etmedi${typeof b.field === 'string' ? ` (alan: ${b.field.slice(0, 40)})` : ''}`, bekle: PARK_MS, kalici: true };
  if (status === 413) return { ok: false, metin: 'Bildirim Asil yönetim paneli için çok büyük', bekle: PARK_MS, kalici: true };
  if (status === 429) return { ok: false, metin: HIZ_METNI, bekle: hizBeklemesi(headers) };
  if (status === 409 && kod === 'wrong_branch') return { ok: false, metin: yanlisSubeMetni(json), bekle: SAATLIK_MS };
  if (status === 401 || status === 404 || status === 409 || status === 503) return { ok: false, metin: httpErrorText(status, json), bekle: SAATLIK_MS };
  return { ok: false, metin: httpErrorText(status, json), bekle: stokBelgeZamanlama.bildirimBekleme(deneme) };
}

let yolda: Promise<{ sent: number; failed: number }> | null = null;

/**
 * Vakti gelmiş bildirimleri sırayla gönderir (dakikalık iş, tur sonu, internet dönüşü). Panel bağlantısı yoksa ya da
 * internet yoksa denenmez. Stok sonradan kapansa da kuyrukta kalanlar gider
 */
export function stokBelgeKuyrugunuGonder(): Promise<{ sent: number; failed: number }> {
  if (!configured() || internetState().state === 'yok') return Promise.resolve({ sent: 0, failed: 0 });
  if (yolda) return yolda.then(() => stokBelgeKuyrugunuGonder());
  yolda = gonder()
    .catch((e) => {
      console.warn('[stok belgesi] bildirim gönderilemedi:', e instanceof Error ? e.message : e);
      return { sent: 0, failed: 0 };
    })
    .finally(() => {
      yolda = null;
    });
  return yolda;
}

async function gonder(): Promise<{ sent: number; failed: number }> {
  let sent = 0;
  let failed = 0;
  // Kasanın saati ileriyken yazılan vakit (en uzun beklemeden de sonrası; park edilenin yanıtı doludur) beklenmez
  const O = schema.outbox;
  const vakti = or(lte(O.nextAttemptAt, Date.now()), and(isNull(O.response), gt(O.nextAttemptAt, olaganDisiVakit(Date.now()))));
  const due = db
    .select()
    .from(O)
    .where(and(eq(O.target, STOK_BELGE_HEDEF), ne(O.kind, OLAY_TURU), isNull(O.sentAt), vakti, subeninKaydi(kasaSubesi())))
    .orderBy(asc(schema.outbox.id))
    .limit(20)
    .all();
  for (const row of due) {
    if (row.kind === OZET_TURU) {
      const o = await ozetiGonder(row);
      sent += o.sent;
      failed += o.failed;
      continue;
    }
    const k = row.payload as BildirimKaydi | null;
    if (!k || typeof k !== 'object' || !k.govde || !['sonuc', 'durum', 'uygulandi'].includes(k.yol)) {
      db.update(schema.outbox).set({ lastError: 'Kayıt okunamadı', nextAttemptAt: Date.now() + PARK_MS, response: { reddedildi: true } }).where(eq(schema.outbox.id, row.id)).run();
      continue;
    }
    // Deneme bitişi, önceki kaydın yanıtı beklenirken sonucu kaldırmış olabilir: eski defterin sonucu artık gitmez
    if (k.yol === 'sonuc' && !db.select({ id: schema.outbox.id }).from(schema.outbox).where(eq(schema.outbox.id, row.id)).get()) continue;
    const url = new URL(`/api/panel/pos/stok/belge/${k.yol}`, env.lafmaliyetUrl);
    url.searchParams.set('sube', String(k.govde.sube));
    const deneme = row.attempts + 1;
    let s: BildirimSonucu;
    try {
      const res = await signedFetch(env.lafmaliyetToken, 'POST', url, k.govde, stokBelgeZamanlama.gonderSuresiMs);
      s = stokBildirimYaniti(res.status, res.json, res.headers, deneme);
    } catch (e) {
      // Zaman aşımında panel yazmış olabilir: aynı anahtarla yeniden denenir, panel tekrar der
      s = { ok: false, metin: networkErrorText(e), bekle: stokBelgeZamanlama.bildirimBekleme(deneme) };
    }
    const now = Date.now();
    if (s.ok) {
      tx((t) => {
        t.update(schema.outbox).set({ sentAt: now, attempts: deneme, lastError: null }).where(eq(schema.outbox.id, row.id)).run();
        if (k.yol === 'uygulandi') uygulandiBildirildi(t, k.govde.belge, now);
      });
      sent++;
    } else {
      const fx = new Effects();
      tx((t) => {
        t.update(schema.outbox)
          .set({ attempts: deneme, lastError: s.metin, nextAttemptAt: now + s.bekle, response: s.dusur ? { dusuruldu: s.dusur } : s.kalici ? { reddedildi: true } : null })
          .where(eq(schema.outbox.id, row.id))
          .run();
        if (s.kalici || s.dusur === 'baska_kasa') {
          fx.audit(t, {
            action: s.kalici ? 'stok.bildirim_reddedildi' : 'stok.baska_kasa',
            severity: 'uyari',
            entity: 'stok_belge',
            entityId: String(k.govde.belge),
            message: `Stok belgesi #${k.govde.belge} (sürüm ${k.govde.surum}) bildirimi Asil yönetim paneline gitmedi: ${s.metin}`,
            data: { belge: k.govde.belge, surum: k.govde.surum, yol: k.yol },
          });
        }
      });
      fx.flush();
      failed++;
    }
    console.info(`[stok belgesi] bildirim=${k.yol} belge=${k.govde.belge} surum=${k.govde.surum} sonuc=${s.ok ? 'ok' : s.dusur ? `dusuruldu:${s.dusur}` : s.kalici ? 'ret' : 'bekliyor'}`);
  }
  const d = oku();
  const g = await gecisleriGonder({ seviye: d.alan ? konusulan(d) : 0, sureMs: stokBelgeZamanlama.gonderSuresiMs, bekleme: stokBelgeZamanlama.bildirimBekleme });
  const tr = await transferleriGonder({ sureMs: stokBelgeZamanlama.gonderSuresiMs, bekleme: stokBelgeZamanlama.bildirimBekleme });
  const o = await olaylariGonder();
  sent += o.sent + g.sent + tr.sent;
  failed += o.failed + g.failed + tr.failed;
  if (sent || failed) bus.publish({ topic: 'sync', kind: 'stok.belge' });
  return { sent, failed };
}

/**
 * Denemeyi sayımları koruyarak bitirmenin giden kutusu adımı, satışların silindiği işlemin içinde. Panelin reddettiği
 * `uygulandi` bildirimleri yeniden sıraya girer (düşürülenler düşmüş kalır). Gönderilmemiş sayım sonuçları deneme defteriyle
 * hesaplanmıştır: kalkar, saklanan gruplar boşalır, son işlenen işaret unutulur; sonraki bağlantı sorusu
 * listeyi yeniden çeker ve sonuçlar kalan defterle yeniden hesaplanır. Durum bildirimleri ve okutmalar kalır
 */
export function denemeBitisineHazirla(t: Tx, now = Date.now()): void {
  const O = schema.outbox;
  const bekleyen = and(eq(O.target, STOK_BELGE_HEDEF), isNull(O.sentAt));
  const reddedilen = t
    .select({ id: O.id, response: O.response })
    .from(O)
    .where(and(bekleyen, eq(O.kind, 'uygulandi'), isNotNull(O.response)))
    .all()
    .filter((r) => r.response?.reddedildi === true);
  for (const r of reddedilen) t.update(O).set({ response: null, lastError: null, attempts: 0, nextAttemptAt: now }).where(eq(O.id, r.id)).run();
  t.delete(O).where(and(bekleyen, eq(O.kind, 'sonuc'))).run();
  yazT(t, { gruplar: {}, islenen: null, islenenBaglanti: null, sifirlama: (oku().sifirlama ?? 0) + 1 });
}

const OZET_NEDEN_METNI: Record<StokOzetNedeni, string> = { gun_sonu: 'gün sonu', belge: 'belge uygulaması', deneme_bitti: 'deneme bitti' };

/**
 * Bekleyen stok özeti (kuyrukta tek kayıt): panel son 24 saatte bağlantı yanıtında `stok` göndermediyse beklenir (istek
 * yok). Gövde kayıttan, her denemede aynı. Sonuç kayda yalnız kayıt hâlâ oradaysa yazılır (yoldayken yenisi geldiyse eski
 * kayıt silinmiştir). 400 ve 413 kalıcı: kayıt bekler, denetim kaydı (`stok.bildirim_reddedildi`); sonraki özet yerine geçer
 */
async function ozetiGonder(row: typeof schema.outbox.$inferSelect): Promise<{ sent: number; failed: number }> {
  const k = row.payload as OzetKaydi | null;
  if (!ozetKaydiMi(k)) {
    db.update(schema.outbox).set({ lastError: 'Kayıt okunamadı', nextAttemptAt: Date.now() + PARK_MS, response: { reddedildi: true } }).where(eq(schema.outbox.id, row.id)).run();
    return { sent: 0, failed: 0 };
  }
  const panelAt = oku().panelAt ?? null;
  if (panelAt == null || Date.now() - panelAt > OZET_PANEL_MS) return { sent: 0, failed: 0 };
  const url = new URL('/api/panel/pos/stok/ozet', env.lafmaliyetUrl);
  url.searchParams.set('sube', String(k.govde.sube));
  const deneme = row.attempts + 1;
  let s: BildirimSonucu;
  try {
    const res = await signedFetch(env.lafmaliyetToken, 'POST', url, k.govde, stokBelgeZamanlama.gonderSuresiMs);
    s = stokBildirimYaniti(res.status, res.json, res.headers, deneme);
  } catch (e) {
    // Zaman aşımında panel yazmış olabilir: aynı anahtarla yeniden denenir, panel tekrar der
    s = { ok: false, metin: networkErrorText(e), bekle: stokBelgeZamanlama.bildirimBekleme(deneme) };
  }
  const now = Date.now();
  const fx = new Effects();
  const yazildi = tx((t) => {
    const simdiki = t.select({ id: schema.outbox.id }).from(schema.outbox).where(eq(schema.outbox.id, row.id)).get();
    if (!simdiki) return false;
    if (s.ok) {
      t.update(schema.outbox).set({ sentAt: now, attempts: deneme, lastError: null }).where(eq(schema.outbox.id, row.id)).run();
      return true;
    }
    t.update(schema.outbox)
      .set({ attempts: deneme, lastError: s.metin, nextAttemptAt: now + s.bekle, response: s.dusur ? { dusuruldu: s.dusur } : s.kalici ? { reddedildi: true } : null })
      .where(eq(schema.outbox.id, row.id))
      .run();
    if (s.kalici) {
      const saat = /\(alan: an\)/.test(s.metin) ? '; kasanın saati Asil yönetim panelininkinden ileri görünüyor, saati denetleyin' : '';
      fx.audit(t, {
        action: 'stok.bildirim_reddedildi',
        severity: 'uyari',
        entity: 'stok_ozet',
        entityId: k.govde.neden,
        message: `Stok özeti (${OZET_NEDEN_METNI[k.govde.neden] ?? k.govde.neden}) Asil yönetim paneline gitmedi: ${s.metin}${saat}. Sonraki özet bunun yerine gider`,
        data: { yol: OZET_TURU, neden: k.govde.neden, urun: k.ozet?.urun ?? null },
      });
    }
    return true;
  });
  fx.flush();
  console.info(`[stok belgesi] bildirim=ozet neden=${k.govde.neden} sonuc=${!yazildi ? 'yerine_yenisi' : s.ok ? 'ok' : s.kalici ? 'ret' : 'bekliyor'}`);
  return s.ok ? { sent: 1, failed: 0 } : { sent: 0, failed: 1 };
}

/**
 * Olay gönderiminin 200 yanıtındaki sayılar (`{ ok, simdi, yazilan, yinelenen }`). Sayılar okunamazsa gönderim bütünüyle yazılmış
 * sayılır (eski panel ya da bozuk yanıt; yanlış "denetleyin" uyarısı verilmez)
 */
function olayYaniti(json: unknown, gonderilen: number): { yazilan: number; yinelenen: number } {
  const o = json && typeof json === 'object' ? (json as { yazilan?: unknown; yinelenen?: unknown }) : {};
  const sayi = (v: unknown) => (typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : null);
  const yazilan = sayi(o.yazilan);
  const yinelenen = sayi(o.yinelenen);
  return yazilan == null || yinelenen == null ? { yazilan: gonderilen, yinelenen: 0 } : { yazilan, yinelenen };
}

/** Denetim kaydında belgenin türü (kayıt Türkçe tutulur) */
const OKUTMA_TUR_ADI: Record<StokOkutmaTuru, string> = { sayim: 'Sayım', mal_kabul: 'Mal kabul', cikis: 'Stok çıkışı' };
const okutulanBelge = (k: OlayKaydi) => `${OKUTMA_TUR_ADI[k.ozet.tur ?? 'mal_kabul']} #${k.baglam.belge}`;

/** Bir gönderimde en çok bu kadar olay (sözleşme: 200 olay ve 64 KB; uzun kod ve adla 100 olay 40 KB'ın altında) */
const OLAY_GONDERIM_EN_COK = 100;

/**
 * Bekleyen okutmalar (KP-55): belge başına, eskisi önce, en çok 100 olaylık gövdelerle. Belgenin en eski bekleyen olayının
 * vakti gelmediyse belge beklemeye devam eder (sıra bozulmaz). Başarısız gövdenin sonucu belgenin kalan olaylarına da
 * yazılır: hepsi birlikte bekler ya da düşer (`belge_kapali`). Gövdenin seviyesi gönderim anında konuşulandır (olayın biçimi
 * bütün seviyelerde aynı): okutma beklerken seviye değişse de geri alması aynı sırada kalır, asıl olaydan önce gitmez
 */
async function olaylariGonder(): Promise<{ sent: number; failed: number }> {
  let sent = 0;
  let failed = 0;
  // Deneme modunda okutma gönderilmez. Deneme açılmadan önce okutulanlar gerçek okutmadır: düşürülmez, kuyrukta bekler ve
  // deneme kapanınca gider (belge o arada kapandıysa panel `belge_kapali` der, "yazılmadı" olur)
  if (trainingMode()) return { sent, failed };
  const now = Date.now();
  const rows = db
    .select()
    .from(schema.outbox)
    .where(and(eq(schema.outbox.target, STOK_BELGE_HEDEF), eq(schema.outbox.kind, OLAY_TURU), isNull(schema.outbox.sentAt), isNull(schema.outbox.response)))
    .orderBy(asc(schema.outbox.id))
    .limit(1000)
    .all();
  const gruplar = new Map<string, typeof rows>();
  for (const r of rows) {
    if (!olayKaydiMi(r.payload)) {
      db.update(schema.outbox).set({ lastError: 'Kayıt okunamadı', nextAttemptAt: now + PARK_MS, response: { reddedildi: true } }).where(eq(schema.outbox.id, r.id)).run();
      continue;
    }
    const b = r.payload.baglam;
    const anahtar = `${b.belge}|${b.sube}|${b.kasa}`;
    const g = gruplar.get(anahtar);
    if (g) g.push(r);
    else gruplar.set(anahtar, [r]);
  }
  for (const g of gruplar.values()) {
    if (!vaktiGeldi(g[0]!.nextAttemptAt, now)) continue;
    for (let i = 0; i < g.length; i += OLAY_GONDERIM_EN_COK) {
      const parca = g.slice(i, i + OLAY_GONDERIM_EN_COK);
      const b = (parca[0]!.payload as OlayKaydi).baglam;
      const url = new URL('/api/panel/pos/stok/belge/olaylar', env.lafmaliyetUrl);
      url.searchParams.set('sube', b.sube);
      const deneme = parca[0]!.attempts + 1;
      let s: BildirimSonucu | { ok: true; olay: { yazilan: number; yinelenen: number } };
      let govdeAni = '';
      try {
        // Gövde her denemede kurulur: `gonderim` kuyrukta beklemeyi saymasın (sözleşme › Bildirimler)
        govdeAni = new Date().toISOString();
        const govde = { v: konusulan(), sube: b.sube, kasa: b.kasa, belge: b.belge, gonderim: govdeAni, olaylar: parca.map((r) => (r.payload as OlayKaydi).olay) };
        const res = await signedFetch(env.lafmaliyetToken, 'POST', url, govde, stokBelgeZamanlama.gonderSuresiMs);
        const y = stokBildirimYaniti(res.status, res.json, res.headers, deneme);
        s = y.ok ? { ...y, olay: olayYaniti(res.json, parca.length) } : y;
      } catch (e) {
        // Zaman aşımında panel yazmış olabilir: aynı olay kimlikleriyle yeniden denenir, panel yinelenen der
        s = { ok: false, metin: networkErrorText(e), bekle: stokBelgeZamanlama.bildirimBekleme(deneme) };
      }
      const t1 = Date.now();
      if (s.ok) {
        // Panel olay başına reddi (adetle sayılmayan ürün, çok yüksek toplam, bulunamayan geri alma) 200 içinde sayıyla bildirir:
        // yazılan ve yinelenen gönderilenden azsa gönderimin kayıtları "panelde denetleyin" olur, denetim kaydına yazılır
        const eksik = s.ok && 'olay' in s ? Math.max(0, parca.length - s.olay.yazilan - s.olay.yinelenen) : 0;
        const fx = new Effects();
        tx((t) => {
          t.update(schema.outbox)
            .set({ sentAt: t1, attempts: deneme, lastError: null, response: eksik ? { eksik, gonderim: govdeAni } : null })
            .where(inArray(schema.outbox.id, parca.map((r) => r.id)))
            .run();
          if (eksik) {
            fx.audit(t, {
              action: 'stok.okutma_eksik',
              severity: 'uyari',
              entity: 'stok_belge',
              entityId: String(b.belge),
              message: `${okutulanBelge(parca[0]!.payload as OlayKaydi)}: Asil yönetim paneli kasadan gönderilen ${parca.length} okutmanın ${eksik} tanesini yazmadı (adetle sayılmayan ürün, çok yüksek toplam ya da bulunamayan geri alma olabilir); panelde belgeyi denetleyin`,
              data: { belge: b.belge, olay: parca.length, eksik, yol: OLAY_TURU },
            });
          }
        });
        fx.flush();
        sent += parca.length;
        console.info(`[stok belgesi] bildirim=olaylar belge=${b.belge} olay=${parca.length} sonuc=ok${eksik ? ` eksik=${eksik}` : ''}`);
        continue;
      }
      const kalan = g.slice(i);
      const fx = new Effects();
      tx((t) => {
        t.update(schema.outbox)
          .set({ attempts: deneme, lastError: s.metin, nextAttemptAt: t1 + s.bekle, response: s.dusur ? { dusuruldu: s.dusur } : s.kalici ? { reddedildi: true } : null })
          .where(inArray(schema.outbox.id, kalan.map((r) => r.id)))
          .run();
        if (s.kalici || s.dusur) {
          fx.audit(t, {
            action: s.kalici ? 'stok.bildirim_reddedildi' : s.dusur === 'baska_kasa' ? 'stok.baska_kasa' : 'stok.okutma_dusuruldu',
            severity: 'uyari',
            entity: 'stok_belge',
            entityId: String(b.belge),
            message: `${okutulanBelge(parca[0]!.payload as OlayKaydi)} için kasadan okutulan ${kalan.length} olay Asil yönetim paneline yazılmadı: ${s.metin}`,
            data: { belge: b.belge, olay: kalan.length, yol: OLAY_TURU, ...(s.dusur ? { neden: s.dusur } : {}) },
          });
        }
      });
      fx.flush();
      failed += kalan.length;
      console.info(`[stok belgesi] bildirim=olaylar belge=${b.belge} olay=${kalan.length} sonuc=${s.dusur ? `dusuruldu:${s.dusur}` : s.kalici ? 'ret' : 'bekliyor'}`);
      break;
    }
  }
  return { sent, failed };
}
