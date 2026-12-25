import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { and, eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
import type { StokBelgeDurumuDTO } from '@shared/stok-belgesi';
import type { StokSayimAyrintisi } from '../server/db/schema';
import { eskiDenemeBitisi, eskiGonder, eskiInternetDonusu, eskiTemizlik } from './fixtures/stok-gonderici-0-105';
import { type Harness, PINS, startApp } from './harness';

/**
 * Denemenin devri (sözleşme docs/03-ENTEGRASYON.md §4l; server/services/stok-devir.ts, server/sync/stok-devir.ts). Kasa bugün
 * seviye 3 konuşur ve bu yol uykudadır (tests/stok-devir-uyku.test.ts); burada kasa seviye 4'ü bilen bir derleme gibi koşar.
 * Sahte panel gövdeleri sözleşmenin şemasıyla denetler. Sınananlar: mesajın kurulması ve bölünmesi; kesin sıra, başarısızlık,
 * yanıtı kaybolan mesaj, seviyenin 4'ten 3'e inmesi; 400 ve 413; panelin işlemediği belgeler; deneme bitişinin kuyruk
 * hazırlığı; eski sayımların ayrıntısının arşivden tamamlanması; 0.105'in göndericisi yeni hedefe dokunmaz
 */
vi.mock('@shared/stok-belgesi', async (asil) => ({ ...(await asil<typeof import('@shared/stok-belgesi')>()), STOK_BELGE_SEVIYESI: 4 }));

const PANEL = 'https://ladmin.example.test';
const DK = 60_000;
const DEPO = 4;
const GECIS = 'lafmaliyet-stok-gecis';
const BELGE = 'lafmaliyet-stok-belge';
const PERAKENDE_KE = {
  v: 1, ulke: 'KE', isTuru: 'perakende', sektor: 'ev_yasam', paraBirimi: 'KES', yerel: 'en-KE', kesir: 0, dil: 'en',
  vergi: { varsayilan: 'B', kodlar: [{ kod: 'B', oran: 16 }] }, ozellikler: ['barkod', 'mobilpara', 'stok'],
} as const;

// ─── Panelin `gecis` şeması (kopya: Asil yönetim paneli src/lib/perakende/stok-kasa.ts `gecisSemasi`) ───
const kimlik = z.number().int().min(1).max(2_147_483_647);
const tamSayi32 = z.number().int().min(-2_147_483_648).max(2_147_483_647);
const isoAn = z.iso.datetime({ offset: true });
const gecisSemasi = z
  .object({
    v: z.literal(4),
    sube: z.string(),
    kasa: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/),
    anahtar: z.string().regex(/^[A-Za-z0-9_-]{8,80}$/),
    an: isoAn,
    neden: z.enum(['deneme_bitti', 'gun_silindi', 'geri_yukle']),
    belgeler: z.array(z.tuple([kimlik, isoAn, z.array(z.tuple([kimlik, z.enum(['urun_yok', 'hizmet'])])).max(20_000)])).max(500),
    duzeltmeler: z.array(z.tuple([kimlik, kimlik, tamSayi32, tamSayi32])).max(20_000),
  })
  .strict()
  .refine((g) => g.neden !== 'gun_silindi' || g.belgeler.length === 0);
type Gecis = z.infer<typeof gecisSemasi>;

// ─── Sahte panel ────────────────────────────────────────────────────────────
interface Istek {
  method: string;
  yol: string;
  q: URLSearchParams;
  body: Record<string, unknown> | null;
}
type Yanit = Response | 'ag' | null | undefined;
const panel = {
  v: 4,
  isaret: 0,
  belgeler: [] as unknown[],
  arsiv: [] as Record<string, unknown>[],
  arsivSayfasi: 200,
  /** İmza anahtarının şubesi */
  sube: 'marina',
  istekler: [] as Istek[],
  /** İsteğin yanıtının yerine (boşsa olağan yanıt) */
  hata: null as null | ((i: Istek) => Yanit | Promise<Yanit>),
};
const gercekFetch = globalThis.fetch;
async function sahtePanel(input: string | URL | Request, init?: RequestInit): Promise<Response> {
  const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
  const i: Istek = { method: init?.method ?? 'GET', yol: url.pathname.replace('/api/panel/pos/', ''), q: url.searchParams, body: typeof init?.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : null };
  panel.istekler.push(i);
  const h = await panel.hata?.(i);
  if (h === 'ag') throw new TypeError('fetch failed');
  if (h) return h;
  const simdi = new Date().toISOString();
  if (i.yol.startsWith('stok/') && i.q.get('sube') !== panel.sube) return Response.json({ error: 'wrong_branch', sube: i.q.get('sube'), expected: panel.sube }, { status: 409 });
  if (i.yol === 'baglanti') return Response.json({ ok: true, surum: '', baglanti: {}, stok: { isaret: String(panel.isaret), v: panel.v } });
  if (i.yol === 'stok/belgeler') return Response.json({ v: Number(i.q.get('v')), sube: panel.sube, simdi, isaret: String(panel.isaret), depolar: [{ id: DEPO, ad: 'Arka depo', kod: null, aktif: true }], belgeler: panel.belgeler, acik: [] });
  if (i.yol === 'stok/uygulananlar') {
    const ids = i.q.get('belge')?.split(',').map(Number);
    const hepsi = panel.arsiv.filter((b) => !ids || ids.includes(b.id as number));
    const bas = Number(i.q.get('devam') ?? 0);
    const son = bas + panel.arsivSayfasi;
    return Response.json({ v: 4, sube: panel.sube, simdi, belgeler: hepsi.slice(bas, son), ...(son < hepsi.length ? { devam: String(son) } : {}) });
  }
  if (i.yol === 'stok/gecis') {
    if (!gecisSemasi.safeParse(i.body).success || JSON.stringify(i.body).length > 1024 * 1024) return Response.json({ error: 'invalid', field: 'govde' }, { status: 400 });
    // Panelin saatinden 10 dakikadan çok ileri an
    if (Date.parse(String(i.body!.an)) > Date.now() + 10 * DK) return Response.json({ error: 'invalid', field: 'an' }, { status: 400 });
    return Response.json({ ok: true, simdi, tekrar: false, yok: [], baskaKasa: [] });
  }
  if (i.yol.startsWith('stok/')) return Response.json({ ok: true, simdi, tekrar: false });
  return new Response(null, { status: 404 });
}
const giden = (yol: string) => panel.istekler.filter((i) => i.yol === `stok/${yol}`);
/** Sayım ayrıntısı istekleri; bütün arşivi okuyan karşılaştırma ayrıdır (tests/stok-geri-getir.test.ts) */
const ayrintiIstekleri = () => giden('uygulananlar').filter((i) => i.q.has('belge'));
const gecisler = () => giden('gecis').map((i) => i.body as unknown as Gecis);
const stokYollari = () => panel.istekler.map((i) => i.yol).filter((y) => y.startsWith('stok/'));
const ret = (status: number, body: unknown = {}, headers: Record<string, string> = {}) => Response.json(body, { status, headers });

// ─── Kasa ───────────────────────────────────────────────────────────────────
let h: Harness;
let c: typeof import('../server/db/client');
let sb: typeof import('../server/sync/stok-belgesi');
let ds: typeof import('../server/sync/stok-devir');
let dv: typeof import('../server/services/stok-devir');
let bd: typeof import('../server/sync/baglanti-dagitim');
let ayar: typeof import('../server/lib/settings');
let net: typeof import('../server/lib/internet');
let sd: typeof import('../server/sync/sube-degisti');
let kasa = '';
/** Perakende kimliği → kasa ürünü. 1 ve 2 aynı ürün (2 stok koduyla); 8 kimliksiz (barkodla), 10 hizmet */
const u: Record<number, string> = {};
const KIMLIKSIZ_BARKOD = '6001234567920';

