import { useQuery } from '@tanstack/react-query';
import type { AyarFarki as AyarFarkiYaniti } from '@shared/ayar-farki';
import { Badge } from '@/components/ui/misc';
import { get } from '@/lib/api';
import { cn } from '@/lib/cn';
import { useDilDegeri, useT } from '@/lib/dil';
import { adsizSubeAdi, ayarEksikNedeni, ayarFarkiDegeri, ayarFarkiEtiketi, ayarKasitliNedeni } from '@/lib/uzaktan-metni';
import { GROUP } from './TodayStats';

/**
 * AsilPOS Uzaktan › Tümü'nün altında "Şubelerin ayar farkı" (TUT-1; sahip: "Tuzla ve Marina'da biçim ve davranış aynı
 * olsun"): kasaların son özetindeki ayarlar yan yana, yalnız farklı olanlar. Salt okunur; önce "ortak olmalı" farklar,
 * sonra şubeye özgü olanlar (adres, çalışma saati, yazarkasa). Ayar her şubenin kendi kasasında (Yönetim › Ayarlar)
 * değişir. Ayarlar sık değişmez: beş dakikada bir yenilenir
 */
export function AyarFarki({ subeSayisi }: { subeSayisi: number }) {
  const t = useT();
  const dil = useDilDegeri();
  const q = useQuery({
    queryKey: ['kontrol', 'ayar-farki'],
    queryFn: () => get<AyarFarkiYaniti>('/kontrol/ayar-farki'),
    enabled: subeSayisi >= 2,
    staleTime: 5 * 60_000,
    refetchInterval: 5 * 60_000,
  });
  if (subeSayisi < 2 || !q.data) return null;
  const { subeler, eksik, farklar } = q.data;
  const ortak = farklar.filter((f) => !f.kasitli);
  return (
    <section aria-label={t('ayarFarki.baslik')} className={cn(GROUP, 'px-5 pb-3 pt-4')}>
      <details open={ortak.length > 0}>
        <summary className="flex min-h-11 cursor-pointer list-none flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <h3 className="text-sm font-semibold leading-5 tracking-normal text-ink-2">{t('ayarFarki.baslik')}</h3>
          <span className="text-[13px] leading-5 text-muted">
            {subeler.length < 2 ? t('ayarFarki.ikiKasa') : ortak.length ? t('ayarFarki.farkli', { sayi: ortak.length }) : t('ayarFarki.ayni')}
          </span>
        </summary>
        {eksik.length > 0 && <p className="mt-1 text-xs leading-4 text-muted">{eksik.map((e) => `${adsizSubeAdi(e, dil)}: ${ayarEksikNedeni(e.neden, dil)}`).join(' · ')}</p>}
        {farklar.length > 0 && (
          <ul className="mt-2 divide-y divide-[var(--admin-divider)]">
            {farklar.map((f) => (
              <li key={f.key} className="py-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[15px] font-medium leading-5 text-ink">{ayarFarkiEtiketi(f, dil)}</span>
                  {f.kasitli ? <Badge tone="neutral">{t('ayarFarki.ozgu', { neden: ayarKasitliNedeni(f.kasitli, dil) })}</Badge> : <Badge tone="warning">{t('ayarFarki.ortak')}</Badge>}
                </div>
                <dl className="mt-1 grid gap-0.5">
                  {subeler.map((s) => (
                    <div key={s.id} className="flex min-w-0 gap-2 text-[13px] leading-5">
                      <dt className="shrink-0 text-muted">{adsizSubeAdi(s, dil)}</dt>
                      <dd className="min-w-0 break-words text-ink-2">{ayarFarkiDegeri(f.degerler[s.id] ?? 'bilinmiyor', dil, f.key)}</dd>
                    </div>
                  ))}
                </dl>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-2 text-xs leading-4 text-muted">{t('ayarFarki.not')}</p>
      </details>
    </section>
  );
}
