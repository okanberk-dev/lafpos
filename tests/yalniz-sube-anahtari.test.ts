import { createHmac } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { dukkanKanitMetni } from '@shared/baglanti';
import { REDIS_ONEKI } from '@shared/eski-adlar';
import { signedHeaders } from '../server/lib/signature';
import { imzaMetni, komutDogrula, type KomutKaydi } from '../shared/kontrol';
import { upstashCommand } from './fake-upstash';
import { type Harness, startApp } from './harness';

/**
 * Yalnız şube anahtarı (M-K1; docs/07-UZAKTAN-ERISIM.md §6). İki yarısı var:
 *
 * 1. Bulut: şube anahtarı yalnız kendi şubesinin kayıtlarını açar (dükkânın yedeği, özeti, raporu; platform anahtarları;
 *    paket gelen kutuları); bağsız ve başka şubeye bağlı kayıtta aynı 403.
 * 2. Kasa: ortak anahtarı hiç olmayan kasa Uzaktan'ı tam kullanır (kayıt, özet, rapor, yedek, geri yükleme listesi) ve
 *    bulut yedeği gidemiyorsa bunu ekranda söyler. İki anahtarı da olan kafe kasası hiçbir şey kaybetmez.
 */
const CLOUD = 'https://yalniz-sube.test';
const SHARED = 's'.repeat(40);
const K_MG = 'k'.repeat(40);
const MAGAZA = 'MAGAZATEST';
const KE_MAGAZA = { v: 1, ulke: 'KE', isTuru: 'perakende', paraBirimi: 'KES', yerel: 'en-KE', kesir: 0, dil: 'en', vergi: { varsayilan: 'B', kodlar: [{ kod: 'B', oran: 16 }] }, ozellikler: ['barkod'] };
const store = new Map<string, string>();
const blobs = new Map<string, Buffer>();

vi.mock('@vercel/blob', () => ({
  issueSignedToken: async (o: { pathname: string }) => ({ delegationToken: `d:${o.pathname}`, clientSigningToken: 'c' }),
  presignUrl: async (_t: unknown, o: { operation: string; pathname: string }) => ({ presignedUrl: `https://blob.test/${o.operation}/${o.pathname}` }),
  list: async (o: { prefix: string; mode?: string }) => {
    const keys = [...blobs.keys()].filter((k) => k.startsWith(o.prefix));
    if (o.mode === 'folded') return { blobs: [], folders: [...new Set(keys.map((k) => `${k.split('/').slice(0, 2).join('/')}/`))], hasMore: false };
    return { blobs: keys.map((k, i) => ({ pathname: k, size: blobs.get(k)!.length, uploadedAt: new Date(i) })), hasMore: false };
  },
  del: async (keys: string[]) => keys.forEach((k) => blobs.delete(k)),
}));

/** Vercel'deki ortam: kasanın süreç ortamından ayrı (uç çağrılırken yerine konur) */
let vercel: Record<string, string> = {};
const BASE_ENV = { ASILPOS_CLOUD_SECRET: SHARED, KV_REST_API_URL: 'https://redis.test', KV_REST_API_TOKEN: 't', ASILPOS_UZAKTAN_DEMO: '0', BLOB_READ_WRITE_TOKEN: 'rw', GETIR_WEBHOOK_SECRET: 'getir-webhook-anahtari-1234' };
async function asVercel<T>(fn: () => Promise<T> | T): Promise<T> {
  const saved = process.env;
  process.env = { ...BASE_ENV, ...vercel };
  try {
    return await fn();
  } finally {
    process.env = saved;
  }
}

let api: typeof import('../api/uzaktan');
let h: Harness;
/** Kasadan buluta giden istekler */
const sent: { path: string; sube: string | null; status: number }[] = [];
const sonrakiler = (yol: string) => sent.filter((s) => s.path === yol).map((s) => [s.sube, s.status]);

