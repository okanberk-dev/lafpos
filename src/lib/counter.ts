import type { OrderDTO } from '@shared/types';
import { get, post } from './api';
import { degisimTaslagi, degisimTaslaginiSil } from './degisim-taslagi';

/** Bu cihazın ekrandaki satışı: mağazada "Satış"a basınca (ya da tarayıcı yeniden açılınca) dönülür (`surenSatis`) */
const KEY = 'asilpos.counterDraft';
/** Bu sekmenin "Yeni satış"la açtığı son satış: boş kaldıysa sıradaki "Yeni satış" odur (sunucu denetler) */
const BOS_KEY = 'asilpos.counterBos';

type Depo = 'sessionStorage' | 'localStorage';
/** Depolama kapalı olabilir: okunamayan değer yok sayılır, yazılamayan saklanmaz (satış yine açılır) */
function oku(depo: Depo, anahtar: string): string | null {
  try {
    return globalThis[depo].getItem(anahtar);
  } catch {
    return null;
  }
}
function sekmeyeYaz(anahtar: string, id: string): void {
  try {
    sessionStorage.setItem(anahtar, id);
  } catch {
    /* yeniden kullanılmaz, sorun değil */
  }
}

/**
 * Bu cihazın ekrandaki satışı: "Satış" ona döner. Sekmeye ve cihaza yazılır (tarayıcı kapanıp açılsa da bulunur). Sıradaki
 * "Yeni satış"ın kullanacağı boş satışı değiştirmez: geri çağrılan ya da listeden açılan satış o yeri almaz
 */
export function ekrandakiSatisiYaz(id: string): void {
  sekmeyeYaz(KEY, id);
  try {
    localStorage.setItem(KEY, id);
  } catch {
    /* tarayıcı kapanınca bulunmaz; satış "Bekleyen satışlar"da durur */
  }
}

/**
 * Satış artık bu cihazın değil (bekletildi ya da başka kasa geri çağırdı): "Satış" ona dönmez, yeni satış açılır; satış
 * "Bekleyen satışlar"dan açılır. Yalnız bu satışın kaydı silinir. Sekmenin kaydı boş yazılır: silinseydi sekme cihazın
 * kaydına, yani öbür sekmenin satışına geçerdi
 */
export function ekrandakiSatisiUnut(id: string): void {
  if (oku('sessionStorage', KEY) === id) sekmeyeYaz(KEY, '');
  if (oku('localStorage', KEY) !== id) return;
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* okunabildi ama silinemedi: satışın durumuna `surenSatis` bakar */
  }
}

/**
 * Tezgâh satışı açar. Bu cihazın (sekmenin) son boş tezgâh adisyonu varsa sunucu onu yeniden kullanır: art arda
 * basış ya da satış sonrası "Yeni satış" boş adisyon biriktirmez, aynı PIN'le açık iki kasa da aynı adisyonu almaz.
 */
export async function openCounterSale(): Promise<OrderDTO> {
  const reuse = oku('sessionStorage', BOS_KEY);
  const order = await post<OrderDTO>('/orders', { type: 'tezgah', ...(reuse ? { reuse } : {}) });
  sekmeyeYaz(BOS_KEY, order.id);
  // "Yeni satış" hep boş başlar: yeniden kullanılan boş satışta kalan yarım değişim sıradaki müşteriye geçmez
  degisimTaslaginiSil(order.id);
  ekrandakiSatisiYaz(order.id);
  return order;
}

/** Satış yarım mı: açık günün kasada açılmış, beklemeyen satışı; canlı satırı ya da geri verilmemiş ödemesi var */
export const yarimSatis = (o: OrderDTO, gunId: string): boolean =>
  o.status === 'acik' && o.type === 'tezgah' && o.source === 'pos' && o.dayId === gunId && !o.bekletme && (o.items.some((i) => !i.voided) || o.payments.some((p) => !p.refundedAt));

/**
 * Mağazada bu cihazın yarım kalan satışı: ekrandan ayrılıp "Satış"a basan (ya da kasayı devralan) kasiyer ona döner. Önce
 * sekmenin, sonra cihazın kaydı; satış kapandıysa, bekliyorsa, boşsa ya da okunamıyorsa null (yeni satış açılır).
 * Değişimi yarım satışa ürün okutulmadan da dönülür
 */
export async function surenSatis(gunId: string): Promise<OrderDTO | null> {
  const id = oku('sessionStorage', KEY) ?? oku('localStorage', KEY);
  if (!id) return null;
  try {
    const o = await get<OrderDTO>(`/orders/${encodeURIComponent(id)}`);
    const degisimYarim = o.status === 'acik' && o.dayId === gunId && !o.bekletme && !!degisimTaslagi(id);
    return yarimSatis(o, gunId) || degisimYarim ? o : null;
  } catch {
    return null;
  }
}
