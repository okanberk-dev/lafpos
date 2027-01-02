import type { HandoverRecipient } from './teslim';
import type { OffDeviceTotals, OrderTotals, SplitState } from './order-calc';
import type { Permission, Role } from './permissions';
import type { PlatformId } from './platforms';
import type { ServiceMode } from './service-mode';
import type { RoomBookingSnapshot, SiteKaraokeBooking } from './karaoke';
import type { TableCallDTO } from './site-alerts';
import type { HistoryBoot } from './gecmis';
import type { SubeProfili } from './profil';
import type { ParaProfili } from './money';
import type { Dil } from './dil';
import type { UrunNiteligi } from './urun-alanlari';
import type { UyariKod } from './uyari-kodlari';
import type { ElleBekleyen } from './elle-islem';
import { TUKENDI_KASA } from './eski-adlar.js';

/** Sunucu ile arayüz arasındaki veri biçimleri. Para alanları kuruş. */

export type Size = 'M' | 'L' | 'TEK';

export interface SelectedOption {
  groupId: string;
  /** Grup adı: "Süt" */
  group: string;
  /** Sitedeki grup anahtarı: milk | roast | syrup | extraShot | sugar */
  groupKey: string | null;
  itemId: string;
  /** Seçenek adı: "Yulaf" */
  name: string;
  /** Sitedeki kimlik: "oat" */
  code: string | null;
  /** Birim başına fark fiyatı */
  price: number;
  qty: number;
}

export interface MeDTO {
  id: string;
  name: string;
  role: Role;
  color: string;
  permissions: Permission[];
  maxDiscountPct: number;
  /** Kişinin ekran dili, yalnız seçilmişse (src/lib/dil.ts `kisiDiliniKur`); yoksa ekran cihazın ya da şubenin dilinde */
  dil?: Dil;
  /** AsilPOS Uzaktan: üyenin gördüğü tek şube var (kaydındaki kapsam; api/_kapsam.ts). Dil seçmediyse hesap ekranları da şubenin dilinde. Öteki üyelerde, sahipte ve kasada alan yok */
  tekSube?: true;
}

export interface UserLite {
  id: string;
  name: string;
  role: Role;
  color: string;
  active: boolean;
}

export interface SectionDTO {
  id: string;
  name: string;
  sort: number;
}

export interface TableDTO {
  id: string;
  sectionId: string;
  name: string;
  seats: number;
  shape: 'square' | 'rect' | 'round' | 'bar';
  x: number;
  y: number;
  w: number;
  h: number;
  kind: 'masa' | 'oda';
  hourlyRate: number | null;
  siteTableCode: string | null;
  /** Masanın QR kodu (shared/table-qr.ts); yoksa null */
  qrCode: string | null;
  sort: number;
}

export interface StationDTO {
  id: string;
  name: string;
  kind: 'bar' | 'mutfak' | 'diger';
  color: string;
}

export interface CategoryDTO {
  id: string;
  name: string;
  subtitle: string | null;
  color: string;
  sort: number;
  stationId: string | null;
  customizable: boolean;
  extKey: string | null;
  active: boolean;
}

/** Ürünü (ve kategoriyi) kim yönetiyor: site eşitlemesi ya da Asil yönetim paneli; kasada açılanın kaynağı boştur */
export type ProductSource = 'laffogato' | 'panel';

export interface ProductDTO {
  id: string;
  categoryId: string;
  name: string;
  shortName: string | null;
  description: string | null;
  price: number;
  priceL: number | null;
  kdvRate: number;
  /**
   * Vergi kodu (KP-6b; shared/vergi.ts): yalnız profilinde vergi bölümü olan kasada (Kenya), kodsuz ürünün kodu orandan
   * çözülmüş olarak. Türkiye'de alan hiç yok (null olarak da gelmez)
   */
  taxCode?: string;
  stationId: string | null;
  color: string | null;
  image: string | null;
  active: boolean;
  /** Tükendi'yi kim kapattı: 'site' ise kasiyer açamaz (Sitede satışta değil), yalnız menü yetkisi olan */
  soldOutBy: typeof TUKENDI_KASA | 'site' | null;
  hidden: boolean;
  favorite: boolean;
  sort: number;
  tags: string[];
  allergens: string[] | null;
  barcode: string | null;
  isService: boolean;
  portionsLeft: number | null;
  extSource: ProductSource | null;
  extId: string | null;
  /**
   * laffogato.net kaleminin kimliği (kaynak ne olursa olsun); siteye bağlı değilse null. Bu alanı tanımayan eski bir
   * sunucunun yanıtında yoktur: `siteMenuIdOf` (shared/urun-kaynagi.ts) o zaman kaynağa bakar
   */
  siteMenuId?: string | null;
  /**
   * Bu şubenin menüsünden kaldırıldı (an, ms): sitede bu şubede listelenmiyor ya da menüden kaldırıldı, sitede silindi
   * ya da Asil yönetim panelinde şubenin menüsünden çıktı. Satış ekranı, arama, Tükenenler ve Uzaktan'ın listesi
   * göstermez; Yönetim › Ürünler'de "Kaldırılanlar"da durur. Ürün silinmez. Eski sunucunun yanıtında alan yoktur
   * (`menudenKaldirildi`, shared/urun-kaynagi.ts)
   */
  extRemovedAt?: number | null;
  posName: string | null;
  // ── Mağaza ürün alanları (KP-13; shared/urun-alanlari.ts). İsteğe bağlı: alan boşsa kayıtta HİÇ yoktur (null değil), kafe
  // kasasının yanıtı bayt bayt aynı kalır. Yalnız mağaza kasasında yazılır ──
  /** Stok kodu (SKU); büyük harfle, tek boşluklu saklanır (`urunKoduYaz`); mağaza kasasında ürünler arasında tekil */
  sku?: string;
  /** Grup kodu (`urunKoduYaz`): aynı grup kodunu taşıyan ürünler birbirinin çeşididir (renk, ebat) */
  groupCode?: string;
  /** Nitelikler (ad ve değer; yazımda en çok 8 çift, okumada sonraki sürümün daha uzun listesi de: `niteliklerOku`) */
  attributes?: UrunNiteligi[];
  /** Satış birimi kodu (`SATIS_BIRIMLERI`; bilinmeyen kod yeni sürümden kalmış olabilir) */
  saleUnit?: string;
  /** Liste fiyatı (üstü çizili eski fiyat): alt birim, KDV dahil; satış fiyatından küçük değil */
  listPrice?: number;
  /** Son bilinen yer, panelin yazdığı gibi ("Raf 3 · Arka depo: R1"); adet taşımaz. AsilPOS Uzaktan'ın özetinde yok */
  shelf?: string;
  /** Yalnız rapor.maliyet yetkisi olana dolu gelir */
  cost?: number | null;
  /** Bağlı seçenek grupları (sıralı) */
  optionGroupIds: string[];
}

export interface OptionItemDTO {
  id: string;
  name: string;
  code: string | null;
  price: number;
  isDefault: boolean;
  maxQty: number;
  allergens: string[];
  /** Kasada Tükendi: seçenek penceresinde gri, kasa satışı almaz (409 `option_sold_out`) */
  soldOut: boolean;
}

export interface OptionGroupDTO {
  id: string;
  name: string;
  kind: 'single' | 'multi' | 'counter';
  required: boolean;
  maxSelect: number;
  extKey: string | null;
  items: OptionItemDTO[];
}

export interface PaymentMethodDTO {
  id: string;
  name: string;
  /** `mobil`: mobil para (M-Pesa; KP-8), yalnız profili varsayılan olmayan şubede seçilir (shared/profil.ts `mobilParaAcik`) */
  kind: 'nakit' | 'kart' | 'yemek' | 'havale' | 'cari' | 'online' | 'diger' | 'mobil';
  zField: 'cash' | 'card' | 'meal_card' | 'online' | 'other';
  channel: string | null;
  color: string;
  /**
   * Tahsilat yolu (shared/yemek-karti.ts `tahsilatYolu`, sunucu varsayılanı uygulanmış): yemek kartında `harici` cihaz
   * dışında (telefon uygulaması), öteki türlerde hep `cihaz`. Eski sunucuda yok
   */
  collectVia?: 'cihaz' | 'harici';
  /**
   * İşlem kodu ayarı (KP-18; shared/islem-kodu.ts): `istege` isteğe bağlı, `zorunlu` kodsuz ödeme alınmaz. Yalnız profili
   * varsayılan olmayan kasada ve ayarı olan türde gelir; yoksa kod sorulmaz
   */
  reference?: 'istege' | 'zorunlu';
}

export interface HappyHourDTO {
  id: string;
  name: string;
  days: number[];
  start: string;
  end: string;
  percent: number;
  categoryIds: string[];
  productIds: string[];
  active: boolean;
}

export interface BusinessDayDTO {
  id: string;
  date: string;
  zNo: number;
  openedAt: number;
  openedByName: string | null;
  openingCash: number;
  closedAt: number | null;
  /** Gün sonundan sonra yeniden açıldıysa son açılış anı */
  reopenedAt?: number | null;
  /** Gün sonu kurulum modunda alındı (true, eğitim günü) ya da gerçek (false); null açık ya da işaretten önce kapandı.
   * lafmaliyet'e yalnız false giden gün gider */
  trainingDay?: boolean | null;
  /** Günün değişim sayısı (mağaza; yalnız kasanın gün raporunda ve sıfırdan büyükken) */
  exchanges?: number;
}

