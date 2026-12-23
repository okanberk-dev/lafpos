/**
 * Adisyon indiriminde hazır nedenin yüzdesi (Yönetim › Ayarlar › Nedenler). Kafede hazır neden her zaman yüzdesini yazar:
 * tek dokunuş, sonra Uygula. Mağazada (`oneri: 'bosa'`) yalnız değer boşken yazar: kasiyerin yazdığı %5, nedene dokununca
 * %15 olmaz. Tutar yazılmışsa tür de değişmez
 */
export function hazirYuzdeYazilir({ yuzde, deger, oneri }: { yuzde: number; deger: number; oneri?: 'bosa' }): boolean {
  return yuzde > 0 && (oneri !== 'bosa' || deger === 0);
}
