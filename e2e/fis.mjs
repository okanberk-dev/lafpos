/**
 * Fişin kâğıttaki düzeni (docs/05-KASA-BILGISAYARI.md §3 "Fişin düzeni"). Fiş bileşenleri (src/lib/print.tsx) örnek
 * verilerle HTML'e çevrilir ve derlenmiş biçemle (dist/web; index.css `.rc-*`) beş kâğıtta açılır:
 *
 * 1. Doğrudan basma: `.rc-raster`, yazı alanı 72 mm (80 mm kâğıt; görüntü 576 noktaya ölçeklenir).
 * 2. Tarayıcıdan yazdırma: `.print-area`, yazdırma ortamında 80 mm sayfa (yazı alanı yine 72 mm).
 * 3. Dar kâğıt: aynı biçem 48 mm yazı alanında (58 mm kâğıt). Üründe 58 mm seçeneği yok; biçemin dar kâğıtta da
 *    taşmadığı denenir.
 * 4. ve 5. İlk iki kâğıt 4 mm sağ güvenlik payıyla (ayar `receiptRightMargin`; `data-sag-pay`): yazı alanı 68 mm, sol
 *    kenar ve kabın eni yerinde, bütün denetimler ve iade kodunun çözülmesi aynen.
 *
 * Her fiş Türk lirasıyla ve Kenya şilini profiliyle (`kes-`; KP-5b) çizilir: KES fişinde "₺" ya da "TL" hata sayılır,
 * kodlu uzun tutar ("KES 1,234,568") aynı taşma ve kırılma denetiminden geçer. Satış, gün sonu, teslim ve deneme fişinin
 * İngilizcesi (`kes-en-`; KP-19) mağaza ve kafe düzeniyle, eğitim gününün damgasıyla ayrıca çizilir: aynı denetimler, bir de
 * kâğıtta Türkçe harf ve Türkçe fiş sözü kalmadığı.
 *
 * Mağaza fişinin iade kodu (KS21; `kes-en-iade-kodu`, `kes-en-egitim-iade-kodu`) her kâğıtta görüntüden çözülür: yazıcının
 * çözünürlüğündeki ekran görüntüsü yazıcının eşiğiyle siyaha çevrilir, Code 128 okunur (e2e/barkod-coz.mjs).
 *
 * Mağazanın sade fişi (`kes-en-sade-…`; ayar `receiptVat` kapalı): müşteri nüshasında ve iade fişinde KDV satırı yok.
 *
 * Hata sayılanlar: yatay taşma (öğe ya da yazı, yazı alanının dışında); tutarın (`.rc-r`) satır kırması ya da sağa
 * yaslanmaması; uzun ürün adının kırılmaması ya da tutarın üstüne binmesi; başlık ve tutarlarda 700'den ince, başlık ve
 * toplamda gövdeden büyük olmayan yazı; ürün adından küçük seçenek ve not; siyah dışında renk ve zemin; geniş kâğıtta
 * bölünen toplam satırı, dar kâğıtta sözcüğün ortasından bölünen toplam adı. Ölçüler yazı tipine bağlı değildir (CI'da
 * Consolas yok, yedek yazı çizilir): piksel sabiti yok, yalnız taşma, kırılma ve hesaplanmış biçem. Görüntüler
 * e2e/out/fis-<kâğıt>-<fiş>.png, yazıcının çözünürlüğünde (72 mm = 576 nokta).
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { pngdenCoz } from './barkod-coz.mjs';
import { ROOT } from './lib.mjs';

const OUT = join(ROOT, 'e2e/out');

/**
 * Fiş bileşenleri düğümde: print.tsx'in içe aktardığı src/lib/api.ts Vite'ın `import.meta.env`'ini okur, tsx ile
 * doğrudan açılmaz. esbuild ile (kurulum paketindeki gibi) tek dosyaya çevrilir, arayüzün tsconfig'iyle (JSX, `@/` ve
 * `@shared/` yolları); paketler dışarıda kalır, dosya depodaki node_modules'ü bulsun diye e2e/out'a yazılır
 */
async function loadPrint() {
  const built = await build({
    // Para ayarı fiş bileşenleriyle aynı modülden: Kenya şilini örnekleri aynı paketle çizilir
    stdin: { contents: "export * from './src/lib/print.tsx'; export { paraAyarla } from './shared/money.ts'; export { paraProfiliniKur } from './src/lib/para.ts'; export { fisKoduUret } from './shared/fis-kodu.ts';", resolveDir: ROOT, sourcefile: 'fis-girisi.ts', loader: 'ts' },
    bundle: true,
    write: false,
    platform: 'node',
    format: 'esm',
    packages: 'external',
    tsconfig: join(ROOT, 'tsconfig.app.json'),
    // Kasanın derlemesi (Uzaktan değil): para ve vergi ayarını kuran src/lib/para.ts bayrağı okur
    define: { 'import.meta.env': '{"MODE":"e2e"}' },
    logLevel: 'silent',
  });
  mkdirSync(OUT, { recursive: true });
  const file = join(OUT, 'fis-bilesenleri.mjs');
  writeFileSync(file, built.outputFiles[0].text);
  return import(`${pathToFileURL(file).href}?t=${Date.now()}`);
}

const AT = Date.parse('2026-11-30T14:05:00+03:00');

const settings = (extra = {}) => ({
  businessName: "L'Affogato Coffee & Dessert",
  receiptHeader: 'Kahve · Tatlı · Karaoke\nHer gün 09.00-01.00',
  businessAddress: 'Örnek Mah. Sahil Cad. No: 12/B Tuzla / İstanbul',
  businessPhone: '0216 000 00 00',
  receiptFooter: 'Afiyet olsun\nWi-Fi: misafir · Şifre: kahve2026',
  receiptCustomerName: true,
  serviceMode: 'masa',
  sizeLabels: { M: 'Orta', L: 'Büyük' },
  ...extra,
});
const boot = (extra) => ({ settings: settings(extra), branch: { name: 'Marina', code: 'MRN' } });