export interface PublicSettings {
  businessName: string;
  businessAddress: string;
  businessPhone: string;
  receiptHeader: string;
  receiptFooter: string;
  /** Adisyonda (hesap fişi) bağlı müşterinin adı yazılsın mı (varsayılan kapalı; müşteri yoksa hiç yazılmaz) */
  receiptCustomerName: boolean;
  /** Ödeme alınınca fiş yazıcısından işyeri nüshası: kalem dökümü, bar ve hazırlık için (kasa bilgisayarında; varsayılan açık) */
  receiptStoreCopy: boolean;
  /**
   * Ödeme alınınca müşteri nüshası: sipariş no büyük (çağrı için), kalemler, "mali değeri yoktur". Yazarkasa bağlıyken
   * de basılır (kasa bilgisayarında; varsayılan açık)
   */
  receiptInfoSlip: boolean;
  /**
   * Fişi yazdırma penceresi açmadan doğrudan ağdaki fiş yazıcısına gönder (server/lib/escpos.ts; varsayılan açık).
   * Yazıcının ağ adresi yoksa ya da ulaşılamazsa tarayıcıdan basılır. A4 masa kartları hep tarayıcıdan
   */
  receiptDirect: boolean;
  /**
   * Müşteriye verilen satış fişinde ve iade fişinde KDV dökümü (varsayılan açık). Z, X, vardiya ve banka kâğıtları ile
   * raporlar bu ayara bakmaz. Açılış verisinde yalnız kapalıyken gelir: alan yoksa açık
   */
  receiptVat?: boolean;
  /**
   * Fişin sağ güvenlik payı (mm, 0–12): yazıcı sağ kenarı kesiyorsa fişin gövdesi sağdan bu kadar daralır, sol kenar yerinde.
   * Açılış verisinde yalnız 0 değilken gelir: alan yoksa 0
   */
  receiptRightMargin?: number;
  serviceRate: number;
  autoLockMinutes: number;
  /** Kasa, bar ve tablet ekranı kararmasın (Screen Wake Lock) */
  keepAwake: boolean;
  /**
   * Kasa içi asistan (KEL-4; docs/ASISTAN-SES.md): kasada yazılı asistan, satış ve ödeme dahil. Varsayılan kapalı; AsilPOS
   * Uzaktan bağlı ve bulutta kasa ajanı tanımlıyken çalışır. Eski sunucu göndermez (kapalı sayılır)
   */
  asistan?: boolean;
  /** Ürün kartlarında sitedeki görsel (küçük kopyası kasa sunucusunda) */
  productImages: boolean;
  /**
   * Seçenekleri sor: iki boylu üründe boy düğmesi hemen ekler; `zorunlu` (varsayılan) zorunlu seçimi olan üründe
   * (Türk kahvesinde şeker), `hep` seçeneği olan her üründe seçenek penceresini o boy seçili açar
   */
  askOptions: 'zorunlu' | 'hep';
  voidReasons: string[];
  compReasons: string[];
  /** Ödenmez kapanış gerekçeleri (personel yemeği, patron hesabı; ciro dışı) */
  odenmezReasons: string[];
  /** Zayi gerekçeleri (döküldü, yanlış hazırlandı, bozuk; ciro dışı, ayrı raporlanır) */
  zayiReasons: string[];
  discountReasons: string[];
  /** Hazır indirim nedenine dokununca yazılan yüzde (adisyon ve kalem indirimi); 0: kapalı, yüzde elle */
  discountPresetPct: number;
  quickCash: number[];
  sizeLabels: { M: string; L: string };
  requireDayOpen: boolean;
  /**
   * Banknot banknot sayım (kaç tane 200'lük, 100'lük…): açıkken Gün sonu, Kasa föyü ve Vardiya devri adet adet sayımı
   * da sunar. Varsayılan kapalı: her yerde yalnız toplam nakit girilir, sunucu banknot adedi beklemez ve saklamaz
   */
  banknoteCount: boolean;
  /**
   * Kapanış saati ("SS:DD", İstanbul saati); null: kapalı. Gün açıkken kapanışa 30 dakika kala gün sonu yetkisi olanın
   * ekranında sağ altta "Gün sonu al" bildirimi çıkar (src/components/ClosingReminder.tsx). 05:00'ten önceki saat ertesi
   * güne düşer (gece yarısını aşan kapanış; `closingAtMs`)
   */
  closingTime: string | null;
  kitchenWarnMinutes: number;
  kitchenAlarmMinutes: number;
  roomBillingStepMinutes: number;
  roomMinimumMinutes: number;
  stampGoal: number;
  stampCategoryKeys: string[];
  /** Kurulum modu: giriş ekranında örnek PIN'ler yazar. Canlıya geçince kapatılır */
  demoMode: boolean;
  /** Servis modu: masaya servis (varsayılan), yarı self ya da self servis (shared/service-mode.ts) */
  serviceMode: ServiceMode;
  /** Bahşiş alınır mı (varsayılan kapalı: işletme bahşiş almaz; eski kayıtlardaki bahşiş raporlarda kalır) */
  tipsEnabled: boolean;
  /**
   * Bar ekranı ve "Bara gönder" (operatör 20 Kas 2026; varsayılan açık). Kapalıyken kalem bara ve mutfağa gitmez
   * (istasyonsuz yazılır, teslim sayılır), adisyonda "Bara gönder" yerine "Kaydet", bar ekranı menüde yok
   */
  barEnabled: boolean;
  /** İki ekranlı kasanın müşteriye dönük ekranı (`/musteri-ekrani`): görünüm ve metinler, Yönetim › Müşteri ekranı */
  customerDisplay: CustomerDisplaySettings;
  /**
   * Uzaktan yönetim (docs/UZAKTAN-YONETIM.md; varsayılan açık): AsilPOS Uzaktan'dan personel, PIN, roller, Tükendi ve
   * servis modu değişiklikleri. Kapalıyken kasa uzaktan gelen her işlemi reddeder. Yalnız patron değiştirir (Yönetim ›
   * Ağ ve uzaktan erişim)
   */
  remoteControl: boolean;
}

/** Müşteri ekranının teması: gece (koyu, varsayılan), porselen (açık, sitenin zemini), yeşil (marka yüzeyi) */
/**
 * Harcamanın ödeme yolu (sahibin isteği, 6 Aralık 2026): `nakit` kasadan çıkar (varsayılan, eski kayıtlar);
 * `sirket_karti` şirketin kredi kartıyla ödendi, çekmecedeki nakitten düşmez. Teslim ve giriş hep nakit
 */
export type CashMovePayment = 'nakit' | 'sirket_karti';
export const CASH_MOVE_PAYMENTS = ['nakit', 'sirket_karti'] as const satisfies readonly CashMovePayment[];
/** Ekrandaki adı (kasada "Şirket kartı") */
export const CASH_MOVE_PAYMENT_LABEL: Record<CashMovePayment, string> = { nakit: 'Nakit', sirket_karti: 'Şirket kartı' };
/** Hareket şirket kartıyla ödenmiş harcama mı (kasadan çıkmaz); eski kayıt ve alanı olmayan satır nakit sayılır */
export const isCompanyCardMove = (m: { kind: string; payment?: string | null }): boolean => m.kind === 'harcama' && m.payment === 'sirket_karti';

export const CUSTOMER_DISPLAY_THEMES = ['gece', 'porselen', 'yesil'] as const;
export type CustomerDisplayTheme = (typeof CUSTOMER_DISPLAY_THEMES)[number];

/**
 * Müşteri ekranının özelleştirmesi. Metinler müşteriye görünür; boş başlık varsayılan metne döner. Oturumsuz okunur
 * (`GET /api/public/display-config`): ekran personel PIN'iyle açık durmaz, burada gizli bir şey yoktur.
 */
export interface CustomerDisplaySettings {
  theme: CustomerDisplayTheme;
  /** Karşılama başlığı ("Hoş geldiniz") ve altındaki satır (slogan) */
  welcomeTitle: string;
  welcomeSubtitle: string;
  /** Ödemeden sonraki teşekkür başlığı */
  thanksTitle: string;
  /** Boştayken sırayla dönen kısa duyurular (en çok 6): happy hour, kampanya, uygulama */
  messages: string[];
  /** Karekod (uygulama, menü, Wi-Fi, Instagram); adres boşsa çizilmez */
  qrUrl: string;
  qrLabel: string;
  /** Sağ üstte saat */
  showClock: boolean;
  /** Sipariş satırlarında seçenekler (süt, şurup) */
  showOptions: boolean;
  /**
   * AsilPOS karşılamasının ortasındaki noktalı A (0.97.0; yalnız siteye bağlı olmayan kasada). Yalnız kapalıyken yazılır ve
   * gönderilir: alan yoksa (eski kayıt, eski kasa, açık) işaret çizilir. Köşe imzasını etkilemez
   */
  welcomeMark?: false;
}

/** `GET /api/public/display-config`: müşteri ekranının ayarları ve işletme adı */
export interface DisplayConfigDTO extends CustomerDisplaySettings {
  businessName: string;
  /**
   * Boştayken karşılama yerine sırayla gösterilen görsellerin kimlikleri (shared/musteri-gorselleri.ts; Yönetim › Müşteri
   * ekranı). Boşsa karşılama; eski sunucu göndermez
   */
  images?: string[];
  /** İşletmenin yüklediği logonun kimliği (shared/isletme-logosu.ts), yalnız varken; adresi görsellerinki gibi */
  isletmeLogosu?: string;
  /**
   * Şube profilinin para alanları (KP-5a; shared/money.ts `ParaProfili`): ekran açılış verisini almaz, para biçimini
   * buradan kurar (src/lib/para.ts). Yalnız Türk lirasından farklıysa; yoksa Türk lirası
   */
  para?: ParaProfili;
  /**
   * Şubenin dili (KS17; şube profilinin `dil`'i): ekran cihazın seçtiği dilde değil bu dilde çizilir (kasiyer cihazında
   * başka dil seçse de müşteri şubenin dilini görür). Yalnız Türkçe değilse; yoksa Türkçe
   */
  dil?: Dil;
}

