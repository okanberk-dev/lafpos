import { cevir, type Dil, VARSAYILAN_DIL } from '@shared/dil';
import { ORDER_TYPE_LABEL } from '@shared/labels';
import type { OpenCheckDTO } from '@shared/types';

/** Gün sonunu gerçekten tutan satışlar: mağazanın boş satışını sunucu gün kapanırken kendisi kapatır */
export const gunSonunuTutan = (orders: OpenCheckDTO[]): OpenCheckDTO[] => orders.filter((o) => !o.kendiKapanir);

/**
 * Listede adisyonun adı. Türkçede sunucunun yazdığı ad olduğu gibi ("Masa 3", "Tezgâh", "Paket · Ayşe"). Öbür dillerde
 * sunucunun Türkçe tür adı (server/services/adisyon-adi.ts `labelOf`: ORDER_TYPE_LABEL, numaratörde "Masa 12") dilin
 * karşılığına döner; mağazanın tezgâh satışı "Satış" (KP-15a'nın adı). Masa adı, platform ve müşteri adı veridir
 */
export function acikSatisEtiketi(o: Pick<OpenCheckDTO, 'label' | 'type'>, dil: Dil, magaza: boolean): string {
  if (dil === VARSAYILAN_DIL) return o.label;
  const tur = ORDER_TYPE_LABEL[o.type];
  const ad = magaza && o.type === 'tezgah' ? cevir(dil, 'acikSatis.satis') : cevir(dil, `acikSatis.tur.${o.type}`);
  if (o.label === tur) return ad;
  if (o.label.startsWith(`${tur} · `)) return `${ad} · ${o.label.slice(tur.length + 3)}`;
  const masa = /^Masa (.+)$/.exec(o.label);
  return masa ? cevir(dil, 'acikSatis.masaNo', { no: masa[1] }) : o.label;
}
