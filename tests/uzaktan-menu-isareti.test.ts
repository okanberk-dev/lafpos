import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { signedHeaders } from '../server/lib/signature';
import { type UpstashCall, upstashCommand } from './fake-upstash';
import { REDIS_ONEKI, VERCEL_ALANI } from '@shared/eski-adlar';

/**
 * Tetik B'nin bulut payı (lafmaliyet `docs/planlar/kasa-menu-panelden.md` §3.5 B, §11.1 K3; docs/07-UZAKTAN-ERISIM.md §4
 * "Menü işareti"): Asil yönetim panelinin imzalı `POST /api/uzaktan/menu-isareti {sube, isaret}` ucu ve itmenin yanıtındaki
 * `menu`. Uç yalnız panelin anahtarıyla (`ASILPOS_UZAKTAN_PANEL_SECRET`) yazar; kasanın anahtarı 403, anahtar yoksa 503 ve
 * hiçbir komut çalışmaz. İtme alanı var olan HMGET'ten okur: komut sayısı değişmez (tests/uzaktan-kota.test.ts ile aynı
 * diziler). Eski kasa alanı sormaz, yanıtı aynı kalır. Tuzla ve Marina'nın işareti ayrı alanda. Değerler uydurmadır.
 */
const CLOUD = `https://${VERCEL_ALANI}`;
const SECRET = 'k'.repeat(40);
const PANEL = 'p'.repeat(44);
const PANEL_ONCEKI = 'q'.repeat(44);
const SUBE_TUZLA = 't'.repeat(40);
const REDIS = 'https://redis.test';
const HASH = `${REDIS_ONEKI}surum`;
const store = new Map<string, string>();
const log: UpstashCall[] = [];
const ENV = [
  'ASILPOS_CLOUD_SECRET',
  'ASILPOS_CLOUD_SECRET_TUZLA',
  'ASILPOS_UZAKTAN_PANEL_SECRET',
  'ASILPOS_UZAKTAN_PANEL_SECRET_ONCEKI',
  'KV_REST_API_URL',
  'KV_REST_API_TOKEN',
  'ASILPOS_UZAKTAN_PAROLA_GEREKLI',
  'ASILPOS_UZAKTAN_DEMO',
  'ASILPOS_UYE_EPOSTA',
];
const saved: Record<string, string | undefined> = {};
const BASE = JSON.parse(readFileSync(join(__dirname, '../api/demo-ozet.json'), 'utf8')) as { at: number; bootstrap: Record<string, unknown>; patron: Record<string, unknown> };

const api = () => import('../api/uzaktan');

beforeAll(() => {
  for (const k of ENV) saved[k] = process.env[k];
  for (const k of ENV) delete process.env[k];
  vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
    if (String(input) !== REDIS) throw new Error(`beklenmeyen istek: ${String(input)}`);
    return new Response(JSON.stringify({ result: upstashCommand(store, JSON.parse(String(init!.body)) as string[], log) }));
  });
});
afterAll(() => {
  vi.unstubAllGlobals();
  for (const k of ENV) saved[k] === undefined ? delete process.env[k] : (process.env[k] = saved[k]);
});
beforeEach(() => {
  for (const k of ENV) delete process.env[k];
  Object.assign(process.env, { ASILPOS_CLOUD_SECRET: SECRET, ASILPOS_UZAKTAN_PANEL_SECRET: PANEL, KV_REST_API_URL: REDIS, KV_REST_API_TOKEN: 't' });
  store.clear();
  log.length = 0;
});

const cmds = () => log.map((c) => c.cmd);
const alan = (f: string) => (JSON.parse(store.get(HASH) ?? '{}') as Record<string, string>)[f];

