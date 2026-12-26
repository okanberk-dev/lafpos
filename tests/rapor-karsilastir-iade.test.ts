import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { KiyasYaniti } from '@shared/rapor-kiyas';
import type { OrderDTO } from '@shared/types';
import { type Harness, PINS, startApp } from './harness';

/**
 * Karşılaştır'ın kesiminden (14:00) sonra değişen satışlar: kalem iadesi kalanı asıl ödemenin saatiyle yeniden yazar
 * (server/services/orders.ts `refundItems`), tam iade yazmaz. Kural: kesimden sonra iptal edilen ödeme ve kalem kıyasta
 * hiç yoktur (ne satış ne iptal ne iade), ödeme türleri aynı sayfanın cirosunu tutar. 3 Kasım 2026 salı ve 10 Kasım
 */
let h: Harness;
const A = '2026-11-03';
const B = '2026-11-10';
const at = (gun: string, saat: string) => vi.setSystemTime(new Date(`${gun}T${saat}+03:00`));
const girisler = async () => {
  for (const [who, pin] of Object.entries(PINS)) await h.login(who, pin);
};
const adisyon = async (qty: number) => {
  const o = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah', reuse: null });
  return h.ok<OrderDTO>('kasa', 'POST', `/orders/${o.id}/items`, { items: [{ productId: h.boot.products.find((p) => p.name === 'Türk Kahvesi')!.id, qty }] });
};
const ode = (o: OrderDTO, ad: string) => h.ok<OrderDTO>('kasa', 'POST', `/orders/${o.id}/payments`, { methodId: h.boot.paymentMethods.find((m) => m.name === ad)!.id, amount: o.total });
const iade = (o: OrderDTO, qty: number) => h.ok('mudur', 'POST', `/orders/${o.id}/refund-items`, { items: [{ itemId: o.items[0]!.id, qty }], reason: 'Beğenmedi' });
const kiyasla = (rapor: string) => h.ok<KiyasYaniti>('patron', 'GET', `/reports/kiyas?rapor=${rapor}&kiyas=hafta&from=${B}&to=${B}`);
const satir = (y: KiyasYaniti, bolum: string, key: string) => y.bolumler[bolum]!.satirlar.find((s) => s.key === key);
const fiyat = () => h.boot.products.find((p) => p.name === 'Türk Kahvesi')!.price;

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  at(A, '08:00:00');
  h = await startApp();
  await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
  at(A, '10:00:00');
  const kismi = await adisyon(3);
  await ode(kismi, 'Nakit');
  await ode(await adisyon(2), 'Nakit');
  const tam = await adisyon(4);
  await ode(tam, 'Kredi kartı');
  // Kesimden önce bir kez, kesimden sonra bir kez daha iade edilen satış
  const iki = await adisyon(5);
  await ode(iki, 'Multinet');
  at(A, '12:00:00');
  await iade(iki, 1);
  const acik = await adisyon(2);
  at(A, '18:00:00');
  await girisler();
  await iade(kismi, 1);
  await iade(tam, 4);
  await iade(iki, 1);
  const iptalli = await h.ok<OrderDTO>('mudur', 'POST', `/orders/${acik.id}/items/${acik.items[0]!.id}/void`, { qty: 1, reason: 'Yanlış giriş' });
  await ode(iptalli, 'Nakit');
  at(A, '22:00:00');
  await girisler();
  await h.ok('patron', 'POST', '/cash/day/close', { countedCash: 0 });
  at(B, '08:00:00');
  await girisler();
  await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
  at(B, '14:00:00');
}, 120_000);
afterAll(() => {
  vi.useRealTimers();
  h?.cleanup();
});

describe('kesimden sonra iade', () => {
  it('kalem iadesi: yeniden yazılan ödeme varken asıl ödeme geri gelmez; ödeme türleri ciroyu tutar', async () => {
    const y = await kiyasla('ciro');
    // 3 adedin 1'i geri verildi (kalan 2) + 2
    expect(satir(y, 'odeme', 'Nakit')).toMatchObject({ kiyas: 4 * fiyat(), kiyasAdet: 2 });
    const ciro = satir(y, 'ozet', 'ciro')!.kiyas!;
    expect(ciro).toBe(7 * fiyat());
    expect(y.bolumler.odeme!.satirlar.reduce((a, s) => a + s.kiyas!, 0)).toBe(ciro);
  });

  it('tam iade kalan yazmaz: satışı ciroda olmayan ödeme, ödeme türlerinde de yok', async () => {
    const y = await kiyasla('ciro');
    expect(satir(y, 'odeme', 'Kredi kartı')).toBeUndefined();
    expect((await kiyasla('urunler')).bolumler.urun!.toplam).toMatchObject({ kiyas: 7 * fiyat(), kiyasAdet: 7 });
  });

  it('ödeme iptalleri: yalnız kesimden önceki iade, net tutarıyla; akşam hepsi', async () => {
    // Saat 12:00'deki iadenin kalanı 18:00'de yeniden iptal edildi: ilk iadenin neti yine 1 adet
    expect(satir(await kiyasla('iade'), 'ozet', 'tutar')).toMatchObject({ kiyas: fiyat() });
    at(B, '20:00:00');
    try {
      expect(satir(await kiyasla('iade'), 'ozet', 'tutar')).toMatchObject({ kiyas: 7 * fiyat() });
    } finally {
      at(B, '14:00:00');
    }
  });
});

describe('kesimden sonra kalem iptali', () => {
  it('14:00’te açık duran adisyonun 18:00’de iptal edilen kalemi kıyasta ne satış ne iptal', async () => {
    const [iptal, ciro, adisyonlar] = [await kiyasla('iptal'), await kiyasla('ciro'), await kiyasla('adisyon')];
    // İptal listesinde yalnız kesimden önceki iptal (12:00'deki iadenin kalemi)
    expect(satir(iptal, 'ozet', 'kayit')).toMatchObject({ kiyas: 1 });
    expect(satir(iptal, 'ozet', 'tutar')).toMatchObject({ kiyas: fiyat() });
    expect(satir(ciro, 'dokum', 'iptal')).toMatchObject({ kiyas: fiyat() });
    expect(satir(ciro, 'ozet', 'ciro')).toMatchObject({ kiyas: 7 * fiyat() });
    // Adisyonlar yalnız kapananları sayar: 14:00'te açık duran ve 18:00'de tamamı iade edilen yok
    expect(satir(adisyonlar, 'ozet', 'liste')).toMatchObject({ kiyas: 3 });
    // İptalin olduğu saat geçilince kıyasa girer: rakam sessizce değişmez, kesimin saati ekranda yazar
    at(B, '20:00:00');
    try {
      // 12:00 1 adet, 18:00 iadeleri 1 + 4 + 1 adet, açık adisyonun iptali 1 adet
      expect(satir(await kiyasla('iptal'), 'ozet', 'tutar')).toMatchObject({ kiyas: 8 * fiyat() });
      // Açık duran adisyon da kapandı: kalan 1 adet ciroda
      expect(satir(await kiyasla('ciro'), 'ozet', 'ciro')).toMatchObject({ kiyas: 8 * fiyat() });
    } finally {
      at(B, '14:00:00');
    }
  });
});
