import { connect } from 'node:net';
import { and, eq, inArray, isNotNull, isNull, lte } from 'drizzle-orm';
import { db, schema } from '../db/client';
import { env } from '../env';
import { bus } from '../lib/events';
import { internetState, noteReachable, onInternetBack } from '../lib/internet';
import { panelIyiYanitinda } from '../lib/panel-durumu';
import { STOK_BELGE_HEDEF, STOK_TRANSFER_HEDEF } from '../services/stok-belgesi';
import { STOK_DEVIR_HEDEF } from '../services/stok-devir';
import { cloudEnabled, cloudState, pushSnapshot } from './cloud';
import { pendingReportDays, reportTick } from './cloud-reports';
import { awaitsPanelCurrency, flushOutbox, gunlerePanelIyi, panelYanitsizMetni } from './lafmaliyet';
import { siteSigned } from './laffogato-link';
import { onlineOrdersTick } from './laffogato-orders';
import { flushSiteOutbox } from './site-outbox';
import { stokBelgeKuyrugunuGonder } from './stok-belgesi';
import { STOK_HEDEF, stokKuyrugunuGonder, yeniRetler } from './stok-girisi';

/**
 * İnternet dönüşü (docs/05-KASA-BILGISAYARI.md "İnternet yokken"). İnternetsiz geçen sürede biriken iş kaybolmaz:
 * lafmaliyet gün sonu ve site Satışta yazımları giden kutusunda (`outbox`), Uzaktan özeti bir sonraki itmede, online
 * siparişler bir sonraki çekimde. Giden kutusu başarısız denemeden sonra artan beklemeyle (6 saate kadar) yeniden
 * dener; internet dönünce bu beklemeyi beklemeden bir kez gönderir:
 * - Dönüş, imzalı bir isteğin yanıt almasından ya da internet yokken dakikada bir yapılan TCP denemesinden anlaşılır
 *   (yalnız bağlantı kurulur, HTTP isteği gitmez: sitenin ve Vercel'in istek bütçesine girmez).
 * - Eşitleme en sık 5 dakikada bir (AGENTS.md kural 6: laffogato'nun imzalı uçlarına 5 dakikadan sık otomatik istek
 *   yok); online sipariş çekimi kendi bütçesiyle (sürüm sinyali, yeniden deneme beklemesi) çağrılır.
 * - Tam bir kez: kayıtlar giden kutusunun kendi sırasıyla gider (lafmaliyet ve site gönderimi aynı anda iki kez
 *   çalışmaz, gönderilen satır `sentAt` alır); kalıcı reddedilen kayıt (park) yeniden denenmez.
 * Durum alanı: "İnternet yok · N kayıt bekliyor", sonra "Bekleyenler gönderildi" (`internetStatus`).
 *
 * Asil yönetim panelinin dönüşü de böyledir (server/lib/panel-durumu.ts): internet varken panel yanıt veremediyse yalnız
 * panele giden kayıtlar (gün sonu, mal girişi, stok bildirimleri) beklemeyi beklemeden bir kez gönderilir. Aynı 5 dakikalık
 * pay; bekleyen yoksa hiçbir şey yapılmaz ve pay harcanmaz. Dönüş bellekte tutulmaz, bekleyen kayıtların sonraki deneme
 * anına yazılır: süren bir eşitlemenin içinde gelse de, kasa o anda kapansa da unutulmaz.
 */
export const CATCH_UP_MIN_GAP_MS = 5 * 60_000;
/** İnternet yokken TCP denemesinin aralığı */
export const PROBE_MS = 60_000;
/** "Bekleyenler gönderildi" bu kadar süre görünür */
export const SENT_NOTICE_MS = 30 * 60_000;
/** Artan beklemenin üst sınırından (6 sa) uzun bekleme kalıcı ret sayılır (lafmaliyet 365 gün, site sonsuz) */
const BACKOFF_MAX_MS = 6 * 3600_000;

