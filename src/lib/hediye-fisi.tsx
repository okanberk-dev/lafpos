import type { HediyeFisiDTO } from '@shared/hediye-fisi';
import type { BootstrapDTO } from '@shared/types';
import { post } from './api';
import { HediyeFisi, printNow } from './print';

/** Basılmakta olan hediye fişleri (satış başına) */
const suren = new Map<string, Promise<void>>();

/**
 * Hediye fişini basar (KP-36; M-K8): ödeme sonucu, satış ekranının İşlemler'i ve Siparişler'in kapanan satışı bunu çağırır.
 * Önce sunucuya işlenir (yetki ve denetim kaydı; satış değişmez), fiş dönen satıştan çizilir. Yanıt kapanan satışın dökümüyle
 * aynıdır: başka günün satışında o günün eğitim işareti (`trainingDay`) ve iade edilen adetler (`iadeEdilen`) da gelir. Sunucu
 * kabul etmezse hata fırlar, fiş basılmaz. Aynı satışın fişi yazıcıya gitmeden yinelenen çağrı ikinci fiş basmaz, sürenin
 * sonucunu bekler: çağıran ekranı kilitlemez (yazıcı yanıt vermezken de satış sürer)
 */
export function hediyeFisiBas(boot: BootstrapDTO, orderId: string): Promise<void> {
  const var_ = suren.get(orderId);
  if (var_) return var_;
  const is = bas(boot, orderId).finally(() => suren.delete(orderId));
  suren.set(orderId, is);
  return is;
}

async function bas(boot: BootstrapDTO, orderId: string): Promise<void> {
  const d = await post<HediyeFisiDTO>(`/orders/${orderId}/hediye-fisi`);
  await printNow(<HediyeFisi order={d.order} iadeEdilen={d.iadeEdilen} boot={boot} sizeLabel={(s) => boot.settings.sizeLabels[s as 'M' | 'L'] ?? s} trainingDay={d.trainingDay} />);
}
