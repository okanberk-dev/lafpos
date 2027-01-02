import { randomBytes } from 'node:crypto';
import { and, asc, desc, eq, inArray, isNotNull, isNull, like, lt, ne, or, sql } from 'drizzle-orm';
import {
  STOK_BELGE_SEVIYESI,
  STOK_BELGE_TURLERI,
  STOK_CIKIS_NEDENLERI,
  STOK_DEPO_SEVIYESI,
  STOK_ORTAK_KOD_SEVIYESI,
  type StokBeklemeNedeni,
  type StokBelgeOkutmalariDTO,
  type StokBelgeTuru,
  type StokOkutmaDTO,
  type StokOkutmaDurumu,
  type StokOkutmaTuru,
  type StokUygulanmamaNedeni,
} from '@shared/stok-belgesi';
import { barkodDenkleri, barkodYaz, urunKoduYaz } from '@shared/urun-alanlari';
import { urunPerakendeKimligi } from '@shared/urun-kaynagi';
import { type DB, schema, type Tx } from '../db/client';
import type { StokSayimAyrintisi } from '../db/schema';
import type { Effects } from '../lib/effects';
import { belgeHareketiYaz, stokluMu } from './stok';
import { okunanDegerler } from './urun-katalogu';
import { type BelgeHareketi, beklenen, type DefterSirasi, etkinAn, hareketGordu, kasaAnina, type SaatOlcumuYeri, type SayimGrubu, sayimGrubu } from './stok-belge-hesap';

/**
 * Panelden gelen stok belgesinin kasada işlenmesi (KP-16b; sözleşme docs/03-ENTEGRASYON.md §4l "Belge listesi",
 * "Saat ve sıra", "Kasada (KP-16b)"). Çekim, sıra ve gönderim server/sync/stok-belgesi.ts'te; burada belgenin okunması,
 * satırın kasa ürününe eşlenmesi, sayım sonucu, onaylı belgenin yeniden hesaplanıp TEK veritabanı işleminde uygulanması
 * ve bildirimlerin giden kutusuna yazılması.
 *
 * - **Eşleme (tek kural):** perakende kimliği (KP-22b: panelden gelen mağaza kaleminin `r<numara>` kimliği;
 *   shared/urun-kaynagi.ts `urunPerakendeKimligi`), yoksa barkod (`barkodYaz`, GTIN denkleriyle), yoksa stok kodu
 *   (`urunKoduYaz`). Tek ürün eşleşmezse (yok ya da iki ürün) satırın kasada karşılığı yoktur. Eşlenen ürün satırın
 *   `perakendeId`'siyle bildirilir.
 * - **Birim:** `metre` ve `kg` kesirli: belgeye girmez; sonuçta `disarida`, uygulamada "kasada karşılığı yok".
 * - **Tek işlem:** hareketler, bakiyeler, `stock_docs_applied`, denetim kaydı ve giden kutusu kaydı aynı işlemde; olay
 *   işlemden sonra (`stock`, `stok.hareket`). Aynı belge iki kez uygulanmaz (`stock_docs_applied` birincil anahtarı ve
 *   işlemin içindeki denetim).
 * - Günlüğe ve denetim kaydına satırların içeriği yazılmaz: belge, sürüm, satır sayısı ve net adet.
 * - **Yer (seviye 3, iç depolar):** belgenin `depo`'su mal kabulde giriş, çıkışta çıkış, sayımda sayılan yer, transferde
 *   kaynaktır; yoksa Mağaza (hareketin yeri boş). Sayım yalnız kendi yerinin hareketleriyle hesaplanır (beklenen, hareket
 *   gördü, "Sıfırla"). Depo transferi satır başına iki hareket yazar (kaynakta eksi, hedefte artı; tür `transfer`), ürünün
 *   toplamı değişmez, kaynakta stok aranmaz. Denetim sırası: biçim (`bicim`), depo (`depo_yok`: kimlik kasanın
 *   `stock_locations`'ında yok), ürün (`urun_yok`). Kasa deponun arşivde olup olmadığına bakmaz.
 */

/** Giden kutusunun hedefi (göç yok: `target` metin sütunu) */
export const STOK_BELGE_HEDEF = 'lafmaliyet-stok-belge' as const;
/** Satış sırasında kasada onaylanan depo transferinin giden kutusu hedefi (server/services/kasa-transfer.ts) */
export const STOK_TRANSFER_HEDEF = 'lafmaliyet-stok-transfer' as const;
export type StokBildirimTuru = 'sonuc' | 'durum' | 'uygulandi';
/** Panel kasanın adını taşımayan onayda denetim kaydına bunu yazar */
const PANEL_ADI = 'Asil yönetim paneli';
/** Eksik belgeleri geri getirmenin denetim eylemi (server/services/stok-geri-getir.ts); `data.belgeler` ve `data.onarilan` */
export const GERI_GETIRME_EYLEMI = 'stok.geri_getir';
/** Gönderilmiş bildirimler bu kadar gün kalır (Yönetim › Stok'un son belgeleri) */
const SAKLA_MS = 90 * 86400_000;

// ─── Belgenin okunması ──────────────────────────────────────────────────────

export type SayimKasadaSatiri = { perakendeId: number; barkod: string | null; sku: string | null; sayilan: number; ilk: number; son: number };
export type SayimOnayliSatiri = { perakendeId: number; barkod: string | null; sku: string | null; sayilan: number; ilk: number; fark: number };
export type MalSatiri = { perakendeId: number; barkod: string | null; sku: string | null; adet: number };
export type SifirlaSatiri = { perakendeId: number; barkod: string | null; sku: string | null; beklenen: number };

interface Ortak {
  id: number;
  surum: number;
  /** Panelin onay anı (ms, panel saati); `kasada` sayımda yok */
  onaylandi: number | null;
  onaylayan: string | null;
  /** Belgenin yeri (iç depo, seviye 3): mal kabulde giriş, çıkışta çıkış, sayımda sayılan yer, transferde kaynak; null Mağaza */
  depo: number | null;
}
export type StokBelgesi =
  | (Ortak & { tur: 'mal_kabul' | 'cikis'; durum: 'onaylandi'; neden: string; satirlar: MalSatiri[] })
  /** Depo transferi: `depo`'dan (kaynak) `hedefDepo`'ya; null Mağaza; ikisi aynı olamaz */
  | (Ortak & { tur: 'transfer'; durum: 'onaylandi'; hedefDepo: number | null; satirlar: MalSatiri[] })
  | (Ortak & { tur: 'sayim'; durum: 'kasada'; kapsam: 'tam' | 'bolum'; kapsamUrunler: number[]; acilis: boolean; bitti: number; satirlar: SayimKasadaSatiri[] })
  | (Ortak & {
      tur: 'sayim';
      durum: 'onaylandi';
      kapsam: 'tam' | 'bolum';
      kapsamUrunler: number[];
      acilis: boolean;
      bitti: number;
      egitim: boolean;
      sayilmayanlar: 'degistirme' | 'sifirla';
      satirlar: SayimOnayliSatiri[];
      sifirla: SifirlaSatiri[];
    });

export type BelgeOkuma = { ok: true; belge: StokBelgesi } | { ok: false; neden: 'bicim' | 'seviye'; id: number | null; surum: number | null; tur: StokBelgeTuru | null };

const tamSayi = (x: unknown): x is number => typeof x === 'number' && Number.isSafeInteger(x);
const pozitif = (x: unknown): x is number => tamSayi(x) && x > 0;
/** Depo kimliği: panelin `magaza_depolari.id`'si (Postgres integer) */
const DEPO_KIMLIK_EN_COK = 2_147_483_647;
const kod = (x: unknown): x is string | null => x === null || (typeof x === 'string' && x.length <= 200);
const isoMs = (x: unknown): number | null => {
  if (typeof x !== 'string' || !/^\d{4}-\d{2}-\d{2}T/.test(x)) return null;
  const n = Date.parse(x);
  return Number.isFinite(n) ? n : null;
};

class Bozuk extends Error {
  constructor(readonly neden: 'bicim' | 'seviye') {
    super(neden);
  }
}

/** Satır dizisi: konumlar sabit; sona eklenmiş konum yok sayılır. Bozuk satır belgeyi `bicim` yapar */
function satirlar<T>(x: unknown, oku: (r: unknown[]) => T | null): T[] {
  if (!Array.isArray(x)) throw new Bozuk('bicim');
  return x.map((r) => {
    const v = Array.isArray(r) ? oku(r) : null;
    if (!v) throw new Bozuk('bicim');
    return v;
  });
}

/** Belgenin depo alanı (`depo`, `hedefDepo`): yok ya da null Mağaza; 1 … 2 147 483 647 tam sayı o depo; başka değer `bicim` */
function depoOku(x: unknown): number | null {
  if (x === undefined || x === null) return null;
  if (pozitif(x) && x <= DEPO_KIMLIK_EN_COK) return x;
  throw new Bozuk('bicim');
}

/**
 * Listedeki belge (sözleşme › Belge listesi `belgeler[]`). Bozuk belge `bicim`, bu sürümün tanımadığı tür ya da değer
 * `seviye` döner; kimliği ve sürümü okunabildiyse kasa durumu bildirir. Bilinmeyen alan yok sayılır. `seviye`: konuşulan
 * sözleşme seviyesi; seviye 3'ün altında depo transferi ve depolu belge o seviyede yoktur (panel vermez): `seviye` ile
 * bekler, depo tablosuna ve `depo_yok`'a hiç varılmaz
 */
