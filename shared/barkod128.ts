/**
 * Code 128 kodlayıcısı (ISO/IEC 15417; KS21, KP-19/4: mağaza fişinin iade kodu, shared/fis-kodu.ts). Dış paket yok: tablo
 * standardın tablosudur, her simge çubuk-boşluk-çubuk-boşluk-çubuk-boşluk genişlikleriyle (modül; toplam 11), STOP 7 öğe
 * (toplam 13). Simge değeri 0–102 veri, 103/104/105 START A/B/C, 106 STOP.
 *
 * - Yalnız rakamdan oluşan çift uzunluktaki metin Code C ile (iki rakam bir simge: fiş kodu 22 rakam → 11 simge), öteki
 *   yazdırılabilir ASCII (32–126) Code B ile. Karışık kipe (C ↔ B geçişi) gerek yok: fiş kodu hep rakamdır.
 * - Sağlama simgesi: (START değeri + Σ konum × değer) mod 103, konum 1'den başlar.
 * - Çizim: `barkodModulleri` modül dizisi (1 = siyah) verir, iki yanda 10 modül sessiz bölge (standardın en azı).
 *
 * Testler: tests/barkod128.test.ts (tablonun değişmezleri, bilinen sağlamalar, kodla-çöz turu); bitmap'ten çözücü test
 * yardımcısıdır (e2e/barkod-coz.mjs), uygulamaya girmez.
 */

/** Standardın tablosu: değer → genişlikler (çubukla başlar) */
export const CODE128_DESENLERI: readonly string[] = [
  '212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312', '132212', '221213',
  '221312', '231212', '112232', '122132', '122231', '113222', '123122', '123221', '223211', '221132',
  '221231', '213212', '223112', '312131', '311222', '321122', '321221', '312212', '322112', '322211',
  '212123', '212321', '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313',
  '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121', '313121', '211331',
  '231131', '213113', '213311', '213131', '311123', '311321', '331121', '312113', '312311', '332111',
  '314111', '221411', '431111', '111224', '111422', '121124', '121421', '141122', '141221', '112214',
  '112412', '122114', '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111',
  '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112', '421211', '212141',
  '214121', '412121', '111143', '111341', '131141', '114113', '114311', '411113', '411311', '113141',
  '114131', '311141', '411131', '211412', '211214', '211232', '2331112',
];

export const START_B = 104;
export const START_C = 105;
export const STOP = 106;
/** İki yandaki sessiz bölge (modül) */
export const SESSIZ_BOLGE = 10;

/** Sağlama simgesi: (START + Σ konum × değer) mod 103 */
export function code128Saglama(simgeler: readonly number[]): number {
  let t = simgeler[0]!;
  for (let i = 1; i < simgeler.length; i++) t += i * simgeler[i]!;
  return t % 103;
}

/**
 * Metnin simge değerleri: START, veri, sağlama, STOP. Rakamdan oluşan çift uzunluktaki metin Code C, öteki Code B.
 * Boş metin ya da Code B'de olmayan karakter hata
 */
export function code128Simgeleri(metin: string): number[] {
  if (!metin) throw new Error('Code 128: boş metin');
  let simgeler: number[];
  if (/^\d+$/.test(metin) && metin.length % 2 === 0) {
    simgeler = [START_C];
    for (let i = 0; i < metin.length; i += 2) simgeler.push(Number(metin.slice(i, i + 2)));
  } else {
    simgeler = [START_B];
    for (const ch of metin) {
      const c = ch.codePointAt(0)!;
      if (c < 32 || c > 126) throw new Error(`Code 128: B kümesinde olmayan karakter (${c})`);
      simgeler.push(c - 32);
    }
  }
  simgeler.push(code128Saglama(simgeler), STOP);
  return simgeler;
}

/** Modül dizisi (1 = siyah, 0 = beyaz), iki yanda `sessiz` modül beyaz */
export function barkodModulleri(metin: string, sessiz = SESSIZ_BOLGE): number[] {
  const out: number[] = new Array<number>(sessiz).fill(0);
  for (const s of code128Simgeleri(metin)) {
    const desen = CODE128_DESENLERI[s]!;
    for (let i = 0; i < desen.length; i++) for (let k = 0; k < Number(desen[i]); k++) out.push(i % 2 === 0 ? 1 : 0);
  }
  for (let i = 0; i < sessiz; i++) out.push(0);
  return out;
}

/** Çizim: toplam genişlik (modül, sessiz bölgeler dahil) ve siyah çubuklar (başladığı modül, genişliği; SVG'nin dikdörtgenleri) */
export function barkodCizimi(metin: string, sessiz = SESSIZ_BOLGE): { genislik: number; cubuklar: { x: number; w: number }[] } {
  const m = barkodModulleri(metin, sessiz);
  const cubuklar: { x: number; w: number }[] = [];
  for (let i = 0; i < m.length; i++) {
    if (m[i] !== 1) continue;
    const son = cubuklar.at(-1);
    if (son && son.x + son.w === i) son.w++;
    else cubuklar.push({ x: i, w: 1 });
  }
  return { genislik: m.length, cubuklar };
}
