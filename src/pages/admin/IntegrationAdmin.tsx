import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, CircleAlert, CloudDownload, History, Info, RefreshCw, XCircle } from 'lucide-react';
import { createContext, type ReactNode, useContext, useState } from 'react';
import { type GecisSatiri, menuKaynagiMetni, type PanelMenuDurumu } from '@shared/panel-menu';
import { SUBE_YOK_METNI } from '@shared/sube';
import { fmtDateTime } from '@shared/time';
import { Button } from '@/components/ui/Button';
import { confirmDialog } from '@/components/ui/Confirm';
import { Field, Input, Toggle } from '@/components/ui/Field';
import { ErrorState, Skeleton } from '@/components/ui/misc';
import { Badge, Card, CARD, CODE, PageHeader, SetupNotes, type Tone } from '@/components/admin/ui';
import { errorMessage, get, post, put } from '@/lib/api';
import { useCan } from '@/lib/auth';
import { useBoot } from '@/lib/boot';
import { cn } from '@/lib/cn';
import { answerText, type DayAnswer, dayLabel, type StaffIssues, staffAnswerText, unmatchedCount, unmatchedText } from '@/lib/lafmaliyet';
import { toast } from '@/lib/toast';
import { SITE_ANAHTAR_ENV } from '@shared/eski-adlar';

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
  /** ModPOS dönemi lafmaliyet'ten (server/sync/modpos.ts); eski sunucu göndermez */
  modpos?: ModposStatus;
  /** Menünün Asil yönetim panelinden alınması (server/sync/panel-menu.ts); eski sunucu göndermez */
  panelMenu?: PanelMenuDurumu;
}