export function belgeOku(raw: unknown, seviye: number = STOK_BELGE_SEVIYESI): BelgeOkuma {
  const o = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const id = pozitif(o.id) ? o.id : null;
  const surum = pozitif(o.surum) ? o.surum : null;
  const tur = (STOK_BELGE_TURLERI as readonly unknown[]).includes(o.tur) ? (o.tur as StokBelgeTuru) : null;
  const hata = (neden: 'bicim' | 'seviye'): BelgeOkuma => ({ ok: false, neden, id, surum, tur });
  if (id === null || surum === null) return hata('bicim');
  if (tur === null) return hata(typeof o.tur === 'string' ? 'seviye' : 'bicim');
  if (seviye < STOK_DEPO_SEVIYESI && (tur === 'transfer' || (o.depo !== undefined && o.depo !== null))) return hata('seviye');
  try {
    const onaylandi = o.onaylandi === undefined || o.onaylandi === null ? null : isoMs(o.onaylandi);
    if (o.onaylandi != null && onaylandi === null) throw new Bozuk('bicim');
    const onaylayan = typeof o.onaylayan === 'string' && o.onaylayan.trim() ? o.onaylayan.trim().slice(0, 60) : null;
    const ortak: Ortak = { id, surum, onaylandi, onaylayan, depo: depoOku(o.depo) };
    if (o.durum !== 'kasada' && o.durum !== 'onaylandi') throw new Bozuk('bicim');
    if (o.durum === 'onaylandi' && onaylandi === null) throw new Bozuk('bicim');
    if (tur !== 'sayim') {
      if (o.durum !== 'onaylandi') throw new Bozuk('bicim');
      const malSatirlari = () => satirlar<MalSatiri>(o.satirlar, (r) => (pozitif(r[0]) && kod(r[1]) && kod(r[2]) && pozitif(r[3]) ? { perakendeId: r[0], barkod: r[1], sku: r[2], adet: r[3] } : null));
      if (tur === 'transfer') {
        // Hedef yalnız transferde okunur; kaynakla aynı yer (ikisi de Mağaza dahil) transfer değildir
        const hedefDepo = depoOku(o.hedefDepo);
        if (hedefDepo === ortak.depo) throw new Bozuk('bicim');
        return { ok: true, belge: { ...ortak, tur, durum: 'onaylandi', hedefDepo, satirlar: malSatirlari() } };
      }
      const neden = o.neden === undefined || o.neden === null ? 'diger' : o.neden;
      if (tur === 'cikis' && !(STOK_CIKIS_NEDENLERI as readonly unknown[]).includes(neden)) throw new Bozuk(typeof neden === 'string' ? 'seviye' : 'bicim');
      return { ok: true, belge: { ...ortak, tur, durum: 'onaylandi', neden: String(neden), satirlar: malSatirlari() } };
    }
    if (o.kapsam !== 'tam' && o.kapsam !== 'bolum') throw new Bozuk(typeof o.kapsam === 'string' ? 'seviye' : 'bicim');
    let kapsamUrunler: number[] = [];
    if (o.kapsam === 'bolum') {
      if (!Array.isArray(o.kapsamUrunler) || !o.kapsamUrunler.every(pozitif)) throw new Bozuk('bicim');
      kapsamUrunler = o.kapsamUrunler as number[];
    }
    if (o.acilis !== undefined && o.acilis !== null && typeof o.acilis !== 'boolean') throw new Bozuk('bicim');
    // Açılış sayımı yalnız Mağaza'da
    if (o.acilis === true && ortak.depo !== null) throw new Bozuk('bicim');
    const bitti = isoMs(o.bitti);
    if (bitti === null) throw new Bozuk('bicim');
    const sayim = { ...ortak, tur: 'sayim' as const, kapsam: o.kapsam as 'tam' | 'bolum', kapsamUrunler, acilis: o.acilis === true, bitti };
    if (o.durum === 'kasada') {
      const s = satirlar<SayimKasadaSatiri>(o.satirlar, (r) =>
        pozitif(r[0]) && kod(r[1]) && kod(r[2]) && tamSayi(r[3]) && r[3] >= 0 && tamSayi(r[4]) && tamSayi(r[5]) ? { perakendeId: r[0], barkod: r[1], sku: r[2], sayilan: r[3], ilk: r[4], son: r[5] } : null,
      );
      return { ok: true, belge: { ...sayim, durum: 'kasada', satirlar: s } };
    }
    if (typeof o.egitim !== 'boolean') throw new Bozuk('bicim');
    if (o.sayilmayanlar !== 'degistirme' && o.sayilmayanlar !== 'sifirla') throw new Bozuk(typeof o.sayilmayanlar === 'string' ? 'seviye' : 'bicim');
    const s = satirlar<SayimOnayliSatiri>(o.satirlar, (r) =>
      pozitif(r[0]) && kod(r[1]) && kod(r[2]) && tamSayi(r[3]) && r[3] >= 0 && tamSayi(r[4]) && tamSayi(r[5]) ? { perakendeId: r[0], barkod: r[1], sku: r[2], sayilan: r[3], ilk: r[4], fark: r[5] } : null,
    );
    const sf =
      o.sayilmayanlar === 'sifirla'
        ? satirlar<SifirlaSatiri>(o.sifirla, (r) => (pozitif(r[0]) && kod(r[1]) && kod(r[2]) && tamSayi(r[3]) ? { perakendeId: r[0], barkod: r[1], sku: r[2], beklenen: r[3] } : null))
        : [];
    return { ok: true, belge: { ...sayim, durum: 'onaylandi', egitim: o.egitim, sayilmayanlar: o.sayilmayanlar, satirlar: s, sifirla: sf } };
  } catch (e) {
    if (e instanceof Bozuk) return hata(e.neden);
    throw e;
  }
}

// ─── Eşleme ─────────────────────────────────────────────────────────────────

export interface KasaUrunu {
  id: string;
  isService: boolean;
  /** Kesirli birim (`metre`, `kg`): adetle sayılmaz */
  kesirli: boolean;
  /** Stoklu: hizmet değil ve satışta ya da bakiyesi var (Yönetim › Stok'un listesi) */
  stoklu: boolean;
  /** Panelin perakende ürün kimliği (KP-22b; panelden gelen mağaza kaleminde, kafe kalemi ve kasada açılan üründe null) */
  perakendeId: number | null;
}

/** Kesirli satış birimleri (shared/urun-alanlari.ts `SATIS_BIRIMLERI`'nden) */
export const KESIRLI_BIRIMLER: readonly string[] = ['metre', 'kg'];

export interface UrunHaritasi {
  urunler: Map<string, KasaUrunu>;
  perakende: Map<number, string[]>;
  barkod: Map<string, string[]>;
  sku: Map<string, string[]>;
}

const ekle = (m: Map<string | number, string[]>, k: string | number | null, id: string) => {
  if (k === null || k === '') return;
  const l = m.get(k);
  if (l) l.push(id);
  else m.set(k, [id]);
};

/** Kasanın ürünleri (bir kez okunur; 10.000 ürün bellekte küçük) */
export function urunHaritasi(t: Tx): UrunHaritasi {
  const P = schema.products;
  const bakiyeli = new Set(t.select({ id: schema.stockBalances.productId }).from(schema.stockBalances).all().map((r) => r.id));
  const rows = t
    .select({ id: P.id, barcode: P.barcode, sku: P.sku, saleUnit: P.saleUnit, isService: P.isService, hidden: P.hidden, extSource: P.extSource, extId: P.extId })
    .from(P)
    .all();
  const h: UrunHaritasi = { urunler: new Map(), perakende: new Map(), barkod: new Map(), sku: new Map() };
  for (const r of rows) {
    const perakendeId = urunPerakendeKimligi(r);
    h.urunler.set(r.id, {
      id: r.id,
      isService: r.isService,
      kesirli: !!r.saleUnit && KESIRLI_BIRIMLER.includes(r.saleUnit),
      stoklu: stokluMu(r, bakiyeli.has(r.id)),
      perakendeId,
    });
    ekle(h.perakende as Map<string | number, string[]>, perakendeId, r.id);
    if (r.barcode) ekle(h.barkod as Map<string | number, string[]>, barkodYaz(r.barcode), r.id);
    if (r.sku) ekle(h.sku as Map<string | number, string[]>, urunKoduYaz(r.sku), r.id);
  }
  return h;
}

/**
 * Belge satırının kasa ürünü: perakende kimliği, yoksa barkod (GTIN denkleriyle), yoksa stok kodu; her adımda tek ürün
 * eşleşmeli (iki ürün eşleşirse bir sonraki adım denenir). Bulunamazsa null
 */
export function esle(h: UrunHaritasi, s: { perakendeId: number; barkod: string | null; sku: string | null }): KasaUrunu | null {
  const tek = (ids: Iterable<string>) => {
    const set = new Set(ids);
    return set.size === 1 ? h.urunler.get([...set][0]!)! : null;
  };
  const p = tek(h.perakende.get(s.perakendeId) ?? []);
  if (p) return p;
  const b = s.barkod ? barkodYaz(s.barkod) : null;
  if (b) {
    const u = tek(barkodDenkleri(b).flatMap((x) => h.barkod.get(x) ?? []));
    if (u) return u;
  }
  const k = s.sku ? urunKoduYaz(s.sku) : null;
  if (k) {
    const u = tek(h.sku.get(k) ?? []);
    if (u) return u;
  }
  return null;
}

/** Defterde yazan anı kasanın bugünkü saatine çevirir (server/sync/stok-belgesi.ts `Islem.saat`) */
export type HareketSaati = (yer: DefterSirasi, an: number) => number;

/**
 * Ürünlerin bir yerdeki hareketleri (etkin anla), ürün başına. `yer`: iç depo ya da null (Mağaza: yeri boş hareketler).
 * Hiç depolu hareket yokken Mağaza süzgeci her hareketi tutar: sonuç depolardan önceki hesapla aynıdır. `saat`: etkin anı
 * kasanın bugünkü saatine çevirir; yoksa an yazıldığı gibidir. Belgenin hareketi numarasıyla değil belgenin yeriyle çevrilir:
 * geri getirilen belgenin numaraları yeni, sırası ve anları eskidir
 */
export function hareketleriOku(t: Tx, urunler: Iterable<string>, yer: number | null, saat?: HareketSaati): Map<string, BelgeHareketi[]> {
  const ids = [...new Set(urunler)];
  const out = new Map<string, BelgeHareketi[]>(ids.map((id) => [id, []]));
  const M = schema.stockMoves;
  const D = schema.stockDocsApplied;
  const yerler = new Map(saat ? t.select({ id: D.panelDocId, sira: D.sira, belge: D.appliedAt }).from(D).all().map((b) => [String(b.id), b]) : []);
  const ani = (r: { id: number; ref: string | null; at: number; effectiveAt: number | null }) => {
    if (!saat) return etkinAn(r);
    if (r.effectiveAt === null) return saat({ sira: r.id, belge: null }, r.at);
    const b = yerler.get(r.ref ?? '');
    return saat({ sira: b?.sira ?? r.id - 1, belge: b?.belge ?? r.at }, r.effectiveAt);
  };
  const yerde = yer === null ? isNull(M.locationId) : eq(M.locationId, yer);
  for (let i = 0; i < ids.length; i += 500) {
    const rows = t
      .select({ id: M.id, productId: M.productId, qty: M.qty, ref: M.ref, at: M.at, effectiveAt: M.effectiveAt })
      .from(M)
      .where(and(inArray(M.productId, ids.slice(i, i + 500)), yerde))
      .all();
    for (const r of rows) out.get(r.productId)!.push({ qty: r.qty, an: ani(r) });
  }
  return out;
}

/** Belgenin dokunduğu iç depolar (`depo`; transferde `hedefDepo` da) */
function belgeninDepolari(b: StokBelgesi): number[] {
  return [...new Set([b.depo, b.tur === 'transfer' ? b.hedefDepo : null].filter((x): x is number => x !== null))];
}

