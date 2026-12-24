import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Ban, Check, ChevronRight, HandCoins, Receipt, Trash2 } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { cevir, cevirisiVar, type Dil, type DilAnahtari, VARSAYILAN_DIL } from '@shared/dil';
import { ORDER_TYPE_LABEL } from '@shared/labels';
import { tl } from '@shared/money';
import { fmtAgo } from '@shared/time';
import type { BulkCloseMode, BulkCloseResultDTO, OpenCheckDTO, OpenChecksDTO } from '@shared/types';
import { NedenGirdisi } from '@/components/NedenGirdisi';
import { Button } from '@/components/ui/Button';
import { Chip, Label } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { Notice, Skeleton } from '@/components/ui/misc';
import { errorMessage, get, hataCevirisi, post } from '@/lib/api';
import { withApproval } from '@/lib/approval';
import { useCart } from '@/lib/cart';
import { gunSonunuTutan } from '@/lib/acik-satis';
import { useCan } from '@/lib/auth';
import { useBoot } from '@/lib/boot';
import { cn } from '@/lib/cn';
import { markDayCloseResume } from '@/lib/dayCloseDraft';
import { type Ceviri, useDilDegeri } from '@/lib/dil';
import { hazirAd } from '@/lib/kafe-dil';
import { satisAnahtari, useSatisT } from '@/lib/magaza-dili';
import { useEk } from '@/lib/profilKapisi';
import { joinMeta } from '@/lib/text';
import { toast } from '@/lib/toast';
import { OdenmezModal } from '../order/OdenmezModal';

/** Açık adisyon listesinin sorgusu: `orders` konusundaki her canlı olayla yenilenir (ödeme, iptal, yeni kalem) */
export const OPEN_CHECKS_KEY = ['orders', 'gun-sonu'] as const;
/** Bölümün kimliği: gün sonu açık adisyon yüzünden reddedilince pencere buraya kayar */
export const OPEN_CHECKS_ID = 'gun-sonu-acik-adisyonlar';

// Toplu kapatmanın iki yolunun adı ve açıklaması sözlükte: `acikSatis.mod.<biçim>`, `acikSatis.ipucu.<biçim>`
const MODE_ICON: Record<BulkCloseMode, typeof Ban> = { iptal: Ban, odenmez: HandCoins };
const MODE_PERMISSION = { iptal: 'siparis.iptal', odenmez: 'siparis.odenmez' } as const;

/**
 * Listede adisyonun adı. Türkçede sunucunun yazdığı ad olduğu gibi ("Masa 3", "Tezgâh", "Paket · Ayşe"). Öbür dillerde
 * sunucunun Türkçe tür adı (server/services/acik-adisyon.ts `labelOf`: ORDER_TYPE_LABEL, numaratörde "Masa 12") dilin
 * karşılığına döner; mağazanın tezgâh satışı "Satış" (KP-15a'nın adı). Masa adı, platform ve müşteri adı veridir
 */
export function acikSatisEtiketi(o: Pick<OpenCheckDTO, 'label' | 'type'>, dil: Dil, magaza: boolean): string {
  if (dil === VARSAYILAN_DIL) return o.label;
  const tur = ORDER_TYPE_LABEL[o.type];
  const ad = magaza && o.type === 'tezgah' ? cevir(dil, 'acikSatis.satis') : cevir(dil, `acikSatis.tur.${o.type}`);
  if (o.label === tur) return ad;
  if (o.label.startsWith(`${tur} · `)) return `${ad} · ${o.label.slice(tur.length + 3)}`;
  const masa = /^Masa (.+)$/.exec(o.label);
  return masa ? cevir(dil, 'acikSatis.masaNo', { no: masa[1] }) : o.label;
}

/**
 * Toplu kapatmaya girmeyenin nedeni: Türkçede sunucunun metni (adıyla, platformuyla); öbür dillerde nedenin kodundan
 * (`acikSatis.elle.<kod>`), kodun karşılığı yoksa sunucunun metni
 */
export function elleNedeni(m: { code: string; reason: string }, dil: Dil): string {
  const anahtar = `acikSatis.elle.${m.code}`;
  return dil !== VARSAYILAN_DIL && cevirisiVar(dil, anahtar) ? cevir(dil, anahtar) : m.reason;
}

