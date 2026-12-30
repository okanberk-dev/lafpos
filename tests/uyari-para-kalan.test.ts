import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LiveEvent } from '@shared/events';
import { tl } from '@shared/money';
import type { OrderDTO, ParaUyarisiDTO } from '@shared/types';
import { type Harness, startApp } from './harness';

/**
 * Cihazda alınan paranın (K-301) adisyona sığmayan kısmı kaybolmaz: cihazın gerçekten aldığı tutar beklenir, kalemi başka
 * yoldan ödenmişse para geri verilir, adisyon o para işlenmeden kapanır ya da yeniden açılırsa uyarı döner (bağımsız
 * inceleme, 29 Aralık 2026). Cihaz eğitim cihazı; adlar ve tutarlar uydurma
 */
let h: Harness;
let db: typeof import('../server/db/client');
let servis: typeof import('../server/okc/service');
const olaylar: Omit<LiveEvent, 'seq' | 'at'>[] = [];

type Yanit = { error?: string; code?: string };
type Fis = { id: string; status: string; amount: number; uyari: { kod: string; acik: boolean; elle?: number } | null };
const KAHVE = 'Türk Kahvesi';

beforeAll(async () => {
  h = await startApp();
  db = await import('../server/db/client');
  servis = await import('../server/okc/service');
  const { bus } = await import('../server/lib/events');
  bus.on('event', (e: LiveEvent) => void olaylar.push(e));
  await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
  await h.ok('patron', 'PUT', '/okc/settings', { provider: 'simulator', mode: 'anlik' });
}, 90_000);
afterAll(() => h.cleanup());
beforeEach(() => {
  olaylar.length = 0;
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

/** Ayrı satırlarda kahveler; sayı satırın adedi */
async function adisyon(...adetler: number[]) {
  let o = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah' });
  const p = h.boot.products.find((x) => x.name === KAHVE)!;
  for (const qty of adetler) o = await h.ok<OrderDTO>('kasa', 'POST', `/orders/${o.id}/items`, { items: [{ productId: p.id, qty }] });
  return o;
}
const tur = (kind: string) => h.boot.paymentMethods.find((m) => m.kind === kind)!.id;
const gonder = async (orderId: string, ek: object = {}) => (await h.ok<{ receipt: Fis }>('kasa', 'POST', `/okc/orders/${orderId}/send`, ek)).receipt;
const iptalSay = (f: Fis) => h.ok('kasa', 'POST', `/okc/receipts/${f.id}/cancel`, {});
/** 3 kart, 9 ikram: cihazın sonucu */
const odendi = (f: Fis, odemeler: [number, number][] = [[3, f.amount]]) =>
  servis.applySale(f.id, { basketID: f.id, status: 0, zNo: 7, receiptNo: 41, paymentItems: odemeler.map(([type, amount]) => ({ type, amount })) }, 'simulator');
const fisIptal = (f: Fis) => servis.applyResult(f.id, { status: 'voided', payments: [], zNo: 7, receiptNo: 41, docKind: 'okc_fis', docId: null }, 'cihaz');
const uyarisi = async (id: string) => (await h.ok<ParaUyarisiDTO[]>('garson', 'GET', '/okc/para-uyarilari')).find((u) => u.id === id);
const fis = async (orderId: string, id: string) => (await h.ok<Fis[]>('kasa', 'GET', `/okc/orders/${orderId}/receipts`)).find((f) => f.id === id)!;
const oku = (id: string) => h.ok<OrderDTO>('patron', 'GET', `/orders/${id}`);
const ode = (id: string, amount: number, kind = 'kart', ek: object = {}) => h.call<Yanit>('kasa', 'POST', `/orders/${id}/payments`, { methodId: tur(kind), amount, ...ek });
const elle = (id: string, amount: number, ek: object = {}) => ode(id, amount, 'kart', { elle: true, ...ek });
const anladim = async (f: Fis, govde: object = {}) => expect(await h.call<Yanit>('mudur', 'POST', `/okc/para-uyarilari/${f.id}/onay`, govde)).toMatchObject({ status: 200 });
const kalemi = (o: OrderDTO, sira: number, qty = 1) => ({ itemId: o.items[sira]!.id, qty });

/** Sepet iptal sayıldı, cihazın "ödendi"si sonradan geldi */
async function gecOdendi(o: OrderDTO, items?: { itemId: string; qty: number }[]) {
  const f = await gonder(o.id, items ? { items } : {});
  await iptalSay(f);
  return f;
}

describe('Cihazın gerçekten aldığı tutar', () => {
  it('fişin bir kısmı cihazda ikram: uyarı ve elle işlenen tutar yalnız alınan; kalan olağan borçtur', async () => {
    const o = await adisyon(3);
    const f = await gecOdendi(o);
    const alinan = o.total - 19000;
    odendi(f, [[3, alinan], [9, 19000]]);
    expect(olaylar.find((e) => e.kind === 'okc.error')).toMatchObject({ kod: 'K-301', tutar: alinan });
    expect(await uyarisi(f.id)).toMatchObject({ kod: 'K-301', tutar: alinan });
    await anladim(f);
    expect((await oku(o.id)).elle).toMatchObject({ tutar: alinan });
    expect(await elle(o.id, o.total)).toMatchObject({ status: 409, json: { code: 'okc_elle' } });
    expect((await elle(o.id, alinan)).status).toBe(200);
    expect(await oku(o.id)).not.toHaveProperty('elle');
    // Kalan fişe girdi, cihaza yeniden gitmez; kasadan alınır
    expect(await h.call('kasa', 'POST', `/okc/orders/${o.id}/send`, { items: [kalemi(o, 0)] })).toMatchObject({ status: 409, json: { code: 'okc_unresolved' } });
    expect((await ode(o.id, 19000, 'nakit')).status).toBe(200);
    expect(await oku(o.id)).toMatchObject({ status: 'kapali', paid: o.total });
    expect(await uyarisi(f.id)).toBeUndefined();
  });

  it('cihaz hiç para almadıysa (hepsi ikram) "alındı" denmez: eksik ödeme uyarısıdır (K-302), kalemler ikinci fişe girmez', async () => {
    const o = await adisyon(1);
    const f = await gecOdendi(o);
    odendi(f, [[9, o.total]]);
    expect(await uyarisi(f.id)).toMatchObject({ kod: 'K-302', tutar: o.total });
    expect(await oku(o.id)).not.toHaveProperty('elle');
    expect(await h.call('kasa', 'POST', `/okc/orders/${o.id}/send`, {})).toMatchObject({ status: 409, json: { code: 'okc_unresolved' } });
    expect((await ode(o.id, o.total, 'nakit')).status).toBe(200);
    expect(await uyarisi(f.id)).toBeUndefined();
  });

  it('eksik ödemeli fiş yazılamayıp K-301 olduysa da alınan tutar beklenir', async () => {
    const o = await adisyon(2);
    const f = await gonder(o.id);
    db.db.run(sql.raw(`create trigger boz_odeme before insert on payments begin select raise(abort, 'deneme hatasi'); end`));
    try {
      odendi(f, [[3, o.total - 4000], [9, 4000]]);
    } finally {
      db.db.run(sql.raw('drop trigger boz_odeme'));
    }
    expect(await uyarisi(f.id)).toMatchObject({ kod: 'K-301', tutar: o.total - 4000 });
    await anladim(f);
    expect((await oku(o.id)).elle).toMatchObject({ tutar: o.total - 4000 });
  });
});

describe('İşlenmemiş para "Anladım"dan sonra kaybolmaz', () => {
  it('kapalı adisyonda kapatılan uyarı, ödeme iptal edilip adisyon açılınca döner; para ikinci kez alınmaz', async () => {
    const o = await adisyon(2);
    const f = await gecOdendi(o);
    expect((await ode(o.id, o.total, 'nakit')).status).toBe(200);
    odendi(f);
    await anladim(f);
    const p = (await oku(o.id)).payments[0]!;
    olaylar.length = 0;
    await h.ok('patron', 'POST', `/orders/${o.id}/payments/${p.id}/refund`, { reason: 'Deneme' });
    expect(await uyarisi(f.id)).toMatchObject({ kod: 'K-301', tutar: o.total, kapali: false });
    expect(olaylar.find((e) => e.kind === 'okc.error')).toMatchObject({ kod: 'K-301', orderId: o.id, kapali: false });
    expect(await ode(o.id, o.total, 'nakit')).toMatchObject({ status: 409, json: { code: 'okc_alindi' } });
    // Müşteriye nakdi geri verildi, cihazın parası bizde
    await anladim(f, { geri: false });
    expect((await elle(o.id, o.total)).status).toBe(200);
    expect(await oku(o.id)).toMatchObject({ status: 'kapali', paid: o.total });
    expect(await uyarisi(f.id)).toBeUndefined();
  });

  it('adisyonu yeniden açmak kendi başına uyarıyı döndürmez (para hâlâ sığmıyor)', async () => {
    const o = await adisyon(2);
    const f = await gecOdendi(o);
    await ode(o.id, o.total, 'nakit');
    odendi(f);
    await anladim(f);
    await h.ok('patron', 'POST', `/orders/${o.id}/reopen`, { reason: 'Deneme' });
    expect(await uyarisi(f.id)).toBeUndefined();
  });

  it('elle işlenmeden ikinci sepet de ödenip adisyon kapanırsa uyarı geri verin diye döner', async () => {
    const o = await adisyon(2);
    const ilk = await gecOdendi(o);
    const ikinci = await gonder(o.id);
    odendi(ilk);
    await anladim(ilk);
    olaylar.length = 0;
    odendi(ikinci);
    expect(await oku(o.id)).toMatchObject({ status: 'kapali', paid: o.total });
    expect(await uyarisi(ilk.id)).toMatchObject({ kod: 'K-301', tutar: o.total, kapali: true });
    expect(olaylar.find((e) => e.kind === 'okc.error')).toMatchObject({ kod: 'K-301', kapali: true });
    await anladim(ilk);
    expect(await uyarisi(ilk.id)).toBeUndefined();
  });

  it('elle işlenmeden adisyon iptal edilirse uyarı döner; işlenmişse dönmez', async () => {
    const o = await adisyon(1);
    const f = await gecOdendi(o);
    odendi(f);
    await anladim(f);
    expect((await h.call('patron', 'POST', `/orders/${o.id}/cancel`, { reason: 'Deneme' })).status).toBe(200);
    expect(await uyarisi(f.id)).toMatchObject({ kod: 'K-301', tutar: o.total, kapali: true });
    await anladim(f);
    expect(await uyarisi(f.id)).toBeUndefined();
  });

  it('bir kısmı sığdıysa kalan kısmı için döner', async () => {
    const o = await adisyon(3);
    const f = await gecOdendi(o);
    expect((await ode(o.id, 5000, 'nakit')).status).toBe(200);
    odendi(f);
    await anladim(f);
    expect((await oku(o.id)).elle).toMatchObject({ tutar: o.total - 5000 });
    expect((await elle(o.id, o.total - 5000)).status).toBe(200);
    expect((await oku(o.id)).status).toBe('kapali');
    expect(await uyarisi(f.id)).toMatchObject({ kod: 'K-301', tutar: 5000, kapali: true });
  });

  it('kalem iadesi kapatılmış uyarıyı döndürmez, elle işlenen parayı yeniden beklemez', async () => {
    const o = await adisyon(2);
    const f = await gecOdendi(o);
    odendi(f);
    await anladim(f);
    expect((await elle(o.id, o.total)).status).toBe(200);
    const iade = await h.call<Yanit>('patron', 'POST', `/orders/${o.id}/refund-items`, { items: [kalemi(o, 0)], reason: 'Deneme' });
    expect(iade, JSON.stringify(iade.json)).toMatchObject({ status: 200 });
    expect((await oku(o.id)).status).toBe('kapali');
    expect(await uyarisi(f.id)).toBeUndefined();

    const k = await adisyon(2);
    const g = await gecOdendi(k);
    await ode(k.id, k.total, 'nakit');
    odendi(g);
    await anladim(g);
    expect((await h.call('patron', 'POST', `/orders/${k.id}/refund-items`, { items: [kalemi(k, 0)], reason: 'Deneme' })).status).toBe(200);
    expect(await uyarisi(g.id)).toBeUndefined();
  });
});

describe('Kalemi başka yoldan ödenmiş müşterinin parası öbürlerine yazılmaz', () => {
  it('üç müşteri: A nakit ödedi, cihazın parası sonradan geldi; elle işlenecek tutar yok, geri verin denir; B ve C öder', async () => {
    const o = await adisyon(1, 1, 1);
    const pay = o.total / 3;
    const f = await gecOdendi(o, [kalemi(o, 0)]);
    expect((await ode(o.id, pay, 'nakit', { items: [kalemi(o, 0)] })).status).toBe(200);
    odendi(f);
    expect(await uyarisi(f.id)).toMatchObject({ kod: 'K-301', tutar: pay, kapali: false, islenecek: 0 });
    await anladim(f);
    expect(await oku(o.id)).not.toHaveProperty('elle');
    expect((await fis(o.id, f.id)).uyari).toMatchObject({ acik: false, elle: 0 });
    expect(await elle(o.id, pay)).toMatchObject({ status: 409, json: { code: 'okc_elle_yok' } });
    expect((await ode(o.id, pay, 'kart', { items: [kalemi(o, 1)] })).status).toBe(200);
    expect(await oku(o.id)).toMatchObject({ status: 'acik', paid: 2 * pay });
    expect(await uyarisi(f.id)).toBeUndefined();
    expect((await ode(o.id, pay, 'kart', { items: [kalemi(o, 2)] })).status).toBe(200);
    expect(await oku(o.id)).toMatchObject({ status: 'kapali' });
    expect(await uyarisi(f.id)).toBeUndefined();
  });

  it('A nakdini geri alırsa (ödemesi iptal) cihazın parası onun kalemine işlenir', async () => {
    const o = await adisyon(1, 1);
    const pay = o.total / 2;
    const f = await gecOdendi(o, [kalemi(o, 0)]);
    await ode(o.id, pay, 'nakit', { items: [kalemi(o, 0)] });
    odendi(f);
    await anladim(f);
    const p = (await oku(o.id)).payments[0]!;
    await h.ok('patron', 'POST', `/orders/${o.id}/payments/${p.id}/refund`, { reason: 'Deneme' });
    expect(await uyarisi(f.id)).toMatchObject({ kod: 'K-301', tutar: pay, kapali: false, islenecek: pay, geri: true });
    await anladim(f, { geri: false });
    expect((await oku(o.id)).elle).toEqual({ tutar: pay, kalemler: [kalemi(o, 0)] });
  });

  it('fişin yalnız bir kalemi başka yoldan ödendiyse öbürünün tutarı işlenir, kalanı için uyarı döner', async () => {
    const o = await adisyon(1, 1, 1);
    const pay = o.total / 3;
    const f = await gecOdendi(o, [kalemi(o, 0), kalemi(o, 1)]);
    await ode(o.id, pay, 'nakit', { items: [kalemi(o, 0)] });
    odendi(f);
    await anladim(f);
    expect((await oku(o.id)).elle).toEqual({ tutar: pay, kalemler: [kalemi(o, 1)] });
    expect((await elle(o.id, pay, { items: [kalemi(o, 1)] })).status).toBe(200);
    expect(await uyarisi(f.id)).toMatchObject({ kod: 'K-301', tutar: pay, kapali: false, islenecek: 0 });
    await anladim(f);
    expect((await ode(o.id, pay, 'nakit', { items: [kalemi(o, 2)] })).status).toBe(200);
    expect((await oku(o.id)).status).toBe('kapali');
    expect(await uyarisi(f.id)).toBeUndefined();
  });

  it('aynı hesabın iki sepeti de sonradan ödendiyse yalnız biri işlenir, öbürü geri verilir', async () => {
    const o = await adisyon(2);
    const a = await gecOdendi(o);
    const b = await gecOdendi(o);
    odendi(a);
    odendi(b);
    expect(await uyarisi(a.id)).toMatchObject({ tutar: o.total, islenecek: o.total });
    expect(await uyarisi(b.id)).toMatchObject({ tutar: o.total, islenecek: 0 });
    await anladim(a);
    await anladim(b);
    expect((await oku(o.id)).elle).toMatchObject({ tutar: o.total });
    expect((await elle(o.id, o.total)).status).toBe(200);
    expect((await oku(o.id)).status).toBe('kapali');
    expect(await uyarisi(a.id)).toBeUndefined();
    expect(await uyarisi(b.id)).toBeUndefined();
  });
});

describe('Elle işlendikten sonra', () => {
  it('aynı satırın öbür adedi cihaza gider', async () => {
    const o = await adisyon(2);
    const f = await gecOdendi(o, [kalemi(o, 0)]);
    odendi(f);
    await anladim(f);
    expect((await elle(o.id, f.amount, { items: [kalemi(o, 0)] })).status).toBe(200);
    const g = await gonder(o.id, { items: [kalemi(o, 0)] });
    odendi(g);
    expect(await oku(o.id)).toMatchObject({ status: 'kapali', paid: o.total });
  });

  it('bölünemeyen satırda kalemler ödenince kuruş farkı beklemez: indirim yapılır', async () => {
    let o = await adisyon(3, 1);
    // Satır üçe bölünmeyen tutara iner
    o = await h.ok<OrderDTO>('patron', 'POST', `/orders/${o.id}/items/${o.items[0]!.id}/discount`, { type: 'amount', value: o.items[0]!.unitPrice * 3 - 10000, reason: 'Deneme' });
    const f = await gecOdendi(o, [kalemi(o, 0, 2)]);
    expect(f.amount).toBe(6667);
    odendi(f);
    await anladim(f);
    const b = await ode(o.id, 3334, 'nakit', { items: [kalemi(o, 0)] });
    expect(b.status, JSON.stringify(b.json)).toBe(200);
    const e = await elle(o.id, 6666, { items: [kalemi(o, 0, 2)] });
    expect(e.status, JSON.stringify(e.json)).toBe(200);
    expect(await oku(o.id)).not.toHaveProperty('elle');
    expect((await fis(o.id, f.id)).uyari).toMatchObject({ acik: false, elle: 0 });
    expect((await h.call('patron', 'POST', `/orders/${o.id}/discount`, { type: 'percent', value: 10, reason: 'Deneme' })).status).toBe(200);
  });

  it('iki fişin parası tek ödemede işlendiyse ikisi de cihazda iptal edilince ödeme geri alınır', async () => {
    const o = await adisyon(1, 1);
    const a = await gecOdendi(o, [kalemi(o, 0)]);
    const b = await gecOdendi(o, [kalemi(o, 1)]);
    odendi(a);
    odendi(b);
    await anladim(a);
    await anladim(b);
    expect((await elle(o.id, o.total)).status).toBe(200);
    expect((await oku(o.id)).status).toBe('kapali');
    fisIptal(a);
    expect(await oku(o.id)).toMatchObject({ status: 'kapali', paid: o.total });
    fisIptal(b);
    expect(await oku(o.id)).toMatchObject({ status: 'acik', paid: 0 });
    const son = db.db.all<{ message: string }>(sql`select message from audit_log where order_id = ${o.id} and action = 'okc.void' order by id desc limit 1`)[0]!;
    expect(son.message).toContain(`${tl(o.total)} ödeme geri alındı`);
  });
});
