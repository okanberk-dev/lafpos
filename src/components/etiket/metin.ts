import { cevir, type Degerler, type DilAnahtari, doldur } from '@shared/dil';
import { type EtiketEkraniAnahtari, etiketEn, etiketTr } from '@shared/dil/etiket';
import type { BeklemeNedeni, DenemeDurumuDTO, EtiketYaziciDurumuDTO } from '@shared/etiket-ekrani';
import { useCallback } from 'react';
import { useDilDegeri } from '@/lib/dil';

/** Ekranın kendi sözlüğü ile ana sözlük birlikte */
export type EtiketAnahtari = DilAnahtari | EtiketEkraniAnahtari;

const SOZLUK = { tr: etiketTr, en: etiketEn };

export type Soz = [anahtar: EtiketAnahtari, degerler?: Degerler];

/** Yazıcının beklediği, iş sürerken; `ayarlar`: kişi yazıcıyı ayarlayabilir (hizalama) */
export const isBeklemesi = (neden: BeklemeNedeni, ayarlar: boolean): EtiketAnahtari => ((neden === 'kagit' || neden === 'hizala') && !ayarlar ? `etiket.is.bekle.${neden}.yetkisiz` : `etiket.is.bekle.${neden}`);
/** İş sürmüyorken: hizalama düğmesi açıktır, önce durdurulacak iş yoktur */
const issizBekleme = (neden: Exclude<BeklemeNedeni, 'kagit'>, ayarlar: boolean): EtiketAnahtari =>
  neden !== 'hizala' ? isBeklemesi(neden, ayarlar) : ayarlar ? 'etiket.is.bekle.hizala.kapali' : 'etiket.is.bekle.hizala.kapali.yetkisiz';
/** Kapanan işin yazıcıda kalan etiketleri beklerken: durdurulacak iş yoktur */
export const kalanBeklemesi = (neden: BeklemeNedeni, ayarlar: boolean): EtiketAnahtari => (neden === 'kagit' ? 'etiket.is.bekle.kagit.kapali' : issizBekleme(neden, ayarlar));
/** Yazıcının beklediği, deneme etiketi basılırken: kâğıdın çaresi işinkinden ayrı */
export const denemeBeklemesi = (neden: BeklemeNedeni, ayarlar: boolean): EtiketAnahtari => (neden !== 'kagit' ? issizBekleme(neden, ayarlar) : ayarlar ? 'etiket.yazici.bekle.kagit' : 'etiket.yazici.bekle.kagit.yetkisiz');
export const denemeSozu = (d: DenemeDurumuDTO, ayarlar: boolean): EtiketAnahtari => (d.asama === 'bekliyor' ? denemeBeklemesi(d.neden ?? 'yanit', ayarlar) : 'etiket.yazici.basiyor');
/** Bağlı yazıcıya neden daha basılamıyor: dili ya da çözünürlüğü bilinmiyor, ikisini de deneme etiketi öğretir. null: hazır */
export const hazirlikSozu = (y: Pick<EtiketYaziciDurumuDTO, 'dil' | 'dpi'>, ayarlar: boolean): EtiketAnahtari | null =>
  y.dil && y.dpi ? null : !ayarlar ? 'etiket.yazici.dilBilinmiyor.yetkisiz' : y.dil ? 'hata.etiket_cozunurluk_bilinmiyor' : 'etiket.yazici.dilBilinmiyor';

/** Yazıcı programının ya da seçili yazıcının engeli; null: yazıcı bağlı ya da seçilmedi */
export const kopukSozu = (y: EtiketYaziciDurumuDTO): Soz | null =>
  y.bagli
    ? null
    : y.kopru === 'desteklenmiyor'
      ? ['etiket.yazici.yalnizWindows']
      : y.kopru === 'hata'
        ? ['etiket.yazici.acilamadi']
        : y.kopru !== 'hazir'
          ? ['etiket.yazici.araniyor']
          : y.kopuk
            ? ['etiket.yazici.kopuk', { ad: y.kopuk }]
            : null;

/** Etiket bas ekranının çevirisi (`useT` gibi): ekranın kendi metinleri ayrı sözlükte (shared/dil/etiket.ts) */
export function useEtiketT() {
  const dil = useDilDegeri();
  return useCallback(
    (anahtar: EtiketAnahtari, degerler?: Degerler): string => {
      const metin = (SOZLUK[dil] as Partial<Record<EtiketAnahtari, string>>)[anahtar];
      return metin === undefined ? cevir(dil, anahtar as DilAnahtari, degerler) : doldur(metin, degerler);
    },
    [dil],
  );
}
