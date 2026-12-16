import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Coins, Lock, Printer, RotateCcw } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { parseTL, tl, tlCompact, tlPlain } from '@shared/money';
import { bankEodSlipHere, isKasaHost } from '@shared/odeme-fisi';
import { fmtTime } from '@shared/time';
import { type BootstrapDTO, type BusinessDayDTO, isCompanyCardMove, type OpenChecksDTO, type ZSummary } from '@shared/types';
import { Button } from '@/components/ui/Button';
import { Chip, Field, Input } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { applyNumpadKey, Numpad } from '@/components/ui/Numpad';
import { Notice } from '@/components/ui/misc';
import { ApiError, errorMessage, get, post } from '@/lib/api';
import { withApproval } from '@/lib/approval';
import { useAuth } from '@/lib/auth';
import { useBoot } from '@/lib/boot';
import { useKapi } from '@/lib/profilKapisi';
import { closeFlowBody, type FarkIpucu, farkIpuclari, handoverFromKeep, keepFromHandover, splitError, suggestedKeep } from '@/lib/cashCount';
import { cn } from '@/lib/cn';
import { type DayCloseStep, resetDayCloseDraft, useDayCloseDraft } from '@/lib/dayCloseDraft';
import { printNow, TeslimReceipt, ZReceipt } from '@/lib/print';
import { toast } from '@/lib/toast';
import { TypedAmount } from '../order/TypedAmount';
import { BanknoteRows, PAVO_MANUAL_TEXT, signedTL, SlipCounts, withBanknote } from './CashCount';
import { DayClosePhotoSlot, fotoKartiAcik } from './DayClosePhoto';
import { type CloseHandover, DayCloseDone, MovesBlock } from './DayCloseSummary';
import { KapanisGuncellemesi } from './KapanisGuncellemesi';
import { type DayCloseMove, type Movement } from './Movements';
import { OPEN_CHECKS_KEY, OpenChecks } from './OpenChecks';
import { recipientBodyOf, recipientLabel, recipientMissing, RecipientPicker, recipientsOf } from './RecipientPicker';
import { ZView } from './ZView';
import { IslemKodlari } from './IslemKodlari';

/** Gün sonunun sonucu (adım 4): gün kapanınca Kasa'nın günü boşalır, özet bu kayıttan çizilir */
export interface DayCloseResult {
  day: BusinessDayDTO;
  /** Kör kasada null */
  summary: ZSummary | null;
  lafmaliyet: Record<string, unknown> | null;
  /** Sayılan bütün nakit; null: sayımsız kapandı */
  counted: number | null;
  /** Kasada kalan (yarının açılışı); null: sayımsız */
  keep: number | null;
  handover: CloseHandover | null;
  /** Günü kapatan (teslim fişinin "teslim eden"i) */
  by: string;
}

/** Adım çubuğunun adları (adım 0, açık adisyonlar, yalnız varsa ve çubukta yok) */
const STEPS: { step: Exclude<DayCloseStep, 0>; label: string }[] = [
  { step: 1, label: 'Kasayı say' },
  { step: 2, label: 'Devredecek nakit' },
  { step: 3, label: 'Günü kapat' },
];

/** Tuzla (Token kablolu Beko): mali Z cihazda elle alınır; fotoğrafı gün kapanınca açılan karttan ya da panelin Kasa raporu'ndan (30 Kasım, 14 Aralık 2026) */
const BEKO_Z_TEXT = 'Beko yazarkasadan gün sonu (Z) raporunu alın';
const BEKO_PHOTO_TEXT = 've fotoğrafını Asil yönetim paneli › Kasa raporu’na yükleyin';
/** Gün kapandıktan sonra fotoğraf kartı (GF1) hemen altındayken: fotoğraf oradan eklenir */
const BEKO_CARD_TEXT = 've fotoğrafını aşağıdaki karttan ekleyin (ya da telefondan Asil yönetim panelinden)';

/** Beko hatırlatmasının başlığı: kart ekrandaysa karttan, değilse (kapanıştan önce, Uzaktan) panelin yeri; panel yoksa yalnız Z */
export function bekoNoticeTitle({ panel, kart = false }: { panel: boolean; kart?: boolean }): string {
  if (kart) return `${BEKO_Z_TEXT} ${BEKO_CARD_TEXT}`;
  return panel ? `${BEKO_Z_TEXT} ${BEKO_PHOTO_TEXT}` : BEKO_Z_TEXT;
}

