import { eq } from 'drizzle-orm';
import type { Permission, Role, RoleMatrix } from '@shared/permissions';
import { PLATFORM_DEFAULTS, type PlatformId, type PlatformSettings } from '@shared/platforms';
import { DEFAULT_SERVICE_MODE } from '@shared/service-mode';
import { KASA_BILGISAYARI_OGELERI, type KasaBilgisayariOgesi, ogeVarsayilani } from '@shared/kasa-bilgisayari';
import type { PublicSettings } from '@shared/types';
import { bosTesekkur, gorunenAltYazi, KAFE_SLOGANI, MAGAZA_TESEKKURU } from '@shared/musteri-ekrani';
import { fisDili, type SubeProfili } from '@shared/profil';
import { ekAcik, profilAyarlari, type ProfilEkAnahtari, profilKafedenFarkli } from '@shared/profil-ekranlari';
import { type DB, db, schema, type Tx, tx } from '../db/client';
import { Effects } from './effects';
import { kasaProfili } from './profil';

/** Arayüze giden ayarlar (herkes görür) */
export const PUBLIC_DEFAULTS: PublicSettings = {
  businessName: "L'Affogato",
  // Yeni kasada adres boş (TUT-1: her kasa "Tuzla, İstanbul" basıyordu); kurulu kasada eski varsayılan bir kez
  // kayda yazılır (`adres-varsayilani`), fişi değişmez. Adres Asil yönetim panelinden de gelir (panelKimligi)
  businessAddress: '',
  businessPhone: '',
  receiptHeader: "L'Affogato · Since 1897, Bologna",
  receiptFooter: 'Bizi tercih ettiğiniz için teşekkürler\nlaffogato.net',
  // Fişte müşteri adı varsayılan kapalı: kişisel veri fişe ancak patron açınca yazılır
  receiptCustomerName: false,
  // Ödemeden sonra fiş yazıcısından iki ayrı kâğıt, her biri kendi ayarıyla ve yazarkasa bağlıyken de
  // (shared/odeme-fisi.ts): işyeri nüshası (kalem dökümü; bar ve hazırlık için)
  receiptStoreCopy: true,
  // Müşteri nüshası (büyük sipariş no, çağrı için; "mali değeri yoktur")
  receiptInfoSlip: true,
  // Fiş, Z ve X ağdaki fiş yazıcısına doğrudan (ESC/POS): yazdırma penceresi açılmaz; olmazsa tarayıcıdan basılır
  receiptDirect: true,
  // Müşteriye verilen satış ve iade fişinde KDV dökümü; Z, X ve raporlar bu ayara bakmaz
  receiptVat: true,
  // Fişin sağ güvenlik payı (mm): yazıcının sağdan kestiği yer kadar; 0 iken kâğıt bugünkü gibi
  receiptRightMargin: 0,
  serviceRate: 0,
  autoLockMinutes: 0,
  keepAwake: true,
  // Kasa içi asistan (KEL-4): varsayılan kapalı; açılınca kasada yazılı asistan (AsilPOS Uzaktan bağlıyken)
  asistan: false,
  productImages: true,
  // Şeker gibi zorunlu seçim kasada sorulsun; Latte gibi isteğe bağlı seçenekli ürün boy düğmesiyle hemen eklenir
  askOptions: 'zorunlu',
  voidReasons: ['Yanlış giriş', 'Müşteri vazgeçti', 'Ürün bitti', 'Geç kaldı', 'Hatalı hazırlandı'],
  compReasons: ['Müdavim', 'Doğum günü', 'Gecikme özrü', 'Personel', 'Tadım'],
  odenmezReasons: ['Personel yemeği', 'Patron hesabı', 'Müşteri şikâyeti', 'Deneme'],
  zayiReasons: ['Döküldü', 'Yanlış hazırlandı', 'Bozuk / bayat', 'Müşteri iade etti'],
  // Sahibin kararı (21 Kasım 2026): yalnız öğrenci ve çalışan indirimi, ikisi de %15; nedene dokununca yüzde kendiliğinden
  discountReasons: ['Öğrenci', 'Çalışan'],
  discountPresetPct: 15,
  quickCash: [10000, 20000, 50000, 100000, 200000],
  sizeLabels: { M: 'Orta', L: 'Büyük' },
  requireDayOpen: true,
  // Banknot banknot sayım varsayılan kapalı (sahibin isteği, 30 Kasım 2026): kurulu kasalar (Marina, Tuzla) ve yeni
  // kurulum yalnız toplam nakitle sayar; Yönetim › Ayarlar › Kasa ve gün'den açılır
  banknoteCount: false,
  // Kapanış saati hatırlatması varsayılan kapalı: patron ya da müdür Yönetim › Ayarlar › Gün sonu ve Z'den açar
  closingTime: null,
  kitchenWarnMinutes: 7,
  kitchenAlarmMinutes: 12,
  roomBillingStepMinutes: 15,
  roomMinimumMinutes: 60,
  stampGoal: 6,
  // Yerel damga kartı varsayılan kapalı: tek sadakat programı uygulamadaki damga (laffogato hukuk metni tek program
  // tanımlar). Kategori anahtarı yazılırsa açılır; site bağlantısı kuruluyken hiç açılmaz (sync/laffogato-link.ts)
  stampCategoryKeys: [],
  demoMode: false,
  // Var olan kurulumlarda hiçbir şey değişmesin: patron Yönetim › Ayarlar'dan seçer
  serviceMode: DEFAULT_SERVICE_MODE,
  tipsEnabled: false,
  // Bar ekranı ve "Bara gönder" açık: var olan kurulumlarda hiçbir şey değişmez; bar ekranı olmayan işletme kapatır
  barEnabled: true,
  // Müşteri ekranı: gece teması, sitenin tescilli sloganı; duyuru ve karekod patron girene kadar yok
  customerDisplay: {
    theme: 'porselen',
    welcomeTitle: 'Hoş geldiniz',
    welcomeSubtitle: KAFE_SLOGANI,
    thanksTitle: 'Teşekkürler, afiyet olsun',
    messages: [],
    qrUrl: '',
    qrLabel: 'Uygulamayı indirin, damga kazanın',
    showClock: true,
    showOptions: true,
  },
  // Uzaktan yönetim açık: sahip AsilPOS Uzaktan'dan personel, PIN, Tükendi ve servis modunu yönetir; patron kasadan kapatır
  remoteControl: true,
};

