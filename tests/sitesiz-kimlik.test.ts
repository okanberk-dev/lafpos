import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { ESKI_ENV_ONEKI } from '@shared/eski-adlar';
import { KIMLIK_DOSYALARI, SITESIZ_KIMLIK_ISARETI, SITESIZ_KIMLIK_KLASORU } from '@shared/kimlik';
import { ASILPOS_ISARET } from '../src/lib/imza';
import { SITESIZ_ACILIS_BICEMI, sitesizAcilisi, sitesizKimligi, sitesizManifesti, UZAKTAN_ACILIS_BICEMI, UZAKTAN_KIMLIK_DOSYALARI, UZAKTAN_KIMLIK_KLASORU, uzaktanAcilisi } from '../vite.config';
import { type Harness, startApp } from './harness';

/**
 * Sitesiz kasada açılış ekranı, simge ve manifest AsilPOS kimliğinde (KS32; docs/KALANLAR.md §4). Siteye bağlı olmayan
 * kasa (mağaza, Türkiye dışındaki şube) açılışta, sekmede ve ana ekrana eklenen uygulamada işletmenin markasını (L'Af)
 * gösteriyordu. Kasa derlemesi AsilPOS kimliğini dist/web/asilpos-kimligi/ altına yazar (vite.config.ts `sitesizKimligi`); kasa
 * sunucusu şubenin site bağına göre sayfayı ve kimlik dosyalarını aynı adreslerden verir (server/app.ts). Siteye bağlı
 * kasada (Tuzla, Marina) hiçbir yanıt değişmez; Uzaktan derlemesinin kimliği tests/uzaktan-kimlik.test.ts'te. Tarayıcıdaki
 * denetim e2e/sitesiz.mjs'te
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
type Mod = Record<string, any>;
const root = new URL('../', import.meta.url);
const yol = (p: string) => new URL(p, root);
const read = (p: string) => readFileSync(yol(p), 'utf8').replace(/\r\n/g, '\n');
const bytes = (p: string) => readFileSync(yol(p));
const load = (p: string) => import(/* @vite-ignore */ yol(p).href) as Promise<Mod>;
const sha = (b: Buffer | string) => createHash('sha256').update(b).digest('hex');
const html = read('index.html');
/** Açılış ekranının karosundaki iki katman (harf ve çekirdek SVG'leri), yazıldığı gibi */
const katmanlar = (s: string) => [...s.matchAll(/<svg class="acilis-(?:harf|cekirdek)"[\s\S]*?<\/svg>/g)].map((m) => m[0]);

