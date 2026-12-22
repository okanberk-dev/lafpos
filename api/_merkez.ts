/**
 * Merkez (Uzaktan'ın `/merkez` yolu): dükkânlar, lisans ve seçerek güncelleme. api/uzaktan.ts yolu `merkez/` ile
 * başlayan istekleri buraya verir (alt çizgili dosya Vercel'de ayrı işlev olmaz).
 *
 * Kurulum kaydı: kasa ilk açılışta gizli anahtar üretir, kurulum kimliği anahtarın özetidir (`installIdFor`; kimliği
 * bilen başkası onu kendi anahtarıyla kaydedemez). İnternete ilk çıktığında `POST merkez/kayit` ile bildirir; istek
 * kafenin ortak anahtarıyla (ASILPOS_CLOUD_SECRET) ya da şubenin kendi anahtarıyla imzalıdır, dışarıdan kimse kurulum açamaz. Merkez'de "Onay bekliyor"
 * görünür. Kayıt bir kez açılır: aynı kimliğe başka anahtar yazılamaz. Sonraki istekler (`merkez/nabiz`) kurulumun
 * kendi anahtarıyla imzalıdır (server/lib/signature.ts kuralı). Kayıt IP başına saatte 10, onay bekleyen en çok 50.
 *
 * Nabzın yanıtı kasanın lisans kaydı (bitiş tarihiyle), şube kodu, çalıştıracağı derleme (hedef) ve sahibin son "Şimdi
 * güncelle" isteği (Uzaktan yönetimin "Gün sonu al ve güncelle"sinde bağlı olduğu gün sonunun kimliğiyle,
 * `guncelleKomut`): "otomatik" dükkânda hedef kanalın son derlemesi, "ben gönderince" dükkânda sahibin son gönderdiği
 * derleme (hiç gönderilmediyse kurulu olan). Panelden kasaya giden her şey bu yanıtla gider (kasa 5 dakikada bir sorar;
 * ayrı itme yok): "Şimdi güncelle" de kasaya en geç bir sonraki nabızda ulaşır.
 *
 * Redis: `${REDIS_ONEKI}merkez:kurulum:<id>` (JSON; panelin alanları: ad, lisans, mod, hedef), `${REDIS_ONEKI}merkez:durum:<id>`
 * (JSON; nabzın alanları: son görülme, sürüm, güncelleme durumu), `${REDIS_ONEKI}merkez:kurulumlar` (kimlik kümesi),
 * `${REDIS_ONEKI}merkez:bekleyen` (onay bekleyenler). Nabız ve panel ayrı anahtara yazar: biri ötekinin değişikliğini ezmez.
 * Panel uçları yalnız sahibin gerçek oturumuyla (ortamdaki üye ya da parolalı giriş); parolasız görünümde ve panele
 * davet edilen yönetici ya da izleyicide Merkez kapalıdır (403).
 *
 * Uzaktan yönetim (api/_kontrol.ts) de bu nabızla gider: kasa isteğe `kontrol` eklerse sonuçları ve özeti alınır, yanıta
 * kuyruktaki komutlar eklenir. Kuyruk işareti ve özetin parmak izi nabzın ilk MGET'inde okunur: komut yokken nabzın
 * Redis komut sayısı aynı kalır; `kontrol` göndermeyen eski kasa yanıtta yeni alan görmez.
 */
import { createHash } from 'node:crypto';
import { type LicenseRecord, licenseState, normalizeBranchCode, ONLINE_MS, UPDATE_LABELS, updateLabel } from '../shared/lisans.js';
import { fmtTime } from '../shared/time.js';
import { HISTORY_FLAG_HASH, type HistoryStore, historyFlag, historyKey, parseHistory, readHistoryStore } from '../shared/gecmis.js';
import { komutSinyali, NABIZ_KONTROL_PAYI, nabizAnahtarlari, nabizKontrol, sinyalAnahtarlari } from './_kontrol.js';
import { type GuncellemeIstegiSonucu, SINYAL_BULUT_ARA_MS, SINYAL_IZLENIYOR_MS } from '../shared/kontrol.js';
import { subeEtiketi, subeKoduMu } from '../shared/baglanti.js';
import { REDIS_ONEKI } from '../shared/eski-adlar.js';
import type { Kafe } from './_kafe.js';
import { bilinmeyenKipler, kipEngeliNotu, kipListesi, kipSeviyesi } from '../shared/menu-kipi-uyumu.js';
import { profilEngeli, profilEngeliNotu, profilSeviyesi } from '../shared/profil.js';
import { type Sabitleme, sabitlemeOku, surumAdi, type SurumListesi } from '../shared/surum-donusu.js';
import { gerideGun, gerideKalma } from '../shared/surum-geride.js';

export interface Install {
  id: string;
  /** Kurulumun imza anahtarı (kasada üretilir); panele hiç dönmez */
  key: string;
  ad: string | null;
  createdAt: number;
  lastSeen: number | null;
  surum: string | null;
  build: number | null;
  /** `secim`: kasadaki seçim (Şimdi / Gün sonunda); null: yeni kasa, seçim yapılmadı; alan yoksa eski kasa */
  /** `kurulumUyari`: kasanın kök dosyaları ya da kısayolları güncellemeyle yenilenemedi (null/yok: sorun yok) */
  /** `sonKurulum`: kasanın son kurulum anı (ms; nabızda ISO), eski kasada yok */
  guncelleme: { durum: string; mesaj: string; yeni: { surum: string; build: number } | null; secim?: 'simdi' | 'gunsonu' | null; kurulumUyari?: string | null; sonKurulum?: number | null } | null;
  gunAcik: boolean | null;
  lisans: LicenseRecord;
  mod: 'elle' | 'otomatik';
  /** "Ben gönderince" dükkânda sahibin gönderdiği derleme */
  hedef: number | null;
  gonderildi: number | null;
  /** Sahibin verdiği şube kodu ("MRN"); eski kayıtlarda yok */
  kod?: string | null;
  /** Sahibin son "Şimdi güncelle" isteğinin anı; kasa nabzın yanıtında alır */
  guncelleIstek?: number | null;
  /**
   * İsteğin bağlı olduğu uzaktan gün sonunun komut kimliği (Uzaktan yönetim "Gün sonu al ve güncelle"); Merkez'in
   * düğmesinde null. Kasa böyle bir isteği ancak o gün sonu uygulanınca işler (server/sync/merkez.ts takeRemoteUpdate)
   */
  guncelleKomut?: string | null;
  /** Kasanın işlediğini bildirdiği son istek (nabızda `istekAlindi`) */
  istekAlindi?: number | null;
  /**
   * Kasa yalnız gönderilen derlemeyi kurar (nabızda `kesinHedef`; #83 ve sonrası). Eski kasa (alan yok) hedefi üst
   * sınır sayar: gönderilen derleme kanaldan düşünce hiç kurmaz (targetFor onu kanalın son derlemesine taşır)
   */
  kesinHedef?: boolean;
  /**
   * Menünün kaynağı (MO-51a): kasanın çalıştıracağı sürümün bilmesi gereken menü kipleri (nabızda; `site` iken boş).
   * Kanalın son sürümü bunları bilmiyorsa o sürüm bu dükkâna gönderilmez. Eski kasa alanı göndermez: boş sayılır
   */
  gerekenKipler?: string[];
  /**
   * Kasada çalışan sürümün kip yetenek seviyesi (nabızda `menuKipSeviyesi`; shared/panel-menu.ts MENU_KIP_SEVIYESI). Gereken
   * kip varken kanalın son sürümünün seviyesi bundan düşükse o sürüm gönderilmez. Eski kasa göndermez: 0
   */
  menuKipSeviyesi?: number;
  /**
   * Şube profili (KP-4, profil seviyesi; nabızda `profilSeviyesi`, shared/profil.ts): profili varsayılan olmayan kasanın
   * gerektirdiği seviye. Kanalın son sürümünün seviyesi bundan düşükse o sürüm gönderilmez. Profili varsayılan olan kasa
   * 0 gönderir, eski kasa hiç göndermez: 0, hiçbir şey engellenmez
   */
  profilSeviyesi?: number;
  /**
   * Kasanın sabitlediği sürüm (GERİ1; nabızda `sabit`): Merkez hedefi o derlemede tutar, "Şimdi güncelle" ve "Güncelleme
   * gönder" sabit kasaya gitmez. Sabitlemeyi bilmeyen eski sürüm alanı göndermez: son bildirilen korunur (önceki sürüme
   * dönülen kasa tam da böyledir)
   */
  sabit?: Sabitleme | null;
  /** Uzaktan'ın kaldırdığı sabitlemenin anı (panelin alanı): o anlı sabitleme geçersiz, yanıtta kasaya da söylenir */
  sabitKaldirildi?: number | null;
  /** Kasanın veritabanına uygulanmış son göç (nabızda `gocSon`; Uzaktan dönüşün veritabanı uyumunu gösterir) */
  gocSon?: number | null;
}

