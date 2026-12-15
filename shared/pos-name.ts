/**
 * lafmaliyet'e giden POS adı (satış satırı, ikram, CSV). lafmaliyet adı `trim` + boşluk sadeleştirmesiyle okur ve
 * bir günde bir ada bir satır ister (`src/lib/asilpos/day.ts`); eşleştirme büyük / küçük harf ve I / İ farkını yok
 * sayar (`posMatchKey`). Kural burada tek yerde: sunucunun adisyon kalemi, oda satırı, gün paketi ve yönetimin çakışma
 * denetimi aynı işlevleri kullanır. docs/03-ENTEGRASYON.md §3.1
 *
 * Adın büyük harfi şubenin ülkesinin kuralıyla (`ulke`; shared/profil.ts `ulkeBuyukHarf`): Türkiye'de "i" → "İ", Kenya'da
 * "i" → "I". Ülke verilmeyen çağrı Türkiye'nin kuralıyla, bugünkü gibi. Çakışma anahtarı (`posNameKey`) ülkeden bağımsızdır:
 * iki kuralın adı aynı anahtarı verir
 */

import { type Ulke, ulkeBuyukHarf } from './profil';

export type PosSize = 'M' | 'L' | 'TEK';
export type PosSizeSuffix = Record<PosSize, string>;

const upperTR = (s: string) => s.toLocaleUpperCase('tr-TR');

/**
 * Boşlukları sadeleştirir; boşsa (ya da yalnız boşluksa) yedek adı büyük harfle (ülkenin kuralıyla; verilmezse Türkiye),
 * o da boşsa "ADSIZ ÜRÜN"
 */
export function normalizePosName(name: string | null | undefined, fallback?: string | null, ulke?: Ulke): string {
  const clean = (s: string | null | undefined) => (s ?? '').trim().replace(/\s+/g, ' ');
  const own = clean(name);
  if (own) return own;
  const alt = clean(fallback);
  return alt ? ulkeBuyukHarf(alt, ulke) : 'ADSIZ ÜRÜN';
}

/**
 * Çakışma anahtarı: lafmaliyet'in posMatchKey'iyle aynı sadeleştirme (harf, I / İ, kesme işareti). Ülkeden bağımsızdır ve
 * öyle kalmalı: Türkiye'nin "PİLLOW"u ile Kenya'nın "PILLOW"u aynı anahtardır (aynı gün iki yazım tek satırda toplanır)
 */
