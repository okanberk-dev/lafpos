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
