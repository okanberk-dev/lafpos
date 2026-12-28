import { sign, SIGNATURE_HEADER, TIMESTAMP_HEADER } from '../server/lib/signature';

/**
 * Sahte Asil yönetim paneli: kasanın menü ucu (`GET /api/panel/pos/menu`) ve bağlantı sorusunun `menu` alanı
 * (`GET /api/panel/pos/baglanti`). Panelin koduyla aynı sıra ve gövdeler (lafmaliyet `src/server/asilpos/menu.ts` ›
 * `servePosMenu`, `src/lib/menu/pos-menu.ts`): anahtar yok 503, imza 401, bilinmeyen sorgu ya da bozuk `after` 400,
 * yanlış şube 409, şube başına dakikada 12'den çok istek 429 + `Retry-After`, sonra `ETag` / 304 / 200. Testler
 * `vi.stubGlobal('fetch', panel.fetch)` ile kullanır; panelin adresine gitmeyen istek gerçek `fetch`'e devredilir (sahte
 * site yerel bir sunucudur). Her istek `istekler`'e düşer: menü ucuna giden istek sayısı buradan sayılır.
 */

export const PANEL_ADRESI = 'https://ladmin.laffogato.net';
const SORGU = ['sube', 'after', 'uygulanan', 'kip'];
const ISARET = /^\d{1,10}\.\d{1,12}$/;
const KIPLER = ['site', 'karma', 'panel'];

export interface SahteKalem {
  id: string;
  rev: number;
  name: string;
  category: string;
  kdv: number;
  priceMinor: number;
  priceMinorL: number;
  onMenu: boolean;
  sort: number;
  image: null;
  siteMenuId: string | null;
  service?: true;
  updatedAt: string;
}

export const kalem = (id: string, name: string, priceMinor: number, extra: Partial<SahteKalem> = {}): SahteKalem => ({
  id,
  rev: 1,
  name,
  category: 'pc-14',
  kdv: 10,
  priceMinor,
  priceMinorL: 0,
  onMenu: true,
  sort: 0,
  image: null,
  siteMenuId: null,
  updatedAt: '2026-11-30T08:00:00.000Z',
  ...extra,
});

export interface MenuIstegi {
  path: string;
  /** Sıralanmamış sorgu, gönderildiği gibi */
  sorgu: Record<string, string>;
  ifNoneMatch: string | null;
  status: number;
}

export interface SahteMenuPaneli {
  /** Şubenin kasa anahtarı; null: panelde anahtar yok (503) */
  anahtar: string | null;
  /** Anahtarın şubesi */
  sube: string;
  /** Şubenin kipi; tanınmayan değer de verilebilir (ileri sürüm denemesi) */
  kaynak: string;
  /** Yazım sayacı ve fiyat anı: işaret `"<n>.<p>"` */
  n: number;
  p: number;
  categories: unknown[];
  /** Kalemler (bozuk kalem denemesi için serbest biçim) */
  items: unknown[];
  nextPriceAt: string | null;
  /** Yanıtın `sube` alanı; null: anahtarın şubesi */
  yanitSubesi: string | null;
  /** Yanıtın `version` alanı */
  version: unknown;
  /** Yanıtın `imageBase`'i (panel 0.61.0: sitenin kökü); null: eski panel, görsel duyurulmaz */
  imageBase: unknown;
  /** Bağlantı yanıtında `menu` alanı var mı (false: eski panel) */
  menuAlani: boolean;
  /** Menü ucu var mı (false: eski panel, JSON'suz 404) */
  menuUcu: boolean;
  /** İmza, sorgu ve şube denetiminden sonra verilecek durum (500 gibi); null: olağan yanıt */
  zorla: { status: number; body?: unknown; headers?: Record<string, string> } | null;
  /** Menü ucu süresinde yanıt vermez (zaman aşımı); `devam`: yalnız listenin devam sayfalarında */
  sustu: boolean | 'devam';
  /** İnternet yok: panel adresine giden her istek ağ hatası */
  ag: boolean;
  /** Tek yanıtta en çok bu kadar kalem (panelde 2.000) */
  sayfa: number;
  /** Dakikada en çok bu kadar menü isteği (panelde 12) */
  hiz: number;
  istekler: MenuIstegi[];
  /**
   * Geçiş raporu ucu (`POST /api/panel/pos/menu/rapor`, panel P6) var mı: false iken 404 (P6'dan önceki panel), true iken
   * `raporDurumu` (200: `{ ok, engelleyen }`); gelen gövdeler `raporGovdeleri`'ne
   */
  raporUcu: boolean;
  raporDurumu: number;
  raporGovdeleri: Record<string, unknown>[];
  /** Kasanın sorguda bildirdiği son uyguladığı işaret ve kip (panel `pos_menu_kasa:<şube>`'ye yazar) */
  raporlar: { uygulanan: string | null; kip: string | null }[];
  isaret(): string;
  /** Menü ucuna giden istekler */
  menuIstekleri(): MenuIstegi[];
  /** İçeriği değiştirir ve sayacı artırır (panelin `touchBranchMenu`'su) */
  degistir(fn: (p: SahteMenuPaneli) => void): void;
  fetch: typeof fetch;
}

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers } });

export function sahteMenuPaneli(init: Partial<SahteMenuPaneli> = {}): SahteMenuPaneli {
  const gercek = globalThis.fetch;
  const vuruslar: number[] = [];
  const p: SahteMenuPaneli = {
    anahtar: 'm'.repeat(44),
    sube: 'marina',
    kaynak: 'site',
    n: 1,
    p: 0,
    categories: [{ key: 'pc-14', name: 'Etkinlik', sort: 40 }],
    items: [],
    nextPriceAt: null,
    yanitSubesi: null,
    version: 1,
    imageBase: null,
    menuAlani: true,
    menuUcu: true,
    zorla: null,
    sustu: false,
    ag: false,
    sayfa: 2000,
    hiz: 12,
    istekler: [],
    raporUcu: false,
    raporDurumu: 200,
    raporGovdeleri: [],
    raporlar: [],
    isaret: () => `${p.n}.${p.p}`,
    menuIstekleri: () => p.istekler.filter((i) => i.path === '/api/panel/pos/menu'),
    degistir: (fn) => {
      fn(p);
      p.n++;
    },
    fetch: (async () => new Response(null)) as typeof fetch,
    ...init,
  };

  const imzaTutuyor = (url: URL, headers: Record<string, string>) => {
    if (!p.anahtar) return false;
    const ts = Number(headers[TIMESTAMP_HEADER]);
    if (!Number.isFinite(ts) || Math.abs(Date.now() / 1000 - ts) > 300) return false;
    return headers[SIGNATURE_HEADER] === `v1=${sign(p.anahtar, { timestamp: ts, method: 'GET', url, body: '' })}`;
  };

  function menu(url: URL, headers: Record<string, string>): Response {
    if (!p.menuUcu) return new Response('<!doctype html><title>404</title>', { status: 404, headers: { 'content-type': 'text/html' } });
    if (!p.anahtar) return json(503, { error: 'not_configured' });
    if (!imzaTutuyor(url, headers)) return json(401, { error: 'unauthorized' });
    for (const key of url.searchParams.keys()) if (!SORGU.includes(key)) return json(400, { error: 'invalid', field: key.slice(0, 40) });
    const rawAfter = url.searchParams.get('after');
    if (rawAfter !== null && !/^[1-9]\d{0,9}$/.test(rawAfter)) return json(400, { error: 'invalid', field: 'after' });
    const sube = url.searchParams.get('sube');
    if (sube && sube !== p.sube) return json(409, { error: 'wrong_branch', sube, expected: p.sube });
    // Hız sınırı imzadan sonra sayılır: imzasız istek şubenin hakkını tüketmez
    const simdi = Date.now();
    while (vuruslar.length && simdi - vuruslar[0]! > 60_000) vuruslar.shift();
    if (vuruslar.length >= p.hiz) return json(429, { error: 'rate_limited' }, { 'Retry-After': '60' });
    vuruslar.push(simdi);
    if (p.sustu === true || (p.sustu === 'devam' && url.searchParams.has('after'))) throw new DOMException('The operation was aborted due to timeout', 'TimeoutError');
    if (p.zorla) return p.zorla.body === undefined ? new Response(null, { status: p.zorla.status, headers: p.zorla.headers }) : json(p.zorla.status, p.zorla.body, p.zorla.headers);
    const uygulanan = url.searchParams.get('uygulanan');
    const kip = url.searchParams.get('kip');
    const rapor = { uygulanan: uygulanan !== null && ISARET.test(uygulanan) ? uygulanan : null, kip: kip !== null && KIPLER.includes(kip) ? kip : null };
    if (rapor.uygulanan !== null || rapor.kip !== null) p.raporlar.push(rapor);
    const isaret = p.isaret();
    const etag = { ETag: `"${isaret}"` };
    const inm = (headers['if-none-match'] ?? '')
      .split(',')
      .map((t) => t.trim().replace(/^W\//, '').replace(/^"(.*)"$/, '$1'));
    if (inm.includes(isaret)) return new Response(null, { status: 304, headers: { 'cache-control': 'no-store', ...etag } });
    // `site` kipinde kalemler ve kategoriler gitmez
    // Panel kalemleri kimlik sırasıyla verir (`after` bir kimliktir); kimliği sayı olmayan (bozuk) kalem sonda. Mağaza
    // kaleminin kimliği `r<numara>` (KP-22): sıra ve `after` numarasıyla, `nextAfter` yalnız rakam (panel `posMenuAfter`)
    const no = (i: unknown) => {
      const id = (i as { id?: unknown } | null)?.id;
      return Number(typeof id === 'string' ? id.replace(/^r(?=[1-9]\d*$)/, '') : id);
    };
    const sira = (i: unknown) => {
      const n = no(i);
      return Number.isFinite(n) && n > 0 ? n : Number.MAX_SAFE_INTEGER;
    };
    const hepsi = p.kaynak === 'site' ? [] : [...p.items].sort((a, b) => sira(a) - sira(b));
    const after = rawAfter === null ? null : Number(rawAfter);
    const kalan = after === null ? hepsi : hepsi.filter((i) => no(i) > after);
    const liste = kalan.slice(0, p.sayfa);
    const complete = kalan.length <= p.sayfa;
    return json(
      200,
      {
        version: p.version,
        now: new Date().toISOString(),
        sube: p.yanitSubesi ?? p.sube,
        kaynak: p.kaynak,
        isaret,
        nextPriceAt: p.nextPriceAt,
        complete,
        ...(complete ? {} : { nextAfter: String((liste[liste.length - 1] as { id?: unknown } | undefined)?.id ?? '').replace(/^r(?=[1-9])/, '') }),
        imageBase: p.imageBase,
        categories: p.kaynak === 'site' ? [] : p.categories,
        items: liste,
      },
      etag,
    );
  }

  function baglanti(url: URL, headers: Record<string, string>): Response {
    if (!p.anahtar) return json(503, { error: 'not_configured' });
    if (!imzaTutuyor(url, headers)) return json(401, { error: 'unauthorized' });
    return json(200, { ok: true, surum: '', baglanti: {}, ...(p.menuAlani ? { menu: { isaret: p.isaret(), kaynak: p.kaynak } } : {}) });
  }

  function rapor(body: string): Response {
    const govde = JSON.parse(body || '{}') as Record<string, unknown>;
    p.raporGovdeleri.push(govde);
    return p.raporDurumu === 200 ? json(200, { ok: true, engelleyen: govde.engelleyen }) : json(p.raporDurumu, { error: 'server_error' });
  }

  p.fetch = (async (input: string | URL | Request, reqInit?: RequestInit) => {
    const url = new URL(String(input instanceof Request ? input.url : input));
    if (url.origin !== PANEL_ADRESI) return gercek(input as never, reqInit);
    const headers = Object.fromEntries(Object.entries((reqInit?.headers ?? {}) as Record<string, string>).map(([k, v]) => [k.toLowerCase(), String(v)]));
    const kayit: MenuIstegi = { path: url.pathname, sorgu: Object.fromEntries(url.searchParams.entries()), ifNoneMatch: headers['if-none-match'] ?? null, status: 0 };
    p.istekler.push(kayit);
    if (p.ag) throw new TypeError('fetch failed');
    const res =
      url.pathname === '/api/panel/pos/menu'
        ? menu(url, headers)
        : url.pathname === '/api/panel/pos/baglanti'
          ? baglanti(url, headers)
          : url.pathname === '/api/panel/pos/menu/rapor' && p.raporUcu
            ? rapor(String(reqInit?.body ?? ''))
            : json(404, { error: 'yok' });
    kayit.status = res.status;
    return res;
  }) as typeof fetch;
  return p;
}
