interface Satir {
  voided: boolean;
  complimentary: boolean;
  unitPrice: number;
  basePrice: number;
}

/**
 * Satışın ödenmesini tutan fiyatsız satır (mağaza; 409 `fiyatsiz_satir`, server/services/orders.ts `assertNoUnpricedLine`): 0
 * tutarlı, ürününün de fiyatı girilmemiş. İptal ve ikram satırı ile ürünün fiyatı olup elle sıfırlanmış satır sayılmaz;
 * platformun ve sitenin siparişi kendi fiyatıyla kapanır.
 *
 * Ödeme kaydı olan (alınmış ya da iptal edilmiş) satış da sayılmaz: fiyatsız satır dururken ödeme alınmadığına göre satış bu
 * kuraldan önce ödenmiştir. Ödemesi düzeltilen ya da yeniden açılan satış eskisi gibi ödenir ve kapanır; müşterisi gitmiştir,
 * satırına yeni fiyat yazılmaz. Satış ekranı aynı kuralı ödeme penceresini açmadan önce uygular (PerakendeSatis.tsx)
 */
export function fiyatsizSatir<T extends Satir>(o: { source: string; platform?: string | null; items: readonly T[]; payments: readonly unknown[] }): T | undefined {
  if (o.source !== 'pos' || o.platform || o.payments.length) return undefined;
  return o.items.find((i) => !i.voided && !i.complimentary && i.unitPrice <= 0 && i.basePrice <= 0);
}
