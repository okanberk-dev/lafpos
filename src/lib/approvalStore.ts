import { create } from 'zustand';
import { type DilAnahtari, etkinDil, sozlukteVar, t, VARSAYILAN_DIL } from '@shared/dil';
import type { Permission } from '@shared/permissions';
import { ApiError, errorMessage } from './api';
import type { Okutma } from './okuyucu/algilayici';
import { onSessionEnd } from './sessionEnd';

/**
 * Yetkili onayının durumu (pencere approval.tsx'te): sunucu 403 `approval_required` dönünce PIN sorulur, istek
 * `approverPin` ile tekrarlanır. Yanlış PIN'de pencere açık kalır; ileti kırmızı uyarı olur ve PIN alanı boşalır
 * (`attempt` her soruda artar). İleti ve hata ekranın dilinde (`errorMessage`): Türkçede sunucunun cümlesi aynen, başka
 * dilde koddan (`hata.approval_required`, `hata.approval_invalid`; KS07); yetki adı ve konu yoksa `onay.patronGerekir`
 */
export interface ApprovalPending {
  message: string;
  permission: Permission | null;
  /**
   * Pencerenin konusu (sözlük anahtarı), yetkinin adı işlemi anlatmıyorsa: sunucu `konu` gönderir (ör. işlem kodunun
   * yeniden kullanımı `odeme.iade` ister ama ödeme iptali değildir; server/lib/auth.ts `need`). Yoksa yetkinin adı
   */
  konu: DilAnahtari | null;
  resolve: (pin: string | null) => void;
  /** Önceki denemenin hatası (yanlış PIN, yetkisiz kişi, çok deneme); ilk soruda null */
  error: string | null;
  /** Bu pencerede kaçıncı soru: PIN alanı her yeni soruda boşalır (aynı hata iki kez gelse de) */
  attempt: number;
  /** Neyin onaylandığı (ör. ürün ve yazılan fiyat); çağıran verirse uyarının altında yazar */
  ayrinti?: string;
  /** Pencere açıkken okutulanı çağıran alır (satışın sırasına koyar; tam okunmayan `eksik` de gelir); verilmezse okutma uyarıyla düşer */
  okutma?: (o: Okutma) => void;
}

/** İşlemi başlatanın pencereye kattıkları */
export type OnayEki = Pick<ApprovalPending, 'ayrinti' | 'okutma'>;

export const useApproval = create<{ pending: ApprovalPending | null; close: () => void }>((set) => ({
  pending: null,
  close: () => set({ pending: null }),
}));

function askPin(message: string, permission: Permission | null, konu: DilAnahtari | null, error: string | null, ek?: OnayEki): Promise<string | null> {
  return new Promise((resolve) => {
    const prev = useApproval.getState().pending;
    useApproval.setState({ pending: { message, permission, konu, resolve, error, attempt: (prev?.attempt ?? 0) + 1, ...ek } });
  });
}

/** `fn` yetki isterse PIN sorup yeniden dener. Kullanıcı vazgeçerse (ya da oturum kapanırsa) null döner. */
export async function withApproval<T>(fn: (approverPin?: string) => Promise<T>, ek?: OnayEki): Promise<T | null> {
  try {
    return await fn();
  } catch (e) {
    if (!(e instanceof ApiError) || e.code !== 'approval_required') throw e;
    const permission = (e.data.permission as Permission) ?? null;
    const konu = typeof e.data.konu === 'string' && sozlukteVar(e.data.konu) ? e.data.konu : null;
    // Yetki adı ve konu yoksa onay yalnız patronun PIN'iyle geçer (sunucuda patronOnayi): başka dilde genel "yetkili" cümlesi
    // yanıltır, sahibi istenir. Türkçede sunucunun cümlesi aynen
    const message = !permission && !konu && etkinDil() !== VARSAYILAN_DIL ? t('onay.patronGerekir') : errorMessage(e);
    let error: string | null = null;
    for (;;) {
      const pin = await askPin(message, permission, konu, error, ek);
      if (!pin) return null;
      try {
        const result = await fn(pin);
        useApproval.getState().close();
        return result;
      } catch (err) {
        if (err instanceof ApiError && ['approval_invalid', 'approval_forbidden', 'rate_limited'].includes(err.code ?? '')) {
          error = errorMessage(err);
          continue;
        }
        useApproval.getState().close();
        throw err;
      }
    }
  }
}

/** Bekleyen PIN sorusundan vazgeçilir (oturum kapandı) */
export function cancelApproval() {
  const p = useApproval.getState().pending;
  if (!p) return;
  useApproval.setState({ pending: null });
  p.resolve(null);
}

onSessionEnd(cancelApproval);
