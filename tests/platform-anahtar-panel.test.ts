import { createHash, createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LiveEvent } from '@shared/events';
import { PANEL_SURUMU, PDURUM_OGESI, panelDurumMetni } from '@shared/platform-panel';
import type { PlatformMode } from '@shared/platforms';
import { type Harness, startApp } from './harness';

/**
 * Paket servis anahtarları Asil yönetim panelinden (docs/03-ENTEGRASYON.md §4b "Paket servis bağlantıları"): kasa değerleri
 * 10 dakikalık bağlantı sorusunun yanıtından alır, bağlantıyı platforma tek ve yan etkisiz istekle sınar, sınama geçince
 * platformu kendiliğinden açar (panelin işareti açıksa, bir kez). Sonuç panele `psurum` ve `pdurum` ile gider; yalnız
 * sabit kodlar. Değerler günlüğe, denetim kaydına, olaya, veritabanına, sorguya ve arayüze hiç girmez.
 *
 * Hiçbir istek gerçek platforma gitmez: `fetch` sahte sunuculara bağlıdır, tanınmayan adres testi düşürür.
 */
const PANEL = 'https://ladmin.test';
const TY_API = 'https://trendyol.test';
const MW = 'https://mw.test';
const UZAK = 'https://uzak.test';
const TOKEN = 'l'.repeat(40);

const TY_KEY = 'GIZLI-ty-anahtar-1a2b';
const TY_SECRET = 'GIZLI-ty-sir-3c4d';
const TY_KEY_2 = 'GIZLI-ty-yeni-anahtar-9z8y';
const UZAK_KEY = 'GIZLI-uzaktan-anahtar-7q7q';
const UZAK_SECRET = 'GIZLI-uzaktan-sir-5w5w';
const YS_USER = 'GIZLI-ys-kullanici';
const YS_PASS = 'GIZLI-ys-parola-5e6f';
const YS_REMOTE = 'GIZLI-ys-remote-77';
const TUZLA_KEY = 'GIZLI-tuzla-anahtar-0p0p';
const GT_API = 'https://getir.test';
const GT_APP = 'GIZLI-getir-uygulama-4g4g';
const GT_REST = 'GIZLI-getir-restoran-6h6h';
// POS kimliği (remoteId) sır değildir: panelde görünür, Uzaktan'a kaydedilir. Eski panelin gönderebileceği entegratör
// bilgileri (kullanıcı adı, parola) kasada hiç kullanılmaz ve hiçbir yere geçmez
const SECRETS = [TY_KEY, TY_SECRET, TY_KEY_2, UZAK_KEY, UZAK_SECRET, YS_USER, YS_PASS, TUZLA_KEY, GT_APP, GT_REST];

const TY = { TRENDYOL_SUPPLIER_ID: '6734843', TRENDYOL_API_KEY: TY_KEY, TRENDYOL_API_SECRET: TY_SECRET };
const YS = { YEMEKSEPETI_REMOTE_ID: YS_REMOTE, YEMEKSEPETI_RESTORAN_KODU: 'a83x' };
/** Eski panelin gönderdiği (artık merkezde duran) entegratör bilgileri: kasa bunları yok sayar */
const YS_ESKI = { YEMEKSEPETI_MW_URL: MW, YEMEKSEPETI_USERNAME: YS_USER, YEMEKSEPETI_PASSWORD: YS_PASS };
const SURUM = '0123456789abcdef';
const SURUM_2 = 'fedcba9876543210';

let h: Harness;
let dataDir = '';

// ─── Sahte sunucular ─────────────────────────────────────────────────────────
/** Panelin yanıtındaki `platform` bölümü; undefined: bölüm hiç gitmez (şubede değer yok ya da eski panel) */
let platform: Record<string, unknown> | undefined;
let panelStatus = 200;
let panelOffline = false;
/** Panel süresinde yanıt vermiyor */
let panelSustu = false;
/** Trendyol'un sınamaya yanıtı */
let ty: 'ok' | 401 | 403 | 400 | 404 | 429 | 503 | 'ag' | 'zaman-asimi' | 'bicim' | 'bekle' = 'ok';
/** Uzaktan'ın Yemeksepeti sınamasına yanıtı (entegratörün girişi Uzaktan'da) */
let ys: 'ok' | 401 | 502 | 'merkez' = 'ok';
/** Sahte Getir girişinin yanıtı */
let gt: 'ok' | 73 | 'ag' = 'ok';
const gtCalls: { method: string; path: string; body: string }[] = [];
let release: (() => void) | null = null;
const asked: URL[] = [];
/** Panele giden isteklerin imza başlıkları (sorulanlarla aynı sırada) */
const askedHeaders: Headers[] = [];
const tyCalls: { method: string; url: URL; auth: string | null }[] = [];
const ysCalls: { method: string; url: URL; body: string }[] = [];
/** Kasanın Uzaktan'a POS kimliği kayıtları (gövdeler) */
const ysKayit: { remoteId?: string; kod?: string; onceki?: string }[] = [];
const unexpected: string[] = [];
const logs: string[] = [];
const events: LiveEvent[] = [];

const panelAnswer = () => ({ ok: true, surum: '', baglanti: {}, ...(platform ? { platform } : {}) });

async function fakeFetch(input: string | URL | Request, init?: RequestInit): Promise<Response> {
  const u = new URL(input instanceof Request ? input.url : String(input));
  const method = (init?.method ?? 'GET').toUpperCase();
  if (u.origin === PANEL) {
    if (panelOffline) throw new TypeError('fetch failed');
    if (panelSustu) throw new DOMException('The operation was aborted due to timeout', 'TimeoutError');
    asked.push(u);
    askedHeaders.push(new Headers(init?.headers));
    return new Response(JSON.stringify(panelStatus === 200 ? panelAnswer() : { error: 'x' }), { status: panelStatus });
  }
  if (u.origin === TY_API) {
    tyCalls.push({ method, url: u, auth: new Headers(init?.headers).get('authorization') });
    if (ty === 'ag') throw new TypeError('fetch failed');
    if (ty === 'zaman-asimi') throw Object.assign(new Error('aborted'), { name: 'AbortError' });
    if (ty === 'bekle') await new Promise<void>((r) => (release = r));
    if (ty === 'bicim') return new Response(JSON.stringify({ baska: true }), { status: 200 });
    if (typeof ty === 'number') return new Response(JSON.stringify({ message: `platform dedi ki ${TY_KEY}` }), { status: ty });
    return new Response(JSON.stringify({ content: [{ id: 501, orderCode: 'A1', lines: [], totalPrice: 10 }], totalPages: 3 }), { status: 200 });
  }
  if (u.origin === GT_API) {
    gtCalls.push({ method, path: u.pathname, body: String(init?.body ?? '') });
    if (gt === 'ag') throw new TypeError('fetch failed');
    if (gt === 73) return new Response(JSON.stringify({ code: 73, message: `anahtar ${GT_APP} tanınmadı` }), { status: 400 });
    return new Response(JSON.stringify({ token: 'jeton-1', restaurantId: 'r-77' }), { status: 200 });
  }
  if (u.origin === UZAK && u.pathname === '/api/yemeksepeti/kayit' && method === 'POST') {
    ysKayit.push(JSON.parse(String(init?.body ?? '{}')));
    return new Response(JSON.stringify({ ok: true, kayitli: true }), { status: 200 });
  }
  if (u.origin === UZAK && u.pathname === '/api/yemeksepeti/mw/sina' && method === 'POST') {
    ysCalls.push({ method, url: u, body: String(init?.body ?? '') });
    return new Response(JSON.stringify({ sonuc: ys === 'ok' ? 'ok' : ys === 401 ? 'yetki' : ys === 502 ? 'ag' : 'merkez' }), { status: 200 });
  }
  unexpected.push(`${method} ${u.origin}${u.pathname}`);
  throw new Error(`beklenmeyen istek: ${u.origin}`);
}

