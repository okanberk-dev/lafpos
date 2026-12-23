import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { en, tr } from '@shared/dil';
import type { BootstrapDTO, OptionGroupDTO, OrderDTO, OrderItemDTO, ProductDTO } from '@shared/types';
import { birDahaSatiri } from '../src/lib/bir-daha';
import { pendingProblem, sendableOptions } from '../src/lib/boot';
import { type Harness, PINS, startApp } from './harness';

/**
 * Gönderilmiş kalemin "Bir daha"sı (SEC-4): kalem penceresinin en üstündeki düğme aynı ürün, boy, seçenek ve notla
 * bir adedi gönderilmemişlere ekler; sunucu satırı aynı seçenek ve fiyatla yazar. Aynısıyla yinelenemeyen kalemde
 * (elle fiyat, açık fiyat, servis kalemi, ürünsüz satır, gizli ya da menüden kalkmış ürün, boyu değişen ürün, seçeneği
 * kalkan, seçimi grubun bugünkü sınırını aşan ya da zorunlu seçimi eksik kalem) düğme yok; tükenen ürün ya da seçenekte
 * kapalı. Sunucunun reddedeceği satır
 * sepete girmez: Gönder'in 409 ya da 400'ü o gönderimdeki bütün bekleyen satırları takardı.
 */
let h: Harness;
beforeAll(async () => {
  h = await startApp();
  await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
});
afterAll(() => h.cleanup());

