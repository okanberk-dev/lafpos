import { type DilAnahtari, useDilDegeri, useT } from '@/lib/dil';
import { useKapi } from '@/lib/profilKapisi';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowUpRight, Bike, PackageCheck, Timer } from 'lucide-react';
import { useEffect, useState } from 'react';
import { tl } from '@shared/money';
import { fmtTime } from '@shared/time';
import { AUTO_SKIP_PREFIX, PLATFORM_LABEL, type PlatformLiveStatus, type PlatformOrderDTO, type PlatformSettings, type PlatformId, REJECT_REASONS } from '@shared/platforms';
import type { PanelGorunumu } from '@shared/platform-panel';
import { Button } from '@/components/ui/Button';
import { InboxBell } from '@/components/ui/InboxBell';
import { strip, STRIP_META, STRIP_TITLE, stripAction } from '@/components/ui/inboxStrip';
import { Chip } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { Badge, Notice } from '@/components/ui/misc';
import { ApiError, errorMessage, get, post } from '@/lib/api';
import { useCan } from '@/lib/auth';
import { cn } from '@/lib/cn';
import { useTick } from '@/lib/hooks';
import { canliMetin, kalemNotu, siparisNotu } from '@/lib/kafe-dil';
import { onLive } from '@/lib/live';
import { beep } from '@/lib/sound';
import { paketOdemesi } from '@/lib/paket-odemesi';
import { sunucuMetni } from '@/lib/sunucu-metni';
import { toast } from '@/lib/toast';
import { PlatformBadge } from './PlatformBadge';

export interface PlatformsData {
  /** Komisyon oranı yalnız maliyeti gören ya da ayarı yöneten kişiye gelir (garson ve raporcu almaz) */
  settings: Record<PlatformId, Omit<PlatformSettings, 'commissionPct'> & { commissionPct?: number }>;
  orders: PlatformOrderDTO[];
  /** Canlı bağlantı durumu (eski sunucu göndermez) */
  live?: Record<PlatformId, PlatformLiveStatus>;
  /** Otomatik kabulde kabul eden olarak seçilebilecek kişiler: etkin ve paket yetkili (eski sunucu göndermez) */
  acceptors?: { id: string; name: string }[];
  /** Anahtarı Asil yönetim panelinden gelen platformların bağlantı sınaması (shared/platform-panel.ts; eski sunucu göndermez) */
  panel?: PanelGorunumu;
}

/**
 * Yoklama (30 sn) yalnız bir platform açıkken (deneme ya da canlı) ya da bekleyen sipariş varken. Yeni sipariş, kabul ve
 * iptal canlı akışla (`delivery`) zaten yeniler (src/lib/live.ts); platformu olmayan kafede ekran boşta istek atmaz
 */
const platformsPoll = (data: PlatformsData | undefined) =>
  data && (Object.values(data.settings).some((s) => s.mode !== 'kapali') || data.orders.some((o) => o.status === 'bekliyor' || o.cancelPending)) ? 30_000 : false;

export function usePlatforms(enabled = true) {
  return useQuery({ queryKey: ['platforms'], queryFn: () => get<PlatformsData>('/platforms'), enabled, refetchInterval: (q) => platformsPoll(q.state.data) });
}

