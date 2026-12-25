import * as nodeCrypto from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as zlib from 'node:zlib';
import { sql } from 'drizzle-orm';
import { db, tx } from '../db/client';
import { env } from '../env';
import { Effects } from '../lib/effects';
import { HttpError } from '../lib/http';
import { getSyncState, setSyncState } from '../lib/settings';
import { ESKI_KASA_DENETIMI, ESKI_VARSAYILAN_SUBE, kasaSubesi } from '../lib/sube';
import { kafeFetch, ortakAnahtarVar, subeAnahtari, uzaktanHatasi, yedekAnahtari, yedekAnahtarIzi, yedekCozmeAnahtarlari } from '../lib/kafe-anahtari';
import { stokAcik } from '../services/stok';
import { cloudEnabled } from './cloud';
import { dukkanKaniti, remoteShop } from './merkez';
import { karsilastirmaGerek } from './stok-eksik';
import { REMOTE_SHOP } from '@shared/remote-reports';
import { posEnv } from '@shared/pos-env';
import { YEDEK_SIFRE_BILGISI } from '@shared/eski-adlar';

/**
 * Otomatik bulut yedeği (docs/05-KASA-BILGISAYARI.md §6 "Bulut yedeği"): günlük veritabanı yedeği kasada sıkıştırılıp
 * şifrelenir (AES-256-GCM; anahtar ASILPOS_CLOUD_SECRET'ten türetilir, buluta hiç gitmez) ve AsilPOS Uzaktan'ın verdiği
 * kısa süreli imzalı adrese yüklenir (Vercel Blob, özel depo; api/_yedek.ts). Blob anahtarı yalnız buluttadır.
 *
 * Geri yükleme (Yönetim › Ayarlar ve yedek › Bulut yedeği): seçilen yedek indirilir, şifresi çözülür, SQLite olduğu
 * doğrulanır ve veri klasöründe `geri-yukle/hazir.db` olarak bekler. Sunucu kapanır; bekçi (Windows kurulumu) yeniden
 * açmadan önce mevcut veritabanının kopyasını alır ve hazır yedeği yerine koyar (scripts/kasa/windows/kurulum/geri-yukle.mjs).
 * Kurulum yeni bilgisayardaysa ayarlar.env'e aynı ASILPOS_CLOUD_URL ve ASILPOS_CLOUD_SECRET yazılınca eski yedekler
 * görünür (dükkân kimliği yedeklerin klasörüdür; listede kurulumun eski kimliği de seçilebilir).
 */
/** Dosyanın imzası; yükleme anında kurulur (tarayıcı demosunda Buffer yok, modül yine yüklenir) */
const magic = () => Buffer.from('LPY1');
const STATE = 'yedek.bulut';

export interface CloudBackupState {
  lastAt: number | null;
  lastName: string | null;
  lastSize: number | null;
  lastError: string | null;
  /** Son başarılı yüklemenin iş günü: günde bir yüklenir */
  lastDay: string | null;
  /**
   * Son başarılı yüklemenin şifre anahtarının izi (server/lib/kafe-anahtari.ts `yedekAnahtarIzi`; anahtarın kendisi
   * değil). Bu sürümden önceki kayıtta yok (null): bilinmiyor, anahtar değişmiş sayılmaz
   */
  lastKey: string | null;
}

export const cloudBackupState = (): CloudBackupState => ({ lastAt: null, lastName: null, lastSize: null, lastError: null, lastDay: null, lastKey: null, ...(getSyncState<Partial<CloudBackupState>>(STATE) ?? {}) });
const saveState = (patch: Partial<CloudBackupState>) => setSyncState(STATE, { ...cloudBackupState(), ...patch });

const keyFor = (secret: string, salt: Buffer) => Buffer.from(nodeCrypto.hkdfSync('sha256', secret, salt, YEDEK_SIFRE_BILGISI, 32));

/** Veritabanını sıkıştırıp şifreler: LPY1 | tuz (16) | iv (12) | etiket (16) | şifreli gzip */
export function sealBackup(db: Buffer, secret: string): Buffer {
  const salt = nodeCrypto.randomBytes(16);
  const iv = nodeCrypto.randomBytes(12);
  const cipher = nodeCrypto.createCipheriv('aes-256-gcm', keyFor(secret, salt), iv);
  const body = Buffer.concat([cipher.update(zlib.gzipSync(db, { level: 6 })), cipher.final()]);
  return Buffer.concat([magic(), salt, iv, cipher.getAuthTag(), body]);
}

