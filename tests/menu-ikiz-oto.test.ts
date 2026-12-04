import { createHmac } from 'node:crypto';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ikizOzetiTemiz, ikizPlani, type IkizPlani, type IkizUrunu, OTO_HARIC, otoSecimi } from '@shared/menu-ikiz';
import { imzaMetni, komutDogrula, type KomutKaydi, komutOzeti, type KomutSonucu, uyeYapabilir } from '@shared/kontrol';
import type { LiveEvent } from '@shared/events';
import { type Harness, startApp } from './harness';

/**
 * Yerel ikizlerin gün kapalıyken kendiliğinden uygulanması (İKİZ-OTO; shared/menu-ikiz.ts `otoSecimi`,
 * server/sync/menu-ikiz.ts `ikizOtoTiki`). Kabul: sahibin onayı görülen listeyle ve uygun satırlarla kaydedilir; gün
 * açıkken hiçbir şey olmaz; gün sonundan hemen sonra yalnız onaydaki kesin satırlar yedekle tek işlemde uygulanır ve onay
 * düşer; liste değişmişse, süresi dolmuşsa ya da geri çekilmişse uygulanmaz; "Geri al" aynen çalışır; eski kasa alanı bilmez.
 */
const u = (id: string, name: string, extSource: string | null, price: number, priceL: number | null = null, hidden = false): IkizUrunu => ({ id, name, extSource, extRemovedAt: null, hidden, price, priceL });

