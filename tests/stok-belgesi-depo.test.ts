import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { type Harness, PINS, startApp } from './harness';
import { stoguBosalt } from './stogu-bosalt';

/**
 * İç depolar, belge katmanı (stok sözleşmesi seviye 3; server/services/stok-belgesi.ts, server/sync/stok-belgesi.ts,
 * docs/03-ENTEGRASYON.md §4l "Seviye 3"). Defter katmanı tests/stok-depo.test.ts'te. Sahte panel bağlantı sorusunu, belge
 * listesini (`depolar` ile) ve bildirim uçlarını yanıtlar; gelen her gövdeyi panelin şemasının kopyasıyla (konuşulan
 * seviyeye göre seviye 2 ya da 3) denetler, uymayanı 400 ile reddeder ve saklar. Sınananlar:
 * - liste yanıtının `depolar`'ı: ekleme, ad ve etkinlik değişimi, geçersiz öğe atlanır, listede olmayan silinmez, alan
 *   yokken ya da dizi değilken dokunulmaz, en çok 100 öğe, değişince `stock` olayı;
 * - depolu mal kabul, depo transferi (satır başına iki hareket, toplam değişmez, hizmet satırı uygulanmaz, ürünü olmayan
 *   satır `urun_yok`), aynı transferin ikinci kez uygulanmaması;
 * - depo sayımı (beklenen, hareket gördü ve "Sıfırla" yalnız o depodan), depoda mal varken Mağaza sayımı (toplam − depo);
 * - tanınmayan depo (`depo_yok`, `sayi`; ardından gelen sayım `onceki_belge`; depo gelince aynı belge uygulanır;
 *   yeniden deneme tetikleri), `bicim` kuralları;
 * - gövdeler: konuşulan 3'te `uygulandi.depoBakiyeleri` (sıfır dahil, yalnız depoya dokunan belgede) ve
 *   `ozet.depoBakiyeleri` (sıfırsız; `deneme_bitti`'de boş); konuşulan 2'de iki alan da yok, `depolar` okunmaz, depolu belge
 *   `seviye` ile bekler ve gövdeler seviye 2 şemasına uyar.
 * Panelin şemaları: Asil yönetim paneli deposu src/lib/perakende/stok-kasa.ts (`sonucSemasi`, `durumSemasi`,
 * `uygulandiSemasi`, `ozetSemasi`); seviye 3 ekleri sözleşme §4l "Bildirimler"in tablosundan
 */

const PANEL = 'https://ladmin.example.test';
const DK = 60_000;
const KE_VERGI = { varsayilan: 'B', kodlar: [{ kod: 'B', oran: 16 }, { kod: 'C', oran: 0 }, { kod: 'A', oran: 0, muaf: true }] };
const PERAKENDE_KE = { v: 1, ulke: 'KE', isTuru: 'perakende', sektor: 'ev_yasam', paraBirimi: 'KES', yerel: 'en-KE', kesir: 0, dil: 'en', vergi: KE_VERGI, ozellikler: ['barkod', 'mobilpara', 'stok'] } as const;

// ─── Panelin gövde şemaları (kopya; kaynak yukarıda) ────────────────────────
const kimlik = z.number().int().min(1).max(2_147_483_647);
const tamSayi32 = z.number().int().min(-2_147_483_648).max(2_147_483_647);
const isoAn = z.iso.datetime({ offset: true });
const NEDENLER_2 = ['yeniden_hesap', 'egitim_degisti', 'urun_yok', 'onceki_belge', 'seviye', 'bicim'] as const;
const depoBakiyeleri = (enCok: number) => z.array(z.tuple([kimlik, kimlik, z.number().finite()])).max(enCok);

function semalar(seviye: 2 | 3) {
  const ortak = { v: z.number().int().min(1).max(seviye), sube: z.string(), kasa: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/), anahtar: z.string().regex(/^[A-Za-z0-9_-]{8,80}$/), egitim: z.boolean() };
  const belge = { ...ortak, belge: kimlik, surum: kimlik };
  // Seviye 3'ün ekleri yalnız `v` 3 ve üstündeki gövdede: altında 400 `invalid`, `field: "depoBakiyeleri"`
  const depoSeviyesi = (o: { v: number; depoBakiyeleri?: unknown }) => o.v >= 3 || o.depoBakiyeleri === undefined;
  const ek = (enCok: number) => (seviye === 3 ? { depoBakiyeleri: depoBakiyeleri(enCok).optional() } : {});
  return {
    sonuc: z
      .object({
        ...belge,
        satirlar: z.array(z.tuple([kimlik, tamSayi32, tamSayi32, z.union([z.literal(0), z.literal(1)])])).max(12_000),
        sayilmayanlar: z.array(z.tuple([kimlik, tamSayi32])),
        kasadaYok: z.array(kimlik).max(12_000).optional(),
        disarida: z.number().int().min(0).optional(),
      })
      .strict(),
    durum: z
      .object({ ...belge, durum: z.literal('bekliyor'), neden: z.enum(seviye === 3 ? [...NEDENLER_2, 'depo_yok'] : NEDENLER_2), sayi: z.number().int().min(0).nullish() })
      .strict(),
    uygulandi: z
      .object({
        ...belge,
        an: isoAn,
        uygulanan: z.array(z.tuple([kimlik, tamSayi32])),
        uygulanmayan: z.array(z.tuple([kimlik, z.enum(['urun_yok', 'hizmet'])])).optional(),
        bakiyeler: z.array(z.tuple([kimlik, z.number().finite()])).optional(),
        ...ek(24_000),
      })
      .strict()
      .refine(depoSeviyesi, { path: ['depoBakiyeleri'] }),
    ozet: z
      .object({
        ...ortak,
        an: isoAn,
        neden: z.enum(['gun_sonu', 'belge', 'deneme_bitti']),
        gun: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .nullish(),
        bakiyeler: z.array(z.tuple([kimlik, z.number().finite()])).max(100_000),
        ...ek(100_000),
        disarida: z.number().int().min(0).max(2_147_483_647).optional(),
      })
      .strict()
      .refine(depoSeviyesi, { path: ['depoBakiyeleri'] }),
  };
}
const SEMA = { 2: semalar(2), 3: semalar(3) } as const;

