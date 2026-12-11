/**
 * Büyük katalog kurulumu (KP-14; ölçüm docs/olcum/KP-14-buyuk-katalog.md): Kenya ev ve yaşam mağazasının profiliyle (perakende,
 * KE, KES) yeni bir veri klasörüne `n` ürünlü kasa kurar. Ürünler gerçekçidir: 40 kategori, adı ürün türü + renk + ebat,
 * EAN-13 barkod (Kenya GS1 öneki 616, denetim haneli), stok kodu, grup kodu (aynı türün renk ve ebat çeşitleri), 2–3 nitelik
 * (Colour, Size, Material), fiyat ve liste fiyatı, maliyet. Üretim belirlenimci (aynı `n` her seferinde aynı katalog).
 *
 *   node --import tsx scripts/olcum/katalog.ts <veri-klasörü> <ürün-sayısı>
 *
 * Ölçüm betiği (scripts/olcum/buyuk-katalog.mjs) ve testler (tests/buyuk-katalog.test.ts, `katalogSatirlari`) kullanır.
 */
import { eq } from 'drizzle-orm';

/** Ölçümde ve e2e'de kullanılan Kenya mağazası profili (e2e/perakende.mjs ile aynı) */
export const MAGAZA_PROFILI = {
  v: 1,
  ulke: 'KE',
  isTuru: 'perakende',
  sektor: 'ev_yasam',
  paraBirimi: 'KES',
  yerel: 'en-KE',
  kesir: 0,
  dil: 'en',
  vergi: { varsayilan: 'B', kodlar: [{ kod: 'B', oran: 16 }, { kod: 'C', oran: 0 }, { kod: 'A', oran: 0, muaf: true }] },
  ozellikler: ['barkod', 'mobilpara', 'stok'],
} as const;

const TURLER = [
  'Duvet cover set', 'Fitted sheet', 'Flat sheet', 'Pillowcase pair', 'Bath towel', 'Hand towel', 'Bath mat', 'Shower curtain',
  'Cushion cover', 'Throw blanket', 'Bedspread', 'Mattress protector', 'Blackout curtain', 'Sheer curtain', 'Table runner',
  'Tablecloth', 'Placemat set', 'Napkin set', 'Kitchen towel', 'Apron', 'Area rug', 'Door mat', 'Runner rug', 'Wall clock',
  'Photo frame', 'Scented candle', 'Vase', 'Storage basket', 'Laundry hamper', 'Mirror', 'Dinner plate set', 'Mug set',
  'Glass tumbler set', 'Cutlery set', 'Serving bowl', 'Cooking pot', 'Frying pan', 'Baking tray', 'Lunch box', 'Water bottle',
];
const RENKLER = ['White', 'Ivory', 'Beige', 'Grey', 'Charcoal', 'Navy', 'Teal', 'Sage', 'Mustard', 'Terracotta', 'Blush', 'Black'];
const EBATLAR = ['Single', 'Double', 'Queen', 'King', '50x70', '70x140', '90x150', '120x180', '160x230', '200x220', 'S', 'M', 'L'];
const MALZEMELER = ['Cotton', 'Linen', 'Microfibre', 'Polyester', 'Bamboo', 'Ceramic', 'Glass', 'Stainless steel', 'Wood', 'Jute'];

