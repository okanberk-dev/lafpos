import { useEffect, useState } from 'react';
import { readLocalPref, writeLocalPref } from './tercih';

/** Belirli aralıkla yeniden çizim (süre göstergeleri için) */
export function useTick(ms = 30_000): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

export function useMediaQuery(query: string): boolean {
  const [match, setMatch] = useState(() => typeof window !== 'undefined' && window.matchMedia(query).matches);
  useEffect(() => {
    const m = window.matchMedia(query);
    const on = () => setMatch(m.matches);
    m.addEventListener('change', on);
    on();
    return () => m.removeEventListener('change', on);
  }, [query]);
  return match;
}

/** Birincil giriş fare mi (tıklama), dokunmatik değil mi; anlık değer (çizimde değil, olayda okunur) */
export function isFinePointer(): boolean {
  // Dokunmatik ekranlı kasa bilgisayarı fare de taşısa dokunmatik sayılır (main.tsx `data-touch`)
  return typeof window !== 'undefined' && window.matchMedia('(pointer: fine)').matches && !('touch' in document.documentElement.dataset);
}

/**
 * Fareli cihaz mı. `autoFocus={useFinePointer()}`: bilgisayarda pencere açılınca alan odaklı gelir; telefonda ve
 * tablette odaklanmaz, ekran klavyesi alt sayfayı örtmez (kasiyer önce okur, sonra dokunur)
 */
export function useFinePointer(): boolean {
  const fine = useMediaQuery('(pointer: fine)');
  return fine && !(typeof document !== 'undefined' && 'touch' in document.documentElement.dataset);
}

/**
 * Değer `ms` boyunca değişmeden durunca true (kısa yüklemede gösterge yanıp sönmesin):
 * `const slow = useDelayed(q.isPending, 300)`
 */
export function useDelayed(active: boolean, ms = 300): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    if (!active) {
      setOn(false);
      return;
    }
    const t = setTimeout(() => setOn(true), ms);
    return () => clearTimeout(t);
  }, [active, ms]);
  return active && on;
}

/** Tarayıcıda saklanan küçük tercih (sekme, görünüm). Saklanamazsa bellekte kalır. */
export function useLocalPref<T>(key: string, initial: T): [T, (v: T) => void] {
  const [value, setValue] = useState<T>(() => readLocalPref(key, initial));
  const set = (v: T) => {
    setValue(v);
    writeLocalPref(key, v);
  };
  return [value, set];
}

// Bileşen dışından okuma ve yazma DOM'suz modülde (src/lib/tercih.ts): açılış verisinin yolu (src/lib/boot.ts) dili
// oradan kurar, sunucunun tsconfig'iyle denetlenen testler de onu içe aktarır
export { readLocalPref, removeLocalPref, writeLocalPref } from './tercih';
