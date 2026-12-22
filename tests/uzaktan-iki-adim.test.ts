import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { REDIS_ONEKI, VERCEL_ALANI } from '@shared/eski-adlar';
import type { UzaktanUye } from '../shared/kontrol';
import { upstashCommand } from './fake-upstash';

/**
 * AsilPOS Uzaktan üyesinin isteğe bağlı iki adımlı girişi (TOTP, RFC 6238; api/_iki-adim.ts, api/uzaktan.ts üye girişi,
 * api/_kontrol.ts Erişim'deki sıfırlama; docs/07-UZAKTAN-ERISIM.md "İki adımlı giriş"). En önemli özellik: sırrı olmayan
 * üyenin girişi bugünkü gibi kalır (aynı yanıt, aynı Redis komutları, aynı deneme sınırı); sahip hiçbir hatayla dışarıda
 * kalmaz (Erişim'de sıfırlama, kendisi için ortamdan tek seferlik yol).
 */
const SECRET = 'i'.repeat(40);
const ESKI_SECRET = 'o'.repeat(40);
const OWNER = 'sahip@ornek.test';
const MANAGER = 'mudur@ornek.test';
const PASSWORD = 'iki-adim-parola-2026';
const MANAGER_PASSWORD = 'mudur-parola-2026x';
const INVITE = 'IKIA-DIM2-2026';
const store = new Map<string, string>();
/** Redis'e giden her komut, argümanlarıyla (süreler ve NX dahil) */
const raw: (string | number)[][] = [];
/** Bütün yanıtların gövdesi (sızıntı taraması) */
const seen: { path: string; text: string }[] = [];
const ENV = [
  'ASILPOS_CLOUD_SECRET',
  'ASILPOS_CLOUD_SECRET_ONCEKI',
  'ASILPOS_UYE_EPOSTA',
  'ASILPOS_UYE_DAVET',
  'ASILPOS_UYE_IKI_ADIM_SIFIRLA',
  'KV_REST_API_URL',
  'KV_REST_API_TOKEN',
  'ASILPOS_UZAKTAN_DEMO',
  'ASILPOS_UZAKTAN_PAROLA',
  'ASILPOS_UZAKTAN_PAROLA_GEREKLI',
];
const saved: Record<string, string | undefined> = {};

beforeAll(() => {
  for (const k of ENV) saved[k] = process.env[k];
  for (const k of ENV) delete process.env[k];
  Object.assign(process.env, { ASILPOS_CLOUD_SECRET: SECRET, ASILPOS_UYE_EPOSTA: OWNER, ASILPOS_UYE_DAVET: INVITE, KV_REST_API_URL: 'https://redis.test', KV_REST_API_TOKEN: 't', ASILPOS_UZAKTAN_DEMO: '0' });
  vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url !== 'https://redis.test') return new Response('yok', { status: 404 });
    const cmd = JSON.parse(String(init!.body)) as (string | number)[];
    raw.push(cmd);
    return new Response(JSON.stringify({ result: upstashCommand(store, cmd.map(String)) }));
  });
});
afterAll(() => {
  vi.unstubAllGlobals();
  for (const k of ENV) saved[k] === undefined ? delete process.env[k] : (process.env[k] = saved[k]);
});
beforeEach(() => {
  for (const k of [...store.keys()]) if (k.startsWith(`${REDIS_ONEKI}giris:`) || k.startsWith(`${REDIS_ONEKI}totp:`) || k.startsWith(`${REDIS_ONEKI}totp-bekleyen:`) || k.startsWith(`${REDIS_ONEKI}totp-deneme:`)) store.delete(k);
  raw.length = 0;
  delete process.env.ASILPOS_UYE_IKI_ADIM_SIFIRLA;
  delete process.env.ASILPOS_CLOUD_SECRET_ONCEKI;
  process.env.ASILPOS_CLOUD_SECRET = SECRET;
});
afterEach(() => {
  vi.useRealTimers();
});

const api = () => import('../api/uzaktan');
const mod = () => import('../api/_iki-adim');
const uyeKey = (e: string) => `${REDIS_ONEKI}uye:${e}`;
const kayit = (e: string) => JSON.parse(store.get(uyeKey(e))!) as Record<string, unknown>;

interface Yanit<T = any> {
  status: number;
  body: T;
}

async function call<T = any>(method: 'GET' | 'POST', path: string, opts: { body?: unknown; token?: string; ip?: string } = {}): Promise<Yanit<T>> {
  const { GET, POST } = await api();
  const headers: Record<string, string> = { 'x-forwarded-for': opts.ip ?? '10.1.0.1' };
  if (opts.token) headers.authorization = `Bearer ${opts.token}`;
  const req = new Request(`https://${VERCEL_ALANI}/api/uzaktan?yol=${path}`, { method, headers, body: method === 'POST' ? JSON.stringify(opts.body ?? {}) : undefined });
  const res = await (method === 'GET' ? GET(req) : POST(req));
  const text = await res.text();
  seen.push({ path, text });
  return { status: res.status, body: (text ? JSON.parse(text) : null) as T };
}

const giris = (eposta: string, parola: string, extra: Record<string, unknown> = {}, ip = '10.2.0.1') => call<{ token?: string; code?: string; error?: string }>('POST', 'uzaktan/giris', { body: { eposta, parola, ...extra }, ip });
const RFC_SIR = Buffer.from('12345678901234567890');

let ownerToken = '';
let managerToken = '';

