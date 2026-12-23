import { and, count, desc, eq, gte, inArray, isNotNull, lt, lte, or, sql } from 'drizzle-orm';
import { CLOSED_PAGE_DEFAULT, CLOSED_PAGE_MAX, CLOSED_RANGE_MAX_DAYS, type ClosedOrderDetailDTO, type ClosedOrderRow, type ClosedOrdersDTO, KITCHEN_HISTORY_MAX } from '@shared/history';
import { ORDER_TYPE_LABEL } from '@shared/labels';
import { fisDili } from '@shared/profil';
import { matchesTerms, matchesTermsOrTotal, searchTerms } from '@shared/search';
import { addDays, currentBusinessDate } from '@shared/time';
import type { KitchenTicket } from '@shared/types';
import { type DB, schema, type Tx } from '../db/client';
import { type AuthUser, blindOrder, can, requirePermission, seesCashNumbers } from '../lib/auth';
import { bad, ileti, notFound } from '../lib/http';
import { kasaProfili } from '../lib/profil';
import { kasadaEkAcik } from '../lib/profil-kapisi';
import { satirAdlari } from './cesit-adi';
import { degisimNumarasi } from './degisim';
import { orderToDTO, userNameMap } from './dto';
import { kitchenItemOf, kitchenTicketOf, orderLabel } from './floor';
import { getOpenDay } from './orders';

const { orders, orderItems } = schema;

// ─── Bar geçmişi ─────────────────────────────────────────────────────────────

/**
 * Bar ekranının Geçmiş görünümü: açık günün hazırlanmış ve teslim edilmiş fişleri (adisyon + gönderim), en son hazır
 * olan üstte, en çok 100 fiş. Gün sonu alınınca boşalır (açık gün yoksa boş): dünün fişi bugüne karışmaz. Arama günün
 * bütün fişlerinde yapılır (sipariş no, masa ya da tür, müşteri adı, ürün adı), yine en çok 100 sonuç.
 *
 * Kasanın siparişinde hazır anı kaleme yazılır. Sitenin siparişi kendi akışında ilerler (hazır anı yazılmaz, hazırlama
 * raporuna girmez): fişi son hareketinin anıyla sıralanır, hazır saati boş gelir. Siteden kalkan (iptal, süresi geçen)
 * sipariş hazırlanmış sayılmaz.
 */
