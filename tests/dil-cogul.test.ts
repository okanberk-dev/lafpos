import { describe, expect, it } from 'vitest';
import { cevir, type DilAnahtari, doldur, en } from '@shared/dil';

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

  // Uzaktan'ın sayı taşıyan metinleri: her sayısı 1 olunca ada ya da fiile bakan çoğul kalmaz
  const SAYILAR = ['n', 'sayi', 'gun', 'soru', 'terim', 'ok', 'hata'];
  const COGUL = /(?<![\d.,])1 (?!of\b)(?:\w+ )?(?:settings|products|rows|receipts|days|installations|shops|chats|reports|questions|terms|requests|options)\b|\bOn 1 (?:selected )?rows\b|\bLast 1 \w+s\b/;
  const adaylar = (Object.keys(en) as DilAnahtari[]).filter((k) => /^(tumu|ayarFarki|merkez|ikiz|asistanKarti|yardim|kontrol|hesap)\./.test(k) && k !== 'yardim.soruSayisi' && SAYILAR.some((s) => en[k]!.includes(`{${s}}`)));

  it('Uzaktan ve Yardım: sayı 1 iken çoğul kalmaz', () => {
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

  it('seçim yalnız kendi metninde sayısı da yazan yer tutucuyla kurulur, iki kolu da dolu', () => {
    for (const [k, m] of Object.entries(en)) for (const [tam, ad, bir, cok] of m!.matchAll(/\{(\w+)\?([^{}]*?):([^{}]*?)\}/g)) {
      expect(m!.includes(`{${ad}}`), `${k}: ${tam}`).toBe(true);
      expect(bir && cok && bir !== cok, `${k}: ${tam}`).toBeTruthy();
    }
  });
});