/** Panelin isteği: `key` ile imzalı (null: imzasız); gövde verildiği gibi */
async function isaret(body: unknown, key: string | null = PANEL, extra: { method?: string; headers?: Record<string, string> } = {}) {
  const { POST, GET } = await api();
  const raw = typeof body === 'string' ? body : JSON.stringify(body);
  const method = extra.method ?? 'POST';
  const url = new URL(`${CLOUD}/api/uzaktan/menu-isareti`);
  const headers = { ...(key ? signedHeaders(key, method, url, method === 'POST' ? raw : '') : {}), ...extra.headers };
  const req = new Request(`${CLOUD}/api/uzaktan?yol=uzaktan/menu-isareti`, { method, headers, ...(method === 'POST' ? { body: raw } : {}) });
  const res = await (method === 'POST' ? POST : GET)(req);
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}

function snap(at: number, sales = 100_000) {
  return { ...BASE, at, bootstrap: { ...BASE.bootstrap, serverTime: at }, patron: { ...BASE.patron, now: at, netSales: sales } };
}

/** Kasanın itmesi; `menuSube` verilirse gövdede (yeni kasa), `key` ve `sube` şube anahtarı denemesi için */
async function push(s: object, o: { shop?: string; menuSube?: unknown; key?: string; sube?: string } = {}) {
  const { POST } = await api();
  const body = JSON.stringify({ gz: gzipSync(JSON.stringify(s)).toString('base64'), ...(o.menuSube === undefined ? {} : { menuSube: o.menuSube }) });
  const headers = { ...signedHeaders(o.key ?? SECRET, 'POST', new URL(`${CLOUD}/api/uzaktan/push`), body), ...(o.shop ? { 'x-laf-dukkan': o.shop } : {}), ...(o.sube ? { 'x-laf-sube': o.sube } : {}) };
  const res = await POST(new Request(`${CLOUD}/api/uzaktan?yol=uzaktan/push`, { method: 'POST', body, headers }));
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}

