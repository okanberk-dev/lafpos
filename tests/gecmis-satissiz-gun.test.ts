import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { GECMIS_KEY, type HistoryDay } from '@shared/gecmis';
import type { RemoteDayReport } from '@shared/remote-reports';
import { addDays, businessDate } from '@shared/time';
import type { OrderDTO } from '@shared/types';
import { upstashCommand } from './fake-upstash';
import { type Harness, startApp } from './harness';
import { REDIS_ONEKI } from '@shared/eski-adlar';

/**
 * Satışsız kapalı AsilPOS günü ModPOS gününü gizlemez (Tuzla, 28 Kasım 2026: sahip o gün ModPOS'la sattı, AsilPOS'ta yalnız
 * geçiş gününü açtı; Z 1, ciro 0, fiş 0, yalnız iptal). Kural server/services/gecmis.ts `historyFor`:
 * - gerçek (`trainingDay` false), kapalı ve satışsız gün: ModPOS günü gösterilir, AsilPOS günü o tarih için `replaced` (toplanmaz);
 * - gerçek ve satışlı gün: AsilPOS gösterilir (ModPOS gizli); açık gün: AsilPOS; deneme günü: bugünkü gibi (ModPOS geçer);
 * - Raporlar (Ciro), Patron kıyası ve Uzaktan'a giden gün raporu aynı kuralla; kasa yeni sürümü kurunca eski AsilPOS günü
 *   Uzaktan'da ModPOS günüyle yenilenir (kayıtlı geçmiş tarihleri değişir: yeniden bakış).
 * Z numarası, kasa sayımı, gün sonu kayıtları ve panele giden gün sonu gövdesi geçmişi hiç okumaz: değişmez.
 */
const CLOUD = 'https://satissiz-gun.test';
const SECRET = 's'.repeat(40);
const PASSWORD = 'satissiz-gun-parola-1';
const store = new Map<string, string>();
/** Buluta giden rapor paketlerinin tarihleri */
const posted: string[][] = [];
let h: Harness;
let today: string;

beforeAll(async () => {
  h = await startApp();
  const { env } = await import('../server/env');
  Object.assign(env, { cloudUrl: CLOUD, cloudSecret: SECRET, merkezUrl: '', lafmaliyetUrl: '' });
  Object.assign(process.env, { ASILPOS_CLOUD_SECRET: SECRET, ASILPOS_UZAKTAN_PAROLA: PASSWORD, ASILPOS_UZAKTAN_PAROLA_GEREKLI: '1', KV_REST_API_URL: 'https://redis.test', KV_REST_API_TOKEN: 't', ASILPOS_UZAKTAN_DEMO: '0' });
  const { gunzipSync } = await import('node:zlib');
  const realFetch = globalThis.fetch;
  vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url === 'https://redis.test') return new Response(JSON.stringify({ result: upstashCommand(store, JSON.parse(String(init!.body)) as string[]) }));
    if (new URL(url).origin === new URL(CLOUD).origin) {
      const path = new URL(url).pathname.replace(/^\/api\//, '');
      if (path === 'uzaktan/rapor') {
        const { gz } = JSON.parse(String(init!.body)) as { gz: string };
        posted.push((JSON.parse(gunzipSync(Buffer.from(gz, 'base64')).toString('utf8')) as { days: RemoteDayReport[] }).days.map((d) => d.date));
      }
      const { GET, POST } = await import('../api/uzaktan');
      const req = new Request(`${CLOUD}/api/uzaktan?yol=${path}`, { method: init?.method ?? 'GET', body: init?.body as string | undefined, headers: init?.headers as Record<string, string> });
      return (init?.method ?? 'GET') === 'POST' ? POST(req) : GET(req);
    }
    return realFetch(input, init);
  });
  const { reportToday } = await import('../server/services/reports');
  today = reportToday();
});
afterAll(() => {
  vi.unstubAllGlobals();
  h.cleanup();
});

const D = (n: number) => addDays(today, -n);
const dayKey = (date: string) => `${REDIS_ONEKI}rapor:default:gun:${date}`;
const cloudDay = (date: string) => (store.has(dayKey(date)) ? (JSON.parse(store.get(dayKey(date))!) as RemoteDayReport) : null);

/** Önceki programın günü: kuruş */
const modpos = (date: string, ciro: number, adisyon = 12): HistoryDay => ({ date, ciro, adisyon, closes: [], pay: [['Nakit', 'cash', ciro, adisyon]], z: `Z-${date}` });
const MODPOS_CIRO = 2_274_000;

