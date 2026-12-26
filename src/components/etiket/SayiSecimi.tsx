import { useEffect } from 'react';
import { KOPYA_EN_COK } from '@shared/etiket';
import type { EtiketSayilariDTO } from '@shared/etiket-ekrani';
import { Segmented } from '@/components/ui/Field';
import { errorMessage, post } from '@/lib/api';
import { doldurulacaklar, etiketSayiModu, etiketSayilariKoy, type SayiModu, stokSayilariniUnut, useEtiketListesi } from '@/lib/etiket-listesi';
import { toast } from '@/lib/toast';
import { useEtiketT } from './metin';

/**
 * "Her üründen" kaç etiket: 1, satış alanındaki adet kadar ya da (liste bir belgeden geldiyse) gelen adet kadar. Yalnız stoğu
 * görebilen kişiye çizilir (`acik`, sunucu söyler); adetler seçilince sunucudan gelir, satıra bir kez yazılır, elle yazılan
 * ezilmez. Adedi 1'e düşen ya da kısılan ürünler burada sayısıyla, satırında nedeniyle yazar
 */
export function SayiSecimi({ acik }: { acik: boolean }) {
  const t = useEtiketT();
  const { mod, satirlar } = useEtiketListesi();
  const sorulacak = doldurulacaklar({ mod, satirlar });
  const anahtar = acik ? sorulacak.join(' ') : '';
  useEffect(() => {
    if (!anahtar) return;
    let birakildi = false;
    post<EtiketSayilariDTO>('/etiket/sayilar', { productIds: sorulacak }).then(
      (r) => {
        if (!birakildi) etiketSayilariKoy(r.sayilar);
      },
      (e) => {
        if (birakildi) return;
        etiketSayiModu(undefined);
        toast.err(`${t('etiket.sayi.alinamadi')}. ${errorMessage(e)}`);
      },
    );
    return () => {
      birakildi = true;
    };
  }, [anahtar]);
  // Kişinin yetkisi ya da şubenin stoğu bu arada kapandı
  useEffect(() => {
    if (acik) return;
    if (mod) toast.warn(t('etiket.sayi.kapandi'));
    stokSayilariniUnut();
  }, [acik, mod]);
  if (!acik) return null;

  const say = (kosul: (s: (typeof satirlar)[number]) => boolean) => satirlar.filter(kosul).length;
  const birer = mod === 'raf' ? say((s) => !!s.dolu?.not && s.dolu.not !== 'cok') : 0;
  const sinirli = say((s) => s.dolu?.not === 'cok');
  const elle = mod ? say((s) => !!s.elle) : 0;
  const secenekler = (['bir', 'raf', 'gelen'] as const).filter((v) => v !== 'gelen' || satirlar.some((s) => s.gelen));
  return (
    <div data-etiket-sayi className="space-y-2 px-3 pt-4 sm:px-5">
      <p className="text-[13px] font-medium">{t('etiket.sayi.soru')}</p>
      <Segmented<'bir' | SayiModu> wrap value={mod ?? 'bir'} onChange={(v) => etiketSayiModu(v === 'bir' ? undefined : v)} options={secenekler.map((value) => ({ value, label: t(`etiket.sayi.${value}`) }))} label={t('etiket.sayi.soru')} />
      <div role="status" className="space-y-1 text-[13px] text-muted empty:hidden">
        {anahtar && <p>{t('etiket.sayi.aliniyor')}</p>}
        {birer > 0 && <p>{t('etiket.sayi.birer', { n: birer })}</p>}
        {sinirli > 0 && <p>{t('etiket.sayi.sinirli', { n: sinirli, m: KOPYA_EN_COK })}</p>}
        {elle > 0 && <p>{t('etiket.sayi.elle', { n: elle })}</p>}
      </div>
    </div>
  );
}
