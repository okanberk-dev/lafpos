import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import type { OrderDTO } from '@shared/types';
import { type Harness, PINS, startApp } from './harness';

/**
 * Uygulanan stok belgesinin defterdeki sırası (`stock_docs_applied.sira`) ve sayımın ayrıntısı (`detail`): belgeyle aynı
 * işlemde yazılır (server/services/stok-belgesi.ts), panele giden gövde, bakiye, hareket ve ekran değişmez. Sınananlar:
 * - göç 0043 yalnız boş bırakılabilir sütun ekler;
 * - sıra: belgeden önceki en büyük hareket numarası; en üstteki hareketler silinse de önceki belgenin altına düşmez;
 * - ayrıntı: yer, bitiş, kapsam, karar, sayılan satırlar (ürün ve ilk okutma), panelde reddedilenler (tek satır, grubun
 *   satırı, kasada karşılığı bulunmayan, koduyla eşlenen), uygulanmayanlar ve sıfırlamanın dokunmadığı ürünler;
 * - kasanın yazdığı ayrıntı, sayımların yeniden hesabına (server/services/stok-sayim-duzelt.ts) olduğu gibi yeter;
 * - tam sayımın ayrıntısı geniş katalogda da küçüktür.
 */

const PANEL = 'https://ladmin.example.test';
const DK = 60_000;
const DEPO = 4;
const PERAKENDE_KE = {
  v: 1, ulke: 'KE', isTuru: 'perakende', sektor: 'ev_yasam', paraBirimi: 'KES', yerel: 'en-KE', kesir: 0, dil: 'en',
  vergi: { varsayilan: 'B', kodlar: [{ kod: 'B', oran: 16 }] }, ozellikler: ['barkod', 'mobilpara', 'stok'],
} as const;

const panel = { isaret: 0, belgeler: [] as unknown[], govdeler: [] as { yol: string; body: Record<string, unknown> }[] };
const gercekFetch = globalThis.fetch;
async function sahtePanel(input: string | URL | Request, init?: RequestInit): Promise<Response> {
  const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
  const simdi = new Date().toISOString();
  if (url.pathname === '/api/panel/pos/baglanti') return Response.json({ ok: true, surum: '', baglanti: {}, stok: { isaret: String(panel.isaret), v: 3 } });
  if (url.pathname === '/api/panel/pos/stok/belgeler')
    return Response.json({ v: 3, sube: 'marina', simdi, isaret: String(panel.isaret), depolar: [{ id: DEPO, ad: 'Arka depo', kod: null, aktif: true }], belgeler: panel.belgeler, acik: [] });
  if (!url.pathname.startsWith('/api/panel/pos/stok/')) return new Response(null, { status: 404 });
  panel.govdeler.push({ yol: url.pathname.split('/').pop()!, body: JSON.parse(String(init?.body)) as Record<string, unknown> });
  return Response.json({ ok: true, simdi, tekrar: false });
}

let h: Harness;
let client: typeof import('../server/db/client');
let sb: typeof import('../server/sync/stok-belgesi');
let bd: typeof import('../server/sync/baglanti-dagitim');
let hizmet: typeof import('../server/services/stok-belgesi');
let duzelt: typeof import('../server/services/stok-sayim-duzelt');
let egitim = true;
/** Perakende kimliği → kasa ürünü. 1 ve 2 aynı ürün (2 stok koduyla); 8 kimliksiz (barkodla), 9 kesirli birim, 10 hizmet */
const u: Record<number, string> = {};
const KIMLIKSIZ_BARKOD = '6001234567920';

