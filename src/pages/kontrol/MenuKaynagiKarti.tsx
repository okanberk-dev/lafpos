import { useState } from 'react';
import type { KontrolDurumu } from '@shared/kontrol';
import { Button } from '@/components/ui/Button';
import { confirmDialog } from '@/components/ui/Confirm';
import { Card } from '@/components/ui/misc';
import { errorMessage } from '@/lib/api';
import { cn } from '@/lib/cn';
import { useT } from '@/lib/dil';
import { toast } from '@/lib/toast';
import { NEDEN, NOT, type SekmeProps } from './ortak';

/**
 * Menünün Asil yönetim panelinden alınması (GEÇ-OTO, `menu.panel`): kasadaki "Menüyü panelden almayı dene" ve "Menüyü
 * tamamen panelden al" düğmelerinin uzaktaki hâli. Yalnız kasa geçiş dönemindeyken (`karma`) ve kasa işlemi biliyorsa
 * görünür (çağıran `menuPanelNedeni` ile karar verir). Sonuç (engel sayısı, geçildi, gün açık, yedek yok) Geçmiş'te
 */
export function MenuKaynagiKarti({ menu, nedenler, gonder }: { menu: NonNullable<KontrolDurumu['menu']>; nedenler: { dene: string | null; gec: string | null }; gonder: SekmeProps['gonder'] }) {
  const [bekle, setBekle] = useState<'dene' | 'gec' | null>(null);
  const t = useT();
  // Kasadaki düğmelerin adları (Türkçede shared/terimler.ts `MENU_GECIS_ADLARI` ile aynı)
  const ad = { dene: t('kontrol.menuAdi.dene'), gec: t('kontrol.menuAdi.gec'), geri: t('kontrol.menuAdi.geri') };

  const gonderIstek = async (islem: 'dene' | 'gec') => {
    if (bekle || (islem === 'dene' ? nedenler.dene : nedenler.gec)) return;
    if (islem === 'gec') {
      const ok = await confirmDialog({
        title: t('kontrol.menuKaynagi.onay'),
        body: t('kontrol.menuKaynagi.onayMetni', { geri: ad.geri }),
        confirmLabel: ad.gec,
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
      ? t('kontrol.menuKaynagi.karma')
      : menu.kilit
        ? t('kontrol.menuKaynagi.kilit')
        : t('kontrol.menuKaynagi.panel');

  return (
    <Card
      title={t('kontrol.menuKaynagi.baslik')}
      subtitle={durum}
      actions={
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" disabled={!!nedenler.dene || bekle !== null} title={nedenler.dene ?? undefined} loading={bekle === 'dene'} onClick={() => void gonderIstek('dene')}>
            {ad.dene}
          </Button>
          <Button variant="primary" disabled={!!nedenler.gec || bekle !== null} title={nedenler.gec ?? undefined} loading={bekle === 'gec'} onClick={() => void gonderIstek('gec')}>
            {ad.gec}
          </Button>
        </div>
      }
    >
      {(nedenler.dene ?? nedenler.gec) && <p className={cn('border-b border-[var(--admin-divider)] px-5 py-2.5', NEDEN)}>{nedenler.dene ?? nedenler.gec}</p>}
      <p className={cn('px-5 py-3', NOT)}>
        {t('kontrol.menuKaynagi.not', { dene: ad.dene })}
      </p>
    </Card>
  );
}
