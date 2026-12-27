/**
 * Uzaktan yönetim (docs/UZAKTAN-YONETIM.md): AsilPOS Uzaktan'dan kasaya giden yönetim komutları ve
 * kasanın buluta bildirdiği yönetim özeti. Tek sözleşme: bulut (api/_kontrol.ts, api/_merkez.ts nabzı), kasa
 * (server/sync/kontrol.ts) ve arayüz (src/pages/kontrol) yalnız bu dosyadaki türleri, doğrulamayı ve imza metnini kullanır.
 *
 * Akış: patron Uzaktan'da bir değişiklik ister → bulut komutu doğrular, sahibin adıyla özetler, kafenin ortak anahtarıyla
 * (ASILPOS_CLOUD_SECRET) imzalar ve kasanın kuyruğuna koyar → kasa Merkez nabzının yanıtında alır (yeni yoklama yok),
 * imzayı ve süresini denetler, kasadaki yönetim ekranının kullandığı uçla ve aynı kurallarla uygular → sonucu bir sonraki
 * nabızda bildirir; Uzaktan "bekliyor / uygulandı / reddedildi" gösterir.
 *
 * PIN bulutta açık durmaz: tarayıcı kasanın açık anahtarıyla (RSA-OAEP, SHA-256) şifreler; şifreyi yalnız kasa çözer.
 * Bu dosya tarayıcıda da çalışır: Node'a özgü modül (node:crypto) içermez.
 */
// Göreli yollar `.js` uzantılı: Vercel api/ işlevlerini dosya dosya Node ESM'e derler, uzantısız yol orada çözülmez
// (Vite, tsx ve vitest `.js`'i `.ts`'e çözer; tests/kontrol-sozlesme.test.ts derleyip Node'la yükler)
import type { Dil } from './dil/index.js';
import { ALL_PERMISSIONS, type Permission, ROLE_LABELS, ROLES, type Role } from './permissions.js';
import { SERVICE_MODE_LABEL, SERVICE_MODES, type ServiceMode } from './service-mode.js';
import { KONTROL_IMZA_ONEKI } from './eski-adlar.js';
import { DONUS_NEDENI_EN_COK, type UzaktanSurumBilgisi } from './surum-donusu.js';
import { type IkizOzeti, OTO_SATIR_EN_COK } from './menu-ikiz.js';
import type { ParaProfili } from './money.js';
import { type SubeProfili, vergiBolumuOku } from './profil.js';
import { kdvOranHatasi, kodsuzOranBelirsiz, TR_KDV_ORANLARI, vergiOranlari, vergiYazimi } from './vergi.js';

/** Sözleşmenin sürümü: kasa özetinde `v`; bulut bilmediği sürümdeki kasaya komut göndermez */
export const KONTROL_SURUM = 1;

/** Kasanın özeti en çok bu kadar bayt: bulut büyüğünü hiç saklamaz (api/_kontrol.ts), kasa da buna sığdırır */
export const KONTROL_DURUM_EN_COK = 64 * 1024;

/** Kasanın kabul ettiği komutlar (beyaz liste). Kasa bu listenin dışındaki hiçbir şeyi uygulamaz */
export const KOMUT_TURLERI = ['personel.ekle', 'personel.duzenle', 'personel.pin', 'rol.yetki', 'urun.satis', 'secenek.satis', 'ayar.servis', 'urun.gorunum', 'secenek.grubu', 'urun.ekle', 'secenek.duzenle', 'gun.sonu', 'urun.gorsel', 'urun.duzenle', 'urun.kaldir', 'surum.donus', 'ayar.kapanis', 'gun.acilis', 'surum.sabit', 'menu.panel', 'menu.ikiz', 'platform.ikiz', 'deneme.bitir'] as const;
export type KomutTuru = (typeof KOMUT_TURLERI)[number];

/**
 * Her kasanın bildirdiği türler. `deneme.bitir`'i yalnız denemesi süren, korunacak stoğu olan mağaza kasası ekler
 * (server/services/deneme-uzaktan.ts): kafenin, gerçek kullanımdaki ve stoksuz mağazanın özeti bugünkü gibi
 */
export const HER_KASADAKI_TURLER: readonly KomutTuru[] = KOMUT_TURLERI.filter((t) => t !== 'deneme.bitir');

export const KOMUT_ETIKET: Record<KomutTuru, string> = {
  'personel.ekle': 'Personel ekleme',
  'personel.duzenle': 'Personel düzenleme',
  'personel.pin': 'PIN değişikliği',
  'rol.yetki': 'Rol yetkileri',
  'urun.satis': 'Ürün satışta / tükendi',
  'secenek.satis': 'Seçenek satışta / tükendi',
  'ayar.servis': 'Servis modu',
  'urun.gorunum': 'Ürün kasada göster / gizle',
  'secenek.grubu': 'Seçenek grubu ekleme',
  'urun.ekle': 'Ürün ekleme',
  'secenek.duzenle': 'Seçenek grubuna ekleme',
  'gun.sonu': 'Gün sonu (Z)',
  'urun.gorsel': 'Ürün görseli',
  'urun.duzenle': 'Kasa ürününü düzenleme',
  'urun.kaldir': 'Kasa ürününü satıştan kaldırma',
  'surum.donus': 'Önceki sürüme dönüş',
  'ayar.kapanis': 'Kapanış saati ve otomatik gün sonu',
  'gun.acilis': 'Açılış nakdi düzeltmesi',
  'surum.sabit': 'Sürümde kalma (sabitleme)',
  'menu.panel': 'Menünün panelden alınması',
  'menu.ikiz': 'Yerel ikizler',
  'platform.ikiz': 'Paket eşlemesini siteli kopyaya taşıma',
  'deneme.bitir': 'Denemeyi bitirme',
};

/**
 * Uzaktan üyesinin rolü: `sahip` ortamdaki (ASILPOS_UYE_EPOSTA) ya da parolalı giriş, her şeyi yapar ve panele kimin
 * gireceğini belirler; `yonetici` patron olmayan personeli, menünün Tükendi'sini ve servis modunu yönetir; `izleyici`
 * yalnız görür (bugünkü salt okunur görünüm). Kasadaki `patron.panel` yetkisinden ayrıdır: o, kasadaki ekranı açar
 */
export const UYE_ROLLERI = ['sahip', 'yonetici', 'izleyici'] as const;
export type UyeRolu = (typeof UYE_ROLLERI)[number];
/** Panelden davet edilebilen roller (sahip yalnız Vercel ortamında tanımlanır) */
export const DAVET_ROLLERI = ['yonetici', 'izleyici'] as const satisfies readonly UyeRolu[];
export type DavetRolu = (typeof DAVET_ROLLERI)[number];
export const UYE_ROL_ETIKET: Record<UyeRolu, string> = { sahip: 'Sahip', yonetici: 'Yönetici', izleyici: 'Yalnız görür' };
export const UYE_ROL_ACIKLAMA: Record<UyeRolu, string> = {
  sahip: 'Her şeyi görür ve yönetir; panele kimin gireceğini belirler',
  yonetici: 'Görür; personeli (patron hariç), Tükendi’yi, servis modunu, kapanış saatini ve açılış nakdini yönetir',
  izleyici: 'Yalnız görür; değişiklik yapamaz',
};

// ─── Komut verileri ──────────────────────────────────────────────────────────

export interface PersonelEkle {
  ad: string;
  rol: Role;
  /** #rrggbb; yoksa kasanın varsayılanı */
  renk?: string;
  /** İndirim sınırı (yüzde, 0-100); yoksa kasanın varsayılanı */
  indirim?: number;
  /** Kasanın açık anahtarıyla şifrelenmiş PIN (base64); açık PIN asla */
  pin: string;
}
export interface PersonelDuzenle {
  id: string;
  ad?: string;
  rol?: Role;
  aktif?: boolean;
  indirim?: number;
}
export interface PersonelPin {
  id: string;
  /** Kasanın açık anahtarıyla şifrelenmiş PIN (base64) */
  pin: string;
}
export interface RolYetki {
  rol: Role;
  izinler: Permission[];
}
export interface UrunSatis {
  id: string;
  satista: boolean;
}
export interface SecenekSatis {
  id: string;
  satista: boolean;
}
export interface AyarServis {
  mod: ServiceMode;
}
/** Ürünü kasanın ekranında göster ya da gizle (silmez; site siparişi ve raporlar etkilenmez). Çift ürünü ayıklamak için */
export interface UrunGorunum {
  id: string;
  gorunur: boolean;
}
/** Ürünün kasadaki görseli: yalnız sitenin (https://laffogato.net) görsel adresi; null görseli kaldırır */
export interface UrunGorsel {
  id: string;
  gorsel: string | null;
}
/**
 * Yeni ürün (kasada, yerel): kategori kasadaki kimlik, fiyat kuruş, KDV (Türkiye 0/10/20; vergi görüntüsü olan kasada
 * görüntünün oranları, `KontrolDurumu.vergi`); seçenek grupları kasadaki kimlikler
 */
export interface UrunEkle {
  ad: string;
  kategori: string;
  fiyat: number;
  kdv: number;
  gruplar: string[];
  /**
   * Vergi kodu (KS23, KP-11/5; yalnız ekleme, sıranın sonunda): yalnız özetinde `vergi` bildiren kasaya ve o görüntünün
   * kodlarından, oranı `kdv` ile aynı (Kenya'da %0 sıfır oranlı C ile muaf A ayrı). Kodsuz komutun verisi ve imza metni
   * bugünkü gibi; bulut kodlu komutu görüntüsüz kasaya göndermez (409 `kasa_eski`), eski kasanın doğrulaması alanı düşürür
   * (imza tutmaz, uygulanmaz)
   */
  kod?: string;
}
/**
 * Yalnız kasada satılan ürünü (sitede olmayan, kasada "Yerel ürün") düzenler: yalnız değişen alanlar. Fiyat kuruş, KDV
 * dahil; `fiyatL` null ise tek boy. Kasa yönetim ekranının ucuyla uygular; siteden gelen ürünün adı, fiyatı, KDV'si ve
 * kategorisi sitenindir (kasa 409 `synced_field`). Açık adisyondaki kalem eski fiyatıyla kalır (satış anında dondurulur)
 */
export interface UrunDuzenle {
  id: string;
  ad?: string;
  kategori?: string;
  fiyat?: number;
  fiyatL?: number | null;
  kdv?: number;
  /**
   * Sipariş fişinin düştüğü hazırlık yeri (istasyon; yalnız ekleme, 0.42.0): kasadaki istasyon kimliği, null kategorinin
   * yeri. Kasa alanıdır: siteden gelen üründe de yazılır (site eşitlemesi ürünün istasyonuna dokunmaz). Yalnız özetinde
   * `urunIstasyon` bildiren kasaya gönderilir: eski kasanın doğrulaması alanı düşürür, imza tutmaz, uygulanmaz
   */
  istasyon?: string | null;
  /**
   * Vergi kodu (KS23; yalnız ekleme, istasyondan sonra): `UrunEkle.kod` gibi; yalnız `kdv` ile birlikte gelir (kod oranı
   * belirler, ikisi çelişemez)
   */
  kod?: string;
}
/**
 * Yalnız kasada satılan ürünü satıştan kaldırır. Silmez: kasada gizlenir ve satışa kapanır; geçmiş satışlar ve raporlar
 * değişmez, Kasada gizli › Geri koy (`urun.gorunum` ve `urun.satis`) ile geri gelir. Siteden gelen ürüne uygulanmaz (kasa 409 `synced_field`)
 */
export interface UrunKaldir {
  id: string;
}
/**
 * Var olan seçenek grubuna yalnız ekleme: yeni seçenekler ve gruba bağlanacak ürünler (var olan seçenek ve bağlar
 * olduğu gibi kalır). "Bardak: Cam, Karton" grubuna "Yenilebilir bardak +₺80" ve bütün içecekler gibi
 */
export interface SecenekDuzenle {
  grup: string;
  ogeler: { ad: string; fiyat: number }[];
  urunler: string[];
}
/**
 * Uzaktan gün sonu (Z): sayımsız kapanış (sayım sonra Kasa › Geçmiş günler › Kasa föyü); istek `GUN_SONU_OMRU_MS`'ten
 * eskiyse ya da kasadaki gün istekten sonra açıldıysa kasa reddeder. Açık adisyon varsa `acik` yokken reddeder
 */
export interface GunSonu {
  not: string;
  /**
   * UG1 (yalnız ekleme; sahibin kararı: isteyenin adıyla, varsayılan iptal): `iptal` ise kasa önce gün sonunu tutan açık
   * adisyonları gün sonu penceresinin "Hepsini kapat"ıyla aynı servisle iptal eder (boş olan silinir), sonra gün sonunu
   * alır. Elle kapatılacak adisyon varsa (online, yazarkasada, kısmen ödenmiş, oda sayacı, az önce dokunulmuş) hiçbirine
   * dokunmadan reddeder. Yalnız `gunSonuIptal` bildiren kasaya gönderilir (eski kasa alanı bilmez, imza tutmazdı)
   */
  acik?: 'iptal';
}
/**
 * Önceki sürüme bilinçli dönüş (GERİ1; shared/surum-donusu.ts): kasa kendi denetimlerini (gün kapalı, veritabanı uyumu,
 * menünün kaynağı, sabitleme) yeniden yapar, adlı yedek alır, sürümü sabitler ve güncelleyiciye dönüşü ister. Yalnız
 * sahip; gün sonu gibi kısa ömürlü (`GUN_SONU_OMRU_MS`) ve yalnız kasa bağlıyken
 */
