/**
 * Uzaktan yönetim (docs/UZAKTAN-YONETIM.md): AsilPOS Uzaktan'ın panel uçları, kasaya giden komut kuyruğu ve panele kimin
 * gireceği. api/uzaktan.ts `kontrol/` ile başlayan istekleri buraya verir (alt çizgili dosya Vercel'de ayrı işlev olmaz);
 * kasaya teslim ve sonuç Merkez nabzında (`nabizKontrol`, api/_merkez.ts). Sözleşme shared/kontrol.ts.
 *
 * Komut: üyenin rolü (`uyeYapabilir`; patron hesabına ve rol yetkilerine yalnız sahip), kasanın son özeti (sözleşme
 * sürümü, desteklediği türler, uzaktan yönetim açık mı), `komutDogrula`, gün sonunda kasa çevrimiçi mi, kuyruk ve üye
 * başına saat sınırı. Geçen komut kasadaki adlarla özetlenir, kurulum ve üyenin rolüyle birlikte kafenin ortak
 * anahtarıyla (ASILPOS_CLOUD_SECRET) imzalanır ve kuyruğa girer: Redis'e yazabilen biri anahtarı bilmeden kasaya komut
 * sokamaz, bir şubenin komutunu başkasına taşıyamaz, rolü değiştiremez. Kasa rolü ve hedefin gerçek rolünü yeniden
 * denetler (bulutun özeti eski olabilir). Panel yalnız satırları görür; komutun verisi (şifreli PIN) ve imzası dönmez.
 *
 * Redis, kurulum kimliğiyle: `${REDIS_ONEKI}kontrol:komut:<id>` (HASH, kimlik → KomutKaydi), `…:var:<id>` (kuyrukta komut var),
 * `…:teslim:<id>` (kasaya giden son komutun anı: kasaya ulaşan komut iptal edilmez), `…:durum:<id>` (kasanın son özeti),
 * `…:ozet:<id>` (onun parmak izi), `…:gecmis:<id>` (LIST, bitmiş işlemler), `…:sayac:<id>:<saat>:<üye>`. Panel üyeleri:
 * `${REDIS_ONEKI}uye:<e-posta>` (kayıt; rol yalnız davetle gelende), `${REDIS_ONEKI}uye-davet:<e-posta>` (davet: kodun özeti, 7 gün),
 * `${REDIS_ONEKI}uyeler` (davet edilenlerin kümesi), `${REDIS_ONEKI}kontrol:uye-gecmis` (LIST, panel erişiminin geçmişi; kasaların
 * geçmişinden ayrı, yalnız sahip okur).
 */
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import {
  anahtarImzaMetni,
  DAVET_OMRU_MS,
  DAVET_ROLLERI,
  type DavetRolu,
  type DavetYaniti,
  DENEME_ESKIDI,
  DENEME_SAYI_OMRU_MS,
  type DenemeBitir,
  denemeOnizlemesiTemiz,
  durumGecerli,
  durumParmakIzi,
  fiyatIziOku,
  GECMIS_EN_COK,
  type GecmisDurumu,
  GUN_SONU_OMRU_MS,
  imzaMetni,
  KOMUT_ID_RE,
  HER_KASADAKI_TURLER,
  KOMUT_TURLERI,
  komutDogrula,
  type KomutKaydi,
  komutOzeti,
  type KomutSonucu,
  type KomutTuru,
  type GuncellemeIstegiSonucu,
  type KomutYaniti,
  KAPANIS_RE,
  KONTROL_DURUM_EN_COK,
  KONTROL_SURUM,
  type KontrolDurumu,
  type MenuIkiz,
  type GunSonu,
  ISTASYON_KASA_ESKI,
  kontrolVergisiOku,
  VERGI_KODU_KASA_ESKI,
  type PlatformIkiz,
  type UrunDuzenle,
  type KontrolGecmisi,
  type KontrolPaneli,
  type KontrolPersonel,
  type KontrolRol,
  KUYRUK_EN_COK,
  type NabizKontrolYaniti,
  type OzetAdlari,
  SAAT_PAYI_MS,
  SAATLIK_EN_COK,
  otomatikSaatGecerli,
  ozetAdi,
  sahipNedeni,
  SINYAL_BOSTA_MS,
  SINYAL_IZLEME_S,
  SINYAL_IZLENIYOR_MS,
  type SonucDurumu,
  SONUC_MESAJ_EN_COK,
  subeAdiTutar,
  UYE_ROL_ETIKET,
  type UyeGecmisiYaniti,
  type UyeRolu,
  uyeYapabilir,
  type UzaktanUye,
} from '../shared/kontrol.js';
import { ONLINE_MS } from '../shared/lisans.js';
import { paraBicimi, type ParaProfili } from '../shared/money.js';
import { type Permission, ROLE_DEFAULTS, ROLES, type Role } from '../shared/permissions.js';
import { type Dil, gecerliDil } from '../shared/dil/index.js';
import { REDIS_ONEKI } from '../shared/eski-adlar.js';
import { subeOzetParasi, subeParasi, subeTutari, TUMU } from '../shared/uzaktan-sube.js';
import { type AyarFarki, ayarFarki, ayarOzetiTemiz } from '../shared/ayar-farki.js';
import { IKIZ_ELLE_KASA_ESKI, ikizOnayNedeni, ikizOzetiTemiz } from '../shared/menu-ikiz.js';
import { donusEngeli, type SurumListesi, uzaktanSurumBilgisi } from '../shared/surum-donusu.js';
import { FIYAT_SAATLIK_EN_COK, type FiyatYaniti, fiyatIstegiDogrula, type IptalIstegi, iptalIstegiDogrula, type IptalYaniti, type KontrolMenuYaniti, panelKalemiOku, panelOkumasi, temizMetin, etkilenenSubeler } from '../shared/panel-fiyat.js';
import { menuIsaretiOku, menuSubesi } from './_menu-isareti.js';
import { PANEL_OKU_MS, PANEL_YAZ_MS, panelCagir } from './_panel-fiyat.js';
import { bekleyenKey, ikiAdimAcik, sirsiz } from './_iki-adim.js';
import { type Kapsam, kapsamda, kapsamOku, SUBE_YOK, subeListesi, UYE_SUBESIZ } from './_kapsam.js';

type Redis = (...cmd: (string | number)[]) => Promise<unknown>;

/** Oturumdaki üye: e-posta (parolalı girişte null) ve rolü; `kapsam` yalnız sınırlı üyede (göreceği dükkânlar, api/_kapsam.ts) */
export interface KontrolOturumu {
  eposta: string | null;
  rol: UyeRolu;
  kapsam?: Kapsam;
}

export interface KontrolDeps {
  redis: Redis;
  /** Gerçek oturum (üye ya da parolalı giriş) ve rolü; yoksa null (401) */
  oturum: () => Promise<KontrolOturumu | null>;
  /** Geçerli ama gerçek olmayan oturum (parolasız görünüm): 401 yerine 403 döner, uzaktan oturum düşmez */
  gorunum?: () => Promise<boolean>;
  /** Kafe bağlanmadan önceki örnek görünüm: örnek veri, işlem yok */
  demo: boolean;
  /** Örnek görünümde kasanın sürümü: güncelleme kanalının son sürümü (api/_merkez.ts demoInstalls gibi); yoksa ya da okunamazsa örnek sabiti */
  demoSurum?: () => Promise<string | null>;
  /**
   * Görünümün dükkânı: Merkez kurulum kimliği (Merkez'e bağlı olmayan eski kasa `default`). Yalnız tek kasalı kurulumda
   * hedef olur (en son veri gönderen); birden çok kasada hedef açıkça seçilmelidir (`secilen`, gövdedeki `hedef`). Sınırlı
   * üyede yalnız kümesinden, kümesi boşsa null
   */
  dukkan: () => Promise<string | null>;
  /** İstekte açıkça seçilen dükkân (`x-laf-dukkan` başlığı, görünümün seçimi; "Tümü" için TUMU); seçim yoksa null */
  secilen?: string | null;
  /** Veri gönderen dükkânlar (sürüm kaydı): ikiden çok kurulum varsa hedefsiz komut ve panel reddedilir */
  dukkanlar?: () => Promise<string[]>;
  /** Dükkânların adı (Merkez'deki ad, yoksa kasanın bildirdiği): "Tümü"nün ayar farkı listesi */
  dukkanAdlari?: (ids: string[]) => Promise<Map<string, string | null>>;
  /** Başka para birimiyle çalışan dükkânlar (sürüm kaydı, KP-11): "Tümü"nün ayar farkı onları karşılaştırmaz */
  baskaParali?: (ids: string[]) => Promise<Set<string>>;
  /** Kafenin ortak anahtarı (ASILPOS_CLOUD_SECRET): komut imzası */
  secret: string;
  /** Kasa Asistanının ortamı tam mı (api/_asistan-belirtec.ts `ortamHazir`; yalnız ortam değişkeni, Redis yok): panelde `asistan` */
  asistanHazir?: boolean;
  /**
   * Kasanın şubesine göre imza anahtarı (api/_kafe.ts kafeAnahtari): kasa özetinde şubesini söylüyorsa (`sube`, yalnız
   * şube anahtarıyla imzalarken) o şubenin kendi anahtarı, yoksa ortak anahtar. Verilmezse hep ortak anahtar
   */
  anahtar?: (sube: string | undefined) => string;
  /**
   * `anahtar`'ın önceki değerleri (anahtar değişimi, api/_kafe.ts kafeOncekiAnahtarlari; docs/07-UZAKTAN-ERISIM.md §7):
   * kasa yeni değere geçene dek açık anahtar imzası onlardan biriyle de tutar, komut kasanın imzaladığı anahtarla
   * imzalanır. Yoksa boş
   */
  onceki?: (sube: string | undefined) => readonly string[];
  /**
   * Özetin söylediği şube bu kurulumun mu (api/uzaktan.ts): dükkânın bağıyla aynı kural. Değilse özet şubesiz sayılır.
   * Yalnız `sube` taşıyan özette sorulur (ortak anahtarla çalışan kasada hiç)
   */
  subeTutar?: (sube: string, kurulum: string) => Promise<boolean>;
  /** Vercel ortamındaki sahip e-postaları (ASILPOS_UYE_EPOSTA); boşsa üyelik kapalı (parolalı ya da parolasız görünüm) */
  sahipler: string[];
  /** Üye kaydı değişti ya da silindi: oturum önbelleğinden düşsün */
  uyeDegisti?: (eposta: string) => void;
  /**
   * "Gün sonu al ve güncelle": Merkez'in "Şimdi güncelle"si (api/_merkez.ts requestUpdateNow; kanalın son derlemesiyle),
   * `komut` gün sonuna bağlı. api/uzaktan.ts verir: Merkez nabız için bu dosyayı içe aktarır, burası onu aktarmaz (döngü)
   */
  guncelleIste?: (kurulum: string, now: number, komut: string) => Promise<GuncellemeIstegiSonucu | null | undefined | void>;
  /** Bağlı gün sonu iptal edildi: o gün sonuna bağlı güncelleme isteği de geri alınır (api/_merkez.ts withdrawLinkedUpdate) */
  guncelleBirak?: (kurulum: string, komut: string) => Promise<unknown>;
  /**
   * Güncelleme kanalının sürüm listesi (GERİ1; aynı sitenin statik surumler.json'u, bellekte kısa süre): panelin "Sürüm"
   * kartı ve önceki sürüme dönüşün ön denetimi. Redis'e dokunmaz; verilmezse kart yok
   */
  surumListesi?: () => Promise<SurumListesi | null>;
  /** Asil yönetim paneline giden istek (K5-a, api/_panel-fiyat.ts; testler sahtesini verir). Verilmezse `fetch` */
  panelFetch?: typeof fetch;
  /** Ortam (panelin anahtarı ve adresi); verilmezse process.env */
  vars?: Readonly<Record<string, string | undefined>>;
  now?: () => number;
}

// ─── Sınırlar ve anahtarlar ──────────────────────────────────────────────────

/** Kasanın özeti en çok bu kadar bayt; büyüğü saklanmaz (kasa da buna sığdırır: shared/kontrol.ts) */
export const DURUM_EN_COK = KONTROL_DURUM_EN_COK;
/** Merkez nabzının gövde sınırına eklenen pay: özet ve sonuçlar */
export const NABIZ_KONTROL_PAYI = DURUM_EN_COK + 64 * 1024;
/** Bir nabızda okunan sonuç */
const SONUC_EN_COK = KUYRUK_EN_COK * 2;
/** Panel isteğinin gövdesi (şifreli PIN ~350, rol yetkileri ~700 karakter) */
const GOVDE_EN_COK = 8 * 1024;
/** Panelden davet edilen kişi (sahipler hariç) */
const UYE_EN_COK = 50;
/** Kuyruğun son payı sahibe ayrılır: yönetici kuyruğu doldurup sahibin acil işlemini (hesabı kapat) bekletemesin */
const SAHIP_PAYI = 10;
/**
 * Teslim anının payı: nabız teslim anını kuyruğu okumadan önce yazar; o arada (ya da Vercel örnekleri arasındaki saat
 * farkıyla) kuyruğa giren komut da "gitmiş" sayılır. Payın içindeki iptal 409 alır, komut bir sonraki nabızda gider
 */
const TESLIM_PAYI_MS = 2_000;

const komutKey = (id: string) => `${REDIS_ONEKI}kontrol:komut:${id}`;
const varKey = (id: string) => `${REDIS_ONEKI}kontrol:var:${id}`;
const teslimKey = (id: string) => `${REDIS_ONEKI}kontrol:teslim:${id}`;
const durumKey = (id: string) => `${REDIS_ONEKI}kontrol:durum:${id}`;
/** K1: kasanın Uzaktan yönetimi son SINYAL_IZLEME_S içinde açıldı (hızlı sorunun aralığı) */
const izleniyorKey = (id: string) => `${REDIS_ONEKI}kontrol:izleniyor:${id}`;
const ozetKey = (id: string) => `${REDIS_ONEKI}kontrol:ozet:${id}`;
const gecmisKey = (id: string) => `${REDIS_ONEKI}kontrol:gecmis:${id}`;
/** Panel erişiminin geçmişi (davet, rol, şube …): kasaya bağlı değil, işletmenin tek listesi; e-posta taşır, yalnız sahip okur */
const UYE_GECMIS_KEY = `${REDIS_ONEKI}kontrol:uye-gecmis`;
/** Saatlik sayaç üye başına: bir üye (ya da ele geçirilmiş hesabı) sınırı doldurup başkasını bekletemez */
const sayacKey = (id: string, saat: number, kim: string) => `${REDIS_ONEKI}kontrol:sayac:${id}:${saat}:${kim}`;
/**
 * Merkez kurulum kimliği ve kaydı: api/_merkez.ts ID_RE ve anahtarlarıyla aynı. O dosya nabız için bunu içe aktardığından
 * burada yeniden tanımlı (döngü olmasın); eşitliği tests/kontrol-bulut.test.ts denetler
 */
export const KURULUM_RE = /^[a-z0-9]{20,40}$/;
const merkezKeys = (id: string) => [`${REDIS_ONEKI}merkez:kurulum:${id}`, `${REDIS_ONEKI}merkez:durum:${id}`];

export const uyeKey = (eposta: string) => `${REDIS_ONEKI}uye:${eposta}`;
export const davetKey = (eposta: string) => `${REDIS_ONEKI}uye-davet:${eposta}`;
export const UYELER_KEY = `${REDIS_ONEKI}uyeler`;

// ─── Yardımcılar ─────────────────────────────────────────────────────────────

const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
/** `kural`: kodun çeşidi; arayüz iletiyi kendi dilinde ondan kurar (`hata.<kod>.<kural>`) */
const fail = (status: number, error: string, code: string, kural?: string) => json({ error, code, ...(kural ? { kural } : {}) }, status);
const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** Redis'teki JSON nesne; bozuksa ya da nesne değilse null */
function parse<T>(raw: unknown): T | null {
  if (typeof raw !== 'string') return null;
  try {
    const v = JSON.parse(raw) as unknown;
    return isRecord(v) ? (v as T) : null;
  } catch {
    return null;
  }
}

/** Ad haritası prototipsiz: `constructor` gibi bir kimlik özete işlev adı yazdırmasın */
const adHaritasi = (pairs: [string, string][]) => Object.assign(Object.create(null) as Record<string, string>, Object.fromEntries(pairs));

async function govde(req: Request): Promise<Record<string, unknown> | Response> {
  const raw = await req.text();
  if (raw.length > GOVDE_EN_COK) return fail(413, 'İstek çok büyük', 'too_large');
  try {
    const v = JSON.parse(raw) as unknown;
    if (isRecord(v)) return v;
  } catch {
    // aşağıda
  }
  return fail(400, 'İstek okunamadı', 'bad_body');
}

/**
 * Komutun imzası: HMAC-SHA256(anahtar, imzaMetni), base64url; anahtar ASILPOS_CLOUD_SECRET ya da kasa şube anahtarıyla
 * çalışıyorsa şubesininki (KontrolDeps.anahtar). Kasa aynı metinden sabit zamanlı karşılaştırır
 */
export const komutImzasi = (secret: string, k: Pick<KomutKaydi, 'id' | 'tur' | 'veri' | 'at' | 'kim' | 'kurulum' | 'rol'>) => createHmac('sha256', secret).update(imzaMetni(k)).digest('base64url');

