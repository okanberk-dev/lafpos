/**
 * Menünün Asil yönetim panelinden alınması: kasa ile ekranın paylaştığı saf kurallar (docs/03-ENTEGRASYON.md §4e).
 * Şubenin kipi panelin ayarıdır; kasa onu bağlantı sorusunun ve menü ucunun yanıtından öğrenir.
 */

/** Şubenin kipi: kasa menüyü nereden alır. `site` bugünkü davranış ve varsayılan */
export const MENU_KIPLERI = ['site', 'karma', 'panel'] as const;
export type MenuKipi = (typeof MENU_KIPLERI)[number];

/**
 * Kasanın bu sürümde uygulayabildiği kipler. `panel` (ürünün ve fiyatın yalnız panelden alınması) geçiş adımıyla gelir;
 * panel o kipi isterse kasa kipini değiştirmez, durum kartında söyler
 */
export type UygulananKip = 'site' | 'karma';

/** Panelin söylediği kip; tanınmayan ya da olmayan değer null (kip değişmez) */
export function menuKipiOku(v: unknown): MenuKipi | null {
  return (MENU_KIPLERI as readonly unknown[]).includes(v) ? (v as MenuKipi) : null;
}

/** Menü işaretinin biçimi `"<yazım sayacı>.<fiyat anı>"`; panel başka biçimi yok sayar, kasa da */
export const MENU_ISARET_DESENI = /^\d{1,10}\.\d{1,12}$/;

/** Durum kartındaki "Menünün kaynağı" metni (panelin Şube ayarları'ndaki satırla aynı söz). `site`: kasa siteye bağlı mı */
export function menuKaynagiMetni(kip: MenuKipi, site: boolean): string {
  if (kip === 'panel') return 'Asil yönetim paneli';
  if (kip === 'karma') return site ? 'laffogato.net ve Asil yönetim paneli (geçiş dönemi)' : 'Kasa ve Asil yönetim paneli (geçiş dönemi)';
  return site ? 'laffogato.net (bugünkü gibi)' : 'Kasa (bugünkü gibi)';
}

/** `GET /api/sync/status` › `panelMenu`: Yönetim › Site ve Asil paneli'ndeki kart (eski sunucu göndermez) */
export interface PanelMenuDurumu {
  /** Kasa panele bağlı mı (adres, anahtar, şube); değilse menü ucuna hiç istek gitmez */
  bagli: boolean;
  /** Kasa siteye bağlı mı (kaynak metni için) */
  site: boolean;
  /** Kasanın uyguladığı kip */
  kip: UygulananKip;
  /** Panelin son söylediği kip; hiç söylemediyse ya da tanınmıyorsa null */
  istenen: MenuKipi | null;
  /** Gün kapanınca uygulanacak kip */
  bekleyen: UygulananKip | null;
  /** Kip uygulanamadıysa nedeni (yedek alınamadı) */
  kipHata: string | null;
  /** Kaynağı Asil yönetim paneli olan, şubenin menüsündeki ürün sayısı */
  urun: number;
  /** Kaynağı panel olup şubenin menüsünden kaldırılmış ürün sayısı */
  kaldirilan: number;
  /** Son başarılı eşitleme (değişiklik olmayan yoklama dahil) */
  lastSuccessAt: number | null;
  lastError: string | null;
  lastErrorAt: number | null;
  /** Hata olmayan durum bilgisi (panel menü göndermiyor gibi) */
  not: string | null;
  /** Son listede atlanan kalemler */
  uyari: string | null;
}
