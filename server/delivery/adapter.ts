import type { PlatformCourier, PlatformId, PlatformOrderPayload, PlatformStage } from '@shared/platforms';

/** Kasadan platforma bildirilen teslim aşamaları (POST /orders/:id/delivery) */
export type PlatformNotify = PlatformStage;

/**
 * Gerçek platform bağlantısı: siparişi tek biçime çevirir (`PlatformOrderPayload`) ve kabul / ret / aşama çağrılarını
 * yapar. Akış, ödeme ve kilit `service.ts`'te; bağdaştırıcı yalnız platformla konuşur. Yoklama yapanlar (Trendyol Go)
 * `poll` ile yeni siparişleri ve platformun iptallerini getirir; siparişi iten platformlar (Yemeksepeti, Getir) için
 * `poll` AsilPOS Uzaktan aktarıcısından çeker.
 */
export interface PollResult {
  orders: PlatformOrderPayload[];
  cancelled: string[];
  invalid?: { externalId: string; error: string }[];
  /** Yoklama başarılı ama eksik bir yol var (ör. aktarıcı düştü, siparişler yedek yoldan geldi): Yönetim'de görünür, bekleme uygulanmaz */
  warning?: string;
  /**
   * Yoklama hata vermedi (iptaller işlenir) ama yeni siparişler kasaya alınamıyor (Getir: giriş olmadı, restoran
   * kimliği bilinmiyor; kayıtlar gelen kutusunda bekliyor). Kasa ilk turda denetim kaydına uyarı, sürerse alarm yazar
   */
  blocked?: string;
  /**
   * Platformda kasanın dışında (platformun panelinden) kabul edilmiş siparişlerin kimlikleri: kasada onay bekleyen ya
   * da süresi dolmuş kayıt "platformda kabul edildi" olur (süre işlemez, Kabul yalnız adisyonu açar)
   */
  confirmed?: string[];
  /**
   * Kasada kabul edilmiş ama platformun yeniden onay beklediği siparişler (Getir: ileri tarihli sipariş etkinleşince):
   * kasa bağdaştırıcının `reconfirm`'ünü çağırır
   */
  reconfirm?: string[];
  /**
   * Kayıtlar yerelde işlendikten sonra çağrılır (siparişi iten platformlarda aktarıcının gelen kutusu burada silinir):
   * kasa düşerse kayıt silinmemiş olur, sonraki çekimde yeniden gelir ve tekilleştirilir. `keep`: gelen kutusunda
   * kalacak sipariş kimlikleri (externalId): kayda alınmayanlar (platform Kapalı'yken), kaydı düşenler, iptali o an
   * uygulanamayanlar (karar sürüyordu)
   */
  commit?: (keep: ReadonlySet<string>) => Promise<void>;
}

