import { useSyncExternalStore } from 'react';
import { create } from 'zustand';
import { cevir, type Degerler, type Dil, type DilAnahtari, dilEtiketi, etkinDiliKur, gecerliDil, VARSAYILAN_DIL } from '@shared/dil';
import { fmtDateLong, fmtDateShort } from '@shared/time';
import { REMOTE } from './remote';
import { readLocalPref, removeLocalPref, writeLocalPref } from './tercih';

export { buyuk, kucuk, t, type Dil, type DilAnahtari } from '@shared/dil';

/** Cihaz tercihinin anahtarı (`asilpos.pref.dil`; tema ve bar teması gibi bu cihazda saklanır) */
export const DIL_PREF = 'dil';

/**
 * Son bilinen şube dilinin anahtarı (`asilpos.pref.subeDili`): şube profilinin dili (KS04), cihazın seçimi değil. Yalnız
 * şubenin dili Türkçe değilse yazılır; profilsiz kasada (Tuzla, Marina) hiç yazılmaz. Tarayıcı demosu aynı adreste
 * açılabildiği için kendi anahtarında (src/lib/api.ts TOKEN_KEY gibi): demonun şubesi kasanınkini ezmez
 */
export const SUBE_DILI_PREF = import.meta.env.MODE === 'demo' ? 'demo.subeDili' : 'subeDili';

/** Cihazda seçilen dil; seçim yoksa (ya da bozuksa) null */
function seciliDil(): Dil | null {
  const v = readLocalPref<unknown>(DIL_PREF, null);
  return gecerliDil(v) ? v : null;
}

/**
 * Bu oturumda cihazın dili seçildi mi (`setDil`, ya da açılışta okunan seçim). Seçim yerel depoya yazılamazsa (özel
 * pencere, dolu depo) bellekte kalır; şubenin dili onu oturum boyunca ezmesin diye `subeDiliniKur` buna da bakar
 */
let secimVar = false;

/**
 * Cihazda seçim yoksa dil: şubenin dili (KS04; şube profilinin `dil`'i). Giriş ekranı onu GET /auth/users yanıtından,
 * girişten sonra ekran açılış verisinin profilinden öğrenir (`subeDiliniKur`); bu cihazda saklanan son bilinen değer
 * okunur, sunucuya ulaşılamayan açılış da o dilde olur. Hiç gelmediyse Türkçe
 */
export function varsayilanDil(): Dil {
  if (REMOTE) return VARSAYILAN_DIL;
  const v = readLocalPref<unknown>(SUBE_DILI_PREF, null);
  return gecerliDil(v) ? v : VARSAYILAN_DIL;
}

/**
 * Bu cihazın dili: kayıtlı ve geçerli tercih, yoksa varsayılan. AsilPOS Uzaktan Türkçe kalır: dil seçimi kasanın
 * (Uzaktan'ın ekranları ve bulut ucunun hata iletileri çevrilmedi; aynı adreste açılan demonun seçimi oraya taşınmaz)
 */
export function dilOku(): Dil {
  if (REMOTE) return VARSAYILAN_DIL;
  return seciliDil() ?? varsayilanDil();
}

/**
 * Şubenin dili geldi (giriş ekranının yanıtı ya da açılış verisinin profili; alan yoksa Türkçe). Son bilinen değer
 * saklanır: Türkçe olmayan dil yazılır, Türkçeye dönen şubenin kaydı silinir; değişmediyse yerel depoya dokunulmaz.
 * Cihazda seçim yoksa ekran hemen o dile geçer; seçim varsa o üstündür. Seçim yazılmaz (`setDil` değil): şube dili
 * cihazın seçimi sayılmaz. AsilPOS Uzaktan'da bir şey yapmaz (Türkçe kalır)
 */
export function subeDiliniKur(dil: Dil | null | undefined): void {
  if (REMOTE) return;
  const sube = gecerliDil(dil) ? dil : VARSAYILAN_DIL;
  const kayitli = readLocalPref<unknown>(SUBE_DILI_PREF, null);
  if (sube === VARSAYILAN_DIL) {
    if (kayitli !== null) removeLocalPref(SUBE_DILI_PREF);
  } else if (kayitli !== sube) writeLocalPref(SUBE_DILI_PREF, sube);
  if (seciliDil() || secimVar || useDil.getState().dil === sube) return;
  dilUygula(sube);
  useDil.setState({ dil: sube });
}

/**
 * Seçimi sayfaya uygular: `<html lang>` (CSS `uppercase` ve tarayıcının büyük harfi İngilizcede "i"yi "İ" yapmasın)
 * ve ortak `t()`'nin dili. index.html'deki `lang="tr"` kaynakta aynen kalır; Türkçede değer yine "tr"
 */
export function dilUygula(dil: Dil) {
  etkinDiliKur(dil);
  // DOM türü olmadan (açılış verisinin yolu bu modülü sunucunun tsconfig'iyle denetlenen testlerde de içe aktarır)
  const { document } = globalThis as unknown as { document?: { documentElement: { lang: string } } };
  if (document) document.documentElement.lang = dilEtiketi(dil);
}

export const useDil = create<{ dil: Dil; setDil: (d: Dil) => void }>((set) => ({
  dil: VARSAYILAN_DIL,
  setDil: (dil) => {
    secimVar = true;
    writeLocalPref(DIL_PREF, dil);
    dilUygula(dil);
    set({ dil });
  },
}));

/** Açılışta (main.tsx) cihazın tercihini okur ve uygular */
export function initDil() {
  secimVar = seciliDil() !== null;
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