export interface SurumDonus {
  build: number;
  /** Sürümün adı (yalnız özet metni için; kasa kendi listesinden okur) */
  surum: string;
  neden: string;
}
/**
 * "Bu sürümde kalsın" (GERİ1; shared/surum-donusu.ts `kalmaEngeli`): kurulu ya da daha yeni bir sürüm sabitlenir; daha
 * yenisine kasa gün kapalıyken (ya da "Şimdi güncelle"yle; gün açıkken asla) geçer ve orada kalır. Eski sürüme bu komutla
 * inilmez (yalnız `surum.donus`). Kasa denetimi yeniden yapar (kanalın listesi, menünün kaynağı); yalnız sahip, yalnız
 * kasa bağlıyken ve 30 dakikalık ömürle (dönüş gibi). Bu işten önceki kasa türü bildirmez: Uzaktan ve Merkez düğmeyi
 * göstermez, bulut göndermez
 */
export interface SurumSabit {
  build: number;
  /** Sürümün adı (yalnız özet metni için; kasa kendi listesinden okur) */
  surum: string;
  /** İsteğe bağlı neden (sabitlemenin kaydında görünür) */
  neden: string;
}
/**
 * Kapanış saati ve otomatik gün sonu (KASA-24S): yalnız değişen kısım. `kapanis` Yönetim › Ayarlar › Gün sonu ve Z'deki
 * "Kapanış saati hatırlatması" ("SS:DD"; null kapatır), sahip ve yönetici. `otomatik` otomatik gün sonu (açık mı, saat
 * 0–23,5 yarım saat), yalnız sahip (kasada `autoDayEnd` patron ayarı). Kasa `PUT /api/admin/settings` ile uygular; kayıt
 * biçimi kasadakiyle aynı
 */
export interface AyarKapanis {
  kapanis?: string | null;
  otomatik?: { acik: boolean; saat: number };
}
/**
 * Yanlış yazılan açılış nakdinin düzeltmesi (KASA-24S): yalnız açık gün. `gun` kasadaki açık günün kimliği, `eski`
 * düzeltilen tutar (kuruş; kasa şimdikiyle aynı değilse reddeder), `yeni` doğru tutar (kuruş), `neden` (beklenenden
 * ₺1,00 ve üstü farkta zorunlu; kasa denetler). Gün sonu gibi kısa ömürlü (`GUN_SONU_OMRU_MS`) ve yalnız kasa bağlıyken
 */
export interface GunAcilis {
  gun: string;
  eski: number;
  yeni: number;
  neden: string;
}
/**
 * Menünün Asil yönetim panelinden alınması (GEÇ-OTO; docs/03-ENTEGRASYON.md §4f): `dene` kasanın "Menüyü panelden almayı
 * dene"si (rapor; hiçbir ürün yazılmaz, özet panele gider), `gec` "Menüyü tamamen panelden al" (yalnız gün kapalıyken,
 * panel istiyorken ve engel yokken; adlı yedekten sonra tek işlemde). Sahip ve yönetici; yalnız kasa bağlıyken, 30
 * dakikalık ömürle. Bu işten önceki kasa türü bildirmez: Uzaktan düğmeyi göstermez, bulut göndermez
 */
export interface MenuPanel {
  islem: 'dene' | 'gec';
}
/**
 * Yerel ikizler (MARINA-İKİZ; shared/menu-ikiz.ts, docs/03-ENTEGRASYON.md §4h): `dene` kuru çalıştırma (hiçbir şey
 * yazılmaz, liste Uzaktan'da), `uygula` yerel kopyayı gizler, siteli kopyayı gösterir (yalnız gün kapalıyken, kuru
 * çalıştırmanın listesiyle ve adlı yedekten sonra), `geri` bütün uygulamayı geri alır. Sahip ve yönetici; yalnız kasa
 * bağlıyken, 30 dakikalık ömürle. Bu işten önceki kasa türü bildirmez: Uzaktan kartı göstermez, bulut göndermez.
 * `uygula` (0.33.1) yalnız notsuz kesin satırları yazar ve yalnız bunu özetinde bildiren kasaya gider
 * (`IkizOzeti.elleNotsuz`; yoksa bulut 409 `kasa_eski`)
 */
export interface MenuIkiz {
  /**
   * `oto` (İKİZ-OTO, yalnız sahip): kasada gün kapalı olduğu ilk anda (açılışta gün açılmadan önce ya da gün sonundan
   * hemen sonra) kuru çalıştırma yeniden yapılır ve yalnız onaydaki kesin satırlar uygulanır; onay tek seferliktir.
   * `oto-iptal` bekleyen onayı geri çeker. Bu işten önceki kasa ikisini bilmez: özetinde `ikiz.oto` yoksa bulut göndermez
   */
  islem: 'dene' | 'uygula' | 'geri' | 'oto' | 'oto-iptal';
  /**
   * Uygulamada ve onayda: kişinin Uzaktan'da gördüğü listenin parmak izi (`IkizPlani.iz`). Kasa son kuru çalıştırmasıyla
   * karşılaştırır, tutmazsa uygulamaz (kart eski listeyi gösterirken yeni liste uygulanmasın). Uygulamada yoksa
   * denetlenmez; onayda zorunlu
   */
  iz?: string;
  /**
   * Onayda: kendiliğinden uygulanacak satırların yerel ürün kimlikleri (shared/menu-ikiz.ts `otoSecimi`'nden). Elle
   * uygulamada (0.33.1, yalnız ekleme; bulut ister): onay penceresinde görülen notsuz kesin satırlar (`elleSecimi`);
   * kasa yalnız bunların o an hâlâ notsuz kesin olanlarını yazar, komutta olmayan satıra dokunmaz. Eski kasa alanı
   * bilmez (doğrulaması alanı düşürür, imza tutmaz, uygulanmaz); bulut ona elle uygulama zaten göndermez
   */
  secilen?: string[];
  /** Onayda: sahibin hariç tuttuğu satırların adları (gösterim ve kasada ek denetim) */
  haric?: string[];
}
/**
 * Yerel ikizin paket platformu eşlemesini siteli kopyaya taşır (0.42.0): platform ürün eşlemelerinden yerel kopyaya
 * (`yerelId`) bağlı olanların hepsi (bütün platformlar) siteli ya da panelli kopyaya (`ikizId`) bağlanır; tek işlemde,
 * denetim kaydıyla. Yalnız sahip. Bu işten önceki kasa türü bildirmez: Uzaktan düğmeyi göstermez, bulut göndermez
 */
export interface PlatformIkiz {
  yerelId: string;
  ikizId: string;
}
/** Paket eşlemesinin taşınması yalnız sahibin (fiş yeri `urun.duzenle` ile, o da yalnız sahip); bulut, kasa ve arayüz aynı metni yazar */
export const IKIZ_DUZELTME_YALNIZ_SAHIP = 'Paket eşlemesini yalnız sahip taşır';
/**
 * Sipariş fişinin yeri (`urun.duzenle` istasyonu) yalnız `urunIstasyon` bildiren kasaya (0.42.0): eski kasa alanı bilmez,
 * imza tutmazdı. Bulut reddeder (409 `kasa_eski`), arayüz düğmeyi göstermez; metin aynı
 */
export const ISTASYON_KASA_ESKI = 'Kasa güncel değil: ürünün sipariş fişi yerini uzaktan değiştirmek için önce Merkez’den güncelleme gönderin';
/** Kendiliğinden uygulama onayını yalnız sahip verir (bulut, kasa ve arayüz aynı metni yazar) */
export const IKIZ_OTO_YALNIZ_SAHIP = 'Yerel ikizlerin kendiliğinden uygulanmasını yalnız sahip onaylar';
/**
 * Mağazanın denemesini stoğu ve sayımları koruyarak bitirme (docs/03-ENTEGRASYON.md §4.3 "Uzaktan bitirme"). `onizle`:
 * kasa bitirmeyi geri alınan bir işlemde dener, sayıları özetine koyar (`KontrolDurumu.deneme`), hiçbir şey yazmaz.
 * `bitir`: sahibin gördüğü sayıların izi, "listeyi gördüm" ve yazdığı şube adıyla; kasa yeniden hesaplar, sayı
 * değiştiyse hiçbir şey silmez. Yalnız sahip, yalnız kasa bağlıyken, `GUN_SONU_OMRU_MS` ömürle. Stoku da silen yol yoktur
 */
export interface DenemeBitir {
  islem: 'onizle' | 'bitir';
  /** Bitirmede zorunlu: görülen sayıların izi (`DenemeSayilari.iz`) */
  iz?: string;
  /** Kasanın karar veremediği ürün varken "Listeyi gördüm" */
  gordum?: true;
  /** Bitirmede zorunlu: sahibin yazdığı şube adı (`DenemeOnizlemesi.sube`; bulut ve kasa karşılaştırır) */
  onay?: string;
}
const DENEME_IZI_RE = /^[0-9a-f]{32}$/;
/** Özetteki listenin en çok satırı; toplamı `DenemeSayilari.toplam` */
export const DENEME_LISTE_EN_COK = 50;
export const SUBE_ADI_EN_COK = 80;
/** Yalnız sahip (bulut, kasa ve arayüz aynı kural) */
export const DENEME_YALNIZ_SAHIP = 'Denemeyi uzaktan yalnız sahip bitirir';
/** Sayılar bundan eskiyse yeniden istenir (gün sonunun ömrüyle aynı süre) */
export const DENEME_SAYI_OMRU_MS = 30 * 60_000;
/** `deneme.bitir`in Geçmiş'teki adı (`komutOzeti`); Uzaktan bitirmeyi sayı isteğinden bununla ayırır */
export const DENEME_OZETI = {
  onizle: 'Denemeyi bitir: sayıları getir',
  bitir: 'Denemeyi bitir: yalnız deneme satışları silinir, stok ve sayımlar kalır',
} as const satisfies Record<DenemeBitir['islem'], string>;
/** `GUN_SONU_OMRU_MS` içinde kasaya ulaşmayan istek: bulut artık vermez, kasa da uygulamaz; sayı isteği "bitirme isteği" diye anılmaz */
export const DENEME_ESKIDI = {
  onizle: 'Sayı isteği eskidi: 30 dakika içinde kasaya ulaşmadı. Sayıları yeniden getirin',
  bitir: 'Denemeyi bitirme isteği eskidi: 30 dakika içinde kasaya ulaşmadı',
} as const satisfies Record<DenemeBitir['islem'], string>;

/** Yazılan şube adı doğru mu: büyük küçük harf, noktalı İ ve boşluk sayısı fark etmez; boş ad hiçbir şeyle eşleşmez */
export function subeAdiTutar(yazilan: unknown, sube: unknown): boolean {
  return !!sadeAd(sube) && sadeAd(yazilan) === sadeAd(sube);
}
/** Yazılan, şube adının başı mı (boş da): yazarken hata gösterilmez, ad ayrılınca gösterilir */
export const subeAdiBaslar = (yazilan: string, sube: string): boolean => sadeAd(sube).startsWith(sadeAd(yazilan));
const sadeAd = (v: unknown) => (typeof v === 'string' ? v.normalize('NFKC').replace(/\s+/g, ' ').trim().replace(/i\u0307|[iıİ]/g, 'I').toUpperCase() : '');

/** Adedi değişecek ya da rafta bakılacak ürün */
export interface DenemeSatiri {
  ad: string;
  /** İç depo; satış alanında null */
  depo: string | null;
  once: number;
  sonra: number;
  rafaBak: boolean;
  /** Kasa karar veremedi: rafta sayılmalı */
  belirsiz: boolean;
}

/** Bitirilirse ne kalır, ne silinir (shared/types.ts `DenemeStokOnizlemeDTO`'nun Uzaktan'a giden kısmı) */
export interface DenemeSayilari {
  iz: string;
  kalan: { sayim: number; malKabul: number; cikis: number; transfer: number; urun: number; adet: number; musteri: number };
  silinen: { satis: number; odeme: number; iade: number; gun: number; kasaHareketi: number };
  ek: { musteri: number; denetim: number; fis: number; platform: number; rezervasyon: number };
  /** Adedi değişecek ürün sayısı */
  degisen: number;
  /** En çok `DENEME_LISTE_EN_COK` satır: önce karar verilemeyenler, sonra rafta bakılacaklar */
  liste: DenemeSatiri[];
  /** Listenin bütün satırları (yer başına bir) ve onlardaki ürün sayısı */
  toplam: number;
  urun: number;
  /** Bitirme "Listeyi gördüm" ister */
  gorulmeli: boolean;
  /** Düzeltmesi panele yazılamayan ürün sayısı */
  panelDisi: number;
  /** Örnek PIN'iyle kaldığı için kapanacak hesapların adları */
  kapanan: string[];
}

/** Kasanın son önizlemesi: ya sayılar ya da şimdi neden bitirilemediği */
export interface DenemeOnizlemesi {
  at: number;
  /** Onayda yazılacak şube adı */
  sube: string;
  sayilar?: DenemeSayilari;
  /** `anahtar`: iletinin sözlük karşılığı (varsa); arayüz öteki dilde onu yazar */
  engel?: { kod: string; metin: string; anahtar?: string };
}

