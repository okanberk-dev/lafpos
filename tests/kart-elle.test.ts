import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { deviceRoute, type DeviceRouteInput, offDeviceLabel, otherPosButton, otherPosCode, otherPosNote } from '@shared/odeme-fisi';
import { payConfirmFor } from '@shared/odeme-onay';
import type { OrderDTO, ZSummary } from '@shared/types';
import { type Harness, startApp } from './harness';
import { kaynakTr } from './kaynak-tr';

/**
 * "Başka POS'tan çekildi" (docs/04-YAZARKASA.md §4.2): kart yazarkasaya gidecekken kasiyer kartı başka bir POS'tan çektiyse
 * ödeme cihazsız yazılır, onay kodu nota gider, sunucu denetime yazar. Yazarkasadan geçmeyen › Kart ve banka kıyası bu
 * ödemeyi zaten doğru sayar (yeni hesap yok). Yazarkasası kapalı kasada düğme yok; alanı taşımayan eski istek bugünkü gibi.
 */

const base: DeviceRouteInput = {
  provider: 'simulator',
  mode: 'anlik',
  auto: true,
  canSend: true,
  methodKind: 'kart',
  tip: 0,
  payMode: 'tutar',
  splitActive: false,
  amount: 10000,
  remaining: 10000,
  pickedCount: 0,
  amountPaidHere: false,
};
const kart = { kind: 'kart', name: 'Kredi kartı' };

describe('düğme koşulu ve onay (saf)', () => {
  it('kart cihaza giderken görünür (tam tutar ya da kalem; Pavo, Token)', () => {
    expect(otherPosButton(deviceRoute(base), kart)).toBe(true);
    expect(otherPosButton(deviceRoute({ ...base, provider: 'pavo' }), kart)).toBe(true);
    expect(otherPosButton(deviceRoute({ ...base, provider: 'tokenkablo' }), kart)).toBe(true);
    expect(otherPosButton(deviceRoute({ ...base, payMode: 'kalem', pickedCount: 1, amount: 4000 }), kart)).toBe(true);
  });

  it('yazarkasa kapalıyken ya da otomatik gönderim yokken hiç görünmez: o kasalarda hiçbir şey değişmez', () => {
    for (const x of [{ provider: 'kapali' }, { mode: 'liste' }, { auto: false }, { canSend: false }] as Partial<DeviceRouteInput>[]) {
      const route = deviceRoute({ ...base, ...x });
      expect(route.on).toBe(false);
      expect(otherPosButton(route, kart)).toBe(false);
      // Ana düğme de bugünkü gibi: cihazsız etiket ve onay yok
      expect(offDeviceLabel(route, kart, 10000)).toBeNull();
    }
  });

  it('cihaza gitmeyen kartta (kısmi, adisyonda AsilPOS ödemesi, pay) ve kart dışı türde görünmez', () => {
    for (const x of [{ amount: 5000 }, { amountPaidHere: true }, { payMode: 'paylas' }, { splitActive: true }, { payMode: 'kalem', pickedCount: 0 }] as Partial<DeviceRouteInput>[]) {
      expect(otherPosButton(deviceRoute({ ...base, ...x }), kart)).toBe(false);
    }
    expect(otherPosButton(deviceRoute({ ...base, methodKind: 'nakit' }), { kind: 'nakit' })).toBe(false);
    expect(otherPosButton(deviceRoute({ ...base, methodKind: 'yemek' }), { kind: 'yemek' })).toBe(false);
    expect(otherPosButton(deviceRoute(base), null)).toBe(false);
    // Bahşişli kart cihaza gitmez (önce bahşişsiz): düğme de yok
    expect(otherPosButton(deviceRoute({ ...base, tip: 500 }), kart)).toBe(false);
  });

  it('not ve onay kodu: "Başka POS · onay 123456", kod yoksa "Başka POS"; kod geri okunur', () => {
    expect(otherPosNote('123456')).toBe('Başka POS · onay 123456');
    expect(otherPosNote('  12 34  ')).toBe('Başka POS · onay 12 34');
    expect(otherPosNote('')).toBe('Başka POS');
    expect(otherPosNote(null)).toBe('Başka POS');
    expect(otherPosNote('x'.repeat(50)).length).toBeLessThanOrEqual(200);
    expect(otherPosCode('Başka POS · onay 123456')).toBe('123456');
    expect(otherPosCode('Başka POS')).toBeNull();
    expect(otherPosCode(null)).toBeNull();
  });

  it('onay bugünkü başlıkla sorar; gövde fişi yazarkasadan ayrıca kesmeyi söyler, onay kodu alanı isteğe bağlı', () => {
    const ask = payConfirmFor({ method: kart, amount: 25000, tip: 0, withoutDevice: true, offDeviceConfirm: false, toDevice: true, otherPos: true })!;
    expect(ask.title).toBe('Para yazarkasada alınmadı');
    expect(ask.body).toContain('₺250,00 · Kredi kartı');
    expect(ask.body).toContain('mali fişi yazarkasadan ayrıca kesin');
    expect(ask.field).toEqual({ label: 'Onay kodu (isteğe bağlı)', maxLength: 20 });
    expect([ask.tone, ask.focus, ask.once]).toEqual(['danger', 'cancel', false]);
    // "Başka yoldan aldım" bugünkü gibi: alan yok
    const old = payConfirmFor({ method: kart, amount: 25000, tip: 0, withoutDevice: true, offDeviceConfirm: false, toDevice: true })!;
    expect(old.title).toBe('Para yazarkasada alınmadı');
    expect(old.field).toBeUndefined();
    expect(old.confirmLabel).toBe('Başka yoldan alındı, kaydet');
  });

  it('ödeme penceresi: düğme koşulla çizilir, cihazsız yol ve onay kodu notu kullanılır', () => {
    const src = kaynakTr(readFileSync(join(__dirname, '../src/pages/order/PaymentModal.tsx'), 'utf8'));
    expect(src).toContain('otherPosButton(route, method) && !deviceError');
    expect(src).toContain('Başka POS’tan çekildi');
    expect(src).toContain('record({ cihazDisi: true, note: otherPosNote(otherPosCodeRef.current) })');
  });
});

