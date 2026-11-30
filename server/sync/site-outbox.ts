import { and, asc, eq, isNotNull, isNull, lte } from 'drizzle-orm';
import { type DB, db, schema, type Tx, tx } from '../db/client';
import { env } from '../env';
import { Effects } from '../lib/effects';
import { getSyncState, setSyncState } from '../lib/settings';
import { signedFetch } from '../lib/signature';
import { siteBranch, siteSigned } from './laffogato-link';
import { SITE_AKTOR } from '@shared/eski-adlar';

/**
 * Siteye giden Satışta yazımları (`POST /api/panel/menu`). Porsiyon sayacının değiştirdiği Satışta bilgisi giden
 * kutusunda bekler (`outbox`: target 'laffogato', kind 'menu.isActive', tekil anahtar `menu:<site kimliği>`, son istenen
 * durum): son porsiyonu satılan ürün sitede de Tükendi olur, hazırlanmadan iptal edilen kalemle porsiyonu geri dönen
 * ürün sitede yeniden satışa açılır. İnternet yokken satış durmaz, gönderilemeyen yazım kaybolmaz, artan beklemeyle
 * yeniden denenir. Ürün bu arada başka yoldan açılır ya da kapanırsa kayıt düşer. Elle "Tükendi / Satışa aç" önce
 * doğrudan yazar; siteye ulaşılamazsa (internet yok ya da site 5xx/429) yerelde hemen geçerli olur ve yazımı da buraya
 * girer (kimin bastığıyla; aynı ürünün bekleyeninin yerini alır), internet gelince gider (server/sync/catch-up.ts).
 * Porsiyon doldurma doğrudan yazar. Hepsi ve menü eşitlemesi aynı kilitle sıralanır.
 */

const keyOf = (extId: string) => `menu:${extId}`;
const extIdOf = (key: string | null) => (key?.startsWith('menu:') ? key.slice(5) : null);
/** Sitenin kalıcı olarak reddettiği yazım: yeniden denenmez (`nextAttemptAt` hiç gelmez), Entegrasyon'da görünür */
const PARKED = Number.MAX_SAFE_INTEGER;

/**
 * İnternetsiz basılan online sipariş aşaması (Hazırlanıyor, Hazır, Teslim edildi; server/sync/laffogato-orders.ts
 * `setOnlineStage`): anahtar `stage:<sitenin sipariş kimliği>`, sipariş başına tek bekleyen kayıt, son basılan aşama
 * gider. Gönderimi `sendQueuedStage` yapar
 */
export const STAGE_KIND = 'order.stage';

/** Masa QR kodlarının siteye gidişi: tek bekleyen kayıt, son liste geçerli */
const TABLES_KEY = 'tables';
const TABLES_KIND = 'tables.sync';
export const TABLES_PUSH_STATE = 'laffogato.tablesPush';
/** Yenilenen (emekli) masa kodları: siteye `active: false` ile gider ki eski kart sitede de kapansın */
export const RETIRED_CODES_STATE = 'laffogato.retiredTableCodes';
const RETIRED_MAX = 200;
/** Sitenin bir listede aldığı en çok masa (laffogato `PANEL_TABLES_MAX`): aşan liste 400 alır, hiçbir kod gitmez */
export const SITE_TABLES_MAX = 200;
/** Site ucu henüz yoksa (404) liste bu aralıkla yeniden denenir; kod üretimi ve "yeniden gönder" hemen dener */
const UNSUPPORTED_RETRY_MS = 6 * 3600_000;

export function retireTableCode(code: string) {
  const list = (getSyncState<string[]>(RETIRED_CODES_STATE) ?? []).filter((c) => c !== code);
  setSyncState(RETIRED_CODES_STATE, [...list, code].slice(-RETIRED_MAX));
}

export interface TablesPushState {
  lastSentAt?: number;
  lastTriedAt?: number;
  /** Site `PUT /api/panel/tables` ucunu henüz tanımıyor (404/405/501): yeniden denenmez, sonraki üretimde yine denenir */
  unsupported?: boolean;
  lastError?: string | null;
}

/**
 * QR kodlu masaların listesini siteye gönderilmek üzere giden kutusuna koyar (docs/03-ENTEGRASYON.md §2.3 "Masa QR"):
 * kod üretilince, yenilenince, masa adı ya da etkinliği değişince. Site kodu `cafe_tables`'a alır; böylece AsilPOS'un
 * ürettiği QR sitede ve uygulamada masayı bulur. Bağlantı anahtarı yokken kuyruğa girmez.
 */
