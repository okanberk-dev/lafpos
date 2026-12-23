import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRightLeft, CheckCircle2, Printer, X } from 'lucide-react';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { type DegisimDTO, degisimNo, type DegisimOnizleme, degisimPlani } from '@shared/degisim';
import { parseTL, suggestCash, tl, tlShort } from '@shared/money';
import type { OrderDTO, PaymentMethodDTO } from '@shared/types';
import { IslemKoduAlani, islemKoduDurumu, yineDeKullanSor } from '@/components/IslemKoduAlani';
import { Button, IconButton } from '@/components/ui/Button';
import { confirmDialog } from '@/components/ui/Confirm';
import { Field, Input } from '@/components/ui/Field';
import { ErrorState, ListSkeleton, Notice } from '@/components/ui/misc';
import { Modal } from '@/components/ui/Modal';
import { applyNumpadKey, Numpad, useNumpadKeys } from '@/components/ui/Numpad';
import { printAfterExchange } from '@/lib/after-payment';
import { ApiError, errorMessage, get, hataDegerleri, post } from '@/lib/api';
import { useBoot } from '@/lib/boot';
import { cn } from '@/lib/cn';
import { type DegisimTaslagi, degisimTaslaginiSil } from '@/lib/degisim-taslagi';
import { useT } from '@/lib/dil';
import { hazirAd } from '@/lib/kafe-dil';
import { degisimSecimDurumu } from '@/lib/nav';
import { typeOverPrefill } from '@/lib/numpad';
import { DegisimKagidi } from '@/lib/degisim-kagidi';
import { printNow } from '@/lib/print';
import { toast } from '@/lib/toast';
import { choice, PayIcon, QuickButton, SECTION, toInput, typedField } from '../PaymentModal';
import { TypedAmount } from '../TypedAmount';
import { onizlemeDurumu, secimReddedildi, sonucBilinmiyor } from './degisimBitir';

/**
 * Tek akışta değişim, satış ekranındaki yarısı (docs/kenya/iade-tasarim.md §9). Getirilen ürün İade ekranında seçildi
 * (`DegisimTaslagi`), yeni ürünler her zamanki gibi okutulur; şerit iadeyi, yeni ürünleri ve farkı gösterir, pencere farkı alır
 * ya da geri verir. Kayıt tek istekte (POST /api/exchanges): öncesinde hiçbir şey yazılmaz, hata olursa hiçbiri yazılmaz
 */

/** Farkın adı: müşteri öder, geri verilir ya da fark yok */
export const farkEtiketi = (fark: number) => (fark > 0 ? 'degisim.odenecek' : fark < 0 ? 'degisim.geriVerilecek' : 'degisim.farkYok') as 'degisim.odenecek' | 'degisim.geriVerilecek' | 'degisim.farkYok';

function Uclu({ iade, yeni, className }: { iade: number; yeni: number; className?: string }) {
  const t = useT();
  const fark = yeni - iade;
  const parca = (etiket: string, tutar: string, guclu?: boolean) => (
    <span className="whitespace-nowrap">
      <span className={cn('text-muted', guclu && 'font-semibold text-ink')}>{etiket}</span> <span className={cn('tabular font-semibold text-ink', guclu && 'font-headline text-base font-bold')}>{tutar}</span>
    </span>
  );
  return (
    <span className={cn('flex min-w-0 flex-wrap items-baseline gap-x-4 gap-y-0.5 text-sm', className)}>
      {parca(t('degisim.iade'), `−${tl(iade)}`)}
      {parca(t('degisim.yeni'), tl(yeni))}
      {parca(t(farkEtiketi(fark)), tl(Math.abs(fark)), true)}
    </span>
  );
}