const src = (file: string) => readFileSync(new URL(`../src/pages/order/${file}`, import.meta.url), 'utf8');
const urun = (ad: string) => h.boot.products.find((p) => p.name === ad)!;
const boot = (over: (p: ProductDTO) => Partial<ProductDTO>, id: string) => ({
  products: h.boot.products.map((p) => (p.id === id ? { ...p, ...over(p) } : p)),
  optionGroups: h.boot.optionGroups,
});
/** Açılış verisinin seçenek grupları değişmiş hali (`over` null dönerse grup yok: kapandı) */
const gruplar = (over: (g: OptionGroupDTO) => OptionGroupDTO | null, products = h.boot.products) => ({
  products,
  optionGroups: h.boot.optionGroups.map(over).filter((g): g is OptionGroupDTO => !!g),
});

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
    expect(birDahaSatiri(boot(() => ({ active: false }), latte.id), item)).toMatchObject({ tukendi: true, tukenenSecenek: null });
  });

  it("POS'ta gizli, şubenin menüsünden kaldırılmış ya da listede olmayan üründe düğme yok", () => {
    expect(birDahaSatiri(boot(() => ({ hidden: true }), latte.id), item)).toBeNull();
    expect(birDahaSatiri(boot(() => ({ extRemovedAt: 1 }), latte.id), item)).toBeNull();
    expect(birDahaSatiri({ products: h.boot.products.filter((p) => p.id !== latte.id), optionGroups: h.boot.optionGroups }, item)).toBeNull();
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

describe('seçeneklerin bugünkü durumu: sunucunun reddedeceği satır sepete girmez', () => {
  // Latte L, açıkça Karton bardak; ikinci kalem seçeneksiz eklendi, sunucu Bardak grubunun varsayılanını (Cam) yazdı
  let item: OrderItemDTO;
  let varsayilanli: OrderItemDTO;
  let orderId: string;
  let latte: ProductDTO;
  let bardak: OptionGroupDTO;
  const secenek = (ad: string) => bardak.items.find((i) => i.name === ad)!;
  const ekle = (line: object) => h.call<{ code?: string }>('kasa', 'POST', `/orders/${orderId}/items`, { items: [line] });
  beforeAll(async () => {
    latte = urun('Latte');
    bardak = h.boot.optionGroups.find((g) => g.name === 'Bardak')!;
    expect(latte.optionGroupIds).toContain(bardak.id);
    let o = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah' });
    orderId = o.id;
    o = await h.ok<OrderDTO>('kasa', 'POST', `/orders/${o.id}/items`, { items: [{ productId: latte.id, size: 'L', qty: 1, options: [{ itemId: secenek('Karton bardak').id }] }] });
    item = o.items[0];
    o = await h.ok<OrderDTO>('kasa', 'POST', `/orders/${o.id}/items`, { items: [{ productId: latte.id, size: 'M', qty: 1 }] });
    varsayilanli = o.items.find((i) => i.id !== item.id)!;
    expect(varsayilanli.options.map((x) => x.itemId)).toContain(secenek('Cam bardak').id);
  });

  it('seçenekleri bugün de geçerli kalem yinelenir; isteğe bağlı grubun tükenen varsayılanı (Cam bardak) engel değil', async () => {
    expect(birDahaSatiri(h.boot, item)).toMatchObject({ tukendi: false, tukenenSecenek: null });
    expect(birDahaSatiri(h.boot, varsayilanli)).toMatchObject({ tukendi: false, tukenenSecenek: null });
    // Cam bardak tükendi: sunucu seçimsiz gruba yazmaz; satır yine gider, gönderim tükenen varsayılanı çıkarır
    const camTukendi = gruplar((g) => (g.id === bardak.id ? { ...g, items: g.items.map((i) => ({ ...i, soldOut: i.name === 'Cam bardak' })) } : g));
    const again = birDahaSatiri(camTukendi, varsayilanli)!;
    expect(again).toMatchObject({ tukendi: false, tukenenSecenek: null });
    await h.ok('kasa', 'POST', `/option-items/${secenek('Cam bardak').id}/sold-out`, { soldOut: true });
    try {
      const b = await h.ok<BootstrapDTO>('kasa', 'GET', '/bootstrap');
      expect(birDahaSatiri(b, varsayilanli)).toMatchObject({ tukendi: false });
      const res = await ekle({ ...again.line, options: sendableOptions(b, again.line.productId, again.line.options) });
      expect(res.status).toBe(200);
    } finally {
      await h.ok('kasa', 'POST', `/option-items/${secenek('Cam bardak').id}/sold-out`, { soldOut: false });
    }
  });

  it('kalemin seçtiği seçenek tükendiyse düğme kapalı, ipucu seçeneğin adı; sepete girse sunucu 409 ile reddederdi', async () => {
    const karton = secenek('Karton bardak');
    await h.ok('kasa', 'POST', `/option-items/${karton.id}/sold-out`, { soldOut: true });
    try {
      const b = await h.ok<BootstrapDTO>('kasa', 'GET', '/bootstrap');
      const again = birDahaSatiri(b, item)!;
      expect(again).toMatchObject({ tukendi: true, tukenenSecenek: 'Karton bardak' });
      // Düğmenin kapalı tuttuğu satır gönderilseydi: 409, bütün gönderim takılırdı
      const res = await ekle({ ...again.line, options: sendableOptions(b, again.line.productId, again.line.options) });
      expect(res.status).toBe(409);
      expect(res.json.code).toBe('option_sold_out');
      // Ürünün kendisi de tükendiyse ipucu ürünü söyler
      const urunDe = { ...b, products: b.products.map((p) => (p.id === latte.id ? { ...p, active: false } : p)) };
      expect(birDahaSatiri(urunDe, item)).toMatchObject({ tukendi: true, tukenenSecenek: null });
    } finally {
      await h.ok('kasa', 'POST', `/option-items/${karton.id}/sold-out`, { soldOut: false });
    }
    // Satışa açılınca düğme yeniden açık
    expect(birDahaSatiri(await h.ok<BootstrapDTO>('kasa', 'GET', '/bootstrap'), item)).toMatchObject({ tukendi: false, tukenenSecenek: null });
  });

  it('kalemin seçeneği pasif yapıldıysa düğme yok; sepete girse sunucu 400 option_invalid ile reddederdi', async () => {
    const { db, schema } = await import('../server/db/client');
    const { eq } = await import('drizzle-orm');
    const karton = secenek('Karton bardak');
    db.update(schema.optionItems).set({ active: false }).where(eq(schema.optionItems.id, karton.id)).run();
    try {
      const b = await h.ok<BootstrapDTO>('kasa', 'GET', '/bootstrap');
      expect(b.optionGroups.find((g) => g.id === bardak.id)!.items.some((i) => i.id === karton.id)).toBe(false);
      expect(birDahaSatiri(b, item)).toBeNull();
      const res = await ekle({ productId: latte.id, size: 'L', qty: 1, options: item.options.map((o) => ({ itemId: o.itemId, qty: o.qty })), note: '' });
      expect(res.status).toBe(400);
      expect(res.json.code).toBe('option_invalid');
      // Varsayılanla yazılan öteki kalem etkilenmez
      expect(birDahaSatiri(b, varsayilanli)).toMatchObject({ tukendi: false });
    } finally {
      db.update(schema.optionItems).set({ active: true }).where(eq(schema.optionItems.id, karton.id)).run();
    }
  });

  it('seçeneği gruptan kaldırılan, grubu kapanan ya da grubu üründen çıkarılan kalemde düğme yok', () => {
    // Seçenek kaldırıldı (açılış verisinde yok)
    expect(birDahaSatiri(gruplar((g) => (g.id === bardak.id ? { ...g, items: g.items.filter((i) => i.name !== 'Karton bardak') } : g)), item)).toBeNull();
    // Grup kapandı
    expect(birDahaSatiri(gruplar((g) => (g.id === bardak.id ? null : g)), item)).toBeNull();
    expect(birDahaSatiri(gruplar((g) => (g.id === bardak.id ? null : g)), varsayilanli)).toBeNull();
    // Grup üründen çıkarıldı
    const urunsuz = h.boot.products.map((p) => (p.id === latte.id ? { ...p, optionGroupIds: p.optionGroupIds.filter((id) => id !== bardak.id) } : p));
    expect(birDahaSatiri(gruplar((g) => g, urunsuz), item)).toBeNull();
  });

  it('ürüne sonradan zorunlu grup bağlandıysa düğme yok: varsayılanı satışta olsa da (sunucu Orta\'yı sorulmadan yazardı), tükendiyse ya da yoksa', () => {
    const seker = h.boot.optionGroups.find((g) => g.name === 'Şeker' && g.required)!;
    const orta = seker.items.find((i) => i.isDefault && !i.soldOut)!;
    expect(orta).toBeTruthy();
    const bagli = h.boot.products.map((p) => (p.id === latte.id ? { ...p, optionGroupIds: [...p.optionGroupIds, seker.id] } : p));
    // Kalemde şeker seçimi yok: ızgaradan eklenen ürün bunu pencerede sorar (`needsChoice`), "Bir daha" sormadan göndermez
    expect(birDahaSatiri(gruplar((g) => g, bagli), item)).toBeNull();
    expect(birDahaSatiri(gruplar((g) => (g.id === seker.id ? { ...g, items: g.items.map((i) => ({ ...i, soldOut: i.isDefault })) } : g), bagli), item)).toBeNull();
    expect(birDahaSatiri(gruplar((g) => (g.id === seker.id ? { ...g, items: g.items.map((i) => ({ ...i, isDefault: false })) } : g), bagli), item)).toBeNull();
    // Kalem o grupta seçim yapmışsa yinelenir
    const sekerli: OrderItemDTO = { ...item, options: [...item.options, { ...item.options[0]!, groupId: seker.id, group: seker.name, groupKey: seker.extKey, itemId: orta.id, name: orta.name, code: orta.code, price: 0, qty: 1 }] };
    expect(birDahaSatiri(gruplar((g) => g, bagli), sekerli)).toMatchObject({ tukendi: false, tukenenSecenek: null });
  });
});

describe('seçenek sınırı kalem gönderildikten sonra düştü: sunucunun 400\'ü bütün gönderimi takmasın', () => {
  // Deneme ürünü: sayaçlı Ekstra (Ekstra shot en çok 3) ve çok seçimli Şurup (en çok 2). Yönetim ya da site menüsü
  // eşitlemesi sınırı düşürür, grubu tek seçimliğe çevirebilir
  const P = 'p-birdaha-sinir';
  const [SAYAC, COKLU] = ['g-birdaha-sayac', 'g-birdaha-coklu'];
  const [SHOT, VANILYA, KARAMEL] = ['i-birdaha-shot', 'i-birdaha-vanilya', 'i-birdaha-karamel'];
  let orderId: string;
  let shotlu: OrderItemDTO;
  let suruplu: OrderItemDTO;
  const kopya = (k: OrderItemDTO) => k.options.map((o) => ({ itemId: o.itemId, qty: o.qty }));
  const ekle = (k: OrderItemDTO) => h.call<{ code?: string }>('kasa', 'POST', `/orders/${orderId}/items`, { items: [{ productId: P, size: 'TEK', qty: 1, options: kopya(k) }] });
  const acilis = () => h.ok<BootstrapDTO>('kasa', 'GET', '/bootstrap');
  async function shotSiniri(maxQty: number) {
    const { db, schema } = await import('../server/db/client');
    const { eq } = await import('drizzle-orm');
    db.update(schema.optionItems).set({ maxQty }).where(eq(schema.optionItems.id, SHOT)).run();
  }
  async function surupGrubu(deger: { kind: 'single' | 'multi'; maxSelect: number }) {
    const { db, schema } = await import('../server/db/client');
    const { eq } = await import('drizzle-orm');
    db.update(schema.optionGroups).set(deger).where(eq(schema.optionGroups.id, COKLU)).run();
  }

  beforeAll(async () => {
    const { db, schema } = await import('../server/db/client');
    const category = db.select().from(schema.categories).all()[0]!;
    db.insert(schema.products).values({ id: P, categoryId: category.id, name: 'Bir daha deneme', price: 10000, kdvRate: 10, sort: 999 }).run();
    db.insert(schema.optionGroups)
      .values([
        { id: SAYAC, name: 'Ekstra', kind: 'counter', required: false, maxSelect: 1, sort: 1 },
        { id: COKLU, name: 'Şurup', kind: 'multi', required: false, maxSelect: 2, sort: 2 },
      ])
      .run();
    db.insert(schema.optionItems)
      .values([
        { id: SHOT, groupId: SAYAC, name: 'Ekstra shot', price: 500, maxQty: 3, sort: 0 },
        { id: VANILYA, groupId: COKLU, name: 'Vanilya', price: 300, sort: 0 },
        { id: KARAMEL, groupId: COKLU, name: 'Karamel', price: 300, sort: 1 },
      ])
      .run();
    db.insert(schema.productOptionGroups)
      .values([
        { productId: P, groupId: SAYAC, sort: 0 },
        { productId: P, groupId: COKLU, sort: 1 },
      ])
      .run();
    let o = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah' });
    orderId = o.id;
    o = await h.ok<OrderDTO>('kasa', 'POST', `/orders/${o.id}/items`, { items: [{ productId: P, size: 'TEK', qty: 1, options: [{ itemId: SHOT, qty: 3 }] }] });
    shotlu = o.items[0];
    o = await h.ok<OrderDTO>('kasa', 'POST', `/orders/${o.id}/items`, { items: [{ productId: P, size: 'TEK', qty: 1, options: [{ itemId: VANILYA }, { itemId: KARAMEL }] }] });
    suruplu = o.items.find((i) => i.id !== shotlu.id)!;
    expect(kopya(shotlu)).toEqual([{ itemId: SHOT, qty: 3 }]);
    expect(kopya(suruplu).map((x) => x.itemId).sort()).toEqual([KARAMEL, VANILYA].sort());
  });

  it('sınır içindeki kalemler yinelenir, sunucu kabul eder', async () => {
    const b = await acilis();
    for (const k of [shotlu, suruplu]) {
      expect(birDahaSatiri(b, k)).toMatchObject({ tukendi: false, tukenenSecenek: null });
      expect((await ekle(k)).status).toBe(200);
    }
  });

  it('sayaçlı seçeneğin en çok adedi düştü (3 shot, sınır 2): düğme yok, sepet satırı da işaretli; sunucu 400 option_invalid', async () => {
    await shotSiniri(2);
    try {
      const b = await acilis();
      const p = b.products.find((x) => x.id === P)!;
      expect(birDahaSatiri(b, shotlu)).toBeNull();
      expect(pendingProblem(b, p, kopya(shotlu))).toBe('Ekstra shot: en çok 2, düzenleyin');
      const res = await ekle(shotlu);
      expect(res.status).toBe(400);
      expect(res.json.code).toBe('option_invalid');
      // Şuruplu kalem etkilenmez
      expect(birDahaSatiri(b, suruplu)).toMatchObject({ tukendi: false });
    } finally {
      await shotSiniri(3);
    }
  });

  it('çok seçimli grubun en çok seçimi düştü ya da grup tek seçimliğe döndü: düğme yok; sunucu 400 option_invalid', async () => {
    const durumlar: [{ kind: 'single' | 'multi'; maxSelect: number }, string][] = [
      [{ kind: 'multi', maxSelect: 1 }, 'Şurup: en çok 1 seçim, düzenleyin'],
      [{ kind: 'single', maxSelect: 1 }, 'Şurup: tek seçim, düzenleyin'],
    ];
    for (const [deger, neden] of durumlar) {
      await surupGrubu(deger);
      try {
        const b = await acilis();
        const p = b.products.find((x) => x.id === P)!;
        expect(birDahaSatiri(b, suruplu)).toBeNull();
        expect(pendingProblem(b, p, kopya(suruplu))).toBe(neden);
        const res = await ekle(suruplu);
        expect(res.status).toBe(400);
        expect(res.json.code).toBe('option_invalid');
        // Shot'lu kalem etkilenmez
        expect(birDahaSatiri(b, shotlu)).toMatchObject({ tukendi: false });
      } finally {
        await surupGrubu({ kind: 'multi', maxSelect: 2 });
      }
    }
    // Sınır geri gelince düğme yeniden var
    expect(birDahaSatiri(await acilis(), suruplu)).toMatchObject({ tukendi: false });
  });
});

describe('ekran (kaynak) ve sözlük', () => {
  const cart = src('CartPanel.tsx');

  it('düğme kalem penceresinin en üstünde, yalnız sipariş alınabilen adisyonda; sepete ekler ve pencereyi kapatır', () => {
    // Paket platformunun siparişinde de yok: sunucu oraya kalem eklenmesini reddeder (`platform_order`)
    expect(cart).toContain('const again = canNote && !order.platform ? birDahaSatiri(boot, item) : null;');
    expect(cart).toContain('cart.add(order.id, again.line);');
    expect(cart).toContain('disabled={again.tukendi}');
    // Seçenek tükendiyse ipucu onun adını söyler
    expect(cart).toContain("t('adisyon.birDaha.secenekTukendi', { ad: again.tukenenSecenek })");
    // En üstte: ikramdan önce
    expect(cart.indexOf("title={t('adisyon.birDaha')}")).toBeGreaterThan(0);
    expect(cart.indexOf("title={t('adisyon.birDaha')}")).toBeLessThan(cart.indexOf("title={t('sepet.ikramEt')}"));
  });

  it('metinler sözlükten, iki dilde', () => {
    expect(tr['adisyon.birDaha']).toBe('Bir daha');
    for (const k of ['adisyon.birDaha', 'adisyon.birDaha.ipucu', 'adisyon.birDaha.tukendi', 'adisyon.birDaha.secenekTukendi'] as const) {
      expect(tr[k]).toBeTruthy();
      expect(en[k]).toBeTruthy();
      // Başlıkta ve ipucunda sonda nokta yok
      expect(tr[k].endsWith('.')).toBe(false);
      expect(en[k]!.endsWith('.')).toBe(false);
    }
    expect(tr['adisyon.birDaha.secenekTukendi'].replace('{ad}', 'Yulaf')).toBe('Yulaf tükendi');
  });
});
