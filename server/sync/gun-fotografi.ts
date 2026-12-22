import { createHash } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { FOTO_MAX_BAYT, FOTO_METIN, type FotoDurumu, type FotoKod, type FotoSonucu } from '@shared/gun-fotografi';
import { db, schema } from '../db/client';
import { env } from '../env';
import { HttpError } from '../lib/http';
import { isNetworkError } from '../lib/internet';
import { kasadaAcik } from '../lib/profil-kapisi';
import { signedFetch } from '../lib/signature';
import { kasaSubesi } from '../lib/sube';
import { flushOutbox, httpErrorText, lafmaliyetConfigured, realDay } from './lafmaliyet';

/**
 * Gün sonundan sonra yazarkasa fişinin fotoğrafı (GF1, 1 Aralık 2026; sahibin isteği 30 Kasım 23:00). Gün kapanınca
 * kasa bilgisayarında isteğe bağlı bir kart çıkar (`src/pages/cash/DayClosePhoto.tsx`): kasiyer Marina'da Pavo'nun gün
 * sonu fişinin, Tuzla'da Beko'nun Z raporunun fotoğrafını seçer. Tarayıcı fotoğrafı küçültür ve kasanın kendi ucuna
 * yollar (`POST /api/sync/lafmaliyet/gun/:dayId/fotograf`); bu modül onu gün sonuyla (`POST /api/pos/gun`) aynı imza ve
 * anahtarla Asil yönetim paneline iletir (`POST /api/panel/pos/gun-fotografi`). İmza anahtarı tarayıcıya çıkmaz.
 * Sözleşme panelin docs/ASILPOS.md › "Kasanın gün sonu fotoğrafı"; kasada docs/03-ENTEGRASYON.md §4.12.
 *
 * - **Gün sonunu engellemez:** gün kapandıktan sonra, ayrı uçla; gün sonunun gövdesi ve gönderimi değişmez.
 * - **Tekrar güvenli:** `requestId` kasada fotoğrafın baytlarından, şubeden ve günden türetilir (`fotoIstekKimligi`):
 *   aynı fotoğrafın yeniden denemesi (yanıt gelmedi, panel meşgul, sayfa yenilendi) hep aynı kimlikle gider, panel ikinci
 *   kaydı açmaz (`yeni: false`). Başka fotoğraf başka kimlik alır. Kuyruk yok: gönderilemeyen fotoğraf telefondan eklenir.
 * - **Eski panel:** uç yoksa (404) kart düğmesiz bir not gösterir ("panel henüz güncel değil"); hata sayılmaz.
 * - **İstek bütçesi:** durum (`GET`) kart açılınca bir kez, gün sonu panele ulaşana dek en sık dakikada bir; sonuç
 *   sunucuda gün başına 60 sn saklanır. Gönderim yalnız kasiyerin düğmesiyle.
 */

export const GUN_FOTO_YOLU = '/api/panel/pos/gun-fotografi';
/** Kasanın ucunun gövde sınırı: 2 MB'lık görselin base64'ü (~2,67 MB) ve alanlar; panelin gövde sınırıyla aynı (3 MB) */
export const FOTO_GOVDE_MAX = 3 * 1024 * 1024;
const BASE64_MAX = Math.ceil(FOTO_MAX_BAYT / 3) * 4;
/** Gönderenin adı en çok (panelde `POS_FOTO_SENDER_MAX`) */
const GONDEREN_MAX = 80;
/** Durum sorusunun saklanma süresi (sözleşme: kasa ekran açıkken en sık dakikada bir sorar) */
export const DURUM_SAKLA_MS = 60_000;

/** Testler beklemeyi kısaltır: panel `mesgul` dediğinde `Retry-After` kadar beklenir (en çok 10 sn), en çok iki kez */
export const fotoZamanlama = {
  bekle: (ms: number) => new Promise<void>((r) => setTimeout(r, ms)),
  mesgulDeneme: 2,
  gonderSuresiMs: 60_000,
  /** Durum sorusunun (GET) zaman aşımı: signedFetch'in varsayılanı */
  durumSuresiMs: 8000,
};