const item = (id, qty, name, unitPrice, extra = {}) => ({ id, qty, name, unitPrice, size: 'TEK', optionsText: '', note: null, discount: 0, discountReason: null, complimentary: false, compKind: null, voided: false, ...extra });
const payment = (id, methodName, amount, extra = {}) => ({ id, methodName, amount, tip: 0, refundedAt: null, ...extra });

/**
 * Masa adisyonu, en dolu hâliyle: uzun ürün adı (boyuyla), seçenek, not, kalem indirimi, ikram, iptal edilmiş kalem
 * (basılmaz), adisyon indirimi, servis, beş haneli tutar, kısmi ödeme (biri iade edilmiş: basılmaz), iki KDV oranı
 */
const masa = {
  no: 1482,
  type: 'masa',
  source: 'pos',
  tableName: 'Bahçe 12',
  numarator: null,
  waiterName: 'Zeynep',
  guests: 3,
  customer: { name: 'Ayşe Yılmaz' },
  discountReason: 'Müdavim',
  serviceRate: 10,
  items: [
    item('k1', 2, 'Latte', 14_500, { size: 'M', optionsText: 'Yulaf sütü, ekstra shot, az sıcak', note: 'Biri bardakta, biri paket' }),
    item('k2', 12, 'San Sebastian Cheesecake Frambuazlı ve Antep Fıstıklı Dilim (glütensiz)', 102_880, { size: 'L', optionsText: 'Çikolata sos, ekstra frambuaz', discount: 123_456, discountReason: 'Doğum günü' }),
    item('k3', 1, 'Türk Kahvesi', 9_500, { size: 'L', optionsText: 'Orta şekerli', complimentary: true, compKind: 'ikram' }),
    item('k4', 1, 'Su', 3_000, { voided: true }),
    item('k5', 3, 'Filtre Kahve', 12_000, { note: 'Sütsüz' }),
  ],
  totals: {
    gross: 1_299_560,
    lineDiscounts: 123_456,
    orderDiscount: 117_610,
    service: 105_849,
    total: 1_164_343,
    kdv: [
      { rate: 10, base: 1_000_000, kdv: 100_000 },
      { rate: 20, base: 53_619, kdv: 10_724 },
    ],
  },
  total: 1_164_343,
  paid: 550_000,
  payments: [payment('o1', 'Nakit', 400_000), payment('o2', 'Multinet (yemek kartı)', 150_000), payment('o3', 'Kredi kartı', 5_000, { refundedAt: AT })],
};

/** Tezgâh satışı (self serviste numarası çağrılır; yarı selfte masa no): tamamı ödenmiş */
const tezgah = (extra = {}) => ({
  no: 34,
  type: 'tezgah',
  source: 'pos',
  tableName: null,
  numarator: null,
  waiterName: null,
  guests: 1,
  customer: null,
  discountReason: null,
  serviceRate: 0,
  items: [item('t1', 1, 'Flat White', 15_000, { optionsText: 'Laktozsuz süt' }), item('t2', 2, 'Kruvasan', 14_250)],
  totals: { gross: 43_500, lineDiscounts: 0, orderDiscount: 0, service: 0, total: 43_500, kdv: [{ rate: 10, base: 39_545, kdv: 3_955 }] },
  total: 43_500,
  paid: 43_500,
  payments: [payment('o1', 'Kredi kartı', 43_500)],
  ...extra,
});

/** Gün sonu: yedi haneli ciro, çok ödeme türü, yazarkasadan geçmeyen, üç KDV oranı, ödenmez ve zayi, teslimde "Kime" */
const gunSonu = {
  gross: 131_456_789,
  discounts: 8_000_000,
  service: 345_600,
  netSales: 123_456_789,
  receipts: 1482,
  guests: 2210,
  payments: [
    { methodId: 'nakit', name: 'Nakit', count: 412, amount: 41_234_550 },
    { methodId: 'kart', name: 'Kredi kartı', count: 903, amount: 70_000_000 },
    { methodId: 'multinet', name: 'Multinet (yemek kartı)', count: 61, amount: 4_210_000 },
    { methodId: 'pluxee', name: 'Pluxee / Sodexo (yemek kartı)', count: 38, amount: 2_650_000 },
    { methodId: 'edenred', name: 'Edenred Ticket Restaurant', count: 12, amount: 912_239 },
    { methodId: 'havale', name: 'Havale / EFT', count: 4, amount: 3_450_000 },
    { methodId: 'cari', name: 'Açık hesap', count: 9, amount: 1_000_000 },
  ],
  tips: 345_600,
  offDevice: { card: 1_250_000, cash: 380_000 },
  kdv: [
    { rate: 1, base: 1_188_119, kdv: 11_881 },
    { rate: 10, base: 109_090_909, kdv: 10_909_091 },
    { rate: 20, base: 1_880_657, kdv: 376_132 },
  ],
  complimentary: 1_234_500,
  odenmez: 450_000,
  zayi: 120_000,
  voided: 678_900,
  voidAfterSendCount: 7,
  openingCash: 500_000,
  cashIn: 100_000,
  cashOut: 1_875_000,
  handedOver: 35_000_000,
  handedOverBy: [
    { userId: 'u1', name: 'Mehmet Demir (müdür, akşam vardiyası)', amount: 20_000_000 },
    { userId: null, name: 'Banka', amount: 15_000_000 },
  ],
  cariCollections: 250_000,
  expectedCash: 5_209_550,
  countedCash: 5_200_000,
  cashDiff: -9_550,
  onlineOrders: 23,
  onlineTotal: 1_840_000,
};
/** Ara rapor (X), eski Z'nin alanlarıyla: yazarkasadan geçmeyen, ödenmez, zayi, "Kime" ve sayım yok */
const araRapor = { ...gunSonu, netSales: 4_160_000, offDevice: undefined, odenmez: undefined, zayi: undefined, handedOverBy: undefined, service: 0, tips: 0, cariCollections: 0, countedCash: null, cashDiff: null, onlineOrders: 0 };

