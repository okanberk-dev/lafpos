import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { type Harness, PINS, startApp } from './harness';
import { stoguBosalt } from './stogu-bosalt';

/**
 * Mağaza kasasının stok özeti (KP-24'ün kasa yarısı; server/sync/stok-belgesi.ts `stokOzetiYaz`, sözleşme
 * docs/03-ENTEGRASYON.md §4l › Bildirimler `ozet`, Sıklık, Eğitim). Sahte panel özeti panelin şemasının kopyasıyla denetler,
 * panelin `an` kuralını uygular (panelin saatinden 10 dakikadan çok ileri: 400 `invalid`, `field: an`) ve gelen gövdeleri
 * saklar. Sınananlar:
 * (1) gün sonunda (zamanlayıcının `day.closed` olayı), belge uygulamasından sonra (turda bir) ve "Denemeyi bitir"de tek özet
 *     kuyruğa girer ve `/api/panel/pos/stok/ozet`'e gider; kuyrukta tek özet (yenisi eskisinin yerine);
 * (2) gövde panelin şemasına birebir uyar (fazla alan yok), bakiyeler kasanın bakiyesiyle aynı;
 * (3) internet yokken bekler, gelince bir kez; yanıtı kaybolan gönderim aynı anahtarla yeniden;
 * (4) panel 400 (saat kayması) verirse kuyruk tıkanmaz, denetim kaydı düşer, sonraki özet yerine geçer;
 * (5) deneme kipinde özet `egitim: true` taşır (panel gerçek özetin yerine koymaz); deneme bitince `deneme_bitti` boş
 *     bakiyeyle ve `egitim: false` ile, bekleyen deneme özetinin yerine;
 * (6) panel son 24 saatte `stok` göndermediyse özet gitmez, bekler;
 * (7) kafe kasasında kayıt da istek de yok.
 * Panelin şeması: Asil yönetim paneli deposu src/lib/perakende/stok-kasa.ts `ozetSemasi` (`isoAn` ve `anMakul`
 * src/lib/perakende/stok-belgesi.ts) ve src/server/asilpos/stok-belgesi.ts (`AN_ILERI_PAYI_MS`)
 */

const PANEL = 'https://ladmin.example.test';
const DK = 60_000;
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
const kimlik = z.number().int().min(1).max(2_147_483_647);
const isoAn = z.iso
  .datetime({ offset: true })
  .transform((v) => new Date(v))
  .refine((d) => !Number.isNaN(d.getTime()) && d.getUTCFullYear() >= 2000 && d.getUTCFullYear() <= 2100);
// Seviye 3 (iç depolar): `v` 1 … 3; `depoBakiyeleri` yalnız `v` 3 ve üstünde (altında 400 `invalid`)
const OZET_SEMASI = z
  .object({
    v: z.number().int().min(1).max(3),
    sube: z.string(),
    kasa: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/),
    anahtar: z.string().regex(/^[A-Za-z0-9_-]{8,80}$/),
    egitim: z.boolean(),
    an: isoAn,
    neden: z.enum(['gun_sonu', 'belge', 'deneme_bitti']),
    gun: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .nullish(),
    bakiyeler: z.array(z.tuple([kimlik, z.number().finite()])).max(100_000),
    depoBakiyeleri: z
      .array(z.tuple([kimlik, kimlik, z.number().finite()]))
      .max(100_000)
      .optional(),
    disarida: z.number().int().min(0).max(2_147_483_647).optional(),
  })
  .strict()
  .refine((o) => o.v >= 3 || o.depoBakiyeleri === undefined, { path: ['depoBakiyeleri'] });
const AN_ILERI_PAYI_MS = 10 * DK;

