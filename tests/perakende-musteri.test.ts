import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { etkinDiliKur } from '@shared/dil';
import type { OrderDTO } from '@shared/types';
import { MAGAZA_PROFILI } from '../scripts/olcum/katalog';
import { ApiError, errorMessage } from '../src/lib/api';
import { type Harness, PINS, startApp } from './harness';

/**
 * Satışa müşteri (KS15; KP-15b). Satış ekranının İşlemler › Müşteri seç'i yeni uç açmaz: adisyonun var olan ucu
 * (PATCH /api/orders/:id `customerId`; yetki `siparis.al`, onaysız). Kilitler: kapanmış satışa (409 `order_closed`) ve
 * mağazada bekleyen satışa (409 `bekleyen_satis`, iletisi müşteriye göre) müşteri bağlanmaz ve kaldırılmaz; reddedilen
 * istek hiçbir satır yazmaz. Kafede elle kalmış bekletme satırı hiçbir şeyi engellemez. Aynı telefonla ikinci müşteri
 * iletisi kafede eski gövdeyle, İngilizce mağazada anahtarı ve adıyla gelir.
 */

let h: Harness;
let client: typeof import('../server/db/client');
beforeAll(async () => {
  h = await startApp();
  client = await import('../server/db/client');
  await h.login('bar', '3333');
});
afterAll(() => {
  etkinDiliKur('tr');
  h.cleanup();
});

type Hata = { code: string; error: string; anahtar?: string; degerler?: Record<string, unknown> };
/** Bütün tabloların dökümü: reddedilen istek hiçbir satır yazmaz ve değiştirmez */
const dokum = () => {
  const adlar = client.db.all<{ name: string }>(sql.raw("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name"));
  return JSON.stringify(adlar.filter((a) => a.name !== 'sessions').map((a) => [a.name, client.db.all(sql.raw(`SELECT * FROM "${a.name}" ORDER BY rowid`))]));
};
const musteriBagla = (id: string, customerId: string | null, kim = 'kasa') => h.call<OrderDTO & Hata>(kim, 'PATCH', `/orders/${id}`, { customerId });
const yeniMusteri = (name: string, phone: string | null, kim = 'kasa') => h.call<{ id: string; name: string } & Hata>(kim, 'POST', '/customers', { name, phone });

describe('kafe kasasında (profil varsayılan)', () => {
  it('müşteri bağlanır ve kaldırılır; elle kalmış bekletme satırı engellemez; aynı telefonun iletisi eski gövdeyle', async () => {
    await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
    const latte = h.boot.products.find((p) => p.name.includes('Latte'))!;
    const o = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah' });
    await h.ok('kasa', 'POST', `/orders/${o.id}/items`, { items: [{ productId: latte.id, size: 'M', qty: 1 }] });
    const c = await yeniMusteri('Ayşe Yılmaz', '0532 111 22 33');
    expect(c.status).toBe(200);
    // Aynı telefon: gövde KS15 öncesindeki gibi yalnız ileti ve kod (anahtar yok)
    const ikinci = await yeniMusteri('Ayşe Y.', '5321112233');
    expect([ikinci.status, ikinci.json]).toEqual([409, { error: 'Bu telefon Ayşe Yılmaz adına kayıtlı', code: 'duplicate_phone' }]);

    client.db.insert(client.schema.parkedSales).values({ orderId: o.id, parkedAt: 1, parkedBy: 'x', label: null }).run();
    const r = await musteriBagla(o.id, c.json.id);
    expect(r.status).toBe(200);
    expect(r.json.customer).toMatchObject({ id: c.json.id, name: 'Ayşe Yılmaz' });
    expect(Object.hasOwn(r.json, 'bekletme')).toBe(false);
    expect((await musteriBagla(o.id, null)).json.customer).toBeNull();
    client.db.delete(client.schema.parkedSales).run();

    // Kapanmış adisyon: bugünkü ileti
    await h.ok('mudur', 'POST', `/orders/${o.id}/cancel`, { reason: 'Deneme' });
    const kapali = await musteriBagla(o.id, c.json.id);
    expect([kapali.status, kapali.json]).toEqual([409, { error: 'Bu adisyon kapalı', code: 'order_closed' }]);
    await h.ok('mudur', 'POST', '/cash/day/close', { countedCash: 0 });
    // Profil gün kapalıyken değişir; mağaza aynı gün yeniden açılabilsin diye kafenin günü geçmişe alınır
    client.db.update(client.schema.businessDays).set({ date: '2026-01-05' }).run();
  });
});

