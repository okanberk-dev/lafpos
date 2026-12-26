import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ProductDTO } from '@shared/types';
import { type Harness, startApp } from './harness';

/**
 * Mağaza satış ekranının "Ürün bul"unda stok adedi (KS35; sahibin kararı S-03, docs/KALANLAR.md). Sunucu araması
 * (`GET /api/urunler/ara`) mağaza kasasında stok defteri açıkken ve "Ürün bul'da stok adedini göster" ayarı açıkken
 * (varsayılan açık) bulunan stoklu ürünlerin bugünkü bakiyesini yeni, isteğe bağlı `stock` alanında verir (ürün kimliği →
 * adet; stok defterinin bakiyesi, Yönetim › Stok ve panele giden özetle aynı kaynak). Sınananlar:
 * (1) kesin ve "Benzer" sonuçların stoklu ürünlerinde adet görünür; hareketi olmayan stoklu ürün 0, eksi bakiye eksi;
 *     hizmet ürünü (stok takibi yok) alanda hiç yok, sıfır da yazılmaz;
 * (2) ayar kapalıyken yanıtta `stock` yok (alanların tamamı ve ürünler ayar açıkkenkiyle aynı); ayar yalnız `ayar.yonet`
 *     ile yazılır ve denetim kaydına girer;
 * (3) panelde açık bir sayım varken (kör sayım; kapsamı tam ya da bölüm) adet yanıtta yok, sayım kapanınca geri gelir;
 * (4) kafe kasasında arama ve ayar uçları 403 `profil_kapali`; mağazada stok özelliği kapalıyken adet ve ayar yok;
 * (5) ürünün son bilinen yeri (`shelf`) adedin ayarına ve kör sayıma bakmaz: adet yokken de gelir, adetten söz etmez.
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

/** Sahte Asil yönetim paneli: bağlantı sorusu `stok` işaretini, belge listesi açık belgelerin başlığını (`acik`) verir */
const panel = { acik: [] as unknown[], isaret: 1 };
const gercekFetch = globalThis.fetch;
async function sahtePanel(input: string | URL | Request): Promise<Response> {
  const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
  const simdi = new Date().toISOString();
  if (url.pathname === '/api/panel/pos/baglanti') return Response.json({ ok: true, surum: '', baglanti: {}, stok: { isaret: String(panel.isaret), v: 1 } });
  if (url.pathname === '/api/panel/pos/stok/belgeler') return Response.json({ v: 1, sube: 'marina', simdi, isaret: String(panel.isaret), belgeler: [], acik: panel.acik });
  return new Response(null, { status: 404 });
}

let h: Harness;
let client: typeof import('../server/db/client');
let sb: typeof import('../server/sync/stok-belgesi');
let bd: typeof import('../server/sync/baglanti-dagitim');

beforeAll(async () => {
  h = await startApp();
  client = await import('../server/db/client');
  sb = await import('../server/sync/stok-belgesi');
  bd = await import('../server/sync/baglanti-dagitim');
  const { env } = await import('../server/env');
  Object.assign(env, { lafmaliyetUrl: PANEL, lafmaliyetToken: 'l'.repeat(40) });
  globalThis.fetch = sahtePanel as typeof fetch;
}, 60_000);
afterAll(() => {
  globalThis.fetch = gercekFetch;
  h?.cleanup();
});

/** Listeyi yeni işaretle bir kez çeker (bağlantı sorusu ve tur) */
async function liste(acik: unknown[]) {
  panel.acik = acik;
  panel.isaret++;
  await bd.pullConnections();
  await sb.stokBelgeTuru({ neden: 'soru' });
}

type Ara = { products: ProductDTO[]; more: boolean; similarFrom: number; stock?: Record<string, number> };
const ara = async (q: string) => (await h.call<Ara>('kasa', 'GET', `/urunler/ara?q=${encodeURIComponent(q)}`)).json;
const aramaMetni = async (q: string) => {
  const r = await h.call<string>('kasa', 'GET', `/urunler/ara?q=${encodeURIComponent(q)}`);
  return JSON.stringify(r.json);
};

describe('kafe kasası (profil varsayılan)', () => {
  it('arama ve ayar uçları 403 profil_kapali; adet yok', async () => {
    for (const [kim, yontem, yol, govde] of [
      ['kasa', 'GET', '/urunler/ara?q=latte', undefined],
      ['patron', 'GET', '/urunler/stok-adedi', undefined],
      ['patron', 'PUT', '/urunler/stok-adedi', { goster: false }],
    ] as const) {
      const r = await h.call<{ code: string; stock?: unknown }>(kim, yontem, yol, govde);
      expect([yol, r.status, r.json.code]).toEqual([yol, 403, 'profil_kapali']);
      expect(r.json.stock).toBeUndefined();
    }
  });
});

