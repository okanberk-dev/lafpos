import type { OzetParasi } from '@shared/kontrol';
import { paraAyari, paraAyarla, paraKesri, paraSimgeOnu, tamBirimMi, tlKesinPlain, tlPlain, VARSAYILAN_PARA } from '@shared/money';
import { vergiAyarla } from '@shared/vergi';
import { type DB, db, type Tx } from '../db/client';
import { kasaProfili } from './profil';
import { ayarOnbelleginiBirak } from './settings';

/**
 * Kasa sunucusunun para biçimi şube profilinden (KP-5a; shared/money.ts `paraAyarla`): açılışta (server/index.ts, demoda
 * demo/runtime.ts) ve profil kaydı değişince (server/sync/panel-profil.ts: uygulanınca, gün kapanınca bekleyen
 * uygulanınca, şube değişince). Denetim kaydı, bildirim ve hata metinlerindeki tutar (`tl`) ile adisyon hesabının kesri
 * (`paraKesri`) bunu izler. Profil yoksa (bugünkü her Türkiye kasası) Türk lirası; kurulum bayt bayt aynı çıktıyı verir.
 * AsilPOS Uzaktan ve Merkez (`api/`) bunu hiç çağırmaz.
 *
 * Vergi oranı listesi de aynı anda kurulur (KP-6a; shared/vergi.ts `vergiAyarla`): ürün yazımının ve panel menüsünün
 * kabul ettiği oranlar, kasanın Uzaktan ürün komutunu doğrulaması. Profilde vergi bölümü yoksa Türkiye'nin listeleri
 */
export function paraProfiliniKur(t: Tx | DB = db): void {
  const profil = kasaProfili(t);
  paraAyarla(profil);
  vergiAyarla(profil);
  // Ayarların profil kapıları da (KP-12; server/lib/settings.ts getSettings)
  ayarOnbelleginiBirak();
}

/**
 * Uzaktan isteğinin kasadaki özeti (server/sync/kontrol.ts `yerelOzet`; reddedilince kasanın denetim kaydına da yazılır)
 * şubenin para birimiyle. Türk lirasında yok: özet bugünkü "400 → 450 ₺" (shared/kontrol.ts `LIRA_OZETI`), bayt bayt
 * aynı. Başka para biriminde profilin yazımı: "KES 5,260 → 5,300"; tam birim olmayan tutar (reddin nedeni çoğu zaman bu)
 * yuvarlanmadan iki ondalıkla ("KES 52.60")
 */
export function ozetParasi(): OzetParasi | undefined {
  if (paraAyari().paraBirimi === VARSAYILAN_PARA.paraBirimi) return undefined;
  return { sayi: (k) => (tamBirimMi(k, paraKesri()) ? tlPlain(k) : tlKesinPlain(k)), yaz: (m) => `${paraSimgeOnu()}${m}` };
}
