import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  ArrowRightLeft,
  Ban,
  Check,
  ChevronRight,
  CircleDollarSign,
  Droplets,
  Gift,
  HandCoins,
  Merge,
  MonitorUp,
  MoreHorizontal,
  MoreVertical,
  PackageX,
  Percent,
  Plus,
  Printer,
  RefreshCw,
  RotateCcw,
  Send,
  ShoppingBag,
  Split,
  StickyNote,
  TableProperties,
  Trash2,
  UserRound,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { COMP_KINDS, compReasonsOf } from '@shared/comp';
import { tl, tlShort } from '@shared/money';
import { fmtElapsed, fmtTime } from '@shared/time';
import type { CompKind, FloorStateDTO, OrderDTO, ProductDTO, Size } from '@shared/types';
import { SoldOutDialog } from '@/components/SoldOutDialog';
import { Button, buttonClass, IconButton } from '@/components/ui/Button';
import { confirmDialog } from '@/components/ui/Confirm';
import { Modal } from '@/components/ui/Modal';
import { Segmented, Textarea, Toggle } from '@/components/ui/Field';
import { Badge, type BadgeTone, EmptyState, ErrorState, PageLoading } from '@/components/ui/misc';
import { AdisyonAsamasi } from '@/components/PlatformStageRetry';
import { printAfterComp } from '@/lib/after-payment';
import { errorMessage, get, patch, post, put } from '@/lib/api';
import { useAuth, useCan } from '@/lib/auth';
import { soldOutDefault, useBoot } from '@/lib/boot';
import { claimSend, dropBatch, newBatchId, type PendingLine, queueBatch, releaseSend, restoreLines, returnBatch, unreachable, useBatch, useCart, usePending } from '@/lib/cart';
import { batchBody } from '@/lib/outbox';
import { cn } from '@/lib/cn';
import { joinMeta } from '@/lib/text';
import { previewTotals } from '@/lib/estimate';
import { type DilAnahtari, parcala, useDilDegeri, useT } from '@/lib/dil';
import { useMediaQuery, useTick } from '@/lib/hooks';
import { BillReceipt, printNow, satisGunuIsareti } from '@/lib/print';
import { toast } from '@/lib/toast';
import { menuyuYenile } from '@/lib/menuYenile';
import { cevir } from '@shared/dil';
import { fisDili } from '@shared/profil';
import { type EkranAdi, ekranAdiniHatirla, hatirlananEkranAdi, KASA_PC, musteriEkraniYolu, musteriPencereAdi, sendDisplay, useCustomerDisplay, useDisplayCode } from '@/lib/display';
import { CartPanel } from './CartPanel';
import { CustomerModal } from './CustomerModal';
import { OnlineOrderBar } from './OnlineOrderBar';
import { OdenmezModal } from './OdenmezModal';
import { OptionsModal } from './OptionsModal';
import { PaymentModal } from './PaymentModal';
import { ProductPanel } from './ProductPanel';
import { ReadyBar } from './ReadyBar';
import { GuestsModal, MoveModal, OrderDiscountModal, ReasonModal, TransferModal } from './TableOps';
import { useOrder } from './useOrder';
import { REMOTE } from '@/lib/remote';
import { openCounterSale } from '@/lib/counter';
import { asksNumarator, callFor, callText, holdsUntilPaid, isCounterFirst, showsTables } from '@shared/service-mode';
import { useSetNavOrigin } from '@/lib/nav';
import { useServiceMode } from '@/lib/serviceMode';
import { NumaratorModal } from './NumaratorModal';
import { appUrl } from '@/lib/demo';
import { PlatformBadge } from '@/components/PlatformBadge';
import { cagriAdi, compAlt, compBitti, compIpucu, compKapat, compOnay, etiketAdi, masaNoAdi, siparisNotu, turAdi } from '@/lib/kafe-dil';
import { RoomBox } from './RoomBox';
import { useEk, useKapi } from '@/lib/profilKapisi';
/**
 * Mağaza kasasının satış ekranı ayrı parça (KP-15a): kafe kasası ve AsilPOS Uzaktan bu ekranın paketini indirirken satış
 * ekranını ve okuyucu katmanını taşımaz
 */
const PerakendeSatis = lazy(() => import('./perakende/PerakendeSatis'));

type Dialog = null | 'tukendi' | 'menu' | 'ekran' | 'odeme' | 'tasi' | 'bol' | 'indirim' | 'kisi' | 'iptal' | CompKind | 'yenidenac' | 'not' | 'musteri' | 'cikis' | 'numarator';

/** İşlemler menüsündeki ciro dışı kapanış ikonları (ödeme ekranıyla aynı) */
const COMP_ICON: Record<CompKind, React.ReactNode> = { ikram: <Gift className="size-5" />, odenmez: <HandCoins className="size-5" />, zayi: <Droplets className="size-5" /> };

/** İşlemler menüsünün bölümleri: adisyonun kendisi, ciro dışı kapanış, ekranlar; yıkıcı eylem en altta, çizgiyle ayrı */
type MenuGroup = 'adisyon' | 'ciro' | 'ekran' | 'tehlike';
const MENU_GROUPS: [MenuGroup, DilAnahtari | null][] = [
  ['adisyon', 'siparis.grup.adisyon'],
  ['ciro', 'siparis.grup.ciro'],
  ['ekran', 'siparis.grup.ekran'],
  ['tehlike', null],
];

/**
 * Ödeme düğmesinin yazısı. Dar hesap kartında (telefon, tablet) eylem küçük, tutar altında: büyük tutar da kapsülün
 * içinde kalır. Bilgisayarda tek satır ("Öde · ₺580,00"). Ayraç dar ekranda yalnız ekran okuyucuda kalır: düğmenin adı
 * her boyda "Öde · ₺580,00"
 */
function PayLabel({ action, amount, inline }: { action: string; amount: number; inline?: boolean }) {
  // Satırın tamamını alan düğmede (inline) her boyda tek satır
  return (
    <span className={cn('flex min-w-0 items-center leading-tight', inline ? 'flex-row gap-1' : 'flex-col lg:flex-row lg:gap-1')}>
      <span className={cn(!inline && 'max-lg:text-[13px] max-lg:font-medium')}>
        {action}
        <span className={cn(!inline && 'max-lg:sr-only')}> ·</span>
      </span>
      <span className="tabular">{tl(amount)}</span>
    </span>
  );
}

/**
 * `/adisyon/:id`: mağaza kasasında (profil `perakende`) satış ekranı (KP-15a, ./perakende/PerakendeSatis.tsx), kafe
 * kasasında ve AsilPOS Uzaktan'da bugünkü adisyon ekranı (aşağıda, değişmeden). Adres aynı: fiş, Uzaktan ve sipariş
 * listesinin bağlantıları iki kasada da çalışır
 */
export default function OrderPage() {
  return useEk('magazaSatis') ? (
    <Suspense fallback={<PageLoading />}>
      <PerakendeSatis />
    </Suspense>
  ) : (
    <KafeAdisyon />
  );
}

