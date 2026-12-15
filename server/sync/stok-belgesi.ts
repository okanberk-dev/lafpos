import { and, asc, desc, eq, isNull, lte } from 'drizzle-orm';
import { subeEtiketi } from '@shared/baglanti';
import { STOK_BELGE_EKRAN_MS, STOK_BELGE_ELLE_MS, STOK_BELGE_SEVIYESI, type StokBekleyenBelgeDTO, type StokBelgeDurumuDTO, type StokBelgeTuru } from '@shared/stok-belgesi';
import { db, schema, type Tx, tx } from '../db/client';
import { env } from '../env';
import { Effects } from '../lib/effects';
import { bus } from '../lib/events';
import { HttpError } from '../lib/http';
import { internetState } from '../lib/internet';
import { kasaProfili } from '../lib/profil';
import { getSyncState, setSyncState, trainingMode } from '../lib/settings';
import { MIN_SECRET_LENGTH, signedFetch } from '../lib/signature';
import { kasaSubesi } from '../lib/sube';
import { installedVersion } from '../lib/surum';
import { stokAcik } from '../services/stok';
import { islemeSirasi, saatFarki } from '../services/stok-belge-hesap';
import {
  belgeOku,
  belgeyiUygula,
  type BildirimBaglami,
  type BildirimKaydi,
  DENEMEDE_UYGULANAN,
  durumuKuyrugaYaz,
  gidecekBildirim,
  type SayimGrubuKaydi,
  sayimSonucu,
  sonucuKuyrugaYaz,
  sonucYazildi,
  STOK_BELGE_HEDEF,
  type StokBelgesi,
  urunHaritasi,
  uygulamaKarari,
  uygulandiBildirildi,
  uygulanmis,
} from '../services/stok-belgesi';
import { kasaKimligi } from './acilis-kasa';
import { httpErrorText, networkErrorText, retryAfterMs } from './lafmaliyet';

/**
 * Panelden stok belgesi: çekim, sıra ve bildirimlerin gönderimi (KP-16b; sözleşme docs/03-ENTEGRASYON.md §4l, bütçe §5 ve
 * AGENTS.md kural 6). Belgenin okunması, eşleme, sayım sonucu ve uygulama server/services/stok-belgesi.ts'te.
 *
 * - **Yalnız mağaza kasasında:** profil `perakende` ve `stok` özelliği açık, panel bağlantısı ve şube tanımlı. Kafe
 *   kasasının bağlantı sorusu bayt bayt aynıdır (sorguda `stok` yok), yanıttaki `stok`'u okumaz, bu uçlara hiç gitmez
 *   (tests/stok-belgesi-kafe-sabit.test.ts).
 * - **Bağlantı sorusu yalnız haber verir** (`stokHaber`; `menu` ve `modpos` gibi): işaret, panelin seviyesi ve alanın
 *   geldiği an saklanır. Çekimi turu yapar (`stokBelgeTuru`): bağlantı sorusundan sonra, işaret kasanın son işlediğinden
 *   farklıysa işaret başına bir kez; sayfalı yanıtta aynı turda sonraki sayfa ve işaret ancak son sayfa işlenince
 *   "işlendi". Kasanın derlemesi ya da konuşulan seviye değişince bir kez; `urun_yok` ile bekleyen belge varken panel menüsü
 *   uygulanınca ve gün açılınca birer kez (`stokBelgeTetik`). Başarısızlıkta aynı işaret için 2 dk, 10 dk, sonra bağlantı
 *   sorusu başına bir; 401, gövdesiz 404, 409 ve 503 saatte bir; 429 `Retry-After` kadar. Elle: Yönetim › Stok açılınca
 *   (en sık 60 sn; saatlik bekleme ve Retry-After sürerken istek yok) ve "Panelden belgeleri al" (en sık 30 sn; saatlik
 *   beklemeyi aşar, Retry-After'ı aşmaz). Gün kapalıyken de (gece sayımı). Kendi zamanlayıcısı yoktur:
 *   dakikalık iş yalnız vakti gelmiş yeniden denemeye ve giden kutusuna bakar.
 * - **Sıra:** aynı listede önce onaylı mal kabul ve çıkış (onay anına göre), sonra sayımlar. Mal kabul ya da çıkış `urun_yok`
 *   ile beklerken sayımın sonucu hesaplanmaz, onaylı sayım uygulanmaz (`onceki_belge`).
 * - **Saat:** her 200 yanıtının `simdi`'sinden fark ölçülür (panel − kasa); sonuç hesaplanan sayımın farkı belge başına
 *   saklanır, onaylı belge aynı farkla yeniden hesaplanır.
 * - **Bildirimler** (sonuç, durum, uygulandı) giden kutusundan (hedef `lafmaliyet-stok-belge`), internet yokken denenmez;
 *   tekrar kuralları §4.14'ün aynısı.
 * - Durum `sync_state` `stok.belgeler`'de, kasa kimliği `stok.kasa`'da (ilk çekimde sabitlenir, "Denemeyi bitir" silmez).
 * - Günlüğe belge, sürüm, satır sayısı ve sonuç; satırların içeriği yazılmaz.
 */

