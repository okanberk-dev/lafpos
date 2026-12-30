import { and, desc, eq, gt, inArray, isNull, sql } from 'drizzle-orm';
import { ORDER_TYPE_LABEL } from '@shared/labels';
import { PLATFORM_LABEL } from '@shared/platforms';
import { holdsUntilPaid, normalizeNumarator, numaratorLabel } from '@shared/service-mode';
import { allocate, birimAdimi, birimeYuvarla, paraKesri, percentOf, tl } from '@shared/money';
import { islemKoduBicimi, ISLEM_KODU_BICIM_METNI, islemKoduNormal, islemKoduSorulur } from '@shared/islem-kodu';
import { etkinVergiKodu } from '@shared/vergi';
import {
  discountGrowth,
  happyHourUnit,
  iadeKdvDokumu,
  iadeSatirTutari,
  itemPayLines,
  itemsBreakdown,
  lineGross,
  type OrderTotals,
  type PaidItem,
  refundCalc,
  refundKeeps,
  splitAmountsError,
  splitLineDiscount,
  splitState,
} from '@shared/order-calc';
import { addDays, businessDate, staleDayMessage } from '@shared/time';
import { cevir } from '@shared/dil';
import { COMP_LABEL, compPermission } from '@shared/comp';
import type { CompKind, CompPersonKind, KalemIadeFisiDTO, OrderDTO, Size } from '@shared/types';
import { type DB, schema, type Tx } from '../db/client';
import { type Actor, approverFor, can, need, needDirect, REMOTE_USER_ID } from '../lib/auth';
import type { Effects } from '../lib/effects';
import type { DilAnahtari } from '@shared/dil';
import { bad, conflict, HttpError, ileti, notFound, type SozluIleti, subeTarihi } from '../lib/http';
import { ulid } from '../lib/ids';
import { cesitSatirda, kasadaAcik, kasadaEkAcik } from '../lib/profil-kapisi';
import { getSettings, trainingDayNow } from '../lib/settings';
import { assertAlinmisOdemeYok, assertElleBekliyor, assertElleCari, assertElleIslendi, eksikUyarisiniKapat, elleDagit, elleIsaretle, elleTasi, elleToplami, k301Kalemleri, uyarilariTazele, uyariHaliDegisti, uyariliFis } from '../okc/para-uyarisi';
import { localStampsOn } from '../sync/laffogato-link';
import { assertCanSell } from '../sync/merkez';
import { enqueueSiteAvailability, enqueueSiteSoldOut } from '../sync/site-outbox';
import { bekleyenSatisaYazilmaz, bekleyenSatisinMusterisiDegismez } from './bekleyen-satis';
import { calcFor, calcInputFor, orderItems, orderPayments, orderToDTO } from './dto';
import { ayniIslemKodu, islemKoduAlanlari, islemKoduAsimKaydi, islemKoduCinsi, islemKoduCinsiYaz, islemKoduDenetle, type IslemKoduKarari, koduTasir } from './islem-kodu';
import { type HasarliSatir, stokAcik, stokSiparis, stokToplu } from './stok';
import {
  defaultsOf,
  happyHourPercent,
  loadSaleProduct,
  normalizeSize,
  optionsText,
  optionsUnitTotal,
  requiredOf,
  posNameFor,
  resolveOptions,
  sizePrice,
  stationFor,
} from './menu';
import { TUKENDI_KASA } from '@shared/eski-adlar';
import { degisimdenGecen, REFUND_REWRITE } from '@shared/degisim';
import { fiyatsizSatir } from '@shared/fiyatsiz-satir';
import { otherPosCode } from '@shared/odeme-fisi';
import { cesitliAd, niteliklerOku, niteliklerOzeti } from '@shared/urun-alanlari';

type OrderRow = typeof schema.orders.$inferSelect;
type ItemRow = typeof schema.orderItems.$inferSelect;

/**
 * Yanlış giriş penceresi: kalemi ekleyen kişi, hazırlanmaya başlanmadıysa bu süre içinde onaysız iptal eder; mağazada
 * okuttuğu satırı da (`yanlisOkutma`)
 */
export const VOID_GRACE_MS = 2 * 60_000;

// ─── Ortak yardımcılar ───────────────────────────────────────────────────────

export function getOpenDay(t: Tx | DB) {
  return t.select().from(schema.businessDays).where(isNull(schema.businessDays.closedAt)).orderBy(desc(schema.businessDays.openedAt)).get();
}

export function requireOpenDay(t: Tx | DB) {
  const day = getOpenDay(t);
  if (!day) throw new HttpError(409, ileti('hata.gunAcilmamis'), 'day_closed');
  return day;
}

/**
 * Yeni satış (adisyon açma, kalem ekleme, oda sayacı) yalnız bugünün iş gününe: dünden açık kalan güne yazılan satış
 * lafmaliyet'e dünün tarihiyle gider. Ödeme, iptal ve gün sonu engellenmez; gün kapanınca yeni gün açılır.
 */
export function requireCurrentDay(t: Tx | DB) {
  const day = requireOpenDay(t);
  const now = Date.now();
  const stale = staleDayMessage(day, now);
  // Tarih Türkçe metinde bugünkü gibi, şubenin dilindeki iletide şubenin yereliyle (KS09)
  if (stale) throw new HttpError(409, stale, 'stale_day').sozlu(day.date === addDays(businessDate(now), -1) ? 'hata.stale_day.dun' : 'hata.stale_day.eski', { tarih: subeTarihi(day.date), z: day.zNo });
  return day;
}

export function loadOrder(t: Tx | DB, id: string): OrderRow {
  const o = t.select().from(schema.orders).where(eq(schema.orders.id, id)).get();
  if (!o) throw notFound('Adisyon');
  return o;
}

function loadItem(t: Tx | DB, orderId: string, itemId: string): ItemRow {
  const it = t.select().from(schema.orderItems).where(and(eq(schema.orderItems.id, itemId), eq(schema.orderItems.orderId, orderId))).get();
  if (!it) throw notFound('Kalem');
  return it;
}

function assertOpen(o: OrderRow) {
  if (o.status !== 'acik') throw conflict(ileti('hata.order_closed.kapali'), 'order_closed');
}

export function assertPosOrder(o: OrderRow) {
  if (o.extPaid) throw conflict(ileti('hata.adisyon.siteOdendi'), 'online_order');
}

/**
 * Paket platformu siparişinin içeriği platformda belirlenir: ürün eklenmez, başka adisyonla birleşmez, kalem taşınmaz
 * (platformun ödediği tutar değişmesin; server/delivery/service.ts `afterDelivery`)
 */
function assertNotPlatform(o: OrderRow) {
  if (o.platform) throw conflict(ileti('hata.adisyon.platformIcerik'), 'platform_order');
}

/**
 * Kasada gizli ürün (`hidden`) mağaza kasasında yeni kaleme eklenmez ve satırının adedi artmaz (409 `gizli_urun`): satış
 * ekranı okutmada da engeller, aramada çıkmaz; bu, öbür yolların (eski sekme, başka cihazda gizlenen ürün) kilidi. Satırda
 * kalan kalem olduğu gibi ödenir. İleti sözlükten (Türkçesi), ürünün adı yanıtta da (`urun`): istemci etkin dilde kurar.
 * Kafede gizli ürün bugünkü gibi satılır (oda sayacının gizli hizmet ürünü gibi); gizli olmayan üründe profil okunmaz
 */
function assertNotHidden(t: Tx, p: Pick<typeof schema.products.$inferSelect, 'hidden' | 'name'>) {
  if (p.hidden && kasadaEkAcik('magazaSatis', t)) throw new HttpError(409, cevir('tr', 'hata.gizli_urun', { urun: p.name }), 'gizli_urun', { urun: p.name });
}

/**
 * Fiyatı girilmemiş ürün (fiyat 0) mağaza kasasında fiyatsız satılmaz: yeni kalem 409 `fiyat_yok` alır, satış ekranı fiyatı
 * sorup elle fiyatla (`priceOverride`; `siparis.fiyat` ya da onay PIN'i, denetim kaydıyla) yeniden gönderir. Elle yazılan 0 da
 * fiyat değildir: verilecek ürünün fiyatı yazılır, sonra indirilir ya da ikram edilir. Kafede açık ürün olduğu gibi yazılır;
 * platformun fiyatı platformundur. Fiyatlı üründe profil okunmaz
 */
function assertPriced(t: Tx, p: Pick<typeof schema.products.$inferSelect, 'name'>, base: number, unit: number, override: number | null | undefined) {
  if (base > 0 || unit > 0 || (override != null && Math.trunc(override) !== 0) || !kasadaEkAcik('magazaSatis', t)) return;
  throw new HttpError(409, cevir('tr', 'hata.fiyat_yok', { urun: p.name }), 'fiyat_yok', { urun: p.name });
}

/**
 * Fiyatsız satır (0 tutar; bu kuraldan önce eklenmiş ya da kafeyken açılmış satışta kalmış) dururken mağaza satışının ödemesi
 * alınmaz ve satış kapanmaz (409 `fiyatsiz_satir`): satır silinir, ürün fiyatıyla yeniden eklenir. Hangi satırın ve satışın
 * sayılmadığı shared/fiyatsiz-satir.ts'te (daha önce ödenmiş satış eskisi gibi sürer)
 */
export function assertNoUnpricedLine(t: Tx | DB, o: Pick<OrderRow, 'id' | 'source' | 'platform'>) {
  const it = fiyatsizSatir({ source: o.source, platform: o.platform, items: orderItems(t, o.id), payments: orderPayments(t, o.id) });
  if (it && kasadaEkAcik('magazaSatis', t)) throw new HttpError(409, cevir('tr', 'hata.fiyatsiz_satir', { urun: it.name }), 'fiyatsiz_satir', { urun: it.name });
}

/** Masadaki açık kasa adisyonu koşulu: sitede ödenmiş online (QR) sipariş masada görünür ama masayı tutmaz */
function openCheckOn(tableId: string) {
  return and(eq(schema.orders.tableId, tableId), eq(schema.orders.status, 'acik'), eq(schema.orders.source, 'pos'), eq(schema.orders.extPaid, false));
}

/**
 * Sepeti yazarkasada bekleyen adisyonun tutarı ve ödemeleri değişmez: cihazın sonucu geldiğinde ödenen kalemler
 * kayar, aynı kalem iki kez ödenir (inceleme, 26 Eki 2026). Kalem eklemek serbest; cihazdaki sepet aynı kalır.
 * Parası cihazda alınmış ama adisyona yazılamamış fiş de böyledir: uyarısı (K-301) kapatılmadan hesap değişmez, ödeme
 * alınmaz (409 `okc_alindi`; 28 Aralık 2026). `yalnizSepet`: ödeme iptali ve kalem iadesinin kalanı yeniden yazması para
 * almaz, yalnız sepete bakar
 */
export function assertNoPendingDevice(t: Tx | DB, orderId: string, yalnizSepet = false) {
  if (!yalnizSepet) assertAlinmisOdemeYok(t, orderId);
  const pending = t
    .select({ id: schema.fiscalReceipts.id })
    .from(schema.fiscalReceipts)
    .where(and(eq(schema.fiscalReceipts.orderId, orderId), inArray(schema.fiscalReceipts.status, ['gonderildi', 'kilitli'])))
    .get();
  if (pending) throw conflict(ileti('hata.yazarkasa.sepetBekliyor'), 'okc_pending');
}

/** Hesabı küçülten ya da kalemi götüren iş: cihazda alınıp elle işlenmeyi bekleyen tutar da yok (409 `okc_elle`) */
function assertHesapSerbest(t: Tx | DB, orderId: string) {
  assertNoPendingDevice(t, orderId);
  assertElleIslendi(t, orderId);
}

/**
 * Cihazda fişi kesilmiş ama AsilPOS'a tam işlenememiş (hata, sonucu "ödendi": eksik ödendi ya da işlenemedi)
 * sepetlerdeki kalemler, kalem başına adet. Bu adetler AsilPOS'ta ödenmiş sayılmaz ama mali fişe girdi: cihaza
 * yeniden gönderilmez, başka adisyona taşınmaz (aynı kalem ikinci fişe girerdi; inceleme, 27 Eki 2026). İptal sayılan
 * sepete geç gelen "ödendi" de böyledir, uyarısı (K-301) kapatılmış olsa da: parası cihazda, elle işlenir. Cihazda fişi
 * iptal edilen sepet (`fis_iptal`) ve elle işlenen ödemede seçilen adet kalemini bırakır (o adet artık ödenmiştir: aynı
 * satırın öbür adedi cihaza gider).
 */
export function fiscalHeldQty(t: Tx | DB, orderId: string): Map<string, number> {
  const held = new Map<string, number>();
  const rows = t
    .select({ id: schema.fiscalReceipts.id, items: schema.fiscalReceipts.items, result: schema.fiscalReceipts.result, status: schema.fiscalReceipts.status })
    .from(schema.fiscalReceipts)
    .where(and(eq(schema.fiscalReceipts.orderId, orderId), inArray(schema.fiscalReceipts.status, ['hata', 'iptal', 'silindi'])))
    .all();
  const kalan = rows.some((r) => uyariliFis(r.result)) ? k301Kalemleri(t, orderId) : null;
  for (const r of rows) {
    if (r.status === 'hata' ? (r.result as { status?: string } | null)?.status !== 'paid' : !uyariliFis(r.result)) continue;
    for (const l of kalan?.get(r.id) ?? r.items) held.set(l.itemId, (held.get(l.itemId) ?? 0) + l.qty);
  }
  return held;
}

/** Kalemin cihaza gidebilecek ya da taşınabilecek adedi: ödenmemiş ve belgeli hata fişinde olmayan */
export function freeQty(it: Pick<ItemRow, 'id' | 'qty' | 'paidQty'>, held: Map<string, number>): number {
  return Math.max(0, it.qty - it.paidQty - (held.get(it.id) ?? 0));
}

/**
 * Parasal izi olmayan adisyon: kalem ve ödeme satırı yok, oda sayacı çalışmıyor, yazarkasada sepeti yok.
 * Gün sonu ve otomatik gün sonu bunları kendiliğinden kapatır; tek ölçüt burada (inceleme, 26 Eki 2026 gece).
 */
export function isEmptyOrder(t: Tx | DB, orderId: string): boolean {
  if (orderItems(t, orderId).length || orderPayments(t, orderId).length) return false;
  const room = t.select({ id: schema.roomSessions.id }).from(schema.roomSessions).where(and(eq(schema.roomSessions.orderId, orderId), isNull(schema.roomSessions.endedAt))).get();
  if (room) return false;
  const basket = t.select({ id: schema.fiscalReceipts.id }).from(schema.fiscalReceipts).where(eq(schema.fiscalReceipts.orderId, orderId)).get();
  return !basket;
}

/** Adisyonun çalışan oda sayacı (karaoke): faturalanacak ücrettir, durunca adisyona yazılır */
export function activeRoom(t: Tx | DB, orderId: string) {
  return t
    .select()
    .from(schema.roomSessions)
    .where(and(eq(schema.roomSessions.orderId, orderId), isNull(schema.roomSessions.endedAt)))
    .get();
}

export function assertNoActiveRoom(t: Tx | DB, orderId: string) {
  if (activeRoom(t, orderId)) throw conflict(ileti('hata.oda.onceDurdurun'), 'room_running');
}

/**
 * Hesabın ödenen ya da ödenecek tutarını değiştiren olaylar: bar fişindeki "Ödendi" (KitchenTicket.paid) değişebilir,
 * bar ekranı 15 saniyelik yoklamayı beklemeden tazelenir (zil çalmaz: yalnız ticket.new ve ticket.void çalar)
 */
const PAYMENT_KINDS = new Set([
  'payment.added',
  'payment.refunded',
  'order.closed',
  'order.reopened',
  'order.discount',
  'item.discount',
  'item.voided',
  'item.comped',
  'item.uncomped',
  'order.items_moved',
  'order.split',
  'order.merged',
]);

function orderEvents(fx: Effects, o: Pick<OrderRow, 'id' | 'tableId'>, userId: string, kind: string) {
  fx.emit({ topic: 'orders', kind, orderId: o.id, tableId: o.tableId ?? undefined, byUserId: userId });
  fx.emit({ topic: 'tables', kind, orderId: o.id, tableId: o.tableId ?? undefined, byUserId: userId });
  if (PAYMENT_KINDS.has(kind)) fx.emit({ topic: 'kitchen', kind: 'ticket.payment', orderId: o.id, byUserId: userId });
}

/**
 * Toplamları yeniden hesaplar ve saklar. Her para değişikliğinden sonra çağrılır. Hesap değiştiyse (kalem eklendi,
 * iptal, ikram, indirim, taşıma, oda ücreti: saklı toplamlar tutmuyor) elle girilen paylar düşer, kalan yeniden eşit
 * bölünür ve Paylaş ekranı bunu not olarak söyler (`splitResetAt`). Ödeme toplamları değiştirmez, payları düşürmez.
 */
export function recalc(t: Tx | DB, orderId: string): OrderRow {
  const o = loadOrder(t, orderId);
  const items = orderItems(t, orderId);
  const totals = calcFor(o, items);
  const paid = orderPayments(t, orderId).reduce((a, p) => a + (p.refundedAt ? 0 : p.amount), 0);
  // İptal, ikram, indirim ya da taşıma ödenmiş tutarın altına indiremez: önce fazla ödeme iptal edilir
  if (paid > totals.total) throw conflict(ileti('hata.overpaid', { odenen: tl(paid), toplam: tl(totals.total) }), 'overpaid');
  const billChanged = JSON.stringify(o.totals ?? null) !== JSON.stringify(totals);
  t.update(schema.orders)
    .set({ total: totals.total, paid, totals, ...(billChanged ? dropManualShares(o) : {}), updatedAt: Date.now(), version: sql`${schema.orders.version} + 1` })
    .where(eq(schema.orders.id, orderId))
    .run();
  return loadOrder(t, orderId);
}

/** Elle girilen paylar varsa düşürür (yazılacak alanlar); yoksa hiçbir şey yazılmaz */
function dropManualShares(o: Pick<OrderRow, 'splitAmounts'>): Partial<OrderRow> {
  return o.splitAmounts ? { splitAmounts: null, splitResetAt: Date.now() } : {};
}

function nextOrderNo(t: Tx | DB, dayId: string): number {
  const row = t
    .update(schema.businessDays)
    .set({ lastOrderNo: sql`${schema.businessDays.lastOrderNo} + 1` })
    .where(eq(schema.businessDays.id, dayId))
    .returning({ no: schema.businessDays.lastOrderNo })
    .get();
  return row.no;
}

function nextBatch(t: Tx | DB, orderId: string): number {
  const row = t
    .select({ b: sql<number>`coalesce(max(${schema.orderItems.batch}), 0)` })
    .from(schema.orderItems)
    .where(eq(schema.orderItems.orderId, orderId))
    .get();
  return (row?.b ?? 0) + 1;
}

/** Kalemin bir kısmını ayırır: orijinalde `qty - part` kalır, ayrılan parça yeni satır olur (aynı fiş, aynı fiyat). */
function splitItem(t: Tx | DB, it: ItemRow, part: number, patch: Partial<ItemRow>): ItemRow {
  if (part >= it.qty) {
    t.update(schema.orderItems).set(patch).where(eq(schema.orderItems.id, it.id)).run();
    return { ...it, ...patch };
  }
  // Kalem indiriminin bölüşü ortak hesapta: kısmen ödenmiş satırda ödenmiş adetler ödendikleri payı korur, ayrılan
  // parça kalanını alır (yoksa kalan satır ₺0,01 borçlu kalıyor ya da işlem 1 kuruşla "fazla ödeme" sayılıyordu)
  const items = orderItems(t, it.orderId);
  const discount = splitLineDiscount(calcInputFor(loadOrder(t, it.orderId), items), itemPayLines(items, orderPayments(t, it.orderId)), it.id, part);
  t.update(schema.orderItems)
    .set({ qty: it.qty - part, discount: discount.kept })
    .where(eq(schema.orderItems.id, it.id))
    .run();
  const copy: ItemRow = { ...it, id: ulid(), qty: part, discount: discount.part, paidQty: 0, ...patch };
  t.insert(schema.orderItems).values(copy).run();
  return copy;
}

// ─── Adisyon açma ve kalem ekleme ────────────────────────────────────────────

export interface CreateOrderInput {
  type: 'masa' | 'tezgah' | 'gelal' | 'paket';
  tableId?: string | null;
  guests?: number;
  customerId?: string | null;
  note?: string | null;
  /** Masada açık adisyon varken ikinci (ayrı) adisyon aç */
  newCheck?: boolean;
  /** Tezgâh: bu cihazın son boş tezgâh adisyonu (sessionStorage); boşsa yeniden kullanılır */
  reuse?: string | null;
  deliveryName?: string | null;
  deliveryPhone?: string | null;
  deliveryAddress?: string | null;
  scheduledFor?: string | null;
}

/**
 * `staleOk`: yalnız hesap bölme (kalem taşıma) için. Taşınan kalemler o günün satışıdır, yeni satış değil: dünden açık
 * kalan günde de hesap bölünebilsin, yoksa adisyon kapanmaz ve gün sonu alınamaz. İstemciden gelmez (rota gövdesi değil).
 */
