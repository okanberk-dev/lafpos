import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { anahtarImzaMetni, KOMUT_TURLERI, type KontrolDurumu, type UzaktanUye } from '../shared/kontrol';
import { ROLE_DEFAULTS } from '../shared/permissions';
import { TUMU } from '../shared/uzaktan-sube';
import { EYLEMLER, eylemSinifi, KAPSAM_EN_COK, kapsamKapisi, kapsamOku, subeListesi } from '../api/_kapsam';
import { ApiError } from '../src/lib/api';
import { listeAraligi, listeBayat, REMOTE_SLOW_POLL_MS, subeKapandi } from '../src/lib/remote';
import { istekKapsami, kapsamdan, SECILMEDI } from '../src/pages/kontrol/subeKapsami';
import { type UpstashCall, upstashCommand } from './fake-upstash';
import { REDIS_ONEKI, VERCEL_ALANI } from '@shared/eski-adlar';

/**
 * AsilPOS Uzaktan'da üye başına şube (M-K7; api/_kapsam.ts, docs/07-UZAKTAN-ERISIM.md §4). Sahip ve sınırsız üye her şeyi
 * eskisi gibi görür; sınırlı üye her eylemde yalnız kendi dükkânlarını. Eylemler elle sayılmaz: sınıf tablosunun bütünü
 * üzerinde dönülür, tablo da kaynakla karşılaştırılır. Veri uydurmadır.
 */
const ORIGIN = `https://${VERCEL_ALANI}`;
const SECRET = 's'.repeat(40);
const SAHIP = 'sahip@ornek.test';
const ORTAK = 'ortak@ornek.test';
const DAVET = 'KAPSAM-7K3P-Q92X';
const A = 'a'.repeat(24);
const B = 'b'.repeat(24);
const C = 'c'.repeat(24);
/** Hiç olmayan dükkân: küme dışıyla aynı yanıt */
const YOK = 'd'.repeat(24);
const SUBELER = { [A]: { ad: 'Bahçe', ciro: 111_100, para: null }, [B]: { ad: 'İskele', ciro: 222_200, para: null }, [C]: { ad: 'Mombasa', ciro: 333_300, para: { paraBirimi: 'KES', yerel: 'en-KE', kesir: 0 } } } as const;
const ASISTAN = {
  ELEVENLABS_API_KEY: 'xi-test-anahtari-0123456789',
  ELEVENLABS_POS_AGENT_ID: 'agent_kasa_test_123',
  AGENT_TOOL_SECRET: 'arac-gizli-degeri-'.padEnd(40, 'x'),
  AGENT_SESSION_SECRET: 'oturum-gizli-degeri-'.padEnd(40, 'y'),
  ELEVENLABS_WEBHOOK_SECRET: 'webhook-gizli-degeri-'.padEnd(40, 'z'),
};
const store = new Map<string, string>();
const log: UpstashCall[] = [];
/** Okunduğunda Redis'in düştüğü anahtar */
let dusen: string | null = null;
/** Bir komut işlenmeden hemen önce araya giren istek (yarış); bir kez çalışır */
let araya: { yazilan: string; yap: () => unknown } | null = null;
const ENV = ['ASILPOS_CLOUD_SECRET', 'ASILPOS_UYE_EPOSTA', 'ASILPOS_UYE_DAVET', 'KV_REST_API_URL', 'KV_REST_API_TOKEN', 'ASILPOS_UZAKTAN_DEMO', 'ASILPOS_UZAKTAN_PAROLA', 'ASILPOS_UZAKTAN_PAROLA_GEREKLI', 'VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY', ...Object.keys(ASISTAN)];
const saved: Record<string, string | undefined> = {};

const api = () => import('../api/uzaktan');
interface Yanit<T = any> {
  status: number;
  body: T;
  text: string;
}
async function call<T = any>(method: string, path: string, opts: { body?: unknown; token?: string; shop?: string; sorgu?: string; headers?: Record<string, string> } = {}): Promise<Yanit<T>> {
  const { GET, POST } = await api();
  const headers: Record<string, string> = { 'x-forwarded-for': '10.0.0.9', origin: ORIGIN, ...opts.headers };
  if (opts.token) headers.authorization = `Bearer ${opts.token}`;
  if (opts.shop) headers['x-laf-dukkan'] = opts.shop;
  const body = method === 'GET' ? undefined : JSON.stringify(opts.body ?? {});
  const res = await (method === 'GET' ? GET : POST)(new Request(`${ORIGIN}/api/uzaktan?yol=${path}${opts.sorgu ? `&${opts.sorgu}` : ''}`, { method, headers, body }));
  const text = await res.text();
  let veri: unknown = null;
  try {
    veri = text ? JSON.parse(text) : null;
  } catch {
    veri = text;
  }
  return { status: res.status, body: veri as T, text };
}

const bugun = () => new Date(Date.now() + 3 * 3600_000 - 5 * 3600_000).toISOString().slice(0, 10);
const durumOf = (kurulum: string): KontrolDurumu => ({
  v: 1,
  at: Date.now(),
  acik: true,
  turler: [...KOMUT_TURLERI],
  anahtar: 'MIIBIjANBgkqh',
  anahtarImza: createHmac('sha256', SECRET).update(anahtarImzaMetni(kurulum, 'MIIBIjANBgkqh')).digest('base64url'),
  personel: [{ id: 'p1', ad: `${SUBELER[kurulum as typeof A].ad} Kasiyer`, rol: 'kasiyer', renk: '#1f3d2b', aktif: true, indirim: 10, sonGiris: null }],
  roller: [{ rol: 'patron', izinler: ROLE_DEFAULTS.patron, ozel: false, kisi: 1 }],
  servisModu: 'masa',
});

function veriKur() {
  const at = Date.now();
  const surum: Record<string, string> = {};
  for (const [id, s] of Object.entries(SUBELER)) {
    surum[id] = JSON.stringify({ at, w: at, h: 'h', b: `b${s.ciro}`, o: true, d: bugun(), a: s.ad, s: { t: bugun(), n: s.ciro, r: 4, oc: 1, ot: s.ciro / 100 }, ...(s.para ? { p: s.para } : {}) });
    store.set(`${REDIS_ONEKI}merkez:kurulum:${id}`, JSON.stringify({ id, ad: s.ad }));
    store.set(`${REDIS_ONEKI}merkez:durum:${id}`, JSON.stringify({ lastSeen: at, surum: '0.4.0', build: 1000, gunAcik: true }));
    store.set(`${REDIS_ONEKI}kontrol:durum:${id}`, JSON.stringify(durumOf(id)));
    store.set(
      `${REDIS_ONEKI}snapshot:${id}`,
      JSON.stringify({
        v: 1,
        at,
        bootstrap: { settings: { businessName: s.ad }, branchName: s.ad, day: { date: bugun(), zNo: 3 } },
        patron: { now: at, date: bugun(), dayOpen: true, netSales: s.ciro, orders: 4, avgCheck: s.ciro / 4, open: { count: 1, total: 100 }, sube: s.ad },
        floor: { sube: s.ad },
        kitchen: [{ sube: s.ad }],
        board: { sube: s.ad },
        orders: { x1: { sube: s.ad } },
      }),
    );
    store.set(
      `${REDIS_ONEKI}rapor:${id}:gun:${bugun()}`,
      JSON.stringify({
        v: 1, date: bugun(), closed: false, n: 4,
        s: { rev: s.ciro, receipts: 4, guests: 4, eatInRev: 0, eatInGuests: 0, items: 4, discounts: 0, voided: 0, voidedCount: 0, zayi: 0, zayiCount: 0, comp: 0, odenmez: 0, odenmezCount: 0, open: { count: 0, total: 0 }, tips: 0, tipsReceipts: 0 },
        pay: [['cash', `${s.ad} nakit`, 'cash', s.ciro, 4]], types: [], kdv: [], closes: [], prod: [['p1|', `${s.ad} kahvesi`, '', 'Kahve', 4, s.ciro, 0, 0]], hours: [[5, s.ciro, 4]], clock: [[10, s.ciro]], staff: [['u1', `${s.ad} Kasiyer`, 4, s.ciro, 0, 0, 0, 0, 0, 0, 0]],
      }),
    );
    store.set(`${REDIS_ONEKI}rapor:${id}:son`, JSON.stringify({ today: bugun(), at }));
  }
  store.set(`${REDIS_ONEKI}surum`, JSON.stringify(surum));
}