/** Özetteki önizleme: yalnız sözleşmenin alanları, sınırlı metinler; biçimi tutmazsa yok sayılır */
export function denemeOnizlemesiTemiz(v: unknown): DenemeOnizlemesi | undefined {
  if (!isRecord(v) || !tamSayi(v.at)) return undefined;
  const sube = tekSatir(v.sube, SUBE_ADI_EN_COK);
  if (!sube) return undefined;
  const bas = { at: v.at, sube };
  if (isRecord(v.engel)) {
    const { kod, anahtar } = v.engel;
    const metin = tekSatir(v.engel.metin, SONUC_MESAJ_EN_COK);
    if (typeof kod !== 'string' || !/^[a-z0-9_]{1,40}$/.test(kod) || !metin) return undefined;
    return { ...bas, engel: { kod, metin, ...(typeof anahtar === 'string' && /^hata\.[A-Za-z0-9_.]{1,60}$/.test(anahtar) ? { anahtar } : {}) } };
  }
  const x = v.sayilar;
  if (!isRecord(x) || typeof x.iz !== 'string' || !DENEME_IZI_RE.test(x.iz) || !Array.isArray(x.liste) || !Array.isArray(x.kapanan)) return undefined;
  const kalan = sayilariAl(x.kalan, ['sayim', 'malKabul', 'cikis', 'transfer', 'urun', 'adet', 'musteri']);
  const silinen = sayilariAl(x.silinen, ['satis', 'odeme', 'iade', 'gun', 'kasaHareketi']);
  const ek = sayilariAl(x.ek, ['musteri', 'denetim', 'fis', 'platform', 'rezervasyon']);
  if (!kalan || !silinen || !ek || !tamSayi(x.degisen) || !tamSayi(x.toplam) || !tamSayi(x.urun) || !tamSayi(x.panelDisi) || typeof x.gorulmeli !== 'boolean') return undefined;
  const liste: DenemeSatiri[] = [];
  for (const r of x.liste.slice(0, DENEME_LISTE_EN_COK)) {
    const ad = isRecord(r) ? tekSatir(r.ad, 80) : '';
    if (!isRecord(r) || !ad || !tamSayi(r.once) || !tamSayi(r.sonra)) return undefined;
    liste.push({ ad, depo: tekSatir(r.depo, 60) || null, once: r.once, sonra: r.sonra, rafaBak: r.rafaBak === true, belirsiz: r.belirsiz === true });
  }
  return { ...bas, sayilar: { iz: x.iz, kalan, silinen, ek, degisen: x.degisen, liste, toplam: x.toplam, urun: x.urun, gorulmeli: x.gorulmeli, panelDisi: x.panelDisi, kapanan: x.kapanan.map((k) => tekSatir(k, 40)).filter(Boolean).slice(0, 50) } };
}
const tamSayi = (v: unknown): v is number => Number.isSafeInteger(v);
function sayilariAl<K extends string>(v: unknown, alanlar: readonly K[]): Record<K, number> | null {
  if (!isRecord(v) || !alanlar.every((k) => tamSayi(v[k]))) return null;
  return Object.fromEntries(alanlar.map((k) => [k, v[k]])) as Record<K, number>;
}
/** Onaydaki ürün kimliği: kasanın ürün kimliği biçimi (harf, rakam, `-`, `_`, `:`, `.`) */
const URUN_KIMLIGI_RE = /^[A-Za-z0-9_:.-]{1,64}$/;
/** Yeni seçenek grubu (tek seçim) ve bağlanacağı ürünler: "Latte çeşidi: Klasik, Spanish +₺50…". Fiyat kuruş */
export interface SecenekGrubu {
  ad: string;
  zorunlu: boolean;
  ogeler: { ad: string; fiyat: number; varsayilan: boolean }[];
  urunler: string[];
}

export interface KomutVerileri {
  'personel.ekle': PersonelEkle;
  'personel.duzenle': PersonelDuzenle;
  'personel.pin': PersonelPin;
  'rol.yetki': RolYetki;
  'urun.satis': UrunSatis;
  'secenek.satis': SecenekSatis;
  'ayar.servis': AyarServis;
  'urun.gorunum': UrunGorunum;
  'secenek.grubu': SecenekGrubu;
  'urun.ekle': UrunEkle;
  'secenek.duzenle': SecenekDuzenle;
  'gun.sonu': GunSonu;
  'urun.gorsel': UrunGorsel;
  'urun.duzenle': UrunDuzenle;
  'urun.kaldir': UrunKaldir;
  'surum.donus': SurumDonus;
  'ayar.kapanis': AyarKapanis;
  'gun.acilis': GunAcilis;
  'surum.sabit': SurumSabit;
  'menu.panel': MenuPanel;
  'menu.ikiz': MenuIkiz;
  'platform.ikiz': PlatformIkiz;
  'deneme.bitir': DenemeBitir;
}
export type KomutVerisi = KomutVerileri[KomutTuru];

/** Kuyruktaki komut (bulut yazar, kasa nabızda alır). `imza` = HMAC-SHA256(ASILPOS_CLOUD_SECRET, imzaMetni(...)), base64url */
export interface KomutKaydi<T extends KomutTuru = KomutTuru> {
  id: string;
  tur: T;
  veri: KomutVerileri[T];
  /** Kuyruğa giriş anı (ms) */
  at: number;
  /** İsteyen üye (e-posta) ya da `parola` (parolalı giriş) */
  kim: string;
  /**
   * Komutun gittiği kurulum (Merkez kurulum kimliği). İmzalıdır: ortak anahtar bütün şubelerde aynı olduğundan bir
   * şubenin komutu başka şubenin kuyruğuna kopyalanırsa kasa kendi kimliğiyle karşılaştırıp reddeder
   */
  kurulum: string;
  /**
   * İsteyen üyenin rolü (komut anında). İmzalıdır: kasa yöneticinin komutunu patron olmayan bir kimlikle uygular ve
   * hedefin kasadaki gerçek rolünü yeniden denetler (bulutun gördüğü özet eski olabilir)
   */
  rol: UyeRolu;
  /** İnsan okur özet ("PIN değişikliği: Ayşe"); gizli değer içermez */
  ozet: string;
  imza: string;
}

/** Kasanın bildirdiği sonuç */
export type SonucDurumu = 'uygulandi' | 'reddedildi';
export interface KomutSonucu {
  id: string;
  durum: SonucDurumu;
  /** Kasanın kısa açıklaması (reddedildiyse nedeni); PIN ya da başka gizli değer içermez */
  mesaj: string;
  /** Kasada işlendiği an */
  at: number;
  /**
   * Kasanın kendi adlarıyla özet (`komutOzeti`; ürün ve seçenek `ozetAdi` ile). Bulut geçmişe bunu yazar: kuyruktaki
   * özetin ürün adı istekten gelir ve doğrulanmaz. Eski kasa göndermez
   */
  ozet?: string;
}

/** Panelin gösterdiği satır: bekleyen (kuyrukta) ya da bitmiş */
export type GecmisDurumu = 'bekliyor' | SonucDurumu | 'iptal';
/**
 * Geçmiş satırının türü: kasaya giden komutlar ve bulutun kendi yaptığı işlem. `fiyat.panel` (K5-a): Uzaktan › Menü'den
 * Asil yönetim paneline yazılan fiyat; kasaya komut değildir, kuyruğa girmez (eski arayüz türü tanımasa da özeti yazar)
 */
export type GecmisTuru = KomutTuru | 'fiyat.panel' | 'kasa.panel' | 'uye.islem';
/**
 * `kasa.panel` (O1): Asil yönetim panelinin Yönetim konsolundan "Şimdi güncelle" ve "Sabitlemeyi kaldır" (bulutta yapılır).
 * `uye.islem`: sahibin panel erişimindeki işlemi (davet, rol, şube, iki adım, kaldırma). Kasaların geçmişine hiç girmez:
 * kendi listesindedir, yalnız sahip okur (GET kontrol/uye-gecmis)
 */
export const GECMIS_TUR_ETIKET: Record<GecmisTuru, string> = { ...KOMUT_ETIKET, 'fiyat.panel': 'Fiyat (Asil yönetim panelinde)', 'kasa.panel': 'Kasa güncellemesi (Asil yönetim panelinden)', 'uye.islem': 'Panel erişimi' };

export interface KontrolGecmisi {
  id: string;
  tur: GecmisTuru;
  ozet: string;
  kim: string;
  at: number;
  durum: GecmisDurumu;
  mesaj: string | null;
  bitti: number | null;
  /**
   * Bekleyen `deneme.bitir`i kasa almış (iptali 409 `delivered` alır): sonucu gelmediyse de uygulanmış olabilir. Yalnız
   * ekleme, yalnız o türde ve yalnız `true` iken; öteki işlemlerin satırı değişmez
   */
  teslim?: true;
  /**
   * Fiyat yazımının ayrıntısı (K1, yalnız `fiyat.panel` satırında, yalnız ekleme; eski satırda yok): hangi şubenin hangi
   * ürünü, önceki ve sonraki fiyat (kuruş; tek boyda L 0), Hemen mi. Geçmiş'in "Önceki fiyata dön"ü bununla
   */
  fiyat?: KontrolFiyatIzi;
  /** Yalnız `uye.islem` satırında: kişinin göreceği şubelerin kimlikleri; null bütün şubeler. İşlem şubeye dokunmadıysa yok */
  subeler?: readonly string[] | null;
}

/** GET kontrol/uye-gecmis (yalnız sahip): panel erişimindeki işlemler, yeniden eskiye */
export interface UyeGecmisiYaniti {
  gecmis: KontrolGecmisi[];
}

/** Geçmiş satırındaki fiyat yazımı (K1): Geçmiş'te "Önceki fiyata dön" ve denetim için */
export interface KontrolFiyatIzi {
  /** Panelin şube kimliği ("marina") */
  sube: string;
  item: { id: string } | { siteMenuId: string };
  ad: string;
  onceki: { priceMinor: number; priceMinorL: number };
  sonraki: { priceMinor: number; priceMinorL: number };
  hemen: boolean;
}

/** Geçmiş satırının fiyat izi biçimi tutuyorsa onu, yoksa null (ekran eski ya da bozuk satıra düğme koymaz) */
export function fiyatIziOku(v: unknown): KontrolFiyatIzi | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  const fiyat = (x: unknown) => {
    if (!x || typeof x !== 'object') return null;
    const f = x as Record<string, unknown>;
    const ok = (n: unknown) => Number.isInteger(n) && (n as number) >= 0 && (n as number) <= 100_000_000;
    return ok(f.priceMinor) && ok(f.priceMinorL) ? { priceMinor: f.priceMinor as number, priceMinorL: f.priceMinorL as number } : null;
  };
  const it = o.item && typeof o.item === 'object' ? (o.item as Record<string, unknown>) : null;
  const item = it && typeof it.siteMenuId === 'string' && /^[a-z0-9][a-z0-9-]{1,63}$/.test(it.siteMenuId) ? { siteMenuId: it.siteMenuId } : it && typeof it.id === 'string' && /^[1-9]\d{0,9}$/.test(it.id) ? { id: it.id } : null;
  const onceki = fiyat(o.onceki);
  const sonraki = fiyat(o.sonraki);
  if (typeof o.sube !== 'string' || !/^[a-z0-9-]{1,24}$/.test(o.sube) || !item || !onceki || !sonraki || typeof o.ad !== 'string') return null;
  return { sube: o.sube, item, ad: o.ad.slice(0, 80), onceki, sonraki, hemen: o.hemen === true };
}

// ─── Kasanın yönetim özeti ───────────────────────────────────────────────────

export interface KontrolPersonel {
  id: string;
  ad: string;
  rol: Role;
  renk: string;
  aktif: boolean;
  /** İndirim sınırı (yüzde) */
  indirim: number;
  sonGiris: number | null;
}
export interface KontrolRol {
  rol: Role;
  izinler: Permission[];
  /** Varsayılandan farklı mı (Yönetim › Roller ve yetkiler'de düzenlenmiş) */
  ozel: boolean;
  /** Bu roldeki etkin kişi sayısı */
  kisi: number;
}
/**
 * Kasanın buluta bildirdiği yönetim özeti (nabızda, yalnız değişince): PIN, PIN özeti, maliyet ve kişisel veri YOK.
 * Ürün ve seçeneklerin Satışta bilgisi zaten uzaktan özetinde (bootstrap) gider; burada tekrar edilmez
 */