/** Deponun bakiye kaydı olan ürünler (depo sayımında sayılmayan adaylar) */
function depodakiUrunler(t: Tx, depo: number): Set<string> {
  const L = schema.stockLocationBalances;
  return new Set(t.select({ id: L.productId }).from(L).where(eq(L.locationId, depo)).all().map((r) => r.id));
}

/**
 * Belgenin kasada tanımlı olmayan depo kimliği sayısı (`depo` ve transferde `hedefDepo`; 0, 1 ya da 2). Depo listesi aynı
 * yanıtın `depolar`'ından belgelerden önce yazılır; kasa deponun arşivde olup olmadığına bakmaz
 */
export function bilinmeyenDepolar(t: Tx, b: StokBelgesi): number {
  const ids = belgeninDepolari(b);
  if (!ids.length) return 0;
  const L = schema.stockLocations;
  const var_ = new Set(t.select({ id: L.id }).from(L).where(inArray(L.id, ids)).all().map((r) => r.id));
  return ids.filter((id) => !var_.has(id)).length;
}

// ─── Sayım sonucu (`kasada`) ────────────────────────────────────────────────

export interface SayimSonucu {
  satirlar: [number, number, number, 0 | 1][];
  sayilmayanlar: [number, number][];
  kasadaYok: number[];
  disarida: number;
  /** Birden çok satırı aynı kasa ürününe düşen gruplar (kasada kalır, panele gitmez) */
  gruplar: SayimGrubuKaydi[];
  /** Perakende kimliğiyle değil barkod ya da stok koduyla eşlenen satırlar (kasada kalır, panele gitmez): `[kimlik, kasa ürünü]` */
  kodla: [number, string][];
}

/**
 * Sonuçtaki bir grubun satırları (`[perakende kimliği, sayılan, ilk okutma (panel ms)]`): onaylı belge grubun bir satırını
 * taşımasa da (panelde reddedildi) bölüşüm sonuçtaki gibi kurulur, yalnız onaylanan satırların farkı yazılır
 */
export interface SayimGrubuKaydi {
  urun: string;
  satirlar: [number, number, number][];
}

/**
 * Bitirilen sayımın sonucu (sözleşme › Bildirimler `sonuc`): sayılan ve kasada karşılığı olan her ürün için t* anındaki
 * beklenen, fark ve "hareket gördü"; kapsamda olup sayılmayan, perakende kimliği yazılmış, kesirli olmayan ve bitişte
 * beklenen sıfır olmayan ürünler; kasada karşılığı olmayan sayılanlar; sonuca giremeyen stoklu ürün sayısı. `fark`: panel −
 * kasa saat farkı (ms). Hepsi belgenin yerinde (`depo`; yoksa Mağaza): hareketler o yerinkiler; depo sayımında sayılmayan
 * adaylar yalnız o depoda bakiye kaydı olan ürünler
 */
export function sayimSonucu(t: Tx, b: Extract<StokBelgesi, { durum: 'kasada' }>, fark: number, simdi: number, h = urunHaritasi(t), saat?: HareketSaati): SayimSonucu {
  const out: SayimSonucu = { satirlar: [], sayilmayanlar: [], kasadaYok: [], disarida: 0, gruplar: [], kodla: [] };
  const sayilan = new Set<string>();
  const eslenen: { s: SayimKasadaSatiri; u: KasaUrunu }[] = [];
  for (const s of b.satirlar) {
    const u = esle(h, s);
    if (!u) out.kasadaYok.push(s.perakendeId);
    else {
      sayilan.add(u.id);
      if (u.kesirli) out.disarida++;
      else {
        eslenen.push({ s, u });
        if (u.perakendeId !== s.perakendeId) out.kodla.push([s.perakendeId, u.id]);
      }
    }
  }
  const aday = sayilmayanUrunler(t, b, h, sayilan);
  const kimlikli = aday.filter(sayilabilir);
  out.disarida += aday.length - kimlikli.length;
  const hareket = hareketleriOku(t, [...eslenen.map((x) => x.u.id), ...kimlikli.map((u) => u.id)], b.depo, saat);
  // Aynı kasa ürününe düşen satırlar tek grupta: ürün başına tek fark (stok-belge-hesap.ts `sayimGrubu`)
  const satirSonucu = new Map<SayimKasadaSatiri, [number, number, number, 0 | 1]>();
  for (const [uid, grup] of urunGruplari(eslenen)) {
    const h2 = hareket.get(uid)!;
    const g = sayimGrubu(
      h2,
      grup.map((s) => ({ perakendeId: s.perakendeId, sayilan: s.sayilan, ilk: kasaAnina(s.ilk, fark, simdi), s })),
    );
    const son = Math.max(...grup.map((s) => kasaAnina(s.son, fark, simdi)));
    const gordu = hareketGordu(h2, g.tYildiz, son) ? 1 : 0;
    for (const r of g.satirlar) satirSonucu.set(r.satir.s, [r.satir.perakendeId, r.beklenen, r.fark, gordu]);
    if (grup.length > 1) out.gruplar.push({ urun: uid, satirlar: grup.map((s) => [s.perakendeId, s.sayilan, s.ilk]) });
  }
  for (const { s } of eslenen) out.satirlar.push(satirSonucu.get(s)!);
  const bitti = kasaAnina(b.bitti, fark, simdi);
  for (const u of kimlikli) {
    const n = beklenen(hareket.get(u.id)!, bitti);
    if (n !== 0) out.sayilmayanlar.push([u.perakendeId!, n]);
  }
  return out;
}

/** Biten sayımın sonucu henüz yazılmadı ve sayılan bir ürünün kasada karşılığı yok: sonuçtan önce ürün listesine bakılır */
export function sayimdaEksikUrun(t: Tx, b: StokBelgesi): boolean {
  if (b.durum !== 'kasada' || sonucYazildi(t, b)) return false;
  const h = urunHaritasi(t);
  return b.satirlar.some((s) => !esle(h, s));
}

/** Sayımın kapsamında olup sayılmayan (`sayilan` dışındaki) stoklu ürünler; depo sayımında yalnız o depoda bakiyesi olanlar */
function sayilmayanUrunler(t: Tx, b: { depo: number | null; kapsam: 'tam' | 'bolum'; kapsamUrunler: readonly number[] }, h: UrunHaritasi, sayilan: ReadonlySet<string>): KasaUrunu[] {
  const kapsamUrunler = new Set(b.kapsamUrunler);
  const depoda = b.depo === null ? null : depodakiUrunler(t, b.depo);
  return [...h.urunler.values()].filter((u) => u.stoklu && (depoda === null || depoda.has(u.id)) && !sayilan.has(u.id) && (b.kapsam === 'tam' || (u.perakendeId !== null && kapsamUrunler.has(u.perakendeId))));
}
/** Sonucun `sayilmayanlar`'ına girebilen ürün: panelde kimliği var, adetle sayılır */
const sayilabilir = (u: KasaUrunu) => u.perakendeId !== null && !u.kesirli;

/**
 * "Sayılmayanları sıfırla" kararının görmediği ürün sayısı: sayımın sonucu hesaplandıktan sonra eksik belgeler geri
 * getirildiyse, kapsamda olup sonuçta yazmayan ve bitişte beklenen adedi olan ürünler. Karar o malı bilmeden verilmiştir:
 * sayım yeniden hesaplanır. Yeni sonuç geri getirmeden sonradır, aynı nedenle bir daha dönmez
 */
function karardanSonraGelenler(t: Tx, b: Extract<StokBelgesi, { tur: 'sayim'; durum: 'onaylandi' }>, h: UrunHaritasi, belgede: ReadonlySet<string>, bitti: number, saat?: HareketSaati): number {
  const A = schema.auditLog;
  const geri = t.select({ at: sql<number | null>`max(${A.at})` }).from(A).where(eq(A.action, GERI_GETIRME_EYLEMI)).get()?.at;
  if (geri == null) return 0;
  const sonuc = sonSonuc(t, b);
  if (sonuc && sonuc.at >= geri) return 0;
  const bilinen = new Set([...belgede, ...(sonuc?.kayit.ozet.kodla ?? []).map((k) => k[1])]);
  const g = sonuc?.kayit.govde as unknown as Pick<SayimSonucu, 'satirlar' | 'sayilmayanlar' | 'kasadaYok'> | undefined;
  const kimlikler = new Set([...b.satirlar, ...b.sifirla].map((s) => s.perakendeId).concat(g ? [...g.satirlar.map((r) => r[0]), ...g.sayilmayanlar.map((r) => r[0]), ...g.kasadaYok] : []));
  const yeni = sayilmayanUrunler(t, b, h, bilinen).filter((u) => sayilabilir(u) && !kimlikler.has(u.perakendeId!));
  const hareket = hareketleriOku(t, yeni.map((u) => u.id), b.depo, saat);
  return yeni.filter((u) => beklenen(hareket.get(u.id)!, bitti) !== 0).length;
}

/** Eşlenen satırlar kasa ürününe göre (ilk görünüş sırasıyla) */
function urunGruplari<S>(eslenen: readonly { s: S; u: KasaUrunu }[]): Map<string, S[]> {
  const m = new Map<string, S[]>();
  for (const { s, u } of eslenen) {
    const l = m.get(u.id);
    if (l) l.push(s);
    else m.set(u.id, [s]);
  }
  return m;
}

// ─── Onaylı belgenin uygulanması ────────────────────────────────────────────

/** Deftere yazılacak hareket: `locationId` yeri (iç depo; null Mağaza) */
export type KararHareketi = { productId: string; qty: number; an: number; locationId: number | null };

export type UygulamaKarari =
  | {
      tur: 'uygula';
      /** Deftere yazılacak hareketler (sayımda ürün başına bir, transferde satır başına iki) */
      hareketler: KararHareketi[];
      /**
       * Panele bildirilen satırlar (`uygulanan`): satır başına; aynı ürüne düşen sayım satırlarının toplamı o ürünün
       * hareketidir; transferde taşınan adet (artı)
       */
      uygulanan: { perakendeId: number; productId: string; qty: number }[];
      uygulanmayan: [number, StokUygulanmamaNedeni][];
      etkinAn: number;
      /** Yalnız sayımda: belgeyle saklanan ayrıntı (`stock_docs_applied.detail`; panele gitmez) */
      ayrinti?: StokSayimAyrintisi;
    }
  | { tur: 'bekle'; neden: StokBeklemeNedeni; sayi: number | null };

