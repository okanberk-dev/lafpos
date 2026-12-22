import { cesitliAd, niteliklerOku, niteliklerOzeti } from '@shared/urun-alanlari';
import { posNameKey } from '@shared/pos-name';
import { urunPerakendeKimligi } from '@shared/urun-kaynagi';
import { type DB, db, schema, type Tx } from '../db/client';
import { cesitSatirda } from '../lib/profil-kapisi';

/**
 * Mağazada satılan ürünün satır adı: aynı adlı iki çeşit (renk, beden) her listede ayrı satır ve ayrı ad. Kural tek yerde,
 * iki kullananı var: Asil yönetim paneline giden gün yükü (server/sync/lafmaliyet.ts, POS adıyla) ve kasanın kendi listeleri
 * (`satirAdlari`: Raporlar, ara rapor ve gün sonu, CSV, patron paneli, AsilPOS Uzaktan'a giden özetler, kapanan siparişler).
 * Ad `ad · nitelik değerleri`; hâlâ aynı kalan iki ürün stok koduyla ayrılır (docs/03-ENTEGRASYON.md §4 "Çeşit satırları")
 */

/** Nitelik özeti satır adında: boşluklar teke iner */
export const ozetDuz = (ozet: string) => ozet.replace(/\s+/g, ' ').trim();

/**
 * Saf işlevin belleği: ad anahtarı (dil kurallı büyük harf) ve nitelik özeti büyük katalogda pahalıdır (10.000 üründe her
 * listede yarım saniyeye varır), liste ise gün açıkken buluta giden özetle sık kurulur. Sonuç yalnız metne bağlıdır,
 * eskimez; sınır aşılınca boşaltılır
 */
const BELLEK_EN_COK = 60_000;
function bellekli(f: (s: string) => string): (s: string) => string {
  const bellek = new Map<string, string>();
  return (s) => {
    const var_ = bellek.get(s);
    if (var_ !== undefined) return var_;
    if (bellek.size >= BELLEK_EN_COK) bellek.clear();
    const v = f(s);
    bellek.set(s, v);
    return v;
  };
}
const adAnahtari = bellekli(posNameKey);
const nitelikMetniOzeti = bellekli((metin) => ozetDuz(niteliklerOzeti(niteliklerOku(metin))));

export interface KatalogUrunu {
  id: string;
  name: string;
  shortName: string | null;
  posName: string | null;
  priceL: number | null;
  attributes: string | null;
  sku: string | null;
  extSource: string | null;
  extId: string | null;
}

/** Katalogun satır adına giren alanları; satıştan kalkmış ve kasada açılmış ürün de (bir ad günden güne iki ürünü göstermemeli) */
export function katalogUrunleri(t: Tx | DB = db): KatalogUrunu[] {
  const p = schema.products;
  return t.select({ id: p.id, name: p.name, shortName: p.shortName, posName: p.posName, priceL: p.priceL, attributes: p.attributes, sku: p.sku, extSource: p.extSource, extId: p.extId }).from(p).all();
}

const katalogOzeti = (u: Pick<KatalogUrunu, 'attributes'>) => (u.attributes ? nitelikMetniOzeti(u.attributes) : '');

/** Çeşidi satırda ayrı kalem: taban adı, nitelik özeti, ürünü ve panelin perakende kimliği */
export interface CesitAdayi {
  ad: string;
  ozet: string;
  productId: string | null;
  perakendeId: number | null;
}

/**
 * Aynı ada düşen çeşitli mağaza ürünleri stok koduyla ayrılır ("Deneme Tabak · Mavi [DT-01]"; kodu yoksa panelin kimliği).
 * Karar ürün başınadır, listenin satışına bakmaz: katalogda adaşı olan ürün, adaşı o gün satılmasa, yalnız iptal ya da ikram
 * edilse de koduyla yazılır. Kalemin adı satışta dondurulduğu için (ürünün adı ya da niteliği sonra değişebilir) listenin
 * kendi satırları da (`satirlar`) birbirine bakar. Kimliği olmayan (kasada açılmış) ürün adını korur. `tabanAdlari`: ürünün
 * listede alabildiği adlar (nitelik eklenmeden). Dönen: adayın anahtarı → kodlu ad
 */
