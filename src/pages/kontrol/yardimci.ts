import {
  durumGecerli,
  type GecmisDurumu,
  type GecmisTuru,
  DENEME_OZETI,
  DENEME_SAYI_OMRU_MS,
  GUN_SONU_OMRU_MS,
  KOMUT_OMRU_MS,
  KONTROL_SURUM,
  komutOzeti,
  type KomutTuru,
  type KontrolDurumu,
  type KontrolGecmisi,
  type KontrolPaneli,
  type KontrolRol,
  type MenuIkiz,
  ozetAdi,
  type PlatformIkiz,
  secenekOzetAdi,
  URUN_FIYAT_EN_COK,
  type UrunDuzenle,
  type UyeRolu,
  uyeYapabilir,
} from '@shared/kontrol';
import { elleSecimi, IKIZ_ISTASYON_NOTU, IKIZ_PLATFORM_NOTU, type IkizDisaridaGrubu, type IkizPlani, type IkizSatiri, type IkizSecimi, otoSecimi } from '@shared/menu-ikiz';
import { type ParaBicimi, paraAyari, paraAyraclari, parseTL, VARSAYILAN_PARA } from '@shared/money';
import { FIYAT_EN_AZ, GECIS_IZLEME_MS, type GecisDurumu, gecisDurumu } from '@shared/panel-fiyat';
import { basePosName, posNamesOf } from '@shared/pos-name';
import { ALL_PERMISSIONS, type Permission, PERMISSION_GROUPS, ROLE_DEFAULTS, type Role, ROLES } from '@shared/permissions';
import type { Ulke } from '@shared/profil';
import { PROFIL_EK_YETKILERI } from '@shared/profil-ekranlari';
import { SERVICE_MODES, type ServiceMode } from '@shared/service-mode';
import { cevir, type Degerler, type Dil, type DilAnahtari, etkinDil, magazaAnahtari, sozlukteVar } from '@shared/dil';
import { PANEL_ADI } from '@shared/platform-panel';
import { MENU_GECIS_ADLARI } from '@shared/terimler';
import type { BootstrapDTO } from '@shared/types';
import { satistaGorunur, siteMenuIdOf } from '@shared/urun-kaynagi';
import { ApiError } from '../../lib/api';
import { tarihSaat } from '../../lib/rapor-bicim';
import { REMOTE_STALE_MS } from '../../lib/remote';
import { etkinMagaza, islemMetni } from '../../lib/sunucu-metni';

/**
 * Uzaktan yönetim ekranının saf yardımcıları (tests/kontrol-arayuz.test.ts): sekmeler, PIN denetimi, rol kapısı
 * (düğme gizlenmez, kapanır ve nedeni yazılır; asıl denetim bulutta ve kasada), bekleyen işlemin satırı ve menünün
 * görünen satış durumu
 */

/**
 * Çeviri (S-08, 2. dilim): mağaza şubesinin ekranları (Menü, Kasa, sayfanın çerçevesi) bileşenin `useT()`'sini verir;
 * verilmezse Türkçe (hesap ekranları: Ekip, Roller, Erişim, Geçmiş, Hesabım bilerek Türkçe). Türkçesi eski metnin aynısı
 */
export type Ceviri = (anahtar: DilAnahtari, degerler?: Degerler) => string;
export const TR: Ceviri = (anahtar, degerler) => cevir('tr', anahtar, { gecmis: cevir('tr', 'hesap.sekme.gecmis'), ...degerler });
/**
 * Mağaza ekranının metinleri Geçmiş sekmesini anar (`{gecmis}`): sekmenin adı hesabın dilinde (`hesapT`), cümle ekranın
 * dilinde. Kişi cümlede şeritte gördüğü adı okur (bileşende `useYonetimT`, ortak.tsx)
 */
export const gecmisAdiyla =
  (t: Ceviri, hesapT: Ceviri): Ceviri =>
  (anahtar, degerler) =>
    t(anahtar, { gecmis: hesapT('hesap.sekme.gecmis'), ...degerler });

// ─── Sekmeler ────────────────────────────────────────────────────────────────

export const SEKMELER = ['ekip', 'roller', 'menu', 'kasa', 'erisim', 'gecmis', 'hesap'] as const;
export type Sekme = (typeof SEKMELER)[number];
/**
 * Sekmenin adı: mağaza şubesinin sekmeleri (Menü, Kasa) ekranın dilinde (`t`), hesabın sekmeleri (Ekip, Roller, Erişim,
 * Geçmiş, Hesabım) hesabın dilinde (`hesapT`; dil seçmemiş üyede Türkçe)
 */
export const sekmeEtiketi = (s: Sekme, t: Ceviri = TR, hesapT: Ceviri = TR) => (s === 'menu' ? t('kontrol.sekme.menu') : s === 'kasa' ? t('kontrol.sekme.kasa') : s === 'hesap' ? hesapT('hesap.sekme') : hesapT(`hesap.sekme.${s}`));

/**
 * Rolün gördüğü sekmeler: Erişim (internetteki panele kim girer) yalnız sahipte; Hesabım (kişinin kendi iki adımlı girişi)
 * yalnız üye girişinde (`uye`: oturumun e-postası var ya da örnek görünüm), parolalı girişte hesap yok
 */
export function sekmeler(rol: UyeRolu | undefined, uye = true): Sekme[] {
  return SEKMELER.filter((s) => (s !== 'erisim' || rol === 'sahip') && (s !== 'hesap' || uye));
}

/** Adresteki sekme (`?sekme=`); bilinmeyen ya da rolün görmediği sekme Ekip'tir */
export function sekmeSec(deger: string | null, rol: UyeRolu | undefined, uye = true): Sekme {
  return (sekmeler(rol, uye) as string[]).includes(deger ?? '') ? (deger as Sekme) : 'ekip';
}

// ─── İki adımlı giriş (Hesabım) ──────────────────────────────────────────────

/** Elle girilecek anahtar dörtlü öbeklerle (`ABCD EFGH …`): telefona yazarken satır kaybolmasın; uygulamalar boşluğu atar */
export const ikiAdimAnahtari = (anahtar: string) => (anahtar.replace(/\s+/g, '').match(/.{1,4}/g) ?? []).join(' ');

/** Doğrulama kodu alanı: yalnız rakam, en çok 6 (yapıştırılan "123 456" de tutar) */
export const kodGirdisi = (v: string) => v.replace(/\D+/g, '').slice(0, 6);

// ─── PIN ─────────────────────────────────────────────────────────────────────

export const PIN_RE = /^\d{4,6}$/;
/** Alan yalnız rakam alır, en çok 6 */
export const pinGirdisi = (v: string) => v.replace(/\D/g, '').slice(0, 6);

/** PIN ve tekrarının iletileri (alanın altında); ikisi de null ise gönderilir */
export function pinHatasi(pin: string, tekrar: string, t: Ceviri = TR): { pin: string | null; tekrar: string | null } {
  if (!pin) return { pin: t('hesap.pin.gerekli'), tekrar: null };
  if (!PIN_RE.test(pin)) return { pin: t('hesap.pin.hane'), tekrar: null };
  if (!tekrar) return { pin: null, tekrar: t('hesap.pin.birDaha') };
  if (tekrar !== pin) return { pin: null, tekrar: t('hesap.pin.farkli') };
  return { pin: null, tekrar: null };
}

/** Personelin adı (kasanın kuralı: 1-40 karakter, boşluklar teke iner) */
export const temizAd = (v: string) => v.trim().replace(/\s+/g, ' ');
export function adHatasi(v: string, t: Ceviri = TR): string | null {
  const ad = temizAd(v);
  if (!ad) return t('personel.adGerekli');
  return ad.length > 40 ? t('hesap.ad.uzun') : null;
}

// ─── Rol kapısı ──────────────────────────────────────────────────────────────

/** `kasa`: Merkez'in bildiği kasa; null ise kasa hiç bağlanmadı (verilmezse bilinmiyor sayılır) */
type Panel = Pick<KontrolPaneli, 'ben' | 'durum' | 'demo'> & { kasa?: KontrolPaneli['kasa'] };

/** Kasanın özeti okunur ve bu ekranın bildiği sürümde mi; değilse null (Kasa güncel değil) */
export function gecerliDurum(d: unknown): KontrolDurumu | null {
  return durumGecerli(d) ? d : null;
}

/** Sayfanın bütün işlemlerini kapatan neden (sayfanın üstünde bir kez yazılır); yoksa null */
export function genelNeden(p: Panel, t: Ceviri = TR): string | null {
  if (p.demo) return t('kontrol.neden.ornek');
  if (p.ben.rol === 'izleyici') return t('kontrol.neden.izleyici');
  const d = gecerliDurum(p.durum);
  // Kasa hiç bağlanmadıysa güncelleme sorunu değil: önce program kurulur
  if (!d) return p.kasa === null ? t('kontrol.neden.bagliDegil') : t('kontrol.neden.guncelDegil');
  if (d.v > KONTROL_SURUM) return t('kontrol.neden.yeniSurum');
  if (!d.acik) return t('kontrol.neden.kapali');
  return null;
}

/**
 * Bu işlem verilebilir mi; verilemezse nedeni. `hedefRoller`: işlemin dokunduğu kişinin kasadaki ve yeni rolü
 * (patron hesabına ve rol yetkilerine yalnız sahip dokunur: `uyeYapabilir`)
 */
export function islemNedeni(p: Panel, tur: KomutTuru, hedefRoller: (Role | undefined)[] = [], t: Ceviri = TR): string | null {
  const genel = genelNeden(p, t);
  if (genel) return genel;
  const d = p.durum as KontrolDurumu;
  // Güncellemeyi Merkez'den yalnız sahip gönderir (yönetici ve izleyici Merkez'i açamaz)
  if (!d.turler.includes(tur)) return p.ben.rol === 'sahip' ? t('kontrol.neden.bilmiyorSahip') : t('kontrol.neden.bilmiyor');
  // Anahtar yok ya da bulut doğrulayamadı (kasanın imzası tutmadı): PIN şifrelenmez
  if ((tur === 'personel.ekle' || tur === 'personel.pin') && !d.anahtar) return t('kontrol.neden.pinAnahtari');
  // Gün sonunun nedeni bulut ve kasanınkiyle aynı (yöneticiye "patron hesabı" deniyordu; inceleme, 23 Kas 2026)
  if (!uyeYapabilir(p.ben.rol, tur, hedefRoller)) return tur === 'rol.yetki' ? t('kontrol.neden.rolYetki') : tur === 'gun.sonu' ? t('kontrol.neden.gunSonuSahip') : tur === 'urun.duzenle' || tur === 'urun.kaldir' ? t('kontrol.neden.kasaUrunuSahip') : tur === 'platform.ikiz' ? t('ikiz.neden.platformSahip') : tur === 'surum.donus' ? t('kontrol.neden.donusSahip') : tur === 'surum.sabit' ? t('kontrol.neden.sabitSahip') : tur === 'deneme.bitir' ? t('kontrol.neden.denemeSahip') : t('kontrol.neden.patronHesabi');
  return null;
}

/**
 * Bekleyen işlemi iptal edebilir mi (kasanın durumundan bağımsız). Başkasının gönderdiğini yalnız sahip iptal eder
 * (bulutun kuralı); kasaya gitmiş işlemi bulut reddeder, ileti oradan gelir (denemeyi bitirme satırında önceden bilinir: `teslim`)
 */
export function iptalNedeni(p: Pick<KontrolPaneli, 'ben' | 'demo'>, k?: Pick<KontrolGecmisi, 'kim' | 'teslim'>, t: Ceviri = TR): string | null {
  if (p.demo) return t('kontrol.neden.ornek');
  if (p.ben.rol === 'izleyici') return t('kontrol.neden.izleyici');
  if (k && p.ben.rol !== 'sahip' && k.kim !== (p.ben.eposta ?? 'parola')) return t('kontrol.neden.baskasininIptal');
  if (k?.teslim) return t('kontrol.neden.kasaAldi');
  return null;
}

