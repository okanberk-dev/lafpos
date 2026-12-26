import { keepPreviousData, type UseQueryResult, useIsFetching, useQuery } from '@tanstack/react-query';
import {
  BadgePercent,
  Bike,
  Clock,
  CreditCard,
  Download,
  FileSpreadsheet,
  Loader2,
  Package,
  ReceiptText,
  SearchX,
  ShoppingBag,
  Users,
} from 'lucide-react';
import { type ReactNode, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import { paraOndalikAyraci, tl, tlKesin, tlShort } from '@shared/money';
import type { OffDeviceTotals } from '@shared/order-calc';
import type { PlatformId } from '@shared/platforms';
import type { CompKind, CompPersonKind, OdenmezPersonDTO } from '@shared/types';
import { farkYuzde, KIYAS_CSV, KIYAS_EN_COK_GUN, KIYAS_MODLARI, type KiyasModu, type KiyasRaporu, type KiyasSatiri, kiyasUzun, type KiyasYaniti } from '@shared/rapor-kiyas';
import { BUSINESS_HOURS, businessHourIndex, currentBusinessDate, fmtTime, istanbulParts } from '@shared/time';
import type { HistoryProductsBlock } from '@shared/gecmis';
import { cevir, type Dil, type DilAnahtari, etkinDil, sozlukteVar, tr } from '@shared/dil';
import { kalemYazisi, kisiYazisi } from '@shared/rapor-dili';
import { BarList, ColumnChart } from '@/components/charts';
import { PAY_KINDS, payKind } from '../patron/TodayStats';
import { AnimatedCounter } from '@/components/ui/AnimatedCounter';
import { Button } from '@/components/ui/Button';
import { AdminShell } from '@/components/admin/AdminShell';
import { ADMIN_SECTIONS } from '@/components/admin/sections';
import { PlatformBadge } from '@/components/PlatformBadge';
import { Badge, Card, CARD, type Column, type KpiCell, KpiStrip, KpiStripSkeleton, PageHeader, Segmented, SetupNotes, StatusTabs, TableSkeleton } from '@/components/admin/ui';
import { Field, Input, SearchInput, Select } from '@/components/ui/Field';
import { EmptyState, ErrorState, ListSkeleton, Notice, SizeTag, Skeleton } from '@/components/ui/misc';
import { ApiError, errorMessage, get, getToken } from '@/lib/api';
import { useCan } from '@/lib/auth';
import { useBoot } from '@/lib/boot';
import { cn } from '@/lib/cn';
import { type Ceviri, parcala, useDilDegeri } from '@/lib/dil';
import { useMagazaT } from '@/lib/magaza-dili';
import { ayAdi, kisaGun, sayi, tarihSaat, yuzde } from '@/lib/rapor-bicim';
import { useDelayed, useLocalPref } from '@/lib/hooks';
import { hazirAd, nedenAdi } from '@/lib/kafe-dil';
import { etkinMagaza } from '@/lib/sunucu-metni';
import { joinMeta } from '@/lib/text';
import { staleCostsText } from '@/lib/lafmaliyet';
import { byBusinessHour, hourTitle, PERIOD_LABELS, type PeriodKey, periodLabel, periodRange } from '@/lib/period';
import { toast } from '@/lib/toast';
import { lossParts, placeLabel, previousLabel, previousShort, typeLabel } from '@/lib/reportLabels';
import { REMOTE, REMOTE_REPORTS, storedShop, uzaktanRaporu } from '@/lib/remote';
import { useProfil } from '@/lib/profilKapisi';
import { kapiAcik, PROFIL_RAPORLARI } from '@shared/profil-ekranlari';
import { vergiAnahtari } from '@shared/vergi';
import { vergiEtiketi } from '@shared/vergi-etiketi';

type ReportKey = 'ciro' | 'urunler' | 'saatlik' | 'hazirlama' | 'adisyon' | 'platformlar' | 'kayip' | 'happy' | 'personel' | 'aktarim';
type ProductView = 'urun' | 'kategori';
type LossKind = 'iptal' | 'ikram' | 'indirim' | 'iade';

// Sekmenin adı ve açıklaması sözlükte (`rapor.sekme.<anahtar>`, `rapor.sekme.<anahtar>.ipucu`)
const REPORTS: { key: ReportKey; perm?: 'rapor.maliyet' }[] = [
  { key: 'ciro' },
  { key: 'urunler' },
  { key: 'saatlik' },
  { key: 'hazirlama' },
  { key: 'adisyon' },
  { key: 'platformlar' },
  { key: 'kayip' },
  { key: 'happy' },
  { key: 'personel', perm: 'rapor.maliyet' },
  { key: 'aktarim' },
];

/** Eski sürümde kaydedilmiş sekme anahtarları: birleşen sekmeler yeni yerine açılır */
const LEGACY: Record<string, { key: ReportKey; product?: ProductView; loss?: LossKind }> = {
  satis: { key: 'urunler', product: 'urun' },
  kategori: { key: 'urunler', product: 'kategori' },
  iptal: { key: 'kayip', loss: 'iptal' },
  ikram: { key: 'kayip', loss: 'ikram' },
  indirim: { key: 'kayip', loss: 'indirim' },
  iade: { key: 'kayip', loss: 'iade' },
};

/** Telefonda kısa ad (dört seçenek 358 px'e sığsın), geniş ekranda tam ad */
const short = (phone: string, full: string) => (
  <>
    <span className="sm:hidden">{phone}</span>
    <span className="max-sm:hidden">{full}</span>
  </>
);

const LOSS_KINDS: LossKind[] = ['iptal', 'ikram', 'indirim', 'iade'];
const lossTabs = (t: Ceviri): { value: LossKind; label: ReactNode }[] => LOSS_KINDS.map((k) => ({ value: k, label: short(t(`rapor.kayipSekme.${k}`), t(`rapor.kayipSekme.${k}.uzun`)) }));

const PERIOD_KEYS = Object.keys(PERIOD_LABELS) as PeriodKey[];

/** Bileşenin çevirisi ve dili (sayı ve tarih biçimi) */
function useDilim() {
  return { t: useMagazaT(), dil: useDilDegeri() };
}

export default function ReportsPage() {
  const { t, dil } = useDilim();
  const can = useCan();
  const [saved, setReport] = useLocalPref<ReportKey>('reports.key', 'ciro');
  const legacy = LEGACY[saved];
  const report = legacy?.key ?? saved;
  const [productView, setProductView] = useLocalPref<ProductView>('reports.products', legacy?.product ?? 'urun');
  const [loss, setLoss] = useLocalPref<LossKind>('reports.loss', legacy?.loss ?? 'iptal');
  const top = useRef<HTMLDivElement>(null);
  const open = (key: ReportKey, sub?: { product?: ProductView; loss?: LossKind }) => {
    if (REMOTE && !(REMOTE_REPORTS as readonly string[]).includes(key)) return;
    if (sub?.product) setProductView(sub.product);
    if (sub?.loss) setLoss(sub.loss);
    setReport(key);
    // Sayfa pencereyle değil kabuğun iç kabıyla kayar: başa o kap döner
    top.current?.scrollIntoView({ block: 'start', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  };
  const [period, setPeriod] = useLocalPref<PeriodKey>('reports.period', 'bugun');
  const boot = useBoot();
  // "Bugün" açık iş günüdür (gün 05:00'te kapanmadıysa satış ona yazılır); patron paneli ve sunucuyla aynı kural
  const today = currentBusinessDate(boot.day?.date);
  const [custom, setCustom] = useState(() => periodRange('hafta', today));
  const range = period === 'ozel' ? custom : periodRange(period, today);
  // Karşılaştır: sayfa her açıldığında kapalı (ekran seçimsiz hâliyle). Uzaktan'ın bulutu günlük özetten çalışır, kıyası yok
  const [karsilastir, setKarsilastir] = useState<KiyasModu | null>(null);
  // Uzaktan (AsilPOS Uzaktan): yalnız günlük özetlerden toplanan sekmeler; Personel orada maliyetsiz satış tablosu
  // (patronun görünümü), maliyet ve kâr hiçbir sekmede yok
  // Şube profilinin kapısı kapalı sekme (mağazada hazırlama süresi ve happy hour, yurt dışında paket platformları; KP-12) yok;
  // Uzaktan'da seçili kasanın profiliyle ("Tümü"de profil yok: bugünkü sekmeler)
  const profil = useProfil();
  const visible = REMOTE ? REPORTS.filter((r) => uzaktanRaporu(r.key, profil)) : REPORTS.filter((r) => (!r.perm || can(r.perm)) && kapiAcik(PROFIL_RAPORLARI[r.key], profil));
  const current = visible.find((r) => r.key === report) ?? visible[0];
  // Panele aktarılan dosyanın kıyası yok; "İptal ve indirim"de seçili listenin kendisi kıyaslanır
  const kiyasRapor: KiyasRaporu | null = REMOTE || current.key === 'aktarim' ? null : current.key === 'kayip' ? loss : current.key;
  // Uzun dönem kıyaslanmaz (sunucu da reddeder): seçim kapanır, kısa döneme dönünce geri gelir
  const uzun = kiyasUzun(range);
  const kiyas = kiyasRapor && !uzun ? karsilastir : null;
  // Dönem değişince açıklamada küçük gösterge (yerelde çoğu istek 50 ms; kısa yüklemede görünmez)
  const fetching = useDelayed(useIsFetching({ queryKey: ['reports'] }) > 0, 300);
  // İnen dosya: düğme istek sürerken kilitli (çift dokunuş iki dosya indirmesin, yavaş bağlantıda ölü görünmesin)
  const [busy, setBusy] = useState<string | null>(null);
  const busyRef = useRef(false);

  // Başlıklar ve sabit değerler ekranın dilinde (`dil`), mağazada mağazanın sözüyle; panele giden satış listesi (Aktarım) hep Türkçe
  const exportCsv = async (key: string, path = `/api/reports/export.csv?type=${key}&from=${range.from}&to=${range.to}&dil=${dil}${etkinMagaza() ? '&magaza=1' : ''}${kiyas && (KIYAS_CSV as readonly string[]).includes(key) ? `&kiyas=${kiyas}` : ''}`) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(key);
    try {
      // Uzakta seçili dükkânın CSV'si (src/lib/remote.ts dükkân seçici)
      const shop = REMOTE ? storedShop() : null;
      const res = await fetch(path, { headers: { authorization: `Bearer ${getToken()}`, ...(shop ? { 'x-laf-dukkan': shop } : {}) } }).catch(() => null);
      if (!res?.ok) {
        // Hata (ör. dönem 400 günden uzun) dosya olarak inmez, sunucunun metniyle bildirilir
        const body = (await res?.json().catch(() => null)) as Record<string, unknown> | null;
        toast.err(res && body?.error ? errorMessage(new ApiError(res.status, String(body.error), typeof body.code === 'string' ? body.code : null, body)) : t('rapor.csvAlinamadi'));
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = (res.headers.get('content-disposition') ?? '').match(/filename="([^"]+)"/)?.[1] ?? `asilpos-${sozlukteVar(`rapor.csv.dosya.${key}`) ? t(`rapor.csv.dosya.${key}` as DilAnahtari) : key}.csv`;
      // Belgeye bağlı bağlantı (Safari ve iOS bağsız bağlantının tıklamasını yok sayabilir); adres indirme başladıktan
      // sonra geri alınır, hemen alınırsa iOS'ta dosya inmez
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } finally {
      busyRef.current = false;
      setBusy(null);
    }
  };

  return (
    <AdminShell title={t('rapor.baslik')}>
      <div ref={top} className="scroll-mt-5" />
      <PageHeader
        title={t('rapor.baslik')}
        description={
          <>
            {t(`rapor.sekme.${current.key}.ipucu`)} · {rangeLabel(range, dil)}
            {fetching && <Loader2 aria-hidden="true" className="ml-1.5 inline size-3.5 animate-spin align-[-2px]" />}
          </>
        }
        actions={
          <>
            {/* Telefonda yedi dönem sığmaz: seçili dönem gizli kaydırıcıda kalmasın diye açılır liste */}
            <Select aria-label={t('rapor.donem')} value={period} onChange={(e) => setPeriod(e.target.value as PeriodKey)} className="md:hidden">
              {PERIOD_KEYS.map((k) => (
                <option key={k} value={k}>
                  {periodLabel(k, dil)}
                </option>
              ))}
            </Select>
            {/* Telefonda sarmalayıcı gizlenir: Segmented'e verilen max-md:hidden'ı derlenmiş CSS'te kitin
                max-sm:flex'i ezer, 640 px altında liste ve yedi dönemlik ray yan yana kalırdı */}
            <div className="max-md:hidden max-lg:w-full">
              <Segmented label={t('rapor.donem')} value={period} onChange={setPeriod} options={PERIOD_KEYS.map((k) => ({ value: k, label: periodLabel(k, dil) }))} className="max-lg:w-full max-lg:[&>*]:grow" />
            </div>
            {kiyasRapor && (
              <Select aria-label={t('rapor.karsilastir')} aria-describedby={uzun ? 'kiyas-uzun' : undefined} disabled={uzun} value={kiyas ?? ''} onChange={(e) => setKarsilastir((e.target.value || null) as KiyasModu | null)} className="w-auto min-w-0">
                <option value="">{t('rapor.karsilastir.yok')}</option>
                {KIYAS_MODLARI.map((k) => (
                  <option key={k} value={k}>
                    {t(`rapor.karsilastir.${k}`)}
                  </option>
                ))}
              </Select>
            )}
            {kiyasRapor && uzun && (
              <p id="kiyas-uzun" className="!basis-full text-pretty text-[13px] text-muted">
                {t('rapor.karsilastir.uzun', { gun: KIYAS_EN_COK_GUN })}
              </p>
            )}
          </>
        }
      >
        {period === 'ozel' && (
          <div className="mt-3 grid grid-cols-2 gap-2 sm:flex sm:items-end sm:gap-3">
            <Field label={t('rapor.baslangic')}>
              <Input type="date" value={custom.from} max={custom.to} onChange={(e) => setCustom({ ...custom, from: e.target.value })} className="sm:w-44 [[data-area=admin]_&]:pointer-fine:h-9" />
            </Field>
            <Field label={t('rapor.bitis')}>
              <Input type="date" value={custom.to} min={custom.from} onChange={(e) => setCustom({ ...custom, to: e.target.value })} className="sm:w-44 [[data-area=admin]_&]:pointer-fine:h-9" />
            </Field>
          </div>
        )}
      </PageHeader>
      <StatusTabs label={t('rapor.rapor')} value={current.key} onChange={setReport} tabs={visible.map((r) => ({ value: r.key, label: t(`rapor.sekme.${r.key}`) }))} />
      {/* Ciro ve Ürünler'in tabloları kıyas sütunlarıyla kendi yerinde; öbür sekmelerde kıyas tablosu raporun üstünde */}
      {kiyas && kiyasRapor && kiyasRapor !== 'ciro' && kiyasRapor !== 'urunler' && <KiyasKarti key={kiyasRapor} rapor={kiyasRapor} mod={kiyas} range={range} />}
      {current.key === 'ciro' && <SummaryReport range={range} today={today} kiyas={kiyas} onOpen={open} />}
      {current.key === 'urunler' && (
        <ProductsReport range={range} today={today} kiyas={kiyas} view={productView} onView={setProductView} onExport={() => void exportCsv('urunler')} exporting={busy === 'urunler'} />
      )}
      {current.key === 'saatlik' && <HourlyReport range={range} today={today} onExport={() => void exportCsv('saatlik')} exporting={busy === 'saatlik'} />}
      {current.key === 'hazirlama' && <PrepReport range={range} today={today} />}
      {current.key === 'adisyon' && <ChecksReport range={range} today={today} onExport={() => void exportCsv('adisyonlar')} exporting={busy === 'adisyonlar'} />}
      {current.key === 'platformlar' && <PlatformsReport range={range} today={today} onExport={() => void exportCsv('platformlar')} exporting={busy === 'platformlar'} />}
      {current.key === 'kayip' && (
        <div className="space-y-3">
          <Segmented label={t('rapor.tur')} value={loss} onChange={setLoss} options={lossTabs(t)} className="max-sm:w-full max-sm:[&>*]:grow" />
          {/* Tür başına ayrı örnek: önceki türün satırları yeni türün başlığıyla görünmesin */}
          {loss === 'iade' ? (
            <RefundsReport range={range} today={today} />
          ) : (
            <ItemsReport key={loss} range={range} today={today} kind={loss} onExport={() => void exportCsv(loss)} exporting={busy === loss} />
          )}
        </div>
      )}
      {current.key === 'happy' && <ItemsReport range={range} today={today} kind="happy" />}
      {current.key === 'personel' && <StaffReport range={range} today={today} />}
      {current.key === 'aktarim' && (
        <ExportReport
          range={range}
          linked={boot.integrations.lafmaliyetPush}
          onDownload={() => void exportCsv('lafmaliyet', `/api/sync/lafmaliyet/satislar.csv?from=${range.from}&to=${range.to}`)}
          downloading={busy === 'lafmaliyet'}
        />
      )}
    </AdminShell>
  );
}

type Range = { from: string; to: string };
const qs = (r: Range) => `from=${r.from}&to=${r.to}`;
/** Dönemin kısa adı: "18 Ara" ya da "14 Ara – 18 Ara" (İngilizcede "18 Dec") */
const rangeLabel = (r: Range, dil: Dil) => (r.from === r.to ? kisaGun(r.from, dil) : `${kisaGun(r.from, dil)} – ${kisaGun(r.to, dil)}`);

/**
 * Boş durumun başlığı ekranın zamanıyla (grafiğin `emptyLabel`ıyla aynı söz): "Bugün henüz satış yok", "Bu günde satış
 * yok", "Bu dönemde satış yok". Kayıp listelerinde "henüz" yazılmaz (iptal beklenen bir şey değil)
 */
function emptyTitle(t: Ceviri, r: Range, today: string, what: DilAnahtari, yet = true): string {
  const ne = t(what);
  return r.from !== r.to ? t('rapor.bos.donem', { ne }) : r.from !== today ? t('rapor.bos.gun', { ne }) : yet ? t('rapor.bos.bugunHenuz', { ne }) : t('rapor.bos.bugun', { ne });
}

/** Boş durumun ikinci satırı: geçmiş dönemde başka dönem önerilir, bugünü içeren dönemde nasıl dolacağı söylenir */
const emptyHint = (t: Ceviri, r: Range, today: string, filling: string) => (r.to < today ? t('rapor.baskaDonem') : filling);

/** Satırın zamanı: tek günde saat ("13:11"), çok günde gün ve saat ("26 Eki 13:11"), yılı değişen dönemde yılıyla */
function stamper(r: Range, dil: Dil): (ms: number) => string {
  if (r.from === r.to) return fmtTime;
  const years = r.from.slice(0, 4) !== r.to.slice(0, 4);
  return (ms) => {
    const date = istanbulParts(ms).date;
    return `${kisaGun(date, dil)}${years ? ` ${date.slice(0, 4)}` : ''} ${fmtTime(ms)}`;
  };
}

const deltaOf = (c: number | null, dil: Dil): KpiCell['delta'] => (c == null ? null : { text: yuzde(Math.abs(c), dil), good: c >= 0 });

/**
 * KPI tutarı: milyondan sonra kuruş düşer (28 px rakam hücreye sığsın); tam tutar ipucunda ve Ciro dökümünde. Dönem
 * değişince ya da gün içinde yenilenince basamaklar kayan sayaçla döner (yazı tl/tlShort'un aynısı)
 */
function KpiAmount({ value }: { value: number }) {
  return Math.abs(value) >= 100_000_000 ? <AnimatedCounter title={tl(value)} value={Math.round(value / 100) * 100} format={tlShort} decimal={paraOndalikAyraci()} /> : <AnimatedCounter value={value} format={tl} decimal={paraOndalikAyraci()} />;
}

/** KPI sayısı (adisyon, satılan ürün, sipariş): ekran dilinin sayı biçimiyle kayan sayaç */
function KpiCount({ value }: { value: number }) {
  const dil = useDilDegeri();
  return <AnimatedCounter value={value} format={(n) => sayi(n, dil)} />;
}

/** Boyun ayardaki adı (Orta, Büyük); tek boylu üründe null */
function useSizeName() {
  const labels = useBoot().settings.sizeLabels;
  return (size: string) => (size === 'M' || size === 'L' ? hazirAd('boy', labels[size]) : null);
}

const Dash = () => <span className="text-muted">—</span>;
/** Ödeme türünün rengi: patron panelindeki gösterge ve X/Z çubuğuyla aynı (nakit, kart, yemek kartı, diğer) */
const PAY_COLOR = Object.fromEntries(PAY_KINDS.map((k) => [k.key, k.color])) as Record<(typeof PAY_KINDS)[number]['key'], string>;

const alignCls = (a?: 'left' | 'right' | 'center') => (a === 'right' ? 'text-right' : a === 'center' ? 'text-center' : 'text-left');
const hideCls = (c: { hideBelow?: 'lg' | 'xl' }) => (c.hideBelow === 'lg' ? 'hidden lg:table-cell' : c.hideBelow === 'xl' ? 'hidden xl:table-cell' : '');

/** Tablonun göründüğü (satır kartının gizlendiği) kırılım: Tailwind sınıfları derlemede bulunsun diye tam yazılır */
const TABLE_FROM = { md: 'md:block', lg: 'lg:block', xl: 'xl:block' } as const;
const CARDS_UNTIL = { md: 'md:hidden', lg: 'lg:hidden', xl: 'xl:hidden' } as const;

/**
 * Rapor kartındaki tablo: kitin DataTable'ıyla aynı görünüm (13 px başlık, zemini `--table-head-bg`, başlık çizgisi, satır
 * ayracı, telefonda satır kartı)
 * ama kendi kartı yok; başlıklı rapor kartının (CSV, arama, açıklama) içinde durur. Rapor satırının çekmecesi yok: tablette
 * (lg altında) gizlenecek sütunu olan tablo o genişliğe dek satır kartıdır, gizli sütunun değeri kartın meta satırında
 * (`phoneMeta`). İlk ve son görünen sütun kart başlığıyla aynı hizada (20 px). Kitin DataTable'ı kartsız (`bare`)
 * çizebilince ona döner.
 */
function ReportTable<T>({
  rows,
  columns,
  rowKey,
  caption,
  phoneTitle,
  phoneMeta,
  phoneAside,
  foot,
  stackBelow,
}: {
  rows: T[];
  columns: Column<T>[];
  rowKey: (row: T) => string;
  caption: string;
  phoneTitle: (row: T) => ReactNode;
  phoneMeta?: (row: T) => ReactNode;
  phoneAside?: (row: T) => ReactNode;
  /** Toplam satırı: sütun anahtarına göre hücreler (ilk sütun yoksa "Toplam"); telefonda son satır kartı */
  foot?: { cells: Partial<Record<string, ReactNode>>; phoneMeta?: ReactNode; phoneAside?: ReactNode };
  /**
   * Satır kartından tabloya geçiş (yarım genişlikteki kartta geniş ekrana dek satır kartı). Verilmezse tablette (md)
   * tablo; lg altında gizlenecek sütun varsa lg'ye dek kart: tablette o sütun hiçbir yerde görünmezdi
   */
  stackBelow?: 'md' | 'lg' | 'xl';
}) {
  const t = useMagazaT();
  const stack = stackBelow ?? (columns.some((c) => c.hideBelow === 'lg') ? 'lg' : 'md');
  const shown = (c: Column<T>, bp: 'md' | 'lg' | 'xl') => !c.hideBelow || (c.hideBelow === 'lg' ? bp !== 'md' : bp === 'xl');
  const lastAt = (bp: 'md' | 'lg' | 'xl') => columns.reduce((a, c, i) => (shown(c, bp) ? i : a), -1);
  const last = [lastAt('md'), lastAt('lg'), lastAt('xl')];
  // Kenar boşluğu kart başlığıyla aynı (20 px), sütun arası 24 px; tablette gizlenen sütundan önceki sütun o genişlikte son olur
  const pad = (i: number) =>
    cn(
      i === 0 ? 'pl-5' : 'pl-3',
      last.every((l) => l === i) ? 'pr-5' : cn('pr-3', last[0] === i && 'max-lg:pr-5', last[1] === i && 'lg:max-xl:pr-5', last[2] === i && 'xl:pr-5'),
    );
  const phoneRow = 'flex flex-col gap-0.5 px-4 py-3 sm:px-5';
  return (
    <>
      <div className={cn('relative hidden overflow-x-auto', TABLE_FROM[stack])} data-overflow-ok>
        <table className="tabular w-full border-collapse text-sm">
          <caption className="sr-only">{caption}</caption>
          <thead>
            {/* Başlık şeridi kitin DataTable'ı gibi: kasada kuyuda, kurumsal yüzeyde zeminsiz; altında başlık çizgisi */}
            <tr className="border-b border-[var(--admin-border)] bg-[var(--table-head-bg)]">
              {columns.map((c, i) => (
                <th key={c.key} scope="col" style={c.width ? { width: c.width } : undefined} className={cn('h-10 text-[13px] font-medium whitespace-nowrap text-[var(--admin-text-mute)]', pad(i), alignCls(c.align), hideCls(c), c.className)}>
                  {c.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={rowKey(r)} className="border-t border-[var(--admin-divider)] transition-colors hover:bg-[var(--hover-solid)]">
                {columns.map((c, i) => (
                  <td key={c.key} className={cn('py-3 align-middle pointer-fine:[[data-density=compact]_&]:py-2', pad(i), alignCls(c.align), hideCls(c), c.className)}>
                    {c.cell(r)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
          {foot && (
            <tfoot>
              <tr className="border-t border-[var(--admin-border)] bg-[var(--admin-surface-2)] font-semibold">
                {columns.map((c, i) =>
                  i === 0 ? (
                    <th key={c.key} scope="row" className={cn('py-3 text-left', pad(i), hideCls(c), c.className)}>
                      {foot.cells[c.key] ?? t('rapor.toplam')}
                    </th>
                  ) : (
                    <td key={c.key} className={cn('py-3', pad(i), alignCls(c.align), hideCls(c), c.className)}>
                      {foot.cells[c.key]}
                    </td>
                  ),
                )}
              </tr>
            </tfoot>
          )}
        </table>
      </div>
      <ul aria-label={caption} className={cn('divide-y divide-[var(--admin-divider)] text-sm', CARDS_UNTIL[stack])}>
        {rows.map((r) => (
          <li key={rowKey(r)} className={phoneRow}>
            <span className="flex items-start gap-3">
              <span className="min-w-0 flex-1 font-medium text-[var(--admin-text)]">{phoneTitle(r)}</span>
              {phoneAside && <span className="tabular shrink-0 font-semibold whitespace-nowrap">{phoneAside(r)}</span>}
            </span>
            {phoneMeta && <span className="tabular text-xs text-[var(--admin-text-mute)]">{phoneMeta(r)}</span>}
          </li>
        ))}
        {foot && (
          <li className={cn(phoneRow, 'bg-[var(--admin-surface-2)]')}>
            <span className="flex items-start gap-3 font-semibold">
              <span className="min-w-0 flex-1">{t('rapor.toplam')}</span>
              {foot.phoneAside && <span className="tabular shrink-0 whitespace-nowrap">{foot.phoneAside}</span>}
            </span>
            {foot.phoneMeta && <span className="tabular text-xs text-[var(--admin-text-mute)]">{foot.phoneMeta}</span>}
          </li>
        )}
      </ul>
    </>
  );
}

// ─── Karşılaştır ────────────────────────────────────────────────────────────

/**
 * Kıyas iki dönemi de okur: canlı olaylarla yenilenmez (src/lib/live.ts raporları yenilemez), ekrana dönülünce en sık bu
 * arayla. Rakamların anı kıyasın yanında yazar
 */
const KIYAS_TAZE_MS = 5 * 60_000;

function useKiyas(rapor: KiyasRaporu, mod: KiyasModu | null, range: Range) {
  return useQuery({
    queryKey: ['reports', 'kiyas', rapor, mod, range],
    queryFn: () => get<KiyasYaniti>(`/reports/kiyas?rapor=${rapor}&kiyas=${mod}&${qs(range)}`),
    enabled: mod != null,
    staleTime: KIYAS_TAZE_MS,
    placeholderData: mod ? keepPreviousData : undefined,
  });
}
type KiyasSorgusu = UseQueryResult<KiyasYaniti>;

/** Kıyas döneminin adı tarihleriyle, bu yıldan değilse yılıyla: "19 Ara", "14 Ara – 19 Ara", "26 Ara 2025" */
const kiyasDonemi = (k: KiyasYaniti, dil: Dil) => `${rangeLabel(k.kiyas, dil)}${k.kiyas.to.slice(0, 4) !== k.donem.to.slice(0, 4) ? ` ${k.kiyas.to.slice(0, 4)}` : ''}`;
/** Neyle kıyaslandığı ve kıyaslanamıyorsa nedeni */
const kiyasNotu = (t: Ceviri, dil: Dil, k: KiyasYaniti) =>
  joinMeta([
    t('rapor.kiyas', { ne: k.kesim == null ? kiyasDonemi(k, dil) : t('rapor.karsilastir.saate', { donem: kiyasDonemi(k, dil), saat: fmtTime(k.kesim) }) }),
    k.durum === 'yok' ? t('rapor.karsilastir.donemYok') : k.durum === 'eksik' && t('rapor.karsilastir.eksik'),
    k.durum === 'var' && k.tumGun && t('rapor.karsilastir.tumGun'),
    k.durum === 'var' && k.saatsizGun && t('rapor.karsilastir.saatsiz', { gun: kisaGun(k.saatsizGun, dil) }),
  ]);
/** Fark işaretiyle: "+%12,5", "−%3"; hesaplanamıyorsa tire (sonsuz ya da uydurma yüzde yazılmaz) */
const farkYazisi = (y: number | null, dil: Dil) => (y == null ? '—' : `${y > 0 ? '+' : y < 0 ? '−' : ''}${yuzde(Math.abs(y), dil)}`);

/** Sabit satırların adı (sunucu yalnız anahtarı gönderir) */
const KIYAS_ADI: Record<string, DilAnahtari> = {
  liste: 'rapor.dokum.liste', ciroDisi: 'rapor.dokum.ciroDisi', indirim: 'rapor.dokum.indirim', servis: 'rapor.dokum.servis', ciro: 'rapor.ciroKdvDahil', kdv: 'rapor.kdv', net: 'rapor.dokum.net', iptal: 'rapor.dokum.iptal',
  kalem: 'rapor.kalem', ortalama: 'rapor.hazir.ortalama', ortanca: 'rapor.hazir.ortanca', p90: 'rapor.hazir.p90',
  tutar: 'rapor.tutar', kayit: 'rapor.karsilastir.kayit', iptalAdisyon: 'rapor.karsilastir.iptalAdisyon',
  ikram: 'rapor.dokum.ikram', odenmez: 'rapor.comp.odenmez', zayi: 'rapor.comp.zayi',
};
type KiyasBolumu = 'dokum' | 'odeme' | 'tur' | 'urun' | 'kategori' | 'saat' | 'dilim' | 'platform' | 'kisi' | 'ozet';
/** Dökümde düşülen satırlar: rakamın önünde eksi, kıyassız dökümdeki gibi (yalnız görünüm) */
const DUSULEN = ['ciroDisi', 'indirim', 'kdv'];
/** Bölümün ilk sütununun başlığı ve tutarın altındaki adedin sözü */
const KIYAS_BOLUMU: Record<KiyasBolumu, { baslik: DilAnahtari; adet?: DilAnahtari }> = {
  dokum: { baslik: 'rapor.kalem' }, ozet: { baslik: 'rapor.kalem', adet: 'rapor.adet' },
  odeme: { baslik: 'rapor.odemeTuru', adet: 'patron.odeme.islem' },
  tur: { baslik: 'rapor.tur', adet: 'rapor.adisyonSayi' },
  urun: { baslik: 'rapor.urun', adet: 'rapor.adet' },
  kategori: { baslik: 'rapor.kategori', adet: 'rapor.adet' },
  saat: { baslik: 'rapor.saat', adet: 'rapor.adisyonSayi' },
  dilim: { baslik: 'rapor.gunDilimleri', adet: 'rapor.adisyonSayi' },
  platform: { baslik: 'rapor.sekme.platformlar', adet: 'rapor.karsilastir.siparisSayi' },
  kisi: { baslik: 'rapor.kisi', adet: 'rapor.adisyonSayi' },
};

/**
 * Dönem, kıyas dönemi ve fark yüzdesi: sunucunun hazır satırları, ekran hesap yapmaz. Dar kartta ve telefonda satır kartı
 * (dönem sağda, kıyas ve fark altta); tablo kendi kartında kayar
 */
function KiyasTablosu({ q, bolum, ad, suz, bos }: { q: KiyasSorgusu; bolum: KiyasBolumu; ad?: (r: KiyasSatiri) => ReactNode; suz?: (r: KiyasSatiri) => boolean; bos?: ReactNode }) {
  const { t, dil } = useDilim();
  const sizeName = useSizeName();
  const k = q.data;
  if (q.isPending) return <ListSkeleton rows={4} />;
  if (!k) return <ErrorState compact title={t('rapor.alinamadi')} error={q.error} onRetry={() => void q.refetch()} retrying={q.isFetching} />;
  const b = k.bolumler[bolum] ?? (bolum === 'ozet' ? k.bolumler.tur : undefined);
  const { baslik, adet } = KIYAS_BOLUMU[bolum];
  // Hiçbir dönemde olmayan sabit satır düşer (servis ücreti, kullanılmayan gün dilimi); ciro her zaman yazılır
  const satirlar = (b?.satirlar ?? []).filter((r) => (r.donem || r.kiyas || ['ciro', 'tutar', 'kayit', 'liste', 'kalem'].includes(r.key)) && (!suz || suz(r)));
  if (!b || !satirlar.length) return <>{bos ?? <EmptyState compact icon={<ReceiptText />} title={t('rapor.karsilastir.satirYok')} />}</>;
  const isim = (r: KiyasSatiri): ReactNode => {
    if (ad) return ad(r);
    if (bolum === 'kisi') return kisiAdi(r.ad);
    if (bolum === 'odeme') return hazirAd('odeme', r.ad);
    if (bolum === 'tur') return typeLabel(t, r.key);
    if (bolum === 'dilim') return partLabel(t, { key: r.key, label: r.key });
    if (k.rapor === 'adisyon' && r.key === 'liste') return t('rapor.karsilastir.adisyonlar');
    if (r.ertesi) return `${r.ad} · ${t('rapor.ertesiGun')}`;
    return r.ad || (KIYAS_ADI[r.key] ? t(KIYAS_ADI[r.key]!) : r.key);
  };
  const deger = (r: KiyasSatiri, v: number | null) => (v == null ? '—' : r.birim === 'para' ? `${v && bolum === 'dokum' && DUSULEN.includes(r.key) ? '−' : ''}${tl(v)}` : r.birim === 'sayi' ? sayi(v, dil) : dur(t, v));
  const kiyasDeger = (r: KiyasSatiri) => (r.kiyas == null ? t('rapor.karsilastir.veriYok') : deger(r, r.kiyas));
  const adetSozu = (n: number | null | undefined) => (adet && n != null ? t(adet, { sayi: sayi(n, dil) } as never) : null);
  const hucre = (ana: ReactNode, n: number | null | undefined, cls?: string) => (
    <>
      <span className={cls}>{ana}</span>
      {adetSozu(n) && <span className="block text-xs font-normal text-muted">{adetSozu(n)}</span>}
    </>
  );
  const karVar = satirlar.some((r) => r.kar);
  const kar = (r: KiyasSatiri) => (r.kar?.donem == null ? '—' : `${tl(r.kar.donem)}${r.kar.eksik ? '*' : ''}`);
  const karKiyas = (r: KiyasSatiri) => (r.kar?.kiyas == null ? null : `${t('rapor.karsilastir.kiyasDeger', { deger: tl(r.kar.kiyas) })} · ${farkYazisi(r.kar.yuzde, dil)}`);
  const karCol: Column<KiyasSatiri> = { key: 'kar', header: t('rapor.brutKar'), align: 'right', hideBelow: 'lg', className: 'whitespace-nowrap', cell: (r) => (
    <>
      {kar(r)}
      {karKiyas(r) && <span className="block text-xs text-muted">{karKiyas(r)}</span>}
    </>
  ) };
  // Ödeme türleri kartı bilgisayarda da dar: fark, kıyas tutarının altında (ayrı sütun kartın dışına kayardı)
  const dar = bolum === 'odeme';
  const columns: Column<KiyasSatiri>[] = [
    { key: 'ad', header: t(baslik), cell: (r) => (
      <>
        <span className="font-medium">{isim(r)}</span>
        {r.boy && <SizeTag>{sizeName(r.boy)}</SizeTag>}
      </>
    ) },
    { key: 'donem', header: rangeLabel(k.donem, dil), align: 'right', className: 'whitespace-nowrap', cell: (r) => hucre(deger(r, r.donem), r.donemAdet, 'font-semibold') },
    { key: 'kiyas', header: kiyasDonemi(k, dil), align: 'right', className: 'whitespace-nowrap', cell: (r) => (
      <>
        {hucre(kiyasDeger(r), dar ? null : r.kiyasAdet, 'text-ink-2')}
        {dar && r.yuzde != null && <span className="block text-xs">{farkYazisi(r.yuzde, dil)}</span>}
      </>
    ) },
    ...(dar ? [] : [{ key: 'fark', header: t('rapor.karsilastir.fark'), align: 'right', className: 'whitespace-nowrap', cell: (r) => farkYazisi(r.yuzde, dil) } satisfies Column<KiyasSatiri>]),
    ...(karVar ? [karCol] : []),
  ];
  const meta = (r: KiyasSatiri) => joinMeta([adetSozu(r.donemAdet), r.kiyas == null ? kiyasDeger(r) : t('rapor.karsilastir.kiyasDeger', { deger: kiyasDeger(r) }), r.yuzde != null && farkYazisi(r.yuzde, dil), r.kar && t('rapor.brutKarKisa', { tutar: kar(r) }), r.kar && karKiyas(r)]);
  const son = !suz && satirlar.length > 1 ? b.toplam : undefined;
  return (
    <div aria-busy={q.isPlaceholderData || undefined} className={cn(q.isPlaceholderData && 'opacity-60')}>
      <ReportTable
        caption={t('rapor.karsilastir.baslik')}
        rows={satirlar}
        rowKey={(r) => r.key}
        stackBelow={bolum === 'dokum' || bolum === 'tur' || bolum === 'odeme' ? 'xl' : undefined}
        columns={columns}
        phoneTitle={(r) => (
          <>
            {isim(r)}
            {r.boy && <SizeTag>{sizeName(r.boy)}</SizeTag>}
          </>
        )}
        phoneMeta={meta}
        phoneAside={(r) => deger(r, r.donem)}
        foot={son && { cells: { donem: hucre(deger(son, son.donem), son.donemAdet), kiyas: hucre(kiyasDeger(son), son.kiyasAdet), fark: farkYazisi(son.yuzde, dil) }, phoneMeta: meta(son), phoneAside: deger(son, son.donem) }}
      />
    </div>
  );
}

/** Kıyasın neyle yapıldığı, tek satır; veri yoksa ya da eksikse nedeni */
function KiyasNotu({ q }: { q: KiyasSorgusu }) {
  const { t, dil } = useDilim();
  return q.data ? (
    <p role="status" className="text-pretty text-[13px] text-muted">
      {kiyasNotu(t, dil, q.data)}
    </p>
  ) : null;
}

/** Ciro ve Ürünler dışındaki sekmelerde kıyas: raporun üstünde kendi kartı */
function KiyasKarti({ rapor, mod, range }: { rapor: KiyasRaporu; mod: KiyasModu; range: Range }) {
  const { t, dil } = useDilim();
  const q = useKiyas(rapor, mod, range);
  const bolum: KiyasBolumu = rapor === 'saatlik' ? 'saat' : rapor === 'platformlar' ? 'platform' : rapor === 'personel' ? 'kisi' : 'ozet';
  return (
    <Card flush title={t(rapor === 'saatlik' ? 'rapor.karsilastir.saatler' : 'rapor.karsilastir.baslik')} subtitle={q.data && kiyasNotu(t, dil, q.data)} className="mb-3 overflow-hidden">
      <KiyasTablosu q={q} bolum={bolum} />
    </Card>
  );
}

interface Summary {
  netSales: number;
  gross: number;
  discounts: number;
  complimentary: number;
  odenmez: number;
  zayi: number;
  voided: number;
  receipts: number;
  avgCheck: number;
  itemsSold: number;
  tips: number;
  /**
   * Yazarkasadan geçmeyen kart ve nakit, bahşiş hariç (shared/order-calc.ts `offDeviceTotals`). Uzakta dönemin bir
   * günü eski kasadan geldiyse yok: satır yazılmaz, ₺0 gösterilmez
   */
  offDevice?: OffDeviceTotals;
  days: number;
  /** Geçmiş ciro günü (AsilPOS öncesi): kaynak ve önceki programın Z numarası veri olarak gelir, ekranda yazılmaz (MK4-a) */
  byDay: { date: string; netSales: number; receipts: number; kaynak?: string; zText?: string | null }[];
  /** Dönemde geçmiş ciro günü varsa: kaynak, gün sayısı, ilk ve son gün (sayfanın notu) */
  history?: HistorySpan;
  payments: { name: string; amount: number; count: number; share: number }[];
  types: { type: string; orders: number; amount: number }[];
  online: { orders: number; amount: number };
  /** Uzakta kıyas dönemi saklanmıyorsa (400 günden eski) `unavailable`; rakamlar null */
  previous: { netSales: number | null; receipts: number | null; change: number | null; label: string; range?: { from: string; to: string }; unavailable?: boolean };
  /** Uzakta: dönemin bir kısmı saklanmıyor, en eski gün */
  availableFrom?: string;
  asOf: number;
  waterfall: { list: number; complimentary: number; discounts: number; service: number; revenue: number; kdv: number; netExKdv: number };
  kdv: { rate: number; code?: string; exempt?: true; gross: number; base: number; kdv: number }[];
  reconciliation: { paidClosed: number; difference: number; paidOpen: number };
  perGuest: number | null;
}

/** Sunucunun iade iptaline yazdığı neden ("İade: " + nedeni; server/services/orders.ts `REFUND_VOID`, veri) ekran dilinde */
const REFUND_VOID = 'İade: ';
const reasonLabel = (t: Ceviri, reason: string | null) => (reason?.startsWith(REFUND_VOID) ? t('rapor.iadeNedeni', { neden: nedenAdi(reason.slice(REFUND_VOID.length)) }) : reason && nedenAdi(reason));
/** Sunucunun kişi yerine yazdığı söz ("Bilinmiyor", "Atanmamış", "Personel") ekranın dilinde; kişinin adı olduğu gibi */
const kisiAdi = (ad: string) => kisiYazisi(etkinDil(), ad);
/** Kategorisiz satışların satırı ("Diğer"): aynı adla kategori açılmadıysa sunucunun sözüdür */
const kategoriAdi = (d: ProductsData, ad: string) => (ad === tr['rapor.sabit.diger'] && !d.products.some((p) => p.category === ad) ? cevir(etkinDil(), 'rapor.sabit.diger') : ad);

interface HistorySpan {
  kaynak: string;
  days: number;
  from: string;
  to: string;
  /** İndirimi bilinmeyen (yalnız gün toplamı olan) gün sayısı */
  indirimBilinmiyor?: number;
}
/**
 * Günlük grafikte günün ipucu: geçmiş ciro günü sıradan gün gibi görünür; en çok sade "AsilPOS öncesi" ibaresi, yalnız
 * gün ayrıntısında. Kaynağın adı ve önceki programın Z numarası (eski kasanın ittiği "ModPOS" dahil) yazılmaz
 */
const dayTitle = (t: Ceviri, dil: Dil, d: Summary['byDay'][number]) => (d.kaynak ? `${kisaGun(d.date, dil)} · ${t('rapor.gecmisGun')}` : undefined);

/**
 * Rapor sorgusu: dönem değişince önceki dönemin rakamları yeni gelene dek yerinde (soluk) kalır; sayfa spinner'a
 * dönüp yeniden yerleşmez
 */
function useReport<T>(key: unknown[], path: string) {
  return useQuery({ queryKey: ['reports', ...key], queryFn: () => get<T>(path), placeholderData: keepPreviousData });
}

/**
 * Raporun üç durumu tek yerde: ilk yüklemede sayfanın biçiminde iskelet; alınamadıysa sıfır ya da "satış yok"
 * gösterilmez (yanlış rakam gibi okunur), neden ve yeniden dene; arka plan yenilemesi düşerse rakamlar kalır, saati
 * söylenir. Dönem değişirken eski rakamlar soluk ve `aria-busy`
 */
const availableFrom = (d: unknown) => {
  const v = d && typeof d === 'object' ? (d as { availableFrom?: unknown }).availableFrom : undefined;
  return typeof v === 'string' ? v : null;
};

function ReportBody<T>({ q, skeleton, children }: { q: UseQueryResult<T>; skeleton: ReactNode; children: (data: T) => ReactNode }) {
  const { t, dil } = useDilim();
  const slow = useDelayed(q.isPlaceholderData, 150);
  if (q.isPending) return <>{skeleton}</>;
  if (q.data === undefined) return <ErrorState className={CARD} title={t('rapor.alinamadi')} error={q.error} onRetry={() => void q.refetch()} retrying={q.isFetching} />;
  return (
    <div aria-busy={q.isPlaceholderData || undefined} className={cn('transition-opacity duration-150 motion-reduce:transition-none', slow && 'opacity-60')}>
      {q.isError && (
        <Notice tone="warn" role="status" className="mb-3 text-[13px]">
          {t('rapor.yenilenemedi', { saat: fmtTime(q.dataUpdatedAt) })}
        </Notice>
      )}
      {/* Uzakta: dönemin bir kısmı 400 günlük saklama sınırının dışında (api/uzaktan.ts `availableFrom`) */}
      {availableFrom(q.data) && (
        <Notice tone="info" role="status" className="mb-3 text-[13px]">
          {t('rapor.uzaktaYalniz', { gun: kisaGun(availableFrom(q.data)!, dil), yil: availableFrom(q.data)!.slice(0, 4) })}
        </Notice>
      )}
      {children(q.data)}
    </div>
  );
}

/** Kart biçiminde iskelet (başlık şeridi ve satırlar) */
function CardSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <div className={cn(CARD, 'overflow-hidden')}>
      <div className="px-4 pt-4 sm:px-5">
        <Skeleton className="h-4 w-48" />
      </div>
      <ListSkeleton rows={rows} />
    </div>
  );
}

/** KPI şeridi ve grafik kartı biçiminde iskelet (Saatlik, Hazırlama) */
const stripSkeleton = (count: number) => (
  <div className="space-y-4">
    <KpiStripSkeleton count={count} />
    <Skeleton className="h-[290px] rounded-[var(--r-card)]" />
  </div>
);

function SummaryReport({ range, today, kiyas, onOpen }: { range: Range; today: string; kiyas: KiyasModu | null; onOpen: (key: ReportKey, sub?: { product?: ProductView; loss?: LossKind }) => void }) {
  const { t, dil } = useDilim();
  const single = range.from === range.to;
  const q = useReport<Summary>(['summary', range], `/reports/summary?${qs(range)}`);
  const kq = useKiyas('ciro', kiyas, range);
  const hourly = useQuery({ queryKey: ['reports', 'hourly', range], queryFn: () => get<HourlyData>(`/reports/hourly?${qs(range)}`), enabled: single, placeholderData: keepPreviousData });
  const noSales = emptyTitle(t, range, today, 'rapor.ne.satis');
  // Site bağı olmayan kasada (DS-2, Ş-E9) Online karosu yok; dönemde online sipariş varsa (bağ sonradan kalktı) kalır
  const site = !!useBoot().integrations.laffogatoUrl;
  const skeleton = (
    <div className="space-y-4">
      <KpiStripSkeleton count={site ? 5 : 4} />
      <div role="status" aria-label={t('rapor.yukleniyor')} className="grid gap-4 lg:grid-cols-[1.6fr_1fr]">
        <Skeleton className="h-[290px] rounded-[var(--r-card)]" />
        <Skeleton className="h-[290px] rounded-[var(--r-card)]" />
      </div>
    </div>
  );
  return (
    <ReportBody q={q} skeleton={skeleton}>
      {(s) => {
        const prev = previousShort(s.previous.label, s.previous.range, dil);
        const compared = t('rapor.kiyas', { ne: previousLabel(s.previous.label, dil) });
        // Etiket en çok 18, referans en çok 30 karakter; ayrıntı döküm kartlarında ve tıklanınca açılan raporda. Kart ikonsuz
        // (Keel): rakam, etiket, köşede değişim hapı; ciro koyu kart
        // İndirimi bilinmeyen geçmiş günde (yalnız gün toplamı var) dönemin bütün günleri öyleyse ₺0 değil sessiz "—" yazılır;
        // açıklama notu yok (MK4-a)
        const unknownDisc = s.history?.indirimBilinmiyor ?? 0;
        const discValue: number | string = unknownDisc && unknownDisc === s.days && !s.waterfall.discounts ? '—' : -s.waterfall.discounts;
        // Tek gün geçmiş ciro günüyse saat kırılımı yok: "satış yok" diyen boş saatlik grafik yerine günün toplamı
        const byHour = single && !(s.history && hourly.data?.total === 0);
        // Karşılaştır açıkken şeridin farkı ve referansı seçilen kıyastan: aynı sayfada iki ayrı yüzde yazmaz
        const secili = (key: string): Pick<KpiCell, 'delta' | 'reference'> => {
          const r = kq.data?.bolumler.ozet?.satirlar.find((x) => x.key === key);
          if (!kq.data || !r) return { delta: null, reference: kq.isError ? '—' : '…' };
          return { delta: deltaOf(r.yuzde, dil), reference: r.kiyas == null ? t('rapor.karsilastir.donemYok') : t('rapor.oncekiDeger', { ne: kiyasDonemi(kq.data, dil), deger: r.birim === 'para' ? tlShort(r.kiyas) : sayi(r.kiyas, dil) }) };
        };
        const cells: KpiCell[] = [
          {
            key: 'ciro',
            label: t('rapor.ciroKdvDahil'),
            // Ekranın kahraman rakamı: şeridin tek koyu kartı (Keel'in ters kartı)
            inverse: true,
            value: <KpiAmount value={s.netSales} />,
            delta: deltaOf(s.previous.change, dil),
            // Kıyas döneminde satış yoksa yüzde hesaplanamaz: "veri yok" değil, o dönem satış yoktu
            reference: <span title={compared}>{s.previous.unavailable ? t('rapor.kiyasYokUzakta') : s.previous.change == null ? t('rapor.oncekiSatisYoktu', { ne: prev }) : t('rapor.oncekiDeger', { ne: prev, deger: tlShort(s.previous.netSales ?? 0) })}</span>,
            ...(kiyas ? secili('ciro') : {}),
          },
          {
            key: 'adisyon',
            label: t('rapor.adisyon'),
            value: <KpiCount value={s.receipts} />,
            delta: deltaOf(s.previous.receipts == null ? null : farkYuzde(s.receipts, s.previous.receipts), dil),
            reference: (
              <>
                <span className="block" title={compared}>
                  {s.previous.unavailable ? t('rapor.kiyasYok') : s.previous.receipts ? t('rapor.oncekiDeger', { ne: prev, deger: sayi(s.previous.receipts, dil) }) : t('rapor.oncekiAdisyonYoktu', { ne: prev })}
                </span>
                {s.receipts > 0 && <span className="block">{joinMeta([t('rapor.ortalama', { tutar: tlShort(s.avgCheck) }), s.perGuest != null && t('rapor.kisiBasi', { tutar: tlShort(s.perGuest) })])}</span>}
              </>
            ),
            ...(kiyas ? secili('adisyon') : {}),
            // Uzakta adisyon listesi yok: karo dokunulmaz
            onClick: () => onOpen('adisyon'),
          },
          {
            key: 'urun',
            label: t('rapor.satilanUrun'),
            value: <KpiCount value={s.itemsSold} />,
            reference: s.days > 1 ? t('rapor.isGunu', { sayi: s.days }) : s.days === 1 ? t('rapor.tekIsGunu') : t('rapor.gunAcilmadi'),
            onClick: () => onOpen('urunler', { product: 'urun' }),
          },
          // Değer indirim ve bütün ciro dışı kalemler (ikram, ödenmez, zayi): referans hepsini söyler, sıfır olan düşer
          {
            key: 'indirim',
            label: t('patron.indirimIkram'),
            value: <KpiAmount value={s.discounts + s.complimentary} />,
            reference: s.discounts + s.complimentary + s.voided ? lossParts(s, tlShort, dil) : t('rapor.indirimIkramYok'),
            onClick: () => onOpen('kayip', { loss: s.complimentary > s.discounts ? 'ikram' : 'indirim' }),
          },
          ...(site || s.online.orders
            ? [
                {
                  key: 'online',
                  label: t('rapor.online'),
                  value: <KpiAmount value={s.online.amount} />,
                  reference: s.online.orders ? t('rapor.onlineDetay', { sayi: sayi(s.online.orders, dil) }) : t('rapor.siteSiparisYok'),
                },
              ]
            : []),
        ];
        return (
          <div className="space-y-4">
            <KpiStrip cells={cells} />
            {kiyas && <KiyasNotu q={kq} />}
            <div className="grid gap-4 lg:grid-cols-[1.6fr_1fr]">
              <Card flush title={byHour ? t('rapor.saatlikCiro') : t('rapor.gunlukCiro')}>
                <div className="p-4 sm:px-5">
                  {!byHour ? (
                    <ColumnChart data={s.byDay.map((d) => ({ label: kisaGun(d.date, dil), title: dayTitle(t, dil, d), value: d.netSales }))} format={tl} seriesLabel={t('rapor.ciro')} ariaLabel={t('rapor.gunlukCiro')} emptyLabel={noSales} />
                  ) : hourly.isPending ? (
                    <Skeleton className="h-[220px] rounded-[var(--r-tile)]" />
                  ) : hourly.data ? (
                    <ColumnChart data={hourColumns(hourly.data.hours, dil)} format={tl} seriesLabel={t('rapor.ciro')} ariaLabel={t('rapor.saatlikCiro')} emptyLabel={noSales} />
                  ) : (
                    <ErrorState compact title={t('rapor.saatlikAlinamadi')} error={hourly.error} onRetry={() => void hourly.refetch()} retrying={hourly.isFetching} />
                  )}
                </div>
              </Card>
              <Card flush title={t('patron.odeme.baslik')} className={cn(kiyas && 'overflow-hidden')}>
                {kiyas && <KiyasTablosu q={kq} bolum="odeme" />}
                <div className={cn('p-4 sm:px-5', kiyas && !s.tips && !s.offDevice && 'hidden')}>
                  {kiyas ? null : s.payments.length ? (
                    <BarList items={s.payments.map((p) => ({ key: p.name, label: hazirAd('odeme', p.name), value: p.amount, sub: joinMeta([yuzde(p.share, dil), p.count > 0 && t('patron.odeme.islem', { sayi: p.count })]), color: PAY_COLOR[payKind(p)] }))} format={tl} />
                  ) : (
                    <EmptyState compact icon={<CreditCard />} title={emptyTitle(t, range, today, 'rapor.ne.odeme')}>
                      {t('rapor.odemeBosIpucu')}
                    </EmptyState>
                  )}
                  {s.tips > 0 && <p className="mt-3 text-xs text-muted">{t('rapor.bahsis', { tutar: tl(s.tips) })}</p>}
                  {/* Mali fişi yazarkasada kesilmeyen kart ve nakit (X ve Z'deki satırın dönem toplamı) */}
                  {s.offDevice && s.payments.length > 0 && (
                    <p className={cn('text-pretty text-xs text-muted', s.tips > 0 ? 'mt-1.5' : 'mt-3')}>
                      {parcala(t('rapor.yazarkasaDisi'), { kart: <span className="tabular font-medium text-ink-2">{tl(s.offDevice.card)}</span>, nakit: <span className="tabular font-medium text-ink-2">{tl(s.offDevice.cash)}</span> })}
                    </p>
                  )}
                </div>
              </Card>
            </div>
            <div className="grid gap-4 lg:grid-cols-2">
              <Card flush title={t('rapor.dokum.baslik')} subtitle={t('rapor.dokum.alt')} className={cn(kiyas && 'overflow-hidden')}>
                {/* Gelir tablosu gibi: düşülen kalem (ikram, indirim, KDV) ikincil tonda, ara toplam ve sonuç açık gri
                    şeritte ve kalın; iptal yalnız bilgi, en altta soluk. Rakamlar aynı, yalnız görünüm */}
                {kiyas ? (
                  <KiyasTablosu q={kq} bolum="dokum" />
                ) : (
                  <dl className="divide-y divide-[var(--admin-divider)] pb-1.5 text-sm">
                    {(
                      [
                        [t('rapor.dokum.liste'), s.waterfall.list, 'base'],
                        [s.odenmez || s.zayi ? t('rapor.dokum.ciroDisi') : t('rapor.dokum.ikram'), -s.waterfall.complimentary, 'minus'],
                        [t('rapor.dokum.indirim'), discValue, 'minus'],
                        ...(s.waterfall.service ? [[t('rapor.dokum.servis'), s.waterfall.service, 'base'] as const] : []),
                        [t('rapor.ciroKdvDahil'), s.waterfall.revenue, 'total'],
                        [t('rapor.kdv'), -s.waterfall.kdv, 'minus'],
                        [t('rapor.dokum.net'), s.waterfall.netExKdv, 'total'],
                      ] as const
                    ).map(([label, v, kind]) => (
                      <div
                        key={label}
                        className={cn(
                          'flex items-baseline justify-between gap-3 px-4 py-2.5 sm:px-5',
                          kind === 'total' && 'bg-[var(--admin-surface-2)] font-semibold text-[var(--admin-text)]',
                          kind === 'minus' && 'text-[var(--admin-text-soft)]',
                        )}
                      >
                        <dt>{label}</dt>
                        {/* Sıfır eksi işaretsiz (-0 da sıfırdır); düşülen tutar matematik eksisiyle */}
                        <dd className={cn('tabular whitespace-nowrap', kind === 'total' && 'text-[15px]')}>{typeof v === 'string' ? v : v === 0 ? tl(0) : v < 0 ? `−${tl(-v)}` : tl(v)}</dd>
                      </div>
                    ))}
                    <div className="flex items-baseline justify-between gap-3 px-4 py-2.5 text-muted sm:px-5">
                      <dt>{t('rapor.dokum.iptal')}</dt>
                      <dd className="tabular whitespace-nowrap">{tl(s.voided)}</dd>
                    </div>
                  </dl>
                )}
              </Card>
              <div className="space-y-4">
                <Card flush title={t('rapor.satisTurleri')} className={cn(kiyas && 'overflow-hidden')}>
                  {kiyas ? (
                    <KiyasTablosu q={kq} bolum="tur" />
                  ) : (
                    <div className="p-4 sm:px-5">
                      {s.types.length ? (
                        <BarList items={s.types.map((y) => ({ key: y.type, label: typeLabel(t, y.type), value: y.amount, sub: t('rapor.adisyonSayi', { sayi: y.orders }) }))} format={tl} />
                      ) : s.history ? (
                        // Yalnız gün toplamı olan geçmiş günlerin satış türü bilinmez: "satış yok" denmez, sessiz tire
                        <Dash />
                      ) : (
                        <EmptyState compact icon={<ShoppingBag />} title={noSales} />
                      )}
                    </div>
                  )}
                </Card>
                <Card flush title={t('rapor.kdvOran')} subtitle={t('rapor.kdvOranAlt')} className="overflow-hidden">
                  {s.kdv.length === 0 ? (
                    <EmptyState compact icon={<ReceiptText />} title={noSales} />
                  ) : (
                    <ReportTable
                      caption={t('rapor.kdvOran')}
                      rows={s.kdv}
                      rowKey={(k) => vergiAnahtari(k)}
                      stackBelow="xl"
                      columns={[
                        { key: 'oran', header: t('rapor.oran'), cell: (k) => <span className="font-medium">{vergiEtiketi(k)}</span> },
                        { key: 'matrah', header: t('rapor.matrah'), align: 'right', className: 'whitespace-nowrap', cell: (k) => <span className="text-ink-2">{tlKesin(k.base)}</span> },
                        { key: 'kdv', header: t('rapor.kdv'), align: 'right', className: 'whitespace-nowrap', cell: (k) => <span className="text-ink-2">{tlKesin(k.kdv)}</span> },
                        { key: 'ciro', header: t('rapor.ciro'), align: 'right', className: 'whitespace-nowrap', cell: (k) => <span className="font-medium">{tl(k.gross)}</span> },
                      ]}
                      phoneTitle={(k) => vergiEtiketi(k)}
                      phoneMeta={(k) => t('rapor.matrahKdv', { matrah: tlKesin(k.base), kdv: tlKesin(k.kdv) })}
                      phoneAside={(k) => tl(k.gross)}
                    />
                  )}
                  {/* Satışsız günde "mutabık (₺0,00)" yazılmaz; ödeme ya da fark varsa her zaman */}
                  {(s.receipts > 0 || s.reconciliation.difference !== 0 || s.reconciliation.paidOpen > 0) && (
                    <Notice tone={s.reconciliation.difference === 0 ? 'success' : 'danger'} className="mx-4 mb-4 mt-3 text-[13px] sm:mx-5">
                      {s.reconciliation.difference === 0
                        ? t('rapor.mutabik', { tutar: tl(s.reconciliation.paidClosed) })
                        : t('rapor.farkVar', { odeme: tl(s.reconciliation.paidClosed), ciro: tl(s.waterfall.revenue), fark: tl(s.reconciliation.difference) })}
                      {s.reconciliation.paidOpen > 0 && t('rapor.acikAlinan', { tutar: tl(s.reconciliation.paidOpen) })}
                    </Notice>
                  )}
                </Card>
              </div>
            </div>
            <p className="text-xs text-muted">
              {t('rapor.itibariyla', { zaman: tarihSaat(s.asOf, dil) })}
            </p>
          </div>
        );
      }}
    </ReportBody>
  );
}

interface ProductsData {
  total: number;
  /** Ürüne ait olmayan servis ücreti; ürün cirosu + servis = toplam ciro */
  service: number;
  products: { key: string; name: string; size: string; category: string; qty: number; revenue: number; share: number; avgPrice: number; complimentary: number; voided: number; cost: number | null; margin: number | null; costPartial?: boolean }[];
  categories: { name: string; qty: number; revenue: number; share: number }[];
  /** Maliyetlerin son çekimi; yalnız maliyet yetkisine gelir */
  costsAt?: number | null;
  /**
   * AsilPOS öncesi dönemin ürün listesi: indirim öncesi tutarlar, ürün cirosuna eklenmez (shared/gecmis.ts
   * `historyProductsBlock`, kasa ve Uzaktan aynı). Ay ay listeler varsa aralığın tamamen kapsadığı aylar satırlarıyla
   * (`aylar`), ayın bir kısmını kesen aralıkta o ay için not (`eksik`); yoksa dönem listenin bütün günlerini kapsıyorsa
   * satırlarıyla (`covered`), yalnız bir kısmını kapsıyorsa yalnız dönemi (liste günlere bölünemez)
   */
  history?: HistoryProductsBlock;
}
type ProductRow = ProductsData['products'][number];

/** Ayın adı; bugünün yılında değilse yılıyla ("Kasım", "Aralık 2025") */
function monthLabel(ay: string, dil: Dil) {
  return ay.slice(0, 4) === currentBusinessDate(null).slice(0, 4) ? ayAdi(`${ay}-01`, dil) : `${ayAdi(`${ay}-01`, dil)} ${ay.slice(0, 4)}`;
}
/** "Ekim", "Ekim ve Kasım", "Eylül, Ekim ve Kasım" */
function listJoin(t: Ceviri, items: string[]) {
  return items.length < 2 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')}${t('rapor.ve')}${items.at(-1)}`;
}
/**
 * AsilPOS öncesi günlerin ürün listesi (indirim öncesi), AsilPOS ürünlerinden ayrı kart. Kaynağın adı yazılmaz (MK4-a);
 * dönemi tam kapsamayan aralıkta kart çizilmez (kısmi rakam gösterilmez, ipucu da yazılmaz). Dönemde AsilPOS satışı yoksa
 * (`alone`) boş "satış yok" yerine sessiz "—" (liste yok denmez: aralık ayı tam kapsayınca çıkar)
 */
function HistoryProducts({ h, alone = false }: { h: HistoryProductsBlock; alone?: boolean }) {
  const { t, dil } = useDilim();
  const sizeName = useSizeName();
  // Yalnız geçmiş aralıkta liste kısmi kapsamdan çizilmez; "yok" denmez (liste ayın tamamı seçilince çıkar): sessiz "—"
  if (!h.covered)
    return alone ? (
      <Card title={t('rapor.urunSatislari')}>
        <p className="py-4 text-center">
          <Dash />
        </p>
      </Card>
    ) : null;
  // Ay ay listede hangi aylar (ayın yalnız bir kısmını kapsayan ay da kendi aralığıyla kartın alt başlığında)
  const months = h.aylar ? listJoin(t, h.aylar.map((m) => monthLabel(m.ay, dil))) : null;
  return (
    <Card flush title={t('rapor.gecmis.baslik')} subtitle={joinMeta([months, rangeLabel(h, dil), t('rapor.urunSayi', { sayi: sayi(h.rows.length, dil) }), t('rapor.adet', { sayi: sayi(h.qty, dil) }), tl(h.amount)])} className="overflow-hidden">
      <ReportTable
        caption={t('rapor.gecmis.liste')}
        rows={h.rows}
        rowKey={(r) => `${r.name}|${r.size}`}
        columns={[
          {
            key: 'urun',
            header: t('rapor.urun'),
            cell: (r) => (
              <>
                <span className="font-medium">{r.name}</span>
                {r.size && <SizeTag>{sizeName(r.size)}</SizeTag>}
              </>
            ),
          },
          { key: 'adet', header: t('rapor.adetBaslik'), align: 'right', cell: (r) => sayi(r.qty, dil) },
          { key: 'tutar', header: t('rapor.tutar'), align: 'right', className: 'whitespace-nowrap', cell: (r) => <span className="font-semibold">{tl(r.amount)}</span> },
        ]}
        phoneTitle={(r) => (
          <>
            {r.name}
            {r.size && <SizeTag>{sizeName(r.size)}</SizeTag>}
          </>
        )}
        phoneMeta={(r) => t('rapor.adet', { sayi: sayi(r.qty, dil) })}
        phoneAside={(r) => tl(r.amount)}
      />
      <p className="border-t border-[var(--admin-divider)] px-4 py-3 text-xs text-muted sm:px-5">{t('rapor.gecmis.not')}</p>
    </Card>
  );
}

/**
 * Ürünler: görünüm, arama ve CSV tek araç çubuğunda (kartın üstünde); kart yalnız tablo. Sıra numarası ürünün dönemdeki
 * ciro sırası (aramada da değişmez), çubuk dönemin en çok satanına göre
 */
function ProductsReport({
  range,
  today,
  kiyas,
  view,
  onView,
  onExport,
  exporting,
}: {
  range: Range;
  today: string;
  kiyas: KiyasModu | null;
  view: ProductView;
  onView: (v: ProductView) => void;
  /** CSV yok (uzaktan görünüm) */
  onExport?: () => void;
  exporting: boolean;
}) {
  const { t, dil } = useDilim();
  const can = useCan();
  const withCost = can('rapor.maliyet');
  const sizeName = useSizeName();
  const [q, setQ] = useState('');
  const data = useReport<ProductsData>(['products', range], `/reports/products?${qs(range)}`);
  const kq = useKiyas('urunler', kiyas, range);
  const hasRows = !!data.data?.products.length || (!!kiyas && !!kq.data?.bolumler.urun?.satirlar.length);
  const needle = q.trim().toLocaleLowerCase('tr-TR');
  const rows = useMemo(() => (data.data?.products ?? []).filter((p) => p.name.toLocaleLowerCase('tr-TR').includes(needle)), [data.data, needle]);
  const noSales = (
    <EmptyState compact icon={<Package />} title={emptyTitle(t, range, today, 'rapor.ne.satis')}>
      {emptyHint(t, range, today, t('rapor.acikKapaninca'))}
    </EmptyState>
  );
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Segmented label={t('rapor.gorunum')} value={view} onChange={onView} options={[{ value: 'urun', label: t('rapor.urun') }, { value: 'kategori', label: t('rapor.kategori') }]} />
        {view === 'urun' && hasRows && (
          <>
            {/* Ortak arama alanı: dokunmatikte 44 px, fareyle 36; temizle düğmesi ve Escape. Telefonda kendi satırında */}
            <SearchInput dense value={q} onChange={setQ} label={t('rapor.urunAra')} placeholder={t('rapor.urunAra')} wrapperClassName="order-last basis-full sm:order-none sm:max-w-xs sm:flex-1 sm:basis-auto" />
            {onExport && (
              <Button size="sm" icon={<Download className="size-4" />} loading={exporting} onClick={onExport} className="ml-auto">
                CSV
              </Button>
            )}
          </>
        )}
      </div>
      <ReportBody q={data} skeleton={view === 'urun' ? <TableSkeleton /> : <CardSkeleton />}>
        {(d) => {
          if (kiyas)
            return (
              <Card flush title={t(view === 'kategori' ? 'rapor.kategoriPaylari' : 'rapor.urunSatislari')} subtitle={kq.data && kiyasNotu(t, dil, kq.data)} className="overflow-hidden">
                {view === 'kategori' ? (
                  <KiyasTablosu q={kq} bolum="kategori" ad={(r) => kategoriAdi(d, r.ad)} />
                ) : (
                  <KiyasTablosu
                    q={kq}
                    bolum="urun"
                    suz={needle ? (r) => r.ad.toLocaleLowerCase('tr-TR').includes(needle) : undefined}
                    bos={needle ? <EmptyState compact icon={<SearchX />} title={t('rapor.aramaYok', { ara: q.trim() })} /> : undefined}
                  />
                )}
                {withCost && view === 'urun' && hasRows && <p className="border-t border-[var(--admin-divider)] px-4 py-3 text-xs text-muted sm:px-5">{t('rapor.brutKarNot')}</p>}
              </Card>
            );
          if (view === 'kategori')
            return (
              <Card flush title={t('rapor.kategoriPaylari')} subtitle={d.categories.length ? t('rapor.toplamTutar', { tutar: tl(d.total) }) : undefined}>
                <div className="p-4 sm:px-5">
                  {d.categories.length ? (
                    <BarList items={d.categories.map((c) => ({ key: c.name, label: kategoriAdi(d, c.name), value: c.revenue, sub: `${yuzde(c.share, dil)} · ${t('rapor.adet', { sayi: c.qty })}` }))} format={tl} />
                  ) : (
                    noSales
                  )}
                </div>
              </Card>
            );
          const rank = new Map(d.products.map((p, i) => [p.key, i + 1]));
          const top = Math.max(1, ...d.products.map((p) => p.revenue));
          const stale = withCost ? staleCostsText(d.costsAt, Date.now(), dil) : null;
          const costCol: Column<ProductRow> = {
            key: 'kar',
            header: t('rapor.brutKar'),
            align: 'right',
            hideBelow: 'lg',
            className: 'whitespace-nowrap',
            // Sözcük rakamın yerine yazılmaz: maliyeti olmayan ya da hiç satılmayan (hepsi ikram) üründe —
            // Bir ekin (şurup, shot, süt) maliyeti bilinmiyorsa kâr o ek 0 sayılarak hesaplanır: işaretli
            cell: (p) =>
              p.margin == null || !p.qty ? (
                <span className="text-muted" title={p.margin == null ? t('rapor.receteYok') : undefined}>—</span>
              ) : p.costPartial ? (
                <span title={t('rapor.ekMaliyetYok')}>{tl(p.margin)}*</span>
              ) : (
                tl(p.margin)
              ),
          };
          const columns: Column<ProductRow>[] = [
            { key: 'sira', header: '#', width: '3rem', cell: (p) => <span className="text-muted">{rank.get(p.key)}</span> },
            {
              key: 'urun',
              header: t('rapor.urun'),
              cell: (p) => {
                const extra = joinMeta([p.complimentary > 0 && t('rapor.ikramSayi', { sayi: p.complimentary }), p.voided > 0 && t('rapor.iptalSayi', { sayi: p.voided })]);
                return (
                  <>
                    <span className="font-medium">{p.name}</span>
                    <SizeTag>{sizeName(p.size)}</SizeTag>
                    {extra && <span className="block text-xs text-muted">{extra}</span>}
                  </>
                );
              },
            },
            { key: 'kategori', header: t('rapor.kategori'), hideBelow: 'lg', cell: (p) => <span className="text-muted">{p.category || '—'}</span> },
            { key: 'adet', header: t('rapor.adetBaslik'), align: 'right', cell: (p) => sayi(p.qty, dil) },
            {
              key: 'ciro',
              header: t('rapor.ciro'),
              width: '26%',
              cell: (p) => (
                <div className="flex items-center gap-3">
                  <div aria-hidden="true" className="h-2 min-w-10 flex-1 rounded-[var(--r-track)]" style={{ background: 'var(--chart-track)' }}>
                    <div className="h-2 rounded-[var(--r-track)]" style={{ width: `${p.revenue > 0 ? Math.max(1, (p.revenue / top) * 100) : 0}%`, background: 'var(--chart-hi)' }} />
                  </div>
                  <span className="min-w-24 shrink-0 text-right font-semibold whitespace-nowrap">{tl(p.revenue)}</span>
                </div>
              ),
            },
            { key: 'pay', header: t('rapor.pay'), align: 'right', hideBelow: 'lg', cell: (p) => <span className="text-muted">{yuzde(p.share, dil)}</span> },
            { key: 'ort', header: t('rapor.ortFiyat'), align: 'right', hideBelow: 'xl', className: 'whitespace-nowrap', cell: (p) => (p.qty ? tl(p.avgPrice) : <Dash />) },
            ...(withCost ? [costCol] : []),
          ];
          // Dönem yalnız AsilPOS öncesi günlerse AsilPOS'un boş kartı "satış yok" demez: yalnız geçmişin listesi
          if (!d.products.length && d.history) return <HistoryProducts h={d.history} alone />;
          return (
            <div className="space-y-3">
              <Card flush title={t('rapor.urunSatislari')} subtitle={d.products.length ? joinMeta([t('rapor.toplamTutar', { tutar: tl(d.total) }), d.service > 0 && t('rapor.servisAyri', { tutar: tl(d.service) })]) : undefined} className="overflow-hidden">
                {rows.length === 0 ? (
                  needle && d.products.length ? (
                    <EmptyState
                      compact
                      icon={<SearchX />}
                      title={t('rapor.aramaYok', { ara: q.trim() })}
                      action={
                        <Button size="sm" onClick={() => setQ('')}>
                          {t('rapor.aramayiTemizle')}
                        </Button>
                      }
                    />
                  ) : (
                    noSales
                  )
                ) : (
                  <ReportTable
                    caption={t('rapor.urunSatislari')}
                    rows={rows}
                    rowKey={(p) => p.key}
                    columns={columns}
                    phoneTitle={(p) => (
                      <>
                        {p.name}
                        <SizeTag>{sizeName(p.size)}</SizeTag>
                      </>
                    )}
                    phoneMeta={(p) =>
                      joinMeta([
                        t('rapor.adet', { sayi: sayi(p.qty, dil) }),
                        p.category,
                        yuzde(p.share, dil),
                        p.complimentary > 0 && t('rapor.ikramSayi', { sayi: p.complimentary }),
                        p.voided > 0 && t('rapor.iptalSayi', { sayi: p.voided }),
                        // Tablonun Brüt kâr sütunu ve alttaki açıklamayla aynı: maliyeti girilmemiş üründe —
                        withCost && p.qty > 0 && t('rapor.brutKarKisa', { tutar: p.margin == null ? '—' : tl(p.margin) }),
                      ])
                    }
                    phoneAside={(p) => tl(p.revenue)}
                  />
                )}
                {withCost && rows.length > 0 && (
                  <p className="border-t border-[var(--admin-divider)] px-4 py-3 text-xs text-muted sm:px-5">
                    {t('rapor.brutKarNot')}
                    {stale && <span className="block font-medium text-[var(--admin-warning)]">{stale}</span>}
                  </p>
                )}
              </Card>
              {d.history && <HistoryProducts h={d.history} />}
            </div>
          );
        }}
      </ReportBody>
    </div>
  );
}

/**
 * Saat satırı: iş günü sırasıyla (05:00 ilk). Tek günde gün 24 saati aştıysa ertesi günün saatleri sonda (`nextDay`);
 * adisyon, Adisyon kutusuyla aynı ölçütle (₺0 adisyon sayılmaz)
 */
interface HourRow {
  hour: number;
  /** İş gününün 05:00'inden geçen saat */
  offset: number;
  nextDay: boolean;
  revenue: number;
  orders: number;
}

/** Saatlik grafik: sunucunun sırasıyla, ertesi günün saati ipucunda belirtilir */
const hourColumns = (rows: HourRow[], dil: Dil) => rows.map((h) => ({ label: String(h.hour).padStart(2, '0'), title: hourTitle(h.hour, h.nextDay, dil), value: h.revenue }));

interface HourlyData {
  total: number;
  days: number;
  hours: HourRow[];
  parts: { key: string; label: string; revenue: number; orders: number; share: number }[];
  busiest: HourRow | null;
  quietest: HourRow | null;
  peaks: HourRow[];
  /** Haftanın günü (1 pazartesi) × saat, o günün ortalama cirosu */
  week: { weekday: number; days: number; hours: number[] }[];
}

const hh = (n: number) => `${String(n).padStart(2, '0')}:00`;

/** Gün diliminin adı (sunucunun `parts` anahtarı) ekran dilinde; bilinmeyen dilim sunucunun adıyla */
const PART_KEYS = ['sabah', 'ogle', 'aksam', 'gece'] as const;
const partLabel = (t: Ceviri, p: { key: string; label: string }) => ((PART_KEYS as readonly string[]).includes(p.key) ? t(`rapor.dilim.${p.key as (typeof PART_KEYS)[number]}`) : p.label);

function HourlyReport({ range, today, onExport, exporting }: { range: Range; today: string; onExport?: () => void; exporting: boolean }) {
  const { t, dil } = useDilim();
  const data = useReport<HourlyData>(['hourly', range], `/reports/hourly?${qs(range)}`);
  return (
    <ReportBody q={data} skeleton={stripSkeleton(4)}>
      {(h) => {
        // Satışsız dönemde dört ayrı "yok" yerine tek boş durum (Hazırlama ve Platformlar gibi)
        if (!h.total)
          return (
            <EmptyState className={CARD} icon={<Clock />} title={emptyTitle(t, range, today, 'rapor.ne.satis')}>
              {emptyHint(t, range, today, t('rapor.saatlikBosIpucu'))}
            </EmptyState>
          );
        const active = h.hours.filter((x) => x.orders).length;
        const hourRef = (r: HourRow) => `${r.nextDay ? t('rapor.ertesiGunOnek') : ''}${tlShort(r.revenue)} · ${t('rapor.adisyonSayi', { sayi: r.orders })}`;
        // Tek saatte satış varsa en yoğun ve en sakin aynı saat: ikinci kez yazılmaz. Ölçüt Toplam'daki aktif saat sayısı;
        // saatlerin cirosu eşit diye "yalnız bir saatte" denmez
        const oneHour = active === 1;
        const cells: KpiCell[] = [
          { key: 'toplam', label: t('rapor.toplam'), value: <KpiAmount value={h.total} />, reference: t('rapor.aktifSaat', { sayi: active }) },
          { key: 'yogun', label: t('rapor.enYogun'), value: h.busiest ? hh(h.busiest.hour) : '—', reference: h.busiest ? hourRef(h.busiest) : t('rapor.sayilmadi') },
          {
            key: 'sakin',
            label: t('rapor.enSakin'),
            value: h.quietest && !oneHour ? hh(h.quietest.hour) : '—',
            reference: oneHour ? t('rapor.tekSaat') : h.quietest ? hourRef(h.quietest) : t('rapor.sayilmadi'),
          },
          h.days > 1
            ? { key: 'gunluk', label: t('rapor.gunBasina'), value: <KpiAmount value={Math.round(h.total / h.days)} />, reference: t('rapor.gunOrtalama', { sayi: h.days }) }
            : { key: 'saatbasi', label: t('rapor.saatBasina'), value: <KpiAmount value={Math.round(h.total / Math.max(1, active))} />, reference: t('rapor.aktifOrtalama') },
        ];
        return (
          <div className="space-y-4">
            <KpiStrip cells={cells} />
            <Card
              flush
              title={t('rapor.saatDagilimi')}
              subtitle={h.hours.length > 24 ? t('rapor.gun24') : t('rapor.acilisSaatine')}
              actions={
                onExport && (
                  <Button size="sm" icon={<Download className="size-4" />} loading={exporting} onClick={onExport}>
                    CSV
                  </Button>
                )
              }
            >
              <div className="p-4 sm:px-5">
                <ColumnChart data={hourColumns(h.hours, dil)} format={tl} seriesLabel={t('rapor.ciro')} ariaLabel={t('rapor.saatlikDagilim')} emptyLabel={emptyTitle(t, range, today, 'rapor.ne.satis')} />
              </div>
            </Card>
            {h.days >= 7 && <WeekHeatmap week={h.week} />}
            <div className="grid gap-4 lg:grid-cols-2">
              <Card flush title={t('rapor.gunDilimleri')}>
                <div className="p-4 sm:px-5">
                  <BarList items={h.parts.map((p) => ({ key: p.key, label: partLabel(t, p), value: p.revenue, sub: `${yuzde(p.share, dil)} · ${t('rapor.adisyonSayi', { sayi: p.orders })}` }))} format={tl} />
                  <p className="mt-3 text-xs text-muted">{t('rapor.dilimNot')}</p>
                </div>
              </Card>
              <Card flush title={t('rapor.pikSaatler')} subtitle={t('rapor.pikAlt')}>
                {/* Genel bakışın en çok satanlarıyla aynı satır: solda sıra dairesi (birinci dolu mürekkep), saat ve altında
                    adisyon sayısı, sağda tutar */}
                <ol className="divide-y divide-[var(--admin-divider)] pb-1.5">
                  {h.peaks.map((p, i) => (
                    <li key={p.offset} className="flex items-center gap-3 px-4 py-2.5 text-sm sm:px-5">
                      <span
                        aria-hidden="true"
                        className={cn(
                          'tabular grid size-8 shrink-0 place-items-center rounded-full text-xs font-semibold',
                          i === 0 ? 'bg-[var(--admin-ink-fill)] text-[var(--admin-on-ink)]' : 'bg-[var(--k-well-2)] text-[var(--k-ink-2)]',
                        )}
                      >
                        {i + 1}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="tabular block font-medium text-[var(--admin-text)]">
                          {hh(p.hour)} – {String(p.hour).padStart(2, '0')}:59
                          {p.nextDay && <span className="ml-1.5 text-xs font-normal text-muted">{t('rapor.ertesiGun')}</span>}
                        </span>
                        <span className="tabular block text-xs text-muted">{t('rapor.adisyonSayi', { sayi: p.orders })}</span>
                      </span>
                      <span className="tabular shrink-0 text-right font-semibold whitespace-nowrap text-[var(--admin-text)]">{tl(p.revenue)}</span>
                    </li>
                  ))}
                </ol>
              </Card>
            </div>
          </div>
        );
      }}
    </ReportBody>
  );
}

// Haftanın günleri pazartesiden: kısa ve uzun adı sözlükte
const WEEKDAYS = ['pzt', 'sal', 'car', 'per', 'cum', 'cmt', 'paz'] as const;
/** Tek renk, açıktan koyuya 5 basamak (sıfır boş kalır); en açık basamak koyu temada da boş hücreden ayrılır */
const HEAT_STEPS = [24, 40, 58, 76, 94];
const heat = (pct: number) => `color-mix(in oklab, var(--chart-hi) ${pct}%, var(--admin-surface))`;

/**
 * Haftanın günü × saat ısı haritası: personel planı için hangi gün hangi saat yoğun (sütunlar iş günü sırasıyla). Gün
 * adları kayarken yerinde kalır; hücrenin değeri fareyle ipucunda, dokunmatikte dokununca lejantın altında (hücre
 * dokunmatikte 44 px, harita yana kayar)
 */
function WeekHeatmap({ week }: { week: HourlyData['week'] }) {
  const t = useMagazaT();
  // Seçilen hücre yeriyle (gün sırası, saat) tutulur, yazısı her çizimde o anki veriden: dönem değişince ya da veri
  // yenilenince altta önceki dönemin rakamı kalmaz
  const [picked, setPicked] = useState<{ wi: number; hour: number } | null>(null);
  const all = week.flatMap((w) => w.hours);
  const max = Math.max(0, ...all);
  if (max === 0) return null;
  const used = all.map((v, i) => (v > 0 ? businessHourIndex(i % 24) : -1)).filter((x) => x >= 0);
  const cols = BUSINESS_HOURS.slice(Math.min(...used), Math.max(...used) + 1);
  const step = (v: number) => (v <= 0 ? -1 : Math.min(HEAT_STEPS.length - 1, Math.floor((v / max) * HEAT_STEPS.length)));
  const labelOf = (wi: number, hour: number) => {
    const w = week[wi];
    const v = w.hours[hour] ?? 0;
    return `${t(`rapor.haftaGunu.${WEEKDAYS[wi]}.uzun`)} ${String(hour).padStart(2, '0')}:00 · ${v > 0 ? tl(v) : t('rapor.satisYok')}${w.days > 1 ? t('rapor.gunOrtalamasi', { sayi: w.days }) : ''}`;
  };
  // Yeni dönemin haritasında o saat sütunu yoksa seçim de yazısı da görünmez
  const shown = picked && week[picked.wi] && cols.includes(picked.hour) ? picked : null;
  return (
    <Card flush title={t('rapor.gunVeSaat')} subtitle={t('rapor.gunVeSaatAlt')}>
      {/* relative: hücrelerin gizli etiketi (sr-only, mutlak konumlu) kayan kutuda kalsın, telefonda sayfayı genişletmesin */}
      <div className="relative overflow-x-auto px-4 pb-4 pt-1 sm:px-5" data-overflow-ok>
        <table
          className="w-full border-separate border-spacing-[3px] text-[11px]"
          aria-label={t('rapor.isiAria')}
          onClick={(e) => {
            const cell = (e.target as HTMLElement).closest<HTMLElement>('td[data-hour]');
            setPicked(cell ? { wi: Number(cell.dataset.wi), hour: Number(cell.dataset.hour) } : null);
          }}
        >
          <thead>
            <tr>
              <th className="sticky left-0 z-[1] w-10 bg-[var(--admin-surface)]" />
              {cols.map((c) => (
                <th key={c} scope="col" className="tabular font-medium text-muted">
                  {String(c).padStart(2, '0')}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {week.map((w, wi) => (
              <tr key={w.weekday}>
                <th scope="row" className="sticky left-0 z-[1] bg-[var(--admin-surface)] pr-1 text-left font-medium text-muted">
                  {t(`rapor.haftaGunu.${WEEKDAYS[wi]}`)}
                </th>
                {cols.map((c) => {
                  const k = step(w.hours[c] ?? 0);
                  const label = labelOf(wi, c);
                  return (
                    <td
                      key={c}
                      title={label}
                      data-wi={wi}
                      data-hour={c}
                      className={cn(
                        // Dokunmatikte dokunulan hedef 44 px (genişlik tablo hücresinde en az genişlik olarak işler)
                        'h-7 min-w-7 rounded-[4px] pointer-coarse:h-11 pointer-coarse:w-11 pointer-coarse:min-w-11',
                        k < 0 && 'shadow-[inset_0_0_0_1px_var(--admin-divider)]',
                        shown?.wi === wi && shown.hour === c && 'shadow-[inset_0_0_0_2px_var(--admin-text)]',
                      )}
                      style={{ background: k < 0 ? 'var(--admin-surface-2)' : heat(HEAT_STEPS[k]) }}
                    >
                      <span className="sr-only">{label}</span>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
        {/* Lejant görsel: ekran okuyucu her hücrenin değerini kendi metninden okur */}
        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted" aria-hidden="true">
          <span className="inline-flex items-center gap-1.5">
            {t('rapor.isi.az')}
            {HEAT_STEPS.map((p) => (
              <span key={p} className="size-3.5 rounded-[3px]" style={{ background: heat(p) }} />
            ))}
            {t('rapor.isi.cok')}
          </span>
          <span className="tabular">{t('rapor.isi.enYuksek', { tutar: tl(max) })}</span>
          <span className="pointer-fine:hidden">{t('rapor.isi.dokun')}</span>
        </div>
        {shown && (
          <p aria-live="polite" className="tabular mt-2 text-xs font-medium text-ink-2">
            {labelOf(shown.wi, shown.hour)}
          </p>
        )}
      </div>
    </Card>
  );
}

interface PrepStats {
  count: number;
  avg: number;
  median: number;
  p90: number;
  max: number;
}
interface PrepData {
  overall: PrepStats;
  /** Hazırdan teslime (Teslim edildi); eski sunucu göndermez */
  handoff?: PrepStats;
  products: (PrepStats & { name: string; size: string })[];
  hours: (PrepStats & { hour: number })[];
  slowest: { orderNo: number; name: string; size: string; sentAt: number; sec: number }[];
}

/** Saniye → "3 dk 20 sn" */
function dur(t: Ceviri, sec: number): string {
  if (sec < 60) return t('rapor.sure.sn', { sn: sec });
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return m >= 60 ? t('rapor.sure.saDk', { sa: Math.floor(m / 60), dk: m % 60 }) : s ? t('rapor.sure.dkSn', { dk: m, sn: s }) : t('rapor.sure.dk', { dk: m });
}

/** Süre ekseni dakikayla (ham değer saniye): 0, 2 dk, 4 dk… */
const minuteTick = (t: Ceviri, dil: Dil, sec: number) => (sec ? t('rapor.sure.dk', { dk: sayi(sec / 60, dil) }) : '0');

/** Uzun ürün listesinde ilk bu kadar satır; gerisi düğmeyle açılır (yan kart boşuna uzamasın) */
const PREP_PRODUCTS = 10;

/** Bar ve mutfakta hazırlama süresi: gönderilmesinden "Hazır"a. Ortalama ve en yavaş %10 (p90) */
function PrepReport({ range, today }: { range: Range; today: string }) {
  const { t, dil } = useDilim();
  const d = (sec: number) => dur(t, sec);
  const sizeName = useSizeName();
  const [all, setAll] = useState(false);
  const data = useReport<PrepData>(['prep', range], `/reports/prep?${qs(range)}`);
  const at = stamper(range, dil);
  return (
    <ReportBody q={data} skeleton={stripSkeleton(5)}>
      {(p) => {
        if (!p.overall.count)
          return (
            <EmptyState className={CARD} art="saat" title={emptyTitle(t, range, today, 'rapor.ne.hazirlanan')}>
              {t('rapor.hazirBosIpucu')}
            </EmptyState>
          );
        const products = all ? p.products : p.products.slice(0, PREP_PRODUCTS);
        // Süre durum değil, nötr; sarı yalnız yavaşlığı söyleyen iki hücrede (zaman uyarısı)
        const cells: KpiCell[] = [
          { key: 'ortalama', label: t('rapor.hazir.ortalama'), value: d(p.overall.avg), reference: t('rapor.kalemSayi', { sayi: sayi(p.overall.count, dil) }) },
          { key: 'ortanca', label: t('rapor.hazir.ortanca'), value: d(p.overall.median), reference: t('rapor.hazir.ortancaRef') },
          { key: 'p90', label: t('rapor.hazir.p90'), value: d(p.overall.p90), reference: t('rapor.hazir.p90Ref') },
          { key: 'enuzun', label: t('rapor.hazir.enUzun'), value: d(p.overall.max), reference: t('rapor.hazir.enUzunRef') },
          // Müşterinin hazır siparişi ne kadar sürede aldığı: bar ekranında ya da kasada "Teslim edildi"
          {
            key: 'teslim',
            label: t('rapor.hazir.teslim'),
            value: p.handoff?.count ? d(p.handoff.median) : '—',
            reference: p.handoff?.count ? t('rapor.hazir.teslimRef', { sayi: sayi(p.handoff.count, dil) }) : t('rapor.hazir.teslimYok'),
          },
        ];
        return (
          <div className="space-y-4">
            <KpiStrip cells={cells} />
            <Card flush title={t('rapor.hazir.saateGore')} subtitle={t('rapor.hazir.saateGoreAlt')}>
              <div className="p-4 sm:px-5">
                {/* Değerler saniye: eksen dakikayla; birkaç saniyelik ortalama sıfıra yuvarlansa da grafik boş sayılmaz */}
                <ColumnChart
                  data={byBusinessHour(p.hours).map((x) => ({ label: String(x.hour).padStart(2, '0'), title: hh(x.hour), value: x.avg }))}
                  format={d}
                  seriesLabel={t('rapor.hazir.ortSure')}
                  ariaLabel={t('rapor.hazir.aria')}
                  unitDivisor={60}
                  tickFormat={(sec) => minuteTick(t, dil, sec)}
                  empty={!p.hours.length}
                  emptyLabel={emptyTitle(t, range, today, 'rapor.ne.hazirlanan')}
                />
              </div>
            </Card>
            <div className="grid gap-4 lg:grid-cols-2 lg:items-start">
              <Card flush title={t('rapor.hazir.enYavas')} subtitle={t('rapor.hazir.enYavasAlt')} className="overflow-hidden">
                <ReportTable
                  caption={t('rapor.hazir.enYavas')}
                  rows={products}
                  rowKey={(r) => `${r.name}|${r.size}`}
                  columns={[
                    {
                      key: 'urun',
                      header: t('rapor.urun'),
                      cell: (r) => (
                        <>
                          <span className="font-medium">{r.name}</span>
                          <SizeTag>{sizeName(r.size)}</SizeTag>
                        </>
                      ),
                    },
                    { key: 'kalem', header: t('rapor.kalem'), align: 'right', cell: (r) => <span className="text-muted">{sayi(r.count, dil)}</span> },
                    { key: 'ortalama', header: t('rapor.hazir.ortalama'), align: 'right', className: 'whitespace-nowrap', cell: (r) => d(r.avg) },
                    { key: 'p90', header: t('rapor.hazir.p90'), align: 'right', className: 'whitespace-nowrap', cell: (r) => <span className="font-semibold">{d(r.p90)}</span> },
                  ]}
                  phoneTitle={(r) => (
                    <>
                      {r.name}
                      <SizeTag>{sizeName(r.size)}</SizeTag>
                    </>
                  )}
                  phoneMeta={(r) => t('rapor.hazir.telMeta', { sayi: sayi(r.count, dil), sure: d(r.avg) })}
                  phoneAside={(r) => d(r.p90)}
                />
                {p.products.length > PREP_PRODUCTS && (
                  <div className="flex justify-center border-t border-[var(--admin-divider)] px-2 py-1.5 sm:px-3">
                    <Button variant="ghost" size="sm" aria-expanded={all} onClick={() => setAll((v) => !v)}>
                      {all ? t('rapor.dahaAz') : t('rapor.tumunu', { sayi: sayi(p.products.length, dil) })}
                    </Button>
                  </div>
                )}
              </Card>
              <Card flush title={t('rapor.hazir.enUzunBekleyen')} subtitle={t('rapor.hazir.enUzunBekleyenAlt')}>
                <ol className="divide-y divide-[var(--admin-divider)]">
                  {p.slowest.map((s, i) => (
                    <li key={`${s.orderNo}-${s.sentAt}-${i}`} className="flex items-center gap-3 px-4 py-2.5 text-sm sm:px-5">
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">
                          {s.name}
                          <SizeTag>{sizeName(s.size)}</SizeTag>
                        </span>
                        <span className="tabular block text-xs text-muted">
                          #{s.orderNo} · {at(s.sentAt)}
                        </span>
                      </span>
                      <span className="tabular shrink-0 font-semibold whitespace-nowrap">{d(s.sec)}</span>
                    </li>
                  ))}
                </ol>
              </Card>
            </div>
          </div>
        );
      }}
    </ReportBody>
  );
}

interface ChecksData {
  /** Dönemin bütün adisyonları; `rows` en yenileriyle sınırlı */
  count: number;
  /** Uzakta: çok yoğun günün listesi kasada kısaltıldı (sayı tam) */
  truncated?: boolean;
  rows: { id: string; no: number; status: string; type: string; place: string | null; openedAt: number; closedAt: number | null; waiter: string | null; qty: number; total: number; methods: string[] }[];
  /** Dönemde AsilPOS öncesi günler varsa: o günlerin adisyonu listede yok, yalnız sayısı (alan uyumluluk için gelir, ekranda yazılmaz) */
  history?: { kaynak: string; days: number; receipts: number };
}
type CheckRow = ChecksData['rows'][number];

function ChecksReport({ range, today, onExport, exporting }: { range: Range; today: string; onExport: () => void; exporting: boolean }) {
  const { t, dil } = useDilim();
  const can = useCan();
  // Mağaza şubesinde garson yok (KP-12): satışı açan kasiyerdir
  const masa = kapiAcik('masa', useProfil());
  const data = useReport<ChecksData>(['checks', range], `/reports/checks?${qs(range)}`);
  // Garsona göre adisyon listesi personel tutarıdır: maliyet yetkisi olmayana sunucu garsonu göndermez
  const withWaiter = can('rapor.maliyet');
  const at = stamper(range, dil);
  // Çok günlü dönemde numaralar her gün baştan başlar: açılış günüyle ayrılır ("26 Eki 23:46 – 00:36")
  const span = (o: CheckRow) => `${at(o.openedAt)}${o.closedAt ? ` – ${fmtTime(o.closedAt)}` : ''}`;
  const place = (o: CheckRow) => (o.place != null ? placeLabel(t, o.place) : typeLabel(t, o.type));
  const waiterCol: Column<CheckRow> = { key: 'garson', header: masa ? t('rapor.garson') : t('rapor.kasiyer'), hideBelow: 'lg', cell: (o) => o.waiter ?? <Dash /> };
  const columns: Column<CheckRow>[] = [
    {
      key: 'no',
      header: t('rapor.no'),
      className: 'whitespace-nowrap',
      cell: (o) => (
        <span className="inline-flex items-center gap-1.5 font-medium">
          #{o.no}
          {o.status === 'iptal' && <Badge tone="danger">{t('rapor.iptal')}</Badge>}
        </span>
      ),
    },
    { key: 'yer', header: t('rapor.yer'), cell: place },
    { key: 'saat', header: range.from === range.to ? t('rapor.saat') : t('rapor.zaman'), className: 'whitespace-nowrap', cell: (o) => <span className="text-muted">{span(o)}</span> },
    ...(withWaiter ? [waiterCol] : []),
    { key: 'adet', header: t('rapor.adetBaslik'), align: 'right', hideBelow: 'lg', cell: (o) => sayi(o.qty, dil) },
    { key: 'odeme', header: t('rapor.odeme'), cell: (o) => <span className="text-muted">{o.methods.map((m) => hazirAd('odeme', m)).join(', ') || '—'}</span> },
    { key: 'tutar', header: t('rapor.tutar'), align: 'right', className: 'whitespace-nowrap', cell: (o) => <span className="font-semibold">{tl(o.total)}</span> },
  ];
  return (
    <ReportBody q={data} skeleton={<TableSkeleton />}>
      {({ rows, count, truncated, history }) => (
        <div className="space-y-3">
          <Card
            flush
            title={t('rapor.sekme.adisyon')}
            subtitle={count ? (truncated ? t('rapor.adisyon.kisaltildi', { sayi: sayi(count, dil) }) : rows.length < count ? t('rapor.adisyon.enYeni', { sayi: sayi(count, dil), ekranda: sayi(rows.length, dil) }) : t('rapor.adisyonSayi', { sayi: sayi(count, dil) })) : undefined}
            actions={
              count > 0 ? (
                <Button size="sm" icon={<Download className="size-4" />} loading={exporting} onClick={onExport}>
                  CSV
                </Button>
              ) : undefined
            }
            className="overflow-hidden"
          >
            {rows.length === 0 ? (
              <EmptyState compact icon={<ReceiptText />} title={history ? t('rapor.adisyon.kayitYok') : emptyTitle(t, range, today, 'rapor.ne.adisyon')}>
                {history ? null : emptyHint(t, range, today, t('rapor.acikKapaninca'))}
              </EmptyState>
            ) : (
              <ReportTable
                caption={t('rapor.sekme.adisyon')}
                rows={rows}
                rowKey={(o) => o.id}
                columns={columns}
                phoneTitle={(o) => (
                  <span className="inline-flex flex-wrap items-center gap-x-1.5 gap-y-1">
                    #{o.no} · {place(o)}
                    {o.status === 'iptal' && <Badge tone="danger">{t('rapor.iptal')}</Badge>}
                  </span>
                )}
                phoneMeta={(o) => joinMeta([span(o), t('rapor.adet', { sayi: sayi(o.qty, dil) }), o.methods.map((m) => hazirAd('odeme', m)).join(', '), withWaiter && o.waiter])}
                phoneAside={(o) => tl(o.total)}
              />
            )}
          </Card>
        </div>
      )}
    </ReportBody>
  );
}

interface PlatformRow {
  platform: PlatformId;
  label: string;
  /** Tutarı olan kapanmış adisyon */
  orders: number;
  /** Ciro, KDV dahil */
  revenue: number;
  avgBasket: number;
  /** Toplam cirodaki payı */
  share: number;
  discounts: number;
  platformDiscount: number;
  collectedByPlatform: number;
  collectedAtCounter: number;
  open: { orders: number; amount: number };
  /** `unrecorded`: platformda (tablette) kabul edilmiş, 3 saat içinde kasaya alınmamış */
  missed: { orders: number; amount: number; rejected: number; expired: number; cancelled: number; unrecorded: number };
  /** Yalnız maliyet yetkisine gelir: bugünkü oran ve onunla tahmin */
  commissionPct?: number;
  commission?: number;
}
interface PlatformsData {
  netSales: number;
  revenue: number;
  orders: number;
  avgBasket: number;
  share: number;
  open: { orders: number; amount: number };
  missed: { orders: number; amount: number };
  pending: number;
  commission?: number;
  platforms: PlatformRow[];
}

/** Kaçan siparişin nedenleri: "2 ret · 1 süre doldu · 1 iptal", sıfır olan düşer */
const missedParts = (t: Ceviri, m: PlatformRow['missed']) =>
  joinMeta([
    m.rejected > 0 && t('rapor.platform.ret', { sayi: m.rejected }),
    m.expired > 0 && t('rapor.platform.sureDoldu', { sayi: m.expired }),
    m.cancelled > 0 && t('rapor.iptalSayi', { sayi: m.cancelled }),
    m.unrecorded > 0 && t('rapor.platform.alinmadi', { sayi: m.unrecorded }),
  ]);

/**
 * Platform satırının bir rakamı kartın içindeki karoda (köşe 12, soluk zemin): küçük etiket, rakam (15/600), altında
 * ipucu. Sekiz rakam telefonda da birbirine karışmaz
 */
function Metric({ label, value, hint }: { label: string; value: ReactNode; hint?: string | null }) {
  return (
    <div className="min-w-0 rounded-[var(--r-tile)] bg-[var(--admin-surface-2)] px-3 py-2.5">
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="tabular mt-0.5 text-[15px] font-semibold text-[var(--admin-text)]">
        {value}
        {hint && <span className="block text-xs font-normal text-muted">{hint}</span>}
      </dd>
    </div>
  );
}

/**
 * Paket platformları: platform başına ciro (Ciro raporunun kuralıyla), kampanyalar, tahsilatın yeri, açık ve kaçan
 * siparişler. Tahmini komisyon yalnız maliyet yetkisine gelir (sunucu göndermez), bugünkü oranla
 */
function PlatformsReport({ range, today, onExport, exporting }: { range: Range; today: string; onExport: () => void; exporting: boolean }) {
  const { t, dil } = useDilim();
  const can = useCan();
  const withCost = can('rapor.maliyet');
  const data = useReport<PlatformsData>(['platforms', range], `/reports/platforms?${qs(range)}`);
  const skeleton = (
    <div className="space-y-4">
      <KpiStripSkeleton count={withCost ? 5 : 4} />
      <CardSkeleton rows={3} />
    </div>
  );
  return (
    <ReportBody q={data} skeleton={skeleton}>
      {(d) => {
        if (!d.platforms.length)
          return (
            <EmptyState className={CARD} icon={<Bike />} title={emptyTitle(t, range, today, 'rapor.ne.platform')}>
              {d.pending > 0 ? t('rapor.platform.bekliyorBos', { sayi: d.pending }) : t('rapor.platform.bosIpucu')}
            </EmptyState>
          );
        const max = Math.max(1, ...d.platforms.map((p) => p.revenue));
        const showCost = withCost && d.commission != null;
        const commission: KpiCell = { key: 'komisyon', label: t('rapor.platform.komisyon'), value: <KpiAmount value={d.commission ?? 0} />, reference: t('rapor.platform.komisyonRef') };
        // Ciro yeşil, durumsuz sayılar nötr, bekleyen sarı (zaman), kaçan pembe (kayıp)
        const cells: KpiCell[] = [
          { key: 'ciro', label: t('rapor.platform.ciro'), value: <KpiAmount value={d.revenue} />, reference: t('rapor.platform.pay', { pay: yuzde(d.share, dil) }) },
          { key: 'siparis', label: t('rapor.platform.siparis'), value: <KpiCount value={d.orders} />, reference: d.orders ? t('rapor.platform.sepet', { tutar: tlShort(d.avgBasket) }) : t('rapor.platform.kapananYok') },
          ...(showCost ? [commission] : []),
          { key: 'acik', label: t('rapor.platform.acik'), value: <KpiCount value={d.open.orders} />, reference: d.open.orders ? t('rapor.platform.acikRef', { tutar: tlShort(d.open.amount) }) : t('rapor.platform.hepsiKapandi') },
          { key: 'kacan', label: t('rapor.platform.kacan'), value: <KpiCount value={d.missed.orders} />, reference: d.missed.orders ? t('rapor.platform.kacanRef', { tutar: tlShort(d.missed.amount) }) : t('rapor.platform.kacanYok') },
        ];
        return (
          <div className="space-y-4">
            <KpiStrip cells={cells} />
            {d.pending > 0 && (
              <Notice tone="info" role="status" className="text-[13px]">
                {t('rapor.platform.bekliyor', { sayi: d.pending })}
              </Notice>
            )}
            <Card
              flush
              title={t('rapor.platform.baslik')}
              subtitle={t('rapor.platform.alt')}
              actions={
                <Button size="sm" icon={<Download className="size-4" />} loading={exporting} onClick={onExport}>
                  CSV
                </Button>
              }
            >
              <ul className="divide-y divide-[var(--admin-divider)]">
                {d.platforms.map((p) => (
                  <li key={p.platform} className="px-4 py-3.5 sm:px-5">
                    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                      <PlatformBadge platform={p.platform} />
                      <span className="tabular text-sm text-muted">
                        {parcala(t('rapor.platform.satir'), { tutar: <span className="text-base font-semibold text-ink">{tl(p.revenue)}</span>, pay: yuzde(p.share, dil) })}
                      </span>
                    </div>
                    <div aria-hidden="true" className="mt-2 h-2 rounded-[var(--r-track)]" style={{ background: 'var(--chart-track)' }}>
                      <div className="h-2 rounded-[var(--r-track)]" style={{ width: `${p.revenue > 0 ? Math.max(1, (p.revenue / max) * 100) : 0}%`, background: 'var(--chart-hi)' }} />
                    </div>
                    <dl className="mt-3 grid grid-cols-2 gap-2 text-sm sm:grid-cols-3 xl:grid-cols-4">
                      <Metric label={t('rapor.platform.siparis')} value={sayi(p.orders, dil)} hint={p.orders ? t('rapor.platform.ortalama', { tutar: tlShort(p.avgBasket) }) : null} />
                      <Metric label={t('rapor.platform.restoranIndirimi')} value={tl(p.discounts)} />
                      <Metric label={t('rapor.platform.kampanya')} value={tl(p.platformDiscount)} hint={t('rapor.platform.kampanyaIpucu')} />
                      <Metric label={t('rapor.platform.platformdaTahsil')} value={tl(p.collectedByPlatform)} />
                      <Metric label={t('rapor.platform.kasadaTahsil')} value={tl(p.collectedAtCounter)} hint={t('rapor.platform.kapida')} />
                      {showCost && <Metric label={t('rapor.platform.tahminiKomisyon')} value={p.commissionPct ? tl(p.commission ?? 0) : '—'} hint={p.commissionPct ? t('rapor.platform.oranla', { oran: yuzde(p.commissionPct, dil) }) : t('rapor.platform.oranYok')} />}
                      {p.open.orders > 0 && <Metric label={t('rapor.platform.acikKisa')} value={`${p.open.orders} · ${tl(p.open.amount)}`} hint={t('rapor.platform.ciroyaGirmedi')} />}
                      <Metric label={t('rapor.platform.kacanKisa')} value={p.missed.orders ? `${p.missed.orders} · ${tl(p.missed.amount)}` : '0'} hint={p.missed.orders ? missedParts(t, p.missed) : null} />
                    </dl>
                  </li>
                ))}
              </ul>
            </Card>
            {/* Sayım kuralları ana akıştan çıkar, açan okur (kitin kurulum notu kalıbı) */}
            <SetupNotes summary={t('rapor.platform.nasil')}>
              <p>{t('rapor.platform.not1')}</p>
              <p>{t('rapor.platform.not2')}</p>
              {showCost && <p>{t('rapor.platform.not3')}</p>}
            </SetupNotes>
          </div>
        );
      }}
    </ReportBody>
  );
}

interface ItemsData {
  total: number;
  count: number;
  /**
   * `afterBill`: iptal anında hesap yazdırılmıştı (adisyonun hesabının sonradan yazdırılması saymaz). `person`: ödenmezin
   * kimin adına yazıldığı (personel adı maliyet yetkisi olmayana "Personel")
   */
  rows: {
    id: string;
    at: number;
    orderNo: number;
    place: string;
    name: string;
    size: string;
    qty: number;
    value: number;
    reason: string | null;
    compKind: CompKind | null;
    person: { kind: CompPersonKind; name: string } | null;
    by: string | null;
    approvedBy: string | null;
    /** Ciro dışı satırında onay: onaylayan (`approvedBy`), kendi yetkisiyle yazıldı ya da kayıtta yok (yalnız kasada gelir) */
    onay?: 'onaylayan' | 'kendi' | 'yok';
    afterSend: boolean;
    afterBill: boolean;
  }[];
  /** Kişi bazında ödenmez (yalnız ikram listesinde): kişi, adet, tutar */
  odenmezPeople: OdenmezPersonDTO[];
  /** Uzakta: çok yoğun günün listesi kasada kısaltıldı (toplam ve sayı tam) */
  truncated?: boolean;
  /**
   * Dönemde AsilPOS öncesi günler varsa: kalem kaydı yok. İndirim ve İkram listesinde o günlerin toplamı (Ciro
   * dökümüyle aynı), öbürlerinde tutarsız. Alan uyumluluk için gelir; ekranda yazılmaz (MK4-a)
   */
  history?: { kaynak: string; days: number; amount?: number; indirimBilinmiyor?: number };
}

/** Ödenmez kişisinin türü sözle: tablo ve satır kartı */
const personKindLabel = (t: Ceviri, kind: CompPersonKind | null) => (kind === 'customer' ? t('rapor.kisi.musteri') : kind === 'user' ? t('rapor.kisi.personel') : t('rapor.kisi.eski'));
type ItemRow = ItemsData['rows'][number];
type ItemKind = 'iptal' | 'ikram' | 'indirim' | 'happy';

const ITEM_TITLES = { iptal: 'rapor.kalemler.iptal', ikram: 'rapor.kalemler.ikram', indirim: 'rapor.kalemler.indirim', happy: 'rapor.kalemler.happy' } as const satisfies Record<ItemKind, DilAnahtari>;
/** Boş dönemde türü söyleyen tek cümlenin öznesi ("Bu dönemde iptal edilen kalem yok"); başlıkta "0 kayıt" tekrarlanmaz */
const ITEM_EMPTY = { iptal: 'rapor.ne.iptalKalem', ikram: 'rapor.ne.ikram', indirim: 'rapor.ne.indirim', happy: 'rapor.ne.happy' } as const satisfies Record<ItemKind, DilAnahtari>;

/** Kalemin adı ve türü: ikramın türü (ödenmez, zayi) nötr, geç iptal kırmızı rozetle, adın altında */
function ItemName({ r, kind, size }: { r: ItemRow; kind: ItemKind; size: string | null }) {
  const t = useMagazaT();
  const comp = r.compKind && r.compKind !== 'ikram' ? t(`rapor.comp.${r.compKind}`) : null;
  const late = kind === 'iptal' && (r.afterSend || r.afterBill) ? (r.afterBill ? t('rapor.hesaptanSonra') : t('rapor.hazirlandiktanSonra')) : null;
  return (
    <>
      <span className="font-medium">
        {r.qty}× {kalemYazisi(etkinDil(), r, etkinMagaza())}
      </span>
      <SizeTag>{size}</SizeTag>
      {(comp || late) && (
        <span className="mt-1 flex flex-wrap items-center gap-1">
          {comp && <Badge tone="neutral">{comp}</Badge>}
          {/* Ödenmezin kişisi: "Garson adına" */}
          {r.person && <span className="text-xs text-ink-2">{t('rapor.adina', { ad: kisiAdi(r.person.name) })}</span>}
          {late && <Badge tone="danger">{late}</Badge>}
        </span>
      )}
    </>
  );
}

/** Kişi bazında ödenmez: kimin adına kaç adet, ne tutarda (personel yemeği, patron hesabı, müşteri) */
function OdenmezPeopleCard({ rows }: { rows: OdenmezPersonDTO[] }) {
  const { t, dil } = useDilim();
  const sum = rows.reduce((a, r) => ({ qty: a.qty + r.qty, amount: a.amount + r.amount }), { qty: 0, amount: 0 });
  const columns: Column<OdenmezPersonDTO>[] = [
    { key: 'kisi', header: t('rapor.kisi'), cell: (r) => <span className="font-medium">{kisiAdi(r.name)}</span> },
    { key: 'tur', header: t('rapor.tur'), cell: (r) => <span className="text-ink-2">{personKindLabel(t, r.kind)}</span> },
    { key: 'adet', header: t('rapor.adetBaslik'), align: 'right', cell: (r) => sayi(r.qty, dil) },
    { key: 'tutar', header: t('rapor.tutar'), align: 'right', className: 'whitespace-nowrap', cell: (r) => <span className="font-semibold">{tl(r.amount)}</span> },
  ];
  return (
    <Card flush title={t('rapor.odenmezKisi')} subtitle={`${t('rapor.kisiSayi', { sayi: rows.length })} · ${t('rapor.adet', { sayi: sayi(sum.qty, dil) })} · ${tl(sum.amount)}`} className="overflow-hidden">
      <ReportTable
        caption={t('rapor.odenmezKisi')}
        rows={rows}
        rowKey={(r) => `${r.kind ?? 'yok'}:${r.id ?? r.name}`}
        columns={columns}
        foot={rows.length > 1 ? { cells: { kisi: t('rapor.toplam'), adet: sayi(sum.qty, dil), tutar: tl(sum.amount) }, phoneMeta: t('rapor.adet', { sayi: sayi(sum.qty, dil) }), phoneAside: tl(sum.amount) } : undefined}
        phoneTitle={(r) => kisiAdi(r.name)}
        phoneMeta={(r) => joinMeta([personKindLabel(t, r.kind), t('rapor.adet', { sayi: sayi(r.qty, dil) })])}
        phoneAside={(r) => tl(r.amount)}
      />
    </Card>
  );
}

function ItemsReport({ range, today, kind, onExport, exporting }: { range: Range; today: string; kind: ItemKind; onExport?: () => void; exporting?: boolean }) {
  const { t, dil } = useDilim();
  const sizeName = useSizeName();
  const data = useReport<ItemsData>(['items', kind, range], `/reports/items?kind=${kind}&${qs(range)}`);
  const at = stamper(range, dil);
  // Happy hour'da neden hep "Happy hour" (sütun düşer), kişi kalemi satan, tutar verilen indirim
  const happy = kind === 'happy';
  const onay = (r: ItemRow) => (r.approvedBy ? t('rapor.onay', { ad: kisiAdi(r.approvedBy) }) : r.onay === 'kendi' ? t('rapor.onay.kendi') : r.onay === 'yok' ? t('rapor.onay.yok') : null);
  const reasonCol: Column<ItemRow> = { key: 'neden', header: t('rapor.neden'), cell: (r) => <span className="text-ink-2">{reasonLabel(t, r.reason) ?? '—'}</span> };
  const columns: Column<ItemRow>[] = [
    { key: 'zaman', header: range.from === range.to ? t('rapor.saat') : t('rapor.zaman'), className: 'whitespace-nowrap', cell: (r) => <span className="text-muted">{at(r.at)}</span> },
    {
      key: 'adisyon',
      header: t('rapor.adisyon'),
      hideBelow: 'lg',
      className: 'whitespace-nowrap',
      cell: (r) => (
        <>
          #{r.orderNo} <span className="text-muted">{placeLabel(t, r.place)}</span>
        </>
      ),
    },
    { key: 'urun', header: t('rapor.urun'), cell: (r) => <ItemName r={r} kind={kind} size={sizeName(r.size)} /> },
    ...(happy ? [] : [reasonCol]),
    {
      key: 'yapan',
      header: happy ? t('rapor.satan') : t('rapor.yapan'),
      cell: (r) => (
        <>
          {r.by ?? '—'}
          {onay(r) && <span className="block text-xs text-muted">{onay(r)}</span>}
        </>
      ),
    },
    { key: 'tutar', header: happy ? t('rapor.dokum.indirim') : t('rapor.tutar'), align: 'right', className: 'whitespace-nowrap', cell: (r) => <span className="font-semibold">{tl(r.value)}</span> },
  ];
  return (
    <ReportBody q={data} skeleton={<TableSkeleton rows={6} />}>
      {(d) => (
        <div className="space-y-3">
          <Card
            flush
            title={t(ITEM_TITLES[kind])}
            subtitle={d.count ? `${happy ? t('rapor.happyAlt', { sayi: sayi(d.count, dil), tutar: tl(d.total) }) : t('rapor.kayitAlt', { sayi: sayi(d.count, dil), tutar: tl(d.total) })}${d.truncated ? t('rapor.kisaltildi') : ''}` : undefined}
            actions={
              onExport && d.count > 0 ? (
                <Button size="sm" icon={<Download className="size-4" />} loading={exporting} onClick={onExport}>
                  CSV
                </Button>
              ) : undefined
            }
            className="overflow-hidden"
          >
            {d.rows.length === 0 ? (
              // Yalnız AsilPOS öncesi günler varsa kalem kaydı yoktur ("indirim yok" denmez: gün toplamı Ciro dökümünde)
              <EmptyState compact icon={happy ? <BadgePercent /> : <ReceiptText />} title={d.history ? t('rapor.kalemKaydiYok') : emptyTitle(t, range, today, ITEM_EMPTY[kind], false)} />
            ) : (
              <ReportTable
                caption={t(ITEM_TITLES[kind])}
                rows={d.rows}
                rowKey={(r) => r.id}
                columns={columns}
                phoneTitle={(r) => <ItemName r={r} kind={kind} size={sizeName(r.size)} />}
                phoneMeta={(r) => joinMeta([at(r.at), `#${r.orderNo} ${placeLabel(t, r.place)}`, !happy && reasonLabel(t, r.reason), r.by ? (onay(r) ? `${r.by} (${onay(r)})` : r.by) : onay(r)])}
                phoneAside={(r) => tl(r.value)}
              />
            )}
          </Card>
          {kind === 'ikram' && d.odenmezPeople.length > 0 && <OdenmezPeopleCard rows={d.odenmezPeople} />}
        </div>
      )}
    </ReportBody>
  );
}

interface RefundsData {
  total: number;
  count: number;
  rows: { id: string; at: number; orderNo: number | null; method: string; amount: number; reason: string | null; by: string | null }[];
}

/** Ödeme iptalleri: kardeş sekmeleriyle (iptal, ikram, indirim) aynı tablo */
function RefundsReport({ range, today }: { range: Range; today: string }) {
  const { t, dil } = useDilim();
  const data = useReport<RefundsData>(['refunds', range], `/reports/refunds?${qs(range)}`);
  const at = stamper(range, dil);
  return (
    <ReportBody q={data} skeleton={<TableSkeleton rows={4} />}>
      {(d) => (
        <Card flush title={t('rapor.kayipSekme.iade.uzun')} subtitle={d.count ? `${t('rapor.odemeSayi', { sayi: sayi(d.count, dil) })} · ${tl(d.total)}` : undefined} className="overflow-hidden">
          {d.rows.length === 0 ? (
            <EmptyState compact icon={<CreditCard />} title={emptyTitle(t, range, today, 'rapor.ne.odemeIptali', false)} />
          ) : (
            <ReportTable
              caption={t('rapor.kayipSekme.iade.uzun')}
              rows={d.rows}
              rowKey={(r) => r.id}
              columns={[
                { key: 'zaman', header: range.from === range.to ? t('rapor.saat') : t('rapor.zaman'), className: 'whitespace-nowrap', cell: (r) => <span className="text-muted">{at(r.at)}</span> },
                { key: 'adisyon', header: t('rapor.adisyon'), className: 'whitespace-nowrap', cell: (r) => (r.orderNo != null ? `#${r.orderNo}` : <Dash />) },
                { key: 'odeme', header: t('rapor.odemeTuru'), cell: (r) => hazirAd('odeme', r.method) },
                { key: 'neden', header: t('rapor.neden'), cell: (r) => <span className="text-ink-2">{reasonLabel(t, r.reason) ?? '—'}</span> },
                { key: 'yapan', header: t('rapor.yapan'), hideBelow: 'lg', cell: (r) => r.by ?? <Dash /> },
                { key: 'tutar', header: t('rapor.tutar'), align: 'right', className: 'whitespace-nowrap', cell: (r) => <span className="font-semibold">{tl(r.amount)}</span> },
              ]}
              phoneTitle={(r) => `${hazirAd('odeme', r.method)}${r.orderNo != null ? ` · #${r.orderNo}` : ''}`}
              phoneMeta={(r) => joinMeta([at(r.at), reasonLabel(t, r.reason), r.by])}
              phoneAside={(r) => tl(r.amount)}
            />
          )}
        </Card>
      )}
    </ReportBody>
  );
}

interface StaffRow {
  userId: string;
  name: string;
  orders: number;
  revenue: number;
  voids: number;
  voidValue: number;
  comps: number;
  compValue: number;
  discounts: number;
  /** Çalışanın adına yazılan ödenmez (personel yemeği, patron hesabı): adet ve menü değeri */
  odenmez: number;
  odenmezValue: number;
}

/** Tutar önde, adet altında (sunucu iptal ve ikramı adetle sayar: İptal ve indirim sekmesindeki kayıt sayısından farklı) */
const valueWithUnits = (t: Ceviri, dil: Dil, value: number, units: number) =>
  value ? (
    <>
      {tl(value)}
      <span className="block text-xs font-normal text-muted">{t('rapor.adet', { sayi: sayi(units, dil) })}</span>
    </>
  ) : (
    <Dash />
  );

function StaffReport({ range, today }: { range: Range; today: string }) {
  const { t, dil } = useDilim();
  const vu = (value: number, units: number) => valueWithUnits(t, dil, value, units);
  const masa = kapiAcik('masa', useProfil());
  const data = useReport<{ staff: StaffRow[] }>(['staff', range], `/reports/staff?${qs(range)}`);
  const avg = (r: { orders: number; revenue: number }) => (r.orders ? tl(Math.round(r.revenue / r.orders)) : <Dash />);
  // Satır kartı (telefon ve tablet) tablonun bütün tutarlarını taşır: ortalama ve indirim de
  const cardMeta = (r: Omit<StaffRow, 'userId' | 'name'>) =>
    joinMeta([
      t('rapor.adisyonSayi', { sayi: sayi(r.orders, dil) }),
      r.orders > 0 && t('rapor.personel.ortalama', { tutar: tl(Math.round(r.revenue / r.orders)) }),
      r.voidValue > 0 && t('rapor.kayip.iptal', { tutar: tl(r.voidValue) }),
      r.compValue > 0 && t('rapor.personel.ikramZayi', { tutar: tl(r.compValue) }),
      r.discounts > 0 && t('rapor.personel.indirim', { tutar: tl(r.discounts) }),
      r.odenmezValue > 0 && t('rapor.personel.adinaOdenmez', { tutar: tl(r.odenmezValue) }),
    ]);
  const columns: Column<StaffRow>[] = [
    { key: 'ad', header: t('rapor.sekme.personel'), cell: (r) => <span className="font-medium">{kisiAdi(r.name)}</span> },
    { key: 'adisyon', header: t('rapor.adisyon'), align: 'right', cell: (r) => sayi(r.orders, dil) },
    { key: 'ciro', header: t('rapor.ciro'), align: 'right', className: 'whitespace-nowrap', cell: (r) => <span className="font-semibold">{tl(r.revenue)}</span> },
    { key: 'ortalama', header: t('rapor.hazir.ortalama'), align: 'right', hideBelow: 'lg', className: 'whitespace-nowrap', cell: avg },
    { key: 'indirim', header: t('rapor.dokum.indirim'), align: 'right', hideBelow: 'lg', className: 'whitespace-nowrap', cell: (r) => (r.discounts ? tl(r.discounts) : <Dash />) },
    { key: 'iptal', header: t('rapor.iptal'), align: 'right', className: 'whitespace-nowrap', cell: (r) => vu(r.voidValue, r.voids) },
    { key: 'ikram', header: t('rapor.personel.ikramZayiBaslik'), align: 'right', className: 'whitespace-nowrap', cell: (r) => vu(r.compValue, r.comps) },
    { key: 'odenmez', header: t('rapor.personel.adinaOdenmezBaslik'), align: 'right', className: 'whitespace-nowrap', cell: (r) => vu(r.odenmezValue, r.odenmez) },
  ];
  return (
    <ReportBody q={data} skeleton={<TableSkeleton rows={5} />}>
      {({ staff: rows }) => {
        const sum = rows.reduce(
          (a, r) => ({
            orders: a.orders + r.orders,
            revenue: a.revenue + r.revenue,
            voids: a.voids + r.voids,
            voidValue: a.voidValue + r.voidValue,
            comps: a.comps + r.comps,
            compValue: a.compValue + r.compValue,
            discounts: a.discounts + r.discounts,
            odenmez: a.odenmez + r.odenmez,
            odenmezValue: a.odenmezValue + r.odenmezValue,
          }),
          { orders: 0, revenue: 0, voids: 0, voidValue: 0, comps: 0, compValue: 0, discounts: 0, odenmez: 0, odenmezValue: 0 },
        );
        return (
          <Card flush title={t('rapor.sekme.personel')} subtitle={rows.length ? (masa ? t('rapor.personel.altMasa') : t('rapor.personel.altMagaza')) : undefined} className="overflow-hidden">
            {rows.length === 0 ? (
              <EmptyState compact icon={<Users />} title={emptyTitle(t, range, today, 'rapor.ne.personel')}>
                {emptyHint(t, range, today, t('rapor.acikKapaninca'))}
              </EmptyState>
            ) : (
              <ReportTable
                caption={t('rapor.sekme.personel')}
                rows={rows}
                rowKey={(r) => r.userId}
                columns={columns}
                foot={
                  rows.length > 1
                    ? {
                        cells: {
                          adisyon: sayi(sum.orders, dil),
                          ciro: tl(sum.revenue),
                          ortalama: avg(sum),
                          indirim: sum.discounts ? tl(sum.discounts) : <Dash />,
                          iptal: vu(sum.voidValue, sum.voids),
                          ikram: vu(sum.compValue, sum.comps),
                          odenmez: vu(sum.odenmezValue, sum.odenmez),
                        },
                        phoneMeta: cardMeta(sum),
                        phoneAside: tl(sum.revenue),
                      }
                    : undefined
                }
                phoneTitle={(r) => kisiAdi(r.name)}
                phoneMeta={cardMeta}
                phoneAside={(r) => tl(r.revenue)}
              />
            )}
          </Card>
        );
      }}
    </ReportBody>
  );
}

const SETUP = ADMIN_SECTIONS.find((s) => s.key === 'entegrasyon');

/**
 * Elle yedek: lafmaliyet Satışlar ekranına yüklenen liste. Bağlantı kuruluyken günler gün sonunda gider; liste
 * yalnız bağlantı yokken ya da lafmaliyet'teki geçiş gününden önceki aylar için (yoksa aynı satış iki kez sayılır)
 */
function ExportReport({ range, linked, onDownload, downloading }: { range: Range; linked: boolean; onDownload: () => void; downloading: boolean }) {
  const { t, dil } = useDilim();
  const site = !!useBoot().integrations.laffogatoUrl;
  // Seçenek (shot, şurup, süt) mağazada yok (KP-12): ayrı satırı da yok
  const secenek = kapiAcik('secenek', useProfil());
  const can = useCan();
  // Kurulum belge yolu değil, bağlantının kurulduğu ekran: yalnız o ekranı açabilene bağlantı
  const setup = SETUP && SETUP.perm.some((p) => can(p)) ? SETUP : null;
  return (
    <Card
      title={t('rapor.sekme.aktarim')}
      subtitle={<>{parcala(t('rapor.aktarim.alt'), { satislar: <span className="font-medium text-[var(--admin-text-soft)]">{t('rapor.aktarim.satislar')}</span> })}</>}
    >
      <div className="space-y-4 text-sm">
        {/* Listenin biçimi bir bakışta: dönem, sütunlar, girmeyenler, ayrı satır; ince kenarlı karoda (köşe 12), geniş
            ekranda etiket solda sabit sütunda, telefonda değerin üstünde */}
        <dl className="divide-y divide-[var(--admin-divider)] rounded-[var(--r-tile)] border border-line">
          {[
            [t('rapor.donem'), rangeLabel(range, dil)],
            [t('rapor.aktarim.sutunlar'), t('rapor.aktarim.sutunlarDeger')],
            [t('rapor.aktarim.girmez'), site ? t('rapor.aktarim.girmezSite') : t('rapor.aktarim.girmezKasa')],
            ...(secenek ? [[t('rapor.aktarim.ayriSatir'), t('rapor.aktarim.ayriSatirDeger')]] : []),
          ].map(([term, text]) => (
            <div key={term} className="grid gap-0.5 px-3 py-2.5 sm:grid-cols-[8.5rem_minmax(0,1fr)] sm:gap-3 sm:px-4">
              <dt className="text-[13px] text-muted">{term}</dt>
              <dd className="text-[var(--admin-text)]">{text}</dd>
            </div>
          ))}
        </dl>
        {linked && (
          <Notice tone="warn">
            {t('rapor.aktarim.bagli')}
          </Notice>
        )}
        {/* Dönem düğmenin adında kalır (ekran okuyucu), görünürde yukarıdaki satırda: uzun dönem adı telefonda düğmeyi
            karttan taşırıyordu. Telefonda düğme tam genişlikte, halka sağda */}
        <Button variant="primary" icon={<FileSpreadsheet className="size-4" />} loading={downloading} onClick={onDownload} className="max-sm:w-full max-sm:justify-between">
          {t('rapor.aktarim.indir')}
          <span className="sr-only"> ({rangeLabel(range, dil)})</span>
        </Button>
        {!linked && (
          <p className="text-xs text-muted">
            {t('rapor.aktarim.bagliDegil')}
            {setup &&
              parcala(t('rapor.aktarim.kurulum'), {
                link: (
                  <Link to={setup.to} className="font-medium text-[var(--admin-primary-ink)] underline-offset-2 hover:underline">
                    {t('rapor.aktarim.yonetim', { ad: setup.label })}
                  </Link>
                ),
              })}
          </p>
        )}
      </div>
    </Card>
  );
}
