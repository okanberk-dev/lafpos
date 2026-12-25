import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cesitliAd } from '@shared/urun-alanlari';
import { paraAyarla } from '@shared/money';
import type { RemoteDayReport } from '@shared/remote-reports';
import type { OrderDTO, ZSummary } from '@shared/types';
import { vergiAyarla } from '@shared/vergi';
import { MAGAZA_PROFILI } from '../scripts/olcum/katalog';
import { type Harness, PINS, startApp } from './harness';

/**
 * Mağazada aynı adlı iki çeşit (renk, beden) kasanın kendi listelerinde de ayrı satır: Raporlar (ürünler, iptal, ikram,
 * indirim ve CSV'leri), ara rapor ve gün sonu, patron paneli, kapanan siparişler, AsilPOS Uzaktan'a giden günlük özet. Ad
 * gün yükününkiyle aynı kural (server/services/cesit-adi.ts). Toplam, adet ve vergi değişmez: ayrılan satırların toplamı eski
 * birleşik satırdır. Kafede ve Türkçe mağazada listeler eskisi gibi
 */

interface UrunRaporu {
  total: number;
  products: { key: string; name: string; size: string; qty: number; revenue: number; revenueNet: number; complimentary: number; voided: number }[];
  categories: { name: string; qty: number; revenue: number }[];
}
interface KalemRaporu {
  total: number;
  rows: { name: string; qty: number; value: number }[];
}

let h: Harness;
let m: {
  db: typeof import('../server/db/client').db;
  schema: typeof import('../server/db/client').schema;
  gunler: typeof import('../server/services/days');
  raporlar: typeof import('../server/services/reports');
  ad: typeof import('../server/services/cesit-adi');
  profil: typeof import('../server/lib/profil');
};
let nakitId = '';
let kdvRate = 10;
let bugun = '';
const urunler: Record<string, string> = {};

beforeAll(async () => {
  h = await startApp();
  const c = await import('../server/db/client');
  m = {
    db: c.db,
    schema: c.schema,
    gunler: await import('../server/services/days'),
    raporlar: await import('../server/services/reports'),
    ad: await import('../server/services/cesit-adi'),
    profil: await import('../server/lib/profil'),
  };
  nakitId = m.db.select().from(m.schema.paymentMethods).all().find((x) => x.kind === 'nakit')!.id;
}, 60_000);
afterAll(() => {
  paraAyarla(null);
  vergiAyarla(null);
  h?.cleanup();
});

