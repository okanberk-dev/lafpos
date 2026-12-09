import { en } from './en';
import { type DilAnahtari, tr } from './tr';

export { tr, type DilAnahtari } from './tr';
export { en } from './en';

/**
 * Arayüz dili (KP-7). Türkçe kaynak ve varsayılan; İngilizcede sözlükte olmayan anahtar Türkçe gösterilir. Sunucu
 * metinleri çevirmez: istemci hata kodundan (`hata.<code>.<durum>` ya da `hata.<code>`) çevirir (src/lib/api.ts).
 */
export const DILLER = ['tr', 'en'] as const;
export type Dil = (typeof DILLER)[number];
export const VARSAYILAN_DIL: Dil = 'tr';

export const gecerliDil = (v: unknown): v is Dil => typeof v === 'string' && (DILLER as readonly string[]).includes(v);

/** Ekranın BCP 47 dil etiketi (Intl ve `<html lang>`) */
export const dilEtiketi = (dil: Dil) => (dil === 'en' ? 'en' : 'tr');

const SOZLUK: Record<Dil, Partial<Record<DilAnahtari, string>>> = { tr, en };

export type Degerler = Record<string, string | number>;

/** `{ad}` yer tutucularını doldurur; değeri verilmeyen yer tutucu olduğu gibi kalır */
export function doldur(metin: string, degerler?: Degerler): string {
  if (!degerler) return metin;
  return metin.replace(/\{(\w+)\}/g, (m, ad: string) => (ad in degerler ? String(degerler[ad]) : m));
}

/** Verilen dilde metin; anahtar o dilde yoksa Türkçesi */
export function cevir(dil: Dil, anahtar: DilAnahtari, degerler?: Degerler): string {
  return doldur(SOZLUK[dil][anahtar] ?? tr[anahtar], degerler);
}

/** Anahtar sözlükte var mı (hata kodu, menü yolu gibi çalışma anında kurulan anahtarlar için) */
export const sozlukteVar = (anahtar: string): anahtar is DilAnahtari => Object.hasOwn(tr, anahtar);

/** Bu dilde kendi çevirisi var mı (Türkçeye düşmeden) */
export const cevirisiVar = (dil: Dil, anahtar: string): anahtar is DilAnahtari => sozlukteVar(anahtar) && SOZLUK[dil][anahtar] !== undefined;

let etkin: Dil = VARSAYILAN_DIL;

/** Etkin dil (istemcide src/lib/dil.ts kurar; sunucuda ve testte Türkçe) */
export const etkinDil = (): Dil => etkin;
export function etkinDiliKur(dil: Dil) {
  etkin = dil;
}

/** Etkin dilde metin. React bileşeni dil değişince yeniden çizilsin diye `useT()` (src/lib/dil.ts) kullanır */
export const t = (anahtar: DilAnahtari, degerler?: Degerler): string => cevir(etkin, anahtar, degerler);

/** Dile bakan büyük harf: Türkçede "i" → "İ", İngilizcede "i" → "I" ("pizza" → "PİZZA" / "PIZZA") */
export const buyuk = (s: string, dil: Dil = etkin) => s.toLocaleUpperCase(dilEtiketi(dil));
/** Dile bakan küçük harf: Türkçede "I" → "ı", İngilizcede "I" → "i" */
export const kucuk = (s: string, dil: Dil = etkin) => s.toLocaleLowerCase(dilEtiketi(dil));
