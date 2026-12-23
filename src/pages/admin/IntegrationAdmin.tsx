import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, CircleAlert, CloudDownload, History, Info, RefreshCw, XCircle } from 'lucide-react';
import { createContext, Fragment, type ReactNode, useContext, useState } from 'react';
import type { Dil } from '@shared/dil';
import { type GecisSatiri, menuKaynagiMetni, type PanelMenuDurumu } from '@shared/panel-menu';
import { SUBE_YOK_METNI } from '@shared/sube';
import type { TerimAdi } from '@shared/terimler';
import { Button } from '@/components/ui/Button';
import { confirmDialog } from '@/components/ui/Confirm';
import { Field, Input, Toggle } from '@/components/ui/Field';
import { Terim } from '@/components/ui/Terim';
import { ErrorState, Skeleton } from '@/components/ui/misc';
import { Badge, Card, CARD, CODE, PageHeader, SetupNotes, type Tone } from '@/components/admin/ui';
import { errorMessage, get, post, put } from '@/lib/api';
import { withApproval } from '@/lib/approvalStore';
import { useCan } from '@/lib/auth';
import { useBoot } from '@/lib/boot';
import { cn } from '@/lib/cn';
import { answerText, type DayAnswer, dayLabel, type StaffIssues, staffAnswerText, unmatchedCount, unmatchedLine, unmatchedText } from '@/lib/lafmaliyet';
import { toast } from '@/lib/toast';
import { SITE_ANAHTAR_ENV } from '@shared/eski-adlar';
import { parcala, t, useDilDegeri, useT } from '@/lib/dil';
import { useMagazaT } from '@/lib/magaza-dili';
import { useKapi } from '@/lib/profilKapisi';
import { tarihSaat } from '@/lib/rapor-bicim';
import { sunucuMetni } from '@/lib/sunucu-metni';

interface SyncStatus {
  menu: { linked: boolean; auto: boolean; state: { lastCheckAt?: number; lastSuccessAt?: number; lastError?: string | null; lastErrorAt?: number; lastChanges?: number; etag?: string } | null };
  online: {
    configured: boolean;
    enabled: boolean;
    versionSignal: boolean;
    state: { lastSuccessAt?: number; lastError?: string | null; count?: number } | null;
    open: number;
    soldOutPush: { pending: number; rejected: number; lastError: string | null };
    /** Masa QR kodlarının siteye gidişi; eski sunucu göndermez, anahtar yokken null */
    tablesPush?: { lastSentAt?: number; lastTriedAt?: number; unsupported?: boolean; lastError?: string | null } | null;
  };
  /** Sitedeki karaoke rezervasyonları (§2.4); `on`: anahtar var ve planda oda var */
  karaoke: { on: boolean; date: string | null; pulledAt: number | null; count: number; lastError: string | null; lastErrorAt: number | null; closed: boolean };
  lafmaliyet: {
    configured: boolean;
    url: string | null;
    /** Kasanın şubesi; null: şube seçilmedi, günler giden kutusunda bekler (eski sunucu göndermez: undefined) */
    branch?: string | null;
    /** Kurulum modu: günler gönderilmez */
    training: boolean;
    pending: number;
    /** Denenip gidemeyenler; kuyruğa yeni girip sırasını bekleyen gün hata değildir */
    failing: number;
    pendingDays: string[];
    lastError: string | null;
    /**
     * Para birimi yüzünden bekleyen günler (KP-8: panel para birimini henüz kabul etmiyor ya da şubeninkiyle uyuşmuyor):
     * hata sayılmaz (`failing`'e girmez), nedeniyle ayrı gösterilir. Yalnız böyle gün varken gelir
     */
    waiting?: number;
    waitingDays?: string[];
    waitingReason?: string | null;
    push: { lastRunAt?: number; sent?: number; failed?: number } | null;
    /** Son gönderilen günün lafmaliyet yanıtı */
    answer: DayAnswer | null;
    /** Yanıttaki personel sorunları AsilPOS adıyla; yalnız personel ya da bağlantı yöneticisine */
    staffIssues?: StaffIssues | null;
    /** "Geçmiş günleri gönder"in varsayılanı: lafmaliyet'in geçiş gününden düne */
    backfill: { from: string | null; to: string; unsent: number | null };
    /** Yalnız maliyet yetkisine gelir (`rapor.maliyet`) */
    costsAt?: number | null;
    costsError?: { message: string; at: number | null } | null;
  };
  /** Menünün Asil yönetim panelinden alınması (server/sync/panel-menu.ts); eski sunucu göndermez */
  panelMenu?: PanelMenuDurumu;
}

/**
 * Durum satırı; ikon sırayla: `error` hata (kırmızı çarpı, yazarkasa sayfasındaki gibi), `idle` bilerek kapalı ya da
 * henüz denenmedi (sakin bilgi), `ok` çalıştığı görüldü (yeşil onay), hiçbiri değilse dikkat (sarı). Yeşil ancak
 * karşı taraftan yanıt alınınca: "Henüz eşitlenmedi" onay almaz. Satırda tek durum rengi: dikkat satırının ayrıntısı
 * gri, kırmızı yalnız hata satırında
 */
function Status({ ok, idle, error, children }: { ok?: boolean; idle?: boolean; error?: boolean; children: ReactNode }) {
  // Yumuşak durum paneli (pano, 20 Kas 2026): açık gri zemin, kart içindeki karonun köşesi (12); ikon durumun renginde küçük beyaz dairede.
  // Zemin hep nötr: renk yalnız ikonda (satırda tek durum rengi kuralı). Grubun içinde köşeyi grup çizer
  const grouped = useContext(InGroup);
  return (
    <div className={cn('flex items-start gap-2.5 bg-[var(--admin-surface-2)] px-3 py-2.5 text-sm', !grouped && 'rounded-[var(--r-tile)]')}>
      <span aria-hidden="true" className="grid size-6 shrink-0 place-items-center rounded-full bg-[var(--admin-surface)] ring-1 ring-inset ring-[var(--admin-border)] [&>svg]:size-3.5">
        {error ? (
          <XCircle className="text-[var(--admin-danger-ink)]" />
        ) : idle ? (
          <Info className="text-[var(--admin-text-mute)]" />
        ) : ok ? (
          <CheckCircle2 className="text-[var(--admin-success)]" />
        ) : (
          <CircleAlert className="text-[var(--admin-warning)]" />
        )}
      </span>
      <span className="min-w-0 pt-0.5">{children}</span>
    </div>
  );
}

