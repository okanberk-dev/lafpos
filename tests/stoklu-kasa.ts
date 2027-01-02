import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { eq, sql } from 'drizzle-orm';
import { expect, vi } from 'vitest';
import { z } from 'zod';
import type { OrderDTO } from '@shared/types';
import { type Harness, PINS, startApp } from './harness';

/**
 * Denemesi süren mağaza kasası ve sahte panel (denemeyi stoğu koruyarak bitirme testlerinin ortak kurulumu). Belgeler panelin
 * listesinden, satışlar kasanın uçlarından gelir; saat elle ilerler (`ilerle`), böylece satışın sayımdan önce mi sonra mı
 * olduğu bellidir. Sahte panel `gecis` gövdesini sözleşmenin şemasıyla ve kendi kataloğuyla denetler
 */
export const PANEL = 'https://ladmin.example.test';
export const DK = 60_000;
export const DEPO = 4;
export const YENI_PIN = '482915';
const KE_VERGI = { varsayilan: 'B', kodlar: [{ kod: 'B', oran: 16 }] };
export const STOKLU = { v: 1, ulke: 'KE', isTuru: 'perakende', sektor: 'ev_yasam', paraBirimi: 'KES', yerel: 'en-KE', kesir: 0, dil: 'en', vergi: KE_VERGI, ozellikler: ['barkod', 'mobilpara', 'stok', 'iade'] } as const;
export const STOKSUZ = { ...STOKLU, ozellikler: ['barkod', 'mobilpara', 'iade'] } as const;

const kimlik = z.number().int().min(1).max(2_147_483_647);
const tamSayi32 = z.number().int().min(-2_147_483_648).max(2_147_483_647);
const isoAn = z.iso.datetime({ offset: true });
export const gecisSemasi = z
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
export type Gecis = z.infer<typeof gecisSemasi>;
/** Kasadan depo transferi: panelin `transferSemasi`'nin kopyası (Asil yönetim paneli src/lib/perakende/stok-kasa.ts) */
export const transferSemasi = z
  .object({
    v: z.literal(4),
    sube: z.string(),
    kasa: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/),
    islem: z.uuid(),
    egitim: z.boolean(),
    an: isoAn,
    depo: kimlik,
    onaylayan: z.string().trim().min(1).max(60),
    isteyen: z.string().trim().min(1).max(60).nullish(),
    satirlar: z.array(z.tuple([kimlik, z.number().int().min(1).max(2_147_483_647)])).min(1).max(200),
    bakiyeler: z.array(z.tuple([kimlik, z.number().finite()])).max(200),
    depoBakiyeleri: z.array(z.tuple([kimlik, kimlik, z.number().finite()])).max(400),
  })
  .strict();
export type Transfer = z.infer<typeof transferSemasi>;

interface Istek {
  yol: string;
  q: URLSearchParams;
  body: Record<string, unknown> | null;
}
export interface SayimAyari {
  depo?: number;
  bolum?: number[];
  sifirla?: boolean;
  red?: number[];
  /** Okutmaların anı (varsayılan şimdi) */
  an?: number;
}