/** Yalnız sunucuda kullanılan ayarlar */
export interface PrivateSettings {
  /** Site menüsü otomatik senkronu */
  menuAutoSync: boolean;
  /** Online siparişleri sitenin imzalı ucundan çek */
  onlineOrdersSync: boolean;
  /** lafmaliyet satış listesinde boy ekleri */
  posSizeSuffix: { M: string; L: string; TEK: string };
  /** Anomali eşikleri */
  alertDiscountPct: number;
  alertCashDiffKurus: number;
  /** Günlük yedek sayısı */
  backupKeep: number;
  /** Otomatik gün sonu (ModPOS'taki 06:00 gibi); açık adisyon varsa alınmaz, uyarı düşer */
  autoDayEnd: boolean;
  /** Saat; yarım saat için .5 (22.5 = 22:30) */
  autoDayEndHour: number;
  /** Yazarkasa POS bağlantısı: kapalı, TokenX Connect (Cloud), Pavo (yerel ağ) ya da eğitim simülatörü */
  okcProvider: 'kapali' | 'tokenx' | 'tokenkablo' | 'pavo' | 'simulator';
  /** anlik: kasada ödeme (sepet hemen cihaza düşer) · liste: masada ödeme (cihaz açık sepetleri listeler) */
  okcMode: 'anlik' | 'liste';
  /** KDV oranı -> cihazdaki kısım no ("10" -> 1) */
  okcSectionMap: Record<string, number>;
  /** Yemek kartı operatör kimliği -> AsilPOS ödeme türü (ör. "1005" -> Multinet) */
  okcOperatorMethods: Record<string, string>;
  /**
   * Pavo: cihazın ödeme aracı no'su (`/PaymentMediators`, ör. "5" Multinet) -> AsilPOS ödeme türü (yemek kartı). Eşlenen
   * yemek kartı kasada seçilince cihaza o araçla gider, cihazın yanıtındaki aynı no o türe yazılır (docs/04-YAZARKASA.md §8.6)
   */
  okcPavoMediatorMethods: Record<string, string>;
  /**
   * Token kablolu: kasada seçilen ödeme türü sepetle gider (`paymentItems`: nakit 1, kart 3, yemek kartı 7 ve operatörü);
   * nakitte cihaz fişi kendiliğinden keser, kartta ve yemek kartında ilgili uygulama açılır. Kapalıysa kasiyer cihazda seçer
   */
  okcTokenOdemeSecili: boolean;
  /**
   * Token kablolu: kasa bilgisayarında (Windows) kablo takılınca cihaz kendiliğinden tanınır, kısımlar ve yemek kartları
   * eşlenir; yazarkasa kapalıyken (ya da gün açık değilken eğitim cihazındayken) bağlantı kendiliğinden Token kabloluya geçer
   */
  okcTokenKabloOto: boolean;
  /**
   * Pavo: AsilPOS gün sonundan hemen sonra cihazda banka gün sonu (`/PerformEOD`). Gün sonunu beklemez ve bozmaz;
   * cihaz yanıt vermezse alarm düşer, yeniden deneme elle (docs/04-YAZARKASA.md §8.5)
   */
  okcPavoAutoEod: boolean;
  /**
   * Pavo: cihaza giden satışta ödeme türü önceden seçili (kasada "Kredi kartı al" → cihaz kartla açılır, nakitte nakitle).
   * Pavo'nun `PaymentInformations` alanı (Mediator 1 nakit, 2 kart; entegratörlerin açık kodu, belge kapalı). Cihaz
   * beklenmedik davranırsa Yönetim › Yazarkasa POS'tan kapatılır: ödeme türünü kasiyer cihazda seçer
   */
  okcPavoOdemeSecili: boolean;
  /** Pavo: cihazda banka gün sonu alınınca kasa ekranı fiş yazıcısından da gün sonu kâğıdı basar (batch başına bir kez) */
  okcPavoEodFis: boolean;
  /**
   * Ödemeyi alınca cihaza gönder (kasada ödeme): ödeme penceresinde "Ödemeyi al" sepeti kendiliğinden cihaza yollar,
   * ayrı "Yazarkasaya gönder" adımı olmaz. Kapalıysa bugünkü akış (docs/04-YAZARKASA.md §4.1). null: varsayılan,
   * gerçek cihazda (Token, Pavo) açık, eğitim cihazında kapalı (deneme modunda nakit satış eğitim cihazını beklemesin;
   * yönetimden açılabilir). Etkin değer `okcAutoOn`
   */
  okcAuto: boolean | null;
  /**
   * Pavo cihazının adresi ve seri numarası, Yönetim › Yazarkasa POS'tan girilir (`PUT /api/okc/pavo`). null: ayarlar
   * dosyasındaki PAVO_URL ve PAVO_SERIAL (eski kurulumlar). Gizli değer değildir: cihaz yerel ağda, kimliği eşleştirme
   * ve sertifika izidir (docs/04-YAZARKASA.md §8.1)
   */
  pavoDevice: { url: string; serial: string } | null;
  /**
   * Fiş yazıcısı (Windows yazıcısının adı; Yönetim › Ayarlar ve yedek). Kasa kısayolu kasa ekranını açmadan bunu
   * kullanıcının varsayılan yazıcısı yapar. null: bilgisayardaki tek fiş yazıcısı kendiliğinden (lib/yazici.ts)
   */
  receiptPrinter: string | null;
  /** Yönetim › Roller ve yetkiler'de düzenlenen rol yetki setleri; olmayan rol varsayılanını kullanır */
  rolePermissions: RoleMatrix;
  /** İlk Z numarası: geçişte ModPOS'un son Z'si + 1; zincir yalnız yukarı doğru etkilenir (`nextZNo`). null: 1'den */
  zNoStart: number | null;
  /**
   * Bu kasanın şubesi: lafmaliyet'teki şube kimliği (`tuzla`, `marina`; lafmaliyet docs/SUBE.md). Gün sonu paketine
   * konur ki panel günü doğru şubeye yazsın (docs/03-ENTEGRASYON.md §4, §4c). Her fiziksel şubenin kendi kasası olabilir
   * (sahibin kararı, 26–27 Kasım 2026): yeni kurulum şubesiz açılır (null), şubeyi ladmin'in kurulum bağlantısı verir ya da
   * patron Yönetim › Ayarlar'a yazar; şube belli olana dek şubeye bağlı senkron bekler (server/lib/sube.ts). Geçmişi olan
   * eski kasa açılışta eski varsayılan `marina`'yı kalıcı yazar. Platform anahtarlarının Vercel adındaki şube de bundan
   * gelir (`subeEtiketi`: 'tuzla' → 'TUZLA'; docs/PAKET-PLATFORMLARI.md "Anahtarlar buluttan").
   */
  branchId: string | null;
  /**
   * Paket platformları: mod, hazırlık süresi, otomatik kabul, tahmini komisyon (shared/platforms.ts). Arayüze
   * bootstrap'la gitmez: komisyon oranı maliyettir; ekranlar `GET /api/platforms`'tan okur (oran yalnız maliyet,
   * ayar ya da senkron yetkisine)
   */
  platforms: Record<PlatformId, PlatformSettings>;
  /**
   * Gerçek kullanımın başladığı an ("Denemeyi bitir, gerçek kullanıma başla"; services/deneme.ts). null: kurulum hâlâ
   * denemede ya da bu işaretten önce kurulmuş. Yazıldıktan sonra deneme verisi silme bir daha çalışmaz
   */
  liveSince: number | null;
  /**
   * Kasa bilgisayarı modu (Yönetim › Ayarlar ve yedek; server/lib/kasa-bilgisayari.ts): Windows'un güç, duvar kâğıdı,
   * bildirim gibi ayarları tek anahtarla AsilPOS'a göre. Varsayılan KAPALI: var olan kasada (Marina) güncellemeyle hiçbir
   * Windows ayarı kendiliğinden değişmez. Yeni kurulum (kurulum dosyası ya da siteden kurulum, program klasörü yokken)
   * işaret bırakır, sunucu açılışta modu açar (`yeniKurulumIsaretiniAl`). Öğe bayrakları ana anahtar kapalıyken de saklanır.
   * Öğeler varsayılan açık; `VARSAYILAN_KAPALI_OGELER` (uyarı sesleri hoparlörde) kapalı: kayıtlı ayarda yoksa da kapalı
   */
  kasaBilgisayari: { acik: boolean; ogeler: Record<KasaBilgisayariOgesi, boolean> };
}