beforeAll(async () => {
  h = await startApp({}, { branch: 'magaza-test' });
  api = await import('../api/uzaktan');
  const realFetch = globalThis.fetch;
  vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
    const u = String(input instanceof Request ? input.url : input);
    if (u === 'https://redis.test') return new Response(JSON.stringify({ result: upstashCommand(store, JSON.parse(String(init!.body)) as string[]) }));
    if (u.startsWith('https://blob.test/put/')) {
      blobs.set(u.slice('https://blob.test/put/'.length), Buffer.from(init!.body as Uint8Array));
      return new Response('{}', { status: 200 });
    }
    if (u.startsWith('https://blob.test/get/')) {
      const b = blobs.get(u.slice('https://blob.test/get/'.length));
      return b ? new Response(new Uint8Array(b)) : new Response('yok', { status: 404 });
    }
    if (new URL(u).origin === CLOUD) {
      const req = new Request(u, init);
      const res = await asVercel(() => (req.method === 'GET' ? api.GET(req) : api.POST(req)));
      sent.push({ path: new URL(u).pathname.replace('/api/', ''), sube: req.headers.get('x-laf-sube'), status: res.status });
      return res;
    }
    return realFetch(input, init);
  });
});
afterAll(() => {
  vi.unstubAllGlobals();
  h.cleanup();
});

/** Buluta doğrudan imzalı istek (kasanın yapacağı gibi): `sube` verilirse başlıkla */
async function cloud(method: 'GET' | 'POST', path: string, key: string, o: { sube?: string; body?: unknown; headers?: Record<string, string> } = {}) {
  const url = new URL(`${CLOUD}/api/${path}`);
  const raw = o.body === undefined ? '' : JSON.stringify(o.body);
  const headers: Record<string, string> = { ...(o.headers ?? {}), ...signedHeaders(key, method, url, raw), ...(o.sube ? { 'x-laf-sube': o.sube } : {}), ...(raw ? { 'content-type': 'application/json' } : {}) };
  const req = new Request(url, { method, headers, body: raw || undefined });
  const res = await asVercel(() => (method === 'GET' ? api.GET(req) : api.POST(req)));
  return { status: res.status, json: (await res.json()) as Record<string, unknown> };
}
const surum = () => JSON.parse(store.get(`${REDIS_ONEKI}surum`) ?? '{}') as Record<string, string>;
const snap = (at: number, extra: object = {}) => ({ gz: gzipSync(JSON.stringify({ v: 1, at, bootstrap: {}, patron: {}, floor: {}, kitchen: [], board: {}, orders: {} })).toString('base64'), ...extra });
const kanit = (kurulum: string, shop: string, sube: string) => ({ 'x-laf-dukkan-kanit': createHmac('sha256', kurulum).update(dukkanKanitMetni(shop, sube)).digest('base64url') });

