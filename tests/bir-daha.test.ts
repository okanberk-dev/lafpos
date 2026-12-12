import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { en, tr } from '@shared/dil';
import type { OrderDTO, OrderItemDTO, ProductDTO } from '@shared/types';
import { birDahaSatiri } from '../src/lib/bir-daha';
import { type Harness, PINS, startApp } from './harness';

/**
 * Gönderilmiş kalemin "Bir daha"sı (SEC-4): kalem penceresinin en üstündeki düğme aynı ürün, boy, seçenek ve notla
 * bir adedi gönderilmemişlere ekler; sunucu satırı aynı seçenek ve fiyatla yazar. Aynısıyla yinelenemeyen kalemde
 * (elle fiyat, açık fiyat, servis kalemi, ürünsüz satır, gizli ya da menüden kalkmış ürün, boyu değişen ürün) düğme yok;
 * tükenen üründe kapalı.
 */
let h: Harness;
beforeAll(async () => {
  h = await startApp();
  await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
});
afterAll(() => h.cleanup());

const src = (file: string) => readFileSync(new URL(`../src/pages/order/${file}`, import.meta.url), 'utf8');
const urun = (ad: string) => h.boot.products.find((p) => p.name === ad)!;
const boot = (over: (p: ProductDTO) => Partial<ProductDTO>, id: string) => ({ products: h.boot.products.map((p) => (p.id === id ? { ...p, ...over(p) } : p)) });

describe('sunucudan dönen kalemden satır', () => {
  it('boy, seçilen seçenek ve not aynen gider; sunucu ikinci kalemi aynı seçenek ve fiyatla yazar', async () => {
    const latte = urun('Latte');
    expect(latte.priceL).not.toBeNull();
    const bardak = h.boot.optionGroups.find((g) => g.name === 'Bardak')!;
    const karton = bardak.items.find((i) => i.name === 'Karton bardak')!;
    let o = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah' });
    o = await h.ok<OrderDTO>('kasa', 'POST', `/orders/${o.id}/items`, { items: [{ productId: latte.id, size: 'L', qty: 3, options: [{ itemId: karton.id }], note: 'az köpüklü' }] });
    const ilk = o.items[0];
    expect(ilk.options.map((x) => x.itemId)).toContain(karton.id);

    const again = birDahaSatiri(h.boot, ilk)!;
    expect(again.tukendi).toBe(false);
    expect(again.product.id).toBe(latte.id);
    // Adet hep bir: üç adetlik kalemin "bir daha"sı bir adettir
    expect(again.line).toEqual({ productId: latte.id, size: 'L', qty: 1, options: ilk.options.map((x) => ({ itemId: x.itemId, qty: x.qty })), note: 'az köpüklü' });

    o = await h.ok<OrderDTO>('kasa', 'POST', `/orders/${o.id}/items`, { items: [again.line] });
    const yeni = o.items.find((i) => i.id !== ilk.id)!;
    expect(yeni).toMatchObject({ productId: latte.id, size: 'L', qty: 1, note: 'az köpüklü', unitPrice: ilk.unitPrice, basePrice: ilk.basePrice, optionsText: ilk.optionsText });
    expect(yeni.options.map((x) => x.itemId).sort()).toEqual(ilk.options.map((x) => x.itemId).sort());
  });

  it('seçeneksiz eklenen kalemde sunucunun yazdığı varsayılan seçenek de gider; zorunlu seçim (şeker) korunur', async () => {
    const kahve = urun('Türk Kahvesi');
    const seker = h.boot.optionGroups.find((g) => g.name === 'Şeker' && g.required)!;
    const sade = seker.items.find((i) => i.name === 'Sade')!;
    let o = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah' });
    o = await h.ok<OrderDTO>('kasa', 'POST', `/orders/${o.id}/items`, { items: [{ productId: kahve.id, size: 'M', qty: 1, options: [{ itemId: sade.id }] }] });
    const ilk = o.items[0];
    const again = birDahaSatiri(h.boot, ilk)!;
    expect(again.line.options).toContainEqual({ itemId: sade.id, qty: 1 });
    expect(again.line.note).toBe('');
    o = await h.ok<OrderDTO>('kasa', 'POST', `/orders/${o.id}/items`, { items: [again.line] });
    const yeni = o.items.find((i) => i.id !== ilk.id)!;
    expect(yeni.options.find((x) => x.groupId === seker.id)?.itemId).toBe(sade.id);
    expect(yeni.unitPrice).toBe(ilk.unitPrice);
  });

  it('fiyatı elle girilmiş kalem yinelenmez: aynı fiyat yeniden yetki ister, menü fiyatıyla sessizce eklenmez', async () => {
    const latte = urun('Latte');
    let o = await h.ok<OrderDTO>('patron', 'POST', '/orders', { type: 'tezgah' });
    o = await h.ok<OrderDTO>('patron', 'POST', `/orders/${o.id}/items`, { items: [{ productId: latte.id, size: 'M', qty: 1, priceOverride: latte.price - 1000 }] });
    expect(o.items[0].unitPrice).toBe(latte.price - 1000);
    expect(birDahaSatiri(h.boot, o.items[0])).toBeNull();
    // Menü fiyatıyla aynı tutar elle yazıldıysa fark yok: yinelenir
    o = await h.ok<OrderDTO>('patron', 'POST', `/orders/${o.id}/items`, { items: [{ productId: latte.id, size: 'M', qty: 1, priceOverride: latte.price }] });
    expect(birDahaSatiri(h.boot, o.items.find((i) => i.unitPrice === latte.price)!)).not.toBeNull();
  });

  it('iptal edilen kalem ve servis kalemi yinelenmez', async () => {
    const latte = urun('Latte');
    let o = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah' });
    o = await h.ok<OrderDTO>('kasa', 'POST', `/orders/${o.id}/items`, { items: [{ productId: latte.id, size: 'M', qty: 1 }] });
    o = await h.ok<OrderDTO>('kasa', 'POST', `/orders/${o.id}/items/${o.items[0].id}/void`, { reason: 'Yanlış giriş', approverPin: PINS.mudur });
    expect(o.items[0].voided).toBe(true);
    expect(birDahaSatiri(h.boot, o.items[0])).toBeNull();

    const servis = h.boot.products.find((p) => p.isService && p.price > 0)!;
    let s = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah' });
    s = await h.ok<OrderDTO>('kasa', 'POST', `/orders/${s.id}/items`, { items: [{ productId: servis.id, size: 'TEK', qty: 1 }] });
    expect(s.items[0].isService).toBe(true);
    expect(birDahaSatiri(h.boot, s.items[0])).toBeNull();
  });
});

