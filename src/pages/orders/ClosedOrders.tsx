import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bike, Globe, Minus, Plus, Printer, ReceiptText, ShoppingBag, Store, Trash2, Undo2, UtensilsCrossed } from 'lucide-react';
import { Fragment, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import type { DegisimDTO } from '@shared/degisim';
import { hediyeFisiOlur } from '@shared/hediye-fisi';
import { CLOSED_PAGE_DEFAULT, type ClosedOrderDetailDTO, type ClosedOrderRow, type ClosedOrdersDTO, type FisOdemeSatiri, HISTORY_QUERY_MAX } from '@shared/history';
import { ISLEM_KODU_UZUNLUK, islemKoduBicimi, islemKoduNormal, islemKoduSorulur } from '@shared/islem-kodu';
import { paraKesri, tl } from '@shared/money';
import { refundCalc, refundKeeps } from '@shared/order-calc';
import { islemKoduAcik } from '@shared/profil';
import type { KalemIadeFisiDTO, OrderDTO } from '@shared/types';
import { addDays, currentBusinessDate, fmtTime } from '@shared/time';
import { cesitliAd } from '@shared/urun-alanlari';
import { DegisimDugmesi } from '@/components/DegisimDugmesi';
import { HediyeFisiDugmesi } from '@/components/HediyeFisiDugmesi';
import { PlatformBadge } from '@/components/PlatformBadge';
import { Button } from '@/components/ui/Button';
import { Field, Input, SearchInput, Segmented, Select, Toggle } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { Terim } from '@/components/ui/Terim';
import { Badge, EmptyState, ErrorState, FLOAT_CARD, Notice, Skeleton } from '@/components/ui/misc';
import { promptDialog } from '@/components/ui/Confirm';
import { errorMessage, get, post } from '@/lib/api';
import { withApproval } from '@/lib/approval';
import { toast } from '@/lib/toast';
import { useCan } from '@/lib/auth';
import { type Ceviri, type Dil, t as tAnlik, useDilDegeri, useT } from '@/lib/dil';
import { hazirAd, kalemNotu, nedenAdi, secenekMetni } from '@/lib/kafe-dil';
import { useEk } from '@/lib/profilKapisi';
import { useBoot } from '@/lib/boot';
import { cn } from '@/lib/cn';
import { DegisimKagidi } from '@/lib/degisim-kagidi';
import { BillReceipt, IadeFisi, printNow } from '@/lib/print';
import { orderCardName } from '@/lib/readyToHand';
import { useServiceMode } from '@/lib/serviceMode';
import { kisaGun } from '@/lib/rapor-bicim';
import { joinMeta } from '@/lib/text';

/**
 * Kapanmış siparişi iptal (uzun basış ve dökümdeki düğme): neden sorulur, yetkili onayı (PIN) istenir; ödemeler ve adisyon
 * tek işlemde iptal edilir (server orders.cancelClosedOrder). Yalnız bugünün kasa siparişi
 */
async function cancelClosed(id: string, label: string, total: number, fiscal: boolean): Promise<boolean> {
  // Ekranın etkin dili (pencere ve bildirim bileşen dışında kurulur)
  const t = tAnlik;
  const reason = await promptDialog({
    title: t('siparisler.iptal.baslik'),
    body: t(fiscal ? 'siparisler.iptal.metinYazarkasa' : 'siparisler.iptal.metin', { ad: label, tutar: tl(total) }),
    label: t('siparisler.iptal.neden'),
    placeholder: t('siparisler.iptal.ornek'),
    maxLength: 200,
    required: t('siparisler.iptal.nedenYazin'),
    confirmLabel: t('siparisler.iptal.baslik'),
    tone: 'danger',
  });
  if (!reason) return false;
  try {
    const done = await withApproval((pin) => post(`/orders/${id}/cancel-closed`, { reason, approverPin: pin }));
    if (!done) return false;
    toast.ok(t('siparisler.iptal.edildi'));
    return true;
  } catch (e) {
    toast.err(errorMessage(e));
    return false;
  }
}

/** Uzun basış (yarım saniye): dokunmatikte ve farede; uzun basıştan sonra gelen tıklama yutulur */
function useLongPress(onLong: () => void, ms = 550) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fired = useRef(false);
  const clear = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };
  return {
    fired,
    handlers: {
      onPointerDown: () => {
        fired.current = false;
        clear();
        timer.current = setTimeout(() => {
          fired.current = true;
          onLong();
        }, ms);
      },
      onPointerUp: clear,
      onPointerLeave: clear,
      onPointerCancel: clear,
      onContextMenu: (e: { preventDefault: () => void }) => e.preventDefault(),
    },
  };
}

/** "2026-11-22" → "22 Kasım 2026"; İngilizcede "22 November 2026" */
const fmtDay = (d: string, dil: Dil = 'tr') => new Date(`${d}T12:00:00`).toLocaleDateString(dil === 'en' ? 'en-GB' : 'tr-TR', { day: 'numeric', month: 'long', year: 'numeric' });

/**
 * Kapanan listesinin dönemi (yalnız rapor yetkisiyle; sunucu da denetler): bugün, son 7 ve son 30 gün (günler arası aralık,
 * bugün dahil) ya da seçilen tek gün. Personel yalnız bugünü görür, seçim çizilmez
 */