async function tick(opts: { backfill?: boolean } = {}) {
  const { reportTick } = await import('../server/sync/cloud-reports');
  for (let i = 0; i < 200; i++) {
    const r = await reportTick(opts);
    if (r !== 'busy') return r;
    await new Promise((ok) => setTimeout(ok, 10));
  }
  throw new Error('rapor turu bitmedi');
}

type Kind = 'satissiz' | 'satisli' | 'yalniz-iptal';

/** Bir gün: aç; türe göre sat ya da yalnız iptal et ya da hiçbir şey yapma; kapat; sonra tarihi ve deneme işaretini yaz */
async function makeDay(date: string, kind: Kind, trainingDay: boolean) {
  const { db, schema } = await import('../server/db/client');
  const { eq } = await import('drizzle-orm');
  await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 10000, reason: 'Test: açılış önceki sayımdan farklı' });
  const product = h.boot.products.find((p) => p.name === 'Latte')!;
  const cash = h.boot.paymentMethods.find((m) => m.kind === 'nakit')!;
  if (kind !== 'satissiz') {
    let o = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah' });
    o = await h.ok<OrderDTO>('kasa', 'POST', `/orders/${o.id}/items`, { items: [{ productId: product.id, size: 'M', qty: 1 }] });
    if (kind === 'satisli') await h.ok('kasa', 'POST', `/orders/${o.id}/payments`, { methodId: cash.id, amount: o.total, given: o.total });
    else await h.ok('mudur', 'POST', `/orders/${o.id}/cancel`, { reason: 'Test: müşteri vazgeçti' });
  }
  const x = await h.ok<{ summary: { expectedCash: number } }>('mudur', 'GET', '/cash/day');
  await h.ok('kasa', 'POST', '/cash/day/close', { countedCash: x.summary.expectedCash });
  const day = db.select().from(schema.businessDays).all().find((d) => d.closedAt != null && d.date === businessDate(Date.now()))!;
  db.update(schema.businessDays).set({ trainingDay, date }).where(eq(schema.businessDays.id, day.id)).run();
  return day.id;
}

