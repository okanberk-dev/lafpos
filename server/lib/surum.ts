import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { type Dil, VARSAYILAN_DIL } from '@shared/dil';
import { type Sabitleme, sabitlemeOku } from '@shared/surum-donusu';
import type { KapanisGuncellemesi } from '@shared/kapanis-guncellemesi';
import { resolve } from 'node:path';
import { env, ROOT } from '../env';

/**
 * Kurulu sürüm ve otomatik güncellemenin durumu (Windows kurulumu). Kurulumun app\package.json'ı derleme numarasını
 * taşır (scripts/kasa/windows/kurulum/paket.mjs); git ile çalışan sunucuda yalnız sürüm vardır. Güncelleyici
 * (bekçi, guncelle.mjs) durumunu veri klasöründeki guncelleme/durum.json'a yazar; sunucu yalnız okur.
 */
export interface Installed {
  version: string;
  /** HEAD commit'inin unix zamanı (sn); git ile çalışan sunucuda yok */
  build: number | null;
  /** Derlemenin commit'i (kısa özet, 7 hane; kurulumun app\package.json'ında); git ile çalışan sunucuda yok. Yalnız ekranda görünür, güncelleme kararına girmez */
  commit: string | null;
}

let installed: Installed | null = null;

/** package.json'un içeriği → kurulu sürüm (saf; beklenmeyen değer düşer) */
export function parseInstalled(p: unknown): Installed {
  const o = (p && typeof p === 'object' ? p : {}) as { version?: unknown; build?: unknown; commit?: unknown };
  return {
    version: typeof o.version === 'string' ? o.version : '',
    build: Number.isInteger(o.build) ? (o.build as number) : null,
    commit: typeof o.commit === 'string' && /^[0-9a-f]{7,40}$/i.test(o.commit) ? o.commit.slice(0, 7).toLowerCase() : null,
  };
}

export function installedVersion(): Installed {
  if (installed) return installed;
  try {
    installed = parseInstalled(JSON.parse(readFileSync(resolve(ROOT, 'package.json'), 'utf8')));
  } catch {
    // Tarayıcı demosunda disk yok
    installed = { version: '', build: null, commit: null };
  }
  return installed;
}

const UPDATE_STATES = ['guncel', 'indiriliyor', 'bekliyor', 'kuruluyor', 'geri-dondu', 'hata', 'kapali'] as const;
export type UpdateState = (typeof UPDATE_STATES)[number];

export interface UpdateStatus {
  durum: UpdateState;
  mesaj: string;
  yeni: { surum: string; build: number } | null;
  sonKontrol: string | null;
  sonBasariliKontrol: string | null;
  sonHata: { mesaj: string; at: string } | null;
  sonKurulum: string | null;
  /** Son "Şimdi güncelle" isteğini güncelleyicinin aldığı an */
  sonIstek: string | null;
  guncellendi: string | null;
  /** Kurulumun kök dosyaları ya da kısayolları yenilenemedi (bekçi, kurulum-yenile.mjs): "Kurulumu yenileyin" */
  kurulumUyari: string | null;
  /** Son önceki sürüme dönüşün izi (GERİ1; güncelleyici yazar); yoksa null */
  donus: DonusIzi | null;
}

/** Güncelleyicinin yazdığı son dönüş: sürüyor, tamam, başarısız (dönülen sürüm açılmadı) ya da reddedildi */
export interface DonusIzi {
  build: number;
  surum: string;
  at: string | null;
  durum: 'suruyor' | 'tamam' | 'basarisiz' | 'reddedildi';
  mesaj: string;
}
const DONUS_DURUMLARI = ['suruyor', 'tamam', 'basarisiz', 'reddedildi'] as const;

const str = (v: unknown) => (typeof v === 'string' ? v : null);

/** durum.json (bozuk ya da yoksa null): yalnız ekranın gösterdiği alanlar, beklenmeyen değer düşer */
export function readUpdateStatus(dataDir = env.dataDir): UpdateStatus | null {
  let raw: Record<string, unknown>;
  try {
    raw = JSON.parse(readFileSync(resolve(dataDir, 'guncelleme', 'durum.json'), 'utf8')) as Record<string, unknown>;
  } catch {
    return null;
  }
  if (!raw || typeof raw !== 'object' || !UPDATE_STATES.includes(raw.durum as UpdateState)) return null;
  const yeni = raw.yeni as { surum?: unknown; build?: unknown } | null;
  const hata = raw.sonHata as { mesaj?: unknown; at?: unknown } | null;
  return {
    durum: raw.durum as UpdateState,
    mesaj: (str(raw.mesaj) ?? '').slice(0, 400),
    yeni: yeni && typeof yeni.surum === 'string' && Number.isInteger(yeni.build) ? { surum: yeni.surum, build: yeni.build as number } : null,
    sonKontrol: str(raw.sonKontrol),
    sonBasariliKontrol: str(raw.sonBasariliKontrol),
    sonHata: hata && typeof hata.mesaj === 'string' ? { mesaj: hata.mesaj.slice(0, 400), at: str(hata.at) ?? '' } : null,
    sonKurulum: str(raw.sonKurulum),
    sonIstek: str(raw.sonIstek),
    guncellendi: str(raw.guncellendi),
    kurulumUyari: str(raw.kurulumUyari)?.slice(0, 300) || null,
    donus: donusIzi(raw.donus),
  };
}

