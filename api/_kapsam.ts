/**
 * AsilPOS Uzaktan'da üye başına şube (M-K7; docs/07-UZAKTAN-ERISIM.md §4 "Üye başına şube"). Üye ve davet kaydının
 * isteğe bağlı `subeler` alanı üyenin göreceği dükkânlardır; bu dosya alanı okur ve her eylemin sınıfını söyler.
 *
 * Kapı api/uzaktan.ts'te bir kez, işlem kendi dosyasına gitmeden önce kurulur (`kapsamKapisi`): sınırlı üyeye sınıfı olmayan
 * ya da bütün işletmeyi yöneten eylem kapalıdır, seçtiği dükkân kümesinde değilse yok gibi yanıtlanır. Dükkânların sürüm
 * kaydı da aynı istekte kümeye süzülür (`kapsamliSurumler`): liste, "Tümü", para birimi ve seçimsiz görünüm yalnız ondan
 * kurulur. Gövdede gelen hedefi api/_kontrol.ts `hedefKasa` aynı kuralla denetler. Kapsam role ek bir süzgeçtir: rol
 * genişletmez, sahip hiç sınırlanmaz.
 */
import { TUMU } from '../shared/uzaktan-sube.js';

/** Üyenin dükkânları; null: sınırsız (bütün dükkânlar). Boş dizi "hepsi" değildir: hiçbir dükkân */
export type Kapsam = readonly string[] | null;

const DUKKAN_RE = /^[a-z0-9-]{1,40}$/;
/** Bir üyenin kaydında en çok bu kadar dükkân durur (asistan belirtecinin kapsam sınırıyla aynı) */
export const KAPSAM_EN_COK = 20;

/** Dükkân kimliği mi ("Tümü" görünümün seçimidir, dükkân değil) */
const dukkanMi = (v: unknown): v is string => typeof v === 'string' && DUKKAN_RE.test(v) && v !== TUMU;

/** Sahibin gönderdiği liste: hepsi dükkân kimliğiyse yinelenensiz dizi, değilse null (400) */
export function subeListesi(v: unknown): string[] | null {
  if (!Array.isArray(v) || v.length > KAPSAM_EN_COK || !v.every(dukkanMi)) return null;
  return [...new Set(v)];
}

/** Üye ya da davet kaydının kapsamı: alan yoksa sınırsız; alan bozuksa kapalı (hiçbir dükkân), açık değil */
export function kapsamOku(kayit: { subeler?: unknown }): Kapsam {
  return kayit.subeler === undefined ? null : (subeListesi(kayit.subeler) ?? []);
}

/** Dükkân kapsamda mı */
export const kapsamda = (kapsam: Kapsam | undefined, dukkan: string): boolean => !kapsam || kapsam.includes(dukkan);

/** Kümedeki alanlar (dükkân → değer); sınırsızda nesnenin kendisi */
export const kumeyeSuz = <T>(kapsam: Kapsam | undefined, m: Record<string, T>): Record<string, T> => (kapsam ? Object.fromEntries(Object.entries(m).filter(([id]) => kapsam.includes(id))) : m);

/** Kümede olmayan ve hiç olmayan dükkânın ortak yanıtı: hangisi olduğu söylenmez */
export const SUBE_YOK = { error: 'Bu şube bulunamadı', code: 'sube_yok' } as const;
/** Üyenin görecek dükkânı yok */
export const UYE_SUBESIZ = { error: 'Hesabınıza henüz şube açılmadı; panelin sahibi Erişim’den şubenizi seçince burada görünür', code: 'uye_subesiz' } as const;

// ─── Eylemlerin sınıfı ───────────────────────────────────────────────────────

/**
 * - `acik`: oturum gerektirmez, dükkân verisi taşımaz (giriş, sağlık, kurulum durumu).
 * - `makine`: kasanın, panelin, platformun ya da asistan sağlayıcısının imzalı isteği; üyenin oturumuyla çalışmaz.
 * - `kisisel`: üyenin kendi hesabı ve cihazı (oturum bilgisi, ekran dili, iki adımlı giriş, cihazının bildirimini bırakmak).
 * - `sube`: tek dükkânın verisi ya da işlemi; dükkân kümede olmalı.
 * - `kume`: dükkânların listesi ya da toplamı; yalnız kümeden kurulur (seçili dükkâna bakılmaz).
 * - `isletme`: bütün işletmeyi yönetir; sınırlı üyeye kapalı.
 */
export type EylemSinifi = 'acik' | 'makine' | 'kisisel' | 'sube' | 'kume' | 'isletme';

type Yontem = 'GET' | 'POST';
/** `yol`un sonundaki yıldız tek parça ya da daha fazlasını tutar (`orders/*`) */
export interface Eylem {
  yontem: Yontem;
  yol: string;
  sinif: EylemSinifi;
}
const sinifla = (sinif: EylemSinifi, yontem: Yontem, ...yollar: string[]): Eylem[] => yollar.map((yol) => ({ yontem, yol, sinif }));

/**
 * AsilPOS Uzaktan'ın bütün eylemleri. Yeni uç buraya sınıfıyla eklenir: eklenmezse sınırlı üyeye kapalıdır ve kaynak
 * taraması (tests/uzaktan-uye-subeleri.test.ts) düşer
 */
