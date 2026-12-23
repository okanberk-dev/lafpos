import { Hono } from 'hono';
import { elevenLabsAdresiMi } from '@shared/asistan-istemci';
import { subeEtiketi } from '@shared/baglanti';
import { KASA_OTURUM_BULUT_YOLU, KASA_SABIT_DEGISKENLER, type KasaAsistanOturumu, type KasaOturumIstegi } from '@shared/kasa-asistan';
import { profilKafedenFarkli } from '@shared/profil-ekranlari';
import { env } from '../env';
import { type AppEnv, requirePermission } from '../lib/auth';
import { HttpError } from '../lib/http';
import { kafeFetch, uzaktanKurulu } from '../lib/kafe-anahtari';
import { kasaProfili } from '../lib/profil';
import { getSettings } from '../lib/settings';

/**
 * Kasa içi asistan (KEL-4; docs/ASISTAN-SES.md "Kasa içi asistan"): tarayıcı ElevenLabs'e doğrudan bağlanır, ama imzalı
 * adresi kasa sunucusu AsilPOS Uzaktan'dan alır (ElevenLabs anahtarı kasada ve tarayıcıda yok). Buluta kafe anahtarıyla
 * imzalı istekte yalnız kişinin rolü ve kasanın şube etiketi gider (bulut sınırı şube başına sayar; ortak anahtarla
 * imzalayan kasalar tek kovaya düşmesin): ad, PIN ve adisyon gitmez. Asistanın araçları tarayıcıda çalışır ve kasanın
 * öteki uçlarını kişinin yetkisiyle çağırır (src/lib/kasa-asistan.ts); bu uç hiçbir şey yazmaz.
 *
 * Kapılar: ayar kapalıysa (Yönetim › Ayarlar, varsayılan kapalı) 409; sipariş alma yetkisi; Uzaktan tanımlı değilse 409.
 * Bulutun Türkçe nedeni (günlük sınır) olduğu gibi, öbür hatalar genel metinle döner (yanıt gövdesi yazılmaz).
 */
export const asistanRoutes = new Hono<AppEnv>();

/** Buluta istek süresi: imzalı adres ElevenLabs'ten alınır (bulutun kendi süresi 8 sn) */
const BULUT_SURESI_MS = 12_000;

export const ASISTAN_METINLERI = {
  kapali: 'Asistan kapalı: Yönetim › Ayarlar › Kasa ve gün’den açılır',
  uzaktanYok: 'Asistan için AsilPOS Uzaktan bağlantısı gerekir (Yönetim › Bağlantı bilgileri)',
  ag: 'Asistana ulaşılamadı; internet bağlantısını kontrol edip yeniden deneyin',
  kurulmadi: 'Asistan henüz kurulmadı: AsilPOS Uzaktan’da asistanın ElevenLabs ajanı tanımlı değil',
  bulut: 'Asistan şu an başlatılamadı; biraz sonra yeniden deneyin',
} as const;

asistanRoutes.post('/oturum', async (c) => {
  const user = c.get('user');
  requirePermission(user, 'siparis.al');
  if (!getSettings().asistan) throw new HttpError(409, ASISTAN_METINLERI.kapali, 'asistan_kapali');
  if (!uzaktanKurulu()) throw new HttpError(409, ASISTAN_METINLERI.uzaktanYok, 'asistan_uzaktan');
  const sube = subeEtiketi(getSettings().branchId);
  const govde: KasaOturumIstegi = { rol: user.role, ...(sube ? { sube } : {}) };
  let res: { status: number; json: unknown };
  try {
    res = await kafeFetch(env.cloudSecret, 'POST', new URL(`${env.cloudUrl}/api/${KASA_OTURUM_BULUT_YOLU}`), govde, BULUT_SURESI_MS);
  } catch {
    // Hata nesnesi yazılmaz: adres ya da yanıt parçası taşıyabilir
    throw new HttpError(502, ASISTAN_METINLERI.ag, 'asistan_ag');
  }
  const b = (res.json && typeof res.json === 'object' ? res.json : {}) as Partial<KasaAsistanOturumu> & { error?: unknown; code?: unknown };
  if (res.status === 404) throw new HttpError(409, ASISTAN_METINLERI.kurulmadi, 'asistan_kurulmadi');
  if (res.status === 429) throw new HttpError(429, typeof b.error === 'string' ? b.error.slice(0, 200) : ASISTAN_METINLERI.bulut, 'asistan_sinir');
  if (res.status !== 200 || !elevenLabsAdresiMi(b.signedUrl)) throw new HttpError(502, ASISTAN_METINLERI.bulut, 'asistan_bulut');
  // Dinamik değişkenler yalnız bilinen iki ad, kısa metin (bulutun yanıtı ajana olduğu gibi gitmez); sabitleri kasa koyar
  const d = b.dinamikDegiskenler && typeof b.dinamikDegiskenler === 'object' ? (b.dinamikDegiskenler as Record<string, unknown>) : {};
  const metin = (v: unknown, yedek: string) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 60) : yedek);
  // Bulutun adı bütün şubelerin ortak ayarıdır: mağazada kasanın kendi adı geçer (yazılan ya da şubeden gelen), kafede önce
  // bulutunki
  const kendiAdi = getSettings().businessName || 'işletmeniz';
  const isletme = profilKafedenFarkli(kasaProfili()) ? metin(kendiAdi, kendiAdi) : metin(d.isletme, kendiAdi);
  const out: KasaAsistanOturumu = {
    signedUrl: b.signedUrl,
    bitis: typeof b.bitis === 'string' && !Number.isNaN(Date.parse(b.bitis)) ? b.bitis : new Date(Date.now() + 15 * 60_000).toISOString(),
    dinamikDegiskenler: { isletme, kullanici_rolu: metin(d.kullanici_rolu, user.role), ...KASA_SABIT_DEGISKENLER },
  };
  return c.json(out);
});