/** İptal edilemeyen işlem ve nedeni: kasa almış (409 `delivered`) ya da artık kuyrukta değil (404: uygulanmış, iptal edilmiş) */
export type GecmeyenIslem = KontrolGecmisi & { gecmeme: 'alindi' | 'yok' };
/** İptal ucunun hatası bu ikisinden biriyse nedeni; değilse null (hata çağırana gider) */
export const gecmeyenNedeni = (e: unknown): GecmeyenIslem['gecmeme'] | null => (!(e instanceof ApiError) ? null : e.code === 'delivered' ? 'alindi' : e.code === 'not_found' ? 'yok' : null);
/** Denemeyi bitirme isteği geri alınamayınca söylenen: kuyrukta olmayan istek için "kasa almıştı" denmez (öbür cihazda iptal edilmiş olabilir) */
export const denemeGeriAlinamadi = (neden: GecmeyenIslem['gecmeme']): DilAnahtari => (neden === 'yok' ? 'hata.not_found.islem' : 'denemeUzak.geriAlinamadi');

// ─── Bekleyen işlemin satırı ─────────────────────────────────────────────────

/** Satırın anahtarı: `urun:<id>`, `secenek:<id>`, `personel:<id>`, `rol:<rol>`, `servis` */
export interface Hedef {
  anahtar: string;
  /** Ürün ve seçenekte istenen durum */
  satista?: boolean;
  /** Servis modunda istenen mod */
  mod?: ServiceMode;
}

export interface HedefAdlari {
  personel: { id: string; ad: string }[];
  urun: { id: string; ad: string }[];
  secenek: { id: string; ad: string }[];
}

/** Ürün ya da seçeneğin özetteki adı (boşluklar teke iner, en çok 60 karakter): bulut ve kasa da aynı kuralla */
export { ozetAdi, secenekOzetAdi };

/**
 * İşlemin dokunduğu satırlar. Geçmiş satırı komutun verisini taşımaz; özet bulutta `komutOzeti` ile kurulur, burada aynı
 * kuralla eşlenir (ürün ve seçenekte istekteki ad, personelde kasanın bildirdiği ad). Ad iki satırda aynıysa ikisi de
 * döner (temkinli); eşleşmeyen işlem yalnız Geçmiş'te görünür
 */
export function hedefBulucu(adlar: HedefAdlari): (k: Pick<KontrolGecmisi, 'tur' | 'ozet'>) => Hedef[] {
  const satis = new Map<string, Hedef[]>();
  const ekle = (ozet: string, h: Hedef) => satis.set(ozet, [...(satis.get(ozet) ?? []), h]);
  for (const u of adlar.urun) for (const satista of [true, false]) ekle(komutOzeti('urun.satis', { id: u.id, satista }, { urun: { [u.id]: ozetAdi(u.ad) } }), { anahtar: `urun:${u.id}`, satista });
  for (const s of adlar.secenek) for (const satista of [true, false]) ekle(komutOzeti('secenek.satis', { id: s.id, satista }, { secenek: { [s.id]: ozetAdi(s.ad) } }), { anahtar: `secenek:${s.id}`, satista });
  // Değişen alanlar özetin parantezinde: "Personel düzenle: Ayşe (rol Garson)" → "Personel düzenle: Ayşe (" ile başlar
  const duzenleBasi = (p: { id: string; ad: string }) => komutOzeti('personel.duzenle', { id: p.id }, { personel: { [p.id]: p.ad } }).slice(0, -1);
  const rolBasi = (r: Role) => {
    const s = komutOzeti('rol.yetki', { rol: r, izinler: [] });
    return s.slice(0, s.lastIndexOf('(') + 1);
  };
  return (k) => {
    switch (k.tur) {
      case 'urun.satis':
      case 'secenek.satis':
        return (satis.get(k.ozet) ?? []).filter((h) => h.anahtar.startsWith(k.tur === 'urun.satis' ? 'urun:' : 'secenek:'));
      case 'personel.pin':
        return adlar.personel.filter((p) => komutOzeti('personel.pin', { id: p.id, pin: '' }, { personel: { [p.id]: p.ad } }) === k.ozet).map((p) => ({ anahtar: `personel:${p.id}` }));
      case 'personel.duzenle':
        return adlar.personel.filter((p) => k.ozet.startsWith(duzenleBasi(p))).map((p) => ({ anahtar: `personel:${p.id}` }));
      case 'rol.yetki':
        return ROLES.filter((r) => r !== 'patron' && k.ozet.startsWith(rolBasi(r))).map((r) => ({ anahtar: `rol:${r}` }));
      case 'ayar.servis':
        return SERVICE_MODES.filter((m) => komutOzeti('ayar.servis', { mod: m }) === k.ozet).map((m) => ({ anahtar: 'servis', mod: m }));
      default:
        // Yeni personel henüz satır değil: Ekip'te bekleyen ekleme olarak ayrıca listelenir
        return [];
    }
  };
}

export interface BekleyenIs {
  komut: KontrolGecmisi;
  hedef: Hedef;
}

/** Bekleyen işlemler satıra göre, kuyruk sırasıyla (sonuncusu geçerli olur) */
export function bekleyenHaritasi(bekleyen: KontrolGecmisi[], bul: (k: KontrolGecmisi) => Hedef[]): Map<string, BekleyenIs[]> {
  const out = new Map<string, BekleyenIs[]>();
  for (const komut of [...bekleyen].sort((a, b) => a.at - b.at))
    for (const hedef of bul(komut)) out.set(hedef.anahtar, [...(out.get(hedef.anahtar) ?? []), { komut, hedef }]);
  return out;
}

/**
 * Kasada uygulanmış ama menünün açılış verisine henüz yansımamış Tükendi / Satışa aç: kasa sonucu nabızla hemen bildirir,
 * menü özeti ayrıca (en geç birkaç dakikada) gelir. `sonra`: açılış verisinin anı (`serverTime`); ondan sonra uygulanan
 * işlem satırın görünen durumu olur, yeni özet gelince kendiliğinden düşer
 */
export function uygulananHaritasi(gecmis: KontrolGecmisi[], sonra: number, bul: (k: KontrolGecmisi) => Hedef[]): Map<string, Hedef> {
  const out = new Map<string, Hedef>();
  const yeni = gecmis.filter((k) => (k.tur === 'urun.satis' || k.tur === 'secenek.satis') && k.durum === 'uygulandi' && k.bitti != null && k.bitti > sonra);
  for (const k of yeni.sort((a, b) => (a.bitti ?? 0) - (b.bitti ?? 0))) for (const h of bul(k)) out.set(h.anahtar, h);
  return out;
}

/** Satırın görünen satış durumu: bekleyen istek ve henüz yansımamış uygulanan işlem açılış verisinin önüne geçer */
export function satisGorunumu(anahtar: string, asil: boolean, bekleyen: Map<string, BekleyenIs[]>, uygulanan: Map<string, Hedef>): { satista: boolean; bekliyor: boolean } {
  const son = bekleyen.get(anahtar)?.at(-1);
  if (son?.hedef.satista != null) return { satista: son.hedef.satista, bekliyor: true };
  return { satista: satisTabani(anahtar, asil, uygulanan), bekliyor: false };
}

/** Satırın bekleyen istekler olmasaydı durumu: kasada uygulanmış ama açılış verisine yansımamış işlem, yoksa açılış verisi */
export const satisTabani = (anahtar: string, asil: boolean, uygulanan: Map<string, Hedef>) => uygulanan.get(anahtar)?.satista ?? asil;

// ─── Son niyet: bekleyen işlem aynı düğmeyle geri alınır ─────────────────────

/** Satırın değeri: ürün ve seçenekte satışta mı, servis modunda mod */
type NiyetDegeri = boolean | ServiceMode;
const isDegeri = (i: BekleyenIs): NiyetDegeri | undefined => i.hedef.satista ?? i.hedef.mod;

export interface SonNiyet {
  /** Kuyruktan çekilecek bekleyen istekler (kasaya henüz gitmediyse bulut iptal eder; denetim ve geçmiş "İptal") */
  iptal: KontrolGecmisi[];
  /** İptallerden sonra istenen değere varmak için yeni istek gerekir mi */
  komut: boolean;
}

/**
 * Kuyrukta kalan istekler (iptal edilemeyen ya da kasanın almış olduğu) uygulandıktan sonra satırın değeri istenenden
 * farklıysa yeni istek gerekir: son niyet kazanır (kasa istekleri sırayla uygular)
 */
export function sonNiyetKomutu(istenen: NiyetDegeri, taban: NiyetDegeri, kalan: BekleyenIs[]): boolean {
  const son = kalan.length ? isDegeri(kalan[kalan.length - 1]!) : undefined;
  return (son ?? taban) !== istenen;
}

/**
 * Bekleyen işlem varken düğmeye yeniden basmak (sahibin bildirdiği hata, 1 Ara 2026: Matcha Latte'yi Tükendi yaptı,
 * kasa kapalıydı, Satışta düğmesi "Bekliyor"da kilitli kaldı; geri almanın tek yolu Geçmiş'teki İptal'di). Kural:
 * - görünen değer zaten istenen: hiçbir şey (aynı yönde tekrar)
 * - bekleyen yok: yeni istek
 * - bekleyen var: iptal edilebilen bütün bekleyenler kuyruktan çekilir (birbirini götüren istekler birikmez); geride
 *   kalan (başkasının, yalnız sahip iptal eder) uygulandıktan sonra değer istenen değilse yeni istek de gider
 * İptal 409 alırsa (kasa almış ya da teslim payında) ya da kuyrukta bulunamazsa `sonNiyetKomutu` geçmeyenlerle yeniden
 * sorulur: ters istek kuyruğa girer. `taban`: bekleyenler olmasaydı değer (`satisTabani`, servis modunda kasadaki mod)
 */
export function sonNiyet(istenen: NiyetDegeri, taban: NiyetDegeri, isler: BekleyenIs[] = [], iptalEdilir: (k: KontrolGecmisi) => boolean = () => true): SonNiyet {
  const gorunen = (isler.length ? isDegeri(isler[isler.length - 1]!) : undefined) ?? taban;
  if (gorunen === istenen) return { iptal: [], komut: false };
  const iptal = isler.filter((i) => iptalEdilir(i.komut));
  const kalan = isler.filter((i) => !iptalEdilir(i.komut));
  return { iptal: iptal.map((i) => i.komut), komut: sonNiyetKomutu(istenen, taban, kalan) };
}

/**
 * Satırın düğmesi kapalı mı; kapalıysa nedeni (yanında yazılır). İşlem kapalıyken de (kasa güncel değil, uzaktan yönetim
 * kapalı) yalnız iptal gereken geri alma açık kalır: iptal kasanın durumuna bakmaz
 */
export function niyetKilidi(neden: string | null, karar: SonNiyet): string | null {
  if (!neden) return null;
  return karar.iptal.length && !karar.komut ? null : neden;
}

/**
 * Birden çok satıra eşlenen bekleyen işlemlerin kimlikleri. Geçmiş satırı ürün kimliği taşımaz, istek özetteki adla
 * eşlenir (`hedefBulucu`, `kasaUrunuIsleri`, `gizliUrunIsleri`): aynı özet adlı iki satır (iki kategoride "Limonata",
 * iki "Boy" grubunda "Büyük", ilk 60 karakteri aynı iki ad, aynı adlı gizli ve görünür ürün) aynı isteği paylaşır.
 * Paylaşılan istek satırın düğmesiyle iptal edilmez (öteki satırın isteği olabilir): kuyrukta kalır, gerekiyorsa yalnız bu
 * satırın kimliğiyle ters istek gider; iptali Geçmiş'te. `eslesmeler`: [satırın anahtarı (`urun:<id>`), işleri]
 */
export function paylasilanIsler(eslesmeler: Iterable<readonly [string, readonly Pick<KontrolGecmisi, 'id'>[]]>): Set<string> {
  const satirlar = new Map<string, Set<string>>();
  for (const [anahtar, isler] of eslesmeler) for (const { id } of isler) satirlar.set(id, (satirlar.get(id) ?? new Set<string>()).add(anahtar));
  return new Set([...satirlar].filter(([, s]) => s.size > 1).map(([id]) => id));
}

/**
 * Menü sekmesinin paylaşılan istekleri: Satışta ve tükendi'nin satırları (`bekleyenHaritasi`), yalnız kasada satılanlar
 * (`kasaUrunuIsleri`) ve kasada gizli ürünler (`gizliUrunIsleri`) birlikte; aynı adlı gizli ürünün "Geri koy"u görünür
 * ürünün "Satışa aç"ıyla aynı özeti taşır
 */
