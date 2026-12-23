import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { signedHeaders } from '../server/lib/signature';
import { type UpstashCall, upstashCommand } from './fake-upstash';
import { MAGAZA_PROFILI } from '../scripts/olcum/katalog';
import { type Harness, startApp } from './harness';
import { REDIS_ONEKI } from '@shared/eski-adlar';
import { KASA_GUNLUK_GORUSME, KASA_OTURUM_BULUT_YOLU } from '@shared/kasa-asistan';

/**
 * Kasa içi asistanın oturumu uçtan uca (docs/ASISTAN-SES.md "Kasa içi asistan"): kasa sunucusu (server/routes/asistan.ts)
 * AsilPOS Uzaktan'ın gerçek işleyicisine (api/uzaktan.ts → api/_asistan.ts) kafe anahtarıyla imzalı ister, bulut
 * ElevenLabs'ten (sahte) Uzaktan'ın ajanının (ayrı ajan yok) imzalı adresini alır. Sözler: ayar kapalıyken buluta istek
 * gitmez; buluta yalnız rol ve şube etiketi gider (sınır şube başına, ortak anahtarla imzalayan şubeler ayrı); ElevenLabs anahtarı kasaya dönmez; anahtar ya da ajan kimliği yoksa uç kapalı; Uzaktan'ın
 * sunucu araçlarının başlığındaki değişken belirteç taşımaz; kasa görüşmesi Uzaktan'ın görüşme geçmişine yazılmaz; imzasız
 * istek, günlük ve dakikalık sınır, ElevenLabs hatası kasada anlaşılır metinle döner.
 */
const CLOUD = 'https://kasa-asistan.test';
const SHARED = 'k'.repeat(40);
const ANAHTAR = 'xi-sahte-elevenlabs-anahtari-1234567890';
const POS_AJAN = 'agent_pos_test_456';
const IMZALI = `wss://api.elevenlabs.io/v1/convai/conversation?agent_id=${POS_AJAN}&conversation_signature=imza`;

const store = new Map<string, string>();
const redisLog: UpstashCall[] = [];
/** Vercel'deki ortam (kasanın süreç ortamından ayrı, uç çağrılırken yerine konur) */
let vercel: Record<string, string> = {};
const BASE_ENV = { ASILPOS_CLOUD_SECRET: SHARED, KV_REST_API_URL: 'https://redis.test', KV_REST_API_TOKEN: 't', ASILPOS_UZAKTAN_DEMO: '0' };
// Kasa için yalnız anahtar ve Uzaktan'ın ajanı yeter (Uzaktan'ın öbür değişkenleri olmasa da)
const HAZIR = { ELEVENLABS_API_KEY: ANAHTAR, ELEVENLABS_POS_AGENT_ID: POS_AJAN };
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
/** Kasadan buluta giden istekler (gövde) ve ElevenLabs'e gidenler (adres) */
const buluta: { path: string; body: string; status: number }[] = [];
const elevenlabs: string[] = [];
let elevenlabsYaniti: () => Response = () => Response.json({ signed_url: IMZALI });

beforeAll(async () => {
  h = await startApp();
  const { env } = await import('../server/env');
  Object.assign(env, { cloudUrl: CLOUD, cloudSecret: SHARED, cloudSubeSecret: '' });
  api = await import('../api/uzaktan');
  const realFetch = globalThis.fetch;
  vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
    const u = String(input instanceof Request ? input.url : input);
    if (u === 'https://redis.test') return new Response(JSON.stringify({ result: upstashCommand(store, JSON.parse(String(init!.body)) as string[], redisLog) }));
    if (u.startsWith('https://api.elevenlabs.io/')) {
      elevenlabs.push(u);
      // Anahtar yalnız başlıkta
      expect(u).not.toContain(ANAHTAR);
      expect(new Headers(init?.headers).get('xi-api-key')).toBe(ANAHTAR);
      return elevenlabsYaniti();
    }
    if (new URL(u).origin === CLOUD) {
      const req = new Request(u, init);
      const body = await req.clone().text();
      const res = await asVercel(() => (req.method === 'GET' ? api.GET(req) : api.POST(req)));
      buluta.push({ path: new URL(u).pathname, body, status: res.status });
      return res;
    }
    return realFetch(input, init);
  });
});
afterAll(() => {
  vi.unstubAllGlobals();
  h.cleanup();
});
beforeEach(async () => {
  vercel = { ...HAZIR };
  buluta.length = 0;
  elevenlabs.length = 0;
  redisLog.length = 0;
  store.clear();
  elevenlabsYaniti = () => Response.json({ signed_url: IMZALI });
  await h.ok('patron', 'PUT', '/admin/settings', { asistan: true });
});

const oturum = (who = 'kasa') => h.call<Record<string, any>>(who, 'POST', '/asistan/oturum', {});
const kasaRedis = () => redisLog.filter((c) => c.key.startsWith(`${REDIS_ONEKI}asistan:kasa`));

