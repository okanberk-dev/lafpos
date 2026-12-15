import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, or } from 'drizzle-orm';
import { SITE_EVENT } from '@shared/events';
import { ONLINE_ALERT_MAX_AGE_MS, type OnlineAlertDTO } from '@shared/site-alerts';
import { normalizeTableCode } from '@shared/table-qr';
import { businessDate } from '@shared/time';
import type { AvailabilityResultDTO, SiteQueueReason, SiteWrite } from '@shared/tukendi';
import { etkinVergiKodu } from '@shared/vergi';
import { type DB, db, schema, type Tx, tx } from '../db/client';
import { env } from '../env';
import { Effects } from '../lib/effects';
import { conflict, HttpError, notFound } from '../lib/http';
import { ulid } from '../lib/ids';
import { internetState, isNetworkError } from '../lib/internet';
import { getSettings, getSyncState, setSyncState } from '../lib/settings';
import { signedFetch } from '../lib/signature';
import { getOpenDay } from '../services/orders';
import { siteKaraokeOn, siteKaraokeTick } from './laffogato-karaoke';
import { requireSiteSigned, siteBranch, siteLinked, siteSigned, unknownSiteListVersion, wrongSiteBranch } from './laffogato-link';
import { dropSiteSoldOut, enqueueSiteAvailability, flushSiteOutbox, NOT_LISTED_TEXT, siteOutboxStatus, siteTablesPushStatus, STAGE_KIND, withSiteMenuLock } from './site-outbox';
import { panelMenuKipi, panelMenuTetik } from './panel-menu';
import { applyTableCalls, type PanelCall, parsePanelCalls } from './table-calls';
import { posEnv } from '@shared/pos-env';
import { TUKENDI_KASA } from '@shared/eski-adlar';

/**
 * laffogato online siparişleri (uygulama, web, masa QR). Sitede ödenmiştir: AsilPOS yalnız gösterir (bar ekranı,
 * masa planı) ve hazırlık aşamasını siteye yazar. docs/03-ENTEGRASYON.md §2.3
 */

export interface PanelOrderLine {
  menuItemId: string;
  name: string;
  size: 'M' | 'L' | 'single';
  detail: string;
  note: string;
  qty: number;
  /**
   * Satırın sitedeki kalıcı konumu (`orders.items` sırası; sitede iptal edilen satır listeden çıkar ama konumu
   * değişmez). Sözleşmeye sonradan eklenen alan: eski site göndermez, satırlar içerikleriyle eşlenir (§2.3 "Kalem iptali")
   */
  index?: number;
}

export interface PanelOrder {
  id: string;
  orderNo: number;
  stage: 'new' | 'preparing' | 'ready';
  fulfillment: 'table' | 'pickup' | 'delivery';
  label: string;
  /** Masa siparişinde masanın QR kodu (sözleşmeye sonradan eklenen alan; eski site göndermez, etiketle eşlenir) */
  tableCode?: string;
  firstName: string;
  scheduledFor: string;
  note: string;
  paidAt: string;
  lines: PanelOrderLine[];
  totalMinor: number;
  /**
   * Kasada ödendi (sitede "Ödendi olarak işaretle", `manual:nakit` ya da `manual:kart`): parası ve mali fişi kasanındır,
   * site onu `counter` sayar. Sözleşmeye sonradan eklenen alan; göndermeyen site `false` sayılır (§2.3 "Kasada ödenen")
   */
  paidAtTill?: boolean;
}

/** Akıştan çıkan kafe siparişinin sonucu (`closed`, sözleşmeye sonradan eklenen alan; §2.3 "Kapanış") */
export interface PanelClosed {
  id: string;
  outcome: 'completed' | 'cancelled' | 'refunded';
}

const configured = siteSigned;
const CLOSED_OUTCOMES = new Set<PanelClosed['outcome']>(['completed', 'cancelled', 'refunded']);

/** Sitenin `closed` alanı: okunamayan satır atlanır; alanı göndermeyen eski site `null` (bugünkü davranış) */
export function parsePanelClosed(raw: unknown): PanelClosed[] | null {
  if (!Array.isArray(raw)) return null;
  return raw.filter((c): c is PanelClosed => !!c && typeof (c as PanelClosed).id === 'string' && !!(c as PanelClosed).id && CLOSED_OUTCOMES.has((c as PanelClosed).outcome));
}

const STAGE_STATUS: Record<PanelOrder['stage'], 'yeni' | 'hazirlaniyor' | 'hazir'> = { new: 'yeni', preparing: 'hazirlaniyor', ready: 'hazir' };

const isPanelOrder = (o: unknown): o is PanelOrder => !!o && typeof (o as PanelOrder).id === 'string' && Array.isArray((o as PanelOrder).lines);

/** Hiç iş günü yokken (ilk kurulum) çekimin durumu: sipariş yazılacak gün yok, liste gün açılınca alınır */
export const NO_DAY_ERROR = 'Gün açılmadı; online siparişler gün açılınca alınır';

/** Planlı siparişi (`scheduledFor`) bar bu kadar önceden görür */
export const PLANNED_LEAD_MS = 30 * 60_000;

/**
 * Online siparişin bar ve uyarı ölçüsü (kalemlerin `sentAt`'ı, uyarının `dueAt`'ı): ödeme anı; planlı siparişte en
 * erken planlı saatten 30 dakika önce. Geceden ödenmiş sabah siparişi bar ekranının, çağrı ekranının ve uyarının
 * penceresinde saatinde görünür; erken ödenmiş sipariş ödendiği anda "gecikti" diye kızarmaz. Para ve iş günü ödeme
 * anından kalır (`openedAt`, `dayId`). Okunamayan saat ödeme anı sayılır.
 */
export function onlineDueAt(paidAt: number, scheduledFor: string | null | undefined): number {
  const at = scheduledFor ? Date.parse(scheduledFor) : Number.NaN;
  return Number.isFinite(at) ? Math.max(paidAt, at - PLANNED_LEAD_MS) : paidAt;
}

function noteNoDay() {
  const s = getSyncState<Record<string, unknown>>('laffogato.orders') ?? {};
  if (s.lastError !== NO_DAY_ERROR) setSyncState('laffogato.orders', { ...s, lastError: NO_DAY_ERROR, lastErrorAt: Date.now() });
}

const hasAnyDay = () => !!db.select({ id: schema.businessDays.id }).from(schema.businessDays).limit(1).get();

/**
 * Sitenin açık siparişleri. `orders` dizisi olmayan 200 (bakım sayfası, ağ geçidi, beklenmeyen gövde) başarısız
 * çekme sayılır: boş liste sanılıp sitede ödenmiş açık siparişler kapatılmasın. `complete: false` (site listeyi kesti,
 * en çok 200 sipariş; laffogato `src/app/api/panel/orders/route.ts`) ya da okunamayan kalem varsa liste eksik
 * sayılır, listede olmayan kapatılmaz; alanı göndermeyen eski site bütün liste sayılır. `version` 1 değilse (site
 * biçimi değiştirdi) liste okunmaz, çekim başarısız olur. Yanındaki `calls` masadan çağrılardır (`parsePanelCalls`;
 * alanı göndermeyen eski sitede null).
 */
export async function fetchPanelOrders(): Promise<{ orders: PanelOrder[]; complete: boolean; calls: PanelCall[] | null; closed: PanelClosed[] | null }> {
  requireSiteSigned();
  // Liste bu kasanın şubesinin (`?branch=`, imzanın içinde; §2.3 "Şube")
  const url = new URL(`${env.laffogatoUrl}/api/panel/orders`);
  url.searchParams.set('branch', siteBranch());
  const { status, json } = await signedFetch(env.laffogatoPanelSecret, 'GET', url);
  if (status !== 200) throw new HttpError(502, `Site siparişleri alınamadı (HTTP ${status})`, 'site_orders');
  const body = json as { version?: unknown; branch?: unknown; orders?: unknown; complete?: unknown; calls?: unknown; closed?: unknown } | null;
  if (!body || !Array.isArray(body.orders)) throw new HttpError(502, 'Site siparişleri beklenen biçimde gelmedi', 'site_orders');
  // Başka şubenin listesi (site şubeyi yok saydı ya da anahtar başka şubeye bağlı): hiçbir şey yazılmaz, kapanmaz.
  // Alanı göndermeyen eski site tanınır (bugünkü davranış)
  const other = wrongSiteBranch(body.branch);
  if (other) throw new HttpError(502, `Site başka şubenin siparişlerini verdi (${other}); bu kasanın şubesi ${siteBranch()}`, 'site_branch');
  // Tanınmayan biçim: liste okunmaz, çekim başarısız sayılır, hiçbir sipariş kapanmaz (alanı göndermeyen eski site tanınır)
  const version = unknownSiteListVersion(body);
  if (version !== null) throw new HttpError(502, `Site siparişleri tanınmayan biçimde (sürüm ${version})`, 'site_orders');
  const orders = body.orders.filter(isPanelOrder);
  return { orders, complete: body.complete !== false && orders.length === body.orders.length, calls: parsePanelCalls(body.calls), closed: parsePanelClosed(body.closed) };
}

const tableKey = (s: string) => s.trim().replace(/\s+/g, ' ').toLocaleLowerCase('tr-TR');

/** Sitenin masa etiketi (laffogato `orderAlertLabel`): ad "masa" diye başlamıyorsa önüne "Masa " gelir ("S4" → "Masa S4") */
export function siteTableLabel(name: string): string {
  return /^masa(?:\s|\d|$)/.test(tableKey(name)) ? name.trim() : `Masa ${name.trim()}`;
}

type TableRow = typeof schema.tables.$inferSelect;

/**
 * Masa siparişinin masası. Önce Yönetim › Masa planı'ndaki "Sitedeki masa adı" (`siteTableCode`); o alanı boş
 * masalarda yedek olarak yerel masa adı, sitenin etiket kuralıyla ("Masa S4" ↔ "S4"). Büyük-küçük harf ve boşluk
 * farkı gözetilmez; ad birden çok masaya uyuyorsa eşlenmez. Bulunamazsa sipariş masasız kalır (bar ekranında
 * etiketiyle görünür). docs/03-ENTEGRASYON.md §2.3
 */
