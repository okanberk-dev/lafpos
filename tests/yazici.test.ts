import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { etiketYaziciAdlari, NO_PRINTER_HINT, parsePrinters, pickReceiptPrinter, printerSetupStep, type WinPrinter } from '../server/lib/yazici';
import { type FakePavo, startFakePavo } from './fake-pavo';
import { type Harness, startApp } from './harness';

/**
 * Fiş yazıcısı (Windows kurulumu): kasa kısayolunun betiği yazıcıları bildirir, AsilPOS fişin çıkacağını söyler; tek fiş
 * yazıcısı kendiliğinden seçilir, birden çoksa yönetimden seçilir
 */
const p = (name: string, extra: Partial<WinPrinter> = {}): WinPrinter => ({ name, port: 'USB001', driver: null, isDefault: false, offline: false, ...extra });

describe('fiş yazıcısının seçimi', () => {
  it('PDF, XPS, OneNote ve faks yanında tek gerçek yazıcı kendiliğinden seçilir', () => {
    const list = [p('Microsoft Print to PDF', { port: 'PORTPROMPT:' }), p('Microsoft XPS Document Writer'), p('OneNote (Desktop)'), p('Fax'), p('POS-80C')];
    expect(pickReceiptPrinter(list, null)).toEqual({ name: 'POS-80C', auto: true });
  });

  it('birden çok gerçek yazıcıda adından fiş yazıcısı olduğu anlaşılan tek yazıcı; anlaşılmazsa seçim beklenir', () => {
    expect(pickReceiptPrinter([p('HP LaserJet'), p('XP-80 Thermal')], null)).toEqual({ name: 'XP-80 Thermal', auto: true });
    expect(pickReceiptPrinter([p('HP LaserJet'), p('Canon Ofis')], null)).toEqual({ name: null, auto: false });
  });

  it('seçilen yazıcı bilgisayarda varsa o; söküldüyse kendiliğinden seçime döner', () => {
    const list = [p('HP LaserJet'), p('XP-80 Thermal')];
    expect(pickReceiptPrinter(list, 'HP LaserJet')).toEqual({ name: 'HP LaserJet', auto: false });
    expect(pickReceiptPrinter(list, 'Eski yazıcı')).toEqual({ name: 'XP-80 Thermal', auto: true });
  });

  it('betiğin JSON’u: tek yazıcıda nesne, çokta dizi; adsız ve tekrar eden düşer', () => {
    expect(parsePrinters({ Name: 'POS-80C', PortName: 'USB001', DriverName: 'POS-80C', Default: true, WorkOffline: false })).toEqual([
      { name: 'POS-80C', port: 'USB001', driver: 'POS-80C', isDefault: true, offline: false },
    ]);
    expect(parsePrinters([{ Name: 'A' }, { Name: 'A' }, { PortName: 'x' }, null]).map((x) => x.name)).toEqual(['A']);
    expect(parsePrinters('bozuk')).toEqual([]);
  });

  it('kasa kısayolu Chrome’dan önce yazıcı betiğini çalıştırır; betik yalnız ASCII ve kurulum paketine girer', () => {
    const root = join(__dirname, '..');
    const bat = readFileSync(join(root, 'scripts/kasa/windows/AsilPOS-Kasa.bat'), 'utf8');
    expect(bat.indexOf('kasa-yazici.ps1')).toBeGreaterThan(0);
    expect(bat.indexOf('kasa-yazici.ps1')).toBeLessThan(bat.indexOf(':chrome'));
    const ps1 = readFileSync(join(root, 'scripts/kasa/windows/kurulum/kasa-yazici.ps1'), 'latin1');
    expect(/^[\x00-\x7f]*$/.test(ps1)).toBe(true);
    expect(ps1).toContain('/api/kasa/yazicilar');
    expect(ps1).toContain('SetDefaultPrinter');
    expect(readFileSync(join(root, 'scripts/kasa/windows/kurulum/paket.mjs'), 'utf8')).toMatch(/\['kasa-yazici\.ps1', 'kasa-yazici\.ps1'\]/);
  });
});

