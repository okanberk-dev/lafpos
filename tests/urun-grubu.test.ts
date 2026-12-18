import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ProductDTO } from '@shared/types';
import { katalogSatirlari, MAGAZA_PROFILI } from '../scripts/olcum/katalog';
import { type Harness, PINS, startApp } from './harness';

/**
 * Aynı grubun ürünleri (KS16; server/services/urun-katalogu.ts `grupUyeleri`, GET /api/urunler/grup): satış ekranının "öbür
 * renk ve ebatlar" penceresinin kaynağı. Grup kodunu taşıyan, satışta görünen ürünler açılış verisindeki biçimde ve listenin
 * sırasıyla döner; sorgu dizinden (EXPLAIN QUERY PLAN'da tam tablo taraması yok), katalog belleği kurulmaz. Kafe kasasında uç
 * 403 `profil_kapali`
 */

type Grup = { products: ProductDTO[]; more: boolean };

let h: Harness;
beforeAll(async () => {
  h = await startApp();
});
afterAll(() => h.cleanup());

const grup = (kim: string, kod: string, ek = '') => h.call<Grup & { code?: string }>(kim, 'GET', `/urunler/grup?kod=${encodeURIComponent(kod)}${ek}`);

describe('kafe kasasında (profil varsayılan)', () => {
  it('uç 403 profil_kapali ve ürün vermez; katalog belleği kurulmaz', async () => {
    const { katalogSayaci } = await import('../server/services/urun-katalogu');
    const once = { ...katalogSayaci };
    for (const kim of ['patron', 'kasa']) {
      const r = await grup(kim, 'NV-200');
      expect(r.status, kim).toBe(403);
      expect(r.json.code).toBe('profil_kapali');
      expect(r.json).not.toHaveProperty('products');
    }
    expect(katalogSayaci).toEqual(once);
  });
});