/** Üyenin kaydına sırrı doğrudan yazar (Hesabım akışından bağımsız giriş testleri için) */
async function sirYaz(eposta: string, sir: Buffer, anahtar = SECRET) {
  const { sirSifrele } = await mod();
  store.set(uyeKey(eposta), JSON.stringify({ ...kayit(eposta), t: sirSifrele(sir, anahtar, eposta) }));
}
async function sirSil(eposta: string) {
  const { t: _t, ts: _ts, ...k } = kayit(eposta);
  store.set(uyeKey(eposta), JSON.stringify(k));
}
async function kod(sir: Buffer, at = Date.now(), kayma = 0) {
  const { hotp, adimOf } = await mod();
  return hotp(sir, adimOf(at) + kayma);
}

beforeAll(async () => {
  // Sahip üyeliği ve panelden eklenen yönetici (kişisel davet koduyla)
  const sahip = await call<{ token: string }>('POST', 'uzaktan/uye', { body: { eposta: OWNER, parola: PASSWORD, davet: INVITE }, ip: '10.9.0.1' });
  expect(sahip.status).toBe(200);
  ownerToken = sahip.body.token;
  const davet = await call<{ kod: string }>('POST', 'kontrol/uye', { token: ownerToken, body: { eposta: MANAGER, rol: 'yonetici', subeler: null } });
  expect(davet.status).toBe(200);
  const mudur = await call<{ token: string }>('POST', 'uzaktan/uye', { body: { eposta: MANAGER, parola: MANAGER_PASSWORD, davet: davet.body.kod }, ip: '10.9.0.2' });
  expect(mudur.status).toBe(200);
  managerToken = mudur.body.token;
});

