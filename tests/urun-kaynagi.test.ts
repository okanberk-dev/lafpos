import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { and, eq, isNotNull, isNull } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { BootstrapDTO, OrderDTO } from '@shared/types';
import { ASIL_PANELI, SITE_PANELI, siteMenuIdOf, siteUrunuDuzenlemeNotu, urunDuzenlemeYeri, urunGorseliYeri } from '@shared/urun-kaynagi';
import { type FakeSite, startFakeSite } from './fake-site';
import { type Harness, startApp } from './harness';

/**
 * Ürünün site kimliği ayrı sütunda (`products.site_menu_id`): siteyle ilgili her eşleşme (online sipariş kalemi,
 * adisyon kaleminin `extProductId`'si, Tükendi yazımı, gün sonu satırı) ürünün kaynağına değil bu kimliğe bakar. Kaynağı
 * Asil yönetim paneli olan ürün de (menü panelden alınınca böyle olacak) siteyle eşleşmeyi sürdürür; site eşitlemesi ona
 * dokunmaz ve ikizini açmaz. Kurulu kasada sütun açılışta bir kez doldurulur.
 */
const SECRET = 'u'.repeat(48);
const LATTE = 'mnu-0007';
let h: Harness;
let site: FakeSite;
let client: typeof import('../server/db/client');

beforeAll(async () => {
  site = await startFakeSite(SECRET);
  h = await startApp({ LAFFOGATO_URL: site.url, LAFFOGATO_SYNC_SECRET: SECRET });
  client = await import('../server/db/client');
  await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
});
afterAll(async () => {
  h.cleanup();
  await site.close();
});

const rows = () => client.db.select().from(client.schema.products).all();
const bySiteId = (id: string) => rows().filter((p) => p.siteMenuId === id);
const latte = () => bySiteId(LATTE)[0];

describe('site kimliği sütunu', () => {
  it('siteden gelen ürün açılırken kimliği sütuna yazılır; kasada açılan üründe boştur; arayüze de gider', async () => {
    const all = rows();
    const fromSite = all.filter((p) => p.extSource === 'laffogato');
    expect(fromSite.length).toBeGreaterThan(20);
    expect(fromSite.every((p) => p.siteMenuId === p.extId && !!p.siteMenuId)).toBe(true);
    expect(all.filter((p) => !p.extSource).every((p) => p.siteMenuId === null && p.extRev === null && p.extRemovedAt === null)).toBe(true);
    const boot = await h.ok<BootstrapDTO>('kasa', 'GET', '/bootstrap');
    expect(boot.products.find((p) => p.name === 'Latte')).toMatchObject({ extSource: 'laffogato', extId: LATTE, siteMenuId: LATTE });
    expect(boot.products.find((p) => p.name === 'Karaoke kişi başı')).toMatchObject({ extSource: null, siteMenuId: null });
  });

  it("AsilPOS Uzaktan'a giden özet aynı ürün verisini taşır: alan oraya da eklenir, değeri ürünün kendi kimliği", async () => {
    const { buildSnapshot } = await import('../server/sync/cloud');
    const products = buildSnapshot().bootstrap.products;
    expect(products.find((p) => p.name === 'Latte')).toMatchObject({ extId: LATTE, siteMenuId: LATTE });
    // Yalnız ekleme: siteden gelen her üründe eski alanla (extId) aynı değer, kasada açılan üründe boş
    expect(products.filter((p) => p.extSource === 'laffogato').every((p) => p.siteMenuId === p.extId)).toBe(true);
    expect(products.filter((p) => !p.extSource).every((p) => p.siteMenuId === null)).toBe(true);
  });

  it('eski sunucunun gönderdiği üründe alan yoktur: site kimliği siteden gelen ürünün kendi kimliği', () => {
    expect(siteMenuIdOf({ extSource: 'laffogato', extId: LATTE })).toBe(LATTE);
    expect(siteMenuIdOf({ extSource: null, extId: null })).toBeNull();
    // Alan varsa o geçerli: kaynağı panel olan ürün siteye bağlı olabilir, siteden gelen ürünün kimliği boş olamaz
    expect(siteMenuIdOf({ extSource: 'panel', extId: 'kalem-1', siteMenuId: LATTE })).toBe(LATTE);
    expect(siteMenuIdOf({ extSource: 'panel', extId: 'kalem-2', siteMenuId: null })).toBeNull();
    expect(siteMenuIdOf({ extSource: 'panel', extId: 'kalem-3' })).toBeNull();
  });
});