describe('menü işareti ucu: yalnız panelin anahtarı yazar', () => {
  it('panelin imzasıyla şubenin işareti sürüm hash\'ine tek HSET ile yazılır; Tuzla ve Marina ayrı alanda', async () => {
    expect(await isaret({ sube: 'marina', isaret: '41.1796436000' })).toEqual({ status: 200, body: { ok: true } });
    expect(cmds()).toEqual(['HSET']);
    expect(alan('menu:marina')).toBe('41.1796436000');
    expect(await isaret({ sube: 'tuzla', isaret: '7.0' })).toMatchObject({ status: 200 });
    expect(alan('menu:tuzla')).toBe('7.0');
    expect(alan('menu:marina')).toBe('41.1796436000');
    // Bilinmeyen alan yok sayılır (sonraki panel fazlasını gönderebilir)
    expect(await isaret({ sube: 'marina', isaret: '42.1796436000', kaynak: 'karma' })).toMatchObject({ status: 200 });
    expect(alan('menu:marina')).toBe('42.1796436000');
  });

  it('anahtar tanımlı değilse 503 ve hiçbir komut çalışmaz; kasa anahtarıyla aynı değer de geçersiz', async () => {
    delete process.env.ASILPOS_UZAKTAN_PANEL_SECRET;
    expect(await isaret({ sube: 'marina', isaret: '41.0' }, PANEL)).toMatchObject({ status: 503, body: { code: 'not_configured' } });
    process.env.ASILPOS_UZAKTAN_PANEL_SECRET = 'kisa';
    expect(await isaret({ sube: 'marina', isaret: '41.0' }, 'kisa')).toMatchObject({ status: 503, body: { code: 'not_configured' } });
    process.env.ASILPOS_UZAKTAN_PANEL_SECRET = SECRET;
    expect(await isaret({ sube: 'marina', isaret: '41.0' }, SECRET)).toMatchObject({ status: 503, body: { code: 'panel_key_invalid' } });
    Object.assign(process.env, { ASILPOS_UZAKTAN_PANEL_SECRET: SUBE_TUZLA, ASILPOS_CLOUD_SECRET_TUZLA: SUBE_TUZLA });
    expect(await isaret({ sube: 'marina', isaret: '41.0' }, SUBE_TUZLA)).toMatchObject({ status: 503, body: { code: 'panel_key_invalid' } });
    expect(cmds()).toEqual([]);
    expect(store.size).toBe(0);
  });

  it('kasanın anahtarı (ortak ya da şube) 403, gövde okunmaz; imzasız ya da yanlış anahtar 401; hiçbir şey yazılmaz', async () => {
    process.env.ASILPOS_CLOUD_SECRET_TUZLA = SUBE_TUZLA;
    expect(await isaret({ sube: 'marina', isaret: '41.0' }, SECRET)).toMatchObject({ status: 403, body: { code: 'forbidden' } });
    expect(await isaret('bozuk gövde', SECRET)).toMatchObject({ status: 403, body: { code: 'forbidden' } });
    expect(await isaret({ sube: 'tuzla', isaret: '41.0' }, SUBE_TUZLA, { headers: { 'x-laf-sube': 'TUZLA' } })).toMatchObject({ status: 403 });
    expect(await isaret({ sube: 'marina', isaret: '41.0' }, null)).toMatchObject({ status: 401, body: { code: 'unauthorized' } });
    expect(await isaret({ sube: 'marina', isaret: '41.0' }, 'x'.repeat(44))).toMatchObject({ status: 401 });
    expect(cmds()).toEqual([]);
  });

  it('önceki panel anahtarı (değişim) kabul edilir; kasa anahtarıyla aynı önceki değer sayılmaz', async () => {
    process.env.ASILPOS_UZAKTAN_PANEL_SECRET_ONCEKI = PANEL_ONCEKI;
    expect(await isaret({ sube: 'marina', isaret: '43.0' }, PANEL_ONCEKI)).toMatchObject({ status: 200 });
    process.env.ASILPOS_UZAKTAN_PANEL_SECRET_ONCEKI = SECRET;
    expect(await isaret({ sube: 'marina', isaret: '44.0' }, SECRET)).toMatchObject({ status: 403 });
    expect(alan('menu:marina')).toBe('43.0');
  });

  it('bozuk gövde 400, şube ve işaret biçimi denetlenir, büyük gövde 413, POST dışı 405; hiçbiri yazmaz', async () => {
    expect(await isaret('{bozuk')).toMatchObject({ status: 400, body: { code: 'bad_body' } });
    expect(await isaret([1, 2])).toMatchObject({ status: 400, body: { code: 'bad_body' } });
    expect(await isaret({ isaret: '41.0' })).toMatchObject({ status: 400, body: { code: 'invalid', field: 'sube' } });
    for (const sube of ['Marina', 'marina:x', 'tümü', '', 'a'.repeat(25), 7]) expect((await isaret({ sube, isaret: '41.0' })).body, String(sube)).toMatchObject({ field: 'sube' });
    for (const v of ['41', 'abc', '41.1.2', '', 41.5, null]) expect((await isaret({ sube: 'marina', isaret: v })).body, String(v)).toMatchObject({ code: 'invalid', field: 'isaret' });
    expect(await isaret({ sube: 'marina', isaret: '41.0', dolgu: 'x'.repeat(1100) })).toMatchObject({ status: 413, body: { code: 'too_large' } });
    expect(await isaret({}, PANEL, { method: 'GET' })).toMatchObject({ status: 405 });
    expect(cmds()).toEqual([]);
  });
});

