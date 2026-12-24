import { and, desc, eq, gt, inArray, isNotNull, lt, lte, or, type SQL, type SQLWrapper, sql } from 'drizzle-orm';
import { iadeNo } from '@shared/iade';
import { ekAcik } from '@shared/profil-ekranlari';
import { STOK_ESIK_VARSAYILAN, type StokDurumu } from '@shared/stok-listesi';
import type { StokBakiyeDTO, StokDepoDTO, StokHareketDTO, StokHareketleriDTO } from '@shared/types';
import { type DB, schema, type Tx } from '../db/client';
import type { StokHareketTuru } from '../db/schema';
import { type Actor, needDirect } from '../lib/auth';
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
 *   iadesinde `iade`) hareketi olur. İptal ve iade hiçbir zaman mal çıkarmaz: o nedenlerde eksi fark yazılmaz.
 * - **Defterin başı:** defter bu kasada stoğun açıldığı anda başlar (`stok.defter`; profil stok açık uygulanınca ya da
 *   yükseltilen mağaza kasasında ilk eşitlemede). O an kapalı olan, yani defter açılmadan satılmış adisyon defterin
 *   dışındadır: iadesi, iptali, ödeme düzeltmesi ve yeniden kapanışı hiçbir hareket yazmaz (mal defterden önce çıkmıştır;
 *   iade edilenin rafa dönüşü sayımla düzelir). Böyle bir adisyon yeniden açılıp ona yeni mal eklenirse o mal da düşmez:
 *   yeni satış yeni adisyonla yapılır, kalan fark sayımla düzelir. Stok kapatılınca baş silinir, yeniden açılınca yeni
 *   baştan başlar. Baş, o anın yanında siparişlerin en büyük kayıt sırasını da (`sira`) tutar ve sıra kaydı olan defter
 *   yalnız ona bakar: defterden sonra açılan sipariş, kasanın saati geri alınsa da içeride; defterden önce saat ileriyken
 *   açılmış sipariş dışarıdadır (`defterDisi`). Sırasız eski kayıtta karar saatle verilir.
 * - **Birleşik işlemler** (kalem iadesi, kapanmış siparişi iptal) içlerinde adisyonu açıp kapatır: ara adımlar yazılmaz,
 *   işlemin sonunda tek eşitleme yapılır (`stokToplu`): iade defterde "İade +1" olarak görünür, "İptal +3, Satış −2" değil.
 * - **Hasarlı iade** stoğa dönmez: iade satırı (`iade` +n) ve aynı anda hasar satırı (`iade_hasarli` −n) yazılır; bakiye
 *   değişmez, ikisi de geçmişte görünür. Eşitleme hasar satırlarına bakmaz.
 * - **Stok dışı kalemler** düşmez: hizmet (karaoke saati, etkinlik ücreti; kalemin satış anında dondurulan `isService`'i,
 *   ürün sonradan hizmete ya da mala çevrilse de) ve ürünü olmayan kalem. Bakiye eksiye düşebilir: satış engellenmez
 *   ("stok yetersizse satma" eTIMS dalgasında, KP-16c).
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

/** Deponun ürün bakiyesine ekler (yoksa açar); hareketle aynı işlemde. Mağaza'nın (yeri boş) ayrı satırı yoktur */
function yerBakiyesineEkle(t: Tx | DB, productId: string, locationId: number, qty: number, now: number) {
  const L = schema.stockLocationBalances;
  t.insert(L)
    .values({ productId, locationId, qty, updatedAt: now })
    .onConflictDoUpdate({ target: [L.productId, L.locationId], set: { qty: sql`${L.qty} + ${qty}`, updatedAt: now } })
    .run();
}

function hareketYaz(t: Tx | DB, m: { productId: string; qty: number; type: StokHareketTuru; ref: string | null; userId: string | null }, now: number) {
  t.insert(schema.stockMoves).values({ ...m, at: now }).run();
  bakiyeyeEkle(t, m.productId, m.qty, now);
}

/** Panel belgesinin yazdığı hareket türleri (`transfer`: depo transferi, stok sözleşmesi seviye 3) */
export type BelgeHareketTuru = 'mal_kabul' | 'cikis' | 'sayim' | 'acilis' | 'transfer';

/**
 * Panelden gelen belgenin hareketi (KP-16b; server/services/stok-belgesi.ts): `ref` belgenin panel numarası, `effective_at`
 * etkin an (kasa saatine çevrilmiş, yazıldığı andan sonra değil), kişi boş. Bakiye aynı işlemde. `locationId`: hareketin
 * yeri (iç depo); yoksa ya da boşsa Mağaza. Toplam (`stock_balances`) her yerde değişir; depoda ayrıca deponun bakiyesi.
 * Depo transferinin ayrı yazıcısı yoktur: satır başına iki hareket (kaynakta eksi, hedefte artı) bu işlevle yazılır,
 * ürünün toplamı değişmez (bakiye satırı yoksa 0 ile açılır)
 */
export function belgeHareketiYaz(t: Tx, m: { productId: string; qty: number; type: BelgeHareketTuru; ref: string; effectiveAt: number; locationId?: number | null }, now: number) {
  const locationId = m.locationId ?? null;
  t.insert(schema.stockMoves)
    .values({ productId: m.productId, qty: m.qty, type: m.type, ref: m.ref, at: now, effectiveAt: Math.min(m.effectiveAt, now), userId: null, locationId })
    .run();
  bakiyeyeEkle(t, m.productId, m.qty, now);
  if (locationId != null) yerBakiyesineEkle(t, m.productId, locationId, m.qty, now);
}

// ─── İç depolar (stok sözleşmesi seviye 3; docs/03-ENTEGRASYON.md §4l) ───────

