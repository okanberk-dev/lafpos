import { createHmac } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { signedHeaders } from '../server/lib/signature';
import { anahtarImzaMetni, durumParmakIzi, KOMUT_TURLERI, type KontrolDurumu, type KontrolPaneli, type NabizKontrolYaniti } from '../shared/kontrol';
import { ROLE_DEFAULTS } from '../shared/permissions';
import { subeDurumu, subeRakamlari, TUMU, type TumuSube, tumuToplami, type TumuYaniti } from '../shared/uzaktan-sube';
import { type UpstashCall, upstashCommand } from './fake-upstash';
import { REDIS_ONEKI, VERCEL_ALANI } from '@shared/eski-adlar';

/**
 * İki şubenin kasası aynı bulutta (29 Kasım 2026: Tuzla Marina ve Tuzla Köşk canlıda; shared/uzaktan-sube.ts,
 * api/uzaktan.ts, api/_kontrol.ts hedefKasa). Özetler ayrı anahtarda; uzaktan yönetim komutu yalnız açıkça seçilen kasaya
 * gider (birden çok kasada hedefsiz komut ve "Tümü"de komut reddedilir, panel ile seçim farklıysa da); tek kasalı
 * kurulumda davranış aynı. "Tümü" şubelerin kendi rakamlarının toplamıdır; çevrimdışı ya da eski kasa toplamı bozmaz.
 * Veri uydurmadır.
 */
const ORIGIN = `https://${VERCEL_ALANI}`;
const SECRET = 's'.repeat(40);
const OWNER = 'sahip@ornek.test';
const INVITE = 'SUBE-7K3P-Q92X';
const KEY_A = 'kasa-a-anahtari-sube-testi-'.padEnd(48, 'a');
const KEY_B = 'kasa-b-anahtari-sube-testi-'.padEnd(48, 'b');
const store = new Map<string, string>();
const log: UpstashCall[] = [];
const ENV = ['ASILPOS_CLOUD_SECRET', 'ASILPOS_UYE_EPOSTA', 'ASILPOS_UYE_DAVET', 'KV_REST_API_URL', 'KV_REST_API_TOKEN', 'ASILPOS_UZAKTAN_DEMO', 'ASILPOS_UZAKTAN_PAROLA', 'ASILPOS_UZAKTAN_PAROLA_GEREKLI'];
const saved: Record<string, string | undefined> = {};

beforeAll(() => {
  for (const k of ENV) saved[k] = process.env[k];
  for (const k of ENV) delete process.env[k];
  Object.assign(process.env, { ASILPOS_CLOUD_SECRET: SECRET, ASILPOS_UYE_EPOSTA: OWNER, ASILPOS_UYE_DAVET: INVITE, KV_REST_API_URL: 'https://redis.test', KV_REST_API_TOKEN: 't', ASILPOS_UZAKTAN_DEMO: '0' });
  vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url === 'https://redis.test') return new Response(JSON.stringify({ result: upstashCommand(store, JSON.parse(String(init!.body)) as string[], log) }));
    return new Response('yok', { status: 404 });
  });
});
afterAll(() => {
  vi.unstubAllGlobals();
  for (const k of ENV) saved[k] === undefined ? delete process.env[k] : (process.env[k] = saved[k]);
});

const api = () => import('../api/uzaktan');
interface Yanit<T = any> {
  status: number;
  body: T;
  etag: string | null;
}

async function call<T = any>(method: 'GET' | 'POST', path: string, opts: { body?: unknown; token?: string; shop?: string; etag?: string } = {}): Promise<Yanit<T>> {
  const { GET, POST } = await api();
  const headers: Record<string, string> = { 'x-forwarded-for': '10.0.0.7' };
  if (opts.token) headers.authorization = `Bearer ${opts.token}`;
  if (opts.shop) headers['x-laf-dukkan'] = opts.shop;
  if (opts.etag) headers['if-none-match'] = opts.etag;
  const body = method === 'POST' ? JSON.stringify(opts.body ?? {}) : undefined;
  const res = await (method === 'GET' ? GET : POST)(new Request(`${ORIGIN}/api/uzaktan?yol=${path}`, { method, headers, body }));
  const text = await res.text();
  return { status: res.status, body: (text ? JSON.parse(text) : null) as T, etag: res.headers.get('etag') };
}

