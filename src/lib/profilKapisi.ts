import { kapiAcik, kartAcik, type ProfilKapiAnahtari, type ProfilKarti } from '@shared/profil-ekranlari';
import type { SubeProfili } from '@shared/profil';
import { useBootQuery } from './boot';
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
