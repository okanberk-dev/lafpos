import { paraAyarla } from '@shared/money';
import type { BootstrapDTO, DisplayConfigDTO } from '@shared/types';
import { vergiAyarla } from '@shared/vergi';
import { REMOTE } from './remote';

/**
 * Kasa ekranının para biçimi açılış verisinin şube profilinden (KP-5a; shared/money.ts `paraAyarla`). Açılış verisi her
 * gelişinde, ekrana verilmeden önce kurulur (src/lib/boot.ts `fetchBoot`): para gösteren ilk çizim profilin biçimiyle
 * olur, profil değişince (sunucu `settings` konusunu yayar, açılış verisi yenilenir) yeniden kurulur. Profil alanı yoksa
 * Türk lirası. AsilPOS Uzaktan (REMOTE) kurmaz: tek ekran birçok kasaya bakar, kasa başına para birimi KP-11'in işi.
 * Vergi oranı listesi de aynı anda kurulur (KP-6a; shared/vergi.ts): Yönetim › Ürünler'in KDV seçenekleri ve yeni ürünün
 * varsayılan oranı sunucunun kabul ettiği listeyle aynıdır; vergi bölümü yoksa Türkiye'nin listesi
 */
export function paraProfiliniKur(boot: Pick<BootstrapDTO, 'profil'>): void {
  if (REMOTE) return;
  paraAyarla(boot.profil ?? null);
  vergiAyarla(boot.profil ?? null);
}

/**
 * Müşteri ekranının para biçimi (oturumsuz; açılış verisini almaz): `GET /api/public/display-config` yanıtının `para`
 * alanından (yalnız Türk lirasından farklıysa gelir; yoksa Türk lirası). Ekran ayarı her gelişinde, tutar çizilmeden önce
 * kurulur (src/pages/CustomerDisplayPage.tsx). Uzaktan (REMOTE) kurmaz
 */
export function paraEkranProfiliniKur(config: Pick<DisplayConfigDTO, 'para'>): void {
  if (REMOTE) return;
  paraAyarla(config.para ?? null);
}