beforeAll(async () => {
  // Trendyol'un adresi yerel ayardır: sahte sunucuya (canlı adrese hiçbir koşulda gidilmesin)
  process.env.TRENDYOL_API_URL = TY_API;
  h = await startApp();
  dataDir = process.env.ASILPOS_DATA_DIR!;
  const { env } = await import('../server/env');
  Object.assign(env, { lafmaliyetUrl: PANEL, lafmaliyetToken: TOKEN, cloudUrl: '', cloudSecret: '' });
  vi.stubGlobal('fetch', fakeFetch);
  for (const level of ['log', 'info', 'warn', 'error', 'debug'] as const) vi.spyOn(console, level).mockImplementation((...a: unknown[]) => void logs.push(a.map((x) => (x instanceof Error ? `${x.message}\n${x.stack}` : typeof x === 'string' ? x : JSON.stringify(x))).join(' ')));
  (await import('../server/lib/events')).bus.on('event', (e: LiveEvent) => events.push(e));
});
afterAll(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  delete process.env.TRENDYOL_API_URL;
  h.cleanup();
});
afterEach(() => {
  // Sahte sunucuların dışına (gerçek platforma, aktarıcıya) hiçbir istek çıkmadı
  expect(unexpected).toEqual([]);
});

/** Temiz başlangıç: panelden gelen değer yok, platformlar Kapalı, sınama durumu boş */
async function reset(opts: { uzaktan?: Record<string, string> } = {}) {
  const { saveCloudKeys } = await import('../server/lib/platform-anahtar');
  const { rebuildCloudAdapters } = await import('../server/delivery/registry');
  const { updateSettings } = await import('../server/lib/settings');
  const { db, schema } = await import('../server/db/client');
  const { panelSinamaTuru } = await import('../server/sync/platform-sinama');
  platform = undefined;
  panelStatus = 200;
  panelOffline = false;
  ty = 'ok';
  ys = 'ok';
  release = null;
  await panelSinamaTuru();
  saveCloudKeys({ values: opts.uzaktan ?? {}, at: opts.uzaktan ? Date.now() : null, sube: opts.uzaktan ? 'MARINA' : null, panel: null });
  rebuildCloudAdapters();
  updateSettings({ platforms: null } as never);
  db.delete(schema.syncState).where(eq(schema.syncState.key, 'platform.panel')).run();
  asked.length = 0;
  askedHeaders.length = 0;
  tyCalls.length = 0;
  ysCalls.length = 0;
  ysKayit.length = 0;
}
beforeEach(() => reset());

/** Bir bağlantı turu: soru, ardından sınama (zamanlayıcının yaptığı; burada sınama beklenir) */
async function tick() {
  const { pullConnections } = await import('../server/sync/baglanti-dagitim');
  const { panelSinamaTuru } = await import('../server/sync/platform-sinama');
  await pullConnections();
  await panelSinamaTuru();
}
const modeOf = async (p: 'trendyol' | 'yemeksepeti'): Promise<PlatformMode> => (await import('../server/delivery/service')).platformSettings()[p].mode;
async function setMode(p: 'trendyol' | 'yemeksepeti', mode: PlatformMode) {
  const { platformSettings } = await import('../server/delivery/service');
  const { updateSettings } = await import('../server/lib/settings');
  const all = platformSettings();
  updateSettings({ platforms: { ...all, [p]: { ...all[p], mode } } });
}
const view = async () => (await import('../server/sync/platform-sinama')).panelGorunumu();
const rapor = async () => (await import('../server/sync/platform-sinama')).panelRaporu();
async function audits(action?: string) {
  const { db, schema } = await import('../server/db/client');
  return db
    .select()
    .from(schema.auditLog)
    .all()
    .filter((a) => !action || a.action === action);
}
const fromPanel = (anahtarlar: Record<string, string>, extra: Record<string, unknown> = { otomatik: true }, surum = SURUM) => ({ sube: 'marina', surum, anahtarlar, ...extra });

describe('panelden gelen değerler: uygulama ve öncelik', () => {
  it('panelde değeri olan platform bütünüyle panelden gelir, öteki AsilPOS Uzaktan’dan; kaynak görünür, değer görünmez', async () => {
    await reset({ uzaktan: { TRENDYOL_SUPPLIER_ID: '111111', TRENDYOL_API_KEY: UZAK_KEY, TRENDYOL_API_SECRET: UZAK_SECRET, TRENDYOL_EXECUTOR_EMAIL: 'uzak@example.com', YEMEKSEPETI_REMOTE_ID: 'uzak-remote' } });
    const { applyPanelKeys } = await import('../server/sync/platform-anahtar');
    const { activeCloudEntries, platformVars } = await import('../server/lib/platform-anahtar');
    const { connectionView } = await import('../server/lib/ayar-dosyasi');
    const before = (await audits('ayar.platform-anahtar')).length;
    expect(applyPanelKeys(fromPanel(TY))).toEqual({ changed: ['trendyol'] });
    const e = activeCloudEntries();
    expect(e.TRENDYOL_API_KEY).toEqual({ value: TY_KEY, kaynak: 'panel' });
    // Panelde olmayan alan Uzaktan'dan karışmaz (anahtar ile e-posta iki ayrı kaynaktan gelmesin)
    expect(e.TRENDYOL_EXECUTOR_EMAIL).toBeUndefined();
    expect(e.YEMEKSEPETI_REMOTE_ID).toEqual({ value: 'uzak-remote', kaynak: 'bulut' });
    expect(platformVars().TRENDYOL_API_SECRET).toBe(TY_SECRET);
    const fields = connectionView().groups.find((g) => g.id === 'trendyol')!.fields;
    expect(fields.find((f) => f.key === 'TRENDYOL_API_KEY')).toEqual({ key: 'TRENDYOL_API_KEY', set: true, value: null, source: 'panel' });
    expect(connectionView().bulut.panelAt).toEqual(expect.any(Number));
    const rows = (await audits('ayar.platform-anahtar')).slice(before);
    expect(rows.map((r) => r.message)).toEqual(['Trendyol anahtarları Asil yönetim panelinden güncellendi']);
    expect(rows[0]!.data).toEqual({ keys: ['TRENDYOL_SUPPLIER_ID', 'TRENDYOL_API_KEY', 'TRENDYOL_API_SECRET', 'TRENDYOL_EXECUTOR_EMAIL'], kaynak: 'Asil yönetim paneli' });
    // Aynı yanıt: yeniden kurulum ve yeni satır yok
    expect(applyPanelKeys(fromPanel(TY))).toEqual({ changed: [] });
    expect(await audits('ayar.platform-anahtar')).toHaveLength(before + 1);
  });

  it('başka şubenin değerleri ve bozuk biçim uygulanmaz (eldeki değerler kalır)', async () => {
    const { applyPanelKeys } = await import('../server/sync/platform-anahtar');
    const { activeCloudKeys, cloudKeys } = await import('../server/lib/platform-anahtar');
    expect(applyPanelKeys({ sube: 'tuzla', surum: SURUM, anahtarlar: { ...TY, TRENDYOL_API_KEY: TUZLA_KEY }, otomatik: true })).toEqual({ skipped: 'şube uyuşmuyor' });
    expect(activeCloudKeys()).toEqual({});
    expect(cloudKeys().panel ?? null).toBeNull();
    for (const bad of ['metin', 42, { sube: 'marina', surum: 'KISA', anahtarlar: TY }, { sube: 'marina', surum: SURUM }, { sube: 'marina', surum: SURUM, anahtarlar: 'x' }]) {
      expect(applyPanelKeys(bad)).toEqual({ skipped: 'biçim' });
    }
    expect(activeCloudKeys()).toEqual({});
    // Başka şubenin yanıtı sınama da başlatmaz, modu da değiştirmez
    platform = { sube: 'tuzla', surum: SURUM, anahtarlar: { ...TY, TRENDYOL_API_KEY: TUZLA_KEY }, otomatik: true };
    await tick();
    expect(tyCalls).toHaveLength(0);
    expect(await modeOf('trendyol')).toBe('kapali');
    expect(await rapor()).toEqual({});
  });
});