const dirs: string[] = [];
const gecici = () => {
  const d = mkdtempSync(join(tmpdir(), 'asilpos-sitesiz-kimlik-'));
  dirs.push(d);
  return d;
};
// Modüller yalnız React çiziminde yeniden yüklenir (ciz); o bölüm dosyanın sonunda: sunucu bölümü kendi env modülünü ve
// sınama veritabanını (sql.js projesinde modül kaydında) tutar
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
afterAll(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe('sitesiz kasanın açılış sayfası (vite.config.ts sitesizAcilisi)', () => {
  const sitesiz = sitesizAcilisi(html);

  it("karo Uzaktan'ınkiyle aynı AsilPOS katmanları; L'Af yolu yok", async () => {
    const { LETTERS, BEAN } = await load('src/components/LafMark.tsx');
    expect(html).toContain(LETTERS);
    expect(sitesiz).not.toContain(LETTERS);
    expect(sitesiz).not.toContain(BEAN);
    expect(katmanlar(sitesiz)).toEqual(katmanlar(uzaktanAcilisi(html)));
    expect(katmanlar(sitesiz).join('').match(/<circle /g)).toHaveLength(ASILPOS_ISARET.length);
    expect(sitesiz).not.toMatch(/affogato|L'Af/i);
  });

  it('biçemi Uzaktan\'ınkiyle aynı kurallar (yalnız yorum satırı ayrı); Uzaktan\'ın biçemi değişmedi', () => {
    const ilk = (s: string) => s.slice(0, s.indexOf('\n') + 1);
    expect(ilk(UZAKTAN_ACILIS_BICEMI)).toBe("      /* AsilPOS Uzaktan: karo asilpos.com'un uygulama simgesi, işaret kare (vite.config.ts uzaktanAcilisi) */\n");
    expect(ilk(SITESIZ_ACILIS_BICEMI)).toBe("      /* Sitesiz kasa: karo asilpos.com'un uygulama simgesi, işaret kare (vite.config.ts sitesizAcilisi) */\n");
    expect(SITESIZ_ACILIS_BICEMI.slice(ilk(SITESIZ_ACILIS_BICEMI).length)).toBe(UZAKTAN_ACILIS_BICEMI.slice(ilk(UZAKTAN_ACILIS_BICEMI).length));
    // Uzaktan'ın biçeminin bugünkü baytları (tek kaynaktan üretilmeye başladı, değeri aynı)
    expect(sha(UZAKTAN_ACILIS_BICEMI)).toBe('0ae7bffd5d4f55c413479a9e2b16559672adc51682e5adc4e79f986ec6cfd5fb');
    expect(sitesiz.split(SITESIZ_ACILIS_BICEMI)).toHaveLength(2);
    expect(sitesiz).not.toContain(UZAKTAN_ACILIS_BICEMI);
  });

  it('<html> sitesiz kasanın işaretini taşır; karo, biçem ve işaret geri alınınca kaynak sayfa', () => {
    expect(html).not.toContain('data-kimlik');
    expect(sitesiz).toContain(`<html lang="tr" translate="no" data-kimlik="${SITESIZ_KIMLIK_ISARETI}">`);
    expect(sitesiz.match(/data-kimlik=/g)).toHaveLength(1);
    const [h0, c0] = katmanlar(html);
    const [h1, c1] = katmanlar(sitesiz);
    const geri = sitesiz.replace(SITESIZ_ACILIS_BICEMI, '').replace(h1!, h0!).replace(c1!, c0!).replace(` data-kimlik="${SITESIZ_KIMLIK_ISARETI}"`, '');
    expect(geri).toBe(html);
    // Sayfanın betik ve biçem bağlantıları aynen: sunucunun sürüm denetimi (src/lib/buildWatch.ts) aynı ana betiği görür
    const baglantilar = (s: string) => [...s.matchAll(/<(?:script|link)\b[^>]*>/g)].map((m) => m[0]);
    expect(baglantilar(sitesiz)).toEqual(baglantilar(html));
  });

  it('aranan yapı yoksa derleme durur (sitesiz kasa sessizce işletmenin kimliğiyle çıkmaz)', () => {
    expect(() => sitesizAcilisi(html.replace('class="acilis-cekirdek"', 'class="acilis-baska"'))).toThrow(/bulunamadı \(vite\.config\.ts sitesizAcilisi\)/);
    expect(() => sitesizAcilisi(html.replace('<html lang="tr" translate="no">', '<!-- -->'))).toThrow(/<html> etiketi bulunamadı/);
    expect(() => sitesizAcilisi(sitesiz)).toThrow(/bulunamadı/);
  });
});

describe('sitesiz kasanın manifest\'i (vite.config.ts sitesizManifesti)', () => {
  it("adı AsilPOS, işletme adı yok; kimlik, kapsam, görünüm, renkler ve simge adresleri kasanınkiyle aynı", () => {
    const k = JSON.parse(read('public/manifest.webmanifest'));
    expect(k.name).toMatch(/Affogato/);
    const m = JSON.parse(sitesizManifesti(read('public/manifest.webmanifest')));
    expect(m.name).toBe('AsilPOS');
    expect(m.short_name).toBe('AsilPOS');
    expect(m.description).toBe('AsilPOS satış noktası');
    expect(JSON.stringify(m)).not.toMatch(/affogato|lafmaliyet|ladmin/i);
    expect({ ...m, name: k.name, description: k.description }).toEqual(k);
    expect(Object.keys(m)).toEqual(Object.keys(k));
    for (const i of m.icons) expect(KIMLIK_DOSYALARI as readonly string[], i.src).toContain(i.src.slice(1));
  });
});

/** Eklentiyi sahte yapılandırmayla kurar (Vite'in configResolved'a verdiği kadarı) */
function eklenti(env: Record<string, string>, mode: string, outDir = 'dist/web') {
  const p = sitesizKimligi();
  const gunluk: string[] = [];
  (p.configResolved as (c: unknown) => void)({ env, mode, root: fileURLToPath(root), build: { outDir }, logger: { info: (m: string) => gunluk.push(m) } });
  const yaz = (dir: string | undefined, sayfa: unknown = { type: 'asset', source: html }) => (p.writeBundle as (o: { dir?: string }, b: Record<string, unknown>) => void)({ dir }, sayfa ? { 'index.html': sayfa } : {});
  return { p, yaz, gunluk };
}

describe('kasa derlemesi sitesiz kimliği ayrı klasöre yazar (vite.config.ts sitesizKimligi)', () => {
  const dosyalar = (dir: string, base = dir): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? dosyalar(join(dir, e.name), base) : [join(dir, e.name).slice(base.length + 1)]));

  it('kasa derlemesinde: açılış sayfası, manifest ve AsilPOS simgeleri; kasanın kendi dosyalarına dokunulmaz', () => {
    const out = gecici();
    writeFileSync(join(out, 'index.html'), html);
    const { p, yaz, gunluk } = eklenti({}, 'production');
    expect(p.apply).toBe('build');
    yaz(out);
    const k = join(out, SITESIZ_KIMLIK_KLASORU);
    expect(dosyalar(k).sort()).toEqual([...KIMLIK_DOSYALARI, 'index.html'].sort());
    expect(readFileSync(join(k, 'index.html'), 'utf8')).toBe(sitesizAcilisi(html));
    expect(readFileSync(join(k, 'manifest.webmanifest'), 'utf8')).toBe(sitesizManifesti(read('public/manifest.webmanifest')));
    for (const f of KIMLIK_DOSYALARI.filter((f) => f !== 'manifest.webmanifest')) expect(readFileSync(join(k, f)).equals(bytes(`${UZAKTAN_KIMLIK_KLASORU}/${f}`)), f).toBe(true);
    // Kasanın sayfası yerinde, aynı
    expect(readFileSync(join(out, 'index.html'), 'utf8')).toBe(html);
    expect(readdirSync(out).sort()).toEqual([SITESIZ_KIMLIK_KLASORU, 'index.html']);
    expect(gunluk).toEqual([`Sitesiz kasanın kimliği: açılış sayfası, simge ve manifest (${SITESIZ_KIMLIK_KLASORU}/, ${KIMLIK_DOSYALARI.length + 1} dosya)`]);
    // Kimlik dosyalarının listesi Uzaktan'ınkiyle tek
    expect(UZAKTAN_KIMLIK_DOSYALARI).toBe(KIMLIK_DOSYALARI);
  });

  it('Uzaktan derlemesinde ve tarayıcı demosunda hiçbir şey yazılmaz', () => {
    for (const [env, mode] of [
      [{ VITE_ASILPOS_UZAKTAN: '1' }, 'production'],
      [{ [`VITE_${ESKI_ENV_ONEKI}UZAKTAN`]: '1' }, 'production'],
      [{}, 'demo'],
      [{ VITE_ASILPOS_UZAKTAN: '1' }, 'demo'],
    ] as const) {
      const out = gecici();
      const e = eklenti(env, mode);
      e.yaz(out);
      expect(readdirSync(out), mode).toEqual([]);
      expect(e.gunluk).toEqual([]);
    }
  });

  it('derlemede sayfa yoksa durur; çıktı klasörü bildirilmezse yapılandırmadaki', () => {
    expect(() => eklenti({}, 'production').yaz(gecici(), null)).toThrow(/index\.html yok/);
    const bos = gecici();
    eklenti({}, 'production', bos).yaz(undefined);
    expect(readdirSync(bos)).toEqual([SITESIZ_KIMLIK_KLASORU]);
    expect(read('vite.config.ts')).toContain('sitesizKimligi(), acilisBicemi(), uzaktanKimligi()],');
  });
});

