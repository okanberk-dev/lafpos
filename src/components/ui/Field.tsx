import { AlertCircle, Check, Minus, Plus, Search, Trash2, X } from 'lucide-react';
import {
  cloneElement,
  forwardRef,
  isValidElement,
  type InputHTMLAttributes,
  type ReactElement,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';
import { cn } from '@/lib/cn';
import { useT } from '@/lib/dil';
import { isFinePointer } from '@/lib/hooks';

/**
 * Alanın dört durumu (pano): dinlenme (alan kenarı 3:1, çok hafif gölge), odak (turuncu kenar ve 3 px yumuşak turuncu
 * hâle), hatalı (`aria-invalid`: kırmızı kenar ve açık kırmızı hâle), devre dışı (soluk, zemin gri). Köşe 12; arama
 * alanı da 12. Hata `Field error` ile verilince alana kendiliğinden geçer.
 */
const base =
  'w-full rounded-xl border border-line-strong bg-surface px-3.5 text-sm pointer-coarse:text-[15px] text-ink placeholder:text-muted outline-none shadow-[var(--shadow-control)] transition-[border-color,box-shadow,background-color] duration-150 hover:border-[var(--admin-text-mute)] focus:border-[var(--admin-primary)] focus:shadow-[0_0_0_3px_var(--admin-primary-soft)] aria-invalid:border-[var(--admin-danger)] aria-invalid:hover:border-[var(--admin-danger)] aria-invalid:focus:border-[var(--admin-danger)] aria-invalid:focus:shadow-[0_0_0_3px_var(--admin-danger-soft)] [[data-invalid]_&]:border-[var(--admin-danger)] disabled:cursor-not-allowed disabled:bg-surface-2 disabled:opacity-60 disabled:shadow-none disabled:hover:border-line-strong [[data-area=admin]_&]:text-sm';

/** Alanla aynı görünümde kullanılan tek seferlik input'lar için (dışarıdan `className` ile) */
export const fieldClass = base;

/** Form etiketi: tek ölçek (13 px, orta kalınlık); ipucu sağda 12 px gri ("zorunlu", "boşsa sınırsız") */
export function Label({ children, hint, className }: { children: ReactNode; hint?: ReactNode; className?: string }) {
  return (
    // Dar alanda ipucu etiketi ezmez, alta iner; kısa ipucu ("5–120", "zorunlu") tek parça kalır
    <span className={cn('mb-1.5 flex flex-wrap items-baseline justify-between gap-x-2 text-[13px] font-semibold text-ink', className)}>
      <span className="min-w-0">{children}</span>
      {hint && <span className={cn('text-xs font-normal text-muted', typeof hint === 'string' && hint.length <= 16 && 'whitespace-nowrap')}>{hint}</span>}
    </span>
  );
}

/**
 * Etiketli alan. `error` verilince alan kırmızı kenar alır, ekran okuyucuya bağlanır (`aria-invalid`,
 * `aria-describedby`) ve ileti alanın hemen altında duyurulur. `required` ipucu yoksa "zorunlu" yazar:
 * zorunlu alanı eksik formda düğme sessizce soluk kalmaz, gönderince bu ileti gösterilir.
 * Kısa ipucu (16 karaktere kadar: "zorunlu", "düğme ve fişte") etiketin sağında; uzunu ("boşsa takip edilmez")
 * alanın altında yardım metni olur: etiket satırı hep tek satır kalır, iki sütunlu formda yan yana alanlar hizalı
 * durur. Yardım metni alanın açıklamasıdır (`aria-describedby`), adına karışmaz.
 * İçinde düğmesi olan denetim (şifre kutusunun göz düğmesi) `labelOutside` işaretini taşır: o zaman `<label>` yalnız
 * etiketin yazısını sarar ve alana `for` ile bağlanır. Düğme etiketin içinde kalsaydı adı alanın adına karışırdı
 * ("Parola Parolayı göster").
 */
export function Field({
  label,
  hint,
  error,
  required,
  children,
  className,
}: {
  label?: ReactNode;
  hint?: ReactNode;
  error?: string | null;
  required?: boolean;
  children: ReactNode;
  className?: string;
}) {
  const errorId = useId();
  const hintId = useId();
  const controlId = useId();
  const t = useT();
  const help = typeof hint === 'string' && hint.length > 16 ? hint : null;
  const requiredHint = required ? t('ui.zorunlu') : undefined;
  let control = children;
  // Alanın kendisine (Input, Select, NumberInput ya da yerli input) aria-invalid ve açıklama geçer; alan bir kabın
  // içindeyse kenarı sarmalayıcıdaki data-invalid boyar. Sarmalayıcı hata yokken de durur: hata çıkıp kaybolunca ağaç
  // değişmesin, alan yeniden kurulup yazarken odağı kaybetmesin
  const el = isValidElement(children) ? (children as ReactElement<{ id?: string; 'aria-invalid'?: boolean; 'aria-describedby'?: string }>) : null;
  const own = !!el && (typeof el.type !== 'string' || ['input', 'select', 'textarea'].includes(el.type));
  // Denetim kendi düğmesini taşıyor (şifre kutusu): etiket yalnız yazıyı sarar, alana for ile bağlanır. Bileşen burada
  // içe aktarılmaz (işaretle tanınır): şifre kutusu ana pakete inmez, kullanan ekranla gelir
  const outside = !!el && typeof el.type !== 'string' && !!(el.type as { labelOutside?: boolean }).labelOutside;
  const inputId = outside ? (el.props.id ?? controlId) : undefined;
  // Yardım metni yalnız özniteliği alana kesin ulaştıran denetime bağlanır (yerli alan ya da kitin alanı); sayfanın
  // kendi sarmalayıcısında (ör. satır listesi) etiketin metni olarak kalır, kaybolmaz
  const describes = !!help && !!el && (typeof el.type === 'string' ? own : outside || el.type === Input || el.type === Textarea || el.type === Select || el.type === NumberInput);
  if (el && own && (error || describes || outside)) {
    control = cloneElement(el, {
      ...(outside ? { id: inputId } : {}),
      ...(error ? { 'aria-invalid': true } : {}),
      'aria-describedby': [el.props['aria-describedby'], describes && hintId, error && errorId].filter(Boolean).join(' ') || undefined,
    });
  }
  const Root = outside ? 'div' : 'label';
  return (
    <Root className={cn('block', className)}>
      {label &&
        (outside ? (
          <label htmlFor={inputId} className="block">
            <Label hint={help ? requiredHint : (hint ?? requiredHint)}>{label}</Label>
          </label>
        ) : (
          <Label hint={help ? requiredHint : (hint ?? requiredHint)}>{label}</Label>
        ))}
      <span data-invalid={error ? '' : undefined} className="contents">
        {control}
      </span>
      {/* Alana bağlı açıklama adın parçası olmaz (etiketin içinde dursa da): ekran okuyucu bir kez, açıklama olarak okur */}
      {help && (
        <span id={hintId} aria-hidden={describes || undefined} className="mt-1.5 block text-pretty text-xs leading-4 text-muted">
          {help}
        </span>
      )}
      {error && (
        <span id={errorId} role="alert" className="mt-1.5 flex items-start gap-1 text-[13px] leading-5 text-[var(--admin-danger-ink)]">
          <AlertCircle aria-hidden="true" className="mt-[3px] size-3.5 shrink-0" />
          {error}
        </span>
      )}
    </Root>
  );
}

/** Kasa alanları müşteri verisi taşır: tarayıcı önceki müşterileri önermesin diye varsayılan `autoComplete="off"` */
export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function Input({ className, autoComplete = 'off', ...rest }, ref) {
  return <input ref={ref} autoComplete={autoComplete} className={cn(base, 'h-10 pointer-coarse:h-11 [[data-area=admin]_&]:pointer-fine:h-9', className)} {...rest} />;
});

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(function Textarea({ className, ...rest }, ref) {
  // Yalnız dikeyde büyür: yan tutamaç alanı pencereden ya da çekmeceden taşırmasın
  return <textarea ref={ref} className={cn(base, 'min-h-20 resize-y py-2.5', className)} {...rest} />;
});

