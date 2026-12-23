import { eq, sql } from 'drizzle-orm';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { etkinDiliKur } from '@shared/dil';
import { tr } from '@shared/dil/tr';
import type { BekleyenSatisDTO, BulkCloseResultDTO, GeriCagirmaDTO, OpenChecksDTO, OrderDTO } from '@shared/types';
import { MAGAZA_PROFILI } from '../scripts/olcum/katalog';
import { ApiError, errorMessage } from '../src/lib/api';
import { bekletmeEngeli } from '../src/pages/order/perakende/satir';
import { type Harness, PINS, startApp } from './harness';

/**
 * Mağazada satışı bekletme ve geri çağırma (KP-15b; server/services/bekleyen-satis.ts). Bekletilen satış açık sipariştir,
 * yalnız `parked_sales`'te satırı vardır. Geri çağıran ilk kasa satışı alır, ikincisi 409; ekrandaki satış aynı işlemde
 * yerine konur, bekletilemiyorsa hiçbir şey değişmez. Başka yoldan kapanan satış listeden düşer. Kafe kasasında üç uç da 403
 * ve hiçbir tabloya yazılmaz.
 */

const src = (p: string) => readFileSync(join(__dirname, '..', p), 'utf8');

let h: Harness;
let client: typeof import('../server/db/client');
beforeAll(async () => {
  h = await startApp();
  client = await import('../server/db/client');
});
afterAll(() => h.cleanup());

type Hata = { code: string; error: string };
/** Satışın bekletme satırı (kapanan satışınki yerinde kalır, listede görünmez) */
const bekletmeSatiri = (id: string) => client.db.select().from(client.schema.parkedSales).where(eq(client.schema.parkedSales.orderId, id)).get();
const denetim = (...islem: string[]) => client.db.select().from(client.schema.auditLog).all().filter((a) => islem.includes(a.action));
/** Bütün tabloların dökümü: reddedilen istek hiçbir satır yazmaz ve değiştirmez */
const dokum = () => {
  const adlar = client.db.all<{ name: string }>(sql.raw("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name"));
  // Oturumun son görülme anı her istekte yenilenir
  return JSON.stringify(adlar.filter((a) => a.name !== 'sessions').map((a) => [a.name, client.db.all(sql.raw(`SELECT * FROM "${a.name}" ORDER BY rowid`))]));
};

