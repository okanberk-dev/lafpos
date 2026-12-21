import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cevir, en, tr } from '@shared/dil';
import { CLOSED_PAGE_DEFAULT, CLOSED_PAGE_MAX, CLOSED_RANGE_MAX_DAYS, type ClosedOrderRow, type ClosedOrdersDTO } from '@shared/history';
import { aramaTutari } from '@shared/money';
import { matchesTermsOrTotal, searchTerms } from '@shared/search';
import { addDays } from '@shared/time';
import type { OrderDTO } from '@shared/types';
import { type Harness, startApp } from './harness';

/**
 * Siparişler › Kapanan'da günler arası ve tutarla arama: GET /history/orders'ın isteğe bağlı aralığı (`from`, `to`; iş günü
 * tarihleri, from ≤ to ≤ bugün, en çok 31 gün, her istekte `rapor.gor`, `date` ile birlikte 400), aralıkta satırın iş günü
 * (`day`), aramasız aralığın SQL imleciyle sayfalanması (aynı milisaniyede kapanan adisyonlar kaybolmaz) ve sayı biçimindeki
 * arama sözcüğünün satırda gösterilen toplamı kuruşu kuruşuna bulması ("450" 450 numaralı adisyonu da bulmaya devam eder).
 * Aralıksız yanıt (Tuzla ve Marina'nın bugünkü ekranı) önceki sürümün yanıtıyla bayt bayt aynı: sayı biçiminde sözcük
 * içermeyen her istek; sayı biçimindeki sözcükte eski eşleşmeler aynı sırayla durur, tutar eşleşmesi onlara eklenir.
 */

const kok = join(import.meta.dirname, '..');
const read = (f: string) => readFileSync(join(kok, f), 'utf8');

describe('tutar sözcüğü (shared/money.ts aramaTutari)', () => {
  it('virgüllü ve noktalı yazım aynı tutar; üç hane binlik, bir ya da iki hane kesir; başka biçim tutar değil', () => {
    expect(['450', '450,00', '450.00', '450,0', '450.0'].map(aramaTutari)).toEqual([45000, 45000, 45000, 45000, 45000]);
    expect(['12,5', '12.50', '0,05', '0'].map(aramaTutari)).toEqual([1250, 1250, 5, 0]);
    expect(['1.250', '1.250,00', '1,250.00', '1,250', '12.345.678,90'].map(aramaTutari)).toEqual([125000, 125000, 125000, 125000, 1234567890]);
    for (const w of ['', '12a', 'latte', '1,2345', '₺450', '450,', ',50', '-450', '45 0', '1.2.3']) expect(aramaTutari(w), w).toBeNull();
  });

  it('eşleşme: sözcük metinde ya da toplamda; bütün sözcükler aranır, metin eşleşmesi korunur', () => {
    const metin = '450 Masa 4 Latte';
    expect(matchesTermsOrTotal(metin, 12_000, searchTerms('450'))).toBe(true); // adisyon no
    expect(matchesTermsOrTotal('12 Latte', 45_000, searchTerms('450'))).toBe(true); // toplam
    expect(matchesTermsOrTotal('12 Latte', 45_000, searchTerms('450,00 latte'))).toBe(true);
    expect(matchesTermsOrTotal('12 Latte', 45_000, searchTerms('450.00 mocha'))).toBe(false);
    expect(matchesTermsOrTotal('12 Latte', 45_050, searchTerms('450'))).toBe(false); // kuruşu kuruşuna
    expect(matchesTermsOrTotal('12 Latte', 45_050, searchTerms('450,5'))).toBe(true);
    expect(matchesTermsOrTotal('her şey', 1, [])).toBe(true);
  });
});

// ─── Sunucu ──────────────────────────────────────────────────────────────────

let h: Harness;
let bugun = '';
const GUNLER: Record<string, string> = {};
let ids: Record<string, string> = {};
const product = (name: string) => h.boot.products.find((p) => p.name === name)!;
const method = (name: string) => h.boot.paymentMethods.find((m) => m.name === name)!;

