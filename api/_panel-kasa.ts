/**
 * Panelin Yönetim konsolundan kasa güncellemesi (O1; sözleşme lafmaliyet-ekler/o1-kasa-sozlesmesi.md, docs/07-UZAKTAN-ERISIM.md
 * §4 "Panelin kasa ucu"): Asil yönetim paneli `POST /api/uzaktan/panel/kasa` ile Merkez'in bugünkü işlerini yapar.
 * Sahibin Merkez oturumu yolu (api/_merkez.ts `gate`) aynen kalır; bu uç yalnız ekleme ve Redis'te var olan işlevlerin
 * üstünde incedir.
 *
 * Gövde `{ islem, kurulum?, build? }`:
 * - `liste`: Merkez'in kurulum satırları (`installView`: şube kodu `kod`, ad, sürüm, derleme, gün, mod, lisans, hedef,
 *   sabit, son görülme; anahtar yok), kanalın son sürümü `enYeni` ve GERİ1 listesi `surumler` (en çok 10).
 * - `simdi-guncelle` `{ kurulum }`: Merkez'in "Şimdi güncelle"si (`requestUpdateNow`); sonuç `istendi`, `guncel`, `kip`, `sabit`.
 * - `sabitle` `{ kurulum, build }`: kasaya "Bu sürümde kalsın" (`surum.sabit` komutu, Uzaktan'ın sürüm kartıyla aynı yol ve
 *   aynı denetimler: kasa bağlı, sürüm kanalın listesinde, göç ve menü kipi uyumu; kasa yeniden denetler). Komut sahip
 *   yetkisiyle "Asil yönetim paneli" adına; Uzaktan'ın Geçmiş'inde bu adla görünür.
 * - `sabit-kaldir` `{ kurulum }`: Merkez'in "Sabitlemeyi kaldır"ı (`sabitKaldir`).
 * İşlemler yalnız lisansı aktif kurulumda. Anahtar `ASILPOS_UZAKTAN_PANEL_SECRET` (`_ONCEKI` de), imza menü işaretiyle aynı
 * (`x-laf-timestamp`, `x-laf-signature: v1=`; yöntem, yol, sorgu ve gövdenin özeti imzada, ±5 dakika). Sıra: yöntem (405),
 * anahtar (503), gövde boyu (413), imza (kasanın anahtarıyla imzalıysa 403, hiçbiri tutmazsa 401), gövde (400).
 */
import { createHash } from 'node:crypto';
import { etkinSabit, kurulumOku, type MerkezDeps, panelKurulumlari, requestUpdateNowFor, sabitKaldir } from './_merkez.js';
import { panelGecmisi } from './_kontrol.js';
import { REDIS_ONEKI } from '../shared/eski-adlar.js';
import { licenseState } from '../shared/lisans.js';
import { surumAdi } from '../shared/surum-donusu.js';
import { kafeAnahtarDegerleri } from './_kafe.js';
import { panelAnahtarlari, PANEL_ANAHTARI_ENV } from './_menu-isareti.js';
import type { SurumListesi } from '../shared/surum-donusu.js';

/** `{"islem":"sabitle","kurulum":"…","build":…}` 100 bayt kadar */
export const PANEL_KASA_MAX_BODY = 2048;
export const PANEL_KASA_ISLEMLERI = ['liste', 'simdi-guncelle', 'sabitle', 'sabit-kaldir'] as const;
export type PanelKasaIslemi = (typeof PANEL_KASA_ISLEMLERI)[number];
/** Uzaktan'ın Geçmiş'inde ve kasada işlemi yapanın adı */
export const PANEL_KIM = 'Asil yönetim paneli';
const MIN_KEY = 32;
/** İşlem isteğinin imzası tek kullanımlık (imzanın ±5 dakikalık penceresinden uzun): yakalanan istek yeniden oynatılmaz */
const IMZA_OMRU_S = 600;
const imzaKey = (imza: string) => `${REDIS_ONEKI}panel-kasa:imza:${createHash('sha256').update(imza).digest('hex').slice(0, 32)}`;