export function kitchenHistory(t: Tx | DB, opts: { stationId?: string | null; q?: string | null; limit?: number } = {}): KitchenTicket[] {
  const day = getOpenDay(t);
  if (!day) return [];
  const limit = Math.min(Math.max(1, opts.limit ?? KITCHEN_HISTORY_MAX), KITCHEN_HISTORY_MAX);
  const done = and(
    eq(orders.dayId, day.id),
    inArray(orders.status, ['acik', 'kapali']),
    eq(orderItems.held, false),
    eq(orderItems.voided, false),
    inArray(orderItems.status, ['hazir', 'servis']),
    opts.stationId ? eq(orderItems.stationId, opts.stationId) : isNotNull(orderItems.stationId),
    or(isNotNull(orderItems.readyAt), isNotNull(orderItems.servedAt), and(eq(orders.source, 'laffogato'), sql`coalesce(${orders.extStage}, '') <> 'gone'`)),
  );
  /** Kalemin "bitti" anı: hazır, yoksa teslim, o da yoksa (site akışı) adisyonun son hareketi */
  const doneAt = sql<number>`coalesce(${orderItems.readyAt}, ${orderItems.servedAt}, ${orders.updatedAt})`;
  const tableNames = new Map(t.select({ id: schema.tables.id, name: schema.tables.name }).from(schema.tables).all().map((x) => [x.id, x.name]));
  const terms = searchTerms(opts.q);

  let keys: { orderId: string; batch: number }[];
  if (!terms.length) {
    const latest = sql<number>`max(${doneAt})`;
    keys = t
      .select({ orderId: orderItems.orderId, batch: orderItems.batch, at: latest })
      .from(orderItems)
      .innerJoin(orders, eq(orders.id, orderItems.orderId))
      .where(done)
      .groupBy(orderItems.orderId, orderItems.batch)
      .orderBy(desc(latest))
      .limit(limit)
      .all();
  } else {
    // Arama günün bütün fişlerinde: yalnız aranan alanlar okunur, Türkçe harfe duyarsız süzgeç bellekte (`foldTr`)
    const slim = t
      .select({
        orderId: orderItems.orderId,
        batch: orderItems.batch,
        name: orderItems.name,
        at: doneAt,
        no: orders.no,
        extNo: orders.extNo,
        type: orders.type,
        source: orders.source,
        tableId: orders.tableId,
        numarator: orders.numarator,
        deliveryName: orders.deliveryName,
        extLabel: orders.extLabel,
        platform: orders.platform,
        platformCode: orders.platformCode,
      })
      .from(orderItems)
      .innerJoin(orders, eq(orders.id, orderItems.orderId))
      .where(done)
      .all();
    const found = new Map<string, { orderId: string; batch: number; at: number; text: string }>();
    for (const r of slim) {
      const key = `${r.orderId}:${r.batch}`;
      const hit = found.get(key);
      if (hit) {
        hit.at = Math.max(hit.at, r.at);
        hit.text += ` ${r.name}`;
        continue;
      }
      const no = r.source === 'laffogato' ? (r.extNo ?? r.no) : r.no;
      const label = orderLabel(r, r.tableId ? tableNames.get(r.tableId) : null);
      found.set(key, { orderId: r.orderId, batch: r.batch, at: r.at, text: `${no} ${label} ${ORDER_TYPE_LABEL[r.type] ?? ''} ${r.source === 'laffogato' ? 'online' : ''} ${r.deliveryName ?? ''} ${r.name}` });
    }
    keys = [...found.values()]
      .filter((f) => matchesTerms(f.text, terms))
      .sort((a, b) => b.at - a.at)
      .slice(0, limit);
  }
  if (!keys.length) return [];

  const wanted = new Set(keys.map((k) => `${k.orderId}:${k.batch}`));
  const rows = t
    .select({ item: orderItems, order: orders })
    .from(orderItems)
    .innerJoin(orders, eq(orders.id, orderItems.orderId))
    .where(and(done, inArray(orderItems.orderId, [...new Set(keys.map((k) => k.orderId))])))
    .orderBy(orderItems.sentAt, orderItems.id)
    .all()
    .filter((r) => wanted.has(`${r.order.id}:${r.item.batch}`));

  const names = userNameMap(t);
  const tickets = new Map<string, { ticket: KitchenTicket; at: number; readyBy: Set<string>; servedBy: Set<string> }>();
  for (const { item, order } of rows) {
    const key = `${order.id}:${item.batch}`;
    let entry = tickets.get(key);
    if (!entry) {
      entry = { ticket: kitchenTicketOf(order, item, key, names, tableNames), at: 0, readyBy: new Set(), servedBy: new Set() };
      tickets.set(key, entry);
    }
    entry.ticket.items.push({ ...kitchenItemOf(item), servedAt: item.servedAt });
    entry.at = Math.max(entry.at, item.readyAt ?? item.servedAt ?? order.updatedAt);
    if (item.readyBy && names.has(item.readyBy)) entry.readyBy.add(names.get(item.readyBy)!);
    if (item.status === 'servis' && item.servedBy && names.has(item.servedBy)) entry.servedBy.add(names.get(item.servedBy)!);
  }
  return [...tickets.values()]
    .sort((a, b) => b.at - a.at)
    .map(({ ticket, readyBy, servedBy }) => {
      const readyAts = ticket.items.map((i) => i.readyAt).filter((x): x is number => x != null);
      const allServed = ticket.items.every((i) => i.status === 'servis');
      const servedAts = ticket.items.map((i) => i.servedAt).filter((x): x is number => x != null);
      return {
        ...ticket,
        history: {
          readyAt: readyAts.length ? Math.max(...readyAts) : null,
          servedAt: allServed && servedAts.length ? Math.max(...servedAts) : null,
          readyBy: readyBy.size ? [...readyBy].join(', ') : null,
          servedBy: servedBy.size ? [...servedBy].join(', ') : null,
        },
      };
    });
}

// ─── Kapanan adisyonlar ──────────────────────────────────────────────────────

