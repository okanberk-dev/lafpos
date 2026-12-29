import { useKapi, useProfil } from '@/lib/profilKapisi';
import { type Ceviri, useDilDegeri, useT } from '@/lib/dil';
import { tarihSaat, yuzde } from '@/lib/rapor-bicim';
import { anomaliMetni, uyariMetni } from '@/lib/anomali-metni';
import { sunucuMetni } from '@/lib/sunucu-metni';
import type { Dil } from '@shared/dil';
import { kapiAcik } from '@shared/profil-ekranlari';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { SetupCard } from '@/components/admin/SetupCard';
import { AlertTriangle, ChevronRight, Cloud, Globe, HardDrive, Info, MonitorSmartphone, PlugZap, ShieldAlert, ShoppingBag, Wifi } from 'lucide-react';
import { type ReactNode, useEffect } from 'react';
import { Link } from 'react-router';
import { tl, tlShort } from '@shared/money';
import { type PavoKdvRet, pavoRetMetni } from '@shared/pavo-kdv-ret';
import { fmtTime } from '@shared/time';
import { visibleSections } from '@/components/admin/sections';
import { Badge, Card, CARD, EmptyState, IconBox, type KpiCell, KpiStrip, KpiStripSkeleton, PageHeader, type Tone, TONE_SOFT } from '@/components/admin/ui';
import type { PlatformsData } from '@/components/PlatformInbox';
import { ColumnChart } from '@/components/charts';
import { buttonClass, Ring } from '@/components/ui/Button';
import { ErrorState, ListSkeleton, SizeTag, Skeleton } from '@/components/ui/misc';
import { errorMessage, get } from '@/lib/api';
import { useCan } from '@/lib/auth';
import { useBoot } from '@/lib/boot';
import { cn } from '@/lib/cn';
import { hazirAd } from '@/lib/kafe-dil';
import { onLive } from '@/lib/live';
import { hourBars } from '@/lib/period';
import { REMOTE } from '@/lib/remote';
import type { PatronData } from '@/pages/patron/PatronPage';

interface SyncStatus {
  menu: { linked: boolean; auto: boolean; state: { lastSuccessAt?: number; lastCheckAt?: number; lastError?: string | null; lastErrorAt?: number } | null };
  online: { configured: boolean; enabled: boolean; open: number; state: { lastSuccessAt?: number; lastError?: string | null } | null; soldOutPush: { pending: number; rejected: number; lastError: string | null } };
  lafmaliyet: { configured: boolean; training: boolean; pending: number; failing: number; pendingDays: string[]; lastError: string | null; waitingReason?: string | null; push: { lastRunAt?: number; lastSuccessAt?: number; sent?: number; failed?: number } | null };
  internet: {
    configured: boolean;
    state: 'bilinmiyor' | 'var' | 'yok';
    since: number | null;
    lastOkAt: number | null;
    lastError: string | null;
    pending: { lafmaliyet: number; mal?: number; malRed?: number; site: number; cloud: number; reports?: number; total: number };
    sent: { at: number; count: number } | null;
  };
  /** `durdu`: Uzaktan'ın kullanılabilir anahtarı kalmadı (özet, rapor ve bulut yedeği gitmiyor) */
  cloud: { configured: boolean; url: string | null; lastSuccessAt?: number; lastError?: string | null; durdu?: boolean };
  okc: {
    provider: 'kapali' | 'simulator' | 'tokenx' | 'tokenkablo' | 'pavo';
    mode: string;
    tokenx: { configured: boolean };
    lastError: { message: string; at: number } | null;
    /** Menünün cihazda karşılığı olmayan KDV oranları (yoksa eski sunucu) */
    kisim?: { issues: { rate: number; state: string; message: string | null }[] };
    /** Pavo'nun reddettiği KDV oranları, kod 224 (yoksa eski sunucu) */
    kdvRet?: PavoKdvRet[];
  };
}

/**
 * İnternet satırı: kasa internetsiz çalışır; satır yalnız dışarı gidecek kayıtların durumunu söyler ("İnternet yok · 3
 * kayıt bekliyor", dönünce "Bekleyenler gönderildi")
 */
