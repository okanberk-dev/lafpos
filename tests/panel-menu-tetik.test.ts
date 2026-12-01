import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { type FakeSite, startFakeSite } from './fake-site';
import { type Harness, startApp } from './harness';
import { kalem, PANEL_ADRESI, type SahteMenuPaneli, sahteMenuPaneli } from './sahte-panel-menu';

/**
 * Tetik A ve B (lafmaliyet `docs/planlar/kasa-menu-panelden.md` §3.5, §11.1 K3; docs/03-ENTEGRASYON.md §4e "İstek ve
 * tetik"): kasa paneldeki menü değişikliğini sitenin sürüm sinyalindeki `panel` alanından (A) ve AsilPOS Uzaktan'a canlı
 * özet itmesinin yanıtındaki `menu` alanından (B) öğrenir. İşaret değişince menü ucu koşullu ve bir kez çekilir,
 * değişmeyince çekilmez; A ve B aynı değişikliği getirince tek çekim; 60 sn'lik aralık içinde gelen tetik bekler; başarısız
 * çekim tetikle yeniden denenmez (bağlantı sorusu, tetik C, bugünkü gibi). Eski site ve eski bulut (alansız) ile kip
 * `site`te hiçbir istek gitmez. Değerler uydurmadır.
 */
const SITE_ANAHTARI = 's'.repeat(48);
const PANEL_ANAHTARI = 'm'.repeat(44);
const UZAKTAN_ANAHTARI = 'u'.repeat(40);
const BULUT = 'https://uzaktan-tetik.test';

let h: Harness;
let site: FakeSite;
let panel: SahteMenuPaneli;
let pm: typeof import('../server/sync/panel-menu');
let baglanti: typeof import('../server/sync/baglanti-dagitim');
let orders: typeof import('../server/sync/laffogato-orders');
let cloud: typeof import('../server/sync/cloud');

/** Bulutun itmeye yanıtı (eski bulut: `menu` yok) ve kasanın gönderdiği gövdeler */
let bulutYaniti: Record<string, unknown> = { ok: true };
const itmeler: { menuSube?: unknown; ozet: { at: number } }[] = [];

/** Kasanın saati: `saat()` bir dakikadan uzun ilerletir (menü ucuna istekler arası en az 60 sn) */
let saatMs = Date.now();
const saat = () => (saatMs += 61_000);
const yedek = async () => '/yedekler/asilpos-menu-kaynagi-oncesi-20261201-0900.db';

const istekSayisi = () => panel.menuIstekleri().length;
const durum = async () => {
  const client = await import('../server/db/client');
  const { eq } = await import('drizzle-orm');
  return client.db.select().from(client.schema.syncState).where(eq(client.schema.syncState.key, 'panel.menu')).get()?.value as Record<string, unknown>;
};
/** Panelde bir değişiklik: yeni kalem, sayaç artar (yeni işaret) */
let sira = 500;
const panelDegisir = () => panel.degistir((p) => (p.items = [...p.items, kalem(String(++sira), `Ürün ${sira}`, 10000 + sira)]));
/** Sitenin belirteci (sitenin `newChangeMarker` biçimi) */
let belirtec = 0;
const siteBelirteci = () => `mi${(++belirtec).toString(36)}-3k9x${belirtec}`;

beforeAll(async () => {
  site = await startFakeSite(SITE_ANAHTARI);
  site.karaokeMarker = null;
  panel = sahteMenuPaneli({ anahtar: PANEL_ANAHTARI, kaynak: 'karma', hiz: 100_000 });
  const panelFetch = panel.fetch;
  vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    if (new URL(url).origin === BULUT) {
      const body = JSON.parse(String(init?.body)) as { gz: string; menuSube?: unknown };
      itmeler.push({ ...('menuSube' in body ? { menuSube: body.menuSube } : {}), ozet: JSON.parse(gunzipSync(Buffer.from(body.gz, 'base64')).toString('utf8')) as { at: number } });
      return new Response(JSON.stringify(bulutYaniti), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    return panelFetch(input, init);
  });
  h = await startApp({ LAFFOGATO_URL: site.url, LAFFOGATO_SYNC_SECRET: SITE_ANAHTARI });
  const { env } = await import('../server/env');
  Object.assign(env, { lafmaliyetUrl: PANEL_ADRESI, lafmaliyetToken: PANEL_ANAHTARI, merkezUrl: 'https://merkez-tetik.test', cloudSecret: UZAKTAN_ANAHTARI, cloudUrl: BULUT });
  pm = await import('../server/sync/panel-menu');
  baglanti = await import('../server/sync/baglanti-dagitim');
  orders = await import('../server/sync/laffogato-orders');
  cloud = await import('../server/sync/cloud');
  // Sipariş, karaoke ve site menüsü sinyali kapalı: sinyal yalnız panelin işareti için okunur
  await h.ok('patron', 'PUT', '/sync/settings', { onlineOrdersSync: false, menuAutoSync: false });
}, 60_000);
afterAll(async () => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  h?.cleanup();
  await site?.close();
});

