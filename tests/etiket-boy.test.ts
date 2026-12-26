import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { prepareZXingModule, readBarcodes } from 'zxing-wasm/reader';
import { beforeAll, describe, expect, it } from 'vitest';
import { type BaskiOlcusu, baskiOlcusu, boyYazimi, type Etiket, NOKTA_203, NOKTA_300, RULO_HAZIR, type RuloBoyu, ruloOlcusu } from '@shared/etiket';
import { barkodSorunu, denemeEtiketi, etiketCiz, etiketYerlesimi } from '@shared/etiket-cizim';
import { etiketBaytlari, tsplHizala, zplHizala } from '@shared/etiket-dil';
import type { Raster } from '@shared/raster';

/**
 * Mağazanın kendi yazdığı etiket boyu (shared/etiket.ts `ruloOlcusu`): sınırlar, aralığın köşelerinde yerleşim ve okunan barkod,
 * büyük görüntünün bantları. Hazır dört boyun yazıcıya giden baytları kilitlidir
 */

const KES = { paraBirimi: 'KES', yerel: 'en-KE', kesir: 0 };
const etiket = (x: Partial<Etiket> = {}): Etiket => ({ ad: 'Örnek Çarşaf Takımı', nitelik: 'Kırık Beyaz · 200x220', fiyat: 875_000, eskiFiyat: null, birim: '', barkod: '4006381333931', sku: 'ORN-0123', para: KES, ...x });
const siyahMi = (r: Raster, x: number, y: number) => (r.bits[y * (r.width / 8) + (x >> 3)]! & (0x80 >> (x & 7))) !== 0;
const metin = (b: Uint8Array) => Buffer.from(b).toString('latin1');

/** Aralığın dört köşesi ve tek sayılı bir boy */
const KOSELER: RuloBoyu[] = ['30x25', '30x100', '104x25', '104x100', '73x41'];
const OLCULER = [NOKTA_203, NOKTA_300].flatMap((nokta) => KOSELER.map((rulo) => [`${rulo} ${nokta === NOKTA_300 ? 300 : 203}`, baskiOlcusu({ rulo, enCok: null, nokta })] as const));

beforeAll(() => {
  const wasm = readFileSync(join(__dirname, '..', 'node_modules/zxing-wasm/dist/reader/zxing_reader.wasm'));
  prepareZXingModule({ overrides: { wasmBinary: Uint8Array.from(wasm).buffer } });
});
async function okuyucu(r: Raster): Promise<string[]> {
  const data = new Uint8ClampedArray(r.width * r.height * 4).fill(255);
  for (let y = 0; y < r.height; y++) for (let x = 0; x < r.width; x++) if (siyahMi(r, x, y)) data.fill(0, (y * r.width + x) * 4, (y * r.width + x) * 4 + 3);
  return (await readBarcodes({ data, width: r.width, height: r.height, colorSpace: 'srgb' as const }, { tryHarder: true })).map((b) => b.text);
}

describe('boyun denetimi', () => {
  it('sınırların içindeki tam sayılar ölçüye çevrilir; hazır boylar kendileridir', () => {
    expect(ruloOlcusu('70x50')).toEqual({ en: 70, boy: 50, bosluk: 2 });
    expect(['30x25', '104x100', '30x100', '104x25'].map((b) => ruloOlcusu(b))).toEqual([
      { en: 30, boy: 25, bosluk: 2 },
      { en: 104, boy: 100, bosluk: 2 },
      { en: 30, boy: 100, bosluk: 2 },
      { en: 104, boy: 25, bosluk: 2 },
    ]);
    for (const [ad, olcu] of Object.entries(RULO_HAZIR)) expect(ruloOlcusu(ad)).toEqual(olcu);
  });

  it('boş, ondalık, eksi, aralık dışı ve okunamayan boy yoktur', () => {
    for (const b of ['', 'x', '50x', 'x30', '50', '29x30', '105x30', '50x24', '50x101', '200x50', '7.5x50', '70x50.5', '70,5x50', '-70x50', '70x-50', '070x050', '70 x 50', '70X50', '70x50x', '70x50\n', '1e2x50', 'toString', null, undefined, 70, {}, ['70x50']]) expect(ruloOlcusu(b), JSON.stringify(b)).toBeNull();
  });

  it('okunamayan boyla 50 x 30 çizilir', () => {
    expect(baskiOlcusu({ rulo: '200x50', enCok: null, nokta: NOKTA_203 }).rulo).toEqual(RULO_HAZIR['50x30']);
  });
});

