import { lineGross } from '@shared/order-calc';
import type { OrderDTO, OrderItemDTO } from '@shared/types';

/** Satırın adet ucunun bir istekte ekleyebildiği en çok adet (sunucu: 1-98; satır en çok 99) */
export const EKLE_EN_COK = 98;
/** Bir satırın en çok adedi (sunucunun kalem sınırı) */
export const SATIR_EN_COK = 99;

/**
 * Aynı ürünün yeniden okutulmasında adedi artacak satır (KP-15a). Sunucunun kuralının (server/services/orders.ts
 * `increaseItemQty`) ekrandaki ön denetimi: iptal, ikram, ödeme bekleyen, bara gitmiş, ödemesi alınmış, indirimli, notlu
 * ya da seçenekli satır birleşmez; ürün yeni satır olur (indirim ve not o satırın adedine bağlı kalır, okutulan yeni adet
 * sessizce indirimli satıra katılmaz). Fiyatı ya da vergisi değişmiş satırı sunucu reddeder (409 `line_not_mergeable`):
 * ekran o zaman yeni satır ekler. Birden çok uygun satır varsa en son eklenen
 */
export function birlesecekSatir(order: Pick<OrderDTO, 'items'>, productId: string, ekle = 1): OrderItemDTO | null {
  for (let i = order.items.length - 1; i >= 0; i--) {
    const it = order.items[i];
    if (it.productId !== productId) continue;
    if (it.voided || it.complimentary || it.held || it.stationId || it.paidQty > 0) continue;
    if (it.discount > 0 || it.discountReason || it.note || it.options.length) continue;
    if (it.qty + ekle > SATIR_EN_COK) continue;
    return it;
  }
  return null;
}

/** Ekranda görünen satırlar: iptal edilenler düşer (sunucu iptali denetim kaydında ve raporda tutar) */
export const gorunenSatirlar = (order: Pick<OrderDTO, 'items'>): OrderItemDTO[] => order.items.filter((i) => !i.voided);

/** Satırdaki ürün adedi toplamı */
export const urunAdedi = (order: Pick<OrderDTO, 'items'>): number => gorunenSatirlar(order).reduce((a, i) => a + i.qty, 0);

/**
 * Ekrandaki satış, başka satış geri çağrılınca kendiliğinden bekletilebilir mi (KP-15b). Sunucunun koşulunun
 * (server/services/bekleyen-satis.ts) ekrandaki ön denetimi: ödemesi alınmış satış (`odeme`) ve kasada açılmamış sipariş
 * (`tur`) bekletilmez, ekran "Geri çağır"ı kapatır ve nedenini yazar. Kapanmış, bekleyen ya da boş satışta engel yok (null)
 */
export function bekletmeEngeli(order: Pick<OrderDTO, 'status' | 'type' | 'source' | 'items' | 'payments' | 'bekletme'>): 'odeme' | 'tur' | null {
  if (order.status !== 'acik' || order.bekletme) return null;
  if (order.payments.some((p) => !p.refundedAt)) return 'odeme';
  return gorunenSatirlar(order).length > 0 && (order.type !== 'tezgah' || order.source !== 'pos') ? 'tur' : null;
}

/** Yazılan adet: yalnız 0-99 arası tam sayı; başka her şey null */
export function adetOku(metin: string): number | null {
  const s = metin.trim();
  if (!/^\d{1,2}$/.test(s)) return null;
  const n = Number(s);
  return n >= 0 && n <= SATIR_EN_COK ? n : null;
}

/**
 * Satırda görünen tutar: adet × birim fiyat (shared/order-calc `lineGross`) eksi satır indirimi; ikram edilen satır 0
 * (toplamın saydığı gibi). Yalnız gösterim: toplamı sunucu hesaplar (`order.totals`)
 */
export function satirTutari(it: Pick<OrderItemDTO, 'qty' | 'unitPrice' | 'discount' | 'complimentary'>): number {
  return it.complimentary ? 0 : lineGross(it) - it.discount;
}

/** Birden çok ürüne uyan okutmanın (409 `barcode_ambiguous`) sunucudan gelen eşleşmesi */
export type Eslesen = { id: string; name: string; hidden?: boolean };

/**
 * Seçim listesine girecek eşleşmeler: kasada gizli ürün (tek eşleşmede olduğu gibi) satılmaz, listede de çıkmaz. Hiçbiri
 * kalmazsa ekran gizli ürün uyarısını ilk gizli ürünün adıyla verir (`gizli`)
 */
export function secilebilirEslesenler(matches: readonly Eslesen[]): { secilebilir: Eslesen[]; gizli: Eslesen | null } {
  const secilebilir = matches.filter((m) => !m.hidden);
  return { secilebilir, gizli: secilebilir.length ? null : (matches.find((m) => m.hidden) ?? null) };
}

/**
 * Sunucu aramasının yanıtı (GET /api/urunler/ara) kesin sonuçlar ve benzerler olarak (`similarFrom`: benzerlerin ilk yeri;
 * yoksa hepsi kesin). Benzerler Türkçe ↔ İngilizce karşılıklar ve yazım hatası benzerleridir: ekranda "Benzer" başlığıyla
 */
export function aramaBolumleri<T>(r: { products: readonly T[]; similarFrom?: number }): { kesin: T[]; benzer: T[] } {
  const sinir = Math.max(0, Math.min(r.similarFrom ?? r.products.length, r.products.length));
  return { kesin: r.products.slice(0, sinir), benzer: r.products.slice(sinir) };
}

/**
 * Arama kutusunda Enter'ın ekleyeceği ürün: yalnız seçili kesin sonuç. Kesin sonuç yokken hiçbir şey (KS31 incelemesi:
 * bal ürünü olmayan mağazada "honey" + Enter satışa "Basketball" ekliyordu); benzer dokunarak seçilir
 */
export function enterUrunu<T>(kesin: readonly T[], secili: number): T | null {
  return kesin[secili] ?? null;
}
