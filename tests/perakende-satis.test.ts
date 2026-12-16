import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { etkinDiliKur } from '@shared/dil';
import { tr } from '@shared/dil/tr';
import type { OrderDTO, ProductDTO } from '@shared/types';
import { MAGAZA_PROFILI } from '../scripts/olcum/katalog';
import { ApiError, errorMessage } from '../src/lib/api';
import { type Harness, PINS, startApp } from './harness';

/**
 * Mağaza kasasının satış ekranı (KP-15a; src/pages/order/perakende/): okutma akışının uçları. Ekran var olan sipariş ve
 * ödeme uçlarını kullanır: okutma → GET /api/urunler/barkod → ürün satırda yoksa POST /orders/:id/items, varsa satırın adedi
 * POST /orders/:id/items/:itemId/adet ile artar (aynı ürün tek satır). Toplamı her yazımda sunucu hesaplar; adedi azaltmak
 * iptaldir (yetki ve denetim kaydı kafedeki gibi), indirim kafedeki uçlarla ve indirim sınırıyla. Kafe kasasında adet ucu
 * 403 `profil_kapali` ve hiçbir şey yazmaz. Kasada gizli ürün mağazada kaleme eklenmez ve satırının adedi artmaz (409
 * `gizli_urun`; ekran da engeller); kafede gizli ürün bugünkü gibi satılır.
 */

let h: Harness;
beforeAll(async () => {
  h = await startApp();
});
afterAll(() => h.cleanup());

const satirlar = (o: OrderDTO) => o.items.filter((i) => !i.voided).map((i) => `${i.qty}× ${i.name}`);
/** Siparişin yanıtı kimlikleri, numarası, sürümü ve anları dışında: iki siparişin gövdesi karşılaştırılır */
const ozu = (o: OrderDTO) => JSON.parse(JSON.stringify(o).replace(/"[0-9A-HJKMNP-TV-Z]{26}"/g, '"ID"').replace(/"(\w*At|no|version)":\d+/g, '"$1":0'));

describe('kafe kasasında (profil varsayılan)', () => {
  it('adet ucu 403 profil_kapali; hiçbir şey okunmaz ve yazılmaz', async () => {
    await h.login('kasa', PINS.kasa);
    const { db, schema } = await import('../server/db/client');
    const once = db.select().from(schema.orderItems).all().length;
    const r = await h.call<{ code: string }>('kasa', 'POST', '/orders/01HZZZZZZZZZZZZZZZZZZZZZZZ/items/01HZZZZZZZZZZZZZZZZZZZZZZZ/adet', { ekle: 1 });
    expect([r.status, r.json.code]).toEqual([403, 'profil_kapali']);
    expect(db.select().from(schema.orderItems).all().length).toBe(once);
  });

  it('kasada gizli ürün bugünkü gibi satılır: kalem yazılır, yanıt gizli olmayan ikizininkiyle aynı', async () => {
    const kat = (await h.ok<{ categories: { id: string; extSource: string | null }[] }>('patron', 'GET', '/admin/menu')).categories.find((c) => !c.extSource)!.id;
    const urun = async (hidden: boolean) => (await h.ok<{ id: string }>('patron', 'POST', '/admin/products', { categoryId: kat, kdvRate: 20, name: 'Kupa', price: 25_000, hidden })).id;
    const gorunen = await urun(false);
    const gizli = await urun(true);
    await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
    const ekle = async (productId: string) => {
      const o = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah' });
      return h.call<OrderDTO>('kasa', 'POST', `/orders/${o.id}/items`, { items: [{ productId, qty: 2 }] });
    };
    const a = await ekle(gorunen);
    const b = await ekle(gizli);
    expect(b.status).toBe(200);
    expect(b.json.items.map((i) => [i.productId, i.qty])).toEqual([[gizli, 2]]);
    expect(ozu(b.json)).toEqual(ozu(a.json));
    for (const o of [a.json, b.json]) await h.ok('mudur', 'POST', `/orders/${o.id}/cancel`, { reason: 'Deneme' });
    await h.ok('mudur', 'POST', '/cash/day/close', { countedCash: 0 });
    // Profil gün kapalıyken değişir; mağaza aynı gün yeniden açılabilsin diye kafenin günü geçmişe alınır
    const { db, schema } = await import('../server/db/client');
    db.update(schema.businessDays).set({ date: '2026-01-05' }).run();
  });
});