describe('historyFor: satışsız kapalı gerçek AsilPOS günü ModPOS gününü gizlemez', () => {
  // D2: satışsız gerçek gün (28 Kasım'ın kendisi); D3: yalnız iptal edilmiş adisyon; D4: satışlı gerçek gün; D5: satışsız
  // ama aynı tarihte satışlı ikinci gün; D6: satışlı deneme günü; D1 ve D7: AsilPOS günü hiç yok
  it('hazırlık: günler ve geçmiş kaydı', async () => {
    const { setSyncState, updateSettings } = await import('../server/lib/settings');
    updateSettings({ demoMode: false, okcProvider: 'kapali' });
    await makeDay(D(2), 'satissiz', false);
    await makeDay(D(3), 'yalniz-iptal', false);
    await makeDay(D(4), 'satisli', false);
    await makeDay(D(5), 'satissiz', false);
    await makeDay(D(5), 'satisli', false);
    await makeDay(D(6), 'satisli', true);
    // Patron kıyasının günü (14 gün önce: "2 hafta önce"): satışsız gerçek gün
    await makeDay(D(14), 'satissiz', false);
    const hist = [1, 2, 3, 4, 5, 6, 7, 14].map((n) => modpos(D(n), MODPOS_CIRO + n));
    setSyncState(GECMIS_KEY, { at: 1, kaynak: 'ModPOS', gunler: hist });
  });

  it('satışsız gerçek gün, yalnız iptalli gün ve deneme günü ModPOS günüyle değişir; satışlı gün AsilPOS kalır', async () => {
    const { historyFor } = await import('../server/services/gecmis');
    const r = historyFor({ from: D(7), to: D(1) }, today)!;
    // D5'te iki gün var: biri satışlı → AsilPOS kalır
    expect(r.replaced.sort()).toEqual([D(2), D(3), D(6)].sort());
    expect(r.days.map((d) => d.date)).toEqual([D(7), D(6), D(3), D(2), D(1)].sort());
    expect(r.inRange).toHaveLength(7);
  });

  it('açık gün AsilPOS kalır (değişmez)', async () => {
    const { db, schema } = await import('../server/db/client');
    const { eq } = await import('drizzle-orm');
    const { historyFor } = await import('../server/services/gecmis');
    const day = db.select().from(schema.businessDays).where(eq(schema.businessDays.date, D(2))).get()!;
    db.update(schema.businessDays).set({ closedAt: null }).where(eq(schema.businessDays.id, day.id)).run();
    try {
      expect(historyFor({ from: D(7), to: D(1) }, today)!.replaced).not.toContain(D(2));
    } finally {
      db.update(schema.businessDays).set({ closedAt: day.closedAt }).where(eq(schema.businessDays.id, day.id)).run();
    }
    expect(historyFor({ from: D(7), to: D(1) }, today)!.replaced).toContain(D(2));
  });

  it('kurulum modunda (deneme) hiçbir AsilPOS günü değişmez: geçmiş yalnız boş tarihe yazılır', async () => {
    const { updateSettings } = await import('../server/lib/settings');
    const { historyFor } = await import('../server/services/gecmis');
    updateSettings({ demoMode: true });
    try {
      const r = historyFor({ from: D(7), to: D(1) }, today)!;
      expect(r.replaced).toEqual([]);
      expect(r.days.map((d) => d.date).sort()).toEqual([D(7), D(1)].sort());
    } finally {
      updateSettings({ demoMode: false });
    }
  });

  it('Raporlar › Ciro: satışsız günün yerine ModPOS günü (kaynak adıyla), satışlı günde AsilPOS; çift sayım yok', async () => {
    const r = await h.ok<{ netSales: number; days: number; byDay: { date: string; netSales: number; kaynak?: string }[]; history?: { kaynak: string; days: number } }>('patron', 'GET', `/reports/summary?from=${D(7)}&to=${D(1)}`);
    const by = Object.fromEntries(r.byDay.map((d) => [d.date, d]));
    for (const n of [1, 2, 3, 6, 7]) expect(by[D(n)], D(n)).toMatchObject({ netSales: MODPOS_CIRO + n, kaynak: 'ModPOS' });
    // Satışlı gerçek gün: AsilPOS'un kendi satışı, ModPOS günü gizli
    for (const n of [4, 5]) {
      expect(by[D(n)]!.kaynak, D(n)).toBeUndefined();
      expect(by[D(n)]!.netSales, D(n)).toBeGreaterThan(0);
      expect(by[D(n)]!.netSales, D(n)).toBeLessThan(MODPOS_CIRO);
    }
    const kasa = r.byDay.reduce((a, d) => a + d.netSales, 0);
    expect(r.netSales).toBe(kasa);
    // D4 (1 gün) + D5 (aynı tarihte iki AsilPOS günü) + 5 ModPOS günü
    expect(r.days).toBe(8);
    expect(r.history).toMatchObject({ kaynak: 'ModPOS', days: 5 });
  });

  it('Patron kıyası: satışsız gerçek günün yerine ModPOS günü kıyas günü ve günlük listede', async () => {
    const p = await h.ok<{ stats: { days: Record<string, { open: boolean; closes: number[][] }>; daily: [string, number, number][] } }>('patron', 'GET', '/reports/patron');
    const daily = Object.fromEntries(p.stats.daily.map((r) => [r[0], r]));
    expect(daily[D(14)]).toEqual([D(14), MODPOS_CIRO + 14, 12]);
    // Satışlı gün bugünkü gibi: kıyasta iki kaynaktan cirosu büyük olan geçer (shared/gecmis.ts `mergeHistoryStats`); bu kural
    // değişmedi, yalnız satışsız gün (ciro 0) her zaman geçmişe yenilir
    expect(p.stats.days[D(14)]).toEqual({ open: false, closes: [[0, MODPOS_CIRO + 14, 12]], grain: 'gun' });
  });

  it('Z numarası, gün kayıtları ve kasa sayımı değişmez: kural yalnız rapor görünümü, yazmaz ve gün sonu yolu geçmişi okumaz', async () => {
    const { readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const { db, schema } = await import('../server/db/client');
    const { historyFor } = await import('../server/services/gecmis');
    const before = db.select().from(schema.businessDays).all();
    historyFor({ from: D(7), to: D(1) }, today);
    await h.ok('patron', 'GET', `/reports/summary?from=${D(7)}&to=${D(1)}`);
    expect(db.select().from(schema.businessDays).all()).toEqual(before);
    const d2 = before.find((d) => d.date === D(2))!;
    expect(d2).toMatchObject({ trainingDay: false, zNo: expect.any(Number) });
    expect(d2.zNo).toBeGreaterThan(0);
    expect(d2.closedAt).not.toBeNull();
    // Z, kasa sayımı, gün sonu kayıtları ve panele giden gün sonu gövdesi geçmişi hiç görmez
    for (const f of ['server/services/days.ts', 'server/services/devir.ts', 'server/routes/cash.ts', 'server/sync/lafmaliyet.ts']) {
      const src = readFileSync(join(__dirname, '..', f), 'utf8');
      expect(src, f).not.toMatch(/services\/gecmis|historyFor|historyStore/);
    }
  });
});

describe('Uzaktan: kasa yeni sürümü kurunca satışsız günün raporu ModPOS günü olarak yeniden gider', () => {
  it('eski sürümün durumu: ModPOS kaydı D2 ve D3 olmadan gitmiş, o tarihlerde AsilPOS günü (satışsız) bulutta', async () => {
    const { setSyncState } = await import('../server/lib/settings');
    const { resetReportSync } = await import('../server/sync/cloud-reports');
    // Eski kural: gerçek gün (satışsız bile) geçmişi gizler: kayıtta olmayan tarih gibi
    setSyncState(GECMIS_KEY, { at: 5, kaynak: 'ModPOS', gunler: [1, 4, 5, 6, 7].map((n) => modpos(D(n), MODPOS_CIRO + n)) });
    resetReportSync();
    // Tarama dakikada 7 günlük paketle: 14 gün öncesine iki tur
    for (let i = 0; i < 4; i++) await tick({ backfill: true });
    for (const n of [2, 3, 14]) {
      expect(cloudDay(D(n)), D(n)).toMatchObject({ n: 1, closed: true, s: { rev: 0 } });
      expect(cloudDay(D(n))).not.toHaveProperty('kaynak');
    }
    // D6 deneme günü ModPOS günüyle değişir (bugünkü gibi); D4 AsilPOS kalır
    expect(cloudDay(D(6))).toMatchObject({ kaynak: 'ModPOS', s: { rev: MODPOS_CIRO + 6 } });
    expect(cloudDay(D(4))).not.toHaveProperty('kaynak');
  });

  it('yeni sürüm: kayıt aynı (an değişmedi) ama geçmişin geçtiği tarihler değişti; yalnız değişen günler gider', async () => {
    const { setSyncState } = await import('../server/lib/settings');
    // Aynı an (5): yeni sürüm D2 ve D3'ü de geçmiş günü sayar
    setSyncState(GECMIS_KEY, { at: 5, kaynak: 'ModPOS', gunler: [1, 2, 3, 4, 5, 6, 7, 14].map((n) => modpos(D(n), MODPOS_CIRO + n)) });
    posted.length = 0;
    await tick();
    expect(posted.flat().sort()).toEqual([D(2), D(3), D(14)].sort());
    for (const n of [2, 3, 14]) expect(cloudDay(D(n)), D(n)).toMatchObject({ kaynak: 'ModPOS', n: 1, s: { rev: MODPOS_CIRO + n }, z: [] });
    // Satışlı gün AsilPOS olarak kaldı
    expect(cloudDay(D(4))).not.toHaveProperty('kaynak');
    expect(cloudDay(D(5))).not.toHaveProperty('kaynak');
  });

  it('ikinci tur hiçbir şey göndermez; Uzaktan\'ın Ciro\'su kasanınkiyle aynı', async () => {
    posted.length = 0;
    await tick();
    await tick({ backfill: true });
    expect(posted).toEqual([]);
    const { GET, POST } = await import('../api/uzaktan');
    const { token } = (await (await POST(new Request(`${CLOUD}/api/uzaktan?yol=uzaktan/giris`, { method: 'POST', body: JSON.stringify({ parola: PASSWORD }), headers: { 'x-forwarded-for': '5.5.5.5' } }))).json()) as { token: string };
    const path = `reports/summary?from=${D(7)}&to=${D(1)}`;
    const res = await GET(new Request(`${CLOUD}/api/uzaktan?yol=${path.split('?')[0]}&${path.split('?')[1]}`, { headers: { authorization: `Bearer ${token}`, 'x-laf-dukkan': 'default' } }));
    expect(res.status).toBe(200);
    const uzak = (await res.json()) as { netSales: number; receipts: number; days: number };
    const kasa = await h.ok<{ netSales: number; receipts: number; days: number }>('patron', 'GET', `/${path}`);
    expect(uzak.netSales).toBe(kasa.netSales);
    expect(uzak.receipts).toBe(kasa.receipts);
    expect(uzak.days).toBe(kasa.days);
  });
});