/**
 * sealBackup'ın eşzamansız sıkıştıranı (yükleme): yüz MB'lık veritabanının gzip'i olay döngüsünü saniyelerce kilitlemez,
 * servis sırasında tabletlerin istekleri beklemez (denetim bulgu 26). Şifreleme aynı
 */
export async function sealBackupAsync(db: Buffer, secret: string): Promise<Buffer> {
  const gz = await new Promise<Buffer>((ok, fail) => zlib.gzip(db, { level: 6 }, (err, out) => (err ? fail(err) : ok(Buffer.from(out)))));
  const salt = nodeCrypto.randomBytes(16);
  const iv = nodeCrypto.randomBytes(12);
  const cipher = nodeCrypto.createCipheriv('aes-256-gcm', keyFor(secret, salt), iv);
  const body = Buffer.concat([cipher.update(gz), cipher.final()]);
  return Buffer.concat([magic(), salt, iv, cipher.getAuthTag(), body]);
}

/** Şifreyi çözer ve SQLite olduğunu doğrular; anahtar yanlışsa ya da dosya bozuksa Türkçe hata */
export function openBackup(buf: Buffer, secret: string): Buffer {
  if (buf.length < 48 || !buf.subarray(0, 4).equals(magic())) throw new Error('Yedek dosyası tanınmadı');
  const salt = buf.subarray(4, 20);
  const iv = buf.subarray(20, 32);
  const tag = buf.subarray(32, 48);
  let db: Buffer;
  try {
    const decipher = nodeCrypto.createDecipheriv('aes-256-gcm', keyFor(secret, salt), iv);
    decipher.setAuthTag(tag);
    db = zlib.gunzipSync(Buffer.concat([decipher.update(buf.subarray(48)), decipher.final()]));
  } catch {
    throw new Error('Yedeğin şifresi çözülemedi: bu yedek başka bir anahtarla alınmış (ASILPOS_CLOUD_SECRET) ya da bozuk');
  }
  if (!db.subarray(0, 16).equals(Buffer.from('SQLite format 3\0'))) throw new Error('Yedeğin içinden veritabanı çıkmadı');
  return db;
}

/**
 * Yedeği anahtarlardan biriyle çözer (önce şube anahtarı, sonra ortak: şube anahtarından önce alınmış yedek ortak
 * anahtarla şifreli; server/lib/kafe-anahtari.ts). Hiçbiri tutmazsa ilk hatayı verir
 */
export function openBackupAny(buf: Buffer, secrets: string[]): Buffer {
  let first: unknown = null;
  for (const secret of secrets) {
    try {
      return openBackup(buf, secret);
    } catch (e) {
      first ??= e;
    }
  }
  throw first ?? new Error('Yedeğin şifresi çözülemedi: AsilPOS Uzaktan anahtarı tanımlı değil');
}

async function cloud<T>(path: string, body: unknown): Promise<T> {
  // Dükkânın kanıtı burada da gider: şube anahtarına geçen kasanın yedeği ilk özet itmesini beklemeden kabul edilir
  const res = await kafeFetch(env.cloudSecret, 'POST', new URL(`/api/uzaktan/yedek/${path}`, env.cloudUrl), body, 20_000, { 'x-laf-dukkan': remoteShop(), ...dukkanKaniti() });
  const json = (res.json ?? {}) as T & { error?: string };
  if (res.status !== 200) throw new Error(uzaktanHatasi(res.status, res.json) ?? json.error ?? `Bulut yanıt vermedi (${res.status})`);
  return json;
}

/** Yerel yedek dosyasını şifreleyip buluta yükler */
export async function uploadBackup(file: string, day: string | null = null): Promise<{ name: string; size: number }> {
  if (!cloudEnabled()) throw new Error('AsilPOS Uzaktan kurulu değil');
  try {
    const key = yedekAnahtari();
    const sealed = await sealBackupAsync(readFileSync(file), key);
    const { url, pathname } = await cloud<{ url: string; pathname: string }>('yukle', { boyut: sealed.length });
    const res = await fetch(url, { method: 'PUT', body: new Uint8Array(sealed), headers: { 'content-type': 'application/octet-stream' }, signal: AbortSignal.timeout(10 * 60_000) });
    if (!res.ok) throw new Error(`Yedek yüklenemedi (${res.status})`);
    saveState({ lastAt: Date.now(), lastName: pathname, lastSize: sealed.length, lastError: null, lastKey: yedekAnahtarIzi(key), ...(day ? { lastDay: day } : {}) });
    return { name: pathname, size: sealed.length };
  } catch (e) {
    saveState({ lastError: e instanceof Error ? e.message : String(e) });
    throw e;
  }
}

