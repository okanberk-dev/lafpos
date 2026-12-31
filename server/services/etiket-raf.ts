import { and, eq, gt, inArray, isNull, notInArray } from 'drizzle-orm';
import type { EtiketTuru } from '@shared/etiket';
import { alttakiDuruyor, alttakiKalir, etiketDogru, rafaAsilan, type RafKalani, type RafKaydi, type RafUrunu } from '@shared/etiket-raf';
import { listeFiyatiIndirimli } from '@shared/urun-alanlari';
import { db, schema, tx, type Tx } from '../db/client';
import { TOHUM_KEY, type TohumKaydi } from '../db/seed';
import type { AuthUser } from '../lib/auth';
import { Effects } from '../lib/effects';
import { bus } from '../lib/events';
import { conflict, ileti } from '../lib/http';
import { kasadaEkAcik } from '../lib/profil-kapisi';
import { hataKaydet } from '../lib/hata-kaydi';
import { getSyncState, setSyncState } from '../lib/settings';

/**
 * Raftaki etiketlerin kaydı (`label_prints`; yalnız etiket basımı açık mağaza): ürünün yazıcıya gönderilen son ürün ve
 * indirim etiketi. Satırı baskı işi yazar (server/services/etiket-is.ts), listeleri server/services/etiket.ts kurar, kurallar
 * shared/etiket-raf.ts'te
 */

const L = schema.labelPrints;
const P = schema.products;

/**
 * Sayısı stoktan gelen satırlar (`<ürün>:<tür>`): `copies` stok yetkisi olmayana gösterilmez (server/services/etiket.ts).
 * Satırla aynı işlemde yazılır; önceki sürüm bu kaydı okumaz
 */
export const RAF_STOKTAN_KEY = 'etiket.raf.stoktan';
const satirAnahtari = (productId: string, tur: EtiketTuru) => `${productId}:${tur}`;
const stoktanOku = () => new Set(getSyncState<string[]>(RAF_STOKTAN_KEY) ?? []);
/** Raf listelerinin satırlarına bakar; liste başına bir okuma */
export const stoktanlar = () => {
  const s = stoktanOku();
  return (productId: string, tur: EtiketTuru): boolean => s.has(satirAnahtari(productId, tur));
};
export const sayisiStoktan = (productId: string, tur: EtiketTuru): boolean => stoktanlar()(productId, tur);
function stoktanYaz(productId: string, turler: Partial<Record<EtiketTuru, boolean>>): void {
  const s = stoktanOku();
  let degisti = false;
  for (const [tur, var_] of Object.entries(turler) as [EtiketTuru, boolean][]) {
    const k = satirAnahtari(productId, tur);
    if (s.has(k) === var_) continue;
    degisti = true;
    if (var_) s.add(k);
    else s.delete(k);
  }
  if (degisti) setSyncState(RAF_STOKTAN_KEY, [...s]);
}

/**
 * Yarıda kalan işin yenilemediği etiketler, ürün başına bir kayıt: ürünün satırı yeni etikettir, bunlar eski tutarlarıyla rafta
 * durur ve ürün listede kalır. Satırla aynı işlemde yazılır. Önceki sürüm bu kaydı okumaz, satırları yazar: `iz` tutmayan kayıt
 * eskimiştir, sayılmaz
 */
export const RAF_KALAN_KEY = 'etiket.raf.kalan';
interface KalanKaydi {
  kalan: RafKalani | null;
  /** Kaydın yazıldığı andaki satırlar */
  iz: string;
  /** Süren iş ve satırı; `basta`: ondan önceki raf, giden etiketler hep ona göre sayılır. Yoksa fiyat, satır giderken değişti */
  is?: string;
  basta?: RafKayitlari;
}
const kalanKayitlari = () => getSyncState<Record<string, KalanKaydi>>(RAF_KALAN_KEY) ?? {};
/** Kaydı olan ürünler; eskimiş kayıtlar da burada */
export const kalanliUrunler = (): string[] => Object.keys(kalanKayitlari());
function kalanYaz(productId: string, k: KalanKaydi | null): void {
  const { [productId]: onceki, ...oburleri } = kalanKayitlari();
  if (k || onceki) setSyncState(RAF_KALAN_KEY, k ? { ...oburleri, [productId]: k } : oburleri);
}
const izi = (k: Pick<RafUrunu, EtiketTuru>) => [k.urun, k.indirim].map((s) => (s ? `${s.fiyat}.${s.eski ?? ''}.${s.kopya}.${s.at}` : '')).join('|');