let lastCatchUpAt = 0;
let catching: Promise<CatchUpResult> | null = null;
let pendingTimer: NodeJS.Timeout | null = null;
/** Eşitlemenin kapsamı: internet dönünce bütün giden işler, yalnız Asil yönetim paneli dönünce panele gidenler */
type Kapsam = 'hepsi' | 'panel';
let suren: Kapsam = 'hepsi';
let siradaki: Kapsam = 'hepsi';
let lastSent: { at: number; count: number } | null = null;

export interface CatchUpResult {
  before: number;
  after: number;
}

/**
 * Dışarı gidecek, bekleyen kayıtlar (kalıcı reddedilenler sayılmaz; panelin para birimi kapısını bekleyen gün de sayılmaz:
 * internet değil panel bekleniyor, Entegrasyon onu ayrıca "bekliyor" gösterir). `mal` bekleyen mal girişleri, `malRed`
 * panelin reddettiği ve henüz görülmemiş olanlar: onlar kendiliğinden gitmez, toplama girmez
 */
export function pendingCounts(now = Date.now()) {
  const limit = now + BACKOFF_MAX_MS + 60_000;
  const count = (target: 'lafmaliyet' | 'laffogato' | typeof STOK_HEDEF) =>
    db
      .select({ id: schema.outbox.id, response: schema.outbox.response })
      .from(schema.outbox)
      .where(and(eq(schema.outbox.target, target), isNull(schema.outbox.sentAt), lte(schema.outbox.nextAttemptAt, limit)))
      .all()
      .filter((r) => target !== 'lafmaliyet' || !awaitsPanelCurrency(r.response)).length;
  const lafmaliyet = env.lafmaliyetUrl ? count('lafmaliyet') : 0;
  const mal = env.lafmaliyetUrl ? count(STOK_HEDEF) : 0;
  const malRed = env.lafmaliyetUrl ? yeniRetler(now).length : 0;
  const site = siteSigned() ? count('laffogato') : 0;
  const cloud = cloudEnabled() && cloudState().lastError ? 1 : 0;
  // Uzaktan'a gidemeyen günlük rapor özetleri (gün sayısı)
  const reports = pendingReportDays();
  return { lafmaliyet, mal, malRed, site, cloud, reports, total: lafmaliyet + mal + site + cloud + reports };
}

/**
 * Artan beklemedeki kayıtları "şimdi" yapar: yalnız bir hatadan sonra bekleyenler (`lastError`, beklemesi 6 saatten
 * kısa). Kalıcı ret, sitenin henüz tanımadığı uç (`lastError` boş, 6 saat) ve panelin para birimi kapısını bekleyen gün
 * (503 `currency_not_ready`: kapı panelin ayarıdır, internetle açılmaz; `Retry-After` tabanı ve üstel bekleme korunur)
 * olduğu gibi kalır
 */
function releaseBackoff(now: number) {
  const ids = db
    .select({ id: schema.outbox.id, target: schema.outbox.target, response: schema.outbox.response })
    .from(schema.outbox)
    .where(and(isNull(schema.outbox.sentAt), isNotNull(schema.outbox.lastError), lte(schema.outbox.nextAttemptAt, now + BACKOFF_MAX_MS + 60_000)))
    .all()
    .filter((r) => r.target !== 'lafmaliyet' || !awaitsPanelCurrency(r.response))
    .map((r) => r.id);
  if (ids.length) db.update(schema.outbox).set({ nextAttemptAt: now }).where(inArray(schema.outbox.id, ids)).run();
}

/** Gün sonu dışında panele giden kuyruklar (mal girişi, stok bildirimleri, stok devri) */
const PANELIN_OBUR_HEDEFLERI = [STOK_HEDEF, STOK_BELGE_HEDEF, STOK_DEVIR_HEDEF, STOK_TRANSFER_HEDEF] as const;
/** Bu kayıtların en uzun beklemesi: panel bu kadar sustuysa dönüşünde bekleyen her kayıt yeniden sorulur */
const EN_UZUN_BEKLEME_MS = 3600_000;
/** Bir dönüşte öne alınmış kayıtlar: bir düşüp bir kalkan panele her kalkışında yeniden sorulmaz, kendi beklemeleri sürer */
const oneAlinanlar = new Set<number>();

