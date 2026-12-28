import { cevir, type Dil, sozlukteVar, VARSAYILAN_DIL } from './dil';
import type { KomutTuru } from './kontrol';
import { ALL_PERMISSIONS, type Permission, permissionLabel, type Role, SITESIZ_ADLAR } from './permissions';
import { type IsTuru, type SubeProfili, type Ulke, varsayilanProfilMi } from './profil';

/**
 * Şube profiline bağlı ekranlar, uçlar, ayarlar ve komutlar (KP-12; docs/09-KENYA-PERAKENDE.md, docs/03-ENTEGRASYON.md §4i
 * "Perakende ve yurt dışı ön ayarı"). Panelin KP-10'undaki düzenin (lafmaliyet src/lib/sube-tipi.ts `TIPLI_EKRANLAR`) kasadaki
 * eşi: TEK tablo, iki ayrı boyut.
 *
 * - **İş türü** (`isTuru`): kafeye özel olan (masa, bar ve mutfak ekranı, bahşiş, rezervasyon, çağrı ekranı, karaoke, seçenek
 *   grupları, Mal girişi, porsiyon sayacı) mağaza (`perakende`) şubesinde kapalı.
 * - **Ülke** (`ulke`): Türkiye'ye özel olan (yazarkasa ve eğitim cihazı, AsilPOS öncesi dönemin günleri) Türkiye dışındaki
 *   şubede kapalı.
 * - **İkisi birden**: Türkiye kafesinin parçası olan (yemek kartı, paket platformları, laffogato sitesi, servis ücreti) hem
 *   mağazada hem Türkiye dışında kapalı. Servis ücreti: oranı Türkiye'nin KDV'sine sabit (shared/order-calc.ts
 *   SERVICE_KDV_RATE = 10, yurt dışında yanlış vergi) ve yalnız masa siparişine biner (mağazada masa yok); Kenya'nın Z'sinde
 *   %10'luk satır çıkmasın. Oranı profile bağlamak bu işin dışında.
 *
 * Kafe ve Türkiye (varsayılan profil, bugünkü her kasa) → hiçbir kapı kapanmaz: bu dosyanın her yardımcısı profil yoksa ya da
 * varsayılansa girdiyi aynen döner (tests/profil-kapilari-sabit.test.ts). Mağaza ve Türkiye → yalnız iş türü kapıları (ve
 * ikisi birden olanlar); kafe ve Kenya → yalnız ülke kapıları (ve ikisi birden olanlar).
 *
 * Kapıyı sunucu uygular (kural 3): kapalı ekranın ucu 403 `profil_kapali` ("Masalar mağaza şubesinde kullanılmıyor") döner,
 * veri vermez ve yazmaz (server/lib/profil-kapisi.ts). Arayüzün menüsü, rotaları, komut paleti, yönetim bölümleri, rapor
 * sekmeleri ve ayar kartları aynı tabloya bakar (src/lib/profilKapisi.ts). AsilPOS Uzaktan komutları kasada aynı kapıdan
 * geçer (server/sync/kontrol.ts). Uzaktan'ın arayüzü tek kasa seçiliyken o kasanın profiliyle kapanır (menü, rotalar, rapor
 * sekmeleri; "Tümü"de profil yok sayılır; KP-11/2), mağazanın ekleri Uzaktan'da açılmaz (src/lib/profilKapisi.ts).
 */

export interface ProfilKosulu {
  /** Yalnız bu iş türlerinde açık (kafeye özel) */
  isTurleri?: readonly IsTuru[];
  /** Yalnız bu ülkelerde açık (Türkiye'ye özel) */
  ulkeler?: readonly Ulke[];
}

const KAFEDE: ProfilKosulu = { isTurleri: ['kafe'] };
const TURKIYEDE: ProfilKosulu = { ulkeler: ['TR'] };
const KAFEDE_TURKIYEDE: ProfilKosulu = { isTurleri: ['kafe'], ulkeler: ['TR'] };

export interface ProfilKapisi {
  /** Kapalı olanın adı (hata metninin öznesi): "Masalar mağaza şubesinde kullanılmıyor" */
  ad: string;
  kosul: ProfilKosulu;
  /** Kapının kapattıkları (belge ve rapor için tek satır) */
  kapsam: string;
}

