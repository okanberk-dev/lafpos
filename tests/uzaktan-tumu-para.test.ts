import { createHmac } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createElement, type FC } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { signedHeaders } from '../server/lib/signature';
import type { AyarFarki } from '../shared/ayar-farki';
import { anahtarImzaMetni, durumParmakIzi, KOMUT_TURLERI, type KontrolDurumu } from '../shared/kontrol';
import { paraAyarla } from '../shared/money';
import { ROLE_DEFAULTS } from '../shared/permissions';
import { subeParasi, subeTutari, TUMU, type TumuSube, tumuToplami, type TumuYaniti } from '../shared/uzaktan-sube';
import { type UpstashCall, upstashCommand } from './fake-upstash';
import { startApp } from './harness';
import { REDIS_ONEKI, VERCEL_ALANI } from '@shared/eski-adlar';

/**
 * AsilPOS Uzaktan'ın "Tümü"sünde para birimi (KP-11, docs/09-KENYA-PERAKENDE.md): iki kafe Türk lirasıyla, Kenya mağazası
 * şilinle çalışırken toplam, pay, toplamın günü, açılış verisinin şubesi ve ayar farkı yalnız Türk lirasıyla çalışan
 * şubelerden. Mağaza kendi satırında kendi simgesiyle durur ve toplama girmediği yazılır. Bütün şubeler Türk lirasıyla
 * çalışırken hiçbir şeyin değişmediği: tests/uzaktan-tumu-tr-sabit.test.ts (ayrımdan önceki çıktıyla). Veri uydurmadır
 */
const NB = ' ';
const KES = { paraBirimi: 'KES', yerel: 'en-KE', kesir: 0 };
const KE = { v: 1, ulke: 'KE', isTuru: 'perakende', sektor: 'ev_yasam', ...KES, dil: 'en', vergi: { varsayilan: 'B', kodlar: [{ kod: 'B', oran: 16 }] }, ozellikler: ['barkod'] };
const GUN = '2026-12-14';
const YARIN = '2026-12-15';

describe('şubenin para birimi (shared/uzaktan-sube.ts)', () => {
  it('profili gelmeyen, bozuk ya da Türk lirasıyla çalışan kasada yok; yabancı para biriminde profilin biçimi', () => {
    for (const v of [undefined, null, 'KES', 5, {}, { paraBirimi: null }, { paraBirimi: 'kes' }, { paraBirimi: 'constructor' }, { paraBirimi: 'TRY', yerel: 'tr-TR', kesir: 2 }, { paraBirimi: 'TRY', yerel: 'en-KE', kesir: 0 }]) expect([v, subeParasi(v)]).toEqual([v, null]);
    expect(subeParasi(KE)).toEqual(KES);
    // Yalnız üç alan: profilin öteki alanları (vergi, özellikler) sürüm kaydına ve yanıta girmez
    expect(Object.keys(subeParasi(KE)!)).toEqual(['paraBirimi', 'yerel', 'kesir']);
    // Eksik ya da bozuk yerel ve kesir para biriminin olağanı
    expect(subeParasi({ paraBirimi: 'KES' })).toEqual(KES);
    expect(subeParasi({ paraBirimi: 'KES', yerel: '??', kesir: 9 })).toEqual(KES);
  });

  it('tutar kendi simgesi ve ondalığıyla; tanınmayan para birimi Türk lirası sayılmaz, koduyla yazılır', () => {
    expect(subeTutari(526_000, KES)).toBe(`KES${NB}5,260`);
    expect(subeTutari(526_050, { ...KES, kesir: 2 })).toBe(`KES${NB}5,260.50`);
    const ugx = subeParasi({ paraBirimi: 'UGX', yerel: 'en-UG', kesir: 0 })!;
    expect(ugx.paraBirimi).toBe('UGX');
    expect(subeTutari(526_000, ugx)).toBe(`UGX${NB}5.260,00`);
  });
});

