import { createHmac } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { imzaMetni, type KomutKaydi, komutDogrula, type KomutSonucu } from '@shared/kontrol';
import { REDIS_ONEKI, UYGULAMA_ZIP_ONEKI } from '@shared/eski-adlar';
import { type Harness, startApp } from './harness';

/**
 * Önceki sürüme bilinçli dönüş (GERİ1), kasa ve Merkez uçtan uca: kasadaki liste ve denetimler, reddedilen dallar (Windows
 * kurulumu değil, veritabanı uyumsuz, yedek alınamadı, gün açık), dönüşün kendisi (yedek, sabitleme, denetim kaydı, Merkez
 * sabitlemeyi alınca güncelleyiciye istek), sabitken güncelleme yok, sabitlemeyi bilmeyen eski sürümü Merkez'in tutması,
 * Uzaktan'dan sabitlemeyi kaldırmak ve `surum.donus` komutu. Kasa gerçek bulut işleyicisiyle (api/uzaktan.ts) konuşur;
 * Upstash yerine bellekte sahte Redis. Kasanın kurulu derlemesi taklit (git ile çalışan sunucuda derleme numarası yok)
 */
const KURULU = 1_796_200_000;
const HEDEF = 1_796_100_000;
const ESKI = 1_796_000_000;
vi.mock('../server/lib/surum', async (importOriginal) => {
  const m = await importOriginal<typeof import('../server/lib/surum')>();
  return { ...m, installedVersion: () => ({ version: '0.5.0', build: KURULU, commit: 'abc1234' }) };
});

const CLOUD = 'https://geri1.test';
const SECRET = 'g'.repeat(40);
const PASSWORD = 'geri1-parola-123';
const store = new Map<string, string>();
const sets = new Map<string, Set<string>>();
let h: Harness;
let liste: unknown = null;

const journal = JSON.parse(readFileSync(new URL('../drizzle/meta/_journal.json', import.meta.url), 'utf8')).entries as { when: number; tag: string }[];
const son = journal.at(-1)!;
const onceki = journal.at(-2)!;

async function redisCmd(cmd: string, key: string, rest: string[]): Promise<unknown> {
  if (cmd === 'GET') return store.get(key) ?? null;
  if (cmd === 'MGET') return [key, ...rest].map((k) => store.get(k) ?? null);
  if (cmd === 'SET') {
    if (rest.includes('NX') && store.has(key)) return null;
    store.set(key, rest[0]!);
    return 'OK';
  }
  if (cmd === 'SADD') {
    const s = sets.get(key) ?? new Set();
    rest.forEach((x) => s.add(x));
    sets.set(key, s);
    return 1;
  }
  if (cmd === 'SMEMBERS') return [...(sets.get(key) ?? [])];
  if (cmd === 'INCR') {
    store.set(key, String(Number(store.get(key) ?? 0) + 1));
    return Number(store.get(key));
  }
  if (cmd === 'DEL') return store.delete(key) ? 1 : 0;
  return 1;
}

const api = () => import('../api/uzaktan');

/** Kanalın listesi: kurulu, hedef (son göçü biliyor) ve eski (son göçten öncekini biliyor; son göç uyumsuz işaretli) */
function kanalListesi(sonUyumlu: boolean) {
  const m = (build: number, version: string, goc: { when: number; tag: string }) => ({
    v: 1,
    build,
    version,
    date: new Date(build * 1000).toISOString(),
    not: `Sürüm ${version}`,
    app: { file: `${UYGULAMA_ZIP_ONEKI}${build}.zip`, sha256: 'a'.repeat(64), size: 10 },
    menuKipleri: ['site', 'karma', 'panel'],
    menuKipSeviyesi: 1,
    goc: { son: goc.when, ad: goc.tag },
    ozet: ['Bir madde'],
    node: { version: '24.22.3', abi: '137', sha256: 'a'.repeat(64) },
    sqlite: { version: '12.11.1', sha256: 'a'.repeat(64) },
  });
  return {
    v: 1,
    surumler: [m(KURULU, '0.5.0', son), m(HEDEF, '0.4.1', son), m(ESKI, '0.4.0', onceki)],
    gocler: journal.map((e) => ({ when: e.when, ad: e.tag, ileriUyumlu: e === son ? sonUyumlu : true, neden: e === son && !sonUyumlu ? 'silme' : null })),
  };
}

