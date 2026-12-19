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

  it('kafe döneminin çevrilmemiş barkodu kafede olduğu gibi kalır (açılıştaki çevrim kafede hiçbir şey yazmaz)', async () => {
    const { db, schema } = await import('../server/db/client');
    const { ulid } = await import('../server/lib/ids');
    const { acilistaMagazaBarkodlari } = await import('../server/services/urun-katalogu');
    const kat = db.select().from(schema.categories).all()[0]!.id;
    db.insert(schema.products).values([
      { id: KAFE_ESKI.bosluklu, categoryId: kat, name: 'Eski kafe peçetesi', price: 1000, kdvRate: 10, barcode: '6161000000019 ' },
      { id: KAFE_ESKI.kucuk, categoryId: kat, name: 'Eski kafe bardağı', price: 1000, kdvRate: 10, barcode: 'ab 99' },
      { id: ulid(), categoryId: kat, name: 'Eski kafe tabağı', price: 1000, kdvRate: 10, barcode: '6161000000026' },
    ]).run();
    const denetim = db.select().from(schema.auditLog).all().length;
    expect(acilistaMagazaBarkodlari()).toBe(0);
    expect(db.select({ b: schema.products.barcode }).from(schema.products).all().map((r) => r.b)).toEqual(expect.arrayContaining(['6161000000019 ', 'ab 99']));
    expect(db.select().from(schema.auditLog).all().length).toBe(denetim);
  });
});

/** Kafe döneminde çevrilmeden yazılmış barkodlu ürünler (mağazaya geçişte çevrilir) */
const KAFE_ESKI = { bosluklu: '01KAFEESK1BARKODBOSLUKLU0', kucuk: '01KAFEESK1BARKODKUCUKHRF0' };

