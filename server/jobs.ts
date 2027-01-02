import { existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { and, eq } from 'drizzle-orm';
import type { LiveEvent } from '@shared/events';
import { businessDate, istanbulParts } from '@shared/time';
import { db, schema, sqlite, tx, yedegiDenetle } from './db/client';
import { fastPollTick, liveTick, POLL_INTERVAL_MS, reconcileNotifications } from './delivery/live';
import { expirePlatformOrders } from './delivery/service';
import { onStoreDayOpened } from './delivery/store-open';
import { env } from './env';
import { Effects } from './lib/effects';
import { bus } from './lib/events';
import { adresTiki } from './lib/adres-takip';
import { getSettings, getSyncState } from './lib/settings';
import { autoEodExpected, deviceEndOfDay, pavoYokla, recoverDeviceEod, resumePolling } from './okc/service';
import { kablo } from './okc/token-kablo';
import { syncTokenKablo } from './okc/token-kablo-servis';
import { redeemInstallCode } from './sync/kurulum-kodu';
import { teslimYinele } from './sync/acilis-kasa';
import { applyPendingConnections, connectionsTick, PULL_MS } from './sync/baglanti-dagitim';
import { applyPendingProfil } from './sync/panel-profil';
import { onPanelMenuDayClosed, onPanelMenuDayOpened, resetPanelMenu } from './sync/panel-menu';
import { closeDay } from './services/days';
import { warmProductThumbs } from './services/media';
import { getOpenDay, isEmptyOrder } from './services/orders';
import { afterDayClosed, bekleyenGunHaberi, flushOutbox } from './sync/lafmaliyet';
import { stokBelgeKuyrugunuGonder, stokBelgeTetik, stokBelgeTuru, stokOzetiGunSonu } from './sync/stok-belgesi';
import { stokKuyrugunuGonder } from './sync/stok-girisi';
import { ikizOtoOncesi, ikizOtoTiki } from './sync/menu-ikiz';
import { modposTick } from './sync/modpos';
import { siteLinked } from './sync/laffogato-link';
import { onlineOrdersTick, siteMenuMarker } from './sync/laffogato-orders';
import { flushSiteOutbox } from './sync/site-outbox';
import { runMenuSync } from './sync/menu-sync';
import { type PriceTiming, priceInstant } from './sync/laffogato-menu';
import { startCloudSync } from './sync/cloud';
import { startMerkez } from './sync/merkez';
import { startKomutSinyali } from './sync/komut-sinyali';
import { startStokSinyali } from './sync/stok-sinyali';
import { donusTiki } from './sync/surum-donusu';
import { startPlatformKeys } from './sync/platform-anahtar';
import { afterDeviceEod, anlikBildirim, closingNoticeTick, startNotices } from './sync/bildirim';
import { afterDailyBackup, underBekci } from './sync/yedek';
import { requestUpdateAfterDayClose } from './lib/surum';
import { startCatchUp } from './sync/catch-up';
import { posEnv } from '@shared/pos-env';
import { YEDEK_DOSYA_ONEKI } from '@shared/eski-adlar';

/**
 * Menü yoklaması 15 dakikada bir (ETag). Herkese açık menü CDN'den gelir ama CDN'deki kopya eskiyince istek sitenin
 * veritabanını okur ve Neon 5 dakika boşta kalınca uyuduğu için her yoklama bir uyanmadır; 15 dk ve gece hiç
 * (docs/03-ENTEGRASYON.md §2.1). Senkron bütçesi: imzalı uçlara 5 dakikadan sık otomatik istek yok (AGENTS.md kural 6).
 */
export const MENU_SYNC_INTERVAL_MS = 15 * 60_000;
/** AsilPOS'un siteye kendi Satışta yazımından sonra eşitleme gecikmesi: art arda yazımlar tek eşitlemede toplanır */
const AFTER_WRITE_SYNC_MS = 5_000;
/**
 * Sitenin menü işaretiyle tetiklenen ETag'siz eşitlemeler arası en az süre (imzalı panel okuması da yapar): art arda
 * düzenlemeler (lafmaliyet'ten 30 ürünün fiyatı) sonda tek eşitlemede toplanır. docs/03-ENTEGRASYON.md §2.1
 */
export const MARKER_SYNC_MIN_MS = 60_000;
/** AsilPOS'un kendi yazımından sonraki eşitleme, bu kadar yeni bir eşitleme varsa atlanır (sinyal onu zaten izler) */
const RECENT_SYNC_MS = 20_000;
/**
 * CDN'deki herkese açık liste bayatsa (s-maxage=60 + swr=60) bir kez ETag'siz yeniden eşitleme: sitede yeniden açılan
 * ya da yeni açılan ürün listede henüz yokken (emniyet ağı; işarete bağlı adres CDN'i zaten atlar)
 */
export const CDN_REFRESH_MS = 2 * 60_000;
/**
 * Şube fiyatı (laffogato #301, docs/03-ENTEGRASYON.md §2.1): sitenin söylediği bir sonraki fiyat anından bu kadar sonra
 * tek bir ETag'siz eşitleme (iki saat arasındaki küçük kayma için pay). O an gelince site hiçbir şey yazmaz, işaret oynamaz
 */
export const PRICE_SYNC_DELAY_MS = 5_000;
/**
 * Bundan uzak fiyat anı zamanlayıcıya kurulmaz (site 90 güne kadar ileri yazar; `setTimeout` 24,8 günden uzunu hemen
 * çalıştırır): gün açıkken her yoklama yeniden bakar, an yaklaşınca kurulur
 */
export const PRICE_SYNC_HORIZON_MS = 24 * 3600_000;

const timers: NodeJS.Timeout[] = [];
/**
 * Bekleyen tek menü eşitlemesi: yeni istek en erken olanla birleşir (zorunluluk ve gece izni toplanır). `marker`: sitenin
 * değişen menü işareti; eşitleme herkese açık menüyü işarete bağlı adresle okur (en yeni işaret geçerli)
 */
let pendingSync: { at: number; force: boolean; anyTime: boolean; marker: string | null; timer: NodeJS.Timeout } | null = null;
let lastSyncAt = 0;
/** Son zorunlu (ETag'siz) zamanlanmış eşitleme: işaret ve fiyat anı eşitlemeleri arası en az `MARKER_SYNC_MIN_MS` */
let lastMarkerSyncAt = 0;
/** Gece (açık gün yokken) menü işareti değişti: gün açılınca bir kez ETag'siz eşitlenir (son işaretin adresiyle) */
let menuDirty = false;
let menuDirtyMarker: string | null = null;
/**
 * Herkese açık menünün işarete bağlı adresle son okunduğu işaret: aynı işaret için ikinci istek yok (sinyal onu yalnız
 * değişince bildirir; bu da ikinci bir bildirimi boşa çıkarır). Yalnız okuma başarılıysa yazılır
 */
let lastFreshMarker: string | null = null;
/**
 * CDN bayatlığı için yeniden eşitlemenin kurulduğu durum (eksik kalemlerin kimlikleri): aynı durum yine bayatsa 15
 * dakikalık yoklama bekler (döngü yok); başka kalemler (sitede yeni açılan ürün) için bir kez daha kurulur
 */
let cdnRetriedFor: string | null = null;
/**
 * Bu süreçte ETag'siz bir eşitleme yapıldı. Menü işareti ve fiyat anı bellekte ya da son okumada: kasa kapalıyken
 * (gece, güncelleme) yazılan şube fiyatını herkese açık menü göstermez (304, Tuzla'nın listesi değişmez), işaretin ilk
 * okuması da onu taban alır. Süreç başına bir kez (ilk yoklama ya da gün açılışı) ETag'siz: bir imzalı okuma
 */
let processSynced = false;

/** Testler için: zamanlayıcının menü belleğini sıfırlar */
export function resetMenuScheduler() {
  if (pendingSync) clearTimeout(pendingSync.timer);
  pendingSync = null;
  lastSyncAt = 0;
  lastMarkerSyncAt = 0;
  menuDirty = false;
  menuDirtyMarker = null;
  lastFreshMarker = null;
  cdnRetriedFor = null;
  processSynced = false;
}

/** Testler için: bekleyen eşitleme (an, ETag'siz mi, işarete bağlı adresin işareti) */
export const pendingMenuSync = () => (pendingSync ? { at: pendingSync.at, force: pendingSync.force, marker: pendingSync.marker } : null);
export const menuSyncDirty = () => menuDirty;

function scheduleMenuSync(at: number, force: boolean, anyTime: boolean, marker: string | null = null) {
  if (pendingSync) {
    if (pendingSync.at <= at) {
      pendingSync.force ||= force;
      pendingSync.anyTime ||= anyTime;
      pendingSync.marker = marker ?? pendingSync.marker;
      return;
    }
    clearTimeout(pendingSync.timer);
    force ||= pendingSync.force;
    anyTime ||= pendingSync.anyTime;
    marker ??= pendingSync.marker;
  }
  const timer = setTimeout(() => void runScheduledSync(), Math.max(0, at - Date.now()));
  pendingSync = { at, force, anyTime, marker, timer };
}

/** Bekleyen eşitlemeyi çalıştırır (zamanlayıcı ya da test) */
export async function runScheduledSync() {
  const job = pendingSync;
  if (!job) return;
  clearTimeout(job.timer);
  pendingSync = null;
  const now = Date.now();
  // Gün bu arada kapandı: işaret eşitlemesi gün açılışına kalır
  if (!job.anyTime && !getOpenDay(db)) {
    if (job.force) menuDirty = true;
    if (job.marker) menuDirtyMarker = job.marker;
    return;
  }
  lastSyncAt = now;
  if (job.force) lastMarkerSyncAt = now;
  await menuTick({ anyTime: job.anyTime, force: job.force, marker: job.marker });
}

/**
 * Otomatik menü eşitlemesi. Site bağlantısı yoksa (LAFFOGATO_URL) siteye hiçbir istek gitmez: ne menü ne görsel.
 * Açık iş günü yokken (gece) atlanır, gün açılınca bir kez çeker. `anyTime`: AsilPOS'un siteye kendi Tükendi / Satışa
 * aç yazımından hemen sonra; site o an zaten uyanık, gece de çalışır. `marker`: sitenin değişen menü işareti; herkese
 * açık menü işarete bağlı adresle, ETag'siz okunur (aynı işaret için bir kez; AGENTS.md kural 6)
 */
export async function menuTick(opts: { anyTime?: boolean; force?: boolean; marker?: string | null } = {}) {
  if (!siteLinked() || !getSettings().menuAutoSync) return;
  if (!opts.anyTime && !getOpenDay(db)) return;
  const marker = opts.marker && opts.marker !== lastFreshMarker ? opts.marker : null;
  // Şubenin fiyat anı son imzalı okumadan sonra geçti (gece, zamanlayıcı kaçtı ya da o eşitleme başaramadı): ETag'siz,
  // yoksa herkese açık menü 304 döner ve imzalı okuma yapılmazdı. En sık yoklama aralığında (15 dk), bütçe içinde
  // Süreç yeni başladı: kapalıyken yazılan şube fiyatı için bir kez ETag'siz (`processSynced`)
  const force = !!marker || opts.force || !processSynced || priceInstant(menuState(), Date.now()).due;
  try {
    // force: ETag'e bakılmaz (CDN'deki liste henüz eskiyse 304 dönerdi); fiyat ve Satışta imzalı panelden tazedir.
    // İşaret: CDN'in eski kopyası da atlanır, sitede yeni açılan ürün bu eşitlemede oluşur
    const r = await runMenuSync({ apply: true, force, fresh: marker });
    if (force) processSynced = true;
    if (marker) lastFreshMarker = marker;
    if (r.status === 'uygulandi') console.log(`[senkron] site menüsü uygulandı: ${r.preview?.changes.length ?? 0} değişiklik`);
    // CDN'deki liste bayat (sitede yeniden ya da yeni açılan ürün listede yok): aynı kalemler için bir kez, CDN
    // yenilenince ETag'siz
    const staleKey = r.cdnStale ? (r.staleIds ?? []).join(',') : null;
    if (staleKey !== null && staleKey !== cdnRetriedFor) {
      cdnRetriedFor = staleKey;
      scheduleMenuSync(Date.now() + CDN_REFRESH_MS, true, false);
    } else if (r.status === 'uygulandi' && staleKey === null) cdnRetriedFor = null;
  } catch (e) {
    console.warn('[senkron] site menüsü alınamadı:', e instanceof Error ? e.message : e);
  }
  schedulePriceSync();
  // Yeni ya da değişen ürün görsellerinin küçük kopyası (kart için); eksik yoksa istek gitmez
  const fetched = await warmProductThumbs().catch(() => 0);
  if (fetched) console.log(`[görsel] ${fetched} ürün görseli indirildi`);
}

const menuState = () => getSyncState<PriceTiming>('laffogato.menu');

/**
 * Şubenin bir sonraki fiyat anına tek bir ETag'siz eşitleme (gün açıkken; an + `PRICE_SYNC_DELAY_MS`). Her eşitlemeden
 * sonra yeniden bakılır: o anın eşitlemesi yeni anı (ya da hiçbirini) okur, aynı an ikinci kez kurulmaz. Bekleyen daha
 * erken bir eşitleme varsa ona katılmaz (onu ETag'siz yapmaz); o eşitlemeden sonra kurulur. Gün kapalıyken kurulmaz:
 * an geçtiyse gün açılınca `menuTick` ETag'siz eşitler; kurulan eşitleme günün kapanmasına denk gelirse açılışa kalır.
 * Site alanı göndermiyorsa (şube fiyatı öncesi) hiçbir şey kurulmaz. AGENTS.md kural 6: fiyat anı başına en çok bir
 * imzalı okuma, zorunlu eşitlemeler arası en az 60 sn (`MARKER_SYNC_MIN_MS`; yakın anlar tek okumada toplanır)
 */
export function schedulePriceSync(now = Date.now()) {
  if (!siteLinked() || !getSettings().menuAutoSync || !getOpenDay(db)) return;
  const { at } = priceInstant(menuState(), now);
  if (at === null || at - now > PRICE_SYNC_HORIZON_MS) return;
  // Zorunlu eşitlemeler arası en az 60 sn (işaret eşitlemesiyle aynı taban): yakın fiyat anları tek okumada toplanır
  const when = Math.max(at + PRICE_SYNC_DELAY_MS, lastMarkerSyncAt + MARKER_SYNC_MIN_MS);
  if (pendingSync && pendingSync.at <= when) return;
  scheduleMenuSync(when, true, false);
}

const GUNLUK_YEDEK_RE = new RegExp(`^${YEDEK_DOSYA_ONEKI}\\d{4}-\\d{2}-\\d{2}\\.db$`);

/** Günlük SQLite yedeği: data/backups/<önek>YYYY-MM-DD.db (önek kurulu kasalardaki adla, shared/eski-adlar.ts), son N gün tutulur. */
export async function backupNow(): Promise<string> {
  const dir = resolve(env.dataDir, 'backups');
  mkdirSync(dir, { recursive: true });
  const file = resolve(dir, `${YEDEK_DOSYA_ONEKI}${businessDate(Date.now())}.db`);
  await sqlite.backup(file);
  const keep = getSettings().backupKeep;
  const files = readdirSync(dir).filter((f) => GUNLUK_YEDEK_RE.test(f)).sort();
  for (const f of files.slice(0, Math.max(0, files.length - keep))) rmSync(resolve(dir, f));
  return file;
}

/**
 * Adlı tek seferlik yedek (denemeyi bitirmeden önce: `<önek>deneme-oncesi-<an>.db`). Günlük yedeklerin döngüsüne
 * girmez, silinmez. Dosya yazılamazsa hata fırlatır: çağıran silme işine geçmez
 */
export async function backupNamed(label: string): Promise<string> {
  const file = adliYedekYolu(label);
  await sqlite.backup(file);
  return file;
}

function adliYedekYolu(label: string): string {
  const dir = resolve(env.dataDir, 'backups');
  mkdirSync(dir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
  return resolve(dir, `${YEDEK_DOSYA_ONEKI}${label}-${stamp}.db`);
}

let yedekSirasi: Promise<unknown> = Promise.resolve();

/**
 * Adlı yedek, açılıp denetlenmiş (`yedegiDenetle`): mağazanın sayımlarını düzelterek satış silen işler bununla başlar.
 * Denetimden geçmeyen dosya silinir ve hata fırlatılır. Yedekler sırayla alınır, var olan dosyanın üstüne yazılmaz: aynı
 * saniyedeki ikinci istek ilkinin yedeğini bozamaz
 */
export function dogrulanmisYedek(label: string): Promise<string> {
  const is = yedekSirasi.then(async () => {
    const yol = adliYedekYolu(label);
    let file = yol;
    for (let n = 2; existsSync(file); n++) file = yol.replace(/\.db$/, `-${n}.db`);
    try {
      await sqlite.backup(file);
      yedegiDenetle(file);
    } catch (e) {
      rmSync(file, { force: true });
      throw e;
    }
    return file;
  });
  yedekSirasi = is.catch(() => {});
  return is;
}

/** İşi başka istek yapmışsa alınan yedek kullanılmamıştır: işten sonraki hâli taşır, "öncesi" adıyla kalmaz */
export const yedegiBirak = (file: string) => rmSync(file, { force: true });

/** Günlük bakımın en son yapıldığı iş günü (yedekten sonra, günde bir) */
let maintainedOn: string | null = null;

/**
 * Günlük veritabanı bakımı: WAL ana dosyaya yazılıp -wal sıfırlanır (TRUNCATE; beş dakikalık PASSIVE denetim noktası
 * dosyayı küçültmez) ve SQLite sorgu istatistiklerini tazeler (`optimize`, yalnız gerekeni)
 */
function dailyMaintenance(day: string) {
  if (maintainedOn === day) return;
  maintainedOn = day;
  try {
    sqlite.pragma('wal_checkpoint(TRUNCATE)');
    sqlite.pragma('optimize');
  } catch (e) {
    console.warn('[bakım] veritabanı bakımı yapılamadı:', e instanceof Error ? e.message : e);
  }
}

async function backupTick() {
  const day = businessDate(Date.now());
  const file = resolve(env.dataDir, 'backups', `${YEDEK_DOSYA_ONEKI}${day}.db`);
  if (!existsSync(file)) {
    try {
      await backupNow();
    } catch (e) {
      console.warn('[yedek] alınamadı:', e instanceof Error ? e.message : e);
    }
    dailyMaintenance(day);
  }
  // Günün yedeği şifrelenip buluta (Uzaktan kuruluysa; gidemezse yarım saatte bir yeniden). Anahtar bugünkü yüklemeden
  // sonra değiştiyse (gün sonunda uygulanan yeni değer) veritabanının şimdiki hâli yeni anahtarla hemen gider
  if (existsSync(file)) afterDailyBackup(file, day, Date.now(), () => backupNamed('anahtar-degisimi'));
}

let lastAutoWarn = 0;

/**
 * Otomatik gün sonu: ayarlanan saatte açık POS adisyonu yoksa günü sayımsız kapatır (föy sonra girilir). `now`
 * testler için (zamanlayıcı şimdiki anla çağırır)
 */
export function autoDayEndTick(now = Date.now()) {
  const s = getSettings();
  if (!s.autoDayEnd) return;
  const p = istanbulParts(now);
  // Saat yarımlı olabilir (22.5 = 22:30): o dakikadan sonraki 15 dakikada
  const hour = Math.floor(s.autoDayEndHour);
  const minute = Math.round((s.autoDayEndHour - hour) * 60);
  if (p.hour !== hour || p.minute < minute || p.minute > minute + 15) return;
  const day = getOpenDay(db);
  // Yeni açılmış (ya da gün sonundan sonra yeniden açılmış) gün hemen kapatılmaz
  if (!day || now - Math.max(day.openedAt, day.reopenedAt ?? 0) < 3 * 3600_000) return;
  // Boş adisyonlar (satış sonrası açılan yeni tezgâh gibi) engel değil: gün sonu onları kapatır
  const open = db
    .select({ id: schema.orders.id })
    .from(schema.orders)
    .where(and(eq(schema.orders.dayId, day.id), eq(schema.orders.status, 'acik'), eq(schema.orders.source, 'pos')))
    .all()
    .filter((o) => !isEmptyOrder(db, o.id));
  const fx = new Effects();
  if (open.length) {
    if (now - lastAutoWarn > 30 * 60_000) {
      lastAutoWarn = now;
      fx.audit(db, { action: 'day.auto_skip', severity: 'uyari', message: `Otomatik gün sonu alınamadı: ${open.length} açık adisyon var` });
      fx.flush();
    }
    return;
  }
  const closed = tx((t) => closeDay(t, null, fx, { countedCash: null, note: 'Otomatik gün sonu' }));
  fx.flush();
  // Atmaz (gövde kurulamazsa denetim kaydı ve patrona bildirim): Pavo'nun gün sonu aşağıda her durumda başlar
  afterDayClosed(closed.id, { eodExpected: autoEodExpected(closed.id) });
  // Pavo: cihazda banka gün sonu; beklenmez, cihaz yanıt vermese de gün kapalı kalır (docs/04-YAZARKASA.md §8.5).
  // Alınamaz ya da belirsiz kalırsa kasadan alınan gün sonundaki gibi patronun telefonuna (routes/cash.ts); otomatik
  // gün sonunda bildirim hiç gitmiyordu (inceleme, 23 Kas 2026)
  // Kasadan alınan gün sonundaki gibi banka gün sonundan sonra bekleyen güncelleme hemen kurulur (KAPANIŞTA-GÜNCELLE)
  void deviceEndOfDay(closed.id, null)
    .then(afterDeviceEod)
    .catch((e) => console.warn('[pavo] gün sonu', e instanceof Error ? e.message : e))
    .finally(() => requestUpdateAfterDayClose(underBekci()));
}

/** AsilPOS'un siteye Satışta yazımından birkaç saniye sonra bir menü eşitlemesi (site o an uyanık; gece de) */
export function menuSyncSoon(delayMs = AFTER_WRITE_SYNC_MS, opts: { force?: boolean } = {}) {
  scheduleMenuSync(Date.now() + delayMs, !!opts.force, true);
}

/**
 * AsilPOS siteye Satışta yazdı: 5 sn sonra bir eşitleme. Bekleyen bir eşitleme varsa ya da son 20 sn'de eşitlendiyse
 * atlanır (işaret eşitlemesi onu kapsar)
 */
export function onSiteMenuWritten(now = Date.now()) {
  if (pendingSync || now - lastSyncAt < RECENT_SYNC_MS) return;
  menuSyncSoon();
}

/**
 * Sitenin menü işareti değişti (fiyat, Satışta ya da yeni ürün sitede veya lafmaliyet panelinde): gün açıkken 1 sn sonra
 * ETag'siz ve işarete bağlı adresle (`marker`: CDN'in eski kopyası atlanır, yeni ürün bu eşitlemede gelir), işaret
 * eşitlemeleri arası en az 60 sn (art arda değişiklik sonda tek eşitleme, en yeni işaretle). Aynı işaret ikinci kez
 * eşitleme kurmaz. Gece eşitleme yok: gün açılınca bir kez (`menuDirty`). Site her yayında (deploy) işaretleri yeniler;
 * bu da gece istek doğurmaz.
 */
export function onSiteMenuChanged(now = Date.now(), marker: string | null = null) {
  if (!getOpenDay(db)) {
    menuDirty = true;
    if (marker) menuDirtyMarker = marker;
    return;
  }
  if (marker && marker === lastFreshMarker && !pendingSync) return;
  scheduleMenuSync(Math.max(now + 1_000, lastMarkerSyncAt + MARKER_SYNC_MIN_MS), true, false, marker);
}

/** Gün açıldı: gece atlanan yoklama bir kez; gece menü işareti değiştiyse ETag'siz, son işaretin adresiyle */
export function onMenuDayOpened() {
  const force = menuDirty;
  const marker = menuDirty ? menuDirtyMarker : null;
  menuDirty = false;
  menuDirtyMarker = null;
  return menuTick({ force, marker });
}

/** Paket platformları: kabul süresi geçen bekleyen sipariş platformda iptal olmuştur */
function platformTick() {
  try {
    const fx = new Effects();
    tx((t) => expirePlatformOrders(t, fx));
    fx.flush();
  } catch (e) {
    console.error('[platform] süre denetimi', e);
  }
}

export function startJobs() {
  if (posEnv(process.env, 'NO_JOBS') === '1') return;
  timers.push(setTimeout(() => void menuTick(), 8_000));
  timers.push(setInterval(() => void menuTick(), MENU_SYNC_INTERVAL_MS));
  // Online siparişler: 20 sn'de bir sürüm sinyali (site veritabanına dokunmaz); sinyal yoksa en sık 5 dk'da bir çekme
  timers.push(setTimeout(onlineOrdersTick, 12_000));
  timers.push(setInterval(onlineOrdersTick, 20_000));
  timers.push(setInterval(() => void flushOutbox(), 60_000));
  // Kasadan mal girişi kuyruğu (ST1-4k): yalnız vakti gelmiş bekleyen giriş varsa panele gider
  timers.push(setInterval(() => void stokKuyrugunuGonder(), 60_000));
  // Mağaza stok belgeleri (KP-16b): yalnız vakti gelmiş bildirimler ve vakti gelmiş yeniden deneme (2 dk, 10 dk,
  // Retry-After); yeni liste çekimi bağlantı sorusundan ya da kısa stok sorusundan doğar. Kafe kasasında hiçbir şey yapmaz
  timers.push(
    setInterval(() => {
      void stokBelgeKuyrugunuGonder();
      void stokBelgeTuru({ neden: 'zamanlayici' });
    }, 60_000),
  );
  // ModPOS dönemi lafmaliyet'ten: iş günü başına bir kez (05:00'ten ya da açılıştan sonraki ilk tur); bağlantı yoksa istek yok
  timers.push(setTimeout(() => void modposTick(), 25_000));
  timers.push(setInterval(() => void modposTick(), 60_000));
  // Siteye bildirilemeyen Satışta yazımları (porsiyon sayacı): dakikada bir, bekleme süresi dolanlar
  timers.push(setInterval(() => void flushSiteOutbox(), 60_000));
  // Zamanlayıcıda yakalanmayan hata süreci düşürür (kasa kapanır): kapanış hatası günlüğe, sonraki tur yine dener
  timers.push(
    setInterval(() => {
      try {
        autoDayEndTick();
      } catch (e) {
        console.error('[gün sonu] otomatik gün sonu', e);
      }
    }, 60_000),
  );
  timers.push(setInterval(platformTick, 30_000));
  // Canlı platform bağlantısı: yoklama (Trendyol Go) ve bekleyen aşama bildirimleri; anahtar yokken hiç istek yok
  timers.push(setTimeout(() => void liveTick(), 15_000));
  // Olağan tur 20 sn'de bir (20, 40, …); aradaki 10. saniyede ara tur yalnız sık yoklanan platformu (Trendyol Go) sorar
  let araTur = false;
  timers.push(
    setInterval(() => {
      araTur = !araTur;
      void (araTur ? fastPollTick() : liveTick());
    }, POLL_INTERVAL_MS / 2),
  );
  timers.push(setTimeout(backupTick, 30_000));
  // Yeniden başlatmadan önce yazarkasaya gönderilmiş, sonucu beklenen sepetler sorgulanmaya devam eder
  resumePolling();
  // Şube kurulumu (ladmin'in şubeye özel kurucusu): kod ladmin'e verilir, şube ve bağlantılar gelir; kod durdukça
  // (internet yoksa) 5 dakikada bir yeniden
  const kurulum = () => void redeemInstallCode().catch((e) => console.error('[kurulum] şube kodu', e));
  timers.push(setTimeout(kurulum, 3_000));
  timers.push(setInterval(kurulum, 5 * 60_000));
  // Kasa açılışı: ilk personelin teslim onayı panele gidemediyse açılışta bir kez (kayıt yoksa istek yok)
  timers.push(setTimeout(() => void teslimYinele().catch(() => null), 20_000));
  // Uzaktan ve site bağlantısı ladmin'den: değişen anahtar bekletilir, gün kapanınca yazılır (baglanti-dagitim.ts)
  timers.push(setTimeout(() => void connectionsTick(), 45_000));
  timers.push(setInterval(() => void connectionsTick(), PULL_MS));
  // Token kablolu (Windows kasa): köprü açılır, kablo takılınca cihaz kendiliğinden tanınır
  try {
    syncTokenKablo();
  } catch (e) {
    console.error('[token-kablo] başlatılamadı', e);
  }
  // Pavo gün sonu sürerken süreç kapandıysa sonuç belirsizdir: alarm, yeniden denemeden önce doğrulama
  try {
    recoverDeviceEod();
  } catch (e) {
    console.error('[pavo] gün sonu kaydı', e);
  }
  // Gün açıkken başlayan sunucu: Pavo adresinde mi (tek yoklama; değilse kasa cihazı ağda arar)
  timers.push(setTimeout(() => void pavoYokla(), 5_000));
  // AsilPOS Uzaktan (Vercel): tanımlıysa canlı özet
  timers.push(...startCloudSync());
  timers.push(...startMerkez());
  // Hızlı komut sorusu (K1): Uzaktan'dan gelen komut nabzı beklemesin (sync/komut-sinyali.ts)
  timers.push(...startKomutSinyali());
  // Kısa stok sorusu: biten sayım ve onaylı belge mağaza kasasına birkaç saniyede iner (kafe kasasında istek yok)
  timers.push(...startStokSinyali());
  // Platform anahtarları buluttan: açılışta ve 10 dakikada bir (Uzaktan'ın Vercel ortamı, Redis'e dokunmaz)
  timers.push(...startPlatformKeys());
  // İnternet dönünce bekleyen bildirimler ve uzun kesinti haberi
  startNotices();
  // Kapanış saatine 30 dakika kala gün açıksa patronun telefonuna (Ayarlar'da kapanış saati ve Uzaktan yoksa istek yok)
  timers.push(setInterval(() => void closingNoticeTick().catch((e) => console.error('[bildirim] kapanış', e)), 60_000));
  // Kasa bilgisayarının ağ adresi değişti mi (lib/adres-takip.ts): açılışta ve dakikada bir; ağa istek yalnız haber varken
  void adresTiki({ gonder: anlikBildirim }).catch((e) => console.error('[ağ] adres denetimi', e));
  timers.push(setInterval(() => void adresTiki({ gonder: anlikBildirim }).catch((e) => console.error('[ağ] adres denetimi', e)), 60_000));
  // Gün sonu uzun süredir panele gidemiyorsa patronun telefonuna (gündüz, kesinti başına en çok iki kez; istek yalnız haber varken)
  timers.push(setInterval(() => void bekleyenGunHaberi().catch((e) => console.error('[bildirim] bekleyen gün sonu', e)), 60_000));
  // İnternet dönüşü: bekleyenler beklemeden bir kez gider; internet yokken dakikada bir TCP denemesi (HTTP yok)
  timers.push(...startCatchUp());
  // WAL'deki işlemler beş dakikada bir ana dosyaya yazılır: veritabanı dosyasını kopyalayan son satışları da alır
  timers.push(
    setInterval(() => {
      try {
        sqlite.pragma('wal_checkpoint(PASSIVE)');
      } catch {
        /* veritabanı meşgulse bir sonraki turda */
      }
    }, 5 * 60_000),
  );
  timers.push(setInterval(backupTick, 60 * 60_000));
  // Yerel ikizlerin kendiliğinden uygulanması (İKİZ-OTO): kasa açılınca (gün açılmadan önce) ve dakikada bir; yalnız sahibin
  // onayı varken ve gün kapalıyken iş yapar (yerel veritabanı, ağ isteği yok)
  const ikizOto = () => void ikizOtoTiki().catch((e) => console.error('[ikiz] kendiliğinden uygulama', e instanceof Error ? e.message : e));
  timers.push(setTimeout(ikizOto, 20_000));
  timers.push(setInterval(ikizOto, 60_000));
  // Önceki sürüme dönüş (GERİ1): güncelleyicinin yapmadığı dönüş hemen kayda, Merkez onayını 30 dakikada almayan bekleme
  // bırakılır (internet yokken de). Yerel dosya ve veritabanı okuması; ağ isteği yok
  timers.push(
    setInterval(() => {
      try {
        donusTiki();
      } catch (e) {
        console.error('[güncelleme] önceki sürüme dönüş', e);
      }
    }, 60_000),
  );
  bus.on('event', onJobEvent);
}

/**
 * Zamanlayıcının olay dinleyicisi (testler de bunu bağlar). Porsiyon sayacıyla değişen Satışta bilgisi siteye de
 * gider: biten ürün tükenir, hazırlanmadan iptal edilen kalemle porsiyonu geri dönen ürün yeniden satışa açılır.
 * Adisyon işlemi yazımı giden kutusuna koydu (server/sync/site-outbox.ts); burada hemen gönderilir.
 */
export function onJobEvent(e: LiveEvent) {
  // Gün kapandı: ladmin'den gelen bekleyen bağlantı (anahtar değişimi) şimdi yazılır
  if (e.topic === 'cash' && e.kind === 'day.closed') {
    try {
      applyPendingConnections();
    } catch (err) {
      console.error('[bağlantı] bekleyen yazılamadı', err);
    }
    // Gün açıkken panelden gelen şube profili (server/sync/panel-profil.ts)
    try {
      applyPendingProfil();
    } catch (err) {
      console.error('[profil] bekleyen uygulanamadı', err);
    }
    // Asil yönetim panelinin istediği menü kipi (geçiş dönemi) yalnız gün kapalıyken, yedekten sonra uygulanır; SONRA
    // panel `panel` istiyorsa ve engel yoksa kasa kendisi geçer (GEÇ-OTO; kip `site` iken hiçbir şey yapmaz, hata atmaz)
    // Yerel ikizlerin kendiliğinden uygulanması (İKİZ-OTO) panel menü işinden SONRA: ikisi aynı anda ürün yazmasın. Onay
    // yoksa hiçbir şey yapmaz; Marina kasası gün sonundan birkaç dakika sonra kapatıldığı için an burada yakalanır
    const panel = onPanelMenuDayClosed().catch((err) => console.error('[panel menü] gün kapanışı', err instanceof Error ? err.message : err));
    // Dakikalık tur da panel işinin bitmesini bekler
    ikizOtoOncesi(panel);
    void panel.finally(() => void ikizOtoTiki().catch((err) => console.error('[ikiz] kendiliğinden uygulama', err instanceof Error ? err.message : err)));
  }
  if (e.topic === 'sync' && e.kind === 'availability.push') void flushSiteOutbox();
  // AsilPOS siteye Satışta yazdı: site o an uyanık, menü de eşitlenir (sonraki yoklama 15 dk sonra)
  if (e.topic === 'sync' && e.kind === 'site.menu.written') onSiteMenuWritten();
  // Sitenin menü işareti değişti (fiyat, Satışta ya da yeni ürün sitede veya lafmaliyet panelinde): gün açıkken ETag'siz
  // ve işarete bağlı adresle, en sık 60 sn'de bir; gece gün açılışına kalır
  if (e.topic === 'sync' && e.kind === 'site.menu.changed') onSiteMenuChanged(Date.now(), siteMenuMarker());
  // Menü eşitlendi (elle "Siteyle eşitle" de): şubenin bir sonraki fiyat anına eşitleme kurulur
  if (e.topic === 'sync' && e.kind === 'menu.synced') schedulePriceSync();
  // Gün açıldı: gece atlanan menü yoklaması bir kez
  if (e.topic === 'cash' && (e.kind === 'day.opened' || e.kind === 'day.reopened')) void onMenuDayOpened();
  // Gün açıldı: Asil yönetim panelinin menüsü bir kez (kip `site` iken ya da panel bağlı değilken istek gitmez; hata atmaz)
  if (e.topic === 'cash' && (e.kind === 'day.opened' || e.kind === 'day.reopened')) void onPanelMenuDayOpened();
  // Gün açıldı: Pavo adresinde mi (tek yoklama; modem gece yeni adres verdiyse ilk satıştan önce bulunur)
  if (e.topic === 'cash' && (e.kind === 'day.opened' || e.kind === 'day.reopened')) void pavoYokla();
  // Gün açıldı: ürünü kasada olmayan stok belgesi bekliyorsa liste bir kez (KP-16b; kafe kasasında ve bekleyen yokken istek yok)
  if (e.topic === 'cash' && e.kind === 'day.opened') stokBelgeTetik('gun');
  // Gün kapandı: mağaza kasasının stok özeti (KP-24) kuyruğa ve panele; deneme bitti: "Denemeyi bitir"in aynı işlemde
  // yazdığı `deneme_bitti` özeti gider (kafe kasasında, stok kapalıyken ve panel bağlı değilken kayıt da istek de yok)
  if (e.topic === 'cash' && e.kind === 'day.closed') stokOzetiGunSonu();
  if (e.topic === 'sync' && e.kind === 'deneme.bitti') void stokBelgeKuyrugunuGonder();
  // Gün açıldı: restoran platformda (Trendyol Go) kapalıysa açılır. Yalnız günün ilk açılışında: yeniden açılan günde ve
  // kasa yeniden başlayınca dokunulmaz (gün içinde elle kapatılan restoran açılmasın; server/delivery/store-open.ts)
  if (e.topic === 'cash' && e.kind === 'day.opened') void onStoreDayOpened().catch((err) => console.error('[platform] restoran açılışı', err instanceof Error ? err.message : err));
  // Paket siparişinin aşaması değişti: canlı platforma hemen yazılır (gidemezse 20 sn'lik turda yeniden)
  if (e.topic === 'delivery' && e.kind === 'delivery.status' && posEnv(process.env, 'NO_JOBS') !== '1') void reconcileNotifications().catch(() => undefined);
}

export function stopJobs() {
  kablo.stop();
  for (const t of timers) clearTimeout(t);
  timers.length = 0;
  bus.off('event', onJobEvent);
  resetMenuScheduler();
  resetPanelMenu();
}