async function kayit(key: string): Promise<string> {
  const { installIdFor } = await import('../api/_merkez');
  const id = installIdFor(key);
  const body = JSON.stringify({ id, anahtar: key, surum: '0.4.0', build: 1000 });
  const { POST } = await api();
  const res = await POST(new Request(`${ORIGIN}/api/uzaktan?yol=merkez/kayit`, { method: 'POST', body, headers: { 'x-forwarded-for': '10.9.9.9', ...signedHeaders(SECRET, 'POST', new URL(`${ORIGIN}/api/merkez/kayit`), body) } }));
  expect(res.status).toBe(200);
  return id;
}

async function nabiz(key: string, payload: Record<string, unknown> = {}): Promise<{ kontrol?: NabizKontrolYaniti }> {
  const { installIdFor } = await import('../api/_merkez');
  const body = JSON.stringify({ surum: key === KEY_A ? '0.4.0' : '0.3.9', build: key === KEY_A ? 1000 : 990, gunAcik: true, kesinHedef: true, ...payload });
  const { POST } = await api();
  const res = await POST(new Request(`${ORIGIN}/api/uzaktan?yol=merkez/nabiz`, { method: 'POST', body, headers: { 'x-laf-kurulum': installIdFor(key), ...signedHeaders(key, 'POST', new URL(`${ORIGIN}/api/merkez/nabiz`), body) } }));
  expect(res.status).toBe(200);
  return JSON.parse(await res.text());
}

function durum(kurulum: string): KontrolDurumu {
  return {
    v: 1,
    at: Date.now(),
    acik: true,
    turler: [...KOMUT_TURLERI],
    anahtar: 'MIIBIjANBgkqh',
    anahtarImza: createHmac('sha256', SECRET).update(anahtarImzaMetni(kurulum, 'MIIBIjANBgkqh')).digest('base64url'),
    personel: [{ id: 'p_patron', ad: 'Deniz Kaya', rol: 'patron', renk: '#1f3d2b', aktif: true, indirim: 100, sonGiris: null }],
    roller: (['patron'] as const).map((rol) => ({ rol, izinler: ROLE_DEFAULTS[rol], ozel: false, kisi: 1 })),
    servisModu: 'masa',
  };
}
const ozetGonder = (key: string, kurulum: string) => nabiz(key, { kontrol: { ozet: durumParmakIzi(durum(kurulum)), durum: durum(kurulum) } });

/** Kasanın canlı özeti: patron panelinin rakamları uydurma */
function ozet(o: { at?: number; sube: string; date?: string; net: number; adisyon: number; acik?: [number, number]; gunAcik?: boolean; patron?: object }) {
  const date = o.date ?? '2026-11-29';
  return {
    v: 1,
    at: o.at ?? Date.now(),
    bootstrap: { settings: { businessName: "L'Affogato" }, branchName: o.sube, day: o.gunAcik === false ? null : { date, zNo: 3 } },
    patron: o.patron ?? { now: Date.now(), date, dayOpen: o.gunAcik !== false, netSales: o.net, orders: o.adisyon, avgCheck: o.adisyon ? Math.round(o.net / o.adisyon) : 0, open: { count: o.acik?.[0] ?? 0, total: o.acik?.[1] ?? 0 } },
    floor: {},
    kitchen: [],
    board: {},
    orders: {},
  };
}

async function itme(shop: string, s: object, key = SECRET) {
  const { POST } = await api();
  const body = JSON.stringify({ gz: gzipSync(JSON.stringify(s)).toString('base64') });
  const res = await POST(new Request(`${ORIGIN}/api/uzaktan?yol=uzaktan/push`, { method: 'POST', body, headers: { ...signedHeaders(key, 'POST', new URL(`${ORIGIN}/api/uzaktan/push`), body), 'x-laf-dukkan': shop } }));
  return { status: res.status, body: (await res.json()) as any };
}