export function createOrder(t: Tx, actor: Actor, fx: Effects, input: CreateOrderInput, opts: { staleOk?: boolean; allowUnlicensed?: boolean } = {}): OrderRow {
  needDirect(actor, 'siparis.al');
  // Lisans kapalıysa yeni satış açılmaz (Merkez): kasa ekranı, platform kabulü ve otomatik kabul aynı yoldan.
  // `allowUnlicensed`: yeni satış olmayan iş (kalem taşıma)
  if (!opts.allowUnlicensed) assertCanSell();
  const day = opts.staleOk ? requireOpenDay(t) : requireCurrentDay(t);
  if (input.type === 'masa') {
    if (!input.tableId) throw bad(ileti('hata.adisyon.masaSec'));
    const table = t.select().from(schema.tables).where(eq(schema.tables.id, input.tableId)).get();
    if (!table || !table.active) throw notFound('Masa');
    if (!input.newCheck) {
      // Masanın kasa adisyonu: sitede ödenmiş QR siparişi masada dursa da garsonun adisyonu değildir
      // (kalem eklenemez, tahsil edilmez); yalnız o varsa yeni adisyon açılır
      const existing = t.select().from(schema.orders).where(openCheckOn(input.tableId)).orderBy(schema.orders.openedAt).get();
      if (existing) return existing;
    }
  }
  if (input.type === 'tezgah' && input.reuse) {
    // Yalnız bu cihazın kendi boş tezgâh adisyonu yeniden kullanılır (istemci kimliğini verir): aynı PIN'le açık
    // iki kasa aynı adisyonu almasın. İndirimli, bölünmüş, müşterili ya da notlu adisyon yeni satış değildir.
    // Mağazada kasiyer değişince de: boş satış sıradaki kasiyerin olur, geride sahipsiz satış kalmaz
    const prev = t.select().from(schema.orders).where(eq(schema.orders.id, input.reuse)).get();
    if (
      prev &&
      prev.status === 'acik' &&
      prev.type === 'tezgah' &&
      prev.source === 'pos' &&
      prev.dayId === day.id &&
      (prev.openedBy === actor.user.id || kasadaEkAcik('magazaSatis', t)) &&
      !prev.customerId &&
      !prev.note &&
      !prev.numarator &&
      prev.discountType == null &&
      prev.splitPeople == null &&
      isEmptyOrder(t, prev.id)
    ) {
      if (prev.openedBy === actor.user.id) return prev;
      t.update(schema.orders).set({ openedBy: actor.user.id, waiterId: actor.user.id, updatedAt: Date.now() }).where(eq(schema.orders.id, prev.id)).run();
      const devralinan = loadOrder(t, prev.id);
      orderEvents(fx, devralinan, actor.user.id, 'order.updated');
      return devralinan;
    }
  }
  if (input.type === 'paket') needDirect(actor, 'paket.yonet');
  if (input.customerId) {
    const c = t.select({ id: schema.customers.id }).from(schema.customers).where(eq(schema.customers.id, input.customerId)).get();
    if (!c) throw notFound('Müşteri');
  }
  const now = Date.now();
  const settings = getSettings();
  const row: typeof schema.orders.$inferInsert = {
    id: ulid(now),
    dayId: day.id,
    no: nextOrderNo(t, day.id),
    type: input.type,
    status: 'acik',
    tableId: input.type === 'masa' ? input.tableId! : null,
    customerId: input.customerId ?? null,
    waiterId: actor.user.id,
    guests: Math.max(1, Math.min(99, input.guests ?? 1)),
    note: input.note?.trim() || null,
    openedAt: now,
    openedBy: actor.user.id,
    serviceRate: input.type === 'masa' ? settings.serviceRate : 0,
    total: 0,
    paid: 0,
    deliveryName: input.deliveryName?.trim() || null,
    deliveryPhone: input.deliveryPhone?.trim() || null,
    deliveryAddress: input.deliveryAddress?.trim() || null,
    deliveryStatus: input.type === 'paket' || input.type === 'gelal' ? 'hazirlaniyor' : null,
    scheduledFor: input.scheduledFor ?? null,
    updatedAt: now,
  };
  t.insert(schema.orders).values(row).run();
  const created = recalc(t, row.id!);
  orderEvents(fx, created, actor.user.id, 'order.opened');
  return created;
}

export interface AddItemLine {
  productId: string;
  size?: Size;
  qty: number;
  options?: { itemId: string; qty?: number }[];
  note?: string | null;
  /** Elle fiyat (birim, kuruş); siparis.fiyat yetkisi ister */
  priceOverride?: number | null;
}

/**
 * `platformPrice`: paket platformundan gelen satırlar (server/delivery). Fiyat platformun: `priceOverride` yetki
 * onayı ve fiyat değişikliği kaydı istemez, happy hour uygulanmaz.
 */
export function addItems(
  t: Tx,
  actor: Actor,
  fx: Effects,
  orderId: string,
  lines: AddItemLine[],
  { platformPrice = false, hold = false, allowUnlicensed = false }: { platformPrice?: boolean; hold?: boolean; allowUnlicensed?: boolean } = {},
): OrderRow {
  needDirect(actor, 'siparis.al');
  if (!allowUnlicensed) assertCanSell();
  const o = loadOrder(t, orderId);
  assertOpen(o);
  assertPosOrder(o);
  if (!platformPrice) assertNotPlatform(o);
  bekleyenSatisaYazilmaz(t, orderId);
  requireCurrentDay(t);
  if (!lines.length) throw bad(ileti('hata.eklenecekUrunYok'));
  // Ödeme bekleyen kalem yalnız tezgâh satışında: masa, gel-al ve paket siparişi kalem eklenince bara gider
  if (hold && !holdsUntilPaid(o)) throw bad(ileti('hata.adisyon.beklemeTezgah'), 'hold_not_counter');
  const now = Date.now();
  const batch = nextBatch(t, orderId);
  const stations = new Set<string>();
  const soldOut: string[] = [];
  const porsiyonSayilir = kasadaAcik('porsiyon', t);
  const cesit = cesitSatirda(t);

  for (const line of lines) {
    const qty = Math.trunc(line.qty);
    if (qty < 1 || qty > 99) throw bad(ileti('hata.adetAraligi'));
    const sp = loadSaleProduct(t, line.productId);
    const p = sp.product;
    // Şubenin menüsünden kaldırılan ürün (K8) kasada yeni kaleme eklenmez; açık adisyondaki kalemi olduğu gibi ödenir.
    // Platform siparişi kendi kuralıyla (kabulde durmasın)
    if (p.extRemovedAt != null && !platformPrice) throw conflict(ileti('hata.removed', { urun: p.name }), 'removed');
    if (!platformPrice) assertNotHidden(t, p);
    if (!p.active) throw conflict(ileti('hata.sold_out', { urun: p.name }), 'sold_out');
    const size = normalizeSize(p, line.size);
    const base = sizePrice(p, size);
    // Platform satırının seçenekleri notta yazar (platformun seçimi); zorunlu seçenek kasada sorulmaz. Kasada
    // Tükendi işaretli seçenek yalnız kasa satışında reddedilir (platform siparişi kabulde durmasın)
    const opts = resolveOptions(sp, line.options ?? [], { lenient: platformPrice, refuseSoldOut: !platformPrice });
    let unit = base + optionsUnitTotal(opts);
    let happy = false;
    if (!platformPrice) assertPriced(t, p, base, unit, line.priceOverride);

    if (line.priceOverride != null && platformPrice) {
      const override = Math.trunc(line.priceOverride);
      if (override < 0) throw bad(ileti('hata.fiyatNegatif'));
      unit = override;
    } else if (line.priceOverride != null) {
      const approverId = need(actor, 'siparis.fiyat', ileti('hata.onay.fiyat'));
      const override = Math.trunc(line.priceOverride);
      if (override < 0) throw bad(ileti('hata.fiyatNegatif'));
      if (override !== unit) {
        fx.audit(t, {
          userId: actor.user.id,
          approverId,
          action: 'item.price_override',
          severity: override < unit ? 'uyari' : 'info',
          orderId,
          amount: override - unit,
          message: `${actor.user.name} ${p.name} fiyatını ${tl(unit)} yerine ${tl(override)} girdi (#${o.no})`,
        });
      }
      unit = override;
    } else {
      const pct = happyHourPercent(t, p, now);
      if (pct > 0) {
        unit = happyHourUnit(unit, pct, paraKesri());
        happy = true;
      }
    }

    // Mağaza şubesinde günlük porsiyon sayacı yok (KP-12): kafe iken yazılmış sayaç kayıtta kalır, satışta sayılmaz
    if (p.portionsLeft != null && porsiyonSayilir) {
      if (p.portionsLeft < qty) throw conflict(ileti('hata.adisyon.porsiyon', { urun: p.name, sayi: p.portionsLeft }), 'portions');
      const left = p.portionsLeft - qty;
      t.update(schema.products)
        .set({ portionsLeft: left, active: left > 0, ...(left > 0 ? {} : { soldOutBy: TUKENDI_KASA }), updatedAt: now })
        .where(eq(schema.products.id, p.id))
        .run();
      if (left === 0) {
        soldOut.push(p.id);
        // Siteye bağlı ürün sitede ve uygulamada da tükensin: yazım kalemle aynı işlemde giden kutusuna girer
        enqueueSiteSoldOut(t, p);
      }
    }

    // Bar ekranı ayardan kapalıysa (barEnabled) kalem hiçbir istasyona gitmez: istasyonsuz yazılır, teslim sayılır
    const stationId = getSettings().barEnabled ? stationFor(p, sp.category) : null;
    // Ödeme bekleyen kalem bara henüz gitmez: fiş sesi ve bar ekranı ödeme alınınca (releaseHeld)
    const held = hold && !!stationId;
    if (stationId && !held) stations.add(stationId);
    t.insert(schema.orderItems)
      .values({
        id: ulid(now),
        orderId,
        productId: p.id,
        name: p.shortName?.trim() || p.name,
        size,
        options: opts,
        optionsText: optionsText(opts, defaultsOf(sp), requiredOf(sp)),
        qty,
        unitPrice: unit,
        basePrice: base,
        kdvRate: p.kdvRate,
        // Vergi kodu oranla birlikte satış anında dondurulur (KP-6b): ürünün kodu sonra değişse de kalem değişmez. Profilde
        // vergi bölümü yoksa (Türkiye) boş
        taxCode: etkinVergiKodu(p.kdvRate, p.taxCode) ?? null,
        // Renk ve beden de dondurulur (fiş, iade, gün yükünün satır adı); yalnız çeşidi satırda ayıran mağazada
        nitelikOzeti: cesit ? niteliklerOzeti(niteliklerOku(p.attributes)) : null,
        happyHour: happy,
        note: line.note?.trim().slice(0, 200) || null,
        stationId,
        status: stationId ? 'yeni' : 'servis',
        held,
        batch,
        sentAt: now,
        servedAt: stationId ? null : now,
        isService: p.isService,
        // Site kimliği satış anında dondurulur: gün sonu satırı ve maliyet bunu okur (ürünün kaynağı sonradan değişse de)
        extProductId: p.siteMenuId,
        posName: posNameFor(p, size, t),
        createdBy: actor.user.id,
        createdAt: now,
      })
      .run();
  }

  // Bara giden kalem kasanın gel-al siparişinin aşamasını geri alabilir (teslim edilmişe eklenen kalem "Hazırlanıyor")
  const updated = stations.size ? syncPickupDelivery(t, actor, fx, recalc(t, orderId), 'bara yeni kalem gitti') : recalc(t, orderId);
  orderEvents(fx, updated, actor.user.id, 'order.items_added');
  for (const s of stations) fx.emit({ topic: 'kitchen', kind: 'ticket.new', orderId, stationId: s, byUserId: actor.user.id });
  if (soldOut.length) {
    fx.emit({ topic: 'menu', kind: 'product.sold_out', byUserId: actor.user.id });
    for (const id of soldOut) fx.emit({ topic: 'sync', kind: 'availability.push', message: id });
  }
  return updated;
}

/**
 * Mağazanın satış ekranı (KP-15a): aynı ürün yeniden okutulunca ya da satırın adedi artırılınca var olan kalemin adedi
 * artar, yeni satır yazılmaz (fişte ve dökümde ürün tek satır). Kalem bugünkü fiyatıyla eklenebilecek gibiyse: iptal,
 * ikram, indirim, not, seçenek, bar fişi, ödeme ve elle fiyat yok, fiyatı ürünün bugünkü fiyatı ve vergisiyle aynı, adet
 * 99'u geçmiyor. Fiyatı girilmemiş ürünün satırı bu satışta yazılan fiyatla artar: fiyat ve onay her okutmada yeniden
 * istenmez. Değilse 409 `line_not_mergeable`: ekran aynı ürünü yeni satır olarak ekler (addItems). Adedi azaltmak iptaldir (voidItem; yetkisi
 * ve denetim kaydıyla). Ürün yetkisi, gün ve satış kuralları addItems'la aynı; yalnız mağaza kasasında (uçta kapı).
 * Artış `sentAt`'i yenilemez: onaysız silme süresi (`yanlisOkutma`) satırın ilk eklenişinden işler
 */
export function increaseItemQty(t: Tx, actor: Actor, fx: Effects, orderId: string, itemId: string, by: number): OrderRow {
  needDirect(actor, 'siparis.al');
  assertCanSell();
  const o = loadOrder(t, orderId);
  assertOpen(o);
  assertPosOrder(o);
  assertNotPlatform(o);
  bekleyenSatisaYazilmaz(t, orderId);
  assertNoPendingDevice(t, orderId);
  requireCurrentDay(t);
  const n = Math.trunc(by);
  if (n < 1 || n > 98) throw bad(ileti('hata.adetAraligi'));
  const it = loadItem(t, orderId, itemId);
  const ayri = () => conflict('Bu satıra eklenemez; ürün yeni satır olarak eklenir', 'line_not_mergeable');
  // Bara giden satır (kafeden mağazaya geçen kasada açık kalmış) da birleşmez: yeni adedin bar fişi olmazdı
  if (it.voided || it.complimentary || it.held || it.stationId || it.paidQty > 0 || it.discount > 0 || it.discountReason || it.note || (it.options ?? []).length || !it.productId || it.qty + n > 99) throw ayri();
  const sp = loadSaleProduct(t, it.productId);
  const p = sp.product;
  if (p.extRemovedAt != null) throw conflict(ileti('hata.removed', { urun: p.name }), 'removed');
  assertNotHidden(t, p);
  if (!p.active) throw conflict(ileti('hata.sold_out', { urun: p.name }), 'sold_out');
  const base = sizePrice(p, normalizeSize(p, it.size));
  // Fiyat ya da vergi sonradan değiştiyse eski satır eski değerleriyle kalır (kural 2): yeni adet yeni satıra
  const birim = base > 0 ? base : it.unitPrice;
  if (it.basePrice !== base || it.unitPrice !== birim || birim <= 0 || it.happyHour || it.kdvRate !== p.kdvRate || (it.taxCode ?? null) !== (etkinVergiKodu(p.kdvRate, p.taxCode) ?? null)) throw ayri();
  t.update(schema.orderItems).set({ qty: it.qty + n }).where(eq(schema.orderItems.id, it.id)).run();
  const updated = recalc(t, orderId);
  orderEvents(fx, updated, actor.user.id, 'order.items_added');
  return updated;
}

/**
 * Ödeme bekleyen kalemler bara ve mutfağa gider (tezgâh satışında "Öde" ile eklenenler, `holdsUntilPaid`): gönderim anı
 * şimdi (bar süresi ve hazırlama raporu buradan sayar), hepsi tek yeni fişte; istasyonlar sesli uyarı alır. Adisyon
 * kapanınca (closeOrderRow), masa adisyonuna taşınınca ya da "Bara gönder" ile çağrılır. Döndürür: bara giden kalem sayısı
 */
export function releaseHeld(t: Tx, fx: Effects, orderId: string, byUserId: string): number {
  const held = t
    .select()
    .from(schema.orderItems)
    .where(and(eq(schema.orderItems.orderId, orderId), eq(schema.orderItems.held, true)))
    .all();
  if (!held.length) return 0;
  const live = held.filter((i) => !i.voided);
  const now = Date.now();
  const batch = nextBatch(t, orderId);
  // İptal edilmiş bekleyen kalemin de işareti kalkar (bara hiç gitmedi; voidAfterSend zaten yok)
  t.update(schema.orderItems).set({ held: false }).where(and(eq(schema.orderItems.orderId, orderId), eq(schema.orderItems.held, true), eq(schema.orderItems.voided, true))).run();
  if (!live.length) return 0;
  t.update(schema.orderItems)
    .set({ held: false, sentAt: now, batch })
    .where(and(eq(schema.orderItems.orderId, orderId), eq(schema.orderItems.held, true), eq(schema.orderItems.voided, false)))
    .run();
  for (const s of new Set(live.map((i) => i.stationId).filter(Boolean))) fx.emit({ topic: 'kitchen', kind: 'ticket.new', orderId, stationId: s!, byUserId });
  return live.length;
}

/**
 * Kalemi seçilerek tamamen ödenen bekleyen satır ("Kalem seç", yazarkasada seçili kalemle sepet) hesabın kalanını
 * beklemeden bara gider: iki müşterili tezgâhta ödeyenin içeceği ötekini beklemez. Satır bölünmez: bölmek satır ve
 * adisyon indirimini yeniden yuvarlar, ödenen adedin yazılı tutarı yeni payını tutmaz (yazarkasa kalanı 1 kuruşla
 * reddeder ya da her adet ödendiği hâlde 0,01 ₺ açık kalır; yazarkasada basılıp ödenmeyen adet de korumasından kopar).
 * Bir kısmı ödenen satır, tutarla kısmi ödeme gibi, hesap kapanınca gider. Hesabı kapatan ödemede çağrılmaz:
 * bekleyenlerin hepsi kapanışta tek fişle gider (closeOrderRow → releaseHeld)
 */
function releasePaidHeld(t: Tx, fx: Effects, orderId: string, byUserId: string): number {
  const rows = t
    .select()
    .from(schema.orderItems)
    .where(and(eq(schema.orderItems.orderId, orderId), eq(schema.orderItems.held, true), eq(schema.orderItems.voided, false), gt(schema.orderItems.paidQty, 0)))
    .all()
    .filter((it) => it.paidQty >= it.qty);
  if (!rows.length) return 0;
  const now = Date.now();
  const batch = nextBatch(t, orderId);
  for (const it of rows) t.update(schema.orderItems).set({ held: false, sentAt: now, batch }).where(eq(schema.orderItems.id, it.id)).run();
  for (const s of new Set(rows.map((i) => i.stationId).filter(Boolean))) fx.emit({ topic: 'kitchen', kind: 'ticket.new', orderId, stationId: s!, byUserId });
  return rows.length;
}

/**
 * Ödeme dışı bir işlem (kalem iptali, ikram, kalem taşıma ya da bölme, indirim) tezgâh satışında satırın ödenmemiş
 * adedini ya da ödenecek tutarı kaldırınca: ödeme alınmış ve ödenecek tutar kalmamışsa bekleyenlerin hepsi tek fişle bara
 * gider (adisyon açık kalır, "Adisyonu kapat" kapatır; kapanışta ikinci fiş çıkmaz); yoksa tamamen ödenen satır gider.
 * Hiç ödeme alınmamış ₺0 satış (hepsi ikram) eskisi gibi kapanınca gider
 */
function releaseSettledHeld(t: Tx, fx: Effects, orderId: string, userId: string): void {
  const o = loadOrder(t, orderId);
  if (o.status !== 'acik' || !holdsUntilPaid(o)) return;
  if (o.paid > 0 && o.total - o.paid <= 0) releaseHeld(t, fx, orderId, userId);
  else releasePaidHeld(t, fx, orderId, userId);
}

/**
 * "Bara gönder": ödeme bekleyen kalemler ödeme alınmadan bara gider (müşteri sonra ödeyecek, kasiyer karar verdi).
 * Sipariş yetkisi ister; denetime bilgi olarak yazılır (ödenmemiş siparişin bara gittiği izlenebilsin)
 */
export function sendHeld(t: Tx, actor: Actor, fx: Effects, orderId: string): OrderRow {
  needDirect(actor, 'siparis.al');
  const o = loadOrder(t, orderId);
  assertOpen(o);
  assertPosOrder(o);
  const n = releaseHeld(t, fx, orderId, actor.user.id);
  if (!n) throw conflict(ileti('hata.adisyon.bekleyenYok'), 'nothing_held');
  fx.audit(t, {
    userId: actor.user.id,
    action: 'order.release',
    orderId,
    message: `${actor.user.name} #${o.no} siparişi ödeme alınmadan bara gönderdi (${n} kalem)`,
  });
  const updated = loadOrder(t, orderId);
  orderEvents(fx, updated, actor.user.id, 'order.items_released');
  return updated;
}

// ─── Kalem işlemleri: iptal, ikram, indirim ──────────────────────────────────

/** Bar ya da mutfak kaleme dokunmadı: hiçbir şey hazırlanmadı */
const notStarted = (it: ItemRow) => it.status === 'yeni' && !it.startedAt;

/**
 * Hazırlanmaya başlanmamış kalemin iptalinde porsiyon geri döner: ürün hâlâ satılabilir (hazırlanmış kalem fire
 * sayılır, dönmez). Porsiyonu sıfırdan dönen ürün yeniden satışa açılır ve site de güncellenir: yazım iptalle aynı
 * işlemde giden kutusuna girer (bekleyen Tükendi'nin yerini alır), olay dinleyicisi hemen gönderir.
 */
function releasePortions(t: Tx, fx: Effects, userId: string, lines: { productId: string | null; qty: number }[]) {
  const now = Date.now();
  const reopened = new Set<string>();
  for (const l of lines) {
    if (!l.productId) continue;
    const p = t
      .select({ portionsLeft: schema.products.portionsLeft, siteMenuId: schema.products.siteMenuId, extRemovedAt: schema.products.extRemovedAt })
      .from(schema.products)
      .where(eq(schema.products.id, l.productId))
      .get();
    if (p?.portionsLeft == null || !kasadaAcik('porsiyon', t)) continue;
    // Şubenin menüsünden kaldırılan ürün (K8) yalnız sayacını geri alır: satışa açılmaz, siteye "Satışa aç" gitmez
    const reopen = p.portionsLeft === 0 && p.extRemovedAt == null;
    t.update(schema.products)
      .set({ portionsLeft: p.portionsLeft + l.qty, ...(reopen ? { active: true, soldOutBy: null } : {}), updatedAt: now })
      .where(eq(schema.products.id, l.productId))
      .run();
    if (reopen) {
      reopened.add(l.productId);
      enqueueSiteAvailability(t, p, true);
    }
  }
  if (reopened.size) {
    fx.emit({ topic: 'menu', kind: 'product.available', byUserId: userId });
    for (const id of reopened) fx.emit({ topic: 'sync', kind: 'availability.push', message: id });
  }
}

