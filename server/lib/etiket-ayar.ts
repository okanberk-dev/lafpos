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

export interface SeciliYazici {
  kimlik: YaziciKimlikKaydi;
  /** Son bağlandığı yol: kimliği aynı iki yazıcı takılıysa o seçilir */
  yol: string;
  ad: string;
  /** Kişinin seçtiği (kendiliğinden bağlanan değil) */
  kisi: boolean;
  /** Deneme etiketinden öğrenilen dil; null: modelinki */
  dil: EtiketDili | null;
  /** Yazıcının kapısındaki son bilinen Windows yazıcıları */
  kuyruklar: string[];
}

export interface EtiketYaziciKaydi {
  secili: SeciliYazici | null;
  rulo: RuloBoyu;
  sag: number;
  asagi: number;
  ters: boolean;
  koyuluk: Koyuluk;
  surum: number;
  /** Yarım etiket gönderildi: yazıcı kapatılıp açılana dek basılmaz */
  yarim: boolean;
}

const VARSAYILAN: EtiketYaziciKaydi = { secili: null, rulo: VARSAYILAN_RULO, sag: 0, asagi: 0, ters: false, koyuluk: 'normal', surum: 1, yarim: false };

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

/** Etiket yazıcısına bağlı Windows yazıcılarının son bilinen adları: fişler onlara gitmez */
export const etiketKuyruklari = (): readonly string[] => getSyncState<Partial<EtiketYaziciKaydi>>(ETIKET_YAZICI_KEY)?.secili?.kuyruklar ?? [];
