import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { barkodCizimi, barkodModulleri, CODE128_DESENLERI, code128Saglama, code128Simgeleri, SESSIZ_BOLGE } from '@shared/barkod128';

/**
 * Code 128 kodlayıcısı (KS21; shared/barkod128.ts): standardın tablosu, sağlama simgesi, modül dizisi. Çözücü test yardımcısıdır
 * (e2e/barkod-coz.mjs; kendi tablosuyla, kodlayıcınınkini okumaz): kodlanan modüller tam sayı olmayan nokta genişliğine ve
 * yazıcının siyahı taşırmasına benzetilerek çizilir, çözücü aynı metni okur
 */

type Coz = { satirCoz: (siyah: ArrayLike<number>) => string | null };
let coz: Coz;
beforeAll(async () => {
  coz = (await import(/* @vite-ignore */ join(__dirname, '..', 'e2e/barkod-coz.mjs'))) as Coz;
});

const bitler = (desen: string) => [...desen].flatMap((d, i) => new Array<number>(Number(d)).fill(i % 2 === 0 ? 1 : 0)).join('');

/** Modülleri `olcek` nokta/modül ile bir nokta satırına çizer; siyah `tasma` nokta taşar (yazıcı ve eşik), nokta merkezi örneklenir */
function satir(moduller: number[], olcek: number, tasma = 0, kayma = 0.37): Uint8Array {
  const n = Math.ceil(moduller.length * olcek) + 4;
  const out = new Uint8Array(n);
  for (let x = 0; x < n; x++) {
    const m = (x + 0.5 - kayma) / olcek;
    const sol = (x + 0.5 - kayma - tasma / 2) / olcek;
    const sag = (x + 0.5 - kayma + tasma / 2) / olcek;
    out[x] = moduller[Math.floor(m)] === 1 || moduller[Math.floor(sol)] === 1 || moduller[Math.floor(sag)] === 1 ? 1 : 0;
  }
  return out;
}

describe('standardın tablosu', () => {
  it('107 simge: veri ve START simgeleri 11 modül (çubuk toplamı çift), STOP 13; desenler birbirinden farklı', () => {
    expect(CODE128_DESENLERI).toHaveLength(107);
    for (let v = 0; v < 106; v++) {
      const d = CODE128_DESENLERI[v]!.split('').map(Number);
      expect(d, `değer ${v}`).toHaveLength(6);
      expect(d.reduce((a, b) => a + b, 0), `değer ${v}`).toBe(11);
      expect((d[0]! + d[2]! + d[4]!) % 2, `değer ${v} çubuk eşliği`).toBe(0);
      expect(d.every((x) => x >= 1 && x <= 4)).toBe(true);
    }
    expect(CODE128_DESENLERI[106]).toBe('2331112');
    expect(new Set(CODE128_DESENLERI).size).toBe(107);
  });

  it('bilinen bit dizileri: START A/B/C, STOP, değer 0 ve 99 (standardın tablosundaki gibi)', () => {
    expect(bitler(CODE128_DESENLERI[103]!)).toBe('11010000100');
    expect(bitler(CODE128_DESENLERI[104]!)).toBe('11010010000');
    expect(bitler(CODE128_DESENLERI[105]!)).toBe('11010011100');
    expect(bitler(CODE128_DESENLERI[106]!)).toBe('1100011101011');
    expect(bitler(CODE128_DESENLERI[0]!)).toBe('11011001100');
    expect(bitler(CODE128_DESENLERI[99]!)).toBe('10111011110');
    expect(bitler(CODE128_DESENLERI[100]!)).toBe('10111101110');
  });
});

describe('sağlama simgesi', () => {
  it('B kümesi "PJJ123C": 104 + 48·1 + 42·2 + 42·3 + 17·4 + 18·5 + 19·6 + 35·7 = 879 ≡ 55 (mod 103)', () => {
    expect(code128Simgeleri('PJJ123C')).toEqual([104, 48, 42, 42, 17, 18, 19, 35, 55, 106]);
    expect(code128Saglama([104, 48, 42, 42, 17, 18, 19, 35])).toBe(55);
  });

  it('C kümesi "12345678": 105 + 12·1 + 34·2 + 56·3 + 78·4 = 665 ≡ 47 (mod 103)', () => {
    expect(code128Simgeleri('12345678')).toEqual([105, 12, 34, 56, 78, 47, 106]);
  });

  it('rakam ama tek uzunluk B ile; boş metin ve B kümesinde olmayan karakter hata', () => {
    expect(code128Simgeleri('123')[0]).toBe(104);
    expect(() => code128Simgeleri('')).toThrow();
    expect(() => code128Simgeleri('ş')).toThrow();
    expect(() => code128Simgeleri('a\nb')).toThrow();
  });
});

describe('modüller ve çizim', () => {
  it('22 rakamlı fiş kodu: 10 + 11 × 13 + 13 + 10 = 176 modül; sessiz bölgeler beyaz, START C ile başlar, STOP ile biter', () => {
    const kod = '1123456000070004278969';
    const m = barkodModulleri(kod);
    expect(m).toHaveLength(176);
    expect(m.slice(0, SESSIZ_BOLGE).every((x) => x === 0)).toBe(true);
    expect(m.slice(-SESSIZ_BOLGE).every((x) => x === 0)).toBe(true);
    expect(m.slice(10, 21).join('')).toBe('11010011100');
    expect(m.slice(-23, -10).join('')).toBe('1100011101011');
    const { genislik, cubuklar } = barkodCizimi(kod);
    expect(genislik).toBe(176);
    // Çubuklar modüllerin siyahı: kesişmez, birleşik siyah tek çubuk
    const yeniden = new Array<number>(genislik).fill(0);
    for (const c of cubuklar) for (let i = c.x; i < c.x + c.w; i++) yeniden[i] = 1;
    expect(yeniden).toEqual(m);
    for (let i = 1; i < cubuklar.length; i++) expect(cubuklar[i]!.x).toBeGreaterThan(cubuklar[i - 1]!.x + cubuklar[i - 1]!.w);
  });

  it('çizilen modüller ayrı tablolu çözücüyle okunur: tam sayı olmayan nokta genişliği (58 ve 80 mm), siyahın taşması', () => {
    const metinler = ['1123456000070004278969', '1000000000010000100000', '9999999999999999999999', 'PJJ123C', 'Receipt 42'];
    for (const metin of metinler) {
      for (const olcek of [2.18, 2.33, 3, 3.27, 3.49, 4]) {
        for (const tasma of [0, 0.4, 0.8]) {
          expect(coz.satirCoz(satir(barkodModulleri(metin), olcek, tasma)), `${metin} @${olcek} taşma ${tasma}`).toBe(metin);
        }
      }
    }
  });

  it('bozulan satır okunmaz: bir çubuğun silinmesi ya da iki simgenin yer değiştirmesi sağlamadan ya da desenden döner', () => {
    const m = barkodModulleri('1123456000070004278969');
    const silik = [...m];
    // İkinci veri simgesinin ilk çubuğu beyaz
    silik.fill(0, 32, 34);
    expect(coz.satirCoz(satir(silik, 3.49))).toBeNull();
    // İki veri simgesi yer değiştirir: desenler geçerli, sağlama tutmaz
    const s = code128Simgeleri('1123456000070004278969');
    const takas = [...s.slice(0, 1), s[2]!, s[1]!, ...s.slice(3)];
    const desen = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, ...takas.flatMap((v) => bitler(CODE128_DESENLERI[v]!).split('').map(Number)), 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    expect(coz.satirCoz(satir(desen, 3.49))).toBeNull();
  });
});
