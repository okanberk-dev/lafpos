import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertOctagon, AlertTriangle, ArrowUpRight, BarChart3, CheckCircle2, ChevronRight, RotateCcw } from 'lucide-react';
import { type CSSProperties, Fragment, type ReactNode, useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { subeGunu } from '@shared/gun-durumu';
import { paraOndalikAyraci, tl, tlParcalari, tlShort } from '@shared/money';
import { businessHourIndex } from '@shared/time';
import type { OffDeviceTotals } from '@shared/order-calc';
import { fmtAgo, fmtDateLong, fmtTime } from '@shared/time';
import { cutoffMinute, type PatronStats, statsSource, summaryCompares, todayStats, topCompare } from '@shared/today-stats';
import { GunSatiri } from '@/components/GunSatiri';
import { AnimatedCounter } from '@/components/ui/AnimatedCounter';
import { Button, IconButton } from '@/components/ui/Button';
import { ErrorState, KPill, Notice, SizeTag, Skeleton } from '@/components/ui/misc';
import { Stage } from '@/components/ui/Stage';
import { get } from '@/lib/api';
import { useCan } from '@/lib/auth';
import { useBoot } from '@/lib/boot';
import { cn } from '@/lib/cn';
import { anomaliMetni, olayUyarisi, uyariMetni } from '@/lib/anomali-metni';
import { useDilDegeri } from '@/lib/dil';
import { useMagazaT } from '@/lib/magaza-dili';
import { hazirAd } from '@/lib/kafe-dil';
import { placeLabel } from '@/lib/reportLabels';
import { gunEtiketi, sayi } from '@/lib/rapor-bicim';
import { useMediaQuery, useTick } from '@/lib/hooks';
import { onLive } from '@/lib/live';
import { useKapi } from '@/lib/profilKapisi';
import { staleCostsText } from '@/lib/lafmaliyet';
import { hourBars } from '@/lib/period';
import { toast } from '@/lib/toast';
import { fmtClock, REMOTE, remoteFreshness, remotePollMs } from '@/lib/remote';
import { Amount, COMPARE_SHORT, CompareGroup, CumulativeChart, Delta, Faint, Group, PeriodGroup, QuietRow, Row, ROW_BUTTON, ROW_STATIC, ViewTabs, GROUP, PaymentMix } from './TodayStats';
import { UzaktanYonetimKarti } from '@/pages/kontrol/UzaktanYonetimKarti';
import { CompareBars, HeroNumber, KpiTile, PaymentGaugeCard, PctPill, ThinBars } from './KeelPanel';
import { KiyasDokum } from './KiyasDokum';

export interface PatronData {
  now: number;
  date: string;
  dayOpen: boolean;
  /**
   * Şubenin gün durumu (UZ2, shared/gun-durumu.ts): bugünün son siparişi (dakikaya yuvarlı; null: bugün sipariş yok),
   * açık günün açılışı (null: gün kapalı) ve son kapanan gün. Eski kasa göndermez: satır yazılmaz (`lastClose` eski
   * kasanın da gönderdiği gün sonu kartı)
   */
  lastOrderAt?: number | null;
  openSince?: number | null;
  lastDayClose?: { at: number; zNo: number; date: string } | null;
  netSales: number;
  orders: number;
  avgCheck: number;
  open: { count: number; total: number };
  compare: { lastWeek: { netSales: number; orders: number; change: number | null }; fourWeeks: { netSales: number; orders: number; change: number | null } };
  yesterday: { netSales: number; receipts: number };
  hourly: number[];
  hourlyLastWeek: number[];
  /** Gün 24 saati aştıysa ertesi günün saatleri (eski sunucu göndermez) */
  hourlyNextDay?: number[];
  hourlyLastWeekNextDay?: number[];
  /** `zField`: Z raporundaki alan (cash, card, meal_card, online, other); eski özette yok (addan anlaşılır) */
  payments: { name: string; zField?: string; amount: number; count: number; share: number }[];
  /**
   * Bugün yazarkasadan geçmeyen kart ve nakit (shared/order-calc.ts `offDeviceTotals`). Yalnız kasa rakamlarını görene
   * (kör kasa); eski sunucu ve uzaktan demo özeti göndermez: satır yazılmaz, ₺0 gösterilmez
   */
  offDevice?: OffDeviceTotals;
  discounts: number;
  complimentary: number;
  /** Eski sunucu ve uzaktan demo özeti (api/demo-ozet.json) göndermez */
  odenmez?: number;
  zayi?: number;
  voided: number;
  online: { orders: number; amount: number };
  /**
   * Önceki günlerin satışına bugün yazılan iadeler (KP-17a; Z'nin `oncekiGunIadeleri` kuralı): sayı ve toplam, ciroya
   * girmez. Yalnız iadesi olan günde; eski kasa ve kafe göndermez: satır yazılmaz
   */
  iadeler?: IadeToplami;
  top: { key: string; name: string; size: string; qty: number; revenue: number; margin: number | null }[];
  /** "Bugün" kıyaslarının girdisi (shared/today-stats.ts); eski sunucu ve uzaktan demo özeti göndermez */
  stats?: PatronStats;
  /** Maliyetlerin son çekimi; yalnız maliyet yetkisine gelir (eskiyse uyarı) */
  costsAt?: number | null;
  openChecks: { id: string; no: number; place: string; total: number; paid: number; openedAt: number; waiter: string | null; billPrinted: boolean }[];
  /** `kisi`: cümlenin başındaki kişinin adı (İngilizcesi kurulurken ürün adından ayrılır); yalnız profili varsayılan olmayan kasa gönderir */
  alerts: { id: number; at: number; severity: 'uyari' | 'alarm'; action: string; message: string; amount: number | null; orderId: string | null; kisi?: string }[];
  anomalies: { level: 'uyari' | 'alarm'; title: string; detail: string }[];
  /**
   * Son gün sonu (yalnız AsilPOS Uzaktan özetinde, server/sync/cloud.ts): gün kapalıyken kart. Kasa rakamları yalnız
   * patron rolü kasa rakamlarını görüyorsa (kör kasa)
   */
  lastClose?: {
    date: string;
    zNo: number;
    closedAt: number;
    netSales: number;
    receipts: number;
    payments: { name: string; amount: number; count: number }[];
    /** Eski Z'de ve kör kasada yok */
    offDevice?: OffDeviceTotals;
    /** Z'nin önceki gün iadeleri (sayı ve toplam); iadesiz günde ve eski kasada yok */
    iadeler?: IadeToplami;
    cash: { expected: number; counted: number | null; diff: number | null } | null;
  } | null;
}

/** Önceki gün iadelerinin canlı özetteki ve gün sonu kartındaki özeti (tutar kuruş) */
interface IadeToplami {
  count: number;
  total: number;
}

/** Dikkat isteyenlerde ilk bakışta en çok bu kadar satır; gerisi "Tümünü göster"le aynı kartta açılır */
const ATTENTION_ROWS = 4;

/** Pano yaprağının iç payı: telefonda kart kenara yakın, geniş ekranda biraz içeride */
const PAD = 'px-1 pb-8 pt-1 md:px-2 md:pt-2';
/** Telefonda tek sütunun sırası (`.lp-patron`, index.css): sütun yığınları açılır, kartlar bu sırayla dizilir */
const order = (o: number) => ({ '--o': o }) as CSSProperties;
/** Gruplanmış liste kartının iskeleti (yüklenirken aynı köşe) */
const BONE = 'rounded-[var(--r-group)]';

/**
 * Ayraçlı meta satırı: satır ayraçta kırılır, etiket tutarından ayrılmaz ("ortalama" bir satırda, "₺81" ötekinde
 * kalmaz). Boş ya da false parça düşer.
 */
function Pairs({ parts }: { parts: (string | false | null | undefined)[] }) {
  const kept = parts.filter((p): p is string => !!p);
  return (
    <>
      {kept.map((p, i) => (
        <Fragment key={i}>
          {i > 0 && ' · '}
          <span className="whitespace-nowrap">{p}</span>
        </Fragment>
      ))}
    </>
  );
}

/**
 * Bugünün cirosu (sahibin örneği): ekranın en büyük öğesi, kartsız, zeminde. ₺ işareti soluk, rakam mürekkep; kuruş
 * varsa küçük ve soluk. Boy kabın enine ve rakamın uzunluğuna göre: "₺357" telefonun yarısını doldurur, "₺12.450,50" da
 * taşmaz (rakam başına ~0,64 em, nokta ~0,3 em)
 */
function HeroAmount({ k }: { k: number }) {
  const t = useMagazaT();
  // Simge, tam kısım ve kuruş biçimleyiciden (₺ / 12.450 / ,50; KES / 5,260 / kuyruksuz)
  const { simge, tam, kesir: frac } = tlParcalari(k);
  // Eksi işaret yazılmaz (bugünkü gibi: ciro eksiye düşmez)
  const int = tam.replace(/^-/, '');
  const cents = k % 100 !== 0 && frac !== '';
  const digits = int.replace(/\D/g, '').length;
  const dots = int.length - digits;
  // Kodla yazılan simge ("KES ") harf başına bir rakamdan biraz dar yer tutar
  const units = 0.64 * (digits + 1) + 0.3 * dots + (cents ? 0.85 : 0) + 0.55 * Math.max(0, simge.trim().length - 1);
  return (
    <p className="tabular whitespace-nowrap font-headline font-medium leading-none tracking-[-0.045em] text-ink" style={{ fontSize: `min(4.75rem, calc(100cqi / ${units.toFixed(2)}))` }}>
      <span className="sr-only">{t('patron.bugunkuCiroTutar', { tutar: tl(k) })}</span>
      <span aria-hidden="true">
        <span className="text-[var(--k-faint)]">{simge}</span>
        {int}
        {cents && <span className="text-[var(--k-faint)]">{frac}</span>}
      </span>
    </p>
  );
}

type ChartView = 'birikimli' | 'saatlik' | 'tablo';

export default function PatronPage() {
  const [dokum, setDokum] = useState(false);
  const t = useMagazaT();
  const dil = useDilDegeri();
  const can = useCan();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const boot = useBoot();
  // Ödeme dağılımının yemek kartı satırı şubenin kapısıyla (mağazada ve Türkiye dışında yok; Uzaktan'da seçili kasanın)
  const yemekKarti = useKapi('yemekKarti');
  const masa = useKapi('masa');
  const sizeLabels = boot.settings.sizeLabels;
  const now = useTick(30_000);
  // Telefonda başlık satırı yok (ekranın adı kabuğun şeridinde): tarih ve Z sahnenin alt satırında yalnız geniş ekranda
  const wide = useMediaQuery('(min-width: 48rem)');
  const [view, setView] = useState<ChartView | null>(null);
  const [allAttention, setAllAttention] = useState(false);
  // Uzakta gün açıkken 15 sn, kapalıyken 60 sn; değişmeyen özet 304 (src/lib/remote.ts)
  const poll = (dayOpen: boolean | undefined) => (REMOTE ? remotePollMs(dayOpen) : 60_000);
  const data = useQuery({ queryKey: ['patron'], queryFn: () => get<PatronData>('/reports/patron'), refetchInterval: (q) => poll(q.state.data?.dayOpen) });

  // Satış ve kasa olaylarında yenile; uyarılar anında bildirim olarak düşer
  useEffect(
    () =>
      onLive((e) => {
        if (e.topic === 'orders' || e.topic === 'cash') qc.invalidateQueries({ queryKey: ['patron'] });
        if (e.topic === 'alerts' && e.message) toast.warn(olayUyarisi(dil, { message: e.message, byUserId: e.byUserId }, boot.users));
      }),
    [qc, dil, boot.users],
  );

  // İlk yükleme: sayfanın biçiminde iskelet (iri ciro, kıyas kartı, grafik ve listeler), spinner değil. Izgara içerikle
  // aynı kuraldan (.lp-patron): sayfa yüklenince kaymaz
  if (data.isPending) {
    return (
      <Stage name={t('patron.baslik')} sub={wide ? t('patron.yukleniyor') : undefined} leafLabel={t('patron.baslik')} float>
        <div role="status" aria-label={t('patron.yukleniyor')} className={PAD}>
          <div className="lp-patron">
            <div className="lp-patron-col" data-col="a">
              <Skeleton className={cn(BONE, 'h-[212px]')} />
              <Skeleton className={cn(BONE, 'h-[212px]')} />
              <Skeleton className={cn(BONE, 'h-[236px]')} />
            </div>
            <div className="lp-patron-col" data-col="b">
              <Skeleton className={cn(BONE, 'h-[330px]')} />
              <Skeleton className={cn(BONE, 'h-[212px]')} />
            </div>
            <div className="lp-patron-col max-lg:hidden" data-col="c">
              <Skeleton className={cn(BONE, 'h-[160px]')} />
              <Skeleton className={cn(BONE, 'h-[160px]')} />
            </div>
          </div>
        </div>
      </Stage>
    );
  }
  // Rakamlar alınamadıysa ₺0 gösterilmez: patron "satış yok" sanmasın
  if (data.isError && !data.data) {
    return (
      <div className="grid h-full place-items-center p-6">
        <ErrorState title={t('patron.alinamadi')} error={data.error} retrying={data.isFetching} onRetry={() => void data.refetch()} />
      </div>
    );
  }
  const d = data.data;
  if (!d) return null;
  // İş günü sırasıyla (05:00'ten): gece yarısından sonraki satış sabahın değil, günün sonunda; gün uzadıysa ertesi
  // sabahın satışı gecenin ardından
  const visibleHours = hourBars(d, 7, dil);
  /**
   * Kıyasın yolu (shared/today-stats.ts `StatsSource`): `kasa` kasa girdiyi gönderdi; `rapor` eski kasa göndermedi,
   * AsilPOS Uzaktan bulutta duran gün raporlarından kurdu (api/uzaktan.ts `withStats`); `ozet` ikisi de yok, kart özetin
   * iki rakamıyla (dünün gün sonu, geçen haftanın bu saati) çizilir. Kıyas özetin anıyla (veri o saattedir)
   */
  const source = statsSource(d);
  const st = d.stats ? todayStats(d, d.stats, d.now) : null;
  const kiyas = st ?? summaryCompares(d);
  // En çok satanların geçen haftası yalnız kasanın girdisinde (ürünün kapanış dakikaları gün raporunda yok)
  const tops: ((typeof d.top)[number] & { prev?: { qty: number; revenue: number } | null; change?: number | null })[] =
    st && source === 'kasa' ? topCompare(d.top, d.stats!, st.cutoffMin, st.compares[1]!.value != null) : d.top.slice(0, 5);
  const charted = visibleHours.some((h) => h.value || h.compare);
  // Geçen haftanın aynı günü satışsızsa kıyas çizgisi, açıklaması ve tablo sütunu yok (eksende düz çizgi kalın bir
  // taban gibi okunuyordu)
  const hasLastWeek = visibleHours.some((h) => h.compare);
  const chartView: ChartView = view === 'birikimli' && !st ? 'saatlik' : (view ?? 'saatlik');

  // "Canlı" yalnız rakamlar tazeyken: yenileme düşerse son veri kalır ama saat verinin saatidir, nokta amber
  // Uzakta ayrıca kafenin kendisi: gün açıkken son itme 10 dakikadan eskiyse kafeden veri gelmiyor
  const clockNow = Math.max(now, Date.now());
  const cafeSilent = REMOTE && remoteFreshness(clockNow, d.now, d.dayOpen) === 'stale';
  const stale = data.isError || cafeSilent || now - data.dataUpdatedAt > 3 * poll(d.dayOpen);
  // Canlılık: "Az önce", "3 dk önce"; eskiyse ya da gün kapalıysa verinin saati
  // "az önce" (iki dakikaya kadar), "3 dk önce" (bir saate kadar); daha eskiyse verinin saati (shared/today-stats.ts agoText)
  const ageMs = Math.max(0, clockNow - d.now);
  const ago = stale || !d.dayOpen || ageMs >= 3_600_000 ? null : ageMs < 120_000 ? t('patron.canli.azOnce') : t('patron.canli.dkOnce', { dk: Math.floor(ageMs / 60_000) });
  const stamp = REMOTE ? fmtClock(d.now) : fmtTime(d.now);
  const sonGuncelleme = t('patron.canli.sonGuncelleme', { saat: stamp });
  const liveText = stale
    ? [sonGuncelleme, cafeSilent ? t('patron.canli.kafedenYok') : data.isError && t('patron.canli.yenilenemedi')]
    : d.dayOpen
      ? [t('patron.canli.gunAcik'), ago ?? sonGuncelleme]
      : [t('patron.canli.gunKapali'), gunEtiketi(d.date, dil), sonGuncelleme];
  // Durumu nokta ve yazı birlikte anlatır; sürekli nabız yok
  const dot = <span aria-hidden="true" className={cn('inline-block size-2 shrink-0 rounded-full', stale ? 'bg-[var(--admin-warning)]' : d.dayOpen ? 'bg-[var(--admin-success)]' : 'bg-muted')} />;
  // Hata durumundaki (ErrorState) yeniden denemeyle aynı düğme
  const retry = data.isError && (
    <Button size="sm" icon={<RotateCcw className="size-4" />} loading={data.isFetching} onClick={() => void data.refetch()}>
      {t('patron.yenidenDene')}
    </Button>
  );

  // İndirim ve ikram satırının dökümü: değeri oluşturan yalnız sıfırdan büyük kalemler (ikram ödenmez ve zayi dışı;
  // Raporlar'daki lossParts'la aynı kural ve kısa tutar, iptal ayrı satırda)
  const odenmez = d.odenmez ?? 0;
  const zayi = d.zayi ?? 0;
  const ikram = Math.max(0, d.complimentary - odenmez - zayi);
  const lossParts = [d.discounts > 0 && t('patron.kayip.indirim', { tutar: tlShort(d.discounts) }), ikram > 0 && t('rapor.kayip.ikram', { tutar: tlShort(ikram) }), odenmez > 0 && t('rapor.kayip.odenmez', { tutar: tlShort(odenmez) }), zayi > 0 && t('rapor.kayip.zayi', { tutar: tlShort(zayi) })].filter((p): p is string => !!p);
  const loss = d.discounts + d.complimentary;

  // Dikkat isteyenler tek listede: önce günün anomalileri, sonra uyarılar (en yeni üstte). Adisyonu olan satır
  // adisyona, olmayan denetim kaydına götürür (uzaktan görünümde yönetim yok: satır düz kalır)
  const audit = REMOTE ? undefined : '/yonetim/denetim';
  const attention = [
    ...d.anomalies.map((a, i) => ({ key: `an-${i}`, alarm: a.level === 'alarm', title: anomaliMetni(dil, a.title, !masa), meta: anomaliMetni(dil, a.detail, !masa), to: audit })),
    ...d.alerts.map((a) => ({ key: `al-${a.id}`, alarm: a.severity === 'alarm', title: uyariMetni(dil, a.message, a.kisi), meta: fmtTime(a.at), to: a.orderId ? `/adisyon/${a.orderId}` : audit })),
  ];
  const shownAttention = allAttention ? attention : attention.slice(0, ATTENTION_ROWS);

  const showCost = can('rapor.maliyet') && d.top.some((p) => p.margin != null);
  const staleCosts = can('rapor.maliyet') ? staleCostsText(d.costsAt, d.now, dil) : null;
  const sizeName = (size: string) => (size === 'M' || size === 'L' ? hazirAd('boy', sizeLabels?.[size] ?? size) : null);

  const reportsLink = REMOTE || can('rapor.gor');
  const cmpDun = kiyas.compares.find((c) => c.key === 'dun');
  // Karolar (Keel'in dört karosu): fiş sayısı ve ortalama sepet dünün aynı saatiyle hapta; açık hesap; tahmin ya da hafta
  const dunSame = cmpDun?.change != null && cmpDun.value ? cmpDun.value : null;
  const dunAvg = dunSame && dunSame.receipts > 0 ? dunSame.netSales / dunSame.receipts : null;
  const haftaDonem = st?.periods.find((p) => p.key === 'hafta');
  // Rakamlar yenilenince kayan sayaçla döner (yazı tl/tlShort'un aynısı); anahtar karonun kendisi, etiketteki sayı değil
  const count = (n: number) => sayi(n, dil);
  const roll = (k: number) => <AnimatedCounter value={k} format={tlShort} decimal={paraOndalikAyraci()} />;
  // Tutar karosunun yazısı (karo, kodlu para biriminde rakamı sığdırır)
  const fit = (k: number) => tlShort(k);
  const tiles: { id: string; label: string; value: ReactNode; pill?: ReactNode; fit?: string }[] = [
    {
      id: 'fis',
      label: t('patron.karo.fis'),
      value: <AnimatedCounter value={d.orders} format={count} />,
      pill: dunSame && d.orders !== dunSame.receipts ? <KPill dir={d.orders > dunSame.receipts ? 'up' : 'down'}>{Math.abs(d.orders - dunSame.receipts)}</KPill> : undefined,
    },
    { id: 'sepet', label: t('patron.dokum.ortalamaSepetBuyuk'), value: d.orders > 0 ? roll(d.avgCheck) : '—', fit: fit(d.avgCheck), pill: d.orders > 0 && dunAvg ? <PctPill value={Math.round(((d.avgCheck - dunAvg) / dunAvg) * 1000) / 10} /> : undefined },
    { id: 'acik', label: d.open.count > 0 ? t('patron.karo.acikSayi', { sayi: d.open.count }) : t('patron.karo.acik'), value: d.open.count > 0 ? roll(d.open.total) : '—', fit: fit(d.open.total) },
    st?.forecast
      ? { id: 'tahmin', label: t('patron.tahmin.ad'), value: roll(Math.round(st.forecast.value / 100) * 100), fit: fit(Math.round(st.forecast.value / 100) * 100) }
      : haftaDonem
        ? { id: 'hafta', label: t('patron.donem.ad.hafta'), value: roll(haftaDonem.cur.netSales), fit: fit(haftaDonem.cur.netSales), pill: <PctPill value={haftaDonem.change} /> }
        : { id: 'kayip', label: t('patron.indirimIkram'), value: loss > 0 ? roll(loss) : '—', fit: fit(loss) },
  ];
  // İnce çubuk grafiği: kasa kapanış dakikalarını gönderdiyse 10 dakikalık gerçek dilimler (saat başına altı)
  const hourStart = (key: string) => (key.startsWith('g') ? businessHourIndex(Number(key.slice(1))) : 24 + Number(key.slice(1))) * 60;
  const todayDay = d.stats?.days[d.date];
  const thinBins =
    todayDay && !todayDay.grain
      ? visibleHours.flatMap((h) => {
          const from = hourStart(h.key);
          const six = [0, 0, 0, 0, 0, 0];
          for (const [min, amount] of todayDay.closes) if (min >= from && min < from + 60) six[Math.floor((min - from) / 10)]! += amount;
          return six;
        })
      : null;
  const nowMin = d.dayOpen ? cutoffMinute(d.date, d.now) : null;
  const nowHour = nowMin == null ? null : visibleHours.findIndex((h) => nowMin >= hourStart(h.key) && nowMin < hourStart(h.key) + 60);
  const peak = visibleHours.reduce((best, h, i) => (h.value > (visibleHours[best]?.value ?? 0) ? i : best), 0);
  const canKasa = !REMOTE && (['kasa.gun', 'kasa.hareket', 'odeme.al', 'rapor.gor'] as const).some((p) => can(p));
  const canReports = !REMOTE && can('rapor.gor');

  return (
    // Gruplanmış liste (sahibin örneği): en üstte bugünün cirosu iri rakamla, altında Kıyas kartı; sonra aynı dilde
    // grafik, gün içi satırlar, ödeme türleri, hafta ve ay, açık adisyonlar, dikkat isteyenler ve en çok satanlar
    <Stage
      name={<span className="sr-only">{t('patron.baslik')}</span>}
      actions={retry}
      leafLabel={t('patron.baslik')}
      float
    >
      <div className={PAD}>
        {cafeSilent && (
          <Notice tone="danger" role="alert" title={t('patron.kafeSessiz.baslik')} className="mb-3">
            {t('patron.kafeSessiz.metin', { saat: fmtClock(d.now) })}
          </Notice>
        )}
        <div className="lp-patron">
          <div className="lp-patron-col" data-col="a">
            {/*
              * Keel düzeni (DESIGN.md §0): en üstte bugünün cirosu. Etiket, dev rakam (kuruş soluk), yanında mürekkep
              * düğme; altında dört karo. Bilgisayarda zeminde kartsız, telefonda turuncu ışıklı kartta (Keel'in mobil kartı)
              */}
            <section aria-label={t('patron.bugunkuCiro')} className="k-hero" style={order(1)}>
              <p className="tabular flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] font-medium uppercase leading-5 tracking-[0.06em] text-muted">
                {dot}
                <span>
                  <Pairs parts={liveText} />
                </span>
                <span aria-hidden="true" className="text-[var(--k-faint)]">
                  ·
                </span>
                <span className="normal-case tracking-normal">{d.dayOpen && boot.day ? `${fmtDateLong(d.date, dil)} · Z ${boot.day.zNo}` : fmtDateLong(d.date, dil)}</span>
              </p>
              {/* Son sipariş ve gün sonu (UZ2): şubenin saatleri, kasa uzun süredir sustuysa verinin saati */}
              <GunSatiri gun={subeGunu(d)} gunAcik={d.dayOpen} at={d.now} className="mt-1.5" />
              <div className="mt-2 flex items-start justify-between gap-3">
                <h2 className="font-headline text-[clamp(1.25rem,1rem+1vw,1.75rem)] font-normal leading-tight tracking-[-0.02em] text-ink">{t('patron.bugunkuCiro')}</h2>
                {reportsLink && (
                  <IconButton label={t('patron.raporlar')} variant="secondary" size="lg" onClick={() => navigate('/raporlar')} className="-mt-1 rounded-full lg:hidden">
                    <ArrowUpRight aria-hidden="true" className="size-[18px]" />
                  </IconButton>
                )}
              </div>
              <div className="mt-1 flex flex-wrap items-end gap-x-6 gap-y-3">
                <div className="@container min-w-0 flex-[1_1_18rem]">
                  <HeroNumber k={d.netSales} label={t('patron.bugunkuCiro')} />
                </div>
                {(reportsLink || canKasa) && (
                  <div className="flex shrink-0 gap-2 pb-1.5 max-lg:hidden">
                    {reportsLink && (
                      <Button variant="ink" size="lg" ring={false} icon={<BarChart3 aria-hidden="true" className="size-4" />} onClick={() => navigate('/raporlar')}>
                        {t('patron.raporlar')}
                      </Button>
                    )}
                    {canKasa && (
                      <Button variant="secondary" size="lg" onClick={() => navigate('/kasa')}>
                        {t('patron.kasa')}
                      </Button>
                    )}
                  </div>
                )}
              </div>
              <div className="mt-5 grid grid-cols-2 gap-2 xl:grid-cols-4">
                {tiles.map((k) => (
                  <KpiTile key={k.id} value={k.value} label={k.label} pill={k.pill} fit={k.fit} />
                ))}
              </div>
            </section>

            <Group
              title={t('patron.gunBoyu')}
              label={t('patron.gunBoyuCiro')}
              flush
              style={order(5)}
              meta={
                (charted || st) && (
                  <ViewTabs
                    label={t('patron.gorunum')}
                    value={chartView}
                    onChange={setView}
                    options={[{ value: 'saatlik' as const, label: t('patron.gorunum.saatlik') }, ...(st ? [{ value: 'birikimli' as const, label: t('patron.gorunum.birikimli') }] : []), ...(charted ? [{ value: 'tablo' as const, label: t('patron.gorunum.tablo') }] : [])]}
                  />
                )
              }
            >
              {chartView === 'birikimli' && st ? (
                <div className="pt-2">
                  <CumulativeChart s={st} />
                </div>
              ) : chartView === 'tablo' && charted ? (
                <table className="tabular mb-3 mt-1 w-full text-sm">
                  <caption className="sr-only">{hasLastWeek ? t('patron.tablo.baslikKiyas') : t('patron.tablo.baslik')}</caption>
                  <thead className="text-xs text-muted">
                    <tr>
                      <th scope="col" className="py-1.5 text-left font-medium">
                        {t('patron.saat')}
                      </th>
                      <th scope="col" className="py-1.5 text-right font-medium">
                        {t('patron.bugun')}
                      </th>
                      {hasLastWeek && (
                        <th scope="col" className="py-1.5 text-right font-medium">
                          {t('patron.donem.onceki.hafta')}
                        </th>
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {visibleHours
                      .filter((h) => h.value || h.compare)
                      .map((h) => (
                        <tr key={h.key} className="border-t border-[var(--admin-divider)]">
                          <td className="py-2 text-muted">{h.title}</td>
                          <td className="py-2 text-right font-semibold">{tl(h.value)}</td>
                          {hasLastWeek && <td className="py-2 text-right text-muted">{tl(h.compare ?? 0)}</td>}
                        </tr>
                      ))}
                  </tbody>
                </table>
              ) : (
                <div className="pb-3 pt-3">
                  <ThinBars hours={visibleHours} bins={thinBins} nowIndex={nowHour} emptyLabel={t('genel.grafik.bos')} />
                </div>
              )}
            </Group>

            {st && (
              <div style={order(4)}>
                <PeriodGroup s={st} today={d.date} />
              </div>
            )}

            {REMOTE && !d.dayOpen && d.lastClose && (
              <div style={order(6)}>
                <DayCloseGroup c={d.lastClose} />
              </div>
            )}
          </div>

          <div className="lp-patron-col" data-col="b">
            {/* Keel'in sağ üst çifti: kıyas kartı (mini grafik ve dün, geçen hafta bugün, geçen ay bugün satırları; kıyas
                yalnız burada) ve yarım halka göstergeli koyu kart; dar sütunda alt alta */}
            <div className="@container" style={order(2)}>
              <div className="grid gap-[var(--grid-gap)] @md:grid-cols-2">
                <CompareGroup
                  compares={kiyas.compares}
                  mode={kiyas.mode}
                  today={d.date}
                  now={d.now}
                  stack
                  onOpen={() => setDokum(true)}
                  chart={<CompareBars today={d.netSales} items={kiyas.compares.map((c) => ({ key: c.key, label: t(COMPARE_SHORT[c.key]), value: c.value ? c.value.netSales : null }))} />}
                />
                <PaymentGaugeCard payments={d.payments} yemekKarti={yemekKarti} />
              </div>
              <KiyasDokum open={dokum} onClose={() => setDokum(false)} mode={kiyas.mode} now={d.now} today={{ date: d.date, netSales: d.netSales, receipts: d.orders }} compares={kiyas.compares} periods={st?.periods} />
            </div>

            <Group title={t('patron.gunIci')} style={order(7)}>
              {/* "Açık hesap" kasada müşterinin cari hesabıdır (ödeme türü, Müşteriler); burada ödenmemiş adisyonlar */}
              <Row label={t('patron.acikAdisyon')} sub={d.open.count > 0 ? t('patron.acikAdisyonAlt', { sayi: d.open.count }) : undefined}>
                {d.open.count > 0 ? <Amount k={d.open.total} /> : <Faint>{t('patron.yok')}</Faint>}
              </Row>
              <Row label={t('patron.indirimIkram')} sub={lossParts.length ? <Pairs parts={lossParts} /> : undefined}>
                {loss > 0 ? <Amount k={loss} /> : <Faint>{t('patron.yok')}</Faint>}
              </Row>
              <Row label={t('patron.iptal')}>{d.voided > 0 ? <Amount k={d.voided} /> : <Faint>{t('patron.yok')}</Faint>}</Row>
              {d.offDevice && <OffDeviceRow off={d.offDevice} />}
              {d.iadeler && <IadeRow r={d.iadeler} />}
              {d.online.orders > 0 && (
                <Row
                  label={
                    // Online (siteden gelen) sipariş her ekranda mor
                    <span className="inline-flex items-center gap-1.5">
                      <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-violet-ink" />
                      {t('genel.kpi.online')}
                    </span>
                  }
                  sub={t('patron.onlineAlt', { sayi: d.online.orders })}
                >
                  <Amount k={d.online.amount} />
                </Row>
              )}
              {!!st?.guests && (
                <Row label={t('patron.masada')}>
                  <span className="tabular text-[15px] font-semibold text-ink">{t('patron.kisi', { sayi: st.guests })}</span>
                </Row>
              )}
            </Group>
          </div>

          <div className="lp-patron-col" data-col="c">
            <Group title={t('patron.acikAdisyonlar')} meta={d.openChecks.length > 0 && d.openChecks.length} style={order(8)}>
              {d.openChecks.length === 0 ? (
                <QuietRow>{t('patron.acikAdisyonYok')}</QuietRow>
              ) : (
                d.openChecks.map((o) => {
                  const state = o.billPrinted ? { text: t('patron.adisyon.hesapIstendi'), cls: 'text-signal-ink' } : o.paid > 0 ? { text: t('patron.adisyon.kismen'), cls: 'text-partial-ink' } : { text: t('patron.adisyon.acik'), cls: 'text-muted' };
                  return (
                    <li key={o.id}>
                      <button type="button" onClick={() => navigate(`/adisyon/${o.id}`)} className={ROW_BUTTON}>
                        <span className="min-w-0">
                          <span className="block truncate text-[15px] font-medium leading-5 text-ink">
                            {placeLabel(t, o.place)} <span className="font-normal text-muted">#{o.no}</span>
                          </span>
                          <span className="mt-0.5 block truncate text-xs leading-4 text-muted">
                            {o.waiter ?? t('patron.adisyon.garsonYok')} · {fmtAgo(o.openedAt, now, dil)}
                          </span>
                        </span>
                        <span className="flex shrink-0 items-center gap-2">
                          <span className="text-right">
                            <Amount k={o.total - o.paid} />
                            <span className={cn('mt-0.5 block text-xs leading-4', state.cls)}>{state.text}</span>
                          </span>
                          <ChevronRight aria-hidden="true" className="size-4 text-muted" />
                        </span>
                      </button>
                    </li>
                  );
                })
              )}
            </Group>

            <Group
              title={t('genel.enCokSatanlar')}
              style={order(9)}
              meta={tops.length > 0 && (st && source === 'kasa' ? t('patron.top.gecenHaftaya') : t('patron.top.ciroSirasi'))}
              footer={staleCosts && <p className="text-xs font-medium text-warning-ink">{staleCosts}</p>}
            >
              {tops.length === 0 ? (
                <QuietRow>{t('patron.top.bos')}</QuietRow>
              ) : (
                tops.map((p, i) => {
                  const size = sizeName(p.size);
                  return (
                    <li key={p.key} className={ROW_STATIC}>
                      <span className="flex min-w-0 items-center gap-3">
                        <span aria-hidden="true" className="tabular w-4 shrink-0 text-center text-sm text-muted">
                          {i + 1}
                        </span>
                        <span className="min-w-0">
                          <span className="flex min-w-0 items-center text-[15px] leading-5">
                            {/* Mağazada rengi ve bedeni adın sonunda: ad kesilmez, sarılır */}
                            <span className={cn(masa ? 'truncate' : 'min-w-0 break-words', 'font-medium text-ink')} title={p.name}>
                              {p.name}
                            </span>
                            {size && <SizeTag>{size}</SizeTag>}
                          </span>
                          <span className="mt-0.5 block text-xs leading-4 text-muted">
                            {t('genel.adet', { sayi: p.qty })}
                            {p.prev !== undefined && (
                              <>
                                {' · '}
                                <span className="whitespace-nowrap">{!p.prev ? t('patron.top.gecenHaftaVeriYok') : p.prev.qty > 0 ? t('patron.top.gecenHafta', { sayi: p.prev.qty }) : t('patron.top.gecenHaftaYok')}</span>
                              </>
                            )}
                            {showCost && (
                              <>
                                {' · '}
                                {/* Brüt kâr KDV hariç ciro − reçete maliyeti; indirim ya da maliyet neti aşınca eksi, kırmızı */}
                                <span className={cn('whitespace-nowrap', p.margin != null && p.margin < 0 && 'text-danger-ink')}>{p.margin == null ? t('patron.top.maliyetYok') : t('patron.top.brutKar', { tutar: tl(p.margin) })}</span>
                              </>
                            )}
                          </span>
                        </span>
                      </span>
                      <span className="flex shrink-0 items-center gap-2">
                        <Amount k={p.revenue} />
                        {p.prev && p.prev.revenue > 0 && p.change != null && <Delta size="sm" value={p.change} />}
                      </span>
                    </li>
                  );
                })
              )}
            </Group>

            {/* Dikkat isteyenler en altta (sahibin sıralaması, 22 Kas 2026): önce rakamlar, sonra uyarılar */}
            <Group
              title={t('genel.dikkat.baslik')}
              style={order(10)}
              meta={
                attention.length > 0 && (
                  <span className={cn('tabular inline-flex min-h-6 min-w-6 items-center justify-center rounded-full px-2 text-[13px] font-medium', attention.some((a) => a.alarm) ? 'bg-danger-soft text-danger-ink' : 'bg-warning-soft text-warning-ink')}>
                    {attention.length}
                  </span>
                )
              }
              footer={
                shownAttention.length < attention.length && (
                  <button
                    type="button"
                    onClick={() => setAllAttention(true)}
                    className="-mx-2 flex min-h-11 w-[calc(100%+1rem)] items-center rounded-[var(--r-tile)] px-2 text-left text-sm font-medium text-[var(--admin-primary-ink)] transition-colors duration-150 hover:bg-hover focus-visible:-outline-offset-2 active:bg-press"
                  >
                    {t('patron.dikkat.tumu', { sayi: attention.length })}
                  </button>
                )
              }
            >
              {attention.length === 0 ? (
                <QuietRow>{t('patron.dikkat.yok')}</QuietRow>
              ) : (
                shownAttention.map((a) => {
                  const to = a.to;
                  const body = (
                    <>
                      <span className="flex min-w-0 items-start gap-3">
                        {a.alarm ? <AlertOctagon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-danger-ink" /> : <AlertTriangle aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-warning-ink" />}
                        <span className="min-w-0">
                          <span className="block text-[15px] font-medium leading-5 text-ink [overflow-wrap:anywhere]">
                            <span className="sr-only">{a.alarm ? t('patron.dikkat.alarm') : t('patron.dikkat.uyari')}</span>
                            {a.title}
                          </span>
                          <span className="mt-0.5 block text-xs leading-4 text-muted [overflow-wrap:anywhere]">{a.meta}</span>
                        </span>
                      </span>
                      {to && <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-muted" />}
                    </>
                  );
                  return (
                    <li key={a.key}>
                      {to ? (
                        <button type="button" onClick={() => navigate(to)} className={ROW_BUTTON}>
                          {body}
                        </button>
                      ) : (
                        <div className={ROW_STATIC}>{body}</div>
                      )}
                    </li>
                  );
                })
              )}
            </Group>
          </div>
        </div>
        {REMOTE && <UzaktanYonetimKarti className="mt-4" />}
      </div>
    </Stage>
  );
}

/**
 * Gün sonu (uzaktan, gün kapalıyken): Z toplamı, adisyon, ödemeler ve kasa farkı (fark: sayılan eksi beklenen; eksi
 * kasada eksik). Kasa rakamları yalnız kör kasa kapalıysa gelir
 */
function DayCloseGroup({ c }: { c: NonNullable<PatronData['lastClose']> }) {
  const t = useMagazaT();
  const dil = useDilDegeri();
  const diff = c.cash?.diff;
  return (
    <Group title={t('patron.z.baslik', { z: c.zNo })} label={t('patron.z.ad')} meta={`${fmtDateLong(c.date, dil)} · ${fmtTime(c.closedAt)}`}>
      <Row label={t('patron.z.toplam')} sub={t('patron.z.toplamAlt', { sayi: c.receipts })}>
        <Amount k={c.netSales} />
      </Row>
      {c.payments.length ? (
        c.payments.map((p) => (
          <Row key={p.name} label={hazirAd('odeme', p.name)} sub={t('patron.odeme.islem', { sayi: p.count })}>
            <Amount k={p.amount} />
          </Row>
        ))
      ) : (
        <QuietRow>{t('patron.z.odemeYok')}</QuietRow>
      )}
      {c.offDevice && <OffDeviceRow off={c.offDevice} />}
      {c.iadeler && <IadeRow r={c.iadeler} />}
      {c.cash && (
        <Row label={t('patron.z.kasaFarki')} sub={c.cash.counted == null ? t('patron.z.sayilmadan', { tutar: tl(c.cash.expected) }) : t('patron.z.sayilan', { sayilan: tl(c.cash.counted), beklenen: tl(c.cash.expected) })}>
          {c.cash.counted == null ? (
            <Faint>{t('patron.z.sayilmadi')}</Faint>
          ) : (
            <span className={cn('tabular whitespace-nowrap text-[15px] font-semibold', diff ? (diff < 0 ? 'text-danger-ink' : 'text-warning-ink') : 'text-success-ink')}>{!diff ? t('patron.yok') : t(diff < 0 ? 'patron.z.eksik' : 'patron.z.fazla', { tutar: tlShort(Math.abs(diff)) })}</span>
          )}
        </Row>
      )}
    </Group>
  );
}

/**
 * Yazarkasadan geçmeyen (gün içi ve gün sonu kartı): mali fişi yazarkasada kesilmeyen kart ve nakit, bahşiş hariç
 * (shared/order-calc.ts `offDeviceTotals`). Dokununca neyi saydığı açılır; ikisi de sıfırsa "yok"
 */
function OffDeviceRow({ off }: { off: OffDeviceTotals }) {
  const t = useMagazaT();
  const total = off.card + off.cash;
  return (
    <Row
      label={t('patron.yazarkasaDisi.ad')}
      sub={total > 0 ? <Pairs parts={[t('patron.yazarkasaDisi.kart', { tutar: tlShort(off.card) }), t('patron.yazarkasaDisi.nakit', { tutar: tlShort(off.cash) })]} /> : undefined}
      detail={t('patron.yazarkasaDisi.not')}
    >
      {total > 0 ? <Amount k={total} /> : <Faint>{t('patron.yok')}</Faint>}
    </Row>
  );
}

/**
 * Önceki gün iadeleri (gün içi ve gün sonu kartı): belge sayısı ve toplam, Z'nin bloğuyla aynı tutar ve metin; ciroya
 * dahil değil. Dokununca Z ekranının notu açılır
 */
function IadeRow({ r }: { r: IadeToplami }) {
  const t = useMagazaT();
  return (
    <Row label={t('iade.z.baslik')} sub={t('iade.z.belge', { sayi: r.count })} detail={t('iade.z.not')}>
      <Amount k={r.total} />
    </Row>
  );
}
