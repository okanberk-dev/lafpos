import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { eq, isNull } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ikizAnahtari, ikizOzetiTemiz, ikizPlani, type IkizUrunu } from '@shared/menu-ikiz';
import { komutDogrula, komutOzeti } from '@shared/kontrol';
import { type Harness, startApp } from './harness';

/**
 * Yerel ikizler (MARINA-İKİZ; shared/menu-ikiz.ts, server/sync/menu-ikiz.ts). Kabul: kuru çalıştırma hiçbir şey yazmaz;
 * uygulama yalnız gün kapalıyken, kuru çalıştırmanın listesiyle ve adlı yedekten sonra; fiyatı farklı ikize dokunulmaz;
 * yerelde Büyük boyu olmayanın siteli ikizinde Büyük boy bu şubede kapalı kalır (site eşitlemesi de yazmaz); geri alma
 * hepsini döndürür; geçiş raporu görünen yerel ikizi engel sayar.
 */
const u = (id: string, name: string, extSource: string | null, price: number, priceL: number | null = null, hidden = false): IkizUrunu => ({ id, name, extSource, extRemovedAt: null, hidden, price, priceL });

describe('eşleme kuralları (saf)', () => {
  it('ad anahtarı büyük/küçük harf, Türkçe harf ve noktalamayı yok sayar', () => {
    expect(ikizAnahtari('KUZU KULAGI')).toBe(ikizAnahtari('Kuzu Kulağı'));
    expect(ikizAnahtari("L'AF CHOCOLATE")).toBe(ikizAnahtari("L'Af Chocolate"));
    expect(ikizAnahtari('ÇITIR LATTE')).toBe(ikizAnahtari('Çıtır Latte'));
    expect(ikizAnahtari('FİLTRE KAHVE')).toBe('filtre kahve');
  });

  it('kesin, elle ve eşlenmeyen ikizler; fiyat farkı, Büyük boy, kaldırılan ve temizlenecek', () => {
    const urunler = [
      u('y1', 'AMERICANO', null, 18500),
      u('s1', 'Americano', 'laffogato', 18500, 20500, true),
      u('y2', 'TEA', null, 5000, 7500),
      u('s2', 'Tea', 'laffogato', 7500, 10000, true),
      u('y3', 'LOTUS MAGNOLYA', null, 29000),
      u('s3', 'Lotus Magnolia', 'laffogato', 29000, null, true),
      u('y4', 'HİNDİ FÜME BAGEL', null, 14000),
      u('s4', 'Hindi Fümeli Sandviç', 'laffogato', 35000, null, true),
      u('y5', "L'AF CHOCOLATE", null, 22000),
      u('s5', "L'Af Chocolate", 'laffogato', 22000, 24000, true),
      u('y6', 'Burger Yiyelim MEDIUM TEA', null, 3000),
      u('y7', 'SYRUP', null, 5000, null, true),
      u('s7', 'Syrup', 'laffogato', 5000),
      u('y8', 'Karaoke odası', null, 100000),
      u('y9', 'LATTE', null, 20000),
      u('s9', 'Latte', 'laffogato', 20000, 21500, true),
      u('p9', 'latte', 'panel', 20000, 21500, true),
    ];
    const { plan, degisiklikler } = ikizPlani(urunler, 1);
    const satir = (id: string) => plan.satirlar.find((s) => s.yerelId === id)!;
    expect(satir('y1')).toMatchObject({ tur: 'kesin', durum: 'uygulanir', ikizId: 's1', lKapanir: true });
    expect(satir('y2')).toMatchObject({ durum: 'fiyat-farki', ikizId: 's2' });
    expect(satir('y3')).toMatchObject({ tur: 'elle', durum: 'uygulanir', ikizId: 's3', lKapanir: false });
    expect(plan.satirlar.some((s) => s.yerelId === 'y4')).toBe(false);
    expect(satir('y5')).toMatchObject({ tur: 'kaldir', durum: 'uygulanir' });
    expect(satir('s5')).toMatchObject({ tur: 'kaldir', durum: 'zaten' });
    expect(satir('y6')).toMatchObject({ tur: 'temiz', durum: 'uygulanir' });
    expect(satir('y7')).toMatchObject({ durum: 'zaten' });
    expect(plan.satirlar.some((s) => s.yerelId === 'y8')).toBe(false);
    expect(satir('y9')).toMatchObject({ durum: 'belirsiz' });
    expect(plan.sayilar).toEqual({ uygulanir: 4, fiyatFarki: 1, belirsiz: 1, zaten: 2 });
    // Fiyatı farklı (TEA) ve belirsiz (LATTE) satırların ürününe dokunulmaz; siteli L'Af Chocolate gizli kalır
    const ids = new Set(degisiklikler.map((d) => d.urunId));
    for (const id of ['y2', 's2', 'y9', 's9', 'p9', 's5', 'y4', 's4', 'y8']) expect(ids.has(id)).toBe(false);
    expect(degisiklikler).toContainEqual({ urunId: 's1', hidden: false, lKapat: true });
    expect(degisiklikler).toContainEqual({ urunId: 'y1', hidden: true, lKapat: false });
    expect(degisiklikler).toContainEqual({ urunId: 'y5', hidden: true, lKapat: false });
    // Aynı ürünlerle aynı parmak izi
    expect(ikizPlani(urunler, 2).plan.iz).toBe(plan.iz);
    // Büyük boyu zaten kapalı ikiz yeniden kapatılmaz; yereli gizli ve ikizi görünürse "zaten"
    const sonra = ikizPlani([u('y1', 'AMERICANO', null, 18500, null, true), u('s1', 'Americano', 'laffogato', 18500, null, false)], 3, new Set(['s1']));
    expect(sonra.plan.satirlar[0]).toMatchObject({ durum: 'zaten' });
    expect(sonra.degisiklikler).toEqual([]);
  });

  it('kaldırma yalnız yerel kopyası olan şubede: ikizi olmayan şubede siteli ürüne dokunulmaz', () => {
    const { plan, degisiklikler } = ikizPlani([u('s5', "L'Af Chocolate", 'laffogato', 22000), u('d', 'deneme 2', null, 25000, null, true)], 1);
    expect(degisiklikler).toEqual([]);
    expect(plan.satirlar.map((s) => [s.yerel, s.durum])).toEqual([['deneme 2', 'zaten']]);
  });

  it('Uzaktan özeti bozuk alanları düşürür, sözleşme yeni türü doğrular', () => {
    const { plan } = ikizPlani([u('y1', 'AMERICANO', null, 18500), u('s1', 'Americano', 'laffogato', 18500, 20500, true)], 5);
    expect(ikizOzetiTemiz({ aday: 1, plan, uygulama: null, geri: null })).toEqual({ aday: 1, plan, uygulama: null, geri: null });
    expect(ikizOzetiTemiz({ aday: -1 })).toBeUndefined();
    expect(ikizOzetiTemiz({ aday: 2, plan: { at: 'x' }, uygulama: { at: 1 } })).toEqual({ aday: 2, plan: null, uygulama: null, geri: null });
    expect(komutDogrula('menu.ikiz', { islem: 'uygula' })).toEqual({ ok: true, tur: 'menu.ikiz', veri: { islem: 'uygula' } });
    expect(komutDogrula('menu.ikiz', { islem: 'sil' }).ok).toBe(false);
    expect(komutOzeti('menu.ikiz', { islem: 'geri' })).toBe('Yerel ikizler: geri al');
  });
});

