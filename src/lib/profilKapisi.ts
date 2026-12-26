import { useQuery } from '@tanstack/react-query';
import type { Role } from '@shared/permissions';
import { ekAcik, kapiAcik, kartAcik, type ProfilEkAnahtari, type ProfilKapiAnahtari, type ProfilKarti, rolAnahtari } from '@shared/profil-ekranlari';
import type { SubeProfili } from '@shared/profil';
import { fetchBoot, useBootQuery } from './boot';
import { useT } from './dil';
import { ekranProfili, REMOTE, useSelectedShop } from './remote';

/**
 * Şube profilinin kapıları ekranda (KP-12; tablo shared/profil-ekranlari.ts). Profil açılış verisinden (`profil`; yalnız
 * varsayılan değilse gelir): alanı olmayan kasada (bugünkü her Türkiye kafesi) hiçbir kapı kapanmaz. Menü, rotalar, komut
 * paleti, yönetim bölümleri, rapor sekmeleri ve ayar kartları bunu okur; asıl kapı sunucuda (server/lib/profil-kapisi.ts).
 * AsilPOS Uzaktan'da (KP-11/2) seçili kasanın profili (açılış verisi o kasanın anlık görüntüsü): mağaza seçiliyken masa,
 * bar, platform ve happy hour kapanır; "Tümü"de profil yok sayılır, kapı kapanmaz (src/lib/remote.ts `ekranProfili`)
 */
export function useProfil(): SubeProfili | null {
  const { data } = useBootQuery();
  return ekranProfili(data?.profil, useSelectedShop());
}

/** Kapı bu kasada açık mı */
export function useKapi(kapi: ProfilKapiAnahtari): boolean {
  return kapiAcik(kapi, useProfil());
}

/** Yönetim › Ayarlar kartı bu kasada açık mı */
export function useKart(kart: ProfilKarti): boolean {
  return kartAcik(kart, useProfil());
}

/** Rolün adı ekranın dilinde ve şubenin sözüyle (mağazada "Kasiyer"; shared/profil-ekranlari.ts `rolAnahtari`) */
export function useRolAdi(): (rol: Role) => string {
  const t = useT();
  const profil = useProfil();
  return (rol) => t(rolAnahtari(rol, profil));
}

/**
 * Mağazaya özel ek (KP-13) bu kasada açık mı: kafede hiçbir zaman. Uzaktan'da da kapalı: eklerin ekranları kasada satış ve
 * stok yazar, Uzaktan'ın adisyon ve ürün ekranları salt okunur kalır (seçili kasa mağaza olsa da)
 */
export function useEk(ek: ProfilEkAnahtari): boolean {
  const profil = useProfil();
  return !REMOTE && ekAcik(ek, profil);
}

/**
 * Ek açık mı, yalnız önbellekteki açılış verisinden: kendisi istek atmaz, bayat veriyi de yenilemez (onay penceresi gibi
 * oturumsuz ekranda da duran bileşende; boot.ts `useSiteBagli` gibi). Açılış verisi yoksa kapalı
 */
export function useEkOnbellekten(ek: ProfilEkAnahtari): boolean {
  const { data } = useQuery({ queryKey: ['bootstrap'], queryFn: fetchBoot, enabled: false });
  return !REMOTE && ekAcik(ek, data?.profil ?? null);
}

/** Ekrandaki şubenin profili (`useProfil`), yalnız önbellekteki açılış verisinden: istek atmaz, yoklama kurmaz. Uzaktan yönetimin sözü için */
export function useEkranProfiliOnbellekten(): SubeProfili | null {
  const { data } = useQuery({ queryKey: ['bootstrap'], queryFn: fetchBoot, enabled: false });
  return ekranProfili(data?.profil, useSelectedShop());
}

/**
 * Şubenin profili, yalnız önbellekteki açılış verisinden (`useEkOnbellekten` gibi istek atmaz): yetkili onayında işlemin
 * adı mağazada kafe sözü geçmeden (KS07). Uzaktan'da ve açılış verisi yokken null
 */
export function useProfilOnbellekten(): SubeProfili | null {
  const { data } = useQuery({ queryKey: ['bootstrap'], queryFn: fetchBoot, enabled: false });
  return REMOTE ? null : (data?.profil ?? null);
}