/**
 * Kasanın imza anahtarları: önce şimdiki (şubenin ya da ortak), sonra varsa önceki değerleri (anahtar değişimi; kasa yeni
 * değere gün kapanınca geçer)
 */
function imzaAnahtarlari(deps: Pick<KontrolDeps, 'secret' | 'anahtar' | 'onceki'>, sube: string | undefined): string[] {
  const simdiki = deps.anahtar?.(sube) ?? deps.secret;
  return [...new Set([simdiki, ...(deps.onceki?.(sube) ?? []).filter((k) => k.length >= 32)])];
}

/** Özetteki kasanın imza anahtarları: özetin şubesi yalnız bu kurulumunsa sayılır (`KontrolDeps.subeTutar`) */
async function ozetAnahtarlari(deps: Pick<KontrolDeps, 'secret' | 'anahtar' | 'onceki' | 'subeTutar'>, kurulum: string, sube: string | undefined): Promise<string[]> {
  return imzaAnahtarlari(deps, sube && deps.subeTutar && !(await deps.subeTutar(sube, kurulum)) ? undefined : sube);
}

/**
 * Kasanın kullandığı anahtar: açık anahtar imzasını (`anahtarImza`) tutan ilk anahtar; hiçbiri tutmazsa null. Bulutun
 * kasaya imzaladığı komut bununla imzalanır: anahtar değişiminde kasa önceki değerle çalışırken yeni değerle imzalı komutu
 * reddederdi. Kasa yeni değere geçince özetini (imza değişti, parmak izi de) yeniden gönderir
 */
const kasaninAnahtari = (anahtarlar: string[], kurulum: string, d: Pick<KontrolDurumu, 'anahtar' | 'anahtarImza'>): string | null =>
  anahtarlar.find((k) => anahtarTutar(k, kurulum, d)) ?? null;

/** Kasanın açık anahtarı kasadan mı geldi: imzası kafenin ortak anahtarıyla ve bu kurulumla tutuyor mu (sabit zamanlı) */
export function anahtarTutar(secret: string, kurulum: string, d: Pick<KontrolDurumu, 'anahtar' | 'anahtarImza'>): boolean {
  if (!d.anahtar || typeof d.anahtarImza !== 'string') return false;
  const beklenen = Buffer.from(createHmac('sha256', secret).update(anahtarImzaMetni(kurulum, d.anahtar)).digest('base64url'));
  const gelen = Buffer.from(d.anahtarImza.replace(/=+$/, ''));
  return gelen.length === beklenen.length && timingSafeEqual(gelen, beklenen);
}

/** Panelin gördüğü satır: yalnız özet alanları (verisi ve imzası yok). `ozet`: kasanın kendi adlarıyla özeti (sonuçta) */
function satir(k: KomutKaydi, durum: GecmisDurumu = 'bekliyor', mesaj: string | null = null, bitti: number | null = null, ozet?: string): KontrolGecmisi {
  return { id: k.id, tur: k.tur, ozet: ozet || k.ozet, kim: k.kim, at: k.at, durum, mesaj, bitti };
}

const komutMu = (k: KomutKaydi | null): k is KomutKaydi =>
  !!k && typeof k.id === 'string' && typeof k.at === 'number' && typeof k.ozet === 'string' && (KOMUT_TURLERI as readonly string[]).includes(k.tur);

/** Komut kasaya gitmiş mi: son teslim anı komutun anından önce değil */
function teslimEdildi(k: Pick<KomutKaydi, 'at'>, rawTeslim: unknown): boolean {
  const teslim = Number(rawTeslim);
  return teslim > 0 && k.at <= teslim;
}

/** Kuyruktaki komutlar, eskiden yeniye */
async function kuyruk(redis: Redis, id: string): Promise<KomutKaydi[]> {
  const raw = await redis('HVALS', komutKey(id));
  return (Array.isArray(raw) ? raw : [])
    .map((r) => parse<KomutKaydi>(r))
    .filter(komutMu)
    .sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1));
}

const GECMIS_DURUMLARI: readonly string[] = ['bekliyor', 'uygulandi', 'reddedildi', 'iptal'];
function gecmisOku(raw: unknown): KontrolGecmisi[] {
  return (Array.isArray(raw) ? raw : [])
    .map((r) => parse<KontrolGecmisi>(r))
    .filter((g): g is KontrolGecmisi => !!g && typeof g.id === 'string' && typeof g.ozet === 'string' && GECMIS_DURUMLARI.includes(g.durum));
}

/**
 * Panelin kasa ucunun (O1, api/_panel-kasa.ts) bulutta yaptığı işlemin Geçmiş satırı: kim "Asil yönetim paneli", durum
 * işlemin sonucu. Kasaya komut gitmez; sahip kimin ne yaptığını Uzaktan › Geçmiş'te görür
 */
export async function panelGecmisi(redis: Redis, id: string, satir: { ozet: string; kim: string; durum: 'uygulandi' | 'reddedildi'; mesaj: string | null; at: number }): Promise<void> {
  await gecmiseYaz(redis, id, [{ id: `k_${randomBytes(18).toString('base64url')}`, tur: 'kasa.panel', ozet: satir.ozet, kim: satir.kim, at: satir.at, durum: satir.durum, mesaj: satir.mesaj, bitti: satir.at }]);
}

const gecmiseYaz = (redis: Redis, id: string, satirlar: KontrolGecmisi[]) => listeyeYaz(redis, gecmisKey(id), satirlar);
async function listeyeYaz(redis: Redis, anahtar: string, satirlar: KontrolGecmisi[]) {
  // LPUSH sondakini başa koyar: işlenme sırasıyla verilen satırlar yeniden eskiye durur
  await redis('LPUSH', anahtar, ...satirlar.map((s) => JSON.stringify(s)));
  await redis('LTRIM', anahtar, 0, GECMIS_EN_COK - 1);
}

/** Panel erişimindeki işlem (satırın cümlesi `uyeCumlesi`) */
export interface UyeIzi {
  ne: 'davet' | 'yeniKod' | 'rol' | 'subeler' | 'kalacak' | 'kalacakYok' | 'ikiAdim' | 'kaldirildi' | 'acildi';
  rol?: UyeRolu;
  /** Yalnız rol değişiminde: önceki rol */
  eski?: UyeRolu;
  /** İşlemden sonra göreceği şubeler (null hepsi); işlem şubeye dokunmadıysa yok */
  subeler?: Kapsam;
}
const uyeRolAdi = (rol: UyeRolu | undefined) => (rol ? UYE_ROL_ETIKET[rol] : '');
/** Satırın saklanan Türkçe cümlesi; İngilizce ekran onu sözlükteki `sunucu.uyeGecmis.<ne>` ile çevirir */
function uyeCumlesi(kisi: string, { ne, rol, eski }: UyeIzi): string {
  switch (ne) {
    case 'davet':
      return `Panele davet: ${kisi} (${uyeRolAdi(rol)})`;
    case 'yeniKod':
      return `Yeni davet kodu: ${kisi} (${uyeRolAdi(rol)})`;
    case 'rol':
      return `Rol değişti: ${kisi} (${uyeRolAdi(eski)} → ${uyeRolAdi(rol)})`;
    case 'subeler':
      return `Göreceği şubeler değişti: ${kisi}`;
    case 'kalacak':
      return `Sahiplikten çıkınca rolü ve şubeleri: ${kisi} (${uyeRolAdi(rol)})`;
    case 'kalacakYok':
      return `Sahiplikten çıkınca kalacağı rol kaldırıldı: ${kisi}`;
    case 'ikiAdim':
      return `İki adımlı giriş sıfırlandı: ${kisi}`;
    case 'kaldirildi':
      return `Panelden kaldırıldı: ${kisi}`;
    case 'acildi':
      return `Üyelik açıldı: ${kisi} (${uyeRolAdi(rol)})`;
  }
}

/**
 * Panel erişimindeki işlemin geçmiş satırı: ne yapıldı, kime (`kisi`), kim yaptı, ne zaman. Değişikliği yapan yazımın hemen
 * ardından, temizlik komutlarından (küme, yarım kurulum, deneme sayacı) önce yazılır: olmayan değişikliğin satırı olmaz,
 * temizlik düşerse yapılan değişiklik satırsız kalmaz. Satır yazılamazsa değişiklik yine olmuştur, yanıt başarılı kalır. Davet kodu, parola
 * ve iki adımın sırrı buraya verilmez; günlüğe de e-posta düşmez
 */
export async function uyeGecmisi(redis: Redis, now: number, kim: string, kisi: string, iz: UyeIzi): Promise<void> {
  try {
    const { subeler } = iz;
    await listeyeYaz(redis, UYE_GECMIS_KEY, [{ id: `k_${randomBytes(18).toString('base64url')}`, tur: 'uye.islem', ozet: uyeCumlesi(kisi, iz), kim, at: now, durum: 'uygulandi', mesaj: null, bitti: null, ...(subeler === undefined ? {} : { subeler }) }]);
  } catch {
    console.warn('[uzaktan erişim] geçmiş satırı yazılamadı; işlem yapıldı');
  }
}

/** Sahibin gördüğü satırlar, yeniden eskiye; bozuk satır atlanır, anlaşılmayan şube alanı düşer (ekran listeye güvenir) */
async function uyeGecmisListesi(redis: Redis): Promise<KontrolGecmisi[]> {
  return gecmisOku(await redis('LRANGE', UYE_GECMIS_KEY, 0, GECMIS_EN_COK - 1))
    .filter((g) => g.tur === 'uye.islem' && typeof g.kim === 'string' && num(g.at) != null)
    .map(({ subeler, ...g }) => (subeler === null || subeListesi(subeler) ? { ...g, subeler } : g));
}

/**
 * Kuyruk boş görüldü: işaret ve teslim anı silinir, sonra kuyruk yeniden okunur. Arada komut girdiyse (komutEkle önce
 * HSET, sonra işaret yazar) işaret geri konur: silme ile yeni komutun işareti yarışıp komut işaretsiz kalmaz. İşaret
 * yalnız teslim edilebilir komut varsa geri konur: okunamayan (bozuk ya da eski biçim) kayıt işareti sonsuza dek tutmaz
 * (yoksa hızlı soru her seferinde "var" der, kasa dakikada bir boşuna nabız atardı). Bozuk kayıt silinmez, yalnız
 * işaret tutmaz; ek okuma yalnız kuyrukta kayıt kaldıysa
 */
async function isaretTemizle(redis: Redis, id: string) {
  await redis('DEL', varKey(id), teslimKey(id));
  if (Number(await redis('HLEN', komutKey(id))) > 0 && (await kuyruk(redis, id)).length > 0) await redis('SET', varKey(id), '1');
}

/** Yalnız sözleşmenin alanları saklanır (kasa fazladan bir şey gönderse de panele gitmez) */
function alanlar<T>(o: Record<string, unknown>, keys: readonly (keyof T & string)[]): T {
  const out: Record<string, unknown> = {};
  for (const k of keys) if (o[k] !== undefined) out[k] = o[k];
  return out as T;
}
function durumTemiz(d: KontrolDurumu): KontrolDurumu {
  const kapanis = kapanisTemiz(d.kapanis);
  const gun = gunTemiz(d.gun);
  const menu = menuTemiz(d.menu);
  const ayarlar = ayarOzetiTemiz(d.ayarlar);
  const ikiz = ikizOzetiTemiz(d.ikiz);
  const deneme = d.turler.includes('deneme.bitir') ? denemeOnizlemesiTemiz(d.deneme) : undefined;
  const vergi = kontrolVergisiOku(d.vergi);
  const para = subeParasi(d.para);
  return {
    ...alanlar<KontrolDurumu>(d as unknown as Record<string, unknown>, ['v', 'at', 'acik', 'turler', 'anahtar', 'anahtarImza', 'servisModu', 'sube']),
    // UG1 (yalnız ekleme): yalnız `true` geçer
    ...(d.gunSonuIptal === true ? { gunSonuIptal: true as const } : {}),
    // K1 (yalnız ekleme): kasa hızlı komut sorusunu biliyor; yalnız `true` geçer
    ...(d.hizliKomut === true ? { hizliKomut: true as const } : {}),
    // 0.42.0 (yalnız ekleme): kasa `urun.duzenle`'nin istasyon alanını biliyor; yalnız `true` geçer
    ...(d.urunIstasyon === true ? { urunIstasyon: true as const } : {}),
    personel: (d.personel as unknown[]).filter(isRecord).map((p) => alanlar<KontrolPersonel>(p, ['id', 'ad', 'rol', 'renk', 'aktif', 'indirim', 'sonGiris'])),
    roller: (d.roller as unknown[]).filter(isRecord).map((r) => alanlar<KontrolRol>(r, ['rol', 'izinler', 'ozel', 'kisi'])),
    // KASA-24S (yalnız ekleme): eski kasa göndermez; bozuksa alan düşer (panel düğmeyi göstermez)
    ...(kapanis ? { kapanis } : {}),
    ...(gun !== undefined ? { gun } : {}),
    // GEÇ-OTO (yalnız ekleme): eski kasa göndermez; bozuksa alan düşer (Uzaktan menü kartını göstermez)
    ...(menu ? { menu } : {}),
    // TUT-1 (yalnız ekleme): yalnız listedeki ayarlar, sınırlı metin
    ...(ayarlar ? { ayarlar } : {}),
    // MARINA-İKİZ (yalnız ekleme): eski kasa ve ikizi olmayan şube göndermez; bozuksa alan düşer (kart görünmez)
    ...(ikiz ? { ikiz } : {}),
    // Denemeyi bitirmenin son önizlemesi (yalnız ekleme): yalnız türü bildiren mağaza kasasında; bozuksa alan düşer
    ...(deneme ? { deneme } : {}),
    // KS23 (yalnız ekleme): vergi görüntüsü; Türkiye kasası ve eski kasa göndermez, bozuksa alan düşer (Uzaktan ürün
    // komutunu Türkiye listesiyle ve kodsuz kurar)
    ...(vergi ? { vergi } : {}),
    // K2-04 (yalnız ekleme): para biçimi; Türkiye kasası ve eski kasa göndermez, bozuksa alan düşer (tutar bugünkü gibi)
    ...(para ? { para } : {}),
  };
}

const MENU_KIPLERI = ['site', 'karma', 'panel'] as const;
const menuKipi = (v: unknown): v is (typeof MENU_KIPLERI)[number] => typeof v === 'string' && (MENU_KIPLERI as readonly string[]).includes(v);
/** Kasanın menü kaynağı özeti: biçimi tutmazsa yok sayılır */
function menuTemiz(v: unknown): KontrolDurumu['menu'] {
  if (!isRecord(v) || !menuKipi(v.kip) || !(v.istenen === null || menuKipi(v.istenen)) || typeof v.kilit !== 'boolean') return undefined;
  // K5-a (yalnız ekleme): şube ve uygulanan işaret; biçimi tutmazsa yalnız o alan düşer
  const sube = menuSubesi(v.sube);
  const uygulanan = menuIsaretiOku(v.uygulanan);
  return { kip: v.kip, istenen: v.istenen as (typeof MENU_KIPLERI)[number] | null, kilit: v.kilit, ...(sube ? { sube } : {}), ...(uygulanan ? { uygulanan } : {}) };
}

/** Kasanın kapanış ayarı: biçimi tutmazsa yok sayılır */
function kapanisTemiz(v: unknown): KontrolDurumu['kapanis'] {
  if (!isRecord(v) || typeof v.otomatik !== 'boolean' || !otomatikSaatGecerli(v.otomatikSaat)) return undefined;
  if (v.saat !== null && (typeof v.saat !== 'string' || !KAPANIS_RE.test(v.saat))) return undefined;
  return { saat: v.saat as string | null, otomatik: v.otomatik, otomatikSaat: v.otomatikSaat };
}

/** Kasanın açık günü: null (gün kapalı) olduğu gibi; biçimi tutmazsa yok sayılır */
function gunTemiz(v: unknown): KontrolDurumu['gun'] | undefined {
  if (v === null) return null;
  if (!isRecord(v) || typeof v.id !== 'string' || v.id.length > 64 || !Number.isInteger(v.z) || !Number.isInteger(v.acilis) || (v.acilis as number) < 0) return undefined;
  const acan = typeof v.acan === 'string' ? v.acan.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, 60) || null : null;
  return { id: v.id, z: v.z as number, acilis: v.acilis as number, acan };
}

// ─── Panel üyeleri: e-posta, rol ve davet ───────────────────────────────────

/**
 * Üye kaydı (api/uzaktan.ts): parolanın özeti (scrypt), açılış anı; rol yalnız panelden davet edilende. `t`: iki adımlı
 * girişin sırrı, kafe anahtarından türeyen anahtarla şifreli (api/_iki-adim.ts; yoksa iki adım kapalı). `ts`: iki adımın son
 * sıfırlanışı (an ve kim: sahibin e-postası ya da `ortam`), Erişim'de görünür
 */
