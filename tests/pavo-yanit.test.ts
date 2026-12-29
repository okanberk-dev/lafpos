import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { OrderDTO } from '@shared/types';
import { cihazYaniti } from '../server/okc/cihaz-yaniti';
import type { PavoExchange } from '../server/okc/pavo';
import { pavoTiming, resetPavo } from '../server/okc/providers/pavo';
import { type FakePavo, startFakePavo } from './fake-pavo';
import { type Harness, startApp } from './harness';
import { magaza } from './pavo-magaza';

/**
 * Pavo satışı reddedince yanıtının tamamı saklanır (Marina, 29 Aralık 2026, kod 224): cihazın istediği alanın adı `Message`'da
 * değil `Errors`'ta, `Data`'da ya da belgesiz bir alanda olabilir; önce yalnız ileti ve kod kalıyordu
 */
const RET = {
  HasError: true,
  HasAbondon: false,
  ErrorCode: '224',
  Message: 'NACE faaliyet kodunuza göre %10.0 KDV ile satış yapamazsınız.',
  Errors: [{ PropertyName: 'Sale.AddedSaleItems[0].YeniAlan', ErrorMessage: 'Alan zorunlu' }],
  Data: { SaleId: null, Customer: { FirstName: 'Ayşe', TaxNumber: '12345678901', Note: null }, Items: [{ TaxGroupCode: 'KDV10', RequiredActivityCode: '561101' }] },
  ValidationDetail: { Rule: 'NACE', Card: { MaskedPan: '454671******1234' } },
  TransactionHandle: { SerialNumber: 'PAV860000001', Fingerprint: 'gizli-kimlik' },
};

describe('cihazın yanıtı, kişi ve kart bilgisi olmadan', () => {
  it('bilinen ve belgesiz her alan adı durur; kişi, kart ve kasanın kimliği görünmez', () => {
    const metin = cihazYaniti(RET);
    const y = JSON.parse(metin) as Record<string, unknown>;
    expect(y).toEqual({
      HasError: true,
      HasAbondon: false,
      ErrorCode: '224',
      Message: RET.Message,
      Errors: RET.Errors,
      Data: { SaleId: null, Customer: { FirstName: '(gizli)', TaxNumber: '(gizli)', Note: null }, Items: [{ TaxGroupCode: 'KDV10', RequiredActivityCode: '561101' }] },
      ValidationDetail: { Rule: 'NACE', Card: { MaskedPan: '(gizli)' } },
    });
    for (const s of ['Ayşe', '12345678901', '454671', '1234', 'PAV860000001', 'gizli-kimlik']) expect(metin.replace('224', '')).not.toContain(s);
  });

  it('adı gizli görünmeyen alandaki telefon, kart, e-posta ve belirteç de maskelenir', () => {
    const metin = cihazYaniti({ HasError: true, Not: '0532 123 45 67', Diger: 5321234567, Errors: { 'Buyer.Email': ['ali@ornek.com yanlış', '4546 7112 3456 1234'] }, Iz: 'a'.repeat(64) });
    expect(JSON.parse(metin)).toEqual({ HasError: true, Not: '…', Diger: '…', Errors: { 'Buyer.Email': ['…@… yanlış', '…'] }, Iz: '…' });
  });

  it('işyerinin faaliyet kodları gizlenen bir alanın altında da görünür, yanındaki kimliği görünmez; yıldızlı kart no’su maskelenir', () => {
    const metin = cihazYaniti({ Merchant: { Name: 'Örnek Ltd', TaxNumber: '1234567890', NaceCodes: ['56.10.17', '56.30.03'], AllowedTaxGroups: ['KDV20'] }, UserMessage: 'Tanım yok', Not: '454671******1234', PanTokenError: 'x' });
    expect(JSON.parse(metin)).toEqual({ Merchant: { Name: '(gizli)', TaxNumber: '(gizli)', NaceCodes: ['56.10.17', '56.30.03'], AllowedTaxGroups: ['KDV20'] }, UserMessage: 'Tanım yok', Not: '…', PanTokenError: 'x' });
  });

  it('büyük ya da derin yanıt kısalır', () => {
    let derin: unknown = 'dip';
    for (let i = 0; i < 40; i++) derin = { ic: derin };
    expect(cihazYaniti({ Data: derin, Liste: Array.from({ length: 500 }, (_, i) => ({ i, metin: 'uzun metin '.repeat(200) })) }).length).toBeLessThanOrEqual(6000);
  });
});