const bankaGunSonu = {
  batchNo: '000278',
  deviceDateTime: '30.11.2026 23:58:41',
  grandTotalKurus: 70_125_000,
  acquirers: [
    { name: 'Garanti BBVA', count: 412, totalKurus: 31_000_000 },
    { name: 'Türkiye İş Bankası', count: 305, totalKurus: 25_125_000 },
    { name: 'Yapı Kredi (Worldcard, taksitli işlemler)', count: 186, totalKurus: 14_000_000 },
    { name: 'Diğer', count: null, totalKurus: null },
  ],
  dayCardKurus: 70_000_000,
  trigger: 'otomatik',
  at: AT,
};

/** Kenya şilini profili (KP-5b): fişler "KES 1,234,568" yazar, son ek ve kuruş yok; en uzun tutar sağ sütunda taşmamalı */
const KES = { paraBirimi: 'KES', yerel: 'en-KE', kesir: 0 };

/**
 * Örnek fişler: ad ve çizilmiş HTML (basılan bütün fiş türleri; `.rc-*` sınıflarının hepsi en az birinde). Türk lirası
 * örneklerinin ardından aynı fişler Kenya şilini profiliyle (`kes-` önekli): tutarlar kodla ve binlik virgülle; sonda
 * İngilizce satış fişleri (`kes-en-` önekli)
 */
export async function receiptSamples() {
  const print = await loadPrint();
  const tr = sampleSet(print);
  print.paraAyarla(KES);
  try {
    const kes = sampleSet(print).map((s) => ({ ...s, name: `kes-${s.name}` }));
    // Kasa ekranının açılıştaki kurucusuyla: para ve vergi kodları profilden birlikte ("Exempt" etiketi koddan)
    print.paraProfiliniKur({ profil: KENYA_MAGAZA });
    const en = ingilizceOrnekler(print).map((s) => ({ ...s, name: `${EN}${s.name}`, lang: 'en' }));
    return [...tr, ...kes, ...en];
  } finally {
    print.paraProfiliniKur({});
  }
}

/** İngilizce fiş örneklerinin öneki; kâğıtlarında Türkçe harf ya da Türkçe fiş sözü hata sayılır */
const EN = 'kes-en-';
/** KDV dökümü kapalı mağazanın örnekleri; kâğıtlarında vergi satırı hata sayılır */
const SADE = 'sade-';
const VERGI_SATIRI = /VAT|Exempt/;
/** Toplamının adı uzun fiş (iade: "TOTAL REFUNDED"): beş haneli tutarla geniş yedek yazıda tutar alt satıra iner */
const UZUN_TOPLAM = { uzunToplam: true };
const TURKCE_FIS = /[çğıöşüÇĞİÖŞÜâîû]|(?<!\p{L})(adisyon|toplam|tarih|garson|kasiyer|masa|tezg\S*|kdv|matrah|oran|indirim|servis|kalan|no \d)(?!\p{L})/iu;

/** Kenya mağazasının profili (KP-19): fiş İngilizce ve mağaza düzeninde (fiş no, kasiyer; masa, garson, kişi yok) */
const KENYA_MAGAZA = {
  v: 1,
  ulke: 'KE',
  isTuru: 'perakende',
  sektor: 'ev_yasam',
  ...KES,
  dil: 'en',
  vergi: { varsayilan: 'B', kodlar: [{ kod: 'B', oran: 16 }, { kod: 'C', oran: 0 }, { kod: 'A', oran: 0, muaf: true }] },
  ozellikler: ['barkod', 'mobilpara', 'stok', 'iade'],
};

/** Mağaza satışı, en dolu hâliyle: uzun ad, indirimler, bedava kalem, not, vergi kodları, yedi haneli şilin, M-Pesa kodu, para üstü */
const magazaSatisi = {
  no: 1482,
  type: 'tezgah',
  source: 'pos',
  status: 'acik',
  tableName: null,
  numarator: null,
  waiterName: 'Grace Wanjiru Kamau',
  guests: 1,
  customer: { name: 'Amina Otieno' },
  discountReason: 'Staff',
  serviceRate: 0,
  items: [
    item('m1', 12, 'Egyptian Cotton King Duvet Cover Set with Two Pillowcases (ivory, 240x220)', 10_288_000, { nitelikOzeti: 'Ivory · 240x220 · Egyptian cotton sateen', discount: 12_345_600, discountReason: 'Damaged packaging' }),
    item('m2', 2, 'Cotton Pillow 50x70', 145_000, { nitelikOzeti: 'Ivory', note: 'Gift wrap, separate bags' }),
    item('m3', 1, 'Scented Candle', 98_000, { complimentary: true, compKind: 'ikram' }),
    item('m4', 1, 'Linen Napkin', 45_000, { complimentary: true, compKind: 'odenmez' }),
    item('m5', 1, 'Glass Vase', 210_000, { complimentary: true, compKind: 'zayi' }),
  ],
  totals: {
    gross: 123_746_000,
    lineDiscounts: 12_345_600,
    orderDiscount: 5_570_000,
    service: 0,
    total: 105_830_400,
    kdv: [
      { rate: 0, code: 'A', base: 171_000, kdv: 0 },
      { rate: 0, code: 'C', base: 148_200, kdv: 0 },
      { rate: 16, code: 'B', base: 90_958_793, kdv: 14_552_407 },
    ],
  },
  total: 105_830_400,
  paid: 100_000_000,
  payments: [
    payment('o1', 'M-Pesa', 60_000_000, { reference: 'SLK4H7Q2XY', userName: 'Brian Otieno' }),
    payment('o2', 'Card', 30_000_000, { reference: '402918', userName: 'Brian Otieno' }),
    payment('o3', 'Cash', 10_000_000, { given: 10_050_000, change: 50_000, userName: 'Christabel Nyambura Wairimu' }),
  ],
};

/**
 * Kenya mağazasının günü (gün sonu dilimi, KP-19/1): sekiz haneli şilin, M-Pesa, iadeli olmayan gün; teslim ve sayım. Sunucu
 * yazarkasasız kasada da `offDevice` gönderir: mağazanın Z'sinde blok basılmaz
 */