/** Yazarkasa türü: Token (Beko) ya da Pavo; gün sonu hatırlatmaları buna göre (AsilPOS cihaza Z komutu göndermez) */
export const deviceOf = (boot: BootstrapDTO): 'token' | 'pavo' | null => {
  const p = boot.integrations.okc.provider;
  return p === 'tokenkablo' || p === 'tokenx' ? 'token' : p === 'pavo' ? 'pavo' : null;
};

/** Tuş takımının yazısı ↔ kuruş ("1234,50"; binlik ayraç yok) */
const typedOf = (k: number) => tlPlain(k).replace(/\./g, '');
const kurusOf = (text: string) => parseTL(text || '0') ?? 0;

/**
 * Gün sonu üç adımda (sahibin onayladığı tasarım, 30 Kasım 2026): "Kasayı say → Devredecek nakit → Günü kapat". Personel
 * çekmecedeki bütün nakdi bir kez sayar, sonra yarına ne kalacağını seçer; teslim = sayılan − kalan, kapanışla aynı
 * işlemde yazılır (sunucu: `POST /cash/day/close` `handover`). Sıra tuzağı (teslimi sayımdan önce yazmak) ve zihinden
 * çıkarma kalkar. Açık adisyon varsa önce o listelenir (adım 0). Özet ekranı aynı zamanda onaydır; büyük farkta nedeni
 * sunucu ister (`askReason`), kör kasiyere tutar söylenmez. Sonuç tek ekran: özet, teslim fişi, rakam görene Z fişi.
 * Yarım iş `dayCloseDraft`'ta: pencereden bir adisyona gidip dönünce kaldığı adımdan sürer
 */