interface ModposStatus {
  configured: boolean;
  pulledAt: number | null;
  checkedAt: number | null;
  days: number;
  from: string | null;
  to: string | null;
  products: number;
  error: { message: string; at: number | null } | null;
  /** Sonraki kendiliğinden deneme; bağlantı ya da şube yoksa null (eski sunucu göndermez) */
  nextAutoAt?: number | null;
  nextAutoReason?: 'gunluk' | 'isaret' | 'yeniden' | null;
  /** Bu iş gününün başarısız kendiliğinden denemeleri ve üst sınırı */
  autoFailures?: number;
  autoMaxFailures?: number;
  /** Asil yönetim panelinde kasanın henüz çekmediği değişiklik var */
  pendingSignal?: boolean;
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
      state: !s.menu.linked ? 'Kurulmadı' : s.menu.state?.lastError ? 'Hata' : s.menu.auto ? 'Otomatik' : 'Elle',
    },
    online: {
      tone: !s.online.configured || !s.online.enabled ? 'neutral' : s.online.state?.lastError ? 'danger' : 'success',
      state: !s.menu.linked ? 'Kurulmadı' : !s.online.configured ? 'Anahtar yok' : s.online.enabled ? 'Açık' : 'Kapalı',
    },
    lafmaliyet: {
      tone: !lm.configured ? 'neutral' : lm.failing ? 'danger' : lm.pending || lm.training ? 'info' : 'success',
      state: !lm.configured ? 'Kurulmadı' : lm.failing ? `${lm.failing} gidemedi` : lm.pending ? `${lm.pending} gün sırada` : lm.training ? 'Kurulum modu' : 'Güncel',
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
      if (r.sent) toast.ok('Masa kodları siteye gönderildi');
      else toast.warn('Site masa kodlarını henüz almıyor; 6 saatte bir yeniden denenecek');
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
      if (r?.warning) toast.warn(r.warning);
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
    <PageHeader title="Site ve Asil yönetim paneli" description="Ürünler siteden gelir, satış ve Z Asil yönetim paneline gider" />
  ) : (
    <PageHeader title="Asil yönetim paneli" description="Menü panelden gelir, satış ve Z panele gider" />
  );
  if (!data.data)
    return (
      <div className="space-y-4">
        {header}
        {data.isError ? (
          <ErrorState className={CARD} title="Bağlantı durumu alınamadı" error={data.error} onRetry={() => void data.refetch()} retrying={data.isFetching} />
        ) : (
          <div role="status" aria-label="Yükleniyor…" className="space-y-4">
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
      <Card title="Site · menü" subtitle={s.menu.linked ? address(boot.integrations.laffogatoUrl) : undefined} actions={<StateBadge h={state.menu} />}>
        <div className="space-y-2">
          {s.menu.linked ? (
            <>
              <Status ok={!!menu?.lastSuccessAt} idle={!menu?.lastSuccessAt} error={!!menu?.lastError}>
                {menu?.lastSuccessAt ? `Son başarılı kontrol ${fmtDateTime(menu.lastSuccessAt)}` : 'Henüz eşitlenmedi'}
                {menu?.lastError && <span className={ERR}>Hata: {menu.lastError}</span>}
              </Status>
              <p className="text-xs text-muted">Gün açıkken 15 dakikada bir kontrol edilir, gece sorulmaz; AsilPOS siteye Tükendi yazınca hemen bir kez</p>
              <div className="flex flex-wrap items-center gap-3 pt-1">
                <Toggle checked={s.menu.auto} disabled={!canSync} onChange={(v) => setting({ menuAutoSync: v })} label="Otomatik eşitle" />
                <Button size="sm" icon={<RefreshCw className="size-4" />} loading={busy === '/sync/menu/apply'} onClick={() => void run('/sync/menu/apply', 'Menü eşitlendi')}>
                  Şimdi eşitle
                </Button>
              </div>
            </>
          ) : (
            <Status idle>Site bağlantısı kurulmadı: AsilPOS siteye hiç bağlanmaz; menü olduğu gibi kalır, görseller ve online siparişler gelmez</Status>
          )}
        </div>
      </Card>
      )}
      {/* Bağlantı kalkmış `panel`deki kasada da: kart sorunu ve geri dönüş düğmesini gösterir */}
      {(s.panelMenu?.bagli || s.panelMenu?.kip === 'panel') && <PanelMenuCard m={s.panelMenu} canSync={canSync} />}
      {site && (
      <Card title="Site · online siparişler ve Tükendi" actions={<StateBadge h={state.online} />}>
        <div className="space-y-2">
          <StatusGroup>
            {/* Anahtarın varlığı bağlantının çalıştığını söylemez: ilk başarılı çekime dek sakin. Çekim kapalıysa (anahtar
                tanımlı olsa da) sakin ve kapalı olduğunu söyler */}
            <Status ok={pulling && !!orders?.lastSuccessAt} idle={s.online.configured ? !pulling || !orders?.lastSuccessAt : !s.menu.linked}>
              {s.online.configured
                ? s.online.enabled
                  ? 'Anahtar tanımlı, siparişler imzalı bağlantıyla çekilir'
                  : 'Online sipariş çekimi kapalı: uygulama ve web siparişleri kasaya düşmez'
                : s.menu.linked
                  ? 'Anahtar yok: online siparişler gelmez, Tükendi yalnız AsilPOS’ta değişir'
                  : 'Site bağlantısı kurulmadı: online siparişler gelmez, Tükendi yalnız AsilPOS’ta değişir'}
            </Status>
            {s.online.configured && (
              <>
                {s.online.enabled && (
                  <Status ok={s.online.versionSignal && !!orders?.lastSuccessAt} idle={s.online.versionSignal && !orders?.lastSuccessAt}>
                    {s.online.versionSignal
                      ? 'Yeni online sipariş 20 sn içinde kasaya düşer; gün açıkken 15 dakikada bir liste ayrıca yenilenir'
                      : 'Site anlık bildirim göndermiyor: online siparişler 5 dakikada bir kontrol edilir'}
                  </Status>
                )}
                {/* Kapalıyken son çekim eski bilgidir: onay almaz */}
                <Status ok={pulling && !!orders?.lastSuccessAt} idle={!pulling || !orders?.lastSuccessAt} error={!!orders?.lastError}>
                  {orders?.lastSuccessAt ? `Son çekim ${fmtDateTime(orders.lastSuccessAt)} · ${s.online.open} açık online sipariş` : 'Henüz çekilmedi'}
                  {orders?.lastError && <span className={ERR}>Hata: {orders.lastError}</span>}
                </Status>
                {s.online.soldOutPush.pending > 0 && (
                  <Status>
                    Satışta bilgisi siteye gidemedi: {s.online.soldOutPush.pending} ürün; yeniden denenecek
                    {s.online.soldOutPush.lastError && <span className={DETAIL}>Son hata: {s.online.soldOutPush.lastError}</span>}
                  </Status>
                )}
                {s.online.soldOutPush.rejected > 0 && (
                  <Status>
                    Site {s.online.soldOutPush.rejected} ürünün Satışta bilgisini reddetti; ürün AsilPOS’ta açılınca ya da sitede aynı duruma gelince kalkar
                    {!s.online.soldOutPush.pending && s.online.soldOutPush.lastError && <span className={DETAIL}>Son hata: {s.online.soldOutPush.lastError}</span>}
                  </Status>
                )}
                {s.online.tablesPush?.unsupported && (
                  <Status idle>
                    Masa QR kodları siteye gönderildi ama site henüz almıyor: QR’lar menüyü açar, uygulamadan masaya sipariş site güncellenince düşer; 6 saatte bir yeniden denenir.{' '}
                    <button type="button" disabled={busy === 'tables'} aria-busy={busy === 'tables' || undefined} className="min-h-11 font-medium text-primary-ink underline underline-offset-2 disabled:cursor-progress disabled:opacity-60 pointer-fine:min-h-6" onClick={() => void resendTables()}>
                      {busy === 'tables' ? 'Gönderiliyor…' : 'Şimdi yeniden gönder'}
                    </button>
                  </Status>
                )}
                {s.online.tablesPush?.lastError && !s.online.tablesPush.unsupported && (
                  <Status error>
                    Masa QR kodları siteye gidemedi
                    <span className={ERR}>Hata: {s.online.tablesPush.lastError}</span>
                  </Status>
                )}
                {s.online.tablesPush?.lastSentAt && !s.online.tablesPush.lastError && !s.online.tablesPush.unsupported && (
                  <Status ok>Masa QR kodları sitede: {fmtDateTime(s.online.tablesPush.lastSentAt)}</Status>
                )}
              </>
            )}
          </StatusGroup>
          {s.online.configured && (
            <>
              {/* Anahtar durum satırlarından menü kartındaki gibi bir boy açık */}
              <Toggle className="pt-1" checked={s.online.enabled} disabled={!canSync} onChange={(v) => setting({ onlineOrdersSync: v })} label="Online siparişleri çek" />
              <KaraokeStatus k={s.karaoke} />
            </>
          )}
        </div>
      </Card>
      )}
      <LafmaliyetCard s={s.lafmaliyet} modpos={s.modpos} badge={<StateBadge h={state.lafmaliyet} />} canSync={canSync} canCost={can('rapor.maliyet')} run={run} busy={busy} />
      <SetupNotes>
        {site ? (
          <>
            <p>
              Kasa bilgisayarının ayarları: site için <code className={CODE}>LAFFOGATO_URL</code> ve <code className={CODE}>LAFFOGATO_SYNC_SECRET</code>, Asil yönetim paneli için <code className={CODE}>LAFMALIYET_URL</code> ve <code className={CODE}>LAFMALIYET_SYNC_SECRET</code> (en az 32 karakter). Adres yoksa o sisteme hiç istek gitmez.
            </p>
            <p>
              Karaoke rezervasyonları sitede <code className={CODE}>{SITE_ANAHTAR_ENV}</code> tanımlıysa ve anahtar aynıysa açılır. Masa QR kodları sitenin <code className={CODE}>PUT /api/panel/tables</code> ucuna gider.
            </p>
            <p>Menü ETag ile sorulur; CDN’deki kopya eskiyince istek sitenin veritabanını uyandırır.</p>
          </>
        ) : (
          <p>
            Kasa bilgisayarının ayarları: Asil yönetim paneli için <code className={CODE}>LAFMALIYET_URL</code> ve <code className={CODE}>LAFMALIYET_SYNC_SECRET</code> (en az 32 karakter). Adres yoksa panele hiç istek gitmez.
          </p>
        )}
        <p>
          Açılış adımları ve sözleşme: <code className={CODE}>docs/03-ENTEGRASYON.md</code> (Asil yönetim paneli §8).
        </p>
      </SetupNotes>
    </div>
  );
}