export const STOK_BELGE_YOLU = '/api/panel/pos/stok/belgeler';
const DURUM_KEY = 'stok.belgeler';
const KASA_KEY = 'stok.kasa';
const ISARET_RE = /^[0-9A-Za-z_-]{1,32}$/;
const KASA_RE = /^[A-Za-z0-9_-]{8,64}$/;

export const stokBelgeZamanlama = {
  listeSuresiMs: 20_000,
  gonderSuresiMs: 20_000,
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
  /** Sonucu hesaplanan sayımların kullandığı fark (belge kimliği → ms) */
  farklar?: Record<string, number>;
  /** Sonucu hesaplanan sayımların birden çok satırı aynı kasa ürününe düşen grupları (belge kimliği → gruplar) */
  gruplar?: Record<string, SayimGrubuKaydi[]>;
  /** `urun_yok` ile bekleyen mal kabul ya da çıkış var */
  urunYok?: boolean;
  bekleyenler?: StokBekleyenBelgeDTO[];
  sonElle?: number;
  sonEkran?: number;
}

const oku = (): Durum => getSyncState<Durum>(DURUM_KEY) ?? {};
const yaz = (p: Partial<Durum>) => setSyncState(DURUM_KEY, { ...oku(), ...p });
/** Durumu verilen işlemin içinde günceller (sonuç ve uygulamayla aynı işlemde: belgenin saat farkı) */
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

/**
 * Bağlantı yanıtının `stok: { isaret, v }` alanı (yalnız geçerli yanıtta, yalnız mağaza kasasında): saklanır, istek atmaz.
 * Alan yoksa kasa belge çekmez. `v` yoksa ya da tam sayı değilse 1 sayılır. Alan yeniden gelince saatlik bekleme kalkar
 * (`perakende_degil`'den sonra "hemen")
 */
export function stokHaber(json: unknown, now = Date.now()): void {
  const o = json && typeof json === 'object' ? (json as { ok?: unknown; stok?: unknown }) : null;
  if (!o || o.ok !== true || !stokPerakende()) return;
  const d = oku();
  const s = o.stok && typeof o.stok === 'object' && !Array.isArray(o.stok) ? (o.stok as { isaret?: unknown; v?: unknown }) : null;
  const isaret = s && typeof s.isaret === 'string' && ISARET_RE.test(s.isaret) ? s.isaret : null;
  if (!s || !isaret) {
    if (d.alan !== false) yaz({ alan: false });
    return;
  }
  const v = typeof s.v === 'number' && Number.isInteger(s.v) && s.v >= 1 ? s.v : 1;
  const geriGeldi = d.alan === false && d.hataTuru === 'saatlik';
  yaz({ alan: true, panelIsaret: isaret, panelV: v, panelAt: now, ...(geriGeldi ? { hataTuru: null, sonraki: 0 } : {}) });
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

export type TurNedeni = 'soru' | 'zamanlayici' | 'menu' | 'gun' | 'ekran' | 'elle';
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
  const gerek = (d.panelIsaret !== d.islenen && d.panelIsaret !== d.islenenBaglanti) || d.islenenBuild !== buildNow() || d.islenenV !== konusulan(d);
  const zamanli = d.hataTuru === 'saatlik' || d.hataTuru === 'hiz';
  const vakit = (d.sonraki ?? 0) <= now;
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
  }
}

let calisan: Promise<TurSonucu> | null = null;

/**
 * Belge turu: gerekiyorsa listeyi (sayfa sayfa) çeker ve belgeleri sırayla işler. Aynı anda tek tur; süren tur varsa onu
 * bekler. Hata dışarı çıkmaz (durumda ve sonuçta)
 */
