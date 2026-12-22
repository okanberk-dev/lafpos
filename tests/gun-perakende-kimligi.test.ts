import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { paraAyarla } from '@shared/money';
import type { OrderDTO } from '@shared/types';
import { vergiAyarla } from '@shared/vergi';
import { MAGAZA_PROFILI } from '../scripts/olcum/katalog';
import { type Harness, PINS, startApp } from './harness';

/**
 * Gün yükünde panelin perakende kimliği ve önceki gün iadelerinin bayt bütçesi (KP-22b, KP-20b'nin kasa payı, panel B-03;
 * docs/03-ENTEGRASYON.md §4 `lines[].perakendeId`, `iadeler`). Mağaza kasasında panelden gelen mağaza ürününün (`r<numara>`)
 * satırı `perakendeId` taşır; kasada açılmış ürünün satırında ve kafe kasasında alan yoktur (Türkiye'nin gövdesi altın
 * dosyayla da bağlı: tests/lafmaliyet-gun.test.ts). `iadeler.docs` gövde bütçesini (`GUN_GOVDE_BAYT`) aşarsa sondan
 * kısalır; `count`, toplamlar, yollar ve KDV tam kalır, panelin kısa liste kuralı (liste sayıdan kısaysa Σ belge ≤ toplam)
 * tutar
 */

interface Satir {
  posName: string;
  siteMenuId: string | null;
  slot: string | null;
  qty: number;
  revenue: number;
  gross: number;
  isService: boolean;
  isAddon: boolean;
  saleItemId?: string;
  perakendeId?: number;
  listPrices?: { price: number; qty: number }[];
}
interface IadeBelgesi {
  no: string;
  at: string;
  originalDate: string;
  originalZNo: number | null;
  reason: string;
  late: boolean;
  total: number;
  lines: { name: string; qty: number; amount: number; restock: boolean }[];
}
interface Iadeler {
  count: number;
  total: number;
  cash: number;
  payments: { name: string; zField: string; kind: string; channel: string | null; count: number; amount: number }[];
  vat: { rate: number; code?: string; base: number; vat: number }[];
  docs: IadeBelgesi[];
}
interface Govde {
  lines: Satir[];
  ikram: Record<string, unknown>[];
  iptal: Record<string, unknown>[];
  iadeler?: Iadeler;
}

const bayt = (v: unknown) => Buffer.byteLength(JSON.stringify(v), 'utf8');

// Sunucu modülleri geçici veritabanı ayarlandıktan sonra yüklenir (tests/harness.ts): saf testler de bundan sonra
let h: Harness;
let mod: {
  db: typeof import('../server/db/client').db;
  schema: typeof import('../server/db/client').schema;
  lm: typeof import('../server/sync/lafmaliyet');
  GUN_GOVDE_BAYT: number;
};
beforeAll(async () => {
  h = await startApp();
  const client = await import('../server/db/client');
  mod = { db: client.db, schema: client.schema, lm: await import('../server/sync/lafmaliyet'), GUN_GOVDE_BAYT: (await import('../server/sync/yerel-urunler')).GUN_GOVDE_BAYT };
}, 60_000);
afterAll(() => {
  paraAyarla(null);
  vergiAyarla(null);
  h?.cleanup();
});

/**
 * Panelin iade bloğu denetiminin kopyası (Asil yönetim paneli src/lib/asilpos/day.ts `iadeTutarsizligi`): Σ yol = toplam,
 * nakit = nakit yolların toplamı, liste sayıdan uzun olamaz, liste tamsa Σ belge = toplam, kesikse Σ belge ≤ toplam
 */
function iadeTutarsizligi(b: Iadeler): string | null {
  const kurus = (v: number) => Math.round(v * 100);
  const k = (xs: readonly number[]) => xs.reduce((a, v) => a + kurus(v), 0);
  const total = kurus(b.total);
  if (k(b.payments.map((p) => p.amount)) !== total) return 'payments';
  if (k(b.payments.filter((p) => p.zField === 'cash').map((p) => p.amount)) !== kurus(b.cash)) return 'cash';
  const docs = k(b.docs.map((d) => d.total));
  if (b.docs.length > b.count) return 'count';
  const cut = b.docs.length < b.count;
  if (cut ? docs > total : docs !== total) return 'docs';
  return null;
}