/**
 * Birden çok panel satırı düşen ürünün farkı yazılabilir mi (defter sonuçtakiyle tutuyorken). Kasanın satırlara bölüştürdüğü
 * beklenenin tek tek anlamı yoktur, yalnız toplamı doğrudur. Bu yüzden yazılmaz:
 * - bölüm sayımında (`kapsamUrunler` boş): panel deponun toplamını o beklenenden kurar;
 * - panel bir satırın farkını değiştirdiyse (ör. sayımdan sonra tamamlanan belge sayılan adetlerin içinde);
 * - ürün satırların ilk okutmaları arasında hareket gördüyse: hangi adetten önce olduğu bilinmez.
 * Yeniden hesap aynı bölüşümü verir ve panel aynı rakamı yine değiştirir: sayım `yeniden_hesap`'a düşmez
 */
function grupYazilir(b: { kapsam: 'tam' | 'bolum'; kapsamUrunler: readonly number[] }, hareketler: readonly BelgeHareketi[], g: SayimGrubu<{ ilk: number; s: SayimOnayliSatiri }>): boolean {
  if (b.kapsam === 'bolum' && !b.kapsamUrunler.length) return false;
  const sonIlk = Math.max(...g.satirlar.map((r) => r.satir.ilk));
  return g.satirlar.every(({ satir: { s }, fark }) => s.fark === fark) && !hareketler.some((h) => h.qty !== 0 && h.an > g.tYildiz && h.an <= sonIlk);
}

/**
 * Onaylı belgenin yeniden hesabı (yazmaz). Belgenin deposu kasada tanımlı değilse hiçbir şey hesaplanmaz (`depo_yok`).
 * Mal kabul, çıkış ve transferde kasada karşılığı olmayan satır varsa belge hiç uygulanmaz (`urun_yok`); sayımda o satır
 * "uygulanmadı" olur, kalanı uygulanır. Onaylı sayımda yeniden hesap tek satırda bile onaylanan farktan ayrılırsa hiçbir
 * satır yazılmaz (`yeniden_hesap`); kip değiştiyse `egitim_degisti`. Hizmet ürünlü satır her belgede `hizmet` diye
 * uygulanmaz. Aynı kasa ürününe düşen sayım satırları sonuçtaki gibi gruplanır (ürün başına tek hareket); sayılan ürüne ya
 * da başka sıfırla satırına düşen sıfırla satırı hareket yazmaz (`uygulanan`'da 0). Sonuçta saklanan
 * grubun (`gruplar`) bir satırı onaylı belgede yoksa (reddedildi ya da panel düşürdü) ürünün adedi bilinmez: o ürünün
 * satırları uygulanmaz, belge `yeniden_hesap` döngüsüne girmez. Satırın kodu sonuçtan sonra değiştiyse sayım yeniden
 * hesaplanır. Sayım belgenin yerinin
 * hareketleriyle hesaplanır ve hareketleri o yere yazılır. Defter sonuçtakiyle tutuyor ama grubun farkı yazılamıyorsa
 * (`grupYazilir`: panel satırın rakamını değiştirdi) yalnız o ürünün satırları uygulanmaz. "Sıfırla" kararı, sonuçtan sonra
 * geri getirilen malı bilmez: öyle bir ürün varsa sayım yine yeniden hesaplanır (`karardanSonraGelenler`). `fark`: panel ile
 * kasanın saat farkı; `seviye`: panelle konuşulan sözleşme seviyesi (uygulanmayan satırın nedeni ona göre); `saat`: hareketlerin anını kasanın bugünkü saatine çevirir (kasanın saati değiştiyse)
 */
export function uygulamaKarari(
  t: Tx,
  b: Exclude<StokBelgesi, { durum: 'kasada' }>,
  o: { fark: number; simdi: number; egitim: boolean; seviye: number; harita?: UrunHaritasi; gruplar?: readonly SayimGrubuKaydi[]; saat?: HareketSaati },
): UygulamaKarari {
  const depoYok = bilinmeyenDepolar(t, b);
  if (depoYok) return { tur: 'bekle', neden: 'depo_yok', sayi: depoYok };
  const h = o.harita ?? urunHaritasi(t);
  const uygulanmayan: [number, StokUygulanmamaNedeni][] = [];
  if (b.tur !== 'sayim') {
    const eslenen = b.satirlar.map((s) => ({ s, u: esle(h, s) }));
    const yok = eslenen.filter((x) => !x.u).length;
    if (yok) return { tur: 'bekle', neden: 'urun_yok', sayi: yok };
    const an = kasaAnina(b.onaylandi!, o.fark, o.simdi);
    const hareketler: KararHareketi[] = [];
    const uygulanan: { perakendeId: number; productId: string; qty: number }[] = [];
    for (const { s, u } of eslenen) {
      if (u!.isService) uygulanmayan.push([s.perakendeId, 'hizmet']);
      else if (b.tur === 'transfer') {
        // Kaynaktan düşer, hedefe eklenir: ürünün toplamı değişmez; kaynakta yeterli stok aranmaz
        hareketler.push({ productId: u!.id, qty: -s.adet, an, locationId: b.depo }, { productId: u!.id, qty: s.adet, an, locationId: b.hedefDepo });
        uygulanan.push({ perakendeId: s.perakendeId, productId: u!.id, qty: s.adet });
      } else {
        const qty = b.tur === 'cikis' ? -s.adet : s.adet;
        hareketler.push({ productId: u!.id, qty, an, locationId: b.depo });
        uygulanan.push({ perakendeId: s.perakendeId, productId: u!.id, qty });
      }
    }
    return { tur: 'uygula', hareketler, uygulanan, uygulanmayan, etkinAn: an };
  }
  if (b.egitim !== o.egitim) return { tur: 'bekle', neden: 'egitim_degisti', sayi: null };
  const uygulanmayanUrunler: StokSayimAyrintisi['uygulanmayan'] = [];
  const uygun = (u: KasaUrunu | null, perakendeId: number): u is KasaUrunu => {
    if (!u || u.kesirli || u.isService) uygulanmayanUrunler.push([perakendeId, u?.id ?? null]);
    if (!u || u.kesirli) uygulanmayan.push([perakendeId, 'urun_yok']);
    else if (u.isService) uygulanmayan.push([perakendeId, 'hizmet']);
    else return true;
    return false;
  };
  const sayilan: { s: SayimOnayliSatiri; u: KasaUrunu }[] = [];
  for (const s of b.satirlar) {
    const u = esle(h, s);
    if (uygun(u, s.perakendeId)) sayilan.push({ s, u });
  }
  const sifir: { s: SifirlaSatiri; u: KasaUrunu }[] = [];
  for (const s of b.sifirla) {
    const u = esle(h, s);
    if (uygun(u, s.perakendeId)) sifir.push({ s, u });
  }
  const hareket = hareketleriOku(t, [...sayilan, ...sifir].map((x) => x.u.id), b.depo, o.saat);
  const bitti = kasaAnina(b.bitti, o.fark, o.simdi);
  const hareketler: KararHareketi[] = [];
  const uygulanan: { perakendeId: number; productId: string; qty: number }[] = [];
  const satirUygulanan = new Map<SayimOnayliSatiri, { perakendeId: number; productId: string; qty: number }>();
  const onayliKimlikler = new Set(b.satirlar.map((s) => s.perakendeId));
  /** Birden çok panel satırı düşen ve farkı yazılamayan ürünler (`grupYazilir`; onaylı belgede satırı eksik) */
  const yazilmayan = new Set<string>();
  let tutmayan = 0;
  for (const [uid, grup] of urunGruplari(sayilan)) {
    // Sayılan adetler sonuçtakilerdir: panel onaylananın adedini değiştirmiş olabilir
    const sakli = new Map(o.gruplar?.find((x) => x.urun === uid)?.satirlar.map((r) => [r[0], r[1]]));
    const eksik = [...sakli.keys()].filter((id) => !grup.some((s) => s.perakendeId === id));
    // Satır belgede duruyor ama artık bu ürünün değil (kodu sonuçtan sonra düzeltildi): bölüşüm eskidir
    if (eksik.some((id) => onayliKimlikler.has(id))) {
      tutmayan++;
      continue;
    }
    const g = sayimGrubu(
      hareket.get(uid)!,
      grup.map((s) => ({ perakendeId: s.perakendeId, sayilan: sakli.get(s.perakendeId) ?? s.sayilan, ilk: kasaAnina(s.ilk, o.fark, o.simdi), s })),
    );
    const tutmayanlar = eksik.length ? 0 : g.satirlar.filter((r) => r.satir.s.sayilan - r.satir.s.fark !== r.beklenen).length;
    if (tutmayanlar) {
      tutmayan += tutmayanlar;
      continue;
    }
    if (eksik.length || (grup.length > 1 && !grupYazilir(b, hareket.get(uid)!, g))) {
      yazilmayan.add(uid);
      for (const s of grup) {
        uygulanmayan.push([s.perakendeId, o.seviye >= STOK_ORTAK_KOD_SEVIYESI ? 'ortak_kod' : 'urun_yok']);
        uygulanmayanUrunler.push([s.perakendeId, uid]);
      }
      continue;
    }
    for (const { satir, fark } of g.satirlar) satirUygulanan.set(satir.s, { perakendeId: satir.perakendeId, productId: uid, qty: fark });
    hareketler.push({ productId: uid, qty: g.fark, an: g.tYildiz, locationId: b.depo });
  }
  const yazilan = sayilan.filter((x) => !yazilmayan.has(x.u.id));
  if (!tutmayan) for (const { s } of yazilan) uygulanan.push(satirUygulanan.get(s)!);
  const islenen = new Set(sayilan.map((x) => x.u.id));
  for (const { s, u } of sifir) {
    if (islenen.has(u.id)) {
      // Aynı ürün sayıldı ya da önceki sıfırla satırı sıfırladı: ikinci kez düşülmez
      uygulanan.push({ perakendeId: s.perakendeId, productId: u.id, qty: 0 });
      continue;
    }
    islenen.add(u.id);
    const n = beklenen(hareket.get(u.id)!, bitti);
    if (n !== s.beklenen) tutmayan++;
    else if (n !== 0) {
      hareketler.push({ productId: u.id, qty: -n, an: bitti, locationId: b.depo });
      uygulanan.push({ perakendeId: s.perakendeId, productId: u.id, qty: -n });
    }
  }
  if (b.sayilmayanlar === 'sifirla') tutmayan += karardanSonraGelenler(t, b, h, islenen, bitti, o.saat);
  if (tutmayan) return { tur: 'bekle', neden: 'yeniden_hesap', sayi: tutmayan };
  const satirlar = yazilan.map(({ s, u }): StokSayimAyrintisi['satirlar'][number] => [s.perakendeId, u.id, s.sayilan, kasaAnina(s.ilk, o.fark, o.simdi)]);
  const ayrinti = sayimAyrintisi(t, b, h, { bitti, satirlar, uygulanmayan: uygulanmayanUrunler, hareketli: new Set(hareketler.map((m) => m.productId)), saat: o.saat });
  return { tur: 'uygula', hareketler, uygulanan, uygulanmayan, etkinAn: bitti, ayrinti };
}