describe('kurulu kasada güncellemeden sonraki açılış', () => {
  it('geri doldurma bir kez yazar, ikinci açılışta hiçbir satıra dokunmaz', async () => {
    const { db, schema } = client;
    const { fillSiteMenuIds } = await import('../server/db/site-kimligi');
    // Güncellemeden önceki kasa: göç sütunu ekledi, ürünlerin hepsinde boş
    db.update(schema.products).set({ siteMenuId: null }).run();
    const linked = rows().filter((p) => p.extSource === 'laffogato').length;
    const before = new Map(rows().map((p) => [p.id, p.updatedAt]));

    expect(fillSiteMenuIds()).toBe(linked);
    const after = rows();
    expect(after.filter((p) => p.extSource === 'laffogato').every((p) => p.siteMenuId === p.extId)).toBe(true);
    expect(after.filter((p) => !p.extSource).every((p) => p.siteMenuId === null)).toBe(true);
    // Yalnız sütun dolar: ürünün başka hiçbir alanı (değişiklik anı dahil) oynamaz
    expect(after.every((p) => p.updatedAt === before.get(p.id))).toBe(true);

    expect(fillSiteMenuIds()).toBe(0);
    expect(fillSiteMenuIds()).toBe(0);
  });

  it('eski sürüme dönülüp yeniden güncellenince arada gelen ürün de dolar; kimliği başka ürün taşıyorsa atlanır', async () => {
    const { db, schema } = client;
    const { fillSiteMenuIds } = await import('../server/db/site-kimligi');
    const [a, b] = rows().filter((p) => p.extSource === 'laffogato' && p.extId !== LATTE);
    // Eski sürüm siteden yeni ürün açtı: sütunu bilmediği için boş bıraktı
    db.update(schema.products).set({ siteMenuId: null }).where(eq(schema.products.id, a.id)).run();
    expect(fillSiteMenuIds()).toBe(1);
    expect(rows().find((p) => p.id === a.id)!.siteMenuId).toBe(a.extId);

    // b'nin kimliğini kaynağı panel olan başka bir ürün taşıyor: açılış kısıt hatasıyla durmaz, satır boş kalır
    const local = rows().find((p) => !p.extSource && !p.isService)!;
    db.update(schema.products).set({ siteMenuId: null }).where(eq(schema.products.id, b.id)).run();
    db.update(schema.products).set({ extSource: 'panel', extId: 'kalem-b', siteMenuId: b.extId }).where(eq(schema.products.id, local.id)).run();
    expect(fillSiteMenuIds()).toBe(0);
    expect(rows().find((p) => p.id === b.id)!.siteMenuId).toBeNull();
    // Eski hâline: sonraki testler temiz veritabanıyla
    db.update(schema.products).set({ extSource: null, extId: null, siteMenuId: null }).where(eq(schema.products.id, local.id)).run();
    expect(fillSiteMenuIds()).toBe(1);
  });

  it('açılışta göçlerden hemen sonra, site kimliğini okuyan her adımdan önce çalışır (sunucu ve tarayıcı demosu)', () => {
    // Sütunun eski sütuna düşen yedek yolu yok: çağrı düşerse ya da geriye kayarsa kurulu kasada Tükendi siteye gitmez,
    // satılan kalemin site kimliği boş yazılır, online sipariş kalemi ürününü bulamaz
    const index = readFileSync(join(__dirname, '../server/index.ts'), 'utf8');
    const fill = index.indexOf('fillSiteMenuIds()');
    expect(fill).toBeGreaterThan(index.indexOf('runMigrations();'));
    for (const sonraki of ['seedIfEmpty(', 'upgradeOptionProfiles()', 'createApp()', 'startJobs();']) {
      expect(index.indexOf(sonraki), sonraki).toBeGreaterThan(-1);
      expect(fill, sonraki).toBeLessThan(index.indexOf(sonraki));
    }

    const demo = readFileSync(join(__dirname, '../demo/runtime.ts'), 'utf8');
    const demoFill = demo.indexOf('fillSiteMenuIds()');
    // Demo, kaydı eskiyse veritabanını yeniden açıp göçü ikinci kez koşar: doldurma sonuncusundan da sonra
    expect(demoFill).toBeGreaterThan(demo.lastIndexOf('runMigrations();'));
    for (const sonraki of ['seedIfEmpty(', 'upgradeOptionProfiles()']) {
      expect(demo.indexOf(sonraki), sonraki).toBeGreaterThan(-1);
      expect(demoFill, sonraki).toBeLessThan(demo.indexOf(sonraki));
    }
  });
});

