import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { TUKENDI_KASA } from '@shared/eski-adlar';
import { ANA_SUBE_TUKENDI_NOTU, type AvailabilityResultDTO, availabilityNotice } from '@shared/tukendi';
import type { BootstrapDTO, OrderDTO } from '@shared/types';
import { menudenKaldirildi, panelUrunAdresi, satistaGorunur } from '@shared/urun-kaynagi';
import { secenekGruplari, urunSatirlari } from '../src/pages/kontrol/yardimci';
import { type FakeSite, startFakeSite } from './fake-site';
import { type Harness, startApp } from './harness';

/**
 * K8 (lafmaliyet docs/planlar/kasa-menu-panelden.md §11.1; menü yönetimi M-C3, M-A4'ün kalanı): şubenin menüsünden
 * kaldırılan ürün (`products.ext_removed_at`) kasadan kalkar. Site eşitlemesi imzalı okumanın `listed: false`'unu
 * (bu şubede listelenmiyor, site S3), `archived`'ını (site S4) ve eksiksiz listede hiç olmayan kalemi (sitede silindi)
 * kaldırma sayar; kalem geri gelince ürün döner. Kaldırılan ürün satış ekranında, aramada, Tükenenler'de ve Uzaktan'ın
 * listesinde yok, kasada yeni kaleme eklenmez, kasadan satışa açılmaz. "Menüyü yenile" her kullanıcıya, 30 sn'de bir, gün
 * kapalıyken de. Tuzla Tükendi notu (`anaSube`). İnternetsizken kuyruğa giren "Satışa aç" 409 `not_listed` alınca ürün
 * kasada da kapanır (S3b notu)
 */
const SECRET = 'k'.repeat(48);
let h: Harness;
let site: FakeSite;

beforeAll(async () => {
  site = await startFakeSite(SECRET);
  site.orders = { complete: true, orders: [] };
  site.karaoke = [];
  h = await startApp({ LAFFOGATO_URL: site.url, LAFFOGATO_SYNC_SECRET: SECRET });
}, 60_000);
afterAll(async () => {
  (await import('../server/sync/catch-up')).resetCatchUp();
  h?.cleanup();
  await site?.close();
});
beforeEach(async () => {
  (await import('../server/sync/menu-yenile')).resetMenuYenile();
});

async function product(extId: string) {
  const { db, schema } = await import('../server/db/client');
  const { and, eq } = await import('drizzle-orm');
  return db.select().from(schema.products).where(and(eq(schema.products.extSource, 'laffogato'), eq(schema.products.extId, extId))).get()!;
}
/** Menüden kaldırılmış siteden gelen ürünlerin site kimlikleri (sıralı) */
async function kaldirilanlar() {
  const { db, schema } = await import('../server/db/client');
  const { isNotNull } = await import('drizzle-orm');
  return db
    .select({ extId: schema.products.extId })
    .from(schema.products)
    .where(isNotNull(schema.products.extRemovedAt))
    .all()
    .map((p) => p.extId)
    .sort();
}
async function syncMenu() {
  const { runMenuSync } = await import('../server/sync/menu-sync');
  return runMenuSync({ apply: true, force: true });
}
async function audit(action: string) {
  return (await h.ok<{ action: string; message: string }[]>('patron', 'GET', '/admin/audit?limit=80')).filter((a) => a.action === action).map((a) => a.message);
}
const boot = () => h.ok<BootstrapDTO>('kasa', 'GET', '/bootstrap');
const tap = (who: string, productId: string, active: boolean) => h.call<AvailabilityResultDTO & { code?: string; error?: string }>(who, 'POST', `/sync/products/${productId}/availability`, { active });
const refresh = (who: string) => h.call<{ metin: string; site?: { durum: string }; code?: string; error?: string }>(who, 'POST', '/sync/menu/refresh');

