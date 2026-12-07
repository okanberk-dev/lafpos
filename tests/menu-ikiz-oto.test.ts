import { createHmac } from 'node:crypto';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { disaridaDokumu, elleSecimi, IKIZ_ELLE_KASA_ESKI, IKIZ_ONAY_BEKLIYOR, ikizOnayNedeni, ikizOzetiTemiz, ikizPlani, type IkizPlani, type IkizUrunu, OTO_HARIC, otoSecimi } from '@shared/menu-ikiz';
import { imzaMetni, komutDogrula, type KomutKaydi, komutOzeti, type KomutSonucu, SONUC_MESAJ_EN_COK, sonucMetniniKisalt, uyeYapabilir } from '@shared/kontrol';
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
      // Dikkat notu: sipariş fişi başka yere düşer
      { ...u('y3', 'LATTE', null, 20000), istasyon: 'Bar' },
      { ...u('s3', 'Latte', 'laffogato', 20000, null, true), istasyon: 'Mutfak' },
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
    expect(neden('y5')).toContain('Temizlenecek ürün');
    expect(neden('y6')).toBe('Onayda hariç tutuldu');
    // Nedene göre döküm: sayıya giren her neden kendi adıyla (yalnız "dikkat notlu ya da elle eşlenen" değil)
    expect(disarida.map((d) => [d.satir.yerelId, d.grup]).sort()).toEqual([['y2', 'elle'], ['y3', 'notlu'], ['y5', 'temizlik'], ['y6', 'haric']]);
    expect(disaridaDokumu(disarida)).toBe('1 dikkat notlu, 1 elle eşlenen, 1 temizlenecek, 1 hariç tutulan');
    expect(disaridaDokumu([])).toBe('');
    // Sahibin 3 Aralık onayındaki adlar her zaman hariç (bugün zaten eşlenmezler)
    expect(OTO_HARIC).toEqual(['HİNDİ FÜME BAGEL', 'Limon Melisa']);
    const p2 = ikizPlani([u('y7', 'Limon Melisa', null, 100), u('s7', 'LİMON MELİSA', 'laffogato', 100, null, true)], 1).plan;
    expect(otoSecimi(p2.satirlar).secilen).toEqual([]);
    // Elle "Uygula" aynı kuralla seçer; sahibin onayda hariç tuttuğu ad yok (MOCHA girer), OTO_HARIC yine dışarıda
    const elle = elleSecimi(plan.satirlar);
    expect(elle.secilen.map((s) => s.yerelId)).toEqual(['y1', 'y6']);
    expect(elle.disarida.map((d) => d.satir.yerelId).sort()).toEqual(['y2', 'y3', 'y5']);
    expect(disaridaDokumu(elle.disarida)).toBe('1 dikkat notlu, 1 elle eşlenen, 1 temizlenecek');
    // Dışarıda kalanın yolu: elle eşlenen ad siteli kopyanınkiyle aynı yapılınca, notlu satır notun nedeni giderilince
    // toplu uygulanır (elle gizleyip açmak Büyük boyu kapalı tutmaz); kaldırma ve temizlik ürün ürün gizlenir
    expect(elle.disarida.find((d) => d.satir.yerelId === 'y2')?.neden).toContain('adı siteli kopyanınkiyle aynı yapılınca toplu uygulanır');
    expect(elle.disarida.find((d) => d.satir.yerelId === 'y3')?.neden).toContain('notun nedeni giderilince toplu uygulanır');
    expect(elle.disarida.find((d) => d.satir.yerelId === 'y5')?.neden).toContain('ürün ürün gizlenir');
    expect(elleSecimi(p2.satirlar).secilen).toEqual([]);
    // Kaldırma ayrı sayılır; Büyük boyu kapanacak elle eşlenen satır elle yolun eksiğini söyler
    const p3 = ikizPlani([u('k1', "L'AF CHOCOLATE", null, 100), u('k2', "L'Af Chocolate", 'laffogato', 100), u('y8', 'ICED WHITE CH MOCHA', null, 100), u('s8', 'Iced White Chocolate Mocha', 'laffogato', 100, 150, true)], 1).plan;
    const e3 = elleSecimi(p3.satirlar);
    expect(e3.secilen).toEqual([]);
    expect(disaridaDokumu(e3.disarida)).toBe('1 elle eşlenen, 2 sahibin kaldırdığı');
    expect(e3.disarida.find((d) => d.satir.yerelId === 'y8')?.neden).toContain('Büyük boyu kapalı tutmaz');
    expect(e3.disarida.find((d) => d.satir.yerelId === 'k1')?.neden).toContain('Sahibin kaldırdığı');
    // Seçim parmak izini değiştirmez: iz bütün "Uygulanır" satırlarındandır (verilmiş onay geçerli kalır)
    expect(ikizPlani(urunler, 99).plan.iz).toBe(plan.iz);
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
    // Elle "Uygula" yeteneği (0.33.1): yalnız `true` geçer; eski kasa göndermez (alan yok)
    expect(ikizOzetiTemiz({ aday: 0, elleNotsuz: true })?.elleNotsuz).toBe(true);
    for (const bozuk of ['evet', 1, false, null]) expect(ikizOzetiTemiz({ aday: 0, elleNotsuz: bozuk })).not.toHaveProperty('elleNotsuz');
    expect(ikizOzetiTemiz({ aday: 0 })).not.toHaveProperty('elleNotsuz');
  });
});

