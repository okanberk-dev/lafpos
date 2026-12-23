import type { Dil } from '@shared/dil';
import { etkinMagaza, sunucuMetni, uyariCevirisi } from './sunucu-metni';

const AYLAR = { Oca: 'Jan', Şub: 'Feb', Mar: 'Mar', Nis: 'Apr', May: 'May', Haz: 'Jun', Tem: 'Jul', Ağu: 'Aug', Eyl: 'Sep', Eki: 'Oct', Kas: 'Nov', Ara: 'Dec' } as const;
const GUNLER = { Pzt: 'Mon', Sal: 'Tue', Çar: 'Wed', Per: 'Thu', Cum: 'Fri', Cmt: 'Sat', Paz: 'Sun' } as const;
const TARIH = new RegExp(`\\b(\\d{1,2}) (${Object.keys(AYLAR).join('|')}) (${Object.keys(GUNLER).join('|')})\\b`, 'g');

/** Cümlenin içindeki kısa tarih ("2 Kas Pzt" → "Mon, 2 Nov") ve ondalık virgül ("4,5%" → "4.5%") */
const bicimle = (metin: string) =>
  metin.replace(TARIH, (_, gun: string, ay: string, hafta: string) => `${GUNLER[hafta as keyof typeof GUNLER]}, ${gun} ${AYLAR[ay as keyof typeof AYLAR]}`).replace(/(\d),(\d)%/g, '$1.$2%');

/**
 * Günün dikkat isteyen satırları (server/services/reports.ts `anomalies`) ekranın dilinde. Sunucu satırı Türkçe biçimle
 * yazar ("%4,5", "(2 Kas Pzt)") ve yanıt değişmez: İngilizcede cümle sözlükten (`sunucu.anomali.`), kısa tarih ve ondalık
 * virgül burada çevrilir; Türkçede ve bilinmeyen satırda metin olduğu gibi. `magaza`: masasız şubenin sözüyle
 */
export function anomaliMetni(dil: Dil, metin: string, magaza = etkinMagaza()): string {
  const ceviri = sunucuMetni(dil, metin, magaza);
  return ceviri === metin ? metin : bicimle(ceviri);
}

/** Aynı listenin uyarıları (`alerts`): denetim kaydı Türkçe yazılır ve öyle durur, ekran cümleyi sözlükten kurar (`uyari.`) */
export function uyariMetni(dil: Dil, metin: string): string {
  const ceviri = dil === 'tr' ? null : uyariCevirisi(dil, metin);
  return ceviri == null ? metin : bicimle(ceviri);
}
