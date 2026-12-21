import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import type { StokBelgeDurumuDTO, StokMalKabulDTO, StokOkutmaDTO } from '@shared/stok-belgesi';
import { type Harness, PINS, startApp } from './harness';

/**
 * Kasada okuyucuyla mal kabul (KP-55a; server/sync/stok-belgesi.ts `malKabulOkut`, sözleşme docs/03-ENTEGRASYON.md §4l ›
 * Bildirimler `olaylar`). Sahte panel belge listesinde açık mal kabulü (`acik`) verir ve okutma olaylarını belgenin olay
 * kümesine kimlikle (bir kez) yazar; telefonun okuttukları aynı kümeye doğrudan girer. Sınananlar:
 * (1) telefondan ve kasadan okutulan adetler panelin tek belgesinde toplanır; kasa olayları sözleşmenin biçiminde gider
 *     (panelin şemasının kopyasıyla), 20 olayda ya da 2 sn'de bir toplu;
 * (2) internet yokken olaylar kuyrukta bekler, gelince bir kez gider; yanıtı kaybolan gönderim aynı kimliklerle yeniden
 *     gider, panel yinelenen der, belgede olay bir kez kalır; belgenin en eski bekleyen olayı beklerken sonrakiler de bekler;
 * (3) kafe kasasında uç 403, istek yok.
 * Ayrıca: geri alma (eksi olay), kapanan belge (`belge_kapali`: düşer, "yazılmadı"), listeden çıkan belge, 100'lük gövdeler.
 * Panelin şemaları: Asil yönetim paneli deposu src/lib/perakende/stok-kasa.ts `olaylarSemasi` ve
 * src/lib/perakende/stok-belgesi.ts `okutmaSemasi` (uuid, adet, geri alma kuralı)
 */

const PANEL = 'https://ladmin.example.test';
const PERAKENDE_KE = {
  v: 1,
  ulke: 'KE',
  isTuru: 'perakende',
  sektor: 'ev_yasam',
  paraBirimi: 'KES',
  yerel: 'en-KE',
  kesir: 0,
  dil: 'en',
  vergi: { varsayilan: 'B', kodlar: [{ kod: 'B', oran: 16 }, { kod: 'C', oran: 0 }, { kod: 'A', oran: 0, muaf: true }] },
  ozellikler: ['barkod', 'mobilpara', 'stok'],
} as const;

// ─── Panelin gövde şeması (kopya; kaynak yukarıda) ──────────────────────────
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const kimlik = z.number().int().min(1).max(2_147_483_647);
const kasaOlayi = z
  .object({
    id: z.string().regex(UUID),
    perakendeId: kimlik.nullish(),
    barkod: z.string().max(80).nullish(),
    adet: z
      .number()
      .int()
      .min(-100_000)
      .max(100_000)
      .refine((v) => v !== 0),
    geriAlinan: z.string().regex(UUID).nullish(),
    bolum: z.string().max(40).nullish(),
    kisi: z.string().max(60).nullish(),
    zaman: z.iso.datetime({ offset: true }),
  })
  .strict()
  .refine((o) => o.perakendeId != null || o.barkod != null)
  .refine((o) => o.adet > 0 || !!o.geriAlinan);
const OLAYLAR_SEMASI = z
  .object({
    // Konuşulan seviye: panel 1 … kendi seviyesini kabul eder (`seviyeGecerli`; seviye 3'te 1 … 3)
    v: z.number().int().min(1).max(3),
    sube: z.string(),
    kasa: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/),
    belge: kimlik,
    gonderim: z.iso.datetime({ offset: true }),
    olaylar: z.array(kasaOlayi).min(1).max(200),
  })
  .strict();
type Olay = z.infer<typeof kasaOlayi>;