export function enqueueSiteTables(t: Tx | DB): boolean {
  if (!siteSigned()) return false;
  const live = t
    .select({ qrCode: schema.tables.qrCode, name: schema.tables.name, active: schema.tables.active, kind: schema.tables.kind })
    .from(schema.tables)
    .where(and(isNotNull(schema.tables.qrCode), eq(schema.tables.kind, 'masa')))
    .orderBy(asc(schema.tables.sort))
    .all()
    .map((x) => ({ code: x.qrCode!, name: x.name, active: x.active }));
  const current = new Set(live.map((x) => x.code));
  // Yenilenen kodlar pasif olarak gider: sitede eski kart da kapanır. Liste sitenin sınırını aşmaz: canlı masalar önce,
  // emekli kodlardan en yeniler sığdığı kadar (eskileri sitede zaten kapandı; aşan liste bütünüyle reddedilirdi)
  const room = Math.max(0, SITE_TABLES_MAX - live.length);
  const old = (getSyncState<string[]>(RETIRED_CODES_STATE) ?? []).filter((c) => !current.has(c));
  const retired = (room > 0 ? old.slice(-room) : []).map((code) => ({ code, name: 'Eski kart', active: false }));
  const tables = [...live, ...retired];
  const now = Date.now();
  t.delete(schema.outbox).where(and(eq(schema.outbox.target, 'laffogato'), eq(schema.outbox.dedupeKey, TABLES_KEY), isNull(schema.outbox.sentAt))).run();
  t.insert(schema.outbox).values({ target: 'laffogato', kind: TABLES_KIND, dedupeKey: TABLES_KEY, payload: { tables, actor: SITE_AKTOR }, createdAt: now, nextAttemptAt: now }).run();
  return true;
}

let chain: Promise<unknown> = Promise.resolve();

/**
 * Siteye Satışta yazımlarını ve menü eşitlemesinin panel okumasını sıraya koyar: giden kutusu, "Tükendi / Satışa aç",
 * porsiyon doldurma ve eşitleme birbirini ezmesin (eşitleme, istek yoldayken yapılan yazımı eski görüntüyle geri almasın)
 */
export function withSiteMenuLock<T>(fn: () => Promise<T>): Promise<T> {
  const run = chain.then(fn, fn);
  chain = run.catch(() => undefined);
  return run;
}

/**
 * Porsiyon sayacının ya da internet yokken elle Tükendi / Satışa aç'ın değiştirdiği Satışta bilgisini giden kutusuna
 * koyar; çağıranın işleminde (adisyon kalemiyle ya da ürünün yazımıyla tek işlem). Aynı ürünün bekleyen yazımının
 * yerini alır: siteye yalnız son istenen durum gider. Yeni kayıt sona girer: kutu kayıt sırasıyla gönderilir.
 */
export function enqueueSiteAvailability(t: Tx | DB, p: { siteMenuId: string | null }, active: boolean, actor = `${SITE_AKTOR} porsiyon`): boolean {
  if (!siteSigned() || !p.siteMenuId) return false;
  const key = keyOf(p.siteMenuId);
  const now = Date.now();
  t.delete(schema.outbox).where(and(eq(schema.outbox.target, 'laffogato'), eq(schema.outbox.dedupeKey, key), isNull(schema.outbox.sentAt))).run();
  t.insert(schema.outbox)
    .values({ target: 'laffogato', kind: 'menu.isActive', dedupeKey: key, payload: { id: p.siteMenuId, isActive: active, actor: actor.slice(0, 80) }, createdAt: now, nextAttemptAt: now })
    .run();
  return true;
}

/** Porsiyonu biten siteye bağlı ürünün Tükendi'si */
export const enqueueSiteSoldOut = (t: Tx | DB, p: { siteMenuId: string | null }) => enqueueSiteAvailability(t, p, false);

/**
 * Ürünün Satışta bilgisi siteye doğrudan yazıldı (elle Tükendi ya da Satışa aç, porsiyon dolduruldu): aynı ürünün
 * bekleyen yazımı (hangi yönde olursa olsun) eskidi, düşer
 */
export function dropSiteSoldOut(t: Tx | DB, siteMenuId: string | null) {
  if (!siteMenuId) return;
  t.delete(schema.outbox).where(and(eq(schema.outbox.target, 'laffogato'), eq(schema.outbox.dedupeKey, keyOf(siteMenuId)), isNull(schema.outbox.sentAt))).run();
}