export interface UyeKaydi {
  h: string;
  at: number;
  rol?: DavetRolu;
  t?: string;
  ts?: { at: number; kim: string };
  /** Hesabın ekran dili (Hesabım ya da davet); seçilmediyse alan yok: ekran seçili şubenin kuralıyla */
  dil?: Dil;
  /** Göreceği dükkânlar (api/_kapsam.ts `kapsamOku`): alan yoksa hepsi, boş ya da bozuksa hiçbiri; sahipken etkisiz */
  subeler?: string[];
}
/** Panelden verilen davet: kodun kendisi değil özeti; kim: davet eden (e-posta ya da `parola`) */
export interface DavetKaydi {
  kod: string;
  rol: DavetRolu;
  at: number;
  kim: string;
  /** Davet edenin seçtiği ekran dili; ilk girişte üye kaydına geçer */
  dil?: Dil;
  /** Davette seçilen dükkânlar; üyelik açılınca kayda geçer. Alan yoksa hepsi */
  subeler?: string[];
}

export const EPOSTA_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
export const normalizeEposta = (v: unknown) => String(v ?? '').trim().toLowerCase();
/** Kayıtlardaki "kim": üyenin e-postası, ortak parolayla giren sahipte `parola` */
const kimOf = (ben: Pick<KontrolOturumu, 'eposta'>) => ben.eposta ?? 'parola';
export const davetRolu = (v: unknown): DavetRolu | null => (typeof v === 'string' && (DAVET_ROLLERI as readonly string[]).includes(v) ? (v as DavetRolu) : null);

/** Davet kodu büyük-küçük harf, boşluk ve tireye bakmadan karşılaştırılır (telefonda elle yazılır) */
export const normalizeDavet = (v: unknown) => String(v ?? '').toUpperCase().replace(/[\s-]+/g, '');
/** Redis'te davet kodunun özeti durur (sha256, onaltılık) */
export const davetOzeti = (kod: unknown) => createHash('sha256').update(normalizeDavet(kod)).digest('hex');

/** Redis'teki davet (JSON) geçerli mi: biçimi doğru ve süresi dolmamış (Redis'in süresine ek olarak); değilse null */
export function davetGecerli(raw: unknown, now: number): DavetKaydi | null {
  const d = typeof raw === 'string' ? parse<Record<string, unknown>>(raw) : isRecord(raw) ? raw : null;
  if (!d || !davetRolu(d.rol) || typeof d.kod !== 'string' || !/^[0-9a-f]{64}$/.test(d.kod) || num(d.at) == null) return null;
  return (d.at as number) + DAVET_OMRU_MS > now ? (d as unknown as DavetKaydi) : null;
}

/**
 * Üye ya da davet kaydı okunduğu gibi duruyorsa değişir: sahibin daraltması, üyenin kendi yazımı ve davetin kabulü aynı
 * anda gelirse biri ötekinin yazdığını eski hâliyle ezmez. Redis'te tek adımda çalışır; ilk satır betiğin adıdır
 * (tests/fake-upstash.ts onunla tanır). Süre verilmezse kayıt süresizdir
 */
export const KAYIT_BETIGI = `-- asilpos:kayit-degistir
if redis.call('GET', KEYS[1]) ~= ARGV[1] then return 0 end
if ARGV[3] then redis.call('SET', KEYS[1], ARGV[2], 'EX', tonumber(ARGV[3])) else redis.call('SET', KEYS[1], ARGV[2]) end
return 1`;
/** Davet kabulü: üyelik yalnız okunan davet duruyorsa açılır ve davet silinir (1); davet değiştiyse 0, üyelik varsa -1 */
export const DAVET_BETIGI = `-- asilpos:davet-kullan
if redis.call('EXISTS', KEYS[2]) == 1 then return -1 end
if redis.call('GET', KEYS[1]) ~= ARGV[1] then return 0 end
redis.call('SET', KEYS[2], ARGV[2])
redis.call('DEL', KEYS[1])
return 1`;
/**
 * Davet ya da yeni kod: yalnız davet ve üye kaydı okunduğu gibi duruyorsa yazılır (1), değilse dokunulmaz (0). Kayıt yoksa boş
 * metin verilir. Rolsüz eski üye kaydı (ortamdan çıkarılmış sahip) aynı adımda silinir: parolası kodla yeniden belirlenir
 */
export const DAVET_YAZ_BETIGI = `-- asilpos:davet-yaz
if (redis.call('GET', KEYS[1]) or '') ~= ARGV[1] or (redis.call('GET', KEYS[2]) or '') ~= ARGV[2] then return 0 end
redis.call('SET', KEYS[1], ARGV[3], 'EX', tonumber(ARGV[4]))
redis.call('DEL', KEYS[2])
return 1`;
/** Araya giren yazımda kayıt yeniden okunup denenir; bu kadar denemede olmazsa istek "yeniden deneyin" alır */
export const KAYIT_DENEME = 5;
export const kayitCakisti = () => fail(409, 'Kayıt bu arada değişti; yeniden deneyin', 'cakisti');

/** `eski`: kaydın okunan ham hâli. Yazıldıysa true */
export async function kayitDegistir(redis: Redis, key: string, eski: unknown, yeni: object, sureSn?: number): Promise<boolean> {
  return typeof eski === 'string' && Number(await redis('EVAL', KAYIT_BETIGI, 1, key, eski, JSON.stringify(yeni), ...(sureSn ? [sureSn] : []))) === 1;
}

/** Karışmayan harf ve rakamlar (0/O, 1/I/L yok): telefonda okunup elle yazılır */
const KOD_HARFLERI = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
/** 12 karakterlik kişisel davet kodu (~59 bit), `XXXX-XXXX-XXXX` */
export function davetKoduUret(): string {
  const out: string[] = [];
  while (out.length < 12) {
    for (const b of randomBytes(16)) {
      // Eşit dağılım: 31'in katını aşan baytlar atılır
      if (b < 248 && out.length < 12) out.push(KOD_HARFLERI[b % 31]!);
    }
  }
  return `${out.slice(0, 4).join('')}-${out.slice(4, 8).join('')}-${out.slice(8).join('')}`;
}

/** Erişim satırının iki adım alanları: açık mı, son sıfırlama (sır listeye girmez) */
function ikiAdimAlanlari(k: UyeKaydi | null): Pick<UzaktanUye, 'ikiAdim' | 'ikiAdimSifirlama'> {
  const ts = k?.ts && num(k.ts.at) != null && typeof k.ts.kim === 'string' ? { at: k.ts.at, kim: k.ts.kim.slice(0, 254) } : null;
  return { ikiAdim: ikiAdimAcik(k), ikiAdimSifirlama: ts };
}

/** Erişim satırının şubeleri: sınırsız üyede alan yok (bozuk kayıt hiçbir dükkân) */
function subeAlani(k: { subeler?: unknown }): { subeler?: string[] } {
  const kapsam = kapsamOku(k);
  return kapsam ? { subeler: [...kapsam] } : {};
}

async function uyeListesi(deps: KontrolDeps, now: number): Promise<UzaktanUye[]> {
  const sahipler = deps.sahipler;
  const kume = await deps.redis('SMEMBERS', UYELER_KEY);
  const davetliler = (Array.isArray(kume) ? kume : []).filter((e): e is string => typeof e === 'string' && EPOSTA_RE.test(e) && !sahipler.includes(e)).sort();
  const keys = [...sahipler.map(uyeKey), ...davetliler.flatMap((e) => [uyeKey(e), davetKey(e)])];
  const raws = keys.length ? (((await deps.redis('MGET', ...keys)) as unknown[] | null) ?? []) : [];
  const out: UzaktanUye[] = sahipler.map((eposta, i) => {
    const k = parse<UyeKaydi>(raws[i]);
    const cikinca = k ? davetRolu(k.rol) : null;
    return { eposta, rol: 'sahip', durum: k ? 'aktif' : 'davet', sabit: true, at: num(k?.at), davetBitis: null, ...ikiAdimAlanlari(k), ...(k && cikinca ? { cikinca: { rol: cikinca, ...subeAlani(k) } } : {}) };
  });
  const bayat: string[] = [];
  davetliler.forEach((eposta, j) => {
    const k = parse<UyeKaydi>(raws[sahipler.length + j * 2]);
    const d = davetGecerli(raws[sahipler.length + j * 2 + 1], now);
    const kayitRolu = davetRolu(k?.rol);
    if (k && kayitRolu) out.push({ eposta, rol: kayitRolu, durum: 'aktif', sabit: false, at: num(k.at), davetBitis: null, ...ikiAdimAlanlari(k), ...subeAlani(k) });
    else if (d) out.push({ eposta, rol: d.rol, durum: 'davet', sabit: false, at: d.at, davetBitis: d.at + DAVET_OMRU_MS, ...subeAlani(d), ...(gecerliDil(d.dil) ? { dil: d.dil } : {}) });
    else bayat.push(eposta);
  });
  // Süresi dolmuş davet ya da elle silinmiş kayıt kümeden de düşer
  if (bayat.length) await deps.redis('SREM', UYELER_KEY, ...bayat);
  return out;
}

/** Üye uçlarının ortak girdisi: e-posta biçimi ve ortamdaki sahip (panelden değiştirilmez) */
function uyeEpostasi(body: Record<string, unknown>, deps: KontrolDeps): string | Response {
  const eposta = normalizeEposta(body.eposta);
  if (!EPOSTA_RE.test(eposta) || eposta.length > 254) return fail(400, 'E-posta anlaşılamadı', 'bad_body', 'eposta');
  if (deps.sahipler.includes(eposta)) return fail(409, 'Bu e-posta Vercel’de sahip olarak tanımlı; panelden değiştirilmez ve kaldırılmaz', 'owner_fixed');
  return eposta;
}

/**
 * Erişim › iki adımı sıfırla (yalnız sahip): telefonunu kaybeden üyenin sırrı silinir, üye yalnız parolasıyla girer ve
 * isterse Hesabım'dan yeniden açar. Ortamdaki başka sahip için de geçer; sahip kendi iki adımını buradan sıfırlamaz (409
 * `kendisi`: Hesabım'dan kapatır ya da ortamdaki tek seferlik değerle, docs/07-UZAKTAN-ERISIM.md). İz üye kaydında durur
 * (`ts`: an ve sahibin e-postası), Erişim satırında görünür; panel erişiminin geçmişine de yazılır. Oturum düşmez
 */
async function ikiAdimSifirla(req: Request, deps: KontrolDeps, ben: KontrolOturumu, now: number): Promise<Response> {
  const body = await govde(req);
  if (body instanceof Response) return body;
  const eposta = normalizeEposta(body.eposta);
  if (!EPOSTA_RE.test(eposta) || eposta.length > 254) return fail(400, 'E-posta anlaşılamadı', 'bad_body', 'eposta');
  if (ben.eposta && eposta === ben.eposta) return fail(409, 'Kendi iki adımlı girişinizi Hesabım’dan kapatırsınız', 'kendisi');
  for (let i = 0; i < KAYIT_DENEME; i++) {
    const raw = await deps.redis('GET', uyeKey(eposta));
    const kayit = parse<UyeKaydi>(raw);
    if (!kayit || (!deps.sahipler.includes(eposta) && !davetRolu(kayit.rol))) return fail(404, 'Bu e-posta panelde yok', 'not_found', 'uye');
    if (!ikiAdimAcik(kayit)) return fail(409, 'Bu kişinin iki adımlı girişi zaten kapalı', 'iki_adim_kapali');
    // Bu arada kaldırıldıysa yeniden açılmaz; yarım kalmış kurulum da düşer
    if (!(await kayitDegistir(deps.redis, uyeKey(eposta), raw, sirsiz(kayit, { at: now, kim: kimOf(ben) })))) continue;
    deps.uyeDegisti?.(eposta);
    await uyeGecmisi(deps.redis, now, kimOf(ben), eposta, { ne: 'ikiAdim' });
    await deps.redis('DEL', bekleyenKey(eposta));
    return json({ ok: true });
  }
  return kayitCakisti();
}

const SUBE_SORULUR = 'Göreceği şubeleri seçin: bütün şubeler ya da seçili şubeler (seçim görünmüyorsa sayfayı yenileyin)';

/** İstekteki şube seçimi: null bütün şubeler, dizi yalnız onlar. Seçim açıkça gelir: alan yoksa ya da bozuksa null döner (400) */
function subeSecimi(v: unknown): { subeler?: string[] } | null {
  if (v === null) return {};
  const liste = subeListesi(v);
  return liste ? { subeler: liste } : null;
}

/** Aynı şubeler mi: sıra önemsiz, null bütün şubeler */
const ayniKapsam = (a: Kapsam, b: Kapsam) => (a && b ? a.length === b.length && a.every((id) => b.includes(id)) : a === b);

/**
 * Panele eklenmiş kişinin kaydını (üye ya da bekleyen davet) değiştirir. Davetin süresi uzamaz: kalan süreyle yazılır.
 * Kişi tam o sırada daveti kabul ederse değişiklik yeni üyeliğe işlenir; bu arada kaldırıldıysa 404. `iz`: değişen kaydın
 * geçmiş satırı; istek kayıttakini yeniden seçtiyse null (yanıt başarılı, satır yok)
 */
async function kisiyiDegistir(
  deps: KontrolDeps,
  ben: KontrolOturumu,
  eposta: string,
  now: number,
  degistir: <K extends UyeKaydi | DavetKaydi>(k: K) => object,
  iz: (eski: UyeKaydi | DavetKaydi) => UyeIzi | null,
): Promise<Response> {
  const bitti = async (eski: UyeKaydi | DavetKaydi) => {
    const satiri = iz(eski);
    if (satiri) await uyeGecmisi(deps.redis, now, kimOf(ben), eposta, satiri);
    return json({ ok: true });
  };
  for (let i = 0; i < KAYIT_DENEME; i++) {
    const [rawUye, rawDavet] = ((await deps.redis('MGET', uyeKey(eposta), davetKey(eposta))) as unknown[] | null) ?? [];
    const kayit = parse<UyeKaydi>(rawUye);
    if (kayit && davetRolu(kayit.rol)) {
      if (!(await kayitDegistir(deps.redis, uyeKey(eposta), rawUye, degistir(kayit)))) continue;
      deps.uyeDegisti?.(eposta);
      return bitti(kayit);
    }
    const davet = davetGecerli(rawDavet, now);
    if (!davet) return fail(404, 'Bu e-posta panelde yok', 'not_found', 'uye');
    if (await kayitDegistir(deps.redis, davetKey(eposta), rawDavet, degistir(davet), Math.max(1, Math.ceil((davet.at + DAVET_OMRU_MS - now) / 1000)))) return bitti(davet);
  }
  return kayitCakisti();
}

/**
 * Erişim › üyenin göreceği şubeler (yalnız sahip; `UyeSubeIstegi`). Kayıt her istekte taze okunduğundan daraltma bir sonraki
 * istekte geçerlidir, oturum düşmez. Bekleyen davette davetin kaydına yazılır, süresi uzamaz. Ortamdaki sahipte sınır
 * sahipken etkisizdir: kişi ortamdan çıkarıldığı an yazılan rol ve şubelerle üye olur (davet edilenlerin kümesine de
 * şimdiden girer, Erişim'de görünsün); yazılmadıysa rolsüz kalır ve giremez
 */
async function uyeSubeleri(req: Request, deps: KontrolDeps, ben: KontrolOturumu, now: number): Promise<Response> {
  const body = await govde(req);
  if (body instanceof Response) return body;
  const eposta = normalizeEposta(body.eposta);
  if (!EPOSTA_RE.test(eposta) || eposta.length > 254) return fail(400, 'E-posta anlaşılamadı', 'bad_body', 'eposta');
  const secim = subeSecimi(body.subeler);
  if (!secim) return fail(400, SUBE_SORULUR, 'sube_sorulur');
  const yeni = kapsamOku(secim);
  if (!deps.sahipler.includes(eposta))
    return kisiyiDegistir(deps, ben, eposta, now, ({ subeler: _subeler, ...kalan }) => ({ ...kalan, ...secim }), (eski) => (ayniKapsam(kapsamOku(eski), yeni) ? null : { ne: 'subeler', subeler: yeni }));

  const rol = davetRolu(body.rol);
  if (!rol && body.rol !== null) return fail(400, 'Sahiplikten çıkınca kalacağı rolü seçin', 'bad_body', 'kalacakRol');
  for (let i = 0; i < KAYIT_DENEME; i++) {
    const raw = await deps.redis('GET', uyeKey(eposta));
    const kayit = parse<UyeKaydi>(raw);
    if (!kayit) return fail(409, 'Bu kişi henüz giriş yapmamış; şubeleri üyeliğini açınca seçilir', 'uye_yok');
    const { rol: _rol, subeler: _subeler, ...kalan } = kayit;
    if (!(await kayitDegistir(deps.redis, uyeKey(eposta), raw, rol ? { ...kalan, rol, ...secim } : kalan))) continue;
    deps.uyeDegisti?.(eposta);
    const eskiRol = davetRolu(kayit.rol);
    if (rol !== eskiRol || (rol && !ayniKapsam(kapsamOku(kayit), yeni))) await uyeGecmisi(deps.redis, now, kimOf(ben), eposta, rol ? { ne: 'kalacak', rol, subeler: yeni } : { ne: 'kalacakYok' });
    await deps.redis(rol ? 'SADD' : 'SREM', UYELER_KEY, eposta);
    return json({ ok: true });
  }
  return kayitCakisti();
}

