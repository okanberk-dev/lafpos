import { etiketBirimi, KOPYA_EN_COK } from './etiket';
import type { EtiketSayisi } from './etiket-ekrani';

/**
 * Stoktaki (ya da belgede gelen) adetten etiket sayısı. Kaydı olmayan, sıfır ve eksi üründen 1: rafta yer tutar, sayı
 * uydurulmaz. Metre ve kiloyla satılan mal top ya da kasayla durur, ondan da 1. Üründen en çok `KOPYA_EN_COK`. Saf
 */
export function etiketSayisi(adet: number | null, satisBirimi: string | null | undefined): EtiketSayisi {
  if (etiketBirimi(satisBirimi)) return { adet, kopya: 1, not: 'olculu' };
  if (adet === null) return { adet, kopya: 1, not: 'bilinmiyor' };
  if (adet <= 0) return { adet, kopya: 1, not: adet ? 'eksi' : 'sifir' };
  return adet > KOPYA_EN_COK ? { adet, kopya: KOPYA_EN_COK, not: 'cok' } : { adet, kopya: adet, not: null };
}