const kenyaGunu = {
  ...gunSonu,
  payments: [
    { methodId: 'mpesa', name: 'M-Pesa', count: 812, amount: 71_234_550 },
    { methodId: 'kart', name: 'Card', count: 403, amount: 40_000_000 },
    { methodId: 'nakit', name: 'Cash', count: 167, amount: 12_222_239 },
  ],
  kdv: [
    { rate: 16, code: 'B', base: 98_000_000, kdv: 15_680_000 },
    { rate: 0, code: 'C', base: 7_776_789, kdv: 0 },
    { rate: 0, code: 'A', exempt: true, base: 2_000_000, kdv: 0 },
  ],
  service: 0,
  tips: 0,
  handedOverBy: [
    { userId: 'u1', name: 'Christabel Nyambura Wairimu (store manager, evening shift)', amount: 20_000_000 },
    { userId: null, name: 'Bank deposit', amount: 15_000_000 },
  ],
  onlineOrders: 0,
};

/** Önceki günün fişinden iade: uzun ad, hasarlı kalem, iki geri ödeme yolu, yetkili ve alıcı */
const iadeBelgesi = {
  id: 'R1',
  no: 128,
  at: AT,
  orderId: 'S1',
  orderNo: 1482,
  originalDate: '2026-11-28',
  originalZNo: 310,
  reason: 'kusurlu',
  note: 'Seam open on one side, packaging missing',
  buyerName: 'Amina Otieno',
  buyerPhone: '+254 700 000 001',
  total: 10_433_000,
  late: false,
  training: false,
  userName: 'Christabel Nyambura Wairimu',
  approverName: 'Grace Wanjiru Kamau',
  lines: [
    { itemId: 'm1', name: 'Egyptian Cotton King Duvet Cover Set with Two Pillowcases (ivory, 240x220)', qty: 1, amount: 10_288_000, kdvRate: 16, taxCode: 'B', restock: false },
    { itemId: 'm2', name: 'Cotton Pillow 50x70 · Ivory', qty: 1, amount: 145_000, kdvRate: 16, taxCode: 'B', restock: true },
  ],
  payments: [
    { methodId: 'mpesa', name: 'M-Pesa', kind: 'mobil', amount: 10_000_000, reference: 'SLK4H7Q2XY' },
    { methodId: 'nakit', name: 'Cash', kind: 'nakit', amount: 433_000, reference: null },
  ],
  kdv: [{ rate: 16, code: 'B', gross: 10_433_000, base: 8_993_966, kdv: 1_439_034 }],
};

/**
 * İngilizce fişler: mağaza düzeni (Kenya) ve dili İngilizce kafe (masa, garson, kişi, pay, servis); Kenya'nın gün sonu, ara
 * raporu, teslim ve deneme fişi; eğitim gününün damgalı fişleri (KP-19/2)
 */
