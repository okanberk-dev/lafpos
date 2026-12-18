import { useInfiniteQuery } from '@tanstack/react-query';
import { Boxes, ChevronRight, History } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { StokBakiyeDTO, StokHareketDTO, StokHareketleriDTO, StokListesiDTO } from '@shared/types';
import { fmtDateTime } from '@shared/time';
import { Badge, Card, EmptyState, PageHeader, QuickLook } from '@/components/admin/ui';
import { Button } from '@/components/ui/Button';
import { SearchInput } from '@/components/ui/Field';
import { ErrorState, ListSkeleton } from '@/components/ui/misc';
import { get } from '@/lib/api';
import { useT } from '@/lib/dil';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/cn';
import { MalKabulOkutma } from './MalKabulOkutma';
import { StokBelgeleri } from './StokBelgeleri';

/** Yazdıkça aramanın bekleyişi; okuyucunun Enter'ı beklemez */
const ARA_BEKLE = 300;

/** İşaretli adet: artı işaretli, eksi gerçek eksi imiyle (tire değil) */
const adet = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0');
/** Bakiye: eksi gerçek eksi imiyle */
const kalan = (n: number) => (n < 0 ? `−${-n}` : String(n));

/** Odak bir yazı alanında mı (okuyucu yakalaması o zaman karışmaz) */
function yaziAlaninda(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  return el.isContentEditable || el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement;
}

/**
 * Yönetim › Stok (KP-16a; server/routes/stok.ts): mağaza kasasının stok defteri, salt okunur. Ürünlerin kalan adedi,
 * adla, barkodla ya da stok koduyla arama, ürünün hareket geçmişi. Klavye gibi çalışan barkod okuyucu arama alanına
 * yazar ve Enter basar: tam eşleşen ürün varsa geçmişi hemen açılır. Odak başka yerdeyken okutulan ilk karakter arama
 * alanına yönlenir. Bölüm yalnız mağaza profilinde (perakende ve `stok` özelliği) görünür; kafe kasasında menüde yok,
 * uç 403 döner. Satış ekranı adet göstermez. Altta panelden gelen stok belgeleri (KP-16b, `StokBelgeleri`) ve panelde açık
 * mal kabule kasadan okutma penceresi (KP-55a, `MalKabulOkutma`; açıkken okuyucu o pencerenin kod alanına yazar)
 */
