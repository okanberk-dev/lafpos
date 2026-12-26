import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { REDIS_ONEKI, VERCEL_ALANI } from '@shared/eski-adlar';
import type { SubeProfili } from '@shared/profil';
import { upstashCommand } from './fake-upstash';

/**
 * AsilPOS Uzaktan'da hesabın dili (docs/07-UZAKTAN-ERISIM.md "Ekran dili"): üye kaydındaki `dil` (api/_kontrol.ts
 * `UyeKaydi`), girişte ve `auth/me`'de yalnız seçiliyse gelir, `POST uzaktan/dil` yalnız üyenin kendi kaydına yazar.
 * Ekranda hesabın dili seçili şubeninkinden önce gelir; giriş sayfasındaki TR | EN (`asilpos.pref.uzaktanDil`) üyenin
 * oturumuna geçmez. Dil seçmemiş üyede yanıtlar ve ekran bugünkü gibi (tests/uzaktan-dil.test.ts)
 */
const SECRET = 'd'.repeat(40);
const OWNER = 'sahip@ornek.test';
const INVITE = 'DILD-IL22-2026';
const PASSWORD = 'hesap-dili-parola-2026';
const store = new Map<string, string>();
const raw: (string | number)[][] = [];
const ENV = ['ASILPOS_CLOUD_SECRET', 'ASILPOS_UYE_EPOSTA', 'ASILPOS_UYE_DAVET', 'KV_REST_API_URL', 'KV_REST_API_TOKEN', 'ASILPOS_UZAKTAN_DEMO', 'ASILPOS_UZAKTAN_PAROLA', 'ASILPOS_UZAKTAN_PAROLA_GEREKLI'];
const ORTAM = { ASILPOS_CLOUD_SECRET: SECRET, ASILPOS_UYE_EPOSTA: OWNER, ASILPOS_UYE_DAVET: INVITE, KV_REST_API_URL: 'https://redis.test', KV_REST_API_TOKEN: 't', ASILPOS_UZAKTAN_DEMO: '0' };
const saved: Record<string, string | undefined> = {};
const uyeKey = (e: string) => `${REDIS_ONEKI}uye:${e}`;
const kayit = (e: string) => JSON.parse(store.get(uyeKey(e))!) as Record<string, unknown>;

async function call<T = Record<string, unknown>>(method: 'GET' | 'POST', path: string, opts: { body?: unknown; token?: string } = {}): Promise<{ status: number; body: T }> {
  const { GET, POST } = await import('../api/uzaktan');
  const headers: Record<string, string> = { 'x-forwarded-for': `10.3.0.${raw.length % 250}` };
  if (opts.token) headers.authorization = `Bearer ${opts.token}`;
  const req = new Request(`https://${VERCEL_ALANI}/api/uzaktan?yol=${path}`, { method, headers, body: method === 'POST' ? JSON.stringify(opts.body ?? {}) : undefined });
  const res = await (method === 'GET' ? GET(req) : POST(req));
  return { status: res.status, body: (await res.json()) as T };
}
const ortam = (degerler: Record<string, string>) => {
  for (const k of ENV) delete process.env[k];
  Object.assign(process.env, degerler);
};

beforeAll(() => {
  for (const k of ENV) saved[k] = process.env[k];
  ortam(ORTAM);
});
afterAll(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.resetModules();
  for (const k of ENV) saved[k] === undefined ? delete process.env[k] : (process.env[k] = saved[k]);
});

