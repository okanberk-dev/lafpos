import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { eq, type SQL, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { businessDate } from '@shared/time';
import type { OrderDTO } from '@shared/types';
import { type Harness, PINS, startApp } from './harness';

/**
 * Stok defterinin başı kayıt sırasıyla (server/services/stok.ts `defterDisi`, `stokDefterSirasiniDaralt`). Defter başı o
 * anki en büyük sipariş kayıt sırasını (orders rowid, `sira`) da yazar; sipariş, sırası `sira`yı aşmıyorsa defterin
 * dışındadır (saate bakılmaz). `sira`sız eski kayıtta açılışı baştan önceyse dışındadır. Burada:
 *
 * - Kafe kasasında (profil varsayılan, stok kapalı) satış, gün sonu ve deneme gününün silinmesi defterin başına ve stok
 *   tablolarına tek satır yazmaz.
 * - Kasanın saati defter açıldıktan sonra bir gün geri alınınca yeni satış stoktan düşer, iadesi geri gelir.
 * - Defterden önce kapanmış satış dışarıda kalır; iadesi, hasarlı iadesi ve kapanmış siparişi iptal bugünkü gibi hareket
 *   yazmaz.
 * - `sira`sız (önceki sürümün yazdığı) kayıtla sonuç bugünkü gibidir: saat geri alınınca satış dışarıda.
 * - Sıra kaydı olan defterde yalnız sıraya bakılır: defterden önce saat ileriyken kapanmış satış (açılışı baştan sonra
 *   görünür) dışarıdadır; ödeme düzeltmesi ve yeniden açılıp kapanması malı ikinci kez düşürmez. Sırasız kayıtta aynı
 *   satış bugünkü gibi saate göre içeridedir.
 * - Deneme günü silinip sıra yeniden verilince yeni satış içeride sayılır (saat doğruyken de, geri alınmışken de); kalan
 *   eski satış dışarıda kalır. Bütün günler silinince sıra sıfırlanır.
 * - Sıranın dayanağı: orders rowid'li tablo, depoda VACUUM ve orders'ı yeniden kuran göç yok; siparişi yalnız deneme
 *   silmesi siler ve her silmenin ardından sıra daraltılır.
 *
 * Saat yalnız `Date` için sahtedir (zamanlayıcılar gerçek). Node ve sql.js projelerinde aynı koşar.
 */

const KE_VERGI = { varsayilan: 'B', kodlar: [{ kod: 'B', oran: 16 }, { kod: 'C', oran: 0 }, { kod: 'A', oran: 0, muaf: true }] };
const PERAKENDE_KE = { v: 1, ulke: 'KE', isTuru: 'perakende', sektor: 'ev_yasam', paraBirimi: 'KES', yerel: 'en-KE', kesir: 0, dil: 'en', vergi: KE_VERGI, ozellikler: ['barkod', 'mobilpara', 'stok'] } as const;
const STOKSUZ_KE = { ...PERAKENDE_KE, ozellikler: ['barkod', 'mobilpara'] } as const;

const DAKIKA = 60_000;
const GUN = 24 * 60 * DAKIKA;

let h: Harness;
let client: typeof import('../server/db/client');
const fetchSpy = vi.spyOn(globalThis, 'fetch');
/** Sahte saatin başlangıcı (bugünün iş gününün öğlesi): günler buna göre ilerler */
let R = 0;
beforeAll(async () => {
  h = await startApp();
  client = await import('../server/db/client');
  // İş gününün öğlesi: saat ileri ve geri alındıkça gece 05:00'teki gün dönümüne takılmasın (koşunun saatinden bağımsız)
  R = Date.parse(`${businessDate(Date.now())}T12:00:00+03:00`);
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(R);
}, 60_000);
afterAll(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  h?.cleanup();
});

