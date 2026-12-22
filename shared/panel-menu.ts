/**
 * Menünün Asil yönetim panelinden alınması: kasa ile ekranın paylaştığı saf kurallar (docs/03-ENTEGRASYON.md §4e).
 * Şubenin kipi panelin ayarıdır; kasa onu bağlantı sorusunun ve menü ucunun yanıtından öğrenir.
 */
import { cevir, type Dil } from './dil/index.js';

/** Şubenin kipi: kasa menüyü nereden alır. `site` bugünkü davranış ve varsayılan */
export const MENU_KIPLERI = ['site', 'karma', 'panel'] as const;
export type MenuKipi = (typeof MENU_KIPLERI)[number];

/**
 * Kasanın uygulayabildiği kipler. `panel`e (ürünün ve fiyatın yalnız panelden alınması) panel o kipi isteyince geçilir: gün
 * kapalıyken, engelleyen satır yokken ve elle dönüşün kilidi yokken kasa kendisi (GEÇ-OTO), ya da yetkili kullanıcı "Menüyü
 * tamamen panelden al"la (kasada ya da Uzaktan'dan; aynı koşullar, yedekten sonra). `panel`den `karma`ya dönüş ters etiketlemedir (docs/03-ENTEGRASYON.md §4f)
 */
export const UYGULANAN_KIPLER = ['site', 'karma', 'panel'] as const;
export type UygulananKip = (typeof UYGULANAN_KIPLER)[number];

/**
 * Menü kipi yetenek seviyesi (MO-51a; docs/03-ENTEGRASYON.md §4f "Menü kipini bilmeyen sürüme inilmez"). Kasanın kipleri
 * uygulama biçimini değiştiren her PR (yeni kip, bir kipin anlamı: site eşitlemesinin daralması, ürün kilidi, ters
 * etiketleme; `panel.menu` kaydının şeması) bunu **bir artırır**. Kasa kendi seviyesini veri klasörüne
 * (guncelleme/menu-kipi.json) ve Merkez nabzına yazar, derleme kanala (surum.json `menuKipSeviyesi`); kip `site` değilken
 * seviyesi kayıttakinden düşük derleme kurulmaz. Böyle bir PR geri alınınca (revert) seviye de kendiliğinden düşer: daha
 * yeni numaralı ama kipi eski biçimde uygulayan derleme panel kipindeki kasaya gitmez. Güncelleyicinin kopyası
 * scripts/kasa/windows/kurulum/guncelle.mjs `MENU_KIP_SEVIYESI` (tests/menu-kipi-uyumu.test.ts eşitliğini denetler)
 */
export const MENU_KIP_SEVIYESI = 1;

/** "Menüyü panelden almayı dene" raporunun satır türleri (tasarım §5.3) */
export type GecisSatirTuru =
  /** Kasadaki site ürünü ↔ panel kalemi (`siteMenuId`); alanları aynı */
  | 'eslesen'
  /** Eşleşen üründe fiyat, L ya da KDV farklı (engeller) ya da ad, kategori farklı (uyarı) */
  | 'alan-farki'
  /** Kasada satışta, panelin bu şubeye listesinde olmayan (ya da menüsünden kaldırılmış) site ürünü (engeller) */
  | 'kasada-var'
  /** Kasada kapalı duran, panelin listesinde olmayan eski site ürünü: yeniden etiketlenmez, menüden kaldırılmış sayılır */
  | 'eski-site'
  /** Panelde var, kasada yok: geçişte açılır */
  | 'panelde-var'
  /** Aynı site kalemi iki yerde (iki panel kalemi ya da iki kasa ürünü): geçiş onu iki kez bağlardı (engeller) */
  | 'cakisan'
  /** Kaynağı boş (kasada açılmış) ürün: yerel kalır */
  | 'yerel'
  /**
   * Kasada görünen yerel ürünün aynı adlı (ya da elle eşlenmiş) siteli/panelli ikizi var (MARINA-İKİZ, shared/menu-ikiz.ts;
   * engeller): kasa yerel kopyayı satar, panelin fiyatı ona gelmez. Bu türü bilmeyen panel satırı adıyla gösterir
   */
  | 'ikiz';

export interface GecisSatiri {
  tur: GecisSatirTuru;
  /** Ürünün ya da kalemin adı */
  ad: string;
  /** Kasadaki ürünün kimliği (yoksa null) */
  urunId: string | null;
  /** Panelin kalem kimliği (yoksa null) */
  panelId: string | null;
  siteMenuId: string | null;
  /** İnsan diliyle ayrıntı ("kasada ₺195,00, panelde ₺190,00") */
  detay: string;
  /** Geçişi engeller mi */
  engeller: boolean;
}