const iso = (ms: number) => new Date(ms).toISOString();
const kutu = (hedef = GECIS) => c.db.select().from(c.schema.outbox).where(eq(c.schema.outbox.target, hedef as typeof GECIS)).orderBy(c.schema.outbox.id).all();
const denetim = (action: string) => c.db.select().from(c.schema.auditLog).all().filter((r) => r.action === action);
const durum = () => ayar.getSyncState<Record<string, unknown>>('stok.belgeler') ?? {};
const uygulanan = (id: number) => c.db.select().from(c.schema.stockDocsApplied).all().find((b) => b.panelDocId === id)!;
const baglam = (fark = 0) => ({ sube: ayar.getSettings().branchId!, kasa, fark });
const kuyrugaYaz = (g: Parameters<typeof dv.gecisiKuyrugaYaz>[2], o: { fark?: number; now?: number } = {}) => c.tx((t) => dv.gecisiKuyrugaYaz(t, baglam(o.fark), g, o.now ?? Date.now()));
const gonder = () => sb.stokBelgeKuyrugunuGonder();
const soru = async () => {
  await bd.pullConnections();
  return sb.stokBelgeTuru({ neden: 'soru' });
};
/** Bekleyen kayıtların vakti geldi (saat ilerlemiş gibi) */
const vaktiGelsin = (hedef = GECIS) => c.db.update(c.schema.outbox).set({ nextAttemptAt: Date.now() - 1 }).where(and(eq(c.schema.outbox.target, hedef as typeof GECIS), isNull(c.schema.outbox.sentAt), isNull(c.schema.outbox.response))).run();
/** "Panelden belgeleri al", 30 saniyelik ara geçmiş gibi */
async function elle(): Promise<StokBelgeDurumuDTO> {
  ayar.setSyncState('stok.belgeler', { ...durum(), sonElle: 0 });
  return h.ok<StokBelgeDurumuDTO>('patron', 'POST', '/stock/belgeler/al');
}
const kart = () => h.ok<StokBelgeDurumuDTO>('patron', 'GET', '/stock/belgeler');

/** Uygulanmış belge, doğrudan (mesajın kurulması belgenin satırlarına bakmaz) */
function belgeEkle(id: number, o: { kind?: 'sayim' | 'mal_kabul'; at?: number; bildirildi?: boolean } = {}) {
  const at = o.at ?? 1_000_000 + id;
  c.db.insert(c.schema.stockDocsApplied).values({ panelDocId: id, kind: o.kind ?? 'mal_kabul', isaret: 1, appliedAt: at, egitim: true, sira: 0, reportedAt: o.bildirildi === false ? null : at, detail: o.kind === 'sayim' ? ({} as StokSayimAyrintisi) : null }).run();
}
/** Belgenin `uygulandi` bildirimi kutuda */
function bildirimEkle(id: number, o: { response?: Record<string, unknown>; uygulanmayan?: [number, string][]; tur?: 'uygulandi' | 'sonuc' | 'durum' } = {}) {
  const tur = o.tur ?? 'uygulandi';
  const govde = { v: 3, sube: 'marina', kasa, anahtar: `anahtar-${tur}-${id}`, belge: id, surum: 1, egitim: true, uygulanmayan: o.uygulanmayan ?? [] };
  c.db.insert(c.schema.outbox).values({ target: BELGE, kind: tur, dedupeKey: tur === 'sonuc' ? `sonuc:${id}:1` : `${tur}:${id}`, payload: { yol: tur, govde, ozet: { tur: 'mal_kabul' } }, createdAt: Date.now(), nextAttemptAt: o.response ? Date.now() + 365 * 86400_000 : Date.now(), response: o.response ?? null }).run();
}

beforeAll(async () => {
  h = await startApp();
  c = await import('../server/db/client');
  sb = await import('../server/sync/stok-belgesi');
  ds = await import('../server/sync/stok-devir');
  dv = await import('../server/services/stok-devir');
  bd = await import('../server/sync/baglanti-dagitim');
  ayar = await import('../server/lib/settings');
  net = await import('../server/lib/internet');
  sd = await import('../server/sync/sube-degisti');
  const { env } = await import('../server/env');
  Object.assign(env, { lafmaliyetUrl: PANEL, lafmaliyetToken: 'l'.repeat(40) });
  globalThis.fetch = sahtePanel as typeof fetch;
  const { profilHaber } = await import('../server/sync/panel-profil');
  expect(profilHaber(PERAKENDE_KE)).toBe('uygulandi');
  for (const [who, pin] of Object.entries(PINS)) await h.login(who, pin);
  kasa = sb.stokKasaKimligi();
  c.db.update(c.schema.products).set({ hidden: true }).run();
  const kat = c.db.select().from(c.schema.categories).all().find((x) => !x.extSource)!.id;
  const yeni = async (k: number, body: Record<string, unknown>) => {
    u[k] = (await h.ok<{ id: string }>('patron', 'POST', '/admin/products', { name: `Ürün ${k}`, categoryId: kat, kdvRate: 16, price: 1000, ...body })).id;
    if (k !== 8) c.db.update(c.schema.products).set({ extSource: 'panel', extId: `r${k}` }).where(eq(c.schema.products.id, u[k]!)).run();
  };
  await yeni(1, { sku: 'KOD-1' });
  u[2] = u[1]!;
  for (const k of [3, 4, 5, 6]) await yeni(k, {});
  await yeni(8, { barcode: KIMLIKSIZ_BARKOD });
  await yeni(10, { isService: true });
}, 60_000);
afterAll(() => {
  globalThis.fetch = gercekFetch;
  vi.restoreAllMocks();
  h?.cleanup();
});
beforeEach(async () => {
  Object.assign(panel, { v: 4, belgeler: [], arsiv: [], arsivSayfasi: 200, sube: 'marina', hata: null });
  ayar.updateSettings({ branchId: 'marina' });
  for (const tablo of [c.schema.outbox, c.schema.stockLocationBalances, c.schema.stockMoves, c.schema.stockBalances, c.schema.stockDocsApplied]) c.db.delete(tablo).run();
  c.db.delete(c.schema.syncState).where(eq(c.schema.syncState.key, 'stok.arsiv')).run();
  c.db.delete(c.schema.auditLog).run();
  net.noteReachable();
  await soru();
  panel.istekler = [];
});

