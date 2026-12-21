import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { signedHeaders } from '../server/lib/signature';
import { coz, DEGER_EN_UZUN, paketAnahtarKey, paketAnahtarlari, type PaketAnahtarDeps, sifrele, uzaktanDegerleri } from '../api/_paket-anahtar';
import type { PaketAnahtarYaniti } from '../shared/paket-anahtar';
import { upstashCommand } from './fake-upstash';

/**
 * PS1-tel (api/_paket-anahtar.ts): sahip paket servis anahtarlarını AsilPOS Uzaktan › Kasa'dan şube için girer; değer
 * Redis'te şifreli, kasanın bugünkü çekim ucu (`GET /api/uzaktan/anahtarlar`) onu Vercel'dekinin üstüne koyar. Değer
 * hiçbir yanıtta ve hata iletisinde dönmez; yalnız sahip görür ve yazar; ortak anahtar değişince önceki anahtarla çözülür
 */
const SECRET = 's'.repeat(40);
const YENI = 'n'.repeat(40);
const GIZLI = 'GIZLI-trendyol-api-anahtari-PS1tel-77';
const GIZLI_SIR = 'GIZLI-trendyol-sir-PS1tel-31';
const SAHIP = { eposta: 'sahip@ornek.test', rol: 'sahip' };

function bellek() {
  const store = new Map<string, string>();
  const redis = async (...cmd: (string | number)[]) => upstashCommand(store, cmd.map(String));
  return { store, redis };
}

function deps(redis: PaketAnahtarDeps['redis'], over: Partial<PaketAnahtarDeps> = {}): PaketAnahtarDeps {
  return { redis, oturum: async () => SAHIP, demo: false, secret: SECRET, onceki: [], vercelde: () => false, now: () => 1_765_000_000_000, ...over };
}

const istek = (method: 'GET' | 'POST', sorgu = '?sube=tuzla', govde?: unknown) =>
  new Request(`https://uzak.test/api/kontrol/paket-anahtarlari${sorgu}`, { method, body: govde === undefined ? undefined : typeof govde === 'string' ? govde : JSON.stringify(govde) });
const cagir = (d: PaketAnahtarDeps, method: 'GET' | 'POST', govde?: unknown, sorgu?: string) => {
  const req = istek(method, sorgu, govde);
  return paketAnahtarlari(req, new URL(req.url), d);
};

describe('şifreleme', () => {
  it('çözülür; başka şube, başka alan, başka anahtar ya da bozulmuş kayıt çözülmez', () => {
    const k = sifrele(GIZLI, 'TUZLA', 'TRENDYOL_API_KEY', SECRET);
    expect(k).not.toContain(GIZLI);
    expect(k.startsWith('v1.')).toBe(true);
    expect(coz(k, 'TUZLA', 'TRENDYOL_API_KEY', [SECRET])).toBe(GIZLI);
    expect(coz(k, 'MARINA', 'TRENDYOL_API_KEY', [SECRET])).toBeNull();
    expect(coz(k, 'TUZLA', 'TRENDYOL_API_SECRET', [SECRET])).toBeNull();
    expect(coz(k, 'TUZLA', 'TRENDYOL_API_KEY', ['x'.repeat(40)])).toBeNull();
    const p = k.split('.');
    // Şifreli metnin son baytının bir biti çevrilir: metinde karakter değiştirmek, bayt zaten o değerdeyse kaydı bozmazdı
    const ham = Buffer.from(p[2]!, 'base64url');
    const bozuk = [p[0], p[1], Buffer.from(ham.map((b, i) => (i === ham.length - 1 ? b ^ 1 : b))).toString('base64url'), p[3]].join('.');
    expect(bozuk).not.toBe(k);
    expect(coz(bozuk, 'TUZLA', 'TRENDYOL_API_KEY', [SECRET])).toBeNull();
    for (const kotu of ['', 'v2.a.b.c', 'v1.a.b', 42, null, `v1.${'a'.repeat(5000)}.b.c`]) expect(coz(kotu, 'TUZLA', 'TRENDYOL_API_KEY', [SECRET])).toBeNull();
    // Aynı değer iki kez farklı şifrelenir (rastgele başlangıç)
    expect(sifrele(GIZLI, 'TUZLA', 'TRENDYOL_API_KEY', SECRET)).not.toBe(k);
  });

  it('ortak anahtar değişince önceki anahtarla çözülür; kısa anahtar denenmez', () => {
    const k = sifrele(GIZLI, 'TUZLA', 'TRENDYOL_API_KEY', SECRET);
    expect(coz(k, 'TUZLA', 'TRENDYOL_API_KEY', [YENI, SECRET])).toBe(GIZLI);
    expect(coz(k, 'TUZLA', 'TRENDYOL_API_KEY', [YENI])).toBeNull();
    expect(coz(sifrele(GIZLI, 'TUZLA', 'TRENDYOL_API_KEY', 'kisa'), 'TUZLA', 'TRENDYOL_API_KEY', ['kisa'])).toBeNull();
  });
});