/** "Menüyü panelden almayı dene"nin raporu. Rapor hiçbir ürünü yazmaz; kasada son rapor `sync_state` › `panel.menu`'de durur */
export interface GecisRaporu {
  /** Raporun anı (kasanın saati, ms) */
  at: number;
  /** Panelin listesinin işareti */
  isaret: string;
  /** Panelin o anki kipi (listenin `kaynak`ı) */
  kaynak: MenuKipi;
  /** Kasanın o anki kipi */
  kip: UygulananKip;
  sayilar: {
    eslesen: number;
    alanFarki: number;
    kasadaVar: number;
    eskiSite: number;
    paneldeVar: number;
    cakisan: number;
    yerel: number;
    /** Zaten panelden gelen (geçiş döneminde açılmış) ürünler */
    zatenPanel: number;
    /** Görünen yerel ürünün siteli/panelli ikizi (engeller); bu işten önceki raporda yok */
    ikiz?: number;
  };
  /** Engelleyen satır ve genel neden sayısı; 0 ise geçiş yapılabilir */
  engelleyen: number;
  /** Satıra bağlı olmayan engeller (liste tam değil, bozuk kalem, panel kipi `site`) */
  genel: string[];
  /** Eşleşen satırlar dışındakiler (engelleyenler önce); en çok `GECIS_SATIR_SINIRI` */
  satirlar: GecisSatiri[];
  /** Listede gösterilemeyen satır sayısı */
  kesilen: number;
  /**
   * Özetin panele gidişi: `panel` panel aldı, `yalniz-kasa` panelde uç yok (404; P6'dan önce), `hata` gidemedi; null
   * gönderilmedi
   */
  panele?: 'panel' | 'yalniz-kasa' | 'hata' | null;
}

/** Raporda en çok bu kadar satır tutulur (durum kaydı ve ekran küçük kalsın) */
export const GECIS_SATIR_SINIRI = 200;

/** Son geçişin ya da geri dönüşün kaydı (durum kartı) */
export interface GecisKaydi {
  /** `panel`: panele geçildi; `geri`: kasa geçiş dönemine döndü */
  yon: 'panel' | 'geri';
  at: number;
  /** Yeniden etiketlenen ürün sayısı */
  urun: number;
  /** Geçişte açılan ürün sayısı */
  yeni: number;
  /** Geçişte menüden kaldırılmış sayılan eski site ürünleri */
  eskiSite: number;
  /** Önceden alınan yedeğin dosya adı */
  yedek: string | null;
  /** Kim: kişinin adı ya da "Asil yönetim paneli" */
  kim: string;
}

/** Panelin söylediği kip; tanınmayan ya da olmayan değer null (kip değişmez) */
export function menuKipiOku(v: unknown): MenuKipi | null {
  return (MENU_KIPLERI as readonly unknown[]).includes(v) ? (v as MenuKipi) : null;
}

/** Menü işaretinin biçimi `"<yazım sayacı>.<fiyat anı>"`; panel başka biçimi yok sayar, kasa da */
export const MENU_ISARET_DESENI = /^\d{1,10}\.\d{1,12}$/;

/**
 * Durum kartındaki "Menünün kaynağı" metni (panelin Şube ayarları'ndaki satırla aynı söz), ekranın dilinde. `site`: kasa
 * siteye bağlı mı
 */
export function menuKaynagiMetni(kip: MenuKipi, site: boolean, dil: Dil = 'tr'): string {
  if (kip === 'panel') return cevir(dil, 'entegre.kaynak.panel');
  if (kip === 'karma') return cevir(dil, site ? 'entegre.kaynak.karmaSite' : 'entegre.kaynak.karmaKasa');
  return cevir(dil, site ? 'entegre.kaynak.site' : 'entegre.kaynak.kasa');
}

/** `GET /api/sync/status` › `panelMenu`: Yönetim › Site ve Asil paneli'ndeki kart (eski sunucu göndermez) */
export interface PanelMenuDurumu {
  /** Kasa panele bağlı mı (adres, anahtar, şube); değilse menü ucuna hiç istek gitmez */
  bagli: boolean;
  /** Kasa siteye bağlı mı (kaynak metni için) */
  site: boolean;
  /** Kasanın uyguladığı kip */
  kip: UygulananKip;
  /** Panelin son söylediği kip; hiç söylemediyse ya da tanınmıyorsa null */
  istenen: MenuKipi | null;
  /** Gün kapanınca uygulanacak kip */
  bekleyen: UygulananKip | null;
  /** Kip uygulanamadıysa nedeni (yedek alınamadı) */
  kipHata: string | null;
  /** Kaynağı Asil yönetim paneli olan, şubenin menüsündeki ürün sayısı */
  urun: number;
  /** Kaynağı panel olup şubenin menüsünden kaldırılmış ürün sayısı */
  kaldirilan: number;
  /** Son başarılı eşitleme (değişiklik olmayan yoklama dahil) */
  lastSuccessAt: number | null;
  lastError: string | null;
  lastErrorAt: number | null;
  /** Hata olmayan durum bilgisi (panel menü göndermiyor gibi) */
  not: string | null;
  /** Son listede atlanan kalemler */
  uyari: string | null;
  /** Son "Menüyü panelden almayı dene" raporu (eski sunucu göndermez) */
  rapor?: GecisRaporu | null;
  /** Son geçiş ya da geri dönüş (eski sunucu göndermez) */
  gecis?: GecisKaydi | null;
  /** Gün açık mı: geçiş yalnız gün kapalıyken (eski sunucu göndermez) */
  gunAcik?: boolean;
  /**
   * Geri dönüşten sonra site menüsü henüz eşitlenmedi ve otomatik menü eşitleme kapalı (K4b): elle eşitleme önerisi.
   * Yoksa null (eski sunucu göndermez)
   */
  siteOnerisi?: string | null;
  /**
   * Kasada "Menüyü yine siteden al" dendi (yalnız kasadaki düğme): panel `panel` demeye devam etse de kasa kendiliğinden yeniden geçmez
   * (GEÇ-OTO; eski sunucu göndermez)
   */
  kilit?: boolean;
}
