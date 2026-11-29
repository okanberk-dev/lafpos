import { cn } from '@/lib/cn';
import { ASILPOS_IMZA, ASILPOS_ISARET } from '@/lib/imza';

/**
 * Asil Pos imzası: küçük işaret (nokta matrisli "A"; noktalar yazının renginde, çizgisi marka turuncusu) ve yanında
 * "Asil Pos · asilpos.com". Müşteriye görünen ekranların köşesinde küçük ve soluk durur; rengi ve boyu çağıran verir
 * (`className`). Dokunulmaz, kalıcıdır (src/lib/imza.ts)
 */
export function AsilPosImza({ className }: { className?: string }) {
  return (
    <span className={cn('pointer-events-none inline-flex items-center gap-[0.45em] whitespace-nowrap font-medium tracking-wide', className)}>
      <svg viewBox="0 0 36 36" aria-hidden="true" className="size-[1.2em] shrink-0">
        {ASILPOS_ISARET.map(([x, y, bar]) => (
          <circle key={`${x}-${y}`} cx={x} cy={y} r={1.9} fill={bar ? 'var(--admin-primary)' : 'currentColor'} />
        ))}
      </svg>
      {ASILPOS_IMZA}
    </span>
  );
}
