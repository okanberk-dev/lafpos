import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { farkYuzde, KIYAS_EN_COK_GUN, kiyasAraligi, kiyasKesimi, kiyasUzun } from '@shared/rapor-kiyas';

/**
 * Raporlar › Karşılaştır: kıyas döneminin tarihleri, "aynı saate kadar" kesimi ve fark yüzdesi tek yerde
 * (shared/rapor-kiyas.ts). Bugün 26 Aralık 2026 cumartesi
 */
const BUGUN = '2026-12-26';
const gun = (d: string) => ({ from: d, to: d });
const aralik = (r: { from: string; to: string }, mod: 'hafta' | 'onceki' | 'yil', bugun = BUGUN) => {
  const k = kiyasAraligi(r, mod, bugun);
  return `${k.from} ${k.to}`;
};

describe('kıyas dönemi', () => {
  it('geçen haftanın aynı günü: bütün haftalar kadar geri, dönemle çakışmaz', () => {
    expect(aralik(gun(BUGUN), 'hafta')).toBe('2026-12-19 2026-12-19');
    expect(aralik({ from: '2026-12-21', to: BUGUN }, 'hafta')).toBe('2026-12-14 2026-12-19');
    // 26 gün: 4 hafta geri (aynı haftanın günleri)
    expect(aralik({ from: '2026-12-01', to: BUGUN }, 'hafta')).toBe('2026-11-03 2026-11-28');
  });

  it('önceki dönem: tek günde dün, haftada geçen hafta, ayda önceki ayın aynı günleri, öbüründe hemen önceki eş uzunluk', () => {
    expect(aralik(gun(BUGUN), 'onceki')).toBe('2026-12-25 2026-12-25');
    expect(aralik(gun('2026-12-01'), 'onceki')).toBe('2026-11-30 2026-11-30');
    expect(aralik({ from: '2026-12-21', to: BUGUN }, 'onceki')).toBe('2026-12-14 2026-12-19');
    expect(aralik({ from: '2026-12-01', to: BUGUN }, 'onceki')).toBe('2026-11-01 2026-11-26');
    expect(aralik({ from: '2026-12-08', to: '2026-12-17' }, 'onceki')).toBe('2026-11-28 2026-12-07');
    // Mart'ın 31 günü Şubat'ın tamamıyla
    expect(aralik({ from: '2026-03-01', to: '2026-03-31' }, 'onceki')).toBe('2026-02-01 2026-02-28');
  });

  it('geçen yıl: aynı takvim günleri; 29 Şubat 28 Şubat ile, uzun dönemde dışarıdan gün eklenmez', () => {
    expect(aralik(gun(BUGUN), 'yil')).toBe('2025-12-26 2025-12-26');
    expect(aralik(gun('2028-02-29'), 'yil', '2028-06-01')).toBe('2027-02-28 2027-02-28');
    expect(aralik({ from: '2028-02-01', to: '2028-02-29' }, 'yil', '2028-06-01')).toBe('2027-02-01 2027-02-28');
    expect(aralik({ from: '2028-02-29', to: '2028-03-05' }, 'yil', '2028-06-01')).toBe('2027-03-01 2027-03-05');
    expect(aralik({ from: '2029-02-01', to: '2029-02-28' }, 'yil', '2029-06-01')).toBe('2028-02-01 2028-02-28');
  });

  it('bugünden sonrası boştur: ileriye uzanan dönem bugüne kadar sayılır', () => {
    expect(aralik({ from: '2026-12-21', to: '2026-12-31' }, 'hafta')).toBe('2026-12-14 2026-12-19');
  });
});

describe('en uzun dönem', () => {
  it('92 gün kıyaslanır, 93 gün kıyaslanmaz; ekran ve sunucu aynı kuraldan', () => {
    expect(KIYAS_EN_COK_GUN).toBe(92);
    expect(kiyasUzun({ from: '2026-08-11', to: '2026-11-10' })).toBe(false);
    expect(kiyasUzun({ from: '2026-08-10', to: '2026-11-10' })).toBe(true);
    for (const p of ['src/pages/reports/ReportsPage.tsx', 'server/routes/reports.ts']) expect(readFileSync(join(__dirname, '..', p), 'utf8'), p).toContain('kiyasUzun(');
  });
});

describe('aynı saate kadar kesim', () => {
  const an = (s: string) => Date.parse(`${s}+03:00`);
  it('bugünü içeren dönemde kıyas gününün aynı saati; gece yarısından sonra da iş günü', () => {
    const simdi = an('2026-12-26T14:20:00');
    expect(kiyasKesimi(gun(BUGUN), 'hafta', BUGUN, simdi)).toBe(an('2026-12-19T14:20:00'));
    expect(kiyasKesimi(gun(BUGUN), 'yil', BUGUN, simdi)).toBe(an('2025-12-26T14:20:00'));
    // 27'si 01:30: iş günü hâlâ 26'sı, kıyas 20'si 01:30'a kadar (takvim günüyle 19'unun gecesi kaybolurdu)
    expect(kiyasKesimi(gun(BUGUN), 'hafta', BUGUN, an('2026-12-27T01:30:00'))).toBe(an('2026-12-20T01:30:00'));
  });

  it('biten dönemde kesim yok; karşılığı olmayan son günde de (30 Mart, Şubat 28 çeker)', () => {
    expect(kiyasKesimi(gun('2026-12-25'), 'hafta', BUGUN, an('2026-12-26T14:20:00'))).toBeNull();
    expect(kiyasKesimi({ from: '2026-03-01', to: '2026-03-30' }, 'onceki', '2026-03-30', an('2026-03-30T14:00:00'))).toBeNull();
    expect(kiyasKesimi(gun('2028-02-29'), 'yil', '2028-02-29', an('2028-02-29T14:00:00'))).toBe(an('2027-02-28T14:00:00'));
  });
});

describe('fark yüzdesi', () => {
  it('bir ondalık, tek yuvarlama; kıyas sıfırsa yüzde yok, sonsuz yok', () => {
    expect(farkYuzde(1125, 1000)).toBe(12.5);
    expect(farkYuzde(2, 3)).toBe(-33.3);
    expect(farkYuzde(0, 500)).toBe(-100);
    expect(farkYuzde(500, 0)).toBeNull();
    expect(farkYuzde(0, 0)).toBeNull();
    expect(Object.is(farkYuzde(99_999_999, 100_000_000), 0)).toBe(true);
  });

  it('ekran yüzdeyi kendisi hesaplamaz: sunucu ve istemci aynı fonksiyondan', () => {
    const oku = (p: string) => readFileSync(join(__dirname, '..', p), 'utf8');
    for (const p of ['src/pages/reports/ReportsPage.tsx', 'server/services/reports.ts']) {
      expect(oku(p), p).toContain('farkYuzde');
      expect(oku(p), p).not.toMatch(/\(cur - prev\) \/ prev/);
    }
  });

  it('kıyas canlı olaylarla yenilenmez: rapor sorguları canlı yenileme listesinde yok, kıyas en sık 5 dakikada bir', () => {
    const oku = (p: string) => readFileSync(join(__dirname, '..', p), 'utf8');
    expect(oku('src/lib/live.ts')).not.toContain("'reports'");
    expect(oku('src/pages/reports/ReportsPage.tsx')).toMatch(/KIYAS_TAZE_MS = 5 \* 60_000/);
  });
});