/**
 * Geçerli sabitleme: kasanın son bildirdiği, Uzaktan'dan kaldırılmamışsa. Eski sürüme dönülen kasa sabitlemeyi
 * bildirmez; Merkez'deki kayıt kalır ve kaldırılınca biter
 */
export function etkinSabit(i: Pick<Install, 'sabit' | 'sabitKaldirildi'>): Sabitleme | null {
  const s = i.sabit ?? null;
  return s && i.sabitKaldirildi !== s.at ? s : null;
}

/** Güncelleme kanalının son derlemesi (surum.json'dan, kısa değişiklik notuyla) */
export interface Release {
  version: string;
  build: number;
  date: string;
  not: string | null;
  /** Derlemenin bildiği menü kipleri (surum.json `menuKipleri`); alan yoksa null: menüsü panelden gelen kasaya gitmez */
  menuKipleri?: string[] | null;
  /** Derlemenin kip yetenek seviyesi (surum.json `menuKipSeviyesi`); alan yoksa 0 */
  menuKipSeviyesi?: number;
  /** Derlemenin profil yetenek seviyesi (surum.json `profilSeviyesi`); alan yoksa 0: profili olan kasaya gitmez */
  profilSeviyesi?: number;
}

export interface MerkezDeps {
  redis: (...cmd: (string | number)[]) => Promise<unknown>;
  /** İmzayı verilen anahtarla doğrular (api/uzaktan.ts verifyPush) */
  verify: (key: string, req: Request, url: URL, body: string) => boolean;
  /**
   * Kafenin anahtarıyla imzalı mı: ortak anahtar (ASILPOS_CLOUD_SECRET) ya da başlıktaki şubenin kendi anahtarı
   * (ASILPOS_CLOUD_SECRET_<ŞUBE>; api/_kafe.ts). Kayıt yalnız kasadan. Yanıt dönerse (şube anahtarı geçersiz, şube
   * başlığı anlaşılmadı) o yanıt aynen gider: kasa onu "bulut anahtarı tanımıyor" sanıp ortak anahtara düşmez. Kimlik
   * dönerse şube anahtarıyla gelen kayıt yalnız kendi şubesinin adını ve kodunu yazdırır
   */
  signedShared: (body: string) => boolean | Response | Kafe;
  /**
   * Dükkânların Uzaktan'daki şube bağı (api/uzaktan.ts `merkezBaglari`): seçilebilecek şubeler (kendi anahtarı olanlar),
   * okuma ve sahibin yazması. Hiçbir şubenin anahtarı yoksa verilmez: yanıt eskisi gibi
   */
  bag?: { subeler: string[]; oku: (ids: string[]) => Promise<(string | null)[]>; yaz: (id: string, sube: string | null) => Promise<void> };
  /** Panel için gerçek oturum var mı (üye ya da parolalı giriş) */
  admin: () => Promise<boolean>;
  /** Geçerli ama yönetici olmayan oturum (parolasız görünüm): 401 yerine 403 döner, uzaktan oturum düşmez */
  viewer?: () => Promise<boolean>;
  /** Kafe bağlanmadan önceki örnek gün: panel örnek listeyi salt okunur gösterir */
  demo: boolean;
  fetchRelease: () => Promise<Release | null>;
  /** Kanalın son derlemeleri (surumler.json): geride kalan kasanın ne zamandan beri geride olduğu (yoksa son derleme sayılır) */
  surumListesi?: () => Promise<SurumListesi | null>;
  now?: () => number;
  /** Patrona bildirim (api/_bildirim.ts): güncelleme sorun çıkarıp eski sürüme dönünce */
  notify?: (n: { kind: string; title: string; body: string; at: number; shop?: string | null; dukkan?: string | null }) => Promise<void>;
}

const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
/** `kural`: kodun çeşidi; arayüz iletiyi kendi dilinde ondan kurar (`hata.<kod>.<kural>`) */
const fail = (status: number, error: string, code: string, kural?: string) => json({ error, code, ...(kural ? { kural } : {}) }, status);

const SET_KEY = `${REDIS_ONEKI}merkez:kurulumlar`;
const PENDING_KEY = `${REDIS_ONEKI}merkez:bekleyen`;
const installKey = (id: string) => `${REDIS_ONEKI}merkez:kurulum:${id}`;
const statusKey = (id: string) => `${REDIS_ONEKI}merkez:durum:${id}`;
/** Silinen kurulumun mezar taşı: aynı kimlik ve anahtarla yeniden kayıtta ad, kod, lisans ve kuruluş geri gelir */
const graveKey = (id: string) => `${REDIS_ONEKI}merkez:silinen:${id}`;
const GRAVE_TTL_S = 180 * 86_400;
type Grave = Pick<Install, 'ad' | 'createdAt' | 'lisans' | 'mod' | 'kod'> & { anahtarOzet: string };
export const ID_RE = /^[a-z0-9]{20,40}$/;
const MIN_KEY = 32;
/** Kayıt: IP başına saatte en çok bu kadar; onay bekleyen kurulum en çok bu kadar */
const REGISTER_PER_HOUR = 10;
const PENDING_MAX = 50;
/** Güncelleme sorunu bildirimi bir kurulumda 6 saatte en çok bir kez */
const NOTIFY_EVERY_S = 6 * 3600;
/** Panelin listesi Redis'ten bu kadar kimlikle parça parça okunur */
const LIST_CHUNK = 100;
/** Nabzın gövdesi; uzaktan yönetimin özeti ve sonuçları için pay eklenir */
const BEAT_MAX = 20_000 + NABIZ_KONTROL_PAYI;

/** Kurulum kimliği anahtarın özetidir: kimliği bilen başkası onu kendi anahtarıyla kaydedemez (server/sync/merkez.ts) */
export const installIdFor = (key: string) => createHash('sha256').update(key).digest('hex').slice(0, 24);

/**
 * Kurulumun kayıtlı imza anahtarı ve şube kodu (kurulum yoksa ya da kayıt okunamazsa null). Dükkânın şubeye bağlanma kanıtı
 * anahtarla doğrulanır (api/_kafe.ts `dukkanKanitiTutar`): dükkân kimliği kurulum kimliğidir. Kod, kasanın kuruluşta söylediği
 * ya da sahibin yazdığı şubedir: kanıt başka şubenin kodunu taşıyan dükkânı bağlayamaz (api/uzaktan.ts `kanitlaBagla`)
 */
export async function kurulumKimligi(redis: MerkezDeps['redis'], id: string): Promise<{ key: string; kod: string | null } | null> {
  if (!ID_RE.test(id)) return null;
  try {
    const raw = (await redis('GET', installKey(id))) as string | null;
    const i = raw ? (JSON.parse(raw) as Partial<Install>) : null;
    return typeof i?.key === 'string' && i.key.length >= MIN_KEY ? { key: i.key, kod: typeof i.kod === 'string' && i.kod ? i.kod : null } : null;
  } catch {
    return null;
  }
}

/** Nabzın yazdığı alanlar (ayrı anahtar) */
type Beat = Pick<Install, 'lastSeen' | 'surum' | 'build' | 'gunAcik' | 'guncelleme' | 'istekAlindi' | 'kesinHedef' | 'gerekenKipler' | 'menuKipSeviyesi' | 'profilSeviyesi' | 'sabit' | 'gocSon'>;

function merged(raw: string | null | undefined, beat: string | null | undefined): Install | null {
  if (!raw) return null;
  try {
    return { ...(JSON.parse(raw) as Install), ...(beat ? (JSON.parse(beat) as Partial<Beat>) : {}) };
  } catch {
    return null;
  }
}

async function readInstall(deps: Pick<MerkezDeps, 'redis'>, id: string): Promise<Install | null> {
  const [raw, beat] = ((await deps.redis('MGET', installKey(id), statusKey(id))) as (string | null)[] | null) ?? [];
  return merged(raw, beat);
}
/** Panelin yazması: kurulum kaydı (nabzın alanları ayrı anahtarda; burada kalan eski değerleri onlar ezer) */
const writeInstall = (deps: Pick<MerkezDeps, 'redis'>, i: Install) => deps.redis('SET', installKey(i.id), JSON.stringify(i));