export function tableForLabel(tables: TableRow[], label: string): TableRow | undefined {
  const want = tableKey(label);
  if (!want) return undefined;
  const byCode = tables.find((x) => x.siteTableCode?.trim() && tableKey(x.siteTableCode) === want);
  if (byCode) return byCode;
  const byName = tables.filter((x) => !x.siteTableCode?.trim() && x.active && x.kind === 'masa' && (tableKey(x.name) === want || tableKey(siteTableLabel(x.name)) === want));
  return byName.length === 1 ? byName[0] : undefined;
}

/**
 * Masa siparişinin masası: önce masanın QR kodu (`tableCode`, AsilPOS'un ürettiği `tables.qrCode`; yazım farkları
 * katlanır), site kodu göndermiyorsa ya da kod tanınmıyorsa etiketle (`tableForLabel`).
 */
export function tableForOrder(tables: TableRow[], o: Pick<PanelOrder, 'label' | 'tableCode'>): TableRow | undefined {
  const code = normalizeTableCode(o.tableCode);
  // Yalnız etkin masa (oda değil): plandan kaldırılmış masanın kodu gelirse sipariş masasız kalır, etiketiyle görünür
  const byQr = code ? tables.find((x) => x.qrCode === code && x.active && x.kind === 'masa') : undefined;
  return byQr ?? tableForLabel(tables, o.label ?? '');
}

/** Detay metnindeki boy önekini atar: "M · yulaf · +1 shot" -> "yulaf · +1 shot" */
function detailText(detail: string, size: string): string {
  const parts = detail.split('·').map((s) => s.trim()).filter(Boolean);
  if (parts[0] && (parts[0] === size || parts[0] === 'M' || parts[0] === 'L')) parts.shift();
  return parts.join(' · ');
}

const lineSize = (size: PanelOrderLine['size']): 'M' | 'L' | 'TEK' => (size === 'L' ? 'L' : size === 'M' ? 'M' : 'TEK');
/** Satırın sitedeki konumu (`index`); göndermeyen eski sitede null */
const lineIndex = (l: PanelOrderLine): number | null => (Number.isInteger(l.index) && (l.index as number) >= 0 ? (l.index as number) : null);
/** Satırın içeriği: konum gelmeyen (eski) sitede satırlar bununla sayılarak eşlenir */
const lineKey = (menuItemId: string | null, size: string, options: string, note: string | null, qty: number) => [menuItemId ?? '', size, options, note ?? '', qty].join('|');
const siteLineKey = (l: PanelOrderLine) => lineKey(l.menuItemId, lineSize(l.size), detailText(l.detail, l.size), l.note || null, l.qty);

/** Sitede iptal edilen kalemin AsilPOS'taki iptal nedeni (aynı satır sitede geri alınınca yalnız bu neden geri açılır) */
export const SITE_LINE_VOID = 'Sitede iptal edildi';
/** Kasada ödenen siparişin uyarısı ve denetim kaydı bir kez: görülen kimlikler bu kadar saklanır */
const TILL_SEEN_KEY = 'laffogato.paidAtTill';
const TILL_SEEN_MS = 48 * 3600_000;

/** Bar ve rapor metni: "#10101 kasada ödendi; adisyon olarak çalın" */
export const tillNotice = (no: number) => `Online sipariş #${no} kasada ödendi; adisyon olarak çalın`;

/**
 * Siteden gelen listeyi yerel adisyonlara işler. Tam listede (`complete`) olmayan açık online sipariş "Siteden
 * kalktı" diye kapanır (`extStage: 'gone'`): sitede tamamlandı, iptal edildi ya da süresi geçti. Hangisi olduğunu
 * sitenin `closed` alanı söyler (`extOutcome`; eski site göndermez, AsilPOS bilmez); servis edildi sayılmaz. `closed`'da
 * adı geçen açık sipariş liste kesik olsa da kapanır. Site listeyi kestiyse (`complete: false`) başka hiçbiri
 * kapatılmaz. Yerelde kapanmış ama sitede hâlâ açık sipariş yeniden açılır.
 *
 * Kasada ödenen sipariş (`paidAtTill`) yazılmaz, bara fiş düşmez, toplama girmez: parası ve mali fişi kasanındır,
 * personel adisyon olarak çalar (tek fiş, tek satış). Cihazlara bir kez uyarı ("#N kasada ödendi; adisyon olarak
 * çalın") ve denetim kaydı düşer. Önceden "sitede ödendi" diye yazılmışsa kapanır, kalemleri iptal olur.
 *
 * Kalemler her çekimde uzlaştırılır: sitede iptal edilen satır (listeden çıkar) AsilPOS'ta da iptal olur, bar ekranında
 * "iptal" görünür (servis edilmiş kalem dokunulmaz); sitede geri alınan iptal satırı geri getirir. Eşleme sitenin
 * satır konumuyla (`index`), göndermeyen eski sitede satırın içeriğiyle sayarak. Tutar değişmez (para sitede).
 *
 * Kalemin bar istasyonu ürünün ya da kategorisinin istasyonu; ürün AsilPOS'ta yoksa (menü henüz eşitlenmedi) ya da
 * kategorisinin istasyonu yoksa barın istasyonu (yoksa mutfak; menü eşitlemesinin kuralı): sitede ödenmiş sipariş bar
 * ekranından ve çağrı ekranından düşmesin. Ürünü ya da istasyonu boş kalmış kalem sonraki çekimlerde yeniden bağlanır.
 * Planlı siparişin kalemleri planlı saatine göre damgalanır (`onlineDueAt`), saat sitede değişince yeniden.
 *
 * `requestedAt`: listenin istendiği an. Liste sitenin o anki hâlidir; yanıt ağdayken AsilPOS'ta değişen sipariş
 * (kasada "Teslim edildi", aşama yazımı, araya giren daha yeni bir çekme) bu listeyle geri alınmaz: yeniden
 * açılmaz, kapanmaz, aşaması eskiye dönmez. Sonraki çekme geçerlidir. Verilmezse liste en yeni sayılır.
 *
 * `calls`: listenin masa çağrıları (server/sync/table-calls.ts), aynı işlemde. Hiç iş günü yoksa (ilk kurulum) sipariş
 * yazılmaz, çekim başarılı sayılmaz (`waiting`, Entegrasyon'da "Gün açılmadı"): gün açılınca yeniden çekilir.
 */