/** Satış ekranında aramanın altındaki şerit: değişim bitene ya da vazgeçilene dek durur */
export function DegisimSeridi({ taslak, yeni }: { taslak: DegisimTaslagi; yeni: number }) {
  const t = useT();
  const vazgec = async () => {
    const tamam = await confirmDialog({ title: t('degisim.vazgecBaslik'), body: t('degisim.vazgecMetin'), confirmLabel: t('degisim.vazgec'), cancelLabel: t('degisim.surdur'), tone: 'primary', focus: 'cancel' });
    if (tamam) degisimTaslaginiSil(taslak.saleId);
  };
  return (
    <div className="flex items-center gap-2 border-b border-[var(--admin-divider)] bg-surface-2 py-1 pl-3 pr-1" data-degisim-serit="">
      <ArrowRightLeft aria-hidden="true" className="size-4 shrink-0 text-ink-2" />
      <div role="status" className="min-w-0 flex-1 py-1">
        <span className="block text-xs text-muted">{t('degisim.seritFis', { no: taslak.orderNo })}</span>
        <Uclu iade={taslak.returnTotal} yeni={yeni} />
      </div>
      <IconButton label={t('degisim.vazgec')} onClick={() => void vazgec()}>
        <X className="size-5" />
      </IconButton>
    </div>
  );
}

interface Parca {
  method: PaymentMethodDTO;
  amount: number;
  given: number | null;
  reference: string | null;
}

interface Istek {
  odemeler: Parca[];
  expectReturn: number;
  expectNew: number;
  refunds: { methodId: string; amount: number; reference: string | null }[];
}

/**
 * "Değişimi bitir": fark müşteriden alınacaksa ödeme türü (parçalı da), geri verilecekse yolu ve kodu; fark yoksa yalnız onay.
 * Yolların dağılımı ekranda ve sunucuda aynı saf hesaptır (`degisimPlani`). Klavyeyle ve okuyucuyla da biter. Yanıtı alınamayan
 * istek yazılmış olabilir (`belirsiz`): alanlar kilitlenir, ön izleme olduğu gibi durur ve aynı istek yinelenir; satışın
 * kapandığı görülünce kendiliğinden, sonuç (para üstü, geri verilen, fiş) yine gösterilir. Değişim başka ödemeyle yazılmışsa
 * (409 `request_reused`) sonuç yazılan kayıttır, nedeni üstünde yazar. Fiş başka yerde değiştiyse ürün yeniden seçilir
 */