async function uyeIslemi(yol: string, req: Request, deps: KontrolDeps, ben: KontrolOturumu, now: number): Promise<Response> {
  if (yol === 'uye-iki-adim') return ikiAdimSifirla(req, deps, ben, now);
  if (yol === 'uye-sube') return uyeSubeleri(req, deps, ben, now);
  const body = await govde(req);
  if (body instanceof Response) return body;
  const eposta = uyeEpostasi(body, deps);
  if (eposta instanceof Response) return eposta;

  if (yol === 'uye-sil') {
    // Kayıt silinir: oturum en geç önbellek süresinde (bir dakika) düşer; yeniden davette parolasını baştan belirler
    const silinen = Number(await deps.redis('DEL', uyeKey(eposta), davetKey(eposta)));
    deps.uyeDegisti?.(eposta);
    // Satırı kaydı silen istek yazar: panelde olmayanı (ya da başka sahibin o anda kaldırdığını) kaldırmak başarılı ama satırsız
    if (silinen > 0) await uyeGecmisi(deps.redis, now, kimOf(ben), eposta, { ne: 'kaldirildi' });
    await deps.redis('SREM', UYELER_KEY, eposta);
    return json({ ok: true });
  }

  const rol = davetRolu(body.rol);
  if (!rol) return fail(400, 'Rol anlaşılamadı', 'bad_body');
  // Rol kayıttan okunur: oturum düşmez, yeni rol sonraki istekte geçer
  if (yol === 'uye-rol') return kisiyiDegistir(deps, ben, eposta, now, (k) => ({ ...k, rol }), ({ rol: eski }) => (eski === rol ? null : { ne: 'rol', rol, eski }));
  // Ekran dili yalnız davette ve isteğe bağlı: seçilmezse kayıtta alan yok; açıkça null önceki davetin dilini kaldırır
  const dil = yol === 'uye' ? body.dil : undefined;
  if (dil != null && !gecerliDil(dil)) return fail(400, 'Dil anlaşılamadı', 'bad_body');
  // Davet yalnız üyelik açıkken: üye girişi ortamdaki sahip e-postasıyla açılır
  if (!deps.sahipler.length) return fail(409, 'Panele kişi eklemek için önce Vercel’de sahip e-postasını (ASILPOS_UYE_EPOSTA) tanımlayın', 'member_mode_off');
  // Davette şubeler açıkça seçilir: söylenmeyen seçim "hepsi" sayılmaz
  const secim = subeSecimi(body.subeler);
  if (!secim) return fail(400, SUBE_SORULUR, 'sube_sorulur');
  for (let i = 0; i < KAYIT_DENEME; i++) {
    const [rawUye, rawDavet] = ((await deps.redis('MGET', uyeKey(eposta), davetKey(eposta))) as unknown[] | null) ?? [];
    const kayit = parse<UyeKaydi>(rawUye);
    const davet = davetGecerli(rawDavet, now);

    if (kayit && davetRolu(kayit.rol)) return fail(409, 'Bu e-posta zaten panelde; rolünü değiştirebilir ya da kaldırabilirsiniz', 'member_exists', 'panel');
    if (!davet && Number(await deps.redis('SCARD', UYELER_KEY)) >= UYE_EN_COK) return fail(409, `Panele en çok ${UYE_EN_COK} kişi eklenebilir; önce kullanılmayanları kaldırın`, 'too_many');
    const kod = davetKoduUret();
    // Yeni kod dilden söz etmeden istendiyse önceki davetin dili kalır
    const davetDili = dil === undefined ? (gecerliDil(davet?.dil) ? davet.dil : undefined) : dil;
    const yeni: DavetKaydi = { kod: davetOzeti(kod), rol, at: now, kim: kimOf(ben), ...secim, ...(davetDili ? { dil: davetDili } : {}) };
    // Yeniden davet eskisinin yerine geçer: önceki kod geçersiz olur. Kişi o arada üyeliğini açtıysa ya da başka sahip davet
    // ettiyse yeniden okunur: kullanılamayacak kod verilmez, satır da olanı söyler
    if (Number(await deps.redis('EVAL', DAVET_YAZ_BETIGI, 2, davetKey(eposta), uyeKey(eposta), String(rawDavet ?? ''), String(rawUye ?? ''), JSON.stringify(yeni), Math.ceil(DAVET_OMRU_MS / 1000))) !== 1) continue;
    deps.uyeDegisti?.(eposta);
    await uyeGecmisi(deps.redis, now, kimOf(ben), eposta, { ne: davet ? 'yeniKod' : 'davet', rol, subeler: kapsamOku(secim) });
    await deps.redis('SADD', UYELER_KEY, eposta);
    return json({ ok: true, kod, bitis: now + DAVET_OMRU_MS } satisfies DavetYaniti);
  }
  return kayitCakisti();
}

// ─── Hedef kasa ──────────────────────────────────────────────────────────────

const SUBE_SECILMELI = 'Tümü seçiliyken kasaya işlem gönderilmez: işlemin hangi şubenin kasasına gideceğini seçin';

/**
 * Komutun ve panelin kasası (güvenlik incelemesi, 29 Kasım 2026: Tuzla Köşk canlıya geçti, iki kasa aynı ortak anahtarla
 * itiyor). Eskiden seçim yoksa görünümün dükkânı, yani EN SON VERİ GÖNDEREN kasa hedefti: sahip Marina'nın panelini
 * görürken Köşk o arada itince "Gün sonu al" Köşk'e giderdi. Kural:
 * - "Tümü" seçiliyken hedef yok (409 `sube_secilmeli`).
 * - Gövdedeki `hedef` (panelin gösterdiği kasa) ve başlıktaki seçim birlikte geldiyse aynı olmalı (409 `hedef_uyusmuyor`:
 *   sahip başka sekmede ya da tam o anda şubeyi değiştirdi).
 * - Açık seçim yoksa eski yol (en son veri gönderen) yalnız tek kasalı kurulumda; iki ve daha çok kurulum veri
 *   gönderiyorsa 409 `hedef_gerekli` (eski arayüz seçici "Son veri gelen"de kalmışsa da).
 * - Sınırlı üyenin (api/_kapsam.ts) kümesinde olmayan hedef yok sayılır (404 `sube_yok`).
 * Kasa da yalnız kendi kurulumuna imzalı komutu uygular (server/sync/kontrol.ts): bir komut iki kasaya birden gidemez.
 */
async function hedefKasa(deps: KontrolDeps, ben: KontrolOturumu, govdeHedefi: unknown): Promise<string | Response> {
  const secilen = deps.secilen ?? null;
  const hedef = govdeHedefi === undefined || govdeHedefi === null ? null : typeof govdeHedefi === 'string' ? govdeHedefi : '';
  if (secilen === TUMU || hedef === TUMU) return fail(409, SUBE_SECILMELI, 'sube_secilmeli');
  if (hedef !== null && !KURULUM_RE.test(hedef)) return fail(400, 'İşlemin gideceği kasa anlaşılamadı', 'bad_body');
  const acik = hedef ?? secilen;
  if (acik && !kapsamda(ben.kapsam, acik)) return json(SUBE_YOK, 404);
  if (hedef && secilen && hedef !== secilen) return fail(409, 'Seçili şube değişti: ekran yenilendi, işlemi yeniden gönderin', 'hedef_uyusmuyor');
  if (acik) return acik;
  const kurulumlar = ((await deps.dukkanlar?.()) ?? []).filter((id) => KURULUM_RE.test(id));
  if (kurulumlar.length > 1) return fail(409, 'Birden çok şubenin kasası bağlı: sayfayı yenileyin, sonra üstteki şeritten işlemin gideceği şubeyi seçin', 'hedef_gerekli');
  return (await deps.dukkan()) ?? json(UYE_SUBESIZ, 404);
}

// ─── Komutlar ────────────────────────────────────────────────────────────────

/**
 * Özetinde ürün ya da seçeneğin adını taşıyan komutlar: ad istekten gelir (doğrulanmaz, yalnız bekleyen satırın metni);
 * arayüz bekleyen satırı bu adla eşler (src/pages/kontrol/yardimci.ts)
 */
const ADLI_TURLER: ReadonlySet<KomutTuru> = new Set<KomutTuru>(['urun.satis', 'urun.gorunum', 'urun.gorsel', 'urun.duzenle', 'urun.kaldir', 'secenek.satis', 'platform.ikiz']);