type Donem = 'bugun' | 'son7' | 'son30' | 'gun';
const DONEMLER: Donem[] = ['bugun', 'son7', 'son30', 'gun'];
const ARALIK_GUN = { son7: 7, son30: 30 } as const;

/**
 * Siparişler › Kapanan: günün kapanan adisyonları, en son kapanan üstte, sayfa sayfa. Arama no, masa, müşteri, ürün adı ve
 * tutarla (sunucu günün bütün kapananlarında arar; "450" ya da "450,00" toplamı da bulur). Önceki günler ve günler arası
 * aralık (Son 7 gün, Son 30 gün) yalnız rapor yetkisiyle (`rapor.gor`; sunucu da denetler); aralıkta kartta adisyonun günü
 * yazar. Personel bugünü görür. Karta dokununca adisyonun dökümü: kalemler, iptal ve ikramlar, ödemeler (kör kasada gizli),
 * yazarkasa fişi ve Hesabı yeniden yazdır.
 */
export function ClosedOrders({ gelen, onGeldi }: { gelen?: { id: string; no: number } | null; onGeldi?: () => void } = {}) {
  const can = useCan();
  const t = useT();
  const dil = useDilDegeri();
  const mode = useServiceMode();
  const reports = can('rapor.gor');
  // İade aramasından gelen bugünün fişi (KS14): numarasıyla aranmış, dökümü açık. Bir kez (sekmeye dönüşte yeniden açılmaz)
  const [search, setSearch] = useState(() => (gelen ? String(gelen.no) : ''));
  const [q, setQ] = useState(() => (gelen ? String(gelen.no) : ''));
  useEffect(() => {
    if (gelen) onGeldi?.();
    // Yalnız ilk çizimde
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    const id = setTimeout(() => setQ(search.trim()), 300);
    return () => clearTimeout(id);
  }, [search]);
  const [donem, setDonem] = useState<Donem>('bugun');
  // "Gün seç"in günü ('' bugün)
  const [date, setDate] = useState('');
  const [openId, setOpenId] = useState<string | null>(() => gelen?.id ?? null);
  const qc = useQueryClient();
  const boot = useBoot();
  // Aralığın bugünü: sunucunun son yanıtındaki iş günü (aralık bugünü geçemez), gelmeden açılış verisinin günü (Raporlar gibi)
  const [sunucuBugun, setSunucuBugun] = useState('');
  const bugun = sunucuBugun || currentBusinessDate(boot.day?.date);
  const aralik = reports && donem !== 'bugun' && donem !== 'gun' ? { from: addDays(bugun, -(ARALIK_GUN[donem] - 1)), to: bugun } : null;
  const gun = reports && donem === 'gun' ? date : '';
  // Sorgu anahtarının üçüncü parçası seçim: '' bugün, gün ya da "başlangıç_bitiş"
  const secim = aralik ? `${aralik.from}_${aralik.to}` : gun;

  const list = useInfiniteQuery({
    queryKey: ['orders', 'kapanan', secim, q],
    initialPageParam: '',
    queryFn: ({ pageParam }) =>
      get<ClosedOrdersDTO>(
        `/history/orders?${new URLSearchParams({ limit: String(CLOSED_PAGE_DEFAULT), ...(aralik ?? (gun ? { date: gun } : {})), ...(q ? { q } : {}), ...(pageParam ? { before: pageParam } : {}) })}`,
      ),
    getNextPageParam: (last) => last.next ?? undefined,
    // Arama ya da gün değişirken eski liste ekranda kalır (iskelet yanıp sönmez)
    placeholderData: (prev) => prev,
  });
  const first = list.data?.pages[0];
  const rows = list.data?.pages.flatMap((p) => p.rows) ?? [];
  const today = first?.today ?? '';
  useEffect(() => {
    if (today) setSunucuBugun(today);
  }, [today]);
  const shownDate = first?.date ?? gun;
  const isToday = !aralik && (!gun || gun === today);
  // Aralığın yazımı ("12 Ara – 18 Ara") ve kartın günü ("Bugün", "Dün", "16 Ara")
  const aralikMetni = aralik ? `${kisaGun(aralik.from, dil)} – ${kisaGun(aralik.to, dil)}` : '';
  const gunAdi = (d: string) => (d === bugun ? t('siparisler.kapanan.bugun') : d === addDays(bugun, -1) ? t('siparisler.kapanan.dun') : kisaGun(d, dil));
  const donemAdi = (k: Donem) => (k === 'bugun' ? t('siparisler.kapanan.bugun') : k === 'gun' ? t('siparisler.kapanan.gunSec') : t('siparisler.kapanan.sonGun', { sayi: ARALIK_GUN[k] }));

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-end gap-2">
        <SearchInput
          label={t('siparisler.kapanan.ara')}
          placeholder={t('siparisler.kapanan.araOrnek')}
          value={search}
          onChange={setSearch}
          maxLength={HISTORY_QUERY_MAX}
          // Dönem seçimi yanındayken dikey tablette arama kendi satırında (örnek metin kırpılmasın); personelde bugünkü gibi
          wrapperClassName={cn('min-w-0 flex-1 sm:max-w-md', reports ? 'basis-72' : 'basis-60')}
        />
        {/* Önceki günler ve günler arası aralık rapor yetkisiyle: personel yalnız bugünü görür. Telefonda açılır liste
            (dört seçenek dar ekranda kaymasın), daha geniş ekranda segment */}
        {reports && (
          <>
            <Select aria-label={t('siparisler.kapanan.donem')} value={donem} onChange={(e) => setDonem(e.target.value as Donem)} className="w-auto sm:hidden">
              {DONEMLER.map((k) => (
                <option key={k} value={k}>
                  {donemAdi(k)}
                </option>
              ))}
            </Select>
            <Segmented label={t('siparisler.kapanan.donem')} value={donem} onChange={setDonem} options={DONEMLER.map((k) => ({ value: k, label: donemAdi(k) }))} className="max-sm:hidden" />
          </>
        )}
        {reports && donem === 'gun' && (
          <label className="flex min-w-0 items-center gap-2 text-sm text-ink-2">
            <span className="shrink-0">{t('siparisler.kapanan.gun')}</span>
            <Input type="date" aria-label={t('siparisler.kapanan.gun')} value={date || today} max={today || undefined} onChange={(e) => setDate(e.target.value === today ? '' : e.target.value)} className="w-auto min-w-0" />
          </label>
        )}
      </div>
      {first && rows.length > 0 && (
        <p role="status" className="tabular text-sm text-muted">
          {joinMeta([aralik ? aralikMetni : isToday ? t('siparisler.kapanan.bugun') : fmtDay(shownDate, dil), t(q ? 'siparisler.kapanan.bulundu' : 'siparisler.kapanan.sayi', { sayi: first.count })])}
        </p>
      )}

      {list.isPending ? (
        <div role="status" aria-label={t('siparisler.kapanan.yukleniyor')} className="lp-cards">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-[92px] rounded-2xl" />
          ))}
        </div>
      ) : list.isError && !list.data ? (
        <ErrorState className={FLOAT_CARD} title={t('siparisler.kapanan.alinamadi')} error={list.error} retrying={list.isFetching} onRetry={() => void list.refetch()} />
      ) : rows.length === 0 ? (
        <EmptyState
          art="fis"
          className={FLOAT_CARD}
          title={q ? t('siparisler.kapanan.aramaBos') : aralik ? t('siparisler.kapanan.donemBos') : isToday ? t('siparisler.kapanan.bugunBos') : t('siparisler.kapanan.gunBos', { tarih: fmtDay(shownDate, dil) })}
          action={
            q ? (
              <Button variant="secondary" onClick={() => setSearch('')}>
                {t('siparisler.kapanan.aramayiTemizle')}
              </Button>
            ) : undefined
          }
        >
          {q ? t(aralik ? 'siparisler.kapanan.aramaBosMetinDonem' : 'siparisler.kapanan.aramaBosMetin', { ara: q }) : aralik ? aralikMetni : t('siparisler.kapanan.bosMetin')}
        </EmptyState>
      ) : (
        <>
          <div className={cn('lp-cards animate-fade', list.isFetching && !list.isFetchingNextPage && 'opacity-70')}>
            {rows.map((r) => (
              <ClosedCard
                key={r.id}
                r={r}
                gun={r.day ? gunAdi(r.day) : null}
                mode={mode}
                onOpen={() => setOpenId(r.id)}
                onCancel={
                  isToday && r.source === 'pos' && !r.extPaid
                    ? () => {
                        const { name, head } = orderCardName(r, mode);
                        void cancelClosed(r.id, head ? name : `${name} #${r.extNo ?? r.no}`, r.total, r.receiptNo != null).then((ok) => ok && void qc.invalidateQueries({ queryKey: ['orders'] }));
                      }
                    : undefined
                }
              />
            ))}
          </div>
          {list.hasNextPage && (
            <Button variant="secondary" className="self-center" loading={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>
              {t('siparisler.kapanan.dahaEski')}
            </Button>
          )}
          {list.isError && <Notice tone="danger">{t('siparisler.kapanan.yenilenemedi')}</Notice>}
        </>
      )}
      <ClosedDetail id={openId} today={today} onClose={() => setOpenId(null)} />
    </div>
  );
}