/** Siparişler ekranını açabilen (sipariş alan, ödeme alan, paketi yöneten) ya da raporu gören kapananları listeler */
export function requireClosedOrders(user: AuthUser) {
  if (!can(user, 'siparis.al') && !can(user, 'odeme.al') && !can(user, 'paket.yonet') && !can(user, 'rapor.gor')) requirePermission(user, 'siparis.al');
}

/**
 * Listelenecek iş günleri. Bugün: açık gün, yoksa şu anın iş günü tarihini taşıyan (bugün kapanmış) günler. Başka bir
 * tarih rapor yetkisi ister (`rapor.gor`): personel yalnız bugünü görür, dünün kapananlarına bakıp ciro çıkaramaz.
 */
function closedDays(t: Tx | DB, user: AuthUser, date?: string | null): { ids: string[]; date: string; today: string } {
  const now = todayDays(t);
  const wanted = date ?? now.today;
  if (wanted !== now.today) requirePermission(user, 'rapor.gor');
  return { ids: wanted === now.today ? now.ids : todayDays(t, wanted).ids, date: wanted, today: now.today };
}

/**
 * Günler arası aralığın iş günleri (`from`–`to`, iş günü tarihleri, ikisi de dahil) ve her günün tarihi. Aralık her
 * istekte rapor yetkisi ister (`rapor.gor`; aralık bugünün tek günü olsa da): personel yalnız bugünü görür. Kurallar:
 * `date` ile birlikte verilmez, `from` ve `to` birlikte verilir, from ≤ to ≤ bugün, en çok CLOSED_RANGE_MAX_DAYS gün
 * (400, sözlükte). Bugünü kapsayan aralıkta bugünün günleri (açık gün dahil) `todayDays`'inkiler
 */
function closedRange(
  t: Tx | DB,
  user: AuthUser,
  opts: { date?: string | null; from?: string | null; to?: string | null },
): { ids: string[]; dayOf: Map<string, string>; from: string; to: string; today: string } {
  if (opts.date) throw bad(ileti('hata.closed_range_with_date'), 'closed_range_with_date');
  requirePermission(user, 'rapor.gor');
  if (!opts.from || !opts.to) throw bad(ileti('hata.closed_range_incomplete'), 'closed_range_incomplete');
  const { from, to } = opts;
  const now = todayDays(t);
  if (from > to) throw bad(ileti('hata.closed_range_reversed'), 'closed_range_reversed');
  if (to > now.today) throw bad(ileti('hata.closed_range_future'), 'closed_range_future');
  if (addDays(from, CLOSED_RANGE_MAX_DAYS - 1) < to) throw bad(ileti('hata.closed_range_too_long', { gun: CLOSED_RANGE_MAX_DAYS }), 'closed_range_too_long');
  const D = schema.businessDays;
  const days = t.select({ id: D.id, date: D.date }).from(D).where(and(gte(D.date, from), lte(D.date, to))).all();
  const dayOf = new Map(days.map((d) => [d.id, d.date]));
  if (to === now.today) for (const id of now.ids) if (!dayOf.has(id)) dayOf.set(id, now.today);
  return { ids: [...dayOf.keys()], dayOf, from, to, today: now.today };
}

/**
 * Bugünün iş günleri: açık gün, yoksa (ya da ek olarak) şu anın iş günü tarihini taşıyan günler. `GET /orders` ve
 * `/orders/:id` personelin bugünün dışına çıkmasını bununla keser (kapanan adisyonların ayrı ucuyla aynı kural)
 */
export function todayDays(t: Tx | DB, date?: string): { ids: string[]; today: string } {
  const open = getOpenDay(t);
  const today = currentBusinessDate(open?.date);
  const wanted = date ?? today;
  const ids = t.select({ id: schema.businessDays.id }).from(schema.businessDays).where(eq(schema.businessDays.date, wanted)).all().map((d) => d.id);
  if (wanted === today && open && !ids.includes(open.id)) ids.push(open.id);
  return { ids, today };
}

/** Sıralama anı: kapanış; kapanış anı yazılmamış eski kayıtta son hareket */
const closedAtOf = sql<number>`coalesce(${orders.closedAt}, ${orders.updatedAt})`;