/** Belirlenimci rastgele (mulberry32) */
function rastgele(tohum: number) {
  let a = tohum >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** EAN-13: 12 hane + denetim hanesi */
export function ean13(govde12: string): string {
  let s = 0;
  for (let i = 0; i < 12; i++) s += Number(govde12[i]) * (i % 2 ? 3 : 1);
  return `${govde12}${(10 - (s % 10)) % 10}`;
}

export interface KatalogSatiri {
  kategori: number;
  name: string;
  price: number;
  listPrice: number | null;
  cost: number;
  barcode: string;
  sku: string;
  groupCode: string;
  attributes: { name: string; value: string }[];
  saleUnit: string;
}

/** `n` ürünün satırları: türler 40 kategoriye, her grup bir türün 3–8 renk ve ebat çeşidi */
export function katalogSatirlari(n: number, tohum = 14): KatalogSatiri[] {
  const r = rastgele(tohum);
  const sec = <T,>(xs: readonly T[]) => xs[Math.floor(r() * xs.length)]!;
  const out: KatalogSatiri[] = [];
  let grup = 0;
  while (out.length < n) {
    grup += 1;
    const tur = Math.floor(r() * TURLER.length);
    const malzeme = sec(MALZEMELER);
    const taban = (Math.floor(r() * 120) + 5) * 10000;
    const cesit = 3 + Math.floor(r() * 6);
    const gk = `G${String(grup).padStart(5, '0')}`;
    for (let i = 0; i < cesit && out.length < n; i++) {
      const renk = RENKLER[(grup + i) % RENKLER.length]!;
      const ebat = EBATLAR[(grup * 3 + i) % EBATLAR.length]!;
      const sira = out.length + 1;
      const price = taban + (i % 3) * 20000;
      const attributes = [
        { name: 'Colour', value: renk },
        { name: 'Size', value: ebat },
        ...(r() < 0.6 ? [{ name: 'Material', value: malzeme }] : []),
      ];
      out.push({
        kategori: tur,
        name: `${TURLER[tur]} ${renk} ${ebat}`,
        price,
        listPrice: r() < 0.2 ? price + 50000 : null,
        cost: Math.round(price * (0.4 + r() * 0.2)),
        barcode: ean13(`616${String(100000000 + sira).slice(-9)}`),
        sku: `${TURLER[tur]!.split(' ').map((w) => w[0]).join('').toUpperCase()}-${String(sira).padStart(5, '0')}`,
        groupCode: gk,
        attributes,
        saleUnit: tur >= 30 ? 'takim' : 'adet',
      });
    }
  }
  return out;
}

/** Ürün kategorilerinin adları (40) */
export const KATEGORILER = TURLER.map((t) => `${t}s`);

/**
 * Veri klasörüne mağaza kasası kurar: göçler, örnek kurulum, şube, Kenya mağazası profili, sonra kafenin örnek menüsü
 * kaldırılır ve `n` ürün tek işlemde yazılır (kategoriler kasada açılmış yerel kategoriler)
 */
export async function katalogKur(dataDir: string, n: number): Promise<void> {
  process.env.ASILPOS_DATA_DIR = dataDir;
  process.env.ASILPOS_NO_JOBS = '1';
  const { db, runMigrations, schema, tx } = await import('../../server/db/client');
  const { seedIfEmpty } = await import('../../server/db/seed');
  const { updateSettings } = await import('../../server/lib/settings');
  const { profilHaber } = await import('../../server/sync/panel-profil');
  const { ulid } = await import('../../server/lib/ids');
  runMigrations();
  (await import('../../server/db/site-kimligi')).fillSiteMenuIds();
  seedIfEmpty();
  updateSettings({ branchId: 'marina' });
  const sonuc = profilHaber(MAGAZA_PROFILI);
  if (sonuc !== 'uygulandi' && sonuc !== 'ayni') throw new Error(`Profil uygulanamadı: ${sonuc}`);
  const satirlar = katalogSatirlari(n);
  tx((t) => {
    // Kafenin örnek menüsü (mağazada kurulum temizliği de boşaltır): yalnız hizmet ürünü olmayanlar
    t.delete(schema.productOptionGroups).run();
    for (const p of t.select().from(schema.products).all()) if (!p.isService) t.delete(schema.products).where(eq(schema.products.id, p.id)).run();
    const kat = KATEGORILER.map((name, i) => ({ id: ulid(), name, sort: i, active: true }));
    t.insert(schema.categories).values(kat).run();
    const simdi = Date.now();
    for (let i = 0; i < satirlar.length; i += 500) {
      t.insert(schema.products)
        .values(
          satirlar.slice(i, i + 500).map((s, j) => ({
            id: ulid(),
            categoryId: kat[s.kategori]!.id,
            name: s.name,
            price: s.price,
            listPrice: s.listPrice,
            cost: s.cost,
            kdvRate: 16,
            barcode: s.barcode,
            sku: s.sku,
            groupCode: s.groupCode,
            attributes: JSON.stringify(s.attributes),
            saleUnit: s.saleUnit,
            sort: i + j,
            createdAt: simdi,
            updatedAt: simdi,
          })),
        )
        .run();
    }
  });
  const say = db.select().from(schema.products).all().length;
  console.log(`kuruldu: ${dataDir} (${say} ürün)`);
}

if (process.argv[1] && /katalog\.ts$/.test(process.argv[1])) {
  const [dir, n] = process.argv.slice(2);
  if (!dir || !n) {
    console.error('kullanım: node --import tsx scripts/olcum/katalog.ts <veri-klasörü> <ürün-sayısı>');
    process.exit(2);
  }
  await katalogKur(dir, Number(n));
}
