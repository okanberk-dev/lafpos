import { errorMessage, post } from './api';
import { t } from './dil';
import { toast } from './toast';

/**
 * "Teslim edildi": hazır kalemler servise geçer, sipariş çağrı ekranından ve bar ekranının Hazır sekmesinden hemen
 * düşer, hazırdan teslime süresi yazılır. Onay penceresi yok; bildirimdeki "Geri al" aynı kalemleri hazıra döndürür
 * (hazır olduğu an korunur, hazır uyarısı yinelenmez). `name` bildirimin öznesi ("No 34", "Masa 12").
 */
export async function deliverItems(itemIds: string[], name: string, refresh: () => unknown): Promise<boolean> {
  if (!itemIds.length) return false;
  try {
    await post('/kitchen/status', { itemIds, status: 'servis' });
  } catch (e) {
    toast.err(errorMessage(e));
    return false;
  }
  void refresh();
  toast.ok(t('hazirSerit.bildirim', { ad: name }), {
    action: {
      label: t('siparis.geriAl'),
      run: () =>
        void post('/kitchen/status', { itemIds, status: 'hazir' }).then(
          () => void refresh(),
          (e) => toast.err(errorMessage(e)),
        ),
    },
  });
  return true;
}