export function upsertOnlineOrders(
  list: PanelOrder[],
  complete = true,
  requestedAt = Number.POSITIVE_INFINITY,
  calls: PanelCall[] | null = null,
  closedList: PanelClosed[] | null = null,
): { created: number; updated: number; closed: number; waiting?: boolean } {
  const fx = new Effects();
  const result = tx((t) => {
    const tables = t.select().from(schema.tables).all();
    applyTableCalls(t, calls, fx, (c) => tableForOrder(tables, c), requestedAt);
    // Açık gün varsa sipariş onun (kasanın satışları gibi). Gün açık değilken iş günü (05:00 kuralı) ödeme anından:
    // o tarihin günü varsa ona, yoksa geçici olarak son güne yazılır; o tarihin günü açılınca oraya taşınır (openDay)
    const openDay = getOpenDay(t);
    const latest = openDay ?? t.select().from(schema.businessDays).orderBy(desc(schema.businessDays.openedAt)).get();
    if (!latest) return { created: 0, updated: 0, closed: 0, waiting: true };
    const dayIdFor = (paidAt: number) =>
      openDay?.id ??
      t.select({ id: schema.businessDays.id }).from(schema.businessDays).where(eq(schema.businessDays.date, businessDate(paidAt))).orderBy(desc(schema.businessDays.zNo)).get()?.id ??
      latest.id;
    // Site kalemi ürünle site kimliği üstünden eşleşir: ürünü site de yönetse panel de, online sipariş kalemi onu bulur
    const products = t.select().from(schema.products).where(isNotNull(schema.products.siteMenuId)).all();
    const categories = new Map(t.select().from(schema.categories).all().map((c) => [c.id, c]));
    const stations = t.select().from(schema.stations).where(eq(schema.stations.active, true)).orderBy(asc(schema.stations.sort)).all();
    const fallbackStation = stations.find((s) => s.kind === 'bar')?.id ?? stations.find((s) => s.kind === 'mutfak')?.id ?? null;
    /** Kalemin ürünü, KDV'si ve istasyonu: ürün AsilPOS'ta yoksa ya da istasyonsuzsa barın istasyonu */
    const resolve = (menuItemId: string | null, productId: string | null = null) => {
      const p = (productId ? products.find((x) => x.id === productId) : undefined) ?? (menuItemId ? products.find((x) => x.siteMenuId === menuItemId) : undefined);
      const cat = p ? categories.get(p.categoryId) : undefined;
      return { product: p, stationId: p?.stationId ?? cat?.stationId ?? fallbackStation };
    };
    /** Önceki çekimde ürünü ya da istasyonu bulunamamış kalemler (menü sonradan eşitlendi, istasyon sonradan açıldı) */
    const relink = (orderId: string): boolean => {
      const loose = t
        .select()
        .from(schema.orderItems)
        .where(and(eq(schema.orderItems.orderId, orderId), or(isNull(schema.orderItems.productId), isNull(schema.orderItems.stationId))))
        .all();
      let changed = false;
      for (const it of loose) {
        const r = resolve(it.extProductId, it.productId);
        const linkProduct = !it.productId && !!r.product;
        const linkStation = !it.stationId && !!r.stationId;
        if (!linkProduct && !linkStation) continue;
        t.update(schema.orderItems)
          .set({ ...(linkProduct ? { productId: r.product!.id, kdvRate: r.product!.kdvRate, taxCode: etkinVergiKodu(r.product!.kdvRate, r.product!.taxCode) ?? null } : {}), ...(linkStation ? { stationId: r.stationId } : {}) })
          .where(eq(schema.orderItems.id, it.id))
          .run();
        changed = true;
      }
      return changed;
    };
    let created = 0;
    let updated = 0;
    const seen = new Set<string>();
    const now = Date.now();
    let serial = 0;
    /** Sitenin satırını adisyon kalemi olarak yazar (tutar 0: para sitede) */
    const insertLine = (orderId: string, l: PanelOrderLine, status: 'yeni' | 'hazirlaniyor' | 'hazir', sentAt: number) => {
      const r = resolve(l.menuItemId);
      t.insert(schema.orderItems)
        .values({
          id: ulid(now + serial++),
          orderId,
          productId: r.product?.id ?? null,
          name: l.name,
          size: lineSize(l.size),
          optionsText: detailText(l.detail, l.size),
          qty: l.qty,
          unitPrice: 0,
          basePrice: 0,
          kdvRate: r.product?.kdvRate ?? 10,
          taxCode: etkinVergiKodu(r.product?.kdvRate ?? 10, r.product?.taxCode) ?? null,
          note: l.note || null,
          stationId: r.stationId,
          status,
          batch: 1,
          sentAt,
          extProductId: l.menuItemId,
          extLine: lineIndex(l),
          createdAt: now,
        })
        .run();
    };
    /**
     * Kalemleri sitenin satırlarıyla uzlaştırır (§2.3 "Kalem iptali"): sitede iptal edilen satırın kalemi iptal olur,
     * geri alınan iptal kalemi geri açar, AsilPOS'ta hiç olmayan satır eklenir. Değişen kalemlerin adlarını döner.
     */
    const reconcileLines = (order: typeof schema.orders.$inferSelect, lines: PanelOrderLine[], status: 'yeni' | 'hazirlaniyor' | 'hazir', sentAt: number) => {
      const items = t.select().from(schema.orderItems).where(eq(schema.orderItems.orderId, order.id)).orderBy(asc(schema.orderItems.id)).all();
      const indexed = lines.length > 0 && lines.every((l) => lineIndex(l) !== null);
      if (indexed) {
        // Konumu yazılmamış eski kalem (alan gelmeden önce yazıldı): içeriği tutan, sahipsiz ilk satırın konumunu alır
        const claimed = new Set(items.filter((i) => i.extLine !== null).map((i) => i.extLine));
        // Canlı kalem önce: aynı içerikli iki satırdan biri kasada iptal edildiyse sitenin satırını canlı olan alır (iptal
        // edilen alsaydı canlı ikizi "sitede iptal edildi" sayılırdı). Sonra kasada iptal edilen, en son sitede iptal
        // edilen: sitede iptal edilmiş eski ikiz canlı satırı alırsa satırla birlikte geri açılırdı
        const claimOrder = (i: (typeof items)[number]) => (!i.voided ? 0 : i.voidReason === SITE_LINE_VOID ? 2 : 1);
        for (const it of [...items].sort((a, b) => claimOrder(a) - claimOrder(b))) {
          if (it.extLine !== null) continue;
          const key = lineKey(it.extProductId, it.size, it.optionsText, it.note, it.qty);
          const match = lines.find((l) => !claimed.has(lineIndex(l)) && siteLineKey(l) === key);
          if (!match) continue;
          claimed.add(lineIndex(match));
          it.extLine = lineIndex(match);
          t.update(schema.orderItems).set({ extLine: it.extLine }).where(eq(schema.orderItems.id, it.id)).run();
        }
      }
      const siteKey = (l: PanelOrderLine) => (indexed ? `#${lineIndex(l)}` : siteLineKey(l));
      const localKey = (i: (typeof items)[number]) => (indexed ? (i.extLine !== null ? `#${i.extLine}` : `?${i.id}`) : lineKey(i.extProductId, i.size, i.optionsText, i.note, i.qty));
      const want = new Map<string, PanelOrderLine[]>();
      for (const l of lines) want.set(siteKey(l), [...(want.get(siteKey(l)) ?? []), l]);
      const have = new Map<string, typeof items>();
      for (const i of items) have.set(localKey(i), [...(have.get(localKey(i)) ?? []), i]);
      const voided: string[] = [];
      const restored: string[] = [];
      for (const key of new Set([...want.keys(), ...have.keys()])) {
        const site = want.get(key) ?? [];
        const local = have.get(key) ?? [];
        const live = local.filter((i) => !i.voided);
        if (live.length > site.length) {
          // Sitede iptal: en yeni, servis edilmemiş kalemden başlayarak (servis edilmiş kaleme dokunulmaz)
          const extra = live.filter((i) => i.status !== 'servis').reverse().slice(0, live.length - site.length);
          for (const i of extra) {
            t.update(schema.orderItems)
              .set({ voided: true, voidReason: SITE_LINE_VOID, voidBy: 'Site', voidedAt: now, voidAfterSend: true })
              .where(eq(schema.orderItems.id, i.id))
              .run();
            voided.push(`${i.qty}× ${i.name}`);
          }
        } else if (site.length > live.length) {
          let need = site.length - live.length;
          // Sitede geri alınan iptal: yalnız sitenin iptal ettiği kalem geri açılır (kasada iptal edilen değil)
          for (const i of local.filter((x) => x.voided && x.voidReason === SITE_LINE_VOID)) {
            if (need <= 0) break;
            t.update(schema.orderItems)
              .set({ voided: false, voidReason: null, voidBy: null, voidedAt: null, voidAfterSend: false, status })
              .where(eq(schema.orderItems.id, i.id))
              .run();
            restored.push(`${i.qty}× ${i.name}`);
            need--;
          }
          // AsilPOS'ta hiç olmayan satır (ilk çekimden önce iptal edilip sonra geri alındı): eklenir. Kasada başka
          // nedenle iptal edilmiş kalemin satırı yeniden eklenmez
          const taken = new Set(local.map((i) => i.extLine));
          let missing = indexed ? site.length : site.length - local.length;
          for (const l of site) {
            if (need <= 0 || missing <= 0) break;
            if (indexed && taken.has(lineIndex(l))) continue;
            missing--;
            insertLine(order.id, l, status, sentAt);
            restored.push(`${l.qty}× ${l.name}`);
            need--;
          }
        }
      }
      const no = order.extNo ?? order.no;
      for (const v of voided) fx.audit(t, { action: 'online.line_cancelled', orderId: order.id, message: `Online sipariş #${no}: ${v} sitede iptal edildi` });
      for (const r of restored) fx.audit(t, { action: 'online.line_restored', orderId: order.id, message: `Online sipariş #${no}: ${r} sitede yeniden hazırlanacak` });
      return voided.length + restored.length > 0;
    };
    // Kasada ödenen siparişlerin bir kez uyarısı: görülen kimlikler (48 saat)
    const tillSeen: Record<string, number> = Object.fromEntries(
      Object.entries(t.select().from(schema.syncState).where(eq(schema.syncState.key, TILL_SEEN_KEY)).get()?.value ?? {}).filter(([, at]) => typeof at === 'number' && now - at < TILL_SEEN_MS),
    ) as Record<string, number>;
    let tillChanged = false;
    // Liste istendikten sonra yerelde yazıldı (updatedAt her yazımda güncellenir): bu liste ondan eski. Saat geri
    // alınmışsa gelecekte görünen kayıt korunmaz, yoksa saat yetişene dek hiç güncellenmezdi
    const changedSince = (o: { updatedAt: number }) => o.updatedAt >= requestedAt && o.updatedAt <= now;
    // İnternetsiz kasada basılan aşama kuyrukta: site onu henüz almadı, liste eski aşamayı söyler. Sipariş kasadaki
    // hâlinde kalır (yeniden açılmaz, kapanmaz, aşaması geri dönmez); gönderimden sonraki çekim geçerlidir
    const queuedStages = queuedStageIds(t);
    for (const o of list) {
      seen.add(o.id);
      const existing = t.select().from(schema.orders).where(and(eq(schema.orders.source, 'laffogato'), eq(schema.orders.extId, o.id))).get();
      if (o.paidAtTill === true) {
        // Kasada ödendi: parası ve fişi kasanın. Daha önce "sitede ödendi" diye yazıldıysa kapanır, kalemleri iptal olur
        if (existing && existing.extOutcome !== 'till' && !changedSince(existing)) {
          t.update(schema.orders)
            .set({ status: 'kapali', extStage: 'gone', extOutcome: 'till', closedAt: existing.closedAt ?? now, updatedAt: now })
            .where(eq(schema.orders.id, existing.id))
            .run();
          t.update(schema.orderItems)
            .set({ voided: true, voidReason: 'Kasada ödendi', voidBy: 'Site', voidedAt: now, voidAfterSend: true })
            .where(and(eq(schema.orderItems.orderId, existing.id), eq(schema.orderItems.voided, false), inArray(schema.orderItems.status, ['yeni', 'hazirlaniyor', 'hazir'])))
            .run();
          fx.emit({ topic: 'orders', kind: 'online.done', orderId: existing.id, tableId: existing.tableId ?? undefined });
          fx.emit({ topic: 'kitchen', kind: 'online.done', orderId: existing.id });
          updated++;
        }
        if (!tillSeen[o.id]) {
          tillSeen[o.id] = now;
          tillChanged = true;
          fx.audit(t, { action: 'online.paid_at_till', orderId: existing?.id ?? null, severity: 'uyari', message: `${tillNotice(o.orderNo)} (sitede elle ödendi işaretlendi; AsilPOS'ta "sitede ödendi" yazılmadı)` });
          fx.emit({ topic: 'orders', kind: SITE_EVENT.onlineTill, message: tillNotice(o.orderNo) });
        }
        continue;
      }
      const table = o.fulfillment === 'table' ? tableForOrder(tables, o) : undefined;
      const status = STAGE_STATUS[o.stage] ?? 'yeni';
      const scheduledFor = o.scheduledFor || null;
      if (existing) {
        if (changedSince(existing) || queuedStages.has(o.id)) continue;
        const tableId = table?.id ?? existing.tableId;
        // Sitede hâlâ açık: yerelde kapanmışsa (listeden kalkıp geri geldi, sitede geri alınan iptal gibi; ya da eski
        // sürümün bozuk ya da kesik listesi) yeniden açılır
        const reopen = existing.status === 'kapali';
        // Planlı saat sitede değişti: kalemler yeni saate göre yeniden damgalanır (bar ekranı ve uyarı penceresi)
        const replan = (existing.scheduledFor ?? null) !== scheduledFor;
        let changed = false;
        // Kalemler: sitede iptal edilen satır AsilPOS'ta da iptal, geri alınan geri gelir (aşama yazılmadan önce)
        if (reconcileLines(existing, o.lines, status, onlineDueAt(existing.openedAt, scheduledFor))) changed = true;
        if (reopen || existing.extStage !== o.stage || existing.tableId !== tableId) {
          t.update(schema.orders)
            .set({ extStage: o.stage, tableId, ...(reopen ? { status: 'acik' as const, closedAt: null, extOutcome: null } : {}), updatedAt: now })
            .where(eq(schema.orders.id, existing.id))
            .run();
          t.update(schema.orderItems)
            .set({ status, ...(reopen ? { servedAt: null } : {}) })
            .where(and(eq(schema.orderItems.orderId, existing.id), eq(schema.orderItems.voided, false)))
            .run();
          fx.emit({ topic: 'orders', kind: 'online.updated', orderId: existing.id, tableId: tableId ?? undefined });
          changed = true;
        }
        if (replan) {
          t.update(schema.orders).set({ scheduledFor, updatedAt: now }).where(eq(schema.orders.id, existing.id)).run();
          t.update(schema.orderItems).set({ sentAt: onlineDueAt(existing.openedAt, scheduledFor) }).where(eq(schema.orderItems.orderId, existing.id)).run();
          changed = true;
        }
        if (relink(existing.id)) changed = true;
        if (changed) {
          t.update(schema.orders).set({ updatedAt: now }).where(eq(schema.orders.id, existing.id)).run();
          updated++;
          // Yalnız saati, kalemi ya da kalemin bağlantısı değişen sipariş `online.updated` yaymaz: o olay cihazın zilini
          // susturur (aşaması değişti sayılır), sipariş hâlâ "yeni"
          fx.emit({ topic: 'orders', kind: 'online.detail', orderId: existing.id, tableId: tableId ?? undefined });
          fx.emit({ topic: 'kitchen', kind: 'online.updated', orderId: existing.id });
        }
        continue;
      }
      // Lisans denetimi bilerek yok: sitede ödenmiş sipariş yeni satış değil (tahsil edilmez, ciroya girmez); lisans
      // kapalıyken de müşterinin parasını aldığı sipariş hazırlanır
      const id = ulid(now);
      const paidAt = Date.parse(o.paidAt) || now;
      const dueAt = onlineDueAt(paidAt, scheduledFor);
      t.insert(schema.orders)
        .values({
          id,
          dayId: dayIdFor(paidAt),
          no: o.orderNo,
          type: 'online',
          status: 'acik',
          tableId: table?.id ?? null,
          guests: 1,
          note: o.note || null,
          openedAt: paidAt,
          source: 'laffogato',
          extId: o.id,
          extNo: o.orderNo,
          extStage: o.stage,
          extFulfillment: o.fulfillment,
          extLabel: o.label,
          extPaid: true,
          extTotal: o.totalMinor,
          scheduledFor,
          deliveryName: o.firstName || null,
          updatedAt: now,
        })
        .run();
      for (const l of o.lines) insertLine(id, l, status, dueAt);
      created++;
      fx.emit({ topic: 'orders', kind: 'online.new', orderId: id, tableId: table?.id, message: `Online sipariş: ${o.label} · ${o.firstName}` });
      fx.emit({ topic: 'kitchen', kind: 'ticket.new', orderId: id, message: 'online' });
    }
    if (tillChanged) {
      t.insert(schema.syncState)
        .values({ key: TILL_SEEN_KEY, value: tillSeen, updatedAt: now })
        .onConflictDoUpdate({ target: schema.syncState.key, set: { value: tillSeen, updatedAt: now } })
        .run();
    }
    // Sitenin söylediği sonuç (`closed`): adı geçen açık sipariş liste kesik olsa da kapanır, kapanmış olanın sonucu yazılır
    const outcomes = new Map((closedList ?? []).map((c) => [c.id, c.outcome]));
    let closed = 0;
    const open = t.select().from(schema.orders).where(and(eq(schema.orders.source, 'laffogato'), eq(schema.orders.status, 'acik'))).all();
    for (const o of open) {
      // Liste istendikten sonra gelen ya da değişen sipariş eski listede olmayabilir. Kesik listede (complete: false)
      // olmayan sipariş yine açık olabilir: yalnız sitenin `closed`'da kapandığını söylediği kapanır
      if (seen.has(o.extId!) || changedSince(o) || queuedStages.has(o.extId!)) continue;
      const outcome = outcomes.get(o.extId!) ?? null;
      if (!complete && !outcome) continue;
      t.update(schema.orders).set({ status: 'kapali', extStage: 'gone', extOutcome: outcome, closedAt: now, updatedAt: now }).where(eq(schema.orders.id, o.id)).run();
      // Bar ve çağrı ekranından düşer; servis zamanı yazılmaz (servis edildiği bilinmiyor)
      t.update(schema.orderItems)
        .set({ status: 'servis' })
        .where(and(eq(schema.orderItems.orderId, o.id), inArray(schema.orderItems.status, ['yeni', 'hazirlaniyor', 'hazir'])))
        .run();
      const why = outcome === 'completed' ? 'sitede tamamlandı' : outcome === 'cancelled' ? 'sitede iptal edildi' : outcome === 'refunded' ? 'sitede iade edildi' : 'sitede tamamlandı, iptal edildi ya da süresi geçti';
      fx.audit(t, { action: 'online.gone', orderId: o.id, message: `Online sipariş #${o.extNo ?? o.no} siteden kalktı (${why})` });
      closed++;
      // Metin cihazlarda sakin bir ses ve bildirimle görünür (src/components/SiteInbox.tsx): yalnız sipariş numarası
      fx.emit({ topic: 'orders', kind: 'online.done', orderId: o.id, tableId: o.tableId ?? undefined, message: `Online sipariş #${o.extNo ?? o.no} siteden kalktı` });
      fx.emit({ topic: 'kitchen', kind: 'online.done', orderId: o.id });
    }
    // Daha önce kapanmış siparişin sonucu sonradan gelirse yazılır: iptal ve iade toplamdan düşer. Tamamlanmış sayılan
    // sipariş teslimden sonra sitede iptal ya da iade edilebilir (sitenin tam iadesi): o da yazılır, denetim kaydına düşer
    for (const [extId, outcome] of outcomes) {
      if (seen.has(extId)) continue;
      const undone = outcome === 'cancelled' || outcome === 'refunded';
      const changed = t
        .update(schema.orders)
        .set({ extOutcome: outcome, updatedAt: now })
        .where(
          and(
            eq(schema.orders.source, 'laffogato'),
            eq(schema.orders.extId, extId),
            eq(schema.orders.status, 'kapali'),
            undone ? or(isNull(schema.orders.extOutcome), eq(schema.orders.extOutcome, 'completed')) : isNull(schema.orders.extOutcome),
          ),
        )
        .returning({ id: schema.orders.id, no: schema.orders.no, extNo: schema.orders.extNo, extTotal: schema.orders.extTotal, total: schema.orders.total, dayId: schema.orders.dayId })
        .all();
      for (const o of changed) {
        if (!undone) continue;
        // Kapanmış günün Z'si dondurulmuştur (closeDay özeti saklar): düşüş yalnız Raporlar'da ve Uzaktan özette görünür
        const dayClosed = !!o.dayId && t.select({ closedAt: schema.businessDays.closedAt }).from(schema.businessDays).where(eq(schema.businessDays.id, o.dayId)).get()?.closedAt != null;
        fx.audit(t, {
          action: 'online.outcome',
          orderId: o.id,
          amount: o.extTotal ?? o.total,
          message: `Online sipariş #${o.extNo ?? o.no} sitede ${outcome === 'refunded' ? 'iade edildi' : 'iptal edildi'}; ${dayClosed ? "Raporlar'daki online toplamdan düştü, kapanmış günün Z'si değişmez" : 'online toplamdan düştü'}`,
        });
        // Kasa ekranının X'i ve patron özeti "Online (sitede ödendi)"yi yeniden okusun (tables/online.sync yalnız masa planını yeniler)
        fx.emit({ topic: 'cash', kind: 'online.outcome', orderId: o.id });
      }
    }
    return { created, updated, closed };
  });
  fx.emit({ topic: 'tables', kind: 'online.sync' });
  fx.flush();
  if (result.waiting) noteNoDay();
  else setSyncState('laffogato.orders', { ...(getSyncState<Record<string, unknown>>('laffogato.orders') ?? {}), lastSuccessAt: Date.now(), lastError: null, count: list.length, complete });
  return result;
}

