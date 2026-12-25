import { createHmac } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { DENEME_LISTE_EN_COK, DENEME_SAYI_OMRU_MS, type DenemeBitir, type DenemeOnizlemesi, GUN_SONU_OMRU_MS, imzaMetni, komutDogrula, type KomutKaydi, type KomutSonucu, type KontrolGecmisi, type KontrolPaneli, subeAdiBaslar, subeAdiTutar, type UyeRolu } from '@shared/kontrol';
import { cevir } from '@shared/dil';
import { VERCEL_ALANI } from '@shared/eski-adlar';
import { sunucuMetni } from '../src/lib/sunucu-metni';
import { denemeNedeni, iptalNedeni } from '../src/pages/kontrol/yardimci';
import { upstashCommand } from './fake-upstash';
import { PINS } from './harness';
import { type Gecis, STOKSUZ, type StokluKasa, stokluKasa, YENI_PIN } from './stoklu-kasa';

/**
 * Mağazanın denemesini AsilPOS Uzaktan'dan bitirme (`deneme.bitir`; docs/03-ENTEGRASYON.md §4.3 "Uzaktan bitirme"). Kasa ve
 * bulut aynı süreçte, gerçek nabızla konuşur: sahip komutu buluta verir, kasa alır, uygular, sonucu ve özeti geri gönderir.
 * Silmenin kendisi tests/deneme-stoklu.test.ts'te; burada uzaktan yolun kendisi: aynı önizleme ve aynı bitirme, sayımların ve
 * belgelerin kalması, retlerde hiçbir şeyin silinmemesi, kimliğin yalnız bu yola girebilmesi, öbür kasaların özeti
 */
/** Kasa arada güncellendi: yeni derleme ürün satırlarını başka hesaplar, toplam sayılar aynı kalır */
const derleme = vi.hoisted(() => ({ kur: null as null | ((r: any) => any) }));
vi.mock('../server/services/stok-yeniden-kur', async (asil) => {
  const m = await asil<typeof import('../server/services/stok-yeniden-kur')>();
  return { ...m, sayimlariYenidenKur: (...a: Parameters<typeof m.sayimlariYenidenKur>) => (derleme.kur ?? ((r: unknown) => r))(m.sayimlariYenidenKur(...a)) };
});

const ORIGIN = `https://${VERCEL_ALANI}`;
const SECRET = 'd'.repeat(40);
const SAHIP = 'sahip@ornek.com';
/** Her kasanın bildirdiği türler, `deneme.bitir`'den önceki hâliyle (elle yazılı: özet değişirse burada görülür) */
const ESKI_TURLER = ['personel.ekle', 'personel.duzenle', 'personel.pin', 'rol.yetki', 'urun.satis', 'secenek.satis', 'ayar.servis', 'urun.gorunum', 'secenek.grubu', 'urun.ekle', 'secenek.duzenle', 'gun.sonu', 'urun.gorsel', 'urun.duzenle', 'urun.kaldir', 'surum.donus', 'ayar.kapanis', 'gun.acilis', 'surum.sabit', 'menu.panel', 'menu.ikiz', 'platform.ikiz'];
const ENV = ['ASILPOS_CLOUD_SECRET', 'ASILPOS_UYE_EPOSTA', 'ASILPOS_UYE_DAVET', 'KV_REST_API_URL', 'KV_REST_API_TOKEN', 'ASILPOS_UZAKTAN_DEMO', 'ASILPOS_UZAKTAN_PAROLA', 'ASILPOS_UZAKTAN_PAROLA_GEREKLI'];
const eskiEnv: Record<string, string | undefined> = {};

let k: StokluKasa;
let kontrol: typeof import('../server/sync/kontrol');
let merkez: typeof import('../server/sync/merkez');
let auth: typeof import('../server/lib/auth');
let sifirla: () => void;
const store = new Map<string, string>();
let bosBulut: [string, string][] = [];
let kurulum = '';
const jeton: Record<UyeRolu, string> = { sahip: '', yonetici: '', izleyici: '' };
/** Bulut yedeği: açıkken kabul eder ve o an kasada kaç satış olduğunu yazar. `yuklerken`: yükleme sürerken kasada olan */
let bulutYedegi: { satis: number[]; yuklerken?: () => Promise<unknown> } | null = null;
/** Nabzın yolda bekletilmesi: bulut yanıtını kasa almadan önce kasada olan */
let nabizdan: (() => Promise<unknown>) | null = null;
/** Panelin açılış ucu: açıkken girişi ister (kasadaki pencerenin kapısı kapanır) */
let acilisUcu = false;

const bulut = async (method: 'GET' | 'POST', yol: string, init: { headers?: RequestInit['headers']; body?: string }) => {
  const api = await import('../api/uzaktan');
  const req = new Request(`${ORIGIN}/api/uzaktan?yol=${yol}`, { method, headers: { 'x-forwarded-for': '10.0.0.1', ...Object.fromEntries(new Headers(init.headers)) }, body: init.body });
  return method === 'GET' ? api.GET(req) : api.POST(req);
};
async function cagir<T = any>(kim: UyeRolu | null, method: 'GET' | 'POST', yol: string, body?: unknown): Promise<{ status: number; body: T }> {
  const res = await bulut(method, yol, { headers: { ...(kim ? { authorization: `Bearer ${jeton[kim]}` } : {}), ...(kurulum ? { 'x-laf-dukkan': kurulum } : {}) }, ...(method === 'POST' ? { body: JSON.stringify(body ?? {}) } : {}) });
  return { status: res.status, body: (await res.json()) as T };
}

