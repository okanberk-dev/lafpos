import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { eq, isNull } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { IKIZ_OZET_EN_COK_BAYT, ikizAnahtari, ikizOzetiniSigdir, ikizOzetiTemiz, ikizPlani, type IkizUrunu } from '@shared/menu-ikiz';
import { KONTROL_DURUM_EN_COK, komutDogrula, komutOzeti } from '@shared/kontrol';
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

  it('KDV farkı fiyat farkı gibi bekler; iki kopya da gizliyse dokunulmaz; satışta olmayan ve happy hour farkı elle bakılır', () => {
    const k = (x: IkizUrunu, ek: Partial<IkizUrunu>): IkizUrunu => ({ ...x, ...ek });
    const urunler = [
      // KDV: kasada %10, sitede %20; fiyat aynı
      k(u('y1', 'CROISSANT', null, 9000), { kdvRate: 10 }),
      k(u('s1', 'Croissant', 'laffogato', 9000, null, true), { kdvRate: 20 }),
      // İki kopya da gizli: bugün satılmıyor
      u('y2', 'SAHLEP', null, 12000, null, true),
      u('s2', 'Sahlep', 'laffogato', 12000, null, true),
      // Siteli kopya Tükendi
      k(u('y3', 'BROWNIE', null, 11000), { satista: true }),
      k(u('s3', 'Brownie', 'laffogato', 11000, null, true), { satista: false }),
      // Happy hour yalnız yerel kopyada
      k(u('y4', 'MOCHA', null, 21000), { happyHour: 'hh1' }),
      k(u('s4', 'Mocha', 'laffogato', 21000, null, true), { happyHour: '' }),
      // Uygulanır ama dikkat: hazırlık yeri, kategori, paket platformu eşlemesi
      k(u('y5', 'CHAI LATTE', null, 19000), { kdvRate: 10, istasyon: 'Bar', kategori: 'Kahveler', platform: true, happyHour: '' }),
      k(u('s5', 'Chai Latte', 'laffogato', 19000, null, true), { kdvRate: 10, istasyon: 'Mutfak', kategori: 'Sıcaklar', happyHour: '' }),
    ];
    const { plan, degisiklikler } = ikizPlani(urunler, 1);
    const satir = (id: string) => plan.satirlar.find((s) => s.yerelId === id)!;
    expect(satir('y1')).toMatchObject({ durum: 'fiyat-farki' });
    expect(satir('y1').not).toContain('KDV farklı: kasada %10, siteli kopyada %20');
    expect(satir('y1').not).not.toContain('Fiyat farklı');
    expect(satir('y2')).toMatchObject({ durum: 'zaten' });
    expect(satir('y2').not).toContain('İki kopya da gizli');
    expect(satir('y3')).toMatchObject({ durum: 'belirsiz' });
    expect(satir('y3').not).toContain('satışta değil');
    expect(satir('y4')).toMatchObject({ durum: 'belirsiz' });
    expect(satir('y4').not).toContain('Happy hour');
    expect(satir('y5')).toMatchObject({ durum: 'uygulanir' });
    expect(satir('y5').not).toContain('KDV %10');
    expect(satir('y5').not).toContain('adı ekranda ve fişte “Chai Latte” olur');
    expect(satir('y5').uyari).toContain('kasada “Bar”, siteli kopyada “Mutfak”');
    expect(satir('y5').uyari).toContain('Ürün eşleme');
    // Kategori değişmesi dikkat notu değil, engellemeyen bilgi (8 Aralık 2026)
    expect(satir('y5').uyari).not.toContain('Kategori');
    expect(satir('y5').bilgi).toBe('Kategori değişir: “Kahveler” → “Sıcaklar” (satış ekranındaki sekme ve rapordaki kategori)');
    // Yalnız uygulanır satırın ürünleri değişir
    expect(new Set(degisiklikler.map((d) => d.urunId))).toEqual(new Set(['y5', 's5']));
    expect(plan.sayilar).toEqual({ uygulanir: 1, fiyatFarki: 1, belirsiz: 2, zaten: 1 });
    // Uzaktan özeti uyarıyı taşır
    expect(ikizOzetiTemiz({ aday: 1, plan, uygulama: null, geri: null })?.plan?.satirlar.find((s) => s.yerelId === 'y5')?.uyari).toBe(satir('y5').uyari);
    expect(ikizOzetiTemiz({ aday: 1, plan, uygulama: null, geri: null })?.plan?.satirlar.find((s) => s.yerelId === 'y5')?.bilgi).toBe(satir('y5').bilgi);
  });

  it('Uzaktan özeti bayt bütçesine sığar: liste sondan kısalır, sayılar ve parmak izi aynı kalır', () => {
    const urunler: IkizUrunu[] = [];
    for (let i = 0; i < 120; i++) urunler.push(u(`y${i}`, `ÜRÜN ${i}`, null, 10000 + i), u(`s${i}`, `Ürün ${i}`, 'laffogato', 10000 + i, null, true));
    const { plan } = ikizPlani(urunler, 1);
    const ozet = { aday: 120, plan, uygulama: null, geri: null };
    const kucuk = ikizOzetiniSigdir(ozet, 8 * 1024);
    expect(new TextEncoder().encode(JSON.stringify(kucuk)).length).toBeLessThanOrEqual(8 * 1024);
    expect(kucuk.plan!.satirlar.length).toBeLessThan(plan.satirlar.length);
    expect(kucuk.plan!.satirlar.length + kucuk.plan!.kesilen).toBe(plan.satirlar.length + plan.kesilen);
    expect(kucuk.plan).toMatchObject({ iz: plan.iz, sayilar: plan.sayilar });
    expect(kucuk.plan!.satirlar).toEqual(plan.satirlar.slice(0, kucuk.plan!.satirlar.length));
    // Sığan özete dokunulmaz
    expect(ikizOzetiniSigdir(ozet, 1024 * 1024)).toBe(ozet);
  });

  it('Marina boyutunda liste (99 uygulanır, 1 fiyat farkı, 1 zaten) Uzaktan özetine kesilmeden sığar', () => {
    // 6 Aralık: Marina'nın 101 satırı 40 KB'a sığmadı, son 11 satır Uzaktan'a ulaşmadı ve onay kilitli kaldı. Satırlar
    // gerçek listedeki gibi (satır başı ~445 bayt): ULID kimlik, Büyük boyu kapanan siteli kopya, KDV, ad farkı; üçte
    // ikisinde dikkat notu
    const ulid = (on: string, i: number) => `01M7ZR${on}${String(i).padStart(4, '0')}HVJ8C52W9DRVQ`;
    const urunler: IkizUrunu[] = [];
    for (let i = 0; i < 99; i++) {
      urunler.push(
        { ...u(ulid('Y', i), `BUZLU LATTE ${i}`, null, 18500 + i * 100), kdvRate: 10, istasyon: 'Bar' },
        { ...u(ulid('S', i), `Buzlu Latte ${i}`, 'laffogato', 18500 + i * 100, 20500 + i * 100, true), kdvRate: 10, istasyon: i % 3 ? 'Mutfak' : 'Bar' },
      );
    }
    urunler.push(u(ulid('Y', 990), 'TEA', null, 5000, 7500), u(ulid('S', 990), 'Tea', 'laffogato', 7500, 10000, true));
    urunler.push(u(ulid('Y', 991), 'deneme 2', null, 25000, null, true));
    const { plan } = ikizPlani(urunler, 1);
    expect(plan.sayilar).toEqual({ uygulanir: 99, fiyatFarki: 1, belirsiz: 0, zaten: 1 });
    const ozet = { aday: 100, plan, uygulama: null, geri: null };
    const bayt = new TextEncoder().encode(JSON.stringify(ozet)).length;
    // Eski 40 KB sınırı bu listeyi keserdi; yeni bütçede satır başı ~80 bayttan çok pay kalır (notlar biraz uzasa da sığar)
    expect(bayt).toBeGreaterThan(40 * 1024);
    expect(bayt).toBeLessThan(IKIZ_OZET_EN_COK_BAYT - 80 * 101);
    const sigan = ikizOzetiniSigdir(ozet);
    expect(sigan).toBe(ozet);
    expect(sigan.plan!.kesilen).toBe(0);
    expect(ikizOzetiTemiz(sigan)!.plan!.satirlar.filter((s) => s.durum === 'uygulanir')).toHaveLength(99);
    // Özetin geri kalanına (personel, roller, ayarlar; Marina'da ~5 KB) toplam sınırda yer kalır
    expect(IKIZ_OZET_EN_COK_BAYT + 6 * 1024).toBeLessThanOrEqual(KONTROL_DURUM_EN_COK);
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
    // Görülen listenin parmak izi (yalnız uygulamada taşınır)
    expect(komutDogrula('menu.ikiz', { islem: 'uygula', iz: plan.iz })).toEqual({ ok: true, tur: 'menu.ikiz', veri: { islem: 'uygula', iz: plan.iz } });
    expect(komutDogrula('menu.ikiz', { islem: 'dene', iz: plan.iz })).toEqual({ ok: true, tur: 'menu.ikiz', veri: { islem: 'dene' } });
    expect(komutDogrula('menu.ikiz', { islem: 'uygula', iz: 'X;1' }).ok).toBe(false);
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
    // Americano ve San Sebastian'ın yerel kopyası siteli kopyanın kategorisinde, hazırlık yerinde, KDV'sinde ve
    // seçenekleriyle: dikkat notu yok, elle "Uygula" onları uygular
    const ikizi = async (name: string, ikizAdi: string) => {
      const s = adla(ikizAdi);
      const { id } = await h.ok<{ id: string }>('patron', 'POST', '/admin/products', { name, categoryId: s.categoryId, price: s.price, kdvRate: s.kdvRate });
      db.update(schema.products).set({ stationId: s.stationId }).where(eq(schema.products.id, id)).run();
      const POG = schema.productOptionGroups;
      for (const g of db.select().from(POG).where(eq(POG.productId, s.id)).all()) db.insert(POG).values({ ...g, productId: id }).run();
      return id;
    };
    ids.yAmericano = await ikizi('AMERICANO', 'Americano');
    ids.ySan = await ikizi('SAN SEBASTIAN', 'San Sebastian');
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
    // Bayt bütçesi küçükse liste kısalır, parmak izi aynı kalır; kasanın özeti bulutun sınırını aşmaz
    const tam = ikiz.ikizUzaktanOzeti()!;
    const dar = ikiz.ikizUzaktanOzeti(Date.now(), 900)!;
    expect(dar.plan!.satirlar.length).toBeLessThan(tam.plan!.satirlar.length);
    expect(dar.plan!.iz).toBe(tam.plan!.iz);
    const { kontrolDurumu } = await import('../server/sync/kontrol');
    const { KONTROL_DURUM_EN_COK } = await import('@shared/kontrol');
    const ozet = kontrolDurumu();
    expect(ozet.ikiz?.plan?.iz).toBe(tam.plan!.iz);
    expect(Buffer.byteLength(JSON.stringify(ozet))).toBeLessThanOrEqual(KONTROL_DURUM_EN_COK);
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

  it('görülen liste kasadaki son kuru çalıştırmanın listesi değilse uygulanmaz', async () => {
    const r = await h.call<{ code: string }>('patron', 'POST', '/sync/menu-ikiz/uygula', { iz: 'abc123' });
    expect(r.status).toBe(409);
    expect(r.json.code).toBe('plan_changed');
    expect(urun(ids.yAmericano).hidden).toBe(false);
    expect(await yedekler('ikiz-oncesi')).toHaveLength(0);
  });

  it('gün kapalıyken yedekle uygular: yerel gizli, siteli görünür, Büyük boy kapalı; fiyatı farklı olana ve temizliğe dokunmaz', async () => {
    const iz = ikiz.ikizUzaktanOzeti()!.plan!.iz;
    const r = await h.ok<{ mesaj: string; uygulama: { urun: number; lKapali: number } }>('patron', 'POST', '/sync/menu-ikiz/uygula', { iz });
    expect(r.mesaj).toContain('Uygulandı: 2 satır');
    // Temizlik (Burger Yiyelim) toplu uygulanmaz: dışarıda kalır
    expect(r.mesaj).toContain('1 satır dışarıda kaldı');
    expect(await yedekler('ikiz-oncesi')).toHaveLength(1);
    expect(urun(ids.yAmericano).hidden).toBe(true);
    expect(urun(ids.sAmericano)).toMatchObject({ hidden: false, priceL: null });
    expect(urun(ids.ySan).hidden).toBe(true);
    expect(urun(ids.sSan).hidden).toBe(false);
    expect(urun(ids.yBurger).hidden).toBe(false);
    // Çay: kasada 50 / 75, sitede başka fiyat: dokunulmaz
    expect(urun(ids.yCay).hidden).toBe(false);
    expect(urun(ids.sCay).hidden).toBe(true);
    expect(urun(ids.yKaraoke).hidden).toBe(false);
    expect([...ikiz.boyKapali()]).toEqual([ids.sAmericano]);
    expect(r.uygulama).toMatchObject({ urun: 4, lKapali: 1 });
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
