/**
 * Ürünün laffogato.net kimliği (`products.site_menu_id`). Online sipariş, Tükendi yazımı, gün sonu satırı ve maliyet
 * bu kimlikle eşleşir; ürünü kimin yönettiği (`extSource`: site ya da Asil yönetim paneli) ayrı bir sorudur. Alanı
 * tanımayan eski bir sunucunun gönderdiği üründe alan hiç yoktur: o zaman siteden gelen ürünün kendi kimliği geçerlidir
 * (o sürümde site kimliği oradaydı).
 */
export function siteMenuIdOf(p: { siteMenuId?: string | null; extSource: string | null; extId: string | null }): string | null {
  if (p.siteMenuId !== undefined) return p.siteMenuId || null;
  return p.extSource === 'laffogato' ? p.extId || null : null;
}

/**
 * Ürün bu şubenin menüsünden kaldırıldı mı (`products.ext_removed_at`): satış ekranı, arama, Tükenenler ve Uzaktan'ın
 * listesi göstermez, Yönetim › Ürünler'de "Kaldırılanlar"da durur. Alanı tanımayan eski sunucuda hiçbir ürün kaldırılmış
 * sayılmaz (bugünkü gibi)
 */
export function menudenKaldirildi(p: { extRemovedAt?: number | null }): boolean {
  return p.extRemovedAt != null;
}

/** Satış ekranında ve satışa dönük listelerde görünür mü: POS'ta gizli değil ve şubenin menüsünden kaldırılmamış */
export function satistaGorunur(p: { hidden: boolean; extRemovedAt?: number | null }): boolean {
  return !p.hidden && !menudenKaldirildi(p);
}

/**
 * Ürün satırının "Asil yönetim panelinde aç" bağlantısı (menü yönetimi M-A4'ün kalanı, `extId` ile). Panelden gelen
 * ürün panelin satış kalemi kimliğiyle (`?kalem=`), siteden gelen (ya da siteye bağlı) ürün laffogato.net kimliğiyle
 * (`?site=`) Ürünler sayfasına gider; şube `?sube=` ile. Panel bu sorguları okuyup ürün kartına yönlendirene dek
 * (panelin A3 adımı) bağlantı Ürünler listesini açar. Kasada açılan (yerel) ürünün panelde kartı yoktur: null. Adres
 * yalnız `https:` (yerel geliştirmede `http:`) kökeni olabilir; değilse null
 */
export function panelUrunAdresi(
  p: { extSource: string | null; extId: string | null; siteMenuId?: string | null },
  panel: { adres: string; sube: string | null } | null | undefined,
): string | null {
  if (!panel?.adres) return null;
  let base: URL;
  try {
    base = new URL(panel.adres);
  } catch {
    return null;
  }
  if (base.protocol !== 'https:' && base.protocol !== 'http:') return null;
  const url = new URL('/panel/urunler', base.origin);
  const site = siteMenuIdOf(p);
  if (p.extSource === 'panel' && p.extId) url.searchParams.set('kalem', p.extId);
  else if (site) url.searchParams.set('site', site);
  else return null;
  if (panel.sube) url.searchParams.set('sube', panel.sube);
  return url.href;
}