export interface KontrolDurumu {
  v: number;
  /** Kasanın özeti hazırladığı an */
  at: number;
  /** Kasada uzaktan yönetim açık mı (Yönetim › Ağ ve uzaktan erişim); kapalıysa kasa komutları reddeder */
  acik: boolean;
  /** Kasanın uyguladığı komut türleri */
  turler: KomutTuru[];
  /** PIN şifrelemesi için kasanın açık anahtarı (RSA-OAEP 2048, SHA-256; SPKI, base64) */
  anahtar: string;
  /**
   * Açık anahtarın imzası: HMAC-SHA256(ASILPOS_CLOUD_SECRET, anahtarImzaMetni(kurulum, anahtar)), base64url. Bulut panele
   * anahtarı yalnız imza tutarsa verir: Redis'e yazabilen biri anahtarı kendininkiyle değiştirip PIN'i okuyamaz
   */
  anahtarImza?: string;
  /**
   * Kasanın şube etiketi (Vercel adındaki ŞUBE), yalnız kasa şube anahtarıyla imzalıyorsa (docs/07-UZAKTAN-ERISIM.md
   * §6): bulut bu kasanın komutlarını ve açık anahtar imzasını `ASILPOS_CLOUD_SECRET_<ŞUBE>` ile işler. Yoksa ortak anahtar
   */
  sube?: string;
  personel: KontrolPersonel[];
  roller: KontrolRol[];
  servisModu: ServiceMode;
  /**
   * Kapanış saati hatırlatması ve otomatik gün sonu (KASA-24S, yalnız ekleme; eski kasa göndermez): `saat` "SS:DD" ya da
   * kapalıysa null, `otomatikSaat` 0–23,5
   */
  kapanis?: { saat: string | null; otomatik: boolean; otomatikSaat: number };
  /**
   * Açık gün (KASA-24S, yalnız ekleme; eski kasa göndermez): kimlik, Z, açılış nakdi (kuruş) ve günü açanın adı; açık gün
   * yoksa null. Uzaktan'ın açılış nakdi düzeltmesi bununla
   */
  gun?: { id: string; z: number; acilis: number; acan: string | null } | null;
  /**
   * Menünün kaynağı (GEÇ-OTO, yalnız ekleme; eski kasa göndermez): kasanın uyguladığı kip (`site`, `karma` geçiş dönemi,
   * `panel`), panelin istediği kip (bilinmiyorsa null) ve `kilit`: kasada elle siteye dönüldü, kasa kendiliğinden yeniden
   * geçmez. Uzaktan'ın "Menüyü panelden almayı dene" ve "Menüyü tamamen panelden al" düğmeleri yalnız `karma`da
   */
  menu?: {
    kip: 'site' | 'karma' | 'panel';
    istenen: 'site' | 'karma' | 'panel' | null;
    kilit: boolean;
    /**
     * K5-a (yalnız ekleme; eski kasa göndermez): kasanın Asil yönetim panelindeki şube kimliği (Uzaktan › Menü'nün fiyatı
     * bu şubeye yazılır; açılış verisindeki panel adresine bağlı kalmasın) ve panelin menü ucundan bütünüyle uyguladığı
     * son işaret (yalnız `karma` ve `panel`de; yoksa null)
     */
    sube?: string | null;
    uygulanan?: string | null;
  };
  /**
   * Seçili ayarların okunur karşılığı (TUT-1 PR-5, yalnız ekleme; eski kasa göndermez): Uzaktan "Tümü"de şubelerin ayar
   * farkı (shared/ayar-farki.ts). Sır ve kişisel veri girmez
   */
  ayarlar?: Record<string, string>;
  /**
   * Yerel ikizler (MARINA-İKİZ, yalnız ekleme; eski kasa ve ikizi olmayan şube göndermez): canlı aday sayısı, son kuru
   * çalıştırmanın listesi, geri alınabilir son uygulama (shared/menu-ikiz.ts `IkizOzeti`)
   */
  ikiz?: IkizOzeti;
  /**
   * Denemeyi uzaktan bitirmenin son önizlemesi (`deneme.bitir`; yalnız ekleme): yalnız türü bildiren kasada ve sayılar bir
   * kez istendikten sonra. Bitince ve sayılar değişince düşer
   */
  deneme?: DenemeOnizlemesi;
  /**
   * UG1 (yalnız ekleme; eski kasa göndermez): kasa uzaktan gün sonunda açık adisyonları iptal edebilir (`GunSonu.acik`).
   * Yoksa Uzaktan seçeneği göstermez, bulut `acik`lı gün sonunu reddeder
   */
  gunSonuIptal?: true;
  /**
   * K1 (yalnız ekleme; eski kasa göndermez): kasa Uzaktan'ın hızlı komut sorusunu biliyor (`KOMUT_SINYALI_YOLU`). Komut
   * kasaya genelde 1 dk içinde ulaşır; yoksa 5 dakikalık nabızla (1–5 dk). Uzaktan beklenen süreyi buna göre yazar
   */
  hizliKomut?: true;
  /**
   * 0.42.0 (yalnız ekleme; eski kasa göndermez): kasa `urun.duzenle`'nin `istasyon` alanını biliyor (sipariş fişinin yeri,
   * siteden gelen üründe de). Yoksa Uzaktan istasyon seçimini ve ikiz kartının "Fişin yerini eşitle"sini göstermez, bulut
   * istasyonlu düzenlemeyi reddeder (409 `kasa_eski`)
   */
  urunIstasyon?: true;
  /**
   * KS23 (KP-11/5; yalnız ekleme): kasanın vergi görüntüsü, şube profilinin vergi bölümü (kodlar, oranlar, varsayılan).
   * Yalnız profilinde vergi bölümü olan kasa yazar (Türkiye kasasının özeti ve parmak izi bugünkü gibi); eski kasa yazmaz.
   * Uzaktan ürün komutunun oranlarını ve kodlarını buradan alır (`komutDogrula`'nın üçüncü değişkeni); yoksa Türkiye'nin
   * listesi ve kodsuz. Kasa komutu ayrıca kendi profiliyle denetler (görüntü eski olsa da)
   */
  vergi?: KontrolVergisi;
  /**
   * K2-04 (yalnız ekleme): kasanın para biçimi, yalnız Türk lirası dışında çalışan kasada (Türkiye kasasının özeti ve parmak
   * izi bugünkü gibi); eski kasa yazmaz. Bulut bekleyen işlemin ve sınırlı üyenin fiyat satırının tutarını bununla yazar
   * (shared/uzaktan-sube.ts `subeOzetParasi`); yoksa bugünkü lira yazımı
   */
  para?: ParaProfili;
}

/** Kasanın vergi görüntüsü (`KontrolDurumu.vergi`): şube profilinin vergi bölümüyle aynı biçim (shared/profil.ts) */
export type KontrolVergisi = NonNullable<SubeProfili['vergi']>;
/** Özetteki vergi görüntüsü okunur mu: kod, oran ve varsayılan kod profildeki kuralla (shared/profil.ts); bozuksa null */
export const kontrolVergisiOku = (v: unknown): KontrolVergisi | null => vergiBolumuOku(v) ?? null;
/**
 * Kodlu ürün komutu vergi görüntüsü olmayan kasaya (Türkiye kasası ya da bunu bilmeyen eski kasa): bulut 409 `kasa_eski`,
 * kasa (profilinde vergi yoksa) reddeder; arayüz kod seçimini göstermez
 */
export const VERGI_KODU_KASA_ESKI = 'Kasa vergi kodunu bilmiyor: kasa güncel değil ya da şubesinde vergi kodu yok. Güncel değilse önce Merkez’den güncelleme gönderin';

/** Nabız isteğine eklenen kısım (kasa → bulut) */
export interface NabizKontrol {
  /** Kasadaki özetin parmak izi (durumParmakIzi); bulut kendisindekiyle aynı değilse `durumIste` der */
  ozet: string;
  /** Özetin kendisi: yalnız bulut istediğinde ya da değiştiğinde */
  durum?: KontrolDurumu;
  /** Bildirilmemiş sonuçlar */
  sonuclar?: KomutSonucu[];
}
/** Nabız yanıtına eklenen kısım (bulut → kasa) */
export interface NabizKontrolYaniti {
  /** Buluttaki özet kasanınkinden farklı ya da yok: kasa özeti hemen göndersin */
  durumIste: boolean;
  /** Kasanın uygulayacağı komutlar (sırayla) */
  komutlar: KomutKaydi[];
}

// ─── Panel uçları (api/_kontrol.ts ↔ src/pages/kontrol) ─────────────────────

/** `GET /api/kontrol/durum` (dükkân başlığıyla): panelin bütün verisi */
export interface KontrolPaneli {
  /** Oturumdaki üye: e-posta (parolalı girişte null) ve rolü */
  ben: { eposta: string | null; rol: UyeRolu };
  /** Kasanın son yönetim özeti; kasa bu özelliği içeren sürümde değilse null */
  durum: KontrolDurumu | null;
  /** Kuyrukta bekleyenler (eskiden yeniye) */
  bekleyen: KontrolGecmisi[];
  /** Bitmiş işlemler (yeniden eskiye, en çok GECMIS_EN_COK) */
  gecmis: KontrolGecmisi[];
  /** Merkez'in bildiği kasa: son nabız, kurulu sürüm; dükkân Merkez'de yoksa null */
  kasa: { sonGorulme: number | null; surum: string | null; build: number | null; gunAcik: boolean | null } | null;
  /** Kafe bağlanmadan önceki örnek görünüm: işlem gönderilmez */
  demo?: boolean;
  /**
   * Önceki sürüme dönüş (GERİ1): kanalın sürümleri ve bu kasa için denetimleri, sabitleme. Kanal okunamadıysa ya da eski
   * bulutta yok
   */
  surum?: UzaktanSurumBilgisi;
  /**
   * Panelin gösterdiği kasa (Merkez kurulum kimliği; 29 Kasım 2026, iki şube): arayüz komutla ve iptalle `hedef` olarak geri
   * gönderir, bulut seçili dükkânla aynı değilse reddeder. Eski bulut göndermez
   */
  kurulum?: string;
  /**
   * Kasa Asistanı (KEL-2) bu bulutta kurulu mu: ortam değişkenleri tam (api/_asistan-belirtec.ts `ortamHazir`; Redis'e
   * gidilmez). Yalnız seçili kasanın panelinde ve `true` iken gelir; yoksa Uzaktan yönetimde Asistan kartı görünmez. Açık
   * olup olmadığını (Erişim'deki ayar) oturum ucu söyler. Eski bulut göndermez
   */
  asistan?: true;
}

/** `POST /api/kontrol/komut` gövdesi. `ad`: ürün ya da seçeneğin adı (yalnız geçmişteki özet metni için) */
export interface KomutIstegi {
  tur: KomutTuru;
  veri: unknown;
  ad?: string;
  /**
   * Komutun gideceği kasa: panelin gösterdiği kurulum (`KontrolPaneli.kurulum`). Birden çok şubenin kasası veri
   * gönderirken hedefsiz komut reddedilir (409 `hedef_gerekli`); dükkân başlığıyla farklıysa da (409 `hedef_uyusmuyor`).
   * Kasaya giden komutta değil (orada imzalı `kurulum` var): yalnız panel ile bulut arasında
   */
  hedef?: string;
  /**
   * Yalnız `gun.sonu`: gün kapanınca yeni sürüm hemen kurulsun (Merkez'in "Şimdi güncelle" isteği, bu gün sonuna bağlı:
   * kasa güncellemeyi ancak gün sonu uygulanınca ister)
   */
  guncelle?: boolean;
}
/**
 * "Gün sonu al ve güncelle"de güncelleme isteğinin sonucu (Merkez'in "Şimdi güncelle"siyle aynı karar, api/_merkez.ts
 * updateAskFor): istendi, kasa zaten en güncel sürümde ya da kanalın son sürümü kasanın menü kipini bilmiyor (`kip`,
 * MO-51a; gün sonu yine alınır, güncelleme gönderilmez). `not`: `kip` iken nedeni (Merkez satırındaki notla aynı)
 */
export interface GuncellemeIstegiSonucu {
  /** `sabit`: kasanın sürümü sabit (GERİ1); sabitleme kaldırılmadan güncelleme gönderilmez */
  sonuc: 'istendi' | 'guncel' | 'kip' | 'sabit';
  not: string | null;
}
/** `POST /api/kontrol/komut` yanıtı */
export interface KomutYaniti {
  ok: true;
  komut: KontrolGecmisi;
  /** Yalnız güncellemeli gün sonunda (eski bulut göndermez) */
  guncelleme?: GuncellemeIstegiSonucu;
}

/** `GET /api/kontrol/uyeler` satırı (yalnız sahip görür) */
export interface UzaktanUye {
  eposta: string;
  rol: UyeRolu;
  /** `aktif`: parolasını belirlemiş; `davet`: davet kodu verildi, henüz girmedi */
  durum: 'aktif' | 'davet';
  /** Vercel ortamında tanımlı sahip (ASILPOS_UYE_EPOSTA): panelden değiştirilmez, kaldırılmaz */
  sabit: boolean;
  /** Üyeliğin ya da davetin açıldığı an */
  at: number | null;
  /** Davetin bitişi (yalnız `davet`) */
  davetBitis: number | null;
  /** İki adımlı giriş açık (eski bulut göndermez) */
  ikiAdim?: boolean;
  /** İki adımlı girişin son sıfırlanışı: an ve kim (sahibin e-postası ya da `ortam`: Vercel'deki tek seferlik değer) */
  ikiAdimSifirlama?: { at: number; kim: string } | null;
  /** Üyenin göreceği dükkânlar (kurulum kimlikleri); alan yoksa bütün şubeler, boşsa hiçbiri. Sahip sınırlanmaz */
  subeler?: string[];
  /** Bekleyen davette kişiye seçilen ekran dili; seçilmediyse alan yok */
  dil?: Dil;
  /**
   * Yalnız sahipte: ortamdaki sahiplikten çıkınca kalacağı rol ve göreceği şubeler (`subeler` yoksa hepsi). Sahipken
   * etkisizdir; yazılmadıysa sahiplikten çıkınca panele giremez
   */
  cikinca?: { rol: DavetRolu; subeler?: string[] };
}
/**
 * `POST /api/kontrol/uye-sube` (yalnız sahip): üyenin ya da bekleyen davetin şubeleri. `subeler` açıkça söylenir: null bütün
 * şubeler, dizi yalnız onlar. Ortamdaki sahipte `rol` da gerekir (çıkınca kalacağı rol); `rol: null` yazılmış sınırı
 * kaldırır (sahiplikten çıkınca panele giremez)
 */
