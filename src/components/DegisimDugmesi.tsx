import { ArrowRightLeft } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { Button } from '@/components/ui/Button';
import { errorMessage } from '@/lib/api';
import { useCan } from '@/lib/auth';
import { useBoot } from '@/lib/boot';
import { openCounterSale } from '@/lib/counter';
import { useT } from '@/lib/dil';
import { degisimDurumu } from '@/lib/nav';
import { useEk } from '@/lib/profilKapisi';
import { REMOTE } from '@/lib/remote';
import { toast } from '@/lib/toast';

/**
 * Biten iadenin ardından değişimin satışı (yalnız mağaza): boş satış açar, geri verilen tutarı ve yolunu yalnız adres
 * durumunda taşır (satış ekranı bilgi satırı olarak yazar). İki kayıt arasında bağ yoktur, tutar değişmez: yeni ürünün tam
 * fiyatı alınır. `yerine`: tarayıcının Geri'si bitmiş iadeyi açmasın
 */
export function DegisimDugmesi({ tutar, yollar, ikincil, yerine, className }: { tutar: number; yollar: string[]; ikincil?: boolean; yerine?: boolean; className?: string }) {
  const t = useT();
  const can = useCan();
  const gunAcik = !!useBoot().day;
  const magaza = useEk('magazaSatis');
  const navigate = useNavigate();
  const [mesgul, setMesgul] = useState(false);
  if (REMOTE || !magaza || !gunAcik || !can('siparis.al')) return null;
  const ac = async () => {
    setMesgul(true);
    try {
      const o = await openCounterSale();
      navigate(`/adisyon/${o.id}`, { replace: yerine, state: degisimDurumu(tutar, yollar) });
    } catch (e) {
      toast.err(errorMessage(e));
      setMesgul(false);
    }
  };
  return (
    <Button variant={ikincil ? 'secondary' : 'primary'} className={className} icon={<ArrowRightLeft className="size-4" />} loading={mesgul} onClick={() => void ac()}>
      {t('degisim.yeniSatis')}
    </Button>
  );
}
