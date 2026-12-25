/**
 * Panelden stok belgesi (KP-16b; sözleşme docs/03-ENTEGRASYON.md §4l "Mağaza stok belgeleri"): sözleşmenin kasa tarafında
 * paylaşılan sabitleri ve Yönetim › Stok'un "Panelden gelen belgeler" kartının verisi. Kural ve hesap sunucudadır
 * (server/services/stok-belgesi.ts, server/sync/stok-belgesi.ts); burada yalnız adlar ve biçim.
 */

/**
 * Kasanın bildiği sözleşme seviyesi (bağlantı sorgusundaki `stok`; konuşulan seviye bununla panelinkinin küçüğü). 2: çıkış
 * nedeni `numune` (S-14); panel `numune`'u yalnız seviyesi 2 ve üstü olan kasaya gönderir. 3: iç depolar ve depo transferi
 * (liste yanıtının `depolar`'ı, belgenin `depo` ve `hedefDepo`'su, tür `transfer`, bildirimlerin `depoBakiyeleri`'si,
 * bekleme nedeni `depo_yok`); panel bunları yalnız konuşulan seviye 3 ve üstündeyken verir, kasa da yalnız o seviyede yazar.
 * 4: denemenin devri (`uygulananlar` ve `gecis` uçları); belge listesi ve öbür bildirimler seviye 3'teki gibidir
 */
export const STOK_BELGE_SEVIYESI = 4;
/** İç depoların ve depo transferinin geldiği seviye: altında `depolar` okunmaz, depolu belge `seviye` ile bekler */
export const STOK_DEPO_SEVIYESI = 3;
/**
 * Denemenin devri (sözleşme §4l "Denemenin devri"): panelin `uygulananlar` ve `gecis` uçları yalnız bu seviyeyle konuşulur.
 * Kasa ile panelin ikisi de bu seviyeyi bilmedikçe kasa bu uçlara gitmez
 */
export const STOK_DEVIR_SEVIYESI = 4;

export const STOK_BELGE_TURLERI = ['sayim', 'mal_kabul', 'cikis', 'transfer'] as const;
export type StokBelgeTuru = (typeof STOK_BELGE_TURLERI)[number];

/** `durum` bildiriminin nedenleri (sözleşme › Bildirimler, neden tablosu; `depo_yok` seviye 3'ten) */
export const STOK_BEKLEME_NEDENLERI = ['yeniden_hesap', 'egitim_degisti', 'urun_yok', 'onceki_belge', 'seviye', 'bicim', 'depo_yok'] as const;
export type StokBeklemeNedeni = (typeof STOK_BEKLEME_NEDENLERI)[number];

/** `uygulandi` bildiriminde uygulanmayan satırın nedeni */
export const STOK_UYGULANMAMA_NEDENLERI = ['urun_yok', 'hizmet'] as const;
export type StokUygulanmamaNedeni = (typeof STOK_UYGULANMAMA_NEDENLERI)[number];

/** Çıkış belgesinin nedenleri (`numune` seviye 2'den); tanınmayan değer `seviye` ile bekler */
export const STOK_CIKIS_NEDENLERI = ['hasar', 'kayip', 'tedarikciye_iade', 'ic_kullanim', 'numune', 'diger'] as const;

/** Yönetim › Stok › "Panelden belgeleri al" en sık bu arayla (sunucu da denetler) */
export const STOK_BELGE_ELLE_MS = 30_000;
/** Yönetim › Stok açılınca liste en sık bu arayla çekilir */
export const STOK_BELGE_EKRAN_MS = 60_000;

/**
 * Kasadan okutma (KP-55; sözleşme §4l › Bildirimler `olaylar`, Sıklık): okutmalar 20 olayda ya da 2 sn'de bir
 * toplu gider. Kasada tek okutmanın adedi en çok bu kadar (panelin sınırı 100.000); okunan kod en çok 80 karakter (panelin
 * `BARKOD_EN_COK`'u)
 */
export const STOK_OLAY_TOPLU = 20;
export const STOK_OLAY_BEKLE_MS = 2_000;
export const STOK_OLAY_ADET_EN_COK = 9_999;
export const STOK_OLAY_KOD_EN_COK = 80;
/** Yanıtı kaybolup sonradan gönderilen okutmanın anı en çok bu kadar geriye yazılır (`gecikme`; POST …/okut) */
export const STOK_OLAY_GECIKME_EN_COK_MS = 7 * 86400_000;

/**
 * Görünmeyen karakterler (panelin `GORUNMEZ`'i, Asil yönetim paneli src/lib/perakende/katalog.ts): denetim (Cc, ör. GS1 ayırıcı
 * `\x1D`), biçim (Cf), eşi olmayan vekil (Cs), göz ardı edilebilen karakterler ve braille boşluğu
 */