describe('Menüyü yenile', () => {
  it('gün kapalıyken de çalışır, her rol açar, 30 sn içinde ikinci basış 429, denetim kaydına yazılır', async () => {
    // Gün henüz açılmadı (beforeAll gün açmaz)
    const n = site.menuRequests.length;
    const r = await refresh('garson');
    expect(r.status).toBe(200);
    expect(r.json.site?.durum).toMatch(/^(uygulandi|degismedi)$/);
    expect(r.json.metin).toMatch(/^Menü yenilendi/);
    // Önizlemesiz, ETag'siz ve zamana bağlı adresle (CDN'in eski kopyası atlanır)
    const req = site.menuRequests.slice(n);
    expect(req).toHaveLength(1);
    expect(req[0]!.ifNoneMatch).toBeNull();
    expect(req[0]!.search).toMatch(/^\?branch=marina&m=\d+$/);
    const again = await refresh('kasa');
    expect(again.status).toBe(429);
    expect(again.json.code).toBe('menu_yenile_sik');
    expect(again.json.error).toMatch(/^Menü az önce yenilendi; \d+ saniye sonra yeniden deneyin$/);
    expect(site.menuRequests.length).toBe(n + 1);
    expect((await audit('menu.refresh'))[0]).toMatch(/^Garson menüyü yeniledi: \d+ değişiklik$/);
    // Bağlantı varken açılış verisi düğmeyi açar
    expect((await boot()).integrations.menuYenile).toBe(true);
    await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
  });
});