/** Kendi boyu gelmeden önceki sürümün baytları (0.126.0): değişirse hazır boylu mağazanın etiketi değişmiş demektir */
const KILITLI = [
  { '40x30': '895303262f2f84ff', '50x30': 'a5c0eef5f92e95a4', '58x40': 'ae7d1deae57265e8', '60x40': '26dfd4711d202209' },
  { '40x30': '4cdf9b3530c80e40', '50x30': '35260f30e4e83b9e', '58x40': '8f04f7bcec3ee322', '60x40': '15f230725f0e5b5d' },
];
describe('hazır boylar', () => {
  it('yazıcıya giden baytlar kendi boyu gelmeden öncekiyle aynı', () => {
    const ozet = (nokta: BaskiOlcusu['nokta']) =>
      Object.fromEntries(
        (Object.keys(RULO_HAZIR) as RuloBoyu[]).map((rulo) => {
          const o = baskiOlcusu({ rulo, enCok: null, nokta });
          const h = createHash('sha256');
          for (const r of [etiketCiz(etiket(), o), etiketCiz(etiket({ eskiFiyat: 1_250_000 }), o), denemeEtiketi(o, 'Test label')])
            for (const dil of ['tspl', 'zpl'] as const) h.update(etiketBaytlari(dil, r, { ...o, kopya: 3, koyuluk: 'normal' })).update(dil === 'tspl' ? tsplHizala(o.rulo) : zplHizala(r, o));
          return [rulo, h.digest('hex').slice(0, 16)];
        }),
      );
    expect([ozet(NOKTA_203), ozet(NOKTA_300)]).toEqual(KILITLI);
  });
});

