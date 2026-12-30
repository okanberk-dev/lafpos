import { asc, eq, inArray } from 'drizzle-orm';
import { paraKesri } from '@shared/money';
import { type CalcInput, calcOrder, splitState } from '@shared/order-calc';
import { etkinVergiKodu } from '@shared/vergi';
import type { CompPersonDTO, CompPersonKind, OrderDTO, OrderItemDTO, PaymentDTO } from '@shared/types';
import { type DB, schema, type Tx } from '../db/client';
import { kasadaEkAcik } from '../lib/profil-kapisi';
import { elleAlani } from '../okc/para-uyarisi';
import { fisKoduAlani } from './fis-kodu';

type OrderRow = typeof schema.orders.$inferSelect;
type ItemRow = typeof schema.orderItems.$inferSelect;
type PaymentRow = typeof schema.payments.$inferSelect;

/** Ödenmez kişisi (kalem ya da adisyon): tür, kimlik ve adın kopyası üçü de varsa */
export function compPersonOf(r: { compPersonKind: CompPersonKind | null; compPersonId: string | null; compPersonName: string | null }): CompPersonDTO | null {
  return r.compPersonKind && r.compPersonId && r.compPersonName ? { kind: r.compPersonKind, id: r.compPersonId, name: r.compPersonName } : null;
}

export function itemToDTO(i: ItemRow): OrderItemDTO {
  return {
    id: i.id,
    productId: i.productId,
    name: i.name,
    size: i.size,
    options: i.options,
    optionsText: i.optionsText,
    qty: i.qty,
    unitPrice: i.unitPrice,
    basePrice: i.basePrice,
    kdvRate: i.kdvRate,
    // Vergi kodu (KP-6b): yalnız dolu kalemde; Türkiye'de alan yok (yanıt aynı)
    ...(i.taxCode ? { taxCode: i.taxCode } : {}),
    ...(i.nitelikOzeti ? { nitelikOzeti: i.nitelikOzeti } : {}),
    discount: i.discount,
    discountReason: i.discountReason,
    happyHour: i.happyHour,
    complimentary: i.complimentary,
    compReason: i.compReason,
    compKind: i.complimentary ? (i.compKind ?? 'ikram') : null,
    compPerson: compPersonOf(i),
    voided: i.voided,
    voidReason: i.voidReason,
    voidAfterSend: i.voidAfterSend,
    note: i.note,
    stationId: i.stationId,
    status: i.status,
    held: i.held,
    batch: i.batch,
    sentAt: i.sentAt,
    readyAt: i.readyAt,
    paidQty: i.paidQty,
    isService: i.isService,
    createdBy: i.createdBy,
    createdAt: i.createdAt,
  };
}

export function paymentToDTO(p: PaymentRow, userNames: Map<string, string>): PaymentDTO {
  return {
    id: p.id,
    methodId: p.methodId,
    methodName: p.methodName,
    zField: p.zField,
    amount: p.amount,
    tip: p.tip,
    given: p.given,
    change: p.change,
    items: p.items,
    customerId: p.customerId,
    note: p.note,
    userId: p.userId,
    userName: p.userId ? (userNames.get(p.userId) ?? null) : null,
    createdAt: p.createdAt,
    refundedAt: p.refundedAt,
    refundReason: p.refundReason,
    shareNo: p.shareNo,
    shareOf: p.shareOf,
    // İşlem kodu (KP-18): yalnız kodu olan ödemede; Türkiye'de hiç yazılmaz, anahtar gitmez
    ...(p.reference ? { reference: p.reference } : {}),
  };
}

export function userNameMap(t: Tx | DB): Map<string, string> {
  return new Map(t.select({ id: schema.users.id, name: schema.users.name }).from(schema.users).all().map((u) => [u.id, u.name]));
}

export function orderItems(t: Tx | DB, orderId: string): ItemRow[] {
  return t.select().from(schema.orderItems).where(eq(schema.orderItems.orderId, orderId)).orderBy(asc(schema.orderItems.createdAt), asc(schema.orderItems.id)).all();
}

export function orderPayments(t: Tx | DB, orderId: string): PaymentRow[] {
  return t.select().from(schema.payments).where(eq(schema.payments.orderId, orderId)).orderBy(asc(schema.payments.createdAt)).all();
}

/** Adisyonun hesap girdisi (kalemler ve adisyon indirimi): toplamlar ve kalem bölme aynı girdiyle hesaplanır */
export function calcInputFor(order: Pick<OrderRow, 'discountType' | 'discountValue' | 'serviceRate'>, items: ItemRow[]): CalcInput {
  return {
    lines: items.map((i) => ({
      id: i.id,
      qty: i.qty,
      unitPrice: i.unitPrice,
      kdvRate: i.kdvRate,
      // Dondurulan vergi kodu (KP-6b); kodsuz eski kalem vergi kodlu şubede orandan çözülür. Türkiye'de kod yok
      taxCode: i.taxCode ?? etkinVergiKodu(i.kdvRate) ?? null,
      discount: i.discount,
      complimentary: i.complimentary,
      voided: i.voided,
    })),
    discount: order.discountType && order.discountValue != null ? { type: order.discountType, value: order.discountValue } : null,
    serviceRate: order.serviceRate,
    // Şube profilinin kesri (KP-5a): 0'da toplamlar tam şilin; Türk lirasında hesap aynı
    kesir: paraKesri(),
  };
}

