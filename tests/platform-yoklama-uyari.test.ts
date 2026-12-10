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
});