/** Toplu kapatmada kapanmayanın nedenlerinden kodu sözlükteki iletinin adıyla aynı olmayanlar */
const ATLAMA_ILETISI: Record<string, DilAnahtari> = { changed: 'hata.adisyon.buAradaDegisti', order_closed: 'hata.adisyon.buAradaKapandi' };

/**
 * Toplu kapatmada kapanmayan adisyonun nedeni: Türkçede sunucunun metni (mağazada kodun iletisi mağazanın sözüyle
 * değişiyorsa o); öbür dillerde kodun iletisi (mağazada mağazanın sözüyle), hatanın çevirisi, `acikSatis.elle.<kod>` ve en
 * sonda sunucunun metni
 */
export function atlamaNedeni(s: { code: string; reason: string }, dil: Dil, magaza: boolean): string {
  const kafede = Object.hasOwn(ATLAMA_ILETISI, s.code) ? ATLAMA_ILETISI[s.code]! : null;
  const ileti = kafede && satisAnahtari(kafede, magaza);
  if (dil === VARSAYILAN_DIL) return ileti && ileti !== kafede ? cevir(dil, ileti) : s.reason;
  if (ileti) return cevir(dil, ileti);
  return hataCevirisi(s.code, undefined, undefined, dil) ?? elleNedeni(s, dil);
}

/** "Masa 3 (#4)": aynı adlı iki tezgâh adisyonu numarasıyla ayrılır */
const nameOf = (o: Pick<OpenCheckDTO, 'label' | 'no' | 'type'>, dil: Dil, magaza: boolean) => cevir(dil, 'acikSatis.ad', { ad: acikSatisEtiketi(o, dil, magaza), no: o.no });

/**
 * Gün sonunda açık adisyonlar (sahibin isteği, 29 Kasım 2026: "açık adisyon var" diyen gün sonu, "hepsini kapatmak
 * istediğine emin misin" diye sorup kapatabilsin). Gün sonu penceresinin başında: gün sonunu tutan adisyonlar (ad,
 * numara, kalem, ne zamandır açık; rakam görene tutar) ve "Hepsini kapat". Satıra dokununca adisyon açılır; geri
 * dönünce pencere sayım ve notla kaldığı yerden açılır (`dayCloseDraft`).
 *
 * Toplu kapatma tek uçtan (`POST /cash/open-orders/close`) ama her adisyon sunucuda kendi işleminde var olan yolla
 * kapanır: boş olan silinir, ürünlü olan seçilen biçimle (varsayılan iptal; ödenmez kişi ister). Yetkisi olmayana yetkili
 * PIN'i bir kez sorulur. Online ödenmiş, yazarkasada fişi kesilmiş ya da bekleyen, kısmen ödenmiş ve başka cihazda açık
 * olabilecek adisyon "Elle kapatılacaklar"da nedeniyle durur. Kör kasada tutar yok (sunucu da göndermez)
 */