export async function syncOnlineOrders() {
  try {
    // İstek gitmeden önceki an: yanıt beklenirken yerelde olan değişiklik listeden yenidir
    const requestedAt = Date.now();
    const { orders, complete, calls, closed } = await fetchPanelOrders();
    return upsertOnlineOrders(orders, complete, requestedAt, calls, closed);
  } catch (e) {
    setSyncState('laffogato.orders', { ...(getSyncState<Record<string, unknown>>('laffogato.orders') ?? {}), lastError: e instanceof Error ? e.message : String(e), lastErrorAt: Date.now() });
    throw e;
  }
}

/**
 * Sitenin başka şubeye ait dediği sipariş (aşama yazımı 409 `wrong_branch`): bu kasanın ekranından kalkar, toplama
 * girmez (`extOutcome: 'other'`), denetim kaydına düşer. Site şubeli olmadan önce çekilmiş başka şube siparişi içindir
 */
function closeOtherBranch(orderId: string, actorName: string) {
  const fx = new Effects();
  tx((t) => {
    const o = t.select().from(schema.orders).where(eq(schema.orders.id, orderId)).get();
    if (!o || o.status !== 'acik') return;
    const now = Date.now();
    t.update(schema.orders).set({ status: 'kapali', extStage: 'gone', extOutcome: 'other', closedAt: now, updatedAt: now }).where(eq(schema.orders.id, o.id)).run();
    t.update(schema.orderItems)
      .set({ status: 'servis' })
      .where(and(eq(schema.orderItems.orderId, o.id), inArray(schema.orderItems.status, ['yeni', 'hazirlaniyor', 'hazir'])))
      .run();
    fx.audit(t, { action: 'online.gone', orderId: o.id, severity: 'uyari', message: `Online sipariş #${o.extNo ?? o.no} başka şubenin (site bildirdi); ${actorName} ilerletmek isterken ekrandan kalktı` });
    fx.emit({ topic: 'orders', kind: 'online.done', orderId: o.id, tableId: o.tableId ?? undefined });
    fx.emit({ topic: 'kitchen', kind: 'online.done', orderId: o.id });
  });
  fx.flush();
}

export type StageAction = 'preparing' | 'ready' | 'delivered';
type SiteStage = PanelOrder['stage'];

