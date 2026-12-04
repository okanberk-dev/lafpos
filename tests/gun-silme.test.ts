import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { OrderDTO } from '@shared/types';
import { type Harness, startApp } from './harness';

/**
 * GS1: patron deneme gününü siler (server/services/deneme.ts `deleteTrialDay`, `POST /api/cash/days/:id/delete`).
 * Yalnız patron, yalnız kapanmış ve gerçek olduğu kanıtlanmamış gün; onay günün tarihi yazılarak; önce yedek; silme
 * "Geçişi tamamla"nın yoluyla (adisyon, ödeme, gün); denetim kaydı kalır. Panele gitmiş, online siparişli ve açık gün
 * silinmez
 */
let h: Harness;
beforeAll(async () => {
  h = await startApp();
});
afterAll(() => h.cleanup());

interface Check {
  dayId: string;
  date: string;
  zNo: number;
  block: string | null;
  orders: number;
  payments: number;
  cashMovements: number;
}

async function satisliGun(): Promise<{ dayId: string; orderId: string }> {
  await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
  const o = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah' });
  const latte = h.boot.products.find((p) => p.name === 'Latte')!;
  const withItem = await h.ok<OrderDTO>('kasa', 'POST', `/orders/${o.id}/items`, { items: [{ productId: latte.id, qty: 1 }] });
  const nakit = h.boot.paymentMethods.find((m) => m.name === 'Nakit')!;
  await h.ok('kasa', 'POST', `/orders/${o.id}/payments`, { methodId: nakit.id, amount: withItem.total });
  const { day } = await h.ok<{ day: { id: string } }>('kasa', 'GET', '/cash/day');
  return { dayId: day.id, orderId: o.id };
}