/**
 * Menünün Asil yönetim panelinden alınması (docs/03-ENTEGRASYON.md §4e, §4f): menünün kaynağı (şubenin panel ayarı),
 * panelden gelen ürün sayısı, son eşitleme ve son hata; geçiş döneminde ve sonrasında panele geçiş bölümü. Yalnız kasa
 * panele bağlıyken çizilir. Kaynak "bugünkü gibi" iken panelin menü ucuna hiç istek gitmez: eşitleme satırı yalnız geçiş
 * döneminde ve panel kipinde görünür
 */
function PanelMenuCard({ m, canSync }: { m: PanelMenuDurumu; canSync: boolean }) {
  const gecis = m.kip === 'karma';
  const panelde = m.kip === 'panel';
  const cekiyor = gecis || panelde;
  return (
    <Card
      title="Asil yönetim paneli · menü"
      actions={
        <Badge tone={!cekiyor ? 'neutral' : m.lastError ? 'danger' : m.lastSuccessAt ? 'success' : 'neutral'} dot>
          {!cekiyor ? 'Bugünkü gibi' : m.lastError ? 'Hata' : panelde ? 'Panelden' : 'Geçiş dönemi'}
        </Badge>
      }
    >
      <div className="space-y-2">
        <StatusGroup>
          <Status ok={cekiyor} idle={!cekiyor} error={!!m.kipHata}>
            Menünün kaynağı: {menuKaynagiMetni(m.kip, m.site)}
            {m.bekleyen === 'karma' && !m.kipHata && !panelde && <span className={DETAIL}>Asil yönetim paneli bu şubede geçiş dönemini açtı: gün kapanınca başlar, kasa önce yedek alır</span>}
            {m.bekleyen === 'karma' && !m.kipHata && panelde && <span className={DETAIL}>Asil yönetim paneli geçiş dönemine dönülmesini istedi: gün kapanınca kasa önce yedek alır, siteden gelen ürünleri yeniden siteye bağlar</span>}
            {m.istenen === 'panel' && gecis && <span className={DETAIL}>Asil yönetim paneli menünün tamamını panelden göndermek istiyor. Kasa kendiliğinden geçmez: önce “Panele geçişi dene”, sonra gün kapalıyken “Panele geç”</span>}
            {m.kipHata && <span className={ERR}>{m.kipHata}</span>}
            {m.siteOnerisi && <span className={DETAIL}>{m.siteOnerisi}</span>}
          </Status>
          <Status ok={m.urun > 0} idle={m.urun === 0}>
            Asil yönetim panelinden: {m.urun} ürün
            {m.kaldirilan > 0 && <span className={DETAIL}>{m.kaldirilan} ürün şubenin menüsünden kaldırılmış; geçmiş satışları ve raporları yerinde</span>}
            {m.kip === 'site' && m.urun + m.kaldirilan > 0 && <span className={DETAIL}>Panelden gelmiş ürünler artık eşitlenmiyor: adı ve fiyatı Yönetim › Ürünler’de değiştirilebilir</span>}
          </Status>
          {cekiyor && (
            <Status ok={!!m.lastSuccessAt} idle={!m.lastSuccessAt} error={!!m.lastError}>
              {m.lastSuccessAt ? `Son eşitleme ${fmtDateTime(m.lastSuccessAt)}` : 'Henüz eşitlenmedi: gün açılınca alınır'}
              {m.lastError && <span className={ERR}>Hata: {m.lastError}</span>}
              {!m.lastError && m.not && <span className={DETAIL}>{m.not}</span>}
              {m.uyari && <span className={DETAIL}>{m.uyari}</span>}
            </Status>
          )}
        </StatusGroup>
        {gecis && <p className="text-xs text-muted">Asil yönetim panelinde menü değişince kasa en geç 10 dakikada alır; gün kapalıyken alınmaz, gün açılınca bir kez. Siteden gelen ürünler bugünkü gibi siteden eşitlenir</p>}
        {panelde && (
          <p className="text-xs text-muted">
            {m.site
              ? 'Ürün, ad, fiyat ve KDV Asil yönetim panelinden gelir. Siteden yalnız Tükendi bilgisi ve süt, şurup gibi seçenekler alınır; online sipariş ve masa QR’ı bugünkü gibi'
              : 'Ürün, ad, fiyat ve KDV Asil yönetim panelinden gelir; Tükendi kasada işaretlenir'}
          </p>
        )}
        {/* Kurulumda panel kipinde doğan sitesiz kasada geçiş ve geri dönüş yoktur (DS-2): bölüm yalnız raporu ya da geçişi varsa */}
        {(m.site ? cekiyor || m.rapor || m.gecis : gecis || m.rapor || m.gecis) && <PanelGecisi m={m} canSync={canSync} />}
      </div>
    </Card>
  );
}

