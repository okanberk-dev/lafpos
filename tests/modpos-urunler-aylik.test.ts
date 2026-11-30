import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { HISTORY_MAX_MONTHS, type HistoryDay, type HistoryMonthProducts, type HistoryProducts, historyProductsBlock, historyReport, mergeHistory, readHistoryStore, validMonthProducts, validMonths, validPushedMonth } from '@shared/gecmis';
import { REDIS_ONEKI } from '@shared/eski-adlar';
import { addDays } from '@shared/time';
import { upstashCommand } from './fake-upstash';
import { type Harness, startApp } from './harness';

/**
 * Sahibin isteği (30 Kasım 2026): "ModPOS'tan alınan verileri AsilPOS'a ürün ürün detaylı döküm şeklinde mutlaka gir".
 * Uzaktan › Raporlar › Ürünler'de Tuzla için "Bu ay" ya da "Geçen ay" seçilince ModPOS ürünleri görünmüyordu: dönem
 * listesi tek blok (9 Temmuz – 28 Kasım), seçilen ay onu kısmen kapsıyordu. Panel artık listeyi ay ay da verir
 * (`urunlerAylik`, docs/03-ENTEGRASYON.md §4.5); kasa saklar, kendi Raporlar'ında ve Uzaktan'da aynı kuralla gösterir
 * (shared/gecmis.ts `historyProductsBlock`). Tuzla: ModPOS 9 Temmuz – 28 Kasım, AsilPOS 29 Kasım'dan.
 */

const AYLAR: { ay: string; from: string; to: string; ad: string }[] = [
  { ay: '2026-07', from: '2026-07-09', to: '2026-07-31', ad: 'TEMMUZ' },
  { ay: '2026-08', from: '2026-08-01', to: '2026-08-31', ad: 'AĞUSTOS' },
  { ay: '2026-09', from: '2026-09-01', to: '2026-09-30', ad: 'EYLÜL' },
  { ay: '2026-10', from: '2026-10-01', to: '2026-10-31', ad: 'EKİM' },
  { ay: '2026-11', from: '2026-11-01', to: '2026-11-28', ad: 'KASIM' },
];
/** Panelin bir ayının satırları (TL): ortak ürünler ve aya özgü bir ürün */
const panelRows = (i: number) => [
  { ad: 'LATTE', boy: 'M', adet: 100 + i, tutar: (100 + i) * 150 },
  { ad: 'LATTE', boy: 'L', adet: 50 + i, tutar: (50 + i) * 170 },
  { ad: 'AMERICANO', boy: null, adet: 30, tutar: 30 * 120 },
  { ad: `${AYLAR[i]!.ad} ÖZEL`, boy: null, adet: 10, tutar: 10 * 200 },
];
/** Kasada saklanan biçim (kuruş, boy boşsa '') */
const kasaRows = (i: number): HistoryProducts['rows'] => panelRows(i).map((r) => [r.ad, r.boy ?? '', r.adet, r.tutar * 100]);
const month = (i: number, over: Partial<HistoryMonthProducts> = {}): HistoryMonthProducts => ({ ay: AYLAR[i]!.ay, from: AYLAR[i]!.from, to: AYLAR[i]!.to, tam: true, rows: kasaRows(i), ...over });
const MONTHS = AYLAR.map((_, i) => month(i));
/** Dönem bloğu (eski alan): ayların toplamı, 9 Temmuz – 28 Kasım */
const PERIOD: HistoryProducts = {
  from: '2026-07-09',
  to: '2026-11-28',
  rows: (() => {
    const sum = new Map<string, [string, string, number, number]>();
    for (const m of MONTHS)
      for (const [n, s, q, a] of m.rows) {
        const r = sum.get(`${n}|${s}`) ?? [n, s, 0, 0];
        r[2] += q;
        r[3] += a;
        sum.set(`${n}|${s}`, r);
      }
    return [...sum.values()];
  })(),
};
const amountOf = (i: number) => kasaRows(i).reduce((a, r) => a + r[3], 0);
const qtyOf = (i: number) => kasaRows(i).reduce((a, r) => a + r[2], 0);
const EKIM = { from: '2026-10-01', to: '2026-10-31' };
const KASIM = { from: '2026-11-01', to: '2026-11-30' };