let lastTryAt = 0;
let busy = false;

/**
 * Son yüklenen yedek şimdiki anahtardan başka bir anahtarla mı şifreli: anahtar değişti (ladmin'in dağıttığı yeni değer
 * gün sonunda yazıldı, şube anahtarı girildi). İz yoksa (eski kayıt) bilinmiyor: hayır
 */
export const yedekAnahtariDegisti = (st: CloudBackupState = cloudBackupState()) => !!st.lastKey && st.lastKey !== yedekAnahtarIzi();

/**
 * Günlük yedekten sonra: bugün yüklenmediyse yükler; gidemezse yarım saatte bir yeniden dener. Bugün yüklendi ama anahtar
 * o yüklemeden sonra değiştiyse (27 Kasım 2026 incelemesi: anahtar gün sonunda değişir, ertesi günün yedeğine dek buluttaki
 * bütün yedekler eski anahtarla şifreli kalır; yeni anahtarla kurulan bilgisayar hiçbirini açamazdı) veritabanının şimdiki
 * hâli yeni anahtarla hemen yüklenir: `taze` bir anlık kopya alır (yükleme bitince silinir); verilmezse günün dosyası
 * yeni anahtarla yeniden yüklenir
 */
export function afterDailyBackup(file: string, day: string, now = Date.now(), taze?: () => Promise<string>) {
  if (!cloudEnabled() || busy || now - lastTryAt < 30 * 60_000) return;
  const st = cloudBackupState();
  const yeniAnahtar = st.lastDay === day && yedekAnahtariDegisti(st);
  if (st.lastDay === day && !yeniAnahtar) return;
  lastTryAt = now;
  busy = true;
  const yukle = async () => {
    if (!yeniAnahtar || !taze) return uploadBackup(file, day);
    const kopya = await taze();
    try {
      return await uploadBackup(kopya, day);
    } finally {
      rmSync(kopya, { force: true });
    }
  };
  void yukle()
    .then(() => yeniAnahtar && console.log('[bulut yedeği] anahtar değişti: yeni anahtarla yedek yüklendi'))
    .catch((e) => console.warn('[bulut yedeği]', e instanceof Error ? e.message : e))
    .finally(() => (busy = false));
}

export interface CloudBackup {
  pathname: string;
  size: number;
  at: number;
}

interface CloudList {
  shop: string;
  dukkanlar: string[];
  yedekler: CloudBackup[];
}

/**
 * Bulut yedekleri. Şube anahtarıyla liste yalnız bu şubeye bağlı dükkânları taşır; şube anahtarından önceki bilgisayarın
 * (bağsız) klasörleri görünmezdi. Ortak anahtarı da olan kasa onları ayrıca sorar (`default` hiçbir şubeye bağlanmaz:
 * bulut ortak anahtarı ister, `kafeFetch` onunla yineler) ve kurulum listesine ekler: kafe şube anahtarına geçince eski
 * yedeklerini kaybetmez. Yalnız şube anahtarı olan kasada ek istek yok
 */
export async function listCloudBackups(dukkan?: string): Promise<CloudList> {
  const own = await cloud<CloudList>('liste', dukkan ? { dukkan } : {});
  if (!subeAnahtari() || !ortakAnahtarVar()) return own;
  const eski = await cloud<CloudList>('liste', { dukkan: REMOTE_SHOP }).catch(() => null);
  return eski ? { ...own, dukkanlar: [...new Set([...own.dukkanlar, ...eski.dukkanlar])] } : own;
}

/**
 * Bulut yedeği durdu mu: Uzaktan'ın adresi ya da bir anahtarı var (ya da daha önce yedek gitmiş) ama kasa bugün gönderemiyor
 * (kullanılabilir anahtar kalmadı: anahtar silindi, şube anahtarı kısa ya da şube belli değil). Ekran bunu söyler; Uzaktan
 * hiç kurulmamışsa false (kart eskisi gibi görünmez)
 */
export const bulutYedegiDurdu = () => !cloudEnabled() && (!!env.cloudUrl || !!env.cloudSecret || !!env.cloudSubeSecret || cloudBackupState().lastAt != null);

