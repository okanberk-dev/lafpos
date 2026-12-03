import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { amountForItems, itemPayLines } from '@shared/order-calc';
import type { OrderDTO } from '@shared/types';
import { pavoOrderNo, pavoTiming } from '../server/okc/providers/pavo';
import { type FakePavo, startFakePavo } from './fake-pavo';
import { type Harness, startApp } from './harness';

/**
 * Pavo'da cihaz dışında (telefondan) alınan yemek kartı: Pavo'nun belgesinde işlem başlatmayan yemek kartı kaydı yok,
 * cihaza hiçbir şey gitmez, ödeme AsilPOS'a yazılır; POS'a geri alınınca eşlenen araçla bugünkü gibi
 * (docs/04-YAZARKASA.md §10)
 */

describe('Pavo (sahte cihaz): cihaz dışı yemek kartı cihaza gitmez', () => {
  let device: FakePavo;
  let h: Harness;
  beforeAll(async () => {
    pavoTiming.sendWaitMs = 300;
    pavoTiming.askEveryMs = 0;
    device = await startFakePavo();
    device.mediatorsData = [
      { Mediator: 1, Name: 'Nakit' },
      { Mediator: 2, Name: 'Kredi Kartı' },
      { Mediator: 5, Name: 'MULTINET' },
    ];
    h = await startApp({ PAVO_URL: device.url, PAVO_SERIAL: device.serial, PAVO_FINGERPRINT: 'AsilPOS-test' });
    await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
    await h.ok('patron', 'PUT', '/okc/settings', { provider: 'pavo' });
    await h.ok('patron', 'POST', '/okc/pair');
    const multinet = h.boot.paymentMethods.find((m) => m.channel === 'multinet')!;
    await h.ok('patron', 'PUT', '/okc/settings', { pavoMediatorMethods: { '5': multinet.id } });
  });
  afterAll(async () => {
    await device.close();
    h.cleanup();
  });
  const newOrder = async () => {
    const product = h.boot.products.find((p) => p.name === 'Türk Kahvesi')!;
    const o = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah' });
    return h.ok<OrderDTO>('kasa', 'POST', `/orders/${o.id}/items`, { items: [{ productId: product.id, qty: 1 }] });
  };
  const sales = () => device.requests.filter((r) => r.path === '/CompleteSale').length;

  it('eşlenmiş olsa da cihaz dışı yemek kartı Pavo’ya gitmez (açılış verisinde yok, gönderim 409); ödeme AsilPOS’a yazılır', async () => {
    const multinet = h.boot.paymentMethods.find((m) => m.channel === 'multinet')!;
    const boot = await h.ok<{ integrations: { okc: { mealMethods?: string[] } } }>('kasa', 'GET', '/bootstrap');
    expect(boot.integrations.okc.mealMethods).toEqual([]);
    const st = await h.ok<{ mealExternal: Record<string, { send: boolean; why?: string }> }>('patron', 'GET', '/okc/status');
    expect(st.mealExternal[multinet.id]).toMatchObject({ send: false, why: 'baglanti' });
    const o = await newOrder();
    const before = sales();
    const r = await h.call<{ code: string }>('kasa', 'POST', `/okc/orders/${o.id}/send`, { odeme: 'yemek', methodId: multinet.id });
    expect(r.status).toBe(409);
    expect(r.json.code).toBe('okc_meal_external');
    expect(sales()).toBe(before);
    const paid = await h.ok<{ closed: boolean }>('kasa', 'POST', `/orders/${o.id}/payments`, { methodId: multinet.id, amount: o.total, tip: 0 });
    expect(paid.closed).toBe(true);
  });

  it('POS’a geri alınınca bugünkü gibi: eşlenen araçla (Mediator 5) gider, cihazın ödemesi o yemek kartına yazılır', async () => {
    const multinet = h.boot.paymentMethods.find((m) => m.channel === 'multinet')!;
    await h.ok('patron', 'PATCH', `/admin/payment-methods/${multinet.id}`, { collectVia: 'cihaz' });
    const boot = await h.ok<{ integrations: { okc: { mealMethods?: string[] } } }>('kasa', 'GET', '/bootstrap');
    expect(boot.integrations.okc.mealMethods).toEqual([multinet.id]);
    const o = await newOrder();
    const sent = await h.ok<{ receipt: { id: string } }>('kasa', 'POST', `/okc/orders/${o.id}/send`, { odeme: 'yemek', methodId: multinet.id });
    const body = device.requests.filter((r) => r.path === '/CompleteSale').at(-1)!.body as { Sale?: { PaymentInformations?: unknown } } & { PaymentInformations?: unknown };
    expect(body.Sale?.PaymentInformations ?? body.PaymentInformations).toEqual([{ Mediator: 5, Amount: o.total / 100, CurrencyCode: 'TRY', ExchangeRate: 1 }]);
    device.pay(pavoOrderNo(sent.receipt.id), [{ type: 5, amount: o.total / 100 }], { invoiceNo: 'LAF2026000000301', typeName: 'Bilgi Fişi' });
    await new Promise((res) => setTimeout(res, 50));
    await h.ok('kasa', 'POST', `/okc/receipts/${sent.receipt.id}/refresh`);
    const closed = await h.ok<OrderDTO>('patron', 'GET', `/orders/${o.id}`);
    expect(closed.status).toBe('kapali');
    expect(closed.payments.map((p) => p.methodId)).toEqual([multinet.id]);
  });

  it('Ödeme türleri satırı: POS’tan eşlenen kart araçla gider; eşlemesiz kart (Pluxee) açık uyarı, kasada cihaza gitmez', async () => {
    type Row = { id: string; name: string; collectVia: string; pos?: { send: boolean; warn: boolean; note: string } };
    const rows = await h.ok<Row[]>('patron', 'GET', '/admin/payment-methods');
    const multinet = rows.find((m) => m.name === 'Multinet')!;
    expect(multinet.collectVia).toBe('cihaz');
    expect(multinet.pos).toEqual({ send: true, warn: false, note: 'Pavo’ya gider, cihazda 5 no’lu ödeme aracıyla açılır' });
    const pluxee = rows.find((m) => m.name === 'Pluxee')!;
    expect(pluxee.pos).toMatchObject({ send: false, warn: true, note: expect.stringContaining('Pavo’nun ödeme aracına eşlenmedi') });
    // Kasada da aynı karar: POS'a alınan eşlemesiz kart açılış verisinin cihaza gidenlerinde yok
    await h.ok('patron', 'PATCH', `/admin/payment-methods/${pluxee.id}`, { collectVia: 'cihaz' });
    const boot = await h.ok<{ integrations: { okc: { mealMethods?: string[] } } }>('kasa', 'GET', '/bootstrap');
    expect(boot.integrations.okc.mealMethods).toEqual([multinet.id]);
    await h.ok('patron', 'PATCH', `/admin/payment-methods/${pluxee.id}`, { collectVia: 'harici' });
  });

  // ─── Kimliksiz ya da bilinmeyen yemek kartı isteği ───

  it('yemek kartı gönderimi kartın kimliği olmadan ya da bilinmeyen / yemek kartı olmayan türle 400 alır; cihaza hiçbir şey gitmez', async () => {
    const o = await newOrder();
    const nakit = h.boot.paymentMethods.find((m) => m.kind === 'nakit')!;
    const before = sales();
    const send = (b: object) => h.call<{ code: string; error: string }>('kasa', 'POST', `/okc/orders/${o.id}/send`, b);
    const none = await send({ odeme: 'yemek' });
    expect([none.status, none.json.code]).toEqual([400, 'okc_meal_method']);
    expect(none.json.error).toContain('hangi yemek kartı olduğu belirtilmemiş');
    const unknown = await send({ odeme: 'yemek', methodId: 'yok-boyle-bir-kart' });
    expect([unknown.status, unknown.json.code]).toEqual([400, 'okc_meal_method']);
    const wrong = await send({ odeme: 'yemek', methodId: nakit.id });
    expect([wrong.status, wrong.json.code]).toEqual([400, 'okc_meal_method']);
    expect(sales()).toBe(before);
    expect(await h.ok<unknown[]>('kasa', 'GET', `/okc/orders/${o.id}/receipts`)).toEqual([]);
  });

  // ─── Bölünmüş ödeme: yemek kartı payı ile nakit payı (kalem seçerek) ───

  const splitOrder = async () => {
    const product = h.boot.products.find((p) => p.name === 'Türk Kahvesi')!;
    const created = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah' });
    const o = await h.ok<OrderDTO>('kasa', 'POST', `/orders/${created.id}/items`, { items: [{ productId: product.id, qty: 2 }] });
    const line = o.items[0]!;
    const half = amountForItems(o.totals, itemPayLines(o.items, o.payments), [{ lineId: line.id, qty: 1 }]);
    const nakit = h.boot.paymentMethods.find((m) => m.kind === 'nakit')!;
    const paid = await h.ok<{ order: OrderDTO }>('kasa', 'POST', `/orders/${o.id}/payments`, { methodId: nakit.id, amount: half, items: [{ itemId: line.id, qty: 1 }] });
    return { o: paid.order, line, half };
  };

  it('bölünmüş ödeme, POS’tan yemek kartı (eşlenmiş Multinet): Pavo’ya yalnız yemek kartı payı gider (tek adet, Mediator 5); nakit payı AsilPOS’ta kalır', async () => {
    const multinet = h.boot.paymentMethods.find((m) => m.channel === 'multinet')!;
    await h.ok('patron', 'PATCH', `/admin/payment-methods/${multinet.id}`, { collectVia: 'cihaz' });
    const { o, line, half } = await splitOrder();
    const before = sales();
    const sent = await h.ok<{ receipt: { id: string; amount: number } }>('kasa', 'POST', `/okc/orders/${o.id}/send`, { items: [{ itemId: line.id, qty: 1 }], odeme: 'yemek', methodId: multinet.id });
    expect(sales()).toBe(before + 1);
    const sale = device.sales.get(pavoOrderNo(sent.receipt.id))!.body as { AddedSaleItems: { ItemQuantity: number }[]; PaymentInformations: unknown[]; TotalPrice: number };
    // Cihazın fişinde yalnız kalan adet ve yalnız onun tutarı: nakit alınan adet ikinci kez gitmez
    expect(sale.AddedSaleItems.map((i) => i.ItemQuantity)).toEqual([1]);
    expect(sale.TotalPrice).toBe(half / 100);
    expect(sale.PaymentInformations).toEqual([{ Mediator: 5, Amount: half / 100, CurrencyCode: 'TRY', ExchangeRate: 1 }]);
    device.pay(pavoOrderNo(sent.receipt.id), [{ type: 5, amount: half / 100 }], { invoiceNo: 'LAF2026000000302', typeName: 'Bilgi Fişi' });
    await new Promise((res) => setTimeout(res, 50));
    await h.ok('kasa', 'POST', `/okc/receipts/${sent.receipt.id}/refresh`);
    const closed = await h.ok<OrderDTO>('patron', 'GET', `/orders/${o.id}`);
    expect(closed.status).toBe('kapali');
    expect(closed.payments.map((p) => [p.methodName, p.amount])).toEqual([
      ['Nakit', half],
      ['Multinet', half],
    ]);
  });

  it('bölünmüş ödeme, telefondan yemek kartı (eşlemesi olsa da): Pavo’ya hiçbir şey gitmez; yemek kartı payı da AsilPOS’a yazılır', async () => {
    const multinet = h.boot.paymentMethods.find((m) => m.channel === 'multinet')!;
    await h.ok('patron', 'PATCH', `/admin/payment-methods/${multinet.id}`, { collectVia: 'harici' });
    try {
      const { o, line, half } = await splitOrder();
      const before = sales();
      const r = await h.call<{ code: string }>('kasa', 'POST', `/okc/orders/${o.id}/send`, { items: [{ itemId: line.id, qty: 1 }], odeme: 'yemek', methodId: multinet.id });
      expect([r.status, r.json.code]).toEqual([409, 'okc_meal_external']);
      expect(sales()).toBe(before);
      expect(await h.ok<unknown[]>('kasa', 'GET', `/okc/orders/${o.id}/receipts`)).toEqual([]);
      const paid = await h.ok<{ closed: boolean }>('kasa', 'POST', `/orders/${o.id}/payments`, { methodId: multinet.id, amount: half, items: [{ itemId: line.id, qty: 1 }] });
      expect(paid.closed).toBe(true);
      const closed = await h.ok<OrderDTO>('patron', 'GET', `/orders/${o.id}`);
      expect(closed.payments.map((p) => [p.methodName, p.amount])).toEqual([
        ['Nakit', half],
        ['Multinet', half],
      ]);
      expect(sales()).toBe(before);
    } finally {
      await h.ok('patron', 'PATCH', `/admin/payment-methods/${multinet.id}`, { collectVia: 'cihaz' });
    }
  });
});