/** Sunucunun açılış verisi yanıtı: mağaza kasasında `products` yok (`urunIsareti` var); istemci `BootstrapDTO`'ya tamamlar */
export type AcilisYaniti = Omit<BootstrapDTO, 'products'> & { products?: ProductDTO[] };

export interface BootstrapDTO {
  me: MeDTO;
  settings: PublicSettings;
  sections: SectionDTO[];
  tables: TableDTO[];
  stations: StationDTO[];
  categories: CategoryDTO[];
  /**
   * Ürünler. Mağaza kasasında (KP-14) sunucunun açılış verisinde yoktur, yerine `urunIsareti` gelir; istemci listeyi
   * GET /api/urunler'den alıp buraya bağlar (src/lib/boot.ts `acilisiTamamla`): ekranlar her kasada burayı okur
   */
  products: ProductDTO[];
  /**
   * Mağaza kasasında ürün listesinin işareti (KP-14; ETag'in tırnaksız hali, maliyet gören ile görmeyende ayrı): değişince
   * liste yeniden istenir. Kafe kasasında ve AsilPOS Uzaktan'ın özetinde alan yok
   */
  urunIsareti?: string;
  optionGroups: OptionGroupDTO[];
  paymentMethods: PaymentMethodDTO[];
  happyHours: HappyHourDTO[];
  users: UserLite[];
  day: BusinessDayDTO | null;
  /**
   * Merkez'deki dükkân adı ve şube kodu (AsilPOS Uzaktan › Merkez'den; server/sync/merkez.ts). Fişin başlığında yazılır.
   * Merkez'e bağlı değilse ya da henüz verilmediyse null (eski sunucu göndermez)
   */
  branch?: { name: string | null; code: string | null } | null;
  /**
   * Kasanın şubesinin adı (ladmin kurulumundan, yoksa şube kimliğinden: "Marina"); gün sonu metninin ve bildirimin
   * başlığında işletme adının yanına yazılır. Şube seçilmediyse null (eski sunucu göndermez)
   */
  branchName?: string | null;
  /**
   * AsilPOS öncesi günler varsa kaynağın adı, ilk ve son günü, gün sayısı
   * (`historyBoot`, shared/gecmis.ts). Raporlar seçili dönem bu günleri kapsamıyorsa "Tarih seç'ten aralığı seçin" ipucunu
   * bundan yazar (yeni istek yok). Geçmişi olmayan dükkânda ve eski sunucuda alan yok
   */
  history?: HistoryBoot;
  /**
   * İşletmenin yüklediği logonun kimliği (shared/isletme-logosu.ts; Yönetim › Müşteri ekranı): fotoğrafsız ürün kartının yer
   * tutucusu. Yalnız logo varken; AsilPOS Uzaktan'ın özetinde yok
   */
  isletmeLogosu?: string;
  /**
   * Şube profili (KP-4; docs/03-ENTEGRASYON.md §4i): ülke, iş türü, para birimi, dil, vergi kodları ve açık özellikler.
   * Yalnız uygulanan profil varsayılan (Türkiye kafesi) değilse; yoksa alan yok ve kasa bugünkü gibi
   */
  profil?: SubeProfili;
  integrations: {
    /** `auto`: "Ödemeyi al" sepeti kendiliğinden cihaza yollar (Yönetim › Yazarkasa POS) */
    okc: {
      provider: 'kapali' | 'tokenx' | 'tokenkablo' | 'pavo' | 'simulator';
      mode: 'anlik' | 'liste';
      auto: boolean;
      /**
       * Kasada seçilince cihaza giden yemek kartı ödeme türleri (AsilPOS ödeme türü kimliği). Pavo'da yalnız cihazın ödeme
       * aracına eşlenenler; Token'da hepsi (cihaz operatörü sorar ya da eşlenen uygulamayı açar). Eski sunucu göndermez
       */
      mealMethods?: string[];
      /**
       * Yalnız Pavo bağlıyken ve gün açıkken: gün kapanınca Pavo'nun banka gün sonu kendiliğinden alınacak mı (sunucunun
       * kararı: `autoEodExpected` ile aynı engeller, cihazın geçici meşguliyeti hariç). Yalnız `true` iken kapanış ekranı
       * kart slibini istemez ve "Pavo alacak" der; `false` ya da yok: kart slibi satırı görünür. Eski sunucu göndermez
       */
      autoEod?: boolean;
      /** `autoEod` false iken kısa neden (ayar kapalı, kurulum modu, cihaz eşleşmemiş, önceki gün sonu belirsiz, gün sonu zaten alınmış) */
      autoEodReason?: string;
      /**
       * Yalnız yazarkasanın ekranı kapalı kasada (şube profili) ve kapatılmamış para uyarısı varken `true`: para uyarısının
       * şeridi yine sorar, ekran kapanmadan önceki uyarı sessizce kaybolmaz. Yoksa o kasa uca hiç istek atmaz
       */
      paraUyarisi?: true;
    };
    /** Kasa bilgisayarında fiş yazıcısı bulundu (Windows kasa kısayolu bildirdi): ödeme sonrası fişler sessiz basılır */
    receiptPrinter: boolean;
    /**
     * Kendiliğinden basılan fiş yalnız doğrudan ağdaki yazıcıya gider, ulaşılamazsa tarayıcıdan basılmaz: Windows'un
     * varsayılanı etiket yazıcısı (yalnız etiket basan mağazada, o durum sürerken; yoksa alan yok)
     */
    receiptDirectOnly?: true;
    laffogatoPanel: boolean;
    lafmaliyetPush: boolean;
    /** Site adresi; boşsa site bağlantısı kurulmadı (LAFFOGATO_URL yok) */
    laffogatoUrl: string;
    /** Yerel damga kartı açık mı (varsayılan kapalı; site bağlantısı kuruluyken hiç açılmaz) */
    localStamps: boolean;
    /** Sitedeki karaoke rezervasyonları okunuyor mu (site bağlantısı, anahtar ve planda oda; §2.4) */
    siteKaraoke: boolean;
    /**
     * Deneme modu (kurulum modu ya da eğitim yazarkasası): satışlar eğitimdir, lafmaliyet'e gitmez. Kabuk her
     * ekranda "Deneme modu" şeridini gösterir (eski sunucu göndermez: şerit yok)
     */
    deneme?: boolean;
    /**
     * Şimdi kapanacak gün eğitim günü mü (`trainingDayNow`: deneme açık ve gerçek kullanım henüz başlamadı): öyleyse
     * gün sonu lafmaliyet'e gitmez. Kasa ekranı "ladmin'e gider" notunu buna göre yazar (eski sunucu göndermez)
     */
    trainingDay?: boolean;
    /**
     * Deneme kapanmış ama "gerçek kullanıma başla" hiç tamamlanmamış (`liveSince` yok): eski sürümde patron PIN'i
     * değişince deneme sessizce kapanıyordu. Patron "Geçişi tamamla" ile bitirir (kayıt silinmez)
     */
    goLivePending?: boolean;
    /**
     * Yeni kasada ladmin doğrulaması internet yokken sonraya bırakıldı (docs/03-ENTEGRASYON.md §4d): kabukta patrona
     * "ladmin doğrulaması bekliyor" şeridi. Yalnız o durumda alan var
     */
    acilisBekliyor?: boolean;
    /**
     * Bu kasa uygulamanın ve webin şubesinin (sitenin `homeBranch`'ı) kasası mı: orada basılan Tükendi uygulamada ve
     * webde de satışı kapatır, ekranlar bunu söyler. Site `homeBranch` göndermediyse (eski site) ya da henüz
     * okunmadıysa alan yok: not yazılmaz
     */
    anaSube?: boolean;
    /**
     * "Menüyü yenile" (`POST /api/sync/menu/refresh`) bu kasada anlamlı mı: menü siteden ya da (`karma` ve `panel` kipinde) Asil
     * yönetim panelinden geliyor. Yalnız true gönderilir; yoksa (eski sunucu da) düğme yok
     */
    menuYenile?: boolean;
    /**
     * Asil yönetim panelinin adresi (yalnız köken) ve kasanın şubesi: ürün satırının "Asil yönetim panelinde aç"
     * bağlantısı (`panelUrunAdresi`, shared/urun-kaynagi.ts). Panel bağlantısı yoksa alan yok
     */
    panel?: { adres: string; sube: string | null };
    /**
     * Menünün kaynağı panelle paylaşılıyor (`karma`) ya da panel (`panel`): siteden gelen ürünün adı, fiyatı, boyu, KDV'si ve
     * kategorisi laffogato.net'in panelinde ya da Asil yönetim panelinde (Ürünler) düzenlenir (`urunDuzenlemeYeri`,
     * shared/urun-kaynagi.ts). `site` kipinde ve eski sunucuda alan yok
     */
    menuKipi?: 'karma' | 'panel';
  };
  serverTime: number;
}

