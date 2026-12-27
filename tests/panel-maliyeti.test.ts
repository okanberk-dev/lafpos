import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { netOfKdv } from '@shared/money';
import { addDays, businessDate } from '@shared/time';
import type { OrderDTO, ProductDTO } from '@shared/types';
import { sign, SIGNATURE_HEADER, TIMESTAMP_HEADER } from '../server/lib/signature';
import { type Harness, startApp } from './harness';

/**
 * Siteye bağlı olmayan panel ürününün maliyeti (docs/03-ENTEGRASYON.md §4.1; server/sync/maliyetler.ts). Kasa maliyet
 * listesini `v=2` ile ister; panel siteye bağlı olmayan ürünü satış kalemi kimliğiyle (`id`) listenin sonuna ekler. Satırlar
 * tek tek okunur (bozuk satır ötekileri düşürmez), site maliyetleri (`map`) bugünkü gibi kalır, panel maliyetleri ayrı
 * alanda (`panel`) durur ve `products.cost`'a yazılmaz: önceki sürüme dönen kasa ne bozulur ne eski rakamda kalır.
 * Maliyeti yalnız `rapor.maliyet` görür.
 */

const SECRET = 'm'.repeat(48);
const YOL = '/api/panel/pos/urunler';

interface Istek {
  method: string;
  url: URL;
  raw: string;
  headers: IncomingMessage['headers'];
}
interface Durum {
  at: number;
  map: Record<string, number>;
  panel?: Record<string, number>;
  lastError?: string | null;
  lastErrorAt?: number | null;
}

let h: Harness;
let server: Server;
const istekler: Istek[] = [];
let yanit: { status: number; body: unknown } | 'kopuk' = { status: 200, body: { version: 1, items: [] } };

const satir = (o: Record<string, unknown>) => ({ name: 'Örnek', size: 'M', active: true, ...o });
const liste = (...items: unknown[]) => {
  yanit = { status: 200, body: { version: 1, now: '2026-12-27T19:05:00.000Z', items } };
};
const cek = () => h.call<{ count: number; known: number; atlanan?: number; code?: string; error?: string }>('patron', 'POST', '/sync/lafmaliyet/costs/pull');
const maliyetGetleri = () => istekler.filter((c) => c.method === 'GET' && c.url.pathname === YOL);

async function mod() {
  const { db, schema } = await import('../server/db/client');
  const { eq } = await import('drizzle-orm');
  const settings = await import('../server/lib/settings');
  const lm = await import('../server/sync/lafmaliyet');
  return { db, schema, eq, settings, lm, durum: () => settings.getSyncState<Durum>('lafmaliyet.costs') };
}

/** Panelden gelmiş ürün: `extId` panelin satış kalemi kimliği; `siteMenuId` yalnız siteye bağlı olanda */
async function panelUrunu(o: { name: string; extId: string | null; extSource?: 'panel' | null; siteMenuId?: string | null; price?: number; priceL?: number | null; kdvRate?: number; cost?: number | null }): Promise<string> {
  const { db, schema } = await mod();
  const { ulid } = await import('../server/lib/ids');
  const id = ulid();
  const cat = db.select().from(schema.categories).get()!;
  db.insert(schema.products)
    .values({ id, categoryId: cat.id, name: o.name, price: o.price ?? 11000, priceL: o.priceL ?? null, kdvRate: o.kdvRate ?? 10, extSource: o.extSource === undefined ? 'panel' : o.extSource, extId: o.extId, siteMenuId: o.siteMenuId ?? null, cost: o.cost ?? null, sort: 900 })
    .run();
  return id;
}

const urunMaliyeti = async (kim: string, id: string) => (await h.ok<{ products: ProductDTO[] }>(kim, 'GET', '/bootstrap')).products.find((p) => p.id === id) as (ProductDTO & { cost?: number | null }) | undefined;

