import type { BootstrapDTO, OrderItemDTO, ProductDTO, Size } from '@shared/types';
import { satistaGorunur } from '@shared/urun-kaynagi';
import { editingPicks, missingChoice, pendingIssue, productGroups } from './boot';
import type { PendingLine } from './cart';

/**
 * Gönderilmiş kalemin "Bir daha"sı (SEC-4, docs/08-POS-ARASTIRMA.md): aynı ürün, boy, seçenek ve notla bir adet,
 * gönderilmemişlere eklenir; fiyatı sunucu bugünkü menüden yeniden hesaplar (happy hour dahil). Kalem aynısıyla
 * yinelenemiyorsa `null` döner ve düğme çizilmez:
 * - ürünü olmayan kalem (platform ve site satırı, silinen ürün) ve servis kalemi (kuver, servis ücreti),
 * - satış ekranında olmayan ürün (POS'ta gizli, şubenin menüsünden kaldırılmış): ürün ızgarasından da eklenemez,
 * - fiyatı elle girilmiş kalem ve açık fiyatlı ürün: aynı fiyat yeniden yetki ister, menü fiyatıyla sessizce eklenmez,
 * - boyu artık olmayan kalem (ürün tek boya indi ya da iki boya çıktı): sunucu boyu değiştirirdi, "aynısı" olmazdı,
 * - seçeneği kalkan kalem (seçenek ya da grubu kapandı, grup üründen çıkarıldı), seçimi grubun bugünkü sınırını aşan
 *   kalem (sayaçlı seçeneğin en çok adedi ya da çok seçimli grubun en çok seçimi düştü, grup tek seçimliğe döndü) ve
 *   ürüne sonradan bağlanan zorunlu grupta seçimi olmayan kalem: sunucu satırı reddederdi (400 `option_invalid`,
 *   `option_required` ya da 409), aynı gönderimdeki bütün bekleyen satırlar da takılırdı. Karar sepetin
 *   `pendingIssue`'su, gönderilmemiş satırla aynı kural. Sonradan bağlanan zorunlu grubun satıştaki varsayılanı
 *   (Orta) olsa da düğme yok (`missingChoice`): sunucu onu kasiyere sorulmadan yazardı; ızgaradan eklenen ürün bu
 *   seçimi pencerede sorar (`needsChoice`), "aynısı" da tanımsız.
 * Tükenen ürün ya da kalemin açıkça seçtiği tükenen seçenek (Yulaf) `tukendi: true` ile döner: düğme görünür ama
 * kapalıdır, kasiyer nedenini okur. Seçenekse adı `tukenenSecenek`'te ("Yulaf tükendi"); ürünün kendisi tükendiyse null.
 * İsteğe bağlı grubun tükenen varsayılanı (Normal süt) engel değil: gönderim onu çıkarır, sunucu o grubu boş yazar.
 * İkram ya da indirim yinelenmez (ikisi de nedenli ve denetim kayıtlı işlemdir): yeni kalem menü fiyatıyla gelir.
 * Adisyonun kendisine bakılmaz: düğmeyi yalnız sipariş alınabilen adisyonda ve paket platformu siparişi değilken
 * çizmek kalem penceresinin işi (CartPanel `ItemSheet`).
 */
export function birDahaSatiri(
  boot: Pick<BootstrapDTO, 'products' | 'optionGroups'>,
  item: OrderItemDTO,
): { line: Omit<PendingLine, 'key'>; product: ProductDTO; tukendi: boolean; tukenenSecenek: string | null } | null {
  if (item.voided || item.isService || !item.productId) return null;
  const product = boot.products.find((p) => p.id === item.productId);
  if (!product || !satistaGorunur(product)) return null;
  if (product.price === 0 || elleFiyatli(item)) return null;
  if (simdikiBoy(product, item.size) !== item.size) return null;
  const options = item.options.map((o) => ({ itemId: o.itemId, qty: o.qty }));
  const sorun = pendingIssue(boot, product, options);
  if (sorun && sorun.kind !== 'tukendi') return null;
  if (missingChoice(productGroups(boot, product), editingPicks(options))) return null;
  return {
    line: { productId: product.id, size: item.size, qty: 1, options, note: item.note ?? '' },
    product,
    tukendi: !product.active || !!sorun,
    tukenenSecenek: product.active && sorun ? sorun.item.name : null,
  };
}

/** Sunucunun `normalizeSize` kuralı: tek fiyatlı ürün TEK, iki fiyatlı ürün M ya da L */
function simdikiBoy(p: Pick<ProductDTO, 'priceL'>, size: Size): Size {
  if (p.priceL == null) return 'TEK';
  return size === 'L' ? 'L' : 'M';
}

/**
 * Birim fiyat elle mi girildi: sunucu happy hour'u yalnız elle fiyat yokken uygular, öyleyse happy hour'suz kalemde
 * birim fiyat taban fiyat ile seçenek farklarının toplamıdır; değilse fiyat elle yazılmıştır
 */
function elleFiyatli(item: Pick<OrderItemDTO, 'happyHour' | 'unitPrice' | 'basePrice' | 'options'>): boolean {
  if (item.happyHour) return false;
  return item.unitPrice !== item.basePrice + item.options.reduce((a, o) => a + o.price * o.qty, 0);
}