const closedCols = {
  id: orders.id,
  dayId: orders.dayId,
  no: orders.no,
  type: orders.type,
  source: orders.source,
  tableName: schema.tables.name,
  numarator: orders.numarator,
  extLabel: orders.extLabel,
  extNo: orders.extNo,
  deliveryName: orders.deliveryName,
  platform: orders.platform,
  platformCode: orders.platformCode,
  customerName: schema.customers.name,
  customerPhone: schema.customers.phone,
  openedAt: orders.openedAt,
  closedAt: orders.closedAt,
  total: orders.total,
  extPaid: orders.extPaid,
  extTotal: orders.extTotal,
  at: closedAtOf,
};

/** İmleç: sıralama anı ve kimlik ("1793780576004_01M5X0..."); aynı milisaniyede kapanan iki adisyon da kaybolmaz */
function parseCursor(before?: string | null): { at: number; id: string } | null {
  const m = /^(\d{1,16})_([A-Za-z0-9]{1,40})$/.exec(before ?? '');
  return m ? { at: Number(m[1]), id: m[2]! } : null;
}

/**
 * Kapanan adisyonlar, en son kapanan üstte, sayfa sayfa (en çok 100 satır). Arama: adisyon no, masa ya da tür, müşteri
 * (kayıtlı müşteri, telefon, gel-al adı) ve ürün adı (satırda yazdığı gibi; mağazada rengi, bedeni ve stok koduyla); günün kapananlarında, Türkçe harfe duyarsız. Sayı biçimindeki sözcük
 * ("450", "450,00", "450.00") bunlara ek olarak satırda gösterilen toplamı kuruşu kuruşuna bulur (`matchesTermsOrTotal`).
 * Günler arası aralık (`from`–`to`, `closedRange`; rapor yetkisi, en çok 31 gün): aramasız aralık SQL ile aynı imleçle
 * sayfalanır, aramalı aralık aynı bellek süzgeciyle; yanıtta aralık (`from`, `to`) ve satırın iş günü (`day`). Aralıksız
 * yanıtta bu alanlar yok. Kör kasada ödeme türleri gelmez (`seesCashNumbers`); maliyet ve kâr bu uçta hiç yok.
 */
