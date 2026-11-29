import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Ban, Check, ChevronRight, HandCoins, Receipt, Trash2 } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { compCloseSubtitle } from '@shared/comp';
import { tl } from '@shared/money';
import { fmtAgo } from '@shared/time';
import type { BulkCloseMode, BulkCloseResultDTO, OpenCheckDTO, OpenChecksDTO } from '@shared/types';
import { Button } from '@/components/ui/Button';
import { Chip, Input, Label } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { Notice, Skeleton } from '@/components/ui/misc';
import { errorMessage, get, post } from '@/lib/api';
import { withApproval } from '@/lib/approval';
import { useCart } from '@/lib/cart';
import { useCan } from '@/lib/auth';
import { useBoot } from '@/lib/boot';
import { cn } from '@/lib/cn';
import { markDayCloseResume } from '@/lib/dayCloseDraft';
import { joinMeta } from '@/lib/text';
import { toast } from '@/lib/toast';
import { OdenmezModal } from '../order/OdenmezModal';

/** Açık adisyon listesinin sorgusu: `orders` konusundaki her canlı olayla yenilenir (ödeme, iptal, yeni kalem) */
export const OPEN_CHECKS_KEY = ['orders', 'gun-sonu'] as const;
/** Bölümün kimliği: gün sonu açık adisyon yüzünden reddedilince pencere buraya kayar */
export const OPEN_CHECKS_ID = 'gun-sonu-acik-adisyonlar';

const MODE_LABEL: Record<BulkCloseMode, string> = { iptal: 'İptal et', odenmez: 'Ödenmez yap' };
const MODE_HINT: Record<BulkCloseMode, string> = {
  iptal: 'Satış sayılmaz; kalemler iptal edilir, iptal raporunda, Z’de ve patron panelinde görünür',
  odenmez: 'Ciro dışı kapanır; seçeceğiniz kişinin adına (personel yemeği, patron hesabı) raporda ve Z’de ayrı görünür',
};
const MODE_ICON: Record<BulkCloseMode, typeof Ban> = { iptal: Ban, odenmez: HandCoins };
const MODE_PERMISSION = { iptal: 'siparis.iptal', odenmez: 'siparis.odenmez' } as const;

/** "Masa 3 (#4)": aynı adlı iki tezgâh adisyonu numarasıyla ayrılır */
const nameOf = (o: Pick<OpenCheckDTO, 'label' | 'no'>) => `${o.label} (#${o.no})`;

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

  const orders = q.data?.orders ?? [];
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
      <Notice tone="warn" title="Açık adisyonlar alınamadı" action={<Button size="sm" onClick={() => void q.refetch()}>Yeniden dene</Button>}>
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
      if (res.skipped.length) toast.warn(`${done} adisyon kapandı, ${res.skipped.length} adisyon kapanmadı; nedeni listede`);
      else toast.ok(done === 1 ? 'Açık adisyon kapandı' : `${done} açık adisyon kapandı`);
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
            {orders.length ? `Açık adisyonlar · ${orders.length}` : 'Açık adisyon kalmadı'}
          </h3>
          <p className="text-pretty text-xs leading-5 text-muted">
            {!orders.length
              ? 'Aşağıdakiler kapanmadı ama artık açık değil'
              : bulk.length
                ? 'Gün sonundan önce kapanmalı. Dokunup adisyonu açın ya da hepsini onayla kapatın'
                : 'Gün sonundan önce kapanmalı. Hiçbiri toplu kapatılamıyor; dokunup tek tek kapatın'}
          </p>
        </div>
        {bulk.length > 0 && mayClose && (
          // Pencerenin tek ana eylemi "Günü kapat"; toplu kapatma bölümün kendi düğmesi (ikincil, onay ister)
          <Button size="sm" className="max-sm:w-full" onClick={() => setConfirm(bulk)}>
            Hepsini kapat{bulk.length !== orders.length ? ` (${bulk.length})` : ''}
          </Button>
        )}
      </div>
      {bulk.length > 0 && !mayClose && <p className="mt-2 text-xs text-muted">Adisyon kapatma yetkiniz yok; kasiyer, müdür ya da patron kapatır</p>}

      {result && result.skipped.length > 0 && (
        <Notice tone="warn" role="alert" className="mt-3" title={`${result.skipped.length} adisyon kapanmadı`}>
          <ul className="space-y-0.5">
            {result.skipped.map((s) => (
              <li key={s.id} className="text-pretty">
                <span className="font-medium text-ink">{nameOf(s)}</span>: {s.reason}
              </li>
            ))}
          </ul>
          {result.closed.length > 0 && <p className="mt-1">Kapananlar ({result.closed.length}) kapalı kalır</p>}
        </Notice>
      )}

      {bulk.length > 0 && <CheckList orders={bulk} blind={blind} now={now} onOpen={opens ? openOrder : undefined} className="mt-3" />}
      {manual.length > 0 && (
        <div className="mt-3">
          <h4 className="px-1 pb-1.5 text-xs font-semibold text-ink-2">Elle kapatılacaklar · {manual.length}</h4>
          <CheckList orders={manual} blind={blind} now={now} onOpen={opens ? openOrder : undefined} />
        </div>
      )}

      <BulkConfirm
        targets={confirm}
        blind={blind}
        manualCount={manual.length}
        onClose={() => setConfirm(null)}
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
        title="Ödenmez kapat · kimin adına?"
        subtitle={odenmezFor ? odenmezSubtitle(odenmezFor, blind) : undefined}
        confirmLabel={() => `${odenmezFor?.length ?? 0} adisyonu kapat`}
        onClose={() => setOdenmezFor(null)}
        onConfirm={async ({ person, reason }) => {
          if (!odenmezFor) return;
          if (await run(odenmezFor, 'odenmez', reason, person)) setOdenmezFor(null);
        }}
      />
    </section>
  );
}