/** Kapanmış satış: ödemesi alınır (kapanır); `deliveryName` verilirse gel-al */
async function kapanan(urun = 'Latte', deliveryName?: string): Promise<OrderDTO> {
  const o = await h.ok<OrderDTO>('kasa', 'POST', '/orders', deliveryName ? { type: 'gelal', deliveryName } : { type: 'tezgah' });
  const s = await h.ok<OrderDTO>('kasa', 'POST', `/orders/${o.id}/items`, { items: [{ productId: product(urun).id, ...(urun === 'Latte' ? { size: 'M' } : {}), qty: 1 }] });
  await h.ok('kasa', 'POST', `/orders/${o.id}/payments`, { methodId: method('Nakit').id, amount: s.total });
  return s;
}

beforeAll(async () => {
  h = await startApp();
  // Rapor yetkili, kasa rakamı yetkisi olmayan kişi (Garson + rapor.gor): aralığı görür
  await h.ok('patron', 'POST', '/admin/users', { name: 'Raporcu', role: 'garson', permGrant: ['rapor.gor'], pin: '5757' });
  await h.login('raporcu', '5757');
  await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
  const boot = await h.ok<{ day: { date: string } | null }>('kasa', 'GET', '/bootstrap');
  bugun = boot.day!.date;
  // Geçmiş iş günleri (kapanmış): dün, 6, 7, 29, 30 ve 31 gün önce
  const { db, schema } = await import('../server/db/client');
  const { eq } = await import('drizzle-orm');
  for (const n of [1, 6, 7, 29, 30, 31]) {
    const date = addDays(bugun, -n);
    GUNLER[n] = `gun-${n}`;
    db.insert(schema.businessDays).values({ id: `gun-${n}`, date, zNo: 900 + n, openedAt: Date.parse(`${date}T08:00:00+03:00`), closedAt: Date.parse(`${date}T23:00:00+03:00`) }).run();
  }
  // Bugün: iki latte, bir Türk kahvesi; dün: Zeynep'in gel-ali; 6, 7, 29, 30 ve 31 gün önce birer latte
  const t1 = await kapanan();
  const t2 = await kapanan();
  const t3 = await kapanan('Türk Kahvesi');
  const d1 = await kapanan('Türk Kahvesi', 'Zeynep Kaya');
  const g6 = await kapanan();
  const g7 = await kapanan();
  const g29 = await kapanan();
  const g30 = await kapanan();
  const g31 = await kapanan();
  ids = { t1: t1.id, t2: t2.id, t3: t3.id, d1: d1.id, g6: g6.id, g7: g7.id, g29: g29.id, g30: g30.id, g31: g31.id };
  const tasi = (id: string, n: number, hm: string) => {
    const at = Date.parse(`${addDays(bugun, -n)}T${hm}:00+03:00`);
    db.update(schema.orders).set({ dayId: GUNLER[n]!, closedAt: at, openedAt: at - 600_000 }).where(eq(schema.orders.id, id)).run();
  };
  tasi(d1.id, 1, '14:00');
  tasi(g6.id, 6, '10:00');
  tasi(g7.id, 7, '10:00');
  tasi(g29.id, 29, '10:00');
  tasi(g30.id, 30, '10:00');
  tasi(g31.id, 31, '10:00');
  // Tutar araması: bugünün t1'i 450 numaralı (toplamı başka), dünün adisyonu ₺450,00; 6 gün önceki sitede ödenmiş online
  // sipariş gibi (satırda sitenin tutarı ₺123,45 görünür, adisyon toplamı başka)
  db.update(schema.orders).set({ no: 450, total: 9_900 }).where(eq(schema.orders.id, t1.id)).run();
  db.update(schema.orders).set({ total: 45_000 }).where(eq(schema.orders.id, d1.id)).run();
  db.update(schema.orders).set({ extPaid: true, extTotal: 12_345, total: 45_000 }).where(eq(schema.orders.id, g6.id)).run();
  // Öbürlerinin toplamı ayrı ayrı (ürün fiyatından bağımsız: hiçbiri 450,00 ya da 123,45 değil)
  for (const [id, total] of [[t2.id, 10_000], [t3.id, 11_000], [g7.id, 12_000], [g29.id, 13_000], [g30.id, 14_000], [g31.id, 15_000]] as const) db.update(schema.orders).set({ total }).where(eq(schema.orders.id, id)).run();
}, 60_000);
afterAll(() => h?.cleanup());