/** Kurulum Windows bekçisiyle mi çalışıyor (geri yükleme ancak onunla: veritabanı sunucu dururken değişir) */
export const underBekci = () => posEnv(process.env, 'STDIN_CONTROL') === '1';

/**
 * Yedek dosyasının şubesi (çok şubeli kasa, docs/03-ENTEGRASYON.md §4c): ayarlardaki şube kimliği. Satır yoksa açılıştaki
 * kuralla (`eskiKasaSubesiniYaz`): eski kasa denetimi yapılmış yedek (çok şubeli sürümün veritabanı) şubesizdir, null;
 * denetimsiz (eski sürümün) yedekte geçmiş varsa (iş günü ya da gerçek kullanım) eski varsayılan `marina`, yoksa null
 * (şubesiz yeni kurulum). Dosya okunamazsa undefined: bilinmiyor. Dosya çalışan veritabanına salt okuma için kısa süre
 * eklenir (ATTACH), sonra çıkarılır
 */
export function yedekSubesi(file: string): string | null | undefined {
  try {
    db.run(sql`ATTACH DATABASE ${file} AS geri_yukle_denetim`);
  } catch {
    return undefined;
  }
  try {
    const rows = db.all<{ key: string; value: string }>(sql`SELECT key, value FROM geri_yukle_denetim.settings WHERE key IN ('branchId', 'liveSince')`);
    const branch = rows.find((r) => r.key === 'branchId');
    if (branch) {
      const v = JSON.parse(branch.value) as unknown;
      return typeof v === 'string' && v ? v : null;
    }
    // Denetim işareti olan yedek, açılışta Marina yapılmamış şubesiz kasanındır
    let denetlendi = false;
    try {
      denetlendi = db.all(sql`SELECT 1 FROM geri_yukle_denetim.sync_state WHERE key = ${ESKI_KASA_DENETIMI} LIMIT 1`).length > 0;
    } catch {
      // işaret okunamadı: eski sürümün yedeği sayılır
    }
    if (denetlendi) return null;
    const live = rows.some((r) => r.key === 'liveSince' && JSON.parse(r.value) != null);
    const days = db.all(sql`SELECT 1 FROM geri_yukle_denetim.business_days LIMIT 1`).length > 0;
    return live || days ? ESKI_VARSAYILAN_SUBE : null;
  } catch {
    return undefined;
  } finally {
    try {
      db.run(sql`DETACH DATABASE geri_yukle_denetim`);
    } catch {
      // eklenemediyse çıkarılacak bir şey yok
    }
  }
}

/**
 * Başka şubenin yedeği şubesi belli kasaya yüklenmez (409 `wrong_branch`): o şubenin satışları, Z zinciri ve şube
 * kimliği bu kasanın yerine geçer, sonraki gün sonları yanlış şubeye gider. Şubesiz kasada (yeni kurulum) ve şubesi
 * bilinmeyen yedekte denetim yok: yeni bilgisayara kendi yedeğini yüklemek serbest
 */
export function assertSameBranchBackup(file: string): void {
  const mine = kasaSubesi();
  if (!mine) return;
  const theirs = yedekSubesi(file);
  if (theirs && theirs !== mine) {
    throw new HttpError(409, `Bu yedek "${theirs}" şubesinin kasasından, bu kasa "${mine}" şubesinin. Başka şubenin yedeği bu kasaya yüklenmez: o şubenin satışları ve Z zinciri bu kasanın yerine geçerdi`, 'wrong_branch');
  }
}

/**
 * Seçilen yedeği indirir, çözer, doğrular ve `geri-yukle/hazir.db` olarak bırakır; sunucu kapanınca bekçi yerine koyar.
 * Başka şubenin yedeği bırakılmaz (`assertSameBranchBackup`)
 */
