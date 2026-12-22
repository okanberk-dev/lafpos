import { Gift } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { errorMessage } from '@/lib/api';
import { useBoot } from '@/lib/boot';
import { useT } from '@/lib/dil';
import { hediyeFisiBas } from '@/lib/hediye-fisi';
import { toast } from '@/lib/toast';

/** Kapanmış satışın fiyatsız hediye fişi (KP-36): ödeme sonucunda ve Siparişler'in kapanan satışında. Gösterme kararı çağıranda */
export function HediyeFisiDugmesi({ orderId, className }: { orderId: string; className?: string }) {
  const t = useT();
  const boot = useBoot();
  const [mesgul, setMesgul] = useState(false);
  const bas = async () => {
    setMesgul(true);
    try {
      await hediyeFisiBas(boot, orderId);
    } catch (e) {
      toast.err(errorMessage(e));
    } finally {
      setMesgul(false);
    }
  };
  return (
    <Button variant="secondary" className={className} icon={<Gift className="size-4" />} loading={mesgul} onClick={() => void bas()}>
      {t('hediyeFisi.yazdir')}
    </Button>
  );
}