describe('kaynağı Asil yönetim paneli olan, site kimliği dolu ürün', () => {
  let before: ReturnType<typeof latte>;

  beforeAll(() => {
    const { db, schema } = client;
    before = latte();
    // Menü panelden alınınca ürün böyle etiketlenecek: satır ve site kimliği aynı, kaynak ve kaynağındaki kimlik panelin
    db.update(schema.products).set({ extSource: 'panel', extId: 'kalem-latte', extRev: 3 }).where(eq(schema.products.id, before.id)).run();
  });

  it('online sipariş kalemi ürünü bulur', async () => {
    const { db, schema } = client;
    const { syncOnlineOrders } = await import('../server/sync/laffogato-orders');
    await syncOnlineOrders();
    const order = db.select().from(schema.orders).where(and(eq(schema.orders.source, 'laffogato'), eq(schema.orders.extId, 'ord-0101'))).get()!;
    const line = db.select().from(schema.orderItems).where(and(eq(schema.orderItems.orderId, order.id), eq(schema.orderItems.extProductId, LATTE))).all();
    expect(line.length).toBeGreaterThan(0);
    expect(line.every((i) => i.productId === before.id && i.kdvRate === before.kdvRate && !!i.stationId)).toBe(true);
  });

  it("adisyon kaleminin extProductId'si site kimliğinden; gün sonu satırı siteMenuId taşır", async () => {
    const { db, schema } = client;
    const o = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah' });
    const sold = await h.ok<OrderDTO>('kasa', 'POST', `/orders/${o.id}/items`, { items: [{ productId: before.id, qty: 2, size: 'L' }] });
    expect(db.select().from(schema.orderItems).where(eq(schema.orderItems.orderId, o.id)).all()).toMatchObject([{ productId: before.id, extProductId: LATTE }]);
    // Site kimliği olmayan üründe boş (bugünkü gibi)
    const local = rows().find((p) => p.name === 'Karaoke kişi başı')!;
    const o2 = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah' });
    await h.ok('kasa', 'POST', `/orders/${o2.id}/items`, { items: [{ productId: local.id, qty: 1 }] });
    expect(db.select().from(schema.orderItems).where(eq(schema.orderItems.orderId, o2.id)).all()).toMatchObject([{ extProductId: null }]);

    const nakit = h.boot.paymentMethods.find((m) => m.name === 'Nakit')!;
    await h.ok('kasa', 'POST', `/orders/${o.id}/payments`, { methodId: nakit.id, amount: sold.total - sold.paid });
    const day = db.select().from(schema.businessDays).where(isNull(schema.businessDays.closedAt)).get()!;
    const payload = await h.ok<{ lines: { posName: string; siteMenuId: string | null; slot: string | null; qty: number }[] }>('patron', 'GET', `/sync/lafmaliyet/gun/${day.id}`);
    expect(payload.lines.find((l) => l.siteMenuId === LATTE)).toMatchObject({ posName: 'LATTE LARGE', slot: 'L', qty: 2 });
  });

  it('Tükendi siteye yazılır: elle ve porsiyon bitince giden kutusundan', async () => {
    const { db, schema } = client;
    const r = await h.ok<{ site: string }>('mudur', 'POST', `/sync/products/${before.id}/availability`, { active: false });
    expect(r.site).toBe('guncellendi');
    expect(site.menuPosts.at(-1)).toMatchObject({ id: LATTE, isActive: false, branch: 'marina' });
    expect((await h.ok<{ site: string }>('mudur', 'POST', `/sync/products/${before.id}/availability`, { active: true })).site).toBe('guncellendi');
    expect(site.menuPosts.at(-1)).toMatchObject({ id: LATTE, isActive: true });

    // Son porsiyon satılınca yazım kalemle aynı işlemde kuyruğa girer, site kimliğiyle gider
    await h.ok('mudur', 'PATCH', `/admin/products/${before.id}`, { portionsLeft: 1 });
    const o = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah' });
    await h.ok('kasa', 'POST', `/orders/${o.id}/items`, { items: [{ productId: before.id, qty: 1, size: 'M' }] });
    const pending = db.select().from(schema.outbox).where(and(eq(schema.outbox.target, 'laffogato'), isNull(schema.outbox.sentAt))).all();
    expect(pending).toMatchObject([{ kind: 'menu.isActive', dedupeKey: `menu:${LATTE}` }]);
    const posts = site.menuPosts.length;
    const { flushSiteOutbox } = await import('../server/sync/site-outbox');
    expect(await flushSiteOutbox()).toEqual({ sent: 1, failed: 0 });
    expect(site.menuPosts).toHaveLength(posts + 1);
    expect(site.menuPosts.at(-1)).toMatchObject({ id: LATTE, isActive: false });
    // Sonraki testler için ürün yeniden satışta, sayaçsız
    db.update(schema.products).set({ active: true, soldOutBy: null, portionsLeft: null }).where(eq(schema.products.id, before.id)).run();
  });

  it('site eşitlemesi ürüne dokunmaz ve ikizini açmaz', async () => {
    const { db, schema } = client;
    const { runMenuSync } = await import('../server/sync/menu-sync');
    // Sitede kalemin adı, fiyatı ve Satışta bilgisi başka: siteden gelen ürün olsaydı üçü de kasaya yazılırdı
    site.menu.categories = site.menu.categories.map((c) => ({ ...c, items: c.items.map((i) => (i.id === LATTE ? { ...i, name: 'Latte (site)', priceMinor: i.priceMinor + 500 } : i)) }));
    site.panelPrices.set(LATTE, { priceMinor: before.price + 500, priceMinorL: (before.priceL ?? 0) + 500 });
    site.panelActive.set(LATTE, false);
    const count = rows().length;
    const stamp = latte().updatedAt;

    const preview = await runMenuSync({ apply: false, force: true });
    expect(preview.preview?.changes.filter((c) => c.extId === LATTE)).toEqual([]);
    const r = await runMenuSync({ apply: true, force: true });
    expect(r.status).toBe('uygulandi');
    expect(r.result?.created).toBe(0);
    expect(r.cdnStale).toBeUndefined();

    expect(rows()).toHaveLength(count);
    expect(bySiteId(LATTE)).toHaveLength(1);
    expect(db.select().from(schema.products).where(and(eq(schema.products.extSource, 'laffogato'), eq(schema.products.extId, LATTE))).all()).toEqual([]);
    expect(latte()).toMatchObject({ id: before.id, extSource: 'panel', extId: 'kalem-latte', extRev: 3, name: before.name, price: before.price, priceL: before.priceL, active: true, updatedAt: stamp });
    // Siteden gelen öbür ürünler bugünkü gibi eşitlenir; site kimlikleri yerinde
    const others = rows().filter((p) => p.extSource === 'laffogato');
    expect(others.length).toBeGreaterThan(20);
    expect(others.every((p) => p.siteMenuId === p.extId)).toBe(true);
  });

  it('aynı site kimliği ikinci bir üründe reddedilir; boş kimlik serbest', () => {
    const { db, schema } = client;
    const other = rows().find((p) => !p.extSource && !p.isService)!;
    expect(() => db.update(schema.products).set({ siteMenuId: LATTE }).where(eq(schema.products.id, other.id)).run()).toThrow(/UNIQUE constraint failed/);
    expect(() =>
      db
        .insert(schema.products)
        .values({ id: 'ikiz-latte', categoryId: before.categoryId, name: 'Latte ikizi', price: 1000, extSource: 'laffogato', extId: 'mnu-ikiz', siteMenuId: LATTE })
        .run(),
    ).toThrow(/UNIQUE constraint failed/);
    expect(bySiteId(LATTE)).toHaveLength(1);
    // Site kimliği olmayan ürünler birbirini engellemez
    expect(db.select().from(schema.products).where(isNull(schema.products.siteMenuId)).all().length).toBeGreaterThan(1);
    expect(db.select().from(schema.products).where(isNotNull(schema.products.siteMenuId)).all().length).toBeGreaterThan(20);
  });
});