const left = (expiresAt: number | null, now: number) => {
  if (expiresAt == null) return null;
  const s = Math.max(0, Math.round((expiresAt - now) / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/** Son dakika: geri sayım kırmızı (süre dolunca sipariş platformda iptal olur, Getir restoranı kapatır) */
const URGENT_MS = 60_000;

/**
 * Kabul süresinin geri sayımı: saatle karışmasın diye kum saati ve "kaldı" (şeritte "14:58" raydaki saat 14:14'ün
 * yanında saat sanılıyordu); son dakikada kırmızı. `short`: telefonun dar şeridinde "kaldı" yalnız ekran okuyucuya
 * (saat orada yok; asıl ileti "onay bekliyor" kırpılmasın). `chip`: şeritteki süre hapı (kartın yüzeyinde beyaz hap,
 * kum saati turuncu; son dakikada dolu kırmızı hap, beyaz yazı: değişim yalnız yazı rengine kalmaz)
 */
function Countdown({ expiresAt, now, calm = 'text-ink-2', short, chip, className }: { expiresAt: number; now: number; calm?: string; short?: boolean; chip?: boolean; className?: string }) {
  const t = useT();
  const urgent = expiresAt - now < URGENT_MS;
  return (
    <span
      className={cn(
        'tabular inline-flex shrink-0 items-center gap-1 font-semibold',
        chip
          ? cn('h-8 rounded-full px-2.5 text-[13px] transition-colors duration-150', urgent ? 'bg-danger-600 text-white' : 'bg-surface text-ink ring-1 ring-inset ring-[var(--admin-border)]')
          : urgent
            ? 'text-danger-ink'
            : calm,
        className,
      )}
    >
      <Timer aria-hidden="true" className={cn('size-4', chip && !urgent && 'text-signal-ink')} />
      {left(expiresAt, now)}
      <span className={cn(short && 'max-sm:sr-only')}> {t('platformSerit.kaldi')}</span>
    </span>
  );
}

/** Kartın içindeki uyarı: Notice'in sıkı ölçüsü (pencerede 13 px) */
const NOTE = 'mt-2 px-3 py-2 text-[13px]';

/** Hazır ret nedenleri: platforma ve kayda Türkçesi gider, ekranda kişinin dilinde */
const RET_NEDENI: Record<(typeof REJECT_REASONS)[number], DilAnahtari> = {
  'Ürün tükendi': 'platformSerit.ret.tukendi',
  'Çok yoğunuz': 'platformSerit.ret.yogun',
  'Kapanmak üzereyiz': 'platformSerit.ret.kapanis',
  'Adres hizmet alanı dışında': 'platformSerit.ret.adres',
  'Diğer': 'platformSerit.ret.diger',
};

/**
 * Paket platformlarından onay bekleyen siparişler: her ekranın üstünde şerit, dokununca kabul / ret. Platformun kabul
 * süresi geri sayılır (Getir 5 dk, Yemeksepeti ~15 dk); süre dolunca sipariş platformda iptal olur.
 */
export function PlatformInbox() {
  const can = useCan();
  // Paket platformları Türkiye kafesinin (KP-12): mağaza ve yurt dışı kasada şerit yok, istek gitmez
  const platformAcik = useKapi('paketPlatform');
  const allowed = can('paket.yonet') && platformAcik;
  const data = usePlatforms(allowed);

  useEffect(() => {
    if (!allowed) return;
    return onLive((e) => {
      if (e.topic === 'delivery' && e.kind === 'platform.new') {
        beep('yeni');
        if (e.message) toast.info(canliMetin(e.message));
      }
      // Otomatik kabul: bildirim yalnız onda gelir (elle kabul eden zaten ekranda)
      if (e.topic === 'delivery' && e.kind === 'platform.accepted' && e.message) toast.ok(canliMetin(e.message));
    });
  }, [allowed]);

  // Onay bekleyenler ve platformun iptal ettiği ama kasada ödemesi olan (ödeme geri alınınca kendiliğinden kapanır)
  const all = data.data?.orders ?? [];
  // Önce onay bekleyenler, süresi en yakın olan başta; sonra platformun iptal ettiği ama kasada ödemesi olanlar
  const due = (o: PlatformOrderDTO) => (o.announced || o.payload.preAccepted || o.expiresAt == null ? Number.MAX_SAFE_INTEGER : o.expiresAt);
  const waitingOrders = all.filter((o) => o.status === 'bekliyor').sort((a, b) => due(a) - due(b));
  const cancelOrders = all.filter((o) => o.status !== 'bekliyor' && o.cancelPending);
  const pending = [...waitingOrders, ...cancelOrders];
  if (!allowed || !pending.length) return null;
  return <PendingStrip waitingOrders={waitingOrders} cancelOrders={cancelOrders} settings={data.data?.settings} />;
}

/**
 * Şerit ve pencere: yalnız bekleyen sipariş varken çizilir. Saniyelik geri sayım burada, her ekranın kabuğunda değil:
 * bekleyen yokken kasa bilgisayarı saniyede bir yeniden çizmez
 */
function PendingStrip({ waitingOrders, cancelOrders, settings }: { waitingOrders: PlatformOrderDTO[]; cancelOrders: PlatformOrderDTO[]; settings: PlatformsData['settings'] | undefined }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const now = useTick(1000);
  const pending = [...waitingOrders, ...cancelOrders];
  const first = pending[0]!;
  const waiting = waitingOrders.length;
  const headline = waiting === 0 ? t('platformSerit.iptalEtti') : waiting === 1 ? t('platformSerit.onayBekliyor') : t('platformSerit.onayBekliyorlar', { sayi: waiting });
  const cancelNote = waiting > 0 && cancelOrders.length > 0 ? ` · ${t('platformSerit.iptalNot', { sayi: cancelOrders.length })}` : '';
  const orderNote = ` · ${PLATFORM_LABEL[first.platform]} ${first.payload.code} · ${tl(first.payload.customerTotal)}`;
  return (
    <>
      {/* Şerit (inboxStrip.ts): zamanı daralan iş sakin bir bildirim kartında; kartın yüzeyinde çok hafif turuncu yıkama,
          başında dolu turuncu dairede zil, başlık mürekkepte, ek bilgi soluk, sağda süre hapı ve "Gör". Telefonda üst
          şeridin altında kenardan içeride kart, tablet ve bilgisayarda sahnenin üstünde. Şeridin tamamı tek düğme */}
      <button type="button" onClick={() => setOpen(true)} className={cn('group transition-[border-color,filter] duration-150 hover:border-[var(--admin-signal-line)] active:brightness-[0.97]', strip('signal'))}>
        {/* Zil: yeni sipariş gelince sallanır, rozetin rakamı döner (bekleyen ve iptal edilen) */}
        <InboxBell count={pending.length} tone="signal" />
        {/* Telefonda ileti kısalmaz, alt satıra iner (şerit uzar); geniş ekranda tek satır, sığmayan ek bilgi kısalır:
            kısalan iletinin tamamı `title`'da (dar tablette "onay bekliyor" kırpılınca üstüne gelince okunur) */}
        <span title={`${headline}${cancelNote}${orderNote}`} className={cn('min-w-0 flex-1 leading-tight sm:truncate', STRIP_TITLE)}>
          {headline}
          {cancelNote && <span className={STRIP_META}>{cancelNote}</span>}
          <span className={cn(STRIP_META, 'max-sm:hidden')}>{orderNote}</span>
        </span>
        {first.expiresAt && first.status === 'bekliyor' && !first.announced && !first.payload.preAccepted && <Countdown expiresAt={first.expiresAt} now={now} short chip />}
        <span className={cn(stripAction('signal'), 'max-[22.5rem]:hidden')}>
          {t('platformSerit.gor')}
          <ArrowUpRight aria-hidden="true" className="size-3.5 stroke-[2.25]" />
        </span>
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title={waiting && cancelOrders.length ? t('platformSerit.siparisler') : waiting ? t('platformSerit.bekleyenler') : t('platformSerit.iptaller')} size="md">
        <div className="space-y-3 p-4">
          {pending.map((o) => (
            <PendingCard key={o.id} order={o} now={now} defaultPrep={settings?.[o.platform].prepMinutes ?? 20} onDone={() => pending.length === 1 && setOpen(false)} />
          ))}
        </div>
      </Modal>
    </>
  );
}

function PendingCard({ order, now, defaultPrep, onDone }: { order: PlatformOrderDTO; now: number; defaultPrep: number; onDone: () => void }) {
  const t = useT();
  const dil = useDilDegeri();
  const qc = useQueryClient();
  const canClose = useCan()('siparis.iptal');
  const [prep, setPrep] = useState(defaultPrep);
  const [rejecting, setRejecting] = useState(false);
  // Ret iki adım: neden seçilir, adı konmuş kırmızı düğme gönderir (yanlış dokunuş ödenmiş siparişi geri dönüşsüz reddetmesin)
  const [reason, setReason] = useState<(typeof REJECT_REASONS)[number] | null>(null);
  const [busy, setBusy] = useState(false);
  // Reddet otomatik kabulün platform çağrısına denk geldi (409 `auto_accepting`): ret gitmedi. Hata değil, kartta bilgi;
  // kaydın notu değişince (otomatik kabul edilmedi) eskir
  const [autoNote, setAutoNote] = useState<{ text: string; lastError: string | null } | null>(null);
  const p = order.payload;
  const preps = [...new Set([10, 15, 20, 30, 45, defaultPrep])].sort((a, b) => a - b);
  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    try {
      await fn();
      toast.ok(ok);
      onDone();
    } catch (e) {
      if (e instanceof ApiError && e.code === 'auto_accepting') {
        setRejecting(false);
        setAutoNote({ text: errorMessage(e), lastError: order.lastError ?? null });
        // Kabul edilince kart kapanır: ileti bildirimde de kalır
        toast.info(errorMessage(e));
      } else toast.err(errorMessage(e));
    } finally {
      setBusy(false);
      qc.invalidateQueries({ queryKey: ['platforms'] });
      qc.invalidateQueries({ queryKey: ['orders'] });
    }
  };
  // Platform kabul etti, adisyon açılamadı: süre işlemez, Kabul yalnız adisyonu açmayı yeniden dener
  const expiresAt = order.announced || order.cancelPending || p.preAccepted ? null : order.expiresAt;
  return (
    <section className="rounded-xl border border-line p-3">
      {/* Üst satır kim ve ne kadar süre kaldı; altında ayrıntı. Geliş saati adıyla: geri sayımla iki çıplak saat yan yana
          duruyordu */}
      <div className="flex flex-wrap items-center gap-2">
        <PlatformBadge platform={order.platform} code={p.code} />
        {p.scheduledFor && (
          <Badge tone="warning">{t('platformSerit.ileriTarihli', { tarih: new Date(p.scheduledFor).toLocaleString(dil === 'en' ? 'en-GB' : 'tr-TR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) })}</Badge>
        )}
        <span className="flex-1" />
        {expiresAt != null && <Countdown expiresAt={expiresAt} now={now} className="text-sm" />}
      </div>
      <p className="mt-1.5 text-sm text-muted">
        {p.courier === 'platform' ? <Bike aria-hidden="true" className="mr-1 inline size-4 align-[-3px]" /> : <PackageCheck aria-hidden="true" className="mr-1 inline size-4 align-[-3px]" />}
        {t(`platformSerit.kurye.${p.courier}`)} · {paketOdemesi(dil, p.paymentLabel)} · {t('platformSerit.gelis', { saat: fmtTime(p.placedAt) })}
      </p>
      <ul className="mt-2 space-y-1 text-sm">
        {p.lines.map((l, i) => (
          <li key={i} className="flex gap-2">
            <span className="tabular w-7 shrink-0 font-semibold">{l.qty}×</span>
            <span className="min-w-0 flex-1">
              {l.kind === 'fee' ? kalemNotu(l.name) : l.name}
              {(l.modifiers.length > 0 || l.note) && <span className="block text-xs text-muted">{[...l.modifiers, l.note].filter(Boolean).join(' · ')}</span>}
            </span>
            <span className="tabular shrink-0 text-ink-2">{tl(l.unitPrice * l.qty)}</span>
          </li>
        ))}
      </ul>
      <div className="mt-2 space-y-0.5 border-t border-line pt-2 text-sm">
        {p.restaurantDiscount > 0 && <Row l={t('platformSerit.kampanyaBiz')} r={`−${tl(p.restaurantDiscount)}`} />}
        {p.platformDiscount > 0 && <Row l={t('platformSerit.kampanyaPlatform')} r={`−${tl(p.platformDiscount)}`} />}
        <Row l={t('platformSerit.musteriOder')} r={tl(p.customerTotal)} strong />
      </div>
      {(p.customer.name || p.note || p.customer.address) && (
        <p className="mt-2 text-xs text-muted">{[p.customer.name, p.customer.address, p.customer.phone, p.note && siparisNotu(p.note)].filter(Boolean).join(' · ')}</p>
      )}
      {/* Uyarılar kitin Notice'i: yumuşak zemin ve durum çizgisi, yazı mürekkepte, renk ikonda */}
      {order.unmatched.length > 0 && (
        <Notice tone="warn" className={NOTE}>
          {t('platformSerit.eslesmeyen', { liste: order.unmatched.join(', ') })}
        </Notice>
      )}
      {order.soldOut.length > 0 && (
        <Notice tone="danger" className={NOTE}>
          {t('platformSerit.tukenen', { liste: order.soldOut.join(', ') })}
        </Notice>
      )}
      {autoNote && autoNote.lastError === (order.lastError ?? null) && (
        <Notice tone="info" role="status" className={NOTE}>
          {autoNote.text}
        </Notice>
      )}
      {/* Otomatik kabul edilmedi: hata değil, nedeni ve elle kabul bekliyor */}
      {order.lastError?.startsWith(AUTO_SKIP_PREFIX) ? (
        <Notice tone="info" className={NOTE}>
          {sunucuMetni(dil, order.lastError)}
        </Notice>
      ) : (
        order.lastError && (
          <Notice tone="danger" role="alert" className={NOTE}>
            {sunucuMetni(dil, order.lastError)}
          </Notice>
        )
      )}
      {order.cancelPending ? (
        <div className="mt-3 space-y-2">
          <p className="text-sm text-ink-2">
            {order.orderNo ? t('platformSerit.iptalMetinNo', { platform: PLATFORM_LABEL[order.platform], no: order.orderNo }) : t('platformSerit.iptalMetin', { platform: PLATFORM_LABEL[order.platform] })}
          </p>
          {canClose && (
            <Button size="sm" disabled={busy} onClick={() => run(() => post(`/platforms/orders/${order.id}/cancel-close`), t('platformSerit.iptalKaydedildi'))}>
              {t('platformSerit.iptaliKaydet')}
            </Button>
          )}
        </div>
      ) : rejecting ? (
        <div className="mt-3 space-y-2.5">
          <p className="text-sm font-medium">{t('platformSerit.nedenSoru')}</p>
          {/* Hazır neden ve süre kitin mürekkep çipi (adisyondaki iptal ve indirim nedeniyle aynı): seçili tikli */}
          <div role="group" aria-label={t('platformSerit.retNedeni')} className="flex flex-wrap gap-1.5">
            {REJECT_REASONS.map((r) => (
              <Chip key={r} tone="ink" on={reason === r} disabled={busy} onClick={() => setReason(r)}>
                {t(RET_NEDENI[r])}
              </Chip>
            ))}
          </div>
          {/* Onay penceresinin dili: Vazgeç ve eylemi adlandıran kırmızı düğme; neden seçilmeden gitmez */}
          <div className="grid grid-cols-2 gap-2">
            <Button disabled={busy} onClick={() => setRejecting(false)}>
              {t('ui.vazgec')}
            </Button>
            <Button variant="danger" disabled={!reason} loading={busy} onClick={() => reason && run(() => post(`/platforms/orders/${order.id}/reject`, { reason }), t('platformSerit.reddedildi'))}>
              {t('platformSerit.reddetOnay')}
            </Button>
          </div>
        </div>
      ) : (
        <div className="mt-3 space-y-2">
          {!order.announced && (
            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={t('platformSerit.hazirlikSuresi')}>
              <span className="mr-1 text-sm text-muted">{t('platformSerit.hazirlik')}</span>
              {preps.map((m) => (
                <Chip key={m} tone="ink" on={prep === m} onClick={() => setPrep(m)}>
                  {t('platformSerit.dk', { sayi: m })}
                </Chip>
              ))}
            </div>
          )}
          {p.test && <p className="text-xs text-muted">{t('platformSerit.test')}</p>}
          {p.preAccepted && <p className="text-xs text-muted">{t('platformSerit.onKabul')}</p>}
          <div className={cn('grid gap-2', !p.test && !p.preAccepted ? 'grid-cols-2' : 'grid-cols-1')}>
            {!p.preAccepted && (
              <Button
                disabled={busy}
                onClick={() => {
                  setReason(null);
                  setRejecting(true);
                }}
              >
                {t('platformSerit.reddet')}
              </Button>
            )}
            {!p.test && (
              <Button variant="primary" loading={busy} onClick={() => run(() => post(`/platforms/orders/${order.id}/accept`, { prepMinutes: prep }), t('platformSerit.kabulEdildi', { platform: PLATFORM_LABEL[order.platform], kod: p.code }))}>
                {order.announced || p.preAccepted ? t('platformSerit.adisyonuAc') : t('platformSerit.kabulEt', { sayi: prep })}
              </Button>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

function Row({ l, r, strong }: { l: string; r: string; strong?: boolean }) {
  return (
    <div className={cn('flex justify-between', strong && 'font-semibold')}>
      <span>{l}</span>
      <span className="tabular">{r}</span>
    </div>
  );
}