export function DegisimPenceresi({
  order,
  taslak,
  act,
  onClose,
  onYeniSatis,
}: {
  order: OrderDTO;
  /** Pencere açıldığındaki seçim: değişim yazılınca taslak silinir, sonuç bununla durur */
  taslak: DegisimTaslagi;
  act: <T>(fn: (approverPin?: string) => Promise<T>, ok?: string, bildir?: (e: unknown) => void) => Promise<T | null>;
  onClose: () => void;
  onYeniSatis: () => void;
}) {
  const t = useT();
  const boot = useBoot();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const govde = { orderId: taslak.orderId, returnLines: taslak.returnLines, reason: taslak.reason };
  const [mesgul, setMesgul] = useState(false);
  const [sonuc, setSonuc] = useState<{ belge: DegisimDTO; uyari: string | null } | null>(null);
  /** Son isteğin sonucu bilinmiyor: ön izleme yenilenmez (bağlantı gelince bütün sorgular yenilenir, src/lib/live.ts) */
  const [belirsiz, setBelirsiz] = useState(false);
  const onizleme = useQuery({ queryKey: ['iade', 'degisimBitir', taslak.requestId], queryFn: () => post<DegisimOnizleme>('/exchanges/preview', govde), enabled: !belirsiz && !sonuc, retry: false, gcTime: 0, staleTime: 0, refetchOnWindowFocus: false });
  const onizlemeHali = onizlemeDurumu(onizleme, { mesgul, belirsiz });
  const [parcalar, setParcalar] = useState<Parca[]>([]);
  const [method, setMethod] = useState<PaymentMethodDTO | null>(null);
  /** Yazılan tutar; null: kalanın tamamı (satış değişse de kalan kadar) */
  const [tutarMetni, setTutarMetni] = useState<string | null>(null);
  const [verilenMetni, setVerilenMetni] = useState('');
  const [kod, setKod] = useState('');
  const [kodDokunuldu, setKodDokunuldu] = useState(false);
  const [geriKodlari, setGeriKodlari] = useState<Record<string, string>>({});
  const [odak, setOdak] = useState<'tutar' | 'verilen'>('tutar');
  const [hata, setHata] = useState<string | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const tutarRef = useRef<HTMLButtonElement>(null);
  const verilenRef = useRef<HTMLButtonElement>(null);
  const kodRef = useRef<HTMLInputElement>(null);
  /** "Yine de kullan" denen kodlar: istek yetkili PIN'iyle yinelenince de aşma işaretiyle gider */
  const asimlar = useRef(new Set<string>());
  /** Son gönderilen istek: sonucu bilinmiyorsa aynısı yinelenir */
  const sonIstek = useRef<Istek | null>(null);

  const iade = onizleme.data?.returnTotal ?? taslak.returnTotal;
  const plan = degisimPlani(onizleme.data?.ways ?? [], iade, order.total);
  const fark = plan.fark;
  const kalan = Math.max(0, fark) - parcalar.reduce((a, p) => a + p.amount, 0);
  const tutar = tutarMetni == null ? kalan : (parseTL(tutarMetni) ?? 0);
  const fazla = tutar > kalan;
  const verilen = method?.kind === 'nakit' ? parseTL(verilenMetni) : null;
  const paraUstu = verilen != null ? verilen - tutar : null;
  const kodDurumu = islemKoduDurumu(method, kod);
  const parcali = kalan > 0 && tutar < kalan;
  // Açık hesap yalnız satışa müşteri bağlıysa; online tür kasada alınmaz
  const turler = boot.paymentMethods.filter((m) => m.kind !== 'online' && (m.kind !== 'cari' || !!order.customer));
  const parcaTamam = kalan <= 0 || (!!method && tutar > 0 && !fazla && (paraUstu == null || paraUstu >= 0) && !kodDurumu.eksik && !kodDurumu.bicim);
  const geri = plan.yollar.filter((y) => y.geri > 0);
  // Bugünün fişinde geri ödemenin kodu isteğe bağlı (kalem iadesindeki gibi), önceki günün fişinde türün ayarına göre
  const kodGerekli = (y: (typeof geri)[number]) => y.reference === 'zorunlu' && !taslak.bugun;
  const geriKodEksik = geri.some((y) => kodGerekli(y) && !(geriKodlari[y.methodId] ?? '').trim());
  const hazir = belirsiz || (onizlemeHali.hazir && plan.yeter && order.total > 0 && parcaTamam && !geriKodEksik);

  const tusla = (k: string) => {
    if (fark <= 0 || mesgul || belirsiz) return;
    if (odak === 'verilen') setVerilenMetni((v) => applyNumpadKey(v, k, { decimal: true, maxLength: 9 }));
    else setTutarMetni((v) => typeOverPrefill(v ?? toInput(kalan), k, v == null, { decimal: true, maxLength: 9 }));
  };
  const odaklan = (ref: { current: HTMLElement | null }) => requestAnimationFrame(() => (ref.current ?? panelRef.current)?.focus({ preventScroll: true }));
  const turSec = (m: PaymentMethodDTO) => {
    setMethod(m);
    setKodDokunuldu(false);
    setOdak(m.kind === 'nakit' ? 'verilen' : 'tutar');
    odaklan(m.reference ? kodRef : m.kind === 'nakit' ? verilenRef : tutarRef);
  };
  const guncelParca = (): Parca[] => (kalan > 0 && method ? [...parcalar, { method, amount: tutar, given: verilen, reference: kodDurumu.kod || null }] : parcalar);
  const sifirla = () => {
    setMethod(null);
    setTutarMetni(null);
    setVerilenMetni('');
    setKod('');
    setKodDokunuldu(false);
    setOdak('tutar');
  };

  const bitir = async () => {
    if (!hazir || mesgul) return;
    // Sonucu bilinmeyen istek değiştirilmeden yinelenir
    if (belirsiz && sonIstek.current) return yolla(sonIstek.current);
    if (parcali) {
      setHata(null);
      setParcalar(guncelParca());
      sifirla();
      odaklan(tutarRef);
      return;
    }
    await yolla({
      odemeler: guncelParca(),
      expectReturn: iade,
      expectNew: order.total,
      refunds: geri.map((y) => ({ methodId: y.methodId, amount: y.geri, reference: (geriKodlari[y.methodId] ?? '').trim() || null })),
    });
  };

  const yolla = async (istek: Istek) => {
    sonIstek.current = istek;
    const { odemeler, ...tutarlar } = istek;
    let uyari: string | null = null;
    setHata(null);
    setMesgul(true);
    const gonder = (approverPin?: string) =>
      post<DegisimDTO>('/exchanges', {
        requestId: taslak.requestId,
        ...govde,
        note: taslak.note,
        sureDisi: taslak.sureDisi,
        saleId: order.id,
        ...tutarlar,
        payments: odemeler.map((p) => ({ methodId: p.method.id, amount: p.amount, given: p.given, ...(p.reference ? { reference: p.reference, ...(asimlar.current.has(p.reference) ? { referenceOverride: true } : {}) } : {}) })),
        approverPin,
      });
    const res = await act(
      async (pin) => {
        for (;;) {
          try {
            return await gonder(pin);
          } catch (e) {
            // Değişim daha önce başka ödemeyle yazılmış (yanıtı kaybolan istek, sonra yeniden açılan pencere): yazılan kayıt gösterilir
            if (e instanceof ApiError && e.code === 'request_reused') {
              const yazilan = await get<DegisimDTO>(`/exchanges/sale/${order.id}`).catch(() => null);
              if (!yazilan) throw e;
              uyari = errorMessage(e);
              return yazilan;
            }
            if (!(e instanceof ApiError) || e.code !== 'reference_taken') throw e;
            const kodu = String(hataDegerleri(e.data).kod ?? '');
            // Aşma yalnız sorulan koda verilir; öbür parçanın kodu kendi sorusunu sorar
            if (!odemeler.some((p) => p.reference === kodu) || asimlar.current.has(kodu)) throw e;
            if (!(await yineDeKullanSor(e, t))) {
              requestAnimationFrame(() => kodRef.current?.focus());
              return null;
            }
            asimlar.current.add(kodu);
          }
        }
      },
      undefined,
      (e) => {
        setHata(errorMessage(e));
        setBelirsiz(sonucBilinmiyor(e));
        // 422: ürün bu arada iade edilmez (hijyen) olarak işaretlendi
        if (e instanceof ApiError && (e.status === 409 || e.status === 422)) void onizleme.refetch();
      },
    );
    setMesgul(false);
    if (!res) return;
    degisimTaslaginiSil(order.id);
    printAfterExchange(boot, res);
    setSonuc({ belge: res, uyari });
    for (const k of ['order', 'orders', 'cash']) void qc.invalidateQueries({ queryKey: [k] });
    // Kullanılan fişin dökümü ve bugünün iadeleri değişti; bu pencerenin ön izlemesinin işi bitti
    void qc.invalidateQueries({ queryKey: ['iade'], predicate: (q) => q.queryKey[1] !== 'degisimBitir' });
  };
  // Yanıtı alınamayan istek yazılmış: satış kapandı. Aynı istek bir kez kendiliğinden yinelenir, sunucu ilk sonucu döner
  const kapandi = order.status === 'kapali';
  const yollaRef = useRef(yolla);
  yollaRef.current = yolla;
  useEffect(() => {
    if (belirsiz && kapandi && sonIstek.current) void yollaRef.current(sonIstek.current);
  }, [belirsiz, kapandi]);

  // Kilitlenen alan odağı bırakır: Enter yine bitirir
  useEffect(() => {
    if (belirsiz) panelRef.current?.focus({ preventScroll: true });
  }, [belirsiz]);

  useNumpadKeys({ enabled: !sonuc, root: panelRef, decimal: true, onKey: tusla, onEnter: () => void bitir() });
  // Fark geri verilecekse ilk kod alanı odakta; yoksa pencere: Enter bitirir
  const ilkKod = geri.find((y) => y.reference)?.methodId;
  const geriRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ilkKod) geriRef.current?.focus({ preventScroll: true });
  }, [ilkKod]);

  if (sonuc) return <Sonuc belge={sonuc.belge} uyari={sonuc.uyari} onYeniSatis={onYeniSatis} />;

  const adim = !order.total ? t('degisim.adimUrun') : fark > 0 && parcaTamam && parcali ? t('degisim.parcaEkle', { tutar: tl(tutar), tur: hazirAd('odeme', method?.name ?? '') }) : fark > 0 && kalan > 0 && !method ? t('odeme.adim.turSecin') : kodDurumu.eksik ? t('islemKodu.gerekli') : null;
  const dugme = adim ?? (fark > 0 ? t('degisim.farkiAl', { tutar: tl(kalan > 0 ? kalan : fark) }) : fark < 0 ? t('degisim.farkiVer', { tutar: tl(-fark) }) : t('degisim.bitir'));
  const yarim = mesgul || belirsiz || parcalar.length > 0 || !!method || tutarMetni != null || Object.values(geriKodlari).some(Boolean);

  /** Seçim yenilenir: okutulan yeni ürünler satışta kalır, yeni seçim eskisinin yerine geçer */
  const yenidenSec = () => {
    void qc.invalidateQueries({ queryKey: ['iade', 'degisim'] });
    navigate('/iade', { state: degisimSecimDurumu(order.id) });
  };

  let govdeEkrani: ReactNode;
  if (onizleme.isPending) govdeEkrani = <ListSkeleton rows={3} />;
  else if (!onizlemeHali.goster && secimReddedildi(onizleme.error)) govdeEkrani = <ErrorState compact title={t('degisim.fisDegisti')} error={onizleme.error} action={<Button onClick={yenidenSec}>{t('degisim.yenidenSec')}</Button>} />;
  else if (!onizlemeHali.goster) govdeEkrani = <ErrorState compact title={t('degisim.alinamadi')} error={onizleme.error} onRetry={() => void onizleme.refetch()} retrying={onizleme.isFetching} />;
  else if (!plan.yeter) govdeEkrani = <Notice tone="warn" className="m-5">{t('hata.exchange_ways')}</Notice>;
  else if (fark === 0) govdeEkrani = <p className="px-5 py-6 text-center text-sm text-ink-2">{t('degisim.farkYokMetin')}</p>;
  else if (fark < 0) {
    govdeEkrani = (
      <ul className="space-y-4 p-5" data-degisim-geri="">
        {geri.map((y) => (
          <li key={y.methodId} className="grid gap-2">
            <p className="flex items-baseline justify-between gap-3">
              <span className="text-sm font-semibold">{hazirAd('odeme', y.name)}</span>
              <span className="tabular font-headline text-2xl font-bold">{tl(y.geri)}</span>
            </p>
            {y.reference && (
              <Field label={t('iade.yol.kod')} hint={t('iade.yol.kodIpucu')} required={kodGerekli(y)}>
                <Input
                  ref={y.methodId === ilkKod ? geriRef : undefined}
                  value={geriKodlari[y.methodId] ?? ''}
                  onChange={(e) => setGeriKodlari((k) => ({ ...k, [y.methodId]: e.target.value.toUpperCase() }))}
                  onKeyDown={(e) => {
                    if (e.key !== 'Enter' || e.repeat) return;
                    e.preventDefault();
                    void bitir();
                  }}
                  maxLength={20}
                  autoCapitalize="characters"
                  autoComplete="off"
                  data-okuyucu-alani=""
                />
              </Field>
            )}
          </li>
        ))}
      </ul>
    );
  } else {
    govdeEkrani = (
      <div className="grid gap-4 p-4 md:grid-cols-[minmax(0,1fr)_minmax(0,18rem)] md:p-5" data-degisim-odeme="">
        <div className="min-w-0 space-y-4">
          {parcalar.length > 0 && (
            <ul className="divide-y divide-[var(--admin-divider)] rounded-xl border border-line text-sm">
              {parcalar.map((p, i) => (
                <li key={i} className="flex items-center gap-2 py-1 pl-3 pr-1">
                  <span className="min-w-0 flex-1 truncate">
                    {hazirAd('odeme', p.method.name)}
                    {p.reference && <span className="tabular text-xs text-muted"> · {p.reference}</span>}
                  </span>
                  <span className="tabular font-semibold">{tl(p.amount)}</span>
                  <IconButton label={t('degisim.parcaKaldir')} onClick={() => setParcalar((x) => x.filter((_, j) => j !== i))}>
                    <X className="size-4" />
                  </IconButton>
                </li>
              ))}
            </ul>
          )}
          {kalan > 0 && (
            <>
              <div role="group" aria-label={t('odeme.tur')} className="grid grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))] gap-2">
                {turler.map((m) => (
                  <button key={m.id} type="button" onClick={() => turSec(m)} aria-pressed={method?.id === m.id} className={cn('flex h-12 min-w-0 items-center gap-2 pl-2 pr-2.5 text-left text-sm font-semibold', choice(method?.id === m.id))}>
                    <PayIcon kind={m.kind} color={m.color} on={method?.id === m.id} />
                    <span className="line-clamp-2 min-w-0 leading-tight" title={hazirAd('odeme', m.name)}>
                      {hazirAd('odeme', m.name)}
                    </span>
                  </button>
                ))}
              </div>
              {method?.reference && (
                <IslemKoduAlani
                  method={method}
                  value={kod}
                  onChange={(v) => {
                    setKod(v);
                    setKodDokunuldu(false);
                  }}
                  onBlur={() => setKodDokunuldu(true)}
                  onEnter={() => {
                    setKodDokunuldu(true);
                    void bitir();
                  }}
                  inputRef={kodRef}
                  showError={kodDokunuldu}
                />
              )}
              {method?.kind === 'nakit' && (
                <div>
                  <div className={SECTION}>{t('odeme.verilen')}</div>
                  <button ref={verilenRef} type="button" onClick={() => setOdak('verilen')} onFocus={() => setOdak('verilen')} data-numpad-enter="" aria-label={t('odeme.verilenDeger', { deger: verilenMetni || '0' })} aria-pressed={odak === 'verilen'} className={cn(typedField(odak === 'verilen'), 'py-2 text-2xl')}>
                    <TypedAmount text={verilenMetni} />
                  </button>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {[tutar, ...suggestCash(tutar, boot.settings.quickCash)].map((c, i) => (
                      <QuickButton
                        key={`${i}-${c}`}
                        onClick={() => {
                          setVerilenMetni(toInput(c));
                          setOdak('verilen');
                          odaklan(verilenRef);
                        }}
                      >
                        {i === 0 ? t('odeme.tam') : tlShort(c)}
                      </QuickButton>
                    ))}
                  </div>
                  {paraUstu != null && paraUstu !== 0 && (
                    <p role="status" className={cn('mt-2 text-sm', paraUstu < 0 ? 'text-[var(--admin-danger-ink)]' : 'text-ink-2')}>
                      {t(paraUstu > 0 ? 'odemeSonuc.paraUstu' : 'odeme.eksik')} <span className="tabular font-headline text-lg font-bold">{tl(Math.abs(paraUstu))}</span>
                    </p>
                  )}
                </div>
              )}
            </>
          )}
        </div>
        {kalan > 0 && (
          <div className="min-w-0 space-y-2">
            <div className="flex items-baseline justify-between gap-2 text-[13px]">
              <span className="font-medium text-muted">{t('odeme.alinacakTutar')}</span>
              {parcalar.length > 0 && (
                <span className="text-muted">
                  {t('odeme.kalan')} <span className="tabular font-semibold text-ink">{tl(kalan)}</span>
                </span>
              )}
            </div>
            <button
              ref={tutarRef}
              type="button"
              onClick={() => setOdak('tutar')}
              onFocus={() => setOdak('tutar')}
              data-numpad-enter=""
              aria-label={t('odeme.alinacakTutarDeger', { deger: tutarMetni ?? toInput(kalan) })}
              aria-pressed={odak === 'tutar'}
              aria-invalid={fazla || undefined}
              className={cn(typedField(odak === 'tutar'), 'py-1.5 text-2xl', fazla && 'border-[var(--admin-danger)]')}
            >
              <TypedAmount text={tutarMetni ?? toInput(kalan)} />
            </button>
            {fazla && (
              <p role="alert" className="text-sm text-[var(--admin-danger-ink)]">
                {t('odeme.kalandanFazla', { tutar: tl(kalan) })}
              </p>
            )}
            <Numpad decimal size="sm" onKey={tusla} />
          </div>
        )}
      </div>
    );
  }

  return (
    <Modal
      open
      onClose={onClose}
      size={fark > 0 ? 'lg' : 'md'}
      persistent={yarim}
      title={t('degisim.bitir')}
      subtitle={<Uclu iade={iade} yeni={order.total} />}
      footer={
        <Button variant="ink" size="xl" block wrap disabled={!hazir} loading={mesgul} onClick={() => void bitir()}>
          {dugme}
        </Button>
      }
    >
      <div ref={panelRef} tabIndex={-1} className="outline-none" data-degisim-pencere="">
        {/* Ön izleme alınamadıysa nedeni aşağıda yazar: aynı cümle iki kez görünmez */}
        {hata && (onizlemeHali.goster || onizleme.isPending) && (
          <Notice tone="danger" role="alert" className="mx-5 mt-4">
            {hata}
            {belirsiz && <p className="mt-1">{t('degisim.yanitYok')}</p>}
          </Notice>
        )}
        {/* İstek yoldayken de değiştirilemez: ekrandaki ödeme hep gönderilendir. Odak yerinde kalsın diye alan kapatılmaz */}
        <fieldset
          disabled={belirsiz}
          aria-busy={mesgul || undefined}
          onKeyDownCapture={(e) => {
            if (mesgul && e.key !== 'Tab') e.preventDefault();
          }}
          className={cn('min-w-0', mesgul && 'pointer-events-none', belirsiz && 'opacity-60')}
        >
          {govdeEkrani}
        </fieldset>
      </div>
    </Modal>
  );
}

