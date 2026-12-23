import { useQuery } from '@tanstack/react-query';
import { AppWindow, ExternalLink, MonitorDown, RefreshCw, ShieldCheck, TabletSmartphone } from 'lucide-react';
import { useEffect, useRef } from 'react';
import type { DilAnahtari } from '@shared/dil';
import { AsilPosKaro } from '@/components/AsilPosLogo';
import { Button, buttonClass, Ring } from '@/components/ui/Button';
import { Card, Notice, PageHeader } from '@/components/ui/misc';
import { Stage } from '@/components/ui/Stage';
import { get } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { type ChannelManifest, channelVersionQuery, RELEASES_URL, WEB_INSTALLER_NAME, WEB_INSTALLER_PATH } from '@/lib/download';
import { HesapDilinde, useDilDegeri, useT } from '@/lib/dil';
import { tarihSaat } from '@/lib/rapor-bicim';
import { useRemoteSignOut } from '@/lib/remote';

/** Kurulum adımları: sahibin kafede yapacakları (metin sözlükten, `indir.*`) */
const STEPS: { baslik: DilAnahtari; metin: DilAnahtari }[] = [
  { baslik: 'indir.adim1', metin: 'indir.adim1.metin' },
  { baslik: 'indir.adim2', metin: 'indir.adim2.metin' },
  { baslik: 'indir.adim3', metin: 'indir.adim3.metin' },
  { baslik: 'indir.adim4', metin: 'indir.adim4.metin' },
];

function VersionLine({ m }: { m: ChannelManifest }) {
  const t = useT();
  const dil = useDilDegeri();
  return (
    <p className="text-xs text-muted">{t('indir.sonSurum', { surum: m.version, tarih: tarihSaat(Date.parse(m.date), dil) })}</p>
  );
}