describe('parmak izi', () => {
  it('değer taşımaz, aynı değerde aynı, değişen değerde farklı; tuzu yalnız yerel dosyada', async () => {
    const { applyPanelKeys } = await import('../server/sync/platform-anahtar');
    const { panelParmakIzleri, forgetCloudKeys } = await import('../server/lib/platform-anahtar');
    const { db, schema } = await import('../server/db/client');
    applyPanelKeys(fromPanel(TY));
    const first = panelParmakIzleri();
    expect(Object.keys(first)).toEqual(['trendyol']);
    expect(first.trendyol).toMatch(/^[0-9a-f]{16}$/);
    expect(panelParmakIzleri()).toEqual(first);
    // Tuzsuz düz özet değil: veritabanını gören kişi değeri sınayarak bulamaz
    const plain = createHash('sha256').update(['MARINA', 'trendyol', ...Object.entries(TY).map(([k, v]) => `${k}=${v}`)].join('\n')).digest('hex');
    expect(plain.startsWith(first.trendyol!)).toBe(false);
    const file = JSON.parse(readFileSync(join(dataDir, 'platform-anahtarlari.json'), 'utf8')) as { tuz?: string };
    expect(file.tuz).toMatch(/^[0-9a-f]{32}$/);
    platform = fromPanel(TY);
    await tick();
    const stored = JSON.stringify(db.select().from(schema.syncState).all());
    expect(stored).toContain(first.trendyol!);
    expect(stored).not.toContain(file.tuz!);
    // Yeniden açılışta (bellek boş) dosyadaki tuzla aynı parmak izi: sınama yeniden başlamaz
    forgetCloudKeys();
    expect(panelParmakIzleri()).toEqual(first);
    // Tek değer değişti: yalnız o platformun parmak izi değişir
    applyPanelKeys(fromPanel({ ...TY, ...YS }, { otomatik: true }, SURUM_2));
    const both = panelParmakIzleri();
    expect(both.trendyol).toBe(first.trendyol);
    applyPanelKeys(fromPanel({ ...TY, TRENDYOL_API_KEY: TY_KEY_2, ...YS }, { otomatik: true }, SURUM));
    expect(panelParmakIzleri().trendyol).not.toBe(first.trendyol);
    expect(panelParmakIzleri().yemeksepeti).toBe(both.yemeksepeti);
  });
});

