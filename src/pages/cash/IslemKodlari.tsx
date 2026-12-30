import { useQuery } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import { useState } from 'react';
import { islemKoduCinsAnahtari } from '@shared/islem-kodu';
import { tl } from '@shared/money';
import { islemKoduAcik } from '@shared/profil';
import { fmtTime } from '@shared/time';
import type { IslemKoduSatiri } from '@shared/types';
import { Button } from '@/components/ui/Button';
import { Badge, Card, EmptyState, ErrorState, ListSkeleton } from '@/components/ui/misc';
import { errorMessage, get, getToken } from '@/lib/api';
import { useCan } from '@/lib/auth';
import { useBoot } from '@/lib/boot';
import { cn } from '@/lib/cn';
import { useDilDegeri, useT } from '@/lib/dil';
import { hazirAd } from '@/lib/kafe-dil';
import { toast } from '@/lib/toast';
import { KullaniciHatasi } from '@/lib/uyari-sinifi';

/**
 * Günün işlem kodları (KP-18; docs/09-KENYA-PERAKENDE.md "Kart cihazı belirsiz"): M-Pesa ve kart ödemelerinin kodu, türü,
 * tutarı, saati, kasiyeri ve satış numarası; M-Pesa ekstresi ve kart cihazının gün sonu raporuyla karşılaştırmak için.
 * Yalnız profili varsayılan olmayan kasada ve kasa rakamlarını görene (kör kasaya değil): Türkiye'de bölüm çizilmez, uç hiç
 * çağrılmaz. Bölüm bugün kod soran türü olan kurulumda ya da günde kodun sorulduğu ödeme varken çizilir (liste ödemeye donan
 * bilgiden kurulur: türün ayarı sonradan "Sorulmaz"a çekilse de geçmiş günün listesi görünür). Gün sonu penceresinde ve
 * günün raporunda (ZView)
 */
export function useIslemKodlariAcik(): boolean {
  const boot = useBoot();
  const can = useCan();
  return islemKoduAcik(boot.profil) && can('kasa.rakam') && (can('kasa.gun') || can('rapor.gor'));
}

export function IslemKodlari({ dayId, date, siliniyor = false, className }: { dayId: string; date: string; siliniyor?: boolean; className?: string }) {
  const acik = useIslemKodlariAcik();
  const kodSoranTur = useBoot().paymentMethods.some((m) => !!m.reference);
  const t = useT();
  const dil = useDilDegeri();
  const [indiriliyor, setIndiriliyor] = useState(false);
  const q = useQuery({
    queryKey: ['cash', 'islem-kodlari', dayId],
    queryFn: () => get<{ rows: IslemKoduSatiri[] }>(`/cash/days/${dayId}/islem-kodlari`),
    enabled: acik && !siliniyor,
    staleTime: 15_000,
  });
  if (!acik) return null;
  const rows = q.data?.rows ?? [];
  // Kod soran tür yokken (hiç açılmamış ya da kapatılmış) bölüm yalnız günde kodun sorulduğu ödeme varsa
  if (!kodSoranTur && !rows.length) return null;
  // Önceki günün fişinden değişimle geçen ödeme bugünün ekstresinde yok: karşılaştırılacak ödeme sayılmaz
  const bugunun = rows.filter((r) => !r.exchange);
  const kodsuz = bugunun.filter((r) => !r.reference && !r.refunded).length;
  const indir = async () => {
    setIndiriliyor(true);
    try {
      const res = await fetch(`/api/cash/days/${dayId}/islem-kodlari.csv?dil=${dil}`, { headers: { authorization: `Bearer ${getToken()}` } });
      if (!res.ok) throw new KullaniciHatasi(t('islemKodu.alinamadi'));
      const blob = await res.blob();
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `asilpos-${t('islemKodu.csv.dosya')}-${date}.csv`;
      a.click();
      URL.revokeObjectURL(a.href);
    } catch (e) {
      toast.err(errorMessage(e));
    } finally {
      setIndiriliyor(false);
    }
  };
  return (
    <Card
      className={className}
      title={t('islemKodu.liste')}
      subtitle={rows.length ? t('islemKodu.ozet', { sayi: bugunun.length, kodsuz }) : t('islemKodu.listeAciklama')}
      actions={
        rows.length > 0 && (
          <Button size="sm" icon={<Download className="size-4" />} loading={indiriliyor} onClick={() => void indir()} aria-label={t('islemKodu.disaAktar')} title={t('islemKodu.disaAktar')}>
            <span className="max-sm:sr-only">{t('islemKodu.disaAktar')}</span>
          </Button>
        )
      }
    >
      {q.isPending ? (
        <ListSkeleton rows={2} />
      ) : q.isError && !q.data ? (
        <ErrorState title={t('islemKodu.alinamadi')} error={q.error} onRetry={() => void q.refetch()} retrying={q.isFetching} />
      ) : rows.length === 0 ? (
        <EmptyState compact title={t('islemKodu.bos')} />
      ) : (
        // Satır: kod (yoksa "Kodsuz" uyarı rengiyle), tür ve cins, saat, kasiyer, satış; sağda tutar. İptal edilen ödeme
        // soluk ve üstü çizili tutarla (kodu serbest); değişimle geçen ödeme soluk ve rozetli
        <ul className="divide-y divide-[var(--admin-divider)] text-sm" aria-label={t('islemKodu.liste')}>
          {rows.map((r) => (
            <li key={r.paymentId} className={cn('flex items-start justify-between gap-3 px-4 py-2.5 sm:px-5', (r.refunded || r.exchange) && 'text-muted')}>
              <span className="min-w-0">
                <span className="flex flex-wrap items-center gap-2">
                  {r.reference ? (
                    <span className="tabular font-semibold tracking-wider [overflow-wrap:anywhere]">{r.reference}</span>
                  ) : (
                    <Badge tone="warn">{t('islemKodu.kodsuz')}</Badge>
                  )}
                  {r.exchange && <Badge>{t('islemKodu.degisimden')}</Badge>}
                  {r.refunded && <Badge>{t('islemKodu.iptal')}</Badge>}
                </span>
                <span className="mt-0.5 block text-xs text-muted">
                  {[r.methodName !== t(islemKoduCinsAnahtari(r.kind)) ? `${hazirAd('odeme', r.methodName)} · ${t(islemKoduCinsAnahtari(r.kind))}` : hazirAd('odeme', r.methodName), fmtTime(r.at), r.cashier, r.orderNo != null ? `${t('islemKodu.adisyon')} #${r.orderNo}` : t('islemKodu.tahsilat')]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </span>
              <span className={cn('tabular whitespace-nowrap font-medium', r.refunded && 'line-through')}>{tl(r.amount + r.tip)}</span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
