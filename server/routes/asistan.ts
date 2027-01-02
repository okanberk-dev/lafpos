import { createHmac } from 'node:crypto';
import { Hono } from 'hono';
import { z } from 'zod';
import { elevenLabsAdresiMi } from '@shared/asistan-istemci';
import { subeEtiketi } from '@shared/baglanti';
import { KASA_KAYNAGI, KASA_OTURUM_BULUT_YOLU, KASA_SESLI_KILIT_DK, KASA_SUBE_TURLERI, KAYNAK_DEGISKENI, type KasaAsistanOturumu, type KasaOturumIstegi, kasaTakvimi } from '@shared/kasa-asistan';
import { ROLE_LABELS } from '@shared/permissions';
import { profilKafedenFarkli } from '@shared/profil-ekranlari';
import { env } from '../env';
import { type AppEnv, requirePermission } from '../lib/auth';
import { body, HttpError } from '../lib/http';
import { kafeFetch, uzaktanKurulu } from '../lib/kafe-anahtari';
import { kasaProfili } from '../lib/profil';
import { getSettings } from '../lib/settings';

/**
 * Kasa içi asistan (KEL-4; docs/ASISTAN-SES.md "Kasa içi asistan"): tarayıcı ElevenLabs'e doğrudan bağlanır, ama imzalı
 * adresi kasa sunucusu AsilPOS Uzaktan'dan alır (ElevenLabs anahtarı kasada ve tarayıcıda yok). Buluta kafe anahtarıyla
 * imzalı istekte yalnız kişinin rolü ve opak kimliği (kullanıcı kimliğinin kafe anahtarıyla HMAC'i) ile kasanın şube
 * etiketi gider (bulut sınırı kişi ve şube başına sayar; ortak anahtarla imzalayan kasalar tek kovaya düşmesin): ad, PIN
 * ve adisyon gitmez. Ajanın istemindeki değişkenleri (şube türü, rol, takvim) kasa kendi listelerinden ve saatinden kurar; bulutun
 * yanıtından yalnız adres ve bitişi alınır. Asistanın araçları tarayıcıda çalışır ve kasanın
 * öteki uçlarını kişinin yetkisiyle çağırır (src/lib/kasa-asistan.ts); bu uç hiçbir şey yazmaz.
 *
 * Kapılar: ayar kapalıysa (Yönetim › Ayarlar, varsayılan kapalı) 409; sipariş alma yetkisi; Uzaktan tanımlı değilse 409;
 * sesli görüşmede otomatik kilit kapalı ya da çok uzunsa 409 (açık bırakılan kasada başkası konuşmasın).
 * Bulutun Türkçe nedeni (günlük sınır) olduğu gibi, öbür hatalar genel metinle döner (yanıt gövdesi yazılmaz).
 */
export const asistanRoutes = new Hono<AppEnv>();

/** Buluta istek süresi: imzalı adres ElevenLabs'ten alınır (bulutun kendi süresi 8 sn) */
const BULUT_SURESI_MS = 12_000;

export const ASISTAN_METINLERI = {
  kapali: 'Asistan kapalı: Yönetim › Ayarlar › Kasa ve gün’den açılır',
  uzaktanYok: 'Asistan için AsilPOS Uzaktan bağlantısı gerekir (Yönetim › Bağlantı bilgileri)',
  ag: 'Asistana ulaşılamadı; internet bağlantısını kontrol edip yeniden deneyin',
  kurulmadi: 'Asistan henüz kurulmadı: AsilPOS Uzaktan › Uzaktan yönetim › Erişim › Asistan kartından panelin sahibi kurar',
  kuruluyor: 'Kasa asistanı hazırlanıyor; bir dakika sonra yeniden deneyin',
  ses: 'Sesli asistan henüz açık değil: panelin sahibi AsilPOS Uzaktan › Uzaktan yönetim › Erişim › Asistan kartından günceller. Asistanı yazarak kullanabilirsiniz',
  kilit: 'Sesle konuşmak için otomatik kilit 1 ile 10 dakika arasında olmalı (Yönetim › Ayarlar ve yedek)',
  bulut: 'Asistan şu an başlatılamadı; biraz sonra yeniden deneyin',
} as const;