/** Metinde küme dışı dükkânın kimliği, adı ya da cirosu geçmez */
function izYok(text: string, ...disarida: (keyof typeof SUBELER)[]) {
  for (const id of disarida) for (const iz of [id, SUBELER[id].ad, String(SUBELER[id].ciro)]) expect(text).not.toContain(iz);
}

const uyeKaydi = (eposta: string) => JSON.parse(store.get(`${REDIS_ONEKI}uye:${eposta}`) ?? 'null') as Record<string, unknown> | null;
const kayitYaz = (eposta: string, ek: Record<string, unknown>) => store.set(`${REDIS_ONEKI}uye:${eposta}`, JSON.stringify({ ...uyeKaydi(eposta), ...ek }));
const kuyruk = (id: string) => Object.keys(JSON.parse(store.get(`${REDIS_ONEKI}kontrol:komut:${id}`) ?? '{}') as object).length;
const uyeSube = (token: string, body: unknown) => call('POST', 'kontrol/uye-sube', { token, body });

async function uyeEkle(token: string, eposta: string, rol: 'yonetici' | 'izleyici', subeler: string[] | null): Promise<string> {
  const davet = await call<{ kod: string }>('POST', 'kontrol/uye', { token, body: { eposta, rol, subeler } });
  expect(davet.status, davet.text).toBe(200);
  const made = await call<{ token: string }>('POST', 'uzaktan/uye', { body: { eposta, parola: 'uye-parolasi-2026', davet: davet.body.kod } });
  expect(made.status).toBe(200);
  return made.body.token;
}
async function sahipAc(eposta: string): Promise<string> {
  const r = await call<{ token: string }>('POST', 'uzaktan/uye', { body: { eposta, parola: 'sahip-parola-2026', davet: DAVET } });
  expect(r.status).toBe(200);
  return r.body.token;
}

/** Üyeler bir kez açılır (parola özeti pahalı); her sınama aynı başlangıçtan başlar */
let hazir: Map<string, string> | null = null;
let sahip = '';
let sinirsiz = '';
let tekSubeli = '';
let ikiSubeli = '';
let bos = '';
let izler = '';

beforeAll(() => {
  for (const k of ENV) saved[k] = process.env[k];
  vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url === 'https://redis.test') {
      const cmd = JSON.parse(String(init!.body)) as string[];
      if (araya && ['SET', 'EVAL'].includes(cmd[0]!) && cmd.includes(araya.yazilan)) {
        const { yap } = araya;
        araya = null;
        await yap();
      }
      if (dusen && cmd.includes(dusen)) return new Response(JSON.stringify({ error: 'kapalı' }), { status: 500 });
      return new Response(JSON.stringify({ result: upstashCommand(store, cmd, log) }));
    }
    if (url.startsWith('https://api.elevenlabs.io/')) return Response.json({ signed_url: 'wss://api.elevenlabs.io/v1/convai/conversation?agent_id=a&conversation_signature=imza' });
    return new Response('yok', { status: 404 });
  });
});
afterAll(() => {
  vi.unstubAllGlobals();
  for (const k of ENV) saved[k] === undefined ? delete process.env[k] : (process.env[k] = saved[k]);
});
beforeEach(async () => {
  for (const k of ENV) delete process.env[k];
  Object.assign(process.env, { ASILPOS_CLOUD_SECRET: SECRET, ASILPOS_UYE_EPOSTA: `${SAHIP},${ORTAK}`, ASILPOS_UYE_DAVET: DAVET, KV_REST_API_URL: 'https://redis.test', KV_REST_API_TOKEN: 't', ASILPOS_UZAKTAN_DEMO: '0', ...ASISTAN });
  dusen = null;
  araya = null;
  store.clear();
  if (hazir) {
    for (const [k, v] of hazir) store.set(k, v);
    veriKur();
    return;
  }
  veriKur();
  sahip = await sahipAc(SAHIP);
  sinirsiz = await uyeEkle(sahip, 'sinirsiz@ornek.test', 'yonetici', null);
  tekSubeli = await uyeEkle(sahip, 'tek@ornek.test', 'yonetici', [A]);
  ikiSubeli = await uyeEkle(sahip, 'iki@ornek.test', 'yonetici', [A, C]);
  bos = await uyeEkle(sahip, 'bos@ornek.test', 'yonetici', []);
  store.delete(`${REDIS_ONEKI}giris:10.0.0.9`);
  izler = await uyeEkle(sahip, 'izler@ornek.test', 'izleyici', [A]);
  store.delete(`${REDIS_ONEKI}giris:10.0.0.9`);
  hazir = new Map(store);
}, 60_000);

const ornek = (yol: string) => yol.replaceAll('*', 'x1');
const siniftan = (...sinif: string[]) => EYLEMLER.filter((e) => sinif.includes(e.sinif));

describe('kural', () => {
  it('kayıt: alan yoksa sınırsız; boş, bozuk ya da "Tümü" içeren alan kapalı', () => {
    expect(kapsamOku({})).toBeNull();
    expect(kapsamOku({ subeler: undefined })).toBeNull();
    expect(kapsamOku({ subeler: [A, A, B] })).toEqual([A, B]);
    for (const bozuk of [[], null, A, 7, {}, [A, 7], [''], [TUMU], ['Büyük Harf'], Array(KAPSAM_EN_COK + 1).fill(A)]) expect(kapsamOku({ subeler: bozuk })).toEqual([]);
    expect(subeListesi([])).toEqual([]);
    expect(subeListesi([TUMU])).toBeNull();
  });

  it('sınıfı olmayan eylem sınırlı üyeye kapalı, sınırsıza dokunulmaz', () => {
    expect(eylemSinifi('GET', 'yeni/uc')).toBeNull();
    expect(eylemSinifi('POST', 'bootstrap')).toBeNull();
    expect(eylemSinifi('GET', 'orders/')).toBeNull();
    expect(kapsamKapisi([A], 'GET', 'yeni/uc', null)).toMatchObject({ status: 404 });
    expect(kapsamKapisi(null, 'GET', 'yeni/uc', B)).toBeNull();
  });

  it('kaynaktaki her eylemin sınıfı var ve bir kez yazılmış', () => {
    const oku = (ad: string) => readFileSync(new URL(`../api/${ad}`, import.meta.url), 'utf8');
    const yollar = new Set<string>();
    const ekle = (metin: string, kalip: RegExp, onek = '') => {
      for (const m of metin.matchAll(kalip)) yollar.add(onek + m[1]!);
    };
    for (const f of ['uzaktan.ts', '_bildirim.ts', '_merkez.ts', '_yedek.ts']) ekle(oku(f), /\bpath === '([^']+)'/g);
    const kontrol = oku('_kontrol.ts');
    for (const m of kontrol.matchAll(/const (?:GET|POST)_UCLARI = \[([^\]]+)\]/g)) ekle(m[1]!, /'([^']+)'/g, 'kontrol/');
    ekle(kontrol, /\byol === '([^']+)'/g, 'kontrol/');
    ekle(oku('_asistan.ts'), /\byol === '([^']+)'/g, 'asistan-ses/');
    ekle(oku('_iki-adim.ts'), /\byol === '([^']+)'/g, 'uzaktan/iki-adim/');
    const uzaktan = oku('uzaktan.ts');
    for (const k of /const REPORT_RE = \/\^reports\\\/\(([^)]+)\)/.exec(uzaktan)![1]!.replaceAll('\\', '').split('|')) yollar.add(`reports/${k}`);
    for (const m of uzaktan.matchAll(/path\.startsWith\('([^']+)'\)/g)) expect(EYLEMLER.some((e) => e.yol.startsWith(m[1]!)) || eylemSinifi('GET', `${m[1]}x`) != null, m[1]).toBe(true);
    expect(yollar.size).toBeGreaterThan(60);
    for (const y of yollar) expect(eylemSinifi('GET', y) ?? eylemSinifi('POST', y), `${y} eyleminin sınıfı yok (api/_kapsam.ts EYLEMLER)`).not.toBeNull();
    // Yolu karşılaştırmadan (kalıpla) açılan uçlar da
    expect(eylemSinifi('GET', 'orders/abc')).toBe('sube');
    expect(eylemSinifi('POST', 'asistan-ses/arac/bugun_ciro')).toBe('makine');
    const hepsi = EYLEMLER.map((e) => `${e.yontem} ${e.yol}`);
    expect(new Set(hepsi).size).toBe(hepsi.length);
  });
});

