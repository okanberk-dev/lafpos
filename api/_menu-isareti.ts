/**
 * Menü işareti (tetik B; lafmaliyet `docs/planlar/kasa-menu-panelden.md` §3.5, docs/07-UZAKTAN-ERISIM.md §4 "Menü
 * işareti"): Asil yönetim paneli bir şubenin menüsünü yazınca `POST /api/uzaktan/menu-isareti {sube, isaret}` ile haber
 * verir. Bulut değeri dükkânların sürüm hash'ine (`lafpos:surum`, api/uzaktan.ts `VERSIONS_KEY`) `menu:<şube>` alanı olarak
 * yazar (tek HSET). Kasa canlı özet itmesinde şubesini söyler (`menuSube`); bulut alanı itmenin zaten yaptığı HMGET'e
 * ekler ve yanıta `menu` koyar: kasa yeni işareti görünce panelin menü ucunu koşullu çeker. Okuma için yeni komut yok.
 *
 * Anahtar `ASILPOS_UZAKTAN_PANEL_SECRET` (en az 32 karakter; değişimde `_ONCEKI` de kabul edilir). Yalnız iki Vercel
 * projesinde (AsilPOS Uzaktan ve panel) durur, kasaya gitmez. Tanımlı değilse uç 503 `not_configured` der ve hiçbir şey
 * yazmaz: panel işareti göndermez ya da 503'ü yutar, kasa menüyü öbür yollardan öğrenir (sitenin sürüm sinyali, 10
 * dakikalık bağlantı sorusu). Kasanın anahtarlarından biriyle aynı değer geçersizdir (503 `panel_key_invalid`): kasa
 * işaret yazamasın.
 *
 * Sıra: yöntem (405), anahtar (503), gövde boyu (413), imza: panelin anahtarı tutarsa sürer; kasanın anahtarlarından biri
 * (ortak ya da şube, şimdiki ya da önceki) tutarsa 403 `forbidden` ve gövde okunmaz; hiçbiri tutmazsa 401. Sonra gövde
 * (400 `bad_body`), şube ve işaret biçimi (400 `invalid` + `field`), en son yazım. Aynı işaret iki kez gelse de zararsız:
 * kasa işaret başına bir kez ve koşullu çeker.
 */
import { MENU_ISARET_DESENI } from '../shared/panel-menu.js';
import { kafeAnahtarDegerleri } from './_kafe.js';

export const PANEL_ANAHTARI_ENV = 'ASILPOS_UZAKTAN_PANEL_SECRET';
const PANEL_ONCEKI_ENV = `${PANEL_ANAHTARI_ENV}_ONCEKI`;
const MIN_KEY = 32;
/** `{"sube":"marina","isaret":"41.1796436000"}` 50 bayt kadar; bundan büyüğü işaret değildir */
export const MENU_ISARETI_MAX_BODY = 1024;
/** Sürüm hash'indeki alanın öneki. Dükkân kimliği kalıbına (`SHOP_RE`) uymaz: dükkân başlığıyla gelen yazım tutturamaz */
export const MENU_ALAN_ONEKI = 'menu:';
export const menuAlani = (sube: string) => `${MENU_ALAN_ONEKI}${sube}`;
/** Şube kimliği: kasanın `branchId`'si (shared/baglanti.ts `branchSlug`: küçük harf, rakam, tire; en çok 24) */
export const MENU_SUBE_RE = /^[a-z0-9-]{1,24}$/;

/** İtmedeki ya da uçtaki şube; geçersizse null */
export const menuSubesi = (v: unknown): string | null => (typeof v === 'string' && MENU_SUBE_RE.test(v) ? v : null);
/** Saklı ya da gelen işaret (panelin `"<n>.<p>"` biçimi); geçersizse null */
export const menuIsaretiOku = (v: unknown): string | null => (typeof v === 'string' && MENU_ISARET_DESENI.test(v) ? v : null);

type Vars = Readonly<Record<string, string | undefined>>;

