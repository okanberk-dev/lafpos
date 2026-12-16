import { paraAyarla } from '@shared/money';
import type { BootstrapDTO, DisplayConfigDTO } from '@shared/types';
import { vergiAyarla } from '@shared/vergi';
import { ekranProfili, REMOTE, storedShop } from './remote';

/**
 * Kasa ekranının para biçimi açılış verisinin şube profilinden (KP-5a; shared/money.ts `paraAyarla`). Açılış verisi her
 * gelişinde, ekrana verilmeden önce kurulur (src/lib/boot.ts `fetchBoot`): para gösteren ilk çizim profilin biçimiyle
 * olur, profil değişince (sunucu `settings` konusunu yayar, açılış verisi yenilenir) yeniden kurulur. Profil alanı yoksa
 * Türk lirası. Vergi oranı listesi de aynı anda kurulur (KP-6a; shared/vergi.ts): Yönetim › Ürünler'in KDV seçenekleri
 * ve yeni ürünün varsayılan oranı sunucunun kabul ettiği listeyle aynıdır; vergi bölümü yoksa Türkiye'nin listesi.
 *
 * AsilPOS Uzaktan'da (REMOTE; KP-11/2) açılış verisi seçili kasanın anlık görüntüsüdür: biçim ve liste o kasanın
 * profilinden, kasa değişince yeni kasanın açılış verisiyle yeniden kurulur; "Tümü"de profil yok sayılır (Türk lirası;
 * src/lib/remote.ts `ekranProfili`). `sube` isteğin gittiği kasa (istek anında tutulur): hızlı geçişte geç dönen önceki
 * kasanın yanıtı (iptal edilen sorgunun sonucu da gelir) yeni kasanın biçimini ezmez, yalnız seçim hâlâ oysa kurulur
 */
export function paraProfiliniKur(boot: Pick<BootstrapDTO, 'profil'>, sube: string | null = storedShop()): void {
  if (REMOTE && sube !== storedShop()) return;
  const profil = ekranProfili(boot.profil, sube);
  paraAyarla(profil);
  vergiAyarla(profil);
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
