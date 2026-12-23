import type { ZSummary } from '@shared/types';

/**
 * Mağazanın "Gün kapandı" özetinde nakit ve karttan sonraki ödeme karoları: tutarı olan her mobil para türü adıyla
 * (M-Pesa), kalanı "Diğer". Nakit, kart ve bu karoların toplamı günün tahsilatıdır (bütün alanlar); ekranda net satışla
 * tutar. Tür dökümü olmayan eski özette hepsi "Diğer"
 */
export function odemeKarolari(s: Pick<ZSummary, 'byZField'> & { payments?: ZSummary['payments'] }, mobilTurler: readonly string[]): { mobil: { id: string; ad: string; tutar: number }[]; diger: number } {
  const mobil = (s.payments ?? []).filter((p) => p.amount !== 0 && p.zField === 'other' && mobilTurler.includes(p.methodId)).map((p) => ({ id: p.methodId, ad: p.name, tutar: p.amount }));
  const kalan = (s.byZField.other ?? 0) + (s.byZField.online ?? 0) + (s.byZField.meal_card ?? 0);
  return { mobil, diger: kalan - mobil.reduce((a, m) => a + m.tutar, 0) };
}