const iso = (ms: number) => new Date(ms).toISOString();
const belge = (id: number) => client.db.select().from(client.schema.stockDocsApplied).all().find((b) => b.panelDocId === id)!;
const hareketler = () => client.db.select().from(client.schema.stockMoves).all();
const enBuyuk = () => Math.max(0, ...hareketler().map((m) => m.id));
const bakiye = (id: string) => client.db.select().from(client.schema.stockBalances).all().find((b) => b.productId === id)?.qty ?? 0;
async function liste(...belgeler: unknown[]) {
  panel.belgeler = belgeler;
  panel.isaret++;
  await bd.pullConnections();
  await sb.stokBelgeTuru({ neden: 'soru' });
  await sb.stokBelgeKuyrugunuGonder();
}
const kabul = (id: number, satirlar: [number, number][], o: { depo?: number; an?: number } = {}) => ({
  id, surum: 1, tur: 'mal_kabul', durum: 'onaylandi', onaylandi: iso(o.an ?? Date.now() - 60 * DK), onaylayan: 'Onaylayan', ...(o.depo ? { depo: o.depo } : {}), satirlar: satirlar.map(([k, n]) => [k, k === 8 ? KIMLIKSIZ_BARKOD : null, null, n]),
});
const kod = (k: number) => [k === 8 ? KIMLIKSIZ_BARKOD : null, k === 2 ? 'KOD-1' : null];

interface SayimAyari {
  depo?: number;
  bolum?: number[];
  sifirla?: boolean;
  acilis?: boolean;
  /** Panelde onaylanmayan satırlar */
  red?: number[];
  /** Kasa sonucu hesapladıktan sonra, onaydan önce */
  sonuctanSonra?: (id: number) => void;
}
/** Sayımların saati: her sayım öncekinden bir dakika sonra yapılmış (hepsi mal kabullerden sonra, şimdiden önce) */
let saat = Date.now() - 40 * DK;
/** Sayımı bitirir, kasanın sonucuyla onaylar; `[kimlik, sayılan]`, satırlar 1 sn arayla okutulur */
async function say(id: number, satirlar: [number, number][], o: SayimAyari = {}) {
  const t = (saat += DK);
  const bitti = t + DK / 2;
  const ortak = { id, tur: 'sayim', kapsam: o.bolum ? 'bolum' : 'tam', ...(o.bolum ? { kapsamUrunler: o.bolum } : {}), acilis: !!o.acilis, bitti: iso(bitti), ...(o.depo ? { depo: o.depo } : {}) };
  const okutma = (i: number) => t + i * 1_000;
  await liste({ ...ortak, surum: 1, durum: 'kasada', satirlar: satirlar.map(([k, n], i) => [k, ...kod(k), n, okutma(i), okutma(i)]) });
  const sonuc = panel.govdeler.filter((g) => g.yol === 'sonuc').at(-1)!.body as { belge: number; satirlar: [number, number, number, number][]; sayilmayanlar: [number, number][] };
  expect(sonuc.belge).toBe(id);
  o.sonuctanSonra?.(id);
  const fark = new Map(sonuc.satirlar.map((s) => [s[0], s[2]]));
  await liste({
    ...ortak, surum: 2, durum: 'onaylandi', onaylandi: iso(Date.now()), onaylayan: 'Onaylayan', egitim, sayilmayanlar: o.sifirla ? 'sifirla' : 'degistirme',
    satirlar: satirlar.flatMap(([k, n], i) => (o.red?.includes(k) ? [] : [[k, ...kod(k), n, okutma(i), fark.get(k) ?? 0]])),
    ...(o.sifirla ? { sifirla: sonuc.sayilmayanlar.map(([k, n]) => [k, ...kod(k), n]) } : {}),
  });
  expect(belge(id), `belge ${id} uygulanmadı`).toBeTruthy();
  return { okutma, bitti, detay: belge(id).detail! };
}
/** Kasa saati panelinkiyle aynı makinede: ölçülen fark birkaç ms */
const yakin = (a: number | null | undefined, b: number) => expect(Math.abs(a! - b)).toBeLessThan(2_000);