describe('Tümü hesabı: iki TRY ve bir KES şubesi', () => {
  const sube = (id: string, rakam: TumuSube['rakam'], o: Partial<TumuSube> = {}): TumuSube => ({ id, ad: id, at: 50_000_000, gunAcik: true, rakam, sonGorulme: null, surum: null, build: null, ...o });
  const r = (t: string, n: number, adet: number, oc = 0, ot = 0) => ({ t, n, r: adet, oc, ot });
  const tuzla = sube('tuzla', r(GUN, 1_234_550, 41, 3, 45_000));
  const marina = sube('marina', r(GUN, 655_000, 19, 1, 9_900));
  const TL = { ciro: 1_889_550, adisyon: 60, ortalama: 31_493, acikAdet: 4, acikTutar: 54_900 };

  it('toplam, ortalama ve açık hesap yalnız TL; KES şubesi satırında kendi rakamı ve biçimiyle', () => {
    const t = tumuToplami([tuzla, sube('nairobi', r(GUN, 52_600_000, 112, 2, 526_000), { para: KES }), marina]);
    expect(t.tarih).toBe(GUN);
    expect(t.toplam).toEqual(TL);
    expect(t.dahil).toEqual(['tuzla', 'marina']);
    expect(t.subeler.map((s) => s.dahil)).toEqual(['dahil', 'baska-para', 'dahil']);
    expect(t.subeler[1]).toMatchObject({ rakam: { n: 52_600_000 }, para: KES });
    // Yalnız TL şubelerin yanıtıyla aynı toplam
    expect(tumuToplami([tuzla, marina]).toplam).toEqual(TL);
  });

  it("KES'in ileri günü TRY şubelerini düşürmez; geri günü ve rakamsızlığı da toplamı etkilemez", () => {
    for (const rakam of [r(YARIN, 900_000, 3), r('2026-12-10', 900_000, 3), null]) {
      const t = tumuToplami([sube('nairobi', rakam, { para: KES }), tuzla, marina]);
      expect([rakam?.t, t.tarih, t.toplam, t.dahil]).toEqual([rakam?.t, GUN, TL, ['tuzla', 'marina']]);
      expect(t.subeler[0]!.dahil).toBe('baska-para');
    }
    // Karşıtı: TRY şubesinin ileri günü bugünkü gibi ötekini düşürür
    expect(tumuToplami([sube('tuzla', r(YARIN, 100, 1)), marina]).subeler.map((s) => s.dahil)).toEqual(['dahil', 'baska-gun']);
  });

  it('tanınmayan para birimi de toplanmaz; TRY şube yoksa toplam sıfır ve günsüz (şilin TL diye yazılmaz)', () => {
    expect(tumuToplami([tuzla, marina, sube('x', r(GUN, 5, 1), { para: { paraBirimi: 'UGX', yerel: 'tr-TR', kesir: 2 } })]).toplam).toEqual(TL);
    const t = tumuToplami([sube('a', r(GUN, 5_000, 1), { para: KES }), sube('b', r(GUN, 7_000, 1), { para: KES })]);
    expect([t.tarih, t.toplam.ciro, t.dahil]).toEqual([null, 0, []]);
  });

  it('yeniden kurulan mağazanın eski kaydı yine "eski kurulum"', () => {
    const t = tumuToplami([tuzla, sube('yeni', r(GUN, 5_000, 1), { ad: 'Nairobi', para: KES }), sube('eski', r(GUN, 4_000, 1), { ad: 'nairobi ', at: 0, para: KES })]);
    expect(t.subeler.map((s) => s.dahil)).toEqual(['dahil', 'baska-para', 'eski-kurulum']);
  });
});

// ─── Bulut (api/uzaktan.ts) ─────────────────────────────────────────────────────────────────────────────────