beforeAll(async () => {
  for (const x of ENV) {
    eskiEnv[x] = process.env[x];
    delete process.env[x];
  }
  Object.assign(process.env, { ASILPOS_CLOUD_SECRET: SECRET, ASILPOS_UYE_EPOSTA: SAHIP, ASILPOS_UYE_DAVET: 'BULT-7K3P-Q92X', KV_REST_API_URL: 'https://redis.test', KV_REST_API_TOKEN: 't', ASILPOS_UZAKTAN_DEMO: '0' });
  k = await stokluKasa();
  const panelFetch = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input instanceof Request ? input.url : input));
    if (url.origin === 'https://redis.test') return Response.json({ result: upstashCommand(store, JSON.parse(String(init!.body)) as string[], []) });
    if (url.origin === 'https://depo.test') {
      bulutYedegi!.satis.push(k.db.select().from(k.schema.orders).all().length);
      await bulutYedegi!.yuklerken?.();
      return new Response('{}');
    }
    if (acilisUcu && url.pathname === '/api/asilpos/acilis/giris') return Response.json({ ok: false, error: 'gecersiz' }, { status: 401 });
    if (bulutYedegi && url.origin === ORIGIN && String(init?.body).includes('"boyut"')) return Response.json({ url: 'https://depo.test/yedek', pathname: 'yedek' });
    if (url.origin === ORIGIN) {
      const yol = url.pathname.replace('/api/', '');
      const res = yol.startsWith('merkez/') ? await bulut('POST', yol, { headers: init?.headers, body: String(init?.body) }) : new Response(null, { status: 404 });
      if (yol === 'merkez/nabiz' && nabizdan) {
        const f = nabizdan;
        nabizdan = null;
        await f();
      }
      return res;
    }
    return panelFetch(input, init);
  }) as typeof fetch;
  const { env } = await import('../server/env');
  Object.assign(env, { merkezUrl: ORIGIN, cloudSecret: SECRET, cloudUrl: '' });
  kontrol = await import('../server/sync/kontrol');
  merkez = await import('../server/sync/merkez');
  auth = await import('../server/lib/auth');
  // Panelin üyeleri
  const giris = async (kim: UyeRolu, eposta: string, davet: string) => {
    const r = await cagir<{ token: string }>(null, 'POST', 'uzaktan/uye', { eposta, parola: `${kim}-parola-2026`, davet });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    jeton[kim] = r.body.token;
  };
  await giris('sahip', SAHIP, 'BULT-7K3P-Q92X');
  expect(await merkez.merkezBeat()).toBe(true);
  kurulum = merkez.identity().id;
  for (const rol of ['yonetici', 'izleyici'] as const) {
    const d = await cagir<{ kod: string }>('sahip', 'POST', 'kontrol/uye', { eposta: `${rol}@ornek.com`, rol, subeler: null });
    await giris(rol, `${rol}@ornek.com`, d.body.kod);
  }
  bosBulut = [...store].filter(([x]) => !x.includes('kontrol:'));
  sifirla = k.kaydet();
}, 120_000);
afterAll(() => {
  for (const x of ENV) eskiEnv[x] === undefined ? delete process.env[x] : (process.env[x] = eskiEnv[x]);
  k?.cleanup();
});
beforeEach(async () => {
  sifirla();
  store.clear();
  for (const [a, b] of bosBulut) store.set(a, b);
  await k.soru();
  k.panel.istekler = [];
});

const patronId = () => k.db.select().from(k.schema.users).all().find((x) => x.role === 'patron')!.id;
const pinDegistir = () => k.h.ok('patron', 'PATCH', `/admin/users/${patronId()}`, { pin: YENI_PIN });

/** Uygulanmış iki deneme sayımı; satışlar önce, arada ve sonra; panelde açık, okutması olmayan bir sayım; PIN'i değişmiş patron */
async function magaza() {
  await k.gunAc();
  await k.fis(1, 'mal_kabul', [[3, 100], [4, 50], [5, 9]]);
  await k.satis([[3, 5]]);
  await k.say(11, [[3, 100], [4, 50], [5, 9]]);
  await k.satis([[3, 4], [4, 2]]);
  await k.say(12, [[3, 96], [4, 48]], { bolum: [3, 4] });
  await k.satis([[4, 1], [5, 3]]);
  k.panel.acik = [{ id: 13, tur: 'sayim', kapsam: 'tam', acildi: new Date(k.simdi()).toISOString() }];
  await k.liste();
  await k.gunKapat();
  await pinDegistir();
  k.panel.istekler = [];
}

const nabiz = async () => expect(await merkez.merkezBeat(k.ilerle(1000))).toBe(true);
const panel = async (kim: UyeRolu = 'sahip') => (await cagir<KontrolPaneli>(kim, 'GET', 'kontrol/durum')).body;
const gonder = (veri: unknown, kim: UyeRolu = 'sahip') => cagir<{ code?: string; error?: string; komut: KontrolGecmisi }>(kim, 'POST', 'kontrol/komut', { tur: 'deneme.bitir', veri });
/** Sahip sayıları getirir: komut buluta girer, kasa alır, özet geri gelir */
async function sayilar(): Promise<DenemeOnizlemesi> {
  await nabiz();
  const r = await gonder({ islem: 'onizle' });
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  await nabiz();
  const p = await panel();
  expect(p.gecmis[0]).toMatchObject({ id: r.body.komut.id, tur: 'deneme.bitir' });
  return p.durum!.deneme!;
}
const bitirVerisi = (d: DenemeOnizlemesi, ek: Partial<DenemeBitir> = {}): DenemeBitir => ({ islem: 'bitir', iz: d.sayilar!.iz, ...(d.sayilar!.gorulmeli ? { gordum: true } : {}), onay: d.sube, ...ek });

let sira = 0;
/** Bulutun imzaladığı gibi bir komut (yalnız kasanın denetimlerini sınamak için) */
function komut(veri: unknown, o: { rol?: UyeRolu; at?: number; secret?: string; kurulum?: string; id?: string } = {}): KomutKaydi {
  const d = komutDogrula('deneme.bitir', veri);
  if (!d.ok) throw new Error(d.hata);
  const c = { id: o.id ?? `k_deneme${String(++sira).padStart(4, '0')}abcdefghij`, tur: d.tur, veri: d.veri, at: o.at ?? Date.now(), kim: SAHIP, kurulum: o.kurulum ?? kurulum, rol: o.rol ?? 'sahip' };
  return { ...c, ozet: 'x', imza: createHmac('sha256', o.secret ?? SECRET).update(imzaMetni(c)).digest('base64url') };
}
async function uygula(c: KomutKaydi): Promise<KomutSonucu | undefined> {
  await kontrol.kontrolYaniti({ durumIste: false, komutlar: [c] });
  return k.ayar.getSyncState<KomutSonucu[]>('kontrol.sonuclar')?.find((s) => s.id === c.id);
}
const denetim = (action: string) => k.db.select().from(k.schema.auditLog).all().filter((a) => a.action === action);

