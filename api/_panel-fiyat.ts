/**
 * Uzaktan'ın bulutundan Asil yönetim panelinin fiyat ucuna (K5-a; sözleşme shared/panel-fiyat.ts, panelin tarafı P7-a:
 * panelin deposunda docs/ASILPOS.md › "Uzaktan'ın fiyat ucu"). Uç: `POST {ASILPOS_PANEL_URL}/api/asilpos/uzaktan/menu`
 * (adres tanımsızsa panelin canlı adresi; yalnız https, yerel geliştirmede localhost http), JSON, imza her yerdeki kural
 * (`x-laf-timestamp`, `x-laf-signature: v1=<hex>`; api/uzaktan.ts `signFor` ile aynı metin). Anahtar menü işaretinin
 * ters yönüyle aynı: `ASILPOS_UZAKTAN_PANEL_SECRET` (api/_menu-isareti.ts `panelAnahtarlari`: en az 32 karakter, kasanın
 * anahtarlarından farklı). Anahtar kasaya hiç gitmez, yanıta, günlüğe ve hata iletisine girmez.
 *
 * Kapalı yol sessiz geri dönmez (tasarım §1.4): anahtar ya da adres yoksa, panele ulaşılamazsa ya da panel bu ucu
 * bilmiyorsa (eski panel 404) sonuç `kapali` olur, ekran nedeni yazar ve siteden ya da panelden gelen üründe düzenleme
 * kapanır; kasaya yerel komut gönderilmez (iki yerde iki fiyat olmasın). Bu modül Redis'e dokunmaz.
 */
import { createHash, createHmac } from 'node:crypto';
import { PANEL_ADRES_ENV, PANEL_FIYAT_YOLU, PANEL_VARSAYILAN_ADRES } from '../shared/panel-fiyat.js';
import { PANEL_ANAHTARI_ENV, panelAnahtarlari } from './_menu-isareti.js';

type Vars = Readonly<Record<string, string | undefined>>;

/**
 * Okuma (Menü sekmesi açılınca) ve yazım için bekleme. Yazımda site yazımı 8 sn'ye kadar sürebilir; Tuzla'nın
 * `takipci: 'sabitle'`'ı arka arkaya üç site yazımı yapabilir (Marina'nın sabitlemesi, Tuzla'nın M'si ve L'si; panelin
 * sözleşmesi en kötü 25 sn'ye yaklaşır der). 45 sn: Vercel'in 60 sn'lik süresinin (vercel.json `maxDuration`) içinde,
 * zaman aşımı yine olursa ekran "yazılmış olabilir, yeniden deneyin" der (aynı `requestId` ikinci kez yazmaz)
 */
export const PANEL_OKU_MS = 10_000;
export const PANEL_YAZ_MS = 45_000;

/** Panelin kökeni; geçersizse null (yalnız https, yerel geliştirmede localhost) */
export function panelAdresi(vars: Vars = process.env): string | null {
  const raw = (vars[PANEL_ADRES_ENV] ?? '').trim() || PANEL_VARSAYILAN_ADRES;
  try {
    const u = new URL(raw);
    const yerel = u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1');
    if (u.protocol !== 'https:' && !yerel) return null;
    if (u.username || u.password) return null;
    return u.origin;
  } catch {
    return null;
  }
}

const canonicalQuery = (params: URLSearchParams) =>
  [...params.entries()]
    .sort(([ak, av], [bk, bv]) => (ak < bk ? -1 : ak > bk ? 1 : av < bv ? -1 : av > bv ? 1 : 0))
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join('&');

/** İmza: HMAC-SHA256(anahtar, zaman \n YÖNTEM \n yol \n sıralı sorgu \n sha256(gövde)), onaltılık (api/uzaktan.ts signFor) */
export function panelImzasi(key: string, timestamp: number, method: string, url: URL, body: string): string {
  const canonical = [String(timestamp), method.toUpperCase(), url.pathname, canonicalQuery(url.searchParams), createHash('sha256').update(body, 'utf8').digest('hex')].join('\n');
  return createHmac('sha256', key).update(canonical).digest('hex');
}

export type PanelSonucu = { tur: 'yanit'; status: number; json: Record<string, unknown> } | { tur: 'kapali'; neden: string; kod: string; status: number; kural: string };

/** `kural`: ekranın çevirisini seçen çeşit (`hata.<kod>.fiyat`; src/lib/api.ts `hataCevirisi`) */
const kapali = (neden: string, kod: string, status = 503, kural = 'fiyat'): PanelSonucu => ({ tur: 'kapali', neden, kod, status, kural });
const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** Panelin bağlantıyla ilgili kodları: kullanıcı düzeltemez, yol kapalı sayılır (anahtar iki projede aynı değil, panel eski) */
const BAGLANTI_KODLARI = new Set(['unauthorized', 'forbidden', 'panel_key_invalid', 'method_not_allowed', 'too_large']);