const ORIGIN = `https://${VERCEL_ALANI}`;
const SECRET = 's'.repeat(40);
const OWNER = 'sahip@ornek.test';
const DAVET = 'TUMU-7K3P-Q92X';
/** Mağazanın kimliği hepsinden önce sıralanır: eskiden "Tümü"nün açılış verisi onunki olurdu */
const NAIROBI = '0'.repeat(24);
const TUZLA = 'a1'.repeat(12);
const MARINA = 'b2'.repeat(12);
const store = new Map<string, string>();
const log: UpstashCall[] = [];
const ENV = ['ASILPOS_CLOUD_SECRET', 'ASILPOS_UYE_EPOSTA', 'ASILPOS_UYE_DAVET', 'KV_REST_API_URL', 'KV_REST_API_TOKEN', 'ASILPOS_UZAKTAN_DEMO', 'ASILPOS_UZAKTAN_PAROLA', 'ASILPOS_UZAKTAN_PAROLA_GEREKLI'];
const saved: Record<string, string | undefined> = {};
let token = '';

beforeAll(async () => {
  for (const k of ENV) saved[k] = process.env[k];
  for (const k of ENV) delete process.env[k];
  Object.assign(process.env, { ASILPOS_CLOUD_SECRET: SECRET, ASILPOS_UYE_EPOSTA: OWNER, ASILPOS_UYE_DAVET: DAVET, KV_REST_API_URL: 'https://redis.test', KV_REST_API_TOKEN: 't', ASILPOS_UZAKTAN_DEMO: '0' });
  const gercek = globalThis.fetch;
  vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url === 'https://redis.test') return new Response(JSON.stringify({ result: upstashCommand(store, JSON.parse(String(init!.body)) as string[], log) }));
    return url.startsWith(ORIGIN) ? new Response('yok', { status: 404 }) : gercek(input, init);
  });
  const { POST } = await api();
  const res = await POST(new Request(`${ORIGIN}/api/uzaktan?yol=uzaktan/uye`, { method: 'POST', body: JSON.stringify({ eposta: OWNER, parola: 'sahip-parola-2026', davet: DAVET }), headers: { 'x-forwarded-for': '10.0.0.7' } }));
  expect(res.status).toBe(200);
  token = ((await res.json()) as { token: string }).token;
}, 60_000);
afterAll(() => {
  vi.unstubAllGlobals();
  for (const k of ENV) saved[k] === undefined ? delete process.env[k] : (process.env[k] = saved[k]);
});

const api = () => import('../api/uzaktan');
async function oku<T = any>(path: string, etag?: string) {
  const { GET } = await api();
  const res = await GET(new Request(`${ORIGIN}/api/uzaktan?yol=${path}`, { headers: { authorization: `Bearer ${token}`, 'x-laf-dukkan': TUMU, ...(etag ? { 'if-none-match': etag } : {}) } }));
  const text = await res.text();
  return { status: res.status, etag: res.headers.get('etag'), body: (text ? JSON.parse(text) : null) as T };
}
let sira = 0;
function ozet(o: { sube: string; net: number; adisyon: number; acik?: [number, number]; date?: string; profil?: object }) {
  const date = o.date ?? GUN;
  const at = Date.now() - 60_000 + ++sira;
  return {
    v: 1,
    at,
    bootstrap: { serverTime: at, settings: { barEnabled: !o.profil }, branchName: o.sube, day: { date, zNo: 3 }, ...(o.profil ? { profil: o.profil } : {}) },
    patron: { now: at, date, dayOpen: true, netSales: o.net, orders: o.adisyon, open: { count: o.acik?.[0] ?? 0, total: o.acik?.[1] ?? 0 } },
    floor: {},
    kitchen: [],
    board: {},
    orders: {},
  };
}
async function itme(shop: string, snap: object) {
  const { POST } = await api();
  const body = JSON.stringify({ gz: gzipSync(JSON.stringify(snap)).toString('base64') });
  const res = await POST(new Request(`${ORIGIN}/api/uzaktan?yol=uzaktan/push`, { method: 'POST', body, headers: { ...signedHeaders(SECRET, 'POST', new URL(`${ORIGIN}/api/uzaktan/push`), body), 'x-laf-dukkan': shop } }));
  expect(res.status).toBe(200);
  return (await res.json()) as { ok: boolean; unchanged?: boolean };
}
const kayit = (shop: string) => JSON.parse((JSON.parse(store.get(`${REDIS_ONEKI}surum`)!) as Record<string, string>)[shop]!) as Record<string, unknown>;
const tumu = async () => (await oku<TumuYaniti>('uzaktan/tumu')).body;
const satir = (t: TumuYaniti, id: string) => t.subeler.find((s) => s.id === id)!;