/** Satış, stok, belge ve gün satırları; reddin kendi kaydı (denetim, komutun izi) dışında hiçbir şey değişmemeli */
const veriler = () => {
  const { audit_log: _a, sync_state: _s, outbox: _o, ...g } = k.goruntu();
  return { g, yedek: k.yedekler(), deneme: k.ayar.trainingMode() };
};
async function silinmez(is: () => Promise<unknown>) {
  const once = veriler();
  const r = await is();
  expect(veriler()).toEqual(once);
  return r;
}
const YARIDA = 'İşlem yarıda kaldı (kasa yeniden başladı); sonucu kasada denetleyin';
const gercekSqlite = () => 'function' in k.c.sqlite;

describe('buluttan kasaya bütün yol', () => {
  beforeEach(magaza);

  it('sayılar gelir, sahip bitirir: sayımlar ve belgeler kalır, satış, ödeme ve gün kalmaz, panelin devir iletileri sırada', async () => {
    const oncekiBelgeler = k.db.select().from(k.schema.stockDocsApplied).all();
    const oncekiHareket = k.db.select().from(k.schema.stockMoves).all().filter((m) => m.ref != null && ['1', '11', '12'].includes(m.ref));
    const acik = k.sb.belgeOkutmaDurumu(13);
    expect(acik).toMatchObject({ acik: true });
    const once = veriler();
    const d = await sayilar();
    // Sayıları getirmek hiçbir şeyi değiştirmez
    expect(veriler()).toEqual(once);
    expect(d.engel).toBeUndefined();
    expect(d.sayilar).toMatchObject({ kalan: { sayim: 2, malKabul: 1 }, silinen: { satis: 3, odeme: 3, gun: 1 }, panelDisi: 0 });
    expect([...d.sayilar!.kapanan].sort()).toEqual(k.db.select().from(k.schema.users).all().filter((x) => x.active && x.role !== 'patron').map((x) => x.name).sort());
    // Kasadaki pencerenin sayılarıyla aynı
    await k.h.login('patron', YENI_PIN);
    const pencere = await k.h.ok<{ kalan: unknown; silinen: unknown; ek: unknown; degisen: number }>('patron', 'GET', '/admin/deneme/bitir-stoklu');
    expect(d.sayilar).toMatchObject({ kalan: pencere.kalan, silinen: pencere.silinen, ek: pencere.ek, degisen: pencere.degisen });

    const r = await gonder(bitirVerisi(d));
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.komut.ozet).toBe('Denemeyi bitir: yalnız deneme satışları silinir, stok ve sayımlar kalır');
    await nabiz();

    const { orders, orderItems, payments, businessDays, stockDocsApplied, stockMoves } = k.schema;
    for (const t of [orders, orderItems, payments, businessDays]) expect(k.db.select().from(t).all()).toEqual([]);
    expect(k.ayar.trainingMode()).toBe(false);
    expect(k.db.select().from(stockDocsApplied).all().map((b) => [b.panelDocId, b.appliedAt])).toEqual(oncekiBelgeler.map((b) => [b.panelDocId, b.appliedAt]));
    // Sayılan adetler: son sayımın saydığı, satış hiç olmamış gibi
    expect([k.bakiye(3), k.bakiye(4), k.bakiye(5)]).toEqual([96, 48, 9]);
    expect(k.db.select().from(stockMoves).all().filter((m) => m.ref === '1').length).toBe(oncekiHareket.filter((m) => m.ref === '1').length);
    expect(k.sb.belgeOkutmaDurumu(13)).toEqual({ ...acik, egitim: false });
    // Panele devir iletisi sırada
    const gecis = k.db.select().from(k.schema.outbox).all().filter((x) => (x.target as string) === 'lafmaliyet-stok-gecis').map((x) => (x.payload as unknown as { govde: Gecis }).govde);
    expect(gecis).toHaveLength(1);
    expect(gecis[0]).toMatchObject({ neden: 'deneme_bitti' });
    expect(gecis[0]!.belgeler.map((b) => b[0]).sort()).toEqual([1, 11, 12]);

    // Sonuç: sayılar, sayımlar ve yedeğin yeri; kart kalkar
    const p = await panel();
    expect(p.gecmis[0]).toMatchObject({ id: r.body.komut.id, durum: 'uygulandi' });
    expect(p.gecmis[0]!.mesaj).toMatch(/^Deneme bitti, gerçek kullanım başladı: 3 satış ve 1 gün silindi, 2 sayım kaldı\. Yedek kasada, bulut yedeği kurulu değil/);
    expect(p.gecmis[0]!.mesaj!.length).toBeLessThanOrEqual(300);
    expect(sunucuMetni('en', p.gecmis[0]!.mesaj!)).toMatch(/^The trial ended and real use started: deleted sales 3, deleted days 1, counts kept 2\. The backup is on the till; cloud backup isn’t set up/);
    expect(p.durum!.turler).toEqual(ESKI_TURLER);
    expect(p.durum).not.toHaveProperty('deneme');
    if (gercekSqlite()) expect(k.yedekler().filter((x) => x.includes('deneme-oncesi'))).toHaveLength(1);
    // Denetim satırı uzaktan kişiyi taşır; patron yeni PIN'iyle girer, örnek PIN'li hesaplar kapalı
    expect(denetim('uzaktan.red')).toEqual([]);
    const satir = k.db.select().from(k.schema.auditLog).all().filter((a) => a.action.startsWith('deneme.'));
    expect(satir.some((a) => a.message.includes(SAHIP))).toBe(true);
    expect((await k.h.call('', 'POST', '/auth/login', { pin: YENI_PIN })).status).toBe(200);
    expect((await k.h.call('', 'POST', '/auth/login', { pin: PINS.kasa })).status).not.toBe(200);
  });

  it('bulut: yalnız sahip; yazılan ad, görülen sayılar, açık gün, bağlantı ve yetenek denetlenir', async () => {
    await nabiz();
    for (const [kim, kod] of [['yonetici', 'not_allowed'], ['izleyici', 'remote_readonly']] as const) {
      const r = await gonder({ islem: 'onizle' }, kim);
      expect([r.status, r.body.code]).toEqual([403, kod]);
    }
    const iz = 'a'.repeat(32);
    const kod = async (veri: unknown) => {
      const r = await gonder(veri);
      return [r.status, r.body.code];
    };
    expect(await kod({ islem: 'bitir', iz, onay: 'x' })).toEqual([409, 'sayilar_eski']);
    const d = await sayilar();
    expect(await kod(bitirVerisi(d, { iz }))).toEqual([409, 'sayilar_degisti']);
    expect(await kod(bitirVerisi(d, { onay: `${d.sube} 2` }))).toEqual([409, 'sube_adi_tutmadi']);
    expect(await kod(bitirVerisi(d, { onay: '  ' }))).toEqual([400, 'bad_body']);
    expect(await kod({ islem: 'stokSil', iz, onay: d.sube })).toEqual([400, 'bad_body']);
    // Sayılar yarım saatten eski, kasa bağlı
    k.ilerle(DENEME_SAYI_OMRU_MS + 11 * 60_000);
    await nabiz();
    expect(await kod(bitirVerisi(d))).toEqual([409, 'sayilar_eski']);
    // Gün açık
    k.ertesiGun();
    const d2 = await sayilar();
    await k.gunAc();
    await nabiz();
    expect(await kod(bitirVerisi(d2))).toEqual([409, 'day_open']);
    expect((await gonder(bitirVerisi(d2))).body.error).toBe(cevir('tr', 'hata.day_open.deneme'));
    // Kasa çevrimdışı
    k.ilerle(60 * 60_000);
    expect(await kod({ islem: 'onizle' })).toEqual([409, 'kasa_cevrimdisi']);
    expect(Object.keys(JSON.parse([...store].find(([x]) => x.includes('kontrol:komut:'))?.[1] ?? '{}'))).toEqual([]);
  });

  it('türü bildirmeyen kasaya komut gitmez', async () => {
    k.ayar.updateSettings({ liveSince: k.simdi() });
    await nabiz();
    const r = await gonder({ islem: 'onizle' });
    expect([r.status, r.body.code]).toEqual([409, 'kasa_eski']);
  });

  it('önizlemeyle bitirme arasında sayı değişir: kasa reddeder, hiçbir şey silinmez, sayılar yeniden istenir', async () => {
    const d = await sayilar();
    const r = await gonder(bitirVerisi(d));
    expect(r.status).toBe(200);
    let once: unknown;
    // Komut yoldayken panelden bir mal kabul uygulanır
    nabizdan = async () => {
      await k.fis(2, 'mal_kabul', [[6, 1]]);
      once = veriler();
    };
    await nabiz();
    expect(veriler()).toEqual(once);
    const p = await panel();
    expect(p.gecmis[0]).toMatchObject({ id: r.body.komut.id, durum: 'reddedildi', mesaj: cevir('tr', 'hata.sayilar_degisti') });
    expect(p.durum).not.toHaveProperty('deneme');
    expect(p.durum!.turler).toEqual([...ESKI_TURLER, 'deneme.bitir']);
  });

  it('kasanın aldığı ama sonucunu bildiremediği istek panelde alınmış görünür, geri alınamaz', async () => {
    const d = await sayilar();
    const r = await gonder(bitirVerisi(d));
    const bekleyen = async () => (await panel()).bekleyen.find((b) => b.id === r.body.komut.id)!;
    expect(await bekleyen()).not.toHaveProperty('teslim');
    // Bulut komutu verir, kasa yanıtı işlemeden kesilir
    nabizdan = async () => {
      throw new Error('kesinti');
    };
    expect(await merkez.merkezBeat(k.ilerle(3000))).toBe(false);
    const b = await bekleyen();
    expect(b).toMatchObject({ teslim: true });
    const p = await panel();
    expect(denemeNedeni(p, k.simdi())!.getir).toMatch(/^Kasa isteği aldı/);
    expect(iptalNedeni(p, b)).toBe(cevir('tr', 'kontrol.neden.kasaAldi'));
    expect((await cagir('sahip', 'POST', 'kontrol/iptal', { id: b.id })).body).toMatchObject({ code: 'delivered' });
  });

  it('bulut yedeği kuruluysa yedek silmeden önce buluta da gider; gidemezse bitirme durmaz, sonuç söyler', async ({ skip }) => {
    skip(!gercekSqlite(), 'demoda diske yedek yazılmaz');
    const { env } = await import('../server/env');
    const sessiz = vi.spyOn(console, 'error').mockImplementation(() => {});
    Object.assign(env, { cloudUrl: ORIGIN });
    try {
      for (const gider of [true, false]) {
        if (!gider) {
          sifirla();
          await k.soru();
          await magaza();
        }
        bulutYedegi = gider ? { satis: [] } : null;
        const d = await sayilar();
        expect((await gonder(bitirVerisi(d))).status).toBe(200);
        await nabiz();
        expect((await panel()).gecmis[0]).toMatchObject({ durum: 'uygulandi', mesaj: expect.stringContaining(cevir('tr', gider ? 'sunucu.deneme.yedekBulutta' : 'sunucu.deneme.yedekGitmedi')) });
        // Yüklenirken satışlar hâlâ kasadaydı
        if (gider) expect(bulutYedegi!.satis).toEqual([3]);
        expect(k.db.select().from(k.schema.orders).all()).toEqual([]);
      }
    } finally {
      bulutYedegi = null;
      Object.assign(env, { cloudUrl: '' });
      sessiz.mockRestore();
    }
  });

  it('bitirme sürerken kasadan başka nabızlar da giderse istek yarıda kalmış sayılmaz: tek sonuç, uygulandı', async ({ skip }) => {
    skip(!gercekSqlite(), 'demoda diske yedek yazılmaz');
    const { env } = await import('../server/env');
    Object.assign(env, { cloudUrl: ORIGIN });
    try {
      const d = await sayilar();
      const r = await gonder(bitirVerisi(d));
      const { id } = r.body.komut;
      const arada: unknown[] = [];
      bulutYedegi = {
        satis: [],
        yuklerken: async () => {
          for (let i = 0; i < 2; i++) {
            expect(await merkez.merkezBeat(k.ilerle(1000), true)).toBe(true);
            const p = await panel();
            arada.push([p.bekleyen.map((b) => b.id), p.gecmis.some((g) => g.id === id), kontrol.komutDurumu(id)]);
          }
        },
      };
      await nabiz();
      // Yedek yüklenirken istek hâlâ sürüyor: kuyrukta, sonucu yok
      expect(arada).toEqual([[[id], false, null], [[id], false, null]]);
      expect((await panel()).gecmis.filter((g) => g.id === id)).toEqual([expect.objectContaining({ durum: 'uygulandi', mesaj: expect.stringMatching(/^Deneme bitti/) })]);
      expect(kontrol.komutDurumu(id)).toBe('uygulandi');
      expect(k.db.select().from(k.schema.orders).all()).toEqual([]);
      expect(denetim('deneme.bitir')).toHaveLength(1);
      expect(denetim('uzaktan.red')).toEqual([]);
    } finally {
      bulutYedegi = null;
      Object.assign(env, { cloudUrl: '' });
    }
  });

  it('kasanın 30 dakikada almadığı istek, kasanın saati geri de olsa artık verilmez; Geçmiş süresini söyler', async () => {
    const d = await sayilar();
    for (const [veri, neden] of [[bitirVerisi(d), 'sunucu.deneme.eskidi'], [{ islem: 'onizle' }, 'sunucu.deneme.sayiEskidi']] as const) {
      await nabiz();
      const r = await gonder(veri);
      expect(r.status, JSON.stringify(r.body)).toBe(200);
      k.ilerle(GUN_SONU_OMRU_MS + 60_000);
      await silinmez(async () => {
        // Kasanın saati 4 dakika geride: kendi hesabıyla istek daha taze
        expect(await merkez.merkezBeat(k.simdi() - 4 * 60_000)).toBe(true);
      });
      const p = await panel();
      expect(p.bekleyen).toEqual([]);
      expect(p.gecmis[0]).toMatchObject({ id: r.body.komut.id, durum: 'reddedildi', mesaj: cevir('tr', neden) });
    }
    expect(k.db.select().from(k.schema.orders).all()).toHaveLength(3);
  });

  it('kasanın aldığı istek süresi dolsa da kuyrukta kalır: sonucunu kasa söyler', async () => {
    const d = await sayilar();
    const { id } = (await gonder(bitirVerisi(d))).body.komut;
    nabizdan = async () => {
      throw new Error('kesinti');
    };
    expect(await merkez.merkezBeat(k.ilerle(3000))).toBe(false);
    k.ilerle(GUN_SONU_OMRU_MS + 60_000);
    expect((await panel()).bekleyen).toEqual([expect.objectContaining({ id, teslim: true })]);
    await silinmez(nabiz);
    // Kasanın kendi reddi: kaydında da durur
    expect((await panel()).gecmis[0]).toMatchObject({ id, durum: 'reddedildi', mesaj: cevir('tr', 'sunucu.deneme.eskidi') });
    expect(denetim('uzaktan.red')).toHaveLength(1);
  });

  it('yedek alınamazsa hiçbir şey silinmez', async ({ skip }) => {
    skip(!gercekSqlite(), 'demoda diske yedek yazılmaz');
    const d = await sayilar();
    await gonder(bitirVerisi(d));
    const sessiz = vi.spyOn(console, 'error').mockImplementation(() => {});
    const yedek = vi.spyOn(k.c.sqlite, 'backup').mockRejectedValueOnce(new Error('disk dolu'));
    await silinmez(nabiz);
    expect(yedek).toHaveBeenCalledTimes(1);
    yedek.mockRestore();
    sessiz.mockRestore();
    expect((await panel()).gecmis[0]).toMatchObject({ durum: 'reddedildi' });
    expect(k.db.select().from(k.schema.orders).all()).toHaveLength(3);
  });
});

