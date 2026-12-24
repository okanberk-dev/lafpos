import { cevir, type Degerler, type DilAnahtari, doldur } from '@shared/dil';
import { type EtiketEkraniAnahtari, etiketEn, etiketTr } from '@shared/dil/etiket';
import { useDilDegeri } from '@/lib/dil';

/** Ekranın kendi sözlüğü ile ana sözlük birlikte */
export type EtiketAnahtari = DilAnahtari | EtiketEkraniAnahtari;

const SOZLUK = { tr: etiketTr, en: etiketEn };

/** Etiket bas ekranının çevirisi (`useT` gibi): ekranın kendi metinleri ayrı sözlükte (shared/dil/etiket.ts) */
export function useEtiketT() {
  const dil = useDilDegeri();
  return (anahtar: EtiketAnahtari, degerler?: Degerler): string => {
    const metin = (SOZLUK[dil] as Partial<Record<EtiketAnahtari, string>>)[anahtar];
    return metin === undefined ? cevir(dil, anahtar as DilAnahtari, degerler) : doldur(metin, degerler);
  };
}
