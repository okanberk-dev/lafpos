import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cevir } from '@shared/dil';
import { businessDate } from '@shared/time';
import type { OrderDTO } from '@shared/types';
import { MAGAZA_PROFILI } from '../scripts/olcum/katalog';
import { type Harness, PINS, startApp } from './harness';

/**
 * Yanlış okutulan satır (sahip, 15 Aralık 2026): mağazada kasiyer kendi okuttuğu ürünü ilk 2 dakikada yetkili PIN'i
 * olmadan siler ya da azaltır (server/services/orders.ts `yanlisOkutma`). Süre satırın ilk eklenişinden işler. Süre geçince,
 * başka kasiyerin satırında, fiş yazdırılmışken, satışta ödeme alınmışken ve saat geri alınmışken bugünkü gibi yetkili
 * onayı ister; bütün satışı iptal etmek hep ister. Kafe kasasının değişmediği: tests/satir-silme-kafe-sabit.test.ts
 */

const SN = 1000;
const DK = 60 * SN;
const YASTIK = 189_000;
const KUPA = 50_000;

let h: Harness;
let db: typeof import('../server/db/client').db;
let schema: typeof import('../server/db/client').schema;
/** Sunucunun saati testin elinde: durur, yalnız `saat` ile ilerler ya da geri alınır */
let an = 0;
const saat = (ms: number) => {
  an += ms;
};
const id: Record<string, string> = {};
let nakit = '';

beforeAll(async () => {
  h = await startApp();
  ({ db, schema } = await import('../server/db/client'));
  // İş gününün öğlesi: testler saati ileri aldıkça gece 05:00'teki gün dönümüne takılmasın (koşunun saatinden bağımsız)
  an = Date.parse(`${businessDate(Date.now())}T12:00:00+03:00`);
  vi.spyOn(Date, 'now').mockImplementation(() => an);
  const { profilHaber } = await import('../server/sync/panel-profil');
  expect(['uygulandi', 'ayni']).toContain(profilHaber(MAGAZA_PROFILI));
  for (const [who, pin] of Object.entries(PINS)) await h.login(who, pin).catch(() => undefined);
  await h.ok('patron', 'POST', '/admin/users', { name: 'İkinci kasiyer', role: 'kasiyer', pin: '4242' });
  await h.login('kasa2', '4242');
  const kat = (await h.ok<{ categories: { id: string; extSource: string | null }[] }>('patron', 'GET', '/admin/menu')).categories.find((c) => !c.extSource)!.id;
  const urun = async (body: Record<string, unknown>) => (await h.ok<{ id: string }>('patron', 'POST', '/admin/products', { categoryId: kat, kdvRate: 16, ...body })).id;
  id.yastik = await urun({ name: 'Cotton Pillow', price: YASTIK, barcode: '6001234500012' });
  id.kupa = await urun({ name: 'Mug Blue', price: KUPA, barcode: '6001234500029' });
  await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
  nakit = db.select().from(schema.paymentMethods).all().find((m) => m.kind === 'nakit')!.id;
});
beforeEach(() => {
  // Testler birbirinin satırını taze görmesin
  saat(10 * DK);
});
afterAll(() => {
  vi.restoreAllMocks();
  h.cleanup();
});

type Yanit = OrderDTO & { code?: string; permission?: string };
type Ozet = { voided: number; voidAfterSendCount: number };
const ozet = async () => (await h.ok<{ summary: Ozet }>('patron', 'GET', '/cash/day')).summary;
const satirlar = (o: OrderDTO) => o.items.filter((i) => !i.voided).map((i) => `${i.qty}× ${i.name}`);
const oku = (o: OrderDTO) => h.ok<OrderDTO>('patron', 'GET', `/orders/${o.id}`);
const ekle = (o: OrderDTO, productId: string, qty = 1, kim = 'kasa') => h.ok<OrderDTO>(kim, 'POST', `/orders/${o.id}/items`, { items: [{ productId, qty }] });
const satis = async (productId = id.yastik!, qty = 1, kim = 'kasa') => ekle(await h.ok<OrderDTO>(kim, 'POST', '/orders', { type: 'tezgah' }), productId, qty, kim);
const satirId = (o: OrderDTO, ad: string) => o.items.find((i) => i.name === ad && !i.voided)!.id;
const sil = (o: OrderDTO, ek: Record<string, unknown> = {}, kim = 'kasa', satir = satirId(o, 'Cotton Pillow')) =>
  h.call<Yanit>(kim, 'POST', `/orders/${o.id}/items/${satir}/void`, { reason: 'Yanlış okutma', ...ek });