export const PRIVATE_DEFAULTS: PrivateSettings = {
  menuAutoSync: true,
  onlineOrdersSync: true,
  posSizeSuffix: { M: 'MEDIUM', L: 'LARGE', TEK: '' },
  alertDiscountPct: 25,
  alertCashDiffKurus: 10000,
  backupKeep: 14,
  autoDayEnd: false,
  autoDayEndHour: 6,
  okcProvider: 'kapali',
  okcMode: 'anlik',
  okcSectionMap: { '1': 3, '10': 1, '20': 2 },
  okcOperatorMethods: {},
  okcPavoMediatorMethods: {},
  okcTokenOdemeSecili: true,
  okcTokenKabloOto: true,
  okcPavoAutoEod: true,
  okcPavoOdemeSecili: true,
  okcPavoEodFis: true,
  okcAuto: null,
  pavoDevice: null,
  receiptPrinter: null,
  rolePermissions: {},
  zNoStart: null,
  // Yeni kurulum şubesiz: şube ladmin kurulumundan ya da Ayarlar ve yedek › Şube kimliği'nden gelir. Eski kasa açılışta
  // `marina`'yı kalıcı yazar (server/lib/sube.ts `eskiKasaSubesiniYaz`)
  branchId: null,
  platforms: PLATFORM_DEFAULTS,
  liveSince: null,
  kasaBilgisayari: { acik: false, ogeler: Object.fromEntries(KASA_BILGISAYARI_OGELERI.map((o) => [o, ogeVarsayilani(o)])) as Record<KasaBilgisayariOgesi, boolean> },
};