export const PROFIL_KAPILARI = {
  masa: { ad: 'Masalar', kosul: KAFEDE, kapsam: 'masa planı, masa siparişi, masa taşıma ve birleştirme, kalem aktarma, masa no, kişi sayısı ve hesap bölme, servis modu (mağaza self serviste: tezgâh satışı)' },
  mutfak: { ad: 'Bar ve mutfak ekranı', kosul: KAFEDE, kapsam: 'bar ekranı, istasyonlar, bara gönder ve bar fişi (kalem istasyonsuz, teslim sayılır), hazırlama süresi raporu' },
  bahsis: { ad: 'Bahşiş', kosul: KAFEDE, kapsam: 'ödemede bahşiş alanı ve ayarı' },
  rezervasyon: { ad: 'Rezervasyonlar', kosul: KAFEDE, kapsam: 'rezervasyon ekranı' },
  cagri: { ad: 'Çağrı ekranı', kosul: KAFEDE, kapsam: 'müşteri numarası çağrı ekranı' },
  karaoke: { ad: 'Karaoke', kosul: KAFEDE, kapsam: 'oda sayacı, site karaoke rezervasyonları, oda ücreti' },
  secenek: { ad: 'Seçenek grupları ve happy hour', kosul: KAFEDE, kapsam: 'seçenek grupları (süt, şurup), seçenek tükendisi, happy hour' },
  malGirisi: { ad: 'Mal girişi', kosul: KAFEDE, kapsam: 'panelin hammadde defterine yazan ekran (mağazada mal kabul panelde, KP-49)' },
  porsiyon: { ad: 'Günlük porsiyon sayacı', kosul: KAFEDE, kapsam: 'ürünün günlük porsiyon sayacı (kafenin stok parçası)' },
  servisUcreti: { ad: 'Servis ücreti', kosul: KAFEDE_TURKIYEDE, kapsam: 'masa siparişine eklenen servis ücreti (Türkiye KDV oranıyla)' },
  yemekKarti: { ad: 'Yemek kartı', kosul: KAFEDE_TURKIYEDE, kapsam: 'yemek kartı ödeme türleri (Pluxee, Multinet …) ve ödemesi' },
  paketPlatform: { ad: 'Paket platformları', kosul: KAFEDE_TURKIYEDE, kapsam: 'Yemeksepeti, Getir, Trendyol Go: ayar, ürün eşleme, siparişler, rapor' },
  site: { ad: 'laffogato sitesi', kosul: KAFEDE_TURKIYEDE, kapsam: 'site menüsü, online sipariş ve masa çağrısı, yerel ikizler (site bağlantısı kurulmamış sayılır)' },
  yazarkasa: { ad: 'Yazarkasa POS', kosul: TURKIYEDE, kapsam: 'ÖKC (Pavo, TokenX, Token kablolu), eğitim cihazı, e-arşiv fişi, banka gün sonu' },
  oncekiDonem: { ad: 'Önceki kasa programının günleri', kosul: TURKIYEDE, kapsam: 'AsilPOS öncesi dönemin günlerinin Asil yönetim panelinden alınması (Türkiye şubeleri)' },
} as const satisfies Record<string, ProfilKapisi>;

export type ProfilKapiAnahtari = keyof typeof PROFIL_KAPILARI;
export const PROFIL_KAPI_ANAHTARLARI = Object.keys(PROFIL_KAPILARI) as ProfilKapiAnahtari[];

/** Kapalı ucun kararlı hata kodu (403; çeviri anahtarı `hata.profil_kapali.403`) */
export const PROFIL_KAPALI = 'profil_kapali';

/** Kapının bağlı olduğu boyut: `isTuru` (kafeye özel), `ulke` (Türkiye'ye özel) ya da `ikisi` */
export function kapiBoyutu(kapi: ProfilKapiAnahtari): 'isTuru' | 'ulke' | 'ikisi' {
  const k: ProfilKosulu = PROFIL_KAPILARI[kapi].kosul;
  return k.isTurleri && k.ulkeler ? 'ikisi' : k.isTurleri ? 'isTuru' : 'ulke';
}

/** Profil yok ya da varsayılan: hiçbir kapı çalışmaz (bugünkü kasa) */
const etkisiz = (p: SubeProfili | null | undefined): p is null | undefined => !p || varsayilanProfilMi(p);

/** Koşul profilde tutuyor mu; profil yoksa ya da varsayılansa her zaman */
export function profilKosuluTutar(kosul: ProfilKosulu, p: SubeProfili | null | undefined): boolean {
  if (etkisiz(p)) return true;
  if (kosul.isTurleri && !kosul.isTurleri.includes(p.isTuru)) return false;
  if (kosul.ulkeler && !kosul.ulkeler.includes(p.ulke)) return false;
  return true;
}

/** Kapı açık mı; `null` kapı (sınıfı "her profilde") her zaman açık */
export function kapiAcik(kapi: ProfilKapiAnahtari | null | undefined, p: SubeProfili | null | undefined): boolean {
  return !kapi || profilKosuluTutar(PROFIL_KAPILARI[kapi].kosul, p);
}

/** Kapıyı kapatan: iş türü (mağaza) önce, sonra ülke */
export function profilKapaliNedeni(kapi: ProfilKapiAnahtari, p: SubeProfili | null | undefined): 'isTuru' | 'ulke' {
  const k: ProfilKosulu = PROFIL_KAPILARI[kapi].kosul;
  return p && k.isTurleri && !k.isTurleri.includes(p.isTuru) ? 'isTuru' : 'ulke';
}

/**
 * Profil bir kafe ya da Türkiye kapısını kapatıyor mu (mağaza ya da Türkiye dışı). Böyle bir şube siteye bağlanmaz; kurulum
 * temizliği (server/sync/sitesiz-kurulum.ts) ve kendi adı olmayan mağazanın adı (server/lib/settings.ts) aynı sınıra bakar
 */
export const profilKafedenFarkli = (p: SubeProfili | null | undefined): boolean => PROFIL_KAPI_ANAHTARLARI.some((k) => !kapiAcik(k, p));

/**
 * Kapalı kapının metni (hata iletisi, adresle açılan kapalı ekran): nedeni önce iş türü ("Masalar mağaza şubesinde
 * kullanılmıyor"), sonra ülke ("Yazarkasa POS Türkiye dışındaki şubede kullanılmıyor")
 */
export function profilKapaliMetni(kapi: ProfilKapiAnahtari, p: SubeProfili | null | undefined): string {
  const neden = profilKapaliNedeni(kapi, p) === 'isTuru' ? 'mağaza şubesinde' : 'Türkiye dışındaki şubede';
  return `${PROFIL_KAPILARI[kapi].ad} ${neden} kullanılmıyor`;
}

