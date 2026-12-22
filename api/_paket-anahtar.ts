/**
 * Paket servis anahtarları telefondan (PS1-tel; docs/PAKET-PLATFORMLARI.md "Anahtarlar Uzaktan'dan"): sahip Trendyol ve
 * Yemeksepeti değerlerini AsilPOS Uzaktan › Kasa'dan şube için girer. Değer Redis'te şifreli durur (AES-256-GCM; anahtar
 * `ASILPOS_CLOUD_SECRET`'tan türer, ek doğrulama verisi şube ve alan adı: bir şubenin değeri öbürüne ya da başka alana
 * taşınamaz) ve kasanın bugünkü çekim ucu (`GET /api/uzaktan/anahtarlar`) onu Vercel ortamındaki değerin üstüne koyar.
 * Kasa programı değişmez: eski kasalar da 10 dakikalık çekimde alır.
 *
 * Değer hiçbir yanıtta, günlükte ya da hata iletisinde geri dönmez: uç yalnız "tanımlı mı", kaynağı ve son değişikliğin
 * anı ile kimin yaptığını söyler. Yalnız sahip görür ve yazar (yönetici ve izleyici 403). Ortak anahtar değişince
 * önceki değerle (`ASILPOS_CLOUD_SECRET_ONCEKI`) çözülen kayıt okunduğu anda (kasanın 10 dakikalık çekimi ya da sahibin
 * kartı) şimdiki anahtarla yeniden yazılır (`tazele`): önceki değer silinince kafenin paket platformu kapanmaz. Hiçbir
 * anahtarla çözülemeyen kayıt kasaya gitmez ve ekranda "Yeniden girin" yazar.
 * Alt çizgili dosya Vercel'de ayrı işlev olmaz (api/uzaktan.ts çağırır).
 */
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { CLOUD_KEY_GROUPS, CLOUD_KEYS, checkConnValue, connField, subeEtiketi } from '../shared/baglanti.js';
import { REDIS_ONEKI } from '../shared/eski-adlar.js';
import type { PaketAnahtarDurumu, PaketAnahtarYaniti } from '../shared/paket-anahtar.js';

type Redis = (...cmd: (string | number)[]) => Promise<unknown>;

/** Şubenin kayıt anahtarı: `${REDIS_ONEKI}pk:<ŞUBE>`; alan `<ANAHTAR>` şifreli değer, `m:<ANAHTAR>` değişikliğin anı ve kimi */
export const paketAnahtarKey = (sube: string) => `${REDIS_ONEKI}pk:${sube}`;
const META = 'm:';
/** Şifreli kaydın biçim öneki: biçim değişirse artar, eskisi çözülmez sayılır */
const SURUM = 'v1';
/** Bir değerin en uzun boyu (platform anahtarları kısa; gövde sınırı) */
export const DEGER_EN_UZUN = 512;
/** Gövdenin en uzun boyu */
const GOVDE_EN_UZUN = 8 * 1024;

const sifreAnahtari = (secret: string) => createHash('sha256').update(`asilpos-paket-anahtar:${secret}`, 'utf8').digest();
const ekVeri = (sube: string, key: string) => Buffer.from(`${sube}:${key}`, 'utf8');

/** Değeri şifreler: `v1.<iv>.<şifreli>.<etiket>` (base64url) */
export function sifrele(deger: string, sube: string, key: string, secret: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', sifreAnahtari(secret), iv);
  c.setAAD(ekVeri(sube, key));
  const sifreli = Buffer.concat([c.update(deger, 'utf8'), c.final()]);
  return [SURUM, iv.toString('base64url'), sifreli.toString('base64url'), c.getAuthTag().toString('base64url')].join('.');
}

/** Şifreli kaydı çözer: şimdiki anahtarla, tutmazsa önceki anahtar(lar)la; hiçbiri tutmazsa null (neden söylenmez) */
export const coz = (kayit: unknown, sube: string, key: string, secrets: readonly string[]): string | null => cozen(kayit, sube, key, secrets)?.deger ?? null;

/** `coz` ve kaydı kaçıncı anahtarın çözdüğü (0: şimdiki) */
function cozen(kayit: unknown, sube: string, key: string, secrets: readonly string[]): { deger: string; sira: number } | null {
  if (typeof kayit !== 'string' || kayit.length > 4 * DEGER_EN_UZUN) return null;
  const p = kayit.split('.');
  if (p.length !== 4 || p[0] !== SURUM) return null;
  const [iv, sifreli, etiket] = [p[1]!, p[2]!, p[3]!].map((x) => Buffer.from(x, 'base64url'));
  if (iv!.length !== 12 || etiket!.length !== 16) return null;
  for (const [sira, s] of secrets.entries()) {
    if (s.length < 32) continue;
    try {
      const d = createDecipheriv('aes-256-gcm', sifreAnahtari(s), iv!);
      d.setAAD(ekVeri(sube, key));
      d.setAuthTag(etiket!);
      return { deger: Buffer.concat([d.update(sifreli!), d.final()]).toString('utf8'), sira };
    } catch {
      // Bu anahtarla değil: sıradakini dene
    }
  }
  return null;
}