/**
 * Menü eşitlemesi (kilit içinde, panelin taze listesiyle): sitenin zaten istenen durumda olduğu ve sitede artık
 * olmayan kalemlerin yazımı düşer. Kalanların ürünü `held` olarak döner: site görüntüsü AsilPOS'un henüz gönderemediği
 * yazımdan eskidir, eşitleme o ürünün Satışta bilgisine dokunmaz. Reddedilmiş yazım ürünü tutmaz (sitenin durumu
 * geçerli), yalnız uyarı olarak kalır.
 */
export function settleSiteWrites(t: Tx | DB, panel: Map<string, { isActive: boolean }> | null): Set<string> {
  const held = new Set<string>();
  const rows = t
    .select()
    .from(schema.outbox)
    .where(and(eq(schema.outbox.target, 'laffogato'), isNull(schema.outbox.sentAt)))
    .all();
  for (const row of rows) {
    const extId = extIdOf(row.dedupeKey);
    if (!extId) continue;
    const want = (row.payload as { isActive?: unknown }).isActive;
    if (panel) {
      const site = panel.get(extId);
      if (!site || site.isActive === want) {
        t.delete(schema.outbox).where(eq(schema.outbox.id, row.id)).run();
        continue;
      }
    }
    if (row.nextAttemptAt !== PARKED) held.add(extId);
  }
  return held;
}

/** Sitenin 409 `not_listed`'i: kalem bu şubenin menüsünde değil (personelin göreceği metin) */
export const NOT_LISTED_TEXT = 'Bu ürün bu şubenin menüsünde değil; Asil yönetim panelinden eklenir';

/** Site bunları düzeltilmeden kabul etmez: tekrar denenmez, Yönetim › Entegrasyon'da hata olarak görünür */
const PERMANENT = new Set([400, 403, 409, 413, 422]);

/** Bekleyen Satışta yazımlarını gönderir (dakikada bir ve porsiyon değişir değişmez) */
export function flushSiteOutbox(): Promise<{ sent: number; failed: number }> {
  if (!siteSigned()) return Promise.resolve({ sent: 0, failed: 0 });
  return withSiteMenuLock(sendDue).catch((e) => {
    console.warn('[site] Satışta bildirimleri gönderilemedi:', e instanceof Error ? e.message : e);
    return { sent: 0, failed: 0 };
  });
}

