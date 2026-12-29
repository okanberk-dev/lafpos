import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { resetPavo } from '../server/okc/providers/pavo';
import { type FakePavo, startFakePavo } from './fake-pavo';
import { type Harness, startApp } from './harness';

/**
 * "KDV gruplarını cihazdan oku" (Marina, 29 Aralık 2026, kod 224): aynı oran için cihazda `KDV10`'dan başka bir grup kodu
 * olabilir. Ucun adı belgesiz: yalnız listeleyen, gövdesiz istek gider; uç yoksa cihazın yanıtı aynen görünür
 */
describe('cihazın KDV grupları', () => {
  let h: Harness;
  let device: FakePavo;
  const oku = (kim = 'patron') => h.call<{ yol: string | null; yanit: string; error?: string }>(kim, 'POST', '/okc/pavo/kdv-gruplari');
  const giden = () => device.requests.map((r) => r.path);

  beforeAll(async () => {
    for (const k of ['PAVO_URL', 'PAVO_SERIAL', 'PAVO_FINGERPRINT']) delete process.env[k];
    device = await startFakePavo();
    h = await startApp();
    await h.ok('patron', 'PUT', '/okc/settings', { provider: 'pavo' });
    await h.ok('patron', 'PUT', '/okc/pavo', { address: device.url, serial: device.serial });
    await h.ok('patron', 'POST', '/okc/pair');
  });
  afterAll(async () => {
    resetPavo(null);
    h?.cleanup();
    await device?.close();
  });
  beforeEach(() => {
    device.requests.length = 0;
    device.kdvGrubu = null;
  });

  it('uç yoksa her adın yanıtı aynen döner; istekte zarftan başka bir şey yok, satış ve ayar ucu çağrılmaz', async () => {
    const once = await h.ok('patron', 'GET', '/admin/settings');
    const r = await oku();
    expect(r.status).toBe(200);
    expect(r.json).toMatchObject({ yol: null, yanit: ['/TaxGroups', '/GetTaxGroups', '/TaxGroupList'].map((y) => `${y}: Cihazdan tanınmayan yanıt (HTTP 404)`).join('\n') });
    expect(giden()).toEqual(['/TaxGroups', '/GetTaxGroups', '/TaxGroupList']);
    for (const x of device.requests) expect(Object.keys(x.body)).toEqual(['TransactionHandle']);
    expect(await h.ok('patron', 'GET', '/admin/settings')).toEqual(once);
    // Bilinmeyen uç eşleştirmeyi ve sıra no'yu bozmaz: sonraki istek geçer
    expect((await h.ok<{ paired: boolean }>('patron', 'POST', '/okc/test')).paired).toBe(true);
  });

  it('liste gelince alanlarıyla görünür ve "Cihazın son yanıtları"nda durur; sonraki ad denenmez', async () => {
    device.kdvGrubu = { yol: '/GetTaxGroups', data: [{ TaxGroupCode: 'KDV10', Rate: 10, NaceCode: '561101' }, { TaxGroupCode: 'KDV10Y', Rate: 10, NaceCode: '563002' }] };
    const r = await oku();
    expect(r.json.yol).toBe('/GetTaxGroups');
    expect((JSON.parse(r.json.yanit) as { Data: unknown }).Data).toEqual(device.kdvGrubu.data);
    expect(giden()).toEqual(['/TaxGroups', '/GetTaxGroups']);
    const { pavo } = await h.ok<{ pavo: { exchanges: { path: string; ok: boolean; yanit?: string }[] } }>('patron', 'GET', '/okc/status');
    expect(pavo.exchanges[0]).toMatchObject({ path: '/GetTaxGroups', ok: true, yanit: r.json.yanit });
  });

  it('yalnız yönetici sorar; cihaza ulaşılamazsa öbür adlar denenmez', async () => {
    expect((await oku('kasa')).status).toBe(403);
    expect(giden()).toEqual([]);
    await device.close();
    const r = await oku();
    expect(r.status).toBe(502);
    expect(r.json.error).toMatch(/Cihaz/);
  });
});