describe('Kurulumu yap: Fiş yazıcısı adımı (Yazarkasa POS, Token kablolu ve Pavo)', () => {
  const pdf = p('Microsoft Print to PDF', { port: 'PORTPROMPT:' });

  it('tek fiş yazıcısı bulunur ve kendiliğinden seçilir', () => {
    expect(printerSetupStep([pdf, p('OneNote (Desktop)'), p('POS-80C')], null)).toEqual({ status: 'tamam', detail: 'POS-80C · kendiliğinden seçildi' });
  });

  it('yazıcı görünmüyorsa (hiç bildirilmedi ya da yalnız PDF, XPS) uyarı: hata değil, ne yapılacağını söyler', () => {
    for (const list of [[], [pdf, p('Microsoft XPS Document Writer')]]) {
      expect(printerSetupStep(list, null)).toEqual({ status: 'uyari', detail: NO_PRINTER_HINT });
    }
    expect(NO_PRINTER_HINT).toBe('Yazıcı görünmüyor: USB kablosunu ve Windows sürücüsünü kontrol edin, sonra AsilPOS Kasa’yı kapatıp açın');
  });

  it('birden çok yazıcı: seçileni ya da adından anlaşılanı söyler, sayısını da; kararsızsa seçim ister (uyarı)', () => {
    const list = [pdf, p('HP LaserJet'), p('XP-80 Thermal')];
    expect(printerSetupStep(list, null)).toEqual({ status: 'tamam', detail: 'XP-80 Thermal · kendiliğinden seçildi · bilgisayarda 2 yazıcı var' });
    expect(printerSetupStep(list, 'HP LaserJet')).toEqual({ status: 'tamam', detail: 'HP LaserJet · seçildi · bilgisayarda 2 yazıcı var' });
    const kararsiz = printerSetupStep([p('HP LaserJet'), p('Canon Ofis')], null);
    expect(kararsiz.status).toBe('uyari');
    expect(kararsiz.detail).toContain('2 yazıcı var');
    expect(kararsiz.detail).toContain('Yazıcıyı seç');
  });
});