describe('bulut: şube anahtarı yalnız kendi şubesinin kayıtlarını açar', () => {
  const TUZLA = 'kurulumtuzla0000000000001';
  const MARINA = 'kurulummarina000000000001';
  const MAGAZA_ID = 'kurulummagaza000000000001';
  const KUR = { t: 'kurulum-anahtari-tuzla-'.padEnd(43, 't'), m: 'kurulum-anahtari-marina-'.padEnd(43, 'm'), k: 'kurulum-anahtari-magaza-'.padEnd(43, 'k') };
  /** Tuzla'nın bağsız (şube anahtarı yok), Marina'nın kendi anahtarına bağlı dükkânı */
  const K_M = 'm'.repeat(40);
  const magaza = (o: Parameters<typeof cloud>[3] = {}) => ({ sube: MAGAZA, ...o });
  const kasa = (shop: string) => ({ 'x-laf-dukkan': shop });
  beforeEach(() => {
    store.clear();
    blobs.clear();
    vercel = { [`ASILPOS_CLOUD_SECRET_${MAGAZA}`]: K_MG, ASILPOS_CLOUD_SECRET_MARINA: K_M };
    for (const [id, key] of [[TUZLA, KUR.t], [MARINA, KUR.m], [MAGAZA_ID, KUR.k]] as const) store.set(`${REDIS_ONEKI}merkez:kurulum:${id}`, JSON.stringify({ id, key }));
    store.set(`${REDIS_ONEKI}surum`, JSON.stringify({ [`sube:${MARINA}`]: 'MARINA', [TUZLA]: JSON.stringify({ at: 5 }) }));
    for (const id of [TUZLA, MARINA, 'default']) for (let i = 10; i < 45; i++) blobs.set(`yedek/${id}/202611${String(i % 28 || 28).padStart(2, '0')}-0000${i}.lpy`, Buffer.from('x'));
  });

  it('yedek: bağsız (Tuzla, default) ve başka şubeye bağlı (Marina) dükkânda 403, kayıt değişmez; kendi dükkânı açık', async () => {
    const once = [...blobs.keys()];
    for (const shop of [TUZLA, MARINA, 'default']) {
      const ilk = once.find((k) => k.startsWith(`yedek/${shop}/`))!;
      // Hem kendi dükkânıymış gibi (başlıkta) hem kendi dükkânından isteyerek (gövdede)
      const denemeler = [
        await cloud('POST', 'uzaktan/yedek/liste', K_MG, magaza({ headers: kasa(shop), body: {} })),
        await cloud('POST', 'uzaktan/yedek/liste', K_MG, magaza({ headers: { ...kasa(MAGAZA_ID), ...kanit(KUR.k, MAGAZA_ID, MAGAZA) }, body: { dukkan: shop } })),
        await cloud('POST', 'uzaktan/yedek/indir', K_MG, magaza({ headers: kasa(shop), body: { pathname: ilk } })),
        await cloud('POST', 'uzaktan/yedek/indir', K_MG, magaza({ headers: { ...kasa(MAGAZA_ID), ...kanit(KUR.k, MAGAZA_ID, MAGAZA) }, body: { pathname: ilk } })),
        await cloud('POST', 'uzaktan/yedek/yukle', K_MG, magaza({ headers: kasa(shop), body: { boyut: 10 } })),
        // Kendi kurulumunun kanıtı yalnız kendi dükkânı için
        await cloud('POST', 'uzaktan/yedek/yukle', K_MG, magaza({ headers: { ...kasa(shop), ...kanit(KUR.k, shop, MAGAZA) }, body: { boyut: 10 } })),
      ];
      // Bağsız mı başka şubenin mi olduğu da söylenmez: yanıt aynı
      expect([shop, denemeler.map((d) => [d.status, d.json.code])]).toEqual([shop, denemeler.map(() => [403, 'branch_not_bound'])]);
      for (const d of denemeler) expect(JSON.stringify(d.json)).not.toContain('blob.test');
    }
    expect([...blobs.keys()]).toEqual(once);
    expect(surum()[`sube:${TUZLA}`]).toBeUndefined();
    expect(surum()[`sube:${MARINA}`]).toBe('MARINA');
    // Kendi dükkânı: ilk yedek isteği kanıtla bağlar (özet itmesi beklenmez); listede yalnız o
    const own = await cloud('POST', 'uzaktan/yedek/yukle', K_MG, magaza({ headers: { ...kasa(MAGAZA_ID), ...kanit(KUR.k, MAGAZA_ID, MAGAZA) }, body: { boyut: 10 } }));
    expect(own).toMatchObject({ status: 200, json: { pathname: expect.stringContaining(`yedek/${MAGAZA_ID}/`) } });
    expect(surum()[`sube:${MAGAZA_ID}`]).toBe(MAGAZA);
    blobs.set(`yedek/${MAGAZA_ID}/20261221-000000.lpy`, Buffer.from('k'));
    expect((await cloud('POST', 'uzaktan/yedek/liste', K_MG, magaza({ headers: kasa(MAGAZA_ID), body: {} }))).json.dukkanlar).toEqual([MAGAZA_ID]);
  });

  it('özet ve rapor: yalnız kendi dükkânına yazar, itme yanıtında yalnız kendi menü işareti', async () => {
    const now = Date.now();
    const rapor = (shop: string) => ({ gz: gzipSync(JSON.stringify({ v: 1, shop, today: '2026-12-21', at: now, days: [] })).toString('base64') });
    for (const shop of [TUZLA, MARINA, 'default']) {
      expect((await cloud('POST', 'uzaktan/push', K_MG, magaza({ headers: kasa(shop), body: snap(now) }))).status).toBe(403);
      expect((await cloud('POST', 'uzaktan/rapor', K_MG, magaza({ body: rapor(shop) }))).status).toBe(403);
    }
    expect((await cloud('POST', 'uzaktan/push', K_MG, magaza({ body: snap(now) }))).status).toBe(403);
    expect(surum()[TUZLA]).toBe(JSON.stringify({ at: 5 }));
    expect([...store.keys()].filter((k) => k.includes('rapor') || k.includes('snapshot'))).toEqual([]);
    store.set(`${REDIS_ONEKI}surum`, JSON.stringify({ ...surum(), 'menu:tuzla': '41.1796436000', 'menu:magaza-test': '7.1796436000' }));
    const own = { ...kasa(MAGAZA_ID), ...kanit(KUR.k, MAGAZA_ID, MAGAZA) };
    expect((await cloud('POST', 'uzaktan/push', K_MG, magaza({ headers: own, body: snap(now - 2000, { menuSube: 'tuzla' }) }))).json).toEqual({ ok: true });
    expect((await cloud('POST', 'uzaktan/push', K_MG, magaza({ headers: own, body: snap(now - 1000, { menuSube: 'magaza-test' }) }))).json).toMatchObject({ ok: true, menu: '7.1796436000' });
    // Ortak anahtarla itme eskisi gibi: sorduğu şubenin işareti
    expect((await cloud('POST', 'uzaktan/push', SHARED, { headers: kasa(TUZLA), body: snap(now, { menuSube: 'tuzla' }) })).json).toEqual({ ok: true, menu: '41.1796436000' });
  });

  it('platform anahtarları: başka şubeninki 403, kendisininki açık', async () => {
    Object.assign(vercel, { TRENDYOL_TUZLA_API_KEY: 'tuzla-gizli', TRENDYOL_MARINA_API_KEY: 'marina-gizli' });
    for (const sube of ['tuzla', 'marina', 'TUZLA', 'Tuzla ']) {
      const r = await cloud('GET', `uzaktan/anahtarlar?sube=${encodeURIComponent(sube)}`, K_MG, magaza());
      expect([sube, r.status]).toEqual([sube, 403]);
      expect(JSON.stringify(r.json)).not.toContain('gizli');
    }
    expect((await cloud('GET', 'uzaktan/anahtarlar', K_MG, magaza())).json).toEqual({ anahtarlar: {} });
    expect((await cloud('GET', 'uzaktan/anahtarlar?sube=magaza-test', K_MG, magaza())).status).toBe(200);
    // Kimlik başlığını değiştirmek imzayı bozar; başlıksız istek ortak anahtar sayılmaz
    expect((await cloud('GET', 'uzaktan/anahtarlar?sube=tuzla', K_MG, { sube: 'TUZLA' })).status).toBe(401);
    expect((await cloud('GET', 'uzaktan/anahtarlar?sube=tuzla', K_MG)).status).toBe(401);
    expect((await cloud('GET', 'uzaktan/anahtarlar?sube=marina', K_MG, { sube: 'MARINA' })).status).toBe(401);
  });

  it('paket gelen kutusu: yalnız kendi restoranı; ortak eski liste ve öneksiz restoran ortak anahtarın', async () => {
    const siparis = JSON.stringify({ id: 'k1', kind: 'order', receivedAt: Date.now(), order: { id: 'o1', client: { name: 'Müşteri' } } });
    // upstashCommand listeleri JSON dizi olarak tutar
    for (const p of ['getir', 'ys']) store.set(`${REDIS_ONEKI}${p}:inbox`, JSON.stringify([siparis]));
    for (const yol of ['getir', 'yemeksepeti']) {
      for (const sorgu of ['', '?restoran=bilinmeyen']) {
        const r = await cloud('GET', `${yol}/inbox${sorgu}`, K_MG, magaza());
        expect([yol, sorgu, r.status, r.json.code]).toEqual([yol, sorgu, 403, 'branch_not_bound']);
        expect((await cloud('POST', `${yol}/inbox/ack${sorgu}`, K_MG, magaza({ body: { ids: ['k1'] } }))).status).toBe(403);
      }
      // Ortak anahtarla eskisi gibi
      expect((await cloud('GET', `${yol}/inbox`, SHARED)).json).toMatchObject({ total: 1 });
    }
    Object.assign(vercel, { YEMEKSEPETI_REMOTE_ID: 'ys-kafe-eski-kimlik', YEMEKSEPETI_MW_URL: 'https://mw.test', YEMEKSEPETI_USERNAME: 'u', YEMEKSEPETI_PASSWORD: 'p', YEMEKSEPETI_PLUGIN_SECRET: 'x', YEMEKSEPETI_CHAIN_CODE: 'z' });
    const q = 'sube=magaza-test';
    const govde = { remoteId: 'ys-kafe-eski-kimlik', islem: 'yaz', govde: { availabilityState: 'CLOSED' }, token: 't', url: 'https://mw.test/t' };
    expect((await cloud('POST', `yemeksepeti/mw/acik?${q}`, K_MG, magaza({ body: govde }))).json).toMatchObject({ code: 'branch_not_bound' });
    expect((await cloud('POST', `yemeksepeti/mw/durum?${q}`, K_MG, magaza({ body: govde }))).json).toMatchObject({ code: 'branch_not_bound' });
    expect((await cloud('POST', `yemeksepeti/kayit?${q}`, K_MG, magaza({ body: { remoteId: 'ys-kafe-eski-kimlik' } }))).json).toMatchObject({ code: 'branch_not_bound' });
    expect((await cloud('POST', 'yemeksepeti/kayit?sube=tuzla', K_MG, magaza({ body: { remoteId: 'ys-yeni-kimlik-1' } }))).json).toMatchObject({ code: 'other_branch' });
    expect([...store.keys()].some((k) => k.includes('ys:kayit'))).toBe(false);
  });
});

