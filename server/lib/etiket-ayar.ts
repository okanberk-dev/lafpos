import { KOYULUKLAR, type EtiketDili, type Koyuluk } from '@shared/etiket-dil';
import { RULO_HAZIR, type RuloBoyu, VARSAYILAN_RULO } from '@shared/etiket';
import type { UsbYazici } from './etiket-kopru';
import { getSyncState, setSyncState } from './settings';

/**
 * Bu kasanın etiket yazıcısı ayarı (`sync_state`): seçilen yazıcının kimliği, Windows'taki adları, dili, rulo ölçüsü,
 * kaydırma, ters baskı ve koyuluk. Ayarlara ve açılış verisine yazılmaz. Fiş yazıcısı koruması buradaki adları köprü kapalıyken de
 * okur (server/services/fis-yazicisi.ts)
 */
export const ETIKET_YAZICI_KEY = 'etiket.yazici';

export type YaziciKimlikKaydi = Pick<UsbYazici, 'vid' | 'pid' | 'seri' | 'uretici' | 'model'>;
/** Yeni takılan yazıcının üretici ve modeli ilk taramalarda okunamayabilir (server/lib/etiket-kopru-betik.ts): bilinmiyor, farklı değil */
export const kimlikOkundu = (k: YaziciKimlikKaydi) => k.uretici !== null || k.model !== null;
export const kimlikAyni = (a: YaziciKimlikKaydi, b: YaziciKimlikKaydi) => (['vid', 'pid', 'seri', 'uretici', 'model'] as const).every((k) => a[k] === b[k]);
/**
 * İki kimlik aynı yazıcının olabilir: üretici ve model yalnız ikisinde de okunduysa karşılaştırılır. Yarım etiketin engeli
 * bununla bakar (yanılırsa kişiye sorulur, yarım etiketin üstüne basılmaz); basılacak yazıcı bununla seçilmez, ek kanıt ister
 */
export const kimlikTutar = (a: YaziciKimlikKaydi, b: YaziciKimlikKaydi) =>
  kimlikOkundu(a) && kimlikOkundu(b) ? kimlikAyni(a, b) : a.vid === b.vid && a.pid === b.pid && a.seri === b.seri;

export interface SeciliYazici {
  kimlik: YaziciKimlikKaydi;
  /** Son bağlandığı yol: kimliği aynı iki yazıcı takılıysa o seçilir */
  yol: string;
  ad: string;
  /** Kişinin seçtiği (kendiliğinden bağlanan değil) */
  kisi: boolean;
  /** Deneme etiketinden öğrenilen dil; null: modelinki */
  dil: EtiketDili | null;
  /** Yazıcının takıldığı kapılardaki Windows yazıcıları: başka kapıya taşınınca eskisi de Windows'ta kalabilir, ikisi de tutulur */
  kuyruklar: { ad: string; kapi: string | null }[];
}

export interface EtiketYaziciKaydi {
  secili: SeciliYazici | null;
  rulo: RuloBoyu;
  sag: number;
  asagi: number;
  ters: boolean;
  koyuluk: Koyuluk;
  surum: number;
  /** Yarım etiket gönderilen yazıcılar: kapatılıp açılana dek onlara basılmaz (seçim değişse de) */
  yarimlar: YaziciKimlikKaydi[];
}

const VARSAYILAN: EtiketYaziciKaydi = { secili: null, rulo: VARSAYILAN_RULO, sag: 0, asagi: 0, ters: false, koyuluk: 'normal', surum: 1, yarimlar: [] };

export function etiketAyari(): EtiketYaziciKaydi {
  const k = { ...VARSAYILAN, ...getSyncState<Partial<EtiketYaziciKaydi>>(ETIKET_YAZICI_KEY) };
  // Daha yeni bir sürümün yazdığı ölçü ya da koyuluk bu sürümde yoksa varsayılan
  return { ...k, rulo: k.rulo in RULO_HAZIR ? k.rulo : VARSAYILAN_RULO, koyuluk: KOYULUKLAR.includes(k.koyuluk) ? k.koyuluk : 'normal' };
}

export function etiketAyariYaz(degisen: Partial<EtiketYaziciKaydi>): EtiketYaziciKaydi {
  const yeni = { ...etiketAyari(), ...degisen };
  setSyncState(ETIKET_YAZICI_KEY, yeni);
  return yeni;
}

/** Seçili yazıcının içinde yarım etiket var mı */
export const yarimMi = ({ secili, yarimlar }: EtiketYaziciKaydi = etiketAyari()): boolean => !!secili && yarimlar.some((k) => kimlikTutar(k, secili.kimlik));

export function yarimYaz(kimlik: YaziciKimlikKaydi, var_: boolean): void {
  // Kimliği okunmamış kayıt, okunmuş olanı silmez: hangisi olduğu bilinmiyor, ikisi de kalır
  const oteki = etiketAyari().yarimlar.filter((k) => !kimlikTutar(k, kimlik) || (var_ && kimlikOkundu(k) && !kimlikOkundu(kimlik)));
  etiketAyariYaz({ yarimlar: var_ ? [...oteki, kimlik] : oteki });
}

/** Etiket yazıcısına bağlı Windows yazıcılarının son bilinen adları: fişler onlara gitmez */
export const etiketKuyruklari = (): readonly string[] => (getSyncState<Partial<EtiketYaziciKaydi>>(ETIKET_YAZICI_KEY)?.secili?.kuyruklar ?? []).map((k) => k.ad);