export function DayCloseFlow({
  open,
  onClose,
  day,
  summary,
  blind,
  movements,
  ladminPush,
  onAdd,
  result,
  onResult,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  day: BusinessDayDTO | null;
  summary: ZSummary | null;
  blind: boolean;
  movements: Movement[];
  /** Gün sonu Asil yönetim paneline gider mi */
  ladminPush: boolean;
  /** Yalnız `kasa.hareket` yetkisi olana: unutulan harcama ve teslim (Kasa'nın hareket penceresi) */
  onAdd?: (kind: DayCloseMove) => void;
  result: DayCloseResult | null;
  onResult: (r: DayCloseResult) => void;
  onDone: () => void;
}) {
  const boot = useBoot();
  // Yemek kartı Türkiye kafesinin (KP-12): mağazada ve yurt dışında sayım başlığı ve ipuçları onu anmaz
  const yemekKarti = useKapi('yemekKarti');
  const qc = useQueryClient();
  const me = useAuth((s) => s.me);
  const d = useDayCloseDraft();
  const set = (patch: Partial<ReturnType<typeof useDayCloseDraft.getState>>) => useDayCloseDraft.setState(patch);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Sunucunun istediği neden (büyük fark): kör kasiyerde tutarsız ileti
  const [reasonAsked, setReasonAsked] = useState<string | null>(null);
  const noteRef = useRef<HTMLInputElement>(null);
  const recipientRef = useRef<HTMLInputElement>(null);
  const [counter, setCounter] = useState(false);
  const banknotes = !!boot.settings.banknoteCount;
  const device = deviceOf(boot);
  const users = recipientsOf(boot);

  // Açık adisyonlar (adım 0): liste boşsa adım atlanır; açılışta doluysa liste boşalınca "Devam" açılır
  const checks = useQuery({
    queryKey: [...OPEN_CHECKS_KEY, day?.id ?? ''],
    queryFn: () => get<OpenChecksDTO>('/cash/open-orders'),
    enabled: open && !!day && !result,
    refetchInterval: 30_000,
  });
  const openCount = checks.data?.orders.length ?? 0;
  const hadChecks = useRef(false);
  if (openCount > 0) hadChecks.current = true;
  // Pencere her açılışta yeniden bakar: önceki açılışta görülen liste bu açılışın adımını tutmasın
  useEffect(() => {
    if (!open) hadChecks.current = false;
  }, [open]);
  useEffect(() => {
    if (!open || result || d.step !== 0 || !checks.data || checks.isFetching) return;
    if (!checks.data.orders.length && !hadChecks.current) set({ step: 1 });
  }, [open, result, d.step, checks.data, checks.isFetching]);

  const total = kurusOf(d.totalText);
  const counted = d.counted && d.totalText !== '';
  const opening = day?.openingCash ?? 0;
  // Devir: son yazılan alan esas, öteki sayılandan hesaplanır
  const keepTyped = d.keepText == null ? suggestedKeep(total, opening) : kurusOf(d.keepText);
  const handTyped = kurusOf(d.handoverText);
  const keep = d.lastEdited === 'handover' ? keepFromHandover(total, handTyped) : keepTyped;
  const handover = d.lastEdited === 'handover' ? Math.min(handTyped, total) : handoverFromKeep(total, keepTyped);
  const split = splitError(total, d.lastEdited === 'keep' ? keepTyped : 0, d.lastEdited === 'handover' ? handTyped : 0);
  const toName = recipientLabel(d.recipient, d.recipientText, users);
  // Rakam gören: beklenen nakit (teslimden önce) ve canlı fark
  const expected = summary?.expectedCash ?? null;
  // Farkın olası nedeni (sahibin isteği, 7 Ara 2026): yalnız fark görene (kör sayımda summary yok), sayım yazılınca
  // Pavo banka gün sonunu kendisi alırken kart satırı gizli (CashCount.tsx `pavoAuto`): taslakta kalan kart tutarı kıyaslanmaz
  const okc = boot.integrations.okc;
  const kartGizli = okc.provider === 'pavo' && okc.autoEod !== false ? new Set(boot.paymentMethods.filter((m) => m.zField === 'card').map((m) => m.id)) : undefined;
  const ipuclari = farkIpuclari(expected != null && d.totalText !== '' ? total - expected : null, summary, boot.paymentMethods, d.count.methodCounts, kartGizli);

  const go = (step: DayCloseStep) => {
    setError(null);
    set({ step });
  };
  // Sayım ya da devir değişince sunucunun sorduğu neden düşer: farkı yeniden sunucu söyler (ekran tahmin etmez)
  const edited = () => {
    setError(null);
    setReasonAsked(null);
  };

  const typeTotal = (key: string) => {
    edited();
    // Tuş takımıyla yazılan toplam banknot dökümünün yerine geçer
    set({ totalText: applyNumpadKey(d.totalText, key, { decimal: true, maxLength: 9 }), count: { ...d.count, banknotes: {}, touched: true }, counted: true });
  };
  const setNote = (den: number, n: number) => {
    edited();
    const next = withBanknote(d.count.banknotes, den, n);
    set({ count: { ...d.count, ...next, touched: true }, totalText: typedOf(next.countedCash), counted: true });
  };

  const toSplit = () => {
    if (d.totalText === '') {
      setError('Çekmecedeki nakdi yazın; çekmece boşsa 0 yazın');
      return;
    }
    // İlk girişte kalan öneriyle dolar (sabahki açılış; yalnız öneri), sonra yazılan korunur, öteki yeni sayımdan
    if (d.keepText == null) set({ keepText: tlCompact(suggestedKeep(total, opening)), lastEdited: 'keep' });
    set({ counted: true });
    go(2);
  };
  const skipCount = () => {
    set({ counted: false });
    go(3);
  };
  const toReview = () => {
    if (split) {
      setError(split);
      return;
    }
    if (handover > 0 && recipientMissing(d.recipient, d.recipientText)) {
      setError(d.recipient?.kind === 'other' ? 'Teslim alanın adını yazın' : 'Teslimi kime verdiğinizi seçin');
      if (d.recipient?.kind === 'other') recipientRef.current?.focus();
      return;
    }
    go(3);
  };
  const pickKeep = (k: number) => {
    edited();
    set({ keepText: tlCompact(Math.max(0, Math.min(k, total))), handoverText: '', lastEdited: 'keep' });
  };

  const close = async () => {
    if (busy || !day) return;
    if (reasonAsked && !d.note.trim()) {
      noteRef.current?.focus();
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const body = closeFlowBody({
        total: counted ? total : null,
        keep,
        count: d.count,
        banknotes,
        recipient: handover > 0 && counted ? recipientBodyOf(d.recipient, d.recipientText) : null,
        note: d.note,
      });
      const res = await withApproval((pin) =>
        post<{ day: BusinessDayDTO; summary: ZSummary | null; lafmaliyet: Record<string, unknown> | null; blind?: boolean }>('/cash/day/close', { ...body, approverPin: pin ?? null }),
      );
      if (res === null) return;
      // Teslim sunucuda kapanışla aynı işlemde yazıldı; sonuç ekranı ve teslim fişi bu kayıttan
      const given = body.handover ? { amount: body.handover.amount, to: toName ?? '' } : null;
      onResult({
        day: res.day,
        summary: res.summary,
        lafmaliyet: res.lafmaliyet,
        counted: counted ? total : null,
        keep: body.countedCash,
        handover: given,
        by: me?.name ?? '',
      });
      resetDayCloseDraft(day.id, me?.id ?? null);
      setReasonAsked(null);
    } catch (e) {
      if (e instanceof ApiError && e.code === 'open_orders') {
        // Bu arada açılan ya da elle kapatılacak adisyon: liste yenilenir, akış başa döner
        hadChecks.current = true;
        void qc.invalidateQueries({ queryKey: OPEN_CHECKS_KEY });
        toast.warn('Açık adisyon var; önce onları kapatın');
        go(0);
      } else if (e instanceof ApiError && e.code === 'close_reason_required') {
        setReasonAsked(errorMessage(e));
        requestAnimationFrame(() => noteRef.current?.focus());
      } else if (e instanceof ApiError && e.code === 'recipient_required') {
        go(2);
        setError(errorMessage(e));
      } else toast.err(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  // ——— Adım 4: sonuç
  if (result) {
    const r = result;
    const sees = !!r.summary;
    // Pavo ve fiş yazıcılı kasada Z, banka gün sonu kâğıdıyla kendiliğinden basılır: ikinci Z çıkmasın
    const zWithBank = bankEodSlipHere({ printer: !!boot.integrations.receiptPrinter, kasaScreen: isKasaHost(window.location.hostname), provider: boot.integrations.okc.provider });
    const at = r.day.closedAt ?? Date.now();
    return (
      <Modal
        open={open}
        onClose={onDone}
        size="xl"
        title={`Gün kapandı · Z ${r.day.zNo} · ${fmtTime(at)}`}
        subtitle={sees ? 'Özet üstte, ayrıntılı Z raporu altında' : 'Gün sonu kaydedildi'}
        footer={
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <KapanisGuncellemesi since={at} />
            <Button variant="primary" onClick={onDone}>
              Bitti
            </Button>
          </div>
        }
      >
        <div className="space-y-4 p-5">
          <DayCloseDone summary={r.summary} closedAt={r.day.closedAt} lafmaliyet={boot.integrations.lafmaliyetPush && !r.day.trainingDay} counted={r.counted} keep={r.keep} handover={r.handover} />
          {device === 'token' && <BekoNotice panel={ladminPush} kart={fotoKartiAcik(boot, r.day)} />}
          {/* Yazarkasa fişinin fotoğrafı (GF1): isteğe bağlı, gün kapandıktan sonra; "Bitti" her zaman kapatır */}
          <DayClosePhotoSlot day={r.day} device={device} />
          <div className="flex flex-wrap items-center gap-2">
            {r.handover && (
              <Button
                icon={<Printer className="size-4" />}
                onClick={() =>
                  void printNow(<TeslimReceipt boot={boot} date={r.day.date} zNo={r.day.zNo} closedAt={r.day.closedAt} by={r.by} to={r.handover!.to} amount={r.handover!.amount} keep={r.keep} trainingDay={r.day.trainingDay} />).catch((e) =>
                    toast.err(errorMessage(e)),
                  )
                }
              >
                Teslim fişini yazdır
              </Button>
            )}
            {sees &&
              (zWithBank ? (
                <p className="text-pretty text-sm text-muted">Z fişi banka gün sonu kâğıdıyla basılacak</p>
              ) : (
                <Button icon={<Printer className="size-4" />} onClick={() => void printNow(<ZReceipt boot={boot} date={r.day.date} zNo={r.day.zNo} s={r.summary!} closedAt={r.day.closedAt} trainingDay={r.day.trainingDay} />).catch((e) => toast.err(errorMessage(e)))}>
                  Z fişini yazdır
                </Button>
              ))}
          </div>
          {sees && (
            // Ayrıntılı Z raporu katlı: özet tek ekranda kalsın
            <details className="rounded-[var(--r-card)] bg-surface-2 px-4">
              <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold text-ink">Ayrıntılı Z raporu</summary>
              <div className="pb-4">
                <ZView day={r.day} summary={r.summary!} lafmaliyet={r.lafmaliyet ?? {}} />
              </div>
            </details>
          )}
        </div>
      </Modal>
    );
  }

  if (!day) return null;
  const step = d.step;
  const moveLine = movesLine(movements);

  const footer =
    step === 0 ? (
      <div className="grid grid-cols-2 gap-2 sm:flex sm:justify-end">
        <Button onClick={onClose}>Vazgeç</Button>
        <Button variant="primary" disabled={openCount > 0 && !checks.isError} onClick={() => go(1)}>
          Devam
        </Button>
      </div>
    ) : step === 1 ? (
      <div className="grid grid-cols-2 gap-2 sm:flex sm:justify-end">
        <Button onClick={onClose}>Vazgeç</Button>
        <Button variant="primary" onClick={toSplit}>
          Devam
        </Button>
      </div>
    ) : step === 2 ? (
      <div className="grid grid-cols-2 gap-2 sm:flex sm:justify-end">
        <Button onClick={() => go(1)}>Geri</Button>
        <Button variant="primary" onClick={toReview}>
          Devam
        </Button>
      </div>
    ) : (
      <div className="grid grid-cols-2 gap-2 sm:flex sm:justify-end">
        <Button onClick={() => go(counted ? 2 : 1)}>Geri</Button>
        <Button variant="primary" icon={<Lock className="size-4" />} loading={busy} onClick={() => void close()}>
          {counted ? 'Günü kapat' : 'Sayımsız kapat'}
        </Button>
      </div>
    );

  return (
    <Modal open={open} onClose={onClose} size="lg" title={`Gün sonu · Z ${day.zNo}`} subtitle="Kasayı say, devredecek nakdi seç, günü kapat" footer={footer}>
      <div className="space-y-4 p-5">
        {step > 0 && <StepBar step={step} />}

        {step === 0 && (
          <>
            <OpenChecks dayId={day.id} />
            {openCount > 0 && <p className="text-pretty text-sm text-muted">Önce açık adisyonları kapatın: ödemesini alın ya da Hepsini kapat</p>}
          </>
        )}

        {step === 1 && (
          <>
            <StepHead title="Kasayı say" sub="Çekmecedeki bütün nakdi sayın, toplamı yazın" />
            <div>
              <output
                aria-label="Çekmecedeki nakit"
                aria-live="polite"
                aria-invalid={!!error || undefined}
                className={cn('tabular font-headline block rounded-2xl border bg-surface-2 px-4 py-3 text-right text-4xl font-semibold', error ? 'border-[var(--admin-danger)]' : 'border-line-strong')}
              >
                <TypedAmount text={d.totalText} />
              </output>
              {error && (
                <p role="alert" className="mt-1.5 text-[13px] text-danger-ink">
                  {error}
                </p>
              )}
            </div>
            {summary && d.totalText !== '' && <LiveDiff expected={summary.expectedCash} counted={total} />}
            {!counter && <Numpad size="md" decimal keyboard onEnter={toSplit} onKey={typeTotal} />}
            <div className="flex flex-wrap gap-2">
              {banknotes && (
                <Button icon={<Coins className="size-4" />} onClick={() => setCounter((v) => !v)}>
                  {counter ? 'Tuş takımına dön' : 'Banknot banknot say'}
                </Button>
              )}
              <Button variant="ghost" onClick={skipCount}>
                Şimdi sayamıyorum
              </Button>
            </div>
            {banknotes && counter && <BanknoteRows banknotes={d.count.banknotes} onSet={setNote} />}
            {/* Tuş takımının altında: ipucu belirip kaybolunca tuşlar kaymasın; hemen altında "Harcama ekle" / "Teslim ekle" */}
            <FarkIpuclari ipuclari={ipuclari} />
            <MovesBlock movements={movements} onAdd={onAdd} className="bg-surface-2" />
            <SlipCounts
              title={yemekKarti ? 'Kart ve yemek kartı' : boot.paymentMethods.some((m) => m.kind === 'mobil') ? 'Kart ve mobil para' : 'Kart'}
              autoEod={boot.integrations.okc.autoEod ?? null}
              summary={summary}
              value={d.count}
              onChange={(count) => set({ count })}
            />
          </>
        )}

        {step === 2 && (
          <>
            <StepHead title="Devredecek nakit" sub="Yarın açılışta kasada kalacak tutar; kalanı teslim edilir" />
            <p className="tabular text-sm text-ink-2">
              Sayılan <span className="font-semibold text-ink">{tl(total)}</span>
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Kasada kalan (yarına devreden)">
                <Input
                  inputMode="decimal"
                  value={d.lastEdited === 'keep' ? (d.keepText ?? '') : tlCompact(keep)}
                  onChange={(e) => {
                    edited();
                    set({ keepText: e.target.value, lastEdited: 'keep' });
                  }}
                  className="tabular text-right text-lg font-semibold"
                />
              </Field>
              <Field label="Teslim edilen nakit">
                <Input
                  inputMode="decimal"
                  value={d.lastEdited === 'handover' ? d.handoverText : tlCompact(handover)}
                  onChange={(e) => {
                    edited();
                    set({ handoverText: e.target.value, lastEdited: 'handover' });
                  }}
                  className="tabular text-right text-lg font-semibold"
                />
              </Field>
            </div>
            <div className="flex flex-wrap gap-2">
              {opening > 0 && (
                <Chip on={!split && keep === Math.min(opening, total)} tone="ink" className="pointer-fine:min-h-11" onClick={() => pickKeep(opening)}>
                  Sabahki kadar ({tl(Math.min(opening, total))})
                </Chip>
              )}
              <Chip on={!split && handover === 0} tone="ink" className="pointer-fine:min-h-11" onClick={() => pickKeep(total)}>
                Teslim yok, hepsi kalsın
              </Chip>
              <Chip on={!split && total > 0 && keep === 0} tone="ink" className="pointer-fine:min-h-11" onClick={() => pickKeep(0)}>
                Hepsini teslim et
              </Chip>
            </div>
            {handover > 0 && (
              <RecipientPicker
                ref={recipientRef}
                id="gun-sonu-kime"
                users={users}
                value={d.recipient}
                text={d.recipientText}
                onPick={(p) => {
                  setError(null);
                  set({ recipient: p });
                  if (p.kind === 'other') requestAnimationFrame(() => recipientRef.current?.focus());
                }}
                onText={(text) => {
                  setError(null);
                  set({ recipientText: text });
                }}
              />
            )}
            {error && (
              <p role="alert" className="text-[13px] text-danger-ink">
                {error}
              </p>
            )}
          </>
        )}

        {step === 3 && (
          <>
            <StepHead title={`Günü kapat · Z ${day.zNo}`} sub="Özeti okuyun; doğruysa günü kapatın" />
            <dl className="divide-y divide-[var(--admin-divider)] rounded-[var(--r-card)] bg-surface-2 px-4">
              {counted ? (
                <>
                  <Line label="Sayılan" value={tl(total)} />
                  <Line label="Teslim edilen nakit" value={handover > 0 ? tl(handover) : 'Yok'} note={handover > 0 && toName ? `Kime: ${toName}` : undefined} />
                  <Line label="Kasada kalan (yarın açılış)" value={tl(keep)} strong />
                  {expected != null && (
                    <>
                      <Line label="Beklenen (teslimden sonra)" value={tl(expected - handover)} />
                      <Line label="Fark" value={signedTL(keep - (expected - handover))} note={diffHint(keep - (expected - handover))} />
                    </>
                  )}
                </>
              ) : (
                <Line label="Sayılan" value="Sayılmadı" />
              )}
            </dl>
            {/* Neden istendiyse aşağıdaki "Yeniden say" aynı işi yapar: iki düğme olmasın */}
            {counted && (
              <FarkIpuclari
                ipuclari={ipuclari}
                geri={
                  reasonAsked
                    ? undefined
                    : () => {
                        edited();
                        go(1);
                      }
                }
              />
            )}
            {moveLine && <p className="text-pretty text-sm text-ink-2">Bugünkü hareketler: {moveLine}</p>}
            {/* İşlem kodları (KP-18): kapatmadan önce M-Pesa ekstresi ve kart cihazının raporuyla karşılaştırılır; yalnız profili
                varsayılan olmayan kasada ve rakamları görene (Türkiye'de bölüm de istek de yok) */}
            <IslemKodlari dayId={day.id} date={day.date} />
            {!counted && (
              <Notice tone="warn" title="Sayım girilmeden kapanacak">
                Yarın açılışta karşılaştırma olmaz. Sayımı yönetici sonra girer
              </Notice>
            )}
            {device === 'token' && <BekoNotice panel={ladminPush} />}
            {device === 'pavo' && boot.integrations.okc.autoEod === true && <p className="text-pretty text-sm text-muted">Banka gün sonunu Pavo alacak</p>}
            {device === 'pavo' && boot.integrations.okc.autoEod === false && (
              <p className="text-pretty text-sm text-muted">
                {PAVO_MANUAL_TEXT}
                {boot.integrations.okc.autoEodReason ? ` (${boot.integrations.okc.autoEodReason})` : ''}
              </p>
            )}
            <Field label={reasonAsked ? 'Farkın nedeni' : 'Not'} hint={reasonAsked ? 'zorunlu' : 'isteğe bağlı'} error={reasonAsked && !d.note.trim() ? reasonAsked : null}>
              <Input ref={noteRef} value={d.note} maxLength={500} onChange={(e) => set({ note: e.target.value })} placeholder="Ör. kart slipinde 1 işlem eksik" />
            </Field>
            {reasonAsked && (
              <Button
                icon={<RotateCcw className="size-4" />}
                onClick={() => {
                  edited();
                  go(1);
                }}
              >
                Yeniden say
              </Button>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}

/** Adım çubuğu: 1 Kasayı say · 2 Devredecek nakit · 3 Günü kapat (dokunulmaz; geri gitmek "Geri" ile) */
function StepBar({ step }: { step: DayCloseStep }) {
  return (
    <ol aria-label="Gün sonu adımları" className="grid grid-cols-3 gap-2">
      {STEPS.map((s) => {
        const on = s.step === step;
        const done = s.step < step;
        return (
          <li key={s.step} aria-current={on ? 'step' : undefined} className={cn('min-w-0 border-t-2 pt-1.5 text-xs', on ? 'border-[var(--admin-ink-fill)] font-semibold text-ink' : done ? 'border-[var(--admin-border-strong)] text-ink-2' : 'border-[var(--admin-divider)] text-muted')}>
            <span className="tabular">{s.step}</span> <span className="[overflow-wrap:anywhere]">{s.label}</span>
          </li>
        );
      })}
    </ol>
  );
}

function StepHead({ title, sub }: { title: string; sub: string }) {
  return (
    <div>
      <h3 className="text-lg font-semibold tracking-[-0.01em] text-ink">{title}</h3>
      <p className="text-pretty text-sm text-muted">{sub}</p>
    </div>
  );
}

/** Rakam görene: beklenen nakit ve fark, sayım yazıldıkça (kör kasada yok) */
function LiveDiff({ expected, counted }: { expected: number; counted: number }) {
  const diff = counted - expected;
  return (
    <div className="grid grid-cols-2 gap-2 text-sm">
      <div className="min-w-0 rounded-xl border border-line px-3 py-2">
        <div className="text-xs text-muted">Beklenen nakit</div>
        <div className="tabular font-semibold">{tl(expected)}</div>
      </div>
      <div className={cn('min-w-0 rounded-xl border px-3 py-2', diff === 0 ? 'border-success-line bg-success-soft' : 'border-warning-line bg-warning-soft')}>
        <div className="text-xs text-muted">Fark</div>
        <div className="tabular font-semibold">{signedTL(diff)}</div>
        <div className="text-xs text-muted">{diffHint(diff)}</div>
      </div>
    </div>
  );
}

/** Farkın olası nedeni ve düzeltme yolu (src/lib/cashCount.ts `farkIpuclari`); özet adımında sayıma dönüş düğmesiyle */
function FarkIpuclari({ ipuclari, geri }: { ipuclari: FarkIpucu[]; geri?: () => void }) {
  const yemekKarti = useKapi('yemekKarti');
  if (!ipuclari.length) return null;
  return (
    <Notice
      tone="info"
      role="status"
      title="Farkın olası nedeni"
      action={
        geri && (
          <Button size="sm" icon={<RotateCcw className="size-4" />} onClick={geri}>
            Sayıma dön
          </Button>
        )
      }
    >
      <ul className="mt-1 space-y-1.5">
        {ipuclari.map((i) => (
          <li key={i.kind + ('methodId' in i ? i.methodId : '')} className="text-pretty">
            {farkIpucuMetni(i, yemekKarti)}
          </li>
        ))}
      </ul>
    </Notice>
  );
}

const ODEME_TURU_YOLU =
  'Kapanan adisyonlarda bu tutardaki ödemenin türüne bakın; yanlışsa yetkiliyle düzeltin: adisyonu Yeniden aç (Ödeme türü yanlış girildi), Alınan ödemeler\'den ödemeyi iptal edip doğru türle yeniden alın';

function farkIpucuMetni(i: FarkIpucu, yemekKarti: boolean): string {
  switch (i.kind) {
    case 'kart-bahsis':
      return `${yemekKarti ? 'Kart ve yemek kartıyla' : 'Kartla'} alınan bahşiş ${tl(i.amount)}, eksikle aynı. Bahşiş çekmeceden nakit verildiyse kasadan çıkan olarak girin ("Teslim ekle", Kime: Başka, bahşiş)`;
    case 'nakit-bahsis':
      return `Nakit bahşiş ${tl(i.amount)}, eksikle aynı. Bahşiş çekmeceden alındıysa kasadan çıkan olarak girin ("Teslim ekle", Kime: Başka, bahşiş)`;
    case 'nakit-kart':
      return `${i.method} toplamı ${tl(i.amount)} fazla, nakit o kadar eksik: bir ödeme Nakit girilmiş ama ${i.method} ile alınmış olabilir. ${ODEME_TURU_YOLU}`;
    case 'kart-nakit':
      return `${i.method} toplamı ${tl(i.amount)} eksik, nakit o kadar fazla: bir ödeme ${i.method} girilmiş ama nakit alınmış olabilir. ${ODEME_TURU_YOLU}`;
  }
}

const diffHint = (diff: number) => (diff > 0 ? 'Kasada fazla' : diff < 0 ? 'Kasada eksik' : 'Kasa tuttu');

function Line({ label, value, note, strong }: { label: string; value: string; note?: string; strong?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-2.5 text-sm">
      <dt className="min-w-0 text-ink-2">
        {label}
        {note && <span className="block text-xs text-muted">{note}</span>}
      </dt>
      <dd className={cn('tabular shrink-0 text-right', strong ? 'text-base font-semibold text-ink' : 'font-medium text-ink')}>{value}</dd>
    </div>
  );
}

/** Tuzla (Token kablolu Beko): mali Z hatırlatması; panel bağlıysa fotoğrafın yeri (AsilPOS cihaza Z komutu göndermez) */
function BekoNotice({ panel, kart }: { panel: boolean; kart?: boolean }) {
  return (
    <Notice tone="warn" role="note" title={bekoNoticeTitle({ panel, kart })}>
      Yazarkasanın mali Z raporu AsilPOS’tan alınmaz; gün sonunda cihazdan alınır
    </Notice>
  );
}

/** "2 harcama ₺180,00 · 1 teslim ₺2.000,00 (Ahmet)": günün hareketleri tek satırda; hareket yoksa boş */
export function movesLine(movements: Pick<Movement, 'kind' | 'amount' | 'recipientName' | 'payment'>[]): string {
  // Şirket kartıyla ödenen harcama kasadan çıkmaz: nakit harcamadan ayrı yazılır
  const part = (kind: Movement['kind'], label: string, card = false) => {
    const rows = movements.filter((m) => m.kind === kind && isCompanyCardMove(m) === card);
    if (!rows.length) return null;
    const names = kind === 'teslim' ? [...new Set(rows.map((m) => m.recipientName).filter(Boolean))] : [];
    return `${rows.length} ${label} ${tl(rows.reduce((a, m) => a + m.amount, 0))}${names.length ? ` (${names.join(', ')})` : ''}`;
  };
  return [part('harcama', 'harcama'), part('harcama', 'şirket kartı harcaması', true), part('teslim', 'teslim'), part('giris', 'giriş')].filter(Boolean).join(' · ');
}