/** Biten değişim: kasiyerin vereceği para (para üstü ya da geri ödeme) en üstte; fiş ve yeni satış */
function Sonuc({ belge, uyari, onYeniSatis }: { belge: DegisimDTO; uyari: string | null; onYeniSatis: () => void }) {
  const t = useT();
  const boot = useBoot();
  const paraUstu = belge.payments.reduce((a, p) => a + p.change, 0);
  const kutu = (etiket: string, tutar: number, key: string) => (
    <div key={key} className="mt-3 rounded-xl border border-[var(--admin-ink-fill)] bg-surface p-3">
      <div className="text-[13px] font-medium text-ink-2">{etiket}</div>
      <div className="tabular font-headline text-4xl font-bold tracking-tight">{tl(tutar)}</div>
    </div>
  );
  const yazdir = () => void printNow(<DegisimKagidi boot={boot} belge={belge} />).catch((e: unknown) => toast.err(errorMessage(e)));
  return (
    <Modal open onClose={onYeniSatis} size="sm" persistent ariaLabel={t('degisim.tamam')}>
      <div className="p-6 text-center" data-degisim-sonuc="">
        <span className="mx-auto grid size-12 place-items-center rounded-full bg-[var(--admin-success-soft)] text-[var(--admin-success)]">
          <CheckCircle2 aria-hidden="true" className="size-7" />
        </span>
        <h2 className="mt-3 text-lg font-semibold">{t('degisim.tamam')}</h2>
        <p className="tabular mt-0.5 text-sm text-muted">
          {degisimNo(belge.no)}
          {belge.payments.length > 0 && ` · ${belge.payments.map((p) => `${tl(p.amount)} ${hazirAd('odeme', p.name)}`).join(', ')}`}
        </p>
        {uyari && (
          <Notice tone="warn" role="alert" className="mt-3 text-left">
            {uyari}
          </Notice>
        )}
        {paraUstu > 0 && kutu(t('odemeSonuc.paraUstu'), paraUstu, 'ustu')}
        {belge.refunds.map((r, i) => kutu(t('degisim.geriVerildi', { yol: hazirAd('odeme', r.name) }), r.amount, String(i)))}
        <div className="mt-5 grid gap-2">
          <Button variant="primary" size="lg" onClick={onYeniSatis}>
            {t('perakende.yeniSatis')}
          </Button>
          <Button icon={<Printer className="size-4" />} onClick={yazdir}>
            {t('degisim.fisYazdir')}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
