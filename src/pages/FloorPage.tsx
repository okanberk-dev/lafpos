import { useMutation, useQuery } from '@tanstack/react-query';
import { BellRing, Bike, CalendarClock, Check, ChefHat, Clock3, Globe, LayoutGrid, List, Lock, Mic2, Plus, Receipt, ShoppingBag, Store, Users } from 'lucide-react';
import { type CSSProperties, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { paraSimgesi, tlShort } from '@shared/money';
import { bookingHours, bookingPayment } from '@shared/karaoke';
import { TABLE_CALL_OPEN_MS, type TableCallDTO } from '@shared/site-alerts';
import { fmtAgo, fmtElapsed } from '@shared/time';
import type { FloorOrderSummary, FloorStateDTO, OrderDTO, SiteKaraokeBookingDTO, TableDTO } from '@shared/types';
import { Button, buttonClass, IconButton } from '@/components/ui/Button';
import { Field, Input, Textarea } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { Badge, EmptyState, ErrorState, PageLoading } from '@/components/ui/misc';
import { Stage } from '@/components/ui/Stage';
import { errorMessage, get, post } from '@/lib/api';
import { useCan } from '@/lib/auth';
import { useBoot } from '@/lib/boot';
import { cn } from '@/lib/cn';
import { type DilAnahtari, useDilDegeri, useT } from '@/lib/dil';
import { PLAN_RATIO, planMinHeight } from '@/lib/floorLayout';
import { useFinePointer, useLocalPref, useMediaQuery, useTick } from '@/lib/hooks';
import { joinMeta } from '@/lib/text';
import { toast } from '@/lib/toast';
import { REMOTE, remotePollMs } from '@/lib/remote';
import { openCounterSale } from '@/lib/counter';
import { cagriNedeni, etiketAdi } from '@/lib/kafe-dil';

export default function FloorPage() {
  const tt = useT();
  const dil = useDilDegeri();
  const boot = useBoot();
  const can = useCan();
  const navigate = useNavigate();
  const wide = useMediaQuery('(min-width: 768px)');
  const [sectionId, setSectionId] = useLocalPref<string>('floor.section', boot.sections[0]?.id ?? '');
  const [view, setView] = useLocalPref<'plan' | 'liste'>('floor.view', 'plan');
  const [choose, setChoose] = useState<{ table: TableDTO; orders: FloorOrderSummary[] } | null>(null);
  const [takeaway, setTakeaway] = useState<null | 'gelal' | 'paket'>(null);
  const now = useTick(30_000);
  const floor = useQuery({ queryKey: ['floor'], queryFn: () => get<FloorStateDTO>('/floor'), refetchInterval: REMOTE ? remotePollMs(!!boot.day) : 60_000 });

  const section = boot.sections.find((s) => s.id === sectionId) ?? boot.sections[0];
  const tables = useMemo(() => boot.tables.filter((t) => t.sectionId === section?.id), [boot.tables, section?.id]);
  const effectiveView = wide ? view : 'liste';
  const planMin = useMemo(() => planMinHeight(tables), [tables]);

  const open = useMutation({
    mutationFn: (body: Record<string, unknown>) => (body.type === 'tezgah' ? openCounterSale() : post<OrderDTO>('/orders', body)),
    onSuccess: (o) => navigate(`/adisyon/${o.id}`),
    onError: (e) => toast.err(errorMessage(e)),
  });

  const tapTable = (t: TableDTO) => {
    const orders = floor.data?.tables[t.id] ?? [];
    // Sitede ödenmiş QR siparişi masanın adisyonu değil: masada yalnız o varsa da seçim açılır, garson yeni hesap açabilir
    if (orders.length === 1 && orders[0].source === 'pos') return navigate(`/adisyon/${orders[0].id}`);
    if (orders.length) return setChoose({ table: t, orders });
    if (!boot.day) {
      toast.warn(tt('masalar.gunAcilmadi'));
      return navigate('/kasa');
    }
    open.mutate({ type: 'masa', tableId: t.id });
  };

  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const t of boot.tables) if (floor.data?.tables[t.id]?.length) m.set(t.sectionId, (m.get(t.sectionId) ?? 0) + 1);
    return m;
  }, [boot.tables, floor.data]);

  if (floor.isPending) return <PageLoading />;
  if (floor.isError && !floor.data) {
    return (
      <div className="grid h-full place-items-center p-4">
        <ErrorState title={tt('masalar.alinamadi')} error={floor.error} retrying={floor.isFetching} onRetry={() => void floor.refetch()} />
      </div>
    );
  }
  const others = floor.data?.others ?? [];
  const reservations = floor.data?.reservations ?? [];
  // Sitedeki bugünkü karaoke rezervasyonları (odayı tutanlar): sitede tek oda var, her oda masasına aittir
  const siteKaraoke = floor.data?.siteKaraoke ?? [];
  const nextKaraoke = siteKaraoke.find((b) => Date.parse(b.endsAt) > now && !b.session?.active);
  /** Masadan açık çağrı (uygulamada "Garson çağır", su, peçete): kartta rozet; yanıtı uyarı şeridindeki "Gördüm" */
  const callOf = (t: TableDTO) => floor.data?.siteCalls?.find((c) => c.tableId === t.id && now - c.createdAt < TABLE_CALL_OPEN_MS);
  /** Masanın kartındaki rezervasyon: yerel (masa) ya da oda için sitedeki sıradaki karaoke */
  const reservationOf = (t: TableDTO) =>
    reservations.find((r) => r.tableId === t.id) ?? (t.kind === 'oda' && nextKaraoke ? { time: String(nextKaraoke.startHour).padStart(2, '0') + ':00', name: nextKaraoke.firstName || 'Karaoke', guests: nextKaraoke.guests, status: 'site' } : undefined);
  // Özet bütün salonun (başlık "Masalar"; bölüm sekmeleri kendi dolu sayısını taşır). Hesabı istenen yalnız kasanın
  // adisyonu: sitede ödenmiş QR siparişinin hesabı yok. Söz açıklama satırı ve masa kartındaki ikonla aynı
  const occupied = boot.tables.filter((t) => (floor.data?.tables[t.id]?.length ?? 0) > 0);
  const billed = occupied.filter((t) => floor.data?.tables[t.id]?.some((o) => o.source === 'pos' && o.billPrintedAt)).length;
  // Her cihazın yeniden kullanılan boş tezgâh satışı (yeni satışın bekleme yeri) bir sipariş değil: listede birikmez.
  // Ölçüt sunucunun (`empty`: gün sonu kendiliğinden kapatır). Kalemleri iptal edilmiş tezgâh satışı ürünsüz de olsa
  // kalır: yeniden kullanılmaz, gün sonunu tutar, kapatılacak yer burası. Boş gel-al ve paket kalır (müşterinin adı, adresi var)
  const list = others.filter((o) => !(o.source === 'pos' && o.type === 'tezgah' && o.empty));

  // Açık hesap: kasanın adisyonlarında tahsil edilecek (sitede ödenmiş QR siparişi girmez)
  const openDue = occupied.reduce((sum, t) => sum + (floor.data?.tables[t.id] ?? []).filter((o) => o.source === 'pos').reduce((a, o) => a + Math.max(0, o.total - o.paid), 0), 0);
  const sectionBusy = tables.filter((t) => (floor.data?.tables[t.id]?.length ?? 0) > 0).length;
  const today = new Intl.DateTimeFormat(dil === 'en' ? 'en-GB' : 'tr-TR', { day: 'numeric', month: 'long', weekday: 'long' }).format(now);

  const viewToggle = wide && (
    // Keel segmenti (.k-seg): saydam mürekkep ray, seçili beyaz başparmak
    <div role="radiogroup" aria-label={tt('masalar.gorunum')} className="k-seg inline-flex">
      {(
        [
          ['plan', tt('masalar.plan'), LayoutGrid],
          ['liste', tt('masalar.liste'), List],
        ] as const
      ).map(([v, label, Icon]) => (
        <button
          key={v}
          type="button"
          role="radio"
          aria-checked={view === v}
          aria-label={label}
          title={label}
          onClick={() => setView(v)}
          className="k-seg-opt h-9 w-10 px-0 pointer-coarse:size-11"
        >
          <Icon className="size-4" />
        </button>
      ))}
    </div>
  );

  const actions = !REMOTE && (
    <>
      {/*
       * Telefonda Gel-al ve Paket ikon düğmesi; Tezgâh satışı satırın kalanını alır. Tablette ve bilgisayarda başlık
       * satırının sağında yan yana, en sağda ana eylem (panonun "Add New Wallet"ı)
       */}
      <Button icon={<ShoppingBag className="size-4" />} onClick={() => setTakeaway('gelal')} className="max-sm:hidden">
        {tt('masalar.gelal')}
      </Button>
      <IconButton label={tt('masalar.gelal')} variant="secondary" onClick={() => setTakeaway('gelal')} className="sm:hidden">
        <ShoppingBag className="size-[18px]" />
      </IconButton>
      {can('paket.yonet') && (
        <>
          <Button icon={<Bike className="size-4" />} onClick={() => setTakeaway('paket')} className="max-sm:hidden">
            {tt('masalar.paket')}
          </Button>
          <IconButton label={tt('masalar.paket')} variant="secondary" onClick={() => setTakeaway('paket')} className="sm:hidden">
            <Bike className="size-[18px]" />
          </IconButton>
        </>
      )}
      <Button variant="primary" className="max-sm:flex-1" loading={open.isPending && open.variables?.type === 'tezgah'} onClick={() => (boot.day ? open.mutate({ type: 'tezgah' }) : navigate('/kasa'))}>
        {tt('masalar.tezgah')}
      </Button>
    </>
  );

  // Masasız siparişler ve bugünkü rezervasyonlar: geniş ekranda sağdaki ikinci dizin kartında, darda yaprakta
  const othersList = (
    <section aria-label={tt('masalar.masasiz')}>
          <div className="flex items-end gap-2 px-4 pb-2 pt-4 md:px-5 md:pt-5 lg:px-2.5 lg:pt-3">
            <h2 className="flex-1 font-headline text-base font-semibold tracking-[-0.015em]">{tt('masalar.masasiz')}</h2>
            {/* Sayı hapı sıfırsa gizli (kit kuralı) */}
            {list.length > 0 && <span className="tabular min-w-6 rounded-full bg-[var(--admin-ink-fill)] px-2 py-0.5 text-center text-xs font-semibold text-[var(--admin-on-ink)]">{list.length}</span>}
          </div>
          <div className="flex-1 px-2 pb-3 md:px-3 lg:px-0 lg:pb-0">
            {list.length === 0 && (
              <EmptyState compact art="fis" title={tt('masalar.masasizYok')}>
                {tt('masalar.masasizMetin')}
              </EmptyState>
            )}
            <div className="lp-enter">
              {list.map((o) => (
                <button key={o.id} onClick={() => navigate(`/adisyon/${o.id}`)} className="flex w-full items-center gap-3 rounded-2xl px-2.5 py-2.5 text-left transition-colors duration-150 hover:bg-hover active:bg-press">
                  <span className={cn('grid size-10 shrink-0 place-items-center rounded-full [&>svg]:size-[18px]', o.source === 'laffogato' ? 'bg-[var(--admin-hue-violet-soft)] text-[var(--admin-hue-violet)]' : 'bg-[var(--admin-ink-fill)] text-[var(--admin-on-ink)]')}>
                    {o.source === 'laffogato' ? <Globe /> : o.type === 'paket' ? <Bike /> : o.type === 'gelal' ? <ShoppingBag /> : <Store />}
                  </span>
                  <span className="min-w-0 flex-1">
                    {/* Platformun kısa kodu ("Trendyol Go 049") kurye ve barın söylediği numara: dar sütunda üç noktayla yutulmaz, alt satıra iner; tam adı ipucunda */}
                    <span className="line-clamp-2 break-words font-headline text-[15px] font-bold leading-tight tracking-[-0.02em]" title={etiketAdi(o.label)}>
                      {etiketAdi(o.label)}
                    </span>
                    <span className="text-xs text-muted">{joinMeta([o.itemCount > 0 && tt(o.itemCount === 1 ? 'siparisler.urunTek' : 'siparisler.urun', { sayi: o.itemCount }), fmtAgo(o.openedAt, now, dil)])}</span>
                  </span>
                  {o.itemCount === 0 ? (
                    <span className="text-xs text-muted">{tt('siparisler.bosAdisyon')}</span>
                  ) : (
                    <span className="tabular text-right font-headline text-base font-bold">
                      {tlShort(o.total)}
                      {/* Sitede ödenen tutar tahsil edilecek gibi okunmasın: mor "Sitede ödendi" (seçim penceresiyle aynı söz) */}
                      {o.source === 'laffogato' && <span className="block font-sans text-xs font-medium text-violet-ink">{tt('siparisler.sitedeOdendi')}</span>}
                      {/* Hazırlanan mavi (bar ekranıyla aynı dil); sarı yalnız zamana */}
                      {o.pendingKitchen > 0 && <span className="block font-sans text-xs font-medium text-blue-ink">{tt('siparisler.barda', { sayi: o.pendingKitchen })}</span>}
                    </span>
                  )}
                </button>
              ))}
            </div>
            {(reservations.length > 0 || siteKaraoke.length > 0) && (
              <div className="mt-2 border-t border-[var(--admin-divider)] px-2 pt-3">
                {/* Mikro etiket Poppins (h3 kendiliğinden Gabarito alır) */}
                <h3 className="flex items-center gap-1.5 pb-1.5 font-sans text-xs font-medium tracking-normal text-muted">
                  <CalendarClock className="size-3.5" /> {tt('masalar.rezervasyonlar')}
                </h3>
                {reservations.map((r) => (
                  <div key={r.id} className="flex items-center gap-2 rounded-lg px-1 py-1.5 text-sm">
                    <span className="tabular font-semibold">{r.time}</span>
                    <span className="flex-1 truncate">{r.name}</span>
                    <span className="text-xs text-muted">{tt(r.guests === 1 ? 'masalar.kisiTek' : 'masalar.kisi', { sayi: r.guests })}</span>
                  </div>
                ))}
                {siteKaraoke.map((b) => (
                  <SiteKaraokeRow key={b.id} booking={b} past={Date.parse(b.endsAt) <= now} />
                ))}
              </div>
            )}
          </div>
    </section>
  );

  return (
    // Pano: başlık satırında ad ve gün, sağda büyük sayılar ve eylemler; bölümler üst çubuğun ortasında (telefonda hap
    // şeridi); yaprakta masa planı, geniş ekranda sağ kartta masasız siparişler
    <Stage
      name={tt('nav.masalar.ad')}
      // Doluluk ve hesap büyük sayılarda: cümle yalnız günü ve salonun büyüklüğünü söyler (sütun kısa kalır)
      sub={tt(boot.tables.length === 1 ? 'masalar.altBaslikTek' : 'masalar.altBaslik', { bugun: today, sayi: boot.tables.length })}
      hero={[
        { label: tt('masalar.doluMasa'), value: occupied.length },
        ...(billed > 0 ? [{ label: tt('masalar.hesapIstendi'), value: billed, tone: 'signal' as const }] : []),
        { label: tt('masalar.acikHesap'), value: tlShort(openDue), money: true },
      ]}
      actions={actions}
      menu={
        boot.sections.length > 1 && (
          // Bölümler: geniş ekranda numaralı büyük satırlar (dolu masa sayısıyla), darda hap şeridi
          <div role="tablist" aria-label={tt('masalar.bolumler')} className="lp-menu">
            {boot.sections.map((sec) => (
              <button key={sec.id} type="button" role="tab" aria-selected={sec.id === section?.id} onClick={() => setSectionId(sec.id)} className="lp-menu-item">
                <span className="min-w-0 flex-1 truncate" data-text={sec.name}>
                  {sec.name}
                </span>
                {!!counts.get(sec.id) && <span className="n">{counts.get(sec.id)}</span>}
              </button>
            ))}
          </div>
        )
      }
      aside={othersList}
      leafLabel={tt('masalar.masaPlani')}
      leafClassName="flex flex-col"
    >
      {/*
       * Telefonda yaprak tek parça kayar; tablet ve bilgisayarda plan kalan yüksekliğe sığar, liste kendi içinde kayar.
       * Alçak ekranda (küçük kasa bilgisayarı, Windows'ta %125-150 ölçek, yatay telefon) bölüm en küçük boyunun altına
       * inmez, yaprak kayar: plan düğme olmaktan çıkacak kadar küçülmez, altındaki bölümle üst üste binmez
       */}
      <section aria-label={section?.name ?? tt('nav.masalar.ad')} className="flex min-w-0 flex-col md:flex-1">
        {/* Yaprağın başı: seçili bölümün adı ve doluluğu, sağda görünüm */}
        <header className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-[var(--admin-divider)] px-4 py-3.5 md:px-5">
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1.5">
            <h2 className="text-lg font-bold tracking-[-0.025em]">{section?.name ?? tt('nav.masalar.ad')}</h2>
            {/* Bölümün özeti sade sayaçlarda: toplam, dolu (turuncu nokta), boş */}
            <span className="flex flex-wrap items-center gap-1.5 text-xs font-medium text-ink-2">
              <span className="tabular inline-flex h-6 items-center rounded-lg bg-surface-2 px-2 ring-1 ring-inset ring-[var(--admin-border)]">{tt(tables.length === 1 ? 'masalar.masaTek' : 'masalar.masa', { sayi: tables.length })}</span>
              <span className="tabular inline-flex h-6 items-center gap-1.5 rounded-lg bg-[var(--admin-primary-soft)] px-2 text-[var(--admin-primary-ink)]">
                <span aria-hidden="true" className="size-1.5 rounded-full bg-[var(--admin-primary)]" />
                {tt('masalar.dolu', { sayi: sectionBusy })}
              </span>
              <span className="tabular inline-flex h-6 items-center rounded-lg bg-surface-2 px-2 ring-1 ring-inset ring-[var(--admin-border)]">{tt('masalar.bosSayi', { sayi: Math.max(0, tables.length - sectionBusy) })}</span>
            </span>
          </div>
          {viewToggle}
        </header>

        {/* Gün kapalıyken kalıcı şerit: masaya dokununca yalnız toast çıkmasın; renk ikonda, metin mürekkepte */}
        {!boot.day && !REMOTE && (
          <div role="status" className="mx-4 mt-2 flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1 rounded-full border border-[var(--admin-warning-line)] bg-[var(--admin-warning-soft)] py-1 pl-4 pr-1.5 text-[13px] text-ink md:mx-6">
            <Lock aria-hidden="true" className="size-3.5 shrink-0 text-[var(--admin-warning)]" />
            <span className="min-w-0 flex-1">{can('kasa.gun') ? tt('masalar.gunAcin') : tt('masalar.gunYetkili')}</span>
            {can('kasa.gun') && (
              <Link to="/kasa" className={buttonClass('secondary', 'sm')}>
                {tt('masalar.gunuAc')}
              </Link>
            )}
          </div>
        )}

        {/* Salonun zemini: plan görünümünde açık gri noktalı alan (masalar beyaz ve turuncu kartlar olarak üstünde ayrışır) */}
        <div
          // Liste: taban boyu sıfır (yüzde değil; bölümün en küçük boyu listenin tamamı olmasın), en az iki sıra görünür
          className={cn('p-4 md:px-5 md:pb-4', effectiveView === 'plan' && tables.length > 0 ? 'lp-floor [container-type:size] md:min-h-[var(--plan-min)] md:flex-1' : 'md:min-h-[17.5rem] md:flex-[1_1_0px] md:overflow-y-auto')}
          // Planın en küçük boyu (kabın iç boşluğu ve kenarı, 34 px, dahil): en küçük masa dokunulabilir kalır (planMinHeight)
          style={effectiveView === 'plan' && tables.length > 0 ? ({ '--plan-min': `${planMin + 34}px`, '--plan-min-w': `${Math.round(planMin * PLAN_RATIO)}px` } as React.CSSProperties) : undefined}
        >
          {tables.length === 0 ? (
            <EmptyState
              icon={<LayoutGrid />}
              title={tt('masalar.planBos')}
              action={
                can('ayar.yonet') && (
                  <Link to="/yonetim/masa-plani" className={buttonClass('primary', 'sm')}>
                    {tt('masalar.planiAc')}
                  </Link>
                )
              }
            >
              {tt('masalar.planBosMetin')}
            </EmptyState>
          ) : effectiveView === 'plan' ? (
            // Plan kabın hem enine hem boyuna sığar (16:10; en çok kabın eni ya da boyunun 1.6 katı), en küçük boyunun
            // altına inmez (kap en küçük boyundayken cqh sıfır ölçülür: taban ayrıca verilir)
            <div className="relative mx-auto aspect-[16/10] w-[min(100%,max(160cqh,var(--plan-min-w)))] max-w-6xl">
              {tables.map((t) => (
                <TableTile
                  key={t.id}
                  table={t}
                  orders={floor.data?.tables[t.id] ?? []}
                  reservation={reservationOf(t)}
                  call={callOf(t)}
                  now={now}
                  onClick={() => tapTable(t)}
                  style={{ left: `${t.x}%`, top: `${t.y}%`, width: `${t.w}%`, height: `${t.h}%` }}
                  plan
                  className="absolute"
                />
              ))}
            </div>
          ) : (
            <div key={section?.id} className="lp-enter lp-tiles [--tile-min:9.375rem]">
              {tables.map((t) => (
                <TableTile key={t.id} table={t} orders={floor.data?.tables[t.id] ?? []} reservation={reservationOf(t)} call={callOf(t)} now={now} onClick={() => tapTable(t)} className="min-h-28 md:h-32" />
              ))}
            </div>
          )}
        </div>
        <footer className="hidden shrink-0 flex-wrap items-center gap-x-5 gap-y-1 border-t border-[var(--admin-divider)] px-5 py-3 text-xs text-muted sm:flex">
          <Legend className="border border-[var(--admin-border-strong)] bg-surface" label={tt('siparisler.bosAdisyon')} />
          <Legend className="[background:var(--table-busy)]" label={tt('masalar.doluKisa')} />
          <Legend className="shadow-[inset_2px_0_0_var(--table-busy-edge),inset_5px_0_0_var(--table-flag)] [background:var(--table-busy)]" label={tt('masalar.hesapIstendi')} />
          <Legend className="shadow-[inset_0_-2px_0_var(--table-busy-edge),inset_0_-5px_0_var(--table-flag)] [background:var(--table-busy)]" label={tt('masalar.kismen')} />
          {/* Online sipariş yalnız siteye bağlı kasada gelir (DS-2) */}
          {!!boot.integrations.laffogatoUrl && <Legend className="border border-violet-line bg-violet-soft" label="Online" />}
          <Legend className="border border-[var(--admin-border-strong)] bg-surface" dot label={tt('masalar.rezerve')} />
        </footer>
      </section>

      {/* Masasız siparişler: geniş ekranda sağdaki kartta, darda yaprağın altında saç teliyle ayrılan bölüm */}
      <div className="shrink-0 border-t border-[var(--admin-border)] lg:hidden">{othersList}</div>

      <Modal open={!!choose} onClose={() => setChoose(null)} title={choose ? tt('masalar.hesaplari', { ad: choose.table.name }) : ''} size="sm">
        <div className="space-y-2 p-4">
          {choose?.orders.map((o) => {
            const online = o.source === 'laffogato';
            const checkNo = choose.orders.filter((x) => x.source === 'pos').indexOf(o) + 1;
            return (
              <button key={o.id} onClick={() => navigate(`/adisyon/${o.id}`)} className="flex min-h-12 w-full items-center justify-between gap-3 rounded-xl border border-line px-4 text-left transition-colors duration-150 hover:border-[var(--admin-border-field)] hover:bg-hover active:bg-press">
                <span className="flex min-w-0 items-center gap-2 text-sm font-medium">
                  {online && <Globe className="size-4 shrink-0 text-[var(--admin-hue-violet)]" />}
                  <span className="truncate">
                    {online ? tt('masalar.onlineSiparis') : tt('masalar.hesap', { no: checkNo })} <span className="text-muted">#{o.no}</span>
                  </span>
                </span>
                {online ? <span className="shrink-0 text-xs font-medium text-violet-ink">{tt('siparisler.sitedeOdendi')}</span> : <span className="tabular shrink-0 font-semibold">{tlShort(o.total)}</span>}
              </button>
            );
          })}
          <Button block icon={<Plus className="size-4" />} onClick={() => choose && open.mutate({ type: 'masa', tableId: choose.table.id, newCheck: true })}>
            {choose?.orders.some((o) => o.source === 'pos') ? tt('masalar.yeniAyriHesap') : tt('masalar.yeniHesap')}
          </Button>
        </div>
      </Modal>

      <TakeawayModal kind={takeaway} onClose={() => setTakeaway(null)} onCreate={(body) => open.mutate(body)} busy={open.isPending} />
    </Stage>
  );
}