/**
 * Panel döndü: onun yanıt verememesi yüzünden bekleyen kayıtların sonraki denemesi `an`a çekilir. Panelin kendi cevabıyla
 * bekleyenler (kalıcı ret, başka şube, para birimi, hız sınırının `Retry-After`'ı, eski panelin tanımadığı uç) bunlardan
 * değildir. Dönen: öne alınan kayıt var mı
 */
function panelBekleyenleriniOneAl(an: number, sessiz: number): boolean {
  const O = schema.outbox;
  const rows = db
    .select({ id: O.id, nextAttemptAt: O.nextAttemptAt, lastError: O.lastError })
    .from(O)
    .where(and(inArray(O.target, [...PANELIN_OBUR_HEDEFLERI]), isNull(O.sentAt), isNotNull(O.lastError), isNull(O.response)))
    .all()
    .filter((r) => panelYanitsizMetni(r.lastError) && (sessiz >= EN_UZUN_BEKLEME_MS || !oneAlinanlar.has(r.id)));
  for (const r of rows) {
    oneAlinanlar.add(r.id);
    db.update(O).set({ nextAttemptAt: Math.min(r.nextAttemptAt, an) }).where(eq(O.id, r.id)).run();
  }
  return rows.length > 0;
}

/** Panele gidecek, vakti gelmiş kayıt var mı */
const panelIsiVar = () =>
  !!db
    .select({ id: schema.outbox.id })
    .from(schema.outbox)
    .where(and(inArray(schema.outbox.target, ['lafmaliyet', ...PANELIN_OBUR_HEDEFLERI]), isNull(schema.outbox.sentAt), lte(schema.outbox.nextAttemptAt, Date.now())))
    .limit(1)
    .get();

/** Bekleyenleri bir kez gönderir (bütçe: en sık 5 dakikada bir; sürmekte olan eşitleme varsa onu bekler) */
export function catchUp(now = Date.now(), kapsam: Kapsam = 'hepsi'): Promise<CatchUpResult> {
  // Süren eşitleme yalnız panelinse internetin işleri ondan sonra (site, Uzaktan ve raporlar onda yok)
  if (catching) return suren === 'panel' && kapsam === 'hepsi' ? catching.then(() => catchUp(Date.now())) : catching;
  lastCatchUpAt = now;
  suren = kapsam;
  catching = (async () => {
    const before = pendingCounts(now).total;
    const panele = () => [flushOutbox(), stokKuyrugunuGonder(), stokBelgeKuyrugunuGonder()];
    if (kapsam === 'panel') await Promise.allSettled(panele());
    else {
      releaseBackoff(now);
      await Promise.allSettled([...panele(), flushSiteOutbox(), cloudEnabled() ? pushSnapshot({ heartbeat: true }) : Promise.resolve(), cloudEnabled() ? reportTick() : Promise.resolve(), onlineOrdersTick()]);
    }
    const after = pendingCounts().total;
    if (before > 0 && after === 0) lastSent = { at: Date.now(), count: before };
    if (before || after) console.log(`[${kapsam === 'panel' ? 'panel' : 'internet'}] bekleyenler gönderildi: ${before - after}/${before}${after ? ` · ${after} hâlâ bekliyor` : ''}`);
    bus.publish({ topic: 'sync', kind: 'internet' });
    return { before, after };
  })().finally(() => {
    catching = null;
  });
  return catching;
}

/** Eşitlemeyi kurar: hemen, son eşitlemenin üstünden 5 dakika geçmediyse o dolunca */
function kur(kapsam: Kapsam) {
  if (pendingTimer) {
    if (kapsam === 'hepsi') siradaki = 'hepsi';
    return;
  }
  siradaki = kapsam;
  const wait = Math.max(0, lastCatchUpAt + CATCH_UP_MIN_GAP_MS - Date.now());
  pendingTimer = setTimeout(() => {
    pendingTimer = null;
    // Öne alınan kayıtlar bu arada dakikalık işle gittiyse pay harcanmaz
    if (siradaki === 'panel' && !panelIsiVar()) return;
    void catchUp(Date.now(), siradaki);
  }, wait);
}

