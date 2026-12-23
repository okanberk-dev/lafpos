import { useQuery } from '@tanstack/react-query';
import { CircleCheck, Loader2, TriangleAlert } from 'lucide-react';
import { get } from '@/lib/api';
import { useCan } from '@/lib/auth';
import { cn } from '@/lib/cn';
import { useDilDegeri } from '@/lib/dil';
import { type KapanisGuncellemesi as Kapanis, kapanisMetni } from '@shared/kapanis-guncellemesi';

/** Bekçinin isteği alıp kanala sorması ve kurulumun bitmesi beklenirken bu aralıkla sorulur (bu bilgisayardaki dosya) */
const SORMA_MS = 3_000;

/**
 * Gün sonu penceresinin alt satırı (KAPANIŞTA-GÜNCELLE, 4 Aralık 2026): gün kapanınca kasa bekleyen güncellemeyi hemen
 * kurar (server/lib/surum.ts requestUpdateAfterDayClose). Kurulurken "Güncelleme kuruluyor, bilgisayarı kapatmayın (1–2
 * dk)", bitince "Kapatabilirsiniz". Kurulum sırasında sunucu bir dakika kadar kapalıdır: yanıt gelmezken son ileti kalır.
 * Pencere açıkken sayfa kendiliğinden yeni sürüme geçmez (src/lib/buildWatch.ts: açık pencere beklenir); "Bitti"den sonra
 * geçer. Gün kapatan ya da ayar yetkisi olan görür; öbürüne eski not
 */
export function KapanisGuncellemesi({ since }: { since: number }) {
  const can = useCan();
  const dil = useDilDegeri();
  const allowed = can('ayar.yonet') || can('kasa.gun');
  const q = useQuery({
    queryKey: ['guncelleme', 'kapanis', since],
    queryFn: () => get<Kapanis>(`/admin/guncelleme/kapanis?since=${encodeURIComponent(String(since))}`),
    enabled: allowed,
    retry: false,
    // Yalnız kurulunca (ya da güncelleyici yoksa) durulur: "yok" ve "kurulamadı" da sorulmaya devam eder (güncelleyici
    // indirme hatasında 3 dk sonra yeniden dener, pencere yeniden "kuruluyor" der)
    refetchInterval: (query) => (query.state.data?.asama === 'bitti' || query.state.data?.asama === 'desteklenmiyor' ? false : SORMA_MS),
    refetchIntervalInBackground: true,
  });
  const { ton, metin } = kapanisMetni(allowed ? (q.data?.asama ?? null) : null, q.data?.yeni ?? null, dil);
  const Icon = { tamam: CircleCheck, hata: TriangleAlert, kur: Loader2, bekle: Loader2, not: null }[ton];
  return (
    <p
      role="status"
      aria-live="polite"
      data-kapanis-guncellemesi={q.data?.asama ?? ''}
      className={cn(
        'flex items-start gap-1.5 text-pretty text-xs sm:flex-1',
        ton === 'kur' ? 'font-semibold text-warning-ink' : ton === 'tamam' ? 'font-semibold text-success-ink' : ton === 'hata' ? 'text-ink-2' : 'text-muted',
      )}
    >
      {Icon && <Icon aria-hidden="true" className={cn('mt-px size-3.5 shrink-0', (ton === 'kur' || ton === 'bekle') && 'animate-spin motion-reduce:animate-none')} />}
      <span>{metin}</span>
    </p>
  );
}
