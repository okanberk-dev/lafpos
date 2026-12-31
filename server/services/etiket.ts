import { and, asc, eq, gt, inArray, isNotNull, isNull, ne, or } from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';
import { cevir } from '@shared/dil';
import { type Etiket, etiketBirimi, etiketTasarrufu, KOPYA_EN_COK } from '@shared/etiket';
import { DENEME_KODU } from '@shared/etiket-cizim';
import type { EskiFiyat, EtiketListesiDTO, EtiketOnizlemeDTO, EtiketOrnegiDTO, EtiketUrunuDTO, RafListesiAdi, RafListesiDTO, RafSayilariDTO, RafUrunuDTO } from '@shared/etiket-ekrani';
import { alttakiDuruyor, eskiFiyatBul, type KalanGrubu, rafListesi, type RafUrunu, satirListesi, yenilenecekler } from '@shared/etiket-raf';
import { type Kurus, paraAyari, paraBicimi } from '@shared/money';
import { fisDili } from '@shared/profil';
import { listeFiyatiIndirimli, niteliklerOku, niteliklerOzeti } from '@shared/urun-alanlari';
import { menudenKaldirildi, satistaGorunur } from '@shared/urun-kaynagi';
import { db, schema } from '../db/client';
import { kasaProfili } from '../lib/profil';
import { getSettings } from '../lib/settings';
import { kalanlar, rafKaydi, rafKayitlari, type RafKayitlari, rafUrunu, stoktanlar } from './etiket-raf';

/**
 * Etiket basılacak ürünler ve etiketin içeriği. Etiketteki fiyat her zaman kasanın o anda aldığı fiyattır
 * (`products.price`); eski fiyat ürünün liste fiyatından, panel göndermiyorsa son etiketinden gelir (`urunEskisi`), yalnız
 * satış fiyatından büyükse. İstemcinin gönderdiği tutar hiçbir zaman basılmaz, yalnız karşılaştırılır
 * (server/services/etiket-is.ts)
 */

type Urun = typeof schema.products.$inferSelect;

/** Bir sayfadaki ürün; ekran listenin tamamını sayfa sayfa alır */
export const SAYFA_BOYU = 500;

/** Artık satışta olmayan ürün (menüden kaldırılmış) null: etiketi kasadan basılmaz */
export function etiketUrunleri(ids: readonly string[]): Map<string, Urun | null> {
  const out = new Map<string, Urun | null>(ids.map((id) => [id, null]));
  // SQLite'ın değişken sınırı
  for (let i = 0; i < ids.length; i += 500)
    for (const p of db.select().from(schema.products).where(inArray(schema.products.id, ids.slice(i, i + 500))).all()) if (!menudenKaldirildi(p)) out.set(p.id, p);
  return out;
}

/** Basılmayan ürünün adı (menüden kaldırılmış olsa da); kaydı yoksa null */
export const urunAdi = (id: string): string | null => db.select({ ad: schema.products.name }).from(schema.products).where(eq(schema.products.id, id)).get()?.ad ?? null;

/** Panelin (ya da Yönetim › Ürünler'in) liste fiyatı, satış fiyatından büyükse */
export const eskiFiyat = (p: Pick<Urun, 'price' | 'listPrice'>): number | null => (listeFiyatiIndirimli(p) ? p.listPrice : null);
/** Üstü çizilecek eski fiyat ve kaynağı; `k` ürünün son etiketleri (`rafKayitlari`) */
export const urunEskisi = (p: Pick<Urun, 'price' | 'listPrice'>, k: RafKayitlari | undefined): EskiFiyat | null => eskiFiyatBul(rafUrunu(p, k));

/**
 * Etiketin şubenin dilinde kurulan yazıları: indirim tutarı (basılı iki fiyattan; uzundan kısaya) ve mağazanın adı. Hep
 * gönderilir, basılıp basılmayacağını ayar söyler (`olcu.alanlar`); ekran bu yazıları çevirmez, önizleme baskının aynısıdır
 */
function yazilarla(e: Omit<Etiket, 'para' | 'tasarruf' | 'magaza'>): Etiket {
  const { paraBirimi, yerel, kesir } = paraAyari();
  const para = { paraBirimi, yerel, kesir };
  return { ...e, para, ...(e.eskiFiyat === null ? {} : { tasarruf: tasarrufYazilari(e.eskiFiyat, e.fiyat, paraBicimi(para)) }), magaza: getSettings().businessName };
}

/** "Save KES 1,948", "Save 1,948"; Türkçe şubede "₺1.948 indirim", "1.948 indirim". Tutar yazılamıyorsa boş */
function tasarrufYazilari(eski: Kurus, yeni: Kurus, para: ReturnType<typeof paraBicimi>): string[] {
  const fark = etiketTasarrufu(eski, yeni, para.kesir);
  if (fark === null) return [];
  const uzun = para.tlShort(fark);
  return [uzun, uzun.slice(para.simge.length + para.ara.length)].map((tutar) => cevir(fisDili(kasaProfili()), 'etiket.tasarruf', { tutar }));
}