async function komutEkle(req: Request, deps: KontrolDeps, ben: KontrolOturumu, now: number): Promise<Response> {
  if (ben.rol === 'izleyici') return fail(403, 'Yalnız görme yetkiniz var; değişiklik yapamazsınız', 'remote_readonly');
  const body = await govde(req);
  if (body instanceof Response) return body;
  const tur = typeof body.tur === 'string' && (KOMUT_TURLERI as readonly string[]).includes(body.tur) ? (body.tur as KomutKaydi['tur']) : null;
  if (!tur) return fail(400, 'Bilinmeyen işlem', 'bad_body');
  const id = await hedefKasa(deps, ben, body.hedef);
  if (id instanceof Response) return id;
  if (!KURULUM_RE.test(id)) return fail(409, 'Kasa Merkez’e bağlı değil', 'not_connected');

  // Kasanın son özeti: sürüm, desteklediği türler ve uzaktan yönetim açık mı
  const durum = parse<unknown>(await deps.redis('GET', durumKey(id)));
  if (durumGecerli(durum) && durum.v > KONTROL_SURUM) return fail(409, 'AsilPOS Uzaktan bu kasa sürümünü henüz tanımıyor; site güncellenince yeniden deneyin', 'bulut_eski');
  if (!durumGecerli(durum) || !durum.turler.includes(tur)) return fail(409, 'Kasa güncel değil: önce Merkez’den güncelleme gönderin', 'kasa_eski');
  if (!durum.acik) return fail(409, 'Kasada uzaktan yönetim kapalı (kasada Yönetim › Ağ ve uzaktan erişim)', 'kontrol_kapali');

  // Ürün komutunun oranları ve kodları kasanın vergi görüntüsünden (KS23, KP-11/5; yalnız profilinde vergi bölümü olan kasa
  // bildirir); görüntü yoksa Türkiye listesi, kod yok (bugünkü doğrulama, Türkiye kasasına giden veri ve imza aynı). Kodlu
  // komut görüntüsüz kasaya kuyruğa girmez: eski kasanın doğrulaması kodu düşürür, imza tutmaz, uygulanmaz
  const vergi = kontrolVergisiOku(durum.vergi);
  if ((tur === 'urun.ekle' || tur === 'urun.duzenle') && isRecord(body.veri) && body.veri.kod !== undefined && !vergi) return fail(409, VERGI_KODU_KASA_ESKI, 'kasa_eski');
  const d = komutDogrula(tur, body.veri, vergi);
  // Sözlükte karşılığı olan ret (kodsuz oranı birden çok kod paylaşıyor) kendi koduyla ve değerleriyle; öteki retler bugünkü gibi
  if (!d.ok) return d.hataKodu ? json({ error: d.hata, code: d.hataKodu, ...(d.degerler ? { degerler: d.degerler } : {}) }, 400) : fail(400, d.hata, 'bad_body');
  // İstasyonlu düzenleme yalnız `urunIstasyon` bildiren kasaya: eski kasanın doğrulaması alanı düşürür, imza tutmaz; kuyruğa girmez
  if (d.tur === 'urun.duzenle' && (d.veri as UrunDuzenle).istasyon !== undefined && durum.urunIstasyon !== true) return fail(409, ISTASYON_KASA_ESKI, 'kasa_eski');
  const veri = d.veri as { id?: string; rol?: Role };

  // Rol kapısı: düzenleme ve PIN'de hedefin kasadaki rolü, eklemede ve rol değişiminde yeni rol
  const kisi = new Map((durum.personel as unknown[]).filter(isRecord).map((p): [string, KontrolPersonel] => [String(p.id), p as unknown as KontrolPersonel]));
  const hedef = d.tur === 'personel.duzenle' || d.tur === 'personel.pin' ? kisi.get(veri.id ?? '') : undefined;
  if ((d.tur === 'personel.duzenle' || d.tur === 'personel.pin') && !hedef && ben.rol !== 'sahip') {
    return fail(409, 'Bu personel kasanın son özetinde yok; özet güncellenince yeniden deneyin', 'unknown_target');
  }
  const hedefRoller = d.tur === 'personel.ekle' ? [veri.rol] : d.tur.startsWith('personel.') ? [hedef?.rol, veri.rol] : [];
  if (!uyeYapabilir(ben.rol, d.tur, hedefRoller, d.veri)) {
    return fail(403, sahipNedeni(d.tur), 'not_allowed', 'islem');
  }
  // Gün sonu yalnız kasa bağlıyken (son nabız Merkez'in "çevrimiçi" süresinde): çevrimdışı kasanın kuyruğunda bekleyen
  // istek saatler sonra o arada açılan günü kapatırdı. Kasa da eski ya da günü değişmiş isteği reddeder (inceleme, 23 Kas
  // 2026)
  if (d.tur === 'gun.sonu' || d.tur === 'surum.donus' || d.tur === 'gun.acilis' || d.tur === 'surum.sabit' || d.tur === 'menu.panel' || d.tur === 'menu.ikiz' || d.tur === 'deneme.bitir') {
    const [rawKurulum, rawNabiz] = ((await deps.redis('MGET', ...merkezKeys(id))) as unknown[] | null) ?? [];
    const son = kasaBilgisi(rawKurulum, rawNabiz)?.sonGorulme ?? null;
    if (d.tur === 'gun.sonu' && (son == null || now - son > ONLINE_MS)) return fail(409, 'Kasa şu an çevrimdışı: gün sonu yalnız kasa bağlıyken uzaktan alınır. Kasa yeniden bağlanınca deneyin', 'kasa_cevrimdisi');
    // UG1: açık adisyonların iptali yalnız bunu bildiren kasaya (eski kasa alanı bilmez; imzası tutmaz, nedeni karışırdı)
    if (d.tur === 'gun.sonu' && (d.veri as GunSonu).acik && durum.gunSonuIptal !== true) return fail(409, 'Kasa güncel değil: açık adisyonların uzaktan iptali için önce Merkez’den güncelleme gönderin', 'kasa_eski');
    // Açılış nakdi düzeltmesi (KASA-24S) de yalnız kasa bağlıyken ve kasanın son özetinde gün açıkken (kasa yeniden denetler)
    if (d.tur === 'gun.acilis') {
      if (son == null || now - son > ONLINE_MS) return fail(409, 'Kasa şu an çevrimdışı: açılış nakdi yalnız kasa bağlıyken düzeltilir. Kasa yeniden bağlanınca deneyin', 'kasa_cevrimdisi');
      if (durum.gun === null) return fail(409, 'Kasada gün kapalı; açılış nakdi yalnız açık günde düzeltilir', 'day_closed', 'acilisGunYok');
    }
    // Menünün panelden alınması (GEÇ-OTO): yalnız kasa bağlıyken ve kasanın son özetinde geçiş dönemindeyken (kasa önkoşulları
    // yeniden denetler: panel istiyor, gün kapalı, engel yok, yedek)
    if (d.tur === 'menu.panel') {
      if (son == null || now - son > ONLINE_MS) return fail(409, 'Kasa şu an çevrimdışı: menünün panelden alınması yalnız kasa bağlıyken istenir. Kasa yeniden bağlanınca deneyin', 'kasa_cevrimdisi');
      if (durum.menu && durum.menu.kip !== 'karma') return fail(409, 'Kasa geçiş döneminde değil: menünün panelden alınması yalnız geçiş döneminde istenir', 'karma_degil');
    }
    // Yerel ikizler (MARINA-İKİZ): yalnız kasa bağlıyken; uygulama ayrıca kasanın son özetinde gün kapalıyken (kasa yeniden
    // denetler: gün, kuru çalıştırmanın listesi, yedek)
    if (d.tur === 'menu.ikiz') {
      if (son == null || now - son > ONLINE_MS) return fail(409, 'Kasa şu an çevrimdışı: yerel ikiz işlemi yalnız kasa bağlıyken istenir. Kasa yeniden bağlanınca deneyin', 'kasa_cevrimdisi');
      const ikizIstek = d.veri as MenuIkiz;
      if (ikizIstek.islem === 'uygula' && durum.gun) return fail(409, 'Kasada gün açık: yerel ikizler yalnız gün kapalıyken değiştirilir', 'day_open', 'var');
      // Bekleyen kendiliğinden uygulama onayı varken elle uygulanmaz (kasa da reddeder; onay silinmez). Eski kasada da:
      // bu kapı yetenek kapısından önce; metin onayı geri çekmeyi önermez, kasa eskiyse onu da söyler
      const kasaEski = durum.ikiz?.elleNotsuz !== true;
      if (ikizIstek.islem === 'uygula' && durum.ikiz?.oto?.onay) return fail(409, ikizOnayNedeni(kasaEski), 'oto_bekliyor');
      // Onay kuyrukta, kasaya gidiyorsa da: kasa onu alıp yeni özetini bildirene dek (bir nabız) özette görünmez. Kuyruk
      // eskiden yeniye işlenir; eski kasa önce onayı kaydeder, sonra elle uygulamada onayı düşürüp bütün satırları yazardı
      if (ikizIstek.islem === 'uygula' && (await kuyruk(deps.redis, id)).some((k) => k.tur === 'menu.ikiz' && (k.veri as MenuIkiz).islem === 'oto')) {
        return fail(409, `Onay kasaya gidiyor. ${ikizOnayNedeni(kasaEski)}`, 'oto_bekliyor');
      }
      // Elle uygulama yalnız notsuz kesin satırları yazdığını bildiren kasaya (0.33.1, `ikiz.elleNotsuz`): eski kasa dikkat
      // notlu, elle eşlenen, kaldırma ve temizlik satırlarını da yazardı, Uzaktan'ın sözü tutmazdı. Kuyruğa girmez
      if (ikizIstek.islem === 'uygula' && kasaEski) return fail(409, IKIZ_ELLE_KASA_ESKI, 'kasa_eski');
      // Elle uygulama onay penceresinde görülen satırlarla gider (`secilen`): kasa yalnız onların o an hâlâ notsuz kesin
      // olanlarını yazar. Alanı bilmeyen (0.33.1'den eski) kasanın doğrulaması onu düşürür, imza tutmaz, uygulanmaz: özet
      // sürüm geri alındıktan sonra bir nabız eski kalsa da eski kasa elle uygulamayı yazamaz
      if (ikizIstek.islem === 'uygula' && !ikizIstek.secilen?.length) {
        return fail(400, 'Uygulanacak satırlar gelmedi: sayfayı yenileyip listeye yeniden bakın', 'bad_body', 'satirlar');
      }
      // Görülen liste kasanın son özetindeki listeyle aynı olmalı (kasa da son kuru çalıştırmasıyla karşılaştırır)
      if (ikizIstek.islem === 'uygula' && ikizIstek.iz && durum.ikiz?.plan && durum.ikiz.plan.iz !== ikizIstek.iz) {
        return fail(409, 'Kasadaki ikiz listesi değişti; yeni listeye bakıp yeniden uygulayın', 'plan_changed');
      }
      // Kendiliğinden uygulama onayı (İKİZ-OTO): yalnız bunu bildiren kasaya (eski kasa `oto`yu bilmez, reddederdi) ve
      // görülen liste kasanın son özetindekiyse. Gün açıkken de verilir: kasa gün kapalı olduğu ilk anda uygular
      if ((ikizIstek.islem === 'oto' || ikizIstek.islem === 'oto-iptal') && !durum.ikiz?.oto) {
        return fail(409, 'Kasa güncel değil: kendiliğinden uygulama için önce Merkez’den güncelleme gönderin', 'kasa_eski');
      }
      if (ikizIstek.islem === 'oto' && durum.ikiz?.plan?.iz !== ikizIstek.iz) {
        return fail(409, 'Kasadaki ikiz listesi değişti; yeni listeye bakıp yeniden onay verin', 'plan_changed');
      }
    }
    // Mağazanın denemesini bitirme: yalnız kasa bağlıyken; bitirme ayrıca gün kapalıyken, kasanın son özetindeki taze
    // sayılarla ve şubenin adı yazılarak. Kasa hepsini yeniden denetler ve sayıları yeniden hesaplar
    if (d.tur === 'deneme.bitir') {
      if (son == null || now - son > ONLINE_MS) return fail(409, 'Kasa şu an çevrimdışı: deneme yalnız kasa bağlıyken uzaktan bitirilir. Kasa yeniden bağlanınca deneyin', 'kasa_cevrimdisi');
      const v = d.veri as DenemeBitir;
      if (v.islem === 'bitir') {
        if (durum.gun) return fail(409, 'Kasada gün açık: önce Kasa sekmesindeki gün sonu kartından gün sonunu alın, sonra sayıları yeniden getirin', 'day_open', 'deneme');
        const o = durum.deneme;
        if (!o?.sayilar || now - o.at > DENEME_SAYI_OMRU_MS + SAAT_PAYI_MS) return fail(409, 'Sayılar eski ya da hiç getirilmedi. Hiçbir şey silinmedi. Sayıları yeniden getirip bakın.', 'sayilar_eski');
        if (o.sayilar.iz !== v.iz) return fail(409, 'Kasadaki sayılar önizlemeden sonra değişti. Hiçbir şey silinmedi. Önizlemeyi yenileyip yeniden bakın.', 'sayilar_degisti');
        if (o.sayilar.gorulmeli && !v.gordum) return fail(409, "Rafta sayılması gereken ürünler var. Hiçbir şey silinmedi. Önce listeye bakıp Listeyi gördüm'ü işaretleyin.", 'liste_gorulmedi');
        if (!subeAdiTutar(v.onay, o.sube)) return fail(409, 'Yazdığınız ad şubenin adıyla aynı değil. Hiçbir şey silinmedi.', 'sube_adi_tutmadi');
      }
    }
    // Önceki sürüme dönüş (GERİ1): yalnız kasa bağlıyken ve kasanın son nabzına göre denetimler geçiyorsa (kasa yeniden
    // denetler; burada reddetmek sahibi beklemeden bilgilendirir)
    if (d.tur === 'surum.donus') {
      if (son == null || now - son > ONLINE_MS) return fail(409, 'Kasa şu an çevrimdışı: önceki sürüme dönüş yalnız kasa bağlıyken istenir. Kasa yeniden bağlanınca deneyin', 'kasa_cevrimdisi');
      const kayit = { ...(parse<Record<string, unknown>>(rawKurulum) ?? {}), ...(parse<Record<string, unknown>>(rawNabiz) ?? {}) };
      const bilgi = uzaktanSurumBilgisi((await deps.surumListesi?.().catch(() => null)) ?? null, kayit);
      if (bilgi.hata) return fail(503, `${bilgi.hata}; biraz sonra yeniden deneyin`, 'no_release');
      const hedef = bilgi.surumler.find((x) => x.build === (d.veri as { build: number }).build);
      if (!hedef) return fail(409, 'Bu sürüm güncelleme kanalının listesinde yok (son 10 sürüm tutulur)', 'not_found', 'surum');
      const engel = donusEngeli(hedef.denetimler);
      if (engel) return fail(409, engel, 'donus_engeli');
    }
    // "Bu sürümde kalsın" (GERİ1): dönüşle aynı kapı (kasa bağlıyken, kanalın listesinde); eski sürüme bu yoldan inilmez,
    // menünün kaynağını bilmeyen yeni sürüm sabitlenmez (kasa yeniden denetler)
    if (d.tur === 'surum.sabit') {
      if (son == null || now - son > ONLINE_MS) return fail(409, 'Kasa şu an çevrimdışı: sürüm seçimi yalnız kasa bağlıyken yapılır. Kasa yeniden bağlanınca deneyin', 'kasa_cevrimdisi');
      const kayit = { ...(parse<Record<string, unknown>>(rawKurulum) ?? {}), ...(parse<Record<string, unknown>>(rawNabiz) ?? {}) };
      const bilgi = uzaktanSurumBilgisi((await deps.surumListesi?.().catch(() => null)) ?? null, kayit);
      if (bilgi.hata) return fail(503, `${bilgi.hata}; biraz sonra yeniden deneyin`, 'no_release');
      const hedef = bilgi.surumler.find((x) => x.build === (d.veri as { build: number }).build);
      if (!hedef) return fail(409, 'Bu sürüm güncelleme kanalının listesinde yok (son 10 sürüm tutulur)', 'not_found', 'surum');
      if (hedef.kalEngel) return fail(409, hedef.kalEngel, 'sabit_engeli');
    }
  }

  // Kuyruğun son payı sahibin: yönetici kuyruğu doldurup sahibin acil işlemini bekletemez
  const kuyrukSiniri = ben.rol === 'sahip' ? KUYRUK_EN_COK : KUYRUK_EN_COK - SAHIP_PAYI;
  if (Number(await deps.redis('HLEN', komutKey(id))) >= kuyrukSiniri) return fail(429, 'Kasaya giden kuyrukta çok işlem bekliyor; kasa bağlanınca yeniden deneyin', 'queue_full');
  const kim = kimOf(ben);
  const saat = Math.floor(now / 3600_000);
  const sayac = Number(await deps.redis('INCR', sayacKey(id, saat, kim)));
  if (sayac === 1) await deps.redis('EXPIRE', sayacKey(id, saat, kim), 7200);
  if (sayac > SAATLIK_EN_COK) return fail(429, 'Bu saat içinde çok işlem gönderildi; biraz sonra yeniden deneyin', 'rate_limited', 'saat');

  // Özet kasadaki adlarla; ürün ya da seçeneğin adı istekten (yalnız bekleyen satırın metni için: doğrulanmaz, kasa
  // sonuçla kendi adını gönderir ve geçmişe o yazılır)
  const adlar: OzetAdlari = { personel: adHaritasi([...kisi].map(([pid, p]): [string, string] => [pid, String(p.ad)])) };
  const ad = typeof body.ad === 'string' ? ozetAdi(body.ad) : '';
  // Paket eşlemesinin taşınmasında ad yerel kopyanınki (özet "…: AMERICANO")
  const adId = d.tur === 'platform.ikiz' ? (d.veri as PlatformIkiz).yerelId : veri.id;
  if (ad && adId && ADLI_TURLER.has(d.tur)) adlar[d.tur === 'secenek.satis' ? 'secenek' : 'urun'] = adHaritasi([[adId, ad]]);
  const temel = { id: `k_${randomBytes(18).toString('base64url')}`, tur: d.tur, veri: d.veri, at: now, kim, kurulum: id, rol: ben.rol };
  // İmza kasanın şu an kullandığı anahtarla (son özetindeki açık anahtar imzası hangisiyle tutuyorsa; anahtar değişiminde
  // önceki değer olabilir), özet imzasızsa şimdiki anahtarla
  const anahtarlar = await ozetAnahtarlari(deps, id, durum.sube);
  const imzaAnahtari = kasaninAnahtari(anahtarlar, id, durum) ?? anahtarlar[0]!;
  const kayit: KomutKaydi = { ...temel, ozet: komutOzeti(d.tur, d.veri, adlar, subeOzetParasi(durum.para)), imza: komutImzasi(imzaAnahtari, temel) };
  await deps.redis('HSET', komutKey(id), kayit.id, JSON.stringify(kayit));
  // İşaretin değeri kuyruğa son girişin anı (K1: hızlı soru son teslimle karşılaştırır); eski okuyucu yalnız varlığına bakar
  await deps.redis('SET', varKey(id), String(now));
  // "Gün sonu al ve güncelle": Merkez'in "Şimdi güncelle"siyle aynı yol (hedef, gönderim anı ve istek), bu gün sonuna
  // bağlı: kasa güncellemeyi ancak gün sonu uygulanınca ister, reddedilen gün sonunun güncellemesi kurulmaya kalkmaz
  // Sonuç panele gider: kanalın son sürümü kasanın menü kipini bilmiyorsa (MO-51a) güncelleme gönderilmez, gün sonu yine
  // alınır; panel nedenini söyler (sessiz kalmasın)
  const g = d.tur === 'gun.sonu' && body.guncelle === true ? await deps.guncelleIste?.(id, now, kayit.id) : null;
  const guncelleme = g && typeof g === 'object' && ['istendi', 'guncel', 'kip', 'sabit'].includes(g.sonuc) ? { sonuc: g.sonuc, not: typeof g.not === 'string' ? g.not : null } : null;
  return json({ ok: true, komut: satir(kayit), ...(guncelleme ? { guncelleme } : {}) } satisfies KomutYaniti);
}

async function komutIptal(req: Request, deps: KontrolDeps, ben: KontrolOturumu, now: number): Promise<Response> {
  if (ben.rol === 'izleyici') return fail(403, 'Yalnız görme yetkiniz var; değişiklik yapamazsınız', 'remote_readonly');
  const body = await govde(req);
  if (body instanceof Response) return body;
  const komutId = typeof body.id === 'string' ? body.id : '';
  if (!KOMUT_ID_RE.test(komutId)) return fail(400, 'İşlem anlaşılamadı', 'bad_body');
  const id = await hedefKasa(deps, ben, body.hedef);
  if (id instanceof Response) return id;
  if (!KURULUM_RE.test(id)) return fail(409, 'Kasa Merkez’e bağlı değil', 'not_connected');
  const yok = () => fail(404, 'Bu işlem artık kuyrukta değil; kasa uygulamış ya da iptal edilmiş olabilir', 'not_found', 'islem');
  const kayit = parse<KomutKaydi>(await deps.redis('HGET', komutKey(id), komutId));
  if (!komutMu(kayit)) return yok();
  if (ben.rol !== 'sahip' && kayit.kim !== ben.eposta) return fail(403, 'Başkasının gönderdiği işlemi yalnız sahip iptal edebilir', 'not_allowed', 'iptal');
  // Kasaya gitmiş komut iptal edilmez: kasa uygular ve sonucu bildirir (panel "iptal" deyip kasa uygulamış olmasın)
  const gitti = async () => teslimEdildi(kayit, await deps.redis('GET', teslimKey(id)));
  const gonderildi = () => fail(409, 'Bu işlem kasaya gönderildi; artık iptal edilemez, sonucu birazdan görünür', 'delivered');
  if (await gitti()) return gonderildi();
  if (Number(await deps.redis('HDEL', komutKey(id), komutId)) < 1) return yok();
  // Nabız teslim anını kuyruğu okumadan önce yazar: silmeden sonra yeniden bakılır. Arada nabız komutu okuduysa kasaya
  // gitmiştir; kayıt geri konur (sonucu geçmişe yazılsın), iptal edilmez
  if (await gitti()) {
    await deps.redis('HSET', komutKey(id), kayit.id, JSON.stringify(kayit));
    await deps.redis('SET', varKey(id), '1');
    return gonderildi();
  }
  const row = satir(kayit, 'iptal', ben.eposta ? `İptal eden: ${ben.eposta}` : 'Sahip iptal etti', now);
  await gecmiseYaz(deps.redis, id, [row]);
  // "Gün sonu al ve güncelle"de güncelleme isteği bu gün sonuna bağlı: gün sonu gitmeyince istek de geri alınır. Yoksa
  // Merkez 30 dakika "Güncelleme istendi" deyip "Şimdi güncelle"yi kapalı tutuyor, kasa da kayda "kasaya ulaşmadı"
  // yazıyordu (inceleme, 23 Kas 2026)
  if (kayit.tur === 'gun.sonu') await deps.guncelleBirak?.(id, kayit.id);
  if (Number(await deps.redis('HLEN', komutKey(id))) === 0) await isaretTemizle(deps.redis, id);
  return json({ ok: true, komut: row } satisfies KomutYaniti);
}

/** Merkez'in bildiği kasa (kurulum kaydı ve nabzı): son görülme ve sürüm; Merkez'de yoksa null */
function kasaBilgisi(rawKurulum: unknown, rawNabiz: unknown): KontrolPaneli['kasa'] {
  const kurulum = parse<Record<string, unknown>>(rawKurulum);
  if (!kurulum) return null;
  const v = { ...kurulum, ...(parse<Record<string, unknown>>(rawNabiz) ?? {}) };
  return {
    sonGorulme: num(v.lastSeen),
    surum: typeof v.surum === 'string' ? v.surum : null,
    build: Number.isInteger(v.build) ? (v.build as number) : null,
    gunAcik: typeof v.gunAcik === 'boolean' ? v.gunAcik : null,
  };
}

/**
 * Panele giden özet: açık anahtar yalnız kasanın imzası (anahtarImza) tutarsa verilir, yoksa boş (arayüz PIN işlemlerini
 * kapatır, kasa bir sonraki özetinde imzalı anahtarı yeniden gönderir). İmzanın kendisi panele gitmez
 */
async function panelDurumu(raw: unknown, deps: KontrolDeps, kurulum: string): Promise<KontrolDurumu | null> {
  const d = parse<unknown>(raw);
  if (!durumGecerli(d)) return null;
  const { anahtarImza: _imza, ...rest } = d;
  return { ...rest, anahtar: kasaninAnahtari(await ozetAnahtarlari(deps, kurulum, d.sube), kurulum, d) ? d.anahtar : '' };
}

const LIRA = paraBicimi();
/**
 * Sınırlı üyeye giden Geçmiş satırı: Asil yönetim panelindeki fiyat yazımının metni öteki şubeleri adıyla söyleyebilir
 * (sabitlenen ya da birlikte değişen). Satır kendi verisinden yeniden kurulur; iptalin ve yarım yazımın özeti yalnız bu
 * şubeyi ve ürünü anar, olduğu gibi kalır. Ne olduğu bilinmeyen satır "yazıldı" demez. Tutar şubenin para birimiyle
 * (kasanın özetindeki `para`; yoksa Türk lirası)
 */
function kapsamliSatir(g: KontrolGecmisi, para: ParaProfili | null): KontrolGecmisi {
  if (g.tur !== 'fiyat.panel') return g;
  const f = g.fiyat;
  const tutar = (k: number) => (para ? subeTutari(k, para) : LIRA.tl(k));
  if (f) return { ...g, ozet: `Fiyat: ${f.ad}: ${tutar(f.onceki.priceMinor)} → ${tutar(f.sonraki.priceMinor)}`, mesaj: g.durum === 'uygulandi' ? 'Asil yönetim paneline yazıldı' : null };
  if (g.ozet.startsWith(IPTAL_OZETI)) return { ...g, mesaj: IPTAL_MESAJI };
  if (g.ozet.endsWith(KISMI_OZETI)) return { ...g, mesaj: KISMI_MESAJI };
  return { ...g, ozet: 'Asil yönetim panelinde fiyat', mesaj: null };
}

