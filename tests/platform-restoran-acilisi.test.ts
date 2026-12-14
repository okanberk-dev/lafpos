import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LiveEvent } from '@shared/events';
import type { PlatformSettings, PlatformStoreOpen } from '@shared/platforms';
import { type FakeTrendyol, startFakeTrendyol } from './fake-trendyol';
import { startApp, type Harness } from './harness';

/**
 * Gün açılınca restoranın platformda açılması (docs/PAKET-PLATFORMLARI.md "Gün açılınca restoranı açma"): kasada gün
 * açılınca kasa restoranın Trendyol Go'daki (Uber Eats) çalışma durumunu okur, kapalıysa açar. Gün başına bir kez:
 * gün içinde platform uygulamasından elle kapatılan restoran kendiliğinden yeniden açılmaz. Geçici hata sessizce
 * yeniden denenir (üçüncü denemede uyarı, yarım saatte alarm ve bırakma); kalıcı hata (anahtar reddi, birden çok
 * restoran) hemen uyarıdır. Ayar platform başına, varsayılan açık; platform Canlı değilken ve kurulum ya da eğitim
 * modunda restorana dokunulmaz.
 */
const KEYS = { supplierId: '777', apiKey: 'anahtar', apiSecret: 'gizli' };
let h: Harness;
let fake: FakeTrendyol;
let deadUrl = '';
let storeOpen: typeof import('../server/delivery/store-open');
let live: typeof import('../server/delivery/live');
let registry: typeof import('../server/delivery/registry');
let trendyol: typeof import('../server/delivery/trendyol');
let client: typeof import('../server/db/client');
let jobs: typeof import('../server/jobs');
let events: typeof import('../server/lib/events');

type AuditRow = { action: string; severity: string; message: string };
const audits = (action: string) => h.ok<AuditRow[]>('patron', 'GET', '/admin/audit?limit=200').then((rows) => rows.filter((a) => a.action === action));
type Card = { settings: Record<string, PlatformSettings>; live: Record<string, { canOpenStore?: boolean; storeOpen?: PlatformStoreOpen | null }> };
const card = () => h.ok<Card>('kasa', 'GET', '/platforms');
const status = async () => (await card()).live.trendyol!.storeOpen ?? null;
const adapterAt = (apiUrl: string) => registry.setAdapter('trendyol', trendyol.trendyolAdapter({ ...KEYS, apiUrl, agentName: 'SelfIntegration' }));
const offline = () => adapterAt(deadUrl);
const online = () => adapterAt(fake.url);
const store = () => fake.stores[0]!;
const puts = () => fake.calls.filter((c) => c.startsWith('PUT store')).length;
const reads = () => fake.count('GET stores');
/** Yeni bir günün açılışı gibi: önceki isteğin kaydı silinir (gün başına bir kez kuralı sıfırlanır) */
const fresh = () => client.db.delete(client.schema.syncState).where(eq(client.schema.syncState.key, 'platform.trendyol.storeOpen')).run();
const setPlatform = (patch: Record<string, unknown>) => h.ok<PlatformSettings>('patron', 'PUT', '/platforms/trendyol', patch);

beforeAll(async () => {
  fake = await startFakeTrendyol(KEYS);
  const dead = await startFakeTrendyol(KEYS);
  deadUrl = dead.url;
  await dead.close();
  h = await startApp({ TRENDYOL_SUPPLIER_ID: KEYS.supplierId, TRENDYOL_API_KEY: KEYS.apiKey, TRENDYOL_API_SECRET: KEYS.apiSecret, TRENDYOL_API_URL: fake.url });
  storeOpen = await import('../server/delivery/store-open');
  live = await import('../server/delivery/live');
  registry = await import('../server/delivery/registry');
  trendyol = await import('../server/delivery/trendyol');
  client = await import('../server/db/client');
  jobs = await import('../server/jobs');
  events = await import('../server/lib/events');
  // Kasa canlıda (kurulum verisi kurulum modunda ve yazarkasanın eğitim simülatörüyle başlar)
  await h.ok('patron', 'PUT', '/admin/settings', { demoMode: false });
  await h.ok('patron', 'PUT', '/okc/settings', { provider: 'kapali' });
  await setPlatform({ mode: 'canli' });
}, 60_000);
afterAll(async () => {
  h.cleanup();
  await fake.close();
});
beforeEach(() => {
  online();
  fake.stores = [{ id: 4411, name: 'Sahte Restoran', workingStatus: 'CLOSED' }];
  fake.statusFor = {};
});