/** Etiketin üründen gelen parçaları; ayar okumaz (listeler binlerce ürün için kurar) */
const urunParcalari = (p: Urun, eskiFiyat: number | null) => ({
  ad: p.name,
  nitelik: niteliklerOzeti(niteliklerOku(p.attributes)),
  fiyat: p.price,
  eskiFiyat,
  birim: etiketBirimi(p.saleUnit),
  barkod: p.barcode || null,
  sku: p.sku || null,
});

/** Ürünün etiketi; `eskiyle`: indirimdeyse üstü çizili eski fiyatıyla (`eski`: panelinki değilse) */
export const etiketKur = (p: Urun, eskiyle: boolean, eski = eskiFiyat(p)): Etiket => yazilarla(urunParcalari(p, eskiyle ? eski : null));

/** "Etiketin içeriği" kartının örneği; hiçbir ürünün değildir ve basılmaz (deneme etiketinin barkodu) */
export function etiketOrnegi(): EtiketOrnegiDTO {
  const dil = fisDili(kasaProfili());
  return { etiket: yazilarla({ ad: cevir(dil, 'etiket.ornek.ad'), nitelik: cevir(dil, 'etiket.ornek.nitelik'), fiyat: 1_104_200, eskiFiyat: 1_299_000, birim: '', barkod: DENEME_KODU, sku: 'ORN-0123' }) };
}

function urunDTO(p: Urun, k: RafKayitlari | undefined): EtiketUrunuDTO {
  const eski = urunEskisi(p, k);
  const e = urunParcalari(p, null);
  return {
    productId: p.id,
    ad: e.ad,
    nitelik: e.nitelik,
    barkod: e.barkod,
    sku: e.sku,
    fiyat: e.fiyat,
    eski,
    birim: e.birim,
    gizli: p.hidden,
    extSource: p.extSource ?? null,
    extId: p.extId,
    siteMenuId: p.siteMenuId,
  };
}

/**
 * Kategorideki ya da indirimdeki satılan ürünler (kasada gizli ve menüden kaldırılmış olanlar hariç). Kasadaki sırayla: önce
 * kategori, sonra ürün; etiketler de bu sırayla çıkar, rafa reyon reyon takılır
 */
export function etiketListesi(o: { kaynak: 'kategori' | 'indirimli'; kategori?: string; sayfa: number }): EtiketListesiDTO {
  const [P, K] = [schema.products, schema.categories];
  const hepsi = db
    .select({ p: P })
    .from(P)
    .innerJoin(K, eq(P.categoryId, K.id))
    .where(and(isNull(P.extRemovedAt), eq(P.hidden, false), o.kaynak === 'kategori' ? eq(P.categoryId, o.kategori ?? '') : isNotNull(P.listPrice)))
    .orderBy(asc(K.sort), asc(K.name), asc(P.sort), asc(P.name))
    .all()
    .map(({ p }) => p)
    .filter((p) => satistaGorunur(p) && !p.isService && (o.kaynak === 'kategori' || eskiFiyat(p) !== null));
  const sayfadaki = hepsi.slice((o.sayfa - 1) * SAYFA_BOYU, o.sayfa * SAYFA_BOYU);
  const raf = rafKayitlari(sayfadaki.map((p) => p.id));
  return { satirlar: sayfadaki.map((p) => urunDTO(p, raf.get(p.id))), toplam: hepsi.length, sayfa: o.sayfa, sayfaBoyu: SAYFA_BOYU };
}

/**
 * Ürün raf listelerinden birinde (etiketi eskimiş ya da indirim etiketi rafta) ve listede yazan sayısı stoktan: stok yetkisi
 * olmayan, raftakileri sayıp sayısını yazmadan basamaz. Yoksa yazıcıdan çıkan tek etiket satırı herkes için kapatır, raftaki
 * öbür eski etiketler unutulurdu
 */
function sayisiGizli(p: Urun, k: RafKayitlari | undefined, stoktan: ReturnType<typeof stoktanlar>): boolean {
  if (!k) return false;
  const l = yenilenecekler(rafUrunu(p, k));
  return l.length ? l.some((x) => stoktanSayili(p, k, x, stoktan)) : !!k.indirim && stoktan(p.id, 'indirim');
}
/** Son basılanların sayısı satırlarında, yarıda kalanlarınki kendi kaydında yazar */
const stoktanSayili = (p: Urun, k: RafKayitlari, x: KalanGrubu, stoktan: ReturnType<typeof stoktanlar>) => (k.kalan?.gruplar.includes(x) ? !!x.stoktan : stoktan(p.id, x.tur));
/** Öyle ürünler, kimliğiyle */
export function sayisiGizliler(urunler: Iterable<Urun>, raf: ReadonlyMap<string, RafKayitlari>): Set<string> {
  const stoktan = stoktanlar();
  return new Set([...urunler].filter((p) => sayisiGizli(p, raf.get(p.id), stoktan)).map((p) => p.id));
}

