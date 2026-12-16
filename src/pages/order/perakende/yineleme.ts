// Göreli yol: sunucunun tsconfig'i (testler) `@/` takma adını bilmez
import { ApiError } from '../../../lib/api';

/** Yanıt alınamadı (bağlantı): istek sunucuya ulaşmış ve işlenmiş olabilir */
export const baglantiHatasi = (e: unknown) => e instanceof ApiError && e.status === 0;

/**
 * Sunucunun yanıtı eksiksiz alınamadı: bağlantı hatası ya da `ApiError` olmayan hata. İkincisi gövdesi okunurken kopan
 * yanıttır (src/lib/api.ts gövdeyi `res.text()` ile okur, o `TypeError` atar): sunucu yazmış olabilir. Sunucunun kendi yanıtı
 * (`ApiError`, durum > 0) değildir
 */
export const yanitAlinamadi = (e: unknown) => !(e instanceof ApiError) || e.status === 0;

/** Yinelemeler arası bekleme (ms): ilki çabuk, sonra seyrekleşir; en çok 5 saniyede bir */
export const YINELEME_MS = [800, 2000, 4000, 5000] as const;

export interface YinelemeSecenegi {
  /** false dönerse (ekran kapandı) yineleme durur, son hata atılır */
  surer?: () => boolean;
  /** İlk bağlantı hatasında bir kez: kasiyere bildirim */
  koptu?: () => void;
  bekle?: (ms: number) => Promise<void>;
}

/**
 * İstek kimliği taşıyan isteği sunucunun yanıtı gelene dek yineler (KS05; satırın adedi ve iptali, kalem ekleme): yanıt
 * alınamayınca (bağlantı hatası, gövdesi yolda kesilen yanıt; `yanitAlinamadi`) aynı işlev (aynı kimlikli gövde) yeniden
 * çağrılır; sunucu ilk isteği yazdıysa yinelemeyi tanır, yazmaz, satışın güncel hâlini döner (server/services/satir-istegi.ts,
 * server/routes/pos.ts `firstSend`). Sunucunun her yanıtı (başarı ya da hata) yinelemeyi bitirir. Yalnız kimlikli istekler için: kimliksiz istek yinelenince ikinci kez yazılabilir
 */
export async function yanitGelenedek<T>(fn: () => Promise<T>, { surer = () => true, koptu, bekle = (ms) => new Promise((r) => setTimeout(r, ms)) }: YinelemeSecenegi = {}): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await fn();
    } catch (e) {
      if (!yanitAlinamadi(e) || !surer()) throw e;
      if (i === 0) koptu?.();
      await bekle(YINELEME_MS[Math.min(i, YINELEME_MS.length - 1)]!);
      if (!surer()) throw e;
    }
  }
}
