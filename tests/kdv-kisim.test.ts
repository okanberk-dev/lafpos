import { describe, expect, it } from 'vitest';
import { kisimFor, kisimOrani, kisimRaporu, kisimYokMesaji, oranEki, oranUyarisi } from '@shared/okc-kisim';
import { autoSectionMap, basketRates } from '../server/okc/basket';
import { parseFiscalInfo } from '../server/okc/token-kablo';
import { kabloPlan } from '../server/okc/token-kablo-plan';

/**
 * Yazarkasanın KDV kısımları (docs/04-YAZARKASA.md §9.4): cihazın bildirdiği oranın okunması, kısım eşlemesi, kasiyerin
 * iletisi ve yönetimin önceden uyarısının verisi. Satıştaki kendini onarma sahte köprüyle `token-kablo.test.ts`'te.
 */

describe('kisimOrani: cihazın bildirdiği oran', () => {
  it("Token'ın ölçeği (oran × 100)", () => {
    expect(kisimOrani(1000)).toBe(10);
    expect(kisimOrani(2000)).toBe(20);
    expect(kisimOrani(100)).toBe(1);
    expect(kisimOrani(0)).toBe(0);
  });
  it('eski oranlar (8, 18) kendi adıyla okunur: %20 sanılmaz', () => {
    expect(kisimOrani(1800)).toBe(18);
    expect(kisimOrani(800)).toBe(8);
  });
  it('tam yüzde ve ondalıklı dizge (iki ölçek geçerli oranlarda çakışmaz)', () => {
    expect(kisimOrani(20)).toBe(20);
    expect(kisimOrani(10)).toBe(10);
    expect(kisimOrani(1)).toBe(1);
    expect(kisimOrani(18)).toBe(18);
    expect(kisimOrani('20.00')).toBe(20);
    expect(kisimOrani(' 2000 ')).toBe(20);
    expect(kisimOrani('10,00')).toBe(10);
    expect(kisimOrani('0.00')).toBe(0);
    expect(kisimOrani(20.0)).toBe(20);
  });
  it('bilinmeyen ya da belirsiz değer null (hiçbir orana eşlenmez)', () => {
    for (const v of [37, 5, 2, 200, 1999, 2001, 0.2, 20.5, -2000, -20, Number.NaN, Infinity, '', 'yirmi', '%20', '20%', null, undefined, {}, [], true]) {
      expect(kisimOrani(v), String(v)).toBeNull();
    }
  });
  it('ek ve kısım seçimi', () => {
    expect([0, 1, 8, 10, 18, 20, 30, 40, 100].map((r) => `%${r}${oranEki(r)}`)).toEqual(["%0'lı", "%1'li", "%8'li", "%10'lu", "%18'li", "%20'li", "%30'lu", "%40'lı", "%100'lü"]);
    expect(kisimFor([{ sectionNo: 2, name: 'A', taxPercent: 2000, status: 0 }, { sectionNo: 5, name: 'B', taxPercent: 20 }], 20)?.sectionNo).toBe(5);
  });
});

