import { createServer, type Server } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { pavoBaglanti, PavoClient, PavoError, type PavoStore } from '../server/okc/pavo';
import { pavoOrderNo, pavoTiming } from '../server/okc/providers/pavo';
import { type FakePavo, startFakePavo } from './fake-pavo';
import { type Harness, startApp } from './harness';
import { bekle, magaza, openssl, type PavoDurumu, sertifikaUret, uyu } from './pavo-magaza';

/**
 * Pavo cihazının adresi değişince (modem yeni IP verdi; mağazada yaşandı, 27 Aralık 2026): aynı seri no'lu cihaz aynı
 * cihazdır. Eşleştirme (sıra no, sertifika izi) kalır, sonucu beklenen sepet varken de adres değişir ve sepet yeni adreste
 * sorulup gerçek sonucunu alır. Başka seri no, HTTP ve sertifikasız eşleşme eskisi gibi. Bekleyen hesaplar ekranda listelenir
 */

const TIMING = { ...pavoTiming };
const BAGLANTI = { ...pavoBaglanti };

describe.skipIf(!openssl)('cihazın adresi değişti', () => {
  let h: Harness;
  let device: FakePavo;
  let m: ReturnType<typeof magaza>;
  const cert = openssl ? sertifikaUret() : { key: '', cert: '' };
  const baskaCert = openssl ? sertifikaUret() : { key: '', cert: '' };

  beforeAll(async () => {
    Object.assign(pavoTiming, { sendWaitMs: 200, askEveryMs: 0, failConfirmMs: 300 });
    for (const k of ['PAVO_URL', 'PAVO_SERIAL', 'PAVO_FINGERPRINT']) delete process.env[k];
    device = await startFakePavo({ tls: cert, host: '127.0.0.2' });
    h = await startApp();
    m = magaza(h, () => device);
    await h.ok('patron', 'PUT', '/okc/settings', { provider: 'pavo' });
    await h.ok('patron', 'PUT', '/okc/pavo', { address: device.url, serial: device.serial });
    await h.ok('patron', 'POST', '/okc/pair');
    await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
  });
  beforeEach(() => {
    Object.assign(pavoBaglanti, BAGLANTI);
  });
  afterAll(async () => {
    Object.assign(pavoTiming, TIMING);
    Object.assign(pavoBaglanti, BAGLANTI);
    await device?.close();
    h?.cleanup();
  });

  /** Cihazın ekranında bekleyen satış */
  const bekleyen = async () => {
    const o = await m.adisyon();
    const r = await m.gonder(o.id);
    expect(r.status).toBe(200);
    const orderNo = pavoOrderNo(r.json.receipt.id);
    await bekle(() => device.sales.has(orderNo), Boolean);
    return { o, id: r.json.receipt.id, orderNo };
  };
  /** Modem cihaza yeni adres verdi; kasa eski adreste yanıt alamayınca satışın yanıtı belirsiz kalır */
  const tasindi = async (host: string) => {
    const url = await device.tasi(host);
    await bekle(async () => (await m.durum()).pavo.busy, (b) => b === null);
    return url;
  };

  it('cihazda ödenmiş sepet beklerken adres değişir: eşleştirme kalır, sepet yeni adreste sonucunu bir kez alır', async () => {
    const once = await m.durum();
    expect(once.pavo).toMatchObject({ paired: true, url: device.url });
    expect(once.pavo.certificate).toBeTruthy();
    const { o, id, orderNo } = await bekleyen();
    const url = await tasindi('127.0.0.3');
    device.pay(orderNo, [{ type: 2, amount: o.total / 100 }], { invoiceNo: 'LAF2026000000101' });
    await uyu(50);
    expect((await m.oku(o.id)).status).toBe('acik');
    const eslesme = device.requests.filter((r) => r.path === '/Pairing').length;
    const sonSira = Math.max(...m.sira('/CompleteSale'));

    const r = await m.kaydet(url);
    expect(r.status).toBe(200);
    expect(r.json.pavo).toMatchObject({ url, serial: device.serial, paired: true, certificate: once.pavo.certificate });
    // Sonuç kendiliğinden gelir (sorgu döngüsü), adisyon tek ödemeyle kapanır
    const kapali = await bekle(() => m.oku(o.id), (x) => x.status === 'kapali');
    expect(kapali.payments.filter((p) => !p.refundedAt).map((p) => p.amount)).toEqual([o.total]);
    expect((await m.sepet(o.id)).status).toBe('tamamlandi');
    expect(device.requests.filter((r) => r.path === '/Pairing').length).toBe(eslesme);
    expect(Math.min(...m.sira('/GetSaleResult'))).toBeGreaterThan(sonSira);
    // Yeniden gönderilmedi: cihaz bu satışı bir kez gördü
    expect(device.requests.filter((r) => (r.body.Sale as { OrderNo?: string } | undefined)?.OrderNo === orderNo && r.path === '/CompleteSale')).toHaveLength(1);
    expect((await m.durum()).lastError).toBeNull();

    const audit = await h.ok<{ action: string; message: string }[]>('patron', 'GET', '/admin/audit?limit=30');
    const satir = audit.find((a) => a.action === 'okc.pavo_device')!;
    expect(satir.message).toContain(url);
    expect(satir.message).toContain('eşleştirme korundu');
    expect(satir.message).not.toContain('eşleştirme gerekli');
    expect(id).toBeTruthy();
  });

  it('cihazda vazgeçilen sepet yeni adreste ödemesiz kapanır; adisyon açık kalır, yeniden gönderilebilir', async () => {
    const { o, orderNo } = await bekleyen();
    const url = await tasindi('127.0.0.2');
    device.abandon(orderNo);
    expect((await m.kaydet(url)).status).toBe(200);
    await bekle(() => m.sepet(o.id), (r) => r.status === 'iptal');
    const acik = await m.oku(o.id);
    expect(acik.status).toBe('acik');
    expect(acik.payments).toEqual([]);
    const yeni = await m.gonder(o.id);
    expect(yeni.status).toBe(200);
    device.pay(pavoOrderNo(yeni.json.receipt.id), [{ type: 1, amount: o.total / 100 }], { invoiceNo: 'LAF2026000000102' });
    await bekle(() => m.oku(o.id), (x) => x.status === 'kapali');
  });

  it('cihazın bilmediği sepet (satış cihazdan düştü) yeni adreste ödemesiz kapanır', async () => {
    const { o, orderNo } = await bekleyen();
    const url = await tasindi('127.0.0.3');
    device.abandon(orderNo);
    device.sales.delete(orderNo);
    expect((await m.kaydet(url)).status).toBe(200);
    await bekle(() => m.sepet(o.id), (r) => r.status === 'iptal');
    expect((await m.oku(o.id)).payments).toEqual([]);
  });

  it('sorgusu durmuş eski sepet (8 saati geçmiş) de adres değişince yeniden sorulur', async () => {
    const { o, id, orderNo } = await bekleyen();
    const url = await tasindi('127.0.0.2');
    device.pay(orderNo, [{ type: 1, amount: o.total / 100 }], { invoiceNo: 'LAF2026000000103' });
    const { db, schema } = await import('../server/db/client');
    const { eq } = await import('drizzle-orm');
    db.update(schema.fiscalReceipts).set({ createdAt: Date.now() - 9 * 3600_000 }).where(eq(schema.fiscalReceipts.id, id)).run();
    // Sorgu döngüsü eski sepete bakmaz, kendini durdurur
    await uyu(3200);
    expect((await m.sepet(o.id)).status).toBe('gonderildi');
    expect((await m.kaydet(url)).status).toBe(200);
    await bekle(() => m.oku(o.id), (x) => x.status === 'kapali');
  });

  it('yeni adreste başka sertifika: o makineye istek gövdesi gitmez, sepet bekler; doğru adres yazılınca sonuç gelir', async () => {
    const { o, orderNo } = await bekleyen();
    const url = await tasindi('127.0.0.3');
    device.pay(orderNo, [{ type: 2, amount: o.total / 100 }], { invoiceNo: 'LAF2026000000104' });
    const sahte = await startFakePavo({ tls: baskaCert, host: '127.0.0.4', serial: device.serial });
    try {
      const r = await m.kaydet(sahte.url);
      expect(r.status).toBe(200);
      const d = await bekle(m.durum, (x) => !!x.lastError?.message.includes('sertifika'));
      expect(d.pavo.paired).toBe(true);
      expect((await m.sepet(o.id)).status).toBe('gonderildi');
      expect((await m.oku(o.id)).status).toBe('acik');
      expect(sahte.requests).toEqual([]);
    } finally {
      await sahte.close();
    }
    expect((await m.kaydet(url)).status).toBe(200);
    const kapali = await bekle(() => m.oku(o.id), (x) => x.status === 'kapali');
    expect(kapali.payments).toHaveLength(1);
  });

  it('başka seri no, HTTP ve sertifikasız eşleşme: sepet beklerken reddedilir, ileti hesabı söyler', async () => {
    const { o, orderNo } = await bekleyen();
    await tasindi('127.0.0.2');
    const { db, schema } = await import('../server/db/client');
    const { eq } = await import('drizzle-orm');
    const ad = `#${o.no} · Tezgâh`;
    const baskaSeri = await m.kaydet(device.url, 'PAV860000009');
    expect(baskaSeri).toMatchObject({ status: 409, json: { code: 'okc_pending' } });
    expect(baskaSeri.json.error).toContain(ad);
    const http = await m.kaydet(device.url.replace('https:', 'http:'));
    expect(http).toMatchObject({ status: 409, json: { code: 'okc_pending' } });
    expect(http.json.error).toContain(ad);
    // Eşleştirmede sertifika görülmemişse cihazın aynı cihaz olduğu bilinemez
    const izi = (await m.durum()).pavo.certificate!;
    db.delete(schema.syncState).where(eq(schema.syncState.key, 'pavo.cert')).run();
    expect((await m.kaydet(device.url)).status).toBe(409);
    db.insert(schema.syncState).values({ key: 'pavo.cert', value: izi, updatedAt: Date.now() } as never).run();
    const once = await m.durum();
    expect(once.pavo.url).not.toBe(device.url);
    // İkinci bekleyen hesap: ilki adıyla, öbürü sayıyla
    db.insert(schema.fiscalReceipts)
      .values({ id: 'bekleyen-iki', orderId: o.id, provider: 'pavo', mode: 'anlik', status: 'gonderildi', amount: 100, items: [], basket: {}, createdAt: Date.now() + 1000, updatedAt: Date.now() } as never)
      .run();
    const iki = await m.kaydet(device.url, 'PAV860000009');
    expect(iki.json.error).toContain(ad);
    expect(iki.json.error).toContain('1 hesap daha');
    db.delete(schema.fiscalReceipts).where(eq(schema.fiscalReceipts.id, 'bekleyen-iki')).run();
    // Aynı cihaz, HTTPS: değişir ve sepet sonucunu alır
    device.abandon(orderNo);
    expect((await m.kaydet(device.url)).status).toBe(200);
    await bekle(() => m.sepet(o.id), (r) => r.status === 'iptal');
  });

  it('sepet yokken HTTP’ye geçiş ve başka seri no eşleştirmeyi eskisi gibi sıfırlar', async () => {
    const { getSyncState, setSyncState } = await import('../server/lib/settings');
    const once = { seq: getSyncState<number>('pavo.sequence'), cert: getSyncState<string>('pavo.cert') };
    expect(once.seq).toBeGreaterThan(1);
    const r = await m.kaydet(device.url.replace('https:', 'http:'));
    expect(r.json.pavo).toMatchObject({ paired: false, certificate: null });
    const audit = await h.ok<{ action: string; message: string }[]>('patron', 'GET', '/admin/audit?limit=5');
    expect(audit.find((a) => a.action === 'okc.pavo_device')!.message).toContain('eşleştirme gerekli');
    const seri = await m.kaydet(device.url, 'PAV860000009');
    expect(seri.json.pavo.paired).toBe(false);
    await m.kaydet(device.url);
    setSyncState('pavo.sequence', once.seq);
    setSyncState('pavo.cert', once.cert);
    expect((await m.durum()).pavo.paired).toBe(true);
  });

  describe('yanıtsız eski adres (bağlantı kabul eden ama konuşmayan makine)', () => {
    let kara: Server;
    let eskiUrl: string;
    beforeAll(async () => {
      eskiUrl = device.url;
      await device.tasi('127.0.0.5');
      const u = new URL(eskiUrl);
      kara = createServer(() => {});
      await new Promise<void>((r) => kara.listen(Number(u.port), u.hostname, () => r()));
    });
    afterAll(async () => {
      await m.kaydet(device.url);
      (kara as Server & { closeAllConnections?: () => void }).closeAllConnections?.();
      kara.close();
    });

    it('bağlantı süresinde kurulamayan satış kesin hatadır: sepet beklemez, cihaz meşgul kalmaz, adres değişir', async () => {
      pavoBaglanti.sureMs = 500;
      const o = await m.adisyon();
      const t0 = Date.now();
      const r = await m.gonder(o.id);
      expect(Date.now() - t0).toBeLessThan(4000);
      expect(r).toMatchObject({ status: 502, json: { code: 'pavo_send' } });
      expect((await m.sepet(o.id)).status).toBe('hata');
      const d = await m.durum();
      expect(d.pavo.busy).toBeNull();
      expect(d.pavo.paired).toBe(true);
    });

    it('sonucu gönderimin beklemesinden sonra gelen kesin hata da sepeti bekletmez', async () => {
      pavoBaglanti.sureMs = 700;
      const eski = { ...pavoTiming };
      // Gönderim yanıtı en çok bu kadar bekler; bağlantı hatası ondan sonra gelir
      Object.assign(pavoTiming, { gonderEnCokMs: 250 });
      try {
        const o = await m.adisyon();
        const r = await m.gonder(o.id);
        expect(r.status).toBe(200);
        const s = await bekle(() => m.sepet(o.id), (x) => x.status !== 'gonderildi' && x.status !== 'kilitli');
        expect(s).toMatchObject({ status: 'hata', error: expect.stringContaining('cihaza ulaşmadı') });
        expect((await m.oku(o.id)).status).toBe('acik');
      } finally {
        Object.assign(pavoTiming, eski);
      }
    });

    it('ulaşılamayan adrese "Eşleştir" eşleştirmeyi bozmaz: sıra no geri gelir', async () => {
      pavoBaglanti.sureMs = 300;
      const { getSyncState } = await import('../server/lib/settings');
      const once = getSyncState<number>('pavo.sequence')!;
      expect(once).toBeGreaterThan(1);
      expect((await h.call('patron', 'POST', '/okc/pair')).status).toBe(502);
      expect(getSyncState<number>('pavo.sequence')).toBe(once);
    });
  });

  describe('Yönetim › Yazarkasa POS › cihazda sonucu beklenen hesaplar', () => {
    interface Bekleyen {
      id: string;
      orderId: string;
      no: number;
      label: string;
      type: string;
      amount: number | null;
      createdAt: number;
      acik: boolean;
    }
    const liste = (kim = 'patron') => h.call<Bekleyen[]>(kim, 'GET', '/okc/bekleyenler');

    it('açık ve kapanmış adisyonun bekleyen sepeti listelenir; iptal pencerenin yaptığıyla aynı uçtan', async () => {
      expect((await liste()).json).toEqual([]);
      const a = await bekleyen();
      const satir = { id: a.id, orderId: a.o.id, no: a.o.no, label: 'Tezgâh', type: 'tezgah', amount: a.o.total, createdAt: expect.any(Number), acik: true };
      expect((await liste()).json).toEqual([satir]);
      const { db, schema } = await import('../server/db/client');
      const { eq } = await import('drizzle-orm');
      db.update(schema.orders).set({ status: 'iptal' }).where(eq(schema.orders.id, a.o.id)).run();
      expect((await liste()).json).toEqual([{ ...satir, acik: false }]);
      db.update(schema.orders).set({ status: 'acik' }).where(eq(schema.orders.id, a.o.id)).run();
      device.abandon(a.orderNo);
      await bekle(liste, (r) => r.json.length === 0);
    });

    it('eğitim cihazının sepeti girmez; ayar yetkisi olmayan göremez; kör kasada tutar yok', async () => {
      const { db, schema } = await import('../server/db/client');
      const { eq } = await import('drizzle-orm');
      const o = await m.adisyon();
      const ekle = (id: string, provider: string) =>
        db.insert(schema.fiscalReceipts).values({ id, orderId: o.id, provider, mode: 'anlik', status: 'gonderildi', amount: o.total, items: [], basket: {}, createdAt: Date.now(), updatedAt: Date.now() } as never).run();
      ekle('egitim-1', 'simulator');
      ekle('token-1', 'tokenx');
      try {
        expect((await liste()).json.map((x) => x.id)).toEqual(['token-1']);
        expect((await liste('garson')).status).toBe(403);
        expect((await liste('kasa')).status).toBe(403);
        // Ayar yetkisi olan ama kasa rakamlarını görmeyen rol: satır var, tutar yok
        const { updateSettings } = await import('../server/lib/settings');
        const { ROLE_DEFAULTS } = await import('@shared/permissions');
        updateSettings({ rolePermissions: { garson: [...ROLE_DEFAULTS.garson, 'ayar.yonet'] } });
        const kor = await liste('garson');
        expect(kor.status).toBe(200);
        expect(kor.json).toEqual([expect.objectContaining({ id: 'token-1', no: o.no, amount: null })]);
        // Sepet iptali ödeme yetkisi ister: ayar yetkisi yetmez
        expect((await h.call('garson', 'POST', '/okc/receipts/token-1/cancel', {})).status).toBe(403);
      } finally {
        (await import('../server/lib/settings')).updateSettings({ rolePermissions: {} });
        for (const id of ['egitim-1', 'token-1']) db.delete(schema.fiscalReceipts).where(eq(schema.fiscalReceipts.id, id)).run();
      }
    });
  });
});