/** Temelin yazıldığı an ve satır sayısı; varsa bir daha yazılmaz */
export const ETIKET_TEMEL_KEY = 'etiket.temel';

/**
 * Temel: satıştaki, fiyatı olan her ürünün rafındaki etiketi bugünkü fiyatıyla başlar (`copies` 0), yoksa bu sürümden önce
 * asılmış etiketlerin fiyatı hiç değişmemiş görünürdü. Bir kez, tek işlemde; sonradan gelen ürünün satırı ilk etiketiyle açılır.
 * Kasa açılırken eşitlemeden önce, etiket basımı sonradan açılınca o anda çağrılır. O sırada ürün yoksa (yeni kurulan mağaza;
 * kafenin örnek menüsü sayılmaz) ilk ürünler gelene dek bekler. Hata fırlatmaz: kasa temelsiz de açılır ve satar, sonraki
 * açılışta (ya da ürünler değişince) yeniden denenir. Yazılan satır sayısı
 */
export function etiketTemeli(now = Date.now()): number {
  try {
    return temeliYaz(now);
  } catch (err) {
    const e = err instanceof Error ? err : null;
    console.error('[etiket] raf temeli yazılamadı:', e ? e.message : err);
    hataKaydet({ kaynak: 'sunucu', ileti: e ? `${e.name}: ${e.message}` : String(err), yer: 'raftaki etiketlerin temeli', yigin: e?.stack });
    return 0;
  }
}

function temeliYaz(now: number): number {
  if (!kasadaEkAcik('magazaEtiket') || getSyncState(ETIKET_TEMEL_KEY)) return 0;
  return tx((t) => {
    const tohum = getSyncState<TohumKaydi>(TOHUM_KEY)?.urunler ?? [];
    const urunler = t
      .select({ id: P.id, price: P.price })
      .from(P)
      .where(and(isNull(P.extRemovedAt), eq(P.hidden, false), eq(P.isService, false), gt(P.price, 0), tohum.length ? notInArray(P.id, tohum) : undefined))
      .all();
    if (!urunler.length) return 0;
    let n = 0;
    for (const p of urunler) n += t.insert(L).values({ productId: p.id, tur: 'urun', price: p.price, copies: 0, at: now }).onConflictDoNothing().run().changes;
    setSyncState(ETIKET_TEMEL_KEY, { at: now, urun: urunler.length });
    return n;
  });
}

// Ürünü sonradan gelen mağaza: ilk ürünlerle birlikte. Kafede ve temeli yazılmış kasada hiçbir şey
bus.on('event', (e: { topic: string }) => {
  if (e.topic === 'menu') etiketTemeli();
});

type Satir = typeof L.$inferSelect;
export type RafKayitlari = Pick<RafUrunu, EtiketTuru | 'kalan'>;
export const rafUrunu = (p: Pick<typeof P.$inferSelect, 'price' | 'listPrice'>, k: RafKayitlari | undefined, simdi = Date.now()): RafUrunu => ({ fiyat: p.price, liste: p.listPrice, urun: k?.urun ?? null, indirim: k?.indirim ?? null, kalan: k?.kalan ?? null, simdi });

/** Satırları, stoktan gelen sayıları ve yarıda kalanlarıyla okur; çok ürün için bir kez kurulur */
export function rafOkuyucu(): (productId: string, urun: Satir | null | undefined, indirim: Satir | null | undefined) => RafKayitlari {
  const [stoktan, kalan] = [stoktanlar(), kalanKayitlari()];
  const kaydi = (s: Satir | null | undefined): RafKaydi | null => (s ? { fiyat: s.price, eski: s.oldPrice, kaynak: s.oldSource, kopya: s.copies, at: s.at, ...(stoktan(s.productId, s.tur) ? { stoktan: true as const } : {}) } : null);
  return (productId, urun, indirim) => {
    const k = { urun: kaydi(urun), indirim: kaydi(indirim) };
    const kayit = kalan[productId];
    return { ...k, kalan: kayit?.iz === izi(k) ? kayit.kalan : null };
  };
}