describe('kısım eşlemesi yeni yardımcıyla', () => {
  it('autoSectionMap: ölçekten bağımsız, oranı okunamayan kısım atlanır', () => {
    expect(
      autoSectionMap([
        { sectionNo: 1, taxPercent: 10 },
        { sectionNo: 2, taxPercent: 37 },
        { sectionNo: 3, taxPercent: 1800 },
        { sectionNo: 4, taxPercent: 100 },
        { sectionNo: 6, taxPercent: 2000 },
      ]),
    ).toEqual({ '10': 1, '18': 3, '1': 4, '20': 6 });
  });

  it('parseFiscalInfo ondalıklı dizgeyi sayıya çevirir; oran ham kalır', () => {
    const info = parseFiscalInfo(JSON.stringify({ sections: [{ sectionNo: 1, name: 'GIDA', taxPercent: '10.00' }, { sectionNo: 2, name: 'ICECEK', taxPercent: 2000 }] }));
    expect(info?.sections).toEqual([
      { sectionNo: 1, name: 'GIDA', taxPercent: 10 },
      { sectionNo: 2, name: 'ICECEK', taxPercent: 2000 },
    ]);
  });

  const s = { okcProvider: 'tokenkablo' as const, okcTokenKabloOto: true, okcSectionMap: { '1': 3, '10': 1, '20': 2 } as Record<string, number>, okcOperatorMethods: {} };
  const plan = (sections: { sectionNo: number; name: string; taxPercent: number }[], map: Record<string, number> = s.okcSectionMap) => kabloPlan({ ...s, okcSectionMap: map }, { sections, paymentApps: [] }, [], false).sectionMap;

  it('kabloPlan: cihaz oranı tam yüzde bildirse de tutan eşleme kalır, eksik oran cihazdakiyle dolar', () => {
    expect(
      plan([
        { sectionNo: 1, name: 'GIDA', taxPercent: 10 },
        { sectionNo: 2, name: 'ICECEK', taxPercent: 20 },
        { sectionNo: 4, name: 'SU', taxPercent: 1 },
      ]),
    ).toEqual({ '1': 4, '10': 1, '20': 2 });
  });

  it('kabloPlan: Tuzla durumu, cihazda %20 kısmı yok (ya da eski %18): %20 eşlemeden düşer, %18 yanına eklenir', () => {
    expect(plan([{ sectionNo: 1, name: 'GIDA', taxPercent: 1000 }, { sectionNo: 4, name: 'SU', taxPercent: 100 }])).toEqual({ '1': 4, '10': 1 });
    expect(
      plan([
        { sectionNo: 1, name: 'GIDA', taxPercent: 1000 },
        { sectionNo: 2, name: 'ICECEK', taxPercent: 1800 },
      ]),
    ).toEqual({ '10': 1, '18': 2 });
  });

  it('kabloPlan: oranı okunamayan kısım eşlemede tutulmaz', () => {
    expect(plan([{ sectionNo: 1, name: 'GIDA', taxPercent: 1000 }, { sectionNo: 2, name: 'ICECEK', taxPercent: 37 }], { '10': 1, '20': 2 })).toEqual({ '10': 1 });
  });

  it('sepetin oranları: iptal ve ikram dışı kalemler ve servis ücreti', () => {
    const it = (kdvRate: number, voided = false, complimentary = false) => ({ kdvRate, voided, complimentary });
    expect(basketRates([it(20), it(10), it(1, true), it(0, false, true)], 10)).toEqual([10, 20]);
    expect(basketRates([it(20)], null)).toEqual([20]);
  });
});

describe('kasiyerin iletisi', () => {
  const sections = [
    { sectionNo: 1, name: 'GIDA', taxPercent: 1000 },
    { sectionNo: 4, name: 'SU', taxPercent: 100 },
  ];
  it('kısım yoksa cihazdaki kısımları sayar ve ne yapılacağını söyler (değer, tutar yok)', () => {
    expect(kisimYokMesaji(20, sections)).toBe(
      "Cihazda %20 KDV'li kısım yok. Cihazdaki kısımlar: 1 · GIDA %10, 4 · SU %1. %20'li ürünü yazarkasadan geçirmek için Token yetkili servisine %20 KDV'li kısım tanımlatın; tanımlanınca kasa kendiliğinden eşler.",
    );
  });
  it('eski oranlı ve okunamayan kısım listede belli olur; liste kısa kalır', () => {
    const msg = kisimYokMesaji(20, [{ sectionNo: 2, name: 'ICECEK', taxPercent: 1800 }, { sectionNo: 3, name: 'X', taxPercent: 37 }]);
    expect(msg).toContain('2 · ICECEK %18 (eski oran), 3 · X (oran okunamadı: 37)');
    const many = Array.from({ length: 9 }, (_, i) => ({ sectionNo: i + 1, name: `K${i + 1}`, taxPercent: 1000 }));
    expect(kisimYokMesaji(20, many)).toContain('6 · K6 %10 ve 3 kısım daha.');
  });
  it('kısımlar okunamadıysa nedeni ve "Cihazdan yeniden oku"; eğitim cihazında eşleme yeri', () => {
    expect(kisimYokMesaji(20, null, { device: 'token', reason: 'Kablo takılı değil' })).toContain('okunamadı (Kablo takılı değil)');
    expect(kisimYokMesaji(20, null, { device: 'token' })).toContain('Cihazdan yeniden oku');
    expect(kisimYokMesaji(20, null, { device: 'egitim' })).toContain('Eğitim cihazında %20 KDV kısmı eşlenmemiş');
  });
});