const nairobiOzeti = (o: { date?: string; net?: number } = {}) => ozet({ sube: 'Nairobi', net: o.net ?? 52_600_000, adisyon: 112, acik: [2, 526_000], date: o.date, profil: KE });

describe('bulut: iki kafe ve Kenya mağazası', () => {
  beforeEach(async () => {
    store.delete(`${REDIS_ONEKI}surum`);
    await itme(TUZLA, ozet({ sube: 'Tuzla', net: 1_234_550, adisyon: 41, acik: [3, 45_000] }));
    await itme(MARINA, ozet({ sube: 'Marina', net: 655_000, adisyon: 19, acik: [1, 9_900] }));
  });

  it('toplam yalnız TL; mağazanın satırı para biçimini taşır, kafelerinki taşımaz; yanıt 304 verir', async () => {
    await itme(NAIROBI, nairobiOzeti());
    const res = await oku<TumuYaniti>('uzaktan/tumu');
    const t = res.body;
    expect(t.toplam).toEqual({ ciro: 1_889_550, adisyon: 60, ortalama: 31_493, acikAdet: 4, acikTutar: 54_900 });
    expect([...t.dahil].sort()).toEqual([TUZLA, MARINA].sort());
    expect(satir(t, NAIROBI)).toMatchObject({ ad: 'Nairobi', dahil: 'baska-para', para: KES, rakam: { n: 52_600_000, r: 112, oc: 2, ot: 526_000 } });
    for (const id of [TUZLA, MARINA]) {
      expect(Object.hasOwn(satir(t, id), 'para')).toBe(false);
      expect(Object.hasOwn(kayit(id), 'p')).toBe(false);
    }
    expect(kayit(NAIROBI).p).toEqual(KES);
    expect((await oku('uzaktan/tumu', res.etag!)).status).toBe(304);
  });

  it('mağazanın ileri günü kafeleri toplamdan düşürmez', async () => {
    await itme(NAIROBI, nairobiOzeti({ date: YARIN }));
    const t = await tumu();
    expect([t.tarih, t.toplam.ciro, t.dahil.length]).toEqual([GUN, 1_889_550, 2]);
    expect(t.subeler.map((s) => s.dahil).sort()).toEqual(['baska-para', 'dahil', 'dahil']);
  });

  it('"Tümü"nün açılış verisi kafeden: kimliği önce gelen mağazanınki değil; kafe yoksa bugünkü gibi ilk kimlik', async () => {
    await itme(NAIROBI, nairobiOzeti());
    const b = await oku('bootstrap');
    expect([b.body.branchName, b.body.settings.barEnabled, 'profil' in b.body]).toEqual(['Tuzla', true, false]);
    // Yalnız yabancı para birimli şubeler
    store.delete(`${REDIS_ONEKI}surum`);
    await itme('f'.repeat(24), ozet({ sube: 'Mombasa', net: 1_000, adisyon: 1, profil: KE }));
    await itme(NAIROBI, nairobiOzeti());
    expect((await oku('bootstrap')).body.branchName).toBe('Nairobi');
    expect((await tumu()).toplam.ciro).toBe(0);
  });

  it('para birimi bilinmeyen kayıt (eski sürüm ya da bozuk alan) Türk lirası sayılır', async () => {
    await itme(NAIROBI, nairobiOzeti({ net: 1_000 }));
    for (const p of [undefined, null, 'KES', { paraBirimi: 7 }]) {
      const hash = JSON.parse(store.get(`${REDIS_ONEKI}surum`)!) as Record<string, string>;
      hash[NAIROBI] = JSON.stringify({ ...JSON.parse(hash[NAIROBI]!), p });
      store.set(`${REDIS_ONEKI}surum`, JSON.stringify(hash));
      const t = await tumu();
      expect([p, satir(t, NAIROBI).dahil, t.toplam.ciro]).toEqual([p, 'dahil', 1_890_550]);
    }
    // Kasanın sonraki itmesi (nabzı da) para birimini yeniden yazar
    await itme(NAIROBI, nairobiOzeti({ net: 1_000 }));
    expect((await tumu()).toplam.ciro).toBe(1_889_550);
  });

  it('Upstash bütçesi: mağazanın itmesi, nabzı ve "Tümü" yoklaması kafeninkiyle aynı komutlar; kayda en çok ~70 bayt', async () => {
    await itme(NAIROBI, nairobiOzeti());
    const olc = async (f: () => Promise<unknown>) => {
      log.length = 0;
      await f();
      return log.filter((c) => !c.key.startsWith(`${REDIS_ONEKI}uye:`)).map((c) => c.cmd);
    };
    const kafe = { sube: 'Tuzla', net: 1_300_000, adisyon: 42 };
    expect(await olc(() => itme(TUZLA, ozet(kafe)))).toEqual(['HMGET', 'SET', 'HSET']);
    expect(await olc(() => itme(NAIROBI, nairobiOzeti({ net: 53_000_000 })))).toEqual(['HMGET', 'SET', 'HSET']);
    let nabiz: { unchanged?: boolean } = {};
    expect(await olc(async () => (nabiz = await itme(NAIROBI, nairobiOzeti({ net: 53_000_000 }))))).toEqual(['HMGET', 'HSET']);
    expect(nabiz.unchanged).toBe(true);
    expect(kayit(NAIROBI).p).toEqual(KES);
    expect(await olc(() => oku('uzaktan/tumu'))).toEqual(['HGETALL', 'MGET']);
    expect(JSON.stringify(kayit(NAIROBI).p).length).toBeLessThan(70);
    expect([...store.keys()].filter((k) => k.includes(NAIROBI))).toEqual([`${REDIS_ONEKI}snapshot:${NAIROBI}`]);
  });

  it('denemedeki kasa (K2-12): kasanın açılış verisindeki deneme satıra geçer; kapanınca ve bildirmeyen kasada alan yok, komut sayısı aynı', async () => {
    const denemeli = (deneme: unknown) => {
      const o = nairobiOzeti();
      return { ...o, bootstrap: { ...o.bootstrap, integrations: { deneme } } };
    };
    await itme(NAIROBI, nairobiOzeti());
    log.length = 0;
    await itme(NAIROBI, denemeli(true));
    expect(log.map((c) => c.cmd)).toEqual(['HMGET', 'SET', 'HSET']);
    expect(satir(await tumu(), NAIROBI)).toMatchObject({ deneme: true, rakam: { n: 52_600_000 } });
    for (const deneme of [false, undefined, null, 'true', 1]) {
      await itme(NAIROBI, denemeli(deneme));
      expect([deneme, Object.hasOwn(satir(await tumu(), NAIROBI), 'deneme'), Object.hasOwn(kayit(NAIROBI), 'dn')]).toEqual([deneme, false, false]);
    }
    // Açılış verisinde alanı olmayan (eski) kasa: satır ve kayıt bugünkü gibi
    for (const id of [TUZLA, MARINA]) expect([Object.hasOwn(satir(await tumu(), id), 'deneme'), Object.hasOwn(kayit(id), 'dn')]).toEqual([false, false]);
  });

  it('ayar farkı mağazayı kafelerle karşılaştırmaz, nedenini yazar', async () => {
    await itme(NAIROBI, nairobiOzeti());
    const durum = (kurulum: string, quickCash: string): KontrolDurumu => ({
      v: 1,
      at: 5,
      acik: true,
      turler: [...KOMUT_TURLERI],
      anahtar: 'MIIBIjANBgkqh',
      anahtarImza: createHmac('sha256', SECRET).update(anahtarImzaMetni(kurulum, 'MIIBIjANBgkqh')).digest('base64url'),
      personel: [],
      roller: [{ rol: 'kasiyer', izinler: ROLE_DEFAULTS.kasiyer, ozel: false, kisi: 1 }],
      servisModu: 'masa',
      ayarlar: { quickCash },
    });
    expect(durumParmakIzi(durum(TUZLA, '1'))).toBeTruthy();
    for (const [id, q] of [[TUZLA, '50 ₺, 100 ₺'], [MARINA, '50 ₺, 100 ₺'], [NAIROBI, '1.000 ₺']] as const) store.set(`${REDIS_ONEKI}kontrol:durum:${id}`, JSON.stringify(durum(id, q)));
    const f = (await oku<AyarFarki>('kontrol/ayar-farki')).body;
    expect(f.subeler.map((s) => s.ad).sort()).toEqual(['Marina', 'Tuzla']);
    expect(f.farklar).toEqual([]);
    expect(f.eksik).toEqual([{ id: NAIROBI, ad: 'Nairobi', neden: 'başka para biriminde, karşılaştırılmaz' }]);
  });

  it('asistanın iki aracı: toplam TL, mağazanın tutarı "KES" ile okunur ve toplama girmediği söylenir', async () => {
    await itme(NAIROBI, nairobiOzeti({ date: YARIN }));
    const { aracBul, guvenliCikti } = await import('../api/_asistan-araclar');
    const t = await tumu();
    const ctx = { kapsam: 'hepsi' as const, veri: { rapor: async () => null, tumu: async () => t, dukkanlar: async () => t.subeler.map((s) => ({ id: s.id, ad: s.ad })), bugun: () => GUN } };
    const sor = async (ad: string) => ((guvenliCikti(await aracBul(ad)!.run({}, ctx)) as { veri: any }).veri);
    const k = await sor('sube_karsilastirma');
    expect(k.toplam).toMatchObject({ ciro: 1_889_550, ciroOkunur: '18.895,50 ₺' });
    expect(k.subeler.find((s: { sube: string }) => s.sube === 'Nairobi')).toEqual({
      sube: 'Nairobi',
      gunAcik: true,
      ciro: 52_600_000,
      ciroOkunur: `KES${NB}526,000`,
      adisyon: 112,
      ortalamaSepet: 469_643,
      ortalamaSepetOkunur: `KES${NB}4,696`,
      acikAdet: 2,
      acikTutar: 526_000,
      acikTutarOkunur: `KES${NB}5,260`,
      toplamaDahil: false,
      paraBirimi: 'KES',
      tarih: YARIN,
      not: 'Başka para birimiyle çalışıyor; tutarı toplama girmez',
    });
    expect(k.subeler.find((s: { sube: string }) => s.sube === 'Tuzla')).not.toHaveProperty('paraBirimi');
    const a = await sor('acik_adisyon');
    expect(a.subeler.find((s: { sube: string }) => s.sube === 'Nairobi')).toMatchObject({ acikTutarOkunur: `KES${NB}5,260`, paraBirimi: 'KES' });
    expect(a.subeler.find((s: { sube: string }) => s.sube === 'Marina')).toMatchObject({ acikTutarOkunur: '99,00 ₺' });
  });
});