export default function StokAdmin() {
  const t = useT();
  const [ara, setAra] = useState('');
  const [aranan, setAranan] = useState('');
  const [secili, setSecili] = useState<StokBakiyeDTO | null>(null);
  /** Okutma penceresi açık mal kabul */
  const [kabul, setKabul] = useState<number | null>(null);
  /** Enter ile gönderilen arama: sonucu tek ürünse o ürün açılır */
  const okutulan = useRef<string | null>(null);
  const alan = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const id = setTimeout(() => setAranan(ara.trim()), ARA_BEKLE);
    return () => clearTimeout(id);
  }, [ara]);

  // Okuyucu: odak yazı alanında değilken basılan karakter arama alanına gider (çekmece ya da okutma penceresi açıkken değil)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (secili || kabul != null || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.key.length !== 1 || yaziAlaninda(e.target)) return;
      alan.current?.focus();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [secili, kabul]);

  const liste = useInfiniteQuery({
    queryKey: ['stok-defteri', 'liste', aranan],
    queryFn: ({ pageParam }) => get<StokListesiDTO>(`/stock?${new URLSearchParams({ ...(aranan ? { q: aranan } : {}), sayfa: String(pageParam) })}`),
    initialPageParam: 0,
    getNextPageParam: (son) => ((son.sayfa + 1) * son.sayfaBoyu < son.toplam ? son.sayfa + 1 : undefined),
  });

  // Okutulan kodun sonucu gelince: tam eşleşen ürün açılır, yoksa bildirim
  const ilk = liste.data?.pages[0];
  useEffect(() => {
    if (!ilk || okutulan.current === null || okutulan.current !== aranan) return;
    const kod = okutulan.current;
    okutulan.current = null;
    // Bulunan ürünün geçmişi açılır (ayrıca bildirim yok); hiçbir ürün yoksa okutulan kod söylenir
    if (ilk.tam) setSecili(ilk.tam);
    else if (ilk.toplam === 0) toast.warn(t('stok.okutulanYok', { kod }));
  }, [ilk, aranan, t]);

  const gonder = () => {
    const kod = ara.trim();
    if (!kod) return;
    okutulan.current = kod;
    if (kod === aranan && ilk) {
      // Aynı kod yeniden okutuldu: sorgu değişmez, sonuç hazır
      okutulan.current = null;
      if (ilk.tam) setSecili(ilk.tam);
      return;
    }
    setAranan(kod);
  };

  const satirlar = liste.data?.pages.flatMap((p) => p.satirlar) ?? [];
  const toplam = ilk?.toplam ?? 0;

  return (
    <div className="space-y-4">
      <PageHeader title={t('stok.baslik')} description={t('stok.aciklama')} />
      <Card
        flush
        divided
        title={aranan ? t('stok.bulunan', { sayi: toplam }) : t('stok.urunSayisi', { sayi: toplam })}
        actions={
          <SearchInput
            ref={alan}
            value={ara}
            onChange={setAra}
            label={t('stok.ara')}
            placeholder={t('stok.araIpucu')}
            dense
            wrapperClassName="w-full sm:w-80"
            // Fareli kasada okuyucu hemen yazabilsin; dokunmatikte klavye kendiliğinden açılmasın
            autoFocus={typeof window !== 'undefined' && window.matchMedia?.('(pointer: fine)').matches}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                gonder();
              }
            }}
          />
        }
      >
        {liste.isPending ? (
          <ListSkeleton rows={6} />
        ) : liste.isError ? (
          <ErrorState compact title={t('stok.alinamadi')} error={liste.error} onRetry={() => void liste.refetch()} retrying={liste.isFetching} className="m-4" />
        ) : satirlar.length === 0 ? (
          aranan ? (
            <EmptyState
              bare
              icon={<Boxes />}
              title={t('stok.aramaBosBaslik')}
              action={
                <Button
                  onClick={() => {
                    setAra('');
                    setAranan('');
                    alan.current?.focus();
                  }}
                >
                  {t('stok.aramayiTemizle')}
                </Button>
              }
            >
              {t('stok.aramaBosMetin', { ara: aranan })}
            </EmptyState>
          ) : (
            <EmptyState bare icon={<Boxes />} title={t('stok.bosBaslik')}>
              {t('stok.bosMetin')}
            </EmptyState>
          )
        ) : (
          <>
            <ul className="divide-y divide-[var(--admin-divider)]" aria-busy={liste.isFetching || undefined}>
              {satirlar.map((s) => (
                <li key={s.productId}>
                  <StokSatiri s={s} onOpen={() => setSecili(s)} />
                </li>
              ))}
            </ul>
            {liste.hasNextPage && (
              <div className="flex justify-center border-t border-[var(--admin-divider)] p-3">
                <Button variant="ghost" loading={liste.isFetchingNextPage} onClick={() => void liste.fetchNextPage()}>
                  {t('stok.dahaFazla')}
                </Button>
              </div>
            )}
          </>
        )}
      </Card>
      <StokBelgeleri onOkut={setKabul} />
      <HareketCekmecesi urun={secili} onClose={() => setSecili(null)} />
      <MalKabulOkutma belge={kabul} onClose={() => setKabul(null)} />
    </div>
  );
}

function StokSatiri({ s, onOpen }: { s: StokBakiyeDTO; onOpen: () => void }) {
  const t = useT();
  const kodlar = [s.barcode && [t('stok.barkod'), s.barcode], s.sku && [t('stok.stokKodu'), s.sku]].filter((k): k is [string, string] => !!k);
  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex min-h-14 w-full items-center gap-3 px-4 py-2.5 text-left transition-colors hover:bg-[var(--admin-panel)] focus-visible:bg-[var(--admin-panel)] focus-visible:outline-none sm:px-5"
    >
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="min-w-0 break-words text-sm font-semibold text-[var(--admin-text)]">{s.name}</span>
          {!s.onSale && <Badge>{t('stok.satistaDegil')}</Badge>}
        </span>
        {kodlar.length > 0 && (
          <span className="mt-0.5 flex flex-wrap gap-x-3 text-xs text-[var(--admin-text-mute)]">
            {kodlar.map(([ad, deger]) => (
              <span key={ad} className="min-w-0 [overflow-wrap:anywhere]">
                {ad} <span className="tabular-nums text-[var(--admin-text-soft)]">{deger}</span>
              </span>
            ))}
          </span>
        )}
      </span>
      <span className="shrink-0 text-right">
        {s.tracked ? (
          <span className={cn('block text-lg font-semibold tabular-nums', s.qty < 0 ? 'text-[var(--admin-danger-ink)]' : 'text-[var(--admin-text)]')} title={s.qty < 0 ? t('stok.eksiNot') : undefined}>
            {kalan(s.qty)}
          </span>
        ) : (
          <span className="block text-xs text-[var(--admin-text-mute)]">{t('stok.hareketYok')}</span>
        )}
        {s.tracked && s.updatedAt && <span className="block text-[11px] text-[var(--admin-text-mute)] tabular-nums">{fmtDateTime(s.updatedAt)}</span>}
      </span>
      <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-[var(--admin-text-mute)]" />
    </button>
  );
}

