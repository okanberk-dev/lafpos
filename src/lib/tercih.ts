/**
 * Tarayıcıda saklanan küçük tercihler (`asilpos.pref.<anahtar>`, JSON): tema, dil, bar ekranı teması. Saklanamazsa (özel
 * pencere) okuma varsayılanı verir, yazma sessizce geçer. Bileşenin kancası src/lib/hooks.ts `useLocalPref`. DOM türü
 * kullanmaz: dil (src/lib/dil.ts) açılış verisinin yolundan (src/lib/boot.ts) kurulur
 */

/** `useLocalPref`'in tercihini bileşen dışından yazar (bar ekranı teması gibi) */
export function writeLocalPref<T>(key: string, v: T) {
  try {
    localStorage.setItem(`asilpos.pref.${key}`, JSON.stringify(v));
  } catch {
    /* özel pencere */
  }
}

/** `useLocalPref`'in tercihini bileşen dışından siler (yazılmamış tercihte bir şey yapmaz) */
export function removeLocalPref(key: string) {
  try {
    localStorage.removeItem(`asilpos.pref.${key}`);
  } catch {
    /* özel pencere */
  }
}

/** `useLocalPref`'in kaydettiği değeri bileşen dışından okur (açılışta tema gibi) */
export function readLocalPref<T>(key: string, initial: T): T {
  try {
    const raw = localStorage.getItem(`asilpos.pref.${key}`);
    return raw ? (JSON.parse(raw) as T) : initial;
  } catch {
    return initial;
  }
}