const liste = (who: string, qs: string) => h.ok<ClosedOrdersDTO>(who, 'GET', `/history/orders${qs ? `?${qs}` : ''}`);
const aralik = (n: number, to = bugun) => `from=${addDays(to, -(n - 1))}&to=${to}`;

describe('aralığın sınırları ve yetkisi', () => {
  it('31 gün olur, 32 gün 400; ters aralık, gelecekteki gün, eksik uç ve gün ile birlikte 400 (sözlükte)', async () => {
    const r31 = await liste('mudur', aralik(CLOSED_RANGE_MAX_DAYS));
    expect(r31).toMatchObject({ from: addDays(bugun, -30), to: bugun });
    const ret = async (qs: string) => {
      const r = await h.call<{ error: string; code: string }>('mudur', 'GET', `/history/orders?${qs}`);
      return [r.status, r.json.code, r.json.error];
    };
    expect(await ret(aralik(32))).toEqual([400, 'closed_range_too_long', cevir('tr', 'hata.closed_range_too_long', { gun: 31 })]);
    expect(await ret(`from=${bugun}&to=${addDays(bugun, -1)}`)).toEqual([400, 'closed_range_reversed', tr['hata.closed_range_reversed']]);
    expect(await ret(`from=${bugun}&to=${addDays(bugun, 1)}`)).toEqual([400, 'closed_range_future', tr['hata.closed_range_future']]);
    expect(await ret(`from=${addDays(bugun, 1)}&to=${addDays(bugun, 2)}`)).toEqual([400, 'closed_range_future', tr['hata.closed_range_future']]);
    expect(await ret(`from=${bugun}`)).toEqual([400, 'closed_range_incomplete', tr['hata.closed_range_incomplete']]);
    expect(await ret(`to=${bugun}`)).toEqual([400, 'closed_range_incomplete', tr['hata.closed_range_incomplete']]);
    expect(await ret(`date=${bugun}&${aralik(7)}`)).toEqual([400, 'closed_range_with_date', tr['hata.closed_range_with_date']]);
    // Biçim (takvimde olmayan gün) şemada: 422
    expect((await h.call('mudur', 'GET', `/history/orders?from=2026-02-30&to=${bugun}`)).status).toBe(422);
    // İletilerin İngilizcesi
    for (const k of ['hata.closed_range_too_long', 'hata.closed_range_reversed', 'hata.closed_range_future', 'hata.closed_range_incomplete', 'hata.closed_range_with_date'] as const) expect(en[k], k).toBeTruthy();
  });

  it('aralık her istekte rapor yetkisi ister (bugünün tek günü de); personel bugünü görür', async () => {
    for (const who of ['kasa', 'garson']) {
      expect((await h.call(who, 'GET', `/history/orders?${aralik(7)}`)).status, who).toBe(403);
      expect((await h.call(who, 'GET', `/history/orders?from=${bugun}&to=${bugun}`)).status, who).toBe(403);
      expect((await h.call(who, 'GET', `/history/orders?${aralik(7)}&q=450`)).status, who).toBe(403);
      const bugunku = await liste(who, '');
      expect(bugunku.rows.map((r) => r.id).sort()).toEqual([ids.t1, ids.t2, ids.t3].sort());
    }
    // Garson rolü rapor yetkisiyle aralığı görür
    expect((await h.call('raporcu', 'GET', `/history/orders?${aralik(7)}`)).status).toBe(200);
  });
});