const InGroup = createContext(false);
/**
 * Art arda gelen durum satırları tek karoda, aralarında ince ayraç (ayrı ayrı gri kutular yığını değil): kartın durum
 * listesi bir bakışta tek blok okunur
 */
function StatusGroup({ children }: { children: ReactNode }) {
  return (
    <InGroup.Provider value>
      <div className="divide-y divide-[var(--admin-border)] overflow-hidden rounded-[var(--r-tile)]">{children}</div>
    </InGroup.Provider>
  );
}

/** Hata satırının ayrıntısı (kırmızı) */
const ERR = 'block text-[var(--admin-danger-ink)] [overflow-wrap:anywhere]';
/** Dikkat satırının ayrıntısı: gri, satırda ikinci bir durum rengi olmasın */
const DETAIL = 'block text-xs text-muted [overflow-wrap:anywhere]';
/** Kartın içindeki bölüm: aynı ayraç ve boşluk (ayracın iki yanı 16 px: üstteki satırlardan açıkça ayrılır) */
const SECTION = 'mt-4 space-y-2 border-t border-[var(--admin-divider)] pt-4';
/** Bölümün başlığı: alan etiketinden bir boy iri (14/600), kart başlığından küçük */
const SECTION_TITLE = 'text-sm font-semibold text-[var(--admin-text)]';

/**
 * Kartın başlığındaki durum rozeti: Genel bakış'ın "Sistem sağlığı" satırlarıyla aynı kural ve aynı söz (iki ekran aynı
 * bağlantıya ayrı şey demesin); ayrıntıyı kartın durum satırları söyler
 */
function health(s: SyncStatus): Record<'menu' | 'online' | 'lafmaliyet', { tone: Tone; state: string }> {
  const lm = s.lafmaliyet;
  return {
    menu: {
      tone: !s.menu.linked ? 'neutral' : s.menu.state?.lastError ? 'danger' : s.menu.state?.lastSuccessAt ? 'success' : 'neutral',
      state: !s.menu.linked ? t('genel.saglik.kurulmadi') : s.menu.state?.lastError ? t('genel.saglik.hata') : s.menu.auto ? t('genel.saglik.otomatik') : t('genel.saglik.elle'),
    },
    online: {
      tone: !s.online.configured || !s.online.enabled ? 'neutral' : s.online.state?.lastError ? 'danger' : 'success',
      state: !s.menu.linked ? t('genel.saglik.kurulmadi') : !s.online.configured ? t('genel.saglik.anahtarYok') : s.online.enabled ? t('genel.saglik.acik') : t('genel.saglik.kapali'),
    },
    lafmaliyet: {
      tone: !lm.configured ? 'neutral' : lm.failing ? 'danger' : lm.pending || lm.training ? 'info' : 'success',
      state: !lm.configured ? t('genel.saglik.kurulmadi') : lm.failing ? t('entegre.gidemedi', { failing: lm.failing }) : lm.pending ? t('entegre.gunSirada', { pending: lm.pending }) : lm.training ? t('genel.saglik.kurulumModu') : t('genel.saglik.guncel'),
    },
  };
}
const StateBadge = ({ h }: { h: { tone: Tone; state: string } }) => (
  <Badge tone={h.tone} dot>
    {h.state}
  </Badge>
);

/** Kart alt başlığındaki adres: uzun adres dar ekranda taşmaz */
const address = (url: string | null | undefined) => (url ? <span className="[overflow-wrap:anywhere]">{url}</span> : undefined);

