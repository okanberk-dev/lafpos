import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeftRight, BadgeCheck } from 'lucide-react';
import { useState } from 'react';
import { cevir, etkinDil, tr } from '@shared/dil';
import { kisiYazisi } from '@shared/rapor-dili';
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
import { type Ceviri, useT } from '@/lib/dil';
import { joinMeta } from '@/lib/text';
import { toast } from '@/lib/toast';
import { CashCount, type CountResult, signedTL } from './CashCount';

const emptyCount = (): CountResult => ({ countedCash: 0, banknotes: {}, methodCounts: {} });

/** Kasayı devret düğmesinin ve penceresinin adı (KT1-PR2; eski adı "Vardiya devri"). Türkçesi; ekranda `t('kasa.devir.baslik')` */
export const HANDOVER_TITLE = tr['kasa.devir.baslik'];
/** Pencerenin alt satırı: gün sonuyla karışmasın */
export const HANDOVER_SUB = tr['kasa.devir.alt'];

/**
 * Kaydet düğmesinin adı: devralan seçildiyse devir, seçilmediyse ara sayım (saf; test: tests/kasa-sayim-devret.test.ts).
 * Çeviri verilmezse Türkçe
 */
export const handoverSaveLabel = (toUserId: string, t: Ceviri = (k) => cevir('tr', k)) => (toUserId ? t('kasa.devir.baslik') : t('kasa.devir.araSayimKaydet'));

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
  const t = useT();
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
      const kim = r.toUserName ? t(r.confirmed ? 'kasa.devir.devraldi' : 'kasa.devir.devraldiOnaysiz', { ad: kisiYazisi(etkinDil(), r.toUserName) }) : t('kasa.devir.araSayimKaydedildi');
      toast.ok(r.shiftDiff == null ? t('kasa.devir.sonuc.korFark', { kim }) : r.shiftDiff === 0 ? t('kasa.devir.sonuc.tuttu', { kim }) : t('kasa.devir.sonuc.fark', { kim, fark: signedTL(r.shiftDiff) }));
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
      title={t('kasa.devir.baslik')}
      subtitle={t('kasa.devir.alt')}
      footer={
        <div className="flex gap-2">
          <Button className="flex-1" onClick={close}>
            {t('kasa.vazgec')}
          </Button>
          <Button className="min-w-0 flex-[2]" wrap variant="primary" icon={<ArrowLeftRight className="size-4" />} loading={busy} disabled={count.countedCash <= 0} onClick={() => void save()}>
            {/* Dar pencerede iki satır: ayraç tutarla birlikte iner, tek başına satıra düşmez */}
            {handoverSaveLabel(toUserId, t)} <span className="tabular whitespace-nowrap">· {tl(count.countedCash)}</span>
          </Button>
        </div>
      }
    >
      <div className="space-y-5 p-5">
        <CashCount cashOnly defaultMode="toplam" summary={summary} value={count} onChange={changeCount} baseDiff={prevDiff} />
        {staff.length > 0 && (
          <div role="group" aria-labelledby="devralan">
            <Label hint={t('kasa.devir.devralanIpucu')}>
              <span id="devralan">{t('kasa.devir.devralan')}</span>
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
          <Field label={t('kasa.devir.pin')} hint={pinDropped && !pin ? t('kasa.devir.pinDustu') : t('kasa.devir.pinIpucu')}>
            <PasswordInput
              inputMode="numeric"
              wide
              showLabel={t('kasa.devir.pinGoster')}
              hideLabel={t('kasa.devir.pinGizle')}
              autoComplete="off"
              maxLength={6}
              value={pin}
              onChange={(e) => {
                setPin(e.target.value.replace(/\D/g, ''));
                setPinDropped(false);
              }}
              placeholder={t('kasa.devir.pinYer')}
            />
          </Field>
        )}
        <Field label={t('kasa.not')} hint={t('kasa.istegeBagli')}>
          <Textarea value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} placeholder={t('kasa.devir.notOrnek')} />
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
  const t = useT();
  if (!counts.length) return null;
  return (
    <Card title={t('kasa.devirler.baslik')} subtitle={t('kasa.devirler.alt')}>
      <ul className="divide-y divide-[var(--admin-divider)]">
        {counts.map((s) => (
          <li key={s.id} className="flex items-center gap-3 px-4 py-3 text-sm">
            <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center rounded-xl bg-surface-3 text-ink-2 max-sm:hidden">
              <ArrowLeftRight className="size-4" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="flex min-w-0 items-center gap-1.5 font-medium">
                <span className="truncate">{s.toUserName ? t('kasa.devirler.kimden', { kimden: kisiYazisi(etkinDil(), s.userName), kime: kisiYazisi(etkinDil(), s.toUserName) }) : t('kasa.devirler.araSayim', { ad: kisiYazisi(etkinDil(), s.userName) })}</span>
                {s.confirmed && (
                  <Badge tone="success" className="shrink-0">
                    <BadgeCheck className="size-3" aria-hidden="true" />
                    {t('kasa.devirler.onayli')}
                  </Badge>
                )}
              </span>
              <span className="mt-0.5 block text-pretty text-xs text-muted">
                {joinMeta([
                  fmtTime(s.createdAt),
                  s.counted != null && s.shiftDiff != null && t('kasa.devirler.beklenen', { tutar: tl(s.counted - s.shiftDiff) }),
                  s.diff != null && s.shiftDiff != null && s.diff !== s.shiftDiff && (s.diff === 0 ? t('kasa.devirler.toplamFarkYok') : t('kasa.devirler.toplamFark', { fark: signedTL(s.diff) })),
                ])}
              </span>
              {s.note && <span className="mt-0.5 block text-pretty text-xs text-ink-2">{s.note}</span>}
            </span>
            <span className="shrink-0 text-right">
              <span className="tabular block font-semibold">{s.counted != null ? tl(s.counted) : '—'}</span>
              {s.shiftDiff != null && (
                <span className={cn('tabular block text-xs font-medium', s.shiftDiff === 0 ? 'text-success-ink' : 'text-danger-ink')}>{s.shiftDiff === 0 ? t('kasa.devirler.tuttu') : t('kasa.fark', { fark: signedTL(s.shiftDiff) })}</span>
              )}
            </span>
          </li>
        ))}
      </ul>
    </Card>
  );
}
