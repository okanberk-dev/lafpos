import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { elleSecimi, ikizOzetiTemiz, ikizPlani, type IkizSecenekGrubu, type IkizUrunu, otoSecimi, secenekFarki, yalnizFazlaSecenek } from '@shared/menu-ikiz';
import { type Harness, startApp } from './harness';

/**
 * Yerel ikizlerde seçeneklerin içerikle karşılaştırılması (İKİZ-SEÇENEK; shared/menu-ikiz.ts `secenekFarki`,
 * `yalnizFazlaSecenek`). Kabul: yalnız kimliği farklı, içeriği aynı gruplar not vermez (A); yalnız siteli kopyada fazladan
 * seçenek (yerel kopyanın her seçeneği aynı ek fiyatla siteli kopyada, fazladan grup isteğe bağlı ya da zorunlu ve
 * varsayılanı ücretsiz) engellemeyen bilgi notu verir (B, sahibin kararı 8 Aralık 2026); yerelde olup siteli kopyada
 * olmayan, ek fiyatı farklı ya da siteli kopyada zorunlu grubu eksik olan fark dikkat notudur (C). A, B ve yalnız
 * kategorisi değişen satır elle ve kendiliğinden uygulamaya girer, C girmez; planın parmak izi (verilmiş onay) bu
 * karşılaştırmayla değişmez; içerik yoksa (eski çağıran) kimlik karşılaştırması aynen. Değerler uydurmadır.
 */
const og = (ad: string, fiyat = 0, varsayilan = false, enCok = 1) => ({ ad, fiyat, varsayilan, enCok });
const grup = (ad: string, ogeler: IkizSecenekGrubu['ogeler'], tur = 'single', zorunlu = false): IkizSecenekGrubu => ({ ad, tur, zorunlu, enCok: 1, ogeler });
const SUT = grup('Süt', [og('Normal', 0, true), og('Yulaf', 2500)]);
const SURUP = grup('Şurup', [og('Şurup yok', 0, true), og('Vanilya', 5000)]);
const SHOT = grup('Ekstra shot', [og('Ekstra shot', 5000, false, 1)], 'counter');