export interface UyeSubeIstegi {
  eposta: string;
  subeler: string[] | null;
  rol?: DavetRolu | null;
}
/** `POST /api/kontrol/uye` yanıtı: davet kodu yalnız burada bir kez görünür */
export interface DavetYaniti {
  ok: true;
  kod: string;
  bitis: number;
}

/** `GET /api/uzaktan/iki-adim`: üyenin kendi iki adımlı girişi (Hesabım) */
export interface IkiAdimDurumu {
  acik: boolean;
  /** Vercel'deki tek seferlik sıfırlama (ASILPOS_UYE_IKI_ADIM_SIFIRLA) bu e-postayı gösteriyor: açılamaz */
  sifirlama: boolean;
  /** Örnek görünüm: işlem yapılmaz */
  demo?: boolean;
}
/** `POST /api/uzaktan/iki-adim/baslat` yanıtı: sır yalnız burada, üyenin kendisine bir kez görünür */
export interface IkiAdimBaslatYaniti {
  ok: true;
  /** Karekodun içeriği (`otpauth://totp/…`) */
  adres: string;
  /** Elle girilecek anahtar (base32) */
  anahtar: string;
  /** Bekleyen kurulumun bitişi: ilk kod bu ana kadar girilmeli */
  bitis: number;
}

// ─── Sınırlar ────────────────────────────────────────────────────────────────

/** Davet kodunun ömrü */
export const DAVET_OMRU_MS = 7 * 86_400_000;

/** Komut kasaya bu süre içinde ulaşmazsa kasa uygulamaz ("süresi doldu") */
export const KOMUT_OMRU_MS = 24 * 3600_000;
/**
 * Uzaktan gün sonu daha kısa ömürlü: kasa bundan eski ya da istekten sonra açılmış (yeniden açılmış) güne gelen gün
 * sonunu reddeder, bulut da kasa çevrimdışıyken kuyruğa almaz. Gece çevrimdışı kasaya verilen istek ertesi sabah
 * ulaşıp o arada açılan günü sayımsız kapatıyor, bağlı güncelleme servis ortasında kuruluyordu (inceleme, 23 Kas 2026)
 */
export const GUN_SONU_OMRU_MS = 30 * 60_000;
/** Kasanın saatiyle bulutun saati arasında kabul edilen fark (gelecekten gelen komut) */
export const SAAT_PAYI_MS = 5 * 60_000;
/** Bir dükkânın kuyruğunda en çok bu kadar bekleyen komut */
export const KUYRUK_EN_COK = 50;
/** Bir dükkâna saatte en çok bu kadar komut */
export const SAATLIK_EN_COK = 120;
/** Panelin gösterdiği geçmiş */
export const GECMIS_EN_COK = 100;
/** Kasanın bildirdiği sonuç iletisinin bulutta saklanan en uzun hâli (karakter); uzun ileti kasada kısaltılır */
export const SONUC_MESAJ_EN_COK = 300;

/**
 * Sonuç iletisini `en` karaktere sığdırır: sığmazsa son "; " ya da boşlukta kesilir, sonuna "…" gelir (bulutun kesimi
 * sözcük ortasına düşmesin). İletinin önemli kısmı başta olmalı
 */
export function sonucMetniniKisalt(m: string, en = SONUC_MESAJ_EN_COK): string {
  const t = m.trim();
  if (t.length <= en) return t;
  const kes = t.slice(0, en - 1);
  const sinir = Math.max(kes.lastIndexOf('; '), kes.lastIndexOf('. '));
  const bosluk = kes.lastIndexOf(' ');
  const son = sinir > en / 2 ? sinir : bosluk > en / 2 ? bosluk : kes.length;
  return `${kes.slice(0, son).trimEnd()}…`;
}
/** Komut aldıktan sonra kasa nabzı bu süre boyunca dakikada bir atar (art arda değişiklikler beklemesin) */
export const HIZLI_NABIZ_MS = 60_000;
export const HIZLI_SURE_MS = 10 * 60_000;

/**
 * Hızlı komut sorusu (K1): kasa Uzaktan'a "bana bekleyen komut var mı" diye sorar (Merkez nabzıyla aynı imza: kurulumun
 * kendi anahtarı, `x-laf-kurulum`). Bulut tek Redis okumasıyla yanıtlar (kuyruk işareti, son teslim, Uzaktan açık mı);
 * "var" derse kasa hemen Merkez nabzı atar, komutu alır. Aralığı bulut söyler (`sonra`): bu kasanın Uzaktan yönetimi son
 * 10 dakikada açıldıysa ya da komut bekliyorsa 20 sn, değilse 60 sn (gün açık ya da kapalı fark etmez). Bulut söylemezse
 * 60 sn. Kasada uzaktan yönetim kapalıysa soru gitmez. Eski bulut 404 der: kasa bir saat sormaz. Hata üstel bekler (en çok
 * 15 dk). Kasa başına günde ~1.440 soru (Uzaktan açık her saat +120). Ayrıntı: docs/UZAKTAN-YONETIM.md "Hızlı komut sorusu"
 */
export const KOMUT_SINYALI_YOLU = '/api/merkez/komut-var';
export const SINYAL_IZLENIYOR_MS = 20_000;
export const SINYAL_BOSTA_MS = 60_000;
/** Bulutun söylediği aralığın sınırları (kasa bunların dışını kırpar) */
export const SINYAL_EN_AZ_MS = 15_000;
export const SINYAL_EN_COK_MS = 5 * 60_000;
/** Uzaktan yönetim açıldıktan sonra bu süre kasa sık sorar (bulutta işaretin ömrü) */
export const SINYAL_IZLEME_S = 10 * 60;
/** Bulut bu soruyu bilmiyor (eski bulut, 404): kasa bu süre sormaz */
export const SINYAL_ESKI_BULUT_MS = 60 * 60_000;
/** Hata sonrası bekleme: 30 sn'den başlar, her hatada iki katı, en çok 15 dk */
export const SINYAL_HATA_ILK_MS = 30_000;
export const SINYAL_HATA_EN_COK_MS = 15 * 60_000;
/** Bulutun kurulum başına iki soru arasında istediği en kısa süre (sıkı sorana 429) */
export const SINYAL_BULUT_ARA_MS = 10_000;

// ─── Doğrulama ───────────────────────────────────────────────────────────────

const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const RENK_RE = /^#[0-9a-fA-F]{6}$/;
/** RSA-2048 şifreli metin base64'te 344 karakter; başka uzunluk ve karakter kabul edilmez */
const SIFRELI_RE = /^[A-Za-z0-9+/_-]{300,700}={0,2}$/;
export const KOMUT_ID_RE = /^k_[A-Za-z0-9_-]{16,40}$/;

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const ad = (v: unknown) => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ') : '');
const isRole = (v: unknown): v is Role => typeof v === 'string' && (ROLES as readonly string[]).includes(v);
const isPct = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 100;
/** Kasa ürününün fiyatı: kuruş, tam sayı, 0-100.000 ₺ (`urun.ekle` ve `urun.duzenle`) */
export const URUN_FIYAT_EN_COK = 10_000_000;
const isFiyat = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= URUN_FIYAT_EN_COK;
/**
 * Ürün komutlarının KDV oranları, vergi görüntüsü yokken: Türkiye'nin Uzaktan listesi (shared/vergi.ts
 * `TR_KDV_ORANLARI.uzaktan`; 0, 10, 20), ret metni bugünkü. Görüntü varsa onun oranları (`KomutVergisi`)
 */
const KDV_ORANLARI: readonly unknown[] = TR_KDV_ORANLARI.uzaktan;
const KDV_HATASI = kdvOranHatasi(TR_KDV_ORANLARI.uzaktan);
/** Vergi kodunun biçimi (shared/profil.ts'in kuralı) */
const VERGI_KODU_RE = /^[A-Z0-9]{1,4}$/;

/**
 * Ürün komutunun (`urun.ekle`, `urun.duzenle`) vergi denetimi, `komutDogrula`'nın üçüncü değişkeni (KS23, KP-11/5):
 * - verilmezse ya da null: Türkiye'nin Uzaktan listesi, vergi kodu kabul edilmez (bugünkü kural ve ret metni; Türkiye
 *   kasasına giden komutun verisi ve imza metni aynı);
 * - vergi görüntüsü (`KontrolDurumu.vergi`): görüntünün oranları ve kodları, kod oranla çelişemez; oranı birden çok kod
 *   paylaşıyorsa kod da gelmeli (`VERGI_KODU_SECILMELI`) (bulut ve Uzaktan'ın formu, seçili kasanın görüntüsüyle);
 * - `'kasa'`: yalnız biçim (oran 0–100 tam sayı, kod biçimi). Profilinde vergi bölümü olan kasa imzayı bununla yeniden
 *   kurulan veriden doğrular, oranı ve kodu imzadan sonra kendi profiliyle denetler (server/sync/kontrol.ts; ret denetim
 *   kaydına yazılır). Alanlar her kipte aynı sırayla kurulur: imza metni iki tarafta aynı çıkar
 */
export type KomutVergisi = KontrolVergisi | 'kasa' | null | undefined;

/**
 * Görüntüde o oranı birden çok kod paylaşırken kodsuz gelen ürün komutunun hata kodu (KS23 inceleme düzeltmesi; bulut 400,
 * sözlükte `hata.vergi_kodu_secilmeli`). Kasa aynı kuralı kendi profiliyle imzadan sonra uygular (server/sync/kontrol.ts)
 */
export const VERGI_KODU_SECILMELI = 'vergi_kodu_secilmeli';

/** Ürün komutunun oranı ve (varsa) kodu; ret metni kipe göre */
function urunVergisi(kdv: unknown, kod: unknown, vergi: KomutVergisi): { ok: true; kod: string | undefined } | DogrulamaHatasi {
  if (vergi === 'kasa') {
    if (!Number.isInteger(kdv) || (kdv as number) < 0 || (kdv as number) > 100) return { ok: false, hata: 'KDV oranı anlaşılamadı' };
  } else if (vergi) {
    const oranlar = vergiOranlari({ vergi }, 'urun');
    if (!(oranlar as readonly unknown[]).includes(kdv)) return { ok: false, hata: kdvOranHatasi(oranlar) };
    // Oranı birden çok kod paylaşıyorsa (Kenya %0: C ve A) kod da gelmeli: kasa orandan muaf olmayanı seçerdi. Tek kodlu
    // oran (Kenya %16 → B) kodsuz da geçer, kasada o koda çözülür
    const belirsiz = kod === undefined ? kodsuzOranBelirsiz({ vergi }, kdv) : null;
    if (belirsiz) return { ok: false, hata: belirsiz.hata, hataKodu: VERGI_KODU_SECILMELI, degerler: belirsiz.degerler };
  } else if (!KDV_ORANLARI.includes(kdv)) return { ok: false, hata: KDV_HATASI };
  if (kod === undefined) return { ok: true, kod: undefined };
  if (!vergi) return { ok: false, hata: VERGI_KODU_KASA_ESKI };
  if (typeof kod !== 'string' || !VERGI_KODU_RE.test(kod)) return { ok: false, hata: 'Vergi kodu anlaşılamadı' };
  if (vergi !== 'kasa') {
    const y = vergiYazimi({ vergi }, { oran: kdv as number, kod });
    if (!y.ok) return y;
  }
  return { ok: true, kod };
}
/** Kapanış saati "SS:DD" (00:00–23:59; kasanın `clockTime` kuralı) */
export const KAPANIS_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
/** Otomatik gün sonu saati: 0–23,5, yarım saatte bir (kasanın `autoDayEndHour` kuralı) */
export const otomatikSaatGecerli = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v * 2) && v >= 0 && v <= 23.5;
/** Açılış nakdinin üst sınırı (kuruş): 10 milyon ₺ (kasanın `kurus` şeması gibi makul bir tavan) */
export const ACILIS_EN_COK = 1_000_000_000;
const isAcilis = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= ACILIS_EN_COK;

/**
 * Doğrulamanın reddi. `hataKodu` ve `degerler` yalnız sözlükte iki dilde karşılığı olan retlerde (bugün yalnız
 * `VERGI_KODU_SECILMELI`); öteki retler bugünkü gibi yalnız metin (bulut 400 `bad_body`)
 */
export type DogrulamaHatasi = { ok: false; hata: string; hataKodu?: string; degerler?: Record<string, string | number> };
export type Dogrulama<T extends KomutTuru = KomutTuru> = { ok: true; tur: T; veri: KomutVerileri[T] } | DogrulamaHatasi;

/**
 * Komutu doğrular ve alanları sabit sırayla yeniden kurar (imza metni iki tarafta da aynı çıksın; bilinmeyen alan
 * düşer). Bulut kuyruğa koymadan önce, kasa uygulamadan önce çağırır
 */