describe('kasa kendi denetler', () => {
  beforeEach(magaza);
  const onizle = async () => {
    expect(await uygula(komut({ islem: 'onizle' }))).toMatchObject({ durum: 'uygulandi' });
    return kontrol.kontrolDurumu().deneme!;
  };

  it('gün açık: önizleme nedeni özete yazar, bitirme reddedilir', async () => {
    k.ertesiGun();
    const d = await onizle();
    await k.gunAc();
    await silinmez(async () => {
      // Kartın söylediği yol: Kasa'ya gitmek değil, aynı sayfadaki gün sonu kartı
      const mesaj = cevir('tr', 'hata.day_open.deneme');
      expect(await uygula(komut(bitirVerisi(d)))).toMatchObject({ durum: 'reddedildi', mesaj });
      expect(await uygula(komut({ islem: 'onizle' }))).toMatchObject({ durum: 'reddedildi', mesaj });
    });
    expect(kontrol.kontrolDurumu().deneme).toMatchObject({ engel: { kod: 'day_open', anahtar: 'hata.day_open.deneme' } });
  });

  it('kasadaki pencerenin ladmin kapısı kasada kalır, sahibin imzalı komutunu durdurmaz', async () => {
    const { acilisBelleginiSil, ladminGerekli } = await import('../server/sync/ladmin-acilis');
    acilisUcu = true;
    try {
      await k.h.login('patron', YENI_PIN);
      // Pencere açılınca kasa panelin açılış ucunu yoklar
      await k.h.ok('patron', 'GET', '/admin/acilis');
      expect(ladminGerekli()).toBe(true);
      const pencere = await k.h.ok<{ parmak: string }>('patron', 'GET', '/admin/deneme/bitir-stoklu');
      await silinmez(async () => {
        const r = await k.h.call<{ code: string }>('patron', 'POST', '/admin/deneme/bitir-stoklu', { pin: YENI_PIN, parmak: pencere.parmak, gordum: true });
        expect([r.status, r.json.code]).toEqual([409, 'ladmin_gerekli']);
      });
      const d = await onizle();
      expect(await uygula(komut(bitirVerisi(d)))).toMatchObject({ durum: 'uygulandi' });
      expect(k.db.select().from(k.schema.orders).all()).toEqual([]);
    } finally {
      acilisUcu = false;
      acilisBelleginiSil();
    }
  });

  it('silme işlendikten sonra kapanan kasa komutu uygulandı diye bildirir, sonucuyla', async () => {
    const d = await onizle();
    const c = komut(bitirVerisi(d));
    const sessiz = vi.spyOn(console, 'error').mockImplementation(() => {});
    // Sonuç yazılamadan kesilir: silme işlenmiştir, komutun izi "yarıda" kalır
    k.db.run(sql.raw("CREATE TRIGGER kesinti BEFORE INSERT ON sync_state WHEN NEW.key = 'kontrol.sonuclar' BEGIN SELECT RAISE(ABORT, 'kesinti'); END"));
    try {
      expect(await uygula(c)).toBeUndefined();
    } finally {
      k.db.run(sql.raw('DROP TRIGGER kesinti'));
      sessiz.mockRestore();
    }
    expect(k.db.select().from(k.schema.orders).all()).toEqual([]);
    const { audit_log: denetimOnce } = k.goruntu();
    // Yeniden açılan kasaya bulut aynı komutu yeniden verir
    expect(await uygula(c)).toMatchObject({ durum: 'uygulandi', mesaj: expect.stringMatching(/^Deneme bitti, gerçek kullanım başladı: 3 satış ve 1 gün silindi, 2 sayım kaldı\. Yedek kasada, bulut yedeği kurulu değil/) });
    expect(k.goruntu().audit_log).toEqual(denetimOnce);
    expect(denetim('deneme.bitir')).toHaveLength(1);
    // Denemeyi bitirmeyen yarım komut uygulandı sayılmaz; neyin olmadığını söyler
    const oteki = komut(bitirVerisi(d));
    k.ayar.setSyncState('kontrol.islenen', [{ id: oteki.id, durum: 'reddedildi', mesaj: YARIDA, at: Date.now(), komutAt: oteki.at }]);
    expect(await uygula(oteki)).toMatchObject({ durum: 'reddedildi', mesaj: cevir('tr', 'sunucu.deneme.yarida') });
  });

  it('silmeden önce kapanan kasa komutu uygulamaz; hiçbir şeyin silinmediğini söyler, kasaya göndermez', async () => {
    const d = await onizle();
    // Yalnız sayıları isteyene "denemeyi bitirmeden" denmez
    for (const [veri, anahtar] of [[bitirVerisi(d), 'sunucu.deneme.yarida'], [{ islem: 'onizle' }, 'sunucu.deneme.sayiYarida']] as const) {
      const mesaj = cevir('tr', anahtar);
      expect(mesaj).toMatch(/hiçbir şey sil/);
      const c = komut(veri);
      k.ayar.setSyncState('kontrol.islenen', [{ id: c.id, durum: 'reddedildi', mesaj: YARIDA, at: Date.now(), komutAt: c.at }]);
      await silinmez(async () => {
        expect(await uygula(c)).toMatchObject({ durum: 'reddedildi', mesaj });
        // Sonucu bildirildikten sonra yeniden gelirse aynı yanıt
        k.ayar.setSyncState('kontrol.sonuclar', []);
        expect(await uygula(c)).toMatchObject({ durum: 'reddedildi', mesaj });
      });
    }
  });

  it('bütün patronlar örnek PIN ile: reddedilir ve hesap çalışmayı sürdürür', async () => {
    const d = await onizle();
    const { hashPin } = auth;
    k.db.update(k.schema.users).set({ pinHash: hashPin(PINS.patron) }).where(eq(k.schema.users.id, patronId())).run();
    await silinmez(async () => {
      expect(await uygula(komut({ islem: 'onizle' }))).toMatchObject({ durum: 'reddedildi', mesaj: cevir('tr', 'hata.patron_ornek_pin') });
      expect(kontrol.kontrolDurumu().deneme).toMatchObject({ engel: { kod: 'patron_ornek_pin', anahtar: 'hata.patron_ornek_pin' } });
      expect(await uygula(komut(bitirVerisi(d)))).toMatchObject({ durum: 'reddedildi' });
    });
    expect((await k.h.call('', 'POST', '/auth/login', { pin: PINS.patron })).status).toBe(200);
  });

  it('panelden gelen ilk patron PIN’i örnek PIN’li hesabı beklerken reddedilir', async () => {
    // PIN'i değişmiş patronun yanında örnek PIN'li ikinci patron
    const p = k.db.select().from(k.schema.users).all().find((x) => x.role === 'patron')!;
    k.db.insert(k.schema.users).values({ ...p, id: 'patron-iki', name: 'Patron İki', pinHash: auth.hashPin(PINS.patron) }).run();
    const { personeliSakla } = await import('../server/services/ilk-personel');
    personeliSakla(null, [{ rol: 'patron', ad: 'Örnek Kişi', pinHash: 'a'.repeat(64) }] as Parameters<typeof personeliSakla>[1]);
    await silinmez(async () => expect(await uygula(komut({ islem: 'onizle' }))).toMatchObject({ durum: 'reddedildi', mesaj: cevir('tr', 'hata.ilk_personel_bekliyor') }));
    // Bekleyen kişi yokken önizleme onun kapanacağını yazar
    personeliSakla(null, []);
    expect((await onizle()).sayilar!.kapanan).toContain('Patron İki');
  });

  it('yönetici ve izleyici imzalı komutla da bitiremez', async () => {
    const d = await onizle();
    await silinmez(async () => {
      for (const rol of ['yonetici', 'izleyici'] as const) for (const veri of [{ islem: 'onizle' }, bitirVerisi(d)]) expect(await uygula(komut(veri, { rol })), rol).toMatchObject({ durum: 'reddedildi' });
    });
    expect((await uygula(komut({ islem: 'onizle' }, { rol: 'yonetici' })))!.mesaj).toBe('Denemeyi uzaktan yalnız sahip bitirir');
  });

  it('eskimiş, başka kasaya ait, yanlış imzalı ve oynanmış komut uygulanmaz', async () => {
    const d = await onizle();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await silinmez(async () => {
      const eski = await uygula(komut(bitirVerisi(d), { at: Date.now() - GUN_SONU_OMRU_MS - 1000 }));
      expect(eski).toMatchObject({ durum: 'reddedildi', mesaj: cevir('tr', 'sunucu.deneme.eskidi') });
      const eskiSayi = await uygula(komut({ islem: 'onizle' }, { at: Date.now() - GUN_SONU_OMRU_MS - 1000 }));
      expect(eskiSayi).toMatchObject({ durum: 'reddedildi', mesaj: cevir('tr', 'sunucu.deneme.sayiEskidi') });
      expect((await uygula(komut(bitirVerisi(d), { kurulum: 'baska-kasa' })))!.mesaj).toMatch(/^İmza tutmadı/);
      expect((await uygula(komut(bitirVerisi(d), { secret: 'y'.repeat(40) })))!.mesaj).toMatch(/^İmza tutmadı/);
      const c = komut({ islem: 'onizle' });
      expect((await uygula({ ...c, veri: bitirVerisi(d) }))!.mesaj).toMatch(/^İmza tutmadı/);
    });
  });

  it('aynı komut ikinci kez gelirse yeniden uygulanmaz', async () => {
    const d = await onizle();
    const c = komut(bitirVerisi(d));
    expect(await uygula(c)).toMatchObject({ durum: 'uygulandi' });
    const once = k.goruntu();
    expect(await uygula(c)).toMatchObject({ durum: 'uygulandi' });
    expect(k.goruntu()).toEqual(once);
  });

  it('iki bitirme aynı nabızda gelirse ikincisi denemenin zaten bittiğini söyler', async () => {
    const d = await onizle();
    const [bir, iki] = [komut(bitirVerisi(d)), komut(bitirVerisi(d))];
    await kontrol.kontrolYaniti({ durumIste: false, komutlar: [bir, iki] });
    const sonuc = (id: string) => k.ayar.getSyncState<KomutSonucu[]>('kontrol.sonuclar')!.find((s) => s.id === id);
    expect(sonuc(bir.id)).toMatchObject({ durum: 'uygulandi' });
    expect(sonuc(iki.id)).toMatchObject({ durum: 'reddedildi', mesaj: cevir('tr', 'hata.deneme.zatenBasladi') });
    // Sonradan gelen sayı isteği de aynı yanıtı alır
    expect(await uygula(komut({ islem: 'onizle' }))).toMatchObject({ durum: 'reddedildi', mesaj: cevir('tr', 'hata.deneme.zatenBasladi') });
  });

  it('ürün satırları ya da panele yazılamayanlar değişirse toplamlar aynı kalsa da bitirme reddedilir', async () => {
    const ilkSatir = (ek: (x: any) => object) => (r: any) => ({ ...r, degisimler: r.degisimler.map((x: any, i: number) => (i ? x : { ...x, ...ek(x) })) });
    try {
      for (const kur of [ilkSatir((x) => ({ sonra: x.sonra + 1000 })), ilkSatir((x) => ({ rafaBak: !x.rafaBak })), (r: any) => ({ ...r, panelDisi: [...r.panelDisi, r.degisimler[0].productId] })]) {
        const d = await onizle();
        expect(d.sayilar!.liste.length).toBeGreaterThan(0);
        derleme.kur = kur;
        await silinmez(async () => expect(await uygula(komut(bitirVerisi(d)))).toMatchObject({ durum: 'reddedildi', mesaj: cevir('tr', 'hata.sayilar_degisti') }));
        derleme.kur = null;
      }
    } finally {
      derleme.kur = null;
    }
  });

  it('listenin satırı yer başına, ürün sayısı ürün başınadır', async () => {
    // Aynı ürün hem mağazada hem depoda: iki satır, bir ürün
    derleme.kur = (r) => ({ ...r, degisimler: [{ ...r.degisimler[0], yer: null }, { ...r.degisimler[0], yer: 4 }] });
    try {
      expect((await onizle()).sayilar).toMatchObject({ toplam: 2, urun: 1 });
    } finally {
      derleme.kur = null;
    }
  });

  it('yazılan ad, eski sayılar, görülmeyen liste ve kasadaki kapalı anahtar', async () => {
    const d = await onizle();
    await silinmez(async () => {
      expect((await uygula(komut(bitirVerisi(d, { onay: 'Başka Şube' }))))!.mesaj).toBe(cevir('tr', 'hata.sube_adi_tutmadi'));
      k.ilerle(DENEME_SAYI_OMRU_MS + 11 * 60_000);
      expect((await uygula(komut(bitirVerisi(d))))!.mesaj).toBe(cevir('tr', 'hata.sayilar_eski'));
    });
    k.ayar.updateSettings({ remoteControl: false });
    await silinmez(async () => expect((await uygula(komut({ islem: 'onizle' })))!.mesaj).toBe(cevir('tr', 'sunucu.deneme.uzaktanKapali')));
    k.ayar.updateSettings({ remoteControl: true });
    // Büyük küçük harf ve boşluk fark etmez
    const d2 = await onizle();
    expect((await uygula(komut({ islem: 'onizle' }, { at: Date.now() + 60 * 60_000 })))!.mesaj).toBe(cevir('tr', 'sunucu.deneme.saatIleride'));
    expect(await uygula(komut(bitirVerisi(d2, { onay: `  ${d2.sube.toLowerCase()} ` })))).toMatchObject({ durum: 'uygulandi' });
  });
});

