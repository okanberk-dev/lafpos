import { satistaGorunur } from '@shared/urun-kaynagi';
import type { ProductDTO } from '@shared/types';

/**
 * Son eklenenler (08-POS-ARASTIRMA §1 öneri 4): kasiyer arama kutusuna dokununca altında bu cihazda son eklenen birkaç
 * ürün çıkar (Toast). Kimlikler sepet deposunda (`useCart.recent`) cihazda tutulur, en yeni başta
 */
export const SON_EKLENEN_EN_COK = 8;
/** Şeritte gösterilen: tek satıra sığan birkaç ürün */
export const SON_EKLENEN_GORUNEN = 6;

/** Ürünü başa alır; aynı ürün ikinci kez yazılmaz, liste `SON_EKLENEN_EN_COK` ile sınırlı */
export function sonEklenenEkle(liste: readonly string[], id: string): string[] {
  return [id, ...liste.filter((x) => x !== id)].slice(0, SON_EKLENEN_EN_COK);
}

/**
 * Şeritte gösterilecek ürünler, eklenme sırasıyla: menüden kalkan ya da POS'ta gizlenen düşer (satış ekranında da yok),
 * tükenen kalır (kart gibi soluk ve dokunulmaz), bilinmeyen kimlik atlanır
 */
export function sonEklenenUrunler(ids: readonly string[], urunler: readonly ProductDTO[]): ProductDTO[] {
  const byId = new Map(urunler.map((p) => [p.id, p]));
  const out: ProductDTO[] = [];
  for (const id of ids) {
    const p = byId.get(id);
    if (p && satistaGorunur(p)) out.push(p);
    if (out.length >= SON_EKLENEN_GORUNEN) break;
  }
  return out;
}