describe('mağaza kasasında', () => {
  let urun = '';
  let musteri = '';

  beforeAll(async () => {
    const { profilHaber } = await import('../server/sync/panel-profil');
    expect(['uygulandi', 'ayni']).toContain(profilHaber(MAGAZA_PROFILI));
    for (const [who, pin] of Object.entries(PINS)) await h.login(who, pin).catch(() => undefined);
    await h.login('bar', '3333');
    const kat = (await h.ok<{ categories: { id: string; extSource: string | null }[] }>('patron', 'GET', '/admin/menu')).categories.find((c) => !c.extSource)!.id;
    urun = (await h.ok<{ id: string }>('patron', 'POST', '/admin/products', { categoryId: kat, kdvRate: 16, name: 'Cotton Pillow', price: 189_000, barcode: '6001234500099' })).id;
    await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
    musteri = (await h.ok<{ id: string }>('kasa', 'POST', '/customers', { name: 'Amina Otieno', phone: '0712 345 678' })).id;
  });

  const satis = async () => {
    const o = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah' });
    return h.ok<OrderDTO>('kasa', 'POST', `/orders/${o.id}/items`, { items: [{ productId: urun, qty: 1 }] });
  };

  it('kasiyer satışa müşteri bağlar ve kaldırır (yeni uç yok, onay istemez); ürünsüz satışa da', async () => {
    const o = await satis();
    const r = await musteriBagla(o.id, musteri);
    expect(r.status).toBe(200);
    expect(r.json.customer).toMatchObject({ id: musteri, name: 'Amina Otieno' });
    expect(r.json.total).toBe(o.total);
    expect((await h.ok<OrderDTO>('kasa', 'GET', `/orders/${o.id}`)).customer?.name).toBe('Amina Otieno');
    expect((await musteriBagla(o.id, null)).json.customer).toBeNull();
    const bos = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah' });
    expect((await musteriBagla(bos.id, musteri)).json.customer?.id).toBe(musteri);
    await h.ok('mudur', 'POST', `/orders/${o.id}/cancel`, { reason: 'Deneme' });
    await h.ok('mudur', 'POST', `/orders/${bos.id}/cancel`, { reason: 'Deneme' });
  });

  it('yetki: sipariş almayan kişi müşteri bağlayamaz (403); olmayan müşteri 404; hiçbir şey yazılmaz', async () => {
    const o = await satis();
    const once = dokum();
    const yetkisiz = await musteriBagla(o.id, musteri, 'bar');
    expect(yetkisiz.status).toBe(403);
    expect((await musteriBagla(o.id, 'YOK')).status).toBe(404);
    expect(dokum()).toBe(once);
    await h.ok('mudur', 'POST', `/orders/${o.id}/cancel`, { reason: 'Deneme' });
  });

  it('kapanmış satışa müşteri bağlanmaz (409 order_closed, İngilizce ileti anahtarıyla)', async () => {
    const o = await satis();
    const nakit = h.boot.paymentMethods.find((m) => m.kind === 'nakit')!.id;
    await h.ok('kasa', 'POST', `/orders/${o.id}/payments`, { methodId: nakit, amount: o.total });
    const once = dokum();
    const r = await musteriBagla(o.id, musteri);
    expect([r.status, r.json.code, r.json.anahtar]).toEqual([409, 'order_closed', 'hata.order_closed.kapali']);
    expect(dokum()).toBe(once);
  });

  it('bekleyen satışın müşterisi değişmez (409 bekleyen_satis); geri çağrılınca değişir', async () => {
    const o = await satis();
    await h.ok('kasa', 'POST', `/orders/${o.id}/beklet`, {});
    const once = dokum();
    for (const deger of [musteri, null]) {
      const r = await musteriBagla(o.id, deger);
      expect([r.status, r.json.code, r.json.anahtar, r.json.error]).toEqual([409, 'bekleyen_satis', 'hata.bekleyen_satis.musteri', 'Bu satış bekliyor: müşteri eklemek ya da kaldırmak için önce “Satışa devam et”e basın']);
      etkinDiliKur('en');
      try {
        expect(errorMessage(new ApiError(r.status, r.json.error, r.json.code, r.json as unknown as Record<string, unknown>))).toBe('This sale is on hold: press “Resume sale” first to add or remove a customer');
      } finally {
        etkinDiliKur('tr');
      }
    }
    expect(dokum()).toBe(once);
    await h.ok('kasa', 'POST', `/orders/${o.id}/geri-cagir`, {});
    expect((await musteriBagla(o.id, musteri)).json.customer?.id).toBe(musteri);
    // Bekletilen satış müşterisini taşır
    await h.ok('kasa', 'POST', `/orders/${o.id}/beklet`, {});
    expect((await h.ok<OrderDTO>('kasa', 'GET', `/orders/${o.id}`)).customer?.name).toBe('Amina Otieno');
    await h.ok('kasa', 'POST', `/orders/${o.id}/geri-cagir`, {});
    await h.ok('mudur', 'POST', `/orders/${o.id}/cancel`, { reason: 'Deneme' });
  });

  it('aynı telefonla yeni müşteri: Türkçe ileti aynı, İngilizcesi anahtarı ve adıyla', async () => {
    const r = await yeniMusteri('Amina O.', '0712345678');
    expect([r.status, r.json.code, r.json.error, r.json.anahtar, r.json.degerler]).toEqual([409, 'duplicate_phone', 'Bu telefon Amina Otieno adına kayıtlı', 'hata.duplicate_phone', { ad: 'Amina Otieno' }]);
    etkinDiliKur('en');
    try {
      expect(errorMessage(new ApiError(r.status, r.json.error, r.json.code, r.json as unknown as Record<string, unknown>))).toBe('This phone number is registered to Amina Otieno');
    } finally {
      etkinDiliKur('tr');
    }
  });
});
