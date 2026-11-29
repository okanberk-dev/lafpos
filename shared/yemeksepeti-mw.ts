/**
 * Yemeksepeti (Delivery Hero POS middleware): kasa ile AsilPOS Uzaktan'ın ortak sözlüğü (docs/PAKET-PLATFORMLARI.md ›
 * Yemeksepeti). Delivery Hero kullanıcı adını, parolayı ve plugin anahtarını (Secret) restorana değil entegratöre (NextGen
 * Yazılım) verir: üçü yalnız AsilPOS Uzaktan'ın ortamında durur (YEMEKSEPETI_USERNAME, YEMEKSEPETI_PASSWORD,
 * YEMEKSEPETI_PLUGIN_SECRET, YEMEKSEPETI_MW_URL). Kasa middleware'e doğrudan gitmez; durum bildirimlerini Uzaktan'a
 * imzalı olarak verir, Uzaktan entegratörün jetonuyla iletir. Restoranın tek bilgisi POS kimliğidir (remoteId).
 *
 * Kendi içinde: api/uzaktan.ts de içe aktarır (Vercel ayrı derler; yalnız node yerleşikleri).
 */

/** "com.tr", "co.uk" gibi iki etiketli uzantıların ikinci etiketi: kök bir etiket daha içeri alınır */
const SECOND_LEVEL = new Set(['com', 'co', 'net', 'org', 'gov', 'edu', 'gen', 'biz', 'info', 'web', 'av', 'bel', 'pol', 'k12', 'tv', 'name', 'tel', 'ac', 'or', 'ne', 'go']);

/**
 * Geri çağrı adresi yalnız middleware ile aynı alan adındaysa (ve aynı şemayla) kullanılır: siparişin taşıdığı adres
 * entegratörün jetonunu başka bir sunucuya taşımasın. Güvenilirse adresin kendisi, değilse null
 */
export function trustedCallback(url: string | undefined, mwUrl: string): string | null {
  if (!url) return null;
  let u: URL;
  let mw: URL;
  try {
    u = new URL(url);
    mw = new URL(mwUrl);
  } catch {
    return null;
  }
  if (u.username || u.password) return null;
  if (u.protocol !== mw.protocol || (u.protocol !== 'https:' && u.hostname !== mw.hostname)) return null;
  if (u.hostname === mw.hostname) return u.toString();
  // IP adresinde yalnız tam eşleşme; alan adında kayıtlı kök (".com.tr" gibi iki etiketli uzantıda son üç etiket)
  if (/^[\d.]+$/.test(mw.hostname) || mw.hostname.includes(':')) return null;
  const labels = mw.hostname.split('.');
  const twoLevel = labels.length >= 3 && SECOND_LEVEL.has(labels.at(-2)!);
  const base = labels.slice(twoLevel ? -3 : -2).join('.');
  return labels.length >= (twoLevel ? 3 : 2) && u.hostname.endsWith(`.${base}`) ? u.toString() : null;
}

/** Kasanın Uzaktan'a bildirdiği durumlar (middleware'e giden gövdenin `status`'u; "hazır" gövdesizdir) */
export const YS_DURUMLARI = ['order_accepted', 'order_rejected', 'order_picked_up', 'order_prepared'] as const;
export type YsDurum = (typeof YS_DURUMLARI)[number];

/**
 * Uzaktan'ın bağlantı sınaması yanıtı (`POST /api/yemeksepeti/mw/sina`): `ok` giriş geçti (`POST /v2/login`); `yetki`
 * Delivery Hero entegratörün bilgilerini reddetti; `ag` middleware'e ulaşılamadı; `merkez` Uzaktan'da entegratörün
 * bilgileri eksik (sahibin değil, sistemi kuranın işi); `kayit` restoranın POS kimliği başka şubeye kayıtlı
 */
export const YS_SINAMA = ['ok', 'yetki', 'ag', 'merkez', 'kayit'] as const;
export type YsSinama = (typeof YS_SINAMA)[number];

/** POS kimliğinin (remoteId) yazımı: harf, rakam, tire, alt çizgi ve nokta; 3–64 karakter */
export const YS_REMOTE_ID = /^[A-Za-z0-9._-]{3,64}$/;
/** Yemeksepeti restoran kodu (ör. a83x): harf ve rakam, 2–32 karakter */
export const YS_RESTORAN_KODU = /^[A-Za-z0-9-]{2,32}$/;
