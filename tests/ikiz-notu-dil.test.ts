import { describe, expect, it } from 'vitest';
import { ikizPlani, KALDIRILAN, TEMIZLENECEK, type IkizSecenekGrubu, type IkizUrunu } from '@shared/menu-ikiz';
import { ikizNotu } from '../src/lib/ikiz-notu';

/**
 * Yerel ikiz listesinin notları ekranın dilinde (K4): notlar kasanın kendi planından (`ikizPlani`) alınır. Kasaya yeni bir
 * not eklenip sözlüğe yazılmazsa İngilizcesi Türkçe kalır ve bu dosya düşer. Adlar ve fiyatlar uydurmadır; adlar Türkçe
 * harf taşımaz ki kalan Türkçe cümle görünsün
 */
const og = (ad: string, fiyat = 0, varsayilan = false, enCok = 1) => ({ ad, fiyat, varsayilan, enCok });
const grup = (ad: string, ogeler: IkizSecenekGrubu['ogeler'], ek: Partial<IkizSecenekGrubu> = {}): IkizSecenekGrubu => ({ ad, tur: 'single', zorunlu: false, enCok: 1, ogeler, ...ek });
const MILK = grup('Milk', [og('Plain', 0, true), og('Oat', 2500)]);
const CUP = grup('Cup', [og('Glass'), og('Paper')]);
const SYRUP = grup('Syrup', [og('Vanilla', 5000), og('Caramel', 5000)]);
const KALKAN = [...KALDIRILAN][0]!;
const SILINEN = [...TEMIZLENECEK][0]!;
type Ek = Partial<IkizUrunu>;
const u = (id: string, ek: Ek): IkizUrunu => ({ id, name: 'Latte', extSource: null, extRemovedAt: null, price: 18500, priceL: null, hidden: false, kdvRate: 10, ...ek }) as IkizUrunu;
/** Aynı ürünün yerel ve dış kopyasının tek satırı */
const satir = (yerel: Ek, dis: Ek, kaynak: 'laffogato' | 'panel' = 'laffogato') => ikizPlani([u('y', yerel), u('d', { extSource: kaynak, ...dis } as Ek)], 0).plan.satirlar[0]!;
const secenek = (y: IkizSecenekGrubu[], d: IkizSecenekGrubu[]) => satir({ secenekIcerik: y } as Ek, { secenekIcerik: d } as Ek);

const SATIRLAR = [
  satir({}, {}),
  satir({ name: 'LATTE' }, { name: 'Latte', price: 18500 }, 'panel'),
  satir({}, { priceL: 21000 }),
  satir({ name: 'LATTE' }, { priceL: 21000 }),
  satir({ kdvRate: undefined }, { kdvRate: undefined }),
  satir({}, { price: 20000 }),
  satir({ priceL: 21000 }, { priceL: 22000, kdvRate: 20 }, 'panel'),
  satir({ taxCode: 'A' } as Ek, { taxCode: 'C' } as Ek),
  satir({ taxCode: 'A' } as Ek, { taxCode: 'C', price: 100 } as Ek),
  satir({}, { satista: false } as Ek),
  satir({ happyHour: 'x' } as Ek, { happyHour: '' } as Ek),
  satir({ happyHour: '' } as Ek, { happyHour: 'x' } as Ek, 'panel'),
  satir({ hidden: true }, { hidden: true }),
  satir({ hidden: true }, {}),
  satir({ istasyon: 'Bar' } as Ek, { istasyon: null } as Ek),
  satir({ istasyon: null, satista: false, porsiyon: true, platform: true } as Ek, { istasyon: 'Kitchen' } as Ek),
  satir({ kategori: 'Hot' } as Ek, { kategori: null } as Ek),
  satir({ secenekler: 'a' } as Ek, { secenekler: 'b' } as Ek),
  // Seçenek farkları: ücret değişir
  secenek([MILK, SYRUP, CUP], []),
  secenek([MILK, SYRUP, grup('Extra shot', [og('Extra shot', 5000)]), grup('Ice', [og('More', 100)]), grup('Honey', [og('Honey', 100)])], [CUP]),
  secenek([MILK], [grup('Milk', [og('Plain', 0, true), og('Oat', 3000)])]),
  secenek([SYRUP, SYRUP], [SYRUP]),
  secenek([SYRUP], [SYRUP, SYRUP]),
  secenek([MILK], [grup('Milk', [og('Plain', 0, true), og('Oat', 2500), og('oat')])]),
  secenek([grup('Milk', [og('Oat'), og('oat')])], [MILK]),
  secenek([], [grup('Cup', [og('Paper', 500, true)])]),
  secenek([SYRUP], [{ ...SYRUP, zorunlu: true }]),
  secenek([{ ...SYRUP, zorunlu: true }], [SYRUP]),
  secenek([], [{ ...SYRUP, zorunlu: true }]),
  secenek([{ ...SYRUP, tur: 'multi', enCok: 2 }], [SYRUP]),
  secenek([grup('Shot', [og('Extra', 500, false, 1)])], [grup('Shot', [og('Extra', 500, false, 3)])]),
  // Ücret aynı
  secenek([CUP], []),
  secenek([CUP], [{ ...CUP, tur: 'multi' }]),
  secenek([grup('Cup', [og('Glass', 0, true), og('Paper')])], [grup('Cup', [og('Glass'), og('Paper', 0, true)])]),
  secenek([CUP], [grup('Cup', [og('Glass')]), { ...MILK, zorunlu: true }]),
  // Yalnız fazladan seçenek: bilgi
  secenek([MILK], [grup('Milk', [...MILK.ogeler, og('Almond', 2500), og('Soy'), og('Rice'), og('Coconut')]), CUP]),
  secenek([], [CUP]),
  secenek([], [{ ...grup('Size', [og('Small', 0, true), og('Big', 500)]), zorunlu: true }, CUP, SYRUP, grup('Ice', [og('Less')]), grup('Lid', [og('No')])]),
  // Birden çok dış kopya, kaldırılan ve temizlenecek ürün
  ...ikizPlani([u('y', {}), u('d1', { extSource: 'laffogato' } as Ek), u('d2', { extSource: 'laffogato', name: 'LATTE' } as Ek)], 0).plan.satirlar,
  ...ikizPlani([u('a', { name: KALKAN }), u('b', { name: KALKAN, extSource: 'laffogato' } as Ek), u('c', { name: SILINEN }), u('e', { name: SILINEN, hidden: true })], 0).plan.satirlar,
];
const notlari = SATIRLAR.flatMap((s) => [s.not, s.uyari, s.bilgi].filter((m): m is string => !!m));

