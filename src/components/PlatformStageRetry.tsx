import { useMutation, useQueryClient } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';
import { etkinDil } from '@shared/dil';
import { PLATFORM_LABEL, type PlatformId, type PlatformOrderDTO, type PlatformStage, type PlatformStageRetryDTO } from '@shared/platforms';
import { Button } from '@/components/ui/Button';
import { Notice } from '@/components/ui/misc';
import { errorMessage, post } from '@/lib/api';
import { useCan } from '@/lib/auth';
import { cn } from '@/lib/cn';
import { type DilAnahtari, t, useDilDegeri, useT } from '@/lib/dil';
import { useKapi } from '@/lib/profilKapisi';
import { REMOTE } from '@/lib/remote';
import { sunucuMetni } from '@/lib/sunucu-metni';
import { toast } from '@/lib/toast';
import { usePlatforms } from './PlatformInbox';

/**
 * Platformun reddettiği teslim aşaması ve "Yeniden dene" (docs/PAKET-PLATFORMLARI.md "Reddedilen aşamayı yeniden deneme"):
 * paketin durduğu yerde, Siparişler'in kartında, adisyonda ve Yönetim › Paket platformları'nın son 12 saatinde. Hangi
 * siparişin aşaması denenebilir, sunucu söyler (`PlatformOrderDTO.stage`); istek ve sonuç da sunucunun
 */

/** Paketi bir sonraki aşamaya geçirebilen kişi (sunucu da denetler), platformla çalışan kasada; Uzaktan'da işlem yok */
export function useAsamaDenenir(): boolean {
  const can = useCan();
  const platformAcik = useKapi('paketPlatform');
  return !REMOTE && platformAcik && (can('paket.yonet') || can('siparis.al'));
}

/**
 * Aşaması reddedilmiş ve yeniden denenebilen siparişler. `enabled`: istek gitsin mi. Bir kez sorulduysa sürer: son platform
 * siparişinin adisyonu kapanınca gelen ret de görünsün
 */
export function useReddedilenler(enabled: boolean): PlatformOrderDTO[] {
  const denenir = useAsamaDenenir();
  const soruldu = useQueryClient().getQueryData(['platforms']) !== undefined;
  const { data } = usePlatforms((enabled || soruldu) && denenir);
  return denenir ? (data?.orders ?? []).filter((o) => o.stage) : [];
}

const ASAMA_ADI: Record<PlatformStage, DilAnahtari> = { hazir: 'sunucu.paket.asama.hazir', yolda: 'sunucu.paket.asama.yolda', teslim: 'sunucu.paket.asama.teslim' };

/** Yanıtın bildirimi, kişinin dilinde: önce kabul edilen aşamalar, sonra duran aşama ve nedeni ya da sıradaki */
export function asamaSonucu(r: PlatformStageRetryDTO, platformId: PlatformId): { ton: 'ok' | 'err' | 'warn' | 'info'; metin: string } {
  const ad = (s: PlatformStage) => t(ASAMA_ADI[s]);
  const platform = PLATFORM_LABEL[platformId];
  const asama = r.step ? ad(r.step) : '';
  const neden = sunucuMetni(etkinDil(), r.reason ?? '');
  const kabul = r.accepted.length ? t('platformAsama.kabulEtti', { platform, asamalar: r.accepted.map(ad).join(', ') }) : null;
  const sirada = r.next ? t('platformAsama.sirada', { asama: ad(r.next) }) : null;
  const cumleler = (...x: (string | null)[]) => x.filter(Boolean).join('. ');
  switch (r.result) {
    case 'accepted':
      return { ton: 'ok', metin: cumleler(kabul, sirada) };
    case 'refused':
      return { ton: 'err', metin: cumleler(kabul, t('platformAsama.reddetti', { platform, asama, neden })) };
    case 'unreachable':
      return { ton: 'warn', metin: cumleler(kabul, t('platformAsama.gonderilemedi', { asama, neden })) };
    case 'early':
      return { ton: 'info', metin: neden };
    case 'passed':
      return { ton: 'ok', metin: sirada ? cumleler(t('platformAsama.zatenSirada', { asama }), sirada) : t('platformAsama.zaten', { asama }) };
    case 'cancelled':
      return { ton: 'info', metin: t('platformAsama.iptal') };
    case 'old':
      return { ton: 'info', metin: t('platformAsama.eski') };
    default:
      return { ton: 'info', metin: t('platformAsama.yok') };
  }
}

/** "Yeniden dene": sonuç bildirimde. Liste yenilenene dek düğme meşgul: kabul edilen aşamaya ikinci kez basılmaz */
export function AsamaDene({ order, className }: { order: PlatformOrderDTO; className?: string }) {
  const tr = useT();
  const qc = useQueryClient();
  const dene = useMutation({
    mutationFn: () => post<PlatformStageRetryDTO>(`/platforms/orders/${order.id}/stage-retry`),
    onSuccess: (r) => {
      const { ton, metin } = asamaSonucu(r, order.platform);
      toast[ton](metin);
    },
    onError: (e) => toast.err(errorMessage(e)),
    onSettled: () => qc.invalidateQueries({ queryKey: ['platforms'] }),
  });
  return (
    <Button
      size="sm"
      className={className}
      icon={<RefreshCw className="size-4" />}
      loading={dene.isPending}
      // Aynı ekranda birden çok olabilir: hangi siparişin olduğu ekran okuyucuya
      aria-label={`${tr('ui.yenidenDene')} · ${PLATFORM_LABEL[order.platform]} ${order.payload.code}`}
      onClick={() => dene.mutate()}
    >
      {tr('ui.yenidenDene')}
    </Button>
  );
}

/**
 * Platformun nedeni ve ne yapılacağı, altında düğme; ulaşılamadığı için kendiliğinden denenen aşamada yalnız durum.
 * `kisa`: nedenin ilk iki satırı ve düğme
 */
export function ReddedilenAsama({ order, kisa, className }: { order: PlatformOrderDTO; kisa?: boolean; className?: string }) {
  const tr = useT();
  const dil = useDilDegeri();
  const auto = !!order.stage?.auto;
  return (
    <Notice tone={auto ? 'warn' : 'danger'} className={className}>
      <p className={cn('break-words font-medium', kisa && 'line-clamp-2')}>{sunucuMetni(dil, order.lastError ?? '')}</p>
      {(auto || !kisa) && <p className="mt-0.5 text-[13px] text-ink-2">{tr(auto ? 'platformAsama.kendiliginden' : 'platformAsama.ipucu')}</p>}
      {!auto && <AsamaDene order={order} className="mt-2" />}
    </Notice>
  );
}

/**
 * Adisyonda, hesabın üstünde: yalnız bu siparişin reddi. `kisa`: telefonda, sepet açılmadan, ürünlerin üstünde (onlara yer
 * kalsın; nedenin tamamı sepette)
 */
export function AdisyonAsamasi({ orderId, kisa }: { orderId: string; kisa?: boolean }) {
  const order = useReddedilenler(true).find((o) => o.orderId === orderId);
  return order ? <ReddedilenAsama order={order} kisa={kisa} className="mx-3 mb-1 mt-3" /> : null;
}
