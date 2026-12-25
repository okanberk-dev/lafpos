import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ShieldAlert, WifiOff } from 'lucide-react';
import { fmtTime } from '@shared/time';
import type { BootstrapDTO, NetAddressDTO, NetworkInfoDTO } from '@shared/types';
import { Badge, Card, CARD, CODE, DefRow, EmptyState, LABEL, PageHeader, SetupNotes, TONE_SOFT } from '@/components/admin/ui';
import { NotifyCard } from '@/components/admin/NotifyCard';
import { QrCode } from '@/components/QrCode';
import { Toggle } from '@/components/ui/Field';
import { ErrorState, Notice, Skeleton } from '@/components/ui/misc';
import { Terim } from '@/components/ui/Terim';
import { uyariMetni } from '@/lib/anomali-metni';
import { errorMessage, get, post, put } from '@/lib/api';
import { useAuth, useCan } from '@/lib/auth';
import { useBoot } from '@/lib/boot';
import { parcala, useDilDegeri, useT } from '@/lib/dil';
import { sunucuMetni } from '@/lib/sunucu-metni';
import { tarihSaat } from '@/lib/rapor-bicim';
import { useKapi } from '@/lib/profilKapisi';
import { REMOTE } from '@/lib/remote';
import { toast } from '@/lib/toast';
import { Button } from '@/components/ui/Button';
import { cn } from '@/lib/cn';

/**
 * Karekod ve adres yan yana; telefonda alt alta. `off`: sunucu bu adresi dinlemiyor (ASILPOS_HOST): karekod çizilmez,
 * adres soluk (okutulan adres açılmazdı); yerine ne zaman çalışacağı yazar
 */
