/**
 * Ekranın çalıştığı yer (28 Aralık 2026): uyarının cümlesi buna göre seçilir (src/lib/uyari-sinifi.ts). src/lib/remote.ts ve
 * src/lib/display.ts API istemcisini içe aktarır, API istemcisi de uyarı metnini kurar; döngü olmasın diye ayrı dosyada
 */

/** AsilPOS Uzaktan derlemesi (src/lib/remote.ts `REMOTE` ile aynı; vite.config.ts bayrağı iki adla da buraya yazar) */
export const UZAKTAN = import.meta.env.VITE_ASILPOS_UZAKTAN === '1' && import.meta.env.MODE !== 'demo';

/** Tarayıcının nesneleri; sunucu tarafında (test) yoktur, DOM tipleri olmayan yapılandırma da bu dosyayı derler */
const ortam = globalThis as { location?: { hostname: string; pathname: string }; navigator?: { userAgent?: string } };

/** Kasa bilgisayarının kendi penceresi: Windows'ta, sunucuyla aynı bilgisayarda (src/lib/display.ts `KASA_PC`) */
export const kasaBilgisayari = (): boolean => /^(localhost|127\.0\.0\.1|\[::1\])$/.test(ortam.location?.hostname ?? '') && /Windows/i.test(ortam.navigator?.userAgent ?? '') && import.meta.env.MODE !== 'demo';

/** Açık sayfanın yolu, tarayıcı demosunun öneki olmadan; sunucu tarafında null */
export function sayfaYolu(): string | null {
  const yol = ortam.location?.pathname;
  if (yol == null) return null;
  const on = (import.meta.env.BASE_URL ?? '/').replace(/\/$/, '');
  return on && yol.startsWith(on) ? yol.slice(on.length) || '/' : yol;
}

/** Müşterinin gördüğü ekranlar (çağrı, müşteri ekranı): orada ne neden ne kod yazılır */
export const musteriEkrani = (yol: string | null = sayfaYolu()): boolean => !!yol && /^\/(cagri|musteri-ekrani)(\/|$)/.test(yol);
