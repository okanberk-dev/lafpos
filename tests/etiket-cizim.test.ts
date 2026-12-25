import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { prepareZXingModule, readBarcodes } from 'zxing-wasm/reader';
import { type BaskiOlcusu, baskiOlcusu, type Etiket, etiketBirimi, etiketTuru, etiketYuzdesi, NOKTA_203, NOKTA_300, RULO_HAZIR, type RuloBoyu, VARSAYILAN_RULO } from '@shared/etiket';
import { etiketMetni, yazilabilir } from '@shared/etiket-barkod';
import { ayarTasiyor, barkodSorunu, CIZIM, denemeEtiketi, type EtiketKutusu, etiketCiz, etiketYerlesimi, rasterAyarla } from '@shared/etiket-cizim';
import { metinCiz, yaziBoyu, yaziEni } from '@shared/etiket-harf';
import { YAZI_KALIN, YAZI_NORMAL } from '@shared/etiket-yazi';
import type { Raster } from '@shared/raster';

/**
 * Rulo etiketin çizimi (shared/etiket-cizim.ts, shared/etiket-harf.ts): her ölçüde kilitli görüntü, üst üste binmeyen
 * parçalar, görüntüden okunan barkod, Türkçe harfler, büyük tutarlar, üstü çizili eski fiyat, kaydırma ve baş aşağı basma.
 * Barkodu iki yoldan okur: gerçek okuyucu (zxing-wasm) etiketin bütün görüntüsünde simgeyi kendisi bulur; satır çözücüler her
 * nokta satırının modülünü ve sessiz alanını denetler, kodlayıcının tablosunu okumaz (Code 128: e2e/barkod-coz.mjs; EAN: aşağıda)
 */

const KES = { paraBirimi: 'KES', yerel: 'en-KE', kesir: 0 };
const TRY = { paraBirimi: 'TRY', yerel: 'tr-TR', kesir: 2 };
const etiket = (x: Partial<Etiket> = {}): Etiket => ({
  ad: 'Örnek Çarşaf Takımı',
  nitelik: 'Kırık Beyaz · 200x220',
  fiyat: 875_000,
  eskiFiyat: null,
  birim: '',
  barkod: '4006381333931',
  sku: null,
  para: KES,
  ...x,
});
const BOYLAR = Object.keys(RULO_HAZIR) as RuloBoyu[];
/** Çizim ölçüsünün adı: "50x30" 203 dpi, "50x30 300" 300 dpi */
type OlcuAdi = RuloBoyu | `${RuloBoyu} 300`;
const BOYLAR_300 = BOYLAR.map((b) => `${b} 300` as const);
const HEPSI: OlcuAdi[] = [...BOYLAR, ...BOYLAR_300];
/** Kafası her boydan geniş yazıcıda çizim ölçüsü */
const OLCU = Object.fromEntries(BOYLAR.flatMap((rulo) => [[rulo, baskiOlcusu({ rulo, enCok: null, nokta: NOKTA_203 })], [`${rulo} 300`, baskiOlcusu({ rulo, enCok: null, nokta: NOKTA_300 })]])) as Record<OlcuAdi, BaskiOlcusu>;
const alcakMi = (boy: OlcuAdi) => OLCU[boy].rulo.boy === 30;

const siyahMi = (r: Raster, x: number, y: number) => (r.bits[y * (r.width / 8) + (x >> 3)]! & (0x80 >> (x & 7))) !== 0;
const satirNoktalari = (r: Raster, y: number) => Array.from({ length: r.width }, (_, x) => (siyahMi(r, x, y) ? 1 : 0));
const say = (r: Raster, k: Pick<EtiketKutusu, 'x' | 'y' | 'en' | 'boy'>) => {
  let n = 0;
  for (let y = k.y; y < k.y + k.boy; y++) for (let x = k.x; x < k.x + k.en; x++) if (siyahMi(r, x, y)) n++;
  return n;
};
const ozet = (r: Raster) => createHash('sha256').update(`${r.width}x${r.height}:`).update(r.bits).digest('hex');
const metinler = (e: Etiket, boy: OlcuAdi, tur: EtiketKutusu['tur']) =>
  etiketYerlesimi(e, OLCU[boy])
    .kutular.filter((k) => k.tur === tur)
    .map((k) => k.yazilar.map((y) => y.metin).join(' '));

/** EAN hanelerinin genişlikleri (GS1; L ve R aynı, G ters sırada) */
const HANE = ['3211', '2221', '2122', '1411', '1132', '1231', '1114', '1312', '1213', '3112'];
const ILK = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];

/** Bir nokta satırındaki EAN-13 ya da EAN-8: koşular tam modül olmalı, kılavuzlar yerinde; `sessiz` iki yandaki boşluk (modül) */
function eanCoz(satir: number[]): { kod: string; modul: number; sessiz: [number, number] } | null {
  const kosular: number[] = [];
  satir.forEach((v, i) => (i && satir[i - 1] === v ? kosular[kosular.length - 1]!++ : kosular.push(1)));
  if (satir[0] !== 0 || satir.at(-1) !== 0 || (kosular.length !== 61 && kosular.length !== 45)) return null;
  const modul = kosular[1]!;
  const w = kosular.map((k) => k / modul);
  const ic = w.slice(1, -1);
  if (!ic.every(Number.isInteger)) return null;
  const yari = kosular.length === 61 ? 6 : 4;
  const govde = ic.join('');
  if (!govde.startsWith('111') || !govde.endsWith('111') || govde.slice(3 + yari * 4, 8 + yari * 4) !== '11111') return null;
  const hane = (s: string): [number, 'L' | 'G'] | null => {
    const l = HANE.indexOf(s);
    if (l >= 0) return [l, 'L'];
    const g = HANE.indexOf([...s].reverse().join(''));
    return g >= 0 ? [g, 'G'] : null;
  };
  const oku = (bas: number) => Array.from({ length: yari }, (_, i) => hane(govde.slice(bas + i * 4, bas + i * 4 + 4)));
  const [sol, sag] = [oku(3), oku(8 + yari * 4)];
  if ([...sol, ...sag].some((h) => h === null) || sag.some((h) => h![1] !== 'L')) return null;
  const dizilis = sol.map((h) => h![1]).join('');
  const ilk = yari === 6 ? ILK.indexOf(dizilis) : dizilis === 'LLLL' ? '' : -1;
  return ilk === -1 ? null : { kod: `${ilk}${[...sol, ...sag].map((h) => h![0]).join('')}`, modul, sessiz: [w[0]!, w.at(-1)!] };
}

let satirCoz: (siyah: ArrayLike<number>) => string | null;
beforeAll(async () => {
  ({ satirCoz } = (await import(/* @vite-ignore */ join(__dirname, '..', 'e2e/barkod-coz.mjs'))) as { satirCoz: typeof satirCoz });
  // Okuyucunun dosyası paketten okunur: testte ağ yok
  const wasm = readFileSync(join(__dirname, '..', 'node_modules/zxing-wasm/dist/reader/zxing_reader.wasm'));
  prepareZXingModule({ overrides: { wasmBinary: Uint8Array.from(wasm).buffer } });
});