export function menuPaylasilan(bekleyen: Map<string, BekleyenIs[]>, kuyruk: KontrolGecmisi[], boot: Pick<BootstrapDTO, 'products' | 'categories'>): Set<string> {
  const urun = <K>(m: Map<string, K[]>) => [...m].map(([id, ks]) => [`urun:${id}`, ks] as const);
  const gizli = boot.products.filter((p) => p.hidden).map((p) => ({ id: p.id, ad: p.name }));
  return paylasilanIsler([...[...bekleyen].map(([a, isler]) => [a, isler.map((i) => i.komut)] as const), ...urun(kasaUrunuIsleri(kuyruk, kasaUrunleri(boot))), ...urun(gizliUrunIsleri(kuyruk, gizli))]);
}

/** Paylaşılan isteğin (`paylasilanIsler`) satırdaki notu: dokunmak öteki satırın isteğini çekmez. `{gecmis}`: Geçmiş sekmesinin adı */
export const PAYLASILAN_NOTU = 'Aynı adlı başka satır var: bekleyen istek buradan iptal edilmez ({gecmis}’ten edilir); dokunursanız bu satır için yeni istek gider';
/** `PAYLASILAN_NOTU` ekranın dilinde */
export const paylasilanNotu = (t: Ceviri = TR) => t('kontrol.paylasilanNotu');

/** Menüyü düzenle'deki Geri al'ın kararı (kasa ürünü ve kasada gizli ürün satırı) */
export interface GeriAlKarari<K> {
  /** Kuyruktan çekilecekler (kendi ya da sahipse herkesin isteği; başka satırla paylaşılmayan) */
  iptal: K[];
  /** İptal edilemeyenler: tersi (`tersVar`) yeni istekle kuyruğa girer */
  ters: K[];
  /** Düğme kapalıysa nedeni (satırda yazılır) */
  kilit: string | null;
}

/**
 * Menüyü düzenle'de bekleyen istekli satırın Geri al'ı (`sonNiyet`in düğmeli hâli). İptal edilebilen istek kuyruktan
 * çekilir; başkasının (yalnız sahip iptal eder) ya da başka satırla paylaşılan istek kuyrukta kalır ve tersi gider. Tersi
 * zaten gönderilmişse (`tersGitti`) ya da geriye yalnız tersi olmayan (düzenleme) istek kalırsa düğme kapanır ve nedeni
 * döner; örnek görünümde ve izleyicide de. `tersNeden`: ters isteğin gönderilemediği neden (`islemNedeni`)
 */
export function geriAlKarari<K extends Pick<KontrolGecmisi, 'id' | 'kim'>>(
  p: Pick<KontrolPaneli, 'ben' | 'demo'>,
  isler: K[],
  o: { paylasilan?: Set<string>; tersVar: (k: K) => boolean; tersNeden?: string | null; tersGitti?: boolean },
  t: Ceviri = TR,
): GeriAlKarari<K> {
  const genel = iptalNedeni(p, undefined, t);
  if (genel) return { iptal: [], ters: [], kilit: genel };
  const ayri = (k: K) => !o.paylasilan?.has(k.id);
  const iptal = isler.filter((k) => !iptalNedeni(p, k) && ayri(k));
  const ters = isler.filter((k) => !iptal.includes(k));
  // Ters istek zaten kuyrukta: kasa almış olduğu için iptali 409 alan istek de listede durur, ikinci ters istek birikmesin
  if (o.tersGitti) return { iptal: [], ters: [], kilit: t('kontrol.geriAl.tersGitti') };
  if (iptal.length || !ters.length) return { iptal, ters, kilit: null };
  const tersiz = ters.find((k) => !o.tersVar(k));
  if (tersiz && !ters.some(o.tersVar)) return { iptal, ters, kilit: ayri(tersiz) ? (iptalNedeni(p, tersiz, t) ?? t('kontrol.geriAl.alinamaz')) : t('kontrol.geriAl.ayniAd') };
  return { iptal, ters, kilit: o.tersNeden ?? null };
}

/**
 * Bekleyen işlemin satırdaki notu. Kasa çevrimiçiyse yalnız geri alma; çevrimdışıysa işlemin ne zamana dek geçerli
 * olduğu da (kasa `KOMUT_OMRU_MS`'ten eski isteği uygulamaz). `at`: işlemin kuyruğa girdiği an
 */
export function bekleyenNotu(at: number, cevrimici: boolean, geriAl?: string, t: Ceviri = TR, dil: Dil = 'tr'): string {
  const metin = geriAl ?? t('kontrol.bekleyen.dokun');
  if (cevrimici) return metin;
  return t('kontrol.bekleyen.cevrimdisi', { geriAl: metin, an: tarihSaat(at + KOMUT_OMRU_MS, dil) });
}

// ─── Menü satırları (uzaktan özetin açılış verisinden) ───────────────────────

export interface UrunSatiri {
  id: string;
  ad: string;
  kategoriId: string;
  kategori: string;
  /** Satış fiyatı (kuruş, KDV dahil) */
  fiyat: number;
  /** Büyük boyun fiyatı; null tek boy */
  fiyatL: number | null;
  satista: boolean;
  /** Sitenin kapattığı ürün ("Sitede satışta değil") */
  site: boolean;
  /** Kaynağı (K5: fiyatın düzenleyicisi; shared/panel-fiyat.ts duzenleyiciOf) */
  extSource: string | null;
  extId: string | null;
  siteMenuId?: string | null;
  /** Ürünün görseli (dalga 2: Görsel penceresi); yoksa null */
  gorsel?: string | null;
}

/** Kasada satılan ürünler (gizli ve hizmet kalemi hariç), kategori ve ürün sırasıyla */
export function urunSatirlari(boot: Pick<BootstrapDTO, 'products' | 'categories'>): UrunSatiri[] {
  const kat = new Map(boot.categories.map((c) => [c.id, c]));
  // Şubenin menüsünden kaldırılan ürün (K8, `extRemovedAt`) Uzaktan'ın listesinde de yok (kasanın Tükenenler'i gibi)
  return boot.products
    .filter((p) => satistaGorunur(p) && !p.isService)
    .sort((a, b) => (kat.get(a.categoryId)?.sort ?? 0) - (kat.get(b.categoryId)?.sort ?? 0) || a.sort - b.sort || a.name.localeCompare(b.name, 'tr'))
    .map((p) => ({ id: p.id, ad: p.name, kategoriId: p.categoryId, kategori: kat.get(p.categoryId)?.name ?? cevir(etkinDil(), 'kontrol.kategorisiz'), fiyat: p.price, fiyatL: p.priceL ?? null, satista: p.active, site: !p.active && p.soldOutBy === 'site', extSource: p.extSource, extId: p.extId, ...(p.siteMenuId !== undefined ? { siteMenuId: p.siteMenuId } : {}), gorsel: p.image ?? null }));
}

/** Yalnız kasada satılan ürün (sitede olmayan; kasada "Yerel ürün"): Uzaktan'da adı, fiyatı ve KDV'si değişir, kaldırılır */
export interface KasaUrunu {
  id: string;
  ad: string;
  kategoriId: string;
  kategori: string;
  /** Kuruş, KDV dahil */
  fiyat: number;
  /** L boyunun fiyatı; null tek boy */
  fiyatL: number | null;
  kdv: number;
  satista: boolean;
  /** Hizmet ürünü (karaoke, etkinlik ücreti) */
  hizmet: boolean;
  /** Paneldeki (lafmaliyet) satış adı; boşsa addan */
  posName: string | null;
  /** Ürünün kendi istasyonu (sipariş fişinin yeri); null kategorinin yeri */
  istasyonId?: string | null;
  /** Vergi kodu (KS23): yalnız vergi kodlu kasanın açılış verisinde (`taxCode`); Türkiye'de alan yok */
  vergiKodu?: string;
}

/**
 * Kasa ürünleri: sitede olmayan (siteden gelenin adı ve fiyatı siteden gelir, panelden değişir), kasada görünen ürünler;
 * kategori ve ürün sırasıyla. Hizmet ürünleri de (karaoke, etkinlik ücreti: fiyatı en çok bunlarda değişir); kasada gizli
 * olan listelenmez (bilerek gizli hizmet ürünü, saatlik oda ücreti gibi, uzaktan hiç değişmez; kasa da reddeder)
 */
export function kasaUrunleri(boot: Pick<BootstrapDTO, 'products' | 'categories'>): KasaUrunu[] {
  const kat = new Map(boot.categories.map((c) => [c.id, c]));
  return boot.products
    .filter((p) => !p.extSource && !p.hidden)
    .sort((a, b) => (kat.get(a.categoryId)?.sort ?? 0) - (kat.get(b.categoryId)?.sort ?? 0) || a.sort - b.sort || a.name.localeCompare(b.name, 'tr'))
    .map((p) => ({ id: p.id, ad: p.name, kategoriId: p.categoryId, kategori: kat.get(p.categoryId)?.name ?? cevir(etkinDil(), 'kontrol.kategorisiz'), fiyat: p.price, fiyatL: p.priceL, kdv: p.kdvRate, satista: p.active, hizmet: p.isService, posName: p.posName, istasyonId: p.stationId ?? null, ...(p.taxCode ? { vergiKodu: p.taxCode } : {}) }));
}

/**
 * Kasa ürünlerinde bekleyen düzenleme ve kaldırma (`kasa-urun:<id>`). Bulut özeti istekteki adla kurar ("Ürün düzenle:
 * Karaoke saati (…", "Satıştan kaldır: Karaoke saati"); aynı kuralla eşlenir. Tükendi'nin satırına (`urun:<id>`) karışmaz
 */
export function kasaUrunuBekleyen(bekleyen: Pick<KontrolGecmisi, 'tur' | 'ozet'>[], urunler: Pick<KasaUrunu, 'id' | 'ad'>[]): Set<string> {
  return new Set(kasaUrunuIsleri(bekleyen, urunler).keys());
}

/** `kasaUrunuBekleyen`in işleriyle hâli: ürün kimliği → bekleyen düzenleme ve kaldırmalar (kuyruk sırasıyla; Geri al) */
export function kasaUrunuIsleri<K extends Pick<KontrolGecmisi, 'tur' | 'ozet'>>(bekleyen: K[], urunler: Pick<KasaUrunu, 'id' | 'ad'>[]): Map<string, K[]> {
  const out = new Map<string, K[]>();
  for (const u of urunler) {
    const adlar = { urun: { [u.id]: ozetAdi(u.ad) } };
    const duzenle = komutOzeti('urun.duzenle', { id: u.id }, adlar).slice(0, -1);
    const kaldir = komutOzeti('urun.kaldir', { id: u.id }, adlar);
    const isler = bekleyen.filter((k) => (k.tur === 'urun.duzenle' && k.ozet.startsWith(duzenle)) || (k.tur === 'urun.kaldir' && k.ozet === kaldir));
    if (isler.length) out.set(u.id, isler);
  }
  return out;
}

/**
 * Kasada gizli ürünü geri getiren bekleyen istekler ("Göster": `urun.gorunum` görünür; "Geri koy": ayrıca `urun.satis`
 * satışta), ürün kimliğiyle. Satır "Bekliyor" der ve düğmesi isteği geri alır: aynı ürüne ikinci istek birikmez
 */
export function gizliUrunIsleri<K extends Pick<KontrolGecmisi, 'tur' | 'ozet'>>(bekleyen: K[], urunler: { id: string; ad: string }[]): Map<string, K[]> {
  const out = new Map<string, K[]>();
  for (const u of urunler) {
    const adlar = { urun: { [u.id]: ozetAdi(u.ad) } };
    const goster = komutOzeti('urun.gorunum', { id: u.id, gorunur: true }, adlar);
    const satis = komutOzeti('urun.satis', { id: u.id, satista: true }, adlar);
    const isler = bekleyen.filter((k) => (k.tur === 'urun.gorunum' && k.ozet === goster) || (k.tur === 'urun.satis' && k.ozet === satis));
    if (isler.length) out.set(u.id, isler);
  }
  return out;
}

/**
 * Kasada uygulanmış, açılış verisine henüz yansımamış düzenleme ve kaldırma: satır "Uygulandı; liste birazdan yenilenir"
 * der. `sonra`: açılış verisinin anı (`serverTime`); kasanın özeti uygulamadan önceki adla kurulur, açılış verisi de o adı
 * taşır. Yeni özet gelince kendiliğinden düşer
 */
