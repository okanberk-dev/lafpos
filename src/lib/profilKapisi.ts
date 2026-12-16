import { useQuery } from '@tanstack/react-query';
import { ekAcik, kapiAcik, kartAcik, type ProfilEkAnahtari, type ProfilKapiAnahtari, type ProfilKarti } from '@shared/profil-ekranlari';
import type { SubeProfili } from '@shared/profil';
import { fetchBoot, useBootQuery } from './boot';
import { REMOTE } from './remote';

/**
 * Şube profilinin kapıları ekranda (KP-12; tablo shared/profil-ekranlari.ts). Profil açılış verisinden (`profil`; yalnız
 * varsayılan değilse gelir): alanı olmayan kasada (bugünkü her Türkiye kafesi) hiçbir kapı kapanmaz. Menü, rotalar, komut
 * paleti, yönetim bölümleri, rapor sekmeleri ve ayar kartları bunu okur; asıl kapı sunucuda (server/lib/profil-kapisi.ts).
 * AsilPOS Uzaktan'da kapı yok: Uzaktan'ın arayüzü kasa başına profil gelene dek bugünkü gibi (KP-11)
 */
export function useProfil(): SubeProfili | null {
  const { data } = useBootQuery();
  return REMOTE ? null : (data?.profil ?? null);
}

/** Kapı bu kasada açık mı */
export function useKapi(kapi: ProfilKapiAnahtari): boolean {
  return kapiAcik(kapi, useProfil());
}

/** Yönetim › Ayarlar kartı bu kasada açık mı */
export function useKart(kart: ProfilKarti): boolean {
  return kartAcik(kart, useProfil());
}

/** Mağazaya özel ek (KP-13) bu kasada açık mı: kafede hiçbir zaman (Uzaktan'da da kapalı: profil yok) */
export function useEk(ek: ProfilEkAnahtari): boolean {
  return ekAcik(ek, useProfil());
}

/**
 * Ek açık mı, yalnız önbellekteki açılış verisinden: kendisi istek atmaz, bayat veriyi de yenilemez (onay penceresi gibi
 * oturumsuz ekranda da duran bileşende; boot.ts `useSiteBagli` gibi). Açılış verisi yoksa kapalı
 */
export function useEkOnbellekten(ek: ProfilEkAnahtari): boolean {
  const { data } = useQuery({ queryKey: ['bootstrap'], queryFn: fetchBoot, enabled: false });
  return !REMOTE && ekAcik(ek, data?.profil ?? null);
}