function ingilizceOrnekler({ BillReceipt, HediyeFisi, StoreCopyReceipt, ZReceipt, IadeFisi, TeslimReceipt, TestReceipt, TahsilatFisi, HesapHareketleriFisi, fisKoduUret }) {
  const ayar = { businessName: 'Casa Linen & Home', receiptHeader: 'Bedding · Kitchen · Fragrance', businessAddress: 'Village Market, Limuru Road, Gigiri, Nairobi', businessPhone: '+254 700 000 000', receiptFooter: 'Thank you for shopping with us', serviceMode: 'self', sizeLabels: { M: 'Medium', L: 'Large' } };
  const magaza = { ...boot(ayar), branch: { name: 'Village Market', code: 'VMK' }, profil: KENYA_MAGAZA };
  // KDV dökümü kapalı mağaza (dili Türkçe olmayan mağazanın hazır ayarı; server/lib/settings.ts `magazaFisiniSadelestir`)
  const sade = { ...magaza, settings: { ...magaza.settings, receiptVat: false } };
  const kafe = { ...magaza, settings: { ...magaza.settings, serviceMode: 'masa' }, profil: { ...KENYA_MAGAZA, isTuru: 'kafe', sektor: undefined } };
  const sizeLabel = (s) => ayar.sizeLabels[s] ?? s;
  const masada = { ...magazaSatisi, type: 'masa', tableName: 'Garden 12', guests: 3, serviceRate: 10, totals: { ...magazaSatisi.totals, service: 105_800 } };
  // Eğitim kipindeki kasa (açılış verisi: gün açık, `trainingDay` sunucunun trainingDayNow'ı)
  const egitimGunu = { ...magaza, day: { id: 'D1', closedAt: null }, integrations: { deneme: true, trainingDay: true } };
  // Uç değerli iki kod: en büyük Z ve fiş no, en küçükleri (Code C'de 00 ve 99 simgeleri)
  const kodlar = [fisKoduUret({ sube: '907', kasa: '314', zNo: 99_999, no: 99_999, dogrulama: '999' }), fisKoduUret({ sube: '000', kasa: '001', zNo: 1, no: 1, dogrulama: '000' })];
  const samples = [
    ['fis', createElement(BillReceipt, { order: magazaSatisi, boot: magaza, sizeLabel })],
    ['fis-odenmemis', createElement(BillReceipt, { order: { ...magazaSatisi, paid: 0, payments: [] }, boot: magaza, sizeLabel })],
    ['musteri-nushasi', createElement(BillReceipt, { order: { ...magazaSatisi, status: 'kapali', closedAt: AT, paid: magazaSatisi.total }, boot: magaza, sizeLabel, copy: true })],
    ['isyeri-nushasi', createElement(StoreCopyReceipt, { order: magazaSatisi, boot: magaza, payments: magazaSatisi.payments, cashier: 'Christabel Nyambura Wairimu', at: AT })],
    ['isyeri-nushasi-no-charge', createElement(StoreCopyReceipt, { order: { ...magazaSatisi, paid: magazaSatisi.total }, boot: magaza, payments: [], cashier: 'Christabel Nyambura Wairimu', at: AT, comp: 'No charge' })],
    ['kafe-fis', createElement(BillReceipt, { order: masada, boot: kafe, sizeLabel, share: { no: 2, of: 3, amount: 35_276_800 } })],
    [
      'kafe-isyeri-nushasi',
      createElement(StoreCopyReceipt, {
        order: masada,
        boot: kafe,
        payments: [payment('o1', 'Card', 60_000_000, { tip: 1_250_000 })],
        device: { receiptNo: 4821, zNo: 312, docId: 'GIB2026000000001' },
        cashier: 'Grace',
        at: AT,
      }),
    ],
    ['gun-sonu-z', createElement(ZReceipt, { boot: magaza, date: '2026-11-30', zNo: 312, s: kenyaGunu, closedAt: AT, trainingDay: false })],
    ['ara-rapor-x', createElement(ZReceipt, { boot: magaza, date: '2026-11-30', zNo: 312, s: { ...kenyaGunu, handedOverBy: undefined, countedCash: null, cashDiff: null }, closedAt: null })],
    ['kafe-gun-sonu-z', createElement(ZReceipt, { boot: kafe, date: '2026-11-30', zNo: 312, s: { ...kenyaGunu, guests: 2210, tips: 345_600 }, closedAt: AT, trainingDay: false })],
    ['teslim', createElement(TeslimReceipt, { boot: magaza, date: '2026-11-30', zNo: 312, closedAt: AT, by: 'Christabel Nyambura Wairimu', to: 'Bank deposit (Equity Bank, Village Market branch)', amount: 35_000_000, keep: 500_000, trainingDay: false })],
    ['deneme-fisi', createElement(TestReceipt, { boot: magaza, printer: 'POS-80C' })],
    // Eğitim günü: başında ve sonunda damga
    ['egitim-fis', createElement(BillReceipt, { order: { ...magazaSatisi, dayId: egitimGunu.day.id }, boot: egitimGunu, sizeLabel })],
    ['egitim-gun-sonu-z', createElement(ZReceipt, { boot: magaza, date: '2026-11-30', zNo: 312, s: kenyaGunu, closedAt: AT, trainingDay: true })],
    ['egitim-teslim', createElement(TeslimReceipt, { boot: magaza, date: '2026-11-30', zNo: 312, closedAt: AT, by: 'Christabel Nyambura Wairimu', to: 'Owner', amount: 35_000_000, keep: null, trainingDay: true })],
    // Satış fişinin iade kodu (KS21): müşteri nüshasında ve eğitim gününün fişinde; kâğıdın görüntüsünden çözülür
    ['iade-kodu', createElement(BillReceipt, { order: { ...magazaSatisi, status: 'kapali', closedAt: AT, paid: magazaSatisi.total, fisKodu: kodlar[0] }, boot: magaza, sizeLabel, copy: true }), kodlar[0]],
    ['egitim-iade-kodu', createElement(BillReceipt, { order: { ...magazaSatisi, dayId: egitimGunu.day.id, fisKodu: kodlar[1] }, boot: egitimGunu, sizeLabel }), kodlar[1]],
    [SADE + 'musteri-nushasi', createElement(BillReceipt, { order: { ...magazaSatisi, status: 'kapali', closedAt: AT, paid: magazaSatisi.total, fisKodu: kodlar[0] }, boot: sade, sizeLabel, copy: true }), kodlar[0]],
    // Fiyatsız hediye fişi (KP-36): aynı iade kodu; eğitim gününde damgalı
    ['hediye-fisi', createElement(HediyeFisi, { order: { ...magazaSatisi, status: 'kapali', closedAt: AT, paid: magazaSatisi.total, fisKodu: kodlar[0] }, boot: magaza, sizeLabel }), kodlar[0]],
    ['egitim-hediye-fisi', createElement(HediyeFisi, { order: { ...magazaSatisi, status: 'kapali', closedAt: AT, dayId: egitimGunu.day.id, fisKodu: kodlar[1] }, boot: egitimGunu, sizeLabel }), kodlar[1]],
    ['iade-fisi', createElement(IadeFisi, { belge: iadeBelgesi, boot: magaza }), null, UZUN_TOPLAM],
    [SADE + 'iade-fisi', createElement(IadeFisi, { belge: iadeBelgesi, boot: sade }), null, UZUN_TOPLAM],
    // Açık hesap tahsilatı: M-Pesa koduyla; eğitim gününde damgalı. Hesap hareketleri: iptal edilen tahsilat ve ters kaydı;
    // sunucunun Türkçe kalıpla yazdığı notlar ("#1482 adisyon", "Ödeme iptali: …") İngilizce basılır
    ['tahsilat-fisi', createElement(TahsilatFisi, { boot: magaza, musteri: 'Christabel Nyambura Wairimu-Ochieng', tutar: 12_345_678, odeme: 'M-Pesa', kod: 'SLK4H7Q2XY', an: AT, kalan: 99_999_999, alan: 'Brian Otieno Kiprotich (store manager)' })],
    ['egitim-tahsilat-fisi', createElement(TahsilatFisi, { boot: egitimGunu, musteri: 'Amina Otieno', tutar: 200_000, odeme: 'Cash', kod: null, an: AT, kalan: 0, alan: 'Brian Otieno' })],
    [
      'hesap-hareketleri',
      createElement(HesapHareketleriFisi, {
        boot: magaza,
        musteri: 'Christabel Nyambura Wairimu-Ochieng',
        hareketler: hesapHareketleri({ iptal: 'Account payment cancelled: Wrong customer selected at the till', satis: '#1482 adisyon', duzeltme: 'Ödeme iptali: Wrong table' }),
        bakiye: 99_999_999,
      }),
    ],
  ];
  return samples.map(([name, element, kod, ek]) => ({ name, html: renderToStaticMarkup(element), ...(kod ? { kod } : {}), ...ek }));
}

/**
 * Hesap hareketleri (en yeni üstte, ekrandaki gibi): borç, tahsilat, iptal edilen tahsilat ve ters kaydı, ödeme iptalinin
 * düzeltmesi; sekiz haneli tutarlar. Notlar sunucunun kalıbıyla (Türkçe); şubenin dilinde basılır
 */