/** Etiketin bütün görüntüsü gerçek okuyucuyla: bulunan her barkod "simge kod" olarak (nokta başına bir piksel) */
async function okuyucu(r: Raster): Promise<string[]> {
  const data = new Uint8ClampedArray(r.width * r.height * 4).fill(255);
  for (let y = 0; y < r.height; y++) for (let x = 0; x < r.width; x++) if (siyahMi(r, x, y)) data.fill(0, (y * r.width + x) * 4, (y * r.width + x) * 4 + 3);
  const resim = { data, width: r.width, height: r.height, colorSpace: 'srgb' as const };
  return (await readBarcodes(resim, { tryHarder: true })).map((b) => `${b.format} ${b.text}`);
}

/** Barkod kutusunun bütün satırları (etiketin tam genişliğinde) */
function barkodSatirlari(e: Etiket, boy: OlcuAdi): number[][] {
  const y = etiketYerlesimi(e, OLCU[boy]);
  const k = y.kutular.find((x) => x.tur === 'barkod')!;
  const r = etiketCiz(e, OLCU[boy]);
  return Array.from({ length: k.boy }, (_, i) => satirNoktalari(r, k.y + i));
}

describe('kilitli görüntü', () => {
  const ORNEKLER: Record<string, Etiket> = {
    'KES, düz': etiket(),
    'KES, indirimli': etiket({ ad: 'Işıltılı Gümüş Çay Bardağı', eskiFiyat: 1_250_000 }),
    'TRY, düz, metre': etiket({ ad: 'İğne Oyalı Şal Kumaşı', para: TRY, fiyat: 124_950, birim: '/ m', barkod: 'ORN-0123' }),
    'TRY, indirimli': etiket({ ad: 'İğne Oyalı Şal', para: TRY, fiyat: 124_950, eskiFiyat: 189_990 }),
  };

  it.each(HEPSI)('%s', (boy) => {
    expect(Object.fromEntries(Object.entries(ORNEKLER).map(([ad, e]) => [ad, ozet(etiketCiz(e, OLCU[boy]))]))).toEqual(KILITLI[boy]);
  });

  it('203 dpi: ölçü tam 8 nokta/mm, satır baytı tam', () => {
    expect(BOYLAR.map((b) => etiketCiz(etiket(), OLCU[b])).map((r) => [r.width, r.height, r.bits.length])).toEqual([
      [320, 240, 9600],
      [400, 240, 12000],
      [464, 320, 18560],
      [480, 320, 19200],
    ]);
    expect(VARSAYILAN_RULO).toBe('50x30');
  });

  it('300 dpi: ölçü 11,8 nokta/mm, genişlik 8’in katına iner', () => {
    expect(BOYLAR_300.map((b) => etiketCiz(etiket(), OLCU[b])).map((r) => [r.width, r.height, r.bits.length])).toEqual([
      [472, 354, 20886],
      [584, 354, 25842],
      [680, 472, 40120],
      [704, 472, 41536],
    ]);
  });

  it('çizim ölçüleri iki çözünürlükte (nokta)', () => {
    const olc = (d: typeof NOKTA_203 | typeof NOKTA_300) => {
      const { nokta: _, ...x } = CIZIM[d];
      return x;
    };
    expect(olc(NOKTA_203)).toEqual({ yanKenar: 12, ustKenar: 8, altKenar: 8, satirArasi: 6, haneArasi: 5, ince: 2, rozetYani: 5, cizgi: [2, 3], kalinCizgiYazisi: 28, moduller: [3, 2], adEnAz: 19, kodEnAz: 15, fiyatEnCok: 112, fiyatEnAz: 40, fiyatIkiSatirda: { urun: [60], indirim: [56, 52] } });
    expect(olc(NOKTA_300)).toEqual({ yanKenar: 18, ustKenar: 12, altKenar: 12, satirArasi: 9, haneArasi: 8, ince: 3, rozetYani: 7, cizgi: [3, 4], kalinCizgiYazisi: 41, moduller: [4, 3], adEnAz: 28, kodEnAz: 22, fiyatEnCok: 165, fiyatEnAz: 59, fiyatIkiSatirda: { urun: [89], indirim: [83, 77, 75] } });
  });
});