describe('iade belgelerinin bayt bütçesi (server/sync/lafmaliyet.ts iadeBelgeleriniSigdir)', () => {
  type Ornek = { z: { zTotal: number }; dolgu: string; iadeler?: { count: number; total: number; docs: { no: string; total: number; lines: { name: string }[] }[] } };
  const ornek = (belge: number, dolgu = 2000): Ornek => ({
    z: { zTotal: 1 },
    dolgu: 'x'.repeat(dolgu),
    iadeler: { count: belge, total: belge * 10, docs: Array.from({ length: belge }, (_, i) => ({ no: `R-${String(i + 1).padStart(6, '0')}`, total: 10, lines: [{ name: `Ürün ${i + 1}` }] })) },
  });

  it('bütçeye sığan gövde aynen döner; bloğu olmayan gövde ölçülmeden döner', () => {
    const { iadeBelgeleriniSigdir } = mod.lm;
    const g = ornek(5);
    const once = JSON.stringify(g);
    expect(iadeBelgeleriniSigdir(g, bayt(g))).toBe(g);
    expect(JSON.stringify(g)).toBe(once);
    // Kafe gövdesinde blok hiç yok (bütçenin çok altında olmasa da dokunulmaz)
    const kafe: { z: { zTotal: number }; lines: never[]; iadeler?: Ornek['iadeler'] } = { z: { zTotal: 1 }, lines: [] };
    expect(iadeBelgeleriniSigdir(kafe, 10)).toBe(kafe);
    expect(kafe).toEqual({ z: { zTotal: 1 }, lines: [] });
  });

  it('aşan gövdede belgeler sondan atılır: kalan liste en uzun sığan ön ek; sayı ve toplam yerinde', () => {
    const { iadeBelgeleriniSigdir } = mod.lm;
    const tam = ornek(40);
    const tamBayt = bayt(tam);
    for (const butce of [tamBayt - 1, tamBayt - 100, Math.floor(tamBayt * 0.7), bayt({ ...tam, iadeler: { ...tam.iadeler!, docs: [tam.iadeler!.docs[0]] } })]) {
      const g = ornek(40);
      iadeBelgeleriniSigdir(g, butce);
      const kalan = g.iadeler!.docs.length;
      expect(bayt(g), String(butce)).toBeLessThanOrEqual(butce);
      expect(kalan, String(butce)).toBeLessThan(40);
      expect(kalan, String(butce)).toBeGreaterThan(0);
      // Bir belge daha sığmazdı
      expect(bayt({ ...g, iadeler: { ...g.iadeler!, docs: tam.iadeler!.docs.slice(0, kalan + 1) } }), String(butce)).toBeGreaterThan(butce);
      expect(g.iadeler!.docs).toEqual(tam.iadeler!.docs.slice(0, kalan));
      expect([g.iadeler!.count, g.iadeler!.total]).toEqual([40, 400]);
    }
    // Belgelerden başkası bütçeyi aşıyorsa liste boşalır (blok ve sayı kalır)
    const g = ornek(10, 5000);
    iadeBelgeleriniSigdir(g, 4000);
    expect(g.iadeler).toMatchObject({ count: 10, total: 100, docs: [] });
  });
});

