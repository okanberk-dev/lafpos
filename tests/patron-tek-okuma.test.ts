import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Harness, startApp } from './harness';

/**
 * Patron panelinin canlı özeti (10 Aralık 2026, kasa hız ölçümü): `patronLive` bugünün adisyonlarını, kalemlerini ve
 * ödemelerini üç kez, yalnız adisyonlarını iki kez okuyordu (özet, ürünler, saatler ayrı ayrı). Buluta giden özet
 * (server/sync/cloud.ts `buildSnapshot`) bunu gün açıkken en sık 15 sn'de bir kasanın işlemcisinde çalıştırır; okuma
 * sürerken satış istekleri bekler (60 günlük hacimde ~180 ms). Artık bir hesap içinde aynı dönem bir kez okunur; sonuç aynı
 */
let h: Harness;
beforeAll(async () => {
  h = await startApp();
  const latte = h.boot.products.find((p) => p.name === 'Latte')!;
  const nakit = h.boot.paymentMethods[0]!;
  await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
  for (let i = 0; i < 3; i++) {
    const o = await h.ok<{ id: string }>('kasa', 'POST', '/orders', { type: 'tezgah' });
    const f = await h.ok<{ total: number; paid: number }>('kasa', 'POST', `/orders/${o.id}/items`, { items: [{ productId: latte.id, size: 'M', qty: 1 + i }] });
    await h.ok('kasa', 'POST', `/orders/${o.id}/payments`, { methodId: nakit.id, amount: f.total - f.paid });
  }
  await h.ok('kasa', 'POST', '/orders', { type: 'tezgah' });
}, 60_000);
afterAll(() => h?.cleanup());

describe('patronLive: bir hesapta aynı dönem bir kez okunur', () => {
  it('profili varsayılan kasada uyarı satırının alanları bugünkü gibi (kişinin adı ayrıca gitmez)', async () => {
    const latte = h.boot.products.find((p) => p.name === 'Latte')!;
    const o = await h.ok<{ id: string }>('mudur', 'POST', '/orders', { type: 'tezgah' });
    await h.ok('mudur', 'POST', `/orders/${o.id}/items`, { items: [{ productId: latte.id, size: 'M', qty: 1, priceOverride: 100 }] });
    const { alerts } = await h.ok<{ alerts: { action: string }[] }>('patron', 'GET', '/reports/patron');
    expect(Object.keys(alerts.find((a) => a.action === 'item.price_override')!)).toEqual(['id', 'at', 'severity', 'action', 'message', 'amount', 'orderId']);
    await h.ok('mudur', 'POST', `/orders/${o.id}/cancel`, { reason: 'Deneme' });
  });

  it('bugünün dönemi veritabanından bir kez okunur; yalnız adisyon isteyen okuma da onu kullanır', async () => {
    const { patronLive, raporOkumalari } = await import('../server/services/reports');
    const { today } = { today: (patronLive(false) as { date: string }).date };
    raporOkumalari.length = 0;
    patronLive(false);
    const bugun = raporOkumalari.filter((k) => k.startsWith(`${today}|${today}|`));
    expect(bugun).toHaveLength(1);
    // Aynı dönem aynı genişlikte iki kez okunmaz (yalnız adisyonla okunan dönem sonra tam okunabilir)
    expect(new Set(raporOkumalari).size).toBe(raporOkumalari.length);
  });

  it('önbellek yalnız o hesap içinde: sonraki satış bir sonraki hesapta görünür, raporlar uçtan aynı', async () => {
    const { patronLive } = await import('../server/services/reports');
    const once = patronLive(false) as { netSales: number; orders: number; open: { count: number } };
    expect(once.orders).toBe(3);
    expect(once.open.count).toBe(1);
    const latte = h.boot.products.find((p) => p.name === 'Latte')!;
    const o = await h.ok<{ id: string }>('kasa', 'POST', '/orders', { type: 'tezgah' });
    const f = await h.ok<{ total: number; paid: number }>('kasa', 'POST', `/orders/${o.id}/items`, { items: [{ productId: latte.id, size: 'M', qty: 1 }] });
    await h.ok('kasa', 'POST', `/orders/${o.id}/payments`, { methodId: h.boot.paymentMethods[0]!.id, amount: f.total - f.paid });
    const sonra = patronLive(false) as typeof once;
    expect(sonra.orders).toBe(4);
    expect(sonra.netSales).toBe(once.netSales + f.total);
    // Uç da aynı hesabı verir; özet (summaryReport) ayrı çağrıda yine okunur
    const uc = await h.ok<typeof once & { now: number }>('patron', 'GET', '/reports/patron');
    expect(uc.netSales).toBe(sonra.netSales);
    const ozet = await h.ok<{ netSales: number }>('patron', 'GET', `/reports/summary?from=${(sonra as unknown as { date: string }).date}&to=${(sonra as unknown as { date: string }).date}`);
    expect(ozet.netSales).toBe(sonra.netSales);
  });
});