describe('kip site: tetikler istek göndermez', () => {
  it('itme şubeyi söylemez, sinyaldeki ve itmedeki işaret menü ucuna gitmez', async () => {
    panel.kaynak = 'site';
    await baglanti.pullConnections();
    expect(pm.panelMenuKipi()).toBe('site');
    site.panelMarker = siteBelirteci();
    orders.resetOnlineTimer();
    await orders.onlineOrdersTick();
    site.panelMarker = siteBelirteci();
    await orders.onlineOrdersTick();
    expect(await pm.panelMenuTetik('site', siteBelirteci(), { now: saat() })).toBeNull();
    expect(await pm.panelMenuTetik('uzaktan', '99.0', { now: saat() })).toBeNull();
    expect(pm.panelMenuItmeSubesi()).toBeNull();
    cloud.resetCloudSync();
    expect(await cloud.pushSnapshot()).toBe('sent');
    expect(itmeler.at(-1)).not.toHaveProperty('menuSube');
    expect(istekSayisi()).toBe(0);
  });
});

describe('karma: tetik A ve B', () => {
  it('kasa karma kipine geçer ve gün açılınca ilk menüyü alır', async () => {
    panel.kaynak = 'karma';
    panel.items = [kalem('184', 'Etkinlik bileti', 25000)];
    await baglanti.pullConnections();
    await pm.panelMenuTuru({ now: saat(), backup: yedek });
    expect(pm.panelMenuKipi()).toBe('karma');
    await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
    expect(await pm.onPanelMenuDayOpened({ now: saat() })).toMatchObject({ durum: 'uygulandi' });
    expect((await durum()).uygulanan).toBe(panel.isaret());
    expect(pm.panelMenuItmeSubesi()).toBe('marina');
  });

  it('A: aynı belirteç çekmez; değişince koşullu tek çekim (ilk görülen belirteç: taşıyıcılar bölümünde)', async () => {
    // Kip `site`teyken görülen belirteç kayıtlı: bu farklı belirteç bir kez koşullu çeker
    const ilk = siteBelirteci();
    expect(await pm.panelMenuTetik('site', ilk, { now: saat() })).toMatchObject({ status: 304 });
    const n = istekSayisi();
    expect(await pm.panelMenuTetik('site', ilk, { now: saat() })).toBeNull();
    expect(await pm.panelMenuTetik('site', ilk, { now: saat() })).toBeNull();
    expect(istekSayisi()).toBe(n);
    // Belirteç değişti ama panelde değişiklik yok (sitenin önbelleği yenilendi): koşullu istek 304, hiçbir şey yazılmaz
    expect(await pm.panelMenuTetik('site', siteBelirteci(), { now: saat() })).toMatchObject({ durum: 'degismedi', status: 304 });
    expect(panel.menuIstekleri().at(-1)).toMatchObject({ ifNoneMatch: `"${panel.isaret()}"` });
    panelDegisir();
    expect(await pm.panelMenuTetik('site', siteBelirteci(), { now: saat() })).toMatchObject({ durum: 'uygulandi', status: 200 });
    expect((await durum()).uygulanan).toBe(panel.isaret());
    expect(istekSayisi()).toBe(n + 2);
    // Aynı belirteç yeniden: çekim yok
    expect(await pm.panelMenuTetik('site', `mi${belirtec.toString(36)}-3k9x${belirtec}`, { now: saat() })).toBeNull();
    expect(istekSayisi()).toBe(n + 2);
  });

  it('B: uygulanan işaret çekmez; yeni işaret bir kez çekilir; aynı işaret ikinci kez çekilmez', async () => {
    const n = istekSayisi();
    expect(await pm.panelMenuTetik('uzaktan', panel.isaret(), { now: saat() })).toBeNull();
    expect(istekSayisi()).toBe(n);
    panelDegisir();
    expect(await pm.panelMenuTetik('uzaktan', panel.isaret(), { now: saat() })).toMatchObject({ durum: 'uygulandi' });
    expect(await pm.panelMenuTetik('uzaktan', panel.isaret(), { now: saat() })).toBeNull();
    expect(istekSayisi()).toBe(n + 1);
    // Bozuk ya da eksik alan (eski bulut): hiçbir şey
    for (const v of [undefined, null, '', 'abc', 42, '1.2.3']) expect(await pm.panelMenuTetik('uzaktan', v, { now: saat() })).toBeNull();
    for (const v of [undefined, null, '', 42, 'çok kötü belirteç']) expect(await pm.panelMenuTetik('site', v, { now: saat() })).toBeNull();
    expect(istekSayisi()).toBe(n + 1);
  });

  it('aynı değişikliği A ve B birlikte getirir: tek çekim (önce A ya da önce B)', async () => {
    // Önce A: çekim işareti uygular, B'nin getirdiği aynı işaret yok sayılır
    let n = istekSayisi();
    panelDegisir();
    expect(await pm.panelMenuTetik('site', siteBelirteci(), { now: saat() })).toMatchObject({ durum: 'uygulandi' });
    expect(await pm.panelMenuTetik('uzaktan', panel.isaret(), { now: saatMs + 5_000 })).toBeNull();
    expect(await pm.panelMenuTetik('uzaktan', panel.isaret(), { now: saat() })).toBeNull();
    expect(istekSayisi()).toBe(n + 1);
    // Önce B: A'nın birkaç saniye sonraki değişikliği aynı yazımdandır, 60 sn dolduktan sonra da ikinci çekim yok. Önce A'nın
    // bir gözlemi (sinyal 20 sn'de bir okunur)
    await pm.panelMenuTetik('site', `mi${belirtec.toString(36)}-3k9x${belirtec}`, { now: saat() });
    n = istekSayisi();
    panelDegisir();
    const sonraki = siteBelirteci();
    expect(await pm.panelMenuTetik('uzaktan', panel.isaret(), { now: saat() })).toMatchObject({ durum: 'uygulandi' });
    expect(await pm.panelMenuTetik('site', sonraki, { now: saatMs + 8_000 })).toBeNull();
    expect(await pm.panelMenuTetik('site', sonraki, { now: saat() })).toBeNull();
    expect(istekSayisi()).toBe(n + 1);
    // İkisi aynı anda (çekim sürerken): tek uçuş
    n = istekSayisi();
    panelDegisir();
    const an = saat();
    const [a, b] = await Promise.all([pm.panelMenuTetik('uzaktan', panel.isaret(), { now: an }), pm.panelMenuTetik('site', siteBelirteci(), { now: an })]);
    expect([a, b].filter((r) => r?.durum === 'uygulandi').length).toBeGreaterThanOrEqual(1);
    expect(await pm.panelMenuTetik('site', `mi${belirtec.toString(36)}-3k9x${belirtec}`, { now: saat() })).toBeNull();
    expect(istekSayisi()).toBe(n + 1);
  });

  it('A çekerken B aynı yeni işareti getirir: çekim onu uygular, ikinci (304) istek gitmez', async () => {
    const n = istekSayisi();
    panelDegisir();
    const an = saat();
    const b = siteBelirteci();
    // A çekimi başlatır; B'nin yanıtı çekim sürerken gelir (aralık dolmadı, B'nin tetiği bekler)
    const [a, bulut] = await Promise.all([pm.panelMenuTetik('site', b, { now: an }), pm.panelMenuTetik('uzaktan', panel.isaret(), { now: an + 300 })]);
    expect(a).toMatchObject({ durum: 'uygulandi' });
    expect(bulut).toBeNull();
    expect((await durum()).uygulanan).toBe(panel.isaret());
    // Aralık dolduktan sonra sinyalin ve itmenin sonraki gözlemleri: bekleyen tetik kalmadı
    expect(await pm.panelMenuTetik('site', b, { now: saat() })).toBeNull();
    expect(await pm.panelMenuTetik('uzaktan', panel.isaret(), { now: saat() })).toBeNull();
    expect(istekSayisi()).toBe(n + 1);
  });

  it('A çekti, itme aynı işareti yalnız yankıladı: hemen ardından gelen ikinci yazımı A çeker', async () => {
    const n = istekSayisi();
    panelDegisir();
    const t0 = saat();
    const b1 = siteBelirteci();
    expect(await pm.panelMenuTetik('site', b1, { now: t0 })).toMatchObject({ durum: 'uygulandi' });
    // Sinyalin sonraki turu (belirteç aynı), sonra nabız itmesi A'nın uyguladığı işareti yankılar
    expect(await pm.panelMenuTetik('site', b1, { now: t0 + 80_000 })).toBeNull();
    expect(await pm.panelMenuTetik('uzaktan', panel.isaret(), { now: t0 + 90_000 })).toBeNull();
    expect(istekSayisi()).toBe(n + 1);
    // 5 sn sonra panelde ikinci yazım; A onu 10 sn sonra görür: yankı bu değişikliği açıklamaz, çekilir
    panelDegisir();
    expect(await pm.panelMenuTetik('site', siteBelirteci(), { now: t0 + 100_000 })).toMatchObject({ durum: 'uygulandi', status: 200 });
    expect((await durum()).uygulanan).toBe(panel.isaret());
    expect(istekSayisi()).toBe(n + 2);
    saatMs = t0 + 100_000;
  });

  it('60 sn içinde gelen tetik bekler, sonraki gözlemde tek çekimle toplanır', async () => {
    const n = istekSayisi();
    panelDegisir();
    const t0 = saat();
    expect(await pm.panelMenuTetik('site', siteBelirteci(), { now: t0 })).toMatchObject({ durum: 'uygulandi' });
    // 10 ve 20 sn sonra iki değişiklik daha: aralık dolmadı, istek gitmez
    panelDegisir();
    expect(await pm.panelMenuTetik('site', siteBelirteci(), { now: t0 + 10_000 })).toBeNull();
    panelDegisir();
    const son = siteBelirteci();
    expect(await pm.panelMenuTetik('site', son, { now: t0 + 20_000 })).toBeNull();
    expect(istekSayisi()).toBe(n + 1);
    // Sinyalin sonraki turu (belirteç aynı) aralık dolunca bekleyeni çeker: iki değişiklik tek çekimde
    expect(await pm.panelMenuTetik('site', son, { now: t0 + 40_000 })).toBeNull();
    expect(await pm.panelMenuTetik('site', son, { now: t0 + 61_000 })).toMatchObject({ durum: 'uygulandi' });
    expect((await durum()).uygulanan).toBe(panel.isaret());
    expect(await pm.panelMenuTetik('site', son, { now: t0 + 125_000 })).toBeNull();
    expect(istekSayisi()).toBe(n + 2);
    saatMs = t0 + 125_000;
  });

  it('başarısız çekim tetikle yeniden denenmez; bağlantı sorusunun işareti (C) bugünkü gibi yeniden dener', async () => {
    const n = istekSayisi();
    panelDegisir();
    panel.zorla = { status: 500, body: { error: 'server_error' } };
    expect(await pm.panelMenuTetik('uzaktan', panel.isaret(), { now: saat() })).toMatchObject({ durum: 'hata', status: 500 });
    expect(await pm.panelMenuTetik('uzaktan', panel.isaret(), { now: saat() })).toBeNull();
    expect(await pm.panelMenuTetik('site', `mi${belirtec.toString(36)}-3k9x${belirtec}`, { now: saat() })).toBeNull();
    expect(istekSayisi()).toBe(n + 1);
    panel.zorla = null;
    await baglanti.pullConnections();
    expect(await pm.panelMenuTuru({ now: saat(), backup: yedek })).toMatchObject({ durum: 'uygulandi' });
    expect(istekSayisi()).toBe(n + 2);
  });

  it('gün kapalıyken tetik çekmez; gün açılınca tek çekim', async () => {
    const kapanis = await h.ok<{ day: { id: string } }>('patron', 'POST', '/cash/day/close', { countedCash: 0 });
    const n = istekSayisi();
    panelDegisir();
    expect(await pm.panelMenuTetik('uzaktan', panel.isaret(), { now: saat() })).toBeNull();
    expect(await pm.panelMenuTetik('site', siteBelirteci(), { now: saat() })).toBeNull();
    expect(istekSayisi()).toBe(n);
    await h.ok('mudur', 'POST', `/cash/days/${kapanis.day.id}/reopen`, { reason: 'Test: tetik' });
    expect(await pm.onPanelMenuDayOpened({ now: saat() })).toMatchObject({ durum: 'uygulandi' });
    expect(await pm.panelMenuTetik('site', `mi${belirtec.toString(36)}-3k9x${belirtec}`, { now: saat() })).toBeNull();
    expect(istekSayisi()).toBe(n + 1);
  });

  it('eski panel (bağlantı yanıtında menü alanı yok): tetik menü ucuna gitmez', async () => {
    panel.menuAlani = false;
    await baglanti.pullConnections();
    const n = istekSayisi();
    panelDegisir();
    expect(await pm.panelMenuTetik('uzaktan', panel.isaret(), { now: saat() })).toBeNull();
    expect(await pm.panelMenuTetik('site', siteBelirteci(), { now: saat() })).toBeNull();
    expect(istekSayisi()).toBe(n);
    panel.menuAlani = true;
    await baglanti.pullConnections();
    // Alan geri gelince bağlantı işareti (C) çeker
    expect(await pm.panelMenuTuru({ now: saat(), backup: yedek })).toMatchObject({ durum: 'uygulandi' });
  });
});