// ─── Sahte panel ────────────────────────────────────────────────────────────
const BARKOD = { nevresim: '6001234567890', havlu: '6001234567906' };
/** Panelin kataloğu: barkod → perakende kimliği (nevresim kasada `r184`; havlu kasada açılmış, panelde 185) */
const KATALOG = new Map([
  [BARKOD.nevresim, 184],
  [BARKOD.havlu, 185],
]);
/** `son-atla`: panel gönderimin son olayını yazmaz, 200 ile sayıları döner (olay başına sessiz ret: `adetle_sayilmiyor` gibi) */
type Cevap = Response | 'ag' | 'yazip-kop' | 'son-atla' | null;
const panel = {
  acik: [] as unknown[],
  isaret: 1,
  /** Belge → olay kimliği → olay (cihazla) */
  belgeler: new Map<number, Map<string, Olay & { cihaz: string }>>(),
  /** Olaylar ucuna gelen gövdeler */
  govdeler: [] as Record<string, unknown>[],
  olayHatasi: null as null | ((n: number) => Cevap),
  istekler: [] as string[],
};
const gercekFetch = globalThis.fetch;

/** Panelin olay yazımı: kimlik başına bir kez (yinelenen sayılır) */
function olaylariYaz(belge: number, cihaz: string, olaylar: Olay[]) {
  const kume = panel.belgeler.get(belge) ?? new Map();
  panel.belgeler.set(belge, kume);
  let yazilan = 0;
  let yinelenen = 0;
  for (const o of olaylar) {
    if (kume.has(o.id.toLowerCase())) yinelenen++;
    else {
      kume.set(o.id.toLowerCase(), { ...o, cihaz });
      yazilan++;
    }
  }
  return { yazilan, yinelenen };
}

/** Belgenin ürün başına toplamı (telefon ve kasa birlikte; perakende kimliği yoksa barkodla eşlenir) */
function toplamlar(belge: number): Record<number, number> {
  const out: Record<number, number> = {};
  const kume = panel.belgeler.get(belge) ?? new Map();
  for (const o of kume.values()) {
    const asil = o.geriAlinan ? kume.get(o.geriAlinan) : o;
    const urun = asil?.perakendeId ?? (asil?.barkod ? KATALOG.get(asil.barkod) : undefined);
    if (urun) out[urun] = (out[urun] ?? 0) + o.adet;
  }
  return out;
}

async function sahtePanel(input: string | URL | Request, init?: RequestInit): Promise<Response> {
  const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
  const method = (init?.method ?? 'GET').toUpperCase();
  panel.istekler.push(`${method} ${url.pathname}`);
  const simdi = new Date().toISOString();
  if (url.pathname === '/api/panel/pos/baglanti') return Response.json({ ok: true, surum: '', baglanti: {}, stok: { isaret: String(panel.isaret), v: 1 } });
  if (url.pathname === '/api/panel/pos/stok/belgeler') return Response.json({ v: 1, sube: 'marina', simdi, isaret: String(panel.isaret), belgeler: [], acik: panel.acik });
  if (url.pathname === '/api/panel/pos/stok/belge/olaylar') {
    const govde = JSON.parse(String(init?.body)) as Record<string, unknown>;
    panel.govdeler.push(govde);
    const g = OLAYLAR_SEMASI.parse(govde);
    const h = panel.olayHatasi?.(panel.govdeler.length);
    if (h === 'ag') throw new TypeError('fetch failed');
    if (h === 'yazip-kop') {
      olaylariYaz(g.belge, `kasa:${g.kasa}`, g.olaylar);
      throw new TypeError('fetch failed');
    }
    if (h === 'son-atla') return Response.json({ ok: true, simdi, ...olaylariYaz(g.belge, `kasa:${g.kasa}`, g.olaylar.slice(0, -1)) });
    if (h) return h;
    return Response.json({ ok: true, simdi, ...olaylariYaz(g.belge, `kasa:${g.kasa}`, g.olaylar) });
  }
  return new Response(null, { status: 404 });
}

let h: Harness;
let client: typeof import('../server/db/client');
let sb: typeof import('../server/sync/stok-belgesi');
let bd: typeof import('../server/sync/baglanti-dagitim');
let internet: typeof import('../server/lib/internet');
let ayarlar: typeof import('../server/lib/settings');

beforeAll(async () => {
  h = await startApp();
  client = await import('../server/db/client');
  sb = await import('../server/sync/stok-belgesi');
  bd = await import('../server/sync/baglanti-dagitim');
  internet = await import('../server/lib/internet');
  ayarlar = await import('../server/lib/settings');
  const { env } = await import('../server/env');
  Object.assign(env, { lafmaliyetUrl: PANEL, lafmaliyetToken: 'l'.repeat(40) });
  globalThis.fetch = sahtePanel as typeof fetch;
}, 60_000);
afterAll(() => {
  globalThis.fetch = gercekFetch;
  h?.cleanup();
});