const BULUT_ANAHTARI = 'k'.repeat(40);

describe('AsilPOS Uzaktan: Yerel ikizler kartında elle "Uygula"', () => {
  it('onay beklerken kapalı (onayı geri çek düğmesi açık); notsuz kesin satır yoksa kapalı; 0.33.1\'den eski kasada kapalı', async () => {
    const { KOMUT_TURLERI, KONTROL_SURUM } = await import('@shared/kontrol');
    const { ikizNedeni } = await import('../src/pages/kontrol/yardimci');
    const simdi = 10_000_000;
    const notsuz = ikizPlani([u('y1', 'AMERICANO', null, 18500), u('s1', 'Americano', 'laffogato', 18500, null, true)], 1).plan;
    const notlu = ikizPlani([{ ...u('y1', 'LATTE', null, 100), istasyon: 'Bar' }, { ...u('s1', 'Latte', 'laffogato', 100, null, true), istasyon: 'Mutfak' }, u('y2', 'LOTUS MAGNOLYA', null, 100), u('s2', 'Lotus Magnolia', 'laffogato', 100, null, true)], 1).plan;
    const onay = { at: 1, kim: 'Uzaktan (sahip@ornek.example)', iz: notsuz.iz, satir: 1, haric: [] };
    const p = (ikiz: Record<string, unknown>, rol = 'sahip') =>
      ({ ben: { eposta: 's@ornek.test', rol }, demo: false, kasa: { sonGorulme: simdi - 1000 }, bekleyen: [], durum: { v: KONTROL_SURUM, at: 1, acik: true, turler: [...KOMUT_TURLERI], anahtar: 'x', personel: [], roller: [], servisModu: 'masa', gun: null, ikiz } }) as unknown as Parameters<typeof ikizNedeni>[0];
    const ikiz = (plan: IkizPlani, oto: unknown, elleNotsuz = true) => ({ aday: 1, plan, uygulama: null, geri: null, oto, ...(elleNotsuz ? { elleNotsuz } : {}) });
    expect(ikizNedeni(p(ikiz(notsuz, { onay: null, sonuc: null })), simdi)).toMatchObject({ uygula: null });
    for (const rol of ['sahip', 'yonetici']) {
      expect(ikizNedeni(p(ikiz(notsuz, { onay, sonuc: null }), rol), simdi)).toMatchObject({ uygula: IKIZ_ONAY_BEKLIYOR, otoIptal: null });
    }
    // Onayı geri çekmeyi önermez (o geceki kendiliğinden uygulamayı iptal ederdi; eski kasada düğmeyi de açmazdı)
    expect(IKIZ_ONAY_BEKLIYOR).toBe('Kendiliğinden uygulama onaylı: kasa gün kapalı olduğu ilk anda onaylı satırları kendisi uygular. O zamana dek elle “Uygula” kapalı');
    expect(ikizOnayNedeni(false)).toBe(IKIZ_ONAY_BEKLIYOR);
    for (const metin of [ikizOnayNedeni(false), ikizOnayNedeni(true)]) expect(metin).not.toMatch(/geri çek/i);
    const yok = ikizNedeni(p(ikiz(notlu, { onay: null, sonuc: null })), simdi)!.uygula;
    expect(yok).toMatch(/notsuz satır yok/);
    expect(yok).toContain('2 satır dışarıda (1 dikkat notlu, 1 elle eşlenen)');
    // Eski kasa (0.26.x–0.33.0; `elleNotsuz` yok) elle uygulamada bütün "Uygulanır" satırlarını yazar: düğme kapalı, nedeni
    // sade; kuru çalıştırma, geri alma ve kendiliğinden uygulama onayı aynen açık. Onay beklerken yine onay nedeni
    const eski = ikizNedeni(p(ikiz(notsuz, { onay: null, sonuc: null }, false)), simdi)!;
    expect(eski).toEqual({ dene: null, uygula: IKIZ_ELLE_KASA_ESKI, geri: 'Geri alınacak bir uygulama yok', oto: null, otoIptal: 'Bekleyen bir onay yok' });
    // Elle düzeltmeyi önermez: ürünü elle gizleyip açmak Büyük boyu kapalı tutmaz
    expect(IKIZ_ELLE_KASA_ESKI).toBe('Kasa eski sürümde: elle “Uygula” kasa güncellenince açılır. Kasa yeni sürümü gün kapalıyken kurar; ne zaman alacağı Merkez’deki güncelleme ayarına bağlıdır. O zamana dek ikiz ürünleri elle gizleyip açmayın: Büyük boy kapalı kalmaz');
    // Güncellemenin kendiliğinden geleceğini söylemez: "Ben gönderince" kipinde ya da sabitlenmiş sürümde gelmez
    expect(IKIZ_ELLE_KASA_ESKI).not.toMatch(/kendisi güncellenir|gün sonunda/);
    // Eski kasada onay beklerken: önce onay, sonra eski sürüm (onay düşünce düğme yine açılmaz)
    expect(ikizNedeni(p(ikiz(notsuz, { onay, sonuc: null }, false)), simdi)).toMatchObject({ uygula: `${IKIZ_ONAY_BEKLIYOR}. ${IKIZ_ELLE_KASA_ESKI}`, otoIptal: null });
    // `oto`yu da bilmeyen (0.26'dan eski) kasa: Uygula yine kapalı, kuru çalıştırma açık
    expect(ikizNedeni(p({ aday: 1, plan: notsuz, uygulama: null, geri: null }), simdi)).toMatchObject({ dene: null, uygula: IKIZ_ELLE_KASA_ESKI });
    // Uygulanacak satırların bir kısmı özete sığmadıysa kapalı: komut yalnız görülen satırlarla gider
    const kesik = { ...notsuz, sayilar: { ...notsuz.sayilar, uygulanir: notsuz.sayilar.uygulanir + 1 }, kesilen: 1 };
    expect(ikizNedeni(p(ikiz(kesik, { onay: null, sonuc: null })), simdi)!.uygula).toMatch(/^Listenin bir kısmı burada gösterilemedi/);
  });

  it('komut onay penceresinde sayılan notsuz kesin satırlarla gider; kasa doğrulaması aynı veriyi verir (imza tutar)', async () => {
    const { elleUygulamaVerisi } = await import('../src/pages/kontrol/yardimci');
    const plan = ikizPlani(
      [u('y1', 'AMERICANO', null, 100), u('s1', 'Americano', 'laffogato', 100, null, true), { ...u('y2', 'LATTE', null, 100), istasyon: 'Bar' }, { ...u('s2', 'Latte', 'laffogato', 100, null, true), istasyon: 'Mutfak' }],
      1,
    ).plan;
    const veri = elleUygulamaVerisi(plan);
    expect(veri).toEqual({ islem: 'uygula', iz: plan.iz, secilen: ['y1'] });
    const d = komutDogrula('menu.ikiz', veri);
    expect(d).toEqual({ ok: true, tur: 'menu.ikiz', veri });
    expect(d.ok && komutDogrula('menu.ikiz', d.veri)).toEqual(d);
    expect(komutOzeti('menu.ikiz', veri)).toBe('Yerel ikizler: uygula (1 satır; yerel kopya gizlenir, siteli görünür)');
    // Eski biçim (alan yok) aynen; bozuk liste reddedilir
    expect(komutDogrula('menu.ikiz', { islem: 'uygula', iz: plan.iz })).toEqual({ ok: true, tur: 'menu.ikiz', veri: { islem: 'uygula', iz: plan.iz } });
    expect(komutDogrula('menu.ikiz', { islem: 'uygula', iz: plan.iz, secilen: ['y1', 'y1'] })).toEqual({ ok: true, tur: 'menu.ikiz', veri: { islem: 'uygula', iz: plan.iz, secilen: ['y1'] } });
    for (const secilen of [[], ['a b'], 'y1', [1], Array.from({ length: 151 }, (_, i) => `y${i}`)]) {
      expect(komutDogrula('menu.ikiz', { islem: 'uygula', iz: plan.iz, secilen }).ok, JSON.stringify(secilen).slice(0, 30)).toBe(false);
    }
  });
});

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
    // hazırlık yerinde ve KDV'sinde (dikkat notu yok); LATTE başka kategoride ve başka hazırlık yerinde (dikkat notu: sipariş
    // fişi başka yere düşer; kategori yalnız bilgi), ÇAY başka fiyatta
    const istasyonlar = db.select().from(schema.stations).all();
    const yerel = async (name: string, ikizAdi: string, ayni: boolean, price?: number) => {
      const s = adla(ikizAdi);
      db.update(P).set({ hidden: true }).where(eq(P.id, s.id)).run();
      const kat = ayni ? s.categoryId : kategoriler.find((k) => k.id !== s.categoryId)!.id;
      const { id } = await h.ok<{ id: string }>('patron', 'POST', '/admin/products', { name, categoryId: kat, price: price ?? s.price, kdvRate: s.kdvRate });
      const siteninYeri = s.stationId ?? kategoriler.find((k) => k.id === s.categoryId)?.stationId ?? null;
      db.update(P).set({ stationId: ayni ? s.stationId : istasyonlar.find((st) => st.id !== siteninYeri)!.id }).where(eq(P.id, id)).run();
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

  it('onay varken elle uygulama reddedilir, onay ve ürünler aynen kalır; geri çekince yalnız notsuz kesin satırlar uygulanır', async () => {
    const { plan } = await dene();
    await h.ok('patron', 'POST', '/sync/menu-ikiz/oto', { iz: plan.iz, secilen: [ids.yAmericano] });
    const onay = ozet().oto!.onay!;
    const urunlerOnce = JSON.stringify(client.db.select().from(client.schema.products).all());
    const yedekOnce = (await yedekler('ikiz-oncesi')).length;
    for (const rol of ['patron', 'mudur'] as const) {
      const r = await h.call<{ code: string; error: string }>(rol, 'POST', '/sync/menu-ikiz/uygula', { iz: plan.iz });
      expect([r.status, r.json.code]).toEqual([409, 'oto_bekliyor']);
      expect(r.json.error).toContain(IKIZ_ONAY_BEKLIYOR);
    }
    // Onay silinmedi, parmak izi aynı; hiçbir ürün yazılmadı, yedek alınmadı
    expect(ozet().oto).toEqual({ onay, sonuc: null });
    expect(ozet().plan!.iz).toBe(plan.iz);
    expect(JSON.stringify(client.db.select().from(client.schema.products).all())).toBe(urunlerOnce);
    expect(await yedekler('ikiz-oncesi')).toHaveLength(yedekOnce);
    // Yedek sürerken verilen onay da korunur: işlem içinde yeniden bakılır
    await h.ok('patron', 'POST', '/sync/menu-ikiz/oto-iptal');
    const r = await ikiz
      .ikizUygula({
        kim: 'test',
        iz: plan.iz,
        backup: async () => {
          await h.ok('patron', 'POST', '/sync/menu-ikiz/oto', { iz: plan.iz, secilen: [ids.yAmericano] });
          return 'yedek.db';
        },
      })
      .catch((e: { code?: string }) => e.code);
    expect(r).toBe('oto_bekliyor');
    expect(ozet().oto!.onay).toMatchObject({ satir: 1, iz: plan.iz });
    expect(JSON.stringify(client.db.select().from(client.schema.products).all())).toBe(urunlerOnce);
    // Onay geri çekilince elle uygulama: yalnız notsuz kesin satırlar; dikkat notlu (LATTE) ve temizlik dışarıda
    await h.ok('patron', 'POST', '/sync/menu-ikiz/oto-iptal');
    const elle = elleSecimi(plan.satirlar);
    expect(elle.secilen.map((s) => s.yerelId)).toEqual(expect.arrayContaining([ids.yAmericano, ids.ySan]));
    expect(elle.disarida.map((d) => d.satir.yerelId).sort()).toEqual([ids.yLatte, ids.yBurger].sort());
    const u = await h.ok<{ mesaj: string }>('patron', 'POST', '/sync/menu-ikiz/uygula', { iz: plan.iz });
    expect(u.mesaj).toContain(`Uygulandı: ${elle.secilen.length} satır`);
    expect(u.mesaj).toContain('2 satır dışarıda kaldı (1 dikkat notlu, 1 temizlenecek)');
    // Kasa bu davranışı özetinde bildirir: Uzaktan elle uygulamayı yalnız ona gönderir
    expect(ozet().elleNotsuz).toBe(true);
    for (const s of elle.secilen) expect(urun(s.yerelId).hidden).toBe(true);
    expect(urun(ids.yAmericano).hidden).toBe(true);
    expect(urun(ids.sAmericano).hidden).toBe(false);
    expect(urun(ids.ySan).hidden).toBe(true);
    expect(urun(ids.sSan).hidden).toBe(false);
    expect(urun(ids.yLatte).hidden).toBe(false);
    expect(urun(ids.sLatte).hidden).toBe(true);
    expect(urun(ids.yBurger).hidden).toBe(false);
    // Onay geri çekilmişti: elle uygulama onun sonucunu değiştirmez
    expect(ozet().oto!.sonuc!.mesaj).toContain('geri çekildi');
    // Kalan satırlar notlu: yeniden "Uygula" hiçbir şey yazmaz
    const yeni = await dene();
    const bos = await h.call<{ code: string; error: string }>('patron', 'POST', '/sync/menu-ikiz/uygula', { iz: yeni.plan.iz });
    expect([bos.status, bos.json.code]).toEqual([409, 'nothing']);
    expect(bos.json.error).toContain('2 satır dışarıda (1 dikkat notlu, 1 temizlenecek');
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

  it('Uzaktan elle uygulama yalnız onay penceresindeki satırları yazar: seçilip arada değişen satır atlanır, sayılır; arada uygun olan seçilmemiş satır ayrı söylenir', async () => {
    const P = client.schema.products;
    const settings = await import('../server/lib/settings');
    const { identity } = await import('../server/sync/merkez');
    const { kontrolYaniti } = await import('../server/sync/kontrol');
    const { elleUygulamaVerisi } = await import('../src/pages/kontrol/yardimci');
    const { plan } = await dene();
    // Arayüzün onay penceresi: notsuz kesin satırlar (AMERICANO seçili; LATTE dikkat notlu, seçili değil)
    const veri = elleUygulamaVerisi(plan);
    expect(veri.secilen).toEqual(expect.arrayContaining([ids.yAmericano, ids.ySan]));
    expect(veri.secilen).not.toContain(ids.yLatte);
    // O arada: AMERICANO Tükendi olur (seçiliydi, artık dikkat notlu); LATTE siteli ikizinin kategorisine ve hazırlık
    // yerine geçer (seçili değildi, artık notsuz kesin). Değişiklikler ve parmak izi aynı
    const sLatte = urun(ids.sLatte);
    const latteOnce = urun(ids.yLatte);
    client.db.update(P).set({ active: false }).where(eq(P.id, ids.yAmericano)).run();
    client.db.update(P).set({ categoryId: sLatte.categoryId, stationId: sLatte.stationId }).where(eq(P.id, ids.yLatte)).run();
    try {
      // Seçilenlerin hiçbiri artık uygun değilse hiçbir şey yazılmaz
      const bos = await h.call<{ code: string; error: string }>('patron', 'POST', '/sync/menu-ikiz/uygula', { iz: plan.iz, secilen: [ids.yAmericano] });
      expect([bos.status, bos.json.code]).toEqual([409, 'nothing']);
      // İki durum ayrı sayılır: seçili AMERICANO atlandı (1); seçili olmayan LATTE artık uygun ama yazılmadı (1)
      expect(bos.json.error).toBe('Elle uygulanacak seçili satır yok: 1 seçili satır o an değiştiği için atlandı; 1 satır artık uygulanabilir ama seçili değildi, dokunulmadı. Yeniden kuru çalıştırıp listeye bakın; hiçbir şey değişmedi');
      expect(urun(ids.yAmericano).hidden).toBe(false);
      // İmzalı Uzaktan komutu (bulutun temizleyip imzaladığı veri)
      const d = komutDogrula('menu.ikiz', veri);
      if (!d.ok) throw new Error(d.hata);
      const base = { id: 'k_ikzelle0001abcdefghijklm', tur: d.tur, veri: d.veri, at: Date.now(), kim: 'sahip@ornek.test', kurulum: identity().id, rol: 'sahip' as const };
      const k: KomutKaydi = { ...base, ozet: 'Bulutun özeti', imza: createHmac('sha256', BULUT_ANAHTARI).update(imzaMetni(base)).digest('base64url') };
      await kontrolYaniti({ durumIste: false, komutlar: [k] });
      const sonuc = (settings.getSyncState<KomutSonucu[]>('kontrol.sonuclar') ?? []).find((x) => x.id === k.id)!;
      const yazilan = veri.secilen!.length - 1;
      expect(sonuc).toMatchObject({ durum: 'uygulandi' });
      // Önemli kısım başta: yazılan, seçilip atlanan (yalnız AMERICANO), geri alma
      expect(sonuc.mesaj.startsWith(`Uygulandı: ${yazilan} satır; 1 seçili satır o an değiştiği için atlandı. Geri almak için “Geri al”`)).toBe(true);
      expect(sonuc.mesaj.length).toBeLessThanOrEqual(SONUC_MESAJ_EN_COK);
      // Seçili ama artık Tükendi: yazılmadı. Seçili değildi ama artık notsuz: yazılmadı. Kalan seçililer yazıldı
      expect(urun(ids.yAmericano).hidden).toBe(false);
      expect(urun(ids.sAmericano).hidden).toBe(true);
      expect(urun(ids.yLatte).hidden).toBe(false);
      expect(urun(ids.sLatte).hidden).toBe(true);
      expect(urun(ids.ySan).hidden).toBe(true);
      expect(urun(ids.sSan).hidden).toBe(false);
      expect(ozet().uygulama).toMatchObject({ urun: yazilan * 2 });
      const kayit = client.db.select().from(client.schema.auditLog).all().filter((a) => a.action === 'menu.ikiz' && a.message.includes('o an değiştiği için atlandı'));
      expect(kayit).toHaveLength(1);
      // Seçilmeyip artık uygun olan LATTE atlanan sayısına girmez, ayrı cümleyle söylenir
      expect(kayit[0]!.message).toContain('; 1 satır artık uygulanabilir ama seçili değildi, dokunulmadı (listeye yeniden bakın)');
      expect(kayit[0]!.message).not.toContain('2 seçili satır');
      // Denetim kaydının verisi iki sayıyı da taşır
      expect(kayit[0]!.data).toMatchObject({ islem: 'uygula', atlanan: 1, artikUygun: 1 });
    } finally {
      client.db.update(P).set({ active: true }).where(eq(P.id, ids.yAmericano)).run();
      client.db.update(P).set({ categoryId: latteOnce.categoryId, stationId: latteOnce.stationId }).where(eq(P.id, ids.yLatte)).run();
    }
    await h.ok('patron', 'POST', '/sync/menu-ikiz/geri');
    expect(urun(ids.ySan).hidden).toBe(false);
  });

  it('elle uygulamanın sonuç iletisi Uzaktan sınırına sığar; kesilse de yazılan, atlanan ve geri alma başta kalır', () => {
    const uzun = ikiz.elleUygulamaMesaji({
      satir: 150,
      atlanan: 149,
      artikUygun: 150,
      secilmeyen: 150,
      gosterilen: 150,
      gizlenen: 150,
      lYeni: 150,
      disarida: 150,
      dokum: '30 dikkat notlu, 30 elle eşlenen, 30 sahibin kaldırdığı, 30 temizlenecek, 30 hariç tutulan',
      fiyatFarki: 150,
      yedek: 'asilpos-2026-12-04T23-59-59-ikiz-oncesi.db',
    });
    expect(uzun.length).toBeGreaterThan(SONUC_MESAJ_EN_COK);
    const kisa = sonucMetniniKisalt(uzun);
    expect(kisa.length).toBeLessThanOrEqual(SONUC_MESAJ_EN_COK);
    expect(kisa.startsWith('Uygulandı: 150 satır; 149 seçili satır o an değiştiği için atlandı. Geri almak için “Geri al”. ')).toBe(true);
    expect(kisa.endsWith('…')).toBe(true);
    // İki durum ayrı: seçilip atlanan başta sayılır, seçilmeyip artık uygun olan ayrıntıda ayrı cümleyle (atlandı denmez)
    const temel = { satir: 3, secilmeyen: 0, gosterilen: 3, gizlenen: 3, lYeni: 0, disarida: 0, dokum: '', fiyatFarki: 0, yedek: null };
    const yalnizAtlanan = ikiz.elleUygulamaMesaji({ ...temel, atlanan: 1, artikUygun: 0 });
    expect(yalnizAtlanan.startsWith('Uygulandı: 3 satır; 1 seçili satır o an değiştiği için atlandı. Geri almak için “Geri al”')).toBe(true);
    expect(yalnizAtlanan).not.toContain('artık uygulanabilir');
    const yalnizArtik = ikiz.elleUygulamaMesaji({ ...temel, atlanan: 0, artikUygun: 2 });
    expect(yalnizArtik.startsWith('Uygulandı: 3 satır. Geri almak için “Geri al”')).toBe(true);
    expect(yalnizArtik).toContain('; 2 satır artık uygulanabilir ama seçili değildi, dokunulmadı (listeye yeniden bakın)');
    expect(yalnizArtik).not.toContain('atlandı');
    // Kısa ileti aynen; sınırda kesim sözcük ortasına düşmez
    expect(sonucMetniniKisalt('  Uygulandı: 1 satır  ')).toBe('Uygulandı: 1 satır');
    expect(sonucMetniniKisalt(`${'ab '.repeat(150)}`, 50)).toMatch(/^(ab )*ab…$/);
  });

  it('olay tipi: gün kapanışı dinleyicisi panel menü işinden sonra çalışır (hata atmaz)', async () => {
    const { onJobEvent } = await import('../server/jobs');
    expect(() => onJobEvent({ topic: 'cash', kind: 'day.closed' } as LiveEvent)).not.toThrow();
  });
});
