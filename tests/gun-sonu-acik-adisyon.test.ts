import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { BulkCloseResultDTO, OpenChecksDTO, OrderDTO, ZSummary } from '@shared/types';
import { type Harness, PINS, startApp } from './harness';

/**
 * Gün sonunda açık adisyonlar (sahibin isteği, 29 Kasım 2026: "açık adisyon var" diyen gün sonu, onayla hepsini
 * kapatabilsin). Gün sonu penceresi açık adisyonları listeler (`GET /cash/open-orders`) ve "Hepsini kapat" ile
 * topluca kapatır (`POST /cash/open-orders/close`). Toplu kapatma ikinci bir yol değildir: her adisyon kendi
 * işleminde var olan servisle (iptal ya da ödenmez) kapanır, denetime tek tek yazılır; yetkisi olmayan PIN ister.
 * Kör kasada (`kasa.rakam` yok) listede ve yanıtta tutar yok. Online ödenmiş, yazarkasada fişi kesilmiş ya da
 * bekleyen, ödemesi kısmen alınmış ve başka cihazda açık olabilecek adisyon toplu kapatmaya girmez.
 */
/**
 * Ret metninde tutar (kör kasa): var olan servislerin tutarlı reddi ("Ödenecek ₺… kaldı") bu nedenle istenince üretilir;
 * öteki çağrılar olduğu gibi gerçek servise gider
 */
const AMOUNT_REJECT = 'Tutarlı ret denemesi';
vi.mock('../server/services/orders', async (importOriginal) => {
  const mod = await importOriginal<typeof import('../server/services/orders')>();
  const { HttpError } = await import('../server/lib/http');
  return {
    ...mod,
    compOrder: (...args: Parameters<typeof mod.compOrder>) => {
      if (args[4].reason === AMOUNT_REJECT) throw new HttpError(409, 'Ödenecek ₺12,50 kaldı', 'due');
      return mod.compOrder(...args);
    },
  };
});

let h: Harness;
beforeAll(async () => {
  h = await startApp();
  const { updateSettings } = await import('../server/lib/settings');
  updateSettings({ demoMode: false });
  updateSettings({ okcProvider: 'kapali' });
});
afterAll(() => h.cleanup());

type Audit = { action: string; orderId: string | null; userId: string | null; approverId: string | null; message: string; severity: string };
const list = (who: string) => h.ok<OpenChecksDTO>(who, 'GET', '/cash/open-orders');
const audits = async (action: string) => (await h.ok<Audit[]>('patron', 'GET', '/admin/audit?limit=500')).filter((a) => a.action === action);
const order = (id: string) => h.ok<OrderDTO>('mudur', 'GET', `/orders/${id}`);
const userId = (role: string) => h.boot.users.find((u) => u.role === role)!.id;
const latte = () => h.boot.products.find((p) => p.name === 'Latte')!.id;

/**
 * Adisyonu "başka kişinin az önce dokunduğu" süreden ve kalemin yanlış giriş penceresinden (onaysız iptal, 2 dk) çıkarır:
 * açılış ve kalemler 5 dakika geriye (sıra korunur). Gün sonundaki adisyonlar böyledir
 */
async function age(id: string) {
  const { db, schema } = await import('../server/db/client');
  const { eq, sql } = await import('drizzle-orm');
  const back = 5 * 60_000;
  db.update(schema.orders).set({ openedAt: sql`${schema.orders.openedAt} - ${back}` }).where(eq(schema.orders.id, id)).run();
  db.update(schema.orderItems)
    .set({ createdAt: sql`${schema.orderItems.createdAt} - ${back}`, sentAt: sql`${schema.orderItems.sentAt} - ${back}` })
    .where(eq(schema.orderItems.orderId, id))
    .run();
}

/**
 * Adisyon açar (`items` varsa iki kalem). Başka kişinin az önce açtığı ya da ürün eklediği adisyon "başka cihazda açık
 * olabilir" diye toplu kapatmaya girmez; testler bunu ayrıca dener, ötekilerde açılış ve kalemler beş dakika geriye
 * alınır (`fresh` değilse)
 */
