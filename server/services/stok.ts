import { and, desc, eq, inArray, isNotNull, lt, or, type SQLWrapper, sql } from 'drizzle-orm';
import { ekAcik } from '@shared/profil-ekranlari';
import type { StokBakiyeDTO, StokHareketDTO } from '@shared/types';
import { type DB, schema, type Tx } from '../db/client';
import type { StokHareketTuru } from '../db/schema';
import type { Effects } from '../lib/effects';
import { kasaProfili } from '../lib/profil';

/**
 * Mağaza kasasının stok defteri (KP-16a; docs/03-ENTEGRASYON.md §4k, docs/kenya/magaza-stok-tasarim.md §3.4). Stoğun sahibi
 * kasadır (K3): satış ve geri alınması satışla AYNI veritabanı işleminde deftere yazılır, internet yokken de doğrudur.
 *
 * - **Yalnız mağaza kasasında:** profil `perakende` ve şubenin `stok` özelliği açık (`ekAcik('magazaStok')`). Kafe kasasında
 *   (profil yok ya da varsayılan) hiçbir işlev tabloya dokunmaz; satışın, iptalin, iadenin yanıtı ve veritabanı etkisi bugünkü
 *   gibidir (tests/stok-kafe-sabit.test.ts).
 * - **Satışın kesinleştiği an** adisyonun kapandığı andır (`kapali`; ödeme alınıp satış kapanınca, ödenmeden kapanan ikram ve
 *   sıfır tutarlı adisyon dahil): mağaza masasız kipte satar, açık adisyonun kalemleri henüz satış değildir. Kapanmış
 *   adisyonun kalemleri değişmez (kalem işlemleri açık adisyon ister); kapanmış adisyon yalnız ödeme iptali, yeniden açma,
 *   kalem iadesi ve kapanmış siparişi iptal ile açılır ya da iptal olur.
 * - **Eşitleme:** defter sipariş başına "kapanmışsa kalemlerin adedi kadar düşük, değilse hiç" durumuna getirilir
 *   (`siparisiEsitle`): yazılan, istenenle şimdiye dek yazılanın farkıdır. Aynı isteğin yinelenmesi, yeniden deneme ya da
 *   bir yolun ikinci kez çağrılması ikinci kez düşmez (fark sıfır). Eksi fark `satis`, artı fark `iptal` (ya da kalem
 *   iadesinde `iade`) hareketi olur.
 * - **Birleşik işlemler** (kalem iadesi, kapanmış siparişi iptal) içlerinde adisyonu açıp kapatır: ara adımlar yazılmaz,
 *   işlemin sonunda tek eşitleme yapılır (`stokToplu`): iade defterde "İade +1" olarak görünür, "İptal +3, Satış −2" değil.
 * - **Hasarlı iade** stoğa dönmez: iade satırı (`iade` +n) ve aynı anda hasar satırı (`iade_hasarli` −n) yazılır; bakiye
 *   değişmez, ikisi de geçmişte görünür. Eşitleme hasar satırlarına bakmaz.
 * - **Stok dışı kalemler** düşmez: hizmet (karaoke saati, etkinlik ücreti; ürünün ya da kalemin `isService`'i) ve ürünü
 *   olmayan kalem. Bakiye eksiye düşebilir: satış engellenmez ("stok yetersizse satma" eTIMS dalgasında, KP-16c).
 * - **An:** hareket yazıldığı anla durur (`at`), geriye tarih yoktur.
 */

/** Stok defteri bu kasada açık mı: mağaza profili ve `stok` özelliği. Kafede (profil yok ya da varsayılan) hiçbir zaman */
export function stokAcik(t: Tx | DB): boolean {
  return ekAcik('magazaStok', kasaProfili(t));
}

/** Eşitlemenin baktığı türler: siparişin satış hareketleri (hasar satırı ayrı, belge türleri ayrı) */
const SATIS_TURLERI: StokHareketTuru[] = ['satis', 'iptal', 'iade'];
/** Siparişe bağlı bütün türler (deneme silmesi) */
const SIPARIS_TURLERI: StokHareketTuru[] = [...SATIS_TURLERI, 'iade_hasarli'];