describe('aralığın yanıtı', () => {
  it('son 7 gün: bugünün açık günü dahil, 7 gün önce hariç; satırda iş günü, en son kapanan üstte', async () => {
    const r = await liste('mudur', aralik(7));
    expect(r).toMatchObject({ date: bugun, today: bugun, from: addDays(bugun, -6), to: bugun, count: 5, next: null });
    expect(Object.keys(r)).toEqual(['date', 'today', 'from', 'to', 'count', 'rows', 'next']);
    const gunu = Object.fromEntries(r.rows.map((x) => [x.id, x.day]));
    expect(gunu).toEqual({ [ids.t1!]: bugun, [ids.t2!]: bugun, [ids.t3!]: bugun, [ids.d1!]: addDays(bugun, -1), [ids.g6!]: addDays(bugun, -6) });
    expect(r.rows.slice(-2).map((x) => x.id)).toEqual([ids.d1, ids.g6]);
    // Sitede ödenmiş siparişte satırın toplamı sitenin tutarı (bugünkü kural)
    expect(r.rows.find((x) => x.id === ids.g6)).toMatchObject({ total: 12_345, extPaid: true });
    // Maliyet ve kâr yok
    expect(JSON.stringify(r)).not.toMatch(/"cost|"profit|"maliyet/i);
  });

  it('son 30 gün 29 gün önceyi kapsar, 30 gün önceyi değil; geçmiş aralık bugünü kapsamaz', async () => {
    const otuz = await liste('mudur', aralik(30));
    expect(otuz.rows.map((x) => x.id)).toContain(ids.g29);
    expect(otuz.rows.map((x) => x.id)).not.toContain(ids.g30);
    expect(otuz.count).toBe(8);
    const gecmis = await liste('mudur', `from=${addDays(bugun, -31)}&to=${addDays(bugun, -7)}`);
    expect(gecmis.rows.map((x) => x.id)).toEqual([ids.g7, ids.g29, ids.g30, ids.g31]);
    expect(gecmis.rows.map((x) => x.day)).toEqual([7, 29, 30, 31].map((n) => addDays(bugun, -n)));
    const bos = await liste('mudur', `from=${addDays(bugun, -5)}&to=${addDays(bugun, -2)}`);
    expect(bos).toEqual({ date: addDays(bugun, -2), today: bugun, from: addDays(bugun, -5), to: addDays(bugun, -2), count: 0, rows: [], next: null });
  });

  it('aramalı aralık: ad, ürün ve tutar bütün günlerde; sayım eşleşenlerin', async () => {
    const zeynep = await liste('mudur', `${aralik(7)}&q=zeynep`);
    expect(zeynep.rows.map((x) => [x.id, x.day])).toEqual([[ids.d1, addDays(bugun, -1)]]);
    expect(zeynep.count).toBe(1);
    const kahve = await liste('mudur', `${aralik(7)}&q=kahvesi`);
    expect(kahve.rows.map((x) => x.id)).toEqual([ids.t3, ids.d1]);
    // Virgüllü ve noktalı yazım; 450 numaralı adisyon da bulunmaya devam eder
    for (const q of ['450', '450,00', '450.00']) {
      const r = await liste('mudur', `${aralik(7)}&q=${encodeURIComponent(q)}`);
      expect(r.rows.map((x) => x.id).sort(), q).toEqual(q === '450' ? [ids.t1, ids.d1].sort() : [ids.d1]);
    }
    // Satırda gösterilen toplam: sitede ödenmiş siparişte sitenin tutarı (adisyonun kendi toplamı eşleşmez)
    expect((await liste('mudur', `${aralik(7)}&q=123,45`)).rows.map((x) => x.id)).toEqual([ids.g6]);
    // Kuruşu kuruşuna: 450,01 hiçbirini bulmaz; aralık dışındaki gün aramaya girmez
    expect((await liste('mudur', `${aralik(7)}&q=450,01`)).rows).toEqual([]);
    expect((await liste('mudur', `from=${addDays(bugun, -5)}&to=${bugun}&q=zeynep`)).rows.map((x) => x.id)).toEqual([ids.d1]);
    expect((await liste('mudur', `from=${addDays(bugun, -5)}&to=${addDays(bugun, -2)}&q=zeynep`)).rows).toEqual([]);
  });

  it('aralıkta imleçle sayfalama: aynı milisaniyede kapanan adisyonlar kaybolmaz ve yinelenmez (aramasız ve aramalı)', async () => {
    const { db, schema } = await import('../server/db/client');
    const { eq } = await import('drizzle-orm');
    // Beş adisyon (üç gün) aynı anda kapanmış gibi
    const ayni = Date.parse(`${addDays(bugun, -1)}T20:00:00+03:00`);
    for (const id of [ids.t2!, ids.t3!, ids.d1!, ids.g6!, ids.g29!]) db.update(schema.orders).set({ closedAt: ayni }).where(eq(schema.orders.id, id)).run();
    try {
      for (const q of ['', '&q=latte']) {
        const hepsi = await liste('mudur', `${aralik(30)}&limit=${CLOSED_PAGE_MAX}${q}`);
        const sayfali: ClosedOrderRow[] = [];
        let next: string | null = '';
        let tur = 0;
        while (next !== null && tur++ < 20) {
          const p: ClosedOrdersDTO = await liste('mudur', `${aralik(30)}&limit=2${q}${next ? `&before=${next}` : ''}`);
          expect(p.count, q).toBe(hepsi.count);
          sayfali.push(...p.rows);
          next = p.next;
        }
        expect(sayfali.map((x) => x.id), q).toEqual(hepsi.rows.map((x) => x.id));
        expect(new Set(sayfali.map((x) => x.id)).size, q).toBe(hepsi.count);
        expect(sayfali.map((x) => x.day), q).toEqual(hepsi.rows.map((x) => x.day));
      }
      // Sıra: zaman, aynı anda kimlik (ikisi de yeniden eskiye)
      const r = await liste('mudur', aralik(30));
      const ayniSira = r.rows.filter((x) => x.closedAt === ayni).map((x) => x.id);
      expect(ayniSira).toEqual([...ayniSira].sort().reverse());
      expect(ayniSira.length).toBe(5);
    } finally {
      // Önceki kapanış anları geri (sonraki testlerin sırası)
      const geri = (id: string, n: number, hm: string) => db.update(schema.orders).set({ closedAt: Date.parse(`${addDays(bugun, -n)}T${hm}:00+03:00`) }).where(eq(schema.orders.id, id)).run();
      geri(ids.d1!, 1, '14:00');
      geri(ids.g6!, 6, '10:00');
      geri(ids.g29!, 29, '10:00');
      const simdi = Date.now();
      db.update(schema.orders).set({ closedAt: simdi - 2000 }).where(eq(schema.orders.id, ids.t2!)).run();
      db.update(schema.orders).set({ closedAt: simdi - 1000 }).where(eq(schema.orders.id, ids.t3!)).run();
    }
  });

  it('kör kasa: ödeme türü yok (bugün, tutar aramasında da); aralığa giremez. Rapor yetkilisi aralıkta türleri görür', async () => {
    const kor = await liste('kasa', 'q=450');
    expect(kor.rows.map((x) => x.id)).toEqual([ids.t1]);
    expect(kor.rows.every((x) => x.methods.length === 0)).toBe(true);
    expect((await liste('kasa', '')).rows.every((x) => x.methods.length === 0)).toBe(true);
    expect((await h.call('kasa', 'GET', `/history/orders?${aralik(7)}&q=450`)).status).toBe(403);
    // rapor.gor kasa rakamını da görür (seesCashNumbers): önceki günün tek gün listesiyle aynı kural
    const rapor = await liste('raporcu', aralik(7));
    expect(rapor.rows.find((x) => x.id === ids.d1)!.methods).toEqual(['Nakit']);
    expect((await liste('raporcu', `date=${addDays(bugun, -1)}`)).rows[0]!.methods).toEqual(['Nakit']);
  });
});

// ─── Aralıksız yanıt eskisiyle bayt bayt aynı ───────────────────────────────

/**
 * Önceki sürümün closedOrders'ı, harfi harfine (origin/denetim-kaydi-tarih, server/services/history.ts): aralıksız her
 * istek yeni uçta bununla bayt bayt aynı olmalı (sayı biçimindeki sözcük dışında; o eski eşleşmelere tutar ekler)
 */
async function eskiKapananlar(user: import('../server/lib/auth').AuthUser, opts: { date?: string | null; q?: string | null; limit?: number; before?: string | null } = {}): Promise<ClosedOrdersDTO> {
  const { db: t, schema } = await import('../server/db/client');
  const { and, count, desc, eq, inArray, isNotNull, lt, or, sql } = await import('drizzle-orm');
  const { ORDER_TYPE_LABEL } = await import('@shared/labels');
  const { matchesTerms } = await import('@shared/search');
  const { requirePermission, seesCashNumbers } = await import('../server/lib/auth');
  const { requireClosedOrders, todayDays } = await import('../server/services/history');
  const { orderLabel } = await import('../server/services/floor');
  const { orders, orderItems } = schema;
  function closedDays(date?: string | null): { ids: string[]; date: string; today: string } {
    const now = todayDays(t);
    const wanted = date ?? now.today;
    if (wanted !== now.today) requirePermission(user, 'rapor.gor');
    return { ids: wanted === now.today ? now.ids : todayDays(t, wanted).ids, date: wanted, today: now.today };
  }
  const closedAtOf = sql<number>`coalesce(${orders.closedAt}, ${orders.updatedAt})`;
  const closedCols = {
    id: orders.id,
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
  function parseCursor(before?: string | null): { at: number; id: string } | null {
    const m = /^(\d{1,16})_([A-Za-z0-9]{1,40})$/.exec(before ?? '');
    return m ? { at: Number(m[1]), id: m[2]! } : null;
  }
  requireClosedOrders(user);
  const days = closedDays(opts.date);
  const limit = Math.min(Math.max(1, opts.limit ?? CLOSED_PAGE_DEFAULT), CLOSED_PAGE_MAX);
  const empty: ClosedOrdersDTO = { date: days.date, today: days.today, count: 0, rows: [], next: null };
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
    const all = from().where(inDay).orderBy(desc(closedAtOf), desc(orders.id)).all();
    const itemNames = new Map<string, string>();
    for (const r of t
      .select({ orderId: orderItems.orderId, name: orderItems.name })
      .from(orderItems)
      .innerJoin(orders, eq(orders.id, orderItems.orderId))
      .where(and(inDay, eq(orderItems.voided, false)))
      .all()) {
      itemNames.set(r.orderId, `${itemNames.get(r.orderId) ?? ''} ${r.name}`);
    }
    const hits = all.filter((r) =>
      matchesTerms(
        `${r.source === 'laffogato' ? (r.extNo ?? r.no) : r.no} ${r.no} ${orderLabel(r, r.tableName)} ${ORDER_TYPE_LABEL[r.type] ?? ''} ${r.source === 'laffogato' ? 'online' : ''} ${r.deliveryName ?? ''} ${r.customerName ?? ''} ${r.customerPhone ?? ''} ${itemNames.get(r.id) ?? ''}`,
        terms,
      ),
    );
    total = hits.length;
    page = (cursor ? hits.filter((r) => r.at < cursor.at || (r.at === cursor.at && r.id < cursor.id)) : hits).slice(0, limit + 1);
  }
  const more = page.length > limit;
  const shown = more ? page.slice(0, limit) : page;
  if (!shown.length) return { ...empty, count: total };

  const idler = shown.map((r) => r.id);
  const items = t
    .select({ orderId: orderItems.orderId, name: orderItems.name, qty: orderItems.qty, voided: orderItems.voided, complimentary: orderItems.complimentary })
    .from(orderItems)
    .where(inArray(orderItems.orderId, idler))
    .orderBy(orderItems.createdAt, orderItems.id)
    .all();
  const pays = seesCashNumbers(user)
    ? t.select({ orderId: schema.payments.orderId, methodName: schema.payments.methodName, refundedAt: schema.payments.refundedAt }).from(schema.payments).where(inArray(schema.payments.orderId, idler)).orderBy(schema.payments.createdAt).all()
    : [];
  const receipts = t
    .select({ orderId: schema.fiscalReceipts.orderId, receiptNo: schema.fiscalReceipts.receiptNo })
    .from(schema.fiscalReceipts)
    .where(and(inArray(schema.fiscalReceipts.orderId, idler), eq(schema.fiscalReceipts.status, 'tamamlandi'), isNotNull(schema.fiscalReceipts.receiptNo)))
    .orderBy(schema.fiscalReceipts.createdAt)
    .all();

  const rows = shown.map((r): ClosedOrderRow => {
    const mine = items.filter((i) => i.orderId === r.id);
    const live = mine.filter((i) => !i.voided);
    const byName = new Map<string, number>();
    for (const i of live) byName.set(i.name, (byName.get(i.name) ?? 0) + i.qty);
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
      total: r.extPaid ? (r.extTotal ?? 0) : r.total,
      extPaid: r.extPaid,
      itemCount: live.reduce((a, i) => a + i.qty, 0),
      summary: parts.slice(0, 3).join(', '),
      more: Math.max(0, parts.length - 3),
      voided: mine.filter((i) => i.voided).reduce((a, i) => a + i.qty, 0),
      comped: live.filter((i) => i.complimentary).reduce((a, i) => a + i.qty, 0),
      methods: [...new Set(pays.filter((p) => p.orderId === r.id && !p.refundedAt).map((p) => p.methodName))],
      receiptNo: receipts.filter((x) => x.orderId === r.id).at(-1)?.receiptNo ?? null,
    };
  });
  const last = shown.at(-1)!;
  return { date: days.date, today: days.today, count: total, rows, next: more ? `${last.at}_${last.id}` : null };
}

