import { randomBytes } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { ILK_PERSONEL_ROLLERI, type IlkPersonelRolu } from '@shared/acilis';
import { gecerliDil } from '@shared/dil';
import { db, schema } from '../db/client';
import { env } from '../env';
import { hashPin } from '../lib/auth';
import { isSamplePin } from '../lib/ornek-pin';
import { getSettings, getSyncState, setSyncState } from '../lib/settings';
import { MIN_SECRET_LENGTH, signedHeaders } from '../lib/signature';
import { ESKI_KASA_DENETIMI } from '../lib/sube';
import { installedVersion } from '../lib/surum';
import type { BekleyenKisi } from '../services/ilk-personel';
import { branchLocked } from './lafmaliyet';

/**
 * Kasa açılışının kasaya ait ortak parçaları (docs/03-ENTEGRASYON.md §4d): yeni akışın kapısının yerel koşulları,
 * kasanın kendini panele tanıttığı alan (`kasa: { kimlik, surum, acikAnahtar }`), ladmin'den gelen ilk personelin
 * çözülmesi ve teslim onayı. Hem ladmin girişi (server/sync/ladmin-acilis.ts) hem kurulum kodu
 * (server/sync/kurulum-kodu.ts) kullanır.
 */

/** `sync_state`: doğrulamanın sonucu (`{ sube, at, kisi }` ya da internet yokken `{ bekliyor: true, at, kisi }`) */
export const DOGRULAMA_KEY = 'acilis.dogrulama';
/** `sync_state`: panele gidemeyen teslim onayı (sonraki açılışta yeniden denenir) */
export const TESLIM_KEY = 'acilis.teslim';
/** `sync_state`: Merkez kimliği yokken kasanın bir kez ürettiği kalıcı kimlik */
export const KIMLIK_KEY = 'kasa.kimlik';
/** Panelin kasa açılışı uçları (lafmaliyet docs/ASILPOS.md › Kasa açılışı) */
export const ACILIS_YOLLARI = { giris: '/api/asilpos/acilis/giris', bagla: '/api/asilpos/acilis/bagla', teslim: '/api/asilpos/acilis/teslim' } as const;

export interface AcilisDogrulama {
  sube?: { id: string; ad: string };
  at: number;
  /** Girişi yapan asıl yöneticinin adı (bekliyorsa işlemi yapan patron) */
  kisi?: string | null;
  /** İnternet yokken sonraya bırakıldı: kabukta şerit kalır */
  bekliyor?: true;
}

export function dogrulama(): AcilisDogrulama | null {
  const d = getSyncState<AcilisDogrulama>(DOGRULAMA_KEY);
  if (!d || typeof d !== 'object') return null;
  if (d.bekliyor === true) return d;
  return d.sube && typeof d.sube.id === 'string' ? d : null;
}

/** Kasa ladmin hesabıyla bir şubeye bağlandı (sonraya bırakılmış doğrulama sayılmaz) */
export const ladminBagli = () => dogrulama()?.sube ?? null;

/** Tarayıcı demosu: sunucu sayfanın içinde çalışır, dışarı istek atılmaz (docs/DEMO.md) */
export const tarayiciDemosu = () => typeof (globalThis as { document?: unknown }).document !== 'undefined';

function gercekGunVar(): boolean {
  return !!db.select({ id: schema.businessDays.id }).from(schema.businessDays).where(eq(schema.businessDays.trainingDay, false)).limit(1).get();
}

/**
 * Kapının yerel koşulları (ağ yok): kasa gerçek kullanıma geçmemiş ya da doğrulaması bekliyor (bu kaydı yalnız yeni
 * akış yazar); eski kasa işareti yazılı değil; gerçek gün yok (doğrulaması bekleyen kasada bu koşul aranmaz: şube
 * bağlanana dek hatırlatma sürer); şube kilitli değil (lafmaliyet bir gün kabul etmemiş);
 * tarayıcı demosu değil. Zaten gerçek kullanımda olan kasa (Marina) en az birini bozar: yeni akışın hiçbir parçası
 * devreye girmez. Panelin açılış ucunun yanıt vermesi ayrı koşuldur (ladmin-acilis.ts)
 */