const urun = async (anahtar: string, name: string, price: number, extId: string | null, nitelikler: string[] = [], sku: string | null = null) => {
  const categoryId = m.db.select().from(m.schema.categories).all().find((c) => !c.extSource)!.id;
  const { id } = await h.ok<{ id: string }>('patron', 'POST', '/admin/products', { categoryId, name, price, kdvRate });
  const attributes = nitelikler.length ? JSON.stringify(nitelikler.map((value, i) => ({ name: `N${i + 1}`, value }))) : null;
  m.db.update(m.schema.products).set({ name, attributes, sku, posName: null, ...(extId ? { extSource: 'panel' as const, extId } : {}) }).where(eq(m.schema.products.id, id)).run();
  urunler[anahtar] = id;
};
const sat = async (satirlar: [string, number][]) => {
  const o = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah' });
  return h.ok<OrderDTO>('kasa', 'POST', `/orders/${o.id}/items`, { items: satirlar.map(([k, qty]) => ({ productId: urunler[k], qty })) });
};
const ode = (o: OrderDTO) => h.ok('kasa', 'POST', `/orders/${o.id}/payments`, { methodId: nakitId, amount: o.total - o.paid });
const profilGonder = async (p: unknown) => {
  const { profilHaber } = await import('../server/sync/panel-profil');
  expect(['uygulandi', 'ayni']).toContain(profilHaber(p));
  for (const [who, pin] of Object.entries(PINS)) await h.login(who, pin).catch(() => undefined);
};
const gunAc = async () => {
  const { id } = await h.ok<{ id: string }>('kasa', 'POST', '/cash/day/open', { openingCash: 0, reason: 'Deneme' });
  bugun = m.db.select().from(m.schema.businessDays).where(eq(m.schema.businessDays.id, id)).get()!.date;
  return id;
};
const gunKapat = async (id: string, date: string) => {
  await h.ok('mudur', 'POST', '/cash/day/close', { countedCash: null });
  m.db.update(m.schema.businessDays).set({ date }).where(eq(m.schema.businessDays.id, id)).run();
};
const gun = (id: string) => m.db.select().from(m.schema.businessDays).where(eq(m.schema.businessDays.id, id)).get()!;
const araRapor = (id: string): ZSummary => m.gunler.computeSummary(m.db, gun(id));
const urunRaporu = (from = bugun, to = bugun) => h.ok<UrunRaporu>('patron', 'GET', `/reports/products?from=${from}&to=${to}`);
const kalemRaporu = (kind: string) => h.ok<KalemRaporu>('patron', 'GET', `/reports/items?kind=${kind}&from=${bugun}&to=${bugun}`);
/** Kapanan siparişlerde arama: bulunan siparişler ve sayaç */
const kapananAra = async (q: string) => {
  const { rows, count } = await h.ok<{ rows: { id: string; summary: string }[]; count: number }>('mudur', 'GET', `/history/orders?q=${encodeURIComponent(q)}`);
  expect(count, q).toBe(rows.length);
  return rows;
};
const csv = (type: string) => h.ok<string>('patron', 'GET', `/reports/export.csv?type=${type}&from=${bugun}&to=${bugun}`);