export type StokNedeni = 'satis' | 'iptal' | 'iade';

/** Hasarlı iade: kalem ve adet (kalem iadesinin seçimi) */
export interface HasarliSatir {
  itemId: string;
  qty: number;
}

/** Bakiyeye ekler (yoksa açar); hareketle aynı işlemde */
function bakiyeyeEkle(t: Tx | DB, productId: string, qty: number, now: number) {
  t.insert(schema.stockBalances)
    .values({ productId, qty, updatedAt: now })
    .onConflictDoUpdate({ target: schema.stockBalances.productId, set: { qty: sql`${schema.stockBalances.qty} + ${qty}`, updatedAt: now } })
    .run();
}

function hareketYaz(t: Tx | DB, m: { productId: string; qty: number; type: StokHareketTuru; ref: string | null; userId: string | null }, now: number) {
  t.insert(schema.stockMoves).values({ ...m, at: now }).run();
  bakiyeyeEkle(t, m.productId, m.qty, now);
}

/** Siparişin stoktan düşmesi gereken adetleri (ürün başına): kapanmışsa iptal edilmemiş, hizmet olmayan kalemler; değilse boş */
function istenen(t: Tx | DB, orderId: string): Map<string, number> {
  const o = t.select({ status: schema.orders.status }).from(schema.orders).where(eq(schema.orders.id, orderId)).get();
  const out = new Map<string, number>();
  if (o?.status !== 'kapali') return out;
  const rows = t
    .select({ productId: schema.orderItems.productId, qty: schema.orderItems.qty })
    .from(schema.orderItems)
    .innerJoin(schema.products, eq(schema.products.id, schema.orderItems.productId))
    .where(and(eq(schema.orderItems.orderId, orderId), eq(schema.orderItems.voided, false), eq(schema.orderItems.isService, false), eq(schema.products.isService, false)))
    .all();
  for (const r of rows) if (r.productId) out.set(r.productId, (out.get(r.productId) ?? 0) + r.qty);
  return out;
}

/** Siparişin şimdiye dek yazılmış satış hareketleri (ürün başına, işaretli toplam) */
function yazilan(t: Tx | DB, orderId: string): Map<string, number> {
  const rows = t
    .select({ productId: schema.stockMoves.productId, qty: sql<number>`sum(${schema.stockMoves.qty})` })
    .from(schema.stockMoves)
    .where(and(eq(schema.stockMoves.ref, orderId), inArray(schema.stockMoves.type, SATIS_TURLERI)))
    .groupBy(schema.stockMoves.productId)
    .all();
  return new Map(rows.map((r) => [r.productId, Number(r.qty) || 0]));
}

/**
 * Siparişin defterini durumuna getirir (saf eşitleme): her ürün için `−istenen − yazılan` farkı hareket olur. Yazılan
 * hareket sayısını döner
 */
function siparisiEsitle(t: Tx | DB, orderId: string, neden: StokNedeni, userId: string | null, now: number): number {
  const hedef = istenen(t, orderId);
  const once = yazilan(t, orderId);
  let n = 0;
  for (const productId of new Set([...hedef.keys(), ...once.keys()])) {
    const fark = -(hedef.get(productId) ?? 0) - (once.get(productId) ?? 0);
    if (!fark) continue;
    hareketYaz(t, { productId, qty: fark, type: fark < 0 ? 'satis' : neden === 'iade' ? 'iade' : 'iptal', ref: orderId, userId }, now);
    n++;
  }
  return n;
}

/**
 * Birleşik işlemin içindeyken (kalem iadesi, kapanmış siparişi iptal) eşitlenecek siparişler. better-sqlite3 eşzamanlıdır:
 * işlem bitmeden başka istek araya girmez
 */
let toplu: Set<string> | null = null;