export interface PlatformAdapter {
  platform: PlatformId;
  label: string;
  /** Anahtarlar .env'de mi (yoksa canlı mod seçilemez) */
  configured(): boolean;
  /**
   * Platform kuryesine verilince de bildirilir ("yolda" → Getir `handover`); yoksa platform kuryesinde yalnız "hazır"
   * gider, alma ve teslimi platform kendi yazar
   */
  handover?: boolean;
  /**
   * Son başarılı yoklamadan beri yeni (onay bekleyen) siparişler ve platformun iptal ettiği paketlerin kimlikleri.
   * Çevrilemeyen paket (`invalid`) ötekileri durdurmaz: atlanır, kimliğiyle denetim kaydına düşer.
   */
  poll(sinceMs: number, now: number): Promise<PollResult>;
  /**
   * Yoklama aralığı olağan turdan (20 sn) kısaysa (`live.ts` `pollEvery`, ara tur). Yalnız kasanın platforma doğrudan
   * sorduğu ve platformun istek sınırının izin verdiği bağdaştırıcıda: aktarıcıdan çekilen platformda her çekim bulutta
   * istek demektir, o 20 saniyede kalır
   */
  pollEveryMs?: number;
  /**
   * Kabul, hazırlık süresiyle; platform reddederse fırlatır (yerelde kabul edilmez). 'already': platform siparişi zaten
   * kabul edilmiş buldu (Getir 2: Getir panelinden ya da IVR'dan onaylanmış); elle Kabul adisyonu açar, otomatik kabul
   * açmaz (sipariş elle kalır, `live.ts` `acceptFlow`)
   */
  accept(order: PlatformOrderPayload, prepMinutes: number): Promise<void | 'already'>;
  /**
   * Ret (kasadaki neden metniyle; bağdaştırıcı platformun koduna çevirir). `afterAccept`: kabul edilmiş sipariş kasada
   * iptal edildi; platform bunu kabul etmiyorsa bağdaştırıcı kalıcı hata (PlatformHttpError 4xx) fırlatır
   */
  reject(order: PlatformOrderPayload, reason: string, opts?: { afterAccept?: boolean }): Promise<void>;
  /**
   * Kasada kabul edilmiş siparişin platforma yeniden onayı (`PollResult.reconfirm`); platform reddederse fırlatır.
   * 'already': platform siparişi zaten onaylı buldu (onay önceden gitmişti; kasa yeniden denetim kaydı yazmaz)
   */
  reconfirm?(order: PlatformOrderPayload): Promise<void | 'already'>;
  /**
   * Teslim aşaması; platformda karşılığı yoksa (platform kuryesi kendi yazar) false döner, istek gitmez. 'already':
   * platform bu aşamayı zaten geçmiş (yalnız söyleyebilen bağdaştırıcı: Getir'de durum okunur); aşama gitmiş sayılır.
   * `parked`: platformun reddettiği (bekletilen) aşama yeniden deneniyor; sonuç varsayılmaz, anlaşılamıyorsa geçici hata
   */
  notify(order: PlatformOrderPayload, status: PlatformNotify, courier: PlatformCourier, parked?: boolean): Promise<boolean | 'already'>;
  /**
   * Bağlantı sınaması (server/sync/platform-sinama.ts): platforma TEK ve yan etkisiz istek; sipariş kabul ya da ret
   * etmez, gelen kutusunu silmez, kasada sipariş kaydı açmaz. Platform bilgileri kabul ederse döner, etmezse
   * `PlatformHttpError` fırlatır (401/403 bilgiler reddedildi; 0 ulaşılamadı). `poll` bunun yerine kullanılmaz: Trendyol
   * Go'da iki ayrı liste okur, Yemeksepeti'nde platforma değil aktarıcıya gider (platformun kimliğini sınamaz)
   */
  probe?(timeoutMs?: number): Promise<void>;
  /**
   * Restoranı platformda açar (çalışma durumu "açık"; `store-open.ts`, kasada gün açılınca). Önce durumu okur: zaten
   * açıksa yazmaz (`already`). Hangi restoran olduğu belli değilse (satıcıda birden çok restoran) ya da platform
   * reddederse `PlatformHttpError` fırlatır; hiçbir restorana dokunmaz
   */
  openStore?(timeoutMs?: number): Promise<{ result: 'opened' | 'already'; name: string | null }>;
  /**
   * Restoranın platformdaki kaydı (yalnız Yemeksepeti: POS kimliği AsilPOS Uzaktan'a kaydedilir; değişmediyse ve bir
   * günden yeni ise istek atmaz). 10 dakikalık anahtar turunda çağrılır; hata fırlatabilir, çağıran yutar
   */
  register?(): Promise<void>;
}

/**
 * Platformun yanıtı ya da ağ hatası (`status` 0: bağlantı kurulamadı, yanıt gelmedi). Mesaj Türkçe ve kasada
 * gösterilir. Platformun kalıcı reddi (`permanent`: istek düzeltilmeden kabul edilmez) yeniden denenmez. `status` 425
 * "henüz erken": platform aşamalar arasında bekleme ister (Getir 1 dk); hata sayılmaz, sonraki turda sessizce sürer.
 * `notSent`: istek makineden hiç çıkmadı (geçersiz adres ya da başlık: ayar hatası; yalnız `networkError` koyar). Ağ
 * sorunu değildir, beklemekle geçmez; `status` yine 0
 */
export class PlatformHttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly notSent = false,
  ) {
    super(message);
  }
  get permanent(): boolean {
    return [400, 404, 409, 410, 422].includes(this.status);
  }
}