const SATIR_ETIKETI: Record<GecisSatiri['tur'], string> = {
  eslesen: 'Eşleşen',
  'alan-farki': 'Alan farkı',
  'kasada-var': 'Kasada var, panelde yok',
  'eski-site': 'Eski site ürünü',
  'panelde-var': 'Panelde var, kasada yok',
  cakisan: 'Çakışan',
  yerel: 'Yerel',
};

/** Rapordan gösterilen satır sayısı (tamamı denetim için durum kaydında) */
const GORUNEN_SATIR = 12;

/**
 * Panele geçiş (tasarım §5.3): "Panele geçişi dene" raporu hiçbir ürünü yazmaz; "Panele geç" yalnız panel istiyorken,
 * gün kapalıyken ve son rapor temizken açılır; panel kipinde "Menüyü yeniden siteden al" kasayı hemen geçiş dönemine
 * döndürür. Düğmeler yalnız patron ve yönetici (`senkron.yonet`); sunucu da denetler
 */
function PanelGecisi({ m, canSync }: { m: PanelMenuDurumu; canSync: boolean }) {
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
      ? 'Asil yönetim panelinde bu şubenin menü kaynağı henüz “Asil yönetim paneli” değil'
      : !r
        ? 'Önce “Panele geçişi dene”'
        : r.engelleyen
          ? `Raporda ${r.engelleyen} engelleyen satır var`
          : r.kaynak !== 'panel'
            ? 'Rapor panel geçişi istemeden önce çıkarıldı; yeniden deneyin'
            : m.gunAcik
              ? 'Gün açıkken geçilmez: önce günü kapatın'
              : null;
  const yap = async (key: string, path: string, ok: string) => {
    setBusy(key);
    try {
      await post(path);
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
      title: 'Menünün kaynağı Asil yönetim paneli olsun mu',
      body: `Kasa önce yedek alır. ${r?.sayilar.eslesen ?? 0} site ürünü panele bağlanır${r?.sayilar.paneldeVar ? `, ${r.sayilar.paneldeVar} ürün açılır` : ''}; satırlar, adisyonlar ve Z değişmez. Geri dönmek için “Menüyü yeniden siteden al”`,
      confirmLabel: 'Panele geç',
      tone: 'primary',
    });
    if (ok) await yap('gec', '/sync/panel-menu/gecis', 'Menünün kaynağı Asil yönetim paneli oldu');
  };
  const geri = async () => {
    const ok = await confirmDialog({
      title: 'Menü yeniden siteden alınsın mı',
      body: 'Kasa hemen geçiş dönemine döner: siteden gelen ürünler yeniden siteden eşitlenir, panelden açılan ürünler panelden. Açık adisyonlar ve geçmiş satışlar değişmez',
      confirmLabel: 'Menüyü yeniden siteden al',
    });
    if (ok) await yap('geri', '/sync/panel-menu/geri', 'Menü yeniden siteden alınıyor');
  };
  const satirlar = r ? (tumu ? r.satirlar : r.satirlar.slice(0, GORUNEN_SATIR)) : [];
  const s = r?.sayilar;
  return (
    <div className={SECTION}>
      <h3 className={SECTION_TITLE}>Panele geçiş</h3>
      {m.gecis && (
        <Status ok idle={m.gecis.yon === 'geri'}>
          {m.gecis.yon === 'panel' ? `Panele geçildi ${fmtDateTime(m.gecis.at)} (${m.gecis.kim})` : `Geçiş dönemine dönüldü ${fmtDateTime(m.gecis.at)} (${m.gecis.kim})`}
          <span className={DETAIL}>
            {m.gecis.yon === 'panel'
              ? `${m.gecis.urun} ürün eşlendi${m.gecis.yeni ? `, ${m.gecis.yeni} yeni` : ''}${m.gecis.eskiSite ? `, ${m.gecis.eskiSite} eski site ürünü menüden kaldırılmış sayıldı` : ''}`
              : `${m.gecis.urun} ürün yeniden siteden eşitleniyor`}
            {m.gecis.yedek ? ` · yedek: ${m.gecis.yedek}` : ''}
          </span>
        </Status>
      )}
      {r && s && (
        <Status ok={r.engelleyen === 0} error={r.engelleyen > 0}>
          {`Son deneme ${fmtDateTime(r.at)}: ${r.engelleyen ? `${r.engelleyen} engelleyen satır` : 'engelleyen satır yok'}`}
          <span className={DETAIL}>
            {[
              `${s.eslesen} eşleşen`,
              s.alanFarki && `${s.alanFarki} alan farkı`,
              s.kasadaVar && `${s.kasadaVar} kasada var, panelde yok`,
              s.cakisan && `${s.cakisan} çakışan`,
              s.paneldeVar && `${s.paneldeVar} panelde var, kasada yok`,
              s.eskiSite && `${s.eskiSite} eski site ürünü`,
              s.yerel && `${s.yerel} yerel`,
              s.zatenPanel && `${s.zatenPanel} zaten panelden`,
            ]
              .filter(Boolean)
              .join(' · ')}
          </span>
          {r.genel.map((g) => (
            <span key={g} className={ERR}>
              {g}
            </span>
          ))}
          <span className={DETAIL}>
            {r.panele === 'panel' ? 'Rapor Asil yönetim paneline de gönderildi' : r.panele === 'hata' ? 'Rapor Asil yönetim paneline gönderilemedi; kasada duruyor' : 'Rapor yalnız kasada (Asil yönetim panelinin geçiş ekranı henüz yok)'}
          </span>
        </Status>
      )}
      {satirlar.length > 0 && (
        <ul className="space-y-1 rounded-[var(--r-tile)] bg-[var(--admin-surface-2)] px-3 py-2.5 text-xs">
          {satirlar.map((x, i) => (
            <li key={`${x.tur}-${x.urunId ?? x.panelId ?? i}`} className="[overflow-wrap:anywhere]">
              <span className={cn('font-semibold', x.engeller ? 'text-[var(--admin-danger-ink)]' : 'text-[var(--admin-text)]')}>{SATIR_ETIKETI[x.tur]}</span>
              {` · ${x.ad}: `}
              <span className="text-muted">{x.detay}</span>
            </li>
          ))}
        </ul>
      )}
      {r && (r.satirlar.length > GORUNEN_SATIR || r.kesilen > 0) && (
        <Button size="sm" variant="ghost" onClick={() => setTumu(!tumu)}>
          {tumu ? 'Daha az göster' : `Bütün satırlar (${r.satirlar.length + r.kesilen})`}
        </Button>
      )}
      {canSync ? (
        <div className="flex flex-wrap items-center gap-3 pt-1">
          {gecis && (
            <Button size="sm" icon={<RefreshCw className="size-4" />} loading={busy === 'dene'} disabled={!!busy} onClick={() => void yap('dene', '/sync/panel-menu/gecis/dene', 'Rapor hazır; hiçbir şey değişmedi')}>
              Panele geçişi dene
            </Button>
          )}
          {gecis && (
            <Button size="sm" variant="primary" loading={busy === 'gec'} disabled={!!busy || !temiz || !!neden} onClick={() => void gec()}>
              Panele geç
            </Button>
          )}
          {panelde && (
            <Button size="sm" variant="dangerOutline" loading={busy === 'geri'} disabled={!!busy} onClick={() => void geri()}>
              Menüyü yeniden siteden al
            </Button>
          )}
        </div>
      ) : (
        <p className="text-xs text-muted">Bu düğmeler yalnız patron ve yönetici içindir.</p>
      )}
      {canSync && gecis && neden && <p className="text-xs text-muted">“Panele geç” kapalı: {neden}</p>}
    </div>
  );
}

