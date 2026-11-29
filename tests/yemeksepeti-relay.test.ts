import { createHash, createHmac } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { type Harness, startApp } from './harness';
import { REDIS_ONEKI, VERCEL_ALANI } from '@shared/eski-adlar';

/**
 * Yemeksepeti aktarıcısı (api/uzaktan.ts `yemeksepeti/*`): Delivery Hero'nun JWT'li itmesi Redis listesine girer ve
 * `remoteOrderId` ile onaylanır; durum bildirimi de listeye; kasa listeyi kafe anahtarıyla imzalı çeker ve siler.
 * Gelen kutusu restorana ayrılır: ortamda tanımlı restoranın kaydı kendi listesine, kasa `?restoran=` ile yalnız
 * kendininkini çeker ve siler. Upstash yerine bellekte liste komutlarını bilen sahte Redis.
 */
const SECRET = 'c'.repeat(40);
const PLUGIN_SECRET = 'dh-plugin-secret-123';
const store = new Map<string, string>();
const lists = new Map<string, string[]>();
let h: Harness;

/** Sahte Delivery Hero middleware'i (Uzaktan'ın entegratör jetonuyla çağrıları) */
const mw = { calls: [] as string[], bodies: [] as unknown[], logins: 0, tokens: new Set<string>(), status: [] as number[] };
const MW_USER = 'nextgen-kullanici';
const MW_PASS = 'nextgen-parola-gizli';
async function fakeMw(url: string, init?: RequestInit): Promise<Response> {
  const u = new URL(url);
  const out = (code: number, body: unknown) => new Response(JSON.stringify(body), { status: code, headers: { 'content-type': 'application/json' } });
  if (u.pathname === '/v2/login') {
    mw.calls.push('login');
    const f = new URLSearchParams(String(init?.body ?? ''));
    if (f.get('username') !== MW_USER || f.get('password') !== MW_PASS || f.get('grant_type') !== 'client_credentials') return out(401, { code: 'POS_ERROR' });
    const t = `mwjeton-${++mw.logins}`;
    mw.tokens.add(t);
    return out(200, { access_token: t, expires_in: 1800, token_type: 'bearer' });
  }
  const bearer = String((init?.headers as Record<string, string>)?.authorization ?? '').replace(/^Bearer /, '');
  if (!mw.tokens.has(bearer)) return out(401, { code: 'AUTHORIZATION_ERROR' });
  mw.calls.push(`${init?.method} ${u.pathname}`);
  mw.bodies.push(init?.body ? JSON.parse(String(init.body)) : null);
  const forced = mw.status.shift();
  if (forced) return out(forced, { code: 'INVALID_REQUEST', message: 'zorla' });
  return out(200, u.pathname.endsWith('/availability') && init?.method === 'GET' ? [{ availabilityState: 'OPEN', changeable: true, platformKey: 'YS_TR', platformRestaurantId: 'a83x', secret: 'gitmemeli' }] : { message: 'Order status successfully changed.' });
}

/** Restoranın kendi listesi: adda kimliğin SHA-256 özetinin ilk 16 hanesi (api/uzaktan.ts restaurantLists) */
const own = (list: 'inbox' | 'status', id: string) => `${REDIS_ONEKI}ys:${list}:r:${createHash('sha256').update(id, 'utf8').digest('hex').slice(0, 16)}`;

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
/** Delivery Hero'nun JWT'si: HS512, `service: middleware` */
function jwt(secret: string, payload: Record<string, unknown> = { service: 'middleware' }, alg: 'HS512' | 'HS256' = 'HS512') {
  const head = `${b64({ typ: 'JWT', alg })}.${b64(payload)}`;
  return `${head}.${createHmac(alg === 'HS512' ? 'sha512' : 'sha256', secret).update(head).digest('base64url')}`;
}