describe('TOTP (RFC 6238) ve sırrın saklanması', () => {
  it('RFC 6238 sınama değerleri: SHA-1, 30 sn, 6 hane', async () => {
    const { hotp, adimOf } = await mod();
    const beklenen: [number, string][] = [
      [59, '287082'],
      [1111111109, '081804'],
      [1111111111, '050471'],
      [1234567890, '005924'],
      [2000000000, '279037'],
      [20000000000, '353130'],
    ];
    for (const [s, k] of beklenen) expect(hotp(RFC_SIR, adimOf(s * 1000)), String(s)).toBe(k);
  });

  it('base32 (RFC 4648): telefon uygulamasının okuduğu biçim; boşluk ve küçük harf kabul, yabancı harf değil', async () => {
    const { base32, base32Coz } = await mod();
    expect(base32(RFC_SIR)).toBe('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
    expect(base32(Buffer.from('foobar'))).toBe('MZXW6YTBOI');
    expect(base32Coz('gezd gnbv gy3t qojq gezd gnbv gy3t qojq')!.equals(RFC_SIR)).toBe(true);
    expect(base32Coz('MZXW6YTBOI======')!.toString()).toBe('foobar');
    expect(base32Coz('GEZD1')).toBeNull();
  });

  it('kod ±1 adım geçer, ±2 adım ve biçimi bozuk kod geçmez', async () => {
    const { adimOf, hotp, kodAdimi } = await mod();
    const now = 1_800_000_015_000;
    const t = adimOf(now);
    expect(kodAdimi(RFC_SIR, hotp(RFC_SIR, t), now)).toBe(t);
    expect(kodAdimi(RFC_SIR, hotp(RFC_SIR, t - 1), now)).toBe(t - 1);
    expect(kodAdimi(RFC_SIR, hotp(RFC_SIR, t + 1), now)).toBe(t + 1);
    expect(kodAdimi(RFC_SIR, hotp(RFC_SIR, t - 2), now)).toBeNull();
    expect(kodAdimi(RFC_SIR, hotp(RFC_SIR, t + 2), now)).toBeNull();
    // Telefonun gösterdiği gibi boşluklu yazılan kod da geçer
    expect(kodAdimi(RFC_SIR, `${hotp(RFC_SIR, t).slice(0, 3)} ${hotp(RFC_SIR, t).slice(3)}`, now)).toBe(t);
    for (const bozuk of ['', '12345', '1234567', 'abcdef', null, undefined, 123456]) expect(kodAdimi(RFC_SIR, bozuk, now)).toBeNull();
  });

  it('sır kafe anahtarından türeyen anahtarla AES-256-GCM şifreli; başka anahtar, başka üye ya da kırpılmış etiket açamaz', async () => {
    const { base32, sirCoz, sirSifrele } = await mod();
    const t = sirSifrele(RFC_SIR, SECRET, OWNER);
    expect(t).not.toContain(base32(RFC_SIR));
    expect(t).not.toContain(RFC_SIR.toString('hex'));
    expect(t).not.toContain(RFC_SIR.toString('base64url'));
    expect(t).not.toContain(RFC_SIR.toString());
    // Her şifreleme ayrı (rastgele IV)
    expect(sirSifrele(RFC_SIR, SECRET, OWNER)).not.toBe(t);
    expect(sirCoz(t, [SECRET], OWNER)!.sir.equals(RFC_SIR)).toBe(true);
    expect(sirCoz(t, [SECRET], OWNER)!.eski).toBe(false);
    // Redis tek başına sızarsa: kafe anahtarı olmadan açılmaz
    expect(sirCoz(t, [ESKI_SECRET], OWNER)).toBeNull();
    // Anahtar değişiminde önceki değerle de açılır (yeni anahtarla yeniden yazılsın diye "eski" der)
    expect(sirCoz(t, [ESKI_SECRET, SECRET], OWNER)).toMatchObject({ eski: true });
    // Başka üyenin kaydına taşınan sır açılmaz
    expect(sirCoz(t, [SECRET], MANAGER)).toBeNull();
    const [v, iv, ct, tag] = t.split('.');
    expect(sirCoz([v, iv, ct, tag!.slice(0, 6)].join('.'), [SECRET], OWNER)).toBeNull();
    expect(sirCoz([v, iv, `${ct}AA`, tag].join('.'), [SECRET], OWNER)).toBeNull();
    for (const bozuk of [null, undefined, 42, '', 'v1.a.b', 'v9.a.b.c']) expect(sirCoz(bozuk, [SECRET], OWNER)).toBeNull();
  });

  it('karekod adresi: otpauth, SHA-1, 6 hane, 30 sn, AsilPOS Uzaktan ve üyenin e-postası', async () => {
    const { base32, otpauthAdresi } = await mod();
    const adres = otpauthAdresi(RFC_SIR, OWNER);
    expect(adres.startsWith('otpauth://totp/AsilPOS%20Uzaktan:sahip%40ornek.test?')).toBe(true);
    const q = new URL(adres.replace('otpauth://', 'https://')).searchParams;
    expect(Object.fromEntries(q)).toEqual({ secret: base32(RFC_SIR), issuer: 'AsilPOS Uzaktan', algorithm: 'SHA1', digits: '6', period: '30' });
  });
});

describe('giriş: iki adımı olmayan üye bugünkü gibi girer', () => {
  it('aynı yanıt ve aynı Redis komutları; gönderilen kod yok sayılır', async () => {
    const ilk = await giris(OWNER, PASSWORD, {}, '10.3.0.1');
    const ilkKomutlar = raw.map((c) => c[0]);
    raw.length = 0;
    const kodlu = await giris(OWNER, PASSWORD, { kod: '123456' }, '10.3.0.2');
    expect([ilk.status, kodlu.status]).toEqual([200, 200]);
    expect(Object.keys(ilk.body).sort()).toEqual(['me', 'token']);
    expect(Object.keys(kodlu.body).sort()).toEqual(['me', 'token']);
    // Deneme sayacı, üye kaydı, sayacın silinmesi: ek okuma ya da yazma yok
    expect(ilkKomutlar).toEqual(['INCR', 'EXPIRE', 'GET', 'DEL']);
    expect(raw.map((c) => c[0])).toEqual(ilkKomutlar);
    expect(raw.some((c) => String(c[1]).includes('totp'))).toBe(false);
  });

  it('yanlış parola aynı yanıtı alır; deneme sınırı aynı (IP başına 15 dakikada 8)', async () => {
    const yabanci = await giris('yok@ornek.test', 'yanlis-parola-1', {}, '10.3.1.1');
    for (let i = 0; i < 8; i++) {
      const r = await giris(OWNER, 'yanlis-parola-1', {}, '10.3.1.2');
      expect(r.status).toBe(401);
      expect(r.body).toEqual(yabanci.body);
    }
    expect(yabanci.body).toEqual({ error: 'E-posta ya da parola yanlış', code: 'bad_password' });
    expect((await giris(OWNER, PASSWORD, {}, '10.3.1.2')).status).toBe(429);
    expect((await giris(OWNER, PASSWORD, {}, '10.3.1.3')).status).toBe(200);
  });

  it('ortamdaki sıfırlama değeri iki adımı olmayan üyenin kaydına dokunmaz', async () => {
    const once = store.get(uyeKey(OWNER));
    process.env.ASILPOS_UYE_IKI_ADIM_SIFIRLA = OWNER;
    expect((await giris(OWNER, PASSWORD, {}, '10.3.2.1')).status).toBe(200);
    expect(store.get(uyeKey(OWNER))).toBe(once);
    expect(raw.filter((c) => c[0] === 'SET')).toEqual([]);
  });
});

describe('giriş: iki adımı açık üye', () => {
  const SIR = Buffer.from('sahibin-sabit-sirri-20');

  beforeEach(async () => {
    await sirYaz(OWNER, SIR);
  });
  afterAll(async () => {
    await sirSil(OWNER);
  });

  it('parola doğru, kod yok: 401 totp_required; deneme sayacı sıfırlanmaz', async () => {
    const r = await giris(OWNER, PASSWORD, {}, '10.4.0.1');
    expect(r.status).toBe(401);
    expect(r.body.code).toBe('totp_required');
    expect(r.body.token).toBeUndefined();
    expect(store.get(`${REDIS_ONEKI}giris:10.4.0.1`)).toBe('1');
  });

  it('yanlış kod 401 bad_totp; doğru kod oturum açar; aynı kod ikinci kez geçmez', async () => {
    const dogru = await kod(SIR);
    const yanlis = dogru === '000000' ? '111111' : '000000';
    const r1 = await giris(OWNER, PASSWORD, { kod: yanlis }, '10.4.1.1');
    expect([r1.status, r1.body.code]).toEqual([401, 'bad_totp']);
    const r2 = await giris(OWNER, PASSWORD, { kod: dogru }, '10.4.1.1');
    expect(r2.status).toBe(200);
    expect(typeof r2.body.token).toBe('string');
    // Başarılı girişte sayaç silinir (bugünkü gibi)
    expect(store.has(`${REDIS_ONEKI}giris:10.4.1.1`)).toBe(false);
    // Kullanılan adım 90 sn saklanır, tek atomik komutla (EVAL): aynı kod başka cihazda da geçmez
    const set = raw.find((c) => c[0] === 'EVAL' && c.includes(`${REDIS_ONEKI}totp:${OWNER}`));
    expect(set).toBeDefined();
    expect(set!.at(-1)).toBe(90);
    const r3 = await giris(OWNER, PASSWORD, { kod: dogru }, '10.4.1.2');
    expect([r3.status, r3.body.code]).toEqual([401, 'bad_totp']);
    // Oturum gerçek (üye jetonu)
    expect((await call('GET', 'auth/me', { token: r2.body.token })).status).toBe(200);
  });

  it('yanlış parola: kod sorulmaz, yanıt iki adımın varlığını söylemez', async () => {
    const r = await giris(OWNER, 'yanlis-parola-1', { kod: await kod(SIR) }, '10.4.2.1');
    expect(r.status).toBe(401);
    expect(r.body).toEqual({ error: 'E-posta ya da parola yanlış', code: 'bad_password' });
    expect(raw.some((c) => String(c[1]).includes('totp'))).toBe(false);
  });

  it('IP sınırı kod denemelerini de sayar: 8 denemeden sonra doğru kod da girmez, başka IP etkilenmez', async () => {
    const dogru = await kod(SIR);
    const yanlis = dogru === '000000' ? '111111' : '000000';
    // 3 yanlış kod (üyenin kod sınırının altında) ve 5 yanlış parola aynı IP'den
    for (let i = 0; i < 3; i++) expect((await giris(OWNER, PASSWORD, { kod: yanlis }, '10.4.3.1')).status).toBe(401);
    for (let i = 0; i < 5; i++) expect((await giris(OWNER, 'yanlis-parola-1', {}, '10.4.3.1')).status).toBe(401);
    expect((await giris(OWNER, PASSWORD, { kod: dogru }, '10.4.3.1')).status).toBe(429);
    expect((await giris(OWNER, PASSWORD, { kod: dogru }, '10.4.3.2')).status).toBe(200);
  });

  it('saat payı: önceki adımın kodu geçer, iki önceki geçmez', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(1_900_000_010_000);
    const once = await kod(SIR, Date.now(), -1);
    const ikiOnce = await kod(SIR, Date.now(), -2);
    expect((await giris(OWNER, PASSWORD, { kod: ikiOnce }, '10.4.4.1')).body.code).toBe('bad_totp');
    expect((await giris(OWNER, PASSWORD, { kod: once }, '10.4.4.1')).status).toBe(200);
  });

  it('anahtar değişimi: önceki anahtarla şifreli sır okunur ve yeni anahtarla yeniden yazılır', async () => {
    await sirYaz(OWNER, SIR, ESKI_SECRET);
    Object.assign(process.env, { ASILPOS_CLOUD_SECRET: SECRET, ASILPOS_CLOUD_SECRET_ONCEKI: ESKI_SECRET });
    expect((await giris(OWNER, PASSWORD, { kod: await kod(SIR) }, '10.4.5.1')).status).toBe(200);
    const { sirCoz } = await mod();
    expect(sirCoz(kayit(OWNER).t, [SECRET], OWNER)!.sir.equals(SIR)).toBe(true);
    expect(sirCoz(kayit(OWNER).t, [ESKI_SECRET], OWNER)).toBeNull();
  });

  it('sır okunamazsa (önceki anahtar silinmiş) 503 totp_unreadable; ortamdan sıfırlama kurtarır', async () => {
    await sirYaz(OWNER, SIR, ESKI_SECRET);
    const r = await giris(OWNER, PASSWORD, { kod: await kod(SIR) }, '10.4.6.1');
    expect([r.status, r.body.code]).toEqual([503, 'totp_unreadable']);
    expect(r.body.error).toContain('ASILPOS_UYE_IKI_ADIM_SIFIRLA');
    process.env.ASILPOS_UYE_IKI_ADIM_SIFIRLA = OWNER;
    expect((await giris(OWNER, PASSWORD, {}, '10.4.6.1')).status).toBe(200);
    expect(kayit(OWNER).t).toBeUndefined();
  });
});