/** Yönetim › Ayarlar ve yedek › Deneme modu (GET /api/admin/deneme; yalnız patron) */
/** Gün sayısı ve tarih aralığı (iş günü, YYYY-MM-DD) */
export interface DayRangeDTO {
  days: number;
  from: string | null;
  to: string | null;
}

export interface DenemeStatusDTO {
  deneme: boolean;
  /** Gerçek kullanımın başladığı an; doluysa deneme verisi silme bir daha çalışmaz */
  liveSince: number | null;
  dayOpen: boolean;
  /** Deneme modu dışında kapanmış gün sayısı: 0 değilse silme yapılmaz */
  realDays: number;
  /**
   * Yarım kalmış geçiş: gerçek kullanım başlamamış (`liveSince` yok) ama gerçek gün var. "Geçişi tamamla" deneme
   * günlerini (`trialDays`) siler, gerçek günlere dokunmaz (isteğe bağlı `earlyRealDays` hariç); başlangıcı yazar,
   * örnek PIN'li hesapları kapatır
   */
  finalizeOnly: boolean;
  /** Kapanmış deneme günleri (eğitim günü ya da işaretsiz): "Geçişi tamamla" bunları siler */
  trialDays: DayRangeDTO;
  /**
   * Bugünden önceki gerçek görünen günler: bütün gerçek günler bugünden önceyse ve gerçek kullanım hiç başlamadıysa
   * pencere "onları da sil" seçeneğini (varsayılan işaretsiz) gösterir; yoksa null
   */
  earlyRealDays: DayRangeDTO | null;
  /** Gerçek olduğu kanıtlı (Pavo fişi, lafmaliyet'e gönderim) ya da kanıtlı günden sonraki, silinmeye önerilmeyen gerçek gün sayısı */
  provenRealDays?: number;
  counts: { orders: number; payments: number; days: number; cashMovements: number; reservations: number; customers: number; platformOrders: number; fiscalReceipts: number; audit: number; /** Mağazanın stoğu: ürün ve hareket; stok kapalıyken 0 */ stockProducts?: number; stockMovements?: number };
  /** Örnek PIN'iyle duran öbür açık hesaplar (bitirince kapanır) */
  samplePinUsers: { id: string; name: string; role: string }[];
  /** Patronun kendi PIN'i örnek PIN: bitirirken yeni PIN zorunlu */
  mustChangeOwnPin: boolean;
  okcProvider: 'kapali' | 'tokenx' | 'tokenkablo' | 'pavo' | 'simulator';
  /**
   * ladmin'den (kasa açılışı) gelen ve "Denemeyi bitir"de işlenecek ilk personel: rol ve ad, PIN yok. Yalnız bekleyen
   * personel varsa (yeni kasa; docs/03-ENTEGRASYON.md §4d)
   */
  ilkPersonel?: { rol: 'patron' | 'mudur' | 'kasiyer'; ad: string }[];
  /**
   * Mağazanın sayımı ve stoğu korunuyor (server/services/stok.ts `korunacakStok`): eski yol (`POST /api/admin/deneme/bitir`)
   * reddeder. Yeni pencere `stokKorunur`'a bakar; bu alanı stoğu koruyan yolu bilmeyen eski sayfa okur ve düğme göstermez.
   * Kafede ve stoğu kapalı mağazada alan yok
   */
  bitirilemez?: 'stok_korunuyor';
  /**
   * Kasa denemeyi stoğu ve sayımları koruyarak bitirebilen sürümde (`POST /api/admin/deneme/bitir-stoklu`). `bitirilemez` ile
   * aynı kasalarda; eski sunucuda alan yok
   */
  stokKorunur?: true;
  /** Stoğu koruyarak bitirmenin şimdiki engeli (yalnız uygulanmış stok belgesi varken); gün açıkken de bilinir */
  stokEngel?: 'stok_kapali' | 'panel_eski' | 'sayim_ayrintisi';
  /** Temiz başlangıç (stoğu da silen, yazılı onaylı yol) sunulabilir: gerçek gün ve gerçek kipte uygulanmış belge yok */
  stokSilinebilir?: true;
}

/** Kasanın deneme ve gerçek günleri */
export type DenemeGunleriDTO = Pick<DenemeStatusDTO, 'finalizeOnly' | 'realDays' | 'trialDays' | 'earlyRealDays' | 'provenRealDays'>;

/** Deneme satışları silinince adedi değişecek ya da rafta bakılacak ürün */
export interface DenemeStokSatiriDTO {
  productId: string;
  name: string;
  barcode: string | null;
  sku: string | null;
  /** İç depo; Mağaza'da (satış alanı) null */
  depo: { id: number; name: string } | null;
  once: number;
  sonra: number;
  neden: 'satis' | 'sayim' | 'sifirlandi' | 'degismedi';
  /** Verinin karar veremediği ürün: adedi rafta sayılmalı */
  belirsiz: boolean;
  /** "Bu rafı bir kez kontrol edin" */
  rafaBak: boolean;
}

/** Denemenin stoğu koruyarak bitirilmesinde kalan ve silinen kayıtların sayısı */
export interface DenemeStokSayilariDTO {
  kalan: { sayim: number; malKabul: number; cikis: number; transfer: number; urun: number; adet: number; musteri: number };
  silinen: { satis: number; odeme: number; iade: number; gun: number; kasaHareketi: number };
}

/**
 * Önizleme (GET /api/admin/deneme/bitir-stoklu; yalnız patron): bitirmenin kendisi geri alınan bir işlemde çalıştırılır,
 * hiçbir şey yazılmaz. `parmak` bitirme isteğiyle geri gelir: kasanın verisi arada değiştiyse bitirme reddedilir
 */
export interface DenemeStokOnizlemeDTO extends DenemeStokSayilariDTO {
  parmak: string;
  /** Adedi değişecek ürün sayısı */
  degisen: number;
  /** Önce karar verilemeyenler, sonra rafta bakılacaklar, sonra öbürleri */
  liste: DenemeStokSatiriDTO[];
  /** Listede karar verilemeyen ürün var: bitirme "Listeyi gördüm" (`gordum`) ister */
  listeGorulmeli: boolean;
  /** Düzeltmesi panele yazılamayan ürünlerin adları (stok kasada doğru, panelin sayım raporunda eski fark kalır) */
  panelDisi: string[];
  /**
   * Pencerenin yalnız sıfırdan büyükken yazdığı sayılar: borcu, damgası ya da ziyareti değişecek müşteri; silinecek denetim
   * satırı, yazarkasa fişi ve paket platformu siparişi; kalacak rezervasyon
   */
  ek: { musteri: number; denetim: number; fis: number; platform: number; rezervasyon: number };
  /** Yarım kalmış geçişin gün aralıkları, durum yanıtındaki adlarıyla: pencere günleri de sayılarla aynı anda okunmuş hâlden yazar */
  gunler: DenemeGunleriDTO;
}

/**
 * Temiz başlangıcın önizlemesi (GET /api/admin/deneme/temiz-baslangic; yalnız patron): stok dahil silinecek her şeyin sayısı,
 * mağaza stoğu açık da kapalı da olsa tablodaki gerçek sayı
 */
export interface DenemeTemizOnizlemeDTO {
  parmak: string;
  /** Silinecek stok belgeleri, eldeki adetler ve müşteriler */
  stok: DenemeStokSayilariDTO['kalan'];
  silinen: DenemeStokSayilariDTO['silinen'];
  /** Stok hareketi satırı */
  hareket: number;
  rezervasyon: number;
  /** Yazarkasa fişi, paket platformu siparişi ve denetim kaydı satırı */
  fis: number;
  platform: number;
  denetim: number;
}

export interface OrderItemDTO {
  id: string;
  productId: string | null;
  name: string;
  size: Size;
  options: SelectedOption[];
  optionsText: string;
  qty: number;
  unitPrice: number;
  basePrice: number;
  kdvRate: number;
  /** Satış anında dondurulan vergi kodu (KP-6b): yalnız dolu kalemde; Türkiye'de alan yok */
  taxCode?: string;
  /** Satış anında dondurulan nitelik özeti ("Mavi · 28 cm"): yalnız dolu kalemde; kafede ve Türkçe mağazada alan yok */
  nitelikOzeti?: string;
  discount: number;
  discountReason: string | null;
  happyHour: boolean;
  complimentary: boolean;
  compReason: string | null;
  /** İkramın türü; ikram değilse null (eski ikramlar 'ikram') */
  compKind: CompKind | null;
  /** Ödenmezde adına yazılan kişi; başka türde ve eski kayıtlarda null */
  compPerson: CompPersonDTO | null;
  voided: boolean;
  voidReason: string | null;
  voidAfterSend: boolean;
  note: string | null;
  stationId: string | null;
  status: 'yeni' | 'hazirlaniyor' | 'hazir' | 'servis';
  /** Ödeme bekliyor (tezgâh satışında "Öde"): bara henüz gitmedi, ödeme alınınca gider */
  held: boolean;
  batch: number;
  sentAt: number;
  readyAt: number | null;
  paidQty: number;
  isService: boolean;
  createdBy: string | null;
  createdAt: number;
}

export interface PaymentDTO {
  id: string;
  methodId: string;
  methodName: string;
  zField: string;
  amount: number;
  tip: number;
  given: number | null;
  change: number | null;
  /** Kalem bazlı ödemede kalemler; `amount` bu adetlere düşen tutar (yazarkasa ve eski ödemelerde yok) */
  items: { itemId: string; qty: number; amount?: number }[] | null;
  customerId: string | null;
  note: string | null;
  userId: string | null;
  userName: string | null;
  createdAt: number;
  refundedAt: number | null;
  refundReason: string | null;
  /** Paylaşımlı hesapta pay: 2/4 */
  shareNo: number | null;
  shareOf: number | null;
  /** İşlem kodu (KP-18: M-Pesa kodu, kart onay kodu); yalnız kodu olan ödemede gelir */
  reference?: string;
}

