import { and, asc, eq, gt, inArray, isNull, or, sql } from 'drizzle-orm';
import { etiketSayisi } from '@shared/etiket-adet';
import type { EtiketBelgesiDTO, EtiketIsiDTO, EtiketSayisi } from '@shared/etiket-ekrani';
import { db, schema } from '../db/client';
import { type AuthUser, can } from '../lib/auth';
import { HttpError, ileti, notFound } from '../lib/http';
import { kasadaEkAcik } from '../lib/profil-kapisi';
import { satisAlaniAdetleri } from './stok';

/**
 * Etiket sayısının stoktan gelen yanı (mağaza, `stok` özelliği açıkken): satış alanındaki adet ve panelin belgesinde gelen
 * adet. Kör sayım: ikisini de yalnız `stok.yonet` görür (Yönetim › Stok'un yetkisi). Etiketi basabilen ama stoğu
 * göremeyen kişiye sayısı stoktan gelen işin ve raf satırının sayıları da gitmez (`gorulenIs`, server/services/etiket.ts)
 */
export const stokAdediGorur = (user: AuthUser): boolean => can(user, 'stok.yonet');

/** Ürün başına satış alanındaki adet ve ondan basılacak etiket. Kasada olmayan ürün de yanıtta: bilinmiyor */
export function satisAlaniSayilari(ids: readonly string[]): Record<string, EtiketSayisi> {
  const P = schema.products;
  const adetler = satisAlaniAdetleri(db, ids);
  const birimler = new Map<string, string | null>();
  for (let i = 0; i < ids.length; i += 500)
    for (const p of db.select({ id: P.id, birim: P.saleUnit }).from(P).where(inArray(P.id, ids.slice(i, i + 500))).all()) birimler.set(p.id, p.birim);
  return Object.fromEntries(ids.map((id) => [id, etiketSayisi(adetler.get(id) ?? null, birimler.get(id))]));
}

/** Mağazaya mal getiren hareket: mal kabulün satırı ya da satış alanına giren transfer */
const gelenKosulu = () => {
  const M = schema.stockMoves;
  return and(gt(M.qty, 0), or(eq(M.type, 'mal_kabul'), and(eq(M.type, 'transfer'), isNull(M.locationId))));
};
/** Etiketi basılabilen ürün: satıştan kalkmamış ve hizmet değil (kasada gizli olan da: mal yeni gelmiştir) */
const basilirKosulu = () => and(isNull(schema.products.extRemovedAt), eq(schema.products.isService, false));

/** Uygulanan belgelerden etiketi basılacak ürünü olanlar (Yönetim › Stok'un "Etiketleri bas"ı); etiket basımı kapalıysa boş */
export function etiketlikBelgeler(belgeler: readonly number[]): Set<number> {
  if (!belgeler.length || !kasadaEkAcik('magazaEtiket') || !kasadaEkAcik('magazaStok')) return new Set();
  const [M, P] = [schema.stockMoves, schema.products];
  return new Set(
    db.selectDistinct({ ref: M.ref }).from(M).innerJoin(P, eq(P.id, M.productId)).where(and(inArray(M.ref, belgeler.map(String)), gelenKosulu(), basilirKosulu())).all().map((r) => Number(r.ref)),
  );
}

/** Uygulanan belgenin mağazaya getirdiği ürünler, kasadaki sırayla (etiketler gibi) ve gelen adetle */
export function etiketBelgesi(belge: number): EtiketBelgesiDTO {
  const [D, M, P, K] = [schema.stockDocsApplied, schema.stockMoves, schema.products, schema.categories];
  if (!db.select({ id: D.panelDocId }).from(D).where(eq(D.panelDocId, belge)).get()) throw notFound('Belge');
  const satirlar = db
    .select({ id: P.id, birim: P.saleUnit, adet: sql<number>`sum(${M.qty})` })
    .from(M)
    .innerJoin(P, eq(P.id, M.productId))
    .innerJoin(K, eq(K.id, P.categoryId))
    .where(and(eq(M.ref, String(belge)), gelenKosulu(), basilirKosulu()))
    .groupBy(P.id)
    .orderBy(asc(K.sort), asc(K.name), asc(P.sort), asc(P.name))
    .all();
  return { belge, satirlar: satirlar.map((s) => ({ productId: s.id, gelen: etiketSayisi(Number(s.adet), s.birim) })) };
}