describe('mağaza kasasında', () => {
  const id: Record<string, string> = {};
  let kat = '';
  let mpesa = '';

  beforeAll(async () => {
    const { profilHaber } = await import('../server/sync/panel-profil');
    expect(['uygulandi', 'ayni']).toContain(profilHaber(MAGAZA_PROFILI));
    for (const [who, pin] of Object.entries(PINS)) await h.login(who, pin).catch(() => undefined);
    kat = (await h.ok<{ categories: { id: string; extSource: string | null }[] }>('patron', 'GET', '/admin/menu')).categories.find((c) => !c.extSource)!.id;
    const urun = async (body: Record<string, unknown>) => (await h.ok<{ id: string }>('patron', 'POST', '/admin/products', { categoryId: kat, kdvRate: 16, ...body })).id;
    id.yastik = await urun({ name: 'Cotton Pillow', price: 189_000, barcode: '6001234500012', sku: 'PIL-WHT-5070', attributes: [{ name: 'Colour', value: 'White' }, { name: 'Size', value: '50x70' }] });
    id.kumas = await urun({ name: 'Linen Fabric', price: 120_000, barcode: '6001234500029', saleUnit: 'metre' });
    const { db, schema } = await import('../server/db/client');
    const { ulid } = await import('../server/lib/ids');
    // Kafeden kalan yinelenen barkod: okutma 409 ile eşleşenleri verir
    id.kupaA = ulid();
    id.kupaB = ulid();
    db.insert(schema.products).values([
      { id: id.kupaA, categoryId: kat, name: 'Mug Blue', price: 50_000, kdvRate: 16, barcode: '8690000000017' },
      { id: id.kupaB, categoryId: kat, name: 'Mug Green', price: 55_000, kdvRate: 16, barcode: '8690000000017' },
    ]).run();
    await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
    // Kurulum temizliği burada çalışmaz: mağazanın M-Pesa türü elle (işlem kodu zorunlu, KP-18)
    mpesa = (await h.ok<{ id: string }>('patron', 'POST', '/admin/payment-methods', { name: 'M-Pesa', kind: 'mobil', zField: 'other', reference: 'zorunlu' })).id;
  });

  /** Ekranın okutma adımı: barkod ucu, sonra satırda varsa adet, yoksa yeni satır (src/pages/order/perakende/okutma.ts) */
  const okut = async (orderId: string, kod: string) => {
    const r = await h.call<{ product?: ProductDTO; code?: string; matches?: { id: string; name: string }[] }>('kasa', 'GET', `/urunler/barkod?kod=${encodeURIComponent(kod)}`);
    if (r.status !== 200) return r;
    const o = await h.ok<OrderDTO>('kasa', 'GET', `/orders/${orderId}`);
    const satir = o.items.find((i) => i.productId === r.json.product!.id && !i.voided && !i.discount && !i.note);
    if (satir) {
      const a = await h.call<OrderDTO>('kasa', 'POST', `/orders/${orderId}/items/${satir.id}/adet`, { ekle: 1 });
      if (a.status !== 409) return a;
    }
    return h.call<OrderDTO>('kasa', 'POST', `/orders/${orderId}/items`, { items: [{ productId: r.json.product!.id, qty: 1 }] });
  };

  it('aynı ürünün ikinci okutması satırın adedini artırır; toplamı sunucu hesaplar', async () => {
    const o = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah' });
    expect((await okut(o.id, '6001234500012')).status).toBe(200);
    const r = await okut(o.id, '6001234500012');
    expect(r.status).toBe(200);
    const d = r.json as OrderDTO;
    expect(satirlar(d)).toEqual(['2× Cotton Pillow']);
    expect(d.items).toHaveLength(1);
    expect(d.total).toBe(378_000);
    expect(d.totals.kdv.map((k) => [k.code, k.rate, k.gross])).toEqual([['B', 16, 378_000]]);
    // Stok kodu da okutulur: aynı satır
    expect(satirlar((await okut(o.id, 'PIL-WHT-5070')).json as OrderDTO)).toEqual(['3× Cotton Pillow']);
    // Metre satış birimli ürün tam sayı adetle satılır (kesirli miktar KP-15'in dışında)
    const k = (await okut(o.id, '6001234500029')).json as OrderDTO;
    expect(satirlar(k)).toEqual(['3× Cotton Pillow', '1× Linen Fabric']);
    expect(k.total).toBe(3 * 189_000 + 120_000);
  });

  it('bulunamayan kod 404 barcode_not_found; yinelenen barkod 409 eşleşenlerle, seçilen ürün satıra eklenir', async () => {
    const o = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah' });
    const yok = await okut(o.id, '0000000000000');
    expect([yok.status, (yok.json as { code: string }).code]).toEqual([404, 'barcode_not_found']);
    const cok = await okut(o.id, '8690000000017');
    expect([cok.status, (cok.json as { code: string }).code]).toEqual([409, 'barcode_ambiguous']);
    const eslesen = (cok.json as { matches: { id: string; name: string }[] }).matches;
    expect(eslesen.map((m) => m.name).sort()).toEqual(['Mug Blue', 'Mug Green']);
    // Ekran seçtirir: yanlış ürün satılmaz, seçilen ürün eklenir
    const secilen = eslesen.find((m) => m.name === 'Mug Green')!;
    const d = await h.ok<OrderDTO>('kasa', 'POST', `/orders/${o.id}/items`, { items: [{ productId: secilen.id, qty: 1 }] });
    expect(satirlar(d)).toEqual(['1× Mug Green']);
    expect(d.total).toBe(55_000);
  });

  it('indirimli ya da notlu satıra adet eklenmez (409 line_not_mergeable): aynı ürün yeni satır olur', async () => {
    const o = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah' });
    const d = (await okut(o.id, '6001234500012')).json as OrderDTO;
    const satir = d.items[0]!;
    // Kasiyerin indirim sınırı içinde (%10 varsayılan değilse onay ister; burada patron)
    await h.ok('patron', 'POST', `/orders/${o.id}/items/${satir.id}/discount`, { type: 'percent', value: 10, reason: 'Hasarlı ambalaj' });
    const a = await h.call<{ code: string }>('kasa', 'POST', `/orders/${o.id}/items/${satir.id}/adet`, { ekle: 1 });
    expect([a.status, a.json.code]).toEqual([409, 'line_not_mergeable']);
    const iki = (await okut(o.id, '6001234500012')).json as OrderDTO;
    expect(iki.items.filter((i) => !i.voided).map((i) => [i.qty, i.discount])).toEqual([
      [1, 18_900],
      [1, 0],
    ]);
    expect(iki.total).toBe(2 * 189_000 - 18_900);
    // Sınırı 99: 1 + 98 yazılır, bir fazlası yazılmaz
    expect((await h.call('kasa', 'POST', `/orders/${o.id}/items/${iki.items[1]!.id}/adet`, { ekle: 98 })).status).toBe(200);
    const sinir = await h.call<{ code: string }>('kasa', 'POST', `/orders/${o.id}/items/${iki.items[1]!.id}/adet`, { ekle: 1 });
    expect([sinir.status, sinir.json.code]).toEqual([409, 'line_not_mergeable']);
    // Bara giden satır (kafeden mağazaya geçen kasada açık kalmış) da birleşmez
    const { db, schema } = await import('../server/db/client');
    const { eq } = await import('drizzle-orm');
    const ucuncu = (await okut(o.id, '6001234500029')).json as OrderDTO;
    const barda = ucuncu.items.find((i) => i.productId === id.kumas && !i.voided)!;
    db.update(schema.orderItems).set({ stationId: 'bar' }).where(eq(schema.orderItems.id, barda.id)).run();
    const bar = await h.call<{ code: string }>('kasa', 'POST', `/orders/${o.id}/items/${barda.id}/adet`, { ekle: 1 });
    expect([bar.status, bar.json.code]).toEqual([409, 'line_not_mergeable']);
  });

  it('fiyat değişince eski satır eski fiyatıyla kalır, yeni okutma yeni satıra yeni fiyatla yazılır', async () => {
    const o = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah' });
    await okut(o.id, '6001234500029');
    await h.ok('patron', 'PATCH', `/admin/products/${id.kumas}`, { price: 130_000 });
    const d = (await okut(o.id, '6001234500029')).json as OrderDTO;
    expect(d.items.map((i) => [i.qty, i.unitPrice])).toEqual([
      [1, 120_000],
      [1, 130_000],
    ]);
    expect(d.total).toBe(250_000);
  });

  it('adedi azaltmak iptaldir: 2 dakikayı geçmiş satırda kasiyerde yetkili onayı ister ve denetim kaydına yazılır', async () => {
    const o = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah' });
    await okut(o.id, '6001234500012');
    const d = (await okut(o.id, '6001234500012')).json as OrderDTO;
    const satir = d.items[0]!;
    // Az önce okutulan satır onaysız azalır (tests/perakende-satir-silme.test.ts); burada süresi geçmiş satır
    const eski = await import('../server/db/client');
    const { eq } = await import('drizzle-orm');
    eski.db.update(eski.schema.orderItems).set({ sentAt: satir.sentAt - 2 * 60_000 }).where(eq(eski.schema.orderItems.id, satir.id)).run();
    const onaysiz = await h.call<{ code: string }>('kasa', 'POST', `/orders/${o.id}/items/${satir.id}/void`, { qty: 1, reason: 'Yanlış okutma' });
    expect([onaysiz.status, onaysiz.json.code]).toEqual([403, 'approval_required']);
    const v = await h.ok<OrderDTO>('kasa', 'POST', `/orders/${o.id}/items/${satir.id}/void`, { qty: 1, reason: 'Yanlış okutma', approverPin: PINS.mudur });
    expect(satirlar(v)).toEqual(['1× Cotton Pillow']);
    expect(v.total).toBe(189_000);
    const { db, schema } = await import('../server/db/client');
    const kayit = db.select().from(schema.auditLog).all().filter((e) => e.action === 'item.void' && e.orderId === o.id);
    expect(kayit.map((e) => [e.approverId != null, e.amount])).toEqual([[true, 189_000]]);
    // Kalan satıra yeniden okutma adet ekler (iptal edilen parça ayrı satırda kalır)
    const s = (await okut(o.id, '6001234500012')).json as OrderDTO;
    expect(satirlar(s)).toEqual(['2× Cotton Pillow']);
  });

  it('indirim sınırı sunucuda: kasiyerin sınırını aşan satış indirimi yetkili onayı ister', async () => {
    const o = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah' });
    await okut(o.id, '6001234500012');
    const r = await h.call<{ code: string }>('kasa', 'POST', `/orders/${o.id}/discount`, { type: 'percent', value: 90, reason: 'Sezon sonu' });
    expect(r.status).toBe(403);
    expect(['approval_required', 'approval_forbidden']).toContain(r.json.code);
    const sonra = await h.ok<OrderDTO>('kasa', 'GET', `/orders/${o.id}`);
    expect(sonra.total).toBe(189_000);
  });

  it('istemcinin tutarına güvenilmez: ödeme sunucunun toplamıyla kapanır, M-Pesa işlem koduyla', async () => {
    const o = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah' });
    await okut(o.id, '6001234500012');
    const d = (await okut(o.id, '6001234500012')).json as OrderDTO;
    expect(d.total).toBe(378_000);
    expect(mpesa).not.toBe('');
    const az = (await h.ok<{ order: OrderDTO }>('kasa', 'POST', `/orders/${o.id}/payments`, { methodId: mpesa, amount: 100_000, reference: 'SLK4H7Q2XA' })).order;
    expect([az.status, az.total - az.paid]).toEqual(['acik', 278_000]);
    const tam = (await h.ok<{ order: OrderDTO; closed: boolean }>('kasa', 'POST', `/orders/${o.id}/payments`, { methodId: mpesa, amount: 278_000, reference: 'SLK4H7Q2XB' })).order;
    expect(tam.status).toBe('kapali');
    // Kör kasada kapanan satışın ödemeleri kasiyere gelmez: patron okur
    expect((await h.ok<OrderDTO>('patron', 'GET', `/orders/${o.id}`)).payments.map((p) => p.reference)).toEqual(['SLK4H7Q2XA', 'SLK4H7Q2XB']);
    // Kapanmış satışa okutma yazılmaz
    const sonra = await h.call<{ code: string }>('kasa', 'POST', `/orders/${o.id}/items/${tam.items[0]!.id}/adet`, { ekle: 1 });
    expect(sonra.status).toBe(409);
  });

  it('adet ucunun gövdesi: 1 ile 98 arası tam sayı', async () => {
    const o = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah' });
    const d = (await okut(o.id, '6001234500012')).json as OrderDTO;
    for (const ekle of [0, -1, 1.5, 99]) expect((await h.call('kasa', 'POST', `/orders/${o.id}/items/${d.items[0]!.id}/adet`, { ekle })).status, String(ekle)).toBe(422);
  });

  it('kasada gizli ürün satılmaz: kalem eklemede ve satırın adedinde 409 gizli_urun, hiçbir şey yazılmaz; satırdaki kalem ödenir', async () => {
    const { db, schema } = await import('../server/db/client');
    const vazo = (await h.ok<{ id: string }>('patron', 'POST', '/admin/products', { categoryId: kat, kdvRate: 16, name: 'Glass Vase', price: 99_000, barcode: '6001234500036', hidden: true })).id;
    const o = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah' });
    const d = (await okut(o.id, '6001234500012')).json as OrderDTO;
    const satir = d.items[0]!;
    // Satıra okutulduktan sonra başka cihazda gizlenen ürün
    await h.ok('patron', 'PATCH', `/admin/products/${id.yastik}`, { hidden: true });
    const dokum = () => JSON.stringify([db.select().from(schema.orders).all(), db.select().from(schema.orderItems).all(), db.select().from(schema.products).all(), db.select().from(schema.auditLog).all()]);
    const once = dokum();
    type Hata = { code: string; error: string; urun?: string };
    const ekle = await h.call<Hata>('kasa', 'POST', `/orders/${o.id}/items`, { items: [{ productId: vazo, qty: 1 }] });
    // İleti sözlükten (Türkçesi), ürünün adı yanıtta da: istemci etkin dilde kurar (`hata.gizli_urun`)
    expect([ekle.status, ekle.json.code, ekle.json.error, ekle.json.urun]).toEqual([409, 'gizli_urun', tr['hata.gizli_urun'].replace('{urun}', 'Glass Vase'), 'Glass Vase']);
    etkinDiliKur('en');
    try {
      expect(errorMessage(new ApiError(409, ekle.json.error, ekle.json.code, ekle.json))).toBe('Glass Vase is hidden at the register and can’t be sold. Unhide it in Admin › Products');
    } finally {
      etkinDiliKur('tr');
    }
    const adet = await h.call<Hata>('kasa', 'POST', `/orders/${o.id}/items/${satir.id}/adet`, { ekle: 1 });
    expect([adet.status, adet.json.code, adet.json.urun]).toEqual([409, 'gizli_urun', 'Cotton Pillow']);
    // Yetkili de satamaz; aynı istekteki görünen ürün de yazılmaz (tek işlem)
    const karma = await h.call<Hata>('patron', 'POST', `/orders/${o.id}/items`, { items: [{ productId: id.kumas, qty: 1 }, { productId: id.yastik, qty: 1 }] });
    expect([karma.status, karma.json.code, karma.json.urun]).toEqual([409, 'gizli_urun', 'Cotton Pillow']);
    expect(dokum()).toBe(once);
    // Satırdaki kalem olduğu gibi ödenir (menüden kaldırılan ürünün kuralı gibi)
    const odendi = (await h.ok<{ order: OrderDTO }>('kasa', 'POST', `/orders/${o.id}/payments`, { methodId: mpesa, amount: d.total, reference: 'SLK4H7Q2XC' })).order;
    expect([odendi.status, satirlar(odendi)]).toEqual(['kapali', ['1× Cotton Pillow']]);
    // Gizleme kalkınca yeniden satılır
    await h.ok('patron', 'PATCH', `/admin/products/${id.yastik}`, { hidden: false });
    const yeni = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah' });
    await okut(yeni.id, '6001234500012');
    expect(satirlar((await okut(yeni.id, '6001234500012')).json as OrderDTO)).toEqual(['2× Cotton Pillow']);
  });
});