export function yeniKasa(): boolean {
  if (tarayiciDemosu()) return false;
  // Doğrulaması sonraya bırakılmış kasa (internet yoktu): gerçek kullanıma geçse ve gerçek günü olsa da kapı açık kalır;
  // şerit hatırlatmayı sürdürür, kasa ladmin girişiyle şubesine bağlanabilir. Bu kaydı yalnız yeni akış yazar (Marina'da yok)
  const bekliyor = dogrulama()?.bekliyor === true;
  if (getSettings().liveSince != null && !bekliyor) return false;
  if (getSyncState<{ yazildi?: unknown }>(ESKI_KASA_DENETIMI)?.yazildi === true) return false;
  if (!bekliyor && gercekGunVar()) return false;
  return !branchLocked();
}

/** Kabuğun şeridi (bootstrap): doğrulama sonraya bırakıldı ve kapı hâlâ açık. Ağ çağrısı yok */
export function acilisBekliyor(): boolean {
  return dogrulama()?.bekliyor === true && yeniKasa();
}

/** İlk personel bu kasaya inebilir mi: yeni kasa ve gerçek kullanım başlamamış (canlıdan sonra PIN'ler kasada verilir) */
export const personelAlinir = () => yeniKasa() && getSettings().liveSince == null;

const KIMLIK_RE = /^[A-Za-z0-9_-]{8,64}$/;
const SURUM_RE = /^[\w.+-]{1,40}$/;

/** Kasanın kalıcı kimliği: Merkez kurulum kimliği, yoksa bir kez üretilip saklanan kimlik */
export function kasaKimligi(): string {
  const merkez = getSyncState<{ id?: unknown }>('merkez.kimlik')?.id;
  if (typeof merkez === 'string' && KIMLIK_RE.test(merkez)) return merkez;
  const kayitli = getSyncState<unknown>(KIMLIK_KEY);
  if (typeof kayitli === 'string' && KIMLIK_RE.test(kayitli)) return kayitli;
  const yeni = randomBytes(18).toString('base64url');
  setSyncState(KIMLIK_KEY, yeni);
  return yeni;
}

/** Kurulu sürüm (paketin sürümü; yoksa npm'in verdiği); biçime uymazsa yok */
export function kasaSurumu(): string | null {
  const v = installedVersion().version || process.env.npm_package_version || '';
  return SURUM_RE.test(v) ? v : null;
}

/**
 * İstekteki `kasa` alanı. `acikAnahtar`: kasanın RSA-OAEP açık anahtarı (Uzaktan yönetimin anahtar çifti,
 * server/sync/kontrol.ts); panel ilk personelin PIN'lerini onunla şifreler. Yalnız personel alınacaksa gönderilir
 */
export async function kasaAlani(opts: { acikAnahtar: boolean }): Promise<{ kimlik: string; surum?: string; acikAnahtar?: string }> {
  const surum = kasaSurumu();
  const out: { kimlik: string; surum?: string; acikAnahtar?: string } = { kimlik: kasaKimligi(), ...(surum ? { surum } : {}) };
  if (opts.acikAnahtar && !tarayiciDemosu()) {
    try {
      out.acikAnahtar = (await import('./kontrol')).kasaAcikAnahtari();
    } catch {
      // Anahtar üretilemezse personel gelmez; kasa bugünkü PIN akışıyla açılır
    }
  }
  return out;
}

const AD_MAX = 40;
const ROL_ETIKETI: Record<IlkPersonelRolu, string> = { patron: 'Patron', mudur: 'Müdür', kasiyer: 'Barista' };

/**
 * Panelin `personel` alanı → kasanın özetleri. Her PIN kasanın özel anahtarıyla çözülür, kurallar yeniden denetlenir
 * (4-6 rakam, örnek PIN değil, tek rakamın tekrarı değil, üçü farklı; ad en çok 40 karakter) ve hemen özetlenir. Düz
 * PIN döndürülmez, yazılmaz. Panelde kişinin dili seçildiyse `dil` de okunur. Alan yoksa ya da dizi değilse null
 */