export function OpenChecks({ dayId }: { dayId: string }) {
  const t = useSatisT();
  const dil = useDilDegeri();
  const magaza = useEk('magazaSatis');
  const can = useCan();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const headingId = useId();
  const q = useQuery({ queryKey: [...OPEN_CHECKS_KEY, dayId], queryFn: () => get<OpenChecksDTO>('/cash/open-orders'), refetchInterval: 30_000 });
  const [confirm, setConfirm] = useState<OpenCheckDTO[] | null>(null);
  const [odenmezFor, setOdenmezFor] = useState<OpenCheckDTO[] | null>(null);
  const [result, setResult] = useState<BulkCloseResultDTO | null>(null);
  // Süre ("12 dk açık") pencere açıkken dakikada bir ilerler
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);

  const orders = gunSonunuTutan(q.data?.orders ?? []);
  if (q.isPending) {
    return (
      <div aria-hidden="true" className="rounded-[var(--r-card)] bg-surface-2 px-4 py-3">
        <Skeleton className="h-5 w-40" />
        <Skeleton className="mt-2 h-4 w-64 max-w-full" />
      </div>
    );
  }
  // Liste alınamadı: gün sonu yine sunucuda denetlenir; ekran sessiz kalmaz
  if (q.isError && !q.data) {
    return (
      <Notice
        tone="warn"
        title={t('acikSatis.alinamadi')}
        action={
          <Button size="sm" onClick={() => void q.refetch()}>
            {t('ui.yenidenDene')}
          </Button>
        }
      >
        {errorMessage(q.error)}
      </Notice>
    );
  }
  if (!orders.length && !result?.skipped.length) return null;

  const blind = q.data?.blind ?? true;
  const bulk = orders.filter((o) => !o.manual);
  const manual = orders.filter((o) => o.manual);
  const opens = can('siparis.al') || can('odeme.al');
  const mayClose = can('siparis.al');
  const openOrder = (id: string) => {
    markDayCloseResume();
    navigate(`/adisyon/${id}`, { state: { from: 'gunsonu' } });
  };

  const run = async (targets: OpenCheckDTO[], mode: BulkCloseMode, reason: string, person?: { kind: 'user' | 'customer'; id: string }) => {
    try {
      const res = await withApproval((pin) =>
        post<BulkCloseResultDTO>('/cash/open-orders/close', { mode, reason, person: person ?? null, orders: targets.map((o) => ({ id: o.id, updatedAt: o.updatedAt })), approverPin: pin }),
      );
      if (res === null) return false;
      setResult(res);
      // Kapanan adisyonun bu cihazda gönderilmemiş satırları kalmasın (adisyon ekranının iptali gibi)
      for (const c of res.closed) useCart.getState().clear(c.id);
      const done = res.closed.length + res.alreadyClosed;
      if (res.skipped.length) toast.warn(t('acikSatis.kismen', { kapanan: done, kalan: res.skipped.length }));
      else toast.ok(done === 1 ? t('acikSatis.birKapandi') : t('acikSatis.kapandi', { sayi: done }));
      return true;
    } catch (e) {
      toast.err(errorMessage(e));
      return false;
    } finally {
      // Kapananlar kapalı kalır: hata da olsa liste, X raporu ve masalar yenilenir
      void qc.invalidateQueries({ queryKey: OPEN_CHECKS_KEY });
      void qc.invalidateQueries({ queryKey: ['cash'] });
      void qc.invalidateQueries({ queryKey: ['floor'] });
    }
  };

  return (
    <section id={OPEN_CHECKS_ID} tabIndex={-1} aria-labelledby={headingId} className="scroll-mt-4 rounded-[var(--r-card)] bg-surface-2 px-4 py-3 focus-visible:outline-offset-2">
      <div className="flex flex-wrap items-start gap-x-3 gap-y-2">
        <span aria-hidden="true" className="mt-0.5 grid size-9 shrink-0 place-items-center rounded-[var(--r-tile)] bg-[var(--admin-warning-soft)] text-[var(--admin-warning)]">
          <Receipt className="size-4.5" />
        </span>
        <div className="min-w-0 flex-[1_1_12rem]">
          <h3 id={headingId} className="text-sm font-semibold text-ink">
            {orders.length ? t('acikSatis.baslik', { sayi: orders.length }) : t('acikSatis.kalmadi')}
          </h3>
          <p className="text-pretty text-xs leading-5 text-muted">{!orders.length ? t('acikSatis.kalmadiMetin') : bulk.length ? t('acikSatis.metin') : t('acikSatis.metinElle')}
          </p>
        </div>
        {bulk.length > 0 && mayClose && (
          // Pencerenin tek ana eylemi "Günü kapat"; toplu kapatma bölümün kendi düğmesi (ikincil, onay ister)
          <Button size="sm" className="max-sm:w-full" onClick={() => setConfirm(bulk)}>
            {t('acikSatis.hepsiniKapat')}
            {bulk.length !== orders.length ? ` (${bulk.length})` : ''}
          </Button>
        )}
      </div>
      {bulk.length > 0 && !mayClose && <p className="mt-2 text-xs text-muted">{t('acikSatis.yetkiYok')}</p>}

      {result && result.skipped.length > 0 && (
        <Notice tone="warn" role="alert" className="mt-3" title={t('acikSatis.kapanmadi', { sayi: result.skipped.length })}>
          <ul className="space-y-0.5">
            {result.skipped.map((s) => (
              <li key={s.id} className="text-pretty">
                <span className="font-medium text-ink">{nameOf({ ...s, type: orders.find((o) => o.id === s.id)?.type ?? 'tezgah' }, dil, magaza)}</span>
                {`: ${atlamaNedeni(s, dil, magaza)}`}
              </li>
            ))}
          </ul>
          {result.closed.length > 0 && <p className="mt-1">{t('acikSatis.kapananlarKalir', { sayi: result.closed.length })}</p>}
        </Notice>
      )}

      {bulk.length > 0 && <CheckList orders={bulk} blind={blind} now={now} onOpen={opens ? openOrder : undefined} className="mt-3" />}
      {manual.length > 0 && (
        <div className="mt-3">
          <h4 className="px-1 pb-1.5 text-xs font-semibold text-ink-2">{t('acikSatis.elleBaslik', { sayi: manual.length })}</h4>
          <CheckList orders={manual} blind={blind} now={now} onOpen={opens ? openOrder : undefined} />
        </div>
      )}

      <BulkConfirm
        targets={confirm}
        blind={blind}
        manualCount={manual.length}
        onClose={() => setConfirm(null)}
        dil={dil}
        magaza={magaza}
        onIptal={async (reason) => {
          if (!confirm) return;
          if (await run(confirm, 'iptal', reason)) setConfirm(null);
        }}
        onOdenmez={() => {
          setOdenmezFor(confirm);
          setConfirm(null);
        }}
      />
      <OdenmezModal
        open={!!odenmezFor}
        title={t('acikSatis.odenmez.baslik')}
        subtitle={odenmezFor ? odenmezSubtitle(odenmezFor, blind, t) : undefined}
        confirmLabel={() => t('acikSatis.kapatSayi', { sayi: odenmezFor?.length ?? 0 })}
        onClose={() => setOdenmezFor(null)}
        onConfirm={async ({ person, reason }) => {
          if (!odenmezFor) return;
          if (await run(odenmezFor, 'odenmez', reason, person)) setOdenmezFor(null);
        }}
      />
    </section>
  );
}

