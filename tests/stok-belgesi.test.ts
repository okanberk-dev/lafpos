import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import type { StokBelgeDurumuDTO } from '@shared/stok-belgesi';
import { type Harness, PINS, startApp } from './harness';
import { stoguBosalt } from './stogu-bosalt';

/**
 * Panelden stok belgesi (KP-16b; server/sync/stok-belgesi.ts, server/services/stok-belgesi.ts; sözleşme
 * docs/03-ENTEGRASYON.md §4l). Sahte panel (global `fetch`) bağlantı sorusunu, belge listesini (sayfalı) ve bildirim uçlarını
 * yanıtlar. Sınananlar: bağlantı sorgusunun `stok`'u yalnız mağaza kasasında; işaret başına bir çekim, sayfalı listede
 * işaret son sayfadan sonra, başarısızlıkta 2 dk / 10 dk / soru başına, saatlik kodlar ve Retry-After, gün kapalıyken de;
 * mal kabul ve çıkışın tek işlemde uygulanması, aynı belgenin iki kez uygulanmaması; sayım sonucu ilk okutma anındaki
 * bakiyeye göre (t* sonrası satış ve mal kabul farka girmez); onaylı sayımın yeniden hesabı (`yeniden_hesap`), kip değişimi
 * (`egitim_degisti`), sıfırla (bitişten sonra gelen mal kabul kaybolmaz); kasada olmayan ürün (`urun_yok`, `onceki_belge`)
 * şubeyi kilitlemez ve menü uygulanınca yeniden denenir; geri çekilen belge; işlem ortasında hata hiçbir şey yazmaz;
 * giden kutusunun tekrar kuralları; denetim kaydı; "Denemeyi bitir"; Yönetim › Stok uçları. Bildirim gövdeleri panelin
 * şemasının kopyasıyla denetlenir (Asil yönetim paneli deposu, dal stok-kasa-uclari: src/lib/perakende/stok-kasa.ts
 * `sonucSemasi`, `durumSemasi`, `uygulandiSemasi`). Kafe kasasının kilidi tests/stok-belgesi-kafe-sabit.test.ts'te.
 */

const PANEL = 'https://ladmin.example.test';
const DK = 60_000;
const KE_VERGI = { varsayilan: 'B', kodlar: [{ kod: 'B', oran: 16 }, { kod: 'C', oran: 0 }, { kod: 'A', oran: 0, muaf: true }] };
const PERAKENDE_KE = { v: 1, ulke: 'KE', isTuru: 'perakende', sektor: 'ev_yasam', paraBirimi: 'KES', yerel: 'en-KE', kesir: 0, dil: 'en', vergi: KE_VERGI, ozellikler: ['barkod', 'mobilpara', 'stok'] } as const;
const STOKSUZ_KE = { ...PERAKENDE_KE, ozellikler: ['barkod', 'mobilpara'] } as const;

// ─── Panelin gövde şemaları (kopya; kaynak yukarıda) ────────────────────────
const kimlik = z.number().int().min(1).max(2_147_483_647);
const tamSayi32 = z.number().int().min(-2_147_483_648).max(2_147_483_647);
const ortak = { v: z.number().int().min(1).max(2), sube: z.string(), kasa: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/), anahtar: z.string().regex(/^[A-Za-z0-9_-]{8,80}$/), belge: kimlik, surum: kimlik, egitim: z.boolean() };
const PANEL_SEMASI = {
  sonuc: z
    .object({
      ...ortak,
      satirlar: z.array(z.tuple([kimlik, tamSayi32, tamSayi32, z.union([z.literal(0), z.literal(1)])])).max(12_000),
      sayilmayanlar: z.array(z.tuple([kimlik, tamSayi32])),
      kasadaYok: z.array(kimlik).max(12_000).optional(),
      disarida: z.number().int().min(0).optional(),
    })
    .strict(),
  durum: z
    .object({
      ...ortak,
      durum: z.literal('bekliyor'),
      neden: z.enum(['yeniden_hesap', 'egitim_degisti', 'urun_yok', 'onceki_belge', 'seviye', 'bicim']),
      sayi: z.number().int().min(0).nullish(),
    })
    .strict(),
  uygulandi: z
    .object({
      ...ortak,
      an: z.iso.datetime({ offset: true }),
      uygulanan: z.array(z.tuple([kimlik, tamSayi32])),
      uygulanmayan: z.array(z.tuple([kimlik, z.enum(['urun_yok', 'hizmet'])])).optional(),
      bakiyeler: z.array(z.tuple([kimlik, z.number().finite()])).optional(),
    })
    .strict(),
} as const;

// ─── Sahte panel ────────────────────────────────────────────────────────────
interface Istek {
  method: string;
  path: string;
  q: URLSearchParams;
  body: Record<string, unknown> | null;
}
const panel = {
  stok: { isaret: '0', v: 1 } as { isaret: string; v: number } | null,
  sayfalar: [[]] as unknown[][],
  listeIsaret: null as string | null,
  /** Liste yanıtının yerine (sayfa numarası → yanıt) */
  listeHatasi: null as null | ((sayfa: number) => Response | 'ag' | null),
  bildirim: null as null | ((yol: string, govde: Record<string, unknown>) => Response | 'ag' | null),
  istekler: [] as Istek[],
};
const gercekFetch = globalThis.fetch;
const listeIstekleri = () => panel.istekler.filter((i) => i.path === '/api/panel/pos/stok/belgeler');
const bildirimler = (yol?: string) => panel.istekler.filter((i) => i.path.startsWith('/api/panel/pos/stok/belge/') && (!yol || i.path.endsWith(`/${yol}`)));

async function sahtePanel(input: string | URL | Request, init?: RequestInit): Promise<Response> {
  const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
  const method = (init?.method ?? 'GET').toUpperCase();
  const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : null;
  panel.istekler.push({ method, path: url.pathname, q: url.searchParams, body });
  const simdi = new Date().toISOString();
  if (url.pathname === '/api/panel/pos/baglanti') return Response.json({ ok: true, surum: '', baglanti: {}, ...(panel.stok ? { stok: panel.stok } : {}) });
  if (url.pathname === '/api/panel/pos/stok/belgeler') {
    const sayfa = url.searchParams.get('devam') ? Number(url.searchParams.get('devam')!.slice(1)) : 0;
    const h = panel.listeHatasi?.(sayfa);
    if (h === 'ag') throw new TypeError('fetch failed');
    if (h) return h;
    const devam = sayfa + 1 < panel.sayfalar.length ? { devam: `p${sayfa + 1}` } : {};
    return Response.json({ v: Number(url.searchParams.get('v')), sube: 'marina', simdi, isaret: panel.listeIsaret ?? panel.stok?.isaret ?? '0', belgeler: panel.sayfalar[sayfa] ?? [], acik: [], ...devam });
  }
  if (url.pathname.startsWith('/api/panel/pos/stok/belge/')) {
    const yol = url.pathname.split('/').pop()!;
    const h = panel.bildirim?.(yol, body!);
    if (h === 'ag') throw new TypeError('fetch failed');
    if (h) return h;
    return Response.json({ ok: true, simdi, tekrar: false });
  }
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
  vi.restoreAllMocks();
  h?.cleanup();
});

const ids = { nevresim: '', havlu: '', kumas: '', servis: '', perde: '' };
const BARKOD = { nevresim: '6001234567890', havlu: '6001234567906', kumas: '6001234567913', servis: '6001234567920', perde: '6009999999999' };

async function profiliKur(p: unknown) {
  const { profilHaber } = await import('../server/sync/panel-profil');
  expect(['uygulandi', 'ayni']).toContain(profilHaber(p));
  for (const [who, pin] of Object.entries(PINS)) await h.login(who, pin);
}

/** Bağlantı sorusu ve ardından gelen stok turu (zamanlayıcının `connectionsTick`'i gibi) */
async function soru(now = Date.now()) {
  await bd.pullConnections();
  return sb.stokBelgeTuru({ neden: 'soru', now });
}
const gonder = () => sb.stokBelgeKuyrugunuGonder();
const iso = (ms: number) => new Date(ms).toISOString();
const durum = () => client.db.select().from(client.schema.syncState).all().find((r) => r.key === 'stok.belgeler')?.value as Record<string, unknown>;

const hareketler = (productId: string) => client.db.select().from(client.schema.stockMoves).all().filter((m) => m.productId === productId);
const bakiye = (productId: string) => client.db.select().from(client.schema.stockBalances).all().find((b) => b.productId === productId)?.qty ?? 0;
const uygulananlar = () => client.db.select().from(client.schema.stockDocsApplied).all();
const kutu = () => client.db.select().from(client.schema.outbox).all().filter((r) => r.target === 'lafmaliyet-stok-belge');
const denetim = (action: string) => client.db.select().from(client.schema.auditLog).all().filter((r) => r.action === action);

/** Geçmiş hareket (testin kurduğu, anı bilinen): satış türü, yazıldığı an `at` */
function gecmis(productId: string, qty: number, at: number) {
  const { schema, db } = client;
  db.insert(schema.stockMoves).values({ productId, qty, type: qty < 0 ? 'satis' : 'iade', ref: 'test', at, userId: null }).run();
  const var_ = db.select().from(schema.stockBalances).all().find((b) => b.productId === productId);
  if (var_) db.update(schema.stockBalances).set({ qty: var_.qty + qty }).where(eq(schema.stockBalances.productId, productId)).run();
  else db.insert(schema.stockBalances).values({ productId, qty, updatedAt: at }).run();
}

/** Listeyi değiştirip yeni işaretle bir tur */
let isaretSayaci = 100;
async function liste(...belgeler: unknown[]) {
  panel.sayfalar = [belgeler];
  panel.listeIsaret = null;
  panel.stok = { isaret: String(++isaretSayaci), v: 1 };
  const r = await soru();
  await gonder();
  return r;
}