/**
 * Mağazada yanlış okutulan satır (sahip, 15 Aralık 2026): kasiyer kendi okuttuğu ürünü ilk 2 dakikada yetkilisiz siler ya
 * da azaltır. Mağaza kalemi istasyonsuz ve `servis` yazıldığından kafenin "hazırlanmaya başlanmadı" kuralı ona hiç uymaz;
 * kafede istasyonsuz ürün onay istemeye devam eder. Yalnız satır: bütün satışın iptali (cancelOrder) bunu saymaz.
 * - Süre satırın ilk eklenişinden: adet artışı `sentAt`'i yenilemez (increaseItemQty); sonradan artırılan adet de ilk
 *   okutmanın süresiyle silinir (dar yorum).
 * - Saat geri alınmışsa (geçen süre eksi) taze sayılmaz: yoksa satır saat eski anına gelene dek onaysız silinirdi.
 * - Fiş yazdırıldıysa (hesap ya da cihazda kesilip işlenememiş mali fiş) ya da ödeme alındıysa onay ister. İptal edilmiş
 *   ödeme de sayılır: kapanışta basılan fiş `billPrintedAt` yazmaz, yeniden açılan satışta fiş müşteridedir.
 */
function yanlisOkutma(t: Tx, actor: Actor, o: OrderRow, it: ItemRow, now: number): boolean {
  const gecen = now - it.sentAt;
  return (
    !it.stationId &&
    it.status === 'servis' &&
    it.createdBy === actor.user.id &&
    gecen >= 0 &&
    gecen < VOID_GRACE_MS &&
    !o.billPrintedAt &&
    kasadaEkAcik('magazaSatis', t) &&
    !orderPayments(t, o.id).length &&
    !fiscalHeldQty(t, o.id).size
  );
}

/**
 * Kalem iptali. `refund`: kapanmış siparişte kalem iadesinin parçası (refundItems): denetimde "iade etti", hesap
 * yazdırıldıktan sonra iptal sayılmaz (iade zaten yetkili onaylı ve kendi kaydıyla; patron panelinin "Hesap
 * yazdırıldıktan sonra iptal" uyarısı her iadede yanıyordu; inceleme, 23 Kas 2026)
 */
export function voidItem(t: Tx, actor: Actor, fx: Effects, orderId: string, input: { itemId: string; qty?: number; reason: string; refund?: boolean }): OrderRow {
  const o = loadOrder(t, orderId);
  assertOpen(o);
  assertPosOrder(o);
  // Kalem iadesi ödemeleri önce iptal edip kalanı geri yazar: arada bekleyen görünen elle işleme sorulmaz
  if (input.refund) assertNoPendingDevice(t, orderId);
  else assertHesapSerbest(t, orderId);
  const it = loadItem(t, orderId, input.itemId);
  if (it.voided) throw conflict(ileti('hata.kalemZatenIptal'));
  const reason = input.reason.trim();
  if (!reason) throw bad(ileti('hata.reason_required.iptal'), 'reason_required');
  const unpaid = it.qty - it.paidQty;
  const qty = Math.max(1, Math.min(input.qty ?? unpaid, it.qty));
  if (qty > unpaid) throw conflict(ileti('hata.item_paid.iptal'), 'item_paid');

  const now = Date.now();
  // Ödeme bekleyen kalem bara hiç gitmedi: gönderilmemiş satır gibi onaysız silinir, bar uyarılmaz
  const fresh =
    it.held ||
    (it.status === 'yeni' && !it.startedAt && it.createdBy === actor.user.id && now - it.sentAt < VOID_GRACE_MS) ||
    (!input.refund && yanlisOkutma(t, actor, o, it, now));
  const approverId = fresh ? null : need(actor, 'siparis.iptal', ileti('hata.onay.kalemIptal'));
  const afterSend = !fresh && it.status !== 'yeni';
  const value = qty * it.unitPrice;
  const before = calcFor(o, orderItems(t, orderId));

  splitItem(t, it, qty, {
    voided: true,
    voidReason: reason,
    voidBy: actor.user.id,
    voidApprovedBy: approverId,
    voidedAt: now,
    voidAfterSend: afterSend,
    // Hesap iptalden önce yazdırılmış mı: iptal anında (adisyonun yazdırma zamanı sonradan da dolar). İade sayılmaz
    voidAfterBill: !input.refund && !!o.billPrintedAt,
  });
  if (notStarted(it)) releasePortions(t, fx, actor.user.id, [{ productId: it.productId, qty }]);
  // Bekleyen son bar kalemi iptal edilince gel-al siparişi kalanların durumuna geçer (hepsi hazırsa "Hazır")
  const updated = it.stationId ? syncPickupDelivery(t, actor, fx, recalc(t, orderId)) : recalc(t, orderId);
  const afterBill = !input.refund && !!o.billPrintedAt;
  fx.audit(t, {
    userId: actor.user.id,
    approverId,
    action: 'item.void',
    // İadenin kalemi bilgi düzeyinde: uyarılarda iadenin özet kaydı görünür (refundItems)
    severity: fresh || input.refund ? 'info' : afterBill ? 'alarm' : 'uyari',
    orderId,
    entity: 'order_item',
    entityId: it.id,
    amount: value,
    message: `${actor.user.name} #${o.no} adisyonda ${qty}× ${it.name} ${input.refund ? 'iade etti' : 'iptal etti'} (${tl(value)}, ${reason})${afterBill ? ', hesap yazdırıldıktan sonra' : ''}`,
    data: { afterSend, fresh, ...(input.refund ? { refund: true } : {}) },
  });
  // İadede indirimi iade hesabı oranını koruyarak yeniden yazar (refundItems, `refundCalc`): büyüme denetimi iadenin
  // ara adımını görüp "indirim %22 iken %33 oldu" diye yanlış kayıt yazıyor, onaylayanda indirim yetkisi arıyordu
  if (!input.refund) approveDiscountShrink(t, actor, fx, orderId, before, `#${o.no} adisyonda ${qty}× ${it.name} iptal etti`);
  releaseSettledHeld(t, fx, orderId, actor.user.id);
  orderEvents(fx, updated, actor.user.id, 'item.voided');
  // Teslim edilmiş kalemin iptali (çoğu zaman iade) bar için iş değil: zil çalmaz (bar listesinde de görünmez, floor.ts)
  if (it.stationId && !it.held && it.status !== 'servis') fx.emit({ topic: 'kitchen', kind: 'ticket.void', orderId, stationId: it.stationId, byUserId: actor.user.id });
  return updated;
}

/**
 * Kalemi ciro dışı yazar: müşteriye ikram (`siparis.ikram`) ya da zayi (döküldü, yanlış hazırlandı; `siparis.odenmez`).
 * Geri alma yazanın yetkisini ister: ödenmez ya da zayi kaydını yalnız ikram yetkisi olan geri alamaz.
 */
/**
 * Tahsilatı platformun yaptığı paket siparişi (platform ödemesi kuryeye verilince yazılır, server/delivery/service.ts
 * afterDelivery) ciro dışı kapanmaz: sıfırla kapanan adisyona platform ödemesi hiç yazılmaz, uyuşmazlık alarmı da
 * düşmezdi. İptal platformdan gelir; kendi kuryemizin kapıda aldığı siparişte ikram ve zayi serbesttir.
 */
function assertNotPlatformCollected(t: Tx, o: OrderRow, neden: DilAnahtari = 'hata.paket.ciroDisi') {
  if (!o.platform) return;
  const row = t.select({ payload: schema.platformOrders.payload }).from(schema.platformOrders).where(eq(schema.platformOrders.orderId, o.id)).get();
  if (row?.payload.platformCollects) throw conflict(ileti(neden), 'platform_order');
}

/** Ödenmezin bağlanacağı kayıtlı kişi (istekte tür ve kimlik; ad sunucuda kayıttan okunur) */
export interface CompPersonInput {
  kind: CompPersonKind;
  id: string;
}

/** Kişi alanlarının boş hali: ödenmez olmayan kayıt ve geri alma */
const NO_COMP_PERSON = { compPersonKind: null, compPersonId: null, compPersonName: null } as const;

/**
 * Ödenmezin kişisi: ödenmezde zorunlu, ikram ve zayide reddedilir. Personel etkin bir kullanıcı, müşteri kayıtlı bir
 * müşteri olmalı; adın o anki kopyası kalem ve adisyona yazılır (kişi sonradan silinse ya da adı değişse de okunur).
 */
function resolveCompPerson(t: Tx, kind: CompKind, person: CompPersonInput | null | undefined): { compPersonKind: CompPersonKind; compPersonId: string; compPersonName: string } | null {
  if (kind !== 'odenmez') {
    if (person) throw bad(ileti('hata.odenmez.kisiYok'), 'person_not_allowed');
    return null;
  }
  if (!person?.id) throw bad(ileti('hata.odenmez.kisiGerekli'), 'person_required');
  if (person.kind === 'user') {
    const u = t.select({ id: schema.users.id, name: schema.users.name, active: schema.users.active }).from(schema.users).where(eq(schema.users.id, person.id)).get();
    if (!u) throw notFound('Personel');
    if (!u.active) throw conflict(ileti('hata.odenmez.kisiKapali', { ad: u.name }), 'person_inactive');
    return { compPersonKind: 'user', compPersonId: u.id, compPersonName: u.name };
  }
  const c = t.select({ id: schema.customers.id, name: schema.customers.name }).from(schema.customers).where(eq(schema.customers.id, person.id)).get();
  if (!c) throw notFound('Müşteri');
  return { compPersonKind: 'customer', compPersonId: c.id, compPersonName: c.name };
}

/** Denetim iletisinde kişi: "Garson adına (personel)", "Ayşe Yılmaz adına (müşteri)" */
const personNote = (p: { compPersonKind: CompPersonKind; compPersonName: string }) => `${p.compPersonName} adına (${p.compPersonKind === 'user' ? 'personel' : 'müşteri'})`;

export function compItem(
  t: Tx,
  actor: Actor,
  fx: Effects,
  orderId: string,
  input: { itemId: string; qty?: number; reason: string; undo?: boolean; kind?: CompKind; person?: CompPersonInput | null },
): OrderRow {
  const o = loadOrder(t, orderId);
  assertOpen(o);
  assertPosOrder(o);
  assertHesapSerbest(t, orderId);
  if (!input.undo) assertNotPlatformCollected(t, o);
  const it = loadItem(t, orderId, input.itemId);
  if (it.voided) throw conflict(ileti('hata.odenmez.iptalKalem'));

  if (input.undo) {
    if (!it.complimentary) throw conflict(ileti('hata.odenmez.kayitYok'));
    const was: CompKind = it.compKind ?? 'ikram';
    const approverId = need(actor, compPermission(was), ileti('hata.odenmez.geriAlOnay', { tur: { anahtar: `cirodisi.ad.${was}` } }));
    // Geri alma kişiyi de temizler; adisyonda başka ödenmez kalem kalmadıysa adisyonun kişisi de silinir
    t.update(schema.orderItems).set({ complimentary: false, compReason: null, compBy: null, compKind: null, ...NO_COMP_PERSON }).where(eq(schema.orderItems.id, it.id)).run();
    if (o.compPersonId && !orderItems(t, orderId).some((i) => i.complimentary && i.compKind === 'odenmez')) {
      t.update(schema.orders).set(NO_COMP_PERSON).where(eq(schema.orders.id, orderId)).run();
    }
    const updated = recalc(t, orderId);
    const what = was === 'ikram' ? 'ikramını' : `${COMP_LABEL[was].toLocaleLowerCase('tr-TR')} kaydını`;
    const whose = it.compPersonKind && it.compPersonName ? ` (${personNote({ compPersonKind: it.compPersonKind, compPersonName: it.compPersonName })})` : '';
    fx.audit(t, {
      userId: actor.user.id,
      approverId,
      action: 'item.uncomp',
      orderId,
      entityId: it.id,
      message: `${actor.user.name} #${o.no} adisyonda ${it.name} ${what} geri aldı${whose}`,
      data: { kind: was, ...(it.compPersonId ? { person: { kind: it.compPersonKind, id: it.compPersonId, name: it.compPersonName } } : {}) },
    });
    uyarilariTazele(t, fx, orderId, true);
    orderEvents(fx, updated, actor.user.id, 'item.uncomped');
    return updated;
  }

  const kind: CompKind = input.kind ?? 'ikram';
  const label = COMP_LABEL[kind];
  const approverId = need(actor, compPermission(kind), kind === 'ikram' ? ileti('hata.odenmez.ikramOnay') : ileti('hata.odenmez.yazOnay', { tur: { anahtar: `cirodisi.ad.${kind}` } }));
  if (it.complimentary) throw conflict(ileti('hata.odenmez.zaten'));
  const person = resolveCompPerson(t, kind, input.person);
  const reason = input.reason.trim();
  if (!reason) throw bad(ileti('hata.odenmez.nedenGerekli', { tur: { anahtar: `cirodisi.ad.${kind}` } }), 'reason_required');
  const unpaid = it.qty - it.paidQty;
  const qty = Math.max(1, Math.min(input.qty ?? unpaid, it.qty));
  if (qty > unpaid) throw conflict(kind === 'ikram' ? ileti('hata.odenmez.odenmisIkram') : ileti(kind === 'zayi' ? 'hata.odenmez.odenmisZayi' : 'hata.odenmez.odenmisOdenmez'), 'item_paid');
  const value = qty * it.unitPrice;
  const before = calcFor(o, orderItems(t, orderId));
  const comped = splitItem(t, it, qty, { complimentary: true, compReason: reason, compBy: actor.user.id, compKind: kind, discount: 0, ...(person ?? NO_COMP_PERSON) });
  const updated = recalc(t, orderId);
  const did = kind === 'zayi' ? 'zayi yazdı' : kind === 'odenmez' ? 'ödenmez yazdı' : 'ikram etti';
  fx.audit(t, {
    userId: actor.user.id,
    approverId,
    action: kind === 'zayi' ? 'item.zayi' : kind === 'odenmez' ? 'item.odenmez' : 'item.comp',
    severity: 'uyari',
    orderId,
    entity: 'order_item',
    entityId: it.id,
    amount: value,
    message: `${actor.user.name} #${o.no} adisyonda ${qty}× ${it.name} ${did}${person ? `: ${personNote(person)}` : ''} (${tl(value)}, ${reason})`,
    // Satırın bir kısmıysa parça yeni kimliktedir: Raporlar'ın onaylayanı kaydı satıra bununla bağlar
    data: { kind, itemId: comped.id, ...(person ? { person: { kind: person.compPersonKind, id: person.compPersonId, name: person.compPersonName } } : {}) },
  });
  approveDiscountShrink(t, actor, fx, orderId, before, `#${o.no} adisyonda ${qty}× ${it.name} ${did}`);
  releaseSettledHeld(t, fx, orderId, actor.user.id);
  orderEvents(fx, updated, actor.user.id, 'item.comped');
  return updated;
}

/**
 * Adisyonun tamamı ciro dışı kapanır: müşteriye ikram, ödenmez (personel yemeği, patron hesabı) ya da zayi (döküldü,
 * yanlış hazırlandı). Ödenmemiş bütün kalemler ikram işaretlenir (türüyle), adisyon sıfır tutarla kapanır. Yalnız hiç
 * ödeme alınmamış adisyonda: tutarla alınan ödeme kaleme bağlı değildir, kalanı kalem kalem ikram edilir. Ödenmez ve
 * zayi ayrı yetki ister (`siparis.odenmez`).
 */
export function compOrder(t: Tx, actor: Actor, fx: Effects, orderId: string, input: { kind: CompKind; reason: string; person?: CompPersonInput | null }): OrderRow {
  needDirect(actor, 'siparis.al');
  const o = loadOrder(t, orderId);
  assertOpen(o);
  assertPosOrder(o);
  assertHesapSerbest(t, orderId);
  assertNotPlatformCollected(t, o);
  // Çalışan oda sayacı kalem görünmeyen ücrettir: önce durdurulup satıra yazılır, sonra ikram edilir
  assertNoActiveRoom(t, orderId);
  // Cihazda kesilmiş ama AsilPOS'a işlenmemiş fiş: kalemler cihazda ödenmiş olabilir, ödenmez yazılmaz
  if (fiscalHeldQty(t, orderId).size) throw conflict(ileti('hata.yazarkasa.islenmemisFis'), 'okc_unresolved');
  const label = COMP_LABEL[input.kind];
  const approverId = need(actor, compPermission(input.kind), input.kind === 'ikram' ? ileti('hata.odenmez.ikramOnay') : ileti('hata.odenmez.kapatOnay', { tur: { anahtar: `cirodisi.ad.${input.kind}` } }));
  if (orderPayments(t, orderId).some((p) => !p.refundedAt)) throw conflict(ileti('hata.odenmez.odemeAlinmis'), 'has_payments');
  const person = resolveCompPerson(t, input.kind, input.person);
  const reason = input.reason.trim();
  if (!reason) throw bad(ileti('hata.odenmez.nedenGerekli', { tur: { anahtar: `cirodisi.ad.${input.kind}` } }), 'reason_required');
  const live = orderItems(t, orderId).filter((i) => !i.voided && !i.complimentary);
  if (!live.length) throw conflict(ileti('hata.odenmez.ucretliYok'), 'nothing_to_comp');
  for (const it of live) {
    t.update(schema.orderItems)
      .set({ complimentary: true, compReason: reason, compBy: actor.user.id, compKind: input.kind, discount: 0, ...(person ?? NO_COMP_PERSON) })
      .where(eq(schema.orderItems.id, it.id))
      .run();
  }
  // Kalmayan ücretin indirimi de kalmaz: sıfır tutarlı adisyonda açık indirim raporda iz bırakmasın. Ödenmezde kişi
  // adisyona da yazılır (kalemlerle aynı)
  t.update(schema.orders)
    .set({ discountType: null, discountValue: null, discountReason: null, ...(person ?? NO_COMP_PERSON) })
    .where(eq(schema.orders.id, orderId))
    .run();
  const value = live.reduce((a, i) => a + i.qty * i.unitPrice, 0);
  const updated = recalc(t, orderId);
  if (updated.total !== 0) throw conflict(ileti('hata.adisyon.kalan', { tutar: tl(updated.total) }), 'due');
  closeOrderRow(t, fx, updated, actor.user.id);
  const did = input.kind === 'ikram' ? 'tamamını ikram etti' : `${label.toLocaleLowerCase('tr-TR')} kapattı${person ? `: ${personNote(person)}` : ''}`;
  fx.audit(t, {
    userId: actor.user.id,
    approverId,
    action: input.kind === 'ikram' ? 'order.comp' : `order.${input.kind}`,
    // Hesap yazdırıldıktan sonra sıfırlamak, parayı alıp adisyonu ücretsiz kapatma örüntüsüdür (iptaldeki gibi)
    severity: o.billPrintedAt ? 'alarm' : 'uyari',
    orderId,
    amount: value,
    message: `${actor.user.name} #${o.no} adisyonu ${did} (${tl(value)}, ${reason})${o.billPrintedAt ? ', hesap yazdırıldıktan sonra' : ''}`,
    data: { kind: input.kind, items: live.length, itemIds: live.map((i) => i.id), ...(person ? { person: { kind: person.compPersonKind, id: person.compPersonId, name: person.compPersonName } } : {}) },
  });
  const closed = loadOrder(t, orderId);
  orderEvents(fx, closed, actor.user.id, 'order.closed');
  fx.emit({ topic: 'cash', kind: 'order.comped', orderId, byUserId: actor.user.id });
  return closed;
}

/**
 * Adisyondaki bütün indirimlerin (kalem + adisyon) brüt tutara oranı. İndirim sınırı tek tek indirime değil bu
 * toplam etkiye uygulanır: %10 sınırlı kişi kaleme %10, adisyona %10 verip %19 indirim yapamaz (denetim, 26 Eki 2026).
 */
function totalDiscountPct(totals: Pick<OrderTotals, 'gross' | 'lineDiscounts' | 'orderDiscount'>): number {
  return totals.gross > 0 ? ((totals.lineDiscounts + totals.orderDiscount) * 100) / totals.gross : 0;
}

/** Adisyonların bugünkü kalemleriyle hesaplanan adisyon indirimi toplamı */
function orderDiscountOf(t: Tx | DB, ...orderIds: string[]): number {
  return orderIds.reduce((a, id) => a + calcFor(loadOrder(t, id), orderItems(t, id)).orderDiscount, 0);
}

/**
 * Birleştirme ve kalem taşıma, hedefin adisyon indirimini gelen kalemlere de uygular. İndirim toplamı büyüdüyse bu
 * yeni bir indirimdir: indirim yetkisi ya da yetkili onayı ister ve denetime yazılır. Yoksa yalnız `masa.islem`'i
 * olan garson başka masanın hesabını indirimli adisyona alıp indirimsiz kalemleri indirimli kapatırdı.
 */
function approveDiscountGrowth(t: Tx, actor: Actor, fx: Effects, target: OrderRow, growth: number, what: string) {
  // Aynı oranlı iki indirimli adisyon birleşince yüzdenin yuvarlaması toplamı 1-2 kuruş oynatabilir: indirim büyümesi değil.
  // Tam şilinde (kesir 0) yuvarlama birimi ana birimdir
  if (growth <= 2 * birimAdimi(paraKesri())) return;
  const pct = totalDiscountPct(calcFor(target, orderItems(t, target.id)));
  const approverId = discountApproval(actor, pct, 'İndirimli adisyona gelen kalemler de indirimli olur; yetkili onayı gerektirir');
  fx.audit(t, {
    userId: actor.user.id,
    approverId,
    action: 'order.discount',
    severity: pct >= getSettings().alertDiscountPct ? 'uyari' : 'info',
    orderId: target.id,
    amount: growth,
    message: `${actor.user.name} ${what}; #${target.no} adisyonun indirimi gelen kalemlere de uygulandı (${tl(growth)}, adisyonda toplam %${Math.round(pct)})`,
  });
}