describe('kasa sunucusu: gün yükünde perakende kimliği ve iade bütçesi', () => {
  let magazaGunu = '';
  let nakitId = '';

  const kategori = () => mod.db.select().from(mod.schema.categories).all().find((c) => !c.extSource)!.id;
  const urunEkle = async (name: string, price: number, kdvRate: number) => (await h.ok<{ id: string }>('patron', 'POST', '/admin/products', { categoryId: kategori(), name, price, kdvRate })).id;
  /** Panelin ürünü gibi: menü eşitlemesi panelden gelen ürünü `extSource: 'panel'` ve kalemin kimliğiyle yazar */
  const panelden = (id: string, extId: string) => mod.db.update(mod.schema.products).set({ extSource: 'panel', extId }).where(eq(mod.schema.products.id, id)).run();
  const sat = async (ids: string[]) => {
    const o = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah' });
    return h.ok<OrderDTO>('kasa', 'POST', `/orders/${o.id}/items`, { items: ids.map((productId) => ({ productId, qty: 1 })) });
  };
  const ode = (o: OrderDTO) => h.ok('kasa', 'POST', `/orders/${o.id}/payments`, { methodId: nakitId, amount: o.total - o.paid });
  const govdesi = (dayId: string) => mod.lm.buildDayPayload(dayId) as unknown as Govde;

  it('kafe kasası (profil yok): panelin r<numara> kimlikli ürünü olsa da satırda perakendeId yok', async () => {
    nakitId = mod.db.select().from(mod.schema.paymentMethods).all().find((m) => m.kind === 'nakit')!.id;
    const gun = (await h.ok<{ id: string }>('kasa', 'POST', '/cash/day/open', { openingCash: 10000, reason: 'Test' })).id;
    const kilif = await urunEkle('Yastık kılıfı', 50000, 10);
    panelden(kilif, 'r900');
    await ode(await sat([kilif, kilif]));
    const g = govdesi(gun);
    expect(g.lines.find((l) => l.posName === 'YASTIK KILIFI')).toEqual({ posName: 'YASTIK KILIFI', siteMenuId: null, slot: null, qty: 2, revenue: 1000, gross: 1000, isService: false, isAddon: false, listPrices: [{ price: 500, qty: 2 }] });
    expect(JSON.stringify(g)).not.toContain('perakendeId');
    await h.ok('mudur', 'POST', '/cash/day/close', { countedCash: null });
    // Bir tarihe tek Z: kafe günü geçmişe alınır, mağaza günü bugün açılır
    mod.db.update(mod.schema.businessDays).set({ date: '2026-08-01' }).where(eq(mod.schema.businessDays.id, gun)).run();
  });

  it('mağaza kasası: panelden gelen mağaza ürününün satırında perakendeId; kasada açılmış üründe yok; aynı adlılar ayrı satır', async () => {
    const { profilHaber } = await import('../server/sync/panel-profil');
    expect(['uygulandi', 'ayni']).toContain(profilHaber(MAGAZA_PROFILI));
    for (const [who, pin] of Object.entries(PINS)) await h.login(who, pin).catch(() => undefined);
    magazaGunu = (await h.ok<{ id: string }>('kasa', 'POST', '/cash/day/open', { openingCash: 0, reason: 'Test' })).id;
    const nevresim = await urunEkle('Duvet Cover Set Beige King', 189_000, 16);
    panelden(nevresim, 'r184');
    const yastik = await urunEkle('Cotton Pillow', 52_600, 16);
    panelden(yastik, 'r2147483647');
    const paket = await urunEkle('Gift Wrap', 20_000, 16);
    // Aynı POS adlı iki ürün (biri panelden, biri kasada açılmış): iki satır, panelinki kimliğiyle (tests/cesit-satirlari.test.ts)
    const kupaYerel = await urunEkle('Mug Blue', 50_000, 16);
    const kupaPanel = await urunEkle('Mug Blue', 50_000, 16);
    panelden(kupaPanel, 'r186');
    await ode(await sat([nevresim, nevresim, yastik, paket, kupaYerel, kupaPanel]));
    const g = govdesi(magazaGunu);
    const satir = (ad: string) => g.lines.find((l) => l.posName === ad)!;
    expect(satir('DUVET COVER SET BEIGE KING')).toEqual({ posName: 'DUVET COVER SET BEIGE KING', siteMenuId: null, slot: null, qty: 2, revenue: 3780, gross: 3780, isService: false, isAddon: false, perakendeId: 184, listPrices: [{ price: 1890, qty: 2 }] });
    // Alan satış kaleminin kimliğinin yerinde, liste fiyatlarından önce; perakende satırı `saleItemId` taşımaz
    expect(Object.keys(satir('DUVET COVER SET BEIGE KING'))).toEqual(['posName', 'siteMenuId', 'slot', 'qty', 'revenue', 'gross', 'isService', 'isAddon', 'perakendeId', 'listPrices']);
    expect(satir('COTTON PILLOW')).toMatchObject({ qty: 1, perakendeId: 2_147_483_647 });
    expect(satir('GIFT WRAP')).toMatchObject({ qty: 1 });
    expect(satir('GIFT WRAP')).not.toHaveProperty('perakendeId');
    expect(satir('MUG BLUE')).toMatchObject({ qty: 1 });
    expect(satir('MUG BLUE')).not.toHaveProperty('perakendeId');
    expect(satir('MUG BLUE [r186]')).toMatchObject({ qty: 1, perakendeId: 186 });
    expect(g.lines.every((l) => !('saleItemId' in l))).toBe(true);
    // Panelin kuralı: günde bir ada bir satır
    expect(new Set(g.lines.map((l) => l.posName)).size).toBe(g.lines.length);
    // Kimlik yalnız satış satırında (ikram ve iptal bu sürümde taşımaz)
    expect(JSON.stringify([g.ikram, g.iptal])).not.toContain('perakendeId');
    await h.ok('mudur', 'POST', '/cash/day/close', { countedCash: null });
  });

  it('2.000 iade belgeli günde gövde bütçeyi aşmaz: belgeler sondan kısalır, sayı, toplamlar, yollar ve KDV tam; panelin kısa liste kuralı tutar', async () => {
    const { db, schema } = mod;
    const gun = db.select().from(schema.businessDays).where(eq(schema.businessDays.id, magazaGunu)).get()!;
    expect(gun.summary).toBeTruthy();
    const BELGE = 2000;
    const tutar = 189_000;
    const toplam = BELGE * tutar;
    const matrah = Math.round(toplam / 1.16);
    const an0 = Date.parse('2026-12-16T09:00:00.000Z');
    const blok = (n: number) => ({
      count: n,
      total: n * tutar,
      cash: n * tutar,
      payments: [{ methodId: nakitId, name: 'Cash', zField: 'cash' as const, kind: 'nakit', channel: null, count: n, amount: n * tutar }],
      kdv: [{ rate: 16, code: 'B', gross: n * tutar, base: Math.round((n * tutar) / 1.16), kdv: n * tutar - Math.round((n * tutar) / 1.16) }],
      docs: Array.from({ length: n }, (_, i) => ({
        id: `iade-${i + 1}`,
        no: i + 1,
        at: an0 + i * 60_000,
        orderNo: 100 + i,
        originalDate: '2026-12-10',
        originalZNo: 4,
        reason: 'beden',
        late: false,
        total: tutar,
        lines: [{ name: 'Duvet Cover Set Beige King 200x220', qty: 1, amount: tutar, restock: true }],
      })),
    });
    const yaz = (n: number) => db.update(schema.businessDays).set({ summary: { ...gun.summary!, oncekiGunIadeleri: blok(n) } }).where(eq(schema.businessDays.id, gun.id)).run();

    // Az belgeli gün: liste tam gider (bugünkü gibi)
    yaz(3);
    expect(govdesi(gun.id).iadeler!.docs.map((d) => d.no)).toEqual(['R-000001', 'R-000002', 'R-000003']);

    yaz(BELGE);
    const g = govdesi(gun.id);
    const b = g.iadeler!;
    expect(bayt(g)).toBeLessThanOrEqual(mod.GUN_GOVDE_BAYT);
    expect(b).toMatchObject({ count: BELGE, total: toplam / 100, cash: toplam / 100 });
    expect(b.payments).toEqual([{ name: 'Cash', zField: 'cash', kind: 'nakit', channel: null, count: BELGE, amount: toplam / 100 }]);
    expect(b.vat).toEqual([{ rate: 16, code: 'B', base: Math.round(matrah / 100), vat: toplam / 100 - Math.round(matrah / 100) }]);
    // Sondan kısaldı: kalan ilk belgeler sırasıyla, bir belge daha sığmazdı
    const kalan = b.docs.length;
    expect(kalan).toBeGreaterThan(100);
    expect(kalan).toBeLessThan(BELGE);
    expect(b.docs.map((d) => d.no)).toEqual(Array.from({ length: kalan }, (_, i) => `R-${String(i + 1).padStart(6, '0')}`));
    const sonraki: IadeBelgesi = { ...b.docs[0]!, no: `R-${String(kalan + 1).padStart(6, '0')}`, at: new Date(an0 + kalan * 60_000).toISOString() };
    expect(bayt(g) + 1 + bayt(sonraki)).toBeGreaterThan(mod.GUN_GOVDE_BAYT);
    // Panelin bloğu okuyabildiği: denklemler tutar, liste kesik (Σ belge ≤ toplam)
    expect(iadeTutarsizligi(b)).toBeNull();
    expect(b.docs.reduce((a, d) => a + d.total, 0)).toBeLessThan(b.total);
  });
});
