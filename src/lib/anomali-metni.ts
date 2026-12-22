import type { Dil } from '@shared/dil';
import { sunucuMetni } from './sunucu-metni';

const AYLAR = { Oca: 'Jan', Şub: 'Feb', Mar: 'Mar', Nis: 'Apr', May: 'May', Haz: 'Jun', Tem: 'Jul', Ağu: 'Aug', Eyl: 'Sep', Eki: 'Oct', Kas: 'Nov', Ara: 'Dec' } as const;
const GUNLER = { Pzt: 'Mon', Sal: 'Tue', Çar: 'Wed', Per: 'Thu', Cum: 'Fri', Cmt: 'Sat', Paz: 'Sun' } as const;
const TARIH = new RegExp(`\\((\\d{1,2}) (${Object.keys(AYLAR).join('|')}) (${Object.keys(GUNLER).join('|')})\\)`, 'g');

/**
 * Günün dikkat isteyen satırları (server/services/reports.ts `anomalies`) ekranın dilinde. Sunucu satırı Türkçe biçimle yazar
 * ("%4,5", "(2 Kas Pzt)") ve yanıt değişmez: İngilizcede cümle sözlükten (`sunucu.anomali.`), kısa tarih ve ondalık virgül
 * burada çevrilir; Türkçede metin olduğu gibi
 */
export function anomaliMetni(dil: Dil, metin: string): string {
  if (dil === 'tr') return metin;
  return sunucuMetni(dil, metin)
    .replace(TARIH, (_, gun: string, ay: string, hafta: string) => `(${GUNLER[hafta as keyof typeof GUNLER]}, ${gun} ${AYLAR[ay as keyof typeof AYLAR]})`)
    .replace(/(\d),(\d)%/g, '$1.$2%');
}