/**
 * Açılır liste (Keel `.k-select`, keel.css): kapalıyken alanla aynı (ok sağda), açılınca tablette ve bilgisayarda Keel'in
 * yüzen yüzeyi (köşe 14, satır 40 / dokunmatikte 44, seçili satır kalın ve tikli); telefonda işletim sisteminin listesi
 */
export function Select({ className, children, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select className={cn(base, 'k-select select-arrow h-10 pointer-coarse:h-11 [[data-area=admin]_&]:pointer-fine:h-9 bg-[length:16px] bg-[right_12px_center] bg-no-repeat pr-9', className)} {...rest}>
      {children}
    </select>
  );
}

/**
 * Arama alanı (ürün, müşteri, menü, rapor): büyüteç solda, yazınca sağda "Aramayı temizle", Escape de temizler.
 * Tarayıcı geçmiş aramaları önermez, yazım denetimi yok. `label` ekran okuyucu için zorunlu (görünmez).
 */
export const SearchInput = forwardRef<
  HTMLInputElement,
  Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type'> & {
    value: string;
    onChange: (v: string) => void;
    label: string;
    wrapperClassName?: string;
    /** Araç çubuğunda fareyle 36 px (yönetimde her zaman); dokunmatikte 44 kalır */
    dense?: boolean;
  }
