import { constants, createPublicKey, publicEncrypt, randomBytes } from 'node:crypto';
import { sign, SIGNATURE_HEADER, TIMESTAMP_HEADER } from '../server/lib/signature';

/**
 * Sahte ladmin (panel): kasa açılışının üç ucu (lafmaliyet docs/ASILPOS.md › Kasa açılışı; src/server/asilpos/acilis.ts
 * ile aynı durum kodları ve gövdeler) ve kurulum kodu. Testler `vi.stubGlobal('fetch', panel.fetch)` ile kullanır; her
 * istek `calls`'a düşer (gövde ve başlıklar), sayılabilir. Uçtan uca denetim (e2e/acilis.mjs) aynı paneli gerçek HTTP ile sunar.
 */

export const PANEL = 'https://ladmin.laffogato.net';
export const ASIL = { eposta: 'info@nextgenlab.com.tr', parola: 'Dogru-Parola-123!', ad: 'Okan' };

export interface PanelSubesi {
  id: string;
  ad: string;
  kasa: { durum: 'bos' | 'kurulu'; sonGun: string | null };
  buKasa: boolean;
  secilebilir: boolean;
  neden?: string;
}

export const sube = (id: string, ad: string, kurulu = false, extra: Partial<PanelSubesi> = {}): PanelSubesi => ({
  id,
  ad,
  kasa: { durum: kurulu ? 'kurulu' : 'bos', sonGun: kurulu ? '2026-11-27' : null },
  buKasa: false,
  secilebilir: !kurulu,
  ...(kurulu ? { neden: 'Kurulu: değiştirmek için ladmin' } : {}),
  ...extra,
});

export interface Call {
  path: string;
  body: Record<string, unknown> | null;
  headers: Record<string, string>;
  raw: string;
}

export interface SahtePanel {
  mod: 'yeni' | 'eski' | 'ag';
  /** Hesaplar: asıl yönetici ve başka bir yönetici; `kod` varsa iki adımlı açık */
  hesaplar: { eposta: string; parola: string; ad: string; asil: boolean; kod?: string; kurulmali?: boolean }[];
  subeler: PanelSubesi[];
  /** Girişin ya da bağlamanın verilen yanıtı (hata senaryoları) */
  girisYaniti?: { status: number; body: unknown };
  baglaYaniti?: { status: number; body: unknown };
  /** Bağlanınca kasaya gidecek ilk personel (düz PIN; kasanın açık anahtarıyla şifrelenip gider) */
  personel?: { rol: string; ad: string; pin: string }[];
  /** Şubenin kasa anahtarı (bağlanınca LAFMALIYET_SYNC_SECRET) */
  anahtar: string;
  /** Bağlanınca kasaya yazılan panel adresi (LAFMALIYET_URL); yoksa `PANEL`. e2e/acilis.mjs paneli kendi adresinden sunar */
  adres?: string;
  /** Geçerli belirteçler: kasanın kimliğine bağlı */
  belirtecler: Map<string, string>;
  /** Bugüne dek verilen bütün belirteçler (sızıntı denetimi) */
  verilen: string[];
  /** Kasaya giden şifreli PIN metinleri (sızıntı denetimi) */
  sifreli: string[];
  calls: Call[];
  teslimler: number;
  fetch: typeof fetch;
}

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const hata = (status: number, error: string, mesaj: string, extra: Record<string, unknown> = {}) => json(status, { ok: false, error, mesaj, ...extra });