describe('kasada uygulama ve geri alma', () => {
  let h: Harness;
  let client: typeof import('../server/db/client');
  let ikiz: typeof import('../server/sync/menu-ikiz');
  const urun = (id: string) => client.db.select().from(client.schema.products).where(eq(client.schema.products.id, id)).get()!;
  const adla = (name: string) => client.db.select().from(client.schema.products).where(eq(client.schema.products.name, name)).get()!;
  const ids: Record<string, string> = {};

  beforeAll(async () => {
    h = await startApp();
    client = await import('../server/db/client');
    ikiz = await import('../server/sync/menu-ikiz');
    const { db, schema } = client;
    const kat = db.select().from(schema.categories).all()[0]!;
    const yerel = async (name: string, price: number, priceL?: number) => (await h.ok<{ id: string }>('patron', 'POST', '/admin/products', { name, categoryId: kat.id, price, kdvRate: 10, ...(priceL ? { priceL } : {}) })).id;
    // Marina gibi: siteli kopyalar gizli, aynı adlı yerel kopyalar satılıyor
    for (const n of ['Americano', 'San Sebastian', 'Çay']) db.update(schema.products).set({ hidden: true }).where(eq(schema.products.name, n)).run();
    ids.yAmericano = await yerel('AMERICANO', adla('Americano').price);
    ids.ySan = await yerel('SAN SEBASTIAN', adla('San Sebastian').price);
    ids.yCay = await yerel('ÇAY', 5000, 7500);
    ids.yBurger = await yerel('Burger Yiyelim MEDIUM TEA', 3000);
    ids.yKaraoke = await yerel('Karaoke Box', 40000);
    ids.sAmericano = adla('Americano').id;
    ids.sSan = adla('San Sebastian').id;
    ids.sCay = adla('Çay').id;
  }, 60_000);
  afterAll(() => h?.cleanup());

  const acikGun = () => client.db.select().from(client.schema.businessDays).where(isNull(client.schema.businessDays.closedAt)).get();
  const yedekler = async (ad: string) => {
    const { env } = await import('../server/env');
    const dir = join(env.dataDir, 'backups');
    return existsSync(dir) ? readdirSync(dir).filter((f) => f.includes(ad)) : [];
  };

  it('kuru çalıştırmadan uygulanmaz; kuru çalıştırma hiçbir ürünü yazmaz', async () => {
    const r = await h.call<{ code: string }>('patron', 'POST', '/sync/menu-ikiz/uygula');
    expect(r.status).toBe(409);
    expect(r.json.code).toBe('no_plan');
    const once = JSON.stringify(client.db.select().from(client.schema.products).all());
    const d = await h.ok<{ plan: { sayilar: Record<string, number> }; mesaj: string }>('patron', 'POST', '/sync/menu-ikiz/dene');
    expect(d.plan.sayilar).toMatchObject({ uygulanir: 3, fiyatFarki: 1 });
    expect(d.mesaj).toContain('hiçbir şey değişmedi');
    expect(JSON.stringify(client.db.select().from(client.schema.products).all())).toBe(once);
    // Uzaktan özeti: canlı aday (Americano, San Sebastian, Çay) ve kuru çalıştırmanın listesi
    expect(ikiz.ikizUzaktanOzeti()).toMatchObject({ aday: 3, plan: { sayilar: { uygulanir: 3 } }, uygulama: null });
  });

  it('geçiş raporu görünen yerel ikizi engel sayar', async () => {
    const pm = await import('../server/sync/panel-menu');
    const liste = { kaynak: 'panel', isaret: 'x', complete: true, nextAfter: null, now: null, nextPriceAt: null, categories: new Map(), items: [], gorulenler: [], kimliksiz: 0, atlanan: [] } as unknown as Parameters<typeof pm.gecisPlani>[1];
    const { rapor } = pm.gecisPlani(client.db, liste, 'karma', Date.now(), { items: null, neden: 'test' });
    const ikizler = rapor.satirlar.filter((s) => s.tur === 'ikiz');
    expect(new Set(ikizler.map((s) => s.ad))).toEqual(new Set(['AMERICANO', 'ÇAY', 'SAN SEBASTIAN']));
    expect(ikizler.every((s) => s.engeller)).toBe(true);
    expect(rapor.sayilar.ikiz).toBe(3);
    // İkizi olmayan yerel ürün yerel kalır
    expect(rapor.satirlar.find((s) => s.ad === 'Karaoke Box')).toMatchObject({ tur: 'yerel', engeller: false });
  });

  it('gün açıkken uygulanmaz', async () => {
    await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
    const r = await h.call<{ code: string }>('patron', 'POST', '/sync/menu-ikiz/uygula');
    expect(r.status).toBe(409);
    expect(r.json.code).toBe('day_open');
    expect(urun(ids.yAmericano).hidden).toBe(false);
    await h.ok('mudur', 'POST', '/cash/day/close', { countedCash: null });
    expect(acikGun()).toBeUndefined();
  });

  it('gün kapalıyken yedekle uygular: yerel gizli, siteli görünür, Büyük boy kapalı; fiyatı farklı olana dokunmaz', async () => {
    const r = await h.ok<{ mesaj: string; uygulama: { urun: number; lKapali: number } }>('patron', 'POST', '/sync/menu-ikiz/uygula');
    expect(r.mesaj).toContain('Uygulandı');
    expect(await yedekler('ikiz-oncesi')).toHaveLength(1);
    expect(urun(ids.yAmericano).hidden).toBe(true);
    expect(urun(ids.sAmericano)).toMatchObject({ hidden: false, priceL: null });
    expect(urun(ids.ySan).hidden).toBe(true);
    expect(urun(ids.sSan).hidden).toBe(false);
    expect(urun(ids.yBurger).hidden).toBe(true);
    // Çay: kasada 50 / 75, sitede başka fiyat: dokunulmaz
    expect(urun(ids.yCay).hidden).toBe(false);
    expect(urun(ids.sCay).hidden).toBe(true);
    expect(urun(ids.yKaraoke).hidden).toBe(false);
    expect([...ikiz.boyKapali()]).toEqual([ids.sAmericano]);
    expect(r.uygulama).toMatchObject({ urun: 5, lKapali: 1 });
    expect(client.db.select().from(client.schema.auditLog).all().some((a) => a.action === 'menu.ikiz')).toBe(true);
  });

  it('site eşitlemesi kapalı Büyük boyu yeniden yazmaz; kasada L satılamaz', async () => {
    const { applyMenu, previewMenu } = await import('../server/sync/laffogato-menu');
    const menu = JSON.parse(readFileSync(resolve(__dirname, '../server/db/menu-snapshot.json'), 'utf8'));
    expect(previewMenu(client.db, menu).changes.filter((c) => c.productId === ids.sAmericano)).toEqual([]);
    client.tx((t) => applyMenu(t, menu));
    expect(urun(ids.sAmericano).priceL).toBeNull();
    // Kapatılmamış üründe L duruyor
    expect(adla('Latte').priceL).not.toBeNull();
    // Satışta fiyat kasada belirlenir: tek boy üründe L seçilemez
    const { normalizeSize, sizePrice } = await import('../server/services/menu');
    expect(() => sizePrice(urun(ids.sAmericano), 'L')).toThrow();
    expect(normalizeSize(urun(ids.sAmericano), 'L')).toBe('TEK');
  });

  it('geri alma hepsini önceki hâline döndürür (yedekle)', async () => {
    const r = await h.ok<{ mesaj: string }>('patron', 'POST', '/sync/menu-ikiz/geri');
    expect(r.mesaj).toContain('Geri alındı');
    expect(await yedekler('ikiz-geri-oncesi')).toHaveLength(1);
    expect(urun(ids.yAmericano).hidden).toBe(false);
    expect(urun(ids.sAmericano).hidden).toBe(true);
    expect(urun(ids.sAmericano).priceL).not.toBeNull();
    expect(urun(ids.ySan).hidden).toBe(false);
    expect(urun(ids.sSan).hidden).toBe(true);
    expect(urun(ids.yBurger).hidden).toBe(false);
    expect([...ikiz.boyKapali()]).toEqual([]);
    expect((await h.call('patron', 'POST', '/sync/menu-ikiz/geri')).status).toBe(409);
    expect(ikiz.ikizUzaktanOzeti()).toMatchObject({ aday: 3, plan: null, uygulama: null, geri: { kim: expect.any(String) } });
  });
});