beforeAll(async () => {
  h = await startApp({ ASILPOS_GUNCELLEME_KANAL: `${CLOUD}/guncelleme/surum.json` });
  Object.assign(process.env, { ASILPOS_CLOUD_SECRET: SECRET, ASILPOS_UZAKTAN_PAROLA: PASSWORD, ASILPOS_UZAKTAN_PAROLA_GEREKLI: '1', KV_REST_API_URL: 'https://redis.test', KV_REST_API_TOKEN: 't', ASILPOS_UZAKTAN_DEMO: '0' });
  const { env } = await import('../server/env');
  Object.assign(env, { merkezUrl: CLOUD, cloudSecret: SECRET });
  liste = kanalListesi(false);
  const realFetch = globalThis.fetch;
  vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url === 'https://redis.test') {
      const [cmd, key, ...rest] = JSON.parse(String(init!.body)) as string[];
      return new Response(JSON.stringify({ result: await redisCmd(cmd!, key!, rest) }), { status: 200 });
    }
    if (url === `${CLOUD}/guncelleme/surum.json`) return Response.json({ v: 1, version: '0.5.0', build: KURULU, date: '2026-12-01T10:00:00.000Z', menuKipleri: ['site', 'karma', 'panel'], menuKipSeviyesi: 1 });
    if (url === `${CLOUD}/guncelleme/surumler.json`) return liste ? Response.json(liste) : new Response('yok', { status: 404 });
    if (url.startsWith(`${CLOUD}/api/`)) {
      const { GET, POST } = await api();
      const path = new URL(url).pathname.replace(/^\/api\//, '');
      const req = new Request(`${CLOUD}/api/uzaktan?yol=${path}`, { method: init?.method ?? 'GET', headers: init?.headers, body: init?.body as string | undefined });
      return (init?.method ?? 'GET') === 'POST' ? POST(req) : GET(req);
    }
    return realFetch(input, init);
  });
}, 60_000);
afterAll(() => {
  vi.unstubAllGlobals();
  delete process.env.ASILPOS_STDIN_CONTROL;
  h.cleanup();
});

const dataDir = () => process.env.ASILPOS_DATA_DIR!;
const sabitFile = () => join(dataDir(), 'guncelleme', 'sabit.json');
const istekFile = () => join(dataDir(), 'guncelleme', 'istek.json');
const sabit = () => (existsSync(sabitFile()) ? JSON.parse(readFileSync(sabitFile(), 'utf8')) : null);
const istek = () => (existsSync(istekFile()) ? JSON.parse(readFileSync(istekFile(), 'utf8')) : null);
const unut = async () => {
  (await import('../server/sync/surum-donusu')).surumListesiniUnut();
  (await import('../api/uzaktan')).resetReleaseCache?.();
};

async function adminToken(): Promise<string> {
  const { POST } = await api();
  const res = await POST(new Request(`${CLOUD}/api/uzaktan?yol=uzaktan/giris`, { method: 'POST', body: JSON.stringify({ parola: PASSWORD }), headers: { 'x-forwarded-for': '1.1.1.1' } }));
  return ((await res.json()) as { token: string }).token;
}
async function panel<T = any>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<{ status: number; json: T }> {
  const { GET, POST } = await api();
  const req = new Request(`${CLOUD}/api/uzaktan?yol=${path}`, { method, headers: { authorization: `Bearer ${await adminToken()}` }, body: body === undefined ? undefined : JSON.stringify(body) });
  const res = await (method === 'GET' ? GET(req) : POST(req));
  return { status: res.status, json: (await res.json()) as T };
}
const nabizKaydi = async () => {
  const { identity } = await import('../server/sync/merkez');
  return JSON.parse(store.get(`${REDIS_ONEKI}merkez:durum:${identity().id}`) ?? '{}') as Record<string, any>;
};

