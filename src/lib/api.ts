/** Sunucu API istemcisi. Oturum jetonu `Authorization` başlığında gider. */
import { cevir, cevirisiVar, type Degerler, type Dil, type DilAnahtari, doldur, etkinDil, gecerliDil, hataDegerleriniCoz, magazaAnahtari, t } from '@shared/dil';
import { paraAdi, tl } from '@shared/money';
import { etkinMagaza, iletiCevirisi, sunucuMetni } from './sunucu-metni';
import { KullaniciHatasi, panelKodu, sinifMetni, uyariSinifi } from './uyari-sinifi';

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
  /**
   * Yanıt en çok bu kadar beklenir (ms), sonra istek "ulaşılamadı" sayılır. Yalnız kimliğiyle yinelenebilen istekte: sunucu
   * isteği yine de işlemiş olabilir (src/lib/okutma-kuyrugu.ts). Verilmezse sınır yok
   */
  sureMs?: number;
  /** İsteği kasa asistanı yapıyor: denetim kaydına kanalıyla düşer (server/app.ts). Yetkiye etkisi yok */
  asistan?: 'yazili' | 'sesli';
}

function sureSinyali(ms: number): AbortSignal {
  const c = new AbortController();
  setTimeout(() => c.abort(), ms);
  return c.signal;
}

/** Gövdeli ama yalnız okuyan istekler (arama, önizleme) ve giriş: yanıtı gelmezse "yapılmış olabilir" denmez */
const SORGU = /\/(login|ara|preview|onizle|onizleme|sayilar)(\?|$)/;