/**
 * Günün işlem listesinin satırı (KP-18; `GET /cash/days/:id/islem-kodlari`): kodu olan ödemeler ve kod tutan türlerin
 * kodsuz ödemeleri. Kör kasaya gönderilmez
 */
export interface IslemKoduSatiri {
  paymentId: string;
  reference: string | null;
  methodName: string;
  kind: string;
  amount: number;
  tip: number;
  at: number;
  cashier: string | null;
  /** Adisyon ya da satış numarası; açık hesap tahsilatında null */
  orderNo: number | null;
  /** Ödeme iptal edildi (kodu serbest) */
  refunded: boolean;
  /** Önceki günün fişinden değişimle geçen ödeme: bugünün ekstresinde yoktur, karşılaştırmaya girmez (mağaza; yoksa alan yok) */
  exchange?: true;
}

export interface CustomerLite {
  id: string;
  name: string;
  phone: string | null;
  balance: number;
  stamps: number;
  creditLimit: number | null;
}

/** Bütün borçlu müşterilerin özeti (Müşteriler › Borcu olanlar); aramadan ve listenin satır sınırından bağımsız */
export interface BorcOzetiDTO {
  /** Bakiyesi sıfırdan büyük müşteri sayısı */
  sayi: number;
  /** Toplam açık hesap (kuruş); kör kasada (`kasa.rakam` yetkisi yok) alan hiç gelmez */
  toplam?: number;
}

/**
 * GET /api/customers?borclu=1: borçlu müşteriler, en çok borçlu önce (eşit borçta ada göre), ve özet. Satır, süzgeçsiz
 * listenin satırıyla aynı biçim (müşteri kaydı)
 */
export interface BorcluMusterilerDTO<M> {
  musteriler: M[];
  ozet: BorcOzetiDTO;
}

export interface RoomSessionDTO {
  id: string;
  startedAt: number;
  endedAt: number | null;
  hourlyRate: number;
  /** Bağlı site karaoke rezervasyonu (docs/03-ENTEGRASYON.md §2.4); yoksa null */
  bookingId: string | null;
  /** Bağlıysa rezervasyon bloğunun bu oturuma düşen kalanı (dakika) */
  prepaidMinutes: number | null;
  /** Bağlanırken saklanan rezervasyon koşulu (ad ve not yok); ekran güncel durumu sitenin listesinden okur */
  booking: RoomBookingSnapshot | null;
}

/** Kapatılmamış para uyarısının kodu: cihazda alınan ödeme adisyona yazılamadı (K-301), cihaz fişi eksik ödemeyle kapattı (K-302) */
export type ParaUyariKodu = Extract<UyariKod, 'K-301' | 'K-302'>;

/** Bütün ekranlarda duran para uyarısı (`GET /okc/para-uyarilari`; server/okc/para-uyarisi.ts) */
export interface ParaUyarisiDTO {
  /** Fişin kimliği */
  id: string;
  orderId: string;
  /** Adisyon no (veritabanı okunamadıysa null) */
  no: number | null;
  kod: ParaUyariKodu;
  at: number;
  /** K-301: cihazda alınıp adisyona işlenmemiş tutar; K-302: ödemesi olmayan tutar */
  tutar: number | null;
  /**
   * K-301: tutarın adisyona işlenecek kısmı. Açık adisyonda 0: kalemler başka yoldan ödenmiş, para geri verilir. `null`:
   * K-302 ya da hesaplanamadı
   */
  islenecek: number | null;
  /** Adisyon artık açık değil (kapandı ya da iptal edildi): müşteri iki kez ödemiş olabilir */
  kapali: boolean;
  /** K-301: bu para için "geri verildi" denmişti, adisyonda yeri yeniden açıldı: para bizde mi sorulur */
  geri?: boolean;
  /** Hata kaydının satırı */
  kayit: number | null;
}

export interface OrderDTO {
  id: string;
  dayId: string;
  no: number;
  type: 'masa' | 'tezgah' | 'gelal' | 'paket' | 'online';
  status: 'acik' | 'kapali' | 'iptal' | 'birlesti';
  tableId: string | null;
  tableName: string | null;
  customer: CustomerLite | null;
  waiterId: string | null;
  waiterName: string | null;
  guests: number;
  note: string | null;
  openedAt: number;
  closedAt: number | null;
  discountType: 'percent' | 'amount' | null;
  discountValue: number | null;
  discountReason: string | null;
  serviceRate: number;
  total: number;
  paid: number;
  totals: OrderTotals;
  billPrintedAt: number | null;
  billPrints: number;
  /** Adisyonun tamamı ödenmez kapandıysa adına yazılan kişi; yoksa null */
  compPerson: CompPersonDTO | null;
  source: 'pos' | 'laffogato';
  extId: string | null;
  extNo: number | null;
  /** done: AsilPOS'ta son aşamaya getirildi · gone: sitenin listesinden kalktı */
  extStage: 'new' | 'preparing' | 'ready' | 'done' | 'gone' | null;
  extFulfillment: 'table' | 'pickup' | 'delivery' | null;
  extLabel: string | null;
  extPaid: boolean;
  extTotal: number | null;
  scheduledFor: string | null;
  deliveryName: string | null;
  deliveryPhone: string | null;
  deliveryAddress: string | null;
  deliveryStatus: 'hazirlaniyor' | 'hazir' | 'yolda' | 'teslim' | null;
  courierId: string | null;
  cancelReason: string | null;
  /** Yarı self serviste masa no / numaratör ("12"); personel siparişi bu masaya götürür */
  numarator: string | null;
  /** Paket platformundan geldiyse platform ve kısa kod (shared/platforms.ts) */
  platform: PlatformId | null;
  platformCode: string | null;
  items: OrderItemDTO[];
  payments: PaymentDTO[];
  /**
   * Hesap paylaşımı (kişi sayısı, ödenen ve kalan paylar, elle mi); bölünmediyse null. `reset`: elle paylar hesap
   * değiştiği için düştü, paylar yeniden eşit (ekran kısa notla söyler)
   */
  split: (SplitState & { reset: boolean }) | null;
  room: RoomSessionDTO | null;
  version: number;
  updatedAt: number;
  /** Mağazada bekletilen açık satış (KP-15b); beklemeyen satışta ve kafede alan yok */
  bekletme?: { parkedAt: number; parkedBy: string | null; label: string | null };
  /** Cihazda alınmış (K-301, uyarısı kapatıldı), adisyona elle işlenmeyi bekleyen tutar (kuruş), kalemleri ve adetleri; yoksa alan yok */
  elle?: ElleBekleyen;
  /**
   * Satış fişinin iade kodu (KS21; shared/fis-kodu.ts): yalnız mağaza kasasında (iade açık, fiş dili Türkçe değil) ve kasada
   * satılmış satışta. Kafede ve Türkiye'nin fişinde alan yok
   */
  fisKodu?: string;
}

/** Mağazanın bekleyen satışı (KP-15b; GET /api/orders/bekleyenler): satış ekranının "Bekleyen satışlar" listesi */
export interface BekleyenSatisDTO {
  id: string;
  no: number;
  total: number;
  /** Canlı satırların adet toplamı */
  items: number;
  parkedAt: number;
  /** Bekleten kişinin adı */
  parkedBy: string | null;
  /** Kasiyerin verdiği kısa ad */
  label: string | null;
  /** Bekletilmemiş, yarım kalmış satış: `parkedAt` açıldığı an, `parkedBy` açan kişi. Bekletilende alan yok */
  yarim?: true;
}

/**
 * Geri çağırmanın yanıtı (POST /api/orders/:id/geri-cagir): çağrılan satış ve çağıran ekrandaki satışa ne olduğu: `bekletildi`,
 * boş satış açık kaldı (`bos`; hangi cihazın taslağıysa onun kalır), ürünsüz satış kapandı (`kapandi`), yapılacak bir şey
 * yoktu (null). Aynı istek kimliğiyle (`istek`) yinelenen istek ilk yanıtın sonucunu alır
 */
export interface GeriCagirmaDTO {
  order: OrderDTO;
  ekrandaki: 'bekletildi' | 'bos' | 'kapandi' | null;
}

/** Masa planındaki bir masanın canlı durumu */
export interface FloorOrderSummary {
  id: string;
  no: number;
  total: number;
  paid: number;
  guests: number;
  openedAt: number;
  waiterId: string | null;
  waiterName: string | null;
  billPrintedAt: number | null;
  itemCount: number;
  /** Bar/mutfakta bekleyen kalem sayısı */
  pendingKitchen: number;
  /** Hazır olup servis bekleyen kalem */
  readyToServe: number;
  source: 'pos' | 'laffogato';
  roomStartedAt: number | null;
  /**
   * Parasal izi yok (sunucunun `isEmptyOrder`'ı: kalem, iptal edilmiş kalem ve ödeme satırı yok; oda sayacı ve yazarkasa
   * sepeti yok): gün sonu kendiliğinden kapatır, boş tezgâh satışı yeni satışta yeniden kullanılır. Kalemleri iptal
   * edilmiş adisyon `itemCount` 0 olsa da boş değildir, gün sonunu tutar. Eski Uzaktan özetinde yok
   */
  empty?: boolean;
}

