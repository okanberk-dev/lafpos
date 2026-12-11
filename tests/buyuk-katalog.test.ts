import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ProductDTO } from '@shared/types';
import { katalogSatirlari, MAGAZA_PROFILI } from '../scripts/olcum/katalog';
import { type Harness, PINS, startApp } from './harness';

/**
 * Büyük katalog (KP-14; server/services/urun-katalogu.ts, server/routes/urunler.ts, ölçüm docs/olcum/KP-14-buyuk-katalog.md).
 * Hedef süreye bağlı testle değil belirlenimci denetimlerle tutulur: barkod ve stok kodu sorgusu dizinli (EXPLAIN QUERY PLAN'da
 * tam tablo taraması yok), arama LIMIT'li ve dizini değişmeyen listede yeniden kurulmaz, mağazanın açılış verisi ürün sayısıyla
 * büyümez ve ürün başına liste baytı sınırlı, değişmeyen listede 304 (gövdesiz). Kafe kasasında uçlar 403 `profil_kapali`,
 * açılış verisi bugünkü gibi (bayt bayt kilit: tests/buyuk-katalog-tr-sabit.test.ts)
 */

/**
 * Mağaza ürün listesinde ürün başına en çok bayt (gerçekçi katalog: üç nitelik, stok ve grup kodu, liste fiyatı; ölçüm 10.000
 * üründe ~680). Ürün kaydına alan eklenirse bilerek artırılır ve belgedeki hedef yeniden ölçülür
 */
const URUN_BASINA_BAYT = 760;

let h: Harness;
beforeAll(async () => {
  h = await startApp();
});
afterAll(() => h.cleanup());

/** Sorgunun planı (drizzle sorgusunun kendi metni ve değerleriyle) */
const plan = async (q: { toSQL(): { sql: string; params: unknown[] } }) => {
  const { db } = await import('../server/db/client');
  const { sql: metin, params } = q.toSQL();
  const parcalar = metin.split('?');
  const govde = [sql.raw(`EXPLAIN QUERY PLAN ${parcalar[0]}`)];
  parcalar.slice(1).forEach((p, i) => govde.push(sql`${params[i]}`, sql.raw(p)));
  return (db.all(sql.join(govde)) as { detail: string }[]).map((r) => r.detail);
};