export function kasaUrunuUygulanan(gecmis: Pick<KontrolGecmisi, 'tur' | 'ozet' | 'durum' | 'bitti'>[], sonra: number, urunler: Pick<KasaUrunu, 'id' | 'ad'>[]): Set<string> {
  return kasaUrunuBekleyen(
    gecmis.filter((k) => k.durum === 'uygulandi' && k.bitti != null && k.bitti > sonra),
    urunler,
  );
}

/** Kasa ürününün en yüksek fiyatı, ekranda ("100.000") */
const EN_COK_TL = (URUN_FIYAT_EN_COK / 100).toLocaleString('tr-TR');

/**
 * Para biçimi Türk lirası değilse o biçim (AsilPOS Uzaktan'da seçili ya da Şubeler yan yana'da sütundaki kasanın parası,
 * KP-11/2, KP-11/4): fiyat formlarının sınır ve örnek metinleri onunla yazılır. Türk lirasında null: metinler bugünkü gibi.
 * Verilmezse ekranın biçimi
 */
function yabanciPara(p: ParaBicimi = paraAyari()): ParaBicimi | null {
  return p.paraBirimi === VARSAYILAN_PARA.paraBirimi ? null : p;
}
const fiyatOrnegi = (p: ParaBicimi | null, t: Ceviri = TR) => (!p ? t('kontrol.fiyat.ornekTl') : p.kesir ? t('kontrol.fiyat.ornekKesirli', { ornek: p.tlPlain(25_050) }) : t('kontrol.fiyat.ornek'));
const enCokMetni = (p: ParaBicimi | null) => (p ? p.tl(URUN_FIYAT_EN_COK) : `${EN_COK_TL} ₺`);
/** Ekranın alt sınırı ("1 ₺"; başka para biriminde o biçimle: "KES 1") */
const enAzMetni = (p: ParaBicimi | null) => (p ? p.tl(FIYAT_EN_AZ) : '1 ₺');

/**
 * Fiyat alanının ilk değeri: kuruştan ana birim, binlik ayracı yok, ondalık ayracı yerelinki (Türk lirasında bugünkü "450",
 * "450,5"; noktalı ondalıklı biçimde "450.5": virgüllü ilk değer orada binlik sanılırdı). `para` verilmezse ekranın
 * (Uzaktan'da seçili kasanın) biçimi; aynı biçimin `parse`'ı geri çevirir
 */
export const fiyatGirdisi = (k: number | null, para: ParaBicimi = paraAyari()) => (k == null ? '' : String(k / 100).replace('.', paraAyraclari(para).ondalik));

/**
 * Panelin fiyat penceresinin (FiyatPenceresi) alanları: şubenin para biçimiyle okunur (Şubeler yan yana'da sütundaki
 * şubenin, yoksa seçili kasanın; "5,000" şilinli şubede beş bin şilin). Boş, sıfır ya da okunamayan fiyat yazılmaz; 1 birim
 * altı kabul edilmez; iki boylu üründe L de gerekir. Türk lirasında metinler bugünkü gibi
 */
export function panelFiyatGirdisi(f: { m: string; l: string; tek: boolean }, para: ParaBicimi = paraAyari(), t: Ceviri = TR): { ok: true; m: number; l: number | null } | { ok: false; alan: 'm' | 'l'; metin: string } {
  const enAz = enAzMetni(yabanciPara(para));
  const m = para.parse(f.m);
  if (m == null || m <= 0) return { ok: false, alan: 'm', metin: t('kontrol.fiyat.yazin75') };
  if (m < FIYAT_EN_AZ) return { ok: false, alan: 'm', metin: t('kontrol.fiyat.enAz', { tutar: enAz }) };
  const l = f.tek ? null : para.parse(f.l);
  if (!f.tek && (l == null || l <= 0)) return { ok: false, alan: 'l', metin: t('kontrol.fiyat.lYazin') };
  if (l != null && l < FIYAT_EN_AZ) return { ok: false, alan: 'l', metin: t('kontrol.fiyat.lEnAz', { tutar: enAz }) };
  return { ok: true, m, l };
}

/**
 * Kasa ürünü formunun denetimi ve gönderilecek değişiklik (yalnız değişen alanlar, kuruş; sözleşmenin kuralı: 0-100.000 ₺,
 * ₺0 da). Değişmeyen alan denetlenmez: fiyatı ₺0 olan hizmet ürününün adı fiyata dokunmadan düzelir. `hata` alanın
 * altında; ikisi de yoksa değişiklik yok
 */
export function urunDuzenlemesi(
  u: Pick<KasaUrunu, 'id' | 'ad' | 'kategoriId' | 'fiyat' | 'fiyatL' | 'kdv'> & { istasyonId?: string | null; vergiKodu?: string },
  /**
   * `istasyon`: seçilen istasyon kimliği, '' kategorinin yeri; yoksa (alanı bilmeyen kasa) gönderilmez. `kod`: seçilen vergi
   * kodu (KS23; yalnız vergi görüntüsü olan kasada; '' ürünün kodsuz hâli, değişmez), `kdv` o kodun oranı
   */
  f: { ad: string; kategori: string; fiyat: string; fiyatL: string; kdv: number; istasyon?: string; kod?: string },
  t: Ceviri = TR,
): { hata: { alan: 'ad' | 'fiyat' | 'fiyatL'; metin: string } | null; veri: UrunDuzenle | null } {
  const para = yabanciPara();
  const ad = temizAd(f.ad);
  if (ad !== u.ad && !ad) return { hata: { alan: 'ad', metin: t('kontrol.urun.adYazin') }, veri: null };
  if (ad !== u.ad && ad.length > 80) return { hata: { alan: 'ad', metin: t('kontrol.urun.adUzun') }, veri: null };
  const fiyat = f.fiyat.trim() === fiyatGirdisi(u.fiyat) ? u.fiyat : parseTL(f.fiyat);
  if (fiyat !== u.fiyat) {
    if (fiyat == null || fiyat < 0) return { hata: { alan: 'fiyat', metin: fiyatOrnegi(para, t) }, veri: null };
    if (fiyat > URUN_FIYAT_EN_COK) return { hata: { alan: 'fiyat', metin: t('kontrol.fiyat.enCok', { tutar: enCokMetni(para) }) }, veri: null };
  }
  const fiyatL = !f.fiyatL.trim() ? null : f.fiyatL.trim() === fiyatGirdisi(u.fiyatL) ? u.fiyatL : parseTL(f.fiyatL);
  if (fiyatL !== u.fiyatL) {
    if (f.fiyatL.trim() && (fiyatL == null || fiyatL < 0)) return { hata: { alan: 'fiyatL', metin: t('kontrol.fiyat.lYazinTek') }, veri: null };
    if (fiyatL != null && fiyatL > URUN_FIYAT_EN_COK) return { hata: { alan: 'fiyatL', metin: t('kontrol.fiyat.lEnCok', { tutar: enCokMetni(para) }) }, veri: null };
  }
  const veri: UrunDuzenle = { id: u.id };
  if (ad !== u.ad) veri.ad = ad;
  if (f.kategori && f.kategori !== u.kategoriId) veri.kategori = f.kategori;
  if (fiyat != null && fiyat !== u.fiyat) veri.fiyat = fiyat;
  if (fiyatL !== u.fiyatL) veri.fiyatL = fiyatL;
  if (f.kdv !== u.kdv) veri.kdv = f.kdv;
  // Kod değişince oranla birlikte gider (kod oranı belirler; %0 C → %0 A oranı değiştirmez)
  if (f.kod && f.kod !== (u.vergiKodu ?? '')) {
    veri.kdv = f.kdv;
    veri.kod = f.kod;
  }
  if (f.istasyon !== undefined && (f.istasyon || null) !== (u.istasyonId ?? null)) veri.istasyon = f.istasyon || null;
  return { hata: null, veri: Object.keys(veri).length > 1 ? veri : null };
}

/** Paneldeki satış adının boy ekleri (kasanın varsayılanı; ayar açılış verisinde yok) */
const BOY_EKLERI = { M: 'MEDIUM', L: 'LARGE', TEK: '' } as const;
const satirAdlari = (p: { name: string; posName: string | null; priceL: number | null }, ulke?: Ulke) =>
  posNamesOf(p, BOY_EKLERI, ulke)
    .map((n) => `“${n.name}”`)
    .join(' / ');

/**
 * L boyu eklenip kaldırılınca paneldeki (Asil yönetim paneli) satış adı boy ekiyle kaçınılmaz olarak değişir; pencere
 * kaydetmeden önce söyler ve onay ister. Ad değişince kasa satış adını eski adla sabitler (server/routes/admin.ts):
 * yalnız ad değişiminde uyarı yok. Boy değişmiyorsa null. Satış adının büyük harfi kasanın ülkesinin kuralıyla (`ulke`,
 * seçili kasanın profilinden; kasanın kendisiyle aynı yardımcı, shared/pos-name.ts): Kenya'da "PILLOW", Türkiye'de ve ülke
 * bilinmezken ("Tümü", profilsiz kasa) bugünkü gibi "PİLLOW"
 */
export function boyUyarisi(u: Pick<KasaUrunu, 'ad' | 'fiyatL' | 'posName'>, veri: Pick<UrunDuzenle, 'ad' | 'fiyatL'>, ulke?: Ulke, t: Ceviri = TR): string | null {
  if (veri.fiyatL === undefined || (veri.fiyatL == null) === (u.fiyatL == null)) return null;
  const once = { name: u.ad, posName: u.posName, priceL: u.fiyatL };
  const posName = u.posName?.trim() ? u.posName : veri.ad !== undefined && veri.ad !== u.ad ? basePosName(once, BOY_EKLERI, ulke) : null;
  const sonra = { name: veri.ad ?? u.ad, posName, priceL: veri.fiyatL };
  return t(veri.fiyatL == null ? 'kontrol.boy.kaldirilinca' : 'kontrol.boy.eklenince', { sonra: satirAdlari(sonra, ulke), once: satirAdlari(once, ulke) });
}

/**
 * Pencerede değişikliğin kasaya ne zaman geçeceği: kasa çevrimiçiyse en geç 5 dakika (nabız; kasa bir işlem aldıktan
 * sonraki 10 dakika boyunca her dakika yeniden bakar), değilse kasa açılınca; 24 saat içinde ulaşmayan uygulanmaz
 */
export const gecisMetni = (cevrimici: boolean, hizli = false, t: Ceviri = TR) =>
  cevrimici
    ? hizli
      ? t('kontrol.gecis.hizli', { sure: t('kontrol.sure.hizli') })
      : t('kontrol.gecis.cevrimici')
    : t('kontrol.gecis.cevrimdisi', { saat: KOMUT_OMRU_MS / 3_600_000 });

/** Kasa Uzaktan'ın hızlı komut sorusunu biliyor mu (K1; kasanın özetinde `hizliKomut`): komut genelde 1 dk içinde gider */
export const hizliKomutVar = (d: Pick<KontrolDurumu, 'hizliKomut'> | null | undefined) => d?.hizliKomut === true;

/** Komutun kasaya beklenen süresi, kasanın sürümüne göre (K1): "genelde 1 dk içinde" ya da "1–5 dk içinde" */
export const komutSuresi = (hizli: boolean, t: Ceviri = TR) => (hizli ? t('kontrol.sure.hizli') : t('kontrol.sure.eski'));

/**
 * Kasada açılmış ürünün yalnız fiyatı (K1, Uzaktan › Menü'de satıra dokununca): `urunDuzenlemesi`'nin denetimi (kuruş,
 * en çok 100.000 ₺) ve ekranın 1 ₺ alt sınırı; iki boylu üründe L boş bırakılamaz (boyu değiştirmek Menüyü düzenle'de).
 * Gönderilen `urun.duzenle` yalnız değişen fiyatları taşır; ad, kategori ve KDV gitmez
 */