export default function IntegrationAdmin() {
  const dil = useDilDegeri();
  const t = useMagazaT();
  const boot = useBoot();
  const can = useCan();
  const qc = useQueryClient();
  const data = useQuery({ queryKey: ['sync', 'status'], queryFn: () => get<SyncStatus>('/sync/status'), refetchInterval: 30_000 });
  // Elle tetiklenen işlem sürerken düğmesi döner gösterge alır (çift istek gitmesin)
  const [busy, setBusy] = useState<string | null>(null);
  const setting = async (body: Record<string, boolean>) => {
    try {
      await put('/sync/settings', body);
      qc.invalidateQueries({ queryKey: ['sync'] });
    } catch (e) {
      toast.err(errorMessage(e));
    }
  };
  // Elle tetiklenen işlemden sonra durum her sonuçta yenilenir: sunucu hatayı da kaydeder, kart 30 sn'lik yoklamayı
  // beklemeden onu gösterir (yalnız kaybolan bildirimde kalmaz)
  /** Masa QR kodlarını siteye yeniden gönder (site ucu sonradan açıldıysa 6 saatlik turu beklemeden) */
  const resendTables = async () => {
    setBusy('tables');
    try {
      const r = await post<{ sent: number; failed: number }>('/admin/tables/qr/sync');
      if (r.sent) toast.ok(t('entegre.masaKodu.gonderildi'));
      else toast.warn(t('entegre.masaKodu.almiyor'));
    } catch (e) {
      toast.err(errorMessage(e));
    } finally {
      setBusy(null);
      void qc.invalidateQueries({ queryKey: ['sync'] });
    }
  };
  const run = async (path: string, ok: string) => {
    setBusy(path);
    try {
      const r = await post<{ warning?: string }>(path);
      if (r?.warning) toast.warn(sunucuMetni(dil, r.warning));
      else toast.ok(ok);
      void qc.invalidateQueries({ queryKey: ['bootstrap'] });
    } catch (e) {
      toast.err(errorMessage(e));
    } finally {
      setBusy(null);
      void qc.invalidateQueries({ queryKey: ['sync'] });
    }
  };
  // Site kartları yalnız siteye bağlı kasada (sunucunun `siteLinked()`; DS-2, Ş-E9): sitesiz kasada ekran yalnız panelindir
  const site = !!boot.integrations.laffogatoUrl;
  const header = site ? (
    <PageHeader title={t('entegre.baslik.site')} description={t('entegre.aciklama.site')} />
  ) : (
    <PageHeader title={t('entegre.baslik.panel')} description={t('entegre.aciklama.panel')} />
  );
  if (!data.data)
    return (
      <div className="space-y-4">
        {header}
        {data.isError ? (
          <ErrorState className={CARD} title={t('genel.saglik.alinamadi')} error={data.error} onRetry={() => void data.refetch()} retrying={data.isFetching} />
        ) : (
          <div role="status" aria-label={t('ui.yukleniyor')} className="space-y-4">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-36 rounded-[var(--r-card)]" />
            ))}
          </div>
        )}
      </div>
    );
  const s = data.data;
  const canSync = can('senkron.yonet');
  const menu = s.menu.state;
  const orders = s.online.state;
  // Sipariş çekimi anahtar ve "Online siparişleri çek" ikisi açıkken (sunucunun turu kapalıyken sipariş çekmez, yalnız
  // karaoke işaretini okur): kapalıyken kart siparişin düştüğünü söylemez, son çekim yeşil onay almaz
  const pulling = s.online.configured && s.online.enabled;
  const state = health(s);

  return (
    <div className="space-y-4">
      {header}
      {/* Adres kartın alt başlığında (telefonda başlığa sıkışmaz); sağlığı durum satırları söyler */}
      {site && (
      <Card title={t('entegre.site.menu')} subtitle={s.menu.linked ? address(boot.integrations.laffogatoUrl) : undefined} actions={<StateBadge h={state.menu} />}>
        <div className="space-y-2">
          {s.menu.linked ? (
            <>
              <Status ok={!!menu?.lastSuccessAt} idle={!menu?.lastSuccessAt} error={!!menu?.lastError}>
                {menu?.lastSuccessAt ? t('entegre.site.sonKontrol', { lastSuccessAt: tarihSaat(menu.lastSuccessAt, dil) }) : t('entegre.site.esitlenmedi')}
                {menu?.lastError && <span className={ERR}>{t('entegre.hata', { lastError: sunucuMetni(dil, menu.lastError) })}</span>}
              </Status>
              <p className="text-xs text-muted">{t('entegre.site.siklik')}</p>
              <div className="flex flex-wrap items-center gap-3 pt-1">
                <Toggle checked={s.menu.auto} disabled={!canSync} onChange={(v) => setting({ menuAutoSync: v })} label={t('entegre.site.otomatik')} />
                <Button size="sm" icon={<RefreshCw className="size-4" />} loading={busy === '/sync/menu/apply'} onClick={() => void run('/sync/menu/apply', t('entegre.site.esitlendi'))}>
                  {t('entegre.site.simdi')}
                </Button>
              </div>
            </>
          ) : (
            <Status idle>{t('entegre.site.yok')}</Status>
          )}
        </div>
      </Card>
      )}
      {/* Bağlantı kalkmış `panel`deki kasada da: kart sorunu ve geri dönüş düğmesini gösterir */}
      {(s.panelMenu?.bagli || s.panelMenu?.kip === 'panel') && <PanelMenuCard m={s.panelMenu} canSync={canSync} />}
      {site && (
      <Card title={t('entegre.online.baslik')} actions={<StateBadge h={state.online} />}>
        <div className="space-y-2">
          <StatusGroup>
            {/* Anahtarın varlığı bağlantının çalıştığını söylemez: ilk başarılı çekime dek sakin. Çekim kapalıysa (anahtar
                tanımlı olsa da) sakin ve kapalı olduğunu söyler */}
            <Status ok={pulling && !!orders?.lastSuccessAt} idle={s.online.configured ? !pulling || !orders?.lastSuccessAt : !s.menu.linked}>
              {s.online.configured
                ? s.online.enabled
                  ? <>{parcala(t('entegre.online.acik'), { terim: <Terim ad="anahtar">{t('entegre.online.anahtar')}</Terim> })}</>
                  : t('entegre.online.kapali')
                : s.menu.linked
                  ? <>{parcala(t('entegre.online.anahtarYok'), { terim: <Terim ad="anahtar">{t('entegre.online.anahtar')}</Terim> })}</>
                  : t('entegre.online.siteYok')}
            </Status>
            {s.online.configured && (
              <>
                {s.online.enabled && (
                  <Status ok={s.online.versionSignal && !!orders?.lastSuccessAt} idle={s.online.versionSignal && !orders?.lastSuccessAt}>
                    {s.online.versionSignal
                      ? t('entegre.online.sinyal')
                      : t('entegre.online.sinyalYok')}
                  </Status>
                )}
                {/* Kapalıyken son çekim eski bilgidir: onay almaz */}
                <Status ok={pulling && !!orders?.lastSuccessAt} idle={!pulling || !orders?.lastSuccessAt} error={!!orders?.lastError}>
                  {orders?.lastSuccessAt ? t('entegre.online.sonCekim', { lastSuccessAt: tarihSaat(orders.lastSuccessAt, dil), open: s.online.open }) : t('entegre.online.cekilmedi')}
                  {orders?.lastError && <span className={ERR}>{t('entegre.hata', { lastError: sunucuMetni(dil, orders.lastError) })}</span>}
                </Status>
                {s.online.soldOutPush.pending > 0 && (
                  <Status>
                    {t('entegre.online.satistaGitmedi', { pending: s.online.soldOutPush.pending })}
                    {s.online.soldOutPush.lastError && <span className={DETAIL}>{t('entegre.sonHata', { lastError: sunucuMetni(dil, s.online.soldOutPush.lastError) })}</span>}
                  </Status>
                )}
                {s.online.soldOutPush.rejected > 0 && (
                  <Status>
                    {t('entegre.online.satistaRet', { rejected: s.online.soldOutPush.rejected })}
                    {!s.online.soldOutPush.pending && s.online.soldOutPush.lastError && <span className={DETAIL}>{t('entegre.sonHata', { lastError: sunucuMetni(dil, s.online.soldOutPush.lastError) })}</span>}
                  </Status>
                )}
                {s.online.tablesPush?.unsupported && (
                  <Status idle>
                    {t('entegre.masaKodu.siteAlmiyor')}{' '}
                    <button type="button" disabled={busy === 'tables'} aria-busy={busy === 'tables' || undefined} className="min-h-11 font-medium text-primary-ink underline underline-offset-2 disabled:cursor-progress disabled:opacity-60 pointer-fine:min-h-6" onClick={() => void resendTables()}>
                      {busy === 'tables' ? t('entegre.gonderiliyor') : t('entegre.yenidenGonder')}
                    </button>
                  </Status>
                )}
                {s.online.tablesPush?.lastError && !s.online.tablesPush.unsupported && (
                  <Status error>
                    {parcala(t('entegre.masaKodu.gidemedi'), { parca: <span className={ERR}>{t('entegre.hata', { lastError: sunucuMetni(dil, s.online.tablesPush.lastError) })}</span> })}
                  </Status>
                )}
                {s.online.tablesPush?.lastSentAt && !s.online.tablesPush.lastError && !s.online.tablesPush.unsupported && (
                  <Status ok>{t('entegre.masaKodu.sitede', { lastSentAt: tarihSaat(s.online.tablesPush.lastSentAt, dil) })}</Status>
                )}
              </>
            )}
          </StatusGroup>
          {s.online.configured && (
            <>
              {/* Anahtar durum satırlarından menü kartındaki gibi bir boy açık */}
              <Toggle className="pt-1" checked={s.online.enabled} disabled={!canSync} onChange={(v) => setting({ onlineOrdersSync: v })} label={t('entegre.online.cek')} />
              <KaraokeStatus k={s.karaoke} />
            </>
          )}
        </div>
      </Card>
      )}
      <LafmaliyetCard s={s.lafmaliyet} badge={<StateBadge h={state.lafmaliyet} />} canSync={canSync} canCost={can('rapor.maliyet')} run={run} busy={busy} />
      <SetupNotes>
        {site ? (
          <>
            <p>
              {parcala(t('entegre.not.adresler'), { kod: <code className={CODE}>LAFFOGATO_URL</code>, kod2: <code className={CODE}>LAFFOGATO_SYNC_SECRET</code>, kod3: <code className={CODE}>LAFMALIYET_URL</code>, kod4: <code className={CODE}>LAFMALIYET_SYNC_SECRET</code> })}
            </p>
            <p>
              {parcala(t('entegre.not.karaoke'), { kod: <code className={CODE}>{SITE_ANAHTAR_ENV}</code>, kod2: <code className={CODE}>PUT /api/panel/tables</code> })}
            </p>
            <p>{t('entegre.not.etag')}</p>
          </>
        ) : (
          <p>
            {parcala(t('entegre.not.panelAdresi'), { kod: <code className={CODE}>LAFMALIYET_URL</code>, kod2: <code className={CODE}>LAFMALIYET_SYNC_SECRET</code> })}
          </p>
        )}
        <p>
          {parcala(t('entegre.not.sozlesme'), { kod: <code className={CODE}>docs/03-ENTEGRASYON.md</code> })}
        </p>
      </SetupNotes>
    </div>
  );
}

