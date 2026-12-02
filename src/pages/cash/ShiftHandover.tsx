import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeftRight, BadgeCheck } from 'lucide-react';
import { useState } from 'react';
import { tl } from '@shared/money';
import { fmtTime } from '@shared/time';
import type { ShiftCountDTO, ZSummary } from '@shared/types';
import { Button } from '@/components/ui/Button';
import { Chip, Field, Label, Textarea } from '@/components/ui/Field';
import { PasswordInput } from '@/components/ui/PasswordInput';
import { Modal } from '@/components/ui/Modal';
import { Badge, Card } from '@/components/ui/misc';
import { errorMessage, post } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useBoot } from '@/lib/boot';
import { cn } from '@/lib/cn';
import { joinMeta } from '@/lib/text';
import { toast } from '@/lib/toast';
import { CashCount, type CountResult, signedTL } from './CashCount';

const emptyCount = (): CountResult => ({ countedCash: 0, banknotes: {}, methodCounts: {} });

/** Kasayı devret düğmesinin ve penceresinin adı (KT1-PR2; eski adı "Vardiya devri") */
export const HANDOVER_TITLE = 'Kasayı devret';
/** Pencerenin alt satırı: gün sonuyla karışmasın */
export const HANDOVER_SUB = 'Kasiyer değişirken; gün sonu değil';

/** Kaydet düğmesinin adı: devralan seçildiyse devir, seçilmediyse ara sayım (saf; test: tests/kasa-sayim-devret.test.ts) */
export const handoverSaveLabel = (toUserId: string) => (toUserId ? 'Kasayı devret' : 'Ara sayımı kaydet');

/**
 * Kasayı devret (vardiya devri): gün içinde kasiyer değişirken devreden kasayı sayar. Beklenen nakit ve fark o anın ara
 * raporundan (kör kasada gizli); devralan PIN'ini girerse devir onaylı yazılır. Sayım, beklenen ve fark denetim kaydına
 * düşer. Sade akış (KT1-PR2): sayım toplam tutarla açılır, devralan tek dokunuşla seçilir (seçili kişiye yeniden basmak
 * seçimi kaldırır), PIN alanı yalnız devralan seçilince görünür; devralan yoksa düğme "Ara sayımı kaydet" olur. Dünden
 * açık kalan günde (05:00'ten sonra) düğme görünmez, sunucu da reddeder (409 stale_day): önce gün sonu
 */
