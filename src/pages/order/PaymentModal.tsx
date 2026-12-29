import { useEk, useKapi } from '@/lib/profilKapisi';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Banknote, Check, CheckCircle2, CreditCard, Droplets, Gift, Globe, HandCoins, Landmark, type LucideIcon, NotebookPen, Printer, RotateCcw, Smartphone, UserPlus, Users, UtensilsCrossed, Wallet } from 'lucide-react';
import { type ReactNode, useEffect, useId, useMemo, useRef, useState } from 'react';
import { COMP_KINDS, compReasonsOf } from '@shared/comp';
import { alinacakTutar, elleTuruUygun, secimKimin } from '@shared/elle-islem';
import { paraKesri, parseTL, splitEven, suggestCash, tl, tlShort } from '@shared/money';
import { amountForItems, itemPayLines, unpaidLineAmount } from '@shared/order-calc';
import { fmtTime } from '@shared/time';
import type { CompKind, CompPersonKind, OrderDTO, PaymentMethodDTO } from '@shared/types';
import { Button } from '@/components/ui/Button';
import { Chip, Input, Segmented, Stepper } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { applyNumpadKey, Numpad, useNumpadKeys } from '@/components/ui/Numpad';
import { KodSatiri } from '@/components/ui/Kopyala';
import { Badge, Notice } from '@/components/ui/misc';
import { ParaUyarisiKutusu, useParaUyarilari } from '@/components/ParaUyarisi';
import { typeOverPrefill } from '@/lib/numpad';
import { confirmDialog, promptDialog } from '@/components/ui/Confirm';
import { deviceResult, deviceRoute, offDeviceLabel, okcPanelAuto, otherPosButton, otherPosNote } from '@shared/odeme-fisi';
import { payConfirmFor, payConfirmGate } from '@shared/odeme-onay';
import { cesitliAd } from '@shared/urun-alanlari';
import { mealPosCashierWarning, tokenOperatorFor } from '@shared/yemek-karti';
import { REMOTE } from '@/lib/remote';
import { HediyeFisiDugmesi } from '@/components/HediyeFisiDugmesi';
import { deviceCopyHere, printAfterComp, printAfterPayment } from '@/lib/after-payment';
import { ApiError, errorMessage, get, post, put } from '@/lib/api';
import { pavoRetMetni, retIletisiBol } from '@shared/pavo-kdv-ret';
import { posIletisiBol } from '@shared/pos-yonlendirme';
import { useAuth, useCan } from '@/lib/auth';
import { useBoot } from '@/lib/boot';
import { cn } from '@/lib/cn';
import { type Bekleyen, bekleyenOku, denemeEkle, gonderimSonucu, gonderilmedi, gonderimBitti, gonderimKimligi, gonderimYaz, odemeBekliyor, type OdemeIstegi, useBekleyenler } from '@/lib/cihaz-gonderimi';
import { denemeBirakilir, newRequestId, odemeSonucu } from '@/lib/requestId';
import { onLive } from '@/lib/live';
import { BillReceipt, type FisOdemesi, printNow } from '@/lib/print';
import { sonUyariEkle } from '@/lib/son-uyarilar';
import { toast } from '@/lib/toast';
import { callFor } from '@shared/service-mode';
import { useServiceMode } from '@/lib/serviceMode';
import type { EkranUyarisi } from '@/lib/uyari-baglami';
import { IslemKoduAlani, islemKoduDurumu, islemKoduGovdesi, yineDeKullanSor } from '@/components/IslemKoduAlani';
import { parcala, t, useDilDegeri, useT } from '@/lib/dil';
import { canliMetin, compAdi, compAlt, compBitti, compIpucu, compKapat, compOnay, hazirAd, masaNoAdi } from '@/lib/kafe-dil';
import { CustomerModal } from './CustomerModal';
import { OdenmezModal } from './OdenmezModal';
import { amountPaidHereOf, OkcPanel, type ReceiptDTO, useOkcReceipts } from './OkcPanel';
import { ReasonModal } from './TableOps';
import { TypedAmount } from './TypedAmount';

type Mode = 'tutar' | 'kalem' | 'paylas';

/** Ciro dışı kapanış düğmeleri: ikram hediye, ödenmez el, zayi damla (İşlemler menüsüyle aynı) */
const COMP_ICON: Record<CompKind, ReactNode> = { ikram: <Gift className="size-4" />, odenmez: <HandCoins className="size-4" />, zayi: <Droplets className="size-4" /> };

export const toInput = (k: number) => (k % 100 === 0 ? String(k / 100) : (k / 100).toFixed(2).replace('.', ','));

/** Seçim kartı (ödeme türü, kalem satırı): seçili mürekkep kenar (Keel `.k-picked`); dinlenmede ince kenar */
export const choice = (on: boolean) =>
  cn('rounded-xl border transition-[color,background-color,border-color,box-shadow] duration-150', on ? 'k-picked' : 'border-line bg-surface text-ink hover:border-[var(--admin-border-field)] hover:bg-hover active:bg-press');

/** Tuş takımıyla yazılan alan (Tutar, Verilen): düğme görünümünde, rakam Inter; yazılan alan mürekkep kenar ve kuyu halka */
export const typedField = (on: boolean) =>
  cn('tabular w-full rounded-xl border px-4 text-right font-headline font-semibold transition-[border-color,box-shadow] duration-150', on ? 'border-[var(--k-select)] ring-4 ring-[var(--k-well-2)]' : 'border-line-strong hover:border-[var(--admin-border-field)]');

/** Ödeme türünün ikonu (karonun içinde, türün renginde): nakit banknot, kart, yemek kartı çatal bıçak, havale banka, mobil para telefon */
const PAY_ICON: Record<PaymentMethodDTO['kind'], LucideIcon> = { nakit: Banknote, kart: CreditCard, yemek: UtensilsCrossed, havale: Landmark, cari: NotebookPen, online: Globe, diger: Wallet, mobil: Smartphone };

/** Bölüm etiketi (Ödeme türü, Verilen, Ciro dışı kapat): 13 px, gri */
export const SECTION = 'mb-2 text-[13px] font-medium text-muted';

/**
 * Ödeme penceresi. Telefonda tek sütun; tablet ve bilgisayarda solda tutar (tuş takımı, kalem seçimi ya da paylar) ve
 * altında yazarkasa ile alınan ödemeler, sağda ödeme türü, verilen ve bahşiş. Ödeme düğmesi pencerenin alt şeridinde:
 * kaydırınca kaybolmaz, para üstü ve bahşiş yanında yazar.
 */