describe('seçim kuralları (saf)', () => {
  it('yalnız kesin, dikkat notsuz ve hariç tutulmamış "Uygulanır" satırları', () => {
    const urunler = [
      { ...u('y1', 'AMERICANO', null, 18500), kategori: 'Kahve', istasyon: 'Bar' },
      { ...u('s1', 'Americano', 'laffogato', 18500, 20500, true), kategori: 'Kahve', istasyon: 'Bar' },
      // Elle eşlenen ad
      u('y2', 'LOTUS MAGNOLYA', null, 29000),
      u('s2', 'Lotus Magnolia', 'laffogato', 29000, null, true),
      // Dikkat notu: kategori değişir
      { ...u('y3', 'LATTE', null, 20000), kategori: 'Kahve' },
      { ...u('s3', 'Latte', 'laffogato', 20000, null, true), kategori: 'Sıcaklar' },
      // Fiyat farkı: zaten uygulanmaz, listede yok
      u('y4', 'TEA', null, 5000),
      u('s4', 'Tea', 'laffogato', 7500, null, true),
      // Temizlik
      u('y5', 'deneme 2', null, 100),
      // Sahibin hariç tuttuğu
      u('y6', 'MOCHA', null, 21000),
      u('s6', 'Mocha', 'laffogato', 21000, null, true),
    ];
    const { plan, gruplar, degisiklikler } = ikizPlani(urunler, 1);
    // Gruplar listeyi kesmez ve değişiklikleri satır satır taşır
    expect(gruplar.flatMap((g) => g.degisiklikler).sort((a, b) => (a.urunId < b.urunId ? -1 : 1))).toEqual(degisiklikler);
    const { secilen, disarida } = otoSecimi(plan.satirlar, ['Mocha']);
    expect(secilen.map((s) => s.yerelId)).toEqual(['y1']);
    const neden = (id: string) => disarida.find((d) => d.satir.yerelId === id)?.neden;
    expect(neden('y2')).toContain('elle eşlendi');
    expect(neden('y3')).toContain('Dikkat notu');
    expect(neden('y4')).toBeUndefined();
    expect(neden('y5')).toContain('temizlik');
    expect(neden('y6')).toBe('Onayda hariç tutuldu');
    // Sahibin 3 Aralık onayındaki adlar her zaman hariç (bugün zaten eşlenmezler)
    expect(OTO_HARIC).toEqual(['HİNDİ FÜME BAGEL', 'Limon Melisa']);
    const p2 = ikizPlani([u('y7', 'Limon Melisa', null, 100), u('s7', 'LİMON MELİSA', 'laffogato', 100, null, true)], 1).plan;
    expect(otoSecimi(p2.satirlar).secilen).toEqual([]);
  });

  it('yerel kopya Tükendi, porsiyonlu ya da seçenekleri farklıysa dikkat notu: kendiliğinden uygulanmaz', () => {
    const cift = (n: string, y: Partial<IkizUrunu>, d: Partial<IkizUrunu> = {}) => [
      { ...u(`y${n}`, `URUN ${n}`, null, 1000), secenekler: '', ...y },
      { ...u(`s${n}`, `Urun ${n}`, 'laffogato', 1000, null, true), secenekler: '', ...d },
    ];
    const { plan } = ikizPlani([...cift('1', { satista: false }), ...cift('2', { porsiyon: true }), ...cift('3', { secenekler: 'g1' }, { secenekler: 'g1,g2' }), ...cift('4', {})], 1);
    const satir = (id: string) => plan.satirlar.find((s) => s.yerelId === id)!;
    expect(satir('y1')).toMatchObject({ durum: 'uygulanir', uyari: expect.stringContaining('Tükendi') });
    expect(satir('y2').uyari).toContain('porsiyon sayacı');
    expect(satir('y3').uyari).toContain('Seçenekler farklı');
    expect(satir('y4').uyari).toBeUndefined();
    expect(otoSecimi(plan.satirlar).secilen.map((s) => s.yerelId)).toEqual(['y4']);
  });

  it('komut: onay iz ve satırlarla, yalnız sahip; geri çekme yöneticiye de açık; özet ve eski biçim', () => {
    expect(komutDogrula('menu.ikiz', { islem: 'oto', iz: 'ab12', secilen: ['y1', 'y1', 'y2'], haric: ['  Mocha\n', ''] })).toEqual({
      ok: true,
      tur: 'menu.ikiz',
      veri: { islem: 'oto', iz: 'ab12', secilen: ['y1', 'y2'], haric: ['Mocha'] },
    });
    expect(komutDogrula('menu.ikiz', { islem: 'oto', secilen: ['y1'] }).ok).toBe(false);
    expect(komutDogrula('menu.ikiz', { islem: 'oto', iz: 'ab12', secilen: [] }).ok).toBe(false);
    expect(komutDogrula('menu.ikiz', { islem: 'oto', iz: 'ab12', secilen: ['a b'] }).ok).toBe(false);
    expect(komutDogrula('menu.ikiz', { islem: 'oto', iz: 'ab12', secilen: Array.from({ length: 151 }, (_, i) => `y${i}`) }).ok).toBe(false);
    expect(komutDogrula('menu.ikiz', { islem: 'oto-iptal', iz: 'ab12' })).toEqual({ ok: true, tur: 'menu.ikiz', veri: { islem: 'oto-iptal' } });
    // Bulut temizlenmiş veriyi imzalar, kasa yeniden doğrular: iki kez doğrulama aynı veriyi verir (imza tutar)
    const once = komutDogrula('menu.ikiz', { islem: 'oto', iz: 'ab12', secilen: ['y2', 'y1', 'y2'], haric: [' A '.repeat(60)] });
    expect(once.ok && komutDogrula('menu.ikiz', once.veri)).toEqual(once);
    expect(uyeYapabilir('yonetici', 'menu.ikiz', [], { islem: 'oto' })).toBe(false);
    expect(uyeYapabilir('yonetici', 'menu.ikiz', [], { islem: 'oto-iptal' })).toBe(true);
    expect(uyeYapabilir('sahip', 'menu.ikiz', [], { islem: 'oto' })).toBe(true);
    expect(komutOzeti('menu.ikiz', { islem: 'oto', iz: 'ab12', secilen: ['y1', 'y2'], haric: ['Mocha'] })).toBe('Yerel ikizler: gün kapalıyken kendiliğinden uygula (2 satır; hariç: Mocha)');
    // Özet: yeni alan korunur, bozuğu boş döner; alanı olmayan (eski kasa) özette yok
    const oto = { onay: { at: 1, kim: 'Uzaktan (s@x)', iz: 'ab12', satir: 2, haric: ['Mocha'] }, sonuc: { at: 2, durum: 'uygulandi', mesaj: 'tamam', adlar: ['A → B'], kim: 'Uzaktan (s@x)' } };
    expect(ikizOzetiTemiz({ aday: 0, plan: null, uygulama: null, geri: null, oto })?.oto).toEqual(oto);
    expect(ikizOzetiTemiz({ aday: 0, oto: { onay: { at: 'x' }, sonuc: 5 } })?.oto).toEqual({ onay: null, sonuc: null });
    expect(ikizOzetiTemiz({ aday: 0 })).not.toHaveProperty('oto');
  });
});