/**
 * İnternetsiz yazılan aşamanın giden kutusu kaydı (site-outbox.ts `STAGE_KIND`, anahtar `stage:<site kimliği>`).
 * `from`: sitenin bilinen aşaması (ilk kuyruğa girişteki); `action`: kasada son basılan aşama. Aynı siparişin sonraki
 * aşaması öncekinin yerini alır, `from` kalır: site koşullu ilerlediği için son durum gerekirse iki adımda gider
 */
export interface QueuedStage {
  id: string;
  orderId: string;
  no: number | null;
  action: StageAction;
  from: SiteStage;
  actor: string;
  fulfillment: PanelOrder['fulfillment'] | null;
}

const STAGE_LABEL: Record<StageAction, string> = { preparing: 'Hazırlanıyor', ready: 'Hazır', delivered: 'Teslim edildi' };
const STAGE_RANK: Record<SiteStage, number> = { new: 0, preparing: 1, ready: 2 };
/** Aşamadan sonra sipariş bar ekranından kalkar mı (sitenin yanıtı `order: null`): teslim ve gel-al dışında hazır */
const leavesScreen = (action: StageAction, fulfillment: string | null) => action === 'delivered' || (action === 'ready' && fulfillment !== 'pickup');
/** Sitenin koşullu ilerlemesi (laffogato `panelStageMove`): bu aşamaya hangi aşamadan basılabilir */
const stageAllowed = (action: StageAction, from: SiteStage, fulfillment: string | null) =>
  action === 'preparing' ? from === 'new' : action === 'ready' ? from === 'new' || from === 'preparing' : from === 'ready' && fulfillment === 'pickup';

/**
 * Kuyruktaki aşamanın siteye gidiş adımları: sitenin bilinen aşamasından (`from`) son basılana. Gel-al siparişi
 * internetsizken hazır ve teslim edildiyse site önce "hazır"ı, sonra "teslim"i alır. Zaten geçilmiş aşama boş liste
 */
export function stageSteps(from: SiteStage, action: StageAction, fulfillment: string | null): StageAction[] {
  if (action === 'delivered') return from === 'ready' ? ['delivered'] : fulfillment === 'pickup' ? ['ready', 'delivered'] : [];
  return STAGE_RANK[from] < STAGE_RANK[action] ? [action] : [];
}

/** Bekleyen (gönderilmemiş) aşama yazımı olan siparişlerin site kimlikleri: çekim bunların aşamasına dokunmaz */
function queuedStageIds(t: Tx | DB): Set<string> {
  return new Set(
    t
      .select({ payload: schema.outbox.payload })
      .from(schema.outbox)
      .where(and(eq(schema.outbox.target, 'laffogato'), eq(schema.outbox.kind, STAGE_KIND), isNull(schema.outbox.sentAt)))
      .all()
      .map((r) => (r.payload as QueuedStage).id),
  );
}

/**
 * Aşamayı kasada uygular (sitenin yanıtı gelmiş gibi): hazırlanıyor ve gel-al siparişinin hazırı ekranda kalır,
 * öbürleri (masaya götürüldü, kuryeye verildi, teslim) siparişi kapatır
 */
function applyStageLocally(t: Tx, o: typeof schema.orders.$inferSelect, action: StageAction, now: number) {
  if (leavesScreen(action, o.extFulfillment ?? null)) {
    t.update(schema.orders).set({ status: 'kapali', extStage: 'done', closedAt: now, updatedAt: now }).where(eq(schema.orders.id, o.id)).run();
    t.update(schema.orderItems).set({ status: 'servis', servedAt: now }).where(eq(schema.orderItems.orderId, o.id)).run();
    return;
  }
  const stage: SiteStage = action === 'preparing' ? 'preparing' : 'ready';
  t.update(schema.orders).set({ extStage: stage, updatedAt: now }).where(eq(schema.orders.id, o.id)).run();
  t.update(schema.orderItems).set({ status: STAGE_STATUS[stage] }).where(eq(schema.orderItems.orderId, o.id)).run();
}

/**
 * İnternet yokken aşama: kasada hemen uygulanır, yazımı giden kutusuna girer (aynı siparişin bekleyeninin yerini alır,
 * sitenin bilinen aşaması korunur); internet gelince catch-up bir kez gönderir (`sendQueuedStage`)
 */
function queueStage(orderId: string, action: StageAction, actorName: string): { kuyrukta: true } {
  const fx = new Effects();
  const o = tx((t) => {
    const o = t.select().from(schema.orders).where(eq(schema.orders.id, orderId)).get();
    if (!o || o.source !== 'laffogato' || !o.extId) throw notFound('Online sipariş');
    const local: SiteStage = o.extStage === 'preparing' || o.extStage === 'ready' ? o.extStage : 'new';
    if (o.status !== 'acik' || !stageAllowed(action, local, o.extFulfillment ?? null)) throw conflict('Sipariş bu aşamada değil; ekranı yenileyin', 'stale');
    const key = `stage:${o.extId}`;
    const pending = t
      .select()
      .from(schema.outbox)
      .where(and(eq(schema.outbox.target, 'laffogato'), eq(schema.outbox.dedupeKey, key), isNull(schema.outbox.sentAt)))
      .get();
    const from = pending ? (pending.payload as QueuedStage).from : local;
    const now = Date.now();
    if (pending) t.delete(schema.outbox).where(eq(schema.outbox.id, pending.id)).run();
    const payload: QueuedStage = { id: o.extId, orderId: o.id, no: o.extNo ?? o.no, action, from, actor: actorName.slice(0, 80), fulfillment: o.extFulfillment ?? null };
    t.insert(schema.outbox).values({ target: 'laffogato', kind: STAGE_KIND, dedupeKey: key, payload, createdAt: now, nextAttemptAt: now }).run();
    applyStageLocally(t, o, action, now);
    fx.audit(t, { action: 'online.stage', orderId: o.id, message: `${actorName}: online sipariş #${o.extNo ?? o.no} → ${action} (site: kuyrukta, internet gelince gider)` });
    return o;
  });
  fx.emit({ topic: 'orders', kind: 'online.stage', orderId: o.id, tableId: o.tableId ?? undefined });
  fx.emit({ topic: 'kitchen', kind: 'online.stage', orderId: o.id });
  fx.emit({ topic: 'tables', kind: 'online.stage', tableId: o.tableId ?? undefined });
  // Üst çubuğun "N kayıt bekliyor"u her cihazda hemen sayar
  fx.emit({ topic: 'sync', kind: 'site.stage.queued' });
  fx.flush();
  return { kuyrukta: true };
}

/**
 * Siteye aşama yazar: preparing (hazırlanıyor), ready (hazır / masaya götürüldü / kuryeye verildi), delivered (gel-al
 * teslim). İnternet yokken (biliniyorsa istek hiç denenmez, kasiyer 8 sn beklemez; istek ağ hatası alırsa da) aşama
 * kasada uygulanır, yazımı giden kutusuna girer (`kuyrukta: true`). Aynı siparişin kuyrukta bekleyen aşaması varsa
 * yenisi de kuyruğa girer: site aşamaları sırayla alır
 */
export async function setOnlineStage(orderId: string, action: StageAction, actorName: string): Promise<{ kuyrukta?: true }> {
  requireSiteSigned();
  const o = db.select().from(schema.orders).where(eq(schema.orders.id, orderId)).get();
  if (!o || o.source !== 'laffogato' || !o.extId) throw notFound('Online sipariş');
  if (internetState().state === 'yok' || queuedStageIds(db).has(o.extId)) {
    const r = queueStage(o.id, action, actorName);
    // İnternet varsa (yalnız önceki aşama bekliyordu) kuyruk hemen gönderilir
    if (internetState().state !== 'yok') void flushSiteOutbox();
    return r;
  }
  const from = o.extStage === 'done' ? 'ready' : (o.extStage ?? 'new');
  let res: { status: number; json: unknown };
  try {
    res = await signedFetch(env.laffogatoPanelSecret, 'POST', new URL(`${env.laffogatoUrl}/api/panel/orders/stage`), {
      id: o.extId,
      action,
      from,
      actor: actorName.slice(0, 80),
      branch: siteBranch(),
    });
  } catch (e) {
    // Yanıt gelmedi: internet yok. Aşama kasada uygulanır, site internet gelince alır (istek ulaştıysa site 409 ile
    // aynı aşamayı söyler, gönderim tamam sayılır)
    if (isNetworkError(e)) return queueStage(o.id, action, actorName);
    throw e;
  }
  const { status, json } = res;
  // Başka şubenin siparişi (sitede şube, §2.3 "Şube"): yeniden denenmez, sipariş bu kasanın ekranından kalkar
  if (status === 409 && (json as { error?: unknown } | null)?.error === 'wrong_branch') {
    closeOtherBranch(o.id, actorName);
    throw conflict('Bu sipariş başka şubenin; bu kasanın ekranından kaldırıldı', 'wrong_branch');
  }
  if (status === 409) {
    await syncOnlineOrders().catch(() => undefined);
    throw conflict('Sipariş bu arada sitede değişti; ekran yenilendi', 'stale');
  }
  // Sitede yok ya da artık bar ekranı siparişi değil (iptal, iade): liste yeniden çekilir, sipariş "Siteden kalktı" kapanır
  if (status === 404) {
    await syncOnlineOrders().catch(() => undefined);
    throw new HttpError(404, 'Sipariş sitede bulunamadı; liste yenilendi', 'site_not_found');
  }
  if (status !== 200) throw new HttpError(502, `Site aşamayı kabul etmedi (HTTP ${status})`, 'site_stage');
  const next = (json as { order?: PanelOrder | null })?.order ?? null;
  const fx = new Effects();
  tx((t) => {
    const now = Date.now();
    if (next) {
      t.update(schema.orders).set({ extStage: next.stage, updatedAt: now }).where(eq(schema.orders.id, o.id)).run();
      t.update(schema.orderItems).set({ status: STAGE_STATUS[next.stage] }).where(eq(schema.orderItems.orderId, o.id)).run();
    } else {
      t.update(schema.orders).set({ status: 'kapali', extStage: 'done', closedAt: now, updatedAt: now }).where(eq(schema.orders.id, o.id)).run();
      t.update(schema.orderItems).set({ status: 'servis', servedAt: now }).where(eq(schema.orderItems.orderId, o.id)).run();
    }
    fx.audit(t, { action: 'online.stage', orderId: o.id, message: `${actorName}: online sipariş #${o.extNo} → ${action}` });
  });
  fx.emit({ topic: 'orders', kind: 'online.stage', orderId: o.id, tableId: o.tableId ?? undefined });
  fx.emit({ topic: 'kitchen', kind: 'online.stage', orderId: o.id });
  fx.emit({ topic: 'tables', kind: 'online.stage', tableId: o.tableId ?? undefined });
  fx.flush();
  return {};
}