export function stokBelgeTuru(opts: { neden: TurNedeni; now?: number }): Promise<TurSonucu> {
  if (calisan) return calisan;
  calisan = tur(opts)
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

/** `urun_yok` ile bekleyen belge varken panel menüsü uygulandı ya da gün açıldı: listeyi bir kez yeniden çeker */
export function stokBelgeTetik(neden: 'menu' | 'gun'): void {
  try {
    if (!hazir() || !oku().urunYok) return;
  } catch {
    return;
  }
  void stokBelgeTuru({ neden });
}

interface ListeYaniti {
  isaret: string;
  belgeler: unknown[];
  devam: string | null;
  fark: number;
}

function listeOku(json: unknown, v: number, sube: string, istekAni: number, yanitAni: number): ListeYaniti | null {
  if (!json || typeof json !== 'object' || Array.isArray(json)) return null;
  const o = json as Record<string, unknown>;
  if (o.v !== v || typeof o.sube !== 'string' || subeEtiketi(o.sube) !== subeEtiketi(sube)) return null;
  const simdi = typeof o.simdi === 'string' ? Date.parse(o.simdi) : NaN;
  if (!Number.isFinite(simdi) || typeof o.isaret !== 'string' || !ISARET_RE.test(o.isaret) || !Array.isArray(o.belgeler)) return null;
  const devam = typeof o.devam === 'string' && o.devam && o.devam.length <= 64 ? o.devam : null;
  return { isaret: o.isaret, belgeler: o.belgeler, devam, fark: saatFarki(simdi, istekAni, yanitAni) };
}

/** Çekimin hatası: metin ve bekleme türü */
function cekimHatasi(status: number, json: unknown, headers: Pick<Headers, 'get'> | undefined): { metin: string; tur: HataTuru; bekle?: number } {
  const kod = (json as { error?: unknown } | null)?.error;
  if (status === 429) return { metin: 'Asil yönetim paneli çok istek geldiğini söyledi; biraz sonra yeniden denenecek', tur: 'hiz', bekle: retryAfterMs(headers) || 60_000 };
  if (status === 409 && kod === 'perakende_degil') return { metin: 'Asil yönetim panelinde bu şube mağaza değil ya da stok kapalı', tur: 'saatlik' };
  if (status === 409 && kod === 'wrong_branch') {
    const exp = String((json as { expected?: unknown }).expected ?? '?');
    return { metin: `Asil yönetim paneli bu kasanın anahtarını "${exp}" şubesinin sayıyor: Yönetim › Ayarlar ve yedek › Şube kimliği doğru mu`, tur: 'saatlik' };
  }
  if (status === 401 || status === 404 || status === 409 || status === 503 || status === 400) return { metin: httpErrorText(status, json), tur: 'saatlik' };
  return { metin: httpErrorText(status, json), tur: 'ag' };
}

function hataYaz(d: Durum, h: { metin: string; tur: HataTuru; bekle?: number }, now: number) {
  const ayni = d.hataTuru === 'ag' && d.hataIsaret === d.panelIsaret;
  const sayi = h.tur === 'ag' ? (ayni ? (d.hataSayisi ?? 0) + 1 : 1) : 0;
  const sonraki = h.tur === 'saatlik' ? now + SAATLIK_MS : h.tur === 'hiz' ? now + (h.bekle ?? 60_000) : now + stokBelgeZamanlama.listeBekleme(sayi);
  yaz({ hata: h.metin, hataTuru: h.tur, hataIsaret: d.panelIsaret ?? null, hataSayisi: sayi, sonraki: sayi >= 3 ? 0 : sonraki });
  console.warn(`[stok belgesi] liste alınamadı: ${h.metin.slice(0, 160)}`);
}

async function tur(opts: { neden: TurNedeni; now?: number }): Promise<TurSonucu> {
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
      hataYaz(oku(), { metin: networkErrorText(e), tur: 'ag' }, now);
      is.bitir(false);
      return { ...sonuc, cekildi: false, neden: 'ulaşılamadı' };
    }
    const yanitAni = Date.now();
    const liste = res.status === 200 ? listeOku(res.json, v, h.sube, istekAni, yanitAni) : null;
    if (!liste) {
      hataYaz(oku(), res.status === 200 ? { metin: 'Asil yönetim panelinin belge listesi beklenen biçimde değil', tur: 'ag' } : cekimHatasi(res.status, res.json, res.headers), now);
      is.bitir(false);
      return { ...sonuc, cekildi: false, neden: `durum ${res.status}` };
    }
    is.fark = liste.fark;
    yaz({ saatFarki: liste.fark });
    is.sayfa(liste.belgeler);
    sonuc.sayfa = sayfa + 1;
    isaret = liste.isaret;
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
    sonBasari: Date.now(),
    hata: null,
    hataTuru: null,
    hataIsaret: null,
    hataSayisi: 0,
    sonraki: 0,
  });
  console.info(`[stok belgesi] isaret=${isaret} sayfa=${sonuc.sayfa} uygulanan=${is.uygulanan} sonuc=${is.sonuc} bekleyen=${is.bekleyenler.length}`);
  if (is.uygulanan || is.sonuc || is.yeniBildirim) void stokBelgeKuyrugunuGonder();
  return { ...sonuc, uygulanan: is.uygulanan, bekleyen: is.bekleyenler.length, sonuc: is.sonuc };
}

