import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bike, Check, ChefHat, Globe, PackageCheck, Phone, RefreshCw, ShoppingBag, Store, UtensilsCrossed } from 'lucide-react';
import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { tl } from '@shared/money';
import { fmtAgo, fmtTime } from '@shared/time';
import { PLATFORM_LABEL, type PlatformOrderDTO } from '@shared/platforms';
import { isCounterFirst } from '@shared/service-mode';
import type { OrderDTO } from '@shared/types';
import { Button, buttonClass } from '@/components/ui/Button';
import { Select } from '@/components/ui/Field';
import { Badge, type BadgeTone, EmptyState, ErrorState, FLOAT_CARD, Notice, PageHeader, Skeleton } from '@/components/ui/misc';
import { Stage } from '@/components/ui/Stage';
import { errorMessage, get, post } from '@/lib/api';
import { useCan } from '@/lib/auth';
import { useBoot } from '@/lib/boot';
import { cn } from '@/lib/cn';
import { type DilAnahtari, useDilDegeri, useT } from '@/lib/dil';
import { hazirAd } from '@/lib/kafe-dil';
import { deliverItems } from '@/lib/handoff';
import { kapananaGelen } from '@/lib/nav';
import { orderCardName, readyToHand, stageFromBar } from '@/lib/readyToHand';
import { useServiceMode } from '@/lib/serviceMode';
import { useTick } from '@/lib/hooks';
import { fmtPhone, joinMeta, telHref } from '@/lib/text';
import { toast } from '@/lib/toast';
import { PlatformBadge } from '@/components/PlatformBadge';
import { ReddedilenAsama, useReddedilenler } from '@/components/PlatformStageRetry';
import { ClosedOrders } from './orders/ClosedOrders';

type Tab = 'acik' | 'online' | 'paket' | 'kapanan';

type DeliveryStatus = NonNullable<OrderDTO['deliveryStatus']>;

const DELIVERY_FLOW: Record<DeliveryStatus, { next: 'hazir' | 'yolda' | 'teslim'; label: DilAnahtari } | null> = {
  hazirlaniyor: { next: 'hazir', label: 'siparisler.asama.hazir' },
  hazir: { next: 'yolda', label: 'siparisler.asama.yolaCikti' },
  yolda: { next: 'teslim', label: 'siparisler.teslimEdildi' },
  teslim: null,
};

/** Sıradaki aşama: gel-al'da yol yok, müşteri tezgâhtan alır (hazırdan doğrudan teslime; platformun aşamalarını sunucu sırayla yazar) */
function flowOf(o: OrderDTO) {
  if (!o.deliveryStatus) return null;
  if (o.type === 'gelal' && o.deliveryStatus === 'hazir') return { next: 'teslim', label: 'siparisler.teslimEdildi' } as const;
  return DELIVERY_FLOW[o.deliveryStatus];
}

/** Aşama rozeti: bar ekranının dili (hazırlanıyor ve yolda mavi, hazır yeşil, teslim edildi gri) */
const DELIVERY_BADGE: Record<DeliveryStatus, { tone: BadgeTone; label: DilAnahtari }> = {
  hazirlaniyor: { tone: 'blue', label: 'siparisler.asama.hazirlaniyor' },
  hazir: { tone: 'green', label: 'siparisler.asama.hazir' },
  yolda: { tone: 'blue', label: 'siparisler.asama.yolda' },
  teslim: { tone: 'neutral', label: 'siparisler.teslimEdildi' },
};

/** Pano kartı: zeminde kenarsız ve yumuşak gölgeli (gecede saç teli); üstüne gelince kalkar */
const KART =
  'flex flex-col rounded-[var(--r-card)] border border-[var(--card-line)] bg-surface p-4 shadow-[var(--card-shadow)] transition-[border-color,box-shadow,transform] duration-150 hover:-translate-y-0.5 hover:shadow-[var(--shadow-lift)] motion-reduce:hover:translate-y-0';