beforeAll(async () => {
  server = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      istekler.push({ method: req.method ?? '', url, raw, headers: req.headers });
      if (url.pathname !== YOL) return void res.writeHead(404, { 'content-type': 'application/json' }).end('{"error":"not_found"}');
      if (yanit === 'kopuk') return void res.destroy();
      res.writeHead(yanit.status, { 'content-type': 'application/json' }).end(JSON.stringify(yanit.body));
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  h = await startApp({ LAFMALIYET_URL: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, LAFMALIYET_SYNC_SECRET: SECRET });
});
afterAll(async () => {
  h.cleanup();
  await new Promise((r) => server.close(r));
});
beforeEach(async () => {
  const { db, schema, eq } = await mod();
  db.delete(schema.syncState).where(eq(schema.syncState.key, 'lafmaliyet.costs')).run();
});

describe('istek', () => {
  it('şube ve v=2 sorguda, imza tutuyor; bir çekim bir istek', async () => {
    liste();
    const n = maliyetGetleri().length;
    expect((await cek()).status).toBe(200);
    const yeni = maliyetGetleri().slice(n);
    expect(yeni).toHaveLength(1);
    const c = yeni[0]!;
    expect(c.url.search).toBe('?sube=marina&v=2');
    const ts = Number(c.headers[TIMESTAMP_HEADER]);
    expect(c.headers[SIGNATURE_HEADER]).toBe(`v1=${sign(SECRET, { timestamp: ts, method: 'GET', url: c.url, body: '' })}`);
  });

  it('gün sonunda günde bir istek: yeni kendiliğinden istek yok', async () => {
    const { lm } = await mod();
    liste();
    const n = istekler.length;
    const simdi = Date.now();
    expect(await lm.pullCostsIfStale(simdi)).toBe(true);
    expect(await lm.pullCostsIfStale(simdi)).toBe(false);
    expect(istekler.slice(n).map((c) => `${c.method} ${c.url.pathname}`)).toEqual([`GET ${YOL}`]);
  });
});

