import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { paraSimgesi, parseTL, tl } from '@shared/money';
import type { FloorStateDTO, OrderDTO } from '@shared/types';
import { NedenGirdisi } from '@/components/NedenGirdisi';
import { Button } from '@/components/ui/Button';
import { confirmDialog } from '@/components/ui/Confirm';
import { Chip, Field, Label, Segmented, Select, Stepper } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { applyNumpadKey, Numpad } from '@/components/ui/Numpad';
import { EmptyState, ErrorState, Skeleton, Tabs } from '@/components/ui/misc';
import { get, patch, post } from '@/lib/api';
import { useBoot } from '@/lib/boot';
import { useDilDegeri, useT } from '@/lib/dil';
import { cn } from '@/lib/cn';
import { hazirYuzdeYazilir } from '@/lib/hazir-neden';
import { hazirAd, secenekMetni } from '@/lib/kafe-dil';
import { groupTyped } from '@/lib/numpad';
import { TypedAmount } from './TypedAmount';

type Act = <T>(fn: (approverPin?: string) => Promise<T>, ok?: string) => Promise<T | null>;

/**
 * Masa seçici: boş masaya taşı, dolu masayla birleştir. Açılınca adisyonun kendi bölümü seçili gelir. Masaların
 * doluluğu gelmeden masa "Boş" yazmaz ve dokunulmaz (dolu masaya taşıma isteği gitmesin); alınamazsa yeniden denenir.
 */