beforeAll(async () => {
  h = await startApp();
  Object.assign(process.env, { ASILPOS_CLOUD_SECRET: SECRET, YEMEKSEPETI_PLUGIN_SECRET: PLUGIN_SECRET, YEMEKSEPETI_REMOTE_ID: 'POS_1', ASILPOS_UZAKTAN_DEMO: '0', KV_REST_API_URL: 'https://redis.test', KV_REST_API_TOKEN: 't' });
  const realFetch = globalThis.fetch;
  vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
    if (String(input).startsWith('https://mw.test/')) return fakeMw(String(input), init);
    if (String(input) !== 'https://redis.test') return realFetch(input, init);
    const [cmd, key, ...rest] = JSON.parse(String(init!.body)) as (string | number)[];
    const k = String(key);
    let result: unknown = null;
    if (cmd === 'GET') result = store.get(k) ?? null;
    if (cmd === 'SET') {
      if (rest.includes('NX') && store.has(k)) result = null;
      else (store.set(k, String(rest[0])), (result = 'OK'));
    }
    if (cmd === 'DEL') result = store.delete(k) ? 1 : 0;
    if (cmd === 'EXPIRE') result = 1;
    if (cmd === 'RPUSH') {
      const l = lists.get(k) ?? [];
      l.push(String(rest[0]));
      lists.set(k, l);
      result = l.length;
    }
    if (cmd === 'LLEN') result = (lists.get(k) ?? []).length;
    if (cmd === 'LTRIM') {
      const l = lists.get(k) ?? [];
      const start = Number(rest[0]);
      lists.set(k, start < 0 ? l.slice(start) : l.slice(start, Number(rest[1]) + 1));
      result = 'OK';
    }
    if (cmd === 'LRANGE') {
      const l = lists.get(k) ?? [];
      const end = Number(rest[1]);
      result = l.slice(Number(rest[0]), end < 0 ? l.length + end + 1 : end + 1);
    }
    if (cmd === 'LREM') {
      const l = lists.get(k) ?? [];
      const i = l.indexOf(String(rest[1]));
      if (i >= 0) l.splice(i, 1);
      result = i >= 0 ? 1 : 0;
    }
    return new Response(JSON.stringify({ result }), { status: 200 });
  });
});
afterAll(() => {
  vi.unstubAllGlobals();
  h.cleanup();
});

const api = () => import('../api/uzaktan');
const req = (path: string, init: RequestInit = {}) => new Request(`https://${VERCEL_ALANI}/api/uzaktan?yol=${path}`, init);
const order = { token: 'tok-1', code: 'n0s1-w0k1', shortCode: '42', expeditionType: 'pickup', products: [{ name: 'Latte', quantity: '1', unitPrice: '190.00', paidPrice: '190.00' }], price: { grandTotal: '190.00' } };