const malKabul = (id: number, satirlar: unknown[][], o: { surum?: number; onaylandi?: number; tur?: 'mal_kabul' | 'cikis'; neden?: string } = {}) => ({
  id,
  surum: o.surum ?? 1,
  tur: o.tur ?? 'mal_kabul',
  durum: 'onaylandi',
  onaylandi: iso(o.onaylandi ?? Date.now() - 10 * DK),
  onaylayan: 'Ayşe Mwangi',
  ...(o.neden ? { neden: o.neden } : {}),
  satirlar,
});

describe('kafe kasası (profil varsayılan)', () => {
  it('sorguda stok yok, yanıttaki stok okunmaz, tur hiçbir şey yapmaz, ekran 403', async () => {
    panel.stok = { isaret: '9', v: 1 };
    await soru();
    const q = panel.istekler.find((i) => i.path === '/api/panel/pos/baglanti')!.q;
    expect(q.has('stok')).toBe(false);
    expect(listeIstekleri()).toEqual([]);
    expect(durum()).toBeUndefined();
    expect(sb.stokSorgusu()).toBeNull();
    expect((await h.call('patron', 'GET', '/stock/belgeler')).status).toBe(403);
    expect((await h.call('patron', 'POST', '/stock/belgeler/al')).status).toBe(403);
  });
});