/** Gerçek kullanıcı kimliği (Uzaktan ve sistem kapanışında boş) */
const kisi = (userId: string | null | undefined) => (userId && userId !== 'uzaktan' ? userId : null);

/**
 * Siparişin durumu değişti (kapandı, açıldı, iptal oldu): defter aynı işlemde eşitlenir. Stok kapalıysa (kafe) hiçbir şey
 * okumaz ve yazmaz; birleşik işlemin içindeyse sonuna bırakılır
 */
export function stokSiparis(t: Tx, fx: Effects, orderId: string, neden: StokNedeni, userId: string | null | undefined): void {
  if (toplu) {
    toplu.add(orderId);
    return;
  }
  if (!stokAcik(t)) return;
  if (siparisiEsitle(t, orderId, neden, kisi(userId), Date.now())) fx.emit({ topic: 'stock', kind: 'stok.hareket', orderId, byUserId: userId ?? undefined });
}

/**
 * Birleşik işlem: içindeki adımların eşitlemesi sona bırakılır ve tek nedenle yazılır. `hasarli` (yalnız kalem iadesinde):
 * iade edilen adetlerden stoğa dönmeyenler; aynı işlemde hasar satırı olur. İç içe çağrıda dıştaki toplar
 */
export function stokToplu<T>(t: Tx, fx: Effects, neden: StokNedeni, userId: string | null | undefined, fn: () => T, hasarli?: () => HasarliSatir[]): T {
  if (toplu) return fn();
  const siparisler = new Set<string>();
  toplu = siparisler;
  let sonuc: T;
  try {
    sonuc = fn();
  } finally {
    toplu = null;
  }
  if (!stokAcik(t)) return sonuc;
  const now = Date.now();
  let n = 0;
  for (const id of siparisler) n += siparisiEsitle(t, id, neden, kisi(userId), now);
  for (const h of hasarli?.() ?? []) n += hasarSatiri(t, fx, h, kisi(userId), now);
  if (n) fx.emit({ topic: 'stock', kind: 'stok.hareket', byUserId: userId ?? undefined });
  return sonuc;
}

/** Hasarlı iadenin stoktan çıkışı (iade satırı eşitlemeyle yazıldı): stok dışı kalemde hiçbir şey */
function hasarSatiri(t: Tx, fx: Effects, h: HasarliSatir, userId: string | null, now: number): number {
  const it = t
    .select({ orderId: schema.orderItems.orderId, productId: schema.orderItems.productId, name: schema.orderItems.name, isService: schema.orderItems.isService, urunHizmet: schema.products.isService })
    .from(schema.orderItems)
    .innerJoin(schema.products, eq(schema.products.id, schema.orderItems.productId))
    .where(eq(schema.orderItems.id, h.itemId))
    .get();
  if (!it?.productId || it.isService || it.urunHizmet || h.qty <= 0) return 0;
  hareketYaz(t, { productId: it.productId, qty: -h.qty, type: 'iade_hasarli', ref: it.orderId, userId }, now);
  const no = t.select({ no: schema.orders.no }).from(schema.orders).where(eq(schema.orders.id, it.orderId)).get()?.no;
  fx.audit(t, {
    userId,
    action: 'stok.hasarli_iade',
    severity: 'uyari',
    orderId: it.orderId,
    entity: 'product',
    entityId: it.productId,
    message: `#${no ?? '?'} siparişte ${h.qty}× ${it.name} hasarlı iade edildi: stoğa dönmedi`,
    data: { qty: h.qty },
  });
  return 1;
}

/**
 * Silinen siparişlerin stok hareketleri (deneme günlerinin silinmesi; server/services/deneme.ts): satış, iptal, iade ve hasar
 * satırları silinir, etkilenen ürünlerin bakiyesi kalan hareketlerden yeniden hesaplanır (hareketi kalmayan ürünün bakiye
 * satırı kalkar). Kafede tablo boştur, hiçbir şey yazılmaz
 */