/**
 * Geçici hata: bağlantı kurulamadı ya da yanıt gelmedi (0), 408, 429, 5xx; aynı istek biraz sonra geçebilir. Anahtarın
 * reddi (401, 403), hiç çıkmayan istek (`notSent`: ayar hatası) ve platformun öteki yanıtları geçici değildir:
 * düzeltilmeden geçmez, hemen bildirilir
 */
export function transientError(e: unknown): boolean {
  return e instanceof PlatformHttpError && !e.notSent && (e.status === 0 || e.status === 408 || e.status === 429 || e.status >= 500);
}

/**
 * fetch isteği makineden hiç çıkmadı mı: yalnız tanınan biçimler. Geçersiz adres (`ERR_INVALID_URL`, kendisinde ya da
 * nedeninde; "Failed to parse URL from …", `new URL` "Invalid URL") ya da geçersiz başlık (Latin-1 dışı harf "Cannot
 * convert argument to a ByteString …"; satır sonu ya da geçersiz ad "Headers.append: … is an invalid header
 * value/name"). Node 22 (undici 6) ve 24 (undici 7) aynı biçimde verir. Tanınmayan hata hiç çıkmadı sayılmaz: geçici
 * kalır. Yalnız `networkError` (isteğin kendisi) sorar; gövdenin okunması (`bodyReadError`) hiç sormaz
 */
function neverSent(err: Error): boolean {
  const code = (x: unknown) => (x && typeof x === 'object' ? (x as { code?: unknown }).code : undefined);
  if (code(err) === 'ERR_INVALID_URL' || code(err.cause) === 'ERR_INVALID_URL') return true;
  if (err.name !== 'TypeError') return false;
  return /^(Failed to parse URL from |Invalid URL)/.test(err.message) || /ByteString|is an invalid header (value|name)/i.test(err.message);
}

/** Zaman aşımı (fetch'in `signal`'i): istek çıkmış olabilir, yanıt gelmedi */
const timedOut = (err: Error, timeoutMs: number) =>
  err.name === 'AbortError' || err.name === 'TimeoutError' ? new PlatformHttpError(0, `yanıt gelmedi (${Math.round(timeoutMs / 1000)} sn)`) : null;

const asError = (e: unknown) => (e instanceof Error ? e : new Error(String(e)));

/**
 * `fetch(...)`in kendi hatasını (İngilizce) kasada okunur metne çevirir: zaman aşımı "yanıt gelmedi", ağ ("fetch
 * failed": ECONNREFUSED, ECONNRESET, adres bulunamadı…) "bağlantı kurulamadı". İstek hiç çıkmadıysa (`neverSent`:
 * geçersiz adres ya da başlık, ayar hatası) ağ sorunu gibi gösterilmez ve geçici sayılmaz (`notSent`). Öteki hatalar (ör.
 * adres yönlendiriyor) geçici kalır. Yanıt geldikten sonraki gövde okuması için `bodyReadError`
 */
export function networkError(e: unknown, timeoutMs: number): PlatformHttpError {
  if (e instanceof PlatformHttpError) return e;
  const err = asError(e);
  const sure = timedOut(err, timeoutMs);
  if (sure) return sure;
  // Node fetch'i ağ hatasını hep "fetch failed" ile verir (nedeni ECONNREFUSED, ENOTFOUND…); geçersiz adres ayrı
  if (err.message === 'fetch failed') return new PlatformHttpError(0, 'bağlantı kurulamadı');
  if (neverSent(err)) return new PlatformHttpError(0, `istek gönderilemedi, ayarı denetleyin (${err.message})`, true);
  return new PlatformHttpError(0, `istek tamamlanamadı (${err.message})`);
}

/**
 * Yanıtın gövdesi okunurken (`res.text()`) gelen hata: başlık geldi, istek çıkmıştı. Bağlantı koparsa ("terminated")
 * ya da süre dolarsa geçicidir; metni ne olursa olsun hiçbir zaman "hiç çıkmadı" (`notSent`) değildir
 */
export function bodyReadError(e: unknown, timeoutMs: number): PlatformHttpError {
  const err = asError(e);
  return timedOut(err, timeoutMs) ?? new PlatformHttpError(0, `yanıt yarıda kesildi (${err.message})`);
}