// ─── Ekran (src/pages/patron/TumuPaneli.tsx) ────────────────────────────────────────────────────────────────

describe('"Tümü" paneli: Kenya mağazası kendi satırında', () => {
  const yukle = async <T,>(yol: string) => (await import(/* @vite-ignore */ yol)) as T;
  const AN = Date.parse('2026-12-14T21:40:00+03:00');
  const sube = (id: string, ad: string, rakam: TumuSube['rakam'], o: Partial<TumuSube> = {}): TumuSube => ({ id, ad, at: AN - 60_000, gunAcik: true, rakam, sonGorulme: null, surum: '0.61.0', build: 1000, ...o });
  const tuzla = sube(TUZLA, 'Tuzla', { t: GUN, n: 1_234_550, r: 41, oc: 3, ot: 45_000 });
  const marina = sube(MARINA, 'Marina', { t: GUN, n: 655_000, r: 19, oc: 1, ot: 9_900 });
  const nairobi = (t: string | null, o: Partial<TumuSube> = {}) => sube(NAIROBI, 'Nairobi', t ? { t, n: 52_600_000, r: 112, oc: 2, ot: 526_000 } : null, { para: KES, ...o });
  beforeAll(() => void vi.useFakeTimers({ toFake: ['Date'], now: AN }));
  afterAll(() => void vi.useRealTimers());

  async function ekran(subeler: TumuSube[]): Promise<{ html: string; metin: string; satir: (ad: string) => string }> {
    const { default: TumuPaneli } = await yukle<{ default: FC }>('../src/pages/patron/TumuPaneli');
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
    qc.setQueryData(['uzaktan', 'tumu'], tumuToplami(subeler));
    qc.setQueryData(['kontrol', 'ayar-farki'], { subeler: [], eksik: [], farklar: [] });
    const html = renderToStaticMarkup(createElement(QueryClientProvider, { client: qc }, createElement(MemoryRouter, null, createElement(TumuPaneli))));
    qc.clear();
    const duz = (h: string) => h.replace(/<[^>]+>/g, '|').replace(/\|+/g, '|');
    return { html, metin: duz(html), satir: (ad) => duz(html.split('<li').find((x) => x.includes(`${ad} şubesinin panelini aç`)) ?? '') };
  }

  it('toplam TL; mağaza "KES" ile, toplama girmediği satırında ve toplamın altında yazar, payı yok', async () => {
    const e = await ekran([marina, nairobi(GUN), tuzla]);
    expect(e.metin).toContain('₺18.895,50');
    expect(e.metin).toContain('Toplamda: Marina, Tuzla. Toplamda yok: Nairobi (başka para biriminde)');
    expect(e.metin).toContain('|2/3|');
    const s = e.satir('Nairobi');
    expect(s).toContain(`|KES${NB}526,000|toplama girmez|`);
    expect(s).toContain('Gün açık · 112 adisyon · sürüm');
    expect(s).not.toMatch(/₺|%|rakamlar/);
    // Kafelerin payı yalnız TL toplamından (35 + 65)
    expect(e.satir('Marina')).toContain('₺6.550,00|%35|');
    expect(e.satir('Tuzla')).toContain('₺12.345,50|%65|');
    // Başlık toplamın kimin olduğunu söyler; "bütün şubeler" demez
    expect(e.html).toContain('aria-label="Türk lirasıyla çalışan şubelerin bugünkü cirosu"');
    expect(e.html).not.toMatch(/[Bb]ütün şube/);
  });

  it('denemedeki kasanın rozeti "Canlı" değil "Deneme" (İngilizcede "Trial"); verisi eski ya da çevrimdışıysa yine o söylenir', async () => {
    const { useDil } = await yukle<typeof import('../src/lib/dil')>('../src/lib/dil');
    const rozet = async (o: Partial<TumuSube>) => (await ekran([tuzla, nairobi(GUN, o)])).satir;
    expect((await rozet({}))('Nairobi')).toContain('|Nairobi|Canlı|');
    expect((await rozet({ deneme: true }))('Nairobi')).toContain('|Nairobi|Deneme|');
    expect((await rozet({ deneme: true }))('Tuzla')).toContain('|Tuzla|Canlı|');
    expect((await rozet({ deneme: true, at: AN - 11 * 60_000 }))('Nairobi')).toContain('|Nairobi|Veri eski|');
    expect((await rozet({ deneme: true, at: AN - 31 * 60_000 }))('Nairobi')).toContain('|Nairobi|Çevrimdışı|');
    useDil.setState({ dil: 'en', hesap: 'en' });
    try {
      const e = await ekran([tuzla, nairobi(GUN, { deneme: true })]);
      expect(e.metin).toContain('|Nairobi|Trial|');
      expect(e.metin).toContain('|Tuzla|Live|');
    } finally {
      useDil.setState({ dil: 'tr', hesap: 'tr' });
    }
  });

  it('mağaza yeni güne önce geçtiyse tutarı tarihiyle, geride kaldıysa "Bugün veri yok"; toplam iki durumda da kafelerin', async () => {
    const ileri = await ekran([marina, nairobi(YARIN), tuzla]);
    expect(ileri.metin).toContain('₺18.895,50');
    expect(ileri.metin).toContain('14 Aralık 2026 Pazartesi');
    expect(ileri.satir('Nairobi')).toContain('rakamlar 15 Aralık 2026 Salı');
    expect(ileri.satir('Nairobi')).toContain(`|KES${NB}526,000|toplama girmez|`);
    const geri = await ekran([marina, nairobi('2026-12-13'), tuzla]);
    expect(geri.metin).toContain('₺18.895,50');
    expect(geri.satir('Nairobi')).toContain('rakamlar 13 Aralık 2026 Pazar');
    expect(geri.satir('Nairobi')).toContain('|Bugün veri yok|toplama girmez|');
    expect(geri.satir('Nairobi')).not.toContain('KES');
  });

  it('rakamı gelmeyen mağaza; kafelerden rakam gelmediyse metin hangi şubeleri beklediğini söyler', async () => {
    expect((await ekran([marina, nairobi(null), tuzla])).satir('Nairobi')).toContain('|Rakam gelmedi|toplama girmez|');
    const e = await ekran([sube(TUZLA, 'Tuzla', null), nairobi(GUN)]);
    expect(e.metin).toContain('Bugün için Türk lirasıyla çalışan hiçbir şubeden rakam gelmedi. Toplamda yok: Tuzla (rakam gelmedi), Nairobi (başka para biriminde)');
    expect(e.satir('Nairobi')).toContain(`KES${NB}526,000`);
  });

  it('toplamın "son veri" saati mağazanınki değil', async () => {
    const e = await ekran([{ ...tuzla, at: AN - 8 * 60_000 }, nairobi(GUN, { at: AN - 1_000 })]);
    // Şube listesinden önceki bölüm (toplamın künyesi); satırlar kendi saatini ayrıca yazar
    const kunye = e.metin.slice(0, e.metin.indexOf('Toplamda:'));
    expect(kunye).toMatch(/son veri 21:32:00/i);
    expect(kunye).not.toContain('21:39:59');
    expect(e.satir('Nairobi')).toContain('son veri 21:39:59');
  });
});