export function stokSiparisleriniSil(t: Tx, orderIds: SQLWrapper | readonly string[]): number {
  const M = schema.stockMoves;
  const kosul = and(inArray(M.ref, orderIds), inArray(M.type, SIPARIS_TURLERI));
  const urunler = t.selectDistinct({ productId: M.productId }).from(M).where(kosul).all().map((r) => r.productId);
  if (!urunler.length) return 0;
  const n = t.delete(M).where(kosul).run().changes;
  bakiyeleriYenidenHesapla(t, urunler);
  return n;
}

/** Ürünlerin bakiyesi = hareketlerinin toplamı; hareketi kalmayanın satırı silinir */
function bakiyeleriYenidenHesapla(t: Tx, urunler: string[]) {
  const now = Date.now();
  const toplamlar = new Map(
    t
      .select({ productId: schema.stockMoves.productId, qty: sql<number>`sum(${schema.stockMoves.qty})` })
      .from(schema.stockMoves)
      .where(inArray(schema.stockMoves.productId, urunler))
      .groupBy(schema.stockMoves.productId)
      .all()
      .map((r) => [r.productId, Number(r.qty) || 0]),
  );
  for (const id of urunler) {
    if (!toplamlar.has(id)) t.delete(schema.stockBalances).where(eq(schema.stockBalances.productId, id)).run();
    else t.update(schema.stockBalances).set({ qty: toplamlar.get(id)!, updatedAt: now }).where(eq(schema.stockBalances.productId, id)).run();
  }
}

/** Bütün stok tabloları ("Denemeyi bitir": deneme dönemi bütünüyle silinir) */
export function stokTablolariniSil(t: Tx) {
  t.delete(schema.stockMoves).run();
  t.delete(schema.stockBalances).run();
  t.delete(schema.stockDocsApplied).run();
}

/** Ürünün stok hareketi var mı (hareketi olan ürün silinmez, gizlenir) */
export function stokHareketiVar(t: Tx | DB, productId: string): boolean {
  return !!t.select({ id: schema.stockMoves.id }).from(schema.stockMoves).where(eq(schema.stockMoves.productId, productId)).limit(1).get();
}

// ─── Okuma (Yönetim › Stok) ─────────────────────────────────────────────────

export const STOK_SAYFA = 50;
export const HAREKET_SAYFA = 50;

/** LIKE için kaçış (`%`, `_`, `\`) */
const kacis = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

/**
 * Bakiye listesi: satışta olan ya da hareketi olan ürünler (hizmet hariç), ada göre. Arama: tam barkod ya da stok kodu
 * eşleşmesi önce (okuyucu barkodu yazıp Enter'a basar), sonra ad, kısa ad, barkod ve stok kodunda geçen. Hiç hareketi
 * olmayan ürünün bakiyesi 0'dır (`hareketli: false`)
 */