/**
 * Adisyonu küçülten işlem (kalem iptali, ikram, başka adisyona taşıma) saklı indirimi kalan kalemlerde büyütür: tutar
 * indirimi aynı kalır, kalem indirimi kalanın daha büyük payı olur. Sınır yalnız indirim anında denetlendiği için %10
 * sınırlı kasiyer 10 lattelik adisyona %10 tutar indirimi verip 9 latteyi "yanlış giriş" diye iptal edince 1 latte
 * bedava kapanıyordu (gözden geçirme, 27 Eki 2026). Önceki orandan fazlası yeni indirimdir: kalan kalemlerdeki toplam
 * oran işlemi yapanın sınırında olmalı ya da yetkili onaylamalı, denetime yazılır. Yüzde adisyon indirimi oranını
 * korur, onay istemez. Adisyon iptali bütün kalemleri iptal eder; geride indirim kalmaz.
 */
function approveDiscountShrink(t: Tx, actor: Actor, fx: Effects, orderId: string, before: OrderTotals, what: string) {
  const o = loadOrder(t, orderId);
  const after = calcFor(o, orderItems(t, orderId));
  const growth = discountGrowth(before, after);
  // Yüzde indirimlerin yuvarlaması 1-2 kuruş oynatabilir: indirim büyümesi değil (tam şilinde 1-2 şilin)
  if (growth <= 2 * birimAdimi(paraKesri())) return;
  const was = Math.round(totalDiscountPct(before) * 10) / 10;
  const pct = totalDiscountPct(after);
  const shown = Math.round(pct * 10) / 10;
  const approverId = discountApproval(actor, pct, ileti('hata.onay.kalanIndirim', { oran: shown }));
  fx.audit(t, {
    userId: actor.user.id,
    approverId,
    action: 'order.discount',
    severity: pct >= getSettings().alertDiscountPct ? 'uyari' : 'info',
    orderId,
    amount: growth,
    message: `${actor.user.name} ${what}; #${o.no} adisyonda kalan kalemlerin indirimi %${was} iken %${shown} oldu (${tl(growth)} fazla indirim)`,
    data: { beforePct: was, pct: shown },
  });
}

function discountApproval(actor: Actor, pct: number, reason: string | SozluIleti = ileti('hata.onay.indirim')): string | null {
  const approverId = need(actor, 'siparis.indirim', reason);
  if (!approverId && pct > actor.user.maxDiscountPct) {
    // Kullanıcının indirim yetkisi var ama sınırı aşıyor: üst sınırı yeten bir yetkili onaylamalı. Sınır ve onaylayanın adı
    // şubenin dilindeki iletiye de girer (KS09)
    if (!actor.approver) {
      throw new HttpError(403, ileti('hata.onay.indirimSiniri', { oran: actor.user.maxDiscountPct }), 'approval_required', { permission: 'siparis.indirim' });
    }
    // Yetkisi olmayanın PIN'i hatalı PIN'le aynı yanıtı alır (adı söylenmez); yetkisi olanın sınırı söylenir
    const id = approverFor(actor, 'siparis.indirim');
    if (pct > actor.approver.maxDiscountPct) {
      throw new HttpError(403, ileti('hata.approval_forbidden.indirim', { ad: actor.approver.name, oran: actor.approver.maxDiscountPct }), 'approval_forbidden');
    }
    return id;
  }
  if (approverId && actor.approver && pct > actor.approver.maxDiscountPct) {
    throw new HttpError(403, ileti('hata.approval_forbidden.indirim', { ad: actor.approver.name, oran: actor.approver.maxDiscountPct }), 'approval_forbidden');
  }
  return approverId;
}

export function setItemDiscount(
  t: Tx,
  actor: Actor,
  fx: Effects,
  orderId: string,
  input: { itemId: string; type: 'percent' | 'amount'; value: number; reason: string },
): OrderRow {
  // İndirimi kaldırmak da adisyonu değiştirir: sipariş yetkisi ister (bar ekranı onaylı indirimi geri alamasın)
  needDirect(actor, 'siparis.al');
  const o = loadOrder(t, orderId);
  assertOpen(o);
  assertPosOrder(o);
  assertHesapSerbest(t, orderId);
  const it = loadItem(t, orderId, input.itemId);
  if (it.voided || it.complimentary) throw conflict(ileti('hata.indirimIptalKalem'));
  if (it.paidQty > 0) throw conflict(ileti('hata.item_paid.indirim'), 'item_paid');
  const gross = lineGross(it);
  const raw = input.type === 'percent' ? percentOf(gross, Math.min(100, Math.max(0, input.value))) : Math.min(gross, Math.max(0, Math.trunc(input.value)));
  // Kesir 0 (tam şilin): indirim sonrası satır tam ana birim, indirim de ona göre saklanır (calcOrder ile aynı); Türk
  // lirasında tutar aynı
  const amount = raw > 0 ? Math.min(gross, Math.max(0, gross - birimeYuvarla(gross - raw, paraKesri()))) : raw;
  const pct = gross > 0 ? (amount * 100) / gross : 0;
  // Sınır adisyondaki toplam indirime de uygulanır: kalem indirimi adisyon indiriminin üstüne biner
  const total = totalDiscountPct(calcFor(o, orderItems(t, orderId).map((i) => (i.id === it.id ? { ...i, discount: amount } : i))));
  const limitPct = Math.max(pct, total);
  const reason = input.reason.trim();
  if (amount > 0 && !reason) throw bad(ileti('hata.reason_required.indirim'), 'reason_required');
  const approverId = amount > 0 ? discountApproval(actor, limitPct) : null;
  t.update(schema.orderItems)
    .set({ discount: amount, discountReason: amount > 0 ? reason : null })
    .where(eq(schema.orderItems.id, it.id))
    .run();
  const updated = recalc(t, orderId);
  // Kaldırılan indirim de denetime yazılır: onaylı indirimi kimin geri aldığı görünür
  if (amount === 0 && it.discount > 0) {
    fx.audit(t, {
      userId: actor.user.id,
      action: 'item.discount_removed',
      orderId,
      entityId: it.id,
      amount: it.discount,
      message: `${actor.user.name} #${o.no} adisyonda ${it.name} kalemindeki ${tl(it.discount)} indirimi kaldırdı`,
    });
  }
  if (amount > 0) {
    fx.audit(t, {
      userId: actor.user.id,
      approverId,
      action: 'item.discount',
      severity: limitPct >= getSettings().alertDiscountPct ? 'uyari' : 'info',
      orderId,
      entityId: it.id,
      amount,
      message: `${actor.user.name} #${o.no} adisyonda ${it.name} için ${tl(amount)} indirim yaptı (%${Math.round(pct)}${Math.round(total) > Math.round(pct) ? `, adisyonda toplam %${Math.round(total)}` : ''}, ${reason})`,
    });
  }
  releaseSettledHeld(t, fx, orderId, actor.user.id);
  orderEvents(fx, updated, actor.user.id, 'item.discount');
  return updated;
}

export function setOrderDiscount(
  t: Tx,
  actor: Actor,
  fx: Effects,
  orderId: string,
  input: { type: 'percent' | 'amount'; value: number; reason: string } | null,
): OrderRow {
  // İndirimi kaldırmak da adisyonu değiştirir: sipariş yetkisi ister (bar ekranı onaylı indirimi geri alamasın)
  needDirect(actor, 'siparis.al');
  const o = loadOrder(t, orderId);
  assertOpen(o);
  assertPosOrder(o);
  assertHesapSerbest(t, orderId);
  if (!input || input.value <= 0) {
    const removed = o.discountType ? calcFor(o, orderItems(t, orderId)).orderDiscount : 0;
    t.update(schema.orders).set({ discountType: null, discountValue: null, discountReason: null, discountBy: null }).where(eq(schema.orders.id, orderId)).run();
    const updated = recalc(t, orderId);
    if (updated.paid > updated.total) throw conflict(ileti('hata.odemeYeniTutariAsiyor'));
    // Kaldırılan indirim de denetime yazılır: onaylı indirimi kimin geri aldığı görünür
    if (o.discountType) {
      fx.audit(t, {
        userId: actor.user.id,
        action: 'order.discount_removed',
        orderId,
        amount: removed,
        message: `${actor.user.name} #${o.no} adisyondaki ${tl(removed)} indirimi kaldırdı`,
      });
    }
    orderEvents(fx, updated, actor.user.id, 'order.discount');
    return updated;
  }
  const reason = input.reason.trim();
  if (!reason) throw bad(ileti('hata.reason_required.indirim'), 'reason_required');
  const value = input.type === 'percent' ? Math.min(100, Math.max(0, Math.round(input.value))) : Math.max(0, Math.trunc(input.value));
  const items = orderItems(t, orderId);
  const before = calcFor({ ...o, discountType: null, discountValue: null }, items);
  const subtotal = before.gross - before.lineDiscounts;
  // Boş adisyona indirim verilmez: yetki ve uyarı eşiği tutara göre ölçülür, sonra eklenen kalemlere sessizce uygulanırdı
  if (subtotal <= 0) throw bad(ileti('hata.empty_order'), 'empty_order');
  const raw = input.type === 'percent' ? percentOf(subtotal, value) : Math.min(subtotal, value);
  // Kesir 0: indirim sonrası ara toplam tam ana birim (calcOrder ile aynı); Türk lirasında tutar aynı
  const amount = raw > 0 ? Math.min(subtotal, Math.max(0, subtotal - birimeYuvarla(subtotal - raw, paraKesri()))) : raw;
  // Tutar indirimi uygulanan tutarla saklanır: ara toplamdan büyük tutar (₺19,50 yerine ₺1.950) %100 olarak onaylanır,
  // fazlası saklansaydı sonra eklenen kalemler onaysız ve denetime yazılmadan indirimli olurdu (yüzde de 100'e kırpılır)
  const stored = input.type === 'amount' ? amount : value;
  const pct = subtotal > 0 ? (amount * 100) / subtotal : 0;
  // Sınır kalem indirimleriyle birlikte toplam etkiye uygulanır (toplam oran, kalem indirimi varken adisyonunkinden büyük)
  const total = totalDiscountPct(calcFor({ ...o, discountType: input.type, discountValue: stored }, items));
  const approverId = discountApproval(actor, Math.max(pct, total));
  t.update(schema.orders)
    .set({ discountType: input.type, discountValue: stored, discountReason: reason, discountBy: approverId ?? actor.user.id })
    .where(eq(schema.orders.id, orderId))
    .run();
  const updated = recalc(t, orderId);
  if (updated.paid > updated.total) throw conflict(ileti('hata.odemeIndirimliTutariAsiyor'));
  fx.audit(t, {
    userId: actor.user.id,
    approverId,
    action: 'order.discount',
    severity: Math.max(pct, total) >= getSettings().alertDiscountPct ? 'uyari' : 'info',
    orderId,
    amount,
    message: `${actor.user.name} #${o.no} adisyona ${tl(amount)} indirim yaptı (%${Math.round(pct)}${Math.round(total) > Math.round(pct) ? `, adisyonda toplam %${Math.round(total)}` : ''}, ${reason})`,
  });
  releaseSettledHeld(t, fx, orderId, actor.user.id);
  orderEvents(fx, updated, actor.user.id, 'order.discount');
  return updated;
}

// ─── Masa işlemleri ──────────────────────────────────────────────────────────

export function updateOrder(
  t: Tx,
  actor: Actor,
  fx: Effects,
  orderId: string,
  input: { guests?: number; note?: string | null; waiterId?: string; customerId?: string | null },
): OrderRow {
  needDirect(actor, 'siparis.al');
  const o = loadOrder(t, orderId);
  assertOpen(o);
  const patch: Partial<OrderRow> = { updatedAt: Date.now() };
  if (input.guests != null) patch.guests = Math.max(1, Math.min(99, Math.trunc(input.guests)));
  if (input.note !== undefined) patch.note = input.note?.trim() || null;
  if (input.customerId !== undefined) {
    bekleyenSatisinMusterisiDegismez(t, orderId);
    if (input.customerId) {
      const c = t.select({ id: schema.customers.id }).from(schema.customers).where(eq(schema.customers.id, input.customerId)).get();
      if (!c) throw notFound('Müşteri');
    }
    patch.customerId = input.customerId;
  }
  if (input.waiterId && input.waiterId !== o.waiterId) {
    need(actor, 'masa.islem');
    const w = t.select().from(schema.users).where(eq(schema.users.id, input.waiterId)).get();
    if (!w || !w.active) throw notFound('Personel');
    patch.waiterId = w.id;
    fx.audit(t, { userId: actor.user.id, action: 'order.waiter', orderId, message: `#${o.no} adisyonun garsonu ${w.name} oldu` });
  }
  t.update(schema.orders).set(patch).where(eq(schema.orders.id, orderId)).run();
  const updated = loadOrder(t, orderId);
  orderEvents(fx, updated, actor.user.id, 'order.updated');
  return updated;
}

/**
 * Gönderilmiş kaleme not (adisyon ekranındaki kalem işlemlerinden "Not"): bar fişi ve hesap notu canlı görür. Parasal
 * değildir, denetim kaydına yazılmaz; iptal edilmiş kaleme ve kapanmış adisyona yazılmaz. Boş not siler.
 */
export function setItemNote(t: Tx, actor: Actor, fx: Effects, orderId: string, itemId: string, note: string | null): OrderRow {
  needDirect(actor, 'siparis.al');
  const o = loadOrder(t, orderId);
  assertOpen(o);
  assertPosOrder(o);
  const it = loadItem(t, orderId, itemId);
  if (it.voided) throw conflict(ileti('hata.iptalKalemeNot'));
  const text = note?.trim().slice(0, 200) || null;
  t.update(schema.orderItems).set({ note: text }).where(eq(schema.orderItems.id, it.id)).run();
  t.update(schema.orders).set({ updatedAt: Date.now(), version: sql`${schema.orders.version} + 1` }).where(eq(schema.orders.id, orderId)).run();
  const updated = loadOrder(t, orderId);
  orderEvents(fx, updated, actor.user.id, 'item.note');
  if (it.stationId) fx.emit({ topic: 'kitchen', kind: 'ticket.updated', orderId, stationId: it.stationId, byUserId: actor.user.id });
  return updated;
}

/**
 * Yarı self servis: tezgâh ya da gel-al siparişine masa no / numaratör ("12") yazar ya da siler. Parasal değildir:
 * ödeme alındıktan sonra da düzeltilebilir (tezgâh satışı ödemeyle kapanır, sipariş barda hazırlanırken). Bar
 * ekranı, çağrı ekranı ve masa listesi yenilensin diye kitchen ve orders konularına olay düşer.
 */
export function setNumarator(t: Tx, actor: Actor, fx: Effects, orderId: string, raw: string | null): OrderRow {
  if (!can(actor.user, 'siparis.al')) needDirect(actor, 'odeme.al');
  const o = loadOrder(t, orderId);
  if (o.status !== 'acik' && o.status !== 'kapali') throw conflict(ileti('hata.adisyon.masaNoKapali'), 'order_closed');
  if (o.source !== 'pos') throw conflict(ileti('hata.adisyon.masaNoOnline'), 'online_order');
  if (o.type !== 'tezgah' && o.type !== 'gelal') throw bad(ileti('hata.adisyon.masaNoTur'));
  const value = normalizeNumarator(raw);
  if (value === undefined) throw bad(ileti('hata.adisyon.masaNoGecersiz'), 'numarator_invalid');
  if (value === o.numarator) return o;
  if (o.status === 'kapali') {
    // Gün sonu alınmış günün adisyonu Z'ye yazılmıştır: masa no da o günün kaydıdır, değişmez
    const day = t.select({ closedAt: schema.businessDays.closedAt }).from(schema.businessDays).where(eq(schema.businessDays.id, o.dayId)).get();
    if (day?.closedAt) throw conflict(ileti('hata.adisyon.masaNoGunKapandi'), 'day_closed');
  }
  t.update(schema.orders).set({ numarator: value, updatedAt: Date.now() }).where(eq(schema.orders.id, orderId)).run();
  // Ödenmiş adisyonda değişiklik sonradan yapılan düzeltmedir: denetime yazılır (açık satışta sipariş almanın parçası)
  if (o.status === 'kapali') {
    const label = (n: string | null) => (n ? numaratorLabel(n) : 'masa no yok');
    fx.audit(t, { userId: actor.user.id, action: 'order.numarator', orderId, message: `#${o.no} ödenmiş adisyon: ${label(o.numarator)} → ${label(value)}` });
  }
  const updated = loadOrder(t, orderId);
  orderEvents(fx, updated, actor.user.id, 'order.numarator');
  fx.emit({ topic: 'kitchen', kind: 'ticket.updated', orderId, byUserId: actor.user.id });
  return updated;
}

export function moveOrder(t: Tx, actor: Actor, fx: Effects, orderId: string, tableId: string): OrderRow {
  const approverId = need(actor, 'masa.islem');
  const o = loadOrder(t, orderId);
  assertOpen(o);
  // Sitede ödenmiş siparişin masası sitenin (senkron geri yazar); "masa" adisyonuna dönüp odaya da taşınmaz
  assertPosOrder(o);
  const table = t.select().from(schema.tables).where(eq(schema.tables.id, tableId)).get();
  if (!table || !table.active) throw notFound('Masa');
  if (o.tableId === tableId) return o;
  // Masada yalnız sitede ödenmiş online sipariş varsa masa dolu sayılmaz (onunla birleştirilemez de)
  const busy = t.select({ id: schema.orders.id }).from(schema.orders).where(openCheckOn(tableId)).get();
  if (busy) throw conflict(ileti('hata.adisyon.masaDolu', { masa: table.name }), 'table_busy');
  const fromTable = o.tableId;
  // Masaya oturan siparişin yeri artık masadır: masa no / numaratör kalırsa bar fişi ve çağrı ekranı eski masayı gösterirdi
  t.update(schema.orders)
    .set({ tableId, type: 'masa', numarator: null, updatedAt: Date.now() })
    .where(eq(schema.orders.id, orderId))
    .run();
  // Masaya oturan tezgâh satışı: ödeme bekleyen kalem masada beklemez (hesap sonda ödenir), bara gider
  releaseHeld(t, fx, orderId, actor.user.id);
  t.update(schema.roomSessions).set({ tableId }).where(and(eq(schema.roomSessions.orderId, orderId), isNull(schema.roomSessions.endedAt))).run();
  fx.audit(t, { userId: actor.user.id, approverId, action: 'order.move', orderId, message: `#${o.no} adisyon ${table.name} masasına taşındı` });
  const updated = loadOrder(t, orderId);
  orderEvents(fx, updated, actor.user.id, 'order.moved');
  if (fromTable) fx.emit({ topic: 'tables', kind: 'order.moved', tableId: fromTable, byUserId: actor.user.id });
  if (o.numarator) fx.emit({ topic: 'kitchen', kind: 'ticket.updated', orderId, byUserId: actor.user.id });
  return updated;
}

export function mergeOrders(t: Tx, actor: Actor, fx: Effects, targetId: string, sourceId: string): OrderRow {
  const approverId = need(actor, 'masa.islem');
  if (targetId === sourceId) throw bad(ileti('hata.adisyon.ayniBirlesmez'));
  const target = loadOrder(t, targetId);
  const source = loadOrder(t, sourceId);
  assertOpen(target);
  assertOpen(source);
  assertPosOrder(target);
  assertPosOrder(source);
  assertNotPlatform(target);
  assertNotPlatform(source);
  assertHesapSerbest(t, targetId);
  assertHesapSerbest(t, sourceId);
  const discountBefore = orderDiscountOf(t, targetId, sourceId);
  t.update(schema.orderItems).set({ orderId: targetId }).where(eq(schema.orderItems.orderId, sourceId)).run();
  // Ödeme bekleyen kalem masa adisyonunda beklemez: hedef tezgâh satışı değilse bara gider
  if (!holdsUntilPaid(target)) releaseHeld(t, fx, targetId, actor.user.id);
  t.update(schema.payments).set({ orderId: targetId }).where(eq(schema.payments.orderId, sourceId)).run();
  t.update(schema.roomSessions).set({ orderId: targetId }).where(eq(schema.roomSessions.orderId, sourceId)).run();
  // Yazarkasa fişleri de ödemeleriyle birlikte gider: fiş iptali hedef adisyondan düşer, sonraki sepet o fişleri bilir
  t.update(schema.fiscalReceipts).set({ orderId: targetId }).where(eq(schema.fiscalReceipts.orderId, sourceId)).run();
  t.update(schema.orders)
    .set({ status: 'birlesti', mergedInto: targetId, closedAt: Date.now(), closedBy: actor.user.id, updatedAt: Date.now() })
    .where(eq(schema.orders.id, sourceId))
    .run();
  // Paylaşım birleşmede kalkar: iki hesabın pay numaraları karışır (ödenmiş payların etiketi kalır)
  t.update(schema.orders)
    .set({ guests: target.guests + source.guests, customerId: target.customerId ?? source.customerId, splitPeople: null, splitAmounts: null, splitResetAt: null })
    .where(eq(schema.orders.id, targetId))
    .run();
  recalc(t, sourceId);
  // Gelen kalemler kasanın gel-al siparişinin aşamasını değiştirir (teslim edilmişe bekleyen kalem: "Hazırlanıyor")
  const updated = syncPickupDelivery(t, actor, fx, recalc(t, targetId), `#${source.no} adisyonun kalemi barda`);
  approveDiscountGrowth(t, actor, fx, updated, orderDiscountOf(t, targetId) - discountBefore, `#${source.no} adisyonu #${target.no} ile birleştirdi`);
  fx.audit(t, { userId: actor.user.id, approverId, action: 'order.merge', orderId: targetId, message: `#${source.no} adisyon #${target.no} ile birleştirildi` });
  orderEvents(fx, updated, actor.user.id, 'order.merged');
  orderEvents(fx, source, actor.user.id, 'order.merged');
  return updated;
}