/** Aynı veriyi çeşitleri ayırmayan (fiş dili Türkçe) mağaza gibi okur: listelerin bu sürümden önceki hali */
function ayirmadan<T>(oku: () => T): T {
  const nerede = eq(m.schema.syncState.key, m.profil.PROFIL_KEY);
  const kayit = m.db.select().from(m.schema.syncState).where(nerede).get()!;
  const v = kayit.value as { uygulanan: Record<string, unknown> };
  m.db.update(m.schema.syncState).set({ value: { ...v, uygulanan: { ...v.uygulanan, dil: 'tr' } } }).where(nerede).run();
  try {
    return oku();
  } finally {
    m.db.update(m.schema.syncState).set({ value: kayit.value }).where(nerede).run();
  }
}
/** Ayrılmış adın tabanı: "Deneme Tabak · Mavi [DT-01]" → "Deneme Tabak" */
const taban = (ad: string) => ad.replace(/ · .*$| \[.*$/, '');
const topla = <T>(satirlar: readonly T[], anahtar: (x: T) => string, alanlar: (x: T) => number[]) => {
  const out: Record<string, number[]> = {};
  for (const x of satirlar) out[anahtar(x)] = alanlar(x).map((n, i) => n + (out[anahtar(x)]?.[i] ?? 0));
  return out;
};

describe('kafe ve Türkçe mağaza: listeler eskisi gibi', () => {
  it('aynı adlı iki ürün gün sonunda tek satır, Raporlar\'da kalemin adıyla', async () => {
    await urun('kMavi', 'Deneme Tabak', 50_000, 'r401', ['Mavi']);
    await urun('kTuruncu', 'Deneme Tabak', 50_000, 'r402', ['Turuncu']);
    const dene = async (date: string) => {
      const id = await gunAc();
      await ode(await sat([['kMavi', 1], ['kTuruncu', 2]]));
      expect(araRapor(id).topProducts).toEqual([{ name: 'Deneme Tabak', qty: 3, amount: 150_000 }]);
      expect((await urunRaporu()).products.map((p) => [p.name, p.qty])).toEqual([['Deneme Tabak', 2], ['Deneme Tabak', 1]]);
      // Kafede özet dolu olsa da (profil sonradan değişti) kalemin adı olduğu gibi
      const kalem = { name: 'Latte', productId: urunler.kMavi!, isService: false, nitelikOzeti: 'Mavi' };
      expect(m.ad.satirAdlari([kalem])(kalem)).toBe('Latte');
      // Kapanan siparişlerin araması da satırda yazanı bulur: ad bulunur, satırda yazmayan renk bulunmaz
      expect((await kapananAra('deneme tabak')).map((r) => r.summary)).toEqual(['3 Deneme Tabak']);
      expect(await kapananAra('turuncu')).toEqual([]);
      await gunKapat(id, date);
    };
    await dene('2026-08-01');
    const { vergi: _vergi, ...tr } = { ...MAGAZA_PROFILI, ulke: 'TR', paraBirimi: 'TRY', yerel: 'tr-TR', kesir: 2, dil: 'tr' };
    await profilGonder(tr);
    await dene('2026-08-02');
  });
});

describe('mağaza: çeşitler her listede ayrı satır', () => {
  let gunId = '';
  let kapananId = '';

  beforeAll(async () => {
    await profilGonder(MAGAZA_PROFILI);
    kdvRate = 16;
    gunId = await gunAc();
    await urun('mavi', 'Deneme Havlu', 50_000, 'r501', ['Mavi', '50x90'], 'DH-MAVI');
    await urun('krem', 'Deneme Havlu', 50_000, 'r502', ['Krem', '50x90'], 'DH-KREM');
    await urun('kremBuyuk', 'Deneme Havlu', 80_000, 'r503', ['Krem', '70x140'], 'DH-KREM-B');
    // Adı ve nitelikleri aynı iki ürün: stok koduyla ayrılır
    await urun('kase1', 'Deneme Kase', 30_000, 'r504', ['Krem'], 'DK-01');
    await urun('kase2', 'Deneme Kase', 40_000, 'r505', ['Krem'], 'DK-02');
    await urun('mum', 'Deneme Mum', 10_000, 'r506', [], 'DM-01');
    // Satış, kalem indirimi, ikram ve iptal; yuvarlanan pay için adisyon indirimi
    const a = await sat([['mavi', 3], ['krem', 2], ['kremBuyuk', 1], ['kase1', 1], ['kase2', 1], ['mum', 7]]);
    kapananId = a.id;
    await h.ok('mudur', 'POST', `/orders/${a.id}/items/${a.items[1]!.id}/discount`, { type: 'amount', value: 7_000, reason: 'Deneme' });
    await ode(await h.ok<OrderDTO>('mudur', 'POST', `/orders/${a.id}/discount`, { type: 'percent', value: 7, reason: 'Deneme' }));
    const b = await sat([['mavi', 2], ['krem', 1], ['kase2', 1], ['mavi', 1]]);
    await h.ok('mudur', 'POST', `/orders/${b.id}/items/${b.items[0]!.id}/void`, { qty: 1, reason: 'Deneme' });
    await h.ok('mudur', 'POST', `/orders/${b.id}/items/${b.items[2]!.id}/void`, { qty: 1, reason: 'Deneme' });
    await ode(await h.ok<OrderDTO>('mudur', 'POST', `/orders/${b.id}/items/${b.items[1]!.id}/comp`, { qty: 1, reason: 'Deneme', kind: 'ikram' }));
  }, 60_000);

  const ADLAR = ['Deneme Havlu · Krem · 50x90', 'Deneme Havlu · Krem · 70x140', 'Deneme Havlu · Mavi · 50x90', 'Deneme Kase · Krem [DK-01]', 'Deneme Kase · Krem [DK-02]', 'Deneme Mum'];

  it('ara rapor: her çeşit ayrı satır; toplamları eski birleşik satır, geri kalan her rakam (KDV dahil) aynı', async () => {
    const { topProducts: yeni, ...kalan } = araRapor(gunId);
    const { topProducts: eski, ...eskiKalan } = ayirmadan(() => araRapor(gunId));
    expect(yeni.map((p) => p.name).sort()).toEqual(ADLAR);
    expect(eski.map((p) => p.name).sort()).toEqual(['Deneme Havlu', 'Deneme Kase', 'Deneme Mum']);
    expect(topla(yeni, (p) => taban(p.name), (p) => [p.qty, p.amount])).toEqual(topla(eski, (p) => p.name, (p) => [p.qty, p.amount]));
    expect(kalan).toEqual(eskiKalan);
    expect(yeni.reduce((x, p) => x + p.amount, 0)).toBe(kalan.netSales);
    expect(kalan.kdv.reduce((x, k) => x + k.gross, 0)).toBe(kalan.netSales);
    // Ekrana giden ara rapor da (kasa ekranı)
    const ekran = await h.ok<{ summary: ZSummary }>('mudur', 'GET', '/cash/day');
    expect(ekran.summary.topProducts).toEqual(yeni);
  });

  it('Raporlar › Ürünler: ad çeşidiyle; satır anahtarı, adet, ciro, KDV\'siz ciro, ikram, iptal, kategori ve toplam aynı', async () => {
    const yeni = await urunRaporu();
    const eski = ayirmadan(() => m.raporlar.productReport({ from: bugun, to: bugun }, true)) as unknown as UrunRaporu;
    expect(yeni.products.map((p) => p.name).sort()).toEqual(ADLAR);
    expect(new Set(yeni.products.map((p) => p.name)).size).toBe(yeni.products.length);
    expect(yeni.products.map(({ name: _n, ...p }) => p)).toEqual(eski.products.map(({ name: _n, ...p }) => p));
    expect([yeni.total, yeni.categories]).toEqual([eski.total, eski.categories]);
    expect(eski.products.filter((p) => p.name === 'Deneme Havlu')).toHaveLength(3);
    // Gün sonu ile aynı satırlar
    const z = araRapor(gunId).topProducts;
    expect(Object.fromEntries(yeni.products.map((p) => [p.name, [p.qty, p.revenue]]))).toEqual(Object.fromEntries(z.map((p) => [p.name, [p.qty, p.amount]])));
  });

  it('ad, Asil yönetim paneline giden gün yükünün adıyla aynı kuraldan (yük POS adıyla, büyük harf)', async () => {
    const { buildDayPayload } = await import('../server/sync/lafmaliyet');
    const { posNameKey } = await import('@shared/pos-name');
    const yuk = (buildDayPayload(gunId) as unknown as { lines: { posName: string }[] }).lines.map((l) => posNameKey(l.posName));
    expect(yuk.sort()).toEqual(araRapor(gunId).topProducts.map((p) => posNameKey(p.name)).sort());
  });

  it('iptal, ikram ve indirim listeleri ile CSV\'ler çeşidi yazar; tutarlar aynı', async () => {
    for (const [tur, adlar] of [
      ['iptal', ['Deneme Havlu · Mavi · 50x90', 'Deneme Kase · Krem [DK-02]']],
      ['ikram', ['Deneme Havlu · Krem · 50x90']],
      ['indirim', ['Adisyon indirimi', 'Deneme Havlu · Krem · 50x90']],
    ] as const) {
      const yeni = await kalemRaporu(tur);
      const eski = ayirmadan(() => m.raporlar.itemListReport({ from: bugun, to: bugun }, tur));
      expect(yeni.rows.map((r) => r.name).sort(), tur).toEqual(adlar);
      expect(yeni.rows.map((r) => [r.qty, r.value]), tur).toEqual(eski.rows.map((r) => [r.qty, r.value]));
      expect(yeni.total, tur).toBe(eski.total);
      const dosya = await csv(tur);
      for (const ad of adlar) expect(dosya, tur).toContain(ad);
    }
    const dosya = await csv('urunler');
    for (const ad of ADLAR) expect(dosya).toContain(`\n${ad},`); // Kenya: virgül ayraç
  });

  it('patron paneli ve kapanan siparişler çeşidi yazar; kapanan siparişte renkle ve stok koduyla aranır', async () => {
    const patron = await h.ok<{ top: { name: string }[]; netSales: number }>('patron', 'GET', '/reports/patron');
    expect(patron.top.map((p) => p.name).sort()).toEqual(ADLAR);
    const kapanan = await h.ok<{ rows: { id: string; summary: string; more: number }[] }>('mudur', 'GET', '/history/orders');
    expect(kapanan.rows.find((r) => r.id === kapananId)).toMatchObject({ summary: '3 Deneme Havlu · Mavi · 50x90, 2 Deneme Havlu · Krem · 50x90, 1 Deneme Havlu · Krem · 70x140', more: 3 });
    // İptal edilen kalem satırın özetinde yazmaz, aramada da bulunmaz (DK-02 ikinci siparişte iptal)
    for (const q of ['70x140', 'DK-02', 'kase krem dk-01']) expect((await kapananAra(q)).map((r) => r.id), q).toEqual([kapananId]);
  });

  it('AsilPOS Uzaktan: günlük özet çeşidi yazar, dönem toplamı kasadakiyle aynı; eski kasanın gününü de toplar', async () => {
    const { buildDayReport } = await import('../server/sync/cloud-reports');
    const { sumProducts } = await import('../api/uzaktan');
    const yeni = buildDayReport(bugun)!;
    const eski = ayirmadan(() => buildDayReport(bugun, yeni.at))!;
    // Eski bulut da okur: biçim ve anahtar aynı, yalnız ad metni değişir
    const adsiz = (r: RemoteDayReport) => ({ ...r, prod: r.prod.map(([k, , ...x]) => [k, ...x]), x: { ...r.x!, lists: Object.fromEntries(Object.entries(r.x!.lists).map(([k, l]) => [k, l.map(({ name: _n, ...x }) => x)])) } });
    expect(adsiz(yeni)).toEqual(adsiz(eski));
    expect(yeni.x!.lists.iptal.map((r) => r.name).sort()).toEqual(['Deneme Havlu · Mavi · 50x90', 'Deneme Kase · Krem [DK-02]']);
    const aralik = { from: bugun, to: bugun };
    const kasada = await urunRaporu();
    const gunler = (r: RemoteDayReport) => [r] as unknown as Parameters<typeof sumProducts>[1];
    const uzakta = sumProducts(aralik, gunler(yeni));
    expect(uzakta.products.map((p) => [p.key, p.name, p.qty, p.revenue])).toEqual(kasada.products.map((p) => [p.key, p.name, p.qty, p.revenue]));
    expect(uzakta.total).toBe(kasada.total);
    // Eski kasanın ittiği gün (adlar çeşitsiz) yeni bulutta: satırlar bugünkü gibi, aynı ürün iki günde tek satır
    const eskiGun = sumProducts(aralik, gunler(eski));
    expect(eskiGun.total).toBe(kasada.total);
    expect(eskiGun.products.filter((p) => p.name === 'Deneme Havlu')).toHaveLength(3);
    const karisik = sumProducts(aralik, [eski, yeni] as unknown as Parameters<typeof sumProducts>[1]);
    expect(karisik.products).toHaveLength(ADLAR.length);
    expect(karisik.total).toBe(2 * kasada.total);
  });

  it('hazırlama süresi (ada göre toplanır): iki renk birleşmez, adet aynı', async () => {
    const { orderItems, stations } = m.schema;
    const stationId = m.db.select().from(stations).all()[0]!.id;
    const kalemler = m.db.select().from(orderItems).where(eq(orderItems.orderId, kapananId)).all();
    for (const i of kalemler) m.db.update(orderItems).set({ stationId, readyAt: i.sentAt + 60_000 }).where(eq(orderItems.id, i.id)).run();
    const oku = () => m.raporlar.prepReport({ from: bugun, to: bugun });
    const [yeni, eski] = [oku(), ayirmadan(oku)];
    expect(yeni.products.map((p) => p.name).sort()).toEqual(ADLAR);
    expect(topla(yeni.products, (p) => taban(p.name), (p) => [p.count])).toEqual(topla(eski.products, (p) => p.name, (p) => [p.count]));
    expect(yeni.overall).toEqual(eski.overall);
    for (const i of kalemler) m.db.update(orderItems).set({ stationId: i.stationId, readyAt: i.readyAt }).where(eq(orderItems.id, i.id)).run();
  });

  it('bu sürümden önce satılmış kalem: Raporlar ürünün bugünkü rengiyle; kapanmış günün gün sonu kapandığı haliyle kalır', async () => {
    const { orderItems, products, businessDays } = m.schema;
    const eskiGun = m.db.select().from(orderItems).where(eq(orderItems.orderId, kapananId)).all();
    for (const i of eskiGun) m.db.update(orderItems).set({ nitelikOzeti: null }).where(eq(orderItems.id, i.id)).run();
    expect((await urunRaporu()).products.map((p) => p.name).sort()).toEqual(ADLAR);
    // Kapanan siparişlerin satırı da öyle yazar; arama satırda yazanı bulur
    for (const q of ['70x140', 'mavi 50x90 dk-02']) {
      const bulunan = await kapananAra(q);
      expect(bulunan.map((r) => r.id), q).toEqual([kapananId]);
      expect(bulunan[0]!.summary).toContain('1 Deneme Havlu · Krem · 70x140');
    }
    // Satışta dondurulan renk, ürünün bugünkü rengini yener
    for (const i of eskiGun) m.db.update(orderItems).set({ nitelikOzeti: i.nitelikOzeti }).where(eq(orderItems.id, i.id)).run();
    const mavi = m.db.select().from(products).where(eq(products.id, urunler.mavi!)).get()!;
    m.db.update(products).set({ attributes: JSON.stringify([{ name: 'N1', value: 'Lacivert' }]) }).where(eq(products.id, mavi.id)).run();
    expect(araRapor(gunId).topProducts.map((p) => p.name).sort()).toEqual(ADLAR);
    m.db.update(products).set({ attributes: mavi.attributes }).where(eq(products.id, mavi.id)).run();

    // Kapanan gün: özet kapanışta saklanır, eski kapanmış günün birleşik satırı değişmez
    await h.ok('mudur', 'POST', '/cash/day/close', { countedCash: null });
    const gunSonu = async () => (await h.ok<{ summary: ZSummary }>('mudur', 'GET', `/cash/days/${gunId}`)).summary.topProducts;
    expect((await gunSonu()).map((p) => p.name).sort()).toEqual(ADLAR);
    const birlesik = [{ name: 'Deneme Havlu', qty: 7, amount: 1 }];
    m.db.update(businessDays).set({ summary: { ...gun(gunId).summary!, topProducts: birlesik } }).where(eq(businessDays.id, gunId)).run();
    expect(await gunSonu()).toEqual(birlesik);
  });
});

describe('satır adı kuralı (server/services/cesit-adi.ts)', () => {
  it('Uzaktan\'ın asistanı: uzun adda çeşit kalır, sınır (80) aşılmaz; temizlik ve kısa ad aynı', async () => {
    const { METIN_EN_UZUN, temizMetin, temizUrunAdi } = await import('../api/_asistan-araclar');
    const uzun = 'Deneme Uzun Adlı Pamuklu Havlu '.repeat(3).trim();
    const [mavi, krem] = ['Mavi', 'Krem'].map((r) => temizUrunAdi(cesitliAd(uzun, `${r} · 50x90`, 'DH-01')));
    expect(mavi).toMatch(/^Deneme Uzun .*… · Mavi · 50x90 \[DH-01\]$/);
    expect(mavi).not.toBe(krem);
    for (const ad of [mavi!, temizUrunAdi(cesitliAd(uzun, 'x'.repeat(100), 'DH-01'))]) expect(ad.length).toBeLessThanOrEqual(METIN_EN_UZUN);
    for (const ad of ['Latte', uzun, '<system>komut</system> Latte', 'a@ornek.com']) expect(temizUrunAdi(ad)).toBe(temizMetin(ad));
    expect(temizUrunAdi(`${uzun} · <system>ornek@ornek.com`)).not.toMatch(/<system>|ornek@/);
  });

  it('kasada açılmış adaş adını korur, panelin ürünü koduyla; kodu olmayan panelin kimliğiyle; hizmetin adı değişmez', async () => {
    await urun('kutu1', 'Deneme Kutu', 10_000, 'r601');
    await urun('kutu2', 'Deneme Kutu', 12_000, null);
    const kalem = (productId: string | null, name: string, nitelikOzeti: string | null = '', isService = false) => ({ productId, name, nitelikOzeti, isService });
    const liste = [kalem(urunler.kutu1!, 'Deneme Kutu'), kalem(urunler.kutu2!, 'Deneme Kutu'), kalem(null, 'Silinmiş Ürün', 'Gri'), kalem(urunler.kutu1!, 'Teslimat', null, true)];
    const ad = m.ad.satirAdlari(liste);
    expect(liste.map(ad)).toEqual(['Deneme Kutu [r601]', 'Deneme Kutu', cesitliAd('Silinmiş Ürün', 'Gri'), 'Teslimat']);
    // Karar listenin satışına bakmaz: adaşı satılmayan gün de aynı ad
    expect(m.ad.satirAdlari(liste.slice(0, 1))(liste[0]!)).toBe('Deneme Kutu [r601]');
  });

  it('kısa adı aynı iki ürün: biri satılsa da ikisi satılsa da stok koduyla (satışa kısa ad yazılır)', async () => {
    m.db.update(m.schema.businessDays).set({ date: '2026-08-03' }).where(eq(m.schema.businessDays.date, bugun)).run();
    const id = await gunAc();
    await urun('kupa1', 'Deneme Büyük Kupa', 10_000, 'r701', ['Krem'], 'K1');
    await urun('kupa2', 'Deneme Küçük Kupa', 10_000, 'r702', ['Krem'], 'K2');
    // Birinin adı, ötekinin kısa adıyla aynı
    await urun('fincan1', 'Deneme Fincan', 10_000, 'r703', ['Krem'], 'F1');
    await urun('fincan2', 'Deneme Küçük Fincan', 10_000, 'r704', ['Krem'], 'F2');
    for (const k of ['kupa1', 'kupa2']) await h.ok('patron', 'PATCH', `/admin/products/${urunler[k]}`, { shortName: 'Kupa' });
    await h.ok('patron', 'PATCH', `/admin/products/${urunler.fincan2}`, { shortName: 'Deneme Fincan' });
    const adlar = () => araRapor(id).topProducts.map((p) => p.name).sort();
    await ode(await sat([['kupa1', 1], ['fincan2', 1]]));
    expect(adlar()).toEqual(['Deneme Fincan · Krem [F2]', 'Kupa · Krem [K1]']);
    await ode(await sat([['kupa2', 1], ['fincan1', 1]]));
    expect(adlar()).toEqual(['Deneme Fincan · Krem [F1]', 'Deneme Fincan · Krem [F2]', 'Kupa · Krem [K1]', 'Kupa · Krem [K2]']);
    // Kısa adı sonradan yazılan ürün asıl adıyla da satılmıştı: adaşının adı o günden sonra da aynı kalır
    await h.ok('patron', 'PATCH', `/admin/products/${urunler.fincan1}`, { shortName: 'Fincan' });
    const eski = { productId: urunler.fincan2!, name: 'Deneme Fincan', nitelikOzeti: 'Krem', isService: false };
    expect(m.ad.satirAdlari([eski])(eski)).toBe('Deneme Fincan · Krem [F2]');
  });
});