describe('kasa → AsilPOS Uzaktan → ElevenLabs', () => {
  it('ayar açıkken kasaya Uzaktan’ın ajanının imzalı adresi döner; buluta yalnız rol ve şube gider, anahtar dönmez', async () => {
    const r = await oturum();
    expect(r.status).toBe(200);
    // secret__oturum: ortak ajanın sunucu araçlarının başlığı ister; değeri belirteç değil (o araçlar kasada 403)
    expect(r.json).toEqual({
      signedUrl: IMZALI,
      bitis: expect.any(String),
      dinamikDegiskenler: { isletme: expect.any(String), kullanici_rolu: 'Kasiyer / Barista', secret__oturum: 'kasa', kaynak: 'kasa' },
    });
    expect(Date.parse(r.json.bitis)).toBeGreaterThan(Date.now());
    // Harness kasasının şubesi 'marina': etiketi gövdede (ortak anahtarla imzalı, başlık yok)
    expect(buluta).toEqual([{ path: `/api/${KASA_OTURUM_BULUT_YOLU}`, body: JSON.stringify({ rol: 'kasiyer', sube: 'MARINA' }), status: 200 }]);
    expect(elevenlabs).toHaveLength(1);
    expect(new URL(elevenlabs[0]!).searchParams.get('agent_id')).toBe(POS_AJAN);
    expect(JSON.stringify(r.json)).not.toContain(ANAHTAR);
    // Günlük sayaç şubenin etiketiyle
    expect([...store.keys()].some((k) => k.startsWith(`${REDIS_ONEKI}asistan:kasa-gun:`) && k.endsWith(':MARINA'))).toBe(true);
    const mudur = await oturum('mudur');
    expect(mudur.json.dinamikDegiskenler.kullanici_rolu).toBe('Müdür');
  });

  it('işletme adı Vercel’deki ASISTAN_ISLETME_ADI’ndan, kısaltılmış', async () => {
    vercel = { ...HAZIR, ASISTAN_ISLETME_ADI: `  Deneme Kahve ${'x'.repeat(100)}` };
    const r = await oturum();
    expect(r.json.dinamikDegiskenler.isletme).toMatch(/^Deneme Kahve x+$/);
    expect(r.json.dinamikDegiskenler.isletme.length).toBeLessThanOrEqual(60);
  });

  it('mağazada kasanın bildiği ad geçer (şubenin adı ya da yazılan); bulutun ortak adı mağazaya söylenmez', async () => {
    const { setSyncState } = await import('../server/lib/settings');
    vercel = { ...HAZIR, ASISTAN_ISLETME_ADI: 'Deneme Kahve' };
    const ad = async () => (await oturum()).json.dinamikDegiskenler.isletme;
    const profil = (p: unknown) => setSyncState('panel.profil', { uygulanan: p, bekleyen: null, at: Date.now() });
    try {
      profil(MAGAZA_PROFILI);
      expect(await ad()).toBe('işletmeniz');
      setSyncState('kurulum.sube', { ok: true, sube: { id: 'marina', ad: 'Ornek Magaza' }, at: Date.now(), hata: null });
      expect(await ad()).toBe('Ornek Magaza');
      await h.ok('patron', 'PUT', '/admin/settings', { businessName: 'Kendi Adi' });
      expect(await ad()).toBe('Kendi Adi');
    } finally {
      profil(null);
    }
    // Kafede sıra bugünkü: önce bulutun adı
    expect(await ad()).toBe('Deneme Kahve');
  });

  it('ayar kapalıysa 409 ve buluta hiç istek gitmez (varsayılan kapalı)', async () => {
    await h.ok('patron', 'PUT', '/admin/settings', { asistan: false });
    const r = await oturum();
    expect(r.status).toBe(409);
    expect(r.json.code).toBe('asistan_kapali');
    expect(buluta).toEqual([]);
    expect((await h.call('', 'POST', '/asistan/oturum', {})).status).toBe(401);
  });

  it('bulutta ElevenLabs anahtarı ya da Uzaktan’ın ajanı yoksa: kasada "kurulmadı"; Redis’e ve ElevenLabs’e gidilmez', async () => {
    for (const v of [{ ELEVENLABS_API_KEY: ANAHTAR }, { ELEVENLABS_POS_AGENT_ID: POS_AJAN }, { ...HAZIR, ELEVENLABS_POS_AGENT_ID: 'kisa' }, { ...HAZIR, ELEVENLABS_API_KEY: 'kisa' }] as Record<string, string>[]) {
      vercel = v;
      const r = await oturum();
      expect(r.status).toBe(409);
      expect(r.json.code).toBe('asistan_kurulmadi');
    }
    expect(elevenlabs).toEqual([]);
    expect(kasaRedis()).toEqual([]);
  });

  it('imzasız ya da yanlış anahtarla imzalı istek bulutta reddedilir; bilinmeyen rol 400', async () => {
    const url = new URL(`${CLOUD}/api/${KASA_OTURUM_BULUT_YOLU}`);
    const gonder = async (key: string | null, govde: string) => {
      const req = new Request(url, { method: 'POST', headers: { 'content-type': 'application/json', ...(key ? signedHeaders(key, 'POST', url, govde) : {}) }, body: govde });
      const res = await asVercel(() => api.POST(req));
      return { status: res.status, json: (await res.json()) as Record<string, unknown> };
    };
    expect((await gonder(null, '{"rol":"patron"}')).status).toBe(401);
    expect((await gonder('y'.repeat(40), '{"rol":"patron"}')).status).toBe(401);
    expect((await gonder(SHARED, '{"rol":"tanri"}')).status).toBe(400);
    expect((await gonder(SHARED, 'x'.repeat(2000))).status).toBe(400);
    // Şube etiketi yalnız kasanın ürettiği biçimde (büyük ASCII harf ve rakam, en çok 32); başkası Redis anahtarına girmez
    for (const sube of ['marina', 'MAR:INA', 'A'.repeat(33), '', 7, null]) expect((await gonder(SHARED, JSON.stringify({ rol: 'patron', sube }))).status, String(sube)).toBe(400);
    expect(elevenlabs).toEqual([]);
    const ok = await gonder(SHARED, '{"rol":"patron"}');
    expect(ok.status).toBe(200);
    expect(ok.json.signedUrl).toBe(IMZALI);
  });

  it('ElevenLabs düşerse kasada genel metin, günlük hak yanmaz; adres ElevenLabs’in değilse kasa açmaz', async () => {
    elevenlabsYaniti = () => new Response(JSON.stringify({ detail: ANAHTAR }), { status: 500 });
    const r = await oturum();
    expect(r.status).toBe(502);
    expect(r.json.code).toBe('asistan_bulut');
    expect(JSON.stringify(r.json)).not.toContain(ANAHTAR);
    expect([...store.keys()].some((k) => k.includes('asistan:kasa-gun:'))).toBe(false);
    elevenlabsYaniti = () => Response.json({ signed_url: 'wss://kotu.example/ws' });
    expect((await oturum()).status).toBe(502);
  });

  it('günlük sınır dolunca kasada bulutun Türkçe nedeni; dakikalık sınır şube başına', async () => {
    expect((await oturum()).status).toBe(200);
    const gun = [...store.keys()].find((k) => k.includes('asistan:kasa-gun:'))!;
    store.set(gun, String(KASA_GUNLUK_GORUSME));
    const dolu = await oturum();
    expect(dolu.status).toBe(429);
    expect(dolu.json).toMatchObject({ code: 'asistan_sinir', error: expect.stringContaining(`sınırı doldu (${KASA_GUNLUK_GORUSME})`) });
    store.delete(gun);
    const sonuclar: number[] = [];
    for (let i = 0; i < 12; i++) sonuclar.push((await oturum()).status);
    expect(sonuclar.filter((s) => s === 429).length).toBeGreaterThan(0);
    expect(sonuclar.indexOf(429)).toBeLessThanOrEqual(10);
  });

  it('ortak anahtarla imzalayan şubelerin sınırı ayrı (gövdedeki şube); şubesiz kasa `kafe` kovasında', async () => {
    const { updateSettings } = await import('../server/lib/settings');
    try {
      expect((await oturum()).status).toBe(200);
      const marina = [...store.keys()].find((k) => k.includes('asistan:kasa-gun:') && k.endsWith(':MARINA'))!;
      store.set(marina, String(KASA_GUNLUK_GORUSME));
      expect((await oturum()).status).toBe(429);
      // Aynı ortak anahtarla imzalayan öbür şubenin kasası Marina'nın sınırından etkilenmez
      updateSettings({ branchId: 'tuzla' });
      const tuzla = await oturum();
      expect(tuzla.status).toBe(200);
      expect(buluta.at(-1)!.body).toBe(JSON.stringify({ rol: 'kasiyer', sube: 'TUZLA' }));
      expect([...store.keys()].some((k) => k.includes('asistan:kasa-gun:') && k.endsWith(':TUZLA'))).toBe(true);
      // Şubesiz kasa gövdede şube göndermez, `kafe` kovasında sayılır
      updateSettings({ branchId: null });
      expect((await oturum()).status).toBe(200);
      expect(buluta.at(-1)!.body).toBe(JSON.stringify({ rol: 'kasiyer' }));
      expect([...store.keys()].some((k) => k.includes('asistan:kasa-gun:') && k.endsWith(':kafe'))).toBe(true);
    } finally {
      updateSettings({ branchId: 'marina' });
    }
  });

  it('Uzaktan bağlı değilse 409 ve istek gitmez', async () => {
    const { env } = await import('../server/env');
    const eski = env.cloudUrl;
    env.cloudUrl = '';
    try {
      const r = await oturum();
      expect(r.status).toBe(409);
      expect(r.json.code).toBe('asistan_uzaktan');
      expect(buluta).toEqual([]);
    } finally {
      env.cloudUrl = eski;
    }
  });
});
