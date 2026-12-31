import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeftRight, Camera, ChevronLeft, ChevronRight, Coins, EyeOff, FileText, Lock, MonitorSmartphone, PencilLine, Receipt, RotateCcw } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { parseTL, tl } from '@shared/money';
import { BANK_RECIPIENT, cleanRecipientName } from '@shared/teslim';
import { fmtDateLong, fmtDateShort, fmtTime, staleBandParts } from '@shared/time';
import { type BusinessDayDTO, CASH_MOVE_PAYMENTS, type CashMovePayment, type ShiftCountDTO, type ZSummary } from '@shared/types';
import { Button, buttonClass } from '@/components/ui/Button';
import { Chip, Field, Input, Label } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { Terim } from '@/components/ui/Terim';
import { applyNumpadKey, Numpad } from '@/components/ui/Numpad';
import { Badge, Card, EmptyState, ErrorState, ListSkeleton, Notice, PageLoading } from '@/components/ui/misc';
import { Stage } from '@/components/ui/Stage';
import { cn } from '@/lib/cn';
import { ApiError, errorMessage, get, post } from '@/lib/api';
import { withApproval } from '@/lib/approval';
import { useAuth, useCan } from '@/lib/auth';
import { useBoot } from '@/lib/boot';
import { useDilDegeri, useT } from '@/lib/dil';
import { tusMetni } from '@/lib/numpad';
import { useEk } from '@/lib/profilKapisi';
import { countStarted, type CountResult, emptyCount, savedCount } from '@/lib/cashCount';
import { keepDayCloseDraftFor, takeDayCloseResume, useDayCloseDraft } from '@/lib/dayCloseDraft';
import { type OpeningSuggestion, openingSourceText } from '@/lib/lafmaliyet';
import { joinMeta } from '@/lib/text';
import { toast } from '@/lib/toast';
import { TypedAmount } from '../order/TypedAmount';
import { Illustration } from '@/components/Illustration';
import { CashCount, signedTL } from './CashCount';
import { ShiftCountsCard, ShiftHandoverModal } from './ShiftHandover';
import { OpeningCorrectModal } from './OpeningCorrect';
import { ZView } from './ZView';
import { DeleteTrialDay } from './DeleteTrialDay';
import { DayCloseFlow, type DayCloseResult, deviceOf } from './DayCloseFlow';
import { DayClosePhotoSlot, fotoKartiAcik } from './DayClosePhoto';
import { WorkedStaffCard, type WorkedDTO } from './WorkedStaff';
import { MOVE_ICON, type MoveKind, type Movement, MovementList, moveLabel } from './Movements';
import { type RecipientPick, RecipientPicker, recipientsOf } from './RecipientPicker';

/** Kasa hareketi düğmesi: telefonda üç eşit sütuna sığar */
const MOVE_BTN = 'max-sm:gap-1.5 max-sm:px-2 max-[400px]:[&>svg]:hidden';

/** lafmaliyet'in personelin seçebildiği gider kategorisi (GET /cash/expense-categories) */
interface ExpenseCategory {
  id: number;
  name: string;
}
/**
 * Açılış önerisi (kasa zinciri): rakam gören kullanıcıya beklenen tutar, kaynağı ve devrin günü; kör kasiyere yalnız
 * "beklenen var" (`check`). Beklenen bilinmiyorsa null
 */
type OpeningHint = OpeningSuggestion | { check: true };
interface DayResponse {
  day: BusinessDayDTO | null;
  summary: ZSummary | null;
  movements: Movement[];
  /** Kör kasa: bu kullanıcı kasa rakamlarını görmez */
  blind?: boolean;
  /**
   * Açık gün yokken bugünün kapanmış günü: bir iş gününe tek Z, yeni gün 05:00'ten sonra. `needsCount`: sayımsız kapandı
   * ve son kapanan gün, sayımı kasadan girilir (eski sunucu göndermez)
   */
  closedToday?: (BusinessDayDTO & { needsCount?: boolean }) | null;
  /** Açık gün yokken sayımsız kapanan son gün (otomatik ya da Uzaktan gün sonu): "Sayımı şimdi gir" (eski sunucu göndermez) */
  countDue?: BusinessDayDTO | null;
  /** Açık gün dünden kalmışsa uyarı metni: yeni satış alınmaz, önce gün sonu */
  stale?: string | null;
  /** Günün vardiya devirleri (kör kasada beklenen ve fark gizli) */
  shiftCounts?: ShiftCountDTO[];
  /** Gün kapalıyken: açılış önerisi (eski sunucu göndermez) */
  opening?: OpeningHint | null;
  /** Açık günde, rakam gören kullanıcıya: açılışta beklenen tutar (bilinmiyorsa null; kör kasada ve eski sunucuda yok) */
  openingExpected?: number | null;
}
/**
 * Föy penceresinin günü: Geçmiş günler'deki föy (Z raporuyla, rakam görene beklenen ve fark) ya da Kasa'nın "Sayımı şimdi
 * gir"i (`quick`: rapor yetkisi olmayan kullanıcı Z'yi okuyamaz; yalnız nakit, kör sayım, slip tutarları kalır)
 */
interface FillTarget {
  day: BusinessDayDTO;
  summary: ZSummary | null;
  countedCash: number | null;
  quick?: boolean;
}
interface DayListItem extends BusinessDayDTO {
  netSales: number | null;
  cashDiff: number | null;
  receipts: number | null;
}
interface DayDetail {
  day: BusinessDayDTO;
  summary: ZSummary;
  lafmaliyet: Record<string, unknown>;
  movements: Movement[];
  shiftCounts?: ShiftCountDTO[];
  /** Gün sonu notu */
  note?: string | null;
  /** Kaydedilmiş sayım: `b:<kuruş>` banknot adedi, `m:<ödeme türü>` sayılan tutar; föy düzeltilirken pencereye gelir */
  cashCounts?: Record<string, number> | null;
  /** "Bugün çalışanlar" (lafmaliyet'in yemek kartı günleri; eski sunucu göndermez) */
  worked?: WorkedDTO;
}

const MOVE_KINDS: MoveKind[] = ['harcama', 'teslim', 'giris'];
// Hareket penceresinin metinleri sözlükte (`kasa.hareket.*`): alt başlık türün ipucu, şirket kartıyla ödenen harcamada
// kasadan çıkmadığı (sahibin isteği, 6 Aralık 2026); kaydet düğmesi ve bildirim türün adıyla

/** En az bu kadar farkta (kuruş) açılışın nedeni zorunlu (sunucudaki `OPENING_REASON_MIN`, lafmaliyet'in 1 TL toleransı) */
const OPENING_REASON_MIN = 100;

