import { createElement, type FC } from 'react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { and, eq } from 'drizzle-orm';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { paraAyarla } from '@shared/money';
import type { ProductDTO } from '@shared/types';
import { panelMagazaUrunu, perakendeKimligiMi } from '@shared/urun-kaynagi';
import { vergiAyarla } from '@shared/vergi';
import { type Harness, startApp } from './harness';
import { PANEL_ADRESI, type SahteMenuPaneli, sahteMenuPaneli } from './sahte-panel-menu';

/**
 * Panelin mağaza kalemi (KP-22a; docs/03-ENTEGRASYON.md §4e "Mağaza kalemi"; server/sync/panel-magaza.ts): barkod, stok
 * kodu, grup kodu, nitelikler, satış birimi ve liste fiyatı panelden kasaya iner ve okutulan ürün bulunur. Kalemler panelin
 * gönderdiği biçimde (panel src/lib/perakende/kasa-menu.ts `perakendeMenuIcerigi`; docs/ASILPOS.md › Mağaza kalemi): alan
 * yalnız doluyken yazılır, alanın olmaması panelde boş demektir. Panelin sayısal kimlikli satış kaleminde alanlar
 * okunmaz; kafe kasası tests/panel-magaza-alanlari-kafe.test.ts'te
 */
const ANAHTAR = 'm'.repeat(44);
const KE_VERGI = { varsayilan: 'B', kodlar: [{ kod: 'B', oran: 16 }, { kod: 'C', oran: 0 }, { kod: 'A', oran: 0, muaf: true as const }] };
const KE = { v: 1, ulke: 'KE', isTuru: 'perakende', sektor: 'ev_yasam', paraBirimi: 'KES', yerel: 'en-KE', kesir: 0, dil: 'en', vergi: KE_VERGI, ozellikler: ['barkod'] };
const KATEGORI = 'rk-2c0ba0223b0d4456';

/**
 * Panelin kendi kodunun (`perakendeMenuIcerigi`) bu satır için ürettiği kalem, alan alan ve anahtar sırasıyla aynı:
 * bütün alanlar dolu
 */
const NEVRESIM = {
  id: 'r184',
  rev: 3,
  name: 'Duvet Cover Set Beige King',
  category: KATEGORI,
  kdv: 16,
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
  nitelikler: [
    { name: 'Colour', value: 'Beige' },
    { name: 'Size', value: '200x220' },
  ],
  birim: 'takim',
  taxCode: 'B',
  listPriceMinor: 284000,
};
const NEVRESIM_SUTUNLARI = {
  barcode: '8680000000013',
  sku: 'MC-DCS-BEJ-200',
  groupCode: 'MC-DCS',
  attributes: '[{"name":"Colour","value":"Beige"},{"name":"Size","value":"200x220"}]',
  saleUnit: 'takim',
  listPrice: 284000,
};
const BOS_SUTUNLAR = { barcode: null, sku: null, groupCode: null, attributes: null, saleUnit: null, listPrice: null };
/** Panelin alanları boş ürünü: yedi anahtarın hiçbiri yok */
const sade = (id: string, name: string, priceMinor: number, ek: Record<string, unknown> = {}) => ({
  id,
  rev: 1,
  name,
  category: KATEGORI,
  kdv: 16,
  priceMinor,
  priceMinorL: 0,
  onMenu: true,
  sort: 0,
  image: null,
  siteMenuId: null,
  updatedAt: '2026-12-14T09:12:00.000Z',
  ...ek,
});

let h: Harness;
let panel: SahteMenuPaneli;
let client: typeof import('../server/db/client');
let pm: typeof import('../server/sync/panel-menu');
let pp: typeof import('../server/sync/panel-profil');
let baglanti: typeof import('../server/sync/baglanti-dagitim');
let settings: typeof import('../server/lib/settings');

let saatMs = Date.now();
const saat = () => (saatMs += 61_000);
const urun = (extId: string) => client.db.select().from(client.schema.products).where(and(eq(client.schema.products.extSource, 'panel'), eq(client.schema.products.extId, extId))).get();
const sutunlar = (extId: string) => {
  const p = urun(extId);
  return p && { barcode: p.barcode, sku: p.sku, groupCode: p.groupCode, attributes: p.attributes, saleUnit: p.saleUnit, listPrice: p.listPrice };
};
const durum = () => client.db.select().from(client.schema.syncState).where(eq(client.schema.syncState.key, 'panel.menu')).get()?.value as Record<string, unknown>;
const denetim = () => client.db.select().from(client.schema.auditLog).all().filter((a) => a.action === 'menu.sync');
const sonDenetim = () => denetim().at(-1)!;
const sonIstek = () => panel.menuIstekleri().at(-1)!;
const cek = () => pm.panelMenuEsitle({ now: saat() });
/** Kasa yeniden başladı: süreç belleği boş, sıradaki olağan çekim */
const yenidenBaslat = async () => {
  pm.resetPanelMenu();
  expect(pm.panelMenuGerekli(saat())).toBe('yeniden-baslama');
  return pm.panelMenuEsitle({ now: saatMs });
};
const listele = async (items: unknown[]) => {
  panel.degistir((p) => (p.items = items));
  return cek();
};
const okut = (kod: string) => h.call<{ product?: ProductDTO; code?: string }>('kasa', 'GET', `/urunler/barkod?kod=${encodeURIComponent(kod)}`);
const duzenle = (extId: string, govde: Record<string, unknown>) => h.call<{ code?: string; kural?: string; error?: string }>('patron', 'PATCH', `/admin/products/${urun(extId)!.id}`, govde);
const yerelUrun = async (name: string, ek: Record<string, unknown>) => {
  const categoryId = client.db.select().from(client.schema.categories).all()[0]!.id;
  return (await h.ok<{ id: string }>('patron', 'POST', '/admin/products', { name, categoryId, price: 100000, kdvRate: 0, ...ek })).id;
};
/** Ürünler ve menü kaydı baştan; kip `karma`, panel menü gönderiyor */
async function temizle() {
  client.db.delete(client.schema.productOptionGroups).run();
  client.db.delete(client.schema.products).run();
  settings.setSyncState('panel.menu', { kip: 'karma', kipAt: Date.now(), alan: true });
  panel.kaynak = 'karma';
  panel.sayfa = 2000;
  panel.items = [];
  panel.n += 1;
  pm.resetPanelMenu();
  await baglanti.pullConnections();
}

beforeAll(async () => {
  panel = sahteMenuPaneli({ anahtar: ANAHTAR, kaynak: 'karma', hiz: 100_000 });
  panel.categories = [{ key: KATEGORI, name: 'Bed Linen > Duvet Covers', sort: 1 }];
  vi.stubGlobal('fetch', panel.fetch);
  h = await startApp();
  client = await import('../server/db/client');
  const { env } = await import('../server/env');
  Object.assign(env, { lafmaliyetUrl: PANEL_ADRESI, lafmaliyetToken: ANAHTAR });
  settings = await import('../server/lib/settings');
  settings.updateSettings({ demoMode: false, okcProvider: 'kapali' });
  pm = await import('../server/sync/panel-menu');
  pp = await import('../server/sync/panel-profil');
  baglanti = await import('../server/sync/baglanti-dagitim');
}, 60_000);
afterAll(() => {
  vi.unstubAllGlobals();
  paraAyarla(null);
  vergiAyarla(null);
  h?.cleanup();
});