>(function SearchInput({ value, onChange, label, className, wrapperClassName, dense, onKeyDown, ...rest }, ref) {
  // Temizle düğmesi basılınca DOM'dan kalkar: odak alana döner (body'ye düşüp yazılan kaybolmasın, Tab pencereden kaçmasın)
  const inner = useRef<HTMLInputElement | null>(null);
  const t = useT();
  const setRef = (el: HTMLInputElement | null) => {
    inner.current = el;
    if (typeof ref === 'function') ref(el);
    else if (ref) ref.current = el;
  };
  return (
    <label className={cn('relative block min-w-0', wrapperClassName)}>
      <span className="sr-only">{label}</span>
      <Search aria-hidden="true" className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted" />
      <input
        ref={setRef}
        type="search"
        inputMode="search"
        enterKeyHint="search"
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && value) {
            e.preventDefault();
            e.stopPropagation();
            onChange('');
          }
          onKeyDown?.(e);
        }}
        className={cn(base, 'h-10 pointer-coarse:h-11 pl-10 pr-10 pointer-coarse:pr-11 [&::-webkit-search-cancel-button]:appearance-none [[data-area=admin]_&]:pointer-fine:h-9 [[data-area=admin]_&]:pointer-fine:pr-9', dense && 'pointer-fine:h-9 pointer-fine:pr-9', className)}
        {...rest}
      />
      {value && (
        <button
          type="button"
          aria-label={t('ui.aramayiTemizle')}
          title={t('ui.aramayiTemizle')}
          onClick={(e) => {
            onChange('');
            // Fareyle odak alana döner (yeniden yazılır). Dokunmatikte alana odak ekran klavyesini açıp ızgarayı örterdi:
            // kalkan düğmenin odağı sayfaya düşmesin diye kapsayan pencereye verilir (Tab sırası pencerede kalır)
            if (isFinePointer()) inner.current?.focus();
            else {
              const host = e.currentTarget.closest<HTMLElement>('[role=dialog][tabindex]');
              if (host) host.focus({ preventScroll: true });
              else e.currentTarget.blur();
            }
          }}
          className={cn('group/clear absolute right-0 top-1/2 grid size-10 pointer-coarse:size-11 -translate-y-1/2 place-items-center rounded-xl text-muted hover:text-ink [[data-area=admin]_&]:pointer-fine:size-9', dense && 'pointer-fine:size-9')}
        >
          {/* Temizle: küçük yumuşak daire içinde çarpı; dokunma alanı düğmenin tamamı */}
          <span aria-hidden="true" className="grid size-5 place-items-center rounded-full bg-surface-3 transition-colors duration-150 group-hover/clear:bg-[var(--admin-border-strong)]">
            <X className="size-3 stroke-[2.5]" />
          </span>
        </button>
      )}
    </label>
  );
});

/**
 * Sayı alanı (dakika, adet, yüzde; `decimals` ile ondalık): yazarken serbest (silinip yeniden yazılabilir), alandan çıkınca ya da
 * Enter'da sınırlara sıkıştırılıp `onCommit` çağrılır. Döndürücü oklar yok, rakam sağa yaslı.
 * `commitOnChange`: sınırlar içindeki her geçerli tuşta da `onCommit` (taslak sıkıştırılmaz). Kaydet düğmesi
 * "değişiklik var"a bağlı formda (Ayarlar) yazıp hemen Kaydet'e basınca ilk dokunuş boşa gitmesin diye.
 */
