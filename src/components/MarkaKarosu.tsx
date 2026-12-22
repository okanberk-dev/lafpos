import { varsayilanProfilMi } from '@shared/profil';
import { useSiteBagli } from '@/lib/boot';
import { DEMO } from '@/lib/demo';
import { useProfil } from '@/lib/profilKapisi';
import { AsilPosKaro } from './AsilPosLogo';
import { LafTile } from './LafMark';

/**
 * Kasanın kendi marka karosu (ray, telefonun üst şeridi, yönetim, Yardım; M-K3): siteye bağlı kasada işletmenin L'Af
 * karosu, sitesiz kasada (mağaza, yurt dışı, satılan kasa) ürünün AsilPOS karosu. Kural açılış ekranı ve simgelerinkiyle
 * aynı (KS32); boyları eş, yer değiştirince kayma yok. Tarayıcı demosu siteye bağlanmaz ama örneği L'Affogato kafesidir:
 * orada karo mağaza örneğinde değişir. Oturumsuz ekranlar `sitesizSayfa`'ya bakar (src/lib/kimlik.ts)
 */
export function MarkaKarosu({ size, className }: { size?: 'sm' | 'md' | 'lg' | 'xl'; className?: string }) {
  const site = useSiteBagli();
  const profil = useProfil();
  const kafeDemosu = DEMO && (!profil || varsayilanProfilMi(profil));
  return site || kafeDemosu ? <LafTile size={size} className={className} /> : <AsilPosKaro size={size} className={className} />;
}
