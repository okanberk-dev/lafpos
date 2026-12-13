import { readFileSync } from 'node:fs';
import { createContext, runInContext } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';

/**
 * Derleme dosyalarının önbelleği (13 Aralık 2026, AsilPOS Uzaktan'ın hız ölçümü): Vercel adı içerik özeti taşıyan
 * /assets/ dosyalarını da `max-age=0, must-revalidate` ile verir; telefon her açılışta her dosya için siteye sorar (304).
 * Sitenin başlığına bir yıllık `immutable` yazılamaz: kural 404'e de uyar, dağıtım sırasında bulunamayan özet bir yıl
 * "yok" diye saklanırdı. Servis çalışanı (public/sw.js) yalnız bu dosyaları önbellekten verir ve yalnız sağlam yanıtı
 * (200, aynı köken, yönlendirmesiz, sayfa değil) saklar; sayfa, /api/, /guncelleme/, /demo/ ve adı özetsiz dosyalar
 * hiç işlenmez: index.html her açılışta siteden gelir, yeni derlemenin yeni adlı dosyaları istenir, eski kod açılmaz.
 * Betik paketlenmeden tarayıcıda çalışır; burada sahte `self`, `caches` ve `fetch` ile aynen yüklenir.
 */
const ORIGIN = 'https://uzaktan.ornek.test';
const KOD = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');

type Yanit = { ok: boolean; status: number; type: string; redirected: boolean; headers: Headers; govde: string; clone: () => Yanit };
const yanit = (status = 200, o: Partial<Pick<Yanit, 'type' | 'redirected'>> & { tur?: string; govde?: string } = {}): Yanit => {
  const y: Yanit = {
    ok: status >= 200 && status < 300,
    status,
    type: o.type ?? 'basic',
    redirected: o.redirected ?? false,
    headers: new Headers({ 'content-type': o.tur ?? 'text/javascript' }),
    govde: o.govde ?? 'kod',
    clone: () => ({ ...y }),
  };
  return y;
};

/** Bellekteki CacheStorage: girişler eklenme sırasıyla (tarayıcıdaki gibi, aynı adresin yeniden yazımı sona geçer) */
function sahteOnbellek() {
  const depo = new Map<string, { url: string; res: Yanit }[]>();
  const anahtar = (r: string | Request) => (typeof r === 'string' ? new URL(r, ORIGIN).href : r.url);
  const ac = (ad: string) => {
    if (!depo.has(ad)) depo.set(ad, []);
    const g = depo.get(ad)!;
    return {
      match: async (r: string | Request) => g.find((e) => e.url === anahtar(r))?.res,
      put: async (r: string | Request, res: Yanit) => {
        const u = anahtar(r);
        const i = g.findIndex((e) => e.url === u);
        if (i >= 0) g.splice(i, 1);
        g.push({ url: u, res });
      },
      keys: async () => g.map((e) => new Request(e.url)),
      delete: async (r: string | Request) => {
        const i = g.findIndex((e) => e.url === anahtar(r));
        if (i >= 0) g.splice(i, 1);
        return i >= 0;
      },
    };
  };
  const caches = {
    open: vi.fn(async (ad: string) => ac(ad)),
    keys: async () => [...depo.keys()],
    delete: async (ad: string) => depo.delete(ad),
  };
  return { caches, depo };
}

