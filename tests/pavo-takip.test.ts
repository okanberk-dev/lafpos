import { connect, createServer, type Server, type Socket } from 'node:net';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LiveEvent } from '@shared/events';
import { pavoBaglanti } from '../server/okc/pavo';
import { scanHosts } from '../server/okc/pavo-bul';
import { pavoArama } from '../server/okc/pavo-takip';
import { pavoOrderNo, pavoTiming, resetPavo, sorguDongusu } from '../server/okc/providers/pavo';
import { type FakePavo, startFakePavo } from './fake-pavo';
import { type Harness, startApp } from './harness';
import { bekle, magaza, openssl, type Sepet, sertifikaUret, uyu } from './pavo-magaza';

/**
 * Adresi değişen Pavo'yu kasa kendisi bulur (server/okc/pavo-takip.ts): cihaza ulaşamayan satış, sonuç sorgusu, bağlantı
 * denemesi ve banka gün sonu aramayı başlatır; cihaz yeni adresinde seri no'su ve sertifikasıyla tanınır. Emin olunamayan
 * hiçbir halde adres kendiliğinden değişmez, satış hiçbir halde kendiliğinden yeniden gitmez
 */

const TIMING = { ...pavoTiming };
const BAGLANTI = { ...pavoBaglanti };
const ARAMA = { ...pavoArama };
/** Aranan adresler; cihaz 127.0.0.9'a taşınırsa bulunamaz */
const ADRESLER = ['127.0.0.2', '127.0.0.3', '127.0.0.4', '127.0.0.5'];
const UZAK = '127.0.0.9';

it('sonuçsuz aramadan sonra 2, 10, sonra 30 dakika beklenir', () => {
  expect(ARAMA.beklemeMs.map((ms) => ms / 60_000)).toEqual([2, 10, 30]);
});

it('çok ağ kartlı kasada cihazın bilinen ağı ilk taranır; en çok üç ağ kuralında dışarıda kalmaz', () => {
  const kartlar = ['10.0.75.1', '172.20.0.1', '192.168.56.1', '192.168.1.20'];
  expect(scanHosts(kartlar).subnets).toEqual(['10.0.75.0/24', '172.20.0.0/24', '192.168.56.0/24']);
  const s = scanHosts(kartlar, '192.168.1.50');
  expect(s.subnets).toEqual(['192.168.1.0/24', '10.0.75.0/24', '172.20.0.0/24']);
  expect(s.hosts.slice(0, 2)).toEqual(['192.168.1.1', '192.168.1.2']);
  expect(s.hosts).not.toContain('192.168.1.20');
  // Kasanın hiçbir ağında olmayan adres (cihaz başka ağdaydı) taramayı değiştirmez
  expect(scanHosts(kartlar.slice(0, 2), '192.168.9.9').subnets).toEqual(['10.0.75.0/24', '172.20.0.0/24']);
});