function KafeAdisyon() {
  const { id = '' } = useParams();
  const boot = useBoot();
  // Bar ekranı ve "Bara gönder" (Yönetim › Ayarlar): kapalıyken kalemler bara gitmez, düğmeler "Kaydet" der
  const barOn = boot.settings.barEnabled !== false;
  const can = useCan();
  const navigate = useNavigate();
  const qc = useQueryClient();
  // Tablet dikeyde de ürünler ve adisyon yan yana (impeccable adapt: tablette liste + ayrıntı)
  const wide = useMediaQuery('(min-width: 768px)');
  const now = useTick(30_000);
  const t = useT();
  const dil = useDilDegeri();
  const { order, isLoading, isError, error, refetch, isFetching, act } = useOrder(id);
  const pending = usePending(id);
  const waitingBatch = useBatch(id);
  const waitingCount = waitingBatch?.lines.reduce((a, l) => a + l.qty, 0) ?? 0;
  const cart = useCart();
  const [tab, setTab] = useState<'menu' | 'adisyon'>(REMOTE ? 'adisyon' : 'menu');
  const [dialog, setDialog] = useState<Dialog>(null);
  /** Kalem işlemlerinden "Taşı": taşıma penceresi bu kalem seçili açılır */
  const [moveItem, setMoveItem] = useState<{ itemId: string; qty: number } | null>(null);
  const [options, setOptions] = useState<{ product: ProductDTO; size: Size; editing: PendingLine | null } | null>(null);
  const [sending, setSending] = useState(false);
  const [noteText, setNoteText] = useState('');
  const [savingNote, setSavingNote] = useState(false);
  const mode = useServiceMode();
  // Şube profilinin kapısı (KP-12): mağazada masa işlemleri yok
  const masaAcik = useKapi('masa');
  // Yarı self servis: masa no / numaratör bir kez sorulur; "Numarasız devam" denen adisyonda yeniden sorulmaz
  const numaratorAsked = useRef(new Set<string>());
  // Gönderim akışı tek seferlik: masa no kaydedilirken ya da kalemler giderken ikinci basış kalemi yinelemez
  const flowBusy = useRef(false);
  const [afterNumarator, setAfterNumarator] = useState<null | 'send' | 'pay'>(null);
  // Telefonda ürünler ve sepet arasında geçiş odağı kaybetmesin: basılan düğme görünümle sökülür, odak öteki görünümün
  // geçiş düğmesine geçer (sepette "Ürün ekle", ürünlerde sepet çubuğu)
  const cartBarRef = useRef<HTMLButtonElement>(null);
  const addProductRef = useRef<HTMLButtonElement>(null);
  const focusOnSwitch = useRef(false);
  const showView = (next: 'menu' | 'adisyon') => {
    if (next !== tab) focusOnSwitch.current = true;
    setTab(next);
  };
  useEffect(() => {
    if (!focusOnSwitch.current) return;
    focusOnSwitch.current = false;
    (tab === 'adisyon' ? addProductRef : cartBarRef).current?.focus();
  }, [tab]);
  // Telefonda bildirim alttaki eylem bloğunun (hızlı işlemler ve eylem şeridi ya da sepet çubuğu) üstünde durur: bloğun
  // boyu html'de --action-bar-h (lib/toast.tsx); şerit bir ya da iki satır, hızlı işlemli ya da değil. Blok sökülünce silinir
  const measureActionBar = useCallback((el: HTMLDivElement | null) => {
    if (!el || typeof ResizeObserver === 'undefined') return;
    const root = document.documentElement;
    const ro = new ResizeObserver(() => root.style.setProperty('--action-bar-h', `${Math.ceil(el.getBoundingClientRect().height)}px`));
    ro.observe(el);
    return () => {
      ro.disconnect();
      root.style.removeProperty('--action-bar-h');
    };
  }, []);

  const table = useMemo(() => boot.tables.find((t) => t.id === order?.tableId), [boot.tables, order?.tableId]);
  const pendingCount = pending.reduce((a, l) => a + l.qty, 0);
  // Müşteri ekranı (bu cihaz yansıtıyorsa): kalemler ve gönderilmemişler dahil tahmini tutar
  const [displayCode, setDisplayCode] = useDisplayCode();
  const call = order ? callFor(order, mode) : null;
  // Müşterinin gördüğü etiket şubenin dilinde
  const subeDili = fisDili(boot.profil);
  const displayLabel = order ? (table?.name ?? (call ? cevir(subeDili, call.kind === 'masa' ? 'fis.masaNo' : 'siparisler.no', { no: call.value }) : cevir(subeDili, `acikSatis.tur.${order.type}`))) : '';
  // Yansıtılan ekran bu sayfanın tercihi: İşlemler › Müşteri ekranı'ndan açılan ekran bu adisyonda başlar
  useCustomerDisplay(boot, order, pending, displayLabel, displayCode);
  // Gün sonu penceresinin açık adisyon listesinden açıldı (Kasa › Gün sonu (Z)): dönüş oraya, pencere kaldığı yerden
  const from = (useLocation().state as { from?: unknown } | null)?.from;
  const fromDayClose = from === 'gunsonu';
  // Yönetim › Yazarkasa POS'un "cihazda sonucu beklenen hesaplar"ından açıldı: dönüş oraya
  const fromOkc = from === 'yazarkasa';
  // Menüde geldiği ekran etkin görünür (rayda ve alt sekmede): masa adisyonu Masalar, self modda tezgâh satışı Tezgâh
  // satışı, gerisi Siparişler; gün sonundan gelende Kasa
  useSetNavOrigin(order ? (fromDayClose ? '/kasa' : fromOkc ? '/yonetim' : order.tableId ? '/masalar' : order.type === 'tezgah' && isCounterFirst(mode) ? '/satis' : '/siparisler') : null);
  const me = useAuth((s) => s.me);
  const hasItems = !!order?.items.some((i) => !i.voided);
  // Kalemsiz, ödemesiz açık adisyon (masa açıldı, sipariş yok; boş tezgâh satışı): eylem şeridi aşağıda. Çalışan oda
  // sayacı boş sayılmaz (ücret işler)
  const blank = !!order && order.status === 'acik' && order.source !== 'laffogato' && !REMOTE && !hasItems && !pending.length && order.paid === 0 && !order.room;
  // Boş masa adisyonunun düğmesi masadaki öteki hesaplara göre adlanır (sharesTable, aşağıda): masa planı yalnız o zaman
  // ve güncel sorulur. Önbellek sayfa yeniden yüklenince ya da Patron'dan açılınca boştur, Masalar kapalıyken eskir
  const floor = useQuery({ queryKey: ['floor'], queryFn: () => get<FloorStateDTO>('/floor'), enabled: blank && !!order?.tableId && can('siparis.al') });

  // Bekleyen gönderim (kasaya ulaşılamadı) kasa dönünce kendiliğinden gider: uygulama düzeyindeki döngü (src/lib/outbox.ts,
  // AppShell), adisyondan çıkılsa da. Burada ayrı döngü yok: ikisi aynı anda göndermesin

  if (isLoading) return <PageLoading />;
  if (!order) {
    const home = (
      <Link to="/" className={buttonClass('secondary', 'sm')}>
        {t('siparis.anaEkran')}
      </Link>
    );
    return (
      <div className="grid h-full place-items-center p-6">
        {/* Bağlantı hatası "bulunamadı" diye okunmasın: hata ise yeniden dene, yoksa ana ekrana */}
        {isError && !(error && 'status' in error && error.status === 404) ? (
          <ErrorState title={t('siparis.alinamadi')} error={error} retrying={isFetching} onRetry={() => void refetch()} action={home} />
        ) : (
          <EmptyState title={t('siparis.bulunamadi')} action={home}>
            {t('siparis.bulunamadiMetin')}
          </EmptyState>
        )}
      </div>
    );
  }

  const isOpen = order.status === 'acik';
  const isOnline = order.source === 'laffogato';
  const editable = !REMOTE && isOpen && !isOnline && can('siparis.al');
  const due = order.total - order.paid;
  const backPath = fromDayClose ? '/kasa?gunsonu=1' : fromOkc ? '/yonetim/yazarkasa' : order.tableId ? '/masalar' : '/siparisler';
  // Başlıkta en önemli bilgi: masa, yoksa numaratör (siparişin gideceği masa), yoksa tip ve ad; tip künye satırına iner
  const title =
    order.tableName ??
    (isOnline
      ? etiketAdi(order.extLabel ?? 'Online')
      : order.numarator
        ? masaNoAdi(order.numarator)
        : order.type === 'tezgah'
          ? turAdi('tezgah')
          : `${turAdi(order.type === 'gelal' ? 'gelal' : 'paket')}${order.deliveryName ? ` · ${order.deliveryName}` : ''}`);
  const titleType = !order.tableName && !isOnline && order.numarator ? `${turAdi(order.type)}${order.deliveryName ? ` · ${order.deliveryName}` : ''}` : null;
  const orderNo = isOnline ? (order.extNo ?? order.no) : order.no;
  const titleBadge = order.platform ? <PlatformBadge platform={order.platform} code={order.platformCode} className="shrink-0" /> : null;

  const quickAdd = (p: ProductDTO, size: Size) => {
    // Varsayılan seçeneği tükendi (normal süt bitti): pencere açılır, kasiyer başkasını seçer
    if (soldOutDefault(boot, p)) return setOptions({ product: p, size, editing: null });
    cart.add(order.id, { productId: p.id, size, qty: 1, options: [], note: '' });
    if (navigator.vibrate) navigator.vibrate(8);
  };

  /**
   * Gönderilmemiş satırları sunucuya yazar. `hold`: tezgâh satışında "Öde" yolu; kalemler ödeme bekler, ödeme alınınca
   * (adisyon kapanınca) bara gider. "Bara gönder" hemen gönderir
   */
  const send = async (hold = false): Promise<boolean> => {
    // Kasaya ulaşamayan önceki gönderim önce, aynı kimlik ve satırlarla (sunucu bir kez yazar); yenisi ondan sonra. Kuyruktaki
    // satırlar sepette değil (queueBatch): sepette sonradan silinen ya da azaltılan satır onu değiştirmez
    const waiting = useCart.getState().batches?.[order.id];
    const lines = waiting?.lines ?? pending;
    if (!lines.length) return false;
    // Arka plan döngüsü bu adisyonu şu an gönderiyor: ikinci istek gitmez
    if (!claimSend(order.id)) return false;
    const batch = waiting ?? { id: newBatchId(), ad: `${order.tableName ?? (order.numarator ? masaNoAdi(order.numarator) : turAdi(order.type))} #${orderNo}`, lines, hold, at: Date.now() };
    // Yalnız gönderilen adetler sepetten düşer: istek sürerken eklenen ya da "Geri al"la geri konan satır beklemede kalır
    const sent = new Map(lines.map((l) => [l.key, l.qty]));
    const count = lines.reduce((a, l) => a + l.qty, 0);
    // Pencerenin önseçtiği, sonra tükenen Normal süt gitmez: o grup boş gider, sunucu süt yazmaz (gitse 409 alır, bütün
    // satırlar takılırdı)
    setSending(true);
    let queued = false;
    let res: OrderDTO | null = null;
    try {
      res = await act(async (pin) => {
        try {
          return await post<OrderDTO>(`/orders/${order.id}/items`, batchBody(boot, batch, pin));
        } catch (e) {
          // Kasa yeniden başlıyor ya da Wi-Fi koptu: satırlar tablette bekler, bağlantı gelince kendiliğinden gider
          if (unreachable(e)) {
            queued = true;
            return null as unknown as OrderDTO;
          }
          throw e;
        }
      });
    } finally {
      releaseSend(order.id);
      setSending(false);
    }
    if (queued) {
      if (!waiting) {
        queueBatch(order.id, batch);
        toast.warn(t('siparis.kasayaUlasilamadi'));
      }
      return false;
    }
    // Kasa reddetti (ör. ürün tükendi): bekleyen kayıt düşer, satırlar sepette kalır (kuyruktaysa sepete döner), düzeltip
    // yeniden gönderilir
    if (!res) {
      if (waiting) returnBatch(order.id, waiting);
      return false;
    }
    if (waiting) dropBatch(order.id, waiting.id);
    // Ödeme bekleyende bildirim yok: ödeme penceresi açılır, bara ödeme alınınca gider. Bar kapalıysa "kaydedildi"
    if (!batch.hold) toast.ok(barOn ? t(count === 1 ? 'siparis.gonderildiTek' : 'siparis.gonderildi', { sayi: count }) : t(count === 1 ? 'siparis.kaydedildiTek' : 'siparis.kaydedildi', { sayi: count }));
    if (!waiting) cart.consume(order.id, sent);
    qc.invalidateQueries({ queryKey: ['kitchen'] });
    if (!wide) showView('adisyon');
    return true;
  };

  // Tezgâhta tek ekran: "Öde" kalemleri ödeme bekleyen olarak yazar ve ödemeyi açar; ödeme alınınca kalemler kendiliğinden
  // bara gider, satış kapanınca ekran yeni satışa hazırdır ("Bara gönder" hemen gönderir)
  const counter = order.type === 'tezgah' && !isOnline;
  // Kapanınca tezgâhta yeni satış açılır; gün sonu ve yazarkasa listesinden açılan adisyon geldiği yere döner
  const saleAfterClose = counter && !fromDayClose && !fromOkc;
  const holdOnPay = holdsUntilPaid(order);
  // Yarı self servis: tezgâh satışında gönderimden önce masa no / numaratör (bar fişine numara yerine o yazılır)
  const numaratorOn = asksNumarator(mode) && counter;
  const promptNumarator = (next: 'send' | 'pay') => {
    if (!numaratorOn || order.numarator || numaratorAsked.current.has(order.id)) return false;
    setAfterNumarator(next);
    setDialog('numarator');
    return true;
  };
  const once = async (fn: () => Promise<void>) => {
    if (flowBusy.current) return;
    flowBusy.current = true;
    setSending(true);
    try {
      await fn();
    } finally {
      flowBusy.current = false;
      setSending(false);
    }
  };
  const sendAndPay = () =>
    once(async () => {
      if (promptNumarator('pay')) return;
      if (await send(holdOnPay)) setDialog('odeme');
    });
  const sendOnly = () =>
    void once(async () => {
      if (promptNumarator('send')) return;
      await send();
    });
  const saveNumarator = (value: string | null) => once(() => saveNumaratorNow(value));
  const saveNumaratorNow = async (value: string | null) => {
    numaratorAsked.current.add(order.id);
    const next = afterNumarator;
    setAfterNumarator(null);
    setDialog(null);
    if (value !== order.numarator) {
      // Satış akışında ayrı bildirim yok (ödeme ekranı masayı gösterir); düzenlemede onay
      const res = await act(() => put<OrderDTO>(`/orders/${order.id}/numarator`, { numarator: value }), next ? undefined : value ? t('siparis.masaNoYazildi', { masa: masaNoAdi(value) }) : t('siparis.masaNoKaldirildi'));
      if (!res && next) return;
    }
    if (next === 'pay') {
      if (await send(holdOnPay)) setDialog('odeme');
    } else if (next === 'send') await send();
  };
  const nextSale = async () => {
    try {
      const next = await openCounterSale();
      navigate(`/adisyon/${next.id}`, { replace: true });
    } catch {
      navigate(backPath);
    }
  };

  // Gönderilmemişleri silmek geri alınabilir: onay penceresi yerine bildirimde "Geri al" (6 sn)
  // Gönderim sürerken silinmez: bara giden kalemler "Geri al" ile yeniden bekleyen satır olmasın
  const discardPending = () => {
    if (sending) return;
    const saved = pending;
    const orderId = order.id;
    cart.clear(orderId);
    toast.ok(t(pendingCount === 1 ? 'siparis.urunSilindiTek' : 'siparis.urunSilindi', { sayi: pendingCount }), {
      action: { label: t('siparis.geriAl'), run: () => useCart.setState((st) => ({ byOrder: { ...st.byOrder, [orderId]: restoreLines(st.byOrder[orderId] ?? [], saved) } })) },
    });
  };

  const goBack = () => {
    if (pending.length) return setDialog('cikis');
    navigate(backPath);
  };

  const printBill = async () => {
    const res = await act(() => post<OrderDTO>(`/orders/${order.id}/bill`));
    if (!res) return;
    // Başka günün adisyonu (Siparişler'den açılan kapanmış adisyon): o günün eğitim işareti, fişin damgası (`satisGunuIsareti`)
    let trainingDay: boolean | undefined;
    try {
      trainingDay = await satisGunuIsareti(boot, res);
    } catch (e) {
      toast.err(errorMessage(e));
      return;
    }
    printNow(<BillReceipt order={res} boot={boot} sizeLabel={(s) => boot.settings.sizeLabels[s as 'M' | 'L'] ?? s} trainingDay={trainingDay} />);
  };

  // Tutarı sıfır, kalemi olan adisyon (hepsi ikram ya da tam indirim): "Ödeme · ₺0,00" yerine kapanış; tezgâhta sonra
  // yeni satış (ödemeyle kapanan satış gibi). Sunucu sipariş yetkisi ister (editable). Çalışan oda sayacının ücreti henüz
  // tutarda değil: o zaman ödeme yolu kalır; gönderilmemiş satır da tutarı değiştirir. Kalemi hiç kalmamış adisyon
  // kapanmaz, boşaltılır (aşağıda, iptal olarak)
  const zeroClose = editable && hasItems && due <= 0 && !order.room && !pending.length;
  const closeZero = () =>
    void once(async () => {
      const done = await act(() => post<OrderDTO>(`/orders/${order.id}/close`), t('siparis.kapandiBildirim'));
      if (!done) return;
      cart.clear(order.id);
      // Tahsilat yok: müşteri ekranı teşekkür etmez, hoş geldinize döner (ödeme penceresinin ciro dışı kapanışı gibi). Yeni
      // satışta sayfa kaldırılmaz, boş satış da ekrana bir şey göndermez: kapanan adisyon ekranda kalırdı
      sendDisplay(displayCode, { kind: 'idle' });
      if (saleAfterClose) await nextSale();
      else navigate(backPath);
    });

  // Adisyon indirimi sunucudaki ara toplama uygulanır: gönderilmemiş satırlar önce yazılır (ödeme gibi; tezgâhta ödeme
  // bekleyen olarak), yoksa pencere "Ara toplam ₺0,00" der ve sunucu boş adisyona indirim vermez
  const openDiscount = () =>
    void once(async () => {
      if (pending.length && !(await send(holdOnPay))) return;
      setDialog('indirim');
    });
  // Ödemesi alınmış (yeniden açılmış, tamamı ödenmiş) adisyonda ödeme iptali ödeme penceresindeki "Alınan ödemeler"de;
  // ödenecek tutar yokken "Öde" kapalı olduğundan pencereye buradan girilir. İptal yetkisi ve onayı pencerede aynı
  const refundEntry = isOpen && !isOnline && !REMOTE && (can('odeme.iade') || can('odeme.al')) && due <= 0 && order.payments.some((p) => !p.refundedAt);

  // Ciro dışı kapanış sunucudaki kalemlere uygulanır: gönderilmemiş satırlar önce gönderilir ya da silinir (sessizce düşmesin)
  const compable = editable && order.paid === 0 && !order.room && (pending.length > 0 || order.items.some((i) => !i.voided && !i.complimentary));
  // uyari-kodsuz: form
  const compAll = (kind: CompKind) => (pending.length ? toast.warn(t('siparis.onceGonder')) : setDialog(kind));
  const menuItems: { group: MenuGroup; icon: React.ReactNode; label: string; hint?: string; onClick: () => void; show: boolean; danger?: boolean }[] = [
    // Masa taşıma, birleştirme, hesap bölme ve kalem taşıma masa kavramı: mağaza şubesinde yok (KP-12; sunucu da 403)
    { group: 'adisyon', icon: <Merge className="size-5" />, label: t('siparis.masaTasi'), onClick: () => setDialog('tasi'), show: editable && masaAcik },
    { group: 'adisyon', icon: <Split className="size-5" />, label: t('siparis.hesabiBol'), onClick: () => setDialog('bol'), show: editable && masaAcik && order.items.some((i) => !i.voided) },
    { group: 'adisyon', icon: <Percent className="size-5" />, label: order.discountType ? t('siparis.indirimDegistir') : t('siparis.indirimEkle'), onClick: openDiscount, show: editable },
    // Kişi sayısı yalnız masada anlamlı (raporlar da yalnız masa adisyonunun kişisini sayar)
    { group: 'adisyon', icon: <Users className="size-5" />, label: t('siparis.kisiSayisi', { sayi: order.guests }), onClick: () => setDialog('kisi'), show: editable && order.type === 'masa' },
    { group: 'adisyon', icon: <UserRound className="size-5" />, label: order.customer ? t('siparis.musteri', { ad: order.customer.name }) : t('siparis.musteriEkle'), hint: boot.integrations.localStamps ? t('siparis.musteriDamga') : t('siparis.musteriGecmis'), onClick: () => setDialog('musteri'), show: isOpen && !isOnline },
    {
      group: 'adisyon',
      icon: <TableProperties className="size-5" />,
      label: order.numarator ? t('siparis.masaNo', { no: order.numarator }) : t('siparis.masaNoGir'),
      hint: t('siparis.masaNoIpucu'),
      onClick: () => setDialog('numarator'),
      show: !REMOTE && !isOnline && (order.type === 'tezgah' || order.type === 'gelal') && (order.status === 'acik' || order.status === 'kapali') && (asksNumarator(mode) || !!order.numarator),
    },
    { group: 'adisyon', icon: <StickyNote className="size-5" />, label: order.note ? t('siparis.notDegistir') : t('siparis.notEkle'), onClick: () => { setNoteText(order.note ?? ''); setDialog('not'); }, show: editable },
    { group: 'adisyon', icon: <Printer className="size-5" />, label: t('siparis.hesapYazdir'), onClick: printBill, show: !isOnline && order.items.some((i) => !i.voided) },
    { group: 'adisyon', icon: <CircleDollarSign className="size-5" />, label: t('siparis.adisyonuKapat'), hint: t('siparis.tutarYok'), onClick: closeZero, show: zeroClose },
    { group: 'adisyon', icon: <Wallet className="size-5" />, label: t('siparis.alinanOdemeler'), hint: t('siparis.odemeIptalIcin'), onClick: () => setDialog('odeme'), show: refundEntry },
    { group: 'adisyon', icon: <RotateCcw className="size-5" />, label: t('siparis.yenidenAc'), hint: t('siparis.yetkiliOnayi'), onClick: () => setDialog('yenidenac'), show: order.status === 'kapali' && !isOnline },
    // Ciro dışı kapanış (ikram, ödenmez, zayi): ödeme alınmamış adisyonun bütün kalemleri (kısmen ödenmişte kalan kalem kalem yazılır)
    ...COMP_KINDS.map((kind) => ({ group: 'ciro' as const, icon: COMP_ICON[kind], label: compKapat(kind), hint: compIpucu(kind), onClick: () => compAll(kind), show: compable })),
    { group: 'ekran', icon: <MonitorUp className="size-5" />, label: displayCode ? t('siparis.ekranAcik') : t('siparis.ekran'), hint: t('siparis.ekranIpucu'), onClick: () => setDialog('ekran'), show: !isOnline },
    { group: 'ekran', icon: <PackageX className="size-5" />, label: t('siparis.tukenen'), hint: t('siparis.tukenenIpucu'), onClick: () => setDialog('tukendi'), show: can('urun.tukendi') || can('menu.yonet') },
    // Her kullanıcı (yalnız okur; sunucu 30 sn'de bir kabul eder): sitede ya da Asil yönetim panelinde az önce yapılan değişiklik hemen gelir
    { group: 'ekran', icon: <RefreshCw className="size-5" />, label: t('siparis.menuyuYenile'), hint: t('siparis.menuyuYenileIpucu'), onClick: () => void menuyuYenile(qc), show: !REMOTE && !!boot.integrations.menuYenile },
    { group: 'tehlike', icon: <Ban className="size-5" />, label: t('siparis.iptalEt'), hint: t('siparis.iptalIpucu'), onClick: () => setDialog('iptal'), show: editable && order.paid === 0, danger: true },
  ];
  const menuSections = MENU_GROUPS.map(([group, label]) => ({ group, label: label && t(label), items: menuItems.filter((m) => m.show && m.group === group) })).filter((s) => s.items.length > 0);

  // Durum çipleri: başlığın altında, bir bakışta (kapanmış, iptal, birleşmiş; hesap yazdırıldı, kısmen ödendi, bölündü).
  // Gönderilmemiş ürün çip değil: sepetin "Gönderilmedi" grubu ve "Bara gönder (N)" söyler (sade ekran, tek uyarı).
  // Online siparişin "Sitede ödendi"si hemen altındaki mor şeritte, burada yinelenmez
  const chips: { key: string; tone: BadgeTone; label: string }[] = [
    ...(order.status !== 'acik'
      ? [{ key: 'durum', tone: (order.status === 'kapali' ? 'green' : order.status === 'iptal' ? 'red' : 'neutral') as BadgeTone, label: order.status === 'kapali' ? t('siparis.durum.kapandi') : order.status === 'iptal' ? t('siparis.durum.iptal') : t('siparis.durum.birlesti') }]
      : []),
    ...(isOpen && !isOnline && order.billPrintedAt ? [{ key: 'hesap', tone: 'warn' as const, label: t('siparis.cip.hesapYazdirildi') }] : []),
    ...(isOpen && order.paid > 0 && due > 0 ? [{ key: 'kismen', tone: 'pink' as const, label: t('siparis.cip.kismen') }] : []),
    ...(isOpen && order.split ? [{ key: 'bolundu', tone: 'neutral' as const, label: t('siparis.cip.bolundu', { sayi: order.split.people }) }] : []),
  ];
  // Başlık: Gabarito masa adı ve numara; künye (kişi, garson, açılış saati ve süresi, müşteri, not); durum çipleri
  const header = (
    // Telefonda tam ekran: ana ekrandan açılan uygulamada çentik ve durum çubuğu payı
    <div className="border-b border-[var(--admin-divider)] bg-surface px-2 pb-3 pt-[max(0.5rem,env(safe-area-inset-top))] md:px-3 md:pt-3">
      <div className="flex items-start gap-1.5">
        <IconButton label={t('siparis.geri')} onClick={goBack}>
          <ArrowLeft className="size-5" />
        </IconButton>
        <div className="min-w-0 flex-1 pt-1">
          <div className="flex min-w-0 items-baseline gap-2">
            {titleBadge && <span className="self-center">{titleBadge}</span>}
            {/* Masanın adı adisyonun en iri yazısı: Gabarito kalın, sıkı aralık */}
            <h1 className="min-w-0 truncate font-headline text-2xl font-bold leading-tight tracking-[-0.035em] lg:text-[28px]">{title}</h1>
            <span className="tabular shrink-0 text-[13px] text-muted">#{orderNo}</span>
          </div>
          {/* Künye: boş parça düşer ("—" ve "0 dk" yok); kişi sayısı yalnız masada anlamlı */}
          <div className="mt-0.5 truncate text-xs text-muted">
            {joinMeta([
              titleType,
              order.type === 'masa' && t(order.guests === 1 ? 'siparis.kisiTek' : 'siparis.kisi', { sayi: order.guests }),
              order.waiterName,
              t('siparis.acilis', { saat: fmtTime(order.openedAt) }),
              isOpen && now - order.openedAt >= 60_000 && fmtElapsed(order.openedAt, now, dil),
              order.customer?.name,
              order.note && t('siparis.not', { not: siparisNotu(order.note) }),
            ])}
          </div>
          {chips.length > 0 && (
            <div className="mt-1.5 flex flex-wrap gap-1">
              {chips.map((c) => (
                <Badge key={c.key} tone={c.tone}>
                  {c.label}
                </Badge>
              ))}
            </div>
          )}
        </div>
        {!REMOTE && (
          // Telefonda İşlemler başlıkta (ürünler görünümünde de erişilir); tablet ve bilgisayarda hızlı işlemlerin sonunda
          <div className="md:hidden">
            <IconButton label={t('siparis.islemler')} onClick={() => setDialog('menu')}>
              <MoreVertical className="size-5" />
            </IconButton>
          </div>
        )}
      </div>
    </div>
  );

  // Boş adisyonda (blank, yukarıda) devre dışı "Hesap" ve "Ödeme · ₺0,00" çizilmez. Masada tek eylem masayı boşaltmak
  // (sunucu boş adisyonu nedensiz kapatır, kayda "boş adisyon kapatıldı" yazar); tezgâhta şerit yok, boş durum yeter.
  // Masada başka adisyon da varsa (ayrı hesap) masa boşalmaz, yalnız bu boş hesap kapanır. Masa planı henüz gelmediyse
  // söz nötr ("Boş hesabı kapat"): masa dolu kalırken "Masa boşaltıldı" denmesin
  const tableChecks = order.tableId ? floor.data?.tables[order.tableId] : undefined;
  const sharesTable = !!order.tableId && (!floor.data || (tableChecks ?? []).some((o) => o.id !== order.id));
  const isRoom = table?.kind === 'oda';
  const place = table?.name ?? (isRoom ? t('siparis.oda') : t('siparis.masa'));
  const [blankLabel, blankAsk, blankDone] =
    order.type !== 'masa'
      ? [t('siparis.bosSiparis'), t('siparis.bosSiparisSoru'), t('siparis.siparisKapatildi')]
      : sharesTable
        ? [t('siparis.bosHesap'), t('siparis.bosHesapSoru'), t('siparis.hesapKapatildi')]
        : isRoom
          ? [t('siparis.odayiBosalt'), t('siparis.bosaltilsinMi', { yer: place }), t('siparis.odaBosaltildi')]
          : [t('siparis.masayiBosalt'), t('siparis.bosaltilsinMi', { yer: place }), t('siparis.masaBosaltildi')];
  // Başkasının adisyonunda önce sorulur: başka bir cihazda girilen ya da "Bu cihazda beklesin" denen ürünler bu cihazdan
  // görünmez; boşaltılınca o cihazın Gönder'i "Bu adisyon kapalı" alır, sipariş yeniden girilir. Kendi adisyonunda
  // (yanlış masa açıldı) tek dokunuş
  const ownCheck = !!me && order.waiterId === me.id;
  const clearBlank = async () => {
    if (flowBusy.current) return;
    if (
      !ownCheck &&
      !(await confirmDialog({
        title: blankAsk,
        body: order.waiterName ? t('siparis.baskaCihaz', { ad: order.waiterName }) : t('siparis.baskaCihazAdsiz'),
        confirmLabel: blankLabel,
      }))
    )
      return;
    await once(async () => {
      const done = await act(() => post<OrderDTO>(`/orders/${order.id}/cancel`, { reason: '' }), blankDone);
      if (done) navigate(backPath);
    });
  };
  const backButton = (
    <Button size="lg" block icon={<ArrowLeft className="size-4" />} onClick={() => navigate(backPath)}>
      {fromDayClose ? t('siparis.gunSonunaDon') : fromOkc ? t('siparis.yazarkasayaDon') : order.tableId ? t('siparis.masalaraDon') : t('siparis.sipariseDon')}
    </Button>
  );
  // Gönderilmemişleri silmek: kare çöp kutusu (geri alınabilir); birincil düğme satırın kalanını alır
  const discardButton = (
    <IconButton label={t('siparis.gonderilmemisSil')} variant="secondary" size="lg" disabled={sending} onClick={discardPending}>
      <Trash2 className="size-4" />
    </IconButton>
  );
  // Tek birincil eylem mürekkep "Öde · ₺X" (gönderilmemiş varsa önce gönderir); gönderilmemiş kalem varken ikincil
  // "Bara gönder (N)". Ödeme alamayan (garson) için birincil eylem göndermek ya da hesabı yazdırmak. Tutar gönderilmemişler
  // dahil tahmini (sunucu gönderince yeniden hesaplar). Izgara izleri en küçük 0: büyük tutar da kartın içinde kalır
  const canPay = can('odeme.al');
  const payNow = (previewTotals(boot, order, pending)?.total ?? order.total) - order.paid;
  // Bar ekranı ayardan kapalıysa (barEnabled) kalemler bara gitmez: aynı düğme "Kaydet (N)" (adisyona yazar)
  const sendLabel = barOn ? t('siparis.baraGonderSayi', { sayi: pendingCount }) : t('siparis.kaydetSayi', { sayi: pendingCount });
  const sendIcon = barOn ? <Send className="size-4" /> : <Check className="size-4" />;
  const barContent = blank ? (
    counter ? null : editable ? (
      <Button size="lg" block icon={<X className="size-4" />} loading={sending} onClick={() => void clearBlank()}>
        {blankLabel}
      </Button>
    ) : (
      backButton
    )
  ) : pending.length > 0 && canPay ? (
    // İki satır: üstte ikincil eylemler (sil, Bara gönder), altta tek birincil eylem satırın tamamında: ikisi de tam
    // yazılır (dar hesap kartında üç düğme yan yana sığmıyordu)
    <div className="grid gap-2">
      <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-2">
        <IconButton label={t('siparis.gonderilmemisSil')} disabled={sending} onClick={discardPending}>
          <Trash2 className="size-4" />
        </IconButton>
        <Button wrap loading={sending} icon={sendIcon} onClick={sendOnly} className="min-w-0">
          {sendLabel}
        </Button>
      </div>
      <Button size="lg" variant="ink" block loading={sending} onClick={() => void sendAndPay()}>
        <PayLabel action={t('siparis.ode')} amount={payNow} inline />
      </Button>
    </div>
  ) : pending.length > 0 ? (
    <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-2">
      {discardButton}
      <Button size="lg" variant="primary" loading={sending} icon={sendIcon} onClick={sendOnly}>
        {sendLabel}
      </Button>
    </div>
  ) : isOpen && !isOnline && !REMOTE && !canPay && !zeroClose ? (
    // Garson ödeme alamaz: birincil eylemi hesabı yazdırmak; devre dışı bir "Öde" düğmesi yerine kısa açıklama. Tutarı
    // sıfır adisyonu kapatmak ödeme değil, sipariş işi: o zaman aşağıdaki kapanış şeridi
    <>
      <Button size="lg" variant="primary" block icon={<Printer className="size-4" />} onClick={printBill} disabled={!hasItems}>
        {t('siparis.hesapYazdir')}
      </Button>
      <p className="-mt-0.5 text-center text-xs text-muted">{t('siparis.odemeyiKasaAlir')}</p>
    </>
  ) : isOpen && !isOnline && !REMOTE ? (
    zeroClose ? (
      <>
        <Button size="lg" variant="ink" block loading={sending} onClick={closeZero}>
          {t('siparis.adisyonuKapat')}
        </Button>
        {refundEntry && (
          <Button block icon={<Wallet className="size-4" />} disabled={sending} onClick={() => setDialog('odeme')}>
            {t('siparis.alinanOdemeler')}
          </Button>
        )}
      </>
    ) : (

      <Button size="lg" variant="ink" block disabled={due <= 0} onClick={() => setDialog('odeme')}>
        <PayLabel action={t('siparis.ode')} amount={due} inline />
      </Button>
    )
  ) : (
    backButton
  );
  // Eylem şeridi: hızlı işlemlerle birlikte ölçülen alt blokta (aşağıda `right`; tek saç teli o bloğun üstünde)
  const actionBar = barContent && (
    <div className="grid gap-2 bg-surface px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2">
      {barContent}
    </div>
  );

  // Hızlı işlemler, sakin bir sırada ve tek dokunuşla: Böl, İndirim, Taşı, Hesap yazdır, İşlemler. Self serviste Taşı
  // şeritte yok (sahibin isteği, 29 Kas 2026: masa taşımak orada seyrek iş; İşlemler › "Masa taşı / birleştir"de durur).
  // Garsonun birincil
  // eylemi hesabı yazdırmaksa burada yinelenmez; İşlemler telefonda başlıkta (ürünler görünümünde de erişilsin)
  const printIsPrimary = isOpen && !isOnline && !canPay && !zeroClose && !pending.length;
  const quickActions = [
    { key: 'bol', label: t('siparis.bol'), icon: <Split />, onClick: () => setDialog('bol'), show: editable && masaAcik && order.items.some((i) => !i.voided && i.qty - i.paidQty > 0) },
    { key: 'indirim', label: t('siparis.indirim'), icon: <Percent />, onClick: openDiscount, show: editable && (hasItems || pending.length > 0) },
    { key: 'tasi', label: t('siparis.tasi'), icon: <ArrowRightLeft />, onClick: () => setDialog('tasi'), show: editable && masaAcik && showsTables(mode) },
    { key: 'yazdir', label: t('siparis.hesapYazdir'), icon: <Printer />, onClick: printBill, show: !isOnline && !REMOTE && hasItems && !printIsPrimary },
    { key: 'islemler', label: t('siparis.islemler'), icon: <MoreHorizontal />, onClick: () => setDialog('menu'), show: !REMOTE, wideOnly: true },
  ].filter((q) => q.show);
  const quickRow = quickActions.some((q) => !q.wideOnly) || (wide && quickActions.length > 0) ? (
    <div role="group" aria-label={t('siparis.hizliIslemler')} className="flex gap-1 px-2 pt-2">
      {quickActions.map((q) => (
        <button
          key={q.key}
          type="button"
          onClick={q.onClick}
          className={cn(
            'flex min-h-12 min-w-0 flex-1 flex-col items-center justify-start gap-0.5 rounded-[var(--r-btn)] px-1 pb-1 pt-1.5 text-center text-[11px] font-medium leading-tight text-ink-2 transition-colors duration-150 hover:bg-hover hover:text-ink active:bg-press [&>svg]:size-[17px] [&>svg]:shrink-0',
            q.wideOnly && 'max-md:hidden',
          )}
        >
          {q.icon}
          {/* Dar kartta iki satıra kırılır ("Hesap / yazdır"), kesilmez; simgeler üstten hizalı kalır (E2) */}
          <span className="max-w-full text-balance break-words">{q.label}</span>
        </button>
      ))}
    </div>
  ) : null;

  // Telefonda önce ürünler: alttaki yapışkan sepet çubuğu ("3 ürün · ₺780 · Sepet") sepeti açar. Kalemsiz adisyonda da
  // durur: oda sayacı (Başlat), "Masayı boşalt" ve boş durum sepette. Gönderilmemiş ürün varsa yanında "Bara gönder"
  // (sepeti açmadan gönderilir; adedi çantadaki sayaçta, erişilebilir adı "Bara gönder (N)"): 360-390 px telefonda tutar
  // kısa yazılır ve kesilmez
  const itemCount = order.items.filter((i) => !i.voided).reduce((a, i) => a + i.qty, 0) + pendingCount;
  const cartTotal = previewTotals(boot, order, pending)?.total ?? order.total;
  // Sepette ürün varken ve bara gönderilecek kalem yokken sıradaki adım sepeti açıp ödemektir: çubuk mürekkep dolgu (panonun
  // ana düğmesi). Gönderilmemiş kalem varken ana eylem yanındaki "Bara gönder"dir, çubuk sakin kalır
  const cartLead = itemCount > 0 && pending.length === 0;
  const cartBar = (
    <div ref={measureActionBar} data-action-bar="" className="flex items-stretch gap-2 border-t border-[var(--admin-divider)] bg-surface px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3">
      <button
        ref={cartBarRef}
        type="button"
        onClick={() => showView('adisyon')}
        aria-label={t(itemCount === 1 ? 'siparis.sepetOkuTek' : 'siparis.sepetOku', { sayi: itemCount, tutar: tl(cartTotal) })}
        className={cn(
          'flex min-h-12 min-w-0 flex-1 items-center gap-2.5 rounded-2xl border px-3 text-left transition-[background-color,filter] duration-150',
          cartLead ? 'border-transparent bg-[var(--admin-ink-fill)] text-[var(--admin-on-ink)] shadow-[0_10px_24px_-14px_rgb(13_16_18/0.6)] active:brightness-95' : 'border-line bg-surface-2 active:bg-press',
        )}
      >
        <span aria-hidden="true" className={cn('relative grid size-9 shrink-0 place-items-center rounded-xl', cartLead ? 'bg-[color-mix(in_oklab,var(--admin-on-ink)_15%,transparent)]' : 'bg-surface-3 text-ink')}>
          <ShoppingBag className="size-[18px]" />
          {/* Gönderilmemiş adet sarı sayaçta: yumuşak zemin, koyu sarı yazı (iki temada da okunur) */}
          {pendingCount > 0 && (
            <span className="tabular absolute -right-1.5 -top-1.5 min-w-5 rounded-full bg-[var(--admin-warning-soft)] px-1 text-center text-[11px] font-semibold leading-5 text-[var(--admin-warning)] ring-1 ring-[var(--admin-warning-line)]">
              {pendingCount}
            </span>
          )}
        </span>
        <span aria-hidden="true" className="min-w-0 flex-1 leading-tight">
          <span className={cn('block truncate text-xs', cartLead ? 'opacity-85' : 'text-muted')}>{itemCount > 0 ? t(itemCount === 1 ? 'siparis.urunSayiTek' : 'siparis.urunSayi', { sayi: itemCount }) : t('siparis.sepetBos')}</span>
          <span className="tabular block whitespace-nowrap font-headline text-lg font-bold">{tlShort(cartTotal)}</span>
        </span>
        <span aria-hidden="true" className={cn('inline-flex shrink-0 items-center gap-0.5 text-sm font-semibold', !cartLead && 'text-ink')}>
          {pending.length === 0 && t('siparis.sepet')}
          <ChevronRight className="size-4" />
        </span>
      </button>
      {pending.length > 0 && (
        // Dar sepet çubuğunda halka yok: 360 px'te tutar kesilmesin
        <Button size="lg" variant="primary" ring={false} loading={sending} icon={sendIcon} onClick={sendOnly} aria-label={sendLabel} className="shrink-0 px-4">
          {barOn ? t('siparis.baraGonder') : t('siparis.kaydet')}
        </Button>
      )}
    </div>
  );

  const right = (
    // Yer yetmezse (alçak ekran) hesap yaprağı bütünüyle kayar: toplamlar Gönder / Öde şeridinin üstüne binmez
    <div className="scroll-thin flex min-h-0 flex-1 flex-col overflow-y-auto bg-surface">
      {waitingBatch && (
        <p role="status" className="mx-3 mb-2 rounded-xl border border-[var(--admin-warning-line)] bg-[var(--admin-warning-soft)] px-3 py-2 text-[13px] font-medium leading-5 text-ink md:mx-0">
          {t(waitingCount === 1 ? 'siparis.bekliyorTek' : 'siparis.bekliyor', { sayi: waitingCount })}
        </p>
      )}
      {isOnline && <OnlineOrderBar order={order} act={act} />}
      {/* Paket platformunun reddettiği aşama: nedeni ve "Yeniden dene" (kapanmış adisyonda da) */}
      {order.platform && <AdisyonAsamasi orderId={order.id} />}
      {!REMOTE && (can('mutfak.ekran') || can('siparis.al')) && <ReadyBar order={order} name={call ? cagriAdi(call) : `${title} #${orderNo}`} />}
      {table?.kind === 'oda' && (order.room || editable) && <RoomBox order={order} table={table} editable={editable} act={act} now={now} onClosed={() => navigate(backPath)} />}
      <CartPanel
        order={order}
        pending={pending}
        onEditPending={(l) => {
          const p = boot.products.find((x) => x.id === l.productId);
          if (p) setOptions({ product: p, size: l.size, editing: l });
        }}
        // Taşı ve not sipariş işi: ürün eklenemeyen adisyonda (yalnız ödeme alan rol, kapanmış, online) kalem penceresinde yok
        // Kalem taşıma masa kavramı: mağaza şubesinde yok (KP-12)
        onMoveItem={
          editable && masaAcik
            ? (item) => {
                setMoveItem({ itemId: item.id, qty: item.qty - item.paidQty });
                setDialog('bol');
              }
            : undefined
        }
        canNote={editable}
        act={act}
      />
      {(quickRow || actionBar) && (
        // Telefonda bildirim bu bloğun üstünde durur (data-action-bar, boyu --action-bar-h): Gönder, Öde ve hızlı
        // işlemleri örtmez
        <div ref={measureActionBar} data-action-bar="" className="border-t border-[var(--admin-divider)]">
          {quickRow}
          {actionBar}
        </div>
      )}
    </div>
  );

  return (
    <div className="flex h-full flex-col">
      {wide ? (
        // İş ekranı ızgarası (DESIGN.md §5 "Yerleşim ve ızgara"): solda alt menü kartında kategoriler (--side-w), ortada
        // ürün karoları, sağda hesabın yaprağı (--cart-w); sütun arası --grid-gap
        <div className="lp-stage min-h-0 flex-1 md:flex-row md:gap-[var(--grid-gap)]">
          {/* Ürün eklenemeyen adisyonda (kapanmış, online, uzaktan, siparişe yetkisiz rol) katalog çizilmez: soluk ama
              aranabilir yarım ekran yerine adisyon ortada */}
          {editable && (
            <section aria-label={t('siparis.urunler')} className="min-w-0 flex-1 overflow-hidden">
              <ProductPanel onQuickAdd={quickAdd} onCustomize={(p, size) => setOptions({ product: p, size, editing: null })} />
            </section>
          )}
          <section className={cn('lp-leaf flex flex-none flex-col overflow-hidden', editable ? 'w-[var(--cart-w)]' : 'mx-auto w-full max-w-2xl')}>
            {header}
            {right}
          </section>
        </div>
      ) : (
        <>
          {header}
          <div className="min-h-0 flex-1">
            {tab === 'menu' && editable ? (
              <div className="flex h-full flex-col">
                {order.platform && <AdisyonAsamasi orderId={order.id} kisa />}
                <div className="min-h-0 flex-1">
                  <ProductPanel onQuickAdd={quickAdd} onCustomize={(p, size) => setOptions({ product: p, size, editing: null })} />
                </div>
                {cartBar}
              </div>
            ) : (
              <div className="flex h-full flex-col">
                {editable && (
                  // Sepetten ürünlere dönüş: başlığın Geri'si masalara gider, bu düğme menüye
                  <button
                    ref={addProductRef}
                    type="button"
                    onClick={() => showView('menu')}
                    className="flex min-h-11 items-center gap-2 border-b border-[var(--admin-divider)] bg-surface px-4 text-sm font-semibold text-primary-ink transition-colors duration-150 active:bg-press"
                  >
                    <Plus aria-hidden="true" className="size-4" />
                    {t('siparis.urunEkle')}
                  </button>
                )}
                {right}
              </div>
            )}
          </div>
        </>
      )}

      {options && (
        <OptionsModal
          product={options.product}
          initialSize={options.size}
          editing={options.editing}
          onClose={() => setOptions(null)}
          onSubmit={(line) => {
            if (options.editing) cart.update(order.id, options.editing.key, line);
            else cart.add(order.id, line);
            setOptions(null);
          }}
        />
      )}

      <Modal open={dialog === 'menu'} onClose={() => setDialog(null)} title={t('siparis.islemler')} size="sm">
        <div className="px-3 pb-3">
          {menuSections.map((s, si) => (
            <section key={s.group} className={cn(s.group === 'tehlike' && 'mt-2 border-t border-[var(--admin-divider)] pt-2', !s.label && si === 0 && 'pt-3')}>
              {s.label && <h3 className={cn('px-3 pb-1 font-sans text-xs font-medium tracking-normal text-muted', si === 0 ? 'pt-3' : 'pt-4')}>{s.label}</h3>}
              <div className="grid gap-1">
                {s.items.map((m) => (
                  <button
                    key={m.label}
                    onClick={() => {
                      setDialog(null);
                      m.onClick();
                    }}
                    className={cn('flex min-h-12 items-center gap-3 rounded-xl px-3 py-2 text-left transition-colors duration-150 hover:bg-hover active:bg-press', m.danger && 'text-[var(--admin-danger-ink)]')}
                  >
                    <span aria-hidden="true" className={cn('grid size-9 shrink-0 place-items-center rounded-lg [&>svg]:size-[18px]', m.danger ? 'bg-[var(--admin-danger-soft)]' : 'bg-surface-3 text-ink-2')}>
                      {m.icon}
                    </span>
                    <span>
                      <span className="block text-sm font-medium">{m.label}</span>
                      {m.hint && <span className="block text-xs text-muted">{m.hint}</span>}
                    </span>
                  </button>
                ))}
              </div>
            </section>
          ))}
        </div>
      </Modal>

      <SoldOutDialog open={dialog === 'tukendi'} onClose={() => setDialog(null)} />

      <Modal open={dialog === 'ekran'} onClose={() => setDialog(null)} title={t('siparis.ekran')} subtitle={t('siparis.ekranMetin')} size="sm">
        <div className="space-y-4 p-5">
          <Toggle
            checked={!!displayCode}
            onChange={(v) => {
              if (!v) sendDisplay(displayCode, { kind: 'idle' });
              setDisplayCode(v ? hatirlananEkranAdi() : '');
            }}
            label={t('siparis.ekranYansisin')}
          />
          {/* Hangi ekran (sahibin onayı, 14 Aralık 2026): ikinci kasa "Kasa 2"yi seçer, ekranlar birbirini ezmez. Kasa
              bilgisayarı ikinci monitörüne (`?ekran=kasa`) yansıtır: orada seçici yok */}
          {!!displayCode && !KASA_PC && (
            <div className="space-y-1.5">
              <Segmented<EkranAdi>
                wrap
                label={t('musteriEkrani.ad')}
                value={displayCode === 'kasa-2' ? 'kasa-2' : 'kasa'}
                onChange={(v) => {
                  if (v === displayCode) return;
                  // Eski ekran boşa döner: iki ekranda aynı adisyon kalmasın
                  sendDisplay(displayCode, { kind: 'idle' });
                  ekranAdiniHatirla(v);
                  setDisplayCode(v);
                }}
                options={[
                  { value: 'kasa', label: t('musteriEkrani.kasa') },
                  { value: 'kasa-2', label: t('musteriEkrani.kasa2') },
                ]}
              />
              <p className="text-pretty text-xs text-muted">{t('musteriEkrani.adIpucu')}</p>
            </div>
          )}
          <Button block icon={<MonitorUp className="size-4" />} onClick={() => window.open(appUrl(musteriEkraniYolu(displayCode)), musteriPencereAdi(displayCode))}>
            {t('siparis.yeniPencere')}
          </Button>
          {/* Adres uygulamanın kökünden (demoda /demo öneki korunur); tablete elle yazılacağı için koyu ve kırılabilir. "Kasa"
              ekranı adressiz açılır (varsayılan), "Kasa 2" adıyla */}
          <p className="text-xs text-muted">
            {parcala(t('siparis.ekranAdres'), {
              adres: <span className="break-all font-medium text-ink-2">{new URL(appUrl(displayCode && displayCode !== 'kasa' ? musteriEkraniYolu(displayCode) : '/musteri-ekrani'), window.location.origin).href}</span>,
            })}
          </p>
        </div>
      </Modal>

      <NumaratorModal
        open={dialog === 'numarator'}
        initial={order.numarator}
        flow={afterNumarator != null}
        onClose={() => {
          setAfterNumarator(null);
          setDialog(null);
        }}
        onConfirm={(v) => void saveNumarator(v)}
      />
      <PaymentModal
        order={order}
        open={dialog === 'odeme'}
        onClose={() => setDialog(null)}
        act={act}
        doneLabel={fromDayClose ? t('siparis.gunSonunaDon') : fromOkc ? t('siparis.yazarkasayaDon') : undefined}
        onDone={(closed, opts) => {
          setDialog(null);
          if (closed) {
            cart.clear(order.id);
            // Ciro dışı kapanışta (ikram, ödenmez, zayi) tahsilat yok: müşteri ekranı tutarla teşekkür etmez, hoş geldinize döner.
            // Bara giden kalemi olan self servis satışında teşekkür çağrı numarasını da söyler ("No 34", "Masa 12")
            const thanksCall = call && !order.platform && order.items.some((i) => !i.voided && i.stationId) ? callText(call) : null;
            sendDisplay(displayCode, opts?.comp ? { kind: 'idle' } : { kind: 'thanks', total: order.total, ...(thanksCall ? { call: thanksCall } : {}) });
            if (saleAfterClose) void nextSale();
            else navigate(backPath);
          }
        }}
      />
      <MoveModal order={order} open={dialog === 'tasi'} onClose={() => setDialog(null)} act={act} onMoved={(target) => { setDialog(null); if (target) navigate(`/adisyon/${target}`, { replace: true }); }} />
      <TransferModal
        order={order}
        open={dialog === 'bol'}
        initial={moveItem}
        onClose={() => {
          setDialog(null);
          setMoveItem(null);
        }}
        act={act}
        onDone={() => {
          setDialog(null);
          setMoveItem(null);
        }}
      />
      <OrderDiscountModal order={order} open={dialog === 'indirim'} onClose={() => setDialog(null)} act={act} />
      <GuestsModal order={order} open={dialog === 'kisi'} onClose={() => setDialog(null)} act={act} />
      <CustomerModal order={order} open={dialog === 'musteri'} onClose={() => setDialog(null)} act={act} />
      <ReasonModal
        open={dialog === 'iptal'}
        title={t('siparis.iptalEt')}
        subtitle={t('siparis.iptalMetin')}
        reasons={boot.settings.voidReasons}
        confirmLabel={t('siparis.iptalOnay')}
        danger
        onClose={() => setDialog(null)}
        onConfirm={async (reason) => {
          const res = await act((pin) => post(`/orders/${order.id}/cancel`, { reason, approverPin: pin }), t('siparis.iptalEdildi'));
          if (res) {
            cart.clear(order.id);
            navigate(backPath);
          }
        }}
      />
      <OdenmezModal
        open={dialog === 'odenmez'}
        title={t('siparis.odenmezKime')}
        subtitle={compAlt('odenmez', tl(order.total))}
        confirmLabel={() => compOnay('odenmez')}
        onClose={() => setDialog(null)}
        onConfirm={async ({ person, reason }) => {
          const res = await act((pin) => post<OrderDTO>(`/orders/${order.id}/comp`, { kind: 'odenmez', reason, person, approverPin: pin }), compBitti('odenmez'));
          if (res) {
            printAfterComp({ boot, order: res, kind: 'odenmez' });
            cart.clear(order.id);
            navigate(backPath);
          }
        }}
      />
      {COMP_KINDS.filter((kind) => kind !== 'odenmez').map((kind) => (
        <ReasonModal
          key={kind}
          open={dialog === kind}
          title={compKapat(kind)}
          subtitle={compAlt(kind, tl(order.total))}
          reasons={compReasonsOf(boot.settings, kind)}
          confirmLabel={compOnay(kind)}
          onClose={() => setDialog(null)}
          onConfirm={async (reason) => {
            const res = await act((pin) => post<OrderDTO>(`/orders/${order.id}/comp`, { kind, reason, approverPin: pin }), compBitti(kind));
            if (res) {
              printAfterComp({ boot, order: res, kind });
              cart.clear(order.id);
              navigate(backPath);
            }
          }}
        />
      ))}
      <ReasonModal
        open={dialog === 'yenidenac'}
        title={t('siparis.yenidenAcBaslik')}
        subtitle={t('siparis.yenidenAcMetin')}
        reasons={['Ödeme türü yanlış girildi', 'Ürün eklenecek', 'Hesap yanlış kapandı']}
        confirmLabel={t('siparis.yenidenAc')}
        onClose={() => setDialog(null)}
        onConfirm={async (reason) => {
          await act((pin) => post(`/orders/${order.id}/reopen`, { reason, approverPin: pin }), t('siparis.yenidenAcildi'));
          setDialog(null);
        }}
      />
      {/* Not yalnız kaydedilince kapanır (act hatada bildirir, null döner; yazılan not kaybolmaz); istek sürerken kapanmaz */}
      <Modal
        open={dialog === 'not'}
        onClose={() => setDialog(null)}
        persistent={savingNote}
        title={t('siparis.notBaslik')}
        size="sm"
        footer={
          <div className="flex justify-end gap-2">
            <Button onClick={() => setDialog(null)} disabled={savingNote}>
              {t('ui.vazgec')}
            </Button>
            <Button
              variant="primary"
              loading={savingNote}
              onClick={async () => {
                setSavingNote(true);
                const saved = await act(() => patch<OrderDTO>(`/orders/${order.id}`, { note: noteText }));
                setSavingNote(false);
                if (saved) setDialog(null);
              }}
            >
              {t('siparis.kaydet')}
            </Button>
          </div>
        }
      >
        <div className="p-4">
          <Textarea value={noteText} onChange={(e) => setNoteText(e.target.value.slice(0, 300))} className="min-h-24" placeholder={t('siparis.notOrnek')} aria-label={t('siparis.notBaslik')} />
        </div>
      </Modal>
      <Modal open={dialog === 'cikis'} onClose={() => setDialog(null)} title={barOn ? t('siparis.cikis.gonderilmemis') : t('siparis.cikis.kaydedilmemis')} subtitle={barOn ? t(pendingCount === 1 ? 'siparis.cikis.baraGitmediTek' : 'siparis.cikis.baraGitmedi', { sayi: pendingCount }) : t(pendingCount === 1 ? 'siparis.cikis.yazilmadiTek' : 'siparis.cikis.yazilmadi', { sayi: pendingCount })} size="sm">
        <div className="grid gap-2 p-4">
          {/* Tek seferlik (once): çift dokunuş kalemleri bara iki kez göndermez; gönderilemezse pencere açık kalır */}
          <Button
            variant="primary"
            size="lg"
            icon={sendIcon}
            loading={sending}
            onClick={() =>
              void once(async () => {
                if (!(await send())) return;
                setDialog(null);
                navigate(backPath);
              })
            }
          >
            {barOn ? t('siparis.cikis.gonder') : t('siparis.cikis.kaydet')}
          </Button>
          <Button size="lg" onClick={() => navigate(backPath)}>
            {t('siparis.cikis.beklesin')}
          </Button>
          {/* Gönderim sürerken silinmez (discardPending): düğme de kapalı, "sildim" sanılıp kalemler bara gitmesin */}
          <Button variant="dangerGhost" disabled={sending} onClick={() => { discardPending(); navigate(backPath); }}>
            {t('siparis.cikis.sil')}
          </Button>
        </div>
      </Modal>
    </div>
  );
}