/** Eşitlemenin uyarısı bir ya da iki cümle öbeği (atlanan kalemler, mağaza bilgileri, çakışan kodlar): her öbek ayrı çevrilir */
const uyariMetni = (dil: Dil, metin: string, magaza: boolean) => metin.split(/(?<=ürünü denetleyin)\. (?=\d)/).map((x) => sunucuMetni(dil, x, magaza)).join('. ');

/**
 * Menünün Asil yönetim panelinden alınması (docs/03-ENTEGRASYON.md §4e, §4f): menünün kaynağı (şubenin panel ayarı),
 * panelden gelen ürün sayısı, son eşitleme ve son hata; geçiş döneminde ve sonrasında panele geçiş bölümü. Yalnız kasa
 * panele bağlıyken çizilir. Kaynak "bugünkü gibi" iken panelin menü ucuna hiç istek gitmez: eşitleme satırı yalnız geçiş
 * döneminde ve panel kipinde görünür
 */
function PanelMenuCard({ m, canSync }: { m: PanelMenuDurumu; canSync: boolean }) {
  const dil = useDilDegeri();
  const t = useMagazaT();
  const magaza = !useKapi('masa');
  const GECIS_ADI = gecisAdlari(t);
  const gecis = m.kip === 'karma';
  const panelde = m.kip === 'panel';
  const cekiyor = gecis || panelde;
  return (
    <Card
      title={t('entegre.panelMenu.baslik')}
      actions={
        <Badge tone={!cekiyor ? 'neutral' : m.lastError ? 'danger' : m.lastSuccessAt ? 'success' : 'neutral'} dot>
          {!cekiyor ? t('entegre.panelMenu.bugunkuGibi') : m.lastError ? t('genel.saglik.hata') : panelde ? t('entegre.panelMenu.panelden') : <Terim ad="geçiş dönemi">{t('entegre.panelMenu.gecisDonemi')}</Terim>}
        </Badge>
      }
    >
      <div className="space-y-2">
        <StatusGroup>
          <Status ok={cekiyor} idle={!cekiyor} error={!!m.kipHata}>
            {t('entegre.panelMenu.kaynak', { kip: menuKaynagiMetni(m.kip, m.site, dil) })}
            {m.bekleyen === 'karma' && !m.kipHata && !panelde && <span className={DETAIL}>{parcala(t('entegre.panelMenu.karmaBekliyor'), { terim: <Terim ad="geçiş dönemi">{t('entegre.panelMenu.gecisDonemini')}</Terim> })}</span>}
            {m.bekleyen === 'karma' && !m.kipHata && panelde && <span className={DETAIL}>{parcala(t('entegre.panelMenu.karmayaDonus'), { terim: <Terim ad="geçiş dönemi">{t('entegre.panelMenu.gecisDonemine')}</Terim> })}</span>}
            {m.istenen === 'panel' && gecis && !m.kilit && <span className={DETAIL}>{t('entegre.panelMenu.istenen', { dene: GECIS_ADI.dene, gec: GECIS_ADI.gec })}</span>}
            {m.istenen === 'panel' && gecis && m.kilit && <span className={DETAIL}>{t('entegre.panelMenu.istenenKilit', { gec: GECIS_ADI.gec })}</span>}
            {m.kipHata && <span className={ERR}>{sunucuMetni(dil, m.kipHata, magaza)}</span>}
            {m.siteOnerisi && <span className={DETAIL}>{sunucuMetni(dil, m.siteOnerisi, magaza)}</span>}
          </Status>
          <Status ok={m.urun > 0} idle={m.urun === 0}>
            {t('entegre.panelMenu.urun', { urun: m.urun })}
            {m.kaldirilan > 0 && <span className={DETAIL}>{t('entegre.panelMenu.kaldirilan', { kaldirilan: m.kaldirilan })}</span>}
            {m.kip === 'site' && m.urun + m.kaldirilan > 0 && <span className={DETAIL}>{t('entegre.panelMenu.artikEsitlenmiyor')}</span>}
          </Status>
          {cekiyor && (
            <Status ok={!!m.lastSuccessAt} idle={!m.lastSuccessAt} error={!!m.lastError}>
              {m.lastSuccessAt ? t('entegre.panelMenu.sonEsitleme', { lastSuccessAt: tarihSaat(m.lastSuccessAt, dil) }) : t('entegre.panelMenu.gunAcilinca')}
              {m.lastError && <span className={ERR}>{t('entegre.hata', { lastError: sunucuMetni(dil, m.lastError, magaza) })}</span>}
              {!m.lastError && m.not && <span className={DETAIL}>{sunucuMetni(dil, m.not, magaza)}</span>}
              {m.uyari && <span className={DETAIL}>{uyariMetni(dil, m.uyari, magaza)}</span>}
            </Status>
          )}
        </StatusGroup>
        {gecis && <p className="text-xs text-muted">{t('entegre.panelMenu.gecisNot')}</p>}
        {panelde && (
          <p className="text-xs text-muted">
            {m.site
              ? t('entegre.panelMenu.panelNotSite')
              : t('entegre.panelMenu.panelNot')}
          </p>
        )}
        {/* Kurulumda panel kipinde doğan sitesiz kasada geçiş ve geri dönüş yoktur (DS-2): bölüm yalnız raporu ya da geçişi varsa */}
        {(m.site ? cekiyor || m.rapor || m.gecis : gecis || m.rapor || m.gecis) && <PanelGecisi m={m} canSync={canSync} />}
      </div>
    </Card>
  );
}