/** Ürünlerin satırları; hiç satırı olmayan ürün yok */
export function rafKayitlari(ids: readonly string[]): Map<string, RafKayitlari> {
  const satirlar = new Map<string, Partial<Record<EtiketTuru, Satir>>>();
  // SQLite'ın değişken sınırı
  for (let i = 0; i < ids.length; i += 500)
    for (const s of db.select().from(L).where(inArray(L.productId, ids.slice(i, i + 500))).all()) satirlar.set(s.productId, { ...satirlar.get(s.productId), [s.tur]: s });
  const oku = rafOkuyucu();
  return new Map([...satirlar].map(([id, s]) => [id, oku(id, s.urun, s.indirim)]));
}

/** Ürünün satırlarının bir andaki hali: yazıcıdan çıkmadığı anlaşılan etiketin satırı buna döner (`rafaDondur`) */
export type RafAni = (Omit<Satir, 'productId'> & { stoktan?: true; kalan?: KalanKaydi })[];
export function rafAni(productId: string): RafAni {
  const kalan = kalanKayitlari()[productId];
  return db.select().from(L).where(eq(L.productId, productId)).all().map(({ productId: _id, ...s }) => ({ ...s, ...(sayisiStoktan(productId, s.tur) ? { stoktan: true as const } : {}), ...(kalan ? { kalan } : {}) }));
}

export interface GidenEtiket {
  productId: string;
  fiyat: number;
  eski: number | null;
  kaynak: RafKaydi['kaynak'];
  /** Bu işte üründen giden sayı */
  kopya: number;
  /** Onlardan şimdi gidenler */
  adet: number;
  /** İşin satırından daha gitmeyen sayı; 0: satırın bütün etiketleri gitti */
  kalan: number;
  /** İş ve satırı: aynı satırın öbekleri, satır başlarken rafta olana göre birlikte sayılır */
  is?: string;
  /** Ürünün liste fiyatı, etiketler yazıcıya giderken */
  liste?: number | null;
  userId: string;
  /** Sayı stoktan geldi */
  stoktan?: true;
}

/**
 * Etiket yazıcıya gitti: ürünün o türden satırı artık odur. Aynı etiket yeniden basıldıysa sayı azalmaz (yırtılanın yerine
 * basılan bir etiket, raftaki öbürlerini unutturmaz) ve ilk basıldığı an değişmez. İndirimi panelde sürmeyen ürünün ürün
 * etiketleri bütünüyle gidince indirim etiketinin satırı kapanır; yarıda kaldıysa ürün "İndirimi bitenler"de durur. Eskiyen
 * etiketlerin yenisi yarıda kaldıysa kalanı ayrıca saklanır (`rafaAsilan`): bütün etiketler gidince silinir
 */
export function rafaYaz(t: Tx, g: GidenEtiket, now = Date.now()): void {
  const tur: EtiketTuru = g.eski === null ? 'urun' : 'indirim';
  const p = t.select({ price: P.price, listPrice: P.listPrice }).from(P).where(eq(P.id, g.productId)).get();
  // Etiket yazıcıya giderken ürün silindi
  if (!p) return;
  const satirlar = t.select().from(L).where(eq(L.productId, g.productId)).all();
  const satir = (x: EtiketTuru) => satirlar.find((s) => s.tur === x);
  const raf = rafOkuyucu()(g.productId, satir('urun'), satir('indirim'));
  const onceki = raf[tur];
  // Temel satırının anı sayılmaz: etiket rafa şimdi asılıyor
  const at = onceki && onceki.fiyat === g.fiyat && onceki.eski === g.eski && onceki.kopya > 0 ? onceki.at : now;
  /** İndirim olmayan liste fiyatı (fiyata eşit ya da ondan düşük) etiketi değiştirmez */
  const indirimListesi = (listPrice: number | null) => (listeFiyatiIndirimli({ price: p.price, listPrice }) ? listPrice : null);
  const u = rafUrunu(p, raf, now);
  const kayit = kalanKayitlari()[g.productId];
  const suren = g.is !== undefined && kayit?.is === g.is && kayit.iz === izi(raf);
  const degisti = !etiketDogru(u, { ...g, tur }) || (g.liste !== undefined && indirimListesi(g.liste) !== indirimListesi(p.listPrice)) || (suren && !kayit.basta);
  const basta = suren && !degisti ? kayit.basta : undefined;
  const { kopya: copies, stoktan, kalan, indirimKapanir } = rafaAsilan(basta ? { ...u, ...basta } : u, { ...g, tur, degisti, giden: basta ? g.kopya : g.adet });
  const yeni = { price: g.fiyat, oldPrice: g.eski, oldSource: g.kaynak, copies, userId: g.userId, at };
  t.insert(L).values({ productId: g.productId, tur, ...yeni }).onConflictDoUpdate({ target: [L.productId, L.tur], set: yeni }).run();
  stoktanYaz(g.productId, { [tur]: stoktan });
  const iz = izi({ ...raf, ...(indirimKapanir ? { indirim: null } : {}), [tur]: { fiyat: g.fiyat, eski: g.eski, kaynak: g.kaynak, kopya: copies, at } });
  const surer = g.kalan > 0 && g.is !== undefined;
  kalanYaz(g.productId, kalan || surer ? { kalan, iz, ...(surer ? { is: g.is, ...(degisti ? {} : { basta: basta ?? raf }) } : {}) } : null);
  if (indirimKapanir) t.delete(L).where(and(eq(L.productId, g.productId), eq(L.tur, 'indirim'))).run();
}