describe('sahip ve sınırsız üye eskisi gibi', () => {
  it('her okumada sahiple aynı yanıt; Erişim satırında alan yok', async () => {
    for (const e of siniftan('sube', 'kume').filter((x) => x.yontem === 'GET')) {
      for (const shop of [A, B, TUMU, undefined]) {
        const [s, u] = [await call('GET', ornek(e.yol), { token: sahip, shop }), await call('GET', ornek(e.yol), { token: sinirsiz, shop })];
        const temiz = (t: string) => t.replace(/"ben":\{[^}]*\}/, '').replace(/"(serverTime|now)":\d+/g, '');
        if (e.yol === 'kontrol/menu') continue;
        expect([u.status, temiz(u.text)], `${e.yol} ${shop}`).toEqual([s.status, temiz(s.text)]);
      }
    }
    const tumu = await call('GET', 'uzaktan/tumu', { token: sinirsiz });
    expect(tumu.body.toplam.ciro).toBe(SUBELER[A].ciro + SUBELER[B].ciro);
    const satirlar = (await call<{ uyeler: UzaktanUye[] }>('GET', 'kontrol/uyeler', { token: sahip })).body.uyeler;
    expect('subeler' in satirlar.find((u) => u.eposta === 'sinirsiz@ornek.test')!).toBe(false);
    expect(satirlar.find((u) => u.eposta === 'tek@ornek.test')!.subeler).toEqual([A]);
    expect('subeler' in uyeKaydi('sinirsiz@ornek.test')!).toBe(false);
  });
});

