import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { uyariMetni } from '@shared/anomali-metni';
import type { OrderDTO } from '@shared/types';
import { type Harness, startApp } from './harness';

/**
 * Asistanın denetim izi (server/lib/asistan-izi.ts): sesli ya da yazılı asistanın yaptığı iş, ucun kendi kaydına ek olarak
 * kanalının adıyla düşer. Başlık yetki vermez; başarısız istek ve elle yapılan iş iz bırakmaz
 */
interface Kayit {
  action: string;
  message: string;
  orderId: string | null;
  userName: string | null;
}
let h: Harness;
beforeAll(async () => {
  h = await startApp();
  await h.ok('mudur', 'POST', '/cash/day/open', { openingCash: 0 });
});
afterAll(() => h.cleanup());

const izler = async () => (await h.ok<Kayit[]>('patron', 'GET', '/admin/audit?limit=200')).filter((a) => a.action.startsWith('asistan.'));

describe('asistanın denetim izi', () => {
  it('sesli ödeme ve ekleme adisyonuyla düşer; başlıksız istek düşmez, yetkisizinki ne geçer ne düşer', async () => {
    const urun = h.boot.products.find((p) => p.name === 'Filtre Kahve') ?? h.boot.products[0]!;
    const o = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah' });
    const kalem = { items: [{ productId: urun.id, size: 'M', qty: 1, optionItemIds: [] }] };
    expect((await h.call('kasa', 'POST', `/orders/${o.id}/items`, kalem)).status).toBe(200);
    expect(await izler()).toEqual([]);
    const sesli = { 'x-asistan': 'sesli' };
    const r = await h.call<OrderDTO>('kasa', 'POST', `/orders/${o.id}/items`, kalem, sesli);
    expect(r.status).toBe(200);
    // Başlık yetki vermez: oturumsuz istek ve olmayan tür reddedilir, iz bırakmaz
    expect((await h.call('', 'POST', `/orders/${o.id}/items`, kalem, sesli)).status).toBe(401);
    expect((await h.call('kasa', 'POST', `/orders/${o.id}/payments`, { methodId: 'yok', amount: r.json.total }, sesli)).status).toBeGreaterThanOrEqual(400);
    const nakit = h.boot.paymentMethods.find((m) => m.kind === 'nakit')!;
    expect((await h.call('kasa', 'POST', `/orders/${o.id}/payments`, { methodId: nakit.id, amount: r.json.total, requestId: 'izi-deneme-0001' }, { 'x-asistan': 'yazili' })).status).toBe(200);
    await h.call('kasa', 'POST', `/orders/${o.id}/items`, kalem, { 'x-asistan': 'telefon' });
    const i = await izler();
    expect(i.map((a) => [a.action, a.message, a.orderId]).sort()).toEqual([
      ['asistan.sesli', 'Asistanla ürün eklendi', o.id],
      ['asistan.yazili', 'Asistanla ödeme alındı', o.id],
    ]);
    expect(i.every((a) => a.userName)).toBe(true);
    expect(uyariMetni('en', 'Asistanla ödeme alındı', null)).toBe('Payment taken with the assistant');
  });
});
