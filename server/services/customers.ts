import { and, desc, eq, gt, like, or, sql } from 'drizzle-orm';
import { tl } from '@shared/money';
import type { BorcluMusterilerDTO } from '@shared/types';
import { type DB, schema, type Tx } from '../db/client';
import { type Actor, need } from '../lib/auth';
import type { Effects } from '../lib/effects';
import { bad, conflict, ileti, notFound, patchFields } from '../lib/http';
import { ulid } from '../lib/ids';
import { localStampsOn } from '../sync/laffogato-link';

/** Telefonu karşılaştırma biçimine indirger: yalnız rakamlar, başta 90/0 yok ("0532 111 22 33" -> "5321112233") */
export function normalizePhone(phone: string | null | undefined): string | null {
  if (!phone) return null;
  let d = phone.replace(/\D/g, '');
  if (d.startsWith('90') && d.length === 12) d = d.slice(2);
  if (d.startsWith('0') && d.length === 11) d = d.slice(1);
  return d.length >= 7 ? d : null;
}

/** Ad ya da telefon araması: adda geçen ya da (en az üç rakamsa) telefonda geçen. Tümü ve Borcu olanlar aynı koşulla */
function searchWhere(term: string) {
  const phone = normalizePhone(term) ?? term.replace(/\D/g, '');
  return or(like(schema.customers.name, `%${term}%`), phone.length >= 3 ? like(schema.customers.phone, `%${phone}%`) : undefined);
}

export function searchCustomers(t: Tx | DB, q: string, limit = 20) {
  const term = q.trim();
  if (!term) return t.select().from(schema.customers).orderBy(desc(schema.customers.lastVisitAt)).limit(limit).all();
  return t.select().from(schema.customers).where(searchWhere(term)).orderBy(desc(schema.customers.lastVisitAt)).limit(limit).all();
}

/** Ad sırası Türkçe alfabeyle (Ç, Ğ, İ, Ö, Ş, Ü yerinde; büyük-küçük harf önce değil): SQLite'ın lower() ve bayt sırası bunları Z'nin arkasına atar */
const adSirasi = new Intl.Collator('tr');

/**
 * Müşteriler › Borcu olanlar (GET /api/customers?borclu=1): bakiyesi sıfırdan büyük müşteriler (artı bakiye müşterinin
 * borcudur; sıfır ve eksi, yani müşterinin alacağı, girmez), en çok borçlu önce, eşit borçta ada göre (Türkçe alfabe
 * sırası). `q` Tümü'yle aynı ad ya da telefon araması. Özet bütün borçlularındır, aramadan ve satır sınırından bağımsız:
 * borçlu müşteri sayısı ve toplam açık hesap. Toplam yalnız `withTotal` ise (kör kasa: `kasa.rakam` yetkisi olmayana alan
 * hiç gitmez); satırların bakiyesi Tümü'deki gibi gider. Yalnız okur
 */