function HareketCekmecesi({ urun, onClose }: { urun: StokBakiyeDTO | null; onClose: () => void }) {
  const t = useT();
  const q = useInfiniteQuery({
    queryKey: ['stok-defteri', 'hareketler', urun?.productId],
    queryFn: ({ pageParam }) => get<StokHareketleriDTO>(`/stock/${encodeURIComponent(urun!.productId)}/moves${pageParam ? `?once=${pageParam}` : ''}`),
    initialPageParam: 0,
    getNextPageParam: (son) => son.devami ?? undefined,
    enabled: !!urun,
  });
  const guncel = q.data?.pages[0]?.urun ?? urun;
  const hareketler = q.data?.pages.flatMap((p) => p.hareketler) ?? [];
  return (
    <QuickLook
      open={!!urun}
      onClose={onClose}
      label={t('stok.gecmis')}
      title={guncel?.name ?? ''}
      subtitle={guncel ? `${t('stok.kalan')}: ${kalan(guncel.qty)}${guncel.qty < 0 ? ` · ${t('stok.eksiNot')}` : ''}` : undefined}
    >
      <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-[var(--admin-text)]">
        <History aria-hidden="true" className="size-4 text-[var(--admin-text-mute)]" />
        {t('stok.gecmis')}
      </h3>
      {q.isPending ? (
        <ListSkeleton rows={5} className="p-0" />
      ) : q.isError ? (
        <ErrorState compact title={t('stok.gecmisAlinamadi')} error={q.error} onRetry={() => void q.refetch()} retrying={q.isFetching} />
      ) : hareketler.length === 0 ? (
        <EmptyState bare icon={<History />} title={t('stok.gecmisBos')}>
          {t('stok.gecmisBosMetin')}
        </EmptyState>
      ) : (
        <>
          <ul className="divide-y divide-[var(--admin-divider)]">
            {hareketler.map((h) => (
              <HareketSatiri key={h.id} h={h} />
            ))}
          </ul>
          {q.hasNextPage && (
            <div className="mt-3 flex justify-center">
              <Button variant="ghost" loading={q.isFetchingNextPage} onClick={() => void q.fetchNextPage()}>
                {t('stok.dahaFazla')}
              </Button>
            </div>
          )}
        </>
      )}
    </QuickLook>
  );
}

function HareketSatiri({ h }: { h: StokHareketDTO }) {
  const t = useT();
  const kaynak = h.orderNo != null ? t('stok.siparis', { no: h.orderNo }) : h.ref ? t('stok.belge', { ref: h.ref }) : null;
  const alt = [fmtDateTime(h.at), kaynak, h.userName].filter(Boolean).join(' · ');
  return (
    <li className="flex items-start gap-3 py-2.5">
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium text-[var(--admin-text)]">{t(`stok.tur.${h.type}`)}</span>
        <span className="block text-xs text-[var(--admin-text-mute)] tabular-nums">{alt}</span>
        {h.effectiveAt != null && <span className="block text-xs text-[var(--admin-text-mute)] tabular-nums">{t('stok.etkin', { an: fmtDateTime(h.effectiveAt) })}</span>}
      </span>
      <span className={cn('shrink-0 text-base font-semibold tabular-nums', h.qty < 0 ? 'text-[var(--admin-text)]' : 'text-[var(--admin-success)]')}>{adet(h.qty)}</span>
    </li>
  );
}