describe('bağlantı sınaması ve kendiliğinden açma', () => {
  it('değer ilk kez gelince tek ve yan etkisiz istek; geçince platform kendiliğinden Canlı, denetimde değersiz satır, olay', async () => {
    const { db, schema } = await import('../server/db/client');
    platform = fromPanel(TY);
    const eventsBefore = events.length;
    await tick();
    // Tek istek: yoklamanın ilk isteği (yeni paketlerin listesi, ilk sayfa), yalnız okuma
    expect(tyCalls).toHaveLength(1);
    const call = tyCalls[0]!;
    expect(call.method).toBe('GET');
    expect(call.url.pathname).toBe('/integrator/order/meal/suppliers/6734843/packages');
    expect(call.url.searchParams.get('packageStatuses')).toBe('Created');
    expect(call.url.searchParams.get('page')).toBe('0');
    expect(call.auth).toBe(`Basic ${btoa(`${TY_KEY}:${TY_SECRET}`)}`);
    // Dönen paket kasaya yazılmaz (sipariş kaydı açılmaz); onu yoklama alır
    expect(db.select().from(schema.platformOrders).all()).toHaveLength(0);

    expect(await modeOf('trendyol')).toBe('canli');
    expect(await modeOf('yemeksepeti')).toBe('kapali');
    const row = (await audits('platform.settings')).at(-1)!;
    expect(row.message).toBe('Trendyol Go kendiliğinden açıldı: Asil yönetim panelinden anahtar geldi, bağlantı sınandı');
    expect(row).toMatchObject({ severity: 'uyari', userId: null, entity: 'platform', entityId: 'trendyol' });
    expect(row.data).toEqual({ kaynak: 'Asil yönetim paneli', mode: { from: 'kapali', to: 'canli' } });
    expect((await audits('ayar.platform-sinama')).at(-1)!.message).toBe('Trendyol Go bağlantısı sınandı: platform bilgileri kabul etti');
    const fresh = events.slice(eventsBefore);
    expect(fresh.some((e) => e.topic === 'settings' && e.kind === 'platform.settings')).toBe(true);
    expect(fresh.some((e) => e.topic === 'delivery' && e.kind === 'platform.live')).toBe(true);
    expect(fresh.some((e) => e.topic === 'alerts' && e.message?.includes('kendiliğinden açıldı'))).toBe(true);
    expect((await view()).platformlar).toEqual({ trendyol: { mod: 'canli', sonuc: 'ok', at: expect.any(Number) } });

    // Sonraki sorular: değer aynı, yeniden sınanmaz; rapor sorguda gider
    await tick();
    await tick();
    expect(tyCalls).toHaveLength(1);
    expect(asked.at(-1)!.searchParams.get('psurum')).toBe(SURUM);
    expect(asked.at(-1)!.searchParams.get('pdurum')).toBe('trendyol:canli:ok');
    // İlk soruda (değer daha gelmemişti) rapor yoktu
    expect(asked[0]!.searchParams.has('psurum')).toBe(false);
    expect(asked[0]!.searchParams.has('pdurum')).toBe(false);
  });

  it('elle kapatılan platform aynı değerlerle yeniden açılmaz (rapor: elle); elle açılır; değer değişince yeniden denenir', async () => {
    const opened = async () => (await audits('platform.settings')).filter((r) => r.message.includes('kendiliğinden açıldı')).length;
    const openedBefore = await opened();
    platform = fromPanel(TY);
    await tick();
    expect(await modeOf('trendyol')).toBe('canli');
    // Sahip kasada kapatır: kapatmak her zaman mümkün
    expect((await h.call('patron', 'PUT', '/platforms/trendyol', { mode: 'kapali' })).status).toBe(200);
    await tick();
    await tick();
    expect(await modeOf('trendyol')).toBe('kapali');
    expect(tyCalls).toHaveLength(1);
    expect((await rapor()).pdurum).toBe('trendyol:kapali:elle');
    expect((await view()).platformlar.trendyol).toMatchObject({ mod: 'kapali', sonuc: 'elle' });
    // "Panelden şimdi al" yeniden sınar ama açmaz
    const { panelSinamaTuru } = await import('../server/sync/platform-sinama');
    await panelSinamaTuru({ zorla: true });
    expect(tyCalls).toHaveLength(2);
    expect(await modeOf('trendyol')).toBe('kapali');
    // Kasada elle açmak serbest
    expect((await h.call('patron', 'PUT', '/platforms/trendyol', { mode: 'canli' })).status).toBe(200);
    await tick();
    expect((await rapor()).pdurum).toBe('trendyol:canli:ok');

    // Yeniden kapatıldı; panelde değer değişti (yeni parmak izi): yeni deneme, yeni anahtarla sınanır ve açılır
    await h.call('patron', 'PUT', '/platforms/trendyol', { mode: 'kapali' });
    platform = fromPanel({ ...TY, TRENDYOL_API_KEY: TY_KEY_2 }, { otomatik: true }, SURUM_2);
    await tick();
    expect(tyCalls).toHaveLength(3);
    expect(tyCalls[2]!.auth).toBe(`Basic ${btoa(`${TY_KEY_2}:${TY_SECRET}`)}`);
    expect(await modeOf('trendyol')).toBe('canli');
    // İki kez kendiliğinden açıldı (ilk geliş ve değişen değer); aradaki açılış elleydi
    expect(await opened()).toBe(openedBefore + 2);
  });

  it.each([
    [401, 'yetki'],
    [403, 'yetki'],
    [400, 'hata'],
    [404, 'hata'],
  ] as const)('platform %s dönerse mod değişmez, sonuç %s; yeni değer gelene dek yeniden denenmez', async (status, sonuc) => {
    ty = status;
    platform = fromPanel(TY);
    await tick();
    expect(tyCalls).toHaveLength(1);
    expect(await modeOf('trendyol')).toBe('kapali');
    expect((await view()).platformlar.trendyol).toMatchObject({ mod: 'kapali', sonuc });
    await tick();
    await tick();
    expect(tyCalls).toHaveLength(1);
    expect(asked.at(-1)!.searchParams.get('pdurum')).toBe(`trendyol:kapali:${sonuc}`);
    // Sahibin düzeltmesi gereken sonuç denetimde uyarı; platformun hata metni (değer taşıyabilir) hiçbir yerde yok
    const row = (await audits('ayar.platform-sinama')).at(-1)!;
    expect(row.severity).toBe('uyari');
    expect(row.data).toEqual({ sonuc, kaynak: 'Asil yönetim paneli' });
    expect(row.message).not.toContain('platform dedi ki');
    // Platform düzeldi ama değer aynı: kendiliğinden denenmez; "Panelden şimdi al" dener ve açar
    ty = 'ok';
    await tick();
    expect(await modeOf('trendyol')).toBe('kapali');
    const { panelSinamaTuru } = await import('../server/sync/platform-sinama');
    await panelSinamaTuru({ zorla: true });
    expect(await modeOf('trendyol')).toBe('canli');
  });

  it.each([['ag'], ['zaman-asimi'], [503], [429], ['bicim']] as const)('platforma ulaşılamazsa (%s) sonuç ag: her bağlantı turunda yeniden denenir, düzelince açılır', async (mode) => {
    ty = mode;
    platform = fromPanel(TY);
    await tick();
    expect(await modeOf('trendyol')).toBe('kapali');
    expect((await view()).platformlar.trendyol).toMatchObject({ sonuc: 'ag' });
    await tick();
    expect(tyCalls).toHaveLength(2);
    expect(asked.at(-1)!.searchParams.get('pdurum')).toBe('trendyol:kapali:ag');
    // Aynı sonuç yeniden yazılınca denetim kaydı çoğalmaz (10 dakikada bir satır olmasın)
    expect((await audits('ayar.platform-sinama')).filter((r) => r.message.includes('ulaşılamadı')).length).toBeGreaterThan(0);
    const n = (await audits('ayar.platform-sinama')).length;
    await tick();
    expect(await audits('ayar.platform-sinama')).toHaveLength(n);
    ty = 'ok';
    await tick();
    expect(tyCalls).toHaveLength(4);
    expect(await modeOf('trendyol')).toBe('canli');
  });

  it('zorunlu alan eksikse istek atılmaz, sonuç eksik; eksik tamamlanınca sınanır ve açılır', async () => {
    const { TRENDYOL_API_SECRET: _, ...eksik } = TY;
    platform = fromPanel(eksik);
    await tick();
    await tick();
    expect(tyCalls).toHaveLength(0);
    expect(await modeOf('trendyol')).toBe('kapali');
    expect((await rapor()).pdurum).toBe('trendyol:kapali:eksik');
    platform = fromPanel(TY, { otomatik: true }, SURUM_2);
    await tick();
    expect(tyCalls).toHaveLength(1);
    expect(await modeOf('trendyol')).toBe('canli');
  });

  it('otomatik=false ya da alan yoksa (eski panel) sınanır ve raporlanır, mod değişmez; işaret sonradan açılsa da aynı değerlerle açılmaz', async () => {
    for (const extra of [{ otomatik: false }, {}, { otomatik: 'true' }, { otomatik: 1 }]) {
      await reset();
      platform = fromPanel(TY, extra);
      await tick();
      expect(tyCalls).toHaveLength(1);
      expect(await modeOf('trendyol')).toBe('kapali');
      expect((await view()).otomatik).toBe(false);
      expect((await rapor()).pdurum).toBe('trendyol:kapali:ok');
    }
    platform = fromPanel(TY, { otomatik: true });
    await tick();
    await tick();
    expect((await view()).otomatik).toBe(true);
    expect(await modeOf('trendyol')).toBe('kapali');
    expect((await rapor()).pdurum).toBe('trendyol:kapali:ok');
    // Değer değişince yeni deneme: şimdi açılır
    platform = fromPanel({ ...TY, TRENDYOL_API_KEY: TY_KEY_2 }, { otomatik: true }, SURUM_2);
    await tick();
    expect(await modeOf('trendyol')).toBe('canli');
  });

  it('Deneme modundaki platformun modu değişmez; sonra Kapalı yapılsa da kendiliğinden açılmaz', async () => {
    await setMode('trendyol', 'deneme');
    platform = fromPanel(TY);
    await tick();
    expect(tyCalls).toHaveLength(1);
    expect(await modeOf('trendyol')).toBe('deneme');
    expect((await rapor()).pdurum).toBe('trendyol:deneme:ok');
    await setMode('trendyol', 'kapali');
    await tick();
    expect(await modeOf('trendyol')).toBe('kapali');
    // Hiç Canlı olmadı: "elle kapatıldı" değil, sınaması geçmiş kapalı platform
    expect((await rapor()).pdurum).toBe('trendyol:kapali:ok');
  });

  it('zaten Canlı olan platform yalnız sınanır ve raporlanır; sonra elle kapatılırsa yeniden açılmaz', async () => {
    await reset({ uzaktan: { TRENDYOL_SUPPLIER_ID: '111111', TRENDYOL_API_KEY: UZAK_KEY, TRENDYOL_API_SECRET: UZAK_SECRET } });
    expect((await h.call('patron', 'PUT', '/platforms/trendyol', { mode: 'canli' })).status).toBe(200);
    const opened = (await audits('platform.settings')).filter((r) => r.message.includes('kendiliğinden')).length;
    platform = fromPanel(TY);
    await tick();
    expect(tyCalls).toHaveLength(1);
    expect(await modeOf('trendyol')).toBe('canli');
    expect((await audits('platform.settings')).filter((r) => r.message.includes('kendiliğinden'))).toHaveLength(opened);
    expect((await rapor()).pdurum).toBe('trendyol:canli:ok');
    await h.call('patron', 'PUT', '/platforms/trendyol', { mode: 'kapali' });
    await tick();
    expect(await modeOf('trendyol')).toBe('kapali');
    expect((await rapor()).pdurum).toBe('trendyol:kapali:elle');
  });

  it('sınama sürerken değer değişirse eski sonuç yazılmaz: yeni değer kendi sınamasıyla açılır', async () => {
    const { applyPanelKeys } = await import('../server/sync/platform-anahtar');
    const { panelSinamaTuru } = await import('../server/sync/platform-sinama');
    applyPanelKeys(fromPanel(TY));
    ty = 'bekle';
    const running = panelSinamaTuru();
    await vi.waitFor(() => expect(release).not.toBeNull());
    applyPanelKeys(fromPanel({ ...TY, TRENDYOL_API_KEY: TY_KEY_2 }, { otomatik: true }, SURUM_2));
    ty = 401;
    release!();
    await running;
    // Eski değerlerin "ok"u yazılmadı, platform açılmadı
    expect(await modeOf('trendyol')).toBe('kapali');
    expect((await view()).platformlar.trendyol).toMatchObject({ sonuc: 'bekliyor' });
    await panelSinamaTuru();
    expect((await view()).platformlar.trendyol).toMatchObject({ sonuc: 'yetki' });
    expect(await modeOf('trendyol')).toBe('kapali');
  });
});

