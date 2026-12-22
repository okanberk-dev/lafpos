import type { OrderDTO } from './types';

/**
 * Hediye fişi (KP-36; M-K8): satış fişinin fiyatsız nüshası. Yalnız mağaza kasasında (`magazaSatis` eki), kasada satılıp
 * kapanmış ve üstünde satılmış ürün kalan satışa basılır; online ve paket siparişinin fişi kasadan iade edilmez, hediye fişi de
 * yok. Ekranlar düğmeyi, sunucu ucu (POST /api/orders/:id/hediye-fisi) bununla açar; düzeni src/lib/print.tsx `HediyeFisi`
 */
export const hediyeFisiOlur = (o: Pick<OrderDTO, 'status' | 'source' | 'extPaid' | 'platform'> & { items: Pick<OrderDTO['items'][number], 'voided'>[] }): boolean =>
  o.status === 'kapali' && o.source === 'pos' && !o.extPaid && !o.platform && o.items.some((i) => !i.voided);