// ─── Sahte panel ────────────────────────────────────────────────────────────
interface Istek {
  method: string;
  path: string;
  q: URLSearchParams;
  body: Record<string, unknown> | null;
}
const panel = {
  stok: { isaret: '1', v: 3 } as { isaret: string; v: number },
  belgeler: [] as unknown[],
  /** Liste yanıtının `depolar`'ı (konuşulan 3'te; `undefined`: alan yok) */
  depolar: undefined as unknown,
  /** Panel seviye 2 olsa da `depolar` yazsın (savunma denemesi) */
  depolarHerZaman: false,
  istekler: [] as Istek[],
  /** Şemaya uymayan gövdeler (yol: hata) */
  hatalar: [] as string[],
};
const gercekFetch = globalThis.fetch;
const listeIstekleri = () => panel.istekler.filter((i) => i.path === '/api/panel/pos/stok/belgeler');
const bildirimler = (yol: string) => panel.istekler.filter((i) => i.path.endsWith(`/stok/belge/${yol}`) || (yol === 'ozet' && i.path === '/api/panel/pos/stok/ozet'));
const govde = (yol: string, belge?: number) => bildirimler(yol).filter((b) => belge === undefined || b.body!.belge === belge).at(-1)?.body;

async function sahtePanel(input: string | URL | Request, init?: RequestInit): Promise<Response> {
  const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
  const method = (init?.method ?? 'GET').toUpperCase();
  const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : null;
  panel.istekler.push({ method, path: url.pathname, q: url.searchParams, body });
  const simdi = new Date().toISOString();
  if (url.pathname === '/api/panel/pos/baglanti') return Response.json({ ok: true, surum: '', baglanti: {}, stok: panel.stok });
  if (url.pathname === '/api/panel/pos/stok/belgeler') {
    const v = Number(url.searchParams.get('v'));
    const depolar = panel.depolar !== undefined && (v >= 3 || panel.depolarHerZaman) ? { depolar: panel.depolar } : {};
    return Response.json({ v, sube: 'marina', simdi, isaret: panel.stok.isaret, ...depolar, belgeler: panel.belgeler, acik: [] });
  }
  const yol = url.pathname === '/api/panel/pos/stok/ozet' ? 'ozet' : url.pathname.startsWith('/api/panel/pos/stok/belge/') ? url.pathname.split('/').pop()! : null;
  if (yol && body) {
    const sema = SEMA[(body.v as number) >= 3 ? 3 : 2][yol as 'sonuc' | 'durum' | 'uygulandi' | 'ozet'];
    const r = sema?.safeParse(body);
    if (!r?.success) {
      panel.hatalar.push(`${yol}: ${r?.error.issues.map((i) => `${i.path.join('.')} ${i.message}`).join('; ') ?? 'şema yok'}`);
      return Response.json({ error: 'invalid', field: String(r?.error.issues[0]?.path[0] ?? 'govde') }, { status: 400 });
    }
    return Response.json({ ok: true, simdi, tekrar: false });
  }
  return new Response(null, { status: 404 });
}

let h: Harness;
let client: typeof import('../server/db/client');
let sb: typeof import('../server/sync/stok-belgesi');
let bd: typeof import('../server/sync/baglanti-dagitim');
let bus: typeof import('../server/lib/events').bus;

beforeAll(async () => {
  h = await startApp();
  client = await import('../server/db/client');
  sb = await import('../server/sync/stok-belgesi');
  bd = await import('../server/sync/baglanti-dagitim');
  bus = (await import('../server/lib/events')).bus;
  const { env } = await import('../server/env');
  Object.assign(env, { lafmaliyetUrl: PANEL, lafmaliyetToken: 'l'.repeat(40) });
  globalThis.fetch = sahtePanel as typeof fetch;
}, 60_000);
afterAll(() => {
  globalThis.fetch = gercekFetch;
  vi.restoreAllMocks();
  h?.cleanup();
});

const iso = (ms: number) => new Date(ms).toISOString();
const durum = () => client.db.select().from(client.schema.syncState).all().find((r) => r.key === 'stok.belgeler')?.value as Record<string, unknown>;
const hareketler = (productId: string, ref?: string) =>
  client.db
    .select()
    .from(client.schema.stockMoves)
    .all()
    .filter((m) => m.productId === productId && (ref === undefined || m.ref === ref));
