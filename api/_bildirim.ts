/**
 * Patrona telefon bildirimi (AsilPOS Uzaktan, Web Push). api/uzaktan.ts yolu `uzaktan/bildirim` ile başlayan istekleri
 * buraya verir.
 *
 * - Abonelik: patron Uzaktan'da (telefonda, ana ekrana eklenmiş sitede) "Bildirimleri aç"a basar; tarayıcının
 *   aboneliği gerçek oturumla (üye ya da parolalı giriş) saklanır. Parolasız görünümde abonelik açılmaz.
 * - Gönderim: kasa olayı imzalı iter (`POST uzaktan/bildirim`, ASILPOS_CLOUD_SECRET): büyük iptal ya da ikram, kasa
 *   farkı, uzun internet kesintisi, Pavo gün sonu alınamadı, kapanış saati (gün hâlâ açık; `kapanis`), gün sonu
 *   lafmaliyet'e gitmedi (gövde kurulamadı ya da kalıcı ret; `lafmaliyet`). Güncelleme
 *   hatasını Merkez nabızdan kendisi görür. Bilinmeyen tür 400 alır; kasa onu yeniden denemez (eski sitede yeni tür
 *   kuyruğu tıkamaz).
 * - Kime gider: üyelik açıkken yalnız ortamdaki sahiplerin aboneliğine. Sahibi yazılı olmayan (0.93.0 öncesi) aboneliğe
 *   şubelerin bildirimi gitmez; cihaz bir kez, şube adı taşımayan bir haber alır. Sahip Uzaktan'ı açınca ekran cihazın
 *   aboneliğini kendiliğinden yeniden bildirir (src/lib/push.ts `pushEsitle`) ve bildirimler sürer.
 * - Dil: kasa ve Merkez Türkçe yazar, saklanan satır da Türkçedir. Gönderirken başlık ve metin her aboneye kendi hesabının
 *   dilinde (`uyeDili`; shared/sunucu-metni.ts `bildirimMetni`); dili seçili olmayana ve sahibi yazılı olmayan cihaza yazıldığı gibi.
 * - Anahtarlar: VAPID_PUBLIC_KEY ve VAPID_PRIVATE_KEY (Vercel). Yoksa bildirim kapalıdır, hiçbir şey kırılmaz.
 * - Redis: `${REDIS_ONEKI}bildirim:aboneler` (JSON, uç → abonelik), `${REDIS_ONEKI}bildirim:son` (son 30 bildirim)
 */
import webpush from 'web-push';
import { eskiEnvAdi } from '../shared/pos-env.js';
import { BAGSIZ_KODU } from '../shared/baglanti.js';
import type { Dil } from '../shared/dil/index.js';
import { ALAN_ADI, REDIS_ONEKI } from '../shared/eski-adlar.js';
import { bildirimMetni } from '../shared/sunucu-metni.js';
import type { Kafe } from './_kafe.js';

export interface Notice {
  kind: string;
  title: string;
  body: string;
  at: number;
  /** Dükkânın adı (birden çok dükkânda başlığa eklenir) */
  shop?: string | null;
  /**
   * Dükkânın kimliği (kasanın `x-laf-dukkan`'ı, Merkez kurulum kimliği): bildirime dokununca o şubenin paneli açılır
   * (`/patron?sube=`). Eski kasa göndermez: bağlantı `/patron`
   */
  dukkan?: string | null;
  /** Bildirimi yazan kasa mağazanın (masasız): İngilizcede "Bill" yerine "Sale". Kafenin kasası ve eski kasa göndermez */
  magaza?: true;
}

/** Bildirimin açacağı adres: şube biliniyorsa o şubenin paneli ("Tümü" bir dükkân değildir) */
export const bildirimAdresi = (dukkan: string | null | undefined) => (dukkan && /^[a-z0-9-]{1,40}$/.test(dukkan) && dukkan !== 'tumu' ? `/patron?sube=${dukkan}` : '/patron');