describe('kasa: yalnız şube anahtarıyla Uzaktan', () => {
  const env = async () => (await import('../server/env')).env;
  const anahtarlar = async (o: { ortak?: string; sube?: string }) => Object.assign(await env(), { cloudUrl: CLOUD, merkezUrl: CLOUD, cloudSecret: o.ortak ?? '', cloudSubeSecret: o.sube ?? '' });
  const kart = () => h.ok<{ ready: boolean; durdu?: boolean; state: { lastError: string | null; lastName: string | null } }>('patron', 'GET', '/admin/bulut-yedek');
  const gorunum = async () => (await import('../server/lib/ayar-dosyasi')).connectionView().bulut;
  const kimlik = async () => (await import('../server/sync/merkez')).identity();
  const it_ = async () => (await import('../server/sync/cloud')).pushSnapshot();
  let yedekDosyasi: string;
  beforeAll(async () => {
    const dir = mkdtempSync(join(tmpdir(), 'asilpos-yalniz-sube-'));
    yedekDosyasi = join(dir, 'y.db');
    writeFileSync(yedekDosyasi, Buffer.concat([Buffer.from('SQLite format 3\0'), Buffer.alloc(200, 1)]));
  });
  afterAll(() => rmSync(yedekDosyasi, { force: true }));
  beforeEach(async () => {
    store.clear();
    blobs.clear();
    sent.length = 0;
    vercel = { [`ASILPOS_CLOUD_SECRET_${MAGAZA}`]: K_MG };
    (await import('../server/lib/kafe-anahtari')).kafeAnahtariSifirla();
    (await import('../server/sync/cloud')).resetCloudSync();
    const { db, schema } = await import('../server/db/client');
    const { inArray } = await import('drizzle-orm');
    db.delete(schema.syncState).where(inArray(schema.syncState.key, ['merkez.kimlik', 'merkez.son', 'yedek.bulut'])).run();
  });

  it('önceki sürüme dönüşün girdisi: yalnız şube anahtarı olan kasa bunu söyler, ortak anahtarı olan kasada alan yok', async () => {
    const { donusKasasi } = await import('../server/sync/surum-donusu');
    await anahtarlar({ sube: K_MG });
    expect(donusKasasi(true).yalnizSubeAnahtari).toBe(true);
    for (const o of [{ ortak: SHARED }, { ortak: SHARED, sube: K_MG }, {}]) {
      await anahtarlar(o);
      expect(donusKasasi(true)).not.toHaveProperty('yalnizSubeAnahtari');
    }
  });

  it('kayıt, özet, rapor ve yedek yalnız şube anahtarıyla gider; dükkân şubeye bağlanır, istek hiç ortak anahtarla yinelenmez', async () => {
    await anahtarlar({ sube: K_MG });
    const { cloudEnabled } = await import('../server/sync/cloud');
    const { merkezEnabled, merkezBeat } = await import('../server/sync/merkez');
    expect(cloudEnabled()).toBe(true);
    expect(merkezEnabled()).toBe(true);
    expect((await gorunum()).uzaktan).toBe(true);
    // İlk itme Merkez kaydından önce: dükkân henüz bağlanamaz; hata anlaşılır, sonraki itme kayıttan sonra geçer
    expect(await it_()).toBe('failed');
    const { cloudState } = await import('../server/sync/cloud');
    expect(cloudState().lastError).toContain('şubenize bağlı değil');
    expect(await merkezBeat()).toBe(true);
    const me = await kimlik();
    expect(await it_()).toBe('sent');
    expect(surum()[`sube:${me.id}`]).toBe(MAGAZA);
    const { uploadBackup, listCloudBackups, openBackup } = await import('../server/sync/yedek');
    const y = await uploadBackup(yedekDosyasi, '2026-12-21');
    expect(y.name).toContain(`yedek/${me.id}/`);
    // Şube anahtarıyla şifreli: kafenin kasası (ortak anahtar) açamaz
    expect(openBackup(blobs.get(y.name)!, K_MG).subarray(0, 15).toString()).toBe('SQLite format 3');
    expect(() => openBackup(blobs.get(y.name)!, SHARED)).toThrow();
    blobs.set('yedek/kafenin-dukkani/20261220-000000.lpy', Buffer.from('x'));
    expect((await listCloudBackups()).dukkanlar).toEqual([me.id]);
    await expect(listCloudBackups('kafenin-dukkani')).rejects.toThrow(/şubenize bağlı değil/);
    const { pullPlatformKeys } = await import('../server/sync/platform-anahtar');
    expect(await pullPlatformKeys()).not.toHaveProperty('skipped');
    expect((await gorunum()).subeAnahtari).toEqual({ durum: 'kullaniliyor', ad: `ASILPOS_CLOUD_SECRET_${MAGAZA}` });
    // Ortak anahtar yok: hiçbir istek başlıksız (ortak anahtarla) yinelenmedi. Nabız kurulumun kendi anahtarıyla gider
    expect(sent.filter((s) => s.sube === null && (s.path.startsWith('uzaktan/') || s.path === 'merkez/kayit'))).toEqual([]);
  });

  it('yedek ilk özet itmesini beklemez: Merkez kaydından sonraki ilk istek yedekse dükkânı o bağlar', async () => {
    await anahtarlar({ sube: K_MG });
    await (await import('../server/sync/merkez')).merkezBeat();
    const { uploadBackup } = await import('../server/sync/yedek');
    await uploadBackup(yedekDosyasi);
    expect(surum()[`sube:${(await kimlik()).id}`]).toBe(MAGAZA);
    expect((await kart()).state.lastError).toBeNull();
  });

  it('bulut şube anahtarını tanımıyorsa kasa susmaz: istek yinelenmez, kart, özet ve Bağlantı bilgileri nedeni söyler; girilince kendiliğinden düzelir', async () => {
    await anahtarlar({ sube: K_MG });
    vercel = {};
    const { uploadBackup } = await import('../server/sync/yedek');
    await expect(uploadBackup(yedekDosyasi)).rejects.toThrow(/şube anahtarını tanımadı/);
    expect(sonrakiler('uzaktan/yedek/yukle')).toEqual([[MAGAZA, 401]]);
    expect((await kart()).state.lastError).toContain(`ASILPOS_CLOUD_SECRET_${MAGAZA}`);
    expect((await gorunum()).subeAnahtari).toEqual({ durum: 'bulutta-yok-ortaksiz', ad: `ASILPOS_CLOUD_SECRET_${MAGAZA}` });
    const { subeAnahtariLine } = (await import(/* @vite-ignore */ join(process.cwd(), 'src/pages/admin/ConnectionsAdmin.tsx'))) as { subeAnahtariLine: (s: unknown, dil?: 'tr' | 'en') => string | null };
    expect(subeAnahtariLine((await gorunum()).subeAnahtari)).toContain('bulut yedeği gitmiyor');
    expect(subeAnahtariLine((await gorunum()).subeAnahtari, 'en')).toContain('cloud backups aren’t being sent');
    expect(await it_()).toBe('failed');
    // 10 dakika beklenmez: dönecek ortak anahtar yok, sonraki istek yine şube anahtarıyla
    vercel = { [`ASILPOS_CLOUD_SECRET_${MAGAZA}`]: K_MG };
    await (await import('../server/sync/merkez')).merkezBeat();
    await uploadBackup(yedekDosyasi);
    expect((await kart()).state.lastError).toBeNull();
  });

  it('komut boş anahtarla doğrulanmaz: bulut henüz onaylamadıysa da yalnız şube anahtarının imzası tutar', async () => {
    await anahtarlar({ sube: K_MG });
    const { kontrolAnahtari } = await import('../server/lib/kafe-anahtari');
    expect(kontrolAnahtari()).toEqual({ key: K_MG, sube: MAGAZA });
    const k = await import('../server/sync/kontrol');
    const v = komutDogrula('ayar.servis', { mod: 'self' });
    if (!v.ok) throw new Error(v.hata);
    const kur = (await kimlik()).id;
    const komut = (key: string, n: number) => {
      const base = { id: `k_yalniz${n}abcdefghijklmnop`, tur: v.tur, veri: v.veri, at: Date.now(), kim: 'sahip@ornek.test', kurulum: kur, rol: 'sahip' as const };
      return { ...base, ozet: 'x', imza: createHmac('sha256', key).update(imzaMetni(base)).digest('base64url') } as KomutKaydi;
    };
    const [bos, ortak, kendi] = [komut('', 1), komut(SHARED, 2), komut(K_MG, 3)];
    await k.kontrolYaniti({ durumIste: false, komutlar: [bos, ortak, kendi] });
    expect([bos, ortak, kendi].map((x) => k.komutDurumu(x.id))).toEqual(['reddedildi', 'reddedildi', 'uygulandi']);
  });

  it('Merkez kapalıyken yalnız şube anahtarı: ortak `default` dükkânına yazılmaz ve kasa bunu söyler', async () => {
    await anahtarlar({ sube: K_MG });
    (await env()).merkezUrl = '';
    const { merkezKapaliUyarisi } = await import('../server/sync/merkez');
    expect(merkezKapaliUyarisi()).toContain('yalnız şube anahtarı var');
    const { uploadBackup } = await import('../server/sync/yedek');
    await expect(uploadBackup(yedekDosyasi)).rejects.toThrow(/bağlı değil/);
    expect([...blobs.keys()]).toEqual([]);
    // Ortak anahtarlı kasada uyarı eskisi gibi
    await anahtarlar({ ortak: SHARED });
    (await env()).merkezUrl = '';
    expect(merkezKapaliUyarisi()).toContain('bütün kasaların ortak "default" dükkânına yazar');
  });

  it('kullanılabilir anahtar kalmayınca bulut yedeği kartı gizlenmez, durduğunu söyler; hiç kurulmamışsa eskisi gibi alan yok', async () => {
    await anahtarlar({ sube: 'kisa' });
    expect(await kart()).toMatchObject({ ready: false, durdu: true });
    expect((await h.ok<{ cloud: object }>('patron', 'GET', '/sync/status')).cloud).toMatchObject({ configured: false, durdu: true });
    Object.assign(await env(), { cloudUrl: '', merkezUrl: '', cloudSecret: '', cloudSubeSecret: '' });
    expect(await kart()).not.toHaveProperty('durdu');
    expect((await h.ok<{ cloud: object }>('patron', 'GET', '/sync/status')).cloud).not.toHaveProperty('durdu');
    // Daha önce yedek gittiyse bağlantı bütünüyle kalksa da söylenir
    const { setSyncState } = await import('../server/lib/settings');
    setSyncState('yedek.bulut', { lastAt: 1 });
    expect(await kart()).toMatchObject({ ready: false, durdu: true });
  });

  it('şubenin dili İngilizceyse neden İngilizce', async () => {
    await anahtarlar({ sube: K_MG });
    vercel = {};
    const { setSyncState } = await import('../server/lib/settings');
    setSyncState('panel.profil', { uygulanan: KE_MAGAZA, bekleyen: null, at: 1 });
    const { db, schema } = await import('../server/db/client');
    const { eq } = await import('drizzle-orm');
    try {
      const { uploadBackup } = await import('../server/sync/yedek');
      await expect(uploadBackup(yedekDosyasi)).rejects.toThrow(/didn’t recognise the branch key/);
    } finally {
      db.delete(schema.syncState).where(eq(schema.syncState.key, 'panel.profil')).run();
    }
  });
});

