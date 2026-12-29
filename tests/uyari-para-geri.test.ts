import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LiveEvent } from '@shared/events';
import type { OrderDTO, ParaUyarisiDTO } from '@shared/types';
import { type Harness, startApp } from './harness';

/**
 * Cihazda alınan paranın (K-301) müşteriye dönen kısmı unutulmaz ve ikinci kez sorulmaz, müşterinin borcuna yazılmaz; eskiyen uyarı
 * kapatılmaz (ikinci para okuması, 29 Aralık 2026). Cihaz eğitim cihazı; adlar ve tutarlar uydurma
 */
let h: Harness;
let servis: typeof import('../server/okc/service');
const olaylar: Omit<LiveEvent, 'seq' | 'at'>[] = [];

type Yanit = { error?: string; code?: string };
type Fis = { id: string; status: string; amount: number; uyari: { kod: string; acik: boolean; elle?: number } | null };
const KAHVE = 'Türk Kahvesi';
const ACIK_HESAP = 17;

beforeAll(async () => {
  h = await startApp();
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
/** 3 kart, 8 ödemesiz, 17 açık hesap: cihazın sonucu */
const odendi = (f: Fis, odemeler: [number, number][] = [[3, f.amount]]) =>
  servis.applySale(f.id, { basketID: f.id, status: 0, zNo: 7, receiptNo: 41, paymentItems: odemeler.map(([type, amount]) => ({ type, amount })) }, 'simulator');
const fisIptal = (f: Fis) => servis.applyResult(f.id, { status: 'voided', payments: [], zNo: 7, receiptNo: 41, docKind: 'okc_fis', docId: null }, 'cihaz');
const uyarisi = async (id: string) => (await h.ok<ParaUyarisiDTO[]>('garson', 'GET', '/okc/para-uyarilari')).find((u) => u.id === id);
const oku = (id: string) => h.ok<OrderDTO>('patron', 'GET', `/orders/${id}`);
const ode = (id: string, amount: number, kind = 'kart', ek: object = {}) => h.call<Yanit>('kasa', 'POST', `/orders/${id}/payments`, { methodId: tur(kind), amount, ...ek });
const elle = (id: string, amount: number, ek: object = {}) => ode(id, amount, 'kart', { elle: true, ...ek });
const onay = (f: Fis, govde: object = {}) => h.call<Yanit>('mudur', 'POST', `/okc/para-uyarilari/${f.id}/onay`, govde);
const anladim = async (f: Fis, govde: object = {}) => expect(await onay(f, govde)).toMatchObject({ status: 200 });
const odemeIptal = (id: string, paymentId: string) => h.ok('patron', 'POST', `/orders/${id}/payments/${paymentId}/refund`, { reason: 'Deneme' });
const sonOdeme = async (id: string) => (await oku(id)).payments.filter((p) => !p.refundedAt).at(-1)!;
const kalemi = (o: OrderDTO, sira: number, qty = 1) => ({ itemId: o.items[sira]!.id, qty });

/** Gönderimi hata görünen sepet: adisyonu kilitlemez, cihaz yine de ödeyebilir */
async function fisDurumu(f: Fis, status: 'hata') {
  const { db, schema } = await import('../server/db/client');
  db.update(schema.fiscalReceipts).set({ status, error: 'Deneme' }).where(eq(schema.fiscalReceipts.id, f.id)).run();
}

/** Sepet iptal sayıldı, cihazın "ödendi"si sonradan gelecek */
async function gecOdendi(o: OrderDTO, items?: { itemId: string; qty: number }[]) {
  const f = await gonder(o.id, items ? { items } : {});
  await h.ok('kasa', 'POST', `/okc/receipts/${f.id}/cancel`, {});
  return f;
}

describe('Müşteriye geri verilen para ikinci kez sorulmaz', () => {
  it('kalem iadesinde geri verilen kısım geri verilmiş kalır; kalan ödeme iptal edilince yalnız o kısım beklenir', async () => {
    const o = await adisyon(2);
    const f = await gecOdendi(o);
    odendi(f);
    await anladim(f);
    expect((await elle(o.id, o.total)).status).toBe(200);
    const iade = await h.call<Yanit>('patron', 'POST', `/orders/${o.id}/refund-items`, { items: [kalemi(o, 0)], reason: 'Deneme' });
    expect(iade, JSON.stringify(iade.json)).toMatchObject({ status: 200 });
    const kalan = (await oku(o.id)).total;
    expect(kalan).toBeLessThan(o.total);
    await odemeIptal(o.id, (await sonOdeme(o.id)).id);
    const u = await uyarisi(f.id);
    if (u) await anladim(f);
    expect((await oku(o.id)).elle).toMatchObject({ tutar: kalan });
    expect((await elle(o.id, kalan)).status).toBe(200);
    expect((await oku(o.id)).status).toBe('kapali');
    expect(await uyarisi(f.id)).toBeUndefined();
  });

  it('sığmayan kısım geri verildiyse ödeme iptal edilip yeniden işlenince yeniden istenmez', async () => {
    const o = await adisyon(3);
    const f = await gecOdendi(o);
    expect((await ode(o.id, 5000, 'nakit')).status).toBe(200);
    odendi(f);
    await anladim(f);
    const sigan = o.total - 5000;
    expect((await elle(o.id, sigan)).status).toBe(200);
    expect(await uyarisi(f.id)).toMatchObject({ tutar: 5000, kapali: true });
    await anladim(f);
    await odemeIptal(o.id, (await sonOdeme(o.id)).id);
    // Geri verilen 5.000 sorulmaz, yalnız işlenmeyen kalır; "geri verildi" de denmez
    const u = (await uyarisi(f.id))!;
    expect(u).toMatchObject({ tutar: sigan, islenecek: sigan, kapali: false });
    expect(u.geri).toBeFalsy();
    await anladim(f);
    expect((await elle(o.id, sigan)).status).toBe(200);
    expect((await oku(o.id)).status).toBe('kapali');
    expect(await uyarisi(f.id)).toBeUndefined();
  });

  it('iki fişten geri verilen, öbürü cihazda iptal edilince "geri verildi denmişti" diye sorulur; geri verildiyse adisyon olağan ödenir', async () => {
    const o = await adisyon(2);
    const a = await gecOdendi(o);
    const b = await gecOdendi(o);
    odendi(a);
    odendi(b);
    await anladim(a);
    await anladim(b);
    expect((await elle(o.id, o.total)).status).toBe(200);
    olaylar.length = 0;
    fisIptal(a);
    expect(await oku(o.id)).toMatchObject({ status: 'acik', paid: 0 });
    expect(await uyarisi(b.id)).toMatchObject({ kod: 'K-301', tutar: o.total, geri: true, kapali: false });
    expect(olaylar.find((e) => e.kind === 'okc.error')).toMatchObject({ kod: 'K-301', geri: true });
    // Hangisi olduğu söylenmeden kapanmaz: para bizde sanılıp adisyon parasız kapanırdı
    expect(await onay(b)).toMatchObject({ status: 409, json: { code: 'okc_uyari_degisti' } });
    await anladim(b, { geri: true });
    expect(await oku(o.id)).not.toHaveProperty('elle');
    expect((await ode(o.id, o.total, 'nakit')).status).toBe(200);
    expect((await oku(o.id)).status).toBe('kapali');
    // Bir daha sorulmaz
    await odemeIptal(o.id, (await sonOdeme(o.id)).id);
    expect(await uyarisi(b.id)).toBeUndefined();
  });

  it('bir kısmı geri verildi denmişse de yeri açılınca sorulur: adisyon o tutarı müşteriden yeniden istemez', async () => {
    const o = await adisyon(1, 1);
    const pay = o.total / 2;
    const f = await gecOdendi(o);
    await ode(o.id, pay, 'nakit', { items: [kalemi(o, 1)] });
    odendi(f);
    await anladim(f);
    expect((await elle(o.id, pay, { items: [kalemi(o, 0)] })).status).toBe(200);
    expect(await uyarisi(f.id)).toMatchObject({ tutar: pay, kapali: true });
    await anladim(f);
    const nakit = (await oku(o.id)).payments.find((p) => p.methodId === tur('nakit'))!;
    await odemeIptal(o.id, nakit.id);
    expect(await uyarisi(f.id)).toMatchObject({ geri: true, tutar: pay, islenecek: pay, kapali: false });
    expect(await ode(o.id, pay, 'nakit')).toMatchObject({ status: 409, json: { code: 'okc_alindi' } });
    await anladim(f, { geri: false });
    expect((await elle(o.id, pay)).status).toBe(200);
    expect((await oku(o.id)).status).toBe('kapali');
    expect(await uyarisi(f.id)).toBeUndefined();
  });

  it('hem işlenecek hem geri verildi denmiş para varsa önce geri verilen sorulur, uyarı kalanı için açık kalır', async () => {
    for (const geri of [true, false]) {
      const o = await adisyon(3);
      const f = await gecOdendi(o);
      expect((await ode(o.id, 5000, 'nakit')).status).toBe(200);
      odendi(f);
      await anladim(f);
      expect((await elle(o.id, o.total - 5000)).status).toBe(200);
      await anladim(f);
      const [nakit, cihazin] = (await oku(o.id)).payments;
      await odemeIptal(o.id, cihazin!.id);
      expect(await uyarisi(f.id)).toMatchObject({ tutar: o.total - 5000 });
      await odemeIptal(o.id, nakit!.id);
      expect(await uyarisi(f.id)).toMatchObject({ geri: true, tutar: 5000, islenecek: 5000 });
      await anladim(f, { geri });
      const kalan = geri ? o.total - 5000 : o.total;
      const u = (await uyarisi(f.id))!;
      expect(u).toMatchObject({ tutar: kalan, islenecek: kalan });
      expect(u.geri).toBeFalsy();
      await anladim(f);
      expect((await elle(o.id, kalan)).status).toBe(200);
      if (geri) expect((await ode(o.id, 5000, 'nakit')).status).toBe(200);
      expect((await oku(o.id)).status).toBe('kapali');
      expect(await uyarisi(f.id)).toBeUndefined();
    }
  });

  it('kalem seçilmeden işlenen tutar da fişin kaleminden düşer: kalanı öbür müşterinin hesabına yazılmaz, geri verilir', async () => {
    const o = await adisyon(1, 1, 1);
    const pay = o.total / 3;
    const f = await gecOdendi(o, [kalemi(o, 0), kalemi(o, 1)]);
    await ode(o.id, pay, 'nakit', { items: [kalemi(o, 0)] });
    odendi(f);
    expect(await uyarisi(f.id)).toMatchObject({ tutar: pay * 2, islenecek: pay });
    await anladim(f);
    // Bir kısmı, sonra kalanı: ikisi de kalemsiz
    expect((await elle(o.id, 3000)).status).toBe(200);
    expect((await oku(o.id)).elle).toMatchObject({ tutar: pay - 3000 });
    expect((await elle(o.id, pay - 3000)).status).toBe(200);
    expect(await uyarisi(f.id)).toMatchObject({ tutar: pay, islenecek: 0 });
    expect((await elle(o.id, pay)).status).toBe(409);
    await anladim(f);
    expect(await oku(o.id)).toMatchObject({ status: 'acik', paid: pay * 2 });
    expect((await ode(o.id, pay, 'nakit', { items: [kalemi(o, 2)] })).status).toBe(200);
    expect(await uyarisi(f.id)).toBeUndefined();
  });

  it('aynı kaleme iki fiş düşerse kalemin değerinden fazlası işlenmez: fazlası öbür müşteriye yazılmaz, sıra önemli değildir', async () => {
    for (const ilkOnce of [true, false]) {
      const o = await adisyon(1, 1);
      const pay = o.total / 2;
      const [a, b] = [await gecOdendi(o, [kalemi(o, 0)]), await gecOdendi(o, [kalemi(o, 0)])];
      const [once, sonra] = ilkOnce ? [a, b] : [b, a];
      odendi(once);
      await anladim(once);
      expect((await elle(o.id, pay)).status).toBe(200);
      odendi(sonra);
      expect(await uyarisi(sonra.id), String(ilkOnce)).toMatchObject({ tutar: pay, islenecek: 0 });
      expect((await elle(o.id, pay)).status).toBe(409);
    }
    // Aynı satırda iki müşterinin malı: iki fişin de yeri vardır
    const iki = await adisyon(2);
    const [x, y] = [await gecOdendi(iki, [kalemi(iki, 0)]), await gecOdendi(iki, [kalemi(iki, 0)])];
    odendi(y);
    await anladim(y);
    expect((await elle(iki.id, iki.total / 2)).status).toBe(200);
    odendi(x);
    expect(await uyarisi(x.id)).toMatchObject({ tutar: iki.total / 2, islenecek: iki.total / 2 });
    await anladim(x);
    expect((await elle(iki.id, iki.total / 2)).status).toBe(200);
    expect((await oku(iki.id)).status).toBe('kapali');
    // İlkinden yalnız bir kısmı işlendiyse öbüründen kalemin kalanı işlenir
    const o = await adisyon(3, 1);
    const pay = (o.total / 4) * 3;
    const [a, b] = [await gecOdendi(o, [kalemi(o, 0, 3)]), await gecOdendi(o, [kalemi(o, 0, 3)])];
    odendi(b);
    await anladim(b);
    expect((await elle(o.id, 5000)).status).toBe(200);
    odendi(a);
    expect(await uyarisi(a.id)).toMatchObject({ tutar: pay, islenecek: pay - 5000 });
    await anladim(a);
    expect((await oku(o.id)).elle).toMatchObject({ tutar: pay - 5000 });
    expect((await elle(o.id, pay - 5000)).status).toBe(200);
    expect(await uyarisi(a.id)).toMatchObject({ tutar: 5000, islenecek: 0 });
    expect(await uyarisi(b.id)).toMatchObject({ tutar: pay - 5000, islenecek: 0 });
    await anladim(a);
    await anladim(b);
    expect((await ode(o.id, o.total - pay, 'nakit', { items: [kalemi(o, 1)] })).status).toBe(200);
    expect((await oku(o.id)).status).toBe('kapali');
  });

  it('iki fişten biri sorulurken öbürünün iptal edilen parası unutulmaz: sırası gelince o da işlenir', async () => {
    const o = await adisyon(2);
    const eski = await gecOdendi(o);
    const yeni = await gecOdendi(o);
    await ode(o.id, 4000, 'nakit');
    odendi(yeni);
    await anladim(yeni);
    expect((await elle(o.id, o.total - 4000)).status).toBe(200);
    await anladim(yeni);
    odendi(eski);
    await anladim(eski);
    const cihazin = (await oku(o.id)).payments.find((p) => p.amount === o.total - 4000)!;
    await odemeIptal(o.id, cihazin.id);
    for (const f of [eski, yeni]) {
      const u = await uyarisi(f.id);
      if (u?.geri) await anladim(f, { geri: true });
    }
    expect(await uyarisi(yeni.id)).toMatchObject({ tutar: o.total - 4000, islenecek: o.total - 4000 });
    expect(await ode(o.id, o.total - 4000, 'nakit')).toMatchObject({ status: 409, json: { code: 'okc_alindi' } });
    await anladim(yeni);
    expect((await elle(o.id, o.total - 4000)).status).toBe(200);
    expect((await oku(o.id)).status).toBe('kapali');
  });

  it('yer ikram geri alınınca açıldıysa da sorulur', async () => {
    const o = await adisyon(1, 1);
    const pay = o.total / 2;
    const f = await gecOdendi(o, [kalemi(o, 0)]);
    const ikram = (undo: boolean) => h.ok('patron', 'POST', `/orders/${o.id}/items/${o.items[0]!.id}/comp`, { reason: 'Deneme', undo });
    await ikram(false);
    odendi(f);
    await anladim(f);
    expect(await uyarisi(f.id)).toBeUndefined();
    await ikram(true);
    expect(await uyarisi(f.id)).toMatchObject({ geri: true, tutar: pay, islenecek: pay });
    await anladim(f, { geri: false });
    expect((await elle(o.id, pay, { items: [kalemi(o, 0)] })).status).toBe(200);
  });

  it('soru açıkken adisyon başka fişle kapanırsa "Para bizde" uyarıyı kapatmaz: para geri verilecektir', async () => {
    const o = await adisyon(2);
    const f = await gecOdendi(o);
    const g = await gonder(o.id);
    await fisDurumu(g, 'hata');
    await ode(o.id, o.total, 'nakit');
    odendi(f);
    await anladim(f);
    await odemeIptal(o.id, (await sonOdeme(o.id)).id);
    expect(await uyarisi(f.id)).toMatchObject({ geri: true });
    odendi(g);
    expect((await oku(o.id)).status).toBe('kapali');
    expect(await onay(f, { geri: false })).toMatchObject({ status: 409, json: { code: 'okc_uyari_degisti' } });
    const u = (await uyarisi(f.id))!;
    expect(u).toMatchObject({ tutar: o.total, islenecek: 0, kapali: true });
    expect(u.geri).toBeFalsy();
    await anladim(f);
    expect(await uyarisi(f.id)).toBeUndefined();
  });

  it('para hâlâ bizdeyse elle işlenir (müşteriye nakdi geri verildi, cihazınki kaldı)', async () => {
    const o = await adisyon(2);
    const f = await gecOdendi(o);
    await ode(o.id, o.total, 'nakit');
    odendi(f);
    await anladim(f);
    await odemeIptal(o.id, (await sonOdeme(o.id)).id);
    expect(await uyarisi(f.id)).toMatchObject({ geri: true, tutar: o.total, islenecek: o.total });
    expect(await ode(o.id, o.total, 'nakit')).toMatchObject({ status: 409, json: { code: 'okc_alindi' } });
    await anladim(f, { geri: false });
    expect((await oku(o.id)).elle).toMatchObject({ tutar: o.total });
    expect((await elle(o.id, o.total)).status).toBe(200);
    expect((await oku(o.id)).status).toBe('kapali');
    expect(await uyarisi(f.id)).toBeUndefined();
  });

  it('kapanmış satış iptal edilince elle işlenmiş para için ikinci iade istenmez', async () => {
    const o = await adisyon(2);
    const f = await gecOdendi(o);
    odendi(f);
    await anladim(f);
    expect((await elle(o.id, o.total)).status).toBe(200);
    expect((await h.call('patron', 'POST', `/orders/${o.id}/cancel-closed`, { reason: 'Deneme' })).status).toBe(200);
    expect((await oku(o.id)).status).toBe('iptal');
    expect(await uyarisi(f.id)).toBeUndefined();
  });
});

describe('Kutudaki uyarı güncel kalır', () => {
  it('uyarı açıkken ödeme iptal edilir ya da adisyon yeniden açılırsa ekranlara haber gider', async () => {
    const o = await adisyon(2);
    const f = await gecOdendi(o);
    await ode(o.id, o.total, 'nakit');
    odendi(f);
    expect(await uyarisi(f.id)).toMatchObject({ kapali: true });
    olaylar.length = 0;
    await odemeIptal(o.id, (await sonOdeme(o.id)).id);
    expect(olaylar.filter((e) => e.topic === 'okc')).toMatchObject([{ kind: 'okc.uyari_degisti', orderId: o.id }]);
    expect(await uyarisi(f.id)).toMatchObject({ kapali: false, islenecek: o.total });

    const k = await adisyon(1);
    const g = await gecOdendi(k);
    await ode(k.id, k.total, 'nakit');
    odendi(g);
    olaylar.length = 0;
    await h.ok('patron', 'POST', `/orders/${k.id}/reopen`, { reason: 'Deneme' });
    expect(olaylar.filter((e) => e.topic === 'okc')).toMatchObject([{ kind: 'okc.uyari_degisti', orderId: k.id }]);
  });

  it('ekranda eski hâli görünen uyarı kapatılmaz: "geri verdim" diyen kişi parayı işleyecek duruma düşmez', async () => {
    const o = await adisyon(2);
    const f = await gecOdendi(o);
    await ode(o.id, o.total, 'nakit');
    odendi(f);
    const gorulen = (await uyarisi(f.id))!;
    await odemeIptal(o.id, (await sonOdeme(o.id)).id);
    const red = await onay(f, { gorulen: { tutar: gorulen.tutar, islenecek: gorulen.islenecek, kapali: gorulen.kapali } });
    expect(red).toMatchObject({ status: 409, json: { code: 'okc_uyari_degisti' } });
    expect(red.json.error).toMatch(/değişti/);
    // Tutarın adisyona sığıp sığmadığını bilmeyen kutu (uyarı bellekteydi) da kapatmaz
    const k = await adisyon(1);
    const g = await gecOdendi(k);
    await ode(k.id, 1000, 'nakit');
    odendi(g);
    expect(await onay(g, { gorulen: { tutar: g.amount, islenecek: null, kapali: false } })).toMatchObject({ status: 409, json: { code: 'okc_uyari_degisti' } });
    await anladim(g);
    const yeni = (await uyarisi(f.id))!;
    await anladim(f, { gorulen: { tutar: yeni.tutar, islenecek: yeni.islenecek, kapali: yeni.kapali } });
    expect((await oku(o.id)).elle).toMatchObject({ tutar: o.total });
  });
});

describe('Cihazın parası müşterinin borcuna yazılmaz', () => {
  const musteri = async () => (await h.ok<{ id: string }>('patron', 'POST', '/customers', { name: 'Deneme Müşterisi', phone: `0500${String(Date.now()).slice(-7)}` })).id;
  it('"Başka yoldan aldım" açık hesapla reddedilir; cihaz açık hesap bildirdiyse yazılır', async () => {
    const customerId = await musteri();
    const o = await adisyon(1);
    const f = await gecOdendi(o);
    odendi(f);
    await anladim(f);
    expect((await oku(o.id)).elle).not.toHaveProperty('cari');
    const cari = (id: string, amount: number) => h.call<Yanit>('patron', 'POST', `/orders/${id}/payments`, { methodId: tur('cari'), amount, customerId, elle: true });
    const red = await cari(o.id, o.total);
    expect(red, JSON.stringify(red.json)).toMatchObject({ status: 409, json: { code: 'okc_elle' } });
    expect((await oku(o.id)).paid).toBe(0);
    expect((await elle(o.id, o.total)).status).toBe(200);

    const k = await adisyon(1);
    const g = await gecOdendi(k);
    odendi(g, [[ACIK_HESAP, g.amount]]);
    await anladim(g);
    expect((await oku(k.id)).elle).toMatchObject({ tutar: k.total, cari: k.total });
    expect((await cari(k.id, k.total)).status).toBe(200);
    expect((await oku(k.id)).status).toBe('kapali');
  });
});

describe('Açık hesabın sınırı', () => {
  it('cihaz karışık bildirdiyse borca yalnız açık hesap kısmı yazılır; "elle" demeyen kalemli istek de reddedilir', async () => {
    const customerId = (await h.ok<{ id: string }>('patron', 'POST', '/customers', { name: 'Deneme İki', phone: `0501${String(Date.now()).slice(-7)}` })).id;
    const o = await adisyon(1, 1);
    const f = await gecOdendi(o);
    odendi(f, [[3, o.total - 6000], [ACIK_HESAP, 6000]]);
    await anladim(f);
    expect((await oku(o.id)).elle).toMatchObject({ tutar: o.total, cari: 6000 });
    const cari = (amount: number, ek: object = { elle: true }) => h.call<Yanit>('patron', 'POST', `/orders/${o.id}/payments`, { methodId: tur('cari'), amount, customerId, ...ek });
    for (const red of [await cari(o.total), await cari(o.total / 2, { items: [kalemi(o, 0)] })]) expect(red, JSON.stringify(red.json)).toMatchObject({ status: 409, json: { code: 'okc_elle' } });
    expect((await cari(6000)).status).toBe(200);
    expect((await oku(o.id)).elle).not.toHaveProperty('cari');
    expect(await cari(1000)).toMatchObject({ status: 409 });
    expect((await elle(o.id, o.total - 6000)).status).toBe(200);
    expect((await oku(o.id)).status).toBe('kapali');
  });

  it('biri kart biri açık hesap iki fiş varsa sıra önemli değildir: borç yalnız açık hesap fişine düşer', async () => {
    const customerId = (await h.ok<{ id: string }>('patron', 'POST', '/customers', { name: 'Deneme Üç', phone: `0502${String(Date.now()).slice(-7)}` })).id;
    for (const cariIlk of [true, false])
      for (const kartOnce of [true, false]) {
        const o = await adisyon(1, 1);
        const pay = o.total / 2;
        const a = await gecOdendi(o, [kalemi(o, 0)]);
        const b = await gecOdendi(o, [kalemi(o, 1)]);
        odendi(a, [[cariIlk ? ACIK_HESAP : 3, pay]]);
        odendi(b, [[cariIlk ? 3 : ACIK_HESAP, pay]]);
        await anladim(a);
        await anladim(b);
        const kart = () => elle(o.id, pay);
        const borc = () => h.call<Yanit>('patron', 'POST', `/orders/${o.id}/payments`, { methodId: tur('cari'), amount: pay, customerId, elle: true });
        for (const isle of kartOnce ? [kart, borc] : [borc, kart]) expect(await isle(), `${cariIlk} ${kartOnce}`).toMatchObject({ status: 200 });
        expect((await oku(o.id)).status).toBe('kapali');
      }
  });
});

describe('Cihazın ödemesi başkasının hesabını kapatmaz', () => {
  it('eksik fişin (K-302) uyarısı aynı adisyonun ikinci fişiyle kapanmaz', async () => {
    const o = await adisyon(1, 1, 1);
    const pay = o.total / 3;
    const a = await gonder(o.id, { items: [kalemi(o, 0)] });
    odendi(a, [[8, pay]]);
    expect(await uyarisi(a.id)).toMatchObject({ kod: 'K-302', tutar: pay });
    const b = await gonder(o.id, { items: [kalemi(o, 1), kalemi(o, 2)] });
    // İkinci fiş de kısmen ödemesiz: alınan kısım kalemsiz, tutar olarak işlenir
    odendi(b, [[3, 2 * pay - 1000], [8, 1000]]);
    expect(await uyarisi(a.id)).toMatchObject({ kod: 'K-302', tutar: pay });
  });

  it('gönderimi hata görünen sepetin kalemi nakit ödendiyse geç gelen "ödendi" öbür müşterinin hesabına yazılmaz', async () => {
    const o = await adisyon(1, 1);
    const pay = o.total / 2;
    const f = await gonder(o.id, { items: [kalemi(o, 0)] });
    await fisDurumu(f, 'hata');
    expect((await ode(o.id, pay, 'nakit', { items: [kalemi(o, 0)] })).status).toBe(200);
    odendi(f);
    expect(await oku(o.id)).toMatchObject({ status: 'acik', paid: pay });
    expect(await uyarisi(f.id)).toMatchObject({ kod: 'K-301', tutar: pay, islenecek: 0, kapali: false });
  });

  it('hata görünen sepetle yenisi aynı kalemi ödediyse ikincisi öbür müşteriye yazılmaz', async () => {
    const o = await adisyon(1, 1);
    const pay = o.total / 2;
    const f = await gonder(o.id, { items: [kalemi(o, 0)] });
    await fisDurumu(f, 'hata');
    const g = await gonder(o.id, { items: [kalemi(o, 0)] });
    odendi(f);
    odendi(g);
    expect(await oku(o.id)).toMatchObject({ status: 'acik', paid: pay });
    expect(await uyarisi(g.id)).toMatchObject({ kod: 'K-301', tutar: pay, islenecek: 0 });
  });

  it('kalemi başka adisyona taşınmış ya da nakit ödenmiş hata sepeti eksik kapansa da öbür müşteriye yazılmaz', async () => {
    const o = await adisyon(1, 1);
    const pay = o.total / 2;
    const f = await gonder(o.id, { items: [kalemi(o, 0)] });
    await fisDurumu(f, 'hata');
    expect((await ode(o.id, pay, 'nakit', { items: [kalemi(o, 0)] })).status).toBe(200);
    odendi(f, [[3, pay - 3000], [8, 3000]]);
    expect(await oku(o.id)).toMatchObject({ status: 'acik', paid: pay });
    expect(await uyarisi(f.id)).toMatchObject({ kod: 'K-301', tutar: pay - 3000, islenecek: 0 });

    const k = await adisyon(1, 1);
    const hedef = await adisyon(1);
    const g = await gonder(k.id, { items: [kalemi(k, 0)] });
    await fisDurumu(g, 'hata');
    const { db, schema } = await import('../server/db/client');
    db.update(schema.orderItems).set({ orderId: hedef.id }).where(eq(schema.orderItems.id, k.items[0]!.id)).run();
    odendi(g);
    expect(await oku(k.id)).toMatchObject({ status: 'acik', paid: 0 });
    expect(await uyarisi(g.id)).toMatchObject({ kod: 'K-301', islenecek: 0 });
  });

  it('kalemi ödenmemişse geç gelen "ödendi" olağan işlenir', async () => {
    const o = await adisyon(1, 1);
    const f = await gonder(o.id, { items: [kalemi(o, 0)] });
    await fisDurumu(f, 'hata');
    odendi(f);
    expect(await oku(o.id)).toMatchObject({ status: 'acik', paid: o.total / 2 });
    expect(await uyarisi(f.id)).toBeUndefined();
  });
});
