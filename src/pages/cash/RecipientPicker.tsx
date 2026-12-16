import { forwardRef } from 'react';
import { cevir } from '@shared/dil';
import { BANK_RECIPIENT, cleanRecipientName, RECIPIENT_MAX } from '@shared/teslim';
import type { BootstrapDTO } from '@shared/types';
import { Chip, Input, Label } from '@/components/ui/Field';
import type { CloseRecipient } from '@/lib/cashCount';
import { type Ceviri, useT } from '@/lib/dil';
import type { RecipientPick } from '@/lib/dayCloseDraft';

export type { RecipientPick };

/** Teslimi alabilecek hesaplar: patron ve müdür (kasiyer kasayı devrederse Kasayı devret'tir); geri kalanı Başka */
export const recipientsOf = (boot: Pick<BootstrapDTO, 'users'>) => boot.users.filter((u) => u.active && (u.role === 'patron' || u.role === 'mudur'));

/** Seçim eksik mi: hiç seçilmedi ya da "Başka"nın adı boş */
export const recipientMissing = (pick: RecipientPick, text: string) => !pick || (pick.kind === 'other' && !cleanRecipientName(text));

/** Eksik seçimin iletisi (ekranın altında, kırmızı); çeviri verilmezse Türkçe */
export const recipientMissingText = (pick: RecipientPick, t: Ceviri = (k) => cevir('tr', k)) => (pick?.kind === 'other' ? t('kasa.teslim.adYazin') : t('kasa.teslim.kimeVerdiniz'));

/**
 * Teslimin alıcısı istek gövdesinde: hesapta kimliği (ad sunucuda o anki hâliyle yazılır), Banka'da ve elle yazılanda ad.
 * Seçim yoksa null
 */
export function recipientBodyOf(pick: RecipientPick, text: string): CloseRecipient | null {
  if (!pick) return null;
  if (pick.kind === 'user') return { recipientUserId: pick.userId };
  return { recipientName: pick.kind === 'bank' ? BANK_RECIPIENT : cleanRecipientName(text) };
}

/** Seçilen alıcının görünen adı (özet ve teslim fişi); seçilmediyse null */
export function recipientLabel(pick: RecipientPick, text: string, users: { id: string; name: string }[]): string | null {
  if (!pick) return null;
  if (pick.kind === 'user') return users.find((u) => u.id === pick.userId)?.name ?? null;
  if (pick.kind === 'bank') return BANK_RECIPIENT;
  return cleanRecipientName(text) || null;
}

/**
 * Teslimde "Kime" seçimi (zorunlu): patron ve müdür hesapları, Banka ya da elle yazılan ad ("Başka"). Kasa sayfasının
 * Teslim penceresi ve gün sonunun "Devredecek nakit" adımı aynı parçayı kullanır; kural sunucuda (`recipient_required`).
 * Z raporu teslimi alıcıya göre döker, Asil yönetim paneline satırla gider
 */
export const RecipientPicker = forwardRef<
  HTMLInputElement,
  {
    users: { id: string; name: string }[];
    value: RecipientPick;
    text: string;
    onPick: (p: Exclude<RecipientPick, null>) => void;
    onText: (text: string) => void;
    error?: string | null;
    /** Başlığın kimliği (aynı ekranda iki seçici olursa ayrı) */
    id?: string;
  }
>(function RecipientPicker({ users, value, text, onPick, onText, error, id = 'teslim-kime' }, ref) {
  const t = useT();
  return (
    <div role="group" aria-labelledby={id}>
      <Label hint={t('kasa.zorunlu')}>
        <span id={id}>{t('kasa.teslim.kime')}</span>
      </Label>
      <div className="flex flex-wrap gap-2">
        {users.map((u) => (
          <Chip key={u.id} on={value?.kind === 'user' && value.userId === u.id} tone="ink" className="pointer-fine:min-h-11" onClick={() => onPick({ kind: 'user', userId: u.id })}>
            {u.name}
          </Chip>
        ))}
        {/* "Banka" kayıtta Türkçe kalır (BANK_RECIPIENT, panele gider); ekranda dilin karşılığı */}
        <Chip on={value?.kind === 'bank'} tone="ink" className="pointer-fine:min-h-11" onClick={() => onPick({ kind: 'bank' })}>
          {t('kasa.teslim.banka')}
        </Chip>
        <Chip on={value?.kind === 'other'} tone="ink" className="pointer-fine:min-h-11" onClick={() => onPick({ kind: 'other' })}>
          {t('kasa.teslim.baska')}
        </Chip>
      </div>
      {value?.kind === 'other' && (
        <Input
          ref={ref}
          value={text}
          onChange={(e) => onText(e.target.value)}
          maxLength={RECIPIENT_MAX}
          aria-label={t('kasa.teslim.alanAdi')}
          aria-invalid={!!error || undefined}
          placeholder={t('kasa.teslim.alanAdi')}
          className="mt-2"
        />
      )}
      {error && (
        <p role="alert" className="mt-1.5 text-[13px] text-danger-ink">
          {error}
        </p>
      )}
    </div>
  );
});