describe('ay listeleri: biçim ve saklama', () => {
  it('bozuk ay tek başına düşer; aralık ayın dışına taşamaz; aynı ay bir kez; aya göre sıralı', () => {
    expect(validMonthProducts(MONTHS[3])).toEqual(MONTHS[3]);
    expect(validMonthProducts({ ...MONTHS[3], ay: '2026-13' })).toBeNull();
    expect(validMonthProducts({ ...MONTHS[3], to: '2026-11-01' })).toBeNull();
    expect(validMonthProducts({ ...MONTHS[3], tam: 'evet' })).toBeNull();
    expect(validMonthProducts({ ...MONTHS[3], rows: [] })).toBeNull();
    expect(validMonthProducts({ ...MONTHS[3], rows: [['LATTE', 'M', -1, 100]] })).toBeNull();
    const list = validMonths([MONTHS[4], { ay: 'bozuk' }, MONTHS[3], { ...MONTHS[3], tam: false }, null]);
    expect(list).toEqual([MONTHS[3], MONTHS[4]]);
    expect(validMonths('bozuk')).toEqual([]);
  });

  it('boyut sınırı: en yeni 14 ay saklanır', () => {
    const many = Array.from({ length: 20 }, (_, i) => {
      const ay = `${2025 + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`;
      return { ay, from: `${ay}-01`, to: `${ay}-28`, tam: true, rows: kasaRows(0) };
    });
    const kept = validMonths(many);
    expect(kept).toHaveLength(HISTORY_MAX_MONTHS);
    expect(kept[0]!.ay).toBe('2025-07');
    expect(kept.at(-1)!.ay).toBe('2026-08');
  });

  it('saklanan kayıt ay listelerini okur; eski kayıt (alan yok) aynen; birleşmede lafmaliyet\'inki geçer', () => {
    const gunler: HistoryDay[] = [{ date: '2026-11-01', ciro: 100, adisyon: 1, closes: [], pay: [] }];
    expect(readHistoryStore(JSON.stringify({ v: 1, kaynak: 'ModPOS', at: 1, gunler, urunler: PERIOD, urunlerAylik: [MONTHS[3], { ay: 'x' }] }))).toEqual({ v: 1, kaynak: 'ModPOS', at: 1, gunler, urunler: PERIOD, urunlerAylik: [MONTHS[3]] });
    expect(readHistoryStore(JSON.stringify({ v: 1, kaynak: 'ModPOS', at: 1, gunler, urunler: PERIOD }))).toEqual({ v: 1, kaynak: 'ModPOS', at: 1, gunler, urunler: PERIOD });
    expect(mergeHistory({ kaynak: 'Önceki kasa programı', at: 1, gunler }, { kaynak: 'ModPOS', at: 2, gunler, urunlerAylik: MONTHS })).toMatchObject({ urunlerAylik: MONTHS });
    expect(mergeHistory({ kaynak: 'Önceki kasa programı', at: 1, gunler }, { kaynak: 'ModPOS', at: 2, gunler })).not.toHaveProperty('urunlerAylik');
  });
});