const varsa = (n: number) => Math.min(1, n);
/** Sayısı stoktan gelen satır (`hepsi`: ne olursa olsun) sayısız; öbürü olduğu gibi */
function sayisiz<T extends { kopya: number; stoktan?: true }>(s: T, hepsi = false): Omit<T, 'stoktan'> & { sayiGizli?: true } {
  if (!hepsi && !s.stoktan) return s;
  const { stoktan: _stoktan, ...d } = s;
  return { ...d, kopya: varsa(s.kopya), sayiGizli: true };
}

/**
 * İşin kişiye giden hali. Sayısı stoktan gelen işte stok yetkisi olmayana hiçbir sayı gitmez: sayılar yalnız var (1) ya da
 * yok (0), listeye geri alınacak satırlar boş. Ürünlerin adı kalır: kâğıt bitince ve iş yarıda kalınca yine sürdürebilir.
 * Kendi işine önceki işten taşınan öyle etiketlerin (silinen, çıktığı bilinmeyen) yalnız kendi sayısı gizlenir
 */
export function gorulenIs(user: AuthUser, is: EtiketIsiDTO): EtiketIsiDTO {
  if (stokAdediGorur(user)) return is;
  const { stoktan, yazicidaStoktan, ...d } = is;
  const gizli = !!stoktan;
  const ortak = {
    yazicida: gizli || yazicidaStoktan ? varsa(d.yazicida) : d.yazicida,
    silinen: d.silinen.map((s) => sayisiz(s, gizli)),
    bilinmeyen: d.bilinmeyen.map((e) => sayisiz(e, gizli)),
  };
  if (!gizli) return { ...d, ...ortak, kalan: d.kalan.map((k) => sayisiz(k)) };
  return {
    ...d,
    ...ortak,
    sayiGizli: true,
    gonderilen: varsa(d.gonderilen),
    toplam: varsa(d.toplam),
    sonEtiket: d.sonEtiket && { ...sayisiz(d.sonEtiket, true), ...(d.sonEtiket.once ? { once: d.sonEtiket.once.map((e) => sayisiz(e, true)) } : {}) },
    atlanan: d.atlanan.map((a) => ({ ...a, gonderilen: varsa(a.gonderilen), belirsiz: varsa(a.belirsiz) })),
    satirlar: [],
    kalan: [],
    yinelenen: 0,
  };
}

/** Süren iş varken yeni iş: kaçta kaç olduğu söylenir, sayısı stoktan gelen işte yetkisize söylenmez */
export function mesgulHatasi(user: AuthUser, is: Pick<EtiketIsiDTO, 'id' | 'gonderilen' | 'toplam' | 'stoktan'>): HttpError {
  const gizli = is.stoktan && !stokAdediGorur(user);
  return new HttpError(409, gizli ? ileti('hata.etiket_yazici_mesgul.is') : ileti('hata.etiket_yazici_mesgul', { n: is.gonderilen, toplam: is.toplam }), 'etiket_yazici_mesgul', { is: is.id });
}

/** Denetim kaydı okuyana: sayısı stoktan gelen baskının satırı stok yetkisi olmayana sayısız. Kayıtta sayılar durur */
export function etiketKaydi<T extends { action: string; message: string; data?: unknown }>(user: AuthUser, a: T): T {
  if (a.action !== 'etiket.basim' || !(a.data as { stoktan?: boolean } | null)?.stoktan || stokAdediGorur(user)) return a;
  const sonuc = (a.data as { sonuc?: string }).sonuc === 'iptal' ? 'durduruldu' : 'bitti';
  return { ...a, message: `Etiket basımı ${sonuc}; etiket sayısını yalnız stok yetkisi olan görür`, data: null };
}