describe('taşıyıcılar: sitenin sinyali ve Uzaktan itmesi', () => {
  it('A: sinyal karma kipinde gün açıkken okunur; panel alanı değişince menü çekilir; eski site (alansız) çekmez', async () => {
    orders.resetOnlineTimer();
    // Yeniden başlamış kasa: ilk çekim iki dakika önce (sinyalin turu gerçek saatle çalışır, 60 sn aralığı dolmuş olsun)
    pm.resetPanelMenu();
    expect(await pm.panelMenuTuru({ now: Date.now() - 120_000, backup: yedek })).toMatchObject({ status: 304 });
    const sinyal = () => site.count('GET /api/pos/orders/version');
    const s0 = sinyal();
    // Eski site: alan yok. Sipariş, karaoke ve site menüsü kapalıyken de sinyal okunur (kip karma, gün açık)
    site.panelMarker = null;
    await orders.onlineOrdersTick();
    expect(sinyal()).toBe(s0 + 1);
    panelDegisir();
    const n = istekSayisi();
    await orders.onlineOrdersTick();
    expect(istekSayisi()).toBe(n);
    // Yeni site: ilk belirteç yalnız kaydedilir, değişince çekim
    site.panelMarker = siteBelirteci();
    await orders.onlineOrdersTick();
    expect(istekSayisi()).toBe(n);
    site.panelMarker = siteBelirteci();
    await orders.onlineOrdersTick();
    await vi.waitFor(() => expect(istekSayisi()).toBe(n + 1));
    await vi.waitFor(async () => expect((await durum()).uygulanan).toBe(panel.isaret()));
  });

  it('B: itme şubeyi söyler; yanıttaki yeni işaret menüyü çeker; eski bulut (alansız) çekmez', async () => {
    pm.resetPanelMenu();
    await pm.panelMenuTuru({ now: Date.now() - 120_000, backup: yedek });
    cloud.resetCloudSync();
    panelDegisir();
    const n = istekSayisi();
    // Eski bulut: `menu` yok
    bulutYaniti = { ok: true };
    expect(await cloud.pushSnapshot()).toBe('sent');
    expect(itmeler.at(-1)!.menuSube).toBe('marina');
    expect(istekSayisi()).toBe(n);
    // Yeni bulut: işaret yanıtta
    bulutYaniti = { ok: true, unchanged: true, menu: panel.isaret() };
    cloud.resetCloudSync();
    expect(await cloud.pushSnapshot()).toBe('sent');
    await vi.waitFor(() => expect(istekSayisi()).toBe(n + 1));
    await vi.waitFor(async () => expect((await durum()).uygulanan).toBe(panel.isaret()));
    // Aynı işaret sonraki itmede: çekim yok
    cloud.resetCloudSync();
    expect(await cloud.pushSnapshot()).toBe('sent');
    expect(istekSayisi()).toBe(n + 1);
  });
});