/**
 * Sitedeki karaoke rezervasyonlarının okunması (§2.4): siparişlerle aynı sürüm sinyalinden, "Online siparişleri çek"
 * kapalıyken de. Planda oda yoksa hiç okunmaz
 */
function KaraokeStatus({ k }: { k: SyncStatus['karaoke'] }) {
  if (!k.on) {
    return (
      <div className={SECTION}>
        <Status idle>Karaoke rezervasyonları okunmuyor: masa planında karaoke odası (oda türünde masa) yok</Status>
      </div>
    );
  }
  return (
    <div className={SECTION}>
      <Status ok={!!k.pulledAt} idle={k.closed || !k.pulledAt} error={!!k.lastError && !k.closed}>
        {k.closed
          ? 'Site karaoke rezervasyonlarını AsilPOS’a açmadı: sitedeki anahtar eksik ya da farklı'
          : k.pulledAt
            ? `Karaoke rezervasyonları: son çekim ${fmtDateTime(k.pulledAt)} · ${k.count} rezervasyon (${k.date})`
            : 'Karaoke rezervasyonları henüz çekilmedi: gün açılınca ya da oda adisyonu açılınca'}
        {k.lastError && !k.closed && <span className={ERR}>Hata: {k.lastError}</span>}
      </Status>
      <p className="text-xs text-muted">Gün açıkken site rezervasyon değişince, en sık 5 dakikada bir; oda adisyonu açılınca ve elle. “Online siparişleri çek” kapalıyken de okunur</p>
    </div>
  );
}