/** Seçilen kalemleri (adetleriyle) başka masaya ya da adisyona taşır: hesap bölme. */
export function transferItems(
  t: Tx,
  actor: Actor,
  fx: Effects,
  orderId: string,
  input: { items: { itemId: string; qty: number }[]; tableId?: string | null; targetOrderId?: string | null },
): { source: OrderRow; target: OrderRow } {
  const approverId = need(actor, 'masa.islem');
  const source = loadOrder(t, orderId);
  assertOpen(source);
  assertPosOrder(source);
  assertNotPlatform(source);
  assertHesapSerbest(t, orderId);
  if (!input.items.length) throw bad(ileti('hata.adisyon.tasinacakYok'));

  let target: OrderRow;
  if (input.targetOrderId) {
    target = loadOrder(t, input.targetOrderId);
    assertOpen(target);
    assertPosOrder(target);
    assertNotPlatform(target);
  } else {
    const tableId = input.tableId ?? source.tableId;
    const existing =
      input.tableId && input.tableId !== source.tableId
        ? // Sitede ödenmiş QR siparişine kalem taşınmaz (tahsil edilemez, ciroya girmez): yalnız kasa adisyonu
          t.select().from(schema.orders).where(openCheckOn(input.tableId)).get()
        : undefined;
    target =
      existing ??
      createOrder(
        t,
        actor,
        fx,
        {
          type: tableId ? 'masa' : source.type === 'masa' ? 'tezgah' : (source.type as 'tezgah' | 'gelal' | 'paket'),
          tableId,
          guests: 1,
          newCheck: true,
        },
        // Kalem taşımak yeni satış değil: lisans kapalıyken de açık adisyon bölünebilir
        { staleOk: true, allowUnlicensed: true },
      );
    // Masasız ayrı hesap (yarı self) aynı masaya gider: masa no yeni hesaba da yazılır
    if (!existing && !tableId && source.numarator) {
      t.update(schema.orders).set({ numarator: source.numarator }).where(eq(schema.orders.id, target.id)).run();
      target = loadOrder(t, target.id);
    }
  }
  if (target.id === source.id) throw bad(ileti('hata.adisyon.kaynakHedefAyni'));
  const discountBefore = orderDiscountOf(t, orderId, target.id);
  const sourceBefore = calcFor(source, orderItems(t, orderId));

  const held = fiscalHeldQty(t, orderId);
  for (const sel of input.items) {
    const it = loadItem(t, orderId, sel.itemId);
    if (it.voided) continue;
    const unpaid = it.qty - it.paidQty;
    // Cihazda fişi kesilmiş ama AsilPOS'a işlenmemiş adet taşınmaz: öbür adisyondan ikinci kez fişe girerdi
    if (held.has(it.id) && Math.trunc(sel.qty) > freeQty(it, held)) {
      throw conflict(ileti('hata.yazarkasa.kalemFiste', { urun: it.name }), 'okc_unresolved');
    }
    const qty = Math.min(Math.trunc(sel.qty), unpaid);
    if (qty <= 0) throw conflict(ileti('hata.adisyon.odenmisTasinmaz', { urun: it.name }), 'item_paid');
    if (qty >= it.qty) t.update(schema.orderItems).set({ orderId: target.id }).where(eq(schema.orderItems.id, it.id)).run();
    else splitItem(t, it, qty, { orderId: target.id });
  }
  // Ödeme bekleyen kalem masaya ya da gel-al siparişine taşınınca bara gider (orada ödeme sonda alınır)
  if (!holdsUntilPaid(target)) releaseHeld(t, fx, target.id, actor.user.id);

  // Taşınan kalem iki gel-al siparişinin de aşamasını değiştirebilir: kalan hepsi hazırsa kaynak "Hazır", hedefe
  // bekleyen kalem gelirse "Hazırlanıyor" (aşama kalemlerden türer)
  const src = syncPickupDelivery(t, actor, fx, recalc(t, orderId));
  const dst = syncPickupDelivery(t, actor, fx, recalc(t, target.id), `#${source.no} adisyondan taşınan kalem barda`);
  approveDiscountGrowth(t, actor, fx, dst, orderDiscountOf(t, orderId, target.id) - discountBefore, `#${source.no} adisyondan #${dst.no} adisyona kalem taşıdı`);
  // Kaynakta kalan kalemler: tutar indirimi kaynakta kalır, taşınan kalemlerin payı da kalanlara biner
  approveDiscountShrink(t, actor, fx, orderId, sourceBefore, `#${source.no} adisyondan #${dst.no} adisyona kalem taşıdı`);
  const remaining = orderItems(t, orderId).filter((i) => !i.voided);
  const hasPayments = orderPayments(t, orderId).some((p) => !p.refundedAt);
  const emptied = !remaining.length && !hasPayments;
  // Oda sayacı çalışan kaynak kapanmaz: sayaç odanın hesabında kalır, durunca ücreti yazılır (kapanmış adisyona
  // yazılamazdı, oda ücreti kaybolurdu). Bütün kalemler aynı odadaki başka hesaba geçtiyse sayaç da onlarla gider:
  // kalemleri tutan hesapta görünür, orada ikinci sayaç başlatılmaz, boşalan kaynak kapanır (inceleme, 27 Eki 2026)
  const room = activeRoom(t, orderId);
  let roomMoved = false;
  if (emptied && room && dst.tableId === room.tableId && !activeRoom(t, target.id)) {
    t.update(schema.roomSessions).set({ orderId: target.id }).where(eq(schema.roomSessions.id, room.id)).run();
    roomMoved = true;
  }
  if (emptied && (!room || roomMoved)) {
    t.update(schema.orders)
      .set({ status: 'birlesti', mergedInto: target.id, closedAt: Date.now(), closedBy: actor.user.id })
      .where(eq(schema.orders.id, orderId))
      .run();
  }
  // Kaynakta kalan bekleyen kalem: taşınan ödenmemiş adet gidince hesap ödenmiş olabilir
  releaseSettledHeld(t, fx, orderId, actor.user.id);
  fx.audit(t, {
    userId: actor.user.id,
    approverId,
    action: 'order.transfer',
    orderId,
    message: `#${source.no} adisyondan ${input.items.length} kalem #${dst.no} adisyona taşındı${roomMoved ? ', oda sayacı da' : ''}`,
  });
  orderEvents(fx, src, actor.user.id, 'order.items_moved');
  orderEvents(fx, dst, actor.user.id, 'order.items_moved');
  return { source: loadOrder(t, orderId), target: dst };
}

export function printBill(t: Tx, actor: Actor, fx: Effects, orderId: string): OrderRow {
  needDirect(actor, 'siparis.al');
  const o = loadOrder(t, orderId);
  const now = Date.now();
  t.update(schema.orders)
    .set({ billPrintedAt: now, billPrints: o.billPrints + 1, updatedAt: now })
    .where(eq(schema.orders.id, orderId))
    .run();
  fx.audit(t, {
    userId: actor.user.id,
    action: 'order.bill',
    orderId,
    amount: o.total,
    message: `#${o.no} hesap ${o.billPrints > 0 ? `${o.billPrints + 1}. kez ` : ''}yazdırıldı (${tl(o.total)})`,
  });
  const updated = loadOrder(t, orderId);
  orderEvents(fx, updated, actor.user.id, 'order.bill');
  return updated;
}

// ─── Ödeme ───────────────────────────────────────────────────────────────────

export interface PaymentInput {
  methodId: string;
  amount: number;
  tip?: number;
  given?: number | null;
  items?: { itemId: string; qty: number }[] | null;
  customerId?: string | null;
  note?: string | null;
  /** Paylaşımlı hesapta sıradaki payı al: tutarı sunucu hesaplar (splitState) */
  share?: boolean;
  /** Pay ödemesinde kasiyerin ekranda gördüğü pay numarası; tutar da `amount` olarak gelir, ikisi tutmalı */
  shareNo?: number;
  /** Ödeme denemesinin istemcideki kimliği: aynı kimlikle gelen istek yeniden yazılmaz, ilk sonuç döner */
  requestId?: string | null;
  /**
   * "Başka POS'tan çekildi": yazarkasaya gidecek kart başka bir POS cihazından çekildi (onay kodu `note`'ta). Ödeme
   * bugünkü gibi yazılır; yazarkasa bağlıyken kart ödemesi denetim kaydına da girer (`payment.off_device`)
   */
  cihazDisi?: boolean;
  /**
   * Cihazda alınmış ama adisyona yazılamamış para (K-301) bu ödemeyle mi elle işleniyor ("Başka yoldan aldım"). `false`
   * (ekran öyle demedi) iken böyle bir tutar bekliyorsa kalemi söylenmeyen ödeme yazılmaz: hangi para olduğu bilinmez
   * (409 `okc_elle`). `true` iken ödemenin tamamı o para olmalıdır: fazlası ve fişin dışındaki kalem 409 `okc_elle`
   * (`elleDagit`). Alan yoksa iç çağrıdır (platform, değişim, kalem iadesi), sorulmaz
   */
  elle?: boolean;
  /**
   * İşlem kodu (KP-18; server/services/islem-kodu.ts): M-Pesa kodu ya da kart onay kodu. Yalnız profili varsayılan olmayan
   * kasada ve ayarı olan türde okunur; öbür durumda yok sayılır
   */
  reference?: string | null;
  /** Kod aynı cinste kullanılmış (409 `reference_taken`): yine de yaz; `odeme.iade` ya da yetkili PIN'i ister */
  referenceOverride?: boolean;
}

/**
 * Aynı deneme kimliğiyle gelen istek kaydedilen ödemeyle aynı mı: tür, tutar, bahşiş, pay numarası ve kalemler.
 * Kaydedilen tutar istemcinin gönderdiğiyle aynıdır (pay ve kalem ödemesinde tutmayan tutar 409 alır).
 */
function sameRequest(prev: typeof schema.payments.$inferSelect, input: PaymentInput): boolean {
  if (prev.methodId !== input.methodId || prev.amount !== Math.trunc(input.amount)) return false;
  // Kodun sorulduğu ödemede kod da aynı olmalı (ekranda kod düzeltildiyse yeni deneme); öbür her yerde gelen kod yok sayılır
  if (!ayniIslemKodu(prev, input.reference)) return false;
  if (prev.tip !== Math.max(0, Math.trunc(input.tip ?? 0))) return false;
  if (!!input.share !== (prev.shareNo != null)) return false;
  if (input.share && input.shareNo != null && input.shareNo !== prev.shareNo) return false;
  const key = (list: { itemId: string; qty: number }[]) =>
    list
      .map((s) => `${s.itemId}:${s.qty}`)
      .sort()
      .join(',');
  return key(mergeSelection(input.items ?? [])) === key(prev.items ?? []);
}

/** Ödenmiş paylar (iptal edilmemiş, payı olan ödemeler) */
function sharePayments(t: Tx | DB, orderId: string) {
  return orderPayments(t, orderId).filter((p) => !p.refundedAt && p.shareNo != null);
}

/** Hesap kişilere bölünmüş ve ödenmemiş pay kalmış mı (kalan tutar paylara dağılır) */
export function splitActive(t: Tx | DB, o: OrderRow, remaining: number): boolean {
  return !!o.splitPeople && splitState(o.splitPeople, sharePayments(t, o.id).length, remaining, null, paraKesri()).shares.length > 0;
}

/**
 * Hesabı kişilere böler (paylaşımlı hesap) ya da bölmeyi kaldırır. `amounts` yoksa kalan tutar ödenmemiş paylara eşit
 * dağılır; varsa paylar elle girilmiştir: ödenmemiş her paya bir tutar, tam sayı kuruş, her biri sıfırdan büyük,
 * toplamı o anki kalana eşit (`splitAmountsError`). Kişi sayısı ödenmiş pay sayısından aza indirilemez. Bölüş
 * denetime yazılır: kim, kaç kişi, eşit ya da elle, payların tutarları.
 */
export function setSplit(t: Tx, actor: Actor, fx: Effects, orderId: string, people: number | null, amounts?: number[] | null): OrderRow {
  needDirect(actor, 'odeme.al');
  const o = loadOrder(t, orderId);
  assertOpen(o);
  assertPosOrder(o);
  const paid = sharePayments(t, orderId).length;
  const remaining = o.total - o.paid;
  if (people == null && amounts) throw bad(ileti('hata.bolme.tutarGonderilmez'), 'split_amounts_count');
  if (people != null) {
    const n = Math.trunc(people);
    if (n < 2 || n > 30) throw bad(ileti('hata.bolme.kisiSayisi'), 'split_people');
    if (n <= paid) throw bad(ileti('hata.bolme.enAz', { sayi: paid, enAz: paid + 1 }), 'split_people');
    people = n;
    if (amounts) {
      if (remaining <= 0) throw conflict('Bu adisyonun ödenecek tutarı kalmadı', 'nothing_due');
      const err = splitAmountsError(amounts, people - paid, remaining, paraKesri());
      if (err) throw bad(err.message, err.code);
    }
  }
  const manual = people != null && !!amounts;
  t.update(schema.orders)
    .set({ splitPeople: people, splitAmounts: manual ? [...amounts!] : null, splitResetAt: null, updatedAt: Date.now(), version: sql`${schema.orders.version} + 1` })
    .where(eq(schema.orders.id, orderId))
    .run();
  const state = people != null ? splitState(people, paid, remaining, manual ? amounts : null, paraKesri()) : null;
  const shares = state?.shares ?? [];
  const paidNote = paid ? ` (${paid} pay ödendi)` : '';
  fx.audit(t, {
    userId: actor.user.id,
    action: 'order.split',
    orderId,
    amount: people != null ? remaining : null,
    message: people
      ? `#${o.no} hesap ${people} kişiye ${manual ? 'elle' : 'eşit'} bölündü${paidNote}${shares.length ? `: ${shares.map(tl).join(' · ')}` : ''}`
      : `#${o.no} hesap paylaşımı kaldırıldı`,
    data: people ? { people, mode: manual ? 'elle' : 'esit', shares, paidShares: paid } : { people: null },
  });
  const updated = loadOrder(t, orderId);
  orderEvents(fx, updated, actor.user.id, 'order.split');
  return updated;
}

/** Aynı kalem birden çok kez seçildiyse adetleri birleştirir (kalem bazlı ödeme ve cihaz sepeti) */
export function mergeSelection(list: { itemId: string; qty: number }[]): { itemId: string; qty: number }[] {
  const merged = new Map<string, number>();
  for (const s of list) merged.set(s.itemId, (merged.get(s.itemId) ?? 0) + Math.trunc(s.qty));
  return [...merged].filter(([, qty]) => qty > 0).map(([itemId, qty]) => ({ itemId, qty }));
}

/** Adisyonun damga sayılan adedi (ayarlardaki damga kategorileri, iptal ve ikram hariç); damga kartı kapalıyken 0 */
function stampQtyOf(t: Tx, orderId: string): number {
  const settings = getSettings();
  if (!localStampsOn()) return 0;
  const items = orderItems(t, orderId).filter((i) => !i.voided && !i.complimentary);
  const productIds = [...new Set(items.map((i) => i.productId).filter((x): x is string => !!x))];
  if (!productIds.length) return 0;
  const cats = t
    .select({ id: schema.products.id, key: schema.categories.extKey })
    .from(schema.products)
    .innerJoin(schema.categories, eq(schema.categories.id, schema.products.categoryId))
    .where(inArray(schema.products.id, productIds))
    .all();
  const stampProducts = new Set(cats.filter((c) => c.key && settings.stampCategoryKeys.includes(c.key)).map((c) => c.id));
  return items.filter((i) => i.productId && stampProducts.has(i.productId)).reduce((a, i) => a + i.qty, 0);
}

/** Kapanışta müşteriye yazılan ziyaret, harcama ve damgayı geri alır (yeniden açma, ödeme ya da fiş iptali) */
function uncreditCustomer(t: Tx, o: OrderRow) {
  if (!o.customerId || o.status !== 'kapali') return;
  const stampQty = stampQtyOf(t, o.id);
  t.update(schema.customers)
    .set({
      visits: sql`max(0, ${schema.customers.visits} - 1)`,
      totalSpent: sql`max(0, ${schema.customers.totalSpent} - ${o.total})`,
      stamps: sql`max(0, ${schema.customers.stamps} - ${stampQty})`,
    })
    .where(eq(schema.customers.id, o.customerId))
    .run();
}

export function closeOrderRow(t: Tx, fx: Effects, o: OrderRow, userId: string) {
  const now = Date.now();
  t.update(schema.orders).set({ status: 'kapali', closedAt: now, closedBy: userId, updatedAt: now }).where(eq(schema.orders.id, o.id)).run();
  // Ödemesi alındı (ya da ciro dışı, ₺0, yazarkasada ödendi): ödeme bekleyen kalemler kendiliğinden bara gider
  releaseHeld(t, fx, o.id, userId);
  // Eksik kalan tutar alındı (ya da ikram edildi): cihazın "ödemesi eksik" uyarısı biter, yeniden açılınca dönmez (K-302)
  eksikUyarisiniKapat(t, fx, o.id, userId, true);
  // Masada bekleyen (istasyonsuz) kalemler servis edilmiş sayılır
  if (o.customerId) {
    const stampQty = stampQtyOf(t, o.id);
    t.update(schema.customers)
      .set({
        visits: sql`${schema.customers.visits} + 1`,
        totalSpent: sql`${schema.customers.totalSpent} + ${o.total}`,
        stamps: sql`${schema.customers.stamps} + ${stampQty}`,
        lastVisitAt: now,
      })
      .where(eq(schema.customers.id, o.customerId))
      .run();
  }
  // Mağaza kasasında satış burada kesinleşir: stok aynı işlemde düşer (KP-16a; kafede hiçbir şey)
  stokSiparis(t, fx, o.id, 'satis', userId);
}

