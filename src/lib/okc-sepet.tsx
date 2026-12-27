import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { confirmDialog } from '@/components/ui/Confirm';
import { ApiError, errorMessage, post } from './api';
import { withApproval } from './approval';
import { useT } from './dil';
import { toast } from './toast';

/**
 * Cihazdaki sepetin iptali: ödeme penceresi (OkcPanel) ve Yönetim › Yazarkasa POS'taki bekleyen hesaplar aynı yolu kullanır.
 * Önce cihaza sorulur; cihaza ulaşılamazsa yetkili onayıyla sepet AsilPOS'ta iptal sayılır. `iptalEdilen`: süren iptalin
 * sepeti (ikinci dokunuş gitmez)
 */
export function useSepetIptal() {
  const t = useT();
  const qc = useQueryClient();
  const [iptalEdilen, setIptalEdilen] = useState<string | null>(null);

  const iptal = async (id: string, orderId: string) => {
    if (iptalEdilen) return;
    setIptalEdilen(id);
    try {
      await post(`/okc/receipts/${id}/cancel`);
      await qc.invalidateQueries({ queryKey: ['okc'] });
    } catch (e) {
      // İnternet ya da Token kesintisi: sepet cihazdan silinemiyor. Yetkili onayıyla AsilPOS'ta iptal sayılır ki adisyon
      // nakit alınabilsin ve gün kapanabilsin; cihazda yine de ödeme alınırsa yönetici alarm görür
      if (e instanceof ApiError && e.code === 'okc_delete') {
        const ok = await confirmDialog({
          title: t('yazarkasa.iptalSaySoru'),
          body: (
            <>
              <p>{errorMessage(e)}</p>
              <p className="mt-2">{t('yazarkasa.iptalSayMetin')}</p>
            </>
          ),
          confirmLabel: t('yazarkasa.iptalSay'),
        });
        if (!ok) return;
        try {
          const done = await withApproval((pin) => post(`/okc/receipts/${id}/cancel`, { force: true, approverPin: pin }));
          if (done === null) return;
          toast.warn(t('yazarkasa.iptalSayildi'));
          await qc.invalidateQueries({ queryKey: ['okc'] });
          await qc.invalidateQueries({ queryKey: ['order', orderId] });
        } catch (err) {
          toast.err(errorMessage(err));
        }
        return;
      }
      toast.err(errorMessage(e));
    } finally {
      setIptalEdilen(null);
    }
  };
  return { iptal, iptalEdilen };
}