function hesapHareketleri({ iptal = 'Tahsilat iptali: Yanlış müşteriye yazıldı, kasada fark edildi', satis = '#4821 adisyon', duzeltme = 'Ödeme iptali: Yanlış masaya yazıldı' } = {}) {
  const gun = 24 * 60 * 60 * 1000;
  return [
    { id: 'h6', kind: 'duzeltme', amount: 12_345_678, note: iptal, createdAt: AT, paymentId: 'p5' },
    { id: 'h5', kind: 'tahsilat', amount: -12_345_678, note: null, createdAt: AT - 600_000, paymentId: 'p5' },
    { id: 'h4', kind: 'tahsilat', amount: -9_876_543, note: null, createdAt: AT - gun, paymentId: 'p4' },
    { id: 'h3', kind: 'duzeltme', amount: -4_500_000, note: duzeltme, createdAt: AT - 2 * gun, paymentId: 'p2' },
    { id: 'h2', kind: 'borc', amount: 4_500_000, note: satis, createdAt: AT - 3 * gun, paymentId: 'p2' },
    { id: 'h1', kind: 'borc', amount: 99_999_999, note: satis, createdAt: AT - 4 * gun, paymentId: 'p1' },
  ];
}

function sampleSet({ BillReceipt, StoreCopyReceipt, ZReceipt, BankEodReceipt, TestReceipt, TahsilatFisi, HesapHareketleriFisi }) {
  const masali = boot();
  const sizeLabel = (s) => masali.settings.sizeLabels[s] ?? s;
  const samples = [
    ['adisyon', createElement(BillReceipt, { order: masa, boot: masali, sizeLabel, share: { no: 2, of: 3, amount: 388_115 } })],
    ['adisyon-masa-no', createElement(BillReceipt, { order: tezgah({ numarator: 'B4' }), boot: boot({ serviceMode: 'yari_self' }), sizeLabel })],
    ['musteri-nushasi', createElement(BillReceipt, { order: tezgah(), boot: boot({ serviceMode: 'self' }), sizeLabel, copy: true })],
    ['musteri-nushasi-masa', createElement(BillReceipt, { order: masa, boot: masali, sizeLabel, copy: true })],
    [
      'isyeri-nushasi',
      createElement(StoreCopyReceipt, {
        order: masa,
        boot: masali,
        payments: [payment('o1', 'Nakit', 400_000), payment('o2', 'Kredi kartı', 150_000, { tip: 12_500 })],
        device: { receiptNo: 4821, zNo: 312, docId: 'GIB2026000000001', docLabel: 'fiş' },
        cashier: 'Kasa',
        at: AT,
      }),
    ],
    ['isyeri-nushasi-odenmez', createElement(StoreCopyReceipt, { order: tezgah({ paid: 0 }), boot: masali, payments: [], cashier: 'Kasa', at: AT, comp: 'Ödenmez' })],
    ['gun-sonu-z', createElement(ZReceipt, { boot: masali, date: '2026-11-30', zNo: 312, s: gunSonu, closedAt: AT })],
    ['ara-rapor-x', createElement(ZReceipt, { boot: masali, date: '2026-11-30', zNo: 312, s: araRapor, closedAt: null })],
    ['banka-gun-sonu', createElement(BankEodReceipt, { boot: masali, slip: bankaGunSonu })],
    ['deneme-fisi', createElement(TestReceipt, { boot: masali, printer: 'POS-80C' })],
    // Açık hesap tahsilatının fişi ve hesap hareketleri (Müşteriler): en uzun ad, tür ve tahsil eden; sekiz haneli tutarlar
    [
      'tahsilat-fisi',
      createElement(TahsilatFisi, {
        boot: masali,
        musteri: 'Abdurrahman Karamustafaoğulları Yıldırımbeyazıt',
        tutar: 12_345_678,
        odeme: 'Multinet (yemek kartı, telefondan)',
        kod: null,
        an: AT,
        kalan: 99_999_999,
        alan: 'Mehmet Demir (müdür, akşam vardiyası)',
      }),
    ],
    ['hesap-hareketleri', createElement(HesapHareketleriFisi, { boot: masali, musteri: 'Abdurrahman Karamustafaoğulları Yıldırımbeyazıt', hareketler: hesapHareketleri(), bakiye: 99_999_999 })],
  ];
  return samples.map(([name, element]) => ({ name, html: renderToStaticMarkup(element) }));
}

/** Derlenmiş biçem: uygulamanın index.html'inin yüklediği dosyalar */
export function builtCss() {
  const html = readFileSync(join(ROOT, 'dist/web/index.html'), 'utf8');
  const files = [...html.matchAll(/href="\/(assets\/[^"]+\.css)"/g)].map((m) => m[1]);
  if (!files.length) throw new Error('dist/web/index.html biçem dosyası yüklemiyor (önce npm run build)');
  return files.map((f) => readFileSync(join(ROOT, 'dist/web', f), 'utf8')).join('\n');
}

/** Yazıcının noktası: 72 mm = 272 CSS px = 576 nokta (print.tsx `RASTER_WIDTH`); görüntüler bu çözünürlükte kaydedilir */
const DOTS_PER_PX = 576 / 272;

/**
 * Kâğıtlar. `host`: fişin kabı, uygulamadaki gibi `#root`un çocuğu: doğrudan basmada `directPrint`in görüntüye
 * çevirdiği kopya (ekran dışı konumu olmadan), yazdırmada `PrintHost`un çizdiği alan; `lang`: fişin dili. `text`: yazı alanı (mm).
 * `kap`: kabın eni ve yazının soldan başladığı yer (mm): sağ güvenlik payı ikisini de değiştirmez. `wide`: toplam satırı tek
 * satırda kalmalı. `pay`: sağ güvenlik payı (print.tsx `sagPay`in kaba yazdığı nitelik ve değişken)
 */