describe('sınırlı üye', () => {
  it('her şube eyleminde küme dışı dükkân hiç olmayan dükkânla aynı: yok', async () => {
    for (const e of siniftan('sube')) {
      const govde = { tur: 'ayar.servis', veri: { mod: 'self' }, id: 'k_yok' };
      const disari = await call(e.yontem, ornek(e.yol), { token: tekSubeli, shop: B, body: govde });
      const olmayan = await call(e.yontem, ornek(e.yol), { token: tekSubeli, shop: YOK, body: govde });
      expect([disari.status, disari.body?.code], e.yol).toEqual([404, 'sube_yok']);
      expect(disari.text, e.yol).toBe(olmayan.text);
    }
  });

  it('seçim yokken ve kendi dükkânında her okuma kümesinden; başka dükkânın izi yok', async () => {
    for (const e of siniftan('sube', 'kume').filter((x) => x.yontem === 'GET')) {
      for (const shop of [undefined, A, TUMU, ...(e.sinif === 'kume' ? [B] : [])]) {
        for (const token of [tekSubeli, izler]) {
          const r = await call('GET', ornek(e.yol), { token, shop, sorgu: e.yol === 'reports/export.csv' ? 'type=urunler' : 'kind=iptal' });
          izYok(r.text, B, C);
          if (e.yol !== 'kontrol/menu') expect(r.status, `${e.yol} ${shop}: ${r.text}`).toBe(200);
        }
        const iki = await call('GET', ornek(e.yol), { token: ikiSubeli, shop });
        izYok(iki.text, B);
      }
    }
    expect((await call('GET', 'bootstrap', { token: tekSubeli })).body.branchName).toBe('Bahçe');
  });

  it('bütün işletmeyi yöneten eylemler kapalı ve hiçbir şey yazılmaz', async () => {
    const uyeler = () => JSON.stringify([...store].filter(([k]) => !k.includes(':giris:')).sort());
    const once = uyeler();
    for (const e of siniftan('isletme')) {
      const r = await call(e.yontem, ornek(e.yol), { token: tekSubeli, shop: A, body: { eposta: 'tek@ornek.test', rol: 'yonetici', subeler: null, id: B } });
      expect(r.status, e.yol).toBe(403);
      izYok(r.text, B, C);
    }
    expect(uyeler()).toBe(once);
  });

  it('komut yalnız kendi kasasına; küme dışı hedef gövdede ya da başlıkta yok', async () => {
    const komut = (token: string, o: { shop?: string; hedef?: string }) => call('POST', 'kontrol/komut', { token, shop: o.shop, body: { tur: 'ayar.servis', veri: { mod: 'self' }, ...(o.hedef ? { hedef: o.hedef } : {}) } });
    for (const o of [{ shop: B }, { hedef: B }, { shop: B, hedef: B }, { shop: A, hedef: B }]) {
      expect((await komut(tekSubeli, o)).body.code, JSON.stringify(o)).toBe('sube_yok');
      expect((await call('POST', 'kontrol/iptal', { token: tekSubeli, shop: o.shop, body: { id: `k_${'x'.repeat(24)}`, hedef: o.hedef } })).body.code).toMatch(/^sube_yok$/);
      expect((await call('POST', 'kontrol/menu', { token: tekSubeli, shop: o.shop, body: { requestId: '0b6f2c1e-7a3d-4e5f-8b9c-1d2e3f4a5b6c', item: { id: '1' }, set: { priceMinor: 100 }, effectiveFrom: null, surum: '0123456789ab', hedef: o.hedef } })).body.code).toBe('sube_yok');
    }
    expect([kuyruk(B), kuyruk(A)]).toEqual([0, 0]);
    // Tek şubeli üyede hedef kendi kasası; sınırsız üyede seçimsiz komut eskisi gibi reddedilir
    expect((await komut(tekSubeli, {})).status).toBe(200);
    expect([kuyruk(A), kuyruk(B), kuyruk(C)]).toEqual([1, 0, 0]);
    expect((await komut(sinirsiz, {})).body.code).toBe('hedef_gerekli');
    expect((await komut(ikiSubeli, {})).body.code).toBe('hedef_gerekli');
    expect((await komut(ikiSubeli, { shop: C })).status).toBe(200);
    // Kapsam rolü genişletmez
    expect((await komut(izler, { shop: A })).body.code).toBe('remote_readonly');
  });

  it('liste ve "Tümü" kümenin; başka para birimi ve temsilci şube de kümeden', async () => {
    expect((await call('GET', 'uzaktan/dukkanlar', { token: tekSubeli })).body.map((d: { id: string }) => d.id)).toEqual([A]);
    const iki = await call('GET', 'uzaktan/tumu', { token: ikiSubeli, shop: TUMU });
    expect(iki.body.subeler.map((s: { id: string }) => s.id).sort()).toEqual([A, C]);
    expect(iki.body.toplam.ciro).toBe(SUBELER[A].ciro);
    expect((await call('GET', 'bootstrap', { token: ikiSubeli, shop: TUMU })).body.branchName).toBe('Bahçe');
    kayitYaz('iki@ornek.test', { subeler: [C] });
    expect((await call('GET', 'bootstrap', { token: ikiSubeli, shop: TUMU })).body.branchName).toBe('Mombasa');
    expect((await call('GET', 'kontrol/ayar-farki', { token: tekSubeli })).text).not.toContain('İskele');
  });

  it('boş ve bozuk kapsam: hiçbir dükkân, açıklayan yanıt; veri göndermeyen şube başka şubeye düşmez', async () => {
    for (const subeler of [[], 'hepsi', null, [A, 5]]) {
      kayitYaz('bos@ornek.test', { subeler });
      expect((await call('GET', 'uzaktan/dukkanlar', { token: bos })).body).toEqual([]);
      expect((await call('GET', 'uzaktan/tumu', { token: bos })).body.subeler).toEqual([]);
      for (const shop of [undefined, TUMU]) expect((await call('GET', 'bootstrap', { token: bos, shop })).body.code).toBe('uye_subesiz');
      expect((await call('GET', 'reports/summary', { token: bos })).body.code).toBe('uye_subesiz');
      expect((await call('GET', 'kontrol/durum', { token: bos })).body).toEqual({ ben: { eposta: 'bos@ornek.test', rol: 'yonetici' }, durum: null, bekleyen: [], gecmis: [], kasa: null });
      expect((await call('POST', 'kontrol/komut', { token: bos, body: { tur: 'ayar.servis', veri: { mod: 'self' } } })).body.code).toBe('uye_subesiz');
      expect((await call('GET', 'uzaktan/kurulum', { token: bos })).body).toMatchObject({ snapshotAt: null, demo: false });
    }
    // Merkez'den önceki kasanın özeti (`default`) kümede değilse sınırlı üyeye düşmez
    store.set(`${REDIS_ONEKI}snapshot`, store.get(`${REDIS_ONEKI}snapshot:${B}`)!);
    kayitYaz('bos@ornek.test', { subeler: [YOK] });
    const r = await call('GET', 'bootstrap', { token: bos });
    expect([r.status, r.body.code]).toEqual([503, 'no_snapshot']);
    store.set(`${REDIS_ONEKI}surum`, '{}');
    const eski = await call('GET', 'bootstrap', { token: tekSubeli });
    izYok(eski.text, B);
  });

  it('daraltma bir sonraki istekte geçerli; kayıt okunamazsa geniş görünüm yok; kaldırılan üye hemen düşer', async () => {
    expect((await call('GET', 'bootstrap', { token: sinirsiz, shop: B })).status).toBe(200);
    // Sahibin yazımı başka bir işlev örneğinden gelmiş gibi: bu örneğin belleği haberdar değil
    kayitYaz('sinirsiz@ornek.test', { subeler: [A] });
    expect((await call('GET', 'bootstrap', { token: sinirsiz, shop: B })).body.code).toBe('sube_yok');
    dusen = `${REDIS_ONEKI}uye:sinirsiz@ornek.test`;
    for (const shop of [A, B]) {
      const r = await call('GET', 'bootstrap', { token: sinirsiz, shop });
      expect(r.status).toBe(503);
      izYok(r.text, A, B, C);
    }
    dusen = null;
    store.delete(`${REDIS_ONEKI}uye:sinirsiz@ornek.test`);
    expect((await call('GET', 'bootstrap', { token: sinirsiz, shop: A })).status).toBe(401);
  });

  it('kurulum durumu: oturumsuz istek dükkân sınamaz, sınırlı üye küme dışını öğrenmez', async () => {
    const yaz = JSON.parse(store.get(`${REDIS_ONEKI}surum`)!) as Record<string, string>;
    yaz[B] = JSON.stringify({ ...JSON.parse(yaz[B]!), at: 1_700_000_000_000 });
    store.set(`${REDIS_ONEKI}surum`, JSON.stringify(yaz));
    const an = async (o: { token?: string; shop?: string }) => (await call('GET', 'uzaktan/kurulum', o)).body.snapshotAt;
    expect(await an({ token: sahip, shop: B })).toBe(1_700_000_000_000);
    expect(await an({ shop: B })).toBe(await an({ shop: YOK }));
    expect(await an({ token: tekSubeli, shop: B })).toBeNull();
    expect(await an({ token: tekSubeli, shop: YOK })).toBeNull();
  });

  it('fiyat ucu şubeyi istekten değil kasanın özetinden alır; Geçmiş öteki şubeyi adıyla söylemez', async () => {
    const r = await call('GET', 'kontrol/menu', { token: tekSubeli, sorgu: 'panelSube=iskele' });
    expect(r.body).toMatchObject({ ok: false, kod: 'sube_yok' });
    const row = { id: `k_${'f'.repeat(24)}`, tur: 'fiyat.panel', ozet: 'Fiyat: Bahçe · Çay: 50 ₺ → 75 ₺ · İskele bugünkü fiyatında kaldı', kim: SAHIP, at: Date.now(), durum: 'uygulandi', mesaj: 'İskele sabitlendi', bitti: Date.now() };
    store.set(`${REDIS_ONEKI}kontrol:gecmis:${A}`, JSON.stringify([JSON.stringify(row)]));
    const uye = await call('GET', 'kontrol/durum', { token: tekSubeli });
    expect(uye.body.gecmis).toHaveLength(1);
    izYok(uye.text, B);
    expect((await call('GET', 'kontrol/durum', { token: sahip, shop: A })).body.gecmis[0].ozet).toBe(row.ozet);
  });

  /** Panelin yanıtıyla fiyat yazımı ya da iptali; Geçmiş satırlarıyla döner */
  const FIYAT = { requestId: '0b6f2c1e-7a3d-4e5f-8b9c-1d2e3f4a5b6c', item: { id: '1' }, set: { priceMinor: 100 }, effectiveFrom: null, surum: '0123456789ab', hedef: A, ad: 'Çay' };
  const IPTAL = { islem: 'iptal', requestId: '1b6f2c1e-7a3d-4e5f-8b9c-1d2e3f4a5b6c', item: { id: '1' }, effectiveFrom: '2026-12-24T02:00:00.000Z', surum: '0123456789ab', hedef: A };
  const panelden = async (yanit: Record<string, unknown>, status: number, kapsam?: string[], istek: object = FIYAT) => {
    const { kontrol } = await import('../api/_kontrol');
    const kayit = new Map([[`${REDIS_ONEKI}kontrol:durum:${A}`, JSON.stringify({ ...durumOf(A), menu: { kip: 'panel', sube: 'bahce' } })]]);
    const url = new URL('https://bulut.test/api/kontrol/menu');
    const res = await kontrol(new Request(url, { method: 'POST', body: JSON.stringify(istek) }), url, 'kontrol/menu', {
      redis: (async (...cmd: (string | number)[]) => upstashCommand(kayit, cmd.map(String))) as never,
      oturum: async () => ({ eposta: 'tek@ornek.test', rol: 'yonetici', ...(kapsam ? { kapsam } : {}) }),
      demo: false,
      dukkan: async () => A,
      secret: SECRET,
      sahipler: [],
      vars: { ASILPOS_UZAKTAN_PANEL_SECRET: 'p'.repeat(40), ASIL_PANEL_URL: 'https://panel.test', ASILPOS_PANEL_URL: 'https://panel.test' },
      panelFetch: (async () => Response.json(yanit, { status })) as never,
    });
    const gecmis = (JSON.parse(kayit.get(`${REDIS_ONEKI}kontrol:gecmis:${A}`) ?? '[]') as string[]).map((x) => JSON.parse(x) as { ozet: string; mesaj: string });
    return { status: res.status, body: (await res.json()) as Record<string, unknown>, gecmis };
  };
  /** Aynı satırlar sınırlı üyenin ve sahibin Geçmiş'inde */
  const gecmisGor = async (rows: unknown[], token: string) => {
    store.set(`${REDIS_ONEKI}kontrol:gecmis:${A}`, JSON.stringify(rows.map((x) => JSON.stringify(x))));
    return (await call('GET', 'kontrol/durum', { token, shop: A })).body.gecmis as { ozet: string; mesaj: string | null }[];
  };

  it('fiyat yazımının yanıtı öteki şubeleri söylemez; sahibin yanıtı aynen', async () => {
    const yanit = { error: 'İskele şubesi de etkilenir', code: 'taban_etkiler', subeler: [{ id: 'iskele', ad: 'İskele' }] };
    const yaz = async (kapsam?: string[]) => {
      const { status, body } = await panelden(yanit, 409, kapsam);
      return { status, body };
    };
    const genis = await yaz();
    const dar = await yaz([A]);
    expect(genis).toEqual({ status: 409, body: { ...yanit, kural: 'fiyat' } });
    expect([dar.status, dar.body.code, dar.body.subeler]).toEqual([409, 'taban_etkiler', []]);
    expect(JSON.stringify(dar.body)).not.toContain('İskele');
  });

  it('yarım yazım ve öteki hatalar sınırlı üyeye olduğu gibi: yazılan M söylenir, seçilmiş seçenek önerilmez', async () => {
    const sabitlenen = [{ id: 'iskele', ad: 'İskele' }];
    const yarim = { error: 'M fiyatı yazıldı, L yazılamadı: Fiyat sitede bu arada değişti (İskele bugünkü fiyatında sabitlendi)', code: 'stale', kismi: { priceMinor: 100 }, sabitlenen };
    const dar = await panelden(yarim, 409, [A]);
    expect(dar.body).toMatchObject({ code: 'stale', kismi: { priceMinor: 100 } });
    expect(dar.body.error).toMatch(/^M fiyatı yazıldı, L fiyatı yazılamadı/);
    expect(JSON.stringify(dar.body)).not.toMatch(/İskele|iskele|Yalnız bu şube/);
    // Geçmiş satırı panelin kendi metnini saklar (sahip hangi şubenin sabitlendiğini görür); sınırlı üyeye adsız gider
    expect(dar.gecmis[0]).toMatchObject({ ozet: 'Fiyat: Çay: yalnız M yazıldı, L yazılamadı', mesaj: yarim.error });
    expect((await gecmisGor(dar.gecmis, tekSubeli))[0]).toMatchObject({ ozet: 'Fiyat: Çay: yalnız M yazıldı, L yazılamadı', mesaj: 'M fiyatı yazıldı, L fiyatı yazılamadı' });
    expect((await gecmisGor(dar.gecmis, sahip))[0]!.mesaj).toBe(yarim.error);
    for (const [code, status, metin] of [['stale', 409, /bu arada değişti/], ['site', 502, /siteye yazılamadı/], ['sabitlenemedi', 409, /sahibe sorun/], ['server_error', 500, /yazılamadı/]] as const) {
      const r = await panelden({ error: 'İskele bugünkü fiyatında sabitlendi', code, sabitlenen }, status, [A]);
      expect(r.body.error, code).toMatch(metin);
      expect(JSON.stringify(r.body), code).not.toMatch(/İskele|Yalnız bu şube/);
    }
  });

  it('İngilizce gören sınırlı üyeye de öteki şube söylenmez: metin Türkçesinin karşılığı', async () => {
    const { ApiError } = await import('../src/lib/api');
    const { fiyatHatasi } = await import('../src/lib/fiyat-metni');
    const { cevir } = await import('@shared/dil');
    for (const [istek, cesit] of [[FIYAT, 'fiyatSubesiz'], [IPTAL, 'iptalSubesiz']] as const) {
      for (const [code, status] of [['taban_etkiler', 409], ['not_owner', 403], ['sabitlenemedi', 409]] as const) {
        const yanit = { error: 'İskele şubesi de etkilenir', code, subeler: [{ id: 'iskele', ad: 'İskele' }], sabitlenen: [{ id: 'iskele', ad: 'İskele' }] };
        const dar = await panelden(yanit, status, [A], istek);
        const e = new ApiError(dar.status, dar.body.error as string, dar.body.code as string, dar.body);
        const anahtar = `hata.${code}.${cesit}` as Parameters<typeof cevir>[1];
        expect(dar.body.kural, anahtar).toBe(cesit);
        expect(fiyatHatasi(e, 'tr'), anahtar).toBe(cevir('tr', anahtar));
        const en = fiyatHatasi(e, 'en');
        expect(en, anahtar).toBe(cevir('en', anahtar));
        expect(en, anahtar).not.toMatch(/other branch|İskele|[çğıöşüÇĞİÖŞÜ]/i);
        // Sınırsız üye etkiyi görür: çeşidi ve metni aynı kalır
        const genis = await panelden(yanit, status, undefined, istek);
        expect(genis.body.kural).toBe('fiyat');
      }
    }
    // Öteki kodların çeşidi değişmez
    expect((await panelden({ error: 'İskele bugünkü fiyatında sabitlendi', code: 'stale', sabitlenen: [{ id: 'iskele', ad: 'İskele' }] }, 409, [A])).body.kural).toBe('fiyat');
  });

  it('bekleyen fiyatın iptali: Geçmiş "yazıldı" demez, ret iptali anlatır ve öteki şubeyi söylemez', async () => {
    const ok = await panelden({ ok: true, iptal: true, mesaj: 'Bahçe · Çay: 24 Ara 05:00 için bekleyen 75 ₺', effectiveFrom: IPTAL.effectiveFrom, isaret: '1', item: null }, 200, [A], IPTAL);
    expect(ok.status).toBe(200);
    const satir = (await gecmisGor(ok.gecmis, tekSubeli))[0]!;
    expect(satir.ozet).toBe('Fiyat iptali: Bahçe · Çay: 24 Ara 05:00 için bekleyen 75 ₺');
    expect(satir.mesaj).toBe('Asil yönetim panelinden silindi; kasa bugünkü fiyatla kalır');
    // Panel ana şubeyi yalnız metinde adıyla anabilir (listede üyenin kendi şubesi durur)
    const red = await panelden({ error: 'İskele fiyatı geçer; bunu yalnız sahip iptal edebilir', code: 'not_owner', subeler: [{ id: 'bahce', ad: 'Bahçe' }] }, 403, [A], IPTAL);
    expect(red.body.error).toMatch(/iptal/);
    expect(JSON.stringify(red.body)).not.toMatch(/İskele|Yalnız bu şube/);
    // Ayrıntısı okunamayan yazım: ne olduğu bilinmeden "yazıldı" denmez
    expect((await gecmisGor([{ id: `k_${'g'.repeat(24)}`, tur: 'fiyat.panel', ozet: 'Fiyat: İskele', kim: SAHIP, at: 1, durum: 'uygulandi', mesaj: 'İskele', bitti: 1 }], tekSubeli))[0]).toMatchObject({ ozet: 'Asil yönetim panelinde fiyat', mesaj: null });
  });
});

