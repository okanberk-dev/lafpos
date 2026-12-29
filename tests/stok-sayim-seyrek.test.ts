import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import { type Harness, PINS, startApp } from './harness';

/**
 * Sayım onayının iki seyrek hâli (docs/03-ENTEGRASYON.md §4l "Eşleme" ve "Saat ve sıra"; server/services/stok-belgesi.ts):
 * - **Ortak kod:** kasadaki tek ürün panelde iki ayrı ürünün barkoduyla stok kodunu taşıyor ve panel onayda satırın rakamını
 *   değiştirdi ya da satırı belgeden çıkardı (belge yanıtı, bölüm hesabı, ret). Kasa aynı bölüşümü yeniden hesaplar: sayım `yeniden_hesap` döngüsüne girmez, o
 *   satırlar uygulanmaz, kalanı uygulanır.
 * - **Saat:** kasanın saati ileri ya da geri alınınca belgenin ve satışın sayımdan önce mi sonra mı olduğu değişmez.
 * Zaman sahtedir ve kendiliğinden ilerlemez: `panelSaati` panelin, `Date` kasanın saatidir (`kasaSaati` kaydırır)
 */

const DK = 60_000;
const KE_VERGI = { varsayilan: 'B', kodlar: [{ kod: 'B', oran: 16 }] };
const PERAKENDE_KE = { v: 1, ulke: 'KE', isTuru: 'perakende', sektor: 'ev_yasam', paraBirimi: 'KES', yerel: 'en-KE', kesir: 0, dil: 'en', vergi: KE_VERGI, ozellikler: ['barkod', 'mobilpara', 'stok'] } as const;

let panelSaati = Date.now();
let kayma = 0;
/** Panelin saati ilerler, kasanınki onunla */
function gec(ms: number) {
  panelSaati += ms;
  vi.setSystemTime(panelSaati + kayma);
}
/** Kasanın saati panelinkinden bu kadar ileride (eksi: geride) */
function kasaSaati(ms: number) {
  kayma = ms;
  vi.setSystemTime(panelSaati + kayma);
}

const panel = { isaret: 100, v: 1, belgeler: [] as unknown[], bildirimler: [] as { yol: string; govde: Record<string, unknown> }[] };
const gercekFetch = globalThis.fetch;
async function sahtePanel(input: string | URL | Request, init?: RequestInit): Promise<Response> {
  const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
  const simdi = new Date(panelSaati).toISOString();
  if (url.pathname === '/api/panel/pos/baglanti') return Response.json({ ok: true, surum: '', baglanti: {}, stok: { isaret: String(panel.isaret), v: panel.v } }, { headers: { date: new Date(panelSaati).toUTCString() } });
  if (url.pathname === '/api/panel/pos/stok/belgeler') return Response.json({ v: Number(url.searchParams.get('v')), sube: 'marina', simdi, isaret: String(panel.isaret), belgeler: panel.belgeler, acik: [] });
  if (url.pathname.startsWith('/api/panel/pos/stok/belge/')) {
    panel.bildirimler.push({ yol: url.pathname.split('/').pop()!, govde: JSON.parse(String(init?.body)) });
    return Response.json({ ok: true, simdi, tekrar: false });
  }
  return new Response(null, { status: 404 });
}

let h: Harness;
let client: typeof import('../server/db/client');
let sb: typeof import('../server/sync/stok-belgesi');
let bd: typeof import('../server/sync/baglanti-dagitim');
let egitim = true;

beforeAll(async () => {
  h = await startApp();
  client = await import('../server/db/client');
  sb = await import('../server/sync/stok-belgesi');
  bd = await import('../server/sync/baglanti-dagitim');
  const { env } = await import('../server/env');
  Object.assign(env, { lafmaliyetUrl: 'https://ladmin.example.test', lafmaliyetToken: 'l'.repeat(40) });
  globalThis.fetch = sahtePanel as typeof fetch;
  const { profilHaber } = await import('../server/sync/panel-profil');
  expect(['uygulandi', 'ayni']).toContain(profilHaber(PERAKENDE_KE));
  for (const [who, pin] of Object.entries(PINS)) await h.login(who, pin);
  egitim = (await import('../server/lib/settings')).trainingMode();
  vi.useFakeTimers({ toFake: ['Date'], now: panelSaati });
}, 60_000);
afterAll(() => {
  vi.useRealTimers();
  globalThis.fetch = gercekFetch;
  h?.cleanup();
});

