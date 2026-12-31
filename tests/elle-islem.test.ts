import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { alinacakTutar, type ElleBekleyen, elleTuruUygun, fiseKalanAdet, secimKimin } from '@shared/elle-islem';

/**
 * Cihazda alınıp yazılamayan paranın (K-301) elle işlenmesinde ödeme penceresinin kararları. Uydurma hesap: 245 + 180 + 80 =
 * ₺505; ₺245'lik kalem cihazda ödendi, uyarısı kapatıldı
 */
const elle: ElleBekleyen = { tutar: 24500, kalemler: [{ itemId: 'a', qty: 1 }] };
const adet = (m: Record<string, number>) => (id: string) => m[id] ?? 0;
const bir = (id: string, qty = 1) => ({ itemId: id, qty });

describe('Tutar alanı ve "Tamamı"', () => {
  it('cihazda alınan para beklerken yalnız onu yazar, kalanı değil', () => {
    expect(alinacakTutar({ total: 50500, paid: 0, elle })).toBe(24500);
    // İkinci müşteri 180'ini ödedi: kalan 325, "Başka yoldan aldım: ₺325" denmez
    expect(alinacakTutar({ total: 50500, paid: 18000, elle })).toBe(24500);
    expect(alinacakTutar({ total: 50500, paid: 42500 })).toBe(8000);
    expect(alinacakTutar({ total: 50500, paid: 50500 })).toBe(0);
    // Kalan daha azsa kalan
    expect(alinacakTutar({ total: 50500, paid: 40500, elle })).toBe(10000);
  });
});

describe('Seçilen kalemler kimin', () => {
  const uc = adet({ a: 1, b: 1, c: 1 });

  it('cihazın kalemi elle işlenir, öbür müşterinin kalemi olağan ödemedir, ikisi birden ayrılır', () => {
    expect(secimKimin([bir('a')], 24500, elle, uc)).toBe('cihaz');
    expect(secimKimin([bir('b')], 18000, elle, uc)).toBe('baska');
    expect(secimKimin([bir('b'), bir('c')], 26000, elle, uc)).toBe('baska');
    expect(secimKimin([bir('a'), bir('c')], 32500, elle, uc)).toBe('karisik');
    expect(secimKimin([bir('a')], 24500, undefined, uc)).toBe('baska');
  });

  it('bir kısmı işlenmişse kalemin tutarı bekleyeni aşar: ayrı alınır', () => {
    expect(secimKimin([bir('a')], 24500, { ...elle, tutar: 14500 }, uc)).toBe('karisik');
  });

  it('aynı satırda iki müşterinin malı: önce öbür müşterininki, sonra cihazınki; ikisi birden ayrılır', () => {
    expect(secimKimin([bir('a')], 24500, elle, adet({ a: 2 }))).toBe('baska');
    expect(secimKimin([bir('a')], 24500, elle, adet({ a: 1 }))).toBe('cihaz');
    expect(secimKimin([bir('a', 2)], 49000, elle, adet({ a: 2 }))).toBe('karisik');
  });

  it('cihazın parası açık hesaba yazılmaz; cihaz açık hesap bildirdiyse yazılır. Ödeme penceresi de bu kuralı okur', () => {
    expect([elleTuruUygun('cari', elle), elleTuruUygun('cari', { ...elle, cari: 6000 }), elleTuruUygun('cari', { ...elle, cari: 6000 }, 6001), elleTuruUygun('kart', elle), elleTuruUygun('cari', undefined)]).toEqual([false, true, false, true, false]);
    const pencere = readFileSync(new URL('../src/pages/order/PaymentModal.tsx', import.meta.url), 'utf8');
    expect(pencere).toMatch(/const elleTuruYok = elleIsi && !elleTuruUygun\(/);
    expect(pencere).toMatch(/const valid = [^;]*!elleTuruYok/);
    expect(pencere).toMatch(/key: 'diger'.*\(!elleIsi \|\| elleTuruUygun\(m\.kind, order\.elle\)\)/);
  });

  it('fişe düşen adet', () => {
    expect([fiseKalanAdet(1, 1, 2), fiseKalanAdet(2, 1, 2), fiseKalanAdet(1, 1, 1), fiseKalanAdet(3, 1, 3), fiseKalanAdet(2, 0, 2), fiseKalanAdet(1, 2, 2)]).toEqual([0, 1, 1, 1, 0, 1]);
  });
});