async function open(who: string, items = 0, type: 'tezgah' | 'masa' = 'tezgah', tableIdx = 0, fresh = false): Promise<OrderDTO> {
  const table = h.boot.tables.filter((t) => t.kind === 'masa')[tableIdx];
  let o = await h.ok<OrderDTO>(who, 'POST', '/orders', type === 'masa' ? { type, tableId: table.id, newCheck: true } : { type });
  if (items) o = await h.ok<OrderDTO>(who, 'POST', `/orders/${o.id}/items`, { items: [{ productId: latte(), size: 'M', qty: items }, { productId: latte(), size: 'L', qty: 1 }] });
  if (!fresh) await age(o.id);
  return o;
}

/** Listenin gördüğü sürümle toplu kapatma gövdesi */
async function bulk(who: string, ids: string[], extra: Record<string, unknown> = {}) {
  const seen = (await list('mudur')).orders.filter((o) => ids.includes(o.id));
  return h.call<BulkCloseResultDTO & { code?: string }>(who, 'POST', '/cash/open-orders/close', { mode: 'iptal', reason: 'Deneme adisyonu', orders: seen.map((o) => ({ id: o.id, updatedAt: o.updatedAt })), ...extra });
}

/** Yanıtta (iç içe) tutar taşıyan alan: kör kasaya hiç gitmemeli */
const MONEY = new Set(['total', 'paid', 'amount', 'totals', 'expectedCash', 'summary']);
function moneyIn(v: unknown, out: string[] = []): string[] {
  if (Array.isArray(v)) for (const x of v) moneyIn(x, out);
  else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) (MONEY.has(k) ? out.push(k) : moneyIn(x, out));
  else if (typeof v === 'string' && /₺/.test(v)) out.push(v);
  return out;
}


let dayId = '';
const ids: Record<string, string> = {};

describe('Gün sonunda açık adisyonlar: liste', () => {
  it('boş, ürünlü, kısmi ödemeli ve başka kişinin az önce açtığı listelenir; kör kasada tutar yok, rakam görende var', async () => {
    dayId = (await h.ok<{ id: string }>('mudur', 'POST', '/cash/day/open', { openingCash: 50000 })).id;
    ids.empty = (await open('kasa')).id;
    ids.items = (await open('kasa', 2)).id;
    const part = await open('kasa', 1, 'masa', 0);
    ids.part = part.id;
    const cash = h.boot.paymentMethods.find((m) => m.name === 'Nakit')!;
    await h.ok('kasa', 'POST', `/orders/${part.id}/payments`, { methodId: cash.id, amount: 1000, given: 1000 });
    ids.waiter = (await open('garson', 1, 'masa', 1, true)).id;

    const blind = await list('kasa');
    expect(blind.blind).toBe(true);
    expect(moneyIn(blind)).toEqual([]);
    const byId = new Map(blind.orders.map((o) => [o.id, o]));
    expect(blind.orders.map((o) => o.id)).toEqual([ids.empty, ids.items, ids.part, ids.waiter]);
    expect(byId.get(ids.empty)).toMatchObject({ empty: true, items: 0, manual: null, label: 'Tezgâh' });
    expect(byId.get(ids.items)).toMatchObject({ empty: false, items: 2, manual: null });
    expect(byId.get(ids.part)!.manual?.code).toBe('paid');
    expect(byId.get(ids.part)!.label).toBe(h.boot.tables.filter((t) => t.kind === 'masa')[0].name);
    // Garsonun az önce açıp ürün eklediği masa: telefonunda gönderilmemiş ürün olabilir
    expect(byId.get(ids.waiter)!.manual).toMatchObject({ code: 'editing' });
    expect(byId.get(ids.waiter)!.manual!.reason).toMatch(/^Garson az önce ürün ekledi; başka bir cihazda açık olabilir$/);
    expect(byId.get(ids.waiter)!.waiterName).toBe('Garson');

    const seen = await list('mudur');
    expect(seen.blind).toBe(false);
    const items = seen.orders.find((o) => o.id === ids.items)!;
    expect(items.total).toBe((await order(ids.items)).total);
    expect(items.total).toBeGreaterThan(0);
    expect(seen.orders.find((o) => o.id === ids.part)).toMatchObject({ paid: 1000 });
  });

  it('gün sonu yetkisi olmayan (garson) listeyi göremez ve kapatamaz: 403', async () => {
    expect((await h.call('garson', 'GET', '/cash/open-orders')).status).toBe(403);
    const r = await h.call('garson', 'POST', '/cash/open-orders/close', { mode: 'iptal', reason: 'x', orders: [{ id: ids.empty, updatedAt: 0 }] });
    expect(r.status).toBe(403);
    expect((await order(ids.empty)).status).toBe('acik');
  });

  it('gün sonu açık adisyon varken yine reddedilir (409 open_orders); boşlar kendiliğinden kapanmaz', async () => {
    const r = await h.call<{ code: string }>('mudur', 'POST', '/cash/day/close', { countedCash: null });
    expect(r.status).toBe(409);
    expect(r.json.code).toBe('open_orders');
    expect((await order(ids.empty)).status).toBe('acik');
  });
});

