import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type FakeTrendyol, startFakeTrendyol } from './fake-trendyol';
import { startApp, type Harness } from './harness';

/**
 * Yoklama uyarısının kuralı (10 Aralık 2026, kafede: kasa bilgisayarı 08:57'de açıldı, internet büyük olasılıkla o ilk
 * saniyelerde hazır değildi, tek başarısız denemeyle "Trendyol Go yoklanamadı: bağlantı kurulamadı (1. deneme)" uyarısı
 * patrona gitti ve hiç geri alınmadı). Geçici hata (yanıt gelmedi, 5xx, 429) ilk iki denemede uyarı yazmaz ve beklemeyi uzatmaz: kasa
 * olağan turda yeniden dener, internet gelince kendiliğinden bağlanır. Kesinti sürerse üçüncü denemede uyarı, on
 * beşincide alarm; uyarısı gitmiş kesinti bitince bir kez "düzeldi" bildirimi. Anahtarın reddi (401) geçici değildir:
 * ilk denemede uyarı.
 */
const KEYS = { supplierId: '777', apiKey: 'anahtar', apiSecret: 'gizli' };
let h: Harness;
let fake: FakeTrendyol;
let deadUrl = '';
let live: typeof import('../server/delivery/live');
let registry: typeof import('../server/delivery/registry');
let trendyol: typeof import('../server/delivery/trendyol');

type AuditRow = { action: string; severity: string; message: string };
const audits = (action: string) => h.ok<AuditRow[]>('patron', 'GET', '/admin/audit?limit=200').then((rows) => rows.filter((a) => a.action === action));
const lastError = () => h.ok<{ live: Record<string, { lastError: string | null }> }>('kasa', 'GET', '/platforms').then((r) => r.live.trendyol!.lastError);
const adapterAt = (apiUrl: string) => registry.setAdapter('trendyol', trendyol.trendyolAdapter({ ...KEYS, apiUrl, agentName: 'SelfIntegration' }));
/** İnternet yok: kapalı kapıya giden istek ("fetch failed" → "bağlantı kurulamadı") */
const offline = () => adapterAt(deadUrl);
const online = () => adapterAt(fake.url);

beforeAll(async () => {
  fake = await startFakeTrendyol(KEYS);
  const dead = await startFakeTrendyol(KEYS);
  deadUrl = dead.url;
  await dead.close();
  h = await startApp({ TRENDYOL_SUPPLIER_ID: KEYS.supplierId, TRENDYOL_API_KEY: KEYS.apiKey, TRENDYOL_API_SECRET: KEYS.apiSecret, TRENDYOL_API_URL: fake.url });
  live = await import('../server/delivery/live');
  registry = await import('../server/delivery/registry');
  trendyol = await import('../server/delivery/trendyol');
  await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
  await h.ok('patron', 'PUT', '/platforms/trendyol', { mode: 'canli' });
});
afterAll(async () => {
  h.cleanup();
  await fake.close();
});

