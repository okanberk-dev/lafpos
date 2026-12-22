import { useQuery, useQueryClient } from '@tanstack/react-query';
import { VolumeX } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { type OnlineAlertDTO, type SiteAlertsDTO, type TableCallDTO } from '@shared/site-alerts';
import { fmtAgo, fmtTime } from '@shared/time';
import { Button } from '@/components/ui/Button';
import { cn } from '@/lib/cn';
import { InboxBell } from '@/components/ui/InboxBell';
import { strip, STRIP_META, STRIP_TITLE, stripAction } from '@/components/ui/inboxStrip';
import { Modal } from '@/components/ui/Modal';
import { useAlertPrefs } from '@/lib/alertPrefs';
import { ApiError, errorMessage, get, post } from '@/lib/api';
import { useCan } from '@/lib/auth';
import { kucuk } from '@shared/dil';
import { type Ceviri, type Dil, t, useDilDegeri, useT } from '@/lib/dil';
import { useTick } from '@/lib/hooks';
import { cagriNedeni, etiketAdi } from '@/lib/kafe-dil';
import { onLive } from '@/lib/live';
import {
  ACKS_KEY,
  type Acks,
  addAcks,
  alertPerms,
  callsTitle,
  notYetDue,
  onlineAckKey,
  onlineAckKeys,
  parseAcks,
  pendingCalls,
  pendingOnline,
  pendingTitle,
  RING_CYCLE_MS,
  ringLevel,
  setOnlineRinger,
  siteEventCue,
} from '@/lib/siteAlerts';
import { audioUnlocked, beep, onAudioChange, ring, unlockAudio } from '@/lib/sound';
import { toast } from '@/lib/toast';

/** Siparişin alt satırı: "Az önce geldi", "12 dk önce geldi"; planlı siparişte "Saat 09:00 için" */
function alertWhen(o: OnlineAlertDTO, now: number, t: Ceviri, dil: Dil): string {
  const at = o.scheduledFor ? Date.parse(o.scheduledFor) : Number.NaN;
  if (Number.isFinite(at)) return t('siteUyari.saatIcin', { saat: fmtTime(at) });
  const ago = fmtAgo(o.openedAt, now, dil);
  return now - o.openedAt < 60_000 ? t('siteUyari.azOnceGeldi') : t('siteUyari.onceGeldi', { ago });
}

function readAcks(): Acks {
  try {
    return parseAcks(localStorage.getItem(ACKS_KEY), Date.now());
  } catch {
    return {};
  }
}

function writeAcks(acks: Acks) {
  try {
    localStorage.setItem(ACKS_KEY, JSON.stringify(acks));
  } catch {
    /* özel pencere: bu sekmede bellekte */
  }
}

/**
 * Diğer sistemlerden gelen sesli uyarılar (operatör, 20 Kas 2026: "siparişler, karaoke gelince AsilPOS'ta da ötsün").
 * Kabukta, platform şeridinin yanında; her ekranda takılı. Yeni online sipariş (uygulama, web, masa QR) sitenin
 * panelindeki zille 3 sn'de bir çalar ve üstte şerit durur: "Gördüm" (bu cihaz), siparişi açmak, aşamanın değişmesi ya
 * da siteden kalkması susturur. Masadan çağrı (uygulamada "Garson çağır", su, peçete) aynı zille, şeridin başında:
 * "Gördüm" çağrıyı sitede yanıtlar, bütün cihazlarda susar. Siteden kalkan sipariş ve sitedeki karaoke tek ses ve
 * bildirimle. İlk dokunuş sesi
 * açar (tarayıcı kuralı); ses kilitliyken şeritte "Sesi açmak için dokunun". Tercihler Araçlar › Sesli uyarılar'da,
 * bu cihazda. Kurallar src/lib/siteAlerts.ts; siteye istek atmaz (liste var olan sipariş çekiminden).
 */