describe('yerleşim', () => {
  const ADLAR = ['Kupa', 'Örnek Çarşaf Takımı', 'Çok Uzun Ürün Adı Ğ '.repeat(12), 'Ğ'.repeat(90), ''];
  const NITELIKLER = ['', 'Beyaz · 200x220', `${'Kırık Beyaz Çizgili Desenli '.repeat(4)}· 200x220x30 cm`];
  const FIYATLAR = [
    [KES, 95_000, null],
    [KES, 123_456_700, null],
    [KES, 123_456_700, 234_567_800],
    [KES, 100, 987_654_300],
    [TRY, 124_950, 189_990],
    [TRY, 123_456_789, 234_567_890],
  ] as const;
  const KODLAR = ['4006381333931', '96385074', 'ORN-0123', 'gjpq,(y)', 'X'.repeat(60), '4006381333932', null];

  it.each(HEPSI)('%s: parçalar etiketin içinde, birbirine değmez, araları en az 0,7 mm; mürekkep kendi kutusunda', (boy) => {
    /** 1 mm kenar; 0,7 mm satır, 0,6 mm çizgi ve hane, 0,25 mm ad satırı arası */
    const [kenar, ara, haneArasi, adArasi] = OLCU[boy].nokta === NOKTA_300 ? [12, 9, 8, 3] : [8, 6, 5, 2];
    let sayac = 0;
    for (const ad of ADLAR)
      for (const nitelik of NITELIKLER)
        for (const [para, fiyat, eskiFiyat] of FIYATLAR)
          for (const birim of ['', '/ kg'])
            for (const barkod of KODLAR) {
              const e = etiket({ ad, nitelik, para, fiyat, eskiFiyat, birim, barkod });
              const y = etiketYerlesimi(e, OLCU[boy]);
              const kim = JSON.stringify({ boy, ad: ad.slice(0, 12), nitelik: nitelik.slice(0, 8), fiyat, eskiFiyat, birim, barkod });
              const hata: string[] = [];
              for (const k of y.kutular) if (k.x < 0 || k.y < kenar! || k.x + k.en > y.en || k.y + k.boy > y.boy - kenar!) hata.push(`${k.tur} etiketin dışında`);
              y.kutular.forEach((a, i) => {
                for (const b of y.kutular.slice(i + 1)) {
                  const dikey = Math.max(a.y, b.y) - Math.min(a.y + a.boy, b.y + b.boy);
                  const yatay = Math.max(a.x, b.x) - Math.min(a.x + a.en, b.x + b.en);
                  const enAz = a.tur === 'ad' && b.tur === 'ad' ? adArasi! : [a.tur, b.tur].sort().join() === 'barkod,kod' ? haneArasi! : ara!;
                  if (dikey < enAz && yatay < ara!) hata.push(`${a.tur} ile ${b.tur}: ${dikey}`);
                }
              });
              for (const tur of ['fiyat', ...(eskiFiyat ? ['eski'] : [])]) if (!y.kutular.some((k) => k.tur === tur)) hata.push(`${tur} yok`);
              const kod = y.kutular.find((k) => k.tur === 'kod');
              if (y.kodKisaldi !== (kod?.yazilar[0]!.metin.includes('…') ?? false)) hata.push('kodun kısaldığı yazmıyor');
              if ((y.barkod === null) !== (y.barkodNedeni !== null)) hata.push('barkodun nedeni yazmıyor');
              expect(hata, kim).toEqual([]);
              sayac++;
            }
    expect(sayac).toBe(ADLAR.length * NITELIKLER.length * FIYATLAR.length * 2 * KODLAR.length);

    // Mürekkep: her siyah nokta bir kutunun içinde (harfin yuvarlanması yatayda bir nokta), her kutuda mürekkep var
    for (const ad of ADLAR.slice(1, 4))
      for (const [para, fiyat, eskiFiyat] of FIYATLAR) {
        const e = etiket({ ad, para, fiyat, eskiFiyat, birim: '/ kg', nitelik: 'Çağla · ğüşıöç', barkod: 'gjpq,(y)' });
        const y = etiketYerlesimi(e, OLCU[boy]);
        const r = etiketCiz(e, OLCU[boy]);
        for (const k of y.kutular) expect(say(r, k), k.tur).toBeGreaterThan(20);
        let disarida = 0;
        for (let j = 0; j < r.height; j++)
          for (let i = 0; i < r.width; i++) if (siyahMi(r, i, j) && !y.kutular.some((k) => i >= k.x - 1 && i <= k.x + k.en && j >= k.y && j < k.y + k.boy)) disarida++;
        expect(disarida).toBe(0);
      }
  });

  it.each([['50x30', 6], ['50x30 300', 9]] as const)('%s indirimli etikette fiyatın virgül kuyruğu çizgilerin üstünde kalır: arada en az %i boş satır', (boy, bos) => {
    for (const fiyat of [875_000, 123_456_700]) {
      const e = etiket({ fiyat, eskiFiyat: 234_567_800 });
      const r = etiketCiz(e, OLCU[boy]);
      const bar = etiketYerlesimi(e, OLCU[boy]).kutular.find((k) => k.tur === 'barkod')!;
      for (let y = bar.y - bos; y < bar.y; y++) expect(satirNoktalari(r, y).includes(1)).toBe(false);
    }
  });

  it('tek satıra sığmayan ad ikinci satıra iner, renk ve eski fiyat varken de; iki satıra da sığmayan ortasından kısalır ve söylenir', () => {
    const ad = 'Pamuklu Nevresim Takımı Çift Kişilik Çizgili';
    for (const x of [{}, { nitelik: '' }, { nitelik: '', eskiFiyat: 900_000 }]) {
      const satirlar = metinler(etiket({ ad, ...x }), '40x30', 'ad');
      expect([satirlar.length, satirlar.join(' ')]).toEqual([2, ad]);
    }
    expect(metinler(etiket({ ad: `${ad} Lacivert` }), '60x40', 'ad').join(' ')).toBe(`${ad} Lacivert`);
    const uzun = `${`${ad} `.repeat(3)}Tek`;
    expect(metinler(etiket({ ad: uzun }), '40x30', 'ad').join(' ')).toMatch(/^Pamuklu.*….*Tek$/);
    expect(etiketYerlesimi(etiket({ ad: uzun }), OLCU['40x30']).kisaldi).toBe(true);
    expect(etiketYerlesimi(etiket(), OLCU['40x30']).kisaldi).toBe(false);
    expect(metinler(etiket({ ad: '  Kupa\n mavi ' }), '50x30', 'ad')).toEqual(['Kupa mavi']);
  });

  /** Etiketteki ad tam mı, düşen parça var mı; satış fiyatının yazı boyu (em, nokta) */
  const adVeFiyat = (e: Etiket, boy: OlcuAdi) => {
    const y = etiketYerlesimi(e, OLCU[boy]);
    return { ad: metinler(e, boy, 'ad').join(' '), kisaldi: y.kisaldi, dusen: y.dusen, em: Math.max(...y.kutular.find((k) => k.tur === 'fiyat')!.yazilar.map((x) => x.boy)) };
  };

  it.each(['40x30', '40x30 300'] as const)('35 harfli ad %s etikette tam yazar: yedi haneli fiyatta, beş ve altı haneli metre fiyatında; aksanlı, büyük harfli ve kuyruklu renkte, iki etikette de', (boy) => {
    for (const ad of ['Satin Stripe Duvet Cover Set Queen5', 'Örgü Desenli Çift Kişilik Battaniye', 'Quilted Playful Jungle Baby Gym Rug', 'Örgü Pike Takımı Çift Kişilik Çizgi', 'Quilted Jungle 2li İpek Çarşaf Örgü'])
      for (const nitelik of ['Beyaz', 'White', 'Beyaz · 200x220', 'White · 200x220', 'Çağla · 70x140', 'Grey · 200x220'])
        for (const [fiyat, birim] of [[1_104_200, ''], [110_499_200, ''], [1_104_200, '/ m'], [11_004_200, '/ m']] as const)
          for (const eskiFiyat of [null, Math.round(fiyat * 1.2)]) {
            expect(ad).toHaveLength(35);
            const y = adVeFiyat(etiket({ ad, nitelik, fiyat, birim, eskiFiyat }), boy);
            expect([y.ad, y.kisaldi, y.dusen], `${ad} ${nitelik} ${fiyat} ${birim} ${eskiFiyat}`).toEqual([ad, false, []]);
          }
  });

  it.each([['40x30', 52, 56], ['40x30 300', 75, 83]] as const)('%s: ad ancak fiyat 7 mm altına inince sığıyorsa fiyat en az %i nokta yazıya dek küçülür; ona da sığmayan ad kısalır ve fiyat büyük kalır', (boy, enAz, esik) => {
    const x = { fiyat: 1_104_200, eskiFiyat: 1_299_000, nitelik: 'White · 200x220' };
    const sigan = adVeFiyat(etiket({ ...x, ad: 'Quilted Jungle 2li İpek Çarşaf Örgü' }), boy);
    expect([sigan.kisaldi, sigan.em >= enAz && sigan.em < esik], String(sigan.em)).toEqual([false, true]);
    const uzun = adVeFiyat(etiket({ ...x, ad: 'Quilted Jungle 2li İpek Çarşaf Örgü Çift Kişilik Takım Büyük Boy' }), boy);
    expect([uzun.kisaldi, uzun.em >= esik]).toEqual([true, true]);
  });

  it.each([['50x30', 56, 26], ['50x30 300', 83, 39]] as const)('iki satır fiyatı küçültüyorsa ad kısalmaz, yazısı küçülür: %s indirim etiketinde 35 ile 41 harf arası adlar tam, fiyat eşiğin üstünde', (boy, esik, adBoyu) => {
    const ADLAR_UZUN = ['Embroidered Cotton Duvet Cover Set King', 'Quilted Waterproof Mattress Protector Jug', 'Çiğdem Desenli Çift Kişilik Nevresim Ağ', 'HEAVY WAFFLE BATH TOWEL SET QUEEN Ş'];
    for (const ad of ADLAR_UZUN)
      for (const nitelik of ['White · 200x220', 'Grey · 200x220', 'Çağla · 70x140'])
        for (const [fiyat, eskiFiyat] of [[110_499_200, 130_000_000], [1_104_200, 1_299_000]] as const) {
          const y = adVeFiyat(etiket({ ad, nitelik, fiyat, eskiFiyat }), boy);
          expect([y.ad, y.kisaldi, y.dusen], `${ad} ${nitelik} ${fiyat}`).toEqual([ad, false, []]);
          expect(y.em).toBeGreaterThanOrEqual(esik);
        }
    // Yer varken yazı küçülmez: aynı ad ürün etiketinde iki satırda ve en büyük boyunda
    const adYazilari = (eskiFiyat: number | null) =>
      etiketYerlesimi(etiket({ ad: ADLAR_UZUN[0]!, nitelik: 'White · 200x220', fiyat: 1_104_200, eskiFiyat }), OLCU[boy])
        .kutular.filter((k) => k.tur === 'ad')
        .map((k) => k.yazilar[0]!.boy);
    expect(adYazilari(null)).toEqual([adBoyu, adBoyu]);
    expect(adYazilari(1_299_000)[0]).toBeLessThan(adBoyu);
  });

  it('adın ikinci satırı satış fiyatını eşiğin altına indirmez: iki satırda rakam en az 5,4 mm (indirimde 5,1) ya da ene sığan kadar', () => {
    for (const boy of HEPSI)
      for (const nitelik of ['', 'Beyaz · 200x220'])
        for (const eskiFiyat of [null, 1_299_000])
          for (const n of [1, 2, 4]) {
            const ad = 'Pamuklu Nevresim Takımı Çift Kişilik '.repeat(n).trim();
            const e = etiket({ ad, nitelik, fiyat: 1_104_200, eskiFiyat });
            const em = (x: Etiket) => Math.max(...etiketYerlesimi(x, OLCU[boy]).kutular.find((k) => k.tur === 'fiyat')!.yazilar.map((y) => y.boy));
            if (metinler(e, boy, 'ad').length === 2) expect(em(e), `${boy} ${n} ${eskiFiyat}`).toBeGreaterThanOrEqual(Math.min(OLCU[boy].nokta === NOKTA_300 ? (eskiFiyat ? 83 : 89) : eskiFiyat ? 56 : 60, em({ ...e, ad: '', nitelik: '', eskiFiyat: null })));
          }
  });

  it('indirim etiketinin çizgileri 30 mm ruloda 5 mm, satış fiyatı büyük; 40 mm ruloda ürün etiketindeki boyda', () => {
    const olc = (boy: OlcuAdi, eskiFiyat: number | null) => {
      const y = etiketYerlesimi(etiket({ ad: 'Satin Stripe Duvet Cover Set Queen5', nitelik: 'White · 200x220', fiyat: 1_104_200, eskiFiyat }), OLCU[boy]);
      return [y.kutular.find((k) => k.tur === 'barkod')!.boy, Math.round(Math.max(...y.kutular.find((k) => k.tur === 'fiyat')!.yazilar.map((x) => x.boy)) * 0.73) / 8];
    };
    expect(olc('50x30', null)).toEqual([52, 8.125]);
    expect(olc('50x30', 1_299_000)).toEqual([40, 7.5]);
    expect(olc('40x30', 1_299_000)[0]).toBe(40);
    for (const boy of ['58x40', '60x40', '58x40 300', '60x40 300'] as const) expect(olc(boy, 1_299_000)[0]).toBe(olc(boy, null)[0]);
    // 300 dpi: 6,5 ve 5 mm çizgi
    expect([olc('50x30 300', null)[0], olc('50x30 300', 1_299_000)[0], olc('40x30 300', 1_299_000)[0]]).toEqual([77, 59, 59]);
  });

  it('büyük tutar kısalmaz: para birimi küçük, sayı büyük, üçü aynı tabanda; birim fiyatın yanında', () => {
    for (const boy of HEPSI) {
      expect(metinler(etiket({ fiyat: 987_654_300, birim: etiketBirimi('metre') }), boy, 'fiyat')).toEqual(['KES 9,876,543 / m']);
      expect(metinler(etiket({ fiyat: 1_234_567_890, para: TRY }), boy, 'fiyat')).toEqual(['₺ 12.345.678,90']);
      const [simge, sayi, birim] = etiketYerlesimi(etiket({ fiyat: 987_654_300, birim: '/ kg' }), OLCU[boy]).kutular.find((k) => k.tur === 'fiyat')!.yazilar;
      expect(new Set([simge!.y, sayi!.y, birim!.y]).size).toBe(1);
      expect(Math.abs(simge!.boy / sayi!.boy - 0.45)).toBeLessThan(0.02);
      expect(sayi!.boy).toBeGreaterThanOrEqual(38);
    }
    expect([etiketBirimi('adet'), etiketBirimi('kg'), etiketBirimi(null)]).toEqual(['', '/ kg', '']);
  });

  it('barkodsuz üründe kod yazıyla, o da yoksa yalnız ad ve fiyat; çizilemeyen barkod yazıyla ve nedeniyle', () => {
    const turler = (e: Etiket) => etiketYerlesimi(e, OLCU['50x30']).kutular.map((k) => k.tur).sort();
    expect(metinler(etiket({ barkod: null, sku: 'ORN-42' }), '50x30', 'kod')).toEqual(['ORN-42']);
    expect(turler(etiket({ barkod: null, nitelik: '' }))).toEqual(['ad', 'fiyat']);
    expect(metinler(etiket({ barkod: '4006381333932', sku: 'ORN-42' }), '50x30', 'kod')).toEqual(['4006381333932']);
    const neden = (barkod: string | null, boy: OlcuAdi = '50x30') => etiketYerlesimi(etiket({ barkod }), OLCU[boy]).barkodNedeni;
    expect([neden(null), neden('4006381333932'), neden('ŞAL-1'), neden('X'.repeat(30)), neden('4006381333931')]).toEqual(['yok', 'saglama', 'karakter', 'uzun', null]);
    expect([neden('ORNEK-ABCDEFGH', '40x30'), neden('ORNEK-ABCDEFGH', '60x40')]).toEqual(['uzun', null]);
  });

  it.each(HEPSI)('%s: uzun kod önce küçülür, yine sığmazsa ortasından kısalır ve söylenir; yalnız sonu farklı iki kod karışmaz', (boy) => {
    const yer = (x: Partial<Etiket>) => etiketYerlesimi(etiket(x), OLCU[boy]);
    const kodYazisi = (x: Partial<Etiket>) => yer(x).kutular.find((k) => k.tur === 'kod')!.yazilar[0]!;
    const tamBoy = kodYazisi({ barkod: null, sku: 'ORN-42' }).boy;
    const [a, b] = ['ORNEK-URUN-CIFT-KISILIK-LACIVERT-200X220', 'ORNEK-URUN-CIFT-KISILIK-LACIVERT-160X220'];
    // Barkodsuz ürünün kodu da, çizgileri sığmayan barkod da aynı satırdadır
    for (const alan of [(k: string) => ({ barkod: null, sku: k }), (k: string) => ({ barkod: k })]) {
      expect(ozet(etiketCiz(etiket(alan(a)), OLCU[boy]))).not.toBe(ozet(etiketCiz(etiket(alan(b)), OLCU[boy])));
      const orta = 'ORNEK-CIFT-LACIVERT-200X220';
      expect([kodYazisi(alan(orta)).metin, yer(alan(orta)).kodKisaldi]).toEqual([orta, false]);
      const uzun = `${'ORNEK-'.repeat(9)}200X220`;
      expect(kodYazisi(alan(uzun)).metin).toMatch(/^ORNEK-ORNEK.*….*-200X220$/);
      expect(kodYazisi(alan(uzun)).boy).toBeLessThan(tamBoy);
      expect(kodYazisi(alan(uzun)).boy).toBeGreaterThanOrEqual(1.8 * OLCU[boy].nokta);
      expect([yer(alan(uzun)).kodKisaldi, yer(alan(uzun)).kisaldi]).toEqual([true, false]);
    }
    expect([kodYazisi({}).boy, yer({}).kodKisaldi, yer({ barkod: null }).kodKisaldi]).toEqual([tamBoy, false, false]);
  });
});