const GORUNMEZ = /[\p{Cc}\p{Cf}\p{Cs}\p{Default_Ignorable_Code_Point}\u2800]/gu;

/**
 * Okunan kodun gönderilen hali: panelin `aramaMetni`'yle aynı kural (görünmeyen karakterler atılır, NFC, baştaki ve sondaki
 * boşluk atılır, iç boşluklar teke iner). Yalnız görünmeyen karakterden oluşan kod boş kalır (kasada 400; panele gitmez)
 */
export function okutmaKodu(s: string): string {
  return s.replace(GORUNMEZ, '').normalize('NFC').trim().replace(/\s+/g, ' ');
}

/**
 * Kasadan okutulabilen açık belge türleri (KP-55a mal kabul, KP-55b sayım, KP-55c stok çıkışı). Depo transferi kasada
 * okutulmaz: panelde yapılır, kasaya tamamlanınca gelir
 */
export const STOK_OKUTMA_TURLERI = ['sayim', 'mal_kabul', 'cikis'] as const;
export type StokOkutmaTuru = (typeof STOK_OKUTMA_TURLERI)[number];

/** Sayımın kapsamı: mağazanın (ya da sayılan yerin) tamamı ya da seçilen bölümler */
export const STOK_SAYIM_KAPSAMLARI = ['tam', 'bolum'] as const;
export type StokSayimKapsami = (typeof STOK_SAYIM_KAPSAMLARI)[number];

/** Panelde açık belge (belge listesinin `acik`'i): yalnız başlık. Beklenen adet kasaya hiç gelmez (kör sayım) */
export interface StokAcikBelgeDTO {
  belge: number;
  tur: StokOkutmaTuru;
  /** Yalnız sayımda */
  kapsam?: StokSayimKapsami;
  /** Belgenin panelde seçilen iç deposunun adı. Mağaza'daki belgede ve bu alanı göndermeyen eski panelde yok */
  yer?: string;
  /** Panelde açıldığı an (ms) */
  acildi: number;
}

/**
 * Kasadan okutma: `gitti` panel aldı, `yazilmadi` panel belgeyi kapattı ya da kaydı kabul etmedi, `denetle` gönderim gitti
 * ama panel o gönderimin bazı okutmalarını yazmadı (yanıt yalnız sayı verir: hangileri olduğu kasada bilinmez)
 */
export type StokOkutmaDurumu = 'bekliyor' | 'gitti' | 'yazilmadi' | 'denetle';

export interface StokOkutmaDTO {
  id: string;
  /** Kasadaki ürünün adı (kasada bilinmeyen kodda null) */
  ad: string | null;
  /** Okunan kod (elle seçimde de ürünün barkodu) */
  barkod: string | null;
  adet: number;
  at: number;
  durum: StokOkutmaDurumu;
  /** Bu olay bir geri alma: geri aldığı olayın kimliği */
  geriAlinan: string | null;
  /** Olay sonradan geri alındı */
  geriAlindi: boolean;
}

/**
 * GET /api/stock/belge/:belge (eski adı /api/stock/mal-kabul/:belge): bu kasanın o belgeye okuttukları (en yenisi üstte).
 * Beklenen adet ve stok taşımaz (kör sayım)
 */
export interface StokBelgeOkutmalariDTO {
  belge: number;
  /** Belge kasanın son aldığı listede hâlâ açık (değilse yeni okutma gönderilmez) */
  acik: boolean;
  okutmalar: StokOkutmaDTO[];
  /** Bu kasadan okutulan net adet (yazılmayanlar hariç) */
  toplam: number;
  bekleyen: number;
  yazilmadi: number;
  /** Panelin yazmadığı okutma sayısı (`denetle` durumlu gönderimlerin toplamı) */
  eksik: number;
  /** Kasa deneme modunda (kurulum modu ya da eğitim cihazı): okutma kapalı */
  egitim: boolean;
}

/** Uygulanan belge (Yönetim › Stok) */
export interface StokUygulananBelgeDTO {
  belge: number;
  tur: StokBelgeTuru;
  surum: number;
  /** Kasada uygulandığı an */
  at: number;
  egitim: boolean;
  /** Uygulanmayan satır sayısı (kasada karşılığı yok ya da hizmet) */
  uygulanmayan: number;
  /** Panel uygulandı bildirimini aldı */
  bildirildi: boolean;
}

/** Kasada bekleyen belge ve nedeni */
export interface StokBekleyenBelgeDTO {
  belge: number;
  tur: StokBelgeTuru | null;
  surum: number;
  neden: StokBeklemeNedeni;
  /** Tutmayan satır, kasada olmayan ürün ya da önceki belge sayısı */
  sayi: number | null;
  at: number;
}

