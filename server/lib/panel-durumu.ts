import { env } from '../env';
import { istekleriIzle } from './signature';

/**
 * Asil yönetim paneli yanıt veriyor mu (docs/03-ENTEGRASYON.md §4.2a "Panel yanıt veremeyince"). Yeni istek atmaz: panele giden
 * her imzalı isteğin sonucu izlenir (server/lib/signature.ts), internet durumu (server/lib/internet.ts) gibi. Panel
 * internet varken de yanıt veremeyebilir (veritabanı kapalı, bakım, barındırma hatası); o zaman giden kutusu kendi artan
 * beklemesine düşer ve panel dönünce saatlerce boşuna bekler. Dönüş bir kez haber verilir, bekleyenler hemen gönderilir
 * (server/sync/catch-up.ts).
 *
 * Dönüş uç uç sayılır: bir dakikadan uzun süredir düşen bir uç yanıt verince. Bağlantı sorusu yanıt alırken gün sonu ucu
 * düşüyorsa soru hiç düşmemiştir, dönüş de yoktur: 10 dakikada bir yeniden denenen bir döngü doğmaz. Süreç başladıktan
 * sonraki ilk iyi yanıt da dönüştür (kasa kesinti sırasında kapanıp açılmış olabilir)
 */

/** Bundan kısa düşüş dönüş sayılmaz (tek günün hatası ve hemen ardından gelen iyi yanıt; ilk bekleme zaten 2 dakikadır) */
export const PANEL_KISA_KESINTI_MS = 60_000;

/** Uç → art arda düşen yanıtların ilki. İyi yanıtta silinir */
const dusukler = new Map<string, number>();
const dinleyiciler = new Set<() => void>();
let iyiGoruldu = false;
let donusAni = 0;

/** Belge numarası gibi uzayan yollar tek uç sayılır */
const ucAdi = (yol: string) => yol.split('/').slice(0, 6).join('/');

/**
 * Yanıtın anlamı: `iyi` (200 ve gövdesi okunan yanıt, 304), `ret` panel çalışıyor ama bu isteği kabul etmiyor (kesinti de
 * dönüş de değildir), kalanı `dusuk`: ağ hatası ve zaman aşımı, 401, 404 (barındırma yolu bulamıyor), 5xx, yönlendirme ve
 * araya giren sayfa
 */
function anlami(status: number | null, json: unknown): 'iyi' | 'ret' | 'dusuk' {
  if (status === 304 || (status === 200 && !!json && typeof json === 'object')) return 'iyi';
  if (status === 400 || status === 409 || status === 413 || status === 422 || status === 429) return 'ret';
  const kod = (json as { error?: unknown } | null)?.error;
  // Panel ayakta: para birimi kapısı kapalı ya da fotoğraf deposu yok
  if (status === 503 && (kod === 'currency_not_ready' || kod === 'no_storage')) return 'ret';
  return 'dusuk';
}

/** İstek panele mi gidiyor: panelin anahtarı ve adresi (aynı adreste başka bir hizmet olabilir) */
function panele(secret: string, url: URL): boolean {
  if (!env.lafmaliyetUrl || secret !== env.lafmaliyetToken) return false;
  try {
    return new URL(env.lafmaliyetUrl).origin === url.origin;
  } catch {
    return false;
  }
}

/** İmzalı isteğin sonucu; `status` null: yanıt gelmedi. Panelin isteği değilse hiçbir şey yapmaz */
function panelSonucu(secret: string, url: URL, status: number | null, json: unknown) {
  if (!panele(secret, url)) return;
  const now = Date.now();
  const uc = ucAdi(url.pathname);
  const a = anlami(status, json);
  if (a === 'ret') return;
  if (a === 'dusuk') {
    if (!dusukler.has(uc)) dusukler.set(uc, now);
    return;
  }
  const beri = dusukler.get(uc);
  dusukler.delete(uc);
  const donus = !iyiGoruldu || (beri !== undefined && now - beri >= PANEL_KISA_KESINTI_MS);
  iyiGoruldu = true;
  if (!donus) return;
  donusAni = now;
  // Dönüş tektir: öbür uçların kendi iyi yanıtı aynı dönüşü ikinci kez haber vermez
  dusukler.clear();
  for (const fn of dinleyiciler) {
    try {
      fn();
    } catch (e) {
      // Dinleyicinin hatası yanıtı bozmaz: isteği yapan sonucunu yine alır
      console.warn('[panel] dönüş', e instanceof Error ? e.message : e);
    }
  }
}

istekleriIzle(panelSonucu);

/** Panel dönünce çağrılacak iş (kaldırmak için dönen fonksiyon) */
export function panelDonunce(fn: () => void): () => void {
  dinleyiciler.add(fn);
  return () => dinleyiciler.delete(fn);
}

/** Bu süreçte panelden iyi yanıt geldi mi: kasanın anahtarı panelde tanımlıdır */
export const panelIyiGoruldu = () => iyiGoruldu;

/** Son dönüşün anı; yoksa 0 */
export const panelDonusAni = () => donusAni;

/** Testler için: süreç yeni başlamış gibi */
export function resetPanelDurumu() {
  dusukler.clear();
  iyiGoruldu = false;
  donusAni = 0;
}