/**
 * Uygulanan sayımın saklanan ayrıntısı (`StokSayimAyrintisi`; yazmaz, belgenin hareketleri yazılmadan önce çağrılır).
 * Panelde reddedilen satırları kasanın son sonucu söyler (onaylı belge taşımaz): sonuçta olup onaylı belgede olmayan satır,
 * kasada karşılığı bulunmamış olan dahil. Sonuç kaydı yoksa (başka kurulum, saklama süresi geçmiş) bilinmiyordur, null.
 * Sonucun `satirlar`'ındaki her satırın kasada ürünü vardı: ürünü bulunamayan (koduyla eşlenmiş, `ozet.kodla`'yı yazmayan
 * sürümün sonucu) `reddedilenEksik` ile işaretlenir
 */
function sayimAyrintisi(
  t: Tx,
  b: Extract<StokBelgesi, { tur: 'sayim'; durum: 'onaylandi' }>,
  h: UrunHaritasi,
  o: Pick<StokSayimAyrintisi, 'bitti' | 'satirlar' | 'uygulanmayan'> & { hareketli: ReadonlySet<string>; saat?: HareketSaati },
): StokSayimAyrintisi {
  const onayli = new Set([...b.satirlar, ...b.sifirla].map((s) => s.perakendeId));
  const sonuc = sonSonuc(t, b)?.kayit;
  let reddedilen: StokSayimAyrintisi['reddedilen'] = null;
  let eksik = false;
  if (sonuc) {
    const kodla = new Map(sonuc.ozet.kodla ?? []);
    const urunu = (perakendeId: number) => esle(h, { perakendeId, barkod: null, sku: null })?.id ?? kodla.get(perakendeId) ?? null;
    const kalan = (perakendeId: number) => !onayli.has(perakendeId);
    const g = sonuc.govde as unknown as Pick<SayimSonucu, 'satirlar' | 'kasadaYok'>;
    const urunlu = g.satirlar.filter((r) => kalan(r[0])).map(([id, bek, fark]): [number, string | null, number, null] => [id, urunu(id), bek + fark, null]);
    eksik = urunlu.some((r) => r[1] === null);
    reddedilen = [
      ...urunlu,
      ...g.kasadaYok.filter(kalan).map((id): [number, string | null, null, null] => [id, urunu(id), null, null]),
    ];
  }
  const ayrinti: StokSayimAyrintisi = {
    kaynak: 'kasa',
    yer: b.depo,
    bitti: o.bitti,
    acilis: b.acilis,
    kapsam: b.kapsam,
    kapsamUrunler: kapsamUrunleri(h, b),
    sayilmayanlar: b.sayilmayanlar,
    satirlar: o.satirlar,
    reddedilen,
    ...(eksik ? { reddedilenEksik: true as const } : {}),
    uygulanmayan: o.uygulanmayan,
    disarida: [],
  };
  if (b.sayilmayanlar !== 'sifirla') return ayrinti;
  const belgede = new Set<string | null>([...o.hareketli, ...o.satirlar.map((r) => r[1]), ...(reddedilen ?? []).map((r) => r[1]), ...o.uygulanmayan.map((r) => r[1])]);
  const kalan = [...h.urunler.keys()].filter((id) => !belgede.has(id));
  const beklenenler = new Map([...hareketleriOku(t, kalan, b.depo, o.saat)].map(([id, l]) => [id, beklenen(l, o.bitti)]));
  ayrinti.disarida = sifirlamaDisi(h, b, belgede, beklenenler);
  return ayrinti;
}

/** Bölüm sayımının kapsamı kasa ürünleriyle (`StokSayimAyrintisi.kapsamUrunler`); tam sayımda boş */
export const kapsamUrunleri = (h: UrunHaritasi, b: { kapsam: 'tam' | 'bolum'; kapsamUrunler: readonly number[] }): StokSayimAyrintisi['kapsamUrunler'] =>
  b.kapsam === 'bolum' ? b.kapsamUrunler.flatMap((id): [number, string | null][] => h.perakende.get(id)?.map((u): [number, string] => [id, u]) ?? [[id, null]]) : [];

/**
 * `sifirla` kararının dokunmadığı kasa ürünleri (`StokSayimAyrintisi.disarida`): kapsamda olup belgede yer almayan (`belgede`)
 * ve perakende kimliği olmayan, kesirli birimli, hizmet ya da bitişte adedi (`beklenenler`) sıfır olmayan
 */
export function sifirlamaDisi(h: UrunHaritasi, b: { kapsam: 'tam' | 'bolum'; kapsamUrunler: readonly number[] }, belgede: ReadonlySet<string | null>, beklenenler: ReadonlyMap<string, number>): string[] {
  const bolum = b.kapsam === 'bolum' ? new Set(b.kapsamUrunler) : null;
  const out: string[] = [];
  for (const u of h.urunler.values()) {
    if (belgede.has(u.id) || (bolum && (u.perakendeId === null || !bolum.has(u.perakendeId)))) continue;
    if (u.perakendeId === null || u.kesirli || u.isService || beklenenler.get(u.id)) out.push(u.id);
  }
  return out;
}

// ─── Giden kutusu ───────────────────────────────────────────────────────────

/** Bildirimlerin ortak alanları (sözleşme › Bildirimler): konuşulan seviye, şube, kasa kimliği */
export interface BildirimBaglami {
  v: number;
  sube: string;
  kasa: string;
  egitim: boolean;
  /** Panel − kasa saat farkı (ms) */
  fark: number;
}

/** Giden kutusundaki kayıt: uç, gövde (her denemede aynı; `anahtar` dahil) ve yalnız kasada kalan özet */
export interface BildirimKaydi {
  yol: StokBildirimTuru;
  govde: Record<string, unknown> & { belge: number; surum: number; anahtar: string };
  ozet: {
    tur: StokBelgeTuru | null;
    neden?: StokBeklemeNedeni;
    sayi?: number | null;
    uygulanmayan?: number;
    /** Sayım sonucunda perakende kimliğiyle değil koduyla eşlenen satırlar (`SayimSonucu.kodla`; yoksa alan yok) */
    kodla?: [number, string][];
  };
}

/** Tekrar anahtarı (8–80, `[A-Za-z0-9_-]`): kayıt açılırken bir kez */
export const tekrarAnahtari = () => randomBytes(18).toString('base64url');

const govdeOf = (g: BildirimBaglami, b: { id: number; surum: number }) => ({ v: g.v, sube: g.sube, kasa: g.kasa, anahtar: tekrarAnahtari(), belge: b.id, surum: b.surum, egitim: g.egitim });

function kayitYaz(t: Tx, dedupeKey: string, kayit: BildirimKaydi | OlayKaydi | OzetKaydi, now: number) {
  t.insert(schema.outbox).values({ target: STOK_BELGE_HEDEF, kind: kayit.yol, dedupeKey, payload: kayit, createdAt: now, nextAttemptAt: now }).run();
  // Saklama süresini geçen gönderilmiş kayıtlar; okutmada düşürülen ya da reddedilen (`response` dolu, gönderilmemiş) kayıtlar da
  t.delete(schema.outbox)
    .where(
      and(
        eq(schema.outbox.target, STOK_BELGE_HEDEF),
        or(isNotNull(schema.outbox.sentAt), and(eq(schema.outbox.kind, OLAY_TURU), isNotNull(schema.outbox.response))),
        lt(schema.outbox.createdAt, now - SAKLA_MS),
      ),
    )
    .run();
}

const kayitBul = (t: Tx, dedupeKey: string) =>
  t
    .select()
    .from(schema.outbox)
    .where(and(eq(schema.outbox.target, STOK_BELGE_HEDEF), eq(schema.outbox.dedupeKey, dedupeKey)))
    .get();

const sonucAnahtari = (b: { id: number; surum: number }) => `sonuc:${b.id}:${b.surum}`;
const durumAnahtari = (id: number) => `durum:${id}`;
const uygulandiAnahtari = (id: number) => `uygulandi:${id}`;

/** Bu sürümün sonucu hesaplanıp kuyruğa yazıldı mı */
export const sonucYazildi = (t: Tx, b: { id: number; surum: number }) => !!kayitBul(t, sonucAnahtari(b));

/** Belgenin kasada hesaplanan son sonucunun kaydı (onaylanan sürüm o sonuçtan sonradır) ve hesaplandığı an; yoksa null */
function sonSonuc(t: Tx, b: { id: number }): { kayit: BildirimKaydi; at: number } | null {
  const r = t
    .select({ payload: schema.outbox.payload, at: schema.outbox.createdAt })
    .from(schema.outbox)
    .where(and(eq(schema.outbox.target, STOK_BELGE_HEDEF), eq(schema.outbox.kind, 'sonuc'), like(schema.outbox.dedupeKey, `sonuc:${b.id}:%`)))
    .orderBy(desc(schema.outbox.id))
    .limit(1)
    .get();
  return r?.payload ? { kayit: r.payload as BildirimKaydi, at: r.at } : null;
}

/** Sayım sonucunu giden kutusuna yazar (aynı sürüm için bir kez) */
export function sonucuKuyrugaYaz(t: Tx, b: Extract<StokBelgesi, { durum: 'kasada' }>, s: SayimSonucu, g: BildirimBaglami, now: number): boolean {
  if (sonucYazildi(t, b)) return false;
  kayitYaz(t, sonucAnahtari(b), { yol: 'sonuc', govde: { ...govdeOf(g, b), satirlar: s.satirlar, sayilmayanlar: s.sayilmayanlar, kasadaYok: s.kasadaYok, disarida: s.disarida }, ozet: { tur: 'sayim', ...(s.kodla.length ? { kodla: s.kodla } : {}) } }, now);
  return true;
}

const BEKLEME_METNI: Record<StokBeklemeNedeni, string> = {
  yeniden_hesap: 'yeniden hesap onaylanan farktan ayrıldı',
  egitim_degisti: 'sonuç başka kipte (deneme ya da gerçek) hesaplandı',
  urun_yok: 'kasada karşılığı olmayan ürün var',
  onceki_belge: 'önce bekleyen mal kabul, çıkış ya da transfer uygulanmalı',
  seviye: 'belge bu kasa sürümünün bilmediği bir değer taşıyor',
  bicim: 'belge okunamadı',
  depo_yok: 'belgedeki depo bu kasada tanımlı değil',
};
const TUR_ADI: Record<StokBelgeTuru, string> = { sayim: 'sayım', mal_kabul: 'mal kabul', cikis: 'stok çıkışı', transfer: 'depo transferi' };