export function NumberInput({
  value,
  onCommit,
  min,
  max,
  fallback,
  commitOnChange,
  clampOnChange,
  decimals = 0,
  className,
  ...rest
}: Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type' | 'min' | 'max'> & {
  value: number;
  onCommit: (v: number) => void;
  min?: number;
  max?: number;
  /** Boş bırakılınca konacak değer (yoksa önceki değer) */
  fallback?: number;
  commitOnChange?: boolean;
  /** `commitOnChange` ile: yazarken `max`'ı aşan sayı `max` olarak kaydedilir (taslak alandan çıkınca düzelir) */
  clampOnChange?: boolean;
  /** Ondalık hane (yüzde komisyon gibi); varsayılan tam sayı. Virgül ya da nokta kabul edilir, virgülle gösterilir */
  decimals?: number;
}) {
  const show = (n: number) => (decimals ? String(n).replace('.', ',') : String(n));
  const [draft, setDraft] = useState(show(value));
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setDraft(show(value));
    // show yalnız decimals'a bağlı; değer değişince taslak yenilenir
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  const parse = (text: string) => Number(text.replace(',', '.'));
  const round = (n: number) => (decimals ? Math.round(n * 10 ** decimals) / 10 ** decimals : Math.round(n));
  const commit = () => {
    const raw = draft.trim() === '' ? (fallback ?? value) : parse(draft);
    let n = Number.isFinite(raw) ? round(raw) : value;
    if (min != null) n = Math.max(min, n);
    if (max != null) n = Math.min(max, n);
    setDraft(show(n));
    if (n !== value) onCommit(n);
  };
  const change = (text: string) => {
    const next = decimals ? text.replace(/[^0-9.,]/g, '') : text.replace(/[^0-9]/g, '');
    setDraft(next);
    if (!commitOnChange || next === '') return;
    let n = parse(next);
    if (clampOnChange && max != null && n > max) n = max;
    // Yazarken sınır dışı ara değer (ör. en az 5 iken "1") kaydedilmez; alandan çıkınca sıkıştırılır
    if (Number.isFinite(n) && n === round(n) && (min == null || n >= min) && (max == null || n <= max) && n !== value) onCommit(n);
  };
  return (
    <Input
      type="text"
      inputMode={decimals ? 'decimal' : 'numeric'}
      pattern={decimals ? undefined : '[0-9]*'}
      value={draft}
      onChange={(e) => change(e.target.value)}
      onFocus={() => {
        focused.current = true;
      }}
      onBlur={() => {
        focused.current = false;
        commit();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') commit();
      }}
      className={cn('tabular text-right', className)}
      {...rest}
    />
  );
}

/**
 * Anahtar: etiket sola yaslı (çok satırda da), isteğe bağlı 12 px ipucu ikinci satır; anahtarın kendisi üstte hizalı.
 * `block`: satır boyu, etiket solda tam genişlik, anahtar sağda (ayar listeleri, dar ekrandaki uzun metin).
 */
export function Toggle({
  checked,
  onChange,
  label,
  hint,
  disabled,
  className,
  block,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label?: ReactNode;
  hint?: ReactNode;
  disabled?: boolean;
  className?: string;
  block?: boolean;
}) {
  const track = (
    // Keel anahtarı (sahibin örneği, 26 Kas 2026): açıkken marka turuncusu (etkin durum), kapalıyken gri (alan kenarı,
    // 3:1); beyaz top yumuşak gölgeli, açıkken içinde mürekkep tik (durum yalnız renge kalmaz)
    <span className={cn('relative mt-px h-[26px] w-[46px] shrink-0 rounded-full transition-colors duration-200', checked ? 'bg-[var(--admin-primary)] group-hover:bg-[var(--admin-primary-hover)]' : 'bg-[var(--admin-border-field)] group-hover:bg-[var(--admin-text-mute)]')}>
      <span
        className={cn(
          'absolute left-[3px] top-[3px] grid size-5 place-items-center rounded-full bg-white shadow-[0_1px_3px_rgb(13_16_18/0.3)] transition-transform duration-200 ease-out motion-reduce:transition-none',
          checked && 'translate-x-5',
        )}
      >
        {checked && <Check aria-hidden="true" className="size-3 stroke-[3] text-[var(--k-on-accent)]" />}
      </span>
    </span>
  );
  const text = label && (
    <span className="min-w-0 flex-1 pt-[3px] leading-5 text-ink [[data-area=admin]_&]:pt-0.5">
      <span className="block">{label}</span>
      {hint && <span className="mt-0.5 block text-xs leading-4 text-muted">{hint}</span>}
    </span>
  );
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        'group inline-flex min-h-11 max-w-full items-start gap-3 text-left text-[15px] disabled:cursor-not-allowed disabled:opacity-50 pointer-fine:min-h-0 [[data-area=admin]_&]:text-sm',
        !!label && 'py-0.5',
        block && 'flex w-full justify-between',
        className,
      )}
    >
      {block ? (
        <>
          {text}
          {track}
        </>
      ) : (
        <>
          {track}
          {text}
        </>
      )}
    </button>
  );
}