export async function personeliCoz(raw: unknown): Promise<{ kisi: BekleyenKisi[]; atlanan: { rol: IlkPersonelRolu; ad: string; neden: string }[] } | null> {
  if (!Array.isArray(raw)) return null;
  const { pinCoz } = await import('./kontrol');
  const kisi: BekleyenKisi[] = [];
  const atlanan: { rol: IlkPersonelRolu; ad: string; neden: string }[] = [];
  const roller = new Set<string>();
  const ozetler = new Set<string>();
  for (const item of raw.slice(0, 6)) {
    if (!item || typeof item !== 'object') continue;
    const o = item as Record<string, unknown>;
    const rol = ILK_PERSONEL_ROLLERI.find((r) => r === o.rol);
    if (!rol || roller.has(rol)) continue;
    roller.add(rol);
    const ad = typeof o.ad === 'string' ? o.ad.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, AD_MAX) : '';
    const goster = ad || ROL_ETIKETI[rol];
    if (!ad) {
      atlanan.push({ rol, ad: goster, neden: 'Adı yok' });
      continue;
    }
    const pin = typeof o.pin === 'string' && o.pin.length <= 1024 ? pinCoz(o.pin) : null;
    const neden = !pin
      ? 'PIN çözülemedi'
      : !/^\d{4,6}$/.test(pin)
        ? 'PIN 4-6 rakam değil'
        : isSamplePin(pin)
          ? 'PIN deneme döneminin örnek PIN’i'
          : /^(\d)\1+$/.test(pin)
            ? 'PIN tek rakamın tekrarı'
            : null;
    if (neden) {
      atlanan.push({ rol, ad, neden });
      continue;
    }
    const pinHash = hashPin(pin!);
    if (ozetler.has(pinHash)) {
      atlanan.push({ rol, ad, neden: 'PIN başka bir kişininkiyle aynı' });
      continue;
    }
    ozetler.add(pinHash);
    kisi.push({ rol, ad, pinHash, ...(gecerliDil(o.dil) ? { dil: o.dil } : {}) });
  }
  return { kisi, atlanan };
}

/**
 * Teslim onayı (`POST /api/asilpos/acilis/teslim`, şube anahtarıyla imzalı; gövde `{ "tamam": true }`): panel mühürlü
 * PIN'leri siler. Döner: panel onayladı mı (ağ hatası, ret ya da başka yanıt false)
 */
export async function teslimGonder(adres: string, secret: string): Promise<boolean> {
  if (secret.length < MIN_SECRET_LENGTH) return false;
  try {
    const url = new URL(ACILIS_YOLLARI.teslim, adres);
    const raw = JSON.stringify({ tamam: true });
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json', ...signedHeaders(secret, 'POST', url, raw) },
      body: raw,
      signal: AbortSignal.timeout(8000),
      redirect: 'manual',
    });
    const json = (await res.json().catch(() => null)) as { ok?: unknown } | null;
    return res.status === 200 && json?.ok === true;
  } catch {
    return false;
  }
}

/** Teslim edilemediyse sonraki açılışta: yeni sunucu bağlantının anahtarıyla bir kez yeniden dener. Kayıt yoksa istek yok */
export async function teslimYinele(now = Date.now()): Promise<boolean | null> {
  const kayit = getSyncState<{ at?: number }>(TESLIM_KEY);
  if (!kayit) return null;
  const sil = () => db.delete(schema.syncState).where(eq(schema.syncState.key, TESLIM_KEY)).run();
  // Panel onaysız mührü 24 saatte zaten siler; bir haftadan eski kayıt bırakılır
  if (typeof kayit.at === 'number' && now - kayit.at > 7 * 86_400_000) {
    sil();
    return null;
  }
  let adres: string;
  try {
    adres = new URL(env.lafmaliyetUrl).origin;
  } catch {
    return null;
  }
  const ok = await teslimGonder(adres, env.lafmaliyetToken);
  if (ok) sil();
  return ok;
}