function donusIzi(v: unknown): DonusIzi | null {
  const d = v as { build?: unknown; surum?: unknown; at?: unknown; durum?: unknown; mesaj?: unknown } | null;
  if (!d || typeof d !== 'object' || !Number.isInteger(d.build) || !DONUS_DURUMLARI.includes(d.durum as DonusIzi['durum'])) return null;
  return { build: d.build as number, surum: (str(d.surum) ?? '').slice(0, 40), at: str(d.at), durum: d.durum as DonusIzi['durum'], mesaj: (str(d.mesaj) ?? '').slice(0, 300) };
}

// ─── Sürüm sabitleme (GERİ1) ─────────────────────────────────────────────────

/**
 * Veri klasöründe guncelleme/sabit.json: sabitlenen derleme. Güncelleyici (guncelle.mjs readSabit) ondan yenisini kurmaz;
 * önceki sürüme dönüşte sunucu yazar ("Sürümü sabitle" de), "Sabitlemeyi kaldır" siler; dönüş kurulmazsa güncelleyici
 * siler. Nabızla Merkez'e gider: sabitlemeyi bilmeyen eski sürümü Merkez'in hedefi tutar
 */
const sabitFile = (dataDir: string) => resolve(dataDir, 'guncelleme', 'sabit.json');

export function readSabit(dataDir = env.dataDir): Sabitleme | null {
  try {
    return sabitlemeOku(JSON.parse(readFileSync(sabitFile(dataDir), 'utf8')));
  } catch {
    return null;
  }
}

export function writeSabit(s: Sabitleme, dataDir = env.dataDir) {
  mkdirSync(resolve(dataDir, 'guncelleme'), { recursive: true });
  const file = sabitFile(dataDir);
  writeFileSync(`${file}.tmp`, `${JSON.stringify(s)}\n`);
  renameSync(`${file}.tmp`, file);
}

export function clearSabit(dataDir = env.dataDir) {
  try {
    rmSync(sabitFile(dataDir), { force: true });
  } catch {
    /* tarayıcı demosu */
  }
}

/** Kasanın menü kipi (MO-51a): güncelleyicinin ve kurulum dosyalarının okuduğu kayıt */
export interface MenuKipiKaydi {
  /** Kayıttaki kip (`site`, `karma`, `panel`; bu sürümün tanımadığı değer olduğu gibi) */
  kip: string;
  /** Gün kapanınca uygulanacak kip; yoksa null */
  bekleyen: string | null;
  /**
   * Kasada çalışan sürümün kip yetenek seviyesi (shared/panel-menu.ts MENU_KIP_SEVIYESI): kip `site` değilken seviyesi
   * bundan düşük sürüm kurulmaz
   */
  seviye: number;
}

/**
 * Veri klasöründe guncelleme/menu-kipi.json: menünün kaynağı. Bekçinin güncelleyicisi (guncelle.mjs readMenuKipi),
 * kurulum dosyası (asilpos.nsi) ve siteden kurulum (web-kurucu.ps1) okur; kip `site` değilse o kipi bilmeyen sürümü
 * kurmaz (shared/menu-kipi-uyumu.ts). Geçici dosyadan taşınır (yarım okunmaz). Yazılamazsa (tarayıcı demosu, disk) false
 */
export function writeMenuKipi(k: MenuKipiKaydi, dataDir = env.dataDir, now = Date.now()): boolean {
  try {
    mkdirSync(resolve(dataDir, 'guncelleme'), { recursive: true });
    const file = resolve(dataDir, 'guncelleme', 'menu-kipi.json');
    writeFileSync(`${file}.tmp`, `${JSON.stringify({ kip: k.kip, bekleyen: k.bekleyen, seviye: k.seviye, at: new Date(now).toISOString() })}\n`);
    renameSync(`${file}.tmp`, file);
    return true;
  } catch {
    return false;
  }
}

