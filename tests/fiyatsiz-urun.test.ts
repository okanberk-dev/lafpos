import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { OrderDTO, ProductDTO } from '@shared/types';
import { MAGAZA_PROFILI } from '../scripts/olcum/katalog';
import { type Harness, PINS, startApp } from './harness';

/**
 * Fiyatı girilmemiş ürün (`price` 0). Kafede açık ürün olduğu gibi: ekran fiyatı sorar (src/pages/order/productTap.ts), sunucu
 * kalemi yazar; platform siparişinin fiyatı platformundur. Mağazada ürün okutularak, aranarak ya da dokunularak eklenir; üçü
 * de aynı uca gider (POST /orders/:id/items).
 */

let h: Harness;
let kat = '';
beforeAll(async () => {
  h = await startApp();
  kat = (await h.ok<{ categories: { id: string; extSource: string | null }[] }>('patron', 'GET', '/admin/menu')).categories.find((c) => !c.extSource)!.id;
  await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
}, 60_000);
afterAll(() => h.cleanup());

const urunAc = async (body: Record<string, unknown>) => (await h.ok<{ id: string }>('patron', 'POST', '/admin/products', { categoryId: kat, ...body })).id;
const satisAc = (type = 'tezgah') => h.ok<OrderDTO>('kasa', 'POST', '/orders', { type });
const satirlar = (o: OrderDTO) => o.items.filter((i) => !i.voided).map((i) => [i.name, i.qty, i.unitPrice]);
const ekle = <T = OrderDTO>(who: string, orderId: string, satir: Record<string, unknown>, ek: Record<string, unknown> = {}) => h.call<T>(who, 'POST', `/orders/${orderId}/items`, { items: [{ qty: 1, ...satir }], ...ek });

/** Platformun fiyatıyla yazılan kalem (server/delivery/service.ts `acceptPlatformOrder`'ın yolu) */
async function platformKalemi(productId: string, priceOverride: number): Promise<OrderDTO> {
  const { db, schema, tx } = await import('../server/db/client');
  const { eq } = await import('drizzle-orm');
  const { Effects } = await import('../server/lib/effects');
  const { toAuthUser } = await import('../server/lib/auth');
  const { addItems, createOrder, getOrderDTO } = await import('../server/services/orders');
  const actor = { user: toAuthUser(db.select().from(schema.users).where(eq(schema.users.role, 'mudur')).get()!), approver: null };
  const fx = new Effects();
  const id = tx((t) => {
    const o = createOrder(t, actor, fx, { type: 'paket' });
    addItems(t, actor, fx, o.id, [{ productId, qty: 1, priceOverride }], { platformPrice: true });
    return o.id;
  });
  fx.flush();
  return getOrderDTO(db, id);
}

describe('kafe kasasında (profil varsayılan) olduğu gibi', () => {
  it('fiyatı 0 olan ürün tezgâhta, telefonla gelen siparişte ve platformda yazılır; elle fiyat yetki ve denetim kaydıyla', async () => {
    const pasta = await urunAc({ name: 'Özel pasta', price: 0, kdvRate: 10 });
    for (const tur of ['tezgah', 'gelal', 'paket']) {
      const o = await satisAc(tur);
      const r = await ekle('kasa', o.id, { productId: pasta });
      expect([tur, r.status, satirlar(r.json)]).toEqual([tur, 200, [['Özel pasta', 1, 0]]]);
    }
    expect(satirlar(await platformKalemi(pasta, 0))).toEqual([['Özel pasta', 1, 0]]);
    const o = await satisAc();
    const onaysiz = await ekle<{ code: string }>('kasa', o.id, { productId: pasta, priceOverride: 45_000 });
    expect([onaysiz.status, onaysiz.json.code]).toEqual([403, 'approval_required']);
    const onayli = await ekle('kasa', o.id, { productId: pasta, priceOverride: 45_000 }, { approverPin: PINS.mudur });
    expect(satirlar(onayli.json)).toEqual([['Özel pasta', 1, 45_000]]);
    // Gün kapanabilsin: açık satışlar iptal
    const { db, schema } = await import('../server/db/client');
    for (const x of db.select().from(schema.orders).all().filter((x) => x.status === 'acik')) await h.ok('mudur', 'POST', `/orders/${x.id}/cancel`, { reason: 'Deneme' });
    await h.ok('mudur', 'POST', '/cash/day/close', { countedCash: 0 });
    // Mağaza aynı gün yeniden açılabilsin diye kafenin günü geçmişe alınır (profil gün kapalıyken değişir)
    db.update(schema.businessDays).set({ date: '2026-01-05' }).run();
  });
});