describe('yönetimin önceden uyarısının verisi', () => {
  const products = [
    { name: 'Latte', kdvRate: 10 },
    { name: 'Karaoke kişi başı', kdvRate: 20 },
    { name: 'Etkinlik ücreti', kdvRate: 20 },
    { name: 'Nargile', kdvRate: 20 },
    { name: 'Rakı', kdvRate: 20 },
  ];
  const sections = [
    { sectionNo: 1, name: 'GIDA', taxPercent: 1000 },
    { sectionNo: 4, name: 'SU', taxPercent: 100 },
  ];
  const base = { provider: 'tokenkablo', sectionMap: { '1': 4, '10': 1 }, sections, source: 'kablo' as const, readAt: 5, products, serviceRate: null };

  it('cihazda karşılığı olmayan oran: kaç ürün, ilk üçü, ne yapılacağı', () => {
    const r = kisimRaporu(base);
    expect(r.sections?.map((x) => [x.sectionNo, x.rate])).toEqual([
      [1, 10],
      [4, 1],
    ]);
    expect(r.rates.map((x) => [x.rate, x.state, x.products])).toEqual([
      [10, 'tamam', 1],
      [20, 'cihazda_yok', 4],
    ]);
    expect(r.issues).toHaveLength(1);
    expect(r.issues[0]!.sample).toEqual(['Karaoke kişi başı', 'Etkinlik ücreti', 'Nargile']);
    expect(r.issues[0]!.message).toContain("Cihazda %20 KDV'li kısım yok: 4 ürün (Karaoke kişi başı, Etkinlik ücreti, Nargile…)");
    expect(r.issues[0]!.message).toContain('Token yetkili servisine');
  });

  it('kısım tanımlanınca "satışta eşlenir"; eşleme cihazla çelişirse uyarı', () => {
    const more = [...sections, { sectionNo: 3, name: 'ICECEK', taxPercent: 2000 }];
    expect(kisimRaporu({ ...base, sections: more }).rates.find((x) => x.rate === 20)).toMatchObject({ state: 'eslenecek', section: 3, sectionName: 'ICECEK' });
    const wrong = kisimRaporu({ ...base, sections: more, sectionMap: { '10': 1, '20': 1 } });
    expect(wrong.issues.map((x) => [x.rate, x.state])).toEqual([[20, 'eslesmiyor']]);
    expect(wrong.issues[0]!.message).toContain('kısım 1 ile eşli ama cihazda kısım 1 · GIDA %10');
  });

  it('kısımlar okunmadıysa eşli oran sorun sayılmaz, eşlenmemiş oran uyarılır; servis ücreti de bir oran', () => {
    const r = kisimRaporu({ ...base, sections: null, sectionMap: { '20': 2 }, products: [{ name: 'Karaoke kişi başı', kdvRate: 20 }], serviceRate: 10 });
    expect(r.sections).toBeNull();
    expect(r.rates.map((x) => [x.rate, x.state, x.service])).toEqual([
      [10, 'eslenmemis', true],
      [20, 'tamam', false],
    ]);
    expect(r.issues[0]!.message).toContain('Servis ücreti');
  });

  it("Pavo: yalnız %10 ve %20; %1 ve %0'lı ürün önceden uyarılır", () => {
    const r = kisimRaporu({ ...base, provider: 'pavo', sections: null, products: [...products, { name: 'Su', kdvRate: 1 }, { name: 'Ekmek', kdvRate: 0 }] });
    expect(r.issues.map((x) => [x.rate, x.state])).toEqual([
      [0, 'pavo_yok'],
      [1, 'pavo_yok'],
    ]);
    expect(r.issues[1]!.message).toContain('Pavo %1 KDV grubunu kabul etmiyor: 1 ürün (Su)');
  });

  it('ürün formunun uyarısı', () => {
    const r = kisimRaporu(base);
    expect(oranUyarisi(10, r)).toBeNull();
    expect(oranUyarisi(20, r)).toContain("Cihazda %20 KDV'li kısım yok");
    expect(oranUyarisi(18, r)).toContain('eski KDV oranı');
    expect(oranUyarisi(1, kisimRaporu({ ...base, provider: 'pavo' }))).toContain('Pavo %1');
    expect(oranUyarisi(20, kisimRaporu({ ...base, sections: null }))).toBeNull();
    expect(oranUyarisi(20, null)).toBeNull();
  });
});
