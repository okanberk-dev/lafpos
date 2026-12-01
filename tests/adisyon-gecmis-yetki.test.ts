import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { OrderDTO } from '@shared/types';
import { type Harness, startApp } from './harness';

/**
 * Genel denetim (1 Aralık 2026): `GET /api/orders` ve `/api/orders/:id` hiçbir yetki aramıyordu; oturum açan her rol
 * (garson, kurye, mutfak) `?status=kapali&limit=500` ya da `?dayId=<eski gün>` ile geçmiş günlerin kapanan adisyonlarını
 * kalem ve toplamlarıyla alıyordu. Kapanan adisyonların ayrı ucu (`/history/orders`) dünün kapananlarını `rapor.gor`'a
 * bağlıyordu: iki uç aynı kuralı izler. Bugünün açık ve kapananı (satış, mutfak, kurye ve garson akışları) etkilenmez.
 */
let h: Harness;
const yesterday = new Date(Date.now() - 2 * 86_400_000).toISOString().slice(0, 10);
const OLD_DAY = 'eski-gun-adisyon';
let todayClosed = '';
let todayOpen = '';
let oldClosed = '';

const product = (name: string) => h.boot.products.find((p) => p.name === name)!;
const method = (name: string) => h.boot.paymentMethods.find((m) => m.name === name)!;

async function sell(who: string, type: 'tezgah' | 'gelal', pay: boolean) {
  const o = await h.ok<OrderDTO>(who, 'POST', '/orders', type === 'gelal' ? { type, deliveryName: 'Test Müşteri' } : { type });
  const s = await h.ok<OrderDTO>(who, 'POST', `/orders/${o.id}/items`, { items: [{ productId: product('Türk Kahvesi').id, qty: 1 }] });
  if (pay) await h.ok(who, 'POST', `/orders/${o.id}/payments`, { methodId: method('Nakit').id, amount: s.total });
  return o.id;
}

beforeAll(async () => {
  h = await startApp();
  await h.login('bar', '3333');
  await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
  todayClosed = await sell('kasa', 'tezgah', true);
  todayOpen = await sell('kasa', 'gelal', false);
  oldClosed = await sell('kasa', 'tezgah', true);
  // Dünün (kapanmış) gününe ait kapanan adisyon
  const { db, schema } = await import('../server/db/client');
  const { eq } = await import('drizzle-orm');
  db.insert(schema.businessDays).values({ id: OLD_DAY, date: yesterday, zNo: 901, openedAt: Date.now() - 2 * 86_400_000, closedAt: Date.now() - 86_400_000 }).run();
  db.update(schema.orders).set({ dayId: OLD_DAY }).where(eq(schema.orders.id, oldClosed)).run();
});
afterAll(() => h.cleanup());

const ids = (rows: OrderDTO[]) => rows.map((r) => r.id);

describe('GET /orders: bugünün akışları personele açık', () => {
  it.each(['garson', 'kasa', 'bar'])('%s: açık adisyonlar ve bugünün kapananları gelir, eski gün gelmez', async (who) => {
    expect(ids(await h.ok<OrderDTO[]>(who, 'GET', '/orders?status=acik&limit=200'))).toContain(todayOpen);
    const closed = ids(await h.ok<OrderDTO[]>(who, 'GET', '/orders?status=kapali&limit=500'));
    expect(closed).toContain(todayClosed);
    expect(closed).not.toContain(oldClosed);
    // Siparişler ekranının Teslim sekmesi ve tümü
    expect((await h.call(who, 'GET', '/orders?status=kapali&type=tezgah,gelal&ready=1&limit=200')).status).toBe(200);
    expect(ids(await h.ok<OrderDTO[]>(who, 'GET', '/orders?status=tum&limit=500'))).not.toContain(oldClosed);
  });

  it('açık günün kimliyle sorgu personele de açık', async () => {
    const dayId = (await h.ok<{ day: { id: string } }>('garson', 'GET', '/bootstrap')).day.id;
    expect(ids(await h.ok<OrderDTO[]>('garson', 'GET', `/orders?status=kapali&dayId=${dayId}`))).toContain(todayClosed);
  });
});

