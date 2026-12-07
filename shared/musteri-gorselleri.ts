/**
 * Müşteri ekranının görselleri (sahibin isteği, 7 Aralık 2026: "biz hangi ekranı eklersek o gözüksün ama sağ altta Asil
 * Pos yazsın, yazı filigranı olsun"). Yönetim › Müşteri ekranı'ndan en çok 5 görsel eklenir (afiş, kampanya, menü
 * görseli); ekran boştayken karşılama yerine bunlar tam ekran ve sırayla döner. Adisyon açılınca sipariş, ödemeden sonra
 * teşekkür her zamanki gibi; Asil Pos yazısı her görünümde sağ altta soluk filigran.
 *
 * Görsel tarayıcıda küçültülür (uzun kenar ≤ 1920 px, JPEG; konum gibi EXIF bilgisi düşer) ve kasa sunucusunda saklanır
 * (`sync_state`, ayarların dışında: ekranın yarım dakikada bir okuduğu ayar küçük kalır). Ekran görseli kimliğiyle ister
 * (`/api/public/display-image/:id`); kimlik görselin baytlarının özeti olduğundan aynı adres hep aynı görseldir.
 */

/** En çok görsel */
export const MUSTERI_GORSEL_MAX = 5;
/** Sunucunun kabul ettiği en büyük görsel (bayt, çözülmüş) */
export const MUSTERI_GORSEL_MAX_BAYT = 1_500_000;
/** Tarayıcıdaki küçültme: uzun kenar, JPEG kalitesi; sığmazsa kalite düşer */
export const MUSTERI_GORSEL_KUCULT = { maxEdge: 1920, quality: 0.85, maxBytes: 900_000, steps: [0.75, 0.65, 0.55] } as const;
/** Kısa kenarı bundan küçük görsel ekranda bulanık durur: kabul edilmez */
export const MUSTERI_GORSEL_KISA_KENAR_MIN = 320;
/** Boştayken görseller bu aralıkla döner */
export const MUSTERI_GORSEL_DONME_MS = 10_000;
/** Görselin kimliği: baytlarının SHA-256 özetinin ilk 16 onaltılık hanesi */
export const MUSTERI_GORSEL_KIMLIK = /^[a-f0-9]{16}$/;

/** Ekranın görseli istediği adres (`/api` öneki api.ts'in) */
export const musteriGorselYolu = (id: string) => `/public/display-image/${id}`;

export const MUSTERI_GORSEL_METIN = {
  tur: 'Yalnız JPEG, PNG ya da WebP görsel eklenebilir',
  bozuk: 'Görsel açılamadı; başka bir dosya deneyin',
  kucuk: `Görsel çok küçük: kısa kenarı en az ${MUSTERI_GORSEL_KISA_KENAR_MIN} piksel olmalı`,
  buyuk: 'Görsel çok büyük; daha küçük bir dosya deneyin',
  sinir: `En çok ${MUSTERI_GORSEL_MAX} görsel eklenebilir`,
} as const;
