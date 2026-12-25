import type { Dil } from './dil/index.js';
import { etkinMagaza, kisaTarihYaz, kisiSozu, sunucuMetni, uyariCevirisi } from './sunucu-metni.js';

/** Günün satırındaki kısa tarih ("2 Kas Pzt" → "Mon, 2 Nov") ve ondalık virgül ("4,5%" → "4.5%"); satırda kişinin yazdığı metin yok */
const bicimle = (metin: string) => kisaTarihYaz(metin).replace(/(\d),(\d)%/g, '$1.$2%');

/**
 * Günün dikkat isteyen satırları (server/services/reports.ts `anomalies`) ekranın dilinde. Sunucu satırı Türkçe biçimle
 * yazar ("%4,5", "(2 Kas Pzt)") ve yanıt değişmez: İngilizcede cümle sözlükten (`sunucu.anomali.`), kısa tarih ve ondalık
 * virgül burada çevrilir; Türkçede ve bilinmeyen satırda metin olduğu gibi. `magaza`: masasız şubenin sözüyle
 */
export function anomaliMetni(dil: Dil, metin: string, magaza = etkinMagaza()): string {
  const ceviri = sunucuMetni(dil, metin, magaza);
  return ceviri === metin ? metin : bicimle(ceviri);
}

/** Cümlenin başındaki kişi yerine konan işaret: ad birden çok sözcükse ürün adıyla karışmasın ("Ada Kaya Mavi Havlu fiyatını …") */
const KISI = '\u0001';
const UZAKTAN_KISI = /^Uzaktan \([^()]*\)/;
const onbellek = new Map<string, string>();

/**
 * Denetim kaydının cümlesi: kayıt Türkçe yazılır ve öyle durur, ekran ve CSV cümleyi sözlükten kurar (`uyari.`). Tanınmayan
 * cümle, ya da bir parçası tanınmayan, yazıldığı gibi kalır. `kisi`: kaydı yapanın adı (biliniyorsa cümlenin başından ayrılır)
 */
export function uyariMetni(dil: Dil, metin: string, kisi?: string | null, magaza = etkinMagaza()): string {
  if (dil === 'tr') return metin;
  const imza = [dil, magaza, kisi ?? '', metin].join('\n');
  let sonuc = onbellek.get(imza);
  if (sonuc === undefined) {
    if (onbellek.size > 5000) onbellek.clear();
    onbellek.set(imza, (sonuc = cevrilen(dil, metin, kisi, magaza)));
  }
  return sonuc;
}

/** Canlı uyarı olayının cümlesi (`alerts`): kişinin adı olayın kullanıcısından, açılış verisinin personel listesiyle */
export const olayUyarisi = (dil: Dil, olay: { message: string; byUserId?: string }, personel: readonly { id: string; name: string }[], magaza = etkinMagaza()): string =>
  uyariMetni(dil, olay.message, personel.find((u) => u.id === olay.byUserId)?.name, magaza);

function cevrilen(dil: Dil, metin: string, kisi: string | null | undefined, magaza: boolean): string {
  const bas = kisi && metin.startsWith(kisi) ? kisi : UZAKTAN_KISI.exec(metin)?.[0];
  if (bas) {
    const ceviri = uyariCevirisi(dil, KISI + metin.slice(bas.length), magaza);
    if (ceviri?.includes(KISI)) return ceviri.replace(KISI, () => kisiSozu(dil, bas) ?? bas);
  }
  return uyariCevirisi(dil, metin, magaza) ?? metin;
}