/**
 * Panelin anahtarları: şimdiki ve (geçerliyse) önceki. Şimdiki yoksa ya da kısaysa `yok`; kasanın anahtarlarından biriyle
 * aynıysa `gecersiz`. Önceki değer kısa, şimdikiyle aynı ya da bir kasa anahtarıyla aynıysa yok sayılır
 */
export function panelAnahtarlari(vars: Vars = process.env): { durum: 'yok' } | { durum: 'gecersiz' } | { durum: 'tamam'; anahtarlar: string[] } {
  const simdiki = (vars[PANEL_ANAHTARI_ENV] ?? '').trim();
  if (simdiki.length < MIN_KEY) return { durum: 'yok' };
  const kafe = kafeAnahtarDegerleri(vars);
  if (kafe.has(simdiki)) return { durum: 'gecersiz' };
  const onceki = (vars[PANEL_ONCEKI_ENV] ?? '').trim();
  const gecerliOnceki = onceki.length >= MIN_KEY && onceki !== simdiki && !kafe.has(onceki);
  return { durum: 'tamam', anahtarlar: gecerliOnceki ? [simdiki, onceki] : [simdiki] };
}

export interface MenuIsaretiDeps {
  redis: (...cmd: (string | number)[]) => Promise<unknown>;
  /** İmza doğrulayıcı (api/uzaktan.ts `verifyPush`) */
  dogrula: (key: string, req: { method: string; headers: Headers }, url: URL, body: string) => boolean;
  /** Sürüm hash'inin adı (api/uzaktan.ts `VERSIONS_KEY`) */
  hash: string;
  vars?: Vars;
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
const fail = (status: number, error: string, code: string, extra: Record<string, unknown> = {}) => json({ error, code, ...extra }, status);

export async function menuIsareti(req: Request, url: URL, deps: MenuIsaretiDeps): Promise<Response> {
  if (req.method !== 'POST') return fail(405, 'Yalnız POST', 'method_not_allowed');
  const vars = deps.vars ?? process.env;
  const anahtar = panelAnahtarlari(vars);
  if (anahtar.durum === 'yok') return fail(503, `Menü işareti kapalı (${PANEL_ANAHTARI_ENV} tanımlı değil)`, 'not_configured');
  if (anahtar.durum === 'gecersiz') return fail(503, `${PANEL_ANAHTARI_ENV} bir kasa anahtarıyla aynı olamaz`, 'panel_key_invalid');
  if (Number(req.headers.get('content-length') ?? '0') > MENU_ISARETI_MAX_BODY) return fail(413, 'Gövde çok büyük', 'too_large');
  const body = await req.text();
  if (Buffer.byteLength(body, 'utf8') > MENU_ISARETI_MAX_BODY) return fail(413, 'Gövde çok büyük', 'too_large');
  if (!anahtar.anahtarlar.some((k) => deps.dogrula(k, req, url, body))) {
    // Kasanın anahtarıyla imzalı istek: gövde okunmaz. Kasa işaret yazabilseydi bütün kasaları çekime sokabilirdi
    for (const k of kafeAnahtarDegerleri(vars)) if (k.length >= MIN_KEY && deps.dogrula(k, req, url, body)) return fail(403, 'Bu uç yalnız Asil yönetim panelinin anahtarıyla', 'forbidden');
    return fail(401, 'İmza geçersiz', 'unauthorized');
  }
  let raw: unknown;
  try {
    raw = JSON.parse(body);
  } catch {
    return fail(400, 'Gövde okunamadı', 'bad_body');
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return fail(400, 'Gövde okunamadı', 'bad_body');
  const o = raw as { sube?: unknown; isaret?: unknown };
  const sube = menuSubesi(o.sube);
  if (!sube) return fail(400, 'Şube anlaşılamadı', 'invalid', { field: 'sube' });
  const isaret = menuIsaretiOku(o.isaret);
  if (!isaret) return fail(400, 'İşaret anlaşılamadı', 'invalid', { field: 'isaret' });
  await deps.redis('HSET', deps.hash, menuAlani(sube), isaret);
  return json({ ok: true });
}
