/**
 * AsilPOS Uzaktan (Vercel işlevi). Kafedeki AsilPOS sunucusu canlı özetini imzalı olarak buraya iter
 * (server/sync/cloud.ts); patron parolasıyla giren tarayıcı aynı arayüzü salt okunur görür. Kasa yerelde kalır.
 *
 * Ortam: ASILPOS_CLOUD_SECRET (kafedekiyle aynı, en az 32; isteğe bağlı şube başına ASILPOS_CLOUD_SECRET_<ŞUBE>,
 * api/_kafe.ts; anahtar değişiminde önceki değerleri ASILPOS_CLOUD_SECRET_ONCEKI ve ASILPOS_CLOUD_SECRET_<ŞUBE>_ONCEKI,
 * docs/07-UZAKTAN-ERISIM.md §7), ASILPOS_UZAKTAN_PAROLA (en az 10), Upstash Redis
 * (KV_REST_API_URL + KV_REST_API_TOKEN ya da UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN).
 * Yemeksepeti aktarıcısı (`/api/yemeksepeti/*`, aşağıda): YEMEKSEPETI_PLUGIN_SECRET (Delivery Hero'nun JWT anahtarı),
 * isteğe bağlı YEMEKSEPETI_<ŞUBE>_REMOTE_ID (ve eski öneksiz YEMEKSEPETI_REMOTE_ID; yalnız bu restoranların
 * siparişleri, her restoranın kendi gelen kutusu). Getir aktarıcısı (`/api/getir/*`):
 * GETIR_WEBHOOK_SECRET (bizim ürettiğimiz, Getir'e x-api-key olarak verilen anahtar, en az 16, öteki anahtarlardan
 * ayrı), isteğe bağlı GETIR_<ŞUBE>_RESTAURANT_ID (ve eski öneksiz GETIR_RESTAURANT_ID; Yemeksepeti'ndeki gibi).
 * Uzaktan yönetim (`/api/kontrol/*`, api/_kontrol.ts; docs/UZAKTAN-YONETIM.md): sahip ve panele eklediği yönetici
 * kasaya değişiklik gönderir; komut kuyruğa girer, kasa Merkez nabzıyla alır. Görünümün geri kalanı salt okunurdur.
 * Kasa Asistanı (`/api/asistan-ses/*`, api/_asistan.ts; docs/ASISTAN-SES.md): ELEVENLABS_API_KEY, ELEVENLABS_POS_AGENT_ID,
 * AGENT_TOOL_SECRET, AGENT_SESSION_SECRET ve ELEVENLABS_WEBHOOK_SECRET tanımlı değilse kapalıdır; yalnız okur. Kasa içi
 * asistanın oturumu (`asistan-ses/kasa-oturum`, kafe anahtarıyla imzalı) ve ajanının kurulumu (`asistan-ses/kasa-kurulum`,
 * yalnız sahip) yalnız ELEVENLABS_API_KEY ister.
 * Kendi içinde: Vercel her dosyayı ayrı derler, göreli içe aktarma çalışma anında kırılabilir. İmza kuralı
 * server/lib/signature.ts ile aynı (tests/cloud-api.test.ts denetler). Ayrıntı: docs/07-UZAKTAN-ERISIM.md
 */
import { createHash, createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { bildirim, broadcast } from './_bildirim.js';
import { yedek } from './_yedek.js';
import { etkinSabit, kurulumKimligi, merkez, type MerkezDeps, type Release, requestUpdateNowFor, withdrawLinkedUpdate } from './_merkez.js';
import { kipListesi, kipSeviyesi } from '../shared/menu-kipi-uyumu.js';
import { profilSeviyesi } from '../shared/profil.js';
import { sabitlemeOku, type SurumListesi, surumListesiOku } from '../shared/surum-donusu.js';
import { gerideKalma } from '../shared/surum-geride.js';
import { DAVET_BETIGI, davetGecerli, davetKey, davetOzeti, davetRolu, EPOSTA_RE, KAYIT_DENEME, kayitCakisti, kayitDegistir, kontrol, type KontrolDeps, type KontrolOturumu, normalizeDavet, normalizeEposta, uyeGecmisi, type UyeKaydi, uyeKey } from './_kontrol.js';
import { gunzipSync, gzipSync } from 'node:zlib';
import type { RemoteDayExtra, RemoteDayReport, RemoteReportPush } from '../shared/remote-reports';
import { fillHistory, type HistoryDay, historyFlag, historyKey, type HistoryMonthProducts, type HistoryProducts, historyProductsBlock, type HistoryProductsBlock, historyProductsShown, historyReport, historySpan, historyStatsDay, mergeHistoryStats, readHistory, readHistoryStore, validPushedMonth, validPushedProducts } from '../shared/gecmis.js';
import type { PatronStats } from '../shared/today-stats';
import { type CheckRow, crossPayIn, type ItemListRow, mergeChecks, mergeOdenmez, mergePlatforms, mergeRows, prepFrom, reportStatsDates, type StatsDayReport, type StatsPatron, statsFromReports, sumOffDevice } from '../shared/remote-calc.js';
import { CSV_TYPES, type CsvBicim, csvBicimi, csvDili, type CsvType, csvRows, TR_CSV, toCsv } from '../shared/report-csv.js';
import { vergiAnahtari, vergiSirasi } from '../shared/vergi.js';
import { BAG_RED_KODU, CLOUD_KEYS, DUKKAN_KANIT_BASLIGI, subeEtiketi, subeKeyName, subeKoduMu } from '../shared/baglanti.js';
import { eskiEnvAdi } from '../shared/pos-env.js';
import { REDIS_ONEKI } from '../shared/eski-adlar.js';
import { trustedCallback, YS_DURUMLARI, YS_REMOTE_ID, YS_RESTORAN_KODU, type YsSinama } from '../shared/yemeksepeti-mw.js';
import { cevir, type Dil, gecerliDil } from '../shared/dil/index.js';
import { gunuOku, type SubeGunu, subeGunu } from '../shared/gun-durumu.js';
import { subeDenemede, subeParasi, subeRakamlari, type SubeRakamlari, TUMU, type TumuSube, type TumuYaniti, tumuToplami } from '../shared/uzaktan-sube.js';
import type { ParaProfili } from '../shared/money.js';
import { anahtarBasligi, anahtarliSubeler, dukkanKanitiTutar, type Kafe, kafeAnahtarDegerleri, kafeAnahtari, kafeKimligi, kafeOncekiAnahtarlari, oncekiDurumu, ortakOncekiler, subeAnahtariVar, subeErisimi } from './_kafe.js';
import { MENU_ALAN_ONEKI, menuAlani, menuIsareti, menuIsaretiOku, menuSubesi } from './_menu-isareti.js';
import { PANEL_KIM, panelKasa } from './_panel-kasa.js';
import { paketAnahtarlari, uzaktanDegerleri } from './_paket-anahtar.js';
import { asistan } from './_asistan.js';
import { girisIkinciAdim, ikiAdim, ikiAdimAcik, SIFIRLA_ENV, sifirlanacaklar } from './_iki-adim.js';
import { ortamHazir } from './_asistan-belirtec.js';
import { type Kapsam, kapsamda, kapsamKapisi, kapsamOku, kumeyeSuz, UYE_SUBESIZ } from './_kapsam.js';

const SNAPSHOT_KEY = `${REDIS_ONEKI}snapshot`;
const TOKEN_HOURS = 12;
const LOGIN_LIMIT = 8;
const SKEW_S = 300;

type Json = Record<string, unknown>;
interface Snapshot {
  v: number;
  at: number;
  bootstrap: Json & { me?: unknown };
  patron: Json;
  floor: Json;
  kitchen: unknown[];
  board: Json;
  orders: Record<string, Json>;
}

/** Ortam değişkeni: `ASILPOS_X` verilince Vercel'de eski adla duran değer de okunur (shared/pos-env.ts) */
const env = (k: string) => (process.env[k] ?? '').trim() || (process.env[eskiEnvAdi(k) ?? ''] ?? '').trim();
const secret = () => env('ASILPOS_CLOUD_SECRET');
/**
 * Oturum jetonu kafe anahtarıyla imzalı: anahtar değişiminde (önceki değer ASILPOS_CLOUD_SECRET_ONCEKI ya da eski adıyla
 * tanımlıyken) eski anahtarla verilmiş jeton da tutar, sahibin telefonu oturumdan düşmez. Yeni jeton hep şimdiki anahtarla
 */
const jetonAnahtarlari = () => [secret(), ...ortakOncekiler(secret())].filter((k) => k.length >= 32);
const jetonTutar = (auth: string) => jetonAnahtarlari().some((k) => tokenValid(k, auth));
const uyeJetonuTutar = (auth: string, hash: string) => jetonAnahtarlari().some((k) => memberTokenValid(k, auth, hash));
const json = (body: unknown, status = 200, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...extra } });
/** `kural`: kodun çeşidi; arayüz iletiyi kendi dilinde ondan kurar (`hata.<kod>.<kural>`) */
const fail = (status: number, error: string, code: string, kural?: string) => json({ error, code, ...(kural ? { kural } : {}) }, status);

// ─── İmza (server/lib/signature.ts ile aynı kural) ───────────────────────────

export function canonicalQuery(params: URLSearchParams): string {
  return [...params.entries()]
    .sort(([ak, av], [bk, bv]) => (ak < bk ? -1 : ak > bk ? 1 : av < bv ? -1 : av > bv ? 1 : 0))
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join('&');
}

export function signFor(key: string, timestamp: number, method: string, url: URL, body: string): string {
  const canonical = [String(timestamp), method.toUpperCase(), url.pathname, canonicalQuery(url.searchParams), createHash('sha256').update(body, 'utf8').digest('hex')].join('\n');
  return createHmac('sha256', key).update(canonical).digest('hex');
}

const sameText = (a: string, b: string) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

export function verifyPush(key: string, req: { method: string; headers: Headers }, url: URL, body: string, nowMs = Date.now()): boolean {
  const ts = Number(req.headers.get('x-laf-timestamp'));
  const sig = req.headers.get('x-laf-signature') ?? '';
  if (!Number.isFinite(ts) || Math.abs(nowMs / 1000 - ts) > SKEW_S || !sig.startsWith('v1=')) return false;
  return sameText(sig.slice(3), signFor(key, ts, req.method, url, body));
}

/**
 * İstemcinin istediği asıl adres. vercel.json bütün /api/* isteklerini bu işleve yollar ve yolu ?yol= ile taşır;
 * imza asıl yola göre hesaplandığı için adres geri kurulur.
 */
export function originalUrl(raw: string): URL {
  const u = new URL(raw);
  const yol = u.searchParams.get('yol');
  if (yol == null) return u;
  u.searchParams.delete('yol');
  u.pathname = `/api/${yol.replace(/^\/+/, '')}`;
  return u;
}

// ─── Oturum belirteci: süre.nonce.imza ───────────────────────────────────────

/**
 * İmzaya parolanın özeti ve görünümün kipi de girer: parola değişince ya da parola zorunlu olunca (ya da kalkınca)
 * bütün uzaktan oturumlar düşer. Parolasız görünümde herkese verilen jeton, parola açılınca yönetici oturumu olmaz
 */
const passwordTag = () => createHash('sha256').update(`uzaktan-parola:${passwordRequired() ? 'gerekli' : 'acik'}:${env('ASILPOS_UZAKTAN_PAROLA')}`).digest('hex').slice(0, 16);

export function issueToken(key: string, nowMs = Date.now()): string {
  const exp = Math.floor(nowMs / 1000) + TOKEN_HOURS * 3600;
  const body = `${exp}.${randomBytes(9).toString('base64url')}`;
  return `${body}.${createHmac('sha256', key).update(`uzaktan:${passwordTag()}:${body}`).digest('base64url')}`;
}

export function tokenValid(key: string, token: string, nowMs = Date.now()): boolean {
  const [exp, nonce, sig] = token.split('.');
  if (!exp || !nonce || !sig || Number(exp) * 1000 < nowMs) return false;
  return sameText(sig, createHmac('sha256', key).update(`uzaktan:${passwordTag()}:${exp}.${nonce}`).digest('base64url'));
}

// ─── Üyelik: e-posta ve parola ───────────────────────────────────────────────

/** Üye oturumu 30 gün: patron telefonda her gün yeniden parola yazmaz; parola değişince hepsi düşer */
const MEMBER_DAYS = 30;
const normalizeEmail = normalizeEposta;
/**
 * Sahip e-postaları (ASILPOS_UYE_EPOSTA, virgülle). Tanımlıysa "Üye girişi" e-posta ve parolayla çalışır ve gerçek veri
 * yalnız üyeye açılır. Parola ortam değişkeninde durmaz: üye ilk girişte kendisi belirler, Redis'te yalnız özeti
 * (scrypt) saklanır. İlk girişte davet kodu (ASILPOS_UYE_DAVET, en az 8) istenir: e-postayı bilen başkası üyeliği
 * sahipten önce açamaz. Kod tanımlı değilse üyelik açılmaz.
 *
 * Sahip panelden başkalarını da ekler (Uzaktan yönetim › Panel erişimi, api/_kontrol.ts): yönetici ya da yalnız görür.
 * Eklenen kişi ilk girişte kendisine verilen kişisel davet kodunu yazar; rolü üye kaydında durur. Ortamdaki e-posta
 * her zaman sahiptir, panelden değişmez.
 */
export const memberEmails = () => [...new Set(env('ASILPOS_UYE_EPOSTA').split(',').map(normalizeEmail).filter((e) => EPOSTA_RE.test(e)))];
const memberKey = uyeKey;
const inviteCode = () => env('ASILPOS_UYE_DAVET');
/** Davet kodu büyük-küçük harf, boşluk ve tireye bakmadan karşılaştırılır (telefonda elle yazılır) */
const normalizeInvite = normalizeDavet;
/** Davet yokken karşılaştırılan sahte özet: davetli olmayan e-postada da aynı karşılaştırma yapılır */
const NO_INVITE = davetOzeti('davet-yok');

export function hashPassword(password: string, salt: Buffer = randomBytes(16)): string {
  return `s1$${salt.toString('base64url')}$${scryptSync(password, salt, 32, { N: 16384, r: 8, p: 1 }).toString('base64url')}`;
}

/** Üye yokken karşılaştırılan sahte özet: bir kez (ilk gerektiğinde) hesaplanır, sonra her yol tek scrypt yapar */
let dummy: string | null = null;
export const dummyHash = () => (dummy ??= hashPassword('yok', Buffer.alloc(16)));

export function passwordMatches(stored: string, given: string): boolean {
  const [kind, salt] = stored.split('$');
  if (kind !== 's1' || !salt) return false;
  return sameText(stored, hashPassword(given, Buffer.from(salt, 'base64url')));
}

/** Üye belirteci: süre.nonce~eposta.imza; imzaya parola özeti girer (parola değişince düşer) */
const memberSig = (key: string, hash: string, body: string) =>
  createHmac('sha256', key).update(`uye:${createHash('sha256').update(hash).digest('hex').slice(0, 16)}:${body}`).digest('base64url');

export function issueMemberToken(key: string, email: string, hash: string, nowMs = Date.now()): string {
  const exp = Math.floor(nowMs / 1000) + MEMBER_DAYS * 86400;
  const body = `${exp}.${randomBytes(9).toString('base64url')}~${Buffer.from(email).toString('base64url')}`;
  return `${body}.${memberSig(key, hash, body)}`;
}

/** Belirteç üye belirteciyse e-postası (imza ayrıca doğrulanır) */
export function memberTokenEmail(token: string): string | null {
  const mark = (token.split('.')[1] ?? '').split('~')[1];
  return mark ? normalizeEmail(Buffer.from(mark, 'base64url').toString('utf8')) : null;
}

export function memberTokenValid(key: string, token: string, hash: string, nowMs = Date.now()): boolean {
  const [exp, nonce, sig] = token.split('.');
  if (!exp || !nonce || !sig || Number(exp) * 1000 < nowMs) return false;
  return sameText(sig, memberSig(key, hash, `${exp}.${nonce}`));
}

// ─── Upstash Redis (REST) ────────────────────────────────────────────────────

async function redis(...cmd: (string | number)[]): Promise<unknown> {
  const url = env('KV_REST_API_URL') || env('UPSTASH_REDIS_REST_URL');
  const token = env('KV_REST_API_TOKEN') || env('UPSTASH_REDIS_REST_TOKEN');
  if (!url || !token) throw new Error('redis_missing');
  const res = await fetch(url, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify(cmd) });
  const out = (await res.json()) as { result?: unknown; error?: string };
  if (!res.ok || out.error) throw new Error(out.error ?? `redis ${res.status}`);
  return out.result;
}

/** Üye kaydı: parolanın özeti (hashPassword), açılış anı; `rol` yalnız panelden davet edilende (api/_kontrol.ts) */
type Member = UyeKaydi;

/** Redis'teki üye kaydı; yoksa ya da bozuksa null */
const uyeCoz = (raw: unknown): Member | null => {
  try {
    return typeof raw === 'string' && raw ? (JSON.parse(raw) as Member) : null;
  } catch {
    return null;
  }
};

/** Hesabın ekran dili; seçilmediyse ya da bu derleme tanımıyorsa null */
const uyeninDili = (kayit: Member | null): Dil | null => (gecerliDil(kayit?.dil) ? kayit.dil : null);

/**
 * Üye kaydı; sahibin oturum denetiminde bir dakika bellekte tutulur (sayfa 10 sn'de bir yenilenir, her istekte Redis'e
 * gidilmez). Panelden eklenen üyenin kaydı her istekte taze okunur (`fresh`): sahip rolünü ya da şubelerini değiştirdiği,
 * erişimini kaldırdığı an bütün örneklerde geçerlidir
 */
const memberCache = new Map<string, { at: number; value: Member | null }>();
async function member(email: string, fresh = false): Promise<Member | null> {
  const hit = memberCache.get(email);
  if (!fresh && hit && Date.now() - hit.at < 60_000) return hit.value;
  const raw = (await redis('GET', memberKey(email))) as string | null;
  const value = uyeCoz(raw);
  // Uydurma jetonlardaki rastgele e-postalar belleği şişirmesin
  if (memberCache.size >= 1000) memberCache.clear();
  memberCache.set(email, { at: Date.now(), value });
  return value;
}

/**
 * Üyenin kendi işleminin (iki adımlı giriş) kaydı: rol, şubeler ve ekran dili o anki kayıttan alınır, araya yazım
 * girdiyse yeniden okunur. Sahip aynı anda daralttıysa üyenin yazımı eski kapsamı geri getirmez. Kayıt silinmişse yazılmaz.
 * Sıfırlamanın izi (`ts`) yeni olanıdır. `okunan` verilirse sır o günden beri değişmediyse yazılır (girişte sırrın şimdiki
 * anahtarla yeniden yazılması): araya sıfırlama girdiyse yapılacak iş kalmamıştır
 */
async function uyeKendiYazar(email: string, kayit: Member, okunan?: string): Promise<boolean> {
  for (let i = 0; i < KAYIT_DENEME; i++) {
    const raw = await redis('GET', memberKey(email));
    const simdi = uyeCoz(raw);
    if (!simdi || (okunan !== undefined && simdi.t !== okunan)) return false;
    const ts = (simdi.ts?.at ?? 0) > (kayit.ts?.at ?? 0) ? simdi.ts : kayit.ts;
    if (await kayitDegistir(redis, memberKey(email), raw, { ...kayit, rol: simdi.rol, subeler: simdi.subeler, dil: simdi.dil, ts })) return true;
  }
  return false;
}

/** Üyenin rolü: ortamdaki e-posta sahip; panelden eklenenin rolü kaydında; ikisi de değilse üye değil (null) */
const memberRole = (email: string, record: Member | null, members: string[]) => (!record ? null : members.includes(email) ? ('sahip' as const) : davetRolu(record.rol));

/** Üyeliklerden biri açılmış mı (kurulum durumu): bütün üye kayıtları tek MGET'te, önbellek tazelenir */
async function anyMember(emails: string[]): Promise<boolean> {
  if (!emails.length) return false;
  const raws = ((await redis('MGET', ...emails.map(memberKey))) as (string | null)[] | null) ?? [];
  let found = false;
  emails.forEach((email, i) => {
    let value: Member | null = null;
    try {
      value = raws[i] ? (JSON.parse(raws[i]!) as Member) : null;
    } catch {
      value = null;
    }
    memberCache.set(email, { at: Date.now(), value });
    found ||= !!value;
  });
  return found;
}

/** Güncelleme kanalının son derlemesi (aynı sitenin statik surum.json'u); bir dakika bellekte */
let releaseCache: { at: number; value: Release | null } | null = null;
async function latestRelease(origin: string): Promise<Release | null> {
  if (releaseCache && Date.now() - releaseCache.at < 60_000) return releaseCache.value;
  let value: Release | null = null;
  try {
    const res = await fetch(`${origin}/guncelleme/surum.json`, { signal: AbortSignal.timeout(5000) });
    const m = res.ok ? ((await res.json()) as { version?: unknown; build?: unknown; date?: unknown; not?: unknown; menuKipleri?: unknown; menuKipSeviyesi?: unknown; profilSeviyesi?: unknown }) : null;
    if (m && typeof m.version === 'string' && Number.isInteger(m.build)) {
      // `menuKipleri`: derlemenin bildiği menü kipleri (MO-51a); alan yoksa null. `menuKipSeviyesi`: kip yetenek
      // seviyesi; alan yoksa 0. `profilSeviyesi`: profil yetenek seviyesi (KP-4); alan yoksa 0, profili varsayılan
      // olmayan kasaya gönderilmez
      value = {
        version: m.version,
        build: m.build as number,
        date: typeof m.date === 'string' ? m.date : '',
        not: typeof m.not === 'string' ? m.not.slice(0, 300) : null,
        menuKipleri: kipListesi(m.menuKipleri),
        menuKipSeviyesi: kipSeviyesi(m.menuKipSeviyesi),
        profilSeviyesi: profilSeviyesi(m.profilSeviyesi),
      };
    }
  } catch {
    value = null;
  }
  releaseCache = { at: Date.now(), value };
  return value;
}

/** Güncelleme kanalının sürüm listesi (GERİ1; aynı sitenin statik surumler.json'u); bir dakika bellekte */
let surumlerCache: { at: number; value: SurumListesi | null } | null = null;
async function surumListesiOf(origin: string): Promise<SurumListesi | null> {
  if (surumlerCache && Date.now() - surumlerCache.at < 60_000) return surumlerCache.value;
  let value: SurumListesi | null = null;
  try {
    const res = await fetch(`${origin}/guncelleme/surumler.json`, { signal: AbortSignal.timeout(5000) });
    value = res.ok ? surumListesiOku(await res.json()) : null;
  } catch {
    value = null;
  }
  surumlerCache = { at: Date.now(), value };
  return value;
}

/** Testler: kanalın önbelleğini boşaltır */
export function resetReleaseCache() {
  releaseCache = null;
  surumlerCache = null;
}

// ─── Dükkânlar: her kurulumun özeti ve raporları kendi anahtarında ──────────

/**
 * Dükkân kimliği kasanın Merkez kurulum kimliğidir (Merkez'e bağlı olmayan eski kasa: `default`). Kasa itmede
 * `x-laf-dukkan` başlığını gönderir; uzaktan görünüm seçili dükkânı aynı başlıkla ister. `default` özeti eski anahtarda
 * kalır (taşınmadan okunur); dükkânların son itme anı `${REDIS_ONEKI}dukkanlar`'da (JSON)
 */
export const SHOP_RE = /^[a-z0-9-]{1,40}$/;
/**
 * Kasanın yazdığı dükkân: kimlik kalıbına uyan ama "Tümü" olmayan (TUMU görünümün seçimidir, dükkân değil). Ortak anahtarı
 * bilen bir kasa `tumu` adında sahte bir dükkân açamasın
 */
const yazilabilir = (shop: string) => SHOP_RE.test(shop) && shop !== TUMU;
/** Bu sürümden önceki dükkân listesi (JSON, saatte bir yazılırdı): yalnız geçişte okunur, artık yazılmaz */
const SHOPS_KEY = `${REDIS_ONEKI}dukkanlar`;
export const snapshotKey = (shop: string) => (shop === REPORT_SHOP ? SNAPSHOT_KEY : `${SNAPSHOT_KEY}:${shop}`);
const shopHeader = (req: Request) => {
  const v = (req.headers.get('x-laf-dukkan') ?? '').trim();
  return SHOP_RE.test(v) ? v : null;
};

/**
 * Dükkânların özet sürümü: Redis hash'i, alan dükkân kimliği, değer küçük bir JSON. Uzaktan ekranın her yoklaması
 * yalnız bunu okur (HGETALL, tek komut): dükkân listesi, en son veri gönderen dükkân ve özetin sürümü aynı okumada.
 * Sürüm değişmediyse yanıt 304, büyük özet Redis'ten hiç okunmaz. Kasa itince yazılır (HSET; dükkânlar birbirinin
 * alanını ezmez). Ayrıntı: docs/07-UZAKTAN-ERISIM.md §4 "Upstash bütçesi"
 */
