/**
 * Kasadan teslim: paranın kime verildiği (sahibin isteği, 25 Kasım 2026). Teslim yazılırken alıcı seçilir (patron ya da
 * müdür hesabı, "Banka" ya da elle yazılan ad); gün sonu raporu, fiş ve WhatsApp metni teslimi alıcıya göre döker,
 * lafmaliyet'e satırın `recipient`'ı gider (docs/03-ENTEGRASYON.md §4.7). Saf işlevler: sunucu, ekran ve testler aynı.
 */
import type { DilAnahtari } from './dil';

/** Alıcısı yazılmadan kaydedilmiş eski teslimin adı (bu özellikten önce) */
export const UNSPECIFIED_RECIPIENT = 'Belirtilmemiş';
/** Bankaya yatırılan nakit için hazır alıcı adı */
export const BANK_RECIPIENT = 'Banka';
/**
 * Alıcı adının en uzun hâli: lafmaliyet'te teslimin "Kime" alanı (`cash_outs.store`) en çok 60 karakter; daha uzun ad
 * panelde satırı düzeltilemez yapardı
 */
export const RECIPIENT_MAX = 60;

/**
 * Teslimin alıcısının görünen adı: "Banka" kayıtta Türkçe kalır (BANK_RECIPIENT, panele böyle gider), ekranda ve fişte
 * dilin karşılığı yazılır; Z'nin alıcı dökümünde alıcısız eski teslimin adı ("Belirtilmemiş") da. Öbür adlar veridir.
 * `t`: ekranın çevirisi (`useT`) ya da fişin dilinde `cevir`; Türkçede ikisi de kayıttaki adı verir
 */
export const recipientShown = (name: string, t: (anahtar: DilAnahtari) => string) =>
  name === BANK_RECIPIENT ? t('kasa.teslim.banka') : name === UNSPECIFIED_RECIPIENT ? t('kasa.z.belirtilmemis') : name;

/** Gün sonu akışının yazdığı teslimin açıklaması: kayıtta ve panelde hep bu Türkçe metin */
export const KAPANIS_TESLIMI = 'Gün sonu teslimi';
/** Hareketin görünen açıklaması: sistemin yazdığı teslim metni ekranın dilinde, kişinin yazdığı olduğu gibi */
export const aciklamaShown = (metin: string, t: (anahtar: DilAnahtari) => string) => (metin === KAPANIS_TESLIMI ? t('kasa.teslim.gunSonu') : metin);

/** Alıcıya göre teslim toplamı (kuruş). `userId`: alıcı kullanıcıysa kimliği, değilse null */
export interface HandoverRecipient {
  userId: string | null;
  name: string;
  count: number;
  amount: number;
}

/** Elle yazılan alıcı adı: baştaki ve sondaki boşluk atılır, aradaki boşluklar teke iner, en çok 60 karakter */
export function cleanRecipientName(name: string | null | undefined): string {
  return String(name ?? '').replace(/\s+/g, ' ').trim().slice(0, RECIPIENT_MAX);
}

/**
 * Teslimlerin alıcıya göre dökümü: aynı kullanıcı (kimliğiyle) ya da aynı ad (büyük-küçük harf farkı gözetmeden) tek
 * satır, alıcısız eski teslim "Belirtilmemiş". Tutara göre azalan, eşitlikte ada göre. Σ amount = teslim toplamı.
 */
export function handoverByRecipient(moves: readonly { kind: string; amount: number; recipientUserId?: string | null; recipientName?: string | null }[]): HandoverRecipient[] {
  const rows = new Map<string, HandoverRecipient>();
  for (const m of moves) {
    if (m.kind !== 'teslim') continue;
    const name = cleanRecipientName(m.recipientName);
    const userId = m.recipientUserId ?? null;
    const key = userId ? `u:${userId}` : name ? `n:${name.toLocaleLowerCase('tr')}` : '';
    const row = rows.get(key) ?? { userId, name: name || UNSPECIFIED_RECIPIENT, count: 0, amount: 0 };
    row.count += 1;
    row.amount += m.amount;
    rows.set(key, row);
  }
  return [...rows.values()].sort((a, b) => b.amount - a.amount || a.name.localeCompare(b.name, 'tr'));
}