describe('yoklama uyarısı: geçici hata hemen alarm olmaz', () => {
  it('kasa açılırken internet henüz yoksa tek başarısız yoklama uyarı yazmaz; olağan turda yeniden dener ve bağlanır', async () => {
    const t0 = Date.now();
    offline();
    await expect(live.pollPlatform('trendyol', t0)).rejects.toThrow(/bağlantı kurulamadı/);
    // Durum Yönetim'de görünür ama patrona uyarı gitmez
    expect(await lastError()).toMatch(/Trendyol Go yoklanamadı: bağlantı kurulamadı/);
    expect(await audits('platform.poll_failed')).toHaveLength(0);
    // Bekleme uzamaz: sonraki 20 saniyelik turda yeniden denenir
    expect(live.pollDue('trendyol', t0 + live.POLL_INTERVAL_MS)).toBe(true);
    online();
    await live.pollPlatform('trendyol', t0 + live.POLL_INTERVAL_MS);
    expect(await lastError()).toBeNull();
    // Uyarı gitmediği için "düzeldi" bildirimi de gitmez
    expect(await audits('platform.poll_failed')).toHaveLength(0);
    expect(await audits('platform.poll_recovered')).toHaveLength(0);
  });

  it('kesinti sürerse üçüncü denemede uyarı, on beşincide alarm; düzelince bir kez "düzeldi" bildirimi', async () => {
    const t0 = Date.now() + 3600_000;
    offline();
    let at = t0;
    for (let i = 1; i <= 2; i++) {
      await expect(live.pollPlatform('trendyol', at)).rejects.toThrow(/bağlantı kurulamadı/);
      at += live.POLL_INTERVAL_MS;
    }
    expect(await audits('platform.poll_failed')).toHaveLength(0);
    await expect(live.pollPlatform('trendyol', at)).rejects.toThrow(/bağlantı kurulamadı/);
    const warned = await audits('platform.poll_failed');
    expect(warned).toHaveLength(1);
    expect(warned[0]).toMatchObject({ severity: 'uyari' });
    expect(warned[0]!.message).toMatch(/Trendyol Go yoklanamadı: bağlantı kurulamadı \(3\. deneme\); siparişler platform uygulamasında birikiyor olabilir/);
    // Üçüncü hatadan sonra bekleme katlanır
    expect(live.pollDue('trendyol', at + live.POLL_INTERVAL_MS)).toBe(false);
    for (let i = 4; i <= 15; i++) {
      at += 5 * 60_000;
      await expect(live.pollPlatform('trendyol', at)).rejects.toThrow(/bağlantı kurulamadı/);
    }
    const all = await audits('platform.poll_failed');
    expect(all).toHaveLength(2);
    expect(all.some((a) => a.severity === 'alarm' && /\(15\. deneme\)/.test(a.message))).toBe(true);

    online();
    at += 5 * 60_000;
    await live.pollPlatform('trendyol', at);
    expect(await lastError()).toBeNull();
    const ok = await audits('platform.poll_recovered');
    expect(ok).toHaveLength(1);
    expect(ok[0]).toMatchObject({ severity: 'uyari' });
    expect(ok[0]!.message).toMatch(/Trendyol Go bağlantısı düzeldi/);
    expect(ok[0]!.message).toMatch(/siparişler yeniden kasaya geliyor/);
    // Sonraki başarılı turlar yeniden bildirmez
    await live.pollPlatform('trendyol', at + live.POLL_INTERVAL_MS);
    expect(await audits('platform.poll_recovered')).toHaveLength(1);
  });

  it('platformun geçici hatası (503) da ilk iki denemede uyarı yazmaz', async () => {
    const before = (await audits('platform.poll_failed')).length;
    const t0 = Date.now() + 2 * 3600_000;
    online();
    fake.statusFor.packages = [503];
    await expect(live.pollPlatform('trendyol', t0)).rejects.toThrow(/HTTP 503/);
    expect(await audits('platform.poll_failed')).toHaveLength(before);
    expect(live.pollDue('trendyol', t0 + live.POLL_INTERVAL_MS)).toBe(true);
    await live.pollPlatform('trendyol', t0 + live.POLL_INTERVAL_MS);
    expect(await lastError()).toBeNull();
  });

  it('geçici hatadan sonra anahtar reddi gelirse üçüncü denemeyi beklemeden uyarır; aynı kesintide yinelemez', async () => {
    const before = (await audits('platform.poll_failed')).length;
    const t0 = Date.now() + 150 * 60_000;
    fake.statusFor.packages = [503];
    await expect(live.pollPlatform('trendyol', t0)).rejects.toThrow(/HTTP 503/);
    expect(await audits('platform.poll_failed')).toHaveLength(before);
    fake.statusFor.packages = [401];
    await expect(live.pollPlatform('trendyol', t0 + live.POLL_INTERVAL_MS)).rejects.toThrow(/anahtar reddedildi/);
    const rows = await audits('platform.poll_failed');
    expect(rows).toHaveLength(before + 1);
    expect(rows.some((a) => /anahtar reddedildi.*\(2\. deneme\)/.test(a.message))).toBe(true);
    fake.statusFor.packages = [401];
    await expect(live.pollPlatform('trendyol', t0 + 3 * live.POLL_INTERVAL_MS)).rejects.toThrow(/anahtar reddedildi/);
    expect(await audits('platform.poll_failed')).toHaveLength(before + 1);
    await live.pollPlatform('trendyol', t0 + 10 * 60_000);
    expect(await lastError()).toBeNull();
  });

  it('anahtar reddedilirse (401) geçici değildir: ilk denemede uyarı', async () => {
    const before = (await audits('platform.poll_failed')).length;
    const t0 = Date.now() + 3 * 3600_000;
    fake.statusFor.packages = [401];
    await expect(live.pollPlatform('trendyol', t0)).rejects.toThrow(/anahtar reddedildi/);
    const rows = await audits('platform.poll_failed');
    expect(rows).toHaveLength(before + 1);
    expect(rows.some((a) => /anahtar reddedildi.*\(1\. deneme\)/.test(a.message))).toBe(true);
    await live.pollPlatform('trendyol', t0 + live.POLL_INTERVAL_MS);
    expect(await lastError()).toBeNull();
  });

  it('istek hiç çıkmadıysa (ayar hatası: geçersiz adres, başlıkta Türkçe harf) geçici değildir: ilk denemede uyarı', async () => {
    const before = (await audits('platform.poll_failed')).length;
    const t0 = Date.now() + 4 * 3600_000;
    // Yürütücü e-postasında "ş": başlık Latin-1 dışında, fetch isteği göndermeden düşer
    registry.setAdapter('trendyol', trendyol.trendyolAdapter({ ...KEYS, apiUrl: fake.url, agentName: 'SelfIntegration', executorEmail: 'kasa@kafeş.com' }));
    await expect(live.pollPlatform('trendyol', t0)).rejects.toThrow(/istek gönderilemedi, ayarı denetleyin/);
    let rows = await audits('platform.poll_failed');
    expect(rows).toHaveLength(before + 1);
    expect(rows.some((a) => /istek gönderilemedi, ayarı denetleyin.*\(1\. deneme\)/.test(a.message))).toBe(true);
    online();
    await live.pollPlatform('trendyol', t0 + live.POLL_INTERVAL_MS);
    expect(await lastError()).toBeNull();
    adapterAt('adres-yok');
    await expect(live.pollPlatform('trendyol', t0 + 2 * live.POLL_INTERVAL_MS)).rejects.toThrow(/istek gönderilemedi, ayarı denetleyin/);
    rows = await audits('platform.poll_failed');
    expect(rows).toHaveLength(before + 2);
    online();
    await live.pollPlatform('trendyol', t0 + 3 * live.POLL_INTERVAL_MS);
    expect(await lastError()).toBeNull();
  });
});