export const VERSIONS_KEY = `${REDIS_ONEKI}surum`;
export interface SnapVersion {
  /** Kasanın son itmesinin anı (nabız dahil): görünümün sürümü */
  at: number;
  /** Saklanan özetin içerik özeti (üç zaman damgası hariç): aynıysa özet yeniden yazılmaz */
  h?: string;
  /** Açılış verisinin içerik özeti: menü, masa planı, gün değişmedikçe bootstrap 304 */
  b?: string;
  /** Gün açık mı (bilgi; görünüm aralığını kendisi seçer) */
  o?: boolean;
  /** Açık iş gününün tarihi: uzaktaki raporların "bugün"ü (serveReports) */
  d?: string | null;
  /** Özetin son yazıldığı ya da süresinin uzatıldığı an (sunucu saati) */
  w?: number;
  /**
   * Patron panelinin üç rakamı (ciro, adisyon, açık hesap; shared/uzaktan-sube.ts): "Tümü" görünümü şubeleri büyük özeti
   * okumadan toplar. İtmede özetten çıkarılır, ek komut yok; bu sürümden önce yazılmış kayıtta yok (kasanın sonraki itmesi yazar)
   */
  s?: SubeRakamlari;
  /**
   * Şubenin gün durumu (shared/gun-durumu.ts: son sipariş, son gün sonu ve Z no, açık günün açılışı): "Tümü" ve Uzaktan
   * yönetim satırları. `s` gibi itmede özetten çıkarılır, ek komut yok; eski kasa alanları göndermez (parça yok), eski
   * kayıtta yok
   */
  g?: SubeGunu;
  /** Kasanın bildirdiği şube adı (açılış verisinin `branchName`'i, yoksa Merkez'deki adı): seçicide Merkez adı yoksa */
  a?: string | null;
  /**
   * Şubenin para biçimi, yalnız Türk lirasından farklıysa (KP-11; açılış verisinin `profil`'inden, shared/uzaktan-sube.ts
   * `subeParasi`): "Tümü" o şubeyi toplamaz. `s` gibi itmede özetten çıkarılır, ek komut ve ek anahtar yok; alanı olmayan
   * kayıt (kafe, eski sürüm) Türk lirasıdır
   */
  p?: ParaProfili;
  /** Kasa deneme modunda (`subeDenemede`): "Tümü"nün rozeti. `p` gibi itmede özetten çıkarılır; gerçek kullanımda alan yok */
  dn?: true;
}
interface Versions {
  map: Record<string, SnapVersion>;
  /** Geçmiş cirosu yüklenmiş dükkânlar: dükkân → yükleme anı (shared/gecmis.ts `historyFlag`) */
  gecmis?: Record<string, number>;
  /** Kayıt bu sürümden önceki biçimde (yalnız geçiş): sürüm yok, 304 yok, özet her istekte okunur */
  legacy: boolean;
  /** Geçişte eski kasanın özeti okunduysa (aynı istekte yeniden okunmaz) */
  snap?: Snapshot | null;
}
/** Özetin Redis'teki ömrü; değişmeyen özetin süresi günde bir uzatılır (yeniden yazılmaz) */
const SNAPSHOT_TTL_S = 7 * 86400;
const SNAPSHOT_REFRESH_MS = 86_400_000;

/**
 * Büyük özetin Redis'te sıkıştırılması (KP-11/7; mağazanın büyük kataloğu: Uzaktan ürünleri açılış verisinden okur, 10.000
 * ürünlü kasanın özeti birkaç MB). JSON metni bu eşiği (bayt) aşarsa değer `gz:` + gzip'in base64'ü olarak yazılır, okununca
 * açılır: komut sayısı aynı (tek SET, tek GET), değer küçülür. Eşiğin altındaki özet (bugünkü kafeler; demo özeti ~90 KB)
 * eskisi gibi düz JSON, bayt bayt aynı. Önek JSON'un başlayabileceği bir karakter değil: düz kayıtla karışmaz. Bu sürümden
 * önceki bulut sıkıştırılmış kaydı okuyamaz (JSON hatası, 503): sessiz yanlış okuma yok; kayıt kasanın kopyasıdır, kasa
 * bir sonraki değişiklikte yeniden yazar
 */
export const OZET_SIKISTIRMA_ESIGI = 512 * 1024;
const SIKISTIRMA_ONEKI = 'gz:';

/** Özetin Redis'e yazılan değeri: eşiğin altında düz JSON, üstünde sıkıştırılmış */
export function ozetDegeri(snap: Snapshot): string {
  const text = JSON.stringify(snap);
  return Buffer.byteLength(text) <= OZET_SIKISTIRMA_ESIGI ? text : SIKISTIRMA_ONEKI + gzipSync(text).toString('base64');
}

/** Redis'teki özet değeri (düz ya da sıkıştırılmış); bozuksa hata fırlatır (eski okuma gibi) */
export function ozetOku(raw: string): Snapshot {
  return JSON.parse(raw.startsWith(SIKISTIRMA_ONEKI) ? gunzipSync(Buffer.from(raw.slice(SIKISTIRMA_ONEKI.length), 'base64')).toString('utf8') : raw) as Snapshot;
}

export function parseVersion(raw: unknown): SnapVersion | null {
  if (typeof raw !== 'string') return null;
  try {
    const v = JSON.parse(raw) as SnapVersion;
    return v && typeof v === 'object' && typeof v.at === 'number' ? v : null;
  } catch {
    return null;
  }
}

/** HGETALL yanıtı: Upstash REST alan ve değeri sırayla dizi olarak döner (nesne biçimi de okunur) */
function hashEntries(raw: unknown): [string, unknown][] {
  if (Array.isArray(raw)) {
    const out: [string, unknown][] = [];
    for (let i = 0; i + 1 < raw.length; i += 2) out.push([String(raw[i]), raw[i + 1]]);
    return out;
  }
  return raw && typeof raw === 'object' ? Object.entries(raw) : [];
}

async function loadVersions(): Promise<Versions> {
  const map: Record<string, SnapVersion> = {};
  const gecmis: Record<string, number> = {};
  const flag = historyFlag('');
  for (const [shop, raw] of hashEntries(await redis('HGETALL', VERSIONS_KEY))) {
    if (shop.startsWith(flag)) {
      if (Number(raw) > 0) gecmis[shop.slice(flag.length)] = Number(raw);
      continue;
    }
    if (shop.startsWith(BAG_ONEKI) || shop.startsWith(MENU_ALAN_ONEKI)) continue;
    const v = parseVersion(raw);
    if (v && SHOP_RE.test(shop)) map[shop] = v;
  }
  if (Object.keys(map).length) return { map, gecmis, legacy: false };
  // Bu sürümden önce yazılmış kayıt (kasa bir sonraki itmesinde sürümü yazar): eski dükkân listesi ve eski kasanın özeti
  // tek MGET'te. Kafe hiç bağlanmadıysa (demo) ikisi de boş: istek başına iki küçük komut
  const [rawShops, rawSnap] = ((await redis('MGET', SHOPS_KEY, SNAPSHOT_KEY)) as (string | null)[] | null) ?? [];
  let old: Record<string, number> = {};
  try {
    old = rawShops ? (JSON.parse(rawShops) as Record<string, number>) : {};
  } catch {
    old = {};
  }
  for (const [shop, at] of Object.entries(old)) if (SHOP_RE.test(shop) && typeof at === 'number') map[shop] = { at };
  let snap: Snapshot | null = null;
  try {
    snap = rawSnap ? ozetOku(rawSnap) : null;
  } catch {
    snap = null;
  }
  if (snap && !map[REPORT_SHOP]) map[REPORT_SHOP] = { at: typeof snap.at === 'number' ? snap.at : 0 };
  return { map, legacy: Object.keys(map).length > 0, snap };
}

/**
 * Görünümün dükkânı: istenen (başlık) ya da en son veri gönderen; hiç yoksa `default`. "Tümü" bir dükkân değildir: tek
 * şubeli kurulumda seçimsiz gibi (viewer'da birden çok şubede ayrıca ele alınır)
 */
function viewShop(req: Request, versions: Versions): string;
function viewShop(req: Request, versions: Versions, kapsam: Kapsam): string | null;
function viewShop(req: Request, versions: Versions, kapsam: Kapsam = null): string | null {
  const asked = shopHeader(req);
  // Sınırlı üyede (api/_kapsam.ts) yalnız kümesinden; kümesinde veri gönderen yoksa kümesinin ilki, kümesi boşsa hiçbiri
  if (asked && asked !== TUMU) return kapsamda(kapsam, asked) ? asked : null;
  return Object.entries(versions.map).sort((a, b) => b[1].at - a[1].at)[0]?.[0] ?? (kapsam ? (kapsam[0] ?? null) : REPORT_SHOP);
}

/** Sürüm kaydı sınırlı üyenin kümesine süzülür: liste, "Tümü", para birimi ve seçimsiz görünüm yalnız ondan kurulur */
function kapsamliSurumler(vs: Versions, kapsam: Kapsam): Versions {
  if (!kapsam) return vs;
  return { ...vs, map: kumeyeSuz(kapsam, vs.map), ...(vs.gecmis ? { gecmis: kumeyeSuz(kapsam, vs.gecmis) } : {}), ...(vs.snap && !kapsamda(kapsam, REPORT_SHOP) ? { snap: null } : {}) };
}

async function snapshot(shop: string = REPORT_SHOP): Promise<Snapshot | null> {
  const raw = (await redis('GET', snapshotKey(shop))) as string | null;
  return raw ? ozetOku(raw) : null;
}

/**
 * Özetin içerik özetleri. `h`: üç zaman damgası (özetin anı, açılış verisinin ve panelin saati) hariç bütün özet;
 * kasadaki `snapshotHash` ile aynı kural (server/sync/cloud.ts). `b`: yalnız açılış verisi (saatsiz)
 */
export function snapshotSums(snap: Snapshot): { h: string; b: string; o: boolean } {
  const sha = (v: unknown) => createHash('sha256').update(JSON.stringify(v) ?? '').digest('hex').slice(0, 32);
  const boot = snap.bootstrap && typeof snap.bootstrap === 'object' ? { ...snap.bootstrap, serverTime: 0 } : snap.bootstrap;
  const patron = snap.patron && typeof snap.patron === 'object' ? { ...snap.patron, now: 0 } : snap.patron;
  return { h: sha({ ...snap, at: 0, bootstrap: boot, patron }), b: sha(boot), o: !!(snap.patron as { dayOpen?: unknown } | undefined)?.dayOpen };
}

/**
 * Değişmeyen özet yeniden yazılmaz, sürümü ilerler: sunulurken zaman damgaları sürümün anına çekilir (kasanın nabzı
 * özeti yeniden yazsaydı gelecek değerler). Panelin "son güncelleme"si ve kafenin sessizlik uyarısı böyle aynı kalır
 */
function freshen(snap: Snapshot, v: SnapVersion | null | undefined): Snapshot {
  if (!v || typeof snap.at !== 'number' || !(v.at > snap.at)) return snap;
  const has = (o: unknown, k: string) => !!o && typeof o === 'object' && k in o;
  const boot = has(snap.bootstrap, 'serverTime') ? { ...snap.bootstrap, serverTime: v.at } : snap.bootstrap;
  const patron = has(snap.patron, 'now') ? { ...snap.patron, now: v.at } : snap.patron;
  return { ...snap, at: v.at, bootstrap: boot, patron };
}

/**
 * Kasanın itmesini saklar. Önce dükkânın sürümü okunur (tek küçük okuma; eskiden bütün özet okunurdu): eski ya da
 * yeniden gönderilen özet yenisini ezmez. İçerik aynıysa (kasanın gün açıkken 5 dakikalık nabzı) özet yeniden yazılmaz,
 * yalnız sürüm ilerler; süresi günde bir uzatılır (yoksa yazılır). Sürüm özetten sonra yazılır: görünüm sürümü görünce
 * özet hep yerindedir. Sürümü olmayan dükkân (bu sürümden önce itmiş) bir kez özetin kendisinden denetlenir
 */
async function storeSnapshot(req: Request, shop: string, snap: Snapshot, kafe: Kafe, menuSube: string | null = null): Promise<Response> {
  const now = Date.now();
  // İleri tarihli özet saklanmaz: saklansaydı kasanın gerçek itmeleri "eski" sayılıp hiç yazılmazdı. İmza zaten saati
  // SKEW_S içinde olan kasadan gelir; özetin anı da en çok o kadar ileride olabilir
  if (typeof snap.at === 'number' && snap.at > now + SKEW_S * 1000) return fail(400, 'Özetin saati sunucudan ileride', 'future');
  // Sürüm, dükkânın şube bağı ve (kasa şubesini söylediyse) şubenin menü işareti tek okumada: aynı hash'in alanları, ek
  // komut yok (api/_menu-isareti.ts)
  const [rawPrev, rawBag, rawMenu] = ((await redis('HMGET', VERSIONS_KEY, shop, bagAlani(shop), ...(menuSube ? [menuAlani(menuSube)] : []))) as unknown[] | null) ?? [];
  const prev = parseVersion(rawPrev);
  // Şubeye bağlı dükkânı yalnız o şubenin kendi anahtarı yazar; bağ "eski özet" denetiminden önce (api/_kafe.ts)
  const red = await dukkanErisimi(req, kafe, shop, rawBag);
  if (red) return red;
  // Panelin bu şube için son yazdığı menü işareti (tetik B): yalnız kasa sorduysa ve değer varsa; eski kasa sormaz, yanıtı aynı
  const menuIsaretiVar = menuSube ? menuIsaretiOku(rawMenu) : null;
  const menu = menuIsaretiVar ? { menu: menuIsaretiVar } : {};
  // Önceki sürümün anı ileride (bu düzeltmeden önce yazılmış ileri tarihli özet) ise yok sayılır
  const prevAt = ileriyiAt(prev ? prev.at : ((await snapshot(shop))?.at ?? null), now);
  if (prevAt != null && typeof snap.at === 'number' && snap.at <= prevAt) return json({ ok: true, stale: true, ...menu });
  const sums = snapshotSums(snap);
  const same = !!prev && prev.h === sums.h;
  let w = prev?.w ?? 0;
  if (same && now - w > SNAPSHOT_REFRESH_MS) {
    // EXPIRE 0: anahtar yok (silinmiş): aşağıda yeniden yazılır
    if (Number(await redis('EXPIRE', snapshotKey(shop), SNAPSHOT_TTL_S)) === 1) w = now;
    else w = 0;
  }
  const write = !same || w === 0;
  if (write) {
    await redis('SET', snapshotKey(shop), ozetDegeri(snap), 'EX', SNAPSHOT_TTL_S);
    w = now;
  }
  const boot = snap.bootstrap as { day?: { date?: unknown } | null; branchName?: unknown; branch?: { name?: unknown } | null; profil?: unknown } | undefined;
  const day = boot?.day?.date;
  // "Tümü" için şubenin rakamları, adı ve (Türk lirası değilse) para birimi (özet zaten elde: ek okuma yok)
  const rakam = subeRakamlari(snap.patron);
  const gun = subeGunu(snap.patron);
  const ad = [boot?.branchName, boot?.branch?.name].find((x): x is string => typeof x === 'string' && !!x.trim())?.trim().slice(0, 60) ?? null;
  const para = subeParasi(boot?.profil);
  const version: SnapVersion = { at: typeof snap.at === 'number' ? snap.at : now, ...sums, d: typeof day === 'string' ? day : null, w, ...(rakam ? { s: rakam } : {}), ...(gun ? { g: gun } : {}), ...(ad ? { a: ad } : {}), ...(para ? { p: para } : {}), ...(subeDenemede(boot) ? { dn: true as const } : {}) };
  await redis('HSET', VERSIONS_KEY, shop, JSON.stringify(version));
  return json({ ok: true, ...(write ? {} : { unchanged: true }), ...menu });
}

/**
 * Dükkânın şube bağı (api/_kafe.ts, docs/07-UZAKTAN-ERISIM.md §6): sürüm hash'inde (`VERSIONS_KEY`) `sube:<dükkân>`
 * alanı, değeri şube etiketi. Süresiz; görünüm (süresi dolan özetin sürümünü silerken) ve özetin kendisi ona dokunmaz.
 * Alan adı dükkân kimliği kalıbına (`SHOP_RE`) uymaz: dükkân başlığıyla gelen hiçbir yazma ya da silme onu tutturamaz
 */
const BAG_ONEKI = 'sube:';
const bagAlani = (shop: string) => `${BAG_ONEKI}${shop}`;
const bagOf = (raw: unknown): string | null => (typeof raw === 'string' && raw ? raw : null);
/** Saklı anın sunucu saatinden SKEW_S'den fazla ileride olanı yok sayılır (null): ileri tarihli kayıt yenisini kilitlemez */
const ileriyiAt = (at: number | null | undefined, now: number): number | null => (typeof at === 'number' && at <= now + SKEW_S * 1000 ? at : null);

/**
 * Kasanın dükkâna yazma hakkı ve dükkânın şubeye bağlanması. Şube anahtarıyla imzalı istek dükkânın kendisi olduğunu
 * kanıtlarsa (`DUKKAN_KANIT_BASLIGI`: kurulumun kendi anahtarıyla imzalı, Merkez kaydındaki anahtarla doğrulanır) dükkân
 * o şubeye bağlanır (bilgisayar şube değiştirdiyse taşınır); kanıtsız istek bağ kuramaz, bağı değiştiremez. Dükkân kimliği
 * görünümün dükkân listesinden okunabilir; kurulumun anahtarı yalnız o kasada. Kanıt yalnız bağ yokken ya da başka
 * şubedeyken okunur (bağlı dükkânın itmesinde ek komut yok). Sonra erişim: bağlı dükkân yalnız o şubenin kendi anahtarıyla
 */
async function dukkanErisimi(req: Request, kafe: Kafe, shop: string, rawBag: unknown): Promise<Response | null> {
  const bag = bagOf(rawBag);
  const yeni = await kanitlaBagla(req, kafe, shop, bag);
  if (yeni) return yeni instanceof Response ? yeni : null;
  return subeErisimi(kafe, bag, secret());
}

/** Dükkân başka şubenin mi: kendi anahtarı olan başka şubeye bağlı ya da (öyle bir bağ yoksa) Merkez kodu başka şubenin */
const baskaSubenin = (bag: string | null, kod: string | null, sube: string): boolean => (bag && subeAnahtariVar(bag, secret()) ? bag !== sube : !!kod && !subeKoduMu(kod, sube));

/**
 * Kasanın yönetim özetinde söylediği şube (`KontrolDurumu.sube`) o kurulumun mu: bağla aynı kural. Şubenin kendi anahtarı
 * yoksa ortak anahtar kullanılır, sorulmaz. Bağ şubeninkiyse tek HGET; bağsızsa Merkez kaydının kodu da okunur
 */
async function subeninKurulumu(sube: string, kurulum: string): Promise<boolean> {
  const s = subeEtiketi(sube);
  if (!s || !subeAnahtariVar(s, secret())) return true;
  const bag = bagOf(await redis('HGET', VERSIONS_KEY, bagAlani(kurulum)));
  if (bag === s) return true;
  return !baskaSubenin(bag, (await kurulumKimligi(redis, kurulum))?.kod ?? null, s);
}

/**
 * Kanıt tutuyorsa dükkânı isteğin şubesine bağlar (`dukkanErisimi`): bağladıysa true, kanıt yoksa ya da tutmuyorsa false.
 * Kurulmuş bağı kanıt değiştirmez: dükkân kendi anahtarı olan başka bir şubeye bağlıysa ya da Merkez kaydı başka bir şube
 * kodu taşıyorsa yanıt 403 `BAG_RED_KODU`; sahip AsilPOS Uzaktan › Merkez'den seçer (`merkez/bag`). Merkez kodu boş ve
 * bağsız dükkân eskisi gibi kasanın kanıtıyla bağlanır
 */
async function kanitlaBagla(req: Request, kafe: Kafe, shop: string, bag: string | null): Promise<boolean | Response> {
  if (!kafe.kendi || !kafe.sube || bag === kafe.sube || shop === REPORT_SHOP) return false;
  const kanit = req.headers.get(DUKKAN_KANIT_BASLIGI);
  const kayit = kanit ? await kurulumKimligi(redis, shop) : null;
  if (!kayit || !dukkanKanitiTutar(kayit.key, shop, kafe.sube, kanit)) return false;
  if (baskaSubenin(bag, kayit.kod, kafe.sube))
    return fail(403, 'Bu kasa AsilPOS Uzaktan’da başka bir şubeye kayıtlı görünüyor: sahibi Uzaktan › Merkez’de bu kasanın Uzaktan bağını seçmeli', BAG_RED_KODU);
  await redis('HSET', VERSIONS_KEY, bagAlani(shop), kafe.sube);
  return true;
}

/**
 * Bulut yedeği: dükkânlardan bu kasanın açabildikleri. Şubeye bağlı dükkân (`bagAlani`) yalnız o şubenin kendi
 * anahtarıyla; bağsız dükkân ortak anahtarla imzalı her kasaya (eskisi gibi), şube anahtarıyla imzalı isteğe kapalı. Tek
 * HMGET (api/_kafe.ts). Kasanın kendi dükkânı (başlıktaki) henüz bağsızsa ve kanıtı tutuyorsa önce bağlanır: yedek,
 * ilk özet itmesini beklemez. Bağlanamıyorsa nedeni `red`dedir (`kanitlaBagla`)
 */
async function openShops(req: Request, kafe: Kafe, shops: string[]): Promise<{ acik: Set<string>; red: Response | null }> {
  const out = new Set<string>();
  let red: Response | null = null;
  if (!shops.length) return { acik: out, red };
  const raw = (await redis('HMGET', VERSIONS_KEY, ...shops.map(bagAlani))) as unknown[] | null;
  const kendi = shopHeader(req);
  for (const [i, shop] of shops.entries()) {
    const bag = bagOf(raw?.[i]);
    const yeni = shop === kendi && (await kanitlaBagla(req, kafe, shop, bag));
    if (yeni instanceof Response) red = yeni;
    else if (yeni || !subeErisimi(kafe, bag, secret())) out.add(shop);
  }
  return { acik: out, red };
}

/**
 * Merkez'in dükkân satırındaki "Uzaktan bağı" (api/_merkez.ts `bag`): sahip kasanın hangi şubeye bağlı olduğunu görür, seçer
 * ya da kaldırır. Hiçbir şubenin kendi anahtarı yoksa boş: Merkez'in yanıtı ve Redis komutları eskisi gibi
 */
function merkezBaglari(): Pick<MerkezDeps, 'bag'> {
  const subeler = anahtarliSubeler(secret());
  if (!subeler.length) return {};
  return {
    bag: {
      subeler,
      oku: async (ids) => (ids.length ? (((await redis('HMGET', VERSIONS_KEY, ...ids.map(bagAlani))) as unknown[] | null) ?? []).map(bagOf) : []),
      yaz: async (id, sube) => void (sube ? await redis('HSET', VERSIONS_KEY, bagAlani(id), sube) : await redis('HDEL', VERSIONS_KEY, bagAlani(id))),
    },
  };
}

/** İstek boyunca bir kez: aynı istekte demo kapısı ve görünüm sürümü ayrı ayrı okumaz */
const once = <T>(f: () => Promise<T>) => {
  let p: Promise<T> | null = null;
  return () => (p ??= f());
};

// ─── Platform anahtarları (#75 İş 2) ─────────────────────────────────────────

/**
 * Sahip Trendyol ve Yemeksepeti değerlerini bir kez bu projenin ortamına şube adıyla girer (TRENDYOL_TUZLA_API_KEY;
 * Production, Sensitive); kasa kendi şubesininkileri `GET /api/uzaktan/anahtarlar?sube=` ile kafe anahtarıyla imzalı çeker (açılışta ve 10 dakikada bir). Yanıt yalnız dolu
 * olanları taşır; değerler Redis'e, özete ve günlüğe girmez. Yanlış imza 401, her yanıt `cache-control: no-store`
 */
export async function platformKeys(req: Request, url: URL): Promise<Response> {
  if (secret().length < 32) return fail(503, 'AsilPOS Uzaktan kurulmamış (ASILPOS_CLOUD_SECRET)', 'not_configured', 'kurulum');
  if (req.method !== 'GET') return fail(405, 'Yalnız GET', 'method_not_allowed');
  const kafe = kafeKimligi(req, url, '', secret(), verifyPush);
  if (kafe instanceof Response) return kafe;
  // Şubeye göre: kasa kendi şubesini imzalı sorguda gönderir (?sube=marina); yalnız <PLATFORM>_<ŞUBE>_<ALAN> okunur,
  // öneksiz eski adlar kimseye gitmez, şubesiz (eski) istemci boş alır. Yanıtta adlar kasanın bildiği öneksiz biçimde.
  // Şubenin kendi anahtarı varsa (ASILPOS_CLOUD_SECRET_<ŞUBE>) yalnız onunla imzalı istek alır (api/_kafe.ts)
  const sube = subeEtiketi(url.searchParams.get('sube'));
  const anahtarlar: Record<string, string> = {};
  if (sube) {
    const red = subeErisimi(kafe, sube, secret());
    if (red) return red;
    for (const key of CLOUD_KEYS) {
      const v = env(subeKeyName(key, sube));
      if (v) anahtarlar[key] = v;
    }
    // PS1-tel: sahibin Uzaktan › Kasa'dan girdiği değer Vercel'dekinin üstüne (api/_paket-anahtar.ts; tek HGETALL,
    // Redis'e ulaşılamazsa yalnız Vercel'dekiler). Kasa değişmez: yanıtın biçimi aynı
    Object.assign(anahtarlar, await uzaktanDegerleri(redis, sube, [secret(), ...ortakOncekiler(secret())]));
  }
  return json({ anahtarlar });
}

// ─── Platform aktarıcıları: gelen kutusu (Yemeksepeti ve Getir ortak) ───────

/**
 * Kasa kafe ağında olduğu için siparişi iten platform (Yemeksepeti, Getir) buraya iter; kayıt Redis listesine girer,
 * kasa listeyi kafe anahtarıyla imzalı olarak çeker (`GET /api/<platform>/inbox`) ve işlediğini siler
 * (`POST /api/<platform>/inbox/ack`). İptal bildirimleri ayrı listede: kasanın beklettiği siparişler (Kapalı) önlerini
 * tıkamasın, önce onlar verilir. Kabul, ret ve aşamalar kasadan platforma gider (server/delivery/*.ts).
 *
 * Gelen kutusu restorana (şubeye) ayrılır: platformdaki restoran kimliği (Yemeksepeti remoteId, Getir restaurant.id)
 * ortamda tanımlıysa kayıt o restoranın kendi listelerine girer, kasa imzalı sorguda kendi kimliğini (`?restoran=`)
 * verir ve yalnız onları çeker ve siler (başka şubenin siparişine dokunamaz). Kimlik ortamda yoksa (süzgeç yok) eski
 * ortak listeler kullanılır. Komut sayısı ortak listeyle aynı (iki liste); yalnız sorgusuz eski kasa güncellenene dek
 * ortak listeyle birlikte bütün restoranlarınkini okur (docs/07-UZAKTAN-ERISIM.md, Upstash bütçesi)
 */
/** Sipariş belirteci en çok 512 karakter (Delivery Hero order.yaml; Getir kimliği 24 karakter) */
const INBOX_TOKEN_MAX = 512;
/** Gelen kutusu dolunca kırpılmaz (sipariş sessizce düşmesin): platforma 503 döner, o yeniden dener */
const INBOX_MAX = 500;
const INBOX_TTL_S = 2 * 86400;
const INBOX_ORDER_MAX_BYTES = 256 * 1024;
const INBOX_STATUS_MAX_BYTES = 8 * 1024;
/** Kasanın bir çekimde aldığı en çok kayıt ve bayt (Vercel yanıt sınırının altında) */
const INBOX_PULL_MAX = 50;
const INBOX_PULL_MAX_BYTES = 2 * 1024 * 1024;

/** Bir platformun iki listesi: iptal ve durum bildirimleri, siparişler */
interface InboxLists {
  status: string;
  inbox: string;
}