describe('barkod görüntüden okunur', () => {
  const MODUL: Record<OlcuAdi, number> = { '40x30': 2, '50x30': 3, '58x40': 3, '60x40': 3, '40x30 300': 4, '50x30 300': 4, '58x40 300': 4, '60x40 300': 4 };

  it.each(HEPSI)('%s: EAN-13, UPC-A ve EAN-8 bütün satırlarda; modül tam nokta, sessiz alan yeter', (boy) => {
    // On ilk hanenin on ayrı dizilişi
    const ean13 = ['4006381333931', '2000000000015', '0012345678905', '1234567890128', '3012345678902', '5901234123457', '6001234567899', '7612345678900', '8690000000012', '9780201379624'];
    for (const kod of ean13) {
      const satirlar = barkodSatirlari(etiket({ barkod: kod, eskiFiyat: 950_000 }), boy);
      expect(satirlar.length).toBeGreaterThanOrEqual(40);
      for (const s of satirlar) {
        const c = eanCoz(s);
        expect([c?.kod, c?.modul]).toEqual([kod, MODUL[boy]]);
        expect([c!.sessiz[0] >= 11, c!.sessiz[1] >= 7]).toEqual([true, true]);
      }
    }
    // UPC-A başına sıfır eklenmiş EAN-13 olarak okunur (kasada denktir)
    expect(eanCoz(barkodSatirlari(etiket({ barkod: '036000291452' }), boy)[9]!)?.kod).toBe('0036000291452');
    expect(eanCoz(barkodSatirlari(etiket({ barkod: '96385074' }), boy)[9]!)).toMatchObject({ kod: '96385074', modul: OLCU[boy].nokta === NOKTA_300 ? 4 : 3 });
  });

  it.each(HEPSI)('%s: Code 128 (harfli, rakamlı, karışık)', (boy) => {
    for (const kod of ['ORN-0123', '12345', '1234567890', 'A1b2C3', 'ab~!#1', 'AB-123456']) {
      const okunan = barkodSatirlari(etiket({ barkod: kod }), boy).map((s) => satirCoz(s));
      expect([...new Set(okunan)]).toEqual([kod]);
    }
  });

  it.each(HEPSI)('%s: gerçek okuyucu bütün etikette tek barkod bulur ve kodu okur; düz, indirimli, dik, baş aşağı ve kaydırılmış', async (boy) => {
    // UPC-A'yı okuyucu başına sıfır eklenmiş EAN-13 olarak da verebilir (kasada denktir)
    const kodlar: [string, RegExp][] = [
      ['4006381333931', /^EAN-?13 4006381333931$/],
      ['036000291452', /^(UPC-?A 0?|EAN-?13 0)036000291452$/],
      ['96385074', /^EAN-?8 96385074$/],
      ['ORN-0123', /^Code ?128 ORN-0123$/],
      ['1234567890', /^Code ?128 1234567890$/],
    ];
    for (const [barkod, beklenen] of kodlar)
      for (const eskiFiyat of [null, 1_250_000])
        for (const [ters, sag, asagi] of [[false, 0, 0], [true, 0, 0], [false, 0.5, -0.5], [true, -0.5, 0.5]] as const) {
          const okunan = await okuyucu(rasterAyarla(etiketCiz(etiket({ barkod, eskiFiyat }), OLCU[boy]), { sag, asagi, ters }, OLCU[boy]));
          expect(okunan, `${barkod} ${eskiFiyat} ${ters} ${sag}`).toEqual([expect.stringMatching(beklenen)]);
        }
    // Çizilmeyen barkodun etiketinde okuyucunun bulacağı bir şey yok
    for (const barkod of ['4006381333932', null]) expect(await okuyucu(etiketCiz(etiket({ barkod }), OLCU[boy]))).toEqual([]);
  });

  it('baş aşağı etikette barkod sağdan sola aynı koddur', () => {
    const e = etiket();
    const r = rasterAyarla(etiketCiz(e, OLCU['50x30']), { sag: 0, asagi: 0, ters: true }, OLCU['50x30']);
    const bar = etiketYerlesimi(e, OLCU['50x30']).kutular.find((k) => k.tur === 'barkod')!;
    expect(eanCoz(satirNoktalari(r, r.height - 1 - bar.y - 4).reverse())?.kod).toBe('4006381333931');
  });
});