describe('mesajın kurulması', () => {
  it('sınırlarda bölünür: tek an, ayrı anahtarlar; bildirimi ulaşmamış belgeler ve düzeltmeleri ilk parçada, her şey bir kez', () => {
    const ulasmamis = [1190, 1195];
    c.tx(() => {
      for (let id = 1; id <= 1200; id++) belgeEkle(id, { kind: id > 1100 ? 'sayim' : 'mal_kabul', bildirildi: !ulasmamis.includes(id) });
    });
    bildirimEkle(1190, { uygulanmayan: [[77, 'urun_yok']] });
    bildirimEkle(5, { uygulanmayan: [[78, 'hizmet']] });
    const duzeltmeler = Array.from({ length: 41_000 }, (_, i): [number, number, number, number] => [1101 + (i % 100), 1 + Math.floor(i / 100), i, -i]);
    const now = Date.now();
    expect(kuyrugaYaz({ neden: 'deneme_bitti', belgeler: Array.from({ length: 1200 }, (_, i) => i + 1), duzeltmeler }, { fark: 5 * DK, now })).toBe(kutu().length);
    const g = kutu().map((r) => (r.payload as { govde: Gecis }).govde);
    expect(g.length).toBeGreaterThan(2);
    for (const x of g) {
      expect(gecisSemasi.safeParse(x).success).toBe(true);
      expect(JSON.stringify(x).length).toBeLessThanOrEqual(1024 * 1024);
    }
    expect(new Set(g.map((x) => x.an))).toEqual(new Set([iso(now + 5 * DK)]));
    expect(new Set(g.map((x) => x.anahtar)).size).toBe(g.length);
    const belgeler = g.flatMap((x) => x.belgeler);
    expect(belgeler.map((b) => b[0]).sort((a, b) => a - b)).toEqual(Array.from({ length: 1200 }, (_, i) => i + 1));
    // Uygulama anı panel saatiyle; uygulanmayan satırlar yalnız bildirimi ulaşmamış belgede
    expect(g[0]!.belgeler.slice(0, 2)).toEqual([[1190, iso(1_001_190 + 5 * DK), [[77, 'urun_yok']]], [1195, iso(1_001_195 + 5 * DK), []]]);
    expect(belgeler.find((b) => b[0] === 5)![2]).toEqual([]);
    expect(g[0]!.duzeltmeler.filter((d) => ulasmamis.includes(d[0]))).toHaveLength(820);
    const anahtar = (d: readonly number[]) => d.join(':');
    expect(new Set(g.flatMap((x) => x.duzeltmeler).map(anahtar))).toEqual(new Set(duzeltmeler.map(anahtar)));
    expect(g.flatMap((x) => x.duzeltmeler)).toHaveLength(41_000);
  });

  it('boy sınırı da böler', () => {
    const uzun = Array.from({ length: 19_000 }, (_, i): [number, number, number, number] => [2_000_000_000 + i, 2_000_000_000, -2_000_000_000, -2_000_000_000]);
    const uygulanmayan = Array.from({ length: 9_000 }, (_, i): [number, 'urun_yok'] => [2_000_000_000 + i, 'urun_yok']);
    const p = dv.gecisiBol(Array.from({ length: 5 }, (_, i) => [i + 1, iso(0), uygulanmayan]), uzun);
    expect(p.length).toBeGreaterThan(1);
    for (const x of p) expect(JSON.stringify(x).length).toBeLessThan(1_000_000);
    expect(p.flatMap((x) => x.belgeler)).toHaveLength(5);
    expect(p.flatMap((x) => x.duzeltmeler)).toEqual(uzun);
  });

  it('gün silinince belge gitmez; sayım olmayan ya da uygulanmamış belgenin düzeltmesi yazılmaz; an öncekinden hep sonra', () => {
    belgeEkle(1);
    belgeEkle(2, { kind: 'sayim' });
    const now = Date.now();
    expect(kuyrugaYaz({ neden: 'gun_silindi', belgeler: [2], duzeltmeler: [[1, 3, 1, 1], [99, 3, 1, 1]] }, { now })).toBe(0);
    expect(kuyrugaYaz({ neden: 'gun_silindi', belgeler: [1, 2], duzeltmeler: [[1, 3, 1, 1], [2, 3, 7, -2]] }, { now })).toBe(1);
    // Kasanın saati geri alınmış olsa da sonraki mesajın anı sonradır; boş deneme bitişi de bir mesajdır
    expect(kuyrugaYaz({ neden: 'deneme_bitti', belgeler: [], duzeltmeler: [] }, { now: now - 60 * DK })).toBe(1);
    const [a, b] = kutu().map((r) => (r.payload as { govde: Gecis }).govde);
    expect([a!.belgeler, a!.duzeltmeler, a!.an]).toEqual([[], [[2, 3, 7, -2]], iso(now)]);
    expect(b!.an).toBe(iso(now + 1));
  });

  it('ortak örnekteki mesajla aynı biçim', () => {
    const ornek = (JSON.parse(readFileSync(new URL('./fixtures/stok-belgesi-panel.json', import.meta.url), 'utf8')) as { gecis: Gecis }).gecis;
    expect(gecisSemasi.safeParse(ornek).success).toBe(true);
    for (const [id, an] of ornek.belgeler) belgeEkle(id, { kind: id === 14 ? 'sayim' : 'mal_kabul', at: Date.parse(an) });
    kuyrugaYaz({ neden: ornek.neden, belgeler: ornek.belgeler.map((b) => b[0]), duzeltmeler: ornek.duzeltmeler }, { now: Date.parse(ornek.an) });
    const g = (kutu()[0]!.payload as { govde: Gecis }).govde;
    const sirali = (x: Gecis) => ({ ...x, anahtar: '', kasa: '', duzeltmeler: [...x.duzeltmeler].sort((a, b) => a[1] - b[1]) });
    expect(sirali(g)).toEqual(sirali(ornek));
  });
});