beforeAll(async () => {
  h = await startApp();
  client = await import('../server/db/client');
  sb = await import('../server/sync/stok-belgesi');
  bd = await import('../server/sync/baglanti-dagitim');
  hizmet = await import('../server/services/stok-belgesi');
  duzelt = await import('../server/services/stok-sayim-duzelt');
  const { env } = await import('../server/env');
  Object.assign(env, { lafmaliyetUrl: PANEL, lafmaliyetToken: 'l'.repeat(40) });
  globalThis.fetch = sahtePanel as typeof fetch;
  const { profilHaber } = await import('../server/sync/panel-profil');
  expect(profilHaber(PERAKENDE_KE)).toBe('uygulandi');
  for (const [who, pin] of Object.entries(PINS)) await h.login(who, pin);
  egitim = (await import('../server/lib/settings')).trainingMode();
  // Kurulum verisinin ürünleri kimliksizdir: listeyi kısa tutmak için kalkar
  client.db.update(client.schema.products).set({ hidden: true }).run();
  const kat = client.db.select().from(client.schema.categories).all().find((c) => !c.extSource)!.id;
  const yeni = async (k: number, body: Record<string, unknown>) => {
    u[k] = (await h.ok<{ id: string }>('patron', 'POST', '/admin/products', { name: `Ürün ${k}`, categoryId: kat, kdvRate: 16, price: 1000, ...body })).id;
    if (k !== 8) client.db.update(client.schema.products).set({ extSource: 'panel', extId: `r${k}` }).where(eq(client.schema.products.id, u[k]!)).run();
  };
  await yeni(1, { sku: 'KOD-1' });
  u[2] = u[1]!;
  for (const k of [3, 4, 5, 6, 7]) await yeni(k, {});
  await yeni(8, { barcode: KIMLIKSIZ_BARKOD });
  await yeni(9, { saleUnit: 'metre' });
  await yeni(10, { isService: true });
}, 60_000);
afterAll(() => {
  globalThis.fetch = gercekFetch;
  vi.restoreAllMocks();
  h?.cleanup();
});

/** Sıfırlamanın her sayımda dokunmadığı ürünler (kurulum verisinin kimliksizleri dışında) */
const testUrunleri = (l: string[]) => l.filter((id) => Object.values(u).includes(id)).sort();

describe('göç ve sıra', () => {
  it('göç 0043 yalnız üç boş bırakılabilir sütun ekler', async () => {
    const { readFileSync } = await import('node:fs');
    const sql = readFileSync(new URL('../drizzle/0043_belge_sirasi.sql', import.meta.url), 'utf8');
    expect(sql.split('--> statement-breakpoint').map((s) => s.trim())).toEqual([
      'ALTER TABLE `stock_docs_applied` ADD `sira` integer;',
      'ALTER TABLE `stock_docs_applied` ADD `detail` text;',
      'ALTER TABLE `stock_moves` ADD `original_qty` integer;',
    ]);
  });

  it('belgenin sırası kendinden önceki en büyük hareket numarası; sayım dışındaki belgede ayrıntı yok, hareketin ilk adedi boş', async () => {
    const once = enBuyuk();
    await liste(kabul(1, [[1, 10], [3, 20], [4, 5], [5, 7], [8, 3]]), kabul(2, [[3, 6], [6, 2]], { depo: DEPO }));
    expect([belge(1).sira, belge(1).detail]).toEqual([once, null]);
    expect(belge(2).sira).toBe(once + 5);
    expect(hareketler().filter((m) => m.ref === '1').map((m) => m.id)).toEqual([1, 2, 3, 4, 5].map((i) => once + i));
    expect(hareketler().every((m) => m.originalQty === null)).toBe(true);
  });
});