describe('indirim', () => {
  it('yüzde panelin A4 etiketindekiyle aynı: panelin kendi örnekleri (lafmaliyet tests/magaza-etiket.test.ts)', () => {
    expect(etiketYuzdesi(1_500_00, 1_250_00), '16,67 → 16').toBe(16);
    expect(etiketYuzdesi(1_000_00, 700_00)).toBe(30);
    expect(etiketYuzdesi(1_000_00, 700_01), '29,999 → 29').toBe(29);
    expect(etiketYuzdesi(3_00, 2_00)).toBe(33);
    expect(etiketYuzdesi(100_00, 1)).toBe(99);
    expect(etiketYuzdesi(1_000_00, 990_00)).toBe(1);
    expect(etiketYuzdesi(1_000_00, 990_01)).toBeNull();
    // Tam sayıya denk gelen yüzde kesirden dolayı bir eksik yazmaz
    for (let y = 1; y < 100; y++) expect(etiketYuzdesi(1_999_00, 1_999_00 - 1_999 * y)).toBe(y);
    expect(etiketYuzdesi(2_147_483_647, 1)).toBe(99);
    // Fiyat, yüzdenin şubenin adımına yuvarlanmışı: etiket indirimin kendi yüzdesini yazar
    expect(etiketYuzdesi(12_990_00, 11_042_00, 100), '11.041,50 → 11.042 KES').toBe(15);
    expect(etiketYuzdesi(990_00, 842_00, 100), '841,50 → 842 KES').toBe(15);
    expect(etiketYuzdesi(129_90, 110_42), '110,415 → 110,42 TRY').toBe(15);
    expect(etiketYuzdesi(12_990_00, 11_042_01, 100), 'yuvarlanmış fiyat değil').toBe(14);
    expect(etiketYuzdesi(12_990_00, 11_043_00, 100), 'bir şilin fazlası').toBe(14);
    // Ucuz üründe yuvarlama yüzdeyi değiştirir: gerçek yüzde yazar
    expect(etiketYuzdesi(30_00, 26_00, 100), '%15 → 25,5 → 26 KES').toBe(13);
    expect(etiketYuzdesi(10_00, 9_00, 100)).toBe(10);
    expect(etiketYuzdesi(3_00, 2_00, 100)).toBe(33);
    // Panelin toplu indirimi fiyatı şubenin adımına yarım yukarı yuvarlar: etiket verilen yüzdeyi yazar
    for (const adim of [100, 1])
      for (let y = 1; y < 100; y++) for (const liste of [200_00, 1_333_00, 4_990_00, 12_990_00, 1_234_567_00]) expect(etiketYuzdesi(liste, Math.floor((liste * (100 - y) + 50 * adim) / (100 * adim)) * adim, adim), `${liste} %${y} adım ${adim}`).toBe(y);
  });

  it('etiketteki yüzde şubenin para adımıyla: kuruşsuz KES ve kuruşlu TRY; %1 altı rozetsiz', () => {
    expect(metinler(etiket({ fiyat: 1_104_200, eskiFiyat: 1_299_000 }), '50x30', 'rozet')).toEqual(['-15%']);
    expect(metinler(etiket({ fiyat: 11_042, eskiFiyat: 12_990, para: TRY }), '50x30', 'rozet')).toEqual(['-15%']);
    expect(metinler(etiket({ fiyat: 1_104_200, eskiFiyat: 1_299_000, para: TRY }), '50x30', 'rozet')).toEqual(['-14%']);
    expect(metinler(etiket({ fiyat: 99_500, eskiFiyat: 100_000 }), '50x30', 'rozet')).toEqual([]);
  });

  it('etiketin türü eski fiyattan: yalnız satış fiyatından büyükse indirim etiketi', () => {
    expect([null, 800_000, 875_000, 875_001].map((eskiFiyat) => etiketTuru(etiket({ eskiFiyat })))).toEqual(['urun', 'urun', 'urun', 'indirim']);
  });

  it.each(HEPSI)('%s: eski fiyatın üstünde boydan boya çizgi, yanında siyah zeminde beyaz yüzde', (boy) => {
    const e = etiket({ eskiFiyat: 1_250_000 });
    const y = etiketYerlesimi(e, OLCU[boy]);
    const r = etiketCiz(e, OLCU[boy]);
    expect(metinler(e, boy, 'eski')).toEqual(['KES 12,500']);
    expect(metinler(e, boy, 'rozet')).toEqual(['-30%']);
    const eski = y.kutular.find((k) => k.tur === 'eski')!;
    const cizgi = Array.from({ length: eski.boy }, (_, i) => eski.y + i).filter((j) => satirNoktalari(r, j).slice(eski.x, eski.x + eski.en).every((v) => v === 1));
    expect(cizgi).toHaveLength((alcakMi(boy) ? 2 : 3) + (OLCU[boy].nokta === NOKTA_300 ? 1 : 0));
    // Çizgi rakam boyunun ortasındadır
    const taban = eski.y + eski.yazilar[0]!.y;
    expect(Math.abs(taban - cizgi[1]! - eski.yazilar[0]!.boy * 0.365)).toBeLessThan(2);
    const rozet = y.kutular.find((k) => k.tur === 'rozet')!;
    const dolu = say(r, rozet) / (rozet.en * rozet.boy);
    expect(dolu).toBeGreaterThan(0.6);
    expect(dolu).toBeLessThan(0.95);
    for (let i = rozet.x; i < rozet.x + rozet.en; i++) expect(siyahMi(r, i, rozet.y)).toBe(true);
  });

  it('eski fiyat satış fiyatından büyük değilse etiket düz etiketin aynısı; %1 altında çizili fiyat var, rozet yok', () => {
    for (const eskiFiyat of [875_000, 800_000]) expect(ozet(etiketCiz(etiket({ eskiFiyat }), OLCU['50x30']))).toBe(ozet(etiketCiz(etiket(), OLCU['50x30'])));
    const e = etiket({ eskiFiyat: 875_100 });
    expect([metinler(e, '50x30', 'eski'), metinler(e, '50x30', 'rozet')]).toEqual([['KES 8,751'], []]);
  });

  it('yer daralınca önce rozet, sonra renk ve ebat düşer; fiyat ve barkod kalır', () => {
    const e = etiket({ eskiFiyat: 1_250_000 });
    const dar = etiketYerlesimi({ ...e, barkod: '96385074' }, { rulo: { en: 27, boy: 30, bosluk: 2 }, enCok: null, nokta: NOKTA_203 });
    expect([dar.dusen, dar.barkodNedeni]).toEqual([['rozet'], null]);
    const basik = etiketYerlesimi(e, { rulo: { en: 50, boy: 24, bosluk: 2 }, enCok: null, nokta: NOKTA_203 });
    expect(basik.dusen).toEqual(['nitelik']);
    expect(basik.kutular.map((k) => k.tur).sort()).toEqual(['ad', 'barkod', 'eski', 'fiyat', 'kod', 'rozet']);
    for (const b of HEPSI) expect(etiketYerlesimi(e, OLCU[b]).dusen).toEqual([]);
  });
});

