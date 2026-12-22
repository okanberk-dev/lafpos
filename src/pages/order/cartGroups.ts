import type { OrderItemDTO } from '@shared/types';
import { type DilAnahtari, t } from '../../lib/dil';

/**
 * Adisyonun kalemleri duruma göre gruplar (bir bakışta okunsun): Gönderilmedi (cihazdaki sepet, ayrı), Ödeme bekliyor
 * (tezgâh satışında "Öde" ile eklendi, ödeme alınınca bara gider), Barda (bar ya da mutfak bekliyor ya da hazırlıyor),
 * Hazır (alınmayı bekliyor), Teslim (servis edildi ya da bara gitmeyen kalem) ve en altta İptal. Sıra hep bu; boş grup
 * çizilmez. Grubun içinde kalemler eklendikleri sırada (en eski üstte).
 */
export type CartGroupKey = 'odeme' | 'barda' | 'hazir' | 'teslim' | 'iptal';

export const CART_GROUP_LABEL: Record<CartGroupKey | 'gonderilmedi', DilAnahtari> = {
  gonderilmedi: 'adisyonGrup.gonderilmedi',
  odeme: 'adisyonGrup.odeme',
  barda: 'adisyonGrup.barda',
  hazir: 'adisyonGrup.hazir',
  teslim: 'adisyonGrup.teslim',
  iptal: 'adisyonGrup.iptal',
};

type GroupItem = Pick<OrderItemDTO, 'voided' | 'stationId' | 'status'> & { held?: boolean };

/** Kalemin grubu: iptal her şeyden önce, sonra ödeme bekleyen; bara gitmeyen kalem (istasyonsuz) doğrudan teslim sayılır */
export function cartGroupOf(i: GroupItem): CartGroupKey {
  if (i.voided) return 'iptal';
  if (i.held) return 'odeme';
  if (!i.stationId) return 'teslim';
  if (i.status === 'hazir') return 'hazir';
  if (i.status === 'servis') return 'teslim';
  return 'barda';
}

const ORDER: CartGroupKey[] = ['odeme', 'barda', 'hazir', 'teslim', 'iptal'];

export function groupCartItems<T extends GroupItem>(items: readonly T[]): { key: CartGroupKey; label: string; items: T[] }[] {
  const by = new Map<CartGroupKey, T[]>();
  for (const i of items) {
    const k = cartGroupOf(i);
    (by.get(k) ?? by.set(k, []).get(k)!).push(i);
  }
  return ORDER.filter((k) => by.has(k)).map((k) => ({ key: k, label: t(CART_GROUP_LABEL[k]), items: by.get(k)! }));
}