describe('aralıksız yanıt değişmedi', () => {
  async function kisi(ad: string) {
    const { db, schema } = await import('../server/db/client');
    const { eq } = await import('drizzle-orm');
    const { toAuthUser } = await import('../server/lib/auth');
    return toAuthUser(db.select().from(schema.users).where(eq(schema.users.name, ad)).get()!);
  }
  /** Yeni ucun ham gövdesi */
  const ham = async (who: string, qs: string) => {
    const r = await h.call<ClosedOrdersDTO>(who, 'GET', `/history/orders${qs ? `?${qs}` : ''}`);
    expect(r.status, qs).toBe(200);
    return JSON.stringify(r.json);
  };

  it('parametresiz, sayfalı, imleçli, günlü ve metinle aramalı istekler önceki sürümün yanıtıyla bayt bayt aynı (kör kasada ve müdürde)', async () => {
    const dun = addDays(bugun, -1);
    for (const [who, ad] of [
      ['kasa', 'Kasa'],
      ['garson', 'Garson'],
      ['mudur', 'Müdür'],
    ] as const) {
      const user = await kisi(ad);
      const p1 = await eskiKapananlar(user, { limit: 2 });
      expect(p1.next).toBeTruthy();
      const istekler: [string, Parameters<typeof eskiKapananlar>[1]][] = [
        ['', {}],
        ['limit=2', { limit: 2 }],
        [`limit=2&before=${p1.next}`, { limit: 2, before: p1.next }],
        ['q=latte', { q: 'latte' }],
        ['q=t%C3%BCrk', { q: 'türk' }],
        ['q=yokboyle', { q: 'yokboyle' }],
        ['q=latte&limit=1', { q: 'latte', limit: 1 }],
        [`date=${bugun}`, { date: bugun }],
      ];
      if (who === 'mudur') istekler.push([`date=${dun}`, { date: dun }], [`date=${dun}&q=zeynep`, { date: dun, q: 'zeynep' }], [`date=${addDays(bugun, -3)}`, { date: addDays(bugun, -3) }]);
      for (const [qs, opts] of istekler) {
        const eski = await eskiKapananlar(user, opts);
        expect(await ham(who, qs), `${who} ${qs}`).toBe(JSON.stringify(eski));
        // Aralığın alanları yok
        expect(JSON.stringify(eski)).not.toMatch(/"from"|"to"|"day"/);
      }
    }
  });

  it('sayı biçimindeki sözcük: eski eşleşmeler aynı sırayla durur, tutar eşleşmesi eklenir; alanlar aynı', async () => {
    const user = await kisi('Müdür');
    const dun = addDays(bugun, -1);
    for (const [qs, opts] of [
      ['q=450', { q: '450' }],
      [`date=${dun}&q=450`, { date: dun, q: '450' }],
      [`date=${dun}&q=45000`, { date: dun, q: '45000' }],
    ] as const) {
      const eski = await eskiKapananlar(user, opts);
      const yeni = JSON.parse(await ham('mudur', qs)) as ClosedOrdersDTO;
      const eskiIdler = eski.rows.map((r) => r.id);
      expect(yeni.rows.map((r) => r.id).filter((id) => eskiIdler.includes(id)), qs).toEqual(eskiIdler);
      for (const r of eski.rows) expect(yeni.rows.find((x) => x.id === r.id), qs).toEqual(r);
      expect(Object.keys(yeni)).toEqual(['date', 'today', 'count', 'rows', 'next']);
    }
    // Bugün: 450 numaralı adisyon eskisi gibi; dün: tutarı ₺450,00 olan yalnız yenide
    expect((await eskiKapananlar(user, { q: '450' })).rows.map((r) => r.id)).toEqual([ids.t1]);
    expect((await eskiKapananlar(user, { date: dun, q: '450' })).rows).toEqual([]);
    expect((await liste('mudur', `date=${dun}&q=450`)).rows.map((r) => r.id)).toEqual([ids.d1]);
    expect((await liste('mudur', `date=${dun}&q=450,00`)).rows.map((r) => r.id)).toEqual([ids.d1]);
  });
});

