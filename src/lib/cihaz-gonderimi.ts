import { newRequestId, odemeSonucu } from './requestId';

/**
 * Yazarkasaya gönderimin kimliği. Sonucu ekranda görünene dek değişmez, ödeme penceresi kapanıp açılsa da: "Yeniden dene"
 * (K-303) ve elle gönderim aynı kimlikle gider, sunucu ilk gönderimi bulursa ikinci sepet yazmaz, onun sonucunu döner.
 * Gövde değişse de kimlik değişmez: ilk sepetin sonucu öğrenilmeden cihaza başkası gitmez
 */
export interface CihazGonderimi {
  /** `gorulen`: ekran bu kimlikle yazılmış fişi görüyor mu; görüyorsa sonuç bellidir, yeni gönderim yeni kimlik alır */
  kimlik: (orderId: string, gorulen: (id: string) => boolean) => { id: string; yineleme: boolean };
  /** Sonuç kesinleşti: cihazda bu gönderimden ödeme yok ya da ödemesi ekranda karşılandı */
  bitti: () => void;
}

export function cihazGonderimi(yeni: () => string = newRequestId): CihazGonderimi {
  let suren: { orderId: string; id: string } | null = null;
  return {
    kimlik: (orderId, gorulen) => {
      if (suren?.orderId === orderId && !gorulen(suren.id)) return { id: suren.id, yineleme: true };
      suren = { orderId, id: yeni() };
      return { id: suren.id, yineleme: false };
    },
    bitti: () => {
      suren = null;
    },
  };
}

/**
 * Gönderimin hatası "cihazda bu gönderimden ödeme yok" diyor mu: sunucu sepeti yazmadan reddetti (4xx) ya da cihaz kesin
 * reddetti (502 ve cihazın kodu). Yanıt gelmediyse, sonuç sorgulanıyorsa (`okc_unknown`), oturum ve yetki reddinde ve kasa
 * yarıda kaldıysa kimlik saklanır
 */
export const gonderilmedi = (e: { status: number; code: string | null }): boolean => odemeSonucu(e) === 'yazilmadi' || (e.status === 502 && !!e.code && e.code !== 'okc_unknown');
