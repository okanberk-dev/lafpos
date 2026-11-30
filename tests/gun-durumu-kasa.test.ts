import { gunzipSync } from 'node:zlib';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { gunSatirlari, subeGunu } from '@shared/gun-durumu';
import { type Harness, startApp } from './harness';

/**
 * Kasanın özeti şubenin gün durumunu taşır (UZ2; server/services/reports.ts `patronLive`, server/sync/cloud.ts
 * `buildSnapshot`): bugünün son siparişi (iptal sayılmaz, online ve platform siparişi kapanınca sayılır), açık günün açılışı
 * ve son gün sonu (saat, Z no). Alanlar yalnız ekleme; itme sıklığı değişmez (alan yalnız bir sipariş kapanınca değişir,
 * o zaman özet zaten değişir; iptal ve açık adisyon özeti değiştirmez). Veri uydurmadır.
 */
const CLOUD = 'https://asilpos-uzak.test';
let h: Harness;
let pushes: { patron: Record<string, unknown> }[] = [];

beforeAll(async () => {
  h = await startApp();
  const { env } = await import('../server/env');
  Object.assign(env, { cloudUrl: CLOUD, cloudSecret: 'c'.repeat(40) });
  const realFetch = globalThis.fetch;
  vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
    if (new URL(String(input instanceof Request ? input.url : input)).origin !== new URL(CLOUD).origin) return realFetch(input, init);
    const { gz } = JSON.parse(String(init!.body)) as { gz: string };
    pushes.push(JSON.parse(gunzipSync(Buffer.from(gz, 'base64')).toString('utf8')) as { patron: Record<string, unknown> });
    return new Response('{"ok":true}', { status: 200 });
  });
});
afterAll(() => {
  vi.unstubAllGlobals();
  h.cleanup();
});

/** `n` dakika önce, dakikaya yuvarlı; test başında sabitlenen andan (dakika sınırı testin ortasında kaymasın) */
const T0 = Date.now();
const dk = (n: number) => Math.floor((T0 - n * 60_000) / 60_000) * 60_000;
let no = 900;

async function adisyon(dayId: string, o: Partial<typeof import('../server/db/schema').orders.$inferInsert> & { closedAt?: number | null }) {
  const { db, schema } = await import('../server/db/client');
  const id = `uz2-${++no}`;
  db.insert(schema.orders)
    .values({ id, dayId, no, type: 'tezgah', status: 'kapali', openedAt: (o.closedAt ?? Date.now()) - 60_000, updatedAt: Date.now(), total: 5_000, paid: 5_000, ...o })
    .run();
  return id;
}

const patron = async () => (await import('../server/services/reports')).patronLive(false);

