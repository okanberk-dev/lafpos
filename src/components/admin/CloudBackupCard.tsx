import { useMutation, useQuery } from '@tanstack/react-query';
import { CloudUpload } from 'lucide-react';
import { useState } from 'react';
import { Badge, Card, DefRow } from '@/components/admin/ui';
import { Button } from '@/components/ui/Button';
import { Field, Select } from '@/components/ui/Field';
import { PasswordInput } from '@/components/ui/PasswordInput';
import { Modal } from '@/components/ui/Modal';
import { ErrorState, Notice, Skeleton } from '@/components/ui/misc';
import { errorMessage, get, post } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useDilDegeri, useT } from '@/lib/dil';
import { tarihSaat } from '@/lib/rapor-bicim';
import { sunucuMetni } from '@/lib/sunucu-metni';
import { type Dil, dilEtiketi } from '@shared/dil';
import { toast } from '@/lib/toast';

interface State {
  ready: boolean;
  /** Uzaktan'ın kullanılabilir anahtarı kalmadı (server/sync/yedek.ts `bulutYedegiDurdu`): kart gizlenmez, söyler */
  durdu?: boolean;
  restore: boolean;
  state: { lastAt: number | null; lastName: string | null; lastSize: number | null; lastError: string | null };
}
interface Backup {
  pathname: string;
  size: number;
  at: number;
}

const mb = (b: number, dil: Dil) => `${(b / 1048576).toLocaleString(dilEtiketi(dil), { maximumFractionDigits: 1 })} MB`;

