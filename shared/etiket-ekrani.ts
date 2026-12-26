import type { Etiket, EtiketAlanlari, EtiketDpi, NoktaMm, RuloBoyu } from './etiket';
import type { EtiketDili, Koyuluk } from './etiket-dil';
import type { EtiketYaziciSinifi } from './etiket-yazici';

/**
 * Etiket bas ekranının (/etiket) ve `/api/etiket` uçlarının ortak tipleri. Yalnız etiket basımı açık mağazada kullanılır;
 * tutarlar kuruş
 */

/** Kaydırma sınırı ve adımı (mm) */
export const KAYDIRMA_EN_COK = 2;
export const KAYDIRMA_ADIMI = 0.5;

/**
 * Üstü çizilecek eski fiyatın kaynağı: `panel`, panelin (ya da Yönetim › Ürünler'in) liste fiyatı; `son`, panel göndermiyorsa
 * ürünün son etiketindeki fiyat (shared/etiket-raf.ts `eskiFiyatBul`)
 */
export const ESKI_FIYAT_KAYNAKLARI = ['panel', 'son'] as const;
export type EskiFiyatKaynagi = (typeof ESKI_FIYAT_KAYNAKLARI)[number];
export interface EskiFiyat {
  kaynak: EskiFiyatKaynagi;
  tutar: number;
}

/** Listeye eklenebilen ürün: kasanın o anki kaydı */
export interface EtiketUrunuDTO {
  productId: string;
  ad: string;
  /** Renk ve ebat: "Beyaz · 200x220"; yoksa boş */
  nitelik: string;
  barkod: string | null;
  sku: string | null;
  fiyat: number;
  /** Liste fiyatı ya da (panel göndermiyorsa) son etiketteki fiyat, satış fiyatından büyükse */
  eski: EskiFiyat | null;
  birim: string;
  /** Kasada gizli: listede ve aramada çıkmaz, okutulunca eklenir */
  gizli: boolean;
  /** "İndirimli fiyat ver" bağlantısı için ürünün kaynağı (shared/urun-kaynagi.ts `panelUrunAdresi`) */
  extSource: string | null;
  extId: string | null;
  siteMenuId: string | null;
  /**
   * Raftaki etiketi eskimiş ya da indirim etiketi olan ürünün etiket sayısı stoktan gelmişti, kişi stoğu göremez: raftakileri sayıp
   * sayısını kendi yazar, yazmadan basılmaz (`etiket_sayilmali`)
   */
  sayiGizli?: true;
}

export interface EtiketListesiDTO {
  satirlar: EtiketUrunuDTO[];
  toplam: number;
  sayfa: number;
  sayfaBoyu: number;
}

/**
 * Raftaki etiketlerin listeleri (shared/etiket-raf.ts): fiyatı değişenler, rafta indirim etiketi olanlar, indirimi bitenler.
 * `rafta` öbürlerini dışlamaz: indirimi biten ürünün etiketi kaldırılana dek raftadır
 */
export const RAF_LISTELERI = ['degisen', 'rafta', 'biten'] as const;
export type RafListesiAdi = (typeof RAF_LISTELERI)[number];
export type RafSayilariDTO = Record<RafListesiAdi, number>;

/** Adetten 1 etiket çıkmasının ya da sayının kısılmasının nedeni (shared/etiket-adet.ts `etiketSayisi`) */
export type SayiNotu = 'bilinmiyor' | 'sifir' | 'eksi' | 'olculu' | 'cok';
/** Ürünün satış alanındaki ya da belgede gelen adedi ve ondan basılacak etiket. `adet` null: stokta kaydı yok */
export interface EtiketSayisi {
  adet: number | null;
  kopya: number;
  not: SayiNotu | null;
}
/** Ürün kimliğiyle satış alanındaki adet (POST /etiket/sayilar; yalnız `stok.yonet`) */
export interface EtiketSayilariDTO {
  sayilar: Record<string, EtiketSayisi>;
}
/** Panelin uygulanan belgesinin mağazaya getirdiği ürünler (GET /etiket/belge/:belge; yalnız `stok.yonet`) */
export interface EtiketBelgesiDTO {
  belge: number;
  satirlar: { productId: string; gelen: EtiketSayisi }[];
}