/**
 * Veri klasöründe guncelleme/profil.json: kasanın gerektirdiği profil seviyesi (KP-4; shared/profil.ts PROFIL_SEVIYESI).
 * Bekçinin güncelleyicisi (guncelle.mjs readProfil), kurulum dosyası (asilpos.nsi) ve siteden kurulum (web-kurucu.ps1)
 * okur; seviyesi bundan düşük sürümü kurmaz. Menü kipinin kaydından (menu-kipi.json) ayrıdır. Yalnız profil varsayılan
 * değilken yazılır; `seviye` 0 (profil varsayılan ya da hiç gelmemiş) dosyayı siler: dosya yoksa hiçbir şey engellenmez.
 * Geçici dosyadan taşınır (yarım okunmaz). Yazılamazsa (tarayıcı demosu, disk) false.
 * `dil`: şubenin dili, yalnız Türkçe değilse (docs/10-DIL.md). Bekçi, kısayollar ve kurulum betikleri metinlerini ondan
 * seçer (kurulum-yenile.mjs kasaDili); alan yoksa, bozuksa ya da eski sunucudan kalmaysa Türkçe. Seviye kuralına girmez
 */
export function writeProfilSeviyesi(seviye: number, dataDir = env.dataDir, now = Date.now(), dil: Dil = VARSAYILAN_DIL): boolean {
  try {
    const file = resolve(dataDir, 'guncelleme', 'profil.json');
    if (seviye <= 0) {
      rmSync(file, { force: true });
      return true;
    }
    mkdirSync(resolve(dataDir, 'guncelleme'), { recursive: true });
    writeFileSync(`${file}.tmp`, `${JSON.stringify({ seviye, ...(dil !== VARSAYILAN_DIL ? { dil } : {}), at: new Date(now).toISOString() })}\n`);
    renameSync(`${file}.tmp`, file);
    return true;
  } catch {
    return false;
  }
}

/** "Şimdi güncelle" isteği: bekçi (bekci.mjs) dosyayı 2 sn'de bir arar, alınca siler */
export interface UpdateRequest {
  at: number;
  by: string;
  /** Gün açıkken de hemen kur (patron onayladı); değilse gün kapanınca */
  simdi: boolean;
  /** Önceki sürüme bilinçli dönüş (GERİ1): bu derlemeye dön; denetimleri sunucu yaptı */
  donus?: { build: number; surum: string };
}

const requestFile = (dataDir: string) => resolve(dataDir, 'guncelleme', 'istek.json');

export function writeUpdateRequest(req: UpdateRequest, dataDir = env.dataDir) {
  mkdirSync(resolve(dataDir, 'guncelleme'), { recursive: true });
  const file = requestFile(dataDir);
  writeFileSync(`${file}.tmp`, JSON.stringify(req));
  renameSync(`${file}.tmp`, file);
}

/**
 * Gün sonu alındı (KAPANIŞTA-GÜNCELLE, 4 Aralık 2026): bekçiye "gün kapandı, bekleyen güncellemeyi şimdi kur" denir
 * (`by: 'gun-sonu'`; bekci.mjs → guncelle.mjs dayClosed). Elle istek değildir: Merkez'in hedefi ve sabitleme geçerli,
 * otomatik güncelleme kapalıyken bekçi yok sayar. Windows kurulumu değilse (bekçi yok) ya da bekçinin henüz almadığı bir
 * istek varsa ("Şimdi güncelle") yazılmaz. Yazılamazsa (disk) sessizce geçer: gün sonu bundan etkilenmez
 */
export const GUN_SONU_ISTEGI = 'gun-sonu';
export function requestUpdateAfterDayClose(canRequest: boolean, dataDir = env.dataDir, now = Date.now()): boolean {
  if (!canRequest || pendingUpdateRequest(dataDir, now)) return false;
  try {
    writeUpdateRequest({ at: now, by: GUN_SONU_ISTEGI, simdi: false }, dataDir);
    return true;
  } catch {
    return false;
  }
}

/**
 * Gün sonu penceresindeki güncelleme iletisinin aşaması (KAPANIŞTA-GÜNCELLE; aşamalar shared/kapanis-guncellemesi.ts):
 * `since` gün sonunun anı. Saf: durum dosyası ve sunucunun o anki bilgisi verilir
 */
/**
 * Bekçi isteği alıp kanala bu süre içinde sormadıysa (çalışmıyor ya da eski sürüm) beklenmez: gün sonundan sayılır (banka
 * gün sonu en çok 3 dk, istek 2 dk bekler); bekçi isteği aldıysa (sonIstek) ondan sonra 3 dk
 */