/** Kuyruktaki aşamayı sitenin reddettiği metin (cihazlarda uyarı, denetim kaydı): "#10101 "Hazır" siteye yazılamadı: …" */
export const stageRejectedText = (q: Pick<QueuedStage, 'no' | 'action'>, why: string) =>
  `Online sipariş #${q.no ?? '?'}: "${STAGE_LABEL[q.action]}" siteye yazılamadı (${why}); kasadaki aşama sitenin durumuna döndü`;

/**
 * Kuyruktaki aşamayı site kabul etmedi (sipariş sitede iptal edildi, kapandı ya da başka aşamada): kayıt düşer, denetim
 * kaydına uyarı, cihazlarda bildirim; liste yeniden çekilir, kasadaki aşama sitenin durumuna döner
 */
function rejectQueuedStage(row: typeof schema.outbox.$inferSelect, q: QueuedStage, why: string) {
  const text = stageRejectedText(q, why);
  const fx = new Effects();
  tx((t) => {
    t.delete(schema.outbox).where(eq(schema.outbox.id, row.id)).run();
    const o = t.select({ id: schema.orders.id }).from(schema.orders).where(eq(schema.orders.id, q.orderId)).get();
    fx.audit(t, { action: 'online.stage_rejected', orderId: o?.id ?? null, severity: 'uyari', message: `${text}. Basan: ${q.actor}` });
  });
  fx.emit({ topic: 'orders', kind: SITE_EVENT.onlineStageRejected, orderId: q.orderId, message: text });
  fx.emit({ topic: 'sync', kind: 'site.stage.rejected' });
  fx.flush();
  void syncOnlineOrders().catch(() => undefined);
}

/** Siparişin giden kutusunda bekleyen aşama kaydı (yoksa null) */
function pendingStageRow(extId: string) {
  return (
    db
      .select()
      .from(schema.outbox)
      .where(and(eq(schema.outbox.target, 'laffogato'), eq(schema.outbox.dedupeKey, `stage:${extId}`), isNull(schema.outbox.sentAt)))
      .get() ?? null
  );
}

/**
 * Sitenin `order: null` ile verdiği 409 (sipariş bar ekranında değil): istek ulaşmış ve sipariş ekrandan kalkmış da
 * olabilir, sipariş sitede iptal ya da iade edilmiş de. Sitenin `closed` listesi söyler; söylemiyorsa (eski site,
 * sipariş listede yok) ulaşmış sayılır. null: liste alınamadı (yeniden denenir)
 */
async function closedOutcomeOf(extId: string): Promise<PanelClosed['outcome'] | 'yok' | null> {
  try {
    const { closed } = await fetchPanelOrders();
    return closed?.find((c) => c.id === extId)?.outcome ?? 'yok';
  } catch {
    return null;
  }
}

/** Gönderim turunun üst sınırı (adımlar ve sitenin söylediği aşamayla yeniden deneme): döngü olmasın */
const STAGE_ROUNDS = 6;

/**
 * Kuyruktaki aşamayı siteye gönderir (site-outbox.ts `sendDue`, internet gelince catch-up): sitenin bilinen aşamasından
 * son basılana adım adım (`stageSteps`), her adımdan sonra ilerleme kayda yazılır (yarıda kalan yeniden başlamaz).
 * Her adımdan önce siparişin güncel kaydı okunur: istek yoldayken aynı siparişe yeni aşama basıldıysa (`queueStage`
 * eskisini silip yenisini yazar) ilerleme yenisine yazılır ve son basılan gider. İstek ulaşmış ama yanıtı gelmemişse
 * site 409 ile siparişin bulunduğu aşamayı söyler: istenen aşamaya varmışsa adım tamamdır; sitenin aşaması kasanın
 * bildiğinden ilerideyse ve adım oradan basılabiliyorsa o aşamayla yeniden denenir. Ağ hatası, 5xx, 429 ve 401 (imza,
 * saat) yeniden denenir; sitenin açık reddi (iptal, iade, başka aşama) kasada görünür
 */
export async function sendQueuedStage(first: typeof schema.outbox.$inferSelect): Promise<'sent' | 'failed' | 'skip'> {
  const extId = (first.payload as QueuedStage).id;
  const current = () => pendingStageRow(extId);
  const retry = (why: string): 'failed' => {
    const row = current();
    if (!row) return 'failed';
    const attempts = row.attempts + 1;
    const wait = Math.min(6 * 3600_000, 60_000 * 2 ** Math.min(attempts, 8));
    db.update(schema.outbox).set({ attempts, lastError: `Site online siparişin aşamasını alamadı: ${why}`, nextAttemptAt: Date.now() + wait }).where(eq(schema.outbox.id, row.id)).run();
    return 'failed';
  };
  const reject = (why: string): 'failed' => {
    const row = current();
    if (row) rejectQueuedStage(row, row.payload as QueuedStage, why);
    return 'failed';
  };
  // Bu gönderimde sitenin vardığı bilinen aşama ve son tamamlanan adım
  let from: SiteStage | null = null;
  let lastDone: StageAction | null = null;
  for (let round = 0; round < STAGE_ROUNDS; round++) {
    const row = current();
    // Kayıt bu arada başka yoldan düştü (eski listede kalmıştı): gönderilecek bir şey yok
    if (!row) return round === 0 ? 'skip' : 'sent';
    let q = row.payload as QueuedStage;
    if (from && from !== q.from) {
      q = { ...q, from };
      db.update(schema.outbox).set({ payload: q }).where(eq(schema.outbox.id, row.id)).run();
    }
    const step: StageAction | undefined = lastDone === q.action ? undefined : stageSteps(q.from, q.action, q.fulfillment)[0];
    if (!step) {
      db.update(schema.outbox).set({ sentAt: Date.now(), lastError: null, attempts: row.attempts + 1 }).where(eq(schema.outbox.id, row.id)).run();
      return 'sent';
    }
    let res: { status: number; json: unknown };
    try {
      res = await signedFetch(env.laffogatoPanelSecret, 'POST', new URL(`${env.laffogatoUrl}/api/panel/orders/stage`), { id: q.id, action: step, from: q.from, actor: q.actor, branch: siteBranch() });
    } catch (e) {
      return retry(e instanceof Error ? e.message : String(e));
    }
    const error = (res.json as { error?: unknown } | null)?.error;
    // Adım tamam: ilerleme siparişin güncel kaydına yazılır (istek yoldayken yeni aşama basıldıysa yenisine)
    const advance = (stage: SiteStage): SiteStage => {
      const cur = current();
      if (cur) db.update(schema.outbox).set({ payload: { ...(cur.payload as QueuedStage), from: stage }, attempts: cur.attempts + 1 }).where(eq(schema.outbox.id, cur.id)).run();
      return stage;
    };
    if (res.status === 200) {
      from = advance(step === 'preparing' ? 'preparing' : 'ready');
      lastDone = step;
      continue;
    }
    if (res.status === 409 && error === 'wrong_branch') {
      const cur = current();
      if (cur) db.delete(schema.outbox).where(eq(schema.outbox.id, cur.id)).run();
      closeOtherBranch(q.orderId, q.actor);
      return 'failed';
    }
    if (res.status === 409) {
      const site = (res.json as { order?: PanelOrder | null } | null)?.order ?? null;
      if (site) {
        // Sipariş ekranda: bu adımın aşamasına (ya da ötesine) varmışsa adım tamam (önceki istek ulaşmıştı)
        if (!leavesScreen(step, q.fulfillment) && STAGE_RANK[site.stage] >= STAGE_RANK[step === 'preparing' ? 'preparing' : 'ready']) {
          from = advance(site.stage);
          lastDone = step;
          continue;
        }
        // Sitenin aşaması kasanın bildiğinden başka ama adım oradan basılabiliyor: sitenin aşamasıyla yeniden denenir
        if (site.stage !== q.from && stageAllowed(step, site.stage, q.fulfillment)) {
          from = site.stage;
          continue;
        }
        return reject('sipariş sitede başka bir aşamada');
      }
      // Sipariş bar ekranında değil: ekrandan kaldıran adımda istek ulaşmış olabilir; site iptal ya da iade dediyse ret
      if (!leavesScreen(step, q.fulfillment)) return reject('sipariş sitede iptal edilmiş ya da kapanmış');
      const outcome = await closedOutcomeOf(q.id);
      if (outcome === null) return retry('sipariş sitede ekranda değil, sonucu okunamadı');
      if (outcome === 'cancelled') return reject('sipariş sitede iptal edilmiş');
      if (outcome === 'refunded') return reject('sipariş sitede iade edilmiş');
      from = advance('ready');
      lastDone = step;
      continue;
    }
    if (res.status === 404) return reject('sipariş sitede bulunamadı; iptal ya da iade edilmiş olabilir');
    if (res.status === 400 || res.status === 403 || res.status === 413 || res.status === 422) return reject(`site kabul etmedi, HTTP ${res.status}`);
    return retry(`HTTP ${res.status}`);
  }
  return retry('aşama siteyle uzlaşmadı');
}

/**
 * Sitenin sonucu (shared/tukendi.ts; arayüz de aynı türü okur). `kuyrukta`: siteye ulaşılamadı (internet yok, site
 * 5xx/429); yazım giden kutusunda, internet gelince gider
 */
export type { SiteQueueReason, SiteWrite };
type ProductRow = typeof schema.products.$inferSelect;

/**
 * Siteye bağlı üründe Satışta bilgisini siteye yazar (site Satışta bilgisinin sahibi). 2xx gelmezse ya da siteye
 * ulaşılamazsa 502 atar: çağıran yerelde de değiştirmez. `queueOffline`: siteye ulaşılamazsa (ağ hatası, zaman aşımı,
 * 5xx, 429) atmaz, `kuyrukta` döner; çağıran yerelde uygular, yazımı giden kutusuna koyar. İnternetin olmadığı zaten
 * biliniyorsa istek hiç denenmez: kasiyer her dokunuşta 8 sn'lik zaman aşımını beklemez. Sitenin açık reddi (4xx) her
 * durumda 502. Bağlı değilse, adres ya da anahtar yoksa istek gitmez, sonuç bunu söyler.
 */
