import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDays, businessDate } from '@shared/time';
import { type Harness, startApp } from './harness';

/**
 * Günün şirket kartı harcamaları silinince panele boş liste gider (panelin B-04'ü). Panel `companyCardExpenses`
 * taşımayan gövdede o günün kart kayıtlarına dokunmaz, `[]` taşıyanda hepsini kaldırır. Kasa alanı yalnız harcama
 * varken gönderiyordu: günün tek kart harcaması silinince sonraki gövdede alan yoktu ve panel eski kaydı tutuyordu.
 * Alan bir gün için panele bir kez gittiyse (iz `sync_state`'te; izden önceki sürümün gönderdiği gün giden kutusunun
 * gönderilmiş kaydından okunur) liste boşalınca `[]` gider. Hiç kart harcaması gitmemiş günün gövdesi eskisi gibi alansız.
 */

type Body = { date: string; revision: number; cashMoves: unknown[]; companyCardExpenses?: { id: string; amount: number }[] };

let h: Harness;
let panel: Server;
const pushes: Body[] = [];
const today = businessDate(Date.now());
let back = 0;

beforeAll(async () => {
  panel = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      const url = new URL(req.url ?? '/', 'http://x');
      const body = raw ? (JSON.parse(raw) as Body) : null;
      let reply: { status: number; body: unknown } = { status: 404, body: { error: 'not_found' } };
      if (url.pathname === '/api/pos/gun' && body) {
        pushes.push(body);
        reply = { status: 200, body: { ok: true, date: body.date, counted: true } };
      } else if (url.pathname === '/api/panel/pos/devir') reply = { status: 200, body: { version: 1, date: url.searchParams.get('date'), nextOpening: null } };
      res.writeHead(reply.status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(reply.body));
    });
  });
  await new Promise<void>((r) => panel.listen(0, '127.0.0.1', r));
  h = await startApp({ LAFMALIYET_URL: `http://127.0.0.1:${(panel.address() as AddressInfo).port}`, LAFMALIYET_SYNC_SECRET: 'k'.repeat(48) });
  const { updateSettings } = await import('../server/lib/settings');
  updateSettings({ demoMode: false });
  updateSettings({ okcProvider: 'kapali' });
});

afterAll(() => {
  panel.close();
  h.cleanup();
});

async function mod() {
  const { db, schema } = await import('../server/db/client');
  const { eq, isNull } = await import('drizzle-orm');
  const lm = await import('../server/sync/lafmaliyet');
  const settings = await import('../server/lib/settings');
  return { db, schema, eq, isNull, lm, settings };
}

/** Yeni gün açar; `cards` kadar şirket kartı harcaması yazar; günü geçmiş bir tarihe alıp kapatır ve gönderir */
async function closedDay(cards: number[]): Promise<{ id: string; date: string }> {
  const { db, schema, eq, lm } = await mod();
  const id = (await h.ok<{ id: string }>('mudur', 'POST', '/cash/day/open', { openingCash: 1000, reason: 'deneme' })).id;
  for (const amount of cards) await h.ok('kasa', 'POST', '/cash/movements', { kind: 'harcama', amount, description: 'Kartla bakım', payment: 'sirket_karti' });
  await h.ok('kasa', 'POST', '/cash/movements', { kind: 'harcama', amount: 500, description: 'Süt (nakit)' });
  const date = addDays(today, -90 + ++back);
  db.update(schema.businessDays).set({ date }).where(eq(schema.businessDays.id, id)).run();
  const day = (await h.ok<{ summary: { expectedCash: number } | null }>('mudur', 'GET', '/cash/day')).summary!;
  await h.ok('mudur', 'POST', '/cash/day/close', { countedCash: day.expectedCash });
  await lm.flushOutbox();
  return { id, date };
}

/** Kasada harcamaları siler (kasada tek hareketi silen bir yol yok; panelin gördüğü durum aynı) ve günü yeniden gönderir */
async function dropCardsAndResend(dayId: string, date: string): Promise<Body> {
  const { db, schema, eq, lm } = await mod();
  for (const m of db.select().from(schema.cashMovements).where(eq(schema.cashMovements.dayId, dayId)).all())
    if (m.payment === 'sirket_karti') db.delete(schema.cashMovements).where(eq(schema.cashMovements.id, m.id)).run();
  expect(lm.enqueueDay(dayId)).toBe(`gun:${date}`);
  await lm.flushOutbox();
  const last = pushes.at(-1)!;
  expect(last.date).toBe(date);
  return last;
}