describe('asistan', () => {
  const arac = (ad: string, belirtec: string, body: unknown = {}) => call('POST', `asistan-ses/arac/${ad}`, { body, headers: { 'x-agent-secret': ASISTAN.AGENT_TOOL_SECRET, 'x-asistan-oturum': belirtec } });
  const ac = async (token: string) => call('POST', 'asistan-ses/oturum', { token });
  beforeEach(async () => {
    expect((await call('POST', 'asistan-ses/ayar', { token: sahip, body: { acik: true, deneme: false } })).status).toBe(200);
  });

  it('her araç yalnız kümeyi görür; öteki şubenin adı "bulunamadı"; karşılaştırma kümenin toplamı', async () => {
    const { ARAC_ADLARI } = await import('../api/_asistan-araclar');
    const { body } = await ac(tekSubeli);
    for (const ad of ARAC_ADLARI) {
      const r = await arac(ad, body.belirtec);
      expect(r.body.tamam, `${ad}: ${r.text}`).toBe(true);
      izYok(r.text, B, C);
      const disari = await arac(ad, body.belirtec, { sube: 'İskele' });
      const olmayan = await arac(ad, body.belirtec, { sube: 'Uydurma' });
      expect([disari.status, disari.text], ad).toEqual([olmayan.status, olmayan.text]);
    }
    expect((await arac('sube_karsilastirma', body.belirtec)).body.veri.toplam.ciro).toBe(SUBELER[A].ciro);
    const genis = await ac(sinirsiz);
    expect((await arac('sube_karsilastirma', genis.body.belirtec)).body.veri.toplam.ciro).toBe(SUBELER[A].ciro + SUBELER[B].ciro);
  });

  it('görüşme sürerken daraltılan üye yeni kümesiyle sürer, genişletme eski belirteci genişletmez; şubesiz üye açamaz', async () => {
    const { body } = await ac(sinirsiz);
    kayitYaz('sinirsiz@ornek.test', { subeler: [A] });
    izYok((await arac('sube_karsilastirma', body.belirtec)).text, B, C);
    kayitYaz('sinirsiz@ornek.test', { subeler: [] });
    expect((await arac('sube_karsilastirma', body.belirtec)).status).toBe(403);
    const dar = await ac(tekSubeli);
    kayitYaz('tek@ornek.test', { subeler: [A, B] });
    izYok((await arac('sube_karsilastirma', dar.body.belirtec)).text, B, C);
    expect((await ac(bos)).body.code).toBe('uye_subesiz');
  });
});