/** Geçiş raporunun satır türü → görünen ad ve (sözcük teknikse) açıklaması (shared/terimler.ts; anlamlar shared/panel-menu.ts GecisSatirTuru'nda) */
const SATIR_ETIKETI: Record<GecisSatiri['tur'], { ad: string; terim?: TerimAdi }> = {
  eslesen: { get ad() { return t('entegre.satir.eslesen'); }, terim: 'eşleşen' },
  'alan-farki': { get ad() { return t('entegre.satir.alanFarki'); }, terim: 'alan farkı' },
  'kasada-var': { get ad() { return t('entegre.satir.kasadaVar'); } },
  'eski-site': { get ad() { return t('entegre.satir.eskiSite'); }, terim: 'eski site ürünü' },
  'panelde-var': { get ad() { return t('entegre.satir.paneldeVar'); } },
  cakisan: { get ad() { return t('entegre.satir.cakisan'); }, terim: 'çakışan' },
  yerel: { get ad() { return t('entegre.satir.yerel'); }, terim: 'yerel ürün' },
  ikiz: { get ad() { return t('entegre.satir.ikiz'); } },
};

/** Menüyü panelden alma düğmelerinin adları, ekranın dilinde (Türkçesi shared/terimler.ts `MENU_GECIS_ADLARI` ile aynı); mağazada ürünün sözüyle */
const gecisAdlari = (t: ReturnType<typeof useMagazaT>) => ({ dene: t('kontrol.menuAdi.dene'), gec: t('kontrol.menuAdi.gec'), geri: t('kontrol.menuAdi.geri'), baslik: t('entegre.gecis.baslik') });

/** Rapordan gösterilen satır sayısı (tamamı denetim için durum kaydında) */
const GORUNEN_SATIR = 12;

/**
 * Panele geçiş (tasarım §5.3): "Menüyü panelden almayı dene" (eski adı "Panele geçişi dene") raporu hiçbir ürünü yazmaz;
 * "Menüyü tamamen panelden al" ("Panele geç") yalnız panel istiyorken, gün kapalıyken ve son rapor temizken açılır; panel
 * kipinde "Menüyü yine siteden al" ("Menüyü yeniden siteden al") kasayı hemen geçiş dönemine döndürür. Görünen adlar
 * `GECIS_ADI`'ndadır; uç adları ve kayıt değerleri aynı. Düğmeler yalnız patron ve yönetici (`senkron.yonet`); sunucu da denetler
 */