describe('mağaza kasasında', () => {
  let kat = '';
  const id: Record<string, string> = {};
  const urun = async (body: Record<string, unknown>) => (await h.ok<{ id: string }>('patron', 'POST', '/admin/products', { categoryId: kat, kdvRate: 16, price: 100000, ...body })).id;

  beforeAll(async () => {
    const { profilHaber } = await import('../server/sync/panel-profil');
    expect(['uygulandi', 'ayni']).toContain(profilHaber(MAGAZA_PROFILI));
    for (const [who, pin] of Object.entries(PINS)) await h.login(who, pin).catch(() => undefined);
    kat = (await h.ok<{ categories: { id: string; extSource: string | null }[] }>('patron', 'GET', '/admin/menu')).categories.find((c) => !c.extSource)!.id;
    const nitelik = (renk: string, ebat: string) => [{ name: 'Colour', value: renk }, { name: 'Size', value: ebat }];
    id.bej = await urun({ name: 'Nevresim takımı Bej 200x220', barcode: '6161000000017', sku: 'NV-BEJ-200', groupCode: 'NV-200', price: 450000, sort: 3, attributes: nitelik('Beige', '200x220') });
    id.gri = await urun({ name: 'Nevresim takımı Gri 200x220', barcode: '6161000000024', sku: 'NV-GRI-200', groupCode: 'NV-200', price: 470000, sort: 1, attributes: nitelik('Grey', '200x220') });
    id.mavi = await urun({ name: 'Nevresim takımı Mavi 160x220', barcode: '6161000000048', sku: 'NV-MAV-160', groupCode: 'nv-200', price: 390000, sort: 2, attributes: nitelik('Blue', '160x220') });
    id.gizli = await urun({ name: 'Nevresim takımı Mor 200x220', barcode: '6161000000031', sku: 'NV-MOR-200', groupCode: 'NV-200', attributes: nitelik('Purple', '200x220') });
    await h.ok('patron', 'PATCH', `/admin/products/${id.gizli}`, { hidden: true });
    id.baska = await urun({ name: 'Havlu Bej', sku: 'HV-BEJ', groupCode: 'HV-1' });
    id.grupsuz = await urun({ name: 'Yastık kılıfı', sku: 'YK-1' });
  });

  it('grubun satışta görünen ürünleri listenin sırasıyla, açılış verisindeki biçimde (fiyat, stok kodu, nitelikler)', async () => {
    const r = await grup('kasa', 'NV-200');
    expect(r.status).toBe(200);
    expect(r.json.more).toBe(false);
    expect(r.json.products.map((p) => p.id)).toEqual([id.gri, id.mavi, id.bej]);
    expect(r.json.products[0]).toMatchObject({ sku: 'NV-GRI-200', groupCode: 'NV-200', price: 470000, attributes: [{ name: 'Colour', value: 'Grey' }, { name: 'Size', value: '200x220' }] });
    const liste = (await h.ok<{ products: ProductDTO[] }>('kasa', 'GET', '/urunler')).products;
    for (const p of r.json.products) expect(p).toEqual(liste.find((x) => x.id === p.id));
  });

  it('kod saklandığı biçimde aranır: küçük harf ve boşluklu yazım aynı grubu bulur', async () => {
    expect((await grup('kasa', ' nv-200 ')).json.products.map((p) => p.id)).toEqual([id.gri, id.mavi, id.bej]);
  });

  it('kasada gizli ürün yok; Tükendi ürün durumuyla gelir', async () => {
    expect((await grup('kasa', 'NV-200')).json.products.map((p) => p.id)).not.toContain(id.gizli);
    await h.ok('patron', 'POST', `/sync/products/${id.mavi}/availability`, { active: false });
    expect((await grup('kasa', 'NV-200')).json.products.find((p) => p.id === id.mavi)).toMatchObject({ active: false });
    await h.ok('patron', 'POST', `/sync/products/${id.mavi}/availability`, { active: true });
  });

  it('şubenin menüsünden kaldırılmış ürün yok', async () => {
    const { db, schema } = await import('../server/db/client');
    const { eq } = await import('drizzle-orm');
    db.update(schema.products).set({ extRemovedAt: Date.now() }).where(eq(schema.products.id, id.bej)).run();
    expect((await grup('kasa', 'NV-200')).json.products.map((p) => p.id)).toEqual([id.gri, id.mavi]);
    db.update(schema.products).set({ extRemovedAt: null }).where(eq(schema.products.id, id.bej)).run();
  });

  it('bilinmeyen grup boş liste; kodsuz istek 422', async () => {
    expect((await grup('kasa', 'YOK-1')).json).toEqual({ products: [], more: false });
    expect((await h.call('kasa', 'GET', '/urunler/grup')).status).toBe(422);
    expect((await h.call('kasa', 'GET', '/urunler/grup?kod=')).status).toBe(422);
  });

  it('limit: en çok 50, fazlası `more`; 51 reddedilir', async () => {
    const { db, schema } = await import('../server/db/client');
    const { ulid } = await import('../server/lib/ids');
    db.insert(schema.products)
      .values(Array.from({ length: 60 }, (_, i) => ({ id: ulid(), categoryId: kat, name: `Kırlent ${String(i).padStart(2, '0')}`, price: 90000, kdvRate: 16, sku: `KR-${i}`, groupCode: 'KR-1', sort: 500 + i })))
      .run();
    const hepsi = await grup('kasa', 'KR-1');
    expect(hepsi.json.products).toHaveLength(50);
    expect(hepsi.json.more).toBe(true);
    expect(hepsi.json.products[0]!.name).toBe('Kırlent 00');
    const uc = await grup('kasa', 'KR-1', '&limit=3');
    expect(uc.json.products.map((p) => p.name)).toEqual(['Kırlent 00', 'Kırlent 01', 'Kırlent 02']);
    expect(uc.json.more).toBe(true);
    expect((await grup('kasa', 'KR-1', '&limit=51')).status).toBe(422);
    expect((await grup('kasa', 'NV-200', '&limit=3')).json.more).toBe(false);
  });

  it('maliyet yalnız rapor.maliyet ile (patron görür, kasiyer görmez)', async () => {
    const { db, schema } = await import('../server/db/client');
    const { eq } = await import('drizzle-orm');
    db.update(schema.products).set({ cost: 40000 }).where(eq(schema.products.id, id.gri)).run();
    expect((await grup('patron', 'NV-200')).json.products.find((p) => p.id === id.gri)!.cost).toBe(40000);
    expect((await grup('kasa', 'NV-200')).json.products.every((p) => !('cost' in p))).toBe(true);
  });

  it('sorgu planı: grup kodu dizinden; tam tablo taraması yok, büyük katalogda katalog belleği kurulmaz', async () => {
    const { db, schema } = await import('../server/db/client');
    const { ulid } = await import('../server/lib/ids');
    db.insert(schema.products)
      .values(katalogSatirlari(300).map((s, i) => ({ id: ulid(), categoryId: kat, name: s.name, price: s.price, cost: s.cost, kdvRate: 16, barcode: s.barcode, sku: s.sku, groupCode: s.groupCode, attributes: JSON.stringify(s.attributes), saleUnit: s.saleUnit, sort: 1000 + i })))
      .run();
    const { grupSorgusu, katalogSayaci } = await import('../server/services/urun-katalogu');
    const { sql: metin, params } = grupSorgusu(db, 'NV-200', 51).toSQL();
    const parcalar = metin.split('?');
    const govde = [sql.raw(`EXPLAIN QUERY PLAN ${parcalar[0]}`)];
    parcalar.slice(1).forEach((p, i) => govde.push(sql`${params[i]}`, sql.raw(p)));
    const plan = (db.all(sql.join(govde)) as { detail: string }[]).map((r) => r.detail);
    expect(plan.join(' | ')).toMatch(/SEARCH products USING INDEX products_group_code_idx \(group_code=\?\)/);
    for (const p of plan) expect(p).not.toMatch(/^SCAN products\b(?! USING)/);
    const once = { ...katalogSayaci };
    expect((await grup('kasa', 'NV-200')).json.products).toHaveLength(3);
    expect(katalogSayaci).toEqual(once);
  });
});