describe('mağaza kasası', () => {
  beforeAll(async () => {
    // Stok özelliği kapalı mağaza: sorguda stok=0, liste çekilmez
    await profiliKur(STOKSUZ_KE);
    panel.istekler = [];
    await soru();
    expect(panel.istekler.find((i) => i.path === '/api/panel/pos/baglanti')!.q.get('stok')).toBe('0');
    expect(listeIstekleri()).toEqual([]);
    await profiliKur(PERAKENDE_KE);
    const kat = client.db.select().from(client.schema.categories).all().find((c) => !c.extSource)!.id;
    const yeni = async (body: Record<string, unknown>) => (await h.ok<{ id: string }>('patron', 'POST', '/admin/products', { categoryId: kat, kdvRate: 16, price: 100000, ...body })).id;
    ids.nevresim = await yeni({ name: 'Nevresim takımı Bej', barcode: BARKOD.nevresim, sku: 'NV-BEJ-200' });
    ids.havlu = await yeni({ name: 'Havlu Gri', barcode: BARKOD.havlu, sku: 'HV-GRI-70' });
    ids.kumas = await yeni({ name: 'Perdelik kumaş', barcode: BARKOD.kumas, saleUnit: 'metre' });
    ids.servis = await yeni({ name: 'Montaj hizmeti', barcode: BARKOD.servis, isService: true });
    panel.istekler = [];
  });

  it('sorguda stok=4 (kasanın seviyesi; konuşulan seviye panelinkiyle 1); işaret başına bir çekim; yanıtta stok yoksa çekim yok; gün kapalıyken de', async () => {
    const { getOpenDay } = await import('../server/services/orders');
    expect(getOpenDay(client.db)).toBeFalsy();
    panel.stok = { isaret: '1', v: 1 };
    panel.sayfalar = [[]];
    const r = await soru();
    expect(r.cekildi).toBe(true);
    const bq = panel.istekler.find((i) => i.path === '/api/panel/pos/baglanti')!.q;
    expect(bq.get('stok')).toBe('4');
    const lq = listeIstekleri()[0]!.q;
    expect(lq.get('sube')).toBe('marina');
    expect(lq.get('v')).toBe('1');
    expect(lq.get('kasa')).toMatch(/^[A-Za-z0-9_-]{8,64}$/);
    expect(lq.has('devam')).toBe(false);
    // Kasa kimliği sabitlendi
    const kasa = client.db.select().from(client.schema.syncState).all().find((x) => x.key === 'stok.kasa')!.value;
    expect(kasa).toBe(lq.get('kasa'));
    // Aynı işaret: yeni çekim yok (soru da zamanlayıcı da)
    expect((await soru()).cekildi).toBe(false);
    expect((await sb.stokBelgeTuru({ neden: 'zamanlayici' })).cekildi).toBe(false);
    expect(listeIstekleri()).toHaveLength(1);
    // Yeni işaret: bir kez
    panel.stok = { isaret: '2', v: 1 };
    await soru();
    await soru();
    expect(listeIstekleri()).toHaveLength(2);
    // Yanıtta stok yok (eski panel): çekim yok, elle de 409
    panel.stok = null;
    expect((await soru()).cekildi).toBe(false);
    expect((await h.call('patron', 'POST', '/stock/belgeler/al')).status).toBe(409);
    expect(listeIstekleri()).toHaveLength(2);
  });

  it('sayfalı liste: aynı turda sonraki sayfa, işaret son sayfadan sonra işlendi; yarım kalan tur işareti işlemez', async () => {
    panel.istekler = [];
    panel.stok = { isaret: '3', v: 1 };
    panel.sayfalar = [[malKabul(51, [[9001, BARKOD.nevresim, null, 2]])], [malKabul(52, [[9001, BARKOD.nevresim, null, 3]])]];
    await soru();
    expect(listeIstekleri().map((i) => i.q.get('devam'))).toEqual([null, 'p1']);
    expect(durum().islenen).toBe('3');
    expect(uygulananlar().map((u) => u.panelDocId)).toEqual([51, 52]);
    expect(bakiye(ids.nevresim)).toBe(5);
    // İkinci sayfa başarısız: işaret işlenmez, 2 dk sonra zamanlayıcı yeniden dener
    panel.istekler = [];
    panel.stok = { isaret: '4', v: 1 };
    panel.listeHatasi = (s) => (s === 1 ? new Response('x', { status: 500 }) : null);
    const t0 = Date.now();
    await soru(t0);
    expect(listeIstekleri()).toHaveLength(2);
    expect(durum().islenen).toBe('3');
    expect(durum().hata).toBeTruthy();
    panel.listeHatasi = null;
    expect((await soru(t0 + DK)).cekildi).toBe(false);
    expect((await sb.stokBelgeTuru({ neden: 'zamanlayici', now: t0 + 2 * DK })).cekildi).toBe(true);
    expect(durum().islenen).toBe('4');
    expect(durum().hata).toBeNull();
    // Belgeler iki kez uygulanmadı
    expect(bakiye(ids.nevresim)).toBe(5);
  });

  it('başarısızlıkta aynı işaret için 2 dk, 10 dk, sonra bağlantı sorusu başına bir; saatlik kodlar; Retry-After', async () => {
    const { resetInternet } = await import('../server/lib/internet');
    panel.istekler = [];
    panel.sayfalar = [[]];
    panel.stok = { isaret: '5', v: 1 };
    panel.listeHatasi = () => 'ag';
    const t = Date.now();
    const cek = async (neden: 'soru' | 'zamanlayici', dk: number) => (neden === 'soru' ? (await bd.pullConnections(), sb.stokBelgeTuru({ neden, now: t + dk * DK })) : sb.stokBelgeTuru({ neden, now: t + dk * DK }));
    await cek('soru', 0);
    await cek('soru', 1);
    await cek('zamanlayici', 1);
    expect(listeIstekleri()).toHaveLength(1);
    await cek('zamanlayici', 2);
    expect(listeIstekleri()).toHaveLength(2);
    await cek('zamanlayici', 5);
    await cek('soru', 10);
    expect(listeIstekleri()).toHaveLength(2);
    await cek('zamanlayici', 12);
    expect(listeIstekleri()).toHaveLength(3);
    // Üç başarısızlıktan sonra zamanlayıcı denemez, her bağlantı sorusu bir kez
    await cek('zamanlayici', 14);
    expect(listeIstekleri()).toHaveLength(3);
    await cek('soru', 22);
    expect(listeIstekleri()).toHaveLength(4);
    resetInternet();

    // 401: saatte bir
    panel.istekler = [];
    panel.stok = { isaret: '6', v: 1 };
    panel.listeHatasi = () => Response.json({ error: 'unauthorized' }, { status: 401 });
    await cek('soru', 30);
    await cek('soru', 40);
    await cek('zamanlayici', 41);
    expect(listeIstekleri()).toHaveLength(1);
    await cek('soru', 91);
    expect(listeIstekleri()).toHaveLength(2);
    // Saatlik bekleme yeni işarette de sürer; 409 perakende_degil de saatte bir; bağlantı yanıtında stok yeniden gelince hemen
    panel.listeHatasi = () => Response.json({ error: 'perakende_degil' }, { status: 409 });
    panel.stok = { isaret: '7', v: 1 };
    await cek('soru', 100);
    expect(listeIstekleri()).toHaveLength(2);
    await cek('soru', 152);
    expect(listeIstekleri()).toHaveLength(3);
    await cek('soru', 160);
    expect(listeIstekleri()).toHaveLength(3);
    panel.stok = null;
    await cek('soru', 165);
    panel.stok = { isaret: '7', v: 1 };
    panel.listeHatasi = null;
    await cek('soru', 170);
    expect(listeIstekleri()).toHaveLength(4);
    expect(durum().islenen).toBe('7');
    // 429: Retry-After kadar
    panel.istekler = [];
    panel.stok = { isaret: '8', v: 1 };
    panel.listeHatasi = () => new Response(JSON.stringify({ error: 'rate_limited' }), { status: 429, headers: { 'retry-after': '120', 'content-type': 'application/json' } });
    await cek('soru', 180);
    panel.listeHatasi = null;
    await cek('zamanlayici', 181);
    expect(listeIstekleri()).toHaveLength(1);
    await cek('zamanlayici', 182);
    expect(listeIstekleri()).toHaveLength(2);
    expect(durum().islenen).toBe('8');
  });

  it('mal kabul ve çıkış tek işlemde: hareket, bakiye, uygulanan belge, denetim kaydı, uygulandı bildirimi; iki kez uygulanmaz', async () => {
    panel.istekler = [];
    const onay = Date.now() - 10 * DK;
    // Stok kodu küçük harfle, barkod 14 haneli GTIN biçimiyle gelse de eşlenir; hizmet satırı uygulanmaz
    await liste(
      malKabul(101, [[9001, null, 'nv-bej-200', 20], [9002, `0${BARKOD.havlu}`, null, 5]], { onaylandi: onay }),
      malKabul(102, [[9002, BARKOD.havlu, null, 2], [9005, BARKOD.servis, null, 1]], { tur: 'cikis', neden: 'hasar', onaylandi: onay + DK }),
    );
    const mk = hareketler(ids.nevresim).filter((m) => m.ref === '101');
    expect(mk.map((m) => [m.type, m.qty, m.userId])).toEqual([['mal_kabul', 20, null]]);
    expect(Math.abs(mk[0]!.effectiveAt! - onay)).toBeLessThan(2_000);
    expect(hareketler(ids.havlu).filter((m) => m.ref === '102').map((m) => [m.type, m.qty])).toEqual([['cikis', -2]]);
    expect(hareketler(ids.servis)).toEqual([]);
    expect(bakiye(ids.havlu)).toBe(3);
    const u = uygulananlar().filter((x) => x.panelDocId >= 101);
    expect(u.map((x) => [x.panelDocId, x.kind, x.isaret])).toEqual([
      [101, 'mal_kabul', 1],
      [102, 'cikis', 1],
    ]);
    expect(u.every((x) => x.reportedAt != null)).toBe(true);
    expect(denetim('stok.malkabul_uygula').at(-1)!.message).toContain('Ayşe Mwangi');
    expect(denetim('stok.cikis_uygula')).toHaveLength(1);
    // Bildirimler panelin şemasına uyar
    const [g1, g2] = bildirimler('uygulandi').map((b) => b.body!);
    expect(PANEL_SEMASI.uygulandi.safeParse(g1).success).toBe(true);
    expect(g1).toMatchObject({ v: 1, sube: 'marina', belge: 101, surum: 1, uygulanan: [[9001, 20], [9002, 5]], uygulanmayan: [], bakiyeler: [[9001, 25], [9002, 5]] });
    expect(g2).toMatchObject({ belge: 102, uygulanan: [[9002, -2]], uygulanmayan: [[9005, 'hizmet']], bakiyeler: [[9002, 3]] });
    expect(bildirimler('uygulandi')[0]!.q.get('sube')).toBe('marina');
    // Yeniden çekim (iki sekme, yeniden başlatma, yeni işaret): yazılmaz
    await liste(malKabul(101, [[9001, null, 'nv-bej-200', 20]], { onaylandi: onay }));
    await sb.stokBelgeleriElleAl().catch(() => null);
    expect(hareketler(ids.nevresim).filter((m) => m.ref === '101')).toHaveLength(1);
    expect(bildirimler('uygulandi')).toHaveLength(2);
  });

  it('sayım sonucu ilk okutma anındaki bakiyeye göre; t* sonrası satış ve okutmadan sonra tamamlanıp önce uygulanan mal kabul farka girmez', async () => {
    panel.istekler = [];
    const T = Date.now();
    // Önceki testlerin havlu hareketleri (mal kabul +5, çıkış −2) etkin anı son on dakikada: t*'dan sonra
    gecmis(ids.havlu, -1, T - 40 * DK);
    const tY = T - 20 * DK;
    // t*'dan sonra satış
    gecmis(ids.havlu, -1, T - 12 * DK);
    // Mal kabul sayım sırasında (t*'dan sonra) tamamlandı, sonuçtan ÖNCE aynı listede uygulandı
    await liste(
      malKabul(202, [[9002, BARKOD.havlu, null, 6]], { onaylandi: T - 15 * DK }),
      {
        id: 201,
        surum: 1,
        tur: 'sayim',
        durum: 'kasada',
        kapsam: 'tam',
        acilis: false,
        bitti: iso(T - 5 * DK),
        satirlar: [
          [9002, BARKOD.havlu, null, 7, tY, tY + 30_000],
          [9999, '6000000000000', null, 3, tY, tY],
          [9003, BARKOD.kumas, null, 4, tY, tY],
        ],
      },
    );
    expect(uygulananlar().some((u) => u.panelDocId === 202)).toBe(true);
    const s = bildirimler('sonuc').at(-1)!.body!;
    expect(PANEL_SEMASI.sonuc.safeParse(s).success).toBe(true);
    const beklenen = -1;
    expect(s.satirlar).toEqual([[9002, beklenen, 7 - beklenen, 0]]);
    expect(s.kasadaYok).toEqual([9999]);
    expect(s.sayilmayanlar).toEqual([]);
    // Kesirli birimli sayılan ürün ve perakende kimliği olmayan sayılmamış stoklu ürünler (bu testte hepsi kasada açılmış;
    // panelden gelen kimlikli ürün aşağıdaki "panelin perakende kimliğiyle eşleme" testinde)
    const stoklu = client.db
      .select()
      .from(client.schema.products)
      .all()
      .filter((p) => !p.isService && (!p.hidden || bakiye(p.id) !== 0 || client.db.select().from(client.schema.stockBalances).all().some((b) => b.productId === p.id))).length;
    expect(s.disarida).toBe(stoklu - 2 + 1);
    // Aynı sürüm yeniden gelince sonuç yeniden hesaplanmaz
    await liste({ id: 201, surum: 1, tur: 'sayim', durum: 'kasada', kapsam: 'tam', acilis: false, bitti: iso(T - 5 * DK), satirlar: [[9002, BARKOD.havlu, null, 7, tY, tY]] });
    expect(bildirimler('sonuc')).toHaveLength(1);

    // Sonuçtan sonra satış (t*'dan sonra): onaylı sayım yeniden hesapta aynı farkı verir, uygulanır; kasada olmayan satır uygulanmadı
    gecmis(ids.havlu, -1, Date.now() - 1_000);
    const oncekiBakiye = bakiye(ids.havlu);
    const sonraT = oncekiBakiye - beklenen; // t* sonrası hareketlerin toplamı
    await liste({
      id: 201,
      surum: 2,
      tur: 'sayim',
      durum: 'onaylandi',
      onaylandi: iso(Date.now() - DK),
      kapsam: 'tam',
      acilis: false,
      bitti: iso(T - 5 * DK),
      egitim: (await import('../server/lib/settings')).trainingMode(),
      sayilmayanlar: 'degistirme',
      satirlar: [
        [9002, BARKOD.havlu, null, 7, tY, 7 - beklenen],
        [9999, '6000000000000', null, 3, tY, 3],
      ],
    });
    const sayim = hareketler(ids.havlu).filter((m) => m.ref === '201');
    expect(sayim.map((m) => [m.type, m.qty])).toEqual([['sayim', 7 - beklenen]]);
    expect(Math.abs(sayim[0]!.effectiveAt! - tY)).toBeLessThan(2_000);
    expect(bakiye(ids.havlu)).toBe(7 + sonraT);
    const ug = bildirimler('uygulandi').at(-1)!.body!;
    expect(PANEL_SEMASI.uygulandi.safeParse(ug).success).toBe(true);
    expect(ug).toMatchObject({ belge: 201, surum: 2, uygulanan: [[9002, 7 - beklenen]], uygulanmayan: [[9999, 'urun_yok']], bakiyeler: [[9002, 7 + sonraT]] });
    expect(denetim('stok.sayim_uygula')).toHaveLength(1);
  });

  it('yeniden hesap tutmazsa hiçbir satır yazılmaz (yeniden_hesap); kip değiştiyse egitim_degisti', async () => {
    panel.istekler = [];
    const { trainingMode } = await import('../server/lib/settings');
    const T = Date.now();
    const tY = T - 20 * DK;
    const kasada = { id: 301, surum: 1, tur: 'sayim', durum: 'kasada', kapsam: 'tam', acilis: false, bitti: iso(T - 5 * DK), satirlar: [[9001, BARKOD.nevresim, null, 10, tY, tY]] };
    await liste(kasada);
    const s = bildirimler('sonuc').at(-1)!.body!.satirlar as number[][];
    const fark = s[0]![2]!;
    // Sonuçtan sonra t*'dan ÖNCE etkin mal kabul geldi: yeniden hesap ayrılır
    const onayli = { ...kasada, surum: 2, durum: 'onaylandi', onaylandi: iso(Date.now()), egitim: trainingMode(), sayilmayanlar: 'degistirme', satirlar: [[9001, BARKOD.nevresim, null, 10, tY, fark]] };
    const hareketOnce = hareketler(ids.nevresim).length;
    await liste(malKabul(302, [[9001, BARKOD.nevresim, null, 4]], { onaylandi: T - 30 * DK }), onayli);
    expect(hareketler(ids.nevresim).filter((m) => m.ref === '301')).toEqual([]);
    expect(hareketler(ids.nevresim)).toHaveLength(hareketOnce + 1);
    expect(uygulananlar().some((u) => u.panelDocId === 301)).toBe(false);
    const d = bildirimler('durum').at(-1)!.body!;
    expect(PANEL_SEMASI.durum.safeParse(d).success).toBe(true);
    expect(d).toMatchObject({ belge: 301, surum: 2, durum: 'bekliyor', neden: 'yeniden_hesap', sayi: 1 });
    expect(denetim('stok.belge_bekliyor').at(-1)!.data).toMatchObject({ belge: 301, neden: 'yeniden_hesap' });
    // Aynı sürüm aynı nedenle yeniden gelince yeni bildirim ve denetim kaydı yok
    const dn = denetim('stok.belge_bekliyor').length;
    await liste(onayli);
    expect(bildirimler('durum')).toHaveLength(1);
    expect(denetim('stok.belge_bekliyor')).toHaveLength(dn);
    // Sonuç deneme kipinde hesaplandı, kasa şimdi gerçek (ya da tersi): uygulanmaz
    await liste({ ...onayli, surum: 3, egitim: !trainingMode() });
    expect(bildirimler('durum').at(-1)!.body).toMatchObject({ belge: 301, surum: 3, neden: 'egitim_degisti' });
    expect(hareketler(ids.nevresim).filter((m) => m.ref === '301')).toEqual([]);
  });

  it('sayılmayanları sıfırla bitiş anındaki beklenene göre; bitişten sonra gelen mal kabul kaybolmaz; açılış sayımı', async () => {
    panel.istekler = [];
    const { trainingMode } = await import('../server/lib/settings');
    const T = Date.now();
    // Nevresimin önceki hareketlerinin hepsi bitişten önce etkin (en geç on dakika önce)
    const bitti = T - 2 * DK;
    const beklenenBitti = bakiye(ids.nevresim);
    // Bitişten sonra mal kabul (+5) ve satış (−1)
    await liste(malKabul(401, [[9001, BARKOD.nevresim, null, 5]], { onaylandi: T - DK }));
    gecmis(ids.nevresim, -1, T - 30_000);
    await liste({
      id: 402,
      surum: 1,
      tur: 'sayim',
      durum: 'onaylandi',
      onaylandi: iso(Date.now()),
      kapsam: 'bolum',
      kapsamUrunler: [9001],
      acilis: true,
      bitti: iso(bitti),
      egitim: trainingMode(),
      sayilmayanlar: 'sifirla',
      satirlar: [],
      sifirla: [[9001, BARKOD.nevresim, 'NV-BEJ-200', beklenenBitti]],
    });
    const m = hareketler(ids.nevresim).filter((x) => x.ref === '402');
    expect(m.map((x) => [x.type, x.qty])).toEqual([['acilis', -beklenenBitti]]);
    expect(Math.abs(m[0]!.effectiveAt! - bitti)).toBeLessThan(2_000);
    expect(bakiye(ids.nevresim)).toBe(5 - 1);
    expect(bildirimler('uygulandi').at(-1)!.body).toMatchObject({ belge: 402, uygulanan: [[9001, -beklenenBitti]], bakiyeler: [[9001, 4]] });
  });

  it('iki panel satırı aynı kasa ürününe düşerse ürün başına tek fark ve tek hareket; aynı ürüne düşen sıfırla satırı ikinci kez düşmez', async () => {
    // İnceleme bulgusu: panelde X (barkod) ve Y (stok kodu) ayrı ürün; kasada barkodu X'inki, stok kodu Y'ninki olan tek K
    panel.istekler = [];
    const { trainingMode } = await import('../server/lib/settings');
    const kat = client.db.select().from(client.schema.categories).all().find((c) => !c.extSource)!.id;
    const k = (await h.ok<{ id: string }>('patron', 'POST', '/admin/products', { categoryId: kat, kdvRate: 16, price: 100000, name: 'Yastık', barcode: '6005000000023', sku: 'S5-SKU' })).id;
    const T = Date.now();
    await liste(malKabul(1001, [[9201, '6005000000023', null, 4]], { onaylandi: T - 30 * DK }));
    expect(bakiye(k)).toBe(4);
    const tY = T - 10 * DK;
    const satirlar = [
      [9202, '6005000000030', 'S5-SKU', 1, tY + 30_000, tY + 30_000],
      [9201, '6005000000023', null, 3, tY, tY + 60_000],
    ];
    await liste({ id: 1002, surum: 1, tur: 'sayim', durum: 'kasada', kapsam: 'tam', acilis: false, bitti: iso(T - 5 * DK), satirlar });
    const sonuc = bildirimler('sonuc').at(-1)!.body!;
    expect(PANEL_SEMASI.sonuc.safeParse(sonuc).success).toBe(true);
    // Raftaki toplam 4, beklenen 4: fark 0 (satır başına beklenen 4 ile −3 ve −1 değil); baş en küçük kimlik (9201)
    expect(sonuc.satirlar).toEqual([
      [9202, 1, 0, 0],
      [9201, 3, 0, 0],
    ]);
    expect(sonuc.kasadaYok).toEqual([]);
    await liste({
      id: 1002,
      surum: 2,
      tur: 'sayim',
      durum: 'onaylandi',
      onaylandi: iso(Date.now()),
      kapsam: 'tam',
      acilis: false,
      bitti: iso(T - 5 * DK),
      egitim: trainingMode(),
      sayilmayanlar: 'sifirla',
      satirlar: [
        [9201, '6005000000023', null, 3, tY, 0],
        [9202, '6005000000030', 'S5-SKU', 1, tY + 30_000, 0],
      ],
      // Panel aynı ürünü sayılmayan sansa (ör. başka barkodla): ikinci kez düşülmez
      sifirla: [[9203, null, 'S5-SKU', 4]],
    });
    const m = hareketler(k).filter((x) => x.ref === '1002');
    expect(m.map((x) => [x.type, x.qty])).toEqual([['sayim', 0]]);
    expect(Math.abs(m[0]!.effectiveAt! - tY)).toBeLessThan(2_000);
    expect(bakiye(k)).toBe(4);
    const ug = bildirimler('uygulandi').at(-1)!.body!;
    expect(PANEL_SEMASI.uygulandi.safeParse(ug).success).toBe(true);
    expect(ug).toMatchObject({ belge: 1002, uygulanan: [[9201, 0], [9202, 0], [9203, 0]], uygulanmayan: [], bakiyeler: [[9201, 4], [9202, 4], [9203, 4]] });
    expect(denetim('stok.sayim_uygula').at(-1)!.data).toMatchObject({ belge: 1002, satir: 3, net: 0 });

    // Eksik sayım: X×2, Y×1 (raf 3, beklenen 4): tek hareket −1, bakiye 3
    const tY2 = Date.now() - 2 * DK;
    await liste({ id: 1003, surum: 1, tur: 'sayim', durum: 'kasada', kapsam: 'tam', acilis: false, bitti: iso(Date.now() - DK), satirlar: [[9201, '6005000000023', null, 2, tY2, tY2], [9202, null, 'S5-SKU', 1, tY2, tY2]] });
    expect(bildirimler('sonuc').at(-1)!.body!.satirlar).toEqual([
      [9201, 3, -1, 0],
      [9202, 1, 0, 0],
    ]);
    // Onaylanan farklar bölüşümle tutmazsa (ör. panel satırı başka farkla onayladı) hiçbir şey yazılmaz
    const onayli = { id: 1003, tur: 'sayim', durum: 'onaylandi', onaylandi: iso(Date.now()), kapsam: 'tam', acilis: false, bitti: iso(Date.now() - DK), egitim: trainingMode(), sayilmayanlar: 'degistirme' };
    await liste({ ...onayli, surum: 2, satirlar: [[9201, '6005000000023', null, 2, tY2, -2], [9202, null, 'S5-SKU', 1, tY2, -3]] });
    expect(hareketler(k).filter((x) => x.ref === '1003')).toEqual([]);
    expect(bildirimler('durum').at(-1)!.body).toMatchObject({ belge: 1003, neden: 'yeniden_hesap', sayi: 2 });
    await liste({ ...onayli, surum: 3, satirlar: [[9201, '6005000000023', null, 2, tY2, -1], [9202, null, 'S5-SKU', 1, tY2, 0]] });
    expect(hareketler(k).filter((x) => x.ref === '1003').map((x) => x.qty)).toEqual([-1]);
    expect(bakiye(k)).toBe(3);
  });

  it('aynı kasa ürününe düşen grubun bir satırı panelde reddedilirse belge döngüye girmez: bölüşüm sonuçtaki gibi, yalnız onaylanan satırın farkı yazılır', async () => {
    panel.istekler = [];
    const { trainingMode } = await import('../server/lib/settings');
    const k = client.db.select().from(client.schema.products).all().find((p) => p.barcode === '6005000000023')!.id;
    const b0 = bakiye(k);
    const sayim = async (id: number, x: number, y: number) => {
      const tY = Date.now() - 2 * DK;
      const bitti = iso(Date.now() - DK);
      await liste({ id, surum: 1, tur: 'sayim', durum: 'kasada', kapsam: 'tam', acilis: false, bitti, satirlar: [[9201, '6005000000023', null, x, tY, tY], [9202, null, 'S5-SKU', y, tY + 1_000, tY + 1_000]] });
      // "Hareket gördü" bu denemede önceki sayımın hareketine göre değişir: beklenen ve fark yeter
      const satirlar = (bildirimler('sonuc').at(-1)!.body!.satirlar as [number, number, number, number][]).map((r) => r.slice(0, 3));
      return { tY, bitti, satirlar };
    };
    const onayli = (id: number, bitti: string) => ({ id, surum: 2, tur: 'sayim', durum: 'onaylandi', onaylandi: iso(Date.now()), kapsam: 'tam', acilis: false, bitti, egitim: trainingMode(), sayilmayanlar: 'degistirme' });

    // X×3, Y×2 (raf 5): baş satır (9201) ürünün farkını taşır; Y (fark 0) reddedildi
    const a = await sayim(1004, 3, 2);
    expect(a.satirlar).toEqual([
      [9201, b0 - 2, 5 - b0],
      [9202, 2, 0],
    ]);
    await liste({ ...onayli(1004, a.bitti), satirlar: [[9201, '6005000000023', null, 3, a.tY, 5 - b0]] });
    expect(bildirimler('durum').filter((x) => x.body!.belge === 1004)).toEqual([]);
    const m = hareketler(k).filter((x) => x.ref === '1004');
    expect(m.map((x) => [x.type, x.qty])).toEqual([['sayim', 5 - b0]]);
    expect(Math.abs(m[0]!.effectiveAt! - a.tY)).toBeLessThan(2_000);
    expect(bakiye(k)).toBe(5);
    expect(bildirimler('uygulandi').at(-1)!.body).toMatchObject({ belge: 1004, uygulanan: [[9201, 5 - b0]], bakiyeler: [[9201, 5]] });

    // X×3, Y×1 (raf 4, beklenen 5): baş satır (fark −1) reddedildi, Y onaylandı: 0 adetlik hareket, bakiye değişmez
    const c = await sayim(1005, 3, 1);
    expect(c.satirlar).toEqual([
      [9201, 4, -1],
      [9202, 1, 0],
    ]);
    await liste({ ...onayli(1005, c.bitti), satirlar: [[9202, null, 'S5-SKU', 1, c.tY + 1_000, 0]] });
    expect(bildirimler('durum').filter((x) => x.body!.belge === 1005)).toEqual([]);
    expect(hareketler(k).filter((x) => x.ref === '1005').map((x) => x.qty)).toEqual([0]);
    expect(bakiye(k)).toBe(5);
    expect(bildirimler('uygulandi').at(-1)!.body).toMatchObject({ belge: 1005, uygulanan: [[9202, 0]] });
    // Uygulanan belgelerin grupları silinir
    expect(durum().gruplar ?? {}).not.toHaveProperty('1004');
    expect(durum().gruplar ?? {}).not.toHaveProperty('1005');
  });

  it('kasada olmayan ürünlü mal kabul bekler (urun_yok), sayım onu bekler (onceki_belge), öbür belge uygulanır; ürün inip menü uygulanınca yeniden denenir', async () => {
    panel.istekler = [];
    const T = Date.now();
    const sayim = { id: 502, surum: 1, tur: 'sayim', durum: 'kasada', kapsam: 'tam', acilis: false, bitti: iso(T - DK), satirlar: [[9001, BARKOD.nevresim, null, 4, T - 2 * DK, T - 2 * DK]] };
    await liste(malKabul(501, [[9010, BARKOD.perde, null, 8], [9001, BARKOD.nevresim, null, 1]], { onaylandi: T - 5 * DK }), malKabul(503, [[9002, BARKOD.havlu, null, 1]], { tur: 'cikis', onaylandi: T - 4 * DK }), sayim);
    expect(uygulananlar().map((u) => u.panelDocId)).toContain(503);
    expect(uygulananlar().map((u) => u.panelDocId)).not.toContain(501);
    expect(hareketler(ids.nevresim).filter((m) => m.ref === '501')).toEqual([]);
    const d = bildirimler('durum').map((b) => b.body!);
    expect(d.map((x) => [x.belge, x.neden, x.sayi])).toEqual([
      [501, 'urun_yok', 1],
      [502, 'onceki_belge', 1],
    ]);
    expect(bildirimler('sonuc')).toEqual([]);
    const st = await h.ok<StokBelgeDurumuDTO>('patron', 'GET', '/stock/belgeler');
    expect(st.bekleyenler.map((b) => [b.belge, b.neden])).toEqual([
      [501, 'urun_yok'],
      [502, 'onceki_belge'],
    ]);
    // Ürün yoksa menü olayı ve gün açılışı listeyi yalnız bekleyen varken çeker
    const kat = client.db.select().from(client.schema.categories).all().find((c) => !c.extSource)!.id;
    ids.perde = (await h.ok<{ id: string }>('patron', 'POST', '/admin/products', { categoryId: kat, kdvRate: 16, price: 100000, name: 'Perde', barcode: BARKOD.perde })).id;
    const n = listeIstekleri().length;
    sb.stokBelgeTetik('menu');
    await sb.stokBelgeTuru({ neden: 'zamanlayici' });
    await gonder();
    expect(listeIstekleri()).toHaveLength(n + 1);
    expect(bakiye(ids.perde)).toBe(8);
    expect(bildirimler('sonuc').map((b) => b.body!.belge)).toEqual([502]);
    expect(durum().urunYok).toBe(false);
    // Bekleyen yok: menü olayı istek doğurmaz
    sb.stokBelgeTetik('gun');
    await sb.stokBelgeTuru({ neden: 'zamanlayici' });
    expect(listeIstekleri()).toHaveLength(n + 1);
  });

  it('geri çekilen belge uygulanmaz; bekleyen bildirimi belge_degisti ile düşer', async () => {
    panel.istekler = [];
    panel.bildirim = (yol) => (yol === 'durum' ? Response.json({ error: 'belge_degisti', durum: 'geri_cekildi', surum: 2 }, { status: 409 }) : null);
    await liste(malKabul(601, [[9011, '6000000000017', null, 3]]));
    const k = kutu().find((r) => r.dedupeKey === 'durum:601')!;
    expect(k.sentAt).toBeNull();
    expect(k.response).toEqual({ dusuruldu: 'belge_degisti' });
    panel.bildirim = null;
    // Panel geri çekti: listede yok
    await liste();
    expect(uygulananlar().some((u) => u.panelDocId === 601)).toBe(false);
    expect(durum().bekleyenler).toEqual([]);
    expect(bildirimler('durum')).toHaveLength(1);
  });

  it('işlemin ortasında hata olursa hiçbir şey yazılmaz; sonraki çekim belgeyi bir kez uygular', async () => {
    const { Effects } = await import('../server/lib/effects');
    const asil = Effects.prototype.audit;
    const spy = vi.spyOn(Effects.prototype, 'audit').mockImplementation(function (this: InstanceType<typeof Effects>, t, e) {
      if (e.action === 'stok.malkabul_uygula') throw new Error('disk dolu');
      return asil.call(this, t, e);
    });
    const once = { hareket: hareketler(ids.havlu).length, bakiye: bakiye(ids.havlu), kutu: kutu().length };
    await liste(malKabul(701, [[9002, BARKOD.havlu, null, 9]]));
    expect(hareketler(ids.havlu)).toHaveLength(once.hareket);
    expect(bakiye(ids.havlu)).toBe(once.bakiye);
    expect(uygulananlar().some((u) => u.panelDocId === 701)).toBe(false);
    expect(kutu()).toHaveLength(once.kutu);
    spy.mockRestore();
    await liste(malKabul(701, [[9002, BARKOD.havlu, null, 9]]));
    expect(bakiye(ids.havlu)).toBe(once.bakiye + 9);
    expect(hareketler(ids.havlu).filter((m) => m.ref === '701')).toHaveLength(1);
  });

  it('giden kutusu: 400 kalıcı (denetim kaydı), 429 Retry-After, 503 saatte bir, ağ hatası artan bekleme; bozuk belge bicim, bilinmeyen tür seviye', async () => {
    const { resetInternet } = await import('../server/lib/internet');
    const sonraki = (key: string) => kutu().find((r) => r.dedupeKey === key)!;
    const ornek = (yanit: Response | 'ag') => {
      panel.bildirim = () => yanit;
    };
    ornek(Response.json({ error: 'invalid', field: 'satirlar' }, { status: 400 }));
    await liste({ id: 801, surum: 1, tur: 'sayim', durum: 'kasada', kapsam: 'tam', bitti: 'dün', satirlar: [] });
    expect(sonraki('durum:801')).toMatchObject({ response: { reddedildi: true } });
    expect((sonraki('durum:801').payload as { govde: { neden: string } }).govde.neden).toBe('bicim');
    expect(denetim('stok.bildirim_reddedildi').at(-1)!.message).toContain('#801');
    let t = Date.now();
    ornek(new Response(JSON.stringify({ error: 'rate_limited' }), { status: 429, headers: { 'retry-after': '90' } }));
    await liste({ id: 802, surum: 1, tur: 'transfer', durum: 'onaylandi', satirlar: [] });
    expect((sonraki('durum:802').payload as { govde: { neden: string } }).govde.neden).toBe('seviye');
    expect(sonraki('durum:802').nextAttemptAt - t).toBeGreaterThanOrEqual(89_000);
    t = Date.now();
    ornek(Response.json({ error: 'not_configured' }, { status: 503 }));
    await liste(malKabul(803, [[9012, '6000000000024', null, 1]]));
    expect(sonraki('durum:803').nextAttemptAt - t).toBeGreaterThanOrEqual(3_599_000);
    t = Date.now();
    ornek('ag');
    await liste(malKabul(804, [[9013, '6000000000031', null, 1]]));
    expect(sonraki('durum:804').nextAttemptAt - t).toBeGreaterThanOrEqual(29_000);
    expect(sonraki('durum:804').nextAttemptAt - t).toBeLessThan(60_000);
    // İnternet yokken giden kutusu denenmez
    const n = bildirimler().length;
    client.db.update(client.schema.outbox).set({ nextAttemptAt: 0 }).where(eq(client.schema.outbox.dedupeKey, 'durum:804')).run();
    await gonder();
    expect(bildirimler()).toHaveLength(n);
    resetInternet();
    panel.bildirim = null;
    await gonder();
    expect(sonraki('durum:804').sentAt).not.toBeNull();
    // Saf kurallar
    const y = sb.stokBildirimYaniti;
    expect(y(200, { ok: true, simdi: 'x', tekrar: true }, undefined, 1)).toEqual({ ok: true });
    expect(y(200, '<html>', undefined, 1)).toMatchObject({ ok: false, bekle: 30_000 });
    expect(y(404, { error: 'belge_yok' }, undefined, 1)).toMatchObject({ dusur: 'belge_yok' });
    expect(y(404, null, undefined, 1)).toMatchObject({ bekle: 3_600_000 });
    expect(y(409, { error: 'baska_kasa' }, undefined, 1)).toMatchObject({ dusur: 'baska_kasa' });
    expect(y(409, { error: 'belge_kapali' }, undefined, 1)).toMatchObject({ dusur: 'belge_kapali' });
    expect(y(409, { error: 'wrong_branch', expected: 'x' }, undefined, 1)).toMatchObject({ bekle: 3_600_000 });
    expect(y(409, { error: 'perakende_degil' }, undefined, 1)).toMatchObject({ bekle: 3_600_000 });
    expect(y(401, { error: 'unauthorized' }, undefined, 1)).toMatchObject({ bekle: 3_600_000 });
    expect(y(413, { error: 'too_large' }, undefined, 1)).toMatchObject({ kalici: true });
    expect(y(500, { error: 'server_error' }, undefined, 3)).toMatchObject({ bekle: 120_000 });
    expect(y(500, null, undefined, 20)).toMatchObject({ bekle: 30 * DK });
  });

  it('Yönetim › Stok: durum stok.yonet ile; elle en sık 30 sn; kasiyer 403', async () => {
    expect((await h.call('kasa', 'GET', '/stock/belgeler')).status).toBe(403);
    const st = await h.ok<StokBelgeDurumuDTO>('mudur', 'GET', '/stock/belgeler?ekran=1');
    expect(st.bagli).toBe(true);
    expect(st.panelStok).toBe(true);
    expect(st.uygulananlar.find((u) => u.belge === 201)).toMatchObject({ tur: 'sayim', surum: 2, uygulanmayan: 1, bildirildi: true });
    panel.stok = { isaret: '900', v: 1 };
    await bd.pullConnections();
    // Mal kabul testinin elle çekimi 30 sn'lik aralığı başlattı: o an geçmişe alınır
    const { setSyncState } = await import('../server/lib/settings');
    setSyncState('stok.belgeler', { ...durum(), sonElle: Date.now() - 31_000 });
    const r1 = await h.call<StokBelgeDurumuDTO>('patron', 'POST', '/stock/belgeler/al');
    expect(r1.status).toBe(200);
    expect(r1.json.elleKalan).toBeGreaterThan(25_000);
    const r2 = await h.call<{ code: string; beklemeSn: number }>('patron', 'POST', '/stock/belgeler/al');
    expect(r2.status).toBe(429);
    // Süre sayı olarak da gider: İngilizce arayüz iletiyi süresiyle kendi dilinde yazar
    expect(r2.json.beklemeSn).toBeGreaterThan(25);
  });

  it('Retry-After sürerken ekran açılışı ve "Panelden belgeleri al" istek atmaz; saatlik beklemede ekran atmaz, düğme bir kez dener', async () => {
    const { setSyncState } = await import('../server/lib/settings');
    const eskit = () => setSyncState('stok.belgeler', { ...durum(), sonEkran: 0, sonElle: 0 });
    const ekran = async () => {
      eskit();
      await h.ok('mudur', 'GET', '/stock/belgeler?ekran=1');
      await sb.stokBelgeTuru({ neden: 'zamanlayici' });
    };
    panel.istekler = [];
    panel.stok = { isaret: '950', v: 1 };
    panel.listeHatasi = () => new Response(JSON.stringify({ error: 'rate_limited' }), { status: 429, headers: { 'retry-after': '600', 'content-type': 'application/json' } });
    await soru();
    expect(listeIstekleri()).toHaveLength(1);
    expect(durum().hataTuru).toBe('hiz');
    for (let i = 0; i < 3; i++) await ekran();
    expect(listeIstekleri()).toHaveLength(1);
    eskit();
    const r = await h.call<{ code: string; error: string; beklemeSn: number }>('patron', 'POST', '/stock/belgeler/al');
    expect(r.status).toBe(429);
    expect(r.json.code).toBe('rate_limited');
    expect(r.json.beklemeSn).toBeGreaterThan(500);
    expect(listeIstekleri()).toHaveLength(1);
    // Retry-After doldu: ekran açılışı çeker
    setSyncState('stok.belgeler', { ...durum(), sonraki: Date.now() - 1 });
    await ekran();
    expect(listeIstekleri()).toHaveLength(2);

    // 401: ekran açılışı saatlik beklemeyi aşmaz; düğme (kullanıcı anahtarı düzeltmiş olabilir) bir kez dener
    panel.istekler = [];
    panel.listeHatasi = () => Response.json({ error: 'unauthorized' }, { status: 401 });
    setSyncState('stok.belgeler', { ...durum(), hataTuru: null, sonraki: 0 });
    await sb.stokBelgeTuru({ neden: 'soru' });
    expect(listeIstekleri()).toHaveLength(1);
    expect(durum().hataTuru).toBe('saatlik');
    for (let i = 0; i < 3; i++) await ekran();
    expect(listeIstekleri()).toHaveLength(1);
    eskit();
    expect((await h.call('patron', 'POST', '/stock/belgeler/al')).status).toBe(200);
    expect(listeIstekleri()).toHaveLength(2);
    // Sonraki testler için temiz durum
    panel.listeHatasi = null;
    setSyncState('stok.belgeler', { ...durum(), hataTuru: null, hata: null, sonraki: 0, sonElle: 0, sonEkran: 0 });
  });

  it('sayım sonucunun saat farkı sonuçla aynı işlemde saklanır (işlemden sonra düşse de kaybolmaz)', async () => {
    const { Effects } = await import('../server/lib/effects');
    const asil = Effects.prototype.flush;
    let ilk = true;
    // Sonuç işlemi bittikten hemen sonra süreç düşmüş gibi: işlem sonrası ilk adım hata verir
    const spy = vi.spyOn(Effects.prototype, 'flush').mockImplementation(function (this: InstanceType<typeof Effects>) {
      if (ilk && kutu().some((r) => r.dedupeKey === 'sonuc:1101:1')) {
        ilk = false;
        throw new Error('süreç düştü');
      }
      return asil.call(this);
    });
    const T = Date.now();
    await liste({ id: 1101, surum: 1, tur: 'sayim', durum: 'kasada', kapsam: 'tam', acilis: false, bitti: iso(T - DK), satirlar: [[9001, BARKOD.nevresim, null, 1, T - 2 * DK, T - 2 * DK]] });
    spy.mockRestore();
    expect(kutu().some((r) => r.dedupeKey === 'sonuc:1101:1')).toBe(true);
    expect((durum().farklar as Record<string, number>)['1101']).toEqual(expect.any(Number));
    // Uygulanınca farkı da aynı işlemde silinir
    const { trainingMode } = await import('../server/lib/settings');
    const fark = (kutu().find((r) => r.dedupeKey === 'sonuc:1101:1')!.payload as { govde: { satirlar: number[][] } }).govde.satirlar[0]![2]!;
    await liste({ id: 1101, surum: 2, tur: 'sayim', durum: 'onaylandi', onaylandi: iso(Date.now()), kapsam: 'tam', acilis: false, bitti: iso(T - DK), egitim: trainingMode(), sayilmayanlar: 'degistirme', satirlar: [[9001, BARKOD.nevresim, null, 1, T - 2 * DK, fark]] });
    expect(uygulananlar().some((u) => u.panelDocId === 1101)).toBe(true);
    expect((durum().farklar as Record<string, number>)['1101']).toBeUndefined();
  });

  it('panelin perakende kimliğiyle eşleme (KP-22b): barkodsuz satır kimlikle bulunur, sayılmayanlar listesi dolar, kimlikli ürün dışarıda sayılmaz, bölüm sayımı ve sıfırla kimlikle', async () => {
    panel.istekler = [];
    const { trainingMode } = await import('../server/lib/settings');
    const kat = client.db.select().from(client.schema.categories).all().find((c) => !c.extSource)!.id;
    const yeni = async (body: Record<string, unknown>) => (await h.ok<{ id: string }>('patron', 'POST', '/admin/products', { categoryId: kat, kdvRate: 16, price: 100000, ...body })).id;
    // Panelin perakende kalemi kasada `extSource: 'panel'`, `extId: 'r<numara>'` (menü eşitlemesi böyle yazar)
    const panelden = (id: string, extId: string) => client.db.update(client.schema.products).set({ extSource: 'panel', extId }).where(eq(client.schema.products.id, id)).run();
    const nevresim = await yeni({ name: 'Duvet Cover Set Beige King' });
    panelden(nevresim, 'r7701');
    const yastik = await yeni({ name: 'Cotton Pillow' });
    panelden(yastik, 'r7702');
    const paspas = await yeni({ name: 'Bath Mat Grey' });
    panelden(paspas, 'r7703');
    const kumas = await yeni({ name: 'Curtain Fabric', saleUnit: 'metre' });
    panelden(kumas, 'r7704');
    const paket = await yeni({ name: 'Gift Wrap' });
    const T = Date.now();

    // Barkodu ve stok kodu olmayan satır yalnız perakende kimliğiyle eşlenir (kimlik okunmazken `urun_yok` ile beklerdi)
    await liste(malKabul(1201, [[7701, null, null, 5], [7702, null, null, 3]], { onaylandi: T - 30 * DK }));
    expect([bakiye(nevresim), bakiye(yastik)]).toEqual([5, 3]);
    expect(bildirimler('uygulandi').at(-1)!.body).toMatchObject({ belge: 1201, uygulanan: [[7701, 5], [7702, 3]], uygulanmayan: [], bakiyeler: [[7701, 5], [7702, 3]] });

    // Tam sayım, yalnız nevresim sayıldı: yastık (beklenen 3) sayılmayanlarda; paspas kimlikli ama beklenen sıfır
    const tY = T - 10 * DK;
    await liste({ id: 1202, surum: 1, tur: 'sayim', durum: 'kasada', kapsam: 'tam', acilis: false, bitti: iso(T - 5 * DK), satirlar: [[7701, null, null, 4, tY, tY]] });
    const s = bildirimler('sonuc').at(-1)!.body!;
    expect(PANEL_SEMASI.sonuc.safeParse(s).success).toBe(true);
    expect(s).toMatchObject({ belge: 1202, satirlar: [[7701, 5, -1, 0]], kasadaYok: [], sayilmayanlar: [[7702, 3]] });
    // Dışarıda yalnız kimliği olmayan stoklu ürünler (paket dahil) ve kesirli birimli kimlikli ürün (kumaş)
    const bakiyeli = new Set(client.db.select().from(client.schema.stockBalances).all().map((b) => b.productId));
    const kimliksiz = client.db
      .select()
      .from(client.schema.products)
      .all()
      .filter((p) => !p.isService && (!p.hidden || bakiyeli.has(p.id)) && !(p.extSource === 'panel' && /^r[1-9]\d*$/.test(p.extId ?? '')));
    expect(kimliksiz.map((p) => p.id)).toContain(paket);
    expect(s.disarida).toBe(kimliksiz.length + 1);

    // Bölüm sayımı panelin kimlikleriyle: kapsam yalnız bu üç ürün, kimliksiz ürün kapsama girmez
    const bitti = iso(Date.now() - DK);
    await liste({ id: 1203, surum: 1, tur: 'sayim', durum: 'kasada', kapsam: 'bolum', kapsamUrunler: [7702, 7703, 7704], acilis: false, bitti, satirlar: [] });
    expect(bildirimler('sonuc').at(-1)!.body).toMatchObject({ belge: 1203, satirlar: [], kasadaYok: [], sayilmayanlar: [[7702, 3]], disarida: 1 });
    // Panel "sayılmayanları sıfırla" ile onaylar: satır kimlikle eşlenir, bitiş anındaki beklenen düşülür
    await liste({ id: 1203, surum: 2, tur: 'sayim', durum: 'onaylandi', onaylandi: iso(Date.now()), kapsam: 'bolum', kapsamUrunler: [7702, 7703, 7704], acilis: false, bitti, egitim: trainingMode(), sayilmayanlar: 'sifirla', satirlar: [], sifirla: [[7702, null, null, 3]] });
    expect(hareketler(yastik).filter((m) => m.ref === '1203').map((m) => [m.type, m.qty])).toEqual([['sayim', -3]]);
    expect(bakiye(yastik)).toBe(0);
    expect(bildirimler('uygulandi').at(-1)!.body).toMatchObject({ belge: 1203, uygulanan: [[7702, -3]], uygulanmayan: [], bakiyeler: [[7702, 0]] });
  });

  it('seviye 2 (S-14): kasa stok=4 bildirir; panel v=2 derse liste ve gövdeler v=2, numune çıkışı öbür çıkışlar gibi uygulanır; bilinmeyen neden seviye ile bekler', async () => {
    const { STOK_BELGE_SEVIYESI, STOK_CIKIS_NEDENLERI } = await import('@shared/stok-belgesi');
    expect(STOK_BELGE_SEVIYESI).toBe(4);
    expect([...STOK_CIKIS_NEDENLERI]).toEqual(['hasar', 'kayip', 'tedarikciye_iade', 'ic_kullanim', 'numune', 'diger']);
    expect(sb.stokSorgusu()).toBe('4');
    panel.istekler = [];
    const once = bakiye(ids.nevresim);
    panel.sayfalar = [[malKabul(1301, [[9001, BARKOD.nevresim, null, 2]], { tur: 'cikis', neden: 'numune' }), malKabul(1302, [[9001, BARKOD.nevresim, null, 1]], { tur: 'cikis', neden: 'hediye' })]];
    panel.listeIsaret = null;
    panel.stok = { isaret: String(++isaretSayaci), v: 2 };
    await soru();
    await gonder();
    expect(panel.istekler.find((i) => i.path === '/api/panel/pos/baglanti')!.q.get('stok')).toBe('4');
    expect(listeIstekleri().at(-1)!.q.get('v')).toBe('2');
    expect(hareketler(ids.nevresim).filter((m) => m.ref === '1301').map((m) => [m.type, m.qty])).toEqual([['cikis', -2]]);
    expect(hareketler(ids.nevresim).filter((m) => m.ref === '1302')).toEqual([]);
    expect(bakiye(ids.nevresim)).toBe(once - 2);
    const u = bildirimler('uygulandi').find((b) => b.body!.belge === 1301)!.body!;
    expect(PANEL_SEMASI.uygulandi.safeParse(u).success).toBe(true);
    expect(u).toMatchObject({ v: 2, uygulanan: [[9001, -2]] });
    const d = bildirimler('durum').find((b) => b.body!.belge === 1302)!.body!;
    expect(PANEL_SEMASI.durum.safeParse(d).success).toBe(true);
    expect(d).toMatchObject({ v: 2, durum: 'bekliyor', neden: 'seviye' });
    // Panel seviye 1'e dönerse (eski panel) kasa yine 1'le konuşur
    panel.stok = { isaret: String(++isaretSayaci), v: 1 };
    panel.sayfalar = [[]];
    await soru();
    expect(listeIstekleri().at(-1)!.q.get('v')).toBe('1');
  });

  it('kapsam listesi boş bölüm sayımı (panelde ürünün stoğunu düzeltme): sıfır ve hedef adet uygulanır, başka ürüne dokunulmaz; tek satırı yanlış belge hiçbir şey yazmaz', async () => {
    const { trainingMode } = await import('../server/lib/settings');
    const { belgeOku } = await import('../server/services/stok-belgesi');
    const kat = client.db.select().from(client.schema.categories).all().find((c) => !c.extSource)!.id;
    const yeni = async (name: string, barcode: string) => (await h.ok<{ id: string }>('patron', 'POST', '/admin/products', { categoryId: kat, kdvRate: 16, price: 100000, name, barcode })).id;
    const KOD = { sepet: '6001234567937', mum: '6001234567944' };
    const sepet = await yeni('Hasır sepet', KOD.sepet);
    const mum = await yeni('Kokulu mum', KOD.mum);
    const T = Date.now();
    gecmis(sepet, 7, T - 60 * DK);
    gecmis(mum, 2, T - 60 * DK);
    const tY = T - 10 * DK;
    const sayim = (id: number, satirlar: unknown[][], ek: Record<string, unknown> = {}) => ({ id, surum: 1, tur: 'sayim', durum: 'kasada', kapsam: 'bolum', kapsamUrunler: [], acilis: false, bitti: iso(T - 5 * DK), satirlar, ...ek });
    const onayli = (id: number, satirlar: unknown[][]) => sayim(id, satirlar, { surum: 2, durum: 'onaylandi', onaylandi: iso(Date.now()), egitim: trainingMode(), sayilmayanlar: 'degistirme' });
    const bakiyeler = () => Object.fromEntries(client.db.select().from(client.schema.stockBalances).all().map((b) => [b.productId, b.qty]));

    // Boş kapsam geçerlidir (alan hiç yoksa değil)
    expect(belgeOku(sayim(1401, []))).toMatchObject({ ok: true, belge: { kapsam: 'bolum', kapsamUrunler: [] } });
    expect(belgeOku({ ...sayim(1401, []), kapsamUrunler: undefined })).toMatchObject({ ok: false, neden: 'bicim' });

    // Kasanın sonucu: yalnız belgedeki satırlar, sayılmayan ürün yok
    panel.istekler = [];
    await liste(sayim(1401, [[7801, KOD.sepet, null, 0, tY, tY], [7802, KOD.mum, null, 12, tY, tY]]));
    const s = bildirimler('sonuc').at(-1)!.body!;
    expect(PANEL_SEMASI.sonuc.safeParse(s).success).toBe(true);
    expect(s).toMatchObject({ belge: 1401, satirlar: [[7801, 7, -7, 0], [7802, 2, 10, 0]], sayilmayanlar: [], kasadaYok: [] });

    // Onay: sıfır da hedef adet de uygulanır, öteki ürünlerin bakiyesi aynı
    const once = bakiyeler();
    await liste(onayli(1401, [[7801, KOD.sepet, null, 0, tY, -7], [7802, KOD.mum, null, 12, tY, 10]]));
    expect(bakiyeler()).toEqual({ ...once, [sepet]: 0, [mum]: 12 });
    expect([sepet, mum].map((u) => hareketler(u).filter((m) => m.ref === '1401').map((m) => [m.type, m.qty]))).toEqual([[['sayim', -7]], [['sayim', 10]]]);
    expect(bildirimler('uygulandi').at(-1)!.body).toMatchObject({ belge: 1401, uygulanan: [[7801, -7], [7802, 10]], uygulanmayan: [], bakiyeler: [[7801, 0], [7802, 12]] });

    // Tek satırı yanlış belge: doğru satır (sepet 0 → 5) da yazılmaz
    const tZ = T - 7 * DK;
    const dogru = [7801, KOD.sepet, null, 5, tZ, 5];
    const son = bakiyeler();
    const hareketSayisi = () => client.db.select().from(client.schema.stockMoves).all().length;
    const n = hareketSayisi();
    const yanlislar: [number, unknown[], string][] = [
      [1402, [7802, KOD.mum, null, 1.5, tZ, -10], 'bicim'],
      [1403, [7802, KOD.mum, null, -1, tZ, -13], 'bicim'],
      [1404, [7802, KOD.mum, null, 20, tZ, 3], 'yeniden_hesap'],
    ];
    for (const [id, yanlis, neden] of yanlislar) {
      await liste(onayli(id, [dogru, yanlis]));
      expect(bildirimler('durum').at(-1)!.body, String(id)).toMatchObject({ belge: id, surum: 2, durum: 'bekliyor', neden });
      expect(hareketSayisi(), String(id)).toBe(n);
      expect(bakiyeler(), String(id)).toEqual(son);
      expect(uygulananlar().some((u) => u.panelDocId === id), String(id)).toBe(false);
    }
    // İki satırı da doğru olunca ikisi birden yazılır
    await liste(onayli(1405, [dogru, [7802, KOD.mum, null, 20, tZ, 8]]));
    expect(bakiyeler()).toEqual({ ...son, [sepet]: 5, [mum]: 20 });
  });

  it('denemenin stok silmesi stok tablolarını boşaltır, kasa kimliğini silmez; bildirimi gitmemiş deneme belgesi gerçek deftere yeniden uygulanmaz', async () => {
    const kasaOnce = client.db.select().from(client.schema.syncState).all().find((x) => x.key === 'stok.kasa')!.value;
    panel.bildirim = () => new Response('x', { status: 500 });
    await liste(malKabul(901, [[9002, BARKOD.havlu, null, 4]]));
    expect(uygulananlar().find((u) => u.panelDocId === 901)!.reportedAt).toBeNull();
    panel.bildirim = null;
    const x = await h.ok<{ summary: { expectedCash: number } | null }>('patron', 'GET', '/cash/day');
    if (x.summary) await h.ok('patron', 'POST', '/cash/day/close', { countedCash: x.summary.expectedCash });
    // Kasa, mağazanın stoğunu silecek bitirmeyi reddeder (tests/deneme-stok-bekcisi.test.ts); silmenin stok adımları doğrudan
    const ret = await h.call<{ code: string }>('patron', 'POST', '/admin/deneme/bitir', { pin: PINS.patron, newPin: '482915' });
    expect([ret.status, ret.json.code]).toEqual([409, 'sayfa_eski']);
    await stoguBosalt();
    expect(client.db.select().from(client.schema.stockMoves).all()).toEqual([]);
    expect(client.db.select().from(client.schema.stockBalances).all()).toEqual([]);
    expect(client.db.select().from(client.schema.stockLocationBalances).all()).toEqual([]);
    expect(uygulananlar()).toEqual([]);
    expect(client.db.select().from(client.schema.syncState).all().find((x) => x.key === 'stok.kasa')!.value).toBe(kasaOnce);
    // Aynı işlemde `deneme_bitti` stok özeti (KP-24): kuyrukta tek özet, boş bakiyeyle (tests/stok-ozeti.test.ts)
    expect(kutu().filter((r) => r.kind === 'ozet').map((r) => (r.payload as { govde: Record<string, unknown> }).govde)).toEqual([expect.objectContaining({ neden: 'deneme_bitti', egitim: false, bakiyeler: [], disarida: 0 })]);
    // Panel listede hâlâ veriyor (uygulandı bildirimi yolda): gerçek deftere yazılmaz, bildirim gider
    await liste(malKabul(901, [[9002, BARKOD.havlu, null, 4]]));
    expect(client.db.select().from(client.schema.stockMoves).all()).toEqual([]);
    client.db.update(client.schema.outbox).set({ nextAttemptAt: 0 }).where(eq(client.schema.outbox.dedupeKey, 'uygulandi:901')).run();
    await gonder();
    expect(bildirimler('uygulandi').at(-1)!.body).toMatchObject({ belge: 901, egitim: true });
  });
});

