/** Sunucu API istemcisi. Oturum jetonu `Authorization` başlığında gider. */
import { cevirisiVar, etkinDil, t } from '@shared/dil';

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public code: string | null,
    public data: Record<string, unknown>,
  ) {
    super(message);
  }
}

// Tarayıcı demosu (/demo) aynı alan adında Uzaktan'la ya da kasayla yan yana açılır: oturumları birbirini ezmesin
const TOKEN_KEY = import.meta.env.MODE === 'demo' ? 'asilpos.demo.token' : 'asilpos.token';

export function getToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setToken(token: string | null) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    /* özel pencere: oturum yalnız bellekte kalır */
  }
}

let onUnauthorized: (() => void) | null = null;
export function setUnauthorizedHandler(fn: () => void) {
  onUnauthorized = fn;
}

/** Oturumun kapandığı API dışından anlaşıldı (canlı akış 401 aldı): giriş ekranına dönülür */
export function sessionEnded() {
  onUnauthorized?.();
}

/** Uzaktan görünümün seçili dükkânı (src/lib/remote.ts): her isteğe `x-laf-dukkan` olarak gider; kasada yok */
let shopHeader: string | null = null;
export function setShopHeader(id: string | null) {
  shopHeader = id;
}

/**
 * Koşullu GET (yalnız uzaktan görünüm, src/lib/remote.ts açar): yanıtın sürüm etiketi (ETag) adresiyle saklanır,
 * aynı adres yeniden istenince `If-None-Match` ile gider; özet değişmediyse sunucu 304 döner (Redis'ten özet
 * okumaz) ve gövde buradan gelir. En çok 64 adres (adisyonlar), en eskisi düşer. Kasada kapalı
 */
const CONDITIONAL_MAX = 64;
let conditional = false;
const tagged = new Map<string, { tag: string; data: unknown }>();
export function setConditionalGets(on: boolean) {
  conditional = on;
  tagged.clear();
}

/**
 * İsteğe özel seçenek. `dukkan`: bu istek seçili şube yerine bu dükkâna gider (Uzaktan › Merkez'in dükkân penceresi: kendi
 * kasasının Sürüm bölümü, seçili şube "Tümü" ya da başka bir şube olsa da). Yalnız uzaktan görünümde anlamlı
 */
export interface ApiSecenek {
  dukkan?: string | null;
}

export async function api<T>(method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE', path: string, body?: unknown, secenek?: ApiSecenek): Promise<T> {
  const headers: Record<string, string> = { accept: 'application/json' };
  const shop = secenek?.dukkan || shopHeader;
  if (shop) headers['x-laf-dukkan'] = shop;
  const token = getToken();
  if (token) headers.authorization = `Bearer ${token}`;
  if (body !== undefined) headers['content-type'] = 'application/json';
  const cacheKey = conditional && method === 'GET' ? `${shop ?? ''} ${path}` : null;
  const held = cacheKey ? tagged.get(cacheKey) : undefined;
  if (held) headers['if-none-match'] = held.tag;
  let res: Response;
  try {
    res = await fetch(`/api${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    throw new ApiError(0, 'Sunucuya ulaşılamadı. Kafe ağı bağlantısını kontrol edin', 'network', {});
  }
  if (res.status === 304 && held && cacheKey) {
    // Değişmedi: aynı nesne döner (sorgu yeniden çizilmez), adres en yeniler arasına geçer
    tagged.delete(cacheKey);
    tagged.set(cacheKey, held);
    return held.data as T;
  }
  let data: unknown = null;
  const text = await res.text();
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { error: text };
    }
  }
  if (!res.ok) {
    const d = (data ?? {}) as Record<string, unknown>;
    if (cacheKey) tagged.delete(cacheKey);
    if (res.status === 401 && path !== '/auth/login') onUnauthorized?.();
    throw new ApiError(res.status, (d.error as string) || statusMessage(res.status), (d.code as string) ?? null, d);
  }
  if (cacheKey) {
    const tag = res.headers.get('etag');
    tagged.delete(cacheKey);
    if (tag) {
      tagged.set(cacheKey, { tag, data });
      if (tagged.size > CONDITIONAL_MAX) tagged.delete(tagged.keys().next().value!);
    }
  }
  return data as T;
}

/** Sunucu metin göndermediyse kodun anlamı ve ne yapılacağı (kullanıcıya "Hata (500)" yazılmaz); metin sözlükten */
export function statusMessage(status: number): string {
  if (status === 401 || status === 403 || status === 404 || status === 409 || status === 429) return t(`hata.http.${status}` as const);
  if (status >= 500) return t('hata.http.500');
  return t('hata.http', { durum: status });
}

export const get = <T>(path: string, secenek?: ApiSecenek) => api<T>('GET', path, undefined, secenek);
export const post = <T>(path: string, body?: unknown, secenek?: ApiSecenek) => api<T>('POST', path, body ?? {}, secenek);
export const patch = <T>(path: string, body?: unknown) => api<T>('PATCH', path, body ?? {});
export const put = <T>(path: string, body?: unknown) => api<T>('PUT', path, body ?? {});
export const del = <T>(path: string) => api<T>('DELETE', path);

/**
 * Kullanıcıya gösterilecek hata metni. Sunucu metni Türkçe yazar; dil Türkçe değilken önce sözlükte `hata.<code>`
 * aranır (sunucunun `HttpError` kodu), yoksa sunucunun Türkçe iletisi gösterilir
 */
export function errorMessage(e: unknown): string {
  if (e instanceof ApiError) return hataCevirisi(e.code) ?? e.message;
  if (e instanceof Error) return e.message;
  return t('hata.beklenmeyen');
}

/** Hata kodunun etkin dildeki karşılığı; Türkçede ya da sözlükte yoksa null (sunucunun iletisi kalır) */
export function hataCevirisi(code: string | null | undefined): string | null {
  const dil = etkinDil();
  if (!code || dil === 'tr') return null;
  const anahtar = `hata.${code}`;
  return cevirisiVar(dil, anahtar) ? t(anahtar) : null;
}
