import type { PlatformId } from './platforms';

/** Sunucudan cihazlara yayılan canlı olaylar. `topic`, istemcide hangi sorguların yenileneceğini belirler. */
export type LiveTopic =
  | 'orders'
  | 'tables'
  | 'kitchen'
  | 'menu'
  | 'cash'
  | 'settings'
  | 'sync'
  | 'delivery'
  | 'reservations'
  | 'stock'
  | 'customers'
  | 'users'
  | 'alerts'
  | 'okc'
  | 'etiket';

/**
 * Diğer sistemlerden (laffogato sitesi ve lafmobil uygulaması; aynı siparişleri köşkün paneli ladmin de görür) gelen
 * ve cihazlarda sesli uyarı çalan olaylar (docs/03-ENTEGRASYON.md §2.5 "Sesli uyarılar"; istemci
 * `src/lib/siteAlerts.ts`, `src/components/SiteInbox.tsx`). Hepsi var olan çekimlerden doğar (sipariş listesi, karaoke
 * listesi): yeni istek açmaz. Metinde ad, not, telefon yok; yalnız masa, sipariş no, saat, süre, kişi sayısı.
 *
 * - `orders` › `online.new`: yeni online sipariş, `message` "Online sipariş: Masa 4 · Ayşe" (bar için ayrıca
 *   `kitchen` › `ticket.new`, `message: 'online'`). `online.updated`: aşaması ya da masası sitede değişti.
 *   `online.stage`: AsilPOS aşamayı siteye yazdı. `online.done`: siteden kalktı, `message` "Online sipariş #N siteden
 *   kalktı". `online.till`: sitede kasada ödendi işaretlenen sipariş (AsilPOS'a yazılmaz, bara düşmez), `message`
 *   "Online sipariş #N kasada ödendi; adisyon olarak çalın". `online.stage_rejected`: internetsizken kasada basılan
 *   aşamayı site internet gelince kabul etmedi (sipariş sitede iptal edildi, kapandı ya da başka aşamada), `message`
 *   "Online sipariş #N: "Hazır" siteye yazılamadı (…)"; kasadaki aşama sitenin durumuna döner.
 * - `reservations` › `site.karaoke.new`, `site.karaoke.cancelled`, `site.karaoke.moved`: bugünün site karaoke
 *   listesinde yeni, iptal edilen, saati değişen ya da günden kalkan rezervasyon, `message` "Karaoke 20:00 · 2 sa ·
 *   4 kişi". Listenin değiştiğini söyleyen `site.karaoke` de yayılır (ekranlar yenilenir).
 * - `tables` › `site.call.new`: masadan yeni çağrı (uygulamada "Garson çağır", su, peçete; sipariş listesinin `calls`
 *   alanı), `message` "Masa 4 · Su istiyor", `tableId` eşlenen masa. `site.call.done`: çağrı yanıtlandı (AsilPOS'ta
 *   "Gördüm", sitede ya da köşkün panelinde) ya da süresi geçip listeden düştü; ses yok, ekranlar yenilenir.
 */
export const SITE_EVENT = {
  onlineNew: 'online.new',
  onlineUpdated: 'online.updated',
  onlineStage: 'online.stage',
  onlineDone: 'online.done',
  onlineTill: 'online.till',
  onlineStageRejected: 'online.stage_rejected',
  karaokeNew: 'site.karaoke.new',
  karaokeCancelled: 'site.karaoke.cancelled',
  karaokeMoved: 'site.karaoke.moved',
  callNew: 'site.call.new',
  callDone: 'site.call.done',
} as const;

export type SiteEventKind = (typeof SITE_EVENT)[keyof typeof SITE_EVENT];

export interface LiveEvent {
  seq: number;
  at: number;
  topic: LiveTopic;
  /** Kısa açıklama: "order.sent", "payment.added" …; diğer sistemlerden gelenler `SITE_EVENT` */
  kind: string;
  orderId?: string;
  tableId?: string;
  /** Mutfak/bar fişi gibi bildirim gerektiren olaylarda istasyon */
  stationId?: string;
  /** Patron paneline düşen uyarı metni */
  message?: string;
  /** Olayı yapan kullanıcı (kendi ekranında bildirim çalmasın diye) */
  byUserId?: string;
  /** Bildirimin hedefi: "hazır" uyarısı siparişi alan kişinin ekranında çalar */
  forUserId?: string;
  /** "Hazır" uyarısı paket platformu siparişinde: paket siparişlerini yöneten her cihazda çalar (`readyAlertFor`) */
  platform?: PlatformId;
  /** okc.paid: cihazın yazdığı ödemeler (tür, ad, tutar); sonuç ekranı para üstünü bundan hesaplar */
  paid?: { kind: string; name: string; amount: number }[];
  /**
   * okc.paid: ödenen cihaz sepetinin (fişin) kimliği. Kasa ekranı işyeri nüshasını bununla sunucudan alır
   * (`/okc/store-copies/:id/claim`); eski sürümün olayında yok, ekran o zaman bekleyen nüshaları sorar
   */
  receiptId?: string;
  /** okc.paid: sepeti gönderen isteğin kimliği (`src/lib/cihaz-gonderimi.ts`); kimliksiz sepette yok */
  istek?: string;
  /**
   * okc.error: kodlu para uyarısı (K-301, K-302), adisyon no ve hata kaydının satırı. Ekran cümleyi kodla kendi dilinde
   * kurar (`shared/uyari-kodlari.ts`); eski sekme yalnız `message`'ı gösterir
   */
  kod?: string;
  no?: number;
  kayit?: number;
  /** okc.paid ve okc.error (K-301): cihazın fişindeki tutar. okc.error: adisyon artık açık değil (ParaUyarisiDTO ile aynı) */
  tutar?: number;
  kapali?: boolean;
  /** okc.error (K-301): tutarın adisyona işlenecek kısmı (ParaUyarisiDTO ile aynı) */
  islenecek?: number;
  /** okc.error (K-301): bu para için "geri verildi" denmişti (ParaUyarisiDTO ile aynı) */
  geri?: boolean;
}

/**
 * "Hazır" uyarısı bu kişinin cihazında çalar mı. Siparişi alan kişi (garson, kasiyer) görür. Paket platformu
 * siparişinin "alanı" kabul edendir: otomatik kabulde ayarda seçilen kişi kafede olmayabilir, uyarı yalnız ona giderse
 * kasada kimse görmez. Bu yüzden platform siparişinde paket yetkili (`paket.yonet`: şeritteki siparişleri yöneten)
 * her cihaz da görür; bir olay bir cihazda bir kez değerlendirildiği için çift uyarı olmaz. "Hazır"a basan kendi
 * ekranında uyarı görmez.
 */
export function readyAlertFor(e: Pick<LiveEvent, 'kind' | 'forUserId' | 'byUserId' | 'message' | 'platform'>, me: { id: string; permissions: readonly string[] }): boolean {
  if (e.kind !== 'items.ready' || !e.message || e.byUserId === me.id) return false;
  if (e.forUserId === me.id) return true;
  return !!e.platform && me.permissions.includes('paket.yonet');
}