describe('Erişim: şubeleri yalnız sahip belirler', () => {
  it('davette seçim açıkça gelir, kayda geçer; yenilenen davet eski seçimi taşımaz', async () => {
    const yeni = (ek: object) => call('POST', 'kontrol/uye', { token: sahip, body: { eposta: 'yeni@ornek.test', rol: 'izleyici', ...ek } });
    for (const ek of [{}, { subeler: 'hepsi' }, { subeler: [TUMU] }, { subeler: [5] }]) expect((await yeni(ek)).body.code).toBe('sube_sorulur');
    expect(store.has(`${REDIS_ONEKI}uye-davet:yeni@ornek.test`)).toBe(false);
    expect((await yeni({ subeler: [A] })).status).toBe(200);
    const satir = async () => (await call<{ uyeler: UzaktanUye[] }>('GET', 'kontrol/uyeler', { token: sahip })).body.uyeler.find((u) => u.eposta === 'yeni@ornek.test')!;
    expect(await satir()).toMatchObject({ durum: 'davet', subeler: [A] });
    // Bekleyen davetin şubeleri ve rolü ayrı ayrı değişir, biri ötekini düşürmez
    expect((await uyeSube(sahip, { eposta: 'yeni@ornek.test', subeler: [C] })).status).toBe(200);
    expect((await call('POST', 'kontrol/uye-rol', { token: sahip, body: { eposta: 'yeni@ornek.test', rol: 'yonetici' } })).status).toBe(200);
    expect(await satir()).toMatchObject({ rol: 'yonetici', subeler: [C] });
    const son = await yeni({ subeler: null });
    expect('subeler' in (await satir())).toBe(false);
    const giris = await call('POST', 'uzaktan/uye', { body: { eposta: 'yeni@ornek.test', parola: 'uye-parolasi-2026', davet: son.body.kod } });
    expect((await call('GET', 'uzaktan/dukkanlar', { token: giris.body.token })).body).toHaveLength(3);
  });

  it('daraltır, genişletir, rol değişince kapsam kalır; oturum düşmez', async () => {
    expect((await uyeSube(sahip, { eposta: 'tek@ornek.test' })).body.code).toBe('sube_sorulur');
    expect((await uyeSube(sahip, { eposta: 'yok@ornek.test', subeler: [A] })).status).toBe(404);
    expect((await uyeSube(sahip, { eposta: 'tek@ornek.test', subeler: [B] })).status).toBe(200);
    expect((await call('GET', 'bootstrap', { token: tekSubeli })).body.branchName).toBe('İskele');
    await call('POST', 'kontrol/uye-rol', { token: sahip, body: { eposta: 'tek@ornek.test', rol: 'izleyici' } });
    expect(uyeKaydi('tek@ornek.test')).toMatchObject({ rol: 'izleyici', subeler: [B] });
    expect((await uyeSube(sahip, { eposta: 'tek@ornek.test', subeler: null })).status).toBe(200);
    expect('subeler' in uyeKaydi('tek@ornek.test')!).toBe(false);
    expect((await call('GET', 'uzaktan/dukkanlar', { token: tekSubeli })).body).toHaveLength(3);
  });

  it('sınırsız yönetici de kapsam yazamaz, davet edemez; kendi iki adımını açan sınırlı üye kapsamını değiştirmez', async () => {
    for (const token of [sinirsiz, tekSubeli, izler]) {
      for (const eposta of ['tek@ornek.test', SAHIP, 'sinirsiz@ornek.test']) expect((await uyeSube(token, { eposta, subeler: null, rol: 'yonetici' })).status).toBe(403);
      expect((await call('POST', 'kontrol/uye', { token, body: { eposta: 'baska@ornek.test', rol: 'izleyici', subeler: null } })).status).toBe(403);
    }
    expect(uyeKaydi('tek@ornek.test')!.subeler).toEqual([A]);
    const { base32Coz, hotp, adimOf } = await import('../api/_iki-adim');
    const baslat = await call('POST', 'uzaktan/iki-adim/baslat', { token: tekSubeli, body: { parola: 'uye-parolasi-2026', subeler: null, rol: 'sahip' } });
    const sir = /secret=([A-Z2-7]+)/.exec(baslat.text)![1]!;
    const onay = await call('POST', 'uzaktan/iki-adim/onayla', { token: tekSubeli, body: { kod: hotp(base32Coz(sir)!, adimOf(Date.now())) } });
    expect(onay.status, onay.text).toBe(200);
    expect(uyeKaydi('tek@ornek.test')).toMatchObject({ rol: 'yonetici', subeler: [A], t: expect.any(String) });
  });
});