export function closedOrders(
  t: Tx | DB,
  user: AuthUser,
  opts: { date?: string | null; from?: string | null; to?: string | null; q?: string | null; limit?: number; before?: string | null } = {},
): ClosedOrdersDTO {
  requireClosedOrders(user);
  const range = opts.from || opts.to ? closedRange(t, user, opts) : null;
  const days = range ? { ids: range.ids, date: range.to, today: range.today } : closedDays(t, user, opts.date);
  const limit = Math.min(Math.max(1, opts.limit ?? CLOSED_PAGE_DEFAULT), CLOSED_PAGE_MAX);
  // Aralığın alanları yalnız aralıkta: aralıksız yanıt (alanlar ve sırası) eskisiyle bayt bayt aynı
  const empty: ClosedOrdersDTO = { date: days.date, today: days.today, ...(range ? { from: range.from, to: range.to } : {}), count: 0, rows: [], next: null };
  if (!days.ids.length) return empty;
  const inDay = and(inArray(orders.dayId, days.ids), eq(orders.status, 'kapali'));
  const cursor = parseCursor(opts.before);
  const terms = searchTerms(opts.q);
  const from = () => t.select(closedCols).from(orders).leftJoin(schema.tables, eq(schema.tables.id, orders.tableId)).leftJoin(schema.customers, eq(schema.customers.id, orders.customerId));

  let page: ReturnType<ReturnType<typeof from>['all']>;
  let total: number;
  if (!terms.length) {
    total = t.select({ n: count() }).from(orders).where(inDay).get()?.n ?? 0;
    page = from()
      .where(and(inDay, cursor ? or(lt(closedAtOf, cursor.at), and(eq(closedAtOf, cursor.at), lt(orders.id, cursor.id))) : undefined))
      .orderBy(desc(closedAtOf), desc(orders.id))
      .limit(limit + 1)
      .all();
  } else {
    // Arama günün bütün kapananlarında: ürün adları tek sorguyla, süzgeç bellekte (`foldTr`). Ad, satırın özetindekiyle aynı
    // işlevden (`satirAdlari`): kasiyer satırda yazan rengi, bedeni ve stok kodunu arayınca bulur. İptal edilen kalem özette
    // yazmaz, aranmaz; ama satır adının kararına özetteki gibi girer
    const all = from().where(inDay).orderBy(desc(closedAtOf), desc(orders.id)).all();
    const itemNames = new Map<string, string>();
    const kalemler = t
      .select({ orderId: orderItems.orderId, name: orderItems.name, productId: orderItems.productId, isService: orderItems.isService, nitelikOzeti: orderItems.nitelikOzeti, voided: orderItems.voided })
      .from(orderItems)
      .innerJoin(orders, eq(orders.id, orderItems.orderId))
      .where(inDay)
      .all();
    const aranan = satirAdlari(kalemler, t);
    for (const i of kalemler) if (!i.voided) itemNames.set(i.orderId, `${itemNames.get(i.orderId) ?? ''} ${aranan(i)}`);
    const hits = all.filter((r) =>
      matchesTermsOrTotal(
        `${r.source === 'laffogato' ? (r.extNo ?? r.no) : r.no} ${r.no} ${orderLabel(r, r.tableName)} ${ORDER_TYPE_LABEL[r.type] ?? ''} ${r.source === 'laffogato' ? 'online' : ''} ${r.deliveryName ?? ''} ${r.customerName ?? ''} ${r.customerPhone ?? ''} ${itemNames.get(r.id) ?? ''}`,
        shownTotal(r),
        terms,
      ),
    );
    total = hits.length;
    page = (cursor ? hits.filter((r) => r.at < cursor.at || (r.at === cursor.at && r.id < cursor.id)) : hits).slice(0, limit + 1);
  }
  const more = page.length > limit;
  const shown = more ? page.slice(0, limit) : page;
  if (!shown.length) return { ...empty, count: total };

  const ids = shown.map((r) => r.id);
  const items = t
    .select({ orderId: orderItems.orderId, name: orderItems.name, productId: orderItems.productId, isService: orderItems.isService, nitelikOzeti: orderItems.nitelikOzeti, qty: orderItems.qty, voided: orderItems.voided, complimentary: orderItems.complimentary })
    .from(orderItems)
    .where(inArray(orderItems.orderId, ids))
    .orderBy(orderItems.createdAt, orderItems.id)
    .all();
  // Kör kasa: ödeme türleri kasa rakamlarını görmeyene gitmez (nakit satışları toplayıp beklenen nakdi bulamasın)
  const pays = seesCashNumbers(user)
    ? t.select({ orderId: schema.payments.orderId, methodName: schema.payments.methodName, refundedAt: schema.payments.refundedAt }).from(schema.payments).where(inArray(schema.payments.orderId, ids)).orderBy(schema.payments.createdAt).all()
    : [];
  const receipts = t
    .select({ orderId: schema.fiscalReceipts.orderId, receiptNo: schema.fiscalReceipts.receiptNo })
    .from(schema.fiscalReceipts)
    .where(and(inArray(schema.fiscalReceipts.orderId, ids), eq(schema.fiscalReceipts.status, 'tamamlandi'), isNotNull(schema.fiscalReceipts.receiptNo)))
    .orderBy(schema.fiscalReceipts.createdAt)
    .all();

  const satirAdi = satirAdlari(items, t);
  const rows = shown.map((r): ClosedOrderRow => {
    const mine = items.filter((i) => i.orderId === r.id);
    const live = mine.filter((i) => !i.voided);
    // Aynı ürünün satırları özetle tek parça ("2 Latte"), ilk üç ürün; mağazada her renk ve beden ayrı
    const byName = new Map<string, number>();
    for (const i of live) byName.set(satirAdi(i), (byName.get(satirAdi(i)) ?? 0) + i.qty);
    const parts = [...byName].map(([name, qty]) => `${qty} ${name}`);
    return {
      id: r.id,
      no: r.no,
      type: r.type,
      source: r.source,
      tableName: r.tableName,
      numarator: r.numarator,
      extLabel: r.extLabel,
      extNo: r.extNo,
      deliveryName: r.deliveryName,
      platform: r.platform,
      platformCode: r.platformCode,
      customerName: r.customerName,
      openedAt: r.openedAt,
      closedAt: r.closedAt,
      total: shownTotal(r),
      extPaid: r.extPaid,
      itemCount: live.reduce((a, i) => a + i.qty, 0),
      summary: parts.slice(0, 3).join(', '),
      more: Math.max(0, parts.length - 3),
      voided: mine.filter((i) => i.voided).reduce((a, i) => a + i.qty, 0),
      comped: live.filter((i) => i.complimentary).reduce((a, i) => a + i.qty, 0),
      methods: [...new Set(pays.filter((p) => p.orderId === r.id && !p.refundedAt).map((p) => p.methodName))],
      receiptNo: receipts.filter((x) => x.orderId === r.id).at(-1)?.receiptNo ?? null,
      ...(range ? { day: range.dayOf.get(r.dayId) ?? range.to } : {}),
    };
  });
  const last = shown.at(-1)!;
  return { ...empty, count: total, rows, next: more ? `${last.at}_${last.id}` : null };
}

