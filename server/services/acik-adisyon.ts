import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import { ORDER_TYPE_LABEL } from '@shared/labels';
import { PLATFORM_LABEL } from '@shared/platforms';
import { numaratorLabel } from '@shared/service-mode';
import type { BulkCloseMode, OpenCheckDTO, OpenCheckManualCode, OpenChecksDTO } from '@shared/types';
import { type DB, schema, type Tx } from '../db/client';
import { type Actor, type AuthUser, seesCashNumbers } from '../lib/auth';
import type { Effects } from '../lib/effects';
import { conflict, ileti } from '../lib/http';
import { kasadaEkAcik } from '../lib/profil-kapisi';
import { orderItems, orderPayments } from './dto';
import { cancelOrder, compOrder, type CompPersonInput, getOpenDay, isEmptyOrder } from './orders';

/**
 * Gün sonunda açık adisyonlar (sahibin isteği, 29 Kasım 2026: "açık adisyon var" diyen gün sonu, onayla hepsini
 * kapatabilsin). Liste gün sonunu tutan adisyonlardır (`closeDay`'in ölçütü: açık günün açık kasa adisyonları). Toplu
 * kapatma ikinci bir kapatma yolu değildir: her adisyon kendi veritabanı işleminde var olan servisle kapanır (boş olan
 * ve ürünlüde iptal `cancelOrder`, ödenmez `compOrder`); yetki, neden, denetim kaydı ve canlı olaylar onlarda.
 *
 * Toplu kapatmaya girmeyenler (elle kapatılır, nedeniyle listelenir): sitede ödenmiş online sipariş ve paket platformu
 * siparişi (AGENTS kural 7; platformun durumu platformdan gelir), yazarkasada bekleyen ya da mali fişi kesilmiş sepet,
 * ödemesi kısmen alınmış, oda sayacı çalışan ve başka bir kişinin az önce dokunduğu (başka cihazda açık olabilir).
 */

/** Başka kişinin bu kadar yakın zamanda açtığı ya da ürün eklediği adisyon "başka cihazda açık olabilir" sayılır */
export const EDITING_MS = 2 * 60_000;

type OrderRow = typeof schema.orders.$inferSelect;

const FISCAL_PENDING = new Set(['gonderildi', 'kilitli']);

/**
 * Cihazda mali fişi kesilmiş sepet: tamamlanan (ödemesi sonradan iptal edilse de fiş cihazda durur) ya da belgesi olan
 * `hata` (cihazda kesildi, AsilPOS'a tam işlenemedi: sonucu "ödendi", fiş ya da Z no yazılı; `fiscalHeldQty` ve okc
 * servisinin `hasDocument`'ı aynı ölçütle). Belgesiz `hata` fiş kesilmemiş sepettir (kesin ret, "sepet cihaza
 * ulaşmadı"): adisyon toplu kapatmaya girer, tek tek iptalde de engellenmez (inceleme, 29 Kasım 2026)
 */
function fiscalCut(f: { status: string; result: unknown; receiptNo: number | null; zNo: number | null }): boolean {
  if (f.status === 'tamamlandi') return true;
  if (f.status !== 'hata') return false;
  return (f.result as { status?: string } | null)?.status === 'paid' || f.receiptNo != null || f.zNo != null;
}

const userNames = (t: Tx | DB) => new Map(t.select({ id: schema.users.id, name: schema.users.name }).from(schema.users).all().map((u) => [u.id, u.name]));

/** Listede adisyonun adı: masa, yoksa masa no / numaratör, yoksa tür (platformda platform) ve ad */
function labelOf(t: Tx | DB, o: OrderRow): string {
  if (o.tableId) {
    const table = t.select({ name: schema.tables.name }).from(schema.tables).where(eq(schema.tables.id, o.tableId)).get();
    if (table) return table.name;
  }
  if (o.numarator) return numaratorLabel(o.numarator);
  const base = o.platform ? PLATFORM_LABEL[o.platform] : ORDER_TYPE_LABEL[o.type];
  const customer = o.customerId ? t.select({ name: schema.customers.name }).from(schema.customers).where(eq(schema.customers.id, o.customerId)).get() : null;
  const who = o.deliveryName?.trim() || customer?.name;
  return who ? `${base} · ${who}` : base;
}