function yukle(o: { fetch?: (r: Request) => Promise<Yanit>; caches?: unknown; addRoutes?: (r: unknown) => Promise<void> } = {}) {
  const dinleyiciler: Record<string, ((e: any) => void)[]> = {};
  const { caches, depo } = sahteOnbellek();
  const fetch = vi.fn(o.fetch ?? (async () => yanit(200)));
  const self = {
    location: { origin: ORIGIN, href: `${ORIGIN}/sw.js` },
    addEventListener: (t: string, f: (e: any) => void) => (dinleyiciler[t] ??= []).push(f),
    skipWaiting: vi.fn(),
    clients: { claim: vi.fn(async () => undefined) },
    registration: { showNotification: vi.fn() },
  };
  const baglam = createContext({ self, caches: 'caches' in o ? o.caches : caches, fetch, URL, Request, Headers, Promise, console });
  runInContext(KOD, baglam);
  // Betiğin üst düzey sabitleri (const) aynı bağlamdaki sonraki betikten okunur
  const ctx = new Proxy({} as Record<string, unknown>, { get: (_, k) => runInContext(String(k), baglam) });
  const olay = (t: string, e: any) => {
    for (const f of dinleyiciler[t] ?? []) f(e);
    return e;
  };
  /** Getirme olayı: yanıtı servis çalışanı verdiyse { yanit }, vermediyse null (tarayıcı her zamanki gibi ağa gider) */
  const getir = async (url: string, init: RequestInit = {}) => {
    const request = new Request(new URL(url, ORIGIN).href, init);
    let verilen = null as Promise<Yanit> | null;
    const bekle: Promise<unknown>[] = [];
    olay('fetch', { request, respondWith: (p: Promise<Yanit>) => (verilen = p), waitUntil: (p: Promise<unknown>) => bekle.push(p) });
    if (!verilen) return null;
    const y = await verilen;
    await Promise.all(bekle);
    return { yanit: y };
  };
  const bekleyen = async (t: string, e: Record<string, unknown> = {}) => {
    const bekle: Promise<unknown>[] = [];
    olay(t, { ...e, waitUntil: (p: Promise<unknown>) => bekle.push(p) });
    await Promise.all(bekle);
  };
  return { ctx, fetch, depo, caches, getir, bekleyen, dinleyiciler };
}

const VARLIK = '/assets/index-DYQ48-fJ.js';
const ad = (ctx: Record<string, unknown>) => ctx.VARLIK_ONBELLEGI as string;