describe('mağaza kasasında', () => {
  const KOD = '6001234500104';
  const FIYATLI = '6001234500111';
  let vazo = '';
  let yastik = '';
  let nakit = '';
  type Hata = { code: string; error: string; permission?: string };
  const PIN = { approverPin: PINS.mudur };

  beforeAll(async () => {
    const { profilHaber } = await import('../server/sync/panel-profil');
    expect(['uygulandi', 'ayni']).toContain(profilHaber({ ...MAGAZA_PROFILI, ozellikler: [...MAGAZA_PROFILI.ozellikler, 'iade'] }));
    for (const [who, pin] of Object.entries(PINS)) await h.login(who, pin).catch(() => undefined);
    vazo = await urunAc({ name: 'Glass Vase', price: 0, kdvRate: 16, barcode: KOD });
    yastik = await urunAc({ name: 'Cotton Pillow', price: 189_000, kdvRate: 16, barcode: FIYATLI });
    await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
    nakit = (await h.acilis('kasa')).paymentMethods.find((m) => m.kind === 'nakit')!.id;
  }, 60_000);

  const dokum = async () => {
    const { db, schema } = await import('../server/db/client');
    return JSON.stringify([db.select().from(schema.orders).all(), db.select().from(schema.orderItems).all(), db.select().from(schema.auditLog).all(), db.select().from(schema.syncState).all()]);
  };
  const adet = <T = OrderDTO>(orderId: string, itemId: string, n = 1) => h.call<T>('kasa', 'POST', `/orders/${orderId}/items/${itemId}/adet`, { ekle: n });
  const ode = <T = { order: OrderDTO; closed: boolean }>(orderId: string, amount: number) => h.call<T>('kasa', 'POST', `/orders/${orderId}/payments`, { methodId: nakit, amount });
  const fiyatKayitlari = async (orderId: string) => {
    const { db, schema } = await import('../server/db/client');
    const ad = new Map(db.select().from(schema.users).all().map((u) => [u.id, u.role]));
    return db.select().from(schema.auditLog).all().filter((e) => e.action === 'item.price_override' && e.orderId === orderId).map((e) => [ad.get(e.userId!), e.approverId ? ad.get(e.approverId) : null, e.severity, e.amount]);
  };

  it('okutma, arama ve dokunma: fiyatı 0 olan ürün 409 fiyat_yok; yetkili de satamaz, hiçbir şey yazılmaz', async () => {
    const okutulan = (await h.ok<{ product: ProductDTO }>('kasa', 'GET', `/urunler/barkod?kod=${KOD}`)).product;
    const aranan = (await h.ok<{ products: ProductDTO[] }>('kasa', 'GET', '/urunler/ara?q=glass&limit=20')).products[0]!;
    expect([okutulan.id, okutulan.price, aranan.id, aranan.price]).toEqual([vazo, 0, vazo, 0]);
    const o = await satisAc();
    const once = await dokum();
    for (const kim of ['kasa', 'mudur', 'patron']) {
      const r = await ekle<Hata>(kim, o.id, { productId: vazo }, { clientBatchId: `fiyatsiz-${kim}` });
      expect([kim, r.status, r.json.code, r.json.error]).toEqual([kim, 409, 'fiyat_yok', 'Glass Vase için fiyat girilmemiş: satmak için fiyatını yazın']);
    }
    // Fiyatlı ürünle aynı istekte de: ikisi de yazılmaz
    const karma = await h.call<Hata>('kasa', 'POST', `/orders/${o.id}/items`, { items: [{ productId: yastik, qty: 1 }, { productId: vazo, qty: 1 }] });
    expect([karma.status, karma.json.code]).toEqual([409, 'fiyat_yok']);
    // Elle 0 fiyat değildir: yetkilinin PIN'i boşuna istenmez
    for (const [kim, ek] of [['kasa', {}], ['kasa', PIN], ['patron', {}]] as const) {
      const r = await ekle<Hata>(kim, o.id, { productId: vazo, priceOverride: 0 }, ek);
      expect([kim, r.status, r.json.code]).toEqual([kim, 409, 'fiyat_yok']);
    }
    expect(await dokum()).toBe(once);
  });

  it('telefonla gelen siparişte (gel-al, paket) de 409; platformun kalemi olduğu gibi', async () => {
    for (const tur of ['gelal', 'paket']) {
      const r = await ekle<Hata>('kasa', (await satisAc(tur)).id, { productId: vazo });
      expect([tur, r.status, r.json.code]).toEqual([tur, 409, 'fiyat_yok']);
    }
    expect(satirlar(await platformKalemi(vazo, 0))).toEqual([['Glass Vase', 1, 0]]);
  });

  it('kasiyer fiyatı yazınca yetkili onayı istenir; satır, vergi, toplam ve denetim kaydı yazılan fiyattan', async () => {
    const o = await satisAc();
    const gonderim = { clientBatchId: 'fiyatsiz-gonderim-1' };
    expect((await ekle<Hata>('kasa', o.id, { productId: vazo }, gonderim)).json.code).toBe('fiyat_yok');
    const onaysiz = await ekle<Hata>('kasa', o.id, { productId: vazo, priceOverride: 116_000 }, gonderim);
    expect([onaysiz.status, onaysiz.json.code, onaysiz.json.permission]).toEqual([403, 'approval_required', 'siparis.fiyat']);
    // Yetkisi olmayanın PIN'i geçmez
    const yetkisiz = await ekle<Hata>('kasa', o.id, { productId: vazo, priceOverride: 116_000 }, { ...gonderim, approverPin: PINS.kasa });
    expect(yetkisiz.status).toBe(403);
    // Reddedilen denemeler gönderim kimliğini harcamaz; yanıtı kaybolup yinelenen istek ikinci kez yazmaz
    for (let i = 0; i < 2; i++) {
      const r = await ekle('kasa', o.id, { productId: vazo, priceOverride: 116_000 }, { ...gonderim, ...PIN });
      expect([r.status, satirlar(r.json), r.json.total]).toEqual([200, [['Glass Vase', 1, 116_000]], 116_000]);
      expect(r.json.totals.kdv.map((k) => [k.code, k.rate, k.gross, k.kdv])).toEqual([['B', 16, 116_000, 16_000]]);
    }
    expect(await fiyatKayitlari(o.id)).toEqual([['kasiyer', 'mudur', 'info', 116_000]]);
    const { json, status } = await ode(o.id, 116_000);
    expect([status, json.closed]).toEqual([200, true]);
  });

  it('yetkisi olan onaysız yazar; kaydı kendi adınadır. Kesirsiz para biriminde kuruşlu fiyat yazılmaz', async () => {
    const o = await satisAc();
    expect((await ekle('mudur', o.id, { productId: vazo, priceOverride: 50 })).status).not.toBe(200);
    const r = await ekle('mudur', o.id, { productId: vazo, priceOverride: 25_000 });
    expect([r.status, satirlar(r.json)]).toEqual([200, [['Glass Vase', 1, 25_000]]]);
    expect(await fiyatKayitlari(o.id)).toEqual([['mudur', null, 'info', 25_000]]);
  });

  it('aynı satışta yeniden okutulunca satırın adedi yazılan fiyattan artar; ürünün fiyatı girilince yeni satır kendi fiyatından', async () => {
    const o = await satisAc();
    const satir = (await ekle('mudur', o.id, { productId: vazo, priceOverride: 25_000 })).json.items[0]!;
    const iki = await adet(o.id, satir.id, 2);
    expect([iki.status, satirlar(iki.json), iki.json.total]).toEqual([200, [['Glass Vase', 3, 25_000]], 75_000]);
    await h.ok('patron', 'PATCH', `/admin/products/${vazo}`, { price: 30_000 });
    try {
      const r = await adet<Hata>(o.id, satir.id);
      expect([r.status, r.json.code]).toEqual([409, 'line_not_mergeable']);
      expect(satirlar((await ekle('kasa', o.id, { productId: vazo })).json)).toEqual([['Glass Vase', 3, 25_000], ['Glass Vase', 1, 30_000]]);
    } finally {
      await h.ok('patron', 'PATCH', `/admin/products/${vazo}`, { price: 0 });
    }
  });

  it('fiyatlı ürünün elle yazılmış fiyatı birleşmez (olduğu gibi)', async () => {
    const o = await satisAc();
    const satir = (await ekle('mudur', o.id, { productId: yastik, priceOverride: 150_000 })).json.items[0]!;
    expect((await adet<Hata>(o.id, satir.id)).json.code).toBe('line_not_mergeable');
  });

  it('ürün satıştayken fiyatı silinirse satır fiyatını korur, yeni adet fiyat ister', async () => {
    const o = await satisAc();
    const satir = (await ekle('kasa', o.id, { productId: yastik })).json.items[0]!;
    await h.ok('patron', 'PATCH', `/admin/products/${yastik}`, { price: 0 });
    try {
      expect((await adet<Hata>(o.id, satir.id)).json.code).toBe('line_not_mergeable');
      expect((await ekle<Hata>('kasa', o.id, { productId: yastik })).json.code).toBe('fiyat_yok');
      const { json } = await ode(o.id, 189_000);
      expect([json.closed, satirlar(json.order)]).toEqual([true, [['Cotton Pillow', 1, 189_000]]]);
    } finally {
      await h.ok('patron', 'PATCH', `/admin/products/${yastik}`, { price: 189_000 });
    }
  });

  describe('açık satışta duran fiyatsız satır (bu kuraldan önce eklenmiş)', () => {
    /** Yastık ve fiyatsız vazo: satır doğrudan yazılır */
    const eskiSatis = async () => {
      const { db, schema } = await import('../server/db/client');
      const { eq } = await import('drizzle-orm');
      const o = await satisAc();
      await ekle('kasa', o.id, { productId: yastik });
      const satir = (await ekle('mudur', o.id, { productId: vazo, priceOverride: 25_000 })).json.items.find((i) => i.productId === vazo)!;
      db.update(schema.orderItems).set({ unitPrice: 0 }).where(eq(schema.orderItems.id, satir.id)).run();
      return { id: o.id, satirId: satir.id };
    };

    it('adedi artmaz, ödeme alınmaz ve satış kapanmaz (409 fiyatsiz_satir); satır silinince kalanlar ödenir', async () => {
      const { id, satirId } = await eskiSatis();
      expect((await adet<Hata>(id, satirId)).json.code).toBe('line_not_mergeable');
      const once = await dokum();
      const r = await ode<Hata>(id, 189_000);
      expect([r.status, r.json.code, r.json.error]).toEqual([409, 'fiyatsiz_satir', 'Glass Vase satırının fiyatı yok: satırı silin, ürünü yeniden okutup fiyatını yazın']);
      expect(await dokum()).toBe(once);
      await h.ok('mudur', 'POST', `/orders/${id}/items/${satirId}/void`, { reason: 'Fiyat girilecek' });
      expect((await ode(id, 189_000)).json.closed).toBe(true);
    });

    it('yalnız o satır varken satış 0 tutarla kapanmaz; ikram edilmiş satır kapatmayı engellemez', async () => {
      const { id, satirId } = await eskiSatis();
      const yastikSatiri = (await h.ok<OrderDTO>('kasa', 'GET', `/orders/${id}`)).items.find((i) => i.productId === yastik)!;
      await h.ok('mudur', 'POST', `/orders/${id}/items/${yastikSatiri.id}/void`, { reason: 'Vazgeçti' });
      const r = await h.call<Hata>('kasa', 'POST', `/orders/${id}/close`);
      expect([r.status, r.json.code]).toEqual([409, 'fiyatsiz_satir']);
      const { db, schema } = await import('../server/db/client');
      const { eq } = await import('drizzle-orm');
      db.update(schema.orderItems).set({ complimentary: true, compKind: 'ikram' }).where(eq(schema.orderItems.id, satirId)).run();
      expect((await h.ok<OrderDTO>('kasa', 'POST', `/orders/${id}/close`)).status).toBe('kapali');
    });

    it('değişimde de: yeni satışta fiyatsız satır varken değişim yazılmaz', async () => {
      const eski = await satisAc();
      const eskiSatir = (await ekle('kasa', eski.id, { productId: yastik })).json.items[0]!;
      await ode(eski.id, 189_000);
      const { id } = await eskiSatis();
      const once = await dokum();
      const r = await h.call<Hata>('mudur', 'POST', '/exchanges', { requestId: 'fiyatsiz-degisim', orderId: eski.id, returnLines: [{ itemId: eskiSatir.id, qty: 1 }], reason: 'beden', saleId: id, expectReturn: 189_000, expectNew: 189_000 });
      expect([r.status, r.json.code]).toEqual([409, 'fiyatsiz_satir']);
      expect(await dokum()).toBe(once);
    });

    it('kapanmış satışın iadesi kalan fiyatsız satıra takılmaz', async () => {
      const { db, schema } = await import('../server/db/client');
      const { eq } = await import('drizzle-orm');
      const o = await satisAc();
      await ekle('kasa', o.id, { productId: yastik, qty: 2 });
      const d = (await ekle('mudur', o.id, { productId: vazo, priceOverride: 25_000 })).json;
      await ode(o.id, d.total);
      const satir = d.items.find((i) => i.productId === vazo)!;
      db.update(schema.orderItems).set({ unitPrice: 0 }).where(eq(schema.orderItems.id, satir.id)).run();
      const yastikSatiri = d.items.find((i) => i.productId === yastik)!;
      const r = await h.call('mudur', 'POST', `/orders/${o.id}/refund-items`, { items: [{ itemId: yastikSatiri.id, qty: 1 }], reason: 'Kusurlu' });
      expect(r.status).toBe(200);
    });
  });
});