export async function api<T>(method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE', path: string, body?: unknown, secenek?: ApiSecenek): Promise<T> {
  const headers: Record<string, string> = { accept: 'application/json' };
  const shop = secenek?.dukkan || shopHeader;
  if (shop) headers['x-laf-dukkan'] = shop;
  if (secenek?.asistan) headers['x-asistan'] = secenek.asistan;
  const token = getToken();
  if (token) headers.authorization = `Bearer ${token}`;
  if (body !== undefined) headers['content-type'] = 'application/json';
  const cacheKey = conditional && method === 'GET' ? `${shop ?? ''} ${path}` : null;
  const held = cacheKey ? tagged.get(cacheKey) : undefined;
  if (held) headers['if-none-match'] = held.tag;
  let res: Response;
  // Süre dolduysa istek kasaya ulaşmış olabilir (K-202); davranış ağ hatasıyla aynı. Yanıtı gelmeyen yazma da işlenmiş
  // olabilir: cümle önce kayda baktırır (src/lib/uyari-sinifi.ts)
  const yanitYok = (e: unknown) =>
    new ApiError(0, 'Sunucuya ulaşılamadı. Kafe ağı bağlantısını kontrol edin', 'network', {
      ...(secenek?.sureMs && (e as { name?: string } | null)?.name === 'AbortError' ? { zamanAsimi: true } : {}),
      ...(method !== 'GET' && !SORGU.test(path) ? { yazma: true } : {}),
    });
  try {
    const sinir = secenek?.sureMs ? { signal: sureSinyali(secenek.sureMs) } : {};
    res = await fetch(`/api${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), ...sinir });
  } catch (e) {
    throw yanitYok(e);
  }
  if (res.status === 304 && held && cacheKey) {
    // Değişmedi: aynı nesne döner (sorgu yeniden çizilmez), adres en yeniler arasına geçer
    tagged.delete(cacheKey);
    tagged.set(cacheKey, held);
    return held.data as T;
  }
  let data: unknown = null;
  // Yanıtın başı gelip gövdesi gelmediyse de sonuç bilinmiyor: ağ hatası sayılır
  const text = await res.text().catch((e: unknown) => {
    throw yanitYok(e);
  });
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      // JSON olmayan hata gövdesi (ara sunucunun sayfası) ekrana yazılmaz: durumun anlamı yazılır
      data = res.ok ? { error: text } : null;
    }
  }
  if (!res.ok) {
    const d = (data ?? {}) as Record<string, unknown>;
    if (cacheKey) tagged.delete(cacheKey);
    // Önceki kişinin geç gelen 401'i sonrakinin oturumunu kapatmaz (ortak tablet)
    if (res.status === 401 && path !== '/auth/login' && getToken() === token) onUnauthorized?.();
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
 * Ekrana kodla yansıyan tanınmayan hata (K-901) hata kaydına da gider (src/lib/hata-kaydi.ts kurar; o dosya bunu içe
 * aktarır): asıl metni ekranda yazmaz, geliştirici kayıtta bulur
 */
let taninmayaniBildir: (e: unknown) => void = () => undefined;
export function taninmayanBildirimiKur(fn: (e: unknown) => void) {
  taninmayaniBildir = fn;
}

/**
 * Kullanıcıya gösterilecek hata metni. Kişinin düzeltemediği ya da sonucu belirsiz hata (ağ, 500, bozuk ekran) kodun
 * cümlesiyle ve sonunda koduyla döner (src/lib/uyari-sinifi.ts); tanınmayan hatanın ham iletisi hiç gösterilmez. Sunucu
 * metni Türkçe yazar; dil Türkçe değilken önce yanıtın sözlük anahtarı (`anahtar`, kişinin ya da şubenin dili Türkçe
 * değilse gelir), sonra iletinin kendisi (`sunucu.` anahtarları) ve hata kodunun karşılığı aranır (`hataCevirisi`), en son
 * ileti başka bir işin bilinen metni mi diye bakılır (`sunucuMetni`); o da yoksa sunucunun Türkçe iletisi gösterilir
 */
export function errorMessage(e: unknown, dil: Dil = etkinDil()): string {
  // `.map(errorMessage)` sırayı ikinci değer olarak verir: geçerli dil değilse etkin dil
  const d = gecerliDil(dil) ? dil : etkinDil();
  if (e instanceof KullaniciHatasi) return e.message;
  const s = uyariSinifi(e);
  if (s?.kod === 'K-901') taninmayaniBildir(e);
  // Yetki reddinin nedenini sunucu söyler ("Bu işlemi yalnız patron yapar"): cümle onunki, kod yalnız sayfada (ErrorState)
  if (s && s.kod !== 'K-204') return sinifMetni(s, d);
  if (!(e instanceof ApiError)) return cevir(d, 'hata.beklenmeyen');
  const metin = hataCevirisi(e.code, e.status, e.data, d, e.message) ?? sunucuMetni(d, e.message);
  const p = panelKodu(e);
  return p && !metin.includes(p) ? `${metin} (${p})` : metin;
}

/**
 * Hata kodunun etkin dildeki karşılığı: önce kodun çeşidi (yanıtta `kural` varsa `hata.<code>.<kural>`, `ek` varsa
 * `hata.<code>.ek.<ek>`), sonra `hata.<code>.<durum>`, en son `hata.<code>`. Aynı kod başka işlerde başka anlamla da gelir
 * (`pin_invalid` girişte 401 "PIN hatalı", personel PIN'inin biçiminde 400; `rate_limited` PIN kilidinde de Uzaktan'ın
 * saatlik sınırında da; `validation` her doğrulamada), bu yüzden anlamı tek olan kod ve durum ya da kod ve çeşit çifti
 * çevrilir. Metnin yer tutucusu yanıtın alanından dolmazsa (PIN kilidinin süresi `beklemeSn` gelmediyse) çevrilmez: süre
 * kaybolmasın, sunucunun iletisi kalır. Aynı kod birçok ayrı iletiyle geliyorsa (`okc_pending`, `menu_yenile`) her iletinin
 * kendisi `sunucu.` anahtarıdır (src/lib/sunucu-metni.ts; mağazada mağazanın sözüyle): `ileti` verilince kodun çeşidinden
 * sonra, koddan önce ona bakılır. Türkçede ya da sözlükte yoksa null
 */
export function hataCevirisi(code: string | null | undefined, durum?: number, veri?: Record<string, unknown>, dil: Dil = etkinDil(), ileti?: string): string | null {
  if (dil === 'tr') return null;
  // Sunucu iletiyi sözlükten verdiyse (yanıtta `anahtar`, kişinin ya da şubenin dili Türkçe değilken; KS09) o anahtar; yer
  // tutucusu dolmazsa koddan aranır
  const sozlu = typeof veri?.anahtar === 'string' && veri.anahtar.startsWith('hata.') && cevirisiVar(dil, veri.anahtar) ? doldurulmus(cevir(dil, magazaAnahtari(veri.anahtar as DilAnahtari, etkinMagaza())), veri, dil) : null;
  if (sozlu != null) return sozlu;
  const cesit = typeof veri?.kural === 'string' ? veri.kural : typeof veri?.ek === 'string' ? `ek.${veri.ek}` : null;
  const cesitli = code && cesit != null ? `hata.${code}.${cesit}` : null;
  const metin = ileti && !(cesitli && cevirisiVar(dil, cesitli)) ? iletiCevirisi(dil, ileti) : null;
  if (metin != null) return metin;
  if (!code) return null;
  const anahtar = [cesitli, durum != null ? `hata.${code}.${durum}` : null, `hata.${code}`].find(
    (a): a is DilAnahtari => !!a && cevirisiVar(dil, a),
  );
  if (!anahtar) return null;
  return doldurulmus(cevir(dil, magazaAnahtari(anahtar, etkinMagaza())), veri, dil);
}

/** Şablon yanıtın değerleriyle; eksik yer tutucu şablonda aranır, doldurulmuş metinde değil (ürün adı ya da kod "{XL}" taşıyabilir) */
function doldurulmus(sablon: string, veri: Record<string, unknown> | undefined, dil: Dil): string | null {
  const degerler = hataDegerleri(veri, dil);
  if ([...sablon.matchAll(/\{(\w+)\}/g)].some(([, ad]) => !(ad in degerler))) return null;
  return doldur(sablon, degerler);
}

/**
 * Hata yanıtının çeviriye giren alanları: `beklemeSn` → `{sure}` ("5 minutes", "30 seconds"); `degerler` (sunucunun
 * biçimlediği metin ya da sayı, ör. işlem kodunun önceki kullanımı: `{kod}`, `{saat}`, `{tutar}`) olduğu gibi, sözlük
 * anahtarıyla gelen değer bu dilde (`{yer}`: "sale #12"; shared/dil `hataDegerleriniCoz`); mağaza ürününün tekilliği
 * (KP-13) `deger`, `urun`, `yer` → `{deger}`, `{urun}`, `{yer}` ("(hidden on the till)" ya da boş); liste fiyatı `listPrice`,
 * `price` → `{liste}`, `{satis}` (şubenin parasıyla)
 */
export function hataDegerleri(veri: Record<string, unknown> | undefined, dil: Dil = etkinDil()): Degerler {
  const out: Degerler = { ...hataDegerleriniCoz(dil, veri?.degerler) };
  // Cihazın, sitenin ya da platformun nedeni: sunucunun bilinen metniyse ekranın dilinde, cihazın kendi iletisiyse olduğu gibi
  if (typeof out.neden === 'string') out.neden = sunucuMetni(dil, out.neden);
  const sn = veri?.beklemeSn;
  if (typeof sn === 'number' && Number.isFinite(sn) && sn > 0) out.sure = sn < 120 ? cevir(dil, 'hata.sure.saniye', { sayi: Math.ceil(sn) }) : cevir(dil, 'hata.sure.dakika', { sayi: Math.ceil(sn / 60) });
  if (typeof veri?.deger === 'string') out.deger = veri.deger;
  if (typeof veri?.urun === 'string') {
    out.urun = veri.urun;
    out.yer = veri.yer === 'gizli' ? cevir(dil, 'hata.urunYeri.gizli') : veri.yer === 'kaldirildi' ? cevir(dil, magazaAnahtari('hata.urunYeri.kaldirildi', etkinMagaza())) : '';
  }
  if (typeof veri?.listPrice === 'number' && typeof veri.price === 'number') [out.liste, out.satis] = [tl(veri.listPrice), tl(veri.price)];
  // Tam birim iletisinin para birimi adı ("a whole shilling amount"): şubenin para birimi, ekranın dilinde
  if (veri?.anahtar === 'hata.tam_birim') out.birim = paraAdi(dil).ana;
  return out;
}