describe('servis çalışanı: derleme dosyaları önbellekten', () => {
  it('adı özet taşıyan aynı köken dosyası önce önbellekten: ilk istek siteden gelir ve saklanır, sonrakiler siteye sorulmaz', async () => {
    const sw = yukle();
    const ilk = await sw.getir(VARLIK);
    expect(ilk?.yanit.status).toBe(200);
    expect(sw.fetch).toHaveBeenCalledTimes(1);
    for (let i = 0; i < 3; i++) expect((await sw.getir(VARLIK))?.yanit.govde).toBe('kod');
    expect(sw.fetch).toHaveBeenCalledTimes(1);
    // Biçem, yazı tipi, simge ve tireli özetler de (Vite'ın özeti tire ve alt çizgi taşıyabilir)
    for (const u of ['/assets/index-BHEOq6FM.css', '/assets/inter-latin-AbCd_123.woff2', '/assets/AuditAdmin-B7WCks-n.js', '/assets/logo-AbCdEf12.svg']) {
      await sw.getir(u);
      await sw.getir(u);
    }
    expect(sw.fetch).toHaveBeenCalledTimes(5);
    expect(sw.depo.get(ad(sw.ctx))?.length).toBe(5);
  });

  it('yalnız sağlam yanıt saklanır: 404, 500, opak, başka köken, yönlendirilmiş ve sayfa (HTML) yanıtı hiç saklanmaz', async () => {
    const kotu: Yanit[] = [
      yanit(404),
      yanit(500),
      yanit(206),
      yanit(0, { type: 'opaque' }),
      yanit(200, { type: 'opaque' }),
      yanit(200, { type: 'cors' }),
      yanit(200, { type: 'opaqueredirect' }),
      yanit(200, { redirected: true }),
      yanit(200, { tur: 'text/html; charset=utf-8', govde: '<!doctype html>' }),
    ];
    for (const k of kotu) {
      const sw = yukle({ fetch: async () => k });
      // Yanıt sayfaya olduğu gibi gider (tarayıcı bugünkü gibi hatayı görür), ama saklanmaz: ikinci istek yine siteye
      expect((await sw.getir(VARLIK))?.yanit).toBe(k);
      expect((await sw.getir(VARLIK))?.yanit).toBe(k);
      expect(sw.fetch, `${k.status} ${k.type}`).toHaveBeenCalledTimes(2);
      expect(sw.depo.get(ad(sw.ctx)) ?? []).toEqual([]);
    }
  });

  it('ağ hatası sayfaya aynen döner ve hiçbir şey saklanmaz', async () => {
    const sw = yukle({ fetch: async () => Promise.reject(new TypeError('Failed to fetch')) });
    const request = new Request(`${ORIGIN}${VARLIK}`);
    let verilen = null as Promise<unknown> | null;
    for (const f of sw.dinleyiciler.fetch) f({ request, respondWith: (p: Promise<unknown>) => (verilen = p), waitUntil: () => undefined });
    await expect(verilen).rejects.toThrow('Failed to fetch');
    expect(sw.depo.get(ad(sw.ctx)) ?? []).toEqual([]);
  });

  it('önbellek açılamazsa (depolama kapalı, gizli pencere) istek siteye gider', async () => {
    const sw = yukle({ caches: { open: async () => Promise.reject(new Error('SecurityError')), keys: async () => [], delete: async () => false } });
    expect((await sw.getir(VARLIK))?.yanit.status).toBe(200);
    expect(sw.fetch).toHaveBeenCalledTimes(1);
    const yok = yukle({ caches: undefined });
    expect((await yok.getir(VARLIK))?.yanit.status).toBe(200);
    expect(yok.fetch).toHaveBeenCalledTimes(1);
  });

  it('sayfa, /api/, /guncelleme/, /demo/, adı özetsiz dosya, başka köken ve GET dışı istek hiç işlenmez (bugünkü gibi ağa)', async () => {
    const sw = yukle();
    const dokunulmaz: [string, RequestInit?][] = [
      ['/'],
      ['/index.html'],
      ['/patron'],
      ['/patron?sube=tumu'],
      ['/api/uzaktan/tumu'],
      ['/api/uzaktan/kurulum'],
      ['/guncelleme/surum.json'],
      ['/guncelleme/asilpos-app-1795100000.zip'],
      ['/demo/'],
      ['/demo/assets/index-DYQ48-fJ.js'],
      ['/sw.js'],
      ['/manifest.webmanifest'],
      ['/icons/icon-192.png'],
      ['/favicon.ico'],
      ['/assets/'],
      ['/assets/logo.png'],
      ['/assets/alt/index-DYQ48-fJ.js'],
      [`${VARLIK}?v=2`],
      [`https://laffogato.net${VARLIK}`],
      [`http://uzaktan.ornek.test${VARLIK}`],
      [VARLIK, { method: 'POST', body: 'x' }],
      [VARLIK, { headers: { range: 'bytes=0-10' } }],
    ];
    for (const [u, init] of dokunulmaz) expect(await sw.getir(u, init), u).toBeNull();
    expect(sw.fetch).not.toHaveBeenCalled();
    expect(sw.caches.open).not.toHaveBeenCalled();
  });

  it('önbelleğin adı sürümlü; açılışta eski sürümün önbelleği silinir, başka önbelleğe dokunulmaz', async () => {
    const sw = yukle();
    expect(ad(sw.ctx)).toMatch(/^asilpos-varlik-v\d+$/);
    for (const a of ['asilpos-varlik-v0', 'asilpos-varlik-eski', 'baska-bir-onbellek', ad(sw.ctx)]) await sw.caches.open(a);
    await sw.bekleyen('activate');
    expect([...sw.depo.keys()].sort()).toEqual([ad(sw.ctx), 'baska-bir-onbellek'].sort());
  });

  it('sınırlı: güncellemeler biriktikçe en eski girişler düşer, en yeniler kalır', async () => {
    const sw = yukle();
    const sinir = sw.ctx.VARLIK_SINIRI as number;
    expect(sinir).toBeGreaterThanOrEqual(150);
    expect(sinir).toBeLessThanOrEqual(400);
    const adres = (i: number) => `/assets/parca${i}-${String(i).padStart(8, '0')}.js`;
    for (let i = 0; i < sinir + 25; i++) await sw.getir(adres(i));
    const kalan = sw.depo.get(ad(sw.ctx))!.map((e) => new URL(e.url).pathname);
    expect(kalan.length).toBe(sinir);
    expect(kalan).not.toContain(adres(0));
    expect(kalan).not.toContain(adres(24));
    expect(kalan).toContain(adres(25));
    expect(kalan.at(-1)).toBe(adres(sinir + 24));
  });

  it('sayfanın yüklediği derleme dosyaları kurulumdan sonra önbelleğe alınır (ikinci açılış da siteye sormaz); başkası alınmaz', async () => {
    const sw = yukle();
    await sw.getir('/assets/zaten-AbCdEf12.js');
    sw.fetch.mockClear();
    const adresler = [
      `${ORIGIN}${VARLIK}`,
      `${ORIGIN}/assets/index-BHEOq6FM.css`,
      `${ORIGIN}/assets/zaten-AbCdEf12.js`,
      `${ORIGIN}/api/uzaktan/tumu`,
      `${ORIGIN}/`,
      `https://laffogato.net${VARLIK}`,
      'bozuk adres ::',
      42,
    ];
    await sw.bekleyen('message', { data: { tur: 'varliklar', adresler } });
    expect(sw.fetch.mock.calls.map(([r]) => new URL((r as Request).url).pathname).sort()).toEqual([VARLIK, '/assets/index-BHEOq6FM.css'].sort());
    sw.fetch.mockClear();
    await sw.getir(VARLIK);
    expect(sw.fetch).not.toHaveBeenCalled();
    // Bozuk ileti sessizce yok sayılır
    for (const data of [null, 'x', { tur: 'baska' }, { tur: 'varliklar', adresler: 'x' }]) await sw.bekleyen('message', { data });
  });

  it('Chrome: varlık dışındaki istekler servis çalışanını hiç uyandırmadan ağa gider (yönlendirme kuralı); kural yoksa ya da reddedilirse yine çalışır', async () => {
    const yonlendir = vi.fn(async () => undefined);
    const sw = yukle();
    await sw.bekleyen('install', { addRoutes: yonlendir });
    expect(yonlendir).toHaveBeenCalledWith([{ condition: { not: { urlPattern: { pathname: '/assets/*' } } }, source: 'network' }]);
    await sw.bekleyen('install', { addRoutes: async () => Promise.reject(new TypeError('desteklenmiyor')) });
    await sw.bekleyen('install', {
      addRoutes: () => {
        throw new TypeError('desteklenmiyor');
      },
    });
    await sw.bekleyen('install');
  });

  it('bildirim işi aynen sürer', async () => {
    const sw = yukle();
    expect(sw.dinleyiciler.push).toHaveLength(1);
    expect(sw.dinleyiciler.notificationclick).toHaveLength(1);
  });
});