export function PaymentModal({
  order,
  open,
  onClose,
  onDone,
  act,
  doneLabel,
}: {
  order: OrderDTO;
  open: boolean;
  onClose: () => void;
  /** `comp`: adisyon ödeme alınmadan ciro dışı kapandı (müşteri ekranına teşekkür ve tutar gitmez) */
  onDone: (closed: boolean, opts?: { comp?: CompKind }) => void;
  act: <T>(fn: (approverPin?: string) => Promise<T>, ok?: string) => Promise<T | null>;
  /** Kapanan adisyonun sonuç düğmesi (gün sonundan açılan adisyonda "Gün sonuna dön"); yoksa tezgâhta "Yeni satış", gerisinde "Tamam" */
  doneLabel?: string;
}) {
  const boot = useBoot();
  const paylasAcik = useKapi('masa');
  // Mağazanın satış ekranı (KP-15a): "adisyon" yerine "satış"; ciro dışı kapanış (ikram, ödenmez, zayi) burada yok
  const magaza = useEk('magazaSatis');
  const can = useCan();
  const qc = useQueryClient();
  const serviceMode = useServiceMode();
  const remaining = order.total - order.paid;
  const split = order.split;
  const [mode, setMode] = useState<Mode>('tutar');
  const [amountText, setAmountText] = useState('');
  const [method, setMethod] = useState<PaymentMethodDTO | null>(null);
  const [givenText, setGivenText] = useState('');
  /** Verilen nakit bu pencerede yazıldı mı: sonra boşaltıldıysa müşteri tam para verdi (yeniden açılan pencerede alan boş gelir) */
  const verilenYazildi = useRef(false);
  useEffect(() => {
    if (givenText) verilenYazildi.current = true;
  }, [givenText]);
  const [tipText, setTipText] = useState('');
  /** İşlem kodu (KP-18): yalnız kod soran türde (Türkiye'de hiç) */
  const [refText, setRefText] = useState('');
  const [refTouched, setRefTouched] = useState(false);
  const refInput = useRef<HTMLInputElement>(null);
  /** "Yine de kullan" onaylandı: istek `referenceOverride` ile gider (yetkili PIN'i sorulursa yeniden denemede de) */
  const refOverride = useRef(false);
  const tt = useT();
  const dil = useDilDegeri();
  const [focus, setFocus] = useState<'tutar' | 'verilen' | 'bahsis'>('tutar');
  const [selection, setSelection] = useState<Record<string, number>>({});
  /** Paylaş › Elle'de kaydedilmemiş pay tutarı var */
  const [sharesDirty, setSharesDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  /** Hesabı bölme ya da paylaşımı kaldırma sürüyor (ödeme düğmesinin göstergesinden ayrı) */
  const [splitBusy, setSplitBusy] = useState<'set' | 'clear' | null>(null);
  /** `odeme`: bu ekranda alınan ödeme; sonuç ekranından basılan fiş için (kör kasada kapanan satışın dökümü boş gelir) */
  const [result, setResult] = useState<{ change: number | null; closed: boolean; amount: number; tip: number; method: string; share: string | null; odeme?: FisOdemesi } | null>(null);
  /** Ciro dışı kapanış: gerekçe penceresi açık olan tür */
  const [comp, setComp] = useState<CompKind | null>(null);
  /** Açık hesap için müşteri bu pencerenin içinden eklenir (İşlemler menüsü pencerenin arkasında kalır) */
  const [customerOpen, setCustomerOpen] = useState(false);
  const methodsId = useId();
  /** Fiziksel klavye dinleyicisinin kökü: üstte onay ya da gerekçe penceresi açıkken tuşlar ona gider */
  const panelRef = useRef<HTMLDivElement>(null);
  /** Tutar alanı ve Verilen alanı: tür ya da hızlı tutar seçilince odak buraya döner, Enter ödemeyi alır */
  const amountRef = useRef<HTMLButtonElement>(null);
  const givenRef = useRef<HTMLButtonElement>(null);
  /**
   * Tutar alanındaki değer pencerenin önceden doldurduğu (kalan, Tamamı, Yarısı): seçili metin gibi, ilk rakam onun
   * yerine geçer ("250" üstüne 100 yazılınca 100 olur, 250100 değil)
   */
  const [prefilled, setPrefilled] = useState(true);
  /** Süren ödeme denemesi: ekranda görülenler (tür, tutar, pay, kalemler, bahşiş, ödeme listesi) ve kimliği */
  const attempt = useRef<{ key: string; id: string } | null>(null);
  /** Öde'nin onay kapısı: onay açıkken ikinci basış yeni pencere açmaz; vazgeçilirse ödeme hiç yapılmaz */
  // "Başka POS'tan çekildi" onayı onay kodunu da sorar (isteğe bağlı): girilen kod ödemenin notuna gider
  const otherPosCodeRef = useRef('');
  const confirmGate = useRef(
    payConfirmGate(async (ask) => {
      if (!ask.field) return confirmDialog(ask);
      const code = await promptDialog({ ...ask, label: ask.field.label, maxLength: ask.field.maxLength });
      otherPosCodeRef.current = code ?? '';
      return code != null;
    }),
  );
  // Yazarkasada bekleyen sepet: sunucu bu adisyonda ödemeyi, ciro dışı kapanışı ve ödeme iptalini reddeder (okc_pending)
  // Sonucu öğrenilmemiş gönderim ve ödeme isteği pencerenin dışında durur (lib/cihaz-gonderimi.ts): pencere kapansa, başka
  // adisyona gidilse de kaybolmaz; gönderim sürerken fişler pencere kapalıyken de okunur
  const bekleyen = useBekleyenler((s) => s.kayitlar[order.id]) as Bekleyen<OdemeIstegi> | undefined;
  const gonderim = bekleyen?.gonderim ?? null;
  const okc = useOkcReceipts(order, open || !!gonderim);
  const devicePending = !!okc.pending;
  /** Sepet cihaza gidince durumu ve iptali en üstte: telefonda gönder düğmesi aşağıdaydı, kutu görünür yere gelsin */
  const pendingRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (devicePending) pendingRef.current?.scrollIntoView({ block: 'nearest' });
  }, [devicePending]);

  /**
   * Yazarkasa sonucu burada karşılanır; pencere kapalıyken de (bileşen adisyon ekranıyla birlikte durur). Cihaz ödeyince
   * satış tamamlanır: sepet temizlenir, müşteri ekranı teşekkür eder, tezgâhta yeni satış açılır. Sepeti bu cihaz
   * gönderdiyse pencere Kapat'la kapatılmış olsa da sonuç kaybolmaz; kapalı pencerede başka cihazın sepeti bu ekranı
   * değiştirmez. Güncel `open` ve `onDone` ref'ten okunur: dinleyici her çizimde yeniden kurulmaz
   */
  const okcSentHere = useRef<string | null>(null);
  /**
   * "Ödemeyi al" sepeti cihaza yolladı (otomatik gönderim): cihaz reddeder ya da iptal ederse `deviceError` sade nedeni ve
   * "Yeniden dene"yi gösterir. Sonuç ekranı (para üstü) sepetin kendi gönderiminden çizilir (`gonderimSonucu`)
   */
  const autoSent = useRef(false);
  const [deviceError, setDeviceError] = useState<string | null>(null);
  /**
   * Sepet cihaza gönderilirken yanıt gelmedi (K-303): cihaz ödemeyi almış olabilir. Fişi görünene dek uyarı durur
   */
  const cihazBelirsiz = gonderim?.belirsizAt != null && !okc.data?.some((r) => r.basket?.istek === gonderim.id) ? { at: gonderim.belirsizAt } : null;
  /** Sonucu bu ekranda karşılanmış fiş: canlı olay ile yinelemenin yanıtı aynı ödemeyi iki kez göstermesin */
  const karsilanan = useRef<string | null>(null);
  /**
   * Ödemenin yanıtı gelmedi (K-306): kasa yazmış olabilir. İstek olduğu gibi saklanır; "Yeniden dene" (ve Enter) ekranda
   * ne değişmiş olursa olsun aynı isteği aynı kimlikle yineler: sunucu yazdıysa ilk sonucu döner, ikinci kez yazmaz
   */
  const odemeBelirsiz = bekleyen?.odeme ?? null;
  const latest = useRef({ open, onDone, boot });
  useEffect(() => {
    latest.current = { open, onDone, boot };
  });
  useEffect(() => {
    let seen: number | null = null;
    return onLive((e) => {
      if (e.topic !== 'okc' || e.orderId !== order.id) return;
      if (e.kind === 'okc.cancelled' || e.kind === 'okc.error') {
        // Bu ekranın otomatik gönderdiği sepet cihazda reddedildi ya da iptal edildi: neden pencerede, ödeme yeniden denenir.
        // AsilPOS'tan "Sepeti iptal et" (olayı yapan kullanıcı belli) müşteri reddi değildir: uyarı çıkmaz
        // Para uyarısı (K-301, K-302) kendi kutusunda durur, "Yeniden dene" önerilmez
        if (e.kod) {
          autoSent.current = false;
          setDeviceError(null);
        } else if (autoSent.current && !(e.kind === 'okc.cancelled' && e.byUserId)) setDeviceError(e.kind === 'okc.cancelled' ? t('odeme.cihazVazgecti') : (e.message ?? t('odeme.cihazAlmadi')));
        // Kod 224'te sepet cihazda kalmaz: bu satış için sonuç beklenmez
        if (e.kind === 'okc.cancelled' || pavoRetMetni(e.message)) {
          okcSentHere.current = null;
          autoSent.current = false;
          gonderimBitti(order.id);
        }
        return;
      }
      if (e.kind !== 'okc.paid' || e.seq === seen) return;
      const suren = bekleyenOku(order.id).gonderim;
      const closed = !!e.message?.includes('kapandı');
      // Sepeti bu ekran gönderdi (adisyondan çıkılıp dönülmüş olsa da). Başka ekranın sepeti ödendiyse bu ekranın yanıtsız
      // gönderimi (K-303) sonuçlanmış sayılmaz, tutarı da onun değildir
      if (suren && e.istek === suren.id) okcSentHere.current = order.id;
      if (closed || e.istek === suren?.id) gonderimBitti(order.id);
      if (e.receiptId && e.receiptId === karsilanan.current) return;
      const { open: shown, onDone: done } = latest.current;
      if (!shown && okcSentHere.current !== order.id) return;
      seen = e.seq;
      karsilanan.current = e.receiptId ?? null;
      okcSentHere.current = null;
      autoSent.current = false;
      setDeviceError(null);
      // İşyeri nüshası uygulama düzeyinde basılır (useDeviceCopies): pencere ya da adisyon ekranı kapanmış olsa da
      // Otomatik gönderimde sonuç ekranı pencerede (para üstü ve "Yeni satış"); öteki durumlar bugünkü gibi
      // Para üstü ve tür cihazın gerçek ödemelerinden (müşteri cihazda başka türle ödemiş olabilir)
      const amount = e.tutar ?? 0;
      const r = gonderimSonucu(suren, { istek: e.istek, tutar: amount, paid: e.paid?.map((p) => ({ ...p, name: hazirAd('odeme', p.name) })) });
      if (shown && r) {
        setResult({ change: r.change, closed, amount, tip: 0, method: hazirAd('odeme', r.method), share: null });
        return;
      }
      toast.ok(e.message ? canliMetin(e.message) : t('odeme.cihazdaOdendi'));
      // Kapalı pencerede adisyonu kapatmayan cihaz ödemesi yalnız bildirilir: açık başka pencere (İşlemler) kapanmasın
      if (shown || closed) done(closed);
    });
  }, [order.id]);

  useEffect(() => {
    if (!open) return;
    attempt.current = null;
    confirmGate.current.reset();
    // Hesap daha önce bölündüyse pencere doğrudan paylarla açılır
    setMode(order.split ? 'paylas' : 'tutar');
    setAmountText(toInput(alinacakTutar(order)));
    setPrefilled(true);
    setMethod(null);
    setGivenText('');
    verilenYazildi.current = false;
    setTipText('');
    setRefText('');
    setRefTouched(false);
    refOverride.current = false;
    setFocus('tutar');
    setSelection({});
    setResult(null);
    setComp(null);
    setCustomerOpen(false);
    setDeviceError(null);
    // Yalnız pencere açılınca sıfırla (sonucu öğrenilmemiş gönderim ve ödeme isteği durur)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const cihazBelirsizOldu = (id: string) => {
    const at = Date.now();
    gonderimYaz(order.id, id, { belirsizAt: at });
    sonUyariEkle({ kod: 'K-303' }, at);
  };
  /**
   * Gönderimin sonucu ilk sepetin bugünkü hâlidir: yinelemenin yanıtından ya da fiş listesinden gelir (canlı olay bağlantı
   * kopukken kaçmış olabilir). Bekliyorsa pencere onu gösterir; ödendiyse satış burada tamamlanır; ödenmediyse nedeni yazar,
   * sonraki basış yeni gönderimdir
   */
  const yinelemeSonucu = (r: ReceiptDTO, son: OrderDTO) => {
    if (r.status === 'gonderildi' || r.status === 'kilitli') return;
    const suren = bekleyenOku(order.id).gonderim;
    gonderimBitti(order.id);
    okcSentHere.current = null;
    autoSent.current = false;
    // Para uyarısı (K-301, K-302) kendi kutusunda durur
    if (r.uyari || r.id === karsilanan.current) return;
    // KDV reddinin (kod 224) olayı kaçtıysa da kasiyer ham cihaz sözünü değil açıklamalı cümleyi görür
    const neden = r.error && pavoRetMetni(r.error) ? tt('hata.yazarkasa.pavoRet', { cihaz: r.error }) : r.error;
    if (r.status !== 'tamamlandi') return setDeviceError((e) => e ?? neden ?? tt(r.status === 'iptal' ? 'odeme.cihazVazgecti' : 'odeme.cihazAlmadi'));
    karsilanan.current = r.id;
    setDeviceError(null);
    const closed = son.status === 'kapali';
    // Kör kasada kapanan adisyonun ödemeleri gelmez: tür ve para üstü cihazın fişinden okunur
    const yazilan = son.payments.filter((p) => r.paymentIds?.includes(p.id));
    const paid = yazilan.length ? yazilan.map((p) => ({ kind: boot.paymentMethods.find((m) => m.id === p.methodId)?.kind ?? '', name: hazirAd('odeme', p.methodName), amount: p.amount })) : undefined;
    const sonucu = gonderimSonucu(suren, { istek: r.basket?.istek, tutar: r.amount, paid });
    if (!sonucu || !latest.current.open) {
      toast.ok(tt('odeme.cihazdaOdendi'));
      if (latest.current.open || closed) onDone(closed);
      return;
    }
    setResult({ change: sonucu.change, closed, amount: r.amount, tip: 0, method: hazirAd('odeme', sonucu.method), share: null });
  };
  // Süren gönderimin fişi listede sonuçlanmış: olayı kaçmıştır (bağlantı koptu, adisyondan çıkıldı). Sonuç dokunuş beklemeden
  // karşılanır; adisyon okunamazsa kimlik durur, sonraki basış aynı kimlikle sonucu öğrenir
  const sonuclanan = gonderim ? okc.data?.find((r) => r.basket?.istek === gonderim.id && r.status !== 'gonderildi' && r.status !== 'kilitli') : undefined;
  const sonuclandi = useRef(yinelemeSonucu);
  useEffect(() => {
    sonuclandi.current = yinelemeSonucu;
  });
  useEffect(() => {
    const id = sonuclanan?.basket?.istek;
    if (!sonuclanan || !id) return;
    let birakildi = false;
    void get<OrderDTO>(`/orders/${order.id}`)
      .then((son) => {
        if (birakildi || bekleyenOku(order.id).gonderim?.id !== id) return;
        // Kasiyerin sildiği ya da elle gönderdiği sepette söylenecek bir şey yok: sonucu "Son sepet" satırında
        if (sonuclanan.status === 'silindi' && bekleyenOku(order.id).gonderim?.belirsizAt == null) {
          autoSent.current = false;
          okcSentHere.current = null;
          return gonderimBitti(order.id);
        }
        sonuclandi.current(sonuclanan, son);
      })
      .catch(() => {
        // Kimlik duruyor: sonraki basış sonucu aynı kimlikle öğrenir
      });
    return () => {
      birakildi = true;
    };
    // Fişin sonucu değişince bir kez; yinelemeSonucu ref'ten okunur
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [order.id, sonuclanan?.id, sonuclanan?.status]);
  /** Ödeme alındı, adisyon açık: tutar kalana (cihazda alınan para bekliyorsa ona) döner, seçimler boşalır */
  const kalanaDon = (o: Pick<OrderDTO, 'total' | 'paid' | 'elle' | 'split'>) => {
    prefillAmount(alinacakTutar(o));
    // Bölünmüş hesapta cihazın parası paylardan ayrı işlenir; bitince sıradaki paya dönülür
    if (o.split?.shares.length) setMode(o.elle && o.elle.tutar < o.total - o.paid ? 'tutar' : 'paylas');
    setSelection({});
    setGivenText('');
    verilenYazildi.current = false;
    setTipText('');
    setRefText('');
    setRefTouched(false);
    refOverride.current = false;
    setMethod(null);
    setFocus('tutar');
  };

  // Bu adisyonun para uyarısı: parası cihazda alınmış ödeme (K-301) kapatılmadan yeniden ödeme alınmaz (sunucu da reddeder)
  const paraUyarisi = useParaUyarilari().find((u) => u.orderId === order.id);
  const alinmisOdeme = paraUyarisi?.kod === 'K-301';
  // Uyarısı kapatılmış ama adisyona henüz işlenmemiş cihaz ödemesi: cihaza yeniden gitmez, yalnız elle işlenir. Tutar
  // ödenenle aynı yanıttan okunur: fişlerin listesinden okunsa elle ödemeden sonra eski kalır, aynı para iki kez yazılırdı
  const elle = Math.min(Math.max(0, remaining), order.elle?.tutar ?? 0);
  /** Cihazın parası hesabın yalnız bir kısmı: paylar onu işlemez, önce o tutar yazılır (sunucu da reddeder) */
  const elleKismi = elle > 0 && elle < remaining;
  useEffect(() => {
    if (!open || elle <= 0) return;
    if (!split || elleKismi) setMode('tutar');
    prefillAmount(elle);
    // Tutar yalnız elle işlenecek ödeme belli olunca ve değişince dolar
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, elle]);

  const unpaidItems = order.items.filter((i) => !i.voided && !i.complimentary && i.qty - i.paidQty > 0 && (order.totals.lineNet[i.id] ?? 0) > 0);
  // Seçim yalnız ödenebilir kalemlerden gider: başka cihazda ikram ya da iptal edilen kalem seçimde kalmasın
  const picked = useMemo(
    () =>
      Object.entries(selection)
        .filter(([id, q]) => q > 0 && unpaidItems.some((i) => i.id === id))
        .map(([itemId, qty]) => ({ itemId, qty })),
    // unpaidItems order'dan türer
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [order, selection],
  );
  const payLines = useMemo(() => itemPayLines(order.items, order.payments), [order]);
  const itemsAmount = useMemo(
    () =>
      amountForItems(
        order.totals,
        payLines,
        picked.map((s) => ({ lineId: s.itemId, qty: s.qty })),
        paraKesri(),
      ),
    [order, payLines, picked],
  );
  // Bu ödeme o tutarı mı işliyor: seçilenler öbür müşterinin kalemleriyse olağan ödemedir. Cihazın kalemi başkasıyla birlikte
  // seçilirse ikisi ayrı alınır: birlikte "Başka yoldan aldım" denseydi alınmamış para alınmış yazılırdı
  const secim = elle > 0 && mode === 'kalem' && picked.length > 0 ? secimKimin(picked, Math.min(remaining, itemsAmount), order.elle, (id) => unpaidItems.reduce((a, i) => a + (i.id === id ? i.qty - i.paidQty : 0), 0)) : null;
  const elleIsi = elle > 0 && secim !== 'baska';
  const elleEngeli = secim === 'karisik' ? tt('odeme.adim.elleAyri') : mode === 'paylas' && elleKismi ? tt('odeme.adim.onceElle') : null;

  // Paylar: ödenenler ödemelerdeki pay numarasından, ödenmeyenler sunucunun hesabından (split.shares)
  const paidShares = order.payments.filter((p) => !p.refundedAt && p.shareNo != null).sort((a, b) => (a.shareNo ?? 0) - (b.shareNo ?? 0));
  const freeNos = useMemo(() => {
    if (!split) return [];
    const used = new Set(paidShares.map((p) => p.shareNo));
    return Array.from({ length: split.people }, (_, i) => i + 1).filter((n) => !used.has(n));
  }, [split, paidShares]);
  const nextShare = split?.shares[0] ?? 0;
  /** Türün ekranda ve onay penceresinde görünen adı (hazır ad kişinin dilinde); sunucuya ve fişe kayıttaki ad gider */
  const gorunenTur = method && { ...method, name: hazirAd('odeme', method.name) };

  // Tutar kipinde yazılan kalana kırpılmaz: fazlası reddedilir (bankanın POS'undan çekilenle AsilPOS'a yazılan ayrışmasın).
  // Kalem ve pay kiplerinde tutar sunucunun hesabıdır, kalanla sınırlı
  const typed = parseTL(amountText) ?? 0;
  const overRemaining = mode === 'tutar' && typed > remaining;
  // Cihazda alınan para beklerken yazılan tutar odur: fazlası alınmamış parayı alınmış yazardı (sunucu da reddeder)
  const elleAsildi = mode === 'tutar' && elle > 0 && typed > elle;
  // Yanıtı kaybolan ödeme (K-306) yazılmışsa kalan düşer: "kalandan fazla" yazılmaz, kasiyer hatayı kendinde aramasın
  const fazlaYazar = (overRemaining || elleAsildi) && !odemeBelirsiz;
  const amount = mode === 'tutar' ? typed : Math.min(remaining, mode === 'kalem' ? itemsAmount : nextShare);
  /** Açık hesap seçiliyken cihazda alınan para seçildi: tür yeniden seçilir (sunucu da reddeder) */
  const elleTuruYok = elleIsi && !elleTuruUygun(method?.kind, order.elle, amount);
  const tip = boot.settings.tipsEnabled ? (parseTL(tipText) ?? 0) : 0;
  const given = parseTL(givenText);
  const change = method?.kind === 'nakit' && given != null ? given - amount - tip : null;
  const cariBlocked = method?.kind === 'cari' && !order.customer;
  // Açık hesapta para alınmaz; bahşiş yazılırsa raporda alınmış görünür (sunucu da reddeder)
  const tipBlocked = method?.kind === 'cari' && tip > 0;
  // Açık hesap sınırını aşan yazımı sunucu yetkili onayıyla da yazmaz (credit_limit): düğme kapanır, nedeni söyler
  const cust = order.customer;
  const cariAfter = cust ? cust.balance + amount : 0;
  const cariOver = method?.kind === 'cari' && !!cust && cust.creditLimit != null && cariAfter > cust.creditLimit;
  // Hesap bölünmüş ve ödenmemiş pay varken yalnız Paylaş: pay dışı ödeme payları düşürmez (sunucu da reddeder)
  // Cihazda alınan paranın elle işlenmesi hariç: kimsenin payı değildir, işlenince paylar kalana bölünür
  const splitBlocks = !!split && split.shares.length > 0 && mode !== 'paylas' && !elleIsi;
  // Otomatik gönderim (Yönetim › Yazarkasa POS › "Ödemeyi alınca cihaza gönder"): bu ödeme cihaza mı gider
  const cihazRotasi = deviceRoute({
    provider: boot.integrations.okc.provider,
    mode: boot.integrations.okc.mode,
    auto: !!boot.integrations.okc.auto,
    canSend: can('odeme.al'),
    methodKind: method?.kind ?? null,
    tip,
    payMode: mode,
    splitActive: !!split && split.shares.length > 0,
    amount,
    remaining,
    pickedCount: picked.length,
    amountPaidHere: amountPaidHereOf(order, okc.data),
    nothingPaid: order.paid === 0,
    mealOnDevice: method?.kind === 'yemek' && boot.integrations.okc.mealMethods ? boot.integrations.okc.mealMethods.includes(method.id) : undefined,
    // Telefondaki uygulamadan alınan yemek kartı: cihazda işlem başlamaz (Yönetim › Ödeme türleri › Tahsilat yolu)
    mealExternal: method?.kind === 'yemek' && method.collectVia === 'harici',
  }, dil);
  const route: typeof cihazRotasi = elleIsi ? { on: false, send: false, reason: null } : cihazRotasi;
  // Token kablolu'da POS'tan alınan yemek kartının şirketi kanalından bilinmiyorsa eşleme yazarkasa durumundan okunur
  // (yalnız o durumda); şirket yine bilinmiyorsa pencere uyarır: sepet uygulama seçilmeden gider (docs/04-YAZARKASA.md §10.2)
  const mealUnknown = boot.integrations.okc.provider === 'tokenkablo' && route.send && method?.kind === 'yemek' && method.collectVia !== 'harici' && tokenOperatorFor(method.id, method.channel, {}) == null;
  const okcMaps = useQuery({
    queryKey: ['okc', 'status'],
    queryFn: () => get<{ operatorMethods?: Record<string, string>; tokenOdemeSecili?: boolean }>('/okc/status'),
    enabled: open && !REMOTE && mealUnknown,
    staleTime: 60_000,
  });
  const mealWarn = mealUnknown && method && okcMaps.data ? mealPosCashierWarning({ provider: 'tokenkablo', tokenPreset: okcMaps.data.tokenOdemeSecili ?? true, method, tokenMap: okcMaps.data.operatorMethods ?? {} }, dil) : null;
  // İşlem kodu (KP-18): zorunluyken boş ya da biçim dışıyken ödeme alınmaz (sunucu da reddeder)
  const ref = islemKoduDurumu(method, refText);
  const refBlocked = ref.eksik || !!ref.bicim;
  const valid = !!method && amount > 0 && !overRemaining && !elleAsildi && !elleEngeli && !elleTuruYok && (change == null || change >= 0) && !cariBlocked && !tipBlocked && !cariOver && !splitBlocks && !devicePending && !(mode === 'paylas' && sharesDirty) && !route.block && !refBlocked && !alinmisOdeme;
  // Ciro dışı kapanış (İşlemler menüsüyle aynı kural): ödeme alınmamış, oda sayaçsız, ücretli kalemi olan açık adisyon
  const compable = !alinmisOdeme && order.status === 'acik' && order.paid === 0 && !order.room && order.items.some((i) => !i.voided && !i.complimentary);
  /** Ödenmezde kişi zorunlu (OdenmezModal), ikram ve zayide kişi sorulmaz */
  const closeComp = async (reason: string, person?: { kind: CompPersonKind; id: string }) => {
    if (!comp) return;
    const kind = comp;
    const res = await act((pin) => post<OrderDTO>(`/orders/${order.id}/comp`, { kind, reason, ...(person ? { person } : {}), approverPin: pin }), compBitti(kind));
    if (!res) return;
    printAfterComp({ boot, order: res, kind });
    setComp(null);
    onDone(true, { comp: kind });
  };

  const keyTarget = focus === 'verilen' ? [givenText, setGivenText] : focus === 'bahsis' ? [tipText, setTipText] : [amountText, setAmountText];
  const pressKey = (k: string) => {
    if (mode !== 'tutar' && focus === 'tutar') return;
    const [val, set] = keyTarget as [string, (v: string) => void];
    if (focus === 'tutar') {
      set(typeOverPrefill(val, k, prefilled, { decimal: true, maxLength: 9 }));
      setPrefilled(false);
      return;
    }
    set(applyNumpadKey(val, k, { decimal: true, maxLength: 9 }));
  };
  /** Tutarı pencere doldurur (kalan, Tamamı, Yarısı): sonraki ilk tuş onun yerine geçer */
  const prefillAmount = (k: number) => {
    setAmountText(toInput(k));
    setPrefilled(true);
  };
  /** Fareyle tür ya da hızlı tutar seçildikten sonra odak yazılan alana döner: Enter o düğmeyi yeniden basmaz, ödemeyi alır */
  const focusTyped = (target: 'tutar' | 'verilen') => {
    requestAnimationFrame(() => {
      const el = target === 'verilen' ? givenRef.current : amountRef.current;
      (el ?? panelRef.current)?.focus({ preventScroll: true });
    });
  };

  // Kasa bilgisayarında tutar ve verilen nakit klavyeyle de yazılır: rakam, virgül, Backspace, Delete; Enter ödemeyi
  // alır. Hedef ekrandaki seçili alan (Tab ile Tutar ve Verilen arasında geçilir)
  useNumpadKeys({
    enabled: open && !result,
    root: panelRef,
    decimal: true,
    onKey: pressKey,
    onEnter: () => {
      if (odemeBelirsiz && !busy) void odemeyiYinele();
      else if (valid && !busy && !splitBusy) void pay();
    },
  });

  const setSplit = async (n: number | null, amounts?: number[]) => {
    if (splitBusy) return;
    setSplitBusy(n ? 'set' : 'clear');
    await act(
      async () => {
        try {
          return await put<OrderDTO>(`/orders/${order.id}/split`, { people: n, ...(amounts ? { amounts } : {}) });
        } catch (e) {
          // Ekran eskimiş (başka cihazda pay ödendi ya da hesap değişti, canlı olay gecikti): ekranın kendi kalanına göre
          // yazılan paylar tutmaz. Adisyon yeniden okunur, alanlar sunucunun güncel paylarıyla dolar (bildirim act'ten)
          if (e instanceof ApiError && (e.code === 'split_amounts_total' || e.code === 'split_amounts_count')) void qc.invalidateQueries({ queryKey: ['order', order.id] });
          throw e;
        }
      },
      amounts ? tt('odeme.bolme.kaydedildi') : n ? tt('odeme.bolme.bolundu', { sayi: n }) : tt('odeme.bolme.kaldirildi'),
    );
    setSplitBusy(null);
  };

  /**
   * Sepeti cihaza yollar (otomatik gönderim). Çift dokunuş ve yeniden deneme tek sepettir: süren istek düğmeyi kilitler,
   * sunucu bekleyen sepet varken ikincisini yazmaz (okc_pending: zaten cihazda bekliyor, hata sayılmaz). Yanıtı
   * alınamayan gönderimde (okc_unknown) sepet bekleyen kalır, sonuç sorgulanır
   */
  const payOnDevice = async () => {
    if (!method || busy) return;
    const { id: requestId, yineleme } = gonderimKimligi(order.id);
    const onceki = gonderim;
    setBusy(true);
    setDeviceError(null);
    okcSentHere.current = order.id;
    autoSent.current = true;
    denemeEkle(order.id, requestId, { kind: method.kind, methodName: method.name, amount, given: method.kind === 'nakit' && given != null ? given : null, ...(method.kind === 'nakit' && given == null && verilenYazildi.current ? { silindi: true as const } : {}) });
    try {
      // Nüsha basan kasa ekranıysa cihaz ödeyince nüsha sunucuda bekler (useDeviceCopies müşteri ve işyeri nüshasını kendi ayarıyla basar)
      // Seçilen tür (nakit, kart, yemek kartı) cihazda hazır gelir (Pavo, Token kablolu): kasiyer cihazda yeniden seçmez
      const res = await post<{ receipt: ReceiptDTO; order: OrderDTO }>(`/okc/orders/${order.id}/send`, { items: mode === 'kalem' ? picked : null, storeCopy: deviceCopyHere(boot), requestId, ...(method.kind === 'nakit' || method.kind === 'kart' || method.kind === 'yemek' ? { odeme: method.kind, methodId: method.id } : {}) });
      if (yineleme) yinelemeSonucu(res.receipt, res.order);
    } catch (e) {
      const code = e instanceof ApiError ? e.code : null;
      const kesin = e instanceof ApiError && gonderilmedi(e);
      if (kesin) gonderimBitti(order.id);
      if (code === 'network') {
        // Yanıt gelmedi: sepet cihaza ulaşmış, ödeme alınmış olabilir (K-303). Sonuç gelirse yine burada karşılanır
        cihazBelirsizOldu(requestId);
      } else if (onceki && !kesin && code !== 'okc_unknown') {
        // Yineleme de sonucu öğrenemedi (oturum, yetki, kasa programı): ilk gönderimin sonucu hâlâ belirsiz, uyarısı durur
        toast.err(errorMessage(e));
      } else if (code !== 'okc_pending' && code !== 'okc_unknown') {
        okcSentHere.current = null;
        autoSent.current = false;
        setDeviceError(errorMessage(e));
      }
    } finally {
      setBusy(false);
      void qc.invalidateQueries({ queryKey: ['okc', order.id] });
      void qc.invalidateQueries({ queryKey: ['order', order.id] });
    }
  };

  /**
   * `withoutDevice`: cihaz reddettikten ya da ulaşılamadıktan sonra ödeme yazarkasasız AsilPOS'a yazılır (bugünkü yetki
   * kuralı). Önce onay (`shared/odeme-onay.ts`): telefondan alınan yemek kartında "Ödemeyi aldığınıza emin misiniz?",
   * cihazsız kartta "Para yazarkasada alınmadı"; ikisi aynı ödemede üst üste çıkmaz. Vazgeçilirse ne ödeme isteği ne
   * cihaza sepet gider; Enter kısayolu, Tutar, Kalem ve Paylaş aynı yoldan geçer. `otherPos`: cihaza gidecek kart başka
   * POS'tan çekildi; cihazsız yazılır, onay kodu nota ve sunucu denetime yazar
   */
  const pay = async (withoutDevice = false, otherPos = false) => {
    if (!method || !valid) return;
    // Cihaz sonucu belli değilken (K-303) ödeme başka yoldan alınıyor: müşteri iki kez ödeyebilir, önce sorulur
    if (cihazBelirsiz && (otherPos || withoutDevice || !route.send) && !(await confirmDialog({ title: tt('odeme.belirsizOnay.baslik'), body: tt('odeme.belirsizOnay.govde'), confirmLabel: tt('odeme.belirsizOnay.onayla'), focus: 'cancel' }))) return;
    const ask = payConfirmFor({ method: gorunenTur, amount, tip, withoutDevice: withoutDevice || otherPos, offDeviceConfirm: !!offDevice?.confirm, toDevice: route.send, otherPos }, dil);
    // Onay anahtarı ekranın gösterdiği denemedir (tür, tutar, kip, pay, kalemler, bahşiş, ödeme listesi): telefon yemek
    // kartı onaylanıp cihazda düşerse (cihaz hatası görünürken) "Yeniden dene" yeniden sormaz. "Başka yoldan aldım"
    // fişin ayrıca kesileceğini söyleyen metinle yeniden sorar; sepet AsilPOS'tan iptal edildiyse ya da kayıt yazılamadıysa
    // (cihaz hatası yok) sonraki Öde de yeniden sorar
    const shownNow = order.payments.map((p) => `${p.id}:${p.refundedAt ?? ''}`).join(',');
    const confirmKey = JSON.stringify([mode, method.id, amount, mode === 'paylas' && !!split ? freeNos[0] : null, mode === 'kalem' ? picked : null, tip, shownNow]);
    const go = () => (otherPos ? record({ cihazDisi: true, note: otherPosNote(otherPosCodeRef.current) }) : route.send && !withoutDevice ? payOnDevice() : record());
    await confirmGate.current.run(ask, confirmKey, go, { retry: !!deviceError && !withoutDevice && !otherPos });
  };

  /** Ödemeyi AsilPOS'a yazar (onaydan sonra; cihaza gitmeyen ödeme). `offPos`: başka POS'tan çekilen kart */
  const record = async (offPos?: { cihazDisi: true; note: string }) => {
    if (!method) return;
    const sharing = mode === 'paylas' && !!split;
    const items = mode === 'kalem' ? picked : null;
    // Aynı ekranda aynı girdilerle yeniden basılan "Öde" aynı denemedir (yanıtı kaybolan istek ikinci kez yazılmaz).
    // Ekranın gösterdiği tutar, pay ya da ödeme listesi değiştiyse yeni denemedir: yanıtı kaybolan pay 1'den sonra
    // ekran pay 2'yi ya da adedin yeni tutarını gösterir, iptal edilen ödemenin kimliği yeniden gitmez
    const shown = order.payments.map((p) => `${p.id}:${p.refundedAt ?? ''}`).join(',');
    // Kod soran türde kod da denemenin parçası: düzeltilen kod yeni denemedir (Türkiye'de anahtar bugünkü gibi)
    const key = JSON.stringify([mode, method.id, amount, sharing ? freeNos[0] : null, items, tip, shown, ...(ref.sor ? [ref.kod] : [])]);
    if (attempt.current?.key !== key) {
      attempt.current = { key, id: newRequestId() };
      refOverride.current = false;
    }
    await odemeyiGonder({
      method,
      tip,
      given: method.kind === 'nakit' && given != null ? given : null,
      refGovdesi: () => islemKoduGovdesi(ref, refOverride.current),
      asma: refOverride,
      govde: {
        methodId: method.id,
        amount,
        tip,
        given: method.kind === 'nakit' && given != null ? given : null,
        items,
        // Pay: ekrandaki tutar ve numara gider; sunucunun hesabı tutmazsa 409 split_changed, ekran yenilenir
        ...(sharing ? { share: true, shareNo: freeNos[0] } : {}),
        // "Başka yoldan aldım": cihazda alınan para işleniyor. Başka ekran bu arada işlediyse sunucu ikinci kez yazmaz
        ...(elleIsi ? { elle: true } : {}),
        ...(offPos ?? {}),
        requestId: attempt.current.id,
      },
    });
  };
  /** Yanıtı gelmeyen ödeme aynı istekle yinelenir (K-306); onay yeniden sorulmaz, para bir kez alındı */
  const odemeyiYinele = async () => {
    if (odemeBelirsiz && !busy) await odemeyiGonder(odemeBelirsiz.istek);
  };

  const odemeyiGonder = async (istek: OdemeIstegi) => {
    const { method, tip } = istek;
    setDeviceError(null);
    setBusy(true);
    const send = (pin?: string) =>
      post<{ order: OrderDTO; closed: boolean; change: number; amount: number; share: { no: number; of: number } | null; payment?: { id: string; methodName: string; amount: number; tip: number; reference?: string } }>(`/orders/${order.id}/payments`, {
        ...istek.govde,
        // İşlem kodu (KP-18): yalnız kod soran türde; Türkiye'de istek bugünkü gibi
        ...istek.refGovdesi(),
        approverPin: pin,
      });
    let sonuc = 'bilinmiyor' as ReturnType<typeof odemeSonucu>;
    const res = await act(async (pin) => {
      try {
        try {
          return await send(pin);
        } catch (e) {
          // Kod aynı cinste kullanılmış (409 reference_taken): önceki kullanım gösterilir; "Yine de kullan" isteği aşmayla
          // yineler. Yetkisi olmayan kasiyerde sunucu yetkili PIN'i ister; PIN'le yeniden denemede aşma işareti kalır
          if (!(await yineDeKullanSor(e, tt))) throw e;
          istek.asma.current = true;
          return await send(pin);
        }
      } catch (e) {
        sonuc = e instanceof ApiError ? odemeSonucu(e) : 'bilinmiyor';
        // Yanıt gelmedi: kasa ödemeyi yazmış olabilir (K-306). Pencere açık kalır, aynı istek yinelenir
        if (sonuc === 'belirsiz') return null;
        // Kimlik başka bir ödemeye (ya da iptal edilen ödemeye) ait: sonraki basış yeni deneme olur
        if (e instanceof ApiError && denemeBirakilir(e.code)) attempt.current = null;
        if (e instanceof ApiError && e.code === 'reference_taken') {
          // "Kodu düzelt": ödeme yazılmadı, bildirim çıkmaz; kod alanı odakta
          requestAnimationFrame(() => refInput.current?.focus());
          return null;
        }
        throw e;
      }
    });
    setBusy(false);
    if (sonuc === 'belirsiz') {
      const at = Date.now();
      odemeBekliyor(order.id, { at, istek });
      sonUyariEkle({ kod: 'K-306' }, at);
    }
    // Yineleme de sonuçsuz kaldıysa (kasa hata verdi, onaydan vazgeçildi) ilk denemenin sonucu hâlâ belirsizdir
    else if (res || sonuc === 'yazilmadi') odemeBekliyor(order.id, null);
    if (!res) return;
    attempt.current = null;
    // Müşteri ve işyeri nüshası: bu isteğin ödemesi (sunucunun yanıtından), her ödeme bir kez. Adisyonun dökümünde
    // aranmaz: kör kasada kapanan adisyonun ödemeleri gelmez, adisyonu kapatan ödemede iki fiş de çıkmıyordu
    const odeme = res.payment && { ...res.payment, given: istek.given, change: res.change };
    if (odeme) printAfterPayment({ key: `odeme:${odeme.id}`, boot, order: res.order, payments: [odeme] });
    // Parçalı ödeme sürüyorsa pencere açık kalır: kalan tutara (ya da sıradaki paya) dönülür
    kalanaDon(res.order);
    // Sonuç ekranı sunucunun kaydettiğini gösterir (kör kasada kapanan adisyonun dökümü gelmez)
    const shareLabel = res.share ? `${res.share.no}/${res.share.of}` : null;
    if (res.closed || method.kind === 'nakit') {
      setResult({ change: res.change, closed: res.closed, amount: res.amount, tip, method: hazirAd('odeme', method.name), share: shareLabel, odeme });
      return;
    }
    // Kartla alınan kısmi ödeme ve pay sonuç ekranı açmaz: alındığı bildirilir (sıfırlanan alan dokunuş boşa gitti
    // sanılıp ödeme ikinci kez alınmasın). Açık hesapta para alınmaz: tutar müşterinin hesabına yazılır
    if (method.kind === 'cari') {
      const owner = res.order.customer?.name;
      toast.ok(`${tt('odeme.acikHesabaYazildi', { tutar: shareLabel ? tt('odeme.bolme.pay', { pay: shareLabel }) : tl(res.amount) })}${owner ? ` · ${owner}` : ''}`);
      return;
    }
    const alindi = tt('odeme.alindiBildirim', { tutar: tl(res.amount + tip), tur: hazirAd('odeme', method.name) });
    toast.ok(shareLabel ? tt('odeme.bolme.payAlindi', { pay: shareLabel, tur: hazirAd('odeme', method.name) }) : tip > 0 ? tt('odeme.bahsisDahilEk', { metin: alindi, tutar: tl(tip) }) : alindi);
  };

  const refund = async (p: OrderDTO['payments'][number]) => {
    const tutar = `${hazirAd('odeme', p.methodName)} · ${tl(p.amount + p.tip)}`;
    const reason = await promptDialog({
      title: tt('odeme.iptal.baslik'),
      // Bahşiş de ödemeyle birlikte düşer: tutar bankanın POS'unda iptal edilecek olandır (ödeme düğmesindeki gibi)
      body: tt('odeme.iptal.govde', { odeme: p.tip > 0 ? tt('odeme.bahsisDahilParantez', { metin: tutar, tutar: tl(p.tip) }) : tutar }),
      label: tt('odeme.iptal.neden'),
      placeholder: tt('odeme.iptal.ornek'),
      maxLength: 200,
      required: tt('odeme.iptal.gerekli'),
      confirmLabel: tt('odeme.iptalEt'),
    });
    if (!reason) return;
    await act((pin) => post(`/orders/${order.id}/payments/${p.id}/refund`, { reason, approverPin: pin }), tt('odeme.iptal.bildirim'));
  };

  // Pay fişi de hesap yazdırmadır: sunucuya işlenir (denetim kaydı, masada "hesap istendi", sonraki iptal alarmı)
  const printShare = async (no: number, shareAmount: number) => {
    if (!split) return;
    const billed = await act(() => post<OrderDTO>(`/orders/${order.id}/bill`));
    if (billed) printNow(<BillReceipt order={billed} boot={boot} sizeLabel={(s) => boot.settings.sizeLabels[s as 'M' | 'L'] ?? s} share={{ no, of: split.people, amount: shareAmount }} />);
  };
  const printBill = async () => {
    // Açık adisyonun hesabı yazdırılırken sunucuya işlenir; kapanmışın fişi doğrudan
    const billed = order.status === 'acik' ? await act(() => post<OrderDTO>(`/orders/${order.id}/bill`)) : order;
    // Yalnız sonuç ekranından basılır: ödemeyi bu ekrandaki kişi aldı
    if (billed) printNow(<BillReceipt order={billed} boot={boot} sizeLabel={(s) => boot.settings.sizeLabels[s as 'M' | 'L'] ?? s} cashier={useAuth.getState().me?.name ?? null} alinan={result?.odeme && [result.odeme]} />);
  };

  if (!open) return null;

  // Cihaz ödemesinden sonra pencere eski tutar ve seçimle durmasın: kalan, güncel adisyondan
  const sonucuKapat = () => {
    if (result?.closed) return onDone(true);
    setResult(null);
    kalanaDon(order);
  };

  if (result) {
    // Self ve yarı self servis: müşteriye söylenecek numara ya da personelin götüreceği masa sonuç ekranında büyük. Mağaza
    // kasasında çağrı ekranı yok (KP-15a): numara ve çağrı satırı çizilmez. Sonuç ekranının metinleri sözlükten (`odemeSonuc.*`)
    const call = result.closed && !magaza ? callFor(order, serviceMode) : null;
    // Başlık gövdede çizilir (pencerenin başlık şeridi yok): pencerenin erişilebilir adı da odur
    const heading = result.closed ? (magaza ? tt('perakende.kapandiBildirim') : tt('odemeSonuc.kapandi')) : result.share ? tt('odemeSonuc.pay', { pay: result.share }) : tt('odemeSonuc.alindi');
    return (
      <Modal open onClose={() => sonucuKapat()} size="sm" persistent ariaLabel={heading}>
        <div className="p-6 text-center">
          <span className="mx-auto grid size-14 place-items-center rounded-full bg-[var(--admin-success-soft)] text-[var(--admin-success)]">
            <CheckCircle2 aria-hidden="true" className="size-8" />
          </span>
          <h2 className="mt-3 text-lg font-semibold">{heading}</h2>
          <p className="tabular mt-0.5 text-sm text-muted">
            {tl(result.amount + result.tip)} · {result.method}
            {result.tip > 0 && ` · ${tt('odemeSonuc.bahsisDahil', { tutar: tl(result.tip) })}`}
          </p>
          {/* Para üstü kasiyerin ilk işi: en üstte, nötr kutuda mürekkep kenarla (sarı zamanın rengidir) */}
          {result.change == null && (
            <p role="status" className="mt-5 rounded-xl border border-[var(--admin-warning-line)] bg-[var(--admin-warning-soft)] p-3 text-sm font-medium text-ink">
              {tt('odemeSonuc.cihazFisi')}
            </p>
          )}
          {result.change != null && result.change > 0 && (
            <div className="mt-5 rounded-xl border border-[var(--admin-ink-fill)] bg-surface p-4">
              <div className="text-[13px] font-medium text-ink-2">{tt('odemeSonuc.paraUstu')}</div>
              <div className="tabular font-headline text-5xl font-bold tracking-tight">{tl(result.change)}</div>
            </div>
          )}
          {call && (
            <div className={cn('rounded-xl border border-line bg-surface-2 p-4', result.change !== 0 ? 'mt-3' : 'mt-5')}>
              <div className="text-[13px] font-medium text-muted">{call.kind === 'masa' ? tt('odemeSonuc.masaya') : tt('odemeSonuc.numara')}</div>
              <div className="tabular font-headline text-5xl font-bold tracking-tight">{call.kind === 'masa' ? masaNoAdi(call.value) : call.value}</div>
              {call.kind === 'numara' && <div className="mt-1 text-xs text-muted">{tt('odemeSonuc.cagri')}</div>}
            </div>
          )}
          <div className="mt-6 grid gap-2">
            <Button variant="primary" size="lg" onClick={() => sonucuKapat()}>
              {result.closed ? (doneLabel ?? (order.type === 'tezgah' ? tt('odemeSonuc.yeniSatis') : tt('odemeSonuc.tamam'))) : result.share ? tt('odemeSonuc.siradakiPay') : tt('odemeSonuc.kalaniAl')}
            </Button>
            <Button icon={<Printer className="size-4" />} onClick={() => void printBill()}>
              {tt('odemeSonuc.fisYazdir')}
            </Button>
            {/* Mağazada fiyatsız nüsha (KP-36): satış kapanınca, ürünü olan satışta */}
            {magaza && result.closed && order.items.some((i) => !i.voided) && <HediyeFisiDugmesi orderId={order.id} />}
          </div>
        </div>
      </Modal>
    );
  }

  // Ödeme düğmesi ne yapacağını söyler: hazır değilse eksik adımı ya da engeli, açık hesapta "yaz" (para alınmaz); tutar
  // bahşişi de içerir (bankanın POS'una girilen ve gün sonunda kart slipiyle karşılaştırılan tutar). Sınırı zaten dolu
  // açık hesaba hiçbir tutar yazılmaz: engel eksik adımlardan önce söylenir
  const payStep = alinmisOdeme
    ? tt('odeme.adim.cihazdaAlindi')
    : elleEngeli
      ? elleEngeli
    : elleTuruYok
      ? tt('odeme.adim.turSecin')
    : cariOver
      ? tt('odeme.adim.sinirAsiliyor')
      : splitBlocks
        ? tt('odeme.adim.paylardanAlin')
        : mode === 'paylas' && !split
          ? tt('odeme.adim.onceBolun')
          : mode === 'paylas' && sharesDirty
            ? tt('odeme.adim.paylariKaydedin')
          : mode === 'paylas' && !nextShare
            ? tt('odeme.adim.kalaniTutardan')
            : mode === 'kalem' && !picked.length
              ? tt('odeme.adim.kalemSecin')
              : mode === 'tutar' && typed <= 0
                ? tt('odeme.adim.tutarGirin')
                : !method
                  ? tt('odeme.adim.turSecin')
                  : route.block
                    ? tt('odeme.adim.bahsissizAlin')
                    : ref.eksik
                      ? tt('islemKodu.gerekli')
                      : ref.bicim
                        ? tt(ref.bicim === 'mobil' ? 'islemKodu.bicim.mobil' : 'islemKodu.bicim.diger')
                        : null;
  // Otomatik gönderim açıkken cihaza gitmeyen nakit, kart ya da yemek ödemesi düğmede söylenir (kart ve yemekte onay)
  const offDevice = offDeviceLabel(route, gorunenTur, amount + tip, dil);
  // Kod 224: kasiyerin cümlesi ve altında cihazın kendi sözü (kodu sunucunun metninde aranır, çeviri onu değiştirmez)
  const hataSozu = deviceError ? retIletisiBol(canliMetin(posIletisiBol(deviceError, tt('odeme.posYenidenBaslat')).ileti), tt('odeme.cihazinYaniti')) : null;
  const payLabel = payStep ?? (method?.kind === 'cari' ? tt('odeme.acikHesabaYaz', { tutar: tl(amount) }) : elleIsi ? tt('odeme.elleIsle', { tutar: tl(amount + tip) }) : (offDevice?.label ?? tt('odeme.al', { tutar: tl(amount + tip), tur: method ? hazirAd('odeme', method.name) : '' })));
  // Para üstü ve bahşiş notu yalnız düğme tutarı gösterirken (eksik adım varken "Para üstü" yanıltır)
  const changeNote = !payStep && change != null && change !== 0 ? change : null;
  const tipNote = !payStep && tip > 0 && method?.kind !== 'cari';

  // Yazarkasa kutusu: ayar açık ve yetki varsa (OkcPanel'in kendi kuralı); sepet beklerken pencerenin en üstünde
  const saglayici = boot.integrations.okc.provider === 'kapali' ? null : boot.integrations.okc.provider;
  const okcOn = !!saglayici && can('odeme.al');
  const okcPanel = (
    <OkcPanel
      order={order}
      amount={amount}
      items={mode === 'kalem' ? picked : null}
      auto={okcPanelAuto(cihazRotasi.on, split, order.paid)}
      elle={elleIsi ? elle : 0}
      onSend={() => {
        okcSentHere.current = order.id;
      }}
      gonderimKimligi={() => gonderimKimligi(order.id)}
      onReddedildi={() => gonderimBitti(order.id)}
      onBelirsiz={cihazBelirsizOldu}
      onYinelendi={yinelemeSonucu}
    />
  );
  const hasExtra = (okcOn && !devicePending) || order.payments.length > 0 || (order.status === 'acik' && order.source === 'pos' && !magaza);
  // Ödeme türleri gruplu (operatör: "seçenekleri kolay bulacak şekilde"): önce sık kullanılan nakit ve kart, sonra yemek
  // kartları, sonra öteki türler (havale, açık hesap, online, diğer); boş grup yok, tek grup başlıksız
  const methodGroups = [
    { key: 'ana', label: null, items: boot.paymentMethods.filter((m) => m.kind === 'nakit' || m.kind === 'kart') },
    { key: 'yemek', label: tt('odeme.grup.yemek'), items: boot.paymentMethods.filter((m) => m.kind === 'yemek') },
    { key: 'diger', label: tt('odeme.grup.diger'), items: boot.paymentMethods.filter((m) => m.kind !== 'nakit' && m.kind !== 'kart' && m.kind !== 'yemek' && (!elleIsi || elleTuruUygun(m.kind, order.elle))) },
  ].filter((g) => g.items.length > 0);
  const pickMethod = (m: PaymentMethodDTO) => {
    setMethod(m);
    // Başka türe geçince kod sorusu baştan (aşma onayı da düşer)
    if (m.id !== method?.id) {
      setRefTouched(false);
      refOverride.current = false;
    }
    // Kod soran tür (KP-18): odak kod alanında; klavye gibi çalışan okuyucu doğrudan oraya yazar
    if (m.reference) {
      // Nakitten bu türe geçince ekran tuş takımı gizli "verilen" alanına yazmasın: hedef tutara döner
      if (focus === 'verilen') setFocus('tutar');
      requestAnimationFrame(() => refInput.current?.focus({ preventScroll: true }));
      return;
    }
    // Açık hesap sınırı ekrandaki bakiyeyle denetlenir: bakiye başka cihazda değişmiş olabilir, adisyon (müşterinin
    // bakiyesi ve sınırı) yenilenir
    if (m.kind === 'cari') void qc.invalidateQueries({ queryKey: ['order', order.id] });
    if (m.kind === 'nakit') setFocus('verilen');
    else if (focus === 'verilen') setFocus('tutar');
    // Bahşiş yazılırken kart seçmek bahşiş girişini kesmez: DOM odağı tutar alanına gitse onFocus odağı 'tutar'a çeker,
    // bahşiş diye yazılan rakam ödeme tutarının yerine geçerdi
    if (m.kind !== 'nakit' && focus === 'bahsis') requestAnimationFrame(() => panelRef.current?.focus({ preventScroll: true }));
    else focusTyped(m.kind === 'nakit' ? 'verilen' : 'tutar');
  };
  const compNote = devicePending
    ? tt('odeme.ciroDisi.sepetVar')
    : alinmisOdeme
      ? tt('odeme.adim.cihazdaAlindi')
      : order.paid > 0
        ? tt('odeme.ciroDisi.odemeVar')
        : order.room
          ? tt('odeme.ciroDisi.odaVar')
          : !compable
            ? tt('odeme.ciroDisi.kalemYok')
            : null;
  // Yarım kalan ödeme arka plana dokununca kaybolmasın: yazarkasada bekleyen sepet, yazılan tutar, seçilen tür, verilen,
  // bahşiş, seçili kalem, kaydedilmemiş elle paylar ya da süren istek varken yalnız Kapat kapatır (Kapat'tan sonra da
  // cihazın sonucu karşılanır)
  const dirty = devicePending || busy || !!splitBusy || !!comp || !!method || givenText !== '' || tipText !== '' || refText !== '' || !prefilled || picked.length > 0 || (mode === 'paylas' && sharesDirty);

  const footer = devicePending ? (
    <p role="status" className="py-2 text-center text-sm font-medium text-ink-2">
      {tt(okc.pending?.gonderim ? 'odeme.cihazaGitmedi' : 'odeme.cihazBekliyor')}
    </p>
  ) : odemeBelirsiz ? (
    // Sonuç belli olana dek yalnız aynı ödeme yinelenir: yeni bir "Öde" ikinci ödeme yazabilirdi
    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-4">
      <SonucBelirsiz metin={tt('uyariKod.K306.metin')} uyari={{ kod: 'K-306', at: odemeBelirsiz.at, adisyonNo: order.no, zNo: boot.day?.zNo }} />
      <Button variant="ink" size="xl" block wrap className="sm:ml-auto sm:w-auto sm:min-w-[22rem]" loading={busy} onClick={() => void odemeyiYinele()}>
        {tt('odeme.yenidenDene')}
      </Button>
    </div>
  ) : (
    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-4">
      {(changeNote != null || tipNote || deviceError || cihazBelirsiz || (route.on && method)) && (
        <div className="min-w-0 sm:flex-1">
          {cihazBelirsiz ? (
            // "Başka yoldan aldım" burada yok: cihaz ödemeyi almış olabilir
            <SonucBelirsiz metin={tt('uyariKod.K303.metin')} ek={route.send && !payStep ? tt('uyariKod.K303.tekrar') : null} uyari={{ kod: 'K-303', at: cihazBelirsiz.at, adisyonNo: order.no, zNo: boot.day?.zNo, yazarkasa: saglayici }} />
          ) : deviceError ? (
            // POS cihazı ya da Token köprüsü yanıt vermediyse kasiyerin yapacağı ayrı satırda: "POS cihazını kapatıp
            // açın, sonra Yeniden dene" (sunucu yalnız bu hata türlerinde ekler; shared/pos-yonlendirme.ts)
            <p role="alert" className="text-sm font-medium text-[var(--admin-danger-ink)]">
              {hataSozu?.ileti}
              {posIletisiBol(deviceError, tt('odeme.posYenidenBaslat')).yonlendirme && <span className="mt-0.5 block font-semibold">{tt('odeme.posYenidenBaslat')}</span>}
              {hataSozu?.cihaz && <span className="mt-0.5 block text-[13px] font-normal text-muted [overflow-wrap:anywhere]">{hataSozu.cihaz}</span>}
            </p>
          ) : (
            route.on &&
            method &&
            (!payStep || route.block) &&
            (route.send ? (
              mealWarn ? (
                <p role="status" className="rounded-lg border border-[var(--admin-warning-line)] bg-[var(--admin-warning-soft)] px-2.5 py-1.5 text-sm font-medium text-ink">
                  {mealWarn}
                </p>
              ) : (
                <p className="text-xs text-muted">{route.external ? tt('odeme.telefondanAlin') : tt('odeme.cihazaGider')}</p>
              )
            ) : (
              route.reason && (
                <p role="status" className="rounded-lg border border-[var(--admin-warning-line)] bg-[var(--admin-warning-soft)] px-2.5 py-1.5 text-sm font-medium text-ink">
                  {route.reason}
                </p>
              )
            ))
          )}
          {changeNote != null && changeNote > 0 && (
            <p className="text-sm text-ink-2">
              {tt('odemeSonuc.paraUstu')} <span className="tabular font-headline text-lg font-bold text-ink">{tl(changeNote)}</span>
            </p>
          )}
          {changeNote != null && changeNote < 0 && (
            <p className="text-sm text-[var(--admin-danger-ink)]">
              {tt('odeme.eksik')} <span className="tabular font-headline text-lg font-bold">{tl(-changeNote)}</span>
            </p>
          )}
          {tipNote && <p className="tabular text-xs text-muted">{tt('odeme.bahsisCiroDisi', { tutar: tl(tip) })}</p>}
        </div>
      )}
      <Button
        variant="ink"
        size="xl"
        block
        wrap
        className="sm:ml-auto sm:w-auto sm:min-w-[22rem]"
        disabled={!valid || !!splitBusy}
        loading={busy}
        onClick={() => void pay()}
      >
        {(deviceError || cihazBelirsiz) && route.send && !payStep ? tt('odeme.yenidenDene') : payLabel}
      </Button>
      {/* Cihaz almadıysa ödeme yazarkasasız da yazılabilir (mali fiş ayrıca kesilir); bugünkü yetki kuralı */}
      {deviceError && route.send && (
        <Button size="xl" variant="ghost" block wrap className="sm:w-auto" disabled={!valid || busy} onClick={() => void pay(true)}>
          {tt('odeme.baskaYoldan')}
        </Button>
      )}
      {/* Kart başka bir POS cihazından çekildi: cihazsız yazılır, onay kodu nota (yalnız kart cihaza giderken) */}
      {otherPosButton(route, method) && !deviceError && !cihazBelirsiz && !payStep && (
        <Button size="xl" variant="ghost" block wrap className="sm:w-auto" disabled={!valid || busy || !!splitBusy} onClick={() => void pay(false, true)}>
          {tt('odeme.baskaPos')}
        </Button>
      )}
    </div>
  );

  // Sepet yazarkasada beklerken ödeme iptal edilmez (sunucu da reddeder)
  const refundable = (p: OrderDTO['payments'][number]) => !p.refundedAt && !devicePending && (can('odeme.iade') || can('odeme.al'));
  const anyRefundable = order.payments.some(refundable);
  const payments = order.payments.length > 0 && (
    <div>
      <div className="mb-1.5 text-[13px] font-medium text-muted">{tt('odeme.alinanlar')}</div>
      <ul className="divide-y divide-[var(--admin-divider)] rounded-xl border border-line">
        {order.payments.map((p) => (
          <li key={p.id} className={cn('flex items-center gap-2 py-1.5 pl-3 pr-1.5 text-sm', !!p.refundedAt && 'text-muted line-through')}>
            <span className="min-w-0 flex-1 py-0.5">
              {hazirAd('odeme', p.methodName)}
              {p.shareNo != null && (
                <Badge className="tabular ml-1.5">
                  {tt('odeme.bolme.payNoOf', { no: p.shareNo ?? '', sayi: p.shareOf ?? '' })}
                </Badge>
              )}{' '}
              <span className="tabular text-xs text-muted">
                {fmtTime(p.createdAt)}
                {/* İşlem kodu (KP-18; Türkiye'de hiç gelmez) */}
                {p.reference && ` · ${p.reference}`}
                {p.userName && ` · ${p.userName}`}
                {p.tip > 0 && ` · ${tt('odeme.bahsisEk', { tutar: tl(p.tip) })}`}
              </span>
            </span>
            <span className={cn('tabular font-semibold', !anyRefundable && 'pr-1.5')}>{tl(p.amount)}</span>
            {/* İptal düğmesi olmayan satırda boşluk: tutarlar alt alta hizalı kalır */}
            {refundable(p) ? (
              <button
                aria-label={tt('odeme.iptalEt')}
                title={tt('odeme.iptalEt')}
                onClick={() => void refund(p)}
                className="grid size-9 shrink-0 place-items-center rounded-full text-muted transition-colors duration-150 hover:bg-[var(--admin-danger-soft)] hover:text-[var(--admin-danger-ink)] active:bg-[var(--admin-danger-soft)] active:text-[var(--admin-danger-ink)] pointer-coarse:size-11"
              >
                <RotateCcw aria-hidden="true" className="size-4" />
              </button>
            ) : (
              anyRefundable && <span aria-hidden="true" className="size-9 shrink-0 pointer-coarse:size-11" />
            )}
          </li>
        ))}
      </ul>
    </div>
  );

  return (
    <Modal
      open
      onClose={onClose}
      size="xl"
      // Geniş ekranda üç sütun için daha geniş (70rem); tablette ekranın eni
      className="sm:max-w-[70rem]"
      persistent={dirty}
      title={tt('odeme.baslik', { ad: order.tableName ?? (order.numarator ? `${masaNoAdi(order.numarator)} · #${order.no}` : `#${order.no}`) })}
      subtitle={order.paid ? tt('odeme.altBaslikOdenen', { toplam: tl(order.total), odenen: tl(order.paid) }) : tt('odeme.altBaslik', { toplam: tl(order.total) })}
      footer={footer}
    >
      <div ref={panelRef} tabIndex={-1} className="outline-none">
        {/* Cihazda alınıp adisyona yazılamayan ödeme: şerit pencerenin arkasında kalır, uyarı burada da durur */}
        {paraUyarisi && <ParaUyarisiKutusu uyari={paraUyarisi} yerinde className="mx-5 mt-4" />}
        {/* Uyarı kapatıldı, para cihazda alınmıştı: yeniden alınmaz, aynı tutar elle yazılır */}
        {elle > 0 && !alinmisOdeme && (
          <Notice tone="warn" className="mx-5 mt-4">
            {tt('odeme.elleBildirim', { tutar: tl(elle) })}
          </Notice>
        )}
        {/* Sepet yazarkasada: durumu ve iptali en üstte (telefonda da ilk görülen), ödeme alınamaz */}
        {devicePending && (
          <div ref={pendingRef} className="border-b border-[var(--admin-divider)] px-5 py-4">
            {okcPanel}
          </div>
        )}
        {/* Yerleşim (.lp-pay; operatör 20 Kas 2026: "küçült, geniş yap; seçenekleri kolay bulacak şekilde"): telefonda tek
            sütun, sıra tutar → ödeme türü (verilen, bahşiş) → tuş takımı → ek işler; tablette iki sütun (solda tutar ve tuş
            takımı, sağda türler ve ek işler); geniş ekranda üç sütun (tutar ve tuş takımı | ödeme türleri | yazarkasa,
            alınan ödemeler, ciro dışı). Tab sırası da bu. Sütunlar içerikle genişlemez (minmax 0): uzun, kırılmayan bir
            yazı telefonda pencereyi ekrandan taşırmasın */}
        <div className="lp-pay">
          <div className="lp-pay-amount">
            <Segmented<Mode>
              label={tt('odeme.yol')}
              value={mode}
              onChange={(m) => {
                setMode(m);
                setFocus('tutar');
              }}
              options={[
                { value: 'tutar', label: tt('odeme.yol.tutar') },
                { value: 'kalem', label: tt('odeme.yol.kalem') },
                // Hesabı kişilere bölmek masa kavramı: mağaza şubesinde yok (KP-12; sunucu da 403)
                ...(paylasAcik ? [{ value: 'paylas' as const, label: tt('odeme.yol.paylas') }] : []),
              ]}
            />
            {/* Tek satır: solda ne girildiği, sağda kalan (dar sütunda iki satıra kırılmaz) */}
            <div className="mb-2 mt-3 flex items-baseline justify-between gap-2 text-[13px]">
              <span className="font-medium text-muted">{mode === 'tutar' ? tt('odeme.alinacakTutar') : mode === 'kalem' ? tt('odeme.odenecekKalemler') : tt('odeme.bolme.paylar')}</span>
              <span className="text-muted">
                {tt('odeme.kalan')} <span className="tabular font-headline text-[15px] font-bold tracking-tight text-ink">{tl(remaining)}</span>
              </span>
            </div>

            {mode === 'tutar' && (
              <>
                <button
                  ref={amountRef}
                  onClick={() => setFocus('tutar')}
                  onFocus={() => setFocus('tutar')}
                  data-numpad-enter=""
                  aria-label={tt('odeme.alinacakTutarDeger', { deger: amountText || '0' })}
                  aria-pressed={focus === 'tutar'}
                  aria-invalid={fazlaYazar || undefined}
                  aria-describedby={fazlaYazar ? 'odeme-tutar-fazla' : undefined}
                  className={cn(typedField(focus === 'tutar'), 'py-2 text-3xl', fazlaYazar && 'border-[var(--admin-danger)]', prefilled && focus === 'tutar' && 'text-ink-2')}
                >
                  <TypedAmount text={amountText} />
                </button>
                {fazlaYazar && (
                  <p id="odeme-tutar-fazla" role="alert" className="mt-1 text-sm text-[var(--admin-danger-ink)]">
                    {elleAsildi ? tt('odeme.elleFazla', { tutar: tl(elle) }) : tt('odeme.kalandanFazla', { tutar: tl(remaining) })}
                  </p>
                )}
              </>
            )}

            {mode === 'kalem' && (
              <div className="mb-3">
                {/* Telefon ve tablette liste pencereyle birlikte kayar (iç içe kaydırma parmağı tutmaz); bilgisayarda kendi
                    kaydırıcısı, Seçilen toplamı hep altında görünür */}
                <div className="scroll-thin space-y-1.5 lg:max-h-72 lg:overflow-y-auto">
                  {unpaidItems.length === 0 && <p className="py-6 text-center text-sm text-muted">{tt('odeme.kalemKalmadi')}</p>}
                  {unpaidItems.map((i) => {
                    const left = i.qty - i.paidQty;
                    const sel = selection[i.id] ?? 0;
                    return (
                      <div key={i.id} className={cn('flex items-center gap-2 py-1 pl-3 pr-1', choice(sel > 0))}>
                        <button aria-pressed={sel > 0} className="min-h-11 min-w-0 flex-1 text-left" onClick={() => setSelection({ ...selection, [i.id]: sel === left ? 0 : left })}>
                          {/* Dar pencerede kısalan ad ipucunda (mağaza; 320 px telefonda adet seçicinin yanında). Kafede
                              ipucu yok: kafe kasasının çizimi bayt bayt aynı kalır */}
                          <span className="block truncate text-sm font-medium text-ink" title={magaza ? cesitliAd(i.name, i.nitelikOzeti) : undefined}>
                            {cesitliAd(i.name, i.nitelikOzeti)} {i.size !== 'TEK' && <span className="font-normal text-muted">{hazirAd('boy', boot.settings.sizeLabels[i.size])}</span>}
                          </span>
                          <span className="tabular block text-xs text-muted">
                            {tt('odeme.kalemAdet', { adet: left, tutar: tl(unpaidLineAmount(order.totals, payLines.find((l) => l.id === i.id) ?? i, remaining, paraKesri())) })}
                          </span>
                        </button>
                        <Stepper value={sel} max={left} label={tt('odeme.kalemAdedi', { ad: i.name })} onChange={(v) => setSelection({ ...selection, [i.id]: v })} />
                      </div>
                    );
                  })}
                </div>
                <div className="flex justify-between px-1 pt-3 text-sm font-semibold">
                  <span>{tt('odeme.secilen')}</span>
                  {/* Sunucunun alacağı: ödenecek kalanla sınırlı (ödeme düğmesindeki tutarla aynı) */}
                  <span className="tabular font-headline text-base">{tl(amount)}</span>
                </div>
              </div>
            )}

            {mode === 'paylas' && (
              <SplitPanel order={order} busy={splitBusy} freeNos={freeNos} paidShares={paidShares} onSplit={setSplit} onPrint={printShare} onDirty={setSharesDirty} />
            )}

          </div>

          <div className="lp-pay-methods space-y-4">
            <div>
              <div id={methodsId} className={SECTION}>
                {tt('odeme.tur')}
              </div>
              {/* Türler gruplu: önce sık kullanılan nakit ve kart (iri), sonra yemek kartları, sonra öteki türler */}
              <div role="group" aria-labelledby={methodsId} className="space-y-3">
                {methodGroups.map((g) => (
                  <div key={g.key}>
                    {g.label && methodGroups.length > 1 && <div className="mb-1.5 text-xs font-medium text-muted">{g.label}</div>}
                    <div className={cn('grid gap-2', g.key === 'ana' ? 'grid-cols-2' : 'grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))]')}>
                      {g.items.map((m) => (
                        <button
                          key={m.id}
                          onClick={() => pickMethod(m)}
                          aria-pressed={method?.id === m.id}
                          className={cn(
                            'flex min-w-0 items-center text-left font-semibold',
                            g.key === 'ana' ? 'h-14 gap-3 pl-2.5 pr-3 text-[15px]' : 'h-11 gap-2 pl-1.5 pr-2.5 text-sm',
                            choice(method?.id === m.id),
                          )}
                        >
                          {/* Türün karosu: türün renginin açık tonunda kare, içinde türün ikonu; seçiliyken beyaz */}
                          <PayIcon kind={m.kind} color={m.color} on={method?.id === m.id} big={g.key === 'ana'} />
                          {/* Dar pencerede ad iki satıra iner ("Kredi kartı" 320 px'te kısalıyordu); daha uzunu ipucunda */}
                          <span className="line-clamp-2 min-w-0 leading-tight" title={hazirAd('odeme', m.name)}>
                            {hazirAd('odeme', m.name)}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
              {/* Açık hesap: müşteri yoksa eksik adım ve eylemi (pencere kapanmadan eklenir); varsa kimin hesabına ne yazılacağı */}
              {method?.kind === 'cari' &&
                (cust ? (
                  <p className={cn('tabular mt-2 text-[13px]', cariOver ? 'text-[var(--admin-danger-ink)]' : 'text-ink-2')}>
                    <span className="font-semibold">{cust.name}</span> · {tt('odeme.acikHesap.bakiye', { once: tl(cust.balance), sonra: tl(cariAfter) })}
                    {cust.creditLimit != null && ` · ${tt('odeme.acikHesap.sinir', { sinir: tl(cust.creditLimit) })}${cariOver ? ` ${tt('odeme.acikHesap.asiliyor')}` : ''}`}
                  </p>
                ) : (
                  <Notice
                    tone="info"
                    className="mt-2"
                    action={
                      <Button size="sm" icon={<UserPlus className="size-4" />} onClick={() => setCustomerOpen(true)}>
                        {tt('odeme.musteriEkle')}
                      </Button>
                    }
                  >
                    {magaza ? tt('perakende.acikHesapMusteri') : tt('odeme.acikHesapMusteri')}
                  </Notice>
                ))}
            </div>

            {/* İşlem kodu (KP-18): yalnız kod soran türde (profili varsayılan olmayan kasa); Enter ödemeyi alır */}
            {method?.reference && (
              <IslemKoduAlani
                method={method}
                value={refText}
                onChange={(v) => {
                  setRefText(v);
                  setRefTouched(false);
                }}
                onBlur={() => setRefTouched(true)}
                onEnter={() => {
                  setRefTouched(true);
                  if (valid && !busy && !splitBusy) void pay();
                }}
                inputRef={refInput}
                showError={refTouched}
              />
            )}

            {method?.kind === 'nakit' && (
              <div>
                <div className={SECTION}>{tt('odeme.verilen')}</div>
                <button
                  ref={givenRef}
                  onClick={() => setFocus('verilen')}
                  onFocus={() => setFocus('verilen')}
                  data-numpad-enter=""
                  aria-label={tt('odeme.verilenDeger', { deger: givenText || '0' })}
                  aria-pressed={focus === 'verilen'}
                  className={cn(typedField(focus === 'verilen'), 'py-2 text-2xl')}
                >
                  <TypedAmount text={givenText} />
                </button>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  <QuickButton
                    onClick={() => {
                      setGivenText(toInput(amount + tip));
                      setFocus('verilen');
                      focusTyped('verilen');
                    }}
                  >
                    {tt('odeme.tam')}
                  </QuickButton>
                  {suggestCash(amount + tip, boot.settings.quickCash).map((c) => (
                    <QuickButton
                      key={c}
                      onClick={() => {
                        setGivenText(toInput(c));
                        setFocus('verilen');
                        focusTyped('verilen');
                      }}
                    >
                      {tlShort(c)}
                    </QuickButton>
                  ))}
                </div>
              </div>
            )}

            {/* İşletme bahşiş almıyorsa (varsayılan) alan yok */}
            {boot.settings.tipsEnabled && (
              <div className="flex items-center justify-between gap-3 text-[13px]">
                <button
                  onClick={() => setFocus(focus === 'bahsis' ? 'tutar' : 'bahsis')}
                  aria-pressed={focus === 'bahsis'}
                  className={cn('tabular min-h-11 shrink-0 px-4 font-medium pointer-fine:min-h-9', choice(focus === 'bahsis'), 'rounded-full')}
                >
                  {tip > 0 ? tt('odeme.bahsis', { tutar: tl(tip) }) : tt('odeme.bahsisEkle')}
                </button>
                {tipBlocked ? (
                  <span className="text-right text-[var(--admin-danger-ink)]">{tt('odeme.acikHesapBahsis')}</span>
                ) : (
                  <span className="text-right text-muted">{tt('odeme.bahsisNot')}</span>
                )}
              </div>
            )}

          </div>

          {/* Tuş takımı: tutar, verilen ve bahşiş için; sıkı (44 px tuş), altında Tamamı ve Yarısı */}
          {(mode === 'tutar' || method?.kind === 'nakit' || focus === 'bahsis') && (
            <div className="lp-pay-pad">
              <Numpad decimal size="sm" onKey={pressKey} />
              {mode === 'tutar' && (
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <QuickButton
                    onClick={() => {
                      prefillAmount(alinacakTutar(order));
                      setFocus('tutar');
                      focusTyped('tutar');
                    }}
                  >
                    {tt('odeme.tamami')}
                  </QuickButton>
                  <QuickButton
                    onClick={() => {
                      // Yarısı sunucunun bölüşüyle (shared/money splitEven): tek kuruş artığı bu yarıya
                      prefillAmount(splitEven(alinacakTutar(order), 2, paraKesri())[0] ?? 0);
                      setFocus('tutar');
                      focusTyped('tutar');
                    }}
                  >
                    {tt('odeme.yarisi')}
                  </QuickButton>
                </div>
              )}
            </div>
          )}

          {/* Ek işler (seyrek): yazarkasa, alınan ödemeler, ciro dışı kapanış; geniş ekranda sağ sütun */}
          {hasExtra && (
            <div className="lp-pay-extra space-y-4">
              {okcOn && !devicePending && okcPanel}
              {payments}
            {/* Ciro dışı kapanış seyrek ve denetime yazılır: ödeme adımlarının ardında, sakin düğmelerle. Ücret alınmadan
                kapanır; ikram, ödenmez ve zayi raporda ve Z'de ayrı (shared/comp.ts) */}
              {order.status === 'acik' && order.source === 'pos' && !magaza && (
              <div>
                <div className={SECTION}>{tt('odeme.ciroDisi.baslik')}</div>
                {/* Açıklama düğmenin ipucunda ve gerekçe penceresinin alt satırında (tutar ve nereye düştüğü) */}
                {compNote ? (
                  <p className="text-xs text-muted">{compNote}</p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {COMP_KINDS.map((k) => (
                      <Button key={k} size="sm" icon={COMP_ICON[k]} title={compIpucu(k)} onClick={() => setComp(k)}>
                        {compAdi(k)}
                      </Button>
                    ))}
                  </div>
                )}
              </div>
            )}
            </div>
          )}
        </div>
      </div>

      {comp === 'odenmez' && (
        <OdenmezModal
          open
          title={tt('odeme.ciroDisi.odenmezBaslik')}
          subtitle={compAlt('odenmez', tl(order.total))}
          confirmLabel={() => compOnay('odenmez')}
          onClose={() => setComp(null)}
          onConfirm={({ person, reason }) => closeComp(reason, person)}
        />
      )}
      {comp && comp !== 'odenmez' && (
        <ReasonModal
          open
          title={compKapat(comp)}
          subtitle={compAlt(comp, tl(order.total))}
          reasons={compReasonsOf(boot.settings, comp)}
          confirmLabel={compOnay(comp)}
          onClose={() => setComp(null)}
          onConfirm={closeComp}
        />
      )}
      <CustomerModal
        order={order}
        open={customerOpen}
        onClose={() => {
          setCustomerOpen(false);
          // Müşteri eklenince "Müşteri ekle" düğmesi kalkar: odak sayfaya düşmesin, ödeme penceresine dönsün
          requestAnimationFrame(() => {
            if (!panelRef.current?.closest('[role=dialog]')?.contains(document.activeElement)) panelRef.current?.focus({ preventScroll: true });
          });
        }}
        act={act}
      />
    </Modal>
  );
}

/** Hazır kişi sayıları: tek dokunuşla bölüş kurulur; daha kalabalık masa adet seçiciyle (en çok 30) */
const QUICK_PEOPLE = [2, 3, 4, 5, 6] as const;
/** Adet seçicinin ilk değeri: hazır çiplerin bir fazlası */
const MORE_MIN = QUICK_PEOPLE[QUICK_PEOPLE.length - 1] + 1;
const MAX_PEOPLE = 30;

/**
 * Paylaşımlı hesap: "Kaç kişiye bölünsün?" çiplerinden biri (2-6) ya da adet seçiciyle (7-30) tek dokunuşla bölünür.
 * Eşit'te kalan ödenmemiş paylara kuruşu kuruşuna bölünür (artık baştakilere); Elle'de her ödenmemiş payın kendi tutarı
 * olur, eşit bölüşle dolu gelir, son pay kalanı kendisi gösterir. Pay sıfır ya da eksi olamaz, toplam kalana eşittir;
 * sunucu yeniden doğrular. Her pay ayrı ödenir (nakit, kart, yazarkasa): ödenen pay yeşil onaylı, sıradaki mürekkep
 * kenarlı. Hesap değişince elle paylar düşer, kalan yeniden eşit bölünür ve bu not olarak söylenir.
 */
function SplitPanel({
  order,
  busy,
  freeNos,
  paidShares,
  onSplit,
  onPrint,
  onDirty,
}: {
  order: OrderDTO;
  busy: 'set' | 'clear' | null;
  freeNos: number[];
  paidShares: OrderDTO['payments'];
  onSplit: (n: number | null, amounts?: number[]) => void;
  onPrint: (no: number, amount: number) => void;
  /** Elle'de kaydedilmemiş tutar var: ödeme düğmesi "Önce payları kaydedin" der */
  onDirty: (dirty: boolean) => void;
}) {
  const t = useT();
  const split = order.split;
  const remaining = order.total - order.paid;
  const minPeople = Math.max(2, paidShares.length + 1);
  // Adet seçici hazır çiplerin üstünden başlar; masada 6'dan fazla kişi varsa o sayıyla
  const [more, setMore] = useState(() => Math.min(MAX_PEOPLE, Math.max(MORE_MIN, split?.people ?? 0, order.guests, minPeople)));
  // Eşit | Elle: sunucunun bölüşünden başlar; Elle'ye geçmek yalnız alanları açar, "Payları kaydet" yazar
  const [kind, setKind] = useState<'esit' | 'elle'>(split?.manual ? 'elle' : 'esit');
  /** Son basılan denetim: bekleme göstergesi yalnız onda döner (çip, adet seçicinin düğmesi, Payları kaydet) */
  const [via, setVia] = useState<'more' | 'save' | null>(null);
  const run = (from: 'more' | 'save' | null, n: number | null, amounts?: number[]) => {
    setVia(from);
    onSplit(n, amounts);
  };
  useEffect(() => {
    setKind(split?.manual ? 'elle' : 'esit');
  }, [split?.manual, split?.people]);
  const shares = split?.shares ?? [];
  const sharesKey = shares.join(',');
  // Elle alanları: son pay hariç her ödenmemiş payın yazılan tutarı; son pay kalanı gösterir
  const [drafts, setDrafts] = useState<string[]>(() => shares.slice(0, -1).map(toInput));
  useEffect(() => {
    setDrafts(shares.slice(0, -1).map(toInput));
    // Paylar sunucuda değişince (pay ödendi, kalem eklendi, başka cihaz kaydetti) alanlar sunucunun tutarıyla dolar
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sharesKey]);
  const typed = drafts.map((d) => parseTL(d));
  const lastAmount = remaining - typed.reduce<number>((a, b) => a + (b ?? 0), 0);
  const manualAmounts = [...typed.map((v) => v ?? 0), lastAmount];
  const dirty = kind === 'elle' && shares.length > 1 && manualAmounts.join(',') !== sharesKey;
  const rowError = (v: number | null) => (v == null ? t('odeme.bolme.tutarGirin') : v <= 0 ? t('odeme.bolme.sifirOlmaz') : null);
  const errors = typed.map(rowError);
  const lastError = lastAmount <= 0 ? t('odeme.bolme.sonPayBos') : null;
  const valid = errors.every((e) => !e) && !lastError;
  useEffect(() => {
    onDirty(dirty);
  }, [dirty, onDirty]);
  useEffect(() => () => onDirty(false), [onDirty]);

  const peopleChip = (n: number) => {
    const on = split?.people === n;
    return (
      <Chip
        key={n}
        on={on}
        disabled={!!busy || n < minPeople}
        onClick={() => {
          if (!on) run(null, n);
        }}
        className="tabular h-14 min-w-0 px-0 font-headline text-xl font-bold pointer-fine:h-12"
      >
        <span aria-hidden="true">{n}</span>
        <span className="sr-only">{t(n === 1 ? 'odeme.bolme.kisiTek' : 'odeme.bolme.kisi', { sayi: n })}</span>
      </Chip>
    );
  };

  const shareLabel = (no: number, next: boolean) => (next ? t('odeme.bolme.payNoSiradaki', { no }) : t('odeme.bolme.payNo', { no }));
  // Sıradaki pay seçili (mürekkep kenar, taş halka); yeşil yalnız ödenen pay: "2'si ödendi" diye okunmasın
  const shareBox = (next: boolean) => cn('relative rounded-xl border bg-surface', next ? 'border-[var(--admin-text)] ring-4 ring-[var(--admin-panel)]' : 'border-line');

  return (
    <div className="@container mb-3 space-y-3">
      <div className="rounded-xl border border-line p-4">
        <div id="paylas-kisi" className="flex items-center gap-2 text-sm font-medium">
          <Users aria-hidden="true" className="size-4 text-muted" /> {t('odeme.bolme.kac')}
        </div>
        <div role="group" aria-labelledby="paylas-kisi" className="mt-3 grid grid-cols-5 gap-2">
          {QUICK_PEOPLE.map(peopleChip)}
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          <span className="text-[13px] text-muted">{t('odeme.bolme.kalabalik')}</span>
          <div className="flex items-center gap-2">
            <Stepper label={t('odeme.bolme.kisiEtiket')} value={more} min={Math.max(MORE_MIN, minPeople)} max={MAX_PEOPLE} onChange={setMore} />
            <Button size="sm" loading={busy === 'set' && via === 'more'} disabled={!!busy || split?.people === more} onClick={() => run('more', more)}>
              {t('odeme.bolme.bol', { sayi: more })}
            </Button>
          </div>
        </div>
        {!split && remaining > 0 && (
          <p className="tabular mt-3 text-[13px] text-muted">
            {order.guests > 1 && `${t('odeme.bolme.masada', { sayi: order.guests })} · `}
            {parcala(t('odeme.bolme.kalan'), { tutar: <b className="font-semibold text-ink">{tl(remaining)}</b> })}
          </p>
        )}
      </div>

      {split && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-sm">
              <span className="font-semibold">{t(split.people === 1 ? 'odeme.bolme.kisiTek' : 'odeme.bolme.kisi', { sayi: split.people })}</span>
              <span className="text-muted"> · {split.paid ? t(split.paid === 1 ? 'odeme.bolme.odenenTek' : 'odeme.bolme.odenen', { sayi: split.paid }) : t('odeme.bolme.odenenYok')}</span>
            </div>
            {shares.length > 1 && (
              <Segmented
                label={t('odeme.bolme.bolus')}
                value={kind}
                onChange={(k) => {
                  if (busy || k === kind) return;
                  // Elle'den Eşit'e dönmek kayıtlı elle payları siler: sunucu kalanı yeniden eşit böler
                  if (k === 'esit' && split.manual) run(null, split.people);
                  setKind(k);
                }}
                options={[
                  { value: 'esit', label: t('odeme.bolme.esit') },
                  { value: 'elle', label: t('odeme.bolme.elle') },
                ]}
              />
            )}
          </div>
          {split.reset && (
            <Notice tone="info" role="status">
              {t('odeme.bolme.degisti')}
            </Notice>
          )}
          <ul className="grid grid-cols-2 gap-2 @md:grid-cols-3">
            {paidShares.map((p) => (
              <li key={p.id} className="rounded-xl border border-success-line bg-success-soft px-3 py-2.5">
                <div className="flex items-center justify-between text-xs font-medium text-[var(--admin-success)]">
                  <span className="tabular">
                    {t('odeme.bolme.payNo', { no: p.shareNo ?? '' })}
                    <span className="sr-only"> {t('odeme.bolme.odendi')}</span>
                  </span>
                  <Check aria-hidden="true" className="size-4" />
                </div>
                <div className="tabular mt-0.5 font-headline text-lg font-bold">{tl(p.amount)}</div>
                <div className="truncate text-xs text-ink-2">{hazirAd('odeme', p.methodName)}</div>
              </li>
            ))}
            {/* Elle'de alanlar aşağıda; tek pay kaldıysa (elle de olsa) kart: düzenlenecek bölüş yok */}
            {(kind === 'esit' || shares.length < 2) &&
              shares.map((amount, i) => {
                const no = freeNos[i] ?? i + 1;
                const next = i === 0;
                return (
                  <li key={`pay-${no}`} className={cn(shareBox(next), 'py-2.5 pl-3 pr-10')}>
                    <div className={cn('text-xs font-medium', next ? 'font-semibold text-ink' : 'text-muted')}>{shareLabel(no, next)}</div>
                    <div className="tabular mt-0.5 font-headline text-lg font-bold">{tl(amount)}</div>
                    <button
                      aria-label={t('odeme.bolme.fisYazdirNo', { no })}
                      title={t('odeme.bolme.fisYazdir')}
                      onClick={() => onPrint(no, amount)}
                      className="absolute right-0.5 top-0.5 grid size-11 place-items-center rounded-full text-muted transition-colors duration-150 hover:bg-hover hover:text-ink active:bg-press"
                    >
                      <Printer aria-hidden="true" className="size-4" />
                    </button>
                  </li>
                );
              })}
          </ul>

          {kind === 'elle' && shares.length > 1 && (
            <div className="space-y-2">
              <ul className="space-y-2">
                {shares.map((saved, i) => {
                  const no = freeNos[i] ?? i + 1;
                  const next = i === 0;
                  const last = i === shares.length - 1;
                  const error = last ? lastError : errors[i];
                  const id = `pay-tutar-${no}`;
                  return (
                    <li key={`elle-${no}`} className={cn(shareBox(next), 'flex items-center gap-3 py-2 pl-3 pr-2')}>
                      <label htmlFor={last ? undefined : id} className="min-w-0 flex-1">
                        <span className={cn('block text-xs font-medium', next ? 'font-semibold text-ink' : 'text-muted')}>{shareLabel(no, next)}</span>
                        {last && <span className="block text-xs text-muted">{t('odeme.bolme.kalaniAlir')}</span>}
                        {error && (
                          <span id={`${id}-hata`} role="alert" className="block text-xs font-medium text-[var(--admin-danger-ink)]">
                            {error}
                          </span>
                        )}
                      </label>
                      {last ? (
                        <output aria-label={t('odeme.bolme.payTutari', { no })} className={cn('tabular min-w-28 px-3 text-right font-headline text-lg font-bold', lastError && 'text-[var(--admin-danger-ink)]')}>
                          {tl(lastAmount)}
                        </output>
                      ) : (
                        <Input
                          id={id}
                          inputMode="decimal"
                          aria-label={t('odeme.bolme.payTutari', { no })}
                          aria-invalid={!!error || undefined}
                          aria-describedby={error ? `${id}-hata` : undefined}
                          value={drafts[i] ?? ''}
                          onChange={(e) => setDrafts(drafts.map((d, j) => (j === i ? e.target.value.replace(/[^0-9.,]/g, '') : d)))}
                          onFocus={(e) => e.currentTarget.select()}
                          className={cn('tabular w-32 text-right font-headline text-lg font-semibold', error && 'border-[var(--admin-danger)]')}
                        />
                      )}
                      {/* Her ödenmemiş payın fişi yazdırılır (son pay da: kaydedilmiş tutarı kalandır) */}
                      {!dirty && (
                        <button
                          aria-label={t('odeme.bolme.fisYazdirNo', { no })}
                          title={t('odeme.bolme.fisYazdir')}
                          onClick={() => onPrint(no, saved)}
                          className="grid size-11 shrink-0 place-items-center rounded-full text-muted transition-colors duration-150 hover:bg-hover hover:text-ink active:bg-press"
                        >
                          <Printer aria-hidden="true" className="size-4" />
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
              <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                <span className="tabular text-[13px] text-muted">
                  {t('odeme.bolme.toplam', { toplam: tl(manualAmounts.reduce((a, b) => a + b, 0)), kalan: tl(remaining) })}
                </span>
                <Button variant="primary" size="sm" loading={busy === 'set' && via === 'save'} disabled={!!busy || !dirty || !valid} onClick={() => run('save', split.people, manualAmounts)}>
                  {t('odeme.bolme.kaydet')}
                </Button>
              </div>
            </div>
          )}

          {shares.length === 0 && remaining > 0 && (
            <Notice tone="warn">{t('odeme.bolme.artanKaldi', { tutar: tl(remaining) })}</Notice>
          )}
          <Button size="sm" variant="ghost" className="-ml-2" loading={busy === 'clear'} disabled={!!busy} onClick={() => run(null, null)}>
            {t('odeme.bolme.kaldir')}
          </Button>
        </>
      )}
    </div>
  );
}

/** Sonucu belli olmayan ödeme (K-303, K-306): kırmızı kutu, kod ve Kopyala; kendiliğinden gitmez */
function SonucBelirsiz({ metin, ek, uyari }: { metin: string; ek?: string | null; uyari: EkranUyarisi }) {
  return (
    <div role="alert" className="min-w-0 rounded-xl border border-[var(--admin-danger)] bg-[var(--admin-danger-soft)] px-3 pb-1 pt-2 sm:flex-1">
      <p className="text-sm font-medium leading-snug text-ink">{metin}</p>
      {ek && <p className="mt-0.5 text-sm leading-snug text-ink-2">{ek}</p>}
      <KodSatiri uyari={uyari} />
    </div>
  );
}

/** Hızlı tutar (Tamamı, Yarısı, Tam, ₺200): kitin küçük ikincil düğmesi, rakam hizalı */
export function QuickButton({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <Button size="sm" className="tabular" onClick={onClick}>
      {children}
    </Button>
  );
}

/** Ödeme türünün karosu: türün renginin açık tonunda yumuşak kare, ikon türün renginin koyu tonunda; seçiliyken beyaz */
export function PayIcon({ kind, color, on, big }: { kind: PaymentMethodDTO['kind']; color: string; on: boolean; big?: boolean }) {
  const Icon = PAY_ICON[kind] ?? Wallet;
  return (
    <span
      aria-hidden="true"
      className={cn('grid shrink-0 place-items-center rounded-lg transition-colors duration-150', big ? 'size-9 [&>svg]:size-[18px]' : 'size-7 [&>svg]:size-[15px]')}
      style={{
        background: on ? '#ffffff' : `color-mix(in oklab, ${color} var(--cat-bg, 16%), var(--surface))`,
        color: on ? `color-mix(in oklab, ${color} 78%, #0d1012)` : `color-mix(in oklab, ${color} var(--cat-ink, 78%), var(--admin-text))`,
      }}
    >
      <Icon className="stroke-2" />
    </span>
  );
}
