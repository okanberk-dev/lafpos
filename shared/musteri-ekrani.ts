import { cevir } from './dil';
import { fisDili, type SubeProfili } from './profil';
import type { CustomerDisplaySettings } from './types';

/**
 * Müşteri ekranının ortak kuralları (0.97.0): kafenin tescilli sloganı ve siteye bağlı olmayan kasanın ilk karşılaması.
 */

/** L'Affogato'nun sloganı: müşteri ekranının varsayılan alt yazısı, yalnız siteye bağlı kasada görünür */
export const KAFE_SLOGANI = 'Drink it. Eat the cup.';

/** Ekranda görünen alt yazı: siteye bağlı olmayan kasada kafenin sloganı (eski varsayılan) yazılmaz; kendi yazılan kalır */
export const gorunenAltYazi = (altYazi: string, siteBagli: boolean): string => (!siteBagli && altYazi.trim() === KAFE_SLOGANI ? '' : altYazi);

/** "AsilPOS karşılamasına dön"ün yazdığı alanlar */
export type IlkKarsilama = Pick<CustomerDisplaySettings, 'theme' | 'welcomeTitle' | 'welcomeSubtitle' | 'thanksTitle'>;

/**
 * Siteye bağlı olmayan kasanın ilk karşılaması, şubenin dilinde: başlık, boş alt yazı, teşekkür ve açık tema. İngilizce
 * mağazanın kurulum metinleri (server/sync/sitesiz-kurulum.ts `onAyarMetinleri`) ve Yönetim › Müşteri ekranı'nın "AsilPOS
 * karşılamasına dön" düğmesi aynı değerleri yazar
 */
export function ilkKarsilama(profil: SubeProfili | null | undefined): IlkKarsilama {
  const dil = fisDili(profil);
  const magaza = profil?.isTuru === 'perakende';
  return {
    theme: 'porselen',
    welcomeTitle: cevir(dil, 'musteriEkrani.hosGeldiniz'),
    welcomeSubtitle: '',
    thanksTitle: magaza && dil === 'en' ? 'Thank you for shopping with us' : cevir(dil, 'musteriEkrani.tesekkurler'),
  };
}