describe('secenekFarki (saf)', () => {
  it('aynı içerik (ad, büyük/küçük ve Türkçe harf yok sayılır): fark yok', () => {
    expect(secenekFarki([SUT, SURUP], [grup('SÜT', [og('normal', 0, true), og('YULAF', 2500)]), SURUP])).toEqual({ tur: 'ayni', detay: [] });
    expect(secenekFarki([], [])).toEqual({ tur: 'ayni', detay: [] });
  });

  it('siteli kopyada fazladan grup ya da seçenek, siteli kopyada olmayan ücretsiz seçenek: ücret aynı', () => {
    expect(secenekFarki([], [SUT, SURUP])).toMatchObject({ tur: 'gorunum', detay: [expect.stringContaining('fazladan Süt, Şurup')] });
    expect(secenekFarki([SUT], [grup('Süt', [...SUT.ogeler, og('Badem', 2500)])])).toMatchObject({ tur: 'gorunum', detay: [expect.stringContaining('Badem')] });
    expect(secenekFarki([grup('Bardak', [og('Cam', 0, true), og('Karton')])], [])).toMatchObject({ tur: 'gorunum', detay: ['yerelde olup siteli kopyada olmayan (ücretsiz): Bardak'] });
    expect(secenekFarki([SUT], [{ ...SUT, zorunlu: true }]).tur).toBe('gorunum');
  });

  it('ücreti değiştiren fark: ücretli seçenek yok, ek fiyatı farklı, ücretli varsayılan, ücretli adet sınırı', () => {
    expect(secenekFarki([SUT, SHOT], [SUT])).toMatchObject({ tur: 'para', detay: expect.arrayContaining([expect.stringContaining('Ekstra shot')]) });
    expect(secenekFarki([SUT], [grup('Süt', [og('Normal', 0, true), og('Yulaf', 3000)])])).toMatchObject({ tur: 'para', detay: [expect.stringContaining('kasada +25 ₺, siteli kopyada +30 ₺')] });
    expect(secenekFarki([], [grup('Bardak', [og('Karton', 500, true)])])).toMatchObject({ tur: 'para', detay: expect.arrayContaining([expect.stringContaining('seçim yapılmadan eklenince')]) });
    expect(secenekFarki([SHOT], [grup('Ekstra shot', [og('Ekstra shot', 5000, false, 3)], 'counter')]).tur).toBe('para');
    // Aynı adlı iki grup ya da bir grupta aynı adlı iki seçenek: adla eşleme güvenilmez, ücret farkı sayılır
    expect(secenekFarki([SURUP, SURUP], [SURUP])).toMatchObject({ tur: 'para', detay: ['kasada aynı adlı iki seçenek grubu'] });
    expect(secenekFarki([SUT], [grup('Süt', [og('Normal', 0, true), og('Yulaf', 2500), og('yulaf')])]).tur).toBe('para');
    // İki tek seçimlik grubun ücretli varsayılanları ayrı ayrı yazılır
    expect(secenekFarki([grup('Bardak', [og('Karton', 500, true)]), grup('Kapak', [og('Var', 300, true)])], [grup('Bardak', [og('Karton', 500, true)]), grup('Kapak', [og('Var', 300)])]).tur).toBe('para');
    // Ücretli grubun kuralı (tür, en çok seçim) ya da zorunlu olup ücretsiz seçeneği olmaması; sitede fazladan zorunlu ücretli grup
    expect(secenekFarki([{ ...SURUP, tur: 'multi', enCok: 2 }], [SURUP]).tur).toBe('para');
    const surupUcretli = grup('Şurup', [og('Vanilya', 5000), og('Karamel', 5000)]);
    expect(secenekFarki([surupUcretli], [{ ...surupUcretli, zorunlu: true }])).toMatchObject({ tur: 'para', detay: ['Şurup siteli kopyada zorunlu'] });
    expect(secenekFarki([{ ...surupUcretli, zorunlu: true }], [surupUcretli])).toMatchObject({ tur: 'para', detay: ['Şurup siteli kopyada isteğe bağlı'] });
    expect(secenekFarki([{ ...SURUP, zorunlu: true }], [SURUP]).tur).toBe('gorunum');
    expect(secenekFarki([], [{ ...surupUcretli, zorunlu: true }])).toMatchObject({ tur: 'para', detay: [expect.stringContaining('zorunlu ücretli Şurup')] });
    // Ücretsiz grubun kuralı farkı ücret aynı
    expect(secenekFarki([grup('Bardak', [og('Cam'), og('Karton')])], [grup('Bardak', [og('Cam'), og('Karton')], 'multi')]).tur).toBe('gorunum');
    // Yerelde ücretli varsayılan Tükendi (isteğe bağlı grupta yazılmaz), siteli kopyada değil: seçimsiz eklenince ücret değişir
    const kartonBitti = grup('Bardak', [{ ...og('Karton', 500, true), tukendi: true }]);
    expect(secenekFarki([kartonBitti], [grup('Bardak', [og('Karton', 500, true)])]).tur).toBe('para');
    expect(secenekFarki([kartonBitti], [kartonBitti]).tur).toBe('ayni');
    // Ücret farkı önce, görünüm farkı ardından
    expect(secenekFarki([SHOT], [SUT]).detay[0]).toContain('Ekstra shot');
  });
});

const u = (id: string, name: string, extSource: string | null, secenekIcerik?: IkizSecenekGrubu[], secenekler?: string): IkizUrunu => ({
  id,
  name,
  extSource,
  extRemovedAt: null,
  hidden: extSource != null,
  price: 20000,
  priceL: null,
  kdvRate: 10,
  ...(secenekIcerik ? { secenekIcerik } : {}),
  ...(secenekler !== undefined ? { secenekler } : {}),
});