/** Panelin listesi bu belgelerdir; yeni işaretle bir tur ve bildirimlerin gönderimi */
async function liste(...belgeler: unknown[]) {
  panel.belgeler = belgeler;
  panel.isaret++;
  await bd.pullConnections();
  await sb.stokBelgeTuru({ neden: 'soru' });
  await sb.stokBelgeKuyrugunuGonder();
}

const iso = (ms: number) => new Date(ms).toISOString();
type Kod = readonly [perakendeId: number, barkod: string | null, sku: string | null];
let sayac = 0;
/** Panelin X'inin barkodunu, Y'sinin stok kodunu taşıyan tek kasa ürünü */
async function urunAc(): Promise<{ id: string; X: Kod; Y: Kod }> {
  const n = ++sayac;
  const barkod = `60070000${String(n).padStart(5, '0')}`;
  const sku = `ORTAK-${n}`;
  await h.login('patron', PINS.patron);
  const kat = client.db.select().from(client.schema.categories).all().find((c) => !c.extSource)!.id;
  const { id } = await h.ok<{ id: string }>('patron', 'POST', '/admin/products', { categoryId: kat, kdvRate: 16, price: 1000, name: `Deneme ürünü ${n}`, barcode: barkod, sku });
  return { id, X: [n * 10 + 1, barkod, null], Y: [n * 10 + 2, null, sku] };
}

let belgeNo = 1000;
/** Onaylı mal kabul; `an` panelin onay anı */
const malKabul = (an: number, ...satirlar: unknown[][]) => ({ id: ++belgeNo, surum: 1, tur: 'mal_kabul', durum: 'onaylandi', onaylandi: iso(an), satirlar });
interface Sayim {
  id: number;
  surum: number;
  kapsam: 'tam' | 'bolum';
  bitti: number;
}
const yeniSayim = (kapsam: 'tam' | 'bolum' = 'tam'): Sayim => ({ id: ++belgeNo, surum: 0, kapsam, bitti: panelSaati });
const baslik = (s: Sayim) => ({ id: s.id, surum: ++s.surum, tur: 'sayim', kapsam: s.kapsam, ...(s.kapsam === 'bolum' ? { kapsamUrunler: [] } : {}), acilis: false, bitti: iso(s.bitti) });

/** Sayımı kasaya sorar; satır başına kasanın bildirdiği `[beklenen, fark]` */
async function sor(s: Sayim, ...satirlar: [Kod, sayilan: number, ilk: number][]): Promise<Map<Kod, [number, number]>> {
  await liste({ ...baslik(s), durum: 'kasada', satirlar: satirlar.map(([kod, n, ilk]) => [...kod, n, ilk, ilk]) });
  const { govde } = panel.bildirimler.filter((x) => x.yol === 'sonuc').at(-1)!;
  expect(govde).toMatchObject({ belge: s.id, surum: s.surum });
  return new Map(satirlar.map(([kod]) => [kod, (govde.satirlar as number[][]).find((r) => r[0] === kod[0])!.slice(1, 3) as [number, number]]));
}
/** Onaylı sayım. Kasaya satırın adedi kasanın bildirdiği beklenen + panelin farkı olarak gider (panel: stok-kasa-cikti.ts) */
async function onayla(s: Sayim, sonuc: Map<Kod, [number, number]>, ...satirlar: [Kod, fark: number, ilk: number][]) {
  await liste({ ...baslik(s), durum: 'onaylandi', onaylandi: iso(panelSaati), egitim, sayilmayanlar: 'degistirme', satirlar: satirlar.map(([kod, fark, ilk]) => [...kod, sonuc.get(kod)![0] + fark, ilk, fark]) });
}

const hareketler = (id: string) => client.db.select().from(client.schema.stockMoves).all().filter((m) => m.productId === id);
const bakiye = (id: string) => client.db.select().from(client.schema.stockBalances).all().find((b) => b.productId === id)?.qty ?? 0;
const bildirilen = (belge: number, yol: string) => panel.bildirimler.filter((x) => x.yol === yol && x.govde.belge === belge).map((x) => x.govde);
const ayrinti = (belge: number) => client.db.select().from(client.schema.stockDocsApplied).all().find((u) => u.panelDocId === belge)?.detail;
/** Kasanın o anki saatiyle yazılan satış */
function sat(productId: string, n: number) {
  const { db, schema } = client;
  db.insert(schema.stockMoves).values({ productId, qty: -n, type: 'satis', ref: 'deneme-satisi', at: Date.now(), userId: null }).run();
  db.update(schema.stockBalances).set({ qty: sql`${schema.stockBalances.qty} - ${n}` }).where(eq(schema.stockBalances.productId, productId)).run();
}

