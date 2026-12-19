import { tl, tlParcala } from '@shared/money';
import { fmtTime } from '@shared/time';
import type { Dil } from '@shared/dil';
import type { Compare, Period, StatsMode } from '@shared/today-stats';
import { Modal } from '@/components/ui/Modal';
import { cn } from '@/lib/cn';
import { untilNowEmptyText } from '@/lib/compareText';
import { useDilDegeri, useT } from '@/lib/dil';
import { gunAy, gunEtiketi } from '@/lib/rapor-bicim';
import { CompareBars, PctPill } from './KeelPanel';
import { COMPARE_SHORT, signed } from './TodayStats';

/**
 * Kıyas kartının ayrıntılı dökümü (sahip, 22 Kas 2026: karta dokununca açılan pencere; telefonda tam ekran sayfa,
 * bilgisayarda geniş pencere): bugün, dün / geçen hafta bugün / geçen ay bugün için aynı saate kadarki ve gün sonu
 * tutarları, adisyon, ortalama sepet, ₺ fark ve değişim; altında hafta ve ay başından dönem kıyası
 */
const avg = (s: { netSales: number; receipts: number } | null | undefined) => (s && s.receipts > 0 ? tl(Math.round(s.netSales / s.receipts)) : '—');
const range = (from: string, to: string, dil: Dil) => {
  const d = (x: string) => gunAy(x, dil);
  return from === to ? d(from) : `${d(from)} – ${d(to)}`;
};

function Satir({ k, v }: { k: string; v: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-2 text-[13px]">
      <span className="text-muted">{k}</span>
      <span className="tabular text-right font-medium text-ink">{v}</span>
    </div>
  );
}

/** Keel'in iri rakamı: lira mürekkep, kuruş soluk */
function Rakam({ k, className }: { k: number; className?: string }) {
  const [bas, kuyruk] = tlParcala(k);
  return (
    <span className={cn('tabular font-headline font-medium tracking-[-0.04em]', className)}>
      {bas}
      {kuyruk && <span className="text-[var(--k-faint)]">{kuyruk}</span>}
    </span>
  );
}

const KART = 'rounded-[var(--r-card)] bg-surface px-5 py-4';