const kayitlar = (o: OrderDTO) => db.select().from(schema.auditLog).where(and(eq(schema.auditLog.orderId, o.id), eq(schema.auditLog.action, 'item.void'))).all();
const iptaller = (o: OrderDTO) => db.select().from(schema.orderItems).where(and(eq(schema.orderItems.orderId, o.id), eq(schema.orderItems.voided, true))).all();
const kisi = (ad: string) => db.select().from(schema.users).all().find((u) => u.name === ad)!.id;

/** Onay istenir, satış ve kayıt değişmez; müdürün PIN'iyle bugünkü gibi silinir ve onaylayan yazılır */
async function onayIster(o: OrderDTO, ek: Record<string, unknown> = {}, kim = 'kasa') {
  const once = satirlar(await oku(o));
  const n = kayitlar(o).length;
  const r = await sil(o, ek, kim);
  expect([r.status, r.json.code, r.json.permission]).toEqual([403, 'approval_required', 'siparis.iptal']);
  expect(satirlar(await oku(o))).toEqual(once);
  expect(kayitlar(o)).toHaveLength(n);
  expect((await sil(o, { ...ek, approverPin: PINS.mudur }, kim)).status).toBe(200);
  const son = kayitlar(o).at(-1)!;
  expect([son.approverId, son.data]).toEqual([kisi('Müdür'), { afterSend: true, fresh: false }]);
  return son;
}

