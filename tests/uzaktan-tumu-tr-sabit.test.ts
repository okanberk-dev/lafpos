import { createHmac } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createElement, type FC } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { signedHeaders } from '../server/lib/signature';
import { anahtarImzaMetni, durumParmakIzi, KOMUT_TURLERI, type KontrolDurumu } from '../shared/kontrol';
import { ROLE_DEFAULTS } from '../shared/permissions';
import { TUMU, type TumuYaniti } from '../shared/uzaktan-sube';
import { type UpstashCall, upstashCommand } from './fake-upstash';
import { REDIS_ONEKI, VERCEL_ALANI } from '@shared/eski-adlar';

/**
 * Türkiye kilidi, AsilPOS Uzaktan'ın "Tümü"sü (KP-11; docs/09-KENYA-PERAKENDE.md §3.3 kural 1): bütün şubeleri Türk lirasıyla
 * çalışan hesapta para birimi ayrımı hiçbir şeyi değiştirmez. Beklenen dosya (tests/fixtures/uzaktan-tumu-tr.golden.json)
 * ayrımdan ÖNCEKİ kodla (0.61.0, 31b76eef) üretildi; yalnız bilerek yeniden üretilir:
 * ASILPOS_GOLDEN=1 npx vitest run --project node tests/uzaktan-tumu-tr-sabit.test.ts
 *
 * Sabitlenenler (gövdeler metin olarak: alan sırası da): sürüm kaydı (Redis), "Tümü" yanıtı ve etiketi, "Tümü"de açılış verisi
 * ve etiketi, şubelerin ayar farkı, asistanın iki aracı, itmenin ve yoklamaların Upstash komutları, "Tümü" panelinin HTML'i.
 * Durumlar: iki kafe aynı gün; biri dün kaldı; profili olan ama parası TL olan mağaza; yeniden kurulmuş kasa ve rakamsız kasa
 */
const DOSYA = new URL('./fixtures/uzaktan-tumu-tr.golden.json', import.meta.url);
const URET = process.env.ASILPOS_GOLDEN === '1';

const ORIGIN = `https://${VERCEL_ALANI}`;
const SECRET = 's'.repeat(40);
const OWNER = 'sahip@ornek.test';
const AN = Date.parse('2026-12-14T21:40:00+03:00');
const GUN = '2026-12-14';
const ANAHTARLAR = { tuzla: 'kasa-tuzla-anahtari-'.padEnd(48, 't'), marina: 'kasa-marina-anahtari-'.padEnd(48, 'm'), magaza: 'kasa-magaza-anahtari-'.padEnd(48, 'g'), eski: 'kasa-eski-anahtari-'.padEnd(48, 'e') };

const store = new Map<string, string>();
const log: UpstashCall[] = [];
const ENV = ['ASILPOS_CLOUD_SECRET', 'ASILPOS_UYE_EPOSTA', 'ASILPOS_UYE_DAVET', 'KV_REST_API_URL', 'KV_REST_API_TOKEN', 'ASILPOS_UZAKTAN_DEMO', 'ASILPOS_UZAKTAN_PAROLA', 'ASILPOS_UZAKTAN_PAROLA_GEREKLI'];
const saved: Record<string, string | undefined> = {};

const api = () => import('../api/uzaktan');
const yukle = async <T,>(yol: string) => (await import(/* @vite-ignore */ yol)) as T;
let token = '';
const id: Record<keyof typeof ANAHTARLAR, string> = { tuzla: '', marina: '', magaza: '', eski: '' };

async function oku(path: string) {
  const { GET } = await api();
  const res = await GET(new Request(`${ORIGIN}/api/uzaktan?yol=${path}`, { headers: { 'x-forwarded-for': '10.0.0.7', authorization: `Bearer ${token}`, 'x-laf-dukkan': TUMU } }));
  return { status: res.status, etag: res.headers.get('etag'), govde: await res.text() };
}
async function gonder(path: string, body: string, headers: Record<string, string>) {
  const { POST } = await api();
  const res = await POST(new Request(`${ORIGIN}/api/uzaktan?yol=${path}`, { method: 'POST', body, headers: { 'x-forwarded-for': '10.9.9.9', ...headers } }));
  const text = await res.text();
  expect(res.status, text).toBe(200);
  return JSON.parse(text) as any;
}
const imzali = (key: string, path: string, body: string) => signedHeaders(key, 'POST', new URL(`${ORIGIN}/api/${path}`), body);