export function komutDogrula(tur: unknown, veri: unknown, vergi: KomutVergisi = null): Dogrulama {
  if (typeof tur !== 'string' || !(KOMUT_TURLERI as readonly string[]).includes(tur)) return { ok: false, hata: 'Bilinmeyen işlem' };
  if (!isRecord(veri)) return { ok: false, hata: 'İşlemin bilgileri eksik' };
  const t = tur as KomutTuru;
  switch (t) {
    case 'personel.ekle': {
      const name = ad(veri.ad);
      if (name.length < 1 || name.length > 40) return { ok: false, hata: 'Ad 1-40 karakter olmalı' };
      if (!isRole(veri.rol)) return { ok: false, hata: 'Rol anlaşılamadı' };
      if (veri.renk !== undefined && (typeof veri.renk !== 'string' || !RENK_RE.test(veri.renk))) return { ok: false, hata: 'Renk anlaşılamadı' };
      if (veri.indirim !== undefined && !isPct(veri.indirim)) return { ok: false, hata: 'İndirim sınırı 0-100 arası tam sayı olmalı' };
      if (typeof veri.pin !== 'string' || !SIFRELI_RE.test(veri.pin)) return { ok: false, hata: 'PIN şifrelenmemiş ya da bozuk' };
      // Alan sırası sabit (ad, rol, renk, indirim, pin): imza metni iki tarafta aynı çıkar
      const out = { ad: name, rol: veri.rol } as PersonelEkle;
      if (veri.renk !== undefined) out.renk = (veri.renk as string).toLowerCase();
      if (veri.indirim !== undefined) out.indirim = veri.indirim as number;
      out.pin = veri.pin;
      return { ok: true, tur: t, veri: out };
    }
    case 'personel.duzenle': {
      if (typeof veri.id !== 'string' || !ID_RE.test(veri.id)) return { ok: false, hata: 'Personel anlaşılamadı' };
      const out: PersonelDuzenle = { id: veri.id };
      if (veri.ad !== undefined) {
        const name = ad(veri.ad);
        if (name.length < 1 || name.length > 40) return { ok: false, hata: 'Ad 1-40 karakter olmalı' };
        out.ad = name;
      }
      if (veri.rol !== undefined) {
        if (!isRole(veri.rol)) return { ok: false, hata: 'Rol anlaşılamadı' };
        out.rol = veri.rol;
      }
      if (veri.aktif !== undefined) {
        if (typeof veri.aktif !== 'boolean') return { ok: false, hata: 'Etkin bilgisi anlaşılamadı' };
        out.aktif = veri.aktif;
      }
      if (veri.indirim !== undefined) {
        if (!isPct(veri.indirim)) return { ok: false, hata: 'İndirim sınırı 0-100 arası tam sayı olmalı' };
        out.indirim = veri.indirim;
      }
      if (Object.keys(out).length === 1) return { ok: false, hata: 'Değişiklik yok' };
      return { ok: true, tur: t, veri: out };
    }
    case 'personel.pin': {
      if (typeof veri.id !== 'string' || !ID_RE.test(veri.id)) return { ok: false, hata: 'Personel anlaşılamadı' };
      if (typeof veri.pin !== 'string' || !SIFRELI_RE.test(veri.pin)) return { ok: false, hata: 'PIN şifrelenmemiş ya da bozuk' };
      return { ok: true, tur: t, veri: { id: veri.id, pin: veri.pin } };
    }
    case 'rol.yetki': {
      if (!isRole(veri.rol)) return { ok: false, hata: 'Rol anlaşılamadı' };
      if (veri.rol === 'patron') return { ok: false, hata: 'Patron rolü her yetkiye sahiptir, değiştirilemez' };
      if (!Array.isArray(veri.izinler) || veri.izinler.length > ALL_PERMISSIONS.length) return { ok: false, hata: 'Yetkiler anlaşılamadı' };
      if (veri.izinler.some((p) => typeof p !== 'string' || !(ALL_PERMISSIONS as string[]).includes(p))) return { ok: false, hata: 'Bilinmeyen yetki' };
      // Sabit sıra (yetki listesinin sırası) ve tekil: imza metni iki tarafta aynı
      const izinler = ALL_PERMISSIONS.filter((p) => (veri.izinler as string[]).includes(p));
      return { ok: true, tur: t, veri: { rol: veri.rol, izinler } };
    }
    case 'urun.satis':
    case 'secenek.satis': {
      if (typeof veri.id !== 'string' || !ID_RE.test(veri.id)) return { ok: false, hata: t === 'urun.satis' ? 'Ürün anlaşılamadı' : 'Seçenek anlaşılamadı' };
      if (typeof veri.satista !== 'boolean') return { ok: false, hata: 'Satışta bilgisi anlaşılamadı' };
      return { ok: true, tur: t, veri: { id: veri.id, satista: veri.satista } };
    }
    case 'ayar.servis': {
      if (typeof veri.mod !== 'string' || !(SERVICE_MODES as readonly string[]).includes(veri.mod)) return { ok: false, hata: 'Servis modu anlaşılamadı' };
      return { ok: true, tur: t, veri: { mod: veri.mod as ServiceMode } };
    }
    case 'urun.gorsel': {
      if (typeof veri.id !== 'string' || !ID_RE.test(veri.id)) return { ok: false, hata: 'Ürün anlaşılamadı' };
      if (veri.gorsel !== null && (typeof veri.gorsel !== 'string' || veri.gorsel.length > 300 || !/^https:\/\/laffogato\.net\/[\w\-./?=&%]+$/.test(veri.gorsel))) {
        return { ok: false, hata: 'Görsel yalnız laffogato.net adresinden olabilir' };
      }
      return { ok: true, tur: t, veri: { id: veri.id, gorsel: veri.gorsel as string | null } };
    }
    case 'urun.gorunum': {
      if (typeof veri.id !== 'string' || !ID_RE.test(veri.id)) return { ok: false, hata: 'Ürün anlaşılamadı' };
      if (typeof veri.gorunur !== 'boolean') return { ok: false, hata: 'Görünürlük anlaşılamadı' };
      return { ok: true, tur: t, veri: { id: veri.id, gorunur: veri.gorunur } };
    }
    case 'secenek.grubu': {
      const name = ad(veri.ad);
      if (name.length < 1 || name.length > 40) return { ok: false, hata: 'Grup adı 1-40 karakter olmalı' };
      if (typeof veri.zorunlu !== 'boolean') return { ok: false, hata: 'Zorunlu bilgisi anlaşılamadı' };
      if (!Array.isArray(veri.ogeler) || veri.ogeler.length < 1 || veri.ogeler.length > 30) return { ok: false, hata: 'Grupta 1-30 seçenek olmalı' };
      const ogeler: SecenekGrubu['ogeler'] = [];
      for (const o of veri.ogeler as unknown[]) {
        if (!isRecord(o)) return { ok: false, hata: 'Seçenek anlaşılamadı' };
        const oad = ad(o.ad);
        if (oad.length < 1 || oad.length > 40) return { ok: false, hata: 'Seçenek adı 1-40 karakter olmalı' };
        if (!Number.isInteger(o.fiyat) || (o.fiyat as number) < 0 || (o.fiyat as number) > 10_000_000) return { ok: false, hata: 'Seçenek fiyatı kuruş olarak tam sayı olmalı' };
        ogeler.push({ ad: oad, fiyat: o.fiyat as number, varsayilan: o.varsayilan === true });
      }
      if (ogeler.filter((o) => o.varsayilan).length > 1) return { ok: false, hata: 'Tek seçimli grupta en çok bir varsayılan olur' };
      if (!Array.isArray(veri.urunler) || veri.urunler.length > 200 || veri.urunler.some((u) => typeof u !== 'string' || !ID_RE.test(u))) return { ok: false, hata: 'Ürünler anlaşılamadı' };
      return { ok: true, tur: t, veri: { ad: name, zorunlu: veri.zorunlu, ogeler, urunler: [...new Set(veri.urunler as string[])] } };
    }
    case 'gun.sonu': {
      const not = tekSatir(veri.not, 200);
      // UG1: açık adisyonlar uzaktan yalnız iptal edilir (ödenmez kayıtlı kişi ister; kasada seçilir)
      if (veri.acik !== undefined && veri.acik !== 'iptal') return { ok: false, hata: 'Açık adisyonlar uzaktan yalnız iptal edilir' };
      return { ok: true, tur: t, veri: veri.acik === 'iptal' ? { not, acik: 'iptal' } : { not } };
    }
    case 'secenek.duzenle': {
      if (typeof veri.grup !== 'string' || !ID_RE.test(veri.grup)) return { ok: false, hata: 'Seçenek grubu anlaşılamadı' };
      if (!Array.isArray(veri.ogeler) || veri.ogeler.length > 30) return { ok: false, hata: 'En çok 30 seçenek eklenir' };
      const ogeler: SecenekDuzenle['ogeler'] = [];
      for (const o of veri.ogeler as unknown[]) {
        if (!isRecord(o)) return { ok: false, hata: 'Seçenek anlaşılamadı' };
        const oad = ad(o.ad);
        if (oad.length < 1 || oad.length > 40) return { ok: false, hata: 'Seçenek adı 1-40 karakter olmalı' };
        if (!Number.isInteger(o.fiyat) || (o.fiyat as number) < 0 || (o.fiyat as number) > 10_000_000) return { ok: false, hata: 'Seçenek fiyatı kuruş olarak tam sayı olmalı' };
        ogeler.push({ ad: oad, fiyat: o.fiyat as number });
      }
      if (!Array.isArray(veri.urunler) || veri.urunler.length > 300 || veri.urunler.some((u) => typeof u !== 'string' || !ID_RE.test(u))) return { ok: false, hata: 'Ürünler anlaşılamadı' };
      if (!ogeler.length && !veri.urunler.length) return { ok: false, hata: 'Değişiklik yok' };
      return { ok: true, tur: t, veri: { grup: veri.grup, ogeler, urunler: [...new Set(veri.urunler as string[])] } };
    }
    case 'urun.ekle': {
      const name = ad(veri.ad);
      if (name.length < 1 || name.length > 80) return { ok: false, hata: 'Ürün adı 1-80 karakter olmalı' };
      if (typeof veri.kategori !== 'string' || !ID_RE.test(veri.kategori)) return { ok: false, hata: 'Kategori anlaşılamadı' };
      if (!isFiyat(veri.fiyat)) return { ok: false, hata: 'Fiyat kuruş olarak tam sayı olmalı' };
      const v = urunVergisi(veri.kdv, veri.kod, vergi);
      if (!v.ok) return v;
      if (!Array.isArray(veri.gruplar) || veri.gruplar.length > 20 || veri.gruplar.some((g) => typeof g !== 'string' || !ID_RE.test(g))) return { ok: false, hata: 'Seçenek grupları anlaşılamadı' };
      // Alan sırası sabit (ad, kategori, fiyat, kdv, gruplar, kod); kod yalnız ekleme, yalnız varsa: kodsuz komut bugünkü gibi
      return { ok: true, tur: t, veri: { ad: name, kategori: veri.kategori, fiyat: veri.fiyat as number, kdv: veri.kdv as number, gruplar: [...new Set(veri.gruplar as string[])], ...(v.kod ? { kod: v.kod } : {}) } };
    }
    case 'urun.duzenle': {
      if (typeof veri.id !== 'string' || !ID_RE.test(veri.id)) return { ok: false, hata: 'Ürün anlaşılamadı' };
      // Alan sırası sabit (id, ad, kategori, fiyat, fiyatL, kdv): imza metni iki tarafta aynı çıkar
      const out: UrunDuzenle = { id: veri.id };
      if (veri.ad !== undefined) {
        const name = ad(veri.ad);
        if (name.length < 1 || name.length > 80) return { ok: false, hata: 'Ürün adı 1-80 karakter olmalı' };
        out.ad = name;
      }
      if (veri.kategori !== undefined) {
        if (typeof veri.kategori !== 'string' || !ID_RE.test(veri.kategori)) return { ok: false, hata: 'Kategori anlaşılamadı' };
        out.kategori = veri.kategori;
      }
      if (veri.fiyat !== undefined) {
        if (!isFiyat(veri.fiyat)) return { ok: false, hata: 'Fiyat kuruş olarak tam sayı olmalı' };
        out.fiyat = veri.fiyat;
      }
      if (veri.fiyatL !== undefined) {
        if (veri.fiyatL !== null && !isFiyat(veri.fiyatL)) return { ok: false, hata: 'L fiyatı kuruş olarak tam sayı olmalı' };
        out.fiyatL = veri.fiyatL;
      }
      let kod: string | undefined;
      if (veri.kdv !== undefined || veri.kod !== undefined) {
        // Kod yalnız oranla birlikte (kod oranı belirler; kasanın ucu ikisini birlikte denetler)
        if (veri.kod !== undefined && !vergi) return { ok: false, hata: VERGI_KODU_KASA_ESKI };
        if (veri.kdv === undefined) return { ok: false, hata: 'Vergi kodu KDV oranıyla birlikte gönderilir' };
        const v = urunVergisi(veri.kdv, veri.kod, vergi);
        if (!v.ok) return v;
        out.kdv = veri.kdv as number;
        kod = v.kod;
      }
      // Yalnız ekleme (0.42.0): sıranın sonunda, eski alanların imza metni değişmez
      if (veri.istasyon !== undefined) {
        if (veri.istasyon !== null && (typeof veri.istasyon !== 'string' || !ID_RE.test(veri.istasyon))) return { ok: false, hata: 'Hazırlık yeri (istasyon) anlaşılamadı' };
        out.istasyon = veri.istasyon;
      }
      // Yalnız ekleme (KS23): sıranın en sonunda, yalnız varsa; kodsuz düzenlemenin imza metni değişmez
      if (kod) out.kod = kod;
      if (Object.keys(out).length === 1) return { ok: false, hata: 'Değişiklik yok' };
      return { ok: true, tur: t, veri: out };
    }
    case 'urun.kaldir': {
      if (typeof veri.id !== 'string' || !ID_RE.test(veri.id)) return { ok: false, hata: 'Ürün anlaşılamadı' };
      return { ok: true, tur: t, veri: { id: veri.id } };
    }
    case 'surum.donus': {
      if (!Number.isInteger(veri.build) || (veri.build as number) < 1e9 || (veri.build as number) > 1e11) return { ok: false, hata: 'Sürüm anlaşılamadı' };
      const surum = typeof veri.surum === 'string' && /^\d{1,5}\.\d{1,5}\.\d{1,5}$/.test(veri.surum) ? veri.surum : '';
      const neden = tekSatir(veri.neden, DONUS_NEDENI_EN_COK);
      if (!neden) return { ok: false, hata: 'Dönüşün nedenini yazın' };
      // Alan sırası sabit (build, surum, neden): imza metni iki tarafta aynı çıkar
      return { ok: true, tur: t, veri: { build: veri.build as number, surum, neden } };
    }
    case 'surum.sabit': {
      if (!Number.isInteger(veri.build) || (veri.build as number) < 1e9 || (veri.build as number) > 1e11) return { ok: false, hata: 'Sürüm anlaşılamadı' };
      const surum = typeof veri.surum === 'string' && /^\d{1,5}\.\d{1,5}\.\d{1,5}$/.test(veri.surum) ? veri.surum : '';
      // Alan sırası sabit (build, surum, neden): imza metni iki tarafta aynı çıkar. Neden isteğe bağlı
      return { ok: true, tur: t, veri: { build: veri.build as number, surum, neden: tekSatir(veri.neden, DONUS_NEDENI_EN_COK) } };
    }
    case 'ayar.kapanis': {
      // Alan sırası sabit (kapanis, otomatik{acik, saat}): imza metni iki tarafta aynı çıkar
      const out: AyarKapanis = {};
      if (veri.kapanis !== undefined) {
        if (veri.kapanis !== null && (typeof veri.kapanis !== 'string' || !KAPANIS_RE.test(veri.kapanis))) return { ok: false, hata: 'Kapanış saati SS:DD biçiminde olmalı' };
        out.kapanis = veri.kapanis;
      }
      if (veri.otomatik !== undefined) {
        const o = veri.otomatik;
        if (!isRecord(o) || typeof o.acik !== 'boolean') return { ok: false, hata: 'Otomatik gün sonu anlaşılamadı' };
        if (!otomatikSaatGecerli(o.saat)) return { ok: false, hata: 'Otomatik gün sonu saati 00:00–23:30 arası, yarım saatte bir olmalı' };
        out.otomatik = { acik: o.acik, saat: o.saat };
      }
      if (out.kapanis === undefined && out.otomatik === undefined) return { ok: false, hata: 'Değişiklik yok' };
      return { ok: true, tur: t, veri: out };
    }
    case 'gun.acilis': {
      if (typeof veri.gun !== 'string' || !ID_RE.test(veri.gun)) return { ok: false, hata: 'Gün anlaşılamadı' };
      if (!isAcilis(veri.eski)) return { ok: false, hata: 'Şimdiki açılış nakdi kuruş olarak tam sayı olmalı' };
      if (!isAcilis(veri.yeni)) return { ok: false, hata: 'Yeni açılış nakdi kuruş olarak tam sayı olmalı' };
      if (veri.eski === veri.yeni) return { ok: false, hata: 'Değişiklik yok' };
      const neden = tekSatir(veri.neden, 200);
      // Alan sırası sabit (gun, eski, yeni, neden): imza metni iki tarafta aynı çıkar
      return { ok: true, tur: t, veri: { gun: veri.gun, eski: veri.eski as number, yeni: veri.yeni as number, neden } };
    }
    case 'menu.panel': {
      if (veri.islem !== 'dene' && veri.islem !== 'gec') return { ok: false, hata: 'Menü işlemi anlaşılamadı' };
      return { ok: true, tur: t, veri: { islem: veri.islem } };
    }
    case 'menu.ikiz': {
      if (veri.islem !== 'dene' && veri.islem !== 'uygula' && veri.islem !== 'geri' && veri.islem !== 'oto' && veri.islem !== 'oto-iptal') return { ok: false, hata: 'İkiz işlemi anlaşılamadı' };
      if (veri.iz !== undefined && (typeof veri.iz !== 'string' || !/^[0-9a-f]{1,20}$/.test(veri.iz))) return { ok: false, hata: 'İkiz listesinin parmak izi anlaşılamadı' };
      if (veri.islem === 'oto') {
        // Onay: görülen liste ve seçilen satırlar zorunlu; kasa ikisini de yeniden denetler
        if (typeof veri.iz !== 'string') return { ok: false, hata: 'Onaylanan listenin parmak izi eksik' };
        const secilen = veri.secilen;
        if (!Array.isArray(secilen) || !secilen.length || secilen.length > OTO_SATIR_EN_COK || !secilen.every((id) => typeof id === 'string' && URUN_KIMLIGI_RE.test(id))) {
          return { ok: false, hata: 'Kendiliğinden uygulanacak satırlar anlaşılamadı' };
        }
        if (veri.haric !== undefined && (!Array.isArray(veri.haric) || veri.haric.length > 40 || !veri.haric.every((h) => typeof h === 'string'))) return { ok: false, hata: 'Hariç tutulan satırlar anlaşılamadı' };
        const haric = ((veri.haric as string[] | undefined) ?? []).map((h) => tekSatir(h, 80)).filter(Boolean);
        return { ok: true, tur: t, veri: { islem: 'oto', iz: veri.iz, secilen: [...new Set(secilen as string[])], haric } };
      }
      if (veri.islem === 'uygula' && veri.secilen !== undefined) {
        // Elle uygulamada (0.33.1): kişinin onay penceresinde gördüğü notsuz kesin satırların yerel ürün kimlikleri. Kasa
        // yalnız bunların o an hâlâ notsuz kesin olanlarını yazar; yoksa (eski bulut) canlı listenin notsuz kesin satırları
        const secilen = veri.secilen;
        if (!Array.isArray(secilen) || !secilen.length || secilen.length > OTO_SATIR_EN_COK || !secilen.every((id) => typeof id === 'string' && URUN_KIMLIGI_RE.test(id))) {
          return { ok: false, hata: 'Uygulanacak satırlar anlaşılamadı' };
        }
        return { ok: true, tur: t, veri: { islem: 'uygula', ...(typeof veri.iz === 'string' ? { iz: veri.iz } : {}), secilen: [...new Set(secilen as string[])] } };
      }
      return { ok: true, tur: t, veri: { islem: veri.islem, ...(veri.islem === 'uygula' && typeof veri.iz === 'string' ? { iz: veri.iz } : {}) } };
    }
    case 'platform.ikiz': {
      if (typeof veri.yerelId !== 'string' || !URUN_KIMLIGI_RE.test(veri.yerelId)) return { ok: false, hata: 'Yerel kopya anlaşılamadı' };
      if (typeof veri.ikizId !== 'string' || !URUN_KIMLIGI_RE.test(veri.ikizId)) return { ok: false, hata: 'Siteli kopya anlaşılamadı' };
      if (veri.yerelId === veri.ikizId) return { ok: false, hata: 'Yerel ve siteli kopya aynı ürün olamaz' };
      // Alan sırası sabit (yerelId, ikizId): imza metni iki tarafta aynı çıkar
      return { ok: true, tur: t, veri: { yerelId: veri.yerelId, ikizId: veri.ikizId } };
    }
    case 'deneme.bitir': {
      if (veri.islem === 'onizle') return { ok: true, tur: t, veri: { islem: 'onizle' } };
      if (veri.islem !== 'bitir') return { ok: false, hata: 'Denemeyi bitirme işlemi anlaşılamadı' };
      if (typeof veri.iz !== 'string' || !DENEME_IZI_RE.test(veri.iz)) return { ok: false, hata: 'Önce sayıları getirin' };
      if (veri.gordum !== undefined && typeof veri.gordum !== 'boolean') return { ok: false, hata: 'Listenin onayı anlaşılamadı' };
      const onay = tekSatir(veri.onay, SUBE_ADI_EN_COK);
      if (!onay) return { ok: false, hata: 'Onay için şubenin adını yazın' };
      // Alan sırası sabit: imza metni iki tarafta aynı çıkar
      return { ok: true, tur: t, veri: { islem: 'bitir', iz: veri.iz, ...(veri.gordum === true ? { gordum: true } : {}), onay } };
    }
  }
}

