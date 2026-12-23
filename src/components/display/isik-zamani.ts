/** Karşılamadaki ışığın geçişi (AsilPosKarsilama) bu arayla bir kez, bu sürede */
export const ISIK_ARASI_MS = 30_000;
export const ISIK_GECIS_MS = 2_500;

interface Dinlenen {
  addEventListener(olay: string, dinleyici: () => void): void;
  removeEventListener(olay: string, dinleyici: () => void): void;
}

/**
 * Tek hareket: 30 saniyede bir, ışının içinden kısa bir ışık iner (yalnız dönüşüm ve opaklık, tek ince öğe). Sayfa günlerce
 * açık kalır: sürekli animasyon yok. Sayfa gizliyken ve hareket azaltmada zamanlayıcı hiç kurulmaz; ikisi değişince yeniden
 * bakılır. Döndürdüğü işlev hepsini kaldırır
 */
export function isikZamanlayicisi(gecis: () => void, azalt: Dinlenen & { readonly matches: boolean }, belge: Dinlenen & { readonly hidden: boolean }): () => void {
  let zaman: ReturnType<typeof setInterval> | null = null;
  const kaldir = () => {
    if (zaman) clearInterval(zaman);
    zaman = null;
  };
  const kur = () => {
    kaldir();
    if (!azalt.matches && !belge.hidden) zaman = setInterval(gecis, ISIK_ARASI_MS);
  };
  kur();
  belge.addEventListener('visibilitychange', kur);
  azalt.addEventListener('change', kur);
  return () => {
    kaldir();
    belge.removeEventListener('visibilitychange', kur);
    azalt.removeEventListener('change', kur);
  };
}