export function ShiftHandoverModal({ open, onClose, summary, prevDiff = 0 }: { open: boolean; onClose: () => void; summary: ZSummary | null; /** Günün son vardiya sayımının farkı */ prevDiff?: number }) {
  const boot = useBoot();
  const me = useAuth((s) => s.me);
  const qc = useQueryClient();
  const [count, setCount] = useState<CountResult>(emptyCount());
  const [toUserId, setToUserId] = useState('');
  const [pin, setPin] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  // Sayım ya da devralan değişince silinen PIN: devralan yeniden girsin diye alanın altında söylenir
  const [pinDropped, setPinDropped] = useState(false);
  // Devralan kasayı alacak bir kişi: bar ekranı hesabı (mutfak rolü) listede yok
  const staff = boot.users.filter((u) => u.active && u.id !== me?.id && u.role !== 'mutfak');
  const reset = () => {
    setCount(emptyCount());
    setToUserId('');
    setPin('');
    setNote('');
    setPinDropped(false);
  };
  const dropPin = () => {
    if (pin) setPinDropped(true);
    setPin('');
  };
  // Pencere her kapanışta boşalır: devralanın PIN'i ve sayım sonraki açılışa kalıp görmediği bir sayımı onaylamasın
  const close = () => {
    reset();
    onClose();
  };
  // PIN, devralanın o an gördüğü sayımı onaylar: sayım ya da devralan gerçekten değişirse yeniden girilir (aynı tutarı
  // yeniden yazmak ya da sıfırdaki banknotu eksiltmek PIN'i silmez)
  const changeCount = (v: CountResult) => {
    if (v.countedCash !== count.countedCash || JSON.stringify(v.banknotes) !== JSON.stringify(count.banknotes)) dropPin();
    setCount(v);
  };
  // Seçili devralana yeniden basmak seçimi kaldırır (ara sayım)
  const changeTaker = (id: string) => {
    const next = id === toUserId ? '' : id;
    if (next !== toUserId) dropPin();
    setToUserId(next);
  };
  const save = async () => {
    setBusy(true);
    try {
      const banknotes = Object.fromEntries(Object.entries(count.banknotes).filter(([, n]) => n > 0));
      const r = await post<ShiftCountDTO>('/cash/shift-counts', {
        countedCash: count.countedCash,
        ...(Object.keys(banknotes).length ? { banknotes } : {}),
        toUserId: toUserId || null,
        approverPin: pin || null,
        note: note.trim() || null,
      });
      await qc.invalidateQueries({ queryKey: ['cash'] });
      const who = r.toUserName ? `${r.toUserName} devraldı${r.confirmed ? '' : ' (PIN onayı yok)'}` : 'Ara sayım kaydedildi';
      toast.ok(r.shiftDiff == null ? `${who}; fark yöneticinin ekranında` : r.shiftDiff === 0 ? `${who}; kasa tuttu` : `${who}; fark ${signedTL(r.shiftDiff)}`);
      close();
    } catch (e) {
      // Reddedilen PIN alanda kalmasın (yanlış girildiyse yeniden, doğruysa devralan yeniden girer); hata kendisi söyler
      setPin('');
      toast.err(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      open={open}
      onClose={close}
      persistent={count.countedCash > 0}
      size="lg"
      title={HANDOVER_TITLE}
      subtitle={HANDOVER_SUB}
      footer={
        <div className="flex gap-2">
          <Button className="flex-1" onClick={close}>
            Vazgeç
          </Button>
          <Button className="min-w-0 flex-[2]" wrap variant="primary" icon={<ArrowLeftRight className="size-4" />} loading={busy} disabled={count.countedCash <= 0} onClick={() => void save()}>
            {/* Dar pencerede iki satır: ayraç tutarla birlikte iner, tek başına satıra düşmez */}
            {handoverSaveLabel(toUserId)} <span className="tabular whitespace-nowrap">· {tl(count.countedCash)}</span>
          </Button>
        </div>
      }
    >
      <div className="space-y-5 p-5">
        <CashCount cashOnly defaultMode="toplam" summary={summary} value={count} onChange={changeCount} baseDiff={prevDiff} />
        {staff.length > 0 && (
          <div role="group" aria-labelledby="devralan">
            <Label hint="seçilmezse ara sayım">
              <span id="devralan">Devralan</span>
            </Label>
            <div className="flex flex-wrap gap-2">
              {staff.map((u) => (
                <Chip key={u.id} on={toUserId === u.id} tone="ink" className="pointer-fine:min-h-11" onClick={() => changeTaker(u.id)}>
                  {u.name}
                </Chip>
              ))}
            </div>
          </div>
        )}
        {toUserId && (
          <Field label="Devralanın PIN'i" hint={pinDropped && !pin ? "sayım değişti; devralan PIN'ini yeniden girsin" : 'devralan girer; girerse devralma onaylı yazılır'}>
            <PasswordInput
              inputMode="numeric"
              wide
              showLabel="PIN'i göster"
              hideLabel="PIN'i gizle"
              autoComplete="off"
              maxLength={6}
              value={pin}
              onChange={(e) => {
                setPin(e.target.value.replace(/\D/g, ''));
                setPinDropped(false);
              }}
              placeholder="Devralan girer"
            />
          </Field>
        )}
        <Field label="Not" hint="isteğe bağlı">
          <Textarea value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} placeholder="Ör. bozuk para azaldı, 2 rulo istendi" />
        </Field>
      </div>
    </Modal>
  );
}

/**
 * Günün vardiya devirleri: kim kime, ne saydı; beklenen ve fark yalnız kasa rakamlarını görene. Fark ve beklenen
 * vardiyanın kendisininki (önceki devirden bu yana; beklenen = sayılan − fark, pencerede gösterilenle aynı taban);
 * günün başından biriken fark ayrıysa meta satırında.
 */
export function ShiftCountsCard({ counts }: { counts: ShiftCountDTO[] }) {
  if (!counts.length) return null;
  return (
    <Card title="Vardiya devirleri" subtitle="Gün içinde kasiyer değişirken yapılan sayımlar">
      <ul className="divide-y divide-[var(--admin-divider)]">
        {counts.map((s) => (
          <li key={s.id} className="flex items-center gap-3 px-4 py-3 text-sm">
            <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center rounded-xl bg-surface-3 text-ink-2 max-sm:hidden">
              <ArrowLeftRight className="size-4" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="flex min-w-0 items-center gap-1.5 font-medium">
                <span className="truncate">{s.toUserName ? `${s.userName} → ${s.toUserName}` : `${s.userName} · ara sayım`}</span>
                {s.confirmed && (
                  <Badge tone="success" className="shrink-0">
                    <BadgeCheck className="size-3" aria-hidden="true" />
                    Onaylı
                  </Badge>
                )}
              </span>
              <span className="mt-0.5 block text-pretty text-xs text-muted">
                {joinMeta([
                  fmtTime(s.createdAt),
                  s.counted != null && s.shiftDiff != null && `beklenen ${tl(s.counted - s.shiftDiff)}`,
                  s.diff != null && s.shiftDiff != null && s.diff !== s.shiftDiff && (s.diff === 0 ? 'günün toplam farkı yok' : `günün toplam farkı ${signedTL(s.diff)}`),
                ])}
              </span>
              {s.note && <span className="mt-0.5 block text-pretty text-xs text-ink-2">{s.note}</span>}
            </span>
            <span className="shrink-0 text-right">
              <span className="tabular block font-semibold">{s.counted != null ? tl(s.counted) : '—'}</span>
              {s.shiftDiff != null && (
                <span className={cn('tabular block text-xs font-medium', s.shiftDiff === 0 ? 'text-success-ink' : 'text-danger-ink')}>{s.shiftDiff === 0 ? 'Tuttu' : `Fark ${signedTL(s.shiftDiff)}`}</span>
              )}
            </span>
          </li>
        ))}
      </ul>
    </Card>
  );
}