export function yerelFiyatDuzenlemesi(u: Pick<KasaUrunu, 'id' | 'ad' | 'kategoriId' | 'fiyat' | 'fiyatL' | 'kdv'>, f: { fiyat: string; fiyatL: string }, t: Ceviri = TR): { hata: { alan: 'fiyat' | 'fiyatL'; metin: string } | null; veri: UrunDuzenle | null } {
  if (u.fiyatL != null && !f.fiyatL.trim()) return { hata: { alan: 'fiyatL', metin: t('kontrol.fiyat.lYazin') }, veri: null };
  const r = urunDuzenlemesi(u, { ad: u.ad, kategori: u.kategoriId, fiyat: f.fiyat, fiyatL: u.fiyatL == null ? '' : f.fiyatL, kdv: u.kdv }, t);
  if (r.hata) return { hata: r.hata.alan === 'ad' ? null : { alan: r.hata.alan, metin: r.hata.metin }, veri: null };
  if (!r.veri) return { hata: null, veri: null };
  const enAz = enAzMetni(yabanciPara());
  if (r.veri.fiyat !== undefined && r.veri.fiyat < FIYAT_EN_AZ) return { hata: { alan: 'fiyat', metin: t('kontrol.fiyat.enAz', { tutar: enAz }) }, veri: null };
  if (r.veri.fiyatL != null && r.veri.fiyatL < FIYAT_EN_AZ) return { hata: { alan: 'fiyatL', metin: t('kontrol.fiyat.lEnAz', { tutar: enAz }) }, veri: null };
  const veri: UrunDuzenle = { id: u.id, ...(r.veri.fiyat !== undefined ? { fiyat: r.veri.fiyat } : {}), ...(r.veri.fiyatL !== undefined ? { fiyatL: r.veri.fiyatL } : {}) };
  return { hata: null, veri: Object.keys(veri).length > 1 ? veri : null };
}

/** Kasada uygulanan ya da reddedilen düzenlemenin satırda kanıt olarak kaldığı süre */
export const YEREL_SONUC_MS = 10 * 60_000;

/**
 * Kasada açılmış ürünün fiyat düzenlemesinin kasaya geçişi (K1; satırın durumu). Kuyrukta bekleyen `urun.duzenle`
 * "Kasaya geçiyor (süre)", kasa çevrimiçiyken süresi aşınca "Kasa henüz almadı", çevrimdışıyken "açılınca uygulanır".
 * Komut yolu günün açık olmasını beklemez (gece de uygulanır): kapı `cevrimici`, günün açıklığı değil. Kasanın son
 * YEREL_SONUC_MS içindeki sonucu "Kasaya geçti hh:mm:ss" ya da "Kasa reddetti: neden". Eşleşme Geçmiş'in özet kuralıyla
 * (`kasaUrunuIsleri`); bekleyen yoksa ve yakın sonuç yoksa null
 */
export function yerelGecisDurumu(
  u: Pick<KasaUrunu, 'id' | 'ad'>,
  bekleyen: Pick<KontrolGecmisi, 'tur' | 'ozet' | 'at'>[],
  gecmis: Pick<KontrolGecmisi, 'tur' | 'ozet' | 'durum' | 'bitti' | 'mesaj'>[],
  o: { cevrimici: boolean; now: number; hizli: boolean; dil?: Dil },
): GecisDurumu | null {
  const duzenleme = (k: Pick<KontrolGecmisi, 'tur'>) => k.tur === 'urun.duzenle';
  const isler = kasaUrunuIsleri(bekleyen.filter(duzenleme), [u]).get(u.id);
  const son = isler?.at(-1);
  if (son) return gecisDurumu({ yol: 'komut', kaydedildi: son.at, gecti: null, kasaAcik: o.cevrimici, now: o.now, hizli: o.hizli, dil: o.dil });
  // Geçmiş yeniden eskiye: ilk eşleşen en son sonuç
  const sonuc = kasaUrunuIsleri(gecmis.filter((k) => duzenleme(k) && (k.durum === 'uygulandi' || k.durum === 'reddedildi') && k.bitti != null && o.now - k.bitti <= YEREL_SONUC_MS), [u]).get(u.id)?.[0];
  if (!sonuc) return null;
  return gecisDurumu({ yol: 'komut', kaydedildi: sonuc.bitti!, gecti: sonuc.durum === 'uygulandi' ? sonuc.bitti : null, kasaAcik: o.cevrimici, now: o.now, hizli: o.hizli, ret: sonuc.durum === 'reddedildi' ? (sonuc.mesaj ?? '') : null, dil: o.dil });
}

/** Panele yazılan Hemen fiyatın izi (K1): kasanın açılış verisinde yeni fiyat görülünce `gecti` dolar */
export interface PanelIzi {
  kaydedildi: number;
  hedef: { m: number; l: number | null };
  gecti: number | null;
}

/**
 * Açılış verisi yenilendi: izlenen ürünün kasadaki fiyatı hedefe ulaştıysa `gecti` o özetin anı (cihaz saatleri farklıysa
 * şimdi). Değişen yoksa aynı nesne döner (gereksiz çizim yok)
 */
export function panelIzleriniIlerlet(izler: Record<string, PanelIzi>, urunler: readonly Pick<UrunSatiri, 'id' | 'fiyat' | 'fiyatL'>[], serverTime: number, now: number): Record<string, PanelIzi> {
  let degisti = false;
  const out: Record<string, PanelIzi> = { ...izler };
  for (const [id, iz] of Object.entries(izler)) {
    if (iz.gecti != null) continue;
    const u = urunler.find((x) => x.id === id);
    if (!u || u.fiyat !== iz.hedef.m || (iz.hedef.l != null && u.fiyatL !== iz.hedef.l)) continue;
    out[id] = { ...iz, gecti: serverTime >= iz.kaydedildi && serverTime <= now + 60_000 ? serverTime : now };
    degisti = true;
  }
  return degisti ? out : izler;
}

/**
 * Panel yolu kapalıyken nedenin yanına ne yapılacağı (K1; panelin ya da bulutun `kod`'u). `yeniden`: geçici sorun,
 * "Yeniden dene" düğmesi çıkar (okuma dakikada bir kendiliğinden de yinelenir). Bilinmeyen kodda ipucu yok
 */
export function fiyatKapaliIpucu(kod: string, t: Ceviri = TR): { metin: string; yeniden: boolean } | null {
  switch (kod) {
    case 'panel_ulasilamadi':
    case 'panel_yanit':
    case 'panel_hata':
      return { metin: t('kontrol.fiyatKapali.yinelenir'), yeniden: true };
    case 'sube_uyusmuyor':
      return { metin: t('kontrol.fiyatKapali.yenileyin'), yeniden: false };
    case 'sube_yok':
    case 'sube_secilmeli':
      return { metin: t('kontrol.fiyatKapali.subeYok'), yeniden: false };
    case 'not_configured':
    case 'panel_key_invalid':
    case 'panel_baglanti':
      return { metin: t('kontrol.fiyatKapali.baglanti'), yeniden: false };
    case 'panel_eski':
      return { metin: t('kontrol.fiyatKapali.panelEski'), yeniden: false };
    default:
      return null;
  }
}

/** İzlenen yazımlardan biri kasaya henüz geçmedi ve izleme süresi dolmadı: açılış verisi 15 sn'de bir sorulur */
export const izlemeSuruyor = (izler: Record<string, Pick<PanelIzi, 'kaydedildi' | 'gecti'>>, now: number) => Object.values(izler).some((i) => i.gecti == null && now - i.kaydedildi < GECIS_IZLEME_MS);

export interface SecenekGrubu {
  id: string;
  ad: string;
  /** Grubu kullanan ürünlerin kısa adları (iki "Şeker" grubu karışmasın) */
  kullanan: string[];
  /** `fiyat`: seçeneğin ek ücreti (kuruş; 0 ücretsiz) */
  secenekler: { id: string; ad: string; ozetAdi: string; fiyat: number; satista: boolean }[];
}

/** Kasada satılan bir ürüne bağlı gruplar; sitenin "hiçbiri" seçeneği (Şurup yok) tükenmez, listelenmez */
export function secenekGruplari(boot: Pick<BootstrapDTO, 'products' | 'optionGroups'>): SecenekGrubu[] {
  const satilan = boot.products.filter((p) => satistaGorunur(p) && !p.isService);
  return boot.optionGroups
    .map((g) => ({
      id: g.id,
      ad: g.name,
      kullanan: satilan.filter((p) => p.optionGroupIds.includes(g.id)).map((p) => p.shortName?.trim() || p.name),
      secenekler: g.items.filter((i) => i.code !== 'none').map((i) => ({ id: i.id, ad: i.name, ozetAdi: secenekOzetAdi(i.name, g.name), fiyat: i.price, satista: !i.soldOut })),
    }))
    .filter((g) => g.kullanan.length > 0 && g.secenekler.length > 0);
}

// ─── Geçmiş ve kasa ──────────────────────────────────────────────────────────

export const GECMIS_TON: Record<GecmisDurumu, 'info' | 'success' | 'danger' | 'neutral'> = { bekliyor: 'info', uygulandi: 'success', reddedildi: 'danger', iptal: 'neutral' };

/** İşlemi isteyen: kendisi "Siz", parolalı giriş "Parolalı giriş", üye e-postasıyla */
export function kimEtiketi(kim: string, ben: string | null, t: Ceviri = TR): string {
  if (kim === 'parola') return ben == null ? t('hesap.gecmis.siz') : t('hesap.gecmis.parolali');
  // E-posta Türkçe kurala göre küçültülmez (I → ı olurdu)
  if (ben && kim.toLowerCase() === ben.toLowerCase()) return t('hesap.gecmis.siz');
  // Asil yönetim panelinden istenen iş (`kasa.panel`): programın adı, kişinin değil
  return kim === PANEL_ADI ? t('uyari.panelAdi') : kim;
}

/** Kasa çevrimiçi mi: nabız 5 dakikada bir, 10 dakikadır ses yoksa değil */
export const kasaCevrimici = (sonGorulme: number | null | undefined, simdi: number) => sonGorulme != null && simdi - sonGorulme <= REMOTE_STALE_MS;

/**
 * "Gün sonu al ve güncelle" kapalıysa nedeni (düğmenin yanında yazılır); yoksa null. İşlemin nedeni (rol, kasa durumu),
 * sırada bekleyen gün sonu (ikinci istek gün kapandıktan sonra reddedilip güncellemeyi de düşürürdü) ve kasa çevrimdışı
 * (bulut da kuyruğa almaz: saatler sonra ulaşan istek o arada açılan günü kapatırdı; inceleme, 23 Kas 2026). Gün
 * kapalıysa düğme ayrıca kapanır, kartın alt başlığı söyler
 */
export function gunSonuNedeni(p: Panel & { bekleyen?: Pick<KontrolGecmisi, 'tur'>[] }, simdi: number, t: Ceviri = TR): string | null {
  const neden = islemNedeni(p, 'gun.sonu', [], t);
  if (neden) return neden;
  if (p.bekleyen?.some((b) => b.tur === 'gun.sonu')) return t('kontrol.gunSonu.sirada');
  if (!kasaCevrimici(p.kasa?.sonGorulme, simdi)) return t('kontrol.gunSonu.cevrimdisi');
  return null;
}

/**
 * Mağazanın denemesini bitirme (`deneme.bitir`): kart görünür mü ve iki düğmenin nedeni. Yalnız sahipte ve kasa türü
 * bildiriyorsa (denemesi süren, stoğu olan mağaza); öbür kasalarda ve öteki rollerde kart hiç yok (null). Gün kapalıyken,
 * kasa bağlıyken ve bekleyen istek yokken; bitirme ayrıca 30 dakikadan yeni sayılarla (bulut ve kasa yeniden denetler)
 */
export function denemeNedeni(p: Panel & { bekleyen?: Pick<KontrolGecmisi, 'tur' | 'teslim'>[] }, simdi: number, t: Ceviri = TR): { getir: string | null; bitir: string | null } | null {
  const d = gecerliDurum(p.durum);
  if (!d || p.ben.rol !== 'sahip' || !d.turler.includes('deneme.bitir')) return null;
  const istek = p.bekleyen?.find((b) => b.tur === 'deneme.bitir');
  const getir =
    islemNedeni(p, 'deneme.bitir', [], t) ??
    (istek ? t(istek.teslim ? 'denemeUzak.alindi' : 'denemeUzak.sirada') : null) ??
    (kasaCevrimici(p.kasa?.sonGorulme, simdi) ? null : t('denemeUzak.cevrimdisi')) ??
    (d.gun || p.kasa?.gunAcik ? t('denemeUzak.gunAcik') : null);
  const sayilar = d.deneme?.sayilar;
  const bitir = getir ?? (!sayilar ? t('denemeUzak.onceSayilar') : simdi - d.deneme!.at > DENEME_SAYI_OMRU_MS ? t('denemeUzak.eski') : null);
  return { getir, bitir };
}