/** Denemenin devri: panele giden `gecis` mesajlarının durumu */
export interface StokDevirDurumuDTO {
  /** Panele gitmeyi bekleyen mesaj sayısı */
  bekleyen: number;
  /** Sıradaki mesajın son hatası (hiç denenmediyse ya da hata yoksa null) */
  hata: string | null;
  /** Panel sıradaki mesajı kabul etmedi: günde bir ve "Panelden belgeleri al"da yeniden denenir */
  reddedildi: boolean;
  /** Panelin gerçek stok saymadığı belgeler: panelde yok, iptal edilmiş ya da yeniden sayılıyor */
  yok: number[];
  /** Panelin başka bir kasanın saydığı belgeler */
  baskaKasa: number[];
  /** Panel kasayı başka bir şubenin sayıyor: sıradaki mesaj saatte bir yeniden denenir */
  yanlisSube?: true;
  /** Kasanın önceki şubesinin gitmemiş mesajları: bu şubeden gitmez, yenilerini bekletmez */
  oncekiSube?: { sayi: number; subeler: string[] };
}

/** GET /api/stock/belgeler */
export interface StokBelgeDurumuDTO {
  /** Panel bağlantısı tanımlı ve şube seçili */
  bagli: boolean;
  /** Panelin son bağlantı yanıtı stok işaretini taşıdı */
  panelStok: boolean;
  /** Son çekim denemesi ve başarısı */
  sonDeneme: number | null;
  sonBasari: number | null;
  /** Son denemenin hatası (yoksa null) */
  hata: string | null;
  /** Elle çekime kalan süre (ms; 0: hemen) */
  elleKalan: number;
  uygulananlar: StokUygulananBelgeDTO[];
  bekleyenler: StokBekleyenBelgeDTO[];
  /** Panele gitmeyi bekleyen bildirim sayısı (okutmalar hariç: onlar belgenin penceresinde) */
  gidecek: number;
  /** Panelde açık sayım, mal kabul ve stok çıkışları (kasadan okutulabilir) */
  acik: StokAcikBelgeDTO[];
  /** Yalnız bekleyen `gecis` mesajı ya da panelin gerçek saymadığı belge varken */
  devir?: StokDevirDurumuDTO;
  /** Yalnız eski sayımların ayrıntısı panelden alınamadıysa: neden ve ayrıntısı için cevap alınmamış sayım sayısı */
  arsiv?: { sayi: number; hata: string };
  /** Yalnız panelde gerçek stok olup bu kasada bulunmayan belge varken: belge numaraları */
  eksik?: number[];
}

// ─── Eksik belgeleri geri getirme (server/services/stok-geri-getir.ts) ──────

/**
 * Panelde olup kasada olmayan belgenin durumu: `hazir` geri getirilebilir; `urun_yok` ve `depo_yok` belgenin bir ürünü ya da
 * deposu bu kasada bulunana kadar bütünüyle bekler; `okunamadi` bu sürüm belgeyi tanımıyor
 */
export type StokGeriDurumu = 'hazir' | 'urun_yok' | 'depo_yok' | 'okunamadi';

export interface StokEksikBelgeDTO {
  belge: number;
  tur: StokBelgeTuru | null;
  /** Kasada uygulandığı an (kasa saati) */
  at: number;
  /** Panelde deneme stoğunda */
  egitim: boolean;
  durum: StokGeriDurumu;
  satir: number;
  /** Kasada bulunmayan ürünlerin barkodu, yoksa stok kodu ya da panel numarası (ilk 20) ve toplamı */
  eksikUrunler: string[];
  eksikUrun: number;
  uyarilar: StokGeriUyarisi[];
}

/**
 * Belgeyi seçmeden önce bilinmesi gereken (yalnız bilgi: kasa hiçbir belgeyi kendisi seçmez ve seçimi engellemez):
 * - `yazildi`: aynı malı yazan `belgeler`'den biri ile bu belgeden biri uygulanırken öbürü kasada yoktu;
 *   `yazilmis_olabilir`: kasada mıydı, bilinmiyor
 * - `bekleyen`: panelde açık mal kabul ya da stok çıkışı, kasada bekleyen onaylı belge (`belgeler`); aynı malı yazabilir.
 *   `bekleyen_sayim`: kasada bekleyen onaylı sayım; malı iki kez yazmaz, uygulanınca sayılan adedi getirir
 * - `silindi`: stoğu bilerek silen temiz başlangıçtan önceki belge; `silinmis_olabilir`: deneme sonra bitmiş, kaydı kasada yok
 * - `satis`: veritabanı belgeden sonra bir yedekten yüklendi, yedekten sonraki satışlar kasada yok
 * - `bilinmiyor`: belgeden sonra kasadan (kendisi ya da başka) belge gitmiş, götüren olay kayıtlı değil; aradaki satışlar da kasada olmayabilir
 */