/**
 * "Şimdi güncelle": hedef kanalın son derlemesi (okunabildiyse) ve kasaya "hemen denetle" isteği. Merkez'in düğmesi ve
 * Uzaktan yönetimin "Gün sonu al ve güncelle"si (api/uzaktan.ts üzerinden) aynı yoldan: ikincisi yalnız isteği yazıyordu,
 * Merkez satırı gönderimin adımlarını göstermiyor, kasada sürüm Merkez'den gönderilmiş sayılmayıp kasiyere soruluyor ve
 * güncelleyicinin Merkez sınırı aşılıyordu (inceleme, 23 Kas 2026). `komut`: isteğin bağlı olduğu uzaktan gün sonu (kasa
 * ancak o uygulanınca işler); Merkez'in düğmesinde null. Kurulum yoksa false. Kasa bir sonraki nabızda alır; yeni sürüm
 * gün kapalıyken kurulur, gün açıkken asla (server/sync/merkez.ts takeRemoteUpdate)
 */
export async function requestUpdateNow(redis: MerkezDeps['redis'], id: string, now: number, release: Release | null, komut: string | null = null): Promise<UpdateAsk | null> {
  return (await askUpdate(redis, id, now, release, komut))?.ask ?? null;
}

async function askUpdate(redis: MerkezDeps['redis'], id: string, now: number, release: Release | null, komut: string | null): Promise<{ ask: UpdateAsk; inst: Install } | null> {
  const inst = await readInstall({ redis }, id);
  if (!inst) return null;
  const ask = updateAskFor(inst, release, true);
  // Seçilen (sabitlenen) yeni sürüm: hedef o derleme (kanalın son sürümü değil); kasa onu gün kapalıyken kurar
  const sabit = etkinSabit(inst);
  const hedef = sabit ? sabit.build : release?.build;
  if (ask === 'istendi') await writeInstall({ redis }, { ...inst, guncelleIstek: now, guncelleKomut: komut, ...(hedef != null ? { hedef, gonderildi: now } : {}) });
  return { ask, inst };
}

/**
 * AsilPOS Uzaktan'ın "Gün sonu al ve güncelle"si (api/uzaktan.ts → api/_kontrol.ts): requestUpdateNow ve sonucu panele;
 * kanalın son sürümü kasanın menü kipini bilmiyorsa (MO-51a) Merkez satırındaki not da gider, sahip neden güncellenmediğini
 * görür. Kurulum yoksa null
 */
export async function requestUpdateNowFor(redis: MerkezDeps['redis'], id: string, now: number, release: Release | null, komut: string | null): Promise<GuncellemeIstegiSonucu | null> {
  const r = await askUpdate(redis, id, now, release, komut);
  if (!r) return null;
  const s = etkinSabit(r.inst);
  return {
    sonuc: r.ask,
    not:
      r.ask === 'kip' && release
        ? uyumEngeliNotu(r.inst, release)
        : r.ask === 'sabit' && s
          ? `Kasanın sürümü sabit (${surumAdi(s)}); güncellemek için önce sabitlemeyi kaldırın`
          : r.ask === 'istendi' && s
            ? `Seçilen sürüm ${surumAdi(s)} kurulacak (son sürüm değil)`
            : null,
  };
}

/**
 * "Şimdi güncelle"nin sonucu: istendi, kasa zaten en güncel derlemede, kanalın son sürümü kasanın menü kipini
 * bilmiyor ya da şube profilini uygulayamıyor (`kip`: uyum engeli, MO-51a ve KP-4; nedeni `uyumEngeliNotu`) ya da
 * kasanın sürümü sabit (`sabit`, GERİ1): son üçünde gönderilmez
 */
export type UpdateAsk = 'istendi' | 'guncel' | 'kip' | 'sabit';

/**
 * Kanalın son sürümünün bilmediği, kasanın gerektirdiği menü kipleri (MO-51a). Kanal okunamadıysa ya da kasa `site`
 * kipindeyse (eski kasa: alan yok) boş. Sürüm alanı taşımıyorsa (bu işten önceki derleme) hiçbirini bilmez; kip
 * seviyesi kasadakinden düşükse de (kipi değiştiren PR geri alınmış) hiçbirini kasadaki biçimiyle bilmez
 */
export function kipEngeliFor(i: Pick<Install, 'gerekenKipler' | 'menuKipSeviyesi'>, release: Release | null): string[] {
  return release ? bilinmeyenKipler(i.gerekenKipler, release.menuKipleri ?? null, i.menuKipSeviyesi ?? 0, release.menuKipSeviyesi ?? 0) : [];
}

/**
 * Kanalın son sürümü kasanın şube profilini uygulayamıyor mu (KP-4, profil seviyesi; shared/profil.ts): seviyesi (alan
 * yoksa 0) kasanın gerektirdiğinden düşükse. Kanal okunamadıysa ya da kasa profilsizse (seviye 0, eski kasa) hiçbir zaman
 */
export function profilEngeliFor(i: Pick<Install, 'profilSeviyesi'>, release: Release | null): boolean {
  return !!release && profilEngeli(i.profilSeviyesi ?? 0, release.profilSeviyesi ?? 0);
}

/** Uyum engeli var mı: menü kipi (MO-51a) ya da şube profili (KP-4). İkisinde de son sürüm bu dükkâna gönderilmez */
const uyumEngeli = (i: Pick<Install, 'gerekenKipler' | 'menuKipSeviyesi' | 'profilSeviyesi'>, release: Release | null) => kipEngeliFor(i, release).length > 0 || profilEngeliFor(i, release);

/** Uyum engelinin Merkez satırındaki notu (önce menü kipi); engel yoksa null */
export function uyumEngeliNotu(i: Pick<Install, 'gerekenKipler' | 'menuKipSeviyesi' | 'profilSeviyesi'>, release: Release | null): string | null {
  if (!release) return null;
  const kipler = kipEngeliFor(i, release);
  if (kipler.length) return kipEngeliNotu(release.version, kipler, 'merkez');
  return profilEngeliFor(i, release) ? profilEngeliNotu(release.version, 'merkez') : null;
}

/**
 * Güncelleme yeniden istenir mi (sahibin isteği, 23 Kas 2026: güncel sürüm kuruluysa tekrar tekrar gönderilmesin). Kurulu
 * derleme kanalın son derlemesi ya da daha yenisiyse `guncel`: istek ve hedef yazılmaz. Kanal okunamadıysa (release
 * null) karar verilemez: istenir, kasa kendisi denetler. Bekleyen isteğin üstüne yeniden istemek serbesttir (Merkez'in
 * düğmesi gün sonuna bağlı isteği bağsız yapar; Merkez'de bekleyen satırın düğmesi zaten kapalı)
 */
export function updateAskFor(i: Pick<Install, 'build' | 'gerekenKipler' | 'menuKipSeviyesi' | 'profilSeviyesi' | 'sabit' | 'sabitKaldirildi'>, release: Release | null, sabitliKurar = false): UpdateAsk {
  if (release && i.build != null && i.build >= release.build) return 'guncel';
  const sabit = etkinSabit(i);
  // "Şimdi güncelle" (sabitliKurar): sürüm kurulu sürümden yeni bir derlemeye sabitlendiyse ("Bu sürümde kalsın") o
  // derleme istenir; kasanın güncelleyicisi kanalın son sürümünü değil onu kurar (guncelle.mjs sabitHedefi), gün açıkken
  // asla. Menü kipini sabitlerken kasa denetledi, kurarken yeniden denetler. "Güncelleme gönder" sabit kasaya gitmez
  if (sabit) return sabitliKurar && i.build != null && sabit.build > i.build ? 'istendi' : 'sabit';
  return uyumEngeli(i, release) ? 'kip' : 'istendi';
}

/**
 * Bağlı gün sonu kasaya gitmeden iptal edildi (api/_kontrol.ts komutIptal): "hemen denetle" isteği de geri alınır. Yoksa
 * kasa isteği 30 dakika gün sonunu bekleyip "kasaya ulaşmadı" diye kapatıyor, Merkez o sürece "Güncelleme istendi"
 * gösterip "Şimdi güncelle"yi kapalı tutuyordu (inceleme, 23 Kas 2026). Yalnız istek hâlâ o gün sonuna bağlıysa: arada
 * Merkez'den verilen "Şimdi güncelle" ya da yeni bir "Gün sonu al ve güncelle" geri alınmaz. Gönderilen hedef kalır
 * (reddedilen gün sonundaki gibi: sürüm olağan yoldan gün kapanınca kurulur). Dönüş: geri alındıysa true
 */