const langOf = (lang) => (lang ? ` lang="${lang}"` : '');
const payOf = (pay) => (pay ? ' data-sag-pay=""' : '');
const payStyle = (pay) => (pay ? `--rc-sag-pay:${pay}mm` : '');
const dogrudan = (pay) => (name, html, lang) => `<div data-fis="${name}"${langOf(lang)}${payOf(pay)} class="rc-raster" style="position:static;${payStyle(pay)}">${html}</div>`;
const yazdirma = (pay) => (name, html, lang) => `<div data-fis="${name}"${langOf(lang)}${payOf(pay)} class="print-area hidden print:block" style="${payStyle(pay)}">${html}</div>`;
const PAPERS = [
  { key: '80mm-dogrudan', label: '80 mm, doğrudan basma', text: 72, kap: [72, 0], wide: true, host: dogrudan(0) },
  { key: '80mm-yazdirma', label: '80 mm, tarayıcıdan yazdırma', text: 72, kap: [80, 4], wide: true, media: 'print', host: yazdirma(0) },
  { key: '80mm-dogrudan-pay4', label: '80 mm, doğrudan basma, sağda 4 mm pay', text: 68, kap: [72, 0], wide: true, host: dogrudan(4) },
  { key: '80mm-yazdirma-pay4', label: '80 mm, tarayıcıdan yazdırma, sağda 4 mm pay', text: 68, kap: [80, 4], wide: true, media: 'print', host: yazdirma(4) },
  { key: '58mm', label: '58 mm (dar kâğıt)', text: 48, kap: [48, 0], wide: false, host: (name, html, lang) => `<div data-fis="${name}"${langOf(lang)} class="rc-raster" style="position:static;width:48mm">${html}</div>` },
];

/** Kalın olması gereken yazılar: başlıklar ve tutarlar (ESC/POS'un kalın yazısının karşılığı; fiş görüntü olarak basılır) */
const BOLD = ['.rc-name', '.rc-title', '.rc-caption', '.rc-total', '.rc-total > *', '.rc-big-label', '.rc-big-no', '.rc-call', '.rc-r', '.rc-qty', '.rc-item-name', '.rc-strong', '.rc-stamp'];
/** Gövdeden büyük olması gerekenler (ESC/POS'un büyük yazısının karşılığı) */
const BIG = ['.rc-name', '.rc-title', '.rc-total', '.rc-big-no', '.rc-call', '.rc-row.rc-strong', '.rc-stamp'];
/** Örneklerde gerçekten bulunması gerekenler: denetimler boşa geçmesin */
const COVERED = [...BOLD, ...BIG, 'uzun-ad', 'secenek', 'toplam-alt-satirda'];

/** Sayfada koşar: fişin (`.rc`) yazı alanına göre denetimi */
function inspect(rc, { text, kap, wide, bold, big }) {
  const out = [];
  const seen = [];
  const box = rc.getBoundingClientRect();
  const EPS = 0.75;
  const say = (el) => `.${String(el.className).split(/\s+/).join('.')} "${(el.textContent ?? '').trim().slice(0, 28)}"`;
  const range = document.createRange();
  /** Öğenin yazısının satır kutuları (metin düğümlerinden: iç öğelerin kutuları sayılmaz) */
  const textRects = (el) => {
    const rects = [];
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!node.nodeValue.trim()) continue;
      range.selectNodeContents(node);
      rects.push(...[...range.getClientRects()].filter((r) => r.width > 0.5));
    }
    return rects;
  };
  /** Yazı kaç satır: dikeyde örtüşen kutular aynı satırdır */
  const lines = (el) => {
    let n = 0;
    let bottom = -Infinity;
    for (const r of textRects(el).sort((a, b) => a.top - b.top)) {
      if (r.top >= bottom - 1) n++;
      bottom = Math.max(bottom, r.bottom);
    }
    return n;
  };
  const outside = (r) => r.left < box.left - EPS || r.right > box.right + EPS;
  const size = (el) => parseFloat(getComputedStyle(el).fontSize);

  // Yazı alanı kâğıdınki kadar (kap gizliyse ya da genişliği değiştiyse öteki denetimler boşa geçmesin)
  const mm = (v) => {
    const probe = document.createElement('div');
    probe.style.cssText = `position:absolute;visibility:hidden;width:${v}mm;height:1px`;
    document.body.appendChild(probe);
    const w = probe.getBoundingClientRect().width;
    probe.remove();
    return w;
  };
  const want = mm(text);
  // Kabın eni ve yazının sol kenarı her kâğıtta sabit: sağ pay yalnız sağdan alır
  const kapBox = rc.closest('[data-fis]').getBoundingClientRect();
  if (Math.abs(kapBox.width - mm(kap[0])) > 1) out.push(`kabın eni ${kap[0]} mm değil: ${kapBox.width.toFixed(1)} px`);
  if (Math.abs(box.left - kapBox.left - mm(kap[1])) > 0.5) out.push(`yazının sol kenarı ${kap[1]} mm'de değil: ${(box.left - kapBox.left).toFixed(1)} px`);
  if (Math.abs(box.width - want) > 1) out.push(`yazı alanı ${text} mm değil: ${box.width.toFixed(1)} px (beklenen ${want.toFixed(1)} px)`);
  if (box.height < 20) out.push('fiş çizilmedi');

  // Yatay taşma: öğe ya da yazı, yazı alanının dışında
  for (const el of rc.querySelectorAll('*')) {
    const r = el.getBoundingClientRect();
    if (r.width < 0.5 && r.height < 0.5) continue;
    if (outside(r)) out.push(`taşan öğe: ${say(el)} (${Math.round(Math.max(box.left - r.left, r.right - box.right))} px)`);
    else if (textRects(el).some(outside)) out.push(`taşan yazı: ${say(el)}`);
  }

  // Tutar tek satırda ve sağ kenarda
  for (const el of rc.querySelectorAll('.rc-r')) {
    if (lines(el) !== 1) out.push(`tutar satır kırdı: ${say(el)}`);
    if (Math.abs(Math.max(...textRects(el).map((r) => r.right)) - box.right) > 1) out.push(`tutar sağa yaslı değil: ${say(el)}`);
  }

  for (const el of rc.querySelectorAll('.rc-item-name')) {
    // Seçenek ve not ürün adından küçük yazılmaz (bar bunlardan hazırlar)
    for (const sub of el.parentElement.querySelectorAll('.rc-item-sub')) {
      seen.push('secenek');
      if (size(sub) < size(el)) out.push(`seçenek ya da not ürün adından küçük (${size(sub)} px): ${say(sub)}`);
    }
    // Ürün adı tutarın sütununa girmez; uzun ad kesilmez, alta kayar
    const amount = el.nextElementSibling;
    if (amount?.classList.contains('rc-r') && Math.max(...textRects(el).map((r) => r.right)) > amount.getBoundingClientRect().left + EPS) out.push(`ürün adı tutarın üstüne biniyor: ${say(el)}`);
    if ((el.textContent ?? '').length < 40) continue;
    seen.push('uzun-ad');
    if (lines(el) < 2) out.push(`uzun ürün adı kırılmadı: ${say(el)}`);
    const st = getComputedStyle(el);
    if (st.overflow !== 'visible' || st.textOverflow !== 'clip' || st.whiteSpace === 'nowrap') out.push(`uzun ürün adı kesiliyor: ${say(el)}`);
  }

  // Başlıklar ve tutarlar kalın; başlıklar, vurgulu satırlar ve toplam gövdeden büyük
  for (const sel of bold) {
    for (const el of rc.querySelectorAll(sel)) {
      seen.push(sel);
      const weight = Number(getComputedStyle(el).fontWeight);
      if (!(weight >= 700)) out.push(`ince yazı (${weight}): ${say(el)}`);
    }
  }
  for (const sel of big) {
    for (const el of rc.querySelectorAll(sel)) {
      seen.push(sel);
      if (!(size(el) > size(rc))) out.push(`gövdeden büyük değil (${size(el)} px): ${say(el)}`);
    }
  }

  // Yalnız siyah: termal kâğıtta gri ve zemin noktalı basılır
  for (const el of [rc, ...rc.querySelectorAll('*')]) {
    const st = getComputedStyle(el);
    if (st.color !== 'rgb(0, 0, 0)') out.push(`siyah olmayan yazı (${st.color}): ${say(el)}`);
    if (st.backgroundColor !== 'rgba(0, 0, 0, 0)') out.push(`zemin rengi (${st.backgroundColor}): ${say(el)}`);
    for (const side of ['Top', 'Bottom']) if (parseFloat(st[`border${side}Width`]) > 0 && st[`border${side}Color`] !== 'rgb(0, 0, 0)') out.push(`siyah olmayan çizgi: ${say(el)}`);
  }

  // Toplam: geniş kâğıtta adı solda, tutarı sağda, tek satır. Dar kâğıtta sığmazsa tutar alt satıra iner; adı sözcüğün
  // ortasından bölünmez (eskiden tutar yerinde kalıyor, ad harf harf alta kayıyordu)
  for (const el of rc.querySelectorAll('.rc-total')) {
    const label = el.firstElementChild;
    const n = lines(el);
    if (wide && n !== 1) out.push(`toplam satırı bölündü: ${say(el)}`);
    if (n > 1) seen.push('toplam-alt-satirda');
    if (label && lines(label) > (label.textContent ?? '').trim().split(/\s+/).length) out.push(`toplamın adı sözcük ortasından bölündü: ${say(el)}`);
  }

  return { problems: [...new Set(out)], seen: [...new Set(seen)] };
}

