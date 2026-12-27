import { useEffect } from 'react';
import { useCan } from './auth';
import { canliMetin } from './kafe-dil';
import { onLive } from './live';
import { toast } from './toast';

/**
 * Kasa adresi değişen Pavo'yu yeni adresinde buldu (`okc.adres`): ödeme alan ya da ayarları yöneten kişi hangi ekrandaysa
 * görür. Satış cihaza ulaşmadığı için gitmemişti, kendiliğinden yeniden gönderilmez: kasiyer yeniden gönderir
 */
export function usePavoAdresBildirimi() {
  const can = useCan();
  const gorur = can('odeme.al') || can('ayar.yonet');
  useEffect(() => {
    if (!gorur) return;
    return onLive((e) => {
      if (e.topic === 'okc' && e.kind === 'okc.adres' && e.message) toast.ok(canliMetin(e.message));
    });
  }, [gorur]);
}