export function pinSifrele(pin: string, acikAnahtar: string): string {
  const key = createPublicKey({ key: Buffer.from(acikAnahtar, 'base64'), format: 'der', type: 'spki' });
  return publicEncrypt({ key, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' }, Buffer.from(pin, 'utf8')).toString('base64');
}

export function sahteLadmin(init: Partial<SahtePanel> = {}): SahtePanel {
  const p: SahtePanel = {
    mod: 'yeni',
    hesaplar: [
      { ...ASIL, asil: true },
      { eposta: 'yonetici@laffogato.net', parola: 'Baska-Parola-456!', ad: 'Ayşe', asil: false },
    ],
    subeler: [sube('tuzla', 'Tuzla'), sube('marina', 'Marina', true)],
    anahtar: 'k'.repeat(44),
    belirtecler: new Map(),
    verilen: [],
    sifreli: [],
    calls: [],
    teslimler: 0,
    fetch: (async () => new Response(null)) as typeof fetch,
    ...init,
  };
  p.fetch = (async (input: string | URL | Request, reqInit?: RequestInit) => {
    const url = new URL(String(input instanceof Request ? input.url : input));
    const raw = typeof reqInit?.body === 'string' ? reqInit.body : '';
    let body: Record<string, unknown> | null = null;
    try {
      body = raw ? (JSON.parse(raw) as Record<string, unknown>) : null;
    } catch {
      body = null;
    }
    const headers = Object.fromEntries(Object.entries((reqInit?.headers ?? {}) as Record<string, string>).map(([k, v]) => [k.toLowerCase(), String(v)]));
    p.calls.push({ path: url.pathname, body, headers, raw });
    if (p.mod === 'ag') throw new TypeError('fetch failed');
    if (p.mod === 'eski') return new Response('<!doctype html><title>404</title>', { status: 404, headers: { 'content-type': 'text/html' } });

    if (url.pathname === '/api/asilpos/acilis/giris') {
      const eposta = typeof body?.eposta === 'string' ? body.eposta.toLowerCase() : '';
      const kasa = body?.kasa as { kimlik?: string } | undefined;
      if (!eposta || typeof body?.parola !== 'string' || !kasa?.kimlik) return hata(400, 'gecersiz', 'Geçerli bir e-posta girin');
      if (p.girisYaniti) return json(p.girisYaniti.status, p.girisYaniti.body);
      const h = p.hesaplar.find((x) => x.eposta === eposta);
      if (!h || h.parola !== body.parola) return hata(401, 'hatali', 'E-posta ya da parola hatalı');
      if (!h.asil) return hata(403, 'asil_yonetici_degil', 'Kasayı yalnız asıl yönetici açar');
      if (h.kurulmali) return hata(403, 'iki_adim_kurulmali', 'Bu hesapta iki adımlı doğrulama zorunlu: önce ladmin › Hesabım’dan kurun');
      if (h.kod) {
        if (!body.kod) return json(200, { ok: false, ikiAdim: true, error: 'iki_adim', mesaj: 'İki adımlı doğrulama kodunu girin' });
        if (body.kod !== h.kod) return hata(401, 'kod_hatali', 'Kod hatalı', { ikiAdim: true });
      }
      const belirtec = `eyJ.${randomBytes(24).toString('base64url')}.imza`;
      p.belirtecler.set(belirtec, kasa.kimlik);
      p.verilen.push(belirtec);
      return json(200, { ok: true, kisi: { ad: h.ad }, belirtec, subeler: p.subeler });
    }

    if (url.pathname === '/api/asilpos/acilis/bagla') {
      if (p.baglaYaniti) return json(p.baglaYaniti.status, p.baglaYaniti.body);
      const kasa = body?.kasa as { kimlik?: string; acikAnahtar?: string } | undefined;
      const belirtec = typeof body?.belirtec === 'string' ? body.belirtec : '';
      if (!kasa?.kimlik || typeof body?.sube !== 'string') return hata(400, 'gecersiz', 'İstek anlaşılmadı');
      if (p.belirtecler.get(belirtec) !== kasa.kimlik) return hata(401, 'oturum_doldu', 'Giriş süresi doldu ya da hesap değişti; yeniden giriş yapın');
      const s = p.subeler.find((x) => x.id === body!.sube);
      if (!s) return hata(404, 'sube_yok', 'Şube bulunamadı');
      if (s.kasa.durum === 'kurulu' && !s.buKasa) return hata(409, 'zaten_kurulu', `${s.ad} şubesinde kurulu bir kasa var.`, { sube: { id: s.id, ad: s.ad }, kasa: { sonGun: s.kasa.sonGun } });
      const personel = p.personel && kasa.acikAnahtar ? p.personel.map((x) => ({ rol: x.rol, ad: x.ad, pin: pinSifrele(x.pin, kasa.acikAnahtar!) })) : null;
      for (const x of personel ?? []) p.sifreli.push(x.pin);
      return json(200, {
        ok: true,
        sube: { id: s.id, ad: s.ad },
        baglanti: { LAFMALIYET_URL: p.adres ?? PANEL, LAFMALIYET_SYNC_SECRET: p.anahtar },
        ...(personel ? { personel } : {}),
      });
    }

    if (url.pathname === '/api/asilpos/acilis/teslim') {
      const ts = Number(headers[TIMESTAMP_HEADER]);
      const beklenen = `v1=${sign(p.anahtar, { timestamp: ts, method: 'POST', url, body: raw })}`;
      if (headers[SIGNATURE_HEADER] !== beklenen) return hata(401, 'unauthorized', 'İmza tutmadı');
      p.teslimler++;
      return json(200, { ok: true, silindi: true });
    }

    // Öteki uçlar bu sahte panelde yok (panelin JSON'u değil)
    return json(404, { error: 'yok' });
  }) as typeof fetch;
  return p;
}
