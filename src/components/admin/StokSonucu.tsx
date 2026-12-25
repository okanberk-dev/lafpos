import { confirmDialog } from '@/components/ui/Confirm';
import type { Ceviri } from '@/lib/dil';

const AD_EN_COK = 20;
/** İlk ürünlerin adları, gerisi sayıyla; hepsi denetim kaydındadır */
export function adListesi(t: Ceviri, adlar: string[]): string {
  const ilkler = adlar.slice(0, AD_EN_COK).join(', ');
  return adlar.length > AD_EN_COK ? t('denemeGunu.stok.fazlasi', { liste: ilkler, n: adlar.length - AD_EN_COK }) : ilkler;
}

export interface StokSonucu {
  degisen: number;
  kontrol: string[];
  panelDisi: string[];
}

/** Deneme satışları silindikten sonra (bitirme, gün silme): rafta sayılacak ve panele yazılamayan ürünler; yoksa pencere açılmaz */
export async function stokSonucunuGoster(t: Ceviri, title: string, { degisen = 0, kontrol = [], panelDisi = [] }: Partial<StokSonucu> = {}): Promise<void> {
  if (!kontrol.length && !panelDisi.length) return;
  const body = (
    <div className="space-y-2">
      {kontrol.length > 0 && <p>{t('denemeGunu.stok.metin', { sayi: degisen, liste: adListesi(t, kontrol) })}</p>}
      {panelDisi.length > 0 && <p>{t('denemeGunu.stok.panelDisi', { liste: adListesi(t, panelDisi) })}</p>}
    </div>
  );
  await confirmDialog({ title, body, confirmLabel: t('odemeSonuc.tamam'), cancelLabel: t('ui.kapat'), tone: 'primary' });
}