describe('sunucu: denetim kaydı, yazarkasadan geçmeyen ve banka kıyası', () => {
  let h: Harness;
  type Audit = { action: string; severity: string; orderId: string | null; amount: number | null; message: string };
  type Summary = ZSummary & { offDevice: { card: number; cash: number } };
  let deviceCard = 0;
  let offCard = 0;
  let offCash = 0;

  beforeAll(async () => {
    h = await startApp();
    await h.ok('patron', 'PUT', '/okc/settings', { provider: 'simulator', mode: 'anlik' });
    await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
  }, 60_000);
  afterAll(() => h?.cleanup());

  const method = (name: string) => h.boot.paymentMethods.find((m) => m.name === name)!;
  const newOrder = async (qty = 2) => {
    const product = h.boot.products.find((p) => p.name === 'Türk Kahvesi')!;
    const o = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah', reuse: null });
    return h.ok<OrderDTO>('kasa', 'POST', `/orders/${o.id}/items`, { items: [{ productId: product.id, qty }] });
  };
  const pay = (o: OrderDTO, name: string, body: Record<string, unknown> = {}) => h.ok<{ order: OrderDTO }>('kasa', 'POST', `/orders/${o.id}/payments`, { methodId: method(name).id, amount: o.total, ...body });
  const audits = async (orderId: string) => (await h.ok<Audit[]>('patron', 'GET', '/admin/audit?limit=1000')).filter((a) => a.orderId === orderId && a.action === 'payment.off_device');

  it('başka POS’tan çekilen kart: ödeme yazılır, not kodu taşır, aynı işlemde bilgi düzeyinde denetim kaydı', async () => {
    const o = await newOrder();
    const res = await pay(o, 'Kredi kartı', { cihazDisi: true, note: otherPosNote('482913') });
    expect(res.order.status).toBe('kapali');
    const p = (await h.ok<OrderDTO>('mudur', 'GET', `/orders/${o.id}`)).payments.at(-1)!;
    expect(p.note).toBe('Başka POS · onay 482913');
    expect(p.zField).toBe('card');
    const [a, ...rest] = await audits(o.id);
    expect(rest).toEqual([]);
    expect(a).toMatchObject({ severity: 'info', amount: o.total });
    expect(a.message).toContain('Kredi kartı');
    expect(a.message).toContain('başka POS');
    expect(a.message).toContain('onay 482913');
    // Bilgi düzeyi: patron panelinin uyarı listesine düşmez
    const panel = await h.ok<{ alerts: { message: string }[] }>('patron', 'GET', '/reports/patron');
    expect(panel.alerts.some((x) => x.message === a.message)).toBe(false);
    offCard += o.total;
  });

  it('kodsuz da yazılır; aynı deneme kimliğiyle yeniden gelen istek ikinci kayıt yazmaz', async () => {
    const o = await newOrder(1);
    const body = { cihazDisi: true, note: otherPosNote(''), requestId: 'baskapos-0001' };
    await pay(o, 'Kredi kartı', body);
    await pay(o, 'Kredi kartı', body);
    const list = await audits(o.id);
    expect(list).toHaveLength(1);
    expect(list[0].message).not.toContain('onay');
    offCard += o.total;
  });

  it('cihaza giden kart sayılmaz; alanı taşımayan eski istek ve kart dışı tür denetime yazılmaz', async () => {
    const a = await newOrder();
    const sent = await h.ok<{ receipt: { id: string; amount: number } }>('kasa', 'POST', `/okc/orders/${a.id}/send`, { items: null });
    await h.ok('kasa', 'POST', `/okc/simulator/baskets/${sent.receipt.id}/pay`, { payments: [{ type: 3, amount: sent.receipt.amount }] });
    deviceCard += sent.receipt.amount;
    // Eski istek: cihazDisi yok, not serbest metin (bugünkü gibi)
    const b = await newOrder(1);
    await pay(b, 'Kredi kartı', { note: 'Başka POS · onay 1' });
    expect(await audits(b.id)).toEqual([]);
    offCard += b.total;
    // Nakit cihazDisi ile gelse de kart değil: denetim yok
    const c = await newOrder(1);
    await pay(c, 'Nakit', { cihazDisi: true });
    expect(await audits(c.id)).toEqual([]);
    offCash += c.total;
  }, 60_000);

  it('yazarkasa kapalıyken cihazDisi gelse de denetim yazılmaz (o kasalarda değişiklik yok)', async () => {
    await h.ok('patron', 'PUT', '/okc/settings', { provider: 'kapali' });
    const o = await newOrder(1);
    await pay(o, 'Kredi kartı', { cihazDisi: true, note: otherPosNote('77') });
    expect(await audits(o.id)).toEqual([]);
    offCard += o.total;
    await h.ok('patron', 'PUT', '/okc/settings', { provider: 'simulator', mode: 'anlik' });
  });

  it('X ve Z: yazarkasadan geçmeyen › Kart bu ödemeleri içerir; Z kartı = cihazdan + geçmeyen; banka kıyası cihazdakini sayar', async () => {
    const x = await h.ok<{ summary: Summary }>('mudur', 'GET', '/cash/day');
    expect(x.summary.offDevice).toEqual({ card: offCard, cash: offCash });
    expect(x.summary.byZField.card).toBe(offCard + deviceCard);
    const closed = await h.ok<{ day: { id: string } }>('mudur', 'POST', '/cash/day/close', { countedCash: null });
    const z = await h.ok<{ summary: Summary }>('mudur', 'GET', `/cash/days/${closed.day.id}`);
    expect(z.summary.offDevice).toEqual({ card: offCard, cash: offCash });
    expect(z.summary.byZField.card).toBe(offCard + deviceCard);
    // Bankanın batch'inde yalnız cihazdan geçen kart var: başka POS'tan çekilen kıyastan düşer
    const { cardBasis } = await import('../server/okc/service');
    expect(cardBasis(closed.day.id, []).dayCardKurus).toBe(deviceCard);
  });
});