interface RafSatiri {
  p: Urun;
  k: RafKayitlari;
  u: RafUrunu;
}

/**
 * Raftaki etiketi eskimiş ya da indirim etiketi olan ürünler, tek sorguyla ve kasadaki sırayla (`etiketListesi` gibi).
 * Gizli, menüden kaldırılmış, hizmet ve fiyatı 0 olan ürün hiçbir listeye girmez; satırı durur, geri gelince yine görünür
 */
function rafSatirlari(): Record<RafListesiAdi, RafSatiri[]> {
  const [P, K] = [schema.products, schema.categories];
  const [E, I] = [alias(schema.labelPrints, 'urun_etiketi'), alias(schema.labelPrints, 'indirim_etiketi')];
  const out: Record<RafListesiAdi, RafSatiri[]> = { degisen: [], rafta: [], biten: [] };
  const kalan = kalanlar();
  const hepsi = db
    .select({ p: P, urun: E, indirim: I })
    .from(P)
    .innerJoin(K, eq(P.categoryId, K.id))
    .leftJoin(E, and(eq(E.productId, P.id), eq(E.tur, 'urun')))
    .leftJoin(I, and(eq(I.productId, P.id), eq(I.tur, 'indirim')))
    .where(and(isNull(P.extRemovedAt), eq(P.hidden, false), eq(P.isService, false), gt(P.price, 0), or(isNotNull(I.productId), ne(E.price, P.price), inArray(P.id, Object.keys(kalan)))))
    .orderBy(asc(K.sort), asc(K.name), asc(P.sort), asc(P.name))
    .all();
  const simdi = Date.now();
  for (const { p, urun, indirim } of hepsi) {
    const k = { urun: rafKaydi(urun), indirim: rafKaydi(indirim), kalan: kalan[p.id] ?? null };
    const u = rafUrunu(p, k, simdi);
    const ad = rafListesi(u);
    if (ad) out[ad].push({ p, k, u });
    if (k.indirim) out.rafta.push({ p, k, u });
  }
  return out;
}

export function rafSayilari(): RafSayilariDTO {
  const { degisen, rafta, biten } = rafSatirlari();
  return { degisen: degisen.length, rafta: rafta.length, biten: biten.length };
}

/**
 * Satırın etiketi indirim etiketi varsa odur, yoksa ürün etiketi; satırı doğru olup yarıda kalan işin etiketleri rafta duranda
 * onlardır. Yenisinden, yanlış etiketlerin hepsi kadar basılması önerilir. Sayısı stoktan gelmiş satırda (`stoktan`) stok yetkisi
 * olmayan (`adetGorur` false) sayıyı görmez, ona sayı önerilmez (`sayiGizli`). "İndirim etiketi rafta" yalnız indirim etiketini yazar
 */
function rafDTO({ p, k, u }: RafSatiri, ad: RafListesiAdi, stoktan: ReturnType<typeof stoktanlar>, adetGorur: boolean): RafUrunuDTO {
  const l = ad === 'rafta' ? [k.indirim!] : yenilenecekler(u);
  const { fiyat, eski } = satirListesi(u) ? (k.indirim ?? k.urun)! : l[0]!;
  const kopya = Math.min(KOPYA_EN_COK, Math.max(1, l.reduce((n, x) => n + x.kopya, 0)));
  const gizli = sayisiGizli(p, k, stoktan) || (ad === 'rafta' && stoktan(p.id, 'indirim'));
  const sayi = !gizli ? { kopya } : adetGorur ? { kopya, stoktan: true as const } : { kopya: 0, sayiGizli: true as const };
  return { ...urunDTO(p, k), raftaki: { fiyat, eski }, ...sayi, alttaki: alttakiDuruyor(u) };
}

export function rafListesiDTO(ad: RafListesiAdi, sayfa: number, adetGorur: boolean): RafListesiDTO {
  const hepsi = rafSatirlari()[ad];
  const stoktan = stoktanlar();
  return { satirlar: hepsi.slice((sayfa - 1) * SAYFA_BOYU, sayfa * SAYFA_BOYU).map((s) => rafDTO(s, ad, stoktan, adetGorur)), toplam: hepsi.length, sayfa, sayfaBoyu: SAYFA_BOYU };
}

export function etiketOnizleme(ids: readonly string[], adetGorur: boolean): EtiketOnizlemeDTO {
  const raf = rafKayitlari(ids);
  const urunler = etiketUrunleri(ids);
  const gizliler = adetGorur ? null : sayisiGizliler([...urunler.values()].filter((p) => p !== null), raf);
  return {
    etiketler: [...urunler].map(([productId, p]) => {
      const urun = p && { ...urunDTO(p, raf.get(productId)), ...(gizliler?.has(productId) ? { sayiGizli: true as const } : {}) };
      return { productId, urun, etiket: p && etiketKur(p, true, urun!.eski?.tutar ?? null) };
    }),
  };
}