export interface RafUrunuDTO extends EtiketUrunuDTO {
  /** Raftaki etikette yazan fiyat ve (indirim etiketiyse) üstü çizili fiyat */
  raftaki: { fiyat: number; eski: number | null };
  /** O etiketten basılan sayı, en az 1: yenisinden de bu kadar gerekir. Sayısı kişiye gizliyse (`sayiGizli`) 0: öneri yok */
  kopya: number;
  /** `kopya` stoktan gelmişti */
  stoktan?: true;
  /** İndirimi biten ürünün alttaki ürün etiketi bugünkü fiyatla: yeniden basmadan kapatılabilir */
  alttaki: boolean;
}
export interface RafListesiDTO extends Omit<EtiketListesiDTO, 'satirlar'> {
  satirlar: RafUrunuDTO[];
}

/** Basılmayan satırın nedeni: fiyatı 0, artık satışta değil, fiyatı baskı sırasında değişti */
export type AtlamaNedeni = 'sifir' | 'yok' | 'degisti';
export interface AtlananDTO {
  productId: string;
  ad: string;
  neden: AtlamaNedeni;
  /** Değişmeden önceki haliyle yazıcıya giden etiket: fiyatı artık geçerli değil, atılıp yeniden basılmalı. 0: hiç basılmadı */
  gonderilen: number;
  /** Fiyat değişince yazıcının belleğinden silinen eski etiketler: silinmeden birkaçı çıkmış olabilir, kaçı bilinmez */
  belirsiz: number;
}

/**
 * Yazıcının beklediği iş: kâğıt, şerit, kapak, duraklatma düğmesi, ısınan kafanın soğuması, çıkan etiketin alınması (etiketi
 * ayıran yazıcı), etiketin hizalanması ya da yanıt
 */
export type BeklemeNedeni = 'kagit' | 'serit' | 'kapak' | 'durakladi' | 'sicak' | 'alinmadi' | 'hizala' | 'yanit';
export type EtiketIsAsamasi = 'suruyor' | 'bekliyor' | 'yarida' | 'bitti' | 'iptal';

