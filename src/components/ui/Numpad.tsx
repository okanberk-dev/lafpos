import { ArrowUpRight, Delete } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { paraKesri } from '@shared/money';
import { cn } from '@/lib/cn';
import { useT } from '@/lib/dil';
import { isTopLayer, isTypingTarget } from '@/lib/focus';
import { numpadKeyOf } from '@/lib/numpad';

export { applyNumpadKey } from '@/lib/numpad';

interface NumpadProps {
  onKey: (key: string) => void;
  /** "," tuşu (tutar girişi) ya da "00" (hızlı tutar) gösterilsin mi */
  decimal?: boolean;
  doubleZero?: boolean;
  className?: string;
  /** sm: sıkı (ödeme penceresi; 44 px tuş), md: 48, lg: 64 */
  size?: 'sm' | 'md' | 'lg';
  /**
   * Son hücrede birincil onay tuşu (giriş ekranı: "Giriş"). Verilince alt sıra "⌫ · 0 · onay" olur; "," ve "00"
   * gösterilmez. Kitin ana düğmesi: mürekkep, sağda turuncu ok halkası. Devre dışıyken gri zemin ve soluk ama okunur yazı
   * (5.4:1), halka gri
   */
  confirm?: { label: string; disabled?: boolean; onPress: () => void };
  /**
   * Fiziksel klavye de girsin (kasa bilgisayarı): rakamlar, "," ve sayısal tuş takımının ondalığı, Backspace, Delete,
   * Enter (`confirm` ya da `onEnter`; ikisi de yoksa Enter tuş takımında hiçbir şey yapmaz). Yazı alanı odaktayken ve
   * üstte başka pencere açıkken dinlemez
   */
  keyboard?: boolean;
  onEnter?: () => void;
}

/** Dokunmatik sayı tuş takımı. Tuşlar: 0-9, ",", "00", "back", "clear". */
export function Numpad({ onKey, decimal: tutar, doubleZero: ciftSifir, className, size = 'lg', confirm, keyboard, onEnter }: NumpadProps) {
  const root = useRef<HTMLDivElement>(null);
  // Kesirsiz para biriminde (tam şilin) tutar tuş takımında "," yok, yerinde "00"; Türk lirasında bugünkü gibi
  const decimal = tutar && paraKesri() > 0;
  const doubleZero = ciftSifir || (tutar && !decimal);
  const t = useT();
  const keys = confirm ? ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'back', '0', 'ok'] : ['1', '2', '3', '4', '5', '6', '7', '8', '9', decimal ? ',' : doubleZero ? '00' : 'clear', '0', 'back'];
  useNumpadKeys({
    enabled: !!keyboard,
    root,
    decimal,
    onKey,
    onEnter: confirm ? () => !confirm.disabled && confirm.onPress() : onEnter,
  });
  return (
    // Pano tuşları: açık gri yumuşak karo (köşe 18, kenarsız), rakam kalın; onay tuşu mürekkep dolgu ve ok halkalı
    <div ref={root} data-numpad-enter="" className={cn('grid grid-cols-3 gap-2', className)}>
      {keys.map((k) => {
        if (k === 'ok' && confirm) {
          return (
            <button
              key={k}
              type="button"
              disabled={confirm.disabled}
              onClick={confirm.onPress}
              className={cn(
                'inline-flex items-center justify-between gap-2 rounded-2xl bg-[var(--admin-ink-fill)] pl-4 pr-2 text-base font-semibold text-[var(--admin-on-ink)] transition-[background-color,transform] duration-150 hover:bg-[var(--admin-ink-fill-hover)] active:scale-[0.97] motion-reduce:active:scale-100 disabled:bg-surface-3 disabled:text-muted disabled:active:scale-100',
                size === 'lg' ? 'h-16 [--ring:2.25rem]' : size === 'sm' ? 'h-11 [--ring:1.75rem]' : 'h-12 [--ring:1.75rem]',
                // 360 px'ten dar telefonda tuş ~80 px: yazı ve ok halkası birlikte sığmaz, halka çekilir, yazı ortalanır
                // Uzun yazıda ("Approve") dar pencerenin tuşunda da öyle: halka tuşun dışına taşardı
                confirm.label.length > 6 && 'justify-center px-2 [&>.lp-ring]:hidden',
                'max-[22.49rem]:justify-center max-[22.49rem]:px-2 max-[22.49rem]:[&>.lp-ring]:hidden',
              )}
            >
              {confirm.label}
              <span aria-hidden="true" className="lp-ring">
                <ArrowUpRight />
              </span>
            </button>
          );
        }
        return (
          <button
            key={k}
            type="button"
            onClick={() => onKey(k)}
            aria-label={k === 'back' ? t('numpad.geriSil') : undefined}
            className={cn(
              'tabular rounded-2xl bg-surface-2 font-headline font-semibold text-ink ring-1 ring-inset ring-transparent transition-[background-color,transform,box-shadow] duration-150 hover:bg-surface-3 hover:ring-[var(--admin-primary-line)] active:scale-[0.97] active:bg-surface-3 motion-reduce:active:scale-100 dark:ring-[var(--admin-border)]',
              size === 'lg' ? 'h-16 text-[28px]' : size === 'sm' ? 'h-11 text-[20px]' : 'h-12 text-[22px]',
              k === 'clear' && 'font-sans text-[15px] font-medium text-ink-2',
            )}
          >
            {/* "Temizle" hepsini siler; ⌫ tek rakam (ikisi de "Sil" diye okunup karışmasın) */}
            {k === 'back' ? <Delete aria-hidden="true" className="mx-auto size-5" /> : k === 'clear' ? t('numpad.temizle') : k}
          </button>
        );
      })}
    </div>
  );
}