describe('Yemeksepeti aktarıcısı', () => {
  it('JWT doğrulaması: anahtar, service iddiası ve süre', async () => {
    const { verifyMiddlewareJwt } = await api();
    expect(verifyMiddlewareJwt(PLUGIN_SECRET, `Bearer ${jwt(PLUGIN_SECRET)}`)).toBe(true);
    expect(verifyMiddlewareJwt(PLUGIN_SECRET, jwt(PLUGIN_SECRET, { service: 'middleware' }, 'HS256'))).toBe(true);
    expect(verifyMiddlewareJwt(PLUGIN_SECRET, `Bearer ${jwt('baska')}`)).toBe(false);
    expect(verifyMiddlewareJwt(PLUGIN_SECRET, `Bearer ${jwt(PLUGIN_SECRET, { service: 'panel' })}`)).toBe(false);
    expect(verifyMiddlewareJwt(PLUGIN_SECRET, `Bearer ${jwt(PLUGIN_SECRET, { service: 'middleware', exp: Math.floor(Date.now() / 1000) - 10 })}`)).toBe(false);
    expect(verifyMiddlewareJwt('', `Bearer ${jwt('')}`)).toBe(false);
    expect(verifyMiddlewareJwt(PLUGIN_SECRET, null)).toBe(false);
    expect(verifyMiddlewareJwt(PLUGIN_SECRET, 'Bearer a.b')).toBe(false);
  });

  it('sipariş itmesi: JWT yoksa 401, yanlış restoran 400, doğru istek remoteOrderId ile onaylanır; durum bildirimi kuyruğa', async () => {
    const { POST, PUT, GET } = await api();
    const setup = await (await GET(req('uzaktan/kurulum'))).json();
    expect(setup).toMatchObject({ yemeksepeti: true });
    const auth = { authorization: `Bearer ${jwt(PLUGIN_SECRET)}`, 'content-type': 'application/json' };
    expect((await POST(req('yemeksepeti/order/POS_1', { method: 'POST', body: JSON.stringify(order) }))).status).toBe(401);
    const wrong = await POST(req('yemeksepeti/order/BASKA', { method: 'POST', body: JSON.stringify(order), headers: auth }));
    expect(wrong.status).toBe(400);
    expect(await wrong.json()).toMatchObject({ reason: 'MENU_ACCOUNT_SETTINGS' });
    const noToken = await POST(req('yemeksepeti/order/POS_1', { method: 'POST', body: JSON.stringify({ code: 'x' }), headers: auth }));
    expect(noToken.status).toBe(400);
    const ok = await POST(req('yemeksepeti/order/POS_1', { method: 'POST', body: JSON.stringify(order), headers: auth }));
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ remoteResponse: { remoteOrderId: 'tok-1' } });
    const st = await PUT(req('yemeksepeti/remoteId/POS_1/remoteOrder/tok-1/posOrderStatus', { method: 'PUT', body: JSON.stringify({ status: 'ORDER_CANCELLED', message: 'Customer cancelled' }), headers: auth }));
    expect(st.status).toBe(200);
    // Kasanın kullanmadığı durumlar (kurye geldi gibi) kutuya girmez
    const other = await PUT(req('yemeksepeti/remoteId/POS_1/remoteOrder/tok-1/posOrderStatus', { method: 'PUT', body: JSON.stringify({ status: 'COURIER_ARRIVED_AT_VENDOR' }), headers: auth }));
    expect(other.status).toBe(200);
    // Sipariş ve iptal ayrı listelerde (iptal, bekletilen siparişlerin arkasında kalmasın); restoran ortamda tanımlı
    // (eski öneksiz YEMEKSEPETI_REMOTE_ID): kendi listeleri, ortak liste boş
    expect(lists.get(own('inbox', 'POS_1'))).toHaveLength(1);
    expect(lists.get(own('status', 'POS_1'))).toHaveLength(1);
    expect(lists.get(`${REDIS_ONEKI}ys:inbox`) ?? []).toHaveLength(0);
    // 512 karakterden uzun belirteç reddedilir (kırpılıp eşleşmez hale gelmesin)
    const long = await PUT(req(`yemeksepeti/remoteId/POS_1/remoteOrder/${'x'.repeat(513)}/posOrderStatus`, { method: 'PUT', body: JSON.stringify({ status: 'ORDER_CANCELLED' }), headers: auth }));
    expect(long.status).toBe(400);
    // Boş gövdeli (null) JWT başlığı ya da yükü: 401, çökme yok
    const nullJwt = `${Buffer.from('null').toString('base64url')}.${Buffer.from('null').toString('base64url')}.x`;
    expect((await POST(req('yemeksepeti/order/POS_1', { method: 'POST', body: JSON.stringify(order), headers: { authorization: `Bearer ${nullJwt}` } }))).status).toBe(401);
  });

  it('gelen kutusu doluysa kırpılmaz: Delivery Hero 503 alır ve yeniden dener; aşırı büyük sipariş 400', async () => {
    const { POST } = await api();
    const auth = { authorization: `Bearer ${jwt(PLUGIN_SECRET)}`, 'content-type': 'application/json' };
    const key = own('inbox', 'POS_1');
    const saved = lists.get(key) ?? [];
    lists.set(key, [...saved, ...Array.from({ length: 500 - saved.length }, (_, i) => JSON.stringify({ id: `dolu-${i}`, kind: 'status' }))]);
    const full = await POST(req('yemeksepeti/order/POS_1', { method: 'POST', body: JSON.stringify({ ...order, token: 'tok-dolu' }), headers: auth }));
    expect(full.status).toBe(503);
    expect(lists.get(key)).toHaveLength(500);
    expect(lists.get(key)![0]).toBe(saved[0]);
    lists.set(key, saved);
    const huge = await POST(req('yemeksepeti/order/POS_1', { method: 'POST', body: JSON.stringify({ ...order, token: 'tok-buyuk', comments: { customerComment: 'x'.repeat(300_000) } }), headers: auth }));
    expect(huge.status).toBe(400);
  });

  it('kasa gelen kutusunu imzalı çeker ve işlediklerini siler; imzasız istek 401', async () => {
    const { signedHeaders } = await import('../server/lib/signature');
    const { GET, POST } = await api();
    expect((await GET(req('yemeksepeti/inbox'))).status).toBe(401);
    // Restoranın kimliği imzalı sorguda: imzasız ya da sorgusu değiştirilmiş istek 401
    const url = new URL(`https://${VERCEL_ALANI}/api/yemeksepeti/inbox?restoran=POS_1`);
    expect((await GET(req('yemeksepeti/inbox&restoran=BASKA', { headers: signedHeaders(SECRET, 'GET', url, '') }))).status).toBe(401);
    const got = await GET(req('yemeksepeti/inbox&restoran=POS_1', { headers: signedHeaders(SECRET, 'GET', url, '') }));
    expect(got.status).toBe(200);
    const body = (await got.json()) as { items: { id: string; kind: string; remoteId: string; order?: { token: string }; remoteOrderId?: string; status?: string }[]; total: number };
    expect(body.total).toBe(2);
    // Önce iptaller, sonra siparişler
    expect(body.items[0]).toMatchObject({ kind: 'status', remoteOrderId: 'tok-1', status: 'ORDER_CANCELLED' });
    expect(body.items[1]).toMatchObject({ kind: 'order', remoteId: 'POS_1', order: { token: 'tok-1' } });
    const ackUrl = new URL(`https://${VERCEL_ALANI}/api/yemeksepeti/inbox/ack?restoran=POS_1`);
    const ackBody = JSON.stringify({ ids: body.items.map((i) => i.id) });
    const ack = await POST(req('yemeksepeti/inbox/ack&restoran=POS_1', { method: 'POST', body: ackBody, headers: { ...signedHeaders(SECRET, 'POST', ackUrl, ackBody), 'content-type': 'application/json' } }));
    expect(await ack.json()).toEqual({ ok: true, removed: 2 });
    const empty = (await (await GET(req('yemeksepeti/inbox&restoran=POS_1', { headers: signedHeaders(SECRET, 'GET', url, '') }))).json()) as { items: unknown[] };
    expect(empty.items).toHaveLength(0);
  });
});

