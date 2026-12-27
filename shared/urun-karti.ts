/**
 * Ürün kartının görsel kararları (saf; arayüz ve test aynı kaynağı kullanır).
 *
 * - Görseller siteden gelir: ürün görselleri ayarı açık VE kasa siteye bağlıysa (`integrations.laffogatoUrl`; sunucunun
 *   `siteLinked()`'i) kartlar görsel alanıyla çizilir. Alan listeye bağlı değildir: bir kategoride ya da aramada hiç
 *   fotoğraflı ürün olmasa da bütün kartlar aynı boyda kalır, bir ürüne fotoğraf eklenince öbürleri kaymaz.
 * - Fotoğrafı olmayan ürünün yer tutucusu işletmenin logosudur: yüklediği logo (shared/isletme-logosu.ts), yoksa siteye
 *   bağlı şubede L'Af; o da yoksa (site bağı olmayan, satılan işletme) adın baş harfleri. Logonun kaynağı tek
 *   bileşendedir (`src/components/IsletmeLogosu.tsx`).
 */

/** Site bağlı mı: kasanın bildiği site adresi dolu mu */
export const siteBagli = (siteUrl: string | null | undefined): boolean => !!siteUrl && siteUrl.trim() !== '';

/** Kartlar görsel alanıyla çizilir mi: ayar açık ve site bağlı */
export const urunGorselleriAcik = (productImages: boolean, siteUrl: string | null | undefined): boolean => productImages && siteBagli(siteUrl);

/** Yüklenmiş logosu olmayan işletmenin logosu var mı: yalnız site bağlı şubede L'Af */
export const isletmeLogosuVar = (siteUrl: string | null | undefined): boolean => siteBagli(siteUrl);

/** Fotoğrafı olmayan (ya da yüklenemeyen) ürünün yer tutucusu */
export const yerTutucu = (siteUrl: string | null | undefined): 'logo' | 'bas-harf' => (isletmeLogosuVar(siteUrl) ? 'logo' : 'bas-harf');