export type AllSettings = PublicSettings & PrivateSettings;
const DEFAULTS: AllSettings = { ...PUBLIC_DEFAULTS, ...PRIVATE_DEFAULTS };

let cache: AllSettings | null = null;

/**
 * Panelden gelen işletme ve şube kimliği (TUT-1 PR-4; server/sync/panel-kimlik.ts): Asil yönetim panelinin şube kaydındaki
 * ad, adres, telefon, fiş üstü ve fiş altı yerel ayarın ÜSTÜNE biner, yerel değeri silmez. Panel alanı göndermeyi
 * bırakırsa (ya da bağlantı kaldırılırsa) yerel değer kendiliğinden geri gelir. Boş değer "panel bilmiyor" sayılır
 */
export const KIMLIK_AYARLARI = ['businessName', 'businessAddress', 'businessPhone', 'receiptHeader', 'receiptFooter'] as const;
export type KimlikAyari = (typeof KIMLIK_AYARLARI)[number];
export type PanelKimligi = Partial<Record<KimlikAyari, string>>;
const PANEL_KIMLIK_KEY = 'panel.kimlik';
/**
 * Bağlantı kaldırılınca üstüne binme biter (sorgu artık sorulmaz, saklanan değer eskir). Koşulu panel-kimlik.ts verir
 * (env ve şube buradan okunmaz: döngü); o modül yüklenmeden kimlik binmez
 */
let kimlikGecerli: () => boolean = () => false;
export function kimlikKosulu(f: () => boolean) {
  kimlikGecerli = f;
  cache = null;
}

/** Şu an panelden gelen kimlik alanları (yalnız dolu olanlar); bağlantı yoksa boş */
export function panelKimligi(): PanelKimligi {
  if (!kimlikGecerli()) return {};
  const v = getSyncState<{ alanlar?: Record<string, unknown> }>(PANEL_KIMLIK_KEY)?.alanlar;
  const out: PanelKimligi = {};
  for (const k of KIMLIK_AYARLARI) if (typeof v?.[k] === 'string' && (v[k] as string).trim()) out[k] = v[k] as string;
  return out;
}

/** Panelin kimliğini saklar (null: panel kimlik göndermiyor) ve ayar önbelleğini düşürür; değiştiyse true */
export function setPanelKimligi(alanlar: PanelKimligi | null, now = Date.now()): boolean {
  const once = JSON.stringify(getSyncState<{ alanlar?: unknown }>(PANEL_KIMLIK_KEY)?.alanlar ?? null);
  if (once === JSON.stringify(alanlar)) return false;
  setSyncState(PANEL_KIMLIK_KEY, { alanlar, at: now });
  cache = null;
  return true;
}

/** Kasanın kendi kayıtlı ayarları (panelin kimliği binmeden): Yönetim › Ayarlar'ın düzenlediği değerler */
export function getLocalSettings(): AllSettings {
  const rows = db.select().from(schema.settings).all();
  const merged = { ...DEFAULTS } as Record<string, unknown>;
  for (const r of rows) if (r.key in DEFAULTS) merged[r.key] = r.value;
  return merged as unknown as AllSettings;
}

/**
 * Panelden kurulumun son denemesi (server/sync/kurulum-kodu.ts yazar). `sube` o denemenin verdiği şubedir, başarısız
 * denemede null; `bilinen` kasanın bugünkü şubesinin panelin son verdiği adı, başarısız denemede de kalır
 */
export const KURULUM_SUBE_KEY = 'kurulum.sube';
type AdliSube = { id?: string; ad?: string } | null;

/** Panelin şubeye verdiği ad: kurulum kaydı bu şubeninse; yoksa null (kimlikten ad türetilmez). Kayıttan doğrudan okunmaz */
export function panelinSubeAdi(id: string | null | undefined): string | null {
  if (!id) return null;
  const kayit = getSyncState<{ sube?: AdliSube; bilinen?: AdliSube }>(KURULUM_SUBE_KEY);
  for (const s of [kayit?.sube, kayit?.bilinen]) if (s?.id === id && s.ad?.trim()) return s.ad.trim();
  return null;
}