describe('gönderim sırası', () => {
  /** Üç ayrı mesaj: gün silme, deneme bitişi, geri getirme */
  function ucMesaj() {
    for (const id of [1, 2, 3]) belgeEkle(id, { kind: 'sayim' });
    kuyrugaYaz({ neden: 'gun_silindi', belgeler: [], duzeltmeler: [[1, 3, 5, 0]] });
    kuyrugaYaz({ neden: 'deneme_bitti', belgeler: [1, 2], duzeltmeler: [[2, 3, 6, 1]] });
    kuyrugaYaz({ neden: 'geri_yukle', belgeler: [3], duzeltmeler: [] });
  }
  const nedenler = () => gecisler().map((g) => g.neden);

  it('önce bekleyen uygulandı bildirimleri, sonra mesajlar yazıldıkları sırayla; hepsi bir kez', async () => {
    ucMesaj();
    bildirimEkle(1);
    bildirimEkle(2);
    expect(await gonder()).toEqual({ sent: 5, failed: 0 });
    expect(stokYollari()).toEqual(['stok/belge/uygulandi', 'stok/belge/uygulandi', 'stok/gecis', 'stok/gecis', 'stok/gecis']);
    expect(nedenler()).toEqual(['gun_silindi', 'deneme_bitti', 'geri_yukle']);
    expect(giden('gecis').every((i) => i.q.get('sube') === 'marina')).toBe(true);
    await gonder();
    expect(gecisler()).toHaveLength(3);
    expect((await kart()).devir).toBeUndefined();
  });

  it('gitmeyen uygulandı bildirimi mesajı bekletir, nedeni kartta yazar', async () => {
    ucMesaj();
    bildirimEkle(1);
    panel.hata = (i) => (i.yol === 'stok/belge/uygulandi' ? ret(500) : null);
    await gonder();
    vaktiGelsin();
    await gonder();
    expect(gecisler()).toHaveLength(0);
    const { devir } = await kart();
    expect(devir).toMatchObject({ bekleyen: 3, reddedildi: false, yok: [], baskaKasa: [] });
    expect(devir!.hata).toContain('HTTP 500');
    // Panelin kalıcı reddettiği bildirim beklenmez: belgeyi mesajın kendisi taşır
    panel.hata = (i) => (i.yol === 'stok/belge/uygulandi' ? ret(400, { error: 'invalid', field: 'an' }) : null);
    vaktiGelsin(BELGE);
    await gonder();
    expect(nedenler()).toEqual(['gun_silindi', 'deneme_bitti', 'geri_yukle']);
  });

  it('başarısız mesaj sonrakileri bekletir; yanıtlar ters sırada bozulsa da sıra bozulmaz', async () => {
    ucMesaj();
    // Baştaki gitmezken sonrakiler gidebilirdi: hiçbiri denenmez
    panel.hata = (i) => (i.yol === 'stok/gecis' && i.body!.neden === 'gun_silindi' ? ret(502) : null);
    for (let n = 0; n < 3; n++) {
      vaktiGelsin();
      await gonder();
    }
    // Vakti gelmeden de denenmez
    await gonder();
    expect(nedenler()).toEqual(['gun_silindi', 'gun_silindi', 'gun_silindi']);
    panel.istekler = [];
    panel.hata = (i) => (i.yol === 'stok/gecis' && i.body!.neden === 'deneme_bitti' ? 'ag' : null);
    vaktiGelsin();
    await gonder();
    expect(nedenler()).toEqual(['gun_silindi', 'deneme_bitti']);
    panel.hata = null;
    net.noteReachable();
    vaktiGelsin();
    await gonder();
    expect(nedenler()).toEqual(['gun_silindi', 'deneme_bitti', 'deneme_bitti', 'geri_yukle']);
    expect(kutu().every((r) => r.sentAt != null)).toBe(true);
  });

  it('yanıtı kaybolan mesaj (kasa o anda kapandı) aynı gövdeyle yeniden gider; internet yokken hiç denenmez', async () => {
    ucMesaj();
    let ilk = true;
    panel.hata = (i) => (i.yol === 'stok/gecis' && ilk ? ((ilk = false), 'ag') : null);
    await gonder();
    expect(net.internetState().state).toBe('yok');
    vaktiGelsin();
    await gonder();
    expect(gecisler()).toHaveLength(1);
    // Kasa yeniden açıldı: durum yalnız veritabanındadır
    net.noteReachable();
    await gonder();
    expect(gecisler()).toHaveLength(4);
    expect(gecisler()[1]).toEqual(gecisler()[0]);
  });

  it('panel seviye 4\'ten 3\'e inerse mesaj istek atmadan bekler, 4 olunca gider', async () => {
    ucMesaj();
    panel.v = 3;
    await soru();
    await gonder();
    await elle();
    expect(gecisler()).toHaveLength(0);
    expect(giden('uygulananlar')).toHaveLength(0);
    expect((await kart()).devir).toMatchObject({ bekleyen: 3, hata: null });
    panel.v = 4;
    await soru();
    expect(nedenler()).toEqual(['gun_silindi', 'deneme_bitti', 'geri_yukle']);
  });

  it.each([[400, { error: 'invalid', field: 'duzeltmeler' }], [413, { error: 'too_large' }]])('%i: mesaj düşmez, günde bir denenir, kart kırmızı; "Panelden belgeleri al" hemen dener', async (kod, govde) => {
    ucMesaj();
    panel.hata = (i) => (i.yol === 'stok/gecis' ? ret(kod, govde) : null);
    await gonder();
    await gonder();
    expect(gecisler()).toHaveLength(1);
    const kalan = kutu()[0]!.nextAttemptAt - Date.now();
    expect(kalan).toBeGreaterThan(23 * 3600_000);
    expect(kalan).toBeLessThanOrEqual(24 * 3600_000);
    expect((await kart()).devir).toMatchObject({ bekleyen: 3, reddedildi: true });
    expect((await elle()).devir).toMatchObject({ reddedildi: true });
    expect(gecisler()).toHaveLength(2);
    // Denetim kaydı ilk retteki; ağ hatası reddi kaldırmaz
    expect(denetim('stok.gecis_reddedildi')).toHaveLength(1);
    panel.hata = (i) => (i.yol === 'stok/gecis' ? ret(500) : null);
    expect((await elle()).devir).toMatchObject({ reddedildi: true });
    panel.hata = null;
    expect((await elle()).devir).toBeUndefined();
    expect(nedenler().slice(-3)).toEqual(['gun_silindi', 'deneme_bitti', 'geri_yukle']);
  });

  it('401, 404, 409 ve 503 saatte bir; panelin çok istek yanıtını düğme kısaltmaz', async () => {
    ucMesaj();
    for (const kod of [401, 404, 409, 503]) {
      panel.hata = (i) => (i.yol === 'stok/gecis' ? ret(kod) : null);
      vaktiGelsin();
      await gonder();
      const kalan = kutu()[0]!.nextAttemptAt - Date.now();
      expect(kalan, String(kod)).toBeGreaterThan(59 * DK);
      expect(kalan, String(kod)).toBeLessThanOrEqual(60 * DK);
    }
    panel.hata = (i) => (i.yol === 'stok/gecis' ? ret(429, {}, { 'retry-after': '300' }) : null);
    vaktiGelsin();
    await gonder();
    const once = gecisler().length;
    panel.hata = null;
    await elle();
    expect(gecisler()).toHaveLength(once);
    expect(kutu()[0]!.response).toBeNull();
  });
});

describe('kasanın saati ileriyken', () => {
  const YIL = 365 * 86400_000;
  const uc = () => [1, 2, 3].forEach((id) => belgeEkle(id, { kind: 'sayim' }));

  it('yazılan mesaj saat düzelince hemen denenir; panel anı reddedince aynı devrin parçaları tek yeni anla, sonrakiler ondan sonra gider', async () => {
    uc();
    kuyrugaYaz({ neden: 'gun_silindi', belgeler: [], duzeltmeler: [[1, 3, 5, 0]] });
    await gonder();
    const onceki = Date.parse(gecisler()[0]!.an);
    c.tx(() => {
      for (let id = 100; id < 700; id++) belgeEkle(id);
    });
    const ileri = Date.now() + YIL;
    expect(kuyrugaYaz({ neden: 'deneme_bitti', belgeler: Array.from({ length: 600 }, (_, i) => 100 + i), duzeltmeler: [] }, { now: ileri })).toBe(2);
    // Saat düzeldikten sonra yazılan mesajın anı da öncekinden sonradır
    kuyrugaYaz({ neden: 'gun_silindi', belgeler: [], duzeltmeler: [[2, 3, 6, 1]] });
    const eskiler = kutu().filter((r) => r.sentAt == null).map((r) => (r.payload as { govde: Gecis }).govde);
    expect(Date.parse(eskiler[2]!.an)).toBe(ileri + 1);
    panel.istekler = [];
    expect(await gonder()).toEqual({ sent: 3, failed: 0 });
    // Reddedilen deneme, panelin saati, üç mesaj
    expect(stokYollari()).toEqual(['stok/gecis', 'stok/uygulananlar', 'stok/gecis', 'stok/gecis', 'stok/gecis']);
    const [, a, b, son] = gecisler();
    expect(a!.an).toBe(b!.an);
    expect(Date.parse(a!.an)).toBeGreaterThan(onceki);
    expect(Math.abs(Date.parse(a!.an) - Date.now())).toBeLessThan(DK);
    expect(Date.parse(son!.an)).toBeGreaterThan(Date.parse(a!.an));
    expect(new Set([...eskiler, a!, b!, son!].map((g) => g.anahtar)).size).toBe(6);
    // Anı ve anahtarı dışında mesaj aynıdır
    expect([a, b, son].map((g) => ({ ...g, an: '', anahtar: '' }))).toEqual(eskiler.map((g) => ({ ...g, an: '', anahtar: '' })));
    expect((await kart()).devir).toBeUndefined();
    expect(denetim('stok.gecis_reddedildi')).toHaveLength(0);
  });

  it('panelin saati öğrenilemezse mesaj günde bir denenir; kart ve denetim kaydı saati söyler, düğme çözer', async () => {
    uc();
    kuyrugaYaz({ neden: 'deneme_bitti', belgeler: [1], duzeltmeler: [] }, { now: Date.now() + YIL });
    panel.hata = (i) => (i.yol === 'stok/uygulananlar' ? ret(500) : null);
    await gonder();
    await gonder();
    expect(gecisler()).toHaveLength(1);
    const { devir } = await kart();
    expect(devir).toMatchObject({ bekleyen: 1, reddedildi: true });
    expect(devir!.hata).toContain('saati denetleyin');
    expect(denetim('stok.gecis_reddedildi').map((r) => r.message)).toEqual([expect.stringContaining('saati denetleyin')]);
    panel.hata = null;
    expect((await elle()).devir).toBeUndefined();
  });

  it('en uzun beklemeden de sonraya kalmış kayıt, `uygulandi` bildirimi ve liste beklemez; olağan bekleme sürer', async () => {
    uc();
    kuyrugaYaz({ neden: 'deneme_bitti', belgeler: [1], duzeltmeler: [] });
    bildirimEkle(1);
    const bekleyecek = (hedef: string, ms: number) => c.db.update(c.schema.outbox).set({ attempts: 3, nextAttemptAt: Date.now() + ms }).where(eq(c.schema.outbox.target, hedef as typeof GECIS)).run();
    bekleyecek(BELGE, YIL);
    bekleyecek(GECIS, 23 * 60 * DK);
    await gonder();
    expect(stokYollari()).toEqual(['stok/belge/uygulandi']);
    bekleyecek(GECIS, YIL);
    await gonder();
    expect(gecisler()).toHaveLength(1);
    // Düğmenin ve panelin çok istek yanıtının süresi de
    const ileri = Date.now() + YIL;
    ayar.setSyncState('stok.belgeler', { ...durum(), sonElle: ileri, hataTuru: 'hiz', sonraki: ileri });
    expect((await kart()).elleKalan).toBe(0);
    expect((await h.ok<StokBelgeDurumuDTO>('patron', 'POST', '/stock/belgeler/al')).hata).toBeNull();
  });
});