// ─── Kimlik ve görsel ─────────────────────────────────────────────────────

/** Görselin türü içerikten (sihirli baytlar): panel yalnız JPEG, PNG ve WebP kabul eder */
export function fotoTuru(b: Uint8Array): 'image/jpeg' | 'image/png' | 'image/webp' | null {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) return 'image/png';
  if (b.length >= 12 && String.fromCharCode(...b.subarray(0, 4)) === 'RIFF' && String.fromCharCode(...b.subarray(8, 12)) === 'WEBP') return 'image/webp';
  return null;
}

/**
 * Gönderimin kimliği (`requestId`, panelde 8-64 karakter `A-Za-z0-9_-`): şube, iş günü ve görselin baytlarından. Aynı
 * fotoğrafın her yeniden denemesi aynı kimliği taşır; başka fotoğraf başka kimlik
 */
export function fotoIstekKimligi(sube: string, date: string, bytes: Uint8Array): string {
  const h = createHash('sha256').update(`asilpos-gun-fotografi\n${sube}\n${date}\n`, 'utf8').update(bytes).digest('hex');
  return `k${h.slice(0, 31)}`;
}

/** Kasiyerin adı panelin kuralıyla: kontrol karakterleri boşluk, en çok 80 karakter; boşsa null */
export function gonderenAdi(name: string | null | undefined): string | null {
  const clean = (name ?? '')
    .replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return clean ? [...clean].slice(0, GONDEREN_MAX).join('') : null;
}

// ─── Panelin yanıtları ─────────────────────────────────────────────────────

const hataKodu = (json: unknown): string | null => {
  const e = (json as { error?: unknown } | null)?.error;
  return typeof e === 'string' ? e : null;
};
const panelMesaji = (json: unknown): string | null => {
  const m = (json as { message?: unknown } | null)?.message;
  return typeof m === 'string' && m.trim() ? m.trim().slice(0, 300) : null;
};
const hata = (kod: FotoKod, mesaj: string, yeniden: boolean): FotoSonucu => ({ ok: false, kod, mesaj, yeniden });

function yanlisSubeMetni(json: unknown): string {
  const b = (json ?? {}) as { sube?: unknown; expected?: unknown };
  return `Asil yönetim paneli bu kasayı "${String(b.expected ?? '?')}" şubesinin sayıyor, kasa "${String(b.sube ?? kasaSubesi() ?? '?')}" şubesine ayarlı: Yönetim › Ayarlar ve yedek › Şube kimliği ya da Asil yönetim panelindeki şube anahtarı düzeltilmeli`;
}

/**
 * Panelin `POST /api/panel/pos/gun-fotografi` yanıtı → kasanın sonucu (sözleşmenin "Hata kodları" tablosu). 200 yalnız
 * gövdede `ok: true` ve gönderilen gün varsa başarıdır (pos/gun'daki kural); değilse (araya giren bir sayfa) geçici
 */