/** ModPOS döneminin son başarılı çekimden sonraki hatası (kendiliğinden çekim de yazar) */
const modposError = (m: ModposStatus) => (m.error && (!m.pulledAt || (m.error.at ?? 0) > m.pulledAt) ? m.error.message : null);

/**
 * ModPOS dönemi bölümü yalnız o döneme ait gün ya da hata varken çizilir (28 Kas 2026, sahibin isteği): ModPOS'u hiç
 * olmamış yeni şubede görünmez. Çekim yine günde bir kendiliğinden sürer; gün gelince ya da çekim düşünce bölüm ve elle
 * çekim düğmesi görünür
 */
const showModpos = (m: ModposStatus) => m.days > 0 || !!modposError(m);

/** Yetkisiz kullanıcıya düğmenin neden kapalı olduğu (sahip 30 Kas: kasiyer oturumunda "çalışmıyor" sanıldı) */
const MODPOS_YETKI_METNI = 'Bu düğme yalnız patron ve yönetici içindir; geçmiş kendiliğinden de iner.';

/** Sonraki kendiliğinden deneme satırı; eski sunucu göndermezse ya da bağlantı yoksa null */
function modposNextText(m: ModposStatus, now = Date.now()): string | null {
  if (!m.nextAutoAt) return null;
  const when = m.nextAutoAt <= now + 60_000 ? 'bir dakika içinde' : fmtDateTime(m.nextAutoAt);
  const max = m.autoMaxFailures ?? 4;
  if (m.nextAutoReason === 'isaret') return `Asil yönetim panelinde yeni değişiklik var; sonraki kendiliğinden deneme ${when}`;
  if ((m.autoFailures ?? 0) >= max) return `Bugün ${max} kendiliğinden deneme başarısız oldu; sonraki kendiliğinden deneme ${when}`;
  if (m.nextAutoReason === 'yeniden') return `Son kendiliğinden deneme başarısız (${m.autoFailures ?? 0}/${max}); yeniden deneme ${when}`;
  return `Sonraki kendiliğinden deneme ${when}${m.nextAutoAt > now + 60_000 ? ' (iş günü başına bir; kasa kapalıysa açılınca)' : ''}`;
}

/**
 * ModPOS dönemi (AsilPOS'tan önceki günler) lafmaliyet'ten: kaç gün, hangi aralık, son çekim ve hata; elle çekim. Günler
 * Raporlar'da ve Uzaktan'da "ModPOS" etiketiyle görünür, iş gününe ve Z'ye girmez. Tutar yazılmaz (yalnız gün sayısı)
 */