/**
 * Restoranın kendi listeleri: adda kimliğin SHA-256 özetinin ilk 16 hanesi (ham kimlik anahtara girmez, uzunluk
 * sabit). Örnek: `${REDIS_ONEKI}ys:inbox:r:<özet>`
 */
export function restaurantLists(base: InboxLists, id: string): InboxLists {
  const h = createHash('sha256').update(id, 'utf8').digest('hex').slice(0, 16);
  return { status: `${base.status}:r:${h}`, inbox: `${base.inbox}:r:${h}` };
}

/** Kaydın gideceği listeler: restoranın kimliği ortamda tanımlıysa kendi listeleri, değilse ortak eski listeler */
export function pushLists(base: InboxLists, known: ReadonlySet<string>, id: unknown): InboxLists {
  return typeof id === 'string' && known.has(id) ? restaurantLists(base, id) : base;
}

/**
 * Kasanın çektiği ve sildiği listeler (önce iptaller): imzalı sorgudaki restoran ortamda tanımlıysa yalnız onun iki
 * listesi, tanımlı değilse ortak iki liste. Sorgusuz eski kasa ortak listelerle birlikte bütün tanımlı restoranlarınkini
 * görür: güncellenene dek siparişi kaçmasın (eskisi gibi hepsini çeker)
 */
export function pullLists(base: InboxLists, known: ReadonlySet<string>, restoran: string | null, acik: (id: string) => boolean = () => true): string[] {
  if (restoran != null) {
    const own = pushLists(base, known, restoran);
    return [own.status, own.inbox];
  }
  // Sorgusuz istekte kendi anahtarı olan şubenin restoranı yalnız o şubenin imzasına açılır (`acik`, api/_kafe.ts)
  const all = [base, ...[...known].filter(acik).sort().map((id) => restaurantLists(base, id))];
  return [...all.map((l) => l.status), ...all.map((l) => l.inbox)];
}

/** Kasanın imzalı sorgusundaki restoran kimliği (`?restoran=`); yoksa ya da boşsa null (eski kasa) */
const restoranOf = (url: URL): string | null => url.searchParams.get('restoran')?.trim() || null;

/**
 * Ortamda tanımlı restoran kimlikleri: öneksiz eski ad (`legacy`) ve her şubenin `<PLATFORM>_<ŞUBE>_<ALAN>` adı
 * (`pattern`). Boşlar atılır; hiçbiri yoksa süzgeç yok (her kimlik kabul, kayıt ortak listeye)
 */
function envIds(legacy: string, pattern: RegExp): Set<string> {
  const ids = new Set<string>();
  for (const [name, value] of Object.entries(process.env)) {
    if (name !== legacy && !pattern.test(name)) continue;
    const id = (value ?? '').trim();
    if (id) ids.add(id);
  }
  return ids;
}

/**
 * Restoranın şubesi: değeri bu kimlik olan ilk `<PLATFORM>_<ŞUBE>_<ALAN>` adındaki ŞUBE (adlar sıralı); öneksiz eski
 * addaki ya da tanımsız kimlikte null (şubesiz: ortak anahtarla imzalı her kasaya açık)
 */
export function restoranSubesi(pattern: RegExp, id: string, vars: Readonly<Record<string, string | undefined>> = process.env): string | null {
  for (const name of Object.keys(vars).sort()) {
    const m = pattern.exec(name);
    if (m && (vars[name] ?? '').trim() === id) return m[1]!;
  }
  return null;
}

/**
 * Kasanın çekebileceği gelen kutusu listeleri (api/_kafe.ts): sorgudaki restoranın şubesinin kendi anahtarı varsa yalnız
 * o şubenin imzası; sorgusuz istekte erişemediği restoranlar listeden düşer. Şube anahtarıyla imzalı istek ortak eski
 * listeleri (şubesi bilinmeyen siparişler; başka şubenin müşterisi olabilir) hiç görmez: yalnız kendi restoranının, hiç
 * yoksa 403 `branch_not_bound`
 */
function inboxListsFor(kafe: Kafe, base: InboxLists, known: ReadonlySet<string>, restoran: string | null, subeKalibi: RegExp): string[] | Response {
  const subesi = (id: string) => restoranSubesi(subeKalibi, id);
  if (restoran != null) {
    const red = subeErisimi(kafe, subesi(restoran), secret());
    if (red) return red;
  } else if (kafe.kendi) {
    const kendi = [...known].filter((id) => subesi(id) === kafe.sube).sort().map((id) => restaurantLists(base, id));
    return kendi.length ? [...kendi.map((l) => l.status), ...kendi.map((l) => l.inbox)] : subeErisimi(kafe, null, secret())!;
  }
  return pullLists(base, known, restoran, (id) => !subeErisimi(kafe, subesi(id), secret()));
}

/** Kaydın yaşı süreyi aştı mı (`receivedAt`; okunamayan kayıt yaşlı sayılmaz, bozuksa çekimde silinir) */
const aged = (raw: string, maxAgeMs: number | undefined, now: number) => {
  if (!maxAgeMs) return false;
  try {
    const at = (JSON.parse(raw) as { receivedAt?: unknown }).receivedAt;
    return typeof at === 'number' && now - at > maxAgeMs;
  } catch {
    return false;
  }
};

/**
 * Kaydı gelen kutusuna koyar; kutu doluysa koymaz (false): çağıran 503 döner, platform yeniden dener. `maxAgeMs`:
 * kayıt başına saklama süresi: baştaki (en eski) süresi geçmiş kayıtlar önce silinir (çekimde de). Liste süresi
 * (`ttlS`) her itmede yenilendiği için etkinlik yokken bir kaydın en uzun ömrü `maxAgeMs` + `ttlS`'dir
 */
async function inboxPush(item: Record<string, unknown>, key: string, maxAgeMs?: number, ttlS = INBOX_TTL_S): Promise<boolean> {
  if (maxAgeMs) {
    const now = Date.now();
    const head = ((await redis('LRANGE', key, 0, INBOX_PULL_MAX - 1)) as string[] | null) ?? [];
    for (const r of head) {
      if (!aged(r, maxAgeMs, now)) break;
      await redis('LREM', key, 1, r);
    }
  }
  const size = Number(await redis('LLEN', key)) || 0;
  if (size >= INBOX_MAX) return false;
  await redis('RPUSH', key, JSON.stringify(item));
  await redis('EXPIRE', key, ttlS);
  return true;
}

/**
 * Kasanın çekimi ve silmesi (kafe anahtarıyla imzalı: ASILPOS_CLOUD_SECRET ya da şubenin kendi anahtarı): `GET <prefix>/inbox` önce durum (iptal)
 * listesini sonra siparişleri verir (en çok 50 kayıt ve 2 MB; bozuk ya da tek başına sınırı aşan kayıt silinir),
 * `POST <prefix>/inbox/ack` {ids} işlenenleri siler. İkisi de `lists`'in verdiği listelerde (`pullLists`: kasanın
 * restoranınınkiler), başka restoranın listesine dokunmaz. `maxAgeMs` verilmişse süresi geçmiş kayıt verilmez, silinir.
 * Yol bu ikisinden değilse null
 */
async function inboxRoutes(req: Request, url: URL, path: string, prefix: string, lists: (kafe: Kafe) => readonly string[] | Response | Promise<readonly string[] | Response>, maxAgeMs?: number): Promise<Response | null> {
  if (path !== `${prefix}/inbox` && path !== `${prefix}/inbox/ack`) return null;
  if (!secret() || secret().length < 32) return fail(503, 'AsilPOS Uzaktan kurulmamış (ASILPOS_CLOUD_SECRET)', 'not_configured', 'kurulum');
  const body = await req.text();
  const kafe = kafeKimligi(req, url, body, secret(), verifyPush);
  if (kafe instanceof Response) return kafe;
  // Kasanın restoranının listeleri (eski kasada ortak listeyle bütün restoranlarınki): çekim ve silme aynı listelerde.
  // Kendi anahtarı olan şubenin restoranı yalnız o şubenin imzasıyla (api/_kafe.ts)
  const keys = await lists(kafe);
  if (keys instanceof Response) return keys;
  if (path === `${prefix}/inbox` && req.method === 'GET') {
    const items: unknown[] = [];
    let bytes = 0;
    for (const key of keys) {
      const room = INBOX_PULL_MAX - items.length;
      if (room <= 0) break;
      const raw = ((await redis('LRANGE', key, 0, room - 1)) as string[] | null) ?? [];
      for (const r of raw) {
        if (r.length > INBOX_PULL_MAX_BYTES || aged(r, maxAgeMs, Date.now())) {
          await redis('LREM', key, 1, r);
          continue;
        }
        if (bytes + r.length > INBOX_PULL_MAX_BYTES) break;
        try {
          items.push(JSON.parse(r));
          bytes += r.length;
        } catch {
          await redis('LREM', key, 1, r);
        }
      }
    }
    let total = 0;
    for (const key of keys) total += Number(await redis('LLEN', key)) || 0;
    return json({ items, total });
  }
  if (path === `${prefix}/inbox/ack` && req.method === 'POST') {
    let ids: string[] = [];
    try {
      const parsed = JSON.parse(body) as { ids?: unknown };
      ids = Array.isArray(parsed.ids) ? parsed.ids.filter((x): x is string => typeof x === 'string') : [];
    } catch {
      return fail(400, 'Gövde okunamadı', 'bad_body');
    }
    let removed = 0;
    for (const key of keys) {
      const raw = ((await redis('LRANGE', key, 0, -1)) as string[] | null) ?? [];
      for (const r of raw) {
        let id: unknown;
        try {
          id = (JSON.parse(r) as { id?: unknown }).id;
        } catch {
          continue;
        }
        if (typeof id === 'string' && ids.includes(id)) removed += Number(await redis('LREM', key, 1, r)) || 0;
      }
    }
    return json({ ok: true, removed });
  }
  return fail(404, 'Yok', 'not_found');
}

// ─── Yemeksepeti: merkezi plugin (entegratörün bilgileri burada, restoranın POS kimliği kayıtta) ──────────────────

/**
 * Delivery Hero kullanıcı adını, parolayı ve plugin anahtarını (Secret) restorana değil entegratöre (NextGen Yazılım)
 * verir. Üçü ve middleware adresi yalnız bu projenin ortamında durur: YEMEKSEPETI_MW_URL, YEMEKSEPETI_USERNAME,
 * YEMEKSEPETI_PASSWORD, YEMEKSEPETI_PLUGIN_SECRET (isteğe bağlı YEMEKSEPETI_CHAIN_CODE: açık/kapalı için zincir kodu).
 * Hiçbiri kasaya, panele, Redis'e ya da günlüğe gitmez (shared/yemeksepeti-mw.ts).
 *
 * Restoranın (şubenin) tek bilgisi POS kimliğidir (remoteId): sahip onu Asil yönetim panelinde Şube ayarları › Paket
 * servis bağlantıları › Yemeksepeti'de üretir, kasa 10 dakikalık bağlantı sorusuyla alır ve buraya kafe anahtarıyla imzalı
 * olarak kaydeder (`POST /api/yemeksepeti/kayit?sube=`). Kayıt remoteId → şube eşlemesidir: Delivery Hero'nun siparişi
 * o restoranın gelen kutusuna girer, yalnız o şubenin kasası çeker. Kayıt yalnız aynı şubenin kasasınca değiştirilir
 * (başka şubenin kimliği alınamaz: 409). Ortamdaki eski `YEMEKSEPETI_<ŞUBE>_REMOTE_ID` adları da eşleme sayılır.
 */
const YS_KAYIT = `${REDIS_ONEKI}ys:kayit:r:`;
/** Kayıt süresi: kasa en geç günde bir yeniler; kasa kapalı kalsa da bir ay tutulur */
const YS_KAYIT_TTL_S = 30 * 86400;
const ysOzet = (v: string, n = 16) => createHash('sha256').update(v, 'utf8').digest('hex').slice(0, n);
const ysKayitKey = (remoteId: string) => YS_KAYIT + ysOzet(remoteId);

interface YsKayit {
  remoteId: string;
  sube: string;
  /** Yemeksepeti restoran kodu (ör. a83x); bilgi için */
  kod: string | null;
  at: number;
}

/** Kayıt okuması bir dakika bellekte (kasanın 20 saniyelik çekimi her seferinde Redis'e gitmesin; Upstash bütçesi) */
const ysKayitCache = new Map<string, { at: number; value: YsKayit | null }>();
async function ysKayitOku(remoteId: string, fresh = false): Promise<YsKayit | null> {
  const hit = ysKayitCache.get(remoteId);
  if (!fresh && hit && Date.now() - hit.at < 60_000) return hit.value;
  const raw = (await redis('GET', ysKayitKey(remoteId))) as string | null;
  let value: YsKayit | null = null;
  try {
    const v = raw ? (JSON.parse(raw) as YsKayit) : null;
    value = v && typeof v.sube === 'string' ? v : null;
  } catch {
    value = null;
  }
  ysKayitCache.set(remoteId, { at: Date.now(), value });
  return value;
}

/** Restoranın şubesi: ortamdaki eski ad ya da kayıt; ikisi de yoksa null (bilinmeyen restoran) */
async function ysRestoranSubesi(remoteId: string): Promise<{ sube: string | null; bilinen: boolean }> {
  if (yemeksepetiRemoteIds().has(remoteId)) return { sube: restoranSubesi(YS_SUBE_RE, remoteId), bilinen: true };
  const k = await ysKayitOku(remoteId);
  return k ? { sube: k.sube, bilinen: true } : { sube: null, bilinen: false };
}

/** Entegratörün bilgileri (ortam); biri eksikse null */
function ysMerkez(): { mwUrl: string; username: string; password: string } | null {
  const mwUrl = env('YEMEKSEPETI_MW_URL').replace(/\/+$/, '');
  const username = env('YEMEKSEPETI_USERNAME');
  const password = env('YEMEKSEPETI_PASSWORD');
  if (!/^https?:\/\//.test(mwUrl) || !username || !password) return null;
  return { mwUrl, username, password };
}

/**
 * Kasanın kaydı: `{ remoteId?, kod?, onceki? }` (gövde imzalı; şube sorguda). `remoteId` bu şubeye bağlanır (aynı değer
 * yeniden gelirse süre uzar), `onceki` (şubenin bıraktığı eski kimlik) bu şubeninse silinir. Yanıt değer taşımaz
 */
async function ysKayit(req: Request, url: URL): Promise<Response> {
  if (secret().length < 32) return fail(503, 'AsilPOS Uzaktan kurulmamış (ASILPOS_CLOUD_SECRET)', 'not_configured', 'kurulum');
  if (req.method !== 'POST') return fail(405, 'Yalnız POST', 'method_not_allowed');
  const body = await req.text();
  const kafe = kafeKimligi(req, url, body, secret(), verifyPush);
  if (kafe instanceof Response) return kafe;
  const sube = subeEtiketi(url.searchParams.get('sube'));
  if (!sube) return fail(400, 'Şube yok', 'bad_branch');
  const red = subeErisimi(kafe, sube, secret());
  if (red) return red;
  let p: { remoteId?: unknown; kod?: unknown; onceki?: unknown };
  try {
    p = JSON.parse(body) as typeof p;
  } catch {
    return fail(400, 'Gövde okunamadı', 'bad_body');
  }
  const remoteId = typeof p?.remoteId === 'string' ? p.remoteId.trim() : '';
  const kod = typeof p?.kod === 'string' && YS_RESTORAN_KODU.test(p.kod.trim()) ? p.kod.trim() : null;
  const onceki = typeof p?.onceki === 'string' ? p.onceki.trim() : '';
  if (remoteId && !YS_REMOTE_ID.test(remoteId)) return fail(400, 'POS kimliği geçersiz', 'bad_remote_id');
  if (remoteId) {
    const ortamda = yemeksepetiRemoteIds().has(remoteId);
    const envSube = ortamda ? restoranSubesi(YS_SUBE_RE, remoteId) : null;
    // Ortamda şubesiz (öneksiz eski adla) duran restoranı şube anahtarı kendine yazamaz: başka şubenin restoranı olabilir
    const bagsiz = ortamda && !envSube ? subeErisimi(kafe, null, secret()) : null;
    if (bagsiz) return bagsiz;
    const prev = await ysKayitOku(remoteId, true);
    if ((envSube && envSube !== sube) || (prev && prev.sube !== sube)) {
      ysLog({ yon: 'kasa', uc: 'kayit', remoteId, sube, durum: 409 });
      return fail(409, 'Bu POS kimliği başka şubeye kayıtlı', 'remote_id_taken');
    }
    const rec: YsKayit = { remoteId, sube, kod, at: Date.now() };
    await redis('SET', ysKayitKey(remoteId), JSON.stringify(rec), 'EX', YS_KAYIT_TTL_S);
    ysKayitCache.set(remoteId, { at: Date.now(), value: rec });
  }
  if (onceki && onceki !== remoteId && YS_REMOTE_ID.test(onceki)) {
    const old = await ysKayitOku(onceki, true);
    if (old && old.sube === sube) {
      await redis('DEL', ysKayitKey(onceki));
      ysKayitCache.delete(onceki);
    }
  }
  ysLog({ yon: 'kasa', uc: 'kayit', remoteId: remoteId || null, sube, durum: 200, neden: onceki ? 'onceki-birakildi' : undefined });
  return json({ ok: true, kayitli: !!remoteId });
}

// ─── Yemeksepeti: middleware istemcisi (entegratörün jetonu) ─────────────────

/** Middleware jetonu (`POST /v2/login`): işlev örneğinin belleğinde; süresi dolmadan ya da 401'de yenilenir */
let ysJeton: { value: string; expiresAt: number; user: string } | null = null;
const YS_MW_TIMEOUT_MS = 8000;

/** Middleware'e istek; ağ hatası ya da zaman aşımında `status: 0` */
async function ysMwFetch(url: string, init: RequestInit, timeoutMs = YS_MW_TIMEOUT_MS): Promise<{ status: number; json: unknown }> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...init, signal: ctrl.signal });
    const raw = await res.text();
    let body: unknown = null;
    try {
      body = raw ? JSON.parse(raw) : null;
    } catch {
      body = raw.slice(0, 200);
    }
    return { status: res.status, json: body };
  } catch {
    return { status: 0, json: null };
  } finally {
    clearTimeout(timer);
  }
}

/** Giriş: 200 ve jeton gelirse jeton, yoksa durum kodu (401/403 bilgiler reddedildi, 0 ulaşılamadı) */
async function ysLogin(m: NonNullable<ReturnType<typeof ysMerkez>>, timeoutMs?: number): Promise<{ token: string } | { status: number }> {
  const t0 = Date.now();
  const body = new URLSearchParams({ username: m.username, password: m.password, grant_type: 'client_credentials' });
  const r = await ysMwFetch(`${m.mwUrl}/v2/login`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: body.toString() }, timeoutMs);
  const out = r.json as { access_token?: unknown; expires_in?: unknown } | null;
  ysLog({ yon: 'giden', uc: 'login', durum: r.status, ms: Date.now() - t0 });
  if (r.status !== 200 || typeof out?.access_token !== 'string' || !out.access_token) return { status: r.status === 200 ? 502 : r.status };
  const ttl = typeof out.expires_in === 'number' && out.expires_in > 0 ? out.expires_in : 1800;
  ysJeton = { value: out.access_token, expiresAt: Date.now() + Math.max(60, ttl - 60) * 1000, user: m.username };
  return { token: out.access_token };
}