export const EYLEMLER: readonly Eylem[] = [
  ...sinifla('acik', 'GET', 'health', 'uzaktan/kurulum', 'uzaktan/bildirim/anahtar'),
  ...sinifla('acik', 'POST', 'uzaktan/giris', 'uzaktan/uye'),
  ...sinifla('makine', 'GET', 'uzaktan/anahtarlar', 'yemeksepeti/*', 'getir/*'),
  ...sinifla('makine', 'POST', 'uzaktan/push', 'uzaktan/rapor', 'uzaktan/bildirim', 'uzaktan/menu-isareti', 'uzaktan/panel/kasa', 'uzaktan/yedek/yukle', 'uzaktan/yedek/liste', 'uzaktan/yedek/indir'),
  ...sinifla('makine', 'POST', 'yemeksepeti/*', 'getir/*', 'merkez/kayit', 'merkez/nabiz', 'merkez/komut-var', 'asistan-ses/kasa-oturum', 'asistan-ses/webhook', 'asistan-ses/arac/*'),
  ...sinifla('kisisel', 'GET', 'auth/me', 'uzaktan/iki-adim'),
  ...sinifla('kisisel', 'POST', 'uzaktan/iki-adim/baslat', 'uzaktan/iki-adim/onayla', 'uzaktan/iki-adim/kapat', 'uzaktan/bildirim/birak', 'uzaktan/dil'),
  ...sinifla('sube', 'GET', 'uzaktan/durum', 'bootstrap', 'floor', 'kitchen', 'kitchen/board', 'orders/*', 'reports/patron'),
  ...sinifla('sube', 'GET', 'reports/summary', 'reports/hourly', 'reports/products', 'reports/staff', 'reports/prep', 'reports/items', 'reports/checks', 'reports/refunds', 'reports/platforms', 'reports/export.csv'),
  ...sinifla('sube', 'GET', 'kontrol/durum', 'kontrol/menu'),
  ...sinifla('sube', 'POST', 'kontrol/komut', 'kontrol/iptal', 'kontrol/menu'),
  ...sinifla('kume', 'GET', 'uzaktan/dukkanlar', 'uzaktan/tumu', 'kontrol/ayar-farki'),
  ...sinifla('kume', 'POST', 'asistan-ses/oturum'),
  ...sinifla('isletme', 'GET', 'kontrol/uyeler', 'kontrol/uye-gecmis', 'kontrol/paket-anahtarlari', 'merkez/kurulumlar', 'asistan-ses/ayar', 'asistan-ses/gecmis', 'asistan-ses/kasa-kurulum', 'uzaktan/bildirim/son'),
  ...sinifla('isletme', 'POST', 'kontrol/uye', 'kontrol/uye-rol', 'kontrol/uye-sube', 'kontrol/uye-sil', 'kontrol/uye-iki-adim', 'kontrol/paket-anahtarlari', 'asistan-ses/ayar', 'asistan-ses/kasa-kurulum', 'asistan-ses/kasa-kurulum/onizle'),
  ...sinifla('isletme', 'POST', 'merkez/kurulum', 'merkez/gonder', 'merkez/simdi-guncelle', 'merkez/sil', 'merkez/gecmis', 'merkez/sabit-kaldir', 'merkez/bag'),
  ...sinifla('isletme', 'POST', 'uzaktan/bildirim/abone', 'uzaktan/bildirim/dene'),
];

const TAM = new Map(EYLEMLER.filter((e) => !e.yol.endsWith('*')).map((e) => [`${e.yontem} ${e.yol}`, e.sinif]));
const ONEKLI = EYLEMLER.filter((e) => e.yol.endsWith('*')).map((e) => ({ ...e, onek: e.yol.slice(0, -1) }));

/** Eylemin sınıfı; listede yoksa null (sınırlı üyeye kapalı) */
export function eylemSinifi(yontem: string, yol: string): EylemSinifi | null {
  return TAM.get(`${yontem} ${yol}`) ?? ONEKLI.find((e) => e.yontem === yontem && yol.startsWith(e.onek) && yol.length > e.onek.length)?.sinif ?? null;
}

/**
 * Sınırlı üyenin kapısı: geçerse null, geçmezse yanıtın durumu ve gövdesi. `secilen` istekte seçilen dükkân (başlık);
 * seçim yoksa ya da "Tümü"yse dükkânı işlem kümeden seçer
 */
export function kapsamKapisi(kapsam: Kapsam | undefined, yontem: string, yol: string, secilen: string | null): { status: number; error: string; code: string } | null {
  if (!kapsam) return null;
  const sinif = eylemSinifi(yontem, yol);
  if (!sinif) return { status: 404, error: 'Uzaktan görünümde yok', code: 'not_found' };
  if (sinif === 'isletme') return { status: 403, error: 'Bu bölümü yalnız panelin sahibi yönetir', code: 'not_allowed' };
  if (sinif === 'sube' && secilen && secilen !== TUMU && !kapsamda(kapsam, secilen)) return { status: 404, ...SUBE_YOK };
  return null;
}
