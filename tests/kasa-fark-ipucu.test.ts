import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { tr } from '@shared/dil';
import type { PaymentMethodDTO, ZSummary } from '@shared/types';
import { FARK_IPUCU_ESIK, farkIpuclari } from '../src/lib/cashCount';

/**
 * Gün sonunda farkın olası nedeni (sahibin isteği, 7 Aralık 2026: "kasayı kapatırken açık az çıksın"). Fark hesabı
 * değişmez; fark günün bilinen bir tutarıyla aynıysa kasiyer nedenini ve yolunu kapanıştan önce görür.
 */
const methods = [
  { id: 'nakit', name: 'Nakit', kind: 'nakit', zField: 'cash' },
  { id: 'kart', name: 'Kredi kartı', kind: 'kart', zField: 'card' },
  { id: 'sodexo', name: 'Sodexo', kind: 'yemek', zField: 'meal_card' },
  { id: 'cari', name: 'Açık hesap', kind: 'cari', zField: 'other' },
] as unknown as PaymentMethodDTO[];

const pay = (methodId: string, zField: string, amount: number, tips = 0) => ({ methodId, name: methods.find((m) => m.id === methodId)!.name, zField, channel: null, count: 1, amount, tips });
const summary = (payments: ReturnType<typeof pay>[]) => ({ payments, expectedCash: 0 }) as unknown as ZSummary;

describe('farkın olası nedeni', () => {
  const s = summary([pay('nakit', 'cash', 100_000, 2_000), pay('kart', 'card', 250_000, 5_000), pay('sodexo', 'meal_card', 40_000), pay('cari', 'other', 30_000, 1_000)]);

  it('fark yoksa, ₺1 altındaysa, sayım ya da özet yoksa (kör sayım) ipucu yok', () => {
    expect(farkIpuclari(0, s, methods, {})).toEqual([]);
    expect(farkIpuclari(-(FARK_IPUCU_ESIK - 1), s, methods, {})).toEqual([]);
    expect(farkIpuclari(null, s, methods, {})).toEqual([]);
    expect(farkIpuclari(-5_000, null, methods, {})).toEqual([]);
  });

  it('eksik kart bahşişiyle aynıysa (₺1 içinde): bahşiş çekmeceden verilmiş; açık hesabın bahşişi sayılmaz', () => {
    expect(farkIpuclari(-5_000, s, methods, {})).toEqual([{ kind: 'kart-bahsis', amount: 5_000 }]);
    expect(farkIpuclari(-5_090, s, methods, {})).toEqual([{ kind: 'kart-bahsis', amount: 5_000 }]);
    expect(farkIpuclari(-6_000, s, methods, {})).toEqual([]);
    // Fazla çıkan kasa bahşiş ipucu vermez
    expect(farkIpuclari(5_000, s, methods, {})).toEqual([]);
  });

  it('eksik nakit bahşişle aynıysa: bahşiş çekmeceden alınmış', () => {
    expect(farkIpuclari(-2_000, s, methods, {})).toEqual([{ kind: 'nakit-bahsis', amount: 2_000 }]);
  });

  it('nakit eksik, slip aynı tutarda fazla: Nakit girilmiş, kartla alınmış (slip bahşiş dahil beklenenle kıyaslanır)', () => {
    // Kart beklenen 255.000 (bahşiş dahil); slip 267.500 → 12.500 fazla
    expect(farkIpuclari(-12_500, s, methods, { kart: 267_500 })).toEqual([{ kind: 'nakit-kart', amount: 12_500, method: 'Kredi kartı', methodId: 'kart' }]);
    expect(farkIpuclari(-12_500, s, methods, { sodexo: 52_500 })).toEqual([{ kind: 'nakit-kart', amount: 12_500, method: 'Sodexo', methodId: 'sodexo' }]);
    // Ekranda gizli satır (Pavo kartı kendisi alırken) taslakta tutar kalsa da kıyaslanmaz
    expect(farkIpuclari(-12_500, s, methods, { kart: 267_500 }, new Set(['kart']))).toEqual([]);
    // Tutmayan slip farkı ipucu değil
    expect(farkIpuclari(-12_500, s, methods, { kart: 260_000 })).toEqual([]);
  });

  it('nakit fazla, slip aynı tutarda eksik: kart girilmiş, nakit alınmış', () => {
    expect(farkIpuclari(8_000, s, methods, { kart: 247_000 })).toEqual([{ kind: 'kart-nakit', amount: 8_000, method: 'Kredi kartı', methodId: 'kart' }]);
  });

  it('açık hesap slipe bakılmaz (borç deftere yazılır)', () => {
    expect(farkIpuclari(-10_000, s, methods, { cari: 41_000 })).toEqual([]);
  });

  it('birden çok neden birlikte söylenir', () => {
    const s2 = summary([pay('nakit', 'cash', 100_000, 0), pay('kart', 'card', 100_000, 3_000)]);
    expect(farkIpuclari(-3_000, s2, methods, { kart: 106_000 })).toEqual([
      { kind: 'kart-bahsis', amount: 3_000 },
      { kind: 'nakit-kart', amount: 3_000, method: 'Kredi kartı', methodId: 'kart' },
    ]);
  });
});

describe('gün sonu ekranı', () => {
  const flow = readFileSync(join(__dirname, '..', 'src/pages/cash/DayCloseFlow.tsx'), 'utf8');

  it('ipucu sayım adımında farkın altında ve özet adımında (sayıldıysa, sayıma dönüşle); yalnız farkı görene', () => {
    // Sayım adımında tuş takımının altında (tuşlar kaymasın), kasa hareketlerinin hemen üstünde
    const adim1 = flow.slice(flow.indexOf('{step === 1 && ('), flow.indexOf('{step === 2 && ('));
    expect(adim1.indexOf('<FarkIpuclari ipuclari={ipuclari} />')).toBeGreaterThan(adim1.indexOf('<Numpad'));
    expect(adim1.indexOf('<FarkIpuclari ipuclari={ipuclari} />')).toBeLessThan(adim1.indexOf('<MovesBlock'));
    // Özette sayıma dönüş taslağı değişmiş sayar; neden istendiyse "Yeniden say" yeter
    expect(flow).toMatch(/reasonAsked\n\s+\? undefined\n\s+: \(\) => \{\n\s+edited\(\);\n\s+go\(1\);/);
    expect(flow).toContain("farkIpuclari(expected != null && d.totalText !== '' ? total - expected : null, summary, boot.paymentMethods, d.count.methodCounts, kartGizli)");
  });

  it('düzeltme yolu metinde: bahşiş kasadan çıkan (gider değil, teslim), ödeme türü yeniden aç ve ödemeyi yeniden al', () => {
    // Metinler sözlükten (KS12): ekran anahtarı kullanır, Türkçesi eski metnin aynısı
    for (const k of ['gunSonu.ipucu.kartBahsis', 'gunSonu.ipucu.kartYemekBahsis', 'gunSonu.ipucu.nakitBahsis'] as const) {
      expect(flow).toContain(`'${k}'`);
      expect(tr[k], k).toContain('kasadan çıkan olarak girin ("Teslim ekle", Kime: Başka, bahşiş)');
    }
    expect(flow).toContain("yol: t('gunSonu.ipucu.yol')");
    expect(tr['gunSonu.ipucu.yol']).toContain('Yeniden aç (Ödeme türü yanlış girildi), Alınan ödemeler');
  });
});