describe('uç: yalnız sahip, değer dönmez', () => {
  it('örnek görünüm, kurulmamış, oturumsuz, parolasız görünüm, yönetici ve izleyici reddedilir', async () => {
    const { redis, store } = bellek();
    expect((await cagir(deps(redis, { demo: true }), 'GET')).status).toBe(403);
    expect((await cagir(deps(redis, { secret: 'kisa' }), 'GET')).status).toBe(503);
    expect((await cagir(deps(redis, { oturum: async () => null }), 'GET')).status).toBe(401);
    expect((await cagir(deps(redis, { oturum: async () => null, gorunum: async () => true }), 'GET')).status).toBe(403);
    for (const rol of ['yonetici', 'izleyici']) {
      const d = deps(redis, { oturum: async () => ({ eposta: `${rol}@ornek.test`, rol }) });
      const g = await cagir(d, 'GET');
      expect(g.status, rol).toBe(403);
      expect(((await g.json()) as { code: string }).code).toBe('not_allowed');
      expect((await cagir(d, 'POST', { sube: 'tuzla', degerler: { TRENDYOL_API_KEY: GIZLI } })).status, rol).toBe(403);
    }
    expect(store.size).toBe(0);
    const put = await paketAnahtarlari(new Request('https://uzak.test/api/kontrol/paket-anahtarlari', { method: 'PUT' }), new URL('https://uzak.test/'), deps(redis));
    expect(put.status).toBe(405);
  });

  it('sahip girer: Redis’te şifreli, yanıtta yalnız tanımlı mı, anı ve kimin girdiği; Vercel’deki de söylenir', async () => {
    const { redis, store } = bellek();
    const d = deps(redis, { vercelde: (key, sube) => sube === 'TUZLA' && key === 'TRENDYOL_SUPPLIER_ID' });
    const ilk = (await (await cagir(d, 'GET')).json()) as PaketAnahtarYaniti;
    expect(ilk.sube).toBe('TUZLA');
    expect(ilk.gruplar.map((g) => g.id)).toEqual(['trendyol', 'yemeksepeti', 'getir']);
    const alan = (y: PaketAnahtarYaniti, key: string) => y.gruplar.flatMap((g) => g.alanlar).find((a) => a.key === key)!;
    expect(alan(ilk, 'TRENDYOL_SUPPLIER_ID')).toMatchObject({ vercel: true, uzaktan: null, gizli: false });
    expect(alan(ilk, 'TRENDYOL_API_KEY')).toMatchObject({ vercel: false, uzaktan: null, gizli: true });

    const res = await cagir(d, 'POST', { sube: 'Tuzla', degerler: { TRENDYOL_API_KEY: `  ${GIZLI}  `, TRENDYOL_API_SECRET: GIZLI_SIR } });
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const metin = await res.text();
    expect(metin).not.toContain(GIZLI);
    expect(metin).not.toContain(GIZLI_SIR);
    const y = JSON.parse(metin) as PaketAnahtarYaniti;
    expect(y.degisen).toEqual(['TRENDYOL_API_KEY', 'TRENDYOL_API_SECRET']);
    expect(alan(y, 'TRENDYOL_API_KEY').uzaktan).toEqual({ at: 1_765_000_000_000, kim: 'sahip@ornek.test', cozulemedi: false });
    // Redis'te düz değer yok; kayıt şubenin anahtarında
    const ham = store.get(paketAnahtarKey('TUZLA')) ?? '';
    expect(ham).not.toBe('');
    expect(ham).not.toContain(GIZLI);
    expect(ham).not.toContain(GIZLI_SIR);
    expect([...store.keys()]).toEqual([paketAnahtarKey('TUZLA')]);
    // Kasanın çekimi için çözülür (kırpılmış), Marina'ya gitmez
    expect(await uzaktanDegerleri(redis, 'TUZLA', [SECRET])).toEqual({ TRENDYOL_API_KEY: GIZLI, TRENDYOL_API_SECRET: GIZLI_SIR });
    expect(await uzaktanDegerleri(redis, 'MARINA', [SECRET])).toEqual({});

    // Kaldır (null): Uzaktan'daki kayıt silinir, öteki kalır
    const sil = (await (await cagir(d, 'POST', { sube: 'tuzla', degerler: { TRENDYOL_API_KEY: null } })).json()) as PaketAnahtarYaniti;
    expect(alan(sil, 'TRENDYOL_API_KEY').uzaktan).toBeNull();
    expect(alan(sil, 'TRENDYOL_API_SECRET').uzaktan).not.toBeNull();
    expect(await uzaktanDegerleri(redis, 'TUZLA', [SECRET])).toEqual({ TRENDYOL_API_SECRET: GIZLI_SIR });
  });

  it('kötü gövde reddedilir, hata iletisinde değer geçmez, hiçbir şey yazılmaz', async () => {
    const { redis, store } = bellek();
    const d = deps(redis);
    const kotu: unknown[] = [
      'json değil',
      {},
      { sube: 'tuzla' },
      { sube: 'tuzla', degerler: {} },
      { sube: 'tuzla', degerler: [] },
      { sube: '---', degerler: { TRENDYOL_API_KEY: GIZLI } },
      { sube: 'tuzla', degerler: { ASILPOS_CLOUD_SECRET: GIZLI } },
      { sube: 'tuzla', degerler: { TRENDYOL_API_KEY: 42 } },
      { sube: 'tuzla', degerler: { TRENDYOL_API_KEY: '   ' } },
      { sube: 'tuzla', degerler: { TRENDYOL_API_KEY: GIZLI + 'x'.repeat(DEGER_EN_UZUN) } },
      { sube: 'tuzla', degerler: { TRENDYOL_API_KEY: GIZLI, TRENDYOL_API_SECRET: '' } },
    ];
    for (const g of kotu) {
      const res = await cagir(d, 'POST', g);
      expect(res.status, JSON.stringify(g).slice(0, 60)).toBe(400);
      expect(await res.text()).not.toContain(GIZLI);
    }
    expect((await cagir(d, 'POST', 'x'.repeat(9000))).status).toBe(413);
    expect((await cagir(d, 'GET', undefined, '?sube=')).status).toBe(400);
    expect(store.size).toBe(0);
  });

  it('ortak anahtar değişti ve önceki tanımlı değil: kasaya gitmez ve ekranda “çözülemedi” yazar; önceki tanımlanınca çözülür', async () => {
    const { redis } = bellek();
    await cagir(deps(redis), 'POST', { sube: 'tuzla', degerler: { TRENDYOL_API_KEY: GIZLI } });
    expect(await uzaktanDegerleri(redis, 'TUZLA', [YENI])).toEqual({});
    const y = (await (await cagir(deps(redis, { secret: YENI }), 'GET')).json()) as PaketAnahtarYaniti;
    expect(y.gruplar[0]!.alanlar.find((a) => a.key === 'TRENDYOL_API_KEY')!.uzaktan?.cozulemedi).toBe(true);
    const o = (await (await cagir(deps(redis, { secret: YENI, onceki: [SECRET] }), 'GET')).json()) as PaketAnahtarYaniti;
    expect(o.gruplar[0]!.alanlar.find((a) => a.key === 'TRENDYOL_API_KEY')!.uzaktan?.cozulemedi).toBe(false);
  });

  it('ortak anahtar değişimi: önceki değerle çözülen kayıt okununca yeni anahtarla yazılır; önceki silinince kafenin platformu kapanmaz', async () => {
    const { redis, store } = bellek();
    const kayit = () => JSON.parse(store.get(paketAnahtarKey('TUZLA'))!) as Record<string, string>;
    await cagir(deps(redis), 'POST', { sube: 'tuzla', degerler: { TRENDYOL_API_KEY: GIZLI, TRENDYOL_API_SECRET: 'baska-gizli-99' } });
    const once = kayit();
    // Kasanın çekimi (10 dakikada bir) yeterli: sahip hiçbir şey yapmaz
    const hepsi = { TRENDYOL_API_KEY: GIZLI, TRENDYOL_API_SECRET: 'baska-gizli-99' };
    expect(await uzaktanDegerleri(redis, 'TUZLA', [YENI, SECRET])).toEqual(hepsi);
    expect(kayit().TRENDYOL_API_KEY).not.toBe(once.TRENDYOL_API_KEY);
    expect(kayit()['m:TRENDYOL_API_KEY']).toBe(once['m:TRENDYOL_API_KEY']);
    expect(store.get(paketAnahtarKey('TUZLA'))).not.toContain(GIZLI);
    // _ONCEKI silindi
    expect(await uzaktanDegerleri(redis, 'TUZLA', [YENI])).toEqual(hepsi);
    // Yeni anahtarla yazılmış kayıt yeniden yazılmaz: okuma tek komut
    const komut: string[] = [];
    const say = (...c: (string | number)[]) => (komut.push(String(c[0])), redis(...c));
    expect(await uzaktanDegerleri(say, 'TUZLA', [YENI, SECRET])).toEqual(hepsi);
    expect(komut).toEqual(['HGETALL']);
  });

  it('yeniden yazma, sahibin aynı anda girdiği yeni değeri ezmez; yazılamazsa çekim yine değeri verir', async () => {
    const { redis } = bellek();
    await cagir(deps(redis), 'POST', { sube: 'tuzla', degerler: { TRENDYOL_API_KEY: GIZLI } });
    // HGETALL ile yeniden okuma arasında sahip yeni değer girdi
    const yarisan = async (...c: (string | number)[]) => {
      if (c[0] === 'HGET') await cagir(deps(redis, { secret: YENI }), 'POST', { sube: 'tuzla', degerler: { TRENDYOL_API_KEY: 'sahibin-yenisi-77' } });
      return redis(...c);
    };
    expect(await uzaktanDegerleri(yarisan, 'TUZLA', [YENI, SECRET])).toEqual({ TRENDYOL_API_KEY: GIZLI });
    expect(await uzaktanDegerleri(redis, 'TUZLA', [YENI])).toEqual({ TRENDYOL_API_KEY: 'sahibin-yenisi-77' });
    const { redis: r2 } = bellek();
    await cagir(deps(r2), 'POST', { sube: 'tuzla', degerler: { TRENDYOL_API_KEY: GIZLI } });
    const yazilamaz = async (...c: (string | number)[]) => (c[0] === 'HSET' ? Promise.reject(new Error('redis yok')) : r2(...c));
    expect(await uzaktanDegerleri(yazilamaz, 'TUZLA', [YENI, SECRET])).toEqual({ TRENDYOL_API_KEY: GIZLI });
  });

  it('Redis’e ulaşılamazsa kasanın çekimi boş döner (Vercel’dekilerle sürer)', async () => {
    expect(await uzaktanDegerleri(async () => Promise.reject(new Error('redis yok')), 'TUZLA', [SECRET])).toEqual({});
  });
});