describe('Şirket kartı: alan bir kez gittiyse boşalınca [] gider', () => {
  it('günün tek kart harcaması silinince yeniden gönderimde `companyCardExpenses: []` gider (panel kaydı kaldırır)', async () => {
    const { id, date } = await closedDay([125000]);
    const first = pushes.at(-1)!;
    expect(first.date).toBe(date);
    expect(first.companyCardExpenses?.map((m) => m.amount)).toEqual([1250]);

    const second = await dropCardsAndResend(id, date);
    expect(second.revision).toBe(2);
    expect(second.companyCardExpenses).toEqual([]);
    // Alan eski yerinde: cashMoves'un hemen ardından
    const keys = Object.keys(second);
    expect(keys[keys.indexOf('cashMoves') + 1]).toBe('companyCardExpenses');

    // Sonraki gönderimler de [] (iz kalıcı)
    const { lm } = await mod();
    lm.enqueueDay(id);
    await lm.flushOutbox();
    expect(pushes.at(-1)!.companyCardExpenses).toEqual([]);
  });

  it('hiç kart harcaması gitmemiş gün: gövde eskisi gibi alansız, yeniden gönderimde de', async () => {
    const { id, date } = await closedDay([]);
    expect('companyCardExpenses' in pushes.at(-1)!).toBe(false);
    const again = await dropCardsAndResend(id, date);
    expect('companyCardExpenses' in again).toBe(false);
    const { lm } = await mod();
    expect('companyCardExpenses' in lm.buildDayPayload(id)).toBe(false);
  });

  it('alanı taşımayan gövde iz bırakmaz', async () => {
    const { settings } = await mod();
    const before = settings.getSyncState<string[]>('lafmaliyet.kartAlani') ?? [];
    const { date } = await closedDay([]);
    expect(settings.getSyncState<string[]>('lafmaliyet.kartAlani') ?? []).toEqual(before);
    expect(before).not.toContain(date);
  });

  it('izden önceki sürümün gönderdiği gün: giden kutusunun gönderilmiş kaydı alanı taşıyorsa [] gider', async () => {
    const { id, date } = await closedDay([90000]);
    expect(pushes.at(-1)!.companyCardExpenses?.length).toBe(1);
    // Eski sürüm izi yazmazdı: iz silinir, giden kutusunun gönderilmiş kaydı kalır
    const { db, schema, eq } = await mod();
    db.delete(schema.syncState).where(eq(schema.syncState.key, 'lafmaliyet.kartAlani')).run();
    const again = await dropCardsAndResend(id, date);
    expect(again.companyCardExpenses).toEqual([]);
  });

  it('yoldaki ilk gövde 200 alırken kuyruğa giren alansız gövde gönderim anında [] taşır', async () => {
    const { id, date } = await closedDay([]);
    const { db, schema, eq, lm, settings } = await mod();
    // Alansız gövde kuyrukta; bu arada aynı günün alanlı gövdesi kabul edilmiş (iz yazıldı)
    lm.enqueueDay(id);
    const row = db.select().from(schema.outbox).all().filter((o) => o.dedupeKey === `gun:${date}` && !o.sentAt).at(-1)!;
    expect('companyCardExpenses' in (row.payload as Record<string, unknown>)).toBe(false);
    settings.setSyncState('lafmaliyet.kartAlani', [...(settings.getSyncState<string[]>('lafmaliyet.kartAlani') ?? []), date]);
    await lm.flushOutbox();
    const sent = pushes.at(-1)!;
    expect(sent.date).toBe(date);
    expect(sent.companyCardExpenses).toEqual([]);
    const keys = Object.keys(sent);
    expect(keys[keys.indexOf('cashMoves') + 1]).toBe('companyCardExpenses');
    // Gönderilen hâli saklanır
    const stored = db.select().from(schema.outbox).where(eq(schema.outbox.id, row.id)).get()!;
    expect((stored.payload as Body).companyCardExpenses).toEqual([]);
  });
});