describe('uzaktan kimlik yalnız bu yola girer', () => {
  beforeEach(magaza);
  /** Süreç içi istek (server/sync/kontrol.ts gibi) */
  async function icten(method: string, yol: string, govde?: unknown, rol: 'sahip' | 'yonetici' = 'sahip') {
    const { createApp } = await import('../server/app');
    const req = new Request(`http://kasa.local/api${yol}`, { method, headers: { 'content-type': 'application/json' }, body: govde === undefined ? undefined : JSON.stringify(govde) });
    auth.internalActors.set(req, auth.remoteActor(SAHIP, rol));
    const res = await createApp().request(req);
    return { status: res.status, json: (await res.json()) as { code?: string } };
  }

  it('stoğu silen yol, gün silme, kafenin bitirmesi, gerçek günleri silme ve kasadaki pencerenin ucu reddeder', async () => {
    const gun = k.db.select().from(k.schema.businessDays).all()[0]!.id;
    const pin = { pin: YENI_PIN, newPin: '593716' };
    await silinmez(async () => {
      for (const [m, yol, g] of [
        ['GET', '/admin/deneme/temiz-baslangic'],
        ['POST', '/admin/deneme/temiz-baslangic', { ...pin, stokSil: true, soz: 'STOĞU DA SİL', parmak: 'x' }],
        ['POST', `/cash/days/${gun}/delete`, { pin: YENI_PIN, stokDuzelsin: true }],
        ['POST', '/admin/deneme/bitir', pin],
        ['POST', '/admin/deneme/bitir', { ...pin, purgeReal: true }],
        ['GET', '/admin/deneme/bitir-stoklu'],
        ['GET', '/admin/deneme/bitir-stoklu?purgeReal=1'],
        ['POST', '/admin/deneme/bitir-stoklu', { ...pin, parmak: 'x', gordum: true }],
      ] as [string, string, unknown?][]) {
        const r = await icten(m, yol, g);
        expect(r.status, `${m} ${yol} ${JSON.stringify(r.json)}`).toBeGreaterThanOrEqual(400);
        expect(r.status, `${m} ${yol}`).toBeLessThan(500);
      }
      // Servisin kendisi de gerçek günleri silmeyi uzaktan yolda reddeder
      const { stokluBitirmeDenetimi } = await import('../server/services/deneme-stoklu');
      expect(() => stokluBitirmeDenetimi(auth.remoteActor(SAHIP), { uzaktan: true, purgeReal: true, parmak: 'x' })).toThrow(expect.objectContaining({ code: 'yarim_gecis' }));
    });
  });

  it('yeni uçlar kasadaki hesaplara, uzaktan yöneticiye ve ağa kapalı', async () => {
    k.h.tokens.patron = (await k.h.ok<{ token: string }>('', 'POST', '/auth/login', { pin: YENI_PIN })).token;
    await silinmez(async () => {
      for (const [yol, g] of [['/admin/deneme/uzaktan/onizle', {}], ['/admin/deneme/uzaktan/bitir', { iz: 'a'.repeat(32), onay: 'x' }]] as const) {
        expect((await k.h.call<{ code: string }>('patron', 'POST', yol, g)).status, yol).toBe(403);
        expect((await k.h.call<{ code: string }>('mudur', 'POST', yol, g)).status, yol).toBe(403);
        expect((await k.h.call('', 'POST', yol, g)).status, yol).toBe(401);
        expect((await icten('POST', yol, g, 'yonetici')).status, yol).toBe(403);
      }
    });
  });
});

