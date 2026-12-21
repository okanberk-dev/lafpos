import { createHmac } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { dukkanKanitMetni } from '@shared/baglanti';
import { REDIS_ONEKI } from '@shared/eski-adlar';
import { signedHeaders } from '../server/lib/signature';
import { upstashCommand } from './fake-upstash';
import { type Harness, startApp } from './harness';

/**
 * Dükkânın Uzaktan bağı (docs/07-UZAKTAN-ERISIM.md §6). Kurallar:
 *
 * a) Kendi anahtarı olan bir şubeye bağlı dükkân kasanın kanıtıyla taşınmaz.
 * b) Merkez kaydı başka bir şube kodu taşıyan dükkân kanıtla bağlanmaz.
 * c) Sahip bağı AsilPOS Uzaktan › Merkez'den görür, seçer ya da kaldırır; bağlanamayan kasa bunu ekranında söyler.
 *
 * Ortak anahtarla imzalı istek ve bağsız kafe dükkânı eskisi gibidir. Aynı dosyada: kayıt ve bildirim yalnız kendi şubesi
 * adına; iki anahtarı da geçersiz kalan kasa doğru nedeni söyler.
 */
const CLOUD = 'https://sube-bagi.test';
const SHARED = 's'.repeat(40);
const K_MG = 'k'.repeat(40);
const K_T = 't'.repeat(40);
const K_M = 'm'.repeat(40);
/** 12 karakterden uzun etiket: Merkez kaydına ilk 12'si kod olarak yazılır (server/sync/merkez.ts `kayitSube`) */
const MAGAZA = 'MAGAZATESTSUBESI';
const PAROLA = 'parola-0123456789';
const TUZLA_ID = 'kurulumtuzla0000000000001';
const MAGAZA_ID = 'kurulummagaza000000000001';
const KUR_T = 'kurulum-anahtari-tuzla-'.padEnd(43, 't');
const KUR_MG = 'kurulum-anahtari-magaza-'.padEnd(43, 'k');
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

let vercel: Record<string, string> = {};
const BASE_ENV = {
  ASILPOS_CLOUD_SECRET: SHARED,
  KV_REST_API_URL: 'https://redis.test',
  KV_REST_API_TOKEN: 't',
  ASILPOS_UZAKTAN_DEMO: '0',
  BLOB_READ_WRITE_TOKEN: 'rw',
  ASILPOS_UZAKTAN_PAROLA: PAROLA,
  ASILPOS_UZAKTAN_PAROLA_GEREKLI: '1',
};
const HEPSI = { [`ASILPOS_CLOUD_SECRET_${MAGAZA}`]: K_MG, ASILPOS_CLOUD_SECRET_TUZLA: K_T, ASILPOS_CLOUD_SECRET_MARINA: K_M };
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
const sent: { path: string; sube: string | null; status: number }[] = [];
const komutlar: string[][] = [];