/** Adet seçicinin tuşu: basılı ton, sınırda soluk; boyu ve köşesi aşağıda */
const STEP = 'grid place-items-center rounded-[999px] bg-surface text-ink shadow-[var(--shadow-control)] transition-colors duration-150 hover:bg-surface-2 active:bg-press disabled:cursor-not-allowed disabled:opacity-40 disabled:shadow-none disabled:hover:bg-surface dark:bg-[var(--surface-raised)]';
/** Sade adet seçicinin tuşu (sepet satırı): ince çerçeveli boş daire, gölgesiz; üstüne gelince çok açık gri */
const QUIET_STEP = 'grid place-items-center rounded-[999px] border border-[var(--admin-border)] bg-transparent text-ink-2 transition-colors duration-150 hover:border-[var(--admin-border-strong)] hover:bg-hover hover:text-ink active:bg-press disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent';

/**
 * Adet seçici (kasada tek): adisyonun gönderilmemiş satırı, seçenek sayacı (şeker, ekstra shot), seçenek penceresinin
 * ve kalem penceresinin adedi, ödemede kalem seç ve paylaş, hesabı böl. − değer + tek grupta: alan kenarı, köşe 14;
 * tuşlar dokunmatikte 44, farede 36 px, rakam 15 px; sınırda tuş kapanır. `label` grubun adı ("Adet", "Ekstra shot").
 * `onRemove`: en küçük adette eksi kırmızı çöp kutusu olur ("Kaldır"). `size="lg"`: tek değerli pencere (Kişi
 * sayısı), köşe 20, tuşlar 56 px (farede de), rakam Gabarito 48 px. Değer eksinin hemen ardındaki yazıdır
 * (e2e/flows.mjs onu Azalt'ın kardeşinden okur).
 */
export function Stepper({
  value,
  onChange,
  min = 0,
  max = 99,
  label,
  onRemove,
  disabledUp,
  size = 'md',
  quiet,
  className,
}: {
  value: number;
  onChange: (n: number) => void;
  min?: number;
  max?: number;
  /** Grubun adı (ekran okuyucu): "Adet", "Ekstra shot", "Kişi" */
  label?: string;
  onRemove?: () => void;
  /** Artırma kapalı (seçenek tükendi) */
  disabledUp?: boolean;
  size?: 'md' | 'lg';
  /** Sade (adisyonun sepet satırı): ray yok, eksi ve artı ince çerçeveli boş daire, çöp soluk (üstüne gelince kırmızı) */
  quiet?: boolean;
  className?: string;
}) {
  // Adlar ekranın dilinde (KS07); grubun adı verilmezse "Adet"
  const t = useT();
  const removes = !!onRemove && value <= Math.max(min, 1);
  const lg = size === 'lg';
  const key = cn(quiet ? QUIET_STEP : STEP, lg ? 'size-14' : quiet ? 'size-11 pointer-fine:size-8' : 'size-11 pointer-fine:size-[34px]');
  const icon = lg ? 'size-6' : 'size-4';
  return (
    // Pano: açık gri hap ray (segmentin rayı), içinde beyaz yuvarlak eksi ve artı, ortada kalın rakam
    <div role="group" aria-label={label ?? t('ui.adet')} className={cn('inline-flex shrink-0 items-center gap-0.5', !quiet && 'rounded-[999px] border border-[var(--admin-border)] bg-surface-2 p-[3px]', className)}>
      <button
        type="button"
        aria-label={removes ? t('ui.kaldir') : t('ui.azalt')}
        disabled={!removes && value <= min}
        onClick={() => (removes ? onRemove?.() : onChange(Math.max(min, value - 1)))}
        className={cn(key, quiet && removes && 'hover:text-[var(--admin-danger-ink)]')}
      >
        {removes ? <Trash2 aria-hidden="true" className={cn(icon, !quiet && 'text-[var(--admin-danger-ink)]')} /> : <Minus aria-hidden="true" className={icon} />}
      </button>
      <span aria-live="polite" className={cn('tabular text-center font-semibold', lg ? 'min-w-16 px-1 font-headline text-5xl' : 'min-w-8 px-0.5 text-[15px]')}>
        {value}
      </span>
      <button type="button" aria-label={t('ui.artir')} disabled={disabledUp || value >= max} onClick={() => onChange(Math.min(max, value + 1))} className={key}>
        <Plus aria-hidden="true" className={icon} />
      </button>
    </div>
  );
}