/** Bir turun işlemesi: sayfaların belgeleri sırayla; bekleyenler ve `urun_yok` sayısı tur boyunca */
class Islem {
  fark = 0;
  uygulanan = 0;
  sonuc = 0;
  yeniBildirim = false;
  urunYok = 0;
  bekleyenler: StokBekleyenBelgeDTO[] = [];
  private readonly denemede: Set<number>;
  private readonly farklar: Record<string, number>;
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
    this.farklar = { ...(this.baslangic.farklar ?? {}) };
    this.gruplar = { ...(this.baslangic.gruplar ?? {}) };
  }

  private baglam(): BildirimBaglami {
    return { v: this.v, sube: this.sube, kasa: this.kasa, egitim: trainingMode(), fark: this.fark };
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

  /** Bir sayfanın belgeleri: önce mal kabul ve çıkış (onay anına göre), sonra sayımlar */
  sayfa(ham: unknown[]) {
    const okunan = ham.map(belgeOku);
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
      const farklar = { ...this.farklar, [id]: this.fark };
      const gruplar = { ...this.gruplar };
      const yazdi = tx((t) => {
        if (sonucYazildi(t, b)) return false;
        const s = sayimSonucu(t, b, this.fark, now);
        sonucuKuyrugaYaz(t, b, s, this.baglam(), now);
        if (s.gruplar.length) gruplar[id] = s.gruplar;
        else delete gruplar[id];
        // Belgenin farkı ve grupları sonuçla aynı işlemde: onaylı belge aynı farkla ve bölüşümle yeniden hesaplanır
        yazT(t, { farklar, gruplar: sonGruplar(gruplar) });
        console.info(`[stok belgesi] belge=${b.id} surum=${b.surum} sonuc=hesaplandi satir=${s.satirlar.length} kasada_yok=${s.kasadaYok.length} sayilmayan=${s.sayilmayanlar.length}`);
        return true;
      });
      if (yazdi) {
        this.farklar[id] = this.fark;
        this.gruplar = sonGruplar(gruplar);
      }
      fx.flush();
      if (yazdi) {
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
    const fark = b.tur === 'sayim' ? (this.farklar[id] ?? this.fark) : this.fark;
    const kalan = { ...this.farklar };
    delete kalan[id];
    const kalanGruplar = { ...this.gruplar };
    delete kalanGruplar[id];
    const r = tx((t) => {
      if (uygulanmis(t, b.id)) return { tur: 'zaten' as const };
      const k = uygulamaKarari(t, b, { fark, simdi: now, egitim: trainingMode(), harita: urunHaritasi(t), gruplar: b.tur === 'sayim' ? this.gruplar[id] : undefined });
      if (k.tur === 'bekle') return k;
      belgeyiUygula(t, fx, b, k, { ...this.baglam(), fark: this.fark }, now);
      if (id in this.farklar || id in this.gruplar) yazT(t, { farklar: kalan, gruplar: kalanGruplar });
      return { tur: 'uygulandi' as const, satir: k.uygulanan.length, uygulanmayan: k.uygulanmayan.length };
    });
    fx.flush();
    if (r.tur === 'bekle') {
      if (r.neden === 'urun_yok') this.urunYok++;
      return this.bekle(b, r.neden, r.sayi);
    }
    if (r.tur === 'uygulandi') {
      this.uygulanan++;
      this.yeniBildirim = true;
      delete this.farklar[id];
      delete this.gruplar[id];
      console.info(`[stok belgesi] belge=${b.id} surum=${b.surum} sonuc=uygulandi satir=${r.satir} uygulanmayan=${r.uygulanmayan}`);
    }
  }

  /** Tur bitti: tamamlandıysa bekleyenler ve `urun_yok` bu turunkiyle değişir; ekranlara haber */
  bitir(tamam: boolean) {
    if (tamam) yaz({ bekleyenler: this.bekleyenler.slice(0, 50), urunYok: this.urunYok > 0 });
    if (this.uygulanan || this.sonuc || this.bekleyenler.length || tamam) bus.publish({ topic: 'sync', kind: 'stok.belge' });
  }
}

// ─── Elle ve ekran ──────────────────────────────────────────────────────────

/** Yönetim › Stok açıldı: liste en sık 60 sn'de bir, arka planda */
export function stokBelgeEkranAcildi(now = Date.now()): void {
  if (!hazir()) return;
  const d = oku();
  if (now - (d.sonEkran ?? 0) < STOK_BELGE_EKRAN_MS || !d.alan) return;
  yaz({ sonEkran: now });
  void stokBelgeTuru({ neden: 'ekran', now });
}

/** "Panelden belgeleri al": en sık 30 sn; çekimi bekler, durumu döner */
export async function stokBelgeleriElleAl(now = Date.now()): Promise<StokBelgeDurumuDTO> {
  if (!hazir()) throw new HttpError(409, 'Bu kasa Asil yönetim paneline bağlı değil ya da stok kapalı', 'panel_bagli_degil');
  const d = oku();
  if (!d.alan) throw new HttpError(409, 'Asil yönetim paneli bu şubeye henüz stok belgesi göndermiyor; bağlantı sorusunu bekleyin', 'stok_alan_yok');
  const kalan = (d.sonElle ?? 0) + STOK_BELGE_ELLE_MS - now;
  // Süre ayrıca sayı olarak gider: İngilizce arayüz iletiyi kendi dilinde, süresiyle yazar (src/lib/api.ts hataCevirisi)
  if (kalan > 0) throw new HttpError(429, `Az önce alındı; ${Math.ceil(kalan / 1000)} saniye sonra yeniden deneyin`, 'rate_limited', { beklemeSn: Math.ceil(kalan / 1000) });
  // Panelin Retry-After'ı sürerken düğme de istek atmaz (saatlik beklemeyi ise aşar: sözleşme §4l "Uygulamada")
  const bekle = d.hataTuru === 'hiz' ? (d.sonraki ?? 0) - now : 0;
  if (bekle > 0) throw new HttpError(429, `Asil yönetim paneli çok istek geldiğini söyledi; ${Math.ceil(bekle / 1000)} saniye sonra yeniden deneyin`, 'rate_limited', { beklemeSn: Math.ceil(bekle / 1000) });
  yaz({ sonElle: now });
  await stokBelgeTuru({ neden: 'elle', now });
  await stokBelgeKuyrugunuGonder();
  return stokBelgeDurumu(now);
}

/** Yönetim › Stok'un "Panelden gelen belgeler" kartı */
export function stokBelgeDurumu(now = Date.now()): StokBelgeDurumuDTO {
  const d = oku();
  const uygulananlar = db
    .select()
    .from(schema.stockDocsApplied)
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
  return {
    bagli: !!hazir(),
    panelStok: !!d.alan,
    sonDeneme: d.sonDeneme ?? null,
    sonBasari: d.sonBasari ?? null,
    hata: d.hata ?? null,
    elleKalan: Math.max(0, (d.sonElle ?? 0) + STOK_BELGE_ELLE_MS - now),
    uygulananlar,
    bekleyenler: d.bekleyenler ?? [],
    gidecek: tx((t) => gidecekBildirim(t)),
  };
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
  if (status === 429) return { ok: false, metin: 'Asil yönetim paneli çok istek geldiğini söyledi', bekle: retryAfterMs(headers) || 60_000 };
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
  const due = db
    .select()
    .from(schema.outbox)
    .where(and(eq(schema.outbox.target, STOK_BELGE_HEDEF), isNull(schema.outbox.sentAt), lte(schema.outbox.nextAttemptAt, Date.now())))
    .orderBy(asc(schema.outbox.id))
    .limit(20)
    .all();
  for (const row of due) {
    const k = row.payload as BildirimKaydi | null;
    if (!k || typeof k !== 'object' || !k.govde || !['sonuc', 'durum', 'uygulandi'].includes(k.yol)) {
      db.update(schema.outbox).set({ lastError: 'Kayıt okunamadı', nextAttemptAt: Date.now() + PARK_MS, response: { reddedildi: true } }).where(eq(schema.outbox.id, row.id)).run();
      continue;
    }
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
  if (sent || failed) bus.publish({ topic: 'sync', kind: 'stok.belge' });
  return { sent, failed };
}