describe('kasanın şubesi değişince', () => {
  const subeyiYap = (sube: string) => {
    const onceki = ayar.getSettings().branchId;
    ayar.updateSettings({ branchId: sube });
    sd.subeDegisti(onceki);
  };

  it('eski şubenin mesajı ve bildirimi ne gider ne yenisini bekletir; kartta ve denetimde durur, şube geri alınınca gider', async () => {
    belgeEkle(1, { bildirildi: false });
    belgeEkle(2);
    bildirimEkle(1);
    kuyrugaYaz({ neden: 'deneme_bitti', belgeler: [1], duzeltmeler: [] });
    subeyiYap('tuzla');
    panel.sube = 'tuzla';
    kuyrugaYaz({ neden: 'geri_yukle', belgeler: [2], duzeltmeler: [] });
    expect(await gonder()).toEqual({ sent: 1, failed: 0 });
    await elle();
    expect(gecisler().map((g) => [g.sube, g.neden])).toEqual([['tuzla', 'geri_yukle']]);
    expect(giden('belge/uygulandi')).toHaveLength(0);
    const d = await kart();
    expect(d.devir).toEqual({ bekleyen: 0, hata: null, reddedildi: false, yok: [], baskaKasa: [], oncekiSube: { sayi: 1, subeler: ['marina'] } });
    expect(d.gidecek).toBe(0);
    expect(denetim('stok.gecis_onceki_sube').map((r) => r.data)).toEqual([{ sayi: 2, subeler: ['marina'] }]);
    subeyiYap('marina');
    panel.sube = 'marina';
    await gonder();
    expect(gecisler().at(-1)).toMatchObject({ sube: 'marina', neden: 'deneme_bitti' });
    expect(giden('belge/uygulandi')).toHaveLength(1);
    expect((await kart()).devir).toBeUndefined();
    expect(denetim('stok.gecis_onceki_sube')).toHaveLength(1);
  });

  it('panel kasayı başka şubenin sayarsa kart kırmızı, denetim kaydı bir kez, saatte bir denenir', async () => {
    belgeEkle(1);
    kuyrugaYaz({ neden: 'deneme_bitti', belgeler: [1], duzeltmeler: [] });
    panel.sube = 'tuzla';
    await gonder();
    await gonder();
    expect(gecisler()).toHaveLength(1);
    expect((await kart()).devir).toMatchObject({ bekleyen: 1, reddedildi: false, yanlisSube: true, hata: expect.stringMatching(/"tuzla".*"marina"/) });
    vaktiGelsin();
    panel.hata = (i) => (i.yol === 'stok/gecis' ? ret(500) : null);
    c.db.update(c.schema.outbox).set({ nextAttemptAt: 1 }).run();
    await gonder();
    expect((await kart()).devir).toMatchObject({ yanlisSube: true });
    panel.hata = null;
    c.db.update(c.schema.outbox).set({ nextAttemptAt: 1 }).run();
    await gonder();
    expect(denetim('stok.gecis_sube')).toHaveLength(1);
    panel.sube = 'marina';
    expect((await elle()).devir).toBeUndefined();
  });
});