/**
 * Belge kasada bekliyor (sözleşme › `durum`): belge başına tek kayıt. Aynı sürüme aynı nedenle yeniden yazılmaz (tekrar
 * ölçüsü belge, sürüm ve neden); başka neden ya da sürüm öncekinin yerine geçer. Yeni bekletme denetim kaydına. Yazdıysa true
 */
export function durumuKuyrugaYaz(
  t: Tx,
  fx: Effects,
  b: { id: number; surum: number; tur: StokBelgeTuru | null },
  neden: StokBeklemeNedeni,
  sayi: number | null,
  g: BildirimBaglami,
  now: number,
): boolean {
  const anahtar = durumAnahtari(b.id);
  const var_ = kayitBul(t, anahtar);
  const eski = var_?.payload as BildirimKaydi | undefined;
  if (eski && eski.govde.surum === b.surum && eski.ozet.neden === neden && (eski.ozet.sayi ?? null) === sayi) return false;
  const kayit: BildirimKaydi = { yol: 'durum', govde: { ...govdeOf(g, b), durum: 'bekliyor', neden, ...(sayi !== null ? { sayi } : {}) }, ozet: { tur: b.tur, neden, sayi } };
  if (var_) {
    t.update(schema.outbox).set({ payload: kayit, createdAt: now, nextAttemptAt: now, attempts: 0, lastError: null, sentAt: null, response: null }).where(eq(schema.outbox.id, var_.id)).run();
  } else kayitYaz(t, anahtar, kayit, now);
  fx.audit(t, {
    action: 'stok.belge_bekliyor',
    severity: neden === 'onceki_belge' || neden === 'egitim_degisti' ? 'info' : 'uyari',
    entity: 'stok_belge',
    entityId: String(b.id),
    message: `${PANEL_ADI}nden gelen ${b.tur ? TUR_ADI[b.tur] : 'belge'} #${b.id} (sürüm ${b.surum}) kasada bekliyor: ${BEKLEME_METNI[neden]}${sayi !== null ? ` (${sayi})` : ''}`,
    data: { belge: b.id, surum: b.surum, neden, sayi },
  });
  return true;
}

/** Belge kasada uygulanmış mı (hangi sürümü) */
export function uygulanmis(t: Tx, id: number): { isaret: number } | null {
  return t.select({ isaret: schema.stockDocsApplied.isaret }).from(schema.stockDocsApplied).where(eq(schema.stockDocsApplied.panelDocId, id)).get() ?? null;
}

const DENETIM_EYLEMI: Record<StokBelgeTuru, string> = { sayim: 'stok.sayim_uygula', mal_kabul: 'stok.malkabul_uygula', cikis: 'stok.cikis_uygula', transfer: 'stok.transfer_uygula' };

/** Ekranda ve denetim kaydında Mağaza (satış alanı; hareketin yeri boş) */
const MAGAZA_ADI = 'Mağaza';

/**
 * `uygulandi`'nın `depoBakiyeleri`'si (seviye 3): belgenin dokunduğu her (depo, ürün) çiftinin yeni bakiyesi, sıfır dahil,
 * satırın perakende kimliğiyle; aynı (depo, perakende kimliği)'ne düşen birden çok kasa ürünü toplanır; depo, sonra
 * perakende kimliği sıralı. Mağaza yazılmaz (panel toplamdan türetir)
 */
export function uygulandiDepoBakiyeleri(t: Tx, depolar: readonly number[], uygulanan: readonly { perakendeId: number; productId: string }[]): [number, number, number][] {
  const urunler = [...new Set(uygulanan.map((m) => m.productId))];
  if (!depolar.length || !urunler.length) return [];
  const L = schema.stockLocationBalances;
  const bakiye = new Map(
    t
      .select({ productId: L.productId, locationId: L.locationId, qty: L.qty })
      .from(L)
      .where(and(inArray(L.locationId, [...depolar]), inArray(L.productId, urunler)))
      .all()
      .map((r) => [`${r.locationId}:${r.productId}`, r.qty]),
  );
  const kimlik = new Map<number, Set<string>>();
  for (const m of uygulanan) {
    const s = kimlik.get(m.perakendeId) ?? new Set<string>();
    s.add(m.productId);
    kimlik.set(m.perakendeId, s);
  }
  const siraliKimlik = [...kimlik].sort((a, c) => a[0] - c[0]);
  const out: [number, number, number][] = [];
  for (const d of [...depolar].sort((a, c) => a - c)) {
    for (const [pid, ids] of siraliKimlik) out.push([d, pid, [...ids].reduce((n, id) => n + (bakiye.get(`${d}:${id}`) ?? 0), 0)]);
  }
  return out;
}

/** Defterdeki en büyük hareket numarası; defter boşsa 0 */
function sonHareket(t: Tx | DB): number {
  const M = schema.stockMoves;
  return Number(t.select({ n: sql<number>`coalesce(max(${M.id}), 0)` }).from(M).get()?.n ?? 0);
}

/**
 * Belgenin defterdeki sırası (`stock_docs_applied.sira`): belge yazılmadan önceki en büyük hareket numarası. En üstteki
 * hareketler silinmişse (deneme günü) sıra, uygulanmış belgelerin en büyük sırasının altına düşmez: sonra uygulanan belge
 * hareketi olmayan önceki belgenin önüne geçmez
 */
export function belgeSirasi(t: Tx | DB): number {
  const D = schema.stockDocsApplied;
  const belge = t.select({ n: sql<number>`coalesce(max(${D.sira}), 0)` }).from(D).get()?.n ?? 0;
  return Math.max(sonHareket(t), Number(belge));
}

/** Bir sıradaki son belgenin uygulandığı an */
function siradakiSonBelge(t: Tx | DB, sira: number): number | null {
  const D = schema.stockDocsApplied;
  const son = t.select({ n: sql<number | null>`max(${D.appliedAt})` }).from(D).where(eq(D.sira, sira)).get()?.n;
  return son == null ? null : Number(son);
}

/** Defterin sonu: saat ölçümünün yeri */
export function defterSonu(t: Tx | DB): SaatOlcumuYeri {
  const sira = belgeSirasi(t);
  return { sira, belge: siradakiSonBelge(t, sira) ?? 0 };
}

/**
 * Belgenin uygulandığı an. Hareketi olmayan belge sırayı ilerletmez: ardından uygulananın sırası aynıdır ve yerini bu an
 * belirler. Kasanın saati ilerlememiş ya da geri alınmışsa an, aynı sıradaki belgelerin en sonuncusunu 1 ms geçer
 */
export function uygulamaAni(t: Tx, sira: number, now: number): number {
  const son = siradakiSonBelge(t, sira);
  return son === null ? now : Math.max(now, son + 1);
}

/**
 * Onaylı belgeyi TEK işlemde uygular: hareketler (`ref` belge, `effective_at` etkin an, yeri), bakiyeler (depoda deponun
 * bakiyesi de), `stock_docs_applied` (belgenin sırası ve sayımın ayrıntısıyla), denetim kaydı ve `uygulandi` bildirimi (konuşulan seviye 3 ve üstünde, belge bir
 * depoya dokunduysa `depoBakiyeleri` ile); aynı belgenin bekleyen durum bildirimi kalkar. Belge uygulanmışsa hiçbir şey
 * yazmaz (false). Olay çağıranın `fx.flush()`'ıyla, işlemden sonra
 */
export function belgeyiUygula(t: Tx, fx: Effects, b: Exclude<StokBelgesi, { durum: 'kasada' }>, k: Extract<UygulamaKarari, { tur: 'uygula' }>, g: BildirimBaglami, now: number): boolean {
  if (uygulanmis(t, b.id)) return false;
  const tur = b.tur === 'sayim' ? (b.acilis ? 'acilis' : 'sayim') : b.tur;
  const ref = String(b.id);
  const sira = belgeSirasi(t);
  const uygulandi = uygulamaAni(t, sira, now);
  for (const m of k.hareketler) belgeHareketiYaz(t, { productId: m.productId, qty: m.qty, type: tur, ref, effectiveAt: m.an, locationId: m.locationId }, uygulandi);
  const egitim = g.egitim;
  t.insert(schema.stockDocsApplied).values({ panelDocId: b.id, kind: b.tur, isaret: b.surum, appliedAt: uygulandi, egitim, sira, detail: k.ayrinti ?? null }).run();
  const urunler = [...new Set(k.uygulanan.map((m) => m.productId))];
  const bakiye = new Map(
    urunler.length
      ? t
          .select({ id: schema.stockBalances.productId, qty: schema.stockBalances.qty })
          .from(schema.stockBalances)
          .where(inArray(schema.stockBalances.productId, urunler))
          .all()
          .map((r) => [r.id, r.qty])
      : [],
  );
  const bakiyeler = new Map<number, number>();
  for (const m of k.uygulanan) bakiyeler.set(m.perakendeId, bakiye.get(m.productId) ?? 0);
  const basi = `${b.onaylayan ?? PANEL_ADI} onayladı, ${TUR_ADI[b.tur]} #${b.id} (sürüm ${b.surum}) stoğa işlendi${egitim ? ' (deneme kipi)' : ''}`;
  const uygulanmadi = k.uygulanmayan.length ? `, ${k.uygulanmayan.length} satır uygulanmadı` : '';
  if (b.tur === 'transfer') {
    // Transferde net yoktur (sıfır): kaynak, hedef ve taşınan adet
    const L = schema.stockLocations;
    const adlar = new Map(t.select({ id: L.id, name: L.name }).from(L).where(inArray(L.id, belgeninDepolari(b))).all().map((r) => [r.id, r.name]));
    const yerAdi = (d: number | null) => (d === null ? MAGAZA_ADI : (adlar.get(d) ?? `#${d}`));
    const adet = k.uygulanan.reduce((n, m) => n + m.qty, 0);
    fx.audit(t, {
      action: DENETIM_EYLEMI.transfer,
      severity: 'uyari',
      entity: 'stok_belge',
      entityId: ref,
      message: `${basi}: ${yerAdi(b.depo)} → ${yerAdi(b.hedefDepo)}, ${k.uygulanan.length} satır, ${adet} adet${uygulanmadi}`,
      data: { belge: b.id, surum: b.surum, onaylayan: b.onaylayan ?? PANEL_ADI, kaynak: b.depo, hedef: b.hedefDepo, satir: k.uygulanan.length, adet, uygulanmayan: k.uygulanmayan.length, egitim },
    });
  } else {
    const net = k.hareketler.reduce((n, m) => n + m.qty, 0);
    fx.audit(t, {
      action: DENETIM_EYLEMI[b.tur],
      severity: 'uyari',
      entity: 'stok_belge',
      entityId: ref,
      message: `${basi}: ${k.uygulanan.length} satır, net ${net > 0 ? `+${net}` : net}${uygulanmadi}`,
      data: { belge: b.id, surum: b.surum, onaylayan: b.onaylayan ?? PANEL_ADI, satir: k.uygulanan.length, net, uygulanmayan: k.uygulanmayan.length, egitim },
    });
  }
  const depolar = belgeninDepolari(b);
  kayitYaz(
    t,
    uygulandiAnahtari(b.id),
    {
      yol: 'uygulandi',
      govde: {
        ...govdeOf(g, b),
        an: new Date(now + g.fark).toISOString(),
        uygulanan: k.uygulanan.map((m) => [m.perakendeId, m.qty]),
        uygulanmayan: k.uygulanmayan,
        bakiyeler: [...bakiyeler],
        // Seviye 3'ün alanı yalnız o seviyede ve belge bir depoya dokunduysa (panel alttaki seviyede alanı reddeder)
        ...(g.v >= STOK_DEPO_SEVIYESI && depolar.length ? { depoBakiyeleri: uygulandiDepoBakiyeleri(t, depolar, k.uygulanan) } : {}),
      },
      ozet: { tur: b.tur, uygulanmayan: k.uygulanmayan.length },
    },
    now,
  );
  t.delete(schema.outbox)
    .where(and(eq(schema.outbox.target, STOK_BELGE_HEDEF), eq(schema.outbox.dedupeKey, durumAnahtari(b.id)), isNull(schema.outbox.sentAt)))
    .run();
  if (k.hareketler.length) fx.emit({ topic: 'stock', kind: 'stok.hareket' });
  return true;
}