/** Kuyrukta bekleyen bitirme isteği (sayı isteği değil): kart süresini ve geri almayı söyler, 24 saat sözü verilmez */
export const bekleyenBitirme = (p: { bekleyen?: KontrolGecmisi[] }): KontrolGecmisi | undefined => p.bekleyen?.find((b) => b.tur === 'deneme.bitir' && b.ozet === DENEME_OZETI.bitir);

/** Kuyrukta bekleyen sayı isteği: ömrü bitirmeninki kadardır, ama "bitirme isteği" diye anılmaz ve hiçbir şey silmez */
export const bekleyenSayiIstegi = (p: { bekleyen?: KontrolGecmisi[] }): KontrolGecmisi | undefined => p.bekleyen?.find((b) => b.tur === 'deneme.bitir' && b.ozet !== DENEME_OZETI.bitir);

const OMUR = { dk: GUN_SONU_OMRU_MS / 60_000 };
/** Kasa çevrimdışı uyarısının metni: bekleyen deneme isteğinin süresi 24 saat değildir, kasanın aldığı istek için süre yazılmaz */
export function cevrimdisiMetni(p: { bekleyen?: KontrolGecmisi[] }, t: Ceviri = TR): string {
  const bitirme = bekleyenBitirme(p);
  if (bitirme) return bitirme.teslim ? t('kontrol.uyari.cevrimdisiDenemeAlindi') : t('kontrol.uyari.cevrimdisiDeneme', OMUR);
  const sayi = bekleyenSayiIstegi(p);
  if (sayi) return sayi.teslim ? t('kontrol.uyari.cevrimdisiSayiAlindi') : t('kontrol.uyari.cevrimdisiSayi', OMUR);
  return t('kontrol.uyari.cevrimdisiMetin');
}

/** Kasa kartının dibindeki not, deneme isteği beklerken; yoksa null (kart her zamanki notu yazar). Geri al'ı yalnız kartı gören sahip okur */
export function denemeKartNotu(p: Pick<KontrolPaneli, 'ben'> & { bekleyen?: KontrolGecmisi[] }, t: Ceviri = TR): string | null {
  const bitirme = bekleyenBitirme(p);
  const istek = bitirme ?? bekleyenSayiIstegi(p);
  if (!istek) return null;
  if (istek.teslim) return t(bitirme ? 'kontrol.kart.notDenemeAlindi' : 'kontrol.kart.notSayiAlindi');
  return [t(bitirme ? 'kontrol.kart.notDeneme' : 'kontrol.kart.notSayi', OMUR), p.ben.rol === 'sahip' && t('kontrol.kart.notDenemeGeriAl')].filter(Boolean).join('. ');
}

/** Geçmiş'te bekleyenlerin altındaki süre */
export const bekleyenSureNotu = (p: { bekleyen?: KontrolGecmisi[] }, t: Ceviri = TR): string =>
  bekleyenBitirme(p) ? t('hesap.gecmis.bekleyenNotDeneme', OMUR) : bekleyenSayiIstegi(p) ? t('hesap.gecmis.bekleyenNotSayi', OMUR) : t('hesap.gecmis.bekleyenNot');

/** Uygulanmış bitirme (sayı isteğinin sonucu değil) */
export const denemeyiBitirdi = (g: Pick<KontrolGecmisi, 'tur' | 'durum' | 'ozet'>): boolean => g.tur === 'deneme.bitir' && g.durum === 'uygulandi' && g.ozet === DENEME_OZETI.bitir;

/** Bitirmenin sonucu Kasa sekmesinde bu kadar kalır (Geçmiş'te hep): kasa sonucu saatler sonra bildirebilir, sahip sayfayı o arada kapatmış olabilir */
const DENEME_BITTI_MS = 7 * 86_400_000;
/**
 * Kart kalkınca yerinde duran sonuç: Geçmiş'teki son uygulanmış bitirme. Kasa işlemi yeniden bildiriyorsa (deneme yeniden
 * sürüyor) sonuç eskidir, kart durur
 */
export function bitenDeneme(p: Pick<KontrolPaneli, 'durum' | 'gecmis'>, simdi: number): KontrolGecmisi | null {
  const d = gecerliDurum(p.durum);
  if (!d || d.turler.includes('deneme.bitir')) return null;
  const son = p.gecmis.find(denemeyiBitirdi);
  return son && simdi - Math.max(son.at, son.bitti ?? 0) <= DENEME_BITTI_MS ? son : null;
}

/**
 * Bekleyen ve geçmiş satırının metni (özet, sonuç, ret, iptal) ekranın dilinde (K2); Türkçede ve tanınmayan metinde
 * saklandığı gibi. Yalnız çizerken: satır eşleştirme (`hedefBulucu`, `kasaUrunuIsleri`…) saklanan `ozet`le sürer
 */
export const gecmisMetni = (metin: string, dil: Dil): string => islemMetni(dil, metin);

/** Özeti olmayan satırın adı: işlemin türü (`GECMIS_TUR_ETIKET`); tanınmayan türde kodu */
export function gecmisTuruAdi(tur: GecmisTuru, t: Ceviri = TR): string {
  const k = `komutTuru.${tur}`;
  return sozlukteVar(k) ? t(magazaAnahtari(k, etkinMagaza())) : tur;
}

/**
 * Kapanış saati ve otomatik gün sonu (KASA-24S): kartın görünüp görünmediği ve iki kısmın nedeni. Kasa `ayar.kapanis`'i
 * bildirmiyorsa (eski kasa) ya da özette ayar yoksa kart hiç görünmez (null). Kapanış saatini sahip ve yönetici, otomatik
 * gün sonunu yalnız sahip değiştirir (bulut ve kasa aynı kuralla: `uyeYapabilir`)
 */
export function kapanisNedenleri(p: Panel, t: Ceviri = TR): { kapanis: string | null; otomatik: string | null } | null {
  const d = gecerliDurum(p.durum);
  if (!d || !d.turler.includes('ayar.kapanis') || !d.kapanis) return null;
  const kapanis = islemNedeni(p, 'ayar.kapanis', [], t);
  return { kapanis, otomatik: kapanis ?? (p.ben.rol === 'sahip' ? null : t('kontrol.kapanis.otomatikSahip')) };
}

/**
 * Açılış nakdi düzeltmesi (KASA-24S): kart görünür mü ve düzeltme neden kapalı. Kasa `gun.acilis`'i bildirmiyorsa ya da
 * özette gün bilgisi yoksa kart görünmez (null). Sahip ve yönetici; yalnız gün açıkken, kasa bağlıyken ve bekleyen bir
 * düzeltme yokken (eski tutar sıradakiyle değişir)
 */
export function acilisNedeni(p: Panel & { bekleyen?: Pick<KontrolGecmisi, 'tur'>[] }, simdi: number, t: Ceviri = TR): { neden: string | null } | null {
  const d = gecerliDurum(p.durum);
  if (!d || !d.turler.includes('gun.acilis') || d.gun === undefined) return null;
  const neden =
    islemNedeni(p, 'gun.acilis', [], t) ??
    (d.gun === null ? t('kontrol.acilis.gunKapali') : null) ??
    (p.bekleyen?.some((b) => b.tur === 'gun.acilis') ? t('kontrol.acilis.sirada') : null) ??
    (kasaCevrimici(p.kasa?.sonGorulme, simdi) ? null : t('kontrol.acilis.cevrimdisi'));
  return { neden };
}

/** Uzaktan'daki menü düğmelerinin adları: kasadaki düğmelerle ve Asil yönetim panelindekiyle aynı söz (shared/terimler.ts) */
export const MENU_PANEL_ADLARI = { dene: MENU_GECIS_ADLARI.dene, gec: MENU_GECIS_ADLARI.gec, geri: MENU_GECIS_ADLARI.geri } as const;

/**
 * Menünün panelden alınması (GEÇ-OTO, `menu.panel`): kart görünür mü ve iki düğmenin nedeni. Kasa `menu.panel`'i
 * bildirmiyorsa (eski kasa) ya da özette menü bilgisi yoksa ya da kasa geçiş döneminde (`karma`) değilse kart hiç görünmez
 * (null). Sahip ve yönetici; yalnız kasa bağlıyken ve bekleyen bir menü isteği yokken. Geçiş ayrıca yalnız panel
 * istiyorken ve kasada gün kapalıyken (kasa yeniden denetler; engel varsa geçmez)
 */
export function menuPanelNedeni(p: Panel & { bekleyen?: Pick<KontrolGecmisi, 'tur'>[] }, simdi: number, t: Ceviri = TR): { dene: string | null; gec: string | null } | null {
  const d = gecerliDurum(p.durum);
  if (!d || !d.turler.includes('menu.panel') || !d.menu || d.menu.kip !== 'karma') return null;
  const dene =
    islemNedeni(p, 'menu.panel', [], t) ??
    (p.bekleyen?.some((b) => b.tur === 'menu.panel') ? t('kontrol.menuKaynagi.sirada') : null) ??
    (kasaCevrimici(p.kasa?.sonGorulme, simdi) ? null : t('kontrol.menuKaynagi.cevrimdisi'));
  const gec =
    dene ??
    (p.ben.rol !== 'sahip' ? t('kontrol.menuKaynagi.gecisSahip') : null) ??
    (d.menu.istenen !== 'panel' ? t('kontrol.menuKaynagi.istenmedi') : null) ??
    (d.gun ? t('kontrol.menuKaynagi.gunAcik') : null);
  return { dene, gec };
}

/**
 * Elle "Uygula"nın komutu: görülen listenin parmak izi ve onay penceresinde sayılan notsuz kesin satırların yerel ürün
 * kimlikleri (`elleSecimi`). Kasa (0.33.1) yalnız bunların o an hâlâ notsuz kesin olanlarını yazar, kalanı atlar
 */
export function elleUygulamaVerisi(plan: IkizPlani): MenuIkiz {
  return { islem: 'uygula', iz: plan.iz, secilen: elleSecimi(plan.satirlar).secilen.map((s) => s.yerelId) };
}

const DISARIDA_SIRASI: readonly IkizDisaridaGrubu[] = ['notlu', 'elle', 'kaldirma', 'temizlik', 'haric'];

/** Dışarıda kalanların dökümü ekranın dilinde (Türkçesi kasanın yazdığı `disaridaDokumu` ile aynı) */
export const ikizDokumu = (disarida: IkizSecimi['disarida'], t: Ceviri = TR): string =>
  DISARIDA_SIRASI.map((g) => ({ g, n: disarida.filter((d) => d.grup === g).length }))
    .filter((x) => x.n > 0)
    .map((x) => t(`ikiz.grup.${x.g}`, { n: x.n }))
    .join(', ');

/**
 * Dışarıda kalan satırın nedeni ekranın dilinde (Türkçesi `elleSecimi` ve `otoSecimi`'nin yazdığının aynısı). `oto`:
 * kendiliğinden uygulamanın seçimi (hariç tutulanın nedeni orada başka)
 */
export function ikizDisaridaNedeni({ satir: s, grup }: Pick<IkizSecimi['disarida'][number], 'satir' | 'grup'>, t: Ceviri = TR, oto = false): string {
  const boy = s.lKapanir ? t('ikiz.disarida.boy') : '';
  if (grup === 'elle') return t('ikiz.disarida.elle', { boy });
  if (grup === 'kaldirma') return t('ikiz.disarida.kaldirma');
  if (grup === 'temizlik') return t('ikiz.disarida.temizlik');
  if (grup === 'haric') return t(oto ? 'ikiz.disarida.haricOto' : 'ikiz.disarida.haricElle');
  return t(s.uyari ? 'ikiz.disarida.notlu' : 'ikiz.disarida.kdvNotlu', { boy });
}

/**
 * Yerel ikizler (MARINA-İKİZ, `menu.ikiz`): kart görünür mü ve üç düğmenin nedeni. Kasa işlemi bilmiyorsa ya da özette
 * ikiz bilgisi yoksa (ikizi olmayan şube, eski kasa) kart hiç görünmez (null). Sahip ve yönetici; yalnız kasa bağlıyken ve
 * bekleyen bir ikiz isteği yokken. Uygulama ayrıca kuru çalıştırmadan sonra, uygulanacak satır varken ve kasada gün
 * kapalıyken (kasa yeniden denetler); geri alma yalnız geri alınabilir bir uygulama varken
 */
