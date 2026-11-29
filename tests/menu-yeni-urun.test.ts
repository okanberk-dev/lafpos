import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { LiveEvent } from '@shared/events';
import { type FakeSite, startFakeSite } from './fake-site';
import { type Harness, startApp } from './harness';

/**
 * Sitede açılan yeni ürün kasaya bir iki dakikada kendiliğinden gelir (A4; docs/03-ENTEGRASYON.md §2.1): herkese açık
 * menü kasanın şubesiyle (`?branch=`) okunur; sinyalin değişen menü işareti eşitlemeyi işarete bağlı adresle (`&m=`) ve
 * ETag'siz yaptırır, CDN'in eski kopyası atlanır; 15 dakikalık yoklama ETag'li ve `m`'siz kalır. CDN'deki liste yeni ürünü
 * göstermezse 2 dakika sonra bir kez ETag'siz yeniden eşitlenir (emniyet ağı, aynı durum için bir kez). İstek sayısı
 * AGENTS.md kural 6'nın içinde: işaret değişmeden ek istek yok, aynı işaret için tek istek, gün kapalıyken hiç.
 */
const SECRET = 'y'.repeat(48);
let h: Harness;
let site: FakeSite;

beforeAll(async () => {
  site = await startFakeSite(SECRET);
  site.karaokeMarker = null;
  site.menuMarker = 'menu-1';
  h = await startApp({ LAFFOGATO_URL: site.url, LAFFOGATO_SYNC_SECRET: SECRET });
  await h.ok('patron', 'PUT', '/sync/settings', { onlineOrdersSync: false, menuAutoSync: true });
  await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
});
afterAll(async () => {
  h.cleanup();
  await site.close();
});

async function mod() {
  const jobs = await import('../server/jobs');
  const orders = await import('../server/sync/laffogato-orders');
  const menu = await import('../server/sync/laffogato-menu');
  const { bus } = await import('../server/lib/events');
  const { db, schema } = await import('../server/db/client');
  const { eq } = await import('drizzle-orm');
  const settings = await import('../server/lib/settings');
  return { jobs, orders, menu, bus, db, schema, eq, settings };
}

beforeEach(async () => {
  const { jobs, menu } = await mod();
  jobs.resetMenuScheduler();
  menu.resetPublicMenuBranch();
  site.cdnMenu = null;
  site.legacyMenu = false;
  site.menuBranches = null;
  site.branchMenus.clear();
});

const since = (n: number) => site.menuRequests.slice(n);
const product = async (extId: string) => {
  const { db, schema, eq } = await mod();
  return db.select().from(schema.products).where(eq(schema.products.extId, extId)).get();
};

/**
 * Sitede yeni ürün açılır: herkese açık listeye (sitenin kendisi) ve imzalı panele girer. `cdn`: CDN'deki kopya henüz
 * eski (yeni ürün yok; kopya zaten eskiyse o kalır)
 */
function openOnSite(id: string, name: string, cdn = false) {
  if (cdn && !site.cdnMenu) site.cdnMenu = structuredClone(site.menu);
  const item = { ...site.menu.categories.find((c) => c.key === 'espresso')!.items[0]!, id, name };
  site.menu = { ...site.menu, categories: site.menu.categories.map((c) => (c.key === 'espresso' ? { ...c, items: [...c.items, item] } : c)) };
  site.panelExtra.push({ id, isActive: true, priceMinor: item.priceMinor, priceMinorL: 0 });
}

/** Zamanlayıcının olay dinleyicisi bağlıyken (startJobs gibi): sinyalin `site.menu.changed`'i eşitleme kurar */
async function withJobs(fn: () => Promise<void>) {
  const { bus, jobs } = await mod();
  const on = (e: LiveEvent) => jobs.onJobEvent(e);
  bus.on('event', on);
  try {
    await fn();
  } finally {
    bus.off('event', on);
  }
}