/** fetch'in gerçek hatası (Node'un kendi biçimi; elle yazılmış hata değil) */
const fetchHatasi = (url: string, init?: RequestInit) =>
  fetch(url, init).then(
    () => {
      throw new Error('istek geçmemeliydi');
    },
    (e: unknown) => e,
  );

/** Yerel sunucu; `yarim` başlığı ve gövdenin başını gönderip bağlantıyı koparır (yanıt yarıda kesildi) */
async function yerelSunucu(handler: (req: IncomingMessage, res: ServerResponse, yarim: () => void) => void) {
  const server = createServer((req, res) => {
    req.resume();
    req.on('end', () =>
      handler(req, res, () => {
        res.writeHead(200, { 'content-type': 'application/json', 'content-length': '100' });
        res.write('{"token":');
        setTimeout(() => res.socket?.destroy(), 20);
      }),
    );
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, close: () => new Promise<void>((r) => server.close(() => r())) };
}

describe('ağ hatası mı, ayar hatası mı: karar tek yerde (networkError)', () => {
  it('yanıt gelmedi, bağlantı kurulamadı (ECONNREFUSED, adres bulunamadı) geçicidir; istek hiç çıkmadıysa değildir', async () => {
    const { bodyReadError, networkError, transientError } = await import('../server/delivery/adapter');
    const { sinamaKodu } = await import('../server/sync/platform-sinama');
    const refused = await fetchHatasi(deadUrl);
    const dns = Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new Error('getaddrinfo ENOTFOUND'), { code: 'ENOTFOUND' }) });
    const terminated = Object.assign(new TypeError('terminated'), { cause: Object.assign(new Error('other side closed'), { code: 'UND_ERR_SOCKET' }) });
    // Sunucu yanıt verdi ama adres yönlendiriyor (server/lib/signature.ts): istek çıktı; eskisi gibi yeniden denenir
    const yonlendirme = new Error('Adres yönlendiriyor (HTTP 301 → https://ornek.com): Yönetim › Bağlantı bilgileri’nde adresi yönlendirmesiz yazın');
    const gecici = [refused, dns, terminated, yonlendirme, new DOMException('aborted', 'AbortError'), new DOMException('timeout', 'TimeoutError')].map((e) => networkError(e, 8000));
    for (const e of gecici) {
      expect(e.status).toBe(0);
      expect(e.notSent).toBe(false);
      expect(e.message).not.toMatch(/istek gönderilemedi/);
      expect(transientError(e)).toBe(true);
      expect(sinamaKodu(e)).toBe('ag');
    }
    // Gövde okunurken gelen hata (`bodyReadError`) hiçbir zaman "hiç çıkmadı" değildir (yanıt geldi): metni ayar
    // hatasına benzese de
    const govde = [terminated, new TypeError('Failed to parse URL from x'), new TypeError('Cannot convert argument to a ByteString'), new TypeError('Headers.append: "a" is an invalid header value.')];
    for (const e of govde.map((x) => bodyReadError(x, 8000))) {
      expect(e.status).toBe(0);
      expect(e.notSent).toBe(false);
      expect(e.message).toMatch(/yanıt yarıda kesildi/);
      expect(transientError(e)).toBe(true);
      expect(sinamaKodu(e)).toBe('ag');
    }
    expect(bodyReadError(new DOMException('aborted', 'AbortError'), 8000)).toMatchObject({ status: 0, notSent: false, message: 'yanıt gelmedi (8 sn)' });
    const cikmadi = await Promise.all([
      fetchHatasi('adres-yok'),
      fetchHatasi('http://ornek com/'),
      fetchHatasi(deadUrl, { headers: { 'x-executor-user': 'kasa@kafeş.com' } }),
      fetchHatasi(deadUrl, { headers: { 'x-executor-user': 'a\nb' } }),
      fetchHatasi(deadUrl, { headers: { 'x y': 'a' } }),
    ]);
    for (const e of cikmadi.map((x) => networkError(x, 8000))) {
      expect(e.message).toMatch(/istek gönderilemedi, ayarı denetleyin/);
      expect(e.notSent).toBe(true);
      expect(transientError(e)).toBe(false);
      // Sınama da "ulaşılamadı, yeniden denenecek" demez: değerler değişmeden geçmez
      expect(sinamaKodu(e)).toBe('hata');
    }
  });

  it('yanıt yarıda kesilirse (başlık geldi, bağlantı koptu) geçicidir: Trendyol Go ve Getir girişi', async () => {
    const { transientError } = await import('../server/delivery/adapter');
    const { sinamaKodu } = await import('../server/sync/platform-sinama');
    const { trendyolRequest } = await import('../server/delivery/trendyol');
    const { GetirClient, GetirHttpError } = await import('../server/delivery/getir');
    const srv = await yerelSunucu((_req, _res, yarim) => yarim());
    try {
      const t = await trendyolRequest({ ...KEYS, apiUrl: srv.url, agentName: 'SelfIntegration' }, 'GET', '/x').then(
        () => null,
        (err: unknown) => err,
      );
      expect(t).toMatchObject({ status: 0, notSent: false });
      expect((t as Error).message).toMatch(/yanıt yarıda kesildi/);
      expect(transientError(t)).toBe(true);
      expect(sinamaKodu(t)).toBe('ag');
      const g = await new GetirClient({ appSecretKey: 'a', restaurantSecretKey: 'b', apiUrl: srv.url, cloudUrl: srv.url, cloudSecret: 'x'.repeat(32) }).yokla(2000).then(
        () => null,
        (err: unknown) => err,
      );
      expect(g).toBeInstanceOf(GetirHttpError);
      expect(g).toMatchObject({ status: 0, auth: true, notSent: false });
      expect(transientError(g)).toBe(true);
      expect(sinamaKodu(g)).toBe('ag');
    } finally {
      await srv.close();
    }
  });

  it('yanıt gelmeden bağlantı koparsa (ECONNRESET) ya da süre dolarsa geçicidir; istek hiç çıkmadı sayılmaz', async () => {
    const { transientError } = await import('../server/delivery/adapter');
    const { sinamaKodu } = await import('../server/sync/platform-sinama');
    const { trendyolRequest } = await import('../server/delivery/trendyol');
    const { GetirClient, GetirHttpError } = await import('../server/delivery/getir');
    const kopar = await yerelSunucu((req) => req.socket.destroy());
    const sessiz = await yerelSunucu(() => undefined);
    try {
      const istek = (apiUrl: string) =>
        trendyolRequest({ ...KEYS, apiUrl, agentName: 'SelfIntegration' }, 'GET', '/x', undefined, 300).then(
          () => null,
          (err: unknown) => err,
        );
      const reset = await istek(kopar.url);
      expect(reset).toMatchObject({ status: 0, notSent: false, message: 'bağlantı kurulamadı' });
      const sure = await istek(sessiz.url);
      expect(sure).toMatchObject({ status: 0, notSent: false });
      expect((sure as Error).message).toMatch(/yanıt gelmedi/);
      const g = await new GetirClient({ appSecretKey: 'a', restaurantSecretKey: 'b', apiUrl: kopar.url, cloudUrl: kopar.url, cloudSecret: 'x'.repeat(32) }).yokla(2000).then(
        () => null,
        (err: unknown) => err,
      );
      expect(g).toBeInstanceOf(GetirHttpError);
      for (const e of [reset, sure, g]) {
        expect(e).toMatchObject({ notSent: false });
        expect(transientError(e)).toBe(true);
        expect(sinamaKodu(e)).toBe('ag');
      }
    } finally {
      await kopar.close();
      await sessiz.close();
    }
  });

  it('Getir aşamasının yanıtı yarıda kesilirse sonucu belirsizdir: Getir\'deki durum okunamazsa uygulanmış sayılır', async () => {
    const { getirAdapter } = await import('../server/delivery/getir');
    let prepare = 0;
    const srv = await yerelSunucu((req, res, yarim) => {
      const json = (status: number, body: unknown) => {
        res.writeHead(status, { 'content-type': 'application/json' });
        res.end(JSON.stringify(body));
      };
      if (req.url === '/auth/login') return json(200, { token: 'jeton', restaurantId: 'rest-1' });
      if (req.url === '/food-orders/o1/prepare') return ++prepare === 1 ? yarim() : json(400, { code: 3, message: 'durum uygun değil' });
      json(500, { message: 'okunamadı' });
    });
    try {
      const a = getirAdapter({ appSecretKey: 'a', restaurantSecretKey: 'b', apiUrl: srv.url, cloudUrl: srv.url, cloudSecret: 'x'.repeat(32), stepGapMs: 0 });
      const order = { externalId: 'o1' } as Parameters<typeof a.notify>[0];
      await expect(a.notify(order, 'hazir', 'restoran')).rejects.toThrow(/yanıt yarıda kesildi/);
      // Yeniden denemeye 3 geldi, durum okunamadı: ilk istek Getir'e ulaşmış olabilir, uygulanmış sayılır
      await expect(a.notify(order, 'hazir', 'restoran')).resolves.toBe(true);
      expect(prepare).toBe(2);
    } finally {
      await srv.close();
    }
  });

  it('Getir aşaması makineden hiç çıkmadıysa sonucu belirsiz sayılmaz: durum okunamazsa yeniden denenir', async () => {
    const { getirAdapter, GetirClient, GetirHttpError } = await import('../server/delivery/getir');
    const { networkError } = await import('../server/delivery/adapter');
    const cikmadi = networkError(await fetchHatasi(deadUrl, { headers: { token: 'jetonş' } }), 8000);
    let post = 0;
    const client = {
      restaurantId: null,
      identified: true,
      post: async () => {
        post++;
        throw post === 1 ? cikmadi : new GetirHttpError(400, 'durum uygun değil', 3);
      },
      order: async () => {
        throw new GetirHttpError(500, 'okunamadı');
      },
    } as unknown as InstanceType<typeof GetirClient>;
    const a = getirAdapter({ appSecretKey: 'a', restaurantSecretKey: 'b', apiUrl: deadUrl, cloudUrl: deadUrl, cloudSecret: 'x'.repeat(32), stepGapMs: 0 }, client);
    const order = { externalId: 'o1' } as Parameters<typeof a.notify>[0];
    await expect(a.notify(order, 'hazir', 'restoran')).rejects.toThrow(/istek gönderilemedi/);
    await expect(a.notify(order, 'hazir', 'restoran')).rejects.toThrow(/durum okunamadı, yeniden denenecek/);
  });

  it('Getir girişinde istek hiç çıkmadıysa giriş hatasına sarılınca da geçici sayılmaz', async () => {
    const { GetirClient, GetirHttpError } = await import('../server/delivery/getir');
    const { transientError } = await import('../server/delivery/adapter');
    const { sinamaKodu } = await import('../server/sync/platform-sinama');
    const client = new GetirClient({ appSecretKey: 'a', restaurantSecretKey: 'b', apiUrl: 'adres-yok', cloudUrl: 'adres-yok', cloudSecret: 'x'.repeat(32) });
    const e = await client.yokla(1000).then(
      () => null,
      (err: unknown) => err,
    );
    expect(e).toBeInstanceOf(GetirHttpError);
    expect(e).toMatchObject({ auth: true, notSent: true });
    expect(transientError(e)).toBe(false);
    expect(sinamaKodu(e)).toBe('hata');
  });
});
