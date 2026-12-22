/**
 * Kasa Asistanı (ElevenLabs ajanı; docs/ASISTAN-SES.md, EL1 planı §4): AsilPOS Uzaktan'ın `asistan-ses/*` uçları.
 * api/uzaktan.ts bu yolları buraya verir (alt çizgili dosya Vercel'de ayrı işlev olmaz; api/_kontrol.ts deseni). Veri,
 * oturum ve Redis dışarıdan gelir (`AsistanDeps`): testler sahte bağımlılıkla bütün kapıyı sınar.
 *
 * Uçlar:
 * - `GET  asistan-ses/ayar`   (yalnız sahip): ortam var/yok (değer asla) ve ayar. Ortam hazır değilse Redis'e gidilmez.
 * - `POST asistan-ses/ayar`   (yalnız sahip, aynı köken): aç/kapat, deneme modu, günlük sınır, deneme şubesi.
 * - `GET  asistan-ses/gecmis` (yalnız sahip): son görüşmelerin özeti (webhook'un sakladığı; döküm, ses ve kişi yok).
 * - `POST asistan-ses/oturum` (Uzaktan üyesi, aynı köken): ElevenLabs'ten imzalı adres ve kısa ömürlü oturum belirteci.
 * - `POST asistan-ses/arac/<ad>` (ElevenLabs): `X-Agent-Secret` + `X-Asistan-Oturum`; okuma araçları (_asistan-araclar.ts).
 * - `POST asistan-ses/webhook` (ElevenLabs): `ElevenLabs-Signature` HMAC'i; görüşme özeti TTL'li, ses saklanmaz.
 * - `POST asistan-ses/kasa-oturum` (kasa, kafe anahtarıyla imzalı; KEL-4): kasa içi asistanın imzalı adresi. Uzaktan'ın
 *   ajanı (ELEVENLABS_POS_AGENT_ID; ayrı ajan ve yeni ortam değişkeni yok): kasa görüşmesi istemi kendi istemiyle geçersiz
 *   kılar ve yalnız `kasa_` önekli araçları kullanır, hepsi kasada çalışır; görüşme kaydı buluta yazılmaz (webhook kasa
 *   görüşmesini atlar). ElevenLabs anahtarı ya da ajan kimliği yoksa 404 `asistan_kapali` ve Redis'e de ElevenLabs'e de
 *   gidilmez. Şube başına dakikada ve günde sınırlı (şube anahtarının başlığı, yoksa gövdedeki şube etiketi).
 *
 * ANAHTARSIZ KAPALI VE ZARARSIZ: ortam (ELEVENLABS_API_KEY, ELEVENLABS_POS_AGENT_ID, AGENT_TOOL_SECRET,
 * AGENT_SESSION_SECRET, ELEVENLABS_WEBHOOK_SECRET; _asistan-belirtec.ts `ortamHazir`) tam değilse oturum ucu "kapalı"
 * (404 `asistan_kapali`) döner, araç ucu 403, webhook 401; hiçbiri Redis'e ve ElevenLabs'e gitmez, gövde okunmaz. Ayar
 * ucu yalnız var/yok söyler. Bu dosya Uzaktan'ın başka hiçbir yanıtını değiştirmez.
 *
 * Redis (hepsi TTL'li): `${REDIS_ONEKI}asistan:ayar` (ayar, kalıcı), `…:oturum:<nonce>` (belirtecin kişisi; 2 saat),
 * `…:oturum-sayac:<dakika>:<uid>` ve `…:arac-sayac:<dakika>:<uid>:<araç>` (hız; 2 dk), `…:gun:<tarih>:<uid>` (günlük sınır;
 * 2 gün), `…:gunluk` (LIST, araç çağrıları: araç, dönem, üye; değer yok; en çok 500; listenin süresi her çağrıda yeniden
 * 30 gün, satır başına değil), `…:gorusme:<id özeti>` (görüşme özeti, tekilleştirme; 30 gün) ve `…:gorusmeler` (LIST,
 * özet anahtarları; 30 gün).
 */
import { createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { ASISTAN_VARSAYILAN, type AsistanAyarYaniti, type AsistanAyari, type AsistanGecmisYaniti, type AsistanGorusmesi, GECMIS_GOSTERILEN, GUNLUK_SINIR_EN_COK } from '../shared/asistan.js';
import { subeEtiketi } from '../shared/baglanti.js';
import { REDIS_ONEKI } from '../shared/eski-adlar.js';
import { KASA_GUNLUK_GORUSME, KASA_KAYNAGI, KASA_SABIT_DEGISKENLER, KAYNAK_DEGISKENI, type KasaAsistanOturumu } from '../shared/kasa-asistan.js';
import { ROLE_LABELS, ROLES, type Role } from '../shared/permissions.js';
import { UYE_ROL_ETIKET, type UyeRolu } from '../shared/kontrol.js';
import { type AracVerisi, aracBul, donemEtiketi, guvenliCikti, KapsamDisi, kapsamliVeri, OTURUM_DEGISKENI } from './_asistan-araclar.js';
import { type AsistanKanali, BELIRTEC_OMRU_MS, belirtecDogrula, belirtecUret, type OturumKapsami, ortamDurumu, ortamHazir, sabitSureliEsit, uyeKimligi, webhookImzasiTutar } from './_asistan-belirtec.js';
import { type Kapsam, kapsamda, UYE_SUBESIZ } from './_kapsam.js';
import type { KontrolOturumu } from './_kontrol.js';

type Redis = (...cmd: (string | number)[]) => Promise<unknown>;
type Env = Readonly<Record<string, string | undefined>>;

export interface AsistanDeps {
  redis: Redis;
  /** Ortam (process.env); değerler hiçbir yanıta ve günlüğe girmez */
  env: Env;
  /** Uzaktan oturumu (üye jetonu); yoksa null */
  oturum: () => Promise<KontrolOturumu | null>;
  /** Geçerli ama gerçek olmayan oturum (parolasız görünüm): 401 yerine 403 */
  gorunum?: () => Promise<boolean>;
  /** Kafe bağlanmadan önceki örnek görünüm (yalnız ayar okuması çağırır) */
  demo: () => Promise<boolean>;
  /** Üyenin rolü ve şubeleri (null: sınırsız) Redis'ten TAZE okunur (önbelleksiz); üye silindiyse null */
  uye: (eposta: string) => Promise<{ rol: UyeRolu; kapsam: Kapsam } | null>;
  /** Raporlar ve "Tümü" (api/uzaktan.ts'in mevcut işlevleri) */
  veri: AracVerisi;
  /** ElevenLabs'e giden istek (testlerde sahtesi); verilmezse `fetch` */
  fetch?: typeof fetch;
  now?: () => number;
  /** Ret nedeninin sunucu günlüğü (başlık, belirteç, gövde yazılmaz; testte susturulur) */
  uyar?: (neden: string, bilgi?: Record<string, string | number | null>) => void;
  /**
   * Kasanın imzası (api/_kafe.ts `kafeKimligi`): kasa içi asistanın oturum ucu yalnız kafe anahtarıyla imzalı isteği alır.
   * Verilmezse uç kapalıdır
   */
  kafe?: (req: Request, url: URL, govde: string) => { sube: string | null } | Response;
}

// ─── Sınırlar ve metinler ────────────────────────────────────────────────────

export const YETKISIZ_METNI = 'bu işlem için yetkin yok';
/** Kişi başı dakikada en çok oturum isteği */
export const OTURUM_SINIRI = 6;
/** Kişi + araç başına dakikada en çok çağrı */
export const ARAC_SINIRI = 20;
/** Araç gövdesinin en uzun boyu (bayt) */
export const ARAC_GOVDE_EN_UZUN = 8_192;
/** Webhook'un ham gövdesinin en uzun boyu (dökümlü olay; saklanmaz, yalnız özet) */
export const WEBHOOK_GOVDE_EN_UZUN = 4 * 1024 * 1024;
/** Ajana giden yanıtın en uzun boyu (karakter) */
export const CIKTI_EN_UZUN = 16_000;
/** Bir aracın en uzun süresi (ElevenLabs bekler; hedef 3 sn altı) */
export const ARAC_SURESI_MS = 10_000;
/** İmzalı adres isteğinin en uzun süresi */
export const ELEVENLABS_SURESI_MS = 8_000;
/** Günlük ve görüşme kayıtlarının ömrü */
export const KAYIT_OMRU_S = 30 * 86_400;
export const GUNLUK_EN_COK = 500;
export const GORUSME_EN_COK = 200;
/** İşletme adı ortamda yoksa ajana giden genel ifade (koda gömülü işletme adı yok) */
export const GENEL_ISLETME_ADI = 'işletmeniz';

export const OTURUM_METINLERI = {
  kapali: 'Asistan kapalı',
  koken: 'Geçersiz istek',
  demo: 'Örnek görünümde asistan yok',
  uyeDegil: 'Asistan yalnız üye girişiyle açılır',
  ayarKapali: 'Asistan kapalı: Uzaktan yönetim › Erişim’den panelin sahibi açar',
  deneme: 'Asistan deneme modunda: şimdilik yalnız panelin sahibi kullanabilir',
  denemeSubesi: 'Deneme şubesi artık veri göndermiyor: Uzaktan yönetim › Erişim’den başka bir şube seçin',
  hiz: 'Çok sık denendi; bir dakika sonra yeniden deneyin',
  gunlukSinir: (n: number) => `Bugünkü görüşme sınırınız doldu (${n}). Yarın yeniden deneyebilirsiniz`,
  govde: 'İstek okunamadı',
  elevenlabs: 'Asistan şu an başlatılamadı (ses hizmeti yanıt vermedi). Biraz sonra yeniden deneyin',
} as const;

const ayarKey = `${REDIS_ONEKI}asistan:ayar`;
const oturumKey = (n: string) => `${REDIS_ONEKI}asistan:oturum:${n}`;
const oturumSayacKey = (dk: number, uid: string) => `${REDIS_ONEKI}asistan:oturum-sayac:${dk}:${uid}`;
const aracSayacKey = (dk: number, uid: string, arac: string) => `${REDIS_ONEKI}asistan:arac-sayac:${dk}:${uid}:${arac}`;
const gunKey = (tarih: string, uid: string) => `${REDIS_ONEKI}asistan:gun:${tarih}:${uid}`;
export const GUNLUK_KEY = `${REDIS_ONEKI}asistan:gunluk`;
export const GORUSMELER_KEY = `${REDIS_ONEKI}asistan:gorusmeler`;
const GORUSME_ONEKI = `${REDIS_ONEKI}asistan:gorusme:`;
export const gorusmeKey = (conversationId: string) => `${GORUSME_ONEKI}${createHash('sha256').update(conversationId).digest('hex').slice(0, 32)}`;

// ─── Yardımcılar ─────────────────────────────────────────────────────────────

const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
const fail = (status: number, error: string, code: string, kural?: string) => json({ error, code, ...(kural ? { kural } : {}) }, status);
const yasak = () => json({ tamam: false, hata: YETKISIZ_METNI }, 403);
const imzaHatasi = () => json({ error: 'imza' }, 401);
const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
/** İstanbul'un iş günü (sabit UTC+3, 05:00 kuralı; api/uzaktan.ts businessDateOf ile aynı) */
const isGunu = (ms: number) => new Date(ms + 3 * 3600_000 - 5 * 3600_000).toISOString().slice(0, 10);

/**
 * Aynı köken: tarayıcı POST'ta Origin'i hep yollar; Uzaktan'ın kendi adresinden (istek adresinin ya da yönlendirmenin
 * bildirdiği ana bilgisayar) gelmeyen istek reddedilir. Jeton başlıkta gittiği için CSRF zaten yok; bu ikinci kilit
 */
export function ayniKoken(req: Request, url: URL): boolean {
  const origin = req.headers.get('origin');
  if (!origin) return false;
  let host: string;
  try {
    host = new URL(origin).host;
  } catch {
    return false;
  }
  const izinli = [url.host, req.headers.get('x-forwarded-host'), req.headers.get('host')].filter((h): h is string => !!h).map((h) => h.split(',')[0]!.trim());
  return izinli.includes(host);
}

/** Redis'teki ayar; bozuksa ya da yoksa varsayılan (kapalı) */
export function ayarOku(raw: unknown): AsistanAyari {
  if (typeof raw !== 'string') return { ...ASISTAN_VARSAYILAN };
  try {
    const v = JSON.parse(raw) as Record<string, unknown>;
    const sinir = Number(v.gunlukSinir);
    return {
      acik: v.acik === true,
      deneme: v.deneme !== false,
      gunlukSinir: Number.isInteger(sinir) && sinir >= 1 && sinir <= GUNLUK_SINIR_EN_COK ? sinir : ASISTAN_VARSAYILAN.gunlukSinir,
      denemeSubesi: typeof v.denemeSubesi === 'string' && /^[a-z0-9-]{1,40}$/.test(v.denemeSubesi) ? v.denemeSubesi : null,
    };
  } catch {
    return { ...ASISTAN_VARSAYILAN };
  }
}

/** Sayaç: INCR, ilk artışta süre. Dönen değer artıştan sonraki sayı */
async function say(redis: Redis, key: string, omurS: number): Promise<number> {
  const n = Number(await redis('INCR', key));
  if (n === 1) await redis('EXPIRE', key, omurS);
  return n;
}

async function govdeOku(req: Request, enCok: number): Promise<string | null> {
  const len = Number(req.headers.get('content-length') ?? '0');
  if (Number.isFinite(len) && len > enCok) return null;
  try {
    const text = await req.text();
    return Buffer.byteLength(text) > enCok ? null : text;
  } catch {
    return null;
  }
}

class SureDoldu extends Error {}
function sureli<T>(p: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([p, new Promise<never>((_, reject) => (timer = setTimeout(() => reject(new SureDoldu()), ms)))]).finally(() => clearTimeout(timer));
}

// ─── Yönlendirme ─────────────────────────────────────────────────────────────

export async function asistan(req: Request, url: URL, path: string, deps: AsistanDeps): Promise<Response> {
  const yol = path.replace(/^asistan-ses\//, '');
  if (yol === 'ayar' && (req.method === 'GET' || req.method === 'POST')) return ayarUcu(req, url, deps);
  if (yol === 'gecmis' && req.method === 'GET') return gecmisUcu(deps);
  if (req.method !== 'POST') return fail(404, 'Böyle bir uç yok', 'not_found');
  if (yol === 'oturum') return oturumUcu(req, url, deps);
  if (yol === 'kasa-oturum') return kasaOturumUcu(req, url, deps);
  if (yol === 'webhook') return webhookUcu(req, deps);
  const arac = /^arac\/([a-z0-9_]{1,64})$/.exec(yol);
  if (arac) return aracUcu(req, arac[1]!, deps);
  // Bilinmeyen araç yolu da aracın reddiyle aynı (hangi adların olduğu sızmaz)
  if (yol.startsWith('arac/')) return yasak();
  return fail(404, 'Böyle bir uç yok', 'not_found');
}

// ─── Ayar (yalnız sahip) ─────────────────────────────────────────────────────

const ayarIstegi = z
  .object({
    acik: z.boolean().optional(),
    deneme: z.boolean().optional(),
    gunlukSinir: z.number().int().min(1).max(GUNLUK_SINIR_EN_COK).optional(),
    denemeSubesi: z.string().regex(/^[a-z0-9-]{1,40}$/).nullable().optional(),
  })
  .strict();

async function ayarUcu(req: Request, url: URL, deps: AsistanDeps): Promise<Response> {
  const ortam = ortamDurumu(deps.env);
  const hazir = ortamHazir(deps.env);
  if (await deps.demo()) {
    if (req.method === 'POST') return fail(403, 'Örnek görünümde değişiklik yapılmaz', 'remote_readonly');
    return json({ demo: true, hazir: false, ortam, ayar: { ...ASISTAN_VARSAYILAN } } satisfies AsistanAyarYaniti);
  }
  if (req.method === 'POST' && !ayniKoken(req, url)) return fail(403, OTURUM_METINLERI.koken, 'bad_origin');
  const ben = await deps.oturum();
  if (!ben) {
    if (await deps.gorunum?.()) return fail(403, 'Asistan ayarı için üye girişi gerekir', 'remote_admin');
    return fail(401, 'Oturum kapalı. Yeniden girin', 'unauthorized');
  }
  if (ben.rol !== 'sahip') return fail(403, 'Asistanı yalnız panelin sahibi yönetir', 'not_allowed');
  // Ortam hazır değilse Redis'e gidilmez: kart "Ortam hazır değil" der, aç düğmesi kapalı
  if (!hazir) {
    if (req.method === 'POST') return fail(409, 'Ortam hazır değil: asistan anahtarlar girilince açılır', 'asistan_ortam');
    return json({ demo: false, hazir, ortam, ayar: { ...ASISTAN_VARSAYILAN } } satisfies AsistanAyarYaniti);
  }
  const simdiki = ayarOku(await deps.redis('GET', ayarKey));
  if (req.method === 'GET') return json({ demo: false, hazir, ortam, ayar: simdiki } satisfies AsistanAyarYaniti);
  const raw = await govdeOku(req, 2048);
  let govde: unknown;
  try {
    govde = raw ? JSON.parse(raw) : null;
  } catch {
    govde = null;
  }
  const p = ayarIstegi.safeParse(govde);
  if (!p.success) return fail(400, 'Ayar anlaşılamadı', 'bad_body');
  const yeni: AsistanAyari = { ...simdiki, ...Object.fromEntries(Object.entries(p.data).filter(([, v]) => v !== undefined)) } as AsistanAyari;
  if (yeni.denemeSubesi && !(await deps.veri.dukkanlar()).some((d) => d.id === yeni.denemeSubesi)) return fail(400, 'Bu şube veri göndermiyor', 'bad_body', 'denemeSubesi');
  await deps.redis('SET', ayarKey, JSON.stringify({ ...yeni, at: (deps.now ?? Date.now)(), kim: ben.eposta }));
  return json({ demo: false, hazir, ortam, ayar: yeni } satisfies AsistanAyarYaniti);
}

// ─── Görüşme geçmişi (yalnız sahip) ──────────────────────────────────────────

/** Geçmiş listesindeki anahtar yalnız görüşme özetinin anahtarıysa okunur (`gorusmeKey` biçimi) */
const gorusmeAnahtariMi = (k: unknown): k is string => typeof k === 'string' && k.length === GORUSME_ONEKI.length + 32 && k.startsWith(GORUSME_ONEKI) && /^[0-9a-f]{32}$/.test(k.slice(GORUSME_ONEKI.length));

/**
 * Saklanan özetten ekrana gidecek görüşme (`gorusmeOzeti`'nin yazdığı). Tür tutmayan alan boş sayılır, kayıt bozuksa ya
 * da süresi dolmuşsa null. Oturum kimliği ekrana gitmez
 */
export function gorusmeOku(raw: unknown): AsistanGorusmesi | null {
  if (typeof raw !== 'string') return null;
  let v: Record<string, unknown> | null;
  try {
    v = nesne(JSON.parse(raw));
  } catch {
    return null;
  }
  const at = v ? sayi(v.at) : null;
  if (!v || at === null) return null;
  const metin = (x: unknown, max: number) => (typeof x === 'string' && x ? x.slice(0, max) : null);
  // Yalnız rapor araçları: rapor aracı olmayan ad (ekran aracı ya da artık olmayan araç) listeden düşer, sayıdan da o kadar
  // düşülür (ekran araçlarını da sayan eski kayıt)
  const adlar = Array.isArray(v.aracAdlari) ? v.aracAdlari.filter((a): a is string => typeof a === 'string' && ARAC_ADI.test(a)).slice(0, 50) : [];
  const aracAdlari = adlar.filter(raporAraciMi);
  const sayilan = Math.max(0, Math.trunc(sayi(v.aracSayisi) ?? 0));
  return {
    at,
    baslangic: sayi(v.baslangic),
    sureSn: sayi(v.sureSn),
    aracSayisi: Math.max(aracAdlari.length, sayilan - (adlar.length - aracAdlari.length)),
    aracAdlari,
    hata: metin(v.hata, 300),
    kanal: v.kanal === 'sesli' || v.kanal === 'yazili' ? v.kanal : null,
    ozet: metin(v.ozet, 1000),
  };
}

/**
 * Yalnız sahip: son `GECMIS_GOSTERILEN` görüşme (liste en yenisi başta). Örnek görünümde ve ortam hazır değilken boş
 * liste döner, Redis'e gidilmez. Asistan kapatılsa da geçmiş görünür (kayıtlar 30 gün durur)
 */
async function gecmisUcu(deps: AsistanDeps): Promise<Response> {
  if (await deps.demo()) return json({ demo: true, hazir: false, gorusmeler: [] } satisfies AsistanGecmisYaniti);
  const ben = await deps.oturum();
  if (!ben) {
    if (await deps.gorunum?.()) return fail(403, 'Asistanın geçmişi için üye girişi gerekir', 'remote_admin');
    return fail(401, 'Oturum kapalı. Yeniden girin', 'unauthorized');
  }
  if (ben.rol !== 'sahip') return fail(403, 'Asistanın geçmişini yalnız panelin sahibi görür', 'not_allowed');
  if (!ortamHazir(deps.env)) return json({ demo: false, hazir: false, gorusmeler: [] } satisfies AsistanGecmisYaniti);
  const liste = await deps.redis('LRANGE', GORUSMELER_KEY, 0, GECMIS_GOSTERILEN - 1);
  const anahtarlar = [...new Set((Array.isArray(liste) ? liste : []).filter(gorusmeAnahtariMi))];
  const kayitlar = anahtarlar.length ? (((await deps.redis('MGET', ...anahtarlar)) as unknown[] | null) ?? []) : [];
  const gorusmeler = kayitlar.map(gorusmeOku).filter((g): g is AsistanGorusmesi => g !== null);
  return json({ demo: false, hazir: true, gorusmeler } satisfies AsistanGecmisYaniti);
}

// ─── Oturum ──────────────────────────────────────────────────────────────────

export interface OturumYaniti {
  signedUrl: string;
  belirtec: string;
  oturumKimligi: string;
  kanal: AsistanKanali;
  isletmeAdi: string;
  /** Belirtecin bitişi (ISO) */
  bitis: string;
  /** Tarayıcının ajana vereceği dinamik değişkenler (`secret__oturum` modele gitmez, yalnız araç başlığında) */
  dinamikDegiskenler: Record<string, string>;
}

/** ElevenLabs'ten imzalı adres (15 dakika geçerli; ajanda `enable_auth` açık olmalı). Anahtar ve yanıt sızmaz */
export async function imzaliAdres(f: typeof fetch, apiKey: string, agentId: string): Promise<string> {
  const u = new URL('https://api.elevenlabs.io/v1/convai/conversation/get-signed-url');
  u.searchParams.set('agent_id', agentId);
  const res = await f(u, { method: 'GET', headers: { 'xi-api-key': apiKey, accept: 'application/json' }, signal: AbortSignal.timeout(ELEVENLABS_SURESI_MS) });
  if (!res.ok) throw new Error(`elevenlabs ${res.status}`);
  const body = (await res.json()) as { signed_url?: unknown };
  if (typeof body.signed_url !== 'string' || !/^wss:\/\/[^\s]+$/.test(body.signed_url)) throw new Error('imzalı adres biçimsiz');
  return body.signed_url;
}

async function oturumUcu(req: Request, url: URL, deps: AsistanDeps): Promise<Response> {
  const env = deps.env;
  // Ortam tam değilse "kapalı": Redis'e ve ElevenLabs'e hiç gidilmez
  if (!ortamHazir(env)) return fail(404, OTURUM_METINLERI.kapali, 'asistan_kapali');
  const uyar = deps.uyar ?? ((neden, bilgi) => console.warn('[asistan oturum] ret', neden, bilgi ? JSON.stringify(bilgi) : ''));
  if (!ayniKoken(req, url)) return fail(403, OTURUM_METINLERI.koken, 'bad_origin');
  if (await deps.demo()) return fail(403, OTURUM_METINLERI.demo, 'remote_readonly');
  const ben = await deps.oturum();
  if (!ben) {
    if (await deps.gorunum?.()) return fail(403, OTURUM_METINLERI.uyeDegil, 'remote_admin');
    return fail(401, 'Oturum kapalı. Yeniden girin', 'unauthorized');
  }
  // Parolalı girişte kişi yok: belirteç kime bağlanacağını bilemez
  if (!ben.eposta) return fail(403, OTURUM_METINLERI.uyeDegil, 'remote_admin');
  const raw = await govdeOku(req, 1024);
  let kanal: AsistanKanali = 'yazili';
  try {
    const v = raw?.trim() ? (JSON.parse(raw) as unknown) : {};
    if (!isRecord(v) || (v.kanal !== undefined && v.kanal !== 'sesli' && v.kanal !== 'yazili')) throw new Error('kanal');
    if (v.kanal === 'sesli') kanal = 'sesli';
  } catch {
    return fail(400, OTURUM_METINLERI.govde, 'bad_body');
  }
  const nowMs = (deps.now ?? Date.now)();
  const anahtar = env.AGENT_SESSION_SECRET!.trim();
  const uid = uyeKimligi(ben.eposta, anahtar);
  const tarih = isGunu(nowMs);
  const [rawAyar, rawGun] = ((await deps.redis('MGET', ayarKey, gunKey(tarih, uid))) as unknown[] | null) ?? [];
  const ayar = ayarOku(rawAyar);
  if (!ayar.acik) return fail(409, OTURUM_METINLERI.ayarKapali, 'asistan_kapali');
  if (ayar.deneme && ben.rol !== 'sahip') return fail(403, OTURUM_METINLERI.deneme, 'asistan_deneme');
  if ((await say(deps.redis, oturumSayacKey(Math.floor(nowMs / 60_000), uid), 120)) > OTURUM_SINIRI) return fail(429, OTURUM_METINLERI.hiz, 'rate_limited', 'dakika');
  if (Number(rawGun ?? 0) >= ayar.gunlukSinir) return fail(429, OTURUM_METINLERI.gunlukSinir(ayar.gunlukSinir), 'asistan_sinir');
  // Kapsam: deneme modunda seçilmiş tek şube; sınırlı üyede onun şubeleri; değilse bütün şubeler
  let kapsam: OturumKapsami = 'hepsi';
  if (ayar.deneme && ayar.denemeSubesi) {
    if (!(await deps.veri.dukkanlar()).some((d) => d.id === ayar.denemeSubesi)) return fail(409, OTURUM_METINLERI.denemeSubesi, 'asistan_sube');
    kapsam = [ayar.denemeSubesi];
  } else if (ben.kapsam) {
    const acik = (await deps.veri.dukkanlar()).filter((d) => kapsamda(ben.kapsam, d.id)).map((d) => d.id);
    if (!acik.length) return fail(403, UYE_SUBESIZ.error, UYE_SUBESIZ.code);
    kapsam = acik;
  }

  let signedUrl: string;
  try {
    signedUrl = await imzaliAdres(deps.fetch ?? fetch, env.ELEVENLABS_API_KEY!.trim(), env.ELEVENLABS_POS_AGENT_ID!.trim());
  } catch (e) {
    // ElevenLabs'in yanıtı ve anahtar günlüğe de yanıta da yazılmaz: yalnız hata türü
    uyar('imzali-adres', { hata: e instanceof Error ? e.name : 'hata' });
    return fail(502, OTURUM_METINLERI.elevenlabs, 'asistan_elevenlabs');
  }
  // Günlük sınır imzalı adres alındıktan sonra sayılır (ElevenLabs düşerse hak yanmaz); yarışta aşan istek reddedilir
  if ((await say(deps.redis, gunKey(tarih, uid), 2 * 86_400)) > ayar.gunlukSinir) return fail(429, OTURUM_METINLERI.gunlukSinir(ayar.gunlukSinir), 'asistan_sinir');
  const { belirtec, yuk } = belirtecUret({ uid, rol: ben.rol, kapsam, kanal }, anahtar, nowMs);
  const oturumKimligi = randomBytes(18).toString('base64url');
  // Belirtecin kişisi: e-posta yalnız Redis'te (ElevenLabs'e gitmez); belirteçle aynı ömür
  await deps.redis('SET', oturumKey(yuk.n), JSON.stringify({ e: ben.eposta, r: ben.rol, u: uid, k: oturumKimligi }), 'EX', Math.ceil(BELIRTEC_OMRU_MS / 1000));
  const isletmeAdi = (env.ASISTAN_ISLETME_ADI ?? '').trim().slice(0, 60) || GENEL_ISLETME_ADI;
  const body: OturumYaniti = {
    signedUrl,
    belirtec,
    oturumKimligi,
    kanal,
    isletmeAdi,
    bitis: new Date(yuk.exp).toISOString(),
    dinamikDegiskenler: { [OTURUM_DEGISKENI]: belirtec, isletme: isletmeAdi, kullanici_rolu: UYE_ROL_ETIKET[ben.rol], oturum_kimligi: oturumKimligi },
  };
  return json(body);
}

// ─── Kasa içi asistan (KEL-4) ────────────────────────────────────────────────

/** Kasa ajanının imzalı adresinin ömrü (ElevenLabs: 15 dakika içinde bağlanılmalı) */
export const KASA_ADRES_OMRU_MS = 15 * 60_000;
/** Şube başına dakikada en çok kasa oturumu */
export const KASA_DAKIKA_SINIRI = 10;

export const KASA_OTURUM_METINLERI = {
  kapali: 'Kasa asistanı kurulmadı (AsilPOS Uzaktan’da ElevenLabs anahtarı ya da asistanın ajanı yok)',
  govde: 'İstek okunamadı',
  hiz: 'Çok sık denendi; bir dakika sonra yeniden deneyin',
  gunluk: (n: number) => `Bugünkü asistan görüşmesi sınırı doldu (${n}). Yarın yeniden açılır`,
  elevenlabs: 'Asistan şu an başlatılamadı (ses hizmeti yanıt vermedi). Biraz sonra yeniden deneyin',
} as const;

/**
 * Kasa asistanının ortamı: ElevenLabs anahtarı ve Uzaktan'ın ajan kimliği (biçimli). Uzaktan'ın öbür değişkenleri (araç ve
 * oturum gizlisi, webhook) gerekmez: kasa görüşmesi Uzaktan'ın sunucu araçlarını kullanmaz ve kaydı buluta yazılmaz
 */
export function kasaOrtamiHazir(env: Readonly<Record<string, string | undefined>>): boolean {
  return ortamDurumu(env).ELEVENLABS_API_KEY && /^[A-Za-z0-9_-]{8,64}$/.test((env.ELEVENLABS_POS_AGENT_ID ?? '').trim());
}

const kasaGunKey = (tarih: string, sube: string) => `${REDIS_ONEKI}asistan:kasa-gun:${tarih}:${sube}`;
const kasaDakikaKey = (dk: number, sube: string) => `${REDIS_ONEKI}asistan:kasa-sayac:${dk}:${sube}`;

/**
 * Kasa içi asistanın oturumu: kasa sunucusu (server/routes/asistan.ts) kafe anahtarıyla imzalı ister, gövdede kişinin
 * rolü ve kasanın şube etiketi (ad, PIN ve e-posta gitmez). Sınırlar şubenin etiketiyle sayılır: şube anahtarıyla
 * imzalıysa başlıktaki şube, ortak anahtarla imzalıysa gövdedeki (imzalı; `subeEtiketi` biçiminde olmayan 400), ikisi de
 * yoksa `kafe`. Ortak anahtarı paylaşan şubeler böylece birbirinin sınırını doldurmaz. Günlük sınır imzalı adres
 * alındıktan sonra artar (ElevenLabs düşerse hak yanmaz)
 */
async function kasaOturumUcu(req: Request, url: URL, deps: AsistanDeps): Promise<Response> {
  const env = deps.env;
  if (!kasaOrtamiHazir(env) || !deps.kafe) return fail(404, KASA_OTURUM_METINLERI.kapali, 'asistan_kapali');
  const uyar = deps.uyar ?? ((neden, bilgi) => console.warn('[asistan kasa] ret', neden, bilgi ? JSON.stringify(bilgi) : ''));
  const raw = await govdeOku(req, 1024);
  if (raw === null) return fail(400, KASA_OTURUM_METINLERI.govde, 'bad_body');
  const kafe = deps.kafe(req, url, raw);
  if (kafe instanceof Response) return kafe;
  let rol: Role;
  let govdeSube: string | null;
  try {
    const v = JSON.parse(raw) as unknown;
    if (!isRecord(v) || typeof v.rol !== 'string' || !(ROLES as readonly string[]).includes(v.rol)) throw new Error('rol');
    rol = v.rol as Role;
    // Kasanın `subeEtiketi`'nin ürettiği biçim (büyük ASCII harf ve rakam, en çok 32); başka biçim Redis anahtarına girmez
    if (v.sube !== undefined && (typeof v.sube !== 'string' || subeEtiketi(v.sube) !== v.sube)) throw new Error('sube');
    govdeSube = typeof v.sube === 'string' ? v.sube : null;
  } catch {
    return fail(400, KASA_OTURUM_METINLERI.govde, 'bad_body');
  }
  const sube = kafe.sube ?? govdeSube ?? 'kafe';
  const nowMs = (deps.now ?? Date.now)();
  const tarih = isGunu(nowMs);
  if ((await say(deps.redis, kasaDakikaKey(Math.floor(nowMs / 60_000), sube), 120)) > KASA_DAKIKA_SINIRI) return fail(429, KASA_OTURUM_METINLERI.hiz, 'rate_limited', 'dakika');
  if (Number((await deps.redis('GET', kasaGunKey(tarih, sube))) ?? 0) >= KASA_GUNLUK_GORUSME) return fail(429, KASA_OTURUM_METINLERI.gunluk(KASA_GUNLUK_GORUSME), 'asistan_sinir');
  let signedUrl: string;
  try {
    signedUrl = await imzaliAdres(deps.fetch ?? fetch, env.ELEVENLABS_API_KEY!.trim(), env.ELEVENLABS_POS_AGENT_ID!.trim());
  } catch (e) {
    uyar('imzali-adres', { hata: e instanceof Error ? e.name : 'hata' });
    return fail(502, KASA_OTURUM_METINLERI.elevenlabs, 'asistan_elevenlabs');
  }
  if ((await say(deps.redis, kasaGunKey(tarih, sube), 2 * 86_400)) > KASA_GUNLUK_GORUSME) return fail(429, KASA_OTURUM_METINLERI.gunluk(KASA_GUNLUK_GORUSME), 'asistan_sinir');
  const isletme = (env.ASISTAN_ISLETME_ADI ?? '').trim().slice(0, 60) || GENEL_ISLETME_ADI;
  const body: KasaAsistanOturumu = {
    signedUrl,
    bitis: new Date(nowMs + KASA_ADRES_OMRU_MS).toISOString(),
    // Ajan ortak: Uzaktan araçlarının başlık değişkeni (belirteç değil) ve webhook'un kasa görüşmesini atlaması için kaynak
    dinamikDegiskenler: { isletme, kullanici_rolu: ROLE_LABELS[rol], ...KASA_SABIT_DEGISKENLER },
  };
  return json(body);
}

// ─── Araç ────────────────────────────────────────────────────────────────────

/** Belirtecin oturum kaydı (oturum ucu yazar): e-posta, rol, opak kimlik; bozuksa null */
function oturumKaydi(raw: unknown): { e: string; r: unknown; u: unknown } | null {
  if (typeof raw !== 'string') return null;
  try {
    const v = JSON.parse(raw) as unknown;
    return isRecord(v) && typeof v.e === 'string' ? { e: v.e, r: v.r, u: v.u } : null;
  } catch {
    return null;
  }
}

/**
 * Araç kapısı. Sıra: ortam; `X-Agent-Secret` (sabit süreli); `X-Asistan-Oturum` belirteci (imza, süre, biçim); araç var
 * mı; ayar açık mı ve deneme kuralı (rol, kapsam); oturum kaydı belirteçle aynı mı; üye Redis'ten TAZE okunur, hâlâ var ve
 * rolü aynı mı, hangi şubeleri görür (sınırlı üyede veri onlara süzülür); aracın rol izni; kişi + araç başına dakikada `ARAC_SINIRI`; gövde aracın zod şemasından geçer; istenen
 * şube kapsamda mı. Biri tutmazsa 403 ve "bu işlem için yetkin yok": hangi denetimin düştüğü yanıtta söylenmez, sunucu
 * günlüğüne yalnız kısa neden yazılır. Geçen her çağrı asistan günlüğüne kısa satır yazar (araç, dönem, üye; değer yok)
 */
async function aracUcu(req: Request, ad: string, deps: AsistanDeps): Promise<Response> {
  const env = deps.env;
  // Ortam tam değilse: Redis'e gidilmez, gövde okunmaz
  if (!ortamHazir(env)) return yasak();
  const uyar = deps.uyar ?? ((neden, bilgi) => console.warn('[asistan araç] ret', neden, bilgi ? JSON.stringify(bilgi) : ''));
  const reddet = (neden: string, bilgi: Record<string, string | number | null> = {}) => {
    uyar(neden, { arac: ad, ...bilgi });
    return yasak();
  };
  const gizli = req.headers.get('x-agent-secret');
  if (!gizli || !sabitSureliEsit(gizli, env.AGENT_TOOL_SECRET!.trim())) return reddet('gizli-deger');
  const nowMs = (deps.now ?? Date.now)();
  const yuk = belirtecDogrula(req.headers.get('x-asistan-oturum'), env.AGENT_SESSION_SECRET, nowMs);
  if (!yuk) return reddet('belirtec');
  const arac = aracBul(ad);
  if (!arac) return reddet('arac-yok');

  const [rawAyar, rawOturum] = ((await deps.redis('MGET', ayarKey, oturumKey(yuk.n))) as unknown[] | null) ?? [];
  const ayar = ayarOku(rawAyar);
  if (!ayar.acik) return reddet('ayar-kapali');
  // Ayarın ikinci kilidi: deneme sonradan açıldıysa ya da şubesi değiştiyse eski belirteç genişlemez
  if (ayar.deneme && yuk.rol !== 'sahip') return reddet('deneme-rol');
  if (ayar.deneme && ayar.denemeSubesi && (yuk.kapsam === 'hepsi' || yuk.kapsam.some((s) => s !== ayar.denemeSubesi))) return reddet('deneme-kapsam');
  const kayit = oturumKaydi(rawOturum);
  if (!kayit || kayit.u !== yuk.uid || kayit.r !== yuk.rol) return reddet('oturum-kaydi');
  const uye = await deps.uye(kayit.e);
  if (!uye || uye.rol !== yuk.rol) return reddet('uye', { rol: uye?.rol ?? 'yok' });
  const rol = uye.rol;
  // Üyenin şubeleri de taze: görüşme sürerken daraltılan üye yeni kümesiyle sürer, belirteç kümeyi genişletmez
  const kume = uye.kapsam?.filter((id) => yuk.kapsam === 'hepsi' || yuk.kapsam.includes(id)) ?? null;
  if (kume && !kume.length) return reddet('uye-subesiz');
  if (!arac.roller.includes(rol)) return reddet('rol', { rol });
  if ((await say(deps.redis, aracSayacKey(Math.floor(nowMs / 60_000), yuk.uid, arac.name), 120)) > ARAC_SINIRI) return reddet('hiz-siniri');

  const raw = await govdeOku(req, ARAC_GOVDE_EN_UZUN);
  if (raw === null) return reddet('govde');
  let girdi: unknown;
  try {
    girdi = raw.trim() ? JSON.parse(raw) : {};
  } catch {
    return reddet('govde');
  }
  const parsed = arac.inputSchema.safeParse(girdi ?? {});
  if (!parsed.success) return reddet('sema');
  const args = parsed.data as Record<string, unknown>;

  try {
    const sonuc = await sureli(arac.run(args, kume ? { veri: kapsamliVeri(deps.veri, kume), kapsam: 'hepsi' } : { veri: deps.veri, kapsam: yuk.kapsam }), ARAC_SURESI_MS);
    try {
      await deps.redis('LPUSH', GUNLUK_KEY, JSON.stringify({ at: nowMs, arac: arac.name, donem: donemEtiketi(args), uye: kayit.e, rol, kanal: yuk.kanal, ...(sonuc.tamam ? {} : { sonuc: 'yanit-yok' }) }));
      await deps.redis('LTRIM', GUNLUK_KEY, 0, GUNLUK_EN_COK - 1);
      await deps.redis('EXPIRE', GUNLUK_KEY, KAYIT_OMRU_S);
    } catch {
      // Günlük yazılamadı: araç yanıtı yine döner
    }
    if (!sonuc.tamam) return json({ tamam: false, hata: sonuc.hata, ...(sonuc.adaylar?.length ? { adaylar: sonuc.adaylar, not: 'Kullanıcıya hangisini kastettiğini sor, tahmin etme.' } : {}) });
    let veri = guvenliCikti(sonuc.veri);
    if (JSON.stringify(veri).length > CIKTI_EN_UZUN) veri = { not: 'Yanıt çok uzun; daha dar bir dönem ya da daha az satır isteyin.' };
    return json({ tamam: true, arac: arac.name, veri });
  } catch (e) {
    if (e instanceof KapsamDisi) return reddet('sube');
    if (e instanceof SureDoldu) return json({ tamam: false, hata: 'Rapor zamanında yanıt vermedi; daha dar bir dönem deneyin.' }, 504);
    uyar('arac-hatasi', { hata: e instanceof Error ? e.name : 'hata' });
    return json({ tamam: false, hata: 'Rapor şu an okunamadı; biraz sonra yeniden deneyin.' }, 500);
  }
}

// ─── Webhook ─────────────────────────────────────────────────────────────────

const nesne = (v: unknown): Record<string, unknown> | null => (isRecord(v) ? v : null);
const sayi = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const kisaMetin = (v: unknown, max: number): string | null => (typeof v === 'string' && v.trim() ? v.replace(/[\u0000-\u001F\u007F]/g, ' ').trim().slice(0, max) : null);
const ARAC_ADI = /^[A-Za-z0-9_.-]{1,64}$/;
/** Sunucudaki rapor araçlarından biri mi (`aracBul`); ekran araçları (`sayfa_ac`, `tukendi_taslagi`…) rapor değildir */
const raporAraciMi = (ad: unknown): ad is string => typeof ad === 'string' && ARAC_ADI.test(ad) && aracBul(ad) !== null;

/**
 * Dökümdeki araç sonucu raporu getirmedi mi: ElevenLabs'in hata saydığı yanıt (`is_error`: 403, 500, 504), engellediği
 * (`is_blocked`) ya da çağırmadığı (`tool_has_been_called: false`) araç, ya da araç ucunun 200 ile döndürdüğü
 * `tamam: false` (rapor okunamadı, kasadan veri yok, hangi şube sorusu; `result_value`, yanıt gövdesinin metni). Kırpılmış
 * gövde JSON olarak açılmazsa başına bakılır (ucun yanıtı `{"tamam":…` ile başlar)
 */
const raporGelmedi = (r: Record<string, unknown> | null): boolean => {
  if (!r) return false;
  if (r.is_error === true || r.is_blocked === true || r.tool_has_been_called === false) return true;
  const v = r.result_value;
  if (typeof v !== 'string') return nesne(v)?.tamam === false;
  try {
    return nesne(JSON.parse(v))?.tamam === false;
  } catch {
    return /^\s*\{\s*"tamam"\s*:\s*false\b/.test(v);
  }
};

/**
 * Saklanan görüşme özeti: tarih, süre, okunan raporların sayısı ve adları, durum, hata, kanal ve ElevenLabs'in özet metni
 * (kırpılmış). Yalnız rapor getiren rapor aracı çağrısı sayılır: ekran araçları (taslak, sayfa açma) ve raporu getirmeyen
 * çağrı (`raporGelmedi`: reddedilen 403, zaman aşımı, engellenen ya da çağrılmayan araç, `tamam: false`; sonuç çağrıya
 * `request_id` ile eşlenir) rapor okunmuş sayılmaz. Sonucu dökümde olmayan çağrı, ElevenLabs onu çağrılmadı
 * (`tool_has_been_called: false`) diye yazmadıysa sayılır; sonucu olan çağrıda sonuç kazanır. Döküm, ses, dinamik
 * değişkenler ve başlatma verisi AsilPOS'ta SAKLANMAZ; metinde `secret__…` ya da belirtece benzeyen dize geçerse "[gizli]" olur
 */
export function gorusmeOzeti(data: Record<string, unknown>, now: number) {
  const meta = nesne(data.metadata) ?? {};
  const analiz = nesne(data.analysis) ?? {};
  const turlar = (Array.isArray(data.transcript) ? data.transcript.slice(0, 400) : []).map(nesne);
  const liste = (t: Record<string, unknown> | null, alan: 'tool_calls' | 'tool_results') => {
    const v = t?.[alan];
    return Array.isArray(v) ? v.map(nesne) : [];
  };
  // Sonucu gelen ve raporu getirmeyen çağrılar (sonuç, çağrıdan sonraki turda da gelebilir)
  const sonuclu = new Set<string>();
  const hatali = new Set<string>();
  for (const t of turlar) {
    for (const r of liste(t, 'tool_results')) {
      if (typeof r?.request_id !== 'string') continue;
      sonuclu.add(r.request_id);
      if (raporGelmedi(r)) hatali.add(r.request_id);
    }
  }
  const aracAdlari: string[] = [];
  let aracSayisi = 0;
  for (const t of turlar) {
    for (const c of liste(t, 'tool_calls')) {
      const ad = c?.tool_name;
      const istek = typeof c?.request_id === 'string' ? c.request_id : null;
      if (!raporAraciMi(ad) || (istek !== null && hatali.has(istek))) continue;
      // Sonucu yok ve ElevenLabs çağrılmadı diyor (söz kesildi, görüşme araç çalışmadan bitti)
      if (c?.tool_has_been_called === false && !(istek !== null && sonuclu.has(istek))) continue;
      aracSayisi++;
      if (aracAdlari.length < 50) aracAdlari.push(ad);
    }
  }
  const err = nesne(meta.error);
  const durum = kisaMetin(data.status, 40);
  const ozet = kisaMetin(analiz.transcript_summary, 1000);
  const oturum = nesne(nesne(data.conversation_initiation_client_data)?.dynamic_variables)?.oturum_kimligi;
  const bas = sayi(meta.start_time_unix_secs);
  return {
    at: now,
    baslangic: bas !== null ? bas * 1000 : null,
    sureSn: sayi(meta.call_duration_secs),
    aracSayisi,
    aracAdlari,
    durum,
    hata: err ? kisaMetin(err.reason, 300) || 'hata' : durum === 'failed' ? (kisaMetin(meta.termination_reason, 300) ?? 'hata') : null,
    kanal: typeof meta.text_only === 'boolean' ? (meta.text_only ? 'yazili' : 'sesli') : null,
    ozet: ozet ? ozet.replace(/secret__[\w-]*/gi, '[gizli]').replace(/[A-Za-z0-9_-]{40,}\.[A-Za-z0-9_-]{43}/g, '[gizli]') : null,
    oturum: typeof oturum === 'string' && /^[A-Za-z0-9_-]{16,64}$/.test(oturum) ? oturum : null,
  };
}

/**
 * Sıra: ortam tam değilse 401 (gövde okunmaz, Redis'e gidilmez); imza başlığı yoksa 401; ham gövde (en çok
 * WEBHOOK_GOVDE_EN_UZUN); imza ve zaman damgası (30 dakikadan eski 401); yalnız `post_call_transcription` ve yalnız
 * ELEVENLABS_POS_AGENT_ID'nin olayı (telefon ajanının müşteri görüşmeleri ASLA saklanmaz); aynı ajanla yapılan kasa içi
 * görüşme (`kaynak` dinamik değişkeni `kasa`) saklanmaz; asistan kapalıysa saklanmaz;
 * `conversation_id` ile tekilleşir (SET NX). Yanıt hızlı 200; kayıt yazılamazsa 500 (ElevenLabs yeniden dener)
 */
async function webhookUcu(req: Request, deps: AsistanDeps): Promise<Response> {
  const env = deps.env;
  if (!ortamHazir(env)) return imzaHatasi();
  const uyar = deps.uyar ?? ((neden, bilgi) => console.warn('[asistan webhook]', neden, bilgi ? JSON.stringify(bilgi) : ''));
  const baslik = req.headers.get('elevenlabs-signature');
  if (!baslik) {
    uyar('imza-yok');
    return imzaHatasi();
  }
  const ham = await govdeOku(req, WEBHOOK_GOVDE_EN_UZUN);
  if (ham === null) return json({ error: 'govde' }, 413);
  const nowMs = (deps.now ?? Date.now)();
  if (!webhookImzasiTutar(ham, baslik, env.ELEVENLABS_WEBHOOK_SECRET!.trim(), nowMs)) {
    uyar('imza');
    return imzaHatasi();
  }
  let olay: Record<string, unknown> | null;
  try {
    olay = nesne(JSON.parse(ham));
  } catch {
    olay = null;
  }
  if (!olay || olay.type !== 'post_call_transcription') return json({ tamam: true, islendi: false });
  const data = nesne(olay.data);
  const id = data?.conversation_id;
  if (!data || typeof id !== 'string' || !id.trim() || id.length > 200) return json({ tamam: true, islendi: false });
  if (data.agent_id !== env.ELEVENLABS_POS_AGENT_ID!.trim()) {
    uyar('baska-ajan');
    return json({ tamam: true, islendi: false });
  }
  // Kasa içi asistanın görüşmesi (aynı ajan): kasada kalır, Uzaktan'ın geçmişine yazılmaz
  if (nesne(nesne(data.conversation_initiation_client_data)?.dynamic_variables)?.[KAYNAK_DEGISKENI] === KASA_KAYNAGI) return json({ tamam: true, islendi: false });
  try {
    if (!ayarOku(await deps.redis('GET', ayarKey)).acik) return json({ tamam: true, islendi: false });
    const key = gorusmeKey(id);
    const yeni = (await deps.redis('SET', key, JSON.stringify(gorusmeOzeti(data, nowMs)), 'NX', 'EX', KAYIT_OMRU_S)) === 'OK';
    if (yeni) {
      await deps.redis('LPUSH', GORUSMELER_KEY, key);
      await deps.redis('LTRIM', GORUSMELER_KEY, 0, GORUSME_EN_COK - 1);
      await deps.redis('EXPIRE', GORUSMELER_KEY, KAYIT_OMRU_S);
    }
    return json({ tamam: true, islendi: true, yeni });
  } catch (e) {
    uyar('kayit', { hata: e instanceof Error ? e.name : 'hata' });
    return json({ error: 'kayit' }, 500);
  }
}