function ClosedCard({ r, gun, mode, onOpen, onCancel }: { r: ClosedOrderRow; gun?: string | null; mode: ReturnType<typeof useServiceMode>; onOpen: () => void; onCancel?: () => void }) {
  // Uzun basınca "Siparişi iptal et" (bugünün kasa siparişi); kısa dokunuş dökümü açar
  const t = useT();
  const long = useLongPress(() => onCancel?.());
  const Icon = r.source === 'laffogato' ? Globe : r.type === 'paket' ? Bike : r.type === 'gelal' ? ShoppingBag : r.type === 'masa' ? UtensilsCrossed : Store;
  const { name, head } = orderCardName(r, mode);
  const hasBadges = !!r.platform || r.extPaid || r.methods.length > 0 || r.receiptNo != null || r.voided > 0 || r.comped > 0 || !!r.customerName;
  return (
    <button
      type="button"
      data-order-card=""
      data-order-id={r.id}
      {...(onCancel ? long.handlers : {})}
      aria-description={onCancel ? t('siparisler.kapanan.uzunBas') : undefined}
      onClick={() => {
        if (long.fired.current) {
          long.fired.current = false;
          return;
        }
        onOpen();
      }}
      className="flex flex-col rounded-[var(--r-card)] border border-[var(--card-line)] bg-surface p-4 text-left shadow-[var(--card-shadow)] transition-[border-color,box-shadow] duration-150 hover:shadow-[var(--shadow-lift)] active:bg-press"
    >
      <span className="flex w-full items-start gap-3">
        <span className={cn('grid size-9 shrink-0 place-items-center rounded-lg [&>svg]:size-[18px]', r.source === 'laffogato' ? 'bg-[var(--admin-hue-violet-soft)] text-[var(--admin-hue-violet)]' : 'bg-surface-3 text-ink-2')}>
          <Icon aria-hidden="true" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate font-semibold" title={typeof name === 'string' ? name : undefined}>
            {name}
            {!head && <span className="tabular font-normal text-muted"> #{r.extNo ?? r.no}</span>}
          </span>
          {/* Aralıkta adisyonun günü önde ("Dün · 3 ürün · kapanış 14:05"); tek günün listesinde yok */}
          <span className="block text-[13px] text-muted">{joinMeta([gun, r.itemCount > 0 && t(r.itemCount === 1 ? 'siparisler.urunTek' : 'siparisler.urun', { sayi: r.itemCount }), r.closedAt && t('siparisler.kapanis', { saat: fmtTime(r.closedAt) })])}</span>
        </span>
        <span className="tabular text-right font-semibold">{tl(r.total)}</span>
      </span>
      {r.summary && (
        <span className="mt-2 line-clamp-2 text-sm text-ink-2" title={r.more > 0 ? `${r.summary} +${r.more}` : r.summary}>
          {r.summary}
          {r.more > 0 && <span className="text-muted"> +{r.more}</span>}
        </span>
      )}
      {hasBadges && (
        <span className="mt-2 flex flex-wrap gap-1.5">
          {r.platform && <PlatformBadge platform={r.platform} code={r.platformCode} />}
          {r.extPaid && <Badge tone="violet">{t('siparisler.sitedeOdendi')}</Badge>}
          {/* Karttan uzun müşteri adı rozetinde kısalır (tam adı title'da): rozet satırı bölünmez, liste yana kayardı */}
          {r.customerName && (
            <Badge className="max-w-full" title={r.customerName}>
              <span className="min-w-0 truncate">{r.customerName}</span>
            </Badge>
          )}
          {r.methods.length > 0 && <Badge>{r.methods.join(', ')}</Badge>}
          {r.receiptNo != null && <Badge tone="blue">{t('siparisler.kapanan.fis', { no: r.receiptNo })}</Badge>}
          {r.voided > 0 && <Badge tone="red">{t('siparisler.kapanan.iptalSayi', { sayi: r.voided })}</Badge>}
          {r.comped > 0 && <Badge tone="warn">{t('siparisler.kapanan.ikramSayi', { sayi: r.comped })}</Badge>}
        </span>
      )}
    </button>
  );
}

/** Kör kasa notu: cümlenin içindeki terim açıklamalı (`{terim}` sözlükte cümlenin yeri) */
function KorKasaNotu({ t }: { t: Ceviri }) {
  const [once, sonra = ''] = t('siparisler.dokum.korKasa').split('{terim}');
  return (
    <>
      {once}
      <Terim ad="kör kasa">{t('siparisler.dokum.korKasaTerim')}</Terim>
      {sonra}
    </>
  );
}

/** Kapanan adisyonun dökümü (salt okunur): kalemler, toplamlar, ödemeler ve yazarkasa fişleri */
function ClosedDetail({ id, today, onClose }: { id: string | null; today: string; onClose: () => void }) {
  const qc = useQueryClient();
  const t = useT();
  const dil = useDilDegeri();
  const [iade, setIade] = useState(false);
  const boot = useBoot();
  const can = useCan();
  const mode = useServiceMode();
  // Fiyatsız hediye fişi yalnız mağaza kasasında (KP-36); kafede ve Uzaktan'da düğme yok
  const magaza = useEk('magazaSatis');
  const navigate = useNavigate();
  const detail = useQuery({ queryKey: ['orders', 'kapanan', 'detay', id], queryFn: () => get<ClosedOrderDetailDTO>(`/history/orders/${id}`), enabled: !!id });
  const d = detail.data;
  const o = d?.order;
  const title = o ? (() => {
    const { name, head } = orderCardName(o, mode);
    return head ? name : `${name} #${o.extNo ?? o.no}`;
  })() : t('siparisler.dokum.adisyon');
  const sizeLabel = (s: string) => boot.settings.sizeLabels[s as 'M' | 'L'] ?? s;
  const payments = o?.payments ?? [];
  // Değişimin yeni satışı: tek kâğıt (iade ve yeni ürünler) değişim anındaki içeriğiyle yeniden basılır
  const degisimFisiBas = async (saleId: string) => {
    try {
      const belge = await get<DegisimDTO>(`/exchanges/sale/${saleId}`);
      await printNow(<DegisimKagidi boot={boot} belge={belge} />);
    } catch (e) {
      toast.err(errorMessage(e));
    }
  };

  return (
    <Modal
      open={!!id}
      onClose={onClose}
      title={title}
      subtitle={o ? joinMeta([d && fmtDay(d.date, dil), t('siparisler.dokum.acilis', { saat: fmtTime(o.openedAt) }), o.closedAt && t('siparisler.kapanis', { saat: fmtTime(o.closedAt) }), o.waiterName]) : undefined}
      footer={
        o ? (
          <div className="flex w-full flex-wrap gap-2">
            <Button variant="secondary" className="flex-1" onClick={() => navigate(`/adisyon/${o.id}`)}>
              {t('siparisler.dokum.adisyonuAc')}
            </Button>
            <Button variant="primary" className="flex-1" icon={<Printer className="size-4" />} onClick={() => printNow(<BillReceipt order={o} boot={boot} sizeLabel={sizeLabel} trainingDay={d?.trainingDay} alinan={d?.fisOdemeleri} />)}>
              {t('siparisler.dokum.yazdir')}
            </Button>
            {magaza && d?.exchangeNo != null && (
              <Button className="basis-full" icon={<Printer className="size-4" />} onClick={() => void degisimFisiBas(o.id)}>
                {t('degisim.fisYazdir')}
              </Button>
            )}
            {magaza && hediyeFisiOlur(o) && <HediyeFisiDugmesi orderId={o.id} className="basis-full" />}
            {/* İade kalanı aynı türle yeniden yazar: ödeme alamayan (garson) yetkili onayıyla da yapamaz, düğme görünmez */}
            {d && d.date === today && o.status === 'kapali' && o.source === 'pos' && !o.extPaid && can('odeme.al') && (
              <Button variant="secondary" className="basis-full" icon={<Undo2 className="size-4" />} onClick={() => setIade(true)}>
                {t('siparisler.iade.dugme')}
              </Button>
            )}
            {d && d.date === today && o.status === 'kapali' && o.source === 'pos' && !o.extPaid && (
              <Button
                variant="danger"
                className="basis-full"
                icon={<Trash2 className="size-4" />}
                onClick={() =>
                  void cancelClosed(o.id, title, o.total, d.receipts.some((r) => !r.cancelled)).then((ok) => {
                    if (!ok) return;
                    void qc.invalidateQueries({ queryKey: ['orders'] });
                    onClose();
                  })
                }
              >
                {t('siparisler.iptal.baslik')}
              </Button>
            )}
          </div>
        ) : undefined
      }
    >
      {detail.isPending ? (
        <div role="status" aria-label={t('siparisler.dokum.yukleniyor')} className="flex flex-col gap-2 p-5 sm:px-6">
          <Skeleton className="h-12 rounded-xl" />
          <Skeleton className="h-12 rounded-xl" />
          <Skeleton className="h-24 rounded-xl" />
        </div>
      ) : detail.isError || !o || !d ? (
        <ErrorState title={t('siparisler.dokum.alinamadi')} error={detail.error} retrying={detail.isFetching} onRetry={() => void detail.refetch()} />
      ) : (
        <div className="flex flex-col gap-4 p-5 sm:px-6">
          <section aria-labelledby="kapanan-kalemler">
            <h3 id="kapanan-kalemler" className="mb-1.5 text-sm font-semibold text-muted">
              {t('siparisler.dokum.kalemler')}
            </h3>
            <ul className="divide-y divide-[var(--admin-divider)] rounded-xl border border-line">
              {o.items.map((i) => (
                <li key={i.id} className={cn('flex items-start gap-3 px-3 py-2.5', i.voided && 'bg-[var(--admin-danger-soft)]')}>
                  <span className="tabular min-w-7 rounded-md bg-surface-3 px-1.5 text-center font-semibold">{i.qty}</span>
                  <span className="min-w-0 flex-1">
                    <span className={cn('block font-medium', i.voided && 'line-through opacity-70')}>
                      {cesitliAd(i.name, i.nitelikOzeti)}
                      {i.size !== 'TEK' && <span className="text-ink-2"> · {hazirAd('boy', sizeLabel(i.size))}</span>}
                    </span>
                    {i.optionsText && <span className="block text-sm text-ink-2">{secenekMetni(i.optionsText)}</span>}
                    {i.note && <span className="block text-sm text-ink-2">{t('siparisler.dokum.not', { not: kalemNotu(i.note) })}</span>}
                    {i.voided && <span className="block text-sm font-semibold text-[var(--admin-danger-ink)]">{i.voidReason ? t('siparisler.dokum.iptalNeden', { neden: nedenAdi(i.voidReason) }) : t('siparisler.dokum.iptal')}</span>}
                    {i.complimentary && !i.voided && <span className="block text-sm font-semibold text-[var(--admin-warning)]">{i.compReason ? t('siparisler.dokum.ikramNeden', { neden: nedenAdi(i.compReason) }) : t('siparisler.dokum.ikram')}</span>}
                  </span>
                  <span className={cn('tabular shrink-0 text-right', (i.voided || i.complimentary) && 'text-muted line-through')}>{tl(i.unitPrice * i.qty)}</span>
                </li>
              ))}
            </ul>
          </section>

          <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-sm">
            {o.totals.lineDiscounts + o.totals.orderDiscount > 0 && (
              <>
                <dt className="text-ink-2">{o.discountReason ? t('siparisler.dokum.indirimNeden', { neden: nedenAdi(o.discountReason) }) : t('siparisler.dokum.indirim')}</dt>
                <dd className="tabular text-right">−{tl(o.totals.lineDiscounts + o.totals.orderDiscount)}</dd>
              </>
            )}
            {o.totals.service > 0 && (
              <>
                <dt className="text-ink-2">{t('siparisler.dokum.servis')}</dt>
                <dd className="tabular text-right">{tl(o.totals.service)}</dd>
              </>
            )}
            <dt className="font-semibold">{t('siparisler.dokum.toplam')}</dt>
            <dd className="tabular text-right font-semibold">{tl(o.extPaid ? (o.extTotal ?? 0) : o.total)}</dd>
          </dl>

          <section aria-labelledby="kapanan-odemeler">
            <h3 id="kapanan-odemeler" className="mb-1.5 text-sm font-semibold text-muted">
              {t('siparisler.dokum.odemeler')}
            </h3>
            {d.paymentsHidden ? (
              <p className="text-sm text-ink-2">
                <KorKasaNotu t={t} />
              </p>
            ) : o.extPaid ? (
              <p className="text-sm text-ink-2">{t('siparisler.dokum.sitedeOdendi')}</p>
            ) : payments.length === 0 ? (
              <p className="text-sm text-ink-2">{t('siparisler.dokum.odemeYok')}</p>
            ) : (
              <ul className="divide-y divide-[var(--admin-divider)] rounded-xl border border-line">
                {payments.map((p) => (
                  <li key={p.id} className={cn('flex items-start gap-3 px-3 py-2.5', p.refundedAt && 'text-muted')}>
                    <span className="min-w-0 flex-1">
                      <span className={cn('block font-medium', p.refundedAt && 'line-through')}>{hazirAd('odeme', p.methodName)}</span>
                      <span className="block text-sm text-ink-2">{joinMeta([fmtTime(p.createdAt), p.userName && t('siparisler.dokum.alan', { ad: p.userName }), p.refundedAt && (p.refundReason ? t('siparisler.dokum.odemeIptalNeden', { neden: nedenAdi(p.refundReason) }) : t('siparisler.dokum.odemeIptal'))])}</span>
                    </span>
                    <span className="tabular shrink-0 text-right">{tl(p.amount)}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {d.receipts.length > 0 && (
            <section aria-labelledby="kapanan-fis">
              <h3 id="kapanan-fis" className="mb-1.5 text-sm font-semibold text-muted">
                {t('siparisler.dokum.yazarkasa')}
              </h3>
              <ul className="flex flex-col gap-1 text-sm">
                {d.receipts.map((r) => (
                  <li key={r.id} className="flex items-center gap-2">
                    <ReceiptText aria-hidden="true" className="size-4 text-muted" />
                    <span className={cn('tabular', r.cancelled && 'line-through')}>{joinMeta([r.zNo != null && `Z ${r.zNo}`, r.receiptNo != null && t('siparisler.kapanan.fis', { no: r.receiptNo }), fmtTime(r.at), r.amount != null && tl(r.amount)])}</span>
                    {r.cancelled && <Badge tone="red">{t('siparisler.dokum.fisIptal')}</Badge>}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}
      {o && (
        <IadePenceresi
          open={iade}
          order={o}
          odemeler={d?.fisOdemeleri}
          fiscal={!!d?.receipts.some((r) => !r.cancelled)}
          onClose={() => setIade(false)}
          onDone={() => {
            // Mağazada pencere sonuçla açık kalır: iade fişi oradan basılır
            if (!magaza) setIade(false);
            void qc.invalidateQueries({ queryKey: ['orders'] });
          }}
        />
      )}
    </Modal>
  );
}

/** İadenin geri verildiği yol: nakit kasadan çıkar, kart banka POS'undan iade edilir; öteki türler kendi yolundan */
const iadeYolu = (t: Ceviri, m: { name: string; zField: string; amount: number }) =>
  t(m.zField === 'cash' ? 'siparisler.iade.yolKasadan' : m.zField === 'card' ? 'siparisler.iade.yolBanka' : 'siparisler.iade.yol', { ad: hazirAd('odeme', m.name), tutar: tl(m.amount) });

/**
 * Kalem kalem iade (sahip, 22 Kas 2026): kalemleri adetle seç, neden yaz; yetkili onayıyla tek işlemde iade
 * (`POST /orders/:id/refund-items`): kalan aynı ödeme türleriyle yeniden yazılır, nakit iade kasadan düşer.
 * Tutar ortak hesaptan (`refundCalc`, sunucunun yazdığıyla aynı): indirimler düşülmüş, müşterinin ödediği kadar.
 * Ekran adet × liste fiyatı gösteriyordu: %20 indirimli lattede kasiyer ₺39 fazla veriyordu (inceleme, 23 Kas 2026).
 * Birden çok ödeme türü varsa hangisinden ne kadar geri verileceği onaydan önce yazar (son alınan ödemeden başlar).
 * Mağazada kod taşıyan her geri ödemeye (M-Pesa, kart) isteğe bağlı işlem kodu yazılır, iade bitince pencere sonucu gösterir
 * ve iade fişini basar. `odemeler`: kör kasada satışın ödemeleri satışla gelmez, dökümün ayrı alanından
 */
export function IadePenceresi({ open, order, odemeler: fisOdemeleri, fiscal, onClose, onDone }: { open: boolean; order: OrderDTO; odemeler?: FisOdemeSatiri[]; fiscal: boolean; onClose: () => void; onDone: () => void }) {
  const boot = useBoot();
  const tipsOn = boot.settings.tipsEnabled;
  const magaza = useEk('magazaSatis');
  const [kodlar, setKodlar] = useState<Record<string, string>>({});
  /** Mağazada biten iadenin fişi: pencere sonucu gösterir */
  const [bitti, setBitti] = useState<KalemIadeFisiDTO | null>(null);
  const t = useT();
  // Mağaza kasasının stok defteri (KP-16a): hasarlı iade stoğa dönmez. Anahtar yalnız orada; kafede gövde değişmez
  const stokAcik = useEk('magazaStok');
  const [hasarli, setHasarli] = useState(false);
  const [adet, setAdet] = useState<Record<string, number>>({});
  const [neden, setNeden] = useState('');
  const [busy, setBusy] = useState(false);
  const kalemler = order.items.filter((i) => !i.voided && !i.complimentary);
  const secili = kalemler.filter((i) => (adet[i.id] ?? 0) > 0);
  const plan = refundCalc(
    {
      lines: order.items.map((i) => ({ id: i.id, qty: i.qty, unitPrice: i.unitPrice, kdvRate: i.kdvRate, taxCode: i.taxCode, discount: i.discount, complimentary: i.complimentary, voided: i.voided })),
      discount: order.discountType && order.discountValue != null ? { type: order.discountType, value: order.discountValue } : null,
      serviceRate: order.serviceRate,
      kesir: paraKesri(),
    },
    secili.map((i) => ({ lineId: i.id, qty: adet[i.id] ?? 0 })),
  );
  const tutar = plan.refund;
  const liste = secili.reduce((a, i) => a + (adet[i.id] ?? 0) * i.unitPrice, 0);
  const nedenler = [
    (order.discountType != null || secili.some((i) => i.discount > 0)) && t('siparisler.iade.indirimDustu'),
    order.serviceRate > 0 && t('siparisler.iade.servisEklendi'),
  ].filter(Boolean);
  const fark = nedenler.length ? t('siparisler.iade.listeNedenli', { tutar: tl(liste), nedenler: nedenler.join(', ') }) : t('siparisler.iade.liste', { tutar: tl(liste) });
  // Ödeme türüne göre geri verilecek (kör kasada kapanan adisyonun ödemeleri gelmez: döküm iadeden sonra bildirimde)
  const odemeler: Pick<FisOdemeSatiri, 'methodId' | 'methodName' | 'zField' | 'amount' | 'tip'>[] = fisOdemeleri ?? order.payments.filter((p) => !p.refundedAt);
  const kalan = refundKeeps(odemeler, plan.total);
  const yollar = new Map<string, { name: string; zField: string; amount: number }>();
  odemeler.forEach((p, i) => {
    // Hiç kalmayan ödemenin bahşişi de geri verilir (sunucuyla aynı kural, orders.refundItems)
    const keep = kalan[i] ?? 0;
    const geri = p.amount - keep + (keep > 0 && tipsOn ? 0 : p.tip);
    if (geri <= 0) return;
    const m = yollar.get(p.methodId) ?? { name: p.methodName, zField: p.zField, amount: 0 };
    m.amount += geri;
    yollar.set(p.methodId, m);
  });
  // Kod taşıyan geri ödemeler (KP-18'in ayarı): isteğe bağlı, iptal ya da iade sonradan onaylanabilir
  const turler = new Map((magaza ? boot.paymentMethods : []).map((m) => [m.id, m]));
  const kodluYollar = islemKoduAcik(boot.profil) ? [...yollar].filter(([id]) => turler.get(id)?.reference && islemKoduSorulur(turler.get(id)!.kind)) : [];
  const kodHatasi = (id: string) => {
    const kod = islemKoduNormal(kodlar[id]);
    return kod ? islemKoduBicimi(kod, turler.get(id)!.kind) : null;
  };
  const mobilVar = [...turler.values()].some((m) => m.kind === 'mobil');
  const degis = (id: string, d: number, max: number) => setAdet((a) => ({ ...a, [id]: Math.max(0, Math.min(max, (a[id] ?? 0) + d)) }));
  const gonder = async () => {
    // uyari-kodsuz: form
    if (!secili.length) return toast.err(t('siparisler.iade.kalemSecin'));
    // uyari-kodsuz: form
    if (!neden.trim()) return toast.err(t('siparisler.iade.nedenYazin'));
    if (kodluYollar.some(([id]) => kodHatasi(id))) return;
    const references = kodluYollar.flatMap(([methodId]) => (islemKoduNormal(kodlar[methodId]) ? [{ methodId, reference: islemKoduNormal(kodlar[methodId]) }] : []));
    setBusy(true);
    try {
      // expectTotal: yanıt kaybolur da yeniden basılırsa sunucu ikinci kez iade etmez (toplam değişmiştir)
      const done = await withApproval((pin) =>
        post<{ refunded: number; methods: { name: string; zField: string; amount: number }[]; fis?: KalemIadeFisiDTO }>(`/orders/${order.id}/refund-items`, {
          items: secili.map((i) => ({ itemId: i.id, qty: adet[i.id], ...(stokAcik && hasarli ? { damaged: true } : {}) })),
          reason: neden.trim(),
          expectTotal: order.total,
          ...(references.length ? { references } : {}),
          approverPin: pin,
        }),
      );
      if (done) {
        if (magaza && done.fis) setBitti(done.fis);
        else toast.ok(
          done.methods.length
            ? t('siparisler.iade.edildiYollar', { tutar: tl(done.refunded), yollar: done.methods.map((m) => iadeYolu(t, m)).join(', ') })
            : t('siparisler.iade.edildi', { tutar: tl(done.refunded) }),
        );
        setAdet({});
        setNeden('');
        setHasarli(false);
        setKodlar({});
        onDone();
      }
    } catch (e) {
      toast.err(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const kapat = () => {
    setBitti(null);
    onClose();
  };
  if (bitti) {
    return (
      <Modal
        open={open}
        onClose={kapat}
        title={t('iade.sonuc.baslik')}
        footer={
          <div className="flex w-full flex-wrap gap-2">
            <Button className="flex-1" onClick={kapat}>
              {t('ui.kapat')}
            </Button>
            <Button
              className="flex-1"
              icon={<Printer className="size-4" />}
              onClick={() => void printNow(<IadeFisi boot={boot} belge={bitti} />).catch((e: unknown) => toast.err(errorMessage(e)))}
            >
              {t('siparisler.iade.fisYazdir')}
            </Button>
            <DegisimDugmesi className="basis-full" tutar={bitti.total} yollar={bitti.payments.map((p) => p.name)} />
          </div>
        }
      >
        <div role="status" className="space-y-3 p-5" data-iade-bitti="">
          <p className="tabular font-headline text-2xl font-bold">{t('siparisler.iade.edildi', { tutar: tl(bitti.total) })}</p>
          <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1.5 text-sm">
            {bitti.payments.map((p) => (
              <Fragment key={p.methodId}>
                <dt className="min-w-0 text-ink-2 [overflow-wrap:anywhere]">{joinMeta([hazirAd('odeme', p.name), p.reference])}</dt>
                <dd className="tabular text-right font-medium">{tl(p.amount)}</dd>
              </Fragment>
            ))}
          </dl>
        </div>
      </Modal>
    );
  }
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('siparisler.iade.dugme')}
      subtitle={t(fiscal ? 'siparisler.iade.yazarkasa' : mobilVar ? 'siparisler.iade.altBaslikMobil' : 'siparisler.iade.altBaslik')}
      footer={
        <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:justify-end">
          <Button onClick={onClose}>{t('siparisler.iade.vazgec')}</Button>
          <Button variant="danger" loading={busy} disabled={!secili.length} onClick={() => void gonder()}>
            {secili.length ? t('siparisler.iade.tutarIadeEt', { tutar: tl(tutar) }) : t('siparisler.iade.iadeEt')}
          </Button>
        </div>
      }
    >
      <div className="space-y-3 p-5">
        <ul className="divide-y divide-[var(--admin-divider)] rounded-[var(--r-tile)] border border-[var(--admin-border)]">
          {kalemler.map((i) => (
            <li key={i.id} className="flex min-h-14 items-center gap-3 px-3">
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{cesitliAd(i.name, i.nitelikOzeti)}</span>
                <span className="block text-xs text-muted">{t('siparisler.iade.satir', { adet: i.qty, fiyat: tl(i.unitPrice) })}</span>
              </span>
              <Button variant="ghost" aria-label={t('siparisler.iade.azalt', { ad: i.name })} icon={<Minus className="size-4" />} disabled={!(adet[i.id] ?? 0)} onClick={() => degis(i.id, -1, i.qty)} />
              <span className="tabular w-6 text-center font-semibold">{adet[i.id] ?? 0}</span>
              <Button variant="ghost" aria-label={t('siparisler.iade.artir', { ad: i.name })} icon={<Plus className="size-4" />} disabled={(adet[i.id] ?? 0) >= i.qty} onClick={() => degis(i.id, 1, i.qty)} />
            </li>
          ))}
        </ul>
        {secili.length > 0 && (
          <div role="status" className="rounded-[var(--r-tile)] bg-surface-2 px-3 py-2.5 text-sm">
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-ink-2">{t('siparisler.iade.geriVerilecek')}</span>
              <span className="tabular font-headline text-lg font-bold">{tl(tutar)}</span>
            </div>
            {/* Liste fiyatı değil, müşterinin ödediği geri verilir: indirim düşer, servis ücreti eklenir */}
            {tutar !== liste && <p className="mt-0.5 text-xs text-muted">{fark}</p>}
            {yollar.size > 0 && <p className="mt-1 text-[13px] font-medium text-ink">{[...yollar.values()].map((m) => iadeYolu(t, m)).join(' · ')}</p>}
          </div>
        )}
        <Input value={neden} onChange={(e) => setNeden(e.target.value)} maxLength={200} placeholder={t('siparisler.iade.nedenOrnek')} aria-label={t('siparisler.iade.neden')} />
        {kodluYollar.map(([id, m]) => {
          const hata = kodHatasi(id);
          return (
            <Field key={id} label={t('siparisler.iade.kod', { yol: hazirAd('odeme', m.name) })} hint={t('islemKodu.istege')} error={hata ? t(`islemKodu.bicim.${hata}`) : null}>
              <Input value={kodlar[id] ?? ''} onChange={(e) => setKodlar((k) => ({ ...k, [id]: e.target.value.toUpperCase() }))} maxLength={ISLEM_KODU_UZUNLUK} autoCapitalize="characters" autoComplete="off" />
            </Field>
          );
        })}
        {stokAcik && <Toggle block checked={hasarli} onChange={setHasarli} label={t('stok.hasarliIade')} hint={t('stok.hasarliIadeIpucu')} />}
      </div>
    </Modal>
  );
}
