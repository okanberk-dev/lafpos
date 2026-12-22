import { hediyeFisiKalemleri, hediyeFisiOlur, type IadeEdilenAdet } from '@shared/hediye-fisi';
import type { Tx } from '../db/client';
import type { Actor } from '../lib/auth';
import type { Effects } from '../lib/effects';
import { conflict, ileti } from '../lib/http';
import { orderItems } from './dto';
import { iadeEdilenAdetler } from './iade';
import { loadOrder } from './orders';

/**
 * Hediye fişinin denetim kaydı (KP-36): fişi yeniden yazdırmanınki gibi, kendi adıyla. Satışa dokunmaz: `billPrintedAt`
 * yazılmaz (hediye fişi hesap değildir, sonraki iptal "hesap yazdırıldıktan sonra" sayılmaz), sürümü ve günü aynı kalır,
 * ekranlara olay yayılmaz (değişen bir şey yok). Yetkiyi uç denetler (`closedOrderDetail`). Döner: kalem başına sonraki
 * günlerde iade edilen adet (fişten düşer); hiç ürünü kalmayan satış 409
 */
export function hediyeFisi(t: Tx, actor: Actor, fx: Effects, orderId: string): IadeEdilenAdet {
  const o = loadOrder(t, orderId);
  const items = orderItems(t, orderId);
  const iadeEdilen = iadeEdilenAdetler(t, orderId);
  if (!hediyeFisiOlur({ ...o, items })) throw conflict(ileti('hata.hediye_fisi'), 'hediye_fisi');
  if (!hediyeFisiKalemleri(items, iadeEdilen).length) throw conflict(ileti('hata.hediye_fisi.iade'), 'hediye_fisi');
  fx.audit(t, { userId: actor.user.id, action: 'order.gift_receipt', orderId, amount: o.total, message: `#${o.no} hediye fişi yazdırıldı` });
  return iadeEdilen;
}
