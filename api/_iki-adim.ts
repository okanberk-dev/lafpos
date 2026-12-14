/**
 * AsilPOS Uzaktan üyesinin isteğe bağlı iki adımlı girişi (TOTP, RFC 6238; docs/07-UZAKTAN-ERISIM.md "İki adımlı giriş").
 * Üye başına, varsayılan kapalı, hiçbir zaman zorunlu değil: sırrı olmayan üyenin girişi bugünkü gibi kalır (aynı yanıt,
 * aynı Redis komutları). api/uzaktan.ts üye girişinde parola tuttuktan sonra kayıtta sır varsa `girisIkinciAdim`'e sorar;
 * üyenin kendi uçları (`uzaktan/iki-adim`, `…/baslat`, `…/onayla`, `…/kapat`) `ikiAdim`'de. Erişim'deki sıfırlama
 * api/_kontrol.ts'te (yalnız sahip).
 *
 * Sır: 20 rastgele bayt, telefona base32 (RFC 4648) ve `otpauth://` adresiyle gider. Redis'te üye kaydının `t` alanında
 * AES-256-GCM ile şifreli durur; anahtar ASILPOS_CLOUD_SECRET'tan HKDF-SHA256 ile türer, ek veri üyenin e-postası (sır
 * başka üyenin kaydına taşınırsa açılmaz). Redis tek başına sızarsa sır açılmaz. Anahtar değişiminde (`_ONCEKI`,
 * docs/07-UZAKTAN-ERISIM.md §7) önceki değerle de açılır ve ilk başarılı girişte şimdiki anahtarla yeniden yazılır.
 *
 * Kod: HMAC-SHA1, 6 hane, 30 sn, ±1 adım. Kullanılan adım `${REDIS_ONEKI}totp:<e-posta>`'da 90 sn durur ve tek atomik
 * komutla (EVAL) yazılır: aynı ya da daha eski adımın kodu ikinci kez geçmez, aynı anda gelen iki istekte de. Deneme sınırı
 * iki katmanlı: girişinkiyle aynı IP sayacı (15 dakikada 8) ve üye başına kod sayacı (`${REDIS_ONEKI}totp-deneme:<e-posta>`,
 * 15 dakikada 5 kod). IP sayacı o IP'den herhangi bir başarılı girişte silinir; içerideki biri kendi girişiyle onu silip
 * başkasının kodunu deneyemesin diye üye sayacı yalnız o üyenin kendi doğru koduyla silinir.
 *
 * Kurtarma: sahip Erişim'den üyenin iki adımını sıfırlar; sahibin kendisi için Vercel'de tek seferlik
 * `ASILPOS_UYE_IKI_ADIM_SIFIRLA=<e-posta>` (parola doğruysa o e-postanın sırrını siler). **Değer tanımlıyken o üye yalnız
 * parolasıyla girer (iki adım fiilen kapalıdır): değer kullanıldıktan hemen sonra silinmeli.** Değer tanımlıyken üye iki
 * adımı açamaz da: unutulan değer yeni sırrı bir sonraki girişte sessizce silmesin. Sır hiçbir günlüğe ve yanıta girmez
 * (yalnız açma yanıtında, üyenin kendisine bir kez).
 */
import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes, timingSafeEqual } from 'node:crypto';
import { REDIS_ONEKI } from '../shared/eski-adlar.js';
import type { IkiAdimBaslatYaniti, IkiAdimDurumu } from '../shared/kontrol.js';
import type { KontrolOturumu, UyeKaydi } from './_kontrol.js';

type Redis = (...cmd: (string | number)[]) => Promise<unknown>;

/** Adımın süresi (sn), kabul edilen kayma (adım), kodun hanesi */
export const ADIM_S = 30;
const PAY = 1;
const HANE = 6;
/** Sırrın baytı (RFC 4226'nın önerdiği 160 bit) */
const SIR_BAYT = 20;
/** Açma (`baslat`) ile ilk kod (`onayla`) arasında bekleyen sırrın ömrü */
export const BEKLEYEN_S = 600;
/** Kullanılan adımın saklandığı süre: ±1 adımla bir kod en çok 90 sn geçerlidir */
const KULLANILAN_S = 90;
/** Deneme sınırı: girişin sayacı (api/uzaktan.ts LOGIN_LIMIT ile aynı) */
const DENEME_EN_COK = 8;
const DENEME_S = 900;
/** Karekodda ve telefon uygulamasında görünen ad */
export const YAYINCI = 'AsilPOS Uzaktan';
/** Tek seferlik sıfırlamanın ortam değişkeni (virgülle birden çok e-posta; tanımlıyken iki adım fiilen kapalı, yukarıda) */
export const SIFIRLA_ENV = 'ASILPOS_UYE_IKI_ADIM_SIFIRLA';

