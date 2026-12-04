import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ikizPlani, type IkizSecenekGrubu, type IkizUrunu, otoSecimi, secenekFarki } from '@shared/menu-ikiz';
import { type Harness, startApp } from './harness';

/**
 * Yerel ikizlerde seçeneklerin içerikle karşılaştırılması (İKİZ-SEÇENEK; shared/menu-ikiz.ts `secenekFarki`). Kabul: yalnız
 * kimliği farklı, içeriği aynı gruplar not vermez ve kendiliğinden uygulamaya girer; siteli kopyada fazladan seçenek "ücret
 * aynı", ücreti değiştiren fark "ücret değişir" notu verir, ikisi de onaya girmez; planın parmak izi (verilmiş onay) bu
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
    expect(secenekFarki([grup('Bardak', [og('Cam', 0, true), og('Karton')])], [])).toMatchObject({ tur: 'gorunum', detay: ['Bardak siteli kopyada yok'] });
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
    expect(satir('y2').uyari).toMatch(/^Seçenekler farklı, ücret aynı: siteli kopyada fazladan Süt, Şurup/);
    expect(satir('y3').uyari).toMatch(/^Seçenekler farklı, ücret değişir: Ekstra shot \(Ekstra shot \+50 ₺\) siteli kopyada yok/);
    // Notlu satırlar da "Uygulanır" kalır (elle "Uygula" bugünkü gibi); kendiliğinden yalnız notsuz
    expect([satir('y2').durum, satir('y3').durum]).toEqual(['uygulanir', 'uygulanir']);
    const { secilen, disarida } = otoSecimi(plan.satirlar);
    expect(secilen.map((s) => s.yerelId)).toEqual(['y1']);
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
    expect(sonra.uyari).toMatch(/Seçenekler farklı, ücret aynı: siteli kopyada fazladan/);
    expect(sonra.durum).toBe('uygulanir');
  });
});