// ─── Sahte panel ────────────────────────────────────────────────────────────
type Cevap = Response | 'ag' | 'yazip-kop' | null;
const panel = {
  stok: { isaret: '1', v: 1 } as unknown,
  belgeler: [] as unknown[],
  /** Özet ucuna gelen gövdeler (şemaya uyanlar ve uymayanlar) */
  ozetler: [] as Record<string, unknown>[],
  /** Panelin yazdığı özetler: tekrar anahtarı → gövde (aynı anahtar bir kez) */
  yazilan: new Map<string, Record<string, unknown>>(),
  ozetHatasi: null as null | ((n: number) => Cevap),
  istekler: [] as { method: string; path: string; q: URLSearchParams }[],
};
const gercekFetch = globalThis.fetch;
const ozetIstekleri = () => panel.istekler.filter((i) => i.path === '/api/panel/pos/stok/ozet');

async function sahtePanel(input: string | URL | Request, init?: RequestInit): Promise<Response> {
  const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
  const method = (init?.method ?? 'GET').toUpperCase();
  panel.istekler.push({ method, path: url.pathname, q: url.searchParams });
  const simdi = new Date().toISOString();
  if (url.pathname === '/api/panel/pos/baglanti') return Response.json({ ok: true, surum: '', baglanti: {}, ...(panel.stok ? { stok: panel.stok } : {}) });
  if (url.pathname === '/api/panel/pos/stok/belgeler') return Response.json({ v: 1, sube: 'marina', simdi, isaret: (panel.stok as { isaret: string }).isaret, belgeler: panel.belgeler, acik: [] });
  if (url.pathname === '/api/panel/pos/stok/ozet') {
    const govde = JSON.parse(String(init?.body)) as Record<string, unknown>;
    panel.ozetler.push(govde);
    const g = OZET_SEMASI.safeParse(govde);
    if (!g.success) return Response.json({ error: 'invalid', field: String(g.error.issues[0]?.path[0] ?? 'govde') }, { status: 400 });
    const h = panel.ozetHatasi?.(panel.ozetler.length);
    if (h === 'ag') throw new TypeError('fetch failed');
    if (h === 'yazip-kop') {
      panel.yazilan.set(g.data.anahtar, govde);
      throw new TypeError('fetch failed');
    }
    if (h) return h;
    if (panel.yazilan.has(g.data.anahtar)) return Response.json({ ok: true, simdi, tekrar: true });
    if (g.data.an.getTime() > Date.now() + AN_ILERI_PAYI_MS) return Response.json({ error: 'invalid', field: 'an' }, { status: 400 });
    panel.yazilan.set(g.data.anahtar, govde);
    return Response.json({ ok: true, simdi, tekrar: false });
  }
  if (url.pathname.startsWith('/api/panel/pos/stok/belge/')) return Response.json({ ok: true, simdi, tekrar: false });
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

const ozetKaydi = () => client.db.select().from(client.schema.outbox).all().filter((r) => r.target === 'lafmaliyet-stok-belge' && r.kind === 'ozet');
const stokKutusu = () => client.db.select().from(client.schema.outbox).all().filter((r) => r.target === 'lafmaliyet-stok-belge');
const gonder = () => sb.stokBelgeKuyrugunuGonder();
const denetim = (action: string) => client.db.select().from(client.schema.auditLog).all().filter((r) => r.action === action);
const durumYaz = (p: Record<string, unknown>) => {
  const d = (client.db.select().from(client.schema.syncState).all().find((r) => r.key === 'stok.belgeler')?.value ?? {}) as Record<string, unknown>;
  ayarlar.setSyncState('stok.belgeler', { ...d, ...p });
};
const sonGovde = () => OZET_SEMASI.parse(panel.ozetler.at(-1));

/** Gün açıksa kapatır (sayılan beklenen), kapanan günün tarihini döner */
async function gunuKapat(): Promise<string> {
  type Gun = { day: { date: string } | null; summary: { expectedCash: number } | null; closedToday: { id: string } | null };
  let x = await h.ok<Gun>('patron', 'GET', '/cash/day');
  if (!x.day) {
    // Bugünün günü kapandıysa yeniden açılır (yeni gün 05:00'ten önce açılmaz)
    if (x.closedToday) await h.ok('patron', 'POST', `/cash/days/${x.closedToday.id}/reopen`, { reason: 'Test' });
    else await h.ok('patron', 'POST', '/cash/day/open', { openingCash: 0 });
    x = await h.ok<Gun>('patron', 'GET', '/cash/day');
  }
  await h.ok('patron', 'POST', '/cash/day/close', { countedCash: x.summary?.expectedCash ?? 0 });
  return x.day!.date;
}

describe('kafe kasası (profil varsayılan)', () => {
  it('gün sonunda, belgeden sonra ve deneme bitince kayıt da istek de yok', async () => {
    await bd.pullConnections();
    // Gerçek gün sonu, zamanlayıcının olay dinleyicisiyle
    const jobs = await import('../server/jobs');
    const { bus } = await import('../server/lib/events');
    bus.on('event', jobs.onJobEvent);
    try {
      await gunuKapat();
      await new Promise((r) => setTimeout(r, 100));
    } finally {
      bus.off('event', jobs.onJobEvent);
    }
    expect(sb.stokOzetiYaz('gun_sonu', { gun: '2026-12-18' })).toBe(false);
    expect(sb.stokOzetiYaz('belge')).toBe(false);
    expect(sb.stokOzetiYaz('deneme_bitti')).toBe(false);
    sb.stokOzetiGunSonu();
    await gonder();
    expect(stokKutusu()).toEqual([]);
    expect(panel.istekler.filter((i) => i.path.startsWith('/api/panel/pos/stok/'))).toEqual([]);
  });
});

describe('mağaza kasası', () => {
  const ids = { nevresim: '', havlu: '', kumas: '', servis: '', bos: '', gizli: '' };
  beforeAll(async () => {
    const { profilHaber } = await import('../server/sync/panel-profil');
    expect(['uygulandi', 'ayni']).toContain(profilHaber(PERAKENDE_KE));
    ayarlar.updateSettings({ demoMode: false, okcProvider: 'kapali' });
    for (const [who, pin] of Object.entries(PINS)) await h.login(who, pin);
    const kat = client.db.select().from(client.schema.categories).all().find((c) => !c.extSource)!.id;
    const yeni = async (body: Record<string, unknown>) => (await h.ok<{ id: string }>('patron', 'POST', '/admin/products', { categoryId: kat, kdvRate: 16, price: 100000, ...body })).id;
    ids.nevresim = await yeni({ name: 'Nevresim takımı Bej', barcode: '6001234567890', sku: 'NV-BEJ-200' });
    ids.havlu = await yeni({ name: 'Havlu Gri', barcode: '6001234567906' });
    ids.kumas = await yeni({ name: 'Perdelik kumaş', barcode: '6001234567913', saleUnit: 'metre' });
    ids.servis = await yeni({ name: 'Montaj hizmeti', barcode: '6001234567920', isService: true });
    ids.bos = await yeni({ name: 'Yastık kılıfı', barcode: '6001234567937' });
    ids.gizli = await yeni({ name: 'Eski model', barcode: '6001234567944' });
    const { schema, db } = client;
    // Panelin perakende kalemleri kasada `extSource: 'panel'`, `extId: 'r<numara>'` (menü eşitlemesi böyle yazar)
    for (const [id, r] of [
      [ids.nevresim, 'r184'],
      [ids.kumas, 'r186'],
      [ids.servis, 'r188'],
      [ids.bos, 'r187'],
      [ids.gizli, 'r189'],
    ] as const)
      db.update(schema.products).set({ extSource: 'panel', extId: r }).where(eq(schema.products.id, id)).run();
    // Satış dışı (gizli) ve hareketsiz ürün stoklu değildir
    db.update(schema.products).set({ hidden: true }).where(eq(schema.products.id, ids.gizli)).run();
    const at = Date.now() - 60 * DK;
    for (const [id, qty] of [
      [ids.nevresim, 5],
      [ids.havlu, 3],
      [ids.kumas, 2.5],
    ] as const) {
      db.insert(schema.stockMoves).values({ productId: id, qty, type: 'iade', ref: 'test', at, userId: null }).run();
      db.insert(schema.stockBalances).values({ productId: id, qty, updatedAt: at }).run();
    }
    await bd.pullConnections();
    panel.istekler = [];
  });
  beforeEach(() => {
    panel.ozetHatasi = null;
    internet.resetInternet();
  });

  /** Kasanın kimliksiz stoklu ürünleri: hizmet değil, satışta ya da bakiyeli, perakende kimliği yok (kurulumun ürünleri dahil) */
  const kimliksizStoklu = () => {
    const { schema, db } = client;
    const bakiyeli = new Set(db.select().from(schema.stockBalances).all().map((b) => b.productId));
    return db
      .select()
      .from(schema.products)
      .all()
      .filter((p) => !p.isService && (!p.hidden || bakiyeli.has(p.id)) && !(p.extSource === 'panel' && /^r\d+$/.test(p.extId ?? ''))).length;
  };

  it('(1)(2) gün kapanınca tek özet kuyruğa girer ve panele gider; gövde panelin şemasına birebir uyar, bakiyeler kasanınki', async () => {
    const jobs = await import('../server/jobs');
    const { bus } = await import('../server/lib/events');
    // Zamanlayıcının olay dinleyicisi (startJobs'ın kurduğu): gün sonu `cash` `day.closed` yayar
    bus.on('event', jobs.onJobEvent);
    let gun: string;
    try {
      gun = await gunuKapat();
      await new Promise((r) => setTimeout(r, 100));
    } finally {
      bus.off('event', jobs.onJobEvent);
    }
    expect(ozetIstekleri()).toHaveLength(1);
    expect(ozetIstekleri()[0]!.q.get('sube')).toBe('marina');
    const ham = panel.ozetler.at(-1)!;
    expect(Object.keys(ham).sort()).toEqual(['an', 'anahtar', 'bakiyeler', 'disarida', 'egitim', 'gun', 'kasa', 'neden', 'sube', 'v']);
    const g = sonGovde();
    expect(g).toMatchObject({ v: 1, sube: 'marina', egitim: false, neden: 'gun_sonu', gun });
    // Perakende kimliği olan bütün stoklu ürünler, sıfır dahil, kimliğe göre; hizmet ve satış dışı hareketsiz ürün yok
    expect(g.bakiyeler).toEqual([
      [184, 5],
      [186, 2.5],
      [187, 0],
    ]);
    expect(g.disarida).toBe(kimliksizStoklu());
    expect(g.disarida).toBeGreaterThanOrEqual(1);
    expect(Math.abs(g.an.getTime() - Date.now())).toBeLessThan(5_000);
    // Kuyrukta tek kayıt, gitti
    const k = ozetKaydi();
    expect(k).toHaveLength(1);
    expect(k[0]!.sentAt).not.toBeNull();
    expect((k[0]!.payload as { govde: { anahtar: string } }).govde.anahtar).toBe(g.anahtar);
    // Yönetim › Stok'un "panele gidecek" sayısına özet girmez
    expect((await h.ok<{ gidecek: number }>('patron', 'GET', '/stock/belgeler')).gidecek).toBe(0);
  });

  it('(3) internet yokken bekler, kuyrukta tek özet (yenisi eskisinin yerine); gelince bir kez gider', async () => {
    panel.istekler = [];
    internet.noteUnreachable(new TypeError('fetch failed'));
    expect(sb.stokOzetiYaz('belge')).toBe(true);
    expect(sb.stokOzetiYaz('gun_sonu', { gun: '2026-12-18' })).toBe(true);
    await gonder();
    expect(ozetIstekleri()).toEqual([]);
    const k = ozetKaydi();
    expect(k).toHaveLength(1);
    expect(k[0]!.sentAt).toBeNull();
    const anahtar = (k[0]!.payload as { govde: { anahtar: string; neden: string } }).govde;
    expect(anahtar.neden).toBe('gun_sonu');
    internet.noteReachable();
    const { catchUp } = await import('../server/sync/catch-up');
    await catchUp();
    await gonder();
    await catchUp();
    expect(ozetIstekleri()).toHaveLength(1);
    expect(sonGovde()).toMatchObject({ neden: 'gun_sonu', gun: '2026-12-18', anahtar: anahtar.anahtar });

    // Panel yazar ama yanıt kaybolur: aynı anahtarla yeniden gider, panel tekrar der; kayıt gitti olur
    panel.istekler = [];
    let kop = true;
    panel.ozetHatasi = () => (kop ? ((kop = false), 'yazip-kop') : null);
    sb.stokOzetiYaz('belge');
    await gonder();
    expect(ozetIstekleri()).toHaveLength(1);
    expect(ozetKaydi()[0]!.sentAt).toBeNull();
    internet.noteReachable();
    client.db.update(client.schema.outbox).set({ nextAttemptAt: 0 }).where(eq(client.schema.outbox.kind, 'ozet')).run();
    await gonder();
    expect(ozetIstekleri()).toHaveLength(2);
    const [a, b] = panel.ozetler.slice(-2) as { anahtar: string; an: string }[];
    expect(b!.anahtar).toBe(a!.anahtar);
    expect(b!.an).toBe(a!.an);
    expect(ozetKaydi()[0]!.sentAt).not.toBeNull();
  });

  it('(4) panel 400 (saat kayması, field: an): kuyruk tıkanmaz, denetim kaydı düşer; sonraki özet yerine geçer', async () => {
    panel.istekler = [];
    // Kasanın ölçtüğü fark 20 dk: `an` panelin saatinden 10 dakikadan çok ileri
    durumYaz({ saatFarki: 20 * DK });
    sb.stokOzetiYaz('belge');
    // Aynı turda bekleyen bir belge bildirimi: özetin reddi onu tutmaz
    client.db
      .insert(client.schema.outbox)
      .values({
        target: 'lafmaliyet-stok-belge',
        kind: 'durum',
        dedupeKey: 'durum:701',
        payload: { yol: 'durum', govde: { v: 1, sube: 'marina', kasa: 'kasa-test-01', anahtar: 'durum-anahtar-701', belge: 701, surum: 1, egitim: false, durum: 'bekliyor', neden: 'bicim' }, ozet: { tur: null, neden: 'bicim', sayi: null } },
        createdAt: Date.now(),
        nextAttemptAt: Date.now(),
      })
      .run();
    await gonder();
    expect(ozetIstekleri()).toHaveLength(1);
    const k = ozetKaydi()[0]!;
    expect(k.response).toEqual({ reddedildi: true });
    expect(k.lastError).toContain('alan: an');
    expect(k.nextAttemptAt - Date.now()).toBeGreaterThan(300 * 86400_000);
    const d = denetim('stok.bildirim_reddedildi').at(-1)!;
    expect(d.entity).toBe('stok_ozet');
    expect(d.message).toContain('Stok özeti (belge uygulaması)');
    expect(d.message).toContain('saati denetleyin');
    expect(panel.istekler.some((i) => i.path === '/api/panel/pos/stok/belge/durum')).toBe(true);
    expect(stokKutusu().find((r) => r.dedupeKey === 'durum:701')!.sentAt).not.toBeNull();
    // Reddedilen özet yeniden denenmez
    await gonder();
    expect(ozetIstekleri()).toHaveLength(1);
    // Saat düzeldi: sonraki özet reddedilenin yerine geçer ve gider
    durumYaz({ saatFarki: 0 });
    sb.stokOzetiYaz('belge');
    expect(ozetKaydi()).toHaveLength(1);
    expect(ozetKaydi()[0]!.response).toBeNull();
    await gonder();
    expect(ozetIstekleri()).toHaveLength(2);
    expect(ozetKaydi()[0]!.sentAt).not.toBeNull();
  });

  it('(1) belge uygulamasından sonra turda bir özet; bakiye uygulamadan sonraki', async () => {
    panel.istekler = [];
    const onay = new Date(Date.now() - 10 * DK).toISOString();
    const mk = (id: number, adet: number) => ({ id, surum: 1, tur: 'mal_kabul', durum: 'onaylandi', onaylandi: onay, onaylayan: 'Ayşe Mwangi', satirlar: [[184, '6001234567890', 'NV-BEJ-200', adet]] });
    panel.belgeler = [mk(501, 10), mk(502, 2)];
    panel.stok = { isaret: '2', v: 1 };
    await bd.pullConnections();
    await sb.stokBelgeTuru({ neden: 'soru' });
    await gonder();
    expect(panel.istekler.filter((i) => i.path === '/api/panel/pos/stok/belge/uygulandi')).toHaveLength(2);
    expect(ozetIstekleri()).toHaveLength(1);
    const g = sonGovde();
    expect(g).toMatchObject({ neden: 'belge', egitim: false });
    expect(g.gun).toBeUndefined();
    expect(g.bakiyeler).toContainEqual([184, 17]);
    // Uygulanan belge yokken tur özet yazmaz
    panel.stok = { isaret: '3', v: 1 };
    await bd.pullConnections();
    await sb.stokBelgeTuru({ neden: 'soru' });
    await gonder();
    expect(ozetIstekleri()).toHaveLength(1);
  });

  it('(6) panel son 24 saatte stok göndermediyse özet gitmez, bekler; panel yeniden gönderince gider', async () => {
    panel.istekler = [];
    panel.stok = null;
    await bd.pullConnections();
    durumYaz({ panelAt: Date.now() - 25 * 60 * DK });
    expect(sb.stokOzetiYaz('belge')).toBe(true);
    await gonder();
    expect(ozetIstekleri()).toEqual([]);
    expect(ozetKaydi()[0]!.sentAt).toBeNull();
    panel.stok = { isaret: '3', v: 1 };
    await bd.pullConnections();
    await gonder();
    expect(ozetIstekleri()).toHaveLength(1);
  });

  it('(5) deneme kipinde egitim: true; denemenin stok silmesi deneme_bitti özetini boş bakiyeyle, egitim false ile bekleyen deneme özetinin yerine yazar', async () => {
    panel.istekler = [];
    ayarlar.updateSettings({ demoMode: true });
    sb.stokOzetiYaz('belge');
    await gonder();
    expect(sonGovde()).toMatchObject({ neden: 'belge', egitim: true });
    // Deneme özeti kuyrukta beklerken deneme biter: yerine deneme_bitti
    internet.noteUnreachable(new TypeError('fetch failed'));
    sb.stokOzetiYaz('gun_sonu', { gun: '2026-12-18' });
    expect((ozetKaydi()[0]!.payload as { govde: { egitim: boolean } }).govde.egitim).toBe(true);
    // Deneme açık gün varken bitmez (gün bu dosyanın ilk testinde kapandı)
    if ((await h.ok<{ day: unknown }>('patron', 'GET', '/cash/day')).day) await gunuKapat();
    // Kasa, mağazanın stoğunu silecek bitirmeyi reddeder (tests/deneme-stok-bekcisi.test.ts); silmenin stok adımları doğrudan
    const ret = await h.call<{ code: string }>('patron', 'POST', '/admin/deneme/bitir', { pin: PINS.patron, newPin: '482915' });
    expect([ret.status, ret.json.code]).toEqual([409, 'stok_korunuyor']);
    await stoguBosalt();
    const k = ozetKaydi();
    expect(k).toHaveLength(1);
    expect((k[0]!.payload as { govde: Record<string, unknown> }).govde).toMatchObject({ neden: 'deneme_bitti', egitim: false, bakiyeler: [], disarida: 0 });
    internet.noteReachable();
    await gonder();
    const ham = panel.ozetler.at(-1)!;
    expect(Object.keys(ham).sort()).toEqual(['an', 'anahtar', 'bakiyeler', 'disarida', 'egitim', 'kasa', 'neden', 'sube', 'v']);
    expect(sonGovde()).toMatchObject({ neden: 'deneme_bitti', egitim: false, bakiyeler: [] });
    // Deneme özeti ve deneme_bitti: bekleyen gün sonu deneme özeti hiç gitmedi
    expect(ozetIstekleri()).toHaveLength(2);
    expect(panel.ozetler.some((o) => o.neden === 'gun_sonu' && o.egitim === true)).toBe(false);
  });
});