/**
 * Önceki anahtarla çözülen kayıtları şimdiki anahtarla yeniden yazar (anahtar değişimi, docs/07-UZAKTAN-ERISIM.md §7).
 * Yazmadan önce alan yeniden okunur: bu arada sahibin girdiği yeni değer ezilmez. Hepsi şimdiki anahtarlaysa hiç komut
 * yok; hata okumayı bozmaz (sonraki okuma yeniden dener). Değişikliğin anı ve kimi (`m:`) aynı kalır
 */
async function tazele(redis: Redis, sube: string, h: Record<string, string>, secrets: readonly string[]): Promise<void> {
  const simdiki = secrets[0] ?? '';
  if (simdiki.length < 32) return;
  for (const key of CLOUD_KEYS) {
    const c = key in h ? cozen(h[key], sube, key, secrets) : null;
    if (!c?.sira) continue;
    try {
      if ((await redis('HGET', paketAnahtarKey(sube), key)) === h[key]) await redis('HSET', paketAnahtarKey(sube), key, sifrele(c.deger, sube, key, simdiki));
    } catch {
      return;
    }
  }
}

/** Redis'in HGETALL yanıtı (dizi ya da nesne) → alan sözlüğü */
function hashOf(raw: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (Array.isArray(raw)) for (let i = 0; i + 1 < raw.length; i += 2) out[String(raw[i])] = String(raw[i + 1]);
  else if (raw && typeof raw === 'object') for (const [k, v] of Object.entries(raw)) out[k] = String(v);
  return out;
}

/** Değerin alan kuralına uyan temiz hâli; uymuyorsa hata iletisi (değer iletide geçmez) */
function temizDeger(key: string, deger: string): { value: string } | { error: string } {
  const field = connField(key);
  if (!field) return { error: 'Bilinmeyen alan' };
  if (deger.length > DEGER_EN_UZUN) return { error: `${field.label}: çok uzun` };
  const r = checkConnValue(field, deger);
  if ('error' in r) return { error: r.error };
  return r.value ? { value: r.value } : { error: `${field.label}: boş` };
}

/**
 * Kasanın çekim ucu için: şubenin Uzaktan'dan girilmiş, çözülebilen ve alan kuralına uyan değerleri (öneksiz adla).
 * Tek HGETALL (anahtar değişiminde bir kez ayrıca `tazele`); Redis'e ulaşılamazsa boş (kasa Vercel ortamındaki değerlerle
 * sürer)
 */
export async function uzaktanDegerleri(redis: Redis, sube: string, secrets: readonly string[]): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  let h: Record<string, string>;
  try {
    h = hashOf(await redis('HGETALL', paketAnahtarKey(sube)));
  } catch {
    return out;
  }
  for (const key of CLOUD_KEYS) {
    if (!(key in h)) continue;
    const v = coz(h[key], sube, key, secrets);
    if (v == null) continue;
    const t = temizDeger(key, v);
    if ('value' in t) out[key] = t.value;
  }
  await tazele(redis, sube, h, secrets);
  return out;
}

