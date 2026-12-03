import { env } from '../env';
import { Effects } from '../lib/effects';
import { KIMLIK_AYARLARI, kimlikKosulu, type PanelKimligi, setPanelKimligi } from '../lib/settings';
import { kasaSubesi } from '../lib/sube';

/**
 * İşletme ve şube kimliği tek yerden (TUT-1 PR-4; docs/03-ENTEGRASYON.md §4b "Kimlik"): Asil yönetim panelinin bağlantı
 * yanıtındaki `kimlik: { isletme, adres, telefon, fisUst, fisAlt }` okunur ve `sync_state`'te (`panel.kimlik`) saklanır;
 * yeni istek yok (10 dakikalık bağlantı sorusu). Değerler kasanın yerel ayarının üstüne biner (server/lib/settings.ts
 * `panelKimligi`), yerel değer silinmez: panel alanı göndermeyi bırakınca ya da bağlantı kaldırılınca yerel değer geri
 * gelir. Gün kapanışını beklemez (yalnız fişte ve ekranda görünen yazı). Boş ya da metin olmayan alan "panel bilmiyor".
 *
 * Geçerli yanıtta `kimlik` hiç yoksa (eski panel ya da panel kimliği kaldırdı) saklanan silinir. Geçersiz yanıt
 * (`ok: true` değil) bir şey değiştirmez.
 */

/** Panel alanı → kasa ayarı ve en çok uzunluk (Yönetim › Ayarlar'daki sınırlar) */
const ALANLAR: Record<string, [ (typeof KIMLIK_AYARLARI)[number], number ]> = {
  isletme: ['businessName', 60],
  adres: ['businessAddress', 200],
  telefon: ['businessPhone', 30],
  fisUst: ['receiptHeader', 300],
  fisAlt: ['receiptFooter', 300],
};

/** Yanıtın `kimlik` bölümü (saf). undefined: yanıt geçersiz (saklanan kalır); null: panel kimlik göndermiyor */
export function kimlikOku(json: unknown): PanelKimligi | null | undefined {
  if (!json || typeof json !== 'object' || (json as { ok?: unknown }).ok !== true) return undefined;
  const k = (json as { kimlik?: unknown }).kimlik;
  if (!k || typeof k !== 'object' || Array.isArray(k)) return null;
  const out: PanelKimligi = {};
  for (const [alan, [ayar, max]] of Object.entries(ALANLAR)) {
    const v = (k as Record<string, unknown>)[alan];
    // Denetim karakterleri düşer (fişe ve bildirime gider); satır sonu yalnız fiş üstü ve altında kalır
    const temiz = typeof v === 'string' ? v.replace(ayar === 'receiptHeader' || ayar === 'receiptFooter' ? /[\u0000-\u0009\u000b-\u001f\u007f]/g : /[\u0000-\u001f\u007f]/g, '').trim().slice(0, max) : '';
    if (temiz) out[ayar] = temiz;
  }
  return Object.keys(out).length ? out : null;
}

/**
 * Bağlantı yanıtından saklar. Değiştiyse açık ekranlar ayarları yeniden alsın diye `settings` konusu yayılır (fiş ve
 * başlıktaki ad hemen değişir)
 */
export function kimlikHaber(json: unknown, now = Date.now()): void {
  const yeni = kimlikOku(json);
  if (yeni === undefined) return;
  if (!setPanelKimligi(yeni, now)) return;
  const fx = new Effects();
  fx.emit({ topic: 'settings', kind: 'settings.updated' });
  fx.flush();
}

/** Bağlantı kurulu değilse (kaldırıldıysa) saklanan kimlik binmez: eski değer süresiz kalmasın */
kimlikKosulu(() => !!env.lafmaliyetUrl && env.lafmaliyetToken.length >= 32 && !!kasaSubesi());
