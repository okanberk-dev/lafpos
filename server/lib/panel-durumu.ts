import { env } from '../env';
import { istekleriIzle } from './signature';

/**
 * Asil yönetim paneli yanıt veriyor mu (docs/03-ENTEGRASYON.md §4.2a "Panel yanıt veremeyince"). Yeni istek atmaz: panele giden
 * her imzalı isteğin sonucu izlenir (server/lib/signature.ts), internet durumu (server/lib/internet.ts) gibi. Panel
 * internet varken de yanıt veremeyebilir (veritabanı kapalı, bakım, barındırma hatası). Her iyi yanıt, bir dönüşse panelin
 * ne kadardır yanıt veremediğiyle birlikte, dinleyiciye söylenir; bekleyen kayıtlara ne olacağına o karar verir
 * (server/sync/catch-up.ts).
 *
 * Dönüş uç uç sayılır: bir dakikadan uzun süredir düşen bir uç yanıt verince. Bağlantı sorusu yanıt alırken başka bir uç
 * düşüyorsa soru hiç düşmemiştir, dönüş de yoktur. Süreç başladıktan sonraki ilk iyi yanıt da dönüştür (kasa kesinti
 * sırasında kapanıp açılmış olabilir). Gün sonu ucunun kendi yanıtı dönüş sayılmaz: günlerin sırasını giden kutusunun turu
 * kendisi yürütür
 */

/** Bundan kısa düşüş dönüş sayılmaz (tek günün hatası ve hemen ardından gelen iyi yanıt; ilk bekleme zaten 2 dakikadır) */
export const PANEL_KISA_KESINTI_MS = 60_000;
/** Gün sonu ucu (server/sync/lafmaliyet.ts) */
export const GUN_SONU_YOLU = '/api/pos/gun';

/** Uç → art arda düşen yanıtların ilki. İyi yanıtta silinir */
const dusukler = new Map<string, number>();
type Dinleyici = (sessiz: number | null) => void;
const dinleyiciler = new Set<Dinleyici>();
let iyiGoruldu = false;
let sonIyi = 0;
/** Gün sonu dışındaki uçların son düşen yanıtı */
let sonDusuk = 0;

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

/** İyi yanıt bir dönüşse panelin sessiz kaldığı süre (bilinmiyorsa 0), değilse null */
function donusu(uc: string, now: number): number | null {
  if (uc === GUN_SONU_YOLU) return null;
  const beri = dusukler.get(uc);
  dusukler.delete(uc);
  const ilk = !iyiGoruldu;
  iyiGoruldu = true;
  if (!ilk && (beri === undefined || now - beri < PANEL_KISA_KESINTI_MS)) return null;
  // Dönüş tektir: öbür uçların kendi iyi yanıtı aynı dönüşü ikinci kez haber vermez
  dusukler.clear();
  return beri === undefined ? 0 : now - beri;
}

/** İmzalı isteğin sonucu; `status` null: yanıt gelmedi. Panelin isteği değilse hiçbir şey yapmaz */
function panelSonucu(secret: string, url: URL, status: number | null, json: unknown) {
  if (!panele(secret, url)) return;
  const now = Date.now();
  const uc = ucAdi(url.pathname);
  const a = anlami(status, json);
  if (a === 'ret') return;
  if (a === 'dusuk') {
    if (uc === GUN_SONU_YOLU) return;
    sonDusuk = now;
    if (!dusukler.has(uc)) dusukler.set(uc, now);
    return;
  }
  sonIyi = now;
  const sessiz = donusu(uc, now);
  for (const fn of dinleyiciler) {
    try {
      fn(sessiz);
    } catch (e) {
      // Dinleyicinin hatası yanıtı bozmaz: isteği yapan sonucunu yine alır
      console.warn('[panel] iyi yanıt', e instanceof Error ? e.message : e);
    }
  }
}

istekleriIzle(panelSonucu);

/** Panelden her iyi yanıtta çağrılacak iş (kaldırmak için dönen fonksiyon) */
export function panelIyiYanitinda(fn: Dinleyici): () => void {
  dinleyiciler.add(fn);
  return () => dinleyiciler.delete(fn);
}

/** Bu süreçte panelden (gün sonu dışında) iyi yanıt geldi mi: kasanın anahtarı panelde tanımlıdır */
export const panelIyiGoruldu = () => iyiGoruldu;

/** Panel şu an yanıt veriyor mu: gün sonu dışındaki uçların son yanıtı düşük değil (gün sonunun 200'ü de iyi yanıttır) */
export const panelAyakta = () => sonIyi > sonDusuk;

/** Testler için: süreç yeni başlamış gibi */
export function resetPanelDurumu() {
  dusukler.clear();
  iyiGoruldu = false;
  sonIyi = 0;
  sonDusuk = 0;
}