describe('sözleşme uyumu: panelin liste örneği', () => {
  it('örnek liste okunur: türler, satır konumları, sıfırla; bozuk satır ve bilinmeyen değerler', async () => {
    const { belgeOku } = await import('../server/services/stok-belgesi');
    const ornek = JSON.parse(readFileSync(new URL('./fixtures/stok-belgesi-panel.json', import.meta.url), 'utf8')) as { liste: { belgeler: Record<string, unknown>[] } };
    const r = ornek.liste.belgeler.map(belgeOku);
    expect(r.every((x) => x.ok)).toBe(true);
    const [mk, ck, kasada, onayli] = r.map((x) => (x.ok ? x.belge : null)) as never[] as Record<string, unknown>[];
    expect(mk).toMatchObject({ id: 12, surum: 3, tur: 'mal_kabul', onaylayan: 'Ayşe Mwangi', satirlar: [{ perakendeId: 501, barkod: '8680000000051', sku: null, adet: 3 }] });
    expect(ck).toMatchObject({ tur: 'cikis', neden: 'hasar' });
    expect(kasada).toMatchObject({ tur: 'sayim', durum: 'kasada', kapsam: 'tam', acilis: false, satirlar: [{ perakendeId: 503, sayilan: 2, ilk: 1765528200000, son: 1765528260000 }, { perakendeId: 502 }] });
    expect(onayli).toMatchObject({ durum: 'onaylandi', kapsam: 'bolum', kapsamUrunler: [503, 504], acilis: true, egitim: false, sayilmayanlar: 'sifirla', satirlar: [{ fark: -1 }], sifirla: [{ perakendeId: 504, sku: 'HV-GRI-70', beklenen: 4 }] });
    // Sona eklenmiş konum ve bilinmeyen alan yok sayılır
    const ek = { ...ornek.liste.belgeler[0]!, yeniAlan: 1, satirlar: [[501, null, null, 3, 'yeni konum']] };
    expect(belgeOku(ek).ok).toBe(true);
    // Bozuk: kesirli adet, eksik sürüm, onaysız onaylandi; bilinmeyen tür ve çıkış nedeni seviye
    expect(belgeOku({ ...ornek.liste.belgeler[0]!, satirlar: [[501, null, null, 1.5]] })).toMatchObject({ ok: false, neden: 'bicim', id: 12 });
    expect(belgeOku({ ...ornek.liste.belgeler[0]!, surum: undefined })).toMatchObject({ ok: false, neden: 'bicim', surum: null });
    expect(belgeOku({ ...ornek.liste.belgeler[0]!, onaylandi: undefined })).toMatchObject({ ok: false, neden: 'bicim' });
    expect(belgeOku({ ...ornek.liste.belgeler[0]!, tur: 'sube_transferi' })).toMatchObject({ ok: false, neden: 'seviye' });
    // Depo transferi seviye 3'te (tests/stok-belgesi-depo.test.ts); konuşulan seviye 3'ün altında yok
    expect(belgeOku({ ...ornek.liste.belgeler[0]!, tur: 'transfer' }, 2)).toMatchObject({ ok: false, neden: 'seviye' });
    expect(belgeOku({ ...ornek.liste.belgeler[1]!, neden: 'calinti' })).toMatchObject({ ok: false, neden: 'seviye' });
    expect(belgeOku({ ...ornek.liste.belgeler[3]!, egitim: undefined })).toMatchObject({ ok: false, neden: 'bicim' });
    expect(belgeOku({ ...ornek.liste.belgeler[3]!, sifirla: undefined })).toMatchObject({ ok: false, neden: 'bicim' });
    // Çıkışın nedeni yoksa diger
    const { neden: _n, ...nedensiz } = ornek.liste.belgeler[1]!;
    expect(belgeOku(nedensiz)).toMatchObject({ ok: true, belge: { neden: 'diger' } });
    // Numune (S-14, sözleşme seviyesi 2) ve öbür nedenler okunur; bilinmeyen neden hâlâ seviye, metin olmayan bicim
    for (const neden of ['hasar', 'kayip', 'tedarikciye_iade', 'ic_kullanim', 'numune', 'diger']) expect(belgeOku({ ...ornek.liste.belgeler[1]!, neden })).toMatchObject({ ok: true, belge: { neden } });
    expect(belgeOku({ ...ornek.liste.belgeler[1]!, neden: 'Numune' })).toMatchObject({ ok: false, neden: 'seviye' });
    expect(belgeOku({ ...ornek.liste.belgeler[1]!, neden: 7 })).toMatchObject({ ok: false, neden: 'bicim' });
  });
});

