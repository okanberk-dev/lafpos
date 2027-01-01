import { describe, expect, it } from 'vitest';
import { cevir, type DilAnahtari, doldur, en } from '@shared/dil';
import { type EtiketEkraniAnahtari, etiketEn } from '@shared/dil/etiket';
import { parcala } from '../src/lib/dil';

/**
 * İngilizcede sayının yanındaki ad ve fiil: `{n?product:products}` değer tam 1 ise ilkini, değilse ikincisini yazar
 * (docs/10-DIL.md §5). Türkçede ad çoğul almaz, seçim yalnız İngilizce metinde kullanılır
 */
describe('sayıya bakan kelime', () => {
  it('1 tekil, ötekiler çoğul; metin olarak gelen sayı da', () => {
    const m = '{n} {n?row is:rows are} left';
    for (const [n, beklenen] of [[1, '1 row is left'], ['1', '1 row is left'], [0, '0 rows are left'], [2, '2 rows are left'], ['1.250', '1.250 rows are left'], [21, '21 rows are left']] as const) expect(doldur(m, { n })).toBe(beklenen);
  });

  it('değeri verilmeyen seçim olduğu gibi kalır; değerin içindeki süslü ayraç yorumlanmaz', () => {
    expect(doldur('{n?row:rows}')).toBe('{n?row:rows}');
    expect(doldur('{n?row:rows}', { m: 1 })).toBe('{n?row:rows}');
    expect(doldur('{ad}: {n}', { ad: '{n?a:b}', n: 1 })).toBe('{n?a:b}: 1');
  });

  // Uzaktan'ın, patron panelinin, raporların, denetim kaydının ve deneme kartının sayı taşıyan metinleri: her sayısı 1 olunca ada ya da fiile bakan çoğul kalmaz
  const SAYILAR = ['n', 'sayi', 'gun', 'soru', 'terim', 'ok', 'hata', 'adisyon', 'odeme'];
  const COGUL = /(?<![\d.,])1 (?!of\b)(?:\w+ )?(?:settings|products|rows|receipts|days|installations|shops|chats|reports|questions|terms|requests|options|bills|checks|tools|conversations|sales|payments|transactions|records|orders|items|hours|weeks|guests|handovers|pcs)\b|\bOn 1 (?:selected )?rows\b|\bLast 1 \w+s\b/;
  // Kafenin deneme sayacı sabit çizimle (tests/fixtures) aynı kalır; mağazanınki `sayacMagaza`
  const adaylar = (Object.keys(en) as DilAnahtari[]).filter((k) => /^(?:tumu|ayarFarki|merkez|ikiz|asistanKarti|asistanKurulum|asistan|yardim|kontrol|hesap|patron|rapor|denetim|ayarlar\.deneme|magaza\.(?:patron|rapor|denetim))\./.test(k) && k !== 'yardim.soruSayisi' && k !== 'ayarlar.deneme.sayac' && SAYILAR.some((s) => en[k]!.includes(`{${s}}`)));

  it('Uzaktan, Yardım, patron paneli, raporlar, denetim kaydı ve deneme kartı: sayı 1 iken çoğul kalmaz', () => {
    expect(adaylar.length).toBeGreaterThan(50);
    const yanlis = adaylar.map((k) => cevir('en', k, Object.fromEntries(SAYILAR.map((s) => [s, 1])))).filter((m) => COGUL.test(m));
    expect(yanlis).toEqual([]);
  });

  it('birden çokta çoğul, sayı 1 iken tekil ad ve fiil', () => {
    expect([1, 3].map((sayi) => cevir('en', 'tumu.adisyon', { sayi }))).toEqual(['1 receipt', '3 receipts']);
    expect([1, 3].map((gun) => cevir('en', 'tumu.geride', { gun }))).toEqual(['1 day on an old version', '3 days on an old version']);
    expect([1, 3].map((sayi) => cevir('en', 'ayarFarki.farkli', { sayi }))).toEqual(['1 setting should match but differs', '3 settings should match but differ']);
    expect(cevir('en', 'yardim.bulundu', { soru: 1, terim: 2 })).toBe('1 question and 2 terms found');
    expect(cevir('en', 'asistanKarti.raporOkundu', { n: 1 })).toBe('1 report read');
    expect(cevir('en', 'merkez.kurulumSayisi', { sayi: 1, cevrimici: 1 })).toBe('1 installation · 1 online');
  });

  it('patron paneli, rapor, denetim kaydı ve deneme sayacı', () => {
    expect([1, 2].map((sayi) => cevir('en', 'patron.odeme.islem', { sayi }))).toEqual(['1 transaction', '2 transactions']);
    expect(cevir('en', 'patron.donem.ozet', { tutar: 'KSh 100', adisyon: 1, gun: 1 })).toBe('KSh 100 · 1 receipt · 1 day');
    expect([1, 2].map((sayi) => cevir('en', 'rapor.aktifSaat', { sayi }))).toEqual(['1 active hour', '2 active hours']);
    expect([1, 2].map((sayi) => cevir('en', 'rapor.platform.bekliyor', { sayi }))).toEqual(['1 order is awaiting approval right now; it is not in any figure', '2 orders are awaiting approval right now; they are not in any figure']);
    expect([1, 1250].map((sayi) => cevir('en', 'denetim.kayitSayisi', { sayi }))).toEqual(['1 record', '1250 records']);
    // Sayaç ekrana parça parça çizilir (`parcala`): seçim orada da sayıya bakar
    expect(parcala(cevir('en', 'ayarlar.deneme.sayacMagaza'), { adisyon: '1', odeme: '2', gun: '1' }).join('')).toBe('So far: 1 sale, 2 payments, 1 day');
    expect(parcala('{n?row:rows}', {}).join('')).toBe('{n?row:rows}');
    expect(parcala(cevir('tr', 'ayarlar.deneme.sayacMagaza'), { adisyon: '1', odeme: '2', gun: '1' }).join('')).toBe(cevir('tr', 'ayarlar.deneme.sayacMagaza', { adisyon: '1', odeme: '2', gun: '1' }));
  });

  it('etiket basımı: tek etikette ve tek üründe tekil', () => {
    const metin = (k: EtiketEkraniAnahtari, d: Record<string, number>) => doldur(etiketEn[k], d);
    expect([1, 3].map((n) => metin('etiket.bas', { n }))).toEqual(['Print 1 label', 'Print 3 labels']);
    expect(metin('etiket.basIndirimli', { n: 1, m: 1 })).toBe('Print 1 label, 1 discounted');
    expect([[1, 1], [1, 5], [0, 5]].map(([n, toplam]) => metin('etiket.raf.secili', { n: n!, toplam: toplam! }))).toEqual(['1 of 1 product selected', '1 of 5 products selected', '0 of 5 products selected']);
    expect(metin('etiket.soru', { n: 1 })).toBe('1 product is discounted. Which label should print?');
    expect([1, 2].map((n) => metin('etiket.eskisiz', { n }))).toEqual(['1 product isn’t discounted and gets a product label', '2 products aren’t discounted and get a product label']);
    expect(metin('etiket.is.gonderilen', { n: 1, toplam: 1 })).toBe('1 of 1 label sent to the printer');
    expect(metin('etiket.is.bitti', { n: 1 })).toBe('1 label sent to the printer');
    expect(metin('etiket.is.kalanEkle', { n: 1 })).toBe('Add the remaining 1 label to the list');
    expect([1, 5].map((n) => doldur(etiketEn['etiket.is.ciktiMetin'], { ad: 'Towel', n }))).toEqual(['Towel: 1 label. If it came out, the rest is printed. If not, it is printed again', 'Towel: 5 labels. If they came out, the rest is printed. If not, they are printed again']);
    expect([1, 5].map((n) => doldur(etiketEn['etiket.is.eskiFiyatla'], { ad: 'Towel', n }))).toEqual(['Towel: 1 label was sent with the old price. Throw it away', 'Towel: 5 labels were sent with the old price. Throw them away']);
    expect([1, 5].map((n) => doldur(etiketEn['etiket.is.eskiFiyatlaEnCok'], { ad: 'Towel', n }))).toEqual(['Towel: at most 1 label came out with the old price. Throw away any that did', 'Towel: at most 5 labels came out with the old price. Throw away any that did']);
    expect([1, 5].map((n) => doldur(etiketEn['etiket.is.enCokAdet'], { ad: 'Towel', n }))).toEqual(['Towel: at most 1 label', 'Towel: at most 5 labels']);
    expect([1, 5].map((n) => doldur(etiketEn['etiket.is.silinenEski'], { ad: 'Towel', n }))).toEqual(['Towel: 1 label. Throw away any that came out with the old price', 'Towel: 5 labels. Throw away any that came out with the old price']);
    expect([1, 5].map((n) => metin('etiket.is.yinelenen', { n }).match(/at most .* twice/)![0])).toEqual(['at most 1 label may have come out twice', 'at most 5 labels may have come out twice']);
    expect(metin('etiket.ekle.eklendi', { n: 1 })).toBe('1 product added to the list');
    expect([1, 3].map((n) => metin('etiket.sayi.birer', { n }).split(':')[0])).toEqual(['1 product gets 1 label', '3 products get 1 label']);
    expect([1, 3].map((n) => metin('etiket.sayi.sinirli', { n, m: 100 }))).toEqual(['1 product has more than 100, so 100 labels print', '3 products have more than 100, so 100 labels print']);
    expect([1, 3].map((n) => metin('etiket.raf.sayilmayan', { n }))).toEqual(['The labels on the shelf have not been counted for 1 selected product. Type the number or untick it', 'The labels on the shelf have not been counted for 3 selected products. Type the number or untick them']);
    expect([1, 3].map((n) => metin('etiket.once.sayi', { n }))).toEqual(['Count the labels on the shelf for 1 product and type the number', 'Count the labels on the shelf for 3 products and type the number']);
    expect([1, 3].map((n) => metin('etiket.sayi.elle', { n }).slice(0, 15))).toEqual(['1 product keeps', '3 products keep']);
  });

  it('seçim yalnız kendi metninde sayısı da yazan yer tutucuyla kurulur, iki kolu da dolu', () => {
    for (const [k, m] of Object.entries({ ...en, ...etiketEn })) for (const [tam, ad, bir, cok] of m!.matchAll(/\{(\w+)\?([^{}]*?):([^{}]*?)\}/g)) {
      expect(m!.includes(`{${ad}}`), `${k}: ${tam}`).toBe(true);
      expect(bir && cok && bir !== cok, `${k}: ${tam}`).toBeTruthy();
    }
  });
});