/**
 * Serbest metin alanı (not, neden): denetim karakterleri boşluk, en çok `max` karakter, baştaki ve sondaki boşluk yok.
 * Önce kesilir sonra kırpılır: bulut temizlenmiş veriyi imzalar, kasa aynı veriyi yeniden temizleyip imza metnini kurar;
 * iki kez uygulanınca aynı sonucu vermeli (kesim boşlukta biterse ikinci kırpma onu silip imzayı bozardı)
 */
function tekSatir(v: unknown, max: number): string {
  return typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]+/g, ' ').slice(0, max).trim() : '';
}

/**
 * İmzalanan metin: iki taraf da doğrulanmış (yeniden kurulmuş) veriden üretir. Kurulum ve üyenin rolü de içinde: kasa
 * kurulumu kendi kimliğiyle kurar (başka şubenin komutu tutmaz), rolü kayıttan okur (değiştirilirse imza tutmaz)
 */
export function imzaMetni(k: Pick<KomutKaydi, 'id' | 'tur' | 'veri' | 'at' | 'kim' | 'kurulum' | 'rol'>): string {
  return `${KONTROL_IMZA_ONEKI}:v${KONTROL_SURUM}:${k.kurulum}:${k.id}:${k.tur}:${k.at}:${k.kim}:${k.rol}:${JSON.stringify(k.veri)}`;
}

/** Kasanın açık anahtarının imzalanan metni (`KontrolDurumu.anahtarImza`): kuruluma bağlı, başka şubeye taşınmaz */
export const anahtarImzaMetni = (kurulum: string, anahtar: string) => `${KONTROL_IMZA_ONEKI}-anahtar:v${KONTROL_SURUM}:${kurulum}:${anahtar}`;

/**
 * Kasa ürününün adı, fiyatı, KDV'si ve kaldırılması yalnız sahibin (fiyat hassas işlem; davetli yönetici personeli,
 * Tükendi'yi ve servis modunu yönetir, bu gücü sessizce kazanmaz). Bulut, kasa ve arayüz aynı metni yazar
 */
export const KASA_URUNU_YALNIZ_SAHIP = 'Kasa ürününün adını, fiyatını ve KDV’sini yalnız sahip değiştirir, ürünü yalnız sahip kaldırır';
/**
 * Menünün kaynağını değiştirmek patronun işi (kasada patron PIN'iyle, sahibin kararı 14 Aralık 2026): uzaktan
 * "Menüyü tamamen panelden al"ı yalnız sahip başlatır; raporu ("dene") yönetici de alır
 */
export const MENU_GECIS_YALNIZ_SAHIP = 'Menüyü tamamen panelden almayı uzaktan yalnız sahip başlatır';
/** Otomatik gün sonu kasada patron ayarı (`autoDayEnd`): uzaktan da yalnız sahip; kapanış saatini yönetici de değiştirir */
export const OTOMATIK_GUN_SONU_YALNIZ_SAHIP = 'Otomatik gün sonunu uzaktan yalnız sahip değiştirir';
/** Yönetici reddedilince nedeni (bulut, kasa ve arayüz aynı kuralla) */
export function sahipNedeni(tur: KomutTuru): string {
  if (tur === 'rol.yetki') return 'Rol yetkilerini yalnız sahip değiştirebilir';
  if (tur === 'gun.sonu') return 'Gün sonunu uzaktan yalnız sahip alır';
  if (tur === 'urun.duzenle' || tur === 'urun.kaldir') return KASA_URUNU_YALNIZ_SAHIP;
  if (tur === 'surum.donus') return 'Önceki sürüme dönüşü uzaktan yalnız sahip başlatır';
  if (tur === 'surum.sabit') return 'Sürüm seçimini uzaktan yalnız sahip yapar';
  if (tur === 'ayar.kapanis') return OTOMATIK_GUN_SONU_YALNIZ_SAHIP;
  if (tur === 'menu.ikiz') return IKIZ_OTO_YALNIZ_SAHIP;
  if (tur === 'platform.ikiz') return IKIZ_DUZELTME_YALNIZ_SAHIP;
  if (tur === 'menu.panel') return MENU_GECIS_YALNIZ_SAHIP;
  if (tur === 'deneme.bitir') return DENEME_YALNIZ_SAHIP;
  return 'Patron hesabına yalnız sahip dokunabilir';
}

/**
 * Üye rolü bu komutu verebilir mi. `hedefRol`: komutun dokunduğu personelin kasadaki rolü (düzenleme ve PIN'de) ya da
 * yeni rolü; patron hesabına (ve rol yetkilerine) yalnız sahip dokunur. `veri`: doğrulanmış veri; verildiyse
 * `ayar.kapanis`'in otomatik gün sonu kısmı yalnız sahibin (verilmezse yalnız kapanış saati sayılır)
 */