/** İnternet döndü */
function onBack() {
  bus.publish({ topic: 'sync', kind: 'internet' });
  kur('hepsi');
}

/**
 * Asil yönetim panelinden iyi yanıt geldi; `sessiz`: bu bir dönüşse panelin ne kadardır yanıt veremediği, değilse null.
 * Her iyi yanıt günlerin sırasına işlenir (`gunlerePanelIyi`), dönüş bekleyenleri bir kez gönderir
 */
function onPanelIyi(sessiz: number | null) {
  const now = Date.now();
  const an = sessiz === null ? null : Math.max(now, lastCatchUpAt + CATCH_UP_MIN_GAP_MS);
  const gunler = gunlerePanelIyi(now, an, sessiz ?? 0);
  if (an === null) return;
  const oburleri = panelBekleyenleriniOneAl(an, sessiz ?? 0);
  if (gunler || oburleri) kur('panel');
}

/**
 * Yapılandırılmış dış adreslerin hostu ve portu (TCP denemesi için): önce Uzaktan ve lafmaliyet, site en son. Port
 * adresteki (yoksa https 443, http 80): kendi portunda çalışan bir uç da (ör. yerel deneme) doğru denenir
 */
function probeHosts(): { host: string; port: number }[] {
  const out = new Map<string, { host: string; port: number }>();
  for (const url of [env.cloudUrl, env.lafmaliyetUrl, env.laffogatoUrl]) {
    try {
      if (!url) continue;
      const u = new URL(url);
      const port = Number(u.port) || (u.protocol === 'http:' ? 80 : 443);
      out.set(`${u.hostname}:${port}`, { host: u.hostname, port });
    } catch {
      /* adres bozuksa denenmez */
    }
  }
  return [...out.values()];
}

/** Bir hosta (varsayılan 443) TCP bağlantısı kurulabiliyor mu (HTTP isteği yok) */
export function tcpReachable(host: string, port = 443, timeoutMs = 5000): Promise<boolean> {
  return new Promise((ok) => {
    try {
      const sock = connect({ host, port, timeout: timeoutMs });
      const done = (v: boolean) => {
        sock.destroy();
        ok(v);
      };
      sock.once('connect', () => done(true));
      sock.once('timeout', () => done(false));
      sock.once('error', () => done(false));
    } catch {
      ok(false);
    }
  });
}

/** İnternet yokken dakikada bir: bir hosta bağlanılabiliyorsa internet döndü */
export async function probeTick(reach: (host: string, port: number) => Promise<boolean> = tcpReachable) {
  if (internetState().state !== 'yok') return;
  for (const { host, port } of probeHosts()) {
    if (await reach(host, port)) {
      noteReachable();
      return;
    }
  }
}

/** Zamanlayıcı (server/jobs.ts) */
export function startCatchUp(): NodeJS.Timeout[] {
  onInternetBack(onBack);
  panelIyiYanitinda(onPanelIyi);
  return [setInterval(() => void probeTick(), PROBE_MS)];
}

/** Durum alanı ve Genel bakış › Sistem sağlığı */
export function internetStatus(now = Date.now()) {
  const net = internetState();
  const pending = pendingCounts(now);
  const configured = probeHosts().length > 0;
  return {
    configured,
    state: net.state,
    since: net.since,
    lastOkAt: net.lastOkAt,
    lastError: net.state === 'yok' ? net.lastError : null,
    pending,
    sent: lastSent && now - lastSent.at < SENT_NOTICE_MS && pending.total === 0 ? lastSent : null,
  };
}

/** Testler için */
export function resetCatchUp() {
  lastCatchUpAt = 0;
  lastSent = null;
  oneAlinanlar.clear();
  if (pendingTimer) clearTimeout(pendingTimer);
  pendingTimer = null;
}
