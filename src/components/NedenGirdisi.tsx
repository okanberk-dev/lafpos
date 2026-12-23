import { forwardRef, type InputHTMLAttributes, useState } from 'react';
import { nedenGoster, nedenYaz, type NedenYazimi } from '@/lib/kafe-dil';
import { Input } from './ui/Field';

/** Nedenin en uzun hâli (sunucudaki sınır) */
const EN_UZUN = 200;

/**
 * Hazır neden düğmelerinin altındaki yazı alanı (iptal, ikram, indirim, ödenmez). `value` kayda gidecek nedendir:
 * düğmeyle seçilen kişinin dilinde görünür, elle yazılan yazıldığı gibi (docs/10-DIL.md)
 */
export const NedenGirdisi = forwardRef<HTMLInputElement, Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'> & { value: string; onChange: (neden: string) => void }>(function NedenGirdisi(
  { value, onChange, ...rest },
  ref,
) {
  const [yazim, setYazim] = useState<NedenYazimi | null>(null);
  return (
    <Input
      ref={ref}
      {...rest}
      value={nedenGoster(value, yazim)}
      onChange={(e) => {
        const r = nedenYaz(e.target.value.slice(0, EN_UZUN), value, yazim);
        setYazim(r.yazim);
        onChange(r.neden);
      }}
    />
  );
});