/** Sitedeki karaoke rezervasyonu (yan listede): saat aralığı, ad, kişi, ödeme durumu, not */
function SiteKaraokeRow({ booking: b, past }: { booking: SiteKaraokeBookingDTO; past: boolean }) {
  const t = useT();
  const dil = useDilDegeri();
  const pay = bookingPayment(b, dil);
  return (
    <div className={cn('rounded-lg px-1 py-1.5 text-sm', past && 'opacity-60')}>
      <div className="flex items-center gap-2">
        <Mic2 className="size-3.5 shrink-0 text-[var(--admin-hue-violet)]" aria-label={t('masalar.karaokeOdasi')} />
        <span className="tabular font-semibold">{bookingHours(b)}</span>
        <span className="min-w-0 flex-1 truncate">{b.firstName || t('masalar.adsiz')}</span>
        <span className="text-xs text-muted">{t(b.guests === 1 ? 'masalar.kisiTek' : 'masalar.kisi', { sayi: b.guests })}</span>
      </div>
      <div className="mt-0.5 flex flex-wrap items-center gap-1.5 pl-5">
        <Badge tone={pay.tone}>{pay.text}</Badge>
        {b.session?.active && <span className="text-xs text-muted">{t('masalar.sayacta', { no: b.session.orderNo })}</span>}
      </div>
      {b.note && (
        <div className="truncate pl-5 text-xs italic text-ink-2" title={b.note}>
          {b.note}
        </div>
      )}
    </div>
  );
}