/** Satırda gösterilen toplam: sitede ödenmiş online siparişte sitenin tutarı. Tutar araması da bununla eşleşir */
const shownTotal = (r: { extPaid: boolean; extTotal: number | null; total: number }) => (r.extPaid ? (r.extTotal ?? 0) : r.total);

/**
 * Kapanan adisyonun ayrıntısı: kalemler (iptal ve ciro dışı olanlarla), ödemeler ve yazarkasa fişi. Adisyon kişiye göre
 * süzülür (`blindOrder`: kör kasada ödeme dökümü yok, başkasının adisyonunda garson ve ödemeyi alan gizli). Bugünün
 * dışındaki günün adisyonu rapor yetkisi ister.
 */
export function closedOrderDetail(t: Tx | DB, user: AuthUser, id: string): ClosedOrderDetailDTO {
  requireClosedOrders(user);
  const o = t.select().from(orders).where(eq(orders.id, id)).get();
  if (!o) throw notFound('Adisyon');
  const today = closedDays(t, user);
  if (!today.ids.includes(o.dayId)) requirePermission(user, 'rapor.gor');
  const sees = seesCashNumbers(user);
  const day = t.select({ date: schema.businessDays.date, trainingDay: schema.businessDays.trainingDay }).from(schema.businessDays).where(eq(schema.businessDays.id, o.dayId)).get();
  const receipts = t
    .select()
    .from(schema.fiscalReceipts)
    .where(and(eq(schema.fiscalReceipts.orderId, id), inArray(schema.fiscalReceipts.status, ['tamamlandi', 'fis_iptal']), isNotNull(schema.fiscalReceipts.receiptNo)))
    .orderBy(schema.fiscalReceipts.createdAt)
    .all();
  const dto = orderToDTO(t, o);
  const degisim = degisimNumarasi(t, o.id);
  // Mağazanın kör kasası fişi yeniden basar ve kalem iadesini geri ödeme yoluyla yapar: yalnız bugünün bu satışının
  // ödemeleri, ayrı alanda (günün toplamı ve başka günler yok). Kafede alan hiç yok
  const fisOdemeleri = !sees && o.status === 'kapali' && today.ids.includes(o.dayId) && kasadaEkAcik('magazaSatis', t) ? dto.payments.filter((p) => !p.refundedAt) : null;
  return {
    order: blindOrder(user, dto),
    paymentsHidden: o.status !== 'acik' && !sees,
    // Mağazada değişimin yeni satışı: numarası (değişim fişi yeniden basılır); başka satışta ve kafede alan yok
    ...(degisim != null ? { exchangeNo: degisim } : {}),
    ...(fisOdemeleri
      ? { fisOdemeleri: fisOdemeleri.map((p) => ({ id: p.id, methodId: p.methodId, methodName: p.methodName, zField: p.zField, amount: p.amount, tip: p.tip, ...(p.reference ? { reference: p.reference } : {}) })) }
      : {}),
    receipts: receipts.map((r) => ({ id: r.id, zNo: r.zNo, receiptNo: r.receiptNo, at: r.completedAt ?? r.updatedAt, cancelled: r.status === 'fis_iptal', amount: sees ? r.amount : null })),
    date: day?.date ?? today.today,
    // Eğitim gününün satışı (fişin damgası, KP-19/2): yalnız dili Türkçe olmayan şubede, damga da yalnız orada basılır;
    // Türkiye'nin yanıtı bugünkü gibi
    ...(day?.trainingDay === true && fisDili(kasaProfili(t)) !== 'tr' ? { trainingDay: true as const } : {}),
  };
}
