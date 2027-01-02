import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { KasaAjanKaydi } from '../api/_asistan-kurulum';
import { TELEFON_AJANI } from '../api/_asistan-kurulum';
import { signedHeaders } from '../server/lib/signature';
import { KASA_ARACLARI, KASA_OTURUM_BULUT_YOLU } from '../shared/kasa-asistan';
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
/** Doluysa ElevenLabs'in imzalı adres dışındaki yanıtları bunu bekler */
let bekleyen: Promise<void> | null = null;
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
    if (url.startsWith('https://api.elevenlabs.io/')) {
      if (bekleyen && !url.includes('get-signed-url')) {
        el.istekler.push({ yontem: 'BEKLIYOR', yol: new URL(url).pathname } as never);
        await bekleyen;
      }
      return el.fetch(input, init);
    }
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
  bekleyen = null;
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

describe('kendiliğinden kurulum: kasa asistanı açınca', () => {
  const KAPI = `${REDIS_ONEKI}asistan:kasa-kurulum-oto`;
  const BAGLAM = Symbol.for('@vercel/request-context');
  const arkada: Promise<unknown>[] = [];
  beforeEach(() => {
    arkada.length = 0;
    (globalThis as Record<symbol, unknown>)[BAGLAM] = { get: () => ({ waitUntil: (p: Promise<unknown>) => arkada.push(p) }) };
    ortam({ VERCEL_ENV: 'production' });
  });
  afterAll(() => {
    delete (globalThis as Record<symbol, unknown>)[BAGLAM];
  });
  /** Kasanın imzalı oturum isteği */
  const ac = async (kanal = 'yazili') => {
    const { POST } = await import('../api/uzaktan');
    const url = new URL(`${ORIGIN}/api/${KASA_OTURUM_BULUT_YOLU}`);
    const govde = JSON.stringify({ rol: 'kasiyer', sube: 'MARINA', kisi: 'k'.repeat(22), kanal });
    const res = await POST(new Request(url, { method: 'POST', headers: { 'content-type': 'application/json', ...signedHeaders(TABAN.ASILPOS_CLOUD_SECRET!, 'POST', url, govde) }, body: govde }));
    return { status: res.status, body: (await res.json()) as Record<string, any> };
  };
  const bitsin = () => Promise.all(arkada);
  /** ElevenLabs'e giden yazmaları ve okumaları bekletir (imzalı adres hariç); dönen işlev bırakır */
  const tut = () => {
    let birak = () => {};
    bekleyen = new Promise<void>((r) => (birak = r));
    return () => {
      bekleyen = null;
      birak();
    };
  };

  it('ajan yokken ilk basış kurar ve aynı basışta açar; güncelken kurulum için ne Redis’e ne ElevenLabs’e gidilir', async () => {
    const r = await ac('sesli');
    expect(r.status).toBe(200);
    expect(r.body.signedUrl).toMatch(/^wss:/);
    await bitsin();
    expect(kayit()).toMatchObject({ etkin: true, ses: true, kim: null });
    expect(el.ajanlar.size).toBe(1);
    expect(store.has(KILIT)).toBe(false);
    expect((await durum()).body).toMatchObject({ etkin: true, guncel: true });
    const yazma = el.yazmalar().length;
    log.length = 0;
    expect((await ac()).status).toBe(200);
    expect(log.some((c) => c.key === KAPI || c.key === KILIT)).toBe(false);
    expect(el.yazmalar().length).toBe(yazma);
    expect(arkada).toHaveLength(1);
  });

  it('yeni sürümde kurulu ajan hemen açılır, güncelleme arkada yapılır; aynı on dakikada ikinci kez denenmez', async () => {
    await ac();
    await bitsin();
    store.set(KAYIT, JSON.stringify({ ...kayit(), surum: 'eski' }));
    store.delete(KAPI);
    const birak = tut();
    expect((await ac()).status).toBe(200);
    expect((await ac()).status).toBe(200);
    // İkisi de güncelleme sürerken açıldı
    expect(kayit().surum).toBe('eski');
    birak();
    await bitsin();
    expect(kayit().surum).not.toBe('eski');
    expect(el.ajanlar.size).toBe(1);
    // Kapı doluyken eski sürüm yeniden denenmez
    store.set(KAYIT, JSON.stringify({ ...kayit(), surum: 'eski' }));
    await ac();
    await bitsin();
    expect(kayit().surum).toBe('eski');
  });

  it('sahibin düğmesi sürerken "hazırlanıyor" der, ikinci ajan açmaz; düğme biter bitmez sıradaki açılış dener', async () => {
    store.set(KILIT, 'baskasi');
    for (let i = 0; i < 2; i++) {
      const r = await ac();
      expect([r.status, r.body.code]).toEqual([409, 'asistan_kuruluyor']);
    }
    await bitsin();
    expect(el.istekler).toEqual([]);
    expect(store.get(KILIT)).toBe('baskasi');
    store.delete(KILIT);
    expect((await ac()).status).toBe(200);
    expect(el.ajanlar.size).toBe(1);
  });

  it('kurulum sürerken kapı kilit kadar yaşar (yarıda kesilen işlev on dakika bekletmez), bitince on dakika', async () => {
    const yazilan: [string, number][] = [];
    redisBoz = (c) => {
      if (c[0] === 'SET' && c[1] === KAPI) yazilan.push([c[2]!, Number(c[c.indexOf('EX') + 1])]);
      return false;
    };
    await ac();
    await bitsin();
    expect(yazilan).toEqual([['suruyor', 90], ['bitti', 600]]);
  });

  it('bitmeyen kurulumda kişi yedi saniyede "hazırlanıyor" yanıtını alır; ses öncesi kurulu ajanda ses için de', async () => {
    const birak = tut();
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    try {
      const ilk = ac();
      await vi.waitFor(() => expect(el.istekler.length).toBeGreaterThan(0));
      await vi.advanceTimersByTimeAsync(7_000);
      expect((await ilk).body.code).toBe('asistan_kuruluyor');
    } finally {
      vi.useRealTimers();
      birak();
    }
    await bitsin();
    // Ses öncesi sürümün ajanı: yazılı açılır, ses güncelleme bitene dek hazırlanıyor
    store.set(KAYIT, JSON.stringify({ ...kayit(), ses: false, surum: 'eski' }));
    store.set(KAPI, 'suruyor');
    expect((await ac()).status).toBe(200);
    expect((await ac('sesli')).body.code).toBe('asistan_kuruluyor');
    store.set(KAPI, 'olmadi');
    expect((await ac('sesli')).body.code).toBe('asistan_ses');
  });

  it('yarım girilmiş Uzaktan kimliğine dokunmaz: kişisiz kurulum yalnız kendi ajanını açar', async () => {
    el.ajanlar.set('agent_uzaktan0001', { agent_id: 'agent_uzaktan0001', name: 'Uzaktan', tags: [], conversation_config: {}, platform_settings: {} } as never);
    ortam({ VERCEL_ENV: 'production', ELEVENLABS_POS_AGENT_ID: 'agent_uzaktan0001' });
    const once = JSON.stringify(el.ajanlar.get('agent_uzaktan0001'));
    expect((await ac()).status).toBe(200);
    await bitsin();
    expect(kayit().ajan).not.toBe('agent_uzaktan0001');
    expect(JSON.stringify(el.ajanlar.get('agent_uzaktan0001'))).toBe(once);
    expect(el.istekler.some((i) => i.yol.includes('agent_uzaktan0001'))).toBe(false);
  });

  it('kurulum düşerse kart yolunu söyler ve on dakika yeniden denemez; sonra dener', async () => {
    el.kanca.araya = () => new Response('{}', { status: 500 });
    expect((await ac()).body.code).toBe('asistan_kapali');
    await bitsin();
    expect(store.has(KILIT)).toBe(false);
    el.kanca.araya = null;
    el.istekler.length = 0;
    expect((await ac()).body.code).toBe('asistan_kapali');
    expect(el.istekler).toEqual([]);
    store.delete(KAPI);
    expect((await ac()).status).toBe(200);
    expect(el.ajanlar.size).toBe(1);
  });

  it('önizleme dağıtımında, yerelde, anahtarsızken ve imzasız istekte kurulmaz', async () => {
    for (const ek of [{ VERCEL_ENV: 'preview' }, {}] as Record<string, string>[]) {
      ortam(ek);
      const r = await ac();
      expect([r.status, r.body.code]).toEqual([404, 'asistan_kapali']);
    }
    process.env = { ...TABAN, VERCEL_ENV: 'production' } as NodeJS.ProcessEnv;
    expect((await ac()).status).toBe(404);
    ortam({ VERCEL_ENV: 'production' });
    expect((await call('POST', KASA_OTURUM_BULUT_YOLU, { body: { rol: 'kasiyer', kisi: 'k'.repeat(22) } })).status).toBe(401);
    expect(el.istekler).toEqual([]);
    expect(arkada).toEqual([]);
  });
});