/** Panel `uygulandi`'yı aldı: `reported_at` */
export function uygulandiBildirildi(t: Tx, id: number, now: number) {
  t.update(schema.stockDocsApplied).set({ reportedAt: now }).where(and(eq(schema.stockDocsApplied.panelDocId, id), isNull(schema.stockDocsApplied.reportedAt))).run();
}

/** Bildirimi gitmemiş uygulanan belgeler ("Denemeyi bitir" bunları silse de yeniden uygulanmasın diye saklanır) */
export function bildirilmeyenBelgeler(t: Tx): { id: number; surum: number }[] {
  return t
    .select({ id: schema.stockDocsApplied.panelDocId, surum: schema.stockDocsApplied.isaret })
    .from(schema.stockDocsApplied)
    .where(isNull(schema.stockDocsApplied.reportedAt))
    .all();
}

/**
 * Gövdesi bu şubenin olan kayıtlar. Şube değişince eski şubenin kayıtları kutuda durur ama gitmez (anahtar artık yeni
 * şubenindir, panel reddeder); şube geri alınırsa gider. Gövdesinde şube olmayan (okunamayan) kayıt ayrılmaz
 */
export const subeninKaydi = (sube: string | null) => (sube === null ? undefined : sql`coalesce(json_extract(${schema.outbox.payload}, '$.govde.sube'), ${sube}) = ${sube}`);

/** Panele gitmeyi bekleyen bildirim sayısı (düşürülen, kalıcı reddedilen ve eski şubeninki sayılmaz; okutmalar mal kabulün penceresinde) */
export function gidecekBildirim(t: Tx, sube: string | null): number {
  return t
    .select({ response: schema.outbox.response })
    .from(schema.outbox)
    .where(and(inArray(schema.outbox.target, [STOK_BELGE_HEDEF, STOK_TRANSFER_HEDEF]), ne(schema.outbox.kind, OLAY_TURU), ne(schema.outbox.kind, OZET_TURU), isNull(schema.outbox.sentAt), subeninKaydi(sube)))
    .all()
    .filter((r) => !r.response || (r.response.dusuruldu === undefined && r.response.reddedildi !== true)).length;
}

/** "Denemeyi bitir"in sakladığı, bildirimi panele henüz gitmemiş deneme belgeleri (`sync_state`) */
export const DENEMEDE_UYGULANAN = 'stok.denemede';

/**
 * "Denemeyi bitir" (server/services/deneme.ts) stok tablolarını boşaltmadan hemen önce, aynı işlemde: bildirimi panele
 * gitmemiş deneme belgelerinin kimliği saklanır. Panel `uygulandi`'yı alana dek belgeyi listede verse de kasa onu gerçek
 * deftere yeniden uygulamaz (bildirim giden kutusunda kalır ve gider). Stok kapalıysa tablo boştur, hiçbir şey yazılmaz
 */
export function denemedeUygulananlariSakla(t: Tx, now = Date.now()): number {
  const ids = bildirilmeyenBelgeler(t).map((b) => b.id);
  if (!ids.length) return 0;
  const eski = t.select({ value: schema.syncState.value }).from(schema.syncState).where(eq(schema.syncState.key, DENEMEDE_UYGULANAN)).get()?.value;
  const hepsi = [...new Set([...(Array.isArray(eski) ? eski.filter((x): x is number => typeof x === 'number') : []), ...ids])].slice(-500);
  t.insert(schema.syncState)
    .values({ key: DENEMEDE_UYGULANAN, value: hepsi, updatedAt: now })
    .onConflictDoUpdate({ target: schema.syncState.key, set: { value: hepsi, updatedAt: now } })
    .run();
  return ids.length;
}

// ─── Stok özeti (KP-24) ─────────────────────────────────────────────────────

/** Giden kutusunda stok özetinin türü ve tek kaydının anahtarı (bekleyen tek özet: yenisi eskisinin yerine) */
export const OZET_TURU = 'ozet' as const;
export const OZET_ANAHTARI = 'stok-ozet';
/** Özetin nedeni (sözleşme › Bildirimler `ozet`) */
export type StokOzetNedeni = 'gun_sonu' | 'belge' | 'deneme_bitti';

/** Özetin giden kutusu kaydı: gövde (her denemede aynı; `anahtar` ve `an` dahil) ve kasada kalan özet */
export interface OzetKaydi {
  yol: typeof OZET_TURU;
  govde: Record<string, unknown> & { anahtar: string; neden: StokOzetNedeni };
  ozet: { neden: StokOzetNedeni; urun: number; disarida: number };
}

/**
 * Özetin bakiyeleri (sözleşme › `ozet`): perakende kimliği olan bütün stoklu ürünler, sıfır dahil (`[perakendeId, miktar]`,
 * kimliğe göre); kimliği olmayan stoklu ürün yalnız `disarida` sayısına girer. Stoklu: hizmet değil ve satışta ya da
 * bakiyesi var (Yönetim › Stok'un listesi, `urunHaritasi`). Aynı kimliğe düşen iki kasa ürününün bakiyesi toplanır
 */
export function ozetBakiyeleri(t: Tx): { bakiyeler: [number, number][]; disarida: number } {
  const bakiye = new Map(t.select({ id: schema.stockBalances.productId, qty: schema.stockBalances.qty }).from(schema.stockBalances).all().map((r) => [r.id, r.qty]));
  const toplam = new Map<number, number>();
  let disarida = 0;
  for (const u of urunHaritasi(t).urunler.values()) {
    if (!u.stoklu) continue;
    if (u.perakendeId === null) disarida++;
    else toplam.set(u.perakendeId, (toplam.get(u.perakendeId) ?? 0) + (bakiye.get(u.id) ?? 0));
  }
  return { bakiyeler: [...toplam].sort((a, b) => a[0] - b[0]), disarida };
}

/**
 * Özetin depo bakiyeleri (seviye 3, sözleşme › `ozet` `depoBakiyeleri`): perakende kimliği olan ürünlerin sıfırdan farklı
 * bütün depo bakiyeleri (`[depoId, perakendeId, miktar]`; tam liste); aynı (depo, perakende kimliği)'ne düşen kasa
 * ürünleri toplanır (toplamı sıfır olan çift yazılmaz); depo, sonra perakende kimliği sıralı. Mağaza yazılmaz: `bakiyeler`
 * ürünün bütün yerlerdeki toplamıdır, Mağaza'nınki toplam eksi depolar
 */
export function ozetDepoBakiyeleri(t: Tx): [number, number, number][] {
  const L = schema.stockLocationBalances;
  const rows = t.select({ productId: L.productId, locationId: L.locationId, qty: L.qty }).from(L).where(ne(L.qty, 0)).all();
  if (!rows.length) return [];
  // `bakiyeler`'in ürün kümesi (stoklu, perakende kimliği olan): Mağaza'nın payı her çift için toplamdan türetilebilsin
  const kimlik = new Map([...urunHaritasi(t).urunler.values()].filter((u) => u.stoklu).map((u) => [u.id, u.perakendeId]));
  const toplam = new Map<string, [number, number, number]>();
  for (const r of rows) {
    const pid = kimlik.get(r.productId);
    if (pid == null) continue;
    const k = `${r.locationId}:${pid}`;
    const v = toplam.get(k);
    if (v) v[2] += r.qty;
    else toplam.set(k, [r.locationId, pid, r.qty]);
  }
  return [...toplam.values()].filter((x) => x[2] !== 0).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
}

/**
 * Stok özetini giden kutusuna yazar (sözleşme › Sıklık: gün kapanınca, belge uygulamasından sonra, deneme bitince).
 * Kuyrukta tek özet: önceki özet kaydı (bekleyen, gönderilmiş ya da reddedilmiş) silinir, yenisi yazılır; yolda olan
 * gönderimin sonucu silinen kayda yazılmaz. `an` bakiyenin okunduğu an, panel saatine çevrilmiş (`fark`); `gun` yalnız gün
 * sonunda. `deneme_bitti` bakiye taşımaz (boş dizi): kasanın stok tabloları aynı işlemde boşalmıştır, panel yalnız deneme
 * özetini siler. Konuşulan seviye 3 ve üstünde `depoBakiyeleri` her özette yazılır (`deneme_bitti`'de boş); altında hiç
 */
export function ozetiKuyrugaYaz(t: Tx, g: BildirimBaglami, neden: StokOzetNedeni, gun: string | null, now: number): OzetKaydi {
  const { bakiyeler, disarida } = neden === 'deneme_bitti' ? { bakiyeler: [] as [number, number][], disarida: 0 } : ozetBakiyeleri(t);
  const depolu = g.v >= STOK_DEPO_SEVIYESI ? { depoBakiyeleri: neden === 'deneme_bitti' ? [] : ozetDepoBakiyeleri(t) } : {};
  const kayit: OzetKaydi = {
    yol: OZET_TURU,
    govde: {
      v: g.v,
      sube: g.sube,
      kasa: g.kasa,
      anahtar: tekrarAnahtari(),
      egitim: g.egitim,
      an: new Date(now + g.fark).toISOString(),
      neden,
      ...(neden === 'gun_sonu' && gun ? { gun } : {}),
      bakiyeler,
      ...depolu,
      disarida,
    },
    ozet: { neden, urun: bakiyeler.length, disarida },
  };
  t.delete(schema.outbox)
    .where(and(eq(schema.outbox.target, STOK_BELGE_HEDEF), eq(schema.outbox.kind, OZET_TURU)))
    .run();
  kayitYaz(t, OZET_ANAHTARI, kayit, now);
  return kayit;
}