/** "bal" aramasının kesin sonuçları (karşılıksız arama, taban 79fcd701 ile aynı): adının başı, sonra içerik */
const BAL_TABAN = ['Balkabağı Latte', 'Buzlu Balkabağı Latte'];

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

    it('maliyetli liste tarayıcı önbelleğine yazılmaz: no-store ve kendi işaretiyle de hep 200 (gövdeli)', async () => {
      // İnceleme, 11 Ara 2026: `private, no-cache` maliyetli listeyi diske yazıyordu; oturum kapandıktan sonra
      // `cache: 'only-if-cached'` sunucuya gitmeden maliyeti okuyordu
      const p = await h.call<{ products: ProductDTO[] }>('patron', 'GET', '/urunler');
      expect(p.status).toBe(200);
      expect(p.headers.get('cache-control')).toBe('no-store');
      const tekrar = await h.call<{ products: ProductDTO[] }>('patron', 'GET', '/urunler', undefined, { 'if-none-match': p.headers.get('etag')! });
      expect(tekrar.status).toBe(200);
      expect(tekrar.headers.get('cache-control')).toBe('no-store');
      expect(tekrar.json.products.length).toBe(p.json.products.length);
      // Kasiyerin (maliyetsiz) listesi önbellekte durur
      expect((await h.call('kasa', 'GET', '/urunler')).headers.get('cache-control')).toBe('private, no-cache');
    });

    it('ürün değişince işaret değişir (eski işarete 200); ürün dışı olayda içerik aynıysa işaret aynı', async () => {
      const { katalogSayaci } = await import('../server/services/urun-katalogu');
      const once = (await h.ok<{ urunIsareti: string }>('kasa', 'GET', '/bootstrap')).urunIsareti;
      const sayac = katalogSayaci.liste;
      // Ayar olayı (`settings`) belleği eskitir, liste bir kez yeniden kurulur; içerik aynı olduğu için işaret aynı
      await h.ok('patron', 'PUT', '/admin/settings', { receiptFooter: 'Teşekkürler' });
      expect((await h.ok<{ urunIsareti: string }>('kasa', 'GET', '/bootstrap')).urunIsareti).toBe(once);
      expect(katalogSayaci.liste).toBe(sayac + 1);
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

    it('bir ürünün barkodu başka bir ürünün stok koduysa (raf etiketi) 409: iki ürün de eşleşir, ilki tek sanılmaz', async () => {
      // İnceleme, 11 Ara 2026: barkod tek ürün bulunca stok koduna bakılmıyordu; B'nin raf etiketi A'yı sattırıyordu
      const { db, schema } = await import('../server/db/client');
      const { ulid } = await import('../server/lib/ids');
      const a = ulid();
      const b = ulid();
      db.insert(schema.products).values([
        { id: a, categoryId: kat, name: 'Raf A iç barkod', price: 1000, kdvRate: 16, barcode: '20001001' },
        { id: b, categoryId: kat, name: 'Raf B stok kodu', price: 1000, kdvRate: 16, sku: '20001001' },
      ]).run();
      const r = await barkod('kasa', '20001001');
      expect([r.status, r.json.code]).toEqual([409, 'barcode_ambiguous']);
      expect(r.json.matches!.map((m) => m.id).sort()).toEqual([a, b].sort());
      expect(r.json).not.toHaveProperty('product');
      // Aynı ürünün barkodu ve stok kodu aynıysa tek ürün (barkod yolu)
      const c = await urun({ name: 'Raf C kendi kodu', barcode: '20001002', sku: '20001002' });
      expect((await barkod('kasa', '20001002')).json).toMatchObject({ via: 'barcode', product: { id: c } });
    });

    it('mağazada yazma anında çapraz tekillik: barkod başka ürünün stok kodu, stok kodu başka ürünün barkodu olamaz', async () => {
      const yeni = (body: Record<string, unknown>) => h.call<{ code: string; error: string; productId: string }>('patron', 'POST', '/admin/products', { categoryId: kat, kdvRate: 16, price: 100000, ...body });
      const x = await urun({ name: 'Çapraz X', barcode: '30001001' });
      const s1 = await yeni({ name: 'Çapraz Y', sku: '30001001' });
      expect([s1.status, s1.json.code, s1.json.productId]).toEqual([409, 'sku_taken', x]);
      expect(s1.json.error).toBe('Stok kodu 30001001 Çapraz X ürününde barkodu olarak kullanılıyor; barkod ve stok kodu iki üründe aynı olamaz, okutmada iki ürün eşleşir');
      const z = await urun({ name: 'Çapraz Z', sku: 'RAF-77' });
      const b1 = await yeni({ name: 'Çapraz W', barcode: 'raf-77' });
      expect([b1.status, b1.json.code, b1.json.productId]).toEqual([409, 'barcode_taken', z]);
      expect(b1.json.error).toBe('Barkod RAF-77 Çapraz Z ürününde stok kodu olarak kullanılıyor; barkod ve stok kodu iki üründe aynı olamaz, okutmada iki ürün eşleşir');
      // Düzenlemede de; ürünün kendi barkodu kendi stok kodu olabilir
      expect((await h.call<{ code: string }>('patron', 'PATCH', `/admin/products/${z}`, { barcode: '30001001' })).json.code).toBe('barcode_taken');
      expect((await h.call('patron', 'PATCH', `/admin/products/${z}`, { barcode: 'RAF-77' })).status).toBe(200);
      // İç boşluklu stok kodu ('ab 12' → 'AB 12') boşluksuz barkodla da çakışır: okutma 'AB 12'yi barkod olarak 'AB12' okur
      // (doğrulama, 11 Ara 2026: yazma anında yakalanmıyor, okutma 409 veriyordu)
      const bosluklu = await urun({ name: 'Boşluklu B', sku: 'ab 12' });
      const b2 = await yeni({ name: 'Boşluksuz A', barcode: 'AB12' });
      expect([b2.status, b2.json.code, b2.json.productId]).toEqual([409, 'barcode_taken', bosluklu]);
      expect((await barkod('kasa', 'AB 12')).json).toMatchObject({ via: 'sku', product: { id: bosluklu } });
    });

    it('GTIN denkleri: EAN-13 olarak okunan UPC-A ve 12 hane okunan EAN-13 bulunur; aynı GTIN ikinci ürüne yazılamaz', async () => {
      // İnceleme, 11 Ara 2026: baştaki sıfır farkı 404 veriyordu ve aynı GTIN iki ürüne yazılabiliyordu
      const upc = await urun({ name: 'İthal UPC ürünü', barcode: '036000291452' });
      const ean = await urun({ name: 'Sıfırlı EAN ürünü', barcode: '0012345678905' });
      for (const kod of ['036000291452', '0036000291452', '00036000291452']) expect((await barkod('kasa', kod)).json, kod).toMatchObject({ via: 'barcode', product: { id: upc } });
      expect((await barkod('kasa', '012345678905')).json).toMatchObject({ via: 'barcode', product: { id: ean } });
      // GTIN boyu olmayan kod denk sayılmaz
      expect((await barkod('kasa', '36000291452')).status).toBe(404);
      const ikinci = await h.call<{ code: string; productId: string }>('patron', 'POST', '/admin/products', { categoryId: kat, kdvRate: 16, price: 100000, name: 'Aynı GTIN EAN biçimi', barcode: '0036000291452' });
      expect([ikinci.status, ikinci.json.code, ikinci.json.productId]).toEqual([409, 'barcode_taken', upc]);
      // Sunucu araması tam kod adımında aynı denklikle
      expect((await h.ok<{ products: ProductDTO[] }>('kasa', 'GET', '/urunler/ara?q=0036000291452')).products[0]?.id).toBe(upc);
      // Kafeden kalan, iki biçimde yazılmış aynı GTIN: 409
      const { db, schema } = await import('../server/db/client');
      const { ulid } = await import('../server/lib/ids');
      db.insert(schema.products).values({ id: ulid(), categoryId: kat, name: 'Eski UPC kopyası', price: 1000, kdvRate: 16, barcode: '0036000291452' }).run();
      expect((await barkod('kasa', '036000291452')).json.code).toBe('barcode_ambiguous');
    });

    it('kafe döneminin çevrilmemiş barkodu mağazaya geçişte çevrilir: yinelenme gizlenmez (409), denetim kaydında', async () => {
      // İnceleme, 11 Ara 2026: '6161000000019 ' eşit sorguda görünmüyor, aynı barkodu taşıyan yeni ürün tek sanılıyordu
      const { db, schema } = await import('../server/db/client');
      const { eq, inArray } = await import('drizzle-orm');
      const ids = Object.values(KAFE_ESKI);
      expect(db.select({ id: schema.products.id, b: schema.products.barcode }).from(schema.products).where(inArray(schema.products.id, ids)).all().sort((x, y) => x.id.localeCompare(y.id))).toEqual(
        [{ id: KAFE_ESKI.bosluklu, b: '6161000000019' }, { id: KAFE_ESKI.kucuk, b: 'AB99' }].sort((x, y) => x.id.localeCompare(y.id)),
      );
      const kayit = db.select().from(schema.auditLog).where(eq(schema.auditLog.entityId, KAFE_ESKI.bosluklu)).all();
      expect(kayit.map((k) => k.message)).toContain('Mağaza kasası barkodu okutmaya uygun biçime çevirdi: Eski kafe peçetesi "6161000000019 " → 6161000000019');
      expect((await barkod('kasa', 'ab99')).json.product?.id).toBe(KAFE_ESKI.kucuk);
      // Aynı barkodu çevrilmiş haliyle taşıyan yeni ürün (doğrudan yazılmış): okutma ikisini de bulur
      const { ulid } = await import('../server/lib/ids');
      db.insert(schema.products).values({ id: ulid(), categoryId: kat, name: 'Yeni peçete', price: 1000, kdvRate: 16, barcode: '6161000000019' }).run();
      expect((await barkod('kasa', '6161000000019')).json.code).toBe('barcode_ambiguous');
      // Sonradan çevrilmemiş kayıt kalırsa açılıştaki çevrim yakalar; çakışma uyarısı yazılır, menü olayı yayılır
      const { acilistaMagazaBarkodlari } = await import('../server/services/urun-katalogu');
      const { bus } = await import('../server/lib/events');
      const olaylar: string[] = [];
      const dinle = (e: { topic: string }) => olaylar.push(e.topic);
      bus.on('event', dinle);
      const eski = ulid();
      db.insert(schema.products).values({ id: eski, categoryId: kat, name: 'Eski tabak kopyası', price: 1000, kdvRate: 16, barcode: ' 6161000000026' }).run();
      expect(acilistaMagazaBarkodlari()).toBe(1);
      expect(acilistaMagazaBarkodlari()).toBe(0);
      bus.off('event', dinle);
      expect(olaylar.filter((t) => t === 'menu')).toEqual(['menu']);
      expect((await barkod('kasa', '6161000000026')).json.code).toBe('barcode_ambiguous');
      const uyari = db.select().from(schema.auditLog).where(eq(schema.auditLog.severity, 'uyari')).all().map((k) => k.message);
      const tabak = uyari.filter((m) => m.startsWith('6161000000026 barkodu birden çok üründe: '));
      expect(tabak.length).toBe(1);
      expect(tabak[0]).toContain('Eski kafe tabağı');
      expect(tabak[0]).toContain('Eski tabak kopyası');
      // Bu çevrimle ilgisiz, önceden de yinelenen barkod (kafeden kalan iki kupa) yeniden uyarılmaz
      expect(uyari.some((m) => m.includes('Eski kupa A'))).toBe(false);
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
      // GTIN denkleriyle (`IN (…)`) de dizinden
      const { barkodDenkleri } = await import('@shared/urun-alanlari');
      const bIn = await plan(koduSorgusu(db, 'barcode', barkodDenkleri('036000291452'), 11));
      expect(bIn.join(' | ')).toMatch(/SEARCH products USING INDEX products_barcode_idx \(barcode=\?\)/);
      const sIn = await plan(koduSorgusu(db, 'sku', barkodDenkleri('036000291452'), 11));
      expect(sIn.join(' | ')).toMatch(/SEARCH products USING INDEX products_sku_idx \(sku=\?\)/);
      b.push(...bIn);
      s.push(...sIn);
      const q = urunSorgulari(db, [id.nevresim]);
      expect((await plan(q.urunler)).join(' | ')).toMatch(/SEARCH products USING INDEX sqlite_autoindex_products_1 \(id=\?\)/);
      expect((await plan(q.baglar)).join(' | ')).toMatch(/SEARCH product_option_groups USING (COVERING )?INDEX/);
      for (const p of [...b, ...s, ...(await plan(q.urunler)), ...(await plan(q.baglar))]) expect(p).not.toMatch(/^SCAN (products|product_option_groups)\b(?! USING)/);
    });
  });

  describe('sunucuda arama', () => {
    type Ara = { products: ProductDTO[]; more: boolean; similarFrom: number };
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
      expect(await ara('')).toEqual({ products: [], more: false, similarFrom: 0 });
      expect(await ara('   ')).toEqual({ products: [], more: false, similarFrom: 0 });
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

    it('Türkçe ↔ İngilizce karşılık ve tek harf hatası kasa ekranının sözlüğü ve toleransıyla; önceki sonuçlar önde, aynı sırada', async () => {
      const { fold, searchProducts } = await import('@shared/urun-arama');
      await urun({ name: 'Çilekli reçel', sku: 'RC-1' });
      await urun({ name: 'Honey jar', sku: 'HJ-1' });
      // İngilizce adla Türkçe adlı ürün; Türkçe adla İngilizce adlı ürün, sözlüğün karşılığı adın ve içeriğin sonuçlarından sonra
      expect(await adlar('strawberry')).toContain('Çilekli reçel');
      const balYanit = await ara('bal');
      const bal = balYanit.products.map((p) => p.name);
      expect(bal.at(-1)).toBe('Honey jar');
      expect(bal.slice(0, -1).every((n) => fold(n).includes('bal')), bal.join(', ')).toBe(true);
      // Kesin sonuçların tamamı ve sırası tabanla (karşılıksız arama) aynı; karşılık yalnız sonda, benzer olarak
      expect(bal.slice(0, balYanit.similarFrom)).toEqual(BAL_TABAN);
      expect(bal.slice(balYanit.similarFrom)).toEqual(['Honey jar']);
      // Tek harf hatası (yazım hatası toleransı): kesin sonuç yokken benzerler
      expect(await adlar('reçek')).toEqual(['Çilekli reçel']);
      expect(await adlar('honry')).toContain('Honey jar');
      const yastik = await adlar('cushon');
      expect(yastik.length).toBeGreaterThan(0);
      expect(yastik.every((n) => n.startsWith('Cushion cover')), yastik.join(', ')).toBe(true);
      // Kasa ekranının araması aynı ürünleri benzer bulur (aynı işlevler, shared/urun-arama.ts)
      const tum = await liste('kasa');
      for (const q of ['reçek', 'honry', 'cushon']) {
        const istemci = searchProducts(tum, q);
        expect(istemci.exact).toEqual([]);
        expect(await adlar(q), q).toEqual(istemci.similar.map((p) => p.name));
      }
      // Okunan kodun bir hanesi yanlışsa başka ürünün kodu benzer çıkmaz (kodlar yazım hatası toleransına girmez)
      expect(await adlar('6161000000018')).toEqual([]);
    });

    it('karşılık yalnız adın ve kısa adın sözcük başında; kodda, nitelikte ve sözcüğün ortasında karşılık gürültüsü yok (inceleme)', async () => {
      await urun({ name: 'Casual shirt', sku: 'CS-1' });
      await urun({ name: 'Tissue box', sku: 'TB-1' });
      await urun({ name: 'Samsung charger', sku: 'SM-1' });
      await urun({ name: 'Basketball', sku: 'BB-1' });
      await urun({ name: 'Lip balm', sku: 'LB-1' });
      await urun({ name: 'Leather belt', sku: 'LT-1', attributes: [{ name: 'Colour', value: 'Kahverengi' }] });
      await urun({ name: 'Kanvas çanta', sku: 'KC-1', groupCode: 'KAHVE-1' });
      await urun({ name: 'Teal mug', sku: 'TM-1' });
      await urun({ name: 'Su şişesi', sku: 'SS-1' });
      await urun({ name: 'Bal kavanozu 450 g', sku: 'BK-1' });
      await urun({ name: 'Kahve fincanı', sku: 'KF-1' });
      const gurultu = ['Casual shirt', 'Tissue box', 'Samsung charger', 'Basketball', 'Lip balm', 'Leather belt', 'Kanvas çanta', 'Teal mug'];
      for (const [q, karsilik] of [['honey', 'Bal kavanozu 450 g'], ['water', 'Su şişesi'], ['coffee', 'Kahve fincanı'], ['tea', 'Çay']] as const) {
        const r = await ara(q, '&limit=50');
        const ad = r.products.map((p) => p.name);
        expect(r.more, q).toBe(false);
        // "tea" kendi adıyla "Teal mug"u kesin bulur (alt dize, bugünkü gibi); karşılığı "çay" adında Çay sözcüğü olanları benzer olarak getirir
        for (const g of gurultu.filter((g) => !(q === 'tea' && g === 'Teal mug'))) expect(ad, q).not.toContain(g);
        expect(ad.slice(r.similarFrom), q).toContain(karsilik);
      }
      // Karşılık sözcüğü üç harf ve kısaysa yalnız aynen: "çay" → "tea" "Teal mug"u, "bal" → "honey" "Honey jar"ı bulur
      const cay = await ara('çay', '&limit=50');
      expect(cay.products.map((p) => p.name)).not.toContain('Teal mug');
    });

    it('kısa sorgu (1–3 harf): tek harf benzer getirmez; iki ve üç harfte karşılık yalnız sözcük başında, kesin sonuçlar önde', async () => {
      const { fold } = await import('@shared/urun-arama');
      for (const q of ['s', 'k', 'y', 'ç']) {
        const r = await ara(q, '&limit=50');
        expect(r.similarFrom, q).toBe(r.products.length);
      }
      for (const q of ['su', 'ka', 'bal', 'çay', 'süt', 'muz']) {
        const r = await ara(q, '&limit=50');
        const kesin = r.products.slice(0, r.similarFrom);
        const benzer = r.products.slice(r.similarFrom);
        // Kesin sonuçların hepsi sorguyu adında, kısa adında, kodunda ya da niteliğinde taşır (bugünkü kural)
        for (const p of kesin) expect(fold([p.name, p.shortName, p.barcode, p.sku, p.groupCode, ...(p.attributes ?? []).map((a) => a.value)].filter(Boolean).join(' ')), q).toContain(fold(q));
        for (const p of benzer) expect(['Casual shirt', 'Tissue box', 'Samsung charger', 'Basketball', 'Lip balm', 'Teal mug'], q).not.toContain(p.name);
      }
      // "su" → "water": benzerler adı "water" sözcüğüyle başlayanlar
      const su = await ara('su', '&limit=50');
      const suBenzer = su.products.slice(su.similarFrom);
      expect(suBenzer.length).toBeGreaterThan(0);
      expect(suBenzer.every((p) => fold(p.name).split(/[^a-z0-9]+/).some((t) => t.startsWith('water'))), suBenzer.map((p) => p.name).join(', ')).toBe(true);
    });
  });
});