describe('mağaza kasası', () => {
  const id: Record<string, string> = {};
  beforeAll(async () => {
    const { profilHaber } = await import('../server/sync/panel-profil');
    expect(['uygulandi', 'ayni']).toContain(profilHaber(PERAKENDE_KE));
    const kat = client.db.select().from(client.schema.categories).all().find((c) => !c.extSource)!.id;
    const yeni = async (body: Record<string, unknown>) => (await h.ok<{ id: string }>('patron', 'POST', '/admin/products', { categoryId: kat, kdvRate: 16, price: 189000, ...body })).id;
    id.yastik = await yeni({ name: 'Cotton Pillow', barcode: '6001234500012', sku: 'PIL-WHT-5070' });
    id.kilif = await yeni({ name: 'Cotton Pillow Case', sku: 'PIL-CASE' });
    id.ambalaj = await yeni({ name: 'Cotton gift wrapping', isService: true });
    id.havlu = await yeni({ name: 'Bath Towel', sku: 'TWL-1' });
    // Stok defterinin bakiyesi (Yönetim › Stok'un ve panele giden özetin kaynağı); kılıfın hareketi yok
    const now = Date.now();
    client.db.insert(client.schema.stockBalances).values([
      { productId: id.yastik, qty: 7, updatedAt: now },
      { productId: id.havlu, qty: -2, updatedAt: now },
    ]).run();
  });

  it('(1) kesin sonuçlarda stoklu ürünün adedi; hareketsiz stoklu ürün 0; hizmet ürünü alanda yok', async () => {
    const r = await ara('cotton');
    expect(r.products.map((p) => p.name)).toEqual(['Cotton Pillow', 'Cotton Pillow Case', 'Cotton gift wrapping']);
    expect(r.stock).toEqual({ [id.yastik!]: 7, [id.kilif!]: 0 });
    expect(Object.keys(r)).toEqual(['products', 'more', 'similarFrom', 'stock']);
    // Ürünler ayarsız yanıttakiyle aynı biçimde (adet ürüne yazılmaz)
    for (const p of r.products) expect(p).not.toHaveProperty('stock');
  });

  it('(1) "Benzer" bölümünde de adet; eksi bakiye eksi; bakiye değişince yeni değer', async () => {
    const b = await ara('towek');
    expect(b.products.map((p) => p.name)).toEqual(['Bath Towel']);
    expect(b.similarFrom).toBe(0);
    expect(b.stock).toEqual({ [id.havlu!]: -2 });
    client.db.update(client.schema.stockBalances).set({ qty: 5 }).run();
    expect((await ara('towel')).stock).toEqual({ [id.havlu!]: 5 });
    expect((await ara('cotton')).stock).toEqual({ [id.yastik!]: 5, [id.kilif!]: 0 });
  });

  it('(1) sonuçsuz ya da yalnız hizmet bulan aramada alan yok', async () => {
    expect(await ara('')).toEqual({ products: [], more: false, similarFrom: 0 });
    expect(await ara('zzqq')).toEqual({ products: [], more: false, similarFrom: 0 });
    const r = await ara('gift');
    expect(r.products.map((p) => p.name)).toEqual(['Cotton gift wrapping']);
    expect(r).not.toHaveProperty('stock');
  });

  it('(2) ayar varsayılan açık; yalnız ayar.yonet yazar; kapalıyken yanıtta adet yok, gerisi aynı', async () => {
    expect(await h.ok('patron', 'GET', '/urunler/stok-adedi')).toEqual({ goster: true });
    expect((await h.call('kasa', 'GET', '/urunler/stok-adedi')).status).toBe(403);
    expect((await h.call('kasa', 'PUT', '/urunler/stok-adedi', { goster: false })).status).toBe(403);
    expect((await h.call('patron', 'PUT', '/urunler/stok-adedi', { goster: 'hayir' })).status).toBe(422);
    const acik = await ara('cotton');
    expect(await h.ok('patron', 'PUT', '/urunler/stok-adedi', { goster: false })).toEqual({ goster: false });
    expect(await h.ok('mudur', 'GET', '/urunler/stok-adedi')).toEqual({ goster: false });
    const kapali = await ara('cotton');
    expect(kapali).not.toHaveProperty('stock');
    const { stock: _, ...gerisi } = acik;
    expect(kapali).toEqual(gerisi);
    expect(await aramaMetni('cotton')).toBe(JSON.stringify(gerisi));
    const kayit = client.db.select().from(client.schema.auditLog).all().filter((a) => a.action === 'stok.urunBulAdet');
    expect(kayit).toHaveLength(1);
    expect(kayit[0]!.message).toContain('kapattı');
    // Aynı değer yeniden yazılınca kayıt yok; açınca adet geri gelir
    await h.ok('patron', 'PUT', '/urunler/stok-adedi', { goster: false });
    expect(await h.ok('patron', 'PUT', '/urunler/stok-adedi', { goster: true })).toEqual({ goster: true });
    expect(client.db.select().from(client.schema.auditLog).all().filter((a) => a.action === 'stok.urunBulAdet')).toHaveLength(2);
    expect((await ara('cotton')).stock).toEqual(acik.stock);
  });

  it('(3) panelde açık sayım varken (kör sayım) adet yanıtta yok; mal kabul açıkken var; sayım kapanınca geri gelir', async () => {
    const acildi = new Date().toISOString();
    await liste([{ id: 7, tur: 'mal_kabul', acildi }]);
    expect((await ara('cotton')).stock).toEqual({ [id.yastik!]: 5, [id.kilif!]: 0 });
    for (const kapsam of ['tam', 'bolum']) {
      await liste([{ id: 7, tur: 'mal_kabul', acildi }, { id: 8, tur: 'sayim', kapsam, acildi }]);
      const r = await ara('cotton');
      expect(r, kapsam).not.toHaveProperty('stock');
      expect(r.products.map((p) => p.name)).toEqual(['Cotton Pillow', 'Cotton Pillow Case', 'Cotton gift wrapping']);
      expect((await ara('towek')).stock).toBeUndefined();
    }
    // Yönetim › Stok'un açık belgeleri sayımı yalnız başlığıyla taşır (kasadan okutulur, KP-55b): adet ve beklenen yok
    expect((await h.ok<{ acik: unknown[] }>('patron', 'GET', '/stock/belgeler')).acik).toEqual([
      { belge: 7, tur: 'mal_kabul', acildi: Date.parse(acildi) },
      { belge: 8, tur: 'sayim', kapsam: 'bolum', acildi: Date.parse(acildi) },
    ]);
    await liste([]);
    expect((await ara('cotton')).stock).toEqual({ [id.yastik!]: 5, [id.kilif!]: 0 });
  });

  it('(5) son bilinen yer ayar kapalıyken ve sayım sürerken de kasiyere gelir; yanında adet yok', async () => {
    const P = client.schema.products;
    let an = Date.now();
    const yaz = (shelfText: string | null) => client.db.update(P).set({ shelfText, updatedAt: ++an }).where(eq(P.id, id.yastik!)).run();
    const acik = await ara('cotton');
    expect(acik.products.some((p) => 'shelf' in p)).toBe(false);
    yaz('Raf 3 · Arka depo: R1');
    try {
      const yerler = (r: Ara) => r.products.map((p) => p.shelf);
      const beklenen = ['Raf 3 · Arka depo: R1', undefined, undefined];
      const adetli = await ara('cotton');
      expect([yerler(adetli), adetli.stock]).toEqual([beklenen, acik.stock]);
      await h.ok('patron', 'PUT', '/urunler/stok-adedi', { goster: false });
      const kapali = await ara('cotton');
      expect([yerler(kapali), 'stock' in kapali]).toEqual([beklenen, false]);
      await h.ok('patron', 'PUT', '/urunler/stok-adedi', { goster: true });
      for (const kapsam of ['tam', 'bolum']) {
        await liste([{ id: 9, tur: 'sayim', kapsam, acildi: new Date().toISOString() }]);
        expect(await ara('cotton'), kapsam).toEqual(kapali);
      }
    } finally {
      await liste([]);
      yaz(null);
    }
    expect(await ara('cotton')).toEqual(acik);
  });

  it('(4) stok özelliği kapalı mağazada adet ve ayar yok', async () => {
    const { profilHaber } = await import('../server/sync/panel-profil');
    expect(profilHaber({ ...PERAKENDE_KE, ozellikler: ['barkod', 'mobilpara'] })).toBe('uygulandi');
    const r = await ara('cotton');
    expect(r.products.length).toBe(3);
    expect(r).not.toHaveProperty('stock');
    expect((await h.call<{ code: string }>('patron', 'GET', '/urunler/stok-adedi')).json.code).toBe('profil_kapali');
    expect(profilHaber(PERAKENDE_KE)).toBe('uygulandi');
    expect((await ara('cotton')).stock).toEqual({ [id.yastik!]: 5, [id.kilif!]: 0 });
  });
});