interface Sub {
  /** Aboneliği açan sahip (üye girişinde): sahiplikten çıkınca bildirimi kesilir. 0.93.0 öncesi abonelikte yok */
  kim?: string;
  /** Sahibi yazılı olmayan cihaza "Uzaktan'ı bir kez açın" haberinin gittiği an (bir kez gider) */
  soruldu?: number;
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

export interface BildirimDeps {
  redis: (...cmd: (string | number)[]) => Promise<unknown>;
  /** Gerçek oturum (abone olmak için) */
  admin: () => Promise<boolean>;
  /** Geçerli ama yönetici olmayan oturum (parolasız görünüm): 401 yerine 403, uzaktan oturum düşmez */
  viewer?: () => Promise<boolean>;
  /**
   * Kasanın imzası (gönderim için). Yanıt dönerse (şube anahtarı geçersiz, şube başlığı anlaşılmadı; api/_kafe.ts) o
   * yanıt aynen gider: kasa onu "bulut anahtarı tanımıyor" sanıp ortak anahtara düşmez. Kimlik dönerse şube anahtarı
   * yalnız kendi şubesine bağlı dükkân adına bildirir
   */
  signed: (body: string) => boolean | Response | Kafe;
  /** Dükkânın şube bağı ve Merkez'deki adı (api/uzaktan.ts); yalnız şube anahtarıyla gelen bildirimde okunur */
  bag?: (dukkan: string) => Promise<string | null>;
  dukkanAdi?: (dukkan: string) => Promise<string | null>;
  /** Oturumdaki üyenin e-postası (parolalı girişte null) ve ortamdaki sahipler: abonelik sahibiyle saklanır */
  kim?: () => Promise<string | null>;
  sahipler?: readonly string[];
  /**
   * Hesabın ekran dili: üye kaydının anahtarı (gönderimde son bildirimlerle aynı MGET'te okunur, ek komut yok) ve kayıttan
   * dil; seçilmediyse ya da kayıt okunamıyorsa null
   */
  uyeDili?: { anahtar: (eposta: string) => string; oku: (kayit: unknown) => Dil | null };
  /** Oturumdaki üyenin dili (son bildirimlerin listesi) */
  dil?: () => Promise<Dil | null>;
}

const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
/** `kural`: kodun çeşidi; arayüz iletiyi kendi dilinde ondan kurar (`hata.<kod>.<kural>`) */
const fail = (status: number, error: string, code: string, kural?: string) => json({ error, code, ...(kural ? { kural } : {}) }, status);
/** Ortam değişkeni: `ASILPOS_X` verilince Vercel'de eski adla duran değer de okunur (shared/pos-env.ts) */
const env = (k: string) => (process.env[k] ?? '').trim() || (process.env[eskiEnvAdi(k) ?? ''] ?? '').trim();

const SUBS_KEY = `${REDIS_ONEKI}bildirim:aboneler`;
const LAST_KEY = `${REDIS_ONEKI}bildirim:son`;
const MAX_SUBS = 20;

export const pushConfigured = () => !!env('VAPID_PUBLIC_KEY') && !!env('VAPID_PRIVATE_KEY');

/** Telefon kapalıyken bildirimin push servisinde bekleyeceği en uzun süre (sn) */
const PUSH_TTL_S = 6 * 3600;
/** Anlık bildirim saatler sonra gelmesin: kapanış hatırlatması bir saat (sonrası bayat; gün çoktan kapanmış olabilir) */
const KIND_TTL_S: Record<string, number> = { kapanis: 3600 };

/** Sahibi yazılı olmayan aboneliğe giden haber: şube, tutar ve olay taşımaz */
const SAHIP_SORUSU = JSON.stringify({ title: 'AsilPOS bildirimleri', body: 'Bu cihazda bildirimler durdu; sürmesi için AsilPOS Uzaktan’ı bir kez açın', tag: 'abonelik', url: '/patron' });
const SAHIP_SORUSU_TTL_S = 7 * 86_400;
/** Haberden bu kadar sonra da sahibi çıkmayan abonelik silinir */
const SAHIPSIZ_OMRU_MS = 14 * 86_400_000;

type Sender = (sub: Sub, payload: string, ttl: number) => Promise<{ statusCode: number }>;
let sender: Sender = (sub, payload, ttl) => {
  webpush.setVapidDetails(`https://${ALAN_ADI}`, env('VAPID_PUBLIC_KEY'), env('VAPID_PRIVATE_KEY'));
  return webpush.sendNotification(sub, payload, { TTL: ttl, urgency: 'high' });
};
/** Testler: gönderimi yakalar */
export function setPushSender(fn: Sender) {
  sender = fn;
}

async function subs(deps: BildirimDeps): Promise<Record<string, Sub>> {
  const raw = (await deps.redis('GET', SUBS_KEY)) as string | null;
  try {
    return raw ? (JSON.parse(raw) as Record<string, Sub>) : {};
  } catch {
    return {};
  }
}

const validSub = (v: unknown): v is Sub => {
  const s = v as Sub;
  return !!s && typeof s.endpoint === 'string' && /^https:\/\//.test(s.endpoint) && s.endpoint.length < 1000 && typeof s.keys?.p256dh === 'string' && typeof s.keys?.auth === 'string';
};

/** Bildirim okuyanın dilinde; dili yoksa ve Türkçede aynen */
const okunan = (n: Notice, dil: Dil | null | undefined): Notice => (!dil || dil === 'tr' ? n : { ...n, title: bildirimMetni(dil, n.title, n.magaza === true), body: bildirimMetni(dil, n.body, n.magaza === true) });

/**
 * Sahiplerin abonelerine gönderir; geçersizleşen abonelik (404, 410) ve sahiplikten çıkanınki silinir. Değişiklik
 * gönderimden sonra listenin o anki hâline işlenir: arada açılan abonelik düşmez. Gönderilen sayısı
 */
export async function broadcast(deps: BildirimDeps, n: Notice): Promise<number> {
  const kimler = pushConfigured() && deps.uyeDili ? (deps.sahipler ?? []) : [];
  const [last, ...kayitlar] = (kimler.length ? (((await deps.redis('MGET', LAST_KEY, ...kimler.map(deps.uyeDili!.anahtar))) as unknown[] | null) ?? []) : [await deps.redis('GET', LAST_KEY)]) as (string | null | undefined)[];
  const diller = new Map(kimler.map((kim, i) => [kim, deps.uyeDili!.oku(kayitlar[i])]));
  let list: Notice[] = [];
  try {
    list = last ? (JSON.parse(last) as Notice[]) : [];
  } catch {
    list = [];
  }
  await deps.redis('SET', LAST_KEY, JSON.stringify([n, ...list].slice(0, 30)), 'EX', 30 * 86400);
  if (!pushConfigured()) return 0;
  const all = await subs(deps);
  const payload = (dil: Dil | null | undefined) => {
    const m = okunan(n, dil);
    return JSON.stringify({ title: n.shop ? `${m.title} · ${n.shop}` : m.title, body: m.body, tag: n.kind, url: bildirimAdresi(n.dukkan) });
  };
  const now = Date.now();
  let sent = 0;
  /** Silinecek (null) ya da haber verildiği yazılacak (an) abonelikler */
  const degisen = new Map<string, number | null>();
  const gonder = async (sub: Sub, metin: string, ttl: number) => {
    try {
      await sender(sub, metin, ttl);
      return true;
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) degisen.set(sub.endpoint, null);
      return false;
    }
  };
  for (const [endpoint, sub] of Object.entries(all)) {
    // Bildirimler bütün şubelerindir ve üyelik açıkken yalnız sahibe gider: sahiplikten çıkanınki düşer
    if (deps.sahipler?.length && !(sub.kim && deps.sahipler.includes(sub.kim))) {
      if (sub.kim || (sub.soruldu && now - sub.soruldu > SAHIPSIZ_OMRU_MS)) degisen.set(endpoint, null);
      else if (!sub.soruldu) {
        degisen.set(endpoint, now);
        await gonder(sub, SAHIP_SORUSU, SAHIP_SORUSU_TTL_S);
      }
      continue;
    }
    if (await gonder(sub, payload(sub.kim ? diller.get(sub.kim) : null), KIND_TTL_S[n.kind] ?? PUSH_TTL_S)) sent++;
  }
  if (degisen.size) {
    const guncel = await subs(deps);
    for (const [endpoint, an] of degisen) {
      const sub = guncel[endpoint];
      // Cihaz bu arada yeniden bildirildiyse (sahibi değişti) kaydı olduğu gibi kalır
      if (!sub || sub.kim !== all[endpoint]!.kim) continue;
      if (an == null) delete guncel[endpoint];
      else guncel[endpoint] = { ...sub, soruldu: an };
    }
    await deps.redis('SET', SUBS_KEY, JSON.stringify(guncel));
  }
  return sent;
}

