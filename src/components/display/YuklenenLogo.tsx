import type { CSSProperties } from 'react';
import { logoTabani } from '@shared/isletme-logosu';
import type { YukluLogo } from '@/lib/isletmeLogosu';
import { cn } from '@/lib/cn';

/** Logonun durduğu yer: kutusunun boyu ve eni CSS'te (src/styles/musteri-ekrani.css `.logo-yeri`) */
export type LogoYeri = 'orta' | 'kafe' | 'ust' | 'satir' | 'cagri';

/** Kutunun içindeki logonun ölçüsünü CSS hesaplar: oranı ve en çok büyüyeceği boy (kendi pikselinin iki katı) */
const logoOlcusu = (logo: YukluLogo) => ({ '--logo-oran': (logo.en / logo.boy).toFixed(4), '--logo-dogal': `${logo.boy * 2}px` }) as CSSProperties;

/**
 * İşletmenin yüklediği logo (shared/isletme-logosu.ts), her ekranda aynı çizim: kutusuna oranı bozulmadan sığar, taşmaz;
 * küçük logo iki kattan çok büyütülmez. Zeminde okunmayan logonun altına açık ya da mürekkep taban konur (`logoTabani`);
 * taban da kutunun içindedir. `ad`: erişilebilir adı; yanında zaten işletmenin adı yazıyorsa boş
 */
export function YuklenenLogo({ logo, yer, zeminler, ad = '', className }: { logo: YukluLogo; yer: LogoYeri; zeminler: readonly string[]; ad?: string; className?: string }) {
  return (
    <span data-isletme-logosu="" data-yer={yer} data-taban={logoTabani(logo, zeminler) ?? undefined} data-uzun={logo.en > logo.boy * 4 ? '' : undefined} className={cn('logo-yeri', className)} style={logoOlcusu(logo)}>
      <img src={logo.url} alt={ad} draggable={false} />
    </span>
  );
}
