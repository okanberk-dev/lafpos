import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { ALAN_ADI, KURULUM_KLASORU, UYGULAMA_ZIP_ONEKI, VERCEL_ALANI, VERITABANI_DOSYASI, YEDEK_DOSYA_ONEKI } from '@shared/eski-adlar';

/**
 * Kasanın otomatik güncellemesi (scripts/kasa/windows/kurulum/guncelle.mjs, kanal.mjs, arsiv.mjs): manifestin
 * doğrulanması, ne zaman ve neyin kurulacağı, durum dosyası ve kurulum akışı (yedek, klasör değişimi, deneme, geri
 * dönüş). Akış gerçek dosyalarla geçici klasörde, ağ ve deneme süreci taklitle koşar.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
type Mod = Record<string, any>;
const root = new URL('../', import.meta.url);
const load = (f: string) => import(/* @vite-ignore */ new URL(`scripts/kasa/windows/kurulum/${f}`, root).href) as Promise<Mod>;
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
const BUILD_OLD = 1_795_000_000;
const BUILD_NEW = 1_795_100_000;
const SHA0 = 'a'.repeat(64);

function manifest(over: Record<string, any> = {}) {
  return {
    v: 1,
    build: BUILD_NEW,
    version: '0.2.0',
    commit: 'abc',
    app: { file: `${UYGULAMA_ZIP_ONEKI}${BUILD_NEW}.zip`, sha256: SHA0, size: 1000 },
    node: { version: '24.22.3', abi: '137', sha256: SHA0 },
    sqlite: { version: '12.11.1', sha256: SHA0 },
    ...over,
  };
}

describe('güncelleme: saf kurallar', () => {
  it('ASILPOS_GUNCELLEME yalnız açıkça kapatılınca kapalı', async () => {
    const { updateMode } = await load('guncelle.mjs');
    expect(updateMode({})).toBe('otomatik');
    expect(updateMode({ ASILPOS_GUNCELLEME: 'otomatik' })).toBe('otomatik');
    for (const v of ['kapali', 'KAPALI', ' kapalı ', 'off', 'hayır', '0', 'false']) expect(updateMode({ ASILPOS_GUNCELLEME: v })).toBe('kapali');
  });

  it('manifest: yük aynı hosttan, Node ve better-sqlite3 sabit kalıptan; bozuk alan reddedilir', async () => {
    const { parseManifest } = await load('guncelle.mjs');
    const m = parseManifest(manifest(), `https://${ALAN_ADI}/guncelleme/surum.json`);
    expect(m.app.url).toBe(`https://${ALAN_ADI}/guncelleme/${UYGULAMA_ZIP_ONEKI}${BUILD_NEW}.zip`);
    expect(m.node.url).toBe('https://nodejs.org/dist/v24.22.3/node-v24.22.3-win-x64.zip');
    expect(m.sqlite.url).toBe('https://github.com/WiseLibs/better-sqlite3/releases/download/v12.11.1/better-sqlite3-v12.11.1-node-v137-win32-x64.tar.gz');
    const bad = [
      { v: 2 },
      { build: 12 },
      { build: 1.5e9 + 0.5 },
      { version: '1.2' },
      { app: { file: 'https://evil.example/x.zip', sha256: SHA0, size: 10 } },
      { app: { file: `../${UYGULAMA_ZIP_ONEKI}1.zip`, sha256: SHA0, size: 10 } },
      { app: { file: `${UYGULAMA_ZIP_ONEKI}${BUILD_NEW}.zip`, sha256: 'xyz', size: 10 } },
      { app: { file: `${UYGULAMA_ZIP_ONEKI}${BUILD_NEW}.zip`, sha256: SHA0, size: 0 } },
      { node: { version: '24', abi: '137', sha256: SHA0 } },
      { sqlite: { version: '12.11.1', sha256: 'kısa' } },
    ];
    for (const over of bad) expect(() => parseManifest(manifest(over), `https://${ALAN_ADI}/guncelleme/surum.json`)).toThrow();
    expect(() => parseManifest(null, 'https://x.test/a')).toThrow();
  });

  it('yönlendirme: yalnız HTTPS ve aynı host (GitHub dosyası için izinli depolama hostu)', async () => {
    const { redirectAllowed, SQLITE_REDIRECT_HOSTS } = await load('guncelle.mjs');
    const from = `https://${ALAN_ADI}/guncelleme/surum.json`;
    expect(redirectAllowed(from, '/guncelleme/surum2.json')).toBe(true);
    expect(redirectAllowed(from, `https://${ALAN_ADI}/x`)).toBe(true);
    expect(redirectAllowed(from, 'https://evil.example/surum.json')).toBe(false);
    expect(redirectAllowed(from, `http://${ALAN_ADI}/x`)).toBe(false);
    const gh = 'https://github.com/WiseLibs/better-sqlite3/releases/download/v1/x.tar.gz';
    expect(redirectAllowed(gh, 'https://release-assets.githubusercontent.com/a', SQLITE_REDIRECT_HOSTS)).toBe(true);
    expect(redirectAllowed(gh, 'https://evil.example/a', SQLITE_REDIRECT_HOSTS)).toBe(false);
  });

  it('ne kurulur: yalnız daha yeni derleme, geri dönülen derleme bir daha değil; Node ve yerel modül değişince', async () => {
    const { planUpdate, parseManifest } = await load('guncelle.mjs');
    const m = parseManifest(manifest(), 'https://a.test/guncelleme/surum.json');
    const installed = { build: BUILD_OLD, sqlite: '12.11.1', nodeAbi: '137' };
    expect(planUpdate({ installed, nodeVersion: '24.22.3', manifest: m })).toEqual({ build: BUILD_NEW, version: '0.2.0', node: false, sqlite: false });
    expect(planUpdate({ installed: { ...installed, build: BUILD_NEW }, nodeVersion: '24.22.3', manifest: m })).toBeNull();
    expect(planUpdate({ installed: { ...installed, build: BUILD_NEW + 1 }, nodeVersion: '24.22.3', manifest: m })).toBeNull();
    expect(planUpdate({ installed, nodeVersion: '24.22.3', manifest: m, failed: [BUILD_NEW] })).toBeNull();
    expect(planUpdate({ installed, nodeVersion: '24.20.0', manifest: m })?.node).toBe(true);
    expect(planUpdate({ installed: { ...installed, sqlite: '12.10.0' }, nodeVersion: '24.22.3', manifest: m })?.sqlite).toBe(true);
    expect(planUpdate({ installed: { ...installed, nodeAbi: '127' }, nodeVersion: '24.22.3', manifest: m })?.sqlite).toBe(true);
  });

  it('kurulum yalnız sunucu "açık gün yok" deyince', async () => {
    const { installDecision } = await load('guncelle.mjs');
    expect(installDecision(false)).toBe('kur');
    expect(installDecision(true)).toBe('gun-acik');
    expect(installDecision(null)).toBe('bilinmiyor');
    // Gün kapalı ama cihazda banka gün sonu sürüyor (gün kapanınca arka planda, en çok 3 dk): sonraki soruya kalır
    expect(installDecision(false, true)).toBe('gun-sonu');
    expect(installDecision(true, true)).toBe('gun-acik');
  });

  it('durum dosyası: kurulum sonrası açılış, geri dönüş ve geri dönülen sürümün yeniden görülmesi', async () => {
    const { nextStatus } = await load('guncelle.mjs');
    const now = Date.UTC(2026, 10, 21, 3);
    const yeni = { surum: '0.2.0', build: BUILD_NEW };
    let s = nextStatus(null, { type: 'acilis', kurulu: { surum: '0.2.0', build: BUILD_OLD }, mode: 'otomatik', now });
    expect(s.durum).toBe('guncel');
    s = nextStatus(s, { type: 'kuruluyor', yeni, now });
    expect(nextStatus(s, { type: 'acilis', kurulu: yeni, mode: 'otomatik', now })).toMatchObject({ durum: 'guncel', yeni: null, mesaj: 'Güncellendi' });
    expect(nextStatus(s, { type: 'acilis', kurulu: { surum: '0.2.0', build: BUILD_OLD }, mode: 'otomatik', now }).durum).toBe('hata');
    const back = nextStatus(s, { type: 'geri-dondu', yeni, neden: 'açılmadı', now });
    expect(back).toMatchObject({ durum: 'geri-dondu', basarisiz: [BUILD_NEW] });
    // Kanal hâlâ aynı derlemeyi gösteriyor: durum geri dönüşü söylemeye devam eder
    expect(nextStatus(back, { type: 'kontrol', plan: null, manifest: { build: BUILD_NEW, version: '0.2.0' }, now }).durum).toBe('geri-dondu');
    // İnternet yok: hata değil, son denetimin sonucu
    const off = nextStatus(back, { type: 'kontrol-hata', mesaj: 'internet yok', now });
    expect(off.durum).toBe('geri-dondu');
    expect(off.sonHata.mesaj).toBe('internet yok');
    expect(nextStatus(s, { type: 'mod', mode: 'kapali' }).durum).toBe('kapali');
  });

  it('indirme klasörü ve güncelleme kopyaları seyreltilir', async () => {
    const { staleDownloads, oldUpdateBackups, backupName } = await load('guncelle.mjs');
    expect(staleDownloads([`${UYGULAMA_ZIP_ONEKI}1.zip`, `${UYGULAMA_ZIP_ONEKI}2.zip`, 'x.part', 'node-v1-win-x64.zip'], 2)).toEqual([`${UYGULAMA_ZIP_ONEKI}1.zip`, 'x.part']);
    const files = Array.from({ length: 7 }, (_, i) => ({ name: `${YEDEK_DOSYA_ONEKI}guncelleme-${i}.db`, at: i }));
    expect(oldUpdateBackups([...files, { name: `${YEDEK_DOSYA_ONEKI}2026-11-20.db`, at: 0 }], 5)).toEqual([`${YEDEK_DOSYA_ONEKI}guncelleme-1.db`, `${YEDEK_DOSYA_ONEKI}guncelleme-1.db-wal`, `${YEDEK_DOSYA_ONEKI}guncelleme-0.db`, `${YEDEK_DOSYA_ONEKI}guncelleme-0.db-wal`]);
    expect(backupName(BUILD_NEW, new Date(2026, 10, 21, 3, 4, 5).getTime())).toBe(`${YEDEK_DOSYA_ONEKI}guncelleme-${BUILD_NEW}-2026-11-21-030405.db`);
  });
});