/** Jetonlu istek; 401'de jeton yenilenip bir kez daha denenir. Giriş olmazsa girişin durum kodu döner */
async function ysMwCall(m: NonNullable<ReturnType<typeof ysMerkez>>, method: 'GET' | 'POST' | 'PUT', url: string, body?: unknown): Promise<{ status: number; json: unknown }> {
  for (let attempt = 0; attempt < 2; attempt++) {
    let token = attempt === 0 && ysJeton && ysJeton.user === m.username && ysJeton.expiresAt > Date.now() ? ysJeton.value : null;
    if (!token) {
      const l = await ysLogin(m);
      if (!('token' in l)) return { status: l.status, json: { code: 'LOGIN_FAILED' } };
      token = l.token;
    }
    const r = await ysMwFetch(url, { method, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    if (r.status === 401 && attempt === 0) {
      ysJeton = null;
      continue;
    }
    return r;
  }
  return { status: 401, json: null };
}

/** Middleware yanıtının kasaya giden kısmı: yalnız `code`, `message` (kısa) ve `currentState` */
function ysYanit(v: unknown): Record<string, string> | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  const out: Record<string, string> = {};
  for (const k of ['code', 'message', 'currentState'] as const) if (typeof o[k] === 'string') out[k] = (o[k] as string).slice(0, 200);
  return Object.keys(out).length ? out : null;
}

/** Kasanın imzalı isteği ve şubesi (sorguda `sube`, imza o şubeye erişebilmeli) */
async function ysKasa(req: Request, url: URL): Promise<{ body: string; sube: string; kafe: Kafe } | Response> {
  if (secret().length < 32) return fail(503, 'AsilPOS Uzaktan kurulmamış (ASILPOS_CLOUD_SECRET)', 'not_configured', 'kurulum');
  if (req.method !== 'POST') return fail(405, 'Yalnız POST', 'method_not_allowed');
  const body = await req.text();
  const kafe = kafeKimligi(req, url, body, secret(), verifyPush);
  if (kafe instanceof Response) return kafe;
  const sube = subeEtiketi(url.searchParams.get('sube'));
  if (!sube) return fail(400, 'Şube yok', 'bad_branch');
  const red = subeErisimi(kafe, sube, secret());
  if (red) return red;
  return { body, sube, kafe };
}

/**
 * Kasanın middleware işleri (`/api/yemeksepeti/mw/*`, imzalı):
 * - `sina?restoran=`: bağlantı sınaması (entegratörün bilgileriyle `POST /v2/login`, her seferinde yeniden; siparişe
 *   dokunmaz). Yanıt `{ sonuc }` (shared/yemeksepeti-mw.ts `YS_SINAMA`).
 * - `durum`: `{ remoteId, token, url, govde }` siparişin geri çağrı adresine (kabul, ret, alındı, hazır). Adres
 *   middleware'in alan adında ve siparişin belirtecini taşımalı; sipariş bu restorana gelmiş ve restoran kasanın şubesine
 *   kayıtlı olmalı. Yanıt `{ durum, yanit }` (middleware'in durum kodu ve kısa yanıtı); middleware'e ulaşılamazsa 502.
 * - `acik`: `{ remoteId, islem: 'oku' | 'yaz', govde?, chainCode? }` restoranın Yemeksepeti'ndeki açık/kapalı durumu
 *   (`/v2/chains/{chainCode}/remoteVendors/{remoteId}/availability`; zincir kodu gövdede ya da YEMEKSEPETI_CHAIN_CODE).
 */
async function ysMw(req: Request, url: URL, path: string): Promise<Response> {
  const k = await ysKasa(req, url);
  if (k instanceof Response) return k;
  const m = ysMerkez();
  const t0 = Date.now();
  if (path === 'yemeksepeti/mw/sina') {
    const restoran = (url.searchParams.get('restoran') ?? '').trim();
    if (restoran) {
      const r = await ysRestoranSubesi(restoran);
      if (r.bilinen && r.sube && r.sube !== k.sube) return json({ sonuc: 'kayit' satisfies YsSinama });
      const bagsiz = r.bilinen && !r.sube ? subeErisimi(k.kafe, null, secret()) : null;
      if (bagsiz) return bagsiz;
    }
    if (!m || !env('YEMEKSEPETI_PLUGIN_SECRET')) return json({ sonuc: 'merkez' satisfies YsSinama });
    const l = await ysLogin(m, 5000);
    const sonuc: YsSinama = 'token' in l ? 'ok' : l.status === 401 || l.status === 403 ? 'yetki' : l.status === 0 || l.status === 408 || l.status === 429 || l.status >= 500 ? 'ag' : 'yetki';
    ysLog({ yon: 'kasa', uc: 'sina', remoteId: restoran || null, sube: k.sube, durum: 200, neden: sonuc, ms: Date.now() - t0 });
    return json({ sonuc });
  }
  let p: { remoteId?: unknown; token?: unknown; url?: unknown; govde?: unknown; islem?: unknown; chainCode?: unknown };
  try {
    p = JSON.parse(k.body) as typeof p;
  } catch {
    return fail(400, 'Gövde okunamadı', 'bad_body');
  }
  const remoteId = typeof p?.remoteId === 'string' ? p.remoteId.trim() : '';
  if (!YS_REMOTE_ID.test(remoteId)) return fail(400, 'POS kimliği geçersiz', 'bad_remote_id');
  const r = await ysRestoranSubesi(remoteId);
  if (!r.bilinen || (r.sube && r.sube !== k.sube)) return fail(403, 'Bu POS kimliği bu şubeye kayıtlı değil', 'remote_id_not_yours');
  // Şubesi bilinmeyen (ortamda öneksiz eski adla duran) restoran şube anahtarıyla yönetilmez
  const bagsiz = r.sube ? null : subeErisimi(k.kafe, null, secret());
  if (bagsiz) return bagsiz;
  if (!m) return fail(503, "Yemeksepeti entegratör bilgileri AsilPOS Uzaktan'da tanımlı değil", 'merkez');
  if (path === 'yemeksepeti/mw/durum') {
    const token = typeof p.token === 'string' ? p.token : '';
    if (!token || token.length > INBOX_TOKEN_MAX) return fail(400, 'Sipariş belirteci yok', 'bad_body');
    // Sipariş bu restorana gelmiş olmalı (belirteç → restoran, Dispatch Order'da yazılır)
    const geldi = (await redis('GET', ysTokenKey(token))) as string | null;
    if (geldi !== remoteId) return fail(404, 'Sipariş bu restorana gelmedi', 'order_not_found');
    const target = trustedCallback(typeof p.url === 'string' ? p.url : undefined, m.mwUrl);
    let path2 = '';
    try {
      path2 = target ? decodeURIComponent(new URL(target).pathname) : '';
    } catch {
      path2 = '';
    }
    if (!target || !path2.includes(token)) return fail(400, 'Geri çağrı adresi middleware alan adında değil; güvenilmedi', 'untrusted_callback');
    const govde = p.govde && typeof p.govde === 'object' && !Array.isArray(p.govde) ? (p.govde as Record<string, unknown>) : {};
    const st = typeof govde.status === 'string' ? govde.status : 'order_prepared';
    if (!(YS_DURUMLARI as readonly string[]).includes(st) || JSON.stringify(govde).length > 4096) return fail(400, 'Durum gövdesi geçersiz', 'bad_body');
    const res = await ysMwCall(m, 'POST', target, govde);
    ysLog({ yon: 'giden', uc: st, remoteId, sube: k.sube, tok: token, durum: res.status, ms: Date.now() - t0 });
    if (res.status === 0) return fail(502, "Yemeksepeti middleware'ine ulaşılamadı", 'mw_unreachable');
    return json({ durum: res.status, yanit: ysYanit(res.json) });
  }
  if (path === 'yemeksepeti/mw/acik') {
    const chain = (typeof p.chainCode === 'string' && p.chainCode.trim()) || env('YEMEKSEPETI_CHAIN_CODE');
    if (!chain || !/^[A-Za-z0-9_-]{1,64}$/.test(chain)) return fail(400, 'Zincir kodu (chainCode) tanımlı değil', 'no_chain_code');
    const target = `${m.mwUrl}/v2/chains/${encodeURIComponent(chain)}/remoteVendors/${encodeURIComponent(remoteId)}/availability`;
    const yaz = p.islem === 'yaz';
    const govde = yaz && p.govde && typeof p.govde === 'object' && !Array.isArray(p.govde) ? p.govde : undefined;
    if (yaz && (!govde || JSON.stringify(govde).length > 2048)) return fail(400, 'Durum gövdesi geçersiz', 'bad_body');
    const res = await ysMwCall(m, yaz ? 'PUT' : 'GET', target, govde);
    ysLog({ yon: 'giden', uc: yaz ? 'availability-yaz' : 'availability-oku', remoteId, sube: k.sube, durum: res.status, ms: Date.now() - t0 });
    if (res.status === 0) return fail(502, "Yemeksepeti middleware'ine ulaşılamadı", 'mw_unreachable');
    // Okumada liste (platform başına durum) olduğu gibi döner; yalnız bilinen alanlar
    const yanit = Array.isArray(res.json)
      ? res.json.slice(0, 20).map((x) => {
          const o = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>;
          return Object.fromEntries(['availabilityState', 'availabilityStates', 'changeable', 'closedReason', 'closingMinutes', 'closingReasons', 'platformKey', 'platformRestaurantId', 'platformType'].filter((f) => f in o).map((f) => [f, o[f]]));
        })
      : ysYanit(res.json);
    return json({ durum: res.status, yanit });
  }
  return fail(404, 'Yok', 'not_found');
}

// ─── Yemeksepeti aktarıcısı: Delivery Hero POS plugin uçları ────────────────

/**
 * Delivery Hero bu adrese iter (plugin.yaml; temel adres `https://<Uzaktan>/api/yemeksepeti`, bütün restoranlar için tek):
 * - `POST /order/{remoteId}` (Dispatch Order): istek `service: middleware` iddialı, entegratöre verilen anahtarla
 *   (YEMEKSEPETI_PLUGIN_SECRET) imzalı bir JWT taşır. remoteId kayıtlı değilse 400 (`MENU_ACCOUNT_SETTINGS`) ve günlük.
 *   Sipariş hızlıca denetlenir, restoranın gelen kutusuna konur ve `remoteOrderId` (= sipariş belirteci) ile saniyeler
 *   içinde onaylanır; ağır iş (ürün eşleştirme, adisyon, fiş) kasada. Aynı belirteç yeniden gelirse (Delivery Hero
 *   429/5xx ve zaman aşımında 10 kez dek, 30 sn–4 dk arayla yeniden dener) kutuya ikinci kez girmez, aynı yanıt döner.
 *   Bilinmeyen alanlar olduğu gibi taşınır, kasa okumaz.
 * - `PUT /remoteId/{remoteId}/remoteOrder/{remoteOrderId}/posOrderStatus` (Update Order Status): iptal kutuya girer
 *   (kasa siparişi iptal eder); öteki durumlar günlüğe yazılır ve onaylanır.
 * - `PUT /remoteId/{remoteId}/availability` (Update Vendor Availability): restoranın Yemeksepeti'ndeki açık/kapalı
 *   durumu; son durum (`timestamp`'i daha yeni olan) saklanır ve günlüğe yazılır.
 * - `GET /menuimport/{remoteId}` (Trigger Menu Import): şimdilik kayıt ve günlük; 202.
 * - `POST /katalog/...` (Status of a Catalog Import; katalog gönderiminde verilecek geri çağrı adresi): kayıt ve günlük; 200.
 *
 * Dolaylı akış (Indirect Flow): sipariş restoranın Yemeksepeti tabletinde kabul edilir, middleware yalnız kabul edilmiş
 * siparişi gönderir (geri çağrı adreslerinde kabul ve ret yok). Doğrudan akışta kabul ve ret kasadan bu sunucu üzerinden
 * middleware'e gider (`mw/durum`); plugin uçları iki akışta da aynıdır.
 *
 * Yanıt kodları belgeye uygun: JWT yok ya da geçersiz 401; bozuk istek 400 (siparişte `reason`/`message`); Redis
 * ulaşılamıyorsa ya da kutu doluysa 503 (Delivery Hero yeniden dener; tablette kabul edilmiş sipariş kaybolmaz).
 */
const YS_LISTS: InboxLists = { status: `${REDIS_ONEKI}ys:status`, inbox: `${REDIS_ONEKI}ys:inbox` };
/** Sipariş belirtecinin kaydı: belirteç özeti → restoran (tekrar koruması ve kasanın durum bildiriminin denetimi) */
const YS_TOKEN = `${REDIS_ONEKI}ys:tok:`;
const YS_TOKEN_TTL_S = 3 * 86400;
const ysTokenKey = (token: string) => YS_TOKEN + ysOzet(token, 24);
/** Restoranın son açık/kapalı bildirimi, son menü isteği ve son katalog durumu */
const ysDurumKey = (remoteId: string, ne: 'acik' | 'menu' | 'katalog') => `${REDIS_ONEKI}ys:${ne}:r:${ysOzet(remoteId)}`;
const YS_DURUM_TTL_S = 30 * 86400;
const YS_AVAILABILITY_MAX_BYTES = 16 * 1024;

/**
 * Günlük satırı (Vercel günlüğü): yalnız yön, uç, restoranın kimliği, şube, durum kodu ve sabit kodlar. Sipariş belirteci
 * kısaltılmış özetiyle (`tok`); müşteri adı, telefon, adres, tutar, JWT, kullanıcı adı ve parola hiç yazılmaz
 */
export function ysLog(o: { yon: 'gelen' | 'giden' | 'kasa'; uc: string; remoteId?: string | null; durum: number; tok?: string; neden?: string; sube?: string | null; ms?: number }) {
  const satir: Record<string, unknown> = { yon: o.yon, uc: o.uc, durum: o.durum };
  if (o.remoteId) satir.remoteId = o.remoteId.slice(0, 64);
  if (o.sube) satir.sube = o.sube;
  if (o.tok) satir.tok = ysOzet(o.tok, 10);
  if (o.neden) satir.neden = o.neden.slice(0, 64);
  if (o.ms != null) satir.ms = o.ms;
  console.log(`[yemeksepeti] ${JSON.stringify(satir)}`);
}

/** Delivery Hero'nun JWT'si: HS512 (ya da HS256), `service: middleware` iddiası, süresi varsa geçmemiş */
export function verifyMiddlewareJwt(secret: string, authorization: string | null, nowMs = Date.now()): boolean {
  if (!secret) return false;
  const token = (authorization ?? '').replace(/^Bearer\s+/i, '').trim();
  const [h, p, s] = token.split('.');
  if (!h || !p || !s) return false;
  let header: { alg?: string };
  let payload: { service?: string; exp?: number };
  try {
    header = JSON.parse(Buffer.from(h, 'base64url').toString('utf8')) as { alg?: string };
    payload = JSON.parse(Buffer.from(p, 'base64url').toString('utf8')) as { service?: string; exp?: number };
  } catch {
    return false;
  }
  // JSON.parse null, sayı ya da dizi de döndürebilir: nesne değilse geçersiz
  if (!header || typeof header !== 'object' || !payload || typeof payload !== 'object') return false;
  const alg = header.alg === 'HS512' ? 'sha512' : header.alg === 'HS256' ? 'sha256' : null;
  if (!alg || payload.service !== 'middleware') return false;
  if (typeof payload.exp === 'number' && payload.exp * 1000 < nowMs) return false;
  return sameText(createHmac(alg, secret).update(`${h}.${p}`).digest('base64url'), s);
}

/**
 * Ortamdaki eski restoran eşlemesi: öneksiz `YEMEKSEPETI_REMOTE_ID` ve her şubenin `YEMEKSEPETI_<ŞUBE>_REMOTE_ID`'si.
 * Yeni restoranlar ortama değil kayda girer (`ysKayit`); ikisi birlikte "bilinen restoranlar"dır
 */
export const yemeksepetiRemoteIds = (): Set<string> => envIds('YEMEKSEPETI_REMOTE_ID', YS_SUBE_RE);
const YS_SUBE_RE = /^YEMEKSEPETI_([A-Z0-9]{1,32})_REMOTE_ID$/;

/**
 * Kasanın çektiği listeler: sorguda restoran varsa yalnız onun iki listesi (restoranın şubesine erişebilen imzayla);
 * sorgusuz eski kasa ortak listelerle ortamdaki restoranlarınkini görür (bugünkü davranış)
 */
async function ysPullLists(kafe: Kafe, restoran: string | null): Promise<string[] | Response> {
  if (restoran == null) return inboxListsFor(kafe, YS_LISTS, yemeksepetiRemoteIds(), null, YS_SUBE_RE);
  const { sube } = await ysRestoranSubesi(restoran);
  const red = subeErisimi(kafe, sube, secret());
  if (red) return red;
  const own = restaurantLists(YS_LISTS, restoran);
  return [own.status, own.inbox];
}

/** Açık/kapalı bildirimi: belgeye göre kapanışlardan biri başlamış ve bitmemişse kapalı */
export function ysKapali(closures: unknown, now = Date.now()): boolean {
  if (!Array.isArray(closures)) return false;
  return closures.some((c) => {
    if (!c || typeof c !== 'object') return false;
    const start = Date.parse(String((c as { start?: unknown }).start ?? ''));
    const endRaw = (c as { end?: unknown }).end;
    const end = endRaw == null || endRaw === '' ? null : Date.parse(String(endRaw));
    return Number.isFinite(start) && start <= now && (end == null || !Number.isFinite(end) || end > now);
  });
}

async function yemeksepeti(req: Request, url: URL, path: string): Promise<Response> {
  if (path === 'yemeksepeti/kayit') return ysKayit(req, url).catch(() => fail(503, 'Redis’e ulaşılamadı', 'redis'));
  if (path.startsWith('yemeksepeti/mw/')) return ysMw(req, url, path).catch(() => fail(503, 'Redis’e ulaşılamadı', 'redis'));
  // Kasanın çekimi ve silmesi: kafe anahtarıyla imzalı (ASILPOS_CLOUD_SECRET ya da şubenin kendi anahtarı, api/_kafe.ts)
  const inbox = await inboxRoutes(req, url, path, 'yemeksepeti', (kafe) => ysPullLists(kafe, restoranOf(url)));
  if (inbox) return inbox;
  const uc = path.replace(/^yemeksepeti\//, '').split('/')[0] ?? '';
  // Delivery Hero'nun itmesi: JWT (entegratörün anahtarı)
  const pluginSecret = env('YEMEKSEPETI_PLUGIN_SECRET');
  if (!pluginSecret) {
    ysLog({ yon: 'gelen', uc, durum: 503, neden: 'anahtar-yok' });
    return fail(503, 'Yemeksepeti aktarıcısı kurulmamış (YEMEKSEPETI_PLUGIN_SECRET)', 'not_configured');
  }
  if (!verifyMiddlewareJwt(pluginSecret, req.headers.get('authorization'), Date.now())) {
    ysLog({ yon: 'gelen', uc, durum: 401, neden: 'jwt' });
    return json({ reason: 'TECHNICAL_PROBLEM', message: 'Unauthorized' }, 401);
  }
  try {
    return await ysPlugin(req, url, path, uc, Date.now());
  } catch {
    // Redis ya da beklenmeyen hata: 503 (yeniden denenir); hata metni günlüğe girmez (gövde parçası taşıyabilir)
    ysLog({ yon: 'gelen', uc, durum: 503, neden: 'hata' });
    return json({ reason: 'TECHNICAL_PROBLEM', message: 'temporarily-unavailable' }, 503);
  }
}

const ysDecode = (v: string) => {
  try {
    return decodeURIComponent(v);
  } catch {
    return v;
  }
};

async function ysPlugin(req: Request, url: URL, path: string, uc: string, now: number): Promise<Response> {
  const order = /^yemeksepeti\/order\/([^/]+)$/.exec(path);
  if (order && req.method === 'POST') {
    const remoteId = ysDecode(order[1]!);
    const ret = (status: number, message: string, reason = 'TECHNICAL_PROBLEM', tok?: string) => {
      ysLog({ yon: 'gelen', uc, remoteId, durum: status, neden: message, tok });
      return json({ reason, message }, status);
    };
    if (!(await ysRestoranSubesi(remoteId)).bilinen) return ret(400, 'Unknown remoteId', 'MENU_ACCOUNT_SETTINGS');
    const body = await req.text();
    if (body.length > INBOX_ORDER_MAX_BYTES) return ret(400, 'payload-limit-exceeded');
    let dh: { token?: unknown };
    try {
      dh = JSON.parse(body) as { token?: unknown };
    } catch {
      return ret(400, 'json-not-readable');
    }
    if (!dh || typeof dh !== 'object' || typeof dh.token !== 'string' || !dh.token || dh.token.length > INBOX_TOKEN_MAX) return ret(400, 'order-validation-error: token');
    const token = dh.token;
    const ack = () => json({ remoteResponse: { remoteOrderId: token } });
    // Tekrar koruması: belirteç kutuya girdiyse yeniden girmez (kasa da belirteçle tekilleştirir)
    const tokKey = ysTokenKey(token);
    const fresh = (await redis('SET', tokKey, remoteId, 'NX', 'EX', YS_TOKEN_TTL_S)) === 'OK';
    if (!fresh) {
      ysLog({ yon: 'gelen', uc, remoteId, durum: 200, neden: 'tekrar', tok: token });
      return ack();
    }
    let pushed = false;
    try {
      pushed = await inboxPush({ id: randomBytes(9).toString('base64url'), kind: 'order', remoteId, receivedAt: now, order: dh }, restaurantLists(YS_LISTS, remoteId).inbox);
    } finally {
      // Kutuya girmediyse işaret kalkar: yeniden deneme kutuya koyabilsin
      if (!pushed) await redis('DEL', tokKey).catch(() => undefined);
    }
    if (!pushed) return ret(503, 'inbox-full', 'TECHNICAL_PROBLEM', token);
    ysLog({ yon: 'gelen', uc, remoteId, durum: 200, tok: token, ms: Date.now() - now });
    // remoteOrderId: siparişin kasadaki kimliği olarak belirtecin kendisi (tekil); durum bildirimleri bununla gelir
    return ack();
  }
  const status = /^yemeksepeti\/remoteId\/([^/]+)\/remoteOrder\/([^/]+)\/posOrderStatus$/.exec(path);
  if (status && (req.method === 'PUT' || req.method === 'POST')) {
    const remoteId = ysDecode(status[1]!);
    const remoteOrderId = ysDecode(status[2]!);
    if (remoteOrderId.length > INBOX_TOKEN_MAX) return fail(400, 'remoteOrderId', 'bad_body');
    if (!(await ysRestoranSubesi(remoteId)).bilinen) {
      ysLog({ yon: 'gelen', uc: 'posOrderStatus', remoteId, durum: 404, neden: 'Unknown remoteId' });
      return fail(404, 'Unknown remoteId', 'not_found');
    }
    const text = await req.text();
    // Ürün değişikliği bildirimi siparişin tamamını taşır: sipariş sınırı; ötekiler küçük
    if (text.length > INBOX_ORDER_MAX_BYTES || (text.length > INBOX_STATUS_MAX_BYTES && !text.includes('PRODUCT_ORDER_MODIFICATION_SUCCESSFUL'))) return fail(400, 'payload-limit-exceeded', 'bad_body');
    let dh: { status?: unknown; message?: unknown };
    try {
      dh = JSON.parse(text) as { status?: unknown; message?: unknown };
    } catch {
      return fail(400, 'json-not-readable', 'bad_body');
    }
    if (!dh || typeof dh.status !== 'string') return fail(400, 'status', 'bad_body');
    ysLog({ yon: 'gelen', uc: 'posOrderStatus', remoteId, durum: 200, neden: dh.status.slice(0, 40), tok: remoteOrderId });
    // Kasa yalnız iptali kullanır; ötekiler (kurye geldi, alındı, uyarılar) kutuyu doldurmasın
    if (dh.status !== 'ORDER_CANCELLED') return json({ ok: true });
    const item = { id: randomBytes(9).toString('base64url'), kind: 'status', remoteId, receivedAt: now, remoteOrderId, status: dh.status, message: typeof dh.message === 'string' ? dh.message.slice(0, 500) : '' };
    if (!(await inboxPush(item, restaurantLists(YS_LISTS, remoteId).status))) return fail(503, 'inbox-full', 'inbox_full');
    return json({ ok: true });
  }
  const availability = /^yemeksepeti\/remoteId\/([^/]+)\/availability$/.exec(path);
  if (availability && (req.method === 'PUT' || req.method === 'POST')) {
    const remoteId = ysDecode(availability[1]!);
    if (!(await ysRestoranSubesi(remoteId)).bilinen) {
      ysLog({ yon: 'gelen', uc: 'availability', remoteId, durum: 404, neden: 'Unknown remoteId' });
      return fail(404, 'Unknown remoteId', 'not_found');
    }
    const text = await req.text();
    if (text.length > YS_AVAILABILITY_MAX_BYTES) return fail(400, 'payload-limit-exceeded', 'bad_body');
    let dh: { timestamp?: unknown; closures?: unknown };
    try {
      dh = JSON.parse(text) as typeof dh;
    } catch {
      return fail(400, 'json-not-readable', 'bad_body');
    }
    const at = Date.parse(typeof dh?.timestamp === 'string' ? dh.timestamp : '');
    if (!Number.isFinite(at)) return fail(400, 'timestamp', 'bad_body');
    const key = ysDurumKey(remoteId, 'acik');
    const prev = (await redis('GET', key)) as string | null;
    let prevAt = 0;
    try {
      prevAt = prev ? Number((JSON.parse(prev) as { at?: unknown }).at) || 0 : 0;
    } catch {
      prevAt = 0;
    }
    // Daha eski zaman damgalı bildirim yok sayılır (belge: "ordering anchor"); yine 200
    if (at < prevAt) {
      ysLog({ yon: 'gelen', uc: 'availability', remoteId, durum: 200, neden: 'eski' });
      return new Response(null, { status: 200 });
    }
    const closures = Array.isArray(dh.closures) ? dh.closures.slice(0, 20) : [];
    const reasons = closures.map((c) => (c && typeof c === 'object' ? String((c as { reason?: unknown }).reason ?? '') : '')).filter((r) => /^[A-Z_]{1,40}$/.test(r));
    const kapali = ysKapali(closures, Date.now());
    await redis('SET', key, JSON.stringify({ at, kapali, reasons, closures, receivedAt: now }), 'EX', YS_DURUM_TTL_S);
    ysLog({ yon: 'gelen', uc: 'availability', remoteId, durum: 200, neden: kapali ? `kapali:${reasons.join('+') || '-'}` : 'acik' });
    return new Response(null, { status: 200 });
  }
  const menu = /^yemeksepeti\/menuimport\/([^/]+)$/.exec(path);
  if (menu && req.method === 'GET') {
    const remoteId = ysDecode(menu[1]!);
    if (!(await ysRestoranSubesi(remoteId)).bilinen) {
      ysLog({ yon: 'gelen', uc: 'menuimport', remoteId, durum: 404, neden: 'Unknown remoteId' });
      return fail(404, 'Unknown remoteId', 'not_found');
    }
    const vendorCode = (url.searchParams.get('vendorCode') ?? '').slice(0, 100);
    const menuImportId = (url.searchParams.get('menuImportId') ?? '').slice(0, 100);
    await redis('SET', ysDurumKey(remoteId, 'menu'), JSON.stringify({ vendorCode, menuImportId, at: now }), 'EX', YS_DURUM_TTL_S);
    // Menü gönderimi henüz yok: istek kaydedilir, menü Yemeksepeti'nin panelinden yönetilir
    ysLog({ yon: 'gelen', uc: 'menuimport', remoteId, durum: 202 });
    return new Response(null, { status: 202 });
  }
  if (/^yemeksepeti\/katalog(\/|$)/.test(path) && req.method === 'POST') {
    const text = (await req.text()).slice(0, 64 * 1024);
    let dh: { catalogImportId?: unknown; status?: unknown; details?: unknown };
    try {
      dh = JSON.parse(text) as typeof dh;
    } catch {
      dh = {};
    }
    const st = typeof dh?.status === 'string' && /^[a-z_]{1,30}$/.test(dh.status) ? dh.status : '-';
    const details = Array.isArray(dh?.details) ? dh.details : [];
    for (const d of details.slice(0, 20)) {
      const rid = d && typeof d === 'object' ? (d as { posVendorId?: unknown }).posVendorId : null;
      const dst = d && typeof d === 'object' ? (d as { status?: unknown }).status : null;
      if (typeof rid === 'string' && YS_REMOTE_ID.test(rid)) {
        await redis('SET', ysDurumKey(rid, 'katalog'), JSON.stringify({ catalogImportId: String(dh.catalogImportId ?? '').slice(0, 100), status: typeof dst === 'string' ? dst.slice(0, 30) : st, at: now }), 'EX', YS_DURUM_TTL_S);
      }
    }
    ysLog({ yon: 'gelen', uc: 'katalog', durum: 200, neden: st });
    return new Response(null, { status: 200 });
  }
  ysLog({ yon: 'gelen', uc, durum: 404, neden: req.method });
  return fail(404, 'Yok', 'not_found');
}

// ─── Getir aktarıcısı: GetirFood webhook uçları ──────────────────────────────

/**
 * Getir siparişi bizim verdiğimiz iki adrese iter (belge "Integration Structure": yeni sipariş ve iptal; ikisinde de
 * bizim belirlediğimiz `x-api-key` başlığı): `POST /api/getir/order` ve `POST /api/getir/cancel`. Anahtar
 * GETIR_WEBHOOK_SECRET (biz üretiriz, Getir'e veririz; en az 16 karakter, ASILPOS_CLOUD_SECRET'ten ve Yemeksepeti
 * anahtarından ayrı), sabit zamanlı karşılaştırılır. Sipariş kaydı yalnız kasanın okuduğu alanlarla (konumsuz; Getir
 * kuryesinde telefonsuz ve adressiz; tek telefon: kasanın kullandığı), iptal kaydı yalnız sipariş kimliği ve nedeniyle
 * (serbest metin not saklanmaz). Kayıt 1 gün sonra verilmez ve silinir, liste 1 gün etkinliksiz kalınca düşer:
 * etkinlik olmasa da hiçbir kayıt 2 günden uzun kalmaz. Kabul, ret ve aşamalar kasadan Getir'e gider
 * (server/delivery/getir.ts).
 */
const GETIR_LISTS: InboxLists = { status: `${REDIS_ONEKI}getir:status`, inbox: `${REDIS_ONEKI}getir:inbox` };
const GETIR_SECRET_MIN = 16;
/**
 * Getir kaydı kayıt başına 1 gün (Getir siparişi 5 dk'da yanıt ister; eskisi işe yaramaz), liste süresi de 1 gün:
 * itme ve çekim olmasa da kişisel veri en çok 2 gün kalır
 */
const GETIR_MAX_AGE_MS = 86_400_000;
const GETIR_LIST_TTL_S = 86_400;

/**
 * Getir'e verilen anahtar: en az 16 karakter ve kafenin ana imza anahtarından (ASILPOS_CLOUD_SECRET), şube anahtarlarından,
 * bunların anahtar değişimindeki önceki değerlerinden (`_ONCEKI`, docs/07-UZAKTAN-ERISIM.md §7) ve Yemeksepeti'nin
 * anahtarından ayrı. Üçüncü tarafa verilen değer gelen kutularını okuyup silen, özeti ezen anahtar olamaz: eşitse aktarıcı
 * kurulmamış sayılır (boş döner)
 */
function getirKey(): string {
  const key = env('GETIR_WEBHOOK_SECRET');
  if (key.length < GETIR_SECRET_MIN || key === secret() || key === env('YEMEKSEPETI_PLUGIN_SECRET') || kafeAnahtarDegerleri().has(key)) return '';
  return key;
}

/**
 * Aktarıcının kabul ettiği Getir restoranları: öneksiz eski `GETIR_RESTAURANT_ID` ve her şubenin
 * `GETIR_<ŞUBE>_RESTAURANT_ID`'si (Yemeksepeti'ndeki gibi). Hiçbiri yoksa süzgeç yok (kayıt ortak listeye); tanımlı her
 * restoranın kendi gelen kutusu var. Kasa kimliğini Getir girişinde öğrenir (server/delivery/getir.ts)
 */
export const getirRestaurantIds = (): Set<string> => envIds('GETIR_RESTAURANT_ID', GETIR_SUBE_RE);
const GETIR_SUBE_RE = /^GETIR_([A-Z0-9]{1,32})_RESTAURANT_ID$/;

type GetirPush = { id?: unknown; deliveryType?: unknown; restaurant?: { id?: unknown }; client?: Record<string, unknown>; courier?: unknown; cancelNote?: unknown; cancelReason?: { messages?: { tr?: unknown; en?: unknown } } };

const filled = (v: unknown) => (typeof v === 'string' && v.trim() ? v : undefined);

/**
 * Saklanacak sipariş: yalnız kasanın okuduğu alanlar. Konum (müşteri ve kurye) ve kurye hiç saklanmaz; Getir
 * kuryesinde (deliveryType 1) müşterinin telefonu ve adresi de (kasa onları kullanmaz). Kendi kuryemizde tek telefon:
 * kasanın seçtiği (iletişim, maskeli, ancak ikisi yoksa maskesiz numara; server/delivery/getir.ts fromGetirOrder)
 */
export function slimGetirOrder(order: GetirPush): Record<string, unknown> {
  const { client, courier: _courier, cancelNote: _note, cancelReason: _reason, ...rest } = order;
  const c = client && typeof client === 'object' ? client : null;
  const phone = c ? (filled(c.contactPhoneNumber) ?? filled(c.clientPhoneNumber) ?? filled(c.clientUnmaskedPhoneNumber)) : undefined;
  const contact = order.deliveryType !== 1 && c ? { contactPhoneNumber: phone, deliveryAddress: c.deliveryAddress } : {};
  return { ...rest, ...(c ? { client: { name: c.name, ...contact } } : {}) };
}

/** Getir'in `x-api-key` başlığı bizim verdiğimiz anahtar mı (sabit zamanlı) */
export function verifyApiKey(expected: string, given: string | null): boolean {
  if (!expected || expected.length < GETIR_SECRET_MIN) return false;
  return sameText((given ?? '').trim(), expected);
}

async function getir(req: Request, url: URL, path: string): Promise<Response> {
  const now = Date.now();
  // Kasanın çekimi ve silmesi: kafe anahtarıyla imzalı (ASILPOS_CLOUD_SECRET ya da şubenin kendi anahtarı, api/_kafe.ts)
  const wantRestaurant = getirRestaurantIds();
  const inbox = await inboxRoutes(req, url, path, 'getir', (kafe) => inboxListsFor(kafe, GETIR_LISTS, wantRestaurant, restoranOf(url), GETIR_SUBE_RE), GETIR_MAX_AGE_MS);
  if (inbox) return inbox;
  // Getir'in itmesi: x-api-key
  const key = getirKey();
  if (!key) return fail(503, 'Getir aktarıcısı kurulmamış (GETIR_WEBHOOK_SECRET: en az 16 karakter, öteki anahtarlardan ayrı)', 'not_configured');
  if (!verifyApiKey(key, req.headers.get('x-api-key'))) return fail(401, 'Unauthorized', 'unauthorized');
  if ((path !== 'getir/order' && path !== 'getir/cancel') || req.method !== 'POST') return fail(404, 'Yok', 'not_found');
  const body = await req.text();
  if (body.length > INBOX_ORDER_MAX_BYTES) return fail(400, 'payload-limit-exceeded', 'too_large');
  let order: GetirPush;
  try {
    order = JSON.parse(body) as typeof order;
  } catch {
    return fail(400, 'json-not-readable', 'bad_body');
  }
  if (!order || typeof order !== 'object' || typeof order.id !== 'string' || !order.id || order.id.length > INBOX_TOKEN_MAX) return fail(400, 'order id', 'bad_body');
  const restaurantId = typeof order.restaurant?.id === 'string' && order.restaurant.id.length <= INBOX_TOKEN_MAX ? order.restaurant.id : undefined;
  if (wantRestaurant.size && !(restaurantId && wantRestaurant.has(restaurantId))) return fail(400, 'Unknown restaurant', 'bad_restaurant');
  const lists = pushLists(GETIR_LISTS, wantRestaurant, restaurantId);
  const id = randomBytes(9).toString('base64url');
  if (path === 'getir/order') {
    if (!(await inboxPush({ id, kind: 'order', receivedAt: now, order: slimGetirOrder(order) }, lists.inbox, GETIR_MAX_AGE_MS, GETIR_LIST_TTL_S))) return fail(503, 'inbox-full', 'inbox_full');
    return json({ ok: true });
  }
  const msg = order.cancelReason?.messages;
  const reason = typeof msg?.tr === 'string' ? msg.tr : typeof msg?.en === 'string' ? msg.en : '';
  // Yalnız kimlik ve neden (seçenek metni): müşterinin ya da temsilcinin serbest metin notu kişisel veri taşıyabilir, kasa
  // okumaz. Restoran kimliği de: ortak listede kasa başka restoranın iptalini ayırır, silmez
  const item = { id, kind: 'cancel', receivedAt: now, orderId: order.id, reason: reason.slice(0, 500), ...(restaurantId ? { restaurantId } : {}) };
  if (!(await inboxPush(item, lists.status, GETIR_MAX_AGE_MS, GETIR_LIST_TTL_S))) return fail(503, 'inbox-full', 'inbox_full');
  return json({ ok: true });
}

// ─── Demo ────────────────────────────────────────────────────────────────────

/**
 * Kafe bağlanana kadar (Redis'te kafeden gelmiş özet yokken) örnek gün parolasız gösterilir. Kafe ilk özeti itince
 * demo biter; gerçek veri her zaman parolalıdır. ASILPOS_UZAKTAN_DEMO=0 demoyu kapatır.
 */
const demoAllowed = () => env('ASILPOS_UZAKTAN_DEMO') !== '0' && demoBase() != null;
/**
 * İlk etapta kafe bağlanınca da gerçek görünüm parolasızdır (kullanıcı kararı, 27 Eki 2026): bağlantıyı bilen salt
 * okunur ekranları görür. ASILPOS_UZAKTAN_PAROLA_GEREKLI=1 patron parolasını geri açar.
 */
const passwordRequired = () => env('ASILPOS_UZAKTAN_PAROLA_GEREKLI') === '1';
/** Demo jetonunun anahtarı gizli değildir: yalnız örnek güne açılır, gerçek özet hiçbir zaman demo jetonuyla verilmez */
const demoKey = () => 'asilpos-uzaktan-demo';

/**
 * Demo özeti ilk gerektiğinde diskten okunur (vercel.json includeFiles). JSON import'u Vercel'in Node ESM'inde
 * öznitelik ister ve açılışta işlevi düşürür; okunamazsa yalnız demo kapanır.
 */
let demoCache: Snapshot | null | undefined;
function demoBase(): Snapshot | null {
  if (demoCache === undefined) {
    try {
      demoCache = JSON.parse(readFileSync(join(process.cwd(), 'api/demo-ozet.json'), 'utf8')) as Snapshot;
    } catch {
      demoCache = null;
    }
  }
  return demoCache;
}

/** Demo özetinin zaman damgaları şimdiye kaydırılır (süreler ve saatler taze görünsün) */
function demoNow(): Snapshot | null {
  const base = demoBase();
  if (!base) return null;
  const delta = Date.now() - base.at;
  const shift = (v: unknown): unknown => {
    if (typeof v === 'number') return v > 1.6e12 && v < 2.2e12 ? v + delta : v;
    if (Array.isArray(v)) return v.map(shift);
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, shift(x)]));
    return v;
  };
  return shift(base) as Snapshot;
}

