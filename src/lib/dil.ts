import { useSyncExternalStore } from 'react';
import { create } from 'zustand';
import { cevir, type Degerler, type Dil, type DilAnahtari, dilEtiketi, etkinDiliKur, gecerliDil, VARSAYILAN_DIL } from '@shared/dil';
import { fmtDateLong, fmtDateShort } from '@shared/time';
import { readLocalPref, writeLocalPref } from './hooks';
import { REMOTE } from './remote';

export { buyuk, kucuk, t, type Dil, type DilAnahtari } from '@shared/dil';

/** Cihaz tercihinin anahtarı (`asilpos.pref.dil`; tema ve bar teması gibi bu cihazda saklanır) */
export const DIL_PREF = 'dil';

/**
 * Cihazda seçim yoksa dil. Şubenin varsayılan dili ileride şube profilinden gelecek (KP-4): bağlandığında yalnız bu
 * işlev değişir. Bugün Türkçe
 */
export function varsayilanDil(): Dil {
  return VARSAYILAN_DIL;
}

/**
 * Bu cihazın dili: kayıtlı ve geçerli tercih, yoksa varsayılan. AsilPOS Uzaktan Türkçe kalır: dil seçimi kasanın
 * (Uzaktan'ın ekranları ve bulut ucunun hata iletileri çevrilmedi; aynı adreste açılan demonun seçimi oraya taşınmaz)
 */
export function dilOku(): Dil {
  if (REMOTE) return VARSAYILAN_DIL;
  const v = readLocalPref<unknown>(DIL_PREF, null);
  return gecerliDil(v) ? v : varsayilanDil();
}

/**
 * Seçimi sayfaya uygular: `<html lang>` (CSS `uppercase` ve tarayıcının büyük harfi İngilizcede "i"yi "İ" yapmasın)
 * ve ortak `t()`'nin dili. index.html'deki `lang="tr"` kaynakta aynen kalır; Türkçede değer yine "tr"
 */
export function dilUygula(dil: Dil) {
  etkinDiliKur(dil);
  if (typeof document !== 'undefined') document.documentElement.lang = dilEtiketi(dil);
}

export const useDil = create<{ dil: Dil; setDil: (d: Dil) => void }>((set) => ({
  dil: VARSAYILAN_DIL,
  setDil: (dil) => {
    writeLocalPref(DIL_PREF, dil);
    dilUygula(dil);
    set({ dil });
  },
}));

/** Açılışta (main.tsx) cihazın tercihini okur ve uygular */
export function initDil() {
  const dil = dilOku();
  dilUygula(dil);
  useDil.setState({ dil });
}

export type Ceviri = (anahtar: DilAnahtari, degerler?: Degerler) => string;

const anlikDil = () => useDil.getState().dil;

/**
 * Bileşenin dili: değişince bileşen yeniden çizilir. Sunucuda çizimde de (testlerin renderToStaticMarkup'ı) bugünkü
 * dil okunur; zustand'ın kancası orada ilk durumu (Türkçe) verirdi
 */
export function useDilDegeri(): Dil {
  return useSyncExternalStore(useDil.subscribe, anlikDil, anlikDil);
}

/** Bileşenin çevirisi: dil değişince bileşen yeniden çizilir, sayfa yenilenmez */
export function useT(): Ceviri {
  const dil = useDilDegeri();
  return (anahtar, degerler) => cevir(dil, anahtar, degerler);
}

const uzunTarihEn = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric', weekday: 'long' });

/** "2026-10-26" → Türkçede "26 Ekim 2026 Pazartesi" (fmtDateLong), İngilizcede "Monday, 26 October 2026" */
export function uzunTarih(date: string, dil: Dil): string {
  return dil === 'en' ? uzunTarihEn.format(new Date(`${date}T12:00:00Z`)) : fmtDateLong(date);
}

const kisaTarihEn = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short', weekday: 'short' });

/** "2026-12-09" → Türkçede "9 Ara Çar" (fmtDateShort), İngilizcede "Wed 9 Dec" */
export function kisaTarih(date: string, dil: Dil): string {
  return dil === 'en' ? kisaTarihEn.format(new Date(`${date}T12:00:00Z`)) : fmtDateShort(date);
}

/** Bileşenin kısa tarihi (dil değişince yeniden çizilir) */
export function useKisaTarih(): (date: string) => string {
  const dil = useDilDegeri();
  return (date) => kisaTarih(date, dil);
}
