import { eq } from 'drizzle-orm';
import { ORDER_TYPE_LABEL } from '@shared/labels';
import { PLATFORM_LABEL } from '@shared/platforms';
import { numaratorLabel } from '@shared/service-mode';
import { type DB, schema, type Tx } from '../db/client';

type OrderRow = typeof schema.orders.$inferSelect;

/**
 * Listede adisyonun adı: masa, yoksa masa no / numaratör, yoksa tür (platformda platform) ve ad. Gün sonunun açık adisyonları
 * ve cihazda sonucu beklenen hesaplar aynı adı gösterir
 */
export function labelOf(t: Tx | DB, o: OrderRow): string {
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
