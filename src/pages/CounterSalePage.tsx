import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { Button } from '@/components/ui/Button';
import { EmptyState, ErrorState, PageLoading } from '@/components/ui/misc';
import { useCan } from '@/lib/auth';
import { useBoot } from '@/lib/boot';
import { openCounterSale, surenSatis } from '@/lib/counter';
import { useT } from '@/lib/dil';
import { useEk } from '@/lib/profilKapisi';
import { KullaniciHatasi } from '@/lib/uyari-sinifi';

/**
 * Yeni satış (self ve yarı self servisin açılış ekranı, menüde "Satış"): bu cihazın boş tezgâh adisyonunu açar
 * ya da yeniden kullanır ve doğrudan adisyona geçer. Gün açılmamışsa kasaya yönlendiren boş durum. Mağazada önce bu cihazın
 * yarım kalan satışına dönülür (`surenSatis`): başka ekrana gidip gelen kasiyerin okuttukları gözden kaybolmaz.
 */
export default function CounterSalePage() {
  const t = useT();
  const boot = useBoot();
  const can = useCan();
  const navigate = useNavigate();
  const magaza = useEk('magazaSatis');
  const [error, setError] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);
  const started = useRef(-1);

  useEffect(() => {
    // Geliştirmede efekt iki kez çalışır; aynı deneme için tek adisyon açılsın
    if (!boot.day || started.current === attempt) return;
    started.current = attempt;
    const gunId = boot.day.id;
    (magaza ? surenSatis(gunId).then((o) => o ?? openCounterSale()) : openCounterSale())
      .then((o) => navigate(`/adisyon/${o.id}`, { replace: true }))
      .catch((e: unknown) => setError(e ?? new KullaniciHatasi(t('yeniSatis.acilamadi'))));
  }, [boot.day, attempt, magaza, navigate]);

  if (!boot.day) {
    return (
      <div className="grid h-full place-items-center p-4">
        <EmptyState
          art="kapi"
          title={t('yeniSatis.gunAcilmadi')}
          action={
            can('kasa.gun') ? (
              <Button variant="primary" size="lg" onClick={() => navigate('/kasa')}>
                {t('masalar.gunuAc')}
              </Button>
            ) : undefined
          }
        >
          {can('kasa.gun') ? t('yeniSatis.gunuAcin') : t('yeniSatis.yetkiliAcsin')}
        </EmptyState>
      </div>
    );
  }

  if (error != null) {
    return (
      <div className="grid h-full place-items-center p-4">
        <ErrorState
          title={t('yeniSatis.acilamadi')}
          error={error}
          onRetry={() => {
            setError(null);
            setAttempt((n) => n + 1);
          }}
        />
      </div>
    );
  }

  return <PageLoading label={t('yeniSatis.aciliyor')} />;
}