/** Kartın dokunulan yüzü: basılı ton dokunmatikte de geri bildirir (kenar payı içeriği yerinde tutar) */
const YUZ = '-m-1.5 flex items-start gap-3 rounded-xl p-1.5 text-left';
const YUZ_DOKUN = 'transition-colors duration-150 hover:bg-hover active:bg-press';
/** Adisyonu kapanmış siparişin reddedilen aşaması bu kadar süre Paket'te durur (sonra platformda da bitmiştir) */
const KAPANAN_MS = 12 * 3600_000;

export default function OrdersPage() {
  const boot = useBoot();
  const can = useCan();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const now = useTick(30_000);
  const t = useT();
  const dil = useDilDegeri();
  const mode = useServiceMode();
  // İade aramasında bulunan bugünün fişi (KS14): Kapanan o fişin dökümüyle açılır. Bir kez: sekmeler arası dönüşte yeniden açılmaz
  const location = useLocation();
  const [gelen, setGelen] = useState(() => kapananaGelen(location.state));
  // Hazır tezgâh ve gel-al siparişi kasadan da teslim edilir (Geri al bildirimde)
  const canHand = can('mutfak.ekran') || can('siparis.al');
  // Yalnız paket yetkisi olan (kurye) kendi işinde açılır: Açık'taki tezgâh satışlarında yapabileceği bir şey yok
  const [tab, setTab] = useState<Tab>(() => (gelen ? 'kapanan' : canHand ? 'acik' : 'paket'));
  // Kasa siteye bağlı mı (sunucunun `siteLinked()`: ayarlarda site adresi): değilse site öğeleri görünmez
  const site = !!boot.integrations.laffogatoUrl;
  const open = useQuery({ queryKey: ['orders', 'acik'], queryFn: () => get<OrderDTO[]>('/orders?status=acik&limit=200'), refetchInterval: 60_000 });
  // Önce ödenmiş (kapanmış) tezgâh ve gel-al satışı hazır olunca teslim bekler (self servis): Açık'ta da görünür. Sunucu
  // bar ekranının Hazır sekmesinin koşuluyla süzer (`ready=1`: son 30 dakikada hazır, açık günün); yalnız teslim edebilene
  const paidReady = useQuery({
    queryKey: ['orders', 'kapali', 'teslim'],
    queryFn: () => get<OrderDTO[]>('/orders?status=kapali&type=tezgah,gelal&ready=1&limit=200'),
    enabled: canHand,
    refetchInterval: 60_000,
  });
  const refreshOnline = useMutation({
    mutationFn: () => post('/sync/online/refresh'),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['orders'] }),
    onError: (e) => toast.err(errorMessage(e)),
  });
  const [handing, setHanding] = useState<string | null>(null);
  const hand = async (o: OrderDTO, ids: string[], name: string) => {
    setHanding(o.id);
    try {
      await deliverItems(ids, name, () => qc.invalidateQueries({ queryKey: ['orders'] }));
    } finally {
      setHanding(null);
    }
  };
  const delivery = async (o: OrderDTO, body: Record<string, unknown>) => {
    try {
      await post(`/orders/${o.id}/delivery`, body);
      qc.invalidateQueries({ queryKey: ['orders'] });
    } catch (e) {
      toast.err(errorMessage(e));
    }
  };

  const all = open.data ?? [];
  // Platformun reddettiği aşama siparişin kendi kartında. Tahsilatı platformun yaptığı sipariş son aşaması reddedilince
  // çoktan kapanmıştır: Paket sekmesinde kendi kartı olur. Paket yetkilide sorgu zaten açık (PlatformInbox); garson açık
  // platform siparişi varken ya da Paket sekmesini açınca sorar (platformu olmayan kasada sekme açılmadan istek gitmez)
  const reddedilenler = useReddedilenler(can('paket.yonet') || tab === 'paket' || all.some((o) => o.platform));
  const kapanmisRet = open.data ? reddedilenler.filter((r) => (r.payload.scheduledFor ?? r.receivedAt) >= now - KAPANAN_MS && !all.some((o) => o.id === r.orderId)) : [];
  // Kapanmış, hazır kalemi teslim bekleyen tezgâh ve gel-al satışı (önce ödenen): en üstte, "Ödendi" rozetiyle. Teslim
  // yetkisi olmayan (kurye) düğmesiz kart görmez
  const awaitingHand = canHand ? (paidReady.data ?? []) : [];
  const openPos = all.filter((o) => o.type !== 'masa' && o.source === 'pos');
  // Liste sorgusu: boş durum yalnız veri gelip boşsa; yüklenirken iskelet, alınamazsa hata (sahte "yok" değil)
  const list = open;
  const rows =
    tab === 'acik'
      ? [...awaitingHand, ...openPos]
      : tab === 'online'
        ? all.filter((o) => o.source === 'laffogato')
        : tab === 'paket'
          ? all.filter((o) => o.type === 'paket' || o.type === 'gelal')
          : [];
  const couriers = boot.users.filter((u) => u.active && (u.role === 'kurye' || u.role === 'garson'));
  // Boş durum ekranın sözüyle ve bu kişinin yapabileceğiyle: self modlarda satış Satış ekranından açılır, kurye açmaz.
  // Paket yalnız paket yetkisiyle açılır (Masalar'da düğmesi de yalnız ona; garson yalnız gel-al açar)
  const opens = can('siparis.al');
  const opensPaket = can('paket.yonet');
  const empty =
    tab === 'online'
        ? { title: t('siparisler.bos.online'), body: t('siparisler.bos.onlineMetin') }
        : tab === 'paket'
          ? {
              title: t('siparisler.bos.paket'),
              body: t(!opens || isCounterFirst(mode) ? 'siparisler.bos.paketAcilinca' : opensPaket ? 'siparisler.bos.paketMasalar' : 'siparisler.bos.gelalMasalar'),
            }
          : {
              title: t('siparisler.bos.acik'),
              body: t(
                !opens
                  ? 'siparisler.bos.acikAcilinca'
                  : isCounterFirst(mode)
                    ? 'siparisler.bos.satistan'
                    : opensPaket
                      ? 'siparisler.bos.hepsiMasalar'
                      : 'siparisler.bos.tezgahMasalar',
              ),
            };

  // Liste sekmeleri sahnenin numaralı menüsünde (geniş ekranda solda büyük satırlar, darda hap şeridi); sayı sıfırsa yok.
  // Online sekmesi yalnız site bağı olan kasada (DS-2, Ş-E9): sitesiz kasaya site siparişi düşmez
  const onlineCount = all.filter((o) => o.source === 'laffogato').length;
  const tabOptions: { value: Tab; label: string; count?: number }[] = [
    { value: 'acik', label: t('siparisler.sekme.acik'), count: awaitingHand.length + openPos.length },
    ...(site || onlineCount ? [{ value: 'online' as const, label: t('siparisler.sekme.online'), count: onlineCount }] : []),
    { value: 'paket', label: t('siparisler.sekme.paket'), count: all.filter((o) => o.type === 'paket' || o.type === 'gelal').length + kapanmisRet.length },
    { value: 'kapanan', label: t('siparisler.sekme.kapanan') },
  ];

  return (
    <Stage
      leafLabel={t('siparisler.baslik')}
      // Pano: sipariş kartları zeminde yüzer
      float
      menu={
        <div role="tablist" aria-label={t('siparisler.liste')} className="lp-menu">
          {tabOptions.map((o) => (
            <button key={o.value} type="button" role="tab" aria-selected={tab === o.value} onClick={() => setTab(o.value)} className="lp-menu-item">
              <span className="min-w-0 flex-1 truncate" data-text={o.label}>
                {o.label}
              </span>
              {!!o.count && <span className="n">{o.count}</span>}
            </button>
          ))}
        </div>
      }
    >
    <div className="lp-leaf-pad">
      {/* Telefonda ekranın adını üst şerit yazar: başlık ve açıklama yalnız ekran okuyucuda, sekmeler hemen üstte. Eylem
          yalnız varsa verilir (boş parça eylem sayılır, alt boşluğu tutardı) */}
      <PageHeader
        title={t('siparisler.baslik')}
        subtitle={t(site ? 'siparisler.altBaslik.site' : 'siparisler.altBaslik')}
        compactOnPhone
        actions={
          boot.integrations.laffogatoPanel ? (
            <Button icon={<RefreshCw className={cn('size-4', refreshOnline.isPending && 'animate-spin')} />} onClick={() => refreshOnline.mutate()}>
              {t('siparisler.onlineYenile')}
            </Button>
          ) : undefined
        }
      />
      {tab === 'online' && !boot.integrations.laffogatoPanel && (
        <Notice
          tone="info"
          className="mb-3"
          action={
            can('ayar.yonet') || can('senkron.yonet') ? (
              <Link to="/yonetim/entegrasyon" className={buttonClass('secondary', 'sm')}>
                {t('siparisler.baglantiyiKur')}
              </Link>
            ) : undefined
          }
        >
          {t(boot.integrations.laffogatoUrl ? 'siparisler.anahtarYok' : 'siparisler.siteYok')}
        </Notice>
      )}
      {/* Kapanan: aramalı, sayfalı ve ayrıntılı ayrı liste (sunucu `GET /history/orders`) */}
      {tab === 'kapanan' ? (
        <ClosedOrders
          gelen={gelen}
          onGeldi={() => {
            // Bir kez açılır: adresin durumu da silinir, sayfa yenilenince döküm yeniden açılmaz
            setGelen(null);
            navigate(`${location.pathname}${location.search}`, { replace: true, state: null });
          }}
        />
      ) : list.isPending ? (
        <div role="status" aria-label={t('siparisler.yukleniyor')} className="lp-cards">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-[92px] rounded-2xl" />
          ))}
        </div>
      ) : list.isError && !list.data ? (
        <ErrorState className={FLOAT_CARD} title={t('siparisler.alinamadi')} error={list.error} retrying={list.isFetching} onRetry={() => void list.refetch()} />
      ) : rows.length === 0 && !(tab === 'paket' && kapanmisRet.length) ? (
        <EmptyState art="fis" title={empty.title} className={FLOAT_CARD}>
          {empty.body}
        </EmptyState>
      ) : (
        // Tablette dikeyde iki sütun (608 px), dar telefonda taşmaz
        <div className="lp-cards animate-fade">
          {rows.map((o) => {
            const Icon = o.source === 'laffogato' ? Globe : o.type === 'paket' ? Bike : o.type === 'gelal' ? ShoppingBag : o.type === 'masa' ? UtensilsCrossed : Store;
            const flow = flowOf(o);
            // Ödeme bekleyen kalem (tezgâh satışında "Öde") bara henüz gitmedi: "barda" sayılmaz, ayrı rozet
            const pendingKitchen = o.items.filter((i) => !i.voided && i.stationId && !i.held && (i.status === 'yeni' || i.status === 'hazirlaniyor')).length;
            const awaitingPay = o.status === 'acik' && o.items.some((i) => i.held && !i.voided);
            const readyIds = canHand ? readyToHand(o) : [];
            // Adet olarak ("2 ürün" yazan kartta "2 hazır")
            const readyQty = o.items.filter((i) => readyIds.includes(i.id)).reduce((a, i) => a + i.qty, 0);
            // Self modlarda kasanın tezgâh ve gel-al siparişinin çağrı numarası ("No 34"; müşteri onunla bekler), adıyla;
            // paket platformunun gel-al'ında platformun kısa kodu (müşteri AsilPOS numarasını bilmez, çağrı ekranı gibi)
            const { name, head } = orderCardName(o, mode);
            const paidAhead = o.status === 'kapali';
            const itemCount = o.items.filter((i) => !i.voided).reduce((a, i) => a + i.qty, 0);
            const methods = [...new Set(o.payments.filter((p) => !p.refundedAt).map((p) => hazirAd('odeme', p.methodName)))];
            const hasBadges = !!o.bekletme || paidAhead || !!o.platform || o.extPaid || o.extStage === 'gone' || awaitingPay || pendingKitchen > 0 || readyIds.length > 0 || !!o.deliveryStatus || methods.length > 0;
            // Kasanın gel-al siparişinde bara kalem gittiyse aşama bardan izlenir (kalemlerin hepsi teslim edilince
            // "Teslim edildi"): elle aşama düğmesi yok, teslim kalemin Teslim edildi düğmesiyle (sunucu da reddeder)
            const stageButton = flow && !stageFromBar(o);
            const courierPick = o.type === 'paket' && couriers.length > 0;
            const reddedilen = reddedilenler.find((r) => r.orderId === o.id);
            return (
              // Kaynak rengi: POS gri, online mor (Masalar yan paneliyle aynı); kalın tutar yalnız dolu adisyonda
              <div key={o.id} data-order-card="" className={KART}>
                <button onClick={() => navigate(`/adisyon/${o.id}`)} className={`${YUZ} ${YUZ_DOKUN}`}>
                  <span className={cn('grid size-9 shrink-0 place-items-center rounded-lg [&>svg]:size-[18px]', o.source === 'laffogato' ? 'bg-[var(--admin-hue-violet-soft)] text-[var(--admin-hue-violet)]' : 'bg-surface-3 text-ink-2')}>
                    <Icon />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold">
                      {name}
                      {!head && <span className="tabular font-normal text-muted"> #{o.extNo ?? o.no}</span>}
                    </span>
                    {/* Açıkta geçen süre (açılış saati ipucunda), kapananda kapanış saati; boş parça düşer */}
                    <span className="block text-[13px] text-muted" title={t('siparisler.acilis', { saat: fmtTime(o.openedAt) })}>
                      {joinMeta([itemCount > 0 && t(itemCount === 1 ? 'siparisler.urunTek' : 'siparisler.urun', { sayi: itemCount }), o.status === 'acik' ? fmtAgo(o.openedAt, now, dil) : o.closedAt && t('siparisler.kapanis', { saat: fmtTime(o.closedAt) })])}
                    </span>
                  </span>
                  {itemCount === 0 ? (
                    <span className="text-[13px] leading-6 text-muted">{t('siparisler.bosAdisyon')}</span>
                  ) : (
                    <span className="tabular text-right font-semibold">
                      {tl(o.extPaid ? (o.extTotal ?? 0) : o.total)}
                      {o.paid > 0 && o.paid < o.total && <span className="block text-xs font-medium text-partial-ink">{t('siparisler.kaldi', { tutar: tl(o.total - o.paid) })}</span>}
                    </span>
                  )}
                </button>
                {hasBadges && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {/* Mağazada bekletilen satış (KP-15b); kafede bu alan hiç gelmez */}
                    {o.bekletme && <Badge tone="warn">{t('perakende.durum.bekliyor')}</Badge>}
                    {paidAhead && <Badge tone="green">{t('siparisler.odendi')}</Badge>}
                    {o.platform && <PlatformBadge platform={o.platform} code={o.platformCode} />}
                    {o.extPaid && <Badge tone="violet">{t('siparisler.sitedeOdendi')}</Badge>}
                    {o.extStage === 'gone' && <Badge>{t('siparisler.sitedenKalkti')}</Badge>}
                    {awaitingPay && <Badge tone="warn">{t('siparisler.odemeBekliyor')}</Badge>}
                    {pendingKitchen > 0 && (
                      <Badge>
                        <ChefHat aria-hidden="true" className="size-3" />
                        {t('siparisler.barda', { sayi: pendingKitchen })}
                      </Badge>
                    )}
                    {/* Gel-al'ın aşama rozeti zaten "Hazır" diyorsa sayı yinelenmez */}
                    {readyIds.length > 0 && o.deliveryStatus !== 'hazir' && (
                      <Badge tone="green">
                        <Check aria-hidden="true" className="size-3" />
                        {t('siparisler.hazirSayi', { sayi: readyQty })}
                      </Badge>
                    )}
                    {o.deliveryStatus && (
                      <Badge tone={DELIVERY_BADGE[o.deliveryStatus].tone}>
                        {o.deliveryStatus === 'hazir' && <Check aria-hidden="true" className="size-3" />}
                        {t(DELIVERY_BADGE[o.deliveryStatus].label)}
                      </Badge>
                    )}
                    {methods.length > 0 && <Badge>{methods.join(', ')}</Badge>}
                  </div>
                )}
                {(o.deliveryAddress || o.deliveryPhone) && (
                  <div className="mt-2 rounded-xl bg-surface-2 p-2.5 text-sm">
                    {o.deliveryPhone && (
                      <a href={telHref(o.deliveryPhone)} className="flex min-h-11 items-center gap-1.5 font-medium text-primary-ink pointer-fine:min-h-0">
                        <Phone className="size-3.5" /> {fmtPhone(o.deliveryPhone)}
                      </a>
                    )}
                    {o.deliveryAddress && <div className="mt-1 text-ink-2">{o.deliveryAddress}</div>}
                  </div>
                )}
                {reddedilen && <ReddedilenAsama order={reddedilen} className="mt-3" />}
                {readyIds.length > 0 && (
                  <Button variant="primary" className="mt-3" icon={<PackageCheck className="size-4" />} loading={handing === o.id} onClick={() => void hand(o, readyIds, head ? name : `${name} #${o.no}`)}>
                    {t('siparisler.teslimEdildi')}
                  </Button>
                )}
                {o.status === 'acik' && (o.type === 'paket' || o.type === 'gelal') && (can('paket.yonet') || can('siparis.al')) && (courierPick || stageButton) && (
                  <div className="mt-3 flex gap-2">
                    {courierPick && (
                      <Select value={o.courierId ?? ''} onChange={(e) => delivery(o, { courierId: e.target.value || null })} aria-label={t('siparisler.kurye')} className="min-w-0 flex-1">
                        <option value="">{t('siparisler.kuryeSec')}</option>
                        {couriers.map((u) => (
                          <option key={u.id} value={u.id}>
                            {u.name}
                          </option>
                        ))}
                      </Select>
                    )}
                    {/* Kurye seçimi yoksa aşama düğmesi satırı doldurur (Teslim edildi düğmesi gibi) */}
                    {stageButton && (
                      <Button variant="primary" className={cn(!courierPick && 'flex-1')} onClick={() => delivery(o, { deliveryStatus: flow.next })}>
                        {t(flow.label)}
                      </Button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
          {tab === 'paket' && kapanmisRet.map((r) => <KapanmisRet key={r.id} order={r} opens={can('siparis.al') || can('odeme.al')} />)}
        </div>
      )}
    </div>
    </Stage>
  );
}

/** Adisyonu kapanmış siparişin reddedilen aşaması. Adisyon yalnız açabilen kişide (`opens`) dokunulur: kurye açamaz */
function KapanmisRet({ order: o, opens }: { order: PlatformOrderDTO; opens: boolean }) {
  const t = useT();
  const navigate = useNavigate();
  const Icon = o.payload.courier === 'gelal' ? ShoppingBag : Bike;
  const ad = o.payload.customer.name ?? PLATFORM_LABEL[o.platform];
  const yuz = (
    <>
      <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-surface-3 text-ink-2 [&>svg]:size-[18px]">
        <Icon />
      </span>
      <span className="min-w-0 flex-1">
        {/* Uzun ad kısalır, adisyon numarası hep görünür */}
        <span className="flex font-semibold">
          <span className="truncate" title={ad}>
            {ad}
          </span>
          {o.orderNo != null && <span className="tabular shrink-0 whitespace-pre font-normal text-muted"> #{o.orderNo}</span>}
        </span>
        <span className="block text-[13px] text-muted">{joinMeta([t('platformAsama.kapandi'), t('platformSerit.gelis', { saat: fmtTime(o.receivedAt) })])}</span>
      </span>
      <span className="tabular text-right font-semibold">{tl(o.payload.customerTotal)}</span>
    </>
  );
  return (
    <div data-order-card="" className={KART}>
      {opens ? (
        <button onClick={() => navigate(`/adisyon/${o.orderId}`)} className={`${YUZ} ${YUZ_DOKUN}`}>
          {yuz}
        </button>
      ) : (
        <div className={YUZ}>{yuz}</div>
      )}
      <div className="mt-2 flex flex-wrap gap-1.5">
        <PlatformBadge platform={o.platform} code={o.payload.code} />
      </div>
      <ReddedilenAsama order={o} className="mt-3" />
    </div>
  );
}