/** Kasanın canlı özeti; `profil` yalnız varsayılan olmayan kasada (server/services/bootstrap.ts) */
function ozet(o: { at: number; sube: string; net: number; adisyon: number; acik?: [number, number]; date?: string; gunAcik?: boolean; profil?: object; patron?: object }) {
  const date = o.date ?? GUN;
  return {
    v: 1,
    at: o.at,
    bootstrap: { serverTime: o.at, settings: { businessName: "L'Affogato", barEnabled: true }, branchName: o.sube, day: o.gunAcik === false ? null : { date, zNo: 3 }, ...(o.profil ? { profil: o.profil } : {}) },
    patron: o.patron ?? { now: o.at, date, dayOpen: o.gunAcik !== false, netSales: o.net, orders: o.adisyon, open: { count: o.acik?.[0] ?? 0, total: o.acik?.[1] ?? 0 }, lastOrderAt: AN - 12 * 60_000, openSince: AN - 12 * 3_600_000, lastDayClose: { at: AN - 22 * 3_600_000, zNo: 41, date: '2026-12-13' } },
    floor: {},
    kitchen: [],
    board: {},
    orders: {},
  };
}
async function itme(kim: keyof typeof ANAHTARLAR, o: Parameters<typeof ozet>[0]) {
  const body = JSON.stringify({ gz: gzipSync(JSON.stringify(ozet(o))).toString('base64') });
  return gonder('uzaktan/push', body, { ...imzali(SECRET, 'uzaktan/push', body), 'x-laf-dukkan': id[kim] });
}

function durum(kurulum: string, ayarlar: Record<string, string>): KontrolDurumu {
  return {
    v: 1,
    at: AN - 60_000,
    acik: true,
    turler: [...KOMUT_TURLERI],
    anahtar: 'MIIBIjANBgkqh',
    anahtarImza: createHmac('sha256', SECRET).update(anahtarImzaMetni(kurulum, 'MIIBIjANBgkqh')).digest('base64url'),
    personel: [{ id: 'p_patron', ad: 'Deniz Kaya', rol: 'patron', renk: '#1f3d2b', aktif: true, indirim: 100, sonGiris: null }],
    roller: (['patron'] as const).map((rol) => ({ rol, izinler: ROLE_DEFAULTS[rol], ozel: false, kisi: 1 })),
    servisModu: 'masa',
    ayarlar,
  };
}
async function nabiz(kim: keyof typeof ANAHTARLAR, d?: KontrolDurumu) {
  const body = JSON.stringify({ surum: '0.61.0', build: 1000, gunAcik: true, kesinHedef: true, ...(d ? { kontrol: { ozet: durumParmakIzi(d), durum: d } } : {}) });
  await gonder('merkez/nabiz', body, { 'x-laf-kurulum': id[kim], ...imzali(ANAHTARLAR[kim], 'merkez/nabiz', body) });
}

/** "Tümü" panelinin HTML'i: yanıt ve ayar farkı önbellekte (ekran istek atmaz) */
async function ekran(tumu: string, fark: string): Promise<string> {
  const { default: TumuPaneli } = await yukle<{ default: FC }>('../src/pages/patron/TumuPaneli');
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  qc.setQueryData(['uzaktan', 'tumu'], JSON.parse(tumu));
  qc.setQueryData(['kontrol', 'ayar-farki'], JSON.parse(fark));
  const html = renderToStaticMarkup(createElement(QueryClientProvider, { client: qc }, createElement(MemoryRouter, null, createElement(TumuPaneli))));
  qc.clear();
  return html;
}