describe('Gün sonunda açık adisyonlar: Hepsini kapat', () => {
  it('kör kasiyerin iptal yetkisi yok: PIN sorulur (403 approval_required) ve hiçbir adisyona dokunulmaz', async () => {
    const r = await bulk('kasa', [ids.empty, ids.items]);
    expect(r.status).toBe(403);
    expect(r.json.code).toBe('approval_required');
    expect((await order(ids.empty)).status).toBe('acik');
    expect((await order(ids.items)).status).toBe('acik');
  });

  it('neden yazılmadan ürünlü adisyon iptal edilmez (400), boş olan da kapanmaz', async () => {
    const r = await bulk('kasa', [ids.empty, ids.items], { reason: '  ', approverPin: PINS.mudur });
    expect(r.status).toBe(400);
    expect(r.json.code).toBe('reason_required');
    expect((await order(ids.empty)).status).toBe('acik');
  });

  it('müdürün PIN onayıyla: boş silinir, ürünlü iptal edilir, her biri denetimde ayrı; kısmi ödemeli ve başka cihazdaki atlanır', async () => {
    const cancels = (await audits('order.cancel')).length;
    const r = await bulk('kasa', [ids.empty, ids.items, ids.part, ids.waiter], { approverPin: PINS.mudur });
    expect(r.status).toBe(200);
    expect(r.json.closed.map((c) => [c.id, c.how])).toEqual([
      [ids.empty, 'silindi'],
      [ids.items, 'iptal'],
    ]);
    expect(r.json.skipped.map((s) => [s.id, s.code])).toEqual([
      [ids.part, 'paid'],
      [ids.waiter, 'editing'],
    ]);
    // Kör kasiyerin yanıtında tutar yok (atlanma nedenleri dahil)
    expect(moneyIn(r.json)).toEqual([]);

    expect((await order(ids.empty)).status).toBe('iptal');
    const cancelled = await order(ids.items);
    expect(cancelled.status).toBe('iptal');
    expect(cancelled.items.every((i) => i.voided && i.voidReason === 'Deneme adisyonu')).toBe(true);
    expect((await order(ids.part)).status).toBe('acik');
    expect((await order(ids.waiter)).status).toBe('acik');

    // Denetim: adisyon başına bir kayıt, var olan iptalin iletisiyle; ürünlüde onaylayan müdür
    const rows = (await audits('order.cancel')).slice(0, (await audits('order.cancel')).length - cancels);
    expect(rows).toHaveLength(2);
    const empty = rows.find((a) => a.orderId === ids.empty)!;
    const items = rows.find((a) => a.orderId === ids.items)!;
    expect(empty).toMatchObject({ severity: 'info', approverId: null, userId: userId('kasiyer') });
    expect(empty.message).toMatch(/boş adisyon kapatıldı$/);
    expect(items).toMatchObject({ approverId: userId('mudur'), userId: userId('kasiyer') });
    expect(items.message).toMatch(/adisyonu iptal etti \(₺.*, Deneme adisyonu\)$/);
  });

  it('listeye baktıktan sonra değişen adisyon kapanmaz, öbürleri kapanır ve kapalı kalır', async () => {
    const a = await open('mudur', 1);
    const b = await open('mudur', 1);
    const seen = (await list('mudur')).orders.filter((o) => o.id === a.id || o.id === b.id);
    // Başka bir cihaz bu arada a'ya ürün ekledi
    await h.ok('mudur', 'POST', `/orders/${a.id}/items`, { items: [{ productId: latte(), size: 'M', qty: 1 }] });
    const r = await h.ok<BulkCloseResultDTO>('mudur', 'POST', '/cash/open-orders/close', {
      mode: 'iptal',
      reason: 'Deneme adisyonu',
      orders: seen.map((o) => ({ id: o.id, updatedAt: o.updatedAt })),
    });
    expect(r.closed.map((c) => c.id)).toEqual([b.id]);
    expect(r.skipped).toEqual([expect.objectContaining({ id: a.id, code: 'changed' })]);
    expect((await order(a.id)).status).toBe('acik');
    expect((await order(b.id)).status).toBe('iptal');
    // Yeniden listelenip kapatılır
    const again = await bulk('mudur', [a.id]);
    expect(again.json.closed.map((c) => c.id)).toEqual([a.id]);
  });

  it('bu arada başka yerde kapanan adisyon atlanmaz, "kapanmış" sayılır', async () => {
    const a = await open('mudur');
    const seen = (await list('mudur')).orders.find((o) => o.id === a.id)!;
    await h.ok('mudur', 'POST', `/orders/${a.id}/cancel`, { reason: '' });
    const r = await h.ok<BulkCloseResultDTO>('mudur', 'POST', '/cash/open-orders/close', { mode: 'iptal', reason: '', orders: [{ id: a.id, updatedAt: seen.updatedAt }] });
    expect(r).toEqual({ closed: [], skipped: [], alreadyClosed: 1 });
  });

  it('ödenmez: kayıtlı kişi ister; kapanan adisyon ödenmez olur, denetimde order.odenmez; kasiyer yetkisiz kalmaz, PIN ister', async () => {
    const a = await open('mudur', 1);
    const noPerson = await bulk('mudur', [a.id], { mode: 'odenmez', reason: 'Patron hesabı' });
    expect(noPerson.status).toBe(400);
    expect(noPerson.json.code).toBe('person_required');
    const person = { kind: 'user', id: userId('patron') };
    const pin = await bulk('kasa', [a.id], { mode: 'odenmez', reason: 'Patron hesabı', person });
    expect(pin.status).toBe(403);
    expect(pin.json.code).toBe('approval_required');
    const before = (await audits('order.odenmez')).length;
    const r = await bulk('mudur', [a.id], { mode: 'odenmez', reason: 'Patron hesabı', person });
    expect(r.status).toBe(200);
    expect(r.json.closed).toEqual([expect.objectContaining({ id: a.id, how: 'odenmez' })]);
    const closed = await order(a.id);
    expect(closed.status).toBe('kapali');
    expect(closed.total).toBe(0);
    expect(closed.items.every((i) => i.complimentary && i.compKind === 'odenmez')).toBe(true);
    expect(closed.compPerson).toMatchObject({ kind: 'user', id: userId('patron') });
    expect((await audits('order.odenmez')).length).toBe(before + 1);
  });

  it('hepsi kapanınca gün kapanır; Z iptal edilenleri ve ödenmezi gösterir', async () => {
    // Kısmi ödemeli: kalanı alınır; garsonun masası süre geçince toplu kapatmaya girer
    const part = await order(ids.part);
    const cash = h.boot.paymentMethods.find((m) => m.name === 'Nakit')!;
    await h.ok('mudur', 'POST', `/orders/${part.id}/payments`, { methodId: cash.id, amount: part.total - part.paid, given: part.total - part.paid });
    await age(ids.waiter);
    expect((await list('kasa')).orders.find((o) => o.id === ids.waiter)!.manual).toBeNull();
    const r = await bulk('mudur', [ids.waiter]);
    expect(r.json.closed.map((c) => [c.id, c.how])).toEqual([[ids.waiter, 'iptal']]);
    expect((await list('mudur')).orders).toEqual([]);

    const closed = await h.ok<{ day: { id: string } }>('mudur', 'POST', '/cash/day/close', { countedCash: null });
    expect(closed.day.id).toBe(dayId);
    // Gün kapalıyken toplu kapatma ucu çalışmaz
    const late = await h.call<{ code: string }>('mudur', 'POST', '/cash/open-orders/close', { mode: 'iptal', reason: 'x', orders: [{ id: ids.waiter, updatedAt: 0 }] });
    expect(late.status).toBe(409);
    expect(late.json.code).toBe('day_closed');
    const z = await h.ok<{ summary: ZSummary }>('mudur', 'GET', `/cash/days/${dayId}`);
    expect(z.summary.voided).toBeGreaterThan(0);
    expect(z.summary.odenmez).toBeGreaterThan(0);
    expect(z.summary.openOrdersAtClose).toBe(0);
  });
});