async function panelVerisi(deps: KontrolDeps, oturum: KontrolOturumu): Promise<KontrolPaneli | Response> {
  const ben = { eposta: oturum.eposta, rol: oturum.rol };
  // "Tümü": kasa yok, yalnız üyenin rolü (menü Merkez'i ona göre gösterir; ekran şube seçtirir, komut 409)
  if (deps.secilen === TUMU) return { ben, durum: null, bekleyen: [], gecmis: [], kasa: null };
  // Panel de seçili kasanınki: birden çok kasada seçimsiz panel her yoklamada başka kasayı gösterirdi
  const id = await hedefKasa(deps, oturum, undefined);
  // Hiç şubesi olmayan üye rolünü yine öğrenir (kabuğun menüsü); kasa yok
  if (id instanceof Response) return oturum.kapsam?.length === 0 ? { ben, durum: null, bekleyen: [], gecmis: [], kasa: null } : id;
  if (!KURULUM_RE.test(id)) return { ben, durum: null, bekleyen: [], gecmis: [], kasa: null };
  // Özet, kuyruk işareti ve Merkez'in kaydı tek MGET'te; kuyruk yalnız işaret varsa okunur (işaret kuyrukla birlikte
  // tutulur: isaretTemizle)
  const [rawDurum, rawVar, rawKurulum, rawNabiz, rawIzleniyor, rawTeslim] = ((await deps.redis('MGET', durumKey(id), varKey(id), ...merkezKeys(id), izleniyorKey(id), teslimKey(id))) as unknown[] | null) ?? [];
  // K1: bu kasanın Uzaktan yönetimi açık; kasanın hızlı sorusu 10 dakika sık sorulur. Aynı okumada, yalnız yoksa yazılır
  // (açık ekranda 10 dakikada bir SET)
  if (rawIzleniyor == null) await deps.redis('SET', izleniyorKey(id), '1', 'EX', SINYAL_IZLEME_S);
  const satirlar = gecmisOku(await deps.redis('LRANGE', gecmisKey(id), 0, GECMIS_EN_COK - 1));
  const gecmis = oturum.kapsam ? satirlar.map((g) => kapsamliSatir(g, subeParasi(parse<{ para?: unknown }>(rawDurum)?.para))) : satirlar;
  // Denemeyi bitirme isteğini kasa aldıysa (komutIptal'in kuralı) ekran "geri alın" ve "hiçbir şey silinmez" demez
  const alindi = (k: KomutKaydi) => k.tur === 'deneme.bitir' && teslimEdildi(k, rawTeslim);
  const bekleyen = rawVar != null ? (await kuyruk(deps.redis, id)).map((k) => ({ ...satir(k), ...(alindi(k) ? { teslim: true as const } : {}) })) : [];
  // Sürüm kartı (GERİ1): kanalın listesi (statik dosya, Redis'e dokunmaz) ve Merkez'in zaten okunan kaydı
  const kurulumKaydi = parse<Record<string, unknown>>(rawKurulum);
  const surum = deps.surumListesi && kurulumKaydi ? uzaktanSurumBilgisi(await deps.surumListesi().catch(() => null), { ...kurulumKaydi, ...(parse<Record<string, unknown>>(rawNabiz) ?? {}) }) : undefined;
  return { ben, durum: await panelDurumu(rawDurum, deps, id), bekleyen, gecmis, kasa: kasaBilgisi(rawKurulum, rawNabiz), kurulum: id, ...(surum ? { surum } : {}), ...(deps.asistanHazir ? { asistan: true as const } : {}) };
}

/**
 * Şubelerin ayar farkı (TUT-1 PR-5; shared/ayar-farki.ts): veri gönderen dükkânların son özetleri tek MGET'te, adları
 * Merkez'den. Özeti imzasız ya da bozuk olan dükkân "özet gelmedi" sayılır. Başka para birimiyle çalışan şube (Kenya
 * mağazası) karşılaştırılmaz, nedeniyle yazılır: nakit düğmeleri ve fiş metinleri kafelerinkiyle aynı olamaz, "Ortak olmalı"
 * yanlış uyarı olurdu
 */
async function ayarFarkiVerisi(deps: KontrolDeps): Promise<AyarFarki> {
  const ids = ((await deps.dukkanlar?.()) ?? []).filter((id) => KURULUM_RE.test(id));
  if (!ids.length) return ayarFarki([]);
  const [raws, adlar] = await Promise.all([deps.redis('MGET', ...ids.map(durumKey)) as Promise<unknown[] | null>, deps.dukkanAdlari?.(ids).catch(() => null) ?? null]);
  const baskaParali = (await deps.baskaParali?.(ids)) ?? new Set<string>();
  return ayarFarki(
    ids.map((id, i) => {
      const d = parse<unknown>(raws?.[i]);
      const ok = durumGecerli(d);
      return {
        id,
        ad: adlar?.get(id) || `Şube ${id.slice(0, 4)}`,
        at: ok ? d.at : null,
        ayarlar: ok ? ayarOzetiTemiz(d.ayarlar) : undefined,
        roller: ok ? d.roller.map((r) => ({ rol: r.rol, izinler: r.izinler })) : undefined,
        disarida: baskaParali.has(id) ? 'başka para biriminde, karşılaştırılmaz' : undefined,
      };
    }),
  );
}

// ─── Fiyat: Asil yönetim paneli (K5-a) ──────────────────────────────────────

/** Fiyat yazımının saatlik sayacı e-posta başına (kasadan bağımsız: iki şubede de aynı kişi) */
const fiyatSayacKey = (saat: number, eposta: string) => `${REDIS_ONEKI}kontrol:fiyat-sayac:${saat}:${eposta}`;
/**
 * Toplu değişikliğin sunucudaki karşılığı (dalga 2): sahip olmayan e-posta 10 dakikalık pencerede en çok
 * FIYAT_SERI_EN_COK fiyat yazar. Telefonun `toplu` bayrağı yalnız ekranın beyanıdır; art arda çok ürün yazmak (bayraksız
 * da) toplu sayılır ve yalnız sahibin. Kasada açılmış ürünün komut yolu (`urun.duzenle`) zaten yalnız sahip.
 *
 * Yalnız başarılı ve yeni yazım sayılır: panel fiyatı gerçekten değiştirdiyse (200, `degisti`) ve bu `requestId` ilk kez
 * sayılıyorsa (`fiyat-seri-istek:<requestId>` NX). Panelin reddi (409, 422, 403, 429, 502…), "değişmedi" ve aynı kimliğin
 * saklı yanıtı sayılmaz. Panele gitmeden yalnız okunur (GET): sınır dolduysa ve istek daha önce sayılmış bir yeniden
 * deneme değilse 403
 */
export const FIYAT_SERI_EN_COK = 10;
const FIYAT_SERI_SN = 600;
const fiyatSeriKey = (pencere: number, eposta: string) => `${REDIS_ONEKI}kontrol:fiyat-seri:${pencere}:${eposta}`;
const fiyatSeriIstekKey = (requestId: string) => `${REDIS_ONEKI}kontrol:fiyat-seri-istek:${requestId}`;
/** Bir fiyat isteğinin Geçmiş satırı bir kez yazılır: aynı `requestId`'nin yeniden denemesinde panel saklı yanıtı döner */
const fiyatGecmisKey = (requestId: string) => `${REDIS_ONEKI}kontrol:fiyat-gecmis:${requestId}`;
/** Panelin istek kimliği saklama süresinden uzun (panel: uzaktan-fiyat.ts) */
const FIYAT_GECMIS_S = 2 * 86_400;
/** Satır kimliği istek kimliğinden türer (aynı istek Geçmiş'te tek satır) */
const fiyatSatirId = (requestId: string) => `k_${createHash('sha256').update(`fiyat.panel:${requestId}`).digest('base64url').slice(0, 24)}`;

/** Geçmiş'te ayrıntısı (`fiyat`) olmayan iki satırın değişmez metni: iptal ve yarım yazım (`kapsamliSatir` bunlarla tanır) */
const IPTAL_OZETI = 'Fiyat iptali: ';
const IPTAL_MESAJI = 'Asil yönetim panelinden silindi; kasa bugünkü fiyatla kalır';
const KISMI_OZETI = ': yalnız M yazıldı, L yazılamadı';
const KISMI_MESAJI = 'M fiyatı yazıldı, L fiyatı yazılamadı';

/** Fiyat isteğinin Geçmiş satırı; aynı istek için yazılmışsa (zaman aşımından sonra "tekrar dene") yeniden yazılmaz */
async function fiyatGecmisi(deps: KontrolDeps, id: string, requestId: string, satir: Omit<KontrolGecmisi, 'id' | 'tur'>): Promise<void> {
  try {
    if ((await deps.redis('SET', fiyatGecmisKey(requestId), '1', 'NX', 'EX', FIYAT_GECMIS_S)) !== 'OK') return;
    await gecmiseYaz(deps.redis, id, [{ id: fiyatSatirId(requestId), tur: 'fiyat.panel', ...satir }]);
  } catch (e) {
    console.warn('[uzaktan panel-fiyat] geçmiş yazılamadı:', e instanceof Error ? e.message : e);
  }
}
const FIYAT_IZLEYICI = 'Yalnız görme yetkiniz var: fiyatı sahip ya da yönetici değiştirir';
/** Ana şubenin fiyatını izleyen şubelerde de değiştirmek (K1; `takipci: 'birlikte'`, eski adıyla `tabanOnay`) yalnız sahibin */
const FIYAT_BIRLIKTE_SAHIP = 'Öteki şubelerde de değiştirmeyi yalnız sahip seçer: “Yalnız bu şube” ile yazın ya da sahibe sorun';
const FIYAT_EPOSTASIZ = 'Fiyat Asil yönetim panelinde kim olduğunuzla yazılır: e-postanızla (üye girişiyle) girin';
/** Toplu % değişiklik (dalga 2) yalnız sahibin onayıyla */
const FIYAT_TOPLU_SAHIP = 'Toplu fiyat değişikliğini yalnız sahip onaylar';
const FIYAT_SERI_SAHIP = `Art arda çok ürünün fiyatını (10 dakikada ${FIYAT_SERI_EN_COK} üründen fazla) yalnız sahip değiştirir; biraz sonra yeniden deneyin ya da sahibe sorun`;
/** Metni öteki şubeyi anabilen kodlar (listede yalnız üyenin şubesi dursa da) */
const SUBELI_KODLAR: readonly unknown[] = ['taban_etkiler', 'not_owner', 'sabitlenemedi'];
/** Metni şubesiz cümleye dönen üç kodun çeşidi: ekran da kendi dilinde şubesiz karşılığını yazar */
const subesizCesit = (ben: KontrolOturumu, code: unknown, islem: 'fiyat' | 'iptal') => (ben.kapsam && SUBELI_KODLAR.includes(code) ? { kural: `${islem}Subesiz` } : {});
/** Sınırlı üyeye giden hata cümlesi (İngilizcesi sözlükte: `hata.<kod>.fiyatSubesiz`, `.iptalSubesiz`): ne olduğu (yazılan M, araya giren değişiklik) kodundan söylenir, öteki şube söylenmez */
function subesizHata(j: Record<string, unknown>, islem: 'fiyat' | 'iptal'): string {
  if (islem === 'iptal') {
    if (j.code === 'not_owner') return 'Bekleyen fiyat iptal edilmedi; bunu yalnız sahip iptal edebilir';
    return j.code === 'stale' ? 'Fiyat bu arada değişti; güncel fiyata bakıp yeniden deneyin' : 'Bekleyen fiyat iptal edilemedi; biraz sonra yeniden deneyin';
  }
  if (isRecord(j.kismi)) return `${KISMI_MESAJI}; güncel fiyata bakıp L’yi yeniden deneyin`;
  if (j.code === 'stale') return 'Fiyat bu arada değişti; güncel fiyata bakıp yeniden deneyin';
  if (j.code === 'site') return 'Fiyat siteye yazılamadı; biraz sonra yeniden deneyin';
  if (j.code === 'taban_etkiler' || j.code === 'not_owner') return 'Bu ürünün fiyatı yalnız şubenizde kalacak biçimde değiştirilemedi; “Yalnız bu şube” ile deneyin ya da sahibe sorun';
  if (j.code === 'sabitlenemedi') return 'Bu ürünün fiyatı şu an yalnız şubenizde değiştirilemiyor; sahibe sorun';
  return 'Fiyat yazılamadı; biraz sonra yeniden deneyin';
}
/**
 * Panelin yanıtı sınırlı üyeye: etkilenen ve sabitlenen öteki şubeler listeden düşer, onları adıyla söyleyen metin
 * şubesiz cümleye döner. Panelin kararı ve kodları değişmez
 */
function subesizYanit(j: Record<string, unknown>, sube: string, islem: 'fiyat' | 'iptal'): Record<string, unknown> {
  const oteki = [...etkilenenSubeler(j.subeler), ...etkilenenSubeler(j.sabitlenen)].filter((s) => s.id !== sube);
  if (!oteki.length && !SUBELI_KODLAR.includes(j.code)) return j;
  const kendi = (v: unknown) => (Array.isArray(v) ? { v: v.filter((s) => isRecord(s) && s.id === sube) } : null);
  const subeler = kendi(j.subeler);
  const sabitlenen = kendi(j.sabitlenen);
  return {
    ...j,
    ...(typeof j.mesaj === 'string' ? { mesaj: islem === 'iptal' ? 'Bekleyen fiyat iptal edildi' : 'Fiyat yazıldı' } : {}),
    ...(typeof j.error === 'string' ? { error: subesizHata(j, islem) } : {}),
    ...(subeler ? { subeler: subeler.v } : {}),
    ...(sabitlenen ? { sabitlenen: sabitlenen.v } : {}),
  };
}
/** Panelin bağlantıyla ilgili olmayan hata kodları (ekranda olduğu gibi gösterilir); öbürü 502 sayılır */
const PANEL_HATA_DURUMLARI = new Set([400, 403, 404, 409, 413, 422, 429, 502, 503]);

/**
 * `GET /api/kontrol/menu` ve `POST /api/kontrol/menu` (K5-a; sözleşme shared/panel-fiyat.ts, panelin ucu P7-a). Uzaktan
 * › Menü'de siteden ya da panelden gelen ürünün fiyatı: okuma "Panelde bekleyen" ve güncel `surum` için, yazım panelin
 * ucuna. Kasaya komut gitmez (kasa kapalıyken de yazılır; kasa menü işaretiyle, fiyat anında ya da gün açılınca alır).
 *
 * Yetki: sahip ve yönetici; "yalnız görür" ve e-postasız (parolalı) oturum yazamaz, panelde kimin yazdığı bilinmez. Panel
 * kişinin e-postasının panelde etkin yönetici olduğunu her istekte yeniden denetler (403 `not_admin`). Şube: seçili
 * kasanın son özetindeki panel şubesi (`menu.sube`); eski kasa göndermiyorsa ekranın açılış verisinden gönderdiği şube
 * (ikisi birden gelip tutmazsa 409). "Tümü"de şube seçilmeli (409). Yazım e-posta başına saatte en çok
 * FIYAT_SAATLIK_EN_COK; başarılı yazım Geçmiş'e "Fiyat (Asil yönetim panelinde)" satırı olarak düşer (istek başına bir
 * kez: aynı `requestId`'nin yeniden denemesi ikinci satır yazmaz); ana şubede M yazılıp L yazılamadıysa (panelin `kismi`'si)
 * o yarım yazım da düşer.
 *
 * Kasanın "uzaktan yönetim kapalı" ayarı (Yönetim › Ağ ve uzaktan erişim; özette `acik: false`) burada bakılmaz: o ayar
 * kasaya giden komutları kapatır, fiyat ise kasaya değil Asil yönetim paneline yazılır ve panelin kendi yetkisiyle (etkin
 * yönetici) denetlenir; panelde fiyatı değiştirebilen kişi bunu Uzaktan'dan da yapabilir.
 *
 * Okuma panel kapalıyken de 200 döner (`ok: false` ve neden): ekran panel kaynaklı üründe düzenlemeyi kapatıp nedeni yazar,
 * kasada açılmış ürünler bugünkü komutla çalışır. Redis: okumada bir GET (kasanın özeti), yazımda ek olarak sayaç
 * (INCR, ilkinde EXPIRE) ve başarılı yazımda Geçmiş (LPUSH, LTRIM)
 */