describe('öbür kasaların özeti bugünkü gibi', () => {
  const ozet = () => {
    // Saklı bir önizleme olsa da özete girmez
    k.ayar.setSyncState('kontrol.deneme', { at: Date.now(), sube: 'Örnek', engel: { kod: 'day_open', metin: 'x' } });
    const d = kontrol.kontrolDurumu();
    expect(d).not.toHaveProperty('deneme');
    expect(JSON.stringify(d.turler)).toBe(JSON.stringify(ESKI_TURLER));
  };

  it('yalnız denemesi süren, stoğu açık mağaza türü ekler; sayılar istenmeden özette alan yok', async () => {
    await magaza();
    expect(kontrol.kontrolDurumu().turler).toEqual([...ESKI_TURLER, 'deneme.bitir']);
    expect(kontrol.kontrolDurumu()).not.toHaveProperty('deneme');
  });

  it('gerçek kullanıma geçmiş mağaza', async () => {
    await magaza();
    k.ayar.updateSettings({ liveSince: Date.now() });
    ozet();
  });

  it('stoğu olmayan mağaza: komut imzalı da gelse uygulanmaz', async () => {
    await k.profiliKur(STOKSUZ);
    ozet();
    await silinmez(async () => expect(await uygula(komut({ islem: 'onizle' }))).toMatchObject({ durum: 'reddedildi' }));
  });
});