describe('kimlik', () => {
  it('yalnız panelin perakende kimliği (r<numara>) mağaza kalemidir', () => {
    for (const id of ['r1', 'r184', 'r2000000']) expect(perakendeKimligiMi(id), id).toBe(true);
    for (const id of ['184', 'r0', 'r', 'r01', 'R184', 'xr184', 'r184a', '', null, undefined]) expect(perakendeKimligiMi(id), String(id)).toBe(false);
    expect(panelMagazaUrunu({ extSource: 'panel', extId: 'r184' })).toBe(true);
    expect(panelMagazaUrunu({ extSource: 'laffogato', extId: 'r184' })).toBe(false);
    expect(panelMagazaUrunu({ extSource: null, extId: null })).toBe(false);
  });
});

describe('mağaza kasası (Kenya)', () => {
  beforeAll(async () => {
    expect(pp.profilHaber(KE)).toBe('uygulandi');
    await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
  });
  beforeEach(temizle);

  describe('alanların yazılması', () => {
    it('panelin gerçek kalemi: altı alan yazılır; barkod, stok kodu ve GTIN-14 biçimi okutulunca ürün bulunur', async () => {
      expect(await listele([NEVRESIM])).toMatchObject({ durum: 'uygulandi', status: 200 });
      expect(sutunlar('r184')).toEqual(NEVRESIM_SUTUNLARI);
      expect(urun('r184')).toMatchObject({ name: NEVRESIM.name, price: 199000, kdvRate: 16, taxCode: 'B', extRev: 3 });
      for (const kod of ['8680000000013', '08680000000013', 'mc-dcs-bej-200']) {
        const r = await okut(kod);
        expect([r.status, r.json.product?.name], kod).toEqual([200, NEVRESIM.name]);
      }
      const dto = (await okut('8680000000013')).json.product!;
      expect(dto).toMatchObject({ extSource: 'panel', extId: 'r184', sku: 'MC-DCS-BEJ-200', groupCode: 'MC-DCS', attributes: NEVRESIM.nitelikler, saleUnit: 'takim', listPrice: 284000 });
      expect(durum().uyari).toBeNull();
    });

    it('vergi kodu panelin kodundan: B, C ve muaf A; oranıyla çelişen kod kalemi bugünkü gibi atlatır', async () => {
      await listele([
        sade('r1', 'Towel', 50000, { taxCode: 'B' }),
        sade('r2', 'Maize', 40000, { kdv: 0, taxCode: 'C' }),
        sade('r3', 'School Book', 30000, { kdv: 0, taxCode: 'A' }),
        sade('r4', 'Broken', 30000, { kdv: 0, taxCode: 'B' }),
      ]);
      expect(['r1', 'r2', 'r3'].map((id) => [urun(id)!.kdvRate, urun(id)!.taxCode])).toEqual([[16, 'B'], [0, 'C'], [0, 'A']]);
      expect(urun('r4')).toBeUndefined();
      expect(durum().uyari).toMatch(/Broken: vergi kodu geçersiz \(B\)/);
    });

    it('alan gelmezse panelde boştur: sütun boşalır, denetim kaydı eski değeri söyler', async () => {
      await listele([NEVRESIM]);
      expect(await listele([sade('r184', NEVRESIM.name, 199000, { rev: 4 })])).toMatchObject({ durum: 'uygulandi' });
      expect(sutunlar('r184')).toEqual(BOS_SUTUNLAR);
      expect((await okut('8680000000013')).status).toBe(404);
      const { message, data } = sonDenetim();
      expect(message).toMatch(/2 değişiklik \(1 fiyat, 1 mağaza bilgisi\); fiyat: Duvet Cover Set Beige King liste fiyatı KES\u00a02,840 → yok$/);
      const detay = (data as { changes: { kind: string; detail: string }[] }).changes.find((c) => c.kind === 'magaza')!.detail;
      expect(detay).toBe('barkod 8680000000013 → yok, stok kodu MC-DCS-BEJ-200 → yok, grup kodu MC-DCS → yok, nitelikler Colour: Beige, Size: 200x220 → yok, satış birimi Takım → yok');
    });

    it('yalnız mağaza bilgisi değişince de yazılır (rev aynı): liste fiyatı eski → yeni, fiyat gibi', async () => {
      await listele([NEVRESIM]);
      await listele([{ ...NEVRESIM, birim: 'adet', listPriceMinor: 250000 }]);
      expect(urun('r184')).toMatchObject({ saleUnit: 'adet', listPrice: 250000, extRev: 3 });
      expect(sonDenetim().message).toMatch(/2 değişiklik \(1 fiyat, 1 mağaza bilgisi\); fiyat: Duvet Cover Set Beige King liste fiyatı KES\u00a02,840 → KES\u00a02,500$/);
      // Aynı liste yeniden: hiçbir satır yazılmaz, kayıt düşmez
      const n = denetim().length;
      panel.n++;
      expect(await cek()).toMatchObject({ durum: 'degismedi', status: 200 });
      expect(denetim()).toHaveLength(n);
    });

    it('boş metin, null ve boş liste de panelde boştur: yalnız o sütun boşalır, uyarı yok, kalem ve listenin öteki kalemleri yazılır', async () => {
      const boslar: [string, unknown, keyof typeof NEVRESIM_SUTUNLARI][] = [
        ['birim', [], 'saleUnit'],
        ['birim', '', 'saleUnit'],
        ['birim', null, 'saleUnit'],
        ['barcode', [], 'barcode'],
        ['sku', '', 'sku'],
        ['grup', [], 'groupCode'],
        ['nitelikler', [], 'attributes'],
        ['listPriceMinor', null, 'listPrice'],
      ];
      for (const [alan, deger, sutun] of boslar) {
        await listele([NEVRESIM]);
        expect(sutunlar('r184'), alan).toEqual(NEVRESIM_SUTUNLARI);
        const r = await listele([{ ...NEVRESIM, [alan]: deger }, sade('r2', 'Towel', 50000, { barcode: '6002' })]);
        const ne = `${alan} ${JSON.stringify(deger)}`;
        expect(r, ne).toMatchObject({ durum: 'uygulandi', status: 200, atlanan: [] });
        expect(sutunlar('r184'), ne).toEqual({ ...NEVRESIM_SUTUNLARI, [sutun]: null });
        expect(urun('r2')?.barcode, ne).toBe('6002');
        expect(durum().uyari, ne).toBeNull();
        expect(durum().uygulanan, ne).toBe(panel.isaret());
      }
    });

    it('değerler kasanın saklanan biçimine çevrilir; nitelik çiftinin bilinmeyen alanı okunmaz', async () => {
      await listele([{ ...NEVRESIM, barcode: ' 868 0000 000013 ', sku: 'mc-dcs  bej', grup: 'mc-dcs ', nitelikler: [{ name: ' Colour ', value: ' Beige ', sira: 1 }] }]);
      expect(sutunlar('r184')).toEqual({ ...NEVRESIM_SUTUNLARI, sku: 'MC-DCS BEJ', attributes: '[{"name":"Colour","value":"Beige"}]' });
    });

    it('bozuk alan yalnız kendini düşürür: ürün ve öteki alanlar yazılır, uyarı nedeni söyler; sayılan kalem atlanmaz', async () => {
      const bozuklar: [string, unknown, keyof typeof NEVRESIM_SUTUNLARI, RegExp][] = [
        ['barcode', 'X'.repeat(41), 'barcode', /barkodu en çok 40 harf olabilir/],
        ['barcode', 8680000000013, 'barcode', /barkodu geçersiz \(8680000000013\)/],
        ['sku', 'S'.repeat(41), 'sku', /stok kodu en çok 40 harf olabilir/],
        ['grup', { kod: 'MC' }, 'groupCode', /grup kodu geçersiz/],
        ['nitelikler', [{ name: 'Size', value: 'S' }, { name: 'SIZE', value: 'M' }], 'attributes', /nitelikleri geçersiz/],
        ['nitelikler', Array.from({ length: 9 }, (_, i) => ({ name: `A${i}`, value: 'v' })), 'attributes', /nitelikleri geçersiz/],
        ['nitelikler', 'Colour: Beige', 'attributes', /nitelikleri geçersiz/],
        ['birim', 'litre', 'saleUnit', /satış birimi bilinmiyor \(litre\)/],
        ['listPriceMinor', 198900, 'listPrice', /liste fiyatı \(KES\u00a01,989\) satış fiyatından \(KES\u00a01,990\) küçük/],
        ['listPriceMinor', 284050, 'listPrice', /liste fiyatı tam birim değil/],
        ['listPriceMinor', 0, 'listPrice', /liste fiyatı geçersiz \(0\)/],
        ['listPriceMinor', '284000', 'listPrice', /liste fiyatı geçersiz/],
      ];
      for (const [alan, deger, sutun, neden] of bozuklar) {
        // Önce sağlam: bozuk gelen alanın kasadaki eski değeri de kalkar
        await listele([NEVRESIM]);
        expect(sutunlar('r184'), alan).toEqual(NEVRESIM_SUTUNLARI);
        const r = await listele([{ ...NEVRESIM, [alan]: deger }]);
        expect(r.atlanan, alan).toEqual([]);
        expect(sutunlar('r184'), `${alan} ${JSON.stringify(deger)}`).toEqual({ ...NEVRESIM_SUTUNLARI, [sutun]: null });
        expect(durum().uyari, alan).toMatch(neden);
        expect(durum().uyari, alan).toMatch(/^1 mağaza bilgisi geçersiz geldi, yalnız o bilgi boş bırakıldı \(Duvet Cover Set Beige King: /);
        expect(durum().uygulanan, alan).toBe(panel.isaret());
      }
      // Liste fiyatı satış fiyatına eşit olabilir (indirim gösterilmez)
      await listele([{ ...NEVRESIM, listPriceMinor: 199000 }]);
      expect([urun('r184')!.listPrice, durum().uyari]).toEqual([199000, null]);
    });

    it('atlanan kalem ile bozuk alan uyarıda birlikte; sayfalı listede bozuk alanlar birleşir', async () => {
      panel.sayfa = 2;
      await listele([
        sade('r1', 'Bir', 10000, { birim: 'litre' }),
        sade('r2', 'İki', 10000, { barcode: '6001' }),
        sade('r3', 'Üç', 10000, { kdv: 99 }),
        sade('r4', 'Dört', 10000, { barcode: '6004' }),
        sade('r5', 'Beş', 10000, { birim: 'galon' }),
      ]);
      expect(panel.menuIstekleri().slice(-3).map((i) => i.sorgu.after)).toEqual([undefined, '2', '4']);
      expect(durum().uyari).toMatch(/^1 kalem eksik ya da bozuk geldi, atlandı \(Üç: .*\)\. .*\. 2 mağaza bilgisi geçersiz geldi, .*Bir: satış birimi bilinmiyor \(litre\); Beş: satış birimi bilinmiyor \(galon\)/);
      expect([urun('r2')!.barcode, urun('r4')!.barcode]).toEqual(['6001', '6004']);
    });

    it('panelin sayısal kimlikli kalemi mağazada da kasanındır: alanlar yazılmaz, kasadaki değer kalır ve düzenlenir', async () => {
      await listele([{ ...NEVRESIM, id: '901' }]);
      expect(sutunlar('901')).toEqual(BOS_SUTUNLAR);
      expect((await duzenle('901', { barcode: '6009876543210', sku: 'TW' })).status).toBe(200);
      await listele([{ ...NEVRESIM, id: '901', rev: 9, priceMinor: 205000 }]);
      expect(urun('901')).toMatchObject({ price: 205000, barcode: '6009876543210', sku: 'TW', listPrice: null });
    });

    it('menüden kaldırılan ürün barkodunu korur; hiç gelmemiş ve menüde olmayan kalem için ürün açılmaz', async () => {
      await listele([NEVRESIM]);
      await listele([{ ...NEVRESIM, rev: 4, onMenu: false }, sade('r9', 'Hiç', 10000, { onMenu: false, barcode: '6009' })]);
      expect(urun('r184')!.extRemovedAt).not.toBeNull();
      expect(sutunlar('r184')).toEqual(NEVRESIM_SUTUNLARI);
      expect(urun('r9')).toBeUndefined();
    });
  });

  describe('az kalan eşiği (azEsigi)', () => {
    const esik = (extId: string) => urun(extId)!.lowStockLimit;

    it('alanla 0 ve 9999 dahil yazılır; alan yoksa boş', async () => {
      await listele([{ ...NEVRESIM, azEsigi: 10 }, sade('r1', 'Towel', 50000, { azEsigi: 0 }), sade('r2', 'Pillow', 50000, { azEsigi: 9999 }), sade('r3', 'Rug', 50000)]);
      expect(['r184', 'r1', 'r2', 'r3'].map(esik)).toEqual([10, 0, 9999, null]);
      expect(sutunlar('r184')).toEqual(NEVRESIM_SUTUNLARI);
      expect(durum().uyari).toBeNull();
    });

    it('yalnız eşik değişince (rev aynı) yazılır, denetim kaydına girmez; aynı değer hiçbir şey yazmaz; alan kalkınca boşalır', async () => {
      await listele([{ ...NEVRESIM, azEsigi: 10 }]);
      const n = denetim().length;
      const once = urun('r184')!;
      expect(await listele([{ ...NEVRESIM, azEsigi: 4 }])).toMatchObject({ durum: 'uygulandi', status: 200, changes: [] });
      const { updatedAt: _u, syncedAt: _s, ...sonra } = urun('r184')!;
      const { updatedAt: _u2, syncedAt: _s2, ...onceki } = once;
      expect(sonra).toEqual({ ...onceki, lowStockLimit: 4 });
      panel.n++;
      expect(await cek()).toMatchObject({ durum: 'degismedi', status: 200 });
      expect(await listele([{ ...NEVRESIM, azEsigi: 0 }])).toMatchObject({ durum: 'uygulandi' });
      expect(esik('r184')).toBe(0);
      expect(await listele([NEVRESIM])).toMatchObject({ durum: 'uygulandi' });
      expect(esik('r184')).toBeNull();
      expect(urun('r184')!.extRev).toBe(3);
      expect(denetim()).toHaveLength(n);
    });

    it('geçersiz değer alan yokmuş gibidir: eski değer kalkar, kalem ve liste yazılır, uyarı yok', async () => {
      for (const v of [-1, 10000, 2.5, '5', '', null, true, [], { n: 5 }]) {
        const ne = JSON.stringify(v);
        await listele([{ ...NEVRESIM, azEsigi: 10 }]);
        expect(esik('r184'), ne).toBe(10);
        expect(await listele([{ ...NEVRESIM, azEsigi: v }, sade('r2', 'Towel', 50000, { azEsigi: 6 })]), ne).toMatchObject({ durum: 'uygulandi', status: 200, atlanan: [] });
        expect([esik('r184'), esik('r2')], ne).toEqual([null, 6]);
        expect(sutunlar('r184'), ne).toEqual(NEVRESIM_SUTUNLARI);
        expect(durum(), ne).toMatchObject({ uyari: null, uygulanan: panel.isaret() });
      }
    });

    it('eşiği okumayan sürümden geçen kasa aynı işarette bir kez koşulsuz çeker', async () => {
      await listele([{ ...NEVRESIM, azEsigi: 10 }]);
      settings.setSyncState('panel.menu', { ...durum(), magazaIzi: `1@${panel.isaret()}` });
      client.db.update(client.schema.products).set({ lowStockLimit: null }).where(eq(client.schema.products.extId, 'r184')).run();
      expect(await yenidenBaslat()).toMatchObject({ durum: 'uygulandi', status: 200 });
      expect(esik('r184')).toBe(10);
      expect(await yenidenBaslat()).toMatchObject({ durum: 'degismedi', status: 304 });
    });

    it('panelin sayısal kimlikli kaleminde okunmaz', async () => {
      await listele([{ ...NEVRESIM, id: '901', azEsigi: 10 }]);
      expect(esik('901')).toBeNull();
    });
  });

  describe('son bilinen yer (raf)', () => {
    const YER = 'Raf 3 · Arka depo: R1, R4';
    const yer = (extId: string) => urun(extId)!.shelfText;
    const kayitli = (extId: string) => {
      const { updatedAt: _u, syncedAt: _s, ...p } = urun(extId)!;
      return p;
    };

    it('panelin yazdığı gibi saklanır; okutma, arama ve ürün listesi taşır; yeri olmayan üründe alan hiç yok', async () => {
      const uzun = `Raf ${'9'.repeat(116)}`;
      expect(uzun).toHaveLength(120);
      await listele([{ ...NEVRESIM, raf: YER }, sade('r1', 'Towel', 50000, { raf: `  ${uzun} ` }), sade('r2', 'Rug', 50000, { barcode: '6002' })]);
      expect(['r184', 'r1', 'r2'].map(yer)).toEqual([YER, uzun, null]);
      expect(sutunlar('r184')).toEqual(NEVRESIM_SUTUNLARI);
      expect(durum().uyari).toBeNull();
      expect((await okut('8680000000013')).json.product?.shelf).toBe(YER);
      expect((await okut('6002')).json.product).not.toHaveProperty('shelf');
      const ara = await h.ok<{ products: ProductDTO[] }>('kasa', 'GET', '/urunler/ara?q=duvet');
      expect(ara.products.map((p) => [p.extId, p.shelf])).toEqual([['r184', YER], ['r2', undefined], ['r1', uzun]]);
      const liste = await h.ok<{ products: ProductDTO[] }>('kasa', 'GET', '/urunler');
      expect(liste.products.filter((p) => 'shelf' in p).map((p) => p.shelf).sort()).toEqual([YER, uzun].sort());
    });

    it('yalnız yer değişince (rev aynı) sessizce yazılır ve ekranlara haber gider; aynı değer hiçbir şey yazmaz; alan kalkınca boşalır', async () => {
      const { bus } = await import('../server/lib/events');
      const olaylar: string[] = [];
      const dinle = (e: { topic: string }) => void olaylar.push(e.topic);
      await listele([{ ...NEVRESIM, raf: 'Raf 3' }]);
      const n = denetim().length;
      const once = kayitli('r184');
      bus.on('event', dinle);
      try {
        expect(await listele([{ ...NEVRESIM, raf: 'Raf 4' }])).toMatchObject({ durum: 'uygulandi', status: 200, changes: [] });
        expect(kayitli('r184')).toEqual({ ...once, shelfText: 'Raf 4' });
        expect(olaylar).toContain('menu');
        olaylar.length = 0;
        panel.n++;
        expect(await cek()).toMatchObject({ durum: 'degismedi', status: 200 });
        expect(olaylar).not.toContain('menu');
      } finally {
        bus.off('event', dinle);
      }
      expect(await listele([NEVRESIM])).toMatchObject({ durum: 'uygulandi', changes: [] });
      expect(yer('r184')).toBeNull();
      expect((await okut('8680000000013')).json.product).not.toHaveProperty('shelf');
      expect(denetim()).toHaveLength(n);
    });

    it('metin olmayan, boş ya da 120 harften uzun değer alan yokmuş gibidir: eskisi kalkar, kalem yazılır, uyarı yok', async () => {
      for (const v of ['x'.repeat(121), '', '   ', 5, null, true, [], ['Raf 3'], { ad: 'Raf 3' }]) {
        const ne = JSON.stringify(v);
        await listele([{ ...NEVRESIM, raf: 'Raf 3' }]);
        expect(yer('r184'), ne).toBe('Raf 3');
        expect(await listele([{ ...NEVRESIM, raf: v }, sade('r2', 'Towel', 50000, { raf: 'Raf 6' })]), ne).toMatchObject({ durum: 'uygulandi', status: 200, atlanan: [] });
        expect([yer('r184'), yer('r2')], ne).toEqual([null, 'Raf 6']);
        expect(durum(), ne).toMatchObject({ uyari: null, uygulanan: panel.isaret() });
      }
    });

    it('yeri okumayan sürümden geçen kasa aynı işareti bir kez koşulsuz çeker; önceki sürüme dönüp gelince de', async () => {
      await listele([{ ...NEVRESIM, raf: YER }]);
      const eskiSurum = (ek: Record<string, unknown> = {}) => settings.setSyncState('panel.menu', { ...durum(), ...ek, magazaIzi: `2@${panel.isaret()}` });
      eskiSurum();
      client.db.update(client.schema.products).set({ shelfText: null }).where(eq(client.schema.products.extId, 'r184')).run();
      const once = panel.menuIstekleri().length;
      // İz tutmasa da kendiliğinden çekim başlamaz: sıradaki olağan çekim beklenir
      expect(pm.panelMenuGerekli(saat())).toBeNull();
      expect(await yenidenBaslat()).toMatchObject({ durum: 'uygulandi', status: 200 });
      expect(yer('r184')).toBe(YER);
      expect(await yenidenBaslat()).toMatchObject({ durum: 'degismedi', status: 304 });
      expect(await yenidenBaslat()).toMatchObject({ durum: 'degismedi', status: 304 });
      expect(panel.menuIstekleri().slice(once).map((i) => [i.ifNoneMatch, i.status])).toEqual([[null, 200], [`"${panel.isaret()}"`, 304], [`"${panel.isaret()}"`, 304]]);
      // Panele yerden söz edilmez: istek bugünkü alanlarıyla
      expect(Object.keys(sonIstek().sorgu).sort()).toEqual(['kip', 'sube', 'uygulanan']);

      // Eski sürümdeyken yer panelde değişti: o sürüm işareti uygular, sütuna dokunmaz; yenisi listeyi bir kez daha okur
      panel.degistir((p) => (p.items = [{ ...NEVRESIM, raf: 'Raf 9' }]));
      eskiSurum({ uygulanan: panel.isaret(), gorulen: panel.isaret() });
      expect(await yenidenBaslat()).toMatchObject({ durum: 'uygulandi', status: 200 });
      expect(yer('r184')).toBe('Raf 9');
      expect(await yenidenBaslat()).toMatchObject({ status: 304 });
    });

    it('menüsü panelden gelmeyen kasa okuma sürümü değişti diye menü ucuna gitmez', async () => {
      await listele([{ ...NEVRESIM, raf: YER }]);
      settings.setSyncState('panel.menu', { ...durum(), kip: 'site', magazaIzi: `2@${panel.isaret()}` });
      pm.resetPanelMenu();
      const once = panel.menuIstekleri().length;
      expect(pm.panelMenuGerekli(saat())).toBeNull();
      expect(await cek()).toEqual({ durum: 'atlandi' });
      expect(panel.menuIstekleri()).toHaveLength(once);
    });

    it('panelin sayısal kimlikli kaleminde okunmaz', async () => {
      await listele([{ ...NEVRESIM, id: '901', raf: YER }]);
      expect(yer('901')).toBeNull();
    });

    it("AsilPOS Uzaktan'ın özetine girmez; yalnız yer değişince özet de değişmez", async () => {
      const { buildSnapshot, snapshotHash } = await import('../server/sync/cloud');
      await listele([{ ...NEVRESIM, raf: YER }]);
      const once = buildSnapshot(1);
      const p = once.bootstrap.products.find((x) => x.extId === 'r184')!;
      expect(p).toMatchObject({ sku: NEVRESIM.sku, saleUnit: 'takim' });
      expect(p).not.toHaveProperty('shelf');
      expect(JSON.stringify(once)).not.toContain('Raf 3');
      await listele([{ ...NEVRESIM, raf: 'Raf 8' }]);
      expect(yer('r184')).toBe('Raf 8');
      expect(snapshotHash(buildSnapshot(1))).toBe(snapshotHash(once));
    });
  });

  describe('koşullu istek ve sürüm geçişi', () => {
    it('alanları bilmeyen sürümden geçen kasa: işaret aynı olsa da ilk çekim koşulsuz, alanlar iner; sonra yine 304', async () => {
      await listele([NEVRESIM]);
      // Eski sürümün bıraktığı hal: aynı işaret uygulanmış, sütunlar boş, iz yok
      const { magazaIzi, ...eski } = durum();
      expect(magazaIzi).toBe(`3@${panel.isaret()}`);
      settings.setSyncState('panel.menu', eski);
      client.db.update(client.schema.products).set(BOS_SUTUNLAR).where(eq(client.schema.products.extId, 'r184')).run();
      expect((await okut('8680000000013')).status).toBe(404);

      const once = panel.menuIstekleri().length;
      expect(await yenidenBaslat()).toMatchObject({ durum: 'uygulandi', status: 200 });
      expect(sonIstek()).toMatchObject({ ifNoneMatch: null, status: 200, sorgu: { uygulanan: panel.isaret() } });
      expect(sutunlar('r184')).toEqual(NEVRESIM_SUTUNLARI);
      expect((await okut('8680000000013')).status).toBe(200);

      expect(await yenidenBaslat()).toMatchObject({ durum: 'degismedi', status: 304 });
      expect(sonIstek()).toMatchObject({ ifNoneMatch: `"${panel.isaret()}"`, status: 304 });
      expect(panel.menuIstekleri()).toHaveLength(once + 2);
    });

    it('iz işarete bağlı: arada alanları bilmeyen bir sürüm yeni işaret uyguladıysa liste bir kez daha okunur', async () => {
      await listele([NEVRESIM]);
      panel.degistir((p) => (p.items = [{ ...NEVRESIM, rev: 4, barcode: '8680000000099' }]));
      // Eski sürüm yeni işareti uygular, tanımadığı izi olduğu gibi bırakır
      settings.setSyncState('panel.menu', { ...durum(), uygulanan: panel.isaret(), gorulen: panel.isaret() });
      expect(await yenidenBaslat()).toMatchObject({ durum: 'uygulandi', status: 200 });
      expect([sonIstek().ifNoneMatch, urun('r184')!.barcode]).toEqual([null, '8680000000099']);
      expect(await yenidenBaslat()).toMatchObject({ status: 304 });
    });

    it('yeni tetik yok: iz tutmasa da kendiliğinden çekim başlamaz', async () => {
      await listele([NEVRESIM]);
      const { magazaIzi: _, ...eski } = durum();
      settings.setSyncState('panel.menu', eski);
      expect(pm.panelMenuGerekli(saat())).toBeNull();
    });
  });

  describe('kod başka üründe', () => {
    const uyarilar = () => denetim().filter((a) => a.severity === 'uyari');

    it('kasada açılmış ürünün barkodu: kod kasadakinde kalır, panel ürünü kodsuz gelir, çekim düşmez; bir kez denetim kaydı', async () => {
      const yerel = await yerelUrun('Eski Nevresim', { barcode: '8680000000013' });
      const n = uyarilar().length;
      expect(await listele([NEVRESIM])).toMatchObject({ durum: 'uygulandi', status: 200 });
      expect(sutunlar('r184')).toEqual({ ...NEVRESIM_SUTUNLARI, barcode: null });
      // Okutma belirsizleşmez: bugün bulduğu ürünü bulur
      const r = await okut('8680000000013');
      expect([r.status, r.json.product?.id]).toEqual([200, yerel]);
      expect(durum().uyari).toMatch(/^1 barkod ya da stok kodu başka bir üründe olduğu için yazılmadı \(Duvet Cover Set Beige King: barkod 8680000000013, “Eski Nevresim” ürününde\)\. Kodu öteki üründen kaldırın/);
      expect(uyarilar()).toHaveLength(n + 1);
      expect(uyarilar().at(-1)!.message).toBe('Duvet Cover Set Beige King: 8680000000013 kodu kasadaki “Eski Nevresim” ürününde; bu ürüne yazılmadı. O üründen kodu kaldırın');
      expect(uyarilar().at(-1)!.data).toMatchObject({ cakismalar: [{ extId: 'r184', alan: 'barkod', deger: '8680000000013', sahipId: yerel }] });
      // İşaret uygulanmış sayılır (çekim döngüye girmez); çakışma sürerken sıradaki olağan çekim koşulsuz, kayıt yinelenmez
      expect(durum()).toMatchObject({ uygulanan: panel.isaret() });
      expect(durum()).not.toHaveProperty('magazaIzi');
      expect(pm.panelMenuGerekli(saat())).toBeNull();
      expect(await yenidenBaslat()).toMatchObject({ durum: 'degismedi', status: 200 });
      expect(uyarilar()).toHaveLength(n + 1);

      // Yönetici kodu kasadaki üründen kaldırır: panelin işareti değişmeden kod panel ürününe yazılır, uyarı kalkar, 304
      await h.ok('patron', 'PATCH', `/admin/products/${yerel}`, { barcode: null });
      expect(await yenidenBaslat()).toMatchObject({ durum: 'uygulandi', status: 200 });
      expect(urun('r184')!.barcode).toBe('8680000000013');
      expect(durum()).toMatchObject({ uyari: null, magazaIzi: `3@${panel.isaret()}` });
      expect(durum()).not.toHaveProperty('magazaCakisma');
      expect(await yenidenBaslat()).toMatchObject({ status: 304 });
    });

    it('kasada gizli ürün de kodunu tutar (yeri söylenir); GTIN denkleri aynı koddur', async () => {
      const yerel = await yerelUrun('Gizli Havlu', { barcode: '036000291452' });
      client.db.update(client.schema.products).set({ hidden: true }).where(eq(client.schema.products.id, yerel)).run();
      await listele([sade('r1', 'Towel', 50000, { barcode: '0036000291452' })]);
      expect(urun('r1')!.barcode).toBeNull();
      expect(durum().uyari).toContain('barkod 0036000291452, “Gizli Havlu” ürününde, kasada gizli');
    });

    it('barkod ile stok kodu çaprazı: iki yönde de yazılmaz; ürünün kendi barkodu kendi stok kodu olabilir', async () => {
      await yerelUrun('Yerel Kod', { sku: 'AB 12' });
      await yerelUrun('Yerel Barkod', { barcode: 'NV-1' });
      await listele([sade('r1', 'Bir', 10000, { barcode: 'AB12', sku: 'BIR' }), sade('r2', 'İki', 10000, { barcode: '6002', sku: 'NV-1' }), sade('r3', 'Üç', 10000, { barcode: '6003', sku: '6003' })]);
      expect([urun('r1')!.barcode, urun('r1')!.sku]).toEqual([null, 'BIR']);
      expect([urun('r2')!.barcode, urun('r2')!.sku]).toEqual(['6002', null]);
      expect([urun('r3')!.barcode, urun('r3')!.sku]).toEqual(['6003', '6003']);
      // Stok kodunun iç boşluğu korunur: 'AB 12' etiketi barkod olarak 'AB12' okunur, o yüzden 'AB12' barkodu ikinci ürüne
      // yazılmaz (yazılsaydı etiket iki ürün eşleştirip satışı durdururdu)
      for (const [kod, ad] of [['AB 12', 'Yerel Kod'], ['NV-1', 'Yerel Barkod'], ['6003', 'Üç']] as const) {
        const { status, json } = await okut(kod);
        expect([status, json.product?.name], kod).toEqual([200, ad]);
      }
    });

    it('panelin iki kalemi: barkod stok kodundan, önceki kimlik sonrakinden, menüdeki menüde olmayandan önce', async () => {
      await listele([sade('r10', 'On', 10000, { barcode: '036000291452' }), sade('r11', 'On bir', 10000, { barcode: '0036000291452' })]);
      expect([urun('r10')!.barcode, urun('r11')!.barcode]).toEqual(['036000291452', null]);
      expect(durum().uyari).toContain('On bir: barkod 0036000291452, “On” ürününde');
      // r10 satıştan kalktı: kod menüdeki r11'e geçer, satılmayan ürün için uyarı yok
      await listele([sade('r10', 'On', 10000, { rev: 2, onMenu: false, barcode: '036000291452' }), sade('r11', 'On bir', 10000, { barcode: '0036000291452' })]);
      expect([urun('r10')!.barcode, urun('r11')!.barcode, durum().uyari]).toEqual([null, '0036000291452', null]);
      expect((await okut('036000291452')).json.product?.name).toBe('On bir');
      await temizle();
      await listele([sade('r1', 'Kod', 10000, { sku: 'X-77' }), sade('r2', 'Barkod', 10000, { barcode: 'X-77' })]);
      expect([urun('r1')!.sku, urun('r2')!.barcode]).toEqual([null, 'X-77']);
    });

    it('panelde iki ürünün barkodu yer değiştirince sahte çakışma doğmaz', async () => {
      await listele([sade('r1', 'Bir', 10000, { barcode: '6001' }), sade('r2', 'İki', 10000, { barcode: '6002' })]);
      const n = uyarilar().length;
      await listele([sade('r1', 'Bir', 10000, { barcode: '6002' }), sade('r2', 'İki', 10000, { barcode: '6001' })]);
      expect([urun('r1')!.barcode, urun('r2')!.barcode, durum().uyari]).toEqual(['6002', '6001', null]);
      expect(uyarilar()).toHaveLength(n);
    });

    it('panelin listesinden düşen ürün kodunu listedeki ürüne bırakır; liste tamamlanmadıysa ya da kalemi bozuksa bırakmaz', async () => {
      const uygula = (items: unknown[], complete = true) => {
        const r = pm.panelMenuOku({ version: 1, sube: 'marina', kaynak: 'karma', isaret: '7.0', complete, categories: panel.categories, items }, 'marina');
        if (!r.ok) throw new Error(r.hata);
        return client.tx((t) => pm.applyPanelMenu(t, r.liste, { now: Date.now(), oncekiEksik: [], barStationId: null }));
      };
      uygula([sade('r20', 'Eski', 10000, { barcode: '6020', sku: 'ESKI' })]);
      const yeni = sade('r21', 'Yeni', 10000, { barcode: '6020' });
      // Tamamlanmamış liste: r20'nin hali bilinmiyor
      expect(uygula([yeni], false).cakismalar).toHaveLength(1);
      expect([urun('r20')!.barcode, urun('r21')!.barcode]).toEqual(['6020', null]);
      // Kalemi bozuk geldi: ürün yerinde, kodunu korur
      expect(uygula([{ ...sade('r20', 'Eski', 10000), kdv: 99 }, yeni]).cakismalar).toHaveLength(1);
      expect(urun('r20')!.barcode).toBe('6020');
      const r = uygula([yeni]);
      expect(r.cakismalar).toEqual([]);
      expect([urun('r20')!.barcode, urun('r20')!.sku, urun('r21')!.barcode]).toEqual([null, 'ESKI', '6020']);
      expect(r.changes.map((c) => [c.extId, c.kind, c.detail])).toEqual([
        ['r20', 'magaza', 'barkod 6020 → yok (listeden düştü, kod başka üründe)'],
        ['r21', 'magaza', 'barkod yok → 6020'],
      ]);
    });
  });

  describe('kasada açılmış ürün panelin aynı barkodlu ürününe bağlanır (menü yalnız panelden)', () => {
    const uygula = (items: unknown[], kip: 'karma' | 'panel' = 'panel') => {
      const r = pm.panelMenuOku({ version: 1, sube: 'marina', kaynak: kip, isaret: '9.0', complete: true, categories: panel.categories, items }, 'marina');
      if (!r.ok) throw new Error(r.hata);
      return client.tx((t) => pm.applyPanelMenu(t, r.liste, { now: Date.now(), oncekiEksik: [], barStationId: null, kip }));
    };
    const urunler = () => client.db.select().from(client.schema.products).all();

    it('aynı satır panele bağlanır: kimlik ve stok bakiyesi durur, ad ve fiyat panelinki; ikinci çekim bir şey yazmaz', async () => {
      const yerel = await yerelUrun('Eski Nevresim', { barcode: '8680000000013', price: 150000 });
      const loc = client.db.select().from(client.schema.stockBalances).all().length;
      client.db.insert(client.schema.stockBalances).values({ productId: yerel, qty: 7, updatedAt: Date.now() }).run();
      const r = uygula([NEVRESIM]);
      expect(r.cakismalar).toEqual([]);
      expect(r.created).toBe(0);
      expect(urunler()).toHaveLength(1);
      expect(urun('r184')).toMatchObject({ id: yerel, name: NEVRESIM.name, price: 199000, extRev: 3, ...NEVRESIM_SUTUNLARI });
      expect(client.db.select().from(client.schema.stockBalances).all()).toHaveLength(loc + 1);
      expect(client.db.select().from(client.schema.stockBalances).where(eq(client.schema.stockBalances.productId, yerel)).get()!.qty).toBe(7);
      expect(r.baglananlar).toEqual([{ productId: yerel, extId: 'r184', ad: NEVRESIM.name, kod: '8680000000013', eski: 150000, yeni: 199000 }]);
      expect(r.changes.map((c) => c.kind)).toEqual(expect.arrayContaining(['baglandi', 'fiyat', 'ad']));
      expect(r.changes.find((c) => c.kind === 'baglandi')!.detail).toMatch(/^Duvet Cover Set Beige King: kasada açılmış ürün panelin ürününe bağlandı \(barkod 8680000000013\)\. Fiyat .+ → .+$/);
      const iki = uygula([NEVRESIM]);
      expect([iki.writes, iki.baglananlar.length, iki.changes.length]).toEqual([0, 0, 0]);
      client.db.delete(client.schema.stockBalances).where(eq(client.schema.stockBalances.productId, yerel)).run();
    });

    it('GTIN denkleri aynı barkoddur; geçiş döneminde (karma) bağlanmaz', async () => {
      const yerel = await yerelUrun('Yerel Havlu', { barcode: '036000291452' });
      expect(uygula([sade('r1', 'Towel', 50000, { barcode: '0036000291452' })], 'karma').cakismalar).toHaveLength(1);
      expect(urun('r1')!.id).not.toBe(yerel);
      client.db.delete(client.schema.products).where(eq(client.schema.products.extId, 'r1')).run();
      uygula([sade('r1', 'Towel', 50000, { barcode: '0036000291452' })]);
      expect(urun('r1')!.id).toBe(yerel);
    });

    it('bağlanmaz: yalnız stok kodu tutuyorsa, kod iki üründeyse, listede iki kalemdeyse, ürün siteden geldiyse ya da gizliyse', async () => {
      const bagli = (r: ReturnType<typeof uygula>) => r.baglananlar.length;
      await yerelUrun('Yalnız stok kodu', { sku: 'SK-1' });
      expect(bagli(uygula([sade('r1', 'Bir', 10000, { sku: 'SK-1' })]))).toBe(0);
      const site = await yerelUrun('Siteden', { barcode: '6003' });
      client.db.update(client.schema.products).set({ extSource: 'laffogato', extId: '55' }).where(eq(client.schema.products.id, site)).run();
      const gizli = await yerelUrun('Gizli', { barcode: '6004' });
      client.db.update(client.schema.products).set({ hidden: true }).where(eq(client.schema.products.id, gizli)).run();
      await yerelUrun('İki kalem', { barcode: '036000291452' });
      const ilk = await yerelUrun('Barkod', { barcode: '6006' });
      client.db.insert(client.schema.products).values({ id: 'ikinci', categoryId: client.db.select().from(client.schema.products).where(eq(client.schema.products.id, ilk)).get()!.categoryId, name: 'Aynı kod', price: 100, kdvRate: 0, sku: '6006' }).run();
      const r = uygula([
        sade('r1', 'Bir', 10000, { sku: 'SK-1' }),
        sade('r3', 'Üç', 10000, { barcode: '6003' }),
        sade('r4', 'Dört', 10000, { barcode: '6004' }),
        sade('r5', 'Beş', 10000, { barcode: '036000291452' }),
        sade('r6', 'Altı', 10000, { barcode: '0036000291452' }),
        sade('r7', 'Yedi', 10000, { barcode: '6006' }),
        sade('r8', 'Sekiz', 10000),
      ]);
      expect(bagli(r)).toBe(0);
      expect(r.cakismalar.map((c) => c.extId).sort()).toEqual(['r1', 'r3', 'r4', 'r5', 'r6', 'r7']);
    });

    it('bağlanma ve çakışma Genel bakış uyarısında ekranın dilinde', async () => {
      const { uyariCevirisi } = await import('../src/lib/sunucu-metni');
      const { baglandiMetni, cakismaDenetimi } = await import('../server/sync/panel-magaza');
      expect(uyariCevirisi('en', baglandiMetni({ productId: 'x', extId: 'r1', ad: 'Towel', kod: '6001', eski: 100000, yeni: 120000 }))).toMatch(/^Towel: the product added at the till is now linked to the panel’s product \(barcode 6001\)\. Price /);
      const c = { extId: 'r1', ad: 'Towel', alan: 'barkod' as const, deger: '6001', sahipId: 'y', sahip: 'Havlu', yer: null };
      expect(uyariCevirisi('en', cakismaDenetimi([c]))).toBe('Towel: code 6001 belongs to “Havlu” at the till, so it was not written. Remove the code from that product');
      expect(uyariCevirisi('en', cakismaDenetimi([c, { ...c, ad: 'Sheet', deger: '6002' }]))).toBe('Barcodes or SKUs from the Asil admin panel not saved, another product has them: 2 (Towel: barcode 6001, on “Havlu”; Sheet: barcode 6002, on “Havlu”)');
    });
  });

  describe('kasada düzenleme', () => {
    it('altı alan kasada değişmez (409 synced_field); aynı değer ve kasa alanları geçer', async () => {
      await listele([NEVRESIM]);
      for (const govde of [{ barcode: '111' }, { barcode: null }, { sku: 'X' }, { groupCode: null }, { attributes: [] }, { attributes: [{ name: 'Colour', value: 'Red' }] }, { saleUnit: 'adet' }, { listPrice: null }, { listPrice: 100 * 100 }]) {
        const r = await duzenle('r184', govde);
        expect([r.status, r.json.code, r.json.kural], JSON.stringify(govde)).toEqual([409, 'synced_field', 'magaza']);
        expect(r.json.error).toBe("Bu ürün Asil yönetim panelinden geliyor: barkod, stok kodu, grup kodu, nitelikler, satış birimi ve liste fiyatı Asil yönetim panelinde (Ürünler) değişir. AsilPOS'ta yalnız kasa alanları düzenlenir");
      }
      expect(sutunlar('r184')).toEqual(NEVRESIM_SUTUNLARI);
      const { attributes: _, ...ayni } = NEVRESIM_SUTUNLARI;
      expect((await duzenle('r184', { ...ayni, sku: 'mc-dcs-bej-200', attributes: NEVRESIM.nitelikler, shortName: 'Duvet' })).status).toBe(200);
      expect(urun('r184')).toMatchObject({ ...NEVRESIM_SUTUNLARI, shortName: 'Duvet' });
    });

    it('panelin ürününün barkodu kasada başka ürüne yazılamaz; kasada açılmış ürünün alanları kasanındır', async () => {
      await listele([NEVRESIM]);
      const yerel = await yerelUrun('Yerel', { barcode: '7001' });
      expect((await h.call<{ code: string }>('patron', 'PATCH', `/admin/products/${yerel}`, { barcode: '8680000000013' })).json.code).toBe('barcode_taken');
      expect((await h.call('patron', 'PATCH', `/admin/products/${yerel}`, { barcode: '7002', saleUnit: 'adet' })).status).toBe(200);
    });

    it('menü artık panelden alınmıyorsa (kip site) kilit kalkar', async () => {
      await listele([NEVRESIM]);
      panel.kaynak = 'site';
      panel.n++;
      expect(await cek()).toMatchObject({ durum: 'kip' });
      expect((await duzenle('r184', { barcode: '111', listPrice: null })).status).toBe(200);
      expect(urun('r184')).toMatchObject({ barcode: '111', listPrice: null, sku: 'MC-DCS-BEJ-200' });
    });
  });

  it('menünün tamamı panelden alınırken (geçiş) alanlar, iz ve çakışma aynı yoldan yazılır', async () => {
    // Kodu stok kodu olarak tutan ürün bağlanmaz, çakışma sürer; barkodu tutan bağlanır ve denetime uyarı düşer
    await yerelUrun('Yerel Havlu', { sku: '6001' });
    const bornoz = await yerelUrun('Yerel Bornoz', { barcode: '6009' });
    const gun = client.db.select().from(client.schema.businessDays).all().at(-1)!;
    await h.ok('kasa', 'POST', '/cash/day/close', { countedCash: null });
    panel.kaynak = 'panel';
    panel.degistir((p) => (p.items = [NEVRESIM, sade('r200', 'Towel', 50000, { barcode: '6001', birim: 'litre' }), sade('r201', 'Bathrobe', 90000, { barcode: '6009' })]));
    await baglanti.pullConnections();
    await pm.paneleGec({ kim: 'Patron', now: saat(), backup: async () => '/yedekler/panele-gecis-oncesi.db' });
    expect(pm.panelMenuKipi()).toBe('panel');
    expect(sutunlar('r184')).toEqual(NEVRESIM_SUTUNLARI);
    expect(urun('r200')!.barcode).toBeNull();
    expect(urun('r201')!.id).toBe(bornoz);
    const kayit = client.db.select().from(client.schema.auditLog).all().filter((a) => a.action === 'menu.baglandi');
    expect(kayit.map((a) => [a.severity, a.entityId])).toEqual([['uyari', bornoz]]);
    expect(durum().uyari).toMatch(/^1 mağaza bilgisi geçersiz geldi.*\. 1 barkod ya da stok kodu başka bir üründe/);
    expect(durum()).not.toHaveProperty('magazaIzi');
    await h.ok('mudur', 'POST', `/cash/days/${gun.id}/reopen`, { reason: 'Geçişten sonra' });
    panel.degistir((p) => (p.items = [NEVRESIM]));
    await cek();
    await cek();
    expect(durum()).toMatchObject({ kip: 'panel', uyari: null, magazaIzi: `3@${panel.isaret()}` });
  });
});

// ─── Ekran ──────────────────────────────────────────────────────────────────

describe('Yönetim › Ürünler çekmecesi', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const load = (p: string): Promise<any> => import(/* @vite-ignore */ join(__dirname, '..', p));
  const dolu = { barcode: '8680000000013', sku: 'MC-DCS-BEJ-200', groupCode: 'MC-DCS', attributes: NEVRESIM.nitelikler, saleUnit: 'takim', listPrice: 284000 };

  it('panelin mağaza ürününde altı alan salt okunur ve panelden geldiği yazar; iki dilde', async () => {
    const { PanelMagazaBilgileri } = (await load('src/pages/admin/MenuAdmin.tsx')) as { PanelMagazaBilgileri: FC<{ urun: Partial<ProductDTO> }> };
    const { useDil } = (await load('src/lib/dil.ts')) as { useDil: { setState: (s: { dil: string }) => void } };
    const ciz = (urun: Partial<ProductDTO>) => renderToStaticMarkup(createElement(PanelMagazaBilgileri, { urun }));
    useDil.setState({ dil: 'tr' });
    const tr = ciz(dolu);
    for (const s of ['Mağaza bilgileri', 'Bu bilgiler Asil yönetim panelinden gelir, orada değişir', '8680000000013', 'MC-DCS-BEJ-200', '>MC-DCS<', '>Takım<', '>2,840<', 'Colour: Beige, Size: 200x220']) expect(tr, s).toContain(s);
    expect(tr).not.toMatch(/<input|<select|<button/);
    useDil.setState({ dil: 'en' });
    const en = ciz({ barcode: null });
    expect(en).toContain('These details come from the Asil admin panel and are changed there');
    expect(en.match(/>None</g)).toHaveLength(6);
    expect(en.replace(/<[^>]+>/g, ' ')).not.toMatch(/[çğıöşüÇĞİÖŞÜ]/);
    useDil.setState({ dil: 'tr' });
  });

  it('çekmece o üründe düzenleme alanı açmaz ve altı alanı göndermez; öteki ürünlerde bugünkü form', () => {
    const kaynak = readFileSync(join(__dirname, '..', 'src/pages/admin/MenuAdmin.tsx'), 'utf8');
    expect(kaynak).toContain('const magazaPanelden = magaza && fromPanel && !!product && panelMagazaUrunu(product);');
    expect(kaynak).toContain('{magazaPanelden && <PanelMagazaBilgileri urun={product} />}');
    expect(kaynak).toContain('{magaza && !magazaPanelden && (');
    expect(kaynak).toContain('const magazaDegisen = magaza && !magazaPanelden');
    expect(kaynak).toContain('...(magazaPanelden ? {} : { barcode: magaza ? f.barcode.trim() || null : f.barcode || null }),');
  });
});