export function KiyasDokum({
  open,
  onClose,
  mode,
  now,
  today,
  compares,
  periods,
}: {
  open: boolean;
  onClose: () => void;
  mode: StatsMode;
  now: number;
  today: { date: string; netSales: number; receipts: number };
  compares: Compare[];
  periods: Period[] | null | undefined;
}) {
  const t = useT();
  const dil = useDilDegeri();
  const live = mode === 'live';
  return (
    <Modal open={open} onClose={onClose} size="xl" title={t('patron.dokum.baslik')} subtitle={live ? t('patron.dokum.altCanli', { saat: fmtTime(now) }) : t('patron.dokum.altGunSonu')}>
      {/* AsilPOS Keel: beyaz zemin, saç telli beyaz kartlar, bugün ters (mürekkep) kartta, turuncu vurgu */}
      <div className="space-y-4 bg-[var(--admin-bg)] p-4 sm:p-5">
        <div className="grid gap-4 md:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
          <section aria-label={t('patron.bugun')} className="k-inverse flex flex-col justify-between rounded-[var(--r-card)] px-5 py-5">
            <p className="k-cap text-[12.5px]">{t('patron.dokum.bugunGun', { gun: gunEtiketi(today.date, dil) })}</p>
            <Rakam k={today.netSales} className="mt-3 block text-[44px] leading-none sm:text-[52px]" />
            <div className="mt-4 flex flex-wrap gap-x-6 gap-y-1 text-sm">
              <span>
                <span className="tabular font-semibold">{today.receipts}</span> <span className="k-cap">{t('patron.dokum.adisyon')}</span>
              </span>
              <span>
                <span className="tabular font-semibold">{avg(today)}</span> <span className="k-cap">{t('patron.dokum.ortalamaSepet')}</span>
              </span>
            </div>
          </section>
          <section aria-label={t('patron.dokum.grafik')} className={cn(KART, 'flex flex-col justify-end')}>
            <p className="k-cap text-[12.5px]">{t('patron.dokum.grafikBaslik')}</p>
            <CompareBars today={today.netSales} items={compares.map((c) => ({ key: c.key, label: t(COMPARE_SHORT[c.key]), value: c.value ? c.value.netSales : null }))} />
          </section>
        </div>

        <section aria-label={t('patron.dokum.gunKiyasi')}>
          <h3 className="mb-2 px-1 text-[13px] font-semibold text-muted">{t('patron.dokum.gunKiyasi')}</h3>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {compares.map((c) => (
              <article key={c.key} className={KART}>
                <header className="flex items-start justify-between gap-2">
                  <span className="min-w-0">
                    <span className="block text-[15px] font-semibold text-ink">{t(`patron.kiyas.ad.${c.key}`)}</span>
                    <span className="block text-xs text-muted">{c.date ? gunEtiketi(c.date, dil) : t('patron.dokum.takvimdeYok')}</span>
                  </span>
                  <PctPill value={c.change} />
                </header>
                {c.value ? (
                  <>
                    <Rakam k={c.value.netSales} className="mt-3 block text-[30px] leading-none text-ink" />
                    <p className="mt-1 text-xs text-muted">{untilNowEmptyText(c, mode, now, dil) ?? (live && c.grain !== 'gun' ? t('patron.dokum.ayniSaate') : t('patron.dokum.gunSonuKucuk'))}</p>
                    <div className="mt-3 divide-y divide-[var(--admin-divider)] border-t border-[var(--admin-divider)]">
                      <Satir k={t('patron.dokum.adisyonBuyuk')} v={c.value.receipts} />
                      <Satir k={t('patron.dokum.ortalamaSepetBuyuk')} v={avg(c.value)} />
                      {c.full && c.full.netSales !== c.value.netSales && <Satir k={t('patron.dokum.gunSonu')} v={`${tl(c.full.netSales)} · ${c.full.receipts}`} />}
                      {c.diff != null && <Satir k={t('patron.dokum.bugunleFark')} v={signed(c.diff)} />}
                    </div>
                    {live && c.grain === 'gun' && <p className="mt-2 text-xs text-muted">{t('patron.dokum.gunNotu')}</p>}
                    {live && c.grain === 'saat' && <p className="mt-2 text-xs text-muted">{t('patron.dokum.saatNotu')}</p>}
                  </>
                ) : (
                  <p className="mt-3 text-sm text-muted">{t('patron.dokum.veriYok')}</p>
                )}
              </article>
            ))}
          </div>
        </section>

        {periods && periods.length > 0 && (
          <section aria-label={t('patron.donemKiyasi')}>
            <h3 className="mb-2 px-1 text-[13px] font-semibold text-muted">{t('patron.donemKiyasi')}</h3>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {periods.map((p) => (
                <article key={p.key} className={KART}>
                  <header className="flex items-start justify-between gap-2">
                    <span className="min-w-0">
                      <span className="block text-[15px] font-semibold text-ink">{t(`patron.donem.ad.${p.key}`)}</span>
                      <span className="block text-xs text-muted">{range(p.cur.from, p.cur.to, dil)}</span>
                    </span>
                    <PctPill value={p.change} />
                  </header>
                  <Rakam k={p.cur.netSales} className="mt-3 block text-[30px] leading-none text-ink" />
                  <div className="mt-3 divide-y divide-[var(--admin-divider)] border-t border-[var(--admin-divider)]">
                    <Satir k={t('patron.dokum.adisyonOrtalama')} v={`${p.cur.receipts} · ${avg(p.cur)}`} />
                    <Satir k={t('patron.dokum.onceki', { aralik: range(p.prev.from, p.prev.to, dil) })} v={p.prev.days ? tl(p.prev.netSales) : t('patron.veriYok')} />
                    {p.diff != null && <Satir k={t('patron.dokum.fark')} v={signed(p.diff)} />}
                  </div>
                </article>
              ))}
            </div>
          </section>
        )}
      </div>
    </Modal>
  );
}