describe('satırlar tek tek okunur', () => {
  it('bozuk satır ötekileri düşürmez: geçerliler saklanır, atlanan sayılır; günlükte yalnız sayı', async () => {
    const { durum, lm } = await mod();
    const uyarilar = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const bozuk = [
      satir({ siteMenuId: 'mnu-0901', costMinor: 100, name: 'Gizli Ad' }), // boy yok
      satir({ siteMenuId: 'mnu-0901', slot: 'X', costMinor: 100 }),
      satir({ siteMenuId: 'mnu-0901', slot: 'M', costMinor: -1 }),
      satir({ siteMenuId: 'mnu-0901', slot: 'M', costMinor: '4210' }),
      satir({ siteMenuId: 'mnu-0901', slot: 'M', costMinor: null }),
      satir({ siteMenuId: 'mnu-0901', slot: 'M', costMinor: 9_007_199_254_740_993 }),
      satir({ siteMenuId: 5, id: '184', slot: 'M', costMinor: 100 }),
      satir({ siteMenuId: 'x'.repeat(65), id: '184', slot: 'M', costMinor: 100 }),
      ...['0', 'r7', '012', '2147483648', '-3', '1.5', '', ' 184', 184, null].map((id) => satir({ id, slot: 'M', costMinor: 100 })),
      satir({ slot: 'M', costMinor: 100 }),
      null,
      'satır',
      7,
      [],
    ];
    try {
      liste(
        satir({ siteMenuId: 'mnu-0003', slot: 'L', costMinor: 4800, id: '12' }),
        ...bozuk,
        satir({ siteMenuId: 'mnu-0003', slot: 'M', costMinor: 4210, id: '12' }),
        satir({ id: '184', slot: 'M', costMinor: 1840 }),
        satir({ siteMenuId: null, id: '201', slot: 'L', costMinor: 2650 }),
        satir({ siteMenuId: '', id: '201', slot: 'M', costMinor: 2190, yeniAlan: { x: 1 } }),
        satir({ id: '2147483647', slot: 'M', costMinor: 0 }),
      );
      const r = await cek();
      expect(r.status).toBe(200);
      expect(r.json).toEqual({ count: 6, known: 5, atlanan: bozuk.length });
      expect(durum()).toMatchObject({ map: { 'mnu-0003:L': 4800, 'mnu-0003:M': 4210 }, panel: { '184:M': 1840, '201:L': 2650, '201:M': 2190 }, lastError: null });
      expect(Object.keys(durum()!.map)).toHaveLength(2);
      expect(Object.keys(durum()!.panel!)).toHaveLength(3);
      expect(lm.costMap()).toEqual({ 'mnu-0003:L': 4800, 'mnu-0003:M': 4210 });
      const satirlar = uyarilar.mock.calls.map((c) => c.join(' ')).filter((s) => s.includes('maliyet'));
      expect(satirlar).toHaveLength(1);
      expect(satirlar[0]).toContain(String(bozuk.length));
      expect(satirlar[0]).not.toMatch(/Gizli Ad|mnu-|184|201/);
    } finally {
      uyarilar.mockRestore();
    }
  });

  it('atlanan yoksa alan da yok; 0 saklanmaz; aynı anahtarda son artı değer geçer', async () => {
    const { durum } = await mod();
    liste(satir({ id: '9', slot: 'M', costMinor: 500 }), satir({ id: '9', slot: 'M', costMinor: 700 }), satir({ id: '9', slot: 'M', costMinor: 0 }), satir({ id: '10', slot: 'M', costMinor: 0 }), satir({ id: '11', slot: 'M', costMinor: 99.6 }));
    expect((await cek()).json).toEqual({ count: 5, known: 2 });
    expect(durum()!.panel).toEqual({ '9:M': 700, '11:M': 100 });
  });

  it('hiç geçerli satır yok, başka sürüm, dizi olmayan ya da çok uzun liste: 502; iki tür maliyet ve tarihi kalır', async () => {
    const { durum, settings } = await mod();
    liste(satir({ siteMenuId: 'mnu-0003', slot: 'M', costMinor: 4210 }), satir({ id: '184', slot: 'M', costMinor: 1840 }));
    expect((await cek()).status).toBe(200);
    settings.setSyncState('lafmaliyet.costs', { ...durum()!, at: 1_798_398_300_000 });
    const once = { at: 1_798_398_300_000, map: { 'mnu-0003:M': 4210 }, panel: { '184:M': 1840 } };
    const cok = Array.from({ length: 10_001 }, (_, i) => satir({ id: String(i + 1), slot: 'M', costMinor: 5 }));
    for (const y of [
      { status: 200, body: { version: 1, items: [satir({ id: 'r7', slot: 'M', costMinor: 5 }), null] } },
      { status: 200, body: { version: 2, items: [satir({ id: '184', slot: 'M', costMinor: 5 })] } },
      { status: 200, body: { version: 1, items: { 0: satir({ id: '184', slot: 'M', costMinor: 5 }) } } },
      { status: 200, body: { version: 1 } },
      { status: 200, body: [] },
      { status: 200, body: { version: 1, items: cok } },
      { status: 503, body: { error: 'not_configured' } },
      'kopuk' as const,
    ]) {
      yanit = y;
      const r = await cek();
      expect(r.status).toBe(502);
      expect(r.json.code).toBe('lafmaliyet_costs');
      expect(durum()).toMatchObject(once);
      expect(durum()!.lastError).toBe(r.json.error);
    }
  });

  it('boş liste geçerlidir: iki tür maliyet de boşalır (eski panelde `panel` boş yazılır)', async () => {
    const { durum } = await mod();
    liste(satir({ siteMenuId: 'mnu-0003', slot: 'M', costMinor: 4210 }), satir({ id: '184', slot: 'M', costMinor: 1840 }));
    await cek();
    liste();
    expect((await cek()).json).toEqual({ count: 0, known: 0 });
    expect([durum()!.map, durum()!.panel]).toEqual([{}, {}]);
    // Eski panel `v`'yi okumaz: yalnız siteye bağlı satırlar
    liste(satir({ siteMenuId: 'mnu-0003', slot: 'M', costMinor: 4210 }));
    expect((await cek()).json).toEqual({ count: 1, known: 1 });
    expect([durum()!.map, durum()!.panel]).toEqual([{ 'mnu-0003:M': 4210 }, {}]);
  });
});