export function addPayment(
  t: Tx,
  actor: Actor,
  fx: Effects,
  orderId: string,
  input: PaymentInput,
  /**
   * İç kullanım: kalem iadesinde kalanın yeniden yazımı iptal edilen ödemenin işlem kodunu olduğu gibi taşır (kod o ödemeyle
   * serbest kalmıştır; ayar sonradan değiştiyse de denetlenmez). `degisim`: değişimde iadeden yeni satışa geçen ödeme; para
   * daha önce alınmıştır, tür sonradan kapatılmış olsa da yazılır. `ayniBorc`: açık hesapta az önce düşülen borcun kalanı geri
   * yazılır, borç artmaz: müşterinin sınırı (sonradan düşürülmüş olabilir) yeniden sorulmaz
   */
  ic?: { reference: string | null; kind: string | null; degisim?: true; ayniBorc?: boolean },
): { order: OrderRow; closed: boolean; change: number; amount: number; share: { no: number; of: number } | null; payment: { id: string; methodName: string; amount: number; tip: number; reference?: string } } {
  needDirect(actor, 'odeme.al');
  // Yanıtı kaybolan istek yeniden geldiyse (kasiyer "Öde"ye tekrar bastı) ödeme ikinci kez yazılmaz: ilk sonuç döner.
  // Yoksa yarım ödeme iki kez yazılıp adisyon yarısı alınmış hâlde kapanıyordu (denetim, 26 Eki 2026)
  if (input.requestId) {
    const prev = t
      .select()
      .from(schema.payments)
      .where(and(eq(schema.payments.orderId, orderId), eq(schema.payments.requestId, input.requestId)))
      .get();
    if (prev) {
      // İlk sonuç yalnız aynı istek için döner. Ekran yenilenip başka pay, tutar ya da kalem aynı kimlikle geldiyse ya
      // da o ödeme iptal edildiyse "alındı" denmez: kart terminalinde çekilen para AsilPOS'a hiç yazılmıyordu
      // (gözden geçirme, 27 Eki 2026). 409'da istemci yeni kimlik üretir, ekran yenilenir
      if (prev.refundedAt) throw conflict(ileti('hata.request_refunded'), 'request_refunded');
      if (!sameRequest(prev, input)) throw conflict(ileti('hata.request_reused.odeme'), 'request_reused');
      const order = loadOrder(t, orderId);
      const share = prev.shareNo != null ? { no: prev.shareNo, of: prev.shareOf ?? prev.shareNo } : null;
      return { order, closed: order.status === 'kapali', change: prev.change ?? 0, amount: prev.amount, share, payment: { id: prev.id, methodName: prev.methodName, amount: prev.amount, tip: prev.tip, ...(prev.reference ? { reference: prev.reference } : {}) } };
    }
  }
  const o = loadOrder(t, orderId);
  assertOpen(o);
  assertPosOrder(o);
  // Kalem iadesinin kalanı yeniden yazması (`ic`) yeni ödeme değildir: bekletme kilidine bakmaz
  if (!ic) {
    bekleyenSatisaYazilmaz(t, orderId);
    assertNoUnpricedLine(t, o);
  }
  assertNoActiveRoom(t, orderId);
  // Değişimin geçen ödemesi yeni para gibidir: cihazda alınmış para işlenmeden satışı kapatmaz
  assertNoPendingDevice(t, orderId, !!ic && !ic.degisim);
  if (input.elle) assertElleBekliyor(t, orderId);
  else if ((input.elle === false && !input.items?.length) || ic?.degisim) assertElleIslendi(t, orderId);
  const day = requireOpenDay(t);
  const method = t.select().from(schema.paymentMethods).where(eq(schema.paymentMethods.id, input.methodId)).get();
  if (!method || (!method.active && !ic?.degisim)) throw bad(ileti('hata.odemeTuruGecersiz'));

  const items = orderItems(t, orderId);
  const totals = calcFor(o, items);
  const paidSoFar = orderPayments(t, orderId).reduce((a, p) => a + (p.refundedAt ? 0 : p.amount), 0);
  const remaining = totals.total - paidSoFar;
  if (remaining <= 0) throw conflict(ileti('hata.nothing_due'), 'nothing_due');

  let amount = Math.trunc(input.amount);
  let selection: PaidItem[] | null = null;
  // Aynı kalem iki kez gönderilirse adetler birleşir: iki kez ücret alınmaz
  const wanted = mergeSelection(input.items ?? []);
  let share: { no: number; of: number } | null = null;
  /** Elle paylarda bu pay ödendikten sonra kalan paylar (baştaki düşer); eşit bölüşte null */
  let sharesAfter: number[] | null = null;
  // Bölünmüş hesapta pay dışı ödeme payları düşürmez: masa paylarını ödeyip kalkar, kalan kimseye kalmaz. Cihazda alınmış
  // paranın elle işlenmesi (K-301) hariç: kimsenin payı değildir, işlenince paylar kalana bölünür
  const bolunmus = splitActive(t, o, remaining);
  if (!input.share && !input.elle && bolunmus) {
    throw conflict(ileti('hata.bolme.acik'), 'split_active');
  }
  // Pay hangi para olduğunu söylemez: cihazda alınan tutar önce işlenir. Kalan zaten bütünüyle o paraysa paylar onu işler
  if (input.share && elleToplami(t, orderId) < remaining) assertElleIslendi(t, orderId);
  if (input.share) {
    if (!o.splitPeople) throw bad(ileti('hata.bolme.yok'), 'split_off');
    if (wanted.length) throw bad(ileti('hata.bolme.kalemSecilmez'), 'split_items');
    const paid = sharePayments(t, orderId);
    const state = splitState(o.splitPeople, paid.length, remaining, o.splitAmounts, paraKesri());
    if (!state.shares.length) throw conflict(ileti('hata.bolme.bitti'), 'split_done');
    sharesAfter = state.manual && state.shares.length > 1 ? state.shares.slice(1) : null;
    // Pay tutarını sunucu belirler; numara ilk boş pay (iptal edilen payın numarası yeniden kullanılır)
    const used = new Set(paid.map((p) => p.shareNo));
    let no = 1;
    while (used.has(no)) no++;
    // Kasiyerin ekranda gördüğü pay sunucununkiyle aynı olmalı: başka cihazda kalem eklendiyse, kişi sayısı
    // değiştiyse ya da yanıtı kaybolan istek yeniden geldiyse kart terminaline yanlış tutar girilmesin
    if (Math.trunc(input.amount) !== state.shares[0] || (input.shareNo != null && input.shareNo !== no)) {
      throw conflict(ileti('hata.bolme.degisti', { no, kisi: o.splitPeople, tutar: tl(state.shares[0]) }), 'split_changed');
    }
    amount = state.shares[0];
    share = { no, of: o.splitPeople };
  }
  if (wanted.length) {
    for (const s of wanted) {
      const it = items.find((i) => i.id === s.itemId);
      if (!it) throw notFound('Kalem');
      // İptal, ikram ya da tamamen indirimli kalem ödemeye seçilmez: ücretsizken ödenmiş işaretlenirse ikramı geri
      // alınınca borçlu olur ama ne kalemle ödenir ne iptal edilir (denetim, 26 Eki 2026)
      if (it.voided || it.complimentary || (totals.lineNet[it.id] ?? 0) <= 0) {
        throw conflict(ileti('hata.item_free', { urun: it.name }), 'item_free');
      }
    }
    // Satır satır tutar ödemeye yazılır: ödeme iptal edilip adet yeniden ödenince kalemin kalanı kuruşu kuruşuna alınır
    const lines = itemPayLines(items, orderPayments(t, orderId));
    const breakdown = itemsBreakdown(
      totals,
      lines,
      wanted.map((s) => ({ lineId: s.itemId, qty: s.qty })),
      paraKesri(),
    );
    const expected = breakdown.reduce((a, l) => a + l.amount, 0);
    if (expected <= 0) throw bad(ileti('hata.secilenOdenmis'));
    amount = Math.min(expected, remaining);
    // Kasiyerin ekranda gördüğü ve kart terminaline girdiği tutar sunucununkiyle aynı olmalı (pay ödemesindeki gibi):
    // başka cihazda indirim kalktıysa ya da kalem eklenip indirim yeniden dağıldıysa başka tutar sessizce yazılmasın
    if (Math.trunc(input.amount) !== amount) {
      throw conflict(ileti('hata.items_changed', { tutar: tl(amount) }), 'items_changed');
    }
    // Kalan tutar seçilenden azsa (araya tutar ödemesi girdi) satır tutarları alınana oranla iner
    const lineAmounts = amount < expected ? allocate(amount, breakdown.map((l) => l.amount), paraKesri()) : breakdown.map((l) => l.amount);
    selection = breakdown.map((l, i) => ({ itemId: l.lineId, qty: l.qty, amount: lineAmounts[i] ?? 0 }));
  }
  if (amount <= 0) throw bad(ileti('hata.tutarSifir'));
  if (amount > remaining) throw bad(ileti('hata.overpay', { tutar: tl(remaining) }), 'overpay');
  // Cihazda alınmış parayı (K-301) işleyen kısım; "Başka yoldan aldım" ondan fazlasını yazmaz (409)
  const cihazParasi = elleDagit(t, orderId, { amount, items: selection }, !!input.elle, method.kind === 'cari', (id) => {
    const it = items.find((i) => i.id === id);
    return it ? it.qty - it.paidQty : 0;
  });
  if (method.kind === 'cari') assertElleCari(t, orderId, cihazParasi);
  // Adetler cihazın payı hesaplandıktan sonra ödenmiş yazılır: önce yazılsa ödenen kalem "başka yoldan ödenmiş" görünürdü
  for (const l of selection ?? []) {
    const it = items.find((i) => i.id === l.itemId)!;
    t.update(schema.orderItems).set({ paidQty: it.paidQty + l.qty }).where(eq(schema.orderItems.id, it.id)).run();
  }
  const tip = Math.max(0, Math.trunc(input.tip ?? 0));
  // İşletme bahşiş almaz (Ayarlar'da kapalı): eski istemci gönderse de yazılmaz
  if (tip > 0 && !getSettings().tipsEnabled) throw bad(ileti('hata.adisyon.bahsisKapali'), 'tip_disabled');
  // Açık hesapta para alınmaz: bahşiş Z'de alınmış görünür ama ne çekmecededir ne müşterinin borcunda (denetim, 26 Eki 2026)
  if (tip > 0 && method.kind === 'cari') throw bad(ileti('hata.adisyon.bahsisHesapta'), 'tip_on_account');

  let given: number | null = null;
  let change = 0;
  if (method.kind === 'nakit' && input.given != null) {
    given = Math.trunc(input.given);
    if (given < amount + tip) throw bad(ileti('hata.verilenAz'));
    change = given - amount - tip;
  }

  // İşlem kodu (KP-18): Türkiye'de ve kod sormayan türde null; gerekirse ret, ikinci kullanımda 409 ya da yetkili onayı
  const kod: IslemKoduKarari = ic ? { reference: ic.reference, kind: ic.kind, asim: null } : islemKoduDenetle(t, actor, method, input, day.id);

  let customerId: string | null = null;
  const paymentId = ulid();
  if (method.kind === 'cari') {
    need(actor, 'cari.yonet');
    customerId = input.customerId ?? o.customerId;
    if (!customerId) throw bad(ileti('hata.customer_required'), 'customer_required');
    const cust = t.select().from(schema.customers).where(eq(schema.customers.id, customerId)).get();
    if (!cust) throw notFound('Müşteri');
    if (!ic?.ayniBorc && cust.creditLimit != null && cust.balance + amount > cust.creditLimit) {
      throw conflict(ileti('hata.credit_limit', { ad: cust.name, sinir: tl(cust.creditLimit), bakiye: tl(cust.balance) }), 'credit_limit');
    }
    t.update(schema.customers).set({ balance: cust.balance + amount }).where(eq(schema.customers.id, customerId)).run();
    t.insert(schema.customerLedger)
      .values({ id: ulid(), customerId, kind: 'borc', amount, orderId, paymentId, methodId: method.id, dayId: day.id, note: `#${o.no} adisyon`, userId: actor.user.id, createdAt: Date.now() })
      .run();
    if (!o.customerId) t.update(schema.orders).set({ customerId }).where(eq(schema.orders.id, orderId)).run();
  }

  t.insert(schema.payments)
    .values({
      id: paymentId,
      orderId,
      dayId: day.id,
      methodId: method.id,
      methodName: method.name,
      zField: method.zField,
      amount,
      tip,
      given,
      change: given != null ? change : null,
      items: selection,
      customerId,
      note: input.note?.trim() || null,
      shareNo: share?.no ?? null,
      shareOf: share?.of ?? null,
      userId: actor.user.id,
      createdAt: Date.now(),
      requestId: input.requestId ?? null,
      ...islemKoduAlanlari(kod),
    })
    .run();
  elleIsaretle(t, orderId, paymentId, cihazParasi);
  islemKoduCinsiYaz(t, paymentId, kod);
  islemKoduAsimKaydi(t, fx, actor, kod, { id: paymentId, orderId, amount: amount + tip, method });
  // Kart yazarkasa bağlıyken başka POS'tan çekildi: yazarkasadan geçmeyen satırına zaten girer (fişi cihazda yok); kim,
  // ne kadar ve hangi onay koduyla kaydetti denetimde durur. Bilgi düzeyi: patron panelinin uyarı listesine düşmez
  if (input.cihazDisi && method.zField === 'card' && getSettings().okcProvider !== 'kapali') {
    const code = otherPosCode(input.note);
    fx.audit(t, {
      userId: actor.user.id,
      action: 'payment.off_device',
      orderId,
      amount: amount + tip,
      message: `#${o.no} adisyonun ${tl(amount + tip)} ${method.name} ödemesi başka POS'tan çekildi${code ? ` (onay ${code})` : ''}; mali fiş yazarkasadan ayrıca`,
      data: { paymentId, methodId: method.id, methodName: method.name, zField: method.zField, amount, tip, code },
    });
  }
  // Pay ödendi: elle paylarda sıradaki pay başa geçer; "paylar yeniden eşit bölündü" notu görülmüş sayılır. Pay dışı
  // ödeme (bölüş yokken ya da bütün paylar ödendikten sonra) elle tutarları geçersiz kılar: düşer
  if (share || o.splitAmounts) {
    t.update(schema.orders)
      .set(share ? { splitAmounts: sharesAfter, splitResetAt: null } : bolunmus ? dropManualShares(o) : { splitAmounts: null })
      .where(eq(schema.orders.id, orderId))
      .run();
  }
  let updated = recalc(t, orderId);
  let closed = false;
  if (updated.total - updated.paid <= 0) {
    closeOrderRow(t, fx, updated, actor.user.id);
    updated = loadOrder(t, orderId);
    closed = true;
  }
  // Hesap açık kaldı: kalemi seçilerek tamamen ödenen bekleyen satır bara gider (kapanışta hepsi tek fişle gider)
  if (!closed) {
    releasePaidHeld(t, fx, orderId, actor.user.id);
    eksikUyarisiniKapat(t, fx, orderId, actor.user.id);
  }
  if (!ic || ic.degisim) uyarilariTazele(t, fx, orderId);
  orderEvents(fx, updated, actor.user.id, closed ? 'order.closed' : 'payment.added');
  fx.emit({ topic: 'cash', kind: 'payment.added', orderId, byUserId: actor.user.id });
  if (customerId) fx.emit({ topic: 'customers', kind: 'ledger', byUserId: actor.user.id });
  return { order: updated, closed, change, amount, share, payment: { id: paymentId, methodName: method.name, amount, tip, ...(kod.reference ? { reference: kod.reference } : {}) } };
}

/**
 * Ödenecek tutarı sıfır olan (tamamı ikram/iptal) adisyonu kapatır. `ic` iç kullanım (uçlar vermez): kalem iadesi, kapanmış
 * satışı geri kalan satırlarıyla yeniden kapatır; satır silinemez, fiyatı sorulmaz
 */
export function closeOrder(t: Tx, actor: Actor, fx: Effects, orderId: string, ic?: { iade: true }): OrderRow {
  needDirect(actor, 'siparis.al');
  const o = recalc(t, orderId);
  assertOpen(o);
  // Sitede ödenmiş siparişin aşaması sitenin, kapanışı senkronun
  assertPosOrder(o);
  if (!ic) assertNoUnpricedLine(t, o);
  assertNoActiveRoom(t, orderId);
  if (o.total - o.paid > 0) throw conflict(ileti('hata.due', { tutar: tl(o.total - o.paid) }), 'due');
  closeOrderRow(t, fx, o, actor.user.id);
  const updated = loadOrder(t, orderId);
  orderEvents(fx, updated, actor.user.id, 'order.closed');
  return updated;
}

/**
 * Ödeme değişimde iadeden mi geçti (server/services/degisim.ts; mağaza): satışın değişim kaydı var ve ödeme değişim notunu
 * taşıyor. Kalem iadesinin yeniden yazdığı kalan, asıl ödemesine kadar izlenir. Kafede tablo boş, hep hayır
 */
function degisimOdemesi(t: Tx, p: typeof schema.payments.$inferSelect): boolean {
  if (!p.orderId || !p.note) return false;
  if (!t.select({ id: schema.exchanges.id }).from(schema.exchanges).where(eq(schema.exchanges.saleId, p.orderId)).get()) return false;
  return degisimdenGecen(p, orderPayments(t, p.orderId));
}

/**
 * Ödeme iptali. `partOfRefund`: kalem iadesinin iç adımı (refundItems kalanı aynı türle hemen yeniden yazar): denetimde
 * bilgi düzeyinde kalır, patron panelinin uyarılarına "₺390 Nakit ödemesini iptal etti" diye düşmez; iadenin kendi
 * özet kaydı (geri verilen tutar ve tür) alarmdır (inceleme, 23 Kas 2026). `butunSatis`: satışın iptalinin iç adımı.
 * Değişimden gelen ödeme tek başına iptal edilmez (409 `exchange_payment`), satışın iptali ve iadesiyle birlikte gider
 */
export function refundPayment(t: Tx, actor: Actor, fx: Effects, orderId: string, input: { paymentId: string; reason: string; partOfRefund?: boolean; butunSatis?: boolean }): OrderRow {
  const approverId = need(actor, 'odeme.iade', ileti('hata.onay.odemeIptali'));
  const o = loadOrder(t, orderId);
  assertPosOrder(o);
  assertNoPendingDevice(t, orderId, true);
  const p = t.select().from(schema.payments).where(and(eq(schema.payments.id, input.paymentId), eq(schema.payments.orderId, orderId))).get();
  if (!p) throw notFound('Ödeme');
  if (p.refundedAt) throw conflict(ileti('hata.odemeZatenIptal'));
  if (!input.partOfRefund && !input.butunSatis && degisimOdemesi(t, p)) throw conflict(ileti('hata.exchange_payment'), 'exchange_payment');
  const day = requireOpenDay(t);
  if (p.dayId !== day.id) throw conflict(ileti('hata.day_closed.odemeIptali'), 'day_closed');
  const reason = input.reason.trim();
  if (!reason) throw bad(ileti('hata.reason_required.iptal'), 'reason_required');
  const now = Date.now();
  t.update(schema.payments).set({ refundedAt: now, refundedBy: actor.user.id, refundReason: reason }).where(eq(schema.payments.id, p.id)).run();
  for (const s of p.items ?? []) {
    const it = t.select().from(schema.orderItems).where(eq(schema.orderItems.id, s.itemId)).get();
    if (it) t.update(schema.orderItems).set({ paidQty: Math.max(0, it.paidQty - s.qty) }).where(eq(schema.orderItems.id, it.id)).run();
  }
  if (p.customerId) {
    const ledger = t
      .select()
      .from(schema.customerLedger)
      .where(and(eq(schema.customerLedger.paymentId, p.id), eq(schema.customerLedger.kind, 'borc')))
      .get();
    if (ledger) {
      t.update(schema.customers).set({ balance: sql`${schema.customers.balance} - ${p.amount}` }).where(eq(schema.customers.id, p.customerId)).run();
      t.insert(schema.customerLedger)
        .values({ id: ulid(), customerId: p.customerId, kind: 'duzeltme', amount: -p.amount, orderId, paymentId: p.id, dayId: day.id, note: `Ödeme iptali: ${reason}`, userId: actor.user.id, createdAt: now })
        .run();
    }
  }
  const wasClosed = o.status === 'kapali';
  if (wasClosed) {
    uncreditCustomer(t, o);
    t.update(schema.orders).set({ status: 'acik', closedAt: null, closedBy: null }).where(eq(schema.orders.id, orderId)).run();
  }
  // Ödeme iptali hesabı değiştirir: elle paylar düşer, kalan yeniden eşit bölünür
  if (o.splitAmounts) t.update(schema.orders).set(dropManualShares(o)).where(eq(schema.orders.id, orderId)).run();
  const updated = recalc(t, orderId);
  // Kalem iadesinin ve bütün satış iptalinin ara adımında bakılmaz: adisyon hemen yeniden kapanır. Satış iptalinde ödeme
  // müşteriye döner: elle işlenmiş cihaz parası için ikinci iade istenmez
  if (input.butunSatis) elleTasi(t, orderId, p.id, null);
  else if (!input.partOfRefund) uyarilariTazele(t, fx, orderId, true);
  // Kapanmış satış açıldı: mağaza kasasında stok geri gelir (yeniden kapanınca yeniden düşer)
  if (wasClosed) stokSiparis(t, fx, orderId, 'iptal', actor.user.id);
  fx.audit(t, {
    userId: actor.user.id,
    approverId,
    action: 'payment.refund',
    severity: input.partOfRefund ? 'info' : wasClosed ? 'alarm' : 'uyari',
    orderId,
    entityId: p.id,
    amount: p.amount,
    message: input.partOfRefund
      ? `${actor.user.name} #${o.no} kalem iadesinde ${tl(p.amount)} ${p.methodName} ödemesini kalanı yeniden yazmak için iptal etti (${reason})`
      : `${actor.user.name} #${o.no} adisyonda ${tl(p.amount)} ${p.methodName} ödemesini iptal etti (${reason})${wasClosed ? '; adisyon yeniden açıldı' : ''}`,
  });
  orderEvents(fx, updated, actor.user.id, 'payment.refunded');
  fx.emit({ topic: 'cash', kind: 'payment.refunded', orderId, byUserId: actor.user.id });
  return updated;
}

export function reopenOrder(t: Tx, actor: Actor, fx: Effects, orderId: string, reason: string): OrderRow {
  const approverId = need(actor, 'odeme.iade', ileti('hata.onay.yenidenAc'));
  const o = loadOrder(t, orderId);
  if (o.status !== 'kapali') throw conflict(ileti('hata.yalnizKapanmisAcilir'));
  assertPosOrder(o);
  const day = requireOpenDay(t);
  if (o.dayId !== day.id) throw conflict(ileti('hata.day_closed.yenidenAc'), 'day_closed');
  if (!reason.trim()) throw bad(ileti('hata.reason_required.neden'), 'reason_required');
  // Kapanışta verilen ziyaret, harcama ve damga geri alınır: aç-kapa ile damga biriktirilmesin
  uncreditCustomer(t, o);
  t.update(schema.orders).set({ status: 'acik', closedAt: null, closedBy: null, updatedAt: Date.now() }).where(eq(schema.orders.id, orderId)).run();
  const updated = recalc(t, orderId);
  uyariHaliDegisti(t, fx, orderId);
  stokSiparis(t, fx, orderId, 'iptal', actor.user.id);
  fx.audit(t, {
    userId: actor.user.id,
    approverId,
    action: 'order.reopen',
    severity: 'alarm',
    orderId,
    amount: o.total,
    message: `${actor.user.name} kapanmış #${o.no} adisyonu yeniden açtı (${tl(o.total)}, ${reason.trim()})`,
  });
  orderEvents(fx, updated, actor.user.id, 'order.reopened');
  return updated;
}

export function cancelOrder(t: Tx, actor: Actor, fx: Effects, orderId: string, reason: string): OrderRow {
  // Boş adisyon da olsa iptal sipariş yetkisi ister (bar ekranı, kurye başkasının masasını kapatmasın)
  needDirect(actor, 'siparis.al');
  const o = loadOrder(t, orderId);
  assertOpen(o);
  assertPosOrder(o);
  assertNoPendingDevice(t, orderId);
  // Çalışan oda sayacı kalem görünmeyen ücrettir: "boş adisyon" diye onaysız silinmesin, önce durdurulup yazılır
  assertNoActiveRoom(t, orderId);
  const alinan = orderPayments(t, orderId).filter((p) => !p.refundedAt);
  // Değişimden geçen ödeme tek başına iptal edilmez: açık kalan değişim satışında (farkın ödemesi iptal edildi ya da satış
  // yeniden açıldı) satışla birlikte gider, ödeme iptalinin yetkisi ve nedeniyle. Başka ödeme varsa önce o iptal edilir
  if (alinan.some((p) => !degisimOdemesi(t, p))) throw conflict(ileti('hata.has_payments.iptal'), 'has_payments');
  for (const p of alinan) refundPayment(t, actor, fx, orderId, { paymentId: p.id, reason, butunSatis: true });
  const live = orderItems(t, orderId).filter((i) => !i.voided);
  const now = Date.now();
  const allFresh = live.every((i) => i.held || (i.status === 'yeni' && !i.startedAt && i.createdBy === actor.user.id && now - i.sentAt < VOID_GRACE_MS));
  const approverId = live.length && !allFresh ? need(actor, 'siparis.iptal', ileti('hata.onay.satisIptali')) : null;
  if (live.length && !reason.trim()) throw bad(ileti('hata.reason_required.iptal'), 'reason_required');
  for (const it of live) {
    t.update(schema.orderItems)
      .set({ voided: true, voidReason: reason.trim() || 'Adisyon iptali', voidBy: actor.user.id, voidApprovedBy: approverId, voidedAt: now, voidAfterSend: !allFresh && it.status !== 'yeni', voidAfterBill: !!o.billPrintedAt })
      .where(eq(schema.orderItems.id, it.id))
      .run();
  }
  releasePortions(t, fx, actor.user.id, live.filter(notStarted));
  t.update(schema.orders)
    // Uzaktan gün sonunun iptali (UG1): kasada kişi yok, `closedBy` personel tablosuna bağlı, boş kalır; kim olduğu denetim
    // kaydında ("Uzaktan (e-posta)"; `closeDay`'in kişisiz kapanışı gibi)
    .set({ status: 'iptal', cancelReason: reason.trim() || null, closedAt: now, closedBy: actor.user.id === REMOTE_USER_ID ? null : actor.user.id })
    .where(eq(schema.orders.id, orderId))
    .run();
  eksikUyarisiniKapat(t, fx, orderId, actor.user.id, true);
  const updated = recalc(t, orderId);
  uyarilariTazele(t, fx, orderId);
  // Açık adisyon stoktan düşmemişti; birleşik işlemin (iade, kapanmış iptal) son adımıysa eşitleme orada
  stokSiparis(t, fx, orderId, 'iptal', actor.user.id);
  const value = live.reduce((a, i) => a + lineGross(i), 0);
  fx.audit(t, {
    userId: actor.user.id,
    approverId,
    action: 'order.cancel',
    severity: !live.length || allFresh ? 'info' : o.billPrintedAt ? 'alarm' : 'uyari',
    orderId,
    amount: value,
    message: live.length ? `${actor.user.name} #${o.no} adisyonu iptal etti (${tl(value)}, ${reason.trim()})` : `#${o.no} boş adisyon kapatıldı`,
  });
  orderEvents(fx, updated, actor.user.id, 'order.cancelled');
  // Ödeme bekleyen kalem bara gitmemişti: o istasyon iptal sesi duymaz
  for (const s of new Set(live.filter((i) => !i.held).map((i) => i.stationId).filter(Boolean))) fx.emit({ topic: 'kitchen', kind: 'ticket.void', orderId, stationId: s!, byUserId: actor.user.id });
  return updated;
}