describe('ortamdan tek seferlik sıfırlama (ASILPOS_UYE_IKI_ADIM_SIFIRLA)', () => {
  const SIR = Buffer.from('kaybolan-telefonun-s1');
  afterAll(async () => {
    await sirSil(OWNER);
  });

  it('parola doğruysa sır silinir, kod sorulmaz, izi kayıtta kalır; değer büyük harfli ve virgüllü de okunur', async () => {
    await sirYaz(OWNER, SIR);
    process.env.ASILPOS_UYE_IKI_ADIM_SIFIRLA = ` baskasi@ornek.test, ${OWNER.toUpperCase()} `;
    const r = await giris(OWNER, PASSWORD, {}, '10.5.0.1');
    expect(r.status).toBe(200);
    const k = kayit(OWNER);
    expect(k.t).toBeUndefined();
    expect(k.ts).toMatchObject({ kim: 'ortam' });
    expect(typeof (k.ts as { at: number }).at).toBe('number');
    // Parola özeti değişmedi: açık oturumlar düşmez
    expect((await call('GET', 'auth/me', { token: ownerToken })).status).toBe(200);
  });

  it('yanlış parolada sır kalır', async () => {
    await sirYaz(OWNER, SIR);
    process.env.ASILPOS_UYE_IKI_ADIM_SIFIRLA = OWNER;
    expect((await giris(OWNER, 'yanlis-parola-1', {}, '10.5.1.1')).status).toBe(401);
    expect(typeof kayit(OWNER).t).toBe('string');
  });

  it('başka e-postayı gösteren değer bu üyeye dokunmaz', async () => {
    await sirYaz(OWNER, SIR);
    process.env.ASILPOS_UYE_IKI_ADIM_SIFIRLA = MANAGER;
    expect((await giris(OWNER, PASSWORD, {}, '10.5.2.1')).body.code).toBe('totp_required');
  });

  it('değer tanımlıyken iki adım açılmaz: unutulan değer yeni sırrı bir sonraki girişte sessizce silmesin', async () => {
    await sirSil(OWNER);
    process.env.ASILPOS_UYE_IKI_ADIM_SIFIRLA = OWNER;
    expect((await call('GET', 'uzaktan/iki-adim', { token: ownerToken })).body).toEqual({ acik: false, sifirlama: true });
    const r = await call('POST', 'uzaktan/iki-adim/baslat', { token: ownerToken, body: { parola: PASSWORD }, ip: '10.5.3.1' });
    expect([r.status, r.body.code]).toEqual([409, 'sifirlama_acik']);
    expect(r.body.error).toContain('ASILPOS_UYE_IKI_ADIM_SIFIRLA');
  });
});