// ─── Mağazaya özel olanlar (ters kapı) ──────────────────────────────────────

/**
 * Yalnız belli iş türünde AÇIK olanlar (KP-13): kapıların tersi. Kapı varsayılan profilde hep açıktır (kafeye özel olan
 * mağazada kapanır); ek varsayılan profilde hep KAPALIDIR (mağazaya özel olan kafede yoktur). Kapı tablosuna girmez:
 * `PROFIL_KAPI_ANAHTARLARI`'nı tarayan yardımcılar ("profil kafe ekranlarını kapatıyor mu",
 * server/sync/sitesiz-kurulum.ts) ekleri saymaz. Kapalı ekin ucu ya da alanı 403 `profil_kapali` alır
 * ("Mağaza ürün bilgileri yalnız mağaza şubesinde kullanılır"); var olan değerin aynısı geçer (server/routes/admin.ts `kapaliAlan`).
 * Ekin adı ve kapalı metni tabloda değil, yalnız çeviri sözlüğünde (`hata.profil_kapali.ek.<ek>`; `profilEkKapaliMetni`)
 */
export const PROFIL_EKLERI = {
  magazaUrun: {
    isTurleri: ['perakende'],
    kapsam: 'ürünün stok kodu, grup kodu (renk ve ebat çeşitleri), nitelikleri, satış birimi ve liste fiyatı; barkod ve stok kodunun ürünler arasında tekilliği',
  },
  // KP-15a: mağazanın satış ekranı (okutmayla satış; aynı ürünün satırında adet artırma ucu). KP-15b: beklet ve geri çağır.
  // KS33: açık hesap tahsilatının aynı gün iptali (önce yalnız mağazada)
  magazaSatis: {
    isTurleri: ['perakende'],
    kapsam:
      'okuyucuyla satış ekranı, sunucuda ürün araması, aynı ürünün satırında adet artırma (POST /api/orders/:id/items/:itemId/adet), satışı bekletme ve geri çağırma (POST /api/orders/:id/beklet ve /geri-cagir, GET /api/orders/bekleyenler), açık hesap tahsilatının aynı gün iptali (POST /api/cash/collections/:id/void; KS33), fiyatsız hediye fişi (POST /api/orders/:id/hediye-fisi)',
  },
  // KP-16a: mağazada da yalnız şubenin `stok` özelliği açıkken (Asil yönetim panelinin şube profili; ev ve yaşamda varsayılan açık)
  magazaStok: {
    isTurleri: ['perakende'],
    ozellik: 'stok',
    kapsam: 'stok defteri (satışta düşme; iptal, ödeme iptali, yeniden açma ve iadede geri alma; hasarlı iade), Yönetim › Stok ve uçları',
  },
  // KP-17a: önceki günlerin fişinden iade; mağazada da yalnız şubenin `iade` özelliği açıkken (docs/kenya/iade-tasarim.md)
  magazaIade: {
    isTurleri: ['perakende'],
    ozellik: 'iade',
    kapsam: 'önceki günlerin fişinden iade belgesi (İade ekranı ve uçları, iade süresi ayarı, ürünün "iade edilmez (hijyen)" işareti, iade yetkileri), Z\'de ve gün yükünde önceki gün iadeleri bloğu',
  },
  // Etiket basımı; mağazada da yalnız şubenin `etiket` özelliği açıkken
  magazaEtiket: {
    isTurleri: ['perakende'],
    ozellik: 'etiket',
    kapsam: 'Etiket bas ekranı, uçları ve yetkisi; USB etiket yazıcısının köprüsü; etiket yazıcısının fiş yazıcısı seçilmemesi (server/services/fis-yazicisi.ts)',
  },
} as const satisfies Record<string, ProfilEki>;

/**
 * Mağazaya özel ek: açık olduğu iş türleri; `ozellik` verilmişse şubenin profilinde o özellik de açık olmalı. Adı ve kapalı
 * metni tabloda değil, çeviri sözlüğünde (`hata.profil_kapali.ek.<ek>`, özelliği olanda `hata.profil_kapali.ozellik.<ek>`)
 */
export interface ProfilEki {
  isTurleri: readonly IsTuru[];
  /** Profilin `ozellikler` dizisinde bulunması gereken kimlik (plan §3.4 özellik kataloğu) */
  ozellik?: string;
  kapsam: string;
}

export type ProfilEkAnahtari = keyof typeof PROFIL_EKLERI;
export const PROFIL_EK_ANAHTARLARI = Object.keys(PROFIL_EKLERI) as ProfilEkAnahtari[];

/**
 * Ek açık mı: profil varsayılan değil, iş türü ekin türlerinden biri ve (ekin özelliği varsa) şubede o özellik açık. Profil
 * yoksa ya da varsayılansa hiçbir ek açık değil
 */
export function ekAcik(ek: ProfilEkAnahtari, p: SubeProfili | null | undefined): boolean {
  if (etkisiz(p)) return false;
  const e: ProfilEki = PROFIL_EKLERI[ek];
  return e.isTurleri.includes(p.isTuru) && (!e.ozellik || p.ozellikler.includes(e.ozellik));
}

