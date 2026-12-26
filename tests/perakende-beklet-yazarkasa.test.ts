import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { OrderDTO } from '@shared/types';
import { type Harness, PINS, startApp } from './harness';

/**
 * Bekleyen satış yazarkasaya da gönderilmez (KS03; server/okc/service.ts `sendOrderToDevice`). Türkiye'deki mağaza
 * kasasında (iş türü perakende) yazarkasa kapısı açıktır ve cihaza gönderim bir ödeme yoludur (mağaza ekranının ödeme
 * penceresi, kasa asistanı): bekletilmiş satış cihaza giderse cihazda ödenip kapanır, bekletme satırı yerinde kalırdı.
 * Gönderim 409 `bekleyen_satis` alır, cihaz sepeti yazılmaz; geri çağrılınca gönderim ve cihazda ödeme çalışır. Cihazdan
 * gelen sonuç (`applyResult`) reddedilmez: cihazda çekilmiş para kayıtsız kalırdı; kilit sepet yazılmadan önce durur.
 */

const PERAKENDE_TR = { v: 1, ulke: 'TR', isTuru: 'perakende', sektor: 'ev_yasam', paraBirimi: 'TRY', yerel: 'tr-TR', kesir: 2, dil: 'tr', ozellikler: ['barkod'] };

let h: Harness;
let client: typeof import('../server/db/client');
beforeAll(async () => {
  h = await startApp();
  client = await import('../server/db/client');
}, 60_000);
afterAll(() => h?.cleanup());

type Hata = { code: string; error: string };
type Gonderim = { receipt: { id: string; amount: number; status: string }; order: OrderDTO };
/** Bütün tabloların dökümü: reddedilen gönderim hiçbir satır yazmaz ve değiştirmez */
const dokum = () => {
  const adlar = client.db.all<{ name: string }>(sql.raw("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name"));
  // Oturumun son görülme anı her istekte yenilenir
  return JSON.stringify(adlar.filter((a) => a.name !== 'sessions').map((a) => [a.name, client.db.all(sql.raw(`SELECT * FROM "${a.name}" ORDER BY rowid`))]));
};

describe('Türkiye mağazasında bekleyen satış ve yazarkasa', () => {
  let urun = '';

  it('mağaza profili gelir (gün kapalı, satış yok); yazarkasa simülatörü kurulur', async () => {
    const { profilYanittanHaber } = await import('../server/sync/panel-profil');
    expect(profilYanittanHaber({ ok: true, profil: PERAKENDE_TR })).toBe('uygulandi');
    for (const [who, pin] of Object.entries(PINS)) await h.login(who, pin).catch(() => undefined);
    const kat = (await h.ok<{ categories: { id: string; extSource: string | null }[] }>('patron', 'GET', '/admin/menu')).categories.find((c) => !c.extSource)!.id;
    urun = (await h.ok<{ id: string }>('patron', 'POST', '/admin/products', { categoryId: kat, kdvRate: 20, name: 'Havlu', price: 21_500 })).id;
    await h.ok('patron', 'PUT', '/okc/settings', { provider: 'simulator', mode: 'anlik' });
    await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
  });

  it('bekleyen satış cihaza gönderilmez: 409 bekleyen_satis, sepet yazılmaz; geri çağrılınca gönderilir ve cihazda ödenir', async () => {
    const o = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah' });
    await h.ok('kasa', 'POST', `/orders/${o.id}/items`, { items: [{ productId: urun, qty: 2 }] });
    await h.ok('kasa', 'POST', `/orders/${o.id}/beklet`, {});
    const once = dokum();
    for (const kim of ['kasa', 'patron']) {
      const r = await h.call<Hata>(kim, 'POST', `/okc/orders/${o.id}/send`, { items: null });
      expect([r.status, r.json.code, r.json.error], kim).toEqual([409, 'bekleyen_satis', 'Bu satış bekliyor: ürün eklemek ya da ödeme almak için önce “Satışa devam et”e basın']);
    }
    expect(dokum()).toBe(once);
    expect(await h.ok<unknown[]>('kasa', 'GET', '/okc/simulator/baskets')).toEqual([]);

    await h.ok('kasa', 'POST', `/orders/${o.id}/geri-cagir`, {});
    const g = await h.ok<Gonderim>('kasa', 'POST', `/okc/orders/${o.id}/send`, { items: null });
    expect(g.receipt.amount).toBe(43_000);
    await h.ok('kasa', 'POST', `/okc/simulator/baskets/${g.receipt.id}/pay`, { payments: [{ type: 1, amount: g.receipt.amount }] });
    // Kör kasada kasiyerin yanıtı ödemeleri göstermez: patron okur
    const son = await h.ok<OrderDTO>('patron', 'GET', `/orders/${o.id}`);
    expect([son.status, son.payments.length, son.payments[0]?.amount]).toEqual(['kapali', 1, 43_000]);
    expect(client.db.select().from(client.schema.parkedSales).where(eq(client.schema.parkedSales.orderId, o.id)).get()).toBeUndefined();
  });

  it('fiyatsız satırı olan satış da cihaza gönderilmez: 409 fiyatsiz_satir, sepet yazılmaz', async () => {
    const o = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah' });
    const satir = (await h.ok<OrderDTO>('kasa', 'POST', `/orders/${o.id}/items`, { items: [{ productId: urun, qty: 1 }] })).items[0]!;
    await h.ok('kasa', 'POST', `/orders/${o.id}/items`, { items: [{ productId: urun, qty: 1, note: 'ayrı' }] });
    client.db.update(client.schema.orderItems).set({ unitPrice: 0, basePrice: 0 }).where(eq(client.schema.orderItems.id, satir.id)).run();
    const once = dokum();
    const r = await h.call<Hata>('kasa', 'POST', `/okc/orders/${o.id}/send`, { items: null });
    expect([r.status, r.json.code]).toEqual([409, 'fiyatsiz_satir']);
    expect(dokum()).toBe(once);
  });

  it('ödemesi iptal edilip yeniden açılan satış, içinde eski fiyatsız satır olsa da cihaza gönderilir', async () => {
    const o = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah' });
    const satir = (await h.ok<OrderDTO>('kasa', 'POST', `/orders/${o.id}/items`, { items: [{ productId: urun, qty: 1 }] })).items[0]!;
    await h.ok('kasa', 'POST', `/orders/${o.id}/payments`, { methodId: h.boot.paymentMethods.find((m) => m.kind === 'nakit')!.id, amount: 21_500 });
    const S = client.schema.orderItems;
    client.db.insert(S).values({ ...client.db.select().from(S).where(eq(S.id, satir.id)).get()!, id: 'eski-fiyatsiz', name: 'Vazo', unitPrice: 0, basePrice: 0, paidQty: 0 }).run();
    const odeme = (await h.ok<OrderDTO>('patron', 'GET', `/orders/${o.id}`)).payments[0]!;
    await h.ok('mudur', 'POST', `/orders/${o.id}/payments/${odeme.id}/refund`, { reason: 'Yanlış tür' });
    const g = await h.ok<Gonderim>('kasa', 'POST', `/okc/orders/${o.id}/send`, { items: null });
    expect(g.receipt.amount).toBe(21_500);
  });
});