/** Giden kutusundaki kayıt özet mi (bozuk kayıt gönderilmez) */
export function ozetKaydiMi(p: unknown): p is OzetKaydi {
  const k = p as Partial<OzetKaydi> | null;
  return !!k && k.yol === OZET_TURU && !!k.govde && typeof k.govde === 'object' && typeof k.govde.anahtar === 'string' && typeof k.govde.neden === 'string';
}

// ─── Kasadan okutma (KP-55) ─────────────────────────────────────────────────

/** Giden kutusunda okutma kaydının türü (olay başına bir satır) */
export const OLAY_TURU = 'olaylar' as const;

/** Okutma olayının panele giden biçimi (sözleşme › Bildirimler, "Olay") */
export interface KasaOlayi {
  /**
   * Okutmada bir kez üretilen uuid: olayın tekrar anahtarı, tarayıcıdan kasaya ve kasadan panele her denemede aynı.
   * Okutan sayfa üretir; kimlik göndermeyen eski sayfanın okutmasında ve geri almada kasa üretir
   */
  id: string;
  perakendeId: number | null;
  barkod: string | null;
  adet: number;
  geriAlinan: string | null;
  bolum: null;
  kisi: string | null;
  /** Kasanın saatiyle okutma anı (panel `zaman + (alış anı − gonderim)` ile kendi saatine çevirir) */
  zaman: string;
}

/**
 * Giden kutusundaki okutma kaydı: gövde değil olay ve gönderimin ortak alanları saklanır (sözleşme §4l "Kasada"); `gonderim`
 * her denemede imzadan hemen önce yazılır. `ozet` kasada kalır (pencerenin ürün adı, denetim kaydının belge türü), panele
 * gitmez; türü olmayan eski kayıt mal kabuldür (KP-55a yalnız onu okutuyordu)
 */
export interface OlayKaydi {
  yol: typeof OLAY_TURU;
  baglam: { v: number; sube: string; kasa: string; belge: number };
  olay: KasaOlayi;
  ozet: { ad: string | null; tur?: StokOkutmaTuru };
}

/** Okutma kimliğinin biçimi (uuid, küçük harf) */
const OLAY_KIMLIGI = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const olayAnahtari = (belge: number, id: string) => `olay:${belge}:${id}`;

/** Kaydın biçimi yerinde mi (eski ya da bozuk kayıt gönderilmez) */
export function olayKaydiMi(p: unknown): p is OlayKaydi {
  const k = p as Partial<OlayKaydi> | null;
  return !!k && k.yol === OLAY_TURU && !!k.baglam && typeof k.baglam.belge === 'number' && typeof k.baglam.sube === 'string' && typeof k.baglam.kasa === 'string' && !!k.olay && typeof k.olay.id === 'string';
}

/**
 * Okunan kodun kasa ürünü: satış ekranının okutmasıyla aynı arama (barkod `barkodYaz`, stok kodu `urunKoduYaz`, ikisinde de
 * GTIN denkleri; iki sorgu da koşar). Tek ürün eşleşmezse null: olay yalnız okunan kodla gider, panel kendi kataloğuyla eşler
 */
export function okutulanUrun(t: Tx, kod: string): { id: string; ad: string; perakendeId: number | null; kesirli: boolean } | null {
  const d = okunanDegerler(kod);
  const P = schema.products;
  const bulunan = new Map<string, { id: string; ad: string; perakendeId: number | null; kesirli: boolean }>();
  for (const [kolon, degerler] of [
    [P.barcode, d.barcode],
    [P.sku, d.sku],
  ] as const) {
    if (!degerler.length) continue;
    for (const r of t.select({ id: P.id, name: P.name, saleUnit: P.saleUnit, extSource: P.extSource, extId: P.extId }).from(P).where(inArray(kolon, degerler)).limit(3).all()) {
      // Kesirli birim (metre, kg) panelde adetle sayılmaz (panelin `adetleSayilir`'ı: adet, çift, takım, paket)
      bulunan.set(r.id, { id: r.id, ad: r.name, perakendeId: urunPerakendeKimligi(r), kesirli: !!r.saleUnit && KESIRLI_BIRIMLER.includes(r.saleUnit) });
    }
  }
  return bulunan.size === 1 ? [...bulunan.values()][0]! : null;
}

/** Kimliğin kasadaki kaydı, hangi belgede olursa olsun (panel de kimliği bütün belgelerde bir kez yazar) */
export function kimlikKaydi(t: Tx, id: string): OlayKaydi | null {
  // Kimlik biçimi denetlenmeden LIKE'a girmez
  if (!OLAY_KIMLIGI.test(id)) return null;
  const r = t
    .select({ payload: schema.outbox.payload })
    .from(schema.outbox)
    .where(and(eq(schema.outbox.target, STOK_BELGE_HEDEF), eq(schema.outbox.kind, OLAY_TURU), like(schema.outbox.dedupeKey, `olay:%:${id}`)))
    .get();
  return r && olayKaydiMi(r.payload) ? r.payload : null;
}

/** Okutmayı giden kutusuna yazar (olay başına bir kayıt; dedupe anahtarı belge ve olay kimliği) */
export function okutmayiKuyrugaYaz(t: Tx, k: OlayKaydi, now: number): void {
  // Kimlik bir kez yazılır: yeniden gelen okutmayı çağıran tanır (`belgeyeOkut`), buraya yalnız yeni kimlik gelir
  if (!OLAY_KIMLIGI.test(k.olay.id) || kimlikKaydi(t, k.olay.id)) throw new Error('Okutmanın kimliği geçersiz ya da kullanılmış');
  kayitYaz(t, olayAnahtari(k.baglam.belge, k.olay.id), k, now);
}

/** Belgenin okutma kayıtları (eskisi önce) */
function belgeKayitlari(t: Tx, belge: number) {
  return t
    .select()
    .from(schema.outbox)
    .where(and(eq(schema.outbox.target, STOK_BELGE_HEDEF), eq(schema.outbox.kind, OLAY_TURU), like(schema.outbox.dedupeKey, `olay:${belge}:%`)))
    .orderBy(asc(schema.outbox.id))
    .all()
    .filter((r) => olayKaydiMi(r.payload));
}

/**
 * Gönderim gitti ama panel bazı olaylarını yazmadı (yanıtın `yazilan + yinelenen`'i gönderilenden az; panel olay başına reddi
 * yanıtta adlandırmaz): o gönderimin kayıtlarında `response.eksik` (yazılmayan sayı) ve `response.gonderim` (gönderimin anı)
 */
export interface EksikYazim {
  eksik: number;
  gonderim: string;
}
const eksikYazim = (r: { response: Record<string, unknown> | null }): EksikYazim | null =>
  r.response && typeof r.response.eksik === 'number' && typeof r.response.gonderim === 'string' ? (r.response as unknown as EksikYazim) : null;

const olayDurumu = (r: { sentAt: number | null; response: Record<string, unknown> | null }): StokOkutmaDurumu =>
  r.sentAt != null ? (eksikYazim(r) ? 'denetle' : 'gitti') : r.response ? 'yazilmadi' : 'bekliyor';

/** Kasanın bu belgeye okuttuğu olay (kimliğiyle) ve durumu; geri alınmış mı */
export function belgeOkutmasi(t: Tx, belge: number, id: string): { kayit: OlayKaydi; at: number; durum: StokOkutmaDurumu; geriAlindi: boolean } | null {
  const rows = belgeKayitlari(t, belge);
  const r = rows.find((x) => (x.payload as OlayKaydi).olay.id === id);
  if (!r) return null;
  const geriAlindi = rows.some((x) => (x.payload as OlayKaydi).olay.geriAlinan === id && olayDurumu(x) !== 'yazilmadi');
  return { kayit: r.payload as OlayKaydi, at: r.createdAt, durum: olayDurumu(r), geriAlindi };
}

/** Pencerede gösterilen son okutmalar */
const OKUTMA_LISTESI = 100;

/** Okutma penceresi: bu kasanın okuttukları (en yenisi üstte), net adet, bekleyen ve yazılmayan sayısı */
export function belgeOkutmalari(t: Tx, belge: number, acik: boolean, egitim: boolean): StokBelgeOkutmalariDTO {
  const rows = belgeKayitlari(t, belge);
  const geriAlinan = new Set(rows.filter((r) => olayDurumu(r) !== 'yazilmadi').map((r) => (r.payload as OlayKaydi).olay.geriAlinan).filter((x): x is string => !!x));
  let toplam = 0;
  let bekleyen = 0;
  let yazilmadi = 0;
  /** Gönderim başına yazılmayan sayı (bir gönderimin kayıtları aynı sayıyı taşır) */
  const eksikler = new Map<string, number>();
  const okutmalar: StokOkutmaDTO[] = rows.map((r) => {
    const k = r.payload as OlayKaydi;
    const durum = olayDurumu(r);
    if (durum === 'yazilmadi') yazilmadi++;
    else toplam += k.olay.adet;
    const e = eksikYazim(r);
    if (e) eksikler.set(e.gonderim, e.eksik);
    if (durum === 'bekliyor') bekleyen++;
    return { id: k.olay.id, ad: k.ozet?.ad ?? null, barkod: k.olay.barkod, adet: k.olay.adet, at: r.createdAt, durum, geriAlinan: k.olay.geriAlinan, geriAlindi: geriAlinan.has(k.olay.id) };
  });
  const eksik = [...eksikler.values()].reduce((a, b) => a + b, 0);
  return { belge, acik, okutmalar: okutmalar.reverse().slice(0, OKUTMA_LISTESI), toplam, bekleyen, yazilmadi, eksik, egitim };
}

/** Gönderilmeyi bekleyen okutma sayısı (düşürülen ve reddedilen sayılmaz) */
export function bekleyenOkutma(t: Tx): number {
  return t
    .select({ id: schema.outbox.id })
    .from(schema.outbox)
    .where(and(eq(schema.outbox.target, STOK_BELGE_HEDEF), eq(schema.outbox.kind, OLAY_TURU), isNull(schema.outbox.sentAt), isNull(schema.outbox.response)))
    .all().length;
}