describe('deneme gününü sil', () => {
  it('açık gün silinmez; yalnız patron; tarih tutmazsa hiçbir şey silinmez; tutarsa gün ve hareketleri silinir', async () => {
    const { db, schema } = await import('../server/db/client');
    const { eq } = await import('drizzle-orm');
    const { dayId, orderId } = await satisliGun();
    expect((await h.ok<Check>('patron', 'GET', `/cash/days/${dayId}/delete`)).block).toMatch(/^Açık gün silinmez/);
    await h.ok('mudur', 'POST', '/cash/day/close', { countedCash: null });
    // Yalnız patron (müdür de olsa)
    expect((await h.call('mudur', 'GET', `/cash/days/${dayId}/delete`)).status).toBe(403);
    expect((await h.call('mudur', 'POST', `/cash/days/${dayId}/delete`, { confirmDate: '2026-01-01' })).status).toBe(403);
    const c = await h.ok<Check>('patron', 'GET', `/cash/days/${dayId}/delete`);
    expect(c).toMatchObject({ dayId, block: null, orders: 1, payments: 1, cashMovements: 0 });
    // Yanlış tarih: hiçbir şey silinmez
    const wrong = await h.call<{ code: string }>('patron', 'POST', `/cash/days/${dayId}/delete`, { confirmDate: '1999-01-01' });
    expect([wrong.status, wrong.json.code]).toEqual([422, 'confirm_mismatch']);
    expect(db.select().from(schema.businessDays).where(eq(schema.businessDays.id, dayId)).get()).toBeTruthy();
    // Doğru tarih: yedek, silme, denetim kaydı
    const r = await h.ok<{ zNo: number; backup: string; counts: { orders: number; payments: number; items: number } }>('patron', 'POST', `/cash/days/${dayId}/delete`, { confirmDate: c.date });
    expect(r).toMatchObject({ zNo: c.zNo, counts: { orders: 1, payments: 1, items: 1 } });
    expect(r.backup).toMatch(/gun-silme-oncesi/);
    expect(db.select().from(schema.businessDays).where(eq(schema.businessDays.id, dayId)).get()).toBeUndefined();
    expect(db.select().from(schema.orders).where(eq(schema.orders.id, orderId)).get()).toBeUndefined();
    expect(db.select().from(schema.payments).where(eq(schema.payments.orderId, orderId)).all()).toHaveLength(0);
    expect((await h.ok<{ id: string }[]>('patron', 'GET', '/cash/days')).some((d) => d.id === dayId)).toBe(false);
    const audit = db.select().from(schema.auditLog).where(eq(schema.auditLog.action, 'day.delete')).all();
    expect(audit).toHaveLength(1);
    expect(audit[0]!.message).toMatch(new RegExp(`deneme gününü sildi: Z ${c.zNo} \\(.+\\): 1 adisyon, 1 ödeme, 0 kasa hareketi; yedek `));
    // AsilPOS Uzaktan'da tarih boşaltılmak üzere yazıldı
    const { getSyncState } = await import('../server/lib/settings');
    expect(getSyncState<string[]>('cloud.reports.silinen') ?? []).toContain(c.date);
    // Silinen gün yeniden açılabilir (aynı gün ikinci gün sayılmaz)
    await satisliGun();
    await h.ok('mudur', 'POST', '/cash/day/close', { countedCash: null });
  });

  it('panele gönderilmiş ya da online siparişli gün silinmez (nedeniyle), hiçbir şey silinmez', async () => {
    const { db, schema } = await import('../server/db/client');
    const { eq } = await import('drizzle-orm');
    const { closedToday } = await h.ok<{ closedToday: { id: string; date: string } }>('kasa', 'GET', '/cash/day');
    const dayId = closedToday.id;
    db.update(schema.businessDays).set({ exportedAt: Date.now() }).where(eq(schema.businessDays.id, dayId)).run();
    const sent = await h.ok<Check>('patron', 'GET', `/cash/days/${dayId}/delete`);
    expect(sent.block).toMatch(/Asil yönetim paneline gönderilmiş/);
    const r = await h.call<{ code: string }>('patron', 'POST', `/cash/days/${dayId}/delete`, { confirmDate: sent.date });
    expect([r.status, r.json.code]).toEqual([409, 'day_not_deletable']);
    db.update(schema.businessDays).set({ exportedAt: null }).where(eq(schema.businessDays.id, dayId)).run();
    // Online ödenmiş sipariş: müşterinin parası gerçek
    const o = db.select({ id: schema.orders.id }).from(schema.orders).where(eq(schema.orders.dayId, dayId)).get()!;
    db.update(schema.orders).set({ extPaid: true }).where(eq(schema.orders.id, o.id)).run();
    expect((await h.ok<Check>('patron', 'GET', `/cash/days/${dayId}/delete`)).block).toMatch(/online ya da paket platformu/);
    db.update(schema.orders).set({ extPaid: false }).where(eq(schema.orders.id, o.id)).run();
    // Açık hesap (veresiye) hareketi: müşteri bakiyesi bozulmasın
    db.insert(schema.customers).values({ id: 'gs1-musteri', name: 'Deneme Müşteri', createdAt: Date.now() }).run();
    db.insert(schema.customerLedger).values({ id: 'gs1-ledger', customerId: 'gs1-musteri', kind: 'duzeltme', amount: 0, dayId, createdAt: Date.now() }).run();
    expect((await h.ok<Check>('patron', 'GET', `/cash/days/${dayId}/delete`)).block).toMatch(/açık hesap/);
    db.delete(schema.customerLedger).where(eq(schema.customerLedger.id, 'gs1-ledger')).run();
    expect((await h.ok<Check>('patron', 'GET', `/cash/days/${dayId}/delete`)).block).toBeNull();
    expect(db.select().from(schema.businessDays).where(eq(schema.businessDays.id, dayId)).get()).toBeTruthy();
    expect(db.select().from(schema.auditLog).where(eq(schema.auditLog.action, 'day.delete')).all()).toHaveLength(1);
  });
});