/**
 * Adisyonun toplu kapatmaya girip girmediği. Sıra önemlidir: önce paranın başka yerde olduğu durumlar (online,
 * platform, yazarkasa), sonra kısmi ödeme, oda sayacı ve başka cihaz. `userId`: listeyi isteyen (kendi az önceki
 * dokunuşu "başka cihaz" sayılmaz).
 */
function manualOf(t: Tx | DB, o: OrderRow, userId: string, names: Map<string, string>, now: number): { code: OpenCheckManualCode; reason: string } | null {
  if (o.extPaid) return { code: 'online', reason: 'Sitede ödendi (online); kasada tahsil edilmez, iptal edilmez' };
  if (o.platform) {
    const row = t.select({ payload: schema.platformOrders.payload }).from(schema.platformOrders).where(eq(schema.platformOrders.orderId, o.id)).get();
    const name = PLATFORM_LABEL[o.platform];
    return row?.payload.platformCollects
      ? { code: 'online', reason: `${name} siparişi, ödemesi platformda (online); iptali platformdan gelir` }
      : { code: 'platform', reason: `${name} siparişi; teslim edip ödemesini alın ya da platformdaki iptali bekleyin` };
  }
  const fiscal = t
    .select({ status: schema.fiscalReceipts.status, result: schema.fiscalReceipts.result, receiptNo: schema.fiscalReceipts.receiptNo, zNo: schema.fiscalReceipts.zNo })
    .from(schema.fiscalReceipts)
    .where(eq(schema.fiscalReceipts.orderId, o.id))
    .all();
  if (fiscal.some((f) => FISCAL_PENDING.has(f.status))) return { code: 'okc', reason: 'Sepeti yazarkasada bekliyor; cihazda ödeyin ya da sepeti iptal edin' };
  if (fiscal.some(fiscalCut)) return { code: 'okc', reason: 'Yazarkasadan mali fişi kesildi; kalanını kasadan alın ya da fişi cihazdan iptal edin' };
  if (orderPayments(t, o.id).some((p) => !p.refundedAt)) return { code: 'paid', reason: 'Ödemesinin bir kısmı alındı; kalanını tahsil edin ya da alınan ödemeyi iptal edin' };
  const room = t.select({ id: schema.roomSessions.id }).from(schema.roomSessions).where(and(eq(schema.roomSessions.orderId, o.id), isNull(schema.roomSessions.endedAt))).get();
  if (room) return { code: 'room', reason: 'Oda sayacı çalışıyor; önce sayacı durdurun' };
  // Başka cihaz: sunucu kimin hangi ekranda olduğunu bilmez. Başka bir kişi az önce açtıysa ya da ürün eklediyse
  // (telefonunda gönderilmemiş ürün olabilir) toplu kapatılmaz; süre geçince listeye girer. Kapatırken ayrıca listenin
  // gördüğü sürüm denetlenir (`closeOpenCheck`): onaydan önce değişen adisyon kapanmaz
  const touches: { at: number; by: string | null; what: string }[] = [{ at: o.openedAt, by: o.openedBy, what: 'açtı' }];
  for (const it of orderItems(t, o.id)) {
    touches.push({ at: it.createdAt, by: it.createdBy, what: 'ürün ekledi' });
    if (it.voidedAt) touches.push({ at: it.voidedAt, by: it.voidBy, what: 'ürün iptal etti' });
  }
  const last = touches.reduce((a, b) => (b.at > a.at ? b : a));
  if (last.by && last.by !== userId && now - last.at < EDITING_MS) {
    return { code: 'editing', reason: `${names.get(last.by) ?? 'Başka biri'} az önce ${last.what}; başka bir cihazda açık olabilir` };
  }
  return null;
}