describe('servis çalışanının kaydı: yalnız AsilPOS Uzaktan', () => {
  it('yalnız Uzaktan derlemesinde, güvenli adreste ve destekleyen tarayıcıda, sayfa yüklendikten sonra; kasa ve demo kaydetmez (kasa dosyaları zaten bir yıllık önbellekte)', () => {
    const main = readFileSync(new URL('../src/main.tsx', import.meta.url), 'utf8');
    expect(main.match(/servisCalisaniniKaydet\(\)/g)).toHaveLength(1);
    expect(main).toMatch(/\nif \(REMOTE\) servisCalisaniniKaydet\(\);\n/);
    const kod = readFileSync(new URL('../src/lib/servis-calisani.ts', import.meta.url), 'utf8');
    expect(kod).toMatch(/!window\.isSecureContext \|\| !\('serviceWorker' in navigator\)\) return;/);
    expect(kod).toMatch(/addEventListener\('load', kaydet, \{ once: true \}\)/);
    expect(kod).toContain(".register('/sw.js', { scope: '/' })");
  });

  it('kayıt bildirim izni istemez: kayıt kodunda izin sorusu ve abonelik yok', () => {
    const kod = readFileSync(new URL('../src/lib/servis-calisani.ts', import.meta.url), 'utf8');
    expect(kod.replace(/^\s*(\/\/|\/\*\*|\*).*$/gm, '')).not.toMatch(/requestPermission|pushManager|Notification/);
  });
});