export function stokListesi(t: Tx | DB, opts: { ara?: string; sayfa?: number }): { satirlar: StokBakiyeDTO[]; toplam: number; tam: StokBakiyeDTO | null; sayfa: number; sayfaBoyu: number } {
  const P = schema.products;
  const B = schema.stockBalances;
  const ara = opts.ara?.trim() ?? '';
  const sayfa = Math.max(0, opts.sayfa ?? 0);
  const temel = and(eq(P.isService, false), or(eq(P.hidden, false), isNotNull(B.productId)));
  // SQLite'ın LIKE'ı ASCII harflerde büyük / küçük harf ayırmaz
  const desen = `%${kacis(ara)}%`;
  const aramaKosulu = ara
    ? or(
        sql`${P.name} like ${desen} escape '\\'`,
        sql`coalesce(${P.shortName}, '') like ${desen} escape '\\'`,
        sql`coalesce(${P.barcode}, '') like ${desen} escape '\\'`,
        sql`coalesce(${P.sku}, '') like ${desen} escape '\\'`,
      )
    : undefined;
  const kosul = aramaKosulu ? and(temel, aramaKosulu) : temel;
  const alanlar = { id: P.id, name: P.name, barcode: P.barcode, sku: P.sku, active: P.active, hidden: P.hidden, qty: B.qty, updatedAt: B.updatedAt };
  const dto = (r: { id: string; name: string; barcode: string | null; sku: string | null; active: boolean; hidden: boolean; qty: number | null; updatedAt: number | null }): StokBakiyeDTO => ({
    productId: r.id,
    name: r.name,
    barcode: r.barcode,
    sku: r.sku,
    onSale: r.active && !r.hidden,
    qty: r.qty ?? 0,
    tracked: r.qty != null,
    updatedAt: r.updatedAt,
  });
  // Okuyucunun yazdığı tam kod: tek ürün (barkod ya da stok kodu; büyük harf duyarsız)
  let tam: StokBakiyeDTO | null = null;
  if (ara) {
    const r = t
      .select(alanlar)
      .from(P)
      .leftJoin(B, eq(B.productId, P.id))
      .where(and(temel, or(eq(P.barcode, ara), sql`upper(coalesce(${P.sku}, '')) = ${ara.toLocaleUpperCase('en')}`)))
      .orderBy(P.name)
      .limit(1)
      .get();
    if (r) tam = dto(r);
  }
  const toplam = t.select({ n: sql<number>`count(*)` }).from(P).leftJoin(B, eq(B.productId, P.id)).where(kosul).get()?.n ?? 0;
  const satirlar = t
    .select(alanlar)
    .from(P)
    .leftJoin(B, eq(B.productId, P.id))
    .where(kosul)
    .orderBy(sql`lower(${P.name})`, P.id)
    .limit(STOK_SAYFA)
    .offset(sayfa * STOK_SAYFA)
    .all()
    .map(dto);
  return { satirlar, toplam: Number(toplam), tam, sayfa, sayfaBoyu: STOK_SAYFA };
}

/**
 * Ürünün hareket geçmişi: en yeni üstte, sayfalı (`once`: önceki sayfanın son hareketinin kimliği). Satış türlerinde
 * siparişin numarası ve kişinin adı da gelir
 */
export function stokHareketleri(t: Tx | DB, productId: string, opts: { once?: number | null }): { urun: StokBakiyeDTO | null; hareketler: StokHareketDTO[]; devami: number | null } {
  const P = schema.products;
  const p = t
    .select({ id: P.id, name: P.name, barcode: P.barcode, sku: P.sku, active: P.active, hidden: P.hidden, qty: schema.stockBalances.qty, updatedAt: schema.stockBalances.updatedAt })
    .from(P)
    .leftJoin(schema.stockBalances, eq(schema.stockBalances.productId, P.id))
    .where(eq(P.id, productId))
    .get();
  if (!p) return { urun: null, hareketler: [], devami: null };
  const M = schema.stockMoves;
  const rows = t
    .select({ id: M.id, qty: M.qty, type: M.type, ref: M.ref, at: M.at, effectiveAt: M.effectiveAt, userName: schema.users.name, orderNo: schema.orders.no })
    .from(M)
    .leftJoin(schema.users, eq(schema.users.id, M.userId))
    .leftJoin(schema.orders, eq(schema.orders.id, M.ref))
    .where(opts.once ? and(eq(M.productId, productId), lt(M.id, opts.once)) : eq(M.productId, productId))
    .orderBy(desc(M.id))
    .limit(HAREKET_SAYFA + 1)
    .all();
  const devami = rows.length > HAREKET_SAYFA ? rows[HAREKET_SAYFA - 1]!.id : null;
  return {
    urun: { productId: p.id, name: p.name, barcode: p.barcode, sku: p.sku, onSale: p.active && !p.hidden, qty: p.qty ?? 0, tracked: p.qty != null, updatedAt: p.updatedAt },
    hareketler: rows.slice(0, HAREKET_SAYFA).map((r) => ({ id: r.id, qty: r.qty, type: r.type, at: r.at, effectiveAt: r.effectiveAt, orderNo: r.orderNo ?? null, ref: r.orderNo != null ? null : r.ref, userName: r.userName ?? null })),
    devami,
  };
}