describe('kart', () => {
  it('yalnız sahipte ve kasa bildirince; gün açık, çevrimdışı, bekleyen istek ve eski sayılar nedeniyle', async () => {
    await magaza();
    expect(denemeNedeni(await panel(), k.simdi())).toBeNull();
    await nabiz();
    const bos = await panel();
    expect(denemeNedeni(bos, k.simdi())).toEqual({ getir: null, bitir: cevir('tr', 'denemeUzak.onceSayilar') });
    for (const kim of ['yonetici', 'izleyici'] as const) expect(denemeNedeni(await panel(kim), k.simdi())).toBeNull();
    const d = await sayilar();
    const p = await panel();
    expect(denemeNedeni(p, k.simdi())).toEqual({ getir: null, bitir: null });
    expect(denemeNedeni({ ...p, kasa: { ...p.kasa!, sonGorulme: k.simdi() + DENEME_SAYI_OMRU_MS } }, d.at + DENEME_SAYI_OMRU_MS + 1)!.bitir).toBe(cevir('tr', 'denemeUzak.eski'));
    expect(denemeNedeni({ ...p, kasa: { ...p.kasa!, gunAcik: true } }, k.simdi())!.getir).toBe(cevir('tr', 'denemeUzak.gunAcik'));
    expect(denemeNedeni(p, k.simdi() + 60 * 60_000)!.bitir).toBe(cevir('tr', 'denemeUzak.cevrimdisi'));
    await gonder(bitirVerisi(d));
    expect(denemeNedeni(await panel(), k.simdi())!.bitir).toMatch(/^İstek sırada: kasa alınca sonucu Geçmiş’te/);
  });
});