export type StokGeriUyariTuru = 'yazildi' | 'yazilmis_olabilir' | 'bekleyen' | 'bekleyen_sayim' | 'silindi' | 'silinmis_olabilir' | 'satis' | 'bilinmiyor';
/**
 * Aynı malı yazmış olabilen `belgeler` karşısında patrona söylenen:
 * - `secme`: onlar kasada; mal yeniden girildiyse bu belge seçilmez. `biri`: onlar da eksik; yalnız bir taraf seçilir
 * - `sayim`: bu belge onların yazdığı yerin sonraki sayımı, geri gelince adedi düzeltir. `sonraki_sayim`: o sayım onlar, eksik.
 *   `kasadaki_sayim`: o sayım onlar, kasada; saydığı adet bu belge gelse de kalır, belgenin geri kalanı seçilmeden gelmez
 */
export type StokGeriOnerisi = 'secme' | 'biri' | 'sayim' | 'sonraki_sayim' | 'kasadaki_sayim';
export interface StokGeriUyarisi {
  tur: StokGeriUyariTuru;
  /** Yalnız `yazildi` ve `yazilmis_olabilir`de; belgelerin önerisi ayrıysa uyarı öneri başına birdir */
  oneri?: StokGeriOnerisi;
  /** Yalnız `yazildi`, `yazilmis_olabilir`, `bekleyen` ve `bekleyen_sayim`da */
  belgeler: number[];
}

/** GET /api/stock/geri-getir (yalnız patron). `acik` false: kasa ya da panel henüz bilmiyor, panele istek gitmedi */
export interface StokGeriListesiDTO {
  acik: boolean;
  belgeler: StokEksikBelgeDTO[];
  /** Altındaki gün sayım düzeltilmeden silinmiş sayımlar: panelin arşiviyle düzeltilecekler, karar verilemeyen ürünü olanlar ve arşivde bulunmayanlar */
  onarim: number;
  kararsiz: number;
  onarilamayan: number;
  /** Şubenin iç deposu var: panel açık depo transferini kasaya bildirmez, pencere bunu söyler */
  depoVar: boolean;
}

export interface StokGeriSatiriDTO {
  productId: string;
  name: string;
  barcode: string | null;
  sku: string | null;
  /** İç depo; Mağaza'da (satış alanı) null */
  depo: { id: number; name: string } | null;
  once: number;
  sonra: number;
  /** `belge`: geri gelen belgenin hareketi; `sayim`: sayımın farkı yeniden hesaplandı; `sifirlandi`: sayımda bulunmadı */
  neden: 'belge' | 'sayim' | 'sifirlandi' | 'degismedi';
  belirsiz: boolean;
  rafaBak: boolean;
}

/** POST /api/stock/geri-getir/onizle: geri getirmenin kendisi geri alınan bir işlemde çalıştırılır, hiçbir şey yazılmaz */
export interface StokGeriOnizlemeDTO {
  parmak: string;
  /** Adedi değişecek ürün sayısı */
  degisen: number;
  /** Önce karar verilemeyenler, sonra rafta bakılacaklar, sonra öbürleri */
  liste: StokGeriSatiriDTO[];
  /**
   * Kasadaki bir sayım, bulmadığı ürünü sıfırlıyor; `adet` o sayımda kasada görünen, eksi de olabilir. `geri`: ürün geri
   * gelen bir belgeden; değilse sayımın kendisi onarılıyor
   */
  sifirlanan: { name: string; depo: string | null; adet: number; belge: number; geri: boolean }[];
  /** Seçilenlerin uyarıları; kasada olmayan ve seçilmeyen belge aynı malı yazmaz, burada adı geçmez */
  uyarilar: Pick<StokEksikBelgeDTO, 'belge' | 'tur' | 'uyarilar'>[];
  /** Karar verilemeyen ürün ya da listede uyarısı olan belge var: geri getirme "Gördüm" (`gordum`) ister */
  listeGorulmeli: boolean;
  /** Bütünüyle düzeltilen sayımlar */
  onarim: number;
  /** Düzeltmesi panele yazılamayan ürünlerin adları */
  panelDisi: string[];
}

/** POST /api/stock/geri-getir */
export interface StokGeriSonucuDTO {
  backup: string;
  belgeler: number[];
  /** Bütünüyle düzeltilen ve karar verilemeyen ürünü kalan sayımlar */
  onarim: number;
  kararsiz: number;
  degisen: number;
  /** Rafta bakılacak ürünlerin adları */
  kontrol: string[];
  /** Geri gelen belgelerden sonra yedekten dönülmüş: yedekten sonraki satışlar bu kasada yok */
  satisEksik: boolean;
  panelDisi: string[];
}