describe('Gün sonunda açık adisyonlar: toplu kapatmaya girmeyenler', () => {
  it('mali fişi kesilmiş, sepeti yazarkasada bekleyen, sitede ödenmiş ve platform siparişi elle kapatılır', async () => {
    await h.ok('mudur', 'POST', `/cash/days/${dayId}/reopen`, { reason: 'Test: kapanıştan sonra' });
    const { db, schema } = await import('../server/db/client');
    const { eq, inArray } = await import('drizzle-orm');
    const receipt = async (status: 'tamamlandi' | 'gonderildi') => {
      const o = await open('mudur', 1);
      const now = Date.now();
      db.insert(schema.fiscalReceipts)
        .values({ id: `fis-${o.id}`, orderId: o.id, provider: 'simulator', mode: 'anlik', status, amount: o.total, items: [], basket: {}, createdAt: now, updatedAt: now })
        .run();
      return o.id;
    };
    const cut = await receipt('tamamlandi');
    const pending = await receipt('gonderildi');
    const online = (await open('mudur', 1)).id;
    db.update(schema.orders).set({ extPaid: true }).where(eq(schema.orders.id, online)).run();
    const platform = (await open('mudur', 1)).id;
    db.update(schema.orders).set({ platform: 'getir' }).where(eq(schema.orders.id, platform)).run();

    const rows = new Map((await list('mudur')).orders.map((o) => [o.id, o]));
    expect(rows.get(cut)!.manual).toMatchObject({ code: 'okc', reason: expect.stringMatching(/mali fişi kesildi/) });
    expect(rows.get(pending)!.manual).toMatchObject({ code: 'okc', reason: expect.stringMatching(/yazarkasada bekliyor/) });
    expect(rows.get(online)!.manual).toMatchObject({ code: 'online' });
    expect(rows.get(platform)!.manual).toMatchObject({ code: 'platform' });

    const r = await bulk('mudur', [cut, pending, online, platform]);
    expect(r.status).toBe(200);
    expect(r.json.closed).toEqual([]);
    expect(r.json.skipped.map((s) => s.code).sort()).toEqual(['okc', 'okc', 'online', 'platform']);
    for (const id of [cut, pending, online, platform]) expect((await order(id)).status).toBe('acik');
    // Sonraki testler bu adisyonları görmesin
    db.update(schema.orders).set({ status: 'iptal', closedAt: Date.now() }).where(inArray(schema.orders.id, [cut, pending, online, platform])).run();
  });

  it('yazarkasada hata: belgeli olan (fiş kesildi) elle kalır, belgesiz olan (sepet cihaza ulaşmadı, fiş yok) toplu kapanır', async () => {
    const { db, schema } = await import('../server/db/client');
    const { inArray } = await import('drizzle-orm');
    const failed = async (doc: boolean) => {
      const o = await open('mudur', 1);
      const now = Date.now();
      db.insert(schema.fiscalReceipts)
        .values({
          id: `fis-${o.id}`,
          orderId: o.id,
          provider: 'simulator',
          mode: 'anlik',
          status: 'hata',
          amount: o.total,
          items: [],
          basket: {},
          ...(doc ? { result: { status: 'paid' }, receiptNo: 41, zNo: 7, error: 'Ödeme alındı ama AsilPOS\'a işlenemedi' } : { error: 'Sepet cihaza ulaşmadı' }),
          createdAt: now,
          updatedAt: now,
        })
        .run();
      return o.id;
    };
    const withDoc = await failed(true);
    const noDoc = await failed(false);
    const rows = new Map((await list('mudur')).orders.map((o) => [o.id, o]));
    expect(rows.get(withDoc)!.manual).toMatchObject({ code: 'okc', reason: expect.stringMatching(/mali fişi kesildi/) });
    expect(rows.get(noDoc)!.manual).toBeNull();
    const r = await bulk('mudur', [withDoc, noDoc]);
    expect(r.json.closed.map((c) => [c.id, c.how])).toEqual([[noDoc, 'iptal']]);
    expect(r.json.skipped).toEqual([expect.objectContaining({ id: withDoc, code: 'okc' })]);
    expect((await order(withDoc)).status).toBe('acik');
    db.update(schema.orders).set({ status: 'iptal', closedAt: Date.now() }).where(inArray(schema.orders.id, [withDoc])).run();
  });

  it('oda sayacı çalışan adisyon toplu kapatmaya girmez', async () => {
    const room = h.boot.tables.find((t) => t.kind === 'oda')!;
    const o = await h.ok<OrderDTO>('mudur', 'POST', '/orders', { type: 'masa', tableId: room.id });
    await h.ok('mudur', 'POST', `/orders/${o.id}/room/start`, {});
    const row = (await list('mudur')).orders.find((x) => x.id === o.id)!;
    expect(row.manual).toMatchObject({ code: 'room', reason: 'Oda sayacı çalışıyor; önce sayacı durdurun' });
    const r = await bulk('mudur', [o.id]);
    expect(r.json.closed).toEqual([]);
    expect(r.json.skipped).toEqual([expect.objectContaining({ id: o.id, code: 'room' })]);
    expect((await order(o.id)).status).toBe('acik');
    await h.ok('mudur', 'POST', `/orders/${o.id}/room/stop`, {});
    await h.ok('mudur', 'POST', `/orders/${o.id}/cancel`, { reason: 'Test: oda' });
  });

  it('iptal yetkisi olmayan kişinin PIN’i onaylayamaz (approval_invalid); hiçbir adisyona dokunulmaz', async () => {
    const o = await open('kasa', 1);
    const r = await bulk('kasa', [o.id], { approverPin: PINS.garson });
    expect(r.status).toBe(403);
    expect(r.json.code).toBe('approval_invalid');
    expect((await order(o.id)).status).toBe('acik');
    ids.kasaOdenmez = o.id;
  });

  it('kasiyer yetkili PIN’iyle ödenmez kapatır: kapanan ödenmez, denetimde onaylayan müdür', async () => {
    const person = { kind: 'user', id: userId('patron') };
    const r = await bulk('kasa', [ids.kasaOdenmez], { mode: 'odenmez', reason: 'Patron hesabı', person, approverPin: PINS.mudur });
    expect(r.status).toBe(200);
    expect(r.json.closed).toEqual([expect.objectContaining({ id: ids.kasaOdenmez, how: 'odenmez' })]);
    expect(moneyIn(r.json)).toEqual([]);
    const closed = await order(ids.kasaOdenmez);
    expect(closed.status).toBe('kapali');
    expect(closed.items.every((i) => i.complimentary && i.compKind === 'odenmez')).toBe(true);
    const audit = (await audits('order.odenmez')).find((a) => a.orderId === ids.kasaOdenmez)!;
    expect(audit).toMatchObject({ userId: userId('kasiyer'), approverId: userId('mudur') });
  });

  it('ret metninde tutar varsa kör kasada genel metne iner, rakam görende olduğu gibi kalır', async () => {
    const o = await open('kasa', 1);
    const person = { kind: 'user', id: userId('patron') };
    const blind = await bulk('kasa', [o.id], { mode: 'odenmez', reason: AMOUNT_REJECT, person, approverPin: PINS.mudur });
    expect(blind.status).toBe(200);
    expect(blind.json.skipped).toEqual([expect.objectContaining({ id: o.id, code: 'due', reason: 'Kapatılamadı; adisyonu açıp bakın' })]);
    expect(moneyIn(blind.json)).toEqual([]);
    const seen = await bulk('mudur', [o.id], { mode: 'odenmez', reason: AMOUNT_REJECT, person });
    expect(seen.json.skipped).toEqual([expect.objectContaining({ id: o.id, code: 'due', reason: 'Ödenecek ₺12,50 kaldı' })]);
    expect((await order(o.id)).status).toBe('acik');
  });
});