describe('kafe kasasında (profil varsayılan)', () => {
  it('üç uç 403 profil_kapali ve ürün vermez; açılış verisi listeyi taşır, işaret yok, katalog belleği kurulmaz', async () => {
    const { katalogSayaci } = await import('../server/services/urun-katalogu');
    const once = { ...katalogSayaci };
    for (const yol of ['/urunler', '/urunler/barkod?kod=8690000000017', '/urunler/ara?q=latte']) {
      for (const kim of ['patron', 'kasa']) {
        const r = await h.call<Record<string, unknown>>(kim, 'GET', yol);
        expect(r.status, `${kim} ${yol}`).toBe(403);
        expect(r.json.code).toBe('profil_kapali');
        expect(r.json).not.toHaveProperty('products');
        expect(r.json).not.toHaveProperty('product');
        expect(r.headers.get('etag')).toBeNull();
      }
    }
    const b = await h.ok<Record<string, unknown>>('kasa', 'GET', '/bootstrap');
    expect(Array.isArray(b.products) && b.products.length).toBeGreaterThan(10);
    expect(b).not.toHaveProperty('urunIsareti');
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
    id.nevresim = await urun({ name: 'Nevresim takımı Bej 200x220', barcode: '6161000000017', sku: 'NV-BEJ-200', groupCode: 'NV-200', attributes: [{ name: 'Colour', value: 'Beige' }, { name: 'Size', value: '200x220' }] });
    id.nevresimGri = await urun({ name: 'Nevresim takımı Gri 200x220', barcode: '6161000000024', sku: 'NV-GRI-200', groupCode: 'NV-200', attributes: [{ name: 'Colour', value: 'Grey' }, { name: 'Size', value: '200x220' }] });
    id.pike = await urun({ name: 'Çift kişilik pike', barcode: 'ABC123', sku: 'PK-1', attributes: [{ name: 'Material', value: 'Pamuk' }] });
    id.yastik = await urun({ name: 'Yastık kılıfı', sku: 'YK-1' });
    id.kilif = await urun({ name: 'Kılıf yastık için', sku: 'KY-1' });
    id.kodlu = await urun({ name: 'Zz kodu yastık olan', sku: 'YASTIK' });
    id.gizli = await urun({ name: 'Gizli yastık', barcode: '6161000000031', sku: 'GZ-1' });
    await h.ok('patron', 'PATCH', `/admin/products/${id.gizli}`, { hidden: true });
    // Gerçekçi katalog: 300 ürün (doğrudan, tek işlemde)
    const { db, schema } = await import('../server/db/client');
    const { ulid } = await import('../server/lib/ids');
    db.insert(schema.products)
      .values(katalogSatirlari(300).map((s, i) => ({ id: ulid(), categoryId: kat, name: s.name, price: s.price, cost: s.cost, kdvRate: 16, barcode: s.barcode, sku: s.sku, groupCode: s.groupCode, attributes: JSON.stringify(s.attributes), saleUnit: s.saleUnit, sort: 100 + i })))
      .run();
  });

  const liste = async (kim: string) => (await h.ok<{ products: ProductDTO[] }>(kim, 'GET', '/urunler')).products;

  describe('koşullu ürün yükü', () => {
    it('açılış verisi listeyi taşımaz, işaretini taşır; liste uçtan açılış verisinin biçiminde, ETag ile', async () => {
      const b = await h.call<Record<string, unknown>>('kasa', 'GET', '/bootstrap');
      expect(b.json).not.toHaveProperty('products');
      expect(typeof b.json.urunIsareti).toBe('string');
      const r = await h.call<{ products: ProductDTO[] }>('kasa', 'GET', '/urunler');
      expect(r.status).toBe(200);
      expect(r.headers.get('etag')).toBe(`"${b.json.urunIsareti}"`);
      expect(r.headers.get('cache-control')).toBe('private, no-cache');
      expect(r.json.products.length).toBeGreaterThan(300);
      const n = r.json.products.find((p) => p.id === id.nevresim)!;
      expect(n).toMatchObject({ barcode: '6161000000017', sku: 'NV-BEJ-200', groupCode: 'NV-200', taxCode: 'B', portionsLeft: null });
      // Yönetim › Ürünler'in listesi aynı kayıtları aynı biçimde taşır
      const yonetim = (await h.ok<{ products: ProductDTO[] }>('patron', 'GET', '/admin/menu')).products;
      expect((await liste('patron')).find((p) => p.id === id.nevresim)).toEqual({ ...yonetim.find((p) => p.id === id.nevresim), portionsLeft: null });
    });

    it('değişmeyen listede 304 gövdesiz; maliyet gören ile görmeyen ayrı ETag ve ayrı liste', async () => {
      const k = await h.call('kasa', 'GET', '/urunler');
      const p = await h.call<{ products: ProductDTO[] }>('patron', 'GET', '/urunler');
      expect(k.headers.get('etag')).toMatch(/^"g-/);
      expect(p.headers.get('etag')).toMatch(/^"m-/);
      expect((k.json as { products: ProductDTO[] }).products.every((x) => !('cost' in x))).toBe(true);
      expect(p.json.products.find((x) => x.name.startsWith('Duvet') || x.cost != null)).toHaveProperty('cost');
      const tekrar = await h.call('kasa', 'GET', '/urunler', undefined, { 'if-none-match': k.headers.get('etag')! });
      expect(tekrar.status).toBe(304);
      expect(tekrar.json).toBe('');
      expect(tekrar.headers.get('etag')).toBe(k.headers.get('etag'));
      // Başka yetkinin işaretiyle (aynı tarayıcıda önce patron girdi) liste yeniden iner
      const baska = await h.call('kasa', 'GET', '/urunler', undefined, { 'if-none-match': p.headers.get('etag')! });
      expect(baska.status).toBe(200);
      expect(baska.headers.get('etag')).toBe(k.headers.get('etag'));
    });

    it('ürün değişince işaret değişir (eski işarete 200); ürün dışı olayda içerik aynıysa işaret aynı', async () => {
      const once = (await h.ok<{ urunIsareti: string }>('kasa', 'GET', '/bootstrap')).urunIsareti;
      await h.ok('patron', 'PATCH', '/admin/settings', { receiptFooter: 'Teşekkürler' }).catch(() => undefined);
      expect((await h.ok<{ urunIsareti: string }>('kasa', 'GET', '/bootstrap')).urunIsareti).toBe(once);
      await h.ok('patron', 'PATCH', `/admin/products/${id.pike}`, { price: 120000 });
      const sonra = (await h.ok<{ urunIsareti: string }>('kasa', 'GET', '/bootstrap')).urunIsareti;
      expect(sonra).not.toBe(once);
      expect((await h.call('kasa', 'GET', '/urunler', undefined, { 'if-none-match': `"${once}"` })).status).toBe(200);
      expect((await liste('kasa')).find((p) => p.id === id.pike)?.price).toBe(120000);
    });

    it('olay yaymayan yazım da (updated_at) işareti değiştirir; değişmeyen listede bellek yeniden kurulmaz', async () => {
      const { katalogSayaci } = await import('../server/services/urun-katalogu');
      const once = (await h.ok<{ urunIsareti: string }>('kasa', 'GET', '/bootstrap')).urunIsareti;
      const sayac = katalogSayaci.liste;
      for (let i = 0; i < 5; i++) await h.ok('kasa', 'GET', '/bootstrap');
      await liste('kasa');
      expect(katalogSayaci.liste).toBe(sayac);
      const { db, schema } = await import('../server/db/client');
      const { eq } = await import('drizzle-orm');
      db.update(schema.products).set({ name: 'Çift kişilik pike (yeni)', updatedAt: Date.now() + 1000 }).where(eq(schema.products.id, id.pike)).run();
      expect((await h.ok<{ urunIsareti: string }>('kasa', 'GET', '/bootstrap')).urunIsareti).not.toBe(once);
    });

    it('açılış verisi ürün sayısıyla büyümez; listede ürün başına bayt sınırlı', async () => {
      const boy = async () => JSON.stringify({ ...(await h.ok<Record<string, unknown>>('kasa', 'GET', '/bootstrap')), serverTime: 0 }).length;
      const once = await boy();
      const { db, schema } = await import('../server/db/client');
      const { ulid } = await import('../server/lib/ids');
      db.insert(schema.products)
        .values(katalogSatirlari(400, 99).slice(300).map((s, i) => ({ id: ulid(), categoryId: kat, name: s.name, price: s.price, kdvRate: 16, barcode: `9${s.barcode.slice(1)}`, sku: `X${s.sku}`, groupCode: s.groupCode, attributes: JSON.stringify(s.attributes), sort: 900 + i })))
        .run();
      expect(await boy()).toBe(once);
      const kat300 = (await liste('patron')).filter((p) => /^(Duvet|Fitted|Flat|Pillowcase|Bath|Hand|Shower|Cushion|Throw|Bedspread|Mattress|Blackout|Sheer|Table|Placemat|Napkin|Kitchen|Apron|Area|Door|Runner|Wall|Photo|Scented|Vase|Storage|Laundry|Mirror|Dinner|Mug|Glass|Cutlery|Serving|Cooking|Frying|Baking|Lunch|Water)/.test(p.name));
      const ortalama = JSON.stringify(kat300).length / kat300.length;
      expect(ortalama).toBeLessThan(URUN_BASINA_BAYT);
    });

    it('AsilPOS Uzaktan: kasanın özetindeki açılış verisi listeyi bugünkü gibi taşır (Uzaktan ürünleri oradan okur)', async () => {
      const { buildSnapshot } = await import('../server/sync/cloud');
      const { db, schema } = await import('../server/db/client');
      const s = buildSnapshot();
      expect(Array.isArray(s.bootstrap.products)).toBe(true);
      expect(s.bootstrap.products.length).toBe(db.select().from(schema.products).all().length);
      expect(s.bootstrap).not.toHaveProperty('urunIsareti');
      expect(s.bootstrap.products.every((p) => !('cost' in p))).toBe(true);
    });
  });

  describe('barkodla ürün', () => {
    const barkod = (kim: string, kod: string) => h.call<{ product: ProductDTO; via: string; code?: string; error?: string; matches?: { id: string; name: string }[] }>(kim, 'GET', `/urunler/barkod?kod=${encodeURIComponent(kod)}`);

    it('barkod, boşluklu ve küçük harfli okuma, stok kodu (raf etiketi); ürün listedekinin aynısı', async () => {
      const r = await barkod('kasa', '6161000000017');
      expect(r.status).toBe(200);
      expect(r.json.via).toBe('barcode');
      expect(r.json.product).toEqual((await liste('kasa')).find((p) => p.id === id.nevresim));
      expect((await barkod('kasa', ' 6 161000 000017 ')).json.product.id).toBe(id.nevresim);
      expect((await barkod('kasa', 'abc 123')).json.product.id).toBe(id.pike);
      const s = await barkod('kasa', ' nv-gri-200 ');
      expect(s.json).toMatchObject({ via: 'sku', product: { id: id.nevresimGri } });
    });

    it('bulunamayan: 404 barcode_not_found "Bu barkodla ürün yok"', async () => {
      const r = await barkod('kasa', '0000000000000');
      expect(r.status).toBe(404);
      expect(r.json).toMatchObject({ code: 'barcode_not_found', error: 'Bu barkodla ürün yok' });
      expect(r.json).not.toHaveProperty('product');
      expect((await h.call('kasa', 'GET', '/urunler/barkod?kod=')).status).toBe(422);
    });

    it('kafeden kalan yinelenen barkod: 409 barcode_ambiguous, eşleşen ürünlerin kimliği ve adı (tek ürün sanılmaz)', async () => {
      const { db, schema } = await import('../server/db/client');
      const { ulid } = await import('../server/lib/ids');
      const a = ulid();
      const b = ulid();
      db.insert(schema.products).values([
        { id: a, categoryId: kat, name: 'Eski kupa A', price: 1000, kdvRate: 16, barcode: '8690000000017' },
        { id: b, categoryId: kat, name: 'Eski kupa B', price: 1000, kdvRate: 16, barcode: '8690000000017' },
      ]).run();
      const r = await barkod('kasa', '8690000000017');
      expect(r.status).toBe(409);
      expect(r.json.code).toBe('barcode_ambiguous');
      expect(r.json.matches!.map((m) => m.id).sort()).toEqual([a, b].sort());
      expect(r.json.matches!.map((m) => m.name).sort()).toEqual(['Eski kupa A', 'Eski kupa B']);
      expect(r.json).not.toHaveProperty('product');
    });

    it('satışta olmayan ürün açılış verisindeki gibi durumuyla gelir (gizli, Tükendi)', async () => {
      const r = await barkod('kasa', '6161000000031');
      expect(r.status).toBe(200);
      expect(r.json.product).toMatchObject({ id: id.gizli, hidden: true });
      await h.ok('patron', 'POST', `/sync/products/${id.nevresimGri}/availability`, { active: false });
      expect((await barkod('kasa', '6161000000024')).json.product).toMatchObject({ id: id.nevresimGri, active: false });
      await h.ok('patron', 'POST', `/sync/products/${id.nevresimGri}/availability`, { active: true });
    });

    it('maliyet yalnız rapor.maliyet ile (patron görür, kasiyer görmez)', async () => {
      const { db, schema } = await import('../server/db/client');
      const { eq } = await import('drizzle-orm');
      db.update(schema.products).set({ cost: 40000 }).where(eq(schema.products.id, id.nevresim)).run();
      expect((await barkod('patron', '6161000000017')).json.product.cost).toBe(40000);
      expect((await barkod('kasa', '6161000000017')).json.product).not.toHaveProperty('cost');
    });

    it('sorgu planı: barkod ve stok kodu dizinden, ürün birincil anahtardan; tam tablo taraması yok', async () => {
      const { db } = await import('../server/db/client');
      const { koduSorgusu, urunSorgulari } = await import('../server/services/urun-katalogu');
      const b = await plan(koduSorgusu(db, 'barcode', '6161000000017', 11));
      expect(b.join(' | ')).toMatch(/SEARCH products USING INDEX products_barcode_idx \(barcode=\?\)/);
      const s = await plan(koduSorgusu(db, 'sku', 'NV-BEJ-200', 11));
      expect(s.join(' | ')).toMatch(/SEARCH products USING INDEX products_sku_idx \(sku=\?\)/);
      const q = urunSorgulari(db, [id.nevresim]);
      expect((await plan(q.urunler)).join(' | ')).toMatch(/SEARCH products USING INDEX sqlite_autoindex_products_1 \(id=\?\)/);
      expect((await plan(q.baglar)).join(' | ')).toMatch(/SEARCH product_option_groups USING (COVERING )?INDEX/);
      for (const p of [...b, ...s, ...(await plan(q.urunler)), ...(await plan(q.baglar))]) expect(p).not.toMatch(/^SCAN (products|product_option_groups)\b(?! USING)/);
    });
  });

  describe('sunucuda arama', () => {
    type Ara = { products: ProductDTO[]; more: boolean };
    const ara = async (q: string, ek = '', kim = 'kasa') => (await h.ok<Ara>(kim, 'GET', `/urunler/ara?q=${encodeURIComponent(q)}${ek}`));
    const adlar = async (q: string, ek = '') => (await ara(q, ek)).products.map((p) => p.name);

    it('ad, barkod, stok kodu, grup kodu ve nitelik değeri', async () => {
      expect(await adlar('nevresim')).toEqual(['Nevresim takımı Bej 200x220', 'Nevresim takımı Gri 200x220']);
      expect((await adlar('6161000000017'))[0]).toBe('Nevresim takımı Bej 200x220');
      expect((await adlar('nv-gri-200'))[0]).toBe('Nevresim takımı Gri 200x220');
      expect(await adlar('NV-200')).toEqual(['Nevresim takımı Bej 200x220', 'Nevresim takımı Gri 200x220']);
      expect(await adlar('pamuk')).toEqual(['Çift kişilik pike (yeni)']);
      expect((await adlar('beige')).length).toBeGreaterThan(1);
    });

    it('büyük/küçük harf ve aksan istemcinin aramasıyla aynı kuralla (Türkçe ve İngilizce)', async () => {
      const { fold } = await import('@shared/urun-arama');
      for (const q of ['ÇİFT', 'cift', 'çift', 'CIFT', 'kişilik', 'KISILIK']) expect(await adlar(q), q).toContain('Çift kişilik pike (yeni)');
      for (const q of ['BEIGE', 'Beige', 'beıge']) expect((await adlar(q)).some((n) => n.includes('Bej') || n.includes('Beige')), q).toBe(true);
      expect(await adlar('yastik')).toEqual(await adlar('YASTIK'));
      // Aynı katlama: sunucunun bulduğu her ad istemcinin katlamasıyla sorguyu içerir
      for (const p of (await ara('kılıf')).products) expect(fold(`${p.name} ${p.sku ?? ''}`)).toContain(fold('kılıf'));
    });

    it('sıra: tam kod, adın başı, içerik; gizli ürün yok', async () => {
      // "YASTIK" bir ürünün stok kodu (önce), "Yastık kılıfı" adın başı, "Kılıf yastık için" içerik; gizli yastık yok
      expect(await adlar('yastık')).toEqual(['Zz kodu yastık olan', 'Yastık kılıfı', 'Kılıf yastık için']);
      expect(await adlar('gizli')).toEqual([]);
      expect(await adlar('6161000000031')).toEqual([]);
    });

    it('limit: varsayılan 20, en çok 50, fazlası `more`; 51 reddedilir', async () => {
      const d = await ara('set');
      expect(d.products.length).toBe(20);
      expect(d.more).toBe(true);
      const elli = await ara('set', '&limit=50');
      expect(elli.products.length).toBe(50);
      expect(elli.products.slice(0, 20)).toEqual(d.products);
      expect((await ara('set', '&limit=5')).products.length).toBe(5);
      expect((await ara('nevresim', '&limit=5')).more).toBe(false);
      expect((await h.call('kasa', 'GET', '/urunler/ara?q=set&limit=51')).status).toBe(422);
      expect((await h.call('kasa', 'GET', '/urunler/ara?q=set&limit=0')).status).toBe(422);
    });

    it('boş sorgu boş liste; tek harf yalnız adın başını arar', async () => {
      expect(await ara('')).toEqual({ products: [], more: false });
      expect(await ara('   ')).toEqual({ products: [], more: false });
      const { fold } = await import('@shared/urun-arama');
      const y = await adlar('y');
      expect(y).toContain('Yastık kılıfı');
      expect(y.every((n) => fold(n).startsWith('y')), y.join(', ')).toBe(true);
      // "Kılıf yastık için" ve "Zz kodu yastık olan" adın ortasında y taşır: tek harfle gelmez
      expect(y).not.toContain('Kılıf yastık için');
      expect(await adlar('z')).toEqual(['Zz kodu yastık olan']);
    });

    it('maliyet aramada da yalnız rapor.maliyet ile', async () => {
      expect((await ara('nevresim', '', 'patron')).products[0]).toHaveProperty('cost', 40000);
      expect((await ara('nevresim')).products[0]).not.toHaveProperty('cost');
    });

    it('arama dizini değişmeyen listede bir kez kurulur; sorgu LIMIT ile', async () => {
      const { katalogSayaci, koduSorgusu } = await import('../server/services/urun-katalogu');
      await ara('duvet');
      const d = katalogSayaci.dizin;
      for (const q of ['set', 'beige', 'nv-200', 'yastık', '6161000000017']) await ara(q);
      expect(katalogSayaci.dizin).toBe(d);
      const { db } = await import('../server/db/client');
      expect(koduSorgusu(db, 'barcode', 'X', 21).toSQL().sql).toMatch(/limit \?$/i);
    });
  });
});