async function kontrolMenu(req: Request, url: URL, deps: KontrolDeps, ben: KontrolOturumu, now: number): Promise<Response> {
  const post = req.method === 'POST';
  const kapali = (neden: string, kod: string, status = 409, kural = 'fiyat') => (post ? fail(status, neden, kod, kural) : json({ ok: false, neden, kod, kural } satisfies KontrolMenuYaniti));
  if (ben.rol === 'izleyici') return kapali(FIYAT_IZLEYICI, 'remote_readonly', 403);
  if (!ben.eposta) return kapali(FIYAT_EPOSTASIZ, 'eposta_yok', 403);
  const eposta = ben.eposta;

  let istek: ReturnType<typeof fiyatIstegiDogrula> | null = null;
  // Dalga 2: bekleyen satırın iptali aynı uçta (`islem: 'iptal'`); kapılar (rol, e-posta, kasa, şube, sayaç) yazımla aynı
  let iptal: IptalIstegi | null = null;
  if (post) {
    const body = await govde(req);
    if (body instanceof Response) return body;
    if (body.islem === 'iptal') {
      const v = iptalIstegiDogrula(body);
      if (!v.ok) return fail(400, v.hata, 'bad_body');
      iptal = v.istek;
    } else {
      istek = fiyatIstegiDogrula(body);
      if (!istek.ok) return fail(400, istek.hata, 'bad_body');
    }
  }
  const f = istek?.ok ? istek.istek : null;
  if (f?.toplu && ben.rol !== 'sahip') return fail(403, FIYAT_TOPLU_SAHIP, 'not_allowed', 'fiyatToplu');
  // K1: öteki şubelerde de değiştirmek (birlikte; eski panelin `tabanOnay`'ı aynı şey) yalnız sahip. Panel de rolü yeniden
  // denetler (PR-P1); eski panel `takipci`yi bilmez, `tabanOnay`'ı bugünkü gibi uygular: kapı burada
  if (f && (f.takipci === 'birlikte' || f.tabanOnay) && ben.rol !== 'sahip') return fail(403, FIYAT_BIRLIKTE_SAHIP, 'not_allowed', 'fiyatBirlikte');
  const id = await hedefKasa(deps, ben, post ? (f?.hedef ?? iptal?.hedef ?? undefined) : (url.searchParams.get('hedef') ?? undefined));
  if (id instanceof Response) {
    if (post) return id;
    const b = (await id.json().catch(() => null)) as { error?: unknown; code?: unknown } | null;
    return json({ ok: false, neden: temizMetin(b?.error) || SUBE_SECILMELI, kod: typeof b?.code === 'string' ? b.code : 'sube_secilmeli', durum: id.status } satisfies KontrolMenuYaniti);
  }
  if (!KURULUM_RE.test(id)) return kapali('Kasa Merkez’e bağlı değil', 'not_connected');

  // Şube: kasanın imzalı nabzıyla gelen son özeti; eski kasada ekranın açılış verisinden gönderdiği
  const durum = parse<unknown>(await deps.redis('GET', durumKey(id)));
  const ozetSube = durumGecerli(durum) ? menuSubesi(durum.menu?.sube) : null;
  const istemciSube = menuSubesi(post ? (f?.sube ?? iptal?.sube) : url.searchParams.get('panelSube'));
  if (ozetSube && istemciSube && ozetSube !== istemciSube) return kapali('Kasanın şubesi değişti: ekranı yenileyin', 'sube_uyusmuyor');
  // Sınırlı üyede şube yalnız kasanın imzalı özetinden: istekteki şubeye bakılmaz
  const sube = ozetSube ?? (ben.kapsam ? null : istemciSube);
  if (!sube) return kapali('Kasanın Asil yönetim panelindeki şubesi bilinmiyor: kasa güncellenince açılır', 'sube_yok');
  const actor = { email: eposta, name: eposta.split('@')[0]!.slice(0, 60) || eposta, role: ben.rol };
  const cagri = { vars: deps.vars, fetch: deps.panelFetch, now };

  if (!post || (!f && !iptal)) {
    const r = await panelCagir({ v: 1, op: 'oku', branch: sube, actor }, { ...cagri, timeoutMs: PANEL_OKU_MS });
    if (r.tur === 'kapali') return json({ ok: false, neden: r.neden, kod: r.kod, kural: r.kural } satisfies KontrolMenuYaniti);
    if (r.status !== 200) return json({ ok: false, neden: temizMetin(r.json.error) || 'Asil yönetim panelinden fiyatlar okunamadı', kod: typeof r.json.code === 'string' ? r.json.code.slice(0, 40) : 'panel_hata', kural: 'fiyat' } satisfies KontrolMenuYaniti);
    const okuma = panelOkumasi(r.json);
    if (!okuma) return json({ ok: false, neden: 'Asil yönetim panelinin yanıtı okunamadı', kod: 'panel_yanit', kural: 'fiyat' } satisfies KontrolMenuYaniti);
    return json(okuma satisfies KontrolMenuYaniti);
  }

  const saat = Math.floor(now / 3600_000);
  const sayac = Number(await deps.redis('INCR', fiyatSayacKey(saat, eposta)));
  if (sayac === 1) await deps.redis('EXPIRE', fiyatSayacKey(saat, eposta), 7200);
  if (sayac > FIYAT_SAATLIK_EN_COK) return fail(429, 'Bu saat içinde çok fiyat değiştirildi; biraz sonra yeniden deneyin', 'rate_limited', 'fiyat');
  if (iptal) return bekleyenIptal(deps, ben, id, sube, actor, eposta, iptal, cagri, now);
  if (!f) return fail(400, 'İstek okunamadı', 'bad_body');
  // Sahip olmayanın art arda yazımı (toplu bayrağı olmasa da): 10 dakikalık pencerede en çok FIYAT_SERI_EN_COK
  const pencere = Math.floor(now / (FIYAT_SERI_SN * 1000));
  const seriSayilir = ben.rol !== 'sahip';
  if (seriSayilir && Number(await deps.redis('GET', fiyatSeriKey(pencere, eposta))) >= FIYAT_SERI_EN_COK && !(await deps.redis('GET', fiyatSeriIstekKey(f.requestId)))) {
    await deps.redis('DECR', fiyatSayacKey(saat, eposta));
    return fail(403, FIYAT_SERI_SAHIP, 'not_allowed', 'fiyatSeri');
  }

  const r = await panelCagir(
    // Ekran ne gönderdiyse o gider, ikisi asla birlikte değil (sözleşme: panel geri alınırsa `takipci` düşer, `tabanOnay`
    // "birlikte" sayılırdı). `takipci`yi ekran yalnız panelin `oku` yanıtı onu bildiriyorsa gönderir (PR-P1); eski panelde
    // bugünkü onay `tabanOnay` ile gider. İkisi birden gelen istek doğrulamada 400 alır
    { v: 1, op: 'fiyat', requestId: f.requestId, branch: sube, actor, item: f.item, set: f.set, effectiveFrom: f.effectiveFrom, surum: f.surum, ...(f.takipci ? { takipci: f.takipci } : f.tabanOnay ? { tabanOnay: true } : {}) },
    { ...cagri, timeoutMs: PANEL_YAZ_MS },
  );
  if (r.tur === 'kapali') return fail(r.status, r.neden, r.kod, r.kural);
  const j = ben.kapsam ? subesizYanit(r.json, sube, 'fiyat') : r.json;
  // Panel hiçbir şey yazmadan öteki şubeler için seçim istedi (409 `taban_etkiler`): bu deneme saatlik sayaçtan düşülür,
  // seçimli tekrar tek yazım sayılır (panelin kendi kaba sınırı ayrıca durur)
  if (r.status === 409 && j.code === 'taban_etkiler') await deps.redis('DECR', fiyatSayacKey(saat, eposta));
  if (r.status !== 200 || j.ok !== true) {
    // Panelin Türkçe iletisi ve ekranın ihtiyaç duyduğu ekler (güncel kalem, etkilenen şubeler, yarım yazım); başka alan geçmez
    const item = j.item === undefined ? undefined : panelKalemiOku(j.item);
    const kismi = j.kismi && typeof j.kismi === 'object' && Number.isInteger((j.kismi as { priceMinor?: unknown }).priceMinor) ? { priceMinor: (j.kismi as { priceMinor: number }).priceMinor } : undefined;
    // K1 (PR-P1): sabitlemeden sonraki her hatada panel bugünkü fiyatında tutulan şubeleri söyler (sabitleme kalır; metnin
    // sonunda da yazar); etkilenen şubeler `taban_etkiler`, `not_owner` ve `sabitlenemedi`de
    const sabitlenen = Array.isArray(j.sabitlenen) ? etkilenenSubeler(j.sabitlenen) : undefined;
    const subeli = j.code === 'taban_etkiler' || j.code === 'not_owner' || j.code === 'sabitlenemedi';
    const status = PANEL_HATA_DURUMLARI.has(r.status) ? r.status : 502;
    const hataMetni = temizMetin(j.error) || 'Fiyat Asil yönetim paneline yazılamadı; biraz sonra yeniden deneyin';
    // Yarım yazım (ana şube: M yazıldı, L yazılamadı) panelde fiyatı değiştirdi: Geçmiş'te de görünür
    if (kismi) {
      await fiyatGecmisi(deps, id, f.requestId, {
        ozet: temizMetin(`Fiyat${f.ad ? `: ${f.ad}` : ''}${KISMI_OZETI}`, 200),
        kim: eposta,
        at: now,
        durum: 'uygulandi',
        // Panelin kendi iletisi (sahip hangi şubenin sabitlendiğini görür); sınırlı üyeye `kapsamliSatir` ile gider
        mesaj: temizMetin(r.json.error, 300) || hataMetni,
        bitti: now,
      });
    }
    return json(
      {
        error: hataMetni,
        code: typeof j.code === 'string' ? j.code.slice(0, 40) : 'panel_hata',
        kural: 'fiyat',
        ...subesizCesit(ben, j.code, 'fiyat'),
        ...(item !== undefined ? { item } : {}),
        ...(subeli ? { subeler: etkilenenSubeler(j.subeler) } : {}),
        ...(kismi ? { kismi } : {}),
        ...(sabitlenen?.length ? { sabitlenen } : {}),
      },
      status,
    );
  }
  const fiyatOf = (v: unknown) => (v && typeof v === 'object' && Number.isInteger((v as { priceMinor?: unknown }).priceMinor) ? { priceMinor: (v as { priceMinor: number }).priceMinor, priceMinorL: Number((v as { priceMinorL?: unknown }).priceMinorL) || 0 } : { priceMinor: 0, priceMinorL: 0 });
  const yanit: FiyatYaniti = {
    ok: true,
    degisti: j.degisti === true,
    mesaj: temizMetin(j.mesaj) || 'Fiyat yazıldı',
    onceki: fiyatOf(j.onceki),
    sonraki: fiyatOf(j.sonraki),
    effectiveFrom: typeof j.effectiveFrom === 'string' ? j.effectiveFrom.slice(0, 40) : new Date(now).toISOString(),
    hemen: j.hemen === true,
    siteyeYazildi: j.siteyeYazildi === true,
    isaret: typeof j.isaret === 'string' ? j.isaret.slice(0, 64) : null,
    item: panelKalemiOku(j.item),
    // K1: panelin bugünkü fiyatında tuttuğu şubeler (yalnız id ve ad; eski panel göndermez)
    ...(Array.isArray(j.sabitlenen) ? { sabitlenen: etkilenenSubeler(j.sabitlenen) } : {}),
  };
  // Seri sınırı: yalnız gerçekten değişen ve ilk kez sayılan yazım (aynı kimliğin saklı yanıtı sayılmaz)
  if (seriSayilir && yanit.degisti && (await deps.redis('SET', fiyatSeriIstekKey(f.requestId), '1', 'NX', 'EX', FIYAT_SERI_SN * 2)) === 'OK') {
    if (Number(await deps.redis('INCR', fiyatSeriKey(pencere, eposta))) === 1) await deps.redis('EXPIRE', fiyatSeriKey(pencere, eposta), FIYAT_SERI_SN * 2);
  }
  if (yanit.degisti) {
    // K1: yazımın ayrıntısı (Geçmiş'in "Önceki fiyata dön"ü); panelin okunamayan fiyatı (0) varsa alan yazılmaz
    const fiyat = yanit.onceki.priceMinor > 0 && yanit.sonraki.priceMinor > 0 ? fiyatIziOku({ sube, item: f.item, ad: f.ad || yanit.item?.ad || '', onceki: yanit.onceki, sonraki: yanit.sonraki, hemen: yanit.hemen }) : null;
    await fiyatGecmisi(deps, id, f.requestId, {
      // Geçmiş panelin kendi iletisini taşır (sahip hangi şubelerin etkilendiğini görür); sınırlı üyeye `kapsamliSatir` ile gider
      ozet: temizMetin(`Fiyat: ${temizMetin(r.json.mesaj) || yanit.mesaj}`, 200),
      kim: eposta,
      at: now,
      durum: 'uygulandi',
      mesaj: `Asil yönetim paneline yazıldı${yanit.siteyeYazildi ? ' (laffogato.net’e de)' : ''}; kasa ${yanit.hemen ? 'menüyü yenileyince' : 'o anda'} alır, kapalıysa açılınca`,
      bitti: now,
      ...(fiyat ? { fiyat } : {}),
    });
  }
  return json(yanit);
}

/**
 * Bekleyen fiyatın iptali (Uzaktan dalga 2; panelin `op: "iptal"`'i). Kapılar `kontrolMenu`'de (rol, e-posta, kasa, şube,
 * saatlik sayaç). Panel yetkiyi yeniden denetler: Tuzla'nın satırı Marina'yı da etkiliyorsa yalnız sahip (403 `not_owner`
 * + `subeler`). Başarılı iptal Geçmiş'e "Fiyat iptali: …" satırı olarak düşer (istek başına bir kez). Eski panel `op:
 * "iptal"`'i bilmez (400 `invalid`): ekran düğmeyi yalnız panelin okuması `iptal: true` derken gösterir
 */
async function bekleyenIptal(
  deps: KontrolDeps,
  ben: KontrolOturumu,
  id: string,
  sube: string,
  actor: { email: string; name: string; role: string },
  eposta: string,
  i: IptalIstegi,
  cagri: { vars?: Readonly<Record<string, string | undefined>>; fetch?: typeof fetch; now: number },
  now: number,
): Promise<Response> {
  const r = await panelCagir({ v: 1, op: 'iptal', requestId: i.requestId, branch: sube, actor, item: i.item, effectiveFrom: i.effectiveFrom, surum: i.surum }, { ...cagri, timeoutMs: PANEL_YAZ_MS });
  if (r.tur === 'kapali') return fail(r.status, r.neden, r.kod, r.kural);
  const j = ben.kapsam ? subesizYanit(r.json, sube, 'iptal') : r.json;
  if (r.status !== 200 || j.ok !== true) {
    const item = j.item === undefined ? undefined : panelKalemiOku(j.item);
    const status = PANEL_HATA_DURUMLARI.has(r.status) ? r.status : 502;
    // Eski panel işlemi tanımadı (400 `invalid`, alan `op`)
    const eski = r.status === 400 && j.code === 'invalid' && j.field === 'op';
    return json(
      {
        error: eski ? 'Asil yönetim paneli bekleyen fiyatın iptalini henüz bilmiyor (panel güncellenince açılır)' : temizMetin(j.error) || 'Bekleyen fiyat iptal edilemedi; biraz sonra yeniden deneyin',
        code: eski ? 'panel_eski' : typeof j.code === 'string' ? j.code.slice(0, 40) : 'panel_hata',
        kural: 'fiyat',
        ...subesizCesit(ben, j.code, 'iptal'),
        ...(item !== undefined ? { item } : {}),
        ...(j.code === 'not_owner' ? { subeler: etkilenenSubeler(j.subeler) } : {}),
      },
      status,
    );
  }
  const yanit: IptalYaniti = {
    ok: true,
    iptal: true,
    mesaj: temizMetin(j.mesaj) || 'Bekleyen fiyat iptal edildi',
    effectiveFrom: typeof j.effectiveFrom === 'string' ? j.effectiveFrom.slice(0, 40) : i.effectiveFrom,
    isaret: typeof j.isaret === 'string' ? j.isaret.slice(0, 64) : null,
    item: panelKalemiOku(j.item),
  };
  await fiyatGecmisi(deps, id, i.requestId, {
    ozet: temizMetin(`${IPTAL_OZETI}${yanit.mesaj}`, 200),
    kim: eposta,
    at: now,
    durum: 'uygulandi',
    mesaj: IPTAL_MESAJI,
    bitti: now,
  });
  return json(yanit);
}

// ─── Uçlar ───────────────────────────────────────────────────────────────────

const GET_UCLARI = ['durum', 'uyeler', 'uye-gecmis', 'ayar-farki', 'menu'];
const POST_UCLARI = ['komut', 'iptal', 'uye', 'uye-rol', 'uye-sube', 'uye-sil', 'uye-iki-adim', 'menu'];