function ModposSection({ m, canSync, run, busy }: { m: ModposStatus; canSync: boolean; run: (path: string, ok: string) => Promise<void>; busy: string | null }) {
  const error = modposError(m);
  const next = modposNextText(m);
  const range = m.from && m.to ? (m.from === m.to ? dayLabel(m.from) : `${dayLabel(m.from)} – ${dayLabel(m.to)}`) : null;
  return (
    <div className={SECTION}>
      <h3 className={SECTION_TITLE}>ModPOS dönemi</h3>
      <Status ok={!!m.pulledAt && !error} idle={!m.pulledAt && !error} error={!!error}>
        {!m.pulledAt
          ? 'ModPOS dönemi henüz çekilmedi; kendiliğinden çekilir'
          : m.days
            ? `${m.days} ModPOS günü (${range})${m.products ? `, dönemin ${m.products} satırlık ürün listesi` : ''}; son çekim ${fmtDateTime(m.pulledAt)}`
            : `Asil yönetim panelinde bu şubenin ModPOS günü yok; son çekim ${fmtDateTime(m.pulledAt)}`}
        {error && <span className={ERR}>Son deneme: {error}</span>}
        {next && <span className={DETAIL}>{next}</span>}
      </Status>
      <p className="text-xs text-muted">AsilPOS’tan önceki günler indirim, ödenmez, KDV ve Z numarasıyla Raporlar’da ve Uzaktan’da “ModPOS” etiketiyle görünür; iş gününe ve Z’ye girmez</p>
      <Button size="sm" icon={<CloudDownload className="size-4" />} loading={busy === '/sync/lafmaliyet/modpos/pull'} disabled={!canSync} onClick={() => void run('/sync/lafmaliyet/modpos/pull', 'ModPOS dönemi çekildi')}>
        ModPOS dönemini çek
      </Button>
      {!canSync && <p className="text-xs text-muted">{MODPOS_YETKI_METNI}</p>}
    </div>
  );
}

/**
 * lafmaliyet kartı: bağlantı, kurulum modu kapısı, giden kutusu, son günün lafmaliyet'teki durumu (geçiş günü,
 * eşleşmeyen ürünler), geçmiş günler ve maliyet. Bağlantı yokken sakin dil (sahibin kararı: varsayılan kapalı)
 */