describe('bulut: üyenin dili', () => {
  let token = '';
  beforeAll(async () => {
    vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
      if (String(input instanceof Request ? input.url : input) !== 'https://redis.test') return new Response('yok', { status: 404 });
      const cmd = JSON.parse(String(init!.body)) as (string | number)[];
      raw.push(cmd);
      return new Response(JSON.stringify({ result: upstashCommand(store, cmd.map(String)) }));
    });
    const made = await call<{ token: string }>('POST', 'uzaktan/uye', { body: { eposta: OWNER, parola: PASSWORD, davet: INVITE } });
    expect(made.status).toBe(200);
    token = made.body.token;
  });
  beforeEach(() => ortam(ORTAM));

  const me = async () => (await call('GET', 'auth/me', { token })).body;
  const gir = async () => (await call<{ token: string; me: Record<string, unknown> }>('POST', 'uzaktan/giris', { body: { eposta: OWNER, parola: PASSWORD } })).body;

  it('dil seçmemiş üyede kayıt, giriş ve auth/me yanıtında alan yok', async () => {
    expect(Object.keys(kayit(OWNER))).toEqual(['h', 'at']);
    expect('dil' in (await me())).toBe(false);
    expect((await gir()).me).toEqual(await me());
  });

  it('kendi dilini yazar; sonraki auth/me ve giriş onu taşır; null siler, kaydın kalanı değişmez', async () => {
    const once = kayit(OWNER);
    const bos = await me();
    raw.length = 0;
    const r = await call('POST', 'uzaktan/dil', { token, body: { dil: 'en' } });
    expect(r).toEqual({ status: 200, body: { ...bos, dil: 'en' } });
    // Yalnız okunduğu gibi duran kayda yazılır: bu arada değişen ya da kaldırılan üyenin eski hâli geri gelmez
    expect(raw.filter((c) => c[0] === 'SET')).toEqual([]);
    expect(raw.filter((c) => c[0] === 'EVAL').map((c) => c.slice(2))).toEqual([[1, uyeKey(OWNER), JSON.stringify(once), JSON.stringify({ ...once, dil: 'en' })]]);
    expect((await me()).dil).toBe('en');
    expect((await gir()).me.dil).toBe('en');
    // Önbellekteki eski kayıt başka örnekte olsa da auth/me kaydı yeniden okur
    store.set(uyeKey(OWNER), JSON.stringify({ ...once, dil: 'tr' }));
    expect((await me()).dil).toBe('tr');
    expect((await call('POST', 'uzaktan/dil', { token, body: { dil: null } })).body).toEqual(bos);
    expect(kayit(OWNER)).toEqual(once);
  });

  it('bozuk kayıttaki dil yok sayılır; bozuk gövde yazılmaz; oturumsuz istek 401', async () => {
    const once = kayit(OWNER);
    store.set(uyeKey(OWNER), JSON.stringify({ ...once, dil: 'de' }));
    expect('dil' in (await me())).toBe(false);
    store.set(uyeKey(OWNER), JSON.stringify(once));
    for (const body of [{}, { dil: 'de' }, { dil: 'en', eposta: 'baska@ornek.test' }, { dil: 1 }]) expect((await call('POST', 'uzaktan/dil', { token, body })).status, JSON.stringify(body)).toBe(400);
    expect((await call('POST', 'uzaktan/dil', { body: { dil: 'en' } })).status).toBe(401);
    expect((await call('GET', 'uzaktan/dil', { token })).status).toBe(404);
    expect(kayit(OWNER)).toEqual(once);
  });

  it('aynı kodun başka anlamı `kural` ile gelir; İngilizce ileti ondan kurulur', async () => {
    const { hataCevirisi } = await import('../src/lib/api');
    const ileti = (r: { status: number; body: Record<string, unknown> }) => hataCevirisi(String(r.body.code), r.status, r.body, 'en');
    const davet = await call('POST', 'uzaktan/uye', { body: { eposta: 'yok@ornek.test', parola: PASSWORD, davet: 'AAAA-BBBB-CCCC' } });
    expect(davet).toMatchObject({ status: 403, body: { error: 'E-posta ya da davet kodu yanlış', code: 'not_allowed', kural: 'davet' } });
    expect(ileti(davet)).toBe('Wrong email or invite code');
    expect(ileti(await call('POST', 'uzaktan/giris', { body: { eposta: OWNER, parola: 'yanlis-parola-1' } }))).toBe('Wrong email or password');
    expect(ileti(await call('POST', 'uzaktan/uye', { body: { eposta: OWNER, parola: PASSWORD, davet: INVITE } }))).toBe('This membership already exists; sign in with your email and password');
    expect(ileti(await call('POST', 'uzaktan/iki-adim/baslat', { token, body: { parola: 'yanlis' } }))).toBe('Wrong password');
    expect(ileti(await call('POST', 'kontrol/uye-rol', { token, body: { eposta: 'yok@ornek.test', rol: 'izleyici' } }))).toBe('This email isn’t on the panel');
    // Deneme sınırı süresini yanıtta taşımaz: iletisini ekran kurar, Türkçesi sunucununkiyle aynı
    const { uyeHatasi } = await import('../src/lib/uyeHatasi');
    const { ApiError } = await import('../src/lib/api');
    const sinir = new ApiError(429, 'Çok fazla deneme; 15 dakika sonra yeniden deneyin', 'rate_limited', {});
    expect(uyeHatasi(sinir, 'tr')).toBe(sinir.message);
    expect(uyeHatasi(sinir, 'en')).toBe('Too many attempts; try again in 15 minutes');
    // Kurulumda davet kodu yokken: ortamdaki sahip ve davetsiz kişi aynı yanıtı alır, ileti yine sayfanın dilinde
    delete process.env.ASILPOS_UYE_DAVET;
    const kurulmamis = await Promise.all([OWNER, 'yok@ornek.test'].map((eposta) => call('POST', 'uzaktan/uye', { body: { eposta, parola: PASSWORD, davet: 'AAAA-BBBB-CCCC' } })));
    expect(kurulmamis[0]).toEqual(kurulmamis[1]);
    expect(kurulmamis[0]).toMatchObject({ status: 503, body: { error: 'Üyelik davet kodu tanımlı değil (ASILPOS_UYE_DAVET)', code: 'not_configured' } });
    expect(ileti(kurulmamis[0]!)).toBe('Membership invites aren’t set up yet (ASILPOS_UYE_DAVET); ask the panel owner');
    // Türkçe ekranda sunucunun kendi iletisi
    expect(hataCevirisi('not_allowed', 403, davet.body, 'tr')).toBeNull();
  });

  it('salt okunur kapısı öteki yazımlarda aynen durur', async () => {
    expect(await call('POST', 'auth/me/dil', { token, body: { dil: 'en' } })).toMatchObject({ status: 403, body: { code: 'remote_readonly' } });
  });

  it('davette seçilen dil kişinin kaydına geçer; seçilmediyse davet ve kayıt bugünkü gibi', async () => {
    const davetli = async (eposta: string, ek: Record<string, unknown>) => {
      const d = await call<{ kod: string }>('POST', 'kontrol/uye', { token, body: { eposta, rol: 'yonetici', subeler: null, ...ek } });
      expect(d.status).toBe(200);
      const davet = JSON.parse(store.get(`${REDIS_ONEKI}uye-davet:${eposta}`)!) as Record<string, unknown>;
      const r = await call<{ token: string; me: Record<string, unknown> }>('POST', 'uzaktan/uye', { body: { eposta, parola: PASSWORD, davet: d.body.kod } });
      expect(r.status).toBe(200);
      return { davet, me: r.body.me, token: r.body.token };
    };
    const bir = await davetli('bir@ornek.test', {});
    expect(Object.keys(bir.davet)).toEqual(['kod', 'rol', 'at', 'kim']);
    expect(Object.keys(kayit('bir@ornek.test'))).toEqual(['h', 'at', 'rol']);
    expect('dil' in bir.me).toBe(false);
    const iki = await davetli('iki@ornek.test', { dil: 'en' });
    expect(iki.davet.dil).toBe('en');
    expect(kayit('iki@ornek.test').dil).toBe('en');
    expect(iki.me.dil).toBe('en');
    // Yeni kod: satır davetin dilini söyler; dilden söz etmeyen istek onu korur, "Seçilmedi" kaldırır
    const davet = async (ek: Record<string, unknown>) => {
      expect((await call('POST', 'kontrol/uye', { token, body: { eposta: 'dort@ornek.test', rol: 'yonetici', subeler: null, ...ek } })).status).toBe(200);
      const satir = (await call<{ uyeler: { eposta: string; dil?: string }[] }>('GET', 'kontrol/uyeler', { token })).body.uyeler.find((u) => u.eposta === 'dort@ornek.test')!;
      return satir.dil;
    };
    expect(await davet({ dil: 'en' })).toBe('en');
    expect(await davet({})).toBe('en');
    expect(await davet({ dil: null })).toBeUndefined();
    expect((await call('POST', 'kontrol/uye-sil', { token, body: { eposta: 'dort@ornek.test' } })).status).toBe(200);
    // Rol değişimi ve iki adımın sıfırlanması dili düşürmez
    expect((await call('POST', 'kontrol/uye-rol', { token, body: { eposta: 'iki@ornek.test', rol: 'izleyici' } })).status).toBe(200);
    expect(kayit('iki@ornek.test')).toMatchObject({ rol: 'izleyici', dil: 'en' });
    // İzleyici de kendi dilini seçer (yetki değil, kendi hesabı)
    expect((await call('POST', 'uzaktan/dil', { token: iki.token, body: { dil: 'tr' } })).status).toBe(200);
    expect(kayit('iki@ornek.test').dil).toBe('tr');
    expect((await call('POST', 'kontrol/uye', { token, body: { eposta: 'uc@ornek.test', rol: 'yonetici', subeler: null, dil: 'de' } })).status).toBe(400);
  });

  it('kapsamı tek şube olan üyede `tekSube`: girişte, auth/me’de ve dil yazınca; sahipte, sınırsız, çok şubeli ve şubesiz üyede alan yok', async () => {
    const h = kayit(OWNER).h;
    const KAPSAMLAR: [string, object, boolean][] = [
      ['tek@ornek.test', { rol: 'yonetici', subeler: ['sahil'] }, true],
      ['iki-sube@ornek.test', { rol: 'yonetici', subeler: ['sahil', 'liman'] }, false],
      ['subesiz@ornek.test', { rol: 'izleyici', subeler: [] }, false],
      ['hepsi@ornek.test', { rol: 'yonetici' }, false],
      // Sahip sınırlanmaz: kaydında şube dursa da
      [OWNER, { subeler: ['sahil'] }, false],
    ];
    const eskiSahip = store.get(uyeKey(OWNER))!;
    const bos = await me();
    for (const [eposta, alanlar, tek] of KAPSAMLAR) {
      store.set(uyeKey(eposta), JSON.stringify({ h, at: 1, ...alanlar }));
      const beklenen = tek ? { ...bos, tekSube: true } : bos;
      const g = await call<{ token: string; me: Record<string, unknown> }>('POST', 'uzaktan/giris', { body: { eposta, parola: PASSWORD } });
      expect(g.body.me, eposta).toEqual(beklenen);
      expect((await call('GET', 'auth/me', { token: g.body.token })).body, eposta).toEqual(beklenen);
      expect((await call('POST', 'uzaktan/dil', { token: g.body.token, body: { dil: 'en' } })).body, eposta).toEqual({ ...beklenen, dil: 'en' });
    }
    store.set(uyeKey(OWNER), eskiSahip);
  });

  it('ortak parolalı oturumda hesap yok: yazılmaz (403); örnek görünümde yazmadan döner', async () => {
    ortam({ ASILPOS_CLOUD_SECRET: SECRET, KV_REST_API_URL: 'https://redis.test', KV_REST_API_TOKEN: 't', ASILPOS_UZAKTAN_DEMO: '0', ASILPOS_UZAKTAN_PAROLA: 'ortak-parola-2026', ASILPOS_UZAKTAN_PAROLA_GEREKLI: '1' });
    const ortak = await call<{ token: string }>('POST', 'uzaktan/giris', { body: { parola: 'ortak-parola-2026' } });
    expect(ortak.status).toBe(200);
    expect(await call('POST', 'uzaktan/dil', { token: ortak.body.token, body: { dil: 'en' } })).toMatchObject({ status: 403, body: { code: 'uye_gerekli' } });

    ortam({});
    const demo = await call<{ token: string }>('POST', 'uzaktan/giris', { body: {} });
    expect(demo.status).toBe(200);
    raw.length = 0;
    expect((await call('POST', 'uzaktan/dil', { token: demo.body.token, body: { dil: 'en' } })).body.dil).toBe('en');
    expect(raw).toEqual([]);
  });
});

