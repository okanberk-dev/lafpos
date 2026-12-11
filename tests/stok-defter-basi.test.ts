import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { OrderDTO } from '@shared/types';
import { type Harness, PINS, startApp } from './harness';

/**
 * Stok defterinin başı ve satış anının dondurulmuş türü (KP-16a inceleme düzeltmeleri; server/services/stok.ts):
 *
 * - Defter açılmadan (stok kapalıyken ya da stoğu bilmeyen derlemeyle) kapanmış satış defterin dışındadır: stok açıldıktan
 *   sonra gün yeniden açılıp kısmi iade, hasarlı iade, ödeme düzeltmesi (ödeme iptali ve yeni ödeme) ya da kapanmış siparişi
 *   iptal görse de hareket yazılmaz; dokunulmamış kalem düşmez, iade edilen ters yöne gitmez. Bilinen sınır: böyle bir
 *   adisyon yeniden açılıp ona yeni mal eklenirse o mal da düşmez; yeni satış yeni adisyonla yapılır.
 * - Yükseltilen kasa (stok profilde açık ama defterin başı yok): baş ilk eşitlemede kurulur; o an açık adisyon içeride,
 *   kapanmış olan dışarıda.
 * - Satılmış ürün sonradan hizmete çevrilse de iade yalnız iade edilen adedi geri getirir (kalemin satış anındaki türü).
 * - İptal ve iade nedeni hiçbir zaman eksi hareket yazmaz.
 */

const KE_VERGI = { varsayilan: 'B', kodlar: [{ kod: 'B', oran: 16 }, { kod: 'C', oran: 0 }, { kod: 'A', oran: 0, muaf: true }] };
const PERAKENDE_KE = { v: 1, ulke: 'KE', isTuru: 'perakende', sektor: 'ev_yasam', paraBirimi: 'KES', yerel: 'en-KE', kesir: 0, dil: 'en', vergi: KE_VERGI, ozellikler: ['barkod', 'mobilpara', 'stok'] } as const;
const STOKSUZ_KE = { ...PERAKENDE_KE, ozellikler: ['barkod', 'mobilpara'] } as const;

let h: Harness;
let client: typeof import('../server/db/client');
const fetchSpy = vi.spyOn(globalThis, 'fetch');
beforeAll(async () => {
  h = await startApp();
  client = await import('../server/db/client');
}, 60_000);
afterAll(() => {
  vi.restoreAllMocks();
  h?.cleanup();
});

const ids = { havlu: '', yastik: '', nevresim: '', kat: '' };
const ad = (id: string) => Object.entries(ids).find(([, v]) => v === id)?.[0] ?? id;
const hareketler = () => client.db.select().from(client.schema.stockMoves).all();
const siparisin = (orderId: string) => hareketler().filter((m) => m.ref === orderId).map((m) => [ad(m.productId), m.type, m.qty]);
const bakiye = (id: string) => client.db.select().from(client.schema.stockBalances).all().find((b) => b.productId === id)?.qty ?? 0;
const tur = (kind: string) => h.boot.paymentMethods.find((m) => m.kind === kind)!;
const defterBasi = async () => {
  const { eq } = await import('drizzle-orm');
  const { DEFTER_KEY } = await import('../server/services/stok');
  return client.db.select().from(client.schema.syncState).where(eq(client.schema.syncState.key, DEFTER_KEY)).get()?.value as { basi: number; acik: string[] } | undefined;
};

async function profiliKur(p: unknown) {
  const { profilHaber } = await import('../server/sync/panel-profil');
  expect(['uygulandi', 'ayni']).toContain(profilHaber(p));
  for (const [who, pin] of Object.entries(PINS)) await h.login(who, pin);
}
async function satis(kalemler: [string, number][], opts: { ode?: boolean } = {}) {
  const o = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah' });
  const k = await h.ok<OrderDTO>('kasa', 'POST', `/orders/${o.id}/items`, { items: kalemler.map(([productId, qty]) => ({ productId, qty })) });
  if (opts.ode !== false) await h.ok('kasa', 'POST', `/orders/${o.id}/payments`, { methodId: tur('nakit').id, amount: k.total });
  return h.ok<OrderDTO>('patron', 'GET', `/orders/${o.id}`);
}
async function gunuKapat() {
  const x = await h.ok<{ day: { id: string }; summary: { expectedCash: number } }>('mudur', 'GET', '/cash/day');
  await h.ok('mudur', 'POST', '/cash/day/close', { countedCash: x.summary.expectedCash });
  return x.day.id;
}