export function ikizNedeni(
  p: Panel & { bekleyen?: Pick<KontrolGecmisi, 'tur'>[] },
  simdi: number,
  t: Ceviri = TR,
): { dene: string | null; uygula: string | null; geri: string | null; oto: string | null; otoIptal: string | null } | null {
  const d = gecerliDurum(p.durum);
  if (!d || !d.turler.includes('menu.ikiz') || !d.ikiz) return null;
  const dene =
    islemNedeni(p, 'menu.ikiz', [], t) ??
    (p.bekleyen?.some((b) => b.tur === 'menu.ikiz') ? t('ikiz.neden.sirada') : null) ??
    (kasaCevrimici(p.kasa?.sonGorulme, simdi) ? null : t('ikiz.neden.cevrimdisi'));
  const plan = d.ikiz.plan;
  // Elle "Uygula" yalnız notsuz kesin satırları uygular (`elleSecimi`; komut onay penceresinde görülen satırlarla gider);
  // bekleyen kendiliğinden uygulama onayı varken kapalı (bulut ve kasa da reddeder, onay silinmez; eski kasada da; metin
  // onayı geri çekmeyi önermez). Bunu bildirmeyen (0.33.1'den eski) kasada kapalı: o kasa bütün "Uygulanır" satırlarını
  // yazardı (bulut da 409 `kasa_eski`). Uygulanacak satırların bir kısmı özete sığmadıysa da kapalı (onaydaki gibi)
  const elle = plan ? elleSecimi(plan.satirlar) : null;
  const uygulanir = plan?.satirlar.filter((s) => s.durum === 'uygulanir').length ?? 0;
  const uygula =
    dene ??
    (d.ikiz.oto?.onay ? (d.ikiz.elleNotsuz !== true ? `${t('ikiz.neden.onayBekliyor')}. ${t('ikiz.neden.kasaEski')}` : t('ikiz.neden.onayBekliyor')) : null) ??
    (d.ikiz.elleNotsuz !== true ? t('ikiz.neden.kasaEski') : null) ??
    (!plan ? t('ikiz.neden.onceKuru') : null) ??
    (plan && plan.sayilar.uygulanir === 0 ? t('ikiz.neden.satirYok') : null) ??
    (plan && uygulanir < plan.sayilar.uygulanir
      ? t('ikiz.neden.kesik')
      : null) ??
    (plan && elle && !elle.secilen.length
      ? t('ikiz.neden.notsuzYok', { n: elle.disarida.length, dokum: ikizDokumu(elle.disarida, t) })
      : null) ??
    (d.gun ? t('ikiz.neden.gunAcik') : null);
  const geri = dene ?? (d.ikiz.uygulama ? null : t('ikiz.neden.geriYok'));
  // İKİZ-OTO: kasa `oto` alanını göndermiyorsa (eski sürüm) bölüm hiç görünmez; onayı yalnız sahip verir, gün açıkken de
  const oto = d.ikiz.oto;
  const otoN = !oto
    ? t('ikiz.neden.otoEski')
    : (dene ??
      (p.ben.rol !== 'sahip' ? t('ikiz.neden.otoSahip') : null) ??
      (oto.onay ? t('ikiz.neden.onayVar') : null) ??
      (!plan ? t('ikiz.neden.onayKuru') : null) ??
      (plan && uygulanir < plan.sayilar.uygulanir ? t('ikiz.neden.onayKesik') : null) ??
      (plan && !otoSecimi(plan.satirlar).secilen.length ? t('ikiz.neden.kesinYok') : null));
  const otoIptal = !oto ? t('ikiz.neden.otoEskiKisa') : (dene ?? (oto.onay ? null : t('ikiz.neden.onayYok')));
  return { dene, uygula, geri, oto: otoN, otoIptal };
}

/**
 * İkiz kartının satır düzeltmeleri (0.42.0): "Fişin yerini eşitle" (`urun.duzenle` istasyonu) ve "Paket eşlemesini siteli
 * kopyaya taşı" (`platform.ikiz`). Alan yoksa düğme hiç görünmez (kasa işlemi bilmiyor: istasyonda `urunIstasyon`, eşlemede
 * tür listesi); null açık, metin kapalı düğmenin nedeni (yalnız sahip, örnek görünüm, bekleyen ikiz isteği)
 */
export function ikizDuzeltmeNedeni(p: Panel & { bekleyen?: Pick<KontrolGecmisi, 'tur'>[] }, t: Ceviri = TR): { istasyon?: string | null; platform?: string | null } {
  const d = gecerliDurum(p.durum);
  if (!d) return {};
  const sirada = p.bekleyen?.some((b) => b.tur === 'menu.ikiz') ? t('ikiz.neden.siradaKuru') : null;
  return {
    ...(d.urunIstasyon === true && d.turler.includes('urun.duzenle') ? { istasyon: islemNedeni(p, 'urun.duzenle', [], t) ?? sirada } : {}),
    ...(d.turler.includes('platform.ikiz') ? { platform: islemNedeni(p, 'platform.ikiz', [], t) ?? sirada } : {}),
  };
}

type IstasyonBoot = Pick<BootstrapDTO, 'products' | 'categories' | 'stations'>;

/**
 * "Fişin yerini eşitle": siteli kopyanın istasyonu yerel kopyanın fişinin bugün düştüğü yere (ürünün ya da kategorisinin
 * istasyonu) yazılır; yerel kopyanın yeri siteli kopyanın kategorisininkiyle aynıysa siteli kopya kategorinin yerine
 * döner (null). Yerel kopyanın fişi hiçbir yere düşmüyor ama siteli kopyanın kategorisi bir yere gönderiyorsa istasyonla
 * eşitlenemez: `neden`. Satırda fiş yeri notu yoksa null. `yer`: onay penceresindeki ad
 */
export function ikizIstasyonDuzeltmesi(s: Pick<IkizSatiri, 'yerelId' | 'ikizId' | 'uyari'>, boot: IstasyonBoot, t: Ceviri = TR): { veri: UrunDuzenle; yer: string } | { neden: string } | null {
  if (!s.ikizId || !s.uyari?.includes(IKIZ_ISTASYON_NOTU)) return null;
  const urun = (id: string) => boot.products.find((p) => p.id === id);
  const katYeri = (categoryId: string) => boot.categories.find((c) => c.id === categoryId)?.stationId ?? null;
  const ad = (id: string | null) => (id ? `“${boot.stations.find((x) => x.id === id)?.name ?? t('ikiz.fis.bilinmeyen')}”` : t('ikiz.fis.yerYok'));
  const y = urun(s.yerelId);
  const d = urun(s.ikizId);
  if (!y || !d) return { neden: t('ikiz.fis.ozetteYok') };
  const hedef = y.stationId ?? katYeri(y.categoryId);
  const dKat = katYeri(d.categoryId);
  if (hedef == null && dKat != null) return { neden: t('ikiz.fis.yerelYok', { yer: ad(dKat) }) };
  const istasyon = hedef === dKat ? null : hedef;
  if ((d.stationId ?? null) === istasyon) return { neden: t('ikiz.fis.zaten') };
  return { veri: { id: d.id, istasyon }, yer: ad(hedef) };
}

/** "Paket eşlemesini siteli kopyaya taşı": satırda paket platformu notu varsa komutun verisi, yoksa null */
export function ikizPlatformDuzeltmesi(s: Pick<IkizSatiri, 'yerelId' | 'ikizId' | 'uyari'>): PlatformIkiz | null {
  return s.ikizId && s.uyari?.includes(IKIZ_PLATFORM_NOTU) ? { yerelId: s.yerelId, ikizId: s.ikizId } : null;
}

/** İstasyonlu düzenleme yalnız alanı bilen kasaya (bulut da aynı metinle reddeder) */
export const istasyonNedeni = (d: Pick<KontrolDurumu, 'urunIstasyon'> | null | undefined, t: Ceviri = TR): string | null => (d?.urunIstasyon === true ? null : t('ikiz.neden.istasyonEski'));

/**
 * İşlem sıraya girince duyurulan metin. Kasa çevrimdışıyken "5 dakikada" sözü verilmez: işlem kasa açılınca uygulanır
 * (24 saat içinde); gün sonu ise yalnız `GUN_SONU_OMRU_MS` içinde (kasa eskisini reddeder)
 */
export function siraMetni(tur: KomutTuru, cevrimici: boolean, hizli = false, t: Ceviri = TR): { ton: 'ok' | 'warn'; metin: string } {
  if (cevrimici) return { ton: 'ok', metin: hizli ? t('kontrol.sira.hizli', { sure: t('kontrol.sure.hizli') }) : t('kontrol.sira.cevrimici') };
  const dk = GUN_SONU_OMRU_MS / 60_000;
  if (tur === 'gun.sonu') return { ton: 'warn', metin: t('kontrol.sira.gunSonu', { dk }) };
  if (tur === 'surum.donus') return { ton: 'warn', metin: t('kontrol.sira.donus', { dk }) };
  if (tur === 'surum.sabit') return { ton: 'warn', metin: t('kontrol.sira.sabit', { dk }) };
  if (tur === 'gun.acilis') return { ton: 'warn', metin: t('kontrol.sira.acilis', { dk }) };
  if (tur === 'menu.panel') return { ton: 'warn', metin: t('kontrol.sira.menu', { dk }) };
  if (tur === 'menu.ikiz') return { ton: 'warn', metin: t('kontrol.sira.ikiz', { dk }) };
  if (tur === 'deneme.bitir') return { ton: 'warn', metin: t('kontrol.sira.deneme', { dk }) };
  return { ton: 'warn', metin: t('kontrol.sira.cevrimdisi', { saat: KOMUT_OMRU_MS / 3_600_000 }) };
}

/**
 * Hesap ekranlarının komutları (S-08): hesap sekmeleri (Ekip: personel, Roller: rol yetkileri) ve Kasa sekmesindeki Sürüm
 * kartı (KS34). Sıraya girişleri ve kasadaki sonuçları, ekranları gibi, seçili şubenin dilinden bağımsız hesabın dilinde
 * (seçilmediyse Türkçe) duyurulur; öteki işlemler ekranın dilinde
 */
export const TURKCE_DUYURULAN: ReadonlySet<GecmisTuru> = new Set<GecmisTuru>(['personel.ekle', 'personel.duzenle', 'personel.pin', 'rol.yetki', 'surum.donus', 'surum.sabit']);

/** İşlemin duyurusunun çevirisi: hesap ekranının komutu hesabın dilinde, öteki ekranın dilinde */
export const duyuruCevirisi = (tur: GecmisTuru, t: Ceviri, hesapT: Ceviri = TR): Ceviri => (TURKCE_DUYURULAN.has(tur) ? hesapT : t);

/** Denemenin sonucu uzun bir cümledir ve kart kalkmıştır: bildirimi öteki başarılardan uzun kalır */
const DENEME_SONUCU_MS = 12_000;

/**
 * Kuyruktan düşen işlemin kasadaki sonucu: bildirim ve ekran okuyucunun duyurusu (iptal ve sonucu bilinmeyen sessiz).
 * Özet ve ret iletisi çerçevesiyle aynı dilde (`dil` ekranın, `hesapDil` hesabın); `deneme.bitir` uygulanınca isteğin adı
 * yerine kasanın sonucuyla
 */
export function sonucDuyurusu(g: Pick<KontrolGecmisi, 'tur' | 'durum' | 'ozet' | 'mesaj'>, t: Ceviri = TR, hesapT: Ceviri = TR, dil: Dil = 'tr', hesapDil: Dil = 'tr'): { ton: 'ok' | 'err'; bildirim: string; duyuru: string; sure?: number } | null {
  const d = duyuruCevirisi(g.tur, t, hesapT);
  const metinDili = TURKCE_DUYURULAN.has(g.tur) ? hesapDil : dil;
  const ozet = gecmisMetni(g.ozet, metinDili);
  if (g.durum === 'reddedildi') {
    const metin = `${d('kontrol.sonuc.reddedildi', { ozet })}${g.mesaj ? `. ${gecmisMetni(g.mesaj, metinDili)}` : ''}`;
    return { ton: 'err', bildirim: metin, duyuru: metin };
  }
  if (g.tur === 'deneme.bitir' && g.durum === 'uygulandi' && g.mesaj) {
    const sonuc = gecmisMetni(g.mesaj, metinDili);
    return { ton: 'ok', bildirim: sonuc, duyuru: sonuc, sure: DENEME_SONUCU_MS };
  }
  if (g.durum === 'uygulandi') return { ton: 'ok', bildirim: d('kontrol.sonuc.kasadaUygulandi', { ozet }), duyuru: d('kontrol.sonuc.uygulandi', { ozet }) };
  return null;
}