describe('kasada önceki sürüme dönüş', () => {
  it('liste: kanalın sürümleri ve denetimleri; garson göremez, Windows kurulumu değilse dönülmez', async () => {
    expect((await h.call('garson', 'GET', '/admin/guncelleme/surumler')).status).toBe(403);
    const r = await h.ok<{ surumler: { build: number; kurulu: boolean; engel: string | null }[] }>('patron', 'GET', '/admin/guncelleme/surumler');
    expect(r.surumler.map((s) => [s.build, s.kurulu])).toEqual([[KURULU, true], [HEDEF, false], [ESKI, false]]);
    expect(r.surumler[1]!.engel).toBeNull();
    expect(r.surumler[2]!.engel).toMatch(/geri alamayacağı değişiklik var \(.*: silme\)/);
    delete process.env.ASILPOS_STDIN_CONTROL;
    expect(await h.call('patron', 'POST', '/admin/guncelleme/donus', { build: HEDEF, neden: 'deneme' })).toMatchObject({ status: 409, json: { code: 'not_installed' } });
    expect(sabit()).toBeNull();
  });

  it('veritabanı uyumsuzsa nedeniyle reddedilir; garson ve kasiyer başlatamaz; neden zorunlu', async () => {
    process.env.ASILPOS_STDIN_CONTROL = '1';
    expect(await h.call('patron', 'POST', '/admin/guncelleme/donus', { build: ESKI, neden: 'deneme' })).toMatchObject({ status: 409, json: { code: 'donus_goc', error: expect.stringMatching(/silme/) } });
    expect((await h.call('garson', 'POST', '/admin/guncelleme/donus', { build: HEDEF, neden: 'x' })).status).toBe(403);
    expect((await h.call('kasa', 'POST', '/admin/guncelleme/donus', { build: HEDEF, neden: 'x' })).status).toBe(403);
    expect((await h.call('patron', 'POST', '/admin/guncelleme/donus', { build: HEDEF, neden: ' ' })).status).toBe(422);
    expect(await h.call('patron', 'POST', '/admin/guncelleme/donus', { build: HEDEF - 5, neden: 'x' })).toMatchObject({ status: 404 });
    expect(sabit()).toBeNull();
  });

  it('yedek alınamazsa dönülmez (sabitleme ve istek yok)', async () => {
    const backups = join(dataDir(), 'backups');
    rmSync(backups, { recursive: true, force: true });
    writeFileSync(backups, 'klasör değil');
    try {
      expect(await h.call('patron', 'POST', '/admin/guncelleme/donus', { build: HEDEF, neden: 'deneme' })).toMatchObject({ status: 409, json: { code: 'donus_yedek' } });
    } finally {
      rmSync(backups, { force: true });
    }
    expect(sabit()).toBeNull();
    expect(istek()).toBeNull();
  });

  it('dönüş: yedek, sabitleme, kayıt; Merkez sabitlemeyi alınca güncelleyiciye istek; Merkez hedefi sabitlenen derleme', async () => {
    const { merkezBeat } = await import('../server/sync/merkez');
    expect(await merkezBeat()).toBe(true);
    const r = await h.ok<{ istendi: boolean; mesaj: string; sabit: { build: number } }>('mudur', 'POST', '/admin/guncelleme/donus', { build: HEDEF, neden: 'Yeni sürümde fiş sorunu' });
    expect(r).toMatchObject({ istendi: true, sabit: { build: HEDEF }, mesaj: expect.stringMatching(/0\.4\.1 \(1796100000\) sürümüne dönülüyor/) });
    expect(sabit()).toMatchObject({ build: HEDEF, surum: '0.4.1', donus: true, neden: 'Yeni sürümde fiş sorunu' });
    expect(istek()).toMatchObject({ by: 'donus', simdi: false, donus: { build: HEDEF, surum: '0.4.1' } });
    // Yedek var olan yolda (Yönetim › Yedekler'de görünür)
    const yedekler = await h.ok<{ files: { name: string }[] }>('patron', 'GET', '/admin/backups');
    expect(yedekler.files.some((f) => f.name.includes('surum-donusu-oncesi'))).toBe(true);
    const audit = await h.ok<{ action: string; message: string }[]>('patron', 'GET', '/admin/audit?limit=10');
    expect(audit.find((a) => a.message.startsWith('Önceki sürüme dönüş'))?.message).toMatch(/0\.4\.1 \(1796100000\), isteyen .*Neden: Yeni sürümde fiş sorunu\. Yedek: .*surum-donusu-oncesi/);
    // Merkez'de: nabız sabitlemeyi taşıdı, hedef sabitlenen derleme
    expect((await nabizKaydi()).sabit).toMatchObject({ build: HEDEF });
    const { merkezLast } = await import('../server/sync/merkez');
    expect(merkezLast()).toMatchObject({ hedef: HEDEF, sabit: { build: HEDEF } });
    rmSync(istekFile(), { force: true });
  });

  it('sabitken "Şimdi güncelle" kasada ve Merkez\'de gönderilmez; sabitlemeyi bilmeyen eski sürümün nabzı sabitlemeyi silmez', async () => {
    process.env.ASILPOS_STDIN_CONTROL = '1';
    expect(await h.call('patron', 'POST', '/admin/guncelleme', {})).toMatchObject({ status: 409, json: { code: 'sabit' } });
    const { identity } = await import('../server/sync/merkez');
    const id = identity().id;
    // Eski sürüm (0.4.1): nabızda `sabit` alanı yok; Merkez son bildirileni korur ve hedefi sabitlenen derleme der
    const { signedFetch } = await import('../server/lib/signature');
    const eski = await signedFetch(identity().key, 'POST', new URL('/api/merkez/nabiz', CLOUD), { surum: '0.4.1', build: HEDEF, gunAcik: false, kesinHedef: true }, 8000, { 'x-laf-kurulum': id });
    expect(eski.json).toMatchObject({ hedef: HEDEF, sabit: { build: HEDEF } });
    expect((await nabizKaydi()).sabit).toMatchObject({ build: HEDEF });
    const p = await panel<{ kurulumlar: { id: string; sabit: { donuldu: boolean } | null; bekleyen: boolean }[] }>('GET', 'merkez/kurulumlar');
    expect(p.json.kurulumlar.find((k) => k.id === id)).toMatchObject({ sabit: { build: HEDEF, donuldu: true }, bekleyen: false });
    const g = await panel('POST', 'merkez/simdi-guncelle', { ids: [id] });
    expect(g.json).toMatchObject({ istenen: 0, sabit: 1 });
  });

  it('Uzaktan sabitlemeyi kaldırınca Merkez hedefi olağan yola döner, kasa kendisindekini de kaldırır', async () => {
    const { identity, merkezBeat, merkezLast } = await import('../server/sync/merkez');
    const r = await panel('POST', 'merkez/sabit-kaldir', { id: identity().id });
    expect(r.status).toBe(200);
    expect(await panel('POST', 'merkez/sabit-kaldir', { id: identity().id })).toMatchObject({ status: 409 });
    expect(await merkezBeat()).toBe(true);
    expect(sabit()).toBeNull();
    expect(merkezLast()).toMatchObject({ sabit: null });
    const audit = await h.ok<{ message: string }[]>('patron', 'GET', '/admin/audit?limit=10');
    expect(audit.some((a) => a.message.startsWith("Sürüm sabitlemesi AsilPOS Uzaktan'dan kaldırıldı"))).toBe(true);
  });

  it('kasada "Sürümü sabitle" ve "Sabitlemeyi kaldır"', async () => {
    const a = await h.ok<{ sabit: { build: number; donus: boolean } | null }>('patron', 'POST', '/admin/guncelleme/sabit', { sabit: true, neden: 'kampanya haftası' });
    expect(a.sabit).toMatchObject({ build: KURULU, donus: false });
    expect((await nabizKaydi()).sabit).toMatchObject({ build: KURULU });
    expect((await h.call('garson', 'POST', '/admin/guncelleme/sabit', { sabit: false })).status).toBe(403);
    const b = await h.ok<{ sabit: unknown }>('patron', 'POST', '/admin/guncelleme/sabit', { sabit: false });
    expect(b.sabit).toBeNull();
    expect((await nabizKaydi()).sabit).toBeNull();
  });
});

