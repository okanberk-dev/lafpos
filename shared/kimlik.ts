/**
 * Kasanın kimlik dosyaları: sekme ve pencere simgesi, ana ekrana eklenen uygulamanın simgeleri ve manifest'i. Kasanın
 * kaynağında (public/) işletmenin markası (L'Af); AsilPOS karşılıkları public-uzaktan/'ta aynı adlarla (simgeleri
 * scripts/uzaktan-simge.mjs src/lib/imza.ts'teki işaretten üretir). Uzaktan derlemesi bunları aynı adreslere yazar
 * (vite.config.ts `uzaktanKimligi`); kasa derlemesi sitesiz kasa için ayrı bir klasöre (`sitesizKimligi`)
 */
export const KIMLIK_DOSYALARI = [
  'favicon.ico',
  'favicon.svg',
  'manifest.webmanifest',
  'icons/icon-32.png',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-512.png',
  'icons/apple-touch-icon.png',
] as const;

/**
 * Sitesiz kasanın AsilPOS kimliği (KS32): kasa derlemesinde dist/web altındaki bu klasörde açılış sayfası (index.html),
 * manifest ve simgeler. Kasa sunucusu siteye bağlı olmayan şubede sayfayı ve kimlik dosyalarını buradan, kasanınkilerle
 * aynı adreslerden verir (server/app.ts); klasör adresle doğrudan açılmaz
 */
export const SITESIZ_KIMLIK_KLASORU = 'asilpos-kimligi';

/**
 * Sitesiz kasanın sayfasında `<html>`'in işareti (`data-kimlik`): React'teki açılış ekranı (src/components/Acilis.tsx)
 * sayfanın hangi kimlikle verildiğini buradan okur. Siteye bağlı kasanın sayfasında bu öznitelik yoktur
 */
export const SITESIZ_KIMLIK_ISARETI = 'asilpos';