export function debtorCustomers(t: Tx | DB, q: string, limit: number, withTotal: boolean): BorcluMusterilerDTO<typeof schema.customers.$inferSelect> {
  const C = schema.customers;
  const debtor = gt(C.balance, 0);
  const term = q.trim();
  const where = term ? and(debtor, searchWhere(term)) : debtor;
  // Sınırı veritabanı bakiyeye göre keser; eşit borçlu ad sırası burada kurulur. Sınır eşit borçlu bir grubun ortasına
  // düşerse o bakiyedeki bütün satırlar okunur ki kesilen yer de Türkçe ad sırasına göre olsun
  let satirlar = t.select().from(C).where(where).orderBy(desc(C.balance), C.id).limit(limit).all();
  if (satirlar.length === limit && limit > 0) {
    const sinir = satirlar[limit - 1].balance;
    satirlar = [...satirlar.filter((m) => m.balance > sinir), ...t.select().from(C).where(and(where, eq(C.balance, sinir))).all()];
  }
  const musteriler = satirlar
    .sort((a, b) => b.balance - a.balance || adSirasi.compare(a.name, b.name) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .slice(0, limit);
  const o = t.select({ sayi: sql<number>`count(*)`, toplam: sql<number>`coalesce(sum(${C.balance}), 0)` }).from(C).where(debtor).get();
  return { musteriler, ozet: { sayi: Number(o?.sayi ?? 0), ...(withTotal ? { toplam: Number(o?.toplam ?? 0) } : {}) } };
}

export interface CustomerInput {
  name: string;
  phone?: string | null;
  email?: string | null;
  note?: string | null;
  birthday?: string | null;
  creditLimit?: number | null;
  tags?: string[];
}

export function createCustomer(t: Tx, actor: Actor, fx: Effects, input: CustomerInput) {
  // Damga kartı için müşteri eklemek sipariş alan herkese açık; açık hesap sınırı yalnız cari yetkisiyle
  if (input.creditLimit != null || !actor.user.permissions.has('siparis.al')) need(actor, 'cari.yonet');
  const name = input.name.trim();
  if (!name) throw bad(ileti('hata.musteri.adGerekli'));
  const phone = normalizePhone(input.phone);
  if (phone) {
    const dup = t.select({ id: schema.customers.id, name: schema.customers.name }).from(schema.customers).where(eq(schema.customers.phone, phone)).get();
    // Türkçesi eski iletinin aynısı; şubenin dili Türkçe değilse yanıta anahtarı ve adı yazılır (KS15)
    if (dup) throw conflict(ileti('hata.duplicate_phone', { ad: dup.name }), 'duplicate_phone');
  }
  const id = ulid();
  t.insert(schema.customers)
    .values({
      id,
      name,
      phone,
      email: input.email?.trim() || null,
      note: input.note?.trim() || null,
      birthday: input.birthday || null,
      creditLimit: input.creditLimit ?? null,
      tags: input.tags ?? [],
      createdAt: Date.now(),
    })
    .run();
  fx.emit({ topic: 'customers', kind: 'created', byUserId: actor.user.id });
  return t.select().from(schema.customers).where(eq(schema.customers.id, id)).get()!;
}

export function updateCustomer(t: Tx, actor: Actor, fx: Effects, id: string, input: Partial<CustomerInput>) {
  need(actor, 'cari.yonet');
  const c = t.select().from(schema.customers).where(eq(schema.customers.id, id)).get();
  if (!c) throw notFound('Müşteri');
  const patch: Partial<typeof schema.customers.$inferInsert> = {};
  if (input.name !== undefined) patch.name = input.name.trim() || c.name;
  if (input.phone !== undefined) {
    const phone = normalizePhone(input.phone);
    if (phone && phone !== c.phone) {
      const dup = t.select({ id: schema.customers.id }).from(schema.customers).where(eq(schema.customers.phone, phone)).get();
      if (dup) throw conflict(ileti('hata.duplicate_phone.baska'), 'duplicate_phone');
    }
    patch.phone = phone;
  }
  if (input.email !== undefined) patch.email = input.email?.trim() || null;
  if (input.note !== undefined) patch.note = input.note?.trim() || null;
  if (input.birthday !== undefined) patch.birthday = input.birthday || null;
  if (input.creditLimit !== undefined) patch.creditLimit = input.creditLimit;
  if (input.tags !== undefined) patch.tags = input.tags;
  t.update(schema.customers).set(patchFields(patch)).where(eq(schema.customers.id, id)).run();
  fx.emit({ topic: 'customers', kind: 'updated', byUserId: actor.user.id });
}

/** Damga kartı: hedefe ulaşan müşteriye bir içecek ikram edilir, damga hedef kadar düşer. */
export function redeemStamps(t: Tx, actor: Actor, fx: Effects, customerId: string, goal: number) {
  if (!localStampsOn()) throw conflict(ileti('hata.musteri.damgaKapali'), 'stamps_off');
  need(actor, 'siparis.ikram');
  const c = t.select().from(schema.customers).where(eq(schema.customers.id, customerId)).get();
  if (!c) throw notFound('Müşteri');
  if (c.stamps < goal) throw conflict(ileti('hata.musteri.damgaYetmez', { ad: c.name, damga: c.stamps, hedef: goal }));
  t.update(schema.customers).set({ stamps: sql`${schema.customers.stamps} - ${goal}` }).where(eq(schema.customers.id, customerId)).run();
  fx.audit(t, { userId: actor.user.id, action: 'customer.stamps', entity: 'customer', entityId: customerId, message: `${c.name} ${goal} damgayı hediye içecekle kullandı` });
  fx.emit({ topic: 'customers', kind: 'stamps', byUserId: actor.user.id });
}

export function customerDetail(t: Tx | DB, id: string) {
  const c = t.select().from(schema.customers).where(eq(schema.customers.id, id)).get();
  if (!c) throw notFound('Müşteri');
  const ledger = t.select().from(schema.customerLedger).where(eq(schema.customerLedger.customerId, id)).orderBy(desc(schema.customerLedger.createdAt)).limit(100).all();
  const addresses = t.select().from(schema.customerAddresses).where(eq(schema.customerAddresses.customerId, id)).all();
  const orders = t
    .select({ id: schema.orders.id, no: schema.orders.no, total: schema.orders.total, openedAt: schema.orders.openedAt, status: schema.orders.status, type: schema.orders.type })
    .from(schema.orders)
    .where(eq(schema.orders.customerId, id))
    .orderBy(desc(schema.orders.openedAt))
    .limit(30)
    .all();
  return { customer: c, ledger, addresses, orders, balanceText: tl(c.balance) };
}

export function addAddress(t: Tx, actor: Actor, customerId: string, input: { title: string; address: string; note?: string | null }) {
  need(actor, 'cari.yonet');
  if (!input.address.trim()) throw bad(ileti('hata.musteri.adresGerekli'));
  t.insert(schema.customerAddresses).values({ id: ulid(), customerId, title: input.title.trim() || 'Ev', address: input.address.trim(), note: input.note?.trim() || null }).run();
}