/** Kafenin site adresi yazan fiş altı varsayılanının adressiz hâli, fişin dilinde */
const FIS_ALTI: Record<'tr' | 'en', string> = MAGAZA_TESEKKURU;

/**
 * Kendi adı olmayan mağaza L'Affogato adını taşımaz (0.97.0). Varsayılan ayarlar ilk kafenindir; profili varsayılan
 * olmayan şubede (mağaza ya da Türkiye dışı; siteye hiç bağlanmaz) yazılmamış ya da tam olarak eski varsayılanda duran
 * alanlar okurken türetilir: işletme adı şubenin adı (yoksa boş), fiş üstü işletmenin adı, fiş altı adressiz teşekkür;
 * müşteri ekranında kafenin sloganı düşer, dili Türkçe olmayan şubede Türkçe başlıklar sözlüğe bırakılır (boş), Türkçe
 * mağazada kafenin teşekkürü ("afiyet olsun") mağazanınki olur ve kafenin karekod yazısı düşer. Kayda
 * yazılmaz: şubenin adı değişince izler. Öncelik: panel › kasada yazılan › şube adı › boş. Profili varsayılan olan kasada
 * (siteye bağlı kafeler ve franchise) boş döner, hiçbir değer değişmez
 */
export function adsizMagazaAyarlari(local: AllSettings, kimlik: PanelKimligi, profil: SubeProfili): Partial<AllSettings> {
  if (!profilKafedenFarkli(profil)) return {};
  const out: Partial<AllSettings> = {};
  const varsayilanda = (k: KimlikAyari) => kimlik[k] === undefined && local[k] === PUBLIC_DEFAULTS[k];
  if (varsayilanda('businessName') || (kimlik.businessName === undefined && !local.businessName.trim())) out.businessName = panelinSubeAdi(local.branchId) ?? '';
  if (varsayilanda('receiptHeader')) out.receiptHeader = kimlik.businessName ?? out.businessName ?? local.businessName;
  if (varsayilanda('receiptFooter')) out.receiptFooter = FIS_ALTI[fisDili(profil) === 'tr' ? 'tr' : 'en'];
  const ekran = { ...local.customerDisplay };
  const ilk = PUBLIC_DEFAULTS.customerDisplay;
  ekran.welcomeSubtitle = gorunenAltYazi(ekran.welcomeSubtitle, false);
  if (fisDili(profil) !== 'tr') for (const k of ['welcomeTitle', 'thanksTitle', 'qrLabel'] as const) if (ekran[k] === ilk[k]) ekran[k] = '';
  if (fisDili(profil) === 'tr' && profil.isTuru === 'perakende') {
    if (!ekran.thanksTitle.trim() || ekran.thanksTitle === ilk.thanksTitle) ekran.thanksTitle = bosTesekkur(profil);
    if (ekran.qrLabel === ilk.qrLabel) ekran.qrLabel = '';
  }
  if (JSON.stringify(ekran) !== JSON.stringify(local.customerDisplay)) out.customerDisplay = ekran;
  return out;
}

/** Kasanın bugünkü türetilen ayarları (yukarıda): Yönetim › Ayarlar "şube adından" der, kayıt bunları yazmaz */
export const turetilenAyarlar = (): Partial<AllSettings> => adsizMagazaAyarlari(getLocalSettings(), panelKimligi(), kasaProfili());

/**
 * Geçerli ayarlar: kasanın kayıtlı ayarları, üstünde panelden gelen kimlik, en üstte şube profilinin kapıları (KP-12;
 * shared/profil-ekranlari.ts `PROFIL_AYARLARI`): mağaza şubesinde servis modu self servis, bar ekranı, bahşiş ve servis
 * ücreti kapalı; Türkiye dışında yazarkasa ve site eşitlemesi kapalı. Kayıtlı değer değişmez (yazım yalnız gönderilen
 * anahtarları yazar). Kendi adı olmayan mağazanın adı da burada türetilir (`adsizMagazaAyarlari`). Profil varsayılansa
 * (bugünkü her kafe) kapılar hiçbir alanı değiştirmez
 */
export function getSettings(): AllSettings {
  if (cache) return cache;
  // Önce yerel ayarlar önbelleğe: kimliğin koşulu (bağlantı kurulu mu) şubeyi ayardan okur, o okuma yerel değeri görür
  const local = getLocalSettings();
  cache = local;
  const kimlik = panelKimligi();
  const profil = kasaProfili();
  cache = profilAyarlari({ ...local, ...adsizMagazaAyarlari(local, kimlik, profil), ...kimlik }, profil);
  return cache;
}

/** Şube profili değişti (server/sync/panel-profil.ts, server/lib/para.ts): sonraki okuma kapıları yeniden uygular */
export function ayarOnbelleginiBirak() {
  cache = null;
}