export async function stageRestore(pathname: string, byUserId: string, byName = ''): Promise<void> {
  const { url } = await cloud<{ url: string }>('indir', { pathname });
  const res = await fetch(url, { signal: AbortSignal.timeout(10 * 60_000) });
  if (!res.ok) throw new Error(`Yedek indirilemedi (${res.status})`);
  const db = openBackupAny(Buffer.from(await res.arrayBuffer()), yedekCozmeAnahtarlari());
  const dir = resolve(env.dataDir, 'geri-yukle');
  mkdirSync(dir, { recursive: true });
  // Önce istek (kim, adıyla: eski yedekte kullanıcı olmayabilir), sonra hazır yedek: yeniden adlandırma onay anıdır.
  // Bekçi yalnız taze istekle yerine koyar (geri-yukle.mjs); yarıda kalırsa hiçbir dosya bırakılmaz
  try {
    writeFileSync(resolve(dir, 'istek.json'), JSON.stringify({ pathname, by: byUserId, byName, at: Date.now() }));
    writeFileSync(resolve(dir, 'hazir.db.part'), db);
    try {
      assertSameBranchBackup(resolve(dir, 'hazir.db.part'));
    } finally {
      // Okurken SQLite'ın açtığı yan dosyalar yedeğe karışmasın
      for (const f of ['hazir.db.part-wal', 'hazir.db.part-shm', 'hazir.db.part-journal']) rmSync(resolve(dir, f), { force: true });
    }
    renameSync(resolve(dir, 'hazir.db.part'), resolve(dir, 'hazir.db'));
  } catch (e) {
    for (const f of ['hazir.db', 'hazir.db.part', 'istek.json']) rmSync(resolve(dir, f), { force: true });
    throw e;
  }
}

interface RestoreResult {
  at: number;
  copy?: string;
  hata?: string;
  pathname?: string | null;
  by?: string | null;
  byName?: string | null;
  requestedAt?: number | null;
  done?: boolean;
}

/**
 * Açılışta (göçlerden sonra): bekçinin geri yükleme sonucu (geri-yukle/son.json) denetim kaydına bir kez yazılır. Rota
 * isteği o anki veritabanına yazar, ama o veritabanı yerine konan yedekle değişir: iz yeni veritabanında da kalsın
 * (kural 4). Bekçinin uygulamadığı hazır yedek (bekçisiz açılış, iptal) silinir: günler sonra yerine konamaz
 */
export function recordRestoreResult(): void {
  const dir = resolve(env.dataDir, 'geri-yukle');
  const file = resolve(dir, 'son.json');
  const ready = resolve(dir, 'hazir.db');
  const fx = new Effects();
  if (existsSync(ready)) {
    let req: { pathname?: string; by?: string; byName?: string } = {};
    try {
      req = JSON.parse(readFileSync(resolve(dir, 'istek.json'), 'utf8')) as typeof req;
    } catch {
      req = {};
    }
    for (const f of ['hazir.db', 'istek.json']) rmSync(resolve(dir, f), { force: true });
    fx.audit(db, { userId: req.by ?? null, action: 'yedek', severity: 'uyari', message: `Buluttan geri yükleme yapılmadı: hazır yedek sunucu açılırken yerine konmamıştı, silindi${req.pathname ? ` (${req.pathname})` : ''}` });
    fx.flush();
  }
  if (!existsSync(file)) return;
  let r: RestoreResult;
  try {
    r = JSON.parse(readFileSync(file, 'utf8')) as RestoreResult;
  } catch {
    return;
  }
  if (r.done) return;
  const who = r.byName ? ` (${r.byName})` : '';
  const what = r.pathname ?? 'bilinmeyen yedek';
  const message = r.hata ? `Buluttan geri yükleme yapılmadı${who}: ${what}; ${r.hata}` : `Buluttan geri yüklendi${who}: ${what}; önceki veritabanı ${r.copy ?? '?'}`;
  tx((t) => {
    fx.audit(t, { userId: r.by ?? null, action: 'yedek', severity: 'uyari', message, data: { pathname: r.pathname ?? null, copy: r.copy ?? null, hata: r.hata ?? null, requestedAt: r.requestedAt ?? null, appliedAt: r.at } });
  });
  // Yedekten sonra uygulanan stok belgeleri bu veritabanında yoktur: panelle bir kez karşılaştırılır (yalnız mağaza kasasında)
  if (!r.hata && stokAcik(db)) karsilastirmaGerek();
  writeFileSync(file, JSON.stringify({ ...r, done: true }));
  fx.flush();
}

let restart = () => process.emit('SIGTERM');
/** Testler: yeniden başlatmayı yakalar */
export function setRestartHook(fn: () => void) {
  restart = fn as typeof restart;
}

/** Sunucuyu düzgün kapatır (kapanış işleyicisi veritabanını kapatır); bekçi hazır yedeği yerine koyup yeniden açar */
export function restartForRestore() {
  setTimeout(() => restart(), 500).unref();
}