/** Geri yükleme sihirbazı: yedeği seç → uyarıyı oku, PIN'i yaz → AsilPOS yeniden açılır */
function RestoreDialog({ onClose }: { onClose: () => void }) {
  const t = useT();
  const dil = useDilDegeri();
  const [shop, setShop] = useState<string | undefined>(undefined);
  const list = useQuery({ queryKey: ['admin', 'bulut-yedek', 'liste', shop], queryFn: () => post<{ shop: string; dukkanlar: string[]; yedekler: Backup[] }>('/admin/bulut-yedek/liste-dukkan', shop ? { dukkan: shop } : {}) });
  const [picked, setPicked] = useState<Backup | null>(null);
  const [pin, setPin] = useState('');
  const restore = useMutation({
    mutationFn: () => post('/admin/bulut-yedek/geri-yukle', { pathname: picked!.pathname, pin }),
    onSuccess: () => {
      toast.ok(t('ayarlar.bulut.indirildi'));
      // Sunucu kapanıp açılır: oturum ve ekran yenilenir
      setTimeout(() => window.location.reload(), 8000);
      onClose();
    },
  });
  const d = list.data;
  return (
    <Modal
      open
      onClose={onClose}
      title={t('ayarlar.bulut.geriYukle')}
      subtitle={picked ? tarihSaat(picked.at, dil) : t('ayarlar.bulut.sec')}
      footer={
        picked ? (
          <>
            <Button variant="ghost" onClick={() => setPicked(null)}>
              {t('ayarlar.bulut.geri')}
            </Button>
            <Button variant="danger" loading={restore.isPending} disabled={pin.length < 4} onClick={() => restore.mutate()}>
              {t('ayarlar.bulut.don')}
            </Button>
          </>
        ) : (
          <Button variant="ghost" onClick={onClose}>
            {t('ayarlar.vazgec')}
          </Button>
        )
      }
    >
      {!picked ? (
        list.isPending ? (
          <Skeleton className="h-40" />
        ) : list.isError ? (
          <ErrorState compact title={t('ayarlar.bulut.alinamadi')} error={list.error} onRetry={() => void list.refetch()} retrying={list.isFetching} />
        ) : (
          <div className="grid gap-3">
            {d && d.dukkanlar.length > 1 && (
              <Field label={t('ayarlar.bulut.kurulum')} hint={t('ayarlar.bulut.kurulumIpucu')}>
                <Select value={d.shop} onChange={(e) => setShop(e.target.value)}>
                  {d.dukkanlar.map((x) => (
                    <option key={x} value={x}>
                      {x === d.shop ? t('ayarlar.bulut.buListe', { kod: x.slice(0, 8) }) : x.slice(0, 8)}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
            {!d?.yedekler.length ? (
              <p className="text-sm text-muted">{t('ayarlar.bulut.yok')}</p>
            ) : (
              <ul className="divide-y divide-[var(--admin-divider)] overflow-hidden rounded-[var(--r-tile)] border border-line">
                {d.yedekler.map((b) => (
                  <li key={b.pathname}>
                    <button type="button" onClick={() => setPicked(b)} className="flex min-h-11 w-full items-center justify-between gap-3 px-3 py-2.5 text-left hover:bg-hover">
                      <span className="font-medium">{tarihSaat(b.at, dil)}</span>
                      <span className="tabular text-[13px] text-muted">{mb(b.size, dil)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )
      ) : (
        <div className="grid gap-4">
          <Notice tone="warn" title={t('ayarlar.bulut.uyari')}>
            {t('ayarlar.bulut.uyariNot')}
          </Notice>
          <Field label={t('ayarlar.bulut.pin')}>
            <PasswordInput inputMode="numeric" autoComplete="off" wide showLabel={t('ayarlar.bulut.pinGoster')} hideLabel={t('ayarlar.bulut.pinGizle')} maxLength={12} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} />
          </Field>
          {restore.isError && <Notice tone="danger">{errorMessage(restore.error)}</Notice>}
        </div>
      )}
    </Modal>
  );
}

/**
 * Bulut yedeği (Yönetim › Ayarlar ve yedek; server/sync/yedek.ts): günlük yedek şifrelenip AsilPOS Uzaktan'ın özel
 * deposuna gider. Son yüklemenin anı, şimdi yedekle, buluttan geri yükle (yalnız patron, Windows kurulumunda)
 */
export function CloudBackupCard() {
  const t = useT();
  const dil = useDilDegeri();
  const me = useAuth((s) => s.me);
  const q = useQuery({ queryKey: ['admin', 'bulut-yedek'], queryFn: () => get<State>('/admin/bulut-yedek') });
  const [restoring, setRestoring] = useState(false);
  const now = useMutation({
    mutationFn: () => post<{ size: number }>('/admin/bulut-yedek'),
    onSuccess: (r) => {
      toast.ok(t('ayarlar.bulut.yuklendi', { boyut: mb(r.size, dil) }));
      void q.refetch();
    },
    onError: (e) => toast.err(errorMessage(e)),
  });
  const d = q.data;
  const s = d?.state;
  if (d && !d.ready) {
    if (!d.durdu) return null;
    return (
      <Card title={t('ayarlar.bulut.baslik')} subtitle={t('ayarlar.bulut.altBaslik')} actions={<Badge tone="warning" dot>{t('ayarlar.bulut.durdu')}</Badge>}>
        <div className="text-sm" data-bulut-durdu>
          <DefRow label={t('ayarlar.yedek.son')}>{s?.lastAt ? tarihSaat(s.lastAt, dil) : t('ayarlar.henuzYok')}</DefRow>
          <Notice tone="warn" className="mt-3" title={t('ayarlar.bulut.durduBaslik')}>
            {t('ayarlar.bulut.durduNot')}
          </Notice>
        </div>
      </Card>
    );
  }
  return (
    <Card
      title={t('ayarlar.bulut.baslik')}
      subtitle={t('ayarlar.bulut.altBaslik')}
      actions={s ? s.lastError ? <Badge tone="warning" dot>{t('ayarlar.bulut.gidemedi')}</Badge> : s.lastAt ? <Badge tone="success" dot>{t('ayarlar.bulut.acik')}</Badge> : <Badge tone="info" dot>{t('ayarlar.bulut.bekliyor')}</Badge> : undefined}
    >
      {!d ? (
        <Skeleton className="h-24" />
      ) : (
        <div className="text-sm">
          <DefRow label={t('ayarlar.yedek.son')}>{s?.lastAt ? `${tarihSaat(s.lastAt, dil)}${s.lastSize ? ` · ${mb(s.lastSize, dil)}` : ''}` : t('ayarlar.henuzYok')}</DefRow>
          {s?.lastError && <DefRow label={t('ayarlar.bulut.sonHata')}>{sunucuMetni(dil, s.lastError)}</DefRow>}
          <div className="mt-4 flex flex-wrap gap-2">
            <Button icon={<CloudUpload className="size-4" />} loading={now.isPending} onClick={() => now.mutate()}>
              {t('ayarlar.bulut.simdi')}
            </Button>
            {me?.role === 'patron' && d.restore && (
              <Button variant="ghost" onClick={() => setRestoring(true)}>
                {t('ayarlar.bulut.geriYukle')}
              </Button>
            )}
          </div>
        </div>
      )}
      {restoring && <RestoreDialog onClose={() => setRestoring(false)} />}
    </Card>
  );
}