/** Sitedeki karaoke rezervasyonu ve sayaca bağlandıysa adisyonu (docs/03-ENTEGRASYON.md §2.4) */
export interface SiteKaraokeBookingDTO extends SiteKaraokeBooking {
  /** Bu rezervasyona bağlı oda sayacı: çalışan, yoksa son duran */
  session: { orderId: string; orderNo: number; tableName: string; active: boolean } | null;
}

/**
 * Oda kutusunun gördüğü site karaokesi. `kapali`: site bağlantısı kurulmadı ya da site karaokeyi AsilPOS'a açmadı;
 * `bekliyor`: bu iş günü için henüz alınmadı; `hata`: son çekim başarısız, eldeki liste gösterilir
 */
export interface SiteKaraokeDTO {
  state: 'kapali' | 'bekliyor' | 'hazir' | 'hata';
  message: string | null;
  /** İş günü (pencere) */
  date: string;
  pulledAt: number | null;
  complete: boolean;
  bookings: SiteKaraokeBookingDTO[];
}

export interface FloorStateDTO {
  tables: Record<string, FloorOrderSummary[]>;
  reservations: { id: string; tableId: string | null; time: string; name: string; guests: number; status: string }[];
  /**
   * Sitedeki bugünkü karaoke rezervasyonları (odayı tutanlar; site bağlantısı yoksa boş). Oda türündeki masaların
   * hepsine aittir: sitede tek karaoke odası var. Eski Uzaktan özetinde yok
   */
  siteKaraoke?: SiteKaraokeBookingDTO[];
  /**
   * Sitedeki açık masa çağrıları (uygulamada "Garson çağır", su, peçete), en eskisi önce; masa kartında rozet. Site
   * bağlantısı yoksa boş. Eski Uzaktan özetinde yok
   */
  siteCalls?: TableCallDTO[];
  /** Masaya bağlı olmayan açık siparişler (tezgah, gel-al, paket, online) */
  others: (FloorOrderSummary & { type: string; label: string })[];
}

export interface KitchenTicketItem {
  id: string;
  name: string;
  size: Size;
  optionsText: string;
  qty: number;
  note: string | null;
  status: 'yeni' | 'hazirlaniyor' | 'hazir' | 'servis';
  voided: boolean;
  stationId: string | null;
  sentAt: number;
  startedAt: number | null;
  readyAt: number | null;
  /** Teslim anı (bar geçmişi; eski sunucu göndermez) */
  servedAt?: number | null;
}

export interface KitchenTicket {
  key: string;
  orderId: string;
  orderNo: number;
  batch: number;
  label: string;
  type: string;
  source: 'pos' | 'laffogato';
  waiterName: string | null;
  note: string | null;
  sentAt: number;
  scheduledFor: string | null;
  /** Masa no / numaratör: fişte numara yerine "Masa 12" */
  numarator: string | null;
  /** Paket platformunun siparişi: teslimi platformun akışında, bar ekranında Teslim edildi düğmesi yok (eski sunucu göndermez) */
  platform?: PlatformId | null;
  /**
   * Tahsil edilecek bir şey yok: hesap kapandı ya da tamamı ödendi, ya da fişin bütün canlı kalemleri kalemi seçilerek
   * ödendi ya da ikram (tezgâh satışı ödeme alınınca bara düşer): fişte "Ödendi"; eski sunucu göndermez
   */
  paid?: boolean;
  /**
   * Bar geçmişi (`GET /kitchen?history=1`; öteki görünümlerde ve eski sunucuda yok): fişin hazır olduğu an (kalemlerin
   * en geçi; sitenin kendi akışında ilerleyen online siparişte bilinmez, null), hepsi teslim edildiyse teslim anı,
   * "Hazır" ve "Teslim edildi" diyenlerin adı
   */
  history?: { readyAt: number | null; servedAt: number | null; readyBy: string | null; servedBy: string | null };
  items: KitchenTicketItem[];
}

/**
 * Ciro dışı kapanan kalemin türü: müşteriye ikram, ödenmez (personel yemeği, patron hesabı) ya da zayi (döküldü,
 * yanlış hazırlandı, bozuk). Üçü de ödenmez, cirodan düşer; raporda ve Z'de ayrı görünür (shared/comp.ts).
 */
export type CompKind = 'ikram' | 'odenmez' | 'zayi';

/** Ödenmezin bağlandığı kayıtlı kişinin türü: personel (kullanıcı) ya da müşteri */
export type CompPersonKind = 'user' | 'customer';

/**
 * Ödenmez yazılan kişi: tür, kimlik ve yazıldığı andaki adının kopyası (kişi sonradan silinse ya da adı değişse de
 * kayıt okunur). Yalnız AsilPOS'ta kalır: lafmaliyet'e, siteye ve müşteri ekranına gitmez. Maliyet yetkisi olmayana
 * başkasının adına yazılmış personel ödenmezinde kimlik boş, ad "Personel" gelir (personel tutarı)
 */
export interface CompPersonDTO {
  kind: CompPersonKind;
  id: string;
  name: string;
}

/** Kişi bazında ödenmez (rapor, Z): kimin adına, kaç adet, menü değeri. Kişisi olmayan eski kayıtta tür ve kimlik boş */
export interface OdenmezPersonDTO {
  kind: CompPersonKind | null;
  /** Gösterilmeyen personelde (maliyet yetkisi yok) null, adı "Personel" */
  id: string | null;
  name: string;
  qty: number;
  amount: number;
}

/** lafmaliyet Kasa raporundaki ödeme alanı */
export type ZField = 'cash' | 'card' | 'meal_card' | 'online' | 'other';

/** Gün sonu (Z) ya da ara rapor (X) özeti. Tutarlar kuruş. */
export interface ZSummary {
  orders: number;
  receipts: number;
  guests: number;
  gross: number;
  discounts: number;
  /** Ciro dışı kalemler (ikram ve ödenmez birlikte; lafmaliyet'e off_revenue) */
  complimentary: number;
  /** Ciro dışının ödenmez kısmı (personel yemeği, patron hesabı); eski Z'lerde yok */
  odenmez?: number;
  /** Ciro dışının zayi kısmı (döküldü, yanlış hazırlandı, bozuk); eski Z'lerde yok */
  zayi?: number;
  /** Ödenmezin kişi bazında dökümü (kapanmış adisyonlar); eski Z'lerde yok. lafmaliyet'e gitmez */
  odenmezPeople?: OdenmezPersonDTO[];
  voided: number;
  voidAfterSendCount: number;
  service: number;
  netSales: number;
  /**
   * `oncekiGunden` ve `oncekiGundenAdet` (0.104.0): `amount` ve `count`'un önceki günün fişinden değişimle geçen kısmı;
   * bugün cihazdan geçmedi, sayım ekranı ayırır (src/lib/cashCount.ts `slipRows`). `ayniCekimAdet`: bugünün fişi değişince
   * bölünen ödemenin fazladan sayılan satırları (cihazda tek işlem). Yalnız nakit dışı türde ve böyle bir değişim varsa;
   * panele gitmez
   */
  payments: { methodId: string; name: string; zField: ZField; channel: string | null; count: number; amount: number; tips: number; oncekiGunden?: number; oncekiGundenAdet?: number; ayniCekimAdet?: number }[];
  byZField: Record<ZField, number>;
  /**
   * Yazarkasadan geçmeyen kart ve nakit (bahşiş hariç; shared/order-calc.ts `offDeviceTotals`): `byZField`'ın kart ve
   * nakdinin, mali fişi yazarkasada kesilmemiş kısmı. Eski Z'lerde yok: ekran ve fiş satırı yazmaz, sıfır göstermez
   */
  offDevice?: OffDeviceTotals;
  /** KDV dökümü: oran başına; vergi kodlu şubede oran ve kod başına (`code`, KP-6b; Türkiye'de alan yok) */
  kdv: { rate: number; code?: string; exempt?: true; gross: number; base: number; kdv: number }[];
  tips: number;
  cariSales: number;
  cariCollections: number;
  cashIn: number;
  cashOut: number;
  handedOver: number;
  /**
   * Teslimin alıcıya göre dökümü (shared/teslim.ts `handoverByRecipient`; Σ amount = handedOver). Yalnız teslim varken;
   * eski Z'lerde ve teslimsiz günde yok. Alıcısız eski teslim "Belirtilmemiş"
   */
  handedOverBy?: HandoverRecipient[];
  /**
   * Şirket kartıyla ödenen harcamaların toplamı (kuruş; kasa hareketinin `payment` = `sirket_karti`): `cashOut`'a ve
   * beklenen nakde girmez, kasadan çıkmaz. Yalnız böyle harcama varken; eski Z'lerde ve olmayan günde yok
   */
  companyCard?: number;
  openingCash: number;
  expectedCash: number;
  countedCash: number | null;
  cashDiff: number | null;
  onlineOrders: number;
  onlineTotal: number;
  topProducts: { name: string; qty: number; amount: number }[];
  byUser: { userId: string; name: string; orders: number; amount: number }[];
  openOrdersAtClose: number;
  /**
   * Önceki gün iadeleri (KP-17a; mağaza kasası): bu iş gününde önceki günlerin fişinden yapılan iade belgeleri. Ciroyu
   * (`netSales`, ödeme ve KDV dökümü) değiştirmez, ayrı blok; nakit iade `expectedCash`'ten düşülmüştür. Yalnız iadesi olan
   * günde; eski Z'lerde ve kafede yok
   */
  oncekiGunIadeleri?: OncekiGunIadeleri;
  /**
   * İptal edilen açık hesap tahsilatları (KS33; iptal ucu yalnız mağazada): sayı ve toplam (kuruş). `cariCollections`'a ve
   * beklenen nakde girmez (tahsilat hiç olmamış gibi), Z'de ayrı satır. Yalnız iptali olan günde; eski Z'lerde ve kafede yok
   */
  cariIptalleri?: { count: number; total: number };
}