/** İndirme içeriği: kabuğun içinde (Stage) ya da kafeden veri gelmediğinde kabuksuz aynı kartlar */
export function DownloadContent() {
  const t = useT();
  // Güncelleme kanalının dosyası (statik, herkese açık): sürüm ve tarih yazılır; okunamazsa satır görünmez
  const manifest = useQuery({ ...channelVersionQuery, retry: false });
  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <Card title={t('indir.site.baslik')} subtitle={t('indir.site.altBaslik')}>
        <div className="p-5">
          {/* Ana eylem kartın başında: önce indirilir, adımlar sonrasını anlatır */}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <a href={WEB_INSTALLER_PATH} download={WEB_INSTALLER_NAME} className={buttonClass('primary', 'lg', { ring: true, className: 'max-sm:w-full max-sm:justify-between' })}>
              {t('indir.indirDugmesi')}
              <Ring />
            </a>
            {manifest.data && <VersionLine m={manifest.data} />}
          </div>
          <ol className="mt-5 space-y-4 border-t border-line pt-5">
            {STEPS.map((s, i) => (
              <li key={s.baslik} className="flex gap-3">
                <span aria-hidden="true" className="grid size-7 shrink-0 place-items-center rounded-full bg-[var(--k-well-2)] text-sm font-semibold text-[var(--k-ink)]">
                  {i + 1}
                </span>
                <div className="min-w-0">
                  <p className="font-semibold">{t(s.baslik)}</p>
                  <p className="mt-0.5 text-pretty text-sm text-muted">{t(s.metin, { dosya: WEB_INSTALLER_NAME })}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </Card>
      <div className="grid content-start gap-4">
        <Card title={t('indir.bilgi.baslik')}>
          <ul className="space-y-3 p-5 text-sm">
            <li className="flex gap-2.5">
              <AppWindow aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted" />
              <span className="text-pretty">{t('indir.bilgi.ayniProgram')}</span>
            </li>
            <li className="flex gap-2.5">
              <MonitorDown aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted" />
              <span className="text-pretty">{t('indir.bilgi.gerek')}</span>
            </li>
            <li className="flex gap-2.5">
              <ShieldCheck aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted" />
              <span className="text-pretty">{t('indir.bilgi.dogrulama')}</span>
            </li>
            <li className="flex gap-2.5">
              <RefreshCw aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted" />
              <span className="text-pretty">{t('indir.bilgi.onarim')}</span>
            </li>
            <li className="flex gap-2.5">
              <TabletSmartphone aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted" />
              <span className="text-pretty">{t('indir.bilgi.tablet')}</span>
            </li>
          </ul>
        </Card>
        <Card title={t('indir.dosya.baslik')} subtitle={t('indir.dosya.altBaslik')}>
          <div className="p-5">
            <p className="text-pretty text-sm text-muted">{t('indir.dosya.metin')}</p>
            <a href={RELEASES_URL} target="_blank" rel="noreferrer" className={buttonClass('secondary', 'md', { className: 'mt-4 max-sm:w-full' })}>
              <ExternalLink aria-hidden="true" className="size-4" />
              {t('indir.dosya.ac')}
            </a>
          </div>
        </Card>
      </div>
    </div>
  );
}

/** AsilPOS Uzaktan › İndir: girişten sonra; Windows programını siteden kurar (docs/07-UZAKTAN-ERISIM.md) */
export default function DownloadPage() {
  // Şubeye ait değil: hesabın dilinde (S-08; HesapDilinde)
  return (
    <HesapDilinde>
      <Indir />
    </HesapDilinde>
  );
}

function Indir() {
  const t = useT();
  return (
    <Stage leafLabel={t('nav.indir.baslik')} float>
      <div className="lp-leaf-pad">
        <PageHeader title={t('nav.indir.baslik')} subtitle={t('indir.altBaslik')} />
        <DownloadContent />
      </div>
    </Stage>
  );
}

/**
 * Kabuksuz İndir: kafe henüz bağlanmadıysa (özet yok, kabuk açılamaz) üyenin girişten sonra gördüğü ilk sayfa. Açılış
 * verisini kendisi sormaz (yeni gözlemci hatalı sorguyu yeniden başlatır, ekran bekleme ekranına dönerdi): durumu
 * kabuktan alır. Kafe bağlandı mı diye yarım dakikada bir hafif uca bakar; bağlanınca (yok → var) canlı görünüm açılır
 */
export function StandaloneDownloadPage(p: { waiting: boolean; retrying: boolean; onRetry: () => void }) {
  return (
    <HesapDilinde>
      <KabuksuzIndir {...p} />
    </HesapDilinde>
  );
}

function KabuksuzIndir({ waiting, retrying, onRetry }: { waiting: boolean; retrying: boolean; onRetry: () => void }) {
  const t = useT();
  const signOut = useRemoteSignOut();
  const status = useQuery({ queryKey: ['uzaktan', 'durum', 'bekle'], queryFn: () => get<{ at: number | null }>('/uzaktan/durum'), enabled: waiting, refetchInterval: 30_000, retry: false });
  // Yalnız geçiş sayılır: sayfa açıldığında zaten var olan özet yeniden denemeyi tetiklemez (döngü olmaz)
  const firstAt = useRef<number | null | undefined>(undefined);
  const at = status.data?.at;
  useEffect(() => {
    if (at === undefined) return;
    if (firstAt.current === undefined) firstAt.current = at;
    else if (firstAt.current == null && at != null) onRetry();
  }, [at, onRetry]);

  return (
    <div className="min-h-full bg-bg px-4 py-6 sm:px-8 sm:py-10">
      <div className="mx-auto max-w-5xl">
        <header className="flex items-center gap-3 pb-6">
          <AsilPosKaro size="md" />
          <div className="min-w-0 flex-1">
            <p className="text-[13px] font-medium text-muted">AsilPOS Uzaktan</p>
            <h1 className="text-[22px] font-bold leading-tight tracking-[-0.03em] sm:text-[28px]">{t('nav.indir.baslik')}</h1>
          </div>
          {signOut && (
            <Button size="md" variant="ghost" onClick={() => void useAuth.getState().logout()}>
              {t('uzaktan.cikis')}
            </Button>
          )}
        </header>
        {waiting ? (
          <Notice tone="info" role="status" className="mb-4" title={t('indir.bekleme.baslik')}>
            {t('indir.bekleme.metin')}
          </Notice>
        ) : (
          <Notice
            tone="warn"
            role="status"
            className="mb-4"
            title={t('indir.acilamadi.baslik')}
            action={
              <Button size="sm" variant="secondary" loading={retrying} onClick={onRetry}>
                {t('ui.yenidenDene')}
              </Button>
            }
          >
            {t('indir.acilamadi.metin')}
          </Notice>
        )}
        <DownloadContent />
      </div>
    </div>
  );
}