// ─── Ekran ───────────────────────────────────────────────────────────────────

describe('ekran ve belgeler', () => {
  const ekran = read('src/pages/orders/ClosedOrders.tsx');
  it('dönem seçimi yalnız rapor yetkisiyle; aralık son 7 ve 30 gün (bugün dahil), "Gün seç" tek günün tarihi', () => {
    expect(ekran).toContain("const DONEMLER: Donem[] = ['bugun', 'son7', 'son30', 'gun'];");
    expect(ekran).toContain('const ARALIK_GUN = { son7: 7, son30: 30 } as const;');
    expect(ekran).toContain("reports && donem !== 'bugun' && donem !== 'gun' ? { from: addDays(bugun, -(ARALIK_GUN[donem] - 1)), to: bugun } : null");
    expect(ekran).toContain("const gun = reports && donem === 'gun' ? date : '';");
    // Aralığın uzunluğu sunucunun sınırını aşmaz
    expect(Math.max(7, 30)).toBeLessThanOrEqual(CLOSED_RANGE_MAX_DAYS);
    // Kartta gün yalnız aralığın satırında (`day`); bugünün listesinde uzun basışla iptal yalnız bugünün görünümünde
    expect(ekran).toContain('gun={r.day ? gunAdi(r.day) : null}');
    expect(ekran).toContain("isToday && r.source === 'pos' && !r.extPaid");
    expect(ekran).toContain('const isToday = !aralik && (!gun || gun === today);');
  });

  it('metinler sözlükte iki dilde; Türkçesi sade', () => {
    const k = ['siparisler.kapanan.donem', 'siparisler.kapanan.sonGun', 'siparisler.kapanan.gunSec', 'siparisler.kapanan.dun', 'siparisler.kapanan.donemBos', 'siparisler.kapanan.aramaBosMetinDonem'] as const;
    expect(k.map((x) => tr[x])).toEqual(['Dönem', 'Son {sayi} gün', 'Gün seç', 'Dün', 'Bu dönemde kapanan adisyon yok', '“{ara}” bu dönemin kapananlarında yok. Adisyon no, masa, müşteri, ürün adı ya da tutarla arayın']);
    for (const x of k) expect(en[x], x).toBeTruthy();
    expect(cevir('en', 'siparisler.kapanan.sonGun', { sayi: 30 })).toBe('Last 30 days');
  });

  it('e2e taramasında dönem seçimi; belgede uç ve kural', () => {
    const e2e = read('e2e/run.mjs');
    expect(e2e).toContain("state('/siparisler', 'kapanan-son-30-gun'");
    expect(e2e).toContain("state('/siparisler', 'kapanan-gun-sec'");
    const plan = read('docs/02-PLAN.md');
    expect(plan).toContain('Kapanan adisyonlarda günler arası ve tutarla arama');
  });
});