/** Z'nin önceki gün iadeleri bloğu (tutarlar kuruş, pozitif) */
export interface OncekiGunIadeleri {
  count: number;
  total: number;
  /** Nakit iade (kasadan çıkan) */
  cash: number;
  payments: { methodId: string; name: string; zField: ZField; kind: string; channel: string | null; count: number; amount: number }[];
  kdv: { rate: number; code?: string; exempt?: true; gross: number; base: number; kdv: number }[];
  docs: { id: string; no: number; at: number; orderNo: number; originalDate: string; originalZNo: number; reason: string; late: boolean; total: number; lines: { name: string; qty: number; amount: number; restock: boolean }[] }[];
}

/** İade ekranının arama sonucu: önceki günün kapanmış fişi */
export interface IadeAramaSatiri {
  orderId: string;
  orderNo: number;
  date: string;
  zNo: number;
  closedAt: number | null;
  total: number;
  /** Bu fişten şimdiye dek iade edilen */
  returned: number;
  /** İade süresinin dışında */
  late: boolean;
  /** Ödeme türleri ve işlem kodları (aramada eşleşen kod dahil) */
  payments: { name: string; amount: number; reference: string | null }[];
}

/**
 * İade aramasında eşleşen bugünün fişi (KS14): burada iade edilmez, Siparişler › kapanandan kalem iadesi ya da satış
 * iptaliyle geri alınır. Arama yanıtının `todayRows`'u; yalnız eşleşen varsa yazılır (yoksa yanıt eskisi gibi `{ rows }`)
 */
export type IadeBugunSatiri = Pick<IadeAramaSatiri, 'orderId' | 'orderNo' | 'closedAt' | 'total' | 'payments'>;

/** İade ekranının fiş dökümü: kalem başına satılan, iade edilen ve iade edilebilir adet, ödeme yollarının sınırı */
export interface IadeSiparisDTO {
  orderId: string;
  orderNo: number;
  date: string;
  zNo: number;
  closedAt: number | null;
  total: number;
  late: boolean;
  sureGun: number;
  lines: {
    itemId: string;
    name: string;
    productId: string | null;
    qty: number;
    unitPrice: number;
    /** Kalemin ödenen payı (indirimler düşülmüş, KDV dahil) */
    net: number;
    returnedQty: number;
    returnedAmount: number;
    /** İade edilemezse nedeni: ikram, ödenmez, iptal, hizmet değil; tutarı yok */
    blocked: 'ikram' | 'iptal' | 'tutarsiz' | null;
    /** Ürün "iade edilmez (hijyen)" */
    noReturn: boolean;
    kdvRate: number;
    taxCode?: string;
  }[];
  ways: { methodId: string; name: string; kind: string; zField: ZField; paid: number; left: number; reference: 'istege' | 'zorunlu' | null }[];
  returns: { id: string; no: number; at: number; total: number }[];
  /** Bugünün fişi (yalnız değişim akışında; iade ekranı bugünün fişini açmaz) */
  bugun?: true;
}

/** Yazılmış iade belgesi (fiş ve sonuç ekranı) */
export interface IadeBelgesiDTO {
  id: string;
  no: number;
  at: number;
  orderId: string;
  orderNo: number;
  originalDate: string;
  originalZNo: number;
  reason: string;
  note: string | null;
  buyerName: string | null;
  buyerPhone: string | null;
  total: number;
  late: boolean;
  training: boolean;
  userName: string | null;
  approverName: string | null;
  lines: { itemId: string; name: string; qty: number; amount: number; kdvRate: number; taxCode?: string; restock: boolean }[];
  payments: { methodId: string; name: string; kind: string; amount: number; reference: string | null }[];
  kdv: { rate: number; code?: string; gross: number; base: number; kdv: number }[];
  /** Değişimin iadesi: değişim numarası ve yeni satış (basılacak kâğıt değişim fişidir); olağan iadede alan yok */
  exchange?: { no: number; saleId: string };
}

/**
 * Aynı gün kalem iadesinin fişi (mağaza): iade belgesi değildir (numarası yok), iadenin yanıtında bir kez gelir. Satır
 * tutarları geri verilen toplamın satırlara dağıtımıdır (toplamları `total`); `reason` kasiyerin yazdığı neden
 */
export interface KalemIadeFisiDTO extends Pick<IadeBelgesiDTO, 'at' | 'orderNo' | 'reason' | 'total' | 'training' | 'userName' | 'approverName' | 'lines' | 'kdv'> {
  payments: { methodId: string; name: string; amount: number; reference: string | null }[];
}

/** Yönetim › Ayarlar'ın mağaza kartı: iade süresi */
export interface IadeAyarDTO {
  sureGun: number;
}

/** Yönetim › Ağ ve uzaktan erişim: sunucunun dinlediği adresler */
export interface NetAddressDTO {
  /** Ağ kartının adı (Wi-Fi, Ethernet, Tailscale) */
  name: string;
  address: string;
  url: string;
}

/** Kasa bilgisayarının ağ adresi değişti (server/lib/adres-takip.ts): tabletler `eski`yi biliyor */
export interface AgAdresiDegisimi {
  eski: string;
  yeni: string;
  at: number;
}

/** Tabletlerin bağlanacağı adres (`GET /ag/adres`, oturumu olan herkes); kasa ağda görünmüyorsa `url` null */
export interface AgAdresiDTO {
  url: string | null;
  degisim: AgAdresiDegisimi | null;
}

export interface NetworkInfoDTO {
  hostname: string;
  port: number;
  /** Sunucu yalnız bu bilgisayarı dinliyor (ASILPOS_HOST): tabletler bağlanamaz */
  loopbackOnly: boolean;
  /** Kafenin ağındaki adresler; sanal ağ kartları (WSL, Hyper-V, VirtualBox) sonda */
  lan: NetAddressDTO[];
  /** Tailscale adresleri (100.64.0.0/10): telefon Tailscale açıkken her yerden */
  tailscale: NetAddressDTO[];
  /** AsilPOS Uzaktan (Vercel): canlı özetin son gönderimi */
  cloud?: { configured: boolean; url: string | null; lastSuccessAt?: number; lastError?: string | null };
  /** Windows kurulumu: kasa bekçisi kasa penceresini açık tutar */
  bekci?: boolean;
  /** Kasa penceresinin bakım arası bu ana dek (bekçi yeniden açmaz); yoksa null */
  kasaBakim?: number | null;
}

/** Çağrı ekranı (televizyon ya da tablet): gel-al ve tezgâh siparişleri, numara ve yalnız ad */
export interface PickupEntryDTO {
  id: string;
  no: number;
  /** Online siparişte müşterinin adı (soyadı gelmez); tezgâhta yok, numara söylenir */
  name: string | null;
  online: boolean;
  /** Masa no / numaratör girildiyse: ekranda numara yerine masa, sipariş masaya getirilir */
  table: string | null;
  /** Paket platformunun gel-al siparişi: müşteri uygulamada platformun kısa kodunu görür, ekranda numara yerine o */
  platform?: PlatformId | null;
  code?: string | null;
}

export interface PickupBoardDTO {
  /** Şubenin dili, yalnız Türkçe değilse (müşteri ekranının ayarı gibi): ekran cihazın seçimine değil buna bakar */
  dil?: string;
  /** İşletmenin yüklediği logonun kimliği (shared/isletme-logosu.ts), yalnız varken */
  isletmeLogosu?: string;
  preparing: PickupEntryDTO[];
  /** En yeni üstte; hazır olduktan 10 dakika sonra ya da teslim edilince düşer */
  ready: (PickupEntryDTO & { readyAt: number })[];
}

/** Müşteri ekranı: kasadaki adisyonun müşteriye gösterilen hâli (sunucu bellekte tutar, kaydetmez) */
export interface DisplayLineDTO {
  name: string;
  /** Mağazada ürünün rengi ve bedeni ("Mavi · 28 cm"); seçenek ayarından bağımsız, adın altında */
  nitelik?: string;
  size: string | null;
  qty: number;
  options: string;
  total: number;
}

export type DisplayStateDTO =
  | { kind: 'idle'; at: number }
  | {
      kind: 'order';
      at: number;
      label: string;
      /** Kalemler menü fiyatıyla (adet × birim); ikram 0 */
      lines: DisplayLineDTO[];
      /** Kalem ve adisyon indirimlerinin toplamı */
      discount: number;
      /** Servis ücreti; kalemler − indirim + servis = toplam */
      service: number;
      total: number;
      paid: number;
      due: number;
    }
  | {
      kind: 'thanks';
      at: number;
      total: number;
      /** Self servisin çağrı kimliği ("No 34" ya da "Masa 12"); bara giden kalemi olmayan satışta ve eski kasada yok */
      call?: string;
    };

/**
 * Vardiya kasa sayımı: gün içinde kasiyer değişirken devreden kasayı sayar; o anki beklenen nakit ve fark saklanır.
 * Kör kasada (kasa rakamlarını görmeyen) beklenen ve fark null; sayılan tutar ve banknotlar yalnız sayana ve
 * devralana gider.
 */
