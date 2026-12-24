import { kasadaEkAcik } from '../lib/profil-kapisi';
import { printerAddress } from '../lib/escpos';
import { getSettings, getSyncState, setSyncState } from '../lib/settings';
import { etiketYaziciAdlari, pickReceiptPrinter, PRINTERS_KEY, type WinPrinter, YAZICI_YANIT_KEY } from '../lib/yazici';

/**
 * Bu kasanın fiş yazıcısı: kasa betiğinin bildirdiği liste, yönetimden yapılan seçim ve etiket yazıcısı koruması tek yerde
 * (seçim kuralları lib/yazici.ts, saf). Yazıcıya bakan her uç buradan okur, hepsi aynı cevabı verir.
 *
 * Tarayıcıdan basılan fiş Windows'un varsayılan yazıcısına gider; onu kasa betiği, sunucunun yanıtıyla yalnız kasa penceresi
 * açılırken ya da yazıcı listesi değişince ayarlar. Betiğe son söylenen yazıcı artık etiket yazıcısı sayılıyorsa varsayılan
 * hâlâ odur: `yenidenAc` doğru olur, kasa penceresi yeniden açılana dek kendiliğinden fiş basılmaz. Fiş doğrudan ağdaki
 * yazıcıya gidiyorsa Windows'un varsayılanı önemsizdir. Etiket basımı kapalı kasada (her kafe) küme boştur, yanıt saklanmaz
 */
export function fisYazicisi() {
  const seen = getSyncState<{ at: number; printers: WinPrinter[] }>(PRINTERS_KEY);
  const printers = seen?.printers ?? [];
  const { receiptPrinter: chosen, receiptDirect } = getSettings();
  const etiketAcik = kasadaEkAcik('magazaEtiket');
  const etiketAdlari = etiketYaziciAdlari(printers, etiketAcik);
  const pick = pickReceiptPrinter(printers, chosen, etiketAdlari);
  const address = printerAddress(printers.find((p) => p.name === pick.name)?.port);
  const yanit = etiketAdlari.size ? (getSyncState<{ name: string }>(YAZICI_YANIT_KEY)?.name ?? null) : null;
  const yenidenAc = !!pick.name && !!yanit && yanit !== pick.name && etiketAdlari.has(yanit) && !(receiptDirect && address);
  return { reportedAt: seen?.at ?? null, printers, chosen, pick, address, etiketAcik, etiketAdlari, yenidenAc };
}

/**
 * Betiğe söylenen yazıcıyı saklar (yalnız etiket basımı açıkken). Betik ancak listesinde gördüğü yazıcıyı varsayılan yapar:
 * bu bildirimde olmayan (henüz bağlanmamış ağ yazıcısı, boş liste) ya da seçilemeyen yazıcı son söyleneni değiştirmez
 */
export function yaziciYanitiniSakla(name: string | null, reported: readonly WinPrinter[]) {
  if (!name || !kasadaEkAcik('magazaEtiket') || !reported.some((p) => p.name === name)) return;
  if (getSyncState<{ name: string }>(YAZICI_YANIT_KEY)?.name !== name) setSyncState(YAZICI_YANIT_KEY, { name });
}
