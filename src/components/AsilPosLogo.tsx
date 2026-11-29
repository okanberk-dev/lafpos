import { cn } from '@/lib/cn';
import { ASILPOS_ISARET } from '@/lib/imza';

/**
 * AsilPOS'un logosu (asilpos.com; kaynak `RiosenBeq/asilpos-site` src/data/mark.ts ve public/favicon.svg): 9 × 9 nokta
 * ızgarasında sivri tepeli "A", çizgisi marka turuncusu. Tek kaynak: noktalar `src/lib/imza.ts` (ASILPOS_ISARET);
 * müşteri ekranının imzası (AsilPosImza), Uzaktan'ın menü başı, giriş, İndir ve Merkez bu bileşenleri kullanır.
 * L'Af logosu işletmenin markasıdır (müşteri ekranı, fiş, çağrı ekranı, kasanın kendi rayı) ve orada kalır.
 */
export function AsilPosIsaret({ className, r = 1.6 }: { className?: string; r?: number }) {
  return (
    <svg viewBox="0 0 36 36" aria-hidden="true" className={cn('shrink-0 overflow-visible', className)}>
      {ASILPOS_ISARET.map(([x, y, bar]) => (
        <circle key={`${x}-${y}`} cx={x} cy={y} r={r} fill={bar ? 'var(--admin-primary)' : 'currentColor'} />
      ))}
    </svg>
  );
}

// Sitenin uygulama simgesinin oranları (public/favicon.svg, 64 birim): gece karosu, köşe %22, işaret karonun ~%62'si
const KARO = {
  sm: { box: 'size-8 rounded-[7px]', mark: 'size-5' },
  md: { box: 'size-11 rounded-[10px]', mark: 'size-[27px]' },
  lg: { box: 'size-12 rounded-[11px]', mark: 'size-[30px]' },
  xl: { box: 'size-24 rounded-[21px]', mark: 'size-[60px]' },
} as const;

/**
 * AsilPOS karosu: sitenin uygulama simgesi (gece zemini #050607, açık noktalar, turuncu çizgi). İki temada aynı; gecede
 * koyu yüzeyde kaybolmasın diye ince açık çizgi çizer. Boyları L'Af karosuyla (LafTile) aynı: yer değiştirince kayma yok
 */
export function AsilPosKaro({ size = 'md', className, title }: { size?: keyof typeof KARO; className?: string; title?: string }) {
  const k = KARO[size];
  return (
    <span
      role={title ? 'img' : undefined}
      aria-label={title}
      className={cn('grid shrink-0 place-items-center bg-[#050607] text-[#eef0ec] shadow-[inset_0_0_0_1px_rgb(255_255_255/0.1),0_1px_2px_rgb(13_16_18/0.25)]', k.box, className)}
    >
      <AsilPosIsaret className={k.mark} />
    </span>
  );
}