const olayIstekleri = () => panel.istekler.filter((i) => i.endsWith('/stok/belge/olaylar'));
const kutu = () => client.db.select().from(client.schema.outbox).all().filter((r) => r.target === 'lafmaliyet-stok-belge' && r.kind === 'olaylar');
const okut = (belge: number, kod: string, adet?: number) => h.call<StokOkutmaDTO>('patron', 'POST', `/stock/mal-kabul/${belge}/okut`, adet === undefined ? { kod } : { kod, adet });
const pencere = (belge: number) => h.ok<StokMalKabulDTO>('patron', 'GET', `/stock/mal-kabul/${belge}`);
const gonder = () => sb.stokBelgeKuyrugunuGonder();
const bekle = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Listeyi yeni işaretle bir kez çeker (bağlantı sorusu ve tur) */
async function liste(acik: unknown[]) {
  panel.acik = acik;
  panel.isaret++;
  await bd.pullConnections();
  await sb.stokBelgeTuru({ neden: 'soru' });
}

describe('kafe kasası (profil varsayılan)', () => {
  it('mal kabul uçları 403, panele okutma isteği yok', async () => {
    panel.acik = [{ id: 7, tur: 'mal_kabul', acildi: new Date().toISOString() }];
    await bd.pullConnections();
    await sb.stokBelgeTuru({ neden: 'soru' });
    expect((await okut(7, BARKOD.nevresim)).status).toBe(403);
    expect((await h.call('patron', 'GET', '/stock/mal-kabul/7')).status).toBe(403);
    expect((await h.call('patron', 'POST', '/stock/mal-kabul/7/geri-al', { olay: crypto.randomUUID() })).status).toBe(403);
    await gonder();
    expect(panel.istekler.filter((i) => i.includes('/api/panel/pos/stok/'))).toEqual([]);
    expect(kutu()).toEqual([]);
  });
});