// ─── Kasadan buluta: gerçek kasanın özeti ───────────────────────────────────────────────────────────────────

describe('Kenya kasasının gerçek özeti para birimini taşır (kasa güncellemesi gerekmez)', () => {
  it('kafe özetinde alan yok; profil KES olunca bulut kaydında ve "Tümü"de KES', async () => {
    const h = await startApp();
    try {
      const { buildSnapshot } = await import('../server/sync/cloud');
      const { profilHaber } = await import('../server/sync/panel-profil');
      store.delete(`${REDIS_ONEKI}surum`);
      await itme(NAIROBI, buildSnapshot(Date.now() - 20_000));
      expect(kayit(NAIROBI)).not.toHaveProperty('p');
      expect(profilHaber(KE)).toBe('uygulandi');
      await itme(NAIROBI, buildSnapshot(Date.now() - 10_000));
      expect(kayit(NAIROBI).p).toEqual(KES);
      await itme(TUZLA, ozet({ sube: 'Tuzla', net: 100_000, adisyon: 2 }));
      const t = await tumu();
      expect(satir(t, NAIROBI)).toMatchObject({ dahil: 'baska-para', para: KES });
      expect(t.dahil).toEqual([TUZLA]);
    } finally {
      paraAyarla(null);
      h.cleanup();
    }
  }, 60_000);
});