/**
 * "Düzenle" bilerek yok (menünün kaynağı site; panel geçişinden sonra panel): metinler ürünün kaynağına ve menünün kipine göre
 * düzenlendiği yeri söyler. Görünen metinde "lafmaliyet" ve "ladmin" geçmez.
 */
describe('ürünün nerede düzenlendiği (metin)', () => {
  it('siteden gelen ürün: site kipinde yalnız laffogato.net\'in paneli, karma kipte Asil yönetim paneli de; panelden gelen yalnız Asil yönetim paneli', () => {
    expect(urunDuzenlemeYeri('laffogato', 'site')).toBe("laffogato.net'in panelinde");
    expect(urunDuzenlemeYeri('laffogato', undefined)).toBe("laffogato.net'in panelinde");
    expect(urunDuzenlemeYeri('laffogato', 'karma')).toBe("laffogato.net'in panelinde ya da Asil yönetim panelinde (Ürünler)");
    expect(urunDuzenlemeYeri('laffogato', 'panel')).toBe("laffogato.net'in panelinde ya da Asil yönetim panelinde (Ürünler)");
    for (const kip of ['site', 'karma', 'panel', undefined] as const) expect(urunDuzenlemeYeri('panel', kip)).toBe('Asil yönetim panelinde (Ürünler)');
    expect([SITE_PANELI, ASIL_PANELI]).toEqual(["laffogato.net'in panelinde", 'Asil yönetim panelinde (Ürünler)']);
  });

  it('görsel: siteden gelenin görseli laffogato.net\'in panelinde, panelden gelenin Asil yönetim panelinde', () => {
    expect(urunGorseliYeri('laffogato')).toBe("laffogato.net'in panelinde");
    expect(urunGorseliYeri('panel')).toBe('Asil yönetim panelinde (Ürünler)');
  });

  it('ekran alt yazısı: kipe göre; panelden gelen ürünün yeri yalnız panel menü veriyorsa', () => {
    expect(siteUrunuDuzenlemeNotu(undefined)).toBe("Siteden gelen ürünün adı, fiyatı, boyu, KDV’si ve kategorisi laffogato.net'in panelinde düzenlenir");
    expect(siteUrunuDuzenlemeNotu('karma')).toBe(
      "Siteden gelen ürünün adı, fiyatı, boyu, KDV’si ve kategorisi laffogato.net'in panelinde ya da Asil yönetim panelinde (Ürünler) düzenlenir; Asil yönetim panelinden gelen ürün yalnız Asil yönetim panelinde (Ürünler)",
    );
    for (const kip of ['site', 'karma', 'panel', undefined] as const) expect(siteUrunuDuzenlemeNotu(kip)).not.toMatch(/lafmaliyet|ladmin/i);
  });

  it('ekranlar bu metinleri kullanır; eski "sitede değişir (sitenin paneli)" yazısı kalmadı, hata kodu aynı', () => {
    const read = (f: string) => readFileSync(join(__dirname, '..', f), 'utf8');
    const admin = read('server/routes/admin.ts');
    expect(admin).toContain('urunDuzenlemeYeri(p.extSource, panelMenuKipi())');
    expect(admin).not.toContain('sitede değişir (sitenin paneli)');
    expect(admin).not.toContain('(sitenin paneli)');
    expect(admin.match(/'synced_field'/g)!.length).toBeGreaterThanOrEqual(4);
    // Uzaktan › Menüyü düzenle sözlükteki karşılığını kullanır (S-08 2. dilim; Türkçesi siteUrunuDuzenlemeNotu'yla aynı:
    // tests/uzaktan-dil-ekranlar.test.ts)
    expect(read('src/pages/kontrol/yardimci.ts')).toContain("t('kontrol.menuMetni.siteKaynak', { yer })");
    // Ürünler ekranı sözlükteki karşılığını kullanır (KS25; Türkçesi urunDuzenlemeYeri'yle aynı: tests/urunler-dil.test.ts)
    expect(read('src/pages/admin/MenuAdmin.tsx')).toContain("duzenlemeYeri(t, 'laffogato', kip)");
  });
});