describe('sayımın ayrıntısı', () => {
  it('tam sayım, sayılmayanları sıfırla: satırlar, reddedilenler, uygulanmayanlar ve dokunulmayan ürünler', async () => {
    const once = enBuyuk();
    // 1 ve 2 aynı ürün, 2 reddedildi; 4 tek başına reddedildi; 77 kasada yok, reddedildi; 10 hizmet; 5 sıfırlanır; 6 ve 7'nin Mağaza'da adedi yok
    const s = await say(11, [[1, 6], [2, 3], [3, 19], [4, 1], [77, 2], [10, 1]], { sifirla: true, red: [2, 4, 77] });
    expect(belge(11).sira).toBe(once);
    expect(s.detay).toMatchObject({ kaynak: 'kasa', yer: null, acilis: false, kapsam: 'tam', kapsamUrunler: [], sayilmayanlar: 'sifirla' });
    yakin(s.detay.bitti, s.bitti);
    expect(s.detay.satirlar.map((r) => r.slice(0, 3))).toEqual([[1, u[1], 6], [3, u[3], 19]]);
    yakin(s.detay.satirlar[0]![3], s.okutma(0));
    yakin(s.detay.satirlar[1]![3], s.okutma(2));
    expect(s.detay.reddedilen!.map((r) => r.slice(0, 3))).toEqual([[2, u[1], 3], [4, u[4], 1], [77, null, null]]);
    yakin(s.detay.reddedilen![0]![3], s.okutma(1));
    expect(s.detay.uygulanmayan).toEqual([[10, u[10]]]);
    // 8 kimliksiz, 9 kesirli: sıfırlanmaz. 6 ve 7: sıfırlanacak bir şeyleri yoktu, listede değiller
    expect(testUrunleri(s.detay.disarida)).toEqual([u[8]!, u[9]!].sort());
    // Bitiş anı sıfırlanan ürünün hareketinin anıdır, ilk okutma sayılanınki
    const satir = (k: number) => hareketler().find((m) => m.ref === '11' && m.productId === u[k])!;
    expect([satir(5).qty, satir(5).effectiveAt]).toEqual([-7, s.detay.bitti]);
    expect([satir(1).qty, satir(1).effectiveAt]).toEqual([-1, s.detay.satirlar[0]![3]]);
    expect([bakiye(u[1]!), bakiye(u[4]!), bakiye(u[8]!)]).toEqual([9, 5, 3]);
  });

  it('panele giden uygulandı gövdesinde ve Yönetim › Stok yanıtında ayrıntı yok', async () => {
    const g = panel.govdeler.filter((x) => x.yol === 'uygulandi' && x.body.belge === 11).at(-1)!.body;
    expect(Object.keys(g).sort()).toEqual(['an', 'anahtar', 'bakiyeler', 'belge', 'egitim', 'kasa', 'sube', 'surum', 'uygulanan', 'uygulanmayan', 'v']);
    const sonuc = panel.govdeler.filter((x) => x.yol === 'sonuc' && x.body.belge === 11).at(-1)!.body;
    expect(Object.keys(sonuc).sort()).toEqual(['anahtar', 'belge', 'disarida', 'egitim', 'kasa', 'kasadaYok', 'satirlar', 'sayilmayanlar', 'sube', 'surum', 'v']);
    const st = await h.ok<{ uygulananlar: Record<string, unknown>[] }>('patron', 'GET', '/stock/belgeler');
    expect(Object.keys(st.uygulananlar[0]!).sort()).toEqual(['belge', 'bildirildi', 'egitim', 'surum', 'tur', 'uygulanmayan', 'at'].sort());
    const gecmis = await h.ok<{ hareketler: Record<string, unknown>[] }>('patron', 'GET', `/stock/${u[3]}/moves`);
    expect(gecmis.hareketler.some((m) => 'originalQty' in m || 'sira' in m)).toBe(false);
  });

  it('stok koduyla eşlenen satır tek başına reddedilince ürünü yine bilinir; sıfırlama ona dokunmaz', async () => {
    const s = await say(12, [[2, 9], [3, 19]], { sifirla: true, red: [2] });
    expect(s.detay.reddedilen!.map((r) => r.slice(0, 3))).toEqual([[2, u[1], 9]]);
    expect(bakiye(u[1]!)).toBe(9);
  });

  it('eski sürümün hesapladığı sonuçta koduyla eşlenen satırın ürünü yazmaz: ayrıntı bunu işaretler, eklenen sıfırlama satırı kesin sayılmaz', async () => {
    // 1 numara satılıp bitmiş: bitişte beklenen 0
    await liste({ id: 40, surum: 1, tur: 'cikis', durum: 'onaylandi', onaylandi: iso(saat + 1_000), onaylayan: 'Onaylayan', neden: 'numune', satirlar: [[1, null, null, bakiye(u[1]!)]] });
    expect(bakiye(u[1]!)).toBe(0);
    const O = client.schema.outbox;
    const eskiSonuc = (id: number) => {
      const r = client.db.select().from(O).all().find((x) => x.dedupeKey === `sonuc:${id}:1`)!;
      const p = structuredClone(r.payload) as { ozet: { kodla?: unknown } };
      expect(p.ozet.kodla).toEqual([[2, u[1]]]);
      delete p.ozet.kodla;
      client.db.update(O).set({ payload: p }).where(eq(O.id, r.id)).run();
    };
    const yeni = await say(41, [[2, 9], [4, 5]], { sifirla: true, red: [2] });
    expect(yeni.detay.reddedilen!.map((r) => r.slice(0, 3))).toEqual([[2, u[1], 9]]);
    expect(yeni.detay.reddedilenEksik).toBeUndefined();
    const eski = await say(42, [[2, 9], [4, 5]], { sifirla: true, red: [2], sonuctanSonra: eskiSonuc });
    expect(eski.detay.reddedilen!.map((r) => r.slice(0, 3))).toEqual([[2, null, 9]]);
    expect(eski.detay.reddedilenEksik).toBe(true);
    expect(eski.detay.disarida).not.toContain(u[1]);
    // Kasada karşılığı hiç olmamış satır eksik değildir
    const yok = await say(43, [[77, 9], [4, 5]], { sifirla: true, red: [77] });
    expect([yok.detay.reddedilen!.map((r) => r.slice(0, 3)), yok.detay.reddedilenEksik]).toEqual([[[77, null, null]], undefined]);
    // Stoğu bitiren hareket silinseydi 42'nin ekleyeceği satır "rafa bakılmalı" diye döner
    const d = { hareketler: hareketler().map((m) => (m.ref === '40' ? { ...m, type: 'satis' as const, ref: 'satis-40' } : m)), belgeler: [belge(41), belge(42)] };
    const x = duzelt.sayimlariDuzelt(d, { silinen: d.hareketler.filter((m) => m.ref === 'satis-40').map((m) => m.id) });
    expect(x.sifirlanan.filter((s) => s.productId === u[1])).toMatchObject([{ belge: 42, kesin: false }]);
  });

  it('sonuç kaydı silinmiş, grubu duran sayım: grubun reddedilen satırları yazılır, listenin eksik olduğu işaretlenir', async () => {
    // 1 ve 2 aynı ürün; 2 ve 4 reddedildi. 4 numara satılıp bitmiş: bitişte beklenen 0
    await liste({ id: 44, surum: 1, tur: 'cikis', durum: 'onaylandi', onaylandi: iso(saat + 1_000), onaylayan: 'Onaylayan', neden: 'numune', satirlar: [[4, null, null, bakiye(u[4]!)]] });
    expect(bakiye(u[4]!)).toBe(0);
    const O = client.schema.outbox;
    const sil = (id: number) => void client.db.delete(O).where(eq(O.dedupeKey, `sonuc:${id}:1`)).run();
    const s = await say(45, [[1, 6], [2, 3], [4, 1]], { sifirla: true, red: [2, 4], sonuctanSonra: sil });
    expect(s.detay.reddedilen!.map((r) => r.slice(0, 3))).toEqual([[2, u[1], 3]]);
    expect(s.detay.reddedilenEksik).toBe(true);
    // Reddedildiği yazılmamış 4 numaraya eklenecek satır "rafa bakılmalı" diye döner
    const d = { hareketler: hareketler().map((m) => (m.ref === '44' ? { ...m, type: 'satis' as const, ref: 'satis-44' } : m)), belgeler: [belge(45)] };
    const x = duzelt.sayimlariDuzelt(d, { silinen: d.hareketler.filter((m) => m.ref === 'satis-44').map((m) => m.id) });
    expect(x.sifirlanan.filter((r) => r.productId === u[4])).toMatchObject([{ belge: 45, kesin: false }]);
  });

  it('depoda bölüm sayımı, sayılmayanlar değişmesin: yer, bölümün ürünleri; dokunulmayan listesi boş', async () => {
    const s = await say(13, [[3, 6]], { depo: DEPO, bolum: [3, 6, 88] });
    expect(s.detay).toMatchObject({ yer: DEPO, kapsam: 'bolum', kapsamUrunler: [[3, u[3]], [6, u[6]], [88, null]], sayilmayanlar: 'degistirme', reddedilen: [], uygulanmayan: [], disarida: [] });
  });

  it('bölüm sayımında yalnız bölümün ürünleri; açılış sayımı ayrıntıda', async () => {
    const s = await say(14, [[3, 19]], { bolum: [3, 9], sifirla: true, acilis: true });
    expect(s.detay).toMatchObject({ acilis: true, disarida: [u[9]] });
  });

  it('sonuç kaydı yoksa reddedilenler bilinmiyor (null) diye yazılır', async () => {
    const okuma = hizmet.belgeOku({ id: 99, surum: 2, tur: 'sayim', durum: 'onaylandi', onaylandi: iso(Date.now()), kapsam: 'tam', bitti: iso(Date.now()), egitim, sayilmayanlar: 'degistirme', satirlar: [] });
    if (!okuma.ok || okuma.belge.durum !== 'onaylandi') throw new Error('okunamadı');
    const b = okuma.belge;
    const k = client.tx((t) => hizmet.uygulamaKarari(t, b, { fark: 0, simdi: Date.now(), egitim }));
    expect(k).toMatchObject({ tur: 'uygula', ayrinti: { reddedilen: null } });
  });
});