/**
 * `css`: denenecek biçem (varsayılan derlenmiş olan). Sonuçlar akışlardaki gibi `{ name, ok, error }`; her kâğıtta her
 * fiş bir satır, sonda örneklerin denetlenen bütün sınıfları taşıdığı
 */
export async function runReceipts(browser, { css = builtCss() } = {}) {
  const results = [];
  try {
    const samples = await receiptSamples();
    mkdirSync(OUT, { recursive: true });
    const seen = new Set();
    for (const paper of PAPERS) {
      const context = await browser.newContext({ viewport: { width: 420, height: 900 }, deviceScaleFactor: DOTS_PER_PX, locale: 'tr-TR', timezoneId: 'Europe/Istanbul' });
      try {
        const page = await context.newPage();
        const body = samples.map((s) => paper.host(s.name, s.html, s.lang)).join('');
        await page.setContent(`<!doctype html><html lang="tr"><head><meta charset="utf-8"><style>${css}</style></head><body><div id="root">${body}</div></body></html>`);
        if (paper.media) await page.emulateMedia({ media: paper.media });
        for (const s of samples) {
          const name = `${paper.label}: ${s.name}`;
          try {
            // Kenya şilini fişinde Türk lirasının simgesi ve son eki yok
            if (s.name.startsWith('kes-') && /₺|(?<![\p{L}])TL(?![\p{L}])/u.test(s.html)) throw new Error('Kenya şilini fişinde ₺ ya da TL');
            const turkce = s.name.startsWith(EN) && TURKCE_FIS.exec(s.html.replace(/<[^>]+>/g, '|'));
            if (turkce) throw new Error(`İngilizce fişte Türkçe: "${turkce[0]}"`);
            if (s.name.startsWith(EN + SADE) && VERGI_SATIRI.test(s.html)) throw new Error('KDV dökümü kapalı fişte vergi satırı');
            const host = page.locator(`[data-fis="${s.name}"]`);
            const found = await host.locator('.rc').evaluate(inspect, { text: paper.text, kap: paper.kap, wide: paper.wide && !s.uzunToplam, bold: BOLD, big: BIG });
            for (const x of found.seen) seen.add(x);
            const png = await host.screenshot({ path: join(OUT, `fis-${paper.key}-${s.name}.png`) });
            // İade kodu (KS21): kâğıdın yazıcı çözünürlüğündeki görüntüsünden Code 128 okunur (yazıcının eşiğiyle siyaha çevrilir)
            if (s.kod) {
              const okunan = pngdenCoz(png);
              if (okunan.kod !== s.kod || okunan.farkli.length || okunan.satir < 20) found.problems.push(`iade kodu okunmadı: ${JSON.stringify(okunan)} (beklenen ${s.kod})`);
            }
            if (found.problems.length) throw new Error(found.problems.slice(0, 6).join('; '));
            results.push({ name, ok: true });
          } catch (e) {
            results.push({ name, ok: false, error: String(e?.message ?? e).split('\n')[0] });
          }
        }
      } finally {
        await context.close();
      }
    }
    const missing = COVERED.filter((x) => !seen.has(x));
    results.push({ name: 'örnek fişler denetlenen bütün sınıfları taşıyor', ok: !missing.length, ...(missing.length ? { error: `örneklerde yok: ${missing.join(', ')}` } : {}) });
  } catch (e) {
    results.push({ name: 'kurulum', ok: false, error: String(e?.message ?? e).split('\n')[0] });
  }
  return results;
}
