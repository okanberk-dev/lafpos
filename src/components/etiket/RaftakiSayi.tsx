import { KOPYA_EN_COK } from '@shared/etiket';
import { Input } from '@/components/ui/Field';
import { cn } from '@/lib/cn';
import { useEtiketT } from './metin';

/**
 * Kişinin rafta saydığı etiketler: önceki sayıyı göremediği üründe (`sayiGizli`) alan boş gelir, öneri yazmaz. Boşaltılınca
 * null: sayı yeniden beklenir
 */
export function RaftakiSayi({ ad, sayi, onSayi, className }: { ad: string; sayi: number | null; onSayi: (n: number | null) => void; className?: string }) {
  const t = useEtiketT();
  return (
    <Input
      type="text"
      inputMode="numeric"
      maxLength={String(KOPYA_EN_COK).length}
      value={sayi ? String(sayi) : ''}
      onChange={(e) => {
        const n = Number(e.target.value.replace(/\D/g, ''));
        onSayi(n ? Math.min(KOPYA_EN_COK, n) : null);
      }}
      aria-label={t('etiket.raf.sayiAlani', { ad })}
      className={cn('tabular h-12 w-16 shrink-0 text-center pointer-coarse:h-12', className)}
    />
  );
}