export async function withdrawLinkedUpdate(redis: MerkezDeps['redis'], id: string, komut: string): Promise<boolean> {
  const inst = await readInstall({ redis }, id);
  if (!inst || inst.guncelleKomut !== komut) return false;
  await writeInstall({ redis }, { ...inst, guncelleIstek: null, guncelleKomut: null });
  return true;
}

/** ISO zaman → ms (anlaşılmazsa null) */
const isoMs = (v: unknown) => {
  const ms = typeof v === 'string' && v.length <= 40 ? Date.parse(v) : NaN;
  return Number.isFinite(ms) ? ms : null;
};
const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : null);
const intOrNull = (v: unknown) => (Number.isInteger(v) && (v as number) > 0 ? (v as number) : null);

/**
 * Kasanın çalıştıracağı derleme: otomatikte kanalın sonu, elle gönderilende sahibin gönderdiği (yoksa null: kurulu
 * kalır). Eski kasa (`kesinHedef` yok) hedefi üst sınır sayar; gönderilen derleme kanaldan düşerse (gönderdikten sonra
 * main'e giren PR) hiç kurmaz ve panel de "gönderildi" görürdü. Ona, kurulu derlemeden yeni bir gönderim varken
 * kanalın son derlemesi söylenir: geçişte gönderilen güncelleme kaybolmaz
 */
export function targetFor(i: Pick<Install, 'mod' | 'hedef' | 'build' | 'kesinHedef' | 'gerekenKipler' | 'menuKipSeviyesi' | 'profilSeviyesi' | 'sabit' | 'sabitKaldirildi'>, release: Release | null): number | null {
  // Sürüm sabit (GERİ1): kasa sabitlenen derlemede kalır. Sabitlemeyi bilmeyen eski sürüm (önceki sürüme dönülen kasa)
  // Merkez'in hedefini üst sınır sayar (guncelle.mjs merkezCap): kanal ilerlese de o derlemeden yenisini kurmaz
  const sabit = etkinSabit(i);
  if (sabit) return sabit.build;
  // Kanalın son sürümü kasanın menü kipini bilmiyor (MO-51a) ya da şube profilini uygulayamıyor (KP-4): ona taşınmaz.
  // Başka bir gönderilmiş derleme varsa o kalır (kasa kendisi de denetler), yoksa kasa kurulu derlemesinde kalır
  if (uyumEngeli(i, release)) return i.mod !== 'otomatik' && i.hedef != null && i.hedef !== release!.build ? i.hedef : (i.build ?? i.hedef);
  if (i.mod === 'otomatik') return release?.build ?? i.hedef;
  if (!i.kesinHedef && release && i.hedef != null && i.build != null && i.hedef > i.build && release.build > i.hedef) return release.build;
  return i.hedef;
}

/** Panelin gördüğü satır: anahtar yok; lisans ve güncelleme durumu sade adıyla */
/**
 * Panelin durum etiketi (sahibin dört durumu: güncel, bekliyor, gün sonunda kurulacak, hata). Bekleyen sürümde kasadaki
 * seçim ayırır: seçim yoksa kasada soruluyor; eski kasa (`secim` alanı yok) eski etiketle
 */
export function updateStatusLabel(g: NonNullable<Install['guncelleme']>): string {
  if (g.durum === 'guncel') return 'Güncel';
  if (g.durum === 'bekliyor' && g.secim !== undefined) return g.secim === 'gunsonu' ? 'Gün sonunda kurulacak' : g.secim === 'simdi' ? 'Şimdi kuruluyor' : 'Kasada seçim bekliyor';
  return updateLabel(g.durum);
}

/**
 * Merkez'den gönderilen güncellemenin yolculuğu (dükkân satırı): "Gönderildi 22:20" → "Kasa aldı · gün sonunda
 * kurulacak" → "Kuruluyor" → "Kuruldu 22:41 · sürüm 0.3.1" ya da "Kurulamadı: <mesaj>". "Kuruldu" yalnız kasanın
 * çalışan derlemesi (yeniden açılan sunucunun nabızda bildirdiği `build`) gönderilen derlemeye vardığında. Gönderim
 * yoksa null. Eski kasa (seçim alanı yok) da aynı adımları görür; yalnız "kasa aldı"nın ardı eski etiketle
 */
export function deliveryStatus(i: Pick<Install, 'hedef' | 'gonderildi' | 'build' | 'surum' | 'guncelleme'>): { etiket: string; ton: 'info' | 'success' | 'warning' } | null {
  if (i.hedef == null || i.gonderildi == null) return null;
  const g = i.guncelleme;
  if (i.build != null && i.build >= i.hedef) {
    const at = g?.sonKurulum && g.sonKurulum >= i.gonderildi ? ` ${fmtTime(g.sonKurulum)}` : '';
    return { etiket: `Kuruldu${at}${i.surum ? ` · sürüm ${i.surum}` : ''}`, ton: 'success' };
  }
  if (g && (g.durum === 'hata' || g.durum === 'geri-dondu')) return { etiket: `Kurulamadı: ${g.mesaj || updateLabel(g.durum)}`.slice(0, 160), ton: 'warning' };
  if (g?.durum === 'kuruluyor') return { etiket: 'Kuruluyor', ton: 'info' };
  if (g?.yeni && g.yeni.build <= i.hedef && g.yeni.build > (i.build ?? 0)) {
    if (g.durum === 'indiriliyor') return { etiket: 'Kasa aldı · indiriliyor', ton: 'info' };
    if (g.secim === 'simdi') return { etiket: 'Kasa aldı · şimdi kurulacak', ton: 'info' };
    if (g.secim === 'gunsonu') return { etiket: 'Kasa aldı · gün sonunda kurulacak', ton: 'info' };
    return { etiket: `Kasa aldı · ${updateStatusLabel(g).toLocaleLowerCase('tr-TR')}`, ton: 'info' };
  }
  return { etiket: `Gönderildi ${fmtTime(i.gonderildi)}`, ton: 'info' };
}

export function installView(i: Install, release: Release | null, now: number) {
  // Kasanın son görülmesi onay anıdır: çevrimdışı kasada satış kapanmaz, panel de bunu gösterir (shared/lisans.ts)
  const lic = licenseState(i.lisans, { installedAt: i.createdAt, now, confirmedAt: i.lastSeen });
  const behind = release != null && i.build != null && i.build < release.build;
  // Uyum engeli (menü kipi ya da şube profili): son sürüm bu dükkâna gönderilmez, satırdaki not nedenini söyler
  const engelNotu = behind ? uyumEngeliNotu(i, release) : null;
  return {
    id: i.id,
    ad: i.ad,
    surum: i.surum,
    build: i.build,
    createdAt: i.createdAt,
    lastSeen: i.lastSeen,
    online: i.lastSeen != null && now - i.lastSeen < ONLINE_MS,
    gunAcik: i.gunAcik,
    guncelleme: i.guncelleme ? { durum: String(i.guncelleme.durum), mesaj: String(i.guncelleme.mesaj ?? ''), yeni: i.guncelleme.yeni ?? null, secim: i.guncelleme.secim ?? null, etiket: updateStatusLabel(i.guncelleme), kurulumUyari: i.guncelleme.kurulumUyari ?? null } : null,
    /**
     * Merkez'den gönderilen güncellemenin adımı (deliveryStatus); gönderim yoksa null. Gönderilen kanalın son sürümüyse
     * ve o sürüm sonradan dükkânın menü kipini bilmez olduysa (panel geçiş dönemini gönderimden sonra açtı) adım
     * gösterilmez: kasa o sürümü kurmaz, "Gönderildi" kalıcı olur ve `kipEngeli` notuyla çelişirdi
     */
    gonderim: engelNotu && i.hedef === release!.build ? null : deliveryStatus(i),
    lisans: { ...i.lisans, ...lic },
    mod: i.mod,
    hedef: i.hedef,
    gonderildi: i.gonderildi,
    kod: i.kod ?? null,
    guncelleIstek: i.guncelleIstek ?? null,
    /** "Şimdi güncelle" istendi, kasa henüz almadı */
    istekBekliyor: !!i.guncelleIstek && i.istekAlindi !== i.guncelleIstek,
    /**
     * Kanalda daha yeni derleme var ve kasanın çalıştıracağı derleme o değil: hiç gönderilmedi ya da gönderilen derleme
     * kanaldan düştü (kasa yalnız gönderileni kurar; kanal ilerlediyse yeniden gönderilmeli). Kanalın son sürümü kasanın
     * menü kipini bilmiyorsa bekleyen sayılmaz (gönderilemez; `kipEngeli` nedenini söyler)
     */
    bekleyen: behind && !engelNotu && !etkinSabit(i) && targetFor(i, release) !== release!.build,
    /**
     * Kanalın son sürümü bu dükkânın menü kipini bilmiyor (MO-51a) ya da şube profilini uygulayamıyor (KP-4): gönderilmez,
     * satırda bu not; yoksa null. Alanın adı eski (ekran ve eski panel onu okur)
     */
    kipEngeli: engelNotu,
    /** Sabitlenen sürüm (GERİ1) ve kasa o derlemede mi (önceki sürüme dönüldü); sabit değilse null */
    sabit: sabitGorunumu(i),
  };
}

