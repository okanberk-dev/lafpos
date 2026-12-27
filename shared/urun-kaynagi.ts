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

/** Menünün kaynağı (`UygulananKip`, shared/panel-menu.ts): `site`, `karma`, `panel` */
export type MenuKipi = 'site' | 'karma' | 'panel';

/** Görünen metinlerdeki yer adları: "lafmaliyet" ve "ladmin" kullanıcıya görünmez */
export const SITE_PANELI = "laffogato.net'in panelinde";
export const ASIL_PANELI = 'Asil yönetim panelinde (Ürünler)';

/**
 * Siteden ya da Asil yönetim panelinden gelen ürünün adı, fiyatı, boyu, KDV'si ve kategorisinin düzenlendiği yer (kasada
 * 409 `synced_field` ve ekran metinleri): panelden gelen (`extSource` 'panel') yalnız Asil yönetim panelinde; siteden gelen
 * `site` kipinde laffogato.net'in panelinde, panel de menüyü veriyorsa (`karma`, `panel`) ya da Asil yönetim panelinde.
 * Kip bilinmiyorsa (eski sunucu) `site` sayılır
 */
export function urunDuzenlemeYeri(extSource: string | null | undefined, kip: MenuKipi | undefined): string {
  if (extSource === 'panel') return ASIL_PANELI;
  return kip === 'karma' || kip === 'panel' ? `${SITE_PANELI} ya da ${ASIL_PANELI}` : SITE_PANELI;
}

/** Postgres `integer`'ın üst sınırı: panel bundan büyük kimliği okumaz (lafmaliyet src/lib/asilpos/day.ts) */
const SATIS_KALEMI_EN_COK = 2_147_483_647;

/** Asil yönetim panelinin satış kalemi kimliği mi (`sale_items.id`, metin): sıfırla başlamayan tam sayı */
export const satisKalemiKimligiMi = (extId: string | null | undefined): extId is string => !!extId && /^[1-9]\d{0,9}$/.test(extId) && Number(extId) <= SATIS_KALEMI_EN_COK;

/**
 * Asil yönetim panelinin perakende (mağaza) kaleminin kimliği: `r<ürün numarası>` (panel src/lib/perakende/kasa-menu.ts;
 * satış kaleminin kimliği yalnız rakamdır). Mağaza alanları (barkod, stok kodu, grup kodu, nitelikler, satış birimi, liste
 * fiyatı) yalnız bu kimlikteki kalemde panelden gelir (KP-22a; server/sync/panel-magaza.ts)
 */
export const perakendeKimligiMi = (extId: string | null | undefined): boolean => !!extId && /^r[1-9]\d*$/.test(extId);

/** Panelin mağaza ürünü mü: mağaza alanları panelindir, mağaza kasasında değişmez (`synced_field`) */
export const panelMagazaUrunu = (p: { extSource: string | null; extId: string | null }): boolean => p.extSource === 'panel' && perakendeKimligiMi(p.extId);

/** Panelin perakende ürün kimliğinin üst sınırı: panelde `perakende_urunler.id` Postgres `integer` */
const PERAKENDE_KIMLIGI_EN_COK = 2_147_483_647;

/**
 * Ürünün panel perakende kimliği (KP-22b; `perakende_urunler.id`): panelden gelen mağaza kaleminin (`r<numara>`) numarası
 * (`r184` → 184). Stok belgesinin eşlemesi ve sayılmayanlar listesi (server/services/stok-belgesi.ts) ile gün yükünün
 * `lines[].perakendeId`'si (server/sync/lafmaliyet.ts) bunu okur. Kafe kalemi (panelin satış kalemi, yalnız rakam), siteden
 * gelen ve kasada açılan ürün ile panelin tamsayısını aşan numara null
 */
export function urunPerakendeKimligi(p: { extSource: string | null; extId: string | null }): number | null {
  if (!panelMagazaUrunu(p)) return null;
  const n = Number(p.extId!.slice(1));
  return Number.isSafeInteger(n) && n <= PERAKENDE_KIMLIGI_EN_COK ? n : null;
}

/** Ürünün görselinin değiştirildiği yer: görsel siteden gelen ürünün laffogato.net'in, panelden gelenin Asil yönetim panelinin */
export function urunGorseliYeri(extSource: string | null | undefined): string {
  return extSource === 'panel' ? ASIL_PANELI : SITE_PANELI;
}

/**
 * Ekranların alt yazısı (AsilPOS Uzaktan › Menüyü düzenle, Yönetim › Ürünler): "Düzenle" bilerek yok, nerede
 * düzenlendiği kipe göre yazılır. Panel de menüyü veriyorsa (`karma`, `panel`) panelden gelen ürünün yeri de söylenir
 */
export function siteUrunuDuzenlemeNotu(kip: MenuKipi | undefined): string {
  const ana = `Siteden gelen ürünün adı, fiyatı, boyu, KDV’si ve kategorisi ${urunDuzenlemeYeri('laffogato', kip)} düzenlenir`;
  return kip === 'karma' || kip === 'panel' ? `${ana}; Asil yönetim panelinden gelen ürün yalnız ${ASIL_PANELI}` : ana;
}