describe('kasiyer az önce okuttuğu satırı yetkilisiz düzeltir', () => {
  it('azaltır ve siler; kalan toplamı sunucu hesaplar', async () => {
    const o = await ekle(await satis(id.yastik, 3), id.kupa!);
    expect(o.items.map((i) => [i.status, i.stationId])).toEqual([['servis', null], ['servis', null]]);
    saat(30 * SN);
    const bir = await sil(o, { qty: 1 });
    expect([bir.status, satirlar(bir.json), bir.json.total]).toEqual([200, ['2× Cotton Pillow', '1× Mug Blue'], 2 * YASTIK + KUPA]);
    saat(30 * SN);
    const iki = await sil(o);
    expect([iki.status, satirlar(iki.json), iki.json.total]).toEqual([200, ['1× Mug Blue'], KUPA]);
  });

  it('denetim kaydına yazılır (kim, ne, tutar, neden); onaylayan boş, "hazırlandıktan sonra" sayılmaz', async () => {
    const o = await satis(id.yastik, 2);
    const once = await ozet();
    expect((await sil(o, { reason: 'Yanlış ürün okutuldu' })).status).toBe(200);
    const [e, ...fazla] = kayitlar(o);
    expect(fazla).toEqual([]);
    expect([e!.userId, e!.approverId, e!.severity, e!.amount, e!.entityId, e!.data]).toEqual([kisi('Kasa'), null, 'info', 2 * YASTIK, o.items[0]!.id, { afterSend: false, fresh: true }]);
    expect(e!.message).toMatch(/^Kasa #\d+ adisyonda 2× Cotton Pillow iptal etti \(.*3,780.*, Yanlış ürün okutuldu\)$/);
    expect(iptaller(o).map((i) => [i.voidBy, i.voidApprovedBy, i.voidReason, i.voidAfterSend, i.voidAfterBill])).toEqual([[kisi('Kasa'), null, 'Yanlış ürün okutuldu', false, false]]);
    // Z'nin iptal toplamına girer, "hazırlandıktan sonra" sayısına girmez (bugünkü taze iptal gibi)
    const sonra = await ozet();
    expect([sonra.voided - once.voided, sonra.voidAfterSendCount - once.voidAfterSendCount]).toEqual([2 * YASTIK, 0]);
    // Raporlar › İptaller: satır kimin sildiğiyle görünür
    const rapor = await h.ok<{ rows: { orderId: string; by: string | null; approvedBy: string | null; value: number; afterSend: boolean; afterBill: boolean }[] }>('patron', 'GET', '/reports/items?kind=iptal');
    expect(rapor.rows.filter((r) => r.orderId === o.id)).toMatchObject([{ by: 'Kasa', approvedBy: null, value: 2 * YASTIK, afterSend: false, afterBill: false }]);
  });

  it('adet azaltma ekranın sabit nedeniyle (kasiyere sorulmaz) ve yapanın adıyla kayda geçer', async () => {
    // Satış ekranı − düğmesinde ve küçültülen adette neden sormaz, `perakende.azaltNedeni`'ni gönderir; neden yalnız silme
    // penceresinde sorulur (src/pages/order/perakende/PerakendeSatis.tsx, SatirPenceresi.tsx)
    const o = await satis(id.yastik, 3);
    expect((await sil(o, { qty: 1, reason: cevir('tr', 'perakende.azaltNedeni') })).status).toBe(200);
    const [e, ...fazla] = kayitlar(o);
    expect(fazla).toEqual([]);
    expect([e!.userId, e!.approverId, e!.amount, e!.data]).toEqual([kisi('Kasa'), null, YASTIK, { afterSend: false, fresh: true }]);
    expect(e!.message).toMatch(/^Kasa #\d+ adisyonda 1× Cotton Pillow iptal etti \(.*1,890.*, Adet azaltıldı\)$/);
  });

  it('panele giden gün gövdesinde onaylı ve onaysız silme aynı satırı yazar', async () => {
    const { buildDayPayload } = await import('../server/sync/lafmaliyet');
    const gun = db.select().from(schema.businessDays).all().at(-1)!.id;
    const iptal = () => buildDayPayload(gun).iptal;
    const n = iptal().length;
    const taze = await satis(id.kupa);
    expect((await sil(taze, {}, 'kasa', satirId(taze, 'Mug Blue'))).status).toBe(200);
    const eski = await satis(id.kupa);
    saat(3 * DK);
    expect((await sil(eski, { approverPin: PINS.mudur }, 'kasa', satirId(eski, 'Mug Blue'))).status).toBe(200);
    const yeni = iptal().slice(n);
    expect(yeni).toHaveLength(2);
    expect(yeni[0]).toEqual(yeni[1]);
    expect(yeni[0]).toMatchObject({ qty: 1, prepared: false, reason: 'Yanlış okutma', refund: false });
  });

  it('neden yine zorunlu', async () => {
    const o = await satis();
    for (const govde of [{}, { reason: '  ' }]) {
      const r = await h.call<{ code?: string }>('kasa', 'POST', `/orders/${o.id}/items/${o.items[0]!.id}/void`, govde);
      expect([r.status, r.json.code]).toEqual([400, 'reason_required']);
    }
    expect(satirlar(await oku(o))).toEqual(['1× Cotton Pillow']);
  });
});

describe('satırları tek tek silinen satış', () => {
  it('boş kalır; boş satış bugünkü gibi onaysız kapanır, silinen her satır kayıtta', async () => {
    const o = await ekle(await satis(), id.kupa!);
    expect((await sil(o)).status).toBe(200);
    expect((await sil(o, {}, 'kasa', satirId(o, 'Mug Blue'))).status).toBe(200);
    const bos = await oku(o);
    expect([bos.status, bos.total, satirlar(bos)]).toEqual(['acik', 0, []]);
    expect((await h.call('kasa', 'POST', `/orders/${o.id}/cancel`, { reason: '' })).status).toBe(200);
    expect(kayitlar(o).map((e) => [e.userId, e.amount, e.approverId])).toEqual([[kisi('Kasa'), YASTIK, null], [kisi('Kasa'), KUPA, null]]);
  });
});

describe('yetkili onayı istemeye devam eder', () => {
  it('2 dakika dolunca: son anda silinir, dolunca onay', async () => {
    const taze = await satis();
    saat(2 * DK - 1);
    expect((await sil(taze)).status).toBe(200);
    const o = await satis();
    saat(2 * DK);
    await onayIster(o);
  });

  it('süre ilk eklenişten işler: adet artışı da kısmi silme de yenilemez', async () => {
    const o = await satis(id.yastik, 2);
    saat(110 * SN);
    await h.ok('kasa', 'POST', `/orders/${o.id}/items/${o.items[0]!.id}/adet`, { ekle: 1 });
    const bir = await sil(o, { qty: 1 });
    expect([bir.status, satirlar(bir.json)]).toEqual([200, ['2× Cotton Pillow']]);
    saat(10 * SN);
    await onayIster(o, { qty: 1 });
    // Yeni okutulan satırın kendi süresi var
    const d = await ekle(o, id.kupa!);
    expect((await sil(d, {}, 'kasa', satirId(d, 'Mug Blue'))).status).toBe(200);
  });

  it('başka kasiyerin satırı', async () => {
    const o = await ekle(await satis(), id.kupa!, 1, 'kasa2');
    expect((await sil(o, {}, 'kasa', satirId(o, 'Mug Blue'))).json.code).toBe('approval_required');
    expect((await sil(o, {}, 'kasa2')).json.code).toBe('approval_required');
    // Herkes kendi okuttuğunu siler
    expect((await sil(o, {}, 'kasa2', satirId(o, 'Mug Blue'))).status).toBe(200);
    expect((await sil(o)).status).toBe(200);
  });

  it('fiş yazdırılmışken: onaylı iptal "hesap yazdırıldıktan sonra" alarmıyla yazılır', async () => {
    const o = await satis(id.yastik, 2);
    await h.ok('kasa', 'POST', `/orders/${o.id}/bill`);
    const e = await onayIster(o, { qty: 1 });
    expect(e.severity).toBe('alarm');
    expect(e.message).toContain('hesap yazdırıldıktan sonra');
  });

  it('satışta ödeme alınmışken; ödeme sonradan iptal edilse de', async () => {
    const o = await satis(id.yastik, 2);
    const { order } = await h.ok<{ order: OrderDTO }>('kasa', 'POST', `/orders/${o.id}/payments`, { methodId: nakit, amount: 100_000 });
    await onayIster(o, { qty: 1 });
    const p = (await oku(order)).payments[0]!;
    await h.ok('kasa', 'POST', `/orders/${o.id}/payments/${p.id}/refund`, { reason: 'Yanlış tür', approverPin: PINS.mudur });
    expect((await oku(o)).paid).toBe(0);
    await onayIster(o);
  });

  it('cihazda fişi kesilmiş ama kasaya işlenememiş satışta', async () => {
    const o = await satis();
    db.insert(schema.fiscalReceipts)
      .values({ id: 'fis-satir-silme', orderId: o.id, provider: 'simulator', mode: 'anlik', status: 'hata', amount: o.total, items: [{ itemId: o.items[0]!.id, qty: 1 }], basket: {}, result: { status: 'paid' }, createdAt: an, updatedAt: an })
      .run();
    await onayIster(o);
  });

  it('saat geri alınınca satır sonsuza dek taze sayılmaz', async () => {
    const o = await satis();
    saat(-1 * SN);
    await onayIster(o);
    saat(SN);
    const p = await satis();
    saat(-60 * DK);
    await onayIster(p);
    saat(60 * DK);
  });

  it('istasyona gitmiş satır (kafeden dönen kasada açık kalmış)', async () => {
    const o = await satis();
    db.update(schema.orderItems).set({ stationId: 'bar' }).where(eq(schema.orderItems.id, o.items[0]!.id)).run();
    await onayIster(o);
  });

  it('bütün satışı iptal etmek ilk 2 dakikada da yetkili ister', async () => {
    const o = await satis();
    const r = await h.call<Yanit>('kasa', 'POST', `/orders/${o.id}/cancel`, { reason: 'Vazgeçti' });
    expect([r.status, r.json.code]).toEqual([403, 'approval_required']);
    expect((await oku(o)).status).toBe('acik');
  });

  it('kapanan satışın iadesi ilk 2 dakikada da yetkili ister; iadenin kalemi taze sayılmaz', async () => {
    const o = await satis(id.yastik, 2);
    await h.ok('kasa', 'POST', `/orders/${o.id}/payments`, { methodId: nakit, amount: o.total });
    expect((await oku(o)).status).toBe('kapali');
    // Kapanmış satışta satır silinmez
    expect((await sil(o)).status).toBe(409);
    const govde = { items: [{ itemId: o.items[0]!.id, qty: 1 }], reason: 'Kusurlu' };
    const r = await h.call<Yanit>('kasa', 'POST', `/orders/${o.id}/refund-items`, govde);
    expect([r.status, r.json.code]).toEqual([403, 'approval_required']);
    expect((await h.call('kasa', 'POST', `/orders/${o.id}/refund-items`, { ...govde, approverPin: PINS.mudur })).status).toBe(200);
    expect(kayitlar(o).map((e) => [e.approverId, e.data])).toEqual([[kisi('Müdür'), { afterSend: true, fresh: false, refund: true }]]);
  });

  it('kalan satırların indirimi kasiyerin sınırını aşacaksa indirim onayı', async () => {
    const o = await ekle(await satis(), id.kupa!);
    await h.ok('patron', 'POST', `/orders/${o.id}/discount`, { type: 'amount', value: 20_000, reason: 'Sadakat' });
    const r = await sil(o);
    expect([r.status, r.json.code, r.json.permission]).toEqual([403, 'approval_required', 'siparis.indirim']);
    expect(satirlar(await oku(o))).toEqual(['1× Cotton Pillow', '1× Mug Blue']);
    expect(kayitlar(o)).toEqual([]);
  });
});