function internetRow(n: SyncStatus['internet'], t: Ceviri, dil: Dil) {
  const parts = [n.pending.lafmaliyet ? t('genel.internet.panel', { gun: n.pending.lafmaliyet }) : '', n.pending.mal ? t('genel.internet.mal', { sayi: n.pending.mal }) : '', n.pending.site ? t('genel.internet.site', { sayi: n.pending.site }) : '', n.pending.cloud ? t('genel.internet.uzaktanOzeti') : '', n.pending.reports ? t('genel.internet.uzaktanRaporu', { gun: n.pending.reports }) : ''].filter(Boolean).join(' · ');
  const base = { key: 'internet', icon: <Wifi className="size-4" />, label: t('genel.internet.ad') };
  if (n.state === 'yok') {
    const ne = n.since ? t('genel.internet.denBeri', { saat: fmtTime(n.since) }) : t('genel.internet.baglantiYok');
    return { ...base, tone: 'warning' as Tone, state: n.pending.total ? t('genel.internet.yokBekliyor', { sayi: n.pending.total }) : t('genel.internet.yok'), detail: `${t('genel.internet.satisSurer', { ne })}${parts ? t('genel.internet.bekleyen', { liste: parts }) : ''}` };
  }
  if (n.sent) return { ...base, tone: 'success' as Tone, state: t('genel.internet.gonderildi'), detail: t('genel.internet.gonderildiDetay', { saat: fmtTime(n.sent.at), sayi: n.sent.count }) };
  if (n.pending.total) return { ...base, tone: 'info' as Tone, state: t('genel.internet.sirada', { sayi: n.pending.total }), detail: parts };
  return { ...base, tone: (n.state === 'var' ? 'success' : 'neutral') as Tone, state: n.state === 'var' ? t('genel.internet.var') : t('genel.internet.denetlenmedi'), detail: n.lastOkAt ? t('genel.internet.sonBasarili', { zaman: tarihSaat(n.lastOkAt, dil) }) : t('genel.internet.istekYok') };
}

const pct = (v: number | null, dil: Dil) => (v == null ? null : { text: yuzde(Math.abs(v), dil), good: v >= 0 });
const agoOf = (t: Ceviri, dil: Dil) => (at?: number) => (at ? tarihSaat(at, dil) : t('genel.henuzYok'));

/** Kartın satır listesi: gidilecek yeri olan satır bağlantıdır (üzerinde gri, sağda ›), olmayan düz satır */
const ROW = 'flex gap-3 px-4 py-3 sm:px-5';
function RowLink({ to, children, className }: { to?: string; children: ReactNode; className?: string }) {
  if (!to) return <div className={cn(ROW, className)}>{children}</div>;
  return (
    <Link to={to} className={cn(ROW, 'transition-colors hover:bg-hover active:bg-press focus-visible:-outline-offset-2', className)}>
      {children}
      <ChevronRight aria-hidden="true" className="size-4 shrink-0 self-center text-[var(--admin-text-mute)]" />
    </Link>
  );
}

/**
 * Genel bakış (Innex §3 fikir 5): bugünün rakamları tek şeritte, her biri bir referansla; dikkat isteyenler;
 * sistem sağlığı (site, online sipariş, lafmaliyet, yazarkasa, yedek). Personel ciro görmez: sayfa
 * patron.panel ya da rapor.gor ister, sunucu da aynısını denetler.
 */
