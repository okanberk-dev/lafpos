import { KOYULUKLAR, type EtiketDili, type Koyuluk } from '@shared/etiket-dil';
import { type BaskiOlcusu, baskiOlcusu, type EtiketAlanlari, type EtiketDpi, farkliAlanlar, noktaMm, type RuloBoyu, ruloOlcusu, VARSAYILAN_RULO } from '@shared/etiket';
import { dpmDpi, kafaEni } from '@shared/etiket-yazici';
import type { UsbYazici } from './etiket-kopru';
import { getSyncState, setSyncState } from './settings';

/**
 * Bu kasanın etiket yazıcısı ayarı (`sync_state`): seçilen yazıcının kimliği, dili, etiket yazıcılarının Windows'taki
 * adları, rulo ölçüsü, kaydırma, ters baskı, koyuluk ve etikette nelerin yazacağı. Ayarlara ve açılış verisine yazılmaz. Fiş yazıcısı koruması buradaki adları köprü kapalıyken de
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

/** Bir Windows yazıcısı ve son görüldüğü kapı */
export interface WindowsAdi {
  ad: string;
  kapi: string | null;
}

export interface SeciliYazici {
  kimlik: YaziciKimlikKaydi;
  /** Son bağlandığı yol: kimliği aynı iki yazıcı takılıysa o seçilir */
  yol: string;
  ad: string;
  /** Kişinin seçtiği (kendiliğinden bağlanan değil) */
  kisi: boolean;
  /** Deneme etiketinden öğrenilen dil; null: modelinki */
  dil: EtiketDili | null;
  /** Milimetredeki nokta, bilen söylediyse: yazıcının kendisi ya da deneme etiketine bakan kişi */
  dpm?: number;
  dpmKaynak?: 'yazici' | 'kisi';
  /** Yazıcının kendi söylediği model ("ZD421-203dpi") */
  model?: string;
  /** Adlarının söylediği çözünürlük; `dpm` varsa o geçer. null: adları söylemiyor */
  dpi?: EtiketDpi | null;
  /** Kafasının 203 dpi'da bastığı en büyük genişlik (mm); modelden bilinir, null: her hazır boydan geniş */
  enCok?: number | null;
  /** Yazıcının kayıtlı dikey kaydırması her etikette sıfır sayılır (ZPL `^LT0`): kaymış çıkan etiketin son çaresi */
  ustSifir?: boolean;
  /** Yazıcının takıldığı kapılardaki Windows yazıcıları: başka kapıya taşınınca eskisi de Windows'ta kalabilir, ikisi de tutulur */
  kuyruklar: WindowsAdi[];
}

export interface EtiketYaziciKaydi {
  secili: SeciliYazici | null;
  rulo: RuloBoyu;
  sag: number;
  asagi: number;
  ters: boolean;
  koyuluk: Koyuluk;
  /** Etikette nelerin yazacağı: yalnız varsayılandan farklı olanlar; hepsi varsayılansa alan yoktur (`farkliAlanlar`) */
  alanlar?: EtiketAlanlari;
  surum: number;
  /** Yarım etiket gönderilen yazıcılar: kapatılıp açılana dek onlara basılmaz (seçim değişse de) */
  yarimlar: YaziciKimlikKaydi[];
  /**
   * USB kimliğinden yalnız etiket bastığı anlaşılan yazıcıların Windows adları, bağlı olmasalar da: genel sürücüyle kurulan
   * yazıcı adından tanınmaz. Yazıcı çıkarılınca kalır, seçim kaldırılınca unutulur (fişler için seçilen yazıcınınki kalır)
   */
  taninanlar: WindowsAdi[];
}

const VARSAYILAN: EtiketYaziciKaydi = { secili: null, rulo: VARSAYILAN_RULO, sag: 0, asagi: 0, ters: false, koyuluk: 'normal', surum: 1, yarimlar: [], taninanlar: [] };

export function etiketAyari(): EtiketYaziciKaydi {
  const k = { ...VARSAYILAN, ...getSyncState<Partial<EtiketYaziciKaydi>>(ETIKET_YAZICI_KEY) };
  // Okunamayan ya da daha yeni bir sürümün yazdığı ölçü, koyuluk ya da etiket parçası bu sürümde yoksa varsayılan
  return { ...k, rulo: ruloOlcusu(k.rulo) ? k.rulo : VARSAYILAN_RULO, koyuluk: KOYULUKLAR.includes(k.koyuluk) ? k.koyuluk : 'normal', alanlar: farkliAlanlar(k.alanlar) };
}

/** Yazıcının basılabilen çözünürlüğü: kendi söylediği, yoksa kişinin yanıtı, o da yoksa adları. null: bilinmiyor ya da basılamıyor */
export function kayitliDpi(secili: SeciliYazici | null): EtiketDpi | null {
  const dpi = secili?.dpm ? dpmDpi(secili.dpm) : (secili?.dpi ?? null);
  return dpi === 203 || dpi === 300 ? dpi : null;
}

/** Etiketin çizildiği ölçü ve etikette yazanlar: hem önizleme hem baskı bunu kullanır. Çözünürlüğü bilinmeyen yazıcıda 203 dpi (deneme etiketi) */
export function kayitliOlcu(k: EtiketYaziciKaydi = etiketAyari(), dpi: EtiketDpi = kayitliDpi(k.secili) ?? 203): BaskiOlcusu {
  const nokta = noktaMm(dpi);
  return baskiOlcusu({ rulo: k.rulo, enCok: kafaEni(k.secili?.enCok ?? null, nokta), nokta, alanlar: k.alanlar });
}

/** Kullanılan ölçü: rulonun boyu, etiketin çizildiği genişlik (kafa rulodan genişse rulonunki), çözünürlük (basılamayanınki de) ve etikette yazanlar */
function olcuIzi(k: EtiketYaziciKaydi): string {
  const { rulo, enCok, nokta, alanlar } = kayitliOlcu(k);
  return JSON.stringify([k.rulo, Math.min(rulo.en, enCok ?? rulo.en), nokta, kayitliDpi(k.secili) ? null : (k.secili?.dpm ?? null), alanlar ?? null]);
}

/** Kullanılan ölçü ya da etikette yazanlar değişince `surum` artar: eski önizlemeye bakılıp gönderilen iş başlamaz (`rulo_degisti`) */
export function etiketAyariYaz(degisen: Partial<Omit<EtiketYaziciKaydi, 'surum'>>): EtiketYaziciKaydi {
  const once = etiketAyari();
  const yeni = { ...once, ...degisen };
  if (olcuIzi(yeni) !== olcuIzi(once)) yeni.surum = once.surum + 1;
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

/** Bağlı etiket yazıcısının ve yalnız etiket basan öbür yazıcıların Windows'taki son bilinen adları: fişler onlara gitmez */
export function etiketKuyruklari(): readonly string[] {
  const k = getSyncState<Partial<EtiketYaziciKaydi>>(ETIKET_YAZICI_KEY);
  return [...(k?.secili?.kuyruklar ?? []), ...(k?.taninanlar ?? [])].map((x) => x.ad);
}