export function SiteInbox() {
  const tt = useT();
  const dil = useDilDegeri();
  const can = useCan();
  const perms = alertPerms(can);
  const any = perms.online || perms.karaoke;
  const prefs = useAlertPrefs();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();
  const unlocked = useSyncExternalStore(onAudioChange, audioUnlocked, () => false);
  const data = useQuery({
    queryKey: ['site-alerts'],
    queryFn: () => get<SiteAlertsDTO>('/sync/alerts'),
    enabled: perms.online,
    // Yalnız yerel liste; olaylar zaten yeniler. Site bağlantısı yoksa yoklama yok
    refetchInterval: (q) => (q.state.data?.configured ? 60_000 : false),
  });
  const online = data.data?.online;
  const [acks, setAcks] = useState<Acks>(readAcks);
  const [open, setOpen] = useState(false);
  // Ses kilitliyken tek seferlik bir uyarı çalamadı: şerit sesi açmayı önerir
  const [missed, setMissed] = useState(false);
  const now = useTick(15_000);

  const ack = useCallback((ids: string[]) => {
    if (!ids.length) return;
    setAcks((prev) => {
      const next = addAcks(prev, ids, Date.now());
      writeAcks(next);
      return next;
    });
  }, []);
  const unack = useCallback((id: string) => {
    setAcks((prev) => {
      if (!prev[id]) return prev;
      const next = { ...prev };
      delete next[id];
      writeAcks(next);
      return next;
    });
  }, []);

  // İlk dokunuş sesi açar (tarayıcılar sesi ancak sayfaya dokunulunca çalar); iPad'in kestiği bağlam da yeniden açılır
  useEffect(() => {
    if (!any) return;
    const on = () => {
      if (!audioUnlocked()) void unlockAudio();
    };
    window.addEventListener('pointerdown', on, { capture: true, passive: true });
    window.addEventListener('keydown', on, { capture: true });
    return () => {
      window.removeEventListener('pointerdown', on, { capture: true });
      window.removeEventListener('keydown', on, { capture: true });
    };
  }, [any]);

  useEffect(() => {
    if (unlocked) setMissed(false);
  }, [unlocked]);

  // Başka sekmedeki "Gördüm"
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === null || e.key === ACKS_KEY) setAcks(readAcks());
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  // Canlı olaylar: liste yenilenir, tek seferlik ses ve bildirim
  const latest = useRef({ prefs, perms, online });
  useEffect(() => {
    latest.current = { prefs, perms, online };
  });
  useEffect(() => {
    if (!any) return;
    // Aynı olay ikinci kez gelirse (yeniden bağlanan akışın artığı) ikinci ses ve bildirim çıkmaz
    // (anahtar sıra ve an: sunucu yeniden başlayınca sıra 1'den başlar)
    const handled = new Set<string>();
    return onLive((e) => {
      const key = `${e.seq}:${e.at}`;
      if (handled.has(key)) return;
      handled.add(key);
      if (handled.size > 200) handled.delete(handled.values().next().value as string);
      const { prefs: p, perms: allowed, online: list } = latest.current;
      const cue = siteEventCue(e, p, allowed);
      if (!cue) return;
      if (cue.refetch) void qc.invalidateQueries({ queryKey: ['site-alerts'] });
      // Saati gelmemiş planlı siparişe "Gördüm" yazılmaz: saati gelince yine çalar
      if (cue.ack) ack(onlineAckKeys(list, [cue.ack], Date.now()));
      if (cue.sound) {
        if (!audioUnlocked()) setMissed(true);
        else if (cue.sound === 'ring') ring(p.volume);
        else beep(cue.sound, p.volume);
      }
      if (cue.toast) toast[cue.toast.tone](cue.toast.text);
    });
  }, [any, qc, ack]);

  // Açılan sipariş bu cihazda görülmüş sayılır: adisyondan çıkınca yeniden çalmaz. Saati gelmemiş planlı sipariş saati
  // gelince sayılır (ekranda hâlâ açıksa); öncesinde çıkılırsa saatinde çalar
  const openOrderId = /^\/adisyon\/([^/]+)/.exec(location.pathname)?.[1] ?? null;
  useEffect(() => {
    const o = openOrderId ? online?.find((x) => x.orderId === openOrderId) : undefined;
    if (o && !notYetDue(o, now) && !acks[onlineAckKey(o)]) ack([onlineAckKey(o)]);
  }, [openOrderId, online, acks, ack, now]);

  const pending = pendingOnline(data.data, acks, prefs, perms, now, openOrderId);
  const calls = pendingCalls(data.data, acks, prefs, perms, now);
  const total = calls.length + pending.length;

  // "Gördüm" (çağrı): bu cihazda hemen susar, çağrı sitede yanıtlanır; sunucunun olayı öteki cihazları da susturur.
  // Site yanıtı almadıysa çağrı her cihazda açık kalır: bu cihazda da geri gelir, yeniden denenir. Çağrı bu arada
  // düştüyse (404: sitede ya da başka cihazda yanıtlandı, süresi geçti) sessizce susar
  const [answering, setAnswering] = useState<string | null>(null);
  const answer = async (c: TableCallDTO) => {
    ack([c.id]);
    setAnswering(c.id);
    try {
      await post(`/sync/calls/${encodeURIComponent(c.id)}/ack`);
    } catch (e) {
      if (!(e instanceof ApiError && e.status === 404)) {
        unack(c.id);
        toast.err(errorMessage(e));
      }
    } finally {
      setAnswering(null);
      void qc.invalidateQueries({ queryKey: ['site-alerts'] });
    }
  };

  // Zil: bekleyen varken 3 sn'de bir (sitenin panelindeki gibi); döngü yalnız başlar ya da durur, liste ref'ten okunur.
  // Masa çağrısı masa siparişi gibi tam düzeyde
  const ringing = total > 0 && prefs.sound && unlocked;
  const ringList = [...calls.map(() => ({ table: true })), ...pending];
  const ringRef = useRef({ list: ringList, volume: prefs.volume });
  // Çizimden sonra (zil efektinden önce): döngü en son listeyi ve düzeyi okur
  useEffect(() => {
    ringRef.current = { list: ringList, volume: prefs.volume };
  });
  useEffect(() => {
    if (!ringing) return;
    const tick = () => {
      const { list, volume } = ringRef.current;
      if (list.length) ring(ringLevel(list, volume));
    };
    tick();
    const t = setInterval(tick, RING_CYCLE_MS);
    return () => clearInterval(t);
  }, [ringing]);

  // Bar ekranı online fişte kendi sesini çalmasın (src/pages/KitchenPage.tsx)
  const ringerOn = perms.online && prefs.online && prefs.sound;
  useEffect(() => {
    setOnlineRinger(ringerOn);
    return () => setOnlineRinger(false);
  }, [ringerOn]);

  useEffect(() => {
    if (open && total === 0) setOpen(false);
  }, [open, total]);

  const needsUnlock = prefs.sound && !unlocked && (total > 0 || missed);
  if (!any || (total === 0 && !needsUnlock)) return null;
  const firstCall = calls[0];
  const first = pending[0];
  const canOpen = can('siparis.al') || can('odeme.al');
  const unlockChip = needsUnlock && (
    <button
      type="button"
      onClick={() => void unlockAudio()}
      className="group inline-flex min-h-11 shrink-0 items-center"
    >
      <span className={cn(stripAction('violet'), 'gap-1.5 bg-transparent')}>
        <VolumeX aria-hidden="true" className="size-4" />
        <span className="max-sm:hidden">{tt('siteUyari.sesAcDokun')}</span>
        <span className="sm:hidden">{tt('siteUyari.sesAc')}</span>
      </span>
    </button>
  );

  // Şeritte kısalabilen ek bilgi: tamamı `title`'da da durur (kısalan etiket üstüne gelince okunur)
  const callNote = firstCall ? ` · ${etiketAdi(firstCall.label)} · ${cagriNedeni(firstCall.reason)}${pending.length > 0 ? ` · ${kucuk(dil, pendingTitle(pending.length))}` : ''}` : '';
  const orderNote = first ? ` · #${first.no}${first.label ? ` · ${first.label}` : ''}` : '';

  return (
    <>
      {/* Şerit (platform şeridinin kardeşi, inboxStrip.ts): online siparişin rengi mor (Masalar ve Siparişler'de olduğu
          gibi), kartın yüzeyinde çok hafif mor yıkama, başında dolu mor dairede zil (yeni çağrı ya da sipariş gelince
          sallanır, rozetin rakamı döner); dokununca liste, sağda "Gördüm" hapı. Telefonda kenardan içeride kart */}
      <div role="region" aria-label={tt('siteUyari.baslik')} className={cn(strip('violet'), 'gap-1 py-0 pr-1')}>
        {firstCall ? (
          <button type="button" onClick={() => setOpen(true)} className="flex min-h-12 min-w-0 flex-1 items-center gap-2.5 text-left transition-[filter] duration-150 active:brightness-95">
            <InboxBell count={total} tone="violet" />
            <span title={`${callsTitle(calls.length)}${callNote}`} className={cn('min-w-0 flex-1 truncate', STRIP_TITLE)}>
              {callsTitle(calls.length)}
              {/* Bekleyen online sipariş de varsa listede: şerit onu da söyler */}
              <span className={STRIP_META}>{callNote}</span>
            </span>
          </button>
        ) : first ? (
          <button type="button" onClick={() => setOpen(true)} className="flex min-h-12 min-w-0 flex-1 items-center gap-2.5 text-left transition-[filter] duration-150 active:brightness-95">
            <InboxBell count={total} tone="violet" />
            <span title={`${pendingTitle(pending.length)}${orderNote}`} className={cn('min-w-0 flex-1 truncate', STRIP_TITLE)}>
              {pendingTitle(pending.length)}
              <span className={STRIP_META}>{orderNote}</span>
            </span>
          </button>
        ) : (
          <span title={tt('siteUyari.sesKapali')} className={cn('min-w-0 flex-1 truncate pl-1', STRIP_TITLE)}>
            {tt('siteUyari.sesKapali')}
          </span>
        )}
        {unlockChip}
        {firstCall ? (
          <button
            type="button"
            disabled={answering === firstCall.id}
            onClick={() => void answer(firstCall)}
            className="group inline-flex min-h-11 shrink-0 items-center px-0.5 disabled:cursor-progress"
          >
            <span className={stripAction('violet')}>{tt('siteUyari.gordum')}</span>
          </button>
        ) : first && (
          <button
            type="button"
            onClick={() => ack(pending.map((o) => onlineAckKey(o)))}
            className="group inline-flex min-h-11 shrink-0 items-center px-0.5"
          >
            <span className={stripAction('violet')}>{tt('siteUyari.gordum')}</span>
          </button>
        )}
      </div>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={!calls.length ? (pending.length === 1 ? tt('siteUyari.yeniSiparis') : tt('siteUyari.siparislerBaslik')) : !pending.length ? (calls.length === 1 ? tt('siteUyari.cagri') : tt('siteUyari.cagrilarBaslik')) : tt('siteUyari.baslik')}
        subtitle={!calls.length ? tt('siteUyari.odendiAlt') : !pending.length ? tt('siteUyari.cagriAlt') : tt('siteUyari.ikisiAlt')}
        size="sm"
      >
        <ul className="divide-y divide-line px-4 pb-4">
          {calls.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center gap-2 py-3">
              <span className="min-w-0 flex-1">
                <span className="block font-semibold">
                  {etiketAdi(c.label)} · {cagriNedeni(c.reason)}
                </span>
                <span className="block text-[13px] text-muted">{now - c.createdAt < 60_000 ? tt('siteUyari.azOnceCagirdi') : tt('siteUyari.onceCagirdi', { sure: fmtAgo(c.createdAt, now, dil) })}</span>
              </span>
              <Button size="sm" loading={answering === c.id} onClick={() => void answer(c)}>
                {tt('siteUyari.gordum')}
              </Button>
            </li>
          ))}
          {pending.map((o) => (
            <li key={o.orderId} className="flex flex-wrap items-center gap-2 py-3">
              <span className="min-w-0 flex-1">
                <span className="block font-semibold">
                  #{o.no}
                  {o.label ? ` · ${o.label}` : ''}
                </span>
                <span className="block text-[13px] text-muted">{alertWhen(o, now, tt, dil)}</span>
              </span>
              <Button size="sm" onClick={() => ack([onlineAckKey(o)])}>
                {tt('siteUyari.gordum')}
              </Button>
              {canOpen && (
                <Button
                  size="sm"
                  variant="soft"
                  onClick={() => {
                    ack([onlineAckKey(o)]);
                    setOpen(false);
                    navigate(`/adisyon/${o.orderId}`);
                  }}
                >
                  {tt('siteUyari.ac')}
                </Button>
              )}
            </li>
          ))}
        </ul>
      </Modal>
    </>
  );
}