export async function stokluKasa(bas = Date.parse('2026-12-10T06:00:00Z')) {
  let simdi = bas;
  vi.useFakeTimers({ toFake: ['Date'], now: simdi });
  const ilerle = (ms = DK) => {
    vi.setSystemTime((simdi += ms));
    return simdi;
  };
  /** Saat ne kadar ilerlerse ilerlesin personel oturumda kalır */
  const oturumTazele = () => db.update(schema.sessions).set({ lastSeenAt: simdi, expiresAt: simdi + 30 * 86400_000 }).run();
  const ertesiGun = () => {
    ilerle(24 * 60 * DK);
    oturumTazele();
  };
  const panel = {
    v: 4,
    isaret: 0,
    belgeler: [] as unknown[],
    /** Panelde açık belgelerin başlıkları (kasadan okutulabilenler) */
    acik: [] as unknown[],
    arsiv: [] as Record<string, unknown>[],
    /** Panelin kataloğu: dışındaki ürünü taşıyan mesaj 400 alır */
    katalog: new Set([1, 2, 3, 4, 5, 6, 8, 10]),
    istekler: [] as Istek[],
    hatalar: [] as string[],
    /** Bildirimler gitmesin (panel hata veriyor) */
    kapali: false,
    /** Kasadan gelen transferler: işlem → belge (aynı işlem ikinci belge açmaz); `transferYaniti` doluysa yanıtın yerine geçer */
    transferler: new Map<string, Transfer & { belge: number }>(),
    transferYaniti: null as null | (() => Response | 'ag'),
    /** Kısa stok sorusunun yanıtındaki aralık ve iş; `isaretYaniti` doluysa yanıtın kendisi ('ag': yanıt gelmez) */
    sonra: 3 as unknown,
    suren: true as unknown,
    isaretYaniti: null as null | (() => Response | 'ag'),
  };
  const gercekFetch = globalThis.fetch;
  async function sahtePanel(input: string | URL | Request, init?: RequestInit): Promise<Response> {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    const i: Istek = { yol: url.pathname.replace('/api/panel/pos/', ''), q: url.searchParams, body: typeof init?.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : null };
    panel.istekler.push(i);
    const an = new Date().toISOString();
    if (i.yol === 'baglanti') return Response.json({ ok: true, surum: '', baglanti: {}, stok: { isaret: String(panel.isaret), v: panel.v } });
    if (i.yol === 'stok/isaret') {
      const y = panel.isaretYaniti?.();
      if (y === 'ag') throw new TypeError('fetch failed');
      return y ?? Response.json({ ok: true, stok: { isaret: String(panel.isaret), v: panel.v }, sonra: panel.sonra, suren: panel.suren, simdi: an });
    }
    if (i.yol === 'stok/belgeler') return Response.json({ v: Number(i.q.get('v')), sube: 'marina', simdi: an, isaret: String(panel.isaret), depolar: [{ id: DEPO, ad: 'Arka depo', kod: null, aktif: true }], belgeler: panel.belgeler, acik: panel.acik });
    if (i.yol === 'stok/uygulananlar') {
      const ids = i.q.get('belge')?.split(',').map(Number);
      return Response.json({ v: 4, sube: 'marina', simdi: an, belgeler: panel.arsiv.filter((b) => !ids || ids.includes(b.id as number)) });
    }
    if (panel.kapali && i.yol.startsWith('stok/')) return new Response(null, { status: 503 });
    if (i.yol === 'stok/gecis') {
      const g = gecisSemasi.safeParse(i.body);
      if (!g.success || g.data.duzeltmeler.some((d) => !panel.katalog.has(d[1]))) {
        panel.hatalar.push('gecis');
        return Response.json({ error: 'invalid', field: 'duzeltmeler' }, { status: 400 });
      }
      return Response.json({ ok: true, simdi: an, tekrar: false, yok: [], baskaKasa: [] });
    }
    if (i.yol === 'stok/transfer') {
      const g = transferSemasi.safeParse(i.body);
      if (!g.success) {
        panel.hatalar.push('transfer');
        return Response.json({ error: 'invalid', field: 'govde' }, { status: 400 });
      }
      const eski = panel.transferler.get(g.data.islem);
      const belge = eski?.belge ?? 900 + panel.transferler.size;
      panel.transferler.set(g.data.islem, { ...g.data, belge });
      const y = panel.transferYaniti?.();
      if (y === 'ag') throw new TypeError('fetch failed');
      return y ?? Response.json({ ok: true, simdi: an, tekrar: !!eski, belge, surum: 2 });
    }
    if (i.yol.startsWith('stok/')) return Response.json({ ok: true, simdi: an, tekrar: false });
    return new Response(null, { status: 404 });
  }

  const h: Harness = await startApp();
  const c = await import('../server/db/client');
  const sb = await import('../server/sync/stok-belgesi');
  const bd = await import('../server/sync/baglanti-dagitim');
  const ayar = await import('../server/lib/settings');
  const { profilHaber } = await import('../server/sync/panel-profil');
  const { env } = await import('../server/env');
  Object.assign(env, { lafmaliyetUrl: PANEL, lafmaliyetToken: 'l'.repeat(40) });
  globalThis.fetch = sahtePanel as typeof fetch;

  async function profiliKur(p: unknown) {
    expect(['uygulandi', 'ayni']).toContain(profilHaber(p));
    for (const [who, pin] of Object.entries(PINS)) await h.login(who, pin);
  }
  await profiliKur(STOKLU);
  const { db, schema, tx } = c;
  /** Perakende kimliği → kasa ürünü. 1 ve 2 aynı ürün (2 stok koduyla); 8 kimliksiz (barkodla), 10 hizmet */
  const u: Record<number, string> = {};
  const BARKODSUZ = '6001234567920';
  db.update(schema.products).set({ hidden: true }).run();
  const kat = db.select().from(schema.categories).all().find((x) => !x.extSource)!.id;
  const yeni = async (k: number, body: Record<string, unknown> = {}) => {
    u[k] = (await h.ok<{ id: string }>('patron', 'POST', '/admin/products', { name: `Ürün ${k}`, categoryId: kat, kdvRate: 16, price: 1000, ...body })).id;
    if (k !== 8) db.update(schema.products).set({ extSource: 'panel', extId: `r${k}` }).where(eq(schema.products.id, u[k]!)).run();
  };
  await yeni(1, { sku: 'KOD-1' });
  u[2] = u[1]!;
  for (const k of [3, 4, 5, 6]) await yeni(k);
  await yeni(8, { barcode: BARKODSUZ });
  await yeni(10, { isService: true });

  // ─── Panel ───
  const giden = (yol: string) => panel.istekler.filter((i) => i.yol === `stok/${yol}`).map((i) => i.body!);
  const soru = async () => {
    await bd.pullConnections();
    return sb.stokBelgeTuru({ neden: 'soru' });
  };
  const gonder = () => sb.stokBelgeKuyrugunuGonder();
  const liste = async (...belgeler: unknown[]) => {
    panel.belgeler = belgeler;
    panel.isaret++;
    await soru();
    await gonder();
  };
  const iso = (ms: number) => new Date(ms).toISOString();
  const kod = (k: number) => [k === 8 ? BARKODSUZ : null, k === 2 ? 'KOD-1' : null];
  /** Onaylı mal kabul, çıkış ya da transfer; etkin anı varsayılan şimdi */
  const fis = async (id: number, tur: 'mal_kabul' | 'cikis' | 'transfer', satirlar: [number, number][], o: { depo?: number; hedefDepo?: number; an?: number } = {}) => {
    ilerle();
    const { an = simdi, ...yer } = o;
    await liste({ id, surum: 1, tur, durum: 'onaylandi', onaylandi: iso(an), onaylayan: 'Onaylayan', ...yer, satirlar: satirlar.map(([k, n]) => [k, ...kod(k), n]) });
    expect(uygulanan(id), `belge ${id}`).toBeDefined();
  };
  /** Sayım: okutulur, biter; `arada` (bitişle onay arasında kasada olan), panelde onaylanır, kasa uygular. Panelin arşiv biçimini döner */
  async function say(id: number, satirlar: [number, number][], o: SayimAyari = {}, arada?: () => Promise<unknown>): Promise<Record<string, unknown>> {
    const t = o.an ?? ilerle();
    const ortak = { id, tur: 'sayim', kapsam: o.bolum ? 'bolum' : 'tam', ...(o.bolum ? { kapsamUrunler: o.bolum } : {}), acilis: false, bitti: iso(Math.max(t, ilerle())), ...(o.depo ? { depo: o.depo } : {}) };
    await liste({ ...ortak, surum: 1, durum: 'kasada', satirlar: satirlar.map(([k, n]) => [k, ...kod(k), n, t, t]) });
    const sonuc = giden('belge/sonuc').at(-1)! as { belge: number; satirlar: number[][]; sayilmayanlar: [number, number][] };
    expect(sonuc.belge).toBe(id);
    ilerle();
    await arada?.();
    const fark = new Map(sonuc.satirlar.map((s) => [s[0], s[2]]));
    const onayli = {
      ...ortak, surum: 2, durum: 'onaylandi', onaylandi: iso(ilerle()), onaylayan: 'Onaylayan', egitim: ayar.trainingMode(), sayilmayanlar: o.sifirla ? 'sifirla' : 'degistirme',
      satirlar: satirlar.flatMap(([k, n]) => (o.red?.includes(k) ? [] : [[k, ...kod(k), n, t, fark.get(k) ?? 0]])),
      ...(o.sifirla ? { sifirla: sonuc.sayilmayanlar.map(([k, n]) => [k, ...kod(k), n]) } : {}),
    };
    await liste(onayli);
    expect(uygulanan(id), `sayım ${id}`).toBeDefined();
    return { ...onayli, durum: 'uygulandi', uygulandi: iso(uygulanan(id)!.appliedAt), reddedilen: satirlar.filter(([k]) => o.red?.includes(k)).map(([k, n]) => [k, ...kod(k), n]), uygulanmayan: [] };
  }

  // ─── Kasa ───
  const uygulanan = (id: number) => db.select().from(schema.stockDocsApplied).all().find((b) => b.panelDocId === id);
  const nakit = h.boot.paymentMethods.find((m) => m.kind === 'nakit')!.id;
  const cari = h.boot.paymentMethods.find((m) => m.kind === 'cari')!.id;
  async function satis(satirlar: [number, number][], o: { musteri?: string } = {}) {
    ilerle(1000);
    const s = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah' });
    const k = await h.ok<OrderDTO>('kasa', 'POST', `/orders/${s.id}/items`, { items: satirlar.map(([x, qty]) => ({ productId: u[x]!, qty })) });
    await h.ok('kasa', 'POST', `/orders/${s.id}/payments`, { methodId: o.musteri ? cari : nakit, amount: k.total, ...(o.musteri ? { customerId: o.musteri } : {}) });
    return k;
  }
  const iptal = async (o: OrderDTO) => {
    ilerle(1000);
    await h.ok('mudur', 'POST', `/orders/${o.id}/cancel-closed`, { reason: 'Örnek' });
  };
  const gunAc = () => h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
  async function gunKapat(): Promise<{ id: string; date: string }> {
    const x = await h.ok<{ day: { id: string; date: string }; summary: { expectedCash: number } }>('mudur', 'GET', '/cash/day');
    await h.ok('mudur', 'POST', '/cash/day/close', { countedCash: x.summary.expectedCash });
    return x.day;
  }
  const bakiye = (k: number) => db.select().from(schema.stockBalances).all().find((b) => b.productId === u[k])?.qty ?? 0;
  const depoda = (k: number) => db.select().from(schema.stockLocationBalances).all().find((b) => b.productId === u[k])?.qty ?? 0;
  /** Belgenin ürüne yazdığı hareketler */
  const satirlari = (belge: number, k: number) => db.select().from(schema.stockMoves).all().filter((m) => m.ref === String(belge) && m.productId === u[k]).map((m) => m.qty);

  // ─── Görüntü ───
  const tablolar = () => db.all<{ name: string }>(sql`select name from sqlite_master where type = 'table' and name not like 'sqlite_%' order by name`).map((x) => x.name);
  const satirlar = (ad: string) => db.all<Record<string, unknown>>(sql`select * from ${sql.identifier(ad)}`);
  /** Bütün satırlar; oturumun son görülme anı istekle değişir, hata kaydı geri alınan denemeyi yazar: ikisi dışında */
  const goruntu = () => Object.fromEntries(tablolar().filter((x) => x !== 'sessions' && x !== 'error_log').map((x) => [x, satirlar(x)]));
  const yedekler = () => {
    const klasor = join(process.env.ASILPOS_DATA_DIR!, 'backups');
    return existsSync(klasor) ? readdirSync(klasor).sort() : [];
  };
  /** Şimdiki bütün veritabanını saklar; dönen işlev ona geri getirir (oturumlar dahil) */
  const kaydet = () => {
    const eski = tablolar().map((ad) => [ad, satirlar(ad)] as const);
    const an = simdi;
    const jetonlar = { ...h.tokens };
    return () => {
      Object.assign(h.tokens, jetonlar);
      db.run(sql`pragma foreign_keys = off`);
      tx((t) => {
        for (const [ad, l] of eski) {
          t.run(sql`delete from ${sql.identifier(ad)}`);
          for (const r of l) t.run(sql`insert into ${sql.identifier(ad)} (${sql.join(Object.keys(r).map((x) => sql.identifier(x)), sql`, `)}) values (${sql.join(Object.values(r).map((x) => sql`${x}`), sql`, `)})`);
        }
      });
      db.run(sql`pragma foreign_keys = on`);
      ayar.ayarOnbelleginiBirak();
      Object.assign(panel, { v: 4, belgeler: [], acik: [], arsiv: [], istekler: [], hatalar: [], kapali: false });
      ilerle(Math.max(0, an - simdi) + DK);
      oturumTazele();
    };
  };
  const cleanup = () => {
    globalThis.fetch = gercekFetch;
    vi.useRealTimers();
    vi.restoreAllMocks();
    h.cleanup();
  };
  return { h, c, db, schema, tx, sb, bd, ayar, panel, u, giden, soru, gonder, liste, fis, say, uygulanan, satis, iptal, gunAc, gunKapat, bakiye, depoda, satirlari, goruntu, yedekler, kaydet, ilerle, ertesiGun, simdi: () => simdi, profiliKur, cleanup, nakit, cari };
}
export type StokluKasa = Awaited<ReturnType<typeof stokluKasa>>;