describe('Raporlar › Ürünler kuralı (historyProductsBlock; kasa ve Uzaktan aynı)', () => {
  it('"Geçen ay" (Ekim, tam ModPOS ayı): Ekim satırları ürün ürün, adet ve tutarla', () => {
    const b = historyProductsBlock('ModPOS', EKIM, { block: PERIOD, shown: 'kismi' }, MONTHS)!;
    expect(b).toMatchObject({ kaynak: 'ModPOS', covered: true, from: '2026-10-01', to: '2026-10-31', qty: qtyOf(3), amount: amountOf(3), aylar: [{ ay: '2026-10', from: '2026-10-01', to: '2026-10-31', tam: true }] });
    expect(b).not.toHaveProperty('eksik');
    if (!b.covered) throw new Error('blok bekleniyordu');
    expect(b.rows).toEqual([
      { name: 'LATTE', size: 'M', qty: 103, amount: 103 * 15000 },
      { name: 'LATTE', size: 'L', qty: 53, amount: 53 * 17000 },
      { name: 'AMERICANO', size: '', qty: 30, amount: 360000 },
      { name: 'EKİM ÖZEL', size: '', qty: 10, amount: 200000 },
    ]);
  });

  it('"Bu ay" (1-30 Kasım, geçiş ayı): ModPOS bloğu 1-28 Kasım aralığın içinde, gösterilir', () => {
    const b = historyProductsBlock('ModPOS', KASIM, { block: PERIOD, shown: 'kismi' }, MONTHS)!;
    expect(b).toMatchObject({ covered: true, from: '2026-11-01', to: '2026-11-28', amount: amountOf(4), aylar: [{ ay: '2026-11', tam: true }] });
  });

  it('birden çok ay: kapsanan aylar (ad, boy) bazında toplanır; kesintisiz bütün aylar dönem bloğunun toplamını verir', () => {
    const b = historyProductsBlock('ModPOS', { from: '2026-09-01', to: '2026-10-31' }, null, MONTHS)!;
    if (!b.covered) throw new Error('blok bekleniyordu');
    expect(b.aylar!.map((m) => m.ay)).toEqual(['2026-09', '2026-10']);
    expect(b.rows.find((r) => r.name === 'LATTE' && r.size === 'M')).toEqual({ name: 'LATTE', size: 'M', qty: 102 + 103, amount: (102 + 103) * 15000 });
    expect(b.rows.filter((r) => r.name.endsWith('ÖZEL')).map((r) => r.name)).toEqual(['EYLÜL ÖZEL', 'EKİM ÖZEL']);
    expect(b.amount).toBe(amountOf(2) + amountOf(3));
    const all = historyProductsBlock('ModPOS', { from: '2026-07-01', to: '2026-11-30' }, null, MONTHS)!;
    const period = historyProductsBlock('ModPOS', { from: '2026-07-01', to: '2026-11-30' }, { block: PERIOD, shown: 'tam' }, null)!;
    expect(all).toMatchObject({ amount: period.covered && period.amount, qty: period.covered && period.qty, from: '2026-07-09', to: '2026-11-28' });
  });

  it('kısmen kesişen ay: yanlış (kısmi) rakam yok, ay için not; kapsanan ay yine gösterilir', () => {
    const part = historyProductsBlock('ModPOS', { from: '2026-11-24', to: '2026-11-30' }, { block: PERIOD, shown: 'kismi' }, MONTHS)!;
    expect(part).toEqual({ kaynak: 'ModPOS', from: '2026-11-01', to: '2026-11-28', covered: false, eksik: [{ ay: '2026-11', from: '2026-11-01', to: '2026-11-28', neden: 'aralik' }] });
    const mixed = historyProductsBlock('ModPOS', { from: '2026-09-15', to: '2026-11-30' }, null, MONTHS)!;
    expect(mixed).toMatchObject({ covered: true, aylar: [{ ay: '2026-10' }, { ay: '2026-11' }], eksik: [{ ay: '2026-09', neden: 'aralik' }], amount: amountOf(3) + amountOf(4) });
    // Ayın bir günü raporda AsilPOS günüyle değiştiyse (ok: false) o ay gösterilmez: o günü iki kez sayardı
    const clash = historyProductsBlock('ModPOS', EKIM, null, MONTHS.map((m) => (m.ay === '2026-10' ? { ...m, ok: false } : m)))!;
    expect(clash).toMatchObject({ covered: false, eksik: [{ ay: '2026-10', neden: 'cakisma' }] });
    expect(clash).not.toHaveProperty('rows');
    // Aralık hiçbir ayla kesişmiyorsa blok yok
    expect(historyProductsBlock('ModPOS', { from: '2026-11-29', to: '2026-11-30' }, null, MONTHS)).toBeNull();
  });

  it('listesi ayın ModPOS günlerinin hepsini kapsamayan ay (tam: false) gösterilir, işaretiyle', () => {
    const short = MONTHS.map((m) => (m.ay === '2026-11' ? { ...m, to: '2026-11-20', tam: false } : m));
    expect(historyProductsBlock('ModPOS', KASIM, null, short)).toMatchObject({ covered: true, aylar: [{ ay: '2026-11', to: '2026-11-20', tam: false }] });
  });

  it('aralık yalnız ay listelerinin kapsamadığı ModPOS günlerine düşerse dönem bloğunun kuralı (not), sessiz kalmaz', () => {
    // Kasım listesi 20 Kasım'da biter (tam: false), ModPOS günleri 28 Kasım'a dek; 29 Kasım'da "Son 7 gün" (23-29 Kasım)
    const short = MONTHS.map((m) => (m.ay === '2026-11' ? { ...m, to: '2026-11-20', tam: false } : m));
    const week = { from: '2026-11-23', to: '2026-11-29' };
    expect(historyProductsBlock('ModPOS', week, { block: PERIOD, shown: 'kismi' }, short)).toEqual({ kaynak: 'ModPOS', from: '2026-07-09', to: '2026-11-28', covered: false });
    // Eski panelle (ay listesi yok) aynı sonuç
    expect(historyProductsBlock('ModPOS', week, { block: PERIOD, shown: 'kismi' }, short)).toEqual(historyProductsBlock('ModPOS', week, { block: PERIOD, shown: 'kismi' }, null));
    // Arada listesi olmayan ay (Ağustos boş): o ayı seçen aralıkta da not
    const noAug = MONTHS.filter((m) => m.ay !== '2026-08');
    expect(historyProductsBlock('ModPOS', { from: '2026-08-01', to: '2026-08-31' }, { block: PERIOD, shown: 'kismi' }, noAug)).toEqual({ kaynak: 'ModPOS', from: '2026-07-09', to: '2026-11-28', covered: false });
    // Dönem bloğu da yoksa blok yok
    expect(historyProductsBlock('ModPOS', week, null, short)).toBeNull();
  });

  it('eski panel (ay listesi yok): dönem bloğunun bugünkü kuralı aynen', () => {
    expect(historyProductsBlock('ModPOS', EKIM, { block: PERIOD, shown: 'kismi' }, undefined)).toEqual({ kaynak: 'ModPOS', from: '2026-07-09', to: '2026-11-28', covered: false });
    expect(historyProductsBlock('ModPOS', EKIM, { block: PERIOD, shown: 'kismi' }, [])).toEqual({ kaynak: 'ModPOS', from: '2026-07-09', to: '2026-11-28', covered: false });
    expect(historyProductsBlock('ModPOS', { from: '2026-07-01', to: '2026-11-30' }, { block: PERIOD, shown: 'tam' }, null)).toMatchObject({ covered: true, from: '2026-07-09', to: '2026-11-28' });
    expect(historyProductsBlock('ModPOS', EKIM, null, null)).toBeNull();
  });
});