describe('panelin işlemediği belgeler', () => {
  it('reddedilen bildirimi mesajla taşınan belge bildirilmiş sayılır; panelin işlemediği belgeninki açık kalır', async () => {
    for (const id of [1, 2]) {
      belgeEkle(id, { bildirildi: false });
      bildirimEkle(id, { response: { reddedildi: true }, uygulanmayan: [[77, 'urun_yok']] });
    }
    panel.hata = (i) => (i.yol === 'stok/gecis' ? ret(200, { ok: true, simdi: iso(Date.now()), tekrar: false, yok: [2], baskaKasa: [] }) : null);
    kuyrugaYaz({ neden: 'deneme_bitti', belgeler: [1, 2], duzeltmeler: [] });
    await gonder();
    const bildirildi = async () => Object.fromEntries((await kart()).uygulananlar.map((x) => [x.belge, x.bildirildi]));
    expect(await bildirildi()).toEqual({ 1: true, 2: false });
    expect(kutu(BELGE).map((r) => [r.dedupeKey, r.sentAt != null])).toEqual([['uygulandi:1', true], ['uygulandi:2', false]]);
    // Sonraki mesaj onu yeniden "ulaşmamış" saymaz
    panel.hata = null;
    kuyrugaYaz({ neden: 'geri_yukle', belgeler: [1, 2], duzeltmeler: [] });
    await gonder();
    expect(gecisler().at(-1)!.belgeler.map((b) => [b[0], b[2].length])).toEqual([[2, 1], [1, 0]]);
    expect(await bildirildi()).toEqual({ 1: true, 2: true });
  });

  it('kartta numarasıyla ve denetim kaydında; sonraki mesaj beklemez; düğme yalnız onları yeniden sorar', async () => {
    for (const id of [1, 2, 3]) belgeEkle(id, { kind: 'sayim' });
    kuyrugaYaz({ neden: 'deneme_bitti', belgeler: [1, 2, 3], duzeltmeler: [[1, 5, 4, 1], [2, 5, 4, 1], [3, 5, 4, 1]] });
    kuyrugaYaz({ neden: 'gun_silindi', belgeler: [], duzeltmeler: [[1, 5, 3, 2]] });
    let yok = [2];
    panel.hata = (i) => (i.yol === 'stok/gecis' && i.body!.neden !== 'gun_silindi' ? ret(200, { ok: true, simdi: iso(Date.now()), tekrar: false, yok, baskaKasa: [3] }) : null);
    await gonder();
    expect(gecisler()).toHaveLength(2);
    expect((await kart()).devir).toEqual({ bekleyen: 0, hata: null, reddedildi: false, yok: [2], baskaKasa: [3] });
    expect(denetim('stok.gecis_eksik')).toHaveLength(1);
    expect(denetim('stok.gecis_eksik')[0]!.message).toMatch(/#2.*#3/);
    // Aynı sorun yeniden gelince ikinci denetim kaydı yok
    const ilk = gecisler()[0]!;
    expect((await elle()).devir).toMatchObject({ yok: [2], baskaKasa: [3] });
    const yeni = gecisler().at(-1)!;
    expect(yeni).toEqual({ ...ilk, anahtar: yeni.anahtar, neden: 'geri_yukle', belgeler: ilk.belgeler.filter((b) => b[0] > 1), duzeltmeler: ilk.duzeltmeler.filter((d) => d[0] > 1) });
    expect(yeni.anahtar).not.toBe(ilk.anahtar);
    expect(denetim('stok.gecis_eksik')).toHaveLength(1);
    // Yanıt gelene dek uyarı kalır
    const olagan = panel.hata;
    panel.hata = (i) => (i.yol === 'stok/gecis' ? ret(500) : null);
    expect((await elle()).devir).toMatchObject({ bekleyen: 1, yok: [2], baskaKasa: [3] });
    panel.hata = olagan;
    yok = [];
    expect((await elle()).devir).toMatchObject({ bekleyen: 0, yok: [], baskaKasa: [3] });
    panel.hata = null;
    expect((await elle()).devir).toBeUndefined();
    const n = gecisler().length;
    await elle();
    expect(gecisler()).toHaveLength(n);
  });
});

describe('önceki sürüme dönüş (0.105)', () => {
  it('eski gönderici yeni hedefe dokunmaz: mesaj, günler sonra yeni sürüm gelince olduğu gibi gider', async () => {
    belgeEkle(1);
    bildirimEkle(1);
    kuyrugaYaz({ neden: 'deneme_bitti', belgeler: [1], duzeltmeler: [] });
    const once = kutu();
    const now = Date.now() + 100 * 86400_000;
    const gidenler = c.tx((t) => {
      const g = eskiGonder(t, now);
      eskiTemizlik(t, now);
      eskiInternetDonusu(t, now);
      eskiDenemeBitisi(t);
      return g;
    });
    // Eski sürüm kendi bildirimini gönderir, yeni mesajı ne görür ne kapatır
    expect(gidenler).toEqual(kutu(BELGE).map((r) => r.id));
    expect(kutu()).toEqual(once);
    // Aynı kayıt eski hedefte olsaydı bir yıl bekletilirdi
    c.db.insert(c.schema.outbox).values({ target: BELGE, kind: 'gecis', dedupeKey: 'x', payload: once[0]!.payload, createdAt: 1, nextAttemptAt: 1 }).run();
    c.tx((t) => eskiGonder(t, now));
    expect(kutu(BELGE).at(-1)!.nextAttemptAt).toBeGreaterThan(now + 364 * 86400_000);
    c.db.delete(c.schema.outbox).where(eq(c.schema.outbox.dedupeKey, 'x')).run();
    await gonder();
    expect(gecisler()).toEqual([(once[0]!.payload as { govde: Gecis }).govde]);
  });
});

// ─── Gerçek belgelerle ──────────────────────────────────────────────────────

const liste = async (...belgeler: unknown[]) => {
  panel.belgeler = belgeler;
  panel.isaret++;
  await soru();
  await gonder();
};
const kod = (k: number) => [k === 8 ? KIMLIKSIZ_BARKOD : null, k === 2 ? 'KOD-1' : null];
const kabul = (id: number, satirlar: [number, number][], o: { depo?: number } = {}) => ({
  id, surum: 1, tur: 'mal_kabul', durum: 'onaylandi', onaylandi: iso(Date.now() - 60 * DK), onaylayan: 'Onaylayan', ...(o.depo ? { depo: o.depo } : {}), satirlar: satirlar.map(([k, n]) => [k, ...kod(k), n]),
});
let saat = Date.now() - 40 * DK;
interface SayimAyari { depo?: number; bolum?: number[]; sifirla?: boolean; red?: number[] }
const bitenSayim = (id: number, satirlar: [number, number][], o: SayimAyari = {}) => {
  const t = (saat += DK);
  const ortak = { id, tur: 'sayim', kapsam: o.bolum ? 'bolum' : 'tam', ...(o.bolum ? { kapsamUrunler: o.bolum } : {}), acilis: false, bitti: iso(t + DK / 2), ...(o.depo ? { depo: o.depo } : {}) };
  return { ortak, t, kasada: { ...ortak, surum: 1, durum: 'kasada', satirlar: satirlar.map(([k, n], i) => [k, ...kod(k), n, t + i * 1000, t + i * 1000]) } };
};
/** Sayımı bitirir, kasanın sonucuyla onaylar, kasa uygular; panelin arşivdeki biçimini döner */
async function say(id: number, satirlar: [number, number][], o: SayimAyari = {}): Promise<Record<string, unknown>> {
  const { ortak, t, kasada } = bitenSayim(id, satirlar, o);
  await liste(kasada);
  const sonuc = giden('belge/sonuc').at(-1)!.body as { belge: number; satirlar: number[][]; sayilmayanlar: [number, number][]; kasadaYok: number[] };
  expect(sonuc.belge).toBe(id);
  const fark = new Map(sonuc.satirlar.map((s) => [s[0], s[2]]));
  const onayli = {
    ...ortak, surum: 2, durum: 'onaylandi', onaylandi: iso(Date.now()), onaylayan: 'Onaylayan', egitim: ayar.trainingMode(), sayilmayanlar: o.sifirla ? 'sifirla' : 'degistirme',
    satirlar: satirlar.flatMap(([k, n], i) => (o.red?.includes(k) ? [] : [[k, ...kod(k), n, t + i * 1000, fark.get(k) ?? 0]])),
    ...(o.sifirla ? { sifirla: sonuc.sayilmayanlar.map(([k, n]) => [k, ...kod(k), n]) } : {}),
  };
  await liste(onayli);
  const g = giden('belge/uygulandi').at(-1)!.body as { belge: number; an: string; uygulanmayan: unknown[] };
  expect(g.belge).toBe(id);
  return { ...onayli, durum: 'uygulandi', uygulandi: g.an, reddedilen: satirlar.filter(([k]) => o.red?.includes(k)).map(([k, n]) => [k, ...kod(k), n]), uygulanmayan: g.uygulanmayan };
}
const ayrintisizYap = (...ids: number[]) => ids.forEach((id) => c.db.update(c.schema.stockDocsApplied).set({ detail: null }).where(eq(c.schema.stockDocsApplied.panelDocId, id)).run());
const stokTablolari = () => {
  const d = c.db.select().from(c.schema.stockDocsApplied).all().map((b) => ({ ...b, detail: null }));
  return JSON.stringify([c.db.select().from(c.schema.stockMoves).all(), c.db.select().from(c.schema.stockBalances).all(), c.db.select().from(c.schema.stockLocationBalances).all(), d]);
};

describe('eski sayımların ayrıntısı arşivden', () => {
  const urunler = (l: string[]) => l.filter((id) => Object.values(u).includes(id)).sort();

  it('kasanın kendi yazdığı ayrıntıya eşdeğer; hareket, bakiye ve belge değişmez; kaynağı panel', async () => {
    await liste(kabul(1, [[1, 10], [3, 20], [4, 5], [5, 7], [8, 3]]), kabul(2, [[3, 6], [6, 2]], { depo: DEPO }));
    const arsiv = [
      await say(11, [[1, 6], [2, 3], [3, 19], [4, 1], [77, 2], [10, 1]], { sifirla: true, red: [2, 4, 77] }),
      await say(12, [[3, 18]], { bolum: [3, 4, 99] }),
      await say(13, [[3, 5]], { depo: DEPO, sifirla: true }),
    ];
    const kendisi = new Map([11, 12, 13].map((id) => [id, uygulanan(id).detail!]));
    ayrintisizYap(11, 12, 13);
    const once = stokTablolari();
    panel.arsiv = arsiv;
    panel.arsivSayfasi = 2;
    panel.istekler = [];
    await soru();
    // Kimlikle, sayfa sayfa, seviye 4'te
    expect(ayrintiIstekleri().map((i) => [i.q.get('belge'), i.q.get('v'), i.q.get('kasa'), i.q.get('sube'), i.q.get('devam')])).toEqual([['11,12,13', '4', kasa, 'marina', null], ['11,12,13', '4', kasa, 'marina', '2']]);
    expect(stokTablolari()).toBe(once);
    for (const [id, k] of kendisi) {
      const p = uygulanan(id).detail!;
      expect(p.kaynak, String(id)).toBe('panel');
      // Panel reddedilen satırın adedini her zaman, ilk okutmasını hiç söylemez
      const red = (a: StokSayimAyrintisi) => a.reddedilen!.map((r) => [r[0], r[1]]).sort();
      expect(red(p)).toEqual(red(k));
      expect(p.reddedilen!.every((r) => typeof r[2] === 'number' && r[3] === null)).toBe(true);
      expect(urunler(p.disarida)).toEqual(urunler(k.disarida));
      const kalan = ({ kaynak: _k, reddedilen: _r, disarida: _d, bitti: _b, satirlar, ...x }: StokSayimAyrintisi) => ({ ...x, satirlar: satirlar.map((s) => s.slice(0, 3)) });
      expect(kalan(p)).toEqual(kalan(k));
      // Anlar iki ayrı yanıtta ölçülen saat farkıyla: aralarında ölçümün oynaması kalır
      const anlar = (a: StokSayimAyrintisi) => [a.bitti, ...a.satirlar.map((s) => s[3])];
      anlar(p).forEach((an, i) => expect(Math.abs(an - anlar(k)[i]!)).toBeLessThan(2000));
    }
    // Eksik kalmadı: bir daha sorulmaz
    panel.istekler = [];
    await soru();
    await elle();
    expect(ayrintiIstekleri()).toHaveLength(0);
    expect(ds.eksikAyrintilar()).toEqual({ cevapsiz: [], yok: [] });
  });

  it('bugünkü katalogda karşılığı olmayan satırın ürünü boş; okunamayan reddedilen listesi "bilinmiyor"', async () => {
    await liste(kabul(1, [[3, 20], [4, 5]]));
    const a = await say(11, [[3, 19], [4, 4]]);
    ayrintisizYap(11);
    panel.arsiv = [{ ...a, reddedilen: undefined }];
    c.db.update(c.schema.products).set({ extId: 'r400' }).where(eq(c.schema.products.id, u[4]!)).run();
    await soru();
    c.db.update(c.schema.products).set({ extId: 'r4' }).where(eq(c.schema.products.id, u[4]!)).run();
    const d = uygulanan(11).detail!;
    expect(d.satirlar.map((r) => r.slice(0, 3))).toEqual([[3, u[3], 19], [4, null, 4]]);
    expect(d.reddedilen).toBeNull();
  });

  it('panelde olmayan ya da başka sürümü onaylı sayıma "yok" cevabı saklanır; yalnız düğme ve yeni bağlantı yeniden sorar', async () => {
    await liste(kabul(1, [[3, 20]]));
    const a = await say(11, [[3, 19]]);
    await say(12, [[3, 18]]);
    ayrintisizYap(11, 12);
    expect(ds.eksikAyrintilar()).toEqual({ cevapsiz: [11, 12], yok: [] });
    panel.arsiv = [{ ...a, durum: 'onaylandi', surum: 9, uygulandi: undefined }];
    panel.istekler = [];
    await soru();
    expect(ds.eksikAyrintilar()).toEqual({ cevapsiz: [], yok: [11, 12] });
    expect(uygulanan(11).detail).toBeNull();
    await soru();
    expect(ayrintiIstekleri()).toHaveLength(1);
    panel.arsiv = [a];
    await elle();
    expect(ayrintiIstekleri()).toHaveLength(2);
    expect(uygulanan(11).detail!.kaynak).toBe('panel');
    expect(ds.eksikAyrintilar()).toEqual({ cevapsiz: [], yok: [12] });
    // Başka bağlantının cevabı bu bağlantının cevabı değildir
    ayar.setSyncState('stok.arsiv', { baglanti: 'baska', yok: [12] });
    await soru();
    expect(ayrintiIstekleri()).toHaveLength(3);
  });

  it('bekleyen bildirimler arşivden önce gider; hata cevap sayılmaz, bekleme dolmadan yeniden sorulmaz', async () => {
    await liste(kabul(1, [[3, 20]]));
    const a = await say(11, [[3, 19]]);
    ayrintisizYap(11);
    bildirimEkle(500);
    panel.arsiv = [a];
    panel.istekler = [];
    panel.hata = (i) => (i.yol === 'stok/uygulananlar' ? ret(429, {}, { 'retry-after': '120' }) : null);
    await soru();
    expect(stokYollari()).toEqual(['stok/belge/uygulandi', 'stok/uygulananlar']);
    expect(ds.eksikAyrintilar().cevapsiz).toEqual([11]);
    panel.hata = null;
    await soru();
    await elle();
    expect(ayrintiIstekleri()).toHaveLength(1);
    // Düğme, çok istek yanıtı dışındaki beklemeyi aşar
    panel.hata = (i) => (i.yol === 'stok/uygulananlar' ? ret(500) : null);
    ayar.setSyncState('stok.arsiv', { ...ayar.getSyncState<object>('stok.arsiv'), sonraki: 0, hiz: false });
    await soru();
    panel.hata = null;
    await soru();
    expect(ayrintiIstekleri()).toHaveLength(2);
    await elle();
    expect(uygulanan(11).detail).not.toBeNull();
  });

  it('alınamayan ayrıntının nedeni ve cevapsız sayım sayısı durumda yazar; beklerken de durur, alınınca kalkar', async () => {
    await liste(kabul(1, [[3, 20]]));
    const a = await say(11, [[3, 19]]);
    ayrintisizYap(11);
    panel.arsiv = [a];
    panel.hata = (i) => (i.yol === 'stok/uygulananlar' ? ret(500) : null);
    expect(await elle()).toMatchObject({ hata: null, arsiv: { sayi: 1, hata: expect.stringContaining('HTTP 500') } });
    panel.hata = (i) => (i.yol === 'stok/uygulananlar' ? ret(429, {}, { 'retry-after': '120' }) : null);
    await elle();
    panel.hata = null;
    // Panelin istediği süre dolmadan istek yok, neden yine yazar
    expect(await elle()).toMatchObject({ arsiv: { sayi: 1, hata: ds.HIZ_METNI } });
    // Süre saat ileriyken yazıldıysa beklenmez
    ayar.setSyncState('stok.arsiv', { ...ayar.getSyncState<object>('stok.arsiv'), sonraki: Date.now() + 365 * 86400_000 });
    expect((await elle()).arsiv).toBeUndefined();
    expect(uygulanan(11).detail).not.toBeNull();
  });

  it('altından gün silinmiş sayımda dışarıda kalanlar defterden okunmaz; kimlik istemeden bütün arşiv sayfalanır', async () => {
    // Sayımdan önceki bir satışın hareketi silinmiş: numarası eksik
    const satis = c.db.insert(c.schema.stockMoves).values({ productId: u[3]!, qty: -1, type: 'satis', ref: 'ornek', at: Date.now() }).returning().get();
    c.db.delete(c.schema.stockMoves).where(eq(c.schema.stockMoves.id, satis.id)).run();
    await liste(kabul(1, [[3, 20], [5, 7]]));
    // 5 sayım günü kasada bağlı değildi: sonuçta yok, adedi duruyor
    c.db.update(c.schema.products).set({ extId: null, extSource: null }).where(eq(c.schema.products.id, u[5]!)).run();
    const a = await say(11, [[3, 19]], { sifirla: true });
    c.db.update(c.schema.products).set({ extSource: 'panel', extId: 'r5' }).where(eq(c.schema.products.id, u[5]!)).run();
    ayrintisizYap(11);
    panel.arsiv = [a];
    await soru();
    expect(uygulanan(11).detail!.disarida).toContain(u[5]);
    ayrintisizYap(11);
    c.db.insert(c.schema.auditLog).values({ at: Date.now() + 1000, action: 'day.delete', severity: 'uyari', message: 'x' }).run();
    await soru();
    expect(uygulanan(11).detail!.disarida).not.toContain(u[5]);
    panel.arsiv = [{ id: 1 }, { id: 2 }, { id: 3 }];
    panel.arsivSayfasi = 2;
    const gelen: unknown[] = [];
    expect(await ds.arsiviOku({ sube: 'marina', kasa, sureMs: 1000 }, null, (b) => gelen.push(...b))).toEqual({ ok: true });
    expect(gelen).toEqual(panel.arsiv);
    expect(giden('uygulananlar').at(-1)!.q.has('belge')).toBe(false);
  });

  it('ortak örneğin arşivi okunur', () => {
    const ornek = (JSON.parse(readFileSync(new URL('./fixtures/stok-belgesi-panel.json', import.meta.url), 'utf8')) as { uygulananlar: { belgeler: Record<string, unknown>[] } }).uygulananlar;
    const fark = 5 * DK;
    const at = Date.parse('2026-12-12T08:51:00.000Z') - fark;
    c.db.insert(c.schema.stockDocsApplied).values([{ panelDocId: 12, kind: 'mal_kabul', isaret: 3, appliedAt: 1 }, { panelDocId: 14, kind: 'sayim', isaret: 6, appliedAt: at }]).run();
    // Yanıtın farkı başka olsa da belgenin anları uygulandığı anın farkıyla çevrilir
    expect(c.tx((t) => dv.arsivAyrintilariniYaz(t, ornek.belgeler, 0))).toEqual([14]);
    expect(uygulanan(12).detail).toBeNull();
    expect(uygulanan(14).detail).toMatchObject({ kaynak: 'panel', yer: null, acilis: true, bitti: Date.parse('2026-12-12T08:20:00.000Z') - fark, satirlar: [[503, null, 2, 1765527600000 - fark]], reddedilen: [[501, null, 9, null]], sayilmayanlar: 'sifirla', uygulanmayan: [] });
  });
});

describe('deneme bitişinin kuyruk hazırlığı', () => {
  it('reddedilen uygulandı yeniden sıraya girer, düşürülen düşmüş kalır; gitmemiş sonuç kalkar, durum ve gitmiş sonuç kalır', async () => {
    belgeEkle(1, { bildirildi: false });
    belgeEkle(2, { bildirildi: false });
    bildirimEkle(1, { response: { reddedildi: true } });
    bildirimEkle(2, { response: { dusuruldu: 'belge_degisti' } });
    bildirimEkle(3, { tur: 'sonuc' });
    bildirimEkle(4, { tur: 'sonuc', response: { reddedildi: true } });
    bildirimEkle(5, { tur: 'sonuc' });
    bildirimEkle(6, { tur: 'durum' });
    c.db.update(c.schema.outbox).set({ sentAt: 1 }).where(eq(c.schema.outbox.dedupeKey, 'sonuc:5:1')).run();
    ayar.setSyncState('stok.belgeler', { ...durum(), farklar: { 3: 5 }, gruplar: { 3: [] } });
    c.tx((t) => {
      sb.denemeBitisineHazirla(t);
      dv.gecisiKuyrugaYaz(t, baglam(), { neden: 'deneme_bitti', belgeler: [1, 2], duzeltmeler: [] }, Date.now());
    });
    expect(kutu(BELGE).map((r) => r.dedupeKey)).toEqual(['uygulandi:1', 'uygulandi:2', 'sonuc:5:1', 'durum:6']);
    expect(durum()).toMatchObject({ farklar: {}, gruplar: {}, islenen: null, islenenBaglanti: null });
    await gonder();
    expect(giden('belge/uygulandi').map((i) => i.body!.belge)).toEqual([1]);
    expect(gecisler()).toHaveLength(1);
  });

  it('internetsiz biten denemede sonuç, ekran açılmadan, sonraki bağlantı sorusunda kalan defterle yeniden hesaplanır', async () => {
    await liste(kabul(1, [[3, 20]]));
    // Sonuç hesaplandı ama gidemedi
    panel.hata = (i) => (i.yol === 'stok/belge/sonuc' ? 'ag' : null);
    await liste(bitenSayim(11, [[3, 15]]).kasada);
    expect(kutu(BELGE).filter((r) => r.kind === 'sonuc' && r.sentAt == null)).toHaveLength(1);
    const ilk = kutu(BELGE).find((r) => r.kind === 'sonuc')!;
    c.tx((t) => sb.denemeBitisineHazirla(t));
    expect(kutu(BELGE).filter((r) => r.kind === 'sonuc')).toHaveLength(0);
    panel.hata = null;
    net.noteReachable();
    panel.istekler = [];
    // İşaret değişmedi
    await soru();
    await gonder();
    expect(giden('belgeler')).toHaveLength(1);
    expect(giden('belge/sonuc').map((i) => i.body!.belge)).toEqual([11]);
    expect(giden('belge/sonuc')[0]!.body!.anahtar).not.toBe((ilk.payload as { govde: { anahtar: string } }).govde.anahtar);
    await soru();
    expect(giden('belgeler')).toHaveLength(1);
  });

  it('o sırada süren liste turu eski işareti yeniden "işlendi" yazmaz, sıradaki eski sonuç gitmez', async () => {
    await liste(kabul(1, [[3, 20]]));
    panel.belgeler = [bitenSayim(11, [[3, 15]]).kasada];
    panel.isaret++;
    panel.hata = (i) => {
      if (i.yol === 'stok/belgeler') c.tx((t) => sb.denemeBitisineHazirla(t));
      return null;
    };
    expect(await soru()).toMatchObject({ cekildi: false, neden: 'deneme bitti' });
    expect(durum().islenen).toBeNull();
    expect(kutu(BELGE).filter((r) => r.kind === 'sonuc')).toHaveLength(0);
    // İki bildirim sırada: ilki yoldayken deneme biter, ikincisi (sonuç) gitmez
    bildirimEkle(20, { tur: 'durum' });
    bildirimEkle(21, { tur: 'sonuc' });
    panel.istekler = [];
    panel.hata = (i) => {
      if (i.yol === 'stok/belge/durum') c.tx((t) => sb.denemeBitisineHazirla(t));
      return null;
    };
    await gonder();
    expect(stokYollari()).toEqual(['stok/belge/durum']);
    panel.hata = null;
    await soru();
    await gonder();
    expect(giden('belge/sonuc').map((i) => i.body!.belge)).toEqual([11]);
  });
});
