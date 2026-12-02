import type { ReactNode } from 'react';
import { isletmeLogosuVar } from '@shared/urun-karti';
import { useBoot } from '@/lib/boot';
import { cn } from '@/lib/cn';
import { LafMark } from './LafMark';

/**
 * İşletmenin logosu, fotoğrafsız ürün kartının yer tutucusu için: tek marka noktası. Şube siteye bağlıyken L'Af logosu,
 * soluk ve süs (okuyucuya gizli); site bağı olmayan işletmede (satılan kasa) logo yoktur ve `fallback` (bugünkü baş
 * harfler) çizilir. L'Affogato'ya özel koşul yalnız burada ve `shared/urun-karti.ts`'tedir; ileride işletmenin Asil
 * yönetim panelinden yüklediği logo bu bileşene bağlanır (KALANLAR › İşletmeye özel logo alanı), çağıranlar değişmez.
 *
 * `tone`: kategorinin rengi; harfler onunla mürekkebin karışımı olur (karttaki sahne de aynı tonda). `className`: boy
 * (yüksekliği verin, genişlik oranla gelir).
 */
export function IsletmeLogosu({ tone, className, fallback = null }: { tone?: string | null; className?: string; fallback?: ReactNode }) {
  const boot = useBoot();
  if (!isletmeLogosuVar(boot.integrations.laffogatoUrl)) return <>{fallback}</>;
  // Harfler currentColor: kategori tonunun koyu karışımı (tonsuzda soluk mürekkep); çekirdek soluk pirinç. Ton kategoriden
  // geldiği için renk sınıfla değil satır içi verilir
  return (
    <span aria-hidden="true" className="inline-grid shrink-0 place-items-center opacity-40" style={{ color: tone ? `color-mix(in oklab, ${tone} 45%, var(--ink))` : 'var(--muted)' }}>
      <LafMark className={cn('w-auto', className)} bean="var(--laf-bean)" />
    </span>
  );
}