/** Pencerenin stok ve satış dışındaki sayılarına birer kayıt: var olan bir satışın denetim satırı, yazarkasa fişi ve paket siparişi; rezervasyon */
export function ekKayitEkle(k: StokluKasa, tur: 'denetim' | 'fis' | 'platform' | 'rezervasyon'): void {
  const { auditLog, fiscalReceipts, orders, platformOrders, reservations } = k.schema;
  const orderId = k.db.select({ id: orders.id }).from(orders).orderBy(orders.id).all()[0]!.id;
  const [id, at] = [`EK-${tur}`, k.simdi()];
  if (tur === 'denetim') k.db.insert(auditLog).values({ at, action: 'order.ornek', orderId, message: 'Örnek satır' }).run();
  else if (tur === 'fis') k.db.insert(fiscalReceipts).values({ id, orderId, provider: 'simulator', mode: 'liste', status: 'tamamlandi', amount: 1000, items: [], basket: {}, createdAt: at, updatedAt: at }).run();
  else if (tur === 'platform') k.db.insert(platformOrders).values({ id, platform: 'getir' as never, externalId: id, payload: {} as never, receivedAt: at, orderId }).run();
  else k.db.insert(reservations).values({ id, date: '2026-12-24', time: '12:00', name: 'Örnek Kişi', createdAt: at }).run();
}