export function MoveModal({ order, open, onClose, act, onMoved }: { order: OrderDTO; open: boolean; onClose: () => void; act: Act; onMoved: (targetOrderId?: string) => void }) {
  const tt = useT();
  const boot = useBoot();
  const floor = useQuery({ queryKey: ['floor'], queryFn: () => get<FloorStateDTO>('/floor'), enabled: open });
  const homeSection = boot.tables.find((t) => t.id === order.tableId)?.sectionId ?? boot.sections[0]?.id;
  const [sectionId, setSectionId] = useState(homeSection);
  useEffect(() => {
    if (open) setSectionId(homeSection);
    // Yalnız pencere açılınca: açıkken başka bölüme geçilebilir
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  if (!open) return null;
  const tables = boot.tables.filter((t) => t.sectionId === sectionId && t.id !== order.tableId);
  const loading = floor.isPending;
  const failed = floor.isError && !floor.data;

  // Masadaki kasa adisyonu; sitede ödenmiş online sipariş masayı tutmaz, onunla birleştirilmez
  const checkOn = (tableId: string) => floor.data?.tables[tableId]?.find((o) => o.source === 'pos');
  const pick = async (tableId: string) => {
    const busy = checkOn(tableId);
    if (busy) {
      const ok = await confirmDialog({
        title: tt('masaIslem.dolu', { masa: boot.tables.find((t) => t.id === tableId)?.name ?? tt('siparis.masa') }),
        body: tt('masaIslem.birlestirMetin', { tutar: tl(busy.total) }),
        confirmLabel: tt('masaIslem.birlestir'),
        tone: 'primary',
      });
      if (!ok) return;
      const res = await act((pin) => post<OrderDTO>(`/orders/${busy.id}/merge`, { sourceOrderId: order.id, approverPin: pin }), tt('masaIslem.birlestirildi'));
      if (res) onMoved(busy.id);
      return;
    }
    const res = await act((pin) => post<OrderDTO>(`/orders/${order.id}/move`, { tableId, approverPin: pin }), tt('masaIslem.tasindi'));
    if (res) onMoved();
  };

  return (
    <Modal open onClose={onClose} title={tt('siparis.masaTasi')} subtitle={tt('masaIslem.altBaslik')} size="lg">
      <div className="px-5 py-4">
        {/* Bölüm sekmesi ortak bileşenle: seçili durum ekran okuyucuya söylenir, odak halkası çipin içinde */}
        {boot.sections.length > 1 && <Tabs label={tt('masaIslem.bolumler')} className="mb-3" value={sectionId ?? ''} onChange={setSectionId} options={boot.sections.map((s) => ({ value: s.id, label: s.name }))} />}
        {failed ? (
          <ErrorState compact title={tt('masaIslem.alinamadi')} error={floor.error} retrying={floor.isFetching} onRetry={() => void floor.refetch()} />
        ) : tables.length === 0 ? (
          <EmptyState compact title={tt('masaIslem.baskaYok')} />
        ) : (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(110px,1fr))] gap-2" aria-busy={loading || undefined}>
            {tables.map((t) => {
              const busy = checkOn(t.id);
              return (
                <button
                  key={t.id}
                  disabled={loading}
                  onClick={() => void pick(t.id)}
                  className={cn(
                    'min-h-20 min-w-0 rounded-xl border p-2.5 text-left transition-[background-color,border-color,filter] duration-150 disabled:cursor-progress',
                    busy ? 'border-blue-line bg-blue-soft hover:border-[var(--admin-blue)] active:brightness-95' : 'border-line bg-surface enabled:hover:border-[var(--admin-border-field)] enabled:active:bg-press',
                  )}
                >
                  <div className="truncate font-semibold">{t.name}</div>
                  {loading ? (
                    <Skeleton className="mt-1.5 h-3 w-14" />
                  ) : (
                    <div className={cn('tabular truncate text-xs', busy ? 'text-blue-ink' : 'text-muted')}>{busy ? tt('masaIslem.doluTutar', { tutar: tl(busy.total) }) : tt('masaIslem.bos')}</div>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </div>
    </Modal>
  );
}

/** Hesap bölme: seçilen kalemleri (adetleriyle) başka masaya ya da ayrı hesaba taşır. */
export function TransferModal({
  order,
  open,
  initial,
  onClose,
  act,
  onDone,
}: {
  order: OrderDTO;
  open: boolean;
  /** Kalem işlemlerinden "Taşı": pencere bu kalem ve adediyle seçili açılır */
  initial?: { itemId: string; qty: number } | null;
  onClose: () => void;
  act: Act;
  onDone: (targetOrderId: string) => void;
}) {
  const tt = useT();
  const boot = useBoot();
  const [sel, setSel] = useState<Record<string, number>>({});
  const [target, setTarget] = useState<'ayri' | string>('ayri');
  // Tek seferlik taşıma: ikinci basış kaynakta kalan adedi ikinci bir yeni hesaba taşımasın
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  useEffect(() => {
    if (open) setSel(initial && initial.qty > 0 ? { [initial.itemId]: initial.qty } : {});
  }, [open, initial]);
  if (!open) return null;
  const items = order.items.filter((i) => !i.voided && i.qty - i.paidQty > 0);
  const chosen = Object.entries(sel).filter(([, q]) => q > 0);
  const count = chosen.reduce((a, [, q]) => a + q, 0);
  const submit = async () => {
    if (busyRef.current || !chosen.length) return;
    busyRef.current = true;
    setBusy(true);
    try {
      const res = await act(
        (pin) =>
          post<{ source: OrderDTO; target: OrderDTO }>(`/orders/${order.id}/transfer`, {
            items: chosen.map(([itemId, qty]) => ({ itemId, qty })),
            tableId: target === 'ayri' ? (order.tableId ?? null) : target,
            approverPin: pin,
          }),
        tt('masaIslem.kalemTasindi'),
      );
      if (res) onDone(res.target.id);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      persistent={busy}
      title={tt('siparis.hesabiBol')}
      subtitle={tt('masaIslem.bolAlt')}
      footer={
        // Telefonda yer seçimi tam genişlikte, düğme altında; geniş ekranda yan yana
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
          <Field label={tt('masaIslem.yer')} className="min-w-0 flex-1">
            <Select value={target} onChange={(e) => setTarget(e.target.value)} aria-label={tt('masaIslem.yer')}>
              <option value="ayri">{tt('masaIslem.ayriHesap')}</option>
              {boot.tables
                .filter((t) => t.id !== order.tableId)
                .map((t) => (
                  <option key={t.id} value={t.id}>
                    {boot.sections.find((s) => s.id === t.sectionId)?.name} · {t.name}
                  </option>
                ))}
            </Select>
          </Field>
          <Button variant="primary" className="max-sm:w-full sm:min-w-40" disabled={!chosen.length} loading={busy} onClick={() => void submit()}>
            {count ? tt(count === 1 ? 'masaIslem.kalemTasiTek' : 'masaIslem.kalemTasi', { sayi: count }) : tt('masaIslem.kalemSecin')}
          </Button>
        </div>
      }
    >
      <div className="space-y-1.5 px-5 py-4">
        {items.length === 0 && <EmptyState compact title={tt('masaIslem.kalemYok')}>{tt('masaIslem.kalemYokMetin')}</EmptyState>}
        {items.map((i) => {
          const left = i.qty - i.paidQty;
          const q = sel[i.id] ?? 0;
          return (
            <div
              key={i.id}
              className={cn(
                'flex items-center gap-3 rounded-xl border py-1.5 pl-3 pr-1.5 transition-colors duration-150',
                q ? 'k-picked' : 'border-line hover:border-[var(--admin-border-field)] active:bg-press',
              )}
            >
              <button aria-pressed={q > 0} className="min-h-11 min-w-0 flex-1 text-left" onClick={() => setSel({ ...sel, [i.id]: q ? 0 : left })}>
                <span className="block truncate font-medium">
                  {i.name} {i.size !== 'TEK' && <span className="text-sm font-normal text-muted">{hazirAd('boy', boot.settings.sizeLabels[i.size])}</span>}
                </span>
                {/* Birim fiyat: "2 × ₺195,00" (ödeme penceresindeki "2 adet · ₺390,00" satır tutarıdır) */}
                <span className="tabular block truncate text-xs text-muted">
                  {left} × {tl(i.unitPrice)}
                  {i.optionsText && ` · ${secenekMetni(i.optionsText)}`}
                </span>
              </button>
              <Stepper value={q} max={left} label={tt('sepet.adedi', { ad: i.name })} onChange={(v) => setSel({ ...sel, [i.id]: v })} />
            </div>
          );
        })}
      </div>
    </Modal>
  );
}

/**
 * `title`: mağazanın satış ekranında "Satış indirimi" (KP-15a); verilmezse kafedeki "Adisyon indirimi". Metinler ekranın
 * dilinde (KS07); hazır nedenler şubenin ayarından, çevrilmez
 */
export function OrderDiscountModal({ order, open, onClose, act, title, oneri }: { order: OrderDTO; open: boolean; onClose: () => void; act: Act; title?: string; /** Mağaza: hazır nedenin yüzdesi yalnız boş değere yazılır (@/lib/hazir-neden) */ oneri?: 'bosa' }) {
  const boot = useBoot();
  const t = useT();
  const dil = useDilDegeri();
  const [type, setType] = useState<'percent' | 'amount'>('percent');
  const [value, setValue] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<'apply' | 'remove' | null>(null);
  useEffect(() => {
    if (!open) return;
    setType(order.discountType ?? 'percent');
    setValue(order.discountValue ? (order.discountType === 'amount' ? String(order.discountValue / 100).replace('.', ',') : String(order.discountValue)) : '');
    setReason(order.discountReason ?? '');
    setError(null);
    // Yalnız pencere açılınca: açıkken gelen adisyon yenilemesi yazılan tutarı ve nedeni silmesin
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  if (!open) return null;
  const numeric = type === 'percent' ? Number(value || 0) : (parseTL(value || '0') ?? 0);
  const hazirYuzde = boot.settings.discountPresetPct;
  const yuzdeli = hazirYuzdeYazilir({ yuzde: hazirYuzde, deger: numeric, oneri });
  // Yüzde işareti İngilizce mağazada rakamın ardında (5%)
  const isaretSonda = oneri === 'bosa' && dil === 'en';
  const yuzdeIsareti = <span className={cn(isaretSonda ? 'ml-0.5' : 'mr-0.5', 'align-baseline text-[0.6em] font-medium text-muted')}>%</span>;
  // İndirim kalem indirimlerinden sonraki ara toplama uygulanır (sunucuyla aynı)
  const subtotal = order.totals.gross - order.totals.lineDiscounts;
  // Sunucu yüzdeyi 100'e, tutarı ara toplama kırpar: %150 ya da ₺19,50 yerine yazılan ₺1.950 sessizce %100 olmasın, alan söyler
  const overLimit = type === 'percent' ? numeric > 100 : numeric > subtotal;
  const ready = numeric > 0 && !overLimit;
  const submit = async (remove = false) => {
    if (busy) return;
    if (!remove) {
      if (!ready) return;
      // Neden zorunlu (denetim kaydına yazılır): düğme sessizce soluk kalmaz, ileti alanın altında
      if (!reason.trim()) {
        setError(t('neden.gerekli'));
        return;
      }
    }
    setBusy(remove ? 'remove' : 'apply');
    const res = await act(
      (pin) => post(`/orders/${order.id}/discount`, remove ? { type: 'percent', value: 0, reason: '', remove: true, approverPin: pin } : { type, value: numeric, reason: reason.trim(), approverPin: pin }),
      remove ? t('indirim.kaldirildi') : t('indirim.uygulandi'),
    );
    setBusy(null);
    if (res) onClose();
  };
  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      persistent={!!busy}
      title={title ?? t('indirim.adisyon')}
      subtitle={t('indirim.araToplam', { tutar: tl(subtotal) })}
      footer={
        <div className="grid grid-cols-2 gap-2">
          {order.discountType ? (
            <Button variant="dangerOutline" disabled={!!busy} loading={busy === 'remove'} onClick={() => void submit(true)}>
              {t('indirim.kaldir')}
            </Button>
          ) : (
            <Button disabled={!!busy} onClick={onClose}>
              {t('ui.vazgec')}
            </Button>
          )}
          <Button variant="primary" disabled={!ready || busy === 'remove'} loading={busy === 'apply'} onClick={() => void submit()}>
            {t('indirim.uygula')}
          </Button>
        </div>
      }
    >
      <div className="space-y-3 px-5 py-4">
        <Segmented<'percent' | 'amount'>
          label={t('indirim.tur')}
          value={type}
          onChange={setType}
          options={[
            { value: 'percent', label: t('indirim.yuzde') },
            { value: 'amount', label: t('indirim.tutar', { simge: paraSimgesi() }) },
          ]}
        />
        {/* İşaret başta, sönük (₺120, %10); klavyeyle de yazılır */}
        <div>
          <output
            aria-label={type === 'percent' ? t('indirim.yuzdeAd') : t('indirim.tutarAd')}
            aria-live="polite"
            aria-invalid={overLimit || undefined}
            aria-describedby={overLimit ? 'indirim-fazla' : undefined}
            className={cn('tabular font-headline block rounded-2xl border bg-surface-2 px-4 py-3 text-right text-3xl font-semibold', overLimit ? 'border-[var(--admin-danger)]' : 'border-line-strong')}
          >
            {type === 'percent' ? (
              <>
                {!isaretSonda && yuzdeIsareti}
                {groupTyped(value)}
                {isaretSonda && yuzdeIsareti}
              </>
            ) : (
              <TypedAmount text={value} />
            )}
          </output>
          {overLimit && (
            <p id="indirim-fazla" role="alert" className="mt-1.5 text-[13px] text-[var(--admin-danger-ink)]">
              {type === 'percent' ? t('indirim.yuzdeSinir') : t('indirim.tutarSinir', { tutar: tl(subtotal) })}
            </p>
          )}
        </div>
        {/* Enter, Uygula etkinse indirimi uygular; değilse hiçbir şey yapmaz (odaktaki rakamı yinelemez) */}
        <Numpad
          size="md"
          keyboard
          decimal={type === 'amount'}
          onEnter={() => ready && void submit()}
          onKey={(k) => setValue(applyNumpadKey(value, k, { decimal: type === 'amount', maxLength: type === 'percent' ? 3 : 8 }))}
        />
        <div>
          <Label hint={t('ui.zorunlu')}>{t('neden.etiket')}</Label>
          {boot.settings.discountReasons.length > 0 && (
            <div role="group" aria-label={t('neden.hazir')} className="mb-2 flex flex-wrap gap-1.5">
              {boot.settings.discountReasons.map((r) => (
                <Chip
                  key={r}
                  tone="ink"
                  on={reason === r}
                  onClick={() => {
                    setReason(r);
                    setError(null);
                    // Hazır nedenin yüzdesi (Öğrenci, Çalışan %15) kendiliğinden yazılır: tek dokunuş, sonra Uygula
                    if (yuzdeli) {
                      setType('percent');
                      setValue(String(hazirYuzde));
                    }
                  }}
                >
                  {yuzdeli ? t('indirim.hazirYuzde', { neden: hazirAd('neden', r), yuzde: hazirYuzde }) : hazirAd('neden', r)}
                </Chip>
              ))}
            </div>
          )}
          {/* Ayarlarda hazır neden yoksa ya da hiçbiri uymuyorsa elle yazılır */}
          <Field error={error}>
            <NedenGirdisi
              value={reason}
              onChange={(neden) => {
                setReason(neden);
                setError(null);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.repeat) void submit();
              }}
              enterKeyHint="done"
              placeholder={boot.settings.discountReasons.length ? t('neden.baskaYaz') : t('neden.yaz')}
              aria-label={t('neden.etiket')}
            />
          </Field>
        </div>
      </div>
    </Modal>
  );
}

export function GuestsModal({ order, open, onClose, act }: { order: OrderDTO; open: boolean; onClose: () => void; act: Act }) {
  const t = useT();
  const [n, setN] = useState(order.guests);
  const [busy, setBusy] = useState(false);
  useEffect(() => setN(order.guests), [order.guests, open]);
  if (!open) return null;
  const save = async () => {
    if (busy) return;
    setBusy(true);
    const res = await act(() => patch(`/orders/${order.id}`, { guests: n }));
    setBusy(false);
    if (res) onClose();
  };
  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title={t('masaIslem.kisiSayisi')}
      footer={
        <Button variant="primary" block loading={busy} onClick={() => void save()}>
          {t('siparis.kaydet')}
        </Button>
      }
    >
      <div className="flex justify-center px-5 py-6">
        <Stepper size="lg" label={t('masaIslem.kisi')} value={n} min={1} max={99} onChange={setN} />
      </div>
    </Modal>
  );
}

export function ReasonModal({
  open,
  title,
  subtitle,
  reasons,
  confirmLabel,
  danger,
  placeholder,
  onClose,
  onConfirm,
}: {
  open: boolean;
  title: string;
  subtitle?: string;
  reasons: string[];
  confirmLabel: string;
  danger?: boolean;
  /** Alanın örneği; verilmezse hazır neden varken "Ya da başka bir neden yazın" (metinler ekranın dilinde, KS07) */
  placeholder?: string;
  onClose: () => void;
  /** Söz dönerse yanıt gelene dek ikinci Enter ya da dokunuş yok sayılır (iptal, ciro dışı kapanış iki kez gitmesin) */
  onConfirm: (reason: string) => unknown;
}) {
  const t = useT();
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  useEffect(() => {
    setReason('');
    setError(null);
  }, [open]);
  if (!open) return null;
  // Neden zorunlu (denetim kaydına yazılır): düğme sessizce soluk kalmaz, ileti alanın altında
  const confirm = async () => {
    if (busyRef.current) return;
    if (!reason.trim()) {
      setError(t('neden.gerekli'));
      return;
    }
    busyRef.current = true;
    setBusy(true);
    try {
      await onConfirm(reason.trim());
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };
  // Düğmeler onay ve metin isteme pencereleriyle (confirmDialog, promptDialog) aynı yerde: altta, eşit iki sütun
  const footer = (
    <div className="grid grid-cols-2 gap-2">
      <Button onClick={onClose} disabled={busy}>
        {t('ui.vazgec')}
      </Button>
      <Button variant={danger ? 'danger' : 'primary'} wrap loading={busy} onClick={() => void confirm()}>
        {confirmLabel}
      </Button>
    </div>
  );
  return (
    <Modal open onClose={onClose} size="sm" persistent={busy} title={title} subtitle={subtitle} footer={footer}>
      <div className="px-5 py-4">
        <Label hint={t('ui.zorunlu')}>{t('neden.etiket')}</Label>
        {reasons.length > 0 && (
          <div role="group" aria-label={t('neden.hazir')} className="mb-2 flex flex-wrap gap-1.5">
            {reasons.map((r) => (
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
        <Field error={error}>
          <NedenGirdisi
            value={reason}
            onChange={(neden) => {
              setReason(neden);
              setError(null);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.repeat) void confirm();
            }}
            enterKeyHint="done"
            placeholder={placeholder ?? (reasons.length ? t('neden.baskaYaz') : t('neden.yaz'))}
            aria-label={t('neden.etiket')}
          />
        </Field>
      </div>
    </Modal>
  );
}