describe('kasa: iki anahtarı da olan kafe kasası şube anahtarına geçince hiçbir şey kaybetmez', () => {
  it('eski bilgisayarın bağsız yedekleri listede kalır ve indirilir (ortak anahtarla); ortak anahtar geçersizse yalnız kendi dükkânı', async () => {
    store.clear();
    blobs.clear();
    sent.length = 0;
    vercel = { [`ASILPOS_CLOUD_SECRET_${MAGAZA}`]: K_MG };
    const { env } = await import('../server/env');
    Object.assign(env, { cloudUrl: CLOUD, merkezUrl: CLOUD, cloudSecret: SHARED, cloudSubeSecret: K_MG });
    (await import('../server/lib/kafe-anahtari')).kafeAnahtariSifirla();
    const { db, schema } = await import('../server/db/client');
    const { inArray } = await import('drizzle-orm');
    db.delete(schema.syncState).where(inArray(schema.syncState.key, ['merkez.kimlik', 'yedek.bulut'])).run();
    const { merkezBeat, identity } = await import('../server/sync/merkez');
    await merkezBeat();
    const y = await import('../server/sync/yedek');
    const veri = Buffer.concat([Buffer.from('SQLite format 3\0'), Buffer.alloc(200, 1)]);
    blobs.set('yedek/eski-bilgisayar/20261001-000000.lpy', y.sealBackup(veri, SHARED));
    const dir = mkdtempSync(join(tmpdir(), 'asilpos-iki-anahtar-'));
    writeFileSync(join(dir, 'y.db'), veri);
    await y.uploadBackup(join(dir, 'y.db'));
    const kendi = identity().id;
    expect(surum()[`sube:${kendi}`]).toBe(MAGAZA);
    expect((await y.listCloudBackups()).dukkanlar.sort()).toEqual(['eski-bilgisayar', kendi].sort());
    expect((await y.listCloudBackups('eski-bilgisayar')).yedekler.map((b) => b.pathname)).toEqual(['yedek/eski-bilgisayar/20261001-000000.lpy']);
    await y.stageRestore('yedek/eski-bilgisayar/20261001-000000.lpy', 'u1').catch(() => undefined);
    expect(sonrakiler('uzaktan/yedek/indir')).toEqual([[MAGAZA, 403], [null, 200]]);
    // Ortak anahtar değişti, bu kasadaki eski: kendi dükkânı sürer, bağsız olan asıl nedeniyle kapanır
    env.cloudSecret = 'e'.repeat(40);
    expect((await y.listCloudBackups()).dukkanlar).toEqual([kendi]);
    await expect(y.listCloudBackups('eski-bilgisayar')).rejects.toThrow(/bağlı değil/);
    await y.uploadBackup(join(dir, 'y.db'));
    expect(y.cloudBackupState().lastError).toBeNull();
    rmSync(dir, { recursive: true, force: true });
  });
});

