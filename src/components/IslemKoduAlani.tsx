import { type Ref, useId } from 'react';
import { islemKoduBicimi, type IslemKoduBicimHatasi, islemKoduNormal } from '@shared/islem-kodu';
import type { PaymentMethodDTO } from '@shared/types';
import { Input } from '@/components/ui/Field';
import { confirmDialog } from '@/components/ui/Confirm';
import { ApiError, errorMessage, hataDegerleri } from '@/lib/api';
import { cn } from '@/lib/cn';
import { useT } from '@/lib/dil';

/**
 * Ödemede işlem kodu (KP-18; shared/islem-kodu.ts): ödeme penceresi ve açık hesap tahsilatı. Türün ayarı açılış verisinden
 * (`reference`; yalnız profili varsayılan olmayan kasada gelir): Türkiye'de alan hiç çizilmez, istekte kod gitmez.
 */

export interface IslemKoduDurumu {
  /** Bu tür kod sorar */
  sor: boolean;
  /** Normal biçimdeki kod (boşluksuz, büyük harf); yoksa '' */
  kod: string;
  /** Zorunlu ve boş */
  eksik: boolean;
  /** Biçim dışı */
  bicim: IslemKoduBicimHatasi | null;
}

export function islemKoduDurumu(method: Pick<PaymentMethodDTO, 'kind' | 'reference'> | null | undefined, metin: string): IslemKoduDurumu {
  if (!method?.reference) return { sor: false, kod: '', eksik: false, bicim: null };
  const kod = islemKoduNormal(metin);
  return { sor: true, kod, eksik: method.reference === 'zorunlu' && !kod, bicim: kod ? islemKoduBicimi(kod, method.kind) : null };
}

/** İstekte gidecek kod alanı: kod sormayan türde (Türkiye'de hep) hiçbir alan gitmez */
export function islemKoduGovdesi(d: IslemKoduDurumu, asim: boolean): { reference?: string; referenceOverride?: true } {
  if (!d.sor) return {};
  return { ...(d.kod ? { reference: d.kod } : {}), ...(asim ? { referenceOverride: true as const } : {}) };
}

/**
 * Kod ikinci kez kullanıldı (409 `reference_taken`): önceki kullanım (kod, saat, tutar, yer; yanıtın `degerler`'inden,
 * şubenin dilinde), altında öğüt ve "Yine de kullan". Değerler gelmezse sunucunun cümlesi tek başına (öğüdü içerir).
 * Onaylanırsa istek `referenceOverride` ile yinelenir; yetkisi olmayan kasiyerde yetkili PIN'i sorulur
 */
export async function yineDeKullanSor(e: unknown, t: ReturnType<typeof useT>): Promise<boolean> {
  if (!(e instanceof ApiError) || e.code !== 'reference_taken') return false;
  const onceki = t('islemKodu.onceki', hataDegerleri(e.data));
  const dolu = !/\{\w+\}/.test(onceki);
  return confirmDialog({
    title: t('islemKodu.kullanildi'),
    body: dolu ? (
      <>
        <span className="block">{onceki}</span>
        <span className="mt-2 block text-muted">{t('islemKodu.yineDeNot')}</span>
      </>
    ) : (
      <span className="block">{errorMessage(e)}</span>
    ),
    confirmLabel: t('islemKodu.yineDe'),
    cancelLabel: t('islemKodu.vazgec'),
    tone: 'primary',
    focus: 'cancel',
  });
}

/**
 * Kod alanı: M-Pesa'da "M-Pesa kodu", öbür türlerde "İşlem kodu"; isteğe bağlıysa etiketin yanında. Klavye gibi çalışan
 * okuyucu da yazar (tür seçilince odak buraya gelir; mağazanın satış ekranındaki okuyucu katmanı bu alanı kodu kendisi
 * isteyen alan sayar); Enter ödemeyi alır. Biçim hatası yazılan kod tamamlanınca
 * (alandan çıkınca ya da Enter'da) alanın altında
 */
export function IslemKoduAlani({
  method,
  value,
  onChange,
  onEnter,
  inputRef,
  showError,
  onBlur,
  className,
}: {
  method: Pick<PaymentMethodDTO, 'kind' | 'reference'>;
  value: string;
  onChange: (v: string) => void;
  onEnter?: () => void;
  inputRef?: Ref<HTMLInputElement>;
  showError?: boolean;
  onBlur?: () => void;
  className?: string;
}) {
  const t = useT();
  const id = useId();
  const d = islemKoduDurumu(method, value);
  const mobil = method.kind === 'mobil';
  const hata = showError && d.bicim ? t(d.bicim === 'mobil' ? 'islemKodu.bicim.mobil' : 'islemKodu.bicim.diger') : null;
  return (
    <div className={className}>
      <label htmlFor={id} className="mb-2 flex items-baseline gap-1.5 text-[13px] font-medium text-muted">
        {t(mobil ? 'islemKodu.alanMobil' : 'islemKodu.alan')}
        {method.reference === 'istege' && <span className="font-normal">({t('islemKodu.istege')})</span>}
      </label>
      <Input
        ref={inputRef}
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onBlur={onBlur}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' || e.repeat) return;
          e.preventDefault();
          onEnter?.();
        }}
        inputMode="text"
        autoCapitalize="characters"
        autoCorrect="off"
        spellCheck={false}
        enterKeyHint="done"
        maxLength={40}
        // Okuyucu katmanı (KP-15a, src/lib/okuyucu) bu alana dokunmaz: okutulan kod alana yazılır, satışa ürün eklenmez
        data-okuyucu-alani=""
        placeholder={mobil ? 'SLK4H7Q2XY' : undefined}
        aria-invalid={hata ? true : undefined}
        aria-describedby={`${id}-ipucu`}
        className={cn('tabular h-11 font-semibold uppercase tracking-wider pointer-coarse:h-11', hata && 'border-[var(--admin-danger)]')}
      />
      <p id={`${id}-ipucu`} role={hata ? 'alert' : undefined} className={cn('mt-1 text-xs', hata ? 'text-[var(--admin-danger-ink)]' : 'text-muted')}>
        {hata ?? t(mobil ? 'islemKodu.ipucuMobil' : 'islemKodu.ipucuKart')}
      </p>
    </div>
  );
}