describe('yoklama', () => {
  it("şubeyle ve ETag'li, işaretsiz; ETag yalnız aynı şubenin adresinden alınmışsa gönderilir", async () => {
    const { jobs, settings } = await mod();
    const n = site.menuRequests.length;
    // Süreç başı ETag'siz (kural 6: kasa yeniden başlayınca bir kez), sonra yoklama ETag'li: 304
    await jobs.menuTick();
    await jobs.menuTick();
    const etag = settings.getSyncState<{ etag?: string; etagBranch?: string }>('laffogato.menu');
    expect(etag).toMatchObject({ etagBranch: 'marina' });
    expect(since(n)).toEqual([
      { search: '?branch=marina', ifNoneMatch: null },
      { search: '?branch=marina', ifNoneMatch: etag!.etag },
    ]);
    // Eski sürümün kaydı (alan yok: şubesiz adresin ETag'i) şubeli adrese gönderilmez; okunan liste şubesiyle yazılır
    const old = { ...settings.getSyncState<Record<string, unknown>>('laffogato.menu')! };
    delete old.etagBranch;
    settings.setSyncState('laffogato.menu', old);
    await jobs.menuTick();
    await jobs.menuTick();
    expect(since(n).slice(2)).toEqual([
      { search: '?branch=marina', ifNoneMatch: null },
      { search: '?branch=marina', ifNoneMatch: etag!.etag },
    ]);
  });

  it("ana şube (Tuzla) kendi adıyla; şube seçilmemiş kasa şubesiz okur", async () => {
    const { jobs, settings } = await mod();
    try {
      settings.updateSettings({ branchId: 'tuzla' });
      const n = site.menuRequests.length;
      await jobs.menuTick({ force: true });
      settings.updateSettings({ branchId: null });
      await jobs.menuTick({ force: true });
      expect(since(n)).toEqual([
        { search: '?branch=tuzla', ifNoneMatch: null },
        { search: '', ifNoneMatch: null },
      ]);
    } finally {
      settings.updateSettings({ branchId: 'marina' });
    }
  });
});

describe('işarete bağlı adres', () => {
  it("sinyalin işareti değişince branch ve m ile ETag'siz: CDN'in eski kopyası atlanır, yeni ürün bu eşitlemede oluşur", async () => {
    const { jobs, orders } = await mod();
    await jobs.menuTick();
    orders.resetOnlineTimer();
    await withJobs(async () => {
      // İlk okuma işareti taban alır, eşitleme kurmaz; işaret değişmedikçe sinyal menü isteği doğurmaz
      await orders.onlineOrdersTick();
      await orders.onlineOrdersTick();
      expect(jobs.pendingMenuSync()).toBeNull();
      openOnSite('mnu-yeni-1', 'Yeni Kahve', true);
      site.menuMarker = 'menu-2';
      const n = site.menuRequests.length;
      await orders.onlineOrdersTick();
      expect(jobs.pendingMenuSync()).toMatchObject({ force: true, marker: 'menu-2' });
      expect(jobs.pendingMenuSync()!.at - Date.now()).toBeLessThanOrEqual(1_000);
      await jobs.runScheduledSync();
      expect(since(n)).toEqual([{ search: '?branch=marina&m=menu-2', ifNoneMatch: null }]);
      expect(await product('mnu-yeni-1')).toMatchObject({ name: 'Yeni Kahve', active: true });
      // Liste tazeydi: emniyet ağı kurulmaz. Aynı işaretle sonraki sinyaller ve ikinci bildirim istek doğurmaz
      expect(jobs.pendingMenuSync()).toBeNull();
      await orders.onlineOrdersTick();
      jobs.onSiteMenuChanged(Date.now(), 'menu-2');
      expect(jobs.pendingMenuSync()).toBeNull();
      expect(since(n)).toHaveLength(1);
    });
  });

  it('art arda işaretler tek eşitlemede en yeni işaretle, eşitlemeler arası en az 60 sn', async () => {
    const { jobs } = await mod();
    const n = site.menuRequests.length;
    jobs.onSiteMenuChanged(Date.now(), 'menu-a');
    await jobs.runScheduledSync();
    jobs.onSiteMenuChanged(Date.now(), 'menu-b');
    jobs.onSiteMenuChanged(Date.now(), 'menu-c');
    const pending = jobs.pendingMenuSync()!;
    expect(pending).toMatchObject({ force: true, marker: 'menu-c' });
    expect(pending.at - Date.now()).toBeGreaterThan(50_000);
    await jobs.runScheduledSync();
    expect(since(n).map((r) => r.search)).toEqual(['?branch=marina&m=menu-a', '?branch=marina&m=menu-c']);
    expect(since(n).every((r) => r.ifNoneMatch === null)).toBe(true);
  });

  it("gün kapalıyken işaret istek doğurmaz; gün açılınca bir kez, son işaretin adresiyle", async () => {
    const { jobs, orders, db, schema, eq } = await mod();
    await jobs.menuTick();
    const day = (await h.ok<{ day: { id: string } }>('mudur', 'GET', '/cash/day')).day;
    db.update(schema.businessDays).set({ closedAt: Date.now() }).where(eq(schema.businessDays.id, day.id)).run();
    try {
      const n = site.menuRequests.length;
      const signals = site.count('GET /api/pos/orders/version');
      jobs.onSiteMenuChanged(Date.now(), 'menu-gece-1');
      jobs.onSiteMenuChanged(Date.now(), 'menu-gece-2');
      await jobs.menuTick();
      await orders.onlineOrdersTick();
      expect(jobs.pendingMenuSync()).toBeNull();
      expect(since(n)).toEqual([]);
      // Online sipariş kapalı: gece menü için sinyal de sorulmaz
      expect(site.count('GET /api/pos/orders/version')).toBe(signals);
      db.update(schema.businessDays).set({ closedAt: null }).where(eq(schema.businessDays.id, day.id)).run();
      await jobs.onMenuDayOpened();
      expect(since(n)).toEqual([{ search: '?branch=marina&m=menu-gece-2', ifNoneMatch: null }]);
    } finally {
      db.update(schema.businessDays).set({ closedAt: null }).where(eq(schema.businessDays.id, day.id)).run();
    }
  });

  it('elle "Siteyle eşitle" (önizleme ve uygula) zamana bağlı adresle ve ETag\'siz', async () => {
    openOnSite('mnu-yeni-elle', 'Elle Gelen', true);
    const n = site.menuRequests.length;
    const preview = await h.ok<{ preview: { changes: { kind: string; extId: string }[] } }>('mudur', 'POST', '/sync/menu/preview');
    expect(preview.preview.changes).toContainEqual(expect.objectContaining({ kind: 'yeni', extId: 'mnu-yeni-elle' }));
    await h.ok('mudur', 'POST', '/sync/menu/apply');
    const reqs = since(n);
    expect(reqs).toHaveLength(2);
    for (const r of reqs) {
      expect(r.search).toMatch(/^\?branch=marina&m=\d{13}$/);
      expect(r.ifNoneMatch).toBeNull();
    }
    expect(await product('mnu-yeni-elle')).toMatchObject({ active: true });
  });
});

