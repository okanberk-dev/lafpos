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
});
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
  const actor = { user: toAuthUser(db.select().from(schema.users).where(eq(schema.users.role, 'mudur')).get()!) };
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

describe('mağaza kasasında bugün', () => {
  const KOD = '6001234500104';
  let vazo = '';
  beforeAll(async () => {
    const { profilHaber } = await import('../server/sync/panel-profil');
    expect(['uygulandi', 'ayni']).toContain(profilHaber(MAGAZA_PROFILI));
    for (const [who, pin] of Object.entries(PINS)) await h.login(who, pin).catch(() => undefined);
    vazo = await urunAc({ name: 'Glass Vase', price: 0, kdvRate: 16, barcode: KOD });
    await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
  });

  it('okutma, arama ve dokunma: fiyatı 0 olan ürün 0 tutarla satıra girer, ikinci okutma adedini artırır', async () => {
    const okutulan = (await h.ok<{ product: ProductDTO }>('kasa', 'GET', `/urunler/barkod?kod=${KOD}`)).product;
    const aranan = (await h.ok<{ products: ProductDTO[] }>('kasa', 'GET', '/urunler/ara?q=glass&limit=20')).products[0]!;
    expect([okutulan.id, okutulan.price, aranan.id, aranan.price]).toEqual([vazo, 0, vazo, 0]);
    const o = await satisAc();
    const bir = await ekle('kasa', o.id, { productId: okutulan.id });
    expect([bir.status, satirlar(bir.json)]).toEqual([200, [['Glass Vase', 1, 0]]]);
    const iki = await h.call<OrderDTO>('kasa', 'POST', `/orders/${o.id}/items/${bir.json.items[0]!.id}/adet`, { ekle: 1 });
    expect([iki.status, satirlar(iki.json), iki.json.total]).toEqual([200, [['Glass Vase', 2, 0]], 0]);
  });

  it('telefonla gelen sipariş (gel-al, paket) ve platform kalemi de öyle', async () => {
    for (const tur of ['gelal', 'paket']) {
      const r = await ekle('kasa', (await satisAc(tur)).id, { productId: vazo });
      expect([tur, r.status, satirlar(r.json)]).toEqual([tur, 200, [['Glass Vase', 1, 0]]]);
    }
    expect(satirlar(await platformKalemi(vazo, 0))).toEqual([['Glass Vase', 1, 0]]);
  });
});