describe('Uzaktan: surum.donus komutu', () => {
  const imzala = (k: Pick<KomutKaydi, 'id' | 'tur' | 'veri' | 'at' | 'kim' | 'kurulum' | 'rol'>) => createHmac('sha256', SECRET).update(imzaMetni(k)).digest('base64url');
  let seq = 0;
  async function komut(veri: unknown, at = Date.now(), rol: 'sahip' | 'yonetici' = 'sahip'): Promise<KomutKaydi> {
    const d = komutDogrula('surum.donus', veri);
    if (!d.ok) throw new Error(d.hata);
    const { identity } = await import('../server/sync/merkez');
    const base = { id: `k_geri1${String(++seq).padStart(4, '0')}abcdefghijkl`, tur: d.tur, veri: d.veri, at, kim: 'sahip@laffogato.test', kurulum: identity().id, rol };
    return { ...base, ozet: 'Önceki sürüme dön', imza: imzala(base) };
  }
  async function uygula(k: KomutKaydi): Promise<KomutSonucu> {
    const { kontrolYaniti } = await import('../server/sync/kontrol');
    await kontrolYaniti({ durumIste: false, komutlar: [k] });
    const { getSyncState } = await import('../server/lib/settings');
    return (getSyncState<KomutSonucu[]>('kontrol.sonuclar') ?? []).find((s) => s.id === k.id)!;
  }

  it('doğrulama: derleme ve neden zorunlu; yalnız sahip', () => {
    expect(komutDogrula('surum.donus', { build: HEDEF, surum: '0.4.1', neden: '  fiş  ' })).toEqual({ ok: true, tur: 'surum.donus', veri: { build: HEDEF, surum: '0.4.1', neden: 'fiş' } });
    expect(komutDogrula('surum.donus', { build: 12, neden: 'x' }).ok).toBe(false);
    expect(komutDogrula('surum.donus', { build: HEDEF, neden: '' }).ok).toBe(false);
  });

  it('eskimiş istek ve yöneticinin isteği reddedilir; taze istek kasanın ucundan dönüşü başlatır', async () => {
    process.env.ASILPOS_STDIN_CONTROL = '1';
    await unut();
    liste = kanalListesi(true);
    expect(await uygula(await komut({ build: HEDEF, surum: '0.4.1', neden: 'fiş' }, Date.now() - 31 * 60_000))).toMatchObject({ durum: 'reddedildi', mesaj: expect.stringMatching(/eskidi/) });
    expect(await uygula(await komut({ build: HEDEF, surum: '0.4.1', neden: 'fiş' }, Date.now(), 'yonetici'))).toMatchObject({ durum: 'reddedildi', mesaj: 'Önceki sürüme dönüşü uzaktan yalnız sahip başlatır' });
    const ok = await uygula(await komut({ build: HEDEF, surum: '0.4.1', neden: 'Uzaktan: fiş sorunu' }));
    expect(ok.durum).toBe('uygulandi');
    expect(sabit()).toMatchObject({ build: HEDEF, kim: 'Uzaktan (sahip@laffogato.test)' });
    // Merkez'e bağlı kasa: istek sabitleme Merkez'e ulaşınca (komutun ek nabzı) yazılır
    const { merkezBeat } = await import('../server/sync/merkez');
    expect(istek()).toBeNull();
    expect(await merkezBeat()).toBe(true);
    expect(istek()).toMatchObject({ donus: { build: HEDEF } });
    rmSync(istekFile(), { force: true });
    await h.ok('patron', 'POST', '/admin/guncelleme/sabit', { sabit: false });
  });

  it('gün açıkken dönülmez (kasa ve komut)', async () => {
    await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
    expect(await h.call('patron', 'POST', '/admin/guncelleme/donus', { build: HEDEF, neden: 'x' })).toMatchObject({ status: 409, json: { code: 'donus_gun', error: 'Kasada gün açık: dönüş gün sonundan sonra yapılır' } });
    expect(await uygula(await komut({ build: HEDEF, surum: '0.4.1', neden: 'x' }))).toMatchObject({ durum: 'reddedildi', mesaj: 'Kasada gün açık: dönüş gün sonundan sonra yapılır' });
    expect(sabit()).toBeNull();
    mkdirSync(join(dataDir(), 'guncelleme'), { recursive: true });
  });
});

