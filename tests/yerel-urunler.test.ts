import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { inArray } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDays, businessDate } from '@shared/time';
import { type Harness, startApp } from './harness';

/**
 * K7 (HER-ÜRÜN kasa payı; docs/03-ENTEGRASYON.md §4.13): gün sonu gövdesi gönderim anında kasada açılmış (kaynağı boş)
 * ürünlerin listesini `localProducts` alanında taşır. Siteli/panelli ürün, hizmet ve sahibin kaldırdığı adlar girmez;
 * aynı adlı siteli kopyası olan yerel ürün `twin` ile işaretlenir; liste bütçeye sığar, giden kutusunda saklanmaz, kişisel
 * veri taşımaz.
 */

let h: Harness;
let server: Server;
const posts: Record<string, unknown>[] = [];

type Yerel = {
  id: string;
  name: string;
  category: string | null;
  posNames: string[];
  price: number;
  priceL: number | null;
  kdv: number;
  active: boolean;
  hidden: boolean;
  twin: { source: string; name: string; siteMenuId: string | null; panelId: string | null; count: number; hidden: boolean } | null;
};
type Liste = { version: number; at: string; total: number; truncated: number; twins: number; items: Yerel[] };

beforeAll(async () => {
  server = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      const url = new URL(req.url ?? '/', 'http://x');
      const body = raw ? JSON.parse(raw) : null;
      if (url.pathname !== '/api/pos/gun') {
        res.writeHead(404, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: 'not_found' }));
        return;
      }
      posts.push(body);
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true, date: body?.date, lines: 0, matched: 0, unmatched: [], counted: true }));
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  h = await startApp({ LAFMALIYET_URL: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, LAFMALIYET_SYNC_SECRET: 'p'.repeat(48) });
  const { updateSettings } = await import('../server/lib/settings');
  updateSettings({ demoMode: false, okcProvider: 'kapali' });
});

afterAll(() => {
  server.close();
  h.cleanup();
});

async function mod() {
  const { db, schema } = await import('../server/db/client');
  const { eq, isNull, and } = await import('drizzle-orm');
  const { ulid } = await import('../server/lib/ids');
  const lm = await import('../server/sync/lafmaliyet');
  const yu = await import('../server/sync/yerel-urunler');
  return { db, schema, eq, isNull, and, ulid, lm, yu };
}

let n = 0;
async function closedDay() {
  const { db, schema, ulid } = await mod();
  const id = ulid();
  const at = Date.now() - 3600_000;
  const date = addDays(businessDate(Date.now()), -(80 + ++n));
  db.insert(schema.businessDays).values({ id, date, zNo: 700 + n, openedAt: at, openingCash: 0, closedAt: at + 60_000, trainingDay: false }).run();
  return { id, date };
}

async function send(id: string) {
  const { db, schema, eq, lm } = await mod();
  const key = lm.enqueueDay(id)!;
  db.update(schema.outbox).set({ nextAttemptAt: 0 }).where(eq(schema.outbox.dedupeKey, key)).run();
  await lm.flushOutbox();
  return { body: posts.at(-1)!, key };
}