/**
 * Ödenmez penceresinin alt satırı. Türkçesi ödeme ekranının ödenmez satırıyla aynı (shared/comp.ts `compCloseSubtitle`;
 * tests/gun-sonu-dil.test.ts denetler)
 */
export function odenmezSubtitle(targets: OpenCheckDTO[], blind: boolean, t: Ceviri): string {
  const items = targets.filter((o) => !o.empty);
  const empty = targets.length - items.length;
  const total = items.reduce((a, o) => a + (o.total ?? 0), 0);
  const head = blind ? t('acikSatis.odenmez.kor', { sayi: items.length }) : t('acikSatis.odenmez.tutarli', { sayi: items.length, tutar: tl(total) });
  return empty ? `${head}. ${t('acikSatis.bosSilinir', { sayi: empty })}` : head;
}

/**
 * Adisyon satırları: ad ve numara, altında kalem, ne zamandır açık ve garson; toplu kapatmaya girmeyende nedeni. Tutar
 * yalnız rakam görene (kör kasada sunucu göndermez). Dokununca adisyon açılır (yetkisi olana)
 */
function CheckList({ orders, blind, now, onOpen, className }: { orders: OpenCheckDTO[]; blind: boolean; now: number; onOpen?: (id: string) => void; className?: string }) {
  const t = useSatisT();
  const dil = useDilDegeri();
  const magaza = useEk('magazaSatis');
  return (
    <ul className={cn('divide-y divide-[var(--admin-divider)] overflow-hidden rounded-[var(--r-tile)] bg-surface', className)}>
      {orders.map((o) => {
        const body = (
          <>
            <span className="min-w-0 flex-1">
              <span className="flex min-w-0 items-baseline gap-1.5">
                {/* Öbür dillerde ad dar ekranda kısalırsa tamamı başlıkta; Türkçede başlık yok (kafe çizimi aynı) */}
                <span className="truncate font-medium text-ink" title={dil === VARSAYILAN_DIL ? undefined : acikSatisEtiketi(o, dil, magaza)}>
                  {acikSatisEtiketi(o, dil, magaza)}
                </span>
                <span className="tabular shrink-0 text-xs text-muted">#{o.no}</span>
              </span>
              <span className="mt-0.5 block text-xs text-muted">
                {joinMeta([o.empty || o.items === 0 ? t('acikSatis.urunYok') : t('acikSatis.kalem', { sayi: o.items }), t('acikSatis.sureAcik', { sure: fmtAgo(o.openedAt, now, dil) }), o.waiterName])}
              </span>
              {o.manual && <span className="mt-0.5 block text-pretty text-xs text-warning-ink">{elleNedeni(o.manual, dil)}</span>}
            </span>
            {!blind && o.total != null && !o.empty && (
              <span className="tabular shrink-0 text-right text-sm font-semibold text-ink">
                {tl(o.total)}
                {!!o.paid && <span className="block text-xs font-normal text-muted">{t('acikSatis.alinan', { tutar: tl(o.paid) })}</span>}
              </span>
            )}
            {onOpen && <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-muted" />}
          </>
        );
        const row = 'flex min-h-[52px] w-full items-center gap-3 px-3 py-2 text-left text-sm';
        return (
          <li key={o.id}>
            {onOpen ? (
              <button
                type="button"
                onClick={() => onOpen(o.id)}
                aria-label={t('acikSatis.ac', { ad: nameOf(o, dil, magaza) })}
                className={cn(row, 'transition-colors duration-150 hover:bg-hover focus-visible:-outline-offset-2 active:bg-press')}
              >
                {body}
              </button>
            ) : (
              <div className={row}>{body}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/**
 * "Hepsini kapat" onayı: kaç adisyonun nasıl kapanacağı açıkça. Boşlar silinir (neden ve onay istemez); ürünlüler için
 * var olan iki yol: İptal et (varsayılan) ya da Ödenmez yap (kişi ister, sonraki adımda). Yetkisi olmayan seçenek "yetkili
 * onayı ister" der; basınca PIN sorulur. Toplu kapatmaya girmeyenler listede kalır
 */
export function BulkConfirm({
  targets,
  blind,
  manualCount,
  dil,
  magaza,
  onClose,
  onIptal,
  onOdenmez,
}: {
  targets: OpenCheckDTO[] | null;
  blind: boolean;
  manualCount: number;
  dil: Dil;
  magaza: boolean;
  onClose: () => void;
  onIptal: (reason: string) => Promise<void>;
  onOdenmez: () => void;
}) {
  const boot = useBoot();
  const can = useCan();
  const t = useSatisT();
  const [mode, setMode] = useState<BulkCloseMode>('iptal');
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const reasonRef = useRef<HTMLInputElement>(null);
  const groupId = useId();
  const open = !!targets;
  useEffect(() => {
    if (!open) return;
    setMode('iptal');
    setReason('');
    setError(null);
  }, [open]);
  if (!targets) return null;

  const items = targets.filter((o) => !o.empty);
  const empty = targets.length - items.length;
  const total = items.reduce((a, o) => a + (o.total ?? 0), 0);
  const submit = async () => {
    if (busyRef.current) return;
    if (items.length && mode === 'odenmez') {
      onOdenmez();
      return;
    }
    // Ürünlü adisyonun iptal nedeni zorunlu (her adisyonun iptaline ve denetime yazılır)
    if (items.length && !reason.trim()) {
      setError(t('acikSatis.nedenGerekli'));
      reasonRef.current?.focus();
      return;
    }
    busyRef.current = true;
    setBusy(true);
    try {
      await onIptal(reason.trim());
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };
  const names =
    targets
      .slice(0, 6)
      .map((o) => nameOf(o, dil, magaza))
      .join(', ') + (targets.length > 6 ? ` ${t('acikSatis.dahasi', { sayi: targets.length - 6 })}` : '');
  const confirmLabel = items.length && mode === 'odenmez' ? t('acikSatis.kiminAdina') : items.length && !empty ? t('acikSatis.iptalSayi', { sayi: items.length }) : t('acikSatis.kapatSayi', { sayi: targets.length });

  return (
    <Modal
      open
      onClose={onClose}
      persistent={busy}
      size="md"
      title={t('acikSatis.onayBaslik', { sayi: targets.length })}
      subtitle={t('acikSatis.onayAlt')}
      footer={
        <div className="grid grid-cols-2 gap-2">
          <Button onClick={onClose} disabled={busy}>
            {t('kasa.vazgec')}
          </Button>
          <Button variant={items.length && mode === 'iptal' ? 'danger' : 'primary'} wrap loading={busy} onClick={() => void submit()}>
            {confirmLabel}
          </Button>
        </div>
      }
    >
      <div className="space-y-4 px-5 py-4">
        <p className="text-pretty text-sm text-ink-2">{names}</p>
        {empty > 0 && (
          <div className="flex items-start gap-3 rounded-[var(--r-tile)] bg-surface-2 px-3 py-2.5 text-sm">
            <Trash2 aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted" />
            <span className="min-w-0">
              <span className="block font-medium text-ink">{t('acikSatis.bosSilinir', { sayi: empty })}</span>
              <span className="block text-xs text-muted">{t('acikSatis.bosMetin')}</span>
            </span>
          </div>
        )}
        {items.length > 0 && (
          <div role="radiogroup" aria-labelledby={groupId}>
            <Label>
              <span id={groupId}>{t('acikSatis.nasil', { sayi: items.length, tutar: !blind && total > 0 ? ` (${tl(total)})` : '' })}</span>
            </Label>
            <div className="grid gap-2 sm:grid-cols-2">
              {(['iptal', 'odenmez'] as const).map((m) => {
                const on = mode === m;
                const Icon = MODE_ICON[m];
                const approval = !can(MODE_PERMISSION[m]);
                return (
                  <button
                    key={m}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    onClick={() => {
                      setMode(m);
                      setError(null);
                    }}
                    className={cn(
                      'relative flex min-h-16 items-start gap-3 rounded-[var(--r-tile)] border p-3 pr-10 text-left transition-[background-color,border-color,box-shadow]',
                      on ? 'k-picked' : 'border-line bg-surface hover:border-[var(--admin-border-field)] hover:bg-hover',
                    )}
                  >
                    <span aria-hidden="true" className={cn('grid size-9 shrink-0 place-items-center rounded-[var(--r-control)] [&>svg]:size-[18px]', on ? 'bg-[var(--k-well-2)] text-ink' : 'bg-[var(--admin-panel)] text-[var(--admin-text-soft)]')}>
                      <Icon />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-sm font-semibold">
                        {t(`acikSatis.mod.${m}`)}
                        {m === 'iptal' && <span className="ml-1.5 text-xs font-normal text-muted">{t('acikSatis.onerilen')}</span>}
                      </span>
                      <span className="mt-0.5 block text-pretty text-xs leading-4 text-muted">{t(`acikSatis.ipucu.${m}`)}</span>
                      {approval && <span className="mt-1 block text-xs font-medium text-ink-2">{t('acikSatis.pinSorulur')}</span>}
                    </span>
                    <span aria-hidden="true" className={cn('absolute right-3 top-3.5 grid size-5 place-items-center rounded-full border', on ? 'k-picked-dot' : 'border-[var(--admin-border-field)] bg-surface')}>
                      {on && <Check className="size-3.5 stroke-[2.5]" />}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
        {items.length > 0 && mode === 'iptal' && (
          <div>
            <Label hint={t('acikSatis.iptalNedeniIpucu')}>{t('acikSatis.iptalNedeni')}</Label>
            {boot.settings.voidReasons.length > 0 && (
              <div role="group" aria-label={t('acikSatis.hazirNedenler')} className="mb-2 flex flex-wrap gap-1.5">
                {boot.settings.voidReasons.map((r) => (
                  <Chip
                    key={r}
                    tone="ink"
                    on={reason === r}
                    onClick={() => {
                      setReason(r);
                      setError(null);
                    }}
                  >
                    {hazirAd('neden', r)}
                  </Chip>
                ))}
              </div>
            )}
            <NedenGirdisi
              ref={reasonRef}
              value={reason}
              onChange={(neden) => {
                setReason(neden);
                setError(null);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.repeat) void submit();
              }}
              enterKeyHint="done"
              aria-label={t('acikSatis.iptalNedeni')}
              aria-invalid={!!error || undefined}
              placeholder={t('acikSatis.nedenOrnek')}
            />
            {error && (
              <p role="alert" className="mt-1.5 text-[13px] text-danger-ink">
                {error}
              </p>
            )}
          </div>
        )}
        {manualCount > 0 && <p className="text-pretty text-xs text-muted">{t('acikSatis.toplugaGirmez', { sayi: manualCount })}</p>}
      </div>
    </Modal>
  );
}