export function posNameKey(name: string): string {
  return upperTR(
    name
      .normalize('NFC')
      .trim()
      .replace(/\s+/g, ' ')
      .replace(/[’‘`´]/g, "'"),
  )
    .replace(/İ/g, 'I')
    .replace(/̇/g, '');
}

/** Sonundaki boy ekini atar ("LATTE MEDIUM" → "LATTE"): iki boylu üründe override taban addır, ek ikinci kez eklenmez */
function stripSizeSuffix(name: string, suffix: PosSizeSuffix): string {
  const words = name.split(' ');
  for (const s of [suffix.M, suffix.L]) {
    const tail = s.trim() ? s.trim().split(/\s+/) : [];
    if (!tail.length || words.length <= tail.length) continue;
    if (posNameKey(words.slice(-tail.length).join(' ')) === posNameKey(tail.join(' '))) return words.slice(0, -tail.length).join(' ');
  }
  return name;
}

/**
 * Ürünün bir boydaki POS adı. Override (`posName`) varsa: tek boylu üründe olduğu gibi, iki boylu üründe taban ad
 * ve boy eki (`LATTE` → `LATTE MEDIUM` / `LATTE LARGE`). Override yoksa `BÜYÜK HARF ad + boy eki`; büyük harf şubenin
 * ülkesinin kuralıyla (`ulke`; verilmezse Türkiye, bugünkü gibi). Override olduğu gibi kalır. Boş ya da yalnız boşluk
 * override yok sayılır.
 */
export function posNameOf(product: { name: string; posName: string | null; priceL: number | null }, size: PosSize, suffix: PosSizeSuffix, ulke?: Ulke): string {
  const override = (product.posName ?? '').trim().replace(/\s+/g, ' ');
  const twoSizes = product.priceL != null;
  const base = override ? (twoSizes ? stripSizeSuffix(override, suffix) : override) : ulkeBuyukHarf(normalizePosName(product.name), ulke);
  if (override && !twoSizes) return override;
  return [base, (suffix[size] ?? '').trim()].filter(Boolean).join(' ');
}

/**
 * Satılmış kalemin lafmaliyet adı: satışta dondurulan ad aynen gider (boy eki ayarı ve ülkenin büyük harf kuralı sonradan
 * değişse de). Tek istisna boy eki olmadan saklanmış eski iki boylu kalem ("LATTE"): bilinen hiçbir boy ekiyle (bugünkü
 * ayar ya da varsayılan MEDIUM / LARGE) bitmiyorsa satılan boyun eki eklenir, M ve L tek satırda birleşmez. Adı
 * dondurulmamış kalemin yedeği (kasanın kendi kalemi her zaman adla yazılır; adsız olan sitenin siparişi gün paketine
 * girmez) bilerek ülkesiz, Türkiye'nin kuralıyla kalır: gün paketi yeniden üretilmez, bayt bayt aynı
 */
export function soldPosName(posName: string | null | undefined, name: string, size: PosSize, suffix: PosSizeSuffix): string {
  const frozen = normalizePosName(posName, name);
  if (size === 'TEK') return frozen;
  const known = { M: suffix.M, L: suffix.L, TEK: '' };
  const sized = [known, { M: 'MEDIUM', L: 'LARGE', TEK: '' }].some((sx) => stripSizeSuffix(frozen, sx) !== frozen);
  if (sized) return frozen;
  return [frozen, (suffix[size] ?? '').trim()].filter(Boolean).join(' ');
}

/**
 * lafmaliyet adı boş ürünün satırının taban adı (boy eki yok): tek boyda o boyun adı, iki boyda ekten önceki ad. Ad
 * değişince `posName` olarak sabitlenir: `posNameOf` aynı satır adlarını verir ("KARAOKE SAATI", "LATTE MEDIUM" /
 * "LATTE LARGE"), paneldeki reçete eşleşmesi kopmaz (server/routes/admin.ts ürün düzenleme). Büyük harf `posNameOf`'unki
 * gibi ülkenin kuralıyla
 */
export function basePosName(product: { name: string; posName: string | null; priceL: number | null }, suffix: PosSizeSuffix, ulke?: Ulke): string {
  return product.priceL != null ? posNameOf({ name: product.name, posName: null, priceL: null }, 'TEK', { ...suffix, TEK: '' }, ulke) : posNameOf(product, 'TEK', suffix, ulke);
}

/** Ürünün satılabildiği boyların POS adları (yönetimin çakışma denetimi; büyük harf ülkenin kuralıyla) */
export function posNamesOf(product: { name: string; posName: string | null; priceL: number | null }, suffix: PosSizeSuffix, ulke?: Ulke): { size: PosSize; name: string }[] {
  const sizes: PosSize[] = product.priceL != null ? ['M', 'L'] : ['TEK'];
  return sizes.map((size) => ({ size, name: posNameOf(product, size, suffix, ulke) }));
}

/**
 * lafmaliyet'in satır anahtarının boyu: siteye bağlı üründe kalem + boy; site kimliği olmayan üründe ikisi de null.
 * Kimlik ürünün `site_menu_id`'sidir (adisyon kaleminde satış anında dondurulan `extProductId`), ürünün kaynağı değil.
 * Gün sonu (server/sync/lafmaliyet.ts `itemParts`) panelden gelen bağsız iki boylu üründe gövdeye boyu ayrıca yazar
 * (POS-KİMLİK); satır anahtarı yine bu boyla kurulur
 */
export function posSlotOf(siteMenuId: string | null, size: PosSize): 'M' | 'L' | null {
  return siteMenuId ? (size === 'L' ? 'L' : 'M') : null;
}

/**
 * Paket platformunun teslimat ya da ambalaj ücretinin gizli ürünü (server/delivery/service.ts `feeProductId`). Ürün
 * bilerek hizmet işaretsizdir (oda sayacı karışmasın) ama lafmaliyet'e hizmet satırı olarak gider: mal maliyeti yoktur
 * (docs/03-ENTEGRASYON.md §4)
 */
export const PLATFORM_FEE_POS_NAME = 'PLATFORM ÜCRETİ';

/**
 * Paket platformundan gelen, kasada karşılığı olmayan kalemin gizli ürünü (server/delivery/service.ts
 * `unmatchedProductId`). Kasanın kendi açtığı sistem ürünüdür: panele "yerel ürün" diye bildirilmez (K7)
 */
export const PLATFORM_UNMATCHED_POS_NAME = 'PLATFORM ÜRÜNÜ';