describe('yazı', () => {
  const ciz = (metin: string, kalin = false, boy = 40): Raster => {
    const r: Raster = { width: 64, height: 64, bits: new Uint8Array(8 * 64) };
    metinCiz(r, metin, 8, 48, boy, kalin);
    return r;
  };

  it('yazılabilen her karakterin iki ağırlıkta da harfi var; her harf olduğu gibi yazılır', () => {
    const [normal, kalin] = [YAZI_NORMAL, YAZI_KALIN].map((l) => l.map((x) => String.fromCodePoint(Number.parseInt(x, 16))));
    expect(normal).toEqual(kalin);
    expect(normal).toHaveLength(331);
    const harfler = new Set(normal);
    const harfsiz = Array.from({ length: 0xffff }, (_, k) => String.fromCharCode(k)).filter((c) => ![...etiketMetni(c)].every((x) => harfler.has(x)));
    expect(harfsiz).toEqual([]);
    expect(normal!.filter((c) => !yazilabilir(c) || etiketMetni(c) !== c)).toEqual([]);
  });

  it('Türkçe harfler noktası, kuyruğu ve şapkasıyla çizilir: noktasız ve "?" olandan farklı', () => {
    const sayisi = (r: Raster) => say(r, { x: 0, y: 0, en: 64, boy: 64 });
    for (const kalin of [false, true])
      for (const [harf, sade] of [['ğ', 'g'], ['ü', 'u'], ['ş', 's'], ['ö', 'o'], ['ç', 'c'], ['Ğ', 'G'], ['Ü', 'U'], ['Ş', 'S'], ['Ö', 'O'], ['Ç', 'C'], ['İ', 'I'], ['i', 'ı']]) {
        expect([harf, sayisi(ciz(harf!, kalin)) - sayisi(ciz(sade!, kalin)) > 15]).toEqual([harf, true]);
        expect(ozet(ciz(harf!, kalin))).not.toBe(ozet(ciz('?', kalin)));
      }
  });

  it('nokta nokta: "i" iki noktalık gövde ve ayrı nokta, "O"nun içi boş', () => {
    const satirlar = (metin: string, boy: number, en: number, ust: number) => {
      const r: Raster = { width: 24, height: 24, bits: new Uint8Array(3 * 24) };
      metinCiz(r, metin, 0, ust, boy, true);
      return Array.from({ length: ust }, (_, j) => satirNoktalari(r, j).slice(0, en).map((v) => (v ? '#' : '.')).join(''));
    };
    expect(satirlar('i', 16, 4, 13)).toEqual(['....', '.##.', '.##.', '....', ...new Array<string>(9).fill('.##.')]);
    expect(satirlar('O', 20, 16, 15)).toEqual([
      '......####......',
      '....########....',
      '...##########...',
      '..###.....###...',
      '..##.......###..',
      '.###.......###..',
      '.###........##..',
      '.###........##..',
      '.###........##..',
      '.###........##..',
      '.###.......###..',
      '..###......###..',
      '..####...####...',
      '...#########....',
      '.....######.....',
    ]);
  });

  it('ölçü: genişlik harflerin toplamı, boy mürekkebi kapsar', () => {
    expect([yaziEni('', true, 20), yaziEni('0', false, 2048), yaziEni('00', false, 2048), yaziEni('ğ', true, 2048)]).toEqual([0, 1292, 2584, 1281]);
    expect(yaziBoyu('0', false, 100)).toEqual({ ust: 74, alt: 1 });
    expect(yaziBoyu('İ', true, 100).ust).toBeGreaterThan(90);
    expect(yaziBoyu('ş', true, 100).alt).toBeGreaterThan(15);
    // Fiyatın ayrılan kuyruğu (0,21 em) virgülünkinden kısa değil
    expect(yaziBoyu('1,234.567 /', true, 100).alt).toBeLessThanOrEqual(21);
  });
});