const toplam = (productId: string) => client.db.select().from(client.schema.stockBalances).all().find((b) => b.productId === productId)?.qty ?? 0;
const yerde = (productId: string, depo: number) => client.db.select().from(client.schema.stockLocationBalances).all().find((b) => b.productId === productId && b.locationId === depo)?.qty;
const depolar = () => client.db.select().from(client.schema.stockLocations).all();
const uygulanan = (id: number) => client.db.select().from(client.schema.stockDocsApplied).all().find((u) => u.panelDocId === id);
const denetim = (action: string) => client.db.select().from(client.schema.auditLog).all().filter((r) => r.action === action);

/** Mağaza'da geçmiş satış (anı bilinen; yeri boş): bakiye de güncellenir */
function satis(productId: string, qty: number, at: number) {
  const { schema, db } = client;
  db.insert(schema.stockMoves).values({ productId, qty: -qty, type: 'satis', ref: 'test', at, userId: null }).run();
  db.update(schema.stockBalances)
    .set({ qty: toplam(productId) - qty })
    .where(eq(schema.stockBalances.productId, productId))
    .run();
}

let isaretSayaci = 10;
/** Listeyi değiştirip yeni işaretle bağlantı sorusu, tur ve gönderim */
async function liste(...belgeler: unknown[]) {
  panel.belgeler = belgeler;
  panel.stok = { ...panel.stok, isaret: String(++isaretSayaci) };
  await bd.pullConnections();
  const r = await sb.stokBelgeTuru({ neden: 'soru' });
  await sb.stokBelgeKuyrugunuGonder();
  return r;
}

const ARKA = 1;
const UST = 2;
const DEPOLAR = [
  { id: ARKA, ad: 'Arka depo', kod: 'ARKA', aktif: true },
  { id: UST, ad: 'Üst kat', kod: null, aktif: true },
];
const BARKOD = { nevresim: '6001234567890', havlu: '6001234567906', yastik: '6001234567913', paket: '6001234567920', servis: '6001234567937' };
const ids = { nevresim: '', havlu: '', yastik: '', paket: '', servis: '' };
const satir = (pid: number, barkod: string, adet: number) => [pid, barkod, null, adet];

/** Onaylı mal kabul, çıkış ya da transfer; onay anı varsayılan bir saat önce (sayımların t*'ından önce etkin) */
const fis = (id: number, tur: 'mal_kabul' | 'cikis' | 'transfer', satirlar: unknown[][], o: { depo?: unknown; hedefDepo?: unknown; onaylandi?: number } = {}) => ({
  id,
  surum: 1,
  tur,
  durum: 'onaylandi',
  onaylandi: iso(o.onaylandi ?? Date.now() - 60 * DK),
  onaylayan: 'Asha Wanjiru',
  ...(o.depo !== undefined ? { depo: o.depo } : {}),
  ...(o.hedefDepo !== undefined ? { hedefDepo: o.hedefDepo } : {}),
  satirlar,
});