export interface EtiketIsiDTO {
  id: string;
  at: number;
  asama: EtiketIsAsamasi;
  neden: BeklemeNedeni | null;
  /** Yazıcıya gönderilen etiket ve işin bütün etiketi */
  gonderilen: number;
  toplam: number;
  /**
   * Yarıda kalan işte sürmeden önce sorulur: yazıcıya en son giden bu etiketler çıktı mı. Sorulacak bir şey yoksa null.
   * `once`: ondan önce gidip çıktığı bilinmeyenler (yazıcının belleğindeydi); soru hepsi içindir
   */
  sonEtiket: (AdliEtiket & { once?: AdliEtiket[] }) | null;
  /** İptal istendi, yazıcıdaki öbeğin bitmesi bekleniyor */
  iptalEdiliyor: boolean;
  atlanan: AtlananDTO[];
  /** "Tekrar bas" için işin satırları */
  satirlar: IsinSatiri[];
  /** Durdurulan işte basılmayı bekleyen etiketler; fiyatı değiştiği için geçersiz çıkanlar ve yazıcıdan silinenler bütün sayısıyla */
  kalan: IsinSatiri[];
  /** Yazıcının belleğinde en çok bu kadar çıkmamış etiket var (yazıcının son söylediği; söylemiyorsa 0). Kapanan işte de çıkmayı sürdürürler */
  yazicida: number;
  /** Onlardan birinin sayısı stoktan geldi (önceki işin etiketi de olabilir); yalnız stoğu görene gider */
  yazicidaStoktan?: true;
  /** Fiyat değişince yazıcının belleğinden silinip yeniden gönderilen etiketler: birkaçı iki kez çıkabilir */
  yinelenen: number;
  /** Kapanan işin, fiyat değişince yazıcının belleğinden silinen etiketleri: yeniden basılmalı (silinmeden birkaçı çıkmış olabilir) */
  silinen: SilinenEtiketDTO[];
  /** Çıktığını yazıcının bildirmediği etiketler (yazıcı kapandı, çıkarıldı ya da sayacı durdu): kişi bakar */
  bilinmeyen: AdliEtiket[];
  /** İşin satırlarından birinin sayısı stoktan geldi (server/services/etiket-stok.ts) */
  stoktan?: true;
  /** Öyle iş, stok yetkisi olmayana: sayılar yalnız var (1) ya da yok (0), `satirlar` boş, `kalan`da yalnız elle yazılanlar */
  sayiGizli?: true;
  /** Kalan etiketlerinin sayısı kişiye gizli ürünlerin adları: onları stok yetkisi olan biri listeye ekler */
  gizliKalan?: string[];
  /** Kapanan işin kaybı (geçersiz kalan, silinen, çıktığı bilinmeyen) artınca değişen işaret: kapatılan kart yeniden görünür. Sayı taşımaz */
  kayipIsareti?: string;
}
export interface AdliEtiket {
  ad: string;
  kopya: number;
  /** Sayı stoktan geldi; stok yetkisi olmayana yerine `sayiGizli` gider, `kopya` yalnız var (1) ya da yok (0) */
  stoktan?: true;
  /** `stoktan` satırda sayının elle yazılan yanı: stok yetkisi olmayana yalnız o gider */
  elle?: number;
  sayiGizli?: true;
}
export interface SilinenEtiketDTO extends IsinSatiri {
  ad: string;
  /** Kendi fiyatı değişti (önceki bir işin etiketi): çıkan olduysa eski fiyatı taşır */
  degisti: boolean;
}
export interface IsinSatiri {
  productId: string;
  kopya: number;
  eski: boolean;
  /** Sayı stoktan geldi; stok yetkisi olmayana yerine `sayiGizli` gider ve `kopya` 1'dir */
  stoktan?: true;
  /** `stoktan` satırda sayının elle yazılan yanı: stok yetkisi olmayana yalnız o gider */
  elle?: number;
  /** Ürünün adı, yalnız `kalan`ın `stoktan` satırında (`gizliKalan`) */
  ad?: string;
  sayiGizli?: true;
}

/**
 * Yazıcının seçilmesini durduran neden: `fis_secili` kişinin seçtiği fiş yazıcısı (hiçbir zaman alınmaz), `fis` fişler
 * şu an kendiliğinden ondan çıkıyor (onay ister), `kapi` seçili fiş yazıcısı mı anlaşılamıyor (kişiye sorulur)
 */
export type EtiketYaziciEngeli = 'fis_secili' | 'fis' | 'kapi';

export interface EtiketCihaziDTO {
  yol: string;
  /** Üretici ve model ya da Windows'taki adı; ikisi de yoksa boş */
  ad: string;
  sinif: EtiketYaziciSinifi;
  /** Desteklenmeyenin nedeni */
  neden: 'dil' | 'cozunurluk' | null;
  engel: EtiketYaziciEngeli | null;
  bagli: boolean;
  /** Zebra'yı başka bir program (çoğu zaman kendi Windows yazıcısı) tutuyor: AsilPOS ona ulaşamıyor */
  baskaProgram: boolean;
}

export interface EtiketYaziciDurumuDTO {
  kopru: 'kapali' | 'desteklenmiyor' | 'baslatiliyor' | 'hazir' | 'hata';
  /** Deneme yazıcısı: kâğıda bir şey basılmaz */
  sanal: boolean;
  /** Bağlı etiket yazıcısı; takılı değilse null */
  bagli: { ad: string } | null;
  /** Seçilmiş ama takılı olmayan yazıcının adı */
  kopuk: string | null;
  dil: EtiketDili | null;
  /** Yazıcının dili modelinden bilinmiyor: deneme etiketinden sonra sorulur */
  dilSorulur: boolean;
  /** Basılan çözünürlük: yazıcının söylediği, kişinin yanıtı ya da adındaki. null: bilinmiyor, önce deneme etiketi basılır */
  dpi: EtiketDpi | null;
  /** Yarım etiket gönderildi: yazıcı kapatılıp açılana dek basılmaz */
  yarim: boolean;
  /** Süren deneme etiketi ya da hizalama */
  deneme: DenemeDurumuDTO | null;
  cihazlar: EtiketCihaziDTO[];
  /** Windows'un varsayılan yazıcısı hâlâ etiket yazıcısı: fiş için kasa penceresi yeniden açılmalı */
  fisPenceresi: boolean;
  /** Bu kasada fiş yazıcısı yok (yalnız etiket yazıcısı var) */
  fisYazicisiYok: boolean;
}