describe('defter açılmadan kapanmış satış', () => {
  let gun = '';
  let a: OrderDTO;
  let b: OrderDTO;
  let c: OrderDTO;
  let e: OrderDTO;
  let f: OrderDTO;
  beforeAll(async () => {
    // Stok özelliği kapalı mağaza: satılır, defter yazılmaz
    await profiliKur(STOKSUZ_KE);
    ids.kat = client.db.select().from(client.schema.categories).all().find((k) => !k.extSource)!.id;
    const yeni = async (name: string, price: number) => (await h.ok<{ id: string }>('patron', 'POST', '/admin/products', { categoryId: ids.kat, kdvRate: 16, name, price })).id;
    ids.havlu = await yeni('Bath Towel', 150000);
    ids.yastik = await yeni('Pillow', 90000);
    ids.nevresim = await yeni('Duvet Cover', 400000);
    await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
    a = await satis([
      [ids.havlu, 3],
      [ids.yastik, 2],
    ]);
    b = await satis([[ids.havlu, 4]]);
    c = await satis([[ids.nevresim, 1]]);
    e = await satis([[ids.havlu, 4]]);
    f = await satis([[ids.havlu, 4]]);
    expect(hareketler()).toEqual([]);
    expect(await defterBasi()).toBeUndefined();
    gun = await gunuKapat();
    // Panel stoğu açar (gün kapalı: hemen uygulanır), defter şimdi başlar
    await profiliKur(PERAKENDE_KE);
    expect((await defterBasi())?.acik).toEqual([]);
    await h.ok('mudur', 'POST', `/cash/days/${gun}/reopen`, { reason: 'Satış gerekiyor' });
    fetchSpy.mockClear();
  });

  it('kısmi iade ve hasarlı iade hareket yazmaz; dokunulmamış kalem düşmez', async () => {
    const havlu = a.items.find((i) => i.productId === ids.havlu)!;
    const yastik = a.items.find((i) => i.productId === ids.yastik)!;
    await h.ok('mudur', 'POST', `/orders/${a.id}/refund-items`, { items: [{ itemId: havlu.id, qty: 1 }], reason: 'Beğenmedi' });
    expect(siparisin(a.id)).toEqual([]);
    const r = await h.ok<{ order: OrderDTO }>('mudur', 'POST', `/orders/${a.id}/refund-items`, { items: [{ itemId: yastik.id, qty: 1, damaged: true }], reason: 'Yırtık' });
    expect(r.order.status).toBe('kapali');
    expect(siparisin(a.id)).toEqual([]);
    expect(bakiye(ids.havlu)).toBe(0);
    expect(bakiye(ids.yastik)).toBe(0);
    const log = await h.ok<{ action: string; orderId: string | null }[]>('patron', 'GET', '/admin/audit?limit=50');
    expect(log.some((l) => l.action === 'stok.hasarli_iade' && l.orderId === a.id)).toBe(false);
  });

  it('ödeme düzeltmesi (ödeme iptali, başka türle ödeme) ikinci kez düşmez; kapanmış siparişi iptal geri getirmez', async () => {
    await h.ok('mudur', 'POST', `/orders/${b.id}/payments/${b.payments[0]!.id}/refund`, { reason: 'Yanlış tür' });
    expect(siparisin(b.id)).toEqual([]);
    const acik = await h.ok<OrderDTO>('kasa', 'GET', `/orders/${b.id}`);
    const ode = await h.ok<{ closed: boolean }>('kasa', 'POST', `/orders/${b.id}/payments`, { methodId: tur('kart').id, amount: acik.total - acik.paid });
    expect(ode.closed).toBe(true);
    expect(siparisin(b.id)).toEqual([]);
    expect(bakiye(ids.havlu)).toBe(0);
    await h.ok('mudur', 'POST', `/orders/${c.id}/cancel-closed`, { reason: 'Müşteri vazgeçti' });
    expect(siparisin(c.id)).toEqual([]);
    expect(bakiye(ids.nevresim)).toBe(0);
  });

  it('defter dışı adisyon yeniden açılıp ona yeni mal eklense de düşmez; aynı mal yeni adisyonda düşer (bilinen sınır)', async () => {
    // Yeniden açma yolu: eski adisyona Duvet Cover eklenir, adisyon yeniden kapanır; defter hiçbir hareket yazmaz
    await h.ok('mudur', 'POST', `/orders/${e.id}/reopen`, { reason: 'Müşteri ekledi' });
    const e2 = await h.ok<OrderDTO>('kasa', 'POST', `/orders/${e.id}/items`, { items: [{ productId: ids.nevresim, qty: 1 }] });
    const e3 = await h.ok<{ closed: boolean }>('kasa', 'POST', `/orders/${e.id}/payments`, { methodId: tur('nakit').id, amount: e2.total - e2.paid });
    expect(e3.closed).toBe(true);
    expect(siparisin(e.id)).toEqual([]);
    // Ödeme iptali yolu: aynı sonuç
    await h.ok('mudur', 'POST', `/orders/${f.id}/payments/${f.payments[0]!.id}/refund`, { reason: 'Müşteri ekledi' });
    const f2 = await h.ok<OrderDTO>('kasa', 'POST', `/orders/${f.id}/items`, { items: [{ productId: ids.nevresim, qty: 1 }] });
    const f3 = await h.ok<{ closed: boolean }>('kasa', 'POST', `/orders/${f.id}/payments`, { methodId: tur('kart').id, amount: f2.total - f2.paid });
    expect(f3.closed).toBe(true);
    expect(siparisin(f.id)).toEqual([]);
    expect(bakiye(ids.nevresim)).toBe(0);
    expect(bakiye(ids.havlu)).toBe(0);
    // Yeni satış yeni adisyonla: defterin içinde, normal düşer
    const g = await satis([[ids.nevresim, 1]]);
    expect(siparisin(g.id)).toEqual([['nevresim', 'satis', -1]]);
    expect(bakiye(ids.nevresim)).toBe(-1);
  });

  it('defter açıldıktan sonraki satış düşer ve iadesi geri gelir', async () => {
    const d = await satis([[ids.havlu, 2]]);
    expect(siparisin(d.id)).toEqual([['havlu', 'satis', -2]]);
    await h.ok('mudur', 'POST', `/orders/${d.id}/refund-items`, { items: [{ itemId: d.items[0]!.id, qty: 1 }], reason: 'Beğenmedi' });
    expect(siparisin(d.id)).toEqual([
      ['havlu', 'satis', -2],
      ['havlu', 'iade', 1],
    ]);
    expect(bakiye(ids.havlu)).toBe(-1);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('yükseltilen kasa (stok açık, baş yok): baş ilk eşitlemede kurulur; açık adisyon içeride, kapanmış dışarıda', async () => {
    // Stok kapanır (baş silinir), kapalıyken satılır, yeniden açılır; baş kaydı yokmuş gibi (stoğu bilmeyen derlemeden gelen)
    const g = await gunuKapat();
    await profiliKur(STOKSUZ_KE);
    expect(await defterBasi()).toBeUndefined();
    await h.ok('mudur', 'POST', `/cash/days/${g}/reopen`, { reason: 'Satış gerekiyor' });
    const eski = await satis([[ids.yastik, 2]]);
    const acikKalan = await satis([[ids.yastik, 1]], { ode: false });
    const g2 = await gunuKapat().catch(() => null);
    expect(g2).toBeNull(); // açık adisyon varken gün kapanmaz; profil gün açıkken bekler
    const { profilHaber } = await import('../server/sync/panel-profil');
    expect(profilHaber(PERAKENDE_KE)).toBe('bekliyor');
    // Bekleyen profil uygulanmış gibi: kayıt doğrudan (yükseltmede baş kaydı yoktu)
    const { eq } = await import('drizzle-orm');
    const { PROFIL_KEY } = await import('../server/lib/profil');
    const kayit = client.db.select().from(client.schema.syncState).where(eq(client.schema.syncState.key, PROFIL_KEY)).get()!.value as Record<string, unknown>;
    client.db.update(client.schema.syncState).set({ value: { ...kayit, uygulanan: kayit.bekleyen, bekleyen: null } }).where(eq(client.schema.syncState.key, PROFIL_KEY)).run();
    expect(await defterBasi()).toBeUndefined();
    // İlk eşitleme kapanmış satışın ödeme iptali: baş kurulur, o sipariş dışarıda
    await h.ok('mudur', 'POST', `/orders/${eski.id}/payments/${eski.payments[0]!.id}/refund`, { reason: 'Yanlış tür' });
    const bas = await defterBasi();
    expect(bas?.acik).toContain(acikKalan.id);
    expect(bas?.acik).not.toContain(eski.id);
    const e = await h.ok<OrderDTO>('kasa', 'GET', `/orders/${eski.id}`);
    await h.ok('kasa', 'POST', `/orders/${eski.id}/payments`, { methodId: tur('kart').id, amount: e.total - e.paid });
    expect(siparisin(eski.id)).toEqual([]);
    // Baş anında açık olan adisyon kapanınca düşer
    await h.ok('kasa', 'POST', `/orders/${acikKalan.id}/payments`, { methodId: tur('nakit').id, amount: acikKalan.total });
    expect(siparisin(acikKalan.id)).toEqual([['yastik', 'satis', -1]]);
  });
});

describe('satış anının türü ve geri alma yönü', () => {
  it('satılmış ürün sonradan hizmete çevrilse de iade yalnız iade edilen adedi geri getirir', async () => {
    const o = await satis([[ids.nevresim, 2]]);
    const b0 = bakiye(ids.nevresim);
    expect(siparisin(o.id)).toEqual([['nevresim', 'satis', -2]]);
    await h.ok('patron', 'PATCH', `/admin/products/${ids.nevresim}`, { isService: true });
    await h.ok('mudur', 'POST', `/orders/${o.id}/refund-items`, { items: [{ itemId: o.items[0]!.id, qty: 1 }], reason: 'Beğenmedi' });
    expect(siparisin(o.id)).toEqual([
      ['nevresim', 'satis', -2],
      ['nevresim', 'iade', 1],
    ]);
    expect(bakiye(ids.nevresim)).toBe(b0 + 1);
    await h.ok('patron', 'PATCH', `/admin/products/${ids.nevresim}`, { isService: false });
    expect(bakiye(ids.nevresim)).toBe(b0 + 1);
    // Hizmet olarak satılan (kalemi hizmet) düşmez, mala çevrilip iade edilse de geri gelmez
    await h.ok('patron', 'PATCH', `/admin/products/${ids.nevresim}`, { isService: true });
    const s = await satis([[ids.nevresim, 1]]);
    await h.ok('patron', 'PATCH', `/admin/products/${ids.nevresim}`, { isService: false });
    await h.ok('mudur', 'POST', `/orders/${s.id}/refund-items`, { items: [{ itemId: s.items[0]!.id, qty: 1, damaged: true }], reason: 'Yırtık' });
    expect(siparisin(s.id)).toEqual([]);
  });

  it('iptal ve iade nedeni eksi hareket yazmaz (defter siparişin gerisinde kalsa da)', async () => {
    const o = await satis([[ids.yastik, 1]]);
    // Defter dışından bir hareket silinmiş gibi: sipariş için yazılan satış yok sayılır ama sipariş defterin içinde
    const { eq, and } = await import('drizzle-orm');
    const M = client.schema.stockMoves;
    client.db.update(M).set({ qty: 0 }).where(and(eq(M.ref, o.id), eq(M.type, 'satis'))).run();
    const B = client.schema.stockBalances;
    client.db.update(B).set({ qty: bakiye(ids.yastik) + 1 }).where(eq(B.productId, ids.yastik)).run();
    const { stokSiparis } = await import('../server/services/stok');
    const { Effects } = await import('../server/lib/effects');
    client.tx((t) => stokSiparis(t, new Effects(), o.id, 'iade', null));
    client.tx((t) => stokSiparis(t, new Effects(), o.id, 'iptal', null));
    expect(siparisin(o.id)).toEqual([['yastik', 'satis', 0]]);
    // Satış nedeni ise eşitler
    client.tx((t) => stokSiparis(t, new Effects(), o.id, 'satis', null));
    expect(siparisin(o.id)).toEqual([
      ['yastik', 'satis', 0],
      ['yastik', 'satis', -1],
    ]);
  });

  it('bakiye her an hareketlerin toplamı', () => {
    const toplam = new Map<string, number>();
    for (const m of hareketler()) toplam.set(m.productId, (toplam.get(m.productId) ?? 0) + m.qty);
    for (const b of client.db.select().from(client.schema.stockBalances).all()) expect(b.qty).toBe(toplam.get(b.productId) ?? 0);
  });
});