export function calcFor(order: Pick<OrderRow, 'discountType' | 'discountValue' | 'serviceRate'>, items: ItemRow[]) {
  return calcOrder(calcInputFor(order, items));
}

/**
 * Mağazada bekletilen satış (KP-15b): yalnız satırı olan AÇIK satışta ve ek açıkken; kafede ve beklemeyen satışta alan hiç
 * yok (yanıt aynı). Başka yoldan kapanmış satışın kalan satırı bekleme sayılmaz
 */
function bekletmeAlani(t: Tx | DB, order: OrderRow, names: Map<string, string>): Pick<OrderDTO, 'bekletme'> {
  if (order.status !== 'acik') return {};
  const p = t.select().from(schema.parkedSales).where(eq(schema.parkedSales.orderId, order.id)).get();
  return p && kasadaEkAcik('magazaSatis', t) ? { bekletme: { parkedAt: p.parkedAt, parkedBy: names.get(p.parkedBy) ?? null, label: p.label } } : {};
}

export function orderToDTO(t: Tx | DB, order: OrderRow): OrderDTO {
  const items = orderItems(t, order.id);
  const pays = orderPayments(t, order.id);
  const names = userNameMap(t);
  const table = order.tableId ? t.select({ name: schema.tables.name }).from(schema.tables).where(eq(schema.tables.id, order.tableId)).get() : null;
  const customer = order.customerId ? t.select().from(schema.customers).where(eq(schema.customers.id, order.customerId)).get() : null;
  const room = t.select().from(schema.roomSessions).where(eq(schema.roomSessions.orderId, order.id)).all();
  const activeRoom = room.find((r) => r.endedAt == null) ?? null;
  return {
    id: order.id,
    dayId: order.dayId,
    no: order.no,
    type: order.type,
    status: order.status,
    tableId: order.tableId,
    tableName: table?.name ?? null,
    customer: customer
      ? { id: customer.id, name: customer.name, phone: customer.phone, balance: customer.balance, stamps: customer.stamps, creditLimit: customer.creditLimit }
      : null,
    waiterId: order.waiterId,
    waiterName: order.waiterId ? (names.get(order.waiterId) ?? null) : null,
    guests: order.guests,
    note: order.note,
    openedAt: order.openedAt,
    closedAt: order.closedAt,
    discountType: order.discountType,
    discountValue: order.discountValue,
    discountReason: order.discountReason,
    serviceRate: order.serviceRate,
    total: order.total,
    paid: order.paid,
    totals: order.totals ?? calcFor(order, items),
    billPrintedAt: order.billPrintedAt,
    billPrints: order.billPrints,
    compPerson: compPersonOf(order),
    source: order.source,
    extId: order.extId,
    extNo: order.extNo,
    extStage: order.extStage,
    extFulfillment: order.extFulfillment,
    extLabel: order.extLabel,
    extPaid: order.extPaid,
    extTotal: order.extTotal,
    scheduledFor: order.scheduledFor,
    deliveryName: order.deliveryName,
    deliveryPhone: order.deliveryPhone,
    deliveryAddress: order.deliveryAddress,
    deliveryStatus: order.deliveryStatus,
    courierId: order.courierId,
    cancelReason: order.cancelReason,
    numarator: order.numarator ?? null,
    platform: order.platform ?? null,
    platformCode: order.platformCode ?? null,
    items: items.map(itemToDTO),
    payments: pays.map((p) => paymentToDTO(p, names)),
    // Elle paylar yalnız kalan tutarla tutarlıysa kullanılır (splitState); `reset`: hesap değişti, paylar yeniden eşit
    split: order.splitPeople
      ? {
          ...splitState(order.splitPeople, pays.filter((p) => !p.refundedAt && p.shareNo != null).length, order.total - order.paid, order.splitAmounts, paraKesri()),
          reset: order.splitResetAt != null,
        }
      : null,
    room: activeRoom
      ? { id: activeRoom.id, startedAt: activeRoom.startedAt, endedAt: activeRoom.endedAt, hourlyRate: activeRoom.hourlyRate, bookingId: activeRoom.bookingId, prepaidMinutes: activeRoom.prepaidMinutes, booking: activeRoom.booking ?? null }
      : null,
    version: order.version,
    updatedAt: order.updatedAt,
    ...bekletmeAlani(t, order, names),
    ...elleAlani(t, order),
    ...fisKoduAlani(t, order),
  };
}

export function ordersToDTOs(t: Tx | DB, ids: string[]): OrderDTO[] {
  if (!ids.length) return [];
  const rows = t.select().from(schema.orders).where(inArray(schema.orders.id, ids)).all();
  return rows.map((r) => orderToDTO(t, r));
}