describe('cihaza hiç ulaşmamış istek', () => {
  const depo = (): PavoStore & { seq: number; cert: string | null } => {
    const s = { seq: 41, cert: null as string | null };
    return Object.assign(s, { getSequence: () => s.seq, setSequence: (n: number) => void (s.seq = n), getCert: () => s.cert, setCert: (c: string | null) => void (s.cert = c) });
  };
  const hata = async (p: Promise<unknown>) => (await p.catch((e: unknown) => e)) as PavoError;

  it('reddedilen bağlantı ve kurulamayan TLS ulaşmamıştır; gövdesi gidip yanıtı gelmeyen istek belirsizdir', async () => {
    const kapali = await hata(new PavoClient({ url: 'https://127.0.0.1:1', serial: 'PAV860000001', fingerprint: 'X' }, depo()).ping());
    expect(kapali).toMatchObject({ ulasmadi: true, uncertain: false, code: 'ECONNREFUSED' });
    const kara = createServer(() => {});
    await new Promise<void>((r) => kara.listen(0, '127.0.0.1', () => r()));
    pavoBaglanti.sureMs = 200;
    try {
      const url = `https://127.0.0.1:${(kara.address() as { port: number }).port}`;
      const t0 = Date.now();
      const asili = await hata(new PavoClient({ url, serial: 'PAV860000001', fingerprint: 'X' }, depo()).saleResult('LP1'));
      expect(asili).toMatchObject({ ulasmadi: true, uncertain: false });
      expect(Date.now() - t0).toBeLessThan(3000);
    } finally {
      pavoBaglanti.sureMs = BAGLANTI.sureMs;
      kara.close();
    }
    const sessiz = await startFakePavo();
    sessiz.silent = true;
    const yanitsiz = await hata(new PavoClient({ url: sessiz.url, serial: sessiz.serial, fingerprint: 'X' }, depo()).ping(300));
    expect(yanitsiz).toMatchObject({ ulasmadi: false, uncertain: true });
    await sessiz.close();
  });

  it('olmayan eşleştirme, o arada kaydedilen başka cihazın eşleştirmesini ezmez; aynı cihazınkini geri verir', async () => {
    const eslestir = async (arada: (s: ReturnType<typeof depo>) => void) => {
      const s = depo();
      s.cert = 'A';
      const cihaz = await startFakePavo();
      cihaz.silent = true;
      const is = hata(new PavoClient({ url: cihaz.url, serial: cihaz.serial, fingerprint: 'X' }, s).pair());
      await bekle(() => cihaz.requests.length, (n) => n === 1);
      arada(s);
      await cihaz.close();
      expect(await is).toMatchObject({ uncertain: true });
      return { seq: s.seq, cert: s.cert };
    };
    expect(await eslestir(() => undefined)).toEqual({ seq: 41, cert: 'A' });
    // Başka cihaz kaydedildi ve eşleştirildi
    expect(await eslestir((s) => Object.assign(s, { seq: 1, cert: 'B' }))).toEqual({ seq: 1, cert: 'B' });
    // Aynı cihazın yalnız adresi değişti, yeni istemci istek gönderdi: sıra no cihazın bildiğinin altında kalmaz
    expect(await eslestir((s) => Object.assign(s, { seq: 3 }))).toEqual({ seq: 41, cert: 'A' });
  });
});

export type { PavoDurumu };