describe('gün sonunda yerel ürünler (localProducts)', () => {
  const ids: Record<string, string> = {};

  let ilk: Liste;
  it('kurulumun yerel ürünü (Yenilebilir bardak) gider; alan her gün sonunda var (panel "yok"u "bilinmiyor"dan ayırır)', async () => {
    const day = await closedDay();
    const { body } = await send(day.id);
    ilk = body.localProducts as Liste;
    expect(ilk).toMatchObject({ version: 1, truncated: 0, twins: 0 });
    expect(ilk.items.map((i) => i.name)).toEqual(['Yenilebilir bardak']);
    expect(ilk.items[0]).toMatchObject({ posNames: ['YENİLEBİLİR BARDAK'], price: 80, priceL: null, twin: null });
    expect(ilk.total).toBe(1);
    expect(Date.parse(ilk.at)).toBeGreaterThan(0);
  });

  it('kaynağı boş ürünler gider; siteli, hizmet ve kaldırılan adlar girmez; ikiz işaretli; sıra görünen, ikizli, gizli', async () => {
    const { db, schema, eq, and, isNull, ulid } = await mod();
    const site = db
      .select()
      .from(schema.products)
      .where(and(eq(schema.products.extSource, 'laffogato'), eq(schema.products.isService, false), isNull(schema.products.extRemovedAt)))
      .all()
      .find((p) => p.siteMenuId)!;
    expect(site).toBeTruthy();
    const kat = db.select().from(schema.categories).where(eq(schema.categories.id, site.categoryId)).get()!;
    const ekle = (key: string, v: Partial<typeof schema.products.$inferInsert> & { name: string }) => {
      ids[key] = ulid();
      db.insert(schema.products)
        .values({ id: ids[key], categoryId: kat.id, price: 9000, kdvRate: 10, ...v })
        .run();
    };
    ekle('cay', { name: 'Papatya Çayı', price: 9000 });
    ekle('java', { name: 'Java House Latte', price: 15000, priceL: 17500, posName: 'JAVA LATTE', active: false });
    // Siteli ürünle aynı ad (büyük harf, Türkçe harf farkı sayılmaz): ikiz
    ekle('ikiz', { name: site.name.toLocaleUpperCase('tr-TR'), price: site.price, priceL: site.priceL });
    ekle('gizli', { name: 'Eski Kurabiye', hidden: true });
    ekle('kaldir', { name: "L'Af Chocolate", hidden: true });
    ekle('temiz', { name: 'deneme 2' });
    ekle('hizmet', { name: 'Doğum günü paketi', isService: true });

    const day = await closedDay();
    const { body, key } = await send(day.id);
    const l = body.localProducts as Liste;
    const benim = new Set(Object.values(ids));
    // Görünen ikizsizler ada göre (kurulumun ürünüyle birlikte), sonra ikizli, en sonda gizli
    expect(l.items.map((i) => i.id)).toEqual([ids.java, ids.cay, ilk.items[0]!.id, ids.ikiz, ids.gizli]);
    expect(l).toMatchObject({ total: 5, truncated: 0, twins: 1 });
    const [java, cay, ikiz, gizli] = l.items.filter((i) => benim.has(i.id));
    expect(cay).toEqual({ id: ids.cay, name: 'Papatya Çayı', category: kat.name, posNames: ['PAPATYA ÇAYI'], price: 90, priceL: null, kdv: 10, active: true, hidden: false, twin: null });
    expect(java).toMatchObject({ posNames: ['JAVA LATTE MEDIUM', 'JAVA LATTE LARGE'], price: 150, priceL: 175, active: false, twin: null });
    expect(ikiz!.twin).toEqual({ source: 'laffogato', name: site.name, siteMenuId: site.siteMenuId, panelId: null, count: 1, hidden: site.hidden });
    expect(gizli).toMatchObject({ hidden: true, twin: null });
    // Kişisel veri ve maliyet yok; alan workedStaffRefs'ten önce (o alan bağlıyken sonda kalır)
    expect(JSON.stringify(l)).not.toMatch(/cost|description|createdBy|Kasa"|Patron/);

    // Giden kutusunda saklanmaz: her gönderimde yeniden çıkar
    const row = db.select().from(schema.outbox).where(eq(schema.outbox.dedupeKey, key)).all().at(-1)!;
    expect(row.sentAt).not.toBeNull();
    expect('localProducts' in (row.payload as Record<string, unknown>)).toBe(false);
  });

  it('ikizin yerel kopyası gizlenince (MARINA-İKİZ) yine listede, gizli ve ikizli', async () => {
    const { db, schema, eq } = await mod();
    db.update(schema.products).set({ hidden: true }).where(eq(schema.products.id, ids.ikiz!)).run();
    const day = await closedDay();
    const l = (await send(day.id)).body.localProducts as Liste;
    const ikiz = l.items.find((i) => i.id === ids.ikiz)!;
    expect(ikiz.hidden).toBe(true);
    expect(ikiz.twin?.source).toBe('laffogato');
    // Gizliler sonda (ikizli ya da ikizsiz, ada göre)
    expect(l.items.slice(-2).every((i) => i.hidden)).toBe(true);
  });

  it('kasanın gizli platform ürünleri ("Platform ücreti", "Platform ürünü") girmez: panelde "Panele al" çıkmasın', async () => {
    const { db, schema, ulid, yu } = await mod();
    const { PLATFORM_FEE_POS_NAME, PLATFORM_UNMATCHED_POS_NAME } = await import('@shared/pos-name');
    const kat = db.select().from(schema.categories).all()[0]!;
    // server/delivery/service.ts feeProductId / unmatchedProductId ile aynı satırlar (kaynağı boş, hizmet işaretsiz)
    const ucret = ulid();
    const urun = ulid();
    db.insert(schema.products)
      .values([
        { id: ucret, categoryId: kat.id, name: 'Platform ücreti', description: 'Paket platformunun teslimat ya da ambalaj ücreti', price: 0, kdvRate: 20, hidden: true, posName: PLATFORM_FEE_POS_NAME, sort: 999 },
        { id: urun, categoryId: kat.id, name: 'Platform ürünü', description: 'Paket platformundan gelen, kasada karşılığı olmayan kalem', price: 0, kdvRate: 10, hidden: true, posName: PLATFORM_UNMATCHED_POS_NAME, sort: 999 },
      ])
      .run();
    const day = await closedDay();
    const l = (await send(day.id)).body.localProducts as Liste;
    const gidenler = l.items.map((i) => i.id);
    expect(gidenler).not.toContain(ucret);
    expect(gidenler).not.toContain(urun);
    expect(l.items.some((i) => /PLATFORM ÜCRETİ|PLATFORM ÜRÜNÜ/.test(i.posNames.join(' ')))).toBe(false);
    expect(l.total).toBe(l.items.length);
    expect(yu.yerelUrunler().map((u) => u.id)).not.toContain(ucret);
  });

  it('panelin şemasına uymayan kalem girmez (tek kalem bütün listeyi düşürmesin); uzun ikiz kimliği null gider', async () => {
    const { db, schema, ulid, yu } = await mod();
    const kat = db.select().from(schema.categories).all()[0]!;
    const k: Record<string, string> = { bosluk: ulid(), pahali: ulid(), pahaliL: ulid(), sinir: ulid(), ikiz: ulid(), dis: ulid(), bosluklu: ulid() };
    const uzun = `mnu-${'9'.repeat(60)}`;
    db.insert(schema.products)
      .values([
        { id: k.bosluk!, categoryId: kat.id, name: '   ', price: 1000, kdvRate: 10 },
        { id: k.pahali!, categoryId: kat.id, name: 'Çok Pahalı', price: 100_000_001, kdvRate: 10 },
        { id: k.pahaliL!, categoryId: kat.id, name: 'Çok Pahalı Büyük', price: 1000, priceL: 100_000_001, kdvRate: 10 },
        { id: k.sinir!, categoryId: kat.id, name: 'Tam Sınır', price: 100_000_000, kdvRate: 10 },
        { id: k.dis!, categoryId: kat.id, name: 'Uzun Kimlikli Kek', price: 5000, kdvRate: 10, extSource: 'laffogato', extId: uzun, siteMenuId: uzun },
        { id: k.ikiz!, categoryId: kat.id, name: 'UZUN KİMLİKLİ KEK', price: 5000, kdvRate: 10 },
        { id: k.bosluklu!, categoryId: kat.id, name: '  Bol   Boşluklu  Kurabiye ', price: 3000, kdvRate: 10 },
      ])
      .run();
    const l = yu.yerelUrunler();
    const byId = new Map(l.map((u) => [u.id, u]));
    expect(byId.has(k.bosluk!)).toBe(false);
    expect(byId.has(k.pahali!)).toBe(false);
    expect(byId.has(k.pahaliL!)).toBe(false);
    expect(byId.get(k.sinir!)?.price).toBe(1_000_000);
    expect(byId.get(k.ikiz!)?.twin).toMatchObject({ source: 'laffogato', siteMenuId: null, panelId: null });
    expect(byId.get(k.bosluklu!)?.name).toBe('Bol Boşluklu Kurabiye');
    // Panelin sınırları: ad dolu ve kırpılmış, fiyat 0–1.000.000 TL, KDV tamsayı, ikiz kimliği en çok 40
    for (const u of l) {
      expect(u.name.trim()).toBe(u.name);
      expect(u.name.length).toBeGreaterThan(0);
      expect(u.posNames.every((n) => n.trim().length > 0 && n.length <= 160)).toBe(true);
      expect(u.price).toBeLessThanOrEqual(yu.FIYAT_EN_COK_TL);
      expect(u.priceL ?? 0).toBeLessThanOrEqual(yu.FIYAT_EN_COK_TL);
      expect((u.twin?.siteMenuId ?? '').length).toBeLessThanOrEqual(40);
      expect((u.twin?.panelId ?? '').length).toBeLessThanOrEqual(40);
    }
    db.delete(schema.products).where(inArray(schema.products.id, Object.values(k))).run();
  });

  it('bütçe: gövde sınıra yakınsa liste kısalır, sayılar kalır; boş listeye bile yer yoksa alan hiç gitmez', async () => {
    const { yu } = await mod();
    const tam = yu.yerelUrunAlani(0)!;
    expect(tam.items.length).toBe(tam.total);
    // Yer yok: boş liste nesnesi değil null (panel önceki tam listeyi boş listeyle ezmesin)
    expect(yu.yerelUrunAlani(yu.GUN_GOVDE_BAYT)).toBeNull();
    const bosBayt = Buffer.byteLength(JSON.stringify({ ...tam, items: [], truncated: tam.total }), 'utf8');
    expect(yu.yerelUrunAlani(yu.GUN_GOVDE_BAYT - bosBayt - 32)).toMatchObject({ total: tam.total, truncated: tam.total, twins: tam.twins, items: [] });
    // Yalnız bir ürünlük yer
    const tekBayt = Buffer.byteLength(JSON.stringify({ ...tam, items: tam.items.slice(0, 1), truncated: tam.total - 1 }), 'utf8');
    const kisa = yu.yerelUrunAlani(yu.GUN_GOVDE_BAYT - tekBayt - 40)!;
    expect(kisa.items.map((i) => i.id)).toEqual([tam.items[0]!.id]);
    expect(kisa.truncated).toBe(tam.total - 1);
    expect(Buffer.byteLength(JSON.stringify(kisa), 'utf8')).toBeLessThanOrEqual(tekBayt + 8);
  });

  it('çok ürün: en çok 400 ürün ve 96 KB; kalanlar truncated', async () => {
    const { db, schema, ulid, yu } = await mod();
    const kat = db.select().from(schema.categories).all()[0]!;
    const rows = Array.from({ length: 450 }, (_, i) => ({ id: ulid(), categoryId: kat.id, name: `Toplu Ürün ${String(i).padStart(3, '0')} ${'x'.repeat(100)}`, price: 1000, kdvRate: 10 }));
    db.insert(schema.products).values(rows).run();
    const l = yu.yerelUrunAlani(0)!;
    expect(l.total).toBeGreaterThan(450);
    expect(l.items.length).toBeLessThanOrEqual(yu.YEREL_URUN_EN_COK);
    expect(Buffer.byteLength(JSON.stringify(l), 'utf8')).toBeLessThanOrEqual(yu.YEREL_URUN_BAYT);
    expect(l.truncated).toBe(l.total - l.items.length);
    expect(l.items.every((i) => i.name.length <= 120)).toBe(true);
  });
});