describe('Hesabım: iki adımı açma ve kapatma (üyenin kendi oturumuyla)', () => {
  afterAll(async () => {
    await sirSil(MANAGER);
  });

  it('üye oturumu ister: oturumsuz 401, parolasız görünüm 403', async () => {
    expect((await call('GET', 'uzaktan/iki-adim')).status).toBe(401);
    expect((await call('POST', 'uzaktan/iki-adim/baslat', { body: { parola: PASSWORD } })).status).toBe(401);
    // Üyelik kapalı, parolasız görünüm: oturum gerçek giriş değil
    const uyeler = process.env.ASILPOS_UYE_EPOSTA;
    delete process.env.ASILPOS_UYE_EPOSTA;
    try {
      const acik = await call<{ token: string }>('POST', 'uzaktan/giris', { body: {} });
      expect(acik.status).toBe(200);
      const r = await call('GET', 'uzaktan/iki-adim', { token: acik.body.token });
      expect([r.status, r.body.code]).toEqual([403, 'uye_gerekli']);
    } finally {
      process.env.ASILPOS_UYE_EPOSTA = uyeler;
    }
  });

  // Yanlış parola ya da kod 403: 401 istemcide oturumu kapatır (src/lib/api.ts), üye Hesabım'da yanlış yazınca çıkmamalı
  it('aç: parola ister (yanlışı 403); karekod adresi ve elle girilecek anahtar döner; bekleyen sır Redis’te şifreli ve 10 dakika', async () => {
    expect((await call('GET', 'uzaktan/iki-adim', { token: managerToken })).body).toEqual({ acik: false, sifirlama: false });
    const yanlis = await call('POST', 'uzaktan/iki-adim/baslat', { token: managerToken, body: { parola: 'yanlis-parola-1' }, ip: '10.6.0.1' });
    expect([yanlis.status, yanlis.body.code]).toEqual([403, 'bad_password']);
    const r = await call<{ adres: string; anahtar: string; bitis: number }>('POST', 'uzaktan/iki-adim/baslat', { token: managerToken, body: { parola: MANAGER_PASSWORD }, ip: '10.6.0.1' });
    expect(r.status).toBe(200);
    expect(r.body.anahtar).toMatch(/^[A-Z2-7]{32}$/);
    expect(r.body.adres).toContain(`secret=${r.body.anahtar}`);
    expect(r.body.bitis).toBeGreaterThan(Date.now() + 9 * 60_000);
    const set = raw.find((c) => c[0] === 'SET' && c[1] === `${REDIS_ONEKI}totp-bekleyen:${MANAGER}`);
    expect(set![set!.indexOf('EX') + 1]).toBe(600);
    expect(store.get(`${REDIS_ONEKI}totp-bekleyen:${MANAGER}`)).not.toContain(r.body.anahtar);
    // Henüz açık değil: giriş kodsuz
    expect(kayit(MANAGER).t).toBeUndefined();
    expect((await giris(MANAGER, MANAGER_PASSWORD, {}, '10.6.0.2')).status).toBe(200);
  });

  it('onayla: yanlış kod açmaz; ilk doğru kod açar; oturum düşmez; sonra giriş kod ister', async () => {
    const r = await call<{ anahtar: string }>('POST', 'uzaktan/iki-adim/baslat', { token: managerToken, body: { parola: MANAGER_PASSWORD }, ip: '10.6.1.1' });
    const { base32Coz } = await mod();
    const sir = base32Coz(r.body.anahtar)!;
    const dogru = await kod(sir);
    const yanlis = dogru === '000000' ? '111111' : '000000';
    const y = await call('POST', 'uzaktan/iki-adim/onayla', { token: managerToken, body: { kod: yanlis }, ip: '10.6.1.1' });
    expect([y.status, y.body.code]).toEqual([403, 'bad_totp']);
    expect(kayit(MANAGER).t).toBeUndefined();
    const ok = await call('POST', 'uzaktan/iki-adim/onayla', { token: managerToken, body: { kod: dogru }, ip: '10.6.1.1' });
    expect(ok.status).toBe(200);
    expect(ok.body).toEqual({ ok: true, acik: true });
    expect(typeof kayit(MANAGER).t).toBe('string');
    expect(String(kayit(MANAGER).t)).not.toContain(r.body.anahtar);
    expect(store.has(`${REDIS_ONEKI}totp-bekleyen:${MANAGER}`)).toBe(false);
    // Rol ve parola özeti korunur, açık oturum düşmez
    expect(kayit(MANAGER).rol).toBe('yonetici');
    expect((await call('GET', 'auth/me', { token: managerToken })).status).toBe(200);
    expect((await call('GET', 'uzaktan/iki-adim', { token: managerToken })).body).toEqual({ acik: true, sifirlama: false });
    expect((await giris(MANAGER, MANAGER_PASSWORD, {}, '10.6.1.2')).body.code).toBe('totp_required');
    // Onaylarken kullanılan kod girişte yeniden geçmez
    expect((await giris(MANAGER, MANAGER_PASSWORD, { kod: dogru }, '10.6.1.2')).body.code).toBe('bad_totp');
    // Açıkken yeniden başlatılmaz
    const yeniden = await call('POST', 'uzaktan/iki-adim/baslat', { token: managerToken, body: { parola: MANAGER_PASSWORD }, ip: '10.6.1.3' });
    expect([yeniden.status, yeniden.body.code]).toEqual([409, 'iki_adim_acik']);
  });

  it('kapat: parola ve kod ister; kapanınca giriş yine yalnız parolayla', async () => {
    const sir = Buffer.from('mudurun-kapatma-sirri');
    await sirYaz(MANAGER, sir);
    const dogru = await kod(sir);
    const yanlis = dogru === '000000' ? '111111' : '000000';
    const p = await call('POST', 'uzaktan/iki-adim/kapat', { token: managerToken, body: { parola: 'yanlis-parola-1', kod: dogru }, ip: '10.6.2.1' });
    expect([p.status, p.body.code]).toEqual([403, 'bad_password']);
    const k = await call('POST', 'uzaktan/iki-adim/kapat', { token: managerToken, body: { parola: MANAGER_PASSWORD, kod: yanlis }, ip: '10.6.2.1' });
    expect([k.status, k.body.code]).toEqual([403, 'bad_totp']);
    expect(typeof kayit(MANAGER).t).toBe('string');
    const ok = await call('POST', 'uzaktan/iki-adim/kapat', { token: managerToken, body: { parola: MANAGER_PASSWORD, kod: dogru }, ip: '10.6.2.1' });
    expect(ok.body).toEqual({ ok: true, acik: false });
    expect(kayit(MANAGER).t).toBeUndefined();
    expect(kayit(MANAGER).rol).toBe('yonetici');
    expect((await giris(MANAGER, MANAGER_PASSWORD, {}, '10.6.2.2')).status).toBe(200);
    // Kapalıyken kapatılmaz
    const yine = await call('POST', 'uzaktan/iki-adim/kapat', { token: managerToken, body: { parola: MANAGER_PASSWORD, kod: dogru }, ip: '10.6.2.3' });
    expect([yine.status, yine.body.code]).toEqual([409, 'iki_adim_kapali']);
  });

  it('bekleyen kurulum yoksa ya da süresi dolduysa onay 409 bekleyen_yok', async () => {
    const r = await call('POST', 'uzaktan/iki-adim/onayla', { token: managerToken, body: { kod: '123456' }, ip: '10.6.3.1' });
    expect([r.status, r.body.code]).toEqual([409, 'bekleyen_yok']);
  });

  it('deneme sınırı uçlarda da: 8 yanlış parola ya da koddan sonra 429', async () => {
    for (let i = 0; i < 8; i++) expect((await call('POST', 'uzaktan/iki-adim/baslat', { token: managerToken, body: { parola: 'yanlis-parola-1' }, ip: '10.6.4.1' })).status).toBe(403);
    expect((await call('POST', 'uzaktan/iki-adim/baslat', { token: managerToken, body: { parola: MANAGER_PASSWORD }, ip: '10.6.4.1' })).status).toBe(429);
  });

  it('bilinmeyen uç 404', async () => {
    expect((await call('POST', 'uzaktan/iki-adim/yok', { token: managerToken })).status).toBe(404);
  });
});