async function sendDue(): Promise<{ sent: number; failed: number }> {
  let sent = 0;
  let failed = 0;
  const due = db
    .select()
    .from(schema.outbox)
    .where(and(eq(schema.outbox.target, 'laffogato'), isNull(schema.outbox.sentAt), lte(schema.outbox.nextAttemptAt, Date.now())))
    .orderBy(asc(schema.outbox.id))
    .limit(20)
    .all();
  for (const row of due) {
    if (row.kind === TABLES_KIND) {
      const r = await sendTables(row);
      if (r === 'sent') sent++;
      else if (r === 'failed') failed++;
      continue;
    }
    if (row.kind === STAGE_KIND) {
      // Sipariş modülü bu modülü içe aktarır: döngü olmasın diye gönderen gerektiğinde yüklenir
      const { sendQueuedStage } = await import('./laffogato-orders');
      const r = await sendQueuedStage(row);
      if (r === 'sent') sent++;
      else if (r === 'failed') failed++;
      continue;
    }
    // Tanınmayan tür (sonraki bir sürümün kaydı, eski sürüme dönüldü): dokunulmaz, Satışta yazımı sanılmaz
    if (row.kind !== 'menu.isActive') continue;
    const payload = row.payload as { id: string; isActive: boolean; actor: string };
    // Ürün bu arada başka yoldan açıldı ya da kapandı (porsiyon doldu, yönetici açtı, site kapattı): yazım eskidi
    const p = db.select({ active: schema.products.active }).from(schema.products).where(eq(schema.products.siteMenuId, payload.id)).get();
    if (!p || p.active !== payload.isActive) {
      db.delete(schema.outbox).where(eq(schema.outbox.id, row.id)).run();
      continue;
    }
    try {
      const { status, json } = await signedFetch(env.laffogatoPanelSecret, 'POST', new URL(`${env.laffogatoUrl}/api/panel/menu`), { ...payload, branch: siteBranch() });
      if (status === 200) {
        db.update(schema.outbox).set({ sentAt: Date.now(), lastError: null, attempts: row.attempts + 1 }).where(eq(schema.outbox.id, row.id)).run();
        sent++;
        continue;
      }
      // Kalem sitede yok (silinmiş): sitede açılacak ya da kapatılacak bir şey yok, yazım tamamdır
      if (status === 404) {
        db.delete(schema.outbox).where(eq(schema.outbox.id, row.id)).run();
        continue;
      }
      if (PERMANENT.has(status)) {
        const error = status === 409 ? (json as { error?: unknown } | null)?.error : null;
        const siteClosed = error === 'site_closed';
        // Kalem bu şubenin menüsünde değil (site S3b, 30 Kasım 2026): kasanın anahtarı onu bu şubede açamaz, yalnız Asil
        // yönetim paneli şubenin menüsüne ekler (internetsizken basılan "Satışa aç" internet gelince 409 `not_listed` alır)
        const notListed = error === 'not_listed';
        const fx = new Effects();
        tx((t) => {
          t.update(schema.outbox)
            .set({
              attempts: row.attempts + 1,
              lastError: siteClosed
                ? "Site bu ürünü menüden kaldırmış; AsilPOS'tan açılamaz, kasada da kapatıldı. sitenin panelinde menüye geri koyun"
                : notListed
                  ? `${NOT_LISTED_TEXT}; kasada da kapatıldı`
                  : `Site Satışta bilgisini reddetti (HTTP ${status})`,
              nextAttemptAt: PARKED,
            })
            .where(eq(schema.outbox.id, row.id))
            .run();
          // İnternetsizken açılan ürün site reddedince kasada da kapanır (site bir şey yazmadığı için menü işareti oynamaz,
          // menü eşitlemesi 304 alır: kasada açık kalırdı). Bu şubenin menüsünde olmayan siteden gelen ürün ayrıca şubenin
          // menüsünden kaldırılır (satış ekranından ve Tükenenler'den kalkar; sonraki eşitleme de aynısını yazar). Panelden
          // gelen ürünün menüde olup olmadığı panel eşitlemesinindir: yalnız kapanır
          if ((siteClosed || notListed) && payload.isActive) {
            const now = Date.now();
            const open = t
              .select({ id: schema.products.id, name: schema.products.name, extSource: schema.products.extSource, extRemovedAt: schema.products.extRemovedAt })
              .from(schema.products)
              .where(and(eq(schema.products.siteMenuId, payload.id), eq(schema.products.active, true)))
              .all();
            for (const p of open) {
              const removed = notListed && p.extSource === 'laffogato' ? { extRemovedAt: p.extRemovedAt ?? now } : {};
              t.update(schema.products).set({ active: false, soldOutBy: 'site', ...removed, updatedAt: now }).where(eq(schema.products.id, p.id)).run();
              fx.audit(t, {
                action: 'product.sold_out',
                entity: 'product',
                entityId: p.id,
                message: notListed
                  ? `${p.name} bu şubenin menüsünde değil (Asil yönetim panelinden eklenir); ${payload.actor ? `${payload.actor} kullanıcısının ` : ''}internetsizken yaptığı satışa açma geri alındı`
                  : `${p.name} sitede menüden kaldırılmış; ${payload.actor ? `${payload.actor} kullanıcısının ` : ''}AsilPOS'taki açışı geri alındı`,
              });
            }
            if (open.length) fx.emit({ topic: 'menu', kind: 'product.sold_out' });
          }
        });
        fx.flush();
        failed++;
        continue;
      }
      throw new Error(`HTTP ${status}`);
    } catch (e) {
      const attempts = row.attempts + 1;
      const wait = Math.min(6 * 3600_000, 60_000 * 2 ** Math.min(attempts, 8));
      db.update(schema.outbox)
        .set({ attempts, lastError: `Site Satışta bilgisini alamadı: ${e instanceof Error ? e.message : String(e)}`, nextAttemptAt: Date.now() + wait })
        .where(eq(schema.outbox.id, row.id))
        .run();
      failed++;
    }
  }
  if (sent || failed) setSyncState('laffogato.menuPush', { lastRunAt: Date.now(), sent, failed });
  if (sent) {
    const fx = new Effects();
    fx.emit({ topic: 'sync', kind: 'site.menu.written' });
    fx.flush();
  }
  return { sent, failed };
}

/**
 * Masa listesini siteye yazar (`PUT /api/panel/tables`). Site ucu henüz tanımıyorsa (404, 405, 501) kayıt kalır, durum
 * "site henüz almıyor" olur ve 6 saatte bir yeniden denenir (kod üretimi ve Entegrasyon'daki "yeniden gönder" hemen
 * dener). Kalıcı ret park edilir.
 */