describe('bekleyen dönüşün süresi ve güncelleyicinin reddi', () => {
  const bekle = async (at: number) => {
    const { _test } = await import('../server/sync/surum-donusu');
    const { setSyncState } = await import('../server/lib/settings');
    const { writeSabit } = await import('../server/lib/surum');
    writeSabit({ build: HEDEF, surum: '0.4.1', at, kim: 'Patron', neden: 'fiş', donus: true });
    setSyncState(_test.BEKLEYEN, { build: HEDEF, surum: '0.4.1', sabitAt: at, at });
  };
  const bekleyen = async () => {
    const { _test } = await import('../server/sync/surum-donusu');
    return (await import('../server/lib/settings')).getSyncState(_test.BEKLEYEN) ?? null;
  };
  const kayitlar = async () => (await h.ok<{ message: string }[]>('patron', 'GET', '/admin/audit?limit=50')).map((a) => a.message);

  it('Merkez onayı 30 dakikadan sonra gelirse dönüş başlamaz: istek yazılmaz, sabitleme kalkar, kayda düşer', async () => {
    const { nabizSonrasi } = await import('../server/sync/surum-donusu');
    rmSync(istekFile(), { force: true });
    const eski = Date.now() - 3 * 3600_000;
    await bekle(eski);
    // İnternet saatler sonra döndü: ilk nabzın yanıtı sabitlemeyi geri söylüyor
    expect(nabizSonrasi({ sabit: { build: HEDEF, at: eski }, sabitKaldirildi: null }, Date.now())).toBe(false);
    expect(istek()).toBeNull();
    expect(sabit()).toBeNull();
    expect(await bekleyen()).toBeNull();
    expect((await kayitlar()).some((m) => m.startsWith(`Önceki sürüme dönüş (0.4.1 (${HEDEF})) başlamadı: Merkez sabitlemeyi 30 dakikada almadı`) && m.endsWith('sabitleme kaldırıldı'))).toBe(true);
    // Süresi içinde gelen onay dönüşü başlatır
    const yeni = Date.now();
    await bekle(yeni);
    expect(nabizSonrasi({ sabit: { build: HEDEF, at: yeni }, sabitKaldirildi: null }, yeni + 60_000)).toBe(true);
    expect(istek()).toMatchObject({ by: 'donus', donus: { build: HEDEF } });
    rmSync(istekFile(), { force: true });
    rmSync(sabitFile(), { force: true });
  });

  it('internet yokken de süre dolar (dakikalık tik, nabız yok); ekran süresi dolmuş beklemeyi "bekliyor" göstermez', async () => {
    const { donusTiki } = await import('../server/sync/surum-donusu');
    await unut();
    await bekle(Date.now() - 31 * 60_000);
    const r = await h.ok<{ bekleyen: unknown; sabit: unknown }>('patron', 'GET', '/admin/guncelleme/surumler');
    expect(r).toMatchObject({ bekleyen: null, sabit: null });
    expect(sabit()).toBeNull();
    await bekle(Date.now() - 31 * 60_000);
    donusTiki();
    expect(await bekleyen()).toBeNull();
    expect(sabit()).toBeNull();
    expect(istek()).toBeNull();
    // Süresi dolmamış bekleme tikte kalır
    await bekle(Date.now() - 60_000);
    donusTiki();
    expect(await bekleyen()).not.toBeNull();
    expect(sabit()).toMatchObject({ build: HEDEF });
    // "Sabitlemeyi kaldır" beklemeyi de bırakır
    await h.ok('patron', 'POST', '/admin/guncelleme/sabit', { sabit: false });
    expect(await bekleyen()).toBeNull();
    expect(sabit()).toBeNull();
  });

  it('güncelleyicinin sunucuyu durdurmadan reddettiği dönüş sunucu yeniden açılmadan kayda düşer (bir kez)', async () => {
    const { donusTiki } = await import('../server/sync/surum-donusu');
    const durumFile = join(dataDir(), 'guncelleme', 'durum.json');
    mkdirSync(join(dataDir(), 'guncelleme'), { recursive: true });
    const mesaj = 'Gün açık: önceki sürüme dönüş gün sonundan sonra yapılır';
    writeFileSync(durumFile, JSON.stringify({ durum: 'guncel', mesaj: `Önceki sürüme dönülmedi: ${mesaj}`, donus: { build: HEDEF, surum: '0.4.1', at: new Date().toISOString(), durum: 'reddedildi', mesaj } }));
    try {
      donusTiki();
      donusTiki();
      const satir = `Önceki sürüme dönüş (0.4.1 (${HEDEF})) yapılmadı: ${mesaj}. Kurulu sürüm çalışıyor, sabitleme kaldırıldı`;
      expect((await kayitlar()).filter((m) => m === satir)).toHaveLength(1);
    } finally {
      rmSync(durumFile, { force: true });
    }
  });
});

