import { create } from 'zustand';
import type { PaymentMethodDTO } from '@shared/types';
import { newRequestId, odemeSonucu } from './requestId';

/** Süren cihaz gönderimi */
export interface Gonderim {
  id: string;
  /** "Ödemeyi al" ile giden sepet: sonuç gelince sonuç ekranı (para üstü) bununla çizilir */
  auto: { amount: number; given: number | null; methodName: string } | null;
  /** Yanıt gelmedi (K-303): cihaz ödemeyi almış olabilir; fişi görünene dek uyarı durur */
  belirsizAt: number | null;
}
/** Gönderilen ödeme isteği: yanıtı gelmezse olduğu gibi yinelenir; sonuç ekranı da ekrandaki girdilerden değil buradan yazılır */
export interface OdemeIstegi {
  method: PaymentMethodDTO;
  tip: number;
  given: number | null;
  refGovdesi: () => object;
  /** "Yine de kullan" işareti; isteği başka pencere yinelese de istek kendi işaretini okur */
  asma: { current: boolean };
  govde: Record<string, unknown> & { requestId: string };
}
/** Adisyonun sonucu öğrenilmemiş işleri: cihaza giden sepet (K-303) ve yanıtı gelmeyen ödeme isteği (K-306) */
export interface Bekleyen<Istek = unknown> {
  gonderim: Gonderim | null;
  odeme: { at: number; istek: Istek } | null;
}

/**
 * Sonucu öğrenilmemiş para işleri, adisyon başına (28 Aralık 2026). Ödeme penceresinin dışında durur: pencere kapansa, başka
 * adisyona gidilse de kaybolmaz; yalnız sonuçla biter. Yalnız bellekte: sayfa yeniden yüklenince her şey kasadan okunur.
 *
 * Gönderimin kimliği sonucu ekranda karşılanana dek değişmez: "Yeniden dene" (K-303), bağlantı geri gelince yapılan ilk dokunuş
 * ve elle gönderim aynı kimlikle gider; sunucu ilk gönderimi bulursa ikinci sepet yazmaz, onun sonucunu döner. Fişin listede
 * görünmesi yetmez: sonucu karşılanmadan yeni kimlik verilse aynı dokunuş ikinci sepeti yollardı. Asistanın ödemesi de aynı
 * depoyu kullanır (src/lib/kasa-asistan.ts): sonucu bilinmeyen isteğini kendisi yinelemez, pencere aynı kimlikle sürdürür
 */
export const useBekleyenler = create<{ kayitlar: Record<string, Bekleyen> }>(() => ({ kayitlar: {} }));

const BOS: Bekleyen = { gonderim: null, odeme: null };
export const bekleyenOku = (orderId: string): Bekleyen => useBekleyenler.getState().kayitlar[orderId] ?? BOS;
function yaz(orderId: string, degisen: Partial<Bekleyen>): void {
  useBekleyenler.setState(({ kayitlar }) => {
    const yeni = { ...(kayitlar[orderId] ?? BOS), ...degisen };
    const { [orderId]: _eski, ...kalan } = kayitlar;
    return { kayitlar: yeni.gonderim || yeni.odeme ? { ...kalan, [orderId]: yeni } : kalan };
  });
}

/** Bu adisyonun gönderim kimliği: sonucu öğrenilmemiş gönderim varsa onunki (`yineleme`), yoksa yenisi */
export function gonderimKimligi(orderId: string, yeni: () => string = newRequestId): { id: string; yineleme: boolean } {
  const suren = bekleyenOku(orderId).gonderim;
  if (suren) return { id: suren.id, yineleme: true };
  const id = yeni();
  yaz(orderId, { gonderim: { id, auto: null, belirsizAt: null } });
  return { id, yineleme: false };
}
/** Süren gönderime not düşer; sonucu bu arada karşılandıysa (kimlik değişti) hiçbir şey yazmaz */
export function gonderimYaz(orderId: string, id: string, degisen: Partial<Omit<Gonderim, 'id'>>): void {
  const g = bekleyenOku(orderId).gonderim;
  if (g?.id === id) yaz(orderId, { gonderim: { ...g, ...degisen } });
}
/** Sonuç kesinleşti: cihazda bu gönderimden ödeme yok ya da ödemesi ekranda karşılandı */
export const gonderimBitti = (orderId: string): void => yaz(orderId, { gonderim: null });
/** Yanıtı gelmeyen ödeme isteği (K-306); `null`: sonucu belli oldu */
export const odemeBekliyor = (orderId: string, odeme: Bekleyen['odeme']): void => yaz(orderId, { odeme });

/**
 * Gönderimin hatası "cihazda bu gönderimden ödeme yok" diyor mu: sunucu sepeti yazmadan reddetti (4xx) ya da cihaz kesin
 * reddetti (502 ve cihazın kodu). Yanıt gelmediyse, sonuç sorgulanıyorsa (`okc_unknown`), oturum ve yetki reddinde ve kasa
 * yarıda kaldıysa kimlik saklanır
 */
export const gonderilmedi = (e: { status: number; code: string | null }): boolean => odemeSonucu(e) === 'yazilmadi' || (e.status === 502 && !!e.code && e.code !== 'okc_unknown');