describe('itmenin yanıtında menü işareti: komut sayısı değişmez', () => {
  it('yeni kasa şubesini söyler: işaret var olan HMGET\'ten gelir, nabız HMGET + HSET, değişiklik HMGET + SET + HSET', async () => {
    const T = BASE.at;
    await isaret({ sube: 'marina', isaret: '41.1796436000' });
    log.length = 0;
    expect(await push(snap(T), { menuSube: 'marina' })).toEqual({ status: 200, body: { ok: true, menu: '41.1796436000' } });
    expect(cmds()).toEqual(['HMGET', 'GET', 'SET', 'HSET']);
    log.length = 0;
    expect(await push(snap(T + 300_000), { menuSube: 'marina' })).toEqual({ status: 200, body: { ok: true, unchanged: true, menu: '41.1796436000' } });
    expect(cmds()).toEqual(['HMGET', 'HSET']);
    log.length = 0;
    expect(await push(snap(T + 320_000, 125_000), { menuSube: 'marina' })).toEqual({ status: 200, body: { ok: true, menu: '41.1796436000' } });
    expect(cmds()).toEqual(['HMGET', 'SET', 'HSET']);
    // Yeniden gönderilen eski özet: yalnız HMGET, işaret yine yanıtta
    log.length = 0;
    expect(await push(snap(T + 310_000), { menuSube: 'marina' })).toEqual({ status: 200, body: { ok: true, stale: true, menu: '41.1796436000' } });
    expect(cmds()).toEqual(['HMGET']);
  });

  it('eski kasa (alansız) ve işareti olmayan şube: yanıt bugünkü gibi, menü yok; başka şubenin işareti gelmez', async () => {
    const T = BASE.at;
    await isaret({ sube: 'tuzla', isaret: '9.0' });
    expect(await push(snap(T))).toEqual({ status: 200, body: { ok: true } });
    expect(await push(snap(T + 1000, 1), { menuSube: 'marina' })).toEqual({ status: 200, body: { ok: true } });
    expect((await push(snap(T + 2000, 2), { shop: 'tuzla-kasa', menuSube: 'tuzla' })).body).toEqual({ ok: true, menu: '9.0' });
    // Geçersiz şube yok sayılır, itme sürer
    expect(await push(snap(T + 3000, 3), { menuSube: 'Tuzla!' })).toEqual({ status: 200, body: { ok: true } });
    expect(await push(snap(T + 4000, 4), { menuSube: 42 })).toEqual({ status: 200, body: { ok: true } });
  });

  it('şube anahtarı reddedilen itme işaret döndürmez', async () => {
    process.env.ASILPOS_CLOUD_SECRET_TUZLA = SUBE_TUZLA;
    await isaret({ sube: 'tuzla', isaret: '9.0' });
    // Tuzla'nın kendi anahtarıyla bağlanmış dükkân; ortak anahtarlı başka kasa ona yazamaz (403) ve işareti de almaz
    store.set(HASH, JSON.stringify({ ...(JSON.parse(store.get(HASH)!) as object), 'sube:tuzla-kasa': 'TUZLA' }));
    const red = await push(snap(BASE.at), { shop: 'tuzla-kasa', menuSube: 'tuzla' });
    expect(red.status).toBe(403);
    expect(red.body).not.toHaveProperty('menu');
  });

  it('görünüm menü alanını dükkân saymaz', async () => {
    const T = BASE.at;
    await push(snap(T), { shop: 'kasa-1' });
    await isaret({ sube: 'marina', isaret: '41.0' });
    const { POST, GET } = await api();
    const token = ((await (await POST(new Request(`${CLOUD}/api/uzaktan?yol=uzaktan/giris`, { method: 'POST', body: '{}' }))).json()) as { token: string }).token;
    const shops = (await (await GET(new Request(`${CLOUD}/api/uzaktan?yol=uzaktan/dukkanlar`, { headers: { authorization: `Bearer ${token}` } }))).json()) as { id: string }[];
    expect(shops.map((s) => s.id)).toEqual(['kasa-1']);
  });
});

describe('belge', () => {
  it('docs/07-UZAKTAN-ERISIM.md uç, alan ve komut sayısını anlatır', () => {
    const doc = readFileSync(join(__dirname, '../docs/07-UZAKTAN-ERISIM.md'), 'utf8').replace(/\s+/g, ' ');
    expect(doc).toContain('POST /api/uzaktan/menu-isareti');
    expect(doc).toContain('`menu:<şube>`');
    expect(doc).toContain('ASILPOS_UZAKTAN_PANEL_SECRET');
  });
});
