import { SITESIZ_KIMLIK_ISARETI } from '@shared/kimlik';

/**
 * Sayfa sitesiz kasanın AsilPOS kimliğiyle mi verildi (KS32): kasa sunucusu siteye bağlı olmayan şubede açılış sayfasını
 * `<html data-kimlik>` işaretiyle verir (server/app.ts, vite.config.ts `sitesizAcilisi`). Oturumsuz ekranlar (açılış, giriş,
 * müşteri ekranı) açılış verisini almadığından işletmenin markasını buna göre çizer: L'Af logosu ve sloganı yalnız siteye
 * bağlı kasada. Oturum açıkken `useSiteBagli` (src/lib/boot.ts) geçer
 */
export const sitesizSayfa = () => typeof document !== 'undefined' && document.documentElement.dataset.kimlik === SITESIZ_KIMLIK_ISARETI;

/** Sunucu işletme adını söyleyene dek yazılan ad: siteye bağlı kasada bugünkü gibi; sitesiz kasada boş (başkasının adı görünmesin) */
export const varsayilanIsletmeAdi = () => (sitesizSayfa() ? '' : "L'Affogato");
