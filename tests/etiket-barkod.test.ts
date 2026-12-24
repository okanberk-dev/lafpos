import { describe, expect, it } from 'vitest';
import {
  type BarkodCizimi,
  etiketBarkodu,
  etiketMetni,
  gs1SaglamaHanesi,
  gs1Tutar,
  kisalt,
  nitelikKisalt,
  ortadanKisalt,
  satirlaraBol,
  yazilabilir,
} from '@shared/etiket-barkod';

/**
 * Etiketin barkodu ve metin yardımcıları (shared/etiket-barkod.ts): panelin A4 etiketiyle aynı kurallar. Çizilen barkodun
 * görüntüden okunması tests/etiket-cizim.test.ts'te
 */

const en = (m: string) => [...m].length;

describe('simge seçimi', () => {
  it('EAN-13, UPC-A ve EAN-8 kendi simgesiyle, başka kod Code 128', () => {
    expect(['4006381333931', '2000000000015', '036000291452', '96385074'].map((k) => etiketBarkodu(k).simge)).toEqual(['ean_13', 'ean_13', 'upc_a', 'ean_8']);
    for (const k of ['MC-0123', '12345', '1234567890', '10614141000415', 'A.B/C+1']) expect([k, etiketBarkodu(k).simge]).toEqual([k, 'code_128']);
  });

  it('sağlaması tutmayan 8, 12 ve 13 hane, barkoda yazılamayan karakter ve boş kod çizilmez', () => {
    for (const k of ['4006381333932', '036000291453', '96385070']) expect([k, etiketBarkodu(k)]).toEqual([k, { simge: null, neden: 'saglama' }]);
    for (const k of ['ŞAL-1', 'MC 01', ']C1ABC', 'A\tB']) expect([k, etiketBarkodu(k)]).toEqual([k, { simge: null, neden: 'karakter' }]);
    for (const k of [null, undefined, '']) expect(etiketBarkodu(k)).toEqual({ simge: null, neden: 'yok' });
  });

  it('EAN-8 sağlaması tutmayan ama UPC-E olan 8 hane Code 128 olur (dört genişletme kuralı)', () => {
    // UPC-E son veri hanesi 1, 3, 4 ve 7; sağlama genişletilmiş UPC-A'nınkidir
    const upcA = ['04210000526', '01230000045', '01234000005', '01234500007'];
    const upcE = ['0425261', '0123453', '0123454', '0123457'].map((g, i) => `${g}${gs1SaglamaHanesi(upcA[i]!)}`);
    expect(upcE[0]).toBe('04252614');
    for (const k of upcE) expect([k, etiketBarkodu(k).simge]).toEqual([k, gs1Tutar(k) ? 'ean_8' : 'code_128']);
    expect(upcE.some((k) => !gs1Tutar(k))).toBe(true);
  });

  it('modül sayısı ve sessiz alan standardın ölçüsünde; Code 128 rakam dizilerini çift çift kısaltır', () => {
    const c = (k: string) => etiketBarkodu(k) as BarkodCizimi;
    expect([c('4006381333931').moduller.length, c('4006381333931').sessiz]).toEqual([95, [11, 7]]);
    expect([c('96385074').moduller.length, c('96385074').sessiz]).toEqual([67, [7, 7]]);
    // START, 5 çift, sağlama, STOP: 7 × 11 + 13
    expect(c('1234567890').moduller).toHaveLength(90);
    // START B, 3 harf, C'ye geçiş, 3 çift, sağlama, STOP
    expect(c('AB-123456').moduller).toHaveLength(9 * 11 + 13);
    for (const k of ['4006381333931', '96385074', 'MC-0123']) expect(c(k).moduller).toMatch(/^1[01]*1$/);
  });
});

describe('metin', () => {
  it('Türkçe harf olduğu gibi, ayrık yazılmış harf birleşik, yazı tipinde olmayan "?"', () => {
    expect(etiketMetni('ĞÜŞİÖÇ ğüşıöç ₺')).toBe('ĞÜŞİÖÇ ğüşıöç ₺');
    expect(etiketMetni('s\u0327al\u2033')).toBe('şal"');
    expect(etiketMetni('Kupa 😀')).toBe('Kupa ?');
    expect([yazilabilir('Şal · 200x220'), yazilabilir('Kupa 😀')]).toEqual([true, false]);
  });

  it('ad satırlara bölünür, sığmayan ortasından kısalır', () => {
    expect(satirlaraBol('Duvet Cover Set', 11, 2, en)).toEqual(['Duvet Cover', 'Set']);
    expect(satirlaraBol('İĞNE oyalı ŞAL takımı', 10, 2, en)).toEqual(['İĞNE oyalı', 'ŞAL takımı']);
    expect(satirlaraBol('aaaa bbbb cccc dddd eeee', 9, 2, en)).toEqual(['aaaa bbbb', 'cccc…eeee']);
    expect(satirlaraBol('abcdefghij', 4, 3, en)).toEqual(['abcd', 'efgh', 'ij']);
    expect(satirlaraBol('', 4, 3, en)).toEqual([]);
    expect(ortadanKisalt('abcdefghij', 5, en)).toBe('ab…ij');
    expect(kisalt('Kırık Beyaz', 7, en)).toBe('Kırık…');
  });

  it('uzun nitelikte önce en uzun değer kısalır, ebat bütün kalır', () => {
    expect(nitelikKisalt('Mavi · 200x220', 14, en)).toBe('Mavi · 200x220');
    expect(nitelikKisalt('Kırık Beyaz · 200x220', 17, en)).toBe('Kırık… · 200x220');
    expect(en(nitelikKisalt('aaaaaaaa · bbbbbbbb · cccccccc · dddddddd', 12, en))).toBeLessThanOrEqual(12);
  });
});