/** Açıklama satırı: kutucuk kartın tonuyla aynı; Rezerve, karttaki saat çipinin mavi hapı */
function Legend({ className, dot, label }: { className: string; dot?: boolean; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      {/* Kutucuk masa kartının küçük kopyası (köşeli): kart nasılsa açıklama da öyle */}
      <span className={cn('relative size-3.5 rounded-[4px]', className)}>{dot && <span className="absolute inset-[3px] rounded-full bg-[var(--admin-blue)]" />}</span>
      {label}
    </span>
  );
}

/** Masa kartındaki çağrı hapının kısa sebebi */
const CALL_SHORT: Record<string, DilAnahtari> = { waiter: 'cagri.garsonKisa', water: 'cagri.suKisa', napkin: 'cagri.peceteKisa' };

/**
 * Masa (kitin gemi kartı): boş masa kesikli kenarlı açık kart, dolu masa marka turuncusunun degradesinde (uzaktan bir
 * bakışta ayrılır), tutar kartın en büyük yazısı. Hesap istendi soldaki beyaz şerit ve beyaz "Hesap" hapı (kitin zamanı
 * daralan rengi), kısmen ödendi altta beyaz ilerleme çubuğu ve kalan tutar; yalnız sitede ödenmiş siparişi
 * olan masa mor. Bara gitmiş ve hazır kalemler küçük hap, hazır olan yeşil ve nabızlı. Masadan açık çağrı köşede mor
 * zil hapı (genişte sebebi: "Su"). Yuvarlak masada içerik ortada.
 *
 * Kart her boyda düğme kalır (22-23 Kas 2026, sahip: "butonlar her ekrana tam uyumlu değil"): içerik karta sığmazsa
 * kesilmez, sırayla sadeleşir. Ene göre (`@min-[…]`): tutarın boyu, süre satırı, hapların yazısı. Planda (`plan`) boya
 * göre de (`tile-*`, index.css): alçalan kartta önce süre/garson satırı, sonra iç boşluk ve tutarın boyu, sonra rozet
 * satırı köşeye iner (yalnız hazır sayısı), en alçakta ad ve tutar tek satırda. Kısmen ödenmiş masada süre satırının
 * yerini kalan tutar alır (ikisi birden 110 px'lik karta sığmıyordu)
 */
