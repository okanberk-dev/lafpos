/**
 * Temiz başlangıcın yazılı onayı (server/services/deneme-temiz.ts, src/components/admin/StokluBitir.tsx): patron, stoğun da
 * silineceğini bu sözü yazarak onaylar. Büyük küçük harf, noktalı İ ve boşluk sayısı fark etmez; iki dilin sözü de geçer
 * (klavyesinde İ olmayan kasa da yazabilir)
 */
export const TEMIZ_SOZLERI = { tr: 'STOKU SİL', en: 'DELETE STOCK' } as const;

const sade = (s: string) => s.normalize('NFKC').trim().replace(/\s+/g, ' ').replace(/i\u0307|[iıİ]/g, 'I').toUpperCase();

export const temizSozuMu = (soz: string | null | undefined): boolean => typeof soz === 'string' && Object.values(TEMIZ_SOZLERI).some((x) => sade(x) === sade(soz));
