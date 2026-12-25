import { en } from './en.js';
import { type DilAnahtari, tr } from './tr.js';

export { tr, type DilAnahtari } from './tr.js';
export { en } from './en.js';

/**
 * Arayüz dili (KP-7). Türkçe kaynak ve varsayılan; İngilizcede sözlükte olmayan anahtar Türkçe gösterilir. Sunucu
 * metinleri çevirmez: istemci hata kodundan (`hata.<code>.<durum>` ya da `hata.<code>`) çevirir (src/lib/api.ts).
 */
export const DILLER = ['tr', 'en'] as const;
export type Dil = (typeof DILLER)[number];
export const VARSAYILAN_DIL: Dil = 'tr';

/** Dilin kendi adı: seçim düğmelerinde ve listelerinde her dilde böyle yazılır */
export const DIL_ADI: Record<Dil, string> = { tr: 'Türkçe', en: 'English' };

export const gecerliDil = (v: unknown): v is Dil => typeof v === 'string' && (DILLER as readonly string[]).includes(v);

/** Ekranın BCP 47 dil etiketi (Intl ve `<html lang>`) */
export const dilEtiketi = (dil: Dil) => (dil === 'en' ? 'en' : 'tr');

const SOZLUK: Record<Dil, Partial<Record<DilAnahtari, string>>> = { tr, en };

export type Degerler = Record<string, string | number>;

/**
 * `{ad}` yer tutucularını doldurur; değeri verilmeyen yer tutucu olduğu gibi kalır. `{n?row:rows}` sayının yanındaki
 * kelimeyi seçer (İngilizce): değer 1 ise ilki, değilse ikincisi
 */
export function doldur(metin: string, degerler?: Degerler): string {
  if (!degerler) return metin;
  return metin.replace(/\{(\w+)(?:\?([^{}:]*):([^{}]*))?\}/g, (m, ad: string, bir?: string, cok?: string) => {
    if (!(ad in degerler)) return m;
    return bir === undefined ? String(degerler[ad]) : Number(degerler[ad]) === 1 ? bir : cok!;
  });
}

/** Verilen dilde metin; anahtar o dilde yoksa Türkçesi */
export function cevir(dil: Dil, anahtar: DilAnahtari, degerler?: Degerler): string {
  return doldur(SOZLUK[dil][anahtar] ?? tr[anahtar], degerler);
}

/** Anahtar sözlükte var mı (hata kodu, menü yolu gibi çalışma anında kurulan anahtarlar için) */
export const sozlukteVar = (anahtar: string): anahtar is DilAnahtari => Object.hasOwn(tr, anahtar);

/**
 * Mağazanın sözü (docs/10-DIL.md §5): masasız şubede menü ve adisyon yerine ürün ve satış denir. Anahtarın mağazadaki hâli
 * `magaza.<anahtar>` adıyla sözlüktedir; Türkçesi anahtarınkinin aynısıdır (Türkçe mağazada hiçbir şey değişmez), yoksa
 * anahtarın kendisi geçerlidir
 */
export const magazaAnahtari = (anahtar: DilAnahtari, magaza: boolean): DilAnahtari => (magaza && Object.hasOwn(tr, `magaza.${anahtar}`) ? (`magaza.${anahtar}` as DilAnahtari) : anahtar);

/** Bu dilde kendi çevirisi var mı (Türkçeye düşmeden) */
export const cevirisiVar = (dil: Dil, anahtar: string): anahtar is DilAnahtari => sozlukteVar(anahtar) && SOZLUK[dil][anahtar] !== undefined;

let etkin: Dil = VARSAYILAN_DIL;

/** Etkin dil (istemcide src/lib/dil.ts kurar; sunucuda ve testte Türkçe) */
export const etkinDil = (): Dil => etkin;
export function etkinDiliKur(dil: Dil) {
  etkin = dil;
}

/**
 * Sunucunun hata yanıtındaki `degerler`in bu dildeki hâli: metin ve sayı olduğu gibi; `{ anahtar, degerler }` biçimindeki
 * değer sözlükten kurulur (ör. işlem kodunun önceki kullanımının yeri: `islemKodu.yer.satis` ve `{ no: 12 }`). Sözlükte
 * olmayan anahtar ve başka biçim düşer (metnin yer tutucusu dolmaz, istemci sunucunun cümlesini gösterir)
 */
export function hataDegerleriniCoz(dil: Dil, d: unknown): Degerler {
  const out: Degerler = {};
  if (!d || typeof d !== 'object' || Array.isArray(d)) return out;
  for (const [k, v] of Object.entries(d)) {
    if (typeof v === 'string' || typeof v === 'number') out[k] = v;
    else if (v && typeof v === 'object' && typeof (v as { anahtar?: unknown }).anahtar === 'string' && sozlukteVar((v as { anahtar: string }).anahtar)) {
      const ic = (v as { degerler?: unknown }).degerler;
      const icDegerler: Degerler = {};
      if (ic && typeof ic === 'object' && !Array.isArray(ic)) for (const [a, b] of Object.entries(ic)) if (typeof b === 'string' || typeof b === 'number') icDegerler[a] = b;
      out[k] = cevir(dil, (v as { anahtar: DilAnahtari }).anahtar, icDegerler);
    }
  }
  return out;
}

/** Etkin dilde metin. React bileşeni dil değişince yeniden çizilsin diye `useT()` (src/lib/dil.ts) kullanır */
export const t = (anahtar: DilAnahtari, degerler?: Degerler): string => cevir(etkin, anahtar, degerler);

/** Dile bakan büyük harf: Türkçede "i" → "İ", İngilizcede "i" → "I" ("pizza" → "PİZZA" / "PIZZA") */
export const buyuk = (s: string, dil: Dil = etkin) => s.toLocaleUpperCase(dilEtiketi(dil));
/** Dile bakan küçük harf: Türkçede "I" → "ı", İngilizcede "I" → "i" */
export const kucuk = (s: string, dil: Dil = etkin) => s.toLocaleLowerCase(dilEtiketi(dil));
