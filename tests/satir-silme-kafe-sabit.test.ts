import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { OrderDTO } from '@shared/types';
import { type Harness, PINS, startApp } from './harness';

/**
 * Kafe kasasında (profil varsayılan: Tuzla, Marina) kalem iptalinin onay kuralı. Mağazanın "yanlış okutulan satır" kuralı
 * (tests/perakende-satir-silme.test.ts) kafeye işlemez: istasyonsuz ürün (hazır su gibi) hemen silinse de yetkili onayı
 * ister. Bu dosya kuraldan önceki kodla (0.61.0) yazılıp koşuldu; beklenen değerler kafenin o günkü davranışıdır.
 */

const DK = 60_000;
let h: Harness;
/** Sunucunun saatine eklenen süre (kalemin yazıldığı an ile iptal anı aynı saatten okunur) */
let kayma = 0;
let su = '';
let latte = '';

beforeAll(async () => {
  h = await startApp();
  const gercek = Date.now.bind(Date);
  vi.spyOn(Date, 'now').mockImplementation(() => gercek() + kayma);
  const { db, schema } = await import('../server/db/client');
  const { eq } = await import('drizzle-orm');
  // İstasyonsuz ürün: ne ürünün ne kategorisinin istasyonu var (tohumdaki hizmet kategorisi); öteki ürün bara gider
  const kat = db.select().from(schema.categories).all().find((c) => !c.extSource && !c.stationId)!;
  const urun = async (body: Record<string, unknown>) => (await h.ok<{ id: string }>('patron', 'POST', '/admin/products', { categoryId: kat.id, kdvRate: 10, ...body })).id;
  su = await urun({ name: 'Hazır Su', price: 3_000 });
  latte = await urun({ name: 'Deneme Latte', price: 12_000 });
  const bar = db.select().from(schema.stations).all()[0]!;
  db.update(schema.products).set({ stationId: bar.id }).where(eq(schema.products.id, latte)).run();
  await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
});
afterEach(() => {
  kayma = 0;
});
afterAll(() => {
  vi.restoreAllMocks();
  h.cleanup();
});

type Ozet = { voided: number; voidAfterSendCount: number };
const ozet = async () => (await h.ok<{ summary: Ozet }>('mudur', 'GET', '/cash/day')).summary;
const satirlar = (o: OrderDTO) => o.items.filter((i) => !i.voided).map((i) => `${i.qty}× ${i.name}`);
const sil = (kim: string, o: OrderDTO, ek: Record<string, unknown> = {}) =>
  h.call<OrderDTO & { code?: string }>(kim, 'POST', `/orders/${o.id}/items/${o.items[0]!.id}/void`, { reason: 'Yanlış giriş', ...ek });
const kayitlar = async (orderId: string) => {
  const { db, schema } = await import('../server/db/client');
  return db.select().from(schema.auditLog).all().filter((e) => e.action === 'item.void' && e.orderId === orderId);
};
const ac = async (productId: string, qty = 1) => {
  const o = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah' });
  return h.ok<OrderDTO>('kasa', 'POST', `/orders/${o.id}/items`, { items: [{ productId, qty }] });
};

describe('kafe kasasında kalem iptalinin onayı', () => {
  it('istasyonsuz ürünü ekleyen kasiyer hemen de olsa silemez ve azaltamaz; onayla silinince "hazırlandıktan sonra" sayılır', async () => {
    const o = await ac(su, 2);
    expect(o.items.map((i) => [i.status, i.stationId])).toEqual([['servis', null]]);
    for (const ek of [{}, { qty: 1 }]) {
      const r = await sil('kasa', o, ek);
      expect([r.status, r.json.code]).toEqual([403, 'approval_required']);
    }
    expect(satirlar(await h.ok<OrderDTO>('kasa', 'GET', `/orders/${o.id}`))).toEqual(['2× Hazır Su']);
    expect(await kayitlar(o.id)).toEqual([]);
    const once = await ozet();
    expect((await sil('kasa', o, { approverPin: PINS.mudur })).status).toBe(200);
    expect((await kayitlar(o.id)).map((e) => [e.severity, e.approverId != null, e.amount, e.data])).toEqual([['uyari', true, 6_000, { afterSend: true, fresh: false }]]);
    const sonra = await ozet();
    expect([sonra.voided - once.voided, sonra.voidAfterSendCount - once.voidAfterSendCount]).toEqual([6_000, 1]);
  });

  it('istasyonsuz ürünlü adisyonun iptali yetkili onayı ister', async () => {
    const o = await ac(su);
    const r = await h.call<{ code?: string }>('kasa', 'POST', `/orders/${o.id}/cancel`, { reason: 'Vazgeçti' });
    expect([r.status, r.json.code]).toEqual([403, 'approval_required']);
  });

  it('bara giden ürün: ilk 2 dakikada onaysız, sonra onaylı; saat geri alınınca onaysız', async () => {
    const taze = await ac(latte);
    expect(taze.items[0]!.status).toBe('yeni');
    expect((await sil('kasa', taze)).status).toBe(200);
    expect((await kayitlar(taze.id)).map((e) => [e.severity, e.approverId, e.data])).toEqual([['info', null, { afterSend: false, fresh: true }]]);
    const eski = await ac(latte);
    kayma = 2 * DK;
    expect((await sil('kasa', eski)).json.code).toBe('approval_required');
    kayma = -10 * DK;
    expect((await sil('kasa', eski)).status).toBe(200);
  });

  it('bar ekranı kapalıyken her ürün istasyonsuz yazılır: iptali yetkili onayı ister', async () => {
    const { updateSettings } = await import('../server/lib/settings');
    updateSettings({ barEnabled: false });
    try {
      const o = await ac(latte);
      expect(o.items.map((i) => [i.status, i.stationId])).toEqual([['servis', null]]);
      const r = await sil('kasa', o);
      expect([r.status, r.json.code]).toEqual([403, 'approval_required']);
    } finally {
      updateSettings({ barEnabled: true });
    }
  });
});