describe('kasanın yazdığı kayıt yeniden hesaba yeter', () => {
  const defter = () => ({ hareketler: hareketler(), belgeler: client.db.select().from(client.schema.stockDocsApplied).all() });
  const bakiyeler = () => ({
    toplam: new Map(client.db.select().from(client.schema.stockBalances).all().map((b) => [b.productId, b.qty])),
    depo: new Map(client.db.select().from(client.schema.stockLocationBalances).all().map((b) => [`${b.locationId}:${b.productId}`, b.qty])),
  });

  it('satış, sayım, satış: satışlar olmadan sayılan ürün sayıldığı kadar, sıfırlanan 0, dışarıdaki olduğu gibi', async () => {
    await liste(kabul(20, [[1, 11], [6, 4], [7, 2], [8, 7]], { an: Date.now() - 50 * DK }));
    const nakit = h.boot.paymentMethods.find((m) => m.kind === 'nakit')!.id;
    await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
    const sat = async (kalemler: [number, number][]) => {
      const o = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah' });
      const k = await h.ok<OrderDTO>('kasa', 'POST', `/orders/${o.id}/items`, { items: kalemler.map(([p, qty]) => ({ productId: u[p], qty })) });
      await h.ok('kasa', 'POST', `/orders/${o.id}/payments`, { methodId: nakit, amount: k.total });
      return o.id;
    };
    const m = client.schema.stockMoves;
    const siparisler = [await sat([[1, 5], [3, 4], [6, 4], [8, 6]])];
    // Satış önceki sayımla sıradaki sayımın arasında yapılmış olsun
    client.db.update(m).set({ at: saat + DK - 5_000 }).where(eq(m.ref, siparisler[0]!)).run();
    const s = await say(21, [[1, 14], [3, 15]], { sifirla: true });
    // Kimliksiz, kesirli ve bu kez listede olmayan hizmet
    expect(testUrunleri(s.detay.disarida)).toEqual([u[8]!, u[9]!, u[10]!].sort());
    siparisler.push(await sat([[1, 2], [7, 1]]));
    expect([1, 3, 6, 7, 8].map((k) => bakiye(u[k]!))).toEqual([12, 15 + 6, 2, -1, 4]);

    const once = defter();
    duzelt.duzeltmeyiDenetle(once, [], bakiyeler());
    const silinen = once.hareketler.filter((x) => siparisler.includes(x.ref!)).map((x) => x.id);
    expect(silinen).toHaveLength(6);
    const x = duzelt.sayimlariDuzelt(once, { silinen });
    // 6 numaranın Mağaza'daki 4 adedi satılmıştı, sayımda satırı yoktu: eksik sıfırlama satırı
    expect(x.sifirlanan).toEqual([{ belge: 21, productId: u[6], qty: -4, kesin: true }]);
    const degisen = new Map(x.degisen.map((d) => [d.id, d]));
    const yeni = [...once.hareketler.filter((r) => !silinen.includes(r.id)).map((r) => ({ ...r, ...degisen.get(r.id) })), ...x.eklenen.map((r, i) => ({ ...r, id: 1_000_000 + i }))];
    const b = duzelt.bakiyeleriTopla(yeni);
    duzelt.duzeltmeyiDenetle({ hareketler: yeni, belgeler: once.belgeler }, x.denetim, b);
    expect([1, 3, 6, 7, 8].map((k) => b.toplam.get(u[k]!))).toEqual([14, 15 + 6, 2, 0, 10]);
    expect([b.depo.get(`${DEPO}:${u[3]}`), b.depo.get(`${DEPO}:${u[6]}`)]).toEqual([6, 2]);
    // Hesap hiçbir şey yazmadı
    expect(defter()).toEqual(once);
  });

  it('aynı sıradaki belgeler saat ilerlemese ya da geri alınsa da uygulandıkları sırada durur', async () => {
    const okuma = (id: number) => {
      const r = hizmet.belgeOku({ id, surum: 2, tur: 'sayim', durum: 'onaylandi', onaylandi: iso(saat), kapsam: 'bolum', kapsamUrunler: [3], bitti: iso(saat), egitim, sayilmayanlar: 'degistirme', satirlar: [] });
      if (!r.ok || r.belge.durum !== 'onaylandi') throw new Error('okunamadı');
      return r.belge;
    };
    const { Effects } = await import('../server/lib/effects');
    const an = Date.now();
    // Numaralar uygulama sırasının tersine
    for (const [id, now] of [[59, an], [58, an], [57, an - 60 * DK]] as const)
      client.tx((t) => {
        const b = okuma(id);
        const k = hizmet.uygulamaKarari(t, b, { fark: 0, simdi: now, egitim });
        if (k.tur !== 'uygula') throw new Error('uygulanmadı');
        expect(hizmet.belgeyiUygula(t, new Effects(), b, k, { v: 3, sube: 'marina', kasa: 'k', egitim, fark: 0 }, now)).toBe(true);
      });
    expect(new Set([59, 58, 57].map((id) => belge(id).sira)).size).toBe(1);
    expect([59, 58, 57].map((id) => belge(id).appliedAt - an)).toEqual([0, 1, 2]);
    expect(duzelt.belgeleriSirala(defter()).slice(-3).map((b) => b.panelDocId)).toEqual([59, 58, 57]);
  });

  it('en üstteki hareketler silinmişken uygulanan belge, önceki belgenin önüne geçmez', async () => {
    const m = client.schema.stockMoves;
    const bosta = await say(22, [], { bolum: [7] });
    expect(bosta.detay.satirlar).toEqual([]);
    const sira = belge(22).sira!;
    expect(sira).toBe(enBuyuk());
    client.db.delete(m).where(eq(m.id, sira)).run();
    expect(enBuyuk()).toBeLessThan(sira);
    await liste(kabul(23, [[4, 1]]));
    expect(belge(23).sira).toBe(sira);
    expect(hareketler().find((x) => x.ref === '23')!.id).toBeGreaterThan(sira);
    expect(duzelt.belgeleriSirala(defter()).slice(-2).map((b) => b.panelDocId)).toEqual([22, 23]);
  });
});

