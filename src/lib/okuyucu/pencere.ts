import { isTopLayer } from '../focus';
import { toast } from '../toast';
import { uyar } from './uyari-sesi';

/**
 * Okutulan kod açık bir pencerenin arkasındaki ekrana mı gelirdi: öyleyse o ekranda bir şey değişmez, uyarı sesi ve `metin`
 * çıkar. `alan`: ekranın kod kutusu (penceredeyse o pencere arkada sayılmaz, üstüne açılan sayılır)
 */
export function pencereArkasinda(alan: Element | null, metin: string): boolean {
  if (!alan || isTopLayer(alan)) return false;
  uyar();
  toast.warn(metin);
  return true;
}