describe.skipIf(!openssl)('kasa cihazı ağda kendisi bulur', () => {
  let h: Harness;
  let device: FakePavo;
  let m: ReturnType<typeof magaza>;
  let port: number;
  let takip: typeof import('../server/okc/pavo-takip');
  let servis: typeof import('../server/okc/service');
  let ayar: typeof import('../server/lib/settings');
  const olaylar: LiveEvent[] = [];
  let birak: () => void;
  const cert = openssl ? sertifikaUret() : { key: '', cert: '' };
  const baskaCert = openssl ? sertifikaUret() : { key: '', cert: '' };

  beforeAll(async () => {
    for (const k of ['PAVO_URL', 'PAVO_SERIAL', 'PAVO_FINGERPRINT']) delete process.env[k];
    device = await startFakePavo({ tls: cert, host: '127.0.0.2' });
    port = Number(new URL(device.url).port);
    h = await startApp();
    m = magaza(h, () => device);
    takip = await import('../server/okc/pavo-takip');
    servis = await import('../server/okc/service');
    ayar = await import('../server/lib/settings');
    const { bus } = await import('../server/lib/events');
    const dinle = (e: LiveEvent) => void olaylar.push(e);
    bus.on('event', dinle);
    birak = () => void bus.off('event', dinle);
    await h.ok('patron', 'PUT', '/okc/settings', { provider: 'pavo' });
    await h.ok('patron', 'PUT', '/okc/pavo', { address: device.url, serial: device.serial });
    await h.ok('patron', 'POST', '/okc/pair');
    await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
  });
  beforeEach(() => {
    Object.assign(pavoTiming, TIMING, { sendWaitMs: 200, askEveryMs: 0, failConfirmMs: 300 });
    Object.assign(pavoBaglanti, { sureMs: 700 });
    Object.assign(pavoArama, ARAMA, { hosts: ADRESLER, ports: [port], connectMs: 300, retryMs: 0, pingMs: 1500, eskiMs: 200 });
    olaylar.length = 0;
  });
  /** Her deneme cihaz ilk adresinde ve kasa onu biliyorken, arama durmuş ve kimse beklemiyorken biter */
  afterEach(async () => {
    for (const s of device.sales.values()) if (s.state === 'open') device.abandon(s.orderNo);
    await bekle(async () => (await m.durum()).pavo, (p) => !p.busy && !p.arama.suruyor);
    await device.tasi('127.0.0.2');
    expect((await m.kaydet(device.url)).status).toBe(200);
    await bekle(() => h.ok<unknown[]>('patron', 'GET', '/okc/bekleyenler'), (l) => l.length === 0);
    takip.aramayiSifirla();
  });
  afterAll(async () => {
    birak?.();
    Object.assign(pavoTiming, TIMING);
    Object.assign(pavoBaglanti, BAGLANTI);
    Object.assign(pavoArama, ARAMA);
    await device?.close();
    h?.cleanup();
  });

  const bekleyen = async () => {
    const o = await m.adisyon();
    const r = await m.gonder(o.id);
    expect(r.status).toBe(200);
    const orderNo = pavoOrderNo(r.json.receipt.id);
    await bekle(() => device.sales.has(orderNo), Boolean);
    return { o, id: r.json.receipt.id, orderNo };
  };
  const ode = (orderNo: string, kurus: number) => device.pay(orderNo, [{ type: 1, amount: kurus / 100 }], { invoiceNo: `LAF${orderNo}`.slice(0, 16) });
  const say = (path: string) => device.requests.filter((r) => r.path === path).length;
  const deneme = () => h.call<{ code: string; error: string; paired: boolean }>('patron', 'POST', '/okc/test');
  const arama = async () => (await m.durum()).pavo.arama;
  /**
   * TCP'yi kabul eden ama konuşmayan makine: arama onu `pingMs` bekler. `uyan`: bundan sonraki bağlantılar cihaza geçer (Wi-Fi'da
   * uyuyup uyanan cihaz)
   */
  const sessiz = async (host: string) => {
    const soketler = new Set<Socket>();
    let hedef: URL | null = null;
    const s: Server = createServer((soket) => {
      soketler.add(soket);
      soket.on('error', () => undefined);
      if (!hedef) return;
      const cihaz = connect(Number(hedef.port), hedef.hostname);
      soketler.add(cihaz);
      cihaz.on('error', () => undefined);
      soket.pipe(cihaz).pipe(soket);
    });
    await new Promise<void>((r, x) => s.once('error', x).listen(port, host, () => r()));
    return {
      uyan: () => void (hedef = new URL(device.url)),
      baglanti: () => soketler.size,
      kapat: () =>
        new Promise<void>((r) => {
          s.close(() => r());
          for (const soket of soketler) soket.destroy();
        }),
    };
  };

  it('satış eski adreste kalınca cihaz bulunur: kasiyer "yeniden gönderin" görür, satış kendiliğinden gitmez, ikinci dokunuş geçer', async () => {
    const once = await m.durum();
    const eski = device.url;
    const url = await device.tasi('127.0.0.3');
    const satis = m.satisSayisi();
    const sonSira = ayar.getSyncState<number>('pavo.sequence')!;
    const o = await m.adisyon();
    const r = await m.gonder(o.id);
    expect(r).toMatchObject({ status: 502, json: { code: 'pavo_send', error: 'Yazarkasaya gönderilemedi: Cihazın adresi değişmiş; kasa buldu, yeniden gönderin' } });
    const d = await m.durum();
    expect(d.pavo).toMatchObject({ url, paired: true, certificate: once.pavo.certificate, busy: null });
    expect(d.pavo.arama).toMatchObject({ suruyor: false, sonuc: 'bulundu', eski, yeni: url, sonrakiAt: null });
    expect(d.lastError).toBeNull();
    expect((await m.sepet(o.id)).status).toBe('hata');
    expect((await m.oku(o.id)).status).toBe('acik');
    // Satış ne aramayla ne sonra kendiliğinden gider
    await uyu(3000);
    expect(m.satisSayisi()).toBe(satis);
    const olay = olaylar.find((e) => e.kind === 'okc.adres');
    expect(olay).toMatchObject({ topic: 'okc', message: 'Pavo cihazının adresi değişmişti; kasa cihazı yeni adresinde buldu' });
    const satir = (await h.ok<{ action: string; message: string; userName: string | null }[]>('patron', 'GET', '/admin/audit?limit=20')).find((a) => a.action === 'okc.pavo_device')!;
    expect(satir.message).toContain(`${eski} → ${url}`);
    expect(satir.message).toContain('eşleştirme korundu');
    expect(satir.userName ?? null).toBeNull();

    const iki = await m.gonder(o.id);
    expect(iki.status).toBe(200);
    expect(m.satisSayisi()).toBe(satis + 1);
    expect(m.sira('/CompleteSale').at(-1)).toBeGreaterThan(sonSira);
    ode(pavoOrderNo(iki.json.receipt.id), o.total);
    const kapali = await bekle(() => m.oku(o.id), (x) => x.status === 'kapali');
    expect(kapali.payments.map((p) => p.amount)).toEqual([o.total]);
  });

  it('cihazda ödenmiş sepet beklerken adres değişir: kimse dokunmadan sonucu gelir, tek ödeme işlenir', async () => {
    const { o, orderNo } = await bekleyen();
    const satis = m.satisSayisi();
    const url = await device.tasi('127.0.0.4');
    ode(orderNo, o.total);
    const kapali = await bekle(() => m.oku(o.id), (x) => x.status === 'kapali', 15_000);
    expect(kapali.payments.map((p) => p.amount)).toEqual([o.total]);
    expect(m.satisSayisi()).toBe(satis);
    const d = await m.durum();
    expect(d.pavo).toMatchObject({ url, paired: true, arama: { sonuc: 'bulundu' } });
    // Eski adresten geç düşen istek "Son hata"yı geri getirmez
    await uyu(1500);
    expect((await m.durum()).lastError).toBeNull();
  });

  it('modem eski adresi geri verir: her seferinde bulunur, eşleştirme hiç yenilenmez', async () => {
    const eslesme = say('/Pairing');
    for (const host of ['127.0.0.3', '127.0.0.2', '127.0.0.5', '127.0.0.2']) {
      const url = await device.tasi(host);
      const r = await deneme();
      expect(r).toMatchObject({ status: 200, json: { paired: true } });
      expect((await m.durum()).pavo).toMatchObject({ url, paired: true });
    }
    expect(say('/Pairing')).toBe(eslesme);
  });

  it('cihaza ulaşılamadan istenen sepet iptali yeni adreste sorulur: yetkili onayı istemeden kapanır', async () => {
    const { o, id, orderNo } = await bekleyen();
    const susan = await sessiz('127.0.0.4');
    sorguDongusu.duraklat = true;
    try {
      await device.tasi('127.0.0.5');
      device.abandon(orderNo);
      device.sales.delete(orderNo);
      // Cihazdan kopan isteğin "yanıt alınamadı"sı işlenir; sonuç eski adreste sorulur ve arama başlar
      await bekle(async () => (await m.durum()).pavo.busy, (x) => !x);
      expect((await h.call('kasa', 'POST', `/okc/receipts/${id}/refresh`)).status).toBe(502);
      expect((await arama()).suruyor).toBe(true);
      const r = await h.call('kasa', 'POST', `/okc/receipts/${id}/cancel`, {});
      expect(r).toMatchObject({ status: 200, json: { status: 'silindi' } });
      expect((await arama()).sonuc).toBe('bulundu');
      expect((await m.oku(o.id)).payments).toEqual([]);
    } finally {
      sorguDongusu.duraklat = false;
      await susan.kapat();
    }
  });

  it('banka gün sonu eski adreste kalınca cihaz bulunur ama gün sonu kendiliğinden yinelenmez', async () => {
    // Kurulum (eğitim) kipinde banka gün sonu alınmaz
    ayar.updateSettings({ demoMode: false });
    const url = await device.tasi('127.0.0.3');
    const r = await h.call<{ code: string; error: string }>('patron', 'POST', '/okc/eod', {});
    expect(r.status).toBe(502);
    expect(r.json.error).toContain('kasa cihazı ağda arıyor');
    await bekle(arama, (a) => a.sonuc === 'bulundu');
    expect((await m.durum()).pavo.url).toBe(url);
    await uyu(500);
    expect(say('/PerformEOD')).toBe(0);
    expect((await h.call('patron', 'POST', '/okc/eod', {})).status).toBe(200);
    expect(say('/PerformEOD')).toBe(1);
  });

  describe('emin olunamayan hallerde adres kendiliğinden değişmez', () => {
    const degismedi = async (eski: string) => {
      const d = await m.durum();
      expect(d.pavo).toMatchObject({ url: eski, paired: true });
      return d.pavo.arama;
    };

    it('başka sertifikalı makine: istek gövdesi gitmez, yönetici görür', async () => {
      const eski = device.url;
      await device.tasi(UZAK);
      const sahte = await startFakePavo({ tls: baskaCert, host: '127.0.0.4', port, serial: device.serial });
      try {
        const o = await m.adisyon();
        const r = await m.gonder(o.id);
        expect(r.status).toBe(502);
        expect(r.json.error).toContain('Yönetim › Yazarkasa POS');
        const a = await degismedi(eski);
        expect(a).toMatchObject({ sonuc: 'secim', adaylar: [{ url: sahte.url, ok: false, sertifika: 'baska' }] });
        expect(sahte.requests).toEqual([]);
        expect((await m.durum()).lastError?.message).not.toContain('kasa buldu');
        // Yönetici onu seçti (cihaz sıfırlanmış olabilir): kayıt ve ekran yeniden eşleştirmeyi söyler, eşleşince biter
        const sec = await m.kaydet(sahte.url);
        expect(sec).toMatchObject({ status: 200, json: { pavo: { url: sahte.url, arama: { sonuc: 'sertifika', eski: sahte.url } } } });
        const satir = (await h.ok<{ action: string; message: string }[]>('patron', 'GET', '/admin/audit?limit=10')).find((x) => x.action === 'okc.pavo_device')!;
        expect(satir.message).toContain('yeniden eşleştirme gerekli');
        expect(satir.message).not.toContain('eşleştirme korundu');
        // Aynı adresi yeniden kaydetmek uyarıyı silmez
        expect((await m.kaydet(sahte.url)).json.pavo.arama.sonuc).toBe('sertifika');
        const once = { sira: ayar.getSyncState('pavo.sequence'), izi: ayar.getSyncState('pavo.cert') };
        // Cihazda onay verilmedi: eşleştirme hâlâ geçmez, uyarı durur
        sahte.eslesmeRed = true;
        expect((await h.call('patron', 'POST', '/okc/pair')).status).toBe(502);
        expect((await m.durum()).pavo.arama.sonuc).toBe('sertifika');
        expect(ayar.getSyncState('pavo.cert')).toBe(once.izi);
        sahte.eslesmeRed = false;
        expect((await h.call('patron', 'POST', '/okc/pair')).status).toBe(200);
        expect((await m.durum()).pavo).toMatchObject({ paired: true, arama: { sonuc: null } });
        ayar.setSyncState('pavo.sequence', once.sira);
        ayar.setSyncState('pavo.cert', once.izi);
      } finally {
        await sahte.close();
      }
    });

    it('aynı cihaz iki adreste (kablo ve Wi-Fi): ikisi gösterilir, seçilen adrese eşleştirme korunarak geçilir', async () => {
      const { o, orderNo } = await bekleyen();
      const eski = device.url;
      const bir = await device.tasi('127.0.0.4');
      const iki = await device.adresEkle('127.0.0.5');
      ode(orderNo, o.total);
      await bekle(arama, (a) => a.sonuc === 'secim');
      const a = await degismedi(eski);
      expect(a.adaylar.map((x) => [x.url, x.ok, x.sertifika]).sort()).toEqual([[bir, true, 'ayni'], [iki, true, 'ayni']].sort());
      expect((await m.sepet(o.id)).status).toBe('gonderildi');
      const r = await m.kaydet(bir);
      expect(r).toMatchObject({ status: 200, json: { pavo: { url: bir, paired: true, arama: { sonuc: null, adaylar: [] } } } });
      const kapali = await bekle(() => m.oku(o.id), (x) => x.status === 'kapali');
      expect(kapali.payments).toHaveLength(1);
    });

    it('eşleştirmede sertifika saklanmamış: bulunan adres gösterilir, geçilmez', async () => {
      const izi = ayar.getSyncState<string>('pavo.cert')!;
      const eski = (await m.durum()).pavo.url!;
      const url = await device.tasi('127.0.0.5');
      const { db, schema } = await import('../server/db/client');
      const { eq } = await import('drizzle-orm');
      db.delete(schema.syncState).where(eq(schema.syncState.key, 'pavo.cert')).run();
      try {
        const r = await deneme();
        expect(r.status).toBe(502);
        expect(r.json.error).toContain('doğru olanı seçin');
        const a = await degismedi(eski);
        expect(a).toMatchObject({ sonuc: 'secim', adaylar: [{ url, ok: true }] });
      } finally {
        ayar.setSyncState('pavo.cert', izi);
      }
    });

    it('başka seri no’lu Pavo: gösterilir, geçilmez', async () => {
      const eski = device.url;
      await device.tasi(UZAK);
      const baska = await startFakePavo({ tls: cert, host: '127.0.0.3', port, serial: 'PAV860000777' });
      try {
        await deneme();
        const a = await degismedi(eski);
        expect(a).toMatchObject({ sonuc: 'secim', adaylar: [{ url: baska.url, ok: false, message: 'Seri numarası eşleşmiyor' }] });
        expect(baska.requests.every((r) => r.path === '/Ping')).toBe(true);
      } finally {
        await baska.close();
      }
    });

    it('eski adresi başka bir Pavo aldı: kendi cihazımız yeni adresinde bulunur; yoksa yeniden eşleştirme istenir', async () => {
      const eski = (await m.durum()).pavo.url!;
      await device.tasi(UZAK);
      const baska = await startFakePavo({ tls: baskaCert, host: new URL(eski).hostname, port, serial: 'PAV860000777' });
      try {
        const o = await m.adisyon();
        const r = await m.gonder(o.id);
        expect(r.status).toBe(502);
        expect(r.json.error).toContain('sertifikası eşleştirmedekinden farklı');
        expect(await degismedi(eski)).toMatchObject({ sonuc: 'sertifika', adaylar: [] });
        const url = await device.tasi('127.0.0.4');
        expect((await deneme()).status).toBe(200);
        expect((await m.durum()).pavo).toMatchObject({ url, arama: { sonuc: 'bulundu' } });
        expect(baska.requests).toEqual([]);
        // O makineye basılan "Eşleştir" cihazın kimliğini bozmaz
        await m.kaydet(baska.url);
        const izi = ayar.getSyncState<string>('pavo.cert');
        const sira = ayar.getSyncState<number>('pavo.sequence');
        expect((await h.call('patron', 'POST', '/okc/pair')).status).toBe(502);
        expect(ayar.getSyncState('pavo.cert')).toBe(izi);
        expect(ayar.getSyncState('pavo.sequence')).toBe(sira);
      } finally {
        await baska.close();
      }
    });
  });

  /**
   * Kasa satışın yanıtını kaybetti (bağlantı koptu, kasa yeniden başladı) ama satış cihazın ekranında sürüyor ya da kart
   * çekildi. "Başarısız" okuma o zaman satış hakkında değildir: sepet iptal sayılsa hesap yeniden gider, kart ikinci kez çekilir
   */
  describe('sonucu bilinmeyen satış yeni adreste iptal sayılmaz', () => {
    beforeEach(() => {
      sorguDongusu.duraklat = true;
    });
    afterEach(() => {
      sorguDongusu.duraklat = false;
      device.pingMesgulken = false;
    });
    const yenile = (id: string) => h.call<{ status: string; error: string }>('kasa', 'POST', `/okc/receipts/${id}/refresh`);
    /** Doğrulama süresini (300 ms) birkaç kez aşan okumalar: sepet hâlâ bekler */
    const bekliyor = async (o: { id: string }, id: string) => {
      let son = '';
      for (let i = 0; i < 4; i++) {
        son = (await yenile(id)).json.error ?? son;
        await uyu(350);
      }
      expect(['gonderildi', 'kilitli']).toContain((await m.sepet(o.id)).status);
      // Yeniden gönderim kapalı: cihazda ikinci satış açılmaz
      expect((await m.gonder(o.id)).json.code).toBe('okc_pending');
      return son;
    };
    const tekOdeme = async (o: { id: string; total: number }, id: string) => {
      const satis = m.satisSayisi();
      await yenile(id);
      const kapali = await m.oku(o.id);
      expect(kapali).toMatchObject({ status: 'kapali' });
      expect(kapali.payments.map((p) => p.amount)).toEqual([o.total]);
      expect(m.satisSayisi()).toBe(satis);
    };

    it.each([
      ['bağlantı koptu', () => undefined],
      ['kasa yeniden başladı', () => resetPavo()],
    ])('%s, yönetici yeni adresi seçti, satış hâlâ ekranda: sepet bekler, iptal yetkili ister; müşteri ödeyince tek ödeme', async (_, sonra) => {
      const { o, id, orderNo } = await bekleyen();
      sonra();
      const url = await device.tasi('127.0.0.4');
      await bekle(async () => (await m.durum()).pavo.busy, (x) => !x);
      expect((await deneme()).status).toBe(502);
      expect(await arama()).toMatchObject({ sonuc: 'secim', adaylar: [{ url, ok: false, sertifika: 'ayni' }] });
      expect((await m.kaydet(url)).status).toBe(200);
      expect(await bekliyor(o, id)).toContain('Cihaz meşgul');
      const iptal = await h.call<{ code: string; error: string }>('kasa', 'POST', `/okc/receipts/${id}/cancel`, {});
      expect(iptal).toMatchObject({ status: 502, json: { code: 'okc_delete' } });
      expect(iptal.json.error).toContain('ekranında açık olabilir');
      expect(device.sales.get(orderNo)!.state).toBe('open');
      ode(orderNo, o.total);
      await tekOdeme(o, id);
    });

    it('cihaz satış sürerken de yoklamayı yanıtlıyor: kasa yeni adrese kendisi geçer, sepet yine bekler', async () => {
      device.pingMesgulken = true;
      const { o, id, orderNo } = await bekleyen();
      const url = await device.tasi('127.0.0.4');
      await bekle(async () => (await m.durum()).pavo.busy, (x) => !x);
      expect((await yenile(id)).status).toBe(502);
      await bekle(arama, (a) => a.sonuc === 'bulundu');
      expect((await m.durum()).pavo.url).toBe(url);
      await bekliyor(o, id);
      ode(orderNo, o.total);
      await tekOdeme(o, id);
    });

    it('aynı sertifikalı başka bir Pavo seçildi: kartı çekilmiş sepet orada "yok" diye iptal sayılmaz', async () => {
      const { o, id, orderNo } = await bekleyen();
      await device.tasi(UZAK);
      ode(orderNo, o.total);
      const baska = await startFakePavo({ tls: cert, host: '127.0.0.3', port, serial: 'PAV860000777' });
      try {
        await bekle(async () => (await m.durum()).pavo.busy, (x) => !x);
        expect((await m.kaydet(baska.url)).status).toBe(200);
        expect(await bekliyor(o, id)).toContain('Seri numarası eşleşmiyor');
        expect((await h.call<{ code: string }>('kasa', 'POST', `/okc/receipts/${id}/cancel`, {})).json.code).toBe('okc_delete');
      } finally {
        await baska.close();
      }
      expect((await m.kaydet(device.url)).status).toBe(200);
      await tekOdeme(o, id);
    });
  });

  /**
   * Marina'nın kod 224'ü (29 Aralık 2026) adres aramasından gelebilir mi. En kötü hâl: iki Pavo'nun sertifikası aynı ve
   * `/Ping` seri no'ya bakmıyor (Pavo'nun belgesi `/Ping`'i denetimden muaf tutar): kasa öbür cihaza geçer. O cihaz da her
   * satışı, oranı ne olursa olsun, seri no'dan reddeder; faaliyet kodu denetimine gelmez. Sahada %20'li satış geçiyordu
   */
  it('aynı sertifikalı başka Pavo’ya geçilse de satış orada KDV’den değil seri no’dan reddedilir, %20’li de', async () => {
    await device.tasi(UZAK);
    const baska = await startFakePavo({ tls: cert, host: '127.0.0.3', port, serial: 'PAV860000777' });
    const { db, schema } = await import('../server/db/client');
    const oranlar = db.select({ id: schema.products.id, kdvRate: schema.products.kdvRate }).from(schema.products).all();
    try {
      baska.pingSerisiz = true;
      baska.kdvRed = { oran: 10 };
      await deneme();
      expect((await m.durum()).pavo).toMatchObject({ url: baska.url, arama: { sonuc: 'bulundu' } });
      for (const kdvRate of [10, 20]) {
        db.update(schema.products).set({ kdvRate }).run();
        const r = await m.gonder((await m.adisyon()).id);
        expect(r.json.error).toBe('Yazarkasaya gönderilemedi: Seri numarası eşleşmiyor (kod 2001)');
      }
      expect(baska.sales.size).toBe(0);
    } finally {
      const { eq } = await import('drizzle-orm');
      for (const o of oranlar) db.update(schema.products).set({ kdvRate: o.kdvRate }).where(eq(schema.products.id, o.id)).run();
      await baska.close();
    }
  });

  it('bilinen adresi aynı sertifikalı başka bir Pavo aldı: Bağlantıyı dene cihazı yeni adresinde bulur', async () => {
    const eski = device.url;
    const url = await device.tasi('127.0.0.4');
    const baska = await startFakePavo({ tls: cert, host: new URL(eski).hostname, port, serial: 'PAV860000777' });
    try {
      expect(await deneme()).toMatchObject({ status: 200, json: { ping: { ok: true }, paired: true } });
      expect((await m.durum()).pavo).toMatchObject({ url, paired: true, arama: { sonuc: 'bulundu' } });
      // Cihaz ağda yoksa o adresin yanıtı olduğu gibi görünür
      await m.kaydet(eski);
      await device.tasi(UZAK);
      expect(await deneme()).toMatchObject({ status: 200, json: { ping: { ok: false, message: expect.stringContaining('Seri numarası') } } });
      expect((await m.durum()).pavo.url).toBe(eski);
    } finally {
      await baska.close();
    }
  });

  it.each([
    ['sertifikası değişmiş', () => baskaCert],
    ['eşleştirmesi silinmiş', () => cert],
  ])('"Pavo’yu kur" %s cihazı yeni adresinde yeniden eşleştirir', async (_, tls) => {
    const once = { sira: ayar.getSyncState('pavo.sequence'), izi: ayar.getSyncState('pavo.cert') };
    await device.tasi(UZAK);
    // Aynı seri no'lu cihaz sıfırlandı: eşleştirmesi yok
    const sifir = await startFakePavo({ tls: tls(), host: '127.0.0.3', port, serial: device.serial });
    const kur = async () => {
      const r = await h.ok<{ run: { steps: { key: string; status: string }[] } }>('patron', 'POST', '/okc/pavo/kur', { serial: sifir.serial, address: sifir.url });
      return Object.fromEntries(r.run.steps.map((x) => [x.key, x.status]));
    };
    try {
      expect(await kur()).toMatchObject({ eslestir: 'tamam', dene: 'tamam' });
      expect(sifir.requests.filter((r) => r.path === '/Pairing')).toHaveLength(1);
      // Eşleştirme geçerliyken yeniden onay istenmez
      expect(await kur()).toMatchObject({ eslestir: 'atlandi', dene: 'tamam' });
      expect(sifir.requests.filter((r) => r.path === '/Pairing')).toHaveLength(1);
    } finally {
      await sifir.close();
      ayar.setSyncState('pavo.sequence', once.sira);
      ayar.setSyncState('pavo.cert', once.izi);
    }
  });

  it('arama sürerken sepet "cihazda bekliyor" görünmez; o sırada iptal sayılırsa "gönderildi" kaydı düşmez', async () => {
    await device.tasi(UZAK);
    const susan = await sessiz('127.0.0.4');
    try {
      const o = await m.adisyon();
      const satis = m.satisSayisi();
      const gonderim = m.gonder(o.id);
      await bekle(arama, (a) => a.suruyor);
      const [sepet] = await h.ok<(Sepet & { gonderim: string | null })[]>('kasa', 'GET', `/okc/orders/${o.id}/receipts`);
      expect(sepet).toMatchObject({ status: 'gonderildi', gonderim: 'araniyor' });
      // Cihaza hiç gitmemiş hesap "cihazda sonucu beklenen" değildir
      expect(await h.ok('patron', 'GET', '/okc/bekleyenler')).toEqual([]);
      const { db, schema } = await import('../server/db/client');
      const { eq } = await import('drizzle-orm');
      db.update(schema.fiscalReceipts).set({ status: 'silindi' }).where(eq(schema.fiscalReceipts.id, sepet!.id)).run();
      olaylar.length = 0;
      const r = await gonderim;
      expect(r).toMatchObject({ status: 200, json: { receipt: { status: 'silindi', gonderim: null } } });
      expect(m.satisSayisi()).toBe(satis);
      expect(olaylar.some((e) => e.kind === 'okc.sent')).toBe(false);
      const kayit = await h.ok<{ action: string; orderId: string }[]>('patron', 'GET', '/admin/audit?limit=20');
      expect(kayit.filter((a) => a.action === 'okc.send' && a.orderId === o.id)).toEqual([]);
    } finally {
      await susan.kapat();
    }
  });

  it('cihazın ekranındaki satışta gönderim bitmiştir: sepet cihazda bekler', async () => {
    const { o, orderNo } = await bekleyen();
    const [sepet] = await h.ok<{ gonderim: string | null }[]>('kasa', 'GET', `/okc/orders/${o.id}/receipts`);
    expect(sepet!.gonderim).toBeNull();
    expect(await h.ok<unknown[]>('patron', 'GET', '/okc/bekleyenler')).toHaveLength(1);
    ode(orderNo, o.total);
    await bekle(() => m.oku(o.id), (x) => x.status === 'kapali');
  });

  it('HTTP ile konuşan cihaz: bulunan adres gösterilir, geçilmez', async () => {
    const duz = await startFakePavo({ host: '127.0.0.3', serial: 'PAV860000555' });
    const duzPort = Number(new URL(duz.url).port);
    pavoArama.ports = [duzPort];
    const { sira, izi } = { sira: ayar.getSyncState('pavo.sequence'), izi: ayar.getSyncState('pavo.cert') };
    try {
      await m.kaydet(duz.url, duz.serial);
      await h.ok('patron', 'POST', '/okc/pair');
      const eski = duz.url;
      const url = await duz.tasi('127.0.0.5');
      expect((await deneme()).status).toBe(502);
      expect((await m.durum()).pavo).toMatchObject({ url: eski, paired: true, arama: { sonuc: 'secim', adaylar: [{ url, ok: true }] } });
    } finally {
      await duz.close();
      await m.kaydet(device.url);
      ayar.setSyncState('pavo.sequence', sira);
      ayar.setSyncState('pavo.cert', izi);
    }
  });

  it('cihaz geç uyandı, adresi aynı: ağ taranmaz, adres değişmez, kasiyer yeniden gönderir', async () => {
    const eski = 'https://127.0.0.2:' + port;
    await device.tasi(UZAK);
    await m.kaydet(eski);
    const cihaz = await sessiz('127.0.0.2');
    const baskasi = await sessiz('127.0.0.4');
    try {
      const o = await m.adisyon();
      // Bağlantı süresi (700 ms) dolmadan cihaz uyanır; satışın bağlantısı düşer, arama onu bilinen adresinde bulur
      setTimeout(cihaz.uyan, 400);
      const r = await m.gonder(o.id);
      expect(r).toMatchObject({ status: 502, json: { code: 'pavo_send', error: 'Yazarkasaya gönderilemedi: Cihaz yeniden yanıt veriyor; hesabı yeniden gönderin' } });
      const d = await m.durum();
      expect(d.pavo).toMatchObject({ url: eski, arama: { sonuc: 'ayni' } });
      expect(d.lastError).toBeNull();
      expect(baskasi.baglanti()).toBe(0);
      const iki = await m.gonder(o.id);
      expect(iki.status).toBe(200);
      ode(pavoOrderNo(iki.json.receipt.id), o.total);
      await bekle(() => m.oku(o.id), (x) => x.status === 'kapali');
      expect((await arama()).sonuc).toBeNull();
    } finally {
      await cihaz.kapat();
      await baskasi.kapat();
    }
  });

  it('aynı anda tek arama; sürerken satış sepet yazmadan hemen geri döner, öbür istekler beklemez', async () => {
    const eski = device.url;
    await device.tasi(UZAK);
    const susan = await sessiz('127.0.0.4');
    try {
      const bir = takip.pavoAra(true)!;
      expect(takip.pavoAra(true)).toBe(bir);
      expect(takip.pavoAra()).toBe(bir);
      expect(await arama()).toMatchObject({ suruyor: true, eski });
      const o = await m.adisyon();
      const t0 = Date.now();
      const r = await m.gonder(o.id);
      expect(Date.now() - t0).toBeLessThan(500);
      expect(r).toMatchObject({ status: 409, json: { code: 'okc_searching' } });
      expect(await m.sepetler(o.id)).toEqual([]);
      expect(await bir).toBe('yok');
      expect(olaylar.filter((e) => e.kind === 'okc.arama')).toHaveLength(2);
    } finally {
      await susan.kapat();
    }
  });

  it('kasiyer aramayı en çok gönderim süresi kadar bekler; sonrasında "arıyor" görür, bulununca olay gelir', async () => {
    await device.tasi('127.0.0.5');
    const susan = await sessiz('127.0.0.4');
    Object.assign(pavoTiming, { gonderEnCokMs: 400 });
    try {
      const o = await m.adisyon();
      const t0 = Date.now();
      const r = await m.gonder(o.id);
      expect(Date.now() - t0).toBeLessThan(1500);
      expect(r).toMatchObject({ status: 502, json: { code: 'pavo_send', error: 'Yazarkasaya gönderilemedi: Kasa cihazı ağda arıyor; birkaç saniye sonra yeniden gönderin' } });
      await bekle(() => olaylar.some((e) => e.kind === 'okc.adres'), Boolean);
      expect((await m.durum()).lastError).toBeNull();
    } finally {
      await susan.kapat();
    }
  });

  it('sonuçsuz aramalar arası açılır; deneme düğmesi hep arar; gün açılınca, cihaz yanıt verince ve ayar değişince sıfırlanır', async () => {
    const bilinen = device.url;
    await device.tasi(UZAK);
    pavoArama.beklemeMs = [400, 1200, 2400];
    const bekleme = async () => {
      const a = await arama();
      expect(a.sonuc).toBe('yok');
      return Math.round((a.sonrakiAt! - a.at!) / 100) * 100;
    };
    await takip.pavoAra();
    expect(await bekleme()).toBe(400);
    expect(takip.pavoAra()).toBeNull();
    await uyu(450);
    await takip.pavoAra();
    expect(await bekleme()).toBe(1200);
    await uyu(450);
    // Bekleme sürerken satış aramaz, deneme düğmesi arar
    const once = (await arama()).at!;
    const o = await m.adisyon();
    const r = await m.gonder(o.id);
    expect(r).toMatchObject({ status: 502, json: { code: 'pavo_send' } });
    expect(r.json.error).toContain('reddetti');
    expect((await arama()).at).toBe(once);
    expect((await deneme()).status).toBe(502);
    expect((await arama()).at).toBeGreaterThan(once);
    expect(await bekleme()).toBe(2400);
    await takip.pavoAra(true);
    expect(await bekleme()).toBe(2400);
    // Gün açılınca (yoklama) süre baştan: cihaz hemen aranır
    const { onJobEvent } = await import('../server/jobs');
    const at = (await arama()).at!;
    onJobEvent({ topic: 'cash', kind: 'day.reopened', at: Date.now() } as LiveEvent);
    await bekle(arama, (a) => !a.suruyor && a.at! > at);
    expect(await bekleme()).toBe(400);
    // Ayar değişince eski bulgu silinir
    await m.kaydet(bilinen.replace('127.0.0.', '127.0.0.1'));
    expect(await arama()).toMatchObject({ sonuc: null, sonrakiAt: null });
    expect(takip.pavoAra()).not.toBeNull();
  });

  it('arama sürerken elle değişen adres kazanır: eski bilgilerle bulunan kullanılmaz', async () => {
    const url = await device.tasi('127.0.0.2');
    await m.kaydet(`127.0.0.3:${port}`);
    const susan = await sessiz('127.0.0.4');
    try {
      const is = takip.pavoAra(true)!;
      await uyu(100);
      const elle = `https://${UZAK}:${port}`;
      expect((await m.kaydet(elle)).status).toBe(200);
      expect(takip.aramaSuruyor()).toBe(false);
      expect(await is).toBeNull();
      expect((await m.durum()).pavo).toMatchObject({ url: elle, arama: { sonuc: null, suruyor: false } });
      expect(url).not.toBe(elle);
    } finally {
      await susan.kapat();
    }
  });

  it('gün açılınca cihaza tek yoklama gider; satış sürerken, gün kapalıyken ve eğitim cihazında gitmez', async () => {
    await uyu(50);
    const once = device.requests.length;
    await servis.pavoYokla();
    expect(device.requests.slice(once).map((r) => r.path)).toEqual(['/Ping']);
    // Satış cihazın ekranındayken
    const { o, orderNo } = await bekleyen();
    const ping = say('/Ping');
    await servis.pavoYokla();
    expect(say('/Ping')).toBe(ping);
    ode(orderNo, o.total);
    await bekle(() => m.oku(o.id), (x) => x.status === 'kapali');
    // Adres gece değişti: yoklama ulaşamaz, cihaz ilk satıştan önce bulunur
    const url = await device.tasi('127.0.0.5');
    await servis.pavoYokla();
    await bekle(arama, (a) => a.sonuc === 'bulundu');
    expect((await m.durum()).pavo.url).toBe(url);
    // Eğitim cihazında ne yoklama ne arama
    ayar.updateSettings({ okcProvider: 'simulator' });
    try {
      const n = device.requests.length;
      await servis.pavoYokla();
      expect(takip.pavoAra(true)).toBeNull();
      expect(device.requests.length).toBe(n);
    } finally {
      ayar.updateSettings({ okcProvider: 'pavo' });
    }
  });

  it('tarayıcı demosunda ve taranacak ağı olmayan kasada aranmaz', async () => {
    await device.tasi(UZAK);
    pavoArama.hosts = undefined;
    // Cihaz bu bilgisayarın kendi adresinde yazılı (tünel): ağ taranmaz
    expect(takip.pavoAra(true)).toBeNull();
    pavoArama.hosts = ADRESLER;
    vi.stubGlobal('document', {});
    try {
      expect(takip.pavoAra(true)).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
