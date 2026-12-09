import { paraAyarla } from '@shared/money';
import { type DB, db, type Tx } from '../db/client';
import { kasaProfili } from './profil';

/**
 * Kasa sunucusunun para biçimi şube profilinden (KP-5a; shared/money.ts `paraAyarla`): açılışta (server/index.ts, demoda
 * demo/runtime.ts) ve profil kaydı değişince (server/sync/panel-profil.ts: uygulanınca, gün kapanınca bekleyen
 * uygulanınca, şube değişince). Denetim kaydı, bildirim ve hata metinlerindeki tutar (`tl`) ile adisyon hesabının kesri
 * (`paraKesri`) bunu izler. Profil yoksa (bugünkü her Türkiye kasası) Türk lirası; kurulum bayt bayt aynı çıktıyı verir.
 * AsilPOS Uzaktan ve Merkez (`api/`) bunu hiç çağırmaz
 */
export function paraProfiliniKur(t: Tx | DB = db): void {
  paraAyarla(kasaProfili(t));
}
