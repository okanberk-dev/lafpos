import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ClosedOrderDetailDTO } from '@shared/history';
import type { OrderDTO } from '@shared/types';
import { type Harness, PINS, startApp } from './harness';

/**
 * Eğitim gününün damgası (KP-19/2) için sunucunun payı: Siparişler'de kapanmış başka günün satışı yeniden yazdırılınca fiş o
 * günün eğitim işaretini (`business_days.trainingDay`) dökümden alır (`trainingDay: true`). Alan yalnız eğitim gününde ve
 * fişin dili Türkçe değilken gelir: Türkiye'nin yanıtı bugünkü gibi. Fişin kendisi tests/fis-gun-sonu-en.test.ts'te
 */
let h: Harness;
let id = '';
const KE = { v: 1, ulke: 'KE', isTuru: 'perakende', sektor: 'ev_yasam', paraBirimi: 'KES', yerel: 'en-KE', kesir: 0, dil: 'en', vergi: { varsayilan: 'B', kodlar: [{ kod: 'B', oran: 16 }] }, ozellikler: ['barkod', 'mobilpara', 'stok'] };

beforeAll(async () => {
  h = await startApp();
  await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
  const latte = h.boot.products.find((p) => p.name === 'Latte')!;
  const o = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah' });
  const s = await h.ok<OrderDTO>('kasa', 'POST', `/orders/${o.id}/items`, { items: [{ productId: latte.id, size: 'M', qty: 1 }] });
  await h.ok('kasa', 'POST', `/orders/${o.id}/payments`, { methodId: h.boot.paymentMethods.find((m) => m.name === 'Nakit')!.id, amount: s.total });
  id = o.id;
  // Satış dünkü kapanmış güne taşınır
  const { db, schema } = await import('../server/db/client');
  const { eq } = await import('drizzle-orm');
  db.insert(schema.businessDays).values({ id: 'egitim-gunu', date: '2026-12-01', zNo: 900, openedAt: Date.now() - 2 * 86_400_000, closedAt: Date.now() - 86_400_000, trainingDay: true }).run();
  db.update(schema.orders).set({ dayId: 'egitim-gunu' }).where(eq(schema.orders.id, id)).run();
});
afterAll(() => h.cleanup());

async function gunIsareti(trainingDay: boolean | null) {
  const { db, schema } = await import('../server/db/client');
  const { eq } = await import('drizzle-orm');
  db.update(schema.businessDays).set({ trainingDay }).where(eq(schema.businessDays.id, 'egitim-gunu')).run();
}
const dokum = () => h.ok<ClosedOrderDetailDTO>('mudur', 'GET', `/history/orders/${id}`);

describe('kapanmış satışın dökümünde günün eğitim işareti', () => {
  it('Türkiye kasasında (fiş Türkçe) alan yok: eğitim gününde de', async () => {
    const d = await dokum();
    expect(d.date).toBe('2026-12-01');
    expect('trainingDay' in d).toBe(false);
  });

  it('dili İngilizce şubede yalnız eğitim gününde; gerçek ve işaretsiz günde yok', async () => {
    // Profil gün kapalıyken uygulanır: satışsız kalan açık gün kapatılır
    const { db, schema } = await import('../server/db/client');
    const { isNull } = await import('drizzle-orm');
    db.update(schema.businessDays).set({ closedAt: Date.now(), trainingDay: true }).where(isNull(schema.businessDays.closedAt)).run();
    const { profilHaber } = await import('../server/sync/panel-profil');
    expect(['uygulandi', 'ayni']).toContain(profilHaber(KE));
    for (const [who, pin] of Object.entries(PINS)) await h.login(who, pin);
    expect((await dokum()).trainingDay).toBe(true);
    for (const isaret of [false, null]) {
      await gunIsareti(isaret);
      expect('trainingDay' in (await dokum())).toBe(false);
    }
    await gunIsareti(true);
    expect((await dokum()).trainingDay).toBe(true);
  });
});