describe('kasa sunucusu sayfayı ve kimlik dosyalarını şubenin site bağına göre verir (server/app.ts)', () => {
  const INDEX = '<!doctype html><html lang="tr" translate="no"><head><script type="module" crossorigin src="/assets/index-Ab12Cd34.js"></script></head><body><div id="root"></div></body></html>';
  const ASIL = INDEX.replace('translate="no">', `translate="no" data-kimlik="${SITESIZ_KIMLIK_ISARETI}">`);
  /** Sayfa yolları, kimlik dosyaları, ortak dosyalar, kimlik klasörünün kendisi */
  const YOLLAR = ['/', '/index.html', '/masalar', '/musteri-ekrani?ekran=kasa', ...KIMLIK_DOSYALARI.map((f) => `/${f}`), '/favicon.ico?v=2', '/sw.js', '/assets/index-Ab12Cd34.js', '/assets/yok-00000000.js', `/${SITESIZ_KIMLIK_KLASORU}`, `/${SITESIZ_KIMLIK_KLASORU}/`, `/${SITESIZ_KIMLIK_KLASORU}/index.html`, `/${SITESIZ_KIMLIK_KLASORU}/favicon.ico`, `/${SITESIZ_KIMLIK_KLASORU}/icons/icon-192.png`, '/icons/', '/icons/yok.png'];
  let h: Harness;
  let envMod: Mod;
  let eskiWebDist: string;
  let eskiSite: string;
  let kasaWeb: string;
  let kimlikliWeb: string;

  beforeAll(async () => {
    delete process.env.LAFFOGATO_URL;
    h = await startApp();
    // Bugünkü derleme (klasörsüz) ve kimlik klasörlü derleme: kasanın dosyaları ikisinde aynı
    kasaWeb = gecici();
    mkdirSync(join(kasaWeb, 'assets'));
    writeFileSync(join(kasaWeb, 'index.html'), INDEX);
    writeFileSync(join(kasaWeb, 'assets', 'index-Ab12Cd34.js'), 'console.log(1)');
    writeFileSync(join(kasaWeb, 'sw.js'), '// sw');
    for (const f of KIMLIK_DOSYALARI) {
      mkdirSync(dirname(join(kasaWeb, f)), { recursive: true });
      writeFileSync(join(kasaWeb, f), `kasa ${f}`);
    }
    kimlikliWeb = gecici();
    cpSync(kasaWeb, kimlikliWeb, { recursive: true });
    const k = join(kimlikliWeb, SITESIZ_KIMLIK_KLASORU);
    for (const f of KIMLIK_DOSYALARI) {
      mkdirSync(dirname(join(k, f)), { recursive: true });
      writeFileSync(join(k, f), `asilpos ${f}`);
    }
    writeFileSync(join(k, 'index.html'), ASIL);
    envMod = (await import('../server/env')) as Mod;
    eskiWebDist = envMod.env.webDist;
    eskiSite = envMod.env.laffogatoUrl;
  });
  afterAll(async () => {
    envMod.env.webDist = eskiWebDist;
    envMod.env.laffogatoUrl = eskiSite;
    const { setSyncState } = await import('../server/lib/settings');
    setSyncState('panel.profil', {});
    h.cleanup();
  });

  /** Derleme klasörüyle kurulan sunucu (sayfa ve kimlik klasörü açılışta okunur) */
  const sunucu = async (web: string) => {
    envMod.env.webDist = web;
    const { createApp } = await import('../server/app');
    return createApp();
  };
  const yanitlar = async (app: Mod, site: string) => {
    envMod.env.laffogatoUrl = site;
    const out: Record<string, { status: number; basliklar: [string, string][]; govde: string }> = {};
    for (const p of YOLLAR) {
      for (const method of ['GET', 'HEAD']) {
        const r: Response = await app.request(p, { method });
        out[`${method} ${p}`] = { status: r.status, basliklar: [...r.headers.entries()].filter(([k]) => k !== 'date' && k !== 'last-modified').sort(), govde: await r.text() };
      }
    }
    return out;
  };

  it('siteye bağlı kasada (Tuzla, Marina) her yanıt bugünkü derlemeninkiyle aynı: durum, başlıklar, gövde', async () => {
    const bugun = await yanitlar(await sunucu(kasaWeb), 'https://laffogato.net');
    const yeni = await yanitlar(await sunucu(kimlikliWeb), 'https://laffogato.net');
    expect(yeni).toEqual(bugun);
    expect(bugun['GET /'].govde).toBe(INDEX);
    expect(bugun['GET /favicon.ico'].govde).toBe('kasa favicon.ico');
    // Kimlik klasörü adresle açılmaz: bugünkü gibi arayüz sayfası
    expect(yeni[`GET /${SITESIZ_KIMLIK_KLASORU}/favicon.ico`].govde).toBe(INDEX);
  });

  it('sitesiz kasada sayfa ve kimlik dosyaları AsilPOS, aynı adreslerden ve aynı başlıklarla; ortak dosyalar aynı', async () => {
    const siteli = await yanitlar(await sunucu(kimlikliWeb), 'https://laffogato.net');
    const app = await sunucu(kimlikliWeb);
    const sitesiz = await yanitlar(app, '');
    // Arayüz yolları ve olmayan dosya (bugün de sayfaya düşer)
    for (const p of ['/', '/index.html', '/masalar', '/musteri-ekrani?ekran=kasa', '/icons/yok.png']) {
      expect(sitesiz[`GET ${p}`].govde, p).toBe(ASIL);
      expect(sitesiz[`GET ${p}`].status, p).toBe(200);
      // Önbellek kuralı yolun bugünkü kuralı (sayfa no-store; uzantılı yol no-cache)
      const onbellek = (b: [string, string][]) => b.find(([k]) => k === 'cache-control');
      expect(onbellek(sitesiz[`GET ${p}`].basliklar), p).toEqual(onbellek(siteli[`GET ${p}`].basliklar));
      expect(onbellek(sitesiz[`GET ${p}`].basliklar), p).toEqual(['cache-control', p === '/icons/yok.png' ? 'no-cache' : 'no-store']);
    }
    for (const f of KIMLIK_DOSYALARI) {
      for (const p of [`/${f}`]) {
        expect(sitesiz[`GET ${p}`].govde, p).toBe(`asilpos ${f}`);
        // Tür ve önbellek kuralı kasanın dosyasınınkiyle aynı; uzunluk dosyanın
        const bas = (b: [string, string][]) => b.filter(([k]) => k !== 'content-length');
        expect(bas(sitesiz[`GET ${p}`].basliklar), p).toEqual(bas(siteli[`GET ${p}`].basliklar));
        expect(sitesiz[`HEAD ${p}`].status, p).toBe(200);
      }
    }
    expect(sitesiz['GET /favicon.ico?v=2'].govde).toBe('asilpos favicon.ico');
    for (const p of ['/sw.js', '/assets/index-Ab12Cd34.js', '/assets/yok-00000000.js']) expect(sitesiz[`GET ${p}`], p).toEqual(siteli[`GET ${p}`]);
    // Klasörün kendisi adresle açılmaz: arayüz sayfası (sitesizde AsilPOS'unki)
    for (const p of [`/${SITESIZ_KIMLIK_KLASORU}/favicon.ico`, `/${SITESIZ_KIMLIK_KLASORU}/index.html`, `/${SITESIZ_KIMLIK_KLASORU}`]) expect(sitesiz[`GET ${p}`].govde, p).toBe(ASIL);
    // Gönderim (POST) sayfaya ve dosyaya dönmez: bugünkü gibi
    envMod.env.laffogatoUrl = '';
    expect((await app.request('/favicon.ico', { method: 'POST' })).status).toBe(404);
  });

  it('adres yazılı olsa da site kapısı kapalı şube (Kenya mağazası) sitesizdir; profil kalkınca bağlı', async () => {
    const app = await sunucu(kimlikliWeb);
    envMod.env.laffogatoUrl = 'https://laffogato.net';
    const { profilHaber } = await import('../server/sync/panel-profil');
    const KE = { v: 1, ulke: 'KE', isTuru: 'perakende', sektor: 'ev_yasam', paraBirimi: 'KES', yerel: 'en-KE', kesir: 0, dil: 'en', vergi: { varsayilan: 'B', kodlar: [{ kod: 'B', oran: 16 }, { kod: 'C', oran: 0 }, { kod: 'A', oran: 0, muaf: true }] }, ozellikler: ['barkod'] };
    expect(['uygulandi', 'ayni']).toContain(profilHaber(KE));
    expect(await (await app.request('/')).text()).toBe(ASIL);
    expect(await (await app.request('/manifest.webmanifest')).text()).toBe('asilpos manifest.webmanifest');
    const { setSyncState } = await import('../server/lib/settings');
    setSyncState('panel.profil', {});
    expect(await (await app.request('/')).text()).toBe(INDEX);
    expect(await (await app.request('/manifest.webmanifest')).text()).toBe('kasa manifest.webmanifest');
  });

  it('kimlik klasörü olmayan derlemede (eski derleme) sitesiz kasa da bugünkü gibi açılır', async () => {
    const bugun = await yanitlar(await sunucu(kasaWeb), 'https://laffogato.net');
    const sitesiz = await yanitlar(await sunucu(kasaWeb), '');
    expect(sitesiz).toEqual(bugun);
  });
});