function Address({ item, off, children }: { item: NetAddressDTO; off?: boolean; children: React.ReactNode }) {
  const t = useT();
  if (off) {
    return (
      <div className="min-w-0 space-y-2">
        <p className="tabular break-all text-lg font-semibold text-[var(--admin-text-mute)]">{item.url}</p>
        <p className={HINT}>{parcala(t('ag.adresKapali'), { ayar: <code className={CODE}>ASILPOS_HOST</code> })}</p>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
      {/* Karekod kart içindeki karo köşesinde (12), ince çerçeveli beyaz kâğıt */}
      <QrCode value={item.url} label={t('ag.karekod', { adres: item.url })} className="size-40 rounded-[var(--r-tile)]" />
      <div className="min-w-0 space-y-2">
        <p className="tabular break-all text-lg font-semibold text-[var(--admin-text)]">{item.url}</p>
        {children}
      </div>
    </div>
  );
}

const HINT = 'text-[13px] text-[var(--admin-text-mute)]';

/** Tailscale kurulumu, sırasıyla (sözlükte `ag.tailscale.1`…`3`) */
const TAILSCALE_STEPS = ['ag.tailscale.1', 'ag.tailscale.2', 'ag.tailscale.3'] as const;

/** Denetim kaydının satırı (yalnız kartın okuduğu alanlar) */
interface AuditRow {
  id: number;
  at: number;
  userId: string | null;
  action: string;
  message: string;
  userName?: string | null;
}

/** Uzaktan yapılan ya da reddedilen işlem: kimlik `uzaktan`, kontrol kaydı ya da "Uzaktan (e-posta)" adıyla yazılmış */
const isRemoteAudit = (a: AuditRow) => a.userId === 'uzaktan' || a.action.startsWith('uzaktan.') || a.message.startsWith('Uzaktan (');

/**
 * Uzaktan yönetim anahtarı (docs/UZAKTAN-YONETIM.md): AsilPOS Uzaktan'dan gelen personel, PIN, rol, Tükendi ve servis modu
 * işlemleri. Yalnız patron değiştirir (sunucuda da patrona özel ayar); kapalıyken kasa uzaktan gelen her işlemi reddeder.
 * Altında son uzaktan işlem (denetim kaydından, son iki hafta)
 */
function RemoteControlCard() {
  const t = useT();
  const dil = useDilDegeri();
  const qc = useQueryClient();
  const boot = useBoot();
  const patron = useAuth((st) => st.me?.role === 'patron');
  const on = boot.settings.remoteControl !== false;
  const recent = useQuery({
    queryKey: ['admin', 'audit', 'uzaktan'],
    // Sunucu yalnız uzaktan kayıtlarını süzer: yoğun kafede genel kaydın ilk satırları başka işlemlerle dolar
    queryFn: () => get<AuditRow[]>(`/admin/audit?uzaktan=1&limit=1&from=${Date.now() - 14 * 86_400_000}`),
    staleTime: 60_000,
  });
  const last = recent.data?.find(isRemoteAudit);
  const change = useMutation({
    mutationFn: (next: boolean) => put('/admin/settings', { remoteControl: next }),
    onSuccess: (_d, next) => {
      qc.setQueryData<BootstrapDTO>(['bootstrap'], (d) => (d ? { ...d, settings: { ...d.settings, remoteControl: next } } : d));
      void qc.invalidateQueries({ queryKey: ['bootstrap'] });
      void qc.invalidateQueries({ queryKey: ['admin', 'settings'] });
      toast.ok(next ? t('ag.uzaktanYonetim.acildi') : t('ag.uzaktanYonetim.kapandi'));
    },
    onError: (e) => toast.err(errorMessage(e)),
  });
  const checked = change.isPending && change.variables !== undefined ? change.variables : on;
  return (
    <Card
      title={t('ag.uzaktanYonetim.baslik')}
      actions={
        on ? (
          <Badge tone="success" dot>
            {t('ag.acik')}
          </Badge>
        ) : (
          <Badge>{t('ag.kapali')}</Badge>
        )
      }
    >
      <Toggle
        block
        checked={checked}
        disabled={!patron || change.isPending}
        onChange={(v) => change.mutate(v)}
        label={t('ag.uzaktanYonetim.izin')}
        hint={t('ag.uzaktanYonetim.izinIpucu')}
      />
      {!patron && <p className={cn(HINT, 'mt-2')}>{t('ag.uzaktanYonetim.yalnizPatron')}</p>}
      {last && (
        <div className="mt-4 border-t border-[var(--admin-divider)] pt-3">
          <p className={LABEL}>{parcala(t('ag.uzaktanYonetim.son'), { an: <span className="tabular-nums">{tarihSaat(last.at, dil)}</span> })}</p>
          <p className="mt-1 line-clamp-2 text-sm text-[var(--admin-text)] [overflow-wrap:anywhere]">{uyariMetni(dil, last.message, last.userName)}</p>
        </div>
      )}
    </Card>
  );
}

/**
 * Kasa penceresinin bakım arası (server/lib/kasa-bakim.ts): kapatılan kasa penceresi kapalı kalır (#195, 28 Kas 2026;
 * kasa bekçisi yeniden açmaz). Bekçi yalnız kasa kısayolunun bıraktığı açma isteğini sunucu gelince yerine getirir;
 * bakım arasında (15 dakika) bunu da yapmaz, süre bitince ya da "Bitir"le yine yapar
 */
function KasaBakim({ until }: { until: number | null }) {
  const t = useT();
  const qc = useQueryClient();
  const active = until != null && until > Date.now();
  const m = useMutation({
    mutationFn: (on: boolean) => post<{ kasaBakim: number | null }>('/admin/kasa-bakim', { on }),
    onSuccess: (r) => {
      toast.ok(r.kasaBakim ? t('ag.bakim.basladi') : t('ag.bakim.bitti'));
      void qc.invalidateQueries({ queryKey: ['admin', 'network'] });
    },
    onError: (e) => toast.err(errorMessage(e)),
  });
  return (
    <div className="space-y-2 border-t border-[var(--admin-divider)] pt-3">
      <p className={LABEL}>{t('ag.bakim.baslik')}</p>
      <p className={HINT}>{active ? t('ag.bakim.suruyor', { saat: fmtTime(until!) }) : t('ag.bakim.not')}</p>
      <div className="flex flex-wrap gap-2 max-sm:[&>*]:grow">
        {active ? (
          <Button loading={m.isPending} onClick={() => m.mutate(false)}>
            {t('ag.bakim.bitir')}
          </Button>
        ) : (
          <Button loading={m.isPending} onClick={() => m.mutate(true)}>
            {t('ag.bakim.ver')}
          </Button>
        )}
      </div>
    </div>
  );
}

/**
 * Tablet ve telefonların bağlanacağı adresler: kafenin ağı (karekodla) ve Tailscale ile dışarıdan canlı erişim.
 * Kurulum: docs/07-UZAKTAN-ERISIM.md
 */
export default function NetworkAdmin() {
  const t = useT();
  const dil = useDilDegeri();
  const q = useQuery({ queryKey: ['admin', 'network'], queryFn: () => get<NetworkInfoDTO>('/admin/network'), refetchInterval: 15_000 });
  const can = useCan();
  // Mağaza şubesinde (KP-12) kafe, garson, masa ve bar sözü geçmez
  const kafe = useKapi('masa');
  // Uzaktaki raporlar silindiyse ya da eksikse: kasa geçmişi baştan gönderir
  const resend = useMutation({
    mutationFn: () => post('/sync/cloud-reports/resend'),
    onSuccess: () => toast.ok(t('ag.uzaktan.yenidenGonderiliyor')),
    onError: (e) => toast.err(errorMessage(e)),
  });
  const header = <PageHeader title={t('ag.baslik')} description={kafe ? t('ag.aciklama.kafe') : t('ag.aciklama.magaza')} />;
  if (!q.data)
    return (
      <div className="space-y-4">
        {header}
        {q.isError ? (
          <ErrorState className={CARD} title={t('ag.alinamadi')} error={q.error} onRetry={() => void q.refetch()} retrying={q.isFetching} />
        ) : (
          <div role="status" aria-label={t('ui.yukleniyor')} className="grid gap-4 lg:grid-cols-2">
            <Skeleton className="h-56 rounded-[var(--r-card)]" />
            <Skeleton className="h-56 rounded-[var(--r-card)]" />
          </div>
        )}
      </div>
    );
  const n = q.data;
  const [local, ...others] = n.lan;
  const remote = n.tailscale[0];

  return (
    <div className="space-y-4">
      {header}
      {/* Sorunun yanında çaresi: ayar Kurulum adımları'nın kapalı açılırında kalmasın */}
      {n.loopbackOnly && (
        <Notice tone="warn" role="status" title={t('ag.yalnizBuBilgisayar.baslik')}>
          {parcala(t('ag.yalnizBuBilgisayar.not'), { ayar: <code className={CODE}>ASILPOS_HOST</code>, deger: <code className={CODE}>0.0.0.0</code> })}
        </Notice>
      )}
      {/* Üç kartın rozeti aynı dil: yeşil yalnız gerçekten açık ya da bağlıyken */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card
          title={kafe ? t('ag.yerel.baslik.kafe') : t('ag.yerel.baslik.magaza')}
          subtitle={kafe ? t('ag.yerel.alt.kafe') : t('ag.yerel.alt.magaza')}
          actions={
            !local ? (
              <Badge>{t('ag.bagliDegil')}</Badge>
            ) : n.loopbackOnly ? (
              <Badge tone="warning" dot>
                {t('ag.kapali')}
              </Badge>
            ) : (
              <Badge tone="success" dot>
                {t('ag.acik')}
              </Badge>
            )
          }
        >
          {local ? (
            <Address item={local} off={n.loopbackOnly}>
              <p className={HINT}>{t('ag.yerel.okut')}</p>
              <p className={HINT}>{t('ag.yerel.sabitIp')}</p>
            </Address>
          ) : (
            <EmptyState bare icon={<WifiOff />} title={t('ag.yerel.yok')}>
              {t('ag.yerel.yokNot')}
            </EmptyState>
          )}
          {others.length > 0 && (
            // Ana adresten satır ayracıyla ayrı: bunlar çoğu zaman sanal kart (WSL, Hyper-V), karekodsuz
            <div className="mt-4 border-t border-[var(--admin-divider)] pt-3">
              <p className={LABEL}>{t('ag.yerel.diger')}</p>
              {others.map((o) => (
                <DefRow key={o.url} label={o.name}>
                  <span className="tabular break-all">{o.url}</span>
                </DefRow>
              ))}
            </div>
          )}
        </Card>

        <Card
          title={t('ag.tailscale.baslik')}
          subtitle={t('ag.tailscale.alt')}
          actions={
            !remote ? (
              <Badge>{t('ag.kurulmadi')}</Badge>
            ) : n.loopbackOnly ? (
              <Badge tone="warning" dot>
                {t('ag.kapali')}
              </Badge>
            ) : (
              <Badge tone="success" dot>
                {t('ag.bagli')}
              </Badge>
            )
          }
        >
          {remote ? (
            <Address item={remote} off={n.loopbackOnly}>
              <p className={HINT}>{kafe ? t('ag.tailscale.ac.kafe') : t('ag.tailscale.ac.magaza')}</p>
              <p className={HINT}>{t('ag.tailscale.sifreli')}</p>
            </Address>
          ) : (
            // Adımlar numaralı dairede (yumuşak turuncu; Yazarkasa'nın "Nasıl çalışır"ı gibi): sırayı liste söyler, daire göz için
            <ol className="space-y-3 text-sm text-[var(--admin-text)]">
              {TAILSCALE_STEPS.map((step, i) => (
                <li key={i} className="flex gap-3">
                  <span aria-hidden="true" className={cn('grid size-6 shrink-0 place-items-center rounded-full text-xs font-semibold tabular-nums', TONE_SOFT.primary)}>
                    {i + 1}
                  </span>
                  <span className="min-w-0 pt-0.5 leading-5">{t(step)}</span>
                </li>
              ))}
            </ol>
          )}
          {/* Güvenlik notu kartın dibinde ayraçlı satırda, kalkan ikonuyla: ipuçlarından ayrı okunur */}
          <p className={cn(HINT, 'mt-4 flex gap-2 border-t border-[var(--admin-divider)] pt-3')}>
            <ShieldAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            <span className="min-w-0">{t('ag.tailscale.guvenlik')}</span>
          </p>
        </Card>
      </div>

      {/* Etiket ve değer satırlı iki kart genişte yan yana (tam genişlikte etiketle değer kartın iki ucuna kaçıyordu) */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card
          title={t('ag.uzaktan.baslik')}
          subtitle={kafe ? t('ag.uzaktan.alt.kafe') : t('ag.uzaktan.alt.magaza')}
          actions={
            // Açık ancak bir gönderim gittiyse; anahtar tanımlı ama henüz gönderilmediyse bekliyor
            !n.cloud?.configured ? (
              <Badge>{t('ag.kapali')}</Badge>
            ) : n.cloud.lastError ? (
              <Badge tone="danger" dot>
                {t('ag.uzaktan.gonderilemiyor')}
              </Badge>
            ) : n.cloud.lastSuccessAt ? (
              <Badge tone="success" dot>
                {t('ag.acik')}
              </Badge>
            ) : (
              <Badge tone="info" dot>
                {t('ag.uzaktan.bekliyor')}
              </Badge>
            )
          }
        >
          {n.cloud?.configured ? (
            <>
              <DefRow label={t('ag.uzaktan.adres')}>
                <span className="break-all">{n.cloud.url}</span>
              </DefRow>
              <DefRow label={t('ag.uzaktan.sonGonderim')}>{n.cloud.lastSuccessAt ? tarihSaat(n.cloud.lastSuccessAt, dil) : t('ag.henuzYok')}</DefRow>
              {n.cloud.lastError && <DefRow label={t('ag.uzaktan.sonHata')}>{sunucuMetni(dil, n.cloud.lastError)}</DefRow>}
              {can('senkron.yonet') && (
                <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2">
                  <Button variant="secondary" loading={resend.isPending} onClick={() => resend.mutate()}>
                    {t('ag.uzaktan.yenidenGonder')}
                  </Button>
                  <p className={HINT}>{t('ag.uzaktan.yenidenGonderNot')}</p>
                </div>
              )}
            </>
          ) : (
            // Terimin balonu Türkçe sözlükten: başka dilde düz metin
            <p className={HINT}>{parcala(t('ag.uzaktan.acmak'), { anahtar: dil === 'tr' ? <Terim ad="anahtar">{t('ag.uzaktan.anahtar')}</Terim> : t('ag.uzaktan.anahtar') })}</p>
          )}
        </Card>

        <Card title={t('ag.bilgisayar.baslik')}>
          <DefRow label={t('ag.bilgisayar.ad')}>{n.hostname}</DefRow>
          <DefRow label={t('ag.bilgisayar.port')}>
            <span className="tabular">{n.port}</span>
          </DefRow>
          <DefRow label={t('ag.bilgisayar.ekran')}>
            <span className="break-all">{window.location.origin}</span>
          </DefRow>
          {n.bekci && can('ayar.yonet') && !REMOTE && <KasaBakim until={n.kasaBakim ?? null} />}
        </Card>
        {/* Uzaktan yönetim anahtarı tam genişlikte; uzaktan görünümde yok (kasayı yalnız kasadaki patron açar ya da kapatır) */}
        {!REMOTE && (
          <div className="lg:col-span-2">
            <RemoteControlCard />
          </div>
        )}
        {/* Uzaktan kuruluysa: telefon bildirimleri tam genişlikte (iki sütunlu ızgaranın altı); uçları senkron.yonet ister */}
        {n.cloud?.configured && can('senkron.yonet') && (
          <div className="lg:col-span-2">
            <NotifyCard />
          </div>
        )}
      </div>

      <SetupNotes>
        <p>{parcala(t('ag.kurulum.host'), { ayar: <code className={CODE}>ASILPOS_HOST</code>, deger: <code className={CODE}>0.0.0.0</code> })}</p>
        <p>{parcala(t('ag.kurulum.uzaktan'), { adres: <code className={CODE}>ASILPOS_CLOUD_URL</code>, anahtar: <code className={CODE}>ASILPOS_CLOUD_SECRET</code> })}</p>
        <p>{parcala(t('ag.kurulum.ayrinti'), { belge: <code className={CODE}>docs/07-UZAKTAN-ERISIM.md</code> })}</p>
      </SetupNotes>
    </div>
  );
}
