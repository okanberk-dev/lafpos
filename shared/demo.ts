/** Tarayıcı demosu (Uzaktan'ın `/demo` yolu): arayüzle demo çalışma zamanı (demo/runtime.ts) arasındaki sözleşme */

/** Demoda girilebilen örnek personel. PIN ekranda görünmez; rol seçilince demo kendisi girer */
export interface DemoUser {
  role: string;
  name: string;
  color: string;
  pin: string;
}

/** Demonun çeşidi (KP-25a): kafe (profilsiz Türkiye kafesi) ya da mağaza (perakende profilli, İngilizce; demo/magaza-senaryosu.ts) */
export type DemoCesidi = 'kafe' | 'magaza';

export const DEMO_CESITLERI: readonly DemoCesidi[] = ['kafe', 'magaza'];

export interface DemoServer {
  /** Bu sekmede açık çeşit; her çeşidin verisi ayrı saklanır */
  cesit: DemoCesidi;
  users: DemoUser[];
  /** Veri tarayıcıda kalıcı mı (özel pencerede IndexedDB yoksa yalnız bu sekmede) */
  persistent: boolean;
  /** Demo verisini siler; sayfa yeniden yüklenince ilk günden başlar */
  reset: () => Promise<void>;
  /** Çeşidi değiştirir (iki çeşidin verisi de kalır); ardından sayfa yeniden yüklenir, bütün sekmeler o çeşitle açılır */
  cesitSec: (cesit: DemoCesidi) => Promise<void>;
}