describe('api/uzaktan: yönlendirme ve kasanın çekimi', () => {
  const ORIGIN = 'https://asilpos-uzak.test';
  const store = new Map<string, string>();
  const ENV = ['ASILPOS_CLOUD_SECRET', 'KV_REST_API_URL', 'KV_REST_API_TOKEN', 'ASILPOS_UZAKTAN_DEMO', 'TRENDYOL_TUZLA_API_KEY', 'TRENDYOL_TUZLA_SUPPLIER_ID'];
  const saved: Record<string, string | undefined> = {};
  beforeAll(() => {
    for (const k of ENV) saved[k] = process.env[k];
    Object.assign(process.env, { ASILPOS_CLOUD_SECRET: SECRET, KV_REST_API_URL: 'https://redis.test', KV_REST_API_TOKEN: 't', ASILPOS_UZAKTAN_DEMO: '0', TRENDYOL_TUZLA_API_KEY: 'vercel-eski-deger', TRENDYOL_TUZLA_SUPPLIER_ID: '999001' });
    vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
      if (String(input) === 'https://redis.test') return new Response(JSON.stringify({ result: upstashCommand(store, JSON.parse(String(init!.body)) as string[]) }));
      return new Response('yok', { status: 404 });
    });
  });
  afterAll(() => {
    vi.unstubAllGlobals();
    for (const k of ENV) saved[k] === undefined ? delete process.env[k] : (process.env[k] = saved[k]);
  });

  it('oturumsuz istek uca ulaşır ve 401 alır (Uzaktan yönetimin öteki uçları gibi; 404 değil)', async () => {
    const { GET, POST } = await import('../api/uzaktan');
    expect((await GET(new Request(`${ORIGIN}/api/uzaktan?yol=kontrol/paket-anahtarlari&sube=tuzla`))).status).toBe(401);
    const post = await POST(new Request(`${ORIGIN}/api/uzaktan?yol=kontrol/paket-anahtarlari`, { method: 'POST', body: JSON.stringify({ sube: 'tuzla', degerler: { TRENDYOL_API_KEY: GIZLI } }) }));
    expect(post.status).toBe(401);
    expect([...store.keys()].some((k) => k.includes('pk:'))).toBe(false);
  });

  it('kasanın çekimi: Uzaktan’dan girilen değer Vercel’dekinin üstüne, Vercel’de olup Uzaktan’da olmayan kalır', async () => {
    const { redis } = { redis: async (...cmd: (string | number)[]) => upstashCommand(store, cmd.map(String)) };
    await paketAnahtarlari(istek('POST', '', { sube: 'tuzla', degerler: { TRENDYOL_API_KEY: GIZLI } }), new URL(`${ORIGIN}/`), deps(redis));
    const { GET } = await import('../api/uzaktan');
    const url = new URL(`${ORIGIN}/api/uzaktan/anahtarlar?sube=tuzla`);
    const res = await GET(new Request(url, { headers: signedHeaders(SECRET, 'GET', url, '') }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ anahtarlar: { TRENDYOL_API_KEY: GIZLI, TRENDYOL_SUPPLIER_ID: '999001' } });
    // Marina'nın isteği Tuzla'nın değerini almaz
    const m = new URL(`${ORIGIN}/api/uzaktan/anahtarlar?sube=marina`);
    expect(await (await GET(new Request(m, { headers: signedHeaders(SECRET, 'GET', m, '') }))).json()).toEqual({ anahtarlar: {} });
  });
});
