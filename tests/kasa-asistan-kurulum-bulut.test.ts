import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { KasaAjanKaydi } from '../api/_asistan-kurulum';
import { TELEFON_AJANI } from '../api/_asistan-kurulum';
import { KASA_ARACLARI } from '../shared/kasa-asistan';
import { sahteElevenLabs } from './fake-elevenlabs';
import { type UpstashCall, upstashCommand } from './fake-upstash';
import { REDIS_ONEKI, VERCEL_ALANI } from '@shared/eski-adlar';

/**
 * Kasa asistanının kurulum uçları AsilPOS Uzaktan'ın gerçek işleyicisiyle (api/uzaktan.ts → api/_asistan.ts; ElevenLabs
 * sahte, tests/fake-elevenlabs.ts): yalnız sahip ve aynı köken; önizleme hiçbir şey yazmaz; kurulum yalnız önizlenen planı
 * yazar; anahtar yoksa, örnek görünümde ve Vercel önizleme dağıtımında kapalı; aynı anda iki kurulum yok; yarıda kalan
 * kurulum ikinci ajan açmaz; anahtar ve ajan kimliği hiçbir yanıtta yok.
 */
const ORIGIN = `https://${VERCEL_ALANI}`;
const OWNER = 'sahip@ornek.test';
const INVITE = 'ASIS-7K3P-Q92X';
const ANAHTAR = 'sk_' + 'a'.repeat(40);
const KAYIT = `${REDIS_ONEKI}asistan:kasa-ajan`;
const KILIT = `${REDIS_ONEKI}asistan:kasa-kurulum-kilit`;
const TABAN: Record<string, string> = { ASILPOS_CLOUD_SECRET: 'b'.repeat(40), ASILPOS_UYE_EPOSTA: OWNER, ASILPOS_UYE_DAVET: INVITE, KV_REST_API_URL: 'https://redis.test', KV_REST_API_TOKEN: 't', ASILPOS_UZAKTAN_DEMO: '0' };
const store = new Map<string, string>();
const log: UpstashCall[] = [];
const saved = process.env;
let el: ReturnType<typeof sahteElevenLabs>;
let redisBoz: ((cmd: string[]) => boolean) | null = null;
const ortam = (ek: Record<string, string> = {}) => {
  process.env = { ...TABAN, ELEVENLABS_API_KEY: ANAHTAR, ...ek } as NodeJS.ProcessEnv;
};

beforeAll(() => {
  vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url === 'https://redis.test') {
      const cmd = JSON.parse(String(init!.body)) as string[];
      if (redisBoz?.(cmd)) return new Response('{}', { status: 500 });
      return new Response(JSON.stringify({ result: upstashCommand(store, cmd, log) }));
    }
    if (url.startsWith('https://api.elevenlabs.io/')) return el.fetch(input, init);
    return new Response('yok', { status: 404 });
  });
});
afterAll(() => {
  vi.unstubAllGlobals();
  process.env = saved;
});

async function call<T = any>(method: 'GET' | 'POST', path: string, opts: { body?: unknown; token?: string; origin?: string | null } = {}): Promise<{ status: number; body: T; text: string }> {
  const { GET, POST } = await import('../api/uzaktan');
  const headers: Record<string, string> = { 'x-forwarded-for': '10.0.0.1' };
  if (opts.token) headers.authorization = `Bearer ${opts.token}`;
  if (method === 'POST' && opts.origin !== null) headers.origin = opts.origin ?? ORIGIN;
  const res = await (method === 'GET' ? GET : POST)(new Request(`${ORIGIN}/api/uzaktan?yol=${path}`, { method, headers, body: method === 'POST' ? JSON.stringify(opts.body ?? {}) : undefined }));
  const text = await res.text();
  // Anahtar ve ajan kimliği hiçbir yanıtta yok
  expect(text).not.toContain(ANAHTAR);
  expect(text).not.toMatch(/agent_[a-z]/);
  return { status: res.status, body: (text ? JSON.parse(text) : null) as T, text };
}

let sahip = '';
let yonetici = '';
beforeEach(async () => {
  store.clear();
  redisBoz = null;
  el = sahteElevenLabs(ANAHTAR);
  ortam();
  sahip = (await call<{ token: string }>('POST', 'uzaktan/uye', { body: { eposta: OWNER, parola: 'sahip-parola-2026', davet: INVITE } })).body.token;
  const davet = await call<{ kod: string }>('POST', 'kontrol/uye', { token: sahip, body: { eposta: 'yonetici@ornek.test', rol: 'yonetici', subeler: null } });
  yonetici = (await call<{ token: string }>('POST', 'uzaktan/uye', { body: { eposta: 'yonetici@ornek.test', parola: 'yonetici-parola-2026', davet: davet.body.kod } })).body.token;
  log.length = 0;
});

