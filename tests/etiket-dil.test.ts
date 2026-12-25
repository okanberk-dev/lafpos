import { describe, expect, it } from 'vitest';
import { baskiOlcusu, NOKTA_203, NOKTA_300, RULO_HAZIR } from '@shared/etiket';
import { etiketCiz } from '@shared/etiket-cizim';
import { DURUM_SORUSU, etiketBaytlari, tsplDurumu, tsplEtiket, tsplHizala, ZPL_BOSALT, ZPL_HATA_SORUSU, ZPL_KIMLIK_SORUSU, zplDurumu, zplEtiket, zplHatalari, zplHizala, zplKimligi } from '@shared/etiket-dil';
import type { Raster } from '@shared/raster';

/** Etiket yazıcısının iki dili (shared/etiket-dil.ts): bayt bayt komutlar ve durum yanıtları */

const metin = (b: Uint8Array) => Buffer.from(b).toString('latin1');
const latin = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));
/** 16 × 2 nokta: ilk nokta ve ikinci satırın son baytı siyah */
const R: Raster = { width: 16, height: 2, bits: Uint8Array.of(0x80, 0x00, 0x0d, 0xff) };
const RULO = RULO_HAZIR['50x30'];
const nokta = NOKTA_203;

describe('etiket', () => {
  it('TSPL: ölçü, aralık, yön, koyuluk, ters çevrilmiş görüntü (0 siyah), kopya', () => {
    const b = tsplEtiket(R, { rulo: RULO, nokta, kopya: 3, koyuluk: 'normal' });
    expect(metin(b)).toBe('SIZE 50 mm,30 mm\r\nGAP 2 mm,0 mm\r\nDIRECTION 1\r\nDENSITY 8\r\nCLS\r\nBITMAP 0,0,2,2,0,\x7f\xff\xf2\x00\r\nPRINT 1,3\r\n');
    expect([...R.bits]).toEqual([0x80, 0x00, 0x0d, 0xff]);
  });

  it('ZPL: başka programdan kalan ayar sıfırlanır; ölçü görüntüden, aralıklı kâğıt, koyuluk, onaltılık görüntü (1 siyah), kopya', () => {
    expect(metin(zplEtiket(R, { rulo: RULO, nokta, kopya: 3, koyuluk: 'normal' }))).toBe('^XA^MUD,200,200^MCY^JZY^JMA^LH0,0^LS0^PON^PMN^LRN^FWN,0^PW16^LL2^MNY^MD0^FO0,0,0^GFA,4,4,2,80000DFF^FS^PQ3^XZ');
  });

  it('koyuluk iki dilde de açıktan koyuya artar; dil seçimi aynı baytları verir', () => {
    const ist = (koyuluk: 'acik' | 'normal' | 'koyu') => ({ rulo: RULO_HAZIR['40x30'], nokta, kopya: 1, koyuluk });
    expect((['acik', 'normal', 'koyu'] as const).map((k) => metin(tsplEtiket(R, ist(k))).match(/DENSITY (\d+)/)![1])).toEqual(['5', '8', '12']);
    expect((['acik', 'normal', 'koyu'] as const).map((k) => metin(zplEtiket(R, ist(k))).match(/\^MD(-?\d+)/)![1])).toEqual(['-6', '0', '6']);
    expect(etiketBaytlari('tspl', R, ist('koyu'))).toEqual(tsplEtiket(R, ist('koyu')));
    expect(etiketBaytlari('zpl', R, ist('koyu'))).toEqual(zplEtiket(R, ist('koyu')));
  });

  it('boyu tutmayan görüntü ve geçersiz kopya yazıcıya gitmez', () => {
    for (const f of [tsplEtiket, zplEtiket]) {
      expect(() => f({ ...R, height: 3 }, { rulo: RULO, nokta, kopya: 1, koyuluk: 'normal' })).toThrow('boyu tutmuyor');
      expect(() => f({ ...R, width: 12 }, { rulo: RULO, nokta, kopya: 1, koyuluk: 'normal' })).toThrow('boyu tutmuyor');
      for (const kopya of [0, 1.5, Number.NaN]) expect(() => f(R, { rulo: RULO, nokta, kopya, koyuluk: 'normal' })).toThrow('en az 1');
    }
  });

  it('hizalama: ölçü ve aralık, sonra boşluğu öğrenme komutu', () => {
    expect(metin(tsplHizala(RULO_HAZIR['58x40']))).toBe('SIZE 58 mm,40 mm\r\nGAP 2 mm,0 mm\r\nGAPDETECT\r\n');
    expect(metin(zplHizala(R, { nokta }))).toBe('^XA^MUD,200,200^MCY^JZY^JMA^LH0,0^LS0^PON^PMN^LRN^FWN,0^PW16^LL2^MNY^XZ~JC');
  });

  it('300 dpi: yalnız ölçü birimi komutu değişir, etikette de hizalamada da', () => {
    const ist = { rulo: RULO, kopya: 1, koyuluk: 'normal' } as const;
    const beklenen = (b: Uint8Array) => metin(b).replace('^MUD,200,200', '^MUD,300,300');
    expect(metin(zplEtiket(R, { ...ist, nokta: NOKTA_300 }))).toBe(beklenen(zplEtiket(R, { ...ist, nokta })));
    expect(metin(zplHizala(R, { nokta: NOKTA_300 }))).toBe(beklenen(zplHizala(R, { nokta })));
  });

  it('ZPL: gerçek etiketin görüntüsü bayttan geri okununca aynısı; kalıcı kayda ve yazıcının kendi ayarına dokunan komut yok', () => {
    for (const [enCok, nokta, olcu] of [[null, NOKTA_203, [480, 320]], [56, NOKTA_203, [448, 320]], [null, NOKTA_300, [704, 472]], [54, NOKTA_300, [632, 472]]] as const) {
      const o = baskiOlcusu({ rulo: '60x40', enCok, nokta });
      const r = etiketCiz({ ad: 'Örnek Havlu', nitelik: 'Beyaz', fiyat: 95_000, eskiFiyat: 125_000, birim: '', barkod: '4006381333931', sku: null, para: { paraBirimi: 'KES', yerel: 'en-KE', kesir: 0 } }, o);
      const b = metin(zplEtiket(r, { ...o, kopya: 2, koyuluk: 'koyu' }));
      const [, en, boy] = b.match(/\^PW(\d+)\^LL(\d+)/)!;
      expect([Number(en), Number(boy)]).toEqual(olcu);
      const [, n, toplam, satir, hex] = b.match(/\^GFA,(\d+),(\d+),(\d+),([0-9A-F]+)\^FS/)!;
      expect([Number(n), Number(toplam), Number(satir)]).toEqual([r.bits.length, r.bits.length, r.width / 8]);
      expect(Buffer.from(hex!, 'hex').equals(Buffer.from(r.bits))).toBe(true);
      for (const komut of [b, metin(zplHizala(r, o))]) {
        expect(komut).not.toMatch(/\^(?:JU|MF|ML|CC|CD|CT|SZ1|JMB|MCN|MM|MT|PR|LT)|~(?!JC)|setvar/i);
        expect(komut.indexOf('^MUD')).toBeLessThan(komut.indexOf('^PW'));
      }
      expect(b).not.toContain('~');
    }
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

  const ZHAZIR = { ...HAZIR, bekleyenIs: 0, kalanEtiket: 0, alinmadi: false, kafaSicak: false };
  it('ZPL: ~HS satırları; eksik ya da bozuk yanıt bilinmiyor', () => {
    const yanit = (a: string, b: string) => latin(`\x02${a}\x03\r\n\x02${b}\x03\r\n\x021234,0\x03\r\n`);
    const [A, B] = ['030,0,0,1245,000,0,0,0,000,0,0,0', '000,0,0,0,0,2,4,0,00000000,1,000'];
    expect(zplDurumu(yanit(A, B))).toEqual(ZHAZIR);
    expect(zplDurumu(yanit('030,1,1,1245,000,0,0,0,000,0,0,0', B))).toEqual({ ...ZHAZIR, kagitYok: true, duraklatildi: true });
    expect(zplDurumu(yanit(A, '000,0,1,1,0,2,4,0,00000000,1,000'))).toEqual({ ...ZHAZIR, kapakAcik: true, seritYok: true });
    expect(zplDurumu(yanit('030,0,0,1245,002,0,0,0,000,0,0,0', B))).toEqual({ ...ZHAZIR, basiyor: true, bekleyenIs: 2 });
    expect(zplDurumu(yanit(A, '000,0,0,0,0,2,4,1,00000003,1,000'))).toEqual({ ...ZHAZIR, basiyor: true, alinmadi: true, kalanEtiket: 3 });
    expect(zplDurumu(yanit(A, '000,0,0,0,0,2,4,0,00000007,1,000'))).toEqual({ ...ZHAZIR, basiyor: true, kalanEtiket: 7 });
    expect(zplDurumu(yanit('030,0,0,1245,000,0,0,0,000,0,0,1', B))).toEqual({ ...ZHAZIR, baskaHata: true, kafaSicak: true });
    for (const bozuk of ['', '\x00', `\x02${A}\x03\r\n`, `\x02${A}\x03\r\n\x02000,0,0`, `\x02a,b\x03\x02${B}\x03`]) expect(zplDurumu(latin(bozuk))).toBeNull();
  });

  it('ZPL: okunmayan alan harf olabilir (baskı kipi "K"); okunan alan sayı değilse yanıt bilinmiyor', () => {
    const [A, B] = ['030,0,0,1245,000,0,0,0,000,0,0,0', '000,0,0,0,0,2,4,0,00000000,1,000'];
    const oku = (a: string, b: string) => zplDurumu(latin(`\x02${a}\x03\r\n\x02${b}\x03\r\n\x021234,0\x03\r\n`));
    const degis = (satir: string, sira: number, deger: string) => satir.split(',').map((x, i) => (i === sira ? deger : x)).join(',');
    expect(oku(A, '000,0,1,0,0,K,4,0,00000000,1,000')).toEqual({ ...ZHAZIR, kapakAcik: true });
    expect(oku('030,1,0,1245,000,0,0,0,000,0,0,0', degis(B, 5, 'K'))).toEqual({ ...ZHAZIR, kagitYok: true });
    for (const deger of ['K', '']) {
      for (const sira of [1, 2, 4, 9, 10, 11]) expect([sira, oku(degis(A, sira, deger), B)]).toEqual([sira, null]);
      for (const sira of [2, 3, 7, 8]) expect([sira, oku(A, degis(B, sira, deger))]).toEqual([sira, null]);
    }
  });

  it('ZPL: ~HQES hata ve uyarıları; eksik yanıt bilinmiyor', () => {
    const yanit = (hata: string, uyari: string) => latin(`\x02\r\n  PRINTER STATUS\r\n   ERRORS:         ${hata}\r\n   WARNINGS:       ${uyari}\r\n\x03`);
    const YOK = '0 00000000 00000000';
    const TEMIZ = { kagitYok: false, seritYok: false, kapakAcik: false, duraklatildi: false, kafaSicak: false, hizalaGerek: false };
    expect(metin(ZPL_HATA_SORUSU)).toBe('~HQES\r\n');
    expect(zplHatalari(yanit(YOK, YOK))).toEqual(TEMIZ);
    expect(zplHatalari(yanit('1 00000000 00000005', YOK))).toEqual({ ...TEMIZ, kagitYok: true, kapakAcik: true });
    expect(zplHatalari(yanit('1 00000000 00010002', YOK))).toEqual({ ...TEMIZ, seritYok: true, duraklatildi: true });
    for (const sicak of ['00000010', '00000020']) expect(zplHatalari(yanit(`1 00000000 ${sicak}`, YOK))).toEqual({ ...TEMIZ, kafaSicak: true });
    expect(zplHatalari(yanit(YOK, '1 00000000 00000001'))).toEqual({ ...TEMIZ, hizalaGerek: true });
    // İkinci sayının bitleri okunur; kafa temizliği uyarısı baskıyı durdurmaz
    expect(zplHatalari(yanit('1 00000001 00000000', '1 00000000 00000002'))).toEqual(TEMIZ);
    for (const bozuk of ['', 'ERRORS: 1 00000000 00000001', 'ERRORS: 1 00000000 0000 WARNINGS: 0 00000000 00000000']) expect(zplHatalari(latin(bozuk))).toBeNull();
  });
});

describe('ZPL belleği ve dikey kaydırma', () => {
  it('silme komutu yalnız ~JA; ^LT0 yalnız istenince', () => {
    expect(metin(ZPL_BOSALT)).toBe('~JA\r\n');
    const b = { rulo: { en: 2, boy: 1 }, nokta: NOKTA_203, kopya: 1, koyuluk: 'normal' } as const;
    for (const v of [zplEtiket(R, b), zplHizala(R, b), zplEtiket(R, { ...b, ustSifir: false })]) expect(metin(v)).not.toContain('^LT');
    for (const v of [zplEtiket(R, { ...b, ustSifir: true }), zplHizala(R, { ...b, ustSifir: true })]) {
      expect(metin(v)).toContain('^LS0^LT0^PON');
      expect(metin(v).match(/\^LT/g)).toHaveLength(1);
    }
  });
});

describe('yazıcının kendini tanıtması', () => {
  it('soru ve yanıt: model ile milimetredeki nokta', () => {
    expect(metin(ZPL_KIMLIK_SORUSU)).toBe('~HI\r\n');
    expect(zplKimligi(latin('\x02ZD421-203dpi,V93.21.26Z,8,8192KB\x03\r\n'))).toEqual({ model: 'ZD421-203dpi', dpm: 8 });
    expect(zplKimligi(latin('\x02GK420d-200dpi,V61.17.17Z,8,2104KB,X\x03'))).toEqual({ model: 'GK420d-200dpi', dpm: 8 });
    expect(zplKimligi(latin('\x02ZT410-300dpi,V75.20.21Z , 12 ,65536KB\x03'))).toEqual({ model: 'ZT410-300dpi', dpm: 12 });
    expect(zplKimligi(latin('\x02110Xi4-600dpi,V53.17.12Z,24,65536KB\x03'))?.dpm).toBe(24);
  });

  it('önceki sorudan kalan yanıtın ardından da okunur; eksik, bozuk ve başka yanıt bilinmiyor', () => {
    expect(zplKimligi(latin('\x021234,0\x03\r\n\x02ZD220-203dpi,V1,8,8192KB\x03\r\n'))).toEqual({ model: 'ZD220-203dpi', dpm: 8 });
    const hs = '\x02030,0,0,1245,000,0,0,0,000,0,0,0\x03\r\n\x02000,0,0,0,0,2,4,0,00000000,1,000\x03\r\n\x021234,0\x03\r\n';
    for (const bozuk of ['', '\x00', 'ZD421-203dpi,V1,8,8192KB', '\x02ZD421-203dpi,V1,8,8192KB', '\x02ZD421-203dpi,V1,9,8192KB\x03', '\x02ZD421-203dpi,V1,,8192KB\x03', '\x02,V1,8,8192KB\x03', '\x02ZD421\x03', hs]) expect(zplKimligi(latin(bozuk)), JSON.stringify(bozuk)).toBeNull();
  });
});