describe("React'teki açılış ekranı sayfanın kimliğini izler (src/components/Acilis.tsx)", () => {
  it("sitesiz kasanın sayfasında AsilPOS karosu (sayfanınkiyle aynı katmanlar); işaretsiz sayfada L'Af", async () => {
    const { createElement } = await import('react');
    const { renderToStaticMarkup } = await import('react-dom/server');
    const ciz = async (kimlik?: string) => {
      vi.resetModules();
      vi.unstubAllGlobals();
      for (const k of ['VITE_ASILPOS_UZAKTAN', `VITE_${ESKI_ENV_ONEKI}UZAKTAN`]) vi.stubEnv(k, undefined as unknown as string);
      if (kimlik !== undefined) vi.stubGlobal('document', { documentElement: { dataset: kimlik ? { kimlik } : {} }, getElementById: () => null });
      const { AcilisEkrani } = await load('src/components/Acilis.tsx');
      return katmanlar(renderToStaticMarkup(createElement(AcilisEkrani, {}))).map((s) => s.replace(/><\/(circle|path)>/g, ' />'));
    };
    expect(await ciz(SITESIZ_KIMLIK_ISARETI)).toEqual(katmanlar(sitesizAcilisi(html)));
    expect(await ciz('')).toEqual(katmanlar(html));
    expect(await ciz('baska')).toEqual(katmanlar(html));
    expect(await ciz()).toEqual(katmanlar(html));
  });
});