beforeAll(async () => {
  h = await startApp({}, { branch: 'tuzla' });
  api = await import('../api/uzaktan');
  const realFetch = globalThis.fetch;
  vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
    const u = String(input instanceof Request ? input.url : input);
    if (u === 'https://redis.test') {
      const cmd = JSON.parse(String(init!.body)) as string[];
      komutlar.push(cmd);
      return new Response(JSON.stringify({ result: upstashCommand(store, cmd) }));
    }
    if (u.startsWith('https://blob.test/put/')) {
      blobs.set(u.slice('https://blob.test/put/'.length), Buffer.from(init!.body as Uint8Array));
      return new Response('{}', { status: 200 });
    }
    if (new URL(u).origin === CLOUD) {
      if (new URL(u).pathname.startsWith('/guncelleme/')) return new Response('yok', { status: 404 });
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

async function cloud(method: 'GET' | 'POST', path: string, key: string, o: { sube?: string; body?: unknown; headers?: Record<string, string> } = {}) {
  const url = new URL(`${CLOUD}/api/${path}`);
  const raw = o.body === undefined ? '' : JSON.stringify(o.body);
  const headers: Record<string, string> = { ...(o.headers ?? {}), ...signedHeaders(key, method, url, raw), ...(o.sube ? { 'x-laf-sube': o.sube } : {}), ...(raw ? { 'content-type': 'application/json' } : {}) };
  const res = await asVercel(() => (method === 'GET' ? api.GET(new Request(url, { method, headers })) : api.POST(new Request(url, { method, headers, body: raw || undefined }))));
  return { status: res.status, json: (await res.json()) as Record<string, unknown> };
}
/** Sahibin oturumuyla Merkez ucu (jetonsuz da çağrılır: denetimin kendisi) */
async function sahip(method: 'GET' | 'POST', path: string, body?: unknown, oturum = true) {
  let token = '';
  if (oturum) token = ((await cloud('POST', 'uzaktan/giris', SHARED, { body: { parola: PAROLA } })).json.token as string) ?? '';
  const raw = body === undefined ? undefined : JSON.stringify(body);
  const req = new Request(`${CLOUD}/api/${path}`, { method, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: raw });
  const res = await asVercel(() => (method === 'GET' ? api.GET(req) : api.POST(req)));
  return { status: res.status, json: (await res.json()) as Record<string, unknown> };
}
const surum = () => JSON.parse(store.get(`${REDIS_ONEKI}surum`) ?? '{}') as Record<string, string>;
const bag = (id: string) => surum()[`sube:${id}`];
const kanit = (kurulum: string, shop: string, sube: string) => ({ 'x-laf-dukkan': shop, 'x-laf-dukkan-kanit': createHmac('sha256', kurulum).update(dukkanKanitMetni(shop, sube)).digest('base64url') });
const snap = (at: number) => ({ gz: gzipSync(JSON.stringify({ v: 1, at, bootstrap: {}, patron: {}, floor: {}, kitchen: [], board: {}, orders: {} })).toString('base64') });
const rapor = (shop: string, at: number) => ({ gz: gzipSync(JSON.stringify({ v: 1, shop, today: '2026-12-21', at, days: [] })).toString('base64') });
const kurulum = (id: string, key: string, over: Record<string, unknown> = {}) =>
  store.set(`${REDIS_ONEKI}merkez:kurulum:${id}`, JSON.stringify({ id, key, ad: null, createdAt: 1, lastSeen: null, surum: null, build: null, guncelleme: null, gunAcik: null, lisans: { durum: 'aktif', bitis: null }, mod: 'otomatik', hedef: null, gonderildi: null, ...over }));
const bagla = (id: string, sube: string) => store.set(`${REDIS_ONEKI}surum`, JSON.stringify({ ...surum(), [`sube:${id}`]: sube }));

/** Tuzla'nın dükkânı için başka şubenin anahtarıyla bütün dükkân istekleri */
async function baskaSubeden(now = Date.now()) {
  const h1 = kanit(KUR_T, TUZLA_ID, MAGAZA);
  const ilk = [...blobs.keys()].find((k) => k.startsWith(`yedek/${TUZLA_ID}/`))!;
  return [
    await cloud('POST', 'uzaktan/yedek/liste', K_MG, { sube: MAGAZA, headers: h1, body: {} }),
    await cloud('POST', 'uzaktan/yedek/liste', K_MG, { sube: MAGAZA, headers: h1, body: { dukkan: TUZLA_ID } }),
    await cloud('POST', 'uzaktan/yedek/indir', K_MG, { sube: MAGAZA, headers: h1, body: { pathname: ilk } }),
    await cloud('POST', 'uzaktan/yedek/yukle', K_MG, { sube: MAGAZA, headers: h1, body: { boyut: 10 } }),
    await cloud('POST', 'uzaktan/push', K_MG, { sube: MAGAZA, headers: h1, body: snap(now) }),
    await cloud('POST', 'uzaktan/rapor', K_MG, { sube: MAGAZA, headers: h1, body: rapor(TUZLA_ID, now) }),
  ];
}

describe('bulut: Uzaktan bağının kuralları', () => {
  beforeEach(() => {
    store.clear();
    blobs.clear();
    vercel = { ...HEPSI };
    kurulum(TUZLA_ID, KUR_T);
    kurulum(MAGAZA_ID, KUR_MG);
    for (let i = 10; i < 45; i++) blobs.set(`yedek/${TUZLA_ID}/20261101-0000${i}.lpy`, Buffer.from('x'));
  });

  it('a) kendi anahtarı olan şubeye bağlı dükkân yalnız o şubeye açıktır, kanıtla taşınmaz', async () => {
    bagla(TUZLA_ID, 'TUZLA');
    const once = [...blobs.keys()];
    const r = await baskaSubeden();
    expect(r.map((x) => [x.status, x.json.code])).toEqual(r.map(() => [403, 'branch_bind_refused']));
    for (const x of r) expect(JSON.stringify(x.json)).not.toMatch(/blob\.test|TUZLA/);
    expect(bag(TUZLA_ID)).toBe('TUZLA');
    expect([...blobs.keys()]).toEqual(once);
    expect(surum()[TUZLA_ID]).toBeUndefined();
    // Tuzla'nın kasası hiç etkilenmez
    expect((await cloud('POST', 'uzaktan/yedek/liste', K_T, { sube: 'TUZLA', headers: kanit(KUR_T, TUZLA_ID, 'TUZLA'), body: {} })).status).toBe(200);
  });

  it('b) bağsız dükkân Merkez’deki şube kodunun şubesine bağlanır, başkasına bağlanmaz; ortak anahtar eskisi gibi', async () => {
    for (const kod of ['TUZLA', 'TZL', 'tuz-la']) {
      store.set(`${REDIS_ONEKI}surum`, '{}');
      kurulum(TUZLA_ID, KUR_T, { kod });
      const r = await baskaSubeden();
      expect([kod, r.map((x) => x.json.code)]).toEqual([kod, r.map(() => 'branch_bind_refused')]);
      expect(bag(TUZLA_ID)).toBeUndefined();
    }
    expect([...blobs.keys()]).toHaveLength(35);
    // Ortak anahtarla (şube anahtarına geçmemiş kafe) bağsız dükkân bugünkü gibi
    expect((await cloud('POST', 'uzaktan/push', SHARED, { headers: { 'x-laf-dukkan': TUZLA_ID }, body: snap(Date.now()) })).json).toEqual({ ok: true });
    expect((await cloud('POST', 'uzaktan/yedek/liste', SHARED, { headers: { 'x-laf-dukkan': TUZLA_ID }, body: {} })).status).toBe(200);
    // Kod şubeninse (kurulumun yazdığı ilk 12 karakter; tire ve küçük harf önemsiz) kanıt yeter
    for (const [id, key, sube, k, kod] of [[TUZLA_ID, KUR_T, 'TUZLA', K_T, 'tuz-la'], [MAGAZA_ID, KUR_MG, MAGAZA, K_MG, MAGAZA.slice(0, 12)]] as const) {
      kurulum(id, key, { kod });
      expect((await cloud('POST', 'uzaktan/yedek/liste', k, { sube, headers: kanit(key, id, sube), body: {} })).status).toBe(200);
      expect(bag(id)).toBe(sube);
    }
  });

  it('kodu olmayan eski kayıt kanıtla bağlanır (bugünkü gibi); anahtarı kalmamış şubeye bağlı dükkân da taşınabilir', async () => {
    expect((await cloud('POST', 'uzaktan/push', K_T, { sube: 'TUZLA', headers: kanit(KUR_T, TUZLA_ID, 'TUZLA'), body: snap(Date.now()) })).status).toBe(200);
    expect(bag(TUZLA_ID)).toBe('TUZLA');
    bagla(TUZLA_ID, 'ESKISUBE');
    expect((await cloud('POST', 'uzaktan/push', K_T, { sube: 'TUZLA', headers: kanit(KUR_T, TUZLA_ID, 'TUZLA'), body: snap(Date.now() + 1) })).status).toBe(200);
    expect(bag(TUZLA_ID)).toBe('TUZLA');
  });

  it('c) sahip bağı Merkez’den görür, seçer, kaldırır; bağlanamayan kasa seçimden sonra açılır', async () => {
    // Dükkân yanlış şubeye bağlı: Tuzla'nın kasası kendi kanıtıyla bağlanamaz, nedenini alır
    store.set(`${REDIS_ONEKI}merkez:kurulumlar`, JSON.stringify([TUZLA_ID, MAGAZA_ID]));
    await baskaSubeden();
    expect(bag(TUZLA_ID)).toBe(MAGAZA);
    const tuzla = () => cloud('POST', 'uzaktan/yedek/liste', K_T, { sube: 'TUZLA', headers: kanit(KUR_T, TUZLA_ID, 'TUZLA'), body: {} });
    const kapali = await tuzla();
    expect(kapali).toMatchObject({ status: 403, json: { code: 'branch_bind_refused', error: expect.stringContaining('Merkez') } });
    // Sahip Merkez'de görür: satırın bağı ve seçilebilecek şubeler (yalnız Vercel'de anahtarı olanlar)
    const liste = (await sahip('GET', 'merkez/kurulumlar')).json as { kurulumlar: { id: string; bag?: string | null }[]; bagSubeleri?: string[] };
    expect(liste.bagSubeleri).toEqual([MAGAZA, 'MARINA', 'TUZLA']);
    expect(Object.fromEntries(liste.kurulumlar.map((r) => [r.id, r.bag]))).toEqual({ [TUZLA_ID]: MAGAZA, [MAGAZA_ID]: null });
    // Oturumsuz ve kasanın imzasıyla yazılamaz
    expect((await sahip('POST', 'merkez/bag', { id: TUZLA_ID, sube: 'TUZLA' }, false)).status).toBe(401);
    expect((await cloud('POST', 'merkez/bag', K_MG, { sube: MAGAZA, body: { id: TUZLA_ID, sube: MAGAZA } })).status).toBe(401);
    // Olmayan kurulum ve anahtarı olmayan şube
    expect((await sahip('POST', 'merkez/bag', { id: 'x'.repeat(24), sube: 'TUZLA' })).status).toBe(404);
    expect((await sahip('POST', 'merkez/bag', { id: TUZLA_ID, sube: 'YOKSUBE' })).status).toBe(400);
    expect(bag(TUZLA_ID)).toBe(MAGAZA);
    // Sahip Tuzla'yı seçer: Tuzla'nın kasası açılır, öbür şubeye kapanır
    expect((await sahip('POST', 'merkez/bag', { id: TUZLA_ID, sube: 'TUZLA' })).json).toMatchObject({ ok: true, bag: 'TUZLA' });
    expect((await tuzla()).status).toBe(200);
    expect((await baskaSubeden()).every((x) => x.json.code === 'branch_bind_refused')).toBe(true);
    // Bağı kaldırma: dükkân bağsız olur, kasanın sonraki kanıtı yeniden bağlar
    expect((await sahip('POST', 'merkez/bag', { id: TUZLA_ID, sube: null })).json).toMatchObject({ ok: true, bag: null });
    expect(bag(TUZLA_ID)).toBeUndefined();
    expect((await tuzla()).status).toBe(200);
    expect(bag(TUZLA_ID)).toBe('TUZLA');
  });

  it('hiçbir şubenin anahtarı yoksa Merkez listesi eskisi gibi: bağ alanı ve ek Redis komutu yok', async () => {
    vercel = {};
    store.set(`${REDIS_ONEKI}merkez:kurulumlar`, JSON.stringify([TUZLA_ID]));
    komutlar.length = 0;
    const l = (await sahip('GET', 'merkez/kurulumlar')).json as { kurulumlar: object[] };
    expect(l).not.toHaveProperty('bagSubeleri');
    expect(l.kurulumlar[0]).not.toHaveProperty('bag');
    expect(komutlar.map((c) => c[0])).not.toContain('HMGET');
  });

  it('kurulum kaydı: şube anahtarıyla yalnız kendi şubesinin adı ve kodu yazılır; ortak anahtarla kayıt eskisi gibi', async () => {
    const { installIdFor } = await import('../api/_merkez');
    const kaydet = async (key: string, sube: string | undefined, kod: string, n: string) => {
      const anahtar = `yeni-kurulum-${n}`.padEnd(43, 'x');
      const id = installIdFor(anahtar);
      const r = await cloud('POST', 'merkez/kayit', key, { ...(sube ? { sube } : {}), body: { id, anahtar, sube: { ad: 'Tuzla Köşk', kod } } });
      return [r.status, (JSON.parse(store.get(`${REDIS_ONEKI}merkez:kurulum:${id}`)!) as { ad: string | null; kod?: string | null }).ad, (JSON.parse(store.get(`${REDIS_ONEKI}merkez:kurulum:${id}`)!) as { kod?: string | null }).kod ?? null];
    };
    expect(await kaydet(K_MG, MAGAZA, 'TUZLA', '1')).toEqual([200, null, null]);
    expect(await kaydet(K_MG, MAGAZA, MAGAZA.slice(0, 12), '2')).toEqual([200, 'Tuzla Köşk', MAGAZA.slice(0, 12)]);
    expect(await kaydet(SHARED, undefined, 'TUZLA', '3')).toEqual([200, 'Tuzla Köşk', 'TUZLA']);
  });

  it('bildirim: şube anahtarıyla yalnız kendi şubesinin dükkânı adına, ad Merkez kaydından; ortak anahtar eskisi gibi', async () => {
    kurulum(MAGAZA_ID, KUR_MG, { ad: 'Mağaza Bir' });
    bagla(TUZLA_ID, 'TUZLA');
    const bildir = (key: string, sube: string | undefined, dukkan: string | undefined) => cloud('POST', 'uzaktan/bildirim', key, { ...(sube ? { sube } : {}), body: { kind: 'kasa-farki', title: 'Kasa farkı', body: 'Kasada 48.000 TL eksik', at: 1, shop: 'Tuzla', ...(dukkan ? { dukkan } : {}) } });
    const son = () => (JSON.parse(store.get(`${REDIS_ONEKI}bildirim:son`) ?? '[]') as { shop: string | null; dukkan?: string }[])[0];
    for (const d of [TUZLA_ID, 'default', MAGAZA_ID, undefined]) expect([d, (await bildir(K_MG, MAGAZA, d)).json.code]).toEqual([d, 'branch_not_bound']);
    expect(son()).toBeUndefined();
    bagla(MAGAZA_ID, MAGAZA);
    expect((await bildir(K_MG, MAGAZA, MAGAZA_ID)).status).toBe(200);
    expect(son()).toMatchObject({ shop: 'Mağaza Bir', dukkan: MAGAZA_ID });
    expect((await bildir(SHARED, undefined, TUZLA_ID)).status).toBe(200);
    expect(son()).toMatchObject({ shop: 'Tuzla', dukkan: TUZLA_ID });
  });
});

describe('kasa: bağlanamayınca ve iki anahtar da tutmayınca ekranda doğru neden', () => {
  let dosya = '';
  let dir = '';
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'asilpos-sube-bagi-'));
    dosya = join(dir, 'y.db');
    writeFileSync(dosya, Buffer.concat([Buffer.from('SQLite format 3\0'), Buffer.alloc(200, 1)]));
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  const anahtarlar = async (o: { ortak?: string; sube?: string }) => Object.assign((await import('../server/env')).env, { cloudUrl: CLOUD, merkezUrl: CLOUD, cloudSecret: o.ortak ?? '', cloudSubeSecret: o.sube ?? '' });
  const gorunum = async () => (await import('../server/lib/ayar-dosyasi')).connectionView().bulut.subeAnahtari;
  const satir = async (dil?: 'tr' | 'en') => ((await import(/* @vite-ignore */ join(process.cwd(), 'src/pages/admin/ConnectionsAdmin.tsx'))) as { subeAnahtariLine: (s: unknown, d?: string) => string | null }).subeAnahtariLine(await gorunum(), dil);
  const push = async () => (await import('../server/sync/cloud')).pushSnapshot();
  const hata = async () => (await import('../server/sync/cloud')).cloudState().lastError;
  const kimlik = async () => (await import('../server/sync/merkez')).identity();
  beforeEach(async () => {
    store.clear();
    blobs.clear();
    sent.length = 0;
    vercel = { ...HEPSI };
    (await import('../server/lib/kafe-anahtari')).kafeAnahtariSifirla();
    (await import('../server/sync/cloud')).resetCloudSync();
    const { db, schema } = await import('../server/db/client');
    const { inArray } = await import('drizzle-orm');
    db.delete(schema.syncState).where(inArray(schema.syncState.key, ['merkez.kimlik', 'merkez.son', 'yedek.bulut'])).run();
  });
  const kodla = async (kod: string) => {
    const k = `${REDIS_ONEKI}merkez:kurulum:${(await kimlik()).id}`;
    store.set(k, JSON.stringify({ ...(JSON.parse(store.get(k)!) as object), kod }));
  };

  it('kafe (iki anahtar), Merkez kodu farklı: ortak anahtarla eskisi gibi sürer ama kart bağlanmadığını ve ne yapılacağını söyler; sahip seçince düzelir', async () => {
    await anahtarlar({ ortak: SHARED, sube: K_T });
    await (await import('../server/sync/merkez')).merkezBeat();
    await kodla('TZL');
    expect(await push()).toBe('sent');
    expect(sent.filter((s) => s.path === 'uzaktan/push').map((s) => [s.sube, s.status])).toEqual([['TUZLA', 403], [null, 200]]);
    expect(await gorunum()).toEqual({ durum: 'bag-reddi', ad: 'ASILPOS_CLOUD_SECRET_TUZLA' });
    expect(await satir()).toMatch(/Merkez/);
    expect(await satir('en')).toMatch(/Merkez/);
    expect(await satir('en')).not.toMatch(/[çğıöşüÇĞİÖŞÜ]/);
    // Şube anahtarıyla geçen başka istek (platform anahtarları) uyarıyı silmez
    await (await import('../server/sync/platform-anahtar')).pullPlatformKeys();
    expect((await gorunum()).durum).toBe('bag-reddi');
    await sahip('POST', 'merkez/bag', { id: (await kimlik()).id, sube: 'TUZLA' });
    const { uploadBackup } = await import('../server/sync/yedek');
    await uploadBackup(dosya);
    expect((await gorunum()).durum).toBe('kullaniliyor');
  });

  it('dükkân başka şubeye bağlıysa: hiçbir şey gitmez, özet ve yedek kartı ne yapılacağını yazar', async () => {
    await anahtarlar({ ortak: SHARED, sube: K_T });
    await (await import('../server/sync/merkez')).merkezBeat();
    bagla((await kimlik()).id, MAGAZA);
    expect(await push()).toBe('failed');
    expect(await hata()).toMatch(/Merkez.*TUZLA/);
    const { uploadBackup, cloudBackupState } = await import('../server/sync/yedek');
    await expect(uploadBackup(dosya)).rejects.toThrow(/Merkez/);
    expect(cloudBackupState().lastError).toMatch(/Merkez/);
  });

  it('uzaktan yönetim: özetteki şube dükkânın bağıyla aynı kurala bakar; dükkânın şubesi değilse sayılmaz', async () => {
    const { anahtarImzaMetni, imzaMetni } = await import('@shared/kontrol');
    const { merkezBeat } = await import('../server/sync/merkez');
    await anahtarlar({ sube: K_T });
    await merkezBeat();
    await push();
    await merkezBeat();
    const me = await kimlik();
    const durumKey = `${REDIS_ONEKI}kontrol:durum:${me.id}`;
    const gercek = JSON.parse(store.get(durumKey)!) as Record<string, unknown>;
    expect([bag(me.id), gercek.sube]).toEqual(['TUZLA', 'TUZLA']);
    const panel = async () => ((await sahip('GET', 'kontrol/durum')).json.durum as { anahtar: string }).anahtar;
    expect(await panel()).toBe(gercek.anahtar);
    // Özet başka bir şubeyi söylüyor: şubesiz sayılır
    const baskaAnahtar = 'MIIB'.padEnd(392, 'S');
    const durum = { ...gercek, at: Date.now(), anahtar: baskaAnahtar, anahtarImza: createHmac('sha256', K_MG).update(anahtarImzaMetni(me.id, baskaAnahtar)).digest('base64url'), sube: MAGAZA };
    const baskaOzet = async () => expect((await cloud('POST', 'merkez/nabiz', me.key, { headers: { 'x-laf-kurulum': me.id }, body: { surum: '0.88.0', build: 1_796_500_000, kontrol: { durum } } })).status).toBe(200);
    await baskaOzet();
    expect((JSON.parse(store.get(durumKey)!) as { sube: string }).sube).toBe(MAGAZA);
    expect(await panel()).toBe('');
    const gonder = await sahip('POST', 'kontrol/komut', { tur: 'ayar.kapanis', veri: { kapanis: '23:00' }, hedef: me.id });
    const kayit = Object.values(JSON.parse(store.get(`${REDIS_ONEKI}kontrol:komut:${me.id}`) ?? '{}') as Record<string, string>).map((x) => JSON.parse(x) as Parameters<typeof imzaMetni>[0] & { imza: string });
    for (const k of kayit) expect(k.imza).not.toBe(createHmac('sha256', K_MG).update(imzaMetni(k)).digest('base64url'));
    expect([gonder.status, kayit.length]).toEqual([200, 1]);
    // Bağsız dükkân: Merkez'de Tuzla'nın kodu varken de; kasanın kendi özeti geri gelince anahtarı yeniden açılır
    await sahip('POST', 'merkez/bag', { id: me.id, sube: null });
    await kodla('TUZLA');
    expect(await panel()).toBe('');
    store.set(durumKey, JSON.stringify(gercek));
    expect(await panel()).toBe(gercek.anahtar);
  });

  it('bulut iki anahtarı da tanımıyorsa "ortak anahtar kullanılıyor" denmez, şube anahtarı beklemeden yeniden denenir', async () => {
    await anahtarlar({ ortak: 'e'.repeat(40), sube: K_T });
    vercel = { [`ASILPOS_CLOUD_SECRET_${MAGAZA}`]: K_MG };
    expect(await push()).toBe('failed');
    expect(await hata()).toMatch(/şube anahtarını tanımadı/);
    expect(await gorunum()).toEqual({ durum: 'bulutta-yok-ortaksiz', ad: 'ASILPOS_CLOUD_SECRET_TUZLA' });
    const { uploadBackup, cloudBackupState } = await import('../server/sync/yedek');
    await expect(uploadBackup(dosya)).rejects.toThrow(/şube anahtarını tanımadı/);
    // Vercel düzelince 10 dakika beklenmez
    vercel = { ...HEPSI };
    await (await import('../server/sync/merkez')).merkezBeat();
    expect(await push()).toBe('sent');
    await uploadBackup(dosya);
    expect(cloudBackupState().lastError).toBeNull();
    expect((await gorunum()).durum).toBe('kullaniliyor');
    // Ortak anahtar yeniden geçerliyse (değeri değişti) geri dönüş eskisi gibi
    await anahtarlar({ ortak: SHARED, sube: K_T });
    vercel = {};
    expect(await push()).toBe('unchanged');
    const { pullPlatformKeys } = await import('../server/sync/platform-anahtar');
    expect(await pullPlatformKeys()).not.toHaveProperty('skipped');
    expect((await gorunum()).durum).toBe('bulutta-yok');
  });

  it('mağaza kasasında şube anahtarı boşsa neden şubenin dilinde onu ister; kafede metin eskisi gibi', async () => {
    await anahtarlar({ ortak: 'e'.repeat(40) });
    expect(await push()).toBe('failed');
    expect(await hata()).toBe('HTTP 401');
    const { setSyncState } = await import('../server/lib/settings');
    const { db, schema } = await import('../server/db/client');
    const { eq } = await import('drizzle-orm');
    setSyncState('panel.profil', { uygulanan: { v: 1, ulke: 'KE', isTuru: 'perakende', paraBirimi: 'KES', yerel: 'en-KE', kesir: 0, dil: 'en', vergi: { varsayilan: 'B', kodlar: [{ kod: 'B', oran: 16 }] }, ozellikler: ['barkod'] }, bekleyen: null, at: 1 });
    try {
      expect(await push()).toBe('failed');
      expect(await hata()).toMatch(/Branch key/);
    } finally {
      db.delete(schema.syncState).where(eq(schema.syncState.key, 'panel.profil')).run();
    }
  });
});