describe('etiket yazıcısı fiş yazıcısı seçilmez (etiket basan mağaza)', () => {
  const pdf = p('Microsoft Print to PDF', { port: 'PORTPROMPT:' });
  const FIS = p('POS-80C');
  const ETIKET = p('XP-420B', { port: 'USB002', driver: 'Xprinter XP-420B' });
  const IKI_KIPLI = p('XP-365B', { port: 'USB002', driver: 'Xprinter XP-365B' });
  const OFIS = p('HP LaserJet');
  const sec = (list: WinPrinter[], chosen: string | null = null) => pickReceiptPrinter(list, chosen, etiketYaziciAdlari(list, true));
  const adlar = (list: WinPrinter[]) => [...etiketYaziciAdlari(list, true)];

  it('etiket basımı kapalıyken küme boştur ve seçim bugünkünün aynısıdır', () => {
    for (const list of [[FIS, ETIKET], [ETIKET], [FIS, IKI_KIPLI], [OFIS, IKI_KIPLI], [pdf, FIS]]) {
      expect(etiketYaziciAdlari(list, false).size).toBe(0);
      for (const chosen of [null, 'XP-420B']) {
        expect(pickReceiptPrinter(list, chosen, etiketYaziciAdlari(list, false))).toEqual(pickReceiptPrinter(list, chosen));
        expect(printerSetupStep(list, chosen, etiketYaziciAdlari(list, false))).toEqual(printerSetupStep(list, chosen));
      }
    }
    // Bugünkü kural: iki ad da fiş yazıcısına benziyor (seçim beklenir), tek yazıcı ne olursa olsun seçilir
    expect(pickReceiptPrinter([FIS, ETIKET], null)).toEqual({ name: null, auto: false });
    expect(pickReceiptPrinter([ETIKET], null)).toEqual({ name: 'XP-420B', auto: true });
  });

  it('fiş yazıcısı ve etiket yazıcısı: fiş yazıcısı kendiliğinden seçilir', () => {
    expect(adlar([pdf, FIS, ETIKET])).toEqual(['XP-420B']);
    expect(sec([pdf, FIS, ETIKET])).toEqual({ name: 'POS-80C', auto: true });
    // Adı fişe benzemeyen tek yazıcı da kalır
    expect(sec([OFIS, ETIKET])).toEqual({ name: 'HP LaserJet', auto: true });
  });

  it('yalnız etiket yazıcısı: fiş yazıcısı yok; adı değiştirilmiş kuyruk sürücüsünden tanınır', () => {
    expect(sec([pdf, ETIKET])).toEqual({ name: null, auto: false });
    expect(sec([p('Depo', { driver: 'TSC TE200' })])).toEqual({ name: null, auto: false });
    expect(sec([p('ZDesigner ZD220-203dpi ZPL', { driver: 'Generic / Text Only' })])).toEqual({ name: null, auto: false });
    // Etiket basamadığımız etiket yazıcısı da fiş basmaz
    expect(sec([FIS, p('Brother QL-800')])).toEqual({ name: 'POS-80C', auto: true });
    expect(sec([p('Brother QL-800')])).toEqual({ name: null, auto: false });
  });

  it('Zebra: etiket basan ve basamadığımız her model fişten uzak durur, fiş yazıcısı KR kalır', () => {
    const kasa = p('Kasa', { driver: 'Generic / Text Only' });
    for (const ad of ['ZDesigner ZD411-203dpi ZPL', 'ZDesigner GK420d (EPL)', 'ZDesigner LP 2844', 'ZDesigner TLP 2844-Z', 'ZDesigner ZT410-300dpi ZPL', 'Zebra ZC300', 'Zebra', 'TLP 2642', 'ZSB-DP12']) {
      const zebra = p(ad);
      expect(sec([zebra]), ad).toEqual({ name: null, auto: false });
      expect(sec([kasa, zebra]), ad).toEqual({ name: 'Kasa', auto: true });
      // Kişinin seçtiği yazıcı her zaman geçer
      expect(sec([kasa, zebra], ad), ad).toEqual({ name: ad, auto: false });
    }
    for (const kr of [p('ZDesigner KR403'), p('Zebra', { driver: 'ZDesigner KR403' })]) expect(sec([kr])).toEqual({ name: kr.name, auto: true });
    // Cep yazıcısı tek başınayken seçilir; adından anlaşılmayan yazıcının yanında karar kişinindir
    const cep = p('Zebra QLn320');
    expect(sec([cep])).toEqual({ name: 'Zebra QLn320', auto: true });
    expect(sec([kasa, cep])).toEqual({ name: null, auto: false });
  });

  it('iki kipli yazıcı ancak yanında adından anlaşılan fiş yazıcısı varsa çıkar', () => {
    expect(sec([FIS, IKI_KIPLI])).toEqual({ name: 'POS-80C', auto: true });
    expect(adlar([IKI_KIPLI])).toEqual([]);
    expect(sec([IKI_KIPLI])).toEqual({ name: 'XP-365B', auto: true });
    // Ofis yazıcısı fiş basmaz: bugünkü gibi iki kipli seçilir
    expect(sec([OFIS, IKI_KIPLI])).toEqual(pickReceiptPrinter([OFIS, IKI_KIPLI], null));
    expect(sec([OFIS, IKI_KIPLI])).toEqual({ name: 'XP-365B', auto: true });
    // Etiket yazıcısı fiş yazıcısı yerine geçmez
    expect(sec([ETIKET, IKI_KIPLI])).toEqual({ name: 'XP-365B', auto: true });
  });

  it('fiş yazıcısını model tablosu tanıyorsa da iki kipli çıkar; ofis yazıcısı seçimi bozmaz', () => {
    for (const ad of ['GP-L80160 Series', 'RP80 Printer', 'SRP-350III']) {
      const fis = p(ad);
      expect(adlar([fis, IKI_KIPLI]), ad).toEqual(['XP-365B']);
      expect(sec([fis, IKI_KIPLI]), ad).toEqual({ name: ad, auto: true });
      expect(sec([OFIS, fis, IKI_KIPLI]), ad).toEqual({ name: ad, auto: true });
      // Etiket basımı kapalıyken bugünkü seçim
      expect(pickReceiptPrinter([OFIS, fis, IKI_KIPLI], null), ad).toEqual({ name: 'XP-365B', auto: true });
      // Adından anlaşılan fiş yazıcısı önce gelir
      expect(sec([FIS, fis, ETIKET]), ad).toEqual({ name: 'POS-80C', auto: true });
    }
  });

  it('fiş yazıcısı olduğu kanıtlanmayan model iki kipliyi çıkarmaz: bugünkü seçim sürer', () => {
    // Üretici adı yetmez: aynı üretici etiket yazıcısı da yapar
    for (const ad of ['GP-H430F', 'Gprinter GP-H430F', 'BIXOLON SLP-TX400', 'Sewoo LK-B24', 'XP-42020B']) {
      const list = [p(ad), IKI_KIPLI];
      expect(adlar(list), ad).toEqual([]);
      expect(sec(list), ad).toEqual(pickReceiptPrinter(list, null));
    }
    // Yalnız etiket basan SRP modeli fiş yazıcısı sayılmaz
    for (const ad of ['SRP-770III', 'BIXOLON SRP-770III']) expect(sec([p(ad), IKI_KIPLI]), ad).toEqual({ name: 'XP-365B', auto: true });
  });

  it('kişinin seçtiği yazıcı etiket yazıcısı olsa da o', () => {
    expect(sec([FIS, ETIKET], 'XP-420B')).toEqual({ name: 'XP-420B', auto: false });
    expect(sec([ETIKET], 'XP-420B')).toEqual({ name: 'XP-420B', auto: false });
  });

  it('"Kurulumu yap" adımı aynı cevabı verir: etiket yazıcısı sayılmaz', () => {
    const adim = (list: WinPrinter[], chosen: string | null = null) => printerSetupStep(list, chosen, etiketYaziciAdlari(list, true));
    expect(adim([pdf, FIS, ETIKET])).toEqual({ status: 'tamam', detail: 'POS-80C · kendiliğinden seçildi' });
    expect(adim([pdf, ETIKET])).toEqual({ status: 'uyari', detail: NO_PRINTER_HINT });
    expect(adim([OFIS, p('Canon Ofis'), ETIKET]).detail).toContain('2 yazıcı var');
    expect(adim([FIS, ETIKET], 'XP-420B')).toEqual({ status: 'tamam', detail: 'XP-420B · seçildi' });
  });
});