describe('sözleşme uyumu: §4l koddakiyle aynı (panelin kopyası docs/MAGAZA-STOK-SOZLESME.md bayt bayt aynı tutulur)', () => {
  it('çıkışın neden listesi, bugünkü seviye ve numunenin seviyesi', async () => {
    const { STOK_BELGE_SEVIYESI, STOK_CIKIS_NEDENLERI } = await import('@shared/stok-belgesi');
    const belge = readFileSync(new URL('../docs/03-ENTEGRASYON.md', import.meta.url), 'utf8');
    const bolum = belge.slice(belge.indexOf('## 4l.'), belge.indexOf('### Kasada (KP-16b)'));
    const satir = bolum.split('\n').find((x) => x.startsWith('| `neden` |'));
    expect(satir).toBeTruthy();
    expect([...satir!.split('|')[2]!.matchAll(/`([a-z_]+)`/g)].map((m) => m[1])).toEqual([...STOK_CIKIS_NEDENLERI]);
    expect(bolum).toContain(`Sözleşme seviyesi bugün ${STOK_BELGE_SEVIYESI}'tür`);
    // Gövdenin `v`'si bugünkü seviyeye kadar her seviyede (seviye artınca bu cümle de güncellenir)
    const ortak = bolum.split('\n').find((x) => x.startsWith('- **Gövdenin ortak alanları:**'));
    expect(ortak).toContain(`\`v\` (konuşulan sözleşme seviyesi: 1 … ${STOK_BELGE_SEVIYESI})`);
    expect(bolum).toContain('**Seviye 2: çıkış nedeni `numune`**');
    expect(bolum).toContain('**Seviye 3: depolar ve depo transferi.**');
    expect(bolum).toContain('**Seviye 4: denemenin devri.**');
  });
});