describe('GET /orders: geçmiş gün rapor yetkisi ister', () => {
  it.each(['garson', 'kasa', 'bar'])('%s: eski günün kimliği 403', async (who) => {
    expect((await h.call(who, 'GET', `/orders?status=kapali&dayId=${OLD_DAY}`)).status).toBe(403);
    expect((await h.call(who, 'GET', `/orders?status=tum&dayId=${OLD_DAY}&limit=500`)).status).toBe(403);
  });

  it('rapor.gor'+"'lu yönetici eski günü alır", async () => {
    expect(ids(await h.ok<OrderDTO[]>('mudur', 'GET', `/orders?status=kapali&dayId=${OLD_DAY}`))).toEqual([oldClosed]);
    expect(ids(await h.ok<OrderDTO[]>('patron', 'GET', `/orders?status=kapali&dayId=${OLD_DAY}`))).toEqual([oldClosed]);
  });

  it('açık gün yokken yetkisiz kullanıcı yine yalnız bugünün iş tarihindeki günü görür; yönetici hepsini', async () => {
    const { db, schema } = await import('../server/db/client');
    const { isNull } = await import('drizzle-orm');
    const open = db.select().from(schema.businessDays).where(isNull(schema.businessDays.closedAt)).get()!;
    // Gün kapandı (aynı tarih): açık gün yok
    db.update(schema.businessDays).set({ closedAt: Date.now() }).where(isNull(schema.businessDays.closedAt)).run();
    try {
      for (const who of ['garson', 'kasa', 'bar']) {
        const closed = ids(await h.ok<OrderDTO[]>(who, 'GET', '/orders?status=kapali&limit=500'));
        expect(closed, who).toContain(todayClosed);
        expect(closed, who).not.toContain(oldClosed);
        expect(ids(await h.ok<OrderDTO[]>(who, 'GET', '/orders?status=tum&limit=500')), who).not.toContain(oldClosed);
        // Bugünün (kapanmış) gününün kimliği de açık
        expect((await h.call(who, 'GET', `/orders?status=kapali&dayId=${open.id}`)).status, who).toBe(200);
      }
      // Yönetici açık gün yokken geçmişi de alır
      expect(ids(await h.ok<OrderDTO[]>('mudur', 'GET', '/orders?status=kapali&limit=500'))).toEqual(expect.arrayContaining([todayClosed, oldClosed]));
    } finally {
      db.update(schema.businessDays).set({ closedAt: null }).where((await import('drizzle-orm')).eq(schema.businessDays.id, open.id)).run();
    }
  });
});

describe('GET /orders/:id', () => {
  it.each(['garson', 'kasa', 'bar'])('%s: bugünün açık ve kapanan adisyonu gelir, eski günün kapananı 403', async (who) => {
    expect((await h.ok<OrderDTO>(who, 'GET', `/orders/${todayOpen}`)).id).toBe(todayOpen);
    expect((await h.ok<OrderDTO>(who, 'GET', `/orders/${todayClosed}`)).id).toBe(todayClosed);
    expect((await h.call(who, 'GET', `/orders/${oldClosed}`)).status).toBe(403);
  });

  it('rapor.gor ile eski günün adisyonu gelir; olmayan adisyon 404', async () => {
    expect((await h.ok<OrderDTO>('mudur', 'GET', `/orders/${oldClosed}`)).id).toBe(oldClosed);
    expect((await h.ok<OrderDTO>('patron', 'GET', `/orders/${oldClosed}`)).items.length).toBe(1);
    expect((await h.call('garson', 'GET', '/orders/yok-boyle-adisyon')).status).toBe(404);
  });

  it('açık adisyon başka güne yazılmış olsa da (satış sürüyor) personele açık kalır', async () => {
    const { db, schema } = await import('../server/db/client');
    const { eq } = await import('drizzle-orm');
    db.update(schema.orders).set({ dayId: OLD_DAY }).where(eq(schema.orders.id, todayOpen)).run();
    try {
      expect((await h.call('garson', 'GET', `/orders/${todayOpen}`)).status).toBe(200);
    } finally {
      const day = db.select().from(schema.businessDays).where((await import('drizzle-orm')).isNull(schema.businessDays.closedAt)).get()!;
      db.update(schema.orders).set({ dayId: day.id }).where(eq(schema.orders.id, todayOpen)).run();
    }
  });
});

describe('POST /orders/:id/bill', () => {
  it('eski günün kapanmış adisyonunda rapor.gor ister; bugünün adisyonunda garson yazdırır', async () => {
    expect((await h.call('garson', 'POST', `/orders/${oldClosed}/bill`)).status).toBe(403);
    expect((await h.call('garson', 'POST', `/orders/${todayOpen}/bill`)).status).toBe(200);
    expect((await h.call('garson', 'POST', `/orders/${todayClosed}/bill`)).status).toBe(200);
  });
});

describe('satış akışı bozulmaz', () => {
  it('garson adisyon açar, kalem ekler, adisyonu okur; kasiyer öder ve kapananı okur', async () => {
    const o = await h.ok<OrderDTO>('garson', 'POST', '/orders', { type: 'tezgah' });
    const s = await h.ok<OrderDTO>('garson', 'POST', `/orders/${o.id}/items`, { items: [{ productId: product('Latte').id, size: 'M', qty: 1 }] });
    expect((await h.ok<OrderDTO>('garson', 'GET', `/orders/${o.id}`)).items.length).toBe(1);
    await h.ok('kasa', 'POST', `/orders/${o.id}/payments`, { methodId: method('Nakit').id, amount: s.total });
    expect((await h.ok<OrderDTO>('kasa', 'GET', `/orders/${o.id}`)).status).toBe('kapali');
    expect(ids(await h.ok<OrderDTO[]>('garson', 'GET', '/orders?status=kapali&limit=200'))).toContain(o.id);
  });
});
