import { useEffect, useRef, useState } from 'react';
import { parseTL, tl } from '@shared/money';
import type { BusinessDayDTO } from '@shared/types';
import { Button } from '@/components/ui/Button';
import { Field, Input } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { applyNumpadKey, Numpad } from '@/components/ui/Numpad';
import { ApiError, errorMessage, post } from '@/lib/api';
import { cn } from '@/lib/cn';
import { useT } from '@/lib/dil';
import { withApproval } from '@/lib/approval';
import { toast } from '@/lib/toast';
import { TypedAmount } from '../order/TypedAmount';

/** En az bu kadar farkta (kuruş) nedeni zorunlu (sunucudaki `OPENING_REASON_MIN`; açılıştaki kural) */
const OPENING_REASON_MIN = 100;

/**
 * Yanlış yazılan açılış nakdinin düzeltmesi (KASA-24S): şimdiki tutar, yeni tutar (tuş takımı, kasa bilgisayarında
 * klavye), neden. Neden rakam gören kullanıcıda beklenenden ₺1,00 ve üstü farkta baştan, kör kasiyerde sunucu sorunca
 * istenir (tutar ve yön söylenmez). Günü açan kişi vardiya sayımı yokken doğrudan; başkası ya da sayımdan sonra yetkili
 * PIN'i (`withApproval`). Gün ve eski tutar sunucuda yeniden denetlenir (iki kişi aynı anda düzeltmesin)
 */
export function OpeningCorrectModal({ day, expected, open, onClose, onSaved }: { day: BusinessDayDTO; expected: number | null | undefined; open: boolean; onClose: () => void; onSaved: () => void }) {
  const [text, setText] = useState('');
  const [reason, setReason] = useState('');
  const [asked, setAsked] = useState<{ message: string; amount: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [amountError, setAmountError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const reasonRef = useRef<HTMLInputElement>(null);
  const t = useT();

  // Her açılış boş başlar
  useEffect(() => {
    if (!open) return;
    setText('');
    setReason('');
    setAsked(null);
    setError(null);
    setAmountError(null);
  }, [open]);

  const amount = text ? (parseTL(text) ?? null) : null;
  const diff = expected != null && amount != null ? amount - expected : null;
  const overLimit = diff != null && Math.abs(diff) >= OPENING_REASON_MIN;
  const askedNow = asked != null && asked.amount === amount;
  const needsReason = overLimit || asked != null;

  const save = async () => {
    if (busy) return;
    if (amount == null) {
      setAmountError(t('kasa.acilisDuzelt.tutarGirin'));
      return;
    }
    if (amount === day.openingCash) {
      setAmountError(t('kasa.acilisDuzelt.ayni'));
      return;
    }
    if ((overLimit || askedNow) && !reason.trim()) {
      setError(askedNow ? asked.message : t('kasa.farkNedeniGerekli'));
      reasonRef.current?.focus();
      return;
    }
    setBusy(true);
    try {
      const res = await withApproval((pin) =>
        post('/cash/day/opening', { dayId: day.id, from: day.openingCash, openingCash: amount, reason: (needsReason && reason.trim()) || null, approverPin: pin }),
      );
      if (res === null) return;
      toast.ok(t('kasa.acilisDuzelt.kaydedildi', { tutar: tl(amount) }));
      onSaved();
      onClose();
    } catch (e) {
      if (e instanceof ApiError && e.code === 'opening_reason_required') {
        setAsked({ message: errorMessage(e), amount });
        setError(errorMessage(e));
        requestAnimationFrame(() => reasonRef.current?.focus());
      } else if (e instanceof ApiError && (e.code === 'opening_changed' || e.code === 'day_changed' || e.code === 'day_closed')) {
        // Başka cihaz ya da Uzaktan bu arada değiştirdi: ekran yenilenir, pencere kapanır
        toast.err(errorMessage(e));
        onSaved();
        onClose();
      } else toast.err(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="sm"
      title={t('kasa.acilisDuzelt.baslik')}
      subtitle={t('kasa.acilisDuzelt.alt', { z: day.zNo, tutar: tl(day.openingCash) })}
      footer={
        <div className="grid grid-cols-2 gap-2 sm:flex sm:justify-end">
          <Button onClick={onClose}>{t('kasa.vazgec')}</Button>
          <Button variant="primary" wrap loading={busy} onClick={() => void save()}>
            {t('kasa.acilisDuzelt.kaydet')}
          </Button>
        </div>
      }
    >
      <div className="space-y-3 p-4">
        <p className="text-pretty text-sm text-muted">{t('kasa.acilisDuzelt.metin')}</p>
        <div>
          <output
            aria-label={t('kasa.acilisDuzelt.tutar')}
            aria-live="polite"
            aria-invalid={!!amountError || undefined}
            className={cn('tabular font-headline block rounded-2xl border bg-surface-2 px-4 py-3 text-right text-3xl font-semibold', amountError ? 'border-[var(--admin-danger)]' : 'border-line-strong')}
          >
            <TypedAmount text={text} />
          </output>
          {amountError && (
            <p role="alert" className="mt-1.5 text-[13px] text-danger-ink">
              {amountError}
            </p>
          )}
        </div>
        <Numpad
          size="md"
          decimal
          keyboard
          onEnter={() => void save()}
          onKey={(k) => {
            setText(applyNumpadKey(text, k, { decimal: true, maxLength: 9 }));
            setAmountError(null);
            setError(null);
          }}
        />
        {needsReason && (
          <Field
            label={t('kasa.farkNedeni')}
            hint={
              overLimit && diff != null
                ? t(diff > 0 ? 'kasa.acilisDuzelt.fazla' : 'kasa.acilisDuzelt.eksik', { tutar: tl(Math.abs(diff)) })
                : askedNow
                  ? t('kasa.zorunlu')
                  : t('kasa.farktaZorunlu')
            }
            error={error}
          >
            <Input
              ref={reasonRef}
              value={reason}
              onChange={(e) => {
                setReason(e.target.value);
                setError(null);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.repeat) void save();
              }}
              maxLength={200}
              enterKeyHint="done"
              placeholder={t('kasa.farkOrnek')}
            />
          </Field>
        )}
      </div>
    </Modal>
  );
}