describe('belgeler ve kural', () => {
  it('AGENTS.md kural 6 ve docs/03-ENTEGRASYON.md tetik A ve B; tetik kendi zamanlayıcısını kurmaz', () => {
    const agents = readFileSync(join(__dirname, '../AGENTS.md'), 'utf8').replace(/\s+/g, ' ');
    expect(agents).toContain('sitenin sürüm sinyalindeki `panel` alanı');
    expect(agents).toContain('AsilPOS Uzaktan\'a canlı özet itmesinin yanıtındaki `menu` alanı');
    const doc = readFileSync(join(__dirname, '../docs/03-ENTEGRASYON.md'), 'utf8').replace(/\s+/g, ' ');
    expect(doc).toContain('Tetik A');
    expect(doc).toContain('Tetik B');
    const kod = readFileSync(join(__dirname, '../server/sync/panel-menu.ts'), 'utf8');
    expect(kod).not.toMatch(/setInterval/);
    expect(readFileSync(join(__dirname, '../server/sync/cloud.ts'), 'utf8').match(/panelMenuTetik\(/g)).toHaveLength(1);
    expect(readFileSync(join(__dirname, '../server/sync/laffogato-orders.ts'), 'utf8').match(/panelMenuTetik\(/g)).toHaveLength(1);
  });
});
