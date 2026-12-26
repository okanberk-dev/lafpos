import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { type Harness, startApp } from './harness';
import { kalem, PANEL_ADRESI, type SahteMenuPaneli, sahteMenuPaneli } from './sahte-panel-menu';

/**
 * Panelin mağaza alanları (KP-22a; az kalan eşiği ve son bilinen yer dahil) kafe kasasında hiçbir şeyi değiştirmez (Tuzla ve Marina): altı alanı taşıyan liste ile
 * taşımayan liste aynı menü kaydını, aynı ürün satırını, aynı denetim kaydını ve aynı isteği üretir; kayda mağaza izi girmez,
 * ürünün barkodu kasanın alanı olarak kalır. Mağaza kasası tests/panel-magaza-alanlari.test.ts'te
 */
const ANAHTAR = 'm'.repeat(44);
const KATEGORI = 'pc-14';
/** Altı alanı ve vergi kodunu taşıyan kalem; kimliği perakende kimliği biçiminde (panel kafeye böyle kalem göndermez) */
const NEVRESIM = {
  id: 'r184',
  rev: 3,
  name: 'Duvet Cover Set Beige King',
  category: KATEGORI,
  kdv: 10,
  priceMinor: 199000,
  priceMinorL: 0,
  onMenu: true,
  sort: 0,
  image: null,
  siteMenuId: null,
  updatedAt: '2026-12-14T09:12:00.000Z',
  barcode: '8680000000013',
  sku: 'MC-DCS-BEJ-200',
  grup: 'MC-DCS',
  nitelikler: [{ name: 'Colour', value: 'Beige' }],
  birim: 'takim',
  taxCode: 'B',
  listPriceMinor: 284000,
  azEsigi: 10,
  raf: 'Raf 3 · Arka depo: R1',
};
const BOS_SUTUNLAR = { barcode: null, sku: null, groupCode: null, attributes: null, saleUnit: null, listPrice: null, lowStockLimit: null, shelfText: null };

let h: Harness;
let panel: SahteMenuPaneli;
let client: typeof import('../server/db/client');
let pm: typeof import('../server/sync/panel-menu');
let baglanti: typeof import('../server/sync/baglanti-dagitim');
let settings: typeof import('../server/lib/settings');

let saatMs = Date.now();
const saat = () => (saatMs += 61_000);
const urun = (extId: string) => client.db.select().from(client.schema.products).where(and(eq(client.schema.products.extSource, 'panel'), eq(client.schema.products.extId, extId))).get();
const sutunlar = (extId: string) => {
  const p = urun(extId)!;
  return { barcode: p.barcode, sku: p.sku, groupCode: p.groupCode, attributes: p.attributes, saleUnit: p.saleUnit, listPrice: p.listPrice, lowStockLimit: p.lowStockLimit, shelfText: p.shelfText };
};
const durum = () => client.db.select().from(client.schema.syncState).where(eq(client.schema.syncState.key, 'panel.menu')).get()?.value as Record<string, unknown>;
const sonDenetim = () => client.db.select().from(client.schema.auditLog).all().filter((a) => a.action === 'menu.sync').at(-1)!;
const cek = () => pm.panelMenuEsitle({ now: saat() });
const yenidenBaslat = async () => {
  pm.resetPanelMenu();
  expect(pm.panelMenuGerekli(saat())).toBe('yeniden-baslama');
  return pm.panelMenuEsitle({ now: saatMs });
};

beforeAll(async () => {
  panel = sahteMenuPaneli({ anahtar: ANAHTAR, kaynak: 'karma', hiz: 100_000 });
  vi.stubGlobal('fetch', panel.fetch);
  h = await startApp();
  client = await import('../server/db/client');
  const { env } = await import('../server/env');
  Object.assign(env, { lafmaliyetUrl: PANEL_ADRESI, lafmaliyetToken: ANAHTAR });
  settings = await import('../server/lib/settings');
  settings.updateSettings({ demoMode: false, okcProvider: 'kapali' });
  pm = await import('../server/sync/panel-menu');
  baglanti = await import('../server/sync/baglanti-dagitim');
  await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
}, 60_000);
afterAll(() => {
  vi.unstubAllGlobals();
  h?.cleanup();
});