beforeEach(() => {
  kasaSaati(0);
  gec(24 * 60 * DK);
  panel.bildirimler = [];
});

describe('kasadaki tek ürün panelde iki ürünün kodunu taşıyor', () => {
  /** Defterde 10 adet; X'ten `x`, Y'den `y` adet sayıldı. Kasa X'e ürünün farkını, Y'ye 0 yazar */
  async function kur(kapsam: 'tam' | 'bolum', x: number, y: number, arayla = 0) {
    const u = await urunAc();
    await liste(malKabul(panelSaati - 120 * DK, [...u.X, 10]));
    const s = yeniSayim(kapsam);
    const ilk = panelSaati - 30 * DK;
    const sonuc = await sor(s, [u.X, x, ilk], [u.Y, y, ilk + arayla]);
    return { ...u, s, ilk, sonuc };
  }

  it('bölüşüm olduğu gibi onaylanırsa ürüne tek hareket yazılır', async () => {
    const { id, X, Y, s, ilk, sonuc } = await kur('tam', 3, 5);
    expect([...sonuc.values()]).toEqual([[5, -2], [5, 0]]);
    await onayla(s, sonuc, [X, -2, ilk], [Y, 0, ilk]);
    expect(bildirilen(s.id, 'durum')).toEqual([]);
    expect(bakiye(id)).toBe(8);
  });

  it('belge yanıtı öbür satırı değiştirdiyse sayım yeniden hesaplanmaz: o iki satır uygulanmaz, başka ürünler uygulanır', async () => {
    const a = await urunAc();
    const b = await urunAc();
    await liste(malKabul(panelSaati - 120 * DK, [...a.X, 10], [...b.X, 4]));
    const s = yeniSayim();
    const ilk = panelSaati - 30 * DK;
    const sonuc = await sor(s, [a.X, 10, ilk], [a.Y, 5, ilk], [b.X, 6, ilk]);
    // Y'nin 5 adedi sayımdan sonra tamamlanan mal kabulde ("sayılan adetlerin içinde"): panel onun farkını −5 yapar
    await onayla(s, sonuc, [a.X, 5, ilk], [a.Y, -5, ilk], [b.X, 2, ilk]);
    expect(bildirilen(s.id, 'durum')).toEqual([]);
    expect([bakiye(a.id), bakiye(b.id)]).toEqual([10, 6]);
    expect(bildirilen(s.id, 'uygulandi')).toMatchObject([{ uygulanan: [[b.X[0], 2]], uygulanmayan: [[a.X[0], 'urun_yok'], [a.Y[0], 'urun_yok']] }]);
    // Saklanan ayrıntı: ürün uygulanmadı, sonraki yeniden hesap ona dokunmaz
    expect(ayrinti(s.id)).toMatchObject({ satirlar: [[b.X[0], b.id, 6, ilk]], uygulanmayan: [[a.X[0], a.id], [a.Y[0], a.id]] });
  });

  it.each([
    ['reddedildi, öbürü aynı', 3, 5, [-2]],
    // Panel, belge yanıtıyla eksiye düşen satırı onaylı belgeden kendisi çıkarır: kasa bunu reddedilenden ayıramaz
    ['panel düşürdü, öbürü aynı', 10, 3, [3]],
  ])('grubun bir satırı onaylı belgede yoksa ürünün farkı yazılmaz: %s', async (_ad, x, y, [fark]) => {
    const { id, X, Y, s, ilk, sonuc } = await kur('tam', x, y);
    await onayla(s, sonuc, [X, fark!, ilk]);
    expect(bildirilen(s.id, 'durum')).toEqual([]);
    expect(bakiye(id)).toBe(10);
    expect(bildirilen(s.id, 'uygulandi')).toMatchObject([{ uygulanan: [], uygulanmayan: [[X[0], 'urun_yok']] }]);
    expect(ayrinti(s.id)).toMatchObject({ satirlar: [], reddedilen: [[Y[0], id, y, null]], uygulanmayan: [[X[0], id]] });
  });

  it.each([
    [4, 'urun_yok'],
    [5, 'ortak_kod'],
  ])('uygulanmayan satırın nedeni konuşulan seviyeye göre: %i → %s', async (seviye, neden) => {
    panel.v = seviye;
    try {
      const { X, Y, s, ilk, sonuc } = await kur('tam', 3, 5);
      await onayla(s, sonuc, [X, -2, ilk], [Y, 1, ilk]);
      expect(bildirilen(s.id, 'uygulandi')).toMatchObject([{ v: seviye, uygulanan: [], uygulanmayan: [[X[0], neden], [Y[0], neden]] }]);
      // Kasada karşılığı olmayan ürünün nedeni değişmez
      const baska = await urunAc();
      const t = yeniSayim();
      const yok: Kod = [99_000 + seviye, null, `YOK-${seviye}`];
      const r = await sor(t, [baska.X, 1, ilk]);
      await onayla(t, r.set(yok, [0, 2]), [baska.X, 1, ilk], [yok, 2, ilk]);
      expect(bildirilen(t.id, 'uygulandi')).toMatchObject([{ uygulanan: [[baska.X[0], 1]], uygulanmayan: [[yok[0], 'urun_yok']] }]);
    } finally {
      panel.v = 1;
    }
  });

  it('sonuç ile onay arasında kod düzeltildiyse sayım bir kez yeniden hesaplanır, ürün kendi adediyle yazılır', async () => {
    const { id, X, Y, s, ilk, sonuc } = await kur('tam', 3, 5);
    const duzgunY: Kod = [Y[0], null, `${Y[2]}-YENI`];
    await liste({ ...baslik(s), durum: 'onaylandi', onaylandi: iso(panelSaati), egitim, sayilmayanlar: 'degistirme', satirlar: [[...X, 3, ilk, -2], [...duzgunY, 5, ilk, 0]] });
    expect(bildirilen(s.id, 'durum').map((x) => x.neden)).toEqual(['yeniden_hesap']);
    expect(bakiye(id)).toBe(10);
    await liste({ ...baslik(s), durum: 'kasada', satirlar: [[...X, 3, ilk, ilk], [...duzgunY, 5, ilk, ilk]] });
    expect(bildirilen(s.id, 'sonuc').at(-1)).toMatchObject({ satirlar: [[X[0], 10, -7, 0]], kasadaYok: [Y[0]] });
    await liste({ ...baslik(s), durum: 'onaylandi', onaylandi: iso(panelSaati), egitim, sayilmayanlar: 'degistirme', satirlar: [[...X, 3, ilk, -7]] });
    expect(bildirilen(s.id, 'durum')).toHaveLength(1);
    expect(bakiye(id)).toBe(3);
  });

  it.each([
    ['panel sayılmayan bölümdeki adedi ekledi', [-6, 2]],
    ['farklar bölüşümle aynı', [-6, 0]],
    ['yalnız bir satırı onaylandı', [-6]],
  ])('bölüm sayımında panelin rakamı bölüşülmüş beklenene dayanır, uygulanmaz: %s', async (_ad, farklar) => {
    const { id, X, Y, s, ilk, sonuc } = await kur('bolum', 3, 1);
    expect([...sonuc.values()]).toEqual([[9, -6], [1, 0]]);
    const satirlar = farklar.map((fark, i): [Kod, number, number] => [i ? Y : X, fark, ilk]);
    await onayla(s, sonuc, ...satirlar);
    expect(bildirilen(s.id, 'durum')).toEqual([]);
    expect(bakiye(id)).toBe(10);
    expect(bildirilen(s.id, 'uygulandi')).toMatchObject([{ uygulanan: [], uygulanmayan: satirlar.map(([kod]) => [kod[0], 'urun_yok']) }]);
  });

  it('iki satırın ilk okutmaları arasında ürün hareket gördüyse uygulanmaz: hareketin hangi adetten önce olduğu bilinmez', async () => {
    const { id, X, Y, s, ilk, sonuc } = await kur('tam', 5, 5, 10 * DK);
    // Aradaki mal kabul sayımın sonucundan sonra geldi
    await liste(malKabul(ilk + 5 * DK, [...Y, 5]));
    await onayla(s, sonuc, [X, 0, ilk], [Y, 0, ilk + 10 * DK]);
    expect(bildirilen(s.id, 'durum')).toEqual([]);
    expect(bakiye(id)).toBe(15);
    expect(bildirilen(s.id, 'uygulandi')).toMatchObject([{ uygulanan: [], uygulanmayan: [[X[0], 'urun_yok'], [Y[0], 'urun_yok']] }]);
  });

  it('hareket iki okutmadan da sonraysa uygulanır', async () => {
    const { id, X, Y, s, ilk, sonuc } = await kur('tam', 5, 4, 10 * DK);
    await liste(malKabul(ilk + 15 * DK, [...Y, 5]));
    await onayla(s, sonuc, [X, -1, ilk], [Y, 0, ilk + 10 * DK]);
    expect(bakiye(id)).toBe(14);
  });

  it('defter gerçekten değiştiyse yeniden hesaplanır; panel satırı yine değiştirirse ikinci onay son onaydır', async () => {
    const { id, X, Y, s, ilk, sonuc } = await kur('tam', 5, 5);
    // Sayımdan önce onaylanmış mal kabul geç geldi: beklenen değişti
    await liste(malKabul(ilk - DK, [...X, 4]));
    await onayla(s, sonuc, [X, 0, ilk], [Y, -5, ilk]);
    expect(bildirilen(s.id, 'durum').map((x) => x.neden)).toEqual(['yeniden_hesap']);
    const yeni = await sor(s, [X, 5, ilk], [Y, 5, ilk]);
    expect(yeni.get(X)).toEqual([9, -4]);
    await onayla(s, yeni, [X, -4, ilk], [Y, -5, ilk]);
    expect(bildirilen(s.id, 'durum')).toHaveLength(1);
    expect(bildirilen(s.id, 'uygulandi')).toHaveLength(1);
    expect(bakiye(id)).toBe(14);
  });
});