export default function CashPage() {
  const boot = useBoot();
  const can = useCan();
  const t = useT();
  // Tarihlerin gün ve ay adları ekranın dilinde (shared/time.ts)
  const dil = useDilDegeri();
  // Günler arası iade (KP-17a): yalnız mağazada `iade` özelliği açıkken; kafede düğme yok
  const iadeVar = useEk('magazaIade') && can('iade.yap');
  const qc = useQueryClient();
  const [tab, setTab] = useState<'bugun' | 'gecmis'>('bugun');
  const current = useQuery({ queryKey: ['cash', 'day'], queryFn: () => get<DayResponse>('/cash/day'), refetchInterval: 60_000 });
  const days = useQuery({ queryKey: ['cash', 'days'], queryFn: () => get<DayListItem[]>('/cash/days?limit=60'), enabled: tab === 'gecmis' && can('rapor.gor') });
  const [selected, setSelected] = useState<string | null>(null);
  // Silinen günün kimliği: kasanın olayı silmenin yanıtından önce gelir, açık ekran o günü bir daha sormaz (404)
  const [silinen, setSilinen] = useState<string | null>(null);
  const detail = useQuery({ queryKey: ['cash', 'detail', selected], queryFn: () => get<DayDetail>(`/cash/days/${selected}`), enabled: !!selected && selected !== silinen });
  // Kapanış saati bildiriminin "Gün sonu al"ı (/kasa?gunsonu=1): gün açıksa ve yetki varsa gün sonu penceresi açılır;
  // her durumda parametre adresten silinir (geri ya da yenile pencereyi yeniden açmasın)
  const [params, setParams] = useSearchParams();
  const askClose = params.get('gunsonu') === '1';

  const [opening, setOpening] = useState('');
  // Açılışın nedeni: rakam gören kullanıcıda fark ₺1,00 ve üstündeyse, kör kasiyerde sunucu farkı söyleyince istenir.
  // `openingAsked`: sunucunun reddettiği tutar ve iletisi; tutar değişince ekran yeniden sormadan sunucuya bırakır
  const [openingReason, setOpeningReason] = useState('');
  const [openingAsked, setOpeningAsked] = useState<{ message: string; amount: number } | null>(null);
  const [openingReasonError, setOpeningReasonError] = useState<string | null>(null);
  const openingReasonRef = useRef<HTMLInputElement>(null);
  const [moveKind, setMoveKind] = useState<null | MoveKind>(null);
  const [moveAmount, setMoveAmount] = useState('');
  const [moveDesc, setMoveDesc] = useState('');
  const [moveCategory, setMoveCategory] = useState<number | null>(null);
  // Harcamanın ödeme yolu: Nakit (varsayılan, kasadan çıkar) ya da Şirket kartı (kasadan çıkmaz)
  const [movePayment, setMovePayment] = useState<CashMovePayment>('nakit');
  // Teslimde paranın kime verildiği (zorunlu): hesap, Banka ya da elle yazılan ad
  const [moveRecipient, setMoveRecipient] = useState<RecipientPick>(null);
  const [moveRecipientText, setMoveRecipientText] = useState('');
  const recipientRef = useRef<HTMLInputElement>(null);
  // Harcama kategorileri: pencere açılınca son liste gelir, lafmaliyet'ten gelen yenisi ekranı kendiliğinden yeniler
  const categories = useQuery({
    queryKey: ['cash', 'categories'],
    queryFn: () => get<{ items: ExpenseCategory[] }>('/cash/expense-categories'),
    enabled: moveKind === 'harcama',
    staleTime: 60_000,
  });
  const [closing, setClosing] = useState(false);
  // Pencere yalnız istekten sonra çekilmiş veriyle açılır (önbellekteki gün kapanmış ya da başka kişinin olabilir).
  // Parametre gelince gün yeniden çekilir (sürmekte olan çekim varsa o beklenir): önbellek tazeyken (15 sn) sayfa
  // açılışta çekmez, pencere 60 sn'lik yoklamayı beklemesin (inceleme, 26 Kasım 2026; tests/kapanis-teslim.test.ts).
  // Çekilemezse pencere açılmaz, parametre yine silinir
  const [askedAt, setAskedAt] = useState<number | null>(null);
  const refetchDay = current.refetch;
  useEffect(() => {
    if (!askClose) return;
    setAskedAt(Date.now());
    void refetchDay({ cancelRefetch: false });
  }, [askClose, refetchDay]);
  useEffect(() => {
    if (!askClose || askedAt == null || current.isFetching) return;
    const fresh = current.dataUpdatedAt >= askedAt;
    if (!fresh && current.errorUpdatedAt < askedAt) return;
    const d = fresh ? current.data : undefined;
    if (d?.day && can('kasa.gun') && (d.summary || d.blind)) {
      setTab('bugun');
      setSelected(null);
      startClose();
    }
    setAskedAt(null);
    const next = new URLSearchParams(params);
    next.delete('gunsonu');
    setParams(next, { replace: true });
  }, [askClose, askedAt, current.data, current.dataUpdatedAt, current.errorUpdatedAt, current.isFetching, can, params, setParams]);
  // Taslak yalnız kendi gününde ve kendi kişisinde kullanılır: gün başka cihazda kapandıysa, yeni gün açıldıysa ya da
  // oturumdaki kişi değiştiyse boşalır (çıkış ve kilitte zaten silinir: `dayCloseDraft`)
  const meId = useAuth((s) => s.me?.id ?? null);
  // GS1: deneme gününü yalnız patron siler (sunucu da denetler)
  const isPatron = useAuth((s) => s.me?.role === 'patron');
  const draftDayId = current.data ? (current.data.day?.id ?? null) : undefined;
  useEffect(() => {
    if (draftDayId !== undefined) keepDayCloseDraftFor(draftDayId, meId);
  }, [draftDayId, meId]);
  // Gün sonu penceresinden bir açık adisyona gidildiyse (`OpenChecks`) dönünce pencere yeniden açılır: adisyonun "Gün
  // sonuna dön"ü (/kasa?gunsonu=1) gibi tarayıcının geri tuşu da. Bir kez; yarım saat sonra düşer
  useEffect(() => {
    const d = current.data;
    if (!d?.day || !(d.summary || d.blind) || !can('kasa.gun')) return;
    if (takeDayCloseResume()) {
      setTab('bugun');
      setSelected(null);
      setClosing(true);
    }
  }, [current.data, can]);
  const [handover, setHandover] = useState(false);
  // Açılış nakdi düzeltmesi (KASA-24S): açık günün başlığındaki "Düzelt"
  const [openingFix, setOpeningFix] = useState(false);
  // Gün sonu akışının yarım işi (adım, sayım, devir, alıcı, not) sayfanın dışında (`dayCloseDraft`): pencereden bir açık
  // adisyona gidip dönünce kaldığı adımdan sürer. Sonuç (adım 4) burada: gün kapanınca Kasa'nın günü boşalır
  const [closeResult, setCloseResult] = useState<DayCloseResult | null>(null);
  // Yazarkasa fişinin fotoğrafı (GF1) sonuç penceresi kapandıktan sonra da: "Bugünün gün sonu alındı" ekranındaki düğme
  const [photoOpen, setPhotoOpen] = useState(false);
  // Föy düzeltmenin kendi sayımı ve notu: gün sonu penceresinin yarım kalan sayımına karışmaz
  const [fillFor, setFillFor] = useState<FillTarget | null>(null);
  const [fillCount, setFillCount] = useState<CountResult>(emptyCount());
  const [fillNote, setFillNote] = useState('');
  const [reopenReason, setReopenReason] = useState('');
  const [reasonError, setReasonError] = useState<string | null>(null);
  const reasonRef = useRef<HTMLInputElement>(null);
  const [moveError, setMoveError] = useState<{ amount?: string; desc?: string; recipient?: string; category?: string }>({});
  const descRef = useRef<HTMLInputElement>(null);
  // Kasa hareketi Enter'la da kaydedilir: istek sürerken ikinci basış ikinci hareketi yazmasın
  const moveBusy = useRef(false);
  const [moveSaving, setMoveSaving] = useState(false);
  const [busy, setBusy] = useState(false);

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['cash'] });
    qc.invalidateQueries({ queryKey: ['bootstrap'] });
  };

  const openingHint = current.data?.opening ?? null;
  const openingCash = parseTL(opening || '0') ?? 0;
  const openingDiff = openingHint && 'suggested' in openingHint ? openingCash - openingHint.suggested : null;
  const openingOverLimit = openingDiff != null && Math.abs(openingDiff) >= OPENING_REASON_MIN;
  // Sunucu bu tutarı reddetti (kör kasiyer farkı yalnız böyle öğrenir): aynı tutarla neden zorunlu. Kasiyer yeniden sayıp
  // başka tutar yazarsa alan açık kalır ama zorunlu değildir: farkı yine sunucu söyler (ekran tahmin etmez)
  const openingAskedNow = openingAsked != null && openingAsked.amount === openingCash;
  // Neden alanı: rakam gören kullanıcıda fark eşiği geçince, kör kasiyerde sunucu sorunca (tutar ve yön söylenmez)
  const openingNeedsReason = openingOverLimit || openingAsked != null;
  const typeOpening = (text: string) => {
    setOpening(text);
    setOpeningReasonError(null);
  };

  const openDay = async () => {
    if (busy) return;
    if ((openingOverLimit || openingAskedNow) && !openingReason.trim()) {
      setOpeningReasonError(openingAskedNow ? openingAsked.message : t('kasa.farkNedeniGerekli'));
      openingReasonRef.current?.focus();
      return;
    }
    setBusy(true);
    try {
      // Görünmeyen alanın eski yazısı gitmez
      await post('/cash/day/open', { openingCash, reason: (openingNeedsReason && openingReason.trim()) || null });
      toast.ok(t('kasa.ac.acildi'));
      setOpening('');
      setOpeningReason('');
      setOpeningAsked(null);
      setOpeningReasonError(null);
      refresh();
    } catch (e) {
      // Sayım beklenenden farklı: neden alanı açılır, ileti altında (kör kasiyerde tutarsız)
      if (e instanceof ApiError && e.code === 'opening_reason_required') {
        setOpeningAsked({ message: errorMessage(e), amount: openingCash });
        setOpeningReasonError(errorMessage(e));
        requestAnimationFrame(() => openingReasonRef.current?.focus());
      } else toast.err(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  // Gece Z alındıktan sonra gelen müşteri: aynı gün yetkili onayıyla yeniden açılır, Z numarası değişmez
  const reopen = async (id: string) => {
    // Neden zorunlu (Z raporuna yazılır): düğme sessizce soluk kalmaz, ileti alanın altında
    if (!reopenReason.trim()) {
      setReasonError(t('kasa.yenidenAc.nedenGerekli'));
      reasonRef.current?.focus();
      return;
    }
    setBusy(true);
    try {
      const res = await withApproval((pin) => post(`/cash/days/${id}/reopen`, { reason: reopenReason, approverPin: pin }));
      if (res === null) return;
      toast.ok(t('kasa.yenidenAc.acildi'));
      setReopenReason('');
      refresh();
    } catch (e) {
      toast.err(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const openMove = (kind: MoveKind) => {
    setMoveError({});
    setMoveCategory(null);
    setMovePayment('nakit');
    setMoveRecipient(null);
    setMoveRecipientText('');
    setMoveKind(kind);
  };
  // Teslimi alabilecek hesaplar: patron ve müdür (kasiyer kasayı devrederse Kasayı devret'tir); geri kalanı Başka
  const recipients = recipientsOf(boot);
  const pickRecipient = (p: Exclude<RecipientPick, null>) => {
    setMoveRecipient(p);
    setMoveError((x) => ({ ...x, recipient: undefined }));
    if (p.kind === 'other') requestAnimationFrame(() => recipientRef.current?.focus());
  };
  // Teslimin alıcısı gövdede: hesapta kimliği (ad sunucuda o anki hâliyle yazılır), Banka'da ve elle yazılanda ad
  const recipientBody = () => {
    if (moveKind !== 'teslim' || !moveRecipient) return {};
    if (moveRecipient.kind === 'user') return { recipientUserId: moveRecipient.userId };
    return { recipientName: moveRecipient.kind === 'bank' ? BANK_RECIPIENT : cleanRecipientName(moveRecipientText) };
  };
  const addMove = async () => {
    if (!moveKind) return;
    const recipientMissing = moveKind === 'teslim' && (!moveRecipient || (moveRecipient.kind === 'other' && !cleanRecipientName(moveRecipientText)));
    const card = moveKind === 'harcama' && movePayment === 'sirket_karti';
    const err = {
      amount: parseTL(moveAmount || '0') ? undefined : t('kasa.hareket.tutarGirin'),
      desc: moveKind === 'harcama' && !moveDesc.trim() ? t('kasa.hareket.aciklamaGerekli') : undefined,
      recipient: recipientMissing ? (moveRecipient?.kind === 'other' ? t('kasa.teslim.adYazin') : t('kasa.teslim.kimeSecin')) : undefined,
      // Şirket kartı harcaması panelde Aylık harcamalar'a kategorisiyle yazılır: liste varken kategori seçilmeli
      category: card && moveCategory == null && !!categories.data?.items.length ? t('kasa.hareket.kategoriSecin') : undefined,
    };
    if (err.amount || err.desc || err.recipient || err.category) {
      setMoveError(err);
      if (!err.amount && err.recipient && moveRecipient?.kind === 'other') recipientRef.current?.focus();
      else if (!err.amount && !err.recipient && err.desc) descRef.current?.focus();
      return;
    }
    if (moveBusy.current) return;
    moveBusy.current = true;
    setMoveSaving(true);
    try {
      const categoryId = moveKind === 'harcama' ? moveCategory : null;
      // Ödeme yolu yalnız şirket kartında gider (nakit varsayılan; eski sunucu alanı bilmez)
      const payment = card ? { payment: movePayment } : {};
      const res = await withApproval((pin) => post('/cash/movements', { kind: moveKind, amount: parseTL(moveAmount) ?? 0, description: moveDesc, categoryId, ...payment, ...recipientBody(), approverPin: pin }));
      if (res === null) return;
      toast.ok(card ? t('kasa.hareket.kaydedildi.kart') : t(`kasa.hareket.kaydedildi.${moveKind}`));
      setMoveKind(null);
      setMoveAmount('');
      setMoveDesc('');
      setMoveCategory(null);
      setMovePayment('nakit');
      setMoveRecipient(null);
      setMoveRecipientText('');
      refresh();
    } catch (e) {
      toast.err(errorMessage(e));
    } finally {
      moveBusy.current = false;
      setMoveSaving(false);
    }
  };

  // Gün sonu penceresi her açılışta baştan (açık adisyon varsa onlar, yoksa Kasayı say); sayım ve devir taslakta kalır.
  // Adisyondan dönüş (`takeDayCloseResume`) kaldığı adımdan sürer
  const startClose = () => {
    useDayCloseDraft.setState({ step: 0 });
    setClosing(true);
  };

  // Föy penceresi kaydedilmiş sayımla ve notla açılır (düzeltme sıfırdan sayım istemez)
  const openFill = (d: DayDetail) => {
    setFillCount(savedCount(d.summary.countedCash, d.cashCounts));
    setFillNote(d.note ?? '');
    setFillFor({ day: d.day, summary: d.summary, countedCash: d.summary.countedCash });
  };
  // Sayımsız kapanan günün sayımı Kasa'dan (KT1-PR2): rapor yetkisi olan föyü Z raporuyla açar (beklenen ve fark), olmayan
  // yalnız nakdi sayar (Z'siz; kasa rakamını gören farkı kayıttan sonra görür, kör kasiyer hiç görmez). Sunucu ilk sayımı yetkisiz kullanıcıdan yalnız son kapanan güne alır
  const openCountNow = async (d: BusinessDayDTO) => {
    if (can('rapor.gor')) {
      try {
        openFill(await get<DayDetail>(`/cash/days/${d.id}`));
      } catch (e) {
        toast.err(errorMessage(e));
      }
      return;
    }
    setFillCount(emptyCount());
    setFillNote('');
    setFillFor({ day: d, summary: null, countedCash: null, quick: true });
  };
  const saveCount = async () => {
    if (!fillFor || busy) return;
    // Föy nakit sayımıyla kaydedilir: "Sayılmadı" görünen sayaç ₺0 sayılmış gibi yazılmaz
    if (!countStarted(fillCount)) {
      // uyari-kodsuz: form
      toast.warn(t('kasa.foy.onceSay'));
      return;
    }
    setBusy(true);
    try {
      // Kaydedilmiş sayımı değiştirmek yetkili onayı ister. Not yazıldığı gibi gider: silinen not silinir
      // Banknot banknot sayım kapalıyken (varsayılan) yalnız toplam gider
      const banknotes = boot.settings.banknoteCount ? Object.fromEntries(Object.entries(fillCount.banknotes).filter(([, n]) => n > 0)) : {};
      // "Sayımı şimdi gir" yalnız nakdi sorar: ödeme türü tutarları gönderilmez (kapanışta yazılan slipler kalır), not
      // yazıldıysa gider (boş not kapanıştaki notu silmesin)
      const body = fillFor.quick
        ? { countedCash: fillCount.countedCash, ...(Object.keys(banknotes).length ? { banknotes } : {}), ...(fillNote.trim() ? { note: fillNote.trim() } : {}) }
        : { countedCash: fillCount.countedCash, methodCounts: fillCount.methodCounts, banknotes, note: fillNote.trim() };
      const done = await withApproval((pin) => post<{ summary: ZSummary | null; blind?: boolean }>(`/cash/days/${fillFor.day.id}/count`, { ...body, approverPin: pin }));
      if (done === null) return;
      // Kör kasada fark söylenmez (yanıtta özet yok)
      const diff = done.summary?.cashDiff;
      toast.ok(!fillFor.quick ? t('kasa.foy.kaydedildi') : diff == null ? t('kasa.foy.sayimKorFark') : diff === 0 ? t('kasa.foy.sayimTuttu') : t('kasa.foy.sayimFark', { fark: signedTL(diff) }));
      setFillFor(null);
      refresh();
    } catch (e) {
      toast.err(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  if (current.isPending) return <PageLoading />;
  if (current.isError && !current.data) {
    return (
      <div className="grid h-full place-items-center p-4">
        <ErrorState title={t('kasa.bilgiYok')} error={current.error} retrying={current.isFetching} onRetry={() => void current.refetch()} />
      </div>
    );
  }
  const day = current.data?.day ?? null;
  const summary = current.data?.summary ?? null;
  // Kör kasa: kasiyerin `kasa.rakam` yetkisi yoksa sunucu ara raporu ve beklenen nakdi göndermez
  const blind = current.data?.blind ?? false;
  const movements = current.data?.movements ?? [];
  const shiftCounts = current.data?.shiftCounts ?? [];
  // Dünden kalan açık günün uyarısı: Türkçede sunucunun metni aynen, başka dilde aynı kuralla sözlükten (gün ve ay adı da)
  const staleServer = current.data?.stale ?? null;
  // Türkçede sunucunun metni aynen; öbür dillerde şerit sözlükten, kararı sunucunun (istemcinin saati geride olsa da)
  const staleParts = dil === 'tr' ? null : staleBandParts(staleServer, day, dil);
  const stale = staleParts && day ? t(staleParts.dun ? 'kasa.eskiGun.dun' : 'kasa.eskiGun.eski', { tarih: staleParts.tarih, z: day.zNo }) : staleServer;
  const closedDay = day ? null : (current.data?.closedToday ?? null);
  // Sayımsız kapanan son gün: "Günü aç" kartında (otomatik gün sonu 05:00'ten sonra kapattıysa bugünün kartı yok)
  const countDue = day || closedDay ? null : (current.data?.countDue ?? null);
  const views = can('rapor.gor');
  const simulator = boot.integrations.okc.provider === 'simulator';
  // Gün sonu ladmin'e (lafmaliyet) gider mi: bağlantı kurulu ve bugün kapanacak gün eğitim günü değil (kurulum modunda
  // gerçek kullanım başlamadan kapanan gün gitmez; başladıktan sonra eğitim cihazında da gider)
  const ladminPush = boot.integrations.lafmaliyetPush && !(boot.integrations.trainingDay ?? boot.integrations.deneme);

  // Görünüm (Bugün, Geçmiş günler) ve eğitim cihazı sahnenin numaralı menüsünde: geniş ekranda solda, darda hap şeridi.
  // Eylemler Bugün'ün kendi şeridinde
  const menu =
    views || simulator ? (
      <div role="tablist" aria-label={t('kasa.gorunum')} className="lp-menu">
        {views &&
          (
            [
              ['bugun', t('kasa.sekme.bugun')],
              ['gecmis', t('kasa.sekme.gecmis')],
            ] as const
          ).map(([v, label]) => (
            <button
              key={v}
              type="button"
              role="tab"
              aria-selected={tab === v}
              onClick={() => {
                setTab(v);
                setSelected(null);
              }}
              className="lp-menu-item"
            >
              <span className="min-w-0 flex-1 truncate" data-text={label}>
                {label}
              </span>
            </button>
          ))}
        {simulator && (
          <Link to="/cihaz" className="lp-menu-item">
            <span className="min-w-0 flex-1 truncate" data-text={t('kabuk.baslik.cihaz')}>
              {t('kabuk.baslik.cihaz')}
            </span>
            <MonitorSmartphone aria-hidden="true" className="size-4 shrink-0" />
          </Link>
        )}
      </div>
    ) : undefined;

  return (
    <Stage
      name={t('nav.kasa.ad')}
      sub={
        day
          ? joinMeta([
              `Z ${day.zNo}`,
              fmtDateLong(day.date, dil),
              day.reopenedAt ? t('kasa.yenidenAcilisSaati', { saat: fmtTime(day.reopenedAt) }) : [t('kasa.acilisSaati', { saat: fmtTime(day.openedAt) }), day.openedByName].filter(Boolean).join(', '),
            ])
          : t('kasa.gunKapali')
      }
      menu={menu}
      leafLabel={t('nav.kasa.ad')}
      // Pano: kartlar zeminde yüzer, eylem çubuğu zeminin üstünde
      float
    >
    <div className="lp-leaf-pad">
      {tab === 'bugun' && !day && closedDay && (
        <div className="mx-auto max-w-md">
          <Card>
            <div className="space-y-4 p-6 text-center">
              <span aria-hidden="true" className="mx-auto grid size-12 place-items-center rounded-2xl bg-surface-3 text-ink-2">
                <Lock className="size-6" />
              </span>
              <div>
                <h2 className="text-lg font-semibold tracking-[-0.01em]">{t('kasa.kapandi.baslik')}</h2>
                <p className="tabular mt-1 text-sm font-medium text-ink-2">{joinMeta([`Z ${closedDay.zNo}`, closedDay.closedAt && t('kasa.kapanisSaati', { saat: fmtTime(closedDay.closedAt) })])}</p>
                <p className="mt-1 text-pretty text-sm text-muted">{t('kasa.kapandi.metin')}</p>
                {views && (
                  <Button
                    size="sm"
                    variant="soft"
                    icon={<FileText className="size-4" />}
                    className="mt-3"
                    onClick={() => {
                      setTab('gecmis');
                      setSelected(closedDay.id);
                    }}
                  >
                    {t('kasa.kapandi.zGor')}
                  </Button>
                )}
              </div>
              {can('kasa.gun') && closedDay.needsCount && <CountDue day={closedDay} today onCount={() => void openCountNow(closedDay)} />}
              {/* Pavo fişi ya da Beko Z raporu dakikalar sonra gelir (WhatsApp Web'den indirilir): "Bitti"den sonra da eklenir */}
              {can('kasa.gun') &&
                fotoKartiAcik(boot, closedDay) &&
                (photoOpen ? (
                  <div className="text-left">
                    <DayClosePhotoSlot day={closedDay} device={deviceOf(boot)} onSkip={() => setPhotoOpen(false)} />
                  </div>
                ) : (
                  <Button size="sm" variant="soft" icon={<Camera className="size-4" />} onClick={() => setPhotoOpen(true)}>
                    {t('kasa.kapandi.foto')}
                  </Button>
                ))}
              {can('kasa.gun') ? (
                <div className="space-y-4 border-t border-[var(--admin-divider)] pt-4">
                  <Field label={t('kasa.yenidenAc.neden')} hint={t('kasa.yenidenAc.nedenIpucu')} className="text-left" error={reasonError}>
                    <Input
                      ref={reasonRef}
                      value={reopenReason}
                      onChange={(e) => {
                        setReopenReason(e.target.value);
                        setReasonError(null);
                      }}
                      maxLength={200}
                      placeholder={t('kasa.yenidenAc.ornek')}
                    />
                  </Field>
                  <Button variant="primary" size="lg" block loading={busy} onClick={() => reopen(closedDay.id)}>
                    {t('kasa.yenidenAc.dugme')}
                  </Button>
                  <p className="text-xs text-muted">{t('kasa.yenidenAc.not')}</p>
                </div>
              ) : (
                <p className="text-sm text-muted">{t('kasa.yenidenAc.yetkiYok')}</p>
              )}
            </div>
          </Card>
        </div>
      )}

      {tab === 'bugun' && !day && !closedDay && (
        <div className="mx-auto max-w-md">
          <Card>
            <div className="space-y-4 p-6 text-center">
              {/* Gün açılmadı: sitenin kapı çizimi (açılış) */}
              <Illustration name="kapi" className="mx-auto size-20" />
              <div>
                <h2 className="text-lg font-semibold tracking-[-0.01em]">{t('kasa.ac.baslik')}</h2>
                <p className="mt-1 text-pretty text-sm text-muted">{t('kasa.ac.metin')}</p>
              </div>
              {can('kasa.gun') ? (
                <>
                  {countDue && <CountDue day={countDue} onCount={() => void openCountNow(countDue)} />}
                  {openingHint && 'suggested' in openingHint && (
                    // Kasa zinciri: önceki günün devri (lafmaliyet'in kasa raporu ya da AsilPOS'un sayımı); sayım yerine geçmez
                    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 rounded-[var(--r-tile)] bg-surface-2 px-4 py-3 text-left">
                      <div className="min-w-0">
                        <p className="text-[13px] text-muted">{t('kasa.ac.beklenen')}</p>
                        <p className="tabular text-lg font-semibold">{tl(openingHint.suggested)}</p>
                        <p className="text-pretty text-xs text-muted">{openingSourceText(openingHint, dil)}</p>
                      </div>
                      {/* Tuş takımının metni şubenin parasıyla (tam şilinde ayraçsız; Türk lirasında eskisi gibi) */}
                      <Button variant="soft" onClick={() => typeOpening(tusMetni(openingHint.suggested))}>
                        {t('kasa.ac.tutariYaz')}
                      </Button>
                    </div>
                  )}
                  {openingHint && 'check' in openingHint && !openingAsked && (
                    <p className="text-pretty text-sm text-muted">{t('kasa.ac.korMetin')}</p>
                  )}
                  {/* Kasa bilgisayarında tutar klavyeyle de yazılır (rakam, virgül, Backspace, Enter: günü aç) */}
                  <output aria-label={t('kasa.ac.nakit')} aria-live="polite" className="tabular font-headline block rounded-2xl border border-line-strong bg-surface-2 px-4 py-3 text-right text-4xl font-semibold">
                    <TypedAmount text={opening} />
                  </output>
                  <Numpad decimal keyboard onEnter={() => void openDay()} onKey={(k) => typeOpening(applyNumpadKey(opening, k, { decimal: true, maxLength: 9 }))} />
                  {openingNeedsReason && (
                    <Field
                      label={t('kasa.farkNedeni')}
                      hint={
                        openingOverLimit
                          ? t(openingDiff > 0 ? 'kasa.ac.fazla' : 'kasa.ac.eksik', { tutar: tl(Math.abs(openingDiff)) })
                          : openingAskedNow
                            ? t('kasa.zorunlu')
                            : t('kasa.farktaZorunlu')
                      }
                      className="text-left"
                      error={openingReasonError}
                    >
                      <Input
                        ref={openingReasonRef}
                        value={openingReason}
                        onChange={(e) => {
                          setOpeningReason(e.target.value);
                          setOpeningReasonError(null);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && !e.repeat) void openDay();
                        }}
                        maxLength={200}
                        enterKeyHint="done"
                        placeholder={t('kasa.farkOrnek')}
                      />
                    </Field>
                  )}
                  <Button variant="primary" size="xl" block loading={busy} onClick={openDay}>
                    {t('kasa.ac.dugme')}
                  </Button>
                </>
              ) : (
                <p className="text-sm text-muted">{t('kasa.ac.yetkiYok')}</p>
              )}
            </div>
          </Card>
        </div>
      )}

      {tab === 'bugun' && day && (
        <div className="space-y-3">
          {stale && (
            <Notice tone="warn" role="alert" title={stale}>
              {t('kasa.eskiGun.metin')}
            </Notice>
          )}
          {(can('kasa.hareket') || can('kasa.gun') || iadeVar) && (
            // Günün eylem şeridi: solda kasa hareketleri, sağda vardiya devri ve gün sonu (telefonda gün sonu sayfanın sonunda)
            <div className="flex flex-wrap items-center gap-2">
              {can('kasa.hareket') && (
                // Telefonda üç eşit sütun: dolgu daralır, dar telefonda ikon düşer ve etiket gerekirse iki satıra iner (kenara dayanmasın)
                <div className="grid w-full grid-cols-3 gap-2 sm:flex sm:w-auto">
                  {MOVE_KINDS.map((k) => {
                    const Icon = MOVE_ICON[k];
                    return (
                      <Button key={k} wrap icon={<Icon className="size-4" />} className={MOVE_BTN} onClick={() => openMove(k)}>
                        {moveLabel(k, t)}
                      </Button>
                    );
                  })}
                </div>
              )}
              {iadeVar && (
                <Link to="/iade" className={buttonClass('secondary', 'md', { className: 'max-sm:w-full' })}>
                  <RotateCcw aria-hidden="true" className="size-4" />
                  {t('iade.kasaDugmesi')}
                </Link>
              )}
              {can('kasa.gun') && (
                <div className={cn('flex gap-2 max-sm:w-full max-sm:[&>*]:flex-1 sm:ml-auto', stale && 'max-sm:hidden')}>
                  {/* Kasayı devret (vardiya devri): gün içinde kasiyer değişirken çekmece sayımı (gün sonu değil). Dünden açık
                      kalan günde (05:00'ten sonra) yok: önce gün sonu, sunucu da reddeder (stale_day) */}
                  {!stale && (
                    <Button icon={<ArrowLeftRight className="size-4" />} onClick={() => setHandover(true)}>
                      {t('kasa.devir.baslik')}
                    </Button>
                  )}
                  {/* Gün sonu rutin bir kapanıştır: birincil mürekkep; kırmızı iptal ve alarma ayrılır */}
                  <Button variant="primary" icon={<Lock className="size-4" />} className="max-sm:hidden" onClick={startClose}>
                    {t('kasa.gunSonu')}
                  </Button>
                </div>
              )}
            </div>
          )}

          {can('kasa.gun') && (
            // Yanlış yazılan açılış nakdi gün içinde düzeltilir (KASA-24S): günü açan kişi kasa devredilmeden doğrudan,
            // başkası ya da devirden sonra yetkili PIN'iyle; kapanmış günde yok (yeniden açılıp düzeltilir)
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted">
              <span>
                {t('kasa.acilisNakdi')} <span className="tabular font-semibold text-ink">{tl(day.openingCash)}</span>
              </span>
              {/* E2: kalem simgesiyle düğme olduğu belli (yalın metin gibi duruyordu); ayraç yok, düğme tutara yakın */}
              <Button size="sm" variant="ghost" icon={<PencilLine className="size-4" />} onClick={() => setOpeningFix(true)}>
                {t('kasa.duzelt')}
              </Button>
            </div>
          )}

          {summary ? (
            <ZView day={day} summary={summary} lafmaliyet={null} title={t('kasa.araRapor')}>
              <CashActivity movements={movements} counts={shiftCounts} />
            </ZView>
          ) : (
            <>
              <Notice tone="info" icon={<EyeOff />} title={<Terim ad="kör kasa">{t('kasa.korKasa')}</Terim>}>
                {t('kasa.korKasaMetin')}
              </Notice>
              <CashActivity movements={movements} counts={shiftCounts} />
            </>
          )}

          {/* Telefonda günün birincil eylemi altta: rapora bakılıp sonra kapanır */}
          {can('kasa.gun') && (
            <Button variant="primary" size="lg" block icon={<Lock className="size-4" />} className="sm:hidden" onClick={startClose}>
              {t('kasa.gunSonu')}
            </Button>
          )}
        </div>
      )}

      {tab === 'gecmis' && !selected && (
        <Card className="overflow-hidden">
          {days.isPending ? (
            <ListSkeleton rows={6} />
          ) : days.isError && !days.data ? (
            <ErrorState compact title={t('kasa.gecmis.alinamadi')} error={days.error} retrying={days.isFetching} onRetry={() => void days.refetch()} />
          ) : !days.data?.length ? (
            <EmptyState icon={<Receipt />} title={t('kasa.gecmis.bos')}>
              {t('kasa.gecmis.bosMetin')}
            </EmptyState>
          ) : (
            <ul className="divide-y divide-[var(--admin-divider)]">
              {days.data.map((d) => (
                <li key={d.id}>
                  {/* Z no, tarih ve altında adisyon ile durum rozetleri, ciro, ok: telefonda tarih kırılmaz, satırın açıldığı belli */}
                  <button
                    onClick={() => setSelected(d.id)}
                    className="grid w-full grid-cols-[auto_minmax(0,1fr)_auto_auto] items-center gap-x-3 px-4 py-3 text-left transition-colors duration-150 hover:bg-hover focus-visible:-outline-offset-2 active:bg-press"
                  >
                    <span className="tabular font-headline text-[15px] font-bold">Z {d.zNo}</span>
                    <span className="min-w-0">
                      <GecmisGunTarihi date={d.date} />
                      <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-muted">
                        <span>{d.closedAt ? t('kasa.gecmis.adisyon', { sayi: d.receipts ?? 0 }) : t('kasa.gecmis.acik')}</span>
                        {d.closedAt && d.cashDiff == null && <Badge tone="warn">{t('kasa.gecmis.foyYok')}</Badge>}
                        {d.cashDiff != null && d.cashDiff !== 0 && <Badge tone="red">{t('kasa.fark', { fark: signedTL(d.cashDiff) })}</Badge>}
                      </span>
                    </span>
                    <span className="tabular text-right text-sm font-semibold">{d.netSales != null ? tl(d.netSales) : '—'}</span>
                    <ChevronRight aria-hidden="true" className="size-4 text-muted" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}

      {tab === 'gecmis' && selected && !detail.data && (
        // Detay gelene dek sayfa boş kalmaz: dönüş düğmesi ve iskelet ya da hata
        <div className="space-y-3">
          <Button size="sm" variant="ghost" icon={<ChevronLeft className="size-4" />} className="sm:-ml-2" onClick={() => setSelected(null)}>
            {t('kasa.gecmis.listeyeDon')}
          </Button>
          <Card>
            {detail.isError ? (
              <ErrorState compact title={t('kasa.gecmis.raporYok')} error={detail.error} retrying={detail.isFetching} onRetry={() => void detail.refetch()} />
            ) : (
              <ListSkeleton rows={6} />
            )}
          </Card>
        </div>
      )}

      {tab === 'gecmis' && selected && detail.data && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="ghost" icon={<ChevronLeft className="size-4" />} className="sm:-ml-2" onClick={() => setSelected(null)}>
              {t('kasa.gecmis.listeyeDon')}
            </Button>
            {detail.data.day.closedAt && can('kasa.gun') && (
              <Button icon={<Coins className="size-4" />} className="ml-auto" onClick={() => openFill(detail.data!)}>
                {detail.data.summary.countedCash == null ? t('kasa.foy.gir') : t('kasa.foy.duzelt')}
              </Button>
            )}
            {detail.data.day.closedAt && isPatron && (
              <DeleteTrialDay
                dayId={detail.data.day.id}
                onDeleting={(basladi) => setSilinen(basladi ? detail.data!.day.id : null)}
                onDeleted={() => {
                  setSelected(null);
                  void qc.invalidateQueries({ queryKey: ['cash'] });
                }}
              />
            )}
          </div>
          <ZView day={detail.data.day} summary={detail.data.summary} lafmaliyet={detail.data.lafmaliyet} siliniyor={detail.data.day.id === silinen}>
            <CashActivity movements={detail.data.movements} counts={detail.data.shiftCounts ?? []} past />
            {/* Eski sunucu göndermez: kart yalnız alan varken */}
            {detail.data.worked && (
              <WorkedStaffCard
                dayId={detail.data.day.id}
                worked={detail.data.worked}
                editable={!!detail.data.day.closedAt && can('rapor.gor')}
                onSaved={() => void qc.invalidateQueries({ queryKey: ['cash', 'detail', detail.data!.day.id] })}
              />
            )}
          </ZView>
        </div>
      )}

      <Modal
        open={!!moveKind}
        onClose={() => setMoveKind(null)}
        size="sm"
        title={moveKind ? moveLabel(moveKind, t) : ''}
        subtitle={moveKind === 'harcama' && movePayment === 'sirket_karti' ? t('kasa.hareket.ipucu.kart') : moveKind ? t(`kasa.hareket.ipucu.${moveKind}`) : undefined}
      >
        <div className="space-y-3 p-4">
          <div>
            <output
              aria-label={t('kasa.hareket.tutar')}
              aria-live="polite"
              aria-invalid={!!moveError.amount || undefined}
              className={cn('tabular font-headline block rounded-2xl border bg-surface-2 px-4 py-3 text-right text-3xl font-semibold', moveError.amount ? 'border-[var(--admin-danger)]' : 'border-line-strong')}
            >
              <TypedAmount text={moveAmount} />
            </output>
            {moveError.amount && (
              <p role="alert" className="mt-1.5 text-[13px] text-danger-ink">
                {moveError.amount}
              </p>
            )}
          </div>
          <Numpad
            size="md"
            decimal
            keyboard
            onEnter={() => void addMove()}
            onKey={(k) => {
              setMoveAmount(applyNumpadKey(moveAmount, k, { decimal: true }));
              setMoveError((e) => ({ ...e, amount: undefined }));
            }}
          />
          {moveKind === 'harcama' && (
            // Ödeme yolu (sahibin isteği, 6 Aralık 2026): Nakit kasadan çıkar; Şirket kartı kasadaki nakitten düşmez,
            // Z'de ve raporlarda ayrı görünür
            <div role="group" aria-labelledby="harcama-odeme">
              <Label>
                <span id="harcama-odeme">{t('kasa.hareket.odeme')}</span>
              </Label>
              <div className="flex flex-wrap gap-2">
                {CASH_MOVE_PAYMENTS.map((p) => (
                  <Chip
                    key={p}
                    on={movePayment === p}
                    tone="ink"
                    className="pointer-fine:min-h-11"
                    onClick={() => {
                      setMovePayment(p);
                      setMoveError((x) => ({ ...x, category: undefined }));
                    }}
                  >
                    {t(`kasa.hareket.odeme.${p}`)}
                  </Chip>
                ))}
              </div>
            </div>
          )}
          {moveKind === 'harcama' && !!categories.data?.items.length && (
            // lafmaliyet'in personel gider kategorileri: satır "Kasadan çıkanlar"a bu kategoriyle gider (isteğe bağlı);
            // şirket kartıyla ödenende zorunlu (panelde Aylık harcamalar'a kategorisiyle yazılır)
            <div role="group" aria-labelledby="harcama-kategori">
              <Label hint={movePayment === 'sirket_karti' ? t('kasa.zorunlu') : t('kasa.istegeBagli')}>
                <span id="harcama-kategori">{t('kasa.hareket.kategori')}</span>
              </Label>
              <div className="flex flex-wrap gap-2">
                {categories.data.items.map((cat) => (
                  <Chip
                    key={cat.id}
                    on={moveCategory === cat.id}
                    tone="ink"
                    className="pointer-fine:min-h-11"
                    onClick={() => {
                      setMoveCategory(moveCategory === cat.id ? null : cat.id);
                      setMoveError((x) => ({ ...x, category: undefined }));
                    }}
                  >
                    {cat.name}
                  </Chip>
                ))}
              </div>
              {moveError.category && (
                <p role="alert" className="mt-1.5 text-[13px] text-danger-ink">
                  {moveError.category}
                </p>
              )}
            </div>
          )}
          {moveKind === 'teslim' && (
            // Paranın kime verildiği (zorunlu): gün sonunun "Devredecek nakit" adımıyla aynı seçici
            <RecipientPicker
              ref={recipientRef}
              users={recipients}
              value={moveRecipient}
              text={moveRecipientText}
              onPick={pickRecipient}
              onText={(text) => {
                setMoveRecipientText(text);
                setMoveError((x) => ({ ...x, recipient: undefined }));
              }}
              error={moveError.recipient}
            />
          )}
          <Field label={t('kasa.hareket.aciklama')} hint={moveKind === 'harcama' ? t('kasa.zorunlu') : t('kasa.istegeBagli')} error={moveError.desc}>
            <Input
              ref={descRef}
              value={moveDesc}
              onChange={(e) => {
                setMoveDesc(e.target.value);
                setMoveError((x) => ({ ...x, desc: undefined }));
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.repeat) void addMove();
              }}
              enterKeyHint="done"
              placeholder={t(`kasa.hareket.ornek.${moveKind ?? 'giris'}`)}
            />
          </Field>
          <Button variant="primary" block loading={moveSaving} onClick={addMove}>
            {moveKind ? t(`kasa.hareket.kaydet.${moveKind}`) : t('kasa.hareket.kaydet')}
          </Button>
          {/* Harcama ve teslim lafmaliyet'in "Kasadan çıkanlar"ına satır satır gider (gün sonu paketiyle); şirket kartı
              harcaması Aylık harcamalar'a */}
          {ladminPush && moveKind !== 'giris' && (
            <p className="text-center text-xs text-muted">
              {moveKind === 'harcama' && movePayment === 'sirket_karti' ? t('kasa.hareket.paneleKart') : t('kasa.hareket.panele')}
            </p>
          )}
        </div>
      </Modal>

      <DayCloseFlow
        open={(closing && (!!summary || blind)) || !!closeResult}
        onClose={() => setClosing(false)}
        day={day}
        summary={summary}
        blind={blind}
        movements={movements}
        ladminPush={ladminPush}
        onAdd={day && can('kasa.hareket') ? openMove : undefined}
        result={closeResult}
        onResult={(r) => {
          setCloseResult(r);
          refresh();
        }}
        onDone={() => {
          setCloseResult(null);
          setClosing(false);
        }}
      />

      <Modal
        open={!!fillFor}
        onClose={() => setFillFor(null)}
        size="lg"
        title={t(fillFor?.quick ? 'kasa.foy.sayimBaslik' : 'kasa.foy.baslik', { z: fillFor?.day.zNo ?? '' })}
        subtitle={fillFor?.quick ? t('kasa.foy.sayimAlt') : fillFor?.countedCash == null ? t('kasa.foy.sayimsizAlt') : t('kasa.foy.duzeltAlt')}
        footer={
          <div className="grid grid-cols-2 gap-2 sm:flex sm:justify-end">
            <Button onClick={() => setFillFor(null)}>{t('kasa.vazgec')}</Button>
            <Button variant="primary" wrap loading={busy} onClick={saveCount}>
              {fillFor?.quick ? t('kasa.foy.sayimKaydet') : t('kasa.foy.kaydet')}
            </Button>
          </div>
        }
      >
        <div className="space-y-4 p-5">
          {fillFor && (
            <CashCount
              summary={fillFor.summary}
              value={fillCount}
              onChange={setFillCount}
              defaultMode={fillFor.quick ? 'toplam' : undefined}
              cashOnly={fillFor.quick}
              blindNote={fillFor.quick ? t('kasa.foy.korNot') : undefined}
              // Rakam gören ama rapor yetkisi olmayan (vardiya sorumlusu): beklenen Z'siz bilinmez, fark kayıttan sonra
              // bildirimde gelir; kör kasiyere eski metin
              afterSave={fillFor.quick && !blind}
            />
          )}
          <Field label={t('kasa.not')}>
            <Input value={fillNote} onChange={(e) => setFillNote(e.target.value)} />
          </Field>
        </div>
      </Modal>

      {day && <OpeningCorrectModal day={day} expected={current.data?.openingExpected} open={openingFix} onClose={() => setOpeningFix(false)} onSaved={refresh} />}

      <ShiftHandoverModal open={handover} onClose={() => setHandover(false)} summary={summary} prevDiff={shiftCounts.at(-1)?.diff ?? 0} />
    </div>
    </Stage>
  );
}

/**
 * Geçmiş günler satırının tarihi. Türkçede eskisi gibi başlıksız (kafenin HTML'i aynı); öbür dillerde haftanın günüyle
 * uzun ("Wednesday, 16 December 2026"), en dar telefonda kısalırsa tamamı başlıkta
 */
export function GecmisGunTarihi({ date }: { date: string }) {
  const dil = useDilDegeri();
  const metin = fmtDateLong(date, dil);
  return (
    <span className="block truncate text-sm font-medium" title={dil === 'tr' ? undefined : metin}>
      {metin}
    </span>
  );
}

/** Kasa hareketleri ve vardiya devirleri yan yana (devir yoksa hareketler tam genişlik); rakam şeridinin altında */
function CashActivity({ movements, counts, past }: { movements: Movement[]; counts: ShiftCountDTO[]; past?: boolean }) {
  return (
    <div className={cn('grid gap-3 lg:items-start', counts.length > 0 && 'lg:grid-cols-2')}>
      <MovementsCard movements={movements} past={past} />
      <ShiftCountsCard counts={counts} />
    </div>
  );
}

/** Kasa hareketleri kartı (satırları `MovementList`, gün sonu penceresiyle ortak) */
function MovementsCard({ movements, past }: { movements: Movement[]; past?: boolean }) {
  const t = useT();
  return (
    <Card title={t('kasa.hareket.kart')}>
      {movements.length === 0 ? (
        <EmptyState compact icon={<Coins />} title={past ? t('kasa.hareket.gunYok') : t('kasa.hareket.bugunYok')}>
          {past ? undefined : t('kasa.hareket.bosMetin')}
        </EmptyState>
      ) : (
        <MovementList movements={movements} />
      )}
    </Card>
  );
}

/**
 * Sayımsız kapanan günün sayımı Kasa'dan (KT1-PR2): gün sonunda "Şimdi sayamıyorum" denmiş, gün Uzaktan ya da otomatik
 * kapanmış. Sayım girilince kasa zinciri tamamlanır: yarın açılışta beklenen tutar bu sayım olur. Tutar, beklenen ve fark
 * yazılmaz (kör kasa)
 */
function CountDue({ day, today, onCount }: { day: BusinessDayDTO; today?: boolean; onCount: () => void }) {
  const t = useT();
  const dil = useDilDegeri();
  return (
    <div role="group" aria-label={t('kasa.sayimYok.ad')} className="space-y-2 rounded-[var(--r-tile)] border border-warning-line bg-warning-soft px-4 py-3 text-left">
      <p className="text-pretty text-sm text-ink">
        <span className="font-semibold">{today ? t('kasa.sayimYok.bugun') : t('kasa.sayimYok.gun', { z: day.zNo, tarih: fmtDateShort(day.date, dil) })}</span>
        <span className="block text-ink-2">{today ? t('kasa.sayimYok.yarin') : t('kasa.sayimYok.acarken')}</span>
      </p>
      <Button size="sm" variant="soft" icon={<Coins className="size-4" />} onClick={onCount}>
        {t('kasa.sayimYok.dugme')}
      </Button>
    </div>
  );
}