export async function writeSiteAvailability(p: Pick<ProductRow, 'siteMenuId'>, active: boolean, actorName: string, opts: { queueOffline?: boolean } = {}): Promise<SiteWrite> {
  if (!p.siteMenuId) return 'bagli_degil';
  if (!siteLinked()) return 'baglanti_yok';
  if (!configured()) return 'anahtar_yok';
  // Son dış istek ağ hatası aldı: internetin dönüşü TCP denemesiyle ya da başka bir isteğin yanıtıyla anlaşılır, giden
  // kutusu o zaman gönderir (server/sync/catch-up.ts). Siteye yeni bir istek gitmez (AGENTS.md kural 6)
  if (opts.queueOffline && internetState().state === 'yok') return 'kuyrukta';
  const res = await signedFetch(env.laffogatoPanelSecret, 'POST', new URL(`${env.laffogatoUrl}/api/panel/menu`), { id: p.siteMenuId, isActive: active, actor: actorName.slice(0, 80), branch: siteBranch() }).catch(() => null);
  // İnternet yok ya da site geçici olarak yanıt vermiyor: çağıran isterse yazım kuyruğa girer (kalıcı ret girmez)
  const offline = !res || res.status >= 500 || res.status === 429;
  if (offline && opts.queueOffline) return 'kuyrukta';
  if (!res) throw new HttpError(502, "Siteye ulaşılamadı; AsilPOS'ta da değiştirilmedi. İnternet gelince yeniden deneyin", 'site_menu');
  // Site kalemi menüden kaldırmış: AsilPOS açamaz, yalnız sitenin paneli menüye geri koyar (laffogato'nun kasa belgesi,
  // shared/eski-adlar.ts SITE_BELGESI)
  if (res.status === 409 && (res.json as { error?: unknown } | null)?.error === 'site_closed') {
    throw new HttpError(409, "Site bu ürünü menüden kaldırmış; AsilPOS'tan açılamaz. sitenin panelinde menüye geri koyun", 'site_closed');
  }
  // Kalem bu şubenin menüsünde değil (site S3b): kasanın anahtarı bu şubede açamaz, Asil yönetim paneli ekler
  if (res.status === 409 && (res.json as { error?: unknown } | null)?.error === 'not_listed') {
    throw new HttpError(409, `${NOT_LISTED_TEXT}; AsilPOS'ta da değiştirilmedi`, 'not_listed');
  }
  if (res.status !== 200) throw new HttpError(502, `Site Satışta bilgisini kabul etmedi (HTTP ${res.status}); AsilPOS'ta da değiştirilmedi`, 'site_menu');
  return 'guncellendi';
}

/**
 * Ürünü Tükendi / Satışa açık yapar. Siteye bağlı üründe önce site güncellenir, 2xx gelince yerelde kaydedilir.
 * Siteye ulaşılamazsa (internet yok: ağ hatası, zaman aşımı; ya da site 5xx/429) beklemez: yerelde hemen geçerli,
 * yazım giden kutusuna girer (`kuyrukta`, `neden`), internet gelince sırayla ve bir kez gider. Aynı ürünün bekleyen
 * yazımı varsa yenisi onun yerini alır: siteye son istenen durum gider. Site açıkça reddederse (4xx) 502, yerelde de
 * değişmez. Anahtar yoksa yalnız AsilPOS'ta değişir ve bu bildirilir. Tükendi kilidi: sitenin kapattığı ürünü
 * ("Sitede satışta değil", `soldOutBy = 'site'`) kasiyer internet olsa da olmasa da açamaz; menü yetkisi olan
 * (`manager`) açar, denetim kaydına "sitede kapatılmıştı" diye düşer.
 */
export function setAvailability(productId: string, active: boolean, actor: { name: string; manager: boolean }): Promise<AvailabilityResultDTO> {
  return withSiteMenuLock(async () => {
    const p = db.select().from(schema.products).where(eq(schema.products.id, productId)).get();
    if (!p) throw notFound('Ürün');
    // Şubenin menüsünden kaldırılan ürün (K8) kasadan satışa açılmaz: menüye geri konunca eşitleme kendisi açar
    if (active && p.extRemovedAt != null) throw new HttpError(409, `${p.name} bu şubenin menüsünden kaldırıldı; Asil yönetim panelinde menüye geri konunca kasaya kendiliğinden gelir`, 'removed');
    const siteClosed = active && !p.active && p.soldOutBy === 'site';
    if (siteClosed && !actor.manager) throw new HttpError(403, `${p.name} sitede satışta değil; yalnız menü yetkisi olan biri satışa açabilir`, 'site_closed');
    // İnternet kesikken elle Tükendi / Satışa aç beklemez: yerelde hemen geçerli, siteye giden kutusundan gider
    const site = await writeSiteAvailability(p, active, actor.name, { queueOffline: true });
    // Ağ hatası interneti "yok" yazar (server/lib/signature.ts); yanıt gelen 5xx/429 "var": kasiyere "internet yok"
    // denmez, "site yanıt vermiyor" denir
    const neden: SiteQueueReason | undefined = site === 'kuyrukta' ? (internetState().state === 'yok' ? 'internet' : 'site') : undefined;
    const fx = new Effects();
    tx((t) => {
      t.update(schema.products)
        .set({ active, soldOutBy: active ? null : TUKENDI_KASA, portionsLeft: active && p.portionsLeft === 0 ? null : p.portionsLeft, updatedAt: Date.now() })
        .where(eq(schema.products.id, productId))
        .run();
      // Kuyruktaki yazım aynı ürünün bekleyen yazımının yerini alır. Siteye doğrudan yazıldıysa (ya da siteye hiç
      // gitmeyecekse) bekleyen yazım eskidi, iki yönde de düşer: site aynı değişikliği iki kez almaz
      if (site === 'kuyrukta') enqueueSiteAvailability(t, p, active, actor.name);
      else dropSiteSoldOut(t, p.siteMenuId);
      fx.audit(t, {
        action: active ? 'product.available' : 'product.sold_out',
        entity: 'product',
        entityId: productId,
        message: `${actor.name}: ${p.name} ${active ? 'satışa açıldı' : 'tükendi'}${siteClosed ? ' (sitede kapatılmıştı)' : ''}${site === 'guncellendi' ? ' (site ve uygulama da güncellendi)' : site === 'kuyrukta' ? ` (site: kuyrukta, ${neden === 'internet' ? 'internet yok' : 'site yanıt vermedi'})` : ''}`,
      });
    });
    fx.emit({ topic: 'menu', kind: active ? 'product.available' : 'product.sold_out' });
    if (site === 'guncellendi') fx.emit({ topic: 'sync', kind: 'site.menu.written' });
    // Bekleyen yazım: üst çubuğun "İnternet yok · N kayıt bekliyor"u ve Entegrasyon her cihazda hemen sayar (gönderim
    // tetiklenmez: site az önce yanıt vermedi, internet gelince catch-up gönderir)
    if (site === 'kuyrukta') fx.emit({ topic: 'sync', kind: 'site.menu.queued' });
    fx.flush();
    return neden ? { site, neden } : { site };
  });
}

/**
 * Porsiyonu doldurulan kapalı ürünü açar: siteye bağlıysa önce site, sonra çağıranın yerel yazımı (`apply`, tek
 * işlem). Yalnız yerelde açılan ürünü sitenin sonraki senkronu yeniden kapatırdı. Siteye ulaşılamazsa (internet yok,
 * site 5xx/429; internetin olmadığı biliniyorsa istek hiç denenmez) ürün kasada açılır, sitenin yazımı giden kutusuna
 * girer (`kuyrukta`: çağıran işleminde `enqueueSiteAvailability` yazar), internet gelince gider. Sitenin açık reddi
 * (4xx) 502, yerelde de değişmez.
 */
export function reopenWithSite<T>(p: ProductRow, actorName: string, apply: (site: SiteWrite) => T): Promise<T> {
  return withSiteMenuLock(async () => {
    const site = await writeSiteAvailability(p, true, actorName, { queueOffline: true });
    const result = apply(site);
    if (site === 'guncellendi' || site === 'kuyrukta') {
      const fx = new Effects();
      fx.emit({ topic: 'sync', kind: site === 'guncellendi' ? 'site.menu.written' : 'site.menu.queued' });
      fx.flush();
    }
    return result;
  });
}

// ─── Zamanlayıcı ────────────────────────────────────────────────────────────

/**
 * Sürüm sinyali çalışırken de, gün açıkken en geç bu aralıkla tam çekim: sinyali kaçan bir değişiklik ya da süresi
 * dolup listeden sessizce düşen sipariş (sitede yazım olmaz, sinyal değişmez) kalmasın. Gece (açık gün yokken)
 * yalnız sinyal sorulur: sinyal sitenin veritabanına gitmez, güvenlik çekimi giderdi.
 */
export const ORDERS_SAFETY_PULL_MS = 15 * 60_000;
/** Sinyal yokken (eski site) tam çekim aralığı: imzalı uçlara 5 dakikadan sık otomatik istek yok (AGENTS.md kural 6) */
const ORDERS_FALLBACK_PULL_MS = 5 * 60_000;
/** Başarısız çekimden sonra yeniden deneme: ilki bir sonraki turda (20 sn), sonra katlanarak, en çok 5 dk arayla */
const RETRY_FIRST_MS = 20_000;
/**
 * Gece (açık gün yokken) tur en sık bu aralıkla: sinyal 20 sn yerine 3 dakikada bir sorulur (kasa bilgisayarı ve site
 * gece boşuna çalışmasın). Gün açılınca hemen ve yeniden 20 sn'de bir (`onlineOrdersDayOpened`)
 */
export const NIGHT_TICK_MS = 3 * 60_000;

let lastVersion: string | null = null;
/** Sitenin menü işareti (`menu`; laffogato pub:menu): değişince fiyat ya da Satışta sitede değişti, menü hemen eşitlenir */
let lastMenuMarker: string | null = null;
let versionSupported = true;
let lastFullPull = 0;
let pullFailures = 0;
let retryAt = 0;
/** Son turun anı (gece seyrekliği için) */
let lastTick = 0;
/** Gün açıldı: sonraki tur sinyal değişmemiş olsa da bir kez çeker */
let pullSoon = false;
let inflight: Promise<void> | null = null;