describe('aralığın köşeleri', () => {
  const HEPSI = { urun: { sku: true, magaza: true }, indirim: { sku: true, magaza: true, tasarruf: true } };
  const ORNEKLER: Partial<Etiket>[] = [
    {},
    { eskiFiyat: 1_250_000 },
    { ad: 'Çok Uzun Ürün Adı Ğ '.repeat(12), fiyat: 123_456_700, birim: '/ kg' },
    { ad: 'Çok Uzun Ürün Adı Ğ '.repeat(12), fiyat: 123_456_700, eskiFiyat: 234_567_800, birim: '/ kg', nitelik: `${'Kırık Beyaz Çizgili Desenli '.repeat(4)}· 200x220x30 cm` },
    { ad: 'Kupa', nitelik: '', fiyat: 100, eskiFiyat: 987_654_300, barkod: '96385074' },
    { barkod: 'ORN-0123', sku: 'gjpq,(y)', eskiFiyat: 1_250_000 },
    { barkod: 'X'.repeat(60) },
    { barkod: null, eskiFiyat: 1_250_000 },
  ];

  it.each(OLCULER)('%s: parçalar içeride ve ayrı; fiyatlar kesilmeden yazar, sığmayan ve kısalan adıyla söylenir', (_ad, taban) => {
    const [kenar, ara, haneArasi, adArasi] = taban.nokta === NOKTA_300 ? [12, 9, 8, 3] : [8, 6, 5, 2];
    for (const o of [taban, { ...taban, alanlar: HEPSI }])
      for (const x of ORNEKLER) {
        const e = etiket({ magaza: 'Örnek Ev', tasarruf: ['Save KES 3,750', 'Save 3,750'], ...x });
        const y = etiketYerlesimi(e, o);
        const yazi = (tur: string) => y.kutular.filter((k) => k.tur === tur).flatMap((k) => k.yazilar.map((m) => m.metin)).join('').replace(/\s/g, '');
        const hata: string[] = [];
        for (const k of y.kutular) if (k.x < 0 || k.y < kenar! || k.x + k.en > y.en || k.y + k.boy > y.boy - kenar!) hata.push(`${k.tur} etiketin dışında`);
        y.kutular.forEach((a, i) => {
          for (const b of y.kutular.slice(i + 1)) {
            const dikey = Math.max(a.y, b.y) - Math.min(a.y + a.boy, b.y + b.boy);
            const yatay = Math.max(a.x, b.x) - Math.min(a.x + a.en, b.x + b.en);
            const turler = [a.tur, b.tur].sort().join();
            const enAz = turler === 'ad,ad' ? adArasi! : turler === 'barkod,kod' || turler === 'barkod,sku' ? haneArasi! : ara!;
            if (dikey < enAz && yatay < ara!) hata.push(`${a.tur} ile ${b.tur}: ${dikey}`);
          }
        });
        const kes = (k: number) => `KES${(k / 100).toLocaleString('en-KE')}`;
        if (yazi('fiyat') !== `${kes(e.fiyat)}${e.birim}`.replace(/\s/g, '')) hata.push(`fiyat: ${yazi('fiyat')}`);
        if (yazi('eski') !== (e.eskiFiyat ? kes(e.eskiFiyat) : '')) hata.push(`eski fiyat: ${yazi('eski')}`);
        // En kısa fiyat rakamı 2 mm: rafta okunur
        const rakam = (Math.max(...y.kutular.find((k) => k.tur === 'fiyat')!.yazilar.map((m) => m.boy)) * 0.73) / o.nokta;
        if (rakam < 2) hata.push(`fiyatın rakamı ${rakam.toFixed(1)} mm`);
        if ((y.barkod === null) !== (y.barkodNedeni !== null)) hata.push('barkodun nedeni yazmıyor');
        if (barkodSorunu(e.barkod, o) !== y.barkodNedeni) hata.push('satırdaki neden başka');
        if (yazi('nitelik') === '' && e.nitelik && !y.dusen.includes('nitelik')) hata.push('düşen renk ve ebat söylenmiyor');
        if (y.kodKisaldi !== yazi('kod').includes('…')) hata.push('kodun kısaldığı yazmıyor');
        expect(hata, JSON.stringify(x).slice(0, 90)).toEqual([]);
      }
  });

  it.each(OLCULER)('%s: EAN-13 iki etikette de okunur; deneme etiketinin çerçevesi içeride', async (_ad, o) => {
    for (const eskiFiyat of [null, 1_250_000]) expect(await okuyucu(etiketCiz(etiket({ eskiFiyat }), o))).toEqual(['4006381333931']);
    const d = denemeEtiketi(o, 'Test label');
    for (let x = 0; x < d.width; x++) expect(siyahMi(d, x, 0) || siyahMi(d, x, d.height - 1)).toBe(false);
    // 30 mm'de çerçevenin içinde barkodun sessiz alanına yer kalmaz: barkodsuz basılır
    expect(await okuyucu(d)).toEqual(o.rulo.en === 30 ? [] : ['2000000000008']);
  });

  it('56 mm kafalı yazıcıda 104 mm’lik etiket kafanın genişliğinde çizilir', () => {
    const r = etiketCiz(etiket(), baskiOlcusu({ rulo: '104x40', enCok: 56, nokta: NOKTA_203 }));
    expect([r.width, r.height]).toEqual([448, 320]);
  });
});

