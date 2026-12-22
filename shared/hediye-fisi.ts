import type { ClosedOrderDetailDTO } from './history';
import type { OrderDTO } from './types';

/** Kalem başına sonraki günlerde iade edilen adet (iade belgeleri). Aynı günün iadesi kalemi iptal eder ya da böler, burada yer almaz */
export type IadeEdilenAdet = Record<string, number>;

/** Hediye fişinin yanıtı: kapanan satışın dökümü; satışın sonraki günlerde iadesi varsa iade edilen adetler (yoksa alan gelmez) */
export interface HediyeFisiDTO extends ClosedOrderDetailDTO {
  iadeEdilen?: IadeEdilenAdet;
}

/** Hediye fişinin satırları: iptal edilmemiş kalemler, iade edilen adet düşülmüş; hepsi iade edilen kalem yazılmaz */
export const hediyeFisiKalemleri = <K extends Pick<OrderDTO['items'][number], 'id' | 'qty' | 'voided'>>(items: K[], iadeEdilen: IadeEdilenAdet = {}): K[] =>
  items.filter((i) => !i.voided).map((i) => (iadeEdilen[i.id] ? { ...i, qty: i.qty - iadeEdilen[i.id]! } : i)).filter((i) => i.qty > 0);

/**
 * Hediye fişi (KP-36; M-K8): satış fişinin fiyatsız nüshası. Yalnız mağaza kasasında (`magazaSatis` eki), kasada satılıp
 * kapanmış ve üstünde satılmış ürün kalan satışa basılır; online ve paket siparişinin fişi kasadan iade edilmez, hediye fişi de
 * yok. Ekranlar düğmeyi bununla açar; sonraki günlerin iadesini satış taşımaz, ona sunucu ucu (POST
 * /api/orders/:id/hediye-fisi) bakar: ürünü kalmayan satışa basılmaz. Düzeni src/lib/print.tsx `HediyeFisi`
 */
export const hediyeFisiOlur = (o: Pick<OrderDTO, 'status' | 'source' | 'extPaid' | 'platform'> & { items: Pick<OrderDTO['items'][number], 'voided'>[] }): boolean =>
  o.status === 'kapali' && o.source === 'pos' && !o.extPaid && !o.platform && o.items.some((i) => !i.voided);