/**
 * Tuş takımına fiziksel klavyeden giriş: 0-9 → rakam, "," ve sayısal tuş takımının ondalık tuşu → "," (`decimal`;
 * ana sıradaki "." binlik ayırıcıdır, yok sayılır), Backspace → "back", Delete → "clear", Enter → `onEnter`. Odak bir
 * yazı alanındaysa, Ctrl/⌘/Alt basılıysa ya da `root` en üst katmanda değilse (üstte onay penceresi açık) dinlemez.
 * Numpad'in `keyboard` prop'u bunu kendisi kurar; tuş takımı ekranda yokken de girilecekse (kasa açılış nakdi) sayfa
 * doğrudan çağırır.
 */
export function useNumpadKeys({
  enabled = true,
  root,
  decimal,
  onKey,
  onEnter,
}: {
  enabled?: boolean;
  root?: React.RefObject<HTMLElement | null>;
  decimal?: boolean;
  onKey: (key: string) => void;
  onEnter?: () => void;
}) {
  const latest = useRef({ onKey, onEnter, decimal });
  useEffect(() => {
    latest.current = { onKey, onEnter, decimal };
  });
  useEffect(() => {
    if (!enabled) return;
    const onDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || isTypingTarget(e.target)) return;
      if (root && !isTopLayer(root.current)) return;
      const { onKey: key, onEnter: enter, decimal: dec } = latest.current;
      const action = numpadKeyOf(e, dec);
      if (!action) return;
      if (action.type === 'enter') {
        // Tuş takımının kendi tuşu ya da tutar alanı (`data-numpad-enter`) farede tıklanıp odakta kaldıysa Enter onu
        // yeniden basmaz (son rakam yinelenmez: %10 → %100): onay varsa onaylar, yoksa hiçbir şey yapmaz
        const inPad = e.target instanceof Element && !!e.target.closest('[data-numpad-enter]');
        if (!enter) {
          if (inPad) e.preventDefault();
          return;
        }
        // Odaktaki başka düğmenin kendi Enter'ı (Vazgeç, Kapat) tuş takımını onaylamasın
        if ((e.target instanceof HTMLButtonElement || e.target instanceof HTMLAnchorElement) && !inPad) return;
        e.preventDefault();
        // Basılı tutulan Enter tekrar etmez (ödeme, kasa hareketi iki kez gitmesin)
        if (!e.repeat) enter();
        return;
      }
      e.preventDefault();
      if (action.type === 'key') key(action.key);
    };
    window.addEventListener('keydown', onDown);
    return () => window.removeEventListener('keydown', onDown);
  }, [enabled, root]);
}

/**
 * PIN noktaları (giriş ekranı, yetkili onayı): dolu koyu; boş zorunlu hane (ilk `min`) alan kenarı renginde halka
 * (kartta 3.6:1, gün ışığında da kaç hane gerektiği okunur); isteğe bağlı boş haneler soluk. Kaç hane girildiği
 * ekran okuyucuya söylenir.
 */
export function PinDots({ length = 6, filled, min = 4, className }: { length?: number; filled: number; min?: number; className?: string }) {
  const t = useT();
  return (
    <div role="status" aria-live="polite" aria-label={t('numpad.hane', { sayi: filled })} className={cn('flex justify-center gap-3', className)}>
      {Array.from({ length }, (_, i) => (
        <span
          key={i}
          aria-hidden="true"
          className={cn(
            'size-3 rounded-full transition-[background-color,transform,opacity] duration-150',
            i < filled ? 'scale-110 bg-ink' : i < min ? 'bg-surface ring-[1.5px] ring-inset ring-[var(--admin-border-field)]' : 'bg-surface-3 opacity-60 ring-1 ring-inset ring-[var(--admin-border-strong)]',
          )}
        />
      ))}
    </div>
  );
}