describe('aynı anda gelen yazımlar', () => {
  const EP = 'yaris@ornek.test';
  const davetAc = async () => (await call<{ kod: string }>('POST', 'kontrol/uye', { token: sahip, body: { eposta: EP, rol: 'yonetici', subeler: null } })).body.kod;
  const kabul = (davet: string) => call('POST', 'uzaktan/uye', { body: { eposta: EP, parola: 'uye-parolasi-2026', davet } });

  it('davet kabul edilirken daraltma: üyelik son seçimle açılır', async () => {
    const kod = await davetAc();
    let daralt = 0;
    araya = { yazilan: `${REDIS_ONEKI}uye:${EP}`, yap: async () => (daralt = (await uyeSube(sahip, { eposta: EP, subeler: [A] })).status) };
    const r = await kabul(kod);
    expect([daralt, r.status]).toEqual([200, 200]);
    expect(uyeKaydi(EP)).toMatchObject({ rol: 'yonetici', subeler: [A] });
    expect(store.has(`${REDIS_ONEKI}uye-davet:${EP}`)).toBe(false);
    expect((await call('GET', 'uzaktan/dukkanlar', { token: r.body.token })).body).toHaveLength(1);
  });

  it('daraltma yazılırken davet kabul edildi: sınır ve rol yeni üyeliğe işlenir', async () => {
    const kod = await davetAc();
    let kabulDurumu = 0;
    araya = { yazilan: `${REDIS_ONEKI}uye-davet:${EP}`, yap: async () => (kabulDurumu = (await kabul(kod)).status) };
    expect((await uyeSube(sahip, { eposta: EP, subeler: [A] })).status).toBe(200);
    expect(kabulDurumu).toBe(200);
    expect(uyeKaydi(EP)).toMatchObject({ subeler: [A] });
    store.delete(`${REDIS_ONEKI}uye:${EP}`);
    const kod2 = await davetAc();
    araya = { yazilan: `${REDIS_ONEKI}uye-davet:${EP}`, yap: () => kabul(kod2) };
    expect((await call('POST', 'kontrol/uye-rol', { token: sahip, body: { eposta: EP, rol: 'izleyici' } })).status).toBe(200);
    expect(uyeKaydi(EP)).toMatchObject({ rol: 'izleyici' });
  });

  it('üyenin kendi dilini yazması sahibin araya giren rol ve şube değişikliğini geri almaz', async () => {
    const eposta = 'tek@ornek.test';
    const anahtar = `${REDIS_ONEKI}uye:${eposta}`;
    const dil = (d: unknown) => call('POST', 'uzaktan/dil', { token: tekSubeli, shop: A, body: { dil: d } });
    // Sınırlı üye de kendi dilini seçer; kaydın kalanı (şubeler dahil) aynı
    const once = uyeKaydi(eposta)!;
    expect(await dil('en')).toMatchObject({ status: 200, body: { dil: 'en' } });
    expect(uyeKaydi(eposta)).toEqual({ ...once, dil: 'en' });

    let sahibin: Yanit[] = [];
    araya = { yazilan: anahtar, yap: async () => (sahibin = [await call('POST', 'kontrol/uye-rol', { token: sahip, body: { eposta, rol: 'izleyici' } }), await uyeSube(sahip, { eposta, subeler: [B] })]) };
    expect(await dil('tr')).toMatchObject({ status: 200, body: { dil: 'tr' } });
    expect(sahibin.map((r) => r.status)).toEqual([200, 200]);
    expect(uyeKaydi(eposta)).toEqual({ ...once, rol: 'izleyici', subeler: [B], dil: 'tr' });

    // İki adımı sahip o sırada sıfırladıysa sır da geri gelmez
    kayitYaz(eposta, { t: 'eski-sir' });
    araya = { yazilan: anahtar, yap: async () => (sahibin = [await call('POST', 'kontrol/uye-iki-adim', { token: sahip, body: { eposta } })]) };
    expect((await dil('en')).status).toBe(200);
    expect(sahibin[0]!.status).toBe(200);
    expect(uyeKaydi(eposta)).toMatchObject({ rol: 'izleyici', subeler: [B], dil: 'en', ts: { kim: SAHIP } });
    expect('t' in uyeKaydi(eposta)!).toBe(false);

    // O sırada kaldırılan üyenin kaydı geri gelmez: oturum kapalı
    araya = { yazilan: anahtar, yap: () => call('POST', 'kontrol/uye-sil', { token: sahip, body: { eposta } }) };
    expect(await dil('tr')).toMatchObject({ status: 401, body: { code: 'unauthorized' } });
    expect(uyeKaydi(eposta)).toBeNull();
  });

  it('araya hep yazım girerse dil yazılmaz: yeniden deneyin (409)', async () => {
    const anahtar = `${REDIS_ONEKI}uye:tek@ornek.test`;
    let n = 0;
    const yazan = { yazilan: anahtar, yap: () => (kayitYaz('tek@ornek.test', { at: ++n }), (araya = { ...yazan })) };
    araya = yazan;
    const r = await call('POST', 'uzaktan/dil', { token: tekSubeli, body: { dil: 'en' } });
    araya = null;
    expect(r).toMatchObject({ status: 409, body: { code: 'cakisti' } });
    expect('dil' in uyeKaydi('tek@ornek.test')!).toBe(false);
  });

  it('kaldırılan ya da yenilenen davetin eski kodu yarışla da geçmez', async () => {
    const kod = await davetAc();
    araya = { yazilan: `${REDIS_ONEKI}uye:${EP}`, yap: () => davetAc() };
    expect((await kabul(kod)).status).toBe(403);
    expect(uyeKaydi(EP)).toBeNull();
  });

  it('üyenin kendi yazımı, rol değişimi ve iki adım sıfırlama araya giren daraltmayı ezmez', async () => {
    const uye = `${REDIS_ONEKI}uye:sinirsiz@ornek.test`;
    const daralt = { yazilan: uye, yap: () => kayitYaz('sinirsiz@ornek.test', { subeler: [A], dil: 'en' }) };
    const { base32Coz, hotp, adimOf } = await import('../api/_iki-adim');
    const baslat = await call('POST', 'uzaktan/iki-adim/baslat', { token: sinirsiz, body: { parola: 'uye-parolasi-2026' } });
    const sir = /secret=([A-Z2-7]+)/.exec(baslat.text)![1]!;
    araya = daralt;
    expect((await call('POST', 'uzaktan/iki-adim/onayla', { token: sinirsiz, body: { kod: hotp(base32Coz(sir)!, adimOf(Date.now())) } })).status).toBe(200);
    expect(uyeKaydi('sinirsiz@ornek.test')).toMatchObject({ subeler: [A], dil: 'en', t: expect.any(String) });
    for (const [yol, ek] of [['kontrol/uye-iki-adim', {}], ['kontrol/uye-rol', { rol: 'izleyici' }]] as const) {
      kayitYaz('sinirsiz@ornek.test', { subeler: undefined });
      araya = { ...daralt };
      expect((await call('POST', yol, { token: sahip, body: { eposta: 'sinirsiz@ornek.test', ...ek } })).status, yol).toBe(200);
      expect(uyeKaydi('sinirsiz@ornek.test')!.subeler, yol).toEqual([A]);
    }
    expect(uyeKaydi('sinirsiz@ornek.test')).toMatchObject({ rol: 'izleyici' });
    expect(uyeKaydi('sinirsiz@ornek.test')!.t).toBeUndefined();
  });

  it('girişte sırrın yeni anahtarla yazılması ve kapatma, sahibin araya giren sıfırlamasını ve izini korur', async () => {
    const eposta = 'sinirsiz@ornek.test';
    const uye = `${REDIS_ONEKI}uye:${eposta}`;
    const { adimOf, hotp, sirSifrele } = await import('../api/_iki-adim');
    const sir = Buffer.from('12345678901234567890');
    const sifirla = { yazilan: uye, yap: () => call('POST', 'kontrol/uye-iki-adim', { token: sahip, body: { eposta } }) };
    const onceki = process.env.ASILPOS_CLOUD_SECRET_ONCEKI;
    process.env.ASILPOS_CLOUD_SECRET_ONCEKI = 'onceki-deneme-degeri-'.repeat(3);
    try {
      kayitYaz(eposta, { t: sirSifrele(sir, process.env.ASILPOS_CLOUD_SECRET_ONCEKI, eposta), ts: undefined });
      araya = { ...sifirla };
      const giris = await call('POST', 'uzaktan/giris', { body: { eposta, parola: 'uye-parolasi-2026', kod: hotp(sir, adimOf(Date.now())) } });
      expect(giris.status).toBe(200);
      expect(araya).toBeNull();
      expect(uyeKaydi(eposta)!.t).toBeUndefined();
      expect(uyeKaydi(eposta)).toMatchObject({ ts: { kim: SAHIP } });
    } finally {
      if (onceki === undefined) delete process.env.ASILPOS_CLOUD_SECRET_ONCEKI;
      else process.env.ASILPOS_CLOUD_SECRET_ONCEKI = onceki;
    }

    kayitYaz(eposta, { t: sirSifrele(sir, process.env.ASILPOS_CLOUD_SECRET!, eposta), ts: undefined });
    araya = { ...sifirla };
    expect((await call('POST', 'uzaktan/iki-adim/kapat', { token: sinirsiz, body: { parola: 'uye-parolasi-2026', kod: hotp(sir, adimOf(Date.now()) + 1) } })).status).toBe(200);
    expect(araya).toBeNull();
    expect(uyeKaydi(eposta)!.t).toBeUndefined();
    expect(uyeKaydi(eposta)).toMatchObject({ ts: { kim: SAHIP } });
  });
});