describe('mağaza kasası', () => {
  let patronAdi = '';
  beforeAll(async () => {
    const { profilHaber } = await import('../server/sync/panel-profil');
    expect(['uygulandi', 'ayni']).toContain(profilHaber(PERAKENDE_KE));
    // Gerçek kullanım (deneme modunda okutma kapalı; ayrı test)
    ayarlar.updateSettings({ demoMode: false, okcProvider: 'kapali' });
    for (const [who, pin] of Object.entries(PINS)) await h.login(who, pin);
    const kat = client.db.select().from(client.schema.categories).all().find((c) => !c.extSource)!.id;
    const yeni = async (body: Record<string, unknown>) => (await h.ok<{ id: string }>('patron', 'POST', '/admin/products', { categoryId: kat, kdvRate: 16, price: 100000, ...body })).id;
    const nevresim = await yeni({ name: 'Nevresim takımı Bej', barcode: BARKOD.nevresim, sku: 'NV-BEJ-200' });
    await yeni({ name: 'Havlu Gri', barcode: BARKOD.havlu, sku: 'HV-GRI-70' });
    // Panelin perakende kalemi kasada `extSource: 'panel'`, `extId: 'r<numara>'` (menü eşitlemesi böyle yazar)
    client.db.update(client.schema.products).set({ extSource: 'panel', extId: 'r184' }).where(eq(client.schema.products.id, nevresim)).run();
    patronAdi = client.db.select().from(client.schema.users).all().find((u) => u.role === 'patron')!.name;
    panel.istekler = [];
  });
  beforeEach(() => {
    sb.stokBelgeZamanlama.olayBekleMs = 60_000;
    panel.olayHatasi = null;
    internet.resetInternet();
  });

  it('açık mal kabul listeden okunur (sayım ve bozuk başlık atlanır); açık olmayan belgeye okutma 409', async () => {
    expect((await okut(7, BARKOD.nevresim)).status).toBe(409);
    const acildi = '2026-12-18T08:00:00.000Z';
    await liste([{ id: 7, tur: 'mal_kabul', acildi }, { id: 8, tur: 'sayim', kapsam: 'tam', acildi }, { id: 0, tur: 'mal_kabul', acildi }, { tur: 'mal_kabul' }]);
    const d = await h.ok<StokBelgeDurumuDTO>('patron', 'GET', '/stock/belgeler');
    expect(d.acik).toEqual([{ belge: 7, tur: 'mal_kabul', acildi: Date.parse(acildi) }]);
    expect((await okut(8, BARKOD.nevresim)).status).toBe(409);
    const r = await okut(7, '');
    expect(r.status).toBe(422);
    expect(kutu()).toEqual([]);
  });

  it('(1) telefondan ve kasadan okutulanlar panelin tek belgesinde toplanır; olaylar sözleşmenin biçiminde, 2 sn toplu', async () => {
    // Telefon aynı belgeye 3 nevresim okuttu
    olaylariYaz(7, 'telefon-abc12345', [{ id: crypto.randomUUID(), perakendeId: null, barkod: BARKOD.nevresim, adet: 3, geriAlinan: null, bolum: null, kisi: null, zaman: new Date().toISOString() }]);
    sb.stokBelgeZamanlama.olayBekleMs = 150;
    const a = await okut(7, BARKOD.nevresim, 2);
    expect(a.status).toBe(200);
    expect(a.json).toMatchObject({ ad: 'Nevresim takımı Bej', barkod: BARKOD.nevresim, adet: 2, durum: 'bekliyor' });
    expect((await okut(7, ` ${BARKOD.havlu} `)).status).toBe(200);
    expect((await okut(7, '6009999999999')).status).toBe(200);
    // Hemen gitmez: 2 sn'lik toplu gönderim (testte 150 ms)
    expect(olayIstekleri()).toEqual([]);
    await bekle(400);
    expect(olayIstekleri()).toHaveLength(1);
    const g = OLAYLAR_SEMASI.parse(panel.govdeler.at(-1));
    expect(g.belge).toBe(7);
    expect(g.sube).toBe('marina');
    expect(Object.keys(panel.govdeler.at(-1)!).sort()).toEqual(['belge', 'gonderim', 'kasa', 'olaylar', 'sube', 'v']);
    expect(g.olaylar.map((o) => [o.perakendeId, o.barkod, o.adet, o.geriAlinan, o.bolum, o.kisi])).toEqual([
      [184, BARKOD.nevresim, 2, null, null, patronAdi],
      [null, BARKOD.havlu, 1, null, null, patronAdi],
      [null, '6009999999999', 1, null, null, patronAdi],
    ]);
    // Tek belge: telefonun 3'ü ve kasanın 2'si nevresimde, kasanın havlusu panelin kataloğuyla
    expect(toplamlar(7)).toEqual({ 184: 5, 185: 1 });
    const p = await pencere(7);
    expect(p.acik).toBe(true);
    expect(p.okutmalar.map((o) => [o.ad, o.adet, o.durum])).toEqual([
      [null, 1, 'gitti'],
      ['Havlu Gri', 1, 'gitti'],
      ['Nevresim takımı Bej', 2, 'gitti'],
    ]);
    expect([p.toplam, p.bekleyen, p.yazilmadi]).toEqual([4, 0, 0]);
    // Yönetim › Stok'un "panele gidecek" sayısına okutmalar girmez
    expect((await h.ok<StokBelgeDurumuDTO>('patron', 'GET', '/stock/belgeler')).gidecek).toBe(0);
  });

  it('20 olayda beklemeden gider; 120 olay 100 ve 20 olaylık iki gövdeyle, sırayla', async () => {
    panel.istekler = [];
    for (let i = 0; i < 19; i++) await okut(7, BARKOD.havlu);
    expect(olayIstekleri()).toEqual([]);
    await okut(7, BARKOD.havlu);
    await bekle(50);
    expect(olayIstekleri()).toHaveLength(1);
    expect(OLAYLAR_SEMASI.parse(panel.govdeler.at(-1)).olaylar).toHaveLength(20);
    // İnternet yokken birikenler: 120 olay, gelince 100 + 20
    panel.istekler = [];
    internet.noteUnreachable(new TypeError('fetch failed'));
    for (let i = 0; i < 120; i++) {
      const r = await okut(7, BARKOD.havlu);
      expect(r.status).toBe(200);
    }
    await gonder();
    expect(olayIstekleri()).toEqual([]);
    internet.noteReachable();
    await gonder();
    expect(olayIstekleri()).toHaveLength(2);
    const [b1, b2] = panel.govdeler.slice(-2).map((x) => OLAYLAR_SEMASI.parse(x));
    expect([b1!.olaylar.length, b2!.olaylar.length]).toEqual([100, 20]);
    const sira = kutu()
      .slice(-120)
      .map((r) => (r.payload as { olay: { id: string } }).olay.id);
    expect([...b1!.olaylar, ...b2!.olaylar].map((o) => o.id)).toEqual(sira);
    expect(toplamlar(7)[185]).toBe(1 + 20 + 120);
  });

  it('(2) internet yokken kuyrukta bekler, gelince bir kez gider; yanıtı kaybolan gönderim panelde bir kez yazılır', async () => {
    panel.istekler = [];
    sb.stokBelgeZamanlama.olayBekleMs = 50;
    internet.noteUnreachable(new TypeError('fetch failed'));
    const ids: string[] = [];
    for (let i = 0; i < 3; i++) ids.push((await okut(7, BARKOD.nevresim)).json.id);
    await bekle(200);
    await gonder();
    expect(olayIstekleri()).toEqual([]);
    expect((await pencere(7)).bekleyen).toBe(3);
    // İnternet döner: bekleyenler gönderimi (server/sync/catch-up.ts) bir kez gönderir
    internet.noteReachable();
    const { catchUp } = await import('../server/sync/catch-up');
    await catchUp();
    await gonder();
    await catchUp();
    expect(olayIstekleri()).toHaveLength(1);
    expect(OLAYLAR_SEMASI.parse(panel.govdeler.at(-1)).olaylar.map((o) => o.id)).toEqual(ids);
    expect(toplamlar(7)[184]).toBe(5 + 3);

    // Panel yazar ama yanıt kaybolur (zaman aşımı): aynı kimliklerle yeniden gider, yinelenen sayılır, belgede bir kez
    panel.istekler = [];
    panel.olayHatasi = () => (olayIstekleri().length === 1 ? 'yazip-kop' : null);
    const ikinci = [(await okut(7, BARKOD.nevresim, 4)).json.id];
    await gonder();
    expect(olayIstekleri()).toHaveLength(1);
    const ilkGovde = OLAYLAR_SEMASI.parse(panel.govdeler.at(-1));
    expect(kutu().find((r) => (r.payload as { olay: { id: string } }).olay.id === ikinci[0])!.sentAt).toBeNull();
    expect(toplamlar(7)[184]).toBe(12);
    // Ağ hatası interneti "yok" yaptı; dönüşü (bekleyenleri serbest bırakmadan) yalnız durum olarak işaretlenir
    expect(internet.internetState().state).toBe('yok');
    internet.noteReachable();
    // Yeni okutma eskisi beklerken tek başına gitmez (sıra): en eski bekleyen olay beklemede
    ikinci.push((await okut(7, BARKOD.nevresim, 1)).json.id);
    await gonder();
    expect(olayIstekleri()).toHaveLength(1);
    // Bekleme dolunca (internet dönüşü bekleyenleri serbest bırakır) ikisi birlikte, eskisi önce
    await catchUp();
    expect(olayIstekleri()).toHaveLength(2);
    const yeniden = OLAYLAR_SEMASI.parse(panel.govdeler.at(-1));
    expect(yeniden.olaylar.map((o) => o.id)).toEqual(ikinci);
    expect(yeniden.olaylar[0]).toEqual(ilkGovde.olaylar[0]);
    expect(yeniden.gonderim >= ilkGovde.gonderim).toBe(true);
    expect(toplamlar(7)[184]).toBe(13);
    expect(panel.belgeler.get(7)!.has(ikinci[0]!)).toBe(true);
    await catchUp();
    await gonder();
    expect(olayIstekleri()).toHaveLength(2);
    const p = await pencere(7);
    expect(p.bekleyen).toBe(0);
    expect(p.okutmalar.slice(0, 2).map((o) => o.durum)).toEqual(['gitti', 'gitti']);
  });

  it('geri alma: eksi adetli olay, bir kez; geri almanın geri alınması 409', async () => {
    const a = (await okut(7, BARKOD.nevresim, 2)).json;
    const once = toplamlar(7)[184]!;
    const g = await h.call<StokOkutmaDTO>('patron', 'POST', '/stock/mal-kabul/7/geri-al', { olay: a.id });
    expect(g.status).toBe(200);
    expect(g.json).toMatchObject({ adet: -2, geriAlinan: a.id, ad: 'Nevresim takımı Bej' });
    expect((await h.call('patron', 'POST', '/stock/mal-kabul/7/geri-al', { olay: a.id })).status).toBe(409);
    expect((await h.call('patron', 'POST', '/stock/mal-kabul/7/geri-al', { olay: g.json.id })).status).toBe(409);
    expect((await h.call('patron', 'POST', '/stock/mal-kabul/7/geri-al', { olay: crypto.randomUUID() })).status).toBe(404);
    await gonder();
    const son = OLAYLAR_SEMASI.parse(panel.govdeler.at(-1)).olaylar;
    expect(son.map((o) => [o.adet, o.geriAlinan])).toEqual([
      [2, null],
      [-2, a.id],
    ]);
    expect(toplamlar(7)[184]).toBe(once);
    const p = await pencere(7);
    expect(p.okutmalar.find((o) => o.id === a.id)!.geriAlindi).toBe(true);
  });

  it('panel belgeyi kapattı (belge_kapali): olaylar düşer, "yazılmadı", yeniden denenmez; listeden çıkan belgeye okutma 409', async () => {
    panel.istekler = [];
    panel.olayHatasi = () => Response.json({ error: 'belge_kapali' }, { status: 409 });
    await okut(7, BARKOD.havlu, 2);
    await okut(7, BARKOD.havlu, 3);
    await gonder();
    expect(olayIstekleri()).toHaveLength(1);
    const p = await pencere(7);
    expect(p.yazilmadi).toBe(2);
    expect(p.okutmalar.slice(0, 2).map((o) => o.durum)).toEqual(['yazilmadi', 'yazilmadi']);
    const { catchUp } = await import('../server/sync/catch-up');
    await catchUp();
    await gonder();
    expect(olayIstekleri()).toHaveLength(1);
    expect(client.db.select().from(client.schema.auditLog).all().filter((r) => r.action === 'stok.okutma_dusuruldu')).toHaveLength(1);
    // Yazılmayan okutma geri alınamaz
    expect((await h.call('patron', 'POST', '/stock/mal-kabul/7/geri-al', { olay: p.okutmalar[0]!.id })).status).toBe(409);
    // Panel mal kabulü tamamladı: listede açık değil, pencere kapalı der, okutma 409
    await liste([]);
    expect((await h.ok<StokBelgeDurumuDTO>('patron', 'GET', '/stock/belgeler')).acik).toEqual([]);
    expect((await pencere(7)).acik).toBe(false);
    const r = await okut(7, BARKOD.havlu);
    expect(r.status).toBe(409);
    expect((r.json as unknown as { code: string }).code).toBe('mal_kabul_kapali');
  });

  describe('inceleme düzeltmeleri', () => {
    beforeAll(async () => {
      await liste([{ id: 9, tur: 'mal_kabul', acildi: '2026-12-18T09:00:00.000Z' }]);
    });
    const gidenSayisi = () => kutu().length;

    it('deneme modunda okutma ve geri alma 409 training_mode, kayıt yok; önceden kuyruğa girenler deneme bitince gider', async () => {
      panel.istekler = [];
      internet.noteUnreachable(new TypeError('fetch failed'));
      const once = (await okut(9, BARKOD.nevresim, 2)).json;
      internet.noteReachable();
      ayarlar.updateSettings({ demoMode: true });
      try {
        const n = gidenSayisi();
        const r = await okut(9, BARKOD.nevresim);
        expect(r.status).toBe(409);
        expect((r.json as unknown as { code: string }).code).toBe('training_mode');
        const g = await h.call('patron', 'POST', '/stock/mal-kabul/9/geri-al', { olay: once.id });
        expect(g.status).toBe(409);
        expect((g.json as unknown as { code: string }).code).toBe('training_mode');
        expect(gidenSayisi()).toBe(n);
        // Kuyruktaki gerçek okutma deneme sürerken gitmez, düşmez
        await gonder();
        expect(olayIstekleri()).toEqual([]);
        const p = await pencere(9);
        expect([p.egitim, p.bekleyen]).toEqual([true, 1]);
      } finally {
        ayarlar.updateSettings({ demoMode: false });
      }
      await gonder();
      expect(olayIstekleri()).toHaveLength(1);
      expect(OLAYLAR_SEMASI.parse(panel.govdeler.at(-1)).olaylar.map((o) => o.id)).toEqual([once.id]);
      expect((await pencere(9)).egitim).toBe(false);
    });

    it('kesirli birimli ürün (metre, kg) kasada 409; görünmez karakterler atılır, yalnız onlardan oluşan kod 400', async () => {
      const kat = client.db.select().from(client.schema.categories).all().find((c) => !c.extSource)!.id;
      await h.ok('patron', 'POST', '/admin/products', { categoryId: kat, kdvRate: 16, price: 120000, name: 'Keten kumaş', barcode: '6001234567913', saleUnit: 'metre' });
      const n = gidenSayisi();
      const r = await okut(9, '6001234567913');
      expect(r.status).toBe(409);
      expect((r.json as unknown as { code: string }).code).toBe('adetle_sayilmiyor');
      const bos = await okut(9, '\u001d\u200b\u001d');
      expect(bos.status).toBe(400);
      expect((bos.json as unknown as { code: string }).code).toBe('kod_bos');
      expect(gidenSayisi()).toBe(n);
      // GS1 ayırıcısı ve sıfır genişlikli boşluk kodun içinden atılır: ürün bulunur, panele temiz kod gider
      const a = await okut(9, '\u001d6001234567906\u200b');
      expect(a.status).toBe(200);
      expect(a.json).toMatchObject({ ad: 'Havlu Gri', barkod: BARKOD.havlu });
      await gonder();
      expect(OLAYLAR_SEMASI.parse(panel.govdeler.at(-1)).olaylar.at(-1)!.barkod).toBe(BARKOD.havlu);
    });

    it('panel gönderimin bir olayını yazmazsa (200, sayıyla) gönderimin satırları "panelde denetleyin", denetim kaydı', async () => {
      panel.istekler = [];
      panel.olayHatasi = () => 'son-atla';
      const ids = [(await okut(9, BARKOD.havlu)).json.id, (await okut(9, BARKOD.havlu, 4)).json.id];
      await gonder();
      expect(olayIstekleri()).toHaveLength(1);
      expect(panel.belgeler.get(9)!.has(ids[0]!)).toBe(true);
      expect(panel.belgeler.get(9)!.has(ids[1]!)).toBe(false);
      const p = await pencere(9);
      expect(p.eksik).toBe(1);
      expect(p.okutmalar.filter((o) => ids.includes(o.id)).map((o) => o.durum)).toEqual(['denetle', 'denetle']);
      expect(p.bekleyen).toBe(0);
      const kayit = client.db.select().from(client.schema.auditLog).all().filter((r) => r.action === 'stok.okutma_eksik');
      expect(kayit).toHaveLength(1);
      // Yeniden gönderilmez; sonraki tam yazılan gönderim "Panelde"
      panel.olayHatasi = null;
      const yeni = (await okut(9, BARKOD.havlu)).json.id;
      await gonder();
      expect(olayIstekleri()).toHaveLength(2);
      expect(OLAYLAR_SEMASI.parse(panel.govdeler.at(-1)).olaylar.map((o) => o.id)).toEqual([yeni]);
      const p2 = await pencere(9);
      expect(p2.okutmalar.find((o) => o.id === yeni)!.durum).toBe('gitti');
      expect(p2.eksik).toBe(1);
    });

    it('saklama süresini geçen düşürülmüş okutma kayıtları yeni kayıtla silinir', async () => {
      const dusen = kutu().filter((r) => r.response && r.sentAt == null);
      expect(dusen.length).toBeGreaterThan(0);
      const eski = Date.now() - 91 * 86_400_000;
      for (const r of dusen) client.db.update(client.schema.outbox).set({ createdAt: eski }).where(eq(client.schema.outbox.id, r.id)).run();
      expect((await okut(9, BARKOD.havlu)).status).toBe(200);
      const kalan = new Set(kutu().map((r) => r.id));
      expect(dusen.some((r) => kalan.has(r.id))).toBe(false);
    });
  });
});
