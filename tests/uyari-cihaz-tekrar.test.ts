import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { OrderDTO } from '@shared/types';
import { bekleyenOku, gonderilmedi, gonderimBitti, gonderimKimligi, gonderimYaz, odemeBekliyor } from '../src/lib/cihaz-gonderimi';
import { type Harness, startApp } from './harness';

/**
 * Yanıtı kaybolan cihaz gönderiminin "Yeniden dene"si (K-303): aynı gönderim aynı kimlikle yinelenir, sunucu ikinci sepet
 * yazmaz, ilk gönderimin sonucunu döner. Cihaz eğitim cihazı; adlar ve tutarlar uydurma
 */
let h: Harness;
let servis: typeof import('../server/okc/service');

type Fis = { id: string; status: string; amount: number; error: string | null };
const KIMLIK = 'deneme-gonderim-0001';

beforeAll(async () => {
  h = await startApp();
  servis = await import('../server/okc/service');
  await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
  await h.ok('patron', 'PUT', '/okc/settings', { provider: 'simulator', mode: 'anlik' });
}, 60_000);
afterAll(() => h.cleanup());

async function adisyon(qty = 2) {
  const o = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah' });
  const p = h.boot.products.find((x) => x.name === 'Türk Kahvesi')!;
  return h.ok<OrderDTO>('kasa', 'POST', `/orders/${o.id}/items`, { items: [{ productId: p.id, qty }] });
}
const gonder = (orderId: string, govde: Record<string, unknown>) => h.call<{ receipt: Fis; order: OrderDTO; code?: string }>('kasa', 'POST', `/okc/orders/${orderId}/send`, govde);
const odendi = (f: Fis) => servis.applySale(f.id, { basketID: f.id, status: 0, zNo: 7, receiptNo: 41, paymentItems: [{ type: 3, amount: f.amount }] }, 'simulator');
const fisler = (orderId: string) => h.ok<Fis[]>('kasa', 'GET', `/okc/orders/${orderId}/receipts`);

describe('K-303: "Yeniden dene" kartı ikinci kez çekmez', () => {
  it('iki aynı üründen biri cihazda ödendi, yanıtı kayboldu: yineleme ikinci sepet yazmaz, ilk sonucu döner', async () => {
    const o = await adisyon(2);
    const govde = { items: [{ itemId: o.items[0].id, qty: 1 }], odeme: 'kart', requestId: KIMLIK };
    const ilk = (await gonder(o.id, govde)).json.receipt;
    odendi(ilk);
    const yine = await gonder(o.id, govde);
    expect(yine.status).toBe(200);
    expect(yine.json.receipt).toMatchObject({ id: ilk.id, status: 'tamamlandi' });
    expect(await fisler(o.id)).toHaveLength(1);
    expect((await h.ok<OrderDTO>('kasa', 'GET', `/orders/${o.id}`)).paid).toBe(ilk.amount);
  });

  it('ilk sepet hâlâ cihazda bekliyorsa yineleme onu döner; başka kimlik ikinci sepet yazamaz', async () => {
    const o = await adisyon(1);
    const ilk = (await gonder(o.id, { requestId: KIMLIK })).json.receipt;
    expect((await gonder(o.id, { requestId: KIMLIK })).json.receipt).toMatchObject({ id: ilk.id, status: 'gonderildi' });
    expect(await gonder(o.id, { requestId: 'deneme-gonderim-0002' })).toMatchObject({ status: 409, json: { code: 'okc_pending' } });
    expect(await fisler(o.id)).toHaveLength(1);
  });

  it('bütün hesap cihazda ödenip adisyon kapandıysa yineleme "adisyon kapalı" demez, ödendiğini söyler', async () => {
    const o = await adisyon(1);
    const ilk = (await gonder(o.id, { requestId: KIMLIK })).json.receipt;
    odendi(ilk);
    expect(await gonder(o.id, { requestId: KIMLIK })).toMatchObject({ status: 200, json: { receipt: { id: ilk.id, status: 'tamamlandi' }, order: { status: 'kapali' } } });
  });

  it('gövde değişse de (kasiyer başka kalem ya da tür seçti) ilk gönderimin sonucu öğrenilmeden ikinci sepet gitmez', async () => {
    const o = await adisyon(3);
    const kalem = o.items[0].id;
    const ilk = (await gonder(o.id, { items: [{ itemId: kalem, qty: 1 }], odeme: 'kart', requestId: KIMLIK })).json.receipt;
    odendi(ilk);
    expect((await gonder(o.id, { items: [{ itemId: kalem, qty: 2 }], odeme: 'nakit', requestId: KIMLIK })).json.receipt.id).toBe(ilk.id);
    expect(await fisler(o.id)).toHaveLength(1);
  });

  it('ilk sepet iptal edildiyse yineleme bunu söyler; sonraki basış yeni kimlikle yeni sepettir', async () => {
    const o = await adisyon(1);
    const ilk = (await gonder(o.id, { requestId: KIMLIK })).json.receipt;
    await h.ok('kasa', 'POST', `/okc/receipts/${ilk.id}/cancel`, {});
    expect((await gonder(o.id, { requestId: KIMLIK })).json.receipt).toMatchObject({ id: ilk.id, status: 'silindi' });
    expect((await gonder(o.id, { requestId: 'deneme-gonderim-0003' })).json.receipt).toMatchObject({ status: 'gonderildi' });
  });

  it('kimlik cihaza giden sepette yok, yalnız saklanan sepette; başka adisyonun aynı kimliği karışmaz', async () => {
    const { providerFor } = await import('../server/okc/providers');
    const { randomUUID } = await import('node:crypto');
    const cihaz = providerFor('simulator')!;
    const eski = cihaz.capabilities.transport;
    const giden: string[] = [];
    (cihaz.capabilities as { transport: string }).transport = 'push';
    const casus = vi.spyOn(cihaz, 'send').mockImplementation(async (r) => void giden.push(JSON.stringify(r)));
    try {
      const kimlik = randomUUID();
      const a = await adisyon(1);
      const b = await adisyon(1);
      const fa = (await gonder(a.id, { requestId: kimlik })).json.receipt;
      const fb = (await gonder(b.id, { requestId: kimlik })).json.receipt;
      expect(fa.id).not.toBe(fb.id);
      expect(giden).toHaveLength(2);
      expect(giden.join()).not.toContain(kimlik);
      expect((await h.ok<{ basket: { istek?: string } }[]>('kasa', 'GET', `/okc/orders/${a.id}/receipts`))[0].basket.istek).toBe(kimlik);
    } finally {
      (cihaz.capabilities as { transport: string }).transport = eski;
      casus.mockRestore();
    }
  });

  it('kimliksiz istek (eski ekran) bugünkü gibi çalışır', async () => {
    const o = await adisyon(1);
    expect((await gonder(o.id, {})).status).toBe(200);
    expect(await gonder(o.id, {})).toMatchObject({ status: 409, json: { code: 'okc_pending' } });
  });
});