/** Kafeden gerçek veri geldi mi (herhangi bir dükkân; eski kasa yalnız `default`): istekteki sürüm okumasından */
async function realData(versions: () => Promise<Versions>): Promise<boolean> {
  try {
    return Object.keys((await versions()).map).length > 0;
  } catch {
    return false;
  }
}

// ─── Raporlar: kasanın günlük özetlerinden (server/sync/cloud-reports.ts) ────

/**
 * Kasa her iş gününün rapor özetini iter (`POST /api/uzaktan/rapor`, imzalı, gzip); gün başına bir anahtar, süresi
 * günün kendisinden 420 gün (EXAT). Raporlar sayfasının uçları (`reports/summary`, `hourly`, `products`, `staff`)
 * dönemin günlerini toplar; kural kasadaki server/services/reports.ts ile aynı (tests/uzaktan-raporlar.test.ts iki
 * tarafı aynı veriyle karşılaştırır). Dükkân kimliği anahtarın parçası: Merkez gelince `default` yerine dükkân
 */
export const REPORT_SHOP = 'default';
export const REPORT_MAX_DAYS = 400;
const REPORT_KEEP_DAYS = 420;
const REPORT_PUSH_MAX_DAYS = 31;
const REPORT_DAY_MAX_BYTES = 256 * 1024;
/** Ek sekmelerin günlük verisi (adisyon listesi en büyüğü): Upstash'in değer sınırının altında */
const REPORT_EXTRA_MAX_BYTES = 900 * 1024;
const MGET_CHUNK = 60;
const ROLLOVER_HOUR = 5;
export const reportDayKey = (shop: string, date: string) => `${REDIS_ONEKI}rapor:${shop}:gun:${date}`;
export const reportMetaKey = (shop: string) => `${REDIS_ONEKI}rapor:${shop}:son`;
export const reportExtraKey = (shop: string, date: string) => `${REDIS_ONEKI}rapor:${shop}:ek:${date}`;

type DayRep = RemoteDayReport;
type Range = { from: string; to: string };

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
export function isCalendarDate(s: string): boolean {
  if (!DATE_RE.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number) as [number, number, number];
  const t = new Date(Date.UTC(y, m - 1, d));
  return y >= 1000 && t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}
export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}
const dayStartMs = (date: string) => {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return Date.UTC(y, m - 1, d, ROLLOVER_HOUR - 3, 0, 0);
};
const dayCount = (r: Range) => Math.round((Date.parse(`${r.to}T00:00:00Z`) - Date.parse(`${r.from}T00:00:00Z`)) / 86400_000) + 1;
const datesOf = (r: Range) => Array.from({ length: Math.max(0, dayCount(r)) }, (_, i) => addDays(r.from, i));
/** İstanbul'un iş günü (sabit UTC+3, 05:00 kuralı) */
export const businessDateOf = (ms: number) => new Date(ms + 3 * 3600_000 - ROLLOVER_HOUR * 3600_000).toISOString().slice(0, 10);
const pct = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 1000) / 10 : 0);
const change = (cur: number, prev: number) => (prev > 0 ? Math.round(((cur - prev) / prev) * 1000) / 10 : null);

/** server/services/reports.ts `comparison` ile aynı kural (testi iki tarafı karşılaştırır) */
export function remoteComparison(r: Range, nowMs: number, today: string): { range: Range; label: string; cutoffMs: number | null } {
  const len = dayCount(r);
  const [fy, fm, fd] = r.from.split('-').map(Number) as [number, number, number];
  let range: Range;
  let label: string;
  let shiftMs: number;
  if (fd === 1 && len > 1 && len <= 31 && r.to.slice(0, 7) === r.from.slice(0, 7)) {
    const prevMonthStart = new Date(Date.UTC(fy, fm - 2, 1)).toISOString().slice(0, 10);
    const prevMonthDays = new Date(Date.UTC(fy, fm - 1, 0)).getUTCDate();
    range = { from: prevMonthStart, to: addDays(prevMonthStart, Math.min(len, prevMonthDays) - 1) };
    label = 'önceki ayın aynı günleri';
    shiftMs = Date.parse(`${r.from}T00:00:00Z`) - Date.parse(`${prevMonthStart}T00:00:00Z`);
  } else {
    const back = Math.ceil(len / 7) * 7;
    range = { from: addDays(r.from, -back), to: addDays(r.to, -back) };
    label = back === 7 ? 'geçen haftanın aynı günleri' : `${back / 7} hafta önceki aynı günler`;
    shiftMs = back * 86400_000;
  }
  const partial = r.to === today;
  if (partial) label += ', aynı saate kadar';
  return { range, label, cutoffMs: partial ? nowMs - shiftMs : null };
}

/**
 * Günün `cutoffMs`'e kadar kapanan satışı (dakika duyarlılığıyla); cutoff yoksa ya da gün kesimden önce bittiyse (ve
 * kesimden sonra kapanışı yoksa) bütün gün. Kapanış dakikası olmayan geçmiş günü (ModPOS) böylece kesimden önceyse
 * bütün sayılır, kesimi içeriyorsa sayılmaz (kasada server/services/reports.ts `historySales`)
 */
export function salesUntil(d: DayRep, cutoffMs: number | null): { netSales: number; receipts: number } {
  const start = dayStartMs(d.date);
  if (cutoffMs == null || (dayStartMs(addDays(d.date, 1)) <= cutoffMs && d.closes.every(([m]) => start + m * 60_000 <= cutoffMs))) return { netSales: d.s.rev, receipts: d.s.receipts };
  let netSales = 0;
  let receipts = 0;
  for (const [m, sales, n] of d.closes) {
    if (start + m * 60_000 > cutoffMs) continue;
    netSales += sales;
    receipts += n;
  }
  return { netSales, receipts };
}

/**
 * Geçmiş cironun dönem ürün listesi (shared/gecmis.ts `HistoryStore.urunler`) ve raporda nasıl görüneceği: `tam` blok
 * olarak, `kismi` not olarak (dönem bloğun yalnız bir kısmını kapsıyor ya da bloğun bir günü AsilPOS günüyle değişti)
 */
export interface HistoryBlock {
  kaynak: string;
  block: HistoryProducts;
  shown: 'tam' | 'kismi';
}

/** Raporlar › Ciro (`summaryReport`) günlük özetlerden. `prev`: kıyas döneminin günleri; `hist`: geçmişin ürün listesi */
export function sumSummary(range: Range, days: DayRep[], prevDays: DayRep[], nowMs: number, today: string, hist: HistoryProductsBlock | null = null) {
  const sum = (f: (d: DayRep) => number) => days.reduce((a, d) => a + f(d), 0);
  const netSales = sum((d) => d.s.rev);
  const receipts = sum((d) => d.s.receipts);
  const pays = new Map<string, { name: string; zField: string; amount: number; count: number }>();
  const types = new Map<string, { type: string; orders: number; amount: number }>();
  // KDV oran başına; vergi kodlu şubede (KP-6b, günün beşinci öğesi) oran ve kod başına: aynı orandaki iki kod (%0 sıfır
  // oranlı ile muaf) iki satır. Anahtar ve sıra kasadakiyle aynı (shared/vergi.ts); kodsuz satırda alan yok, bugünkü gibi
  const kdv = new Map<string, { rate: number; code?: string; gross: number; base: number; kdv: number }>();
  for (const d of days) {
    for (const [name, zField, amount, count] of d.pay) {
      const row = pays.get(name) ?? { name, zField, amount: 0, count: 0 };
      row.amount += amount;
      row.count += count;
      pays.set(name, row);
    }
    for (const [type, orders, amount] of d.types) {
      const row = types.get(type) ?? { type, orders: 0, amount: 0 };
      row.orders += orders;
      row.amount += amount;
      types.set(type, row);
    }
    for (const [rate, gross, base, k, code] of d.kdv) {
      const key = vergiAnahtari({ rate, code });
      const row = kdv.get(key) ?? { rate, ...(code ? { code } : {}), gross: 0, base: 0, kdv: 0 };
      row.gross += gross;
      row.base += base;
      row.kdv += k;
      kdv.set(key, row);
    }
  }
  const totalPaid = [...pays.values()].reduce((a, p) => a + p.amount, 0);
  const kdvTotal = [...kdv.values()].reduce((a, k) => a + k.kdv, 0);
  // Gün aşırı ödemeler: adisyonun günü döneme düşüyorsa kapanmış adisyonların ödemesidir (kasada dönem tek seferde okunur)
  const cross = crossPayIn(days.flatMap((d) => d.xpay ?? []), range.from, range.to).closed;
  const paidClosed = sum((d) => d.s.paidClosed) + cross;
  const guests = sum((d) => d.s.guests);
  const tableSales = sum((d) => d.s.tableSales);
  const cmp = remoteComparison(range, nowMs, today);
  const prev = prevDays.map((d) => salesUntil(d, cmp.cutoffMs));
  const prevNet = prev.reduce((a, p) => a + p.netSales, 0);
  const prevReceipts = prev.reduce((a, p) => a + p.receipts, 0);
  // Kıyas dönemi uzakta saklanan 400 günün dışına taşıyorsa yarım toplamla kıyas yapılmaz (kasa bütün dönemi okur)
  const prevMissing = cmp.range.from < oldestRemoteDay(today);
  const byAmount = <T extends { amount: number }>(a: T, b: T) => b.amount - a.amount;
  // Yazarkasadan geçmeyen: dönemin bir günü taşımıyorsa (eski kasa) alan yok, sayfa satırı yazmaz
  const offDevice = sumOffDevice(days);
  return {
    range,
    asOf: nowMs,
    waterfall: { list: sum((d) => d.s.list), complimentary: sum((d) => d.s.comp), discounts: sum((d) => d.s.disc), service: sum((d) => d.s.svc), revenue: netSales, kdv: kdvTotal, netExKdv: netSales - kdvTotal },
    kdv: [...kdv.values()].sort(vergiSirasi),
    reconciliation: { paidClosed, difference: paidClosed - netSales, paidOpen: sum((d) => d.s.paidOpen) - cross },
    tableSales,
    perGuest: guests ? Math.round(tableSales / guests) : null,
    days: sum((d) => d.n),
    netSales,
    gross: sum((d) => d.s.gross),
    discounts: sum((d) => d.s.disc),
    complimentary: sum((d) => d.s.comp),
    odenmez: sum((d) => d.s.odenmez),
    zayi: sum((d) => d.s.zayi),
    voided: sum((d) => d.s.voided),
    receipts,
    avgCheck: receipts ? Math.round(netSales / receipts) : 0,
    guests,
    // Geçmiş cironun ürün listesi dönemin hepsini kapsıyorsa satılan ürüne o da girer (Ürünler sekmesinin ayrı bloğu)
    itemsSold: sum((d) => d.s.items) + (hist?.covered ? hist.qty : 0),
    tips: sum((d) => d.s.tips),
    ...(offDevice ? { offDevice } : {}),
    // Satışı olmayan (yalnız platform kaydı taşıyan, `n: 0`) gün kasadaki gibi gün listesine girmez. Geçmiş ciro günü
    // (ModPOS) kaynağın adı ve önceki programın Z numarasıyla
    byDay: days.filter((d) => d.n > 0).map((d) => ({ date: d.date, netSales: d.s.rev, receipts: d.s.receipts, z: d.z, closed: d.closed, ...(d.kaynak ? { kaynak: d.kaynak, zText: d.zText ?? null } : {}) })),
    ...historyNote(days),
    payments: [...pays.values()].sort(byAmount).map((p) => ({ ...p, share: pct(p.amount, totalPaid) })),
    types: [...types.values()].sort(byAmount),
    online: { orders: sum((d) => d.s.onlineOrders), amount: sum((d) => d.s.onlineAmount) },
    previous: prevMissing
      ? { range: cmp.range, label: 'kıyas dönemi uzakta saklanmıyor', netSales: null, receipts: null, change: null, unavailable: true }
      : { range: cmp.range, label: cmp.label, netSales: prevNet, receipts: prevReceipts, change: change(netSales, prevNet) },
    // Seçilen dönemin bir kısmı uzakta saklanmıyor: sayfa "uzakta yalnız … sonrası var" der
    ...(range.from < oldestRemoteDay(today) ? { availableFrom: oldestRemoteDay(today) } : {}),
  };
}

/** Dönemde geçmiş ciro günü varsa sayfanın notu: kaynak, gün sayısı, ilk ve son gün */
const historyNote = (days: DayRep[]) => {
  const span = historySpan(days);
  return span ? { history: span } : {};
};

/** Uzakta saklanan en eski gün: kasa yalnız son 400 günü iter (server/sync/cloud-reports.ts ile aynı sınır) */
export const oldestRemoteDay = (today: string) => addDays(today, -(REPORT_MAX_DAYS - 1));

const PARTS = [
  { key: 'sabah', label: 'Sabah', from: 6, to: 12 },
  { key: 'ogle', label: 'Öğle', from: 12, to: 17 },
  { key: 'aksam', label: 'Akşam', from: 17, to: 22 },
  { key: 'gece', label: 'Gece', from: 22, to: 30 },
];

/**
 * Raporlar › Saatlik (`hourlyReport`): tek günde gün başından geçen saat (ertesi gün sonda), çok günde 24 saat. Kapanış
 * dakikası olmayan geçmiş ciro günü (ModPOS, yalnız gün toplamı) saatlere girmez, gün sayısına ve haftanın günü
 * ortalamasına da girmez (kasadaki `hourlyReport` gibi)
 */