describe('gün açılınca restoran Trendyol Go\'da açılır', () => {
  it('ayar varsayılan açık ve Trendyol Go restoranı açabiliyor; açmayı bilmeyen platformda görünmez', async () => {
    const c = await card();
    expect(c.settings.trendyol!.openWithDay).toBe(true);
    expect(c.live.trendyol!.canOpenStore).toBe(true);
    expect(c.live.getir!.canOpenStore).toBe(false);
    expect(await status()).toBeNull();
  });

  it('gün açılınca kapalı restoran açılır: durum okunur, OPEN yazılır, denetim kaydına düşer', async () => {
    events.bus.on('event', jobs.onJobEvent);
    try {
      await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
      await vi.waitFor(async () => expect((await status())?.state).toBe('acildi'), { timeout: 5000 });
    } finally {
      events.bus.off('event', jobs.onJobEvent);
    }
    expect(fake.calls.filter((c) => c.includes('store'))).toEqual(['GET stores', 'PUT store 4411 OPEN']);
    expect(fake.bodies.storeStatus).toEqual([{ status: 'OPEN' }]);
    expect(store().workingStatus).toBe('OPEN');
    // Kimlik ve başlıklar sipariş uçlarıyla aynı (belge: User-Agent "<satıcı no> - SelfIntegration")
    expect(fake.lastHeaders['user-agent']).toBe('777 - SelfIntegration');
    const rows = await audits('platform.store_opened');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ severity: 'info' });
    expect(rows[0]!.message).toMatch(/Trendyol Go/);
    expect(rows[0]!.message).toMatch(/Sahte Restoran/);
    expect(await status()).toMatchObject({ state: 'acildi', error: null });
  });

  it('aynı gün bir kez: gün içinde elle kapatılan restoran kendiliğinden yeniden açılmaz (yeniden açılan günde de)', async () => {
    const before = { reads: reads(), puts: puts() };
    // Personel platform uygulamasından kapattı (mal bitti, yoğunluk)
    store().workingStatus = 'CLOSED';
    jobs.onJobEvent({ topic: 'cash', kind: 'day.opened' } as LiveEvent);
    jobs.onJobEvent({ topic: 'cash', kind: 'day.reopened' } as LiveEvent);
    await storeOpen.storeOpenTick(Date.now() + 3600_000);
    await live.liveTick(Date.now() + 3600_000);
    expect({ reads: reads(), puts: puts() }).toEqual(before);
    expect(store().workingStatus).toBe('CLOSED');
  });

  it('restoran zaten açıksa yazma isteği gitmez', async () => {
    fresh();
    store().workingStatus = 'OPEN';
    const before = { puts: puts(), audits: (await audits('platform.store_opened')).length };
    await storeOpen.onStoreDayOpened();
    expect(await status()).toMatchObject({ state: 'acikti', error: null });
    expect(puts()).toBe(before.puts);
    expect(await audits('platform.store_opened')).toHaveLength(before.audits);
  });

  it('internet yokken açılamazsa uyarı yazmadan yeniden dener, bağlanınca açar', async () => {
    fresh();
    const t0 = Date.now();
    offline();
    await storeOpen.onStoreDayOpened(t0);
    expect(await status()).toMatchObject({ state: 'bekliyor' });
    expect((await status())!.error).toMatch(/bağlantı kurulamadı/);
    expect(await audits('platform.store_open_failed')).toHaveLength(0);
    online();
    // Vakti gelmeden yeniden denemez; 20 saniyelik turda dener
    await storeOpen.storeOpenTick(t0 + 5_000);
    expect(store().workingStatus).toBe('CLOSED');
    await storeOpen.storeOpenTick(t0 + live.POLL_INTERVAL_MS);
    expect(store().workingStatus).toBe('OPEN');
    expect(await status()).toMatchObject({ state: 'acildi', error: null });
    expect(await audits('platform.store_open_failed')).toHaveLength(0);
  });

  it('yoklama turu bekleyen açılışı da dener', async () => {
    fresh();
    const t0 = Date.now() + 10 * 60_000;
    fake.statusFor.stores = [503];
    await storeOpen.onStoreDayOpened(t0);
    expect(await status()).toMatchObject({ state: 'bekliyor' });
    await live.liveTick(t0 + live.POLL_INTERVAL_MS);
    expect(store().workingStatus).toBe('OPEN');
    expect(await status()).toMatchObject({ state: 'acildi' });
  });

  it('açılamama sürerse üçüncü denemede uyarı; yarım saatte alarm verip bırakır', async () => {
    fresh();
    const t0 = Date.now() + 20 * 60_000;
    fake.statusFor.stores = Array.from({ length: 40 }, () => 503);
    let at = t0;
    await storeOpen.onStoreDayOpened(at);
    at += live.POLL_INTERVAL_MS;
    await storeOpen.storeOpenTick(at);
    expect(await audits('platform.store_open_failed')).toHaveLength(0);
    at += live.POLL_INTERVAL_MS;
    await storeOpen.storeOpenTick(at);
    const warned = await audits('platform.store_open_failed');
    expect(warned).toHaveLength(1);
    expect(warned[0]).toMatchObject({ severity: 'uyari' });
    expect(warned[0]!.message).toMatch(/Trendyol Go/);
    expect(warned[0]!.message).toMatch(/HTTP 503/);
    expect(warned[0]!.message).toMatch(/platform uygulamasından/);
    expect(await status()).toMatchObject({ state: 'bekliyor' });
    // Aralık açılarak sürer, yeni uyarı yazmaz
    for (let i = 0; i < 3; i++) {
      at += 5 * 60_000;
      await storeOpen.storeOpenTick(at);
    }
    expect(await audits('platform.store_open_failed')).toHaveLength(1);
    expect(reads()).toBeGreaterThanOrEqual(6);
    // Yarım saat doldu: alarm, deneme biter
    expect(storeOpen.STORE_OPEN_GIVE_UP_MS).toBeLessThanOrEqual(30 * 60_000);
    await storeOpen.storeOpenTick(t0 + storeOpen.STORE_OPEN_GIVE_UP_MS + 1000);
    const all = await audits('platform.store_open_failed');
    expect(all).toHaveLength(2);
    expect(all.some((a) => a.severity === 'alarm' && /platform uygulamasından açın/.test(a.message))).toBe(true);
    expect(await status()).toMatchObject({ state: 'hata' });
    const n = reads();
    fake.statusFor.stores = [];
    await storeOpen.storeOpenTick(t0 + storeOpen.STORE_OPEN_GIVE_UP_MS + 10 * 60_000);
    expect(reads()).toBe(n);
    expect(store().workingStatus).toBe('CLOSED');
  });

  it('süre dolduktan sonra denemez: kasa kapalı kaldıysa geç kalan deneme elle kapatılmış restoranı açmaz', async () => {
    fresh();
    const t0 = Date.now() + 12 * 3600_000;
    fake.statusFor.stores = [503];
    await storeOpen.onStoreDayOpened(t0);
    expect(await status()).toMatchObject({ state: 'bekliyor' });
    // Kasa kapalı kaldı; personel o arada restoranı uygulamadan açtı, sonra kapattı. Platform artık yanıt veriyor
    const before = { reads: reads(), failed: (await audits('platform.store_open_failed')).length };
    await storeOpen.storeOpenTick(t0 + storeOpen.STORE_OPEN_GIVE_UP_MS + 60_000);
    expect(reads()).toBe(before.reads);
    expect(store().workingStatus).toBe('CLOSED');
    expect(await status()).toMatchObject({ state: 'hata' });
    const rows = await audits('platform.store_open_failed');
    expect(rows).toHaveLength(before.failed + 1);
    expect(rows[0]).toMatchObject({ severity: 'alarm' });
    expect(rows[0]!.message).toMatch(/platform uygulamasından açın/);
  });

  it('istek sürerken kayıt silindiyse (ayar kapandı, gün kapandı) eski sonuç kaydı geri getirmez; yapılan açılış yine denetim kaydında', async () => {
    fresh();
    const opened = (await audits('platform.store_opened')).length;
    // Platform yanıt vermeden hemen önce o günün isteği silinir
    fake.before.stores = () => void fresh();
    try {
      await storeOpen.onStoreDayOpened();
    } finally {
      delete fake.before.stores;
    }
    expect(await status()).toBeNull();
    expect(store().workingStatus).toBe('OPEN');
    expect(await audits('platform.store_opened')).toHaveLength(opened + 1);
    // Geçici hatada da: silinmiş kayıt "bekliyor" olarak geri gelmez
    fresh();
    fake.statusFor.stores = [503];
    fake.before.stores = () => void fresh();
    try {
      await storeOpen.onStoreDayOpened();
    } finally {
      delete fake.before.stores;
    }
    expect(await status()).toBeNull();
  });

  it('uyarısı gitmiş açılış sonradan başarırsa "açıldı" bildirimi de uyarı olarak gider', async () => {
    fresh();
    const t0 = Date.now() + 5 * 3600_000;
    fake.statusFor.stores = [503, 503, 503];
    await storeOpen.onStoreDayOpened(t0);
    await storeOpen.storeOpenTick(t0 + live.POLL_INTERVAL_MS);
    await storeOpen.storeOpenTick(t0 + 2 * live.POLL_INTERVAL_MS);
    const before = (await audits('platform.store_opened')).length;
    await storeOpen.storeOpenTick(t0 + 10 * 60_000);
    const rows = await audits('platform.store_opened');
    expect(rows).toHaveLength(before + 1);
    expect(rows.some((a) => a.severity === 'uyari')).toBe(true);
    expect(store().workingStatus).toBe('OPEN');
  });

  it('anahtar reddedilirse yeniden denemez: uyarı yazar, platform uygulamasından açılır', async () => {
    fresh();
    const before = (await audits('platform.store_open_failed')).length;
    fake.statusFor.stores = [401];
    await storeOpen.onStoreDayOpened();
    expect(await status()).toMatchObject({ state: 'hata' });
    expect((await status())!.error).toMatch(/anahtar reddedildi/);
    const rows = await audits('platform.store_open_failed');
    expect(rows).toHaveLength(before + 1);
    expect(rows.some((a) => a.severity === 'uyari' && /anahtar reddedildi/.test(a.message) && /platform uygulamasından açın/.test(a.message))).toBe(true);
    const n = reads();
    await storeOpen.storeOpenTick(Date.now() + 3600_000);
    expect(reads()).toBe(n);
  });

  it('istek hiç çıkmadıysa (ayar hatası) yeniden denemez: hemen uyarı yazar', async () => {
    fresh();
    const before = (await audits('platform.store_open_failed')).length;
    registry.setAdapter('trendyol', trendyol.trendyolAdapter({ ...KEYS, apiUrl: fake.url, agentName: 'SelfIntegration', executorEmail: 'kasa@kafeş.com' }));
    await storeOpen.onStoreDayOpened();
    expect(await status()).toMatchObject({ state: 'hata' });
    expect((await status())!.error).toMatch(/istek gönderilemedi, ayarı denetleyin/);
    const rows = await audits('platform.store_open_failed');
    expect(rows).toHaveLength(before + 1);
    expect(rows.some((a) => /kendiliğinden açılamadı: istek gönderilemedi/.test(a.message) && /platform uygulamasından açın/.test(a.message))).toBe(true);
    expect(store().workingStatus).toBe('CLOSED');
  });

  it('satıcıda birden çok restoran varsa hangisi olduğu bilinmez: hiçbiri açılmaz, uyarı yazılır', async () => {
    fresh();
    fake.stores = [
      { id: 4411, name: 'Tuzla', workingStatus: 'CLOSED' },
      { id: 4412, name: 'Marina', workingStatus: 'CLOSED' },
    ];
    const before = puts();
    await storeOpen.onStoreDayOpened();
    expect(puts()).toBe(before);
    expect(await status()).toMatchObject({ state: 'hata' });
    expect((await status())!.error).toMatch(/2 restoran/);
    expect((await audits('platform.store_open_failed')).some((a) => /2 restoran/.test(a.message))).toBe(true);
  });

  it('restoran listesi boşsa ya da beklenen biçimde değilse açılmaz', async () => {
    fresh();
    fake.stores = [];
    await storeOpen.onStoreDayOpened();
    expect(await status()).toMatchObject({ state: 'hata' });
    expect((await status())!.error).toMatch(/restoran bulunamadı/);
  });

  it('platform restoranı bulamazsa (404) hata restoranın hatasıdır, paketin değil', async () => {
    fresh();
    fake.statusFor.storeStatus = [404];
    await storeOpen.onStoreDayOpened();
    const s = await status();
    expect(s).toMatchObject({ state: 'hata' });
    expect(s!.error).toMatch(/restoran bulunamadı/);
    expect(s!.error).not.toMatch(/paket/);
  });

  it('ayar kapalıyken, platform Canlı değilken ve kurulum modunda restorana dokunulmaz', async () => {
    const before = { reads: reads(), puts: puts() };
    fresh();
    await setPlatform({ openWithDay: false });
    await storeOpen.onStoreDayOpened();
    expect(await status()).toBeNull();
    await setPlatform({ openWithDay: true, mode: 'kapali' });
    await storeOpen.onStoreDayOpened();
    expect(await status()).toBeNull();
    await setPlatform({ mode: 'canli' });
    await h.ok('patron', 'PUT', '/admin/settings', { demoMode: true });
    await storeOpen.onStoreDayOpened();
    expect(await status()).toBeNull();
    await h.ok('patron', 'PUT', '/admin/settings', { demoMode: false });
    expect({ reads: reads(), puts: puts() }).toEqual(before);
    expect(store().workingStatus).toBe('CLOSED');
  });

  it('bekleyen açılış ayar kapatılınca bırakılır', async () => {
    fresh();
    fake.statusFor.stores = [503];
    const t0 = Date.now() + 8 * 3600_000;
    await storeOpen.onStoreDayOpened(t0);
    expect(await status()).toMatchObject({ state: 'bekliyor' });
    await setPlatform({ openWithDay: false });
    const n = reads();
    await storeOpen.storeOpenTick(t0 + 10 * 60_000);
    expect(reads()).toBe(n);
    expect(await status()).toBeNull();
    expect(store().workingStatus).toBe('CLOSED');
    await setPlatform({ openWithDay: true });
  });

  it('ayarı yalnız yetkili değiştirir; değişiklik denetim kaydına yazılır', async () => {
    expect((await h.call('garson', 'PUT', '/platforms/trendyol', { openWithDay: false })).status).toBe(403);
    expect(await setPlatform({ openWithDay: false })).toMatchObject({ openWithDay: false, mode: 'canli' });
    const last = (await audits('platform.settings'))[0]!;
    expect(last.message).toMatch(/gün açılınca restoranı açma kapalı/);
    // Öteki alanlar olduğu gibi kalır (PATCH varsayılanla ezmez)
    expect(await setPlatform({ prepMinutes: 25 })).toMatchObject({ openWithDay: false, prepMinutes: 25 });
    expect(await setPlatform({ openWithDay: true, prepMinutes: 20 })).toMatchObject({ openWithDay: true });
    expect((await audits('platform.settings'))[0]!.message).toMatch(/gün açılınca restoranı açma açık/);
  });
});