const kuyruk = (id: string) => Object.keys(JSON.parse(store.get(`${REDIS_ONEKI}kontrol:komut:${id}`) ?? '{}') as Record<string, string>);
const servis = (token: string, opts: { shop?: string; hedef?: string } = {}) =>
  call('POST', 'kontrol/komut', { token, shop: opts.shop, body: { tur: 'ayar.servis', veri: { mod: 'self' }, ...(opts.hedef ? { hedef: opts.hedef } : {}) } });

let A = '';
let B = '';
let sahip = '';
let yonetici = '';
let izleyici = '';

async function uyeEkle(eposta: string, rol: 'yonetici' | 'izleyici'): Promise<string> {
  const davet = await call<{ kod: string }>('POST', 'kontrol/uye', { token: sahip, shop: A, body: { eposta, rol } });
  expect(davet.status).toBe(200);
  const made = await call<{ token: string }>('POST', 'uzaktan/uye', { body: { eposta, parola: `${rol}-parola-2026`, davet: davet.body.kod } });
  expect(made.status).toBe(200);
  return made.body.token;
}

beforeAll(async () => {
  const made = await call<{ token: string }>('POST', 'uzaktan/uye', { body: { eposta: OWNER, parola: 'sahip-parola-2026', davet: INVITE } });
  expect(made.status).toBe(200);
  sahip = made.body.token;
  A = await kayit(KEY_A);
  B = await kayit(KEY_B);
  store.set(`${REDIS_ONEKI}merkez:kurulum:${A}`, JSON.stringify({ ...JSON.parse(store.get(`${REDIS_ONEKI}merkez:kurulum:${A}`)!), ad: 'Tuzla Marina' }));
  await ozetGonder(KEY_A, A);
  await ozetGonder(KEY_B, B);
  // Önce yalnız Marina veri gönderiyor (bugünkü canlı düzen; Köşk özeti henüz itmedi)
  expect((await itme(A, ozet({ sube: 'Marina', net: 1_234_550, adisyon: 41, acik: [3, 45_000] }))).status).toBe(200);
  yonetici = await uyeEkle('mudur@ornek.test', 'yonetici');
  izleyici = await uyeEkle('izler@ornek.test', 'izleyici');
}, 120_000);

describe('tek şubeli kurulum: davranış aynı', () => {
  it('seçimsiz komut ve panel tek kasaya gider; seçici listesi tek satır', async () => {
    const panel = await call<KontrolPaneli>('GET', 'kontrol/durum', { token: sahip });
    expect(panel.status).toBe(200);
    expect(panel.body.kurulum).toBe(A);
    const res = await servis(sahip);
    expect(res.status).toBe(200);
    expect(kuyruk(A)).toHaveLength(1);
    expect(kuyruk(B)).toHaveLength(0);
    expect((await call('GET', 'uzaktan/dukkanlar', { token: sahip })).body).toHaveLength(1);
    // "Tümü" tek şubede seçimsiz gibi: ekranlar açılır, komut yine reddedilir (Tümü'de hiç komut yok)
    expect((await call('GET', 'reports/patron', { token: sahip, shop: TUMU })).body.netSales).toBe(1_234_550);
    expect((await servis(sahip, { shop: TUMU })).body.code).toBe('sube_secilmeli');
  });
});