describe('Yemeksepeti', () => {
  it('sınama Uzaktan üzerinden: POS kimliği kaydedilir, entegratörün girişi Uzaktan’da sınanır; middleware’e, aktarıcıya ve sipariş uçlarına gidilmez; geçince açılır', async () => {
    const { env } = await import('../server/env');
    Object.assign(env, { cloudUrl: UZAK, cloudSecret: 'k'.repeat(40) });
    try {
      // Eski panel entegratör bilgilerini de gönderse kasa onları kullanmaz (fakeFetch MW'ye giden isteği düşürür)
      platform = fromPanel({ ...TY, ...YS, ...YS_ESKI });
      ys = 401;
      await tick();
      expect(ysKayit).toEqual([{ remoteId: YS_REMOTE, kod: 'a83x' }]);
      expect(ysCalls).toHaveLength(1);
      expect(ysCalls[0]!.method).toBe('POST');
      expect(ysCalls[0]!.url.pathname).toBe('/api/yemeksepeti/mw/sina');
      expect(ysCalls[0]!.url.searchParams.get('restoran')).toBe(YS_REMOTE);
      expect(await modeOf('trendyol')).toBe('canli');
      expect(await modeOf('yemeksepeti')).toBe('kapali');
      const r = await rapor();
      expect(r.pdurum).toBe('trendyol:canli:ok,yemeksepeti:kapali:yetki');
      // Sözleşmenin deseni: her öğe sabit kodlardan, en çok 200 karakter, sürüm 16 onaltılık
      expect(r.pdurum!.length).toBeLessThanOrEqual(200);
      for (const item of r.pdurum!.split(',')) expect(item).toMatch(PDURUM_OGESI);
      expect(r.psurum).toMatch(PANEL_SURUMU);
      // Değer değişti (restoran kodu): yeniden sınanır ve açılır
      ys = 'ok';
      platform = fromPanel({ ...TY, ...YS, YEMEKSEPETI_RESTORAN_KODU: 'b99y' }, { otomatik: true }, SURUM_2);
      await tick();
      expect(ysCalls).toHaveLength(2);
      expect(tyCalls).toHaveLength(1);
      expect(await modeOf('yemeksepeti')).toBe('canli');
      expect((await rapor()).pdurum).toBe('trendyol:canli:ok,yemeksepeti:canli:ok');
    } finally {
      Object.assign(env, { cloudUrl: '', cloudSecret: '' });
    }
  });

  it("entegratör bilgileri Uzaktan'da yoksa sonuç merkez: her turda yeniden sınanır, bilgiler girilince sahip bir şey yapmadan açılır", async () => {
    const { env } = await import('../server/env');
    Object.assign(env, { cloudUrl: UZAK, cloudSecret: 'k'.repeat(40) });
    try {
      ys = 'merkez';
      platform = fromPanel(YS, { otomatik: true });
      await tick();
      expect((await rapor()).pdurum).toBe('yemeksepeti:kapali:merkez');
      expect(panelDurumMetni('yemeksepeti', 'kapali', 'merkez').metin).toContain('AsilPOS Uzaktan');
      await tick();
      expect(ysCalls).toHaveLength(2);
      ys = 'ok';
      await tick();
      expect(await modeOf('yemeksepeti')).toBe('canli');
      expect((await rapor()).pdurum).toBe('yemeksepeti:canli:ok');
    } finally {
      Object.assign(env, { cloudUrl: '', cloudSecret: '' });
    }
  });

  it('AsilPOS Uzaktan kurulu değilse bağlantı tanımlı sayılmaz: istek atılmaz, sonuç eksik', async () => {
    platform = fromPanel(YS);
    await tick();
    expect(ysCalls).toHaveLength(0);
    expect(await modeOf('yemeksepeti')).toBe('kapali');
    expect((await rapor()).pdurum).toBe('yemeksepeti:kapali:eksik');
    expect(panelDurumMetni('yemeksepeti', 'kapali', 'eksik').metin).toContain('AsilPOS Uzaktan');
  });
});

describe('panelden silinince', () => {
  it('bağlantı tanımsız kalırsa Canlı platform Kapalı olur, rapor kesilir; değer yeniden gelince ilk kez gelmiş sayılır', async () => {
    platform = fromPanel(TY);
    await tick();
    expect(await modeOf('trendyol')).toBe('canli');
    platform = undefined;
    await tick();
    expect(await modeOf('trendyol')).toBe('kapali');
    const row = (await audits('platform.settings')).at(-1)!;
    expect(row.message).toBe('Trendyol Go kendiliğinden kapatıldı: anahtarlar Asil yönetim panelinden silindi');
    expect(row.data).toEqual({ kaynak: 'Asil yönetim paneli', mode: { from: 'canli', to: 'kapali' } });
    expect((await audits('ayar.platform-anahtar')).at(-1)!.message).toBe('Trendyol anahtarları Asil yönetim panelinden kaldırıldı');
    expect((await view()).platformlar).toEqual({});
    await tick();
    expect(asked.at(-1)!.searchParams.has('psurum')).toBe(false);
    expect(asked.at(-1)!.searchParams.has('pdurum')).toBe(false);
    // Aynı değerler yeniden girildi: yeniden sınanır ve açılır
    platform = fromPanel(TY);
    await tick();
    expect(tyCalls).toHaveLength(2);
    expect(await modeOf('trendyol')).toBe('canli');
  });

  it('AsilPOS Uzaktan’da değer varsa ona dönülür, platform açık kalır; yalnız silinen platform etkilenir', async () => {
    const { env } = await import('../server/env');
    Object.assign(env, { cloudUrl: UZAK, cloudSecret: 'k'.repeat(40) });
    try {
      await reset({ uzaktan: { TRENDYOL_SUPPLIER_ID: '111111', TRENDYOL_API_KEY: UZAK_KEY, TRENDYOL_API_SECRET: UZAK_SECRET } });
      platform = fromPanel({ ...TY, ...YS });
      await tick();
      expect(await modeOf('trendyol')).toBe('canli');
      expect(await modeOf('yemeksepeti')).toBe('canli');
      // Panelden yalnız Trendyol silindi: Uzaktan'daki değerlerle bağlantı tanımlı, platform açık kalır
      platform = fromPanel(YS, { otomatik: true }, SURUM_2);
      await tick();
      const { activeCloudEntries } = await import('../server/lib/platform-anahtar');
      expect(activeCloudEntries().TRENDYOL_API_KEY).toEqual({ value: UZAK_KEY, kaynak: 'bulut' });
      expect(await modeOf('trendyol')).toBe('canli');
      expect(await modeOf('yemeksepeti')).toBe('canli');
      expect((await audits('ayar.platform-anahtar')).at(-1)!.message).toBe('Trendyol anahtarları Asil yönetim panelinden kaldırıldı; AsilPOS Uzaktan’daki değerler kullanılıyor');
      // Rapor yalnız değerleri panelden gelen platformu sayar
      expect((await rapor()).pdurum).toBe('yemeksepeti:canli:ok');
      // Yemeksepeti de silindi: onda başka değer yok, kapanır
      platform = undefined;
      await tick();
      expect(await modeOf('yemeksepeti')).toBe('kapali');
      expect(await modeOf('trendyol')).toBe('canli');
    } finally {
      Object.assign(env, { cloudUrl: '', cloudSecret: '' });
    }
  });
});