describe('Gönderimin kimliği (ekran)', () => {
  let n = 0;
  const yeni = () => `kimlik-${++n}`;

  it('sonucu karşılanana dek aynı kimlik: fişi listede görünse de, araya başka adisyon girse de; sonra yenisi', () => {
    expect(gonderimKimligi('a', yeni)).toEqual({ id: 'kimlik-1', yineleme: false });
    expect(gonderimKimligi('a', yeni)).toEqual({ id: 'kimlik-1', yineleme: true });
    expect(gonderimKimligi('b', yeni)).toEqual({ id: 'kimlik-2', yineleme: false });
    expect(gonderimKimligi('a', yeni)).toEqual({ id: 'kimlik-1', yineleme: true });
    gonderimBitti('a');
    expect(gonderimKimligi('a', yeni)).toEqual({ id: 'kimlik-3', yineleme: false });
    expect(bekleyenOku('b').gonderim?.id).toBe('kimlik-2');
    gonderimBitti('a');
    gonderimBitti('b');
  });

  it('K-303 ve K-306 kaydı birbirini silmez; biten gönderimin geç yanıtı yenisine yazılmaz', () => {
    const { id } = gonderimKimligi('a', yeni);
    gonderimYaz('a', id, { belirsizAt: 5 });
    odemeBekliyor('a', { at: 7, istek: { requestId: 'x' } });
    expect(bekleyenOku('a')).toMatchObject({ gonderim: { id, belirsizAt: 5 }, odeme: { at: 7 } });
    odemeBekliyor('a', null);
    expect(bekleyenOku('a').gonderim?.belirsizAt).toBe(5);
    gonderimBitti('a');
    const son = gonderimKimligi('a', yeni);
    gonderimYaz('a', id, { belirsizAt: 9 });
    expect(bekleyenOku('a').gonderim).toEqual({ id: son.id, auto: null, belirsizAt: null });
    gonderimBitti('a');
    expect(bekleyenOku('a')).toEqual({ gonderim: null, odeme: null });
  });

  it('kimlik yalnız "cihaza gitmedi" kesinse bırakılır', () => {
    for (const [status, code, beklenen] of [
      [0, 'network', false],
      [401, 'unauthorized', false],
      [403, 'forbidden', false],
      [429, null, false],
      [500, 'internal', false],
      [502, null, false],
      [502, 'okc_unknown', false],
      [502, 'pavo_send', true],
      [502, 'okc_send', true],
      [400, 'okc_kisim', true],
      [409, 'okc_pending', true],
    ] as const)
      expect([status, code, gonderilmedi({ status, code })]).toEqual([status, code, beklenen]);
  });

  it('cihaza her gönderim yolu kimlik taşır', async () => {
    const { readFileSync } = await import('node:fs');
    for (const f of ['src/pages/order/PaymentModal.tsx', 'src/pages/order/OkcPanel.tsx']) {
      const satirlar = readFileSync(f, 'utf8').split('\n').filter((x) => x.includes('/send`,'));
      expect(satirlar.length).toBeGreaterThan(0);
      for (const s of satirlar) expect(s).toMatch(/\brequestId\b/);
    }
  });
});