/**
 * Deneme (kurulum, eğitim) modu: giriş ekranında örnek PIN'ler açık (`demoMode`, kurulum verisi böyle başlar) ya da yazarkasa
 * eğitim simülatöründe. Bu modda kapanan gün eğitim günüdür (`business_days.trainingDay`); lafmaliyet'e hiç gitmez,
 * kurulum modu sonradan kapansa da. docs/03-ENTEGRASYON.md §4.3
 */
/** "Ödemeyi alınca cihaza gönder"in etkin değeri: elle seçilmediyse gerçek cihazda açık, eğitim cihazında kapalı */
export function okcAutoOn(s: Pick<AllSettings, 'okcAuto' | 'okcProvider'> = getSettings()): boolean {
  return s.okcAuto ?? s.okcProvider !== 'simulator';
}

/**
 * Eğitim (deneme) kipinin TEK okuma noktası (KP-12): mağaza ve yurt dışı kasada da `demoMode` ("Denemeyi bitir") ile çalışır;
 * Türkiye dışında yazarkasa kapalı olduğundan (getSettings, kapı `yazarkasa`) eğitim cihazı kipi açmaz. Vergi bildirimi
 * (Kenya'da KRA eTIMS) bu sürümde yok; geldiğinde eğitim kipi buradan ona bağlanır: deneme modunda satış vergi idaresine
 * bildirilmez (ya da eTIMS'in deneme ortamına gider), profilin `vergiBildirimi` alanı bu işlevin yanında okunur. Eğitim
 * gününü (lafmaliyet'e gitmeyen gün) `trainingDayNow` bundan türetir
 */
export function trainingMode(s: Pick<AllSettings, 'demoMode' | 'okcProvider'> = getSettings()): boolean {
  return s.demoMode || s.okcProvider === 'simulator';
}

/**
 * Kapanan gün eğitim günü mü: kurulum modunda ya da eğitim cihazındayken, ama gerçek kullanım başladıktan
 * (`liveSince`) sonra asla. Canlıdan sonra kapanan gün lafmaliyet'e gider; ayar sonradan eğitim cihazına çekilse de
 */
export function trainingDayNow(s: Pick<AllSettings, 'demoMode' | 'okcProvider' | 'liveSince'> = getSettings()): boolean {
  return s.liveSince == null && trainingMode(s);
}

/**
 * Varsayılanındayken açılış verisine yazılmayan ayarlar (0.87.0): bunları hiç değiştirmemiş kasanın yanıtı bayt bayt eskisi
 * gibi kalır (sabit dosyalar). Arayüz alan yokken varsayılanı okur (shared/types.ts)
 */
const SESSIZ_VARSAYILANLAR: readonly (keyof PublicSettings)[] = ['receiptVat', 'receiptRightMargin'];

export function getPublicSettings(): PublicSettings {
  const all = getSettings();
  const out = {} as Record<string, unknown>;
  for (const k of Object.keys(PUBLIC_DEFAULTS) as (keyof PublicSettings)[]) {
    if (SESSIZ_VARSAYILANLAR.includes(k) && all[k] === PUBLIC_DEFAULTS[k]) continue;
    out[k] = all[k];
  }
  return out as unknown as PublicSettings;
}

/** Ayarları yazar; `t` verilirse çağıranın işleminin içinde (denetim kaydıyla birlikte) */
export function updateSettings(patch: Partial<AllSettings>, t: Tx | DB = db) {
  const now = Date.now();
  // Önbellek her durumda düşer: işlem geri alınsa da sonraki okuma veritabanından gelir
  cache = null;
  for (const [key, value] of Object.entries(patch)) {
    if (!(key in DEFAULTS) || value === undefined) continue;
    // null: kayıt silinir, ayar varsayılanına döner (değer sütunu boş olamaz; null'u yalnız varsayılanı null olan
    // ayar kabul eder, ör. ilk Z numarası)
    if (value === null) {
      t.delete(schema.settings).where(eq(schema.settings.key, key)).run();
      continue;
    }
    const existing = t.select().from(schema.settings).where(eq(schema.settings.key, key)).get();
    if (existing) t.update(schema.settings).set({ value, updatedAt: now }).where(eq(schema.settings.key, key)).run();
    else t.insert(schema.settings).values({ key, value, updatedAt: now }).run();
  }
  cache = null;
}

export function getSyncState<T>(key: string): T | null {
  const row = db.select().from(schema.syncState).where(eq(schema.syncState.key, key)).get();
  return (row?.value as T) ?? null;
}

export function setSyncState(key: string, value: unknown) {
  const now = Date.now();
  db.insert(schema.syncState)
    .values({ key, value, updatedAt: now })
    .onConflictDoUpdate({ target: schema.syncState.key, set: { value, updatedAt: now } })
    .run();
  // Adını şubeden alan mağaza (`adsizMagazaAyarlari`) yeni adı hemen görür
  if (key === KURULUM_SUBE_KEY) cache = null;
}