/**
 * Seçim çipi (kitin .chip'i): beyaz hap, ince kenar, üstüne gelince kenar mürekkep; seçili mürekkep dolgu, açık yazı.
 * `aria-pressed`; dokunmatikte 44, farede 36 px. İki aile aynı görünür, `ink` (hazır neden ya da süre: iptal, ikram,
 * hazırlık süresi) ayrıca tik taşır. Sarı durum rengidir, seçim rengi değil (DESIGN §5: seçim mürekkep)
 */
export function Chip({
  on,
  onClick,
  children,
  tone = 'primary',
  disabled,
  className,
}: {
  on: boolean;
  onClick: () => void;
  children: ReactNode;
  tone?: 'primary' | 'ink';
  disabled?: boolean;
  className?: string;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        'inline-flex min-h-11 items-center justify-center gap-1.5 rounded-[var(--r-btn)] border px-3.5 text-sm transition-[color,background-color,border-color,box-shadow] duration-150 disabled:cursor-not-allowed disabled:opacity-50 pointer-fine:min-h-9 [[data-area=admin]_&]:text-[13px]',
        on
          ? 'border-[var(--admin-ink-fill)] bg-[var(--admin-ink-fill)] font-semibold text-[var(--admin-on-ink)] shadow-[var(--shadow-action)]'
          : cn('border-[var(--admin-border-strong)] bg-surface font-medium text-[var(--admin-text-soft)] shadow-[var(--shadow-control)] hover:border-[var(--admin-border-field)] hover:bg-surface-2 hover:text-[var(--admin-text)] active:bg-press', tone === 'ink' && 'text-ink-2'),
        className,
      )}
    >
      {tone === 'ink' && on && <Check aria-hidden="true" className="size-3.5 shrink-0" />}
      {children}
    </button>
  );
}

/**
 * Yan yana seçenek düğmeleri (ödeme yolu, kasa sekmesi; Keel `.k-seg`): saydam mürekkep ray, seçili beyaz başparmak ve
 * hafif gölge (sahibin örnekleri, 26 Kas 2026); köşeler eş merkezli (başparmak 12, ray 15; `wrap` modunda ray 18). Hap odağı rayın içinde çizilir (kaydırmalı ray dış halkayı
 * kırpar). `label` grubu adlandırır.
 * Kısa etiketler tek satırda kalır, sığmazsa ray kayar. `wrap`: uzun etiketli seçenekler (yazarkasa bağlantısı ve
 * ödeme yeri) rayı tam genişlikte eşit böler, etiket kendi içinde kırılır, telefonda alt alta dizilir; hiçbiri gizli
 * kaydırıcıda kalmaz.
 */
export function Segmented<T extends string>({
  value,
  onChange,
  options,
  className,
  size = 'md',
  label,
  wrap,
  disabled,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: ReactNode }[];
  className?: string;
  size?: 'sm' | 'md';
  label?: string;
  wrap?: boolean;
  disabled?: boolean;
}) {
  return (
    <div
      role={label ? 'group' : undefined}
      aria-label={label}
      // Keel segmenti (.k-seg, keel.css): saydam mürekkep ray, seçili beyaz başparmak; uzun seçenekte (wrap) ray kart köşesinde
      className={cn('k-seg', wrap ? 'flex w-full rounded-[var(--r-card)] max-sm:flex-col' : 'no-scrollbar inline-flex max-w-full overflow-x-auto', className)}
    >
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          disabled={disabled}
          onClick={() => onChange(o.value)}
          aria-pressed={value === o.value}
          className={cn(
            'k-seg-opt',
            disabled && 'pointer-events-none opacity-50',
            wrap ? 'rounded-[0.875rem]' : 'rounded-[var(--r-segment)]',
            wrap ? 'min-w-0 flex-1 whitespace-normal py-1.5 text-center leading-snug max-sm:flex-auto' : 'shrink-0',
            'pointer-coarse:min-h-11',
            size === 'sm' ? 'min-h-7 px-2.5 text-xs' : 'min-h-[2.125rem] text-sm [[data-area=admin]_&]:text-[13px] [[data-area=admin]_&]:pointer-fine:min-h-[1.875rem]',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