export interface PaketAnahtarDeps {
  redis: Redis;
  /** Oturumdaki üye; yoksa null */
  oturum: () => Promise<{ eposta: string | null; rol: string } | null>;
  /** Geçerli ama üye olmayan oturum (parolasız görünüm): 403 */
  gorunum?: () => Promise<boolean>;
  demo: boolean;
  /** Ortak anahtar (şifreleme) */
  secret: string;
  /** Çözmede denenecek önceki ortak anahtarlar */
  onceki: string[];
  /** Vercel ortamında şube adıyla tanımlı mı (değer okunmaz dışarı) */
  vercelde: (key: string, sube: string) => boolean;
  now?: () => number;
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
const fail = (status: number, error: string, code: string, kural?: string) => json({ error, code, ...(kural ? { kural } : {}) }, status);

async function durum(deps: PaketAnahtarDeps, sube: string): Promise<PaketAnahtarYaniti> {
  const h = hashOf(await deps.redis('HGETALL', paketAnahtarKey(sube)));
  const secrets = [deps.secret, ...deps.onceki];
  await tazele(deps.redis, sube, h, secrets);
  const gruplar = CLOUD_KEY_GROUPS.map((g) => ({
    id: g.id,
    ad: g.label,
    alanlar: g.keys.map((key): PaketAnahtarDurumu => {
      const field = connField(key);
      let meta: { at?: unknown; kim?: unknown } = {};
      try {
        meta = h[META + key] ? (JSON.parse(h[META + key]!) as typeof meta) : {};
      } catch {
        meta = {};
      }
      const kayitli = key in h;
      const cozuldu = kayitli && coz(h[key], sube, key, secrets) != null;
      return {
        key,
        ad: field?.label ?? key,
        gizli: field?.kind === 'secret',
        istegeBagli: !!field?.optional,
        uzaktan: kayitli ? { at: typeof meta.at === 'number' ? meta.at : null, kim: typeof meta.kim === 'string' ? meta.kim : null, cozulemedi: !cozuldu } : null,
        vercel: deps.vercelde(key, sube),
      };
    }),
  }));
  return { sube, gruplar };
}

/**
 * `GET /api/kontrol/paket-anahtarlari?sube=<şube>`: alanların durumu (değer yok). `POST` gövde
 * `{ sube, degerler: { <ANAHTAR>: "değer" | null } }`: dolu değer yazılır (şifreli), null Uzaktan'daki kaydı siler
 * (Vercel'deki değer varsa o geçerli olur). Yalnız sahip
 */
export async function paketAnahtarlari(req: Request, url: URL, deps: PaketAnahtarDeps): Promise<Response> {
  if (req.method !== 'GET' && req.method !== 'POST') return fail(405, 'Yalnız GET ve POST', 'method_not_allowed');
  if (deps.demo) return fail(403, 'Örnek görünümde paket servis anahtarı girilmez', 'remote_readonly');
  if (deps.secret.length < 32) return fail(503, 'AsilPOS Uzaktan kurulmamış (ASILPOS_CLOUD_SECRET)', 'not_configured', 'kurulum');
  const ben = await deps.oturum();
  if (!ben) {
    if (await deps.gorunum?.()) return fail(403, 'Uzaktan yönetim için üye girişi gerekir', 'remote_admin');
    return fail(401, 'Oturum kapalı. Yeniden girin', 'unauthorized');
  }
  if (ben.rol !== 'sahip') return fail(403, 'Paket servis anahtarlarını yalnız sahip girer', 'not_allowed');

  if (req.method === 'GET') {
    const sube = subeEtiketi(url.searchParams.get('sube'));
    if (!sube) return fail(400, 'Şube anlaşılamadı', 'bad_branch');
    return json(await durum(deps, sube));
  }

  const ham = await req.text().catch(() => '');
  if (ham.length > GOVDE_EN_UZUN) return fail(413, 'Gövde çok büyük', 'too_large');
  let govde: unknown;
  try {
    govde = JSON.parse(ham);
  } catch {
    return fail(400, 'Gövde anlaşılamadı', 'bad_body');
  }
  const g = govde as { sube?: unknown; degerler?: unknown };
  const sube = subeEtiketi(g?.sube);
  if (!sube) return fail(400, 'Şube anlaşılamadı', 'bad_branch');
  if (!g.degerler || typeof g.degerler !== 'object' || Array.isArray(g.degerler)) return fail(400, 'Değer yok', 'bad_body');
  const girdiler = Object.entries(g.degerler as Record<string, unknown>);
  if (!girdiler.length) return fail(400, 'Değer yok', 'bad_body');
  const yaz: [string, string][] = [];
  const sil: string[] = [];
  const hatalar: string[] = [];
  for (const [key, v] of girdiler) {
    if (!CLOUD_KEYS.includes(key)) return fail(400, 'Bilinmeyen alan', 'bad_body');
    if (v === null) sil.push(key);
    else if (typeof v === 'string') {
      const t = temizDeger(key, v);
      if ('error' in t) hatalar.push(t.error);
      else yaz.push([key, t.value]);
    } else return fail(400, 'Değer metin ya da boş olmalı', 'bad_body');
  }
  if (hatalar.length) return fail(400, hatalar.join(' · '), 'bad_value');

  const at = (deps.now ?? Date.now)();
  const meta = JSON.stringify({ at, kim: ben.eposta });
  const k = paketAnahtarKey(sube);
  if (yaz.length) await deps.redis('HSET', k, ...yaz.flatMap(([key, v]) => [key, sifrele(v, sube, key, deps.secret), META + key, meta]));
  if (sil.length) await deps.redis('HDEL', k, ...sil.flatMap((key) => [key, META + key]));
  return json({ ...(await durum(deps, sube)), degisen: [...yaz.map(([key]) => key), ...sil] });
}