describe('büyük görüntü', () => {
  /** ZPL etiketinin bantları kâğıda serilir: her satıra kaç kez yazıldığı ve görüntü */
  const ac = (b: Uint8Array) => {
    const m = metin(b);
    const [en, boy] = [Number(/\^PW(\d+)/.exec(m)![1]), Number(/\^LL(\d+)/.exec(m)![1])];
    const bits = new Uint8Array((en / 8) * boy);
    const yazilan = Array<number>(boy).fill(0);
    const bantlar = [...m.matchAll(/\^FO(\d+),(\d+),0\^GFA,(\d+),(\d+),(\d+),([0-9A-F]+)\^FS/g)].map((x) => {
      const [sol, ust, n, toplam, satir] = x.slice(1, 6).map(Number) as [number, number, number, number, number];
      const veri = Buffer.from(x[6]!, 'hex');
      expect([sol, n, toplam, satir]).toEqual([0, veri.length, veri.length, en / 8]);
      bits.set(veri, ust * satir);
      for (let y = 0; y < veri.length / satir; y++) yazilan[ust + y]!++;
      return veri.length;
    });
    return { m, bits, yazilan, bantlar };
  };
  const bas = (r: Raster) => ac(etiketBaytlari('zpl', r, { rulo: { en: 104, boy: 100, bosluk: 2 }, nokta: NOKTA_300, kopya: 3, koyuluk: 'normal' }));

  it('104 x 100, 300 dpi: tek etikette bantlar; satır eksilmez, yinelenmez, birleşince görüntünün aynısı', () => {
    const r = etiketCiz(etiket({ eskiFiyat: 1_250_000 }), baskiOlcusu({ rulo: '104x100', enCok: null, nokta: NOKTA_300 }));
    expect([r.width, r.height, r.bits.length]).toEqual([1224, 1180, 180_540]);
    const { m, bits, yazilan, bantlar } = bas(r);
    expect(bantlar).toEqual([99_909, 80_631]);
    expect(new Set(yazilan)).toEqual(new Set([1]));
    expect(Buffer.from(bits).equals(Buffer.from(r.bits))).toBe(true);
    expect([m.match(/\^XA/g), m.match(/\^XZ/g), m.match(/\^PQ3/g)].map((x) => x?.length)).toEqual([1, 1, 1]);
  });

  it('sınıra dek tek bant, bir satır fazlasında iki', () => {
    const gurultu = (height: number): Raster => ({ width: 1224, height, bits: Uint8Array.from({ length: 153 * height }, (_, i) => (i * 73 + (i >> 8)) & 0xff) });
    for (const [boy, beklenen] of [[653, [99_909]], [654, [99_909, 153]], [1306, [99_909, 99_909]], [1307, [99_909, 99_909, 153]]] as const) {
      const r = gurultu(boy);
      const { bits, yazilan, bantlar } = bas(r);
      expect(bantlar).toEqual(beklenen);
      expect(yazilan.every((n) => n === 1)).toBe(true);
      expect(Buffer.from(bits).equals(Buffer.from(r.bits))).toBe(true);
    }
  });

  it('TSPL aynı boyu mm olarak yazar, görüntü tek parça', () => {
    const o = baskiOlcusu({ rulo: '73x41', enCok: null, nokta: NOKTA_203 });
    const r = etiketCiz(etiket(), o);
    const b = metin(etiketBaytlari('tspl', r, { ...o, kopya: 1, koyuluk: 'normal' }));
    expect(b.startsWith('SIZE 73 mm,41 mm\r\nGAP 2 mm,0 mm\r\n')).toBe(true);
    expect(b).toContain(`BITMAP 0,0,${r.width / 8},${r.height},0,`);
    expect(metin(tsplHizala(o.rulo))).toBe('SIZE 73 mm,41 mm\r\nGAP 2 mm,0 mm\r\nGAPDETECT\r\n');
  });
});

it('iki kutuya yazılan boy: uygunsa saklanacak hâli, değilse yalnız hatalı kutu işaretlenir', () => {
  expect(boyYazimi({ en: ' 70 ', boy: '50' })).toEqual({ rulo: '70x50', hatali: { en: false, boy: false } });
  expect(boyYazimi({ en: '200', boy: '50' })).toEqual({ rulo: null, hatali: { en: true, boy: false } });
  expect(boyYazimi({ en: '70', boy: '5' })).toEqual({ rulo: null, hatali: { en: false, boy: true } });
  expect(boyYazimi({ en: '', boy: '' })).toEqual({ rulo: null, hatali: { en: true, boy: true } });
  expect(boyYazimi({ en: '70,5', boy: '50' }).hatali).toEqual({ en: true, boy: false });
});
