/**
 * Kasa Asistanının imzaları (docs/ASISTAN-SES.md › Güvenlik): oturum belirteci, sabit süreli karşılaştırma, ElevenLabs
 * webhook imzası ve ortamın hazır olup olmadığı. Saf: Redis ve ağ yok, testler doğrudan çağırır. Asil yönetim panelinin
 * belirteciyle aynı biçim (src/server/asistan-ses/belirtec.ts); iki depo ortak paket kullanmaz, aynı testle kilitlidir.
 *
 * Belirteç: `<yük base64url>.<HMAC-SHA256 base64url>`, anahtar AGENT_SESSION_SECRET (AGENT_TOOL_SECRET'tan türetilmez,
 * ondan farklı olmalı). Yük: sürüm, üyenin opak kimliği (e-postanın HMAC'i: e-posta ElevenLabs'e gitmez), rol, şube
 * kapsamı ("hepsi" ya da dükkân kimlikleri), kanal, bitiş (en çok 2 saat) ve rastgele nonce. Biçimsiz, imzası bozuk,
 * başka anahtarla imzalı, süresi geçmiş, ömründen uzun ya da sürümü bilinmeyen belirteç null döner (neden söylenmez).
 */
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { ASISTAN_ORTAM, type AsistanOrtamAdi, ORTAM_EN_KISA } from '../shared/asistan.js';
import { UYE_ROLLERI, type UyeRolu } from '../shared/kontrol.js';

/** Belirtecin biçim sürümü: yük değişirse artar, eskisi reddedilir */
export const BELIRTEC_SURUMU = 1;
/** Belirtecin ömrü: 2 saat */
export const BELIRTEC_OMRU_MS = 2 * 60 * 60 * 1000;
/** İmza anahtarının en kısa boyu */
export const ANAHTAR_EN_KISA = 32;
/** Belirtecin en uzun boyu (daha uzunu ayrıştırılmadan reddedilir) */
const BELIRTEC_EN_UZUN = 4096;

export type AsistanKanali = 'sesli' | 'yazili';
/** Şube kapsamı: bütün şubeler ya da dükkân kimlikleri */
export type OturumKapsami = 'hepsi' | string[];

export interface OturumYuku {
  v: typeof BELIRTEC_SURUMU;
  /** Üyenin opak kimliği (`uyeKimligi`) */
  uid: string;
  rol: UyeRolu;
  kapsam: OturumKapsami;
  kanal: AsistanKanali;
  /** Bitiş (ms, Unix) */
  exp: number;
  /** Rastgele değer: oturum kaydının anahtarı da budur */
  n: string;
}

const DUKKAN_RE = /^[a-z0-9-]{1,40}$/;

const yukSemasi = z
  .object({
    v: z.literal(BELIRTEC_SURUMU),
    uid: z.string().regex(/^[A-Za-z0-9_-]{16,64}$/),
    rol: z.enum(UYE_ROLLERI),
    kapsam: z.union([z.literal('hepsi'), z.array(z.string().regex(DUKKAN_RE)).min(1).max(20)]),
    kanal: z.enum(['sesli', 'yazili']),
    exp: z.number().int().positive(),
    n: z.string().regex(/^[A-Za-z0-9_-]{16,64}$/),
  })
  .strict();

const imza = (govde: string, anahtar: string) => createHmac('sha256', anahtar).update(`asistan-ses:${govde}`).digest('base64url');

/** İmza anahtarı kullanılabilir mi (tanımlı ve yeterince uzun) */
export function anahtarHazir(anahtar: string | undefined | null): anahtar is string {
  return typeof anahtar === 'string' && anahtar.trim().length >= ANAHTAR_EN_KISA;
}

/** Sabit süreli eşitlik: iki değerin özeti karşılaştırılır (boy farkı da sızmaz) */
export function sabitSureliEsit(a: string, b: string): boolean {
  const ha = createHash('sha256').update(a, 'utf8').digest();
  const hb = createHash('sha256').update(b, 'utf8').digest();
  return timingSafeEqual(ha, hb);
}

/** Üyenin opak kimliği: e-postanın oturum anahtarıyla HMAC'i (22 karakter). Belirteç ve sayaçlar bunu taşır, e-postayı değil */
export const uyeKimligi = (eposta: string, anahtar: string) => createHmac('sha256', anahtar).update(`asistan-uye:${eposta}`).digest('base64url').slice(0, 22);

export interface BelirtecGirdisi {
  uid: string;
  rol: UyeRolu;
  kapsam: OturumKapsami;
  kanal: AsistanKanali;
}

/** Yeni belirteç: bitiş `now + 2 saat`, rastgele nonce. Dönen `n` oturum kaydının anahtarıdır */
export function belirtecUret(girdi: BelirtecGirdisi, anahtar: string, now = Date.now()): { belirtec: string; yuk: OturumYuku } {
  if (!anahtarHazir(anahtar)) throw new Error('AGENT_SESSION_SECRET tanımsız ya da kısa');
  const yuk: OturumYuku = {
    v: BELIRTEC_SURUMU,
    uid: girdi.uid,
    rol: girdi.rol,
    kapsam: girdi.kapsam === 'hepsi' ? 'hepsi' : [...girdi.kapsam],
    kanal: girdi.kanal,
    exp: now + BELIRTEC_OMRU_MS,
    n: randomBytes(16).toString('base64url'),
  };
  if (!yukSemasi.safeParse(yuk).success) throw new Error('Belirteç yükü geçersiz');
  const govde = Buffer.from(JSON.stringify(yuk), 'utf8').toString('base64url');
  return { belirtec: `${govde}.${imza(govde, anahtar)}`, yuk };
}