describe('site eşitlemesi: şubenin menüsünden kaldırılan ürün', () => {
  it('listed false: ürün kaldırılır, satışta olmaz, kilit sitenin; listede yeniden görünce geri gelir', async () => {
    site.panelListed.set('mnu-0010', false);
    site.panelActive.set('mnu-0010', false);
    const r = await syncMenu();
    expect(r.status).toBe('uygulandi');
    expect(r.preview?.changes.find((c) => c.extId === 'mnu-0010')).toMatchObject({ kind: 'kaldirildi' });
    const p = await product('mnu-0010');
    expect(p.extRemovedAt).toBeGreaterThan(0);
    expect([p.active, p.soldOutBy]).toEqual([false, 'site']);
    // Açılış verisinde alan; satış ekranının süzgeci onu göstermez
    const b = await boot();
    const dto = b.products.find((x) => x.id === p.id)!;
    expect(dto.extRemovedAt).toBe(p.extRemovedAt);
    expect(menudenKaldirildi(dto)).toBe(true);
    expect(satistaGorunur(dto)).toBe(false);
    // Uzaktan'ın listesi de göstermez
    expect(urunSatirlari(b).some((u) => u.id === p.id)).toBe(false);
    expect(secenekGruplari(b).every((g) => !g.kullanan.includes(dto.name))).toBe(true);
    // İkinci eşitleme anı değiştirmez
    const at = p.extRemovedAt;
    await syncMenu();
    expect((await product('mnu-0010')).extRemovedAt).toBe(at);
    expect((await audit('menu.sync'))[0]).toMatch(/1 şubenin menüsünden kaldırıldı/);

    // Geri gelir: listelenir ve satışta
    site.panelListed.set('mnu-0010', true);
    site.panelActive.set('mnu-0010', true);
    const back = await syncMenu();
    expect(back.preview?.changes.find((c) => c.extId === 'mnu-0010')).toMatchObject({ kind: 'menude' });
    expect(await product('mnu-0010')).toMatchObject({ extRemovedAt: null, active: true, soldOutBy: null });
    site.panelListed.clear();
  });

  it('eksiksiz imzalı listede hiç olmayan kalem sitede silinmiştir: kaldırılır; kalem dönünce geri gelir', async () => {
    site.panelMissing.add('mnu-0011');
    await syncMenu();
    expect(await product('mnu-0011')).toMatchObject({ active: false, soldOutBy: 'site' });
    expect((await product('mnu-0011')).extRemovedAt).toBeGreaterThan(0);
    site.panelMissing.clear();
    await syncMenu();
    expect(await product('mnu-0011')).toMatchObject({ extRemovedAt: null, active: true });
  });

  it('imzalı okuma alınamazsa ya da liste eksikse kaldırma yok (yalnız bugünkü kural)', async () => {
    const { tx } = await import('../server/db/client');
    const menu = await import('../server/sync/laffogato-menu');
    const { siteMenuFixture } = await import('./fake-site');
    const snapshot = siteMenuFixture() as unknown as import('../server/sync/laffogato-menu').SiteMenu;
    const without = { ...snapshot, categories: snapshot.categories.map((c) => ({ ...c, items: c.items.filter((i) => i.id !== 'mnu-0012') })) };
    // Eksik liste (tam değil): mnu-0012 listede yok ama silinmiş sayılmaz
    const panel: import('../server/sync/laffogato-menu').PanelMenu = new Map([['mnu-0001', { isActive: true, priceMinor: 21500, priceMinorL: 0 }]]);
    tx((t) => menu.applyMenu(t, without, { panel, tam: false }));
    expect((await product('mnu-0012')).extRemovedAt).toBeNull();
    // İmzalı okuma yok (keep): hiçbir şey kaldırılmaz
    tx((t) => menu.applyMenu(t, without, { panel: null, keep: true, tam: true }));
    expect((await product('mnu-0012')).extRemovedAt).toBeNull();
    // `archived` (site S4) da kaldırır; bu şubede listelenen ve arşivlenmemiş kalem kaldırılmaz
    const archived: import('../server/sync/laffogato-menu').PanelMenu = new Map([['mnu-0012', { isActive: false, archived: true, priceMinor: 21500, priceMinorL: 0 }]]);
    const r = tx((t) => menu.applyMenu(t, snapshot, { panel: archived, tam: false }));
    expect(r.removed).toBe(1);
    expect((await product('mnu-0012')).extRemovedAt).toBeGreaterThan(0);
    // Gerçek eşitleme geri getirir
    await syncMenu();
    expect((await product('mnu-0012')).extRemovedAt).toBeNull();
  });

  it('bu şubede listelenmeyen yeni kalem için ürün açılmaz', async () => {
    const item = { ...site.menu.categories[0]!.items[0]!, id: 'mnu-7001', name: 'Yalnız Tuzla' };
    site.menu = { ...site.menu, categories: site.menu.categories.map((c, i) => (i === 0 ? { ...c, items: [...c.items, item] } : c)) };
    site.panelExtra.push({ id: 'mnu-7001', isActive: false, priceMinor: 10000, priceMinorL: 0 });
    site.panelListed.set('mnu-7001', false);
    const r = await syncMenu();
    expect(r.preview?.changes.some((c) => c.extId === 'mnu-7001')).toBe(false);
    expect(await product('mnu-7001')).toBeUndefined();
    site.panelListed.clear();
  });

  it('alanları göndermeyen eski site: yalnız sitede silinen kalemin ürünü kaldırılır (menü yönetimi §6.5)', async () => {
    await syncMenu();
    // mnu-7001 yeni kalem olarak gelir (listed alanı yok); kaldırılmış ürün yok
    expect(await kaldirilanlar()).toEqual([]);
    // Eski site `listed` ve `archived` göndermez; sitede silinen kalem eksiksiz listede hiç yoktur
    site.panelMissing.add('mnu-0016');
    try {
      expect(site.panelListed.size).toBe(0);
      const r = await syncMenu();
      expect(r.result?.removed).toBe(1);
      expect(await kaldirilanlar()).toEqual(['mnu-0016']);
    } finally {
      site.panelMissing.clear();
    }
    await syncMenu();
    expect(await kaldirilanlar()).toEqual([]);
  });

  it('bozuk kalem varken liste eksiksiz sayılmaz: listede olmayan kalemin ürünü kaldırılmaz', async () => {
    // Gerçek imzalı okuma: bir kalemin Satışta bilgisi bozuk (metin), başka bir kalem listede yok
    site.panelExtra.push({ id: 'mnu-bozuk', isActive: 'evet' as unknown as boolean, priceMinor: 1000, priceMinorL: 0 });
    site.panelMissing.add('mnu-0016');
    try {
      const r = await syncMenu();
      expect(r.status).toBe('uygulandi');
      expect(r.result?.removed).toBe(0);
      expect(await kaldirilanlar()).toEqual([]);
    } finally {
      site.panelExtra = site.panelExtra.filter((i) => i.id !== 'mnu-bozuk');
      site.panelMissing.clear();
    }
    await syncMenu();
    expect(await kaldirilanlar()).toEqual([]);
  });
});

