import type { Degerler, DilAnahtari } from './dil/index.js';

/**
 * Yazarkasanın kestiği belge: ÖKC mali fişi, e-Arşiv ya da e-Fatura (VUK 507 cihazları), bilgi fişi ve onun yerine 1 Ocak
 * 2027'de gelen iki belge (VUK 598): tahsilat belgesi ve yemek kartı ödeme belgesi. `belge`: cihaz belge verdi ama adını kasa
 * tanımıyor. Tür yalnız yazı seçer; paraya, KDV'ye ve ödeme türüne girmez (docs/04-YAZARKASA.md §8.8)
 */
export type DocKind = 'okc_fis' | 'bilgi_fisi' | 'tahsilat_belgesi' | 'yemek_karti_belgesi' | 'e_arsiv' | 'e_fatura' | 'belge';

/** Belgenin cümle içindeki adı: fişte ve işyeri nüshasında "Yazarkasa … no", işlem geçmişinde */
export const BELGE_ADI: Record<DocKind, DilAnahtari> = {
  okc_fis: 'fis.belge.okcFis',
  bilgi_fisi: 'fis.belge.bilgiFisi',
  tahsilat_belgesi: 'fis.belge.tahsilat',
  yemek_karti_belgesi: 'fis.belge.yemekKarti',
  e_arsiv: 'fis.belge.eArsiv',
  e_fatura: 'fis.belge.eFatura',
  belge: 'fis.belge.diger',
};

const NUMARALI: Record<Exclude<DocKind, 'e_arsiv' | 'e_fatura'>, DilAnahtari> = {
  okc_fis: 'yazarkasa.fis',
  bilgi_fisi: 'yazarkasa.bilgiFisi',
  tahsilat_belgesi: 'yazarkasa.tahsilatBelgesi',
  yemek_karti_belgesi: 'yazarkasa.yemekKartiBelgesi',
  belge: 'yazarkasa.belgeNo',
};

/** Adisyondaki yazarkasa satırı için belgenin adı ve numarası; e-Arşiv ve e-Fatura iki dilde de resmi adıyla */
export function belgeNoMetni(t: (anahtar: DilAnahtari, degerler?: Degerler) => string, tur: DocKind, no: string | number): string {
  if (tur === 'e_arsiv') return `e-Arşiv ${no}`;
  if (tur === 'e_fatura') return `e-Fatura ${no}`;
  return t(NUMARALI[tur], { no });
}