/** Sayfanın duyuruları (KontrolPage): iki yardımcı, hesap ekranlarının işlemi hesabın dilinde olacak biçimde; `dil`: ekranın, `hesapDil`: hesabın dili */
export const hesapDuyurulari = (hesapT: Ceviri, dil: Dil = 'tr', hesapDil: Dil = 'tr') => ({
  duyuruCevirisi: (tur: GecmisTuru, t: Ceviri) => duyuruCevirisi(tur, t, hesapT),
  sonucDuyurusu: (g: Parameters<typeof sonucDuyurusu>[0], t: Ceviri) => sonucDuyurusu(g, t, hesapT, dil, hesapDil),
});

/** Son görülme: "az önce", "12 dk önce", "3 sa önce", bir günden eskisi tarih ve saat */
export function gorulmeMetni(at: number | null | undefined, simdi: number, t: Ceviri = TR, dil: Dil = 'tr'): string {
  if (at == null) return t('kontrol.gorulme.hic');
  const dk = Math.floor(Math.max(0, simdi - at) / 60_000);
  if (dk < 1) return t('kontrol.gorulme.azOnce');
  if (dk < 60) return t('kontrol.gorulme.dk', { dk });
  if (dk < 24 * 60) return t('kontrol.gorulme.sa', { sa: Math.floor(dk / 60) });
  return tarihSaat(at, dil);
}

/**
 * Kişinin son girişi (Ekip satırı). Kasa saati saat başına yuvarlar (her girişte özet değişmesin): giriş `at` ile bir
 * saat sonrası arasındadır, dakika gösterilmez
 */
export function sonGirisMetni(at: number | null, simdi: number, t: Ceviri = TR, dil: Dil = 'tr'): string {
  if (at == null) return t('personel.hicGirmedi');
  const sa = Math.floor(Math.max(0, simdi - at) / 3_600_000);
  if (sa < 1) return t('hesap.ekip.sonGiris.saatIci');
  if (sa < 24) return t('hesap.ekip.sonGiris.saat', { sa });
  return t('hesap.ekip.sonGiris.tarih', { tarih: tarihSaat(at, dil) });
}

/**
 * Açık pencerenin satırı: listenin güncel hâli (30 saniyede bir yenilenir; komuttan sonra hemen), dükkân listeden düştüyse
 * pencere açılırken alınan. Merkez'in dükkân penceresi sabitlemeyi, kurulu sürümü ve bekleyen isteği buradan okur:
 * Sürüm bölümünde seçilen sürüm "Şimdi güncelle" düğmesine ve metnine pencere kapanmadan yansır
 */
export function guncelSatir<T extends { id: string }>(satirlar: readonly T[] | undefined, acilan: T): T {
  return satirlar?.find((r) => r.id === acilan.id) ?? acilan;
}

/**
 * Bu kasanın sürüm seçimi Merkez'in dükkân penceresinde görünür mü: yalnız panelin sahibine, örnek görünümde değil, kasa
 * önceki sürüme dönüşü (GERİ1, `surum.donus`) bildiriyorsa ve kanalın listesi panelde varsa. Eski kasa (türü bildirmeyen)
 * ya da eski bulut (`surum` yok) için bölüm hiç görünmez: Merkez kasanın bilmediği şeyi göstermez
 */
export function surumBolumuGorunur(p: Pick<KontrolPaneli, 'ben' | 'demo' | 'durum' | 'surum'> | null | undefined): boolean {
  if (!p || p.ben.rol !== 'sahip' || p.demo || !p.surum) return false;
  return !!gecerliDurum(p.durum)?.turler.includes('surum.donus');
}

/** "Bu sürümde kalsın"ı kasa biliyor mu (`surum.sabit`; bu işten önceki kasa bildirmez: düğme hiç çıkmaz) */
export const kalmaDestekli = (p: Pick<KontrolPaneli, 'durum'>) => !!gecerliDurum(p.durum)?.turler.includes('surum.sabit');

/**
 * Önceki sürüme dönüşün onay penceresinde kasanın adı (GERİ1): şube adıyla ("Marina kasası (0.5.0)"); Tuzla ve Marina aynı
 * paneldeyken yanlış şube geri dönmesin. Şube adı yoksa "Bu şubenin kasası"
 */
export function donusKasaAdi(dukkan: string | null | undefined, surum: string | null | undefined, kasaVar = true, t: Ceviri = TR): string {
  const ad = dukkan?.trim() ? t('hesap.surum.kasasi', { sube: dukkan.trim() }) : t('hesap.surum.buKasa');
  return kasaVar ? `${ad} (${surum ?? t('hesap.surum.surumYok')})` : ad;
}

/**
 * Uzaktan › Menüyü düzenle'nin kaynak metinleri (DS-2, tasarım U-4): kasanın özetindeki açılış verisi siteye bağlı
 * olduğunu söylüyorsa (`laffogatoUrl`) bugünkü metinler; bağlı değilse site, uygulama ve web sözü geçmez, menü panelden
 * geliyorsa (`panel`, `karma`) panelin yeri yazılır
 */
export function uzaktanMenuMetinleri(integrations: Pick<BootstrapDTO['integrations'], 'laffogatoUrl' | 'menuKipi'>, t: Ceviri = TR): { site: boolean; kaynak: string; liste: string; bos: string; ekle: string } {
  const site = !!integrations.laffogatoUrl;
  const kip = integrations.menuKipi;
  const panel = kip === 'panel' || kip === 'karma';
  // Metinler ekranın dilinde; Türkçesi ortak yardımcıların metni (`siteUrunuDuzenlemeNotu`, `urunDuzenlemeYeri`:
  // "laffogato.net'in panelinde", "Asil yönetim panelinde (Ürünler)"; tests/uzaktan-dil-ekranlar.test.ts)
  if (site) {
    const yer = panel ? t('urunler.yer.ikisi', { site: t('urunler.yer.site'), panel: t('urunler.yer.panel') }) : t('urunler.yer.site');
    const ana = t('kontrol.menuMetni.siteKaynak', { yer });
    return {
      site,
      kaynak: panel ? t('kontrol.menuMetni.siteKaynakPanel', { ana, panel: t('urunler.yer.panel') }) : ana,
      liste: t('kontrol.menuMetni.siteListe'),
      bos: t('kontrol.menuMetni.siteBos'),
      ekle: t('kontrol.menuMetni.siteEkle'),
    };
  }
  return {
    site,
    kaynak: panel ? t('kontrol.menuMetni.kaynak', { yer: t('kontrol.menuMetni.panelYeri') }) : '',
    liste: panel ? t('kontrol.menuMetni.listePanel') : t('kontrol.menuMetni.liste'),
    bos: t('kontrol.menuMetni.bos'),
    ekle: t('kontrol.menuMetni.ekle'),
  };
}

// ─── Dalga 2: ürün görseli, şubeler yan yana, toplu değişiklik ───────────────

/** Uzaktan'ın gösterdiği ve gönderdiği görsel adresi: yalnız laffogato.net (kasanın `urun.gorsel` kuralı, shared/kontrol.ts) */
export const GORSEL_ADRESI = /^https:\/\/laffogato\.net\/[\w\-./?=&%]+$/;
export const gorselGecerli = (v: string | null | undefined): v is string => typeof v === 'string' && v.length <= 300 && GORSEL_ADRESI.test(v);

/**
 * Kasada açılmış ürüne seçilebilecek görseller: bu kasanın menüsündeki ürünlerin laffogato.net görselleri (siteden
 * gelenler dahil), adresiyle bir kez, ürün adıyla; ürünün kendi görseli hariç. Ada göre sıralı, en çok `enCok`
 */
export function gorselSecenekleri(urunler: readonly Pick<UrunSatiri, 'id' | 'ad' | 'gorsel'>[], haric: string | null, enCok = 60): { adres: string; ad: string }[] {
  const seen = new Map<string, string>();
  for (const u of urunler) {
    if (!gorselGecerli(u.gorsel) || u.gorsel === haric || seen.has(u.gorsel)) continue;
    seen.set(u.gorsel, u.ad);
  }
  return [...seen].map(([adres, ad]) => ({ adres, ad })).sort((a, b) => a.ad.localeCompare(b.ad, 'tr')).slice(0, enCok);
}

/**
 * Şubeler yan yana (dalga 2): iki kasanın ürünlerini aynı satırda eşleştiren anahtar. Siteden gelen ürün site kimliğiyle,
 * panelden gelen panelin kalem kimliğiyle; kasada açılmış ürün yalnız kendi kasasında (adı aynı olsa da eşlenmez:
 * şubeler karışmaz), anahtarı kasa ve ürün kimliği
 */
export function subeAnahtari(u: Pick<UrunSatiri, 'id' | 'extSource' | 'extId' | 'siteMenuId'>, kasa: string): string {
  const site = siteMenuIdOf(u);
  if (site) return `s:${site}`;
  if (u.extSource === 'panel' && u.extId) return `p:${u.extId}`;
  return `k:${kasa}:${u.id}`;
}

export interface YanYanaSatir {
  anahtar: string;
  ad: string;
  kategori: string;
  /** Şube (kurulum) başına ürün; o kasada yoksa yok */
  urunler: Record<string, UrunSatiri>;
}

/**
 * Şubelerin ürünleri tek listede: sıra ilk kasanınki, öteki kasada olup ilkinde olmayanlar sona (kendi sırasıyla). Ad
 * ilk bulunan kasanın adı
 */
export function yanYanaSatirlar(kasalar: readonly { kasa: string; urunler: readonly UrunSatiri[] }[]): YanYanaSatir[] {
  const out = new Map<string, YanYanaSatir>();
  for (const { kasa, urunler } of kasalar) {
    for (const u of urunler) {
      const a = subeAnahtari(u, kasa);
      const satir = out.get(a) ?? { anahtar: a, ad: u.ad, kategori: u.kategori, urunler: {} };
      if (!satir.urunler[kasa]) satir.urunler[kasa] = u;
      out.set(a, satir);
    }
  }
  return [...out.values()];
}

/**
 * Roller sekmesinin gösterdiği yetkiler. Mağazaya özel ekin yetkisi (shared/profil-ekranlari.ts `PROFIL_EK_YETKILERI`:
 * `iade.yap`, `iade.onay`) yalnız kasa onu bildiriyorsa görünür: kasa rol setlerini profiline göre süzerek gönderir ve
 * patron satırının izinleri kasanın görünür setinin tamamıdır. Kafe kasası (ve ek yetkiyi bilmeyen eski sürüm) onları
 * göndermez: ekranda satırı yok, toplamda sayılmaz, varsayılanla karşılaştırmaya ve "Varsayılana dön"e girmez
 */
export function rolYetkiGorunumu(roller: readonly KontrolRol[]) {
  const patron = roller.find((x) => x.rol === 'patron')?.izinler ?? ALL_PERMISSIONS;
  const gorunur = (p: Permission) => !PROFIL_EK_YETKILERI[p] || patron.includes(p);
  return {
    gorunur,
    toplam: ALL_PERMISSIONS.filter(gorunur).length,
    varsayilan: (rol: Role): Permission[] => ROLE_DEFAULTS[rol].filter(gorunur),
    gruplar: PERMISSION_GROUPS.map((g) => ({ ...g, permissions: g.permissions.filter(gorunur) })).filter((g) => g.permissions.length > 0),
  };
}

/** Rolün setinde bir yetkiyi açar ya da kapatır; ekranda satırı olmayan yetkiler sette aynen kalır (kasaya setin bütünü gider) */
export const yetkiCevir = (izinler: readonly Permission[], p: Permission): Permission[] => (izinler.includes(p) ? izinler.filter((x) => x !== p) : [...izinler, p]);