it('10.000 ürünlük tam sayımın ayrıntısı 1 MB altında', () => {
  const n = 10_000;
  const { schema, tx } = client;
  const kat = client.db.select().from(schema.categories).all()[0]!.id;
  tx((t) => {
    for (let i = 0; i < n; i += 500)
      t.insert(schema.products)
        .values(Array.from({ length: 500 }, (_, j) => ({ id: `01KCENTVMX${String(i + j).padStart(16, '0')}`, categoryId: kat, name: `Raf ${i + j}`, price: 1, extSource: 'panel' as const, extId: `r${100_000 + i + j}` })))
        .run();
  });
  const an = Date.now();
  const okuma = hizmet.belgeOku({
    id: 900, surum: 2, tur: 'sayim', durum: 'onaylandi', onaylandi: iso(an), kapsam: 'tam', bitti: iso(an), egitim, sayilmayanlar: 'sifirla', sifirla: [],
    satirlar: Array.from({ length: n }, (_, i) => [100_000 + i, null, null, 12, an - 1000, 12]),
  });
  if (!okuma.ok || okuma.belge.durum !== 'onaylandi') throw new Error('okunamadı');
  const b = okuma.belge;
  const k = tx((t) => hizmet.uygulamaKarari(t, b, { fark: 0, simdi: an, egitim }));
  if (k.tur !== 'uygula') throw new Error('uygulanmadı');
  expect(k.ayrinti!.satirlar).toHaveLength(n);
  expect(JSON.stringify(k.ayrinti).length).toBeLessThan(1_000_000);
});