export function fotoYaniti(status: number, json: unknown, date: string): FotoSonucu {
  const code = hataKodu(json);
  if (status === 200) {
    const b = (json ?? {}) as { ok?: unknown; date?: unknown; var?: unknown; durum?: unknown; yeni?: unknown };
    if (b.ok !== true || b.date !== date) return hata('gecici', FOTO_METIN.gecici, true);
    // Aynı fotoğraf (aynı istek kimliği) yönetici rapordan kaldırdıktan sonra yeniden geldi: panel yeniden bağlamaz,
    // yeni kayıt açmaz (sözleşme: 200, yeni:false, durum "kaldirildi"); kasiyere "gönderildi" denmez
    if (b.durum === 'kaldirildi') return hata('kaldirildi', FOTO_METIN.kaldirildi, false);
    return {
      ok: true,
      var: typeof b.var === 'number' && Number.isInteger(b.var) && b.var >= 0 ? b.var : null,
      durum: b.durum === 'bagli' || b.durum === 'bekliyor' ? b.durum : null,
      yeni: b.yeni !== false,
    };
  }
  if (status === 404 || status === 405) return hata('eski_panel', FOTO_METIN.eskiPanel, false);
  if (status === 400 || status === 413) return hata('buyuk', FOTO_METIN.buyuk, false);
  if (status === 401) return hata('anahtar', httpErrorText(401, json), false);
  if (status === 403) return hata('sube', code === 'wrong_branch' ? yanlisSubeMetni(json) : httpErrorText(403, json), false);
  if (status === 409) {
    if (code === 'mesgul') return hata('mesgul', FOTO_METIN.mesgul, true);
    if (code === 'gun_yok') return hata('gun_yok', FOTO_METIN.gunYok, true);
    if (code === 'gun_disi') return hata('gun_disi', FOTO_METIN.gunDisi, false);
    if (code === 'rapor_elle') return hata('rapor_elle', FOTO_METIN.raporElle, false);
    return hata('reddedildi', panelMesaji(json) ?? FOTO_METIN.reddedildi, false);
  }
  if (status === 429) {
    if (code === 'bolum_dolu') return hata('sinir', FOTO_METIN.bolumDolu, false);
    if (code === 'gunluk_sinir') return hata('sinir', FOTO_METIN.gunlukSinir, false);
    return hata('hiz', FOTO_METIN.hiz, true);
  }
  if (status === 503 && (code === 'not_configured' || code === 'no_storage')) return hata('depo', FOTO_METIN.depo, false);
  if (status >= 500) return hata('gecici', FOTO_METIN.gecici, true);
  return hata('reddedildi', `${FOTO_METIN.reddedildi} (${httpErrorText(status, json)})`, false);
}

/** İstek yanıtsız kaldı: zaman aşımında panel kaydetmiş olabilir (aynı kimlikle yeniden denenir), internet yoksa telefondan */
export function fotoAgHatasi(e: unknown): FotoSonucu {
  if (e instanceof Error && (e.name === 'TimeoutError' || e.name === 'AbortError')) return hata('gecici', FOTO_METIN.zamanAsimi, true);
  if (isNetworkError(e)) return hata('internet_yok', FOTO_METIN.internetYok, true);
  return hata('gecici', e instanceof Error && e.message ? e.message : FOTO_METIN.gecici, true);
}

/** `Retry-After` saniyesi (en çok 10; yoksa 5) */
function bekleme(headers: Headers | undefined): number {
  const s = Number(headers?.get('retry-after'));
  return Number.isFinite(s) && s > 0 ? Math.min(s, 10) : 5;
}

// ─── Durum ────────────────────────────────────────────────────────────────

const durumGovdesi = z.object({
  date: z.string(),
  durum: z.enum(['acik', 'gun_yok', 'gun_disi', 'rapor_elle']),
  istenir: z.boolean().catch(false),
  var: z.number().int().min(0).catch(0),
  etiket: z.string().max(120).nullable().catch(null),
  beko: z.boolean().nullable().catch(null),
  sinir: z.object({ kalan: z.number().int().min(0) }).nullable().optional().catch(null),
});

