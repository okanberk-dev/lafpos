import type { ReactNode } from 'react';
import { logoTabani } from '@shared/isletme-logosu';
import { isletmeLogosuVar } from '@shared/urun-karti';
import { useBoot } from '@/lib/boot';
import { cn } from '@/lib/cn';
import { useIsletmeLogosu } from '@/lib/isletmeLogosu';
import { LafMark } from './LafMark';

/** Fotoğrafsız sahnenin zemini (`--surface-2`, kategori tonuyla), açık ve koyu temada */
const SAHNE = { acik: ['#fafaf7'], koyu: ['#181b1d'] };

/**
 * İşletmenin logosu, fotoğrafsız ürün kartının yer tutucusu için: tek marka noktası. İşletme logosunu yüklediyse
 * (Yönetim › Müşteri ekranı; shared/isletme-logosu.ts) o; yoksa ya da açılamadıysa şube siteye bağlıyken L'Af logosu.
 * İkisi de soluk ve süs (okuyucuya gizli). Site bağı olmayan işletmede (satılan kasa) logo yoksa `fallback` (baş harfler)
 * çizilir. L'Affogato'ya özel koşul yalnız burada ve `shared/urun-karti.ts`'tedir; çağıranlar logonun kaynağını bilmez.
 *
 * `tone`: kategorinin rengi; harfler onunla mürekkebin karışımı olur (karttaki sahne de aynı tonda). `className`: L'Af'ın
 * boyu (yüksekliği verin, genişlik oranla gelir). Yüklenen logo renklerini korur ve sahnenin (konumlu kap) ortasında
 * kendi oranıyla durur.
 */
export function IsletmeLogosu({ tone, className, fallback = null }: { tone?: string | null; className?: string; fallback?: ReactNode }) {
  const boot = useBoot();
  const logo = useIsletmeLogosu(boot.isletmeLogosu);
  if (logo === 'bekliyor') return null;
  if (logo)
    return (
      <img
        src={logo.url}
        alt=""
        aria-hidden="true"
        draggable={false}
        data-isletme-logosu=""
        className={cn(
          'absolute inset-0 m-auto max-h-[46%] max-w-[64%] rounded-md opacity-55',
          // Zeminde okunmayan logo tabanıyla durur (beyaz logo açık sahnede, koyu logo gecede). Tabansız logo koyu sahnede
          // daha az solar: kırmızı ya da koyu yeşil logo sahnenin içinde kaybolmasın
          logoTabani(logo, SAHNE.acik) === 'koyu' && 'bg-[#0d1012] p-1 dark:bg-transparent dark:p-0',
          logoTabani(logo, SAHNE.koyu) === 'acik' ? 'dark:bg-white dark:p-1' : 'dark:opacity-80',
        )}
      />
    );
  if (!isletmeLogosuVar(boot.integrations.laffogatoUrl)) return <>{fallback}</>;
  // Harfler currentColor: kategori tonunun koyu karışımı (tonsuzda soluk mürekkep); çekirdek soluk pirinç. Ton kategoriden
  // geldiği için renk sınıfla değil satır içi verilir
  return (
    <span aria-hidden="true" className="inline-grid shrink-0 place-items-center opacity-40" style={{ color: tone ? `color-mix(in oklab, ${tone} 45%, var(--ink))` : 'var(--muted)' }}>
      <LafMark className={cn('w-auto', className)} bean="var(--laf-bean)" />
    </span>
  );
}
