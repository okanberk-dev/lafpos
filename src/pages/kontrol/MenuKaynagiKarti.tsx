import { useState } from 'react';
import type { KontrolDurumu } from '@shared/kontrol';
import { Button } from '@/components/ui/Button';
import { confirmDialog } from '@/components/ui/Confirm';
import { Card } from '@/components/ui/misc';
import { errorMessage } from '@/lib/api';
import { cn } from '@/lib/cn';
import { toast } from '@/lib/toast';
import { NEDEN, NOT, type SekmeProps } from './ortak';
import { MENU_PANEL_ADLARI } from './yardimci';

/**
 * Menünün Asil yönetim panelinden alınması (GEÇ-OTO, `menu.panel`): kasadaki "Menüyü panelden almayı dene" ve "Menüyü
 * tamamen panelden al" düğmelerinin uzaktaki hâli. Yalnız kasa geçiş dönemindeyken (`karma`) ve kasa işlemi biliyorsa
 * görünür (çağıran `menuPanelNedeni` ile karar verir). Sonuç (engel sayısı, geçildi, gün açık, yedek yok) Geçmiş'te
 */
export function MenuKaynagiKarti({ menu, nedenler, gonder }: { menu: NonNullable<KontrolDurumu['menu']>; nedenler: { dene: string | null; gec: string | null }; gonder: SekmeProps['gonder'] }) {
  const [bekle, setBekle] = useState<'dene' | 'gec' | null>(null);

  const gonderIstek = async (islem: 'dene' | 'gec') => {
    if (bekle || (islem === 'dene' ? nedenler.dene : nedenler.gec)) return;
    if (islem === 'gec') {
      const ok = await confirmDialog({
        title: 'Menü tamamen panelden alınsın mı',
        body: `Kasa en geç 5 dakikada raporu yeniden çıkarır. Engel yoksa önce yedek alır, sitedeki ürünleri panele bağlar; satırlar, adisyonlar ve Z raporu değişmez. Engel varsa ya da kasada gün açıldıysa geçmez, nedeni Geçmiş’te yazar. Geri dönmek için kasada “${MENU_PANEL_ADLARI.geri}”`,
        confirmLabel: MENU_PANEL_ADLARI.gec,
        tone: 'primary',
      });
      if (!ok) return;
    }
    setBekle(islem);
    try {
      await gonder({ tur: 'menu.panel', veri: { islem } });
    } catch (e) {
      toast.err(errorMessage(e));
    } finally {
      setBekle(null);
    }
  };

  const durum =
    menu.istenen !== 'panel'
      ? 'Geçiş dönemi: sitedeki ürünler ve panelden eklenenler birlikte geliyor'
      : menu.kilit
        ? 'Panel menünün tamamını göndermek istiyor; kasada menü yeniden siteden alındığı için kasa kendiliğinden geçmez'
        : 'Panel menünün tamamını göndermek istiyor; gün kapalıyken engel yoksa kasa kendisi geçer';

  return (
    <Card
      title="Menünün kaynağı"
      subtitle={durum}
      actions={
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" disabled={!!nedenler.dene || bekle !== null} title={nedenler.dene ?? undefined} loading={bekle === 'dene'} onClick={() => void gonderIstek('dene')}>
            {MENU_PANEL_ADLARI.dene}
          </Button>
          <Button variant="primary" disabled={!!nedenler.gec || bekle !== null} title={nedenler.gec ?? undefined} loading={bekle === 'gec'} onClick={() => void gonderIstek('gec')}>
            {MENU_PANEL_ADLARI.gec}
          </Button>
        </div>
      }
    >
      {(nedenler.dene ?? nedenler.gec) && <p className={cn('border-b border-[var(--admin-divider)] px-5 py-2.5', NEDEN)}>{nedenler.dene ?? nedenler.gec}</p>}
      <p className={cn('px-5 py-3', NOT)}>
        “{MENU_PANEL_ADLARI.dene}” hiçbir şeyi değiştirmez: kasa panelle karşılaştırıp raporu Asil yönetim paneline gönderir. Kasa bu raporu geçiş döneminde kendisi de günde en az bir kez çıkarır.
      </p>
    </Card>
  );
}