describe('Erişim: sahip üyenin iki adımını sıfırlar', () => {
  const SIR = Buffer.from('mudurun-kayip-telefonu');

  it('listede rozet; sahip sıfırlar, iz kalır; üye yalnız parolayla girer', async () => {
    await sirYaz(MANAGER, SIR);
    let list = (await call<{ uyeler: UzaktanUye[] }>('GET', 'kontrol/uyeler', { token: ownerToken })).body.uyeler;
    expect(list.find((u) => u.eposta === MANAGER)).toMatchObject({ ikiAdim: true });
    expect(list.find((u) => u.eposta === OWNER)!.ikiAdim).toBeFalsy();
    const r = await call('POST', 'kontrol/uye-iki-adim', { token: ownerToken, body: { eposta: MANAGER.toUpperCase() } });
    expect(r.status).toBe(200);
    expect(kayit(MANAGER).t).toBeUndefined();
    expect(kayit(MANAGER).rol).toBe('yonetici');
    expect(kayit(MANAGER).ts).toMatchObject({ kim: OWNER });
    list = (await call<{ uyeler: UzaktanUye[] }>('GET', 'kontrol/uyeler', { token: ownerToken })).body.uyeler;
    const m = list.find((u) => u.eposta === MANAGER)!;
    expect(m.ikiAdim).toBeFalsy();
    expect(m.ikiAdimSifirlama).toMatchObject({ kim: OWNER });
    expect((await giris(MANAGER, MANAGER_PASSWORD, {}, '10.7.0.1')).status).toBe(200);
  });

  it('yalnız sahip; sahip kendi iki adımını buradan sıfırlayamaz; kapalı ya da bilinmeyen üyede ret', async () => {
    await sirYaz(MANAGER, SIR);
    await sirYaz(OWNER, SIR);
    try {
      const yonetici = await call('POST', 'kontrol/uye-iki-adim', { token: managerToken, body: { eposta: OWNER } });
      expect([yonetici.status, yonetici.body.code]).toEqual([403, 'not_allowed']);
      const kendi = await call('POST', 'kontrol/uye-iki-adim', { token: ownerToken, body: { eposta: OWNER } });
      expect([kendi.status, kendi.body.code]).toEqual([409, 'kendisi']);
      expect(typeof kayit(OWNER).t).toBe('string');
      await sirSil(MANAGER);
      const kapali = await call('POST', 'kontrol/uye-iki-adim', { token: ownerToken, body: { eposta: MANAGER } });
      expect([kapali.status, kapali.body.code]).toEqual([409, 'iki_adim_kapali']);
      const yok = await call('POST', 'kontrol/uye-iki-adim', { token: ownerToken, body: { eposta: 'yok@ornek.test' } });
      expect([yok.status, yok.body.code]).toEqual([404, 'not_found']);
      expect((await call('POST', 'kontrol/uye-iki-adim', { token: ownerToken, body: { eposta: 'bozuk' } })).status).toBe(400);
    } finally {
      await sirSil(OWNER);
      await sirSil(MANAGER);
    }
  });

  it('örnek görünüm: listede örnek rozet, sıfırlama ve Hesabım işlemleri kapalı', async () => {
    const { kontrol } = await import('../api/_kontrol');
    const { ikiAdim } = await mod();
    const url = new URL(`https://${VERCEL_ALANI}/api/kontrol/uyeler`);
    const deps = { redis: async () => null, oturum: async () => null, demo: true, dukkan: async () => 'default', secret: SECRET, sahipler: [] };
    const liste = (await (await kontrol(new Request(url), url, 'kontrol/uyeler', deps)).json()) as { uyeler: UzaktanUye[] };
    expect(liste.uyeler.some((u) => u.ikiAdim)).toBe(true);
    const sifirla = await kontrol(new Request(url, { method: 'POST', body: '{}' }), url, 'kontrol/uye-iki-adim', deps);
    expect(sifirla.status).toBe(403);
    const ikiDeps = { redis: async () => null, oturum: async () => null, demo: true, anahtarlar: [SECRET], uye: async () => null, uyeYaz: async () => false, parolaTutar: () => false, ip: 'yok', sifirlamaAcik: () => false };
    const durum = await ikiAdim(new Request(url), 'uzaktan/iki-adim', ikiDeps);
    expect(await durum.json()).toEqual({ acik: false, sifirlama: false, demo: true });
    expect((await ikiAdim(new Request(url, { method: 'POST', body: '{}' }), 'uzaktan/iki-adim/baslat', ikiDeps)).status).toBe(403);
  });
});