describe('kasanın kendi ekranlarında marka site bağını izler (M-K3)', () => {
  const markup = async () => (await import('react-dom/server')).renderToStaticMarkup;
  const KE = { v: 1, ulke: 'KE', isTuru: 'perakende', paraBirimi: 'KES', yerel: 'en-KE', kesir: 0, dil: 'en', ozellikler: ['barkod'] };
  const karoCiz = async (laffogatoUrl: string, profil?: unknown) => {
    vi.resetModules();
    const { createElement } = await import('react');
    const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query');
    const { MarkaKarosu } = await load('src/components/MarkaKarosu.tsx');
    const qc = new QueryClient();
    qc.setQueryData(['bootstrap'], { integrations: { laffogatoUrl }, ...(profil ? { profil } : {}) });
    return (await markup())(createElement(QueryClientProvider, { client: qc }, createElement(MarkaKarosu, { size: 'md' })));
  };

  it("karo (ray, telefon şeridi, yönetim, Yardım): siteye bağlı kasada L'Af karosunun aynısı, sitesiz kasada AsilPOS", async () => {
    const { createElement } = await import('react');
    const { LafTile, LETTERS } = await load('src/components/LafMark.tsx');
    const { AsilPosKaro } = await load('src/components/AsilPosLogo.tsx');
    expect(await karoCiz('https://laffogato.net')).toBe((await markup())(createElement(LafTile, { size: 'md' })));
    for (const p of [undefined, KE]) {
      const k = await karoCiz('', p);
      expect(k).toBe((await markup())(createElement(AsilPosKaro, { size: 'md' })));
      expect(k).not.toContain(LETTERS);
    }
  });

  it('bu ekranlar karoyu doğrudan çizmez; giriş ve müşteri ekranı sayfanın kimliğine bakar, işletme adı gelene dek başkasının adı yok', async () => {
    for (const f of ['src/components/AppShell.tsx', 'src/components/admin/AdminShell.tsx', 'src/pages/HelpPage.tsx']) {
      expect(read(f), f).not.toMatch(/<LafTile|<LafMark/);
      expect(read(f), f).toContain('<MarkaKarosu size=');
    }
    expect(read('src/pages/LoginPage.tsx')).toMatch(/sitesizSayfa\(\) \? <AsilPosKaro [^>]*\/> : <LafTile /);
    const ad = async (kimlik?: string) => {
      vi.resetModules();
      vi.unstubAllGlobals();
      if (kimlik !== undefined) vi.stubGlobal('document', { documentElement: { dataset: kimlik ? { kimlik } : {} } });
      return ((await load('src/lib/kimlik.ts')).varsayilanIsletmeAdi as () => string)();
    };
    expect(await ad(SITESIZ_KIMLIK_ISARETI)).toBe('');
    expect(await ad('')).toBe("L'Affogato");
    expect(await ad()).toBe("L'Affogato");
    for (const f of ['src/pages/LoginPage.tsx', 'src/lib/publicInfo.ts']) expect(read(f), f).not.toContain(`?? "L'Affogato"`);
  });
});