describe('eşleme (birimMaliyet)', () => {
  const m = { site: { 'mnu-0003:M': 4210, 'mnu-0003:L': 4800 }, panel: { '12:M': 9999, '184:M': 1840, '201:M': 2190, '201:L': 2650, '305:L': 3100 } };
  const panel = (extId: string, siteMenuId: string | null = null) => ({ extSource: 'panel' as const, extId, siteMenuId });

  it('panel ürünü boyuyla; tek boyda M, yoksa L; bilinmeyen boş', async () => {
    const { birimMaliyet } = await import('../server/sync/maliyetler');
    expect(birimMaliyet(panel('184'), 'TEK', m)).toBe(1840);
    expect(birimMaliyet(panel('184'), 'M', m)).toBe(1840);
    expect(birimMaliyet(panel('184'), 'L', m)).toBeNull();
    expect(birimMaliyet(panel('201'), 'M', m)).toBe(2190);
    expect(birimMaliyet(panel('201'), 'L', m)).toBe(2650);
    expect(birimMaliyet(panel('201'), 'TEK', m)).toBe(2190);
    // Panelde yalnız L boyu olan ürün kasada tek boydur: L maliyeti; iki boyluyken satılmış M bilinmez
    expect(birimMaliyet(panel('305'), 'TEK', m)).toBe(3100);
    expect(birimMaliyet(panel('305'), 'L', m)).toBe(3100);
    expect(birimMaliyet(panel('305'), 'M', m)).toBeNull();
    expect(birimMaliyet(panel('999'), 'TEK', m)).toBeNull();
  });

  it('Orta boyu maliyetsiz (0) gelen ürünün boysuz satışı Büyük\'ün maliyetini almaz: bilinmez', async () => {
    const { birimMaliyet } = await import('../server/sync/maliyetler');
    const { durum } = await mod();
    for (const sira of [['M', 'L'], ['L', 'M']]) {
      liste(...sira.map((slot) => satir({ id: '77', slot, costMinor: slot === 'M' ? 0 : 2650 })), satir({ id: '78', slot: 'M', costMinor: 0 }), satir({ id: '79', slot: 'L', costMinor: 3100 }));
      expect((await cek()).json).toEqual({ count: 4, known: 2 });
      const m = { site: {}, panel: durum()!.panel! };
      expect(birimMaliyet(panel('77'), 'TEK', m)).toBeNull();
      expect(birimMaliyet(panel('77'), 'M', m)).toBeNull();
      expect(birimMaliyet(panel('77'), 'L', m)).toBe(2650);
      expect(birimMaliyet(panel('78'), 'TEK', m)).toBeNull();
      // Listede M satırı hiç yoksa ürün panelde de tek boydur
      expect(birimMaliyet(panel('79'), 'TEK', m)).toBe(3100);
    }
  });

  it('siteye bağlı ürün yalnız site maliyetini okur: site maliyeti bilinmiyorsa panel kimliğine düşmez', async () => {
    const { birimMaliyet } = await import('../server/sync/maliyetler');
    expect(birimMaliyet(panel('184', 'mnu-0003'), 'TEK', m)).toBe(4210);
    expect(birimMaliyet(panel('184', 'mnu-0003'), 'L', m)).toBe(4800);
    expect(birimMaliyet(panel('184', 'mnu-0777'), 'TEK', m)).toBeNull();
    expect(birimMaliyet({ extSource: 'laffogato', extId: '184', siteMenuId: null }, 'TEK', m)).toBeNull();
  });

  it('kasada açılan ürün, mağaza ürünü ve silinmiş ürün bilinmez', async () => {
    const { birimMaliyet } = await import('../server/sync/maliyetler');
    expect(birimMaliyet({ extSource: null, extId: '184', siteMenuId: null }, 'TEK', m)).toBeNull();
    expect(birimMaliyet(panel('r7'), 'TEK', { site: {}, panel: { 'r7:M': 5 } })).toBeNull();
    expect(birimMaliyet({ extSource: 'panel', extId: null, siteMenuId: null }, 'TEK', m)).toBeNull();
    expect(birimMaliyet(undefined, 'TEK', m)).toBeNull();
  });
});

