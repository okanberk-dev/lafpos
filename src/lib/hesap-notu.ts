import type { DilAnahtari } from '@shared/dil';

/**
 * Hesap hareketinin açıklaması: sunucu kayda Türkçe kalıp yazar ("#12 adisyon", "Ödeme iptali: neden"). Türkçede kayıttaki
 * metin olduğu gibi; başka dilde kalıp tanınır ve sözlükten yazılır (eski kayıtlar da). Elle yazılan açıklama olduğu gibi.
 * Ekran içindeki nedeni de çevirir (`nedenAdi`, kafe-dil.ts); kâğıt vermez, nedeni kayıttaki gibi basar
 */
const NOT_KALIPLARI: [RegExp, DilAnahtari, 'no' | 'neden'][] = [
  [/^#(\d+) adisyon$/, 'musteriler.not.adisyon', 'no'],
  [/^#(\d+) adisyon \(yazarkasa\)$/, 'musteriler.not.adisyonYazarkasa', 'no'],
  [/^Ödeme iptali: (.*)$/s, 'musteriler.not.odemeIptali', 'neden'],
  [/^Yazarkasa fiş iptali: (.*)$/s, 'musteriler.not.fisIptali', 'neden'],
];
export function hareketNotu(not: string, dil: string, tt: (k: DilAnahtari, d?: Record<string, string | number>) => string, nedenAdi = (neden: string) => neden): string {
  if (dil === 'tr') return not;
  for (const [kalip, anahtar, ad] of NOT_KALIPLARI) {
    const m = kalip.exec(not);
    if (m) return tt(anahtar, { [ad]: ad === 'neden' ? nedenAdi(m[1]) : m[1] });
  }
  return not;
}