/** Panelin depo kaydı (belge listesindeki `depolar` öğesi, doğrulanmış) */
export interface DepoKaydi {
  id: number;
  ad: string;
  kod: string | null;
  aktif: boolean;
}

/**
 * Panelden gelen depo listesini yazar (belge çekiminin işleminde, belgelerden önce): kimliğe göre ekler ya da adı, kodu
 * ya da etkinliği değiştiyse günceller. Listede olmayan depo silinmez (geçmiş hareketler onu anar). Değişen satır sayısını
 * döner (çağıran işlemden sonra `stock` olayını yayar)
 */
export function depolariYaz(t: Tx, depolar: readonly DepoKaydi[], now: number): number {
  const L = schema.stockLocations;
  let n = 0;
  for (const d of depolar) {
    const eski = t.select({ name: L.name, code: L.code, active: L.active }).from(L).where(eq(L.id, d.id)).get();
    if (!eski) t.insert(L).values({ id: d.id, name: d.ad, code: d.kod, active: d.aktif, updatedAt: now }).run();
    else if (eski.name !== d.ad || eski.code !== d.kod || eski.active !== d.aktif) t.update(L).set({ name: d.ad, code: d.kod, active: d.aktif, updatedAt: now }).where(eq(L.id, d.id)).run();
    else continue;
    n++;
  }
  return n;
}

/** Kasanın bildiği depolar (Yönetim › Stok'un "Yer" seçimi): arşivdekiler dahil, ada göre; bakiyesi sıfırdan farklı ürün sayısıyla */
export function stokDepolari(t: Tx | DB): StokDepoDTO[] {
  const L = schema.stockLocations;
  const LB = schema.stockLocationBalances;
  return t
    .select({ id: L.id, name: L.name, code: L.code, active: L.active, urunSayisi: sql<number>`(select count(*) from ${LB} where ${LB.locationId} = ${L.id} and ${LB.qty} <> 0)` })
    .from(L)
    .orderBy(sql`lower(${L.name})`, L.id)
    .all()
    .map((r) => ({ id: r.id, name: r.name, code: r.code, active: r.active, urunSayisi: Number(r.urunSayisi) || 0 }));
}

/**
 * Siparişin stoktan düşmesi gereken adetleri (ürün başına): kapanmışsa iptal edilmemiş, hizmet olmayan kalemler; değilse
 * boş. Hizmet kalemin satış anındaki türüdür (`order_items.is_service`): ürün sonradan hizmete çevrilse de satılan mal
 * aynı kuralla geri alınır
 */