describe('sır sızmaz', () => {
  it('sır yalnız açma yanıtında; öteki yanıtlarda ve Redis’te açık sır yok', async () => {
    const r = await call<{ anahtar: string }>('POST', 'uzaktan/iki-adim/baslat', { token: managerToken, body: { parola: MANAGER_PASSWORD }, ip: '10.8.0.1' });
    const anahtar = r.body.anahtar;
    const { base32Coz } = await mod();
    const sir = base32Coz(anahtar)!;
    await call('POST', 'uzaktan/iki-adim/onayla', { token: managerToken, body: { kod: await kod(sir) }, ip: '10.8.0.1' });
    try {
      const yanitlar = seen.filter((s) => !(s.path === 'uzaktan/iki-adim/baslat' && s.text.includes(anahtar)));
      expect(seen.filter((s) => s.text.includes(anahtar))).toHaveLength(1);
      for (const s of yanitlar) {
        expect(s.text, s.path).not.toContain(anahtar);
        expect(s.text, s.path).not.toContain(sir.toString('hex'));
      }
      for (const [k, v] of store) {
        expect(v, k).not.toContain(anahtar);
        expect(v, k).not.toContain(sir.toString('hex'));
        expect(v, k).not.toContain(sir.toString('base64url'));
      }
    } finally {
      await sirSil(MANAGER);
    }
  });
});

