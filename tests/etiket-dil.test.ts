import { describe, expect, it } from 'vitest';
import { RULO_HAZIR } from '@shared/etiket';
import { DURUM_SORUSU, etiketBaytlari, tsplDurumu, tsplEtiket, tsplHizala, zplDurumu, zplEtiket, zplHizala } from '@shared/etiket-dil';
import type { Raster } from '@shared/raster';

/** Etiket yazıcısının iki dili (shared/etiket-dil.ts): bayt bayt komutlar ve durum yanıtları */

const metin = (b: Uint8Array) => Buffer.from(b).toString('latin1');
const latin = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));
/** 16 × 2 nokta: ilk nokta ve ikinci satırın son baytı siyah */
const R: Raster = { width: 16, height: 2, bits: Uint8Array.of(0x80, 0x00, 0x0d, 0xff) };
const RULO = RULO_HAZIR['50x30'];

describe('etiket', () => {
  it('TSPL: ölçü, aralık, yön, koyuluk, ters çevrilmiş görüntü (0 siyah), kopya', () => {
    const b = tsplEtiket(R, { rulo: RULO, kopya: 3, koyuluk: 'normal' });
    expect(metin(b)).toBe('SIZE 50 mm,30 mm\r\nGAP 2 mm,0 mm\r\nDIRECTION 1\r\nDENSITY 8\r\nCLS\r\nBITMAP 0,0,2,2,0,\x7f\xff\xf2\x00\r\nPRINT 1,3\r\n');
    expect([...R.bits]).toEqual([0x80, 0x00, 0x0d, 0xff]);
  });

  it('ZPL: ölçü, aralıklı kâğıt, koyuluk, onaltılık görüntü (1 siyah), kopya', () => {
    expect(metin(zplEtiket(R, { rulo: RULO, kopya: 3, koyuluk: 'normal' }))).toBe('^XA^PW400^LL240^MNY^MD0^FO0,0^GFA,4,4,2,80000DFF^FS^PQ3^XZ');
  });

  it('koyuluk iki dilde de açıktan koyuya artar; dil seçimi aynı baytları verir', () => {
    const ist = (koyuluk: 'acik' | 'normal' | 'koyu') => ({ rulo: RULO_HAZIR['40x30'], kopya: 1, koyuluk });
    expect((['acik', 'normal', 'koyu'] as const).map((k) => metin(tsplEtiket(R, ist(k))).match(/DENSITY (\d+)/)![1])).toEqual(['5', '8', '12']);
    expect((['acik', 'normal', 'koyu'] as const).map((k) => metin(zplEtiket(R, ist(k))).match(/\^MD(-?\d+)/)![1])).toEqual(['-6', '0', '6']);
    expect(etiketBaytlari('tspl', R, ist('koyu'))).toEqual(tsplEtiket(R, ist('koyu')));
    expect(etiketBaytlari('zpl', R, ist('koyu'))).toEqual(zplEtiket(R, ist('koyu')));
  });

  it('boyu tutmayan görüntü ve geçersiz kopya yazıcıya gitmez', () => {
    for (const f of [tsplEtiket, zplEtiket]) {
      expect(() => f({ ...R, height: 3 }, { rulo: RULO, kopya: 1, koyuluk: 'normal' })).toThrow('boyu tutmuyor');
      expect(() => f({ ...R, width: 12 }, { rulo: RULO, kopya: 1, koyuluk: 'normal' })).toThrow('boyu tutmuyor');
      for (const kopya of [0, 1.5, Number.NaN]) expect(() => f(R, { rulo: RULO, kopya, koyuluk: 'normal' })).toThrow('en az 1');
    }
  });

  it('hizalama: ölçü ve aralık, sonra boşluğu öğrenme komutu', () => {
    expect(metin(tsplHizala(RULO_HAZIR['58x40']))).toBe('SIZE 58 mm,40 mm\r\nGAP 2 mm,0 mm\r\nGAPDETECT\r\n');
    expect(metin(zplHizala(RULO_HAZIR['58x40']))).toBe('^XA^PW464^LL320^MNY^XZ~JC');
  });
});