describe('ürünün perakende kimliği (KP-22b; shared/urun-kaynagi.ts urunPerakendeKimligi)', () => {
  it('panelin mağaza kalemi r<numara> sayıyı verir; kafe kalemi, siteden gelen ve kasada açılan ürün null', async () => {
    const { urunPerakendeKimligi } = await import('@shared/urun-kaynagi');
    const panel = (extId: string | null) => urunPerakendeKimligi({ extSource: 'panel', extId });
    expect(panel('r184')).toBe(184);
    expect(panel('r1')).toBe(1);
    // Panelde `perakende_urunler.id` Postgres integer: üstündeki kimlik kasada da yok sayılır
    expect(panel('r2147483647')).toBe(2_147_483_647);
    for (const extId of ['r', 'r0', 'rx', 'r01', 'R184', 'r184a', ' r184', 'r2147483648', 'r99999999999999999999', '184', '', null]) expect(panel(extId), String(extId)).toBeNull();
    // Kafe kalemi (panelin satış kalemi, yalnız rakam), siteden gelen ve kasada açılan ürün
    expect(urunPerakendeKimligi({ extSource: 'panel', extId: '184' })).toBeNull();
    expect(urunPerakendeKimligi({ extSource: 'laffogato', extId: 'r184' })).toBeNull();
    expect(urunPerakendeKimligi({ extSource: null, extId: null })).toBeNull();
    expect(urunPerakendeKimligi({ extSource: null, extId: 'r184' })).toBeNull();
  });
});

describe('zamanlayıcı', () => {
  it('başlat ve durdur olay dinleyicisi bırakmaz (gün açılışının stok belgesi tetiği onJobEvent içinde)', async () => {
    const jobs = await import('../server/jobs');
    const { bus } = await import('../server/lib/events');
    vi.useFakeTimers({ toFake: ['setTimeout', 'setInterval', 'clearTimeout', 'clearInterval'] });
    process.env.ASILPOS_NO_JOBS = '0';
    const once = bus.listenerCount('event');
    try {
      for (let i = 0; i < 2; i++) {
        jobs.startJobs();
        jobs.stopJobs();
      }
      expect(bus.listenerCount('event')).toBe(once);
    } finally {
      jobs.stopJobs();
      process.env.ASILPOS_NO_JOBS = '1';
      vi.useRealTimers();
    }
  });
});