describe('Yemeksepeti gelen kutusu şubeye ayrılır', () => {
  const auth = () => ({ authorization: `Bearer ${jwt(PLUGIN_SECRET)}`, 'content-type': 'application/json' });
  /** Kasanın imzalı çekimi; `restoran` yoksa eski kasa (sorgusuz) */
  async function pull(restoran?: string) {
    const { signedHeaders } = await import('../server/lib/signature');
    const { GET } = await api();
    const q = restoran == null ? '' : `?restoran=${encodeURIComponent(restoran)}`;
    const url = new URL(`https://${VERCEL_ALANI}/api/yemeksepeti/inbox${q}`);
    const res = await GET(req(`yemeksepeti/inbox${q.replace('?', '&')}`, { headers: signedHeaders(SECRET, 'GET', url, '') }));
    expect(res.status).toBe(200);
    return (await res.json()) as { items: { id: string; kind: string; remoteId: string; order?: { token: string }; remoteOrderId?: string }[]; total: number };
  }
  async function ack(ids: string[], restoran?: string) {
    const { signedHeaders } = await import('../server/lib/signature');
    const { POST } = await api();
    const q = restoran == null ? '' : `?restoran=${encodeURIComponent(restoran)}`;
    const url = new URL(`https://${VERCEL_ALANI}/api/yemeksepeti/inbox/ack${q}`);
    const body = JSON.stringify({ ids });
    return (await (await POST(req(`yemeksepeti/inbox/ack${q.replace('?', '&')}`, { method: 'POST', body, headers: { ...signedHeaders(SECRET, 'POST', url, body), 'content-type': 'application/json' } }))).json()) as { removed: number };
  }
  async function push(remoteId: string, token: string) {
    const { POST, PUT } = await api();
    expect((await POST(req(`yemeksepeti/order/${remoteId}`, { method: 'POST', body: JSON.stringify({ ...order, token }), headers: auth() }))).status).toBe(200);
    expect((await PUT(req(`yemeksepeti/remoteId/${remoteId}/remoteOrder/${token}/posOrderStatus`, { method: 'PUT', body: JSON.stringify({ status: 'ORDER_CANCELLED' }), headers: auth() }))).status).toBe(200);
  }
  const ENV = { YEMEKSEPETI_MARINA_REMOTE_ID: 'POS_MARINA', YEMEKSEPETI_TUZLA_REMOTE_ID: 'POS_TUZLA' };

  it('her restoranın kaydı kendi listesine; kasa yalnız kendininkini çeker ve siler, başka şubenin kaydını silemez; eski kasa hepsini görür', async () => {
    lists.clear();
    Object.assign(process.env, ENV);
    try {
      await push('POS_MARINA', 'tok-m');
      await push('POS_TUZLA', 'tok-t');
      expect(lists.get(own('inbox', 'POS_MARINA'))).toHaveLength(1);
      expect(lists.get(own('status', 'POS_MARINA'))).toHaveLength(1);
      expect(lists.get(own('inbox', 'POS_TUZLA'))).toHaveLength(1);
      expect(lists.get(own('status', 'POS_TUZLA'))).toHaveLength(1);
      expect(lists.get(`${REDIS_ONEKI}ys:inbox`) ?? []).toHaveLength(0);
      expect(lists.get(`${REDIS_ONEKI}ys:status`) ?? []).toHaveLength(0);
      // Ham kimlik anahtara girmez
      expect([...lists.keys()].join(' ')).not.toContain('POS_MARINA');
      // Marina kasası yalnız kendi kaydını görür (önce iptal)
      const marina = await pull('POS_MARINA');
      expect(marina.total).toBe(2);
      expect(marina.items.map((i) => [i.kind, i.remoteId])).toEqual([['status', 'POS_MARINA'], ['order', 'POS_MARINA']]);
      const tuzla = await pull('POS_TUZLA');
      expect(tuzla.items.map((i) => i.remoteId)).toEqual(['POS_TUZLA', 'POS_TUZLA']);
      // Marina kasası Tuzla'nın kayıt kimliklerini gönderse de silinmez (yalnız kendi listelerinde siler)
      expect(await ack(tuzla.items.map((i) => i.id), 'POS_MARINA')).toMatchObject({ removed: 0 });
      expect((await pull('POS_TUZLA')).total).toBe(2);
      // Ortamda tanımsız restoran ortak listeyi okur (bugünkü davranış); orada kayıt yok
      expect((await pull('POS_BILINMEYEN')).items).toHaveLength(0);
      // Sorgusuz eski kasa: ortak listeyle birlikte bütün restoranlarınki (güncellenene dek sipariş kaçmasın)
      const old = await pull();
      expect(old.total).toBe(4);
      expect(old.items.map((i) => i.kind)).toEqual(['status', 'status', 'order', 'order']);
      expect(new Set(old.items.map((i) => i.remoteId))).toEqual(new Set(['POS_MARINA', 'POS_TUZLA']));
      // Kendi kaydını siler
      expect(await ack(marina.items.map((i) => i.id), 'POS_MARINA')).toMatchObject({ removed: 2 });
      expect((await pull('POS_MARINA')).total).toBe(0);
      expect((await pull('POS_TUZLA')).total).toBe(2);
      // Eski kasanın silmesi bütün listelerde (eski davranış)
      expect(await ack(tuzla.items.map((i) => i.id))).toMatchObject({ removed: 2 });
      expect((await pull()).total).toBe(0);
    } finally {
      for (const k of Object.keys(ENV)) delete process.env[k];
    }
  });

  it('ortamda da kayıtta da olmayan restoran: sipariş 400 (MENU_ACCOUNT_SETTINGS), durum bildirimi 404; kutuya hiçbir şey girmez', async () => {
    lists.clear();
    const saved = process.env.YEMEKSEPETI_REMOTE_ID;
    delete process.env.YEMEKSEPETI_REMOTE_ID;
    try {
      const { POST, PUT } = await api();
      const res = await POST(req('yemeksepeti/order/POS_HERHANGI', { method: 'POST', body: JSON.stringify({ ...order, token: 'tok-h' }), headers: auth() }));
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ reason: 'MENU_ACCOUNT_SETTINGS', message: 'Unknown remoteId' });
      expect((await PUT(req('yemeksepeti/remoteId/POS_HERHANGI/remoteOrder/tok-h/posOrderStatus', { method: 'PUT', body: JSON.stringify({ status: 'ORDER_CANCELLED' }), headers: auth() }))).status).toBe(404);
      expect([...lists.values()].flat()).toHaveLength(0);
    } finally {
      process.env.YEMEKSEPETI_REMOTE_ID = saved;
    }
  });
});