describe('durum', () => {
  const HAZIR = { kagitYok: false, kapakAcik: false, seritYok: false, sikisma: false, duraklatildi: false, basiyor: false, baskaHata: false };

  it('soru', () => {
    expect([...DURUM_SORUSU.tspl]).toEqual([0x1b, 0x21, 0x3f]);
    expect(metin(DURUM_SORUSU.zpl)).toBe('~HS\r\n');
  });

  it('TSPL: tek baytın bitleri; başka uzunlukta yanıt bilinmiyor', () => {
    expect(tsplDurumu(Uint8Array.of(0x00))).toEqual(HAZIR);
    expect(tsplDurumu(Uint8Array.of(0x04))).toEqual({ ...HAZIR, kagitYok: true });
    expect(tsplDurumu(Uint8Array.of(0x05))).toEqual({ ...HAZIR, kagitYok: true, kapakAcik: true });
    expect(tsplDurumu(Uint8Array.of(0x0a))).toEqual({ ...HAZIR, sikisma: true, seritYok: true });
    expect(tsplDurumu(Uint8Array.of(0x10))).toEqual({ ...HAZIR, duraklatildi: true });
    expect(tsplDurumu(Uint8Array.of(0x20))).toEqual({ ...HAZIR, basiyor: true });
    expect(tsplDurumu(Uint8Array.of(0x80))).toEqual({ ...HAZIR, baskaHata: true });
    expect([tsplDurumu(new Uint8Array(0)), tsplDurumu(Uint8Array.of(0, 0))]).toEqual([null, null]);
  });

  it('ZPL: ~HS satırları; eksik ya da bozuk yanıt bilinmiyor', () => {
    const yanit = (a: string, b: string) => latin(`\x02${a}\x03\r\n\x02${b}\x03\r\n\x021234,0\x03\r\n`);
    const [A, B] = ['030,0,0,1245,000,0,0,0,000,0,0,0', '000,0,0,0,0,2,4,0,00000000,1,000'];
    expect(zplDurumu(yanit(A, B))).toEqual(HAZIR);
    expect(zplDurumu(yanit('030,1,1,1245,000,0,0,0,000,0,0,0', B))).toEqual({ ...HAZIR, kagitYok: true, duraklatildi: true });
    expect(zplDurumu(yanit(A, '000,0,1,1,0,2,4,0,00000000,1,000'))).toEqual({ ...HAZIR, kapakAcik: true, seritYok: true });
    expect(zplDurumu(yanit('030,0,0,1245,002,0,0,0,000,0,0,0', B))).toEqual({ ...HAZIR, basiyor: true });
    expect(zplDurumu(yanit(A, '000,0,0,0,0,2,4,0,00000007,1,000'))).toEqual({ ...HAZIR, basiyor: true });
    expect(zplDurumu(yanit('030,0,0,1245,000,0,0,0,000,0,0,1', B))).toEqual({ ...HAZIR, baskaHata: true });
    for (const bozuk of ['', '\x00', `\x02${A}\x03\r\n`, `\x02${A}\x03\r\n\x02000,0,0`, `\x02a,b\x03\x02${B}\x03`]) expect(zplDurumu(latin(bozuk))).toBeNull();
  });

  it('ZPL: okunmayan alan harf olabilir (baskı kipi "K"); okunan alan sayı değilse yanıt bilinmiyor', () => {
    const [A, B] = ['030,0,0,1245,000,0,0,0,000,0,0,0', '000,0,0,0,0,2,4,0,00000000,1,000'];
    const oku = (a: string, b: string) => zplDurumu(latin(`\x02${a}\x03\r\n\x02${b}\x03\r\n\x021234,0\x03\r\n`));
    const degis = (satir: string, sira: number, deger: string) => satir.split(',').map((x, i) => (i === sira ? deger : x)).join(',');
    expect(oku(A, '000,0,1,0,0,K,4,0,00000000,1,000')).toEqual({ ...HAZIR, kapakAcik: true });
    expect(oku('030,1,0,1245,000,0,0,0,000,0,0,0', degis(B, 5, 'K'))).toEqual({ ...HAZIR, kagitYok: true });
    for (const deger of ['K', '']) {
      for (const sira of [1, 2, 4, 9, 10, 11]) expect([sira, oku(degis(A, sira, deger), B)]).toEqual([sira, null]);
      for (const sira of [2, 3, 8]) expect([sira, oku(A, degis(B, sira, deger))]).toEqual([sira, null]);
    }
  });
});