describe('iki şube: veri ayrı, komut yalnız seçilen kasaya', () => {
  beforeAll(async () => {
    store.delete(`${REDIS_ONEKI}kontrol:komut:${A}`);
    store.delete(`${REDIS_ONEKI}kontrol:var:${A}`);
    expect((await itme(B, ozet({ sube: 'Köşk', net: 655_000, adisyon: 19, acik: [1, 9_900] }))).status).toBe(200);
  });

  it('özetler birbirini ezmez: her şubenin paneli kendi rakamı; seçici iki şubeyi adıyla listeler', async () => {
    expect((await call('GET', 'reports/patron', { token: sahip, shop: A })).body.netSales).toBe(1_234_550);
    expect((await call('GET', 'reports/patron', { token: sahip, shop: B })).body.netSales).toBe(655_000);
    expect(store.has(`${REDIS_ONEKI}snapshot:${A}`) && store.has(`${REDIS_ONEKI}snapshot:${B}`)).toBe(true);
    const list = (await call<{ id: string; ad: string | null }[]>('GET', 'uzaktan/dukkanlar', { token: sahip })).body;
    // Merkez'deki ad önce, yoksa kasanın bildirdiği şube adı
    expect(list.map((s) => [s.id, s.ad])).toEqual([
      [B, 'Köşk'],
      [A, 'Tuzla Marina'],
    ]);
  });

  it('hedefsiz komut ve seçimsiz panel reddedilir (eskiden en son veri gönderen kasaya giderdi)', async () => {
    const res = await servis(sahip);
    expect([res.status, res.body.code]).toEqual([409, 'hedef_gerekli']);
    expect((await call('POST', 'kontrol/iptal', { token: sahip, body: { id: 'k_' + 'x'.repeat(24) } })).body.code).toBe('hedef_gerekli');
    expect((await call('GET', 'kontrol/durum', { token: sahip })).body.code).toBe('hedef_gerekli');
    // Yöneticinin komutu da (izleyici zaten değişiklik yapamaz)
    expect((await servis(yonetici)).body.code).toBe('hedef_gerekli');
    expect((await servis(izleyici, { hedef: A })).status).toBe(403);
    expect(kuyruk(A)).toEqual([]);
    expect(kuyruk(B)).toEqual([]);
  });

  it('"Tümü" seçiliyken komut yok; panel ile seçim farklıysa ret; bozuk hedef 400', async () => {
    expect((await servis(sahip, { shop: TUMU })).body.code).toBe('sube_secilmeli');
    expect((await servis(sahip, { hedef: TUMU })).body.code).toBe('sube_secilmeli');
    // Panel "Tümü"de kasasız: yalnız üyenin rolü (menü için), komut yok
    const tumuPanel = await call<KontrolPaneli>('GET', 'kontrol/durum', { token: sahip, shop: TUMU });
    expect(tumuPanel.status).toBe(200);
    expect(tumuPanel.body).toEqual({ ben: { eposta: OWNER, rol: 'sahip' }, durum: null, bekleyen: [], gecmis: [], kasa: null });
    const res = await servis(sahip, { shop: B, hedef: A });
    expect([res.status, res.body.code]).toEqual([409, 'hedef_uyusmuyor']);
    expect((await servis(sahip, { hedef: 'default' })).status).toBe(400);
    expect(kuyruk(A).length + kuyruk(B).length).toBe(0);
  });

  it('seçilen kasanın kuyruğuna girer; öteki kasanın nabzı komut almaz; gün sonu yalnız hedefe', async () => {
    const panel = await call<KontrolPaneli>('GET', 'kontrol/durum', { token: sahip, shop: B });
    expect(panel.body.kurulum).toBe(B);
    expect((await servis(sahip, { shop: B, hedef: panel.body.kurulum })).status).toBe(200);
    // Başlıksız ama hedefli (panelin kasası) de olur
    expect((await call('POST', 'kontrol/komut', { token: sahip, body: { tur: 'gun.sonu', veri: { not: '' }, hedef: A } })).status).toBe(200);
    expect(kuyruk(B)).toHaveLength(1);
    expect(kuyruk(A)).toHaveLength(1);
    const b = await nabiz(KEY_B, { kontrol: { ozet: durumParmakIzi(durum(B)) } });
    expect(b.kontrol?.komutlar.map((k) => [k.tur, k.kurulum])).toEqual([['ayar.servis', B]]);
    const a = await nabiz(KEY_A, { kontrol: { ozet: durumParmakIzi(durum(A)) } });
    expect(a.kontrol?.komutlar.map((k) => [k.tur, k.kurulum])).toEqual([['gun.sonu', A]]);
  });
});