describe('uçlar', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startApp();
  });
  afterAll(() => h.cleanup());

  async function fromAddr(addr: string | null, body: unknown) {
    const { createApp } = await import('../server/app');
    const env = addr ? { incoming: { socket: { remoteAddress: addr } } } : undefined;
    return createApp().request('/api/kasa/yazicilar', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }, env);
  }

  it('bildirim yalnız bu bilgisayardan; yanıtta kendiliğinden seçilen fiş yazıcısı', async () => {
    for (const addr of ['192.168.1.20', '100.101.7.9', null]) expect((await fromAddr(addr, { printers: [] })).status).toBe(403);
    const r = await fromAddr('127.0.0.1', { printers: [{ Name: 'Microsoft Print to PDF', PortName: 'PORTPROMPT:' }, { Name: 'POS-80C', PortName: 'USB001' }] });
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ name: 'POS-80C' });
  });

  it('yönetim listeyi görür ve seçer; kasa betiği seçileni alır; denetim kaydına düşer', async () => {
    expect((await h.call('garson', 'GET', '/admin/yazici')).status).toBe(403);
    const v = await h.ok<{ printers: { name: string }[]; effective: string | null; auto: boolean; reportedAt: number | null }>('patron', 'GET', '/admin/yazici');
    expect(v).toMatchObject({ effective: 'POS-80C', auto: true, reportedAt: expect.any(Number) });
    expect(v.printers.map((x) => x.name)).toEqual(['Microsoft Print to PDF', 'POS-80C']);
    await fromAddr('127.0.0.1', { printers: [{ Name: 'POS-80C' }, { Name: 'HP LaserJet' }] });
    const chosen = await h.ok<{ chosen: string; effective: string; auto: boolean }>('mudur', 'PUT', '/admin/yazici', { name: 'HP LaserJet' });
    expect(chosen).toMatchObject({ chosen: 'HP LaserJet', effective: 'HP LaserJet', auto: false });
    expect(await (await fromAddr('127.0.0.1', { printers: [{ Name: 'POS-80C' }, { Name: 'HP LaserJet' }] })).json()).toEqual({ name: 'HP LaserJet' });
    const back = await h.ok<{ chosen: string | null; effective: string }>('patron', 'PUT', '/admin/yazici', { name: null });
    expect(back).toMatchObject({ chosen: null, effective: 'POS-80C' });
    const audit = await h.ok<{ action: string }[]>('patron', 'GET', '/admin/audit?limit=5');
    expect(audit.some((a) => a.action === 'ayar.yazici')).toBe(true);
  });

  it('boş liste (yazıcı sorgusu zaman aşımı, kurulum) bilinen listeyi ve seçimi silmez', async () => {
    await h.ok('patron', 'PUT', '/admin/yazici', { name: 'HP LaserJet' });
    expect(await (await fromAddr('127.0.0.1', { printers: [] })).json()).toEqual({ name: 'HP LaserJet' });
    const v = await h.ok<{ printers: { name: string }[]; effective: string | null }>('patron', 'GET', '/admin/yazici');
    expect(v.effective).toBe('HP LaserJet');
    expect(v.printers.map((x) => x.name)).toEqual(['POS-80C', 'HP LaserJet']);
  });

  it('seçili ağ yazıcısı bir bildirimde yoksa (açılışta henüz bağlanmadı) seçim korunur', async () => {
    await fromAddr('127.0.0.1', { printers: [{ Name: 'KASA', PortName: '192.168.1.249' }, { Name: 'Microsoft Print to PDF' }] });
    await h.ok('patron', 'PUT', '/admin/yazici', { name: 'KASA' });
    expect(await (await fromAddr('127.0.0.1', { printers: [{ Name: 'Microsoft Print to PDF' }, { Name: 'OneNote' }] })).json()).toEqual({ name: 'KASA' });
    expect((await h.ok<{ effective: string | null }>('patron', 'GET', '/admin/yazici')).effective).toBe('KASA');
  });

  it('deneme fişi bildirimi yalnız ayar yetkisiyle; nasıl basıldığı geçerli olmalı', async () => {
    expect((await h.call('garson', 'POST', '/admin/yazici/deneme', { how: 'browser' })).status).toBe(403);
    expect((await h.call('patron', 'POST', '/admin/yazici/deneme', { how: 'kagit' })).status).toBe(422);
    expect(await h.ok('mudur', 'POST', '/admin/yazici/deneme', { how: 'direct' })).toEqual({ ok: true });
    const { getSyncState } = await import('../server/lib/settings');
    expect(getSyncState<{ at: number; how: string }>('kasa.denemeFisi')).toMatchObject({ at: expect.any(Number), how: 'direct' });
  });

  type Run = { device: string; running: boolean; ok: boolean | null; steps: { key: string; status: string; detail: string | null }[] };
  let device: FakePavo | null = null;
  afterAll(async () => {
    await device?.close();
  });

  it('Pavo’yu kur: yazarkasa adımlarından sonra Fiş yazıcısı; yazarkasa düşse de yazıcıya bakılır, sonucu değişmez', async () => {
    const { setSyncState } = await import('../server/lib/settings');
    // Cihaz yok (bağlantı reddedilir): yazarkasa kurulumu yarım kalır, yazıcı adımı yine değerlendirilir
    const bad = await h.ok<{ run: Run }>('patron', 'POST', '/okc/pavo/kur', { serial: 'PAV860000001', address: 'http://127.0.0.1:9' });
    expect(bad.run.ok).toBe(false);
    expect(bad.run.steps.map((x) => x.key)).toEqual(['bul', 'kaydet', 'eslestir', 'dene', 'yazici']);
    expect(bad.run.steps.find((x) => x.key === 'eslestir')?.status).toBe('hata');
    expect(bad.run.steps.find((x) => x.key === 'dene')?.status).toBe('atlandi');
    expect(bad.run.steps.at(-1)).toEqual({ key: 'yazici', label: 'Fiş yazıcısı', status: 'tamam', detail: 'KASA · seçildi' });
    // Gerçek cihaz, yazıcı hiç bildirilmemiş: kurulum tamamlanır, yazıcı adımı uyarı verir
    device = await startFakePavo();
    await h.ok('patron', 'PUT', '/admin/yazici', { name: null });
    setSyncState('kasa.yazicilar', { at: Date.now(), printers: [] });
    const run = (await h.ok<{ run: Run }>('patron', 'POST', '/okc/pavo/kur', { serial: device.serial, address: device.url })).run;
    expect(run.ok).toBe(true);
    expect(run.steps.filter((x) => x.key !== 'yazici').every((x) => x.status === 'tamam' || x.status === 'atlandi')).toBe(true);
    expect(run.steps.at(-1)).toMatchObject({ key: 'yazici', status: 'uyari', detail: NO_PRINTER_HINT });
    // Kasa programı tek fiş yazıcısını bildirdi: yeniden kurulumda adım tamam
    setSyncState('kasa.yazicilar', { at: Date.now(), printers: [p('Microsoft Print to PDF', { port: 'PORTPROMPT:' }), p('POS-80C')] });
    const again = (await h.ok<{ run: Run }>('patron', 'POST', '/okc/pavo/kur', { serial: device.serial, address: device.url })).run;
    expect(again.ok).toBe(true);
    expect(again.steps.at(-1)).toMatchObject({ status: 'tamam', detail: 'POS-80C · kendiliğinden seçildi' });
  });
});