describe('Uzaktan\'a giden ay işareti: biçim ve boyut', () => {
  it('işaretin biçimi: ay, ayın içindeki aralık, gün sayısı 1-31; satırlıysa ay listesinin biçimi', () => {
    expect(validPushedMonth({ ay: '2026-10', from: '2026-10-01', to: '2026-10-31', tam: true, n: 31 })).toBe(true);
    expect(validPushedMonth({ ay: '2026-10', from: '2026-10-01', to: '2026-10-31', tam: true, n: 31, rows: kasaRows(3) })).toBe(true);
    expect(validPushedMonth({ ay: '2026-10', from: '2026-10-01', to: '2026-11-01', tam: true, n: 31 })).toBe(false);
    expect(validPushedMonth({ ay: '2026-10', from: '2026-10-01', to: '2026-10-31', tam: true, n: 0 })).toBe(false);
    expect(validPushedMonth({ ay: '2026-10', from: '2026-10-01', to: '2026-10-31', n: 31 })).toBe(false);
    expect(validPushedMonth({ ay: '2026-10', from: '2026-10-01', to: '2026-10-31', tam: true, n: 31, rows: 'bozuk' })).toBe(false);
  });
});

/** Kasa ve Uzaktan uçtan uca: Tuzla, bugün 30 Kasım 2026 (14:00), ModPOS 9 Temmuz – 28 Kasım, AsilPOS 29 Kasım */
describe('Tuzla Temmuz–Kasım: kasa ay listelerini saklar, Raporlar ve Uzaktan aynı sonucu verir', () => {
  const CLOUD = 'https://aylik-uzak.test';
  const LADMIN = 'https://aylik-panel.test';
  const SECRET = 'a'.repeat(40);
  const SYNC = 'y'.repeat(40);
  const PASSWORD = 'aylik-kasa-parola-1';
  const NOW = Date.parse('2026-11-30T14:00:00+03:00');
  const store = new Map<string, string>();
  let h: Harness;
  let answer: () => unknown;
  let pullAt = NOW;

  /** ModPOS günleri: 9 Temmuz – 28 Kasım, gün başına 1.000 TL, 10 fiş */
  const dates: string[] = [];
  for (let d = '2026-07-09'; d <= '2026-11-28'; d = addDays(d, 1)) dates.push(d);
  const body = (over: Record<string, unknown> = {}) => ({
    version: 1,
    now: new Date(NOW).toISOString(),
    sube: 'tuzla',
    switchDay: '2026-11-29',
    days: dates.map((date) => ({ date, ciro: 1000, kart: 600, nakit: 400, yemek: 0, online: 0, diger: 0, indirim: 0, odenmez: 0, ikram: 0, fis: 10, zNo: null })),
    urunler: { from: PERIOD.from, to: PERIOD.to, rows: PERIOD.rows.map(([ad, boy, adet, tutar]) => ({ ad, boy: boy || null, adet, tutar: tutar / 100 })) },
    urunlerAylik: AYLAR.map((m, i) => ({ ay: m.ay, from: m.from, to: m.to, tam: true, rows: panelRows(i) })),
    ...over,
  });

  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    h = await startApp({}, { branch: 'tuzla' });
    const { env } = await import('../server/env');
    Object.assign(env, { cloudUrl: CLOUD, cloudSecret: SECRET, merkezUrl: '', lafmaliyetUrl: LADMIN, lafmaliyetToken: SYNC });
    Object.assign(process.env, { ASILPOS_CLOUD_SECRET: SECRET, ASILPOS_UZAKTAN_PAROLA: PASSWORD, ASILPOS_UZAKTAN_PAROLA_GEREKLI: '1', KV_REST_API_URL: 'https://redis.test', KV_REST_API_TOKEN: 't', ASILPOS_UZAKTAN_DEMO: '0' });
    delete process.env.ASILPOS_UYE_EPOSTA;
    answer = () => body();
    const realFetch = globalThis.fetch;
    vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input instanceof Request ? input.url : input);
      if (url === 'https://redis.test') return new Response(JSON.stringify({ result: upstashCommand(store, JSON.parse(String(init!.body)) as string[]) }));
      const origin = new URL(url).origin;
      if (origin === new URL(LADMIN).origin) return Response.json(answer());
      if (origin === new URL(CLOUD).origin) {
        const { GET, POST } = await import('../api/uzaktan');
        const path = new URL(url).pathname.replace(/^\/api\//, '');
        const req = new Request(`${CLOUD}/api/uzaktan?yol=${path}`, { method: init?.method ?? 'GET', body: init?.body as string | undefined, headers: init?.headers as Record<string, string> });
        return (init?.method ?? 'GET') === 'POST' ? POST(req) : GET(req);
      }
      return realFetch(input, init);
    });
    // AsilPOS'un 29 Kasım'ı (gerçek iş günü): 2 LATTE M, 300 TL
    const { db, schema } = await import('../server/db/client');
    const { updateSettings } = await import('../server/lib/settings');
    updateSettings({ demoMode: false, okcProvider: 'kapali', liveSince: Date.parse('2026-11-29T08:00:00+03:00') });
    const at = (hh: number) => Date.parse(`2026-11-29T${String(hh).padStart(2, '0')}:00:00+03:00`);
    const method = db.select().from(schema.paymentMethods).all()[0]!;
    db.insert(schema.businessDays).values({ id: 'asil-29', date: '2026-11-29', zNo: 1, trainingDay: false, openedAt: at(9), closedAt: at(23), openingCash: 0 }).run();
    db.insert(schema.orders)
      .values({ id: 'asil-a1', dayId: 'asil-29', no: 1, type: 'tezgah', status: 'kapali', source: 'pos', openedAt: at(10), closedAt: at(11), updatedAt: at(11), total: 30000, paid: 30000, totals: { gross: 30000, lineDiscounts: 0, orderDiscount: 0, complimentary: 0, service: 0, total: 30000, lineNet: { 'asil-k1': 30000 }, kdv: [] } as never })
      .run();
    db.insert(schema.orderItems).values({ id: 'asil-k1', orderId: 'asil-a1', name: 'LATTE', size: 'M', qty: 2, unitPrice: 15000, basePrice: 15000, kdvRate: 10, sentAt: at(10), createdAt: at(10), stationId: 'bar' }).run();
    db.insert(schema.payments).values({ id: 'asil-o1', orderId: 'asil-a1', dayId: 'asil-29', methodId: method.id, methodName: method.name, zField: method.zField, amount: 30000, createdAt: at(11) }).run();
  });
  afterAll(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
    h.cleanup();
  });

  async function pull() {
    const { pullModposNow } = await import('../server/sync/modpos');
    pullAt += 6 * 60_000;
    return pullModposNow({ id: null }, pullAt);
  }
  async function remote<T = any>(path: string): Promise<T> {
    const { GET, POST } = await import('../api/uzaktan');
    const { token } = (await (await POST(new Request(`${CLOUD}/api/uzaktan?yol=uzaktan/giris`, { method: 'POST', body: JSON.stringify({ parola: PASSWORD }), headers: { 'x-forwarded-for': '5.5.5.5' } }))).json()) as { token: string };
    const [p, q = ''] = path.split('?');
    const res = await GET(new Request(`${CLOUD}/api/uzaktan?yol=${p}${q ? `&${q}` : ''}`, { headers: { authorization: `Bearer ${token}`, 'x-laf-dukkan': 'default' } }));
    expect(res.status).toBe(200);
    return (await res.json()) as T;
  }
  const products = (r: { from: string; to: string }) => h.ok<any>('patron', 'GET', `/reports/products?from=${r.from}&to=${r.to}`);

  it('eski panel (urunlerAylik yok): bugünkü davranış, "Geçen ay" dönem bloğunu kısmen kapsar, yalnız not', async () => {
    answer = () => {
      const b = body() as Record<string, unknown>;
      delete b.urunlerAylik;
      return b;
    };
    expect(await pull()).toMatchObject({ days: dates.length, products: 8, productMonths: 0 });
    const { modposState } = await import('../server/sync/modpos');
    expect(modposState()).not.toHaveProperty('urunlerAylik');
    expect((await products(EKIM)).history).toEqual({ kaynak: 'ModPOS', from: '2026-07-09', to: '2026-11-28', covered: false });
    expect((await products({ from: '2026-07-01', to: '2026-11-30' })).history).toMatchObject({ covered: true, amount: PERIOD.rows.reduce((a, r) => a + r[3], 0) });
  });

  it('kasa urunlerAylik\'i okur ve saklar (kuruş, boş boy); bozuk ay bloğu ve geçiş gününe taşan ay tek başına düşer', async () => {
    answer = () => body({ urunlerAylik: [...AYLAR.map((m, i) => ({ ay: m.ay, from: m.from, to: m.to, tam: true, rows: panelRows(i) })), { ay: '2026-06', from: '2026-06-01', rows: 'bozuk' }, { ay: '2026-12', from: '2026-12-01', to: '2026-12-02', tam: true, rows: panelRows(0) }] });
    const r = await pull();
    expect(r).toMatchObject({ days: dates.length, productMonths: 5, changed: true });
    const { modposState, modposStatus } = await import('../server/sync/modpos');
    expect(modposState()!.urunlerAylik).toEqual(MONTHS);
    expect(modposStatus()).toMatchObject({ productMonths: 5, error: null });
    // Kasım bloğu geçiş gününe (29 Kasım) taşıyorsa düşer: AsilPOS günleriyle çift sayılmasın
    answer = () => body({ urunlerAylik: AYLAR.map((m, i) => ({ ay: m.ay, from: m.from, to: i === 4 ? '2026-11-29' : m.to, tam: true, rows: panelRows(i) })) });
    expect(await pull()).toMatchObject({ productMonths: 4 });
    expect(modposState()!.urunlerAylik!.map((m) => m.ay)).toEqual(['2026-07', '2026-08', '2026-09', '2026-10']);
    // Alan dizi değilse ay listesi yok, günler ve dönem bloğu kalır
    answer = () => body({ urunlerAylik: 'bozuk' });
    expect(await pull()).toMatchObject({ days: dates.length, products: 8, productMonths: 0 });
    answer = () => body();
    expect(await pull()).toMatchObject({ productMonths: 5 });
  });

  it('kasada "Geçen ay" (Ekim): Ekim ModPOS ürünleri ürün ürün (adet, tutar)', async () => {
    const p = await products(EKIM);
    expect(p.total).toBe(0);
    expect(p.history).toMatchObject({ kaynak: 'ModPOS', covered: true, from: '2026-10-01', to: '2026-10-31', qty: qtyOf(3), amount: amountOf(3), aylar: [{ ay: '2026-10', tam: true }] });
    expect(p.history.rows[0]).toEqual({ name: 'LATTE', size: 'M', qty: 103, amount: 1545000 });
    expect(p.history.rows.map((r: { name: string }) => r.name)).toContain('EKİM ÖZEL');
    const s = await h.ok<any>('patron', 'GET', `/reports/summary?from=${EKIM.from}&to=${EKIM.to}`);
    expect(s.itemsSold).toBe(qtyOf(3));
  });

  it('kasada "Bu ay" (Kasım, geçiş ayı): ModPOS 1-28 Kasım bloğu + AsilPOS satırları ayrı, toplam çift saymaz', async () => {
    const p = await products(KASIM);
    // AsilPOS'un kendi satırları (29 Kasım): yalnız 2 LATTE M, 300 TL; ModPOS satırı buraya karışmaz
    expect(p.total).toBe(30000);
    expect(p.products.map((x: { name: string; qty: number }) => [x.name, x.qty])).toEqual([['LATTE', 2]]);
    // ModPOS dönemi ayrı blokta (kaynak etiketiyle), Kasım listesi
    expect(p.history).toMatchObject({ kaynak: 'ModPOS', covered: true, from: '2026-11-01', to: '2026-11-28', amount: amountOf(4), aylar: [{ ay: '2026-11', from: '2026-11-01', to: '2026-11-28', tam: true }] });
    expect(p.history.rows.find((r: { name: string; size: string }) => r.name === 'LATTE' && r.size === 'M')).toEqual({ name: 'LATTE', size: 'M', qty: 104, amount: 104 * 15000 });
    // Ciro: 28 ModPOS günü + AsilPOS'un 29 Kasım'ı, bir kez
    const s = await h.ok<any>('patron', 'GET', `/reports/summary?from=${KASIM.from}&to=${KASIM.to}`);
    expect(s.netSales).toBe(28 * 100000 + 30000);
    expect(s.itemsSold).toBe(2 + qtyOf(4));
  });

  it('kasada kısmi aralık: Kasım ayı için not, rakam yok; birden çok ay toplanır, kısmi ay notta', async () => {
    const part = await products({ from: '2026-11-24', to: '2026-11-30' });
    expect(part.history).toEqual({ kaynak: 'ModPOS', from: '2026-11-01', to: '2026-11-28', covered: false, eksik: [{ ay: '2026-11', from: '2026-11-01', to: '2026-11-28', neden: 'aralik' }] });
    expect(part.total).toBe(30000);
    const mixed = await products({ from: '2026-09-15', to: '2026-11-30' });
    expect(mixed.history).toMatchObject({ covered: true, aylar: [{ ay: '2026-10' }, { ay: '2026-11' }], eksik: [{ ay: '2026-09', neden: 'aralik' }], amount: amountOf(3) + amountOf(4) });
    expect(mixed.history.rows.find((r: { name: string; size: string }) => r.name === 'LATTE' && r.size === 'M').qty).toBe(103 + 104);
  });

  it('Uzaktan aynı sonucu verir: Geçen ay, Bu ay (ModPOS + AsilPOS), kısmi aralık; ay satırları ayın yalnız bir gününde', async () => {
    const { reportTick } = await import('../server/sync/cloud-reports');
    await reportTick({ backfill: true });
    for (const r of [EKIM, KASIM, { from: '2026-11-24', to: '2026-11-30' }, { from: '2026-09-15', to: '2026-11-30' }, { from: '2026-07-01', to: '2026-11-30' }]) {
      const local = await products(r);
      const far = await remote<any>(`reports/products?from=${r.from}&to=${r.to}`);
      expect(far.history).toEqual(local.history);
      expect(far.total).toBe(local.total);
    }
    const s = await remote<any>(`reports/summary?from=${KASIM.from}&to=${KASIM.to}`);
    expect(s.netSales).toBe(28 * 100000 + 30000);
    expect(s.itemsSold).toBe(2 + qtyOf(4));
    // Satırlar ayın son ModPOS gününde; öbür günler yalnız işaret
    const day = (d: string) => JSON.parse(store.get(`${REDIS_ONEKI}rapor:default:gun:${d}`)!);
    expect(day('2026-10-31').urunlerAy).toMatchObject({ ay: '2026-10', from: '2026-10-01', to: '2026-10-31', tam: true, n: 31 });
    expect(day('2026-10-31').urunlerAy.rows).toHaveLength(4);
    expect(day('2026-10-15').urunlerAy).toEqual({ ay: '2026-10', from: '2026-10-01', to: '2026-10-31', tam: true, n: 31 });
    expect(day('2026-11-29')).not.toHaveProperty('urunlerAy');
    // Ayın bir günü bulutta yoksa ay gösterilmez (o günü de sayardı): not
    const key = `${REDIS_ONEKI}rapor:default:gun:2026-10-10`;
    const saved = store.get(key)!;
    store.delete(key);
    try {
      expect((await remote<any>(`reports/products?from=${EKIM.from}&to=${EKIM.to}`)).history).toMatchObject({ covered: false, eksik: [{ ay: '2026-10', neden: 'cakisma' }] });
    } finally {
      store.set(key, saved);
    }
  });

  it('boyut: en kötü durumda (500 satır, 120 karakterlik ad) ay ve dönem satırlarını birlikte taşıyan gün bulutun gün sınırının altında; gerçekçi dönem küçük', async () => {
    // Sunucu modülü kasa kurulduktan sonra yüklenir (veritabanı geçici dizinde)
    const { historyDayReport } = await import('../server/sync/cloud-reports');
    const long = (i: number): [string, string, number, number] => [`${'Ü'.repeat(110)} ${String(i).padStart(9, '0')}`, 'L', 123456.789, 999_999_999];
    const rows = Array.from({ length: 500 }, (_, i) => long(i));
    const day: HistoryDay = { date: '2026-11-28', ciro: 100000, adisyon: 10, closes: [], pay: [['Nakit', 'cash', 100000, 0]] };
    const worst = historyDayReport(day, 'ModPOS', { block: { from: '2026-07-09', to: '2026-11-28', rows }, n: 143, carrier: '2026-11-28' }, 1, [{ block: { ay: '2026-11', from: '2026-11-01', to: '2026-11-28', tam: true, rows }, n: 28, carrier: '2026-11-28' }]);
    expect(worst.urunlerAy?.rows).toHaveLength(500);
    const size = JSON.stringify(worst).length;
    // api/uzaktan.ts REPORT_DAY_MAX_BYTES (256 KB): bulut daha büyük günü saklamaz
    expect(size).toBeLessThan(256 * 1024);
    // Gerçekçi dönem: 5 ay × 150 satır, satırlar her ayın yalnız bir gününde
    const real = Array.from({ length: 150 }, (_, i): [string, string, number, number] => [`ÜRÜN ADI ${i}`, i % 2 ? 'L' : 'M', 40, 650000]);
    const total = AYLAR.reduce((a, m) => a + JSON.stringify({ ay: m.ay, from: m.from, to: m.to, tam: true, n: 30, rows: real }).length, 0);
    expect(total).toBeLessThan(60 * 1024);
  });

  it('Uzaktan bozuk ay işaretli günü saklamaz; eski kasanın günü (işaretsiz) dönem bloğunun kuralıyla okunur', async () => {
    const { POST } = await import('../api/uzaktan');
    const { signedHeaders } = await import('../server/lib/signature');
    const { gzipSync } = await import('node:zlib');
    const shop = 'd'.repeat(24);
    const d = (date: string): HistoryDay => ({ date, ciro: 100000, adisyon: 10, closes: [], pay: [] });
    const good = { ...historyReport(d('2026-10-01'), 'ModPOS'), at: 10, urunlerAy: { ay: '2026-10', from: '2026-10-01', to: '2026-10-31', tam: true, n: 31 } };
    const wrongMonth = { ...historyReport(d('2026-10-02'), 'ModPOS'), at: 10, urunlerAy: { ay: '2026-11', from: '2026-11-01', to: '2026-11-28', tam: true, n: 28 } };
    const bad = { ...historyReport(d('2026-10-03'), 'ModPOS'), at: 10, urunlerAy: { ay: '2026-10', from: '2026-10-01', to: '2026-10-31', tam: true, n: 31, rows: 'bozuk' } };
    const noSource = { ...historyReport(d('2026-10-04'), 'ModPOS'), kaynak: undefined, at: 10, urunlerAy: { ay: '2026-10', from: '2026-10-01', to: '2026-10-31', tam: true, n: 31 } };
    const raw = JSON.stringify({ gz: gzipSync(JSON.stringify({ v: 1, shop, today: '2026-11-30', at: 10, days: [good, wrongMonth, bad, noSource] })).toString('base64') });
    const res = await POST(new Request(`${CLOUD}/api/uzaktan?yol=uzaktan/rapor`, { method: 'POST', body: raw, headers: signedHeaders(SECRET, 'POST', new URL(`${CLOUD}/api/uzaktan/rapor`), raw) }));
    expect(await res.json()).toMatchObject({ ok: true, stored: 1 });
    expect(store.has(`${REDIS_ONEKI}rapor:${shop}:gun:2026-10-01`)).toBe(true);
    const { pushedHistoryMonths } = await import('../api/uzaktan');
    expect(pushedHistoryMonths([{ ...historyReport(d('2026-10-01'), 'ModPOS'), at: 1 }])).toBeNull();
  });

  it('ay listelerinin kapsamadığı ModPOS günleri (Kasım listesi 20\'de biter, Ağustos listesi yok): kasa ve Uzaktan aynı notu verir', async () => {
    answer = () =>
      body({
        urunlerAylik: AYLAR.flatMap((m, i) => (m.ay === '2026-08' ? [] : [{ ay: m.ay, from: m.from, to: m.ay === '2026-11' ? '2026-11-20' : m.to, tam: m.ay !== '2026-11', rows: panelRows(i) }])),
      });
    expect(await pull()).toMatchObject({ productMonths: 4 });
    const { reportTick } = await import('../server/sync/cloud-reports');
    await reportTick({ backfill: true });
    const note = { kaynak: 'ModPOS', from: '2026-07-09', to: '2026-11-28', covered: false };
    const week = { from: '2026-11-23', to: '2026-11-29' };
    const aug = { from: '2026-08-01', to: '2026-08-31' };
    expect((await products(week)).history).toEqual(note);
    expect((await products(aug)).history).toEqual(note);
    for (const r of [week, aug, KASIM, { from: '2026-07-01', to: '2026-09-30' }, { from: '2026-11-15', to: '2026-11-30' }]) {
      const local = await products(r);
      const far = await remote<any>(`reports/products?from=${r.from}&to=${r.to}`);
      expect(far.history).toEqual(local.history);
      expect(far.total).toBe(local.total);
    }
    answer = () => body();
    expect(await pull()).toMatchObject({ productMonths: 5 });
  });
});