describe('emniyet ağı: CDN yeni ürünü henüz göstermiyor', () => {
  it("2 dakika sonra bir kez ETag'siz; aynı durum ikinci kez kurmaz, yeni bir ürün bir kez daha; CDN yenilenince ürünler oluşur", async () => {
    const { jobs } = await mod();
    openOnSite('mnu-yeni-2', 'Yeni Tatlı', true);
    const n = site.menuRequests.length;
    const t0 = Date.now();
    // Süreç başı zorunlu eşitleme (işaretsiz): CDN'in eski kopyası
    await jobs.menuTick();
    expect(since(n)).toEqual([{ search: '?branch=marina', ifNoneMatch: null }]);
    expect(await product('mnu-yeni-2')).toBeUndefined();
    const retry = jobs.pendingMenuSync()!;
    expect(retry).toMatchObject({ force: true, marker: null });
    expect(retry.at - t0).toBeGreaterThanOrEqual(jobs.CDN_REFRESH_MS);
    expect(retry.at - Date.now()).toBeLessThanOrEqual(jobs.CDN_REFRESH_MS);
    // CDN hâlâ eski: aynı durum, döngü yok
    await jobs.runScheduledSync();
    expect(since(n)).toHaveLength(2);
    expect(since(n)[1]).toEqual({ search: '?branch=marina', ifNoneMatch: null });
    expect(jobs.pendingMenuSync()).toBeNull();
    // Başka bir yeni ürün: durum değişti, bir kez daha
    openOnSite('mnu-yeni-3', 'Yeni Sandviç', true);
    await jobs.menuTick({ force: true });
    expect(jobs.pendingMenuSync()).toMatchObject({ force: true, marker: null });
    site.cdnMenu = null;
    await jobs.runScheduledSync();
    expect(since(n)).toHaveLength(4);
    expect(await product('mnu-yeni-2')).toMatchObject({ name: 'Yeni Tatlı', active: true });
    expect(await product('mnu-yeni-3')).toMatchObject({ name: 'Yeni Sandviç', active: true });
    expect(jobs.pendingMenuSync()).toBeNull();
  });

  it('kural (cdnStale): panelde menüde ve satışta, kasada ve listede olmayan kalem; Tükendi ya da menüden kalkmış kalem sayılmaz', async () => {
    const { menu } = await mod();
    const list = { categories: [{ key: 'espresso', title: 'Espresso', items: [{ id: 'a', categoryKey: 'espresso', name: 'A', priceMinor: 1, priceLargeMinor: null }] }] } as unknown as Parameters<typeof menu.cdnStale>[1];
    const row = (isActive: boolean, onMenu?: boolean) => ({ isActive, ...(onMenu === undefined ? {} : { onMenu }), priceMinor: 1, priceMinorL: 0 });
    const panel = new Map([
      ['a', row(true)],
      ['b', row(true)],
      ['c', row(true, true)],
      ['d', row(false, true)],
      ['e', row(true, false)],
      ['f', row(true)],
    ]);
    // b kasada (yeniden açıldı, listede yok), c yeni (listede yok), d Tükendi, e menüden kalkmış, f kasada değil ama yeni
    expect(menu.cdnStale([{ extId: 'a' }, { extId: 'b' }, { extId: null }], list, panel)).toEqual(['b', 'c', 'f']);
    expect(menu.cdnStale([{ extId: 'a' }], list, null)).toEqual([]);
  });
});