export interface ShiftCountDTO {
  id: string;
  dayId: string;
  /** Sayan (devreden) */
  userId: string;
  userName: string;
  /** Devralan; boşsa yalnız ara sayım */
  toUserId: string | null;
  toUserName: string | null;
  /** Devralan sayımı kendi PIN'iyle onayladı */
  confirmed: boolean;
  counted: number | null;
  expected: number | null;
  /** Sayılan − beklenen, günün başından (eksi: kasa eksik) */
  diff: number | null;
  /** Bu vardiyanın kendi farkı: önceki sayımdan bu yana (ilk sayımda `diff`); uyarı ve alarm bununla */
  shiftDiff: number | null;
  /** Banknot ve madenî para adetleri: kuruş değeri → adet (gün sonu sayımıyla aynı biçim); toplam girildiyse null */
  banknotes: Record<string, number> | null;
  note: string | null;
  createdAt: number;
}

/**
 * Kasanın ulaşamadığı Pavo cihazını kendi ağında araması (server/okc/pavo-takip.ts; Yönetim › Yazarkasa POS). `bulundu`:
 * cihaz yeni adresindeydi, kasa ona geçti · `ayni`: bilinen adresinde yeniden yanıt veriyor · `secim`: bulunan adresler
 * kendiliğinden kullanılamaz (eşleştirmede sertifika yok, HTTP, birden çok adres, başka sertifika), yönetici seçer ·
 * `sertifika`: bilinen adreste başka sertifikalı bir cihaz var, başka adres bulunmadı (yeniden eşleştirilir) · `yok`
 */
export interface PavoCihazAramasi {
  suruyor: boolean;
  /** Aramanın başladığı, bittiyse bittiği an */
  at: number | null;
  /** Sonuçsuz aramadan sonra kendiliğinden yenisi en erken bu an (yoksa null) */
  sonrakiAt: number | null;
  sonuc: 'bulundu' | 'ayni' | 'secim' | 'sertifika' | 'yok' | null;
  /** Aramadan önceki adres */
  eski: string | null;
  yeni: string | null;
  adaylar: { url: string; ok: boolean; message: string | null; sertifika?: 'ayni' | 'baska' }[];
}

/** Cihazda sonucu beklenen hesap (Yönetim › Yazarkasa POS): adisyonu kapanmış olsa da cihazı ve güncellemeyi bekletir */
export interface OkcBekleyenDTO {
  id: string;
  orderId: string;
  no: number;
  type: OpenCheckDTO['type'];
  label: string;
  /** Kör kasada null */
  amount: number | null;
  createdAt: number;
  /** Adisyon hâlâ açık mı */
  acik: boolean;
}

/**
 * Gün sonunda açık adisyonlar (Kasa › Gün sonu (Z) penceresi; sahibin isteği, 29 Kasım 2026). Liste gün sonunu tutan
 * adisyonlardır: açık günün kasa adisyonları (`source = pos`). Kör kasada (`kasa.rakam` yok) tutar alanları hiç gelmez.
 */
export interface OpenCheckDTO {
  id: string;
  no: number;
  type: OrderDTO['type'];
  /** Masa adı, yoksa masa no / numaratör, yoksa tür ve ad ("Paket · Ayşe") */
  label: string;
  waiterName: string | null;
  /** İptal edilmemiş kalem satırı sayısı */
  items: number;
  /** Ürünü ve ödemesi olmayan adisyon: toplu kapatmada silinir (iptal, nedensiz ve onaysız) */
  empty: boolean;
  /** Yalnız mağazada: hiç dokunulmamış satışı gün sonu kendisi kapatır; ekran saymaz ve listelemez */
  kendiKapanir?: true;
  openedAt: number;
  /** Listenin gördüğü sürüm: toplu kapatma bununla gider, arada değişen adisyon kapanmaz */
  updatedAt: number;
  /** Adisyon tutarı ve alınan; yalnız kasa rakamlarını gören kullanıcıya (kör kasada alan yok) */
  total?: number;
  paid?: number;
  /** Toplu kapatmaya girmez, elle kapatılır: neden ve kodu */
  manual: { code: OpenCheckManualCode; reason: string } | null;
}

/**
 * Toplu kapatmaya girmeyenler: sitede ödenmiş online sipariş (`online`), paket platformu siparişi (`platform`),
 * yazarkasada bekleyen ya da mali fişi kesilmiş sepet (`okc`), parası cihazda alınıp adisyona yazılamamış (`okc_alindi`), ödemesi kısmen alınmış (`paid`), oda sayacı çalışan
 * (`room`), başka kişinin az önce dokunduğu (`editing`: başka bir cihazda açık olabilir)
 */
export type OpenCheckManualCode = 'online' | 'platform' | 'okc' | 'okc_alindi' | 'paid' | 'room' | 'editing';

export interface OpenChecksDTO {
  /** Kör kasa: tutarlar gelmez */
  blind: boolean;
  orders: OpenCheckDTO[];
}

/** Ürünü olan adisyonun toplu kapatma biçimi: var olan iki yol (iptal ya da ödenmez) */
export type BulkCloseMode = 'iptal' | 'odenmez';

export interface BulkCloseResultDTO {
  /** Kapananlar: boşsa silindi, ürünlüyse seçilen biçimle */
  closed: { id: string; no: number; label: string; how: 'silindi' | BulkCloseMode }[];
  /** Kapanmayanlar ve nedeni (kapananlar kapalı kalır) */
  skipped: { id: string; no: number; label: string; code: string; reason: string }[];
  /** Bu arada başka bir yerde kapanmış olanlar (ödendi, iptal edildi) */
  alreadyClosed: number;
}

// ─── Mağaza stok defteri (KP-16a; Yönetim › Stok) ───────────────────────────

/** Stok hareketinin türü (server/db/schema.ts `STOK_HAREKET_TURLERI`) */
export type StokHareketTuruDTO = 'satis' | 'iptal' | 'iade' | 'iade_hasarli' | 'mal_kabul' | 'cikis' | 'sayim' | 'acilis' | 'transfer';

/** Mağazanın iç deposu (GET /api/stock/depolar; panelden gelir, kasada düzenlenmez) */
export interface StokDepoDTO {
  id: number;
  name: string;
  code: string | null;
  /** false: panelde arşivde */
  active: boolean;
  /** Bu depoda bakiyesi sıfırdan farklı ürün sayısı */
  urunSayisi: number;
}

/** Satıştaki ürünün Mağaza stoğu (GET /api/orders/:id/stok-uyarisi; mağaza kasası) */
export interface MagazaStokUyarisiDTO {
  durum: 'yeter' | 'eksik';
  /** Satıştaki adetten Mağaza'dakinin karşılamadığı */
  eksik: number;
  magaza: number;
  /** Ürünün bulunduğu etkin iç depolar, çok olan önce */
  depolar: { id: number; name: string; qty: number }[];
  /** Kasadan aktarılabilir (panel bağlantısı kurulmuş ve ürün panelde tanımlı) */
  aktarilir: boolean;
}

/** Ürünün stok bakiyesi (GET /api/stock) */
export interface StokBakiyeDTO {
  productId: string;
  name: string;
  barcode: string | null;
  sku: string | null;
  /** Satışta (Tükendi ya da gizli değil) */
  onSale: boolean;
  /** Hareketlerin toplamı; eksi olabilir (satış engellenmez) */
  qty: number;
  /** Hiç hareketi yoksa false (bakiye 0 gösterilir) */
  tracked: boolean;
  /** Son hareketin anı */
  updatedAt: number | null;
  /** Son bilinen yer (`ProductDTO.shelf`): yalnız ürün penceresinin yanıtında ve biliniyorken */
  shelf?: string;
}

export interface StokListesiDTO {
  satirlar: StokBakiyeDTO[];
  toplam: number;
  /** Aranan metin bir ürünün barkodu ya da stok koduysa o ürün (okuyucuyla arama) */
  tam: StokBakiyeDTO | null;
  sayfa: number;
  sayfaBoyu: number;
  /** Yalnız az kalan süzgecinde ve panelden eşiği gelen ürün varken: o ürünler kendi eşiğiyle süzülür */
  panelEsigi?: true;
}

/** Stok hareketi (GET /api/stock/:id/moves) */
export interface StokHareketDTO {
  id: number;
  /** İşaretli adet: satış eksi, iptal ve iade artı */
  qty: number;
  type: StokHareketTuruDTO;
  /** Yazıldığı an */
  at: number;
  /** Panelden gelen belgenin etkin anı (KP-16b); satışta boş */
  effectiveAt: number | null;
  /** Satış türlerinde siparişin numarası */
  orderNo: number | null;
  /** Siparişe bağlı değilse kaynak (panel belge numarası) */
  ref: string | null;
  userName: string | null;
  /** İlk düzeltmeden önceki adet: deneme satışları silinince düzeltilen sayım satırında (eklenen satırda 0); yoksa anahtar yok */
  ilkAdet?: number;
  /** Hareketin yeri iç depoysa; Mağaza'daki (satış alanı) harekette anahtar yok */
  depo?: { id: number; name: string };
}

export interface StokHareketleriDTO {
  urun: StokBakiyeDTO;
  hareketler: StokHareketDTO[];
  /** Sonraki sayfa için `once` (yoksa son sayfa) */
  devami: number | null;
  /** Ürünün yerlere dağılımı: yalnız en az bir depo bakiyesi kaydı varken. `magaza` = toplam − depolar */
  dagilim?: { magaza: number; depolar: { id: number; name: string; qty: number }[] };
}
