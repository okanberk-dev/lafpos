import { ArrowUpRight } from 'lucide-react';
import { useT } from '@/lib/dil';

/**
 * Uzaktan görünümün örnek veri şeridi (29 Kas 2026, sahibin isteği: "demo veriler yazan kısmı, arka planını da daha
 * estetik tasarla"): camgöbeği uyarı kutusu değil, kartın dilinde sakin bir şerit. Kartın yüzeyi ve saç teli (telefonda
 * tam en, altta çizgi; genişte köşesi kartın köşesi), başında yumuşak turuncu "Demo" hapı (canlı nokta), mürekkep
 * "Örnek veriler" ve soluk açıklama (telefonda gizli: tek satır kalır), sağda "Kasa ekranını dene" (44 px, ok).
 * Uyarı değil bilgi (`role="note"`)
 */
export function DemoSerit({ href = '/demo/' }: { href?: string }) {
  const t = useT();
  return (
    <div
      role="note"
      aria-label={t('demoSerit.ad')}
      className="flex min-h-12 items-center gap-3 border-b border-[var(--card-line)] bg-[var(--admin-surface)] py-1 pl-4 pr-1.5 md:mb-2 md:rounded-[var(--r-card)] md:border md:pl-3"
    >
      <span className="inline-flex h-6 shrink-0 items-center gap-1.5 rounded-full bg-[var(--admin-primary-soft)] px-2.5 text-xs font-semibold text-[var(--admin-primary-ink)]">
        <span aria-hidden="true" className="size-1.5 rounded-full bg-[var(--admin-primary)] shadow-[0_0_0_3px_color-mix(in_oklab,var(--admin-primary)_22%,transparent)]" />
        Demo
      </span>
      <p className="min-w-0 flex-1 truncate text-[13px] leading-5 text-[var(--admin-text-mute)]">
        <span className="font-semibold text-[var(--admin-text)]">{t('demoSerit.baslik')}</span>
        <span className="max-sm:hidden">{t('demoSerit.aciklama')}</span>
      </p>
      <a
        href={href}
        className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-[var(--r-btn)] px-3 text-[13px] font-semibold text-[var(--admin-text)] transition-colors hover:bg-[var(--admin-panel)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus)] pointer-fine:min-h-9"
      >
        <span className="sm:hidden">{t('demoSerit.deneKisa')}</span>
        <span className="max-sm:hidden">{t('demoSerit.dene')}</span>
        <ArrowUpRight aria-hidden="true" className="size-4 text-[var(--admin-primary-ink)]" />
      </a>
    </div>
  );
}