/** `bekliyor`: yazım 15 saniyede bitmedi, yazıcı `neden`i bekliyor */
export interface DenemeDurumuDTO {
  asama: 'suruyor' | 'bekliyor';
  neden: BeklemeNedeni | null;
}

export interface EtiketAyariDTO {
  rulo: RuloBoyu;
  sag: number;
  asagi: number;
  ters: boolean;
  koyuluk: Koyuluk;
  /** Yazıcının bastığı en büyük genişlik (mm); null: basılabilen her boydan geniş ya da bilinmiyor. Rulodan darsa etiket bu genişlikte çizilir */
  enCok: number | null;
  /** Yazıcının milimetredeki noktası: önizleme yazıcının çözünürlüğünde çizilir */
  nokta: NoktaMm;
  /** Zebra'nın kendi dikey kaydırması yok sayılır. Kapalıyken alan hiç yoktur */
  ustSifir?: boolean;
  /** Etikette nelerin yazacağı: yalnız varsayılandan farklı olanlar. Hepsi varsayılansa alan hiç yoktur */
  alanlar?: EtiketAlanlari;
  /** Kullanılan ölçünün ve etikette yazanların sürümü: iş, kişinin önizlemede gördüğüyle başlar */
  surum: number;
}

export interface EtiketEkraniDTO {
  yazici: EtiketYaziciDurumuDTO;
  ayar: EtiketAyariDTO;
  is: EtiketIsiDTO | null;
  /** Ürünlerin panelden (ya da siteden) son alındığı an */
  urunlerAlindi: number | null;
  gunAcik: boolean;
  /** Etiket sayısı satış alanındaki adetten seçilebilir: stok bu şubede açık ve kişi stoğu görür. Değilse alan yok */
  stokAdedi?: true;
}

/**
 * Listedeki ürünlerin kasadaki son hali ve sunucunun kurduğu etiketi (indirimdeyse eski fiyatıyla): istemci yazıcıya
 * gidenle aynı çizimle gösterir. Artık satışta olmayan üründe ikisi de null
 */
export interface EtiketOnizlemeDTO {
  etiketler: { productId: string; urun: EtiketUrunuDTO | null; etiket: Etiket | null }[];
}

/** Uygun ürün seçili değilken "Etiketin içeriği" kartının gösterdiği örnek: indirim etiketi, şubenin dilinde ve parasıyla. Basılmaz */
export interface EtiketOrnegiDTO {
  etiket: Etiket;
}

/** `fiyat_degisti` yanıtının satırları: kasanın şimdiki fiyatları */
export interface DegisenFiyatDTO {
  productId: string;
  fiyat: number;
  eski: EskiFiyat | null;
}

/** "Etiket nasıl çıktı?": çerçeve küçük kaldıysa 300 dpi, taştıysa 203 dpi denenir */
export const DENEME_YANITLARI = ['duzgun', 'kucuk', 'tasti', 'bozuk'] as const;
export type DenemeYaniti = (typeof DENEME_YANITLARI)[number];

/** Deneme etiketinin ve yanıtının sonucu: `sor` doğruysa etiketin nasıl çıktığı sorulur */
export interface DenemeSonucuDTO {
  dil: EtiketDili | null;
  /** Etiketin çizildiği çözünürlük, yazıcı kendininkini söylemediyse: çerçevenin boyu da sorulur. null: yalnız düzgün mü */
  dpi: EtiketDpi | null;
  sor: boolean;
  /** Yazıcı 15 saniyede almadı; yazım sürüyor */
  bekliyor: boolean;
  /** Yazıcının bildirdiği engel: gönderildi ama etiket çıkmamış olabilir */
  neden: BeklemeNedeni | null;
}
