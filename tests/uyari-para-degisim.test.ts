import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { SubeProfili } from '@shared/profil';
import type { OrderDTO, ParaUyarisiDTO } from '@shared/types';
import { type Harness, PINS, startApp } from './harness';

/**
 * Mağazada değişim (iade ve yeni satış tek işlemde) yeni satışın cihazda alınmış parasını (K-301) yutmaz: geçen tutar
 * satışı kapatsa o para kimseye sorulmadan kalırdı (ikinci para okuması, 29 Aralık 2026). Adlar ve tutarlar uydurma
 */
const TR_MAGAZA = { v: 1, ulke: 'TR', isTuru: 'perakende', sektor: 'ev_yasam', paraBirimi: 'TRY', yerel: 'tr-TR', kesir: 2, dil: 'tr', ozellikler: ['barkod', 'stok', 'iade'] } as SubeProfili;
type Yanit = { error?: string; code?: string };
type Fis = { id: string; amount: number };
let h: Harness;
let servis: typeof import('../server/okc/service');

beforeAll(async () => {
  h = await startApp();
  servis = await import('../server/okc/service');
  const { profilHaber } = await import('../server/sync/panel-profil');
  expect(['uygulandi', 'ayni']).toContain(profilHaber(TR_MAGAZA));
  for (const [who, pin] of Object.entries(PINS)) await h.login(who, pin);
  await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
  await h.ok('patron', 'PUT', '/okc/settings', { provider: 'simulator', mode: 'anlik' });
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
}, 90_000);
afterAll(() => h.cleanup());

async function adisyon(qty: number) {
  const o = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah' });
  const p = h.boot.products.find((x) => x.name === 'Türk Kahvesi')!;
  return h.ok<OrderDTO>('kasa', 'POST', `/orders/${o.id}/items`, { items: [{ productId: p.id, qty }] });
}
const tur = (kind: string) => h.boot.paymentMethods.find((m) => m.kind === kind)!.id;
const uyarisi = async (id: string) => (await h.ok<ParaUyarisiDTO[]>('garson', 'GET', '/okc/para-uyarilari')).find((u) => u.id === id);
const oku = (id: string) => h.ok<OrderDTO>('patron', 'GET', `/orders/${id}`);
const ode = (id: string, amount: number, kind = 'kart', ek: object = {}) => h.call<Yanit>('kasa', 'POST', `/orders/${id}/payments`, { methodId: tur(kind), amount, ...ek });
const elle = (id: string, amount: number) => ode(id, amount, 'kart', { elle: true });
const anladim = async (f: Fis) => expect(await h.call<Yanit>('mudur', 'POST', `/okc/para-uyarilari/${f.id}/onay`, {})).toMatchObject({ status: 200 });
const kalemi = (o: OrderDTO, sira: number) => ({ itemId: o.items[sira]!.id, qty: 1 });
const odendi = (f: Fis) => servis.applySale(f.id, { basketID: f.id, status: 0, zNo: 7, receiptNo: 41, paymentItems: [{ type: 3, amount: f.amount }] }, 'simulator');
/** Sepet iptal sayıldı, cihazın "ödendi"si sonradan gelecek */
async function gecOdendi(o: OrderDTO) {
  const { receipt } = await h.ok<{ receipt: Fis }>('kasa', 'POST', `/okc/orders/${o.id}/send`, {});
  await h.ok('kasa', 'POST', `/okc/receipts/${receipt.id}/cancel`, {});
  return receipt;
}

describe('Değişim (mağaza)', () => {
  it('yeni satışın parası cihazda alınmışsa değişim yapılmaz: önce uyarı, sonra o para işlenir', async () => {
    const eski = await adisyon(1);
    expect((await ode(eski.id, eski.total, 'nakit')).status).toBe(200);
    const yeni = await adisyon(1);
    const f = await gecOdendi(yeni);
    odendi(f);
    const returnLines = [{ ...kalemi(eski, 0), restock: true }];
    let sira = 0;
    const degis = () =>
      h.call<Yanit>('kasa', 'POST', '/exchanges', { requestId: `degisim-istek-${++sira}`, orderId: eski.id, returnLines, reason: 'beden', saleId: yeni.id, expectReturn: eski.total, expectNew: yeni.total, payments: [], refunds: [], approverPin: PINS.mudur });
    const ilk = await degis();
    expect(ilk, JSON.stringify(ilk.json)).toMatchObject({ status: 409, json: { code: 'okc_alindi' } });
    await anladim(f);
    const ikinci = await degis();
    expect(ikinci, JSON.stringify(ikinci.json)).toMatchObject({ status: 409, json: { code: 'okc_elle' } });
    expect(await oku(eski.id)).toMatchObject({ status: 'kapali', paid: eski.total });
    expect((await elle(yeni.id, yeni.total)).status).toBe(200);
    expect((await oku(yeni.id)).status).toBe('kapali');
    expect(await uyarisi(f.id)).toBeUndefined();
    // Cihazda parası olmayan satışta değişim olağan
    const baska = await adisyon(1);
    const oldu = await h.call<Yanit>('kasa', 'POST', '/exchanges', { requestId: 'degisim-istek-son', orderId: eski.id, returnLines, reason: 'beden', saleId: baska.id, expectReturn: eski.total, expectNew: baska.total, payments: [], refunds: [], approverPin: PINS.mudur });
    expect(oldu, JSON.stringify(oldu.json)).toMatchObject({ status: 200 });
  });
});