describe('ürünün bugünkü durumu', () => {
  let item: OrderItemDTO;
  let latte: ProductDTO;
  beforeAll(async () => {
    latte = urun('Latte');
    let o = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah' });
    o = await h.ok<OrderDTO>('kasa', 'POST', `/orders/${o.id}/items`, { items: [{ productId: latte.id, size: 'M', qty: 1 }] });
    item = o.items[0];
  });

  it('tükenen üründe düğme kapalı gelir (satır döner, tukendi işaretli)', () => {
    expect(birDahaSatiri(boot(() => ({ active: false }), latte.id), item)).toMatchObject({ tukendi: true });
  });

  it("POS'ta gizli, şubenin menüsünden kaldırılmış ya da listede olmayan üründe düğme yok", () => {
    expect(birDahaSatiri(boot(() => ({ hidden: true }), latte.id), item)).toBeNull();
    expect(birDahaSatiri(boot(() => ({ extRemovedAt: 1 }), latte.id), item)).toBeNull();
    expect(birDahaSatiri({ products: h.boot.products.filter((p) => p.id !== latte.id) }, item)).toBeNull();
    expect(birDahaSatiri(h.boot, { ...item, productId: null })).toBeNull();
  });

  it('açık fiyatlı üründe (fiyatı 0) düğme yok: fiyat her seferinde sorulur', () => {
    expect(birDahaSatiri(boot(() => ({ price: 0 }), latte.id), item)).toBeNull();
  });

  it('boyu artık olmayan kalemde düğme yok: ürün tek boya indiyse ya da tek boylu ürün iki boya çıktıysa', () => {
    expect(item.size).toBe('M');
    expect(birDahaSatiri(boot(() => ({ priceL: null }), latte.id), item)).toBeNull();
    expect(birDahaSatiri(h.boot, { ...item, size: 'TEK' })).toBeNull();
    expect(birDahaSatiri(h.boot, { ...item, size: 'L' })?.line.size).toBe('L');
  });

  it('happy hour ile yazılmış kalem elle fiyatlı sayılmaz; ikram ve indirim yinelenmeyi engellemez', () => {
    expect(birDahaSatiri(h.boot, { ...item, happyHour: true, unitPrice: item.unitPrice - 500 })).not.toBeNull();
    expect(birDahaSatiri(h.boot, { ...item, complimentary: true, compKind: 'ikram' })).not.toBeNull();
    expect(birDahaSatiri(h.boot, { ...item, discount: 1000 })).not.toBeNull();
  });
});

describe('ekran (kaynak) ve sözlük', () => {
  const cart = src('CartPanel.tsx');

  it('düğme kalem penceresinin en üstünde, yalnız sipariş alınabilen adisyonda; sepete ekler ve pencereyi kapatır', () => {
    // Paket platformunun siparişinde de yok: sunucu oraya kalem eklenmesini reddeder (`platform_order`)
    expect(cart).toContain('const again = canNote && !order.platform ? birDahaSatiri(boot, item) : null;');
    expect(cart).toContain('cart.add(order.id, again.line);');
    expect(cart).toContain('disabled={again.tukendi}');
    // En üstte: ikramdan önce
    expect(cart.indexOf("title={t('adisyon.birDaha')}")).toBeGreaterThan(0);
    expect(cart.indexOf("title={t('adisyon.birDaha')}")).toBeLessThan(cart.indexOf('title="İkram et"'));
  });

  it('metinler sözlükten, iki dilde', () => {
    expect(tr['adisyon.birDaha']).toBe('Bir daha');
    for (const k of ['adisyon.birDaha', 'adisyon.birDaha.ipucu', 'adisyon.birDaha.tukendi'] as const) {
      expect(tr[k]).toBeTruthy();
      expect(en[k]).toBeTruthy();
      // Başlıkta ve ipucunda sonda nokta yok
      expect(tr[k].endsWith('.')).toBe(false);
      expect(en[k]!.endsWith('.')).toBe(false);
    }
  });
});