export interface PanelKasaDeps {
  redis: MerkezDeps['redis'];
  /** İmza doğrulayıcı (api/uzaktan.ts `verifyPush`) */
  dogrula: (key: string, req: { method: string; headers: Headers }, url: URL, body: string) => boolean;
  fetchRelease: MerkezDeps['fetchRelease'];
  surumListesi?: () => Promise<SurumListesi | null>;
  /**
   * Kasaya `surum.sabit` komutu (api/uzaktan.ts: api/_kontrol.ts `kontrol/komut`, sahip yetkisiyle `PANEL_KIM` adına,
   * hedef kurulum). Kontrolün yanıtı aynen döner
   */
  sabitle: (kurulum: string, build: number, surum: string) => Promise<Response>;
  vars?: Readonly<Record<string, string | undefined>>;
  now?: () => number;
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
const fail = (status: number, error: string, code: string) => json({ error, code }, status);

export async function panelKasa(req: Request, url: URL, deps: PanelKasaDeps): Promise<Response> {
  if (req.method !== 'POST') return fail(405, 'Yalnız POST', 'method_not_allowed');
  const vars = deps.vars ?? process.env;
  const anahtar = panelAnahtarlari(vars);
  if (anahtar.durum === 'yok') return fail(503, `Panelin kasa ucu kapalı (${PANEL_ANAHTARI_ENV} tanımlı değil)`, 'not_configured');
  if (anahtar.durum === 'gecersiz') return fail(503, `${PANEL_ANAHTARI_ENV} bir kasa anahtarıyla aynı olamaz`, 'panel_key_invalid');
  if (Number(req.headers.get('content-length') ?? '0') > PANEL_KASA_MAX_BODY) return fail(413, 'Gövde çok büyük', 'too_large');
  const body = await req.text();
  if (Buffer.byteLength(body, 'utf8') > PANEL_KASA_MAX_BODY) return fail(413, 'Gövde çok büyük', 'too_large');
  if (!anahtar.anahtarlar.some((k) => deps.dogrula(k, req, url, body))) {
    // Kasanın anahtarıyla imzalı istek: gövde okunmaz. Bir kasa başka kasaları güncelleyememeli
    for (const k of kafeAnahtarDegerleri(vars)) if (k.length >= MIN_KEY && deps.dogrula(k, req, url, body)) return fail(403, 'Bu uç yalnız Asil yönetim panelinin anahtarıyla', 'forbidden');
    return fail(401, 'İmza geçersiz', 'unauthorized');
  }
  let raw: unknown;
  try {
    raw = JSON.parse(body);
  } catch {
    return fail(400, 'Gövde okunamadı', 'bad_body');
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return fail(400, 'Gövde okunamadı', 'bad_body');
  const o = raw as { islem?: unknown; kurulum?: unknown; build?: unknown; at?: unknown };
  const islem = (PANEL_KASA_ISLEMLERI as readonly unknown[]).includes(o.islem) ? (o.islem as PanelKasaIslemi) : null;
  if (!islem) return fail(400, 'İşlem anlaşılamadı', 'bad_body');
  const now = (deps.now ?? Date.now)();

  if (islem === 'liste') {
    const [liste, surumler] = await Promise.all([panelKurulumlari(deps, now), deps.surumListesi?.().catch(() => null) ?? null]);
    return json({
      ok: true,
      enYeni: liste.enYeni,
      // `sube`: şube kodunun küçük harflisi (Merkez kodu büyük harfle ve en çok 12 karakter tutar; panel şube kimliğiyle bunu eşler)
      kurulumlar: liste.kurulumlar.map((k) => ({ ...k, sube: k.kod ? k.kod.toLowerCase() : null })),
      surumler: (surumler?.surumler ?? []).slice(0, 10).map((s) => ({ build: s.build, surum: s.surum, tarih: s.tarih, not: s.not })),
    });
  }

  // İşlemlerde imza tek kullanımlık (liste salt okunur): ±5 dakikalık pencerede yakalanan istek yeniden oynatılamaz
  const imza = req.headers.get('x-laf-signature') ?? '';
  if ((await deps.redis('SET', imzaKey(imza), '1', 'NX', 'EX', IMZA_OMRU_S)) !== 'OK') return fail(409, 'Bu istek zaten işlendi', 'replay');

  const kurulum = typeof o.kurulum === 'string' ? o.kurulum : '';
  const inst = await kurulumOku(deps, kurulum);
  if (!inst) return fail(404, 'Kurulum bulunamadı', 'not_found');
  // Lisans kaydı aktif ve süresi geçmemiş (Merkez'in satırındaki durumla aynı hesap)
  const lisans = licenseState(inst.lisans, { installedAt: inst.createdAt, now, confirmedAt: inst.lastSeen });
  if (inst.lisans.durum !== 'aktif' || lisans.state !== 'aktif') return fail(409, 'Lisansı aktif olmayan kasada işlem yapılmaz (AsilPOS Merkez’de lisans)', 'license_inactive');
  const gecmis = (ozet: string, durum: 'uygulandi' | 'reddedildi', mesaj: string | null) =>
    panelGecmisi(deps.redis, inst.id, { ozet, kim: PANEL_KIM, durum, mesaj, at: now }).catch(() => console.error('[panel-kasa] geçmiş yazılamadı'));

  if (islem === 'simdi-guncelle') {
    const release = await deps.fetchRelease();
    const r = await requestUpdateNowFor(deps.redis, inst.id, now, release, null);
    if (r == null) return fail(404, 'Kurulum bulunamadı', 'not_found');
    // Hedef: kasa sabitse sabitlenen sürüm, değilse kanalın sonu
    const s = etkinSabit(inst);
    const hedef = s ? { build: s.build, surum: s.surum } : { build: release?.build ?? null, surum: release?.version ?? null };
    const mesaj = r.sonuc === 'istendi' ? `Güncelleme istendi${hedef.surum ? ` (${hedef.surum})` : ''}; kasa gün kapalıyken kurar` : r.sonuc === 'guncel' ? 'Kasa zaten en güncel sürümde' : (r.not ?? 'Gönderilmedi');
    await gecmis('Şimdi güncelle', r.sonuc === 'istendi' || r.sonuc === 'guncel' ? 'uygulandi' : 'reddedildi', mesaj);
    console.info(`[panel-kasa] simdi-guncelle kurulum=${inst.id} sonuc=${r.sonuc}`);
    return json({ ok: true, sonuc: r.sonuc, not: r.not, build: hedef.build, surum: hedef.surum });
  }

  if (islem === 'sabit-kaldir') {
    // İsteğe bağlı `at`: panelin gördüğü sabitlemenin anı; arada başka bir sabitleme konduysa o kaldırılmaz
    const s = etkinSabit(inst);
    if (o.at !== undefined && s && o.at !== s.at) return fail(409, 'Sabitleme değişti: listeyi yenileyip yeniden deneyin', 'pin_changed');
    const res = await sabitKaldir(deps, inst.id, now);
    if (res.ok && s) await gecmis(`Sabitlemeyi kaldır: ${surumAdi(s)}`, 'uygulandi', 'Kasa olağan güncellemeye döner');
    console.info(`[panel-kasa] sabit-kaldir kurulum=${inst.id} status=${res.status}`);
    return res;
  }

  // sabitle: kanalın listesindeki derleme; denetimlerin hepsi Uzaktan'ın komut yolunda (api/_kontrol.ts komutEkle) ve kasada
  const build = o.build;
  if (typeof build !== 'number' || !Number.isInteger(build)) return fail(400, 'Sürüm anlaşılamadı', 'bad_body');
  const liste = await deps.surumListesi?.().catch(() => null);
  const hedef = liste?.surumler.find((s) => s.build === build);
  if (!hedef) return fail(409, 'Bu sürüm güncelleme kanalının listesinde yok (son 10 sürüm tutulur)', 'not_found');
  console.info(`[panel-kasa] sabitle kurulum=${inst.id} build=${build}`);
  return deps.sabitle(inst.id, build, hedef.surum);
}