describe('plan ve kendiliğinden uygulama', () => {
  const urunler = [
    // Kimlik farklı, içerik aynı
    u('y1', 'LATTE', null, [SUT, SURUP], 'gy1,gy2'),
    u('s1', 'Latte', 'laffogato', [SURUP, SUT], 'gs1,gs2'),
    // Yerelde seçenek yok, sitede var
    u('y2', 'MOCHA', null, [], ''),
    u('s2', 'Mocha', 'laffogato', [SUT, SURUP], 'gs1,gs2'),
    // Yerelde ücretli ekstra shot var, sitede yok
    u('y3', 'AMERICANO', null, [SHOT], 'gy3'),
    u('s3', 'Americano', 'laffogato', [], ''),
  ];

  it('notlar türüne göre; yalnız içerik aynı satır onaya girer', () => {
    const { plan } = ikizPlani(urunler, 1);
    const satir = (id: string) => plan.satirlar.find((s) => s.yerelId === id)!;
    expect(satir('y1')).toMatchObject({ durum: 'uygulanir' });
    expect(satir('y1').uyari).toBeUndefined();
    // B: siteli kopyada fazladan seçenek, dikkat notu değil bilgi
    expect(satir('y2').uyari).toBeUndefined();
    expect(satir('y2').bilgi).toBe('Siteli kopyada fazladan seçenek: Süt, Şurup (ücretli seçim isteğe bağlı)');
    // C: yerelde ücretli seçenek siteli kopyada yok
    expect(satir('y3').uyari).toBe('Seçenekler farklı, ücret değişir. Yerelde olup siteli kopyada olmayan: Ekstra shot (+50 ₺)');
    expect(satir('y3').bilgi).toBeUndefined();
    expect([satir('y2').durum, satir('y3').durum]).toEqual(['uygulanir', 'uygulanir']);
    const { secilen, disarida } = otoSecimi(plan.satirlar);
    expect(secilen.map((s) => s.yerelId)).toEqual(['y1', 'y2']);
    expect(elleSecimi(plan.satirlar).secilen.map((s) => s.yerelId)).toEqual(['y1', 'y2']);
    expect(disarida.find((d) => d.satir.yerelId === 'y3')?.neden).toContain('seçenekler');
  });

  it('parmak izi içerik karşılaştırmasından bağımsız (verilmiş onay bozulmaz); içerik yoksa kimlik karşılaştırması', () => {
    const icerikli = ikizPlani(urunler, 1).plan;
    const eski = ikizPlani(
      urunler.map(({ secenekIcerik: _, ...x }) => x),
      1,
    ).plan;
    expect(icerikli.iz).toBe(eski.iz);
    expect(icerikli.sayilar).toEqual(eski.sayilar);
    // Eski karşılaştırma: kimlik farklı olduğu için üçü de notlu
    expect(eski.satirlar.filter((s) => s.uyari === 'Seçenekler farklı: kasada seçilebilenler ve ek fiyatları değişir')).toHaveLength(3);
    // Bir yanda içerik yoksa da eski karşılaştırma
    const yarim = ikizPlani([u('y1', 'LATTE', null, [SUT], 'a'), u('s1', 'Latte', 'laffogato', undefined, 'b')], 1).plan;
    expect(yarim.satirlar[0]!.uyari).toContain('Seçenekler farklı');
  });
});