const saat = (ms: number) => vi.setSystemTime(ms);
const ids = { havlu: '', yastik: '', nevresim: '', kat: '' };
const ad = (id: string) => Object.entries(ids).find(([, v]) => v === id)?.[0] ?? id;
const hareketler = () => client.db.select().from(client.schema.stockMoves).all();
const siparisin = (orderId: string) => hareketler().filter((m) => m.ref === orderId).map((m) => [ad(m.productId), m.type, m.qty]);
const bakiye = (id: string) => client.db.select().from(client.schema.stockBalances).all().find((b) => b.productId === id)?.qty ?? 0;
const tur = (kind: string) => h.boot.paymentMethods.find((m) => m.kind === kind)!;
const tek = <T>(q: SQL) => client.db.all<T>(q)[0]!;
/** Siparişin kayıt sırası (rowid) */
const sirasi = (orderId: string) => Number(tek<{ r: number }>(sql`select rowid as r from orders where id = ${orderId}`).r);
const enBuyukSira = () => Number(tek<{ r: number }>(sql`select coalesce(max(rowid), 0) as r from orders`).r);
const degisenSatir = () => Number(tek<{ n: number }>(sql`select total_changes() as n`).n);

interface Bas {
  basi: number;
  acik: string[];
  sira?: number;
}
async function defterBasi(): Promise<Bas | undefined> {
  const { DEFTER_KEY } = await import('../server/services/stok');
  return client.db.select().from(client.schema.syncState).where(eq(client.schema.syncState.key, DEFTER_KEY)).get()?.value as Bas | undefined;
}
async function defterYaz(v: Bas) {
  const { DEFTER_KEY } = await import('../server/services/stok');
  client.db.update(client.schema.syncState).set({ value: v }).where(eq(client.schema.syncState.key, DEFTER_KEY)).run();
}

async function girisler() {
  for (const [who, pin] of Object.entries(PINS)) await h.login(who, pin);
}
async function profiliKur(p: unknown) {
  const { profilHaber } = await import('../server/sync/panel-profil');
  expect(['uygulandi', 'ayni']).toContain(profilHaber(p));
  await girisler();
}
async function satis(kalemler: [string, number][], kim = 'kasa') {
  const o = await h.ok<OrderDTO>(kim, 'POST', '/orders', { type: 'tezgah' });
  const k = await h.ok<OrderDTO>(kim, 'POST', `/orders/${o.id}/items`, { items: kalemler.map(([productId, qty]) => ({ productId, qty })) });
  await h.ok(kim, 'POST', `/orders/${o.id}/payments`, { methodId: tur('nakit').id, amount: k.total });
  return h.ok<OrderDTO>('patron', 'GET', `/orders/${o.id}`);
}
async function gunuKapat(kim = 'mudur') {
  const x = await h.ok<{ day: { id: string; date: string }; summary: { expectedCash: number } | null }>(kim, 'GET', '/cash/day');
  await h.ok(kim, 'POST', '/cash/day/close', { countedCash: x.summary?.expectedCash ?? 0 });
  return x.day;
}
async function gunuSil(gun: { id: string; date: string }) {
  await h.ok('patron', 'POST', `/cash/days/${gun.id}/delete`, { confirmDate: gun.date });
}