describe('eski sürümlerle uyum', () => {
  it('eski panel (platform bölümü yok): sorguya yeni alan girmez, sınama ve mod değişimi olmaz', async () => {
    await tick();
    await tick();
    expect(asked).toHaveLength(2);
    for (const u of asked) expect([...u.searchParams.keys()].filter((k) => k !== 'ksurum' && k !== 'kbuild')).toEqual(['sube']);
    expect(tyCalls).toHaveLength(0);
    expect(ysCalls).toHaveLength(0);
    expect(await modeOf('trendyol')).toBe('kapali');
    expect(await view()).toEqual({ bagli: true, otomatik: false, platformlar: {} });
  });

  it('eski kasanın okuduğu alanlar aynı: platform bölümü bağlantı farkını değiştirmez; imza gönderilen adresin tamamını kapsar', async () => {
    const { dagitimFarki } = await import('../server/sync/baglanti-dagitim');
    const { canonicalString } = await import('../server/lib/signature');
    const base = { ok: true, surum: 'abcdef0123456789', baglanti: {} };
    expect(dagitimFarki({ ...base, platform: fromPanel(TY) }, {})).toEqual(dagitimFarki(base, {}));
    platform = fromPanel(TY);
    await tick();
    await tick();
    const url = asked.at(-1)!;
    // Kasa imzayı yeni alanlarla birlikte atar: panel sorgunun tamamını doğrular, bilmediği alanı okumaz
    const canon = canonicalString({ timestamp: 1, method: 'GET', url, body: '' });
    expect(canon).toContain('pdurum=trendyol%3Acanli%3Aok');
    expect(canon).toContain(`psurum=${SURUM}`);
  });

  it('panel imzayı yeni alanlarla doğrular: gönderilen adres panelin kuralıyla (ladmin src/lib/karaoke/signature.ts) yeniden kurulunca imza tutar', async () => {
    platform = fromPanel(TY);
    await tick();
    await tick();
    const i = asked.length - 1;
    expect(asked[i]!.searchParams.get('pdurum')).toBe('trendyol:canli:ok');
    // Panelin tarafı: isteğin adresi metinden yeniden okunur (Next `request.url`), sorgu anahtar ve değere göre sıralanıp
    // kodlanır, boş gövdenin özeti eklenir; kasanın kodu kullanılmaz
    const url = new URL(asked[i]!.href);
    const ts = askedHeaders[i]!.get('x-laf-timestamp')!;
    const query = [...url.searchParams.entries()]
      .sort(([ak, av], [bk, bv]) => (ak < bk ? -1 : ak > bk ? 1 : av < bv ? -1 : av > bv ? 1 : 0))
      .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
      .join('&');
    const canon = [ts, 'GET', url.pathname, query, createHash('sha256').update('', 'utf8').digest('hex')].join('\n');
    expect(askedHeaders[i]!.get('x-laf-signature')).toBe(`v1=${createHmac('sha256', TOKEN).update(canon).digest('hex')}`);
    // Sorgunun bir harfi değişse imza tutmaz (panel 401 döner): rapor imzanın içinde
    const forged = new URL(url);
    forged.searchParams.set('pdurum', 'trendyol:canli:elle');
    const forgedQuery = [...forged.searchParams.entries()]
      .sort(([ak], [bk]) => (ak < bk ? -1 : ak > bk ? 1 : 0))
      .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
      .join('&');
    const forgedCanon = [ts, 'GET', forged.pathname, forgedQuery, createHash('sha256').update('', 'utf8').digest('hex')].join('\n');
    expect(askedHeaders[i]!.get('x-laf-signature')).not.toBe(`v1=${createHmac('sha256', TOKEN).update(forgedCanon).digest('hex')}`);
  });
});

describe('panelde değer yokken sıfır etki', () => {
  it('canlıdaki kasa güncelleyince (Uzaktan’dan Canlı, Deneme) hiçbir mod değişmez; platforma istek, denetim satırı, yeni sorgu alanı yok', async () => {
    const { env } = await import('../server/env');
    const { db, schema } = await import('../server/db/client');
    const { connectionsTick } = await import('../server/sync/baglanti-dagitim');
    const { panelSinamaTuru } = await import('../server/sync/platform-sinama');
    const { activeCloudEntries } = await import('../server/lib/platform-anahtar');
    Object.assign(env, { cloudUrl: UZAK, cloudSecret: 'k'.repeat(40) });
    try {
      // Bugünkü canlı kasa: Trendyol Go AsilPOS Uzaktan'daki değerlerle Canlı, Yemeksepeti Deneme; panel bölümü göndermiyor
      await reset({ uzaktan: { TRENDYOL_SUPPLIER_ID: '111111', TRENDYOL_API_KEY: UZAK_KEY, TRENDYOL_API_SECRET: UZAK_SECRET } });
      expect((await h.call('patron', 'PUT', '/platforms/trendyol', { mode: 'canli' })).status).toBe(200);
      await setMode('yemeksepeti', 'deneme');
      const auditsBefore = (await audits()).length;
      const eventsBefore = events.length;
      // Güncellemeden sonraki turlar: geçerli yanıt, 5xx, ulaşılamayan panel, zorla sınama turu
      await tick();
      await connectionsTick();
      await panelSinamaTuru();
      panelStatus = 503;
      await connectionsTick();
      panelStatus = 200;
      panelOffline = true;
      await connectionsTick();
      panelOffline = false;
      await panelSinamaTuru({ zorla: true });
      await tick();
      expect(await modeOf('trendyol')).toBe('canli');
      expect(await modeOf('yemeksepeti')).toBe('deneme');
      expect(tyCalls).toHaveLength(0);
      expect(ysCalls).toHaveLength(0);
      expect(await audits()).toHaveLength(auditsBefore);
      expect(events.slice(eventsBefore).filter((e) => e.kind === 'platform.settings' || e.kind === 'ayar.platform-anahtar')).toEqual([]);
      for (const u of asked) expect([...u.searchParams.keys()].filter((k) => k !== 'ksurum' && k !== 'kbuild')).toEqual(['sube']);
      expect(db.select().from(schema.syncState).where(eq(schema.syncState.key, 'platform.panel')).get()).toBeUndefined();
      expect(activeCloudEntries().TRENDYOL_API_KEY).toEqual({ value: UZAK_KEY, kaynak: 'bulut' });
      expect((await view()).platformlar).toEqual({});
    } finally {
      Object.assign(env, { cloudUrl: '', cloudSecret: '' });
    }
  });
});

describe('satış ve gün sonu etkilenmez', () => {
  it('kasa internetsizken ya da panel 5xx verirken bağlantı turu hata fırlatmaz; ulaşılamayan platform panel kapalıyken de yeniden denenir', async () => {
    const { connectionsTick } = await import('../server/sync/baglanti-dagitim');
    const { panelSinamaTuru } = await import('../server/sync/platform-sinama');
    ty = 'ag';
    platform = fromPanel(TY);
    await tick();
    expect((await view()).platformlar.trendyol).toMatchObject({ sonuc: 'ag' });
    panelOffline = true;
    await expect(connectionsTick()).resolves.toBeUndefined();
    await panelSinamaTuru();
    panelOffline = false;
    panelStatus = 503;
    await expect(connectionsTick()).resolves.toBeUndefined();
    await panelSinamaTuru();
    // Değerler kasada: panel yanıt vermese de platform yeniden denendi, eldeki değerler kaldı
    expect(tyCalls.length).toBeGreaterThanOrEqual(3);
    const { activeCloudEntries } = await import('../server/lib/platform-anahtar');
    expect(activeCloudEntries().TRENDYOL_API_KEY).toEqual({ value: TY_KEY, kaynak: 'panel' });
    expect(await modeOf('trendyol')).toBe('kapali');
  });

  it('yanıt vermeyen platform bağlantı turunu ve kasayı bekletmez: sınama arka planda sürer', async () => {
    const { connectionsTick } = await import('../server/sync/baglanti-dagitim');
    const { panelSinamaTuru } = await import('../server/sync/platform-sinama');
    ty = 'bekle';
    platform = fromPanel(TY);
    await connectionsTick();
    // Tur bitti, sınama hâlâ platformu bekliyor; kasa bu sırada çalışır
    await vi.waitFor(() => expect(release).not.toBeNull());
    expect((await view()).platformlar.trendyol).toMatchObject({ sonuc: 'bekliyor' });
    expect(await modeOf('trendyol')).toBe('kapali');
    expect((await h.call('kasa', 'GET', '/bootstrap')).status).toBe(200);
    expect((await h.call('patron', 'GET', '/platforms')).status).toBe(200);
    ty = 'ok';
    release!();
    await panelSinamaTuru();
    expect(await modeOf('trendyol')).toBe('canli');
  });

  it('sınamanın zaman aşımı kısa: bağdaştırıcıya 5 saniye verilir', async () => {
    const { SINAMA_ZAMAN_ASIMI_MS, platformuSina } = await import('../server/sync/platform-sinama');
    const { setAdapter, adapterFor, rebuildCloudAdapters } = await import('../server/delivery/registry');
    expect(SINAMA_ZAMAN_ASIMI_MS).toBeLessThanOrEqual(5000);
    let given: number | undefined;
    setAdapter('trendyol', { ...adapterFor('trendyol')!, configured: () => true, probe: async (ms) => void (given = ms) });
    try {
      expect(await platformuSina('trendyol')).toBe('ok');
      expect(given).toBe(SINAMA_ZAMAN_ASIMI_MS);
      // Beklenmeyen hata (bağdaştırıcının kendi hatası) kasayı düşürmez: sabit kod
      setAdapter('trendyol', { ...adapterFor('trendyol')!, probe: async () => Promise.reject(new Error(`iç hata ${TY_KEY}`)) });
      expect(await platformuSina('trendyol')).toBe('hata');
    } finally {
      rebuildCloudAdapters();
    }
  });
});