const KINDS = new Set(['iptal', 'ikram', 'kasa-farki', 'internet', 'ag', 'guncelleme', 'pavo', 'kapanis', 'lafmaliyet', 'deneme']);

export async function bildirim(req: Request, path: string, deps: BildirimDeps): Promise<Response> {
  // Sayfanın sorusu: bildirim kurulu mu, açık anahtar (gizli değil)
  if (path === 'uzaktan/bildirim/anahtar' && req.method === 'GET') return json({ ready: pushConfigured(), publicKey: env('VAPID_PUBLIC_KEY') || null });

  // Kasanın olayı: imzalı
  if (path === 'uzaktan/bildirim' && req.method === 'POST') {
    const body = await req.text();
    if (body.length > 4000) return fail(413, 'Bildirim çok uzun', 'too_large');
    const imza = deps.signed(body);
    if (imza instanceof Response) return imza;
    if (!imza) return fail(401, 'İmza geçersiz', 'bad_signature');
    let n: Partial<Notice>;
    try {
      n = JSON.parse(body) as Partial<Notice>;
    } catch {
      return fail(400, 'Bildirim okunamadı', 'bad_body');
    }
    if (!KINDS.has(String(n.kind)) || typeof n.title !== 'string' || typeof n.body !== 'string') return fail(400, 'Bildirim biçimi geçersiz', 'bad_body');
    const dukkan = typeof n.dukkan === 'string' && /^[a-z0-9-]{1,40}$/.test(n.dukkan) ? n.dukkan : null;
    let shop = typeof n.shop === 'string' ? n.shop.slice(0, 60) : null;
    // Şube anahtarıyla gelen kasa yalnız kendi şubesi adına bildirir: dükkân o şubeye bağlı olmalı,
    // ad gövdeden değil Merkez kaydından (yoksa şubenin etiketi). Bağsızsa iki anahtarlı kasa ortak anahtarla yineler
    if (typeof imza === 'object' && imza.kendi) {
      if (!dukkan || (await deps.bag?.(dukkan)) !== imza.sube) return fail(403, 'Şube anahtarı yalnız kendi şubesine bağlı kasa adına bildirir', BAGSIZ_KODU);
      shop = ((await deps.dukkanAdi?.(dukkan)) || imza.sube || '').slice(0, 60) || null;
    }
    const notice: Notice = { kind: String(n.kind), title: n.title.slice(0, 80), body: n.body.slice(0, 240), at: typeof n.at === 'number' ? n.at : Date.now(), shop, ...(dukkan ? { dukkan } : {}), ...(n.magaza === true ? { magaza: true as const } : {}) };
    return json({ ok: true, sent: await broadcast(deps, notice) });
  }

  // Aboneliği bırakmak: sahip hepsini, öteki üye yalnız kendi cihazınınkini (sahibi yazılı değilse ya da kendisiyse).
  // Başkasının aboneliği sessizce kalır
  if (path === 'uzaktan/bildirim/birak' && req.method === 'POST') {
    const sahip = await deps.admin();
    const kim = (await deps.kim?.()) ?? null;
    if (sahip || kim) {
      const endpoint = String(((await req.json().catch(() => ({}))) as { endpoint?: unknown }).endpoint ?? '');
      const all = await subs(deps);
      const sub = Object.hasOwn(all, endpoint) ? all[endpoint] : undefined;
      if (sub && (sahip || !sub.kim || sub.kim === kim)) {
        delete all[endpoint];
        await deps.redis('SET', SUBS_KEY, JSON.stringify(all));
      }
      return json({ ok: true });
    }
  }

  // Abonelik: gerçek oturumla
  if (!(await deps.admin())) {
    if (await deps.viewer?.()) return fail(403, 'Bildirimleri yalnız panelin sahibi açar (sahibin üye girişi)', 'remote_admin', 'sahip');
    return fail(401, 'Bildirimler için üye girişi gerekir', 'unauthorized');
  }
  if (path === 'uzaktan/bildirim/abone' && req.method === 'POST') {
    if (!pushConfigured()) return fail(503, 'Bildirim anahtarı tanımlı değil (VAPID_PUBLIC_KEY)', 'not_configured', 'bildirim');
    const sub = ((await req.json().catch(() => ({}))) as { abonelik?: unknown }).abonelik;
    if (!validSub(sub)) return fail(400, 'Abonelik anlaşılamadı', 'bad_body');
    const all = await subs(deps);
    const kim = (await deps.kim?.()) ?? null;
    all[sub.endpoint] = { endpoint: sub.endpoint, keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth }, ...(kim ? { kim } : {}) };
    // En eski abonelikler düşer (her telefon ve tarayıcı bir abonelik)
    const trimmed = Object.fromEntries(Object.entries(all).slice(-MAX_SUBS));
    await deps.redis('SET', SUBS_KEY, JSON.stringify(trimmed));
    return json({ ok: true, count: Object.keys(trimmed).length });
  }
  if (path === 'uzaktan/bildirim/son' && req.method === 'GET') {
    const raw = (await deps.redis('GET', LAST_KEY)) as string | null;
    const dil = await deps.dil?.();
    return json(raw ? (JSON.parse(raw) as Notice[]).map((n) => okunan(n, dil)) : []);
  }
  if (path === 'uzaktan/bildirim/dene' && req.method === 'POST') {
    const sent = await broadcast(deps, { kind: 'deneme', title: 'AsilPOS bildirimi', body: 'Bildirimler bu telefonda açık', at: Date.now() });
    return json({ ok: true, sent });
  }
  return fail(404, 'Bildirimde böyle bir uç yok', 'not_found');
}