describe('A, B, C türü ve yalnız kategori (8 Aralık 2026)', () => {
  it('yalnizFazlaSecenek: yalnız siteli kopyada fazladan, yerelinkilerin hepsi aynı ek fiyatla var', () => {
    // A: fark yok, B değil
    expect(yalnizFazlaSecenek([SUT], [grup('SÜT', [og('normal', 0, true), og('YULAF', 2500)])])).toBeNull();
    // B: fazladan grup (isteğe bağlı), fazladan seçenek, zorunlu ama tek seçimlik ve varsayılanı ücretsiz grup
    expect(yalnizFazlaSecenek([], [SUT, SURUP])).toEqual({ adlar: ['Süt', 'Şurup'], ucretli: true, zorunlu: false });
    expect(yalnizFazlaSecenek([SUT], [grup('Süt', [...SUT.ogeler, og('Badem', 2500)])])).toEqual({ adlar: ['Süt grubunda Badem'], ucretli: true, zorunlu: false });
    const seker = grup('Şeker', [og('Şekersiz', 0, true), og('Az'), og('Orta')], 'single', true);
    expect(yalnizFazlaSecenek([SUT], [SUT, seker])).toEqual({ adlar: ['Şeker'], ucretli: false, zorunlu: true });
    // C: yerelde ücretsiz grup ya da seçenek siteli kopyada yok; zorunlu fazladan grubun varsayılanı yok ya da çoklu seçim
    expect(yalnizFazlaSecenek([grup('Bardak', [og('Cam', 0, true)])], [SUT])).toBeNull();
    expect(yalnizFazlaSecenek([grup('Süt', [og('Normal', 0, true), og('Laktozsuz')])], [SUT])).toBeNull();
    expect(yalnizFazlaSecenek([], [grup('Şeker', [og('Az'), og('Orta')], 'single', true)])).toBeNull();
    expect(yalnizFazlaSecenek([], [grup('Sos', [og('Ketçap', 0, true)], 'multi', true)])).toBeNull();
    // Aynı grubun kuralı ya da zorunluluğu farklı: fazladan değil, değişiklik (dikkat notu kalır)
    expect(yalnizFazlaSecenek([SUT], [{ ...SUT, zorunlu: true, ogeler: [...SUT.ogeler, og('Badem', 2500)] }])).toBeNull();
    // Ücret farkı: B değil
    expect(yalnizFazlaSecenek([SUT], [grup('Süt', [og('Normal', 0, true), og('Yulaf', 3000), og('Badem', 2500)])])).toBeNull();
  });

  const urun = (id: string, name: string, extSource: string | null, x: Partial<IkizUrunu> = {}): IkizUrunu => ({ ...u(id, name, extSource), istasyon: 'Bar', kategori: 'Kahve', ...x });

  it('notlar: A not yok, B ve yalnız kategori bilgi, C ve öbür notlar dikkat; seçim A, B ve kategoriyi alır, C\'yi almaz', () => {
    const urunler = [
      // A: içerik aynı, kimlik farklı
      urun('ya', 'LATTE', null, { secenekIcerik: [SUT, SURUP], secenekler: 'gy1,gy2' }),
      urun('sa', 'Latte', 'laffogato', { secenekIcerik: [SURUP, SUT], secenekler: 'gs1,gs2' }),
      // B: yerel kopya seçeneksiz, siteli kopyada isteğe bağlı Süt ve Şurup
      urun('yb', 'MOCHA', null, { secenekIcerik: [], secenekler: '' }),
      urun('sb', 'Mocha', 'laffogato', { secenekIcerik: [SUT, SURUP], secenekler: 'gs1,gs2' }),
      // C: yerelde ücretli Ekstra shot, siteli kopyada yok
      urun('yc', 'AMERICANO', null, { secenekIcerik: [SHOT], secenekler: 'gy3' }),
      urun('sc', 'Americano', 'laffogato', { secenekIcerik: [], secenekler: '' }),
      // C: aynı seçeneğin ek fiyatı farklı
      urun('yd', 'FLAT WHITE', null, { secenekIcerik: [SUT], secenekler: 'gy1' }),
      urun('sd', 'Flat White', 'laffogato', { secenekIcerik: [grup('Süt', [og('Normal', 0, true), og('Yulaf', 3000)])], secenekler: 'gs1' }),
      // Yalnız kategori değişir
      urun('ye', 'CORTADO', null, { kategori: 'Kahveler' }),
      urun('se', 'Cortado', 'laffogato', { kategori: 'Sıcak kahveler' }),
      // Kategori ve B birlikte: ikisi de bilgi
      urun('yf', 'MACCHIATO', null, { kategori: 'Kahveler', secenekIcerik: [], secenekler: '' }),
      urun('sf', 'Macchiato', 'laffogato', { secenekIcerik: [SUT], secenekler: 'gs1' }),
      // Kategori ve sipariş fişinin yeri: fiş yeri dikkat, kategori bilgi; satır dışarıda
      urun('yg', 'ESPRESSO', null, { kategori: 'Kahveler', istasyon: 'Mutfak' }),
      urun('sg', 'Espresso', 'laffogato'),
      // B ve paket platformu: platform dikkat, satır dışarıda
      urun('yh', 'CAPPUCCINO', null, { secenekIcerik: [], secenekler: '', platform: true }),
      urun('sh', 'Cappuccino', 'laffogato', { secenekIcerik: [SUT], secenekler: 'gs1' }),
    ].map((p) => (p.extSource ? { ...p, hidden: true } : p));
    const { plan } = ikizPlani(urunler, 1);
    const satir = (id: string) => plan.satirlar.find((s) => s.yerelId === id)!;
    expect(plan.satirlar.every((s) => s.durum === 'uygulanir')).toBe(true);
    expect([satir('ya').uyari, satir('ya').bilgi]).toEqual([undefined, undefined]);
    expect(satir('yb')).toMatchObject({ bilgi: 'Siteli kopyada fazladan seçenek: Süt, Şurup (ücretli seçim isteğe bağlı)' });
    expect(satir('yb').uyari).toBeUndefined();
    expect(satir('yc').uyari).toBe('Seçenekler farklı, ücret değişir. Yerelde olup siteli kopyada olmayan: Ekstra shot (+50 ₺)');
    expect(satir('yd').uyari).toBe('Seçenekler farklı, ücret değişir. Yulaf kasada +25 ₺, siteli kopyada +30 ₺');
    expect(satir('ye')).toMatchObject({ bilgi: 'Kategori değişir: “Kahveler” → “Sıcak kahveler” (satış ekranındaki sekme ve rapordaki kategori)' });
    expect(satir('ye').uyari).toBeUndefined();
    expect(satir('yf').bilgi).toBe('Kategori değişir: “Kahveler” → “Kahve” (satış ekranındaki sekme ve rapordaki kategori). Siteli kopyada fazladan seçenek: Süt (ücretli seçim isteğe bağlı)');
    expect(satir('yf').uyari).toBeUndefined();
    expect(satir('yg').uyari).toBe('Sipariş fişi başka yere düşer: kasada “Mutfak”, siteli kopyada “Bar”');
    expect(satir('yg').bilgi).toMatch(/^Kategori değişir/);
    expect(satir('yh').uyari).toMatch(/^Paket platformunun ürün eşlemesi/);
    expect(satir('yh').bilgi).toMatch(/^Siteli kopyada fazladan seçenek: Süt/);

    const beklenen = ['ya', 'yb', 'ye', 'yf'];
    const oto = otoSecimi(plan.satirlar);
    expect(oto.secilen.map((s) => s.yerelId).sort()).toEqual(beklenen);
    expect(oto.disarida.map((d) => [d.satir.yerelId, d.grup]).sort()).toEqual([['yc', 'notlu'], ['yd', 'notlu'], ['yg', 'notlu'], ['yh', 'notlu']]);
    expect(oto.disarida[0]!.neden).not.toContain('kategori');
    expect(elleSecimi(plan.satirlar).secilen.map((s) => s.yerelId).sort()).toEqual(beklenen);
    // Uzaktan (bulut ve arayüz) özetten aynı seçimi yapar: bilgi alanı taşınır, seçimi değiştirmez
    const ozet = ikizOzetiTemiz({ aday: 8, plan, uygulama: null, geri: null })!;
    expect(ozet.plan!.satirlar.find((s) => s.yerelId === 'yb')!.bilgi).toBe(satir('yb').bilgi);
    expect(otoSecimi(ozet.plan!.satirlar).secilen.map((s) => s.yerelId).sort()).toEqual(beklenen);
    expect(elleSecimi(ozet.plan!.satirlar).secilen.map((s) => s.yerelId).sort()).toEqual(beklenen);
    // Bilgi alanını bilmeyen eski Uzaktan (alan düşer): satırda uyarı yok, kasa gibi seçer
    const eskiUzaktan = plan.satirlar.map(({ bilgi: _, ...r }) => r);
    expect(otoSecimi(eskiUzaktan).secilen.map((s) => s.yerelId).sort()).toEqual(beklenen);
    // Eski kasa aynı notları dikkat notu olarak gönderir: yeni Uzaktan da kasa da onları dışarıda bırakır
    const eskiKasa = plan.satirlar.map(({ bilgi, ...r }) => (bilgi && !r.uyari ? { ...r, uyari: bilgi } : r));
    expect(otoSecimi(eskiKasa).secilen.map((s) => s.yerelId)).toEqual(['ya']);
    // Parmak izi ve değişiklikler bilgi notundan bağımsız (verilmiş onay geçerli kalır)
    const notsuz = ikizPlani(
      urunler.map(({ kategori: _k, secenekIcerik: _s, ...p }) => p),
      1,
    ).plan;
    expect(notsuz.iz).toBe(plan.iz);
  });
});