describe('"Bu sürümde kalsın" (MERKEZ-SURUM): kasa ve Uzaktan', () => {
  const YENI = 1_796_300_000;
  /** Kanalın listesine kurulu sürümden yeni bir derleme eklenir (kurulu sürümün göç düzeyiyle) */
  const yeniListe = () => {
    const l = kanalListesi(true) as { surumler: Record<string, unknown>[] };
    const yeni = { ...l.surumler[0], build: YENI, version: '0.6.0', date: new Date(YENI * 1000).toISOString(), not: 'Sürüm 0.6.0', app: { file: `${UYGULAMA_ZIP_ONEKI}${YENI}.zip`, sha256: 'a'.repeat(64), size: 10 } };
    return { ...l, surumler: [yeni, ...l.surumler] };
  };
  const imzala = (k: Pick<KomutKaydi, 'id' | 'tur' | 'veri' | 'at' | 'kim' | 'kurulum' | 'rol'>) => createHmac('sha256', SECRET).update(imzaMetni(k)).digest('base64url');
  let seq = 0;
  async function komut(veri: unknown, at = Date.now(), rol: 'sahip' | 'yonetici' = 'sahip'): Promise<KomutKaydi> {
    const d = komutDogrula('surum.sabit', veri);
    if (!d.ok) throw new Error(d.hata);
    const { identity } = await import('../server/sync/merkez');
    const base = { id: `k_kal${String(++seq).padStart(4, '0')}abcdefghijklmn`, tur: d.tur, veri: d.veri, at, kim: 'sahip@laffogato.test', kurulum: identity().id, rol };
    return { ...base, ozet: 'Bu sürümde kalsın', imza: imzala(base) };
  }
  async function uygula(k: KomutKaydi): Promise<KomutSonucu> {
    const { kontrolYaniti } = await import('../server/sync/kontrol');
    await kontrolYaniti({ durumIste: false, komutlar: [k] });
    const { getSyncState } = await import('../server/lib/settings');
    return (getSyncState<KomutSonucu[]>('kontrol.sonuclar') ?? []).find((s) => s.id === k.id)!;
  }

  it('liste her satırda nedeni taşır; yeni sürüm sabitlenir (gün açıkken de: kurulum gün kapalıyken), eski reddedilir, garson yapamaz', async () => {
    process.env.ASILPOS_STDIN_CONTROL = '1';
    liste = yeniListe();
    await unut();
    const r = await h.ok<{ surumler: { build: number; kalEngel: string | null }[] }>('patron', 'GET', '/admin/guncelleme/surumler');
    expect(r.surumler.map((s) => [s.build, s.kalEngel === null])).toEqual([
      [YENI, true],
      [KURULU, true],
      [HEDEF, false],
      [ESKI, false],
    ]);
    expect(await h.call('patron', 'POST', '/admin/guncelleme/sabit', { sabit: true, build: HEDEF })).toMatchObject({ status: 409, json: { code: 'sabit_engeli', error: expect.stringMatching(/Bu sürüme dön/) } });
    expect(await h.call('patron', 'POST', '/admin/guncelleme/sabit', { sabit: true, build: YENI + 5 })).toMatchObject({ status: 404 });
    expect((await h.call('garson', 'POST', '/admin/guncelleme/sabit', { sabit: true, build: YENI })).status).toBe(403);
    expect(sabit()).toBeNull();
    const a = await h.ok<{ sabit: { build: number; donus: boolean } }>('mudur', 'POST', '/admin/guncelleme/sabit', { sabit: true, build: YENI, neden: 'yeni fiş düzeni' });
    expect(a.sabit).toMatchObject({ build: YENI, surum: '0.6.0', donus: false, neden: 'yeni fiş düzeni' });
    const audit = await h.ok<{ message: string }[]>('patron', 'GET', '/admin/audit?limit=10');
    expect(audit.some((x) => x.message.startsWith(`Sürüm seçildi: 0.6.0 (${YENI})`))).toBe(true);
    // Merkez'e nabızla gider: Merkez'in hedefi seçilen derleme
    expect((await nabizKaydi()).sabit).toMatchObject({ build: YENI });
  });

  it('"Şimdi güncelle" seçilen yeni sürümde istenir ama gün açıkken hemen kurulmaz (simdi yok sayılır); seçilen sürüm kuruluysa sabittir', async () => {
    process.env.ASILPOS_STDIN_CONTROL = '1';
    rmSync(istekFile(), { force: true });
    const acik = await h.call('patron', 'GET', '/admin/guncelleme');
    expect(acik.json).toMatchObject({ dayOpen: true, sabit: { build: YENI } });
    await h.ok('patron', 'POST', '/admin/guncelleme', { simdi: true });
    expect(istek()).toMatchObject({ simdi: false });
    // Kasadaki güncelleme teklifi seçilen sürümde "Şimdi" sormaz (gün kapanınca kurulur)
    const dir = join(dataDir(), 'guncelleme');
    writeFileSync(join(dir, 'durum.json'), JSON.stringify({ durum: 'bekliyor', mesaj: 'Yeni sürüm indirildi; gün kapalıyken kurulacak', yeni: { surum: '0.6.0', build: YENI } }));
    try {
      expect((await h.ok<{ yeni: unknown }>('patron', 'GET', '/admin/guncelleme/teklif')).yeni).toBeNull();
      expect(await h.call('patron', 'POST', '/admin/guncelleme/secim', { secim: 'simdi' })).toMatchObject({ status: 409, json: { code: 'no_update' } });
    } finally {
      rmSync(join(dir, 'durum.json'), { force: true });
    }
    rmSync(istekFile(), { force: true });
    // Kurulu sürüm sabitse güncellenecek bir şey yok: eskisi gibi 409
    await h.ok('patron', 'POST', '/admin/guncelleme/sabit', { sabit: true, build: KURULU });
    expect(await h.call('patron', 'POST', '/admin/guncelleme', {})).toMatchObject({ status: 409, json: { code: 'sabit' } });
    await h.ok('patron', 'POST', '/admin/guncelleme/sabit', { sabit: false });
  });

  it('Uzaktan surum.sabit: eskimiş ve yöneticinin isteği reddedilir; taze sahip isteği kasanın ucundan sabitler', async () => {
    process.env.ASILPOS_STDIN_CONTROL = '1';
    liste = yeniListe();
    await unut();
    expect(komutDogrula('surum.sabit', { build: YENI, surum: '0.6.0' })).toEqual({ ok: true, tur: 'surum.sabit', veri: { build: YENI, surum: '0.6.0', neden: '' } });
    expect(komutDogrula('surum.sabit', { build: 5 }).ok).toBe(false);
    expect(await uygula(await komut({ build: YENI, surum: '0.6.0' }, Date.now() - 31 * 60_000))).toMatchObject({ durum: 'reddedildi', mesaj: expect.stringMatching(/eskidi/) });
    expect(await uygula(await komut({ build: YENI, surum: '0.6.0' }, Date.now(), 'yonetici'))).toMatchObject({ durum: 'reddedildi', mesaj: 'Sürüm seçimini uzaktan yalnız sahip yapar' });
    expect(await uygula(await komut({ build: HEDEF, surum: '0.4.1' }))).toMatchObject({ durum: 'reddedildi', mesaj: expect.stringMatching(/kurulu sürümden eski/) });
    expect(sabit()).toBeNull();
    const ok = await uygula(await komut({ build: YENI, surum: '0.6.0', neden: 'Merkez’den' }));
    expect(ok.durum).toBe('uygulandi');
    expect(sabit()).toMatchObject({ build: YENI, donus: false, kim: 'Uzaktan (sahip@laffogato.test)' });
    await h.ok('patron', 'POST', '/admin/guncelleme/sabit', { sabit: false });
    expect(sabit()).toBeNull();
  });
});