describe('kasanın özetinde şubenin gün durumu', () => {
  it('gün hiç açılmadı: son sipariş yok, açılış yok, gün sonu yok (null: bilgi var ve boş)', async () => {
    const p = await patron();
    expect(p).toMatchObject({ dayOpen: false, lastOrderAt: null, openSince: null, lastDayClose: null });
    expect(gunSatirlari(subeGunu(p), { gunAcik: false, now: Date.now(), at: Date.now(), bag: 'canli' })?.ana).toBe('Bugün sipariş yok · Gün sonu alınmadı');
  });

  let dayId = '';
  let opened = 0;

  it('gün açılınca açılış anı gelir; sipariş yoksa "bugün sipariş yok"', async () => {
    await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
    const { db, schema } = await import('../server/db/client');
    const day = db.select().from(schema.businessDays).all().find((d) => !d.closedAt)!;
    dayId = day.id;
    opened = day.openedAt;
    const p = await patron();
    expect(p).toMatchObject({ dayOpen: true, lastOrderAt: null, openSince: opened, lastDayClose: null });
  });

  it('son sipariş: iptal ve açık adisyon sayılmaz; online ve platform siparişi kapanınca sayılır; dakikaya yuvarlı', async () => {
    const son = async () => (await patron()).lastOrderAt;
    const t1 = dk(50);
    await adisyon(dayId, { closedAt: t1 + 17_000 });
    expect(await son()).toBe(t1);
    // Daha geç ama iptal edilmiş, birleştirilmiş, açık, tutarsız: sayılmaz
    await adisyon(dayId, { closedAt: dk(40), status: 'iptal', cancelReason: 'Yanlış giriş' });
    await adisyon(dayId, { closedAt: dk(39), status: 'birlesti' });
    await adisyon(dayId, { closedAt: null, status: 'acik', total: 8_000, paid: 0 });
    await adisyon(dayId, { closedAt: dk(38), total: 0, paid: 0 });
    expect(await son()).toBe(t1);
    // Sitede iptal ve iade edilen online sipariş sayılmaz
    await adisyon(dayId, { closedAt: dk(30), type: 'online', source: 'laffogato', extId: 'ord-9001', extOutcome: 'cancelled', extPaid: true });
    await adisyon(dayId, { closedAt: dk(29), type: 'online', source: 'laffogato', extId: 'ord-9002', extOutcome: 'refunded', extPaid: true });
    expect(await son()).toBe(t1);
    // Tamamlanan online sipariş kapanınca sayılır
    const t2 = dk(20);
    await adisyon(dayId, { closedAt: t2 + 5_000, type: 'online', source: 'laffogato', extId: 'ord-9003', extOutcome: 'completed', extPaid: true });
    expect(await son()).toBe(t2);
    // Paket platformu siparişi (kasada adisyon) kapanınca sayılır
    const t3 = dk(10);
    await adisyon(dayId, { closedAt: t3 + 59_000, type: 'paket', platform: 'yemeksepeti', platformCode: 'YS-12' });
    expect(await son()).toBe(t3);
  });

  it('özet alanları taşır; kasa ve bulut aynı değeri okur (subeGunu)', async () => {
    const { buildSnapshot } = await import('../server/sync/cloud');
    const snap = buildSnapshot();
    const p = snap.patron as unknown as Record<string, unknown>;
    expect(p).toMatchObject({ lastOrderAt: dk(10), openSince: opened, lastDayClose: null, lastClose: null });
    expect(subeGunu(p)).toEqual({ so: dk(10), ac: opened, gs: null });
    const s = gunSatirlari(subeGunu(p), { gunAcik: true, now: Date.now(), at: Date.now(), bag: 'canli' })!;
    expect(s.ana).toMatch(/^Son sipariş (\d{1,2} \S+ )?\d\d:\d\d · Gün açık · (\d{1,2} \S+ )?\d\d:\d\d'(ten|den|dan|tan) beri$/);
    expect(s.onceki).toBeNull();
  });

  it('itme sıklığı değişmez: değişmeyen özet gitmez (gün açıkken yalnız nabız iter: o değişmedi); iptal ve açık adisyon özeti değiştirmez; kapanan sipariş değiştirir', async () => {
    const { pushSnapshot, resetCloudSync } = await import('../server/sync/cloud');
    resetCloudSync();
    pushes = [];
    expect(await pushSnapshot()).toBe('sent');
    expect(await pushSnapshot()).toBe('unchanged');
    expect(pushes).toHaveLength(1);
    expect(pushes[0]!.patron).toMatchObject({ lastOrderAt: dk(10), openSince: opened });
    // İptal edilen adisyon: son sipariş aynı, özet aynı, itme yok
    await adisyon(dayId, { closedAt: dk(1), status: 'iptal', cancelReason: 'Yanlış giriş' });
    expect(await pushSnapshot()).toBe('unchanged');
    // Yeni sipariş kapandı: ciro da değişir, tek itme
    const t4 = dk(1);
    await adisyon(dayId, { closedAt: t4 + 1_000 });
    expect(await pushSnapshot()).toBe('sent');
    expect(pushes).toHaveLength(2);
    expect(pushes[1]!.patron).toMatchObject({ lastOrderAt: t4 });
    expect(await pushSnapshot()).toBe('unchanged');
  });

  it('gün sonu alınınca: açılış null, son gün sonu saat ve Z no ile; son sipariş günün sonuncusu kalır', async () => {
    const { db, schema } = await import('../server/db/client');
    // Kasanın açık adisyonu gün sonunu engeller
    db.update(schema.orders).set({ status: 'iptal', closedAt: Date.now() }).where(eq(schema.orders.status, 'acik')).run();
    const r = await h.ok<{ day: { id: string; zNo: number; closedAt: number } }>('kasa', 'POST', '/cash/day/close', { countedCash: 0 });
    const day = db.select().from(schema.businessDays).where(eq(schema.businessDays.id, r.day.id)).get()!;
    const p = await patron();
    expect(p).toMatchObject({ dayOpen: false, openSince: null, lastDayClose: { at: day.closedAt, zNo: day.zNo, date: day.date } });
    expect(p.lastOrderAt).toBe(dk(1));
    const { buildSnapshot } = await import('../server/sync/cloud');
    const snap = buildSnapshot().patron as unknown as Record<string, unknown>;
    // Eski Uzaktan'ın okuduğu gün sonu kartı aynı kapanışı gösterir
    expect(snap.lastClose).toMatchObject({ closedAt: day.closedAt, zNo: day.zNo, date: day.date });
    expect(subeGunu(snap)).toEqual({ so: dk(1), ac: null, gs: { at: day.closedAt, z: day.zNo, d: day.date } });
    const s = gunSatirlari(subeGunu(snap), { gunAcik: false, now: Date.now(), at: Date.now(), bag: 'canli' })!;
    expect(s.ana).toMatch(/^Son sipariş (\d{1,2} \S+ )?\d\d:\d\d · Gün sonu: (\d{1,2} \S+ )?\d\d:\d\d · Z \d+$/);
  });
});