describe('kafe kasası: hiçbir şey değişmez', () => {
  /** Sürekli değişen anlar dışında menü kaydı */
  const kayit = () => JSON.stringify(durum(), (k, v) => (/At$/.test(k) ? undefined : v));

  it('altı alanı taşıyan liste ile taşımayan liste aynı kaydı, aynı ürünü, aynı isteği üretir', async () => {
    const { barcode, sku, grup, nitelikler, birim, taxCode, listPriceMinor, azEsigi, raf, ...cekirdek } = NEVRESIM;
    const alanlar = { barcode, sku, grup, nitelikler, birim, taxCode, listPriceMinor, azEsigi, raf };
    const dene = async (ek: Record<string, unknown>) => {
      // Her deneme baştan: ürünler ve menü kaydı silinir, işaret aynı
      client.db.delete(client.schema.products).where(eq(client.schema.products.extSource, 'panel')).run();
      settings.setSyncState('panel.menu', { kip: 'karma', kipAt: Date.now(), alan: true });
      pm.resetPanelMenu();
      panel.n = 40;
      await baglanti.pullConnections();
      panel.items = [kalem('901', 'Konser bileti', 25000, { category: KATEGORI, ...ek }), { ...cekirdek, ...ek }];
      const once = panel.menuIstekleri().length;
      expect(await cek()).toMatchObject({ durum: 'uygulandi', status: 200 });
      expect(await yenidenBaslat()).toMatchObject({ durum: 'degismedi', status: 304 });
      const satir = (id: string) => ({ ...urun(id), id: null, categoryId: null, createdAt: null, updatedAt: null, syncedAt: null });
      return { kayit: kayit(), urunler: [satir('901'), satir('r184')], istekler: panel.menuIstekleri().slice(once), denetim: [sonDenetim().message, sonDenetim().severity] };
    };
    const alanli = await dene(alanlar);
    const alansiz = await dene({});
    expect(alanli).toEqual(alansiz);
    // Menü kaydı bu işten önceki haliyle, anahtar sırası dahil (mağaza izi yok)
    expect(alanli.kayit).toBe('{"kip":"karma","alan":true,"istenen":"karma","isaret":"40.0","uygulanan":"40.0","gorulen":"40.0","eksik":[],"lastError":null,"lastChanges":2,"not":null,"uyari":null}');
    expect(sutunlar('r184')).toEqual(BOS_SUTUNLAR);
    expect(durum()).not.toHaveProperty('magazaIzi');
    expect(durum()).not.toHaveProperty('magazaCakisma');
    expect(alanli.istekler.map((i) => [i.ifNoneMatch, i.status])).toEqual([[null, 200], ['"40.0"', 304]]);
    expect(Object.keys(alanli.istekler[0]!.sorgu).sort()).toEqual(['kip', 'sube']);
  });

  it('listenin kendisi de aynı: mağaza alanı okunmaz, liste mağaza işareti taşımaz', () => {
    const govde = (item: unknown) => ({ version: 1, sube: 'marina', kaynak: 'karma', isaret: '1.0', complete: true, categories: panel.categories, items: [item] });
    const r = pm.panelMenuOku(govde(NEVRESIM), 'marina');
    expect(r.ok && r.liste).not.toHaveProperty('magaza');
    expect(r.ok && r.liste.items[0]).not.toHaveProperty('magaza');
  });

  it('panelden gelen ürünün barkodu kafede kasanındır: yazılır, eşitleme dokunmaz', async () => {
    expect((await h.call('patron', 'PATCH', `/admin/products/${urun('r184')!.id}`, { barcode: '111' })).status).toBe(200);
    panel.degistir((p) => (p.items = [{ ...NEVRESIM, rev: 4, priceMinor: 210000 }]));
    expect(await cek()).toMatchObject({ durum: 'uygulandi' });
    expect(urun('r184')).toMatchObject({ price: 210000, barcode: '111', sku: null });
  });
});
