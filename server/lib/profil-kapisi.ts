import { eq } from 'drizzle-orm';
import type { MiddlewareHandler } from 'hono';
import { ekAcik, kapiAcik, PROFIL_KAPALI, type ProfilEkAnahtari, profilEkKapaliMetni, profilEkOzelligiKapali, PROFIL_ODEME_CINSLERI, PROFIL_ROLLERI, yetkiAcik, type ProfilKapiAnahtari, profilKapaliMetni, profilKapaliNedeni, ucKapisi } from '@shared/profil-ekranlari';
import type { Permission, Role } from '@shared/permissions';
import { fisDili, type SubeProfili } from '@shared/profil';
import { type DB, db, schema, type Tx } from '../db/client';
import { HttpError } from './http';
import { kasaProfili } from './profil';

/**
 * Şube profilinin kapıları sunucuda (KP-12; tablo shared/profil-ekranlari.ts). Kapalı kapının ucu 403 `profil_kapali`
 * döner ("Masalar mağaza şubesinde kullanılmıyor"): veri vermez, hiçbir şey yazmaz. Profil yoksa ya da varsayılansa
 * (bugünkü her Türkiye kafesi) hiçbir kapı çalışmaz. AsilPOS Uzaktan komutları kasanın kendi uçlarını çağırdığından
 * (server/sync/kontrol.ts `uygula`) aynı kapıdan geçer.
 */

/** Kapalı kapının hatası */
export function profilKapaliHatasi(kapi: ProfilKapiAnahtari, p: SubeProfili = kasaProfili()): HttpError {
  // Adı ve nedeni sözlükte: ekranını İngilizce gören kişi ve İngilizce şube iletiyi kendi dilinde okur. `dil` oturumsuz çağrı
  // ekranı için (kişisi yok, şubenin dilini bilmez); yalnız Türkçe olmayan şubede gider
  const neden = profilKapaliNedeni(kapi, p) === 'isTuru' ? 'hata.profil_kapali.magazada' : 'hata.profil_kapali.ulkede';
  return new HttpError(403, profilKapaliMetni(kapi, p), PROFIL_KAPALI, { kapi, ...(p.dil !== 'tr' ? { dil: p.dil } : {}) }).sozlu(neden, { ozellik: { anahtar: `hata.profil_kapali.kapi.${kapi}` } });
}

/** Kapı kapalıysa 403 fırlatır (gövdeye bağlı kapılar: masa siparişi, kişi sayısı, ayar alanı, porsiyon) */
export function profilKapisi(kapi: ProfilKapiAnahtari, t: Tx | DB = db): void {
  const p = kasaProfili(t);
  if (!kapiAcik(kapi, p)) throw profilKapaliHatasi(kapi, p);
}

/** Kapı açık mı (sunucunun profiliyle) */
export const kasadaAcik = (kapi: ProfilKapiAnahtari, t: Tx | DB = db): boolean => kapiAcik(kapi, kasaProfili(t));

/** Mağazaya özel ek (KP-13; `PROFIL_EKLERI`) bu kasada açık mı: kafede (profil yok ya da varsayılan) hiçbir zaman */
export const kasadaEkAcik = (ek: ProfilEkAnahtari, t: Tx | DB = db): boolean => ekAcik(ek, kasaProfili(t));

/**
 * Satılan ürünün çeşidi (renk, beden) satırda ayrı yazılır mı: mağaza ürün eki açık ve fiş dili Türkçe olmayan mağaza
 * (iade kodunun kuralı, server/services/fis-kodu.ts). Kafede ve Türkçe mağazada fiş ve gün yükü bayt bayt aynı kalır
 */
export const cesitSatirda = (t: Tx | DB = db): boolean => {
  const p = kasaProfili(t);
  return ekAcik('magazaUrun', p) && fisDili(p) !== 'tr';
};

/**
 * Kapalı ekin hatası (403 `profil_kapali`, `ek` ile). Mağazada ekin özelliği kapalıysa (stok ya da iade) ayrıca `kural`
 * (`ozellik.<ek>`): istemci "bu şubede açık değil" metnini çevirir (`hata.profil_kapali.ozellik.<ek>`). Kafede `kural` yok
 */
export function profilEkKapaliHatasi(ek: ProfilEkAnahtari, p: SubeProfili = kasaProfili()): HttpError {
  return new HttpError(403, profilEkKapaliMetni(ek, p), PROFIL_KAPALI, { ek, ...(profilEkOzelligiKapali(ek, p) ? { kural: `ozellik.${ek}` } : {}) });
}

/** Ek kapalıysa 403 `profil_kapali` (mağazaya özel uç: KP-16a Yönetim › Stok) */
export function profilEkKapisi(ek: ProfilEkAnahtari, t: Tx | DB = db): void {
  const p = kasaProfili(t);
  if (!ekAcik(ek, p)) throw profilEkKapaliHatasi(ek, p);
}

/**
 * `/api/*` uçlarının kapısı (shared/profil-ekranlari.ts `PROFIL_UCLARI`): oturum denetiminden sonra, uç çalışmadan önce.
 * Kapısı olmayan uçta profil okunmaz
 */
export const profilKapisiMiddleware: MiddlewareHandler = async (c, next) => {
  const kapi = ucKapisi(c.req.method, c.req.path.replace(/^\/api(?=\/)/, ''));
  if (kapi) profilKapisi(kapi);
  return next();
};

/** Ödeme türünün cinsi bu kasada alınabilir mi (yemek kartı Türkiye kafesinin); kapalıysa 403 */
export function odemeTuruKapisi(methodId: string, t: Tx | DB = db): void {
  const m = t.select({ kind: schema.paymentMethods.kind }).from(schema.paymentMethods).where(eq(schema.paymentMethods.id, methodId)).get();
  if (m) odemeCinsiKapisi(m.kind, t);
}

/** Ödeme türü cinsinin kapısı (yeni ya da düzenlenen tür) */
export function odemeCinsiKapisi(kind: string, t: Tx | DB = db): void {
  const kapi = PROFIL_ODEME_CINSLERI[kind];
  if (kapi) profilKapisi(kapi, t);
}

/**
 * Rol ve personel ekranında görünmeyen yetkiler (kapalı ekranın işine yarayanlar; shared/profil-ekranlari.ts
 * `PROFIL_YETKILERI`) düzenlemeyle silinmez ve eklenmez: yeni setin görünen kısmı, eski setin gizli kısmı. Profil varsayılansa
 * yeni set aynen döner. Kayıtlı rol setleri ve kişinin ek ya da kaldırılan yetkileri profil varsayılana dönünce yerindedir
 */
export function gizliYetkileriKoru(yeni: readonly Permission[], once: readonly Permission[], t: Tx | DB = db): Permission[] {
  const p = kasaProfili(t);
  const gizli = (x: Permission) => !yetkiAcik(x, p);
  if (!yeni.some(gizli) && !once.some(gizli)) return [...yeni];
  return [...new Set([...yeni.filter((x) => !gizli(x)), ...once.filter(gizli)])];
}

/** Rolün işi kapalı ekrandaysa (garson, bar ekranı rolü; mağaza şubesinde) yeni personele ve rol değişikliğinde 403 */
export function rolKapisi(rol: Role, t: Tx | DB = db): void {
  const kapi = PROFIL_ROLLERI[rol];
  if (kapi) profilKapisi(kapi, t);
}