describe('Raporlar ve ürün listesi', () => {
  type Satir = { name: string; size: string; qty: number; revenueNet: number; cost: number | null; margin: number | null; costPartial?: boolean };
  let soda = '';
  let ihlamur = '';

  beforeAll(async () => {
    soda = await panelUrunu({ name: 'Örnek Vişneli Soda', extId: '184', price: 11000 });
    ihlamur = await panelUrunu({ name: 'Örnek Buzlu Ihlamur', extId: '201', price: 13200, priceL: 15400 });
    await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
    const nakit = h.boot.paymentMethods.find((x) => x.kind === 'nakit')!;
    const latte = h.boot.products.find((p) => p.name === 'Latte')!;
    const syrup = h.boot.optionGroups.find((g) => g.extKey === 'syrup')!.items.find((i) => i.code !== 'none')!;
    let o = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah' });
    o = await h.ok<OrderDTO>('kasa', 'POST', `/orders/${o.id}/items`, {
      items: [
        { productId: soda, qty: 3 },
        { productId: ihlamur, qty: 1, size: 'M' },
        { productId: ihlamur, qty: 2, size: 'L' },
        { productId: latte.id, qty: 1, size: 'M', options: [{ itemId: syrup.id }] },
      ],
    });
    await h.ok('kasa', 'POST', `/orders/${o.id}/payments`, { methodId: nakit.id, amount: o.total });
  });

  const rapor = async (kim = 'patron') => (await h.ok<{ products: Satir[] }>(kim, 'GET', '/reports/products')).products;
  const bul = (r: Satir[], ad: string, boy: string) => r.find((x) => x.name.startsWith(ad) && x.size === boy)!;

  it('brüt kâr: KDV hariç ciro eksi adet × maliyet; siteye bağlı ürün ve ekleri aynı', async () => {
    const latte = h.boot.products.find((p) => p.name === 'Latte')!;
    const site = [satir({ siteMenuId: latte.extId, slot: 'M', costMinor: 4000 }), satir({ siteMenuId: 'mnu-0080', slot: 'M', costMinor: 700 })];
    liste(...site);
    await cek();
    const once = await rapor();
    expect(bul(once, 'Örnek Vişneli Soda', 'TEK')).toMatchObject({ qty: 3, cost: null, margin: null });
    expect(bul(once, 'Latte', 'M')).toMatchObject({ cost: 4700, costPartial: false });
    liste(...site, satir({ id: '184', slot: 'M', costMinor: 1840 }), satir({ id: '201', slot: 'L', costMinor: 2650 }), satir({ id: '201', slot: 'M', costMinor: 2190 }));
    await cek();
    const sonra = await rapor();
    // 3 × ₺110,00, KDV %10: net 30.000 kuruş; maliyet 3 × 1.840
    expect(bul(sonra, 'Örnek Vişneli Soda', 'TEK')).toMatchObject({ revenueNet: netOfKdv(33000, 10), cost: 5520, margin: 30000 - 5520 });
    expect(bul(sonra, 'Örnek Buzlu Ihlamur', 'M')).toMatchObject({ cost: 2190, margin: 12000 - 2190 });
    expect(bul(sonra, 'Örnek Buzlu Ihlamur', 'L')).toMatchObject({ cost: 5300, margin: 28000 - 5300 });
    expect(bul(sonra, 'Latte', 'M')).toEqual(bul(once, 'Latte', 'M'));
  });

  it('Yönetim › Ürünler: maliyet görenin listesinde; veritabanındaki `products.cost` boş kalır', async () => {
    const { db, schema, eq } = await mod();
    liste(satir({ id: '184', slot: 'M', costMinor: 1840 }), satir({ id: '201', slot: 'L', costMinor: 2650 }), satir({ id: '201', slot: 'M', costMinor: 2190 }));
    await cek();
    expect((await urunMaliyeti('patron', soda))!.cost).toBe(1840);
    // İki boylu üründe M'nin maliyeti (marj M fiyatından)
    expect((await urunMaliyeti('patron', ihlamur))!.cost).toBe(2190);
    for (const id of [soda, ihlamur]) expect(db.select({ cost: schema.products.cost }).from(schema.products).where(eq(schema.products.id, id)).get()!.cost).toBeNull();
    // Reçetesi silinen ürünün maliyeti boşalır
    liste(satir({ id: '201', slot: 'M', costMinor: 2190 }), satir({ id: '184', slot: 'M', costMinor: 0 }));
    await cek();
    expect((await urunMaliyeti('patron', soda))!.cost).toBeNull();
  });

  it('boysuz satılmış ürüne panelde yalnız Büyük\'ün reçetesi girilince brüt kâr çıkmaz, liste ile rapor aynı şeyi söyler', async () => {
    liste(satir({ id: '184', slot: 'L', costMinor: 2650 }), satir({ id: '184', slot: 'M', costMinor: 0 }), satir({ id: '201', slot: 'L', costMinor: 2650 }), satir({ id: '201', slot: 'M', costMinor: 0 }));
    await cek();
    const r = await rapor();
    expect(bul(r, 'Örnek Vişneli Soda', 'TEK')).toMatchObject({ qty: 3, cost: null, margin: null });
    expect((await urunMaliyeti('patron', soda))!.cost).toBeNull();
    // Büyük olarak satılanın maliyeti bilinir, Orta'nınki bilinmez
    expect(bul(r, 'Örnek Buzlu Ihlamur', 'L')).toMatchObject({ cost: 5300 });
    expect(bul(r, 'Örnek Buzlu Ihlamur', 'M')).toMatchObject({ cost: null, margin: null });
    expect((await urunMaliyeti('patron', ihlamur))!.cost).toBeNull();
  });

  it('sitedeyken yazılmış maliyet, bağı kopan üründe panelin rakamına bırakılır; `panel` hiç yazılmamışsa bugünkü gibi', async () => {
    const { settings } = await mod();
    const eski = await panelUrunu({ name: 'Örnek Bağı Kopan', extId: '410', cost: 777 });
    settings.setSyncState('lafmaliyet.costs', { at: Date.now(), map: {} });
    expect((await urunMaliyeti('patron', eski))!.cost).toBe(777);
    settings.setSyncState('lafmaliyet.costs', { at: Date.now(), map: {}, panel: {} });
    expect((await urunMaliyeti('patron', eski))!.cost).toBeNull();
    settings.setSyncState('lafmaliyet.costs', { at: Date.now(), map: {}, panel: { '410:M': 990 } });
    expect((await urunMaliyeti('patron', eski))!.cost).toBe(990);
  });

  it('maliyet yetkisi olmayan ne rakamı ne varlığını görür: ürün listesi, durum, rapor, çekme', async () => {
    liste(satir({ id: '184', slot: 'M', costMinor: 1840 }), null);
    await cek();
    await h.ok('patron', 'POST', '/admin/users', { name: 'Örnek Rapor Bakan', role: 'garson', permGrant: ['rapor.gor', 'senkron.yonet'], pin: '7474' });
    await h.login('rapor', '7474');
    for (const kim of ['kasa', 'garson', 'rapor']) {
      expect(await urunMaliyeti(kim, soda)).not.toHaveProperty('cost');
      const lm = (await h.ok<{ lafmaliyet: Record<string, unknown> }>(kim, 'GET', '/sync/status')).lafmaliyet;
      for (const k of ['costsAt', 'costsError', 'atlanan']) expect(lm).not.toHaveProperty(k);
      expect((await h.call(kim, 'POST', '/sync/lafmaliyet/costs/pull')).status).toBe(403);
    }
    const r = await h.ok<{ products: Satir[] }>('rapor', 'GET', '/reports/products');
    expect(bul(r.products, 'Örnek Vişneli Soda', 'TEK')).toMatchObject({ cost: null, margin: null });
    expect(r).not.toHaveProperty('costsAt');
    expect(JSON.stringify(r)).not.toContain('1840');
  });
});