export default function OverviewAdmin() {
  const can = useCan();
  const qc = useQueryClient();
  const t = useT();
  const dil = useDilDegeri();
  const magaza = !useKapi('masa');
  const ago = agoOf(t, dil);
  // Boyun ayardaki adı (Orta, Büyük): Raporlar ve Patron'daki gibi
  const boot = useBoot();
  const profil = useProfil();
  const sizeLabels = boot.settings.sizeLabels;
  // Site bağı olmayan kasada (DS-2, Ş-E9) site menüsü, online sipariş satırları ve Online karosu yok: o kasaya site
  // siparişi düşmez. Online sipariş yine görünmüşse (bağ sonradan kalktı) karo kalır
  const site = !!boot.integrations.laffogatoUrl;
  const live = useQuery({ queryKey: ['patron'], queryFn: () => get<PatronData>('/reports/patron'), refetchInterval: 60_000, enabled: can('patron.panel') });
  const sync = useQuery({ queryKey: ['sync', 'status'], queryFn: () => get<SyncStatus>('/sync/status'), refetchInterval: 60_000 });
  const backups = useQuery({ queryKey: ['admin', 'backups'], queryFn: () => get<{ files: { name: string; at: number }[] }>('/admin/backups'), enabled: can('ayar.yonet') });
  // Onay bekleyen platform siparişi: üstteki şeridin sorgusu (aynı anahtar ve aynı yetki); yoklamayı şerit yapar,
  // burada ayrı yoklama yok
  const platforms = useQuery({ queryKey: ['platforms'], queryFn: () => get<PlatformsData>('/platforms'), enabled: !REMOTE && can('paket.yonet') && kapiAcik('paketPlatform', profil) });
  // Bağlantı yalnız açılabilecek bölüme (izni olmayan bölüm yönetim listesine döner)
  const reach = new Set(visibleSections(can, true, !!boot.integrations.lafmaliyetPush, profil).map((s) => s.to));
  const to = (path: string) => (reach.has(path) ? path : undefined);

  useEffect(
    () =>
      onLive((e) => {
        if (e.topic === 'orders' || e.topic === 'cash') qc.invalidateQueries({ queryKey: ['patron'] });
      }),
    [qc],
  );

  // İlk yükleme: başlık hemen, rakamlar yerinde iskelet (sayfa veri gelince zıplamasın)
  const livePending = can('patron.panel') && live.isPending;
  const liveFailed = live.isError && !live.data;
  const d = live.data;
  const s = sync.data;
  // Grafik ve en çok satanlar sütunu yalnız rakam gelirken ya da gelmişken: yoksa ızgarada boş sütun kalırdı
  const main = livePending || !!d;

  // KPI kartı ikonsuz (Keel; rakam, etiket, köşede değişim hapı); ciro öne çıkan koyu kart
  const cells: KpiCell[] = d
    ? [
        {
          key: 'ciro',
          label: t('genel.kpi.netCiro'),
          inverse: true,
          value: tl(d.netSales),
          delta: pct(d.compare.lastWeek.change, dil),
          reference: t('genel.kpi.gecenHafta', { tutar: tl(d.compare.lastWeek.netSales) }),
        },
        {
          key: 'adisyon',
          // Kısa etiket hücreye sığar ("Kapanan adisyon" bilgisayarda da kesiliyordu); "kapanan" referansta
          label: t('genel.kpi.adisyon'),
          value: d.orders,
          delta: pct(d.compare.lastWeek.orders ? Math.round(((d.orders - d.compare.lastWeek.orders) / d.compare.lastWeek.orders) * 100) : null, dil),
          reference: d.orders ? t('genel.kpi.kapanan', { ortalama: tl(d.avgCheck), sayi: d.compare.lastWeek.orders }) : t('genel.kpi.kapananYok', { sayi: d.compare.lastWeek.orders }),
        },
        {
          key: 'acik',
          label: t('genel.kpi.acik'),
          value: d.open.count,
          reference: d.open.count ? t('genel.kpi.tahsilEdilecek', { tutar: tl(d.open.total) }) : t('genel.kpi.tahsilatYok'),
        },
        {
          key: 'indirim',
          label: t('genel.kpi.indirim'),
          value: tl(d.discounts + d.complimentary),
          reference: t('genel.kpi.iptalEdilen', { tutar: tl(d.voided) }),
        },
        ...(site || d.online.orders
          ? [
              {
                key: 'online',
                label: t('genel.kpi.online'),
                value: d.online.orders,
                reference: d.online.orders ? t('genel.kpi.sitedeOdendi', { tutar: tl(d.online.amount) }) : t('genel.kpi.siteSiparisYok'),
              },
            ]
          : []),
      ]
    : [];

  // Her satır düzeltileceği yere götürür (`to`); gidecek yeri olmayan (ya da bölümü kapalı) satır düz kalır
  const attention: { key: string; tone: Tone; title: string; detail: string; to?: string }[] = [];
  const audit = to('/yonetim/denetim');
  // Platformun süresi işleyen siparişi en üstte: kabul ve ret üstteki şeritte (her ekranda)
  const waiting = platforms.data?.orders.filter((o) => o.status === 'bekliyor').length ?? 0;
  if (waiting) attention.push({ key: 'platform', tone: 'danger', title: waiting === 1 ? t('genel.dikkat.platformBir') : t('genel.dikkat.platform', { sayi: waiting }), detail: t('genel.dikkat.platformDetay') });
  for (const a of d?.anomalies ?? []) attention.push({ key: `an-${a.title}`, tone: a.level === 'alarm' ? 'danger' : 'warning', title: anomaliMetni(dil, a.title, magaza), detail: anomaliMetni(dil, a.detail, magaza), to: audit });
  for (const a of (d?.alerts ?? []).slice(0, 6)) attention.push({ key: `al-${a.id}`, tone: a.severity === 'alarm' ? 'danger' : 'warning', title: uyariMetni(dil, a.message, a.kisi), detail: fmtTime(a.at), to: audit });
  // Yalnız denenip gidemeyen gün alarmdır; kuyruğa yeni giren (Geçmiş günleri gönder) sırasını bekler
  const integration = to('/yonetim/entegrasyon');
  if (s?.lafmaliyet.failing) attention.push({ key: 'lm', tone: 'danger', title: t('genel.dikkat.panel', { gun: s.lafmaliyet.failing }), detail: sunucuMetni(dil, s.lafmaliyet.lastError) ?? s.lafmaliyet.pendingDays.join(', '), to: integration });
  // Panelin reddettiği mal girişi kendiliğinden gitmez. Ne yapılacağı nedene göre değişir (bazen yeniden girilmez): Son girişler’de yazar
  if (s?.internet.pending.malRed) attention.push({ key: 'mal-red', tone: 'warning', title: t('genel.dikkat.malRed', { sayi: s.internet.pending.malRed }), detail: t('genel.dikkat.malRedDetay'), to: to('/yonetim/mal-girisi') });
  if (s?.online.soldOutPush.pending) attention.push({ key: 'site-tukendi', tone: 'warning', title: t('genel.dikkat.siteBildirilemeyen', { sayi: s.online.soldOutPush.pending }), detail: sunucuMetni(dil, s.online.soldOutPush.lastError) ?? t('genel.dikkat.yenidenDenenecek'), to: integration });
  if (s?.online.soldOutPush.rejected) attention.push({ key: 'site-red', tone: 'warning', title: t('genel.dikkat.siteReddetti', { sayi: s.online.soldOutPush.rejected }), detail: t('genel.dikkat.siteReddettiDetay'), to: integration });
  // Cihazda karşılığı olmayan KDV oranı: o ürünlü hesap yazarkasaya gidemez (satıştan önce görülsün)
  if (s && s.okc.provider !== 'kapali') {
    for (const k of s.okc.kisim?.issues ?? []) {
      attention.push({ key: `kdv-${k.rate}`, tone: k.state === 'cihazda_yok' || k.state === 'pavo_yok' ? 'danger' : 'warning', title: t('genel.dikkat.kdv', { oran: k.rate }), detail: sunucuMetni(dil, k.message) ?? '', to: to('/yonetim/yazarkasa') });
    }
  }
  // Pavo'nun reddettiği oran (kod 224) ve ret bitince oranı geri alınmamış ürünler; süren ret ikinci kez "son hata" olarak yazılmaz
  const kdvRet = s?.okc.kdvRet ?? [];
  for (const r of kdvRet) {
    if (r.suruyor)
      attention.push({
        key: `kdv-ret-${r.oran}`,
        tone: 'danger',
        title: t('genel.dikkat.kdvRet', { oran: r.oran }),
        detail: t('genel.dikkat.kdvRetDetay', { ilk: tarihSaat(r.ilkRet, dil), son: r.sonBasarili != null ? tarihSaat(r.sonBasarili, dil) : t('yazarkasa.kdvRet.kayitYok'), sayi: r.urunSayisi }),
        to: to('/yonetim/yazarkasa'),
      });
    else if (r.cevrilen.length)
      attention.push({
        key: `kdv-geri-${r.oran}`,
        tone: 'warning',
        title: t('genel.dikkat.kdvGeri', { sayi: r.cevrilen.length }),
        detail: t('genel.dikkat.kdvGeriDetay', { urunler: r.cevrilen.map((p) => p.name).join(', '), oran: r.oran }),
        to: to('/yonetim/menu'),
      });
  }
  const retYazildi = kdvRet.some((r) => r.suruyor) && pavoRetMetni(s?.okc.lastError?.message);
  if (s?.okc.lastError && !retYazildi) attention.push({ key: 'okc', tone: 'warning', title: t('genel.dikkat.yazarkasa'), detail: `${sunucuMetni(dil, s.okc.lastError.message)} · ${fmtTime(s.okc.lastError.at)}`, to: to('/yonetim/yazarkasa') });
  if (d && !d.dayOpen) attention.push({ key: 'gun', tone: 'neutral', title: t('genel.dikkat.gunKapali'), detail: t('genel.dikkat.gunKapaliDetay'), to: can('kasa.gun') ? '/kasa' : undefined });
  // Uyarıların ilk altısı burada; fazlası denetim kaydında
  const moreAlerts = d && d.alerts.length > 6 && audit ? d.alerts.length : 0;

  // İş günü sırasıyla (05:00'ten): gece yarısından sonraki satış günün sonunda
  const hours = d ? hourBars(d, 8, dil) : [];
  // Hiç seri yokken grafik boş durumu çizer: "sütun, gri çizgi" açıklaması orada boşa düşer. Geçen hafta satış yoksa
  // grafik gri çizgiyi çizmez (hep sıfır kıyas): açıklama da onu vaat etmez
  const charted = hours.some((h) => h.value || h.compare);
  const lastWeek = hours.some((h) => (h.compare ?? 0) > 0);
  const lastBackup = backups.data?.files[0];

  type HealthRow = { key: string; icon: ReactNode; label: string; tone: Tone; state: string; detail: string; to?: string };
  const health: HealthRow[] = s
    ? [
        ...(s.internet.configured ? [internetRow(s.internet, t, dil)] : []),
        // Site bağı yoksa iki satır da yok (DS-2): "Kurulmadı" demek kurulacak bir şey varmış gibi okunurdu
        ...(s.menu.linked
          ? ([
              {
                key: 'menu',
                icon: <Globe className="size-4" />,
                to: integration,
                label: t('genel.saglik.menu'),
                tone: s.menu.state?.lastError ? 'danger' : s.menu.state?.lastSuccessAt ? 'success' : 'neutral',
                state: s.menu.state?.lastError ? t('genel.saglik.hata') : s.menu.auto ? t('genel.saglik.otomatik') : t('genel.saglik.elle'),
                detail: sunucuMetni(dil, s.menu.state?.lastError) ?? t('genel.saglik.sonEsitleme', { zaman: ago(s.menu.state?.lastSuccessAt) }),
              },
              {
                key: 'online',
                icon: <ShoppingBag className="size-4" />,
                to: integration,
                label: t('genel.saglik.online'),
                // Çekim kapalıyken yeşil değil (sipariş kasaya düşmüyor): Yazarkasa'nın "Kapalı"sı gibi nötr
                tone: !s.online.configured || !s.online.enabled ? 'neutral' : s.online.state?.lastError ? 'danger' : 'success',
                state: !s.online.configured ? t('genel.saglik.anahtarYok') : s.online.enabled ? t('genel.saglik.acik') : t('genel.saglik.kapali'),
                detail: sunucuMetni(dil, s.online.state?.lastError) ?? t('genel.saglik.sonKontrol', { zaman: ago(s.online.state?.lastSuccessAt), sayi: s.online.open }),
              },
            ] satisfies HealthRow[])
          : []),
        {
          key: 'lafmaliyet',
          icon: <PlugZap className="size-4" />,
          to: integration,
          label: t('genel.saglik.panel'),
          tone: !s.lafmaliyet.configured ? 'neutral' : s.lafmaliyet.failing ? 'danger' : s.lafmaliyet.pending || s.lafmaliyet.training ? 'info' : 'success',
          state: !s.lafmaliyet.configured
            ? t('genel.saglik.kurulmadi')
            : s.lafmaliyet.failing
              ? t('genel.saglik.gidemedi', { sayi: s.lafmaliyet.failing })
              : s.lafmaliyet.pending
                ? t('genel.saglik.gunSirada', { gun: s.lafmaliyet.pending })
                : s.lafmaliyet.training
                  ? t('genel.saglik.kurulumModu')
                  : t('genel.saglik.guncel'),
          detail: !s.lafmaliyet.configured
            ? t('genel.saglik.elleAktarim')
            : (sunucuMetni(dil, s.lafmaliyet.lastError ?? s.lafmaliyet.waitingReason) ?? (s.lafmaliyet.training ? t('genel.saglik.kurulumModundaGitmez') : t('genel.saglik.sonGonderim', { zaman: ago(s.lafmaliyet.push?.lastSuccessAt) }))),
        },
        ...(s.cloud.configured
          ? [
              {
                key: 'uzaktan',
                icon: <Cloud className="size-4" />,
                to: to('/yonetim/ag'),
                label: t('genel.saglik.uzaktan'),
                tone: (s.cloud.lastError ? 'warning' : s.cloud.lastSuccessAt ? 'success' : 'neutral') as Tone,
                state: s.cloud.lastError ? t('genel.saglik.gidemediDurum') : s.cloud.lastSuccessAt ? t('genel.saglik.guncel') : t('genel.saglik.bekliyor'),
                detail: s.cloud.lastError ? t('genel.saglik.hataSonBasarili', { hata: sunucuMetni(dil, s.cloud.lastError), zaman: ago(s.cloud.lastSuccessAt) }) : t('genel.saglik.sonGonderim', { zaman: ago(s.cloud.lastSuccessAt) }),
              },
            ]
          : s.cloud.durdu
            ? [{ key: 'uzaktan', icon: <Cloud className="size-4" />, to: to('/yonetim/baglanti-bilgileri'), label: t('genel.saglik.uzaktan'), tone: 'warning' as Tone, state: t('genel.saglik.uzaktanDurdu'), detail: t('genel.saglik.uzaktanDurduNot') }]
            : []),
        {
          key: 'okc',
          icon: <MonitorSmartphone className="size-4" />,
          to: to('/yonetim/yazarkasa'),
          label: t('genel.saglik.yazarkasa'),
          tone: s.okc.provider === 'kapali' ? 'neutral' : s.okc.lastError ? 'warning' : s.okc.provider === 'simulator' ? 'info' : 'success',
          state: s.okc.provider === 'kapali' ? t('genel.saglik.kapali') : s.okc.provider === 'simulator' ? t('genel.saglik.egitimCihazi') : s.okc.provider === 'pavo' ? 'Pavo' : 'TokenX',
          detail: s.okc.lastError ? sunucuMetni(dil, s.okc.lastError.message) : s.okc.provider === 'tokenx' ? (s.okc.mode === 'liste' ? t('genel.saglik.listeSepet') : t('genel.saglik.anlikSepet')) : s.okc.provider === 'pavo' ? t('genel.saglik.pavo') : s.okc.provider === 'tokenkablo' ? t('genel.saglik.kablolu') : t('genel.saglik.egitimDetay'),
        },
        ...(can('ayar.yonet')
          ? [
              {
                key: 'yedek',
                icon: <HardDrive className="size-4" />,
                to: to('/yonetim/ayarlar'),
                label: t('genel.saglik.yedek'),
                // Liste yüklenirken ya da alınamazken "Yok" denmez: yedek varken patron yokmuş sanmasın
                tone: (backups.isPending ? 'neutral' : backups.isError ? 'warning' : lastBackup && Date.now() - lastBackup.at < 36 * 3_600_000 ? 'success' : 'warning') as Tone,
                state: backups.isPending ? t('genel.saglik.denetleniyor') : backups.isError ? t('genel.saglik.denetlenemedi') : lastBackup ? t('genel.saglik.yedekVar') : t('genel.saglik.yedekYok'),
                detail: backups.isPending ? t('genel.saglik.yedekOkunuyor') : backups.isError ? errorMessage(backups.error) : lastBackup ? t('genel.saglik.sonYedek', { zaman: tarihSaat(lastBackup.at, dil) }) : t('genel.saglik.yedekAlinmadi'),
              },
            ]
          : []),
      ]
    : [];

  return (
    <>
      <PageHeader
        title={t('genel.baslik')}
        description={
          d
            ? t('genel.aciklama', { gun: d.dayOpen ? t('genel.gunAcik') : t('genel.gunKapali'), saat: fmtTime(d.now) })
            : liveFailed
              ? t('genel.canliAlinamadi')
              : livePending
                ? t('genel.yukleniyor')
                : t('genel.yetkiGerekir')
        }
        actions={
          <>
            <Link to="/raporlar" className={buttonClass('secondary')}>
              {t('genel.raporlar')}
            </Link>
            {/* Ana eylem öteki bölümlerdeki gibi ok halkalı (bağlantı da olsa düğmeyle aynı görünür) */}
            {can('kasa.gun') && (
              <Link to="/kasa" className={buttonClass('primary', 'md', { ring: true })}>
                {t('genel.kasaGunSonu')}
                <Ring />
              </Link>
            )}
          </>
        }
      />
      <div className="space-y-4">
        {/* Yeni kurulumda adım adım karşılama; bitince kaybolur */}
        <SetupCard />
        {livePending ? <KpiStripSkeleton count={site ? 5 : 4} /> : cells.length > 0 && <KpiStrip cells={cells} />}
        {liveFailed && <ErrorState className={CARD} title={t('genel.rakamlarAlinamadi')} error={live.error} onRetry={() => void live.refetch()} retrying={live.isFetching} />}

        {/* Bilgisayarda solda grafik ve en çok satanlar, sağ sütunda dikkat isteyenler ve sistem sağlığı. Tablette grafik
            tam genişlikte, altında en çok satanlar ile sağ sütun yan yana (sol sütun `md:contents`: kartları ızgaraya
            düşer); tek sütunda satırlar yayılıyor, rozet addan kopuyordu. Rakam yoksa (yetki ya da hata) boş sol sütun
            kalmaz: iki kart yan yana */}
        <div className={cn('grid gap-4 md:grid-cols-2 md:items-start', main && 'xl:grid-cols-3')}>
          {main && (
            <div className="flex min-w-0 flex-col gap-4 md:contents xl:col-span-2 xl:flex">
              {livePending && (
                <Card title={t('genel.saatSaat')} subtitle={t('genel.saatSaatAlt')} className="md:col-span-2">
                  <Skeleton className="h-[220px] rounded-[var(--r-tile)]" />
                </Card>
              )}
              {d && (
                <Card title={t('genel.saatSaat')} subtitle={charted ? (lastWeek ? t('genel.saatSaatAlt') : t('genel.gecenHaftaSatisYok')) : undefined} className="md:col-span-2">
                  <ColumnChart data={hours} format={tl} seriesLabel={t('genel.grafik.bugun')} compareLabel={t('genel.grafik.gecenHafta')} ariaLabel={t('genel.grafik.aria')} height={220} emptyLabel={t('genel.grafik.bos')} emptyHint={t('genel.grafik.bosIpucu')} />
                </Card>
              )}
              {d && (
                <Card title={t('genel.enCokSatanlar')} subtitle={t('genel.enCokSatanlarAlt')} flush>
                  {d.top.length ? (
                    // Patron'daki listeyle aynı satır: solda sıra dairesi (birinci dolu mürekkep), ad ve boy, altında adet;
                    // sağda tutar. Adet adın altında: telefonda ad kesilmez, genişte ad ile adet arasında boşluk kalmaz
                    <ol className="divide-y divide-[var(--admin-divider)] pb-1.5">
                      {d.top.slice(0, 6).map((p, i) => (
                        <li key={p.key} className="flex items-center gap-3 px-4 py-2.5 text-sm sm:px-5">
                          <span
                            aria-hidden="true"
                            className={cn(
                              'grid size-8 shrink-0 place-items-center rounded-full text-xs font-semibold tabular-nums',
                              i === 0 ? 'bg-[var(--admin-ink-fill)] text-[var(--admin-on-ink)]' : 'bg-[var(--k-well-2)] text-[var(--k-ink-2)]',
                            )}
                          >
                            {i + 1}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="flex min-w-0 items-center">
                              {/* Mağazada rengi ve bedeni adın sonunda: ad kesilmez, sarılır */}
                              <span className={cn(kapiAcik('masa', profil) ? 'truncate' : 'min-w-0 break-words', 'font-medium text-[var(--admin-text)]')} title={p.name}>
                                {p.name}
                              </span>
                              {(p.size === 'M' || p.size === 'L') && <SizeTag>{hazirAd('boy', sizeLabels[p.size])}</SizeTag>}
                            </span>
                            <span className="block text-xs tabular-nums text-[var(--admin-text-mute)]">{t('genel.adet', { sayi: p.qty })}</span>
                          </span>
                          {/* Tutar ₺'yle ve kısa: adetle karışmaz, sağda sütun gibi hizalı */}
                          <span className="shrink-0 font-semibold tabular-nums text-[var(--admin-text)]">{tlShort(p.revenue)}</span>
                        </li>
                      ))}
                    </ol>
                  ) : (
                    // Boş günü saatlik grafiğin çizimi zaten söyler: ikinci kez aynı çizim yok, kısa not yeter
                    <p className="px-4 pb-4 text-[13px] text-[var(--admin-text-mute)] sm:px-5">{t('genel.ilkSatistanSonra')}</p>
                  )}
                </Card>
              )}
            </div>
          )}

          <div className={main ? 'min-w-0 space-y-4' : 'contents'}>
            <Card
              title={t('genel.dikkat.baslik')}
              actions={attention.length ? <Badge tone={attention.some((a) => a.tone === 'danger') ? 'danger' : attention.some((a) => a.tone === 'warning') ? 'warning' : 'neutral'}>{attention.length}</Badge> : undefined}
              flush
              // Satırın üzerine gelme zemini kartın yuvarlak köşesinden taşmasın
              className="overflow-hidden"
            >
              {attention.length ? (
                <>
                  <ul className="divide-y divide-[var(--admin-divider)]">
                    {attention.map((a) => (
                      <li key={a.key}>
                        <RowLink to={a.to}>
                          {/* İkon tona göre, rozetin tonunda yumuşak karoda (KPI ve sistem sağlığı karosuyla aynı boy): alarm
                              kalkan, uyarı üçgen, bilgi (gün kapalı) sakin "i" */}
                          <span aria-hidden="true" className={cn('grid size-7 shrink-0 place-items-center rounded-lg [&>svg]:size-4', TONE_SOFT[a.tone])}>
                            {a.tone === 'danger' ? <ShieldAlert /> : a.tone === 'warning' ? <AlertTriangle /> : <Info />}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block text-sm font-medium text-[var(--admin-text)]">{a.title}</span>
                            <span className="mt-0.5 block text-xs text-[var(--admin-text-mute)] [overflow-wrap:anywhere]">{a.detail}</span>
                          </span>
                        </RowLink>
                      </li>
                    ))}
                  </ul>
                  {moreAlerts > 0 && (
                    <Link to="/yonetim/denetim" className="flex min-h-11 items-center gap-1 border-t border-[var(--admin-divider)] px-4 text-[13px] font-medium text-[var(--admin-primary-ink)] transition-colors hover:bg-hover focus-visible:-outline-offset-2 sm:px-5 pointer-fine:min-h-10">
                      {t('genel.dikkat.tumu', { sayi: moreAlerts })}
                      <ChevronRight aria-hidden="true" className="size-4" />
                    </Link>
                  )}
                </>
              ) : livePending || sync.isPending ? (
                // Uyarılar gelmeden "Her şey yolunda" denmez
                <ListSkeleton rows={2} />
              ) : liveFailed || (sync.isError && !sync.data) ? (
                <EmptyState bare icon={<AlertTriangle />} title={t('genel.dikkat.denetlenemiyor')}>
                  {t('genel.dikkat.denetlenemiyorMetin')}
                </EmptyState>
              ) : (
                <EmptyState bare art="favori" title={t('genel.dikkat.yolunda')}>
                  {t('genel.dikkat.yolundaMetin')}
                </EmptyState>
              )}
            </Card>

            <Card title={t('genel.saglik.baslik')} subtitle={t('genel.saglik.alt')} flush className="overflow-hidden">
              {sync.isPending && <ListSkeleton rows={4} className="pt-1" />}
              {sync.isError && !sync.data && <ErrorState compact title={t('genel.saglik.alinamadi')} error={sync.error} onRetry={() => void sync.refetch()} retrying={sync.isFetching} />}
              {health.length > 0 && (
                <ul className="divide-y divide-[var(--admin-divider)]">
                  {health.map((h) => (
                    <li key={h.key}>
                      {/* Durumu rozet söyler; ikon sakin gri karoda (her satır kobalt olunca durum rengi süse dönüyordu).
                          Rozet adın satırında sağda: açıklama altta tam genişliği alır, dar sütunda üç satıra kırılmaz */}
                      <RowLink to={h.to} className="items-center">
                        <IconBox>{h.icon}</IconBox>
                        <span className="min-w-0 flex-1">
                          <span className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                            <span className="text-sm font-medium text-[var(--admin-text)]">{h.label}</span>
                            <Badge tone={h.tone} dot className="shrink-0">
                              {h.state}
                            </Badge>
                          </span>
                          <span className="mt-0.5 block text-xs text-[var(--admin-text-mute)] [overflow-wrap:anywhere]">{h.detail}</span>
                        </span>
                      </RowLink>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>
        </div>
      </div>
    </>
  );
}