export const KAPANIS_DENETIM_MS = 6 * 60_000;
export const KAPANIS_ISTEK_MS = 3 * 60_000;
/** İndirilmiş sürümün kurulması en çok bu kadar beklenir (banka gün sonu en çok 3 dk, kurulum 1-2 dk) */
export const KAPANIS_KURULUM_MS = 10 * 60_000;
export function kapanisGuncellemesi(i: { status: UpdateStatus | null; canRequest: boolean; since: number; now: number; istekBekliyor: boolean; eodSuruyor: boolean }): KapanisGuncellemesi {
  const s = i.status;
  if (!i.canRequest) return { asama: 'desteklenmiyor', yeni: null };
  if (!s || s.durum === 'kapali') return { asama: 'yok', yeni: null };
  const t = (v: string | null | undefined) => (v ? Date.parse(v) : Number.NaN);
  if (s.durum === 'guncel' && t(s.sonKurulum) >= i.since) return { asama: 'bitti', yeni: null };
  if (s.durum === 'kuruluyor' || s.durum === 'indiriliyor') return { asama: 'kuruluyor', yeni: s.yeni };
  // İndirilmiş ve gün kapalı: hemen kurulur (banka gün sonu sürüyorsa o bitince). Bekçi kurmadıysa (çalışmıyor) sonsuza dek
  // "kapatmayın" denmez: kapatılırsa açılışta gün kapalıyken hemen kurulur (guncelle.mjs firstCheck)
  if (s.durum === 'bekliyor' && s.yeni && i.now - i.since < KAPANIS_KURULUM_MS) return { asama: 'kuruluyor', yeni: s.yeni };
  // Kurulamadı (eski sürüm çalışıyor). Kesin değil: indirme ya da hazırlık hatasında güncelleyici 3 dk sonra yeniden dener,
  // pencere sormayı sürdürür ve yeniden "kuruluyor" diyebilir; açılışta da gün kapalıyken yeniden denenir
  if ((s.durum === 'hata' || s.durum === 'geri-dondu') && t(s.sonHata?.at) >= i.since) return { asama: 'hata', yeni: null };
  if (i.eodSuruyor || i.istekBekliyor) return { asama: 'denetleniyor', yeni: null };
  // Bekçi gün sonunun isteğini aldı: kanala sorulana dek (en çok 3 dk) denetleniyor
  const istek = t(s.sonIstek);
  if (istek >= i.since) {
    if (t(s.sonKontrol) >= istek) return { asama: 'yok', yeni: null };
    return { asama: i.now - istek < KAPANIS_ISTEK_MS ? 'denetleniyor' : 'yok', yeni: null };
  }
  if (t(s.sonKontrol) >= i.since) return { asama: 'yok', yeni: null };
  return { asama: i.now - i.since < KAPANIS_DENETIM_MS ? 'denetleniyor' : 'yok', yeni: null };
}

/**
 * Henüz alınmamış istek (bekçi 2 sn'de bir alıp siler); yoksa null. İki dakikada alınmayan istek beklenmez: bekçi
 * çalışmıyor demektir, ekran düğmeyi yeniden açar (bekçi de 10 dakikadan eski isteği yok sayar)
 */
export function pendingUpdateRequest(dataDir = env.dataDir, now = Date.now()): UpdateRequest | null {
  try {
    const r = JSON.parse(readFileSync(requestFile(dataDir), 'utf8')) as Partial<UpdateRequest>;
    if (typeof r.at !== 'number' || now - r.at >= 120_000) return null;
    return { at: r.at, by: String(r.by ?? ''), simdi: r.simdi === true, ...(r.donus && Number.isInteger(r.donus.build) ? { donus: { build: r.donus.build, surum: String(r.donus.surum ?? '') } } : {}) };
  } catch {
    return null;
  }
}

/** Bağlantının bu bilgisayardan mı geldiği (güncelleyicinin sorusu yalnız buradan yanıtlanır) */
export function isLoopback(addr: string | undefined | null): boolean {
  if (!addr) return false;
  return addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1';
}

/**
 * Kasadaki seçim (bekleyen yeni sürüm için): "Şimdi güncelle" ya da "Gün sonunda güncelle". Derlemeye bağlıdır: yeni bir
 * sürüm gelince seçim yeniden sorulur. Sync state `guncelleme.secim`
 */
export type UpdateChoice = 'simdi' | 'gunsonu';
export interface UpdateChoiceRecord {
  build: number;
  secim: UpdateChoice;
  at: number;
  by: string;
}
export const UPDATE_CHOICE_KEY = 'guncelleme.secim';
