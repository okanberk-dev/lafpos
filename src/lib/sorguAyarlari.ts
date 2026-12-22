import type { DefaultOptions } from '@tanstack/react-query';

/**
 * Sorguların ve yazmaların ortak ayarı. Kasada ve kafe ağındaki tabletlerde istek internete değil kasanın kendi sunucusuna
 * gider: `networkMode: 'always'` olmadan, bilgisayarın ağı düşünce (kablo, Wi-Fi) tarayıcı "çevrimdışı" der ve satış dahil
 * her istek ağ gelene kadar sessizce bekletilirdi. Sunucuya gerçekten ulaşılamıyorsa istek hata verir, ekranlar onu zaten
 * söyler. AsilPOS Uzaktan internete gider: orada bekletme kalır. `refetchOnReconnect` 'always' ile varsayılanda kapanır,
 * bugünkü gibi açık yazılır
 */
export function sorguAyarlari(uzaktan: boolean): DefaultOptions {
  const networkMode = uzaktan ? 'online' : 'always';
  return {
    queries: { retry: 1, refetchOnWindowFocus: true, refetchOnReconnect: true, staleTime: 15_000, networkMode },
    mutations: { retry: 0, networkMode },
  };
}