describe('kasada satış ve Tükendi', () => {
  it('kaldırılan ürün kasada yeni kaleme eklenmez ve kasadan satışa açılmaz', async () => {
    site.panelListed.set('mnu-0013', false);
    site.panelActive.set('mnu-0013', false);
    await syncMenu();
    const p = await product('mnu-0013');
    const o = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah' });
    const add = await h.call<{ code: string; error: string }>('kasa', 'POST', `/orders/${o.id}/items`, { items: [{ productId: p.id, qty: 1, ...(p.priceL != null ? { size: 'M' } : {}) }] });
    expect(add.status).toBe(409);
    expect(add.json.code).toBe('removed');
    const open = await tap('mudur', p.id, true);
    expect(open.status).toBe(409);
    expect(open.json.code).toBe('removed');
    // Satışa aç isteği siteye hiç gitmedi
    expect(site.menuPosts.some((x) => x.id === 'mnu-0013')).toBe(false);
    site.panelListed.clear();
    site.panelActive.set('mnu-0013', true);
    await syncMenu();
  });

  it('açık adisyondaki kalemin ürünü sonradan kaldırılsa da adisyon ödenir ve kapanır', async () => {
    const p = await product('mnu-0017');
    const o = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah' });
    const d = await h.ok<OrderDTO>('kasa', 'POST', `/orders/${o.id}/items`, { items: [{ productId: p.id, qty: 1, ...(p.priceL != null ? { size: 'M' } : {}) }] });
    site.panelListed.set('mnu-0017', false);
    site.panelActive.set('mnu-0017', false);
    try {
      await syncMenu();
      expect((await product('mnu-0017')).extRemovedAt).toBeGreaterThan(0);
      const nakit = h.boot.paymentMethods.find((m) => m.name === 'Nakit')!;
      const paid = await h.call<{ order: OrderDTO; closed: boolean }>('kasa', 'POST', `/orders/${o.id}/payments`, { methodId: nakit.id, amount: d.total - d.paid });
      expect(paid.status).toBe(200);
      expect(paid.json.closed).toBe(true);
      expect(paid.json.order).toMatchObject({ paid: d.total, status: 'kapali' });
    } finally {
      site.panelListed.clear();
      site.panelActive.set('mnu-0017', true);
      await syncMenu();
    }
  });

  it('porsiyonu biten kaldırılmış ürün: kalem iptali ve porsiyon doldurma yalnız sayacı yazar, satışa açmaz, siteye yazım yok', async () => {
    const { db, schema } = await import('../server/db/client');
    const { eq } = await import('drizzle-orm');
    const p = await product('mnu-0018');
    const o = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah' });
    const d = await h.ok<OrderDTO>('kasa', 'POST', `/orders/${o.id}/items`, { items: [{ productId: p.id, qty: 1, ...(p.priceL != null ? { size: 'M' } : {}) }] });
    site.panelListed.set('mnu-0018', false);
    site.panelActive.set('mnu-0018', false);
    const acmalar = () =>
      db
        .select()
        .from(schema.outbox)
        .all()
        .filter((r) => (r.payload as { id?: string; isActive?: boolean }).id === 'mnu-0018' && (r.payload as { isActive?: boolean }).isActive === true).length +
      site.menuPosts.filter((x) => x.id === 'mnu-0018' && x.isActive === true).length;
    try {
      await syncMenu();
      // Porsiyonla izleniyor ve bitti (kalem satılmış sayılır)
      db.update(schema.products).set({ portionsLeft: 0 }).where(eq(schema.products.id, p.id)).run();
      const once = acmalar();
      // Hazırlanmamış kalem iptal edilir: porsiyon geri gelir, ürün kapalı ve kaldırılmış kalır
      await h.ok('patron', 'POST', `/orders/${o.id}/items/${d.items[0]!.id}/void`, { reason: 'Müşteri vazgeçti' });
      expect(await product('mnu-0018')).toMatchObject({ portionsLeft: 1, active: false, soldOutBy: 'site' });
      expect((await product('mnu-0018')).extRemovedAt).toBeGreaterThan(0);
      // Porsiyon doldurma da açmaz
      db.update(schema.products).set({ portionsLeft: 0 }).where(eq(schema.products.id, p.id)).run();
      const r = await h.ok<{ ok: boolean; site?: string }>('mudur', 'PATCH', `/admin/products/${p.id}`, { portionsLeft: 6 });
      expect(r.site).toBeUndefined();
      expect(await product('mnu-0018')).toMatchObject({ portionsLeft: 6, active: false, soldOutBy: 'site' });
      expect(acmalar()).toBe(once);
    } finally {
      db.update(schema.products).set({ portionsLeft: null }).where(eq(schema.products.id, p.id)).run();
      site.panelListed.clear();
      site.panelActive.set('mnu-0018', true);
      await syncMenu();
    }
  });

  it('S3b: internetsizken kuyruğa giren "Satışa aç" 409 not_listed alınca ürün kasada da kapanır ve kaldırılır, not anlaşılır', async () => {
    const { flushSiteOutbox, siteOutboxStatus, NOT_LISTED_TEXT } = await import('../server/sync/site-outbox');
    const p = await product('mnu-0014');
    // Kasiyer Tükendi yapar (site yazıldı)
    expect((await tap('kasa', p.id, false)).json.site).toBe('guncellendi');
    // İnternet gider; kasiyer satışa açar: kasada hemen açık, yazım kuyrukta
    site.offline = true;
    expect((await tap('kasa', p.id, true)).json).toEqual({ site: 'kuyrukta', neden: 'internet' });
    expect((await product('mnu-0014')).active).toBe(true);
    // Bu arada panel ürünü bu şubenin menüsünden çıkardı
    site.panelListed.set('mnu-0014', false);
    site.offline = false;
    (await import('../server/lib/internet')).resetInternet();
    expect(await flushSiteOutbox()).toEqual({ sent: 0, failed: 1 });
    const after = await product('mnu-0014');
    expect([after.active, after.soldOutBy]).toEqual([false, 'site']);
    expect(after.extRemovedAt).toBeGreaterThan(0);
    expect(siteOutboxStatus()).toMatchObject({ rejected: 1, lastError: `${NOT_LISTED_TEXT}; kasada da kapatıldı` });
    expect((await audit('product.sold_out'))[0]).toBe(`${after.name} bu şubenin menüsünde değil (Asil yönetim panelinden eklenir); Kasa kullanıcısının internetsizken yaptığı satışa açma geri alındı`);
    // Yeniden denenmez
    expect(await flushSiteOutbox()).toEqual({ sent: 0, failed: 0 });
    site.panelListed.clear();
  });

  it('internet varken "Satışa aç" 409 not_listed: kasada değişmez, metin anlaşılır', async () => {
    const p = await product('mnu-0015');
    expect((await tap('kasa', p.id, false)).json.site).toBe('guncellendi');
    site.panelListed.set('mnu-0015', false);
    const r = await tap('kasa', p.id, true);
    expect(r.status).toBe(409);
    expect(r.json.code).toBe('not_listed');
    expect(r.json.error).toBe("Bu ürün bu şubenin menüsünde değil; Asil yönetim panelinden eklenir; AsilPOS'ta da değiştirilmedi");
    expect([(await product('mnu-0015')).active, (await product('mnu-0015')).soldOutBy]).toEqual([false, TUKENDI_KASA]);
    site.panelListed.clear();
  });
});