describe('kafe kasasında (profil varsayılan, stok kapalı)', () => {
  it('satış, gün sonu ve deneme gününün silinmesi defterin başına ve stok tablolarına hiçbir şey yazmaz', async () => {
    await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
    const latte = h.boot.products.find((p) => p.name === 'Latte')!;
    const o = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah' });
    const k = await h.ok<OrderDTO>('kasa', 'POST', `/orders/${o.id}/items`, { items: [{ productId: latte.id, qty: 2 }] });
    await h.ok('kasa', 'POST', `/orders/${o.id}/payments`, { methodId: tur('nakit').id, amount: k.total });
    const gun = await gunuKapat();
    await gunuSil(gun);
    expect(await defterBasi()).toBeUndefined();
    expect(hareketler()).toEqual([]);
    expect(client.db.select().from(client.schema.stockBalances).all()).toEqual([]);
    // Sıranın daraltılması kafede yalnız okur: bağlantının değiştirdiği satır sayısı aynı kalır
    const { stokDefterSirasiniDaralt } = await import('../server/services/stok');
    const once = degisenSatir();
    client.tx((t) => stokDefterSirasiniDaralt(t));
    expect(degisenSatir()).toBe(once);
    expect(await defterBasi()).toBeUndefined();
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe('mağaza kasasında defterin başı kayıt sırasıyla (saat geri alınsa da)', () => {
  /** Defterden önce kapanmış satışlar */
  let a1: OrderDTO;
  let a2: OrderDTO;
  let bas: Bas;
  beforeAll(async () => {
    // Stok özelliği kapalı mağaza: satılır, defter yazılmaz
    await profiliKur(STOKSUZ_KE);
    ids.kat = client.db.select().from(client.schema.categories).all().find((k) => !k.extSource)!.id;
    const yeni = async (name: string, price: number) => (await h.ok<{ id: string }>('patron', 'POST', '/admin/products', { categoryId: ids.kat, kdvRate: 16, name, price })).id;
    ids.havlu = await yeni('Bath Towel', 150000);
    ids.yastik = await yeni('Pillow', 90000);
    ids.nevresim = await yeni('Duvet Cover', 400000);
    saat(R + DAKIKA);
    // Silinen kafe gününün tarihi yeniden açılabilir
    await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
    a1 = await satis([
      [ids.havlu, 3],
      [ids.yastik, 2],
    ]);
    a2 = await satis([[ids.nevresim, 1]]);
    expect(hareketler()).toEqual([]);
    const gun = await gunuKapat();
    // Panel stoğu açar (gün kapalı: hemen uygulanır), defter şimdi başlar
    saat(R + 10 * DAKIKA);
    await profiliKur(PERAKENDE_KE);
    bas = (await defterBasi())!;
    await h.ok('mudur', 'POST', `/cash/days/${gun.id}/reopen`, { reason: 'Satış gerekiyor' });
    fetchSpy.mockClear();
  });

  it('baş, o anki an ve açık adisyonlarla birlikte siparişlerin en büyük kayıt sırasını yazar', () => {
    expect(bas).toEqual({ basi: R + 10 * DAKIKA, acik: [], sira: enBuyukSira() });
    expect(bas.sira).toBe(sirasi(a2.id));
    expect(sirasi(a1.id)).toBeLessThan(sirasi(a2.id));
  });

  it('saat bir gün geri alınınca yeni satış stoktan düşer, iadesi geri gelir', async () => {
    saat(R + 10 * DAKIKA - GUN);
    const d = await satis([[ids.havlu, 2]]);
    expect(siparisin(d.id)).toEqual([['havlu', 'satis', -2]]);
    // Açılışı defterin başından önce görünür (saatle karar verilseydi dışarıda kalırdı), kayıt sırası baştakini aşar
    expect(d.openedAt).toBeLessThan(bas.basi);
    expect(sirasi(d.id)).toBeGreaterThan(bas.sira!);
    await h.ok('mudur', 'POST', `/orders/${d.id}/refund-items`, { items: [{ itemId: d.items[0]!.id, qty: 1 }], reason: 'Beğenmedi' });
    expect(siparisin(d.id)).toEqual([
      ['havlu', 'satis', -2],
      ['havlu', 'iade', 1],
    ]);
    expect(bakiye(ids.havlu)).toBe(-1);
    saat(R + 20 * DAKIKA);
  });

  it('defterden önce kapanmış satış dışarıda kalır: iadesi, hasarlı iadesi ve kapanmış siparişi iptal hareket yazmaz', async () => {
    const havlu = a1.items.find((i) => i.productId === ids.havlu)!;
    const yastik = a1.items.find((i) => i.productId === ids.yastik)!;
    await h.ok('mudur', 'POST', `/orders/${a1.id}/refund-items`, { items: [{ itemId: havlu.id, qty: 1 }], reason: 'Beğenmedi' });
    await h.ok('mudur', 'POST', `/orders/${a1.id}/refund-items`, { items: [{ itemId: yastik.id, qty: 1, damaged: true }], reason: 'Yırtık' });
    expect(siparisin(a1.id)).toEqual([]);
    await h.ok('mudur', 'POST', `/orders/${a2.id}/cancel-closed`, { reason: 'Müşteri vazgeçti' });
    expect(siparisin(a2.id)).toEqual([]);
    expect(bakiye(ids.havlu)).toBe(-1);
    expect(bakiye(ids.yastik)).toBe(0);
    expect(bakiye(ids.nevresim)).toBe(0);
  });

  it('sırasız (önceki sürümün yazdığı) kayıtla sonuç bugünkü gibi: saat geri alınınca satış dışarıda, doğruyken içeride', async () => {
    const kayit = (await defterBasi())!;
    await defterYaz({ basi: kayit.basi, acik: kayit.acik });
    saat(R + 25 * DAKIKA - GUN);
    const geri = await satis([[ids.nevresim, 1]]);
    expect(siparisin(geri.id)).toEqual([]);
    saat(R + 30 * DAKIKA);
    const dogru = await satis([[ids.nevresim, 1]]);
    expect(siparisin(dogru.id)).toEqual([['nevresim', 'satis', -1]]);
    // Sırasız kayda sıra eklenmez (sipariş silinse de)
    const { stokDefterSirasiniDaralt } = await import('../server/services/stok');
    client.tx((t) => stokDefterSirasiniDaralt(t));
    expect(await defterBasi()).toEqual({ basi: kayit.basi, acik: kayit.acik });
    await defterYaz(kayit);
  });

  it('defterden önce saat ileriyken kapanmış satış sıraya göre dışarıda: ödeme düzeltmesi ve yeniden açılıp kapanma malı ikinci kez düşürmez', async () => {
    // Stok kapanır (baş silinir), gün yeniden açılıp stoksuz satılır: B saat doğruyken; A, A2 ve A3 saat bir saat ileriyken
    const gun = await gunuKapat();
    await profiliKur(STOKSUZ_KE);
    await h.ok('mudur', 'POST', `/cash/days/${gun.id}/reopen`, { reason: 'Satış gerekiyor' });
    saat(R + 35 * DAKIKA);
    const b = await satis([[ids.yastik, 1]]);
    saat(R + 95 * DAKIKA);
    const a = await satis([[ids.yastik, 3]]);
    const a2 = await satis([[ids.havlu, 2]]);
    const a3 = await satis([[ids.nevresim, 1]]);
    await gunuKapat();
    // Saat düzeltilir, stok yeniden açılır: yeni baş. A'ların sırası baştakini aşmaz ama açılışları baştan sonra görünür
    saat(R + 40 * DAKIKA);
    await profiliKur(PERAKENDE_KE);
    const bas3 = (await defterBasi())!;
    expect(bas3).toEqual({ basi: R + 40 * DAKIKA, acik: [], sira: sirasi(a3.id) });
    expect(b.openedAt).toBeLessThan(bas3.basi);
    for (const o of [a, a2, a3]) {
      expect(o.openedAt).toBeGreaterThan(bas3.basi);
      expect(sirasi(o.id)).toBeLessThanOrEqual(bas3.sira!);
    }
    await h.ok('mudur', 'POST', `/cash/days/${gun.id}/reopen`, { reason: 'Ödeme düzeltmesi' });
    saat(R + 45 * DAKIKA);
    const once = { havlu: bakiye(ids.havlu), yastik: bakiye(ids.yastik), nevresim: bakiye(ids.nevresim) };
    // Ödeme düzeltmesi (ödeme iptali, başka türle ödeme): satış yeniden kapanır, mal defterden önce çıkmıştı, düşmez
    await h.ok('mudur', 'POST', `/orders/${a2.id}/payments/${a2.payments[0]!.id}/refund`, { reason: 'Yanlış tür' });
    const acik = await h.ok<OrderDTO>('kasa', 'GET', `/orders/${a2.id}`);
    const ode = await h.ok<{ closed: boolean }>('kasa', 'POST', `/orders/${a2.id}/payments`, { methodId: tur('kart').id, amount: acik.total - acik.paid });
    expect(ode.closed).toBe(true);
    expect(siparisin(a2.id)).toEqual([]);
    expect(bakiye(ids.havlu)).toBe(once.havlu);
    // İadesi hareket yazmaz; yeniden açılıp kapanınca B de A da dışarıda kalır
    await h.ok('mudur', 'POST', `/orders/${a.id}/refund-items`, { items: [{ itemId: a.items[0]!.id, qty: 1 }], reason: 'Beğenmedi' });
    expect(siparisin(a.id)).toEqual([]);
    for (const o of [b, a]) {
      await h.ok('mudur', 'POST', `/orders/${o.id}/reopen`, { reason: 'Ödeme düzeltmesi' });
      await h.ok('kasa', 'POST', `/orders/${o.id}/close`, {});
    }
    expect(siparisin(b.id)).toEqual([]);
    expect(siparisin(a.id)).toEqual([]);
    expect(bakiye(ids.yastik)).toBe(once.yastik);
    // Sırasız (önceki sürümün yazdığı) kayıtta saat kuralı bugünkü gibi: açılışı baştan sonra görünen A3 içeride sayılır,
    // ödeme düzeltmesi malı ikinci kez düşer (fark sayımla düzelir)
    await defterYaz({ basi: bas3.basi, acik: bas3.acik });
    await h.ok('mudur', 'POST', `/orders/${a3.id}/payments/${a3.payments[0]!.id}/refund`, { reason: 'Yanlış tür' });
    const acik3 = await h.ok<OrderDTO>('kasa', 'GET', `/orders/${a3.id}`);
    await h.ok('kasa', 'POST', `/orders/${a3.id}/payments`, { methodId: tur('kart').id, amount: acik3.total - acik3.paid });
    expect(siparisin(a3.id)).toEqual([['nevresim', 'satis', -1]]);
    expect(bakiye(ids.nevresim)).toBe(once.nevresim - 1);
    await defterYaz(bas3);
  });

  it('deneme günü silinip sıra yeniden verilince yeni satış içeride sayılır (saat geri alınmışken de); kalan eski satış dışarıda', async () => {
    await gunuKapat();
    // Stok kapanır (baş silinir), ertesi gün stoksuz satılır, stok yeniden açılır: yeni baş, o günün satışları dışarıda
    saat(R + GUN);
    await profiliKur(STOKSUZ_KE);
    expect(await defterBasi()).toBeUndefined();
    await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
    const q1 = await satis([[ids.yastik, 1]]);
    const q2 = await satis([[ids.yastik, 1]]);
    const gunQ = await gunuKapat();
    saat(R + GUN + 30 * DAKIKA);
    await profiliKur(PERAKENDE_KE);
    const bas2 = (await defterBasi())!;
    expect(bas2.sira).toBe(sirasi(q2.id));
    const qSira = [sirasi(q1.id), sirasi(q2.id)];
    // Q günü (en üst sıralar) silinir: baştaki sıra kalanların en büyüğüne iner (aşağıda), kalanların hiçbiri onu aşmaz
    await gunuSil(gunQ);
    const kalan = enBuyukSira();
    expect(kalan).toBeLessThan(bas2.sira!);
    // Kalan eski satış (P günü, bu defterden önce) dışarıda: satış nedeniyle eşitlense de düşmez
    const { stokSiparis } = await import('../server/services/stok');
    const { Effects } = await import('../server/lib/effects');
    client.tx((t) => stokSiparis(t, new Effects(), a1.id, 'satis', null));
    expect(siparisin(a1.id)).toEqual([]);
    // Yeni gün: silinen sıralar yeniden verilir; saat doğruyken içeride
    saat(R + 2 * GUN);
    await girisler();
    await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
    const n1 = await satis([[ids.havlu, 1]]);
    expect(sirasi(n1.id)).toBe(qSira[0]);
    expect(siparisin(n1.id)).toEqual([['havlu', 'satis', -1]]);
    // Saat bir gün geri: açılışı baştan önce, sırası eski baştakinin altında; daraltılan sırayı aştığı için içeride
    saat(R + 2 * GUN + 5 * DAKIKA - GUN);
    const n2 = await satis([[ids.havlu, 2]]);
    expect(siparisin(n2.id)).toEqual([['havlu', 'satis', -2]]);
    expect(n2.openedAt).toBeLessThan(bas2.basi);
    expect(sirasi(n2.id)).toBe(qSira[1]);
    expect(sirasi(n2.id)).toBeLessThanOrEqual(bas2.sira!);
    expect(await defterBasi()).toEqual({ ...bas2, sira: kalan });
    saat(R + 2 * GUN + 10 * DAKIKA);
  });

  it('bütün deneme günleri silinince sıra sıfırlanır: saat geri alınsa da yeni satış içeride', async () => {
    await gunuKapat('patron');
    const once = (await defterBasi())!;
    // Stoğu açık mağazada "Denemeyi bitir" reddedilir (tests/deneme-stok-bekcisi.test.ts); sayım uygulanmadığından günler silinir
    const ret = await h.call<{ code: string }>('patron', 'POST', '/admin/deneme/bitir', { pin: PINS.patron, newPin: '482915' });
    expect([ret.status, ret.json.code]).toEqual([409, 'stok_korunuyor']);
    for (const g of client.db.select().from(client.schema.businessDays).all()) await gunuSil(g);
    expect(enBuyukSira()).toBe(0);
    // Gün saat doğruyken açılır, sonra saat defterin başından önceye alınır
    saat(R + 3 * GUN);
    await h.login('patron', PINS.patron);
    await h.ok('patron', 'POST', '/cash/day/open', { openingCash: 0 });
    saat(R + GUN);
    const s = await satis([[ids.nevresim, 1]], 'patron');
    expect(siparisin(s.id)).toEqual([['nevresim', 'satis', -1]]);
    expect(s.openedAt).toBeLessThan(once.basi);
    expect(sirasi(s.id)).toBe(1);
    expect(await defterBasi()).toEqual({ ...once, sira: 0 });
    saat(R + 3 * GUN + DAKIKA);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('bakiye her an hareketlerin toplamı', () => {
    const toplam = new Map<string, number>();
    for (const m of hareketler()) toplam.set(m.productId, (toplam.get(m.productId) ?? 0) + m.qty);
    for (const b of client.db.select().from(client.schema.stockBalances).all()) expect(b.qty).toBe(toplam.get(b.productId) ?? 0);
  });
});

describe('kayıt sırasının dayanağı', () => {
  const KOK = fileURLToPath(new URL('..', import.meta.url));
  function dosyalar(dizin: string, uzantilar: RegExp): string[] {
    const out: string[] = [];
    for (const ad of readdirSync(join(KOK, dizin))) {
      const yol = join(dizin, ad);
      if (ad === 'node_modules' || ad.startsWith('.')) continue;
      if (statSync(join(KOK, yol)).isDirectory()) out.push(...dosyalar(yol, uzantilar));
      else if (uzantilar.test(ad)) out.push(yol);
    }
    return out;
  }

  it('orders rowid\'li tablo: WITHOUT ROWID değil, kimlik metin (rowid\'in eşi değil)', () => {
    const tanim = tek<{ sql: string }>(sql`select sql from sqlite_master where type = 'table' and name = 'orders'`).sql;
    expect(tanim).not.toMatch(/without\s+rowid/i);
    const kimlik = client.db.all<{ name: string; type: string; pk: number }>(sql`pragma table_info(orders)`).find((c) => c.name === 'id')!;
    expect([kimlik.type.toLowerCase(), kimlik.pk]).toEqual(['text', 1]);
  });

  it('depoda VACUUM komutu ve orders tablosunu yeniden kuran göç yok (rowid yalnız bunlarla değişir)', () => {
    const kod = ['server', 'shared', 'scripts', 'demo', 'api', 'src'].flatMap((d) => dosyalar(d, /\.(ts|tsx|mjs|js|cjs|ps1|bat|cmd)$/));
    expect(kod.length).toBeGreaterThan(100);
    const vacuum = kod.filter((f) => /[`'"]\s*vacuum\b/i.test(readFileSync(join(KOK, f), 'utf8')));
    expect(vacuum).toEqual([]);
    const goc = dosyalar('drizzle', /\.sql$/);
    expect(goc.length).toBeGreaterThan(30);
    const bozan = goc.filter((f) => {
      const s = readFileSync(join(KOK, f), 'utf8');
      return /^\s*vacuum\b/im.test(s) || /__new_orders\b/.test(s) || /drop\s+table\s+[`"]?orders[`"]?/i.test(s) || /alter\s+table\s+[`"]?orders[`"]?\s+rename\s+to/i.test(s);
    });
    expect(bozan).toEqual([]);
  });

  it('siparişi silen tek yol deneme silmesi ve her silmenin ardından sıra daraltılır (defter yalnız sıraya bakar)', () => {
    // Kod ve göç dosyaları (drizzle/*.sql ve kodun yanındaki .sql); takma adla silme de sayılır (inceleme: `const X =
    // schema.orders; .delete(X)`, `const { orders } = schema`, `import { orders as X } from '…/db/schema'`)
    const kod = ['server', 'shared', 'scripts', 'demo', 'api', 'src', 'drizzle'].flatMap((d) => dosyalar(d, /\.(ts|tsx|mjs|js|cjs|sql)$/));
    expect(kod.filter((f) => f.endsWith('.sql')).length).toBeGreaterThan(30);
    const silen = kod.filter((f) => siparisSiler(readFileSync(join(KOK, f), 'utf8')));
    expect(silen).toEqual([join('server', 'services', 'deneme.ts')]);
    const deneme = readFileSync(join(KOK, 'server/services/deneme.ts'), 'utf8');
    const silme = [...deneme.matchAll(/\.delete\(\s*(?:schema\.orders|O)\s*\)/g)].map((m) => m.index!);
    const daralt = [...deneme.matchAll(/stokDefterSirasiniDaralt\(t\)/g)].map((m) => m.index!);
    expect(silme.length).toBe(2);
    expect(daralt.length).toBe(silme.length);
    // Her silmenin hemen ardından (aynı işlevde, sonraki silmeden önce) bir daraltma
    silme.forEach((i, n) => expect(daralt[n]! > i && (silme[n + 1] == null || daralt[n]! < silme[n + 1]!)).toBe(true));
  });
});

/** orders tablosunun adları: `schema.orders` ve dosyadaki takma adları (değişken, yapı çözme, içe aktarma) */
function ordersAdlari(s: string): string[] {
  const adlar = new Set(['schema\\.orders']);
  for (const m of s.matchAll(/\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*schema\.orders(?![\w$])/g)) adlar.add(m[1]!);
  const ekle = (govde: string, ayrac: RegExp) => {
    for (const parca of govde.split(',')) {
      const [ad, takma] = parca.split(ayrac).map((x) => x.trim());
      if (ad === 'orders') adlar.add(takma || 'orders');
    }
  };
  for (const m of s.matchAll(/\b(?:const|let|var)\s*\{([^}]*)\}\s*=\s*schema(?![\w$.])/g)) ekle(m[1]!, /:/);
  for (const m of s.matchAll(/\bimport\s*(?:type\s+)?\{([^}]*)\}\s*from\s*['"][^'"]*db\/schema['"]/g)) ekle(m[1]!.replace(/\btype\s+/g, ''), /\s+as\s+/);
  return [...adlar].map((a) => (a.startsWith('schema') ? a : a.replace(/\$/g, '\\$')));
}

/** Metin siparişi siliyor mu: `.delete(<orders adı>)` ya da ham SQL'de / göçte `DELETE FROM orders` */
function siparisSiler(s: string): boolean {
  if (/delete\s+from\s+[`"'\[]?orders\b/i.test(s)) return true;
  return new RegExp(`\\.delete\\(\\s*(?:${ordersAdlari(s).join('|')})\\s*\\)`).test(s);
}

describe('silme denetiminin kendisi (yanlış alarmsız)', () => {
  it('takma adla, yapı çözmeyle, içe aktarmayla ve SQL ile silmeyi yakalar; başka tabloyu ve okumayı saymaz', () => {
    expect(siparisSiler('db.delete(schema.orders).run()')).toBe(true);
    expect(siparisSiler('const X = schema.orders;\nt.delete(X).where(eq(X.id, id)).run();')).toBe(true);
    expect(siparisSiler('const { orders, orderItems } = schema;\ndb.delete(orders).run();')).toBe(true);
    expect(siparisSiler('const { orders: S } = schema;\ndb.delete( S ).run();')).toBe(true);
    expect(siparisSiler("import { orders as Sip } from '../db/schema';\ndb.delete(Sip).run();")).toBe(true);
    expect(siparisSiler('DELETE FROM orders WHERE id = 1;')).toBe(true);
    expect(siparisSiler('delete from `orders`;')).toBe(true);
    expect(siparisSiler('DELETE FROM "orders";')).toBe(true);
    // Yanlış alarm yok
    expect(siparisSiler('db.delete(schema.orderItems).run(); db.delete(schema.ordersArchive).run();')).toBe(false);
    expect(siparisSiler('const O = schema.orders;\ndb.select().from(O).all(); db.delete(Other).run();')).toBe(false);
    expect(siparisSiler('const { orders } = schema;\ndb.select().from(orders).all();')).toBe(false);
    expect(siparisSiler('DELETE FROM order_items; DELETE FROM orders_fts;')).toBe(false);
    expect(siparisSiler('const Ox = schema.ordersX; db.delete(Ox).run();')).toBe(false);
  });
});