describe('yönetim ekranına giden son yanıtlar', () => {
  let h: Harness;
  let device: FakePavo;
  let m: ReturnType<typeof magaza>;
  const yanitlar = async () => (await h.ok<{ pavo: { exchanges: PavoExchange[] } }>('patron', 'GET', '/okc/status')).pavo.exchanges;
  const satisRetleri = async () => (await yanitlar()).filter((x) => x.path === '/CompleteSale' && x.yanit);

  beforeAll(async () => {
    for (const k of ['PAVO_URL', 'PAVO_SERIAL', 'PAVO_FINGERPRINT']) delete process.env[k];
    Object.assign(pavoTiming, { sendWaitMs: 400 });
    device = await startFakePavo();
    h = await startApp();
    m = magaza(h, () => device);
    await h.ok('patron', 'PUT', '/okc/settings', { provider: 'pavo' });
    await h.ok('patron', 'PUT', '/okc/pavo', { address: device.url, serial: device.serial });
    await h.ok('patron', 'POST', '/okc/pair');
    await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
  });
  afterAll(async () => {
    resetPavo(null);
    h?.cleanup();
    await device?.close();
  });
  const reddet = async (ek: object = {}) => {
    device.nextSaleReply = { ...RET, ...ek };
    return m.gonder((await h.ok<OrderDTO>('kasa', 'GET', `/orders/${(await m.adisyon()).id}`)).id);
  };

  it('reddedilen satışın yanıtı tam görünür; kasiyere yalnız cümlesi gider, başarılı yanıt saklanmaz', async () => {
    const r = await reddet();
    expect(r.status).toBe(502);
    expect(r.json.error).toMatch(/^Pavo bu satışı reddetti.*\(kod 224\)$/);
    expect(r.json.error).not.toContain('RequiredActivityCode');
    const [x] = await satisRetleri();
    expect(x).toMatchObject({ ok: false, errorCode: '224', message: RET.Message });
    expect(x!.yanit).toContain('RequiredActivityCode');
    expect(x!.yanit).toContain('YeniAlan');
    expect((await yanitlar()).filter((y) => y.ok).every((y) => y.yanit === undefined)).toBe(true);
  });

  it('sonraki sorgular ve kasanın yeniden başlaması reddi silmez; en çok beş ret saklanır', async () => {
    for (let i = 0; i < 6; i++) await h.call('patron', 'POST', '/okc/test');
    expect(await satisRetleri()).toHaveLength(1);
    resetPavo(undefined as never);
    expect(await satisRetleri()).toHaveLength(1);
    for (let i = 0; i < 6; i++) await reddet({ Data: { Sira: i } });
    resetPavo(undefined as never);
    const son = await satisRetleri();
    expect(son.map((x) => (JSON.parse(x.yanit!) as { Data: { Sira: number } }).Data.Sira)).toEqual([5, 4, 3, 2, 1]);
  });

  it('başka cihaza geçilince eskisinin yanıtı görünmez; dönünce yine görünür', async () => {
    const seri = device.serial;
    await h.ok('patron', 'PUT', '/okc/pavo', { address: device.url, serial: 'PAV860000999' });
    expect(await satisRetleri()).toEqual([]);
    await h.ok('patron', 'PUT', '/okc/pavo', { address: device.url, serial: seri });
    expect(await satisRetleri()).toHaveLength(5);
  });
});