/** Panelin `GET /api/panel/pos/gun-fotografi?date=` yanıtı → kartın durumu */
export function durumYaniti(status: number, json: unknown, date: string, gonderildi: boolean): FotoDurumu {
  const bos: FotoDurumu = { durum: 'hata', istenir: false, var: 0, etiket: null, beko: null, kalan: null, gonderildi, mesaj: null };
  const code = hataKodu(json);
  if (status === 404 || status === 405) return { ...bos, durum: 'eski_panel', mesaj: FOTO_METIN.eskiPanel };
  if (status === 503 && (code === 'not_configured' || code === 'no_storage')) return { ...bos, durum: 'kapali' };
  if (status === 200) {
    const p = durumGovdesi.safeParse(json);
    if (!p.success || p.data.date !== date) return { ...bos, mesaj: FOTO_METIN.gecici };
    const d = p.data;
    const mesaj = d.durum === 'gun_yok' ? (gonderildi ? FOTO_METIN.gunSayilmiyor : FOTO_METIN.gunGidiyor) : d.durum === 'gun_disi' ? FOTO_METIN.gunDisi : d.durum === 'rapor_elle' ? FOTO_METIN.raporElle : null;
    return { durum: d.durum, istenir: d.istenir, var: d.var, etiket: d.etiket, beko: d.beko, kalan: d.sinir?.kalan ?? null, gonderildi, mesaj };
  }
  if (status === 401) return { ...bos, mesaj: httpErrorText(401, json) };
  if (status === 403 && code === 'wrong_branch') return { ...bos, mesaj: yanlisSubeMetni(json) };
  return { ...bos, mesaj: status >= 500 ? FOTO_METIN.gecici : httpErrorText(status, json) };
}

// ─── Uçların işi ──────────────────────────────────────────────────────────

/** Fotoğrafı eklenebilecek gün: kapanmış, gerçek (eğitim günü değil); yoksa 404 / 409 */
function kapaliGun(dayId: string) {
  const day = db.select().from(schema.businessDays).where(eq(schema.businessDays.id, dayId)).get();
  if (!day) throw new HttpError(404, 'Gün bulunamadı', 'not_found');
  if (!day.closedAt) throw new HttpError(409, 'Fotoğraf gün sonu alındıktan sonra eklenir', 'day_open');
  return day;
}

/** Kart görünmeli mi: bağlantı, şube ve gerçek gün */
function baglantiVar(day: { trainingDay: boolean | null }): string | null {
  // Yazarkasası olmayan şubede (profilin kapısı kapalı; M-K2) fotoğrafı istenecek fiş yok: panele sorulmaz, gönderilmez
  if (!lafmaliyetConfigured() || !realDay(day) || !kasadaAcik('yazarkasa')) return null;
  return kasaSubesi();
}

const durumlar = new Map<string, { at: number; value: FotoDurumu }>();

/** Testler için: saklanan durumlar silinir */
export function fotoDurumlariniUnut() {
  durumlar.clear();
}

/**
 * Günün fotoğraf durumu (kart açılınca; gün sonu panele ulaşana dek kart dakikada bir sorar). Sonuç gün başına 60 sn
 * saklanır: aynı ekranı açan ikinci kişi ya da yeniden çizim panele yeni istek göndermez
 */
export async function fotoDurumu(dayId: string, now = Date.now()): Promise<FotoDurumu> {
  const day = kapaliGun(dayId);
  const gonderildi = day.exportedAt != null;
  const sube = baglantiVar(day);
  if (!sube) return { durum: 'kapali', istenir: false, var: 0, etiket: null, beko: null, kalan: null, gonderildi, mesaj: null };
  const held = durumlar.get(dayId);
  // Gün sonu bu arada panele ulaştıysa saklanan "gün yok" beklenmez
  if (held && now - held.at < DURUM_SAKLA_MS && held.value.gonderildi === gonderildi) return held.value;
  const url = new URL(GUN_FOTO_YOLU, env.lafmaliyetUrl);
  url.searchParams.set('date', day.date);
  url.searchParams.set('sube', sube);
  let value: FotoDurumu;
  try {
    const res = await signedFetch(env.lafmaliyetToken, 'GET', url, undefined, fotoZamanlama.durumSuresiMs);
    value = durumYaniti(res.status, res.json, day.date, gonderildi);
  } catch (e) {
    // Durum sorusunun yan etkisi yok: zaman aşımı da "internet yok" sayılır (dış hat kopukken DNS ya da bağlantı 8 sn'de
    // düşmeyebilir). Gönderimde zaman aşımı "yeniden deneyin" kalır: panel kaydetmiş olabilir
    const r = fotoAgHatasi(e);
    const zamanAsimi = e instanceof Error && (e.name === 'TimeoutError' || e.name === 'AbortError');
    const yok = zamanAsimi || (!r.ok && r.kod === 'internet_yok');
    value = { durum: yok ? 'internet_yok' : 'hata', istenir: false, var: 0, etiket: null, beko: null, kalan: null, gonderildi, mesaj: yok ? FOTO_METIN.internetYok : r.ok ? null : r.mesaj };
  }
  durumlar.set(dayId, { at: now, value });
  return value;
}