describe('yazıcının ayarı', () => {
  const D203 = { nokta: NOKTA_203 };
  const nokta = (x: number, y: number): Raster => {
    const r: Raster = { width: 32, height: 24, bits: new Uint8Array(4 * 24) };
    r.bits[y * 4 + (x >> 3)] = 0x80 >> (x & 7);
    return r;
  };
  const yerler = (r: Raster) => Array.from({ length: 24 }, (_, y) => y).flatMap((y) => satirNoktalari(r, y).flatMap((v, x) => (v ? [`${x},${y}`] : [])));

  it('kaydırma 0,5 mm = 4 nokta, taşan kesilir; ayar yoksa görüntü aynı nesne', () => {
    const r = nokta(3, 5);
    expect(rasterAyarla(r, { sag: 0, asagi: 0, ters: false }, D203)).toBe(r);
    expect(yerler(rasterAyarla(r, { sag: 0.5, asagi: 2, ters: false }, D203))).toEqual(['7,21']);
    expect(yerler(rasterAyarla(r, { sag: -0.5, asagi: 0, ters: false }, D203))).toEqual([]);
    expect(yerler(r)).toEqual(['3,5']);
    // 300 dpi: 0,5 mm 6, 1 mm 12 nokta
    expect(yerler(rasterAyarla(r, { sag: 0.5, asagi: 1, ters: false }, { nokta: NOKTA_300 }))).toEqual(['9,17']);
  });

  it('baş aşağı: 180 derece; kaydırma çevirmeden sonra, kâğıda göre', () => {
    const r = nokta(3, 5);
    expect(yerler(rasterAyarla(r, { sag: 0, asagi: 0, ters: true }, D203))).toEqual(['28,18']);
    expect(yerler(rasterAyarla(r, { sag: -0.5, asagi: 0.5, ters: true }, D203))).toEqual(['24,22']);
    const e = etiketCiz(etiket(), OLCU['50x30']);
    const iki = rasterAyarla(rasterAyarla(e, { sag: 0, asagi: 0, ters: true }, D203), { sag: 0, asagi: 0, ters: true }, D203);
    expect(ozet(iki)).toBe(ozet(e));
  });

  it.each(HEPSI)('%s: kaydırma yazıyı ya da çizgiyi etiketin dışına taşırsa söylenir; 1 mm her yöne sığar, 2 mm yukarı ve aşağı kesilir', (boy) => {
    const tumu = (r: Raster) => say(r, { x: 0, y: 0, en: r.width, boy: r.height });
    const adimlar = Array.from({ length: 9 }, (_, i) => -2 + i * 0.5);
    for (const e of [etiket({ fiyat: 987_654_300, birim: '/ kg' }), etiket({ eskiFiyat: 1_250_000 })]) {
      const r = etiketCiz(e, OLCU[boy]);
      for (const ters of [false, true]) {
        for (const [sag, asagi] of [...adimlar.map((a) => [a, 0]), ...adimlar.map((a) => [0, a]), [2, 2], [-2, -2]] as [number, number][]) {
          const a = { sag, asagi, ters };
          expect([a, ayarTasiyor(r, a, OLCU[boy])]).toEqual([a, tumu(rasterAyarla(r, a, OLCU[boy])) < tumu(r)]);
          if (Math.abs(sag) <= 1 && Math.abs(asagi) <= 1) expect([a, ayarTasiyor(r, a, OLCU[boy])]).toEqual([a, false]);
          if (Math.abs(asagi) === 2) expect([a, ayarTasiyor(r, a, OLCU[boy])]).toEqual([a, true]);
        }
      }
    }
  });
});

