import { useState } from 'react';
import { DIL_ADI, DILLER } from '@shared/dil';
import { errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { cn } from '@/lib/cn';
import { type Dil, dilOku, girisDiliniSec, useDil, useDilDegeri, useT } from '@/lib/dil';
import { DEMO } from '@/lib/demo';
import { toast } from '@/lib/toast';
import { Segmented } from './ui/Field';

/**
 * Seçimin yazıldığı yer: giriş ekranı (bu cihazın), oturumdaki kişinin hesabı (AsilPOS Uzaktan'da üyenin hesabı: Hesabım) ya
 * da bu cihazın dili
 */
export type DilHedefi = 'giris' | 'kisi' | 'cihaz';

/**
 * Arayüz dili: "TR | EN" segmenti (giriş ekranı ve Araçlar çekmecesi). Hedef verilmezse oturum açıkken kişinin hesabı,
 * yokken giriş ekranıdır; tarayıcı demosunda ziyaretçi roller arasında gezer, seçim cihazda kalır. Seçim anında uygulanır,
 * sayfa yenilenmez. Her seçenek kendi dilinde okunur (ekran okuyucu "TR Türkçe", "EN English") ve fareyle de en az 44 px
 * (kasa ekranı dokunmatik de olabilir)
 */
export function DilSecimi({ className, odakBirak, hedef: verilen }: { className?: string; odakBirak?: boolean; hedef?: DilHedefi }) {
  const t = useT();
  const ekran = useDilDegeri();
  const setDil = useDil((s) => s.setDil);
  const me = useAuth((s) => s.me);
  const dilSec = useAuth((s) => s.dilSec);
  // Cihazın dili ekranınkinden ayrıdır: kendi dili olan kişi cihazınkini değiştirince ekranı değişmez
  const [cihaz, setCihaz] = useState(dilOku);
  const hedef: DilHedefi = verilen ?? (!me ? 'giris' : DEMO && !me.dil ? 'cihaz' : 'kisi');
  const sec = (d: Dil) => {
    if (hedef === 'giris') girisDiliniSec(d);
    else if (hedef === 'kisi') void dilSec(d).catch((e) => toast.err(errorMessage(e)));
    else {
      setDil(d);
      setCihaz(d);
    }
    // Giriş ekranında: seçilen düğme odakta kalmasın, klavyedeki Enter PIN'i göndersin (LoginPage)
    if (odakBirak && document.activeElement instanceof HTMLElement) document.activeElement.blur();
  };
  return (
    <Segmented<Dil>
      label={t(verilen === 'cihaz' ? 'dil.cihaz' : 'dil.etiket')}
      value={verilen === 'cihaz' ? cihaz : ekran}
      onChange={sec}
      className={cn('[&>button]:min-h-11 [&>button]:min-w-11', className)}
      options={DILLER.map((d) => ({
        value: d,
        label: (
          <>
            {d.toUpperCase()}
            <span lang={d} className="sr-only">
              {' '}
              {DIL_ADI[d]}
            </span>
          </>
        ),
      }))}
    />
  );
}