describe('şube ve eski site', () => {
  it("şubeli site Marina'nın listesini verir: Tuzla'da tükenen ürün bayat sayılmaz; şubeyi yok sayan eski sitede bugünkü gibi", async () => {
    const { jobs } = await mod();
    const latte = h.boot.products.find((p) => p.name === 'Latte' && p.extSource === 'laffogato')!;
    const full = structuredClone(site.menu);
    // Tuzla'nın listesi: Latte Tuzla'da Tükendi. Marina'nın listesi: Latte satışta (panel de açık der)
    const tuzla = { ...full, categories: full.categories.map((c) => ({ ...c, items: c.items.filter((i) => i.id !== latte.extId) })) };
    site.menu = tuzla;
    site.branchMenus.set('marina', full);
    try {
      await jobs.menuTick({ force: true });
      expect(jobs.pendingMenuSync()).toBeNull();
      expect(await product(latte.extId!)).toMatchObject({ active: true });
      // Eski site: Marina da Tuzla'nın listesini alır. Ürün açık kalır (panel), liste "bayat" görünür: bir kez yeniden
      site.legacyMenu = true;
      await jobs.menuTick({ force: true });
      expect(await product(latte.extId!)).toMatchObject({ active: true });
      expect(jobs.pendingMenuSync()).toMatchObject({ force: true, marker: null });
      await jobs.runScheduledSync();
      expect(jobs.pendingMenuSync()).toBeNull();
      // İşarete bağlı adres eski sitede de aynı yanıtı alır (site `m`'yi yok sayar)
      const n = site.menuRequests.length;
      jobs.onSiteMenuChanged(Date.now(), 'menu-eski');
      await jobs.runScheduledSync();
      expect(since(n)).toEqual([{ search: '?branch=marina&m=menu-eski', ifNoneMatch: null }]);
      expect(await product(latte.extId!)).toMatchObject({ active: true });
    } finally {
      site.menu = full;
    }
  });

  it("site şubeyi tanımıyorsa (400 invalid_branch) şubesiz okur, bugünkü gibi; süreç boyunca bir kez denenir", async () => {
    const { jobs } = await mod();
    site.menuBranches = ['tuzla'];
    const n = site.menuRequests.length;
    await jobs.menuTick({ force: true });
    await jobs.menuTick({ force: true });
    expect(since(n).map((r) => r.search)).toEqual(['?branch=marina', '', '']);
    const status = await h.ok<{ menu: { state: { lastError?: string | null } | null } }>('patron', 'GET', '/sync/status');
    expect(status.menu.state?.lastError ?? null).toBeNull();
  });
});

describe('bütçe', () => {
  it("işaret değişmeden ek istek yok: 15 dakikalık yoklamanın dışında sinyal menü isteği doğurmaz", async () => {
    const { jobs, orders } = await mod();
    await jobs.menuTick();
    orders.resetOnlineTimer();
    await withJobs(async () => {
      const n = site.menuRequests.length;
      for (let i = 0; i < 6; i++) await orders.onlineOrdersTick();
      expect(since(n)).toEqual([]);
      expect(jobs.pendingMenuSync()).toBeNull();
    });
  });
});