export const totpKey = (eposta: string) => `${REDIS_ONEKI}totp:${eposta}`;
export const bekleyenKey = (eposta: string) => `${REDIS_ONEKI}totp-bekleyen:${eposta}`;
const denemeKey = (ip: string) => `${REDIS_ONEKI}giris:${ip}`;
/** Üye başına kod sayacı: 15 dakikada en çok bu kadar kod denenir (giriş, açma ve kapatma birlikte) */
export const kodDenemeKey = (eposta: string) => `${REDIS_ONEKI}totp-deneme:${eposta}`;
const KOD_DENEME_EN_COK = 5;

// ─── TOTP (RFC 6238) ─────────────────────────────────────────────────────────

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

/** RFC 4648 base32, dolgusuz (telefon uygulamalarının beklediği biçim) */
export function base32(b: Uint8Array): string {
  let out = '';
  let bits = 0;
  let deger = 0;
  for (const x of b) {
    deger = (deger << 8) | x;
    bits += 8;
    while (bits >= 5) {
      out += B32[(deger >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += B32[(deger << (5 - bits)) & 31];
  return out;
}

/** base32'yi çözer: boşluk, tire, dolgu ve küçük harf kabul; başka harf varsa null */
export function base32Coz(s: string): Buffer | null {
  const temiz = s.toUpperCase().replace(/[\s-]+/g, '').replace(/=+$/, '');
  if (!/^[A-Z2-7]*$/.test(temiz)) return null;
  const out: number[] = [];
  let bits = 0;
  let deger = 0;
  for (const c of temiz) {
    deger = (deger << 5) | B32.indexOf(c);
    bits += 5;
    if (bits >= 8) {
      out.push((deger >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

/** HOTP (RFC 4226): HMAC-SHA1, dinamik kesme, 6 hane */
export function hotp(sir: Uint8Array, sayac: number): string {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(sayac));
  const h = createHmac('sha1', sir).update(msg).digest();
  const o = h[h.length - 1]! & 0xf;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 10 ** HANE).padStart(HANE, '0');
}

/** Anın adımı (Unix zamanı / 30 sn) */
export const adimOf = (nowMs: number) => Math.floor(nowMs / 1000 / ADIM_S);

/** Kodun yazılışı: boşluk ve tire atılır, tam 6 rakam değilse null */
export function kodTemiz(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const s = v.replace(/[\s-]+/g, '');
  return new RegExp(`^\\d{${HANE}}$`).test(s) ? s : null;
}

/** Kodun tuttuğu adım (şimdiki ±1); tutmazsa null. Üç aday da sabit zamanlı karşılaştırılır */
export function kodAdimi(sir: Uint8Array, kod: unknown, nowMs: number): number | null {
  const k = kodTemiz(kod);
  if (!k) return null;
  const simdi = adimOf(nowMs);
  let bulunan: number | null = null;
  for (let d = -PAY; d <= PAY; d++) {
    if (timingSafeEqual(Buffer.from(hotp(sir, simdi + d)), Buffer.from(k)) && bulunan === null) bulunan = simdi + d;
  }
  return bulunan;
}

/** Telefon uygulamasının karekodu (Key URI biçimi): yayıncı ve üyenin e-postası, SHA-1, 6 hane, 30 sn */
export function otpauthAdresi(sir: Uint8Array, eposta: string): string {
  const y = encodeURIComponent(YAYINCI);
  return `otpauth://totp/${y}:${encodeURIComponent(eposta)}?secret=${base32(sir)}&issuer=${y}&algorithm=SHA1&digits=${HANE}&period=${ADIM_S}`;
}

// ─── Sırrın şifrelenmesi ─────────────────────────────────────────────────────

const SURUM = 'v1';
const ETIKET_BAYT = 16;
/** Kafe anahtarından türeyen şifreleme anahtarı: anahtarın kendisi başka işte (imza) kullanılır, burada türetilmişi */
const sifreAnahtari = (secret: string) => Buffer.from(hkdfSync('sha256', Buffer.from(secret, 'utf8'), Buffer.from('asilpos-uzaktan'), Buffer.from('uye-iki-adim-sirri:v1'), 32));
const ekVeri = (eposta: string) => Buffer.from(`uye:${eposta}`, 'utf8');

/** Sırrı şifreler: `v1.<iv>.<şifreli>.<etiket>` (base64url); her seferinde yeni IV */
export function sirSifrele(sir: Uint8Array, secret: string, eposta: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', sifreAnahtari(secret), iv, { authTagLength: ETIKET_BAYT });
  c.setAAD(ekVeri(eposta));
  const sifreli = Buffer.concat([c.update(sir), c.final()]);
  return [SURUM, iv.toString('base64url'), sifreli.toString('base64url'), c.getAuthTag().toString('base64url')].join('.');
}

/**
 * Sırrı çözer: anahtarlar sırayla denenir (önce şimdiki, sonra önceki değerler). `eski`: şimdiki anahtarla değil, önceki
 * bir değerle açıldı (yeniden yazılmalı). Biçim bozuk, etiket kısa ya da hiçbir anahtar açmıyorsa null
 */
export function sirCoz(t: unknown, anahtarlar: readonly string[], eposta: string): { sir: Buffer; eski: boolean } | null {
  if (typeof t !== 'string') return null;
  const [v, iv, sifreli, etiket, ...fazla] = t.split('.');
  if (v !== SURUM || !iv || !sifreli || !etiket || fazla.length) return null;
  const tag = Buffer.from(etiket, 'base64url');
  if (tag.length !== ETIKET_BAYT) return null;
  for (const [i, k] of anahtarlar.entries()) {
    try {
      const d = createDecipheriv('aes-256-gcm', sifreAnahtari(k), Buffer.from(iv, 'base64url'), { authTagLength: ETIKET_BAYT });
      d.setAAD(ekVeri(eposta));
      d.setAuthTag(tag);
      const sir = Buffer.concat([d.update(Buffer.from(sifreli, 'base64url')), d.final()]);
      return { sir, eski: i > 0 };
    } catch {
      // sıradaki anahtar
    }
  }
  return null;
}

// ─── Kayıt ───────────────────────────────────────────────────────────────────

/** Üyenin iki adımı açık mı: kayıtta sır var */
export const ikiAdimAcik = (k: Pick<UyeKaydi, 't'> | null | undefined): boolean => typeof k?.t === 'string' && k.t.length > 0;

/** Kaydın sırsız hâli; `kim` verilirse sıfırlamanın izi (an ve kim: sahibin e-postası ya da `ortam`) */
export function sirsiz(k: UyeKaydi, iz?: { at: number; kim: string }): UyeKaydi {
  const { t: _t, ...kalan } = k;
  return iz ? { ...kalan, ts: iz } : kalan;
}

/** Ortamdaki tek seferlik sıfırlamanın e-postaları (virgülle; büyük-küçük harf ve boşluk fark etmez) */
export const sifirlanacaklar = (deger: string | undefined): string[] => [
  ...new Set(
    String(deger ?? '')
      .split(',')
      .map((e) => e.trim().toLowerCase())
      .filter((e) => e.includes('@')),
  ),
];

/**
 * Kullanılan adımın betiği: adım kayıtlıdan büyükse yazılır (EX 90) ve 1 döner, değilse dokunulmaz ve 0. Redis betiği tek
 * adımda çalıştırır: aynı kodla aynı anda gelen iki istekten yalnız biri geçer. İlk satır betiğin adıdır
 * (tests/fake-upstash.ts onunla tanır)
 */
export const ADIM_BETIGI = `-- asilpos:totp-adim
local v = redis.call('GET', KEYS[1])
local son = v and tonumber(v)
if son and son >= tonumber(ARGV[1]) then return 0 end
redis.call('SET', KEYS[1], ARGV[1], 'EX', tonumber(ARGV[2]))
return 1`;

/** Kodun adımı kullanılır: daha önce aynı ya da daha yeni bir adım kullanıldıysa false (kod ikinci kez geçmez). Tek komut */
async function adimKullan(redis: Redis, eposta: string, adim: number): Promise<boolean> {
  return Number(await redis('EVAL', ADIM_BETIGI, 1, totpKey(eposta), String(adim), KULLANILAN_S)) === 1;
}

/** Üyenin kod sayacı dolu mu (kodsuz istek: sayılmaz, yalnız bakılır) */
async function kodKilitli(redis: Redis, eposta: string): Promise<boolean> {
  return Number(await redis('GET', kodDenemeKey(eposta))) >= KOD_DENEME_EN_COK;
}

/**
 * Kodu dener. Önce üyenin sayacından bir hak alınır (INCR, atomik: aynı anda gelen istekler de sınırı aşamaz); sınır
 * aşıldıysa kod hiç denenmez (`kilitli`). Doğru ve kullanılmamış kod sayacı siler; yanlışın hakkı sayaçta kalır
 */
async function koduDene(redis: Redis, eposta: string, sir: Uint8Array, kod: unknown, now: number): Promise<'tamam' | 'yanlis' | 'kilitli'> {
  const key = kodDenemeKey(eposta);
  const n = Number(await redis('INCR', key));
  if (n === 1) await redis('EXPIRE', key, DENEME_S);
  if (n > KOD_DENEME_EN_COK) return 'kilitli';
  const adim = kodAdimi(sir, kod, now);
  if (adim === null || !(await adimKullan(redis, eposta, adim))) return 'yanlis';
  await redis('DEL', key);
  return 'tamam';
}

const SINIR = 'Çok fazla deneme; 15 dakika sonra yeniden deneyin';

const OKUNAMADI = 'İki adımlı girişin sırrı okunamadı: AsilPOS Uzaktan’ın ortak anahtarı değişmiş olabilir (önceki değer ASILPOS_CLOUD_SECRET_ONCEKI’de tanımlıysa yeniden deneyin). Sahip Uzaktan yönetim › Erişim’den sıfırlar; sahip kendisi için Vercel’de ASILPOS_UYE_IKI_ADIM_SIFIRLA’ya e-postasını yazar';
const YANLIS_KOD = 'Kod yanlış ya da az önce kullanıldı; telefondaki güncel kodu yazın';
/** Hesabım'da yanlış parola ya da kod 403: 401 istemcide oturumu kapatır (src/lib/api.ts), üye yanlış yazınca çıkmamalı */
const YANLIS = 403;

export type IkinciAdim = { tur: 'tamam'; yeni: UyeKaydi | null } | { tur: 'red'; status: number; error: string; code: string };

/**
 * Üye girişinin ikinci adımı (parola tuttuktan sonra, kayıtta sır varken). Sıfırlama istenmişse sır silinir, kod
 * sorulmaz. Yoksa sır çözülür (okunamazsa 503 `totp_unreadable`), kod yoksa 401 `totp_required`, yanlış ya da kullanılmış
 * kodsa 401 `bad_totp`. `yeni`: yazılacak kayıt (sıfırlandı ya da önceki anahtarla açıldı, şimdikiyle yeniden şifreli)
 */
export async function girisIkinciAdim(d: { redis: Redis; anahtarlar: readonly string[]; now: number }, eposta: string, kayit: UyeKaydi, kod: unknown, sifirla: boolean): Promise<IkinciAdim> {
  if (!ikiAdimAcik(kayit)) return { tur: 'tamam', yeni: null };
  if (sifirla) return { tur: 'tamam', yeni: sirsiz(kayit, { at: d.now, kim: 'ortam' }) };
  const c = sirCoz(kayit.t, d.anahtarlar, eposta);
  if (!c) return { tur: 'red', status: 503, error: OKUNAMADI, code: 'totp_unreadable' };
  const kilitli = { tur: 'red', status: 429, error: SINIR, code: 'rate_limited' } as const;
  if (kod === undefined || kod === null || kod === '') {
    if (await kodKilitli(d.redis, eposta)) return kilitli;
    return { tur: 'red', status: 401, error: 'Telefonunuzdaki doğrulama uygulamasının kodunu girin', code: 'totp_required' };
  }
  const sonuc = await koduDene(d.redis, eposta, c.sir, kod, d.now);
  if (sonuc === 'kilitli') return kilitli;
  if (sonuc === 'yanlis') return { tur: 'red', status: 401, error: YANLIS_KOD, code: 'bad_totp' };
  return { tur: 'tamam', yeni: c.eski ? { ...kayit, t: sirSifrele(c.sir, d.anahtarlar[0]!, eposta) } : null };
}

// ─── Üyenin kendi uçları (Hesabım) ───────────────────────────────────────────

export interface IkiAdimDeps {
  redis: Redis;
  /** Gerçek oturum ve rolü (üye ya da parolalı giriş); yoksa null */
  oturum: () => Promise<KontrolOturumu | null>;
  /** Geçerli ama gerçek olmayan oturum (parolasız görünüm): 401 yerine 403 */
  gorunum?: () => Promise<boolean>;
  /** Kafe bağlanmadan önceki örnek görünüm: durum örnek, işlem yok */
  demo: boolean;
  /** Şifreleme anahtarları: önce şimdiki ASILPOS_CLOUD_SECRET, sonra önceki değerleri */
  anahtarlar: readonly string[];
  /** Üye kaydı, önbelleksiz */
  uye: (eposta: string) => Promise<UyeKaydi | null>;
  /** Kaydı yalnız varsa yazar (SET XX); yazıldıysa true */
  uyeYaz: (eposta: string, kayit: UyeKaydi) => Promise<boolean>;
  /** Parola kayıttaki özetle tutuyor mu (scrypt, sabit zamanlı) */
  parolaTutar: (ozet: string, parola: string) => boolean;
  /** İstemcinin IP'si (deneme sınırı) */
  ip: string;
  /** Ortamdaki tek seferlik sıfırlama bu e-postayı gösteriyor mu */
  sifirlamaAcik: (eposta: string) => boolean;
  /** Üye kaydı değişti: oturum önbelleğinden düşsün */
  uyeDegisti?: (eposta: string) => void;
  now?: () => number;
}

const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
const fail = (status: number, error: string, code: string) => json({ error, code }, status);
const GOVDE_EN_COK = 2048;

async function govde(req: Request): Promise<Record<string, unknown> | Response> {
  const raw = await req.text();
  if (raw.length > GOVDE_EN_COK) return fail(413, 'İstek çok büyük', 'too_large');
  try {
    const v = JSON.parse(raw || '{}') as unknown;
    if (v && typeof v === 'object' && !Array.isArray(v)) return v as Record<string, unknown>;
  } catch {
    // aşağıda
  }
  return fail(400, 'İstek okunamadı', 'bad_body');
}

const SIFIRLAMA_ACIK = 'Vercel’de ASILPOS_UYE_IKI_ADIM_SIFIRLA bu e-postayı gösteriyor: değer silinmeden iki adımlı giriş açılmaz (açılsaydı bir sonraki girişte yeniden silinirdi)';

/**
 * Üyenin kendi uçları (docs/07-UZAKTAN-ERISIM.md "İki adımlı giriş"), yalnız üye oturumuyla:
 * - `GET uzaktan/iki-adim`: açık mı, ortamdaki sıfırlama bu e-postayı gösteriyor mu.
 * - `POST …/baslat` (`parola`): yeni sır 10 dakika bekler; yanıtta karekod adresi ve elle girilecek anahtar.
 * - `POST …/onayla` (`kod`): bekleyen sırrın ilk doğru koduyla açılır.
 * - `POST …/kapat` (`parola`, `kod`): kapanır.
 * Her POST girişin deneme sayacını sayar (IP başına 15 dakikada 8); başarıda sayaç silinir (giriş gibi). Oturumlar düşmez:
 * üye belirtecinin imzasına yalnız parola özeti girer
 */
export async function ikiAdim(req: Request, path: string, deps: IkiAdimDeps): Promise<Response> {
  const now = (deps.now ?? Date.now)();
  const yol = path.replace(/^uzaktan\/iki-adim\/?/, '');
  const get = req.method === 'GET' && yol === '';
  const post = req.method === 'POST' && ['baslat', 'onayla', 'kapat'].includes(yol);
  if (!get && !post) return fail(404, 'Böyle bir uç yok', 'not_found');
  if (deps.demo) return get ? json({ acik: false, sifirlama: false, demo: true } satisfies IkiAdimDurumu) : fail(403, 'Örnek görünümde değişiklik yapılmaz', 'remote_readonly');

  const ben = await deps.oturum();
  if (!ben) {
    if (await deps.gorunum?.()) return fail(403, 'İki adımlı giriş üye girişiyle açılır', 'uye_gerekli');
    return fail(401, 'Oturum kapalı. Yeniden girin', 'unauthorized');
  }
  const eposta = ben.eposta;
  if (!eposta) return fail(403, 'İki adımlı giriş üye girişiyle açılır', 'uye_gerekli');

  if (get) {
    const k = await deps.uye(eposta);
    return json({ acik: ikiAdimAcik(k), sifirlama: deps.sifirlamaAcik(eposta) } satisfies IkiAdimDurumu);
  }

  // Deneme sınırı: girişle aynı sayaç (parola ve kod tahmini burada da aynı hızda)
  const sayac = denemeKey(deps.ip);
  const deneme = Number(await deps.redis('INCR', sayac));
  if (deneme === 1) await deps.redis('EXPIRE', sayac, DENEME_S);
  if (deneme > DENEME_EN_COK) return fail(429, SINIR, 'rate_limited');

  const body = await govde(req);
  if (body instanceof Response) return body;
  const kayit = await deps.uye(eposta);
  if (!kayit) return fail(401, 'Oturum kapalı. Yeniden girin', 'unauthorized');
  const parolaYanlis = () => typeof body.parola !== 'string' || !body.parola || !deps.parolaTutar(kayit.h, body.parola);
  const basarili = async (yanit: unknown) => {
    await deps.redis('DEL', sayac);
    deps.uyeDegisti?.(eposta);
    return json(yanit);
  };

  if (yol === 'baslat') {
    if (parolaYanlis()) return fail(YANLIS, 'Parola yanlış', 'bad_password');
    if (ikiAdimAcik(kayit)) return fail(409, 'İki adımlı giriş zaten açık', 'iki_adim_acik');
    if (deps.sifirlamaAcik(eposta)) return fail(409, SIFIRLAMA_ACIK, 'sifirlama_acik');
    const sir = randomBytes(SIR_BAYT);
    await deps.redis('SET', bekleyenKey(eposta), JSON.stringify({ t: sirSifrele(sir, deps.anahtarlar[0]!, eposta), at: now }), 'EX', BEKLEYEN_S);
    return basarili({ ok: true, adres: otpauthAdresi(sir, eposta), anahtar: base32(sir), bitis: now + BEKLEYEN_S * 1000 } satisfies IkiAdimBaslatYaniti);
  }

  if (yol === 'onayla') {
    if (ikiAdimAcik(kayit)) return fail(409, 'İki adımlı giriş zaten açık', 'iki_adim_acik');
    if (deps.sifirlamaAcik(eposta)) return fail(409, SIFIRLAMA_ACIK, 'sifirlama_acik');
    const raw = await deps.redis('GET', bekleyenKey(eposta));
    let bekleyen: { t?: unknown; at?: unknown } | null = null;
    try {
      bekleyen = typeof raw === 'string' ? (JSON.parse(raw) as { t?: unknown; at?: unknown }) : null;
    } catch {
      bekleyen = null;
    }
    const c = bekleyen && typeof bekleyen.at === 'number' && bekleyen.at + BEKLEYEN_S * 1000 > now ? sirCoz(bekleyen.t, deps.anahtarlar, eposta) : null;
    if (!c) return fail(409, 'Kurulumun süresi doldu; yeniden başlatın', 'bekleyen_yok');
    const sonuc = await koduDene(deps.redis, eposta, c.sir, body.kod, now);
    if (sonuc === 'kilitli') return fail(429, SINIR, 'rate_limited');
    if (sonuc === 'yanlis') return fail(YANLIS, YANLIS_KOD, 'bad_totp');
    if (!(await deps.uyeYaz(eposta, { ...kayit, t: sirSifrele(c.sir, deps.anahtarlar[0]!, eposta) }))) return fail(401, 'Oturum kapalı. Yeniden girin', 'unauthorized');
    await deps.redis('DEL', bekleyenKey(eposta));
    return basarili({ ok: true, acik: true });
  }

  // kapat
  if (!ikiAdimAcik(kayit)) return fail(409, 'İki adımlı giriş zaten kapalı', 'iki_adim_kapali');
  if (parolaYanlis()) return fail(YANLIS, 'Parola yanlış', 'bad_password');
  const c = sirCoz(kayit.t, deps.anahtarlar, eposta);
  if (!c) return fail(503, OKUNAMADI, 'totp_unreadable');
  const sonuc = await koduDene(deps.redis, eposta, c.sir, body.kod, now);
  if (sonuc === 'kilitli') return fail(429, SINIR, 'rate_limited');
  if (sonuc === 'yanlis') return fail(YANLIS, YANLIS_KOD, 'bad_totp');
  if (!(await deps.uyeYaz(eposta, sirsiz(kayit)))) return fail(401, 'Oturum kapalı. Yeniden girin', 'unauthorized');
  return basarili({ ok: true, acik: false });
}