describe('panelden gelen şube anahtarı', () => {
  it('bağlantı sorusu: yalnız şube anahtarı gelirse o yazılır, ortak anahtar satırına dokunulmaz; adres kasada yoksa açılmaz', async () => {
    const { dagitimFarki } = await import('../server/sync/baglanti-dagitim');
    const yanit = { ok: true, surum: 'ab12', baglanti: { ASILPOS_CLOUD_URL: CLOUD, ASILPOS_CLOUD_SUBE_SECRET: K_MG } };
    expect(dagitimFarki(yanit, { ASILPOS_CLOUD_URL: CLOUD, ASILPOS_CLOUD_SECRET: SHARED })?.edits).toEqual({ ASILPOS_CLOUD_SUBE_SECRET: K_MG });
    expect(dagitimFarki(yanit, { ASILPOS_CLOUD_URL: CLOUD, ASILPOS_CLOUD_SUBE_SECRET: K_MG })?.edits).toEqual({});
    expect(dagitimFarki(yanit, {})?.edits).toEqual({});
    expect(dagitimFarki({ ...yanit, baglanti: { ASILPOS_CLOUD_URL: CLOUD, ASILPOS_CLOUD_SUBE_SECRET: 'kisa' } }, { ASILPOS_CLOUD_URL: CLOUD })?.edits).toEqual({});
  });

  it('kurulum kodu: ortak anahtarsız yanıt şube anahtarını yazar', async () => {
    const { readRedeemAnswer } = await import('../server/sync/kurulum-kodu');
    const a = readRedeemAnswer({ ok: true, sube: { id: 'magaza-test', ad: 'Mağaza Test' }, baglanti: { ASILPOS_CLOUD_URL: CLOUD, ASILPOS_CLOUD_SUBE_SECRET: K_MG } });
    expect(a?.edits).toEqual({ ASILPOS_CLOUD_URL: CLOUD, ASILPOS_CLOUD_SUBE_SECRET: K_MG });
  });
});
