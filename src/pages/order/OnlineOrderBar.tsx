import { Bike, CalendarClock, ChefHat, Globe, PackageCheck, UtensilsCrossed } from 'lucide-react';
import { useState } from 'react';
import { tl } from '@shared/money';
import { fmtTime } from '@shared/time';
import type { OrderDTO } from '@shared/types';
import { Button } from '@/components/ui/Button';
import { post } from '@/lib/api';
import { parcala, useT } from '@/lib/dil';
import { toast } from '@/lib/toast';

type Act = <T>(fn: (approverPin?: string) => Promise<T>, ok?: string) => Promise<T | null>;

const FULFILL = { table: { label: 'onlineSerit.masaya', icon: UtensilsCrossed }, pickup: { label: 'acikSatis.tur.gelal', icon: PackageCheck }, delivery: { label: 'siparisler.kurye', icon: Bike } } as const;

/** Sitede ödenmiş online sipariş: yalnız aşama değişir, tahsilat yok. "Sitede ödendi" yalnız burada (başlıkta yinelenmez) */
export function OnlineOrderBar({ order, act }: { order: OrderDTO; act: Act }) {
  const t = useT();
  const [busy, setBusy] = useState<string | null>(null);
  const f = FULFILL[order.extFulfillment ?? 'pickup'];
  const stage = order.extStage;
  const run = async (action: 'preparing' | 'ready' | 'delivered', ok: string) => {
    setBusy(action);
    // İnternet yokken aşama kasada uygulanır, site internet gelince alır: bildirim bunu söyler
    const r = await act(() => post<{ kuyrukta?: boolean }>(`/sync/online/${order.id}/stage`, { action }));
    if (r?.kuyrukta) toast.warn(t('urunler.bildirim.kuyrukInternet', { durum: ok }));
    else if (r) toast.ok(ok);
    setBusy(null);
  };
  const readyLabel = order.extFulfillment === 'table' ? t('onlineSerit.masayaGoturuldu') : order.extFulfillment === 'delivery' ? t('onlineSerit.kuryeyeVerildi') : t('siparisler.asama.hazir');
  return (
    // Online her ekranda mor (Siparişler'deki "Sitede ödendi" rozetiyle aynı); fuşya "kısmen ödendi" demek.
    // Kenar öteki durum şeritleri (hazır, gönderilmedi) gibi kendi çizgi belirteci
    <div className="border-b border-violet-line bg-violet-soft px-4 py-3">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
        <Globe aria-hidden="true" className="size-4 text-violet-ink" />
        <span className="font-semibold text-violet-ink">
          {parcala(t('onlineSerit.odendi'), { tutar: <span className="tabular">{tl(order.extTotal ?? 0)}</span> })}
        </span>
        <span className="flex-1" />
        <span className="inline-flex items-center gap-2 text-xs">
          <span className="inline-flex items-center gap-1 text-ink-2">
            <f.icon aria-hidden="true" className="size-3.5" /> {t(f.label)}
          </span>
          {/* Planlı saat zamandır: sarı (bar ekranındaki planlı saatle aynı dil) */}
          {order.scheduledFor && (
            <span className="tabular inline-flex items-center gap-1 font-medium text-warning-ink">
              <CalendarClock aria-hidden="true" className="size-3.5" />
              {fmtTime(Date.parse(order.scheduledFor))}
            </span>
          )}
        </span>
      </div>
      {order.status === 'acik' && (
        <div className="mt-2 flex flex-wrap gap-2">
          {stage === 'new' && (
            <Button size="sm" icon={<ChefHat className="size-4" />} loading={busy === 'preparing'} onClick={() => run('preparing', t('siparisler.asama.hazirlaniyor'))}>
              {t('siparisler.asama.hazirlaniyor')}
            </Button>
          )}
          {(stage === 'new' || stage === 'preparing') && (
            <Button size="sm" variant="primary" loading={busy === 'ready'} onClick={() => run('ready', readyLabel)}>
              {readyLabel}
            </Button>
          )}
          {stage === 'ready' && order.extFulfillment === 'pickup' && (
            <Button size="sm" variant="primary" loading={busy === 'delivered'} onClick={() => run('delivered', t('siparisler.teslimEdildi'))}>
              {t('siparisler.teslimEdildi')}
            </Button>
          )}
        </div>
      )}
      {order.status === 'kapali' && stage === 'gone' && (
        <p className="mt-2 text-sm font-medium text-ink-2">{t('onlineSerit.sitedenKalkti')}</p>
      )}
      <p className="mt-1.5 text-xs text-muted">{t('onlineSerit.tahsilYok')}</p>
    </div>
  );
}