/** Merkez satırındaki ve Uzaktan'daki sabitleme: kim, ne zaman, neden; kasa sabitlenen derlemede çalışıyorsa `donuldu` */
export function sabitGorunumu(i: Pick<Install, 'sabit' | 'sabitKaldirildi' | 'build'>) {
  const s = etkinSabit(i);
  return s ? { ...s, donuldu: i.build === s.build } : null;
}

/** Kafe bağlanmadan önce panelin örnek satırları (gerçek kurulum değil, salt okunur) */
function demoInstalls(release: Release | null, now: number) {
  const base: Install = {
    id: 'ornekkurulum00000000001',
    key: '',
    ad: 'Örnek dükkân',
    createdAt: now - 20 * 86_400_000,
    lastSeen: now - 60_000,
    surum: release?.version ?? '0.2.0',
    build: release?.build ?? null,
    guncelleme: { durum: 'guncel', mesaj: 'Güncel', yeni: null },
    gunAcik: true,
    lisans: { durum: 'aktif', bitis: null },
    mod: 'otomatik',
    hedef: release?.build ?? null,
    gonderildi: null,
  };
  return [installView(base, release, now)];
}

/** Panel kapısı: yönetici oturumu yoksa yanıt. Geçerli ama yetkisiz oturum (parolasız görünüm) 403 alır, 401 değil */
async function gate(deps: MerkezDeps): Promise<Response | null> {
  if (await deps.admin()) return null;
  // Geçerli oturum ama sahip değil: panele eklenen yönetici ya da izleyici, parolasız görünüm
  if (await deps.viewer?.()) return fail(403, 'Merkez’i yalnız panelin sahibi açar (sahibin üye girişi)', 'remote_admin', 'sahip');
  return fail(401, 'Merkez için üye girişi gerekir', 'unauthorized');
}

/** Geride kalma bildirimi bir kurulumda günde en çok bir kez */
const GERIDE_BILDIRIM_S = 86_400;
const gerideKey = (id: string) => `${REDIS_ONEKI}merkez:geride:${id}`;

async function gerideBildir(deps: MerkezDeps, id: string, i: Install, release: Release, now: number): Promise<void> {
  if (await deps.redis('GET', gerideKey(id))) return;
  const liste = (await deps.surumListesi?.().catch(() => null)) ?? null;
  const g = gerideKalma({ build: i.build, sabit: false }, release, liste?.surumler ?? null, now);
  if (!g?.uyari) return;
  if ((await deps.redis('SET', gerideKey(id), '1', 'NX', 'EX', GERIDE_BILDIRIM_S)) !== 'OK') return;
  // "Ben gönderince" dükkânda kasa gönderilmeyeni kurmaz: neden orada
  const ne = i.mod === 'otomatik' ? 'Gün kapalıyken kurulur; olmazsa Merkez’de “Şimdi güncelle”' : 'Merkez’de güncelleme gönderilmedi';
  const body = `${gerideGun(g, now)} gündür eski sürümde (${i.surum ?? 'bilinmiyor'}; son sürüm ${g.sonSurum}). ${ne}`;
  await deps.notify!({ kind: 'guncelleme', title: 'Kasa eski sürümde', body, at: now, shop: i.ad, dukkan: id });
}

/** Bütün kurulumlar (kurulum ve nabız birleşik), ada göre: Merkez'in listesi ve panelin Yönetim konsolu (O1) */
async function kurulumSatirlari(deps: Pick<MerkezDeps, 'redis'>): Promise<Install[]> {
  const ids = ((await deps.redis('SMEMBERS', SET_KEY)) as string[] | null) ?? [];
  const rows: Install[] = [];
  for (let i = 0; i < ids.length; i += LIST_CHUNK) {
    const part = ids.slice(i, i + LIST_CHUNK);
    const raws = ((await deps.redis('MGET', ...part.flatMap((id) => [installKey(id), statusKey(id)]))) as (string | null)[] | null) ?? [];
    part.forEach((_, j) => {
      const row = merged(raws[j * 2], raws[j * 2 + 1]);
      if (row) rows.push(row);
    });
  }
  rows.sort((a, b) => (a.ad ?? '￿').localeCompare(b.ad ?? '￿', 'tr') || a.createdAt - b.createdAt);
  return rows;
}

/** Panelin Yönetim konsolu (O1, api/_panel-kasa.ts): Merkez'in listesiyle aynı satırlar (anahtar yok) ve kanalın son sürümü */
export async function panelKurulumlari(deps: Pick<MerkezDeps, 'redis' | 'fetchRelease'>, now: number) {
  const release = await deps.fetchRelease();
  return { kurulumlar: (await kurulumSatirlari(deps)).map((i) => installView(i, release, now)), enYeni: release };
}

/** Tek kurulum (kurulum ve nabız birleşik); kimlik geçersizse ya da yoksa null */
export const kurulumOku = (deps: Pick<MerkezDeps, 'redis'>, id: string): Promise<Install | null> => (ID_RE.test(id) ? readInstall(deps, id) : Promise.resolve(null));

/**
 * Sürüm sabitlemesini kaldır (GERİ1): Merkez hedefi yeniden olağan yoldan (otomatikte kanalın sonu) verir; yanıtta
 * kaldırılan sabitlemenin anı kasaya gider, sabitlemeyi bilen kasa kendisindekini de kaldırır. Önceki sürüme dönülen
 * eski kasa sabitlemeyi bilmez: onu yalnız Merkez'in hedefi tutuyordu, kaldırınca olağan güncellemeyle yeni sürüme çıkar.
 * Merkez'in sahibi ve panelin Yönetim konsolu (O1) aynı yoldan
 */
export async function sabitKaldir(deps: Pick<MerkezDeps, 'redis' | 'fetchRelease'>, id: string, now: number): Promise<Response> {
  const inst = await kurulumOku(deps, id);
  if (!inst) return fail(404, 'Kurulum bulunamadı', 'not_found');
  const s = etkinSabit(inst);
  if (!s) return fail(409, 'Bu kasanın sürümü sabit değil', 'not_pinned');
  const next: Install = { ...inst, sabitKaldirildi: s.at };
  await writeInstall(deps, next);
  return json({ ok: true, kurulum: installView(next, await deps.fetchRelease(), now) });
}

// ─── Hızlı komut sorusu (K1) ─────────────────────────────────────────────────

/** Hızlı sorunun gövdesi küçüktür (`{"v":1}`): büyüğü okunmaz */
const SINYAL_GOVDE_EN_COK = 256;
/** Aynı adresten (bu Vercel örneğinde) dakikada en çok bu kadar soru: imzasız ya da bozuk istek Redis'e gitmeden durur */
const SINYAL_IP_DAKIKA = 30;
/** Bellekteki sayaçların üst sınırı: dolunca sıfırlanır (örnek başına küçük harita) */
const SINYAL_HARITA_EN_COK = 5_000;
const sinyalIp = new Map<string, { dk: number; n: number }>();
const sinyalSon = new Map<string, number>();

/** Test için: bellekteki sayaçlar sıfırlanır */
export function sinyalSayaclariniSifirla() {
  sinyalIp.clear();
  sinyalSon.clear();
}

/** Adres sınırı (imzadan ve Redis'ten önce): dakikada SINYAL_IP_DAKIKA; aşılırsa false */
function sinyalIpGecer(ip: string, now: number): boolean {
  if (sinyalIp.size > SINYAL_HARITA_EN_COK) sinyalIp.clear();
  const dk = Math.floor(now / 60_000);
  const s = sinyalIp.get(ip);
  if (!s || s.dk !== dk) {
    sinyalIp.set(ip, { dk, n: 1 });
    return true;
  }
  s.n++;
  return s.n <= SINYAL_IP_DAKIKA;
}