/**
 * Kapalı ekin metni: "Mağaza ürün bilgileri yalnız mağaza şubesinde kullanılır"; mağazada özelliği kapalıysa "Stok bu
 * şubede açık değil". Çeviri sözlüğünden (`hata.profil_kapali.ek.<ek>`, `hata.profil_kapali.ozellik.<ek>`): sunucu
 * Türkçesini yazar, istemci 403 `profil_kapali` yanıtının `ek` (özelliği kapalıysa `kural`) alanından çevirir (src/lib/api.ts)
 */
export function profilEkKapaliMetni(ek: ProfilEkAnahtari, p?: SubeProfili | null, dil: Dil = 'tr'): string {
  return profilEkOzelligiKapali(ek, p) ? cevir(dil, `hata.profil_kapali.ozellik.${ek as ProfilOzellikliEk}`) : cevir(dil, `hata.profil_kapali.ek.${ek}`);
}

/** Şube ekin iş türünde ama ekin istediği özellik profilde kapalı mı (mağazada stok ya da iade kapalı) */
export function profilEkOzelligiKapali(ek: ProfilEkAnahtari, p?: SubeProfili | null): boolean {
  const e: ProfilEki = PROFIL_EKLERI[ek];
  return !!p && !etkisiz(p) && e.isTurleri.includes(p.isTuru) && !!e.ozellik && !p.ozellikler.includes(e.ozellik);
}

/** Özelliğe bağlı ekler (kapalı metni `hata.profil_kapali.ozellik.<ek>`) */
type ProfilOzellikliEk = { [K in ProfilEkAnahtari]: (typeof PROFIL_EKLERI)[K] extends { ozellik: string } ? K : never }[ProfilEkAnahtari];

// ─── Ekranlar ───────────────────────────────────────────────────────────────

/**
 * Ekran sınıfı: `kapi` (o kapı kapalıysa ekran menüde yok ve adresle açılmaz), `ortak` (her profilde açık, kafe öğesi
 * içermez ya da içindeki kafe öğeleri kendi kapısıyla gizlenir), `kp15` (her profilde açık; satış ekranı, mağazanın
 * satış ekranı gelene dek (KP-15) kafe sözlüğüyle: "adisyon", "masa") ya da `ek` (yalnız o ek açıkken; kafede hiç: KP-16a
 * Yönetim › Stok).
 */
export type EkranSinifi = { kapi: ProfilKapiAnahtari } | { ortak: true } | { kp15: true } | { ek: ProfilEkAnahtari };

/**
 * Kasanın HER ekranı (src/App.tsx rotaları, yönetim bölümleri, e2e/run.mjs ROUTES'taki adresler) burada bir sınıfla
 * durur: yeni ekran bu tabloya girmeden eklenemez (tests/profil-ekranlari.test.ts). Alt adresler en uzun eşleşmeyle
 */
export const PROFIL_EKRANLARI: Readonly<Record<string, EkranSinifi>> = {
  '/': { ortak: true },
  '/giris': { ortak: true },
  '/masalar': { kapi: 'masa' },
  '/satis': { kp15: true },
  '/adisyon': { kp15: true },
  '/siparisler': { kp15: true },
  '/mutfak': { kapi: 'mutfak' },
  '/kasa': { ortak: true },
  '/cihaz': { kapi: 'yazarkasa' },
  '/musteriler': { ortak: true },
  '/rezervasyon': { kapi: 'rezervasyon' },
  '/raporlar': { ortak: true },
  '/patron': { ortak: true },
  '/yardim': { ortak: true },
  '/cagri': { kapi: 'cagri' },
  '/musteri-ekrani': { ortak: true },
  // Yalnız AsilPOS Uzaktan'da (kasada yok); her profilde açık
  '/indir': { ortak: true },
  '/merkez': { ortak: true },
  '/uzaktan-yonetim': { ortak: true },
  '/yonetim': { ortak: true },
  '/yonetim/genel': { ortak: true },
  '/yonetim/menu': { ortak: true },
  '/yonetim/secenekler': { kapi: 'secenek' },
  '/yonetim/mal-girisi': { kapi: 'malGirisi' },
  '/yonetim/stok': { ek: 'magazaStok' },
  '/iade': { ek: 'magazaIade' },
  '/etiket': { ek: 'magazaEtiket' },
  '/yonetim/masa-plani': { kapi: 'masa' },
  '/yonetim/musteri-ekrani': { ortak: true },
  '/yonetim/odeme': { ortak: true },
  '/yonetim/personel': { ortak: true },
  '/yonetim/roller': { ortak: true },
  '/yonetim/yazarkasa': { kapi: 'yazarkasa' },
  '/yonetim/entegrasyon': { ortak: true },
  '/yonetim/platformlar': { kapi: 'paketPlatform' },
  '/yonetim/baglanti-bilgileri': { ortak: true },
  '/yonetim/ag': { ortak: true },
  '/yonetim/ayarlar': { ortak: true },
  '/yonetim/denetim': { ortak: true },
  '/yonetim/hata-kaydi': { ortak: true },
};