/** Etiketin görüntüsü bilerek değişince güncellenir: önce yeni görüntüye bakılır */
const KILITLI: Record<OlcuAdi, Record<string, string>> = {
  '40x30': {
    'KES, düz': 'e8de36f1099b0872543a8928c2cf4ed07e9be530e1bdd59ad7b6eb8b5d63be2d',
    'KES, indirimli': '397556674d982950e21683ed2428197a8707276968692f9f0f75fe791e591c13',
    'TRY, düz, metre': 'a9ac11f40b92cca9acb340137adc5ea7c200928027efeceed87ef7e61b11fb32',
    'TRY, indirimli': 'e3e2754a8282d0fa17e55bdef6b3231ccb49d39a2305ab094a81e1416d390426',
  },
  '50x30': {
    'KES, düz': 'ceb7a29981337d5258f266df0200707b8e93ae6555a7e7ca70466c56d5bd4239',
    'KES, indirimli': '2c7ebf5b7e39a383c93b313ff3b9d7eef6e3b45f087aaefa28914d723a4d0201',
    'TRY, düz, metre': '8bb57b62b8a58f0d40a6b12ff60afbfaf57b2bea0273eaa925bc5265b1c95670',
    'TRY, indirimli': '89e7ccab90b133a16a90c4b9da71f0a8608373bd1d5267bc81384fa87827d85e',
  },
  '58x40': {
    'KES, düz': 'bfe3c1e295f4bad955eabec88d098eca7096d133d7dce31aed0a79a80bedb797',
    'KES, indirimli': 'af35c680898e4aff08619ea43cb5a1e012899da04f3b87ed9ee3943a4eada49c',
    'TRY, düz, metre': '4a310fdeff2220c2ffbe292a525e4d72874ad14d5c8f89c5d63f56e2b8cccf77',
    'TRY, indirimli': '0609efe63ecb757f75b2d904de1139569f8dbcbca09ae930320632bed11eb39b',
  },
  '60x40': {
    'KES, düz': 'bfe02b7551d406c54b7eaeacc65b2ce1477faf1c5c798f9ae094312d05a031ea',
    'KES, indirimli': 'ef1287847db196842f089f461c5382e750cdb826ba1588a01a8433521ed59263',
    'TRY, düz, metre': 'a82b0b6063f0db3de468d60d9fd4590e0c9e3a109e8dcf3b56972dc0bf37146f',
    'TRY, indirimli': '3ddbf8e9284e8c922334457f78e16cf078dea0d9a4be02e597738f783e23a0da',
  },
  '40x30 300': {
    'KES, düz': '635f5df0bf3f270933ff6c85a7700a5799cacf99382f3b6fce10cc58ea3efac3',
    'KES, indirimli': '9678f4c0e67a6d9b08bbd36fee3ed5cbb9ec357106165534d3edcf742847d71b',
    'TRY, düz, metre': 'df4974e5ea4023054c13ee643092caddeae20d30ddefc45f53a3de759f999f5e',
    'TRY, indirimli': '36a8024962ba1bcab407f383a7ec47e40fd698fc800035fff10a57863a705b05',
  },
  '50x30 300': {
    'KES, düz': '8be815ecd4cf88bf5ce35490e5c299818bd0126060ad8f89e2e492a4335f8924',
    'KES, indirimli': '53c94d13be56abdfe392b684030e273cea8d12dfe83a85bda41c9bf098cbbc61',
    'TRY, düz, metre': '8d65be510a4792eb4a814ed305a96eee93199dc6bf5121f6db5aa7b728427d79',
    'TRY, indirimli': '2773e4e0e7adbd9cdce117f0db7c8dcaeecea59687c09154e072fed1edf63935',
  },
  '58x40 300': {
    'KES, düz': '8fa4b2dd36bc0d8f317ce9f15ca47c667c3e7d0466fa87fc0eeedd95312ee2ad',
    'KES, indirimli': 'f8b7cbdf4f6310030395e4792cd4fca8e4ddb79367a5ef4ee452b40c042227b2',
    'TRY, düz, metre': '3b5feabb22e8d16450151405410b29a90c83fc5c2b886e1e2c72e82bb1e76a8e',
    'TRY, indirimli': 'ae6c3c4d8ba929c63adca2a0dd6b45f8d398fc2c553977bd1a6fe934b6d3b157',
  },
  '60x40 300': {
    'KES, düz': '6704f8e90d8fd34f5a3b4eb374b11b97a20e1026964b790392d0517e91f4dd8b',
    'KES, indirimli': '76729035b5171707859ca2653091ad0029b8952c06fc3c187f3ac0a8ceef3606',
    'TRY, düz, metre': 'ca852459e885a395515ca8840be4246f25dad9dbfb92b43150616798362c7a42',
    'TRY, indirimli': '73ead4db5b805f07c54157f8a611ae9fd8ce998fd488f4432d877df7516957e9',
  },
};

describe('deneme etiketi ve satırdaki barkod uyarısı', () => {
  it.each(Object.entries(OLCU))('%s: deneme etiketinin çerçevesi içeride, barkodu okunur', async (_ad, olcu) => {
    const r = denemeEtiketi(olcu, 'Test label');
    for (let x = 0; x < r.width; x++) expect(siyahMi(r, x, 0) || siyahMi(r, x, r.height - 1)).toBe(false);
    expect([7, 8, 10, 11, 12, 15, 16].filter((y) => siyahMi(r, r.width >> 1, y))).toEqual(olcu.nokta === NOKTA_300 ? [12, 15] : [8, 10]);
    expect(await okuyucu(r)).toEqual(['EAN13 2000000000008']);
  });

  it('satırdaki neden çizimin nedeniyle aynı', () => {
    for (const olcu of Object.values(OLCU))
      for (const barkod of [null, '6001234500012', '6001234500013', 'PIL-WHT-5070', 'COK-UZUN-BIR-STOK-KODU-2026-A', 'şüphe'])
        expect(barkodSorunu(barkod, olcu), `${olcu.rulo.en} ${barkod}`).toBe(etiketYerlesimi({ ad: 'A', nitelik: '', fiyat: 100, eskiFiyat: null, birim: '', barkod, sku: null, para: KES }, olcu).barkodNedeni ?? null);
  });
});

describe('baskı kafasından geniş rulo', () => {
  it('etiket kafanın genişliğinde çizilir: 60 x 40, 56 mm kafada 448 x 320; dar ruloda bir şey değişmez', () => {
    const r = etiketCiz(etiket(), { rulo: RULO_HAZIR['60x40'], enCok: 56, nokta: NOKTA_203 });
    expect([r.width, r.height]).toEqual([448, 320]);
    expect(etiketCiz(etiket(), { rulo: RULO_HAZIR['58x40'], enCok: 56, nokta: NOKTA_203 }).width).toBe(448);
    for (const boy of ['40x30', '50x30'] as const) expect(ozet(etiketCiz(etiket(), { rulo: RULO_HAZIR[boy], enCok: 56, nokta: NOKTA_203 }))).toBe(ozet(etiketCiz(etiket(), OLCU[boy])));
    expect(etiketCiz(etiket(), { rulo: RULO_HAZIR['50x30'], enCok: 48, nokta: NOKTA_203 }).width).toBe(384);
  });

  it('300 dpi, 54 mm kafa: 60 x 40 ve 58 x 40 632 x 472 çizilir', () => {
    for (const rulo of ['60x40', '58x40'] as const) {
      const r = etiketCiz(etiket(), baskiOlcusu({ rulo, enCok: 54, nokta: NOKTA_300 }));
      expect([r.width, r.height]).toEqual([632, 472]);
    }
  });

  it('dar çizilen etikette her parça içeride, barkod okunur; deneme etiketi rulonun boyunu yazar', async () => {
    for (const [enCok, nokta] of [[48, NOKTA_203], [56, NOKTA_203], [48, NOKTA_300], [54, NOKTA_300]] as const)
      for (const rulo of Object.values(RULO_HAZIR)) {
        const o = { rulo, enCok, nokta };
        const y = etiketYerlesimi(etiket(), o);
        for (const k of y.kutular) expect(k.x >= 0 && k.x + k.en <= y.en, `${rulo.en} ${enCok} ${k.tur}`).toBe(true);
        expect(await okuyucu(etiketCiz(etiket(), o))).toHaveLength(1);
        const d = denemeEtiketi(o, 'Test label');
        expect(d.width).toBe(Math.floor((Math.min(rulo.en, enCok) * nokta) / 8) * 8);
        expect(await okuyucu(d)).toEqual(['EAN13 2000000000008']);
      }
  });
});