describe('mağaza kasası, konuşulan seviye 3', () => {
  beforeAll(async () => {
    const { profilHaber } = await import('../server/sync/panel-profil');
    expect(['uygulandi', 'ayni']).toContain(profilHaber(PERAKENDE_KE));
    for (const [who, pin] of Object.entries(PINS)) await h.login(who, pin);
    const kat = client.db.select().from(client.schema.categories).all().find((c) => !c.extSource)!.id;
    const yeni = async (body: Record<string, unknown>, extId?: string) => {
      const id = (await h.ok<{ id: string }>('patron', 'POST', '/admin/products', { categoryId: kat, kdvRate: 16, price: 100000, ...body })).id;
      // Panelin mağaza kalemi kasada `extSource: 'panel'`, `extId: 'r<numara>'` (perakende kimliği)
      if (extId) client.db.update(client.schema.products).set({ extSource: 'panel', extId }).where(eq(client.schema.products.id, id)).run();
      return id;
    };
    ids.nevresim = await yeni({ name: 'Duvet Cover Set Beige', barcode: BARKOD.nevresim }, 'r9001');
    ids.havlu = await yeni({ name: 'Bath Towel Grey', barcode: BARKOD.havlu }, 'r9002');
    ids.yastik = await yeni({ name: 'Cotton Pillow', barcode: BARKOD.yastik }, 'r9003');
    // Kasada açılmış ürün (perakende kimliği yok): barkodla eşlenir, özetin dışında kalır
    ids.paket = await yeni({ name: 'Gift Wrap', barcode: BARKOD.paket });
    ids.servis = await yeni({ name: 'Curtain Fitting', barcode: BARKOD.servis, isService: true }, 'r9005');
    panel.depolar = DEPOLAR;
  });

  it('kasa stok=4 bildirir, seviye 3 panelin listesini v=3 ile ister; yanıtın depoları belgelerden önce yazılır', async () => {
    const { STOK_BELGE_SEVIYESI, STOK_DEPO_SEVIYESI, STOK_BELGE_TURLERI, STOK_BEKLEME_NEDENLERI } = await import('@shared/stok-belgesi');
    expect(STOK_BELGE_SEVIYESI).toBe(4);
    expect(STOK_DEPO_SEVIYESI).toBe(3);
    expect([...STOK_BELGE_TURLERI]).toEqual(['sayim', 'mal_kabul', 'cikis', 'transfer']);
    expect(STOK_BEKLEME_NEDENLERI).toContain('depo_yok');
    // Seviye 3'ü bilmeyen derlemeye inen kasa depodaki malı Mağaza'da sayar: profil seviyesi 13
    const { PROFIL_SEVIYESI } = await import('@shared/profil');
    expect(PROFIL_SEVIYESI).toBeGreaterThanOrEqual(13);
    expect(sb.stokSorgusu()).toBe('4');
    await liste();
    expect(panel.istekler.find((i) => i.path === '/api/panel/pos/baglanti')!.q.get('stok')).toBe('4');
    expect(listeIstekleri().at(-1)!.q.get('v')).toBe('3');
    expect(depolar().map((d) => [d.id, d.name, d.code, d.active])).toEqual([
      [ARKA, 'Arka depo', 'ARKA', true],
      [UST, 'Üst kat', null, true],
    ]);
  });

  it('8. depo listesi: geçersiz öğe atlanır, ad ve etkinlik güncellenir, listede olmayan silinmez, alan yokken dokunulmaz; değişince stock olayı', async () => {
    const olaylar: string[] = [];
    const dinle = (e: { topic: string }) => olaylar.push(e.topic);
    bus.on('event', dinle);
    try {
      panel.depolar = [
        ...DEPOLAR,
        { id: 0, ad: 'Sıfır', kod: null, aktif: true },
        { id: 1.5, ad: 'Kesirli', kod: null, aktif: true },
        { id: 2_147_483_648, ad: 'Büyük', kod: null, aktif: true },
        { id: 3, ad: '   ', kod: null, aktif: true },
        { id: 4, ad: 'x'.repeat(61), kod: null, aktif: true },
        { id: 5, ad: 'Etkinlik bozuk', kod: null, aktif: 'evet' },
        { id: 6, ad: 'Kod uzun', kod: 'K'.repeat(21), aktif: true },
        { id: 7, ad: 'Vitrin', kod: 5, aktif: true },
        null,
        'depo',
      ];
      await liste();
      expect(depolar().map((d) => [d.id, d.name, d.code, d.active])).toEqual([
        [ARKA, 'Arka depo', 'ARKA', true],
        [UST, 'Üst kat', null, true],
        [7, 'Vitrin', null, true],
      ]);
      expect(olaylar).toContain('stock');
      // Aynı liste: değişen yok, olay yok
      olaylar.length = 0;
      await liste();
      expect(olaylar).not.toContain('stock');
      // Ad, kod ve etkinlik değişir; listede olmayanlar kalır
      panel.depolar = [{ id: UST, ad: 'Üst kat deposu', kod: 'UST', aktif: false }];
      await liste();
      expect(olaylar).toContain('stock');
      expect(depolar().map((d) => [d.id, d.name, d.code, d.active])).toEqual([
        [ARKA, 'Arka depo', 'ARKA', true],
        [UST, 'Üst kat deposu', 'UST', false],
        [7, 'Vitrin', null, true],
      ]);
      // Alan yok ya da dizi değil: depo tablosuna dokunulmaz
      const once = depolar();
      for (const x of [undefined, 'depolar', { id: 9 }]) {
        panel.depolar = x;
        await liste();
        expect(depolar()).toEqual(once);
      }
    } finally {
      bus.off('event', dinle);
      panel.depolar = DEPOLAR;
    }
    await liste();
    expect(depolar().find((d) => d.id === UST)).toMatchObject({ name: 'Üst kat', code: null, active: true });
  });

  it('depolu mal kabul: hareket depoda, uygulandı gövdesinde depo bakiyeleri; deposuz belgede alan yok', async () => {
    panel.istekler = [];
    await liste(fis(2001, 'mal_kabul', [satir(9001, BARKOD.nevresim, 20), satir(9002, BARKOD.havlu, 6), satir(9004, BARKOD.paket, 2), satir(9005, BARKOD.servis, 1)], { depo: ARKA }));
    expect(hareketler(ids.nevresim, '2001').map((m) => [m.type, m.qty, m.locationId])).toEqual([['mal_kabul', 20, ARKA]]);
    expect(hareketler(ids.servis)).toEqual([]);
    expect([yerde(ids.nevresim, ARKA), yerde(ids.havlu, ARKA), yerde(ids.paket, ARKA)]).toEqual([20, 6, 2]);
    expect(uygulanan(2001)).toMatchObject({ kind: 'mal_kabul', isaret: 1 });
    expect(govde('uygulandi', 2001)).toMatchObject({
      v: 3,
      uygulanan: [[9001, 20], [9002, 6], [9004, 2]],
      uygulanmayan: [[9005, 'hizmet']],
      bakiyeler: [[9001, 20], [9002, 6], [9004, 2]],
      depoBakiyeleri: [[ARKA, 9001, 20], [ARKA, 9002, 6], [ARKA, 9004, 2]],
    });
    await liste(fis(2002, 'mal_kabul', [satir(9001, BARKOD.nevresim, 5)], { onaylandi: Date.now() - 55 * DK }));
    expect(hareketler(ids.nevresim, '2002').map((m) => m.locationId)).toEqual([null]);
    expect(govde('uygulandi', 2002)).toMatchObject({ v: 3, bakiyeler: [[9001, 25]] });
    expect(govde('uygulandi', 2002)).not.toHaveProperty('depoBakiyeleri');
    expect(panel.hatalar).toEqual([]);
  });

  it('depo transferi: satır başına iki transfer hareketi, toplam değişmez, kaynakta stok aranmaz; denetim kaydı; ikinci kez uygulanmaz', async () => {
    const transfer = fis(2003, 'transfer', [satir(9001, BARKOD.nevresim, 6), satir(9005, BARKOD.servis, 1)], { depo: ARKA, onaylandi: Date.now() - 50 * DK });
    await liste(transfer);
    expect(hareketler(ids.nevresim, '2003').map((m) => [m.type, m.qty, m.locationId, m.ref])).toEqual([
      ['transfer', -6, ARKA, '2003'],
      ['transfer', 6, null, '2003'],
    ]);
    expect(Math.abs(hareketler(ids.nevresim, '2003')[0]!.effectiveAt! - (Date.now() - 50 * DK))).toBeLessThan(5_000);
    expect(toplam(ids.nevresim)).toBe(25);
    expect(yerde(ids.nevresim, ARKA)).toBe(14);
    expect(hareketler(ids.servis)).toEqual([]);
    expect(uygulanan(2003)).toMatchObject({ kind: 'transfer', isaret: 1 });
    expect(govde('uygulandi', 2003)).toMatchObject({ v: 3, belge: 2003, uygulanan: [[9001, 6]], uygulanmayan: [[9005, 'hizmet']], bakiyeler: [[9001, 25]], depoBakiyeleri: [[ARKA, 9001, 14]] });
    const d = denetim('stok.transfer_uygula');
    expect(d).toHaveLength(1);
    expect(d[0]!.message).toContain('depo transferi #2003 (sürüm 1) stoğa işlendi');
    expect(d[0]!.message).toContain('Arka depo → Mağaza, 1 satır, 6 adet');
    expect(d[0]!.message).not.toContain('net');

    // Mağaza → Üst kat (ürünün hiç hareketi yokken) ve Üst kat → Arka depo (kaynakta mal yokken): engel yok
    await liste(
      fis(2004, 'transfer', [satir(9003, BARKOD.yastik, 3)], { hedefDepo: UST, onaylandi: Date.now() - 45 * DK }),
      fis(2005, 'transfer', [satir(9002, BARKOD.havlu, 10)], { depo: UST, hedefDepo: ARKA, onaylandi: Date.now() - 44 * DK }),
    );
    expect([toplam(ids.yastik), yerde(ids.yastik, UST)]).toEqual([0, 3]);
    expect([toplam(ids.havlu), yerde(ids.havlu, UST), yerde(ids.havlu, ARKA)]).toEqual([6, -10, 16]);
    expect(govde('uygulandi', 2004)).toMatchObject({ uygulanan: [[9003, 3]], bakiyeler: [[9003, 0]], depoBakiyeleri: [[UST, 9003, 3]] });
    // Sıra: depo, sonra perakende kimliği
    expect(govde('uygulandi', 2005)).toMatchObject({ uygulanan: [[9002, 10]], bakiyeler: [[9002, 6]], depoBakiyeleri: [[ARKA, 9002, 16], [UST, 9002, -10]] });
    expect(denetim('stok.transfer_uygula').at(-1)!.message).toContain('Üst kat → Arka depo');

    // Aynı transfer yeniden gelir: hiçbir şey yazılmaz, bildirim yeniden gitmez
    const n = bildirimler('uygulandi').length;
    await liste(transfer);
    expect(hareketler(ids.nevresim, '2003')).toHaveLength(2);
    expect(bildirimler('uygulandi')).toHaveLength(n);

    // Ürünü kasada olmayan satır: belge hiç uygulanmaz
    await liste(fis(2006, 'transfer', [satir(9001, BARKOD.nevresim, 1), satir(9999, '6000000000000', 1)], { depo: ARKA }));
    expect(hareketler(ids.nevresim, '2006')).toEqual([]);
    expect(govde('durum', 2006)).toMatchObject({ v: 3, neden: 'urun_yok', sayi: 1 });
    expect(uygulanan(2006)).toBeUndefined();

    // Özet: perakende kimliği olan ürünlerin sıfırdan farklı depo bakiyeleri (paketin kimliği yok), sıralı
    const ozet = govde('ozet')!;
    expect(ozet).toMatchObject({ v: 3, neden: 'belge', depoBakiyeleri: [[ARKA, 9001, 14], [ARKA, 9002, 16], [UST, 9002, -10], [UST, 9003, 3]] });
    expect(ozet.bakiyeler).toEqual(expect.arrayContaining([[9001, 25], [9002, 6], [9003, 0]]));
    expect(panel.hatalar).toEqual([]);
  });

  it('9-10. depo sayımı yalnız o depoyu sayar; depoda mal varken Mağaza sayımının bekleneni toplam eksi depo', async () => {
    panel.istekler = [];
    const { trainingMode } = await import('../server/lib/settings');
    const T = Date.now();
    const tY = T - 10 * DK;
    const bitti = T - 5 * DK;
    // Mağaza'da t*'dan önce ve t*'a yakın satış: depo sayımının bekleneni ve "hareket gördü"sü değişmez
    satis(ids.nevresim, 1, T - 30 * DK);
    satis(ids.nevresim, 1, tY + DK);
    expect(toplam(ids.nevresim)).toBe(23);
    const depoSayimi = { id: 2101, surum: 1, tur: 'sayim', durum: 'kasada', kapsam: 'tam', acilis: false, bitti: iso(bitti), depo: ARKA, satirlar: [[9001, BARKOD.nevresim, null, 13, tY, tY + 30_000]] };
    const magazaSayimi = { id: 2102, surum: 1, tur: 'sayim', durum: 'kasada', kapsam: 'bolum', kapsamUrunler: [9001, 9002, 9003], acilis: false, bitti: iso(bitti), satirlar: [[9001, BARKOD.nevresim, null, 9, tY, tY]] };
    await liste(depoSayimi, magazaSayimi);
    // Arka depoda: nevresim 14 beklenir; sayılmayan aday yalnız depoda kaydı olanlar (havlu 16; yastık değil);
    // dışarıda perakende kimliği olmayan paket
    expect(govde('sonuc', 2101)).toMatchObject({ v: 3, satirlar: [[9001, 14, -1, 0]], sayilmayanlar: [[9002, 16]], kasadaYok: [], disarida: 1 });
    // Mağaza: 5 + 6 (transfer) − 1 (satış) = 10, t* yakınındaki satış "hareket gördü"; havlunun Mağaza'daki bekleneni 0
    expect(govde('sonuc', 2102)).toMatchObject({ satirlar: [[9001, 10, -1, 1]], sayilmayanlar: [[9003, -3]], kasadaYok: [], disarida: 0 });

    // Onaylı depo sayımı, "Sıfırla" ile: fark ve sıfırlama depoda
    await liste({ ...depoSayimi, surum: 2, durum: 'onaylandi', onaylandi: iso(Date.now()), egitim: trainingMode(), sayilmayanlar: 'sifirla', satirlar: [[9001, BARKOD.nevresim, null, 13, tY, -1]], sifirla: [[9002, BARKOD.havlu, null, 16]] });
    expect(hareketler(ids.nevresim, '2101').map((m) => [m.type, m.qty, m.locationId])).toEqual([['sayim', -1, ARKA]]);
    expect(Math.abs(hareketler(ids.nevresim, '2101')[0]!.effectiveAt! - tY)).toBeLessThan(5_000);
    expect(hareketler(ids.havlu, '2101').map((m) => [m.type, m.qty, m.locationId])).toEqual([['sayim', -16, ARKA]]);
    expect([yerde(ids.nevresim, ARKA), yerde(ids.havlu, ARKA)]).toEqual([13, 0]);
    expect([toplam(ids.nevresim), toplam(ids.havlu)]).toEqual([22, -10]);
    expect(govde('uygulandi', 2101)).toMatchObject({ uygulanan: [[9001, -1], [9002, -16]], bakiyeler: [[9001, 22], [9002, -10]], depoBakiyeleri: [[ARKA, 9001, 13], [ARKA, 9002, 0]] });

    // Onaylı Mağaza sayımı: hareket Mağaza'da, gövdede depo bakiyesi yok
    await liste({ ...magazaSayimi, surum: 2, durum: 'onaylandi', onaylandi: iso(Date.now()), egitim: trainingMode(), sayilmayanlar: 'degistirme', satirlar: [[9001, BARKOD.nevresim, null, 9, tY, -1]] });
    expect(hareketler(ids.nevresim, '2102').map((m) => [m.type, m.qty, m.locationId])).toEqual([['sayim', -1, null]]);
    expect([toplam(ids.nevresim), yerde(ids.nevresim, ARKA)]).toEqual([21, 13]);
    expect(govde('uygulandi', 2102)).not.toHaveProperty('depoBakiyeleri');
    expect(panel.hatalar).toEqual([]);
  });

  it('12. tanınmayan depo: depo_yok ve sayısı, ardından gelen sayım onceki_belge; depo gelince aynı belgeler uygulanır', async () => {
    panel.istekler = [];
    const T = Date.now();
    const sayim = { id: 2203, surum: 1, tur: 'sayim', durum: 'kasada', kapsam: 'tam', acilis: false, bitti: iso(T - DK), satirlar: [[9003, BARKOD.yastik, null, 0, T - 2 * DK, T - 2 * DK]] };
    const belgeler = [fis(2201, 'mal_kabul', [satir(9001, BARKOD.nevresim, 4)], { depo: 50, onaylandi: T - 5 * DK }), fis(2202, 'transfer', [satir(9002, BARKOD.havlu, 1)], { depo: 50, hedefDepo: 51, onaylandi: T - 4 * DK }), sayim];
    await liste(...belgeler);
    expect(hareketler(ids.nevresim, '2201')).toEqual([]);
    expect(hareketler(ids.havlu, '2202')).toEqual([]);
    expect([2201, 2202, 2203].map((b) => [b, govde('durum', b)?.neden, govde('durum', b)?.sayi])).toEqual([
      [2201, 'depo_yok', 1],
      [2202, 'depo_yok', 2],
      [2203, 'onceki_belge', 2],
    ]);
    expect(bildirimler('sonuc')).toEqual([]);
    expect(denetim('stok.belge_bekliyor').find((r) => r.entityId === '2201')!.message).toContain('belgedeki depo bu kasada tanımlı değil');
    expect(denetim('stok.belge_bekliyor').find((r) => r.entityId === '2203')!.message).toContain('önce bekleyen mal kabul, çıkış ya da transfer uygulanmalı');
    expect(durum().urunYok).toBe(true);
    expect((durum().bekleyenler as { belge: number; neden: string }[]).map((b) => [b.belge, b.neden])).toEqual([
      [2201, 'depo_yok'],
      [2202, 'depo_yok'],
      [2203, 'onceki_belge'],
    ]);
    // Panel depoları sonradan verir (arşivdeki depo da kasada uygulanır); menü uygulanınca liste bir kez yeniden çekilir
    panel.depolar = [...DEPOLAR, { id: 50, ad: 'Bodrum', kod: null, aktif: false }, { id: 51, ad: 'Çatı', kod: 'CATI', aktif: true }];
    const n = listeIstekleri().length;
    sb.stokBelgeTetik('menu');
    await sb.stokBelgeTuru({ neden: 'zamanlayici' });
    await sb.stokBelgeKuyrugunuGonder();
    expect(listeIstekleri()).toHaveLength(n + 1);
    expect(hareketler(ids.nevresim, '2201').map((m) => [m.qty, m.locationId])).toEqual([[4, 50]]);
    expect(hareketler(ids.havlu, '2202').map((m) => [m.qty, m.locationId])).toEqual([
      [-1, 50],
      [1, 51],
    ]);
    expect(govde('uygulandi', 2202)).toMatchObject({ depoBakiyeleri: [[50, 9002, -1], [51, 9002, 1]] });
    expect(govde('sonuc', 2203)).toMatchObject({ satirlar: [[9003, -3, 3, 0]] });
    expect(durum().urunYok).toBe(false);

    // Tanınmayan depolu sayım da bekler (sonuç hesaplanmaz) ve yeniden deneme tetiklerine girer
    await liste({ ...sayim, id: 2204, depo: 52 });
    expect(govde('durum', 2204)).toMatchObject({ neden: 'depo_yok', sayi: 1 });
    expect(govde('sonuc', 2204)).toBeUndefined();
    expect(durum().urunYok).toBe(true);
    await liste();
    expect(durum().urunYok).toBe(false);
    expect(panel.hatalar).toEqual([]);
  });

  it('13. biçim: transferde aynı yer, açılış sayımında depo, bozuk depo kimliği; seviye 3 altında depo ve transfer seviye ile bekler', async () => {
    const { belgeOku } = await import('../server/services/stok-belgesi');
    const tr = (o: Record<string, unknown>) => ({ ...fis(1, 'transfer', [satir(9001, BARKOD.nevresim, 2)]), ...o });
    const mk = (o: Record<string, unknown>) => ({ ...fis(2, 'mal_kabul', [satir(9001, BARKOD.nevresim, 2)]), ...o });
    const sayim = (o: Record<string, unknown>) => ({ id: 3, surum: 1, tur: 'sayim', durum: 'kasada', kapsam: 'tam', bitti: iso(Date.now()), satirlar: [], ...o });
    expect(belgeOku(tr({ depo: 1 }))).toMatchObject({ ok: true, belge: { tur: 'transfer', depo: 1, hedefDepo: null } });
    expect(belgeOku(tr({ hedefDepo: 2 }))).toMatchObject({ ok: true, belge: { depo: null, hedefDepo: 2 } });
    expect(belgeOku(tr({ depo: null, hedefDepo: 2 }))).toMatchObject({ ok: true, belge: { depo: null, hedefDepo: 2 } });
    for (const o of [{}, { depo: null, hedefDepo: null }, { depo: 1, hedefDepo: 1 }, { depo: 'x' }, { depo: 0, hedefDepo: 2 }, { depo: 1, hedefDepo: 2.5 }, { depo: 1, hedefDepo: '2' }, { depo: 2_147_483_648 }, { depo: 1, durum: 'kasada' }, { depo: 1, onaylandi: undefined }, { depo: 1, satirlar: [[9001, null, null, 0]] }]) {
      expect(belgeOku(tr(o)), JSON.stringify(o)).toMatchObject({ ok: false, neden: 'bicim', id: 1, tur: 'transfer' });
    }
    expect(belgeOku(mk({}))).toMatchObject({ ok: true, belge: { depo: null } });
    expect(belgeOku(mk({ depo: 7 }))).toMatchObject({ ok: true, belge: { depo: 7 } });
    // Mal kabulde hedef okunmaz
    expect(belgeOku(mk({ depo: 7, hedefDepo: 'x' }))).toMatchObject({ ok: true, belge: { depo: 7 } });
    expect(belgeOku(mk({ depo: -1 }))).toMatchObject({ ok: false, neden: 'bicim' });
    expect(belgeOku(mk({ tur: 'cikis', depo: '1' }))).toMatchObject({ ok: false, neden: 'bicim' });
    expect(belgeOku(sayim({ depo: 1 }))).toMatchObject({ ok: true, belge: { depo: 1 } });
    expect(belgeOku(sayim({ depo: 1, acilis: true }))).toMatchObject({ ok: false, neden: 'bicim' });
    expect(belgeOku(sayim({ acilis: true }))).toMatchObject({ ok: true, belge: { depo: null, acilis: true } });
    // Konuşulan seviye 3'ün altında depolu belge ve transfer bu seviyede yok: seviye
    expect(belgeOku(tr({ depo: 1 }), 2)).toMatchObject({ ok: false, neden: 'seviye', tur: 'transfer' });
    expect(belgeOku(mk({ depo: 7 }), 2)).toMatchObject({ ok: false, neden: 'seviye' });
    expect(belgeOku(sayim({ depo: 1 }), 1)).toMatchObject({ ok: false, neden: 'seviye' });
    expect(belgeOku(mk({}), 2)).toMatchObject({ ok: true, belge: { depo: null } });

    // Listede: belge atlanır, durum bicim
    panel.istekler = [];
    await liste(fis(2301, 'transfer', [satir(9001, BARKOD.nevresim, 1)], { depo: ARKA, hedefDepo: ARKA }));
    expect(govde('durum', 2301)).toMatchObject({ v: 3, neden: 'bicim' });
    expect(hareketler(ids.nevresim, '2301')).toEqual([]);
    expect(panel.hatalar).toEqual([]);
  });

  it('14. konuşulan seviye 2: depolar okunmaz, gövdelerde depo bakiyesi yok ve seviye 2 şemasına uyar; depolu belge seviye ile bekler', async () => {
    panel.istekler = [];
    panel.stok = { ...panel.stok, v: 2 };
    panel.depolarHerZaman = true;
    panel.depolar = [...DEPOLAR, { id: 60, ad: 'Yeni depo', kod: null, aktif: true }];
    try {
      await liste(fis(2401, 'mal_kabul', [satir(9002, BARKOD.havlu, 2)], { onaylandi: Date.now() - DK }), fis(2402, 'mal_kabul', [satir(9001, BARKOD.nevresim, 1)], { depo: ARKA, onaylandi: Date.now() - DK }), fis(2403, 'transfer', [satir(9001, BARKOD.nevresim, 1)], { depo: ARKA }));
      expect(listeIstekleri().at(-1)!.q.get('v')).toBe('2');
      expect(depolar().map((d) => d.id)).not.toContain(60);
      const u = govde('uygulandi', 2401)!;
      expect(u.v).toBe(2);
      expect(u).not.toHaveProperty('depoBakiyeleri');
      expect(SEMA[2].uygulandi.safeParse(u).success).toBe(true);
      // Depoda bakiye olsa da özet seviye 2 gövdesi
      const o = govde('ozet')!;
      expect(o).toMatchObject({ v: 2, neden: 'belge' });
      expect(o).not.toHaveProperty('depoBakiyeleri');
      expect(SEMA[2].ozet.safeParse(o).success).toBe(true);
      for (const b of [2402, 2403]) {
        expect(govde('durum', b)).toMatchObject({ v: 2, neden: 'seviye' });
        expect(SEMA[2].durum.safeParse(govde('durum', b)).success).toBe(true);
      }
      expect(hareketler(ids.nevresim).filter((m) => m.ref === '2402' || m.ref === '2403')).toEqual([]);
      expect(panel.hatalar).toEqual([]);
    } finally {
      panel.stok = { ...panel.stok, v: 3 };
      panel.depolarHerZaman = false;
      panel.depolar = DEPOLAR;
    }
    // Seviye 3'e dönünce aynı depolu belge alınır
    await liste(fis(2402, 'mal_kabul', [satir(9001, BARKOD.nevresim, 1)], { depo: ARKA, onaylandi: Date.now() - DK }));
    expect(listeIstekleri().at(-1)!.q.get('v')).toBe('3');
    expect(hareketler(ids.nevresim, '2402').map((m) => [m.qty, m.locationId])).toEqual([[1, ARKA]]);
  });

  it('denemenin stok silmesi: depo bakiyeleri silinir, depo listesi kalır; deneme_bitti özetinde depo bakiyeleri boş', async () => {
    expect(client.db.select().from(client.schema.stockLocationBalances).all().length).toBeGreaterThan(0);
    const x = await h.ok<{ summary: { expectedCash: number } | null }>('patron', 'GET', '/cash/day');
    if (x.summary) await h.ok('patron', 'POST', '/cash/day/close', { countedCash: x.summary.expectedCash });
    // Kasa, mağazanın stoğunu silecek bitirmeyi reddeder (tests/deneme-stok-bekcisi.test.ts); silmenin stok adımları doğrudan
    const ret = await h.call<{ code: string }>('patron', 'POST', '/admin/deneme/bitir', { pin: PINS.patron, newPin: '482915' });
    expect([ret.status, ret.json.code]).toEqual([409, 'sayfa_eski']);
    await stoguBosalt();
    expect(client.db.select().from(client.schema.stockLocationBalances).all()).toEqual([]);
    expect(client.db.select().from(client.schema.stockMoves).all()).toEqual([]);
    expect(depolar().map((d) => d.id)).toEqual([ARKA, UST, 7, 50, 51]);
    const ozet = client.db
      .select()
      .from(client.schema.outbox)
      .all()
      .filter((k) => k.target === 'lafmaliyet-stok-belge' && k.kind === 'ozet')
      .map((k) => (k.payload as { govde: Record<string, unknown> }).govde);
    expect(ozet).toEqual([expect.objectContaining({ v: 3, neden: 'deneme_bitti', bakiyeler: [], depoBakiyeleri: [], disarida: 0 })]);
    expect(SEMA[3].ozet.safeParse(ozet[0]).success).toBe(true);
  });

  it('depo listesinin en çok 100 öğesi okunur', async () => {
    panel.depolar = Array.from({ length: 101 }, (_, i) => ({ id: 1000 + i, ad: `Raf ${i + 1}`, kod: null, aktif: true }));
    try {
      await liste();
    } finally {
      panel.depolar = DEPOLAR;
    }
    const n = depolar().map((d) => d.id);
    expect(n).toContain(1099);
    expect(n).not.toContain(1100);
    expect(n.filter((x) => x >= 1000)).toHaveLength(100);
    expect(panel.hatalar).toEqual([]);
  });
});
