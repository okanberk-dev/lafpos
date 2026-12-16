import { useQuery } from '@tanstack/react-query';
import { ChevronRight, RotateCcw } from 'lucide-react';
import { tl, tlShort } from '@shared/money';
import { fmtDateLong, fmtElapsed } from '@shared/time';
import { gerideGun } from '@shared/surum-geride';
import { DISINDA_NEDENI, type SubeBaglantisi, subeDurumu, subeEtiketiOf, subeTutari, type TumuDahil } from '@shared/uzaktan-sube';
import { GunSatiri } from '@/components/GunSatiri';
import { AyarFarki } from './AyarFarki';
import { useChooseShop } from '@/components/RemoteShopPicker';
import { Button } from '@/components/ui/Button';
import { Badge, ErrorState, Notice, Skeleton } from '@/components/ui/misc';
import { Stage } from '@/components/ui/Stage';
import { cn } from '@/lib/cn';
import { useT } from '@/lib/dil';
import { useTick } from '@/lib/hooks';
import { fmtClock, remotePollMs, tumuQuery } from '@/lib/remote';
import { HeroNumber, KpiTile } from './KeelPanel';
import { GROUP, ROW_BUTTON } from './TodayStats';

const BAG_ETIKET: Record<SubeBaglantisi, string> = { canli: 'Canlı', eski: 'Veri eski', cevrimdisi: 'Çevrimdışı' };

/**
 * AsilPOS Uzaktan › Patron paneli, "Tümü" seçiliyken (sahibin isteği, 29 Kasım 2026): bütün şubelerin bugünkü cirosu,
 * adisyonu, ortalaması ve açık hesabı; altında şube şube kırılım (ciro ve payı, adisyon, gün açık mı, son veri, sürüm).
 * Toplam şubelerin kendi rakamlarının toplamıdır (shared/uzaktan-sube.ts `tumuToplami`, bulutta hesaplanır): başka günde
 * kalan ya da rakamı gelmeyen şube toplama girmez, satırında ve toplamın altında söylenir; eski veriyle toplamda kalan
 * şube işaretlenir. Şubeye dokununca o şubenin kendi paneli açılır. Kör kasa ve maliyet yok (yalnız üç rakam).
 *
 * Başka para birimiyle çalışan şube (KP-11; Kenya mağazası) toplama girmez: satırında kendi simgesiyle ("KES 5,260") durur,
 * altında "toplama girmez" yazar, payı hesaplanmaz. Bütün şubeler Türk lirasıyla çalışırken ekran aynı
 */