describe('ikiz satırlarının notları', () => {
  it('kasanın her notu çevrilir; Türkçede aynen döner', () => {
    expect(new Set(notlari).size).toBeGreaterThan(40);
    const turkce = /[çğıöşüÇĞİÖŞÜ]|\b(kopya|kopyada|kasada|yerel|siteli|panelli|grubunda|grubunun|fazladan|yerine|zorunlu|fiyat|olur|ve|daha)\b/i;
    const kalan = notlari.filter((m) => turkce.test(ikizNotu(m, 'en'))).map((m) => `${m}  =>  ${ikizNotu(m, 'en')}`);
    expect(kalan).toEqual([]);
    for (const m of notlari) expect(ikizNotu(m, 'tr')).toBe(m);
  });

  it('sayı ve fiyatlar aynı kalır', () => {
    const rakam = (s: string) => (s.match(/\d+/g) ?? []).sort();
    for (const m of notlari) expect(rakam(ikizNotu(m, 'en')), m).toEqual(rakam(m));
  });

  it('örnekler', () => {
    expect(ikizNotu(satir({ name: 'LATTE' }, { priceL: 21000 }).not, 'en')).toBe('The website copy is shown and the local copy is hidden; same price (185 ₺, VAT 10%); the large size (210 ₺) stays off at this branch; its name becomes “Latte” on the screen and the receipt');
    expect(ikizNotu(satir({ priceL: 21000 }, { priceL: 22000, kdvRate: 20 }, 'panel').not, 'en')).toBe(
      'The price differs: 185 / 210 ₺ on the till today, 185 / 220 ₺ on the panel copy. VAT differs: 10% on the till, 20% on the panel copy (the tax on the receipt and the cash register’s VAT department would change). First set this branch’s price to 185 / 210 ₺ in the Asil admin panel (Prices › Branch price) and make the VAT rate of the two copies the same; until then it isn’t touched',
    );
    expect(ikizNotu(secenek([MILK], [grup('Milk', [og('Plain', 0, true), og('Oat', 3000)])]).uyari!, 'en')).toBe('The options differ and the charge changes. Oat is +25 ₺ on the till, +30 ₺ on the website copy');
  });

  it('ad olduğu gibi kalır: Türkçe ad, içinde nokta, noktalı virgül ya da parantez olan ad', () => {
    for (const ad of ['Süt. Kahve; ve (Büyük)', 'Çilekli “Özel” Kopyada']) expect(ikizNotu(satir({ name: ad.toLocaleUpperCase('tr-TR') }, { name: ad }).not, 'en')).toContain(`its name becomes “${ad}” on`);
    expect(ikizNotu(satir({ kategori: 'Soğuk. İçecek' } as Ek, { kategori: 'Kahve' } as Ek).bilgi!, 'en')).toBe('The category changes: “Soğuk. İçecek” → “Kahve” (the tab on the sale screen and the category in reports)');
  });

  it('tanınmayan ya da kesilmiş metin kaybolmaz: baştaki bilinen cümle çevrilir, kalanı aynen', () => {
    expect(ikizNotu('Yeni bir not', 'en')).toBe('Yeni bir not');
    expect(ikizNotu('Yerel kopyada porsiyon sayacı var: siteli kopyaya taşınmaz. Yeni bir no', 'en')).toBe('The local copy has a portion count: it doesn’t move to the website copy. Yeni bir no');
  });
});