export function cesitKodlari(
  adaylar: ReadonlyMap<string, CesitAdayi>,
  satirlar: readonly { ad: string; perakendeId: number | null }[],
  katalog: () => readonly KatalogUrunu[],
  tabanAdlari: (u: KatalogUrunu) => readonly string[],
): Map<string, string> {
  const out = new Map<string, string>();
  const kimlikli = [...adaylar].filter(([, a]) => a.perakendeId !== null);
  if (!kimlikli.length) return out;
  const listede = new Map<string, Set<number | null>>();
  for (const s of satirlar) {
    const k = adAnahtari(s.ad);
    listede.set(k, (listede.get(k) ?? new Set<number | null>()).add(s.perakendeId));
  }
  const sorulan = new Set(kimlikli.map(([, a]) => adAnahtari(a.ad)));
  const katalogda = new Map<string, Set<string>>();
  const kodlar = new Map<string, string | null>();
  for (const u of katalog()) {
    kodlar.set(u.id, u.sku?.trim() || null);
    for (const ad of tabanAdlari(u)) {
      if (!sorulan.has(adAnahtari(ad))) continue;
      const k = adAnahtari(cesitliAd(ad, katalogOzeti(u)));
      katalogda.set(k, (katalogda.get(k) ?? new Set<string>()).add(u.id));
    }
  }
  for (const [anahtar, a] of kimlikli) {
    const k = adAnahtari(cesitliAd(a.ad, a.ozet));
    if ((listede.get(k)?.size ?? 0) <= 1 && ![...(katalogda.get(k) ?? [])].some((id) => id !== a.productId)) continue;
    out.set(anahtar, cesitliAd(a.ad, a.ozet, (a.productId && kodlar.get(a.productId)) || `r${a.perakendeId}`));
  }
  return out;
}

/**
 * Ürünün kasanın kendi kalemlerinde alabildiği adlar: kısa adı varsa satışa o yazılır (server/services/orders.ts `addItems`),
 * asıl adı da sayılır: kısa adı yazılmadan önce onunla satılmış olabilir, adaşının satır adı o gün değişmemeli
 */
const kalemAdlari = (u: KatalogUrunu): string[] => {
  const kisa = u.shortName?.trim();
  return kisa && kisa !== u.name ? [u.name, kisa] : [u.name];
};

/** Satır adına bakılan kalem alanları (`order_items` satırının parçası) */
export type AdliKalem = Pick<typeof schema.orderItems.$inferSelect, 'name' | 'productId' | 'isService' | 'nitelikOzeti'>;

/**
 * Kasanın kendi listelerinde kalemin satır adı. Kafede ve Türkçe mağazada (`cesitSatirda`) kalemin adı olduğu gibi: hiçbir
 * şey okunmaz, liste bayt bayt aynı. Mağazada satışta dondurulan nitelik özetiyle; özeti olmayan kalemde (0.91.0'dan önce
 * satılmış) ürünün bugünkü nitelikleriyle: eski dönemin raporunda da iki renk ayrı okunur. `kalemler`: listenin bütün
 * kalemleri (stok kodunun gerekip gerekmediği onlara ve kataloga bakar)
 */
export function satirAdlari(kalemler: readonly AdliKalem[], t: Tx | DB = db): (i: AdliKalem) => string {
  if (!kalemler.length || !cesitSatirda(t)) return (i) => i.name;
  const katalog = katalogUrunleri(t);
  const urunler = new Map(katalog.map((u) => [u.id, u]));
  const cozulen = (i: AdliKalem): CesitAdayi => {
    const u = i.productId ? urunler.get(i.productId) : undefined;
    const ozet = i.isService ? '' : i.nitelikOzeti != null ? ozetDuz(i.nitelikOzeti) : u ? katalogOzeti(u) : '';
    return { ad: i.name, ozet, productId: i.productId, perakendeId: u && !i.isService ? urunPerakendeKimligi(u) : null };
  };
  const anahtar = (a: CesitAdayi) => JSON.stringify([a.ad, a.ozet, a.productId]);
  const adaylar = new Map<string, CesitAdayi>();
  for (const i of kalemler) {
    const a = cozulen(i);
    adaylar.set(anahtar(a), a);
  }
  const kodlu = cesitKodlari(
    adaylar,
    [...adaylar.values()].map((a) => ({ ad: cesitliAd(a.ad, a.ozet), perakendeId: a.perakendeId })),
    () => katalog,
    kalemAdlari,
  );
  return (i) => {
    const a = cozulen(i);
    return kodlu.get(anahtar(a)) ?? cesitliAd(a.ad, a.ozet);
  };
}