describe('Panelden şimdi al', () => {
  it('yalnız patron; bağlantı sorusunu hemen yapar, yeniden sınar, görünümü döner; en sık 30 saniyede bir', async () => {
    const { paneldenSimdiAl, PANELDEN_AL_ARALIK_MS } = await import('../server/sync/baglanti-dagitim');
    expect(PANELDEN_AL_ARALIK_MS).toBe(30_000);
    platform = fromPanel(TY);
    for (const who of ['kasa', 'garson', 'mudur']) {
      const r = await h.call<{ code?: string }>(who, 'POST', '/admin/baglanti/panelden-al');
      expect(r.status, who).toBe(403);
    }
    expect((await h.call('', 'POST', '/admin/baglanti/panelden-al')).status).toBe(401);
    expect(asked).toHaveLength(0);

    type Res = { panel: { bagli: boolean; otomatik: boolean; platformlar: Record<string, { mod: string; sonuc: string }> }; groups: unknown[]; error?: string; code?: string };
    const first = await h.call<Res>('patron', 'POST', '/admin/baglanti/panelden-al');
    expect(first.status).toBe(200);
    expect(asked).toHaveLength(1);
    expect(tyCalls).toHaveLength(1);
    // Sınama beklenir: yanıt sonucu ve açılan platformu gösterir
    expect(first.json.panel).toMatchObject({ bagli: true, otomatik: true, platformlar: { trendyol: { mod: 'canli', sonuc: 'ok' } } });
    expect(JSON.stringify(first.json)).not.toContain(TY_KEY);
    expect((await audits('senkron')).at(-1)!.message).toBe('Paket servis anahtarları Asil yönetim panelinden istendi (Panelden şimdi al)');

    // Hemen yeniden: 429, panele istek gitmez
    const again = await h.call<Res>('patron', 'POST', '/admin/baglanti/panelden-al');
    expect(again.status).toBe(429);
    expect(again.json.code).toBe('rate_limited');
    expect(asked).toHaveLength(1);

    // Sınır tam 30 saniye; dolunca yeniden alınır ve değer aynıyken de yeniden sınanır
    const t0 = Date.now() + 60_000;
    await paneldenSimdiAl({ now: t0 });
    await expect(paneldenSimdiAl({ now: t0 + PANELDEN_AL_ARALIK_MS - 1 })).rejects.toMatchObject({ status: 429 });
    await paneldenSimdiAl({ now: t0 + PANELDEN_AL_ARALIK_MS });
    expect(asked).toHaveLength(3);
    expect(tyCalls).toHaveLength(3);

    // Panel yanıt vermiyor ya da ulaşılamıyor: 502, değersiz ileti; başarısız deneme de sınıra sayılır
    panelStatus = 503;
    await expect(paneldenSimdiAl({ now: t0 + 100_000 })).rejects.toMatchObject({ status: 502, code: 'panel_yanit' });
    await expect(paneldenSimdiAl({ now: t0 + 100_001 })).rejects.toMatchObject({ status: 429 });
    panelOffline = true;
    await expect(paneldenSimdiAl({ now: t0 + 200_000 })).rejects.toMatchObject({ status: 502, code: 'panel_ulasilamadi' });
    // Yanıt süresi doldu: internet var, kullanıcı bağlantısını aramaya gönderilmez
    panelOffline = false;
    panelSustu = true;
    await expect(paneldenSimdiAl({ now: t0 + 300_000 })).rejects.toMatchObject({ status: 502, code: 'panel_yanit', message: 'Asil yönetim paneli yanıt vermedi; biraz sonra yeniden deneyin' });
    panelSustu = false;
    expect(await modeOf('trendyol')).toBe('canli');
  });

  it('kasa panele bağlı değilse 409; görünüm bağlı olmadığını söyler', async () => {
    const { paneldenSimdiAl } = await import('../server/sync/baglanti-dagitim');
    const { env } = await import('../server/env');
    env.lafmaliyetUrl = '';
    try {
      await expect(paneldenSimdiAl({ now: Date.now() + 900_000 })).rejects.toMatchObject({ status: 409, code: 'panel_bagli_degil' });
      expect((await view()).bagli).toBe(false);
      expect(asked).toHaveLength(0);
    } finally {
      env.lafmaliyetUrl = PANEL;
    }
  });
});

describe('kasada neden görünür', () => {
  it('Paket platformları ve Bağlantı bilgileri aynı sonucu verir; cümle sade ve değersiz', async () => {
    ty = 401;
    platform = fromPanel(TY);
    await tick();
    const platforms = await h.ok<{ panel: { platformlar: Record<string, unknown> } }>('garson', 'GET', '/platforms');
    const baglanti = await h.ok<{ panel: { platformlar: Record<string, unknown> }; bulut: { panelAt: number | null } }>('patron', 'GET', '/admin/baglanti');
    expect(platforms.panel.platformlar).toEqual({ trendyol: { mod: 'kapali', sonuc: 'yetki', at: expect.any(Number) } });
    expect(baglanti.panel).toEqual(platforms.panel);
    expect(baglanti.bulut.panelAt).toEqual(expect.any(Number));
    expect(panelDurumMetni('trendyol', 'kapali', 'yetki')).toEqual({ metin: 'Trendyol Go bu bilgileri kabul etmedi: Asil yönetim panelindeki değerleri kontrol edin', ton: 'hata' });
    expect(panelDurumMetni('trendyol', 'kapali', 'ag').metin).toBe('Trendyol Go’ya ulaşılamadı; 10 dakikada bir yeniden denenir');
    expect(panelDurumMetni('yemeksepeti', 'kapali', 'ag').metin).toBe('Yemeksepeti’ne ulaşılamadı; 10 dakikada bir yeniden denenir');
    expect(panelDurumMetni('trendyol', 'canli', 'ok')).toEqual({ metin: 'Bağlantı sınandı, platform açık', ton: 'iyi' });
    expect(panelDurumMetni('trendyol', 'kapali', 'elle').metin).toContain('kendiliğinden yeniden açılmaz');
    expect(panelDurumMetni('trendyol', 'kapali', 'ok', false).metin).toContain('kendiliğinden açma Asil yönetim panelinde kapalı');
    // Her sonuç ve mod için bir cümle var, başlık gibi noktasız
    for (const sonuc of ['ok', 'bekliyor', 'yetki', 'ag', 'eksik', 'hata', 'merkez', 'kayit', 'elle'] as const) {
      for (const mod of ['kapali', 'deneme', 'canli'] as const) {
        const { metin } = panelDurumMetni('trendyol', mod, sonuc);
        expect(metin.length).toBeGreaterThan(10);
        expect(metin.endsWith('.')).toBe(false);
      }
    }
  });
});

