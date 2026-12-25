import type { Dil } from './dil/index.js';
import { etkinMagaza, sunucuMetni, uyariCevirisi } from './sunucu-metni.js';

const AYLAR = { Oca: 'Jan', Şub: 'Feb', Mar: 'Mar', Nis: 'Apr', May: 'May', Haz: 'Jun', Tem: 'Jul', Ağu: 'Aug', Eyl: 'Sep', Eki: 'Oct', Kas: 'Nov', Ara: 'Dec' } as const;
const GUNLER = { Pzt: 'Mon', Sal: 'Tue', Çar: 'Wed', Per: 'Thu', Cum: 'Fri', Cmt: 'Sat', Paz: 'Sun' } as const;
const TARIH = new RegExp(`\\b(\\d{1,2}) (${Object.keys(AYLAR).join('|')}) (${Object.keys(GUNLER).join('|')})\\b`, 'g');

/** Cümlenin içindeki kısa tarih ("2 Kas Pzt" → "Mon, 2 Nov") ve ondalık virgül ("4,5%" → "4.5%", "1,5 mm" → "1.5 mm") */
const bicimle = (metin: string) =>
  metin.replace(TARIH, (_, gun: string, ay: string, hafta: string) => `${GUNLER[hafta as keyof typeof GUNLER]}, ${gun} ${AYLAR[ay as keyof typeof AYLAR]}`).replace(/(\d),(\d)(%| mm\b)/g, '$1.$2$3');

/**
 * Günün dikkat isteyen satırları (server/services/reports.ts `anomalies`) ekranın dilinde. Sunucu satırı Türkçe biçimle
 * yazar ("%4,5", "(2 Kas Pzt)") ve yanıt değişmez: İngilizcede cümle sözlükten (`sunucu.anomali.`), kısa tarih ve ondalık
 * virgül burada çevrilir; Türkçede ve bilinmeyen satırda metin olduğu gibi. `magaza`: masasız şubenin sözüyle
 */
export function anomaliMetni(dil: Dil, metin: string, magaza = etkinMagaza()): string {
  const ceviri = sunucuMetni(dil, metin, magaza);
  return ceviri === metin ? metin : bicimle(ceviri);
}

/** "02.11.2026" → "2 Nov 2026" */
const AY_ADLARI = Object.values(AYLAR);
const tamTarih = (metin: string) => metin.replace(/\b(\d{2})\.(\d{2})\.(\d{4})\b/g, (x, g: string, a: string, y: string) => (AY_ADLARI[Number(a) - 1] ? `${Number(g)} ${AY_ADLARI[Number(a) - 1]} ${y}` : x));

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

function cevrilen(dil: Dil, metin: string, kisi: string | null | undefined, magaza: boolean): string {
  const bas = kisi && metin.startsWith(kisi) ? kisi : UZAKTAN_KISI.exec(metin)?.[0];
  if (bas) {
    const ceviri = uyariCevirisi(dil, KISI + metin.slice(bas.length), magaza);
    if (ceviri?.includes(KISI)) return tamTarih(bicimle(ceviri)).replace(KISI, () => uyariCevirisi(dil, bas, magaza) ?? bas);
  }
  const ceviri = uyariCevirisi(dil, metin, magaza);
  return ceviri == null ? metin : tamTarih(bicimle(ceviri));
}