function PanelGecisi({ m, canSync }: { m: PanelMenuDurumu; canSync: boolean }) {
  const dil = useDilDegeri();
  const t = useMagazaT();
  const GECIS_ADI = gecisAdlari(t);
  const qc = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);
  const [tumu, setTumu] = useState(false);
  const r = m.rapor ?? null;
  const gecis = m.kip === 'karma';
  const panelde = m.kip === 'panel';
  const temiz = !!r && r.engelleyen === 0 && r.kaynak === 'panel';
  const neden = !gecis
    ? null
    : m.istenen !== 'panel'
      ? t('entegre.gecis.nedenIstenmedi')
      : !r
        ? t('entegre.gecis.nedenOnce', { dene: GECIS_ADI.dene })
        : r.engelleyen
          ? t('entegre.gecis.nedenEngel', { engelleyen: r.engelleyen })
          : r.kaynak !== 'panel'
            ? t('entegre.gecis.nedenEskiRapor')
            : m.gunAcik
              ? t('entegre.gecis.nedenGunAcik')
              : null;
  // "Menüyü tamamen panelden al" ve "Menüyü yine siteden al" patronun PIN'iyle (sunucu ister: `approval_required`, PIN
  // penceresi açılır; patron kendisi yapsa da PIN'ini yeniden girer). Vazgeçilirse hiçbir şey olmaz
  const yap = async (key: string, path: string, ok: string, pin = false) => {
    setBusy(key);
    try {
      if (pin) {
        if ((await withApproval((approverPin) => post(path, approverPin ? { approverPin } : {}))) === null) return;
      } else await post(path);
      toast.ok(ok);
      void qc.invalidateQueries({ queryKey: ['bootstrap'] });
      void qc.invalidateQueries({ queryKey: ['admin'] });
    } catch (e) {
      toast.err(errorMessage(e));
    } finally {
      setBusy(null);
      void qc.invalidateQueries({ queryKey: ['sync'] });
    }
  };
  const gec = async () => {
    const ok = await confirmDialog({
      title: t('entegre.gecis.onay'),
      body: t('entegre.gecis.onayMetni', { eslesen: r?.sayilar.eslesen ?? 0, ek: r?.sayilar.paneldeVar ? t('entegre.gecis.onayYeni', { paneldeVar: r.sayilar.paneldeVar }) : '', geri: GECIS_ADI.geri }),
      confirmLabel: GECIS_ADI.gec,
      tone: 'primary',
    });
    if (ok) await yap('gec', '/sync/panel-menu/gecis', t('entegre.gecis.oldu'), true);
  };
  const geri = async () => {
    const ok = await confirmDialog({
      title: t('entegre.gecis.geriOnay'),
      body: t('entegre.gecis.geriOnayMetni'),
      confirmLabel: GECIS_ADI.geri,
    });
    if (ok) await yap('geri', '/sync/panel-menu/geri', t('entegre.gecis.geriOldu'), true);
  };
  const satirlar = r ? (tumu ? r.satirlar : r.satirlar.slice(0, GORUNEN_SATIR)) : [];
  const s = r?.sayilar;
  // Rapor sayıları: eşleşen = panelle eşleştirilen, alan farkı = fiyat/L/KDV/ad/kategori, çakışan = aynı site kalemi iki yerde
  // (shared/panel-menu.ts); teknik sözcüklerin açıklaması üzerine gelince ya da dokununca
  const sayimlar: { n: number; ad: string; terim?: TerimAdi }[] = s
    ? [
        { n: s.eslesen, ad: t('entegre.sayim.eslesen'), terim: 'eşleşen' as const },
        { n: s.alanFarki, ad: t('entegre.sayim.alanFarki'), terim: 'alan farkı' as const },
        { n: s.kasadaVar, ad: t('entegre.sayim.kasadaVar') },
        { n: s.cakisan, ad: t('entegre.sayim.cakisan'), terim: 'çakışan' as const },
        { n: s.ikiz ?? 0, ad: t('entegre.sayim.ikiz') },
        { n: s.paneldeVar, ad: t('entegre.sayim.paneldeVar') },
        { n: s.eskiSite, ad: t('entegre.sayim.eskiSite'), terim: 'eski site ürünü' as const },
        { n: s.yerel, ad: t('entegre.sayim.yerel'), terim: 'yerel ürün' as const },
        { n: s.zatenPanel, ad: t('entegre.sayim.zatenPanel') },
      ].filter((x, i) => i === 0 || x.n)
    : [];
  return (
    <div className={SECTION}>
      <h3 className={SECTION_TITLE}>{GECIS_ADI.baslik}</h3>
      {m.gecis && (
        <Status ok idle={m.gecis.yon === 'geri'}>
          {m.gecis.yon === 'panel' ? t('entegre.gecis.panelBasladi', { at: tarihSaat(m.gecis.at, dil), kim: sunucuMetni(dil, m.gecis.kim) }) : t('entegre.gecis.karmayaDonuldu', { at: tarihSaat(m.gecis.at, dil), kim: sunucuMetni(dil, m.gecis.kim) })}
          <span className={DETAIL}>
            {m.gecis.yon === 'panel'
              ? t('entegre.gecis.eslendi', { urun: m.gecis.urun, ek: m.gecis.yeni ? t('entegre.gecis.eslendiYeni', { yeni: m.gecis.yeni }) : '', ek2: m.gecis.eskiSite ? t('entegre.gecis.eslendiEski', { eskiSite: m.gecis.eskiSite }) : '' })
              : t('entegre.gecis.yenidenSiteden', { urun: m.gecis.urun })}
            {m.gecis.yedek ? t('entegre.gecis.yedek', { yedek: m.gecis.yedek }) : ''}
          </span>
        </Status>
      )}
      {r && s && (
        <Status ok={r.engelleyen === 0} error={r.engelleyen > 0}>
          <Terim ad="geçiş raporu">{t('entegre.gecis.rapor')}</Terim>
          {` ${tarihSaat(r.at, dil)}: `}
          {r.engelleyen ? `${r.engelleyen} ` : ''}
          <Terim ad="engel">{t('entegre.gecis.engelleyen')}</Terim>
          {r.engelleyen ? '' : t('entegre.gecis.engelYok')}
          <span className={DETAIL}>
            {sayimlar.map((x, i) => (
              <Fragment key={x.ad}>
                {i > 0 && ' · '}
                {x.n} {x.terim ? <Terim ad={x.terim}>{x.ad}</Terim> : x.ad}
              </Fragment>
            ))}
          </span>
          {r.genel.map((g) => (
            <span key={g} className={ERR}>
              {sunucuMetni(dil, g)}
            </span>
          ))}
          <span className={DETAIL}>
            {r.panele === 'panel' ? t('entegre.gecis.raporGitti') : r.panele === 'hata' ? t('entegre.gecis.raporGitmedi') : t('entegre.gecis.raporKasada')}
          </span>
        </Status>
      )}
      {satirlar.length > 0 && (
        <ul className="space-y-1 rounded-[var(--r-tile)] bg-[var(--admin-surface-2)] px-3 py-2.5 text-xs">
          {satirlar.map((x, i) => (
            <li key={`${x.tur}-${x.urunId ?? x.panelId ?? i}`} className="[overflow-wrap:anywhere]">
              <span className={cn('font-semibold', x.engeller ? 'text-[var(--admin-danger-ink)]' : 'text-[var(--admin-text)]')}>
                {SATIR_ETIKETI[x.tur].terim ? <Terim ad={SATIR_ETIKETI[x.tur].terim!}>{SATIR_ETIKETI[x.tur].ad}</Terim> : SATIR_ETIKETI[x.tur].ad}
              </span>
              {` · ${x.ad}: `}
              <span className="text-muted">{sunucuMetni(dil, x.detay)}</span>
            </li>
          ))}
        </ul>
      )}
      {r && (r.satirlar.length > GORUNEN_SATIR || r.kesilen > 0) && (
        <Button size="sm" variant="ghost" onClick={() => setTumu(!tumu)}>
          {tumu ? t('entegre.gecis.dahaAz') : t('entegre.gecis.butunSatirlar', { satirlar: r.satirlar.length + r.kesilen })}
        </Button>
      )}
      {canSync ? (
        <div className="flex flex-wrap items-center gap-3 pt-1">
          {gecis && (
            <Button size="sm" icon={<RefreshCw className="size-4" />} loading={busy === 'dene'} disabled={!!busy} onClick={() => void yap('dene', '/sync/panel-menu/gecis/dene', t('entegre.gecis.raporHazir'))}>
              {GECIS_ADI.dene}
            </Button>
          )}
          {gecis && (
            <Button size="sm" variant="primary" loading={busy === 'gec'} disabled={!!busy || !temiz || !!neden} onClick={() => void gec()}>
              {GECIS_ADI.gec}
            </Button>
          )}
          {panelde && (
            <Button size="sm" variant="dangerOutline" loading={busy === 'geri'} disabled={!!busy} onClick={() => void geri()}>
              {GECIS_ADI.geri}
            </Button>
          )}
        </div>
      ) : (
        <p className="text-xs text-muted">{t('entegre.gecis.yetki')}</p>
      )}
      {canSync && gecis && neden && <p className="text-xs text-muted">{t('entegre.gecis.kapali', { gec: GECIS_ADI.gec, neden })}</p>}
    </div>
  );
}