describe('Yemeksepeti çok restoranlı yapı: POS kimliğinin kaydı ve merkezden middleware', () => {
  const auth = () => ({ authorization: `Bearer ${jwt(PLUGIN_SECRET)}`, 'content-type': 'application/json' });
  /** Kasanın imzalı POST'u (`yol` yemeksepeti/… ; sorgu `&` ile) */
  async function kasa(yol: string, body: unknown, query: Record<string, string> = {}) {
    const { signedHeaders } = await import('../server/lib/signature');
    const { POST } = await api();
    const q = new URLSearchParams(query).toString();
    const url = new URL(`https://${VERCEL_ALANI}/api/${yol}${q ? `?${q}` : ''}`);
    const raw = JSON.stringify(body);
    return POST(req(`${yol}${q ? `&${q}` : ''}`, { method: 'POST', body: raw, headers: { ...signedHeaders(SECRET, 'POST', url, raw), 'content-type': 'application/json' } }));
  }
  const MERKEZ = { YEMEKSEPETI_MW_URL: 'https://mw.test', YEMEKSEPETI_USERNAME: MW_USER, YEMEKSEPETI_PASSWORD: MW_PASS };

  it('kasa POS kimliğini şubesine kaydeder; başka şube alamaz (409); sipariş kayıtlı restoranın kutusuna girer; eski kimlik bırakılır', async () => {
    lists.clear();
    const r1 = await kasa('yemeksepeti/kayit', { remoteId: 'ASILPOS-TUZLA-K7M3QX', kod: 'a83x' }, { sube: 'tuzla' });
    expect(r1.status).toBe(200);
    expect(await r1.json()).toEqual({ ok: true, kayitli: true });
    // Kayıtta ham kimlik anahtar adına girmez; değer yalnız şube ve kod taşır
    const kayitKey = [...store.keys()].find((k) => k.includes('ys:kayit:'))!;
    expect(kayitKey).not.toContain('ASILPOS-TUZLA');
    expect(JSON.parse(store.get(kayitKey)!)).toMatchObject({ remoteId: 'ASILPOS-TUZLA-K7M3QX', sube: 'TUZLA', kod: 'a83x' });
    expect((await kasa('yemeksepeti/kayit', { remoteId: 'ASILPOS-TUZLA-K7M3QX' }, { sube: 'marina' })).status).toBe(409);
    expect((await kasa('yemeksepeti/kayit', { remoteId: 'bad id' }, { sube: 'tuzla' })).status).toBe(400);
    expect((await kasa('yemeksepeti/kayit', { remoteId: 'X' }, {})).status).toBe(400);
    const { POST } = await api();
    const ok = await POST(req('yemeksepeti/order/ASILPOS-TUZLA-K7M3QX', { method: 'POST', body: JSON.stringify({ ...order, token: 'tok-kayit' }), headers: auth() }));
    expect(ok.status).toBe(200);
    expect(lists.get(own('inbox', 'ASILPOS-TUZLA-K7M3QX'))).toHaveLength(1);
    // Kimlik değişti: yenisi kaydolur, eskisi (bu şubenin) bırakılır
    expect((await kasa('yemeksepeti/kayit', { remoteId: 'ASILPOS-TUZLA-YENI01', onceki: 'ASILPOS-TUZLA-K7M3QX' }, { sube: 'tuzla' })).status).toBe(200);
    expect([...store.keys()].filter((k) => k.includes('ys:kayit:'))).toHaveLength(1);
  });

  it('aynı sipariş belirteci yeniden gelirse (Delivery Hero yeniden denemesi) kutuya ikinci kez girmez, aynı yanıt döner', async () => {
    lists.clear();
    const { POST } = await api();
    const body = JSON.stringify({ ...order, token: 'tok-tekrar' });
    const a = await POST(req('yemeksepeti/order/POS_1', { method: 'POST', body, headers: auth() }));
    const b = await POST(req('yemeksepeti/order/POS_1', { method: 'POST', body, headers: auth() }));
    expect([a.status, b.status]).toEqual([200, 200]);
    expect(await b.json()).toEqual({ remoteResponse: { remoteOrderId: 'tok-tekrar' } });
    expect(lists.get(own('inbox', 'POS_1'))).toHaveLength(1);
  });

  it('sınama: entegratör bilgileri yoksa merkez, varsa /v2/login; yanlışsa yetki', async () => {
    const sina = async () => ((await (await kasa('yemeksepeti/mw/sina', {}, { sube: 'tuzla', restoran: 'ASILPOS-TUZLA-YENI01' })).json()) as { sonuc: string }).sonuc;
    expect(await sina()).toBe('merkez');
    Object.assign(process.env, MERKEZ);
    try {
      expect(await sina()).toBe('ok');
      process.env.YEMEKSEPETI_PASSWORD = 'yanlis';
      expect(await sina()).toBe('yetki');
      process.env.YEMEKSEPETI_PASSWORD = MW_PASS;
      // Başka şubenin kimliğiyle sınama: kayit
      expect(((await (await kasa('yemeksepeti/mw/sina', {}, { sube: 'marina', restoran: 'ASILPOS-TUZLA-YENI01' })).json()) as { sonuc: string }).sonuc).toBe('kayit');
    } finally {
      for (const k of Object.keys(MERKEZ)) delete process.env[k];
    }
  });

  it('durum bildirimi merkezden: belirteç bu restorana gelmiş, adres middleware alan adında olmalı; jeton bir kez alınır, 401de yenilenir', async () => {
    lists.clear();
    const { POST } = await api();
    expect((await POST(req('yemeksepeti/order/ASILPOS-TUZLA-YENI01', { method: 'POST', body: JSON.stringify({ ...order, token: 'tok-durum' }), headers: auth() }))).status).toBe(200);
    const durum = (over: Record<string, unknown> = {}, sube = 'tuzla') =>
      kasa('yemeksepeti/mw/durum', { remoteId: 'ASILPOS-TUZLA-YENI01', token: 'tok-durum', url: 'https://mw.test/v2/order/status/tok-durum', govde: { status: 'order_picked_up' }, ...over }, { sube });
    // Entegratör bilgileri yok: 503 merkez
    const yok = await durum();
    expect([yok.status, ((await yok.json()) as { code: string }).code]).toEqual([503, 'merkez']);
    Object.assign(process.env, MERKEZ);
    const logs: string[] = [];
    const spy = vi.spyOn(console, 'log').mockImplementation((...a: unknown[]) => void logs.push(a.join(' ')));
    try {
      // Sınamadan kalan jeton geçersiz olsun: ilk bildirim 401 alır, bir kez giriş yapılır
      mw.calls.length = 0;
      mw.tokens.clear();
      const ok = await durum();
      expect(ok.status).toBe(200);
      expect(await ok.json()).toEqual({ durum: 200, yanit: { message: 'Order status successfully changed.' } });
      expect(mw.calls).toEqual(['login', 'POST /v2/order/status/tok-durum']);
      expect(mw.bodies.at(-1)).toEqual({ status: 'order_picked_up' });
      // Jeton bellekte: ikinci bildirimde giriş yok; middleware jetonu tanımazsa bir kez yeniden giriş
      expect((await durum({ url: 'https://mw.test/v2/orders/tok-durum/preparation-completed', govde: {} })).status).toBe(200);
      expect(mw.calls.filter((c) => c === 'login')).toHaveLength(1);
      mw.tokens.clear();
      expect((await durum()).status).toBe(200);
      expect(mw.calls.filter((c) => c === 'login')).toHaveLength(2);
      // Middleware 409: kasaya durum kodu olarak gider
      mw.status.push(409);
      expect(await (await durum()).json()).toEqual({ durum: 409, yanit: { code: 'INVALID_REQUEST', message: 'zorla' } });
      // Güvenilmeyen adres, belirteci taşımayan adres, başka restoranın siparişi, başka şube
      expect((await durum({ url: 'https://kotu.example/v2/order/status/tok-durum' })).status).toBe(400);
      expect((await durum({ url: 'https://mw.test/v2/order/status/baska' })).status).toBe(400);
      expect((await durum({ token: 'tok-1' })).status).toBe(404);
      expect((await durum({}, 'marina')).status).toBe(403);
      expect((await durum({ govde: { status: 'order_teleported' } })).status).toBe(400);
      // Günlük maskeli: kullanıcı adı, parola, jeton, ham belirteç ve müşteri bilgisi yok
      const all = logs.join('\n');
      expect(all).toContain('[yemeksepeti]');
      for (const gizli of [MW_USER, MW_PASS, 'mwjeton', 'tok-durum', 'Latte', PLUGIN_SECRET]) expect(all).not.toContain(gizli);
    } finally {
      spy.mockRestore();
      for (const k of Object.keys(MERKEZ)) delete process.env[k];
    }
  });

  it('açık/kapalı: Delivery Hero bildirimi saklanır (eskisi yok sayılır); kasa zincir koduyla okur, yanıt süzülür', async () => {
    const { PUT, GET, POST } = await api();
    const put = (timestamp: string, closures: unknown[]) => PUT(req('yemeksepeti/remoteId/ASILPOS-TUZLA-YENI01/availability', { method: 'PUT', body: JSON.stringify({ timestamp, closures }), headers: auth() }));
    const past = new Date(Date.now() - 60_000).toISOString();
    expect((await put('2026-11-29T20:00:00Z', [{ reason: 'TOO_BUSY_KITCHEN', start: past, changeable: true }])).status).toBe(200);
    const key = [...store.keys()].find((k) => k.includes('ys:acik:'))!;
    expect(JSON.parse(store.get(key)!)).toMatchObject({ kapali: true, reasons: ['TOO_BUSY_KITCHEN'] });
    expect((await put('2026-11-29T19:00:00Z', [])).status).toBe(200);
    expect(JSON.parse(store.get(key)!)).toMatchObject({ kapali: true });
    expect((await put('2026-11-29T21:00:00Z', [])).status).toBe(200);
    expect(JSON.parse(store.get(key)!)).toMatchObject({ kapali: false });
    expect((await PUT(req('yemeksepeti/remoteId/BILINMEYEN/availability', { method: 'PUT', body: JSON.stringify({ timestamp: past }), headers: auth() }))).status).toBe(404);
    // Menü isteği ve katalog durumu: kayıt ve 202 / 200
    expect((await GET(req('yemeksepeti/menuimport/ASILPOS-TUZLA-YENI01&vendorCode=a83x&menuImportId=M1', { headers: auth() }))).status).toBe(202);
    expect((await POST(req('yemeksepeti/katalog/geri-cagri', { method: 'POST', body: JSON.stringify({ catalogImportId: 'C1', status: 'done', details: [{ posVendorId: 'ASILPOS-TUZLA-YENI01', status: 'done' }] }), headers: auth() }))).status).toBe(200);
    expect((await POST(req('yemeksepeti/katalog/geri-cagri', { method: 'POST', body: '{}' }))).status).toBe(401);
    // Kasanın okuması (zincir kodu ortamda)
    Object.assign(process.env, MERKEZ, { YEMEKSEPETI_CHAIN_CODE: 'zincir1' });
    try {
      const r = await kasa('yemeksepeti/mw/acik', { remoteId: 'ASILPOS-TUZLA-YENI01', islem: 'oku' }, { sube: 'tuzla' });
      expect(await r.json()).toEqual({ durum: 200, yanit: [{ availabilityState: 'OPEN', changeable: true, platformKey: 'YS_TR', platformRestaurantId: 'a83x' }] });
      expect(mw.calls.at(-1)).toBe('GET /v2/chains/zincir1/remoteVendors/ASILPOS-TUZLA-YENI01/availability');
    } finally {
      for (const k of [...Object.keys(MERKEZ), 'YEMEKSEPETI_CHAIN_CODE']) delete process.env[k];
    }
  });
});