export default function TumuPaneli() {
  const tt = useT();
  const now = useTick(30_000);
  const choose = useChooseShop();
  const q = useQuery({ ...tumuQuery, refetchInterval: (s) => remotePollMs(s.state.data ? s.state.data.subeler.some((x) => x.gunAcik) : undefined) });

  if (q.isPending) {
    return (
      <Stage name="Tümü" leafLabel="Tümü" float>
        <div role="status" aria-label="Şubelerin rakamları yükleniyor…" className="grid gap-3 px-1 pb-8 pt-1 md:px-2 md:pt-2">
          <Skeleton className="h-[236px] rounded-[var(--r-group)]" />
          <Skeleton className="h-[180px] rounded-[var(--r-group)]" />
        </div>
      </Stage>
    );
  }
  if (q.isError && !q.data) {
    return (
      <div className="grid h-full place-items-center p-6">
        <ErrorState title="Şubelerin rakamları alınamadı" error={q.error} retrying={q.isFetching} onRetry={() => void q.refetch()} />
      </div>
    );
  }
  const t = q.data!;
  const clock = Math.max(now, Date.now());
  const rows = t.subeler.map((s) => ({ ...s, bag: subeDurumu(s, clock) }));
  const icinde = rows.filter((s) => s.dahil === 'dahil');
  const disinda = rows.filter((s) => s.dahil !== 'dahil');
  const eskiIcinde = icinde.filter((s) => s.bag !== 'canli');
  // Toplamın verisi: başka para birimli şubenin taze verisi toplamı taze göstermesin
  const sonVeri = rows.reduce((m, s) => (s.para ? m : Math.max(m, s.at)), 0);
  const label = (s: { id: string; ad: string | null }) => subeEtiketiOf(s);
  const neden = (d: TumuDahil) => (d === 'baska-para' ? tt('tumu.baskaPara') : DISINDA_NEDENI[d as Exclude<TumuDahil, 'dahil' | 'baska-para'>]);
  // Toplam bütün şubelerin değilse (başka para birimli şube varsa) başlıklar toplamın kimin olduğunu söyler
  const yabanci = rows.some((s) => s.para);
  const retry = q.isError && (
    <Button size="sm" icon={<RotateCcw className="size-4" />} loading={q.isFetching} onClick={() => void q.refetch()}>
      Yeniden dene
    </Button>
  );
  const tiles = [
    { id: 'fis', label: 'Fiş sayısı', value: t.toplam.adisyon.toLocaleString('tr-TR') },
    { id: 'sepet', label: 'Ortalama sepet', value: t.toplam.adisyon > 0 ? tlShort(t.toplam.ortalama) : '—' },
    { id: 'acik', label: t.toplam.acikAdet > 0 ? `Açık hesap · ${t.toplam.acikAdet}` : 'Açık hesap', value: t.toplam.acikAdet > 0 ? tlShort(t.toplam.acikTutar) : '—' },
    { id: 'sube', label: 'Toplamda', value: `${icinde.length}/${rows.length}` },
  ];

  return (
    <Stage name={<span className="sr-only">Tümü: şubelerin toplamı</span>} actions={retry} leafLabel="Tümü" float>
      <div className="grid gap-3 px-1 pb-8 pt-1 md:px-2 md:pt-2 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] lg:items-start">
        <section aria-label={yabanci ? tt('tumu.liraCirosu') : 'Bugünkü ciro, bütün şubeler'} className="k-hero">
          <p className="tabular flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] font-medium uppercase leading-5 tracking-[0.06em] text-muted">
            <span aria-hidden="true" className={cn('inline-block size-2 shrink-0 rounded-full', eskiIcinde.length || q.isError ? 'bg-[var(--admin-warning)]' : 'bg-[var(--admin-success)]')} />
            <span>Tümü · {rows.length} şube</span>
            {t.tarih && (
              <>
                <span aria-hidden="true" className="text-[var(--k-faint)]">
                  ·
                </span>
                <span className="normal-case tracking-normal">{fmtDateLong(t.tarih)}</span>
              </>
            )}
            {sonVeri > 0 && (
              <>
                <span aria-hidden="true" className="text-[var(--k-faint)]">
                  ·
                </span>
                <span className="normal-case tracking-normal">son veri {fmtClock(sonVeri)}</span>
              </>
            )}
          </p>
          <h2 className="mt-2 font-headline text-[clamp(1.25rem,1rem+1vw,1.75rem)] font-normal leading-tight tracking-[-0.02em] text-ink">Bugünkü ciro</h2>
          <div className="@container mt-1 min-w-0">
            <HeroNumber k={t.toplam.ciro} label={yabanci ? tt('tumu.liraCirosu') : 'Bütün şubelerin bugünkü cirosu'} />
          </div>
          {/* Toplam hangi şubeleri içeriyor: adla, dışarıda kalan nedeniyle */}
          <p className="mt-2 text-[13px] leading-5 text-muted">
            {icinde.length ? `Toplamda: ${icinde.map(label).join(', ')}` : yabanci ? tt('tumu.liraYok') : 'Bugün için hiçbir şubeden rakam gelmedi'}
            {disinda.length > 0 && `. Toplamda yok: ${disinda.map((s) => `${label(s)} (${neden(s.dahil)})`).join(', ')}`}
          </p>
          <div className="mt-5 grid grid-cols-2 gap-2 xl:grid-cols-4">
            {tiles.map((x) => (
              <KpiTile key={x.id} value={x.value} label={x.label} />
            ))}
          </div>
        </section>

        <div className="grid min-w-0 gap-3">
          {eskiIcinde.length > 0 && (
            <Notice tone="warn" role="status" title="Bazı şubelerden güncel veri gelmiyor">
              {eskiIcinde.map((s) => `${label(s)}: son veri ${fmtClock(s.at)}`).join(' · ')}. Bu şubelerin rakamları o saattekidir; toplamda kalır, bağlantı gelince kendiliğinden tazelenir
            </Notice>
          )}
          <section aria-label="Şubeler" className={cn(GROUP, 'px-5 pb-2 pt-4')}>
            <header className="flex min-h-7 flex-wrap items-center justify-between gap-x-3 gap-y-2 pb-1.5">
              <h3 className="text-sm font-semibold leading-5 tracking-normal text-ink-2">Şubeler</h3>
              <p className="text-[13px] leading-5 text-muted">Dokununca şubenin paneli</p>
            </header>
            <ul className="divide-y divide-[var(--admin-divider)]">
              {rows.map((s) => {
                const pay = s.dahil === 'dahil' && t.toplam.ciro > 0 && s.rakam ? Math.round((s.rakam.n / t.toplam.ciro) * 100) : null;
                // Başka para birimli şube kendi gününün rakamıyla durur: toplamın gününden ilerideyse tutarı tarihiyle, geride
                // kaldıysa öteki şubeler gibi "Bugün veri yok"
                const kendi = s.dahil === 'baska-para' ? s.rakam : null;
                const gunuEski = s.dahil === 'baska-gun' || (!!kendi && !!t.tarih && kendi.t < t.tarih);
                const meta = [
                  s.gunAcik ? 'Gün açık' : 'Gün kapalı',
                  s.rakam && (s.dahil === 'dahil' || (kendi && !gunuEski)) ? `${s.rakam.r.toLocaleString('tr-TR')} adisyon` : null,
                  s.rakam && (gunuEski || (kendi && kendi.t !== t.tarih)) ? `rakamlar ${fmtDateLong(s.rakam.t)}` : null,
                  s.surum ? (s.geride ? `sürüm ${s.surum} (son ${s.geride.sonSurum})` : `sürüm ${s.surum}`) : null,
                  s.bag === 'canli' ? `son veri ${fmtClock(s.at)}` : `son veri ${fmtElapsed(s.at, clock)} önce`,
                ].filter(Boolean);
                return (
                  <li key={s.id}>
                    <button type="button" onClick={() => choose(s.id)} className={cn(ROW_BUTTON, 'min-h-16 items-start')} aria-label={`${label(s)} şubesinin panelini aç`}>
                      <span className="min-w-0 flex-1">
                        <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                          {/* Para birimi harfle yazılan tutar ("KES 526,000") geniş: dar telefonda o satırın adı kesilmez, alt satıra iner */}
                          <span className={cn(s.para ? 'min-w-0 break-words' : 'truncate', 'text-[15px] font-semibold leading-5 text-ink')}>{label(s)}</span>
                          <Badge tone={s.bag === 'canli' ? 'success' : s.bag === 'eski' ? 'warning' : 'neutral'} dot>
                            {BAG_ETIKET[s.bag]}
                          </Badge>
                          {/* Kasa iki gündür yeni sürümü kurmadı (TUT-1): şubeler aynı sürümde kalsın */}
                          {s.geride?.uyari && (
                            <Badge tone="warning" title={`Son sürüm ${s.geride.sonSurum}; kasa gün kapalıyken kurar`}>
                              {`${gerideGun(s.geride, clock)} gündür eski sürüm`}
                            </Badge>
                          )}
                        </span>
                        <span className="mt-1 block text-xs leading-4 text-muted">{meta.join(' · ')}</span>
                        {/* Son sipariş ve gün sonu (UZ2): her şube kendi satırında, Tuzla ve Marina ayrı */}
                        <GunSatiri gun={s.gun} gunAcik={s.gunAcik} at={s.at} className="mt-0.5" />
                      </span>
                      <span className="flex shrink-0 items-center gap-2 pt-0.5">
                        <span className="text-right">
                          <span className="tabular block whitespace-nowrap text-[15px] font-semibold leading-5 text-ink">
                            {s.dahil === 'dahil' && s.rakam ? tl(s.rakam.n) : gunuEski ? 'Bugün veri yok' : kendi && s.para ? subeTutari(kendi.n, s.para) : s.dahil === 'eski-kurulum' ? 'Eski kurulum' : 'Rakam gelmedi'}
                          </span>
                          {pay != null && <span className="tabular block text-xs leading-4 text-muted">%{pay}</span>}
                          {s.dahil === 'baska-para' && <span className="block text-xs leading-4 text-muted">{tt('tumu.toplamaGirmez')}</span>}
                        </span>
                        <ChevronRight aria-hidden="true" className="size-4 text-muted" />
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
          {/* TUT-1: şubelerin ayarları aynı mı (salt okunur) */}
          <AyarFarki subeSayisi={rows.length} />
          <p className="px-1 text-xs leading-4 text-muted">Uzaktan yönetim, masalar, bar ve raporlar tek şubeyi gösterir: üstteki şeritten şube seçin</p>
        </div>
      </div>
    </Stage>
  );
}