describe('kasada: grupların içeriği veritabanından', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startApp();
  }, 60_000);
  afterAll(() => h?.cleanup());

  it('siteli kopyanınkiyle aynı içerikte yerel grup not vermez; grupsuz yerel kopya "ücret aynı"', async () => {
    const { db, schema } = await import('../server/db/client');
    const { ikizPlaniniCikar } = await import('../server/sync/menu-ikiz');
    const POG = schema.productOptionGroups;
    const adla = (n: string) => db.select().from(schema.products).where(eq(schema.products.name, n)).get()!;
    const site = adla('Latte');
    const siteGruplari = db.select().from(POG).where(eq(POG.productId, site.id)).all();
    expect(siteGruplari.length).toBeGreaterThan(0);
    db.update(schema.products).set({ hidden: true }).where(eq(schema.products.id, site.id)).run();
    const ekle = async (name: string) =>
      (await h.ok<{ id: string }>('patron', 'POST', '/admin/products', { name, categoryId: site.categoryId, price: site.price, kdvRate: site.kdvRate })).id;
    // LATTE: siteli kopyanın gruplarının kasada açılmış kopyaları (başka kimlik, aynı içerik)
    const yLatte = await ekle('LATTE');
    db.update(schema.products).set({ stationId: site.stationId }).where(eq(schema.products.id, yLatte)).run();
    for (const [i, l] of siteGruplari.entries()) {
      const g = db.select().from(schema.optionGroups).where(eq(schema.optionGroups.id, l.groupId)).get()!;
      const id = `yerel-grup-${i}`;
      db.insert(schema.optionGroups).values({ ...g, id, extSource: null, extKey: null }).run();
      for (const it of db.select().from(schema.optionItems).where(eq(schema.optionItems.groupId, g.id)).all()) {
        db.insert(schema.optionItems).values({ ...it, id: `${id}-${it.id}`, groupId: id, code: null }).run();
      }
      db.insert(POG).values({ productId: yLatte, groupId: id, sort: l.sort }).run();
    }
    const { plan } = ikizPlaniniCikar(Date.now());
    const satir = plan.satirlar.find((s) => s.yerelId === yLatte)!;
    expect(satir).toMatchObject({ durum: 'uygulanir' });
    expect(satir.uyari).toBeUndefined();
    expect(otoSecimi(plan.satirlar).secilen.map((s) => s.yerelId)).toContain(yLatte);

    // Grubu silinince (yerel kopya seçeneksiz): siteli kopyada fazladan seçenek, ücret aynı
    db.delete(POG).where(eq(POG.productId, yLatte)).run();
    const sonra = ikizPlaniniCikar(Date.now()).plan.satirlar.find((s) => s.yerelId === yLatte)!;
    expect(sonra.uyari).toBeUndefined();
    expect(sonra.bilgi).toMatch(/^Siteli kopyada fazladan seçenek: /);
    expect(sonra.durum).toBe('uygulanir');
    expect(elleSecimi(ikizPlaniniCikar(Date.now()).plan.satirlar).secilen.map((s) => s.yerelId)).toContain(yLatte);
  });
});