describe('sözleşme ve metinler', () => {
  it('şube adı: harf büyüklüğü ve boşluk fark etmez, boş ad hiçbir şeyle eşleşmez', () => {
    expect(subeAdiTutar(' örnek  şube ', 'Örnek Şube')).toBe(true);
    expect(subeAdiTutar('istiklal', 'İSTİKLAL')).toBe(true);
    expect(subeAdiTutar('Örnek', 'Örnek Şube')).toBe(false);
    expect(subeAdiTutar('', '')).toBe(false);
    // Yazılırken: adın başı hata sayılmaz, başka ad sayılır
    for (const x of ['', ' ör', 'ÖRNEK ', 'örnek şube']) expect(subeAdiBaslar(x, 'Örnek Şube'), x).toBe(true);
    for (const x of ['Başka', 'Örnek Şube 2']) expect(subeAdiBaslar(x, 'Örnek Şube'), x).toBe(false);
  });

  it('kasanın Türkçe sonucu İngilizce ekranda İngilizce', () => {
    for (const anahtar of ['sunucu.deneme.bitti', 'sunucu.deneme.bittiRaf'] as const)
      for (const yedek of ['sunucu.deneme.yedekBulutta', 'sunucu.deneme.yedekGitmedi', 'sunucu.deneme.yedekKasada'] as const) {
        const d = { satis: 12, gun: 3, sayim: 2, raf: 4 };
        expect(sunucuMetni('en', cevir('tr', anahtar, { ...d, yedek: cevir('tr', yedek) }))).toBe(cevir('en', anahtar, { ...d, yedek: cevir('en', yedek) }));
      }
    expect(DENEME_LISTE_EN_COK).toBe(50);
  });
});