function TableTile({
  table,
  orders,
  reservation,
  call,
  now,
  onClick,
  plan,
  className,
  style,
}: {
  table: TableDTO;
  orders: FloorOrderSummary[];
  reservation?: { time: string; name: string; guests: number; status: string };
  call?: TableCallDTO;
  now: number;
  onClick: () => void;
  /** Plan görünümü: kartın eni ve boyu plandan gelir (yüzde); içerik boya göre de sadeleşir */
  plan?: boolean;
  className?: string;
  style?: React.CSSProperties;
}) {
  const t = useT();
  const dil = useDilDegeri();
  const busy = orders.length > 0;
  // Tutar, hesap ve kısmi ödeme yalnız kasanın adisyonlarından: sunucu sitede ödenmiş QR siparişini tutarı kadar ödenmiş
  // yazar; toplama girse yalnız onu olan masa borçlu "Dolu", yanında adisyon olan masa "Kısmen ödendi" görünürdü
  const pos = orders.filter((o) => o.source === 'pos');
  const online = pos.length < orders.length;
  const total = pos.reduce((a, o) => a + o.total, 0);
  const paid = pos.reduce((a, o) => a + o.paid, 0);
  const billed = pos.some((o) => o.billPrintedAt);
  const partial = paid > 0 && paid < total;
  const pending = orders.reduce((a, o) => a + o.pendingKitchen, 0);
  const ready = orders.reduce((a, o) => a + o.readyToServe, 0);
  const openedAt = Math.min(...orders.map((o) => o.openedAt));
  const room = orders.find((o) => o.roomStartedAt)?.roomStartedAt ?? null;
  // Açılmış ama sipariş girilmemiş adisyon "₺0" yazmaz (çalışan oda sayacı boş sayılmaz: ücreti kalemde görünmez)
  const empty = pos.length > 0 && !room && pos.every((o) => o.itemCount === 0);
  const tone = !busy ? 'free' : !pos.length ? 'online' : partial ? 'partial' : billed ? 'billed' : 'busy';
  const inked = tone === 'busy' || tone === 'billed' || tone === 'partial';
  const round = table.shape === 'round';
  // Turuncu kartta ikincil yazı da beyaz (degradenin en açık durağında 4.5:1; saydamlık bunun altına indirirdi)
  const soft = inked ? 'text-white' : 'text-ink-2';
  const elapsed = room ? t('masalar.odaSuresi', { sure: fmtElapsed(room, now, dil) }) : fmtAgo(openedAt, now, dil);

  return (
    <button
      onClick={onClick}
      style={style}
      className={cn(
        'group relative flex overflow-hidden text-left transition-[border-color,background-color,transform,box-shadow] duration-150 active:scale-[0.98] motion-reduce:active:scale-100',
        // Planda adlı kap: hem ene hem boya sorgulanır; listede yalnız ene (boyu içeriği kadar)
        plan ? '[container:tile/size]' : '@container',
        round ? 'rounded-[999px]' : 'rounded-2xl',
        // Boş masa (sade): beyaz kart, ince düz çerçeve ve çok hafif gölge; salonun noktalı zemininden ayrışır. Üstüne gelince
        // çerçeve turuncu, kart kalkar
        tone === 'free' && 'border border-[var(--admin-border-strong)] bg-surface shadow-[var(--shadow-control)] hover:-translate-y-0.5 hover:border-[var(--admin-primary)] hover:shadow-[var(--shadow-card)] motion-reduce:hover:translate-y-0',
        // Dolu masa marka turuncusunun derin degradesinde, beyaz yazı: uzaktan bir bakışta seçilir, salon canlı görünür
        inked && 'text-white shadow-[var(--shadow-lift)] [background:var(--table-busy)] hover:[background:var(--table-busy-hover)]',
        // Hesap istendi: soldaki beyaz şerit (yuvarlak masada iç halka), kenardan 3 px içeride: beyaz zeminde de gece
        // zemininde de seçilir; renk tek başına taşımaz, "Hesap" hapı da var
        tone === 'billed' &&
          (round
            ? 'shadow-[inset_0_0_0_3px_var(--table-busy-edge),inset_0_0_0_6px_var(--table-flag),var(--shadow-lift)]'
            : 'shadow-[inset_3px_0_0_var(--table-busy-edge),inset_7px_0_0_var(--table-flag),var(--shadow-lift)]'),
        // Online (siteden gelen) sipariş her ekranda mor; kenarı öteki durumlar gibi kendi çizgi belirteci
        tone === 'online' && 'border border-violet-line bg-violet-soft hover:border-[var(--admin-hue-violet)]',
        className,
      )}
    >
      {/* İç boşluk kabın kendisinde değil burada: kap sorgusu kabın kendi biçimini değiştiremez */}
      <span
        className={cn(
          'flex min-w-0 flex-1 flex-col gap-1 p-3 tile-short:p-2 tile-flat:flex-row tile-flat:items-center tile-flat:gap-2 tile-flat:py-1',
          round ? 'items-center justify-center text-center' : busy || reservation ? 'justify-between' : 'justify-start',
        )}
      >
      <div className={cn('flex w-full min-w-0 items-start gap-1 tile-flat:w-auto tile-flat:flex-1 tile-flat:items-center', round && 'justify-center')}>
        {/* Masanın adı Gabarito kalın; boş masada soluk. Dar kartta kısalırsa tam adı ipucunda */}
        <span className="truncate font-headline text-[15px] font-bold leading-tight tracking-[-0.02em] @min-[6rem]:text-base" title={table.name}>
          {table.name}
        </span>
        {!round && <span className="flex-1" />}
        <span className={cn('flex shrink-0 items-center gap-1', soft)}>
          {/* Masadan çağrı: sitenin mor rengi, zil; dar kartta yalnız ikon (sebep ekran okuyucuda ve ipucunda) */}
          {call && (
            <span
              className="inline-flex h-5 items-center gap-1 rounded-full bg-[var(--admin-hue-violet)] px-1.5 text-[11px] font-semibold text-[var(--admin-surface)]"
              title={cagriNedeni(call.reason)}
            >
              <BellRing aria-hidden="true" className="size-3 shrink-0" />
              <span aria-hidden="true" className="hidden @min-[7rem]:inline">
                {t(CALL_SHORT[call.reason] ?? 'masalar.cagri')}
              </span>
              <span className="sr-only">{t('masalar.masaCagrisi', { neden: cagriNedeni(call.reason) })}</span>
            </span>
          )}
          {billed && (
            <span className="inline-flex h-5 items-center gap-1 rounded-full bg-[var(--table-flag)] px-1.5 text-[11px] font-semibold text-[var(--table-flag-ink)]" title={t('masalar.hesapIstendi')}>
              <Receipt aria-hidden="true" className="size-3 shrink-0" />
              <span className="hidden @min-[7rem]:inline">{t('masalar.hesapKisa')}</span>
              <span className="sr-only @min-[7rem]:hidden">{t('masalar.hesapIstendi')}</span>
            </span>
          )}
          {/* Alçak kartta rozet satırına yer yok: hazır sayısı köşeye iner (bekleyen kalem adisyonda görünür) */}
          {ready > 0 && (
            <span className="tabular hidden h-5 items-center gap-0.5 rounded-full bg-white px-1.5 text-[11px] font-semibold text-[var(--table-ready-ink)] tile-mini:inline-flex" title={t(ready === 1 ? 'masalar.kalemHazirTek' : 'masalar.kalemHazir', { sayi: ready })}>
              <Check aria-hidden="true" className="size-3 shrink-0" />
              {ready}
              <span className="sr-only"> {t('masalar.hazir')}</span>
            </span>
          )}
          {/* Online her boyda ve mor: adisyonlu masada da sitedeki sipariş görünür kalır */}
          {online && <Globe className={cn('size-4 shrink-0', inked ? '' : 'text-violet-ink')} aria-label={t('masalar.onlineSiparis')} />}
          {table.kind === 'oda' && <Mic2 className="hidden size-4 shrink-0 @min-[6rem]:block" aria-label={t('masalar.oda')} />}
        </span>
      </div>
      {busy ? (
        <div className={cn('w-full min-w-0 tile-flat:w-auto tile-flat:shrink-0', round && 'text-center')}>
          {tone === 'online' ? (
            // Tahsil edilecek bir şey yok: tutar yerine söz
            <div className="text-[13px] font-semibold leading-tight text-violet-ink">{t('siparisler.sitedeOdendi')}</div>
          ) : empty ? (
            <div className={cn('text-[13px] font-medium leading-tight', soft)}>{t('masalar.bosAdisyon')}</div>
          ) : (
            <TableAmount text={tlShort(total)} />
          )}
          {partial ? (
            // Kısmen ödendi: renk tek başına taşımaz, kalan tutar yazılır (süre satırının yerinde); altta ödenen pay çubuğu
            <div className={cn('tabular mt-1 truncate text-xs font-medium tile-low:hidden', soft)}>
              {t('siparisler.kaldi', { tutar: tlShort(total - paid) })}<span className="hidden @min-[8.5rem]:inline"> · {elapsed}</span>
            </div>
          ) : (
            // Meta satırı: bir dakikadan kısa süre "az önce" ("0 dk" değil), ayraç joinMeta'nın (eşit boşluk); oda sayacı süre
            <div className={cn('mt-1 hidden min-w-0 truncate text-xs @min-[6.5rem]:block tile-low:hidden!', soft)}>
              <span className="tabular">{joinMeta([elapsed, !round && pos[0]?.waiterName])}</span>
            </div>
          )}
          {(pending > 0 || ready > 0) && (
            <div className={cn('mt-1.5 flex gap-1 text-[11px] font-medium tile-mini:hidden', round && 'justify-center')}>
              {pending > 0 && (
                <span className={cn('tabular inline-flex items-center gap-0.5 rounded-full px-2 py-0.5', inked ? 'bg-[var(--table-chip)] text-white' : 'bg-surface text-ink-2 ring-1 ring-inset ring-blue-line')} title={t(pending === 1 ? 'masalar.kalemBardaTek' : 'masalar.kalemBarda', { sayi: pending })}>
                  <ChefHat className="size-3" />
                  {pending}
                </span>
              )}
              {/* Hazır: turuncu kartta beyaz hap, koyu yeşil yazı ve nabız */}
              {ready > 0 && <span className="animate-ring animate-ring-sm motion-reduce:animate-none tabular whitespace-nowrap rounded-full bg-white px-2 py-0.5 font-semibold text-[var(--table-ready-ink)]">{t('siparisler.hazirSayi', { sayi: ready })}</span>}
            </div>
          )}
          {partial && !round && (
            <span aria-hidden="true" className="absolute inset-x-0 bottom-0 h-1.5 bg-[var(--table-chip)]">
              <span className="block h-full bg-white" style={{ width: `${Math.round((paid / total) * 100)}%` }} />
            </span>
          )}
        </div>
      ) : reservation ? (
        <div className="w-full min-w-0 tile-flat:w-auto tile-flat:shrink-0">
          <span className="tabular inline-flex rounded-full bg-[var(--admin-blue-soft)] px-2 py-0.5 text-xs font-medium text-[var(--admin-blue)]">{reservation.time}</span>
          <div className="mt-0.5 hidden truncate text-xs text-ink-2 @min-[6rem]:block tile-mini:hidden!" title={reservation.name}>
            {reservation.name}
          </div>
        </div>
      ) : (
        // Odanın ikonu köşede (mikrofon); satırda ücretin türü
        <span className={cn('hidden items-center gap-1 text-[13px] text-muted @min-[5rem]:inline-flex tile-flat:hidden!', round && 'justify-center')}>
          {table.kind === 'oda' ? <Clock3 aria-hidden="true" className="size-3.5 shrink-0" /> : <Users aria-hidden="true" className="size-3.5 shrink-0" />}
          {table.kind === 'oda' ? t('masalar.saatlikUcret') : t('masalar.kisilik', { sayi: table.seats })}
        </span>
      )}
      </span>
    </button>
  );
}