/**
 * Sitedeki karaoke rezervasyonlarının okunması (§2.4): siparişlerle aynı sürüm sinyalinden, "Online siparişleri çek"
 * kapalıyken de. Planda oda yoksa hiç okunmaz
 */
function KaraokeStatus({ k }: { k: SyncStatus['karaoke'] }) {
  const t = useT();
  const dil = useDilDegeri();
  if (!k.on) {
    return (
      <div className={SECTION}>
        <Status idle>{t('entegre.karaoke.odaYok')}</Status>
      </div>
    );
  }
  return (
    <div className={SECTION}>
      <Status ok={!!k.pulledAt} idle={k.closed || !k.pulledAt} error={!!k.lastError && !k.closed}>
        {k.closed
          ? t('entegre.karaoke.siteAcmadi')
          : k.pulledAt
            ? t('entegre.karaoke.sonCekim', { pulledAt: tarihSaat(k.pulledAt, dil), count: k.count, date: String(k.date) })
            : t('entegre.karaoke.cekilmedi')}
        {k.lastError && !k.closed && <span className={ERR}>{t('entegre.hata', { lastError: sunucuMetni(dil, k.lastError) })}</span>}
      </Status>
      <p className="text-xs text-muted">{t('entegre.karaoke.siklik')}</p>
    </div>
  );
}

/**
 * lafmaliyet kartı: bağlantı, kurulum modu kapısı, giden kutusu, son günün lafmaliyet'teki durumu (geçiş günü,
 * eşleşmeyen ürünler), geçmiş günler ve maliyet. Bağlantı yokken sakin dil (sahibin kararı: varsayılan kapalı)
 */