async function asistan(tumu: string) {
  const { aracBul, guvenliCikti } = await import('../api/_asistan-araclar');
  const t = JSON.parse(tumu) as TumuYaniti;
  const ctx = { kapsam: 'hepsi' as const, veri: { rapor: async () => null, tumu: async () => t, dukkanlar: async () => t.subeler.map((s) => ({ id: s.id, ad: s.ad })), bugun: () => GUN } };
  const out: Record<string, string> = {};
  for (const ad of ['acik_adisyon', 'sube_karsilastirma']) out[ad] = JSON.stringify(guvenliCikti(await aracBul(ad)!.run({}, ctx)));
  return out;
}

const kayitlar = () => Object.entries(JSON.parse(store.get(`${REDIS_ONEKI}surum`)!) as Record<string, string>).sort(([a], [b]) => (a < b ? -1 : 1));

async function hal() {
  log.length = 0;
  const tumu = await oku('uzaktan/tumu');
  const yoklama = log.filter((c) => !c.key.startsWith(`${REDIS_ONEKI}uye:`)).map((c) => c.cmd);
  const acilis = await oku('bootstrap');
  const fark = await oku('kontrol/ayar-farki');
  return { kayitlar: kayitlar(), tumu, yoklama, acilis, fark, asistan: await asistan(tumu.govde), ekran: await ekran(tumu.govde, fark.govde) };
}

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: AN });
  for (const k of ENV) saved[k] = process.env[k];
  for (const k of ENV) delete process.env[k];
  Object.assign(process.env, { ASILPOS_CLOUD_SECRET: SECRET, ASILPOS_UYE_EPOSTA: OWNER, ASILPOS_UYE_DAVET: 'TUMU-7K3P-Q92X', KV_REST_API_URL: 'https://redis.test', KV_REST_API_TOKEN: 't', ASILPOS_UZAKTAN_DEMO: '0' });
  vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url === 'https://redis.test') return new Response(JSON.stringify({ result: upstashCommand(store, JSON.parse(String(init!.body)) as string[], log) }));
    return new Response('yok', { status: 404 });
  });
  const { installIdFor } = await import('../api/_merkez');
  for (const k of Object.keys(ANAHTARLAR) as (keyof typeof ANAHTARLAR)[]) id[k] = installIdFor(ANAHTARLAR[k]);
  token = (await gonder('uzaktan/uye', JSON.stringify({ eposta: OWNER, parola: 'sahip-parola-2026', davet: 'TUMU-7K3P-Q92X' }), {})).token as string;
  for (const k of ['tuzla', 'marina', 'magaza'] as const) {
    const body = JSON.stringify({ id: id[k], anahtar: ANAHTARLAR[k], surum: '0.61.0', build: 1000 });
    await gonder('merkez/kayit', body, imzali(SECRET, 'merkez/kayit', body));
  }
  await nabiz('tuzla', durum(id.tuzla, { serviceMode: 'masa', quickCash: '50 ₺, 100 ₺', closingTime: '23:00' }));
  await nabiz('marina', durum(id.marina, { serviceMode: 'masa', quickCash: '100 ₺, 200 ₺', closingTime: '24:00' }));
}, 120_000);
afterAll(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  for (const k of ENV) saved[k] === undefined ? delete process.env[k] : (process.env[k] = saved[k]);
});