const YOL = 'asistan-ses/kasa-kurulum';
const durum = () => call('GET', YOL, { token: sahip });
const onizle = () => call('POST', `${YOL}/onizle`, { token: sahip });
const kur = (onay: unknown, token = sahip) => call('POST', YOL, { token, body: { onay } });
const kayit = () => JSON.parse(store.get(KAYIT)!) as KasaAjanKaydi;

describe('kasa asistanının kurulum uçları', () => {
  it('önizle, onayla, kur: önizleme yazmaz; kurulum sonrası durum etkin ve güncel; ikinci basış ajan açmaz', async () => {
    expect((await durum()).body).toEqual({ demo: false, anahtar: true, onizlemeDagitimi: false, etkin: false, guncel: false, ses: false, yarim: false, at: null });
    const o = await onizle();
    expect(o.status).toBe(200);
    expect(o.body).toMatchObject({ ajan: 'yeni', yeniAraclar: KASA_ARACLARI.length, izin: 'var', degisiklikVar: true });
    expect(el.yazmalar()).toEqual([]);
    expect(store.has(KAYIT)).toBe(false);

    const k = await kur(o.body.onay);
    expect(k.status).toBe(200);
    expect(k.body).toMatchObject({ etkin: true, guncel: true, ses: true, yarim: false, tutmayan: [], at: expect.any(Number) });
    expect(kayit()).toMatchObject({ etkin: true, kim: OWNER });
    expect((await durum()).body).toMatchObject({ etkin: true, guncel: true });
    expect(store.has(KILIT)).toBe(false);

    const iki = await onizle();
    expect(iki.body).toMatchObject({ ajan: 'var', degisiklikVar: false, ayarlar: [] });
    expect((await kur(iki.body.onay)).status).toBe(200);
    expect(el.ajanlar.size).toBe(1);

    // Yeni sürüm başka ayar getirince kart "Güncelle" der
    store.set(KAYIT, JSON.stringify({ ...kayit(), surum: 'eski' }));
    expect((await durum()).body).toMatchObject({ etkin: true, guncel: false });
    // Ajanda fark olmasa da onaylanabilir: kart "Güncelle"de takılı kalmaz
    const uc = await onizle();
    expect(uc.body).toMatchObject({ ajan: 'var', degisiklikVar: true, ayarlar: [] });
    expect((await kur(uc.body.onay)).body).toMatchObject({ etkin: true, guncel: true });
  });

  it('yalnız sahip, üye girişiyle ve aynı kökenden; başkası ElevenLabs’e hiç gidemez', async () => {
    for (const [m, yol] of [['GET', YOL], ['POST', `${YOL}/onizle`], ['POST', YOL]] as const) {
      expect((await call(m, yol, { token: yonetici })).status, yol).toBe(403);
      expect((await call(m, yol)).status, yol).toBe(401);
      if (m === 'POST') for (const origin of [null, 'https://kotu.example']) expect((await call(m, yol, { token: sahip, origin })).status, yol).toBe(403);
    }
    expect(el.istekler).toEqual([]);
  });

  it('önizlemesiz ya da eski önizlemeyle kurulmaz: hiçbir şey yazılmaz', async () => {
    for (const onay of [undefined, '', 'x', 7]) expect((await kur(onay)).status).toBe(400);
    expect(el.istekler).toEqual([]);
    const o = await onizle();
    // Önizlemeden sonra başka biri kurdu
    await kur(o.body.onay);
    el.istekler.length = 0;
    const r = await kur(o.body.onay);
    expect(r).toMatchObject({ status: 409, body: { code: 'asistan_onizleme_eski' } });
    expect(el.yazmalar()).toEqual([]);
    expect(store.has(KILIT)).toBe(false);
    // Önizlemeden sonra ElevenLabs'te ajanın istemi elle değiştirildi
    const guncel = await onizle();
    const a = [...el.ajanlar.values()][0] as Record<string, any>;
    a.conversation_config.agent.prompt.prompt = 'elle değişti';
    const sonra = await onizle();
    a.conversation_config.agent.prompt.prompt = 'yine değişti';
    for (const onay of [guncel.body.onay, sonra.body.onay]) expect(await kur(onay)).toMatchObject({ status: 409, body: { code: 'asistan_onizleme_eski' } });
    expect(el.yazmalar()).toEqual([]);
  });

  it('anahtar yoksa kapalı ve Redis’e asistan için gidilmez; önizleme dağıtımından canlı hesaba yazılmaz', async () => {
    process.env = { ...TABAN } as NodeJS.ProcessEnv;
    expect((await durum()).body).toMatchObject({ anahtar: false, etkin: false });
    expect((await onizle()).body.code).toBe('asistan_anahtar');
    expect((await kur('a'.repeat(24))).body.code).toBe('asistan_anahtar');
    expect(log.filter((c) => c.key.includes('asistan'))).toEqual([]);
    ortam({ VERCEL_ENV: 'preview' });
    expect((await durum()).body.onizlemeDagitimi).toBe(true);
    expect((await onizle()).body.code).toBe('asistan_onizleme_dagitimi');
    expect((await kur('a'.repeat(24))).body.code).toBe('asistan_onizleme_dagitimi');
    expect(el.istekler).toEqual([]);
  });

  it('anahtarın yazma izni yoksa önizleme söyler, kurulum hiçbir şey oluşturmaz; geçersiz anahtar ayrı söylenir', async () => {
    el.kanca.yazmaIzni = false;
    const o = await onizle();
    expect(o.body.izin).toBe('yok');
    expect((await kur(o.body.onay)).body.code).toBe('asistan_izin');
    expect(el.ajanlar.size).toBe(0);
    expect(store.has(KAYIT)).toBe(false);
    store.set(KAYIT, JSON.stringify({ isaret: 'ab'.repeat(9), ajan: 'agent_kayitta01', araclar: {}, etkin: false, surum: null, at: null, kim: null }));
    ortam({ ELEVENLABS_API_KEY: 'sk_baska_' + 'c'.repeat(30) });
    expect(await onizle()).toMatchObject({ status: 409, body: { code: 'asistan_anahtar_gecersiz' } });
  });

  it('aynı anda ikinci kurulum reddedilir ve ilkinin kilidini bırakmaz', async () => {
    const o = await onizle();
    store.set(KILIT, 'baskasi');
    expect(await kur(o.body.onay)).toMatchObject({ status: 409, body: { code: 'asistan_kurulum_suruyor' } });
    expect(store.get(KILIT)).toBe('baskasi');
    expect(el.yazmalar()).toEqual([]);
  });

  it('ajan oluşup kimliği kaydedilemezse "yarıda kaldı" der; yeniden önizleyip basınca aynı ajan sahiplenilir', async () => {
    const o = await onizle();
    let yazma = 0;
    redisBoz = (cmd) => cmd[0] === 'SET' && cmd[1] === KAYIT && ++yazma >= 2;
    expect(await kur(o.body.onay)).toMatchObject({ status: 409, body: { code: 'asistan_kurulum' } });
    redisBoz = null;
    expect(el.ajanlar.size).toBe(1);
    expect((await durum()).body).toMatchObject({ etkin: false, yarim: true });
    const y = await onizle();
    expect(y.body.ajan).toBe('bulundu');
    expect((await kur(y.body.onay)).body.etkin).toBe(true);
    expect(el.ajanlar.size).toBe(1);
  });

  it('giriş zorunluluğu tutmazsa sonuç etkin değil ve kaydı da öyle (kasaya adres verilmez)', async () => {
    const o = await onizle();
    el.kanca.araya = (i) => {
      const a = i.yontem === 'GET' ? structuredClone(el.ajanlar.get(i.yol.split('/').at(-1)!)) : undefined;
      if (!a) return null;
      (a.platform_settings as Record<string, unknown>).auth = { enable_auth: false };
      return Response.json(a);
    };
    const r = await kur(o.body.onay);
    expect(r).toMatchObject({ status: 200, body: { etkin: false, yarim: true, tutmayan: ['giris'] } });
    expect(kayit().etkin).toBe(false);
  });

  it('Vercel’deki kimlik telefon ajanıysa ya da ortamdaki korunan listedeyse ona dokunulmaz; Uzaktan’ın asistanı kuruluysa hiç bakılmaz', async () => {
    for (const ek of [{ ELEVENLABS_POS_AGENT_ID: TELEFON_AJANI }, { ELEVENLABS_POS_AGENT_ID: 'agent_korunan01', ELEVENLABS_KORUNAN_AJANLAR: 'agent_korunan01' }] as Record<string, string>[]) {
      ortam(ek);
      expect((await onizle()).body).toMatchObject({ ajan: 'yeni', ortamAtlandi: true });
    }
    ortam({ ELEVENLABS_POS_AGENT_ID: 'agent_uzaktan01', AGENT_TOOL_SECRET: 't'.repeat(40), AGENT_SESSION_SECRET: 's'.repeat(40), ELEVENLABS_WEBHOOK_SECRET: 'wsec_' + 'w'.repeat(30) });
    expect((await onizle()).body).toMatchObject({ ajan: 'yeni', ortamAtlandi: false });
    expect(el.istekler.filter((i) => /uzaktan01|korunan01/.test(i.yol) || i.yol.includes(TELEFON_AJANI))).toEqual([]);
  });

  it('örnek görünümde durum örnek, kurulum kapalı', async () => {
    store.clear();
    ortam({ ASILPOS_UZAKTAN_DEMO: '1' });
    const token = (await call<{ token: string }>('POST', 'uzaktan/giris', { body: {} })).body.token;
    expect((await call('GET', YOL, { token })).body).toMatchObject({ demo: true, anahtar: false, etkin: false });
    for (const yol of [`${YOL}/onizle`, YOL]) expect(await call('POST', yol, { token, body: { onay: 'a'.repeat(24) } })).toMatchObject({ status: 403, body: { code: 'remote_readonly' } });
    expect(el.istekler).toEqual([]);
  });
});