describe('"Tümü": şubelerin toplamı ve şube şube kırılım', () => {
  it('toplam şubelerin rakamlarının toplamı; kırılımda gün, son itme ve Merkez sürümü', async () => {
    const res = await call<TumuYaniti>('GET', 'uzaktan/tumu', { token: sahip, shop: TUMU });
    expect(res.status).toBe(200);
    const t = res.body;
    expect(t.tarih).toBe('2026-11-29');
    expect(t.toplam).toEqual({ ciro: 1_234_550 + 655_000, adisyon: 41 + 19, ortalama: Math.round((1_234_550 + 655_000) / 60), acikAdet: 4, acikTutar: 54_900 });
    expect(t.dahil.sort()).toEqual([A, B].sort());
    const marina = t.subeler.find((s) => s.id === A)!;
    expect(marina).toMatchObject({ ad: 'Tuzla Marina', gunAcik: true, dahil: 'dahil', surum: '0.4.0', build: 1000, rakam: { n: 1_234_550, r: 41 } });
    expect(marina.sonGorulme).toBeGreaterThan(0);
    expect(t.subeler.find((s) => s.id === B)).toMatchObject({ ad: 'Köşk', surum: '0.3.9' });
    // Kör kasa ve maliyet alanı yok: yalnız üç rakam
    expect(JSON.stringify(t)).not.toMatch(/expected|counted|margin|cost|offDevice/);
    // Değişmeyen toplam 304
    expect((await call('GET', 'uzaktan/tumu', { token: sahip, shop: TUMU, etag: res.etag! })).status).toBe(304);
    // İzleyici de görür (patron panelinin rakamları zaten açık)
    expect((await call('GET', 'uzaktan/tumu', { token: izleyici, shop: TUMU })).status).toBe(200);
  });

  it('Upstash bütçesi: Tümü yoklaması büyük özeti okumaz (sürüm kaydı ve Merkez kaydı, iki komut)', async () => {
    log.length = 0;
    await call('GET', 'uzaktan/tumu', { token: sahip, shop: TUMU });
    const cmds = log.filter((c) => !c.key.startsWith(`${REDIS_ONEKI}uye:`));
    expect(cmds.map((c) => c.cmd)).toEqual(['HGETALL', 'MGET']);
    expect(cmds.some((c) => c.key.includes('snapshot'))).toBe(false);
  });

  it('"Tümü"de açılış verisi hep aynı şubeden; tek şubelik ekran şube ister', async () => {
    const first = [A, B].sort()[0]!;
    const want = first === A ? 'Marina' : 'Köşk';
    for (let i = 0; i < 2; i++) expect((await call('GET', 'bootstrap', { token: sahip, shop: TUMU })).body.branchName).toBe(want);
    for (const path of ['reports/patron', 'floor', 'reports/summary', 'kitchen']) expect((await call('GET', path, { token: sahip, shop: TUMU })).body.code).toBe('sube_secilmeli');
  });

  it('başka günde kalan şube toplama girmez; rakamı gelmeyen (eski kayıt) "veri yok"; çevrimdışı olan işaretlenir', async () => {
    // Köşk dün kapandı, bugün açılmadı (gün kapalı, rakamlar dünün)
    await itme(B, ozet({ sube: 'Köşk', net: 300_000, adisyon: 9, date: '2026-11-28', gunAcik: false }));
    let t = (await call<TumuYaniti>('GET', 'uzaktan/tumu', { token: sahip, shop: TUMU })).body;
    expect(t.dahil).toEqual([A]);
    expect(t.toplam.ciro).toBe(1_234_550);
    expect(t.subeler.find((s) => s.id === B)).toMatchObject({ dahil: 'baska-gun', gunAcik: false });
    // Bu sürümden önce yazılmış sürüm kaydı (rakamsız): kasa bir sonraki itmesinde yazar, o zamana dek "veri yok"
    const raw = JSON.parse(JSON.parse(store.get(`${REDIS_ONEKI}surum`)!)[B]) as Record<string, unknown>;
    delete raw.s;
    const hash = JSON.parse(store.get(`${REDIS_ONEKI}surum`)!) as Record<string, string>;
    hash[B] = JSON.stringify(raw);
    store.set(`${REDIS_ONEKI}surum`, JSON.stringify(hash));
    t = (await call<TumuYaniti>('GET', 'uzaktan/tumu', { token: sahip, shop: TUMU })).body;
    expect(t.subeler.find((s) => s.id === B)).toMatchObject({ dahil: 'veri-yok', rakam: null });
    expect(t.toplam.ciro).toBe(1_234_550);
    // Eski kasa (özetinde patron rakamı yok) da "veri yok"; özet yine saklanır, şube ekranı açılır
    await itme(B, ozet({ sube: 'Köşk', net: 0, adisyon: 0, patron: { dayOpen: true } }));
    t = (await call<TumuYaniti>('GET', 'uzaktan/tumu', { token: sahip, shop: TUMU })).body;
    expect(t.subeler.find((s) => s.id === B)!.dahil).toBe('veri-yok');
    expect((await call('GET', 'reports/patron', { token: sahip, shop: B })).status).toBe(200);
  });

  it('kasa "tumu" adında dükkân açamaz', async () => {
    expect((await itme(TUMU, ozet({ sube: 'Sahte', net: 1, adisyon: 1 }))).status).toBe(400);
    expect(store.has(`${REDIS_ONEKI}snapshot:${TUMU}`)).toBe(false);
  });
});