/**
 * Kapanmış siparişi iptal (sahip, 22 Kas 2026: verilen sipariş bazen iptal edilir; Siparişler › kapananlarda uzun basış
 * ve dökümdeki düğme): bugünün kapanmış POS adisyonunun alınan ödemeleri iptal edilir (adisyon açılır), sonra adisyon
 * kalemleriyle iptal edilir; tek işlemde, tek nedenle. Yetkili onayı ister (ödeme iptali ve kalem iptali yetkisi).
 * Yazarkasada kesilmiş fiş AsilPOS'tan iptal edilmez: ekran bunu söyler, fiş cihazdan iptal edilir
 */
export function cancelClosedOrder(t: Tx, actor: Actor, fx: Effects, orderId: string, reason: string): OrderRow {
  // Mağaza kasasında stok tek eşitlemeyle geri gelir (ara adımların açma ve iptali ayrı hareket yazmaz)
  return stokToplu(t, fx, 'iptal', actor.user.id, () => cancelClosedOrderIc(t, actor, fx, orderId, reason));
}

function cancelClosedOrderIc(t: Tx, actor: Actor, fx: Effects, orderId: string, reason: string): OrderRow {
  const o = loadOrder(t, orderId);
  if (o.status !== 'kapali') throw conflict(ileti('hata.yalnizKapanmisIptal'));
  assertPosOrder(o);
  const day = requireOpenDay(t);
  if (o.dayId !== day.id) throw conflict(ileti('hata.day_closed.kapanmisIptal'), 'day_closed');
  // Platformun tahsil ettiği sipariş kasadan iptal edilmez (ödemesi platformun; iptali platformdan gelir)
  assertNotPlatformCollected(t, o, 'hata.paket.kasadanIptal');
  const why = reason.trim();
  if (!why) throw bad(ileti('hata.reason_required.iptal'), 'reason_required');
  need(actor, 'odeme.iade', ileti('hata.onay.kapanmisIptal'));
  for (const p of orderPayments(t, orderId).filter((p) => !p.refundedAt)) refundPayment(t, actor, fx, orderId, { paymentId: p.id, reason: why, butunSatis: true });
  // Ödemesiz kapanmış adisyon (ikram, ödenmez): önce açılır
  if (loadOrder(t, orderId).status === 'kapali') reopenOrder(t, actor, fx, orderId, why);
  return cancelOrder(t, actor, fx, orderId, why);
}

// İade raporu net tutarı yeniden yazılan ödemenin notuyla bulur (`refundReport`)
export { REFUND_REWRITE };
/** Kalem iadesinin iptal nedeni öneki: iade hesaptan sonra iptal sayılmaz (raporlar `voidedAfterBill`) */
export const REFUND_VOID = 'İade: ';

export interface RefundItemsResult {
  order: OrderRow;
  /** Müşteriye geri verilen tutar (indirimler düşülmüş; ekran bunu gösterir) */
  refunded: number;
  /** Ödeme türüne göre geri verilen: nakit kasadan çıkar, kart banka POS'undan iade edilir */
  methods: { methodId: string; name: string; zField: string; amount: number }[];
  /** Yalnız mağazada: basılacak iade fişi (satırlar, geri ödeme yolları ve kodları, yapan, onaylayan) */
  fis?: KalemIadeFisiDTO;
}

/** Geri ödemenin işlem kodu, ödeme türüne göre (mağaza; isteğe bağlı) */
type IadeKodlari = { methodId: string; reference?: string | null }[];

/**
 * Kalem kalem iade (sahip, 22 Kas 2026): bugünün kapanmış kasa siparişinde seçilen kalemler (adet seçerek) iade edilir.
 * Tek işlemde: alınan ödemeler iptal (adisyon açılır), seçilen adetler iptal (iade nedeniyle), kalan tutar aynı ödeme
 * türleriyle sırayla yeniden yazılır ve adisyon yeniden kapanır. Nakit iade böylece kasanın beklenen nakdinden düşer
 * (kasadan çıkış), kart iadesi raporda iade satırıdır. Yeniden yazılan ödeme iptal edilenin kimliğini notunda taşır:
 * iade raporu net iade tutarını gösterir. Yetkili onayı (ödeme iptali ve kalem iptali) ve zorunlu neden.
 *
 * Tutar ortak hesaptan (`refundCalc`): adisyon indirimi kalan kalemlerde oranını korur (tutar indirimi orantılı küçülür),
 * ekranın onaydan önce gösterdiği tutarla aynıdır. İnceleme (23 Kas 2026):
 * - Tahsilatı platformun yaptığı sipariş iade edilmez (iptali platformdan gelir).
 * - Adet satırı aşamaz, ikram ve iptal kalem seçilemez (sessizce kırpılıyordu).
 * - `expectTotal`: ekranın gördüğü toplam. Yanıtı kaybolan istek yeniden gelirse toplam değişmiştir, ikinci kez iade
 *   edilmez (çok adetli satır kimliğini korur: aynı istek bir adet daha iade ediyordu).
 * - Paylaşımlı hesap: paylaşım kalkar (kalan, payların ödemeleriyle yeniden yazılır; yoksa "Paylaş'tan alın" reddi).
 * - Bahşiş kalan ödemede durur (bahşiş kalemin değil ödemenin; siliniyor, beklenen nakit ve Z bahşişi düşüyordu).
 * - Yazarkasadan geçmiş ödemenin kalanı da geçmiş sayılır: fişin `paymentIds`'ine yeni kimlik eklenir (yoksa kalan
 *   tutar "Yazarkasadan geçmeyen"e düşüyordu).
 * - Sipariş yalnız hiç kalem kalmadıysa iptal olur; kalan toplam sıfırsa (geriye ikram kaldı) kapanır.
 * - Özet denetim kaydı onaylayanla birlikte ve tam iadede de yazılır.
 */
export function refundItems(
  t: Tx,
  actor: Actor,
  fx: Effects,
  orderId: string,
  input: { items: { itemId: string; qty: number; damaged?: boolean }[]; reason: string; expectTotal?: number | null; references?: IadeKodlari },
): RefundItemsResult {
  // Hasarlı iade (stoğa dönmez) yalnız stok defteri olan mağaza kasasında (KP-16a). Stok kapalıyken (kafe) alan yok
  // sayılır: yanıt ve etki alanın hiç gelmediği bugünkü iadeyle aynı (tests/stok-kafe-sabit.test.ts)
  const hasarli: HasarliSatir[] = stokAcik(t) ? input.items.filter((i) => i.damaged).map((i) => ({ itemId: i.itemId, qty: i.qty })) : [];
  // Stok tek eşitlemeyle "iade" olarak geri gelir (ara adımlardaki açma ve yeniden kapanış ayrı hareket yazmaz)
  return stokToplu(t, fx, 'iade', actor.user.id, () => refundItemsIc(t, actor, fx, orderId, input), () => hasarli);
}

function refundItemsIc(
  t: Tx,
  actor: Actor,
  fx: Effects,
  orderId: string,
  input: { items: { itemId: string; qty: number; damaged?: boolean }[]; reason: string; expectTotal?: number | null; references?: IadeKodlari },
): RefundItemsResult {
  // Kalan aynı ödeme türleriyle yeniden yazılır ve nakit kasadan geri verilir: ödeme alamayan (garson) yetkili onayıyla
  // da yapamaz (Siparişler › kapananlarda düğme de yalnız `odeme.al`'a görünür)
  needDirect(actor, 'odeme.al');
  const o = loadOrder(t, orderId);
  if (o.status !== 'kapali') throw conflict(ileti('hata.yalnizKapanmisIade'));
  assertPosOrder(o);
  assertNotPlatformCollected(t, o, 'hata.paket.kasadanIade');
  const day = requireOpenDay(t);
  if (o.dayId !== day.id) throw conflict(ileti('hata.day_closed.iade'), 'day_closed');
  const why = input.reason.trim();
  if (!why) throw bad(ileti('hata.reason_required.iade'), 'reason_required');
  if (input.expectTotal != null && input.expectTotal !== o.total) throw conflict(ileti('hata.order_changed'), 'order_changed');
  const items = orderItems(t, orderId);
  const selection = new Map<string, number>();
  for (const s of input.items) selection.set(s.itemId, (selection.get(s.itemId) ?? 0) + s.qty);
  if (!selection.size) throw bad(ileti('hata.items_required'), 'items_required');
  for (const [itemId, qty] of selection) {
    const it = items.find((i) => i.id === itemId);
    if (!it || it.voided) throw conflict(ileti('hata.refund_item.siparisteYok'), 'refund_item');
    if (it.complimentary) throw conflict(ileti('hata.refund_item.ikram', { urun: it.name }), 'refund_item');
    if (qty > it.qty) throw conflict(ileti('hata.refund_qty', { urun: it.name, adet: it.qty }), 'refund_qty');
  }
  // Kodun biçimi onaydan önce denetlenir; mağaza dışında kod okunmaz, yanıta ve kayda fiş girmez
  const magaza = kasadaEkAcik('magazaSatis', t);
  const kodlar = magaza ? iadeKodlari(t, input.references) : new Map<string, string>();
  const approverId = need(actor, 'odeme.iade', ileti('hata.onay.iade'));
  const plan = refundCalc(
    calcInputFor(o, items),
    [...selection].map(([lineId, qty]) => ({ lineId, qty })),
  );
  // Tamamı indirimli kalemin geri verilecek parası yoktur: iade değil (ödeme iptali ve yeniden açılış kaydı bırakırdı)
  if (plan.refund <= 0) throw conflict(ileti('hata.refund_zero'), 'refund_zero');
  const note = `${REFUND_VOID}${why}`;
  const pays = orderPayments(t, orderId).filter((p) => !p.refundedAt);
  for (const p of pays) refundPayment(t, actor, fx, orderId, { paymentId: p.id, reason: note, partOfRefund: true });
  if (loadOrder(t, orderId).status === 'kapali') reopenOrder(t, actor, fx, orderId, note);
  // Paylaşım kalkar (kalan, payların ödemeleriyle yeniden yazılır); tutar indirimi iade hesabının küçülttüğü değere iner.
  // İadenin kalem iptalleri indirim büyümesi sayılmaz (voidItem `refund`): oran `refundCalc`'ta korunur
  t.update(schema.orders)
    .set({ splitPeople: null, splitAmounts: null, ...(plan.discount?.type === 'amount' ? { discountValue: plan.discount.value } : {}) })
    .where(eq(schema.orders.id, orderId))
    .run();
  for (const [itemId, qty] of selection) voidItem(t, actor, fx, orderId, { itemId, qty, reason: note, refund: true });
  const reduced = recalc(t, orderId);
  // Güvenlik ağı: yazılan toplam ortak hesabı tutmuyorsa işlem geri alınır (ekranın gösterdiği tutar yanlış olurdu)
  if (reduced.total !== plan.total) throw conflict(ileti('hata.refund_mismatch'), 'refund_mismatch');
  const keeps = refundKeeps(pays, reduced.total);
  const methods = new Map<string, RefundItemsResult['methods'][number]>();
  const tipsOn = getSettings().tipsEnabled;
  pays.forEach((p, i) => {
    const keep = keeps[i] ?? 0;
    // Bahşiş kalan ödemede durur; ödeme hiç kalmıyorsa (ya da bahşiş sonradan kapatıldıysa) bahşiş de müşteriye geri
    // verilir ve geri verilenin içinde yazılır: kasiyerin verdiği tutar beklenen nakdin düştüğü tutarla aynı olsun
    const keptTip = keep > 0 && tipsOn ? p.tip : 0;
    const back = p.amount - keep + (p.tip - keptTip);
    if (back > 0) {
      const m = methods.get(p.methodId) ?? { methodId: p.methodId, name: p.methodName, zField: p.zField, amount: 0 };
      m.amount += back;
      methods.set(p.methodId, m);
    }
    if (keep <= 0) return elleTasi(t, orderId, p.id, null);
    const rewrite = `${REFUND_REWRITE}${p.id}`;
    // İşlem kodu kalanla birlikte yeniden yazılır (iptal edilen ödemenin kodu; yeniden denetlenmez)
    addPayment(t, actor, fx, orderId, { methodId: p.methodId, amount: keep, tip: keptTip, customerId: p.customerId, note: rewrite }, { reference: p.reference || null, kind: islemKoduCinsi(t, p), ayniBorc: magaza });
    const fresh = orderPayments(t, orderId).find((x) => !x.refundedAt && x.note === rewrite);
    if (!fresh) return;
    // Kalan, alınan ödemenin devamıdır: saati ve alan kişi asıl ödemeninki (saatlik satış, "aynı saate kadar" kıyası,
    // "alan" kişi iade anına ve iadeyi yapana kaymasın)
    t.update(schema.payments).set({ createdAt: p.createdAt, userId: p.userId }).where(eq(schema.payments.id, fresh.id)).run();
    for (const r of t.select({ id: schema.fiscalReceipts.id, paymentIds: schema.fiscalReceipts.paymentIds }).from(schema.fiscalReceipts).where(eq(schema.fiscalReceipts.orderId, orderId)).all()) {
      if (r.paymentIds.includes(p.id)) t.update(schema.fiscalReceipts).set({ paymentIds: [...r.paymentIds, fresh.id] }).where(eq(schema.fiscalReceipts.id, r.id)).run();
    }
    elleTasi(t, orderId, p.id, fresh);
  });
  const result = { refunded: plan.refund, methods: [...methods.values()] };
  const geriKodlar = result.methods.flatMap((m) => (kodlar.has(m.methodId) ? [{ methodId: m.methodId, name: m.name, reference: kodlar.get(m.methodId)! }] : []));
  fx.audit(t, {
    userId: actor.user.id,
    approverId,
    action: 'order.refund_items',
    severity: 'alarm',
    orderId,
    amount: plan.refund,
    message: `${actor.user.name} #${o.no} siparişte ${tl(plan.refund)} iade etti (${why})${result.methods.length ? `: ${result.methods.map((m) => `${m.name} ${tl(m.amount)}`).join(', ')}` : ''}`,
    data: { methods: result.methods.map((m) => ({ name: m.name, amount: m.amount })), ...(geriKodlar.length ? { references: geriKodlar } : {}) },
  });
  const fis = magaza ? kalemIadeFisi(t, actor, { order: o, items, selection, hasarli: input.items, refund: plan.refund, reason: why, approverId, methods: result.methods, kodlar }) : null;
  let after = loadOrder(t, orderId);
  if (after.status === 'acik') {
    // Hiç kalem kalmadıysa sipariş iptal olur (bütünü iade); geriye ücretsiz kalem (ikram) kaldıysa adisyon kapanır
    const anyLeft = orderItems(t, orderId).some((i) => !i.voided);
    after = anyLeft ? closeOrder(t, actor, fx, orderId, { iade: true }) : cancelOrder(t, actor, fx, orderId, note);
  }
  // Yeniden kapanan sipariş asıl kapanış anında ve asıl kapatanla kalır (kapananlar listesi ve günün saatleri kaymaz)
  if (after.status === 'kapali' && o.closedAt != null) {
    t.update(schema.orders).set({ closedAt: o.closedAt, closedBy: o.closedBy }).where(eq(schema.orders.id, orderId)).run();
    after = loadOrder(t, orderId);
  }
  return { order: after, ...result, ...(fis ? { fis } : {}) };
}

/**
 * Geri ödemelerin işlem kodları (tür → kod): kod taşıyan türde (KP-18) yazılmışsa biçimi denetlenir. Kod isteğe bağlıdır:
 * geri ödeme (M-Pesa'da iptal, kart cihazında iade) sonradan onaylanabilir. Kod taşımayan türün kodu okunmaz
 */
function iadeKodlari(t: Tx, gelen: IadeKodlari | undefined): Map<string, string> {
  const out = new Map<string, string>();
  for (const g of gelen ?? []) {
    const kod = islemKoduNormal(g.reference);
    if (!kod) continue;
    const m = t.select().from(schema.paymentMethods).where(eq(schema.paymentMethods.id, g.methodId)).get();
    if (!m || !islemKoduSorulur(m.kind) || !koduTasir(m, t)) continue;
    const bicim = islemKoduBicimi(kod, m.kind);
    if (bicim) throw bad(ISLEM_KODU_BICIM_METNI[bicim], 'reference_format').sozlu(`hata.reference_format.${bicim}`);
    out.set(m.id, kod);
  }
  return out;
}

/** Aynı gün iadesinin fişi: geri verilen tutar satırlara ödenen paylarıyla dağıtılır, toplamları geri verilenle aynıdır */
function kalemIadeFisi(
  t: Tx,
  actor: Actor,
  g: {
    order: OrderRow;
    items: ItemRow[];
    selection: Map<string, number>;
    hasarli: { itemId: string; damaged?: boolean }[];
    refund: number;
    reason: string;
    approverId: string | null;
    methods: RefundItemsResult['methods'];
    kodlar: Map<string, string>;
  },
): KalemIadeFisiDTO {
  const { lineNet } = calcFor(g.order, g.items);
  const secili = [...g.selection].map(([itemId, qty]) => ({ i: g.items.find((x) => x.id === itemId)!, qty }));
  const paylar = allocate(g.refund, secili.map(({ i, qty }) => iadeSatirTutari(lineNet[i.id] ?? 0, i.qty, 0, 0, qty, paraKesri())), paraKesri());
  const ad = (id: string | null) => (id ? (t.select({ name: schema.users.name }).from(schema.users).where(eq(schema.users.id, id)).get()?.name ?? null) : null);
  const vergiKodu = (i: ItemRow) => {
    const taxCode = i.taxCode ?? etkinVergiKodu(i.kdvRate);
    return taxCode ? { taxCode } : {};
  };
  const lines = secili.map(({ i, qty }, n) => ({
    itemId: i.id,
    name: cesitliAd(i.name, i.nitelikOzeti),
    qty,
    amount: paylar[n] ?? 0,
    kdvRate: i.kdvRate,
    ...vergiKodu(i),
    restock: !(stokAcik(t) && g.hasarli.some((h) => h.itemId === i.id && h.damaged)),
  }));
  return {
    at: Date.now(),
    orderNo: g.order.no,
    reason: g.reason,
    total: g.refund,
    training: trainingDayNow(),
    userName: actor.user.name,
    approverName: ad(g.approverId),
    lines,
    payments: g.methods.map((m) => ({ methodId: m.methodId, name: m.name, amount: m.amount, reference: g.kodlar.get(m.methodId) ?? null })),
    kdv: iadeKdvDokumu(lines),
  };
}

// ─── Bar / mutfak durumları ──────────────────────────────────────────────────

const NEXT: Record<string, 'hazirlaniyor' | 'hazir' | 'servis'> = { yeni: 'hazirlaniyor', hazirlaniyor: 'hazir', hazir: 'servis' };

/**
 * Bar ve mutfak durumları. Başlamış kalem bekleyene ("yeni") dönmez ve başlama zamanı silinmez: onaysız iptal
 * "hiç başlanmamış" kaleme (yanlış giriş penceresi) özgüdür. Garson kalemi "yeni"ye çekip bardan çıkmış içeceği
 * onaysız, zayi sayılmadan iptal ediyordu (denetim, 26 Eki 2026). Bardaki "Geri al" en çok "hazırlanıyor"a döner.
 *
 * "Teslim edildi" kalemi "servis"e taşır (teslim zamanı yazılır, çağrı ekranından ve bar ekranının Hazır sekmesinden
 * düşer); onun "Geri al"ı "servis"ten "hazir"a döndürür: hazır olduğu an korunur, hazır uyarısı yinelenmez. Kasanın
 * kendi gel-al siparişinin aşaması bardan izler (`syncPickupDelivery`; Siparişler'de aynı sipariş için ikinci bir
 * düğme kalmasın; bar "Hazır"ı geri alınca aşama da "Hazırlanıyor"a döner).
 *
 * Geri almalar denetim kaydına yazılır (`kitchen.undo`, adisyon başına bir kayıt). Yanlışlıkla "Hazır" denen kalemi
 * bekleyenlere döndürmek bar yetkisi ister (`mutfak.ekran`; yalnız sipariş alan garson yapamaz): fiş kuyruğa döner,
 * çağrı ekranında "Hazırlanıyor"a geçer. Teslimi geri almak teslim edebilen herkese açık (bildirimdeki Geri al).
 * "Hazır" ve "Teslim edildi" diyen kişi kaleme yazılır (`readyBy`, `servedBy`: bar geçmişi), geri alınınca silinir.
 */