/**
 * Sonradan eklenen yetkiler, yönetimden özelleştirilmiş (kayıtlı) rol setlerine bir kez eklenir: kayıtlı set
 * kaydedildiği günün yetkilerini sayar, yeni yetki o rolde sessizce kapalı kalırdı (ör. müdür ödenmez onaylayamazdı).
 * Benzer yetkileri (`like`) taşıyan rollere eklenir; patron sonra kaldırırsa bir daha eklenmez. Profil ekine bağlı yetki
 * (`ek`; ör. mağazanın iadesi, KP-17a) yalnız o ek açıkken eklenir ve ancak o zaman "yapıldı" sayılır: kafenin kayıtlı
 * ayarı hiç değişmez, profil sonradan mağazaya geçince (profil uygulanınca yeniden çağrılır) eklenir.
 */
const ADDED_PERMISSIONS: { permission: Permission; like: Permission[]; ek?: ProfilEkAnahtari }[] = [
  { permission: 'siparis.odenmez', like: ['siparis.ikram', 'odeme.iade'] },
  // Kasiyer iadeyi başlatır (ödeme alan ve gün açan), yetkili onaylar (ödeme iptal eden ve kasa rakamını gören)
  { permission: 'iade.yap', like: ['odeme.al', 'kasa.gun'], ek: 'magazaIade' },
  { permission: 'iade.onay', like: ['odeme.iade', 'kasa.rakam'], ek: 'magazaIade' },
  // Raf etiketini kasiyer basar (ödeme alan ve gün açan)
  { permission: 'etiket.bas', like: ['odeme.al', 'kasa.gun'], ek: 'magazaEtiket' },
];

const SETTINGS_UPGRADES_KEY = 'ayar-guncellemeleri';

/**
 * Düzeltmenin yapıldı işareti: ayarla aynı işlemde, liste yazmadan hemen önce yeniden okunup üstüne eklenir. Listeye birkaç
 * düzeltme yazar; başta okunan kopyayı geri yazmak arada düşen işareti siler, o düzeltme sonraki açılışta ikinci kez
 * çalışıp sahibin seçimini geri alırdı. `done`: çağıranın kopyası, o da güncellenir
 */
function isaretle(is: string, done = new Set<string>()) {
  for (const x of getSyncState<string[]>(SETTINGS_UPGRADES_KEY) ?? []) done.add(x);
  done.add(is);
  setSyncState(SETTINGS_UPGRADES_KEY, [...done]);
}

/**
 * Tek seferlik ayar düzeltmeleri (açılışta), her biri bir kez:
 * - `zayi-nedeni`: kayıtlı Ödenmez gerekçelerinden "Zayi" düşer, çünkü zayi artık ayrı türdür (zayiReasons); kalsaydı
 *   personel dökülen ürünü ödenmez diye kapatır, zayi raporu eksik kalırdı.
 * - `indirim-ogrenci-calisan`: sahibin kararı (21 Kasım 2026): indirim nedenleri yalnız Öğrenci ve Çalışan, ikisi de %15
 *   (`discountPresetPct`). Kayıtlı eski liste bir kez yenisiyle değişir.
 * - `fis-iki-nusha`: sahibin isteği (22 Kasım 2026): ödemeden sonra fiş yazıcısından iki ayrı kâğıt kendiliğinden çıkar
 *   (müşteri nüshası ve işyeri nüshası); eski kurulumda kayıtlı kapalı ayar bir kez açılır.
 * - `adres-varsayilani` (TUT-1, 0.14.0): adres varsayılanı boş oldu; kurulu kasada kayıtsız adres eski varsayılanla yazılır.
 * - `magaza-fisi-sade` (0.87.0): dili Türkçe olmayan mağazanın sade fişi (`magazaFisiniSadelestir`).
 * Patron sonradan yeniden yazarsa dokunulmaz.
 */