describe('Tümü hesabı (shared/uzaktan-sube.ts)', () => {
  const sube = (id: string, rakam: TumuSube['rakam'], o: Partial<TumuSube> = {}): TumuSube => ({ id, ad: id, at: 1_000_000, gunAcik: true, rakam, sonGorulme: null, surum: null, build: null, ...o });

  it('toplam = şubelerin toplamı (kuruş tam sayı); ortalama kasadaki kuralla; şube yokken sıfır', () => {
    const t = tumuToplami([sube('a', { t: '2026-11-29', n: 10_001, r: 3, oc: 1, ot: 500 }), sube('b', { t: '2026-11-29', n: 20_000, r: 0, oc: 0, ot: 0 })]);
    expect(t.toplam).toEqual({ ciro: 30_001, adisyon: 3, ortalama: Math.round(30_001 / 3), acikAdet: 1, acikTutar: 500 });
    expect(Number.isInteger(t.toplam.ortalama)).toBe(true);
    expect(tumuToplami([])).toEqual({ tarih: null, toplam: { ciro: 0, adisyon: 0, ortalama: 0, acikAdet: 0, acikTutar: 0 }, dahil: [], subeler: [] });
  });

  it('gün en yeni rakam günü; eski gün ve rakamsız şube toplam dışı ama listede', () => {
    const t = tumuToplami([sube('a', { t: '2026-11-28', n: 5, r: 1, oc: 0, ot: 0 }), sube('b', null), sube('c', { t: '2026-11-29', n: 7, r: 1, oc: 0, ot: 0 })]);
    expect(t.tarih).toBe('2026-11-29');
    expect(t.subeler.map((s) => s.dahil)).toEqual(['baska-gun', 'veri-yok', 'dahil']);
    expect(t.toplam.ciro).toBe(7);
  });

  it('şubenin bağlantısı ekranın saatiyle: gün açık 10 dk eski, yarım saat çevrimdışı; gün kapalıyken 15 dk boşluk olağan', () => {
    const now = 10_000_000;
    expect(subeDurumu({ at: now - 60_000, gunAcik: true }, now)).toBe('canli');
    expect(subeDurumu({ at: now - 11 * 60_000, gunAcik: true }, now)).toBe('eski');
    expect(subeDurumu({ at: now - 20 * 60_000, gunAcik: false }, now)).toBe('canli');
    expect(subeDurumu({ at: now - 31 * 60_000, gunAcik: false }, now)).toBe('cevrimdisi');
  });

  it('kasanın özetinden rakam: biçim tutmazsa null (kesirli ya da eksik)', () => {
    expect(subeRakamlari({ date: '2026-11-29', netSales: 100, orders: 2, open: { count: 1, total: 50 } })).toEqual({ t: '2026-11-29', n: 100, r: 2, oc: 1, ot: 50 });
    expect(subeRakamlari({ date: '2026-11-29', netSales: 100.5, orders: 2 })).toBeNull();
    expect(subeRakamlari({ netSales: 100, orders: 2 })).toBeNull();
    expect(subeRakamlari({ date: '2026-11-29', netSales: 100, orders: 2 })).toMatchObject({ oc: 0, ot: 0 });
  });
});
