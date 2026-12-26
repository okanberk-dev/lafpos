import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { BootstrapDTO, OrderDTO } from '@shared/types';
import { startApp, type Harness } from './harness';

/**
 * Tarayıcı demosunun mağaza çeşidi (KP-25a; demo/magaza-senaryosu.ts): boş kafe kurulumu panelden kurulan bir mağazaya
 * döner, ilk gün gerçek uçlardan girilir. Satış, iade ve gün sonu bu günle denenebilmeli. "sqljs" projesinde demodaki
 * veritabanıyla da koşar
 */
let h: Harness;
let boot: BootstrapDTO;
let kullanicilar: { role: string; name: string; pin: string }[];

beforeAll(async () => {
  // Demonun kasası gibi şubesiz başlar: şube kimliğini kurulum yazar
  h = await startApp({}, { branch: null });
  const { magazayiKur, seedMagazaGunu, magazaKullanicilari } = await import('../demo/magaza-senaryosu');
  await magazayiKur();
  const { createApp } = await import('../server/app');
  const app = createApp();
  await seedMagazaGunu((req) => app.fetch(req));
  kullanicilar = magazaKullanicilari();
  for (const u of kullanicilar) await h.login(u.role, u.pin);
  boot = await h.acilis('patron');
});

afterAll(() => h.cleanup());

describe('mağaza demosu: kurulum', () => {
  it('perakende profili, şilin ve İngilizce; şube ve işletme adı uydurma', async () => {
    expect(boot.profil).toMatchObject({ isTuru: 'perakende', paraBirimi: 'KES', dil: 'en' });
    expect((await h.ok<{ branchId: string }>('patron', 'GET', '/admin/settings')).branchId).toBe('demo-magaza');
    expect(boot.settings.businessName).toBe('Sample Home Store');
  });

  it('ödeme türleri profilden; kafenin menüsü yok, mağazanın kataloğu barkodlu', () => {
    expect(boot.paymentMethods.map((m) => m.name)).toEqual(['Cash', 'Card', 'M-Pesa']);
    const urunler = boot.products.filter((p) => p.active !== false);
    expect(urunler).toHaveLength(13);
    expect(urunler.some((p) => p.name === 'Latte' || p.name === 'Türk Kahvesi')).toBe(false);
    // Mağaza içi barkod aralığı (20…): gerçek bir ürünün kodu değil
    for (const p of urunler) expect(p.barcode).toMatch(/^20\d{11}$/);
  });

  it('bir ürünün son bilinen yeri yazar, öbürlerinde alan yok', () => {
    expect(boot.products.filter((p) => 'shelf' in p).map((p) => [p.name, p.shelf])).toEqual([['Bath Towel 70x140', 'Shelf 3 · Back room: R1, R4']]);
  });

  it('girilebilen hesaplar açık hesaplarla aynı, İngilizce adlarıyla; garson ve bar ekranının hesabı kapalı', async () => {
    expect(kullanicilar.map((u) => `${u.role}:${u.name}`)).toEqual(['patron:Owner', 'mudur:Manager', 'kasiyer:Cashier']);
    for (const pin of ['2222', '3333']) expect((await h.call('', 'POST', '/auth/login', { pin })).status).toBe(401);
  });
});

describe('mağaza demosu: ilk gün', () => {
  it('gün açık (Z 1); nakit, kart ve M-Pesa ile beş satış kapanmış, açık satış yok', async () => {
    expect(boot.day?.zNo).toBe(1);
    const gun = boot.day!.date;
    const ozet = await h.ok<{ receipts: number; netSales: number }>('patron', 'GET', `/reports/summary?from=${gun}&to=${gun}`);
    expect(ozet.receipts).toBe(5);
    expect(ozet.netSales).toBeGreaterThan(0);
    const acik = await h.ok<{ orders: unknown[] }>('patron', 'GET', '/cash/open-orders');
    expect(acik.orders).toEqual([]);
  });

  it('satış, iade ve gün sonu: iade beklenen nakdi düşürür, gün beklenen nakitle kapanır', async () => {
    const urun = boot.products.find((p) => p.name === 'Cotton Pillow 50x70')!;
    const cash = boot.paymentMethods.find((m) => m.name === 'Cash')!;
    const o = await h.ok<OrderDTO>('kasiyer', 'POST', '/orders', { type: 'tezgah' });
    const dolu = await h.ok<OrderDTO>('kasiyer', 'POST', `/orders/${o.id}/items`, { items: [{ productId: urun.id, qty: 1 }] });
    await h.ok('kasiyer', 'POST', `/orders/${o.id}/payments`, { methodId: cash.id, amount: dolu.total });
    const once = await h.ok<{ summary: { expectedCash: number } }>('mudur', 'GET', '/cash/day');
    // Bugünün fişi Siparişler › kapananlardan iade edilir (İade ekranı önceki günlerin fişi içindir)
    await h.ok('patron', 'POST', `/orders/${o.id}/refund-items`, { items: [{ itemId: dolu.items[0].id, qty: 1 }], reason: 'Customer changed mind', expectTotal: dolu.total });
    const sonra = await h.ok<{ summary: { expectedCash: number } }>('mudur', 'GET', '/cash/day');
    expect(sonra.summary.expectedCash).toBe(once.summary.expectedCash - dolu.total);
    await h.ok('mudur', 'POST', '/cash/day/close', { countedCash: sonra.summary.expectedCash });
    const kapali = await h.acilis('patron');
    expect(kapali.day).toBeFalsy();
  });
});
