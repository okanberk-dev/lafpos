/**
 * Terim açıklama balonunun yerleşimi ve açık/kapalı geçişi (saf; src/components/ui/Terim.tsx kullanır,
 * tests/terimler.test.ts sınar). Balon sözcüğün üstüne ortalanır; üstte yer yoksa alta açılır; dar ekranda kenardan taşmaz.
 */

/** Balonun genişliği (px; `w-64` = 16rem) ve ekran kenarından en az bırakılan boşluk (px) */
export const BALON_GENISLIK_PX = 256;
export const KENAR_PX = 12;
/** Sözcüğün üstünde bu kadar yer yoksa balon altına açılır (px; üç dört satırlık açıklama + boşluk) */
export const UST_YER_PX = 150;
/** Sözcük ile balon arası (px) */
export const ARA_PX = 8;

export interface BalonKonumu {
  /** Balonun yatay ortası (sol kenar = x − genişlik / 2; `-translate-x-1/2`) */
  x: number;
  /** Balonun üst kenarı (altta) ya da alt kenarı (üstte; `-translate-y-full`) */
  y: number;
  below: boolean;
}

/**
 * `r`: sözcüğün ekrandaki kutusu (ilk satır parçası). Balonun yarı genişliği en çok 16rem'in yarısı, dar ekranda ekranın %40'ı
 * (CSS `max-w-[80vw]`); merkez, balon ekran kenarından en az 12 px içeride kalacak biçimde kıstırılır.
 */
export function balonKonumu(r: { left: number; top: number; width: number; bottom: number }, viewportWidth: number): BalonKonumu {
  const below = r.top < UST_YER_PX;
  const half = Math.min(BALON_GENISLIK_PX / 2, viewportWidth * 0.4) + KENAR_PX;
  const center = r.left + r.width / 2;
  return { x: Math.min(Math.max(center, half), viewportWidth - half), y: below ? r.bottom + ARA_PX : r.top - ARA_PX, below };
}

/**
 * Balonun açık/kapalı geçişi. `pointer`: `giris`, `cikis` ve `tikla`'da işaretçinin türü (`mouse`, `touch`, `pen`; bilinmiyorsa
 * boş); `tikla`'da o tıklamanın başladığı `pointerdown`ın türü.
 */
export type TerimOlay =
  | { tur: 'giris' | 'cikis'; pointer: string }
  | { tur: 'odak'; gorunurOdak: boolean }
  | { tur: 'odak-kaybi' | 'disari-dokunma' | 'kaydirma' | 'boyutlandirma' }
  | { tur: 'tikla'; pointer: string }
  | { tur: 'tus'; tus: string };

export function terimAcikMi(acik: boolean, olay: TerimOlay): boolean {
  switch (olay.tur) {
    // Bilgisayar: yalnız fare; dokunmatik üzerine gelme ile açılmaz (dokunma önce fare olayı da üretir)
    case 'giris':
      return olay.pointer === 'mouse' ? true : acik;
    case 'cikis':
      return olay.pointer === 'mouse' ? false : acik;
    // Klavye: yalnız görünür odak açar (dokunma ve tıklama odağı açıp kapamayı `tikla`ya bırakır)
    case 'odak':
      return olay.gorunurOdak ? true : acik;
    case 'odak-kaybi':
    case 'disari-dokunma':
    case 'kaydirma':
    case 'boyutlandirma':
      return false;
    // Farede balon zaten üzerine gelince açık: tıklama kapatmaz. Dokunmada aç/kapa
    case 'tikla':
      return olay.pointer === 'mouse' ? true : !acik;
    case 'tus':
      if (olay.tus === 'Escape') return false;
      return olay.tus === 'Enter' || olay.tus === ' ' ? !acik : acik;
  }
}

/**
 * Kaydırma sonrası balon açık kalır mı: sözcük görünümde (en az bir kısmı ekranda) kalıyorsa evet, balon sözcüğü izler;
 * görünümden çıktıysa kapanır. Böylece klavyeyle Tab'a basınca tarayıcının odak için yaptığı kaydırma, kendiliğinden açılan
 * balonu hemen kapatmaz.
 */
export function kaydirmaSonrasiAcikMi(r: { top: number; bottom: number }, viewportHeight: number): boolean {
  return r.bottom > 0 && r.top < viewportHeight;
}