export interface PanelCagri {
  vars?: Vars;
  fetch?: typeof fetch;
  now?: number;
  timeoutMs?: number;
}

/**
 * İmzalı isteği gönderir. Panelin JSON yanıtı olduğu gibi döner (durum koduyla); bağlantı kurulamadıysa, panel ucu
 * bilmiyorsa ya da imza tutmadıysa `kapali` ve Türkçe neden. Anahtarın değeri hiçbir yere yazılmaz
 */
export async function panelCagir(govde: Record<string, unknown>, o: PanelCagri = {}): Promise<PanelSonucu> {
  const vars = o.vars ?? process.env;
  const anahtar = panelAnahtarlari(vars);
  if (anahtar.durum === 'yok') return kapali(`Asil yönetim paneliyle bağlantı kurulmamış (${PANEL_ANAHTARI_ENV} tanımlı değil)`, 'not_configured');
  if (anahtar.durum === 'gecersiz') return kapali(`${PANEL_ANAHTARI_ENV} bir kasa anahtarıyla aynı olamaz`, 'panel_key_invalid');
  const adres = panelAdresi(vars);
  if (!adres) return kapali(`Asil yönetim panelinin adresi geçersiz (${PANEL_ADRES_ENV}: yalnız https)`, 'not_configured');
  const url = new URL(PANEL_FIYAT_YOLU, adres);
  const body = JSON.stringify(govde);
  const ts = Math.floor((o.now ?? Date.now()) / 1000);
  let res: Response;
  try {
    res = await (o.fetch ?? fetch)(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-laf-timestamp': String(ts), 'x-laf-signature': `v1=${panelImzasi(anahtar.anahtarlar[0]!, ts, 'POST', url, body)}` },
      body,
      redirect: 'manual',
      signal: AbortSignal.timeout(o.timeoutMs ?? PANEL_OKU_MS),
    });
  } catch (e) {
    const zaman = e instanceof Error && (e.name === 'TimeoutError' || e.name === 'AbortError');
    console.warn(`[uzaktan panel-fiyat] panele ulaşılamadı: ${zaman ? 'zaman aşımı' : e instanceof Error ? e.name : 'hata'}`);
    // Yazımın zaman aşımında panel (ve site) yazmış olabilir: aynı istek kimliğiyle yeniden denemek güvenli (panel ikinci kez yazmaz)
    const yazim = govde.op === 'fiyat';
    const metin = zaman
      ? yazim
        ? 'Asil yönetim paneli zamanında yanıt vermedi: fiyat yazılmış olabilir. Yeniden deneyin; aynı istek ikinci kez yazılmaz'
        : 'Asil yönetim paneli zamanında yanıt vermedi; biraz sonra yeniden deneyin'
      : 'Asil yönetim paneline ulaşılamadı; biraz sonra yeniden deneyin';
    return kapali(metin, 'panel_ulasilamadi', 502, zaman && yazim ? 'fiyatZaman' : 'fiyat');
  }
  const json = (await res.json().catch(() => null)) as unknown;
  // Eski panel: uç yok (Next'in 404 sayfası) ya da yönlendirme. `item_not_found` ise kalem yok (aşağıda geçer)
  if (res.status === 404 && !(isRecord(json) && json.code === 'item_not_found')) return kapali('Asil yönetim paneli bu işlemi henüz bilmiyor (panel güncellenince açılır)', 'panel_eski');
  if (res.status >= 300 && res.status < 400) return kapali('Asil yönetim panelinin adresi yönlendiriyor; adresi denetleyin', 'not_configured');
  if (!isRecord(json)) return kapali('Asil yönetim panelinin yanıtı okunamadı; biraz sonra yeniden deneyin', 'panel_yanit', 502);
  const kod = typeof json.code === 'string' ? json.code : '';
  if (BAGLANTI_KODLARI.has(kod) || (res.status === 503 && kod === 'not_configured' && govde.op === 'oku')) {
    console.warn(`[uzaktan panel-fiyat] panel reddetti: ${res.status} ${kod}`);
    return kapali('Asil yönetim paneliyle bağlantı kurulamadı (iki taraftaki anahtar tutmuyor ya da panelde tanımlı değil)', 'panel_baglanti');
  }
  return { tur: 'yanit', status: res.status, json };
}