export function sumHourly(range: Range, days: DayRep[]) {
  const single = range.from === range.to;
  const counted = (d: DayRep) => (d.kaynak && !d.hours.length ? 0 : d.n);
  const offsets = new Map<number, { revenue: number; orders: number }>();
  for (const d of days) {
    for (const [raw, revenue, orders] of d.hours) {
      const off = single ? raw : raw % 24;
      const row = offsets.get(off) ?? { revenue: 0, orders: 0 };
      row.revenue += revenue;
      row.orders += orders;
      offsets.set(off, row);
    }
  }
  const length = [...offsets.keys()].reduce((a, x) => Math.max(a, x + 1), 24);
  const hours = Array.from({ length }, (_, offset) => ({ hour: (offset + ROLLOVER_HOUR) % 24, offset, nextDay: offset >= 24, revenue: offsets.get(offset)?.revenue ?? 0, orders: offsets.get(offset)?.orders ?? 0 }));
  const total = hours.reduce((a, h) => a + h.revenue, 0);
  const active = hours.filter((h) => h.orders > 0);
  const weekdayOf = (date: string) => ((new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7) + 1;
  const week = Array.from({ length: 7 }, (_, i) => ({ weekday: i + 1, days: 0, hours: Array.from({ length: 24 }, () => 0) }));
  for (const d of days) {
    const w = week[weekdayOf(d.date) - 1]!;
    w.days += counted(d);
    for (const [hour, v] of d.clock) w.hours[hour] = (w.hours[hour] ?? 0) + v;
  }
  for (const w of week) if (w.days > 1) w.hours = w.hours.map((v) => Math.round(v / w.days));
  const parts = PARTS.map((p) => {
    const hs = hours.filter((h) => (h.hour >= p.from && h.hour < p.to) || (p.to > 24 && h.hour < p.to - 24));
    const revenue = hs.reduce((a, h) => a + h.revenue, 0);
    return { key: p.key, label: p.label, revenue, orders: hs.reduce((a, h) => a + h.orders, 0), share: pct(revenue, total) };
  });
  return {
    range,
    total,
    days: days.reduce((a, d) => a + counted(d), 0),
    hours,
    parts,
    busiest: active.length ? active.reduce((a, b) => (b.revenue > a.revenue ? b : a)) : null,
    quietest: active.length ? active.reduce((a, b) => (b.revenue <= a.revenue ? b : a)) : null,
    peaks: [...active].sort((a, b) => b.revenue - a.revenue).slice(0, 5),
    week,
  };
}

/**
 * Raporlar › Ürünler (`productReport`, maliyetsiz): kategori ve personel adı en yeni günden. Geçmiş cironun ürün listesi
 * AsilPOS ürünlerine karışmaz (indirim öncesi, dönem bloğu): ayrı `history` alanında
 */
export function sumProducts(range: Range, days: DayRep[], cat?: Record<string, string>, hist: HistoryProductsBlock | null = null) {
  const rows = new Map<string, { key: string; name: string; size: string; category: string; qty: number; revenue: number; complimentary: number; voided: number }>();
  for (const d of days) {
    for (const [key, name, size, category, qty, revenue, comp, voided] of d.prod) {
      const row = rows.get(key) ?? { key, name, size, category, qty: 0, revenue: 0, complimentary: 0, voided: 0 };
      // Kategori kasadaki gibi bugünkü (ürün kimliği anahtarın başı); eski kasanın itmesinde harita yoksa günün kendisi
      row.category = cat ? (cat[key.slice(0, key.lastIndexOf('|'))] ?? '') : category;
      row.qty += qty;
      row.revenue += revenue;
      row.complimentary += comp;
      row.voided += voided;
      rows.set(key, row);
    }
  }
  const list = [...rows.values()].filter((r) => r.qty > 0 || r.complimentary > 0 || r.voided > 0);
  const total = list.reduce((a, r) => a + r.revenue, 0);
  const cats = new Map<string, { name: string; qty: number; revenue: number }>();
  for (const r of list) {
    const k = r.category || 'Diğer';
    const c = cats.get(k) ?? { name: k, qty: 0, revenue: 0 };
    c.qty += r.qty;
    c.revenue += r.revenue;
    cats.set(k, c);
  }
  return {
    range,
    total,
    service: days.reduce((a, d) => a + d.s.svc, 0),
    products: list
      .sort((a, b) => b.revenue - a.revenue)
      .map((r) => ({ ...r, share: pct(r.revenue, total), avgPrice: r.qty ? Math.round(r.revenue / r.qty) : 0, cost: null, margin: null })),
    categories: [...cats.values()].sort((a, b) => b.revenue - a.revenue).map((c) => ({ ...c, share: pct(c.revenue, total) })),
    ...historyProducts(hist),
  };
}

/**
 * Ürünler'in geçmiş bloğu (shared/gecmis.ts `historyProductsBlock`, kasayla aynı): dönemi ya da ayları kapsıyorsa
 * satırlarıyla, yalnız bir kısmını kapsıyorsa not (liste günlere bölünemez)
 */
export function historyProducts(hist: HistoryProductsBlock | null) {
  return hist ? { history: hist } : {};
}

/** Raporlar › Personel (`staffReport`) */
export function sumStaff(range: Range, days: DayRep[]) {
  const rows = new Map<string, { userId: string; name: string; orders: number; revenue: number; voids: number; voidValue: number; comps: number; compValue: number; discounts: number; odenmez: number; odenmezValue: number }>();
  for (const d of days) {
    for (const [userId, name, orders, revenue, voids, voidValue, comps, compValue, discounts, odenmez, odenmezValue] of d.staff) {
      const r = rows.get(userId) ?? { userId, name, orders: 0, revenue: 0, voids: 0, voidValue: 0, comps: 0, compValue: 0, discounts: 0, odenmez: 0, odenmezValue: 0 };
      r.name = name;
      r.orders += orders;
      r.revenue += revenue;
      r.voids += voids;
      r.voidValue += voidValue;
      r.comps += comps;
      r.compValue += compValue;
      r.discounts += discounts;
      r.odenmez += odenmez;
      r.odenmezValue += odenmezValue;
      rows.set(userId, r);
    }
  }
  return { range, staff: [...rows.values()].sort((a, b) => b.revenue - a.revenue) };
}

/** İstenen dönem: kasadaki gibi (varsayılan bugün, ters verilirse çevrilir, en çok 400 gün); hatalıysa yanıt */
export function reportRange(url: URL, today: string): Range | Response {
  const from = url.searchParams.get('from') ?? today;
  const to = url.searchParams.get('to') ?? today;
  if (!isCalendarDate(from) || !isCalendarDate(to)) return fail(422, 'Tarih geçersiz', 'validation', 'tarih');
  const r = from <= to ? { from, to } : { from: to, to: from };
  if (dayCount(r) > REPORT_MAX_DAYS) return fail(422, `Rapor dönemi en çok ${REPORT_MAX_DAYS} gün olabilir; daha kısa bir aralık seçin`, 'range_too_long');
  return r;
}

/** Anahtarlar parça parça MGET (60'ar): yanıt anahtarların sırasıyla, olmayan null */
async function mgetAll(keys: string[]): Promise<(string | null)[]> {
  const out: (string | null)[] = [];
  for (let i = 0; i < keys.length; i += MGET_CHUNK) {
    const part = keys.slice(i, i + MGET_CHUNK);
    const raw = ((await redis('MGET', ...part)) as (string | null)[] | null) ?? [];
    for (let j = 0; j < part.length; j++) out.push(raw[j] ?? null);
  }
  return out;
}

/** Okunan kayıtlar (gün yoksa atlanır: iş günü açılmamış tarih; bozuk kayıt atlanır) */
function parsed<T>(raws: (string | null)[]): T[] {
  const out: T[] = [];
  for (const x of raws) {
    if (!x) continue;
    try {
      out.push(JSON.parse(x) as T);
    } catch {
      /* bozuk kayıt atlanır */
    }
  }
  return out;
}
const byDate = (days: DayRep[]) => days.sort((a, b) => (a.date < b.date ? -1 : 1));

/** Gelen günün biçimi: dizi alanları ve sayılar (kasa kendi biçimini yazar; bozuk kayıt saklanmaz) */
function validDay(d: unknown): d is DayRep {
  if (!d || typeof d !== 'object') return false;
  const x = d as Partial<DayRep>;
  return (
    x.v === 1 &&
    typeof x.date === 'string' &&
    isCalendarDate(x.date) &&
    typeof x.at === 'number' &&
    typeof x.n === 'number' &&
    !!x.s &&
    typeof x.s.rev === 'number' &&
    ['pay', 'types', 'kdv', 'closes', 'prod', 'hours', 'clock', 'staff', 'z'].every((k) => Array.isArray((x as Record<string, unknown>)[k])) &&
    // Geçmiş ciro günü (kasanın ittiği ModPOS günü): kaynak adı ve önceki programın Z numarası kısa metin
    (x.kaynak === undefined || (typeof x.kaynak === 'string' && x.kaynak.length > 0 && x.kaynak.length <= 40)) &&
    (x.zText === undefined || (typeof x.zText === 'string' && x.zText.length <= 40)) &&
    (x.indirimBilinmiyor === undefined || x.indirimBilinmiyor === true) &&
    // Geçmiş gününün taşıdığı dönem ürün listesi (kasanın lafmaliyet'ten aldığı ModPOS listesi) ve ayının listesi
    (x.urunler === undefined || (x.kaynak !== undefined && validPushedProducts(x.urunler))) &&
    (x.urunlerAy === undefined || (x.kaynak !== undefined && validPushedMonth(x.urunlerAy) && x.date.slice(0, 7) === x.urunlerAy.ay))
  );
}

/** Kasanın itmesi: imzalı, gzip; eski özet (aynı günün daha önce kurulmuşu) yenisini ezmez */
async function storeReports(req: Request, body: string, kafe: Kafe): Promise<Response> {
  let push: RemoteReportPush;
  try {
    push = JSON.parse(gunzipSync(Buffer.from((JSON.parse(body) as { gz: string }).gz, 'base64')).toString('utf8')) as RemoteReportPush;
  } catch {
    return fail(400, 'Rapor okunamadı', 'bad_body');
  }
  if (!push || push.v !== 1 || !yazilabilir(String(push.shop)) || !isCalendarDate(String(push.today)) || typeof push.at !== 'number' || !Array.isArray(push.days)) {
    return fail(400, 'Rapor biçimi geçersiz', 'bad_body');
  }
  if (push.days.length > REPORT_PUSH_MAX_DAYS) return fail(413, 'Bir itmede en çok 31 gün', 'too_large');
  // İleri tarihli itme ya da gün saklanmaz: saklansaydı kasanın gerçek itmeleri eski sayılıp yazılmazdı (özetteki kural)
  const nowMs = Date.now();
  if (push.at > nowMs + SKEW_S * 1000 || push.days.some((d) => typeof (d as { at?: unknown } | null)?.at === 'number' && (d as { at: number }).at > nowMs + SKEW_S * 1000)) {
    return fail(400, 'Raporun saati sunucudan ileride', 'future');
  }
  // Ek sekmelerin verisi ayrı anahtarda (Ciro ve Ürünler her açılışta onu okumaz)
  const extras = new Map<string, RemoteDayExtra>();
  /** Saklanmayan günler ve neden (kasa ekranda gösterir): gün özeti ya da ek veri sınırı aştı */
  const skippedDates: { date: string; why: 'day' | 'extra' }[] = [];
  const days = push.days
    .filter(validDay)
    .map((d) => {
      const { x, ...rest } = d;
      if (x && typeof x === 'object') {
        if (JSON.stringify(x).length <= REPORT_EXTRA_MAX_BYTES) extras.set(d.date, x);
        else skippedDates.push({ date: d.date, why: 'extra' });
      }
      return rest as DayRep;
    })
    .filter((d) => {
      if (JSON.stringify(d).length <= REPORT_DAY_MAX_BYTES) return true;
      skippedDates.push({ date: d.date, why: 'day' });
      return false;
    });
  const nowS = Math.floor(nowMs / 1000);
  const keys = days.map((d) => reportDayKey(push.shop, d.date));
  // Kasanın "bugün"ü ve günlerin eski hâli tek okumada; dükkânın şube bağı aynı anda (sürüm hash'inde, `bagAlani`)
  const [[meta, ...existing], rawBag] = await Promise.all([mgetAll([reportMetaKey(push.shop), ...keys]), redis('HGET', VERSIONS_KEY, bagAlani(push.shop))]);
  // Şubeye bağlı dükkânın raporunu yalnız o şubenin kendi anahtarı yazar (api/_kafe.ts)
  const red = await dukkanErisimi(req, kafe, push.shop, rawBag);
  if (red) return red;
  let stored = 0;
  for (const [i, d] of days.entries()) {
    const expireAt = Math.floor(dayStartMs(addDays(d.date, REPORT_KEEP_DAYS)) / 1000);
    if (expireAt <= nowS) continue;
    const old = existing[i];
    if (old) {
      try {
        // İleri tarihli eski kayıt (bu düzeltmeden önce) yenisini kilitlemez
        const oldAt = ileriyiAt((JSON.parse(old) as DayRep).at, nowMs);
        if (oldAt != null && oldAt > d.at) continue;
      } catch {
        /* bozuksa üzerine yazılır */
      }
    }
    await redis('SET', keys[i]!, JSON.stringify(d), 'EXAT', expireAt);
    const x = extras.get(d.date);
    // Ek veri gelmediyse (sınırı aştı) aynı günün eski ek verisi silinir: sekmeler Ciro'yla çelişen eski listeyi göstermez
    if (x) await redis('SET', reportExtraKey(push.shop, d.date), JSON.stringify(x), 'EXAT', expireAt);
    else await redis('DEL', reportExtraKey(push.shop, d.date));
    stored += 1;
  }
  const prevAt = (meta ? ileriyiAt((JSON.parse(meta) as { at?: number }).at, nowMs) : null) ?? 0;
  const cat = push.cat && typeof push.cat === 'object' ? push.cat : undefined;
  // Geçmiş gün yeniden geldiyse (ilk bağlanışta 31 gün) bu örnekteki kıyas belleği eskidir
  for (const k of statsDayCache.keys()) if (k.startsWith(`${push.shop}|`)) statsDayCache.delete(k);
  if (push.at >= prevAt) await redis('SET', reportMetaKey(push.shop), JSON.stringify({ today: push.today, at: push.at, ...(cat ? { cat } : {}) }), 'EX', REPORT_KEEP_DAYS * 86400);
  return json({ ok: true, stored, skipped: push.days.length - stored, skippedDates });
}

/**
 * Gerçek oturumun salt okunur uçları: seçili dükkânın raporları, canlı özeti ve dükkân listesi. Oturum bilgisi ve
 * bar ekranının boş sekmeleri Redis'e gitmez; dükkânı başlıkta gelen rapor sürüm okumaz
 */
async function viewer(req: Request, path: string, url: URL, versions: () => Promise<Versions>, kapsam: Kapsam = null): Promise<Response> {
  if (path === 'auth/me') return json(ME);
  if (path === 'uzaktan/dukkanlar') return json(await shopList(await versions()));
  if (path === 'uzaktan/tumu') return serveTumu(req, await versions(), url.origin);
  // Özet yalnız aktif fişleri taşır: bar ekranının Geçmiş ve Hazır sekmesi uzakta boş
  if (path === 'kitchen' && (url.searchParams.get('history') === '1' || url.searchParams.get('ready') === '1')) return json([]);
  const asked = shopHeader(req);
  if (asked === TUMU) {
    // "Tümü": tek şubede seçimsiz gibi; birden çok şubede yalnız açılış verisi (bir şubeden) ve durum, tek şubelik ekran 409
    const vs = await versions();
    const ids = liveShops(vs);
    if (ids.length < 2) {
      const tek = viewShop(req, vs, kapsam);
      if (!tek) return json(UYE_SUBESIZ, 404);
      return (await serveReports(path, url, null, tek)) ?? serveLive(req, path, url, tek, vs);
    }
    if (path === 'bootstrap' || path === 'uzaktan/durum') return serveLive(req, path, url, temsilci(ids, vs), vs);
    return fail(409, 'Tümü seçili: bu ekran tek şubeyi gösterir, bir şube seçin', 'sube_secilmeli');
  }
  if (asked && kapsamda(kapsam, asked) && REPORT_RE.test(path)) return (await serveReports(path, url, null, asked))!;
  const vs = await versions();
  const shop = viewShop(req, vs, kapsam);
  if (!shop) return json(UYE_SUBESIZ, 404);
  return (await serveReports(path, url, null, shop)) ?? serveLive(req, path, url, shop, vs);
}

/** Koşullu yanıtın sürüm etiketi; biçim değişirse ETAG_V artar (eski etiketler tutmaz) */
const ETAG_V = 1;
const LIVE_TAGGED = /^(reports\/patron|floor|kitchen|kitchen\/board|orders\/[A-Za-z0-9]+)$/;
/**
 * Canlı ucun etiketi: özetin sürümü; açılış verisinin kendi içerik özeti (menü, masa ve gün değişmedikçe aynı). Patron
 * panelinin kıyası geçmiş ciroyu da okur (`withStats`): etiket geçmişin yükleme anını taşır, yeni yükleme 304'ün
 * arkasında kalmaz
 */
export function liveTag(path: string, shop: string, v: SnapVersion, history?: number): string | null {
  if (path === 'bootstrap') return `"${ETAG_V}.${shop}.${v.b ? `b${v.b}` : `a${v.at}`}"`;
  if (path === 'reports/patron' && history) return `"${ETAG_V}.${shop}.${v.at}.g${history}"`;
  return LIVE_TAGGED.test(path) ? `"${ETAG_V}.${shop}.${v.at}"` : null;
}
const notModified = (req: Request, tag: string) =>
  (req.headers.get('if-none-match') ?? '')
    .split(',')
    .some((t) => t.trim().replace(/^W\//, '') === tag);

/**
 * Canlı özetin uçları (patron paneli, salon, bar, adisyon, açılış verisi). İstemcinin etiketi sürümle aynıysa 304:
 * yalnız sürüm okunmuştur, özet okunmaz. Değiştiyse özet okunur, zaman damgaları sürüme çekilir (`freshen`).
 * Sürüm var ama özet yoksa (7 gün itme olmadı, süresi doldu) sürüm silinir: kasa bir sonraki itmede özeti yazar
 */
async function serveLive(req: Request, path: string, url: URL, shop: string, vs: Versions): Promise<Response> {
  const v = vs.legacy ? null : (vs.map[shop] ?? null);
  if (path === 'uzaktan/durum' && v) return json({ at: v.at, demo: false });
  const tag = v ? liveTag(path, shop, v, vs.gecmis?.[shop]) : null;
  if (tag && notModified(req, tag)) return new Response(null, { status: 304, headers: { etag: tag, 'cache-control': 'no-store' } });
  const snap = vs.legacy && shop === REPORT_SHOP && vs.snap ? vs.snap : await snapshot(shop);
  if (!snap && v) await redis('HDEL', VERSIONS_KEY, shop);
  const fresh = snap ? freshen(snap, v) : null;
  const res = serve(fresh && path === 'reports/patron' ? await withStats(shop, fresh, vs.gecmis?.[shop]) : fresh, path, url, false);
  if (tag && res.status === 200) res.headers.set('etag', tag);
  return res;
}

/**
 * Eski kasa (bu sürümden önceki derleme) patron özetine kıyas girdisini (`stats`) koymaz: patron panelinin Kıyas kartı,
 * hafta ve ay toplamı boş kalmasın diye girdi burada, bulutta zaten duran gün raporlarından kurulur
 * (shared/remote-calc.ts `statsFromReports`; ekran bunu `stats.src === 'rapor'` ile ayırır). Yeni kasanın özetine
 * dokunulmaz. Yoklama eklemez: yalnız özetin zaten okunduğu yanıtta (sürüm değişti, 304 değil) çalışır; geçmiş günler
 * değişmediğinden okunan günler işlev örneğinin belleğinde yarım saat tutulur (dükkân ve kasanın bugünü başına bir
 * okuma, en çok ~65 anahtar, iki MGET). Okuma düşerse özet olduğu gibi döner: ekran özetin iki rakamıyla çizer
 */
const STATS_CACHE_MS = 30 * 60_000;
/** Dükkân ve kasanın bugünü → geçmiş günlerin kıyasa giren alanları (raporun tamamı bellekte tutulmaz) */
export const statsDayCache = new Map<string, { at: number; days: StatsDayReport[] }>();

/**
 * Dükkânın geçmiş cirosu (shared/gecmis.ts; sahibin Merkez'den bir kez yüklediği, AsilPOS'tan önceki günler). `stamp`
 * sürüm karmasındaki işaret (yükleme anı): işaret yoksa okunmaz, varsa kayıt işlev örneğinin belleğinde işaret
 * değişene dek durur (dükkân başına tek GET). Okuma düşerse geçmiş yok sayılır, bir sonraki istekte yeniden denenir
 */
export const historyCache = new Map<string, { stamp: number; days: HistoryDay[] | null }>();
async function historyOf(shop: string, stamp: number | undefined): Promise<HistoryDay[] | null> {
  if (!stamp) return null;
  const hit = historyCache.get(shop);
  if (hit && hit.stamp === stamp) return hit.days;
  try {
    const days = readHistory((await redis('GET', historyKey(shop))) as string | null);
    historyCache.set(shop, { stamp, days });
    return days;
  } catch {
    return null;
  }
}

async function statsDays(shop: string, today: string, stamp: number | undefined): Promise<StatsDayReport[]> {
  const key = `${shop}|${today}|${stamp ?? 0}`;
  const hit = statsDayCache.get(key);
  if (hit && Date.now() - hit.at < STATS_CACHE_MS) return hit.days;
  const dates = reportStatsDates(today).all;
  // Geçmiş cirosu olan dükkânda kayıt aynı MGET'te okunur (ek komut yok)
  const raws = await mgetAll([...dates.map((d) => reportDayKey(shop, d)), ...(stamp ? [historyKey(shop)] : [])]);
  const history = stamp ? readHistory(raws.pop()) : null;
  const own = parsed<DayRep>(raws).map((r): StatsDayReport => ({ date: r.date, n: r.n, closed: r.closed, s: { rev: r.s.rev, receipts: r.s.receipts }, closes: r.closes, hours: r.hours }));
  const days = fillHistory(dates, own, history, today, historyStatsDay);
  for (const k of statsDayCache.keys()) if (k.startsWith(`${shop}|`)) statsDayCache.delete(k);
  statsDayCache.set(key, { at: Date.now(), days });
  return days;
}

async function withStats(shop: string, snap: Snapshot, stamp?: number): Promise<Snapshot> {
  const patron = snap.patron as Partial<StatsPatron> & { stats?: unknown };
  if (!patron || typeof patron !== 'object' || typeof patron.date !== 'string' || !isCalendarDate(patron.date)) return snap;
  try {
    // Yeni kasa kıyas girdisini kendi kurar; ona yalnız geçmiş ciro (AsilPOS'tan önceki günler) katılır
    if (patron.stats) {
      const history = await historyOf(shop, stamp);
      return history ? { ...snap, patron: { ...snap.patron, stats: mergeHistoryStats(patron.stats as PatronStats, patron.date, history) } } : snap;
    }
    const stats = statsFromReports(patron as StatsPatron, await statsDays(shop, patron.date, stamp));
    return { ...snap, patron: { ...snap.patron, stats } };
  } catch {
    return snap;
  }
}

/**
 * Seçicide görünen dükkânlar: özeti hâlâ duran (özetin son yazımı ya da süre uzatması, `w`, özetin ömründen yeni; eski
 * kayıtta kasanın son itmesi). Merkez'e bağlanmadan önceki `default` özeti ya da kaldırılan kasa yedi gün sonra listeden
 * kendiliğinden düşer
 */
export function liveShops(vs: Versions, now = Date.now()): string[] {
  return Object.keys(vs.map).filter((id) => now - (vs.map[id]!.w || vs.map[id]!.at) <= SNAPSHOT_TTL_S * 1000);
}

/** Merkez'deki kayıt ve nabız (ad, son görülme, sürüm): tek MGET; okunamayan alan null */
type MerkezSatiri = { ad: string | null; sonGorulme: number | null; surum: string | null; build: number | null; sabit: boolean };
async function merkezBilgisi(ids: string[]): Promise<Map<string, MerkezSatiri>> {
  const out = new Map<string, MerkezSatiri>();
  if (!ids.length) return out;
  const raws = ((await redis('MGET', ...ids.flatMap((id) => [`${REDIS_ONEKI}merkez:kurulum:${id}`, `${REDIS_ONEKI}merkez:durum:${id}`]))) as (string | null)[] | null) ?? [];
  const read = (raw: string | null | undefined): Record<string, unknown> => {
    try {
      const v = raw ? (JSON.parse(raw) as unknown) : null;
      return v && typeof v === 'object' ? (v as Record<string, unknown>) : {};
    } catch {
      return {};
    }
  };
  ids.forEach((id, i) => {
    const v = { ...read(raws[2 * i]), ...read(raws[2 * i + 1]) };
    out.set(id, {
      ad: typeof v.ad === 'string' && v.ad.trim() ? v.ad.trim() : null,
      sonGorulme: typeof v.lastSeen === 'number' ? v.lastSeen : null,
      surum: typeof v.surum === 'string' ? v.surum : null,
      build: Number.isInteger(v.build) ? (v.build as number) : null,
      // Sahibin sabitlediği sürüm (GERİ1; Uzaktan'dan kaldırılmadıysa): geride sayılmaz
      sabit: !!etkinSabit({ sabit: sabitlemeOku(v.sabit), sabitKaldirildi: Number.isInteger(v.sabitKaldirildi) ? (v.sabitKaldirildi as number) : null }),
    });
  });
  return out;
}

/** Dükkân seçicinin listesi: veri gönderen dükkânlar, Merkez'deki adlarıyla, yoksa kasanın bildirdiği adla (anahtar dönmez) */
async function shopList(vs: Versions): Promise<{ id: string; ad: string | null; at: number }[]> {
  const ids = liveShops(vs);
  if (!ids.length) return [];
  const raws = (await redis('MGET', ...ids.map((id) => `${REDIS_ONEKI}merkez:kurulum:${id}`))) as (string | null)[];
  return ids
    .map((id, i) => {
      let ad: string | null = null;
      try {
        ad = raws[i] ? ((JSON.parse(raws[i]!) as { ad?: string | null }).ad ?? null) : null;
      } catch {
        ad = null;
      }
      return { id, ad: ad || vs.map[id]!.a || null, at: vs.map[id]!.at };
    })
    .sort((a, b) => (a.ad ?? '\uffff').localeCompare(b.ad ?? '\uffff', 'tr') || (a.id < b.id ? -1 : 1));
}

/**
 * "Tümü" (`GET /api/uzaktan/tumu`): şubelerin bugünkü rakamları, toplamı ve şube şube kırılım (ciro, adisyon, açık hesap,
 * gün açık mı, son itme, Merkez'deki son görülme ve sürüm). Büyük özet okunmaz: rakamlar sürüm kaydında (`s`), Merkez
 * bilgisi tek MGET. Yanıt içerik özetiyle etiketlenir (değişmediyse 304). Toplam shared/uzaktan-sube.ts `tumuToplami`
 */
async function serveTumu(req: Request, vs: Versions, origin: string): Promise<Response> {
  const ids = liveShops(vs);
  const merkez = await merkezBilgisi(ids);
  // Geride kalan kasa (TUT-1): kanalın son derlemesi ve listesi bellekte bir dakika; yalnız Merkez'de sürümü bilinen
  // şube varsa okunur. Okunamazsa satırda uyarı yok (iddia yok)
  const surumlu = [...merkez.values()].some((m) => m.build != null);
  const [son, liste] = surumlu ? await Promise.all([latestRelease(origin).catch(() => null), surumListesiOf(origin).catch(() => null)]) : [null, null];
  const now = Date.now();
  const rows: TumuSube[] = ids.map((id) => {
    const v = vs.map[id]!;
    const m = merkez.get(id);
    const geride = m ? gerideKalma({ build: m.build, sabit: m.sabit }, son, liste?.surumler ?? null, now) : null;
    const para = subeParasi(v.p);
    return { id, ad: m?.ad || v.a || null, at: v.at, gunAcik: !!v.o, rakam: v.s ?? null, gun: gunuOku(v.g), sonGorulme: m?.sonGorulme ?? null, surum: m?.surum ?? null, build: m?.build ?? null, geride, ...(para ? { para } : {}), ...(v.dn === true ? { deneme: true as const } : {}) };
  });
  rows.sort((a, b) => (a.ad ?? '\uffff').localeCompare(b.ad ?? '\uffff', 'tr') || (a.id < b.id ? -1 : 1));
  const body = JSON.stringify(tumuToplami(rows));
  const tag = `"${ETAG_V}.${TUMU}.${createHash('sha256').update(body).digest('base64url').slice(0, 22)}"`;
  if (notModified(req, tag)) return new Response(null, { status: 304, headers: { etag: tag, 'cache-control': 'no-store' } });
  return new Response(body, { status: 200, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', etag: tag } });
}

/**
 * "Tümü" seçiliyken açılış verisi (kabuğun ayarları, menü) bir şubeden: ana para birimindeki (toplanan) şubelerden kimliğe
 * göre ilk dükkân; öyle şube yoksa kimliğe göre ilk dükkân. Sabit seçilir (en son veri göndereni almak her yoklamada başka
 * şubenin açılış verisini getirirdi)
 */
const temsilci = (ids: string[], vs: Versions) => {
  const sirali = [...ids].sort();
  return sirali.find((id) => !subeParasi(vs.map[id]?.p)) ?? sirali[0] ?? REPORT_SHOP;
};

const REPORT_RE = /^reports\/(summary|hourly|products|staff|prep|items|checks|refunds|platforms|export\.csv)$/;
/** Ek sekmeler: günlerin yanında ek verisini de okur */
const EXTRA_KINDS = new Set(['prep', 'items', 'checks', 'refunds', 'platforms', 'export.csv']);
type ReportMeta = { today: string; at: number; cat?: Record<string, string> };

/**
 * Raporlar sayfasının uçları; null: rapor yolu değil. Kasanın "bugün"ü, dönemin ve kıyas döneminin günleri ve ek
 * sekmelerin verisi tek okumada (60 anahtarlık MGET parçaları; Ciro'nun bugünü tek komut). Dönem verilmediyse
 * varsayılan dönem kasanın bugünü olduğundan önce o okunur
 */
async function serveReports(path: string, url: URL, demo: Snapshot | null, shop: string = REPORT_SHOP): Promise<Response | null> {
  const kind = REPORT_RE.exec(path)?.[1];
  if (!kind) return null;
  if (demo) {
    const today = String((demo.patron as { date?: string }).date ?? businessDateOf(demo.at));
    const r = reportRange(url, today);
    if (r instanceof Response) return r;
    return reportOf(kind, url, r, demoDays(demo).filter((d) => d.date >= r.from && d.date <= r.to), [], [], demo.at, today);
  }
  const readMeta = (raw: string | null | undefined): ReportMeta | null => {
    try {
      return raw ? (JSON.parse(raw) as ReportMeta) : null;
    } catch {
      return null;
    }
  };
  const explicit = url.searchParams.has('from') && url.searchParams.has('to');
  // Kasanın son itmesinin sürümü (nabız dahil; gün açıkken 5, kapalıyken 15 dakikada bir): rapor itmesi yalnız değişen
  // günde gider, "bugün" ve kıyasın "aynı saate kadar"ı onunla kasanın şimdiki zamanına yakın kalır (tek küçük komut)
  // Yalnız Ciro (kıyas) ve dönemi verilmemiş istek için: öteki sekmelerde verilen dönemin günleri yeter
  // CSV şubenin biçimiyle (KP-11): başka para birimli şubenin sürüm kaydı `p` taşır. Dönemi verilmiş CSV'de de okunur,
  // ama saate karışmaz (CSV'nin "bugün"ü eskisi gibi rapor itmesinden)
  const surumP = kind === 'summary' || kind === 'export.csv' || !explicit ? redis('HGET', VERSIONS_KEY, shop).then(parseVersion, () => null) : Promise.resolve(null);
  const pulseP = kind === 'summary' || !explicit ? surumP : Promise.resolve(null);
  let live = explicit ? null : readMeta((await redis('GET', reportMetaKey(shop))) as string | null);
  const clock = (pulse: SnapVersion | null) => {
    const nowMs = pulse ? Math.max(live?.at ?? 0, pulse.at) : (live?.at ?? Date.now());
    // Açık gün yoksa kasadaki gibi saatin iş günü; sürüm gün tarihini taşımıyorsa (eski) rapor itmesinin günü
    const today = pulse ? (pulse.o ? (pulse.d ?? live?.today ?? businessDateOf(nowMs)) : businessDateOf(nowMs)) : (live?.today ?? businessDateOf(Date.now()));
    return { nowMs, today };
  };
  const pulse = explicit ? null : await pulseP;
  const r = reportRange(url, clock(pulse).today);
  if (r instanceof Response) return r;
  const dates = datesOf(r);
  // Kıyas dönemi yalnız dönemden çıkar (bugün ve saat yalnız etiketi ve kesimi belirler). Uzakta saklanmayan (kasa
  // yalnız son 400 günü iter) kıyas dönemi okunmaz: sumSummary "kıyas yok" der
  const cmpRange = kind === 'summary' ? remoteComparison(r, 0, '').range : null;
  const prevDates = cmpRange && cmpRange.from >= oldestRemoteDay(clock(pulse).today) ? datesOf(cmpRange) : [];
  const extraDates = EXTRA_KINDS.has(kind) ? dates : [];
  const raws = await mgetAll([
    ...(explicit ? [reportMetaKey(shop)] : []),
    ...dates.map((d) => reportDayKey(shop, d)),
    ...prevDates.map((d) => reportDayKey(shop, d)),
    ...extraDates.map((d) => reportExtraKey(shop, d)),
    // Geçmiş ciro (AsilPOS'tan önceki günler; shared/gecmis.ts): aynı MGET'te, ek komut yok
    historyKey(shop),
  ]);
  const store = readHistoryStore(raws.pop());
  const history = store?.gunler ?? null;
  const make = (d: HistoryDay) => historyReport(d, store!.kaynak);
  if (explicit) live = readMeta(raws.shift());
  const { nowMs, today } = clock(explicit ? await pulseP : pulse);
  const days = byDate(fillHistory(dates, parsed<DayRep>(raws.slice(0, dates.length)), history, today, make));
  const prev = byDate(fillHistory(prevDates, parsed<DayRep>(raws.slice(dates.length, dates.length + prevDates.length)), history, today, make));
  const extras = parsed<RemoteDayExtra>(raws.slice(dates.length + prevDates.length));
  const para = kind === 'export.csv' ? subeParasi((await surumP)?.p) : null;
  return reportOf(kind, url, r, days, prev, extras, nowMs, today, live?.cat, true, historyBlock(r, days, store?.urunler || store?.urunlerAylik?.length ? store : null, today), para ? csvBicimi(para.kesir) : TR_CSV);
}

/**
 * Geçmiş cironun ürün listesi bu dönemde nasıl görünür (kural shared/gecmis.ts `historyProductsBlock`, kasayla aynı).
 * Önce kasanın ittiği ModPOS günlerinden: ay ay listeler (`pushedHistoryMonths`; yeni kasa ve yeni panel), yoksa dönem
 * bloğu (`pushedHistoryBlock`); ikisi de yoksa buluttaki elle yüklenmiş kayıttan. Bloğun ya da ayın günlerinin hepsi
 * raporda geçmiş günü olarak duruyorsa tam, değilse not
 */
function historyBlock(r: Range, days: DayRep[], store: { kaynak: string; gunler: HistoryDay[]; urunler?: HistoryProducts; urunlerAylik?: HistoryMonthProducts[] } | null, today: string): HistoryProductsBlock | null {
  const pushed = pushedHistoryBlock(r, days);
  const months = pushedHistoryMonths(days);
  if (months) return historyProductsBlock(months.kaynak, r, pushed, months.months);
  if (pushed) return historyProductsBlock(pushed.kaynak, r, pushed, null);
  if (!store?.urunler && !store?.urunlerAylik?.length) return null;
  const history = store.gunler.filter((d) => d.date < today);
  const shown = store.urunler ? historyProductsShown(store.urunler, r, history, days) : null;
  const storeMonths = store.urunlerAylik?.map((m) => ({ ...m, ok: historyProductsShown(m, r, history, days) === 'tam' }));
  return historyProductsBlock(store.kaynak, r, store.urunler && shown ? { block: store.urunler, shown } : null, storeMonths);
}

/**
 * Kasanın ittiği geçmiş günlerinin ay listeleri (server/sync/cloud-reports.ts `historyDayReport`, `urunlerAy`): ayın
 * listesindeki her geçmiş günü ayı, aralığı ve ayın giden geçmiş günü sayısını (`n`) taşır, satırları yalnız biri. Ay
 * başına en yeni günün işareti geçer; ay ancak aynı aralığı taşıyan `n` gün raporda duruyor ve satırlı gün de
 * aralarındaysa `ok` (biri gidemediyse ya da AsilPOS günüyle değiştiyse ay o günü de sayardı). Dönemde işaret taşıyan gün
 * yoksa null (eski kasa ya da eski panel: dönem bloğunun kuralı)
 */
export function pushedHistoryMonths(days: DayRep[]): { kaynak: string; months: (HistoryMonthProducts & { ok: boolean })[] } | null {
  const latest = new Map<string, DayRep>();
  for (const d of days) {
    const a = d.kaynak ? d.urunlerAy : undefined;
    if (!a) continue;
    const cur = latest.get(a.ay);
    if (!cur || d.at > cur.at) latest.set(a.ay, d);
  }
  if (!latest.size) return null;
  let kaynak = '';
  let kaynakAt = -Infinity;
  const months: (HistoryMonthProducts & { ok: boolean })[] = [];
  for (const [ay, top] of latest) {
    const { from, to, tam, n } = top.urunlerAy!;
    if (top.at > kaynakAt) [kaynak, kaynakAt] = [top.kaynak!, top.at];
    const same = days.filter((d) => d.kaynak && d.urunlerAy?.ay === ay && d.urunlerAy.from === from && d.urunlerAy.to === to);
    let rows: HistoryProducts['rows'] | null = null;
    let rowsAt = -Infinity;
    for (const d of same) if (d.urunlerAy!.rows && d.at > rowsAt) [rows, rowsAt] = [d.urunlerAy!.rows, d.at];
    months.push({ ay, from, to, tam, rows: rows ?? [], ok: same.length >= n && rows != null });
  }
  return { kaynak, months };
}

/**
 * Kasanın ittiği geçmiş günlerinin dönem ürün listesi (server/sync/cloud-reports.ts `historyDayReport`): bloğun
 * dönemindeki her geçmiş günü dönemi ve dönemin geçmiş günü sayısını (`n`) taşır, satırları yalnız biri. En yeni günün
 * işareti geçer; seçilen dönem bloğun hepsini kapsıyor, aynı dönemi taşıyan `n` gün raporda duruyor ve satırları taşıyan
 * gün de aralarındaysa tam (biri gidemediyse, AsilPOS günüyle ya da buluttaki elle yüklenmiş günle değiştiyse blok o günü
 * de sayardı: not). Dönemde işaret taşıyan gün yoksa null
 */
export function pushedHistoryBlock(r: Range, days: DayRep[]): HistoryBlock | null {
  let latest: DayRep | null = null;
  for (const d of days) if (d.kaynak && d.urunler && (!latest || d.at > latest.at)) latest = d;
  if (!latest?.urunler) return null;
  const { from, to, n } = latest.urunler;
  const same = days.filter((d) => d.kaynak && d.urunler?.from === from && d.urunler.to === to);
  // Satırlar: aynı dönemi taşıyan günlerden satırlısı (birden çoksa en yenisi)
  let rows: HistoryProducts['rows'] | null = null;
  let rowsAt = -Infinity;
  for (const d of same) if (d.urunler!.rows && d.at > rowsAt) [rows, rowsAt] = [d.urunler!.rows, d.at];
  const full = r.from <= from && r.to >= to && same.length >= n && rows != null;
  return { kaynak: latest.kaynak!, block: { from, to, rows: rows ?? [] }, shown: full ? 'tam' : 'kismi' };
}

function reportOf(kind: string, url: URL, r: Range, days: DayRep[], prev: DayRep[], extras: RemoteDayExtra[], nowMs: number, today: string, cat?: Record<string, string>, remote = false, hist: HistoryProductsBlock | null = null, csv: CsvBicim = TR_CSV): Response {
  // Dönemin bir kısmı uzakta saklanmıyor (kasa yalnız son 400 günü iter): her JSON yanıt en eski günü taşır, sayfa
  // "uzakta yalnız … sonrası var" der. 422 değil: dönemin kalan kısmı yine işe yarar
  const avail = remote && r.from < oldestRemoteDay(today) ? oldestRemoteDay(today) : null;
  const out = (data: object) => json(avail ? { ...data, availableFrom: avail } : data);
  if (kind === 'summary') return out(sumSummary(r, days, prev, nowMs, today, hist));
  if (kind === 'hourly') return out(sumHourly(r, days));
  if (kind === 'products') return out(sumProducts(r, days, cat, hist));
  if (kind === 'staff') return out(sumStaff(r, days));
  return serveExtra(kind, url, r, days, extras, cat, out, csv);
}

/**
 * Geçmiş ciro günlerinin (ModPOS) kalem kaydı yoktur, yalnız gün toplamları: kalem listeleri o günleri not olarak söyler.
 * İndirim ve İkram listesi toplamıyla (Ciro dökümüyle çelişmesin; indirimi bilinmeyen föy günü de sayılır), İptal ve
 * Happy hour tutarsız. Dönemde geçmiş günü yoksa not yok (kasadaki server/routes/reports.ts `historyItems` ile aynı)
 */
export function historyItems(kind: string, days: DayRep[]): { history?: { kaynak: string; days: number; amount?: number; indirimBilinmiyor?: number } } {
  const hist = days.filter((d) => d.kaynak && d.n > 0);
  if (!hist.length) return {};
  const base = { kaynak: hist[0]!.kaynak!, days: hist.length };
  if (kind !== 'indirim' && kind !== 'ikram') return { history: base };
  const amount = hist.reduce((a, d) => a + (kind === 'indirim' ? d.s.disc : d.s.comp), 0);
  const unknown = kind === 'indirim' ? hist.filter((d) => d.indirimBilinmiyor).length : 0;
  return { history: { ...base, amount, ...(unknown ? { indirimBilinmiyor: unknown } : {}) } };
}

/** Adisyonlar: geçmiş ciro günlerinin fişi listede yok, sayısı notta (Ciro'nun adisyon sayısıyla çelişmesin) */
export function historyChecks(days: DayRep[]): { history?: { kaynak: string; days: number; receipts: number } } {
  const hist = days.filter((d) => d.kaynak && d.n > 0);
  return hist.length ? { history: { kaynak: hist[0]!.kaynak!, days: hist.length, receipts: hist.reduce((a, d) => a + d.s.receipts, 0) } } : {};
}

const PLATFORM_ORDER = ['yemeksepeti', 'getir', 'trendyol', 'migros'];
const istanbulHourFmt = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Istanbul', hour: '2-digit', hourCycle: 'h23' });
const istanbulHour = (ms: number) => Number(istanbulHourFmt.format(new Date(ms))) % 24;

/**
 * Ek sekmeler (hazırlama, kalem listeleri, adisyonlar, iadeler, platformlar, CSV): günlük veri shared/remote-calc.ts
 * ile kasadaki dönem raporunun kuralıyla birleşir. Eski kasanın günlerinde ek veri yoksa o günler boş sayılır
 */
function serveExtra(kind: string, url: URL, r: Range, days: DayRep[], extras: RemoteDayExtra[], cat?: Record<string, string>, out: (data: object) => Response = json, csv: CsvBicim = TR_CSV): Response {
  // Kasada sınırı aşınca kısaltılan listeler: düşen satırlar toplamda sayılır, liste "kısaltıldı" der
  const items = (k: 'iptal' | 'ikram' | 'indirim' | 'happy') => {
    const rows = mergeRows<ItemListRow>(extras.map((x) => x.lists?.[k] ?? []));
    const cut = extras.map((x) => x.cut?.[k]).filter((c) => c != null);
    const total = rows.reduce((a, x) => a + x.value, 0) + cut.reduce((a, c) => a + c.value, 0);
    const count = rows.length + cut.reduce((a, c) => a + c.count, 0);
    return { range: r, total, count, rows, odenmezPeople: k === 'ikram' ? mergeOdenmez(extras.map((x) => x.odenmez ?? [])) : [], ...(cut.length ? { truncated: true } : {}), ...historyItems(k, days) };
  };
  const checks = (limit: number | null) => {
    const merged = mergeChecks(extras.map((x) => (x.checks ?? []) as CheckRow[]), limit, days.flatMap((d) => d.xpay ?? []));
    const cut = extras.reduce((a, x) => a + (x.cut?.checks ?? 0), 0);
    return { range: r, ...merged, count: merged.count + cut, ...(cut ? { truncated: true } : {}), ...historyChecks(days) };
  };
  const platforms = () => {
    const cross = crossPayIn(days.flatMap((d) => d.xpay ?? []), r.from, r.to).byPlatform;
    const lists = extras.map((x) => x.plat?.rows ?? []);
    // Gün aşırı tahsilat (adisyon başka günde, dönemin içinde): platformun ya da kasanın tahsilatına eklenir
    const extra = [...cross.entries()].map(([platform, v]) => {
      const label = lists.flat().find((x) => x.platform === platform)?.label ?? platform;
      return { platform, label, orders: 0, revenue: 0, discounts: 0, platformDiscount: 0, collectedByPlatform: v.platform, collectedAtCounter: v.counter, open: { orders: 0, amount: 0 }, missed: { orders: 0, amount: 0, rejected: 0, expired: 0, cancelled: 0, unrecorded: 0 } };
    });
    // Platformun payı AsilPOS günlerinin cirosundan: geçmiş ciro gününün (ModPOS) platform kaydı yok (kasadaki gibi)
    const netSales = days.filter((d) => !d.kaynak).reduce((a, d) => a + d.s.rev, 0);
    const pending = extras.reduce((a, x) => a + (x.plat?.pending ?? 0), 0);
    return { range: r, ...mergePlatforms([...lists, extra], netSales, pending, PLATFORM_ORDER) };
  };
  if (kind === 'prep') {
    const done = extras.flatMap((x) => x.prep?.done ?? []);
    return out({ range: r, ...prepFrom(done, extras.flatMap((x) => x.prep?.hand ?? []), istanbulHour) });
  }
  if (kind === 'items') {
    const k = url.searchParams.get('kind');
    if (k !== 'iptal' && k !== 'ikram' && k !== 'indirim' && k !== 'happy') return fail(400, 'Liste türü anlaşılamadı', 'bad_query');
    return out(items(k));
  }
  if (kind === 'checks') return out(checks(300));
  if (kind === 'refunds') {
    const rows = mergeRows<RemoteDayExtra['refunds'][number]>(extras.map((x) => x.refunds ?? []));
    return out({ range: r, total: rows.reduce((a, x) => a + x.amount, 0), count: rows.length, rows });
  }
  if (kind === 'platforms') return out(platforms());
  // CSV: kasadaki satırlar (shared/report-csv.ts); maliyet ve komisyon yok. Biçim şubenin: Türk lirası şubede Excel'in Türkçe
  // ayarı (bugünkü), başka para birimli şubede virgül ayraç, noktalı ondalık, şubenin kesri (kasanın işlem kodları listesi gibi)
  const type = url.searchParams.get('type') ?? '';
  if (!(CSV_TYPES as readonly string[]).includes(type)) return fail(400, 'CSV türü anlaşılamadı', 'bad_query');
  const t = type as CsvType;
  // Başlıklar, sabit değerler ve dosya adı indirenin ekranının dilinde (`dil`; yoksa Türkçe); mağazanın sözünü ekran söyler (`magaza`)
  const dil = csvDili(url.searchParams.get('dil'));
  const rep = t === 'urunler' ? sumProducts(r, days, cat) : t === 'adisyonlar' ? checks(null) : t === 'saatlik' ? sumHourly(r, days) : t === 'platformlar' ? platforms() : items(t);
  return new Response(toCsv(csvRows(t, rep, false, csv, dil, url.searchParams.get('magaza') === '1'), csv), {
    headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="asilpos-${cevir(dil, `rapor.csv.dosya.${t}`)}-${r.from}_${r.to}.csv"`, 'cache-control': 'no-store' },
  });
}

/** Demo: örnek günün patron panelinden tek günlük özet (kafe bağlanınca gerçek günler) */
function demoDays(snap: Snapshot): DayRep[] {
  const p = snap.patron as { date?: string; netSales?: number; orders?: number; hourly?: number[]; payments?: { name: string; amount: number; count: number }[]; top?: { key: string; name: string; size: string; category: string; qty: number; revenue: number; complimentary: number; voided: number }[]; discounts?: number; complimentary?: number; voided?: number };
  if (!p.date) return [];
  const rev = p.netSales ?? 0;
  return [
    {
      v: 1,
      date: p.date,
      at: snap.at,
      n: 1,
      closed: false,
      z: [],
      s: { list: rev + (p.discounts ?? 0) + (p.complimentary ?? 0), gross: rev + (p.discounts ?? 0), comp: p.complimentary ?? 0, disc: p.discounts ?? 0, svc: 0, rev, odenmez: 0, zayi: 0, voided: p.voided ?? 0, receipts: p.orders ?? 0, items: (p.top ?? []).reduce((a, x) => a + x.qty, 0), tips: 0, guests: 0, tableSales: 0, paidClosed: rev, paidOpen: 0, onlineOrders: 0, onlineAmount: 0 },
      pay: (p.payments ?? []).map((x) => [x.name, '', x.amount, x.count]),
      types: [],
      kdv: [],
      closes: [],
      prod: (p.top ?? []).map((x) => [x.key, x.name, x.size, x.category, x.qty, x.revenue, x.complimentary, x.voided]),
      hours: (p.hourly ?? []).flatMap((v, hour) => (v ? [[(hour - ROLLOVER_HOUR + 24) % 24, v, 0] as [number, number, number]] : [])),
      clock: (p.hourly ?? []).flatMap((v, hour) => (v ? [[hour, v] as [number, number]] : [])),
      staff: [],
    },
  ];
}

// ─── Uçlar ───────────────────────────────────────────────────────────────────

const ME = {
  id: 'uzaktan',
  name: 'Patron (uzaktan)',
  role: 'patron',
  color: '#0c0e1b',
  permissions: ['patron.panel', 'siparis.al', 'mutfak.ekran', 'rapor.gor'],
  maxDiscountPct: 0,
};
/**
 * Üyenin oturumu: ortak kişi, (seçtiyse) hesabının ekran dili ve kapsamı tek şubeyse `tekSube` (dili seçilmemiş hesap ekranı
 * o şubenin dilinde). Dil seçmemiş, tek şubeyle sınırlı olmayan üyede ve sahipte yanıt bayt bayt `ME`
 */
const uyeMe = (k: Pick<Member, 'dil'> | null, kapsam: Kapsam = null) =>
  gecerliDil(k?.dil) || kapsam?.length === 1 ? { ...ME, ...(gecerliDil(k?.dil) ? { dil: k.dil } : {}), ...(kapsam?.length === 1 ? { tekSube: true } : {}) } : ME;

/**
 * `POST uzaktan/dil` (`{ dil: 'tr' | 'en' | null }`): üye kendi hesabının ekran dilini seçer (Hesabım; rolü ne olursa olsun),
 * null seçimi kaldırır. Yalnız kendi kaydına, kayıt okunduğu gibi duruyorsa yazılır (`kayitDegistir`). Kasaya hiçbir şey gitmez
 */
async function uyeDili(req: Request, demo: boolean, oturum: () => Promise<KontrolOturumu | null>, gorunum: () => Promise<boolean>): Promise<Response> {
  if (req.method !== 'POST') return fail(404, 'Böyle bir uç yok', 'not_found');
  const govde = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const dil = govde?.dil;
  if (!govde || typeof govde !== 'object' || Object.keys(govde).join() !== 'dil' || !(dil === null || gecerliDil(dil))) return fail(400, 'Dil anlaşılamadı', 'bad_body');
  if (demo) return json(uyeMe(dil ? { dil } : null));
  const ben = await oturum();
  if (!ben && !(await gorunum())) return fail(401, 'Oturum kapalı. Yeniden girin', 'unauthorized');
  if (!ben?.eposta) return fail(403, 'Hesap dili üye girişiyle seçilir', 'uye_gerekli');
  // Yalnız `dil` değişir, o anki kayıtta: araya sahibin yazımı (rol, şubeler, iki adımın sıfırlanması) girdiyse yeniden
  // okunur, kayıt kaldırıldıysa oturum kapalıdır
  for (let i = 0; i < KAYIT_DENEME; i++) {
    const raw = await redis('GET', memberKey(ben.eposta));
    const simdi = uyeCoz(raw);
    if (!simdi?.h) return fail(401, 'Oturum kapalı. Yeniden girin', 'unauthorized');
    const { dil: _eski, ...kayit } = simdi;
    const yeni: Member = { ...kayit, ...(dil ? { dil: dil as Dil } : {}) };
    if (!(await kayitDegistir(redis, memberKey(ben.eposta), raw, yeni))) continue;
    memberCache.delete(ben.eposta);
    return json(uyeMe(yeni, ben.kapsam));
  }
  return kayitCakisti();
}

async function handle(req: Request): Promise<Response> {
  const url = originalUrl(req.url);
  const path = url.pathname.replace(/^\/api\/?/, '').replace(/\/+$/, '');
  const members = memberEmails();
  const memberMode = members.length > 0;
  // Dükkânların sürümü istekte en çok bir kez okunur (demo kapısı, dükkân seçimi ve koşullu yanıt aynı okumadan)
  const hamSurumler = once(loadVersions);
  const auth = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  /**
   * Gerçek oturum ve rolü: üye jetonu (ortamdaki sahip ya da panelden eklenen yönetici, izleyici) ya da parolalı giriş
   * (sahip). Parolasız görünümde hiç. İstekte bir kez çözülür; sahibin kaydı bir dakika bellekte, panelden eklenenin kaydı
   * (rolü ve şubeleri) her istekte taze. Kayıt okunamazsa istek 503 alır, geniş görünüm verilmez
   */
  const session = once(async (): Promise<KontrolOturumu | null> => {
    if (secret().length < 32) return null;
    if (!memberMode) return passwordRequired() && jetonTutar(auth) ? { eposta: null, rol: 'sahip' } : null;
    const email = memberTokenEmail(auth);
    if (!email || !EPOSTA_RE.test(email)) return null;
    const record = await member(email, !members.includes(email));
    const rol = memberRole(email, record, members);
    if (!rol || !record || !uyeJetonuTutar(auth, record.h)) return null;
    // Şube kapsamı (api/_kapsam.ts) yalnız sahip olmayan üyede
    const kapsam = rol === 'sahip' ? null : kapsamOku(record);
    return { eposta: email, rol, ...(kapsam ? { kapsam } : {}) };
  });
  /** Oturumdaki üyenin dükkânları; sınırsız üyede, sahipte ve oturumsuz istekte null */
  const kapsamOf = async (): Promise<Kapsam> => (await session())?.kapsam ?? null;
  const versions = once(async () => kapsamliSurumler(await hamSurumler(), await kapsamOf()));
  // Kurulum durumu (giriş ekranı gösterir): yalnız var/yok, hiçbir değer dönmez; anahtar olmadan da açıktır
  if (path === 'uzaktan/kurulum') {
    const redisSet = !!((env('KV_REST_API_URL') || env('UPSTASH_REDIS_REST_URL')) && (env('KV_REST_API_TOKEN') || env('UPSTASH_REDIS_REST_TOKEN')));
    let snapshotAt: number | null = null;
    let redisOk = false;
    let memberExists = false;
    // Kümesi boş üyede özet yok ama kafe bağlı: örnek görünüm sayılmaz
    let kumede = true;
    if (redisSet) {
      try {
        const vs = await versions();
        const kapsam = await kapsamOf();
        // Üyelik açıkken oturumsuz istek dükkân seçemez: belli bir dükkânın veri gönderip göndermediği oturumsuz söylenmez
        const shop = memberMode && !(await session()) ? viewShop(new Request(req.url), vs) : viewShop(req, vs, kapsam);
        kumede = shop != null || !Object.keys((await hamSurumler()).map).length;
        // Özetin anı sürümden; yalnız geçişte (eski biçim) özetin kendisinden
        snapshotAt = !shop || !vs.map[shop] ? null : !vs.legacy ? vs.map[shop]!.at : ((shop === REPORT_SHOP && vs.snap ? vs.snap : await snapshot(shop))?.at ?? null);
        memberExists = await anyMember(members);
        redisOk = true;
      } catch {
        redisOk = false;
      }
    }
    return json({
      secret: secret().length >= 32,
      password: memberMode || !passwordRequired() || env('ASILPOS_UZAKTAN_PAROLA').length >= 10,
      redis: redisOk,
      snapshotAt,
      demo: demoAllowed() && snapshotAt == null && kumede,
      open: !memberMode && !passwordRequired(),
      // Üyelik açıksa: 'new' ilk giriş (üye parolasını belirler), 'ready' e-posta ve parolayla giriş
      ...(memberMode ? { member: memberExists ? 'ready' : 'new' } : {}),
      yemeksepeti: !!env('YEMEKSEPETI_PLUGIN_SECRET'),
      getir: !!getirKey(),
    });
  }
  // Platform anahtarları: kasanın imzalı çekimi; yalnız Vercel ortamı, Redis'e dokunmaz
  if (path === 'uzaktan/anahtarlar') return platformKeys(req, url);
  // Menü işareti (tetik B): Asil yönetim panelinin imzalı haberi, makineden makineye; demo ve parola kapısından önce
  if (path === 'uzaktan/menu-isareti') return menuIsareti(req, url, { redis, dogrula: verifyPush, hash: VERSIONS_KEY });
  // Platform aktarıcıları: makineden makineye, demo ve parola kapısından önce
  if (path.startsWith('yemeksepeti/')) return yemeksepeti(req, url, path);
  if (path.startsWith('getir/')) return getir(req, url, path);
  // Kafe bağlanmadıysa demo: anahtar ve parola gerekmez, yalnız örnek gün açılır (kafe itmesi aşağıda, anahtarla)
  const loginPost = req.method === 'POST' && (path === 'uzaktan/giris' || path === 'uzaktan/uye');
  const login = loginPost ? ((await req.json().catch(() => ({}))) as { eposta?: unknown; parola?: unknown; davet?: unknown; kod?: unknown }) : null;
  // Üyelik açıkken üyenin girişi ve oturumu demoya düşmez (kafe bağlanmadan da girer: İndir sayfası için)
  const memberRequest = memberMode && (path === 'uzaktan/uye' || !!login?.eposta || memberTokenEmail(auth) != null);
  // Üye başına şube kapısı (api/_kapsam.ts): bütün eylemler buradan geçer, sınırsız üyede ve sahipte hiçbir şey değişmez.
  // Sahibin e-postasında sorulmaz (sınırlanamaz)
  const jetonEpostasi = memberMode ? memberTokenEmail(auth) : null;
  if (jetonEpostasi && !members.includes(jetonEpostasi)) {
    const red = kapsamKapisi(await kapsamOf(), req.method, path, shopHeader(req));
    if (red) return fail(red.status, red.error, red.code);
  }
  /** Sahibin oturumu: Merkez paneli ve bildirim aboneliği. Parolasız görünümde ve panele eklenen üyede hiç */
  const admin = async () => (await session())?.rol === 'sahip';
  /**
   * Geçerli ama sahip olmayan oturum (parolasız görünüm, panele eklenen yönetici ya da izleyici): Merkez ve bildirim
   * uçları 403 der, oturum düşmez
   */
  const viewerSession = async () => {
    if (secret().length < 32) return false;
    if (memberMode) return ((await session())?.rol ?? 'sahip') !== 'sahip';
    return !passwordRequired() && jetonTutar(auth);
  };
  /**
   * Kasanın imzası (ortak anahtar ya da şubenin kendi anahtarı; api/_kafe.ts): tutarsa kasanın kimliği, tutmazsa null.
   * Şube anahtarı geçersizse ya da şube başlığı anlaşılmazsa kafeKimligi'nin yanıtı (503, 400) aynen döner: düz 401
   * olsaydı kasa onu "bulut anahtarı tanımıyor" sanıp sessizce ortak anahtara düşerdi, Bağlantı bilgileri asıl nedeni göremezdi
   */
  const kafeOf = (body: string): Kafe | Response | null => {
    if (secret().length < 32) return null;
    const k = kafeKimligi(req, url, body, secret(), verifyPush);
    return k instanceof Response && k.status === 401 ? null : k;
  };
  const bildirimDeps = {
    redis,
    admin,
    viewer: viewerSession,
    // İmzayı yapan kasanın kimliğiyle: şube anahtarı yalnız kendi şubesi adına bildirir ve kaydolur
    signed: (body: string): Kafe | false | Response => kafeOf(body) ?? false,
    bag: async (dukkan: string) => bagOf(await redis('HGET', VERSIONS_KEY, bagAlani(dukkan))),
    dukkanAdi: async (dukkan: string) => (await merkezBilgisi([dukkan])).get(dukkan)?.ad ?? null,
    kim: async () => (await session())?.eposta ?? null,
    sahipler: members,
    uyeDili: { anahtar: memberKey, oku: (kayit: unknown) => uyeninDili(uyeCoz(kayit)) },
    // Oturum kaydı az önce okudu: sahibin kaydı bellekten gelir
    dil: async () => {
      const eposta = (await session())?.eposta;
      return eposta ? uyeninDili(await member(eposta)) : null;
    },
  };
  // Patrona telefon bildirimi (Web Push): kasanın imzalı olayı ve aboneliği
  if (path.startsWith('uzaktan/bildirim')) return bildirim(req, path, bildirimDeps);
  // Bulut yedeği: kasanın imzalı istekleri (yükleme ve indirme adresi, liste)
  if (path.startsWith('uzaktan/yedek/')) {
    const shop = shopHeader(req) ?? REPORT_SHOP;
    if (shop === TUMU) return fail(400, 'Dükkân kimliği anlaşılamadı', 'bad_body');
    return yedek(req, path, { kafe: kafeOf, shop, acik: (kafe, shops) => openShops(req, kafe, shops) });
  }
  // Merkez: kasanın kaydı ve imzalı nabzı (kendi anahtarıyla), panel (gerçek oturumla); demo ve salt okunur kapısından önce
  if (path.startsWith('merkez/')) {
    const panel = path === 'merkez/kurulumlar' || path === 'merkez/kurulum' || path === 'merkez/gonder' || path === 'merkez/simdi-guncelle' || path === 'merkez/bag';
    // Önce jeton (Redis'siz): gerçek oturumun her yoklaması sürüm okumaz
    const demo = panel && !memberRequest && demoAllowed() && tokenValid(demoKey(), auth) && !(await realData(hamSurumler));
    return merkez(req, url, path, {
      redis,
      verify: (key: string, r: Request, u: URL, body: string) => verifyPush(key, r, u, body),
      signedShared: bildirimDeps.signed,
      admin,
      viewer: viewerSession,
      demo,
      fetchRelease: () => latestRelease(url.origin),
      surumListesi: () => surumListesiOf(url.origin),
      notify: (n) => broadcast(bildirimDeps, n).then(() => undefined),
      ...(panel ? merkezBaglari() : {}),
    });
  }
  /** Uzaktan yönetimin bağımlılıkları (api/_kontrol.ts): üyenin oturumuyla; panelin kasa ucunda (O1) panelin adıyla */
  const kontrolBag = (demo: boolean): KontrolDeps => ({
    redis,
    oturum: session,
    gorunum: viewerSession,
    demo,
    demoSurum: async () => (await latestRelease(url.origin))?.version ?? null,
    dukkan: async () => viewShop(req, await versions(), await kapsamOf()),
    // Komutun hedefi açıkça seçilmeli (api/_kontrol.ts hedefKasa): seçim ve veri gönderen dükkânlar
    secilen: shopHeader(req),
    dukkanlar: async () => liveShops(await versions()),
    dukkanAdlari: async (ids) => {
      const vs = await versions();
      const m = await merkezBilgisi(ids);
      return new Map(ids.map((id) => [id, m.get(id)?.ad || vs.map[id]?.a || null]));
    },
    // Ayar farkı da "Tümü" gibi yalnız ana para birimindeki şubeleri karşılaştırır (KP-11; sürüm kaydı zaten okundu)
    baskaParali: async (ids) => {
      const vs = await versions();
      return new Set(ids.filter((id) => subeParasi(vs.map[id]?.p)));
    },
    secret: secret(),
    // Kasa Asistanı kartı yalnız ortamı tamken (KEL-2): yalnız ortam değişkenine bakar, Redis'e ve ElevenLabs'e gitmez
    asistanHazir: !demo && ortamHazir(process.env),
    // Şube anahtarı olan kasanın komutu ve açık anahtar imzası o şubenin anahtarıyla (api/_kafe.ts)
    anahtar: (sube) => kafeAnahtari(sube, secret()),
    // Anahtar değişiminde önceki değerler: kasa yeni değere geçene dek komut kasanın kullandığı anahtarla imzalanır
    onceki: (sube) => kafeOncekiAnahtarlari(sube, secret()),
    subeTutar: subeninKurulumu,
    sahipler: members,
    uyeDegisti: (email) => memberCache.delete(email),
    // "Gün sonu al ve güncelle": Merkez'in "Şimdi güncelle"siyle aynı kayıt (hedef, gönderim, istek), gün sonuna bağlı
    guncelleIste: async (kurulum, at, komut) => requestUpdateNowFor(redis, kurulum, at, await latestRelease(url.origin), komut),
    // Bağlı gün sonu iptal edilince isteği de geri alınır (Merkez "Güncelleme istendi"de kalmasın)
    guncelleBirak: (kurulum, komut) => withdrawLinkedUpdate(redis, kurulum, komut),
    surumListesi: () => surumListesiOf(url.origin),
  });
  // Panelin Yönetim konsolundan kasa güncellemesi (O1, api/_panel-kasa.ts): panelin imzasıyla, makineden makineye. Sabitleme
  // kasaya Uzaktan'ın komut yoluyla gider: aynı denetimler, sahip yetkisi, "Asil yönetim paneli" adına
  if (path === 'uzaktan/panel/kasa')
    return panelKasa(req, url, {
      redis,
      dogrula: verifyPush,
      fetchRelease: () => latestRelease(url.origin),
      surumListesi: () => surumListesiOf(url.origin),
      sabitle: (kurulum, build, surum) =>
        kontrol(
          new Request(`${url.origin}/api/kontrol/komut`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ tur: 'surum.sabit', veri: { build, surum, neden: 'Asil yönetim panelinden' }, hedef: kurulum }),
          }),
          url,
          'kontrol/komut',
          { ...kontrolBag(false), oturum: async () => ({ eposta: PANEL_KIM, rol: 'sahip' }), gorunum: async () => false, secilen: null },
        ),
    });
  // Uzaktan yönetim (api/_kontrol.ts): panel uçları gerçek oturumla ve üyenin rolüyle; salt okunur kapısından önce.
  // Kafe bağlanmadan demo jetonuyla örnek gün (işlem yok). Kasa: başlıktaki seçim ya da gövdedeki hedef; en son veri
  // gönderen yalnız tek kasalı kurulumda (birden çok kasada hedefsiz komut reddedilir)
  if (path.startsWith('kontrol/')) {
    const demo = !memberRequest && demoAllowed() && tokenValid(demoKey(), auth) && !(await realData(hamSurumler));
    // Paket servis anahtarları telefondan (PS1-tel): yalnız sahip; değer yanıtta dönmez (api/_paket-anahtar.ts)
    if (path === 'kontrol/paket-anahtarlari')
      return paketAnahtarlari(req, url, {
        redis,
        oturum: session,
        gorunum: viewerSession,
        demo,
        secret: secret(),
        onceki: ortakOncekiler(secret()),
        vercelde: (key, sube) => env(subeKeyName(key, sube)) !== '',
      }).catch(() => fail(503, 'Redis’e ulaşılamadı', 'redis'));
    return kontrol(req, url, path, kontrolBag(demo));
  }
  // Kasa Asistanı (api/_asistan.ts; docs/ASISTAN-SES.md): ayar ve oturum üyeyle, araç ve webhook ElevenLabs'in imzasıyla,
  // kasa içi asistanın oturumu kafe anahtarıyla. Ortam değişkenleri tam değilse uçlar kapalıdır ve Redis'e de ElevenLabs'e
  // de gitmez; başka hiçbir yanıtı değiştirmez
  if (path.startsWith('asistan-ses/')) {
    return asistan(req, url, path, {
      redis,
      env: process.env,
      kafe: (r, u, govde) => kafeKimligi(r, u, govde, secret(), verifyPush),
      oturum: session,
      gorunum: viewerSession,
      demo: async () => !memberRequest && demoAllowed() && tokenValid(demoKey(), auth) && !(await realData(hamSurumler)),
      // Araç kapısı üyeyi önbelleksiz okur: panelden kaldırılan ya da rolü değişen üyenin belirteci hemen düşer, daraltılan
      // üyenin görüşmesi yeni kümesiyle sürer
      uye: async (email) => {
        const kayit = await member(email, true);
        const rol = memberRole(email, kayit, members);
        return rol && kayit ? { rol, kapsam: rol === 'sahip' ? null : kapsamOku(kayit) } : null;
      },
      veri: {
        rapor: async (tur, dukkan, donem, ek) => {
          const u = new URL(`${url.origin}/api/reports/${tur}`);
          if (donem) (u.searchParams.set('from', donem.from), u.searchParams.set('to', donem.to));
          for (const [k, v] of Object.entries(ek ?? {})) u.searchParams.set(k, v);
          const res = await serveReports(`reports/${tur}`, u, null, dukkan);
          return res?.ok ? ((await res.json()) as Record<string, unknown>) : null;
        },
        tumu: async () => {
          const res = await serveTumu(new Request(url), await versions(), url.origin);
          return res.ok ? ((await res.json()) as TumuYaniti) : null;
        },
        // Başka para birimli şube (KP-11) birimiyle: tek şube araçları tutarı o birimle okur. Sürüm kaydı zaten okundu
        dukkanlar: async () => {
          const vs = await versions();
          return (await shopList(vs)).map((d) => {
            const para = subeParasi(vs.map[d.id]?.p);
            return para ? { ...d, para } : d;
          });
        },
        bugun: () => businessDateOf(Date.now()),
      },
    });
  }
  // Üyenin kendi iki adımlı girişi (Hesabım, api/_iki-adim.ts): yalnız üye oturumuyla; örnek görünümde durum örnek, işlem yok
  if (path === 'uzaktan/iki-adim' || path.startsWith('uzaktan/iki-adim/')) {
    const demo = !memberRequest && demoAllowed() && tokenValid(demoKey(), auth) && !(await realData(hamSurumler));
    if (!demo && secret().length < 32) return fail(503, 'AsilPOS Uzaktan kurulmamış (ASILPOS_CLOUD_SECRET)', 'not_configured', 'kurulum');
    return ikiAdim(req, path, {
      redis,
      oturum: session,
      gorunum: viewerSession,
      demo,
      anahtarlar: jetonAnahtarlari(),
      uye: (email) => member(email, true),
      uyeYaz: (eposta, kayit) => uyeKendiYazar(eposta, kayit),
      parolaTutar: passwordMatches,
      ip: (req.headers.get('x-forwarded-for') ?? 'yok').split(',')[0]!.trim(),
      sifirlamaAcik: (email) => sifirlanacaklar(env(SIFIRLA_ENV)).includes(email),
      uyeDegisti: (email) => memberCache.delete(email),
    }).catch(() => fail(503, 'Redis’e ulaşılamadı', 'redis'));
  }
  // Üyenin kendi ekran dili (Hesabım): salt okunur kapısından önce; örnek görünümde yazmadan döner
  if (path === 'uzaktan/dil') {
    const demo = !memberRequest && demoAllowed() && tokenValid(demoKey(), auth) && !(await realData(hamSurumler));
    if (!demo && secret().length < 32) return fail(503, 'AsilPOS Uzaktan kurulmamış (ASILPOS_CLOUD_SECRET)', 'not_configured', 'kurulum');
    return uyeDili(req, demo, session, viewerSession).catch(() => fail(503, 'Redis’e ulaşılamadı', 'redis'));
  }
  // Gerçek oturumun jetonu (kafe anahtarıyla imzalı) demoya düşmez: kafe bağlıyken verilmiştir, kapı Redis'e sormaz
  const realToken = secret().length >= 32 && jetonTutar(auth);
  if (path !== 'uzaktan/push' && !memberRequest && !realToken && demoAllowed() && !(await realData(hamSurumler))) {
    if (path === 'health') return json({ ok: true, remote: true, demo: true, time: Date.now(), ...oncekiDurumu(secret()) });
    if (path === 'uzaktan/giris' && req.method === 'POST') return json({ token: issueToken(demoKey()), me: ME, demo: true });
    if (!tokenValid(demoKey(), auth)) return fail(401, 'Oturum kapalı. Yeniden girin', 'unauthorized');
    if (req.method !== 'GET') return fail(403, 'Uzaktan görünüm salt okunur: işlemler kafedeki kasadan yapılır', 'remote_readonly');
    const demoSnap = demoNow();
    return (await serveReports(path, url, demoSnap)) ?? serve(demoSnap, path, url, true);
  }
  if (!secret() || secret().length < 32) return fail(503, 'AsilPOS Uzaktan kurulmamış (ASILPOS_CLOUD_SECRET)', 'not_configured', 'kurulum');

  // Sağlık: anahtar değişiminin önceki değeri tanımlı mı (yalnız var ya da yok ve adları; api/_kafe.ts oncekiDurumu)
  if (path === 'health') return json({ ok: true, remote: true, time: Date.now(), ...oncekiDurumu(secret()) });

  // Kafedeki sunucunun itmesi: imza, sonra gzip açılır ve saklanır
  if (path === 'uzaktan/push' && req.method === 'POST') {
    const body = await req.text();
    if (body.length > 4_000_000) return fail(413, 'Özet çok büyük', 'too_large');
    const kafe = kafeKimligi(req, url, body, secret(), verifyPush);
    if (kafe instanceof Response) return kafe;
    let snap: Snapshot;
    // Yeni kasa şubesini söyler (`menuSube`, imzalı gövdede): yanıt şubenin menü işaretini taşır. Geçersizse yok sayılır,
    // itme sürer
    let menuSube: string | null = null;
    try {
      const packed = JSON.parse(body) as { gz: string; menuSube?: unknown };
      menuSube = menuSubesi(packed.menuSube);
      // Şube anahtarıyla gelen kasa yalnız kendi şubesinin menü işaretini alır; başkasını sorarsa yok sayılır
      if (menuSube && kafe.kendi && subeEtiketi(menuSube) !== kafe.sube) menuSube = null;
      snap = JSON.parse(gunzipSync(Buffer.from(packed.gz, 'base64')).toString('utf8')) as Snapshot;
    } catch {
      return fail(400, 'Özet okunamadı', 'bad_body');
    }
    const shop = shopHeader(req) ?? REPORT_SHOP;
    if (!yazilabilir(shop)) return fail(400, 'Dükkân kimliği anlaşılamadı', 'bad_body');
    return storeSnapshot(req, shop, snap, kafe, menuSube);
  }

  // Kasanın günlük rapor özetleri: imzalı
  if (path === 'uzaktan/rapor' && req.method === 'POST') {
    const body = await req.text();
    if (body.length > 4_000_000) return fail(413, 'Rapor çok büyük', 'too_large');
    const kafe = kafeKimligi(req, url, body, secret(), verifyPush);
    if (kafe instanceof Response) return kafe;
    return storeReports(req, body, kafe);
  }

  // Üyelik: ilk girişte üye parolasını belirler (yalnız izinli e-posta, yalnız bir kez), sonra e-posta ve parola
  if (memberMode && login) {
    const ip = (req.headers.get('x-forwarded-for') ?? 'yok').split(',')[0]!.trim();
    const key = `${REDIS_ONEKI}giris:${ip}`;
    const tries = Number(await redis('INCR', key));
    if (tries === 1) await redis('EXPIRE', key, 900);
    if (tries > LOGIN_LIMIT) return fail(429, 'Çok fazla deneme; 15 dakika sonra yeniden deneyin', 'rate_limited');
    const email = normalizeEmail(login.eposta);
    const password = String(login.parola ?? '');
    if (!email || !password) return fail(400, 'E-posta ve parolayı girin', 'bad_body', 'giris');
    if (path === 'uzaktan/uye') {
      // Kişisel davet her yolda okunur (sahipte de): yanıt süresi e-postanın ortamda olup olmadığını söylemez
      let rawDavet = await redis('GET', davetKey(email));
      let personal = davetGecerli(rawDavet, Date.now());
      const given = davetOzeti(login.davet);
      const sahip = members.includes(email);
      if (sahip) {
        // Ortamdaki sahip: ortak davet kodu (ASILPOS_UYE_DAVET)
        const invite = normalizeInvite(inviteCode());
        if (invite.length < 8) return fail(503, 'Üyelik davet kodu tanımlı değil (ASILPOS_UYE_DAVET)', 'not_configured', 'davet');
        // E-posta ve kod birlikte denetlenir: yanıt hangisinin yanlış olduğunu söylemez
        if (!sameText(given, davetOzeti(invite))) return fail(403, 'E-posta ya da davet kodu yanlış', 'not_allowed', 'davet');
      } else {
        // Panelden eklenen: kişisel kod (7 gün), sabit zamanlı; davet yoksa sahte özetle aynı karşılaştırma yapılır
        if (!(sameText(given, personal?.kod ?? NO_INVITE) && personal)) {
          // Davetsiz e-posta bugünkü yanıtı alır (üyelik kurulmamışsa 503): davetin varlığı da sızmaz
          if (normalizeInvite(inviteCode()).length < 8) return fail(503, 'Üyelik davet kodu tanımlı değil (ASILPOS_UYE_DAVET)', 'not_configured', 'davet');
          return fail(403, 'E-posta ya da davet kodu yanlış', 'not_allowed', 'davet');
        }
      }
      if (password.length < 10 || password.length > 200) return fail(400, 'Parola en az 10 karakter olmalı', 'weak_password');
      const record: Member = { h: hashPassword(password), at: Date.now() };
      const varOlan = () => fail(409, 'Bu üyelik zaten açılmış; e-posta ve parolanızla girin', 'member_exists', 'acilmis');
      let acildi = false;
      let acilan = record;
      if (sahip) {
        if ((await redis('SET', memberKey(email), JSON.stringify(record), 'NX')) !== 'OK') return varOlan();
        acildi = true;
      }
      // Davetin rolü ve şubeleri (bozuksa hiçbir dükkân) üyelik kaydına geçer, davet aynı adımda silinir. Sahip daveti bu
      // arada değiştirdiyse yeniden okunur: üyelik son seçimle açılır; kod değiştiyse ya da davet kalktıysa açılmaz
      for (let i = 0; !acildi && i < KAYIT_DENEME; i++) {
        if (i) {
          rawDavet = await redis('GET', davetKey(email));
          personal = davetGecerli(rawDavet, Date.now());
        }
        if (!personal || !sameText(given, personal.kod)) return fail(403, 'E-posta ya da davet kodu yanlış', 'not_allowed', 'davet');
        const kapsam = kapsamOku(personal);
        const uye: Member = { ...record, rol: personal.rol, ...(kapsam ? { subeler: [...kapsam] } : {}), ...(gecerliDil(personal.dil) ? { dil: personal.dil } : {}) };
        acilan = uye;
        const sonuc = Number(await redis('EVAL', DAVET_BETIGI, 2, davetKey(email), memberKey(email), String(rawDavet), JSON.stringify(uye)));
        if (sonuc === -1) return varOlan();
        acildi = sonuc === 1;
      }
      if (!acildi) return kayitCakisti();
      memberCache.delete(email);
      // Panel erişiminin geçmişi (yalnız sahip görür): davet edilen kişi üyeliğini açtı
      const rol = sahip ? 'sahip' : davetRolu(acilan.rol);
      if (rol) await uyeGecmisi(redis, record.at, email, email, { ne: 'acildi', rol, ...(sahip ? {} : { subeler: kapsamOku(acilan) }) });
      await redis('DEL', key);
      return json({ token: issueMemberToken(secret(), email, record.h), me: uyeMe(acilan, sahip ? null : kapsamOku(acilan)) });
    }
    // Listede olmayan e-postada da kayıt sorulur ve her yolda tam bir parola özeti hesaplanır: yanıt süresi e-postanın
    // kayıtlı olup olmadığını söylemez
    const found = await member(email, true);
    const record = memberRole(email, found, members) ? found : null;
    if (!passwordMatches(record?.h ?? dummyHash(), password) || !record) return fail(401, 'E-posta ya da parola yanlış', 'bad_password');
    // İki adımlı giriş (api/_iki-adim.ts): yalnız kaydında sır olan üyeye kod sorulur; sırrı olmayanın girişi aynı kalır
    if (ikiAdimAcik(record)) {
      const sifirla = sifirlanacaklar(env(SIFIRLA_ENV)).includes(email);
      const ikinci = await girisIkinciAdim({ redis, anahtarlar: jetonAnahtarlari(), now: Date.now() }, email, record, login.kod, sifirla);
      if (ikinci.tur === 'red') return fail(ikinci.status, ikinci.error, ikinci.code);
      if (ikinci.yeni) {
        // Sıfırlandı (ortamdaki tek seferlik değer) ya da önceki anahtarla açıldı: şimdiki anahtarla yeniden yazılır
        await uyeKendiYazar(email, ikinci.yeni, record.t);
        memberCache.delete(email);
      }
    }
    await redis('DEL', key);
    return json({ token: issueMemberToken(secret(), email, record.h), me: uyeMe(record, members.includes(email) ? null : kapsamOku(record)) });
  }
  if (memberMode) {
    // Sahip ya da panele eklenen üye (rolü kayıtta); kaldırılanın kaydı silinir, oturumu burada düşer
    const uye = await session();
    if (!uye) return fail(401, 'Oturum kapalı. E-posta ve parolanızla yeniden girin', 'unauthorized');
    // Sayfa açılışında bir kez: kayıt yeniden okunur, başka örnekte az önce seçilen dil bir dakika beklemesin
    if (path === 'auth/me' && req.method === 'GET' && uye.eposta) return json(uyeMe(await member(uye.eposta, true), uye.kapsam));
    if (req.method !== 'GET') return fail(403, 'Uzaktan görünüm salt okunur: işlemler kafedeki kasadan yapılır', 'remote_readonly');
    return viewer(req, path, url, versions, await kapsamOf());
  }

  // Parolasız görünüm (varsayılan): giriş parola sormadan salt okunur oturum açar
  if (path === 'uzaktan/giris' && req.method === 'POST' && !passwordRequired()) return json({ token: issueToken(secret()), me: ME });

  // Patron girişi: parola, IP başına 15 dakikada en çok 8 deneme
  if (path === 'uzaktan/giris' && req.method === 'POST') {
    const password = env('ASILPOS_UZAKTAN_PAROLA');
    if (password.length < 10) return fail(503, 'Uzaktan parola tanımlı değil (ASILPOS_UZAKTAN_PAROLA)', 'not_configured', 'parola');
    const ip = (req.headers.get('x-forwarded-for') ?? 'yok').split(',')[0]!.trim();
    const key = `${REDIS_ONEKI}giris:${ip}`;
    const tries = Number(await redis('INCR', key));
    if (tries === 1) await redis('EXPIRE', key, 900);
    if (tries > LOGIN_LIMIT) return fail(429, 'Çok fazla deneme; 15 dakika sonra yeniden deneyin', 'rate_limited');
    const given = String(login?.parola ?? '');
    if (!sameText(createHash('sha256').update(given).digest('hex'), createHash('sha256').update(password).digest('hex'))) {
      return fail(401, 'Parola yanlış', 'bad_password', 'ortak');
    }
    await redis('DEL', key);
    return json({ token: issueToken(secret()), me: ME });
  }

  if (!realToken) return fail(401, 'Oturum kapalı. Parolayla yeniden girin', 'unauthorized');
  if (req.method !== 'GET') return fail(403, 'Uzaktan görünüm salt okunur: işlemler kafedeki kasadan yapılır', 'remote_readonly');
  return viewer(req, path, url, versions);
}

/** Salt okunur uçlar: kafeden gelen ya da demo özetinden */
function serve(snap: Snapshot | null, path: string, url: URL, demo: boolean): Response {
  if (path === 'auth/me') return json(ME);
  if (path === 'uzaktan/durum') return json({ at: snap?.at ?? null, demo });
  // Örnek günde dükkân seçici yok; "Tümü" tek satırsız
  if (path === 'uzaktan/dukkanlar') return json([]);
  if (path === 'uzaktan/tumu') return json(tumuToplami([]));
  if (!snap) return fail(503, 'Kafeden henüz veri gelmedi; kasa bilgisayarı açık ve ASILPOS_CLOUD_URL tanımlı mı?', 'no_snapshot');
  if (path === 'bootstrap') return json({ ...snap.bootstrap, me: ME });
  if (path === 'reports/patron') return json(snap.patron);
  if (path === 'floor') return json(snap.floor);
  // Özet yalnız aktif fişleri taşır: Geçmiş ve Hazır sekmesi uzaktan boş
  if (path === 'kitchen') return json(url.searchParams.get('history') === '1' || url.searchParams.get('ready') === '1' ? [] : snap.kitchen);
  if (path === 'kitchen/board') return json(snap.board);
  const order = /^orders\/([A-Za-z0-9]+)$/.exec(path);
  if (order) return snap.orders[order[1]!] ? json(snap.orders[order[1]!]) : fail(404, 'Adisyon kapanmış ya da yok', 'not_found');
  return fail(404, 'Uzaktan görünümde yok', 'not_found');
}

async function safe(req: Request): Promise<Response> {
  try {
    // Kasa imzası tuttuysa 2xx yanıt hangi değerle tuttuğunu söyler (x-laf-anahtar; api/_kafe.ts anahtarBasligi)
    return anahtarBasligi(req, await handle(req));
  } catch (e) {
    const missing = e instanceof Error && e.message === 'redis_missing';
    return fail(503, missing ? 'Upstash Redis bağlı değil (Vercel › Storage)' : 'Uzaktan görünüm şu an yanıt veremiyor', missing ? 'redis_missing' : 'internal');
  }
}

export const GET = safe;
export const POST = safe;
export const PUT = safe;
export const PATCH = safe;
export const DELETE = safe;