/**
 * Fotoğrafı panele iletir. `gorsel`: tarayıcının küçülttüğü görselin base64'ü (öneksiz). Panel meşgulse `Retry-After`
 * kadar beklenip aynı kimlikle en çok iki kez yeniden denenir; gün sonu panele henüz ulaşmadıysa giden kutusu dürtülür
 * (bekleyen günü göndermek için; Pavo'yu bekleyen ilk gövde beklemeye devam eder) ve kasiyere "birkaç dakika sonra"
 * denir. Görsel sunucu günlüğüne yazılmaz.
 */
export async function fotoGonder(dayId: string, input: { gorsel: string }, user: { name: string | null }): Promise<FotoSonucu> {
  const day = kapaliGun(dayId);
  const sube = baglantiVar(day);
  if (!sube) throw new HttpError(409, 'Bu gün Asil yönetim paneline gitmiyor; fotoğrafı telefondan Asil yönetim panelinden ekleyin', 'not_configured');
  const gorsel = input.gorsel.replace(/\s+/g, '');
  if (!gorsel || gorsel.length > BASE64_MAX || !/^[A-Za-z0-9+/]+={0,2}$/.test(gorsel)) throw new HttpError(422, FOTO_METIN.buyuk, 'foto_gecersiz');
  const bytes = new Uint8Array(Buffer.from(gorsel, 'base64'));
  if (!bytes.length || bytes.length > FOTO_MAX_BAYT || !fotoTuru(bytes)) throw new HttpError(422, FOTO_METIN.buyuk, 'foto_gecersiz');
  const requestId = fotoIstekKimligi(sube, day.date, bytes);
  const body = { version: 1, date: day.date, tur: 'kasa-okc', requestId, gonderen: gonderenAdi(user.name), sube, gorsel };
  const url = new URL(GUN_FOTO_YOLU, env.lafmaliyetUrl);
  let sonuc: FotoSonucu;
  for (let deneme = 0; ; deneme++) {
    let res: { status: number; json: unknown; headers?: Headers };
    try {
      res = await signedFetch(env.lafmaliyetToken, 'POST', url, body, fotoZamanlama.gonderSuresiMs);
    } catch (e) {
      sonuc = fotoAgHatasi(e);
      break;
    }
    sonuc = fotoYaniti(res.status, res.json, day.date);
    if (!sonuc.ok && sonuc.kod === 'mesgul' && deneme < fotoZamanlama.mesgulDeneme) {
      await fotoZamanlama.bekle(bekleme(res.headers) * 1000);
      continue;
    }
    break;
  }
  if (!sonuc.ok && sonuc.kod === 'gun_yok') {
    // Gün sonu panele ulaşmış ama panel günü AsilPOS günü saymıyor (geçiş gününden önce): yeniden denemek boşuna.
    // Ulaşmadıysa bekleyen gün varsa giden kutusu şimdi denensin (vakti gelmemiş kayda, ör. Pavo'yu bekleyene dokunmaz)
    if (day.exportedAt != null) sonuc = { ok: false, kod: 'gun_yok', mesaj: FOTO_METIN.gunSayilmiyor, yeniden: false };
    else void flushOutbox();
  }
  durumlar.delete(dayId);
  console.info(`[gün fotoğrafı] gün=${day.date} sonuc=${sonuc.ok ? (sonuc.yeni ? 'ok' : 'ayni') : sonuc.kod} kb=${Math.round(bytes.length / 1024)}`);
  return sonuc;
}
