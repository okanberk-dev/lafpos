import type { ClosedOrderDetailDTO } from '@shared/history';
import type { BootstrapDTO } from '@shared/types';
import { post } from './api';
import { HediyeFisi, printNow } from './print';

/**
 * Hediye fişini basar (KP-36; M-K8): ödeme sonucu, satış ekranının İşlemler'i ve Siparişler'in kapanan satışı bunu çağırır.
 * Önce sunucuya işlenir (yetki ve denetim kaydı; satış değişmez), fiş dönen satıştan çizilir. Yanıt kapanan satışın dökümüyle
 * aynıdır: başka günün satışında o günün eğitim işareti (`trainingDay`) da gelir. Sunucu kabul etmezse hata fırlar, fiş basılmaz
 */
export async function hediyeFisiBas(boot: BootstrapDTO, orderId: string): Promise<void> {
  const d = await post<ClosedOrderDetailDTO>(`/orders/${orderId}/hediye-fisi`);
  await printNow(<HediyeFisi order={d.order} boot={boot} sizeLabel={(s) => boot.settings.sizeLabels[s as 'M' | 'L'] ?? s} trainingDay={d.trainingDay} />);
}