export function setItemsStatus(
  t: Tx,
  actor: Actor,
  fx: Effects,
  input: { itemIds: string[]; status?: 'hazirlaniyor' | 'hazir' | 'servis' },
): void {
  if (!can(actor.user, 'mutfak.ekran') && !can(actor.user, 'siparis.al')) needDirect(actor, 'mutfak.ekran');
  if (!input.itemIds.length) return;
  const items = t.select().from(schema.orderItems).where(inArray(schema.orderItems.id, input.itemIds)).all();
  const now = Date.now();
  const orders = new Set<string>();
  const stations = new Set<string>();
  /** Adisyon başına bu dokunuşta "Hazır" olan adet: siparişi alana uyarı */
  const readyCount = new Map<string, number>();
  /** Teslimin geri alındığı adisyonlar ve öteki dokunuşlarda türetilen aşamanın teslimden dönüş nedeni (denetim) */
  const undone = new Set<string>();
  const cause = new Map<string, string>();
  /** Geri alınan kalemler, adisyon başına (denetim): "hazır"dan bekleyenlere ve teslimden hazıra */
  const backToQueue = new Map<string, ItemRow[]>();
  const backToReady = new Map<string, ItemRow[]>();
  const push = (m: Map<string, ItemRow[]>, it: ItemRow) => m.set(it.orderId, [...(m.get(it.orderId) ?? []), it]);
  for (const it of items) {
    if (it.voided) continue;
    let status = input.status ?? NEXT[it.status];
    // Teslim edilmiş kalem bir adımda geri döner: "Hazır"a (teslimin geri alınışı). Eski ekranın Geri al'ı onu
    // "Hazırlanıyor"a götürüyordu: sipariş kuyruğa döner, hazır anı silinir, hazır uyarısı yeniden giderdi
    if (it.status === 'servis' && status === 'hazirlaniyor') status = 'hazir';
    if (!status || status === it.status) continue;
    // Teslimin geri alınışı: kalem yeniden hazırlanmadı, yalnız teslim zamanı silinir
    const undo = it.status === 'servis' && status === 'hazir' && it.readyAt != null;
    if (undo) {
      undone.add(it.orderId);
      push(backToReady, it);
    } else cause.set(it.orderId, status === 'hazirlaniyor' ? 'bar hazırı geri aldı' : 'aşama bardan izlenir');
    // "Hazır"ı geri alma: fiş bekleyenlere döner. Bar yetkisi ister; sipariş alan garson barın işini geri almaz
    if (it.status === 'hazir' && status === 'hazirlaniyor') {
      needDirect(actor, 'mutfak.ekran');
      push(backToQueue, it);
    }
    if (status === 'hazir' && !undo) readyCount.set(it.orderId, (readyCount.get(it.orderId) ?? 0) + it.qty);
    const patch: Partial<ItemRow> = { status };
    // Teslimden geri dönen kalemin teslim zamanı kalmaz (hazırdan teslime süresi yalnız gerçek teslimi sayar)
    if (status === 'hazirlaniyor') Object.assign(patch, { startedAt: it.startedAt ?? now, servedAt: null, readyBy: null, servedBy: null });
    if (status === 'hazir') Object.assign(patch, undo ? { servedAt: null, servedBy: null } : { startedAt: it.startedAt ?? now, readyAt: now, servedAt: null, readyBy: actor.user.id, servedBy: null });
    // Hazır denmeden teslim edilen kalemi (kasadan tek dokunuş) teslim eden hazırlamış sayılır
    if (status === 'servis') Object.assign(patch, { startedAt: it.startedAt ?? now, readyAt: it.readyAt ?? now, servedAt: now, readyBy: it.readyAt != null ? it.readyBy : actor.user.id, servedBy: actor.user.id });
    t.update(schema.orderItems).set(patch).where(eq(schema.orderItems.id, it.id)).run();
    orders.add(it.orderId);
    if (it.stationId) stations.add(it.stationId);
  }
  const listed = (rows: ItemRow[]) => rows.map((i) => `${i.qty} ${i.name}`).join(', ');
  for (const id of orders) {
    const before = loadOrder(t, id);
    const o = syncPickupDelivery(t, actor, fx, before, undone.has(id) ? undefined : cause.get(id));
    const queued = backToQueue.get(id);
    if (queued) {
      fx.audit(t, {
        userId: actor.user.id,
        action: 'kitchen.undo',
        orderId: id,
        message: `${actor.user.name} #${o.no} siparişinde “Hazır”ı geri aldı (${listed(queued)}); fiş bekleyenlere döndü`,
        data: { step: 'hazir', itemIds: queued.map((i) => i.id) },
      });
    }
    const unserved = backToReady.get(id);
    // Kasanın gel-al'ında teslimden dönüş aşamayla birlikte yazıldı (`delivery.undo`): ikinci kayıt açılmaz
    if (unserved && !(before.deliveryStatus === 'teslim' && o.deliveryStatus !== 'teslim')) {
      fx.audit(t, {
        userId: actor.user.id,
        action: 'kitchen.undo',
        orderId: id,
        message: `${actor.user.name} #${o.no} siparişinde teslimi geri aldı (${listed(unserved)}); sipariş yeniden teslim bekliyor`,
        data: { step: 'teslim', itemIds: unserved.map((i) => i.id) },
      });
    }
    orderEvents(fx, o, actor.user.id, 'item.status');
    const ready = readyCount.get(id);
    // Platform siparişinin "siparişi alanı" kabul edendir (otomatik kabulde ayarda seçilen, kafede olmayabilir): uyarı
    // paket siparişlerini yöneten bütün cihazlara gider (`platform`; istemci `readyAlertFor`)
    if (ready && (o.waiterId || o.platform)) {
      const table = o.tableId ? t.select({ name: schema.tables.name }).from(schema.tables).where(eq(schema.tables.id, o.tableId)).get() : null;
      const place = o.platform
        ? `${PLATFORM_LABEL[o.platform]} ${o.platformCode ?? `#${o.no}`}`
        : (table?.name ?? (o.source === 'laffogato' ? (o.extLabel ?? 'Online') : o.numarator ? numaratorLabel(o.numarator) : `${ORDER_TYPE_LABEL[o.type]} #${o.no}`));
      fx.emit({
        topic: 'orders',
        kind: 'items.ready',
        orderId: id,
        tableId: o.tableId ?? undefined,
        message: `${place} · ${ready} ürün hazır`,
        forUserId: o.waiterId ?? undefined,
        ...(o.platform ? { platform: o.platform } : {}),
        byUserId: actor.user.id,
      });
    }
  }
  for (const s of stations) fx.emit({ topic: 'kitchen', kind: 'ticket.status', stationId: s, byUserId: actor.user.id });
}

/**
 * Kasanın gel-al siparişinin bara giden kalemlerinden aşaması: hepsi teslim edildiyse "Teslim edildi", hepsi hazırsa
 * (ya da teslim edildiyse) "Hazır", değilse "Hazırlanıyor"
 */
function pickupStageOf(kitchen: Pick<ItemRow, 'status'>[]): 'hazirlaniyor' | 'hazir' | 'teslim' {
  if (kitchen.every((i) => i.status === 'servis')) return 'teslim';
  if (kitchen.every((i) => i.status === 'hazir' || i.status === 'servis')) return 'hazir';
  return 'hazirlaniyor';
}

/**
 * Kasanın gel-al siparişi (site ve paket platformu değil) bara giden (iptal edilmemiş) kalem taşıyorsa aşaması bardan
 * izlenir: elle aşama (Siparişler'in Hazır / Yola çıktı / Teslim edildi düğmesi) verilmez, teslim kalemin "Teslim
 * edildi"siyle. Bara kalem gitmeyen gel-al'da elle aşama sürer
 */
export function pickupFromBar(t: Tx | DB, o: Pick<OrderRow, 'id' | 'source' | 'platform' | 'type' | 'status'>): boolean {
  return posPickup(o) && orderItems(t, o.id).some((i) => !i.voided && i.stationId);
}

const posPickup = (o: Pick<OrderRow, 'source' | 'platform' | 'type' | 'status'>) => o.source === 'pos' && !o.platform && o.type === 'gelal' && o.status !== 'iptal';

/**
 * Kasanın gel-al siparişi (site ve paket platformu değil): aşaması bardan izler (`pickupStageOf`). Kalemin durumu
 * değişince, bara kalem gidince ve bar kalemi iptal edilince yeniden türetilir: teslim edilmiş siparişe eklenen kalem
 * (kapanmış satış yeniden açılıp eklense de) aşamayı "Hazırlanıyor"a, barın "Geri al"ı "Hazır"ı "Hazırlanıyor"a,
 * teslimin geri alınışı "Teslim edildi"yi "Hazır"a döndürür. Siparişler'den elle verilen "Yolda" yalnız teslimle
 * ilerler. Teslim ve teslimden dönüş denetime yazılır (`delivery.done`, `delivery.undo`), "Hazır" yazılmaz
 * (Siparişler'deki aşama düğmesi gibi). Platform siparişinin aşaması platforma ve ödemesine bağlı, burada değişmez.
 */
function syncPickupDelivery(t: Tx, actor: Actor, fx: Effects, o: OrderRow, cause?: string): OrderRow {
  if (!posPickup(o)) return o;
  const kitchen = orderItems(t, o.id).filter((i) => !i.voided && i.stationId);
  if (!kitchen.length) return o;
  const stage = pickupStageOf(kitchen);
  const cur = o.deliveryStatus;
  const next = stage === 'teslim' || cur === 'hazirlaniyor' || cur === 'hazir' || cur === 'teslim' ? stage : cur;
  if (next === cur) return o;
  t.update(schema.orders).set({ deliveryStatus: next, updatedAt: Date.now() }).where(eq(schema.orders.id, o.id)).run();
  if (next === 'teslim' || cur === 'teslim') {
    fx.audit(t, {
      userId: actor.user.id,
      action: next === 'teslim' ? 'delivery.done' : 'delivery.undo',
      orderId: o.id,
      // Teslimden dönüşün gerçek nedeni (bara yeni kalem gitti, bar hazırı geri aldı…); yoksa teslimin geri alınışı
      message: next === 'teslim' ? `#${o.no} gel-al teslim edildi` : cause ? `#${o.no} gel-al teslimden döndü: ${cause}` : `#${o.no} gel-al teslimi geri alındı`,
    });
  }
  fx.emit({ topic: 'delivery', kind: 'delivery.status', orderId: o.id, byUserId: actor.user.id });
  return loadOrder(t, o.id);
}

export function getOrderDTO(t: Tx | DB, orderId: string): OrderDTO {
  return orderToDTO(t, loadOrder(t, orderId));
}

/**
 * Dışarıdan gelen (yazarkasa POS'ta alınmış) ödemeleri adisyona işler: kalemlerin ödenen adetleri işaretlenir,
 * ödemeler eklenir, tutar tamamlandıysa (oda sayacı çalışmıyorsa) adisyon kapanır. Ödeme cihazda zaten alındığı için
 * yetki sorulmaz; işlemi başlatan kişinin adına kaydedilir.
 */
export function addExternalPayments(
  t: Tx,
  userId: string,
  fx: Effects,
  orderId: string,
  input: { payments: { methodId: string; amount: number; note?: string | null }[]; items: PaidItem[]; fis?: { itemId: string; qty: number }[] },
): { order: OrderRow; closed: boolean; paymentIds: string[] } {
  const o = loadOrder(t, orderId);
  if (o.status !== 'acik') throw conflict(ileti('hata.adisyon.artikAcikDegil'), 'order_closed');
  const day = requireOpenDay(t);
  const items = orderItems(t, orderId);
  const totals = calcFor(o, items);
  const paidSoFar = orderPayments(t, orderId).reduce((a, p) => a + (p.refundedAt ? 0 : p.amount), 0);
  const remaining = totals.total - paidSoFar;
  const sum = input.payments.reduce((a, p) => a + p.amount, 0);
  if (sum > remaining) throw conflict(ileti('hata.yazarkasa.fazlaOdeme', { odenen: tl(sum), kalan: tl(remaining) }), 'overpay');
  // Fişin kalemi bu arada başka yoldan ödendiyse, iptal ya da ikram edildiyse, başka adisyona taşındıysa (gönderimi hata
  // görünen sepet adisyonu kilitlemez) cihazın parası öbür müşterinin hesabını kapatırdı: K-301 olur, para geri verilir
  const odenmemis = new Map(items.map((i) => [i.id, i.voided || i.complimentary ? 0 : i.qty - i.paidQty]));
  for (const k of input.fis ?? []) {
    const kalan = (odenmemis.get(k.itemId) ?? 0) - k.qty;
    if (kalan < 0) throw conflict(ileti('hata.yazarkasa.kalemiOdenmis'), 'okc_kalem_odenmis');
    odenmemis.set(k.itemId, kalan);
  }

  const marked: PaidItem[] = [];
  for (const sel of input.items) {
    const it = items.find((i) => i.id === sel.itemId);
    if (!it) continue;
    const qty = Math.min(sel.qty, it.qty - it.paidQty);
    if (qty <= 0) continue;
    t.update(schema.orderItems).set({ paidQty: it.paidQty + qty }).where(eq(schema.orderItems.id, it.id)).run();
    marked.push({ itemId: it.id, qty, amount: qty === sel.qty ? sel.amount : undefined });
  }
  // Sepetin satır tutarları kalem işaretine yazılır (addPayment gibi): ödeme iptal edilip adet yeniden ödenince
  // satırın kalanı kuruşu kuruşuna alınır. Cihaz sepetten az aldıysa tutarlar alınana oranla iner; biri
  // bilinmiyorsa (eski sepet) hiçbiri yazılmaz, adet payları sırayla sayılır
  const lineAmounts = marked.map((m) => m.amount);
  if (lineAmounts.every((a): a is number => a != null)) {
    const expected = lineAmounts.reduce((a, b) => a + b, 0);
    const scaled = sum < expected ? allocate(sum, lineAmounts, paraKesri()) : lineAmounts;
    marked.forEach((m, i) => (m.amount = scaled[i] ?? 0));
  } else {
    for (const m of marked) delete m.amount;
  }

  const ids: string[] = [];
  const now = Date.now();
  input.payments.forEach((p, idx) => {
    const method = t.select().from(schema.paymentMethods).where(eq(schema.paymentMethods.id, p.methodId)).get();
    if (!method) throw notFound('Ödeme türü');
    const id = ulid(now);
    let customerId: string | null = null;
    if (method.kind === 'cari' && !o.customerId) {
      // Cihazda açık hesap seçildi ama adisyonda müşteri yok: alacak kaybolmasın, yönetici müşteriyi bağlasın
      fx.audit(t, {
        userId,
        action: 'okc.cari_no_customer',
        severity: 'alarm',
        orderId,
        amount: p.amount,
        message: `#${o.no} adisyon yazarkasada açık hesaba ${tl(p.amount)} kapandı ama adisyonda müşteri yok; müşteriyi bağlayıp cariye işleyin`,
      });
    }
    if (method.kind === 'cari' && o.customerId) {
      customerId = o.customerId;
      const cust = t.select().from(schema.customers).where(eq(schema.customers.id, customerId)).get();
      if (cust?.creditLimit != null && cust.balance + p.amount > cust.creditLimit) {
        fx.audit(t, { userId, action: 'okc.credit_limit', severity: 'alarm', orderId, amount: p.amount, message: `${cust.name} yazarkasada açık hesap sınırını aştı (sınır ${tl(cust.creditLimit)}, bakiye ${tl(cust.balance)})` });
      }
      t.update(schema.customers).set({ balance: sql`${schema.customers.balance} + ${p.amount}` }).where(eq(schema.customers.id, customerId)).run();
      t.insert(schema.customerLedger)
        .values({ id: ulid(now), customerId, kind: 'borc', amount: p.amount, orderId, paymentId: id, methodId: method.id, dayId: day.id, note: `#${o.no} adisyon (yazarkasa)`, userId, createdAt: now })
        .run();
    }
    t.insert(schema.payments)
      .values({
        id,
        orderId,
        dayId: day.id,
        methodId: method.id,
        methodName: method.name,
        zField: method.zField,
        amount: p.amount,
        // Kalem işaretleri ilk ödemede durur: ödeme iptal edilirse adetler geri açılır
        items: idx === 0 && marked.length ? marked : null,
        customerId,
        note: p.note ?? null,
        userId,
        createdAt: now,
      })
      .run();
    ids.push(id);
  });
  let updated = recalc(t, orderId);
  let closed = false;
  if (updated.total - updated.paid <= 0) {
    if (activeRoom(t, orderId)) {
      // Oda sayacı çalışırken adisyon kapanmaz: kapanmış adisyona oda ücreti yazılamaz, ücret kaybolurdu (eski veri
      // ya da gönderimi hata görünen sepet; sepet beklerken sayaç başlamaz)
      fx.audit(t, {
        userId,
        action: 'okc.room_running',
        severity: 'uyari',
        orderId,
        message: `#${o.no} adisyon yazarkasada ödendi ama oda sayacı çalışıyor; adisyon açık kaldı. Sayacı durdurup oda ücretini alın`,
      });
    } else {
      closeOrderRow(t, fx, updated, userId);
      updated = loadOrder(t, orderId);
      closed = true;
    }
  }
  // Hesap açık kaldı: yazarkasada seçili kalemle tamamen ödenen bekleyen satır bara gider
  if (!closed) {
    releasePaidHeld(t, fx, orderId, userId);
    eksikUyarisiniKapat(t, fx, orderId, userId, false, ids);
  }
  uyarilariTazele(t, fx, orderId);
  orderEvents(fx, updated, userId, closed ? 'order.closed' : 'payment.added');
  fx.emit({ topic: 'cash', kind: 'payment.added', orderId, byUserId: userId });
  return { order: updated, closed, paymentIds: ids };
}

/**
 * Yazarkasada fiş iptal edilince o fişin AsilPOS ödemeleri de iptal edilir. Ödeme bulunduğu adisyondan düşer
 * (birleştirmeyle başka adisyona geçmiş olabilir). Kapanmış adisyon yalnız bu iptalle gerçekten ödenecek tutar
 * doğduysa yeniden açılır: ödemesi AsilPOS'ta zaten iptal edilip yeniden alınmış adisyon kapalı kalır (inceleme,
 * 27 Eki 2026).
 */
export function refundExternalPayments(
  t: Tx,
  userId: string | null,
  fx: Effects,
  paymentIds: string[],
  reason: string,
): { refunded: number; orders: { order: OrderRow; reopened: boolean }[] } {
  const now = Date.now();
  const openDay = getOpenDay(t);
  const touched = new Map<string, OrderRow>();
  let refunded = 0;
  for (const pid of paymentIds) {
    const p = t.select().from(schema.payments).where(eq(schema.payments.id, pid)).get();
    if (!p || p.refundedAt || !p.orderId) continue;
    if (!touched.has(p.orderId)) touched.set(p.orderId, loadOrder(t, p.orderId));
    refunded += p.amount;
    t.update(schema.payments).set({ refundedAt: now, refundedBy: userId, refundReason: reason }).where(eq(schema.payments.id, pid)).run();
    for (const s of p.items ?? []) {
      const it = t.select().from(schema.orderItems).where(eq(schema.orderItems.id, s.itemId)).get();
      if (it) t.update(schema.orderItems).set({ paidQty: Math.max(0, it.paidQty - s.qty) }).where(eq(schema.orderItems.id, it.id)).run();
    }
    if (p.customerId) {
      t.update(schema.customers).set({ balance: sql`${schema.customers.balance} - ${p.amount}` }).where(eq(schema.customers.id, p.customerId)).run();
      // Normal ödeme iptaliyle aynı: bakiye ile cari ekstresi ayrışmasın
      t.insert(schema.customerLedger)
        .values({ id: ulid(now), customerId: p.customerId, kind: 'duzeltme', amount: -p.amount, orderId: p.orderId, paymentId: p.id, dayId: openDay?.id ?? p.dayId, note: `Yazarkasa fiş iptali: ${reason}`, userId, createdAt: now })
        .run();
    }
  }
  const orders: { order: OrderRow; reopened: boolean }[] = [];
  for (const o of touched.values()) {
    let updated = recalc(t, o.id);
    const reopened = o.status === 'kapali' && updated.paid < updated.total;
    if (reopened) {
      uncreditCustomer(t, o);
      t.update(schema.orders).set({ status: 'acik', closedAt: null, closedBy: null }).where(eq(schema.orders.id, o.id)).run();
      updated = loadOrder(t, o.id);
      // Yazarkasada fiş iptali kapanmış satışı açtı: mağaza kasasında stok geri gelir (yeniden kapanınca yeniden düşer)
      stokSiparis(t, fx, o.id, 'iptal', userId);
    }
    orderEvents(fx, updated, userId ?? 'sistem', 'payment.refunded');
    fx.emit({ topic: 'cash', kind: 'payment.refunded', orderId: o.id });
    orders.push({ order: updated, reopened });
  }
  return { refunded, orders };
}

/** Paket / gel-al durum akışı ve kurye ataması */
export function setDelivery(
  t: Tx,
  actor: Actor,
  fx: Effects,
  orderId: string,
  input: { deliveryStatus?: 'hazirlaniyor' | 'hazir' | 'yolda' | 'teslim'; courierId?: string | null },
): OrderRow {
  if (!can(actor.user, 'paket.yonet') && !can(actor.user, 'siparis.al')) needDirect(actor, 'paket.yonet');
  const o = loadOrder(t, orderId);
  if (o.type !== 'paket' && o.type !== 'gelal') throw bad(ileti('hata.adisyon.yalnizPaket'));
  // Bara kalem giden kasa gel-al'ının aşaması bardan izlenir: elle "Teslim edildi" bar kalemi beklerken verilirdi, bar
  // sonra "Hazır" deyince aşama geri döner ve teslimin geri alınışı barista adına denetime düşerdi
  if (input.deliveryStatus && input.deliveryStatus !== o.deliveryStatus && pickupFromBar(t, o)) {
    throw conflict(ileti('hata.adisyon.asamaBardan'), 'stage_from_bar');
  }
  const patch: Partial<OrderRow> = { updatedAt: Date.now() };
  if (input.deliveryStatus) patch.deliveryStatus = input.deliveryStatus;
  if (input.courierId !== undefined) {
    if (input.courierId) {
      const u = t.select().from(schema.users).where(eq(schema.users.id, input.courierId)).get();
      if (!u || !u.active) throw notFound('Kurye');
    }
    patch.courierId = input.courierId;
  }
  t.update(schema.orders).set(patch).where(eq(schema.orders.id, orderId)).run();
  if (input.deliveryStatus === 'teslim') {
    fx.audit(t, { userId: actor.user.id, action: 'delivery.done', orderId, message: `#${o.no} ${o.type === 'paket' ? 'paket teslim edildi' : 'gel-al teslim edildi'}` });
  }
  const updated = loadOrder(t, orderId);
  orderEvents(fx, updated, actor.user.id, 'order.delivery');
  fx.emit({ topic: 'delivery', kind: 'delivery.status', orderId, byUserId: actor.user.id });
  return updated;
}
