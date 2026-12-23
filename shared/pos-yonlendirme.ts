/**
 * POS cihazı yanıt vermiyor (Tuzla, 30 Kas 2026: kart ödemesi POS cihazı kapatılıp açılınca geçti, cihaz takılmıştı).
 * Token köprüsü ya da cihaz yanıt vermediğinde, cihaz bağlı görünmediğinde ödeme penceresinin kırmızı iletisi kasiyere
 * ne yapacağını da söyler. Yalnız bu hata türleri: sepeti reddeden cihaz, KDV kısmı eksikliği, tutar hatası gibi
 * iletiler değişmez (server/okc/service.ts uygular, src/pages/order/PaymentModal.tsx gösterir)
 */
export const POS_YENIDEN_BASLAT = 'POS cihazını kapatıp açın, sonra Yeniden dene';

/** Cihaz ya da köprü yanıt vermedi, bağlı değil (Token kablolu ve Token X'in, Pavo'nun ve sepet yanıtının metinleri) */
const YANITSIZ = /yanıt alınamadı|yanıt vermedi|zamanında yanıt|bağlı değil|ulaşılamadı|köprüsü çalışmıyor|köprüsü kapandı|köprüsüne yazılamadı/i;

/**
 * Token X bulutunun internet hatası (server/okc/tokenx.ts `networkError`: "Token'a ulaşılamadı: …", "Token'dan yanıt
 * alınamadı: …"): sorun kasanın internetinde ya da Token'ın sunucusunda, cihazı kapatıp açmak çözmez; yönlendirme yok
 */
const BULUT_AG = /Token'a ulaşılamadı|Token'dan yanıt alınamadı/i;

export const posYanitVermiyor = (message: string): boolean => YANITSIZ.test(message) && !BULUT_AG.test(message);

/**
 * İletinin sonuna yönlendirmeyi ekler (yalnız yanıtsız cihazda; bir kez). `cause`: iletinin altındaki asıl hata (ör.
 * "Yazarkasadan yanıt alınamadı" iletisinin nedeni); Token X bulutunun internet hatasıysa yönlendirme eklenmez
 */
export function posYonlendirmesi(message: string, cause = message): string {
  if (!posYanitVermiyor(message) || BULUT_AG.test(cause) || message.includes(POS_YENIDEN_BASLAT)) return message;
  return `${message.replace(/[\s.;:]+$/, '')}. ${POS_YENIDEN_BASLAT}`;
}

/**
 * Pencerede ileti ve yönlendirme ayrı satırda: yönlendirme yoksa yalnız ileti. `cevrilmis`: yönlendirmenin ekranın
 * dilindeki hâli; İngilizce görende hata yanıtı çevrilmiş, canlı olayın metni Türkçe gelir, ikisi de bölünür
 */
export function posIletisiBol(message: string, cevrilmis: string = POS_YENIDEN_BASLAT): { ileti: string; yonlendirme: string | null } {
  const at = Math.max(message.lastIndexOf(POS_YENIDEN_BASLAT), message.lastIndexOf(cevrilmis));
  if (at < 0) return { ileti: message, yonlendirme: null };
  return { ileti: message.slice(0, at).replace(/[\s.;:]+$/, ''), yonlendirme: cevrilmis };
}