/** Kurulum sınırı (imza tuttuktan sonra: başkası bu kasanın sorusunu kilitleyemez): iki soru arası en az SINYAL_BULUT_ARA_MS */
function sinyalKurulumGecer(id: string, now: number): boolean {
  if (sinyalSon.size > SINYAL_HARITA_EN_COK) sinyalSon.clear();
  const son = sinyalSon.get(id);
  if (son != null && now - son >= 0 && now - son < SINYAL_BULUT_ARA_MS) return false;
  sinyalSon.set(id, now);
  return true;
}

/**
 * `POST merkez/komut-var` (K1; shared/kontrol.ts KOMUT_SINYALI_YOLU): kasanın "bana bekleyen komut var mı" sorusu. Nabızla
 * aynı imza (kurulumun kendi anahtarı, `x-laf-kurulum`); yanıt yalnız bu kurulumun kuyruğu: `{ ok, komut, sonra }`. Tek
 * Redis komutu (MGET: kurulum kaydı, kuyruk işareti, son teslim, Uzaktan açık mı); yazma yok. Kayıtlı olmayan kurulum ile
 * imzası tutmayan istek aynı 401'i alır (kimliğin kayıtlı olup olmadığı sızmaz). Sınırlar bellekte (Redis'e yük yok):
 * adres başına dakikada 30 soru (Redis'ten önce), kurulum başına 10 sn'de bir (imzadan sonra); aşan 429 ve `sonra`
 */
async function komutVar(req: Request, url: URL, deps: MerkezDeps, now: number): Promise<Response> {
  const ip = (req.headers.get('x-forwarded-for') ?? 'yok').split(',')[0]!.trim().slice(0, 64);
  if (!sinyalIpGecer(ip, now)) return json({ error: 'Çok sık soruldu; biraz sonra yeniden deneyin', code: 'rate_limited', sonra: 60_000 }, 429);
  const id = req.headers.get('x-laf-kurulum') ?? '';
  if (!ID_RE.test(id)) return fail(400, 'Kurulum kimliği yok', 'bad_body');
  const raw = await req.text();
  if (raw.length > SINYAL_GOVDE_EN_COK) return fail(413, 'Soru çok büyük', 'too_large');
  const [rawInst, ...isaret] = ((await deps.redis('MGET', installKey(id), ...sinyalAnahtarlari(id))) as (string | null)[] | null) ?? [];
  const inst = merged(rawInst, null);
  if (!inst?.key || !deps.verify(inst.key, req, url, raw)) return fail(401, 'İmza geçersiz', 'bad_signature');
  if (!sinyalKurulumGecer(id, now)) return json({ error: 'Çok sık soruldu', code: 'rate_limited', sonra: SINYAL_IZLENIYOR_MS }, 429);
  return json({ ok: true, ...komutSinyali(isaret, now) });
}

