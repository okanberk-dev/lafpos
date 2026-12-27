import { useQuery } from '@tanstack/react-query';
import { ArrowUpRight } from 'lucide-react';
import { useNavigate } from 'react-router';
import { tl } from '@shared/money';
import type { OkcBekleyenDTO } from '@shared/types';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/admin/ui';
import { acikSatisEtiketi } from '@/lib/acik-satis';
import { get } from '@/lib/api';
import { useCan } from '@/lib/auth';
import { useDilDegeri, useT } from '@/lib/dil';
import { useSepetIptal } from '@/lib/okc-sepet';
import { useEk } from '@/lib/profilKapisi';
import { tarihSaat } from '@/lib/rapor-bicim';
import { REMOTE } from '@/lib/remote';
import { joinMeta } from '@/lib/text';

/**
 * Cihazda sonucu beklenen hesaplar: yalnız varsa görünür, eğitim cihazınınkiler gelmez. Bekleyen sepet eskiden yalnız kendi
 * adisyonunun ödeme penceresinde görünüyordu; cihaz bilgisi değişikliğini ve gün sonunu bekleten hesap bulunamıyordu.
 * Adisyonu kapanmış olan da listede (o da bekletir). Satırdan adisyon açılır (dönüş buraya) ve sepet, ödeme penceresindeki
 * yolla iptal edilir. Yetkisi olmayan düğmeyi görmez; kör kasada tutar gelmez
 */
export function OkcBekleyenler() {
  const t = useT();
  const dil = useDilDegeri();
  const magaza = useEk('magazaSatis');
  const can = useCan();
  const navigate = useNavigate();
  const { iptal, iptalEdilen } = useSepetIptal();
  const q = useQuery({
    queryKey: ['okc', 'bekleyenler'],
    queryFn: () => get<OkcBekleyenDTO[]>('/okc/bekleyenler'),
    enabled: !REMOTE,
    refetchInterval: (x) => (x.state.data?.length ? 10_000 : false),
  });
  const rows = q.data ?? [];
  if (!rows.length) return null;
  const acar = can('siparis.al') || can('odeme.al');
  return (
    <Card title={t('yazarkasa.bekleyen.baslik')} subtitle={t('yazarkasa.bekleyen.not')}>
      <ul className="divide-y divide-[var(--admin-divider)]">
        {rows.map((r) => {
          const ad = acikSatisEtiketi(r, dil, magaza);
          return (
            // Dar ekranda düğmeler hesabın altına iner; ad iki kelimelik sütuna ezilmez
            <li key={r.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3 first:pt-0 last:pb-0">
              <span className="min-w-0 flex-1 basis-52 text-sm">
                <span className="block font-medium text-[var(--admin-text)] [overflow-wrap:anywhere]">
                  <span className="tabular">#{r.no}</span> · {ad}
                </span>
                <span className="tabular mt-0.5 block text-xs text-[var(--admin-text-mute)]">
                  {joinMeta([r.amount != null ? tl(r.amount) : null, tarihSaat(r.createdAt, dil), r.acik ? null : t('yazarkasa.bekleyen.kapali')])}
                </span>
              </span>
              <span className="flex flex-wrap gap-2 max-sm:w-full max-sm:[&>*]:grow">
                {acar && (
                  <Button size="sm" variant="secondary" icon={<ArrowUpRight className="size-4" />} aria-label={t('yazarkasa.bekleyen.ac', { no: r.no, ad })} onClick={() => navigate(`/adisyon/${r.orderId}`, { state: { from: 'yazarkasa' } })}>
                    {t('yazarkasa.bekleyen.adisyon')}
                  </Button>
                )}
                {can('odeme.al') && (
                  <Button size="sm" variant="dangerGhost" loading={iptalEdilen === r.id} disabled={!!iptalEdilen} aria-label={t('yazarkasa.bekleyen.iptal', { no: r.no, ad })} onClick={() => void iptal(r.id, r.orderId)}>
                    {t('yazarkasa.sepetiIptal')}
                  </Button>
                )}
              </span>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