describe('Tuzla Tükendi notu', () => {
  it('açılış verisinde anaSube sitenin homeBranch\'ından; göndermeyen sitede alan yok', async () => {
    expect((await boot()).integrations.anaSube).toBeUndefined();
    site.panelTop = { homeBranch: 'tuzla' };
    await syncMenu();
    expect((await boot()).integrations.anaSube).toBe(false);
    const { updateSettings } = await import('../server/lib/settings');
    try {
      updateSettings({ branchId: 'tuzla' });
      expect((await boot()).integrations.anaSube).toBe(true);
    } finally {
      updateSettings({ branchId: 'marina' });
      site.panelTop = {};
    }
  });

  it('bildirim: ana şubede uygulama ve web de, öbür şubede yalnız o şube; bilinmiyorsa bugünkü metin', () => {
    const ok: AvailabilityResultDTO = { site: 'guncellendi' };
    expect(availabilityNotice('Latte', false, ok, { anaSube: true, subeAdi: 'Tuzla' })).toEqual({ tone: 'ok', text: 'Latte tükendi: kasada, uygulamada ve webde' });
    expect(availabilityNotice('Latte', false, ok, { anaSube: false, subeAdi: 'Marina' })).toEqual({ tone: 'ok', text: 'Latte tükendi (yalnız Marina)' });
    expect(availabilityNotice('Latte', false, ok)).toEqual({ tone: 'ok', text: 'Latte tükendi; site ve uygulama da güncellendi' });
    expect(availabilityNotice('Latte', true, ok, { anaSube: true })).toEqual({ tone: 'ok', text: 'Latte satışa açıldı; site ve uygulama da güncellendi' });
    // Kuyruktaki yazım bugünkü uyarıyla (internet yok)
    expect(availabilityNotice('Latte', false, { site: 'kuyrukta', neden: 'internet' }, { anaSube: true }).tone).toBe('warn');
    expect(ANA_SUBE_TUKENDI_NOTU).toBe('Bu şube uygulamanın ve webin şubesi: burada tükenen ürün uygulamada ve webde de satılmaz.');
  });
});