const KENYA = '0a1b2c3d4e5f6a7b8c9d0e1f';
const KE_MAGAZA = { v: 1, ulke: 'KE', isTuru: 'perakende', paraBirimi: 'KES', yerel: 'en-KE', kesir: 0, dil: 'en', vergi: { varsayilan: 'B', kodlar: [{ kod: 'B', oran: 16 }] }, ozellikler: [] } as unknown as SubeProfili;
const UYE_JETONU = `1.x~${Buffer.from(OWNER).toString('base64url')}.y`;
const ORTAK_JETON = '1.x.y';

describe('ekran: hesabın dili', () => {
  type Dil = typeof import('../src/lib/dil');
  type Auth = typeof import('../src/lib/auth');
  let dil: Dil;
  let auth: Auth;
  let remote: typeof import('../src/lib/remote');
  let sozluk: typeof import('@shared/dil');
  let teklifler: { text: string; action?: { run: () => void } }[];
  let depo: Map<string, string>;
  let html: { lang: string };
  let sunucuMe: Record<string, unknown>;
  let istekler: { yol: string; govde: unknown }[];

  beforeAll(async () => {
    depo = new Map();
    html = { lang: 'tr' };
    vi.stubGlobal('localStorage', { getItem: (k: string) => depo.get(k) ?? null, setItem: (k: string, v: string) => void depo.set(k, v), removeItem: (k: string) => void depo.delete(k) });
    vi.stubGlobal('document', { documentElement: html, title: 'AsilPOS' });
    vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
      const yol = String(input);
      const govde = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : undefined;
      istekler.push({ yol, govde });
      if (yol === '/api/uzaktan/dil') {
        const { dil: _d, ...kalan } = sunucuMe;
        sunucuMe = govde!.dil ? { ...kalan, dil: govde!.dil } : kalan;
      } else expect(yol).toBe('/api/auth/me');
      return new Response(JSON.stringify(sunucuMe), { status: 200 });
    });
    vi.stubEnv('VITE_ASILPOS_UZAKTAN', '1');
    vi.resetModules();
    remote = await import('../src/lib/remote');
    dil = await import('../src/lib/dil');
    auth = await import('../src/lib/auth');
    sozluk = await import('@shared/dil');
    const { useToasts } = await import('../src/lib/toastStore');
    useToasts.setState({ push: ((x: (typeof teklifler)[number]) => teklifler.push(x)) as never });
  });
  beforeEach(() => {
    depo.clear();
    teklifler = [];
    istekler = [];
    sunucuMe = { id: 'uzaktan', name: 'Patron (uzaktan)', role: 'patron', permissions: [] };
    remote.chooseShop(null);
    auth.useAuth.getState().clear();
    dil.initDil();
  });
  const ekran = () => ({ ekran: dil.useDil.getState().dil, t: sozluk.etkinDil(), lang: html.lang, hesap: dil.useDil.getState().hesap });
  const hepsi = (d: 'tr' | 'en', hesap = d) => ({ ekran: d, t: d, lang: d, hesap });
  const gir = async (jeton: string) => {
    depo.set('asilpos.token', jeton);
    await auth.useAuth.getState().init();
    auth.girisTeklifiniGoster();
  };
  const kenya = () => {
    remote.chooseShop(KENYA);
    dil.uzaktanDiliniKur(KE_MAGAZA);
  };

  it('dili olan üye her şubede ve "Tümü"de kendi dilinde; oturum kapanınca giriş sayfası Türkçe', async () => {
    sunucuMe.dil = 'en';
    await gir(UYE_JETONU);
    expect(ekran()).toEqual(hepsi('en'));
    dil.uzaktanDiliniKur(null);
    expect(ekran()).toEqual(hepsi('en'));
    auth.useAuth.getState().clear();
    expect(ekran()).toEqual(hepsi('tr'));
    // Türkçe seçen üye İngilizce mağazada da Türkçe görür
    sunucuMe.dil = 'tr';
    await gir(UYE_JETONU);
    kenya();
    expect(ekran()).toEqual(hepsi('tr'));
  });

  it('dil seçmemiş üye bugünkü gibi: mağaza şubesinin dili ekranda, hesap ekranları Türkçe', async () => {
    await gir(UYE_JETONU);
    expect(ekran()).toEqual(hepsi('tr'));
    kenya();
    expect(ekran()).toEqual(hepsi('en', 'tr'));
    dil.uzaktanDiliniKur(null);
    expect(ekran()).toEqual(hepsi('tr'));
    expect([...depo.keys()].filter((k) => k.includes('pref'))).toEqual([]);
  });

  it('tek şubeyle sınırlı üye dil seçmediyse hesap ekranları da şubenin dilinde; seçtiyse kendi dili; sonraki kişiye geçmez', async () => {
    sunucuMe.tekSube = true;
    await gir(UYE_JETONU);
    expect(ekran()).toEqual(hepsi('tr'));
    kenya();
    expect(ekran()).toEqual(hepsi('en'));
    // Profilsiz (Türkçe) şube: bugünkü gibi
    dil.uzaktanDiliniKur(null);
    expect(ekran()).toEqual(hepsi('tr'));
    kenya();
    await auth.useAuth.getState().dilSec('tr');
    expect(ekran()).toEqual(hepsi('tr'));
    // Sonraki kişi tek şubeli değil: hesap ekranı Türkçe
    auth.useAuth.getState().clear();
    sunucuMe = { id: 'uzaktan', name: 'Patron (uzaktan)', role: 'patron', permissions: [] };
    await gir(UYE_JETONU);
    kenya();
    expect(ekran()).toEqual(hepsi('en', 'tr'));
  });

  it('Hesabım’daki seçim hesaba yazılır ve hemen uygulanır; kasanın ucuna gidilmez', async () => {
    await gir(UYE_JETONU);
    istekler = [];
    await auth.useAuth.getState().dilSec('en');
    expect(istekler).toEqual([{ yol: '/api/uzaktan/dil', govde: { dil: 'en' } }]);
    expect(ekran()).toEqual(hepsi('en'));
    expect(auth.useAuth.getState().me?.dil).toBe('en');
    expect([...depo.keys()].filter((k) => k.includes('pref'))).toEqual([]);
  });

  it('giriş sayfasının TR | EN’i yalnız o sayfayı çevirir; üyenin oturumuna geçmez, bir kez sorulur', async () => {
    dil.girisDiliniSec('en');
    expect([...depo.keys()].filter((k) => k.includes('pref'))).toEqual(['asilpos.pref.uzaktanDil']);
    expect(ekran()).toEqual(hepsi('en'));
    await gir(UYE_JETONU);
    expect(ekran()).toEqual(hepsi('tr'));
    expect(teklifler.map((x) => x.text)).toEqual(['Use English for your account?']);
    // Sonraki kişi: giriş sayfası yine İngilizce, oturumu değil; teklif yok
    auth.useAuth.getState().clear();
    expect(ekran()).toEqual(hepsi('en'));
    teklifler = [];
    await gir(UYE_JETONU);
    expect(ekran()).toEqual(hepsi('tr'));
    expect(teklifler).toEqual([]);
  });

  it('teklifi kabul eden üyenin dili hesabına yazılır', async () => {
    dil.girisDiliniSec('en');
    await gir(UYE_JETONU);
    teklifler[0]!.action!.run();
    await vi.waitFor(() => expect(sunucuMe.dil).toBe('en'));
    await vi.waitFor(() => expect(ekran()).toEqual(hepsi('en')));
  });

  it('yanlış parolanın 401’i girişteki seçimi unutturmaz: doğru girişten sonra yine sorulur', async () => {
    dil.girisDiliniSec('en');
    auth.useAuth.getState().clear();
    expect(ekran()).toEqual(hepsi('en'));
    await gir(UYE_JETONU);
    expect(teklifler).toHaveLength(1);
  });

  it('kendi dili olan üyeye sorulmaz', async () => {
    dil.girisDiliniSec('en');
    sunucuMe.dil = 'tr';
    await gir(UYE_JETONU);
    expect(ekran()).toEqual(hepsi('tr'));
    expect(teklifler).toEqual([]);
  });

  it('ortak parolada kişi yok: cihazın giriş dili oturumda da geçer, sonra şubeninki; sorulmaz', async () => {
    await gir(ORTAK_JETON);
    kenya();
    expect(ekran()).toEqual(hepsi('en', 'tr'));
    auth.useAuth.getState().clear();
    dil.girisDiliniSec('tr');
    await gir(ORTAK_JETON);
    kenya();
    expect(ekran()).toEqual(hepsi('tr'));
    auth.useAuth.getState().clear();
    dil.girisDiliniSec('en');
    await gir(ORTAK_JETON);
    expect(ekran()).toEqual(hepsi('en'));
    expect(teklifler).toEqual([]);
  });

  it('kasanın anahtarları (`dil`, `girisDili`, `subeDili`) Uzaktan’da okunmaz', () => {
    for (const k of ['dil', 'girisDili', 'subeDili']) depo.set(`asilpos.pref.${k}`, '"en"');
    dil.initDil();
    expect(ekran()).toEqual(hepsi('tr'));
  });
});