/** Adresin sınıfı (sorgu ve kare atılır; en uzun eşleşen kayıt); tabloda yoksa null */
export function ekranSinifi(path: string): EkranSinifi | null {
  const yol = path.split(/[?#]/)[0]!.replace(/(.)\/+$/, '$1');
  let bulunan: string | null = null;
  for (const k of Object.keys(PROFIL_EKRANLARI)) {
    if ((yol === k || (k !== '/' && yol.startsWith(`${k}/`))) && (!bulunan || k.length > bulunan.length)) bulunan = k;
  }
  return bulunan ? PROFIL_EKRANLARI[bulunan]! : null;
}

/** Ekranın kapısı (yoksa null: her profilde açık) */
export function ekranKapisi(path: string): ProfilKapiAnahtari | null {
  const s = ekranSinifi(path);
  return s && 'kapi' in s ? s.kapi : null;
}

/** Ekran bu profilde açık mı: ek ekranı yalnız ek açıkken (kafede hiç), öbürleri kapısı açıkken */
export function ekranAcik(path: string, p: SubeProfili | null | undefined): boolean {
  const s = ekranSinifi(path);
  if (s && 'ek' in s) return ekAcik(s.ek, p);
  return kapiAcik(s && 'kapi' in s ? s.kapi : null, p);
}

// ─── Sunucu uçları ──────────────────────────────────────────────────────────

/**
 * Kapıya bağlı uçlar (`/api` sonrası yol; `:x` tek parça, sonda `*` alt yollar). `yontem` yoksa her yöntem. `kapi: null`
 * istisnadır: daha genel bir kaydın altında her profilde açık kalan uç (ödeme sonrası nüsha kuyruğu her ekranda sorulur,
 * yazarkasası olmayan kasada boş döner). En uzun (en özel) kayıt geçer. Gövdeye bağlı kapılar (masa siparişi, kişi sayısı,
 * yemek kartı ödemesi, ayar alanları, porsiyon) kendi uçlarında denetlenir (server/lib/profil-kapisi.ts)
 */
export const PROFIL_UCLARI: readonly { yol: string; yontem?: string; kapi: ProfilKapiAnahtari | null }[] = [
  // Masa
  { yol: '/floor', kapi: 'masa' },
  { yol: '/admin/floor', kapi: 'masa' },
  { yol: '/admin/sections*', kapi: 'masa' },
  { yol: '/admin/tables*', kapi: 'masa' },
  { yol: '/orders/:id/move', kapi: 'masa' },
  { yol: '/orders/:id/merge', kapi: 'masa' },
  { yol: '/orders/:id/transfer', kapi: 'masa' },
  { yol: '/orders/:id/split', kapi: 'masa' },
  { yol: '/orders/:id/numarator', kapi: 'masa' },
  // Bar ve mutfak
  { yol: '/kitchen*', kapi: 'mutfak' },
  { yol: '/admin/stations*', kapi: 'mutfak' },
  { yol: '/reports/prep', kapi: 'mutfak' },
  // Rezervasyon, çağrı ekranı, karaoke
  { yol: '/reservations*', kapi: 'rezervasyon' },
  { yol: '/public/board', kapi: 'cagri' },
  { yol: '/orders/:id/room/*', kapi: 'karaoke' },
  { yol: '/sync/karaoke*', kapi: 'karaoke' },
  { yol: '/admin/floor/site-karaoke-price', kapi: 'karaoke' },
  // Seçenek grupları ve happy hour
  { yol: '/admin/option-groups*', kapi: 'secenek' },
  { yol: '/admin/products/:id/groups', kapi: 'secenek' },
  { yol: '/admin/happy-hours*', kapi: 'secenek' },
  { yol: '/option-items/:id/sold-out', kapi: 'secenek' },
  // Mal girişi (panelin hammadde defteri)
  { yol: '/sync/lafmaliyet/stok/*', kapi: 'malGirisi' },
  // Paket platformları
  { yol: '/platforms*', kapi: 'paketPlatform' },
  { yol: '/reports/platforms', kapi: 'paketPlatform' },
  // laffogato sitesi
  { yol: '/sync/menu/preview', kapi: 'site' },
  { yol: '/sync/menu/apply', kapi: 'site' },
  { yol: '/sync/menu-ikiz/*', kapi: 'site' },
  { yol: '/sync/online/*', kapi: 'site' },
  { yol: '/sync/calls/*', kapi: 'site' },
  // Yazarkasa (eğitim cihazı dahil); ödeme sonrası nüsha kuyruğu her profilde
  { yol: '/okc/*', kapi: 'yazarkasa' },
  { yol: '/okc/store-copies*', kapi: null },
  // Ekranı kapatılmadan önce çıkan para uyarısı (K-301, K-302) paradır: kapatılana dek okunur ve kapatılır
  { yol: '/okc/para-uyarilari*', kapi: null },
  { yol: '/public/okc/*', kapi: 'yazarkasa' },
  // AsilPOS öncesi dönemin günleri
  { yol: '/sync/lafmaliyet/modpos/*', kapi: 'oncekiDonem' },
];

const desenler = PROFIL_UCLARI.map((u) => {
  const hepsi = u.yol.endsWith('*');
  const govde = (hepsi ? u.yol.slice(0, -1) : u.yol).replace(/\/$/, '');
  const re = new RegExp(`^${govde.split('/').map((p) => (p.startsWith(':') ? '[^/]+' : p.replace(/[.+?^${}()|[\]\\-]/g, '\\$&'))).join('/')}${hepsi ? '(?:/.*)?' : ''}$`);
  return { ...u, re, agirlik: govde.length + (hepsi ? 0 : 0.5) };
});

/** Ucun kapısı (`/api` sonrası yol); kayıt yoksa ya da istisnaysa null */
export function ucKapisi(yontem: string, yol: string): ProfilKapiAnahtari | null {
  let bulunan: (typeof desenler)[number] | null = null;
  for (const d of desenler) {
    if (d.yontem && d.yontem !== yontem) continue;
    if (d.re.test(yol) && (!bulunan || d.agirlik > bulunan.agirlik)) bulunan = d;
  }
  return bulunan?.kapi ?? null;
}

// ─── Ayarlar ────────────────────────────────────────────────────────────────

/**
 * Kapısı kapalıyken etkin değeri sabit olan ayarlar: kayıtlı değer değişmez (profil varsayılana dönerse yerinde), sunucu
 * okurken kapalı değeri verir (server/lib/settings.ts `getSettings`), Yönetim › Ayarlar'da kartı görünmez, değiştirme isteği
 * 403 `profil_kapali` alır. Servis modu mağazada self servis (masasız kip: yeni satış tezgâhta), bar ekranı kapalı (kalem
 * istasyonsuz yazılır, teslim sayılır), bahşiş ve servis ücreti yok, yazarkasa kapalı, site eşitlemesi kapalı
 */
export const PROFIL_AYARLARI: Readonly<Record<string, { kapi: ProfilKapiAnahtari; kapali: unknown }>> = {
  serviceMode: { kapi: 'masa', kapali: 'self' },
  barEnabled: { kapi: 'mutfak', kapali: false },
  kitchenWarnMinutes: { kapi: 'mutfak', kapali: undefined },
  kitchenAlarmMinutes: { kapi: 'mutfak', kapali: undefined },
  tipsEnabled: { kapi: 'bahsis', kapali: false },
  serviceRate: { kapi: 'servisUcreti', kapali: 0 },
  roomBillingStepMinutes: { kapi: 'karaoke', kapali: undefined },
  roomMinimumMinutes: { kapi: 'karaoke', kapali: undefined },
  askOptions: { kapi: 'secenek', kapali: undefined },
  okcProvider: { kapi: 'yazarkasa', kapali: 'kapali' },
  okcTokenKabloOto: { kapi: 'yazarkasa', kapali: false },
  menuAutoSync: { kapi: 'site', kapali: false },
  onlineOrdersSync: { kapi: 'site', kapali: false },
};

/**
 * Ayarların etkin değeri: kapısı kapalı ayar kapalı değerini alır (`undefined` kapalı değer kayıtlı değeri bırakır: ayar
 * yalnız gizlenir, etkisi zaten yoktur). Profil yoksa ya da varsayılansa girdinin kendisi döner (aynı nesne)
 */
export function profilAyarlari<T extends object>(s: T, p: SubeProfili | null | undefined): T {
  if (etkisiz(p)) return s;
  let out: T | null = null;
  for (const [k, v] of Object.entries(PROFIL_AYARLARI)) {
    if (v.kapali === undefined || !(k in s) || kapiAcik(v.kapi, p)) continue;
    out ??= { ...s };
    (out as Record<string, unknown>)[k] = v.kapali;
  }
  return out ?? s;
}

/** Ayarın kapısı (yoksa null) */
export const ayarKapisi = (key: string): ProfilKapiAnahtari | null => PROFIL_AYARLARI[key]?.kapi ?? null;

// ─── Yetkiler, roller, ödeme türleri ────────────────────────────────────────

/**
 * Yalnız kapalı ekranın işine yarayan yetkiler: rol ve personel ekranında görünmez; kayıtlı rol setinde ve kişinin ek ya
 * da kaldırılan yetkilerinde olduğu gibi kalır (düzenleme onları silmez: server/routes/admin.ts). Profil varsayılana dönünce
 * yeniden görünür
 */
export const PROFIL_YETKILERI: Readonly<Partial<Record<Permission, ProfilKapiAnahtari>>> = {
  'masa.islem': 'masa',
  'mutfak.ekran': 'mutfak',
  'rezervasyon.yonet': 'rezervasyon',
};

/**
 * Mağaza şubesinde (kapısı kapalıyken) yetkinin ve yetki grubunun görünen adı: kafe sözü geçmeden ("Masa açma, ürün
 * ekleme, mutfağa gönderme" → "Satış açma ve ürün ekleme"). Anahtar ve kayıtlı rol setleri değişmez, yalnız ad
 */
export const PROFIL_YETKI_ADLARI: Readonly<Partial<Record<Permission, { kapi: ProfilKapiAnahtari; ad: string }>>> = {
  'siparis.al': { kapi: 'masa', ad: 'Satış açma ve ürün ekleme' },
  'siparis.iptal': { kapi: 'mutfak', ad: 'Satıştaki kalemi iptal etme' },
  'siparis.odenmez': { kapi: 'masa', ad: 'Satışı ya da kalemi ödenmez ve zayi kapatma (personel kullanımı, patron hesabı, hasarlı ürün)' },
  'odeme.al': { kapi: 'masa', ad: 'Ödeme alma ve satış kapatma' },
  'odeme.iade': { kapi: 'masa', ad: 'Ödeme iptali, kapanmış satışı yeniden açma' },
  'urun.tukendi': { kapi: 'mutfak', ad: 'Ürünü kasadan tükendi işaretleme, satışa açma' },
  'menu.yonet': { kapi: 'secenek', ad: 'Ürün ve fiyat yönetimi' },
  'stok.yonet': { kapi: 'malGirisi', ad: 'Stok, sayım ve zayi' },
  'ayar.yonet': { kapi: 'masa', ad: 'Yazıcı ve genel ayarlar' },
};

export function profilYetkiAdi(perm: Permission, ad: string, p: SubeProfili | null | undefined): string {
  const k = PROFIL_YETKI_ADLARI[perm];
  return k && !kapiAcik(k.kapi, p) ? k.ad : ad;
}

/**
 * Yetkili onayında işlemin adı ekranın dilinde (KS07). Türkçede `permissionLabel` aynen (pencerenin eski metni). Başka
 * dilde sözlükten (`yetki.<yetki>`): mağazada kapısı kapalı yetki kafe sözü geçmeyen adla (`yetki.magaza.<yetki>`,
 * `PROFIL_YETKI_ADLARI`), siteye bağlı olmayan kasada site sözü geçmeden (`yetki.sitesiz.<yetki>`, `SITESIZ_ADLAR`)
 */
export function yetkiAdi(perm: Permission, dil: Dil, site: boolean, p: SubeProfili | null | undefined): string {
  if (dil === VARSAYILAN_DIL) return permissionLabel(perm, site);
  const k = PROFIL_YETKI_ADLARI[perm];
  const anahtar = k && !kapiAcik(k.kapi, p) ? `yetki.magaza.${perm}` : !site && Object.hasOwn(SITESIZ_ADLAR, perm) ? `yetki.sitesiz.${perm}` : `yetki.${perm}`;
  return sozlukteVar(anahtar) ? cevir(dil, anahtar) : permissionLabel(perm, site);
}

/** Yetki grubunun adı: mağazada "Bar ve mutfak" grubunda yalnız tükendi kalır */
export function profilYetkiGrubuAdi(key: string, ad: string, p: SubeProfili | null | undefined): string {
  return key === 'bar' && !kapiAcik('mutfak', p) ? 'Ürün durumu' : ad;
}

/**
 * Rol ve personel ekranında yetkinin adı ekranın dilinde (KS26): Türkçede bugünkü ad aynen (`profilYetkiAdi`, mağazada
 * kafe sözü geçmeden), başka dilde `yetkiAdi` (sözlükten; mağaza ve sitesiz adları dahil)
 */
export function ekranYetkiAdi(perm: Permission, dil: Dil, site: boolean, p: SubeProfili | null | undefined): string {
  return dil === VARSAYILAN_DIL ? profilYetkiAdi(perm, permissionLabel(perm, site), p) : yetkiAdi(perm, dil, site, p);
}

/**
 * Yetki grubunun adı ekranın dilinde (KS26): Türkçede `profilYetkiGrubuAdi` aynen; başka dilde sözlükten
 * (`yetkiGrubu.<grup>`, mağazanın tükendi grubu `yetkiGrubu.urunDurumu`). Sözlükte olmayan grup verilen adla
 */
export function yetkiGrubuAdi(key: string, ad: string, dil: Dil, p: SubeProfili | null | undefined): string {
  if (dil === VARSAYILAN_DIL) return profilYetkiGrubuAdi(key, ad, p);
  const anahtar = key === 'bar' && !kapiAcik('mutfak', p) ? 'yetkiGrubu.urunDurumu' : `yetkiGrubu.${key}`;
  return sozlukteVar(anahtar) ? cevir(dil, anahtar) : profilYetkiGrubuAdi(key, ad, p);
}

/**
 * Yalnız mağazaya özel ek açıkken görünen yetkiler (KP-17a iade, etiket basımı): kafede rol ve personel ekranında yok, düzenleme onları
 * silmez ve eklemez (`PROFIL_YETKILERI` gibi). Uçları ek kapısıyla kapalıdır; yetki tek başına kafede hiçbir şey açmaz
 */
export const PROFIL_EK_YETKILERI: Readonly<Partial<Record<Permission, ProfilEkAnahtari>>> = {
  'iade.yap': 'magazaIade',
  'iade.onay': 'magazaIade',
  'etiket.bas': 'magazaEtiket',
};

/**
 * Mağazaya özel ekin yetkisi bu profilde var mı (ek kapalıyken yok sayılır). Kişinin etkin yetkilerinden, rol ekranının ve
 * AsilPOS Uzaktan'ın rol setlerinden süzülür: kafe kasasının yanıtları ve kayıtları yeni yetkiyle değişmez
 * (tests/iade-kafe-sabit.test.ts, tests/vergi-kodu-tr-sabit.test.ts)
 */
export const ekYetkisiVar = (perm: Permission, p: SubeProfili | null | undefined): boolean => {
  const ek = PROFIL_EK_YETKILERI[perm];
  return !ek || ekAcik(ek, p);
};
export const ekYetkileriniSuz = <T extends Permission>(perms: Iterable<T>, p: SubeProfili | null | undefined): T[] => [...perms].filter((x) => ekYetkisiVar(x, p));

/**
 * Kişi çekmecesinin "x / y yetki açık" sayacı (Yönetim › Personel): ekin kapalı yetkisi (kafede `iade.yap`, `iade.onay`)
 * iki tarafta da sayılmaz, kafede sayı ana daldaki gibi kalır. Kapısı kapalı yetki (mağazada masa) bugünkü gibi sayılır
 */
export function yetkiSayaci(etkin: Iterable<Permission>, p: SubeProfili | null | undefined): { acik: number; toplam: number } {
  return { acik: ekYetkileriniSuz(etkin, p).length, toplam: ALL_PERMISSIONS.filter((x) => ekYetkisiVar(x, p)).length };
}

/** Yetki bu profilde görünür mü */
export const yetkiAcik = (perm: Permission, p: SubeProfili | null | undefined): boolean => {
  return kapiAcik(PROFIL_YETKILERI[perm], p) && ekYetkisiVar(perm, p);
};

/**
 * İşi kapalı ekranda olan roller (garson masada, bar ekranı rolü barda): yeni personele ve rol değişikliğinde seçilemez
 * (403); var olan hesap olduğu gibi kalır
 */
export const PROFIL_ROLLERI: Readonly<Partial<Record<Role, ProfilKapiAnahtari>>> = {
  garson: 'masa',
  mutfak: 'mutfak',
};

export const rolAcik = (rol: Role, p: SubeProfili | null | undefined): boolean => kapiAcik(PROFIL_ROLLERI[rol], p);

/** Yeni kişinin formda ilk rolü: garson; mağazada garson olmadığından kasiyer. Patron kendiliğinden seçili gelmez */
export const yeniKisiRolu = (p: SubeProfili | null | undefined): Role => (rolAcik('garson', p) ? 'garson' : 'kasiyer');

/**
 * Kişi formunun rolü: bu şubede seçilebilen rol ya da kişinin kayıtlı rolü, değilse yeni kişinin ilk rolü. Seçim kutusu ve
 * kaydedilen ikisi de bunu okur: kutuda görünen neyse o yazılır
 */
export const formRolu = (rol: Role, kayitli: Role | undefined, p: SubeProfili | null | undefined): Role => (rol === kayitli || rolAcik(rol, p) ? rol : yeniKisiRolu(p));

/** Rolün ekrandaki adının sözlük anahtarı: mağazada bar yok, "Kasiyer / Barista" yalnız "Kasiyer"dir */
export const rolAnahtari = (rol: Role, p: SubeProfili | null | undefined): `rol.${Role}` | 'rol.magaza.kasiyer' => (rol === 'kasiyer' && !kapiAcik('mutfak', p) ? 'rol.magaza.kasiyer' : `rol.${rol}`);

/** Kapıya bağlı ödeme türü cinsleri: yemek kartı ve yemek platformu Türkiye kafesinin */
export const PROFIL_ODEME_CINSLERI: Readonly<Record<string, ProfilKapiAnahtari>> = { yemek: 'yemekKarti', online: 'paketPlatform' };

export const odemeCinsiAcik = (kind: string, p: SubeProfili | null | undefined): boolean => kapiAcik(PROFIL_ODEME_CINSLERI[kind], p);

// ─── Rapor sekmeleri ve ayar kartları (arayüz) ──────────────────────────────

/** Raporlar'ın kapıya bağlı sekmeleri (src/pages/reports/ReportsPage.tsx) */
export const PROFIL_RAPORLARI: Readonly<Record<string, ProfilKapiAnahtari>> = {
  hazirlama: 'mutfak',
  platformlar: 'paketPlatform',
  happy: 'secenek',
};

/** Yönetim › Ayarlar'ın kapıya bağlı kartları ve satırları (src/pages/admin/SettingsAdmin.tsx) */
export const PROFIL_KARTLARI = {
  servisModu: 'masa',
  bar: 'mutfak',
  mutfakSureleri: 'mutfak',
  bahsis: 'bahsis',
  servisUcreti: 'servisUcreti',
  odaUcreti: 'karaoke',
  siteEsitleme: 'site',
  seceneklerSor: 'secenek',
  boylar: 'secenek',
} as const satisfies Record<string, ProfilKapiAnahtari>;

/**
 * Yönetim › Bağlantı bilgileri'nin kapıya bağlı kartları (shared/baglanti.ts `CONN_GROUPS` kimlikleri;
 * src/pages/admin/ConnectionsAdmin.tsx): kapısı kapalı kart ekranda yok, sunucunun görünümünde yok, anahtarı yazılmaz
 * (PUT /admin/baglanti 403 `profil_kapali`). Token yazarkasası Türkiye'nin, paket platformları ve site Türkiye kafesinin
 */
export const PROFIL_BAGLANTILARI: Readonly<Record<string, ProfilKapiAnahtari>> = {
  site: 'site',
  tokenx: 'yazarkasa',
  yemeksepeti: 'paketPlatform',
  getir: 'paketPlatform',
  trendyol: 'paketPlatform',
};

export const baglantiAcik = (grup: string, p: SubeProfili | null | undefined): boolean => kapiAcik(PROFIL_BAGLANTILARI[grup], p);

export type ProfilKarti = keyof typeof PROFIL_KARTLARI;
export const kartAcik = (kart: ProfilKarti, p: SubeProfili | null | undefined): boolean => kapiAcik(PROFIL_KARTLARI[kart], p);

// ─── AsilPOS Uzaktan komutları ──────────────────────────────────────────────

/**
 * Kapıya bağlı Uzaktan komutları: kasa kapalı kapının komutunu uygulamaz, reddeder ve denetim kaydına yazar
 * (server/sync/kontrol.ts). Komutun çağırdığı uç da aynı kapıdan geçer (iki kat)
 */
export const PROFIL_KOMUTLARI: Readonly<Partial<Record<KomutTuru, ProfilKapiAnahtari>>> = {
  'ayar.servis': 'masa',
  'secenek.satis': 'secenek',
  'secenek.grubu': 'secenek',
  'secenek.duzenle': 'secenek',
  'menu.ikiz': 'site',
  'platform.ikiz': 'paketPlatform',
};

export const komutKapisi = (tur: KomutTuru): ProfilKapiAnahtari | null => PROFIL_KOMUTLARI[tur] ?? null;