describe('güncelleme: arşiv ve kanal', () => {
  it('zip yazılıp okunur; klasör dışına çıkan ad reddedilir', async () => {
    const { zipFiles, extractZip, readZip } = await load('arsiv.mjs');
    const zip = zipFiles([
      { name: 'a.txt', data: Buffer.from('merhaba') },
      { name: 'alt/b.bin', data: Buffer.alloc(5000, 7) },
    ]);
    expect(readZip(zip).map((e: any) => e.name)).toEqual(['a.txt', 'alt/b.bin']);
    const dir = mkdtempSync(join(tmpdir(), 'asilpos-zip-'));
    try {
      expect(extractZip(zip, dir)).toEqual(['a.txt', 'alt/b.bin']);
      expect(readFileSync(join(dir, 'alt/b.bin')).equals(Buffer.alloc(5000, 7))).toBe(true);
      expect(() => zipFiles([{ name: '../x', data: Buffer.from('') }])).toThrow();
      expect(() => extractZip(zip, dir, () => '../dışarı')).toThrow();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('.tar.gz okunur (better-sqlite3 arşivi biçimi)', async () => {
    const { readTarGz } = await load('arsiv.mjs');
    const dir = mkdtempSync(join(tmpdir(), 'asilpos-tar-'));
    try {
      mkdirSync(join(dir, 'build/Release'), { recursive: true });
      writeFileSync(join(dir, 'build/Release/better_sqlite3.node'), Buffer.from('MZikili'));
      // macOS'un tar'ı genişletilmiş öznitelikleri ayrı "._" girdisi yazar; gerçek arşiv Linux'ta üretilir
      execFileSync('tar', ['-czf', join(dir, 'x.tgz'), '-C', dir, 'build/Release/better_sqlite3.node'], { env: { ...process.env, COPYFILE_DISABLE: '1' } });
      const entries = readTarGz(readFileSync(join(dir, 'x.tgz')));
      expect(entries.map((e: any) => e.name)).toEqual(['build/Release/better_sqlite3.node']);
      expect(entries[0].data.toString()).toBe('MZikili');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('kanalın manifesti güncelleyicinin okuduğu biçimde; sürüm sabitleri derlemeyle aynı', async () => {
    const { manifestFor } = await load('kanal.mjs');
    const { parseManifest } = await load('guncelle.mjs');
    const { NODE_VERSION, NODE_SHA256, sqliteSha256 } = await load('surumler.mjs');
    const zip = Buffer.from('zip');
    const m = manifestFor({ build: BUILD_NEW, commit: 'abc', version: '0.2.0', zip, sqlite: '12.11.1' });
    const p = parseManifest(m, `https://${VERCEL_ALANI}/guncelleme/surum.json`);
    expect(p).toMatchObject({ build: BUILD_NEW, app: { sha256: sha(zip), size: 3 }, node: { version: NODE_VERSION, sha256: NODE_SHA256 }, sqlite: { sha256: sqliteSha256('12.11.1') } });
    expect(() => sqliteSha256('0.0.1')).toThrow(/SQLITE_SHA256/);
    // Kurulu better-sqlite3'ün özeti tabloda olmalı: yoksa kurulum ve kanal derlenmez
    const installed = JSON.parse(readFileSync(new URL('node_modules/better-sqlite3/package.json', root), 'utf8')).version;
    expect(sqliteSha256(installed)).toMatch(/^[0-9a-f]{64}$/);
  });

  it('kanal sabit adreslerde; Vercel /guncelleme/ altını sayfaya çevirmez', async () => {
    const { MANIFEST_URLS } = await load('guncelle.mjs');
    expect(MANIFEST_URLS).toEqual([`https://${ALAN_ADI}/guncelleme/surum.json`, `https://${VERCEL_ALANI}/guncelleme/surum.json`]);
    const vercel = JSON.parse(readFileSync(new URL('vercel.json', root), 'utf8'));
    expect(vercel.buildCommand).toMatch(/npm run kanal$/);
    const spa = vercel.rewrites.find((r: any) => r.destination === '/index.html');
    const re = new RegExp(`^${spa.source}$`);
    expect(re.test('/guncelleme/surum.json')).toBe(false);
    expect(re.test('/yonetim/ayarlar')).toBe(true);
  });
});

// ─── Kurulum akışı ───────────────────────────────────────────────────────────

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

async function setup(
  opts: {
    dayOpen?: boolean;
    mesgul?: boolean;
    eod?: boolean;
    healthy?: boolean;
    zipSha?: string;
    redirect?: string;
    merkez?: { enabled: boolean; hedef: number | null };
    serverDown?: boolean;
    mode?: 'otomatik' | 'kapali';
    channelBuild?: number;
    /** Kanaldaki derlemenin bildiği menü kipleri (MO-51a); verilmezse alan yok (bu işten önceki derleme) */
    menuKipleri?: string[];
    /** Kanaldaki derlemenin kip yetenek seviyesi; verilmezse alan yok (0) */
    menuKipSeviyesi?: number;
    /** Kanaldaki derlemenin profil yetenek seviyesi (KP-4); verilmezse alan yok (0) */
    profilSeviyesi?: number;
  } = {},
) {
  const { zipFiles } = await load('arsiv.mjs');
  const { createUpdater } = await load('guncelle.mjs');
  const base = mkdtempSync(join(tmpdir(), `${YEDEK_DOSYA_ONEKI}guncelleme-`));
  dirs.push(base);
  const installDir = join(base, 'Program Files', KURULUM_KLASORU);
  const home = join(base, 'ProgramData', KURULUM_KLASORU);
  const app = join(installDir, 'app');
  const pkg = (build: number) => JSON.stringify({ name: 'asilpos', version: '0.2.0', build, node: '24.22.3', nodeAbi: '137', sqlite: '12.11.1' });
  mkdirSync(join(app, 'server'), { recursive: true });
  mkdirSync(join(app, 'node_modules/better-sqlite3/build/Release'), { recursive: true });
  writeFileSync(join(app, 'package.json'), pkg(BUILD_OLD));
  writeFileSync(join(app, 'bekci.mjs'), '// eski');
  writeFileSync(join(app, 'server/index.mjs'), '// eski');
  writeFileSync(join(app, 'node_modules/better-sqlite3/build/Release/better_sqlite3.node'), 'ikili');
  mkdirSync(home, { recursive: true });
  writeFileSync(join(home, `${VERITABANI_DOSYASI}`), 'veritabanı');

  const zip = zipFiles([
    { name: 'package.json', data: Buffer.from(pkg(BUILD_NEW)) },
    { name: 'bekci.mjs', data: Buffer.from('// yeni') },
    { name: 'server/index.mjs', data: Buffer.from('// yeni') },
  ]);
  const surum = manifest({ app: { file: `${UYGULAMA_ZIP_ONEKI}${BUILD_NEW}.zip`, sha256: opts.zipSha ?? sha(zip), size: zip.length }, ...(opts.menuKipleri ? { menuKipleri: opts.menuKipleri } : {}), ...(opts.menuKipSeviyesi !== undefined ? { menuKipSeviyesi: opts.menuKipSeviyesi } : {}), ...(opts.profilSeviyesi !== undefined ? { profilSeviyesi: opts.profilSeviyesi } : {}) });
  const requests: string[] = [];
  let trialRunning = false;
  const fetchImpl = async (url: string) => {
    requests.push(url);
    if (url.endsWith('/api/kasa/guncelleme-durumu')) {
      if (opts.serverDown) throw new Error('ECONNREFUSED');
      return Response.json({ dayOpen: opts.dayOpen ?? false, ...(opts.merkez ? { merkez: opts.merkez } : {}), ...(opts.mesgul !== undefined ? { mesgul: opts.mesgul } : {}), ...(opts.eod !== undefined ? { eod: opts.eod } : {}) });
    }
    if (url.endsWith('/api/health')) {
      if (!trialRunning) throw new Error('ECONNREFUSED');
      return Response.json({ ok: true, build: opts.healthy === false ? BUILD_OLD : BUILD_NEW });
    }
    if (url === 'https://kanal.test/guncelleme/surum.json') {
      if (opts.redirect) return new Response(null, { status: 302, headers: { location: opts.redirect } });
      return Response.json(opts.channelBuild ? { ...surum, build: opts.channelBuild, app: { ...surum.app, file: `${UYGULAMA_ZIP_ONEKI}${opts.channelBuild}.zip` } } : surum, { headers: { etag: '"1"' } });
    }
    if (url === `https://kanal.test/guncelleme/${UYGULAMA_ZIP_ONEKI}${BUILD_NEW}.zip`) return new Response(new Uint8Array(zip));
    return new Response('yok', { status: 404 });
  };
  const log: string[] = [];
  const events: string[] = [];
  const exits: number[] = [];
  const scheduled: { fn: () => void; ms: number }[] = [];
  const spawnTrial = () => {
    const child: any = new EventEmitter();
    child.exitCode = null;
    child.signalCode = null;
    trialRunning = true;
    events.push('deneme');
    child.stdin = Object.assign(new EventEmitter(), {
      write: () => {
        trialRunning = false;
        child.exitCode = 0;
        setTimeout(() => child.emit('exit', 0), 10);
        return true;
      },
    });
    return child;
  };
  const updater = createUpdater({
    installDir,
    home,
    log: (l: string) => log.push(l),
    port: () => 4000,
    mode: () => opts.mode ?? 'otomatik',
    server: {
      stop: async () => {
        events.push('durdur');
      },
      start: () => {
        events.push('başlat');
      },
    },
    exit: (code: number) => exits.push(code),
    manifestUrls: ['https://kanal.test/guncelleme/surum.json'],
    fetch: fetchImpl,
    // Zamanlayıcı kurulanı kaydeder, kendiliğinden çalıştırmaz (test `scheduled`dan elle çalıştırır)
    timers: {
      setTimeout: (fn: () => void, ms: number) => {
        scheduled.push({ fn, ms });
        return scheduled.length;
      },
      clearTimeout: () => undefined,
    },
    platform: 'win32',
    nodeVersion: '24.22.3',
    execPath: process.execPath,
    healthTimeoutMs: 1500,
    verifyBinary: () => undefined,
    spawnTrial,
  });
  const status = () => JSON.parse(readFileSync(join(home, 'guncelleme/durum.json'), 'utf8'));
  return { updater, installDir, home, app, log, events, exits, requests, status, opts, scheduled };
}

describe('güncelleme: deneme kanalı (Windows CI)', () => {
  it('ASILPOS_GUNCELLEME_KANAL: HTTPS ya da yalnız bu bilgisayar; geçersizse sitenin kanalı', async () => {
    const { channelUrls, MANIFEST_URLS } = await load('guncelle.mjs');
    expect(channelUrls({})).toEqual(MANIFEST_URLS);
    expect(channelUrls({ ASILPOS_GUNCELLEME_KANAL: 'http://127.0.0.1:8765/guncelleme/surum.json' })).toEqual(['http://127.0.0.1:8765/guncelleme/surum.json']);
    expect(channelUrls({ ASILPOS_GUNCELLEME_KANAL: 'https://a.test/s.json, http://kotu.test/s.json, javascript:1' })).toEqual(['https://a.test/s.json']);
    expect(channelUrls({ ASILPOS_GUNCELLEME_KANAL: 'http://192.168.1.5/s.json' })).toEqual(MANIFEST_URLS);
  });

  it('Windows CI gerçek kurulumu dener: sessiz kurulum, güncelleme, geri dönüş (iş akışı ve betik)', () => {
    const wf = readFileSync(join(__dirname, '../.github/workflows/windows.yml'), 'utf8');
    expect(wf).toContain('node scripts/kasa/windows/kurulum/ci-kurulum.mjs');
    // Kurulamayan dosya yayımlanmaz: deneme yayımlamadan önce
    expect(wf.indexOf('ci-kurulum.mjs')).toBeLessThan(wf.indexOf('Sürümü yayımla'));
    const ci = readFileSync(join(__dirname, '../scripts/kasa/windows/kurulum/ci-kurulum.mjs'), 'utf8');
    // Sessiz kurulum (önceki sürüm ve bu derleme) betikte, bitmesi beklenir
    expect(ci).toMatch(/-ArgumentList '\/S' -Wait/);
    for (const s of ['ASILPOS_GUNCELLEME_KANAL', 'app.eski', 'node.yeni', 'geri-dondu', 'Güncellendi']) expect(ci).toContain(s);
  });
});

describe('güncelleme: Merkez hedefi', () => {
  it('Merkez açık ve bu dükkâna gönderilmediyse yeni sürüm indirilmez; "Merkez\'den gönderilince" yazar', async () => {
    const t = await setup({ merkez: { enabled: true, hedef: null } });
    t.updater.start();
    await t.updater.check();
    expect(t.requests.some((u) => u.endsWith('.zip'))).toBe(false);
    expect(JSON.parse(readFileSync(join(t.app, 'package.json'), 'utf8')).build).toBe(BUILD_OLD);
    expect(t.status()).toMatchObject({ durum: 'guncel', merkez: { acik: true, hedef: null } });
    expect(t.status().mesaj).toMatch(/Merkez'den gönderilince kurulacak/);
  });

  it('Merkez eski bir derlemeyi hedef gösterirse yeni sürüm kurulmaz; hedef yeni derlemeyse kurulur', async () => {
    const t = await setup({ merkez: { enabled: true, hedef: BUILD_OLD } });
    t.updater.start();
    await t.updater.check();
    expect(t.events).toEqual([]);
    t.opts.merkez = { enabled: true, hedef: BUILD_NEW };
    await t.updater.check();
    expect(JSON.parse(readFileSync(join(t.app, 'package.json'), 'utf8')).build).toBe(BUILD_NEW);
    expect(t.exits).toEqual([75]);
  });

  it('gönderilen derleme indirildikten sonra kanal ilerlerse gönderilen kurulur, yenisi kendiliğinden kurulmaz', async () => {
    const t = await setup({ merkez: { enabled: true, hedef: BUILD_NEW }, dayOpen: true });
    t.updater.start();
    await t.updater.check();
    expect(t.status().durum).toBe('bekliyor');
    // Gönderimden sonra main'e başka PR girdi; gün kapandı
    t.opts.channelBuild = BUILD_NEW + 1;
    t.opts.dayOpen = false;
    await t.updater.check();
    expect(t.requests.some((u) => u.endsWith(`${UYGULAMA_ZIP_ONEKI}${BUILD_NEW + 1}.zip`))).toBe(false);
    expect(JSON.parse(readFileSync(join(t.app, 'package.json'), 'utf8')).build).toBe(BUILD_NEW);
  });

  it('gönderilen derleme kanaldan düştüyse ve indirilmediyse kanalın yenisi kurulmaz; "yeniden gönderin" yazar', async () => {
    const t = await setup({ merkez: { enabled: true, hedef: BUILD_OLD + 1 } });
    t.updater.start();
    await t.updater.check();
    expect(t.requests.some((u) => u.endsWith('.zip'))).toBe(false);
    expect(JSON.parse(readFileSync(join(t.app, 'package.json'), 'utf8')).build).toBe(BUILD_OLD);
    expect(t.status().mesaj).toMatch(/kanalda yok.*yeniden gönderin/);
  });

  it('Merkez kapalıysa kanalın son sürümü kurulur (eski davranış)', async () => {
    const t = await setup({ merkez: { enabled: false, hedef: null } });
    t.updater.start();
    await t.updater.check();
    expect(JSON.parse(readFileSync(join(t.app, 'package.json'), 'utf8')).build).toBe(BUILD_NEW);
  });

  it('sunucuya ulaşılamazsa son bilinen Merkez kararında kalır', async () => {
    const t = await setup({ merkez: { enabled: true, hedef: null } });
    t.updater.start();
    await t.updater.check();
    t.opts.serverDown = true;
    await t.updater.check();
    expect(t.requests.some((u) => u.endsWith('.zip'))).toBe(false);
    expect(t.status().merkez).toEqual({ acik: true, hedef: null });
  });

  it('merkezCap (saf): hedef yoksa kurulu derlemede kalınır, sunucu yoksa son karar', async () => {
    const { merkezCap, planUpdate } = await load('guncelle.mjs');
    expect(merkezCap({ server: { merkez: { enabled: true, hedef: null } }, last: null, installedBuild: 5 }).cap).toBe(5);
    // İzin gönderilen derlemeye bağlı: sonradan kanala giren, gönderilmemiş derleme kendiliğinden kurulmaz (son denetim
    // bulgu 3). Kanal ilerlerse indirilmiş yük tutulur (check). Kurulu derlemeden yeni olmayan hedef izin değildir
    expect(merkezCap({ server: { merkez: { enabled: true, hedef: 9 } }, last: null, installedBuild: 5 }).cap).toBe(9);
    expect(merkezCap({ server: { merkez: { enabled: true, hedef: 5 } }, last: null, installedBuild: 5 }).cap).toBe(5);
    expect(merkezCap({ server: { merkez: { enabled: true, hedef: 4 } }, last: null, installedBuild: 5 }).cap).toBe(5);
    expect(merkezCap({ server: { merkez: { enabled: false, hedef: null } }, last: { acik: true, hedef: 6 }, installedBuild: 5 }).cap).toBe(Infinity);
    expect(merkezCap({ server: null, last: { acik: true, hedef: 6 }, installedBuild: 5 }).cap).toBe(6);
    expect(merkezCap({ server: null, last: { acik: true, hedef: 5 }, installedBuild: 5 }).cap).toBe(5);
    expect(merkezCap({ server: null, last: null, installedBuild: 5 }).cap).toBe(Infinity);
    // Eski sunucu (Merkez alanı yok): sınır yok
    expect(merkezCap({ server: { dayOpen: false }, last: null, installedBuild: 5 }).cap).toBe(Infinity);
    const m = { build: 10, version: '0.3.0', node: { version: '24.22.3', abi: '137' }, sqlite: { version: '12.11.1' } };
    const inst = { build: 5, sqlite: '12.11.1', nodeAbi: '137' };
    expect(planUpdate({ installed: inst, nodeVersion: '24.22.3', manifest: m, cap: 9 })).toBeNull();
    expect(planUpdate({ installed: inst, nodeVersion: '24.22.3', manifest: m, cap: 10 })).toMatchObject({ build: 10 });
  });
});

describe('güncelleme: temizlik hata fırlatmaz (bulgu 16)', () => {
  it('kurulumun hata ve geri dönüş yollarında ve açılışta klasör silme korumalı (yalnız hazırlık fırlatabilir)', () => {
    const src = readFileSync(join(__dirname, '../scripts/kasa/windows/kurulum/guncelle.mjs'), 'utf8');
    const body = (from: string, to: string) => src.slice(src.indexOf(from), src.indexOf(to, src.indexOf(from)));
    const install = body('async function install(job)', '\n  return {');
    const start = body('    start() {', '\n    },');
    expect(install).not.toMatch(/\brmDir\(/);
    expect(start).not.toMatch(/\brmDir\(/);
    expect(install).toMatch(/rmDirSafe\(/);
  });
});

describe('güncelleme: kurulum akışı', () => {
  it('gün kapalıyken: yedek, klasör değişimi, deneme; başarıda bekçi 75 koduyla yeniden açılır', async () => {
    const t = await setup();
    t.updater.start();
    expect(t.status()).toMatchObject({ durum: 'guncel', kurulu: { build: BUILD_OLD } });
    await t.updater.check();
    expect(JSON.parse(readFileSync(join(t.app, 'package.json'), 'utf8')).build).toBe(BUILD_NEW);
    expect(readFileSync(join(t.app, 'bekci.mjs'), 'utf8')).toBe('// yeni');
    // Yerel modül eskisinden taşındı (Node ve better-sqlite3 değişmedi: açık kaynaklara istek yok)
    expect(readFileSync(join(t.app, 'node_modules/better-sqlite3/build/Release/better_sqlite3.node'), 'utf8')).toBe('ikili');
    const disHost = (u: string) => /(^|\.)(nodejs\.org|github\.com)$/.test(new URL(u).hostname);
    expect(t.requests.some(disHost)).toBe(false);
    expect(readFileSync(join(t.installDir, 'app.eski/bekci.mjs'), 'utf8')).toBe('// eski');
    const backups = readdirSync(join(t.home, 'backups'));
    expect(backups).toHaveLength(1);
    expect(backups[0]).toMatch(new RegExp(`^${YEDEK_DOSYA_ONEKI}guncelleme-${BUILD_NEW}-.*\\.db$`));
    expect(t.events).toEqual(['durdur', 'deneme']);
    expect(t.exits).toEqual([75]);
    expect(t.status()).toMatchObject({ durum: 'guncel', mesaj: 'Güncellendi', kurulu: { build: BUILD_NEW } });
  });

  it('yeni sürüm açılmazsa eski klasöre dönülür, sunucu yeniden açılır, o derleme bir daha denenmez', async () => {
    const t = await setup({ healthy: false });
    t.updater.start();
    await t.updater.check();
    expect(JSON.parse(readFileSync(join(t.app, 'package.json'), 'utf8')).build).toBe(BUILD_OLD);
    expect(readFileSync(join(t.app, 'bekci.mjs'), 'utf8')).toBe('// eski');
    expect(existsSync(join(t.installDir, 'app.eski'))).toBe(false);
    expect(t.events).toEqual(['durdur', 'deneme', 'başlat']);
    expect(t.exits).toEqual([]);
    expect(t.status()).toMatchObject({ durum: 'geri-dondu', basarisiz: [BUILD_NEW] });
    // Sonraki denetim aynı derlemeyi indirip kurmaya çalışmaz
    const before = t.requests.length;
    await t.updater.check();
    expect(t.requests.slice(before).filter((u) => u.endsWith('.zip') || u.includes('guncelleme-durumu'))).toEqual([]);
    expect(t.status().durum).toBe('geri-dondu');
  });

  it('gün kapalı ama cihazda banka gün sonu sürerken kurulmaz; gün sonu bitince kurulur', async () => {
    const t = await setup({ dayOpen: false, mesgul: true, eod: true });
    t.updater.start();
    await t.updater.check();
    // İndirildi, sunucu durdurulmadı: gün sonu yarıda kesilmez
    expect(t.events).toEqual([]);
    expect(JSON.parse(readFileSync(join(t.app, 'package.json'), 'utf8')).build).toBe(BUILD_OLD);
    expect(t.status()).toMatchObject({ durum: 'bekliyor', yeni: { build: BUILD_NEW } });
    t.opts.mesgul = false;
    t.opts.eod = false;
    await t.updater.check();
    expect(t.events).toEqual(['durdur', 'deneme']);
    expect(t.exits).toEqual([75]);
  });

  it('gün kapalıyken yalnız banka gün sonu beklenir: yazarkasada bekleyen sepet (site siparişi) kurulumu süresiz tutmaz', async () => {
    // Gün sonunu yalnız kasanın açık adisyonu tutar; site siparişinin bekleyen sepeti gün kapalıyken de kalabilir ve
    // biri çözene dek sunucu "meşgul" der. Gün kapalıyken bu beklenmez (inceleme, 23 Kas 2026)
    const t = await setup({ dayOpen: false, mesgul: true, eod: false });
    t.updater.start();
    await t.updater.check();
    expect(t.events).toEqual(['durdur', 'deneme']);
    expect(t.exits).toEqual([75]);
  });

  it('gün açıkken kurulmaz: indirilir ve "gün kapanınca" bekler', async () => {
    const t = await setup({ dayOpen: true });
    t.updater.start();
    await t.updater.check();
    expect(t.events).toEqual([]);
    expect(JSON.parse(readFileSync(join(t.app, 'package.json'), 'utf8')).build).toBe(BUILD_OLD);
    expect(t.status()).toMatchObject({ durum: 'bekliyor', yeni: { build: BUILD_NEW } });
    expect(existsSync(join(t.home, `guncelleme/indirilen/${UYGULAMA_ZIP_ONEKI}${BUILD_NEW}.zip`))).toBe(true);
  });

  it('"Şimdi güncelle" gün açıkken hemen kurar (patron onayladı); onaysız istek gün kapanınca kurar', async () => {
    const wait = await setup({ dayOpen: true });
    wait.updater.start();
    await wait.updater.requestNow();
    expect(wait.events).toEqual([]);
    expect(wait.status()).toMatchObject({ durum: 'bekliyor', yeni: { build: BUILD_NEW } });
    expect(wait.status().sonIstek).toEqual(expect.any(String));
    // İndirilmiş sürüm "şimdi kur" ile kanala yeniden sormadan kurulur
    const before = wait.requests.filter((u) => u.endsWith('.zip')).length;
    await wait.updater.requestNow({ force: true });
    expect(wait.requests.filter((u) => u.endsWith('.zip')).length).toBe(before);
    expect(wait.events).toEqual(['durdur', 'deneme']);
    expect(wait.exits).toEqual([75]);
    expect(JSON.parse(readFileSync(join(wait.app, 'package.json'), 'utf8')).build).toBe(BUILD_NEW);
  });

  it('otomatik güncelleme kapalıyken kendiliğinden denetlemez; "Şimdi güncelle" denetler ve kurar', async () => {
    const t = await setup({ mode: 'kapali' });
    t.updater.start();
    await t.updater.check();
    expect(t.requests).toEqual([]);
    expect(t.status().durum).toBe('kapali');
    await t.updater.requestNow();
    expect(t.requests).toContain('https://kanal.test/guncelleme/surum.json');
    expect(t.exits).toEqual([75]);
    expect(t.status()).toMatchObject({ durum: 'guncel', mesaj: 'Güncellendi', kurulu: { build: BUILD_NEW } });
  });

  it('Merkez bu dükkâna göndermediyse otomatik denetim kurmaz; kafede "Şimdi güncelle" Merkez’i aşıp kurar', async () => {
    const t = await setup({ merkez: { enabled: true, hedef: null } });
    t.updater.start();
    await t.updater.check();
    expect(t.events).toEqual([]);
    expect(t.status().mesaj).toContain("Merkez'den gönderilince");
    await t.updater.requestNow();
    expect(t.events).toEqual(['durdur', 'deneme']);
    expect(t.exits).toEqual([75]);
  });

  it('kurulacak sürüm yoksa elle istek "Güncel" der; otomatik kapalıyken sonraki denetim yapılmaz', async () => {
    const t = await setup({ mode: 'kapali', healthy: false });
    t.updater.start();
    await t.updater.requestNow({ force: true });
    // Yeni sürüm açılmadı: eski sürüme dönüldü, o derleme bir daha denenmez
    expect(t.status().durum).toBe('geri-dondu');
    await t.updater.requestNow();
    expect(t.status().mesaj).toContain('bir daha denenmeyecek');
    const before = t.requests.length;
    await t.updater.check();
    expect(t.requests.length).toBe(before);
  });

  it('özet tutmazsa kurulmaz ve dosya saklanmaz', async () => {
    const t = await setup({ zipSha: 'b'.repeat(64) });
    t.updater.start();
    await t.updater.check();
    expect(t.events).toEqual([]);
    expect(t.status().durum).toBe('hata');
    expect(existsSync(join(t.home, `guncelleme/indirilen/${UYGULAMA_ZIP_ONEKI}${BUILD_NEW}.zip`))).toBe(false);
  });

  it('başka hosta yönlendirme reddedilir; kanala ulaşılamaması kasayı durdurmaz', async () => {
    const t = await setup({ redirect: 'https://evil.example/surum.json' });
    t.updater.start();
    await t.updater.check();
    expect(t.requests).not.toContain('https://evil.example/surum.json');
    expect(t.status()).toMatchObject({ durum: 'guncel' });
    expect(t.status().sonHata.mesaj).toMatch(/yönlendirme/);
    expect(t.events).toEqual([]);
  });
});

describe('güncelleme: menünün kaynağı (MO-51a)', () => {
  /** Sunucunun yazdığı kayıt (server/lib/surum.ts writeMenuKipi) */
  const kipYaz = (home: string, kip: string, bekleyen: string | null = null, seviye?: number) => {
    mkdirSync(join(home, 'guncelleme'), { recursive: true });
    writeFileSync(join(home, 'guncelleme', 'menu-kipi.json'), JSON.stringify({ kip, bekleyen, ...(seviye !== undefined ? { seviye } : {}), at: new Date().toISOString() }));
  };
  const kurulu = (app: string) => JSON.parse(readFileSync(join(app, 'package.json'), 'utf8')).build;

  it("kip 'site' iken (ya da kayıt yokken) bugünkü gibi: kipleri bilmeyen derleme de kurulur", async () => {
    const t = await setup();
    t.updater.start();
    await t.updater.check();
    expect(kurulu(t.app)).toBe(BUILD_NEW);
    const s = await setup();
    kipYaz(s.home, 'site');
    s.updater.start();
    await s.updater.check();
    expect(kurulu(s.app)).toBe(BUILD_NEW);
  });

  it("kip 'panel' iken panel kipini bilmeyen derleme indirilmez, kurulmaz; neden durumda Türkçe yazar", async () => {
    for (const menuKipleri of [undefined, ['site'], ['site', 'karma']]) {
      const t = await setup(menuKipleri ? { menuKipleri } : {});
      kipYaz(t.home, 'panel');
      t.updater.start();
      await t.updater.check();
      expect(t.requests.some((u) => u.endsWith('.zip'))).toBe(false);
      expect(t.events).toEqual([]);
      expect(kurulu(t.app)).toBe(BUILD_OLD);
      expect(t.status()).toMatchObject({ durum: 'guncel', yeni: null });
      expect(t.status().mesaj).toBe(`Yeni sürüm 0.2.0 (${BUILD_NEW}) kurulmadı: menünün Asil yönetim panelinden alınmasını bilmiyor, menü bozulmasın diye bu kasaya kurulmaz. Daha yeni bir sürüm çıkınca kurulur`);
    }
  });

  it('kip karma ya da gün kapanınca karma olacakken de; elle "Şimdi güncelle" de aşamaz', async () => {
    const t = await setup();
    kipYaz(t.home, 'site', 'karma');
    t.updater.start();
    await t.updater.requestNow({ force: true });
    expect(kurulu(t.app)).toBe(BUILD_OLD);
    expect(t.status().mesaj).toMatch(/kurulmadı: menünün Asil yönetim panelinden alınmasını bilmiyor/);
  });

  it('kipi bilen yeni derleme kurulur (panel ve karma)', async () => {
    for (const kip of ['panel', 'karma']) {
      const t = await setup({ menuKipleri: ['site', 'karma', 'panel'] });
      kipYaz(t.home, kip);
      t.updater.start();
      await t.updater.check();
      expect(kurulu(t.app)).toBe(BUILD_NEW);
      expect(t.exits).toEqual([75]);
    }
  });

  it('kipi değiştiren PR geri alınmış daha yeni derleme (liste aynı, seviye düşük) panel kipindeki kasaya kurulmaz; kip site iken kurulur', async () => {
    const tam = ['site', 'karma', 'panel'];
    // Kasadaki sürümün seviyesi 2; kanaldaki daha yeni numaralı derleme listeyi taşıyor ama seviyesi 1 (ya da alan yok)
    for (const menuKipSeviyesi of [1, undefined]) {
      const t = await setup({ menuKipleri: tam, ...(menuKipSeviyesi !== undefined ? { menuKipSeviyesi } : {}) });
      kipYaz(t.home, 'panel', null, 2);
      t.updater.start();
      await t.updater.check();
      expect(t.requests.some((u) => u.endsWith('.zip'))).toBe(false);
      expect(kurulu(t.app)).toBe(BUILD_OLD);
      expect(t.status().mesaj).toMatch(/kurulmadı: menünün Asil yönetim panelinden alınmasını bilmiyor/);
    }
    // Seviyesi kayıttakine eşit ya da yüksek derleme kurulur
    const ok = await setup({ menuKipleri: tam, menuKipSeviyesi: 2 });
    kipYaz(ok.home, 'panel', null, 2);
    ok.updater.start();
    await ok.updater.check();
    expect(kurulu(ok.app)).toBe(BUILD_NEW);
    // Kip site iken seviyeye bakılmaz (bugünkü davranış)
    const site = await setup({ menuKipleri: tam, menuKipSeviyesi: 1 });
    kipYaz(site.home, 'site', null, 2);
    site.updater.start();
    await site.updater.check();
    expect(kurulu(site.app)).toBe(BUILD_NEW);
  });

  it('indirildikten sonra kip değişirse (gün içinde geçiş dönemi açıldı) gün kapanınca kurulmaz', async () => {
    const t = await setup({ dayOpen: true });
    t.updater.start();
    await t.updater.check();
    expect(t.status().durum).toBe('bekliyor');
    kipYaz(t.home, 'site', 'karma');
    t.opts.dayOpen = false;
    await t.updater.tryInstall();
    expect(t.events).toEqual([]);
    expect(kurulu(t.app)).toBe(BUILD_OLD);
    expect(t.status()).toMatchObject({ durum: 'guncel', yeni: null });
    expect(t.status().mesaj).toMatch(/kurulmadı: menünün Asil yönetim panelinden alınmasını bilmiyor/);
  });

  it('Merkez gönderse de kurulmaz; bozuk kayıt dosyası bugünkü davranıştır', async () => {
    const t = await setup({ merkez: { enabled: true, hedef: BUILD_NEW } });
    kipYaz(t.home, 'panel');
    t.updater.start();
    await t.updater.check();
    expect(kurulu(t.app)).toBe(BUILD_OLD);
    expect(t.status().mesaj).toMatch(/kurulmadı/);
    const b = await setup();
    mkdirSync(join(b.home, 'guncelleme'), { recursive: true });
    writeFileSync(join(b.home, 'guncelleme', 'menu-kipi.json'), '{bozuk');
    b.updater.start();
    await b.updater.check();
    expect(kurulu(b.app)).toBe(BUILD_NEW);
  });
});

describe('güncelleme: şube profili (KP-4, profil seviyesi)', () => {
  /** Sunucunun yazdığı kayıt (server/lib/surum.ts writeProfilSeviyesi); profil varsayılanken dosya yoktur */
  const profilYaz = (home: string, seviye: unknown) => {
    mkdirSync(join(home, 'guncelleme'), { recursive: true });
    writeFileSync(join(home, 'guncelleme', 'profil.json'), JSON.stringify({ seviye, at: new Date().toISOString() }));
  };
  const kurulu = (app: string) => JSON.parse(readFileSync(join(app, 'package.json'), 'utf8')).build;
  const NOT = `Yeni sürüm 0.2.0 (${BUILD_NEW}) kurulmadı: şube profilini (ülke, para birimi, vergi) bilmiyor, tutarlar ve vergi yanlış görünmesin diye bu kasaya kurulmaz. Daha yeni bir sürüm çıkınca kurulur`;

  it('profil varsayılan (dosya yok, seviye 0 ya da bozuk): alanı olmayan derleme de bugünkü gibi kurulur', async () => {
    for (const yaz of [null, 0, 'bozuk']) {
      const t = await setup();
      if (yaz === 'bozuk') {
        mkdirSync(join(t.home, 'guncelleme'), { recursive: true });
        writeFileSync(join(t.home, 'guncelleme', 'profil.json'), '{bozuk');
      } else if (yaz !== null) profilYaz(t.home, yaz);
      t.updater.start();
      await t.updater.check();
      expect(kurulu(t.app)).toBe(BUILD_NEW);
      expect(t.exits).toEqual([75]);
    }
  });

  it('profilli kasa: alanı olmayan ya da seviyesi düşük derleme indirilmez, kurulmaz; Merkez gönderse ve elle istense de; neden Türkçe', async () => {
    for (const profilSeviyesi of [undefined, 1]) {
      const t = await setup({ ...(profilSeviyesi !== undefined ? { profilSeviyesi } : {}), merkez: { enabled: true, hedef: BUILD_NEW } });
      profilYaz(t.home, 2);
      t.updater.start();
      await t.updater.check();
      expect(t.requests.some((u) => u.endsWith('.zip'))).toBe(false);
      expect(t.events).toEqual([]);
      expect(kurulu(t.app)).toBe(BUILD_OLD);
      expect(t.status()).toMatchObject({ durum: 'guncel', yeni: null, mesaj: NOT });
      await t.updater.requestNow({ force: true });
      expect(kurulu(t.app)).toBe(BUILD_OLD);
    }
  });

  it('profilli kasa: seviyesi eşit ya da yüksek derleme kurulur', async () => {
    for (const profilSeviyesi of [1, 2]) {
      const t = await setup({ profilSeviyesi });
      profilYaz(t.home, 1);
      t.updater.start();
      await t.updater.check();
      expect(kurulu(t.app)).toBe(BUILD_NEW);
      expect(t.exits).toEqual([75]);
    }
  });

  it('indirildikten sonra profil geldiyse (gün kapanınca uygulandı) kurulmaz', async () => {
    const t = await setup({ dayOpen: true });
    t.updater.start();
    await t.updater.check();
    expect(t.status().durum).toBe('bekliyor');
    profilYaz(t.home, 1);
    t.opts.dayOpen = false;
    await t.updater.tryInstall();
    expect(t.events).toEqual([]);
    expect(kurulu(t.app)).toBe(BUILD_OLD);
    expect(t.status()).toMatchObject({ durum: 'guncel', yeni: null, mesaj: NOT });
  });
});

/**
 * KAPANIŞTA-GÜNCELLE (4 Aralık 2026): Marina kasası gün sonundan 4 dk sonra kapatıldığı için hiç güncellenmedi (kurulum
 * gün açıkken 5 dakikada bir soruyordu, açılışta ilk denetim 2 dakika sonraydı). Gün sonu alınınca bekleyen sürüm hemen
 * kurulur; açılışta gün kapalıysa ilk denetim beklenmez. Gün açıkken davranış aynı
 */
describe('güncelleme: gün sonunda ve açılışta hemen (KAPANIŞTA-GÜNCELLE)', () => {
  const sonZamanlanan = (t: { scheduled: { fn: () => void; ms: number }[] }) => t.scheduled.at(-1)!;
  const kanalSoruldu = (t: { requests: string[] }) => t.requests.some((u) => u.endsWith('/surum.json'));

  it('açılışta gün kapalıysa sunucu yanıt verir vermez denetler ve kurar (2 dakika beklemez)', async () => {
    const { FIRST_POLL_MS } = await load('guncelle.mjs');
    const t = await setup({ dayOpen: false });
    t.updater.start();
    expect(sonZamanlanan(t).ms).toBe(FIRST_POLL_MS);
    expect(kanalSoruldu(t)).toBe(false);
    await sonZamanlanan(t).fn();
    expect(t.events).toEqual(['durdur', 'deneme']);
    expect(t.exits).toEqual([75]);
  });

  it('açılışta gün açıksa ilk denetim bugünkü gibi 2 dakika sonra; sunucu henüz yanıt vermiyorsa 5 sn sonra yeniden sorar', async () => {
    const { FIRST_CHECK_MS, FIRST_POLL_MS } = await load('guncelle.mjs');
    const acik = await setup({ dayOpen: true });
    acik.updater.start();
    await sonZamanlanan(acik).fn();
    expect(kanalSoruldu(acik)).toBe(false);
    const sonraki = sonZamanlanan(acik);
    expect(sonraki.ms).toBeGreaterThan(FIRST_CHECK_MS - 10_000);
    expect(sonraki.ms).toBeLessThanOrEqual(FIRST_CHECK_MS);
    await sonraki.fn();
    expect(kanalSoruldu(acik)).toBe(true);
    expect(acik.events).toEqual([]);
    expect(acik.status()).toMatchObject({ durum: 'bekliyor', yeni: { build: BUILD_NEW } });

    const kapali = await setup({ serverDown: true });
    kapali.updater.start();
    await sonZamanlanan(kapali).fn();
    expect(kanalSoruldu(kapali)).toBe(false);
    expect(sonZamanlanan(kapali).ms).toBe(FIRST_POLL_MS);
    kapali.opts.serverDown = false;
    kapali.opts.dayOpen = false;
    await sonZamanlanan(kapali).fn();
    expect(kapali.exits).toEqual([75]);
  });

  it('gün sonu: indirilmiş sürüm hemen kurulur; banka gün sonu sürerken 15 sn sonra yeniden sorulur', async () => {
    const { EOD_POLL_MS } = await load('guncelle.mjs');
    const t = await setup({ dayOpen: true });
    t.updater.start();
    await t.updater.check();
    expect(t.status()).toMatchObject({ durum: 'bekliyor', yeni: { build: BUILD_NEW } });
    t.opts.dayOpen = false;
    t.opts.eod = true;
    const indirme = t.requests.filter((u) => u.endsWith('.zip')).length;
    await t.updater.dayClosed();
    expect(t.events).toEqual([]);
    expect(sonZamanlanan(t).ms).toBe(EOD_POLL_MS);
    t.opts.eod = false;
    await sonZamanlanan(t).fn();
    // Yeniden indirilmez: indirilmiş yük kurulur
    expect(t.requests.filter((u) => u.endsWith('.zip')).length).toBe(indirme);
    expect(t.events).toEqual(['durdur', 'deneme']);
    expect(t.exits).toEqual([75]);
  });

  it('gün sonu isteği zamanlayıcıyla aynı anda gelse de tek kurulum (aynı yük iki kez kurulmaz)', async () => {
    const t = await setup({ dayOpen: true });
    t.updater.start();
    await t.updater.check();
    t.opts.dayOpen = false;
    // Banka gün sonu bitince süren 15 sn zamanlayıcısı ile gün sonunun isteği aynı anda
    await Promise.all([t.updater.tryInstall(), t.updater.dayClosed(), t.updater.tryInstall()]);
    expect(t.events).toEqual(['durdur', 'deneme']);
    expect(t.exits).toEqual([75]);
  });

  it('gün sonu isteği durum dosyasına yazılır (sonIstek): pencere denetimin bitmesini bekler', async () => {
    const t = await setup({ dayOpen: true, channelBuild: BUILD_OLD });
    t.updater.start();
    await t.updater.dayClosed();
    const s = t.status();
    expect(s.sonIstek).toEqual(expect.any(String));
    expect(Date.parse(s.sonKontrol)).toBeGreaterThanOrEqual(Date.parse(s.sonIstek));
  });

  it('gün sonu: indirilmiş sürüm yoksa kanala hemen sorar, indirip kurar', async () => {
    const t = await setup({ dayOpen: false });
    t.updater.start();
    await t.updater.dayClosed();
    expect(kanalSoruldu(t)).toBe(true);
    expect(t.exits).toEqual([75]);
  });

  it('gün sonu elle istek değildir: Merkez göndermediyse kurmaz; otomatik güncelleme kapalıyken hiçbir şey yapmaz', async () => {
    const merkez = await setup({ dayOpen: false, merkez: { enabled: true, hedef: null } });
    merkez.updater.start();
    await merkez.updater.dayClosed();
    expect(merkez.events).toEqual([]);
    expect(merkez.requests.some((u) => u.endsWith('.zip'))).toBe(false);
    expect(merkez.status().mesaj).toMatch(/Merkez'den gönderilince/);

    const kapali = await setup({ dayOpen: false, mode: 'kapali' });
    kapali.updater.start();
    await kapali.updater.dayClosed();
    expect(kapali.requests).toEqual([]);
    expect(kapali.events).toEqual([]);
  });

  it('bekçi gün sonunun isteğini güncelleyicinin gün sonu yoluna iletir (elle istek yoluna değil)', () => {
    const bekci = readFileSync(join(__dirname, '../scripts/kasa/windows/kurulum/bekci.mjs'), 'utf8');
    const kol = bekci.slice(bekci.indexOf('if (req.by === GUN_SONU_ISTEGI) {'), bekci.indexOf('if (req.by === KURULUM_ISTEGI) {'));
    expect(kol).toContain("updateMode(envFor()) === 'kapali'");
    expect(kol).toContain('updater.dayClosed()');
    expect(kol).not.toContain('requestNow');
    expect(bekci).toContain("const GUN_SONU_ISTEGI = 'gun-sonu';");
  });
});