async function sendTables(row: typeof schema.outbox.$inferSelect): Promise<'sent' | 'failed' | 'skipped'> {
  const now = Date.now();
  const state = (): TablesPushState => (getSyncState<TablesPushState>(TABLES_PUSH_STATE) ?? {});
  try {
    // Liste bu kasanın şubesinin (gövdede `branch`, §2.3 "Şube"); sitede başka şubede duran kod 409 `wrong_branch`
    const { status, json } = await signedFetch(env.laffogatoPanelSecret, 'PUT', new URL(`${env.laffogatoUrl}/api/panel/tables`), { ...(row.payload as object), branch: siteBranch() });
    if (status === 200) {
      db.update(schema.outbox).set({ sentAt: now, lastError: null, attempts: row.attempts + 1 }).where(eq(schema.outbox.id, row.id)).run();
      setSyncState(TABLES_PUSH_STATE, { ...state(), lastSentAt: now, lastTriedAt: now, unsupported: false, lastError: null });
      return 'sent';
    }
    if (status === 404 || status === 405 || status === 501) {
      // Site ucu henüz yok: kayıt düşmez, 6 saatte bir yeniden denenir (kod üretimi ve "yeniden gönder" hemen dener)
      db.update(schema.outbox).set({ attempts: row.attempts + 1, lastError: null, nextAttemptAt: now + UNSUPPORTED_RETRY_MS }).where(eq(schema.outbox.id, row.id)).run();
      setSyncState(TABLES_PUSH_STATE, { ...state(), lastTriedAt: now, unsupported: true, lastError: null });
      return 'skipped';
    }
    if (PERMANENT.has(status)) {
      const wrong = status === 409 && (json as { error?: unknown } | null)?.error === 'wrong_branch';
      const lastError = wrong
        ? `Site masa kodlarını reddetti: bir kod sitede başka şubenin masası (${String((json as { field?: unknown }).field ?? '')}). Sitenin panelinde Masalar › masa › Düzenle › Şube'den düzeltip yeniden gönderin`
        : `Site masa kodlarını reddetti (HTTP ${status})`;
      db.update(schema.outbox).set({ attempts: row.attempts + 1, lastError, nextAttemptAt: PARKED }).where(eq(schema.outbox.id, row.id)).run();
      setSyncState(TABLES_PUSH_STATE, { ...state(), lastTriedAt: now, unsupported: false, lastError });
      return 'failed';
    }
    throw new Error(`HTTP ${status}`);
  } catch (e) {
    const attempts = row.attempts + 1;
    const wait = Math.min(6 * 3600_000, 60_000 * 2 ** Math.min(attempts, 8));
    const lastError = `Site masa kodlarını alamadı: ${e instanceof Error ? e.message : String(e)}`;
    db.update(schema.outbox).set({ attempts, lastError, nextAttemptAt: now + wait }).where(eq(schema.outbox.id, row.id)).run();
    setSyncState(TABLES_PUSH_STATE, { ...state(), lastTriedAt: now, lastError });
    return 'failed';
  }
}

/** Yönetim › Entegrasyon: masa kodlarının siteye gidişi (anahtar yokken boş) */
export function siteTablesPushStatus(): TablesPushState | null {
  return siteSigned() ? (getSyncState<TablesPushState>(TABLES_PUSH_STATE) ?? {}) : null;
}

/**
 * Yönetim › Entegrasyon ve Genel bakış: siteye bildirilemeyen Satışta yazımları. `pending` yeniden denenir,
 * `rejected` site kalıcı olarak reddetti (yeniden denenmez). Bağlantı anahtarı yokken gönderim de yoktur: sayılmaz.
 * Masa listesi (`tables.sync`) burada sayılmaz; onun durumu `siteTablesPushStatus`.
 */
export function siteOutboxStatus(): { pending: number; rejected: number; lastError: string | null } {
  if (!siteSigned()) return { pending: 0, rejected: 0, lastError: null };
  const rows = db
    .select({ lastError: schema.outbox.lastError, nextAttemptAt: schema.outbox.nextAttemptAt })
    .from(schema.outbox)
    .where(and(eq(schema.outbox.target, 'laffogato'), isNull(schema.outbox.sentAt), eq(schema.outbox.kind, 'menu.isActive')))
    .all();
  const rejected = rows.filter((r) => r.nextAttemptAt === PARKED).length;
  return { pending: rows.length - rejected, rejected, lastError: rows.find((r) => r.lastError)?.lastError ?? null };
}