export async function kontrol(req: Request, url: URL, path: string, deps: KontrolDeps): Promise<Response> {
  const now = (deps.now ?? Date.now)();
  const yol = path.replace(/^kontrol\//, '');
  const get = req.method === 'GET' && GET_UCLARI.includes(yol);
  const post = req.method === 'POST' && POST_UCLARI.includes(yol);
  if (!get && !post) return fail(404, 'Uzaktan yönetimde böyle bir uç yok', 'not_found');

  // Kafe bağlanmadan: örnek gün ve örnek üyeler, işlem yok
  if (deps.demo) {
    if (post) return fail(403, 'Örnek görünümde değişiklik yapılmaz', 'remote_readonly');
    if (yol === 'ayar-farki') return json(ayarFarki([]));
    if (yol === 'menu') return json({ ok: false, neden: 'Örnek görünüm: fiyat Asil yönetim paneline yazılmaz', kod: 'demo', kural: 'fiyat' } satisfies KontrolMenuYaniti);
    if (yol === 'uye-gecmis') return json({ gecmis: demoUyeGecmisi(now) } satisfies UyeGecmisiYaniti);
    return json(yol === 'durum' ? demoPanel(now, await deps.demoSurum?.().catch(() => null) ?? null) : { uyeler: demoUyeler(now) });
  }
  if (!(deps.secret.length >= 32)) return fail(503, 'AsilPOS Uzaktan kurulmamış (ASILPOS_CLOUD_SECRET)', 'not_configured', 'kurulum');
  const ben = await deps.oturum();
  if (!ben) {
    if (await deps.gorunum?.()) return fail(403, 'Uzaktan yönetim için üye girişi gerekir', 'remote_admin');
    return fail(401, 'Oturum kapalı. Yeniden girin', 'unauthorized');
  }

  if (yol === 'durum') {
    const p = await panelVerisi(deps, ben);
    return p instanceof Response ? p : json(p);
  }
  // Şubelerin ayar farkı (TUT-1): salt okunur, her üye görür, sınırlı üye yalnız kendi şubelerini (ayar değiştirmez; sır ve kişisel veri yok)
  if (yol === 'ayar-farki') return json(await ayarFarkiVerisi(deps));
  // Fiyat (K5-a): Asil yönetim panelinden okunur ve oraya yazılır; kasaya komut gitmez
  if (yol === 'menu') return kontrolMenu(req, url, deps, ben, now);
  if (yol === 'komut') return komutEkle(req, deps, ben, now);
  if (yol === 'iptal') return komutIptal(req, deps, ben, now);
  // Panele kimin gireceğini yalnız sahip belirler
  if (ben.rol !== 'sahip') return fail(403, 'Panel erişimini yalnız sahip yönetir', 'not_allowed', 'erisim');
  if (yol === 'uyeler') return json({ uyeler: await uyeListesi(deps, now) });
  if (yol === 'uye-gecmis') return json({ gecmis: await uyeGecmisListesi(deps.redis) } satisfies UyeGecmisiYaniti);
  return uyeIslemi(yol, req, deps, ben, now);
}

// ─── Merkez nabzı: kasaya teslim ve sonuç ────────────────────────────────────

// ─── Hızlı komut sorusu (K1) ─────────────────────────────────────────────────

/** Hızlı sorunun tek MGET'ine (kurulum kaydıyla birlikte) eklenen anahtarlar: kuyruk işareti, son teslim, Uzaktan açık mı */
export const sinyalAnahtarlari = (id: string) => [varKey(id), teslimKey(id), izleniyorKey(id)];

/**
 * Hızlı sorunun yanıtı (api/_merkez.ts `merkez/komut-var`; shared/kontrol.ts KOMUT_SINYALI_YOLU): kasaya henüz gitmemiş
 * komut var mı ve kasa ne zaman yeniden sorsun. İşaretin değeri kuyruğa son girişin anı; son teslimden yeniyse gitmemiş
 * komut vardır. Eski bulutun yazdığı işaret (`'1'`) son teslim yoksa "var" sayılır (kasa bir nabız atar, kuyruk okunur).
 * Kasaya gitmiş ama sonucu gelmemiş komut "var" sayılmaz: kasa her soruda nabız atmaz. Redis'e ek komut yok
 */
export function komutSinyali(onceden: unknown[], _now: number): { komut: boolean; sonra: number } {
  const [rawVar, rawTeslim, rawIzleniyor] = onceden;
  const son = Number(rawVar);
  const teslim = Number(rawTeslim) || 0;
  const komut = rawVar != null && Number.isFinite(son) && son > teslim;
  return { komut, sonra: komut || rawIzleniyor != null ? SINYAL_IZLENIYOR_MS : SINYAL_BOSTA_MS };
}

/** Merkez nabzının tek MGET'ine eklenen anahtarlar: kuyruk işareti, özetin parmak izi, son teslim */
export const nabizAnahtarlari = (id: string) => [varKey(id), ozetKey(id), teslimKey(id)];

function sonuclariOku(v: unknown, now: number): KomutSonucu[] {
  if (!Array.isArray(v)) return [];
  const seen = new Set<string>();
  const out: KomutSonucu[] = [];
  for (const s of v.slice(0, SONUC_EN_COK)) {
    if (!isRecord(s) || typeof s.id !== 'string' || !KOMUT_ID_RE.test(s.id) || seen.has(s.id)) continue;
    const durum: SonucDurumu | null = s.durum === 'uygulandi' ? 'uygulandi' : s.durum === 'reddedildi' ? 'reddedildi' : null;
    if (!durum) continue;
    seen.add(s.id);
    // Kasanın saati: makul değilse bulutun saati
    const at = Number.isInteger(s.at) && (s.at as number) > 0 && (s.at as number) <= now + SAAT_PAYI_MS ? (s.at as number) : now;
    // Kasanın kendi adlarıyla özeti (yeni kasa): tek satır, kısa
    const ozet = typeof s.ozet === 'string' ? s.ozet.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, 200) : '';
    out.push({ id: s.id, durum, mesaj: typeof s.mesaj === 'string' ? s.mesaj.trim().slice(0, SONUC_MESAJ_EN_COK) : '', at, ...(ozet ? { ozet } : {}) });
  }
  return out;
}

/**
 * Denemeyi bitirme isteği (sayı isteği de) kasaya `GUN_SONU_OMRU_MS` içinde gitmediyse artık verilmez, nedeniyle geçmişe
 * düşer: sahibe "bu istek artık uygulanmaz" denmiştir, kasanın saati geride olsa da öyle kalır. Kasaya gitmiş istek (`teslim`)
 * kuyrukta kalır: sonucunu yalnız kasa bilir. Öteki işlemlerin süresini kasa denetler
 */
async function eskiyenDeneme(redis: Redis, id: string, komutlar: KomutKaydi[], rawTeslim: unknown, now: number): Promise<KomutKaydi[]> {
  const eski = komutlar.filter((k) => k.tur === 'deneme.bitir' && now - k.at > GUN_SONU_OMRU_MS && !teslimEdildi(k, rawTeslim));
  for (const k of eski) {
    // Silinemeyen o anda geri alınmıştır: satırını iptal yazar
    if (Number(await redis('HDEL', komutKey(id), k.id)) > 0) await gecmiseYaz(redis, id, [satir(k, 'reddedildi', (k.veri as Partial<DenemeBitir> | null)?.islem === 'onizle' ? DENEME_ESKIDI.onizle : DENEME_ESKIDI.bitir, now)]);
  }
  return eski.length ? komutlar.filter((k) => !eski.includes(k)) : komutlar;
}

/**
 * Nabızdaki `kontrol` (kasa → bulut; yoksa null, yanıtta alan olmaz): sonuçlar geçmişe geçer ve komut kuyruktan silinir
 * (bilinmeyen kimlik yok sayılır), kasanın özeti değiştiyse saklanır (parmak izini bulut kendisi hesaplar), yanıt kasanın
 * uygulayacağı komutları ve özet isteğini taşır. `onceden`: nabzın MGET'inde okunan `nabizAnahtarlari` değerleri
 * (ek okuma yok); kuyruk yalnız işaret varsa okunur, yazım yalnız değişince
 */
export async function nabizKontrol(redis: Redis, id: string, istek: unknown, onceden: unknown[], now: number): Promise<NabizKontrolYaniti | null> {
  if (!isRecord(istek)) return null;
  const [rawVar, rawOzet, rawTeslim] = onceden;
  let ozet = typeof rawOzet === 'string' ? rawOzet : null;
  let kuyrukVar = rawVar != null;

  const sonuclar = sonuclariOku(istek.sonuclar, now);
  if (sonuclar.length) {
    const raws = await redis('HMGET', komutKey(id), ...sonuclar.map((s) => s.id));
    const satirlar: KontrolGecmisi[] = [];
    sonuclar.forEach((s, i) => {
      const k = parse<KomutKaydi>(Array.isArray(raws) ? raws[i] : null);
      if (komutMu(k) && k.id === s.id) satirlar.push(satir(k, s.durum, s.mesaj || null, s.at, s.ozet));
    });
    if (satirlar.length) {
      await gecmiseYaz(redis, id, satirlar);
      await redis('HDEL', komutKey(id), ...satirlar.map((r) => r.id));
      kuyrukVar = true;
    }
  }

  const d = istek.durum;
  if (d !== undefined && durumGecerli(d) && Buffer.byteLength(JSON.stringify(d)) <= DURUM_EN_COK) {
    const iz = durumParmakIzi(d);
    if (iz !== ozet) {
      await redis('SET', durumKey(id), JSON.stringify(durumTemiz(d)));
      await redis('SET', ozetKey(id), iz);
      ozet = iz;
    }
  }

  let komutlar: KomutKaydi[] = [];
  if (kuyrukVar) {
    // Teslim anı kuyruk okunmadan ÖNCE yazılır: iptal ile nabız yarışırsa iptal ya komutu nabızdan önce siler ya da
    // silmeden sonra teslimi görüp komutu geri koyar (komutIptal). Okunan komutlar bu andan eski ya da payın içinde
    const teslim = Math.max(now, Date.now()) + TESLIM_PAYI_MS;
    if (!(Number(rawTeslim) >= teslim)) await redis('SET', teslimKey(id), String(teslim));
    komutlar = (await eskiyenDeneme(redis, id, await kuyruk(redis, id), rawTeslim, now)).slice(0, KUYRUK_EN_COK);
    if (!komutlar.length) await isaretTemizle(redis, id);
    else {
      // Saat farkıyla teslim anından yeni görünen komut: teslim onun anına ilerler
      const son = Math.max(...komutlar.map((k) => k.at));
      if (son > teslim) await redis('SET', teslimKey(id), String(son));
    }
  }
  return { durumIste: !ozet || ozet !== istek.ozet, komutlar };
}

// ─── Örnek görünüm (kafe bağlanmadan) ────────────────────────────────────────

/** Örnek kasanın açık anahtarı: gerçek bir RSA-2048 SPKI (özel anahtarı atıldı; örnekte PIN zaten gönderilmez) */
const DEMO_ANAHTAR =
  'MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEArLXw3k819cYdnz4YpZf2ld6drTg35RD4EwDT1Z/YYFdRcSKYOGy2zzTeaOGgcEyM+L2qhSm/hplPOGNWF6kFf1lvo1u1lXyO1lN5778r914oJRc5LYVR7Gga3RdVtFfTYoOFOOJUFFVYaxZ0wZ+AkDt7jYG1xjPcUHuXS4kkAaWHz+NxDuUxk8O3f48Hny7nKE1XqqX7zg+zqCub9Ea60+PKA7rsCWfyd7/66BIwxWZoCTjuQf0eaqfeJw4Vrvqj7TGR8SzthKXpE8rbdrBgBIysYBT/uYM832XbBIca+RU8Z8vqR2z5ygROuVXHHQEg9bPbIpZTtti/W0oHZu0SZQIDAQAB';
const DEMO_SAHIP = 'sahip@ornek.example';
const DEMO_MUDUR = 'mudur@ornek.example';

/**
 * Örnek kafe kasasının bildirmediği yetkiler: mağazaya özel ekin yetkileri (shared/profil-ekranlari.ts
 * `PROFIL_EK_YETKILERI`; o dosya api/'den yüklenemez, uzantısız içe aktarımları var). Gerçek kafe kasası rol setlerini
 * `ekYetkileriniSuz` ile süzerek gönderir; örnek de aynısını gösterir (tests/kontrol-bulut.test.ts eşitliği denetler)
 */
const DEMO_KAFEDE_YOK: readonly Permission[] = ['iade.yap', 'iade.onay', 'etiket.bas'];

/** Örnek görünümün kasa sürümü, kanal okunamazsa kullanılan sabit (gerçek sürüm kanaldan gelir) */
export const DEMO_SURUM = '0.135.1';

export function demoPanel(now: number, surum: string | null = null): KontrolPaneli {
  const dk = 60_000;
  const personel: KontrolPersonel[] = [
    { id: 'ornek-patron', ad: 'Elif Yılmaz', rol: 'patron', renk: '#1f3d2b', aktif: true, indirim: 100, sonGiris: now - 20 * 60 * dk },
    { id: 'ornek-mudur', ad: 'Burak Demir', rol: 'mudur', renk: '#2f6b4f', aktif: true, indirim: 30, sonGiris: now - 4 * 60 * dk },
    { id: 'ornek-kasa-1', ad: 'Zeynep Aksoy', rol: 'kasiyer', renk: '#c2703d', aktif: true, indirim: 10, sonGiris: now - 35 * dk },
    { id: 'ornek-kasa-2', ad: 'Can Öztürk', rol: 'kasiyer', renk: '#3d6fc2', aktif: true, indirim: 10, sonGiris: now - 95 * dk },
    { id: 'ornek-garson', ad: 'Ayşe Şahin', rol: 'garson', renk: '#8a4fb3', aktif: true, indirim: 0, sonGiris: now - 12 * dk },
  ];
  const roller: KontrolRol[] = ROLES.map((rol) => ({ rol, izinler: ROLE_DEFAULTS[rol].filter((x) => !DEMO_KAFEDE_YOK.includes(x)), ozel: false, kisi: personel.filter((p) => p.aktif && p.rol === rol).length }));
  const adlar: OzetAdlari = { personel: Object.fromEntries(personel.map((p) => [p.id, p.ad])), urun: { 'ornek-limonata': 'Ev yapımı limonata' } };
  const row = (id: string, tur: KontrolGecmisi['tur'], ozet: string, kim: string, at: number, durum: GecmisDurumu, mesaj: string | null, bitti: number | null): KontrolGecmisi => ({
    id: `k_ornek${id.padStart(15, '0')}`,
    tur,
    ozet,
    kim,
    at,
    durum,
    mesaj,
    bitti,
  });
  return {
    ben: { eposta: DEMO_SAHIP, rol: 'sahip' },
    durum: {
      v: KONTROL_SURUM,
      at: now - 3 * dk,
      acik: true,
      turler: [...HER_KASADAKI_TURLER],
      anahtar: DEMO_ANAHTAR,
      personel,
      roller,
      servisModu: 'masa',
      kapanis: { saat: '01:00', otomatik: false, otomatikSaat: 6 },
      gun: { id: 'ornek-gun', z: 128, acilis: 150_000, acan: 'Zeynep Aksoy' },
      gunSonuIptal: true,
      urunIstasyon: true,
    },
    bekleyen: [row('5', 'urun.satis', komutOzeti('urun.satis', { id: 'ornek-limonata', satista: false }, adlar), DEMO_MUDUR, now - 2 * dk, 'bekliyor', null, null)],
    gecmis: [
      row('4', 'personel.pin', komutOzeti('personel.pin', { id: 'ornek-kasa-1', pin: '' }, adlar), DEMO_SAHIP, now - 50 * dk, 'uygulandi', null, now - 47 * dk),
      row('3', 'personel.duzenle', komutOzeti('personel.duzenle', { id: 'ornek-kasa-2', indirim: 15 }, adlar), DEMO_MUDUR, now - 3 * 60 * dk, 'uygulandi', null, now - 178 * dk),
      row('2', 'personel.ekle', komutOzeti('personel.ekle', { ad: 'Deniz Kara', rol: 'garson', pin: '' }, adlar), DEMO_MUDUR, now - 26 * 60 * dk, 'reddedildi', 'Bu PIN başka bir personelde kayıtlı; başka bir PIN seçin', now - 26 * 60 * dk + 4 * dk),
      row('1', 'ayar.servis', komutOzeti('ayar.servis', { mod: 'masa' }, adlar), DEMO_SAHIP, now - 3 * 1440 * dk, 'uygulandi', null, now - 3 * 1440 * dk + 5 * dk),
    ],
    kasa: { sonGorulme: now - 2 * dk, surum: surum ?? DEMO_SURUM, build: null, gunAcik: true },
    demo: true,
  };
}

function demoUyeler(now: number): UzaktanUye[] {
  const gun = 86_400_000;
  return [
    { eposta: DEMO_SAHIP, rol: 'sahip', durum: 'aktif', sabit: true, at: now - 40 * gun, davetBitis: null },
    { eposta: DEMO_MUDUR, rol: 'yonetici', durum: 'aktif', sabit: false, at: now - 12 * gun, davetBitis: null, ikiAdim: true },
    { eposta: 'muhasebe@ornek.example', rol: 'izleyici', durum: 'davet', sabit: false, at: now - 2 * gun, davetBitis: now - 2 * gun + DAVET_OMRU_MS },
  ];
}

/** Örnek panel erişimi satırları: `demoUyeler`deki kişiler ve anlarıyla */
function demoUyeGecmisi(now: number): KontrolGecmisi[] {
  const gun = 86_400_000;
  const satiri = (sira: number, ozet: string, kim: string, at: number, subeler?: null): KontrolGecmisi => ({ id: `k_ornekuye${String(sira).padStart(12, '0')}`, tur: 'uye.islem', ozet, kim, at, durum: 'uygulandi', mesaj: null, bitti: null, ...(subeler === undefined ? {} : { subeler }) });
  return [
    satiri(4, 'Panele davet: muhasebe@ornek.example (Yalnız görür)', DEMO_SAHIP, now - 2 * gun, null),
    satiri(3, `Rol değişti: ${DEMO_MUDUR} (Yalnız görür → Yönetici)`, DEMO_SAHIP, now - 11 * gun),
    satiri(2, `Üyelik açıldı: ${DEMO_MUDUR} (Yalnız görür)`, DEMO_MUDUR, now - 12 * gun, null),
    satiri(1, `Panele davet: ${DEMO_MUDUR} (Yalnız görür)`, DEMO_SAHIP, now - 13 * gun, null),
  ];
}
