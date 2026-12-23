// Göreli yol: sunucunun tsconfig'i (testler) `@/` takma adını bilmez
import { ApiError } from '../../../lib/api';
import { yanitAlinamadi } from './yineleme';

/** Değişim isteğinin sonucu bilinmiyor: yanıt alınamadı ya da sunucu hata verdi (5xx). Sunucu yazmış olabilir */
export const sonucBilinmiyor = (e: unknown): boolean => yanitAlinamadi(e) || (e instanceof ApiError && e.status >= 500);

/**
 * "Değişimi bitir" penceresinin ön izlemesi. `goster`: ödeme alanları çizilir; `hazir`: tutarlar bitirmeye uygun. İstek
 * yoldayken ve sonucu bilinmezken eldeki ön izleme geçerlidir: değişim yazıldıysa satırlar iade edilmiştir, yenilenen ön izleme
 * reddedilir ama aynı kimlikli istek ilk sonucu verir (server/services/degisim.ts); alanlar ve düğme kapanmaz
 */
export function onizlemeDurumu(q: { data: unknown; isError: boolean; isFetching: boolean }, istek: { mesgul: boolean; belirsiz: boolean }): { goster: boolean; hazir: boolean } {
  const goster = !!q.data && (!q.isError || istek.mesgul || istek.belirsiz);
  return { goster, hazir: goster && (istek.belirsiz || (!q.isError && !q.isFetching)) };
}