describe('Asil yönetim panelinde aç (M-A4, extId ile)', () => {
  const panel = { adres: 'https://ladmin.laffogato.net', sube: 'marina' };
  it('panelden gelen ürün kalem kimliğiyle, siteden gelen site kimliğiyle; yerel üründe ve panelsiz kasada yok', () => {
    expect(panelUrunAdresi({ extSource: 'panel', extId: '184', siteMenuId: 'mnu-0001' }, panel)).toBe('https://ladmin.laffogato.net/panel/urunler?kalem=184&sube=marina');
    expect(panelUrunAdresi({ extSource: 'laffogato', extId: 'mnu-0001', siteMenuId: 'mnu-0001' }, panel)).toBe('https://ladmin.laffogato.net/panel/urunler?site=mnu-0001&sube=marina');
    // Alanı tanımayan eski sunucu: siteden gelenin kimliği kendi kimliği
    expect(panelUrunAdresi({ extSource: 'laffogato', extId: 'mnu-0002' }, { adres: 'https://ladmin.laffogato.net/', sube: null })).toBe('https://ladmin.laffogato.net/panel/urunler?site=mnu-0002');
    expect(panelUrunAdresi({ extSource: null, extId: null }, panel)).toBeNull();
    expect(panelUrunAdresi({ extSource: 'laffogato', extId: 'mnu-0001' }, null)).toBeNull();
    expect(panelUrunAdresi({ extSource: 'laffogato', extId: 'mnu-0001' }, { adres: 'javascript:alert(1)', sube: null })).toBeNull();
  });
});