describe('kasanın saati değişince belgenin ve satışın sayıma göre yeri değişmez', () => {
  const SAAT = 60 * DK;
  /** 10 adetlik mal kabul, ilk okutmadan çok önce */
  async function kur() {
    const u = await urunAc();
    await liste(malKabul(panelSaati - 300 * DK, [...u.X, 10]));
    return { id: u.id, kod: u.X, ilk: panelSaati - 30 * DK };
  }

  it('belge okutmadan sonra, sonra saat ileri alındı: sayımın beklenenine girmez', async () => {
    const { id, kod, ilk } = await kur();
    await liste(malKabul(ilk + 10 * DK, [...kod, 5]));
    kasaSaati(SAAT);
    const s = yeniSayim();
    const sonuc = await sor(s, [kod, 10, ilk]);
    expect(sonuc.get(kod)).toEqual([10, 0]);
    await onayla(s, sonuc, [kod, 0, ilk]);
    expect(bildirilen(s.id, 'uygulandi')).toMatchObject([{ uygulanan: [[kod[0], 0]] }]);
    expect(bakiye(id)).toBe(15);
  });

  it('belge okutmadan önce, sonra saat geri alındı: beklenene girer', async () => {
    const { id, kod, ilk } = await kur();
    await liste(malKabul(ilk - 10 * DK, [...kod, 5]));
    kasaSaati(-SAAT);
    const s = yeniSayim();
    const sonuc = await sor(s, [kod, 14, ilk]);
    expect(sonuc.get(kod)).toEqual([15, -1]);
    await onayla(s, sonuc, [kod, -1, ilk]);
    expect(bakiye(id)).toBe(14);
  });

  it('onay beklenirken saat geri alınıp belge geldi ve satış yapıldı: onaylanan fark tutar, yeniden hesaplanmaz', async () => {
    const { id, kod, ilk } = await kur();
    const s = yeniSayim();
    const sonuc = await sor(s, [kod, 9, ilk]);
    expect(sonuc.get(kod)).toEqual([10, -1]);
    gec(5 * DK);
    kasaSaati(-SAAT);
    sat(id, 2);
    await liste(malKabul(panelSaati, [...kod, 5]));
    await onayla(s, sonuc, [kod, -1, ilk]);
    expect(bildirilen(s.id, 'durum')).toEqual([]);
    expect(bakiye(id)).toBe(12);
  });

  it('onay beklenirken saat ileri alındı, okutmadan önce onaylanmış belge geç geldi: sayım yeniden hesaplanır, yeni beklenen doğrudur', async () => {
    const { id, kod, ilk } = await kur();
    const s = yeniSayim();
    const sonuc = await sor(s, [kod, 14, ilk]);
    kasaSaati(SAAT);
    await liste(malKabul(ilk - 10 * DK, [...kod, 5]));
    await onayla(s, sonuc, [kod, 4, ilk]);
    expect(bildirilen(s.id, 'durum').map((x) => x.neden)).toEqual(['yeniden_hesap']);
    const yeni = await sor(s, [kod, 14, ilk]);
    expect(yeni.get(kod)).toEqual([15, -1]);
    await onayla(s, yeni, [kod, -1, ilk]);
    expect(bakiye(id)).toBe(14);
  });

  it('saat ileri alınmadan önce, okutmadan sonra yapılan satış beklenenden düşmez', async () => {
    const { id, kod, ilk } = await kur();
    sat(id, 3);
    await liste();
    kasaSaati(SAAT);
    expect((await sor(yeniSayim(), [kod, 10, ilk])).get(kod)).toEqual([10, 0]);
  });

  it('saat geri alınmadan önce, okutmadan da önce yapılan satış beklenenden düşer', async () => {
    const { id, kod } = await kur();
    sat(id, 3);
    await liste();
    gec(10 * DK);
    kasaSaati(-SAAT);
    expect((await sor(yeniSayim(), [kod, 7, panelSaati - DK])).get(kod)).toEqual([7, 0]);
  });

  it('saat değiştikten sonra uygulanan sayım, sonraki sayımın beklenenine kendi okutma anıyla girer', async () => {
    const { id, kod, ilk } = await kur();
    const s = yeniSayim();
    const sonuc = await sor(s, [kod, 8, ilk]);
    kasaSaati(-SAAT);
    await onayla(s, sonuc, [kod, -2, ilk]);
    kasaSaati(-3 * SAAT);
    const s2 = yeniSayim();
    const sonuc2 = await sor(s2, [kod, 7, ilk + 10 * DK]);
    expect(sonuc2.get(kod)).toEqual([8, -1]);
    await onayla(s2, sonuc2, [kod, -1, ilk + 10 * DK]);
    expect(bakiye(id)).toBe(7);
  });

  /** Zaman geçer; kasa bu arada 10 dakikada bir bağlantı sorusunu sorar, belge listesini çekmez */
  async function bekle(dk: number) {
    for (let i = 0; i < dk; i += 10) {
      gec(Math.min(10, dk - i) * DK);
      await bd.pullConnections();
    }
  }

  it('sayımdan sonra satış, sonra saat ileri: arada liste çekilmese de satış sayımdan sonra kalır', async () => {
    const { id, kod } = await kur();
    await bekle(60);
    const ilk = panelSaati;
    await bekle(30);
    sat(id, 2);
    await bekle(15);
    kasaSaati(SAAT);
    await bekle(15);
    expect((await sor(yeniSayim(), [kod, 10, ilk])).get(kod)).toEqual([10, 0]);
  });

  it('satıştan sonra sayım, sonra saat geri: arada liste çekilmese de satış sayımdan önce kalır', async () => {
    const { id, kod } = await kur();
    sat(id, 2);
    await bekle(30);
    const ilk = panelSaati;
    await bekle(10);
    kasaSaati(-SAAT);
    await bekle(80);
    expect((await sor(yeniSayim(), [kod, 8, ilk])).get(kod)).toEqual([8, 0]);
  });

  it('saat ileri alınıp geri getirildi: arada yapılan satış yine yerinde', async () => {
    const { id, kod } = await kur();
    kasaSaati(3 * SAAT);
    await bekle(10);
    sat(id, 2);
    await bekle(10);
    kasaSaati(0);
    await bekle(10);
    expect((await sor(yeniSayim(), [kod, 8, panelSaati - 5 * DK])).get(kod)).toEqual([8, 0]);
  });

  it('kasanın saati saniyelerle kaydıysa sayım yeni ölçülen farkla hesaplanır', async () => {
    const { id, kod } = await kur();
    gec(60 * DK);
    kasaSaati(-4_000);
    const ilk = panelSaati;
    gec(2_000);
    sat(id, 2);
    gec(10 * DK);
    expect((await sor(yeniSayim(), [kod, 10, ilk])).get(kod)).toEqual([10, 0]);
  });

  /** "Denemeyi bitir"in ve gün silmenin adımı: satışlar silinir, sayımların farkı yeniden yazılır; bakiye geri alınan işlemde okunur */
  async function satislarSilinince(id: string): Promise<number> {
    const { sayimlariYenidenKur } = await import('../server/services/stok-yeniden-kur');
    let sonra = NaN;
    const geriAl = new Error('geri al');
    expect(() =>
      client.tx((t) => {
        sayimlariYenidenKur(t, 'hepsi', Date.now());
        sonra = t.select().from(client.schema.stockBalances).all().find((b) => b.productId === id)!.qty;
        throw geriAl;
      }),
    ).toThrow(geriAl);
    return sonra;
  }

  it('sayımdan sonra satış, saat ileri, onay: deneme satışları silinince sayılan adet kalır', async () => {
    const { id, kod, ilk } = await kur();
    sat(id, 3);
    await liste();
    kasaSaati(SAAT);
    const s = yeniSayim();
    const sonuc = await sor(s, [kod, 10, ilk]);
    await onayla(s, sonuc, [kod, 0, ilk]);
    expect(bakiye(id)).toBe(7);
    expect(await satislarSilinince(id)).toBe(10);
  });

  it('sayımdan önce satış, saat geri, onay; sonra gelen mal kabul: deneme satışları silinince ikisi de doğru kalır', async () => {
    const { id, kod } = await kur();
    sat(id, 3);
    await liste();
    gec(10 * DK);
    const ilk = panelSaati;
    gec(5 * DK);
    kasaSaati(-SAAT);
    const s = yeniSayim();
    const sonuc = await sor(s, [kod, 7, ilk]);
    await liste(malKabul(ilk + 6 * DK, [...kod, 4]));
    await onayla(s, sonuc, [kod, 0, ilk]);
    expect(bakiye(id)).toBe(11);
    expect(await satislarSilinince(id)).toBe(11);
  });

  it('deneme satışları silindikten sonra saat değişti: yeni belge ve sayım kendi saatiyle', async () => {
    const { id, kod } = await kur();
    for (let i = 0; i < 5; i++) sat(id, 1);
    await liste();
    const { sayimlariYenidenKur } = await import('../server/services/stok-yeniden-kur');
    client.tx((t) => sayimlariYenidenKur(t, 'hepsi', Date.now()));
    expect(bakiye(id)).toBe(10);
    gec(10 * DK);
    kasaSaati(-SAAT);
    gec(10 * DK);
    await liste(malKabul(panelSaati, [...kod, 4]));
    gec(30 * DK);
    kasaSaati(0);
    gec(10 * DK);
    expect((await sor(yeniSayim(), [kod, 14, panelSaati - 20 * DK])).get(kod)).toEqual([14, 0]);
    expect((await sor(yeniSayim(), [kod, 10, panelSaati - 45 * DK])).get(kod)).toEqual([10, 0]);
  });

  it('geri getirilen belgenin hareketi numarasıyla değil belgenin sırasıyla çevrilir', async () => {
    const { id, kod, ilk } = await kur();
    const D = client.schema.stockDocsApplied;
    const sira = client.db.select().from(D).all().at(-1)!.sira!;
    sat(id, 1);
    await liste();
    kasaSaati(3 * SAAT);
    await liste();
    // Geri getirme belgeyi eski anı ve sırasıyla, yeni numarayla yazar (server/services/stok-geri-getir.ts)
    const at = ilk - 10 * DK;
    client.db.insert(D).values({ panelDocId: ++belgeNo, kind: 'mal_kabul', isaret: 1, appliedAt: at, egitim, sira }).run();
    client.db.insert(client.schema.stockMoves).values({ productId: id, qty: 5, type: 'mal_kabul', ref: String(belgeNo), at, effectiveAt: at, userId: null }).run();
    expect((await sor(yeniSayim(), [kod, 15, ilk])).get(kod)).toEqual([15, 0]);
    expect((await sor(yeniSayim(), [kod, 10, at - DK])).get(kod)).toEqual([10, 0]);
  });

  /** Belge durumunun `sync_state` kaydı; `degistir` ile eski sürümün bıraktığı hâle getirilir */
  const durum = async (degistir?: (d: Record<string, unknown>) => void) => {
    const { getSyncState, setSyncState } = await import('../server/lib/settings');
    const d = structuredClone(getSyncState<Record<string, unknown>>('stok.belgeler')!);
    if (degistir) {
      degistir(d);
      setSyncState('stok.belgeler', d);
    }
    return d;
  };
  /** 0.139.0 dönemleri bilmez: yalnız son farkı yazar */
  const eskiSurum = () => durum((d) => { for (const k of Object.keys(d)) if (k.startsWith('saatler')) delete d[k]; });

  it.each([
    ['sayımdan sonra satış, saat ileri', false, SAAT, 10, 8],
    ['satıştan sonra sayım, saat geri', true, -SAAT, 8, 8],
  ])('önceki sürümden geçilirken saat değişti: %s; satışlar silinince sayılan adet kalır', async (_ad, onceSat, kay, sayilan, kalan) => {
    const { id, kod } = await kur();
    if (onceSat) {
      sat(id, 2);
      gec(30 * DK);
    }
    const ilk = panelSaati;
    if (!onceSat) {
      gec(30 * DK);
      sat(id, 2);
    }
    gec(5 * DK);
    const s = yeniSayim();
    const sonuc = await sor(s, [kod, sayilan, ilk]);
    expect(sonuc.get(kod)).toEqual([sayilan, 0]);
    await onayla(s, sonuc, [kod, 0, ilk]);
    await eskiSurum();
    gec(90 * DK);
    kasaSaati(kay);
    await bekle(20);
    expect(bakiye(id)).toBe(kalan);
    expect(await satislarSilinince(id)).toBe(sayilan);
  });

  it('sonuç önceki sürümde hesaplandı, geçerken saat değişti: onay sonuçtaki gibi uygulanır', async () => {
    const { id, kod } = await kur();
    const ilk = panelSaati;
    gec(30 * DK);
    sat(id, 2);
    const s = yeniSayim();
    const sonuc = await sor(s, [kod, 10, ilk]);
    await eskiSurum();
    kasaSaati(SAAT);
    await bekle(10);
    await onayla(s, sonuc, [kod, 0, ilk]);
    expect(bildirilen(s.id, 'durum')).toEqual([]);
    expect(bakiye(id)).toBe(8);
  });

  it.each([
    ['ileri alındı, sonra satış, sonra sayım', SAAT, true],
    ['geri alındı, okutmadan sonra satış', -SAAT, false],
  ])('önceki sürümde saat %s; ilk ölçüm geçişten sonra: satış sayımın doğru tarafında kalır', async (_ad, kay, onceSat) => {
    const { id, kod } = await kur();
    await liste();
    await eskiSurum();
    gec(DK);
    kasaSaati(kay);
    gec(30 * DK);
    let ilk = panelSaati;
    if (onceSat) {
      sat(id, 2);
      gec(DK);
      await bd.pullConnections();
      gec(39 * DK);
      ilk = panelSaati;
    } else {
      gec(40 * DK);
      sat(id, 2);
      gec(DK);
      await bd.pullConnections();
    }
    gec(DK);
    const s = yeniSayim();
    const sonuc = await sor(s, [kod, onceSat ? 8 : 10, ilk]);
    expect(sonuc.get(kod)).toEqual([onceSat ? 8 : 10, 0]);
    await onayla(s, sonuc, [kod, 0, ilk]);
    expect(bakiye(id)).toBe(8);
  });

  it('önceki sürüme dönülüp yeniden ilerlendi, arada saat değişti: o sırada yazılanlar kendi saatiyle kalır', async () => {
    const { id, kod } = await kur();
    const { saatler: eski } = await durum();
    kasaSaati(SAAT);
    const ilk = panelSaati;
    gec(30 * DK);
    sat(id, 2);
    const s = yeniSayim();
    await onayla(s, await sor(s, [kod, 10, ilk]), [kod, 0, ilk]);
    await durum((d) => Object.assign(d, { saatler: eski, ...('saatlerFarki' in d ? { saatlerFarki: 0 } : {}) }));
    expect(await satislarSilinince(id)).toBe(10);
    await bekle(10);
    expect(await satislarSilinince(id)).toBe(10);
  });

  it('hareket yazmayan sayımdan sonra saat değişti: sıfırlama satırı sayımın bitişinde kalır', async () => {
    const { id: Z, kod } = await kur();
    // Yalnız panel kimliği olan ürün sıfırlanabilir
    client.db.update(client.schema.products).set({ extSource: 'panel', extId: `r${kod[0]}` }).where(eq(client.schema.products.id, Z)).run();
    const { id: ortak, X, Y } = await urunAc();
    await liste(malKabul(panelSaati - 200 * DK, [...X, 4]));
    sat(Z, 10);
    gec(10 * DK);
    const ilk = panelSaati;
    gec(DK);
    const s = yeniSayim();
    const sonuc = await sor(s, [X, 1, ilk], [Y, 1, ilk]);
    // Y reddedildi: ortak kodlu ürüne dokunulmaz, Z'nin adedi 0 olduğundan sıfırlanacak bir şey yok
    await liste({ ...baslik(s), durum: 'onaylandi', onaylandi: iso(panelSaati), egitim, sayilmayanlar: 'sifirla', satirlar: [[...X, 1, ilk, sonuc.get(X)![1]]], sifirla: [] });
    expect([...hareketler(Z), ...hareketler(ortak)].filter((m) => m.ref === String(s.id))).toEqual([]);
    expect(ayrinti(s.id)).toBeTruthy();
    expect(await satislarSilinince(Z)).toBe(0);
    kasaSaati(3 * SAAT);
    await bekle(20);
    expect(await satislarSilinince(Z)).toBe(0);
  });
});