/** Belirteci doğrular: geçerliyse yük, değilse null (biçimsiz, imza, süre, sürüm) */
export function belirtecDogrula(belirtec: unknown, anahtar: string | undefined | null, now = Date.now()): OturumYuku | null {
  if (!anahtarHazir(anahtar)) return null;
  if (typeof belirtec !== 'string' || belirtec.length === 0 || belirtec.length > BELIRTEC_EN_UZUN) return null;
  const parcalar = belirtec.split('.');
  if (parcalar.length !== 2) return null;
  const [govde, verilen] = parcalar as [string, string];
  if (!/^[A-Za-z0-9_-]+$/.test(govde) || !/^[A-Za-z0-9_-]{43}$/.test(verilen)) return null;
  // Metin olarak karşılaştırılır: base64url'in son karakterinin artık bitleri değişince bayt karşılaştırması aynı kalırdı
  if (!sabitSureliEsit(verilen, imza(govde, anahtar))) return null;
  let ham: unknown;
  try {
    ham = JSON.parse(Buffer.from(govde, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
  const parsed = yukSemasi.safeParse(ham);
  if (!parsed.success) return null;
  const yuk = parsed.data as OturumYuku;
  // Bitiş geçmişse ya da ömürden uzun bir bitiş yazılmışsa (anahtar sızmadıkça olmaz) reddedilir
  if (yuk.exp <= now || yuk.exp > now + BELIRTEC_OMRU_MS) return null;
  return yuk;
}

// ─── ElevenLabs webhook imzası ───────────────────────────────────────────────

/** İmzanın zaman damgası en çok bu kadar eski olabilir (ElevenLabs SDK'sının `constructEvent`'iyle aynı: 30 dakika) */
export const WEBHOOK_PENCERESI_MS = 30 * 60 * 1000;
/** Gelecekteki zaman damgasının payı (saat farkı) */
export const WEBHOOK_GELECEK_PAYI_MS = 5 * 60 * 1000;

/**
 * `ElevenLabs-Signature` başlığı: `t=<unix sn>,v0=<hex HMAC-SHA256(gizli, "<t>.<ham gövde>")>` (SDK'nın constructEvent'iyle
 * aynı algoritma; paket eklenmediği için burada yazılı, aynı test vektörüyle kilitli). Eski (30 dakikadan) ya da gelecekteki
 * zaman damgası, eksik parça ve tutmayan imza false. Karşılaştırma sabit süreli
 */
export function webhookImzasiTutar(hamGovde: string, baslik: string | null | undefined, gizli: string, now = Date.now()): boolean {
  if (!baslik || !gizli || baslik.length > 1024) return false;
  const parcalar = baslik.split(',').map((x) => x.trim());
  const t = parcalar.find((x) => x.startsWith('t='))?.slice(2);
  const imzalar = parcalar.filter((x) => x.startsWith('v0=')).map((x) => x.slice(3));
  if (!t || !/^\d{1,12}$/.test(t) || !imzalar.length) return false;
  const ms = Number(t) * 1000;
  if (ms < now - WEBHOOK_PENCERESI_MS || ms > now + WEBHOOK_GELECEK_PAYI_MS) return false;
  const beklenen = createHmac('sha256', gizli).update(`${t}.${hamGovde}`).digest('hex');
  return imzalar.some((v) => /^[0-9a-f]{64}$/.test(v) && sabitSureliEsit(v, beklenen));
}

/** Testler ve kurulum için: verilen gövdenin imza başlığı */
export const webhookImzasi = (hamGovde: string, gizli: string, t = Math.floor(Date.now() / 1000)) => `t=${t},v0=${createHmac('sha256', gizli).update(`${t}.${hamGovde}`).digest('hex')}`;

// ─── Ortam ───────────────────────────────────────────────────────────────────

/** Ortam değişkeni → var mı (değer dönmez): boş ya da `ORTAM_EN_KISA`'dan kısa olan yok sayılır */
export function ortamDurumu(env: Readonly<Record<string, string | undefined>>): Record<AsistanOrtamAdi, boolean> {
  const out = {} as Record<AsistanOrtamAdi, boolean>;
  for (const ad of ASISTAN_ORTAM) out[ad] = (env[ad] ?? '').trim().length >= ORTAM_EN_KISA[ad];
  return out;
}

/**
 * Asistan için ortam hazır mı: bütün değişkenler var, ajan kimliği biçimli ve iki gizli değer (araç ve oturum) birbirinden
 * farklı (birini bilen ötekini bilmesin). Hazır değilse asistanın hiçbir ucu Redis'e ve ElevenLabs'e gitmez
 */
export function ortamHazir(env: Readonly<Record<string, string | undefined>>): boolean {
  const d = ortamDurumu(env);
  if (!ASISTAN_ORTAM.every((ad) => d[ad])) return false;
  if (!/^[A-Za-z0-9_-]{8,64}$/.test((env.ELEVENLABS_POS_AGENT_ID ?? '').trim())) return false;
  return (env.AGENT_TOOL_SECRET ?? '').trim() !== (env.AGENT_SESSION_SECRET ?? '').trim();
}