function toDTO(t: Tx | DB, o: OrderRow, user: AuthUser, names: Map<string, string>, now: number): OpenCheckDTO {
  const live = orderItems(t, o.id).filter((i) => !i.voided);
  const manual = manualOf(t, o, user.id, names, now);
  return {
    id: o.id,
    no: o.no,
    type: o.type,
    label: labelOf(t, o),
    waiterName: o.waiterId ? (names.get(o.waiterId) ?? null) : null,
    items: live.length,
    // Ödemesi olan adisyon boş sayılmaz (kalemsiz tutar ödemesi); o `paid` olarak elle kapatılır
    empty: live.length === 0 && !manual,
    // Yalnız mağazada: `closeDay`'in kendiliğinden kapatacağı satış (aynı ölçüt) gün sonunu bekletmez
    ...(kasadaEkAcik('magazaSatis', t) && isEmptyOrder(t, o.id) ? { kendiKapanir: true as const } : {}),
    openedAt: o.openedAt,
    updatedAt: o.updatedAt,
    // Kör kasa: tutar alanı hiç gönderilmez (beklenen nakit toplanıp bulunamasın; AGENTS kural 3)
    ...(seesCashNumbers(user) ? { total: o.total, paid: o.paid } : {}),
    manual,
  };
}

/** Gün sonunu tutan açık adisyonlar, açılış sırasıyla (en eskisi üstte) */
function openRows(t: Tx | DB, ids?: string[]): OrderRow[] {
  const day = getOpenDay(t);
  if (!day) return [];
  const where = [eq(schema.orders.dayId, day.id), eq(schema.orders.status, 'acik'), eq(schema.orders.source, 'pos')];
  if (ids) where.push(inArray(schema.orders.id, ids));
  return t
    .select()
    .from(schema.orders)
    .where(and(...where))
    .orderBy(asc(schema.orders.openedAt))
    .all();
}

export function openChecksFor(t: Tx | DB, user: AuthUser, now = Date.now()): OpenChecksDTO {
  const names = userNames(t);
  return { blind: !seesCashNumbers(user), orders: openRows(t).map((o) => toDTO(t, o, user, names, now)) };
}

/** Seçilen adisyonların şu anki hâli (toplu kapatmanın ön denetimi); listede olmayan (kapanmış) yok */
export function openChecksById(t: Tx | DB, user: AuthUser, ids: string[], now = Date.now()): Map<string, OpenCheckDTO> {
  const names = userNames(t);
  return new Map(openRows(t, ids).map((o) => [o.id, toDTO(t, o, user, names, now)]));
}

export interface CloseOpenCheckInput {
  id: string;
  /** Listenin gördüğü sürüm (`OpenCheckDTO.updatedAt`) */
  updatedAt: number;
  mode: BulkCloseMode;
  reason: string;
  person?: CompPersonInput | null;
}

/**
 * Tek adisyonu kapatır (çağıran her adisyon için ayrı işlem açar): yeniden denetler (bu arada ödendi, yazarkasaya
 * gitti, başka cihazda değişti mi), sonra var olan servis. Boş adisyon nedensiz iptal edilir ("boş adisyon kapatıldı",
 * onaysız: `cancelOrder`'ın kuralı). Reddedilirse 409 ve nedeni; işlem geri alınır, öteki adisyonlar etkilenmez.
 */
export function closeOpenCheck(t: Tx, actor: Actor, fx: Effects, input: CloseOpenCheckInput, now = Date.now()): 'silindi' | BulkCloseMode {
  const o = openRows(t, [input.id])[0];
  if (!o) throw conflict(ileti('hata.adisyon.buAradaKapandi'), 'order_closed');
  const check = toDTO(t, o, actor.user, userNames(t), now);
  if (check.manual) throw conflict(check.manual.reason, check.manual.code);
  if (o.updatedAt !== input.updatedAt) throw conflict(ileti('hata.adisyon.buAradaDegisti'), 'changed');
  if (check.empty) {
    cancelOrder(t, actor, fx, o.id, '');
    return 'silindi';
  }
  if (input.mode === 'iptal') {
    cancelOrder(t, actor, fx, o.id, input.reason);
    return 'iptal';
  }
  compOrder(t, actor, fx, o.id, { kind: 'odenmez', reason: input.reason, person: input.person });
  return 'odenmez';
}