describe('sahiplikten çıkma sırası', () => {
  it('sınır sahipken etkisiz, adres ortamdan çıkınca işler; yazılmadıysa kişi giremez', async () => {
    const yaz = (ek: object) => uyeSube(sahip, { eposta: ORTAK, subeler: [A], ...ek });
    expect((await yaz({ rol: 'yonetici' })).body.code).toBe('uye_yok');
    const ortak = await sahipAc(ORTAK);
    expect((await yaz({})).status).toBe(400);
    expect((await yaz({ rol: 'sahip' })).status).toBe(400);
    expect((await yaz({ rol: 'yonetici' })).status).toBe(200);
    expect((await call('GET', 'uzaktan/dukkanlar', { token: ortak })).body).toHaveLength(3);
    expect((await call('GET', 'merkez/kurulumlar', { token: ortak })).status).toBe(200);
    const satir = async () => (await call<{ uyeler: UzaktanUye[] }>('GET', 'kontrol/uyeler', { token: sahip })).body.uyeler.filter((u) => u.eposta === ORTAK);
    expect(await satir()).toMatchObject([{ rol: 'sahip', sabit: true, cikinca: { rol: 'yonetici', subeler: [A] } }]);

    process.env.ASILPOS_UYE_EPOSTA = SAHIP;
    expect((await call('GET', 'uzaktan/dukkanlar', { token: ortak })).body.map((d: { id: string }) => d.id)).toEqual([A]);
    expect((await call('GET', 'bootstrap', { token: ortak, shop: B })).body.code).toBe('sube_yok');
    expect((await call('GET', 'merkez/kurulumlar', { token: ortak })).status).toBe(403);
    expect(await satir()).toMatchObject([{ rol: 'yonetici', sabit: false, subeler: [A] }]);
  });

  it('geri alınan ya da hiç yazılmayan sınır: ortamdan çıkan kişi üye değildir', async () => {
    const ortak = await sahipAc(ORTAK);
    await uyeSube(sahip, { eposta: ORTAK, subeler: [A], rol: 'izleyici' });
    expect((await uyeSube(sahip, { eposta: ORTAK, subeler: null, rol: null })).status).toBe(200);
    expect(Object.keys(uyeKaydi(ORTAK)!).sort()).toEqual(['at', 'h']);
    process.env.ASILPOS_UYE_EPOSTA = SAHIP;
    expect((await call('GET', 'uzaktan/dukkanlar', { token: ortak })).status).toBe(401);
  });

  it('bütün şubelerin bildirimi sahiplikten çıkana gitmez', async () => {
    Object.assign(process.env, { VAPID_PUBLIC_KEY: 'BPub', VAPID_PRIVATE_KEY: 'priv' });
    const { setPushSender } = await import('../api/_bildirim');
    const giden: string[] = [];
    setPushSender(async (sub) => (giden.push(sub.endpoint), { statusCode: 201 }));
    const ortak = await sahipAc(ORTAK);
    const abone = (token: string, ad: string) => call('POST', 'uzaktan/bildirim/abone', { token, body: { abonelik: { endpoint: `https://push.test/${ad}`, keys: { p256dh: 'p', auth: 'a' } } } });
    expect((await abone(sahip, 'sahip')).body).toEqual({ ok: true, count: 1 });
    await abone(ortak, 'ortak');
    await call('POST', 'uzaktan/bildirim/dene', { token: sahip });
    expect(giden.splice(0)).toEqual(['https://push.test/sahip', 'https://push.test/ortak']);
    process.env.ASILPOS_UYE_EPOSTA = SAHIP;
    expect((await call('POST', 'uzaktan/bildirim/dene', { token: sahip })).body.sent).toBe(1);
    expect(giden).toEqual(['https://push.test/sahip']);
    expect(store.get(`${REDIS_ONEKI}bildirim:aboneler`)).not.toContain('push.test/ortak');
  });

  it('kime ait olduğu yazılmamış abonelik: şube bildirimi gitmez, cihaza bir kez adsız haber gider; sahip Uzaktan’ı açınca sürer', async () => {
    Object.assign(process.env, { VAPID_PUBLIC_KEY: 'BPub', VAPID_PRIVATE_KEY: 'priv' });
    const { broadcast, setPushSender } = await import('../api/_bildirim');
    const giden: { endpoint: string; metin: string }[] = [];
    setPushSender(async (sub, metin) => (giden.push({ endpoint: sub.endpoint, metin }), { statusCode: 201 }));
    const anahtar = `${REDIS_ONEKI}bildirim:aboneler`;
    const abonelik = (ad: string) => ({ endpoint: `https://push.test/${ad}`, keys: { p256dh: 'p', auth: 'a' } });
    store.set(anahtar, JSON.stringify(Object.fromEntries(['eski', 'telefon'].map((ad) => [abonelik(ad).endpoint, abonelik(ad)]))));
    const ortak = await sahipAc(ORTAK);
    await uyeSube(sahip, { eposta: ORTAK, subeler: [A], rol: 'izleyici' });
    process.env.ASILPOS_UYE_EPOSTA = SAHIP;
    const deps = { redis: (async (...cmd: (string | number)[]) => upstashCommand(store, cmd.map(String))) as never, admin: async () => true, signed: () => true, sahipler: [SAHIP] };
    const olay = { kind: 'kasa-farki', title: 'Kasa eksik', body: 'İskele: beklenen, sayılan', at: Date.now(), shop: 'İskele', dukkan: B };
    expect(await broadcast(deps, olay)).toBe(0);
    expect(giden.map((g) => g.endpoint).sort()).toEqual(['https://push.test/eski', 'https://push.test/telefon']);
    for (const g of giden.splice(0)) expect(g.metin).not.toMatch(/İskele|Kasa eksik|sube=/);
    // Haber bir kez
    expect(await broadcast(deps, olay)).toBe(0);
    expect(giden).toEqual([]);
    // Sahibin cihazı kendi aboneliğini yeniden bildirir; ondan sonra yalnız ona gider
    await call('POST', 'uzaktan/bildirim/abone', { token: sahip, body: { abonelik: abonelik('telefon') } });
    expect(await broadcast(deps, olay)).toBe(1);
    expect(giden.splice(0).map((g) => g.endpoint)).toEqual(['https://push.test/telefon']);
    // Sahip olmayan üye yalnız kendi cihazınınkini bırakır, başkasının aboneliğini düşüremez
    const birak = (token: string, ad: string) => call('POST', 'uzaktan/bildirim/birak', { token, body: { endpoint: abonelik(ad).endpoint } });
    expect((await birak(ortak, 'telefon')).body).toEqual({ ok: true });
    expect(store.get(anahtar)).toContain('push.test/telefon');
    expect((await birak(ortak, 'eski')).body).toEqual({ ok: true });
    expect(store.get(anahtar)).not.toContain('push.test/eski');
    expect((await call('POST', 'uzaktan/bildirim/birak', { body: { endpoint: 'x' } })).status).toBe(401);
    // Sahibi çıkmayan abonelik sonunda silinir
    store.set(anahtar, JSON.stringify({ [abonelik('eski').endpoint]: { ...abonelik('eski'), soruldu: Date.now() - 15 * 86_400_000 } }));
    expect(await broadcast(deps, olay)).toBe(0);
    expect(store.get(anahtar)).toBe('{}');
  });

  it('cihazın aboneliği açılışta: sahipte yeniden bildirilir, sahip olmayan üyede bırakılır, abonelik yoksa istek yok', async () => {
    const istekler: string[] = [];
    vi.resetModules();
    vi.doMock('../src/lib/api', () => ({ get: async () => ({}), post: async (yol: string) => void istekler.push(yol) }));
    let birakildi = 0;
    let sub: object | null = { endpoint: 'https://push.test/bu', toJSON: () => ({}), unsubscribe: async () => (birakildi++, true) };
    vi.stubGlobal('window', { PushManager: 1, Notification: 1 });
    vi.stubGlobal('navigator', { userAgent: 'x', serviceWorker: { getRegistration: async () => ({ pushManager: { getSubscription: async () => sub } }) } });
    try {
      // Tarayıcı türleri testlerin derlemesinde yok: dosya adıyla yüklenir
      const { pushEsitle } = await vi.importActual<{ pushEsitle: (sahip: boolean) => Promise<void> }>('../src/lib/push');
      await pushEsitle(true);
      expect([istekler.splice(0), birakildi]).toEqual([['/uzaktan/bildirim/abone'], 0]);
      await pushEsitle(false);
      expect([istekler.splice(0), birakildi]).toEqual([['/uzaktan/bildirim/birak'], 1]);
      sub = null;
      await pushEsitle(true);
      expect(istekler).toEqual([]);
    } finally {
      vi.doUnmock('../src/lib/api');
      vi.stubGlobal('window', undefined);
      vi.stubGlobal('navigator', undefined);
    }
  });
});

describe('ekran', () => {
  it('formda seçim varsayılmaz; eksik seçim gönderilmez, bütün şubeler null gider', () => {
    expect(istekKapsami(SECILMEDI)).toBeUndefined();
    expect(istekKapsami({ kip: 'secili', idler: [] })).toBeUndefined();
    expect(istekKapsami({ kip: 'secili', idler: [A] })).toEqual([A]);
    expect(istekKapsami(kapsamdan(undefined))).toBeNull();
    expect(kapsamdan([])).toEqual({ kip: 'secili', idler: [] });
  });

  it('kapanan şube ekranda kalmaz: seçim silinir ya da eldeki veri bırakılır, döngü kurulmaz', () => {
    const hata = (code: string, status = 404) => new ApiError(status, 'x', code, {});
    expect(subeKapandi(hata('sube_yok'), B, true)).toBe(true);
    expect(subeKapandi(hata('sube_yok'), null, true)).toBe(false);
    expect(subeKapandi(hata('sube_yok'), TUMU, true)).toBe(false);
    expect(subeKapandi(hata('uye_subesiz'), null, true)).toBe(true);
    expect(subeKapandi(hata('uye_subesiz'), null, false)).toBe(false);
    expect(subeKapandi(hata('no_snapshot', 503), B, true)).toBe(false);
    expect(listeBayat({ subeler: [{ id: A }] }, [{ id: A }, { id: B }])).toBe(true);
    expect(listeBayat({ subeler: [{ id: A }] }, [{ id: A }])).toBe(false);
    expect(listeBayat(undefined, [{ id: A }])).toBe(false);
    // Seçili şube açık kaldıysa hiçbir istek düşmez: birden çok şubede liste aralıkla yenilenir, tek şubede yoklanmaz
    expect(listeAraligi([{ id: A }, { id: B }])).toBe(REMOTE_SLOW_POLL_MS);
    expect(listeAraligi([{ id: A }])).toBe(false);
    expect(listeAraligi(undefined)).toBe(false);
  });
});
