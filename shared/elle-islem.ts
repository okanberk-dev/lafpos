/**
 * Cihazda alınıp adisyona yazılamayan paranın (K-301, uyarısı kapatıldı) elle işlenmesi: hangi kalem ve tutar cihazın
 * parası, hangisi başka müşterinin. Ödeme penceresi ve sunucu aynı kuralı okur (28 Aralık 2026).
 */

/**
 * Adisyonun elle işlenmeyi bekleyen kısmı: tutar ve fişlerin henüz ödenmemiş kalemleri, adetleriyle. `cari`: cihazın açık
 * hesaba kapattığı kısım, yalnız o müşterinin borcuna yazılabilir
 */
export interface ElleBekleyen {
  tutar: number;
  kalemler: { itemId: string; qty: number }[];
  cari?: number;
}

/**
 * Satırdan ödenen adedin cihazın parasına düşen kısmı, ödeme "Başka yoldan aldım" demiyorsa: önce satırın fişte olmayan
 * adedi ödenir (öbür müşterinin malı aynı satırdadır), onu aşan fişindir. `odenmemis`: satırın bu ödemeden önceki adedi
 */
export const fiseKalanAdet = (qty: number, fisAdedi: number, odenmemis: number): number => Math.min(fisAdedi, Math.max(0, qty - Math.max(0, odenmemis - fisAdedi)));

/**
 * Kalem seçilen ödeme kimin: `cihaz` hepsi fişlerin kalemleri ("Başka yoldan aldım"), `baska` öbür müşterinin olağan
 * ödemesi, `karisik` ikisi birden ya da cihazın aldığından fazlası (ayrı ayrı alınır: birlikte yazılsa alınmamış para
 * alınmış görünürdü)
 */
export function secimKimin(secim: { itemId: string; qty: number }[], tutar: number, bekleyen: ElleBekleyen | undefined, odenmemis: (itemId: string) => number): 'cihaz' | 'baska' | 'karisik' {
  if (!bekleyen || bekleyen.tutar <= 0) return 'baska';
  const fis = new Map(bekleyen.kalemler.map((k) => [k.itemId, k.qty]));
  if (!secim.some((s) => fiseKalanAdet(s.qty, fis.get(s.itemId) ?? 0, odenmemis(s.itemId)) > 0)) return 'baska';
  return tutar <= bekleyen.tutar && secim.every((s) => s.qty <= (fis.get(s.itemId) ?? 0)) ? 'cihaz' : 'karisik';
}

/** Cihazın aldığı para müşterinin borcuna yazılmaz (cihazın açık hesaba kapattığı kısım hariç): para alınmış, borç da kalırdı */
export const elleTuruUygun = (kind: string | undefined, bekleyen: ElleBekleyen | undefined, tutar = 1): boolean => kind !== 'cari' || tutar <= (bekleyen?.cari ?? 0);

/** Ödeme penceresinin tutarı ("Tamamı"nın yazdığı da): cihazda alınan para beklerken yalnız o, yoksa kalan */
export function alinacakTutar(o: { total: number; paid: number; elle?: ElleBekleyen }): number {
  const kalan = Math.max(0, o.total - o.paid);
  const elle = Math.min(kalan, o.elle?.tutar ?? 0);
  return elle > 0 ? elle : kalan;
}