/**
 * Etiketler çıkmadı (yazıcının belleğinden silindi ya da kişi "çıkmadı" dedi) ya da çıktığı bilinmiyor (yazıcı kapandı):
 * ürünün satırları o etiketlerden önceki hallerine döner. `anlar` gönderim sırasıyla; aynı ürünün ilki geçer
 */
export function rafaDondur(t: Tx, anlar: readonly { productId: string; raf?: RafAni }[]): void {
  const ilk = new Map<string, RafAni>();
  for (const { productId, raf } of anlar) if (raf && !ilk.has(productId)) ilk.set(productId, raf);
  for (const [productId, raf] of ilk) {
    if (!t.select({ id: P.id }).from(P).where(eq(P.id, productId)).get()) continue;
    t.delete(L).where(eq(L.productId, productId)).run();
    if (raf.length) t.insert(L).values(raf.map(({ stoktan: _stoktan, kalan: _kalan, ...s }) => ({ ...s, productId }))).run();
    stoktanYaz(productId, { urun: raf.some((s) => s.tur === 'urun' && s.stoktan), indirim: raf.some((s) => s.tur === 'indirim' && s.stoktan) });
    kalanYaz(productId, raf[0]?.kalan ?? null);
  }
}

/** Denetim satırında adı yazan ürün */
const ADI_YAZAN = 10;

/**
 * "Alttaki etiket duruyor": indirimi biten ürünün indirim etiketi raftan alındı, altındaki ürün etiketi bugünkü fiyatla
 * duruyor. Yalnız satır kapanır, etiket basılmaz. Bu arada fiyatı değişen ürün kapanmaz; hiçbiri kapanmıyorsa 409
 */
export function rafKapat(user: AuthUser, ids: readonly string[]): { kapanan: string[] } {
  const fx = new Effects();
  const kapanan = tx((t) => {
    const kayitlar = rafKayitlari(ids);
    const biten = db
      .select({ id: P.id, ad: P.name, price: P.price, listPrice: P.listPrice })
      .from(P)
      .where(inArray(P.id, [...kayitlar.keys()]))
      .all()
      .filter((p) => alttakiDuruyor(rafUrunu(p, kayitlar.get(p.id))));
    if (!biten.length) throw conflict(ileti('hata.raf_kapanmaz'), 'raf_kapanmaz');
    const kimlikler = biten.map((p) => p.id);
    for (const p of biten) {
      const { kopya, stoktan } = alttakiKalir(rafUrunu(p, kayitlar.get(p.id)));
      t.update(L).set({ copies: kopya }).where(and(eq(L.productId, p.id), eq(L.tur, 'urun'))).run();
      stoktanYaz(p.id, { urun: !!stoktan });
    }
    t.delete(L).where(and(inArray(L.productId, kimlikler), eq(L.tur, 'indirim'))).run();
    for (const id of kimlikler) kalanYaz(id, null);
    fx.audit(t, {
      userId: user.id,
      action: 'etiket.raf',
      entity: 'etiket',
      message: `İndirimi biten ${biten.length} üründe alttaki etiket duruyor, yeniden basılmadı: ${biten.slice(0, ADI_YAZAN).map((p) => p.ad).join(', ')}${biten.length > ADI_YAZAN ? ' …' : ''}`,
      data: { urunler: kimlikler },
    });
    fx.emit({ topic: 'etiket', kind: 'raf', byUserId: user.id });
    return kimlikler;
  });
  fx.flush();
  return { kapanan };
}