describe('kod tahmini üye başına sınırlı ve kullanılan adım atomik', () => {
  const SIR = Buffer.from('ikinci-sinir-sirri-20');
  const denemeKey = (e: string) => `${REDIS_ONEKI}totp-deneme:${e}`;
  const SINIR = { error: 'Çok fazla deneme; 15 dakika sonra yeniden deneyin', code: 'rate_limited' };
  afterEach(async () => {
    for (const e of [OWNER, MANAGER]) if (kayit(e).t) await sirSil(e);
  });

  it('5 yanlış koddan sonra doğru kod da 429 (IP değişse ve araya aynı IP’den başarılı giriş girse de); başka üye etkilenmez', async () => {
    await sirYaz(MANAGER, SIR);
    const dogru = await kod(SIR);
    const pencere = await Promise.all([-1, 0, 1].map((d) => kod(SIR, Date.now(), d)));
    const yanlis = ['000000', '111111', '222222', '333333'].find((k) => !pencere.includes(k))!;
    for (let i = 0; i < 5; i++) {
      // İçerideki biri kendi başarılı girişiyle IP sayacını siler, sonra başkasının kodunu dener
      expect((await giris(OWNER, PASSWORD, {}, '10.7.0.1')).status).toBe(200);
      const r = await giris(MANAGER, MANAGER_PASSWORD, { kod: yanlis }, '10.7.0.1');
      expect([r.status, r.body.code]).toEqual([401, 'bad_totp']);
    }
    for (const ip of ['10.7.0.1', '10.7.0.2']) {
      const r = await giris(MANAGER, MANAGER_PASSWORD, { kod: dogru }, ip);
      expect([r.status, r.body]).toEqual([429, SINIR]);
    }
    // Kodsuz istek de 429 (ikinci adım kilitli)
    expect((await giris(MANAGER, MANAGER_PASSWORD, {}, '10.7.0.3')).status).toBe(429);
    // Başka üyenin iki adımı etkilenmez
    await sirYaz(OWNER, SIR);
    expect((await giris(OWNER, PASSWORD, { kod: dogru }, '10.7.0.4')).status).toBe(200);
  });

  it('sayaç yalnız üyenin kendi doğru koduyla silinir; yanlış parola ve kodsuz istek saymaz', async () => {
    await sirYaz(MANAGER, SIR);
    const dogru = await kod(SIR);
    const yanlis = dogru === '000000' ? '111111' : '000000';
    for (let i = 0; i < 4; i++) expect((await giris(MANAGER, MANAGER_PASSWORD, { kod: yanlis }, `10.7.1.${i}`)).status).toBe(401);
    expect((await giris(MANAGER, 'yanlis-parola-1', { kod: yanlis }, '10.7.1.9')).status).toBe(401);
    expect((await giris(MANAGER, MANAGER_PASSWORD, {}, '10.7.1.9')).body.code).toBe('totp_required');
    expect(store.get(denemeKey(MANAGER))).toBe('4');
    expect((await giris(MANAGER, MANAGER_PASSWORD, { kod: dogru }, '10.7.1.8')).status).toBe(200);
    expect(store.has(denemeKey(MANAGER))).toBe(false);
  });

  it('Hesabım: onayla ve kapat da aynı sayaçla sınırlı', async () => {
    const yanlisi = (dogru: string) => (dogru === '000000' ? '111111' : '000000');
    const bas = await call<{ anahtar: string }>('POST', 'uzaktan/iki-adim/baslat', { token: managerToken, body: { parola: MANAGER_PASSWORD }, ip: '10.7.2.1' });
    expect(bas.status).toBe(200);
    const { base32Coz } = await mod();
    const sir = base32Coz(bas.body.anahtar)!;
    const dogru = await kod(sir);
    for (let i = 0; i < 5; i++) expect((await call('POST', 'uzaktan/iki-adim/onayla', { token: managerToken, body: { kod: yanlisi(dogru) }, ip: `10.7.3.${i}` })).body.code).toBe('bad_totp');
    const kilit = await call('POST', 'uzaktan/iki-adim/onayla', { token: managerToken, body: { kod: dogru }, ip: '10.7.3.9' });
    expect([kilit.status, kilit.body]).toEqual([429, SINIR]);
    store.delete(denemeKey(MANAGER));
    expect((await call('POST', 'uzaktan/iki-adim/onayla', { token: managerToken, body: { kod: dogru }, ip: '10.7.4.1' })).status).toBe(200);
    for (let i = 0; i < 5; i++)
      expect((await call('POST', 'uzaktan/iki-adim/kapat', { token: managerToken, body: { parola: MANAGER_PASSWORD, kod: yanlisi(dogru) }, ip: `10.7.5.${i}` })).body.code).toBe('bad_totp');
    const kapat = await call('POST', 'uzaktan/iki-adim/kapat', { token: managerToken, body: { parola: MANAGER_PASSWORD, kod: await kod(sir, Date.now(), 1) }, ip: '10.7.5.9' });
    expect([kapat.status, kapat.body]).toEqual([429, SINIR]);
    expect(kayit(MANAGER).t).toBeTruthy();
  });

  it('aynı kodla eşzamanlı iki giriş: yalnız biri geçer (önceki adım kayıtlıyken de)', async () => {
    await sirYaz(MANAGER, SIR);
    const { adimOf } = await mod();
    // Önceki kodun adımı kayıtlı: koşul "kayıtlıdan büyük mü" sorusuna düşer
    store.set(`${REDIS_ONEKI}totp:${MANAGER}`, String(adimOf(Date.now()) - 1));
    const dogru = await kod(SIR);
    const sonuclar = await Promise.all([giris(MANAGER, MANAGER_PASSWORD, { kod: dogru }, '10.7.6.1'), giris(MANAGER, MANAGER_PASSWORD, { kod: dogru }, '10.7.6.2')]);
    expect(sonuclar.map((r) => r.status).sort()).toEqual([200, 401]);
    // Hiç kayıt yokken de
    store.delete(`${REDIS_ONEKI}totp:${MANAGER}`);
    const sonra = await kod(SIR, Date.now(), 1);
    const iki = await Promise.all([giris(MANAGER, MANAGER_PASSWORD, { kod: sonra }, '10.7.6.3'), giris(MANAGER, MANAGER_PASSWORD, { kod: sonra }, '10.7.6.4')]);
    expect(iki.map((r) => r.status).sort()).toEqual([200, 401]);
  });
});