describe('K2 notu (c): panel eşitlemesinde kategori yalnız gerektiğinde açılır', () => {
  it('değişmeyen ya da şubenin menüsünden kalkan üründe kategori açılmaz; menüde ve değişen üründe açılır', async () => {
    const pm = await import('../server/sync/panel-menu');
    const { db, schema, tx } = await import('../server/db/client');
    const { eq } = await import('drizzle-orm');
    const liste = (items: { id: string; category: string; rev: number; onMenu?: boolean }[], categories: { key: string; name: string }[]) => {
      const r = pm.panelMenuOku(
        {
          version: 1,
          sube: 'marina',
          kaynak: 'karma',
          isaret: '1.0',
          complete: true,
          categories: categories.map((c, i) => ({ ...c, sort: i })),
          items: items.map((i) => ({ id: i.id, rev: i.rev, name: `Ürün ${i.id}`, category: i.category, kdv: 10, priceMinor: 5000, priceMinorL: 0, onMenu: i.onMenu ?? true, siteMenuId: null })),
        },
        'marina',
      );
      if (!r.ok) throw new Error(r.hata);
      return r.liste;
    };
    const uygula = (l: ReturnType<typeof liste>) => tx((t) => pm.applyPanelMenu(t, l, { now: Date.now(), oncekiEksik: [], barStationId: null }));
    const panelKategorileri = () => db.select().from(schema.categories).where(eq(schema.categories.extSource, 'panel')).all();
    const urun = (id: string) => db.select().from(schema.products).where(eq(schema.products.extId, id)).all().find((p) => p.extSource === 'panel')!;

    // İlk geliş: kategori açılır, ürünler oraya
    uygula(liste([{ id: '501', category: 'pc-1', rev: 1 }, { id: '502', category: 'pc-1', rev: 1 }], [{ key: 'pc-1', name: 'Tatlılar' }]));
    const tatlilar = panelKategorileri().find((c) => c.extKey === 'pc-1')!;
    expect(urun('501').categoryId).toBe(tatlilar.id);
    const sayi = panelKategorileri().length;

    // Değişmeyen ürün (rev aynı) kasada karşılığı olmayan bir kategoriyle gelir: kategori açılmaz, ürün yerinde kalır
    const r1 = uygula(liste([{ id: '501', category: 'pc-9', rev: 1 }, { id: '502', category: 'pc-1', rev: 1 }], [{ key: 'pc-1', name: 'Tatlılar' }, { key: 'pc-9', name: 'Yeni raf' }]));
    expect(panelKategorileri()).toHaveLength(sayi);
    expect(urun('501').categoryId).toBe(tatlilar.id);
    expect(r1.changes).toEqual([]);

    // Şubenin menüsünden kalkan ürün başka bir kategoriyle gelir (rev artmış): kategori açılmaz, ürün kaldırılır, yerinde kalır
    uygula(liste([{ id: '501', category: 'pc-8', rev: 2, onMenu: false }, { id: '502', category: 'pc-1', rev: 1 }], [{ key: 'pc-1', name: 'Tatlılar' }, { key: 'pc-8', name: 'Kış' }]));
    expect(panelKategorileri()).toHaveLength(sayi);
    expect(urun('501')).toMatchObject({ categoryId: tatlilar.id });
    expect(urun('501').extRemovedAt).toBeGreaterThan(0);

    // Menüde olan ve panelde değişen ürün yeni kategoriyle gelir: kategori açılır, ürün oraya geçer
    const r2 = uygula(liste([{ id: '501', category: 'pc-1', rev: 2, onMenu: false }, { id: '502', category: 'pc-7', rev: 2 }], [{ key: 'pc-1', name: 'Tatlılar' }, { key: 'pc-7', name: 'Kurabiyeler' }]));
    const kurabiye = panelKategorileri().find((c) => c.extKey === 'pc-7')!;
    expect(panelKategorileri()).toHaveLength(sayi + 1);
    expect(urun('502').categoryId).toBe(kurabiye.id);
    expect(r2.changes.find((c) => c.extId === '502')).toMatchObject({ kind: 'kategori', detail: 'Tatlılar → Kurabiyeler' });
  });
});