/** Kanalı söylemeyen istek yazılı görüşmedir */
const oturumSemasi = z.object({ kanal: z.enum(['yazili', 'sesli']).default('yazili') });

asistanRoutes.post('/oturum', async (c) => {
  const user = c.get('user');
  requirePermission(user, 'siparis.al');
  if (!getSettings().asistan) throw new HttpError(409, ASISTAN_METINLERI.kapali, 'asistan_kapali');
  const { kanal } = await body(c, oturumSemasi);
  const kilitDk = getSettings().autoLockMinutes;
  if (kanal === 'sesli' && !(kilitDk >= 1 && kilitDk <= KASA_SESLI_KILIT_DK)) throw new HttpError(409, ASISTAN_METINLERI.kilit, 'asistan_ses_kilit');
  if (!uzaktanKurulu()) throw new HttpError(409, ASISTAN_METINLERI.uzaktanYok, 'asistan_uzaktan');
  const sube = subeEtiketi(getSettings().branchId);
  const kisi = createHmac('sha256', env.cloudSecret || env.cloudSubeSecret).update(`asistan-kasa:${user.id}`).digest('base64url').slice(0, 22);
  const govde: KasaOturumIstegi = { rol: user.role, ...(sube ? { sube } : {}), kisi, kanal };
  let res: { status: number; json: unknown };
  try {
    res = await kafeFetch(env.cloudSecret, 'POST', new URL(`${env.cloudUrl}/api/${KASA_OTURUM_BULUT_YOLU}`), govde, BULUT_SURESI_MS);
  } catch {
    // Hata nesnesi yazılmaz: adres ya da yanıt parçası taşıyabilir
    throw new HttpError(502, ASISTAN_METINLERI.ag, 'asistan_ag');
  }
  const b = (res.json && typeof res.json === 'object' ? res.json : {}) as Partial<KasaAsistanOturumu> & { error?: unknown; code?: unknown; kural?: unknown };
  if (res.status === 404) throw new HttpError(409, ASISTAN_METINLERI.kurulmadi, 'asistan_kurulmadi');
  if (res.status === 409 && b.code === 'asistan_kuruluyor') throw new HttpError(409, ASISTAN_METINLERI.kuruluyor, 'asistan_kuruluyor');
  if (res.status === 409 && b.code === 'asistan_ses') throw new HttpError(409, ASISTAN_METINLERI.ses, 'asistan_ses');
  if (res.status === 429) {
    const neden = typeof b.error === 'string' ? b.error.slice(0, 200) : ASISTAN_METINLERI.bulut;
    // İngilizce ekran iletiyi koddan kurar: dakikalık, kişinin günlük ve şubenin günlük sınırı ayrı cümledir
    if (b.code === 'rate_limited') throw new HttpError(429, neden, 'rate_limited', { kural: 'dakika' });
    const kod = kanal === 'sesli' ? 'asistan_ses_sinir' : 'asistan_sinir';
    if (b.kural === 'kisi') throw new HttpError(429, neden, kod, { kural: 'kisi' });
    throw new HttpError(429, neden, kod);
  }
  if (res.status !== 200 || !elevenLabsAdresiMi(b.signedUrl)) throw new HttpError(502, ASISTAN_METINLERI.bulut, 'asistan_bulut');
  // Ses dakikayla ücretli: harcama sınırını denetlemeyen eski bulut sesli isteği de kabul eder, yanıtında `ses` yoktur
  if (kanal === 'sesli' && b.ses !== true) throw new HttpError(409, ASISTAN_METINLERI.ses, 'asistan_ses');
  const out: KasaAsistanOturumu = {
    signedUrl: b.signedUrl,
    bitis: typeof b.bitis === 'string' && !Number.isNaN(Date.parse(b.bitis)) ? b.bitis : new Date(Date.now() + 15 * 60_000).toISOString(),
    dinamikDegiskenler: { sube_turu: KASA_SUBE_TURLERI[profilKafedenFarkli(kasaProfili()) ? 'magaza' : 'kafe'], kullanici_rolu: ROLE_LABELS[user.role], takvim: kasaTakvimi(Date.now()), [KAYNAK_DEGISKENI]: KASA_KAYNAGI },
  };
  return c.json(out);
});