describe('önceki sürüme dönüş ve şube değişimi', () => {
  /** 0.131.0'ın okuyuşu, olduğu gibi: gövde (bir satırı bozuk liste bütünüyle reddedilir) ve saklanan durum */
  const eskiGovde = z.object({
    version: z.literal(1),
    items: z.array(z.object({ siteMenuId: z.string().min(1).max(64), slot: z.enum(['M', 'L']), costMinor: z.number().finite().min(0) })).max(10_000),
  });
  const eskiMaliyetler = (s: { map: Record<string, number> } | null) => s?.map ?? {};

  it('eski sürüm yeni kaydı okur: yalnız `map`, site maliyetleri aynı; v\'siz istediği listeyi kabul eder', async () => {
    const { durum, lm } = await mod();
    const bagli = [satir({ siteMenuId: 'mnu-0003', slot: 'L', costMinor: 4800, id: '12' }), satir({ siteMenuId: 'mnu-0003', slot: 'M', costMinor: 4210, id: '12' })];
    liste(...bagli, satir({ id: '184', slot: 'M', costMinor: 1840 }));
    await cek();
    expect(eskiMaliyetler(durum())).toEqual(lm.costMap());
    expect(eskiMaliyetler(durum())).toEqual({ 'mnu-0003:L': 4800, 'mnu-0003:M': 4210 });
    expect(eskiGovde.safeParse({ version: 1, items: bagli }).success).toBe(true);
    // Neden `v`: kurulu kasa siteMenuId'siz tek satırda listenin tamamını reddeder
    expect(eskiGovde.safeParse({ version: 1, items: [...bagli, satir({ id: '184', slot: 'M', costMinor: 1840 })] }).success).toBe(false);
  });

  it('şube değişince panel maliyetleri bırakılır (kimlik numaraları başka şubede başka para biriminde olabilir); site maliyetleri ve tarih kalır', async () => {
    const { durum } = await mod();
    liste(satir({ siteMenuId: 'mnu-0003', slot: 'M', costMinor: 4210 }), satir({ id: '184', slot: 'M', costMinor: 1840 }));
    await cek();
    const { at } = durum()!;
    const r = await h.call('patron', 'PUT', '/admin/settings', { branchId: 'moda', confirmBranchChange: true });
    expect(r.status).toBe(200);
    expect(durum()).toEqual({ at, map: { 'mnu-0003:M': 4210 }, panel: {}, lastError: null, lastErrorAt: null });
    await h.call('patron', 'PUT', '/admin/settings', { branchId: 'marina', confirmBranchChange: true });
  });
});

describe('gün sonu gövdesi', () => {
  it('panel maliyetleri gün sonu gövdesini değiştirmez', async () => {
    const { lm, settings, db, schema } = await mod();
    const gun = db.select().from(schema.businessDays).all().find((d) => d.closedAt == null)!;
    expect(gun.date >= addDays(businessDate(Date.now()), -1)).toBe(true);
    const govde = () => JSON.stringify(lm.buildDayPayload(gun.id)).replace(/"(exportedAt|generatedAt|now|at)":("[^"]*"|\d+)/g, '');
    settings.setSyncState('lafmaliyet.costs', { at: 1, map: {} });
    const once = govde();
    settings.setSyncState('lafmaliyet.costs', { at: 1, map: {}, panel: { '184:M': 1840, '201:L': 2650 } });
    expect(govde()).toBe(once);
    expect(once).not.toMatch(/cost|maliyet/i);
  });
});