function odenmezSubtitle(targets: OpenCheckDTO[], blind: boolean): string {
  const items = targets.filter((o) => !o.empty);
  const empty = targets.length - items.length;
  const total = items.reduce((a, o) => a + (o.total ?? 0), 0);
  const head = blind ? `${items.length} adisyon ciro dışı kapanır; seçilen kişinin adına ödenmez olarak raporda ve Z'de ayrı görünür` : `${items.length} adisyon: ${compCloseSubtitle('odenmez', tl(total))}`;
  return empty ? `${head}. ${empty} boş adisyon silinir` : head;
}

/**
 * Adisyon satırları: ad ve numara, altında kalem, ne zamandır açık ve garson; toplu kapatmaya girmeyende nedeni. Tutar
 * yalnız rakam görene (kör kasada sunucu göndermez). Dokununca adisyon açılır (yetkisi olana)
 */
function CheckList({ orders, blind, now, onOpen, className }: { orders: OpenCheckDTO[]; blind: boolean; now: number; onOpen?: (id: string) => void; className?: string }) {
  return (
    <ul className={cn('divide-y divide-[var(--admin-divider)] overflow-hidden rounded-[var(--r-tile)] bg-surface', className)}>
      {orders.map((o) => {
        const body = (
          <>
            <span className="min-w-0 flex-1">
              <span className="flex min-w-0 items-baseline gap-1.5">
                <span className="truncate font-medium text-ink">{o.label}</span>
                <span className="tabular shrink-0 text-xs text-muted">#{o.no}</span>
              </span>
              <span className="mt-0.5 block text-xs text-muted">
                {joinMeta([o.empty || o.items === 0 ? 'Ürün yok' : `${o.items} kalem`, `${fmtAgo(o.openedAt, now)} açık`, o.waiterName])}
              </span>
              {o.manual && <span className="mt-0.5 block text-pretty text-xs text-warning-ink">{o.manual.reason}</span>}
            </span>
            {!blind && o.total != null && !o.empty && (
              <span className="tabular shrink-0 text-right text-sm font-semibold text-ink">
                {tl(o.total)}
                {!!o.paid && <span className="block text-xs font-normal text-muted">alınan {tl(o.paid)}</span>}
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
                aria-label={`${nameOf(o)} adisyonunu aç`}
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
function BulkConfirm({
  targets,
  blind,
  manualCount,
  onClose,
  onIptal,
  onOdenmez,
}: {
  targets: OpenCheckDTO[] | null;
  blind: boolean;
  manualCount: number;
  onClose: () => void;
  onIptal: (reason: string) => Promise<void>;
  onOdenmez: () => void;
}) {
  const boot = useBoot();
  const can = useCan();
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
      setError('Bir neden seçin ya da yazın');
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
  const names = targets.slice(0, 6).map(nameOf).join(', ') + (targets.length > 6 ? ` ve ${targets.length - 6} adisyon daha` : '');
  const confirmLabel = items.length && mode === 'odenmez' ? 'Kimin adına' : items.length && !empty ? `${items.length} adisyonu iptal et` : `${targets.length} adisyonu kapat`;

  return (
    <Modal
      open
      onClose={onClose}
      persistent={busy}
      size="md"
      title={`${targets.length} açık adisyonu kapatmak istediğinize emin misiniz?`}
      subtitle="Her adisyon tek tek kapanır ve denetim kaydına yazılır"
      footer={
        <div className="grid grid-cols-2 gap-2">
          <Button onClick={onClose} disabled={busy}>
            Vazgeç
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
              <span className="block font-medium text-ink">{empty} boş adisyon silinir</span>
              <span className="block text-xs text-muted">Ürünü olmayan adisyon: iz bırakmaz, neden ve onay istemez</span>
            </span>
          </div>
        )}
        {items.length > 0 && (
          <div role="radiogroup" aria-labelledby={groupId}>
            <Label>
              <span id={groupId}>
                Ürünü olan {items.length} adisyon{!blind && total > 0 ? ` (${tl(total)})` : ''} nasıl kapansın
              </span>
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
                        {MODE_LABEL[m]}
                        {m === 'iptal' && <span className="ml-1.5 text-xs font-normal text-muted">önerilen</span>}
                      </span>
                      <span className="mt-0.5 block text-pretty text-xs leading-4 text-muted">{MODE_HINT[m]}</span>
                      {approval && <span className="mt-1 block text-xs font-medium text-ink-2">Yetkiniz yok: yetkili PIN’i sorulur</span>}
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
            <Label hint="zorunlu, her adisyonun iptaline yazılır">İptal nedeni</Label>
            {boot.settings.voidReasons.length > 0 && (
              <div role="group" aria-label="Hazır nedenler" className="mb-2 flex flex-wrap gap-1.5">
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
                    {r}
                  </Chip>
                ))}
              </div>
            )}
            <Input
              ref={reasonRef}
              value={reason}
              onChange={(e) => {
                setReason(e.target.value);
                setError(null);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.repeat) void submit();
              }}
              maxLength={200}
              enterKeyHint="done"
              aria-label="İptal nedeni"
              aria-invalid={!!error || undefined}
              placeholder="Ör. deneme adisyonu, müşteri gitti"
            />
            {error && (
              <p role="alert" className="mt-1.5 text-[13px] text-danger-ink">
                {error}
              </p>
            )}
          </div>
        )}
        {manualCount > 0 && <p className="text-pretty text-xs text-muted">{manualCount} adisyon toplu kapatmaya girmez; listede nedeniyle kalır, onları tek tek açıp kapatın</p>}
      </div>
    </Modal>
  );
}