export async function merkez(req: Request, url: URL, path: string, deps: MerkezDeps): Promise<Response> {
  const now = (deps.now ?? Date.now)();

  // ─── Kasa: hızlı komut sorusu (K1; imzalı, tek okuma) ───
  if (path === 'merkez/komut-var' && req.method === 'POST') return komutVar(req, url, deps, now);

  // ─── Kasa: kayıt (kafenin ortak anahtarıyla imzalı; kurulumun kendi anahtarı burada bildirilir) ───
  if (path === 'merkez/kayit' && req.method === 'POST') {
    const raw = await req.text();
    if (raw.length > 4000) return fail(413, 'Kayıt çok büyük', 'too_large');
    const imza = deps.signedShared(raw);
    if (imza instanceof Response) return imza;
    if (!imza) return fail(401, 'İmza geçersiz', 'bad_signature');
    let body: Record<string, unknown>;
    try {
      body = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return fail(400, 'Kayıt okunamadı', 'bad_body');
    }
    const id = String(body.id ?? '');
    const key = String(body.anahtar ?? '');
    if (!ID_RE.test(id) || key.length < MIN_KEY || key.length > 200) return fail(400, 'Kurulum kimliği ya da anahtarı anlaşılamadı', 'bad_body');
    const ip = (req.headers.get('x-forwarded-for') ?? 'yok').split(',')[0]!.trim().slice(0, 64);
    const ipKey = `${REDIS_ONEKI}merkez:kayit:ip:${ip}`;
    const tries = Number(await deps.redis('INCR', ipKey));
    if (tries === 1) await deps.redis('EXPIRE', ipKey, 3600);
    if (tries > REGISTER_PER_HOUR) return fail(429, 'Çok fazla kayıt denemesi; bir saat sonra yeniden deneyin', 'rate_limited');
    // Aynı kasa yeniden bildiriyorsa (yanıtı almadan internet kesildi) sorun yok; başka anahtar kabul edilmez
    const existing = await readInstall(deps, id);
    if (existing) return existing.key === key ? json({ ok: true, yeni: false }) : fail(409, 'Bu kurulum kimliği başka bir anahtarla kayıtlı', 'install_exists');
    // Silinen kurulum aynı anahtarla dönüyor: eski (rastgele) kimliği de kabul edilir, ad, kod ve lisans geri gelir
    let grave: Grave | null = null;
    try {
      const raw = (await deps.redis('GET', graveKey(id))) as string | null;
      grave = raw ? (JSON.parse(raw) as Grave) : null;
    } catch {
      grave = null;
    }
    if (grave && grave.anahtarOzet !== installIdFor(key)) grave = null;
    // Yeni kurulumun kimliği anahtarının özeti olmalı (eski kurulumlar kayıtlı kaldıkça yukarıdan, silindiyse mezar taşıyla geçer)
    if (!grave && id !== installIdFor(key)) return fail(400, 'Kurulum kimliği anahtarla uyuşmuyor', 'bad_id');
    if (!grave && Number(await deps.redis('SCARD', PENDING_KEY)) >= PENDING_MAX) return fail(429, 'Onay bekleyen kurulum çok; önce Merkez’de bekleyenleri onaylayın ya da silin', 'too_many_pending');
    const fresh: Install = {
      id,
      key,
      ad: null,
      createdAt: now,
      lastSeen: now,
      surum: text(body.surum, 40),
      build: intOrNull(body.build),
      guncelleme: null,
      gunAcik: null,
      lisans: { durum: 'bekliyor' },
      // Yeni dükkân kendiliğinden güncellenir (TUT-1: "elle" başlayan dükkân Merkez'den gönderilmedikçe eski sürümde
      // kalıyordu, iki şube ayrı sürümlerde). Sahip Merkez'de "Ben gönderince"ye çevirebilir; silinip geri gelen dükkân
      // eski seçimini korur (mezar taşı)
      mod: 'otomatik',
      hedef: null,
      gonderildi: null,
    };
    // Kasa kendi kuruluş anını söyler (internete geç çıkan kurulumun deneme süresi kuruluştan sayılır); gelecekte olamaz
    const installedAt = intOrNull(body.kurulus);
    if (installedAt && installedAt <= now) fresh.createdAt = installedAt;
    // ladmin'den kurulan kasa şubesinin adını ve kodunu söyler (server/sync/kurulum-kodu.ts): dükkân bu adla açılır,
    // sahip yine onaylar. Geçersiz kod düşer (ad kalır)
    const sube = body.sube && typeof body.sube === 'object' ? (body.sube as Record<string, unknown>) : null;
    // Şube anahtarıyla imzalı kayıt yalnız kendi şubesinin kodunu taşır; uymuyorsa ad ve kod yazılmaz, sahip
    // Merkez'den verir
    if (sube && !(typeof imza === 'object' && imza.kendi && !subeKoduMu(sube.kod, imza.sube ?? ''))) {
      fresh.ad = text(sube.ad, 60) || null;
      const kod = normalizeBranchCode(sube.kod);
      if (kod) fresh.kod = kod;
    }
    if (grave) Object.assign(fresh, { ad: grave.ad, createdAt: grave.createdAt, lisans: grave.lisans, mod: grave.mod, kod: grave.kod ?? null });
    if ((await deps.redis('SET', installKey(id), JSON.stringify(fresh), 'NX')) === 'OK') {
      await deps.redis('SADD', SET_KEY, id);
      if (fresh.lisans.durum === 'bekliyor') await deps.redis('SADD', PENDING_KEY, id);
      if (grave) await deps.redis('DEL', graveKey(id));
      return json({ ok: true, yeni: true });
    }
    const raced = await readInstall(deps, id);
    if (raced && raced.key === key) return json({ ok: true, yeni: false });
    return fail(409, 'Bu kurulum kimliği başka bir anahtarla kayıtlı', 'install_exists');
  }

  // ─── Kasa: imzalı nabız ───
  if (path === 'merkez/nabiz' && req.method === 'POST') {
    const id = req.headers.get('x-laf-kurulum') ?? '';
    if (!ID_RE.test(id)) return fail(400, 'Kurulum kimliği yok', 'bad_body');
    const raw = await req.text();
    if (raw.length > BEAT_MAX) return fail(413, 'Nabız çok büyük', 'too_large');
    // Kurulum, nabız kaydı ve uzaktan yönetimin işaretleri (kuyruk, özet, teslim) tek okumada
    // Geçmiş ciro (shared/gecmis.ts) de aynı okumada: kasa kendi patron panelinde AsilPOS öncesi günleri görsün
    const [rawInst, rawBeat, rawGecmis, ...kontrolOnce] = ((await deps.redis('MGET', installKey(id), statusKey(id), historyKey(id), ...nabizAnahtarlari(id))) as (string | null)[] | null) ?? [];
    const inst = merged(rawInst, rawBeat);
    if (!inst) return fail(404, 'Kurulum kayıtlı değil', 'not_registered');
    if (!deps.verify(inst.key, req, url, raw)) return fail(401, 'İmza geçersiz', 'bad_signature');
    let body: Record<string, unknown>;
    try {
      body = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return fail(400, 'Nabız okunamadı', 'bad_body');
    }
    const g = body.guncelleme as Record<string, unknown> | null | undefined;
    const yeni = g?.yeni as { surum?: unknown; build?: unknown } | null | undefined;
    // Bilinen durumlar saklanır (panel adıyla gösterir); başka metin "bilinmiyor" olur
    const durum = g && typeof g.durum === 'string' && Object.hasOwn(UPDATE_LABELS, g.durum) ? g.durum : 'bilinmiyor';
    const beat: Beat = {
      lastSeen: now,
      surum: text(body.surum, 40) ?? inst.surum,
      build: intOrNull(body.build) ?? inst.build,
      gunAcik: typeof body.gunAcik === 'boolean' ? body.gunAcik : inst.gunAcik,
      istekAlindi: intOrNull(body.istekAlindi) ?? inst.istekAlindi ?? null,
      kesinHedef: body.kesinHedef === true,
      // Menünün kaynağı (MO-51a); eski kasa göndermez: boş (bugünkü davranış)
      gerekenKipler: kipListesi(body.gerekenKipler) ?? [],
      menuKipSeviyesi: kipSeviyesi(body.menuKipSeviyesi),
      // Şube profili (KP-4): profili varsayılan olmayan kasanın gerektirdiği seviye; profilsiz ya da eski kasa: 0
      profilSeviyesi: profilSeviyesi(body.profilSeviyesi),
      // Sürüm sabitleme ve veritabanının son göçü (GERİ1). Alan yoksa (eski sürüm) son bildirilen kalır: önceki sürüme
      // dönülen kasa sabitlemeyi bildirmez, Merkez onu korur
      sabit: 'sabit' in body ? sabitlemeOku(body.sabit) : (inst.sabit ?? null),
      gocSon: 'gocSon' in body ? (Number.isSafeInteger(body.gocSon) && (body.gocSon as number) > 0 ? (body.gocSon as number) : null) : (inst.gocSon ?? null),
      guncelleme:
        g && typeof g === 'object'
          ? { durum, mesaj: text(g.mesaj, 300) ?? '', yeni: yeni && typeof yeni.surum === 'string' && intOrNull(yeni.build) ? { surum: yeni.surum.slice(0, 40), build: yeni.build as number } : null, ...('secim' in g ? { secim: g.secim === 'simdi' || g.secim === 'gunsonu' ? (g.secim as 'simdi' | 'gunsonu') : null } : {}), kurulumUyari: text(g.kurulumUyari, 300) || null, sonKurulum: isoMs(g.sonKurulum) }
          : inst.guncelleme,
    };
    // Nabız yalnız kendi alanlarını yazar (tek komut): panelin aynı anda verdiği lisans ya da hedef ezilmez
    await deps.redis('SET', statusKey(id), JSON.stringify(beat));
    // Uzaktan yönetim yalnız `kontrol` gönderen kasada. Bir aksaklık lisans nabzını düşürmez: alan yanıtta olmaz, kasa
    // bildirmediği sonuçları saklar ve sonraki nabızda yeniden gönderir
    const kontrol = await nabizKontrol(deps.redis, id, body.kontrol, kontrolOnce, now).catch(() => null);
    // Yanıt panelin son yazdığı kayıttan (kanal okunurken değişmiş olabilir)
    const release = await deps.fetchRelease();
    const fresh = await readInstall(deps, id);
    const next: Install = { ...(fresh ?? inst), ...beat };
    // Güncelleme sorun çıkardı (eski sürüme dönüldü): onaylı dükkânda patrona haber. Metin sabit (kasanın yazdığı
    // ileti yalnız panelde görünür), dükkânın adı sahibin verdiği; aynı kurulum 6 saatte en çok bir kez
    const failedNow = durum === 'geri-dondu' || durum === 'hata';
    if (failedNow && inst.guncelleme?.durum !== durum && next.lisans.durum === 'aktif' && deps.notify) {
      if ((await deps.redis('SET', `${REDIS_ONEKI}merkez:bildirim:${id}`, '1', 'NX', 'EX', NOTIFY_EVERY_S)) === 'OK') {
        const body = durum === 'geri-dondu' ? 'Yeni sürüm kurulamadı; eski sürüm çalışıyor' : 'Güncelleme sorun çıkardı; ayrıntı Merkez’de';
        await deps.notify({ kind: 'guncelleme', title: 'Güncelleme sorunu', body, at: now, shop: next.ad, dukkan: id }).catch(() => undefined);
      }
    }
    // Kasa iki gündür yeni sürümü kurmadı (TUT-1): onaylı dükkânda patrona günde en çok bir kez. Sabitlenmiş sürüm
    // (sahibin "Bu sürümde kalsın"ı) geride sayılmaz. Kanalın listesi yalnız geride olan kasada ve bugün haber
    // gitmediyse okunur (bellekte bir dakika)
    if (deps.notify && next.lisans.durum === 'aktif' && release && next.build != null && next.build < release.build && !etkinSabit(next)) {
      await gerideBildir(deps, id, next, release, now).catch(() => undefined);
    }
    // Geçmiş ciro yalnız kasadakinden farklıysa gider (kasa elindekinin anını `gecmisAt` ile söyler); kayıt silindiyse null.
    // Kaynağın adı da gider (kasanın Raporlar'ı günleri "ModPOS" diye etiketler)
    const gecmisStore = readHistoryStore(rawGecmis);
    const gecmisAt = gecmisStore ? gecmisStore.at : null;
    // Kasanın -1'i: elindeki kopya kaynağın adını taşımıyor (eski sürüm); kayıt varsa yeniden, yoksa silindi diye gider
    const kasaGecmisAt = Number.isInteger(body.gecmisAt) ? (body.gecmisAt as number) : null;
    const gecmis = (gecmisAt ?? 0) !== (kasaGecmisAt ?? 0) && 'gecmisAt' in body ? { gecmis: gecmisStore ? { at: gecmisAt, kaynak: gecmisStore.kaynak, gunler: gecmisStore.gunler } : null } : {};
    // `guncelleKomut`: isteğin bağlı olduğu uzaktan gün sonu (eski kasa alanı görmez, isteği hemen işler)
    // `sabit`: Merkez'in tuttuğu sabitleme (kasa önceki sürüme dönüşü ancak bunu görünce başlatır); `sabitKaldirildi`:
    // Uzaktan'ın kaldırdığı sabitlemenin anı (kasa kendisindekini kaldırır). Eski kasa ikisini de yok sayar
    const sabit = etkinSabit(next);
    return json({ ok: true, ad: next.ad, kod: next.kod ?? null, lisans: next.lisans, mod: next.mod, hedef: targetFor(next, release), guncelleIstek: next.guncelleIstek ?? null, guncelleKomut: next.guncelleKomut ?? null, at: now, sabit: sabit ? { build: sabit.build, at: sabit.at } : null, sabitKaldirildi: next.sabitKaldirildi ?? null, ...gecmis, ...(kontrol ? { kontrol } : {}) });
  }

  // ─── Panel ───
  if (path === 'merkez/kurulumlar' && req.method === 'GET') {
    const release = await deps.fetchRelease();
    if (deps.demo) return json({ kurulumlar: demoInstalls(release, now), enYeni: release, demo: true });
    const denied = await gate(deps);
    if (denied) return denied;
    const rows = await kurulumSatirlari(deps);
    const baglar = await deps.bag?.oku(rows.map((i) => i.id));
    return json({ kurulumlar: rows.map((i, n) => ({ ...installView(i, release, now), ...(baglar ? { bag: baglar[n] ?? null } : {}) })), enYeni: release, ...(deps.bag ? { bagSubeleri: deps.bag.subeler } : {}) });
  }

  if (req.method === 'POST' && (path === 'merkez/kurulum' || path === 'merkez/gonder' || path === 'merkez/simdi-guncelle' || path === 'merkez/sil' || path === 'merkez/gecmis' || path === 'merkez/sabit-kaldir' || path === 'merkez/bag')) {
    if (deps.demo) return fail(403, 'Örnek görünümde değişiklik yapılmaz', 'remote_readonly');
    const denied = await gate(deps);
    if (denied) return denied;
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;

    // Kaydı sil: bilinmeyen ya da artık kullanılmayan kurulum. Lisansı aktif kurulum silinmez (önce pasife alınır).
    // Mezar taşı kalır: kasa hâlâ çalışıyorsa sonraki nabızda aynı kimlikle, adı, kodu ve lisansıyla yeniden kaydolur
    if (path === 'merkez/sil') {
      const id = String(body.id ?? '');
      if (!ID_RE.test(id)) return fail(400, 'Kurulum kimliği anlaşılamadı', 'bad_body');
      const inst = await readInstall(deps, id);
      if (inst?.lisans.durum === 'aktif') return fail(400, 'Lisansı aktif kurulum silinmez; önce pasife alın', 'license_active');
      if (inst?.key) {
        const grave: Grave = { ad: inst.ad, createdAt: inst.createdAt, lisans: inst.lisans, mod: inst.mod, kod: inst.kod ?? null, anahtarOzet: installIdFor(inst.key) };
        await deps.redis('SET', graveKey(id), JSON.stringify(grave), 'EX', GRAVE_TTL_S);
      }
      await deps.redis('DEL', installKey(id), statusKey(id));
      await deps.redis('SREM', SET_KEY, id);
      await deps.redis('SREM', PENDING_KEY, id);
      return json({ ok: true });
    }

    if (path === 'merkez/sabit-kaldir') return sabitKaldir(deps, String(body.id ?? ''), now);

    // Uzaktan bağı (docs/07-UZAKTAN-ERISIM.md §6): sahip kasanın dükkânını bir şubeye bağlar ya da bağı kaldırır. Kasanın
    // kendi kanıtı bağı değiştiremediğinde (`BAG_RED_KODU`) tek yol budur. Yalnız kendi anahtarı olan şube seçilir. Bağ
    // kaldırılınca dükkân bağsız olur: kasanın sonraki kanıtı kurallara uyuyorsa yeniden bağlar
    if (path === 'merkez/bag') {
      const id = String(body.id ?? '');
      if (!ID_RE.test(id) || !(await readInstall(deps, id))) return fail(404, 'Kurulum bulunamadı', 'not_found');
      const sube = body.sube == null || body.sube === '' ? null : subeEtiketi(body.sube);
      if (!deps.bag || (body.sube && !sube) || (sube && !deps.bag.subeler.includes(sube))) return fail(400, 'Bu şubenin Uzaktan’da kendi anahtarı yok', 'bad_branch');
      await deps.bag.yaz(id, sube);
      return json({ ok: true, bag: sube });
    }

    // Geçmiş ciro (shared/gecmis.ts): dükkânın AsilPOS'tan önceki kasa programında kalan günleri. Bulutta ayrı anahtarda
    // durur, kasaya gitmez; boş liste kaydı siler. Uzaktan'ın kıyasları ve raporları o günleri de görür
    if (path === 'merkez/gecmis') {
      const id = String(body.id ?? '');
      if (!ID_RE.test(id) || !(await readInstall(deps, id))) return fail(404, 'Kurulum bulunamadı', 'not_found');
      const days = parseHistory(body.gunler);
      if (typeof days === 'string') return fail(400, days, 'bad_body');
      if (!days.length) {
        await deps.redis('DEL', historyKey(id));
        await deps.redis('HDEL', HISTORY_FLAG_HASH, historyFlag(id));
        return json({ ok: true, gun: 0, ciro: 0 });
      }
      const store: HistoryStore = { v: 1, kaynak: text(body.kaynak, 40) || 'Önceki kasa programı', at: Date.now(), gunler: days };
      await deps.redis('SET', historyKey(id), JSON.stringify(store));
      await deps.redis('HSET', HISTORY_FLAG_HASH, historyFlag(id), String(store.at));
      return json({ ok: true, gun: days.length, ciro: days.reduce((a, d) => a + d.ciro, 0), ilk: days[0]!.date, son: days[days.length - 1]!.date });
    }

    if (path === 'merkez/kurulum') {
      const id = String(body.id ?? '');
      const inst = ID_RE.test(id) ? await readInstall(deps, id) : null;
      if (!inst) return fail(404, 'Kurulum bulunamadı', 'not_found');
      const next: Install = { ...inst };
      if ('ad' in body) next.ad = text(body.ad, 60) || null;
      if ('kod' in body) {
        const kod = normalizeBranchCode(body.kod);
        if (kod === undefined) return fail(400, 'Şube kodu yalnız harf, rakam ve tire olabilir; en çok 12 karakter', 'bad_body', 'subeKodu');
        next.kod = kod;
      }
      if (body.mod === 'elle' || body.mod === 'otomatik') next.mod = body.mod;
      if (body.lisans === 'aktif') {
        const bitis = body.bitis == null || body.bitis === '' ? null : String(body.bitis);
        if (bitis != null && !/^\d{4}-\d{2}-\d{2}$/.test(bitis)) return fail(400, 'Bitiş tarihi anlaşılamadı', 'bad_body', 'bitis');
        next.lisans = { durum: 'aktif', bitis };
      } else if (body.lisans === 'pasif') {
        // Zaten pasifse uyarı süresi baştan başlamaz
        next.lisans = { durum: 'pasif', pasifAt: inst.lisans.durum === 'pasif' ? (inst.lisans.pasifAt ?? now) : now };
      } else if (body.lisans === 'bekliyor') {
        next.lisans = { durum: 'bekliyor' };
      }
      await writeInstall(deps, next);
      // Sahip karar verdi: onay bekleyenler sınırından düşer
      if (next.lisans.durum !== 'bekliyor') await deps.redis('SREM', PENDING_KEY, id);
      return json({ ok: true, kurulum: installView(next, await deps.fetchRelease(), now) });
    }

    const ids = Array.isArray(body.ids) ? body.ids.filter((x): x is string => typeof x === 'string' && ID_RE.test(x)).slice(0, 200) : [];
    if (!ids.length) return fail(400, 'Dükkân seçin', 'bad_body', 'dukkan');
    const release = await deps.fetchRelease();

    // Şimdi güncelle (requestUpdateNow): hedef kanalın son derlemesi ve kasaya "hemen denetle" isteği
    if (path === 'merkez/simdi-guncelle') {
      let asked = 0;
      let current = 0;
      let kip = 0;
      let sabit = 0;
      for (const id of ids) {
        const r = await requestUpdateNow(deps.redis, id, now, release);
        if (r === 'istendi') asked++;
        else if (r === 'guncel') current++;
        else if (r === 'kip') kip++;
        else if (r === 'sabit') sabit++;
      }
      return json({ ok: true, istenen: asked, guncel: current, kipEngeli: kip, sabit, build: release?.build ?? null, surum: release?.version ?? null });
    }

    // Güncelleme gönder: seçilen dükkânların hedefi kanalın son derlemesi
    if (!release) return fail(503, 'Güncelleme kanalı okunamadı; biraz sonra yeniden deneyin', 'no_release');
    let sent = 0;
    let current = 0;
    let kip = 0;
    let sabit = 0;
    for (const id of ids) {
      const inst = await readInstall(deps, id);
      if (!inst) continue;
      // En güncel derleme kuruluysa yeniden gönderilmez ("Gönderildi" adımı açılmaz); kanalın son sürümü dükkânın menü
      // kipini bilmiyorsa (MO-51a) ya da şube profilini uygulayamıyorsa (KP-4) da gönderilmez
      const ask = updateAskFor(inst, release);
      if (ask !== 'istendi') {
        if (ask === 'guncel') current++;
        else if (ask === 'sabit') sabit++;
        else kip++;
        continue;
      }
      await writeInstall(deps, { ...inst, hedef: release.build, gonderildi: now });
      sent++;
    }
    return json({ ok: true, gonderilen: sent, guncel: current, kipEngeli: kip, sabit, build: release.build, surum: release.version });
  }

  return fail(404, "Merkez'de böyle bir uç yok", 'not_found');
}