/**
 * Sinyalin son okunan menü işareti (yoksa null: eski site ya da henüz okunmadı). Değişince menü eşitlemesi herkese açık
 * menüyü bu değerle (`&m=`) okur: CDN'in eski kopyası atlanır (server/jobs.ts `onSiteMenuChanged`)
 */
export const siteMenuMarker = () => lastMenuMarker;

/** Testler için: zamanlayıcının belleğini sıfırlar */
export function resetOnlineTimer() {
  lastVersion = null;
  versionSupported = true;
  lastFullPull = 0;
  pullFailures = 0;
  retryAt = 0;
  lastTick = 0;
  pullSoon = false;
}

/**
 * Tam çekim. Sürüm yalnız çekim başarılıysa ve siparişler bir güne yazılabildiyse kaydedilir: başarısız çekim ya da
 * hiç iş günü yokken gelen liste sonraki turda yeniden denenir, sipariş kaybolmaz
 */
async function pull(now: number, version: string | null) {
  lastFullPull = now;
  pullSoon = false;
  let waiting = false;
  try {
    waiting = !!(await syncOnlineOrders()).waiting;
  } catch (e) {
    pullFailures++;
    retryAt = now + Math.min(ORDERS_FALLBACK_PULL_MS, RETRY_FIRST_MS * 2 ** (pullFailures - 1));
    throw e;
  }
  pullFailures = 0;
  retryAt = 0;
  if (version && !waiting) lastVersion = version;
}

/**
 * 20 sn'de bir çağrılır. Sürüm sinyali varsa değişince çeker (gece de: sinyal veritabanına gitmez), gün açıkken
 * ayrıca 15 dk'da bir güvenlik çekimi yapar; sinyal yoksa en çok 5 dk'da bir çeker. Gece (açık gün yokken) tur en sık
 * 3 dakikada bir. Hiç iş günü yokken (ilk kurulum) istek gitmez: sipariş yazılacak gün yok, durum "Gün açılmadı" der,
 * gün açılınca çekilir. Aynı sinyal karaoke işaretini de taşır: "Online siparişleri çek" kapalıyken sipariş çekilmez ama
 * sinyal, sitedeki karaoke rezervasyonları için gün açıkken okunmaya devam eder (§2.4; sinyal sitenin veritabanına
 * gitmez, kural 6'nın istisnası). Menü işareti için de: menü otomatik eşitleniyorsa gün açıkken okunur. Asil yönetim
 * panelinin menü işareti (`panel`, tetik A; server/sync/panel-menu.ts `panelMenuTetik`) de aynı yanıtta: kasa menüyü
 * panelden alıyorsa (`karma`, `panel`) gün açıkken okunur. Masa çağrıları sipariş listesiyle gelir (`calls`): ayrı istek yok.
 */
export function onlineOrdersTick(): Promise<void> {
  if (!configured()) return Promise.resolve();
  const ordersOn = getSettings().onlineOrdersSync;
  const dayOpen = !!getOpenDay(db);
  // Menü işareti de bu sinyalle gelir: online sipariş ve karaoke kapalı olsa da gün açıkken menü otomatik eşitleniyorsa
  // okunur, sitede değişen fiyat 15 dakikalık yoklamayı beklemez (sinyal sitenin veritabanına gitmez, kural 6 istisnası)
  const menuWatch = getSettings().menuAutoSync && dayOpen;
  // Panelin menü işareti (tetik A): kip `site` iken okunmaz, sinyal yalnız bunun için sorulmaz
  const panelWatch = dayOpen && panelMenuKipi() !== 'site';
  if (!ordersOn && !(siteKaraokeOn() && dayOpen) && !menuWatch && !panelWatch) return Promise.resolve();
  if (inflight) return inflight;
  const now = Date.now();
  if (!dayOpen && now - lastTick < NIGHT_TICK_MS) return Promise.resolve();
  if (!hasAnyDay()) {
    noteNoDay();
    return Promise.resolve();
  }
  lastTick = now;
  inflight = (async () => {
    // Aynı yanıttaki karaoke işareti (laffogato F1; eski sitede yok): sipariş çekimi başarısız olsa da karaokeye gider
    let karaoke: unknown;
    try {
      if (versionSupported) {
        // Sinyal şubenin (laffogato #298): şube adı sorguda, imzanın içinde. Söylenmezse site anahtarın ilk şubesini
        // varsayar; sitede birden çok AsilPOS şubesi olunca başka şubenin işaretini okurduk
        const versionUrl = new URL(`${env.laffogatoUrl}/api/pos/orders/version`);
        versionUrl.searchParams.set('branch', siteBranch());
        const { status, json } = await signedFetch(env.laffogatoPanelSecret, 'GET', versionUrl);
        const v = (json as { version?: unknown } | null)?.version;
        if (status === 200) {
          karaoke = (json as { karaoke?: unknown } | null)?.karaoke;
          // Menü işareti (eski sitede yok): sitede ya da panelde fiyat / Satışta değişince 15 dk'lık yoklama beklenmez
          const menu = (json as { menu?: unknown } | null)?.menu;
          if (typeof menu === 'string' && menu) {
            const changed = lastMenuMarker !== null && menu !== lastMenuMarker;
            // Önce yazılır: olay eşzamanlı dinlenir, zamanlayıcı yeni işareti okur (işarete bağlı adres, `siteMenuMarker`)
            lastMenuMarker = menu;
            if (changed) new Effects().emit({ topic: 'sync', kind: 'site.menu.changed' }).flush();
          }
          // Panelin menü işareti (tetik A; eski sitede yok, alan yoksa bir şey olmaz): değişince panelin menü ucu koşullu
          // çekilir. Çekim bu turu beklemez, hatası dışarı çıkmaz
          void panelMenuTetik('site', (json as { panel?: unknown } | null)?.panel);
        }
        if (status === 404) versionSupported = false;
        else if (status === 200 && typeof v === 'string' && v) {
          const safety = now - lastFullPull >= ORDERS_SAFETY_PULL_MS && dayOpen;
          if (ordersOn && (v !== lastVersion || safety || pullSoon) && now >= retryAt) await pull(now, v);
          return;
        }
        // Sinyal okunamadı (5xx, bozuk gövde): 5 dk'lık yedek çekmeye düşer
      }
      if (ordersOn && (now - lastFullPull >= ORDERS_FALLBACK_PULL_MS || pullSoon) && now >= retryAt) await pull(now, null);
    } catch (e) {
      console.warn('[online] siparişler alınamadı:', e instanceof Error ? e.message : e);
    } finally {
      // Karaoke: işaret değişince ya da iş günü dönünce, en sık 5 dakikada bir (asla atmaz)
      await siteKaraokeTick(karaoke, now);
    }
  })().finally(() => {
    inflight = null;
  });
  return inflight;
}

/**
 * Gün açıldı ya da yeniden açıldı (server/routes/cash.ts): gecenin seyrek turu biter, bir tur hemen döner ve sinyal
 * değişmemiş olsa da bir kez çeker (gün yokken bekleyen siparişler, gece gelen çağrılar). Kullanıcı eylemiyle tek
 * istek; zamanlayıcı kapalıyken (`ASILPOS_NO_JOBS`, testler) hiçbir şey yapmaz.
 */
export function onlineOrdersDayOpened(): Promise<void> {
  if (posEnv(process.env, 'NO_JOBS') === '1' || !configured() || !getSettings().onlineOrdersSync) return Promise.resolve();
  lastTick = 0;
  pullSoon = true;
  return onlineOrdersTick();
}

/** "Yenile" düğmesi: en sık 30 sn'de bir gerçek çekme */
export async function refreshOnlineOrders() {
  requireSiteSigned();
  const now = Date.now();
  if (now - lastFullPull < 30_000) return { skipped: true };
  lastFullPull = now;
  return syncOnlineOrders();
}

/**
 * Cihazların çalacağı online siparişler (`GET /api/sync/alerts`, src/components/SiteInbox.tsx): açık, sitede hâlâ "yeni"
 * aşamada (bar başlamadı) ve ödemesi son 4 saatte; planlı sipariş planlı saatinden 30 dakika öncesinden 4 saat sonrasına
 * dek (`dueAt`, `onlineDueAt`). Yalnız yerel veritabanını okur, siteye istek atmaz; liste var olan sipariş çekiminden
 * gelir (§2.3). Site bağlantısı yoksa boş.
 */
export function onlineAlertsView(now = Date.now()): OnlineAlertDTO[] {
  if (!configured()) return [];
  const since = now - ONLINE_ALERT_MAX_AGE_MS;
  return db
    .select({
      id: schema.orders.id,
      no: schema.orders.no,
      extNo: schema.orders.extNo,
      label: schema.orders.extLabel,
      fulfillment: schema.orders.extFulfillment,
      tableId: schema.orders.tableId,
      openedAt: schema.orders.openedAt,
      scheduledFor: schema.orders.scheduledFor,
    })
    .from(schema.orders)
    .where(and(eq(schema.orders.source, 'laffogato'), eq(schema.orders.status, 'acik'), eq(schema.orders.extStage, 'new'), or(gte(schema.orders.openedAt, since), isNotNull(schema.orders.scheduledFor))))
    .orderBy(asc(schema.orders.openedAt))
    .all()
    .map((o) => ({ orderId: o.id, no: o.extNo ?? o.no, label: o.label ?? '', table: o.fulfillment === 'table', tableId: o.tableId, openedAt: o.openedAt, dueAt: onlineDueAt(o.openedAt, o.scheduledFor), scheduledFor: o.scheduledFor }))
    .filter((o) => o.dueAt >= since);
}

export function onlineStatus() {
  return {
    configured: configured(),
    enabled: getSettings().onlineOrdersSync,
    versionSignal: versionSupported,
    state: getSyncState<Record<string, unknown>>('laffogato.orders'),
    open: configured()
      ? db.select({ n: schema.orders.id }).from(schema.orders).where(and(eq(schema.orders.source, 'laffogato'), inArray(schema.orders.status, ['acik']))).all().length
      : 0,
    /** Siteye bildirilemeyen ya da sitenin reddettiği Satışta yazımları (porsiyon sayacı; giden kutusu) */
    soldOutPush: siteOutboxStatus(),
    /** Masa QR kodlarının siteye gidişi (docs/03-ENTEGRASYON.md §2.3 "Masa QR"); anahtar yokken null */
    tablesPush: siteTablesPushStatus(),
  };
}