describe('değerler hiçbir yere sızmaz', () => {
  it('günlük, denetim kaydı, olaylar, veritabanı, panele giden sorgu ve arayüz yanıtları değer taşımaz', async () => {
    const { db, schema } = await import('../server/db/client');
    const { env } = await import('../server/env');
    Object.assign(env, { cloudUrl: UZAK, cloudSecret: 'k'.repeat(40) });
    try {
      // Bütün yollar bir kez daha: geliş, ret, hata, değişim, silinme
      ty = 401;
      ys = 502;
      platform = fromPanel({ ...TY, ...YS, ...YS_ESKI });
      await tick();
      ty = 'ok';
      ys = 'ok';
      platform = fromPanel({ ...TY, TRENDYOL_API_KEY: TY_KEY_2, ...YS }, { otomatik: true }, SURUM_2);
      await tick();
      await tick();
      const views = [await h.ok('patron', 'GET', '/admin/baglanti'), await h.ok('patron', 'GET', '/platforms'), await h.ok('patron', 'GET', '/admin/audit')];
      platform = undefined;
      await tick();
      const everything = {
        günlük: logs.join('\n'),
        denetim: JSON.stringify(db.select().from(schema.auditLog).all()),
        olaylar: JSON.stringify(events),
        durum: JSON.stringify(db.select().from(schema.syncState).all()),
        ayarlar: JSON.stringify(db.select().from(schema.settings).all()),
        sorgular: asked.map((u) => u.href).join('\n'),
        arayüz: JSON.stringify(views),
      };
      for (const [where, text] of Object.entries(everything)) for (const s of SECRETS) expect(text.includes(s), `${where}: ${s.slice(0, 12)}…`).toBe(false);
      // Sorguda yalnız bilinen alanlar ve sabit kodlar
      for (const u of asked) {
        for (const key of u.searchParams.keys()) expect(['sube', 'uygulanan', 'psurum', 'pdurum', 'ksurum', 'kbuild']).toContain(key);
        const pdurum = u.searchParams.get('pdurum');
        if (pdurum) for (const item of pdurum.split(',')) expect(item).toMatch(PDURUM_OGESI);
      }
    } finally {
      Object.assign(env, { cloudUrl: '', cloudSecret: '' });
    }
  });
});

describe('Getir anahtarları panelden ve Uzaktan’dan (PS2-Getir)', () => {
  const GT = { GETIR_APP_SECRET_KEY: GT_APP, GETIR_RESTAURANT_SECRET_KEY: GT_REST };
  async function getirli<T>(fn: () => Promise<T>): Promise<T> {
    const { env } = await import('../server/env');
    const once = { cloudUrl: env.cloudUrl, cloudSecret: env.cloudSecret, apiUrl: env.getir.apiUrl };
    Object.assign(env, { cloudUrl: UZAK, cloudSecret: 'u'.repeat(40) });
    env.getir.apiUrl = GT_API;
    gt = 'ok';
    gtCalls.length = 0;
    try {
      return await fn();
    } finally {
      Object.assign(env, { cloudUrl: once.cloudUrl, cloudSecret: once.cloudSecret });
      env.getir.apiUrl = once.apiUrl;
      const { saveCloudKeys } = await import('../server/lib/platform-anahtar');
      saveCloudKeys({ values: {}, at: null, sube: null, panel: null });
      (await import('../server/delivery/registry')).rebuildCloudAdapters();
    }
  }

  it('süzgeç: iki anahtar geçer; API adresi buluttan ve panelden gelmez (sırlar başka adrese gitmesin)', async () => {
    const { cleanCloudKeys, CLOUD_KEY_GROUPS } = await import('@shared/baglanti');
    expect(CLOUD_KEY_GROUPS.find((g) => g.id === 'getir')?.keys).toEqual(['GETIR_APP_SECRET_KEY', 'GETIR_RESTAURANT_SECRET_KEY']);
    expect(cleanCloudKeys({ ...GT, GETIR_API_URL: 'https://kotu.example' })).toEqual(GT);
    const { PDURUM_OGESI } = await import('@shared/platform-panel');
    expect(PDURUM_OGESI.test('getir:canli:ok')).toBe(true);
  });

  it('panelden gelen anahtarla bağdaştırıcı kurulur, giriş sınanır, platform kendiliğinden açılır; değer hiçbir yerde görünmez', async () => {
    await getirli(async () => {
      const { applyPanelKeys } = await import('../server/sync/platform-anahtar');
      const { adapterFor } = await import('../server/delivery/registry');
      const { panelSinamaTuru } = await import('../server/sync/platform-sinama');
      const { platformSettings } = await import('../server/delivery/service');
      expect(adapterFor('getir')?.configured()).toBe(false);
      const before = (await audits('ayar.platform-anahtar')).length;
      expect(applyPanelKeys(fromPanel(GT))).toEqual({ changed: ['getir'] });
      const a = adapterFor('getir');
      expect(a?.configured()).toBe(true);
      // Aynı anahtarla yeniden kurulmaz (akış durumu bellekte kalır)
      (await import('../server/delivery/registry')).rebuildCloudAdapters();
      expect(adapterFor('getir')).toBe(a);
      await panelSinamaTuru();
      // Sınama yalnız giriştir: sipariş okunmaz, aşama yazılmaz; giriş canlı adrese değil kasanın adresine
      expect(gtCalls.map((c) => `${c.method} ${c.path}`)).toEqual(['POST /auth/login']);
      expect(JSON.parse(gtCalls[0]!.body)).toEqual({ appSecretKey: GT_APP, restaurantSecretKey: GT_REST });
      expect(platformSettings().getir.mode).toBe('canli');
      expect((await view()).platformlar.getir).toMatchObject({ mod: 'canli', sonuc: 'ok' });
      expect((await rapor()).pdurum).toContain('getir:canli:ok');
      const rows = (await audits('ayar.platform-anahtar')).slice(before);
      expect(rows.map((r) => r.message)).toContain('Getir Yemek anahtarları Asil yönetim panelinden güncellendi');
      const izler = JSON.stringify([rows, await view(), await rapor(), events, logs]);
      for (const sir of [GT_APP, GT_REST]) expect(izler).not.toContain(sir);
    });
  });

  it('anahtar değişince bağdaştırıcı yeniden kurulur; paneldeki değerler silinince Canlı Getir kapanır (.env boş)', async () => {
    await getirli(async () => {
      const { applyPanelKeys } = await import('../server/sync/platform-anahtar');
      const { adapterFor } = await import('../server/delivery/registry');
      const { panelSinamaTuru, sinamaKodu } = await import('../server/sync/platform-sinama');
      const { GetirHttpError } = await import('../server/delivery/getir');
      const { platformSettings } = await import('../server/delivery/service');
      // Getir'in restoran bulunamadı kodu da "yetki"
      expect(sinamaKodu(new GetirHttpError(400, 'x', 92, true))).toBe('yetki');
      expect(sinamaKodu(new GetirHttpError(503, 'x', null, true))).toBe('ag');
      applyPanelKeys(fromPanel(GT));
      await panelSinamaTuru();
      expect(platformSettings().getir.mode).toBe('canli');
      const ilk = adapterFor('getir');
      expect(applyPanelKeys(fromPanel({ ...GT, GETIR_RESTAURANT_SECRET_KEY: `${GT_REST}-2` }, { otomatik: true }, SURUM_2))).toEqual({ changed: ['getir'] });
      expect(adapterFor('getir')).not.toBe(ilk);
      expect(applyPanelKeys(undefined)).toEqual({ changed: ['getir'] });
      expect(adapterFor('getir')?.configured()).toBe(false);
      expect(platformSettings().getir.mode).toBe('kapali');
    });
  });

  it('tanınmayan anahtar "yetki", ulaşılamayan Getir "ag": platform açılmaz, hata metni taşınmaz', async () => {
    await getirli(async () => {
      const { applyPanelKeys } = await import('../server/sync/platform-anahtar');
      const { panelSinamaTuru } = await import('../server/sync/platform-sinama');
      const { platformSettings } = await import('../server/delivery/service');
      gt = 73;
      applyPanelKeys(fromPanel(GT));
      await panelSinamaTuru();
      expect((await view()).platformlar.getir).toMatchObject({ sonuc: 'yetki' });
      expect(platformSettings().getir.mode).toBe('kapali');
      gt = 'ag';
      applyPanelKeys(fromPanel({ ...GT, GETIR_RESTAURANT_SECRET_KEY: `${GT_REST}-2` }, { otomatik: true }, SURUM_2));
      await panelSinamaTuru();
      expect((await view()).platformlar.getir).toMatchObject({ sonuc: 'ag' });
      expect(platformSettings().getir.mode).toBe('kapali');
      expect(JSON.stringify([await view(), await rapor(), logs])).not.toContain(GT_APP);
    });
  });
});