function TakeawayModal({
  kind,
  onClose,
  onCreate,
  busy,
}: {
  kind: null | 'gelal' | 'paket';
  onClose: () => void;
  onCreate: (body: Record<string, unknown>) => void;
  busy: boolean;
}) {
  const t = useT();
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [note, setNote] = useState('');
  const [addressError, setAddressError] = useState<string | null>(null);
  const addressRef = useRef<HTMLTextAreaElement>(null);
  const fine = useFinePointer();
  if (!kind) return null;
  const submit = () => {
    // Paket adressiz açılmaz: düğme sessizce soluk kalmaz, ileti alanın altında
    if (kind === 'paket' && !address.trim()) {
      setAddressError(t('masalar.adresGerekli'));
      addressRef.current?.focus();
      return;
    }
    onCreate({ type: kind, deliveryName: name || null, deliveryPhone: phone || null, deliveryAddress: kind === 'paket' ? address || null : null, note: note || null });
  };
  return (
    <Modal
      open
      onClose={onClose}
      title={kind === 'gelal' ? t('masalar.gelalSiparisi') : t('masalar.paketSiparisi')}
      subtitle={kind === 'paket' ? t('masalar.paketAlt') : t('masalar.gelalAlt')}
      footer={
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>{t('ui.vazgec')}</Button>
          <Button variant="primary" loading={busy} onClick={submit}>
            {t('masalar.siparisiAc')}
          </Button>
        </div>
      }
    >
      <div className="grid gap-3 p-5 sm:grid-cols-2">
        <Field label={t('masalar.ad')}>
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder={t('masalar.adOrnek')} autoFocus={fine} autoCapitalize="words" enterKeyHint="next" />
        </Field>
        <Field label={t('masalar.telefon')}>
          <Input type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" spellCheck={false} placeholder={t('musteri.telefonOrnek')} />
        </Field>
        {kind === 'paket' && (
          <Field label={t('masalar.adres')} className="sm:col-span-2" required error={addressError}>
            <Textarea
              ref={addressRef}
              value={address}
              onChange={(e) => {
                setAddress(e.target.value);
                setAddressError(null);
              }}
              autoComplete="off"
              spellCheck={false}
              placeholder={t('masalar.adresOrnek')}
            />
          </Field>
        )}
        <Field label={t('masalar.not')} className="sm:col-span-2">
          <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder={t('masalar.notOrnek')} />
        </Field>
      </div>
    </Modal>
  );
}

/**
 * Masa kartının tutarı. Para birimi kodla yazılıyorsa ("KES 1,234,560", Türk lirasının "₺"sinden üç harf uzun) yazı kartın
 * enine sığacak kadar küçülür (kap sorgusu birimi, kartın iç boşluğu düşülür); tek harfli simgede bugünkü boylar
 */
function TableAmount({ text }: { text: string }) {
  if (paraSimgesi().length <= 1) return <div className="tabular font-headline text-[20px] font-bold leading-none tracking-[-0.045em] @min-[6rem]:text-[26px] tile-short:text-[20px]!">{text}</div>;
  return (
    <div
      className="tabular whitespace-nowrap font-headline text-[length:min(20px,var(--tutar-sigar))] font-bold leading-none tracking-[-0.045em] @min-[6rem]:text-[length:min(26px,var(--tutar-sigar))] tile-short:text-[length:min(20px,var(--tutar-sigar))]!"
      style={{ '--tutar-sigar': `calc((100cqi - 1.5rem) / ${(0.6 * text.length).toFixed(2)})` } as CSSProperties}
    >
      {text}
    </div>
  );
}