describe('göç (drizzle/0037_bekleyen_satis.sql)', () => {
  it('yalnız ekleme: tek yeni tablo; siparişe ve kaleme sütun eklenmez', () => {
    const goc = src('drizzle/0037_bekleyen_satis.sql');
    expect(goc.split('--> statement-breakpoint')).toHaveLength(1);
    expect(goc).toMatch(/^CREATE TABLE `parked_sales` \(/);
    expect(goc).toMatch(/FOREIGN KEY \(`order_id`\) REFERENCES `orders`\(`id`\) ON UPDATE no action ON DELETE cascade/);
    expect(goc).not.toMatch(/(^|;|breakpoint)\s*(DROP|ALTER|UPDATE|DELETE|INSERT)\b/im);
  });
});

describe('kafe kasasında (profil varsayılan)', () => {
  it('üç uç da 403 profil_kapali; hiçbir tabloya yazılmaz; sipariş yanıtında alan yok', async () => {
    await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
    const latte = h.boot.products.find((p) => p.name.includes('Latte'))!;
    const o = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah' });
    await h.ok('kasa', 'POST', `/orders/${o.id}/items`, { items: [{ productId: latte.id, size: 'M', qty: 1 }] });
    const once = dokum();
    for (const [yontem, yol, govde] of [
      ['GET', '/orders/bekleyenler', undefined],
      ['POST', `/orders/${o.id}/beklet`, { ad: 'x' }],
      ['POST', `/orders/${o.id}/geri-cagir`, {}],
    ] as const) {
      const r = await h.call<Hata & { ek: string }>('patron', yontem, yol, govde);
      expect([r.status, r.json.code, r.json.ek], yol).toEqual([403, 'profil_kapali', 'magazaSatis']);
    }
    expect(dokum()).toBe(once);
    // Elle yazılmış satır da kafenin yanıtını değiştirmez (ek kapalı)
    const temiz = await h.ok<OrderDTO>('kasa', 'GET', `/orders/${o.id}`);
    expect(Object.hasOwn(temiz, 'bekletme')).toBe(false);
    client.db.insert(client.schema.parkedSales).values({ orderId: o.id, parkedAt: 1, parkedBy: 'x', label: null }).run();
    expect(await h.ok<OrderDTO>('kasa', 'GET', `/orders/${o.id}`)).toEqual(temiz);
    client.db.delete(client.schema.parkedSales).run();
    await h.ok('mudur', 'POST', `/orders/${o.id}/cancel`, { reason: 'Deneme' });
    await h.ok('mudur', 'POST', '/cash/day/close', { countedCash: 0 });
    // Profil gün kapalıyken değişir; mağaza aynı gün yeniden açılabilsin diye kafenin günü geçmişe alınır
    client.db.update(client.schema.businessDays).set({ date: '2026-01-05' }).run();
  });

  it('bekleyen satışın kilidi kafede çalışmaz: elle yazılmış satırlı satışa ürün eklenir ve ödeme alınır, gövde satırsızınkiyle aynı', async () => {
    await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
    const latte = h.boot.products.find((p) => p.name.includes('Latte'))!;
    const kart = h.boot.paymentMethods.find((m) => m.kind === 'kart')!.id;
    /** Kimlikleri, numarası, sürümü ve anları dışında */
    const ozu = (o: OrderDTO) => JSON.parse(JSON.stringify(o).replace(/"[0-9A-HJKMNP-TV-Z]{26}"/g, '"ID"').replace(/"(\w*At|no|version)":\d+/g, '"$1":0'));
    const yanitlar: unknown[][] = [];
    for (const satirli of [false, true]) {
      const o = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah' });
      await h.ok('kasa', 'POST', `/orders/${o.id}/items`, { items: [{ productId: latte.id, size: 'M', qty: 1 }] });
      if (satirli) client.db.insert(client.schema.parkedSales).values({ orderId: o.id, parkedAt: 1, parkedBy: 'x', label: null }).run();
      const eklendi = await h.call<OrderDTO>('kasa', 'POST', `/orders/${o.id}/items`, { items: [{ productId: latte.id, size: 'M', qty: 2 }] });
      const odendi = await h.call<{ order: OrderDTO; closed: boolean }>('kasa', 'POST', `/orders/${o.id}/payments`, { methodId: kart, amount: eklendi.json.total });
      expect([eklendi.status, odendi.status, odendi.json.closed], `satırlı: ${satirli}`).toEqual([200, 200, true]);
      yanitlar.push([ozu(eklendi.json), ozu(odendi.json.order), odendi.json.closed]);
    }
    expect(yanitlar[1]).toEqual(yanitlar[0]);
    client.db.delete(client.schema.parkedSales).run();
    await h.ok('mudur', 'POST', '/cash/day/close', { countedCash: 0 });
    client.db.update(client.schema.businessDays).set({ date: '2026-01-05' }).run();
  });

  it('yazarkasaya gönderim de kafede kilitlenmez: elle yazılmış satırlı satış cihaza gider ve cihazda ödenir, gövde satırsızınkiyle aynı', async () => {
    await h.ok('patron', 'PUT', '/okc/settings', { provider: 'simulator', mode: 'anlik' });
    await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
    const latte = h.boot.products.find((p) => p.name.includes('Latte'))!;
    /** Kimlikleri, numaraları, sürümü ve anları dışında (satış, fiş ve Z numarası her gönderimde artar; sepette ve notlarda da) */
    const ozu = (o: unknown) =>
      JSON.parse(
        JSON.stringify(o)
          .replace(/"[0-9A-HJKMNP-TV-Z]{26}"/g, '"ID"')
          .replace(/"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}"/g, '"ID"')
          .replace(/"(\w*At|\w*No|no|version|checkNumber)":\d+/g, '"$1":0')
          .replace(/(AsilPOS #|Tezgâh |fiş )\d+"/g, '$10"'),
      );
    type Gonderim = { receipt: { id: string; amount: number }; order: OrderDTO };
    const yanitlar: unknown[][] = [];
    for (const satirli of [false, true]) {
      const o = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah' });
      await h.ok('kasa', 'POST', `/orders/${o.id}/items`, { items: [{ productId: latte.id, size: 'M', qty: 1 }] });
      if (satirli) client.db.insert(client.schema.parkedSales).values({ orderId: o.id, parkedAt: 1, parkedBy: 'x', label: null }).run();
      const gonderim = await h.call<Gonderim>('kasa', 'POST', `/okc/orders/${o.id}/send`, { items: null });
      const odeme = await h.call('kasa', 'POST', `/okc/simulator/baskets/${gonderim.json.receipt.id}/pay`, { payments: [{ type: 3, amount: gonderim.json.receipt.amount }] });
      const son = await h.ok<OrderDTO>('patron', 'GET', `/orders/${o.id}`);
      expect([gonderim.status, odeme.status, son.status, son.payments.length], `satırlı: ${satirli}`).toEqual([200, 200, 'kapali', 1]);
      yanitlar.push([ozu(gonderim.json), ozu(odeme.json), ozu(son)]);
    }
    expect(yanitlar[1]).toEqual(yanitlar[0]);
    client.db.delete(client.schema.parkedSales).run();
    await h.ok('patron', 'PUT', '/okc/settings', { provider: 'kapali' });
    await h.ok('mudur', 'POST', '/cash/day/close', { countedCash: 0 });
    client.db.update(client.schema.businessDays).set({ date: '2026-01-05' }).run();
  });
});

describe('mağaza kasasında', () => {
  let urun = '';
  let nakit = '';

  beforeAll(async () => {
    const { profilHaber } = await import('../server/sync/panel-profil');
    expect(['uygulandi', 'ayni']).toContain(profilHaber(MAGAZA_PROFILI));
    for (const [who, pin] of Object.entries(PINS)) await h.login(who, pin).catch(() => undefined);
    const kat = (await h.ok<{ categories: { id: string; extSource: string | null }[] }>('patron', 'GET', '/admin/menu')).categories.find((c) => !c.extSource)!.id;
    urun = (await h.ok<{ id: string }>('patron', 'POST', '/admin/products', { categoryId: kat, kdvRate: 16, name: 'Cotton Pillow', price: 189_000, barcode: '6001234500012' })).id;
    nakit = h.boot.paymentMethods.find((m) => m.kind === 'nakit')!.id;
    await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
  });

  const satis = async (adet = 1, kim = 'kasa') => {
    const o = await h.ok<OrderDTO>(kim, 'POST', '/orders', { type: 'tezgah' });
    return adet ? h.ok<OrderDTO>(kim, 'POST', `/orders/${o.id}/items`, { items: [{ productId: urun, qty: adet }] }) : o;
  };
  const beklet = (id: string, ad?: string, kim = 'kasa') => h.call<OrderDTO & Hata>(kim, 'POST', `/orders/${id}/beklet`, ad === undefined ? {} : { ad });
  const geriCagir = (id: string, ekrandaki?: string, kim = 'kasa', istek?: string) =>
    h.call<GeriCagirmaDTO & Hata>(kim, 'POST', `/orders/${id}/geri-cagir`, { ...(ekrandaki ? { ekrandaki } : {}), ...(istek ? { istek } : {}) });
  // Bekletilmeden açık duran satışlar da listede (aşağıda "yarım kalan satışlar"); burada bekletilenler denetlenir
  const liste = async (kim = 'kasa') => (await h.ok<BekleyenSatisDTO[]>(kim, 'GET', '/orders/bekleyenler')).filter((x) => !x.yarim);
  const oku = (id: string, kim = 'kasa') => h.ok<OrderDTO>(kim, 'GET', `/orders/${id}`);
  const iptal = (id: string) => h.ok('mudur', 'POST', `/orders/${id}/cancel`, { reason: 'Deneme' });
  const ode = (o: OrderDTO, tutar = o.total) => h.ok<{ order: OrderDTO }>('kasa', 'POST', `/orders/${o.id}/payments`, { methodId: nakit, amount: tutar });
  /**
   * Bekleyen satışa ödeme alınmaz (409 `bekleyen_satis`); bu kilitten önceki sürüm alıyordu. Ödenip kapanmış ama bekletme
   * satırı kalmış satış (o sürümden kalan) böyle kurulur: satır ödeme süresince çekilir, sonra aynen geri yazılır
   */
  const eskiSurumdeOde = async (id: string) => {
    const satir = bekletmeSatiri(id)!;
    client.db.delete(client.schema.parkedSales).where(eq(client.schema.parkedSales.orderId, id)).run();
    await ode(await oku(id));
    client.db.insert(client.schema.parkedSales).values(satir).run();
  };

  it('beklet: satış açık kalır, listede adı, adedi, tutarı ve bekleteniyle görünür; bütün kasalar aynı listeyi görür', async () => {
    const a = await satis(3);
    const r = await beklet(a.id, '  mavi montlu ');
    expect(r.status).toBe(200);
    expect(r.json).toMatchObject({ id: a.id, status: 'acik', total: a.total, bekletme: { label: 'mavi montlu', parkedBy: a.waiterName } });
    const b = await satis(1);
    expect((await beklet(b.id)).json.bekletme).toMatchObject({ label: null });
    const l = await liste();
    expect(l.map((x) => [x.id, x.no, x.items, x.total, x.label, x.parkedBy])).toEqual([
      [a.id, a.no, 3, a.total, 'mavi montlu', a.waiterName],
      [b.id, b.no, 1, b.total, null, b.waiterName],
    ]);
    expect(await liste('garson')).toEqual(l);
    // Sipariş listesinde de işaretli (Siparişler'deki rozet)
    expect((await h.ok<OrderDTO[]>('kasa', 'GET', '/orders?status=acik')).find((o) => o.id === a.id)?.bekletme?.label).toBe('mavi montlu');
    await iptal(a.id);
    await iptal(b.id);
  });

  it('siparişin kendisi değişmez: yalnız parked_sales ve denetim kaydı yazılır, stok hareketi yok', async () => {
    const a = await satis(2);
    const satir = () => JSON.stringify([client.db.select().from(client.schema.orders).all(), client.db.select().from(client.schema.orderItems).all(), client.db.select().from(client.schema.stockMoves).all()]);
    const once = satir();
    expect((await beklet(a.id)).status).toBe(200);
    expect(satir()).toBe(once);
    expect((await geriCagir(a.id)).status).toBe(200);
    expect(satir()).toBe(once);
    expect(bekletmeSatiri(a.id)).toBeUndefined();
    await iptal(a.id);
  });

  it('denetim kaydı: bekletme ve geri çağırma kişisi ve tutarıyla; kısa ad kayda yazılmaz', async () => {
    const a = await satis(1);
    await beklet(a.id, 'Wanjiku');
    await geriCagir(a.id, undefined, 'garson');
    const k = denetim('order.park', 'order.recall').filter((x) => x.orderId === a.id);
    expect(k.map((x) => [x.action, x.severity, x.amount])).toEqual([
      ['order.park', 'info', a.total],
      ['order.recall', 'info', a.total],
    ]);
    expect(k[0]!.userId).not.toBe(k[1]!.userId);
    expect(k.map((x) => x.message).join(' ')).not.toContain('Wanjiku');
    await iptal(a.id);
  });

  it('AsilPOS Uzaktan özetinde olağan açık satıştır: kısa ad ve bekletme buluta gitmez', async () => {
    const { buildSnapshot } = await import('../server/sync/cloud');
    const a = await satis(2);
    const once = buildSnapshot(1).orders[a.id];
    await beklet(a.id, 'Wanjiku');
    const s = buildSnapshot(1);
    expect(s.orders[a.id]).toEqual(once);
    expect(Object.hasOwn(s.orders[a.id]!, 'bekletme')).toBe(false);
    expect(JSON.stringify(s)).not.toContain('Wanjiku');
    await iptal(a.id);
  });

  it('boş, ürünü silinmiş, ödemeli, kapanmış ya da kasada açılmamış satış bekletilmez; hiçbir şey yazılmaz', async () => {
    const bos = await satis(0);
    const silinmis = await satis(1);
    await h.ok('mudur', 'POST', `/orders/${silinmis.id}/items/${silinmis.items[0]!.id}/void`, { qty: 1, reason: 'Vazgeçti' });
    const kismi = await satis(1);
    await ode(kismi, 100_000);
    const kapali = await satis(1);
    await ode(kapali);
    const gelal = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'gelal' });
    await h.ok('kasa', 'POST', `/orders/${gelal.id}/items`, { items: [{ productId: urun, qty: 1 }] });
    const once = dokum();
    const kod = async (id: string) => {
      const r = await beklet(id);
      // Sunucunun iletisi sözlükteki Türkçeyle aynı (İngilizcesi sözlükten)
      expect(r.json.error).toBe(tr[`hata.${r.json.code}` as keyof typeof tr]);
      return [r.status, r.json.code];
    };
    expect(await kod(bos.id)).toEqual([409, 'beklet_bos']);
    expect(await kod(silinmis.id)).toEqual([409, 'beklet_bos']);
    expect(await kod(kismi.id)).toEqual([409, 'beklet_odeme']);
    expect(await kod(kapali.id)).toEqual([409, 'beklet_kapali']);
    expect(await kod(gelal.id)).toEqual([409, 'beklet_tur']);
    expect((await beklet('01HZZZZZZZZZZZZZZZZZZZZZZZ')).status).toBe(404);
    expect((await beklet(bos.id, 'x'.repeat(41))).status).toBe(422);
    expect(dokum()).toBe(once);
    // Ekranın ön denetimi sunucuyla aynı kararı verir
    expect([bekletmeEngeli(await oku(bos.id)), bekletmeEngeli(await oku(kismi.id)), bekletmeEngeli(await oku(kapali.id)), bekletmeEngeli(await oku(gelal.id))]).toEqual([null, 'odeme', null, 'tur']);
    const [p] = (await oku(kismi.id)).payments;
    await h.ok('mudur', 'POST', `/orders/${kismi.id}/payments/${p!.id}/refund`, { reason: 'Vazgeçti' });
    // Geri verilen ödeme engel değildir
    expect((await beklet(kismi.id)).status).toBe(200);
    for (const id of [bos.id, silinmis.id, kismi.id, gelal.id]) await iptal(id);
  });

  it('siparis.al yetkisi olmayan görmez, bekletmez, geri çağırmaz', async () => {
    const pin = '730518';
    await h.ok('patron', 'POST', '/admin/users', { name: 'Akinyi', role: 'kasiyer', pin, permRevoke: ['siparis.al'] });
    await h.login('akinyi', pin);
    const a = await satis(1);
    const b = await satis(1);
    await beklet(b.id);
    const once = dokum();
    expect((await h.call('akinyi', 'GET', '/orders/bekleyenler')).status).toBe(403);
    expect((await beklet(a.id, undefined, 'akinyi')).status).toBe(403);
    expect((await geriCagir(b.id, undefined, 'akinyi')).status).toBe(403);
    expect(dokum()).toBe(once);
    await iptal(a.id);
    await iptal(b.id);
  });

  it('aynı satışın ikinci bekletmesi yeni kayıt yazmaz (yanıtı kaybolan istek)', async () => {
    const a = await satis(1);
    await beklet(a.id, 'ilk');
    const once = dokum();
    const r = await beklet(a.id, 'ikinci');
    expect([r.status, r.json.bekletme?.label]).toEqual([200, 'ilk']);
    expect(dokum()).toBe(once);
    await iptal(a.id);
  });

  it('geri çağırma bir kez: ikinci kasa 409 bekleyen_alindi alır, satış ilk çağıranda kalır', async () => {
    const a = await satis(2);
    await beklet(a.id);
    const ilk = await geriCagir(a.id);
    expect(ilk.status).toBe(200);
    expect(Object.hasOwn(ilk.json.order, 'bekletme')).toBe(false);
    expect([ilk.json.order.id, ilk.json.order.status, ilk.json.ekrandaki]).toEqual([a.id, 'acik', null]);
    const ekranda = await satis(1, 'garson');
    const once = dokum();
    const ikinci = await geriCagir(a.id, ekranda.id, 'garson');
    expect([ikinci.status, ikinci.json.code, ikinci.json.error]).toEqual([409, 'bekleyen_alindi', tr['hata.bekleyen_alindi']]);
    // İkinci kasanın ekrandaki satışı da bekletilmedi
    expect(dokum()).toBe(once);
    await iptal(a.id);
    await iptal(ekranda.id);
  });

  it('yanıtı kaybolan geri çağırma: aynı istek kimliğiyle yinelenince ilk sonucu alır, hiçbir şey yazılmaz; başka istek 409', async () => {
    const a = await satis(2);
    await beklet(a.id);
    const ekranda = await satis(1);
    const ilk = await geriCagir(a.id, ekranda.id, 'kasa', 'istek-0001-aaaa');
    expect([ilk.status, ilk.json.ekrandaki]).toEqual([200, 'bekletildi']);
    const once = dokum();
    // Kasa yanıtı alamadı ve aynı isteği yineledi: satış onundur, ekrandaki satış bir kez bekletildi
    const yine = await geriCagir(a.id, ekranda.id, 'kasa', 'istek-0001-aaaa');
    expect([yine.status, yine.json.ekrandaki, yine.json.order?.id, yine.json.order?.status, Object.hasOwn(yine.json.order ?? {}, 'bekletme')]).toEqual([200, 'bekletildi', a.id, 'acik', false]);
    expect(dokum()).toBe(once);
    // Liste ile ekran tutarlı: geri çağrılan listede yok, ekrandaki bekliyor
    expect((await liste()).map((x) => x.id)).toEqual([ekranda.id]);
    // Başka kasa (aynı kişi de olsa başka istek) ve başka kişi aynı kimlikle: 409
    for (const [kim, istek] of [
      ['kasa', 'istek-0002-bbbb'],
      ['garson', 'istek-0001-aaaa'],
    ] as const) {
      const r = await geriCagir(a.id, undefined, kim, istek);
      expect([r.status, r.json.code], `${kim} ${istek}`).toEqual([409, 'bekleyen_alindi']);
    }
    // Aynı kimlik başka satışta yeni istektir (karşılıklı değiştirme: ekrandaki dolu satış bekler)
    const b = await geriCagir(ekranda.id, a.id, 'kasa', 'istek-0001-aaaa');
    expect([b.status, b.json.ekrandaki]).toEqual([200, 'bekletildi']);
    // "Satışa devam et" de (ekrandaki yok)
    const d = await geriCagir(a.id, undefined, 'kasa', 'istek-0003-cccc');
    expect([d.status, d.json.ekrandaki]).toEqual([200, null]);
    expect((await geriCagir(a.id, undefined, 'kasa', 'istek-0003-cccc')).status).toBe(200);
    expect(denetim('order.recall').filter((x) => x.orderId === a.id)).toHaveLength(2);
    // Biçimi bozuk kimlik reddedilir
    expect((await geriCagir(ekranda.id, undefined, 'kasa', 'kısa')).status).toBe(422);
    await iptal(a.id);
    await iptal(ekranda.id);
  });

  it('ekrandaki satış doluysa aynı işlemde bekletilir; sahipsiz açık satış kalmaz', async () => {
    const a = await satis(1);
    await beklet(a.id);
    const ekranda = await satis(4);
    const r = await geriCagir(a.id, ekranda.id);
    expect([r.status, r.json.ekrandaki, r.json.order.id]).toEqual([200, 'bekletildi', a.id]);
    expect((await liste()).map((x) => [x.id, x.items])).toEqual([[ekranda.id, 4]]);
    expect(denetim('order.park').find((x) => x.orderId === ekranda.id)?.message).toContain(`#${a.no} geri çağrılırken`);
    // Karşılıklı değiştirme: öbürü geri gelir, bu bekler
    const g = await geriCagir(ekranda.id, a.id);
    expect([g.status, g.json.ekrandaki]).toEqual([200, 'bekletildi']);
    expect((await liste()).map((x) => x.id)).toEqual([a.id]);
    await iptal(a.id);
    await iptal(ekranda.id);
  });

  it('ekrandaki satışın ödemesi alınmışsa geri çağırma da yapılmaz: hiçbir satır değişmez', async () => {
    const a = await satis(1);
    await beklet(a.id);
    const ekranda = await satis(1);
    await ode(ekranda, 50_000);
    const once = dokum();
    const r = await geriCagir(a.id, ekranda.id);
    expect([r.status, r.json.code]).toEqual([409, 'beklet_odeme']);
    expect(dokum()).toBe(once);
    expect((await liste()).map((x) => x.id)).toEqual([a.id]);
    const son = await oku(ekranda.id);
    await ode(son, son.total - son.paid);
    await iptal(a.id);
  });

  it('ekrandaki satış boşsa: dokunulmamış olan sıradaki yeni satışta yeniden kullanılır, öbürü kapanır', async () => {
    const a = await satis(1);
    await beklet(a.id);
    const bos = await satis(0);
    const r = await geriCagir(a.id, bos.id);
    expect([r.status, r.json.ekrandaki]).toEqual([200, 'bos']);
    expect((await oku(bos.id)).status).toBe('acik');
    // Bu cihazın sıradaki "Yeni satış"ı aynı boş satıştır: numara boşa gitmez (src/lib/counter.ts)
    expect((await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah', reuse: bos.id })).id).toBe(bos.id);

    // Bütün satırları silinmiş satış yeni satış sayılmaz: kapanır
    await beklet(a.id);
    const silinmis = await satis(1);
    await h.ok('mudur', 'POST', `/orders/${silinmis.id}/items/${silinmis.items[0]!.id}/void`, { qty: 1, reason: 'Vazgeçti' });
    expect((await geriCagir(a.id, silinmis.id)).json.ekrandaki).toBe('kapandi');
    expect((await oku(silinmis.id)).status).toBe('iptal');

    // Başka kişinin açtığı boş satış da (kasada kişi değişti)
    await beklet(a.id);
    expect((await geriCagir(a.id, bos.id, 'garson')).json.ekrandaki).toBe('kapandi');
    expect((await oku(bos.id)).status).toBe('iptal');
    await iptal(a.id);
  });

  it('ekrandaki satış kapanmış ya da kendisi bekliyorsa ona dokunulmaz', async () => {
    const a = await satis(1);
    const kapali = await satis(1);
    await ode(kapali);
    await beklet(a.id);
    expect((await geriCagir(a.id, kapali.id)).json.ekrandaki).toBeNull();
    const b = await satis(1);
    await beklet(a.id);
    await beklet(b.id, 'ikinci');
    expect((await geriCagir(a.id, b.id)).json.ekrandaki).toBeNull();
    expect((await liste()).map((x) => [x.id, x.label])).toEqual([[b.id, 'ikinci']]);
    // Kendisi: "Satışa devam et"
    expect((await geriCagir(b.id, b.id)).json.ekrandaki).toBeNull();
    expect(await liste()).toEqual([]);
    await iptal(a.id);
    await iptal(b.id);
  });

  it('başka yoldan iptal edilen ya da ödenen satış listeden düşer, geri çağrılmaz; yeniden açılınca beklemez', async () => {
    const a = await satis(1);
    const b = await satis(1);
    await beklet(a.id);
    await beklet(b.id);
    await iptal(a.id);
    await eskiSurumdeOde(b.id);
    expect(bekletmeSatiri(b.id)).toBeDefined();
    expect(await liste()).toEqual([]);
    for (const id of [a.id, b.id]) {
      const r = await geriCagir(id);
      expect([r.status, r.json.code, r.json.error]).toEqual([409, 'bekleyen_kapandi', tr['hata.bekleyen_kapandi']]);
    }
    expect(Object.hasOwn(await oku(b.id), 'bekletme')).toBe(false);
    // Yeniden açma
    await h.ok('mudur', 'POST', `/orders/${b.id}/reopen`, { reason: 'Ürün eklenecek' });
    expect(await liste()).toEqual([]);
    expect(Object.hasOwn(await oku(b.id), 'bekletme')).toBe(false);
    // Ödeme iptaliyle açılma
    const c = await satis(1);
    await beklet(c.id);
    await eskiSurumdeOde(c.id);
    // Kör kasiyere kapanan satışın ödemesi yazılmaz: ödeme müdürün yanıtından
    const odendi = await oku(c.id, 'mudur');
    await h.ok('mudur', 'POST', `/orders/${c.id}/payments/${odendi.payments[0]!.id}/refund`, { reason: 'Yanlış tür' });
    expect((await oku(c.id)).status).toBe('acik');
    expect(await liste()).toEqual([]);
    // Yeniden bekletilebilir
    expect((await beklet(c.id)).status).toBe(200);
    expect((await liste()).map((x) => x.id)).toEqual([c.id]);
    await iptal(c.id);
    const p = (await oku(b.id, 'mudur')).payments.find((x) => !x.refundedAt)!;
    await h.ok('mudur', 'POST', `/orders/${b.id}/payments/${p.id}/refund`, { reason: 'Yanlış tür' });
    await iptal(b.id);
  });

  it('bekleyen satışa ürün eklenmez, satırın adedi artmaz, ödeme alınmaz (409 bekleyen_satis), hiçbir şey yazılmaz; geri çağrılınca üçü de çalışır', async () => {
    const a = await satis(2);
    await beklet(a.id, 'Wanjiku');
    const satir = a.items[0]!.id;
    const once = dokum();
    const ret = async (kim: string, yol: string, govde: object) => {
      const r = await h.call<Hata>(kim, 'POST', yol, govde);
      return [r.status, r.json.code, r.json.error];
    };
    // Sunucunun iletisi sözlükteki Türkçeyle aynı (İngilizcesi sözlükten)
    const beklenen = [409, 'bekleyen_satis', tr['hata.bekleyen_satis']];
    for (const kim of ['kasa', 'patron']) {
      expect(await ret(kim, `/orders/${a.id}/items`, { items: [{ productId: urun, qty: 1 }] }), `${kim} ekleme`).toEqual(beklenen);
      expect(await ret(kim, `/orders/${a.id}/items/${satir}/adet`, { ekle: 1 }), `${kim} adet`).toEqual(beklenen);
      expect(await ret(kim, `/orders/${a.id}/payments`, { methodId: nakit, amount: a.total }), `${kim} ödeme`).toEqual(beklenen);
    }
    // Tabletin gönderim kimliği ve ödeme denemesinin kimliği harcanmaz: geri çağrılınca aynı kimlikle yazılır
    expect(await ret('kasa', `/orders/${a.id}/items`, { items: [{ productId: urun, qty: 1 }], clientBatchId: 'gonderim-0001-aaaa' })).toEqual(beklenen);
    expect(await ret('kasa', `/orders/${a.id}/payments`, { methodId: nakit, amount: 100_000, requestId: 'odeme-0001-aaaa' })).toEqual(beklenen);
    expect(dokum()).toBe(once);
    expect((await liste()).map((x) => [x.id, x.items, x.total])).toEqual([[a.id, 2, a.total]]);
    etkinDiliKur('en');
    try {
      expect(errorMessage(new ApiError(409, tr['hata.bekleyen_satis'], 'bekleyen_satis', {}))).toBe('This sale is on hold: press “Resume sale” first to add items or take payment');
    } finally {
      etkinDiliKur('tr');
    }

    // Geri çağrılınca ürün eklenir, adet artar ve ödeme alınır
    expect((await geriCagir(a.id)).status).toBe(200);
    const eklendi = await h.call<OrderDTO>('kasa', 'POST', `/orders/${a.id}/items`, { items: [{ productId: urun, qty: 1 }], clientBatchId: 'gonderim-0001-aaaa' });
    expect([eklendi.status, eklendi.json.items.filter((i) => !i.voided).map((i) => i.qty)]).toEqual([200, [2, 1]]);
    const artti = await h.call<OrderDTO>('kasa', 'POST', `/orders/${a.id}/items/${a.items[0]!.id}/adet`, { ekle: 1 });
    expect([artti.status, artti.json.items.filter((i) => !i.voided).map((i) => i.qty)]).toEqual([200, [3, 1]]);
    const yarim = await h.call<{ order: OrderDTO }>('kasa', 'POST', `/orders/${a.id}/payments`, { methodId: nakit, amount: 100_000, requestId: 'odeme-0001-aaaa' });
    expect([yarim.status, yarim.json.order.status, yarim.json.order.paid]).toEqual([200, 'acik', 100_000]);
    // Ödemesi alınmış satış bekletilmez (bugünkü kural)
    expect((await beklet(a.id)).json.code).toBe('beklet_odeme');
    const kalan = await h.call<{ order: OrderDTO; closed: boolean }>('kasa', 'POST', `/orders/${a.id}/payments`, { methodId: nakit, amount: artti.json.total - 100_000 });
    expect([kalan.status, kalan.json.closed]).toEqual([200, true]);
    expect(await liste()).toEqual([]);
  });

  it('bu kilitten önce bekleyen satışa alınmış ödeme: kalem iadesi kalanı yeniden yazar (iç yazım kilide takılmaz)', async () => {
    const a = await satis(2);
    await beklet(a.id);
    await eskiSurumdeOde(a.id);
    const r = await h.call<{ order: OrderDTO; refunded: number }>('mudur', 'POST', `/orders/${a.id}/refund-items`, { items: [{ itemId: a.items[0]!.id, qty: 1 }], reason: 'Hasarlı' });
    expect([r.status, r.json.order?.status, r.json.refunded]).toEqual([200, 'kapali', a.total / 2]);
    expect(await liste()).toEqual([]);
  });

  it('silinen siparişin bekletme kaydı da silinir', async () => {
    const a = await satis(1);
    await beklet(a.id);
    expect(bekletmeSatiri(a.id)).toBeDefined();
    client.db.delete(client.schema.orders).where(eq(client.schema.orders.id, a.id)).run();
    expect(bekletmeSatiri(a.id)).toBeUndefined();
  });

  it('gün sonunu tutar (409 open_orders); toplu kapatmada iptal olur, listeden düşer ve Z iptali sayar', async () => {
    const a = await satis(2);
    await beklet(a.id, 'geri gelmedi');
    const r = await h.call<Hata>('mudur', 'POST', '/cash/day/close', { countedCash: 0 });
    expect([r.status, r.json.code]).toEqual([409, 'open_orders']);
    expect(r.json.error).toContain(`#${a.no}`);
    // Son iki dakikada dokunulan başkasının satışı toplu kapatmaya girmez: beş dakika geriye alınır
    const eski = Date.now() - 5 * 60_000;
    client.db.update(client.schema.orders).set({ openedAt: eski, updatedAt: eski }).where(eq(client.schema.orders.id, a.id)).run();
    client.db.update(client.schema.orderItems).set({ createdAt: eski, sentAt: eski }).where(eq(client.schema.orderItems.orderId, a.id)).run();
    const acik = (await h.ok<OpenChecksDTO>('mudur', 'GET', '/cash/open-orders')).orders;
    const bu = acik.find((x) => x.id === a.id)!;
    expect([bu.no, bu.empty, bu.manual]).toEqual([a.no, false, null]);
    const once = (await h.ok<{ summary: { voided: number } }>('mudur', 'GET', '/cash/day')).summary.voided;
    const k = await h.ok<BulkCloseResultDTO>('mudur', 'POST', '/cash/open-orders/close', { mode: 'iptal', reason: 'Müşteri dönmedi', orders: [{ id: bu.id, updatedAt: bu.updatedAt }] });
    expect(k.skipped).toEqual([]);
    expect((await oku(a.id)).status).toBe('iptal');
    expect(await liste()).toEqual([]);
    expect((await h.ok<{ summary: { voided: number } }>('mudur', 'GET', '/cash/day')).summary.voided - once).toBe(a.total);
    const z = await h.call<Hata>('mudur', 'POST', '/cash/day/close', { countedCash: null });
    expect([z.status, z.json.code]).toEqual([200, undefined]);
  });
});

describe('yarım kalan satışlar listede (bekletilmeden ekrandan ayrılınan)', () => {
  let urun = '';
  let nakit = '';
  const acilan: string[] = [];
  const satis = async (adet: number) => {
    const o = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah' });
    acilan.push(o.id);
    return adet ? h.ok<OrderDTO>('kasa', 'POST', `/orders/${o.id}/items`, { items: [{ productId: urun, qty: adet }] }) : o;
  };
  const liste = (kim = 'kasa') => h.ok<BekleyenSatisDTO[]>(kim, 'GET', '/orders/bekleyenler');
  beforeAll(async () => {
    client.db.update(client.schema.businessDays).set({ date: '2026-01-06' }).run();
    await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
    urun = client.db.select().from(client.schema.products).where(eq(client.schema.products.name, 'Cotton Pillow')).get()!.id;
    nakit = h.boot.paymentMethods.find((m) => m.kind === 'nakit')!.id;
  });

  it('ürünlü ve ödemesi yarım kalan satış sonda, açılış sırasıyla ve `yarim` ile; bekletilen önce ve alansız; boş satış yok', async () => {
    const a = await satis(2);
    const b = await satis(1);
    const kismi = await h.ok<{ order: OrderDTO }>('kasa', 'POST', `/orders/${b.id}/payments`, { methodId: nakit, amount: 10_000 });
    const bekletilen = await satis(1);
    await h.ok('kasa', 'POST', `/orders/${bekletilen.id}/beklet`, { ad: 'mavi' });
    await satis(0);
    const silinmis = await satis(1);
    await h.ok('mudur', 'POST', `/orders/${silinmis.id}/items/${silinmis.items[0]!.id}/void`, { qty: 1, reason: 'Vazgeçti' });
    // Gel-al siparişi tezgâh satışı değildir
    const gelal = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'gelal' });
    await h.ok('kasa', 'POST', `/orders/${gelal.id}/items`, { items: [{ productId: urun, qty: 1 }] });
    acilan.push(gelal.id);

    const l = await liste('mudur');
    expect(l.map((x) => [x.no, x.yarim, x.items, x.label])).toEqual([
      [bekletilen.no, undefined, 1, 'mavi'],
      [a.no, true, 2, null],
      [b.no, true, 1, null],
    ]);
    expect(Object.hasOwn(l[0]!, 'yarim')).toBe(false);
    expect(l[1]).toEqual({ id: a.id, no: a.no, total: a.total, items: 2, parkedAt: a.openedAt, parkedBy: a.waiterName, label: null, yarim: true });
    expect(l[2]!.total).toBe(kismi.order.total);
    // Kapanınca düşer
    await h.ok('kasa', 'POST', `/orders/${b.id}/payments`, { methodId: nakit, amount: b.total - 10_000 });
    expect((await liste()).map((x) => x.id)).toEqual([bekletilen.id, a.id]);
  });

  it('kapanmış günün satışı listede yok', async () => {
    const once = await liste();
    expect(once.some((x) => x.yarim)).toBe(true);
    client.db.update(client.schema.businessDays).set({ closedAt: 1 }).where(sql`closed_at is null`).run();
    expect((await liste()).filter((x) => x.yarim)).toEqual([]);
  });
});

describe('bekleyen satışın ekranı', () => {
  const ekran = src('src/pages/order/perakende/PerakendeSatis.tsx');
  it('okutulan ürün eklenmez ve sessizce düşmez: okuma anında da kuyruktaki ürün işlenirken de uyarı', () => {
    expect(ekran).toMatch(/if \(bekliyor\) \{\s*uyar\(\);\s*toast\.warn\(t\('perakende\.bekliyorOkutma'\)\);\s*return;/);
    expect(ekran).toMatch(/if \(o\.bekletme \|\| kilitli\) \{\s*\/\/[^\n]*\n\s*eklenmediAd\(ad, t\(o\.bekletme \|\| devamYarim \? 'perakende\.bekliyorBaslik' : 'perakende\.baskaKasadaBaslik'\)\);\s*return;/);
  });
  it('bekletmesi bu ekran sürdürmeden kalkan satış (başka kasada geri çağrıldı) salt okunur kalır; okutma ona gitmez', () => {
    expect(ekran).toMatch(/const editable = [^;\n]*!kilitli[^;\n]*;/);
    expect(ekran).toMatch(/const bekletmeKalkti = acik && !order\.bekletme && gorulenBekletme !== null && gorulenBekletme !== surdurulen;/);
    // Okuma anında (kuyruktaki ürün işlenirken: yukarıda)
    expect(ekran.match(/if \(kilitli\) \{[^}]*uyar\(\);\s*toast\.warn\(t\(devamYarim \? 'perakende\.bekliyorOkutma' : 'perakende\.baskaKasadaOkutma'\)\);\s*return;/g)).toHaveLength(1);
    // Ana eylem "Yeni satış"; geri çağırma o satışı ekrandaki diye bekletmez
    expect(ekran).toMatch(/\) : baskaKasada \? \(\s*<Button[^>]*onClick=\{\(\) => void yeniSatis\(\)\}>/);
    expect(ekran).toContain('ekrandaki: bekletmeKalkti ? null : order.id, istek');
  });
  it('geri çağırma istek kimliği taşır; yanıt alınamazsa aynı kimlikle yinelenir', () => {
    expect(ekran.match(/yinele\(\(\) => post<GeriCagirmaDTO>\(`\/orders\/\$\{[^}]+\}\/geri-cagir`, \{[^}]*\bistek \}\)\)/g)).toHaveLength(2);
    expect(ekran).toContain("const istekKimligi = (satisId: string) => (yarim?.id === satisId ? yarim.istek : newBatchId());");
  });
  it('boş kalan ekrandaki satış bu sekmenin taslağı yapılmaz: taslağı yalnız "Yeni satış" yazar', () => {
    expect(src('src/lib/counter.ts').match(/sessionStorage\.setItem/g)).toHaveLength(1);
    expect(ekran).not.toMatch(/sessionStorage|counterDraft|bosSatisiSakla/);
  });
  it('başka satışa geçiş geçmişe kayıt eklemez (Geri, satıştan önceki ekrana döner)', () => {
    const gecisler = ekran.match(/navigate\(`\/adisyon\/[^)]*\)/g) ?? [];
    expect(gecisler.length).toBeGreaterThanOrEqual(2);
    for (const g of gecisler) expect(g).toContain('replace: true');
  });
});

describe('ekran metinleri', () => {
  it('"adisyon" ve "masa" geçmez', () => {
    const metinler = Object.entries(tr).filter(([k]) => /^(perakende\.(beklet|bekle|bekli|devamEt|geriCagir|baskaKasada)|hata\.(beklet|bekleyen)_)/.test(k));
    expect(metinler.length).toBeGreaterThan(25);
    for (const [k, v] of metinler) expect(v, k).not.toMatch(/[Aa]disyon|\b[Mm]asa\b/);
    expect(src('src/pages/order/perakende/BekleyenSatislar.tsx')).not.toMatch(/[Aa]disyon|\b[Mm]asa\b/);
  });
});