function istenen(t: Tx | DB, orderId: string): Map<string, number> {
  const o = t.select({ status: schema.orders.status }).from(schema.orders).where(eq(schema.orders.id, orderId)).get();
  const out = new Map<string, number>();
  if (o?.status !== 'kapali') return out;
  const rows = t
    .select({ productId: schema.orderItems.productId, qty: schema.orderItems.qty })
    .from(schema.orderItems)
    .where(and(eq(schema.orderItems.orderId, orderId), eq(schema.orderItems.voided, false), eq(schema.orderItems.isService, false), isNotNull(schema.orderItems.productId)))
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
 * Defterin başı: stoğun bu kasada açıldığı an, o an açık olan adisyonlar ve siparişlerin o anki en büyük kayıt sırası
 * (sync_state).
 *
 * **Kayıt sırası (`sira`)** `orders` tablosunun SQLite rowid'idir. Tablo rowid'lidir: `id` metin birincil anahtardır, rowid'in
 * eşi değildir, tablo WITHOUT ROWID değildir (tests/stok-defter-sira.test.ts denetler). AUTOINCREMENT yoktur: yeni satır o
 * anki en büyük rowid + 1'i alır (tablo boşsa 1); saate bakmaz, eklemeyle artar. Sipariş numarası (gün başına sıfırlanır) ve
 * ULID (kasanın saatini taşır) bu yüzden kullanılmaz. Var olan satırın rowid'i yalnız VACUUM komutuyla (INTEGER PRIMARY KEY'i
 * olmayan tabloda) ya da tablonun yeniden kurulmasıyla (göçün yeni tabloya kopyalayıp eskisini silmesi) değişir; depoda ikisi
 * de yok, test ikisini de denetler. Yedek (`sqlite.backup`, sayfa kopyası; demoda sql.js'in dosya hâli) ve buluttan geri
 * yükleme (veritabanı dosyasının bütünüyle değişmesi; server/sync/yedek.ts ve bekçi) rowid'leri ve bu kaydı birlikte taşır,
 * sıra bozulmaz. Satır silinince en üstteki boşalan sıralar yeniden verilir: deneme günlerinin silinmesi ve "Denemeyi bitir"
 * bu yüzden sırayı kalan siparişlerin en büyüğüne indirir (`stokDefterSirasiniDaralt`). better-sqlite3 ve sql.js aynı
 * SQLite'tır: rowid ikisinde de aynı kuralla verilir
 */
export const DEFTER_KEY = 'stok.defter';
export interface DefterBasi {
  basi: number;
  /** Baş anında açık adisyonlar: henüz satılmamışlardı, defterin içindedir */
  acik: string[];
  /** Baş anında siparişlerin en büyük kayıt sırası (rowid; tablo boşsa 0). Bu sürümden önce yazılan kayıtta yok */
  sira?: number;
}

function defterBasiOku(t: Tx | DB): DefterBasi | null {
  const v = t.select({ value: schema.syncState.value }).from(schema.syncState).where(eq(schema.syncState.key, DEFTER_KEY)).get()?.value as Partial<DefterBasi> | undefined;
  if (!v || typeof v.basi !== 'number') return null;
  const acik = Array.isArray(v.acik) ? v.acik.filter((x): x is string => typeof x === 'string') : [];
  return typeof v.sira === 'number' && Number.isFinite(v.sira) ? { basi: v.basi, acik, sira: v.sira } : { basi: v.basi, acik };
}

function defterYaz(t: Tx | DB, kayit: DefterBasi, now: number) {
  t.insert(schema.syncState)
    .values({ key: DEFTER_KEY, value: kayit, updatedAt: now })
    .onConflictDoUpdate({ target: schema.syncState.key, set: { value: kayit, updatedAt: now } })
    .run();
}

/** Siparişlerin en büyük kayıt sırası (rowid); tablo boşsa 0 */
function enBuyukSira(t: Tx | DB): number {
  return Number(t.select({ n: sql<number>`coalesce(max(rowid), 0)` }).from(schema.orders).get()?.n ?? 0);
}

/** Defteri şimdi başlatır: o an açık adisyonlar (`ekle` dahil, `cikar` hariç) içeride, kapalı olanlar dışarıda */
function defterBasla(t: Tx | DB, now: number, ayar: { ekle?: Iterable<string>; cikar?: Iterable<string> } = {}): DefterBasi {
  const acik = new Set(t.select({ id: schema.orders.id }).from(schema.orders).where(eq(schema.orders.status, 'acik')).all().map((r) => r.id));
  for (const id of ayar.ekle ?? []) acik.add(id);
  for (const id of ayar.cikar ?? []) acik.delete(id);
  const kayit: DefterBasi = { basi: now, acik: [...acik], sira: enBuyukSira(t) };
  defterYaz(t, kayit, now);
  return kayit;
}

/**
 * Sipariş silindi (deneme günlerinin silinmesi, "Denemeyi bitir"; server/services/deneme.ts; siparişler silindikten sonra,
 * aynı işlemde): en üstteki sıralar boşaldıysa yeni sipariş onları yeniden alır ve baştaki sıranın altına düşerdi (defter
 * yalnız sıraya baktığından saat doğruyken de defterin dışında sayılırdı). Baştaki sıra kalan siparişlerin en büyüğüne
 * indirilir: kalanların hepsi yine onun altındadır, hiçbirinin yeri değişmez (defterden önceki dışarıda kalır); bundan sonra
 * açılan her sipariş onu aşar.
 * Defter yoksa (kafe, stok kapalı) ya da kayıt sırasızsa (eski kayıt, bugünkü gibi saatle) hiçbir şey yazılmaz
 */
export function stokDefterSirasiniDaralt(t: Tx, now = Date.now()): void {
  const bas = defterBasiOku(t);
  if (bas?.sira == null) return;
  const kalan = enBuyukSira(t);
  if (kalan < bas.sira) defterYaz(t, { ...bas, sira: kalan }, now);
}

/**
 * Profil uygulandı (gün kapalıyken; server/sync/panel-profil.ts): stok açılınca defter o an başlar, kapatılınca baş silinir.
 * Kafede (stok hiç açılmamış) hiçbir şey okunmaz ve yazılmaz
 */
export function stokProfilDegisti(t: Tx, eskiAcik: boolean, yeniAcik: boolean, now = Date.now()): void {
  if (eskiAcik === yeniAcik) return;
  if (yeniAcik) defterBasla(t, now);
  else t.delete(schema.syncState).where(eq(schema.syncState.key, DEFTER_KEY)).run();
}

/**
 * Sipariş defterin dışında mı (hiç satış hareketi yoksa sorulur): baş anında açık değildi ve kayıt sırası baştaki sırayı
 * aşmıyor. Sıra kaydı olan defterde saate hiç bakılmaz: baştan sonra eklenen siparişin sırası baştakini aşar (kasanın saati
 * defter açıldıktan sonra geri alınıp açılışı baştan önce görünse de içeridedir); defterden önce kasanın saati ileriyken
 * açılmış sipariş de sırasıyla dışarıdadır (yeniden açılıp kapanınca ya da ödemesi düzeltilince malı ikinci kez düşmez).
 * Bunun şartı sırayı yeniden veren her silme yolunun sırayı daraltmasıdır (`stokDefterSirasiniDaralt`: deneme günlerinin
 * silinmesi ve "Denemeyi bitir"; siparişi silen başka yol yok). Sırasız eski kayıtta yalnız saat: açılışı baştan önceyse
 * dışarıda (bugünkü gibi)
 */
function defterDisi(t: Tx | DB, orderId: string, bas: DefterBasi): boolean {
  if (bas.acik.includes(orderId)) return false;
  const o = t.select({ openedAt: schema.orders.openedAt, sira: sql<number>`rowid` }).from(schema.orders).where(eq(schema.orders.id, orderId)).get();
  if (!o) return false;
  if (bas.sira != null) return Number(o.sira) <= bas.sira;
  return o.openedAt < bas.basi;
}

/**
 * Siparişin defterini durumuna getirir (saf eşitleme): her ürün için `−istenen − yazılan` farkı hareket olur. Defterin
 * dışındaki siparişte ve iptal ya da iade nedeninde eksi farkta hiçbir şey yazılmaz. Yazılan hareket sayısını döner
 */
function siparisiEsitle(t: Tx | DB, orderId: string, neden: StokNedeni, userId: string | null, now: number, bas: DefterBasi): number {
  const once = yazilan(t, orderId);
  if (!once.size && defterDisi(t, orderId, bas)) return 0;
  const hedef = istenen(t, orderId);
  let n = 0;
  for (const productId of new Set([...hedef.keys(), ...once.keys()])) {
    const fark = -(hedef.get(productId) ?? 0) - (once.get(productId) ?? 0);
    if (!fark || (fark < 0 && neden !== 'satis')) continue;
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
  const now = Date.now();
  // Baş yoksa (yükseltilen mağaza kasası) şimdi başlar: kapanan adisyon az önce açıktı, açılan ya da iptal olan kapalıydı
  const bas = defterBasiOku(t) ?? defterBasla(t, now, neden === 'satis' ? { ekle: [orderId] } : { cikar: [orderId] });
  if (siparisiEsitle(t, orderId, neden, kisi(userId), now, bas)) fx.emit({ topic: 'stock', kind: 'stok.hareket', orderId, byUserId: userId ?? undefined });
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
  // Birleşik işlemler kapanmış siparişte başlar: baş şimdi kurulursa onlar dışarıda
  const bas = defterBasiOku(t) ?? defterBasla(t, now, { cikar: siparisler });
  let n = 0;
  for (const id of siparisler) n += siparisiEsitle(t, id, neden, kisi(userId), now, bas);
  for (const h of hasarli?.() ?? []) n += hasarSatiri(t, fx, h, kisi(userId), now);
  if (n) fx.emit({ topic: 'stock', kind: 'stok.hareket', byUserId: userId ?? undefined });
  return sonuc;
}

/**
 * Hasarlı iadenin stoktan çıkışı (iade satırı eşitlemeyle yazıldı): yalnız siparişte o ürünün satış hareketi varsa (defter
 * dışındaki siparişte ve stok dışı kalemde hiçbir şey). Hizmet kalemin satış anındaki türüdür
 */
function hasarSatiri(t: Tx, fx: Effects, h: HasarliSatir, userId: string | null, now: number): number {
  const it = t
    .select({ orderId: schema.orderItems.orderId, productId: schema.orderItems.productId, name: schema.orderItems.name, isService: schema.orderItems.isService })
    .from(schema.orderItems)
    .where(eq(schema.orderItems.id, h.itemId))
    .get();
  if (!it?.productId || it.isService || h.qty <= 0) return 0;
  const satildi = t
    .select({ id: schema.stockMoves.id })
    .from(schema.stockMoves)
    .where(and(eq(schema.stockMoves.ref, it.orderId), eq(schema.stockMoves.productId, it.productId), eq(schema.stockMoves.type, 'satis')))
    .limit(1)
    .get();
  if (!satildi) return 0;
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
 * Önceki günün fişinden iade (KP-17a; server/services/iade.ts): satır stoğa döner (`iade` +adet) ya da hasarlıdır (aynı anda
 * `iade_hasarli` −adet; bakiye değişmez). `ref` iade belgesinin kimliği: asıl siparişin eşitlemesi bu hareketleri görmez.
 * Defter kuralı KP-16a'yla aynı: stok kapalıysa, kalem hizmetse ya da asıl siparişte o ürünün `satis` hareketi yoksa
 * (defterden önce satılmış) hiçbir şey yazılmaz. Yazılan hareket sayısını döner
 */
export function stokIadeHareketi(t: Tx, m: { returnId: string; orderId: string; productId: string | null; isService: boolean; qty: number; restock: boolean; userId: string | null }, now = Date.now()): number {
  if (!m.productId || m.isService || m.qty <= 0 || !stokAcik(t)) return 0;
  const satildi = t
    .select({ id: schema.stockMoves.id })
    .from(schema.stockMoves)
    .where(and(eq(schema.stockMoves.ref, m.orderId), eq(schema.stockMoves.productId, m.productId), eq(schema.stockMoves.type, 'satis')))
    .limit(1)
    .get();
  if (!satildi) return 0;
  const userId = kisi(m.userId);
  hareketYaz(t, { productId: m.productId, qty: m.qty, type: 'iade', ref: m.returnId, userId }, now);
  if (m.restock) return 1;
  hareketYaz(t, { productId: m.productId, qty: -m.qty, type: 'iade_hasarli', ref: m.returnId, userId }, now);
  return 2;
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

/** Verilen siparişlerin (ya da iade belgelerinin) stok hareketi var mı: `stokSiparisleriniSil`'in sileceği satırlar */
export function siparisHareketiVar(t: Tx | DB, orderIds: SQLWrapper | readonly string[]): boolean {
  const M = schema.stockMoves;
  return !!t.select({ id: M.id }).from(M).where(and(inArray(M.ref, orderIds), inArray(M.type, SIPARIS_TURLERI))).limit(1).get();
}

/**
 * Bu kasada deneme bitince korunacak stok var mı: mağaza stoğu açık ya da panelden stok belgesi uygulanmış (stok sonradan
 * kapatılmış olsa da). Kafede ve stoğu kapalı mağazada ikisi de yoktur
 */
export function korunacakStok(t: Tx | DB): boolean {
  return stokAcik(t) || !!t.select({ id: schema.stockDocsApplied.panelDocId }).from(schema.stockDocsApplied).limit(1).get();
}

/** Panelden sayım uygulanmış mı: sayımın farkı o ana dek yazılmış satışlara göre hesaplanmıştır, satış silinince kayar */
export function sayimUygulandi(t: Tx | DB): boolean {
  return !!t.select({ id: schema.stockDocsApplied.panelDocId }).from(schema.stockDocsApplied).where(eq(schema.stockDocsApplied.kind, 'sayim')).limit(1).get();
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

/**
 * Bütün stok tabloları ("Denemeyi bitir": deneme dönemi bütünüyle silinir), depo bakiyeleri dahil. Depo listesi
 * (`stock_locations`) kalır: panelin ana verisidir (ürünler gibi)
 */
export function stokTablolariniSil(t: Tx) {
  t.delete(schema.stockLocationBalances).run();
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

/** Listenin ve dökümün süzgeci: arama ve durum (shared/stok-listesi.ts); ikisi birlikte de çalışır */
export interface StokSuzgeci {
  ara?: string;
  durum?: StokDurumu;
  /** `az`'ın eşiği (verilmezse STOK_ESIK_VARSAYILAN), panelden kendi eşiği gelmeyen ürünler için; öbür durumlarda bakılmaz */
  esik?: number;
}

/** Listenin yeri: `magaza` (satış alanı: toplam − depolar) ya da iç deponun kimliği. Verilmezse bütün yerlerin toplamı */
export type StokYeri = 'magaza' | number;

/** Stoklu ürün: hizmet değil, satışta ya da bakiyesi var (`stokluMu` ile aynı kural) */
const stokluKosul = () => and(eq(schema.products.isService, false), or(eq(schema.products.hidden, false), isNotNull(schema.stockBalances.productId)));
const bakiyeAlanlari = () => {
  const P = schema.products;
  const B = schema.stockBalances;
  return { id: P.id, name: P.name, barcode: P.barcode, sku: P.sku, active: P.active, hidden: P.hidden, qty: B.qty, updatedAt: B.updatedAt };
};
const bakiyeDTO = (r: { id: string; name: string; barcode: string | null; sku: string | null; active: boolean; hidden: boolean; qty: number | null; updatedAt: number | null }): StokBakiyeDTO => ({
  productId: r.id,
  name: r.name,
  barcode: r.barcode,
  sku: r.sku,
  onSale: r.active && !r.hidden,
  qty: r.qty ?? 0,
  tracked: r.qty != null,
  updatedAt: r.updatedAt,
});

/** Ürünün az kalan eşiği: panelden gelen, yoksa sorgunun eşiği. 0 hiçbir adedi yakalamaz (az kalan 0'dan büyüktür) */
const urunEsigi = (esik: number): SQL => sql`coalesce(${schema.products.lowStockLimit}, ${esik})`;

/** Panelden az kalan eşiği gelmiş ürün var mı (ekranın sınırı o ürünlere bakmaz) */
export const panelEsigiVar = (t: Tx | DB): boolean => !!t.select({ id: schema.products.id }).from(schema.products).where(isNotNull(schema.products.lowStockLimit)).limit(1).get();
/** Az kalan listesinin eki: yalnız panelden eşik geldiyse; yoksa yanıt eşikten önceki gibi */
const panelEsigiEki = (t: Tx | DB, durum: StokDurumu | undefined): { panelEsigi?: true } => (durum === 'az' && panelEsigiVar(t) ? { panelEsigi: true } : {});

/** Durumun koşulu: biten izlenen ve 0, eksi 0'dan küçük, az 0'dan büyük ve ürünün eşiğinden küçük ya da eşit */
function durumKosulu(durum: StokDurumu, esik = STOK_ESIK_VARSAYILAN): SQL | undefined {
  const B = schema.stockBalances;
  if (durum === 'biten') return and(isNotNull(B.productId), eq(B.qty, 0));
  if (durum === 'eksi') return lt(B.qty, 0);
  return and(gt(B.qty, 0), lte(B.qty, urunEsigi(esik)));
}

/**
 * Listenin koşulu: stoklu ürün, arama (ad, kısa ad, barkod ve stok kodunda geçen) ve durum. Süzgeçsiz çağrıda yalnız
 * stoklu ürün koşulu (önceki sorgunun aynısı)
 */
function listeKosulu(temel: SQL | undefined, s: StokSuzgeci): SQL | undefined {
  const ekler = [aramaKosulu(s.ara), s.durum ? durumKosulu(s.durum, s.esik) : undefined].filter((k): k is SQL => k !== undefined);
  return ekler.length ? and(temel, ...ekler) : temel;
}

/** Arama: ad, kısa ad, barkod ve stok kodunda geçen; boş aramada koşul yok */
function aramaKosulu(ham: string | undefined): SQL | undefined {
  const P = schema.products;
  const ara = ham?.trim() ?? '';
  // SQLite'ın LIKE'ı ASCII harflerde büyük / küçük harf ayırmaz
  const desen = `%${kacis(ara)}%`;
  return ara
    ? or(
        sql`${P.name} like ${desen} escape '\\'`,
        sql`coalesce(${P.shortName}, '') like ${desen} escape '\\'`,
        sql`coalesce(${P.barcode}, '') like ${desen} escape '\\'`,
        sql`coalesce(${P.sku}, '') like ${desen} escape '\\'`,
      )
    : undefined;
}

/** Okuyucunun tam kodu: barkod ya da stok kodu (büyük harf duyarsız) */
const tamKodKosulu = (ara: string) => or(eq(schema.products.barcode, ara), sql`upper(coalesce(${schema.products.sku}, '')) = ${ara.toLocaleUpperCase('en')}`);

// ─── Yere göre liste (iç depolar; stok sözleşmesi seviye 3) ──────────────────

type YerSatiri = { id: string; name: string; barcode: string | null; sku: string | null; active: boolean; hidden: boolean; qty: number | null; updatedAt: number | null };

/** Seçilen yerin sorgusu: gösterilen adet (`qty`), temel ürün kümesi, okuma ve sayma */
interface YerSorgusu {
  qty: SQL;
  temel: SQL | undefined;
  /** `ada`: ada göre (lower, kimlik) sıralı sayfa; değilse adla tek satır (okuyucunun tam kodu) */
  oku: (kosul: SQL | undefined, ada: boolean, limit: number, offset?: number) => YerSatiri[];
  say: (kosul: SQL | undefined) => number;
}

function yerSorgusu(t: Tx | DB, depo: StokYeri): YerSorgusu {
  const P = schema.products;
  const B = schema.stockBalances;
  const L = schema.stockLocationBalances;
  const urun = { id: P.id, name: P.name, barcode: P.barcode, sku: P.sku, active: P.active, hidden: P.hidden };
  const sira = (ada: boolean) => (ada ? [sql`lower(${P.name})`, P.id] : [P.name]);
  if (depo === 'magaza') {
    // Mağaza = toplam − ürünün bütün depo bakiyeleri; ürün kümesi bugünkü (stoklu ürünler), bakiye satırı yoksa izlenmiyor
    const qty = sql<number | null>`(${B.qty} - coalesce((select sum(${L.qty}) from ${L} where ${L.productId} = ${P.id}), 0))`;
    return {
      qty,
      temel: stokluKosul(),
      oku: (kosul, ada, limit, offset = 0) =>
        t
          .select({ ...urun, qty, updatedAt: B.updatedAt })
          .from(P)
          .leftJoin(B, eq(B.productId, P.id))
          .where(kosul)
          .orderBy(...sira(ada))
          .limit(limit)
          .offset(offset)
          .all(),
      say: (kosul) => Number(t.select({ n: sql<number>`count(*)` }).from(P).leftJoin(B, eq(B.productId, P.id)).where(kosul).get()?.n ?? 0),
    };
  }
  // Depo: yalnız o depoda bakiye kaydı olan ürünler (hizmet hariç), adet deponun bakiyesi; bilinmeyen depo boş liste
  const katil = and(eq(L.productId, P.id), eq(L.locationId, depo));
  return {
    qty: sql`${L.qty}`,
    temel: eq(P.isService, false),
    oku: (kosul, ada, limit, offset = 0) =>
      t
        .select({ ...urun, qty: L.qty, updatedAt: L.updatedAt })
        .from(P)
        .innerJoin(L, katil)
        .where(kosul)
        .orderBy(...sira(ada))
        .limit(limit)
        .offset(offset)
        .all(),
    say: (kosul) => Number(t.select({ n: sql<number>`count(*)` }).from(P).innerJoin(L, katil).where(kosul).get()?.n ?? 0),
  };
}

/** Durumun koşulu gösterilen adet üzerinde (`durumKosulu`'nun yere göre eşi): biten 0, eksi 0'dan küçük, az 0 < adet ≤ eşik */
function yerDurumKosulu(qty: SQL, durum: StokDurumu, esik = STOK_ESIK_VARSAYILAN): SQL {
  if (durum === 'biten') return sql`${qty} = 0`;
  if (durum === 'eksi') return sql`${qty} < 0`;
  return sql`(${qty} > 0 and ${qty} <= ${urunEsigi(esik)})`;
}

function yerKosulu(y: YerSorgusu, s: StokSuzgeci): SQL | undefined {
  const ekler = [aramaKosulu(s.ara), s.durum ? yerDurumKosulu(y.qty, s.durum, s.esik) : undefined].filter((k): k is SQL => k !== undefined);
  return ekler.length ? and(y.temel, ...ekler) : y.temel;
}

/**
 * Okuyucunun tam kodu seçilen depoda yoksa stoklu ürünlerde (`stokListesi`'nin kümesi): ürün o depoda değil, adedi 0 ve
 * izlenmiyor (`tracked: false`)
 */
function yerDisindakiTam(t: Tx | DB, ara: string): YerSatiri | undefined {
  const P = schema.products;
  return t
    .select({ id: P.id, name: P.name, barcode: P.barcode, sku: P.sku, active: P.active, hidden: P.hidden, qty: sql<number | null>`null`, updatedAt: sql<number | null>`null` })
    .from(P)
    .leftJoin(schema.stockBalances, eq(schema.stockBalances.productId, P.id))
    .where(and(stokluKosul(), tamKodKosulu(ara)))
    .orderBy(P.name)
    .limit(1)
    .get();
}

/**
 * `stokListesi`'nin yere göre kolu: arama, durum ve sayfa seçilen yerin adedi üzerinde. Okuyucunun tam kodu yerden de
 * bağımsızdır (durumdan bağımsız olduğu gibi): okutulan ürün seçilen depoda olmasa da geçmişi açılır; önce seçilen yerdeki
 * satır (o yerin adediyle), yoksa ürün adet 0 ve izlenmiyor olarak gelir
 */
function yerListesi(t: Tx | DB, depo: StokYeri, opts: StokSuzgeci & { sayfa?: number }) {
  const y = yerSorgusu(t, depo);
  const ara = opts.ara?.trim() ?? '';
  const sayfa = Math.max(0, opts.sayfa ?? 0);
  const kosul = yerKosulu(y, opts);
  // Mağaza'nın kümesi zaten bütün stoklu ürünler: ikinci sorgu yalnız depoda
  const tamSatir = ara ? (y.oku(and(y.temel, tamKodKosulu(ara)), false, 1)[0] ?? (depo === 'magaza' ? undefined : yerDisindakiTam(t, ara))) : undefined;
  return {
    satirlar: y.oku(kosul, true, STOK_SAYFA, sayfa * STOK_SAYFA).map(bakiyeDTO),
    toplam: y.say(kosul),
    tam: tamSatir ? bakiyeDTO(tamSatir) : null,
    sayfa,
    sayfaBoyu: STOK_SAYFA,
    ...panelEsigiEki(t, opts.durum),
  };
}

/**
 * Bakiye listesi: satışta olan ya da hareketi olan ürünler (hizmet hariç), ada göre. Arama: tam barkod ya da stok kodu
 * eşleşmesi önce (okuyucu barkodu yazıp Enter'a basar), sonra ad, kısa ad, barkod ve stok kodunda geçen. Hiç hareketi
 * olmayan ürünün bakiyesi 0'dır (`hareketli: false`). Durum (`biten`, `eksi`, `az`; shared/stok-listesi.ts) listeyi ve
 * toplamı süzer, aramayla birlikte de; sıra aynı. Okuyucunun tam kodu (`tam`) durumdan bağımsızdır: okutulan ürün
 * süzgeçte olmasa da geçmişi açılır
 */
export function stokListesi(t: Tx | DB, opts: StokSuzgeci & { sayfa?: number; depo?: StokYeri }): { satirlar: StokBakiyeDTO[]; toplam: number; tam: StokBakiyeDTO | null; sayfa: number; sayfaBoyu: number; panelEsigi?: true } {
  // Yer seçilince ayrı sorgu; seçilmeyince (bütün yerlerin toplamı) aşağıdaki sorgu bugünküyle aynı (tests/stok-suzgec.test.ts)
  if (opts.depo !== undefined) return yerListesi(t, opts.depo, opts);
  const P = schema.products;
  const B = schema.stockBalances;
  const ara = opts.ara?.trim() ?? '';
  const sayfa = Math.max(0, opts.sayfa ?? 0);
  const temel = stokluKosul();
  const kosul = listeKosulu(temel, opts);
  // Okuyucunun yazdığı tam kod: tek ürün (barkod ya da stok kodu; büyük harf duyarsız)
  let tam: StokBakiyeDTO | null = null;
  if (ara) {
    const r = t
      .select(bakiyeAlanlari())
      .from(P)
      .leftJoin(B, eq(B.productId, P.id))
      .where(and(temel, or(eq(P.barcode, ara), sql`upper(coalesce(${P.sku}, '')) = ${ara.toLocaleUpperCase('en')}`)))
      .orderBy(P.name)
      .limit(1)
      .get();
    if (r) tam = bakiyeDTO(r);
  }
  const toplam = t.select({ n: sql<number>`count(*)` }).from(P).leftJoin(B, eq(B.productId, P.id)).where(kosul).get()?.n ?? 0;
  const satirlar = t
    .select(bakiyeAlanlari())
    .from(P)
    .leftJoin(B, eq(B.productId, P.id))
    .where(kosul)
    .orderBy(sql`lower(${P.name})`, P.id)
    .limit(STOK_SAYFA)
    .offset(sayfa * STOK_SAYFA)
    .all()
    .map(bakiyeDTO);
  return { satirlar, toplam: Number(toplam), tam, sayfa, sayfaBoyu: STOK_SAYFA, ...panelEsigiEki(t, opts.durum) };
}

/**
 * Stok dökümü (CSV, GET /api/stock/export.csv): listenin süzgeci, yeri ve sırasıyla bütün satırlar, sayfasız; en çok `enCok`
 * satır okunur (uç bir fazlasını ister: sınır aşıldıysa dosya kesilmez, açık hata döner)
 */
export function stokDokumu(t: Tx | DB, s: StokSuzgeci, enCok: number, depo?: StokYeri): StokBakiyeDTO[] {
  if (depo !== undefined) {
    const y = yerSorgusu(t, depo);
    return y.oku(yerKosulu(y, s), true, enCok).map(bakiyeDTO);
  }
  const P = schema.products;
  const B = schema.stockBalances;
  return t
    .select(bakiyeAlanlari())
    .from(P)
    .leftJoin(B, eq(B.productId, P.id))
    .where(listeKosulu(stokluKosul(), s))
    .orderBy(sql`lower(${P.name})`, P.id)
    .limit(enCok)
    .all()
    .map(bakiyeDTO);
}

/**
 * Ürünün hareket geçmişi: en yeni üstte, sayfalı (`once`: önceki sayfanın son hareketinin kimliği). Satış türlerinde
 * siparişin numarası ve kişinin adı da gelir. Yeri iç depo olan harekette `depo` (Mağaza'dakinde anahtar yok); ürünün en az
 * bir depo bakiyesi kaydı varsa yerlere dağılımı (`dagilim`; yoksa anahtar yok: deposuz mağazada yanıt bugünkü)
 */
export function stokHareketleri(
  t: Tx | DB,
  productId: string,
  opts: { once?: number | null },
): { urun: StokBakiyeDTO | null; hareketler: StokHareketDTO[]; devami: number | null; dagilim?: StokHareketleriDTO['dagilim'] } {
  const P = schema.products;
  const p = t
    .select({ id: P.id, name: P.name, barcode: P.barcode, sku: P.sku, active: P.active, hidden: P.hidden, qty: schema.stockBalances.qty, updatedAt: schema.stockBalances.updatedAt })
    .from(P)
    .leftJoin(schema.stockBalances, eq(schema.stockBalances.productId, P.id))
    .where(eq(P.id, productId))
    .get();
  if (!p) return { urun: null, hareketler: [], devami: null };
  const M = schema.stockMoves;
  const D = schema.stockLocations;
  const rows = t
    .select({
      id: M.id,
      qty: M.qty,
      type: M.type,
      ref: M.ref,
      at: M.at,
      effectiveAt: M.effectiveAt,
      userName: schema.users.name,
      orderNo: schema.orders.no,
      returnNo: schema.returns.no,
      locationId: M.locationId,
      depoAdi: D.name,
    })
    .from(M)
    .leftJoin(schema.users, eq(schema.users.id, M.userId))
    .leftJoin(schema.orders, eq(schema.orders.id, M.ref))
    // Günler arası iadenin hareketi (KP-17a): ref iade belgesi, geçmişte "R-000001"
    .leftJoin(schema.returns, eq(schema.returns.id, M.ref))
    .leftJoin(D, eq(D.id, M.locationId))
    .where(opts.once ? and(eq(M.productId, productId), lt(M.id, opts.once)) : eq(M.productId, productId))
    .orderBy(desc(M.id))
    .limit(HAREKET_SAYFA + 1)
    .all();
  const devami = rows.length > HAREKET_SAYFA ? rows[HAREKET_SAYFA - 1]!.id : null;
  const hareketler = rows.slice(0, HAREKET_SAYFA).map((r) => {
    const h: StokHareketDTO = { id: r.id, qty: r.qty, type: r.type, at: r.at, effectiveAt: r.effectiveAt, orderNo: r.orderNo ?? null, ref: r.orderNo != null ? null : r.returnNo != null ? iadeNo(r.returnNo) : r.ref, userName: r.userName ?? null };
    // Depo kaydı silinmez; yine de bulunamazsa ad yerine kimlik yazılır (ekranda boş yer adı görünmesin)
    if (r.locationId != null) h.depo = { id: r.locationId, name: r.depoAdi ?? `#${r.locationId}` };
    return h;
  });
  const sonuc: { urun: StokBakiyeDTO; hareketler: StokHareketDTO[]; devami: number | null; dagilim?: StokHareketleriDTO['dagilim'] } = {
    urun: { productId: p.id, name: p.name, barcode: p.barcode, sku: p.sku, onSale: p.active && !p.hidden, qty: p.qty ?? 0, tracked: p.qty != null, updatedAt: p.updatedAt },
    hareketler,
    devami,
  };
  const LB = schema.stockLocationBalances;
  const depolar = t
    .select({ id: LB.locationId, name: D.name, qty: LB.qty })
    .from(LB)
    .leftJoin(D, eq(D.id, LB.locationId))
    .where(eq(LB.productId, productId))
    .orderBy(sql`lower(coalesce(${D.name}, ''))`, LB.locationId)
    .all()
    .map((r) => ({ id: r.id, name: r.name ?? `#${r.id}`, qty: r.qty }));
  if (depolar.length) sonuc.dagilim = { magaza: (p.qty ?? 0) - depolar.reduce((a, d) => a + d.qty, 0), depolar };
  return sonuc;
}

/**
 * Stoklu ürün: hizmet değil ve satışta ya da bakiyesi var. Yönetim › Stok'un listesi, panele giden özet (KS20,
 * server/services/stok-belgesi.ts `urunHaritasi`) ve satış ekranının "Ürün bul"undaki adet (KS35) aynı kuralla
 */
export const stokluMu = (u: { isService: boolean; hidden: boolean }, bakiyeli: boolean): boolean => !u.isService && (!u.hidden || bakiyeli);

// ─── "Ürün bul"da stok adedi (KS35; sahibin kararı S-03) ────────────────────

/** Ayarın kaydı (`sync_state`): `{ goster }`; yoksa açık */
const URUN_BUL_ADET_KEY = 'stok.urunBulAdet';

export interface UrunBulAdetAyari {
  /** Satış ekranının "Ürün bul" sonuçlarında stok adedi görünür (varsayılan açık) */
  goster: boolean;
}

export function urunBulAdetAyari(t: Tx | DB): UrunBulAdetAyari {
  const v = t.select({ value: schema.syncState.value }).from(schema.syncState).where(eq(schema.syncState.key, URUN_BUL_ADET_KEY)).get()?.value as { goster?: unknown } | undefined;
  return { goster: v?.goster !== false };
}

/** Ayarı yazar (`ayar.yonet`); değişince denetim kaydı ve `settings` olayı, aynı değerde hiçbir şey yazmaz */
export function urunBulAdetAyariYaz(t: Tx, actor: Actor, fx: Effects, goster: boolean): UrunBulAdetAyari {
  needDirect(actor, 'ayar.yonet');
  if (urunBulAdetAyari(t).goster === goster) return { goster };
  const now = Date.now();
  const value = { goster };
  t.insert(schema.syncState).values({ key: URUN_BUL_ADET_KEY, value, updatedAt: now }).onConflictDoUpdate({ target: schema.syncState.key, set: { value, updatedAt: now } }).run();
  fx.audit(t, {
    userId: actor.user.id,
    action: 'stok.urunBulAdet',
    entity: 'settings',
    message: `${actor.user.name} satış ekranının "Ürün bul"unda stok adedini ${goster ? 'açtı' : 'kapattı'}`,
    data: { once: !goster, sonra: goster },
  });
  fx.emit({ topic: 'settings', kind: 'stok.urunBulAdet', byUserId: actor.user.id });
  return { goster };
}

/**
 * Satış ekranının "Ürün bul" sonuçlarının stok adedi (KS35): ürün kimliği → stok defterinin bugünkü bakiyesi (Yönetim ›
 * Stok'un ve panele giden özetin kaynağı, `stock_balances`; hareketi olmayan stoklu ürün 0). Yalnız stoklu ürünler
 * (`stokluMu`; hizmet ürünü hiç yazılmaz). null (yanıta alan girmez): stok defteri kapalı (kafe, ya da mağazada `stok`
 * özelliği kapalı), ayar kapalı, panelde açık sayım var (`sayimAcik`; kör sayım: sayan beklenen adedi görmemeli) ya da
 * sonuçlarda stoklu ürün yok
 */
export function urunBulAdetleri(t: Tx | DB, urunler: readonly { id: string; isService: boolean; hidden: boolean }[], sayimAcik: boolean): Record<string, number> | null {
  if (sayimAcik || !urunler.length || !stokAcik(t) || !urunBulAdetAyari(t).goster) return null;
  const B = schema.stockBalances;
  const bakiye = new Map(
    t
      .select({ id: B.productId, qty: B.qty })
      .from(B)
      .where(inArray(B.productId, urunler.map((u) => u.id)))
      .all()
      .map((r) => [r.id, r.qty]),
  );
  const out: Record<string, number> = {};
  let var_ = false;
  for (const u of urunler) {
    if (!stokluMu(u, bakiye.has(u.id))) continue;
    out[u.id] = bakiye.get(u.id) ?? 0;
    var_ = true;
  }
  return var_ ? out : null;
}
