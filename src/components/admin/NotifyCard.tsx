import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { paraSimgesi } from '@shared/money';
import { Badge, Card } from '@/components/admin/ui';
import { Button } from '@/components/ui/Button';
import { Field, NumberInput, Toggle } from '@/components/ui/Field';
import { ErrorState, Skeleton } from '@/components/ui/misc';
import { errorMessage, get, post, put } from '@/lib/api';
import { useBoot } from '@/lib/boot';
import { useT } from '@/lib/dil';
import { toast } from '@/lib/toast';

interface NotifySettings {
  enabled: boolean;
  voidMin: number;
  compMin: number;
  cashDiffMin: number;
  internetMin: number;
  pavo: boolean;
  kapanis: boolean;
}

const KEY = ['sync', 'bildirim'];

/**
 * Telefon bildirimleri (Yönetim › Ağ ve uzaktan erişim): hangi olayın patronun telefonuna gideceği ve eşikleri
 * (server/sync/bildirim.ts). Telefonda bildirimi patron AsilPOS Uzaktan › Merkez'de açar. Kapanış saati bildirimi
 * Ayarlar'daki kapanış saatine bağlı: saat girilmemişse anahtar açık olsa da bir şey gitmez, altında nereden girileceği.
 * lafmaliyet'e gitmeyen gün sonunun (`lafmaliyet`) anahtarı yok: bildirim açıkken her zaman gider, kartta tek satır
 */
export function NotifyCard() {
  const t = useT();
  const qc = useQueryClient();
  const closingTime = useBoot().settings.closingTime ?? null;
  const q = useQuery({ queryKey: KEY, queryFn: () => get<{ ready: boolean; settings: NotifySettings; pending: number }>('/sync/bildirim') });
  const save = useMutation({
    mutationFn: (patch: Partial<NotifySettings>) => put('/sync/bildirim', patch),
    onSuccess: () => void qc.invalidateQueries({ queryKey: KEY }),
    onError: (e) => toast.err(errorMessage(e)),
  });
  const test = useMutation({
    mutationFn: () => post<{ pending: number }>('/sync/bildirim/dene'),
    onSuccess: (r) => toast.ok(r.pending ? t('ag.bildirim.denemeBekliyor') : t('ag.bildirim.denemeGitti')),
    onError: (e) => toast.err(errorMessage(e)),
  });
  const d = q.data;
  const s = d?.settings;
  // Tutarlar TL olarak yazılır, kuruş saklanır
  const tlField = (label: string, key: 'voidMin' | 'compMin' | 'cashDiffMin') =>
    s && (
      <Field label={label}>
        <NumberInput value={s[key] / 100} min={0} max={1_000_000} fallback={s[key] / 100} disabled={!s.enabled} onCommit={(v) => save.mutate({ [key]: Math.round(v * 100) })} />
      </Field>
    );
  return (
    <Card
      title={t('ag.bildirim.baslik')}
      subtitle={t('ag.bildirim.altBaslik')}
      actions={d ? d.ready ? s?.enabled ? <Badge tone="success" dot>{t('ag.acik')}</Badge> : <Badge>{t('ag.kapali')}</Badge> : <Badge>{t('ag.bildirim.uzaktanYok')}</Badge> : undefined}
    >
      {q.isError ? (
        <ErrorState title={t('ag.bildirim.alinamadi')} error={q.error} onRetry={() => void q.refetch()} retrying={q.isFetching} />
      ) : !s ? (
        <Skeleton className="h-32" />
      ) : (
        <div className="grid gap-4">
          <Toggle checked={s.enabled} onChange={(v) => save.mutate({ enabled: v })} label={t('ag.bildirim.gonder')} disabled={!d?.ready} />
          <div className="grid gap-3 sm:grid-cols-2">
            {tlField(t('ag.bildirim.iptal', { simge: paraSimgesi() }), 'voidMin')}
            {tlField(t('ag.bildirim.ikram', { simge: paraSimgesi() }), 'compMin')}
            {tlField(t('ag.bildirim.kasaFarki', { simge: paraSimgesi() }), 'cashDiffMin')}
            <Field label={t('ag.bildirim.internet')}>
              <NumberInput value={s.internetMin} min={1} max={1440} fallback={s.internetMin} disabled={!s.enabled} onCommit={(v) => save.mutate({ internetMin: Math.round(v) })} />
            </Field>
          </div>
          <Toggle checked={s.pavo} onChange={(v) => save.mutate({ pavo: v })} label={t('ag.bildirim.pavo')} disabled={!s.enabled} />
          <Toggle
            checked={s.kapanis}
            onChange={(v) => save.mutate({ kapanis: v })}
            label={t('ag.bildirim.kapanis')}
            hint={closingTime ? t('ag.bildirim.kapanisIpucu', { saat: closingTime }) : t('ag.bildirim.kapanisYok')}
            disabled={!s.enabled}
          />
          <p className="text-[13px] text-muted">{t('ag.bildirim.panel')}</p>
          <div>
            <Button variant="secondary" loading={test.isPending} disabled={!d?.ready || !s.enabled} onClick={() => test.mutate()}>
              {t('ag.bildirim.dene')}
            </Button>
            {d.pending > 0 && <p className="mt-2 text-[13px] text-muted">{t('ag.bildirim.bekliyor', { sayi: d.pending })}</p>}
          </div>
        </div>
      )}
    </Card>
  );
}