function LafmaliyetCard({
  s,
  badge,
  canSync,
  canCost,
  run,
  busy,
}: {
  s: SyncStatus['lafmaliyet'];
  badge: React.ReactNode;
  canSync: boolean;
  canCost: boolean;
  run: (path: string, ok: string) => Promise<void>;
  busy: string | null;
}) {
  const t = useT();
  const dil = useDilDegeri();
  const qc = useQueryClient();
  const [range, setRange] = useState<{ from: string; to: string } | null>(null);
  const [sending, setSending] = useState(false);
  const from = range?.from ?? s.backfill.from ?? '';
  const to = range?.to ?? s.backfill.to;
  const answer = s.answer ? answerText(s.answer, dil) : null;
  const unmatched = s.answer ? unmatchedCount(s.answer) : 0;
  // Ana para birimi olmayan şubede panelde Bağla yok (P7): satır sakin bilgi, Bağla'nın yolu yazılmaz
  const unmatchedRow = unmatchedLine(useBoot().profil?.paraBirimi, dil);
  const staff = s.answer ? staffAnswerText(s.answer, s.staffIssues, dil) : null;
  // Para birimi yüzünden bekleyen günler kendi satırında; giden kutusu satırı ötekileri sayar (bekleyen yoksa bugünkü gibi)
  const waitingDays = s.waitingDays ?? [];
  const queued = s.pending - (s.waiting ?? 0);
  const queuedDays = s.pendingDays.filter((d) => !waitingDays.includes(d));
  // Son başarılı çekimden sonraki hata (gün sonundaki kendiliğinden çekim de yazar)
  const costsError = s.costsError && (!s.costsAt || (s.costsError.at ?? 0) > s.costsAt) ? s.costsError.message : null;
  const backfill = async () => {
    setSending(true);
    try {
      const r = await post<{ queued: number; training?: number; failed?: number }>('/sync/lafmaliyet/backfill', { from, to });
      // Kurulum modunda kapanan günler hiç gitmez (eğitim günü); gövdesi kurulamayan günün nedeni denetim kaydında
      const training = r.training ? t('entegre.gonder.egitim', { training: r.training }) : '';
      const failed = r.failed ? t('entegre.gonder.kurulamadi', { failed: r.failed }) : '';
      if (r.queued) toast.ok(t('entegre.gonder.sirada', { queued: r.queued, training, failed }));
      else if (r.failed) toast.err(t('entegre.gonder.gitmedi', { failed: r.failed, training }));
      else toast.info(t('entegre.gonder.yok', { training }));
      setRange(null);
    } catch (e) {
      toast.err(errorMessage(e));
    } finally {
      setSending(false);
      // Başarısız istekte de: giden kutusu ve hata kartta hemen görünür
      void qc.invalidateQueries({ queryKey: ['sync'] });
    }
  };

  return (
    // Adres alt başlıkta; bağlantının sağlığını giden kutusu satırı söyler (adresin tanımlı olması "bağlı" demek değil)
    <Card title={t('entegre.aktarim.baslik')} subtitle={s.configured ? address(s.url) : undefined} actions={badge}>
      <div className="space-y-2">
        {!s.configured ? (
          <Status idle>
            {t('entegre.aktarim.elle', { ek: s.url ? t('entegre.aktarim.yarim', { url: s.url }) : t('entegre.aktarim.kurulmadi') })}
          </Status>
        ) : (
          <>
            <StatusGroup>
              {s.branch === null && <Status idle>{sunucuMetni(dil, SUBE_YOK_METNI)}</Status>}
              {s.training && (
                <Status idle>
                  {t('entegre.aktarim.kurulumModu', { ek: canCost ? t('entegre.aktarim.maliyetYeter') : '' })}
                </Status>
              )}
              {(queued > 0 || !waitingDays.length) && (
                <Status ok={!s.failing} idle={!!queued && !s.failing} error={!!s.failing}>
                  {!queued
                    ? t('entegre.kutu.bos')
                    : s.failing
                      ? t('entegre.kutu.gidemedi', { queued, failing: s.failing, join: queuedDays.join(', ') })
                      : t('entegre.kutu.sirada', { queued, join: queuedDays.join(', ') })}
                  {s.lastError && <span className={ERR}>{t('entegre.sonHata', { lastError: sunucuMetni(dil, s.lastError) })}</span>}
                </Status>
              )}
              {waitingDays.length > 0 && (
                <Status idle>
                  {t('entegre.kutu.bekliyor', { waitingDays: waitingDays.length, join: waitingDays.join(', ') })}
                  {s.waitingReason && <span className={DETAIL}>{sunucuMetni(dil, s.waitingReason)}</span>}
                </Status>
              )}
              {answer && (
                <Status ok idle={answer.tone === 'idle'}>
                  {answer.text}
                </Status>
              )}
              {s.answer && unmatched > 0 && (
                <Status idle={unmatchedRow.idle}>
                  {parcala(t('entegre.eslesmeyen'), { title: unmatchedRow.title, unmatched, date: dayLabel(s.answer.date, dil), ek: s.answer.unmatched?.length ? `: ${unmatchedText(s.answer.unmatched, unmatched, undefined, dil)}` : '', parca: <span className={DETAIL}>{unmatchedRow.detail}</span> })}
                </Status>
              )}
              {staff && (
                <Status ok={staff.tone === 'ok'}>
                  {staff.text}
                  {staff.detail && <span className={DETAIL}>{staff.detail}</span>}
                </Status>
              )}
            </StatusGroup>

            <div className={SECTION}>
              <h3 className={SECTION_TITLE}>{t('entegre.gecmis.baslik')}</h3>
              <p className="text-xs text-muted">
                {t('entegre.gecmis.not', { ek: !s.backfill.from
                  ? t('entegre.gecmis.bilinmiyor')
                  : s.backfill.from > s.backfill.to
                    ? t('entegre.gecmis.yok', { from: dayLabel(s.backfill.from, dil) })
                    : s.backfill.unsent
                      ? t('entegre.gecmis.var', { from: dayLabel(s.backfill.from, dil), unsent: s.backfill.unsent })
                      : t('entegre.gecmis.hepsiGitti', { from: dayLabel(s.backfill.from, dil) }) })}
              </p>
              {/* Telefonda iki tarih yan yana, düğme altta tam genişlik; genişte tek satır. Düğme alanlarla aynı boyda (36 / 44 px):
                  yan yana duran alan ve düğmenin tabanı ve tepesi hizalı */}
              <div className="grid grid-cols-2 items-end gap-2 pt-1 sm:flex sm:flex-wrap sm:gap-3">
                <Field label={t('entegre.gecmis.baslangic')} className="sm:w-40">
                  <Input type="date" value={from} max={to} onChange={(e) => setRange({ from: e.target.value, to })} />
                </Field>
                <Field label={t('entegre.gecmis.bitis')} className="sm:w-40">
                  <Input type="date" value={to} min={from || undefined} onChange={(e) => setRange({ from, to: e.target.value })} />
                </Field>
                <Button className="col-span-2 sm:col-auto" icon={<History className="size-4" />} loading={sending} disabled={!canSync || s.training || !from || !to || from > to} onClick={backfill}>
                  {t('entegre.gecmis.gonder')}
                </Button>
              </div>
            </div>


            {/* Maliyet yalnız maliyet yetkisine: personel maliyetin varlığını da görmez (sunucu tarihi de göndermez) */}
            {canCost && (
              <div className={SECTION}>
                <Status ok={!!s.costsAt} idle={!s.costsAt} error={!!costsError}>
                  {s.costsAt ? t('entegre.maliyet.sonCekim', { costsAt: tarihSaat(s.costsAt, dil) }) : t('entegre.maliyet.cekilmedi')}
                  {costsError && <span className={ERR}>{t('entegre.maliyet.sonDeneme', { costsError: sunucuMetni(dil, costsError) })}</span>}
                </Status>
                <Button size="sm" icon={<CloudDownload className="size-4" />} loading={busy === '/sync/lafmaliyet/costs/pull'} disabled={!canSync} onClick={() => void run('/sync/lafmaliyet/costs/pull', t('entegre.maliyet.cekildi'))}>
                  {t('entegre.maliyet.cek')}
                </Button>
              </div>
            )}
          </>
        )}
      </div>
    </Card>
  );
}