export function uyeYapabilir(rol: UyeRolu, tur: KomutTuru, hedefRoller: (Role | undefined)[] = [], veri?: unknown): boolean {
  if (rol === 'sahip') return true;
  if (rol === 'izleyici') return false;
  if (tur === 'rol.yetki' || tur === 'gun.sonu' || tur === 'urun.duzenle' || tur === 'urun.kaldir' || tur === 'surum.donus' || tur === 'surum.sabit' || tur === 'platform.ikiz' || tur === 'deneme.bitir') return false;
  if (tur === 'ayar.kapanis' && isRecord(veri) && veri.otomatik !== undefined) return false;
  // Yerel ikizlerin kendiliğinden uygulanması sahibin onayıdır; onayı geri çekmek (oto-iptal) yöneticiye de açık
  if (tur === 'menu.ikiz' && isRecord(veri) && veri.islem === 'oto') return false;
  if (tur === 'menu.panel' && isRecord(veri) && veri.islem === 'gec') return false;
  if (tur.startsWith('personel.') && hedefRoller.some((r) => r === 'patron')) return false;
  return true;
}

// ─── Özet metni ──────────────────────────────────────────────────────────────

export interface OzetAdlari {
  personel?: Record<string, string>;
  urun?: Record<string, string>;
  secenek?: Record<string, string>;
  /** Kategori adları (ürün düzenlemede); bulut bilmez, kasa verir */
  kategori?: Record<string, string>;
  /**
   * Ürünün düzenlemeden önceki değerleri: yalnız kasa bilir (bulutun özeti yeni değeri yazar, kasanınki "400 → 450 ₺").
   * `kategori` kategorinin kimliği
   */
  urunOnce?: Record<string, { fiyat: number; fiyatL: number | null; kdv: number; kategori: string; istasyon?: string | null; kod?: string | null }>;
  /** İstasyon adları (ürün düzenlemede, 0.42.0); bulut bilmez, kasa verir */
  istasyon?: Record<string, string>;
}

/** Özetteki ürün ya da seçenek adı: boşluklar teke iner, en çok 60 karakter (bulut, kasa ve arayüz aynı kuralla) */
export const ozetAdi = (v: string) => v.trim().replace(/\s+/g, ' ').slice(0, 60);
/** Seçeneğin özetteki adı: aynı ad başka grupta da olabilir ("Büyük"), grubun adıyla */
export const secenekOzetAdi = (secenek: string, grup: string) => `${secenek} (${grup})`;

/** Özetteki tutar: kuruştan lira, gereksiz kuruşsuz ("400", "450,5") */
const lira = (k: number) => (k / 100).toLocaleString('tr-TR');
/**
 * Özetteki tutarın yazımı: `sayi` tek tutarı simgesiz yazar, `yaz` bir ya da iki tutarlı parçaya ("400 → 450") birimi
 * ekler. Varsayılanı bugünkü Türk lirası yazımı ("400 → 450 ₺"; Türkiye kasası ve para birimini bildirmeyen kasa); başka
 * para birimli kasanın işlemi onun yazımıyla (shared/uzaktan-sube.ts `subeOzetParasi`: "KES 5,260 → 5,300"), bulutta da
 * kasada da; kasanınki kendi denetim kaydına da yazılır
 */
export interface OzetParasi {
  sayi: (k: number) => string;
  yaz: (metin: string) => string;
}
export const LIRA_OZETI: OzetParasi = { sayi: lira, yaz: (m) => `${m} ₺` };
/** Otomatik gün sonu saatinin metni: 22.5 → "22:30" */
export const otomatikSaatMetni = (h: number) => `${String(Math.floor(h)).padStart(2, '0')}:${h % 1 ? '30' : '00'}`;
/** Gece yarısından sonra, 05:00 dahil ("o gecenin" saati; shared/time.ts `isGunuSaatleri` ile aynı) */
const hmGece = (hm: string) => {
  const [h, m] = hm.split(':').map(Number);
  return h * 60 + m <= 300;
};
/** "eski → yeni"; eski bilinmiyorsa ya da aynıysa yalnız yeni */
const degisim = (eski: string | undefined, yeni: string) => (eski === undefined || eski === yeni ? yeni : `${eski} → ${yeni}`);

/** Geçmişte görünen kısa metin ("PIN değişikliği: Ayşe"); gizli değer içermez */
export function komutOzeti<T extends KomutTuru>(tur: T, veri: KomutVerileri[T], adlar: OzetAdlari = {}, para: OzetParasi = LIRA_OZETI): string {
  const kisi = (id: string) => adlar.personel?.[id] ?? 'bilinmeyen personel';
  switch (tur) {
    case 'personel.ekle': {
      const v = veri as PersonelEkle;
      return `Personel ekle: ${v.ad} (${ROLE_LABELS[v.rol]})`;
    }
    case 'personel.duzenle': {
      const v = veri as PersonelDuzenle;
      const parts = [
        v.ad !== undefined && `ad “${v.ad}”`,
        v.rol !== undefined && `rol ${ROLE_LABELS[v.rol]}`,
        v.aktif !== undefined && (v.aktif ? 'hesabı aç' : 'hesabı kapat'),
        v.indirim !== undefined && `indirim sınırı %${v.indirim}`,
      ].filter(Boolean);
      return `Personel düzenle: ${kisi(v.id)} (${parts.join(', ')})`;
    }
    case 'personel.pin':
      return `PIN değiştir: ${kisi((veri as PersonelPin).id)}`;
    case 'rol.yetki': {
      const v = veri as RolYetki;
      return `Rol yetkileri: ${ROLE_LABELS[v.rol]} (${v.izinler.length} yetki)`;
    }
    case 'urun.satis': {
      const v = veri as UrunSatis;
      return `${v.satista ? 'Satışa aç' : 'Tükendi'}: ${adlar.urun?.[v.id] ?? 'ürün'}`;
    }
    case 'secenek.satis': {
      const v = veri as SecenekSatis;
      return `${v.satista ? 'Satışa aç' : 'Tükendi'}: ${adlar.secenek?.[v.id] ?? 'seçenek'}`;
    }
    case 'ayar.servis':
      return `Servis modu: ${SERVICE_MODE_LABEL[(veri as AyarServis).mod]}`;
    case 'urun.gorsel': {
      const v = veri as UrunGorsel;
      return `${v.gorsel ? 'Görsel ekle' : 'Görseli kaldır'}: ${adlar.urun?.[v.id] ?? 'ürün'}`;
    }
    case 'urun.gorunum': {
      const v = veri as UrunGorunum;
      return `${v.gorunur ? 'Kasada göster' : 'Kasada gizle'}: ${adlar.urun?.[v.id] ?? 'ürün'}`;
    }
    case 'gun.sonu':
      return (veri as GunSonu).acik === 'iptal' ? 'Gün sonu (Z) al; açık adisyonlar iptal' : 'Gün sonu (Z) al';
    case 'secenek.duzenle': {
      const v = veri as SecenekDuzenle;
      return `Seçenek grubuna ekle: ${[v.ogeler.map((o) => o.ad).join(', '), v.urunler.length ? `${v.urunler.length} ürün` : ''].filter(Boolean).join('; ')}`;
    }
    case 'urun.ekle': {
      const v = veri as UrunEkle;
      return `Ürün ekle: ${v.ad} (${para.yaz(para.sayi(v.fiyat))})`;
    }
    case 'urun.duzenle': {
      // "Ürün düzenle: Karaoke saati (fiyat 400 → 450 ₺)": eski değer yalnız kasanın özetinde (adlar.urunOnce)
      const v = veri as UrunDuzenle;
      const once = adlar.urunOnce?.[v.id];
      const kategori = (id: string | undefined) => (id === undefined ? undefined : adlar.kategori?.[id]);
      const istasyonAdi = (id: string | null) => (id === null ? 'kategorinin yeri' : (adlar.istasyon?.[id] ?? 'değişti'));
      const parts = [
        v.ad !== undefined && `ad “${v.ad}”`,
        v.kategori !== undefined && `kategori ${degisim(kategori(once?.kategori), kategori(v.kategori) ?? 'değişti')}`,
        v.fiyat !== undefined && `fiyat ${para.yaz(degisim(once && para.sayi(once.fiyat), para.sayi(v.fiyat)))}`,
        v.fiyatL !== undefined && (v.fiyatL === null ? 'tek boy' : `L ${para.yaz(degisim(once?.fiyatL != null ? para.sayi(once.fiyatL) : undefined, para.sayi(v.fiyatL)))}`),
        // Kodlu düzenlemede (KS23) oranın yanında kod: "KDV %0 C → %0 A"; kodsuzda bugünkü metin
        v.kdv !== undefined && `KDV ${v.kod === undefined ? degisim(once && `%${once.kdv}`, `%${v.kdv}`) : degisim(once && `%${once.kdv}${once.kod ? ` ${once.kod}` : ''}`, `%${v.kdv} ${v.kod}`)}`,
        v.istasyon !== undefined && `fiş yeri ${degisim(once && once.istasyon !== undefined ? istasyonAdi(once.istasyon) : undefined, istasyonAdi(v.istasyon))}`,
      ].filter(Boolean);
      return `Ürün düzenle: ${adlar.urun?.[v.id] ?? 'ürün'} (${parts.join(', ')})`;
    }
    case 'urun.kaldir':
      return `Satıştan kaldır: ${adlar.urun?.[(veri as UrunKaldir).id] ?? 'ürün'}`;
    case 'surum.donus': {
      const v = veri as SurumDonus;
      return `Önceki sürüme dön: ${v.surum || v.build} (${v.neden.slice(0, 80)})`;
    }
    case 'surum.sabit': {
      const v = veri as SurumSabit;
      return `Bu sürümde kalsın: ${v.surum || v.build}${v.neden ? ` (${v.neden.slice(0, 80)})` : ''}`;
    }
    case 'ayar.kapanis': {
      const v = veri as AyarKapanis;
      const saat = (hm: string) => `${hm}${hmGece(hm) ? ' (gece)' : ''}`;
      const parts = [
        v.kapanis !== undefined && (v.kapanis === null ? 'kapanış saati hatırlatması kapalı' : `kapanış saati ${saat(v.kapanis)}`),
        v.otomatik !== undefined && (v.otomatik.acik ? `otomatik gün sonu ${saat(otomatikSaatMetni(v.otomatik.saat))}` : 'otomatik gün sonu kapalı'),
      ].filter(Boolean);
      return `Gün sonu ayarı: ${parts.join(', ')}`;
    }
    case 'gun.acilis': {
      const v = veri as GunAcilis;
      return `Açılış nakdini düzelt: ${para.yaz(`${para.sayi(v.eski)} → ${para.sayi(v.yeni)}`)}${v.neden ? ` (${v.neden.slice(0, 80)})` : ''}`;
    }
    case 'menu.panel':
      return (veri as MenuPanel).islem === 'gec' ? 'Menüyü tamamen panelden al' : 'Menüyü panelden almayı dene (rapor)';
    case 'menu.ikiz': {
      const islem = (veri as MenuIkiz).islem;
      if (islem === 'oto') {
        const v = veri as MenuIkiz;
        const haric = v.haric ?? [];
        return `Yerel ikizler: gün kapalıyken kendiliğinden uygula (${v.secilen?.length ?? 0} satır${haric.length ? `; hariç: ${haric.slice(0, 3).join(', ')}${haric.length > 3 ? ` ve ${haric.length - 3} satır` : ''}` : ''})`;
      }
      if (islem === 'oto-iptal') return 'Yerel ikizler: kendiliğinden uygulama onayını geri çek';
      if (islem === 'uygula') {
        const n = (veri as MenuIkiz).secilen?.length;
        return `Yerel ikizler: uygula (${n ? `${n} satır; ` : ''}yerel kopya gizlenir, siteli görünür)`;
      }
      return islem === 'geri' ? 'Yerel ikizler: geri al' : 'Yerel ikizler: kuru çalıştır (liste)';
    }
    case 'secenek.grubu': {
      const v = veri as SecenekGrubu;
      return `Seçenek grubu: ${v.ad} (${v.ogeler.map((o) => o.ad).join(', ')}; ${v.urunler.length} ürün)`;
    }
    case 'platform.ikiz':
      return `Paket eşlemesini siteli kopyaya taşı: ${adlar.urun?.[(veri as PlatformIkiz).yerelId] ?? 'ürün'}`;
    case 'deneme.bitir':
      return DENEME_OZETI[(veri as DenemeBitir).islem];
    default:
      return KOMUT_ETIKET[tur];
  }
}

// ─── Parmak izi ──────────────────────────────────────────────────────────────

/** Kararlı JSON (anahtarlar sıralı): aynı özet her yerde aynı metni verir */
export function kararliJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(kararliJson).join(',')}]`;
  if (isRecord(v))
    return `{${Object.keys(v)
      .filter((k) => v[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${kararliJson(v[k])}`)
      .join(',')}}`;
  return JSON.stringify(v ?? null);
}

/**
 * Özetin parmak izi (değişiklik tespiti; güvenlik için değil): `at` dışındaki alanların kararlı JSON'unun 53 bitlik
 * cyrb53 özeti, onaltılık. Tarayıcıda ve Node'da aynı
 */
export function durumParmakIzi(d: KontrolDurumu): string {
  const { at: _at, ...rest } = d;
  const s = kararliJson(rest);
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) {
    const ch = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, '0');
}

/** Kasanın özeti okunur mu (bulut ve arayüz eski ya da bozuk özetle komut göndermesin) */
export function durumGecerli(d: unknown): d is KontrolDurumu {
  if (!isRecord(d)) return false;
  return (
    Number.isInteger(d.v) &&
    (d.v as number) >= 1 &&
    typeof d.acik === 'boolean' &&
    Array.isArray(d.turler) &&
    typeof d.anahtar === 'string' &&
    Array.isArray(d.personel) &&
    Array.isArray(d.roller) &&
    typeof d.servisModu === 'string'
  );
}