describe('bütün şubeleri Türk lirasıyla çalışan hesapta "Tümü" değişmez', () => {
  it('sürüm kaydı, yanıtlar, etiketler, Upstash komutları, asistan araçları ve ekran dosyayla bayt bayt aynı', async () => {
    const cikti: Record<string, unknown> = {};
    log.length = 0;
    await itme('tuzla', { at: AN - 60_000, sube: 'Tuzla', net: 1_234_550, adisyon: 41, acik: [3, 45_000] });
    cikti.itmeKomutlari = log.map((c) => c.cmd);
    await itme('marina', { at: AN - 120_000, sube: 'Marina', net: 655_000, adisyon: 19, acik: [1, 9_900] });
    cikti.ikiKafe = await hal();

    // Marina dünde kaldı (gün kapalı): toplamın günü en yeni gün
    await itme('marina', { at: AN - 110_000, sube: 'Marina', net: 300_000, adisyon: 9, date: '2026-12-13', gunAcik: false });
    cikti.biriDun = await hal();

    // Profili olan ama Türk lirasıyla çalışan şube (Türkiye mağazası): toplama girer, satırında para alanı yok
    await nabiz('magaza');
    await itme('magaza', { at: AN - 50_000, sube: 'Mağaza', net: 99_950, adisyon: 4, profil: { v: 1, ulke: 'TR', isTuru: 'perakende', sektor: 'ev_yasam', paraBirimi: 'TRY', yerel: 'tr-TR', kesir: 2, dil: 'tr', ozellikler: [] } });
    cikti.turkiyeMagazasi = await hal();

    // Yeniden kurulmuş kasanın eski kaydı ve rakamı gelmeyen şube
    await itme('eski', { at: AN - 5 * 3_600_000, sube: 'Tuzla', net: 800_000, adisyon: 30 });
    await itme('marina', { at: AN - 40_000, sube: 'Marina', net: 0, adisyon: 0, patron: { dayOpen: true } });
    cikti.eskiKurulum = await hal();

    const metin = `${JSON.stringify(cikti, null, 2)}\n`;
    if (URET) writeFileSync(DOSYA, metin);
    expect(existsSync(DOSYA), 'beklenen dosya yok: tests/fixtures/uzaktan-tumu-tr.golden.json (yalnız ASILPOS_GOLDEN=1 ile üretilir)').toBe(true);
    expect(metin).toBe(readFileSync(DOSYA, 'utf8'));
  });

  it('AsilPOS Uzaktan\'ın dili (S-08): Kenya mağazası İngilizce açıldıktan sonra "Tümü" yine Türkçe, çizimi dosyayla aynı', async () => {
    const beklenen = (JSON.parse(readFileSync(DOSYA, 'utf8')) as { eskiKurulum: { ekran: string } }).eskiKurulum.ekran;
    const KENYA = '0a1b2c3d4e5f6a7b8c9d0e1f';
    const KE_MAGAZA = { v: 1, ulke: 'KE', isTuru: 'perakende', sektor: 'ev_yasam', paraBirimi: 'KES', yerel: 'en-KE', kesir: 0, dil: 'en', ozellikler: ['barkod'] };
    vi.stubEnv('VITE_ASILPOS_UZAKTAN', '1');
    vi.resetModules();
    const remote = await import('../src/lib/remote');
    expect(remote.REMOTE).toBe(true);
    const { acilisiTamamla } = await import('../src/lib/boot');
    const { useDil } = await import('../src/lib/dil');
    const acilis = { products: [], profil: KE_MAGAZA } as unknown as Parameters<typeof acilisiTamamla>[0];
    const tumu = await oku('uzaktan/tumu');
    const fark = await oku('kontrol/ayar-farki');
    try {
      // Uzaktan'ın "Tümü" paneli dil kurulmadan: dosyadakinin aynısı, yalnız Uzaktan'a özgü "kafeden son veri" satırı fazla
      remote.chooseShop(TUMU);
      const once = await ekran(tumu.govde, fark.govde);
      expect(once.replace(/<span class="block text-warning-ink">Kafeden son veri [^<]*<\/span>/, '')).toBe(beklenen);
      // Kenya mağazası seçili: ekran İngilizce (aynı panel o dilde çizilseydi farklı olurdu: deneme boş değil)
      remote.chooseShop(KENYA);
      await acilisiTamamla(acilis, KENYA);
      expect(useDil.getState().dil).toBe('en');
      expect(await ekran(tumu.govde, fark.govde)).not.toBe(once);
      // "Tümü": açılış verisi mağazanın profilini taşısa da Türkçe; çizim bayt bayt öncekinin aynısı
      remote.chooseShop(TUMU);
      await acilisiTamamla(acilis, TUMU);
      expect(useDil.getState().dil).toBe('tr');
      expect(await ekran(tumu.govde, fark.govde)).toBe(once);
    } finally {
      remote.chooseShop(null);
      vi.unstubAllEnvs();
      vi.resetModules();
    }
  });
});
