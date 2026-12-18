import { okutmaKodu } from './stok-belgesi';

/**
 * Satış fişinin iade kodu (KS21, KP-19/4 ve KP-19/5): mağaza (perakende, fiş dili Türkçe olmayan) kasasının satış fişinin
 * altına Code 128 olarak basılır (shared/barkod128.ts, src/lib/print.tsx). İade ekranında okutulunca aynı şubenin aynı
 * kasasındaki TEK satışı açar; satış ekranında ürün bulunamayan kod geçerli fiş koduysa "İadeye git" çıkar.
 *
 * Biçim: 22 rakam (Code C ile 11 simge; 80 mm kâğıtta modül başına ~3,5 nokta, 58 mm'de ~2,3 nokta):
 *
 * | Hane  | Alan       | Ne                                                                                    |
 * |-------|------------|----------------------------------------------------------------------------------------|
 * | 1     | sürüm      | `1` (biçim değişirse artar; tanınmayan sürüm bozuk sayılır)                            |
 * | 2–4   | şube       | şube kimliğinin (`settings.branchId`, ör. `nairobi-vmk`) parmak izi, 000–999           |
 * | 5–7   | kasa       | kasanın kimliğinin parmak izi, 000–999 (ilk kullanımda sabitlenir; server/services/fis-kodu.ts) |
 * | 8–12  | Z no       | satışın iş gününün Z numarası, 00001–99999                                             |
 * | 13–17 | fiş no     | o günün fiş (sipariş) numarası, 00001–99999                                            |
 * | 18–20 | doğrulama  | satış kimliğinin (ULID) parmak izi, 000–999                                            |
 * | 21–22 | sağlama    | ISO 7064 MOD 97-10 (IBAN'ınki): ilk 20 hane + sağlama ≡ 1 (mod 97)                      |
 *
 * Satış kimliği Z no + fiş no + doğrulamadır: Z ve fiş no satışı bulur, doğrulama aynı Z ve fiş no'yu yeniden alan başka
 * satışı (silinen deneme günü, "Denemeyi bitir"den sonra baştan başlayan Z) elerse. Parmak izi FNV-1a (32 bit, UTF-16
 * birimleri) mod 10^hane. Şube ve kasa izleri kodu reddetmek içindir (başka şube, aynı şubenin başka kasası): 1/1000
 * çakışmada kod bu kasada yine Z, fiş no ve doğrulamayla aranır, yanlış satışa denk gelmesi için üçünün de tutması gerekir.
 * Sağlama tek rakam hatasını ve yan yana iki rakamın yer değiştirmesini her zaman yakalar; Code 128'in kendi mod 103
 * sağlaması okuyucuda ayrıca denetlenir.
 *
 * Okutulan ya da yazılan metin önce okuyucu kodunun arındırma kuralından geçer (`okutmaKodu`: görünmeyen Cc/Cf karakterler,
 * ör. GS1 ayırıcı, atılır), sonra boşluk ve tire atılır: fişin altındaki gruplu yazı elle de girilebilir.
 */

export const FIS_KODU_UZUNLUK = 22;
export const FIS_KODU_SURUM = '1';
/** Z no ve fiş no'nun en büyüğü (beş hane); aşan satışın fişine kod basılmaz */
export const FIS_KODU_EN_COK = 99_999;

/** FNV-1a (32 bit) mod 10^hane, sıfırla doldurulmuş */
export function parmakIzi(s: string, hane: number): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return String(h % 10 ** hane).padStart(hane, '0');
}

/** Rakam dizisinin 97'ye göre kalanı (uzun sayı: hane hane) */
function mod97(rakamlar: string): number {
  let r = 0;
  for (const ch of rakamlar) r = (r * 10 + Number(ch)) % 97;
  return r;
}

/** ISO 7064 MOD 97-10 sağlaması: iki hane */
export function fisKoduSaglama(govde: string): string {
  return String(98 - mod97(`${govde}00`)).padStart(2, '0');
}

export interface FisKoduParcalari {
  /** Şubenin parmak izi (3 hane) */
  sube: string;
  /** Kasanın parmak izi (3 hane) */
  kasa: string;
  zNo: number;
  no: number;
  /** Satış kimliğinin parmak izi (3 hane) */
  dogrulama: string;
}

const UC_HANE = /^\d{3}$/;
const aralikta = (n: number) => Number.isInteger(n) && n >= 1 && n <= FIS_KODU_EN_COK;

/** Fiş kodu; Z no ya da fiş no beş haneye sığmıyorsa (ya da parça biçimsizse) null: fişe kod basılmaz */
export function fisKoduUret(p: FisKoduParcalari): string | null {
  if (!UC_HANE.test(p.sube) || !UC_HANE.test(p.kasa) || !UC_HANE.test(p.dogrulama) || !aralikta(p.zNo) || !aralikta(p.no)) return null;
  const govde = `${FIS_KODU_SURUM}${p.sube}${p.kasa}${String(p.zNo).padStart(5, '0')}${String(p.no).padStart(5, '0')}${p.dogrulama}`;
  return govde + fisKoduSaglama(govde);
}

/** Okutulan ya da yazılan metnin karşılaştırılan hali: arındırma kuralı (görünmeyen karakterler), boşluk ve tire atılır */
export const fisKoduTemizle = (ham: string): string => okutmaKodu(ham).replace(/[\s-]/g, '');

export type FisKoduSonucu = { durum: 'yok' } | { durum: 'bozuk' } | ({ durum: 'gecerli'; kod: string } & FisKoduParcalari);

/**
 * Metin fiş kodu mu: 22 rakam değilse `yok` (fiş no ya da işlem kodu gibi öbür arama), 22 rakam ama sürümü tanınmıyor ya da
 * sağlaması tutmuyorsa `bozuk` (yanlış okuma; ekran "yeniden okutun" der), tutuyorsa parçalarıyla `gecerli`
 */
export function fisKoduCoz(ham: string): FisKoduSonucu {
  const kod = fisKoduTemizle(ham);
  if (!/^\d+$/.test(kod) || kod.length !== FIS_KODU_UZUNLUK) return { durum: 'yok' };
  if (kod[0] !== FIS_KODU_SURUM || mod97(kod) !== 1) return { durum: 'bozuk' };
  return { durum: 'gecerli', kod, sube: kod.slice(1, 4), kasa: kod.slice(4, 7), zNo: Number(kod.slice(7, 12)), no: Number(kod.slice(12, 17)), dogrulama: kod.slice(17, 20) };
}

/** Fişin altındaki okunur yazı: dörtlü gruplar ("1234 5678 9012 3456 7890 12") */
export const fisKoduGorunumu = (kod: string): string => kod.replace(/(\d{4})(?=\d)/g, '$1 ');