const BULUT_ANAHTARI = 'k'.repeat(40);

describe('kasada kendiliğinden uygulama', () => {
  let h: Harness;
  let client: typeof import('../server/db/client');
  let ikiz: typeof import('../server/sync/menu-ikiz');
  const urun = (id: string) => client.db.select().from(client.schema.products).where(eq(client.schema.products.id, id)).get()!;
  const adla = (name: string) => client.db.select().from(client.schema.products).where(eq(client.schema.products.name, name)).get()!;
  const ids: Record<string, string> = {};
  const ozet = () => ikiz.ikizUzaktanOzeti()!;
  const dene = () => h.ok<{ plan: IkizPlani }>('patron', 'POST', '/sync/menu-ikiz/dene');
  const yedekler = async (ad: string) => {
    const { env } = await import('../server/env');
    const dir = join(env.dataDir, 'backups');
    return existsSync(dir) ? readdirSync(dir).filter((f) => f.includes(ad)) : [];
  };

  beforeAll(async () => {
    h = await startApp();
    client = await import('../server/db/client');
    ikiz = await import('../server/sync/menu-ikiz');
    const { env } = await import('../server/env');
    Object.assign(env, { merkezUrl: 'https://bulut.ornek.test', cloudSecret: BULUT_ANAHTARI });
    const { db, schema } = client;
    const P = schema.products;
    const kategoriler = db.select().from(schema.categories).all();
    // Marina gibi: siteli kopyalar gizli, aynı adlı yerel kopyalar satılıyor. Yerel kopya siteli ikizin kategorisinde,
    // hazırlık yerinde ve KDV'sinde (dikkat notu yok); LATTE başka kategoride (dikkat notu), ÇAY başka fiyatta
    const yerel = async (name: string, ikizAdi: string, ayni: boolean, price?: number) => {
      const s = adla(ikizAdi);
      db.update(P).set({ hidden: true }).where(eq(P.id, s.id)).run();
      const kat = ayni ? s.categoryId : kategoriler.find((k) => k.id !== s.categoryId)!.id;
      const { id } = await h.ok<{ id: string }>('patron', 'POST', '/admin/products', { name, categoryId: kat, price: price ?? s.price, kdvRate: s.kdvRate });
      db.update(P).set({ stationId: s.stationId, ...(ayni ? {} : { stationId: null }) }).where(eq(P.id, id)).run();
      // Seçenek grupları da aynı (farklıysa satır dikkat notu taşır)
      const POG = schema.productOptionGroups;
      for (const g of db.select().from(POG).where(eq(POG.productId, s.id)).all()) db.insert(POG).values({ ...g, productId: id }).run();
      return id;
    };
    ids.yAmericano = await yerel('AMERICANO', 'Americano', true);
    ids.ySan = await yerel('SAN SEBASTIAN', 'San Sebastian', true);
    ids.yLatte = await yerel('LATTE', 'Latte', false);
    ids.yCay = await yerel('ÇAY', 'Çay', true, 5000);
    ids.yBurger = (await h.ok<{ id: string }>('patron', 'POST', '/admin/products', { name: 'Burger Yiyelim MEDIUM TEA', categoryId: kategoriler[0]!.id, price: 3000, kdvRate: 10 })).id;
    for (const [k, n] of [['sAmericano', 'Americano'], ['sSan', 'San Sebastian'], ['sLatte', 'Latte'], ['sCay', 'Çay']] as const) ids[k] = adla(n).id;
  }, 60_000);
  afterAll(() => h?.cleanup());

  it('onay görülen listeyle ve uygun satırlarla kaydedilir; gün açıkken uygulanmaz', async () => {
    const { plan } = await dene();
    const secim = otoSecimi(plan.satirlar);
    expect(secim.secilen.map((s) => s.yerelId).sort()).toEqual([ids.yAmericano, ids.ySan].sort());
    expect(secim.disarida.map((d) => d.satir.yerelId)).toEqual(expect.arrayContaining([ids.yLatte, ids.yBurger]));
    expect(plan.satirlar.find((s) => s.yerelId === ids.yCay)?.durum).toBe('fiyat-farki');
    // Eski liste ya da kendiliğinden uygulanamayan satır: kaydedilmez
    expect((await h.call<{ code: string }>('patron', 'POST', '/sync/menu-ikiz/oto', { iz: 'abc123', secilen: [ids.yAmericano] })).json.code).toBe('plan_changed');
    expect((await h.call<{ code: string }>('patron', 'POST', '/sync/menu-ikiz/oto', { iz: plan.iz, secilen: [ids.yAmericano, ids.yLatte] })).json.code).toBe('plan_changed');
    expect(ozet().oto).toEqual({ onay: null, sonuc: null });

    await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
    const r = await h.ok<{ mesaj: string }>('patron', 'POST', '/sync/menu-ikiz/oto', { iz: plan.iz, secilen: [ids.yAmericano, ids.ySan], haric: ['LATTE'] });
    expect(r.mesaj).toContain('gün kapandıktan hemen sonra');
    expect(ozet().oto!.onay).toMatchObject({ satir: 2, iz: plan.iz, haric: expect.arrayContaining(['LATTE', 'Limon Melisa', 'HİNDİ FÜME BAGEL']) });
    expect(await ikiz.ikizOtoTiki()).toBeNull();
    expect(urun(ids.yAmericano).hidden).toBe(false);
    expect(ozet().oto!.onay).not.toBeNull();
  });

  it('gün sonundan hemen sonra yalnız onaydaki kesin satırlar yedekle uygulanır; onay düşer', async () => {
    const { bus } = await import('../server/lib/events');
    const { onJobEvent } = await import('../server/jobs');
    bus.on('event', onJobEvent);
    try {
      await h.ok('mudur', 'POST', '/cash/day/close', { countedCash: null });
      for (let i = 0; i < 400 && !ozet().oto?.sonuc; i++) await new Promise((res) => setTimeout(res, 10));
    } finally {
      bus.off('event', onJobEvent);
    }
    const sonuc = ozet().oto!.sonuc!;
    expect(sonuc).toMatchObject({ durum: 'uygulandi', adlar: expect.arrayContaining(['AMERICANO → Americano', 'SAN SEBASTIAN → San Sebastian']) });
    expect(sonuc.adlar).toHaveLength(2);
    expect(sonuc.mesaj).toContain('Kendiliğinden uygulandı');
    expect(ozet().oto!.onay).toBeNull();
    expect(await yedekler('ikiz-oto-oncesi')).toHaveLength(1);
    expect(urun(ids.yAmericano).hidden).toBe(true);
    expect(urun(ids.sAmericano)).toMatchObject({ hidden: false, priceL: null });
    expect(urun(ids.ySan).hidden).toBe(true);
    expect(urun(ids.sSan).hidden).toBe(false);
    // Dikkat notlu, fiyatı farklı ve temizlik satırına dokunulmaz
    expect(urun(ids.yLatte).hidden).toBe(false);
    expect(urun(ids.sLatte).hidden).toBe(true);
    expect(urun(ids.yCay).hidden).toBe(false);
    expect(urun(ids.yBurger).hidden).toBe(false);
    expect([...ikiz.boyKapali()]).toEqual([ids.sAmericano]);
    expect(ozet().uygulama).toMatchObject({ urun: 4, lKapali: 1 });
    expect(client.db.select().from(client.schema.auditLog).all().some((a) => a.action === 'menu.ikiz' && a.message.includes('Kendiliğinden uygulandı'))).toBe(true);
    // Tek seferlik: yeniden çalışınca hiçbir şey olmaz
    expect(await ikiz.ikizOtoTiki()).toBeNull();
  });

  it('"Geri al" kendiliğinden uygulamayı da döndürür', async () => {
    expect((await h.ok<{ mesaj: string }>('patron', 'POST', '/sync/menu-ikiz/geri')).mesaj).toContain('Geri alındı');
    expect(urun(ids.yAmericano).hidden).toBe(false);
    expect(urun(ids.sAmericano).hidden).toBe(true);
    expect(urun(ids.sAmericano).priceL).not.toBeNull();
    expect(urun(ids.ySan).hidden).toBe(false);
    expect([...ikiz.boyKapali()]).toEqual([]);
  });

  it('liste onaydan sonra değişirse uygulanmaz ve bildirir', async () => {
    const { plan } = await dene();
    const r = await h.ok<{ mesaj: string }>('patron', 'POST', '/sync/menu-ikiz/oto', { iz: plan.iz, secilen: [ids.yAmericano] });
    expect(r.mesaj).toContain('gün şu an kapalı');
    // Çay'ın fiyatı siteliyle eşitlenir: uygulanacaklar değişir, listenin parmak izi değişir
    const s = urun(ids.sCay);
    client.db.update(client.schema.products).set({ price: s.price, priceL: s.priceL }).where(eq(client.schema.products.id, ids.yCay)).run();
    const sonuc = await ikiz.ikizOtoTiki();
    expect(sonuc).toMatchObject({ durum: 'uygulanmadi' });
    expect(sonuc!.mesaj).toContain('Liste onaydan sonra değişti');
    expect(urun(ids.yAmericano).hidden).toBe(false);
    expect(ozet().oto).toMatchObject({ onay: null, sonuc: { durum: 'uygulanmadi' } });
    // Yeni liste Uzaktan'da: sahip yeniden onay verebilir
    expect(ozet().plan?.iz).not.toBe(plan.iz);
  });

  it('onay geri çekilir; süresi dolan onay uygulanmaz', async () => {
    let { plan } = await dene();
    await h.ok('patron', 'POST', '/sync/menu-ikiz/oto', { iz: plan.iz, secilen: [ids.yAmericano] });
    expect((await h.ok<{ mesaj: string }>('mudur', 'POST', '/sync/menu-ikiz/oto-iptal')).mesaj).toContain('geri çekildi');
    expect(ozet().oto).toMatchObject({ onay: null, sonuc: { durum: 'uygulanmadi', mesaj: expect.stringContaining('geri çekildi') } });
    expect(await ikiz.ikizOtoTiki()).toBeNull();
    expect((await h.call('patron', 'POST', '/sync/menu-ikiz/oto-iptal')).status).toBe(409);
    expect(urun(ids.yAmericano).hidden).toBe(false);

    ({ plan } = await dene());
    ikiz.ikizOtoOnayla({ kim: 'Uzaktan (sahip@ornek.example)', iz: plan.iz, secilen: [ids.yAmericano], now: Date.now() - 8 * 86_400_000 });
    const sonuc = await ikiz.ikizOtoTiki();
    expect(sonuc).toMatchObject({ durum: 'uygulanmadi', kim: 'Uzaktan (sahip@ornek.example)' });
    expect(sonuc!.mesaj).toContain('süresi doldu');
    expect(urun(ids.yAmericano).hidden).toBe(false);
  });

  it('elle uygulama bekleyen onayı düşürür', async () => {
    const { plan } = await dene();
    await h.ok('patron', 'POST', '/sync/menu-ikiz/oto', { iz: plan.iz, secilen: [ids.yAmericano] });
    await h.ok('patron', 'POST', '/sync/menu-ikiz/uygula', { iz: plan.iz });
    expect(ozet().oto).toMatchObject({ onay: null, sonuc: { durum: 'uygulanmadi', mesaj: expect.stringContaining('elle uygulandı') } });
    expect(await ikiz.ikizOtoTiki()).toBeNull();
    await h.ok('patron', 'POST', '/sync/menu-ikiz/geri');
  });

  it('yedek alınırken gün açılırsa onay bir sonraki gün kapalı ana kalır', async () => {
    const { plan } = await dene();
    await h.ok('patron', 'POST', '/sync/menu-ikiz/oto', { iz: plan.iz, secilen: [ids.yAmericano] });
    const r = await ikiz.ikizOtoTiki({
      backup: async () => {
        // Kasiyer o arada günü açar
        client.db.insert(client.schema.businessDays).values({ id: 'gun-yedek-sirasinda', date: '2099-01-01', zNo: 999, openedAt: Date.now() }).run();
        return 'yedek.db';
      },
    });
    expect(r).toBeNull();
    expect(urun(ids.yAmericano).hidden).toBe(false);
    expect(ozet().oto!.onay).not.toBeNull();
    client.db.update(client.schema.businessDays).set({ closedAt: Date.now() }).where(eq(client.schema.businessDays.id, 'gun-yedek-sirasinda')).run();
    expect(await ikiz.ikizOtoTiki({ backup: async () => 'yedek.db' })).toMatchObject({ durum: 'uygulandi', adlar: ['AMERICANO → Americano'] });
    expect(urun(ids.yAmericano).hidden).toBe(true);
    await h.ok('patron', 'POST', '/sync/menu-ikiz/geri');
  });

  it('yedek alınırken liste değişirse uygulanmaz; onaylı satır dikkat notu kazanırsa atlanır, kalanı uygulanır', async () => {
    const P = client.schema.products;
    let { plan } = await dene();
    await h.ok('patron', 'POST', '/sync/menu-ikiz/oto', { iz: plan.iz, secilen: [ids.yAmericano] });
    let r = await ikiz.ikizOtoTiki({
      backup: async () => {
        client.db.update(P).set({ hidden: true }).where(eq(P.id, ids.yAmericano)).run();
        return 'yedek.db';
      },
    });
    expect(r).toMatchObject({ durum: 'uygulanmadi', mesaj: expect.stringContaining('Yedek alınırken ürünler değişti') });
    expect(urun(ids.sAmericano).hidden).toBe(true);
    expect(ozet().oto!.onay).toBeNull();
    client.db.update(P).set({ hidden: false }).where(eq(P.id, ids.yAmericano)).run();

    ({ plan } = await dene());
    await h.ok('patron', 'POST', '/sync/menu-ikiz/oto', { iz: plan.iz, secilen: [ids.yAmericano, ids.ySan] });
    // San Sebastian Tükendi olur: değişiklikler (ve parmak izi) aynı, ama satır artık dikkat istiyor
    client.db.update(P).set({ active: false }).where(eq(P.id, ids.ySan)).run();
    r = await ikiz.ikizOtoTiki({ backup: async () => 'yedek.db' });
    expect(r).toMatchObject({ durum: 'uygulandi', adlar: ['AMERICANO → Americano'] });
    expect(r!.mesaj).toContain('1 satır artık dikkat istediği için atlandı');
    expect(urun(ids.ySan).hidden).toBe(false);
    client.db.update(P).set({ active: true }).where(eq(P.id, ids.ySan)).run();
    await h.ok('patron', 'POST', '/sync/menu-ikiz/geri');
  });

  it('kasada müdür onay bırakamaz; Uzaktan komutu imzalı olarak uca ulaşır (sahip), yöneticininki reddedilir', async () => {
    const { plan } = await dene();
    expect((await h.call<{ code: string }>('mudur', 'POST', '/sync/menu-ikiz/oto', { iz: plan.iz, secilen: [ids.yAmericano] })).status).toBe(403);
    const settings = await import('../server/lib/settings');
    const { identity } = await import('../server/sync/merkez');
    const { kontrolYaniti } = await import('../server/sync/kontrol');
    let seq = 0;
    const komut = async (veri: unknown, rol: 'sahip' | 'yonetici') => {
      const d = komutDogrula('menu.ikiz', veri);
      if (!d.ok) throw new Error(d.hata);
      const base = { id: `k_ikz${String(++seq).padStart(4, '0')}abcdefghijklm`, tur: d.tur, veri: d.veri, at: Date.now(), kim: 'sahip@ornek.test', kurulum: identity().id, rol };
      const k: KomutKaydi = { ...base, ozet: 'Bulutun özeti', imza: createHmac('sha256', BULUT_ANAHTARI).update(imzaMetni(base)).digest('base64url') };
      await kontrolYaniti({ durumIste: false, komutlar: [k] });
      return (settings.getSyncState<KomutSonucu[]>('kontrol.sonuclar') ?? []).find((s) => s.id === k.id)!;
    };
    const veri = { islem: 'oto', iz: plan.iz, secilen: [ids.yAmericano], haric: ['SAN SEBASTIAN'] };
    expect(await komut(veri, 'yonetici')).toMatchObject({ durum: 'reddedildi' });
    expect(ozet().oto!.onay).toBeNull();
    const ok = await komut(veri, 'sahip');
    expect(ok).toMatchObject({ durum: 'uygulandi', mesaj: expect.stringContaining('Onay kasaya kaydedildi') });
    expect(ozet().oto!.onay).toMatchObject({ kim: 'Uzaktan (sahip@ornek.test)', satir: 1, haric: expect.arrayContaining(['SAN SEBASTIAN']) });
    expect(await komut({ islem: 'oto-iptal' }, 'yonetici')).toMatchObject({ durum: 'uygulandi' });
    expect(ozet().oto!.onay).toBeNull();
  });

  it('olay tipi: gün kapanışı dinleyicisi panel menü işinden sonra çalışır (hata atmaz)', async () => {
    const { onJobEvent } = await import('../server/jobs');
    expect(() => onJobEvent({ topic: 'cash', kind: 'day.closed' } as LiveEvent)).not.toThrow();
  });
});