export function upgradeStoredSettings() {
  // Listeyi okumadan önce: aşağıdaki (ve sonradan eklenecek) düzeltmelerin kopyasında bu düzeltmenin işareti de bulunur
  magazaFisiniSadelestir();
  const done = new Set(getSyncState<string[]>(SETTINGS_UPGRADES_KEY) ?? []);
  if (!done.has('zayi-nedeni')) {
    const current = getSettings().odenmezReasons;
    const kept = current.filter((r) => r.trim().toLocaleLowerCase('tr-TR') !== 'zayi');
    tx((t) => {
      if (kept.length !== current.length) updateSettings({ odenmezReasons: kept }, t);
      isaretle('zayi-nedeni', done);
    });
  }
  if (!done.has('indirim-ogrenci-calisan')) {
    tx((t) => {
      updateSettings({ discountReasons: PUBLIC_DEFAULTS.discountReasons, discountPresetPct: PUBLIC_DEFAULTS.discountPresetPct }, t);
      isaretle('indirim-ogrenci-calisan', done);
    });
  }
  if (!done.has('fis-iki-nusha')) {
    tx((t) => {
      // Profili bu düzeltmeden önce gelmiş mağazanın (tarayıcı demosu) sade fişinde işyeri nüshası geri açılmaz
      updateSettings({ ...(done.has(MAGAZA_FISI_SADE) ? {} : { receiptStoreCopy: true }), receiptInfoSlip: true }, t);
      isaretle('fis-iki-nusha', done);
    });
  }
  if (!done.has('adres-varsayilani')) {
    tx((t) => {
      // Kurulu kasa (gün açılmış ya da adisyon var) adresi hiç yazmadıysa eski varsayılanı basıyordu: o değer kayda
      // yazılır, fiş değişmez. Yeni kasa boş adresle başlar
      const kayitli = t.select().from(schema.settings).where(eq(schema.settings.key, 'businessAddress')).get();
      const kurulu = !!t.select({ id: schema.businessDays.id }).from(schema.businessDays).limit(1).get() || !!t.select({ id: schema.orders.id }).from(schema.orders).limit(1).get();
      if (!kayitli && kurulu) updateSettings({ businessAddress: ESKI_ADRES_VARSAYILANI }, t);
      isaretle('adres-varsayilani', done);
    });
  }
  // Mağaza siteye bağlanmaz (M-K3): müşteri ekranının alt yazısı L'Affogato'nun sloganı olan varsayılanda duruyorsa bir kez
  // boşalır; kasada değiştirilmiş metne dokunulmaz, sonradan yazılan da kalır. Kafede hiçbir şey okunmaz ve yazılmaz
  if (!done.has('magaza-slogani') && kasaProfili().isTuru === 'perakende') {
    // Kayıtlı değer: okunan ayarda slogan zaten görünmez (`adsizMagazaAyarlari`)
    const ekran = getLocalSettings().customerDisplay;
    const slogan = PUBLIC_DEFAULTS.customerDisplay.welcomeSubtitle;
    const fx = new Effects();
    tx((t) => {
      if (ekran.welcomeSubtitle === slogan) {
        updateSettings({ customerDisplay: { ...ekran, welcomeSubtitle: '' } }, t);
        // Kayıt da mağazanın ekranında okunur (Yönetim › Denetim): slogan yazılmaz
        fx.audit(t, { action: 'settings.update', entity: 'settings', entityId: 'customerDisplay', message: ALT_YAZI_BOSALDI, data: { to: '' } });
        fx.emit({ topic: 'settings', kind: 'settings.updated' });
      }
      isaretle('magaza-slogani', done);
    });
    fx.flush();
  }
}

const ALT_YAZI_BOSALDI = 'Müşteri ekranının alt yazısı boşaltıldı (hazır metin mağazada gösterilmez)';

/** 0.97.0'dan önce yazılmış boşaltma kaydı sloganı taşıyordu: satır durur, gösterilirken bugünkü iletiyle ve eski değersiz gider */
export const slogansizKayit = <T extends { message: string; data: Record<string, unknown> | null }>(a: T): T =>
  a.message.startsWith('Müşteri ekranının alt yazısı boşaltıldı') ? { ...a, message: ALT_YAZI_BOSALDI, data: { to: '' } } : a;

const MAGAZA_FISI_SADE = 'magaza-fisi-sade';

/**
 * Dili Türkçe olmayan mağazanın sade fişi (Kenya mağazasının isteği, 21 Aralık 2026), kasa başına bir kez: işyeri nüshası ve
 * fişteki KDV dökümü kapanır, sağ kenardan 4 mm pay bırakılır (mağazanın fişinde her satırın son harfi kesiliyordu).
 * Açılışta ve şube profili uygulanınca (server/sync/panel-profil.ts) çağrılır: panelden kurulan kasa profilini ilk
 * açılıştan sonra alır. Yapıldı işareti kalıcıdır: sahibin sonradan açtığı ayara, profil değişip geri gelse de dokunulmaz.
 * Kafede ve fişi Türkçe olan mağazada hiçbir şey yazılmaz
 */
export function magazaFisiniSadelestir(profil = kasaProfili()) {
  if (profil.isTuru !== 'perakende' || fisDili(profil) === 'tr') return;
  tx((t) => {
    if (getSyncState<string[]>(SETTINGS_UPGRADES_KEY)?.includes(MAGAZA_FISI_SADE)) return;
    updateSettings({ receiptStoreCopy: false, receiptVat: false, receiptRightMargin: 4 }, t);
    isaretle(MAGAZA_FISI_SADE);
  });
}

/** 0.14.0'dan önceki adres varsayılanı (yalnız kurulu kasada bir kez kayda yazılır) */
export const ESKI_ADRES_VARSAYILANI = 'Tuzla, İstanbul';
const ADDED_KEY = 'rol-yetki-eklemeleri';

export function upgradeRoleSets(profil = kasaProfili()) {
  const done = new Set(getSyncState<string[]>(ADDED_KEY) ?? []);
  const todo = ADDED_PERMISSIONS.filter((a) => !done.has(a.permission) && (!a.ek || ekAcik(a.ek, profil)));
  if (!todo.length) return;
  const matrix: RoleMatrix = { ...getSettings().rolePermissions };
  let changed = false;
  for (const role of Object.keys(matrix) as Role[]) {
    for (const a of todo) {
      const set = matrix[role] ?? [];
      if (a.like.every((p) => set.includes(p)) && !set.includes(a.permission)) {
        matrix[role] = [...set, a.permission];
        changed = true;
      }
    }
  }
  tx((t) => {
    if (changed) updateSettings({ rolePermissions: matrix }, t);
    setSyncState(ADDED_KEY, [...done, ...todo.map((a) => a.permission)]);
  });
}