function LafmaliyetCard({
  s,
  modpos,
  badge,
  canSync,
  canCost,
  run,
  busy,
}: {
  s: SyncStatus['lafmaliyet'];
  modpos?: ModposStatus;
  badge: React.ReactNode;
  canSync: boolean;
  canCost: boolean;
  run: (path: string, ok: string) => Promise<void>;
  busy: string | null;
}) {
  const qc = useQueryClient();
  const [range, setRange] = useState<{ from: string; to: string } | null>(null);
  const [sending, setSending] = useState(false);
  const from = range?.from ?? s.backfill.from ?? '';
  const to = range?.to ?? s.backfill.to;
  const answer = s.answer ? answerText(s.answer) : null;
  const unmatched = s.answer ? unmatchedCount(s.answer) : 0;
  const staff = s.answer ? staffAnswerText(s.answer, s.staffIssues) : null;
  // Son başarılı çekimden sonraki hata (gün sonundaki kendiliğinden çekim de yazar)
  const costsError = s.costsError && (!s.costsAt || (s.costsError.at ?? 0) > s.costsAt) ? s.costsError.message : null;
  const backfill = async () => {
    setSending(true);
    try {
      const r = await post<{ queued: number; training?: number }>('/sync/lafmaliyet/backfill', { from, to });
      // Kurulum modunda kapanan günler hiç gitmez (eğitim günü)
      const training = r.training ? `; ${r.training} eğitim günü (kurulum modunda kapandı) gönderilmez` : '';
      if (r.queued) toast.ok(`${r.queued} gün kuyruğa alındı, gönderim başladı${training}`);
      else toast.info(`Bu aralıkta gönderilecek kapanmış gün yok${training}`);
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
    <Card title="Asil yönetim paneli · günlük satış, Z ve maliyet" subtitle={s.configured ? address(s.url) : undefined} actions={badge}>
      <div className="space-y-2">
        {!s.configured ? (
          <Status idle>
            {s.url ? `Asil yönetim paneli bağlantısı yarım: adres var (${s.url}), anahtar eksik ya da kısa.` : 'Asil yönetim paneli bağlantısı kurulmadı.'} Gün sonu gitmez; satış listesi ve Z elle aktarılır (Raporlar › Asil paneline aktarım, Kasa › Z)
          </Status>
        ) : (
          <>
            <StatusGroup>
              {s.branch === null && <Status idle>{SUBE_YOK_METNI}</Status>}
              {s.training && (
                <Status idle>
                  Kurulum modu: günler Asil yönetim paneline gönderilmez (örnek PIN’ler açık ya da yazarkasa eğitim simülatöründe). Bu modda kapanan gün eğitim günüdür, kurulum modu kapansa da hiç gitmez.{canCost ? ' Bağlantıyı denemek için “Maliyetleri çek” yeterli.' : ''} Gerçek ilk gün kurulum modu kapandıktan sonra açılıp kapanınca gider
                </Status>
              )}
              <Status ok={!s.failing} idle={!!s.pending && !s.failing} error={!!s.failing}>
                {!s.pending
                  ? 'Giden kutusu boş'
                  : s.failing
                    ? `Giden kutusunda ${s.pending} gün, ${s.failing} gün gönderilemedi (${s.pendingDays.join(', ')})`
                    : `Giden kutusunda ${s.pending} gün sırasını bekliyor, dakikada 20 gün gider (${s.pendingDays.join(', ')})`}
                {s.lastError && <span className={ERR}>Son hata: {s.lastError}</span>}
              </Status>
              {answer && (
                <Status ok idle={answer.tone === 'idle'}>
                  {answer.text}
                </Status>
              )}
              {s.answer && unmatched > 0 && (
                <Status>
                  Asil yönetim panelinde eşleşmeyen {unmatched} ürün ({dayLabel(s.answer.date)}){s.answer.unmatched?.length ? `: ${unmatchedText(s.answer.unmatched, unmatched)}` : ''}
                  <span className={DETAIL}>Asil yönetim paneli › Ayarlar › AsilPOS (kasa) bölümünde Bağla ya da Ürünler › Site menüsü; kayıtlı günler yeniden gönderilmeden bağlanır</span>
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
              <h3 className={SECTION_TITLE}>Geçmiş günler</h3>
              <p className="text-xs text-muted">
                {!s.backfill.from
                  ? 'Asil yönetim panelinin geçiş günü henüz bilinmiyor (seçilmedi ya da hiç gün gönderilmedi). Bağlantı sonradan kurulduysa gönderilecek aralığı seçin'
                  : s.backfill.from > s.backfill.to
                    ? `Asil yönetim panelindeki geçiş günü ${dayLabel(s.backfill.from)}: o güne kadar gönderilecek geçmiş gün yok`
                    : s.backfill.unsent
                      ? `Geçiş günü ${dayLabel(s.backfill.from)}: o günden düne kadar gönderilmemiş ${s.backfill.unsent} kapanmış gün var`
                      : `Geçiş günü ${dayLabel(s.backfill.from)}: o günden bu yana gönderilmemiş kapanmış gün yok`}
                . Daha önce gitmiş gün yeniden gitmez; tek günü yeniden göndermek için Kasa › Geçmiş günler › Z › Gönder
              </p>
              {/* Telefonda iki tarih yan yana, düğme altta tam genişlik; genişte tek satır. Düğme alanlarla aynı boyda (36 / 44 px):
                  yan yana duran alan ve düğmenin tabanı ve tepesi hizalı */}
              <div className="grid grid-cols-2 items-end gap-2 pt-1 sm:flex sm:flex-wrap sm:gap-3">
                <Field label="Başlangıç" className="sm:w-40">
                  <Input type="date" value={from} max={to} onChange={(e) => setRange({ from: e.target.value, to })} />
                </Field>
                <Field label="Bitiş" className="sm:w-40">
                  <Input type="date" value={to} min={from || undefined} onChange={(e) => setRange({ from, to: e.target.value })} />
                </Field>
                <Button className="col-span-2 sm:col-auto" icon={<History className="size-4" />} loading={sending} disabled={!canSync || s.training || !from || !to || from > to} onClick={backfill}>
                  Geçmiş günleri gönder
                </Button>
              </div>
            </div>

            {modpos && showModpos(modpos) && <ModposSection m={modpos} canSync={canSync} run={run} busy={busy} />}

            {/* Maliyet yalnız maliyet yetkisine: personel maliyetin varlığını da görmez (sunucu tarihi de göndermez) */}
            {canCost && (
              <div className={SECTION}>
                <Status ok={!!s.costsAt} idle={!s.costsAt} error={!!costsError}>
                  {s.costsAt ? `Maliyetler ${fmtDateTime(s.costsAt)} tarihinde çekildi; her gün sonunda kendiliğinden yenilenir` : 'Maliyetler henüz çekilmedi; ilk gün sonunda kendiliğinden çekilir'}
                  {costsError && <span className={ERR}>Son deneme: {costsError}</span>}
                </Status>
                <Button size="sm" icon={<CloudDownload className="size-4" />} loading={busy === '/sync/lafmaliyet/costs/pull'} disabled={!canSync} onClick={() => void run('/sync/lafmaliyet/costs/pull', 'Maliyetler çekildi')}>
                  Maliyetleri çek
                </Button>
              </div>
            )}
          </>
        )}
      </div>
    </Card>
  );
}
