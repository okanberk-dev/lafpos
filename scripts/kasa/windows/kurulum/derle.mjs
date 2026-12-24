// AsilPOS Windows kurulum dosyasını derler: dist/windows/AsilPOS-Kurulum-<sürüm>.exe
// Uygulama yükü (paket.mjs: tek dosyalık sunucu, arayüz, göçler, menü anlık görüntüsü, bekçi ve güncelleyici) güncelleme
// kanalınınkiyle aynıdır; yanına Windows için Node (LTS) ve better-sqlite3'ün win32-x64 ikilisi (surumler.mjs'teki
// özetlerle doğrulanır) ve başlatıcı (baslat.cmd) konur; makensis asilpos.nsi ile kurulumu üretir.
// Kurulumdan önce aynı paket açılıp denenir (giriş, açılış verisi, arayüz, günlük): Windows'ta pakettekinin aynısı
// (indirilen node.exe ve better-sqlite3'ün Windows ikilisi), macOS ve Linux'ta bu bilgisayarın Node'u ve ikilisiyle.
// Gerekenler: makensis (macOS: brew install makensis, Linux: apt install nsis, Windows: NSIS 3; PATH'te değilse
// Program Files\NSIS'te aranır, MAKENSIS ile de verilir). CI'da .github/workflows/windows.yml, kasaya giden dosyalar
// değişince koşar.
// Kullanım: npm run kurulum:windows            arayüzü derler, dener, kurulumu üretir
//           npm run kurulum:windows -- --hizli arayüzü yeniden derlemez, denemeyi atlar
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir, totalmem } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { envSample, heapLimitMb } from './ayarlar.mjs';
import { MENU_KIP_SEVIYESI, MENU_KIPLERI, PROFIL_SEVIYESI } from './guncelle.mjs';
import { buildInfo, ROOT, SQLITE_BINARY, sqliteVersion, stageApp, YAZI_LISANSI } from './paket.mjs';
import { onarimBetigi } from './web-kurucu.mjs';
import { NODE_ABI, NODE_SHA256, NODE_VERSION, nodeZipName, nodeZipUrl, sqliteSha256, sqliteTarName, sqliteTarUrl } from './surumler.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const WIN = process.platform === 'win32';
const OUT = join(ROOT, 'dist/windows');
const STAGE = join(OUT, 'stage');
/**
 * Paket üç klasör (asilpos.nsi): yuk\ kurulumda yan klasöre açılıp eskisiyle yer değiştiren app\ ve node\, kok\ kurulum
 * klasörünün kök dosyaları (başlatıcı, kasa kısayolunun eski yolu, yönetim betiği, simge, notlar, ayar örneği), onarim\
 * kurulum süresince kurulum klasöründe duran onarım betiği (KK1; kurulum bitince silinir, kök dosya değil)
 */
const YUK = join(STAGE, 'yuk');
const KOK = join(STAGE, 'kok');
const ONARIM = join(STAGE, 'onarim');
const APP = join(YUK, 'app');
const CACHE = join(ROOT, 'node_modules/.cache/asilpos-windows');
const fast = process.argv.includes('--hizli');
const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
/** Derleme numarası (HEAD commit'inin zamanı): güncelleme kanalıyla aynı */
const BUILD = buildInfo();
/**
 * Kurulum dosyasının sürümü (Windows'un Uygulamalar listesinde): CI ASILPOS_SURUM ile package.json'ın major.minor'u +
 * çalıştırma no verir (.github/workflows/windows.yml); yoksa package.json'ınki
 */
const VERSION = process.env.ASILPOS_SURUM || pkg.version;
if (!/^\d{1,5}\.\d{1,5}\.\d{1,5}$/.test(VERSION)) throw new Error(`ASILPOS_SURUM anlaşılmadı: ${VERSION}`);

const step = (s) => console.log(`\n▸ ${s}`);
const run = (cmd, args, env) => execFileSync(cmd, args, { stdio: 'inherit', cwd: ROOT, env: env && { ...process.env, ...env } });
const sha256 = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');
const crlf = (s) => s.replace(/\r?\n/g, '\r\n');
/**
 * Arşiv açıcı. Windows'ta System32'deki tar (bsdtar: .tar.gz ve .zip açar); PATH'teki Git tar'ı "C:\…" yolunu uzak
 * makine adresi sanıp düşer
 */
const TAR = WIN ? join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe') : 'tar';
/** Windows'ta silinen klasördeki dosyayı kapanmakta olan süreç bir an tutabilir (EBUSY): birkaç kez denenir */
const rmTree = (dir) => rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });

async function download(url, file) {
  if (existsSync(file)) return file;
  console.log(`  indiriliyor: ${url}`);
  mkdirSync(dirname(file), { recursive: true });
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  writeFileSync(`${file}.part`, Buffer.from(await res.arrayBuffer()));
  renameSync(`${file}.part`, file);
  return file;
}

/** Dosya Windows x64 ikilisi mi (MZ + PE başlığı, makine 0x8664) */
function assertWinX64(file) {
  const b = readFileSync(file);
  const pe = b.readUInt32LE(0x3c);
  if (b.toString('latin1', 0, 2) !== 'MZ' || b.toString('latin1', pe, pe + 4) !== 'PE\0\0' || b.readUInt16LE(pe + 4) !== 0x8664) {
    throw new Error(`${file} Windows x64 ikilisi değil`);
  }
}

function freePort() {
  return new Promise((ok, fail) => {
    const s = createServer();
    s.on('error', fail);
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => ok(port));
    });
  });
}

async function bundleServer() {
  step(`Uygulama yükü (sunucu tek dosyada, arayüz, bekçi, güncelleyici; derleme ${BUILD.build})`);
  const meta = await stageApp({ appDir: APP, webDir: join(ROOT, 'dist/web'), ...BUILD });
  if (meta.version !== pkg.version) throw new Error('package.json sürümü okunamadı');
  // Zamanlanmış görev bekçiyi bu başlatıcıdan açar: güncelleme node.exe'yi değiştirdiyse yenisini yerine koyar
  mkdirSync(KOK, { recursive: true });
  writeFileSync(join(KOK, 'baslat.cmd'), crlf(readFileSync(join(HERE, 'baslat.cmd'), 'utf8')));
}

async function nativeSqlite() {
  step('better-sqlite3 (win32-x64, Node ABI ' + NODE_ABI + ')');
  const version = sqliteVersion();
  const want = sqliteSha256(version);
  const tgz = await download(sqliteTarUrl(version), join(CACHE, sqliteTarName(version)));
  if (sha256(tgz) !== want) {
    rmSync(tgz, { force: true });
    throw new Error(`${sqliteTarName(version)} SHA-256 özeti tutmadı (surumler.mjs: ${want}); dosya silindi, yeniden deneyin`);
  }
  const dir = join(APP, 'node_modules/better-sqlite3');
  run(TAR, ['-xzf', tgz, '-C', dir]);
  assertWinX64(join(APP, SQLITE_BINARY));
}

async function windowsNode() {
  step(`Node ${NODE_VERSION} (win-x64)`);
  const zipName = nodeZipName();
  const sums = await download(`https://nodejs.org/dist/v${NODE_VERSION}/SHASUMS256.txt`, join(CACHE, `SHASUMS256-v${NODE_VERSION}.txt`));
  const zip = await download(nodeZipUrl(), join(CACHE, zipName));
  const want = readFileSync(sums, 'utf8')
    .split('\n')
    .find((l) => l.trim().endsWith(`  ${zipName}`))
    ?.split(/\s+/)[0];
  // Hem nodejs.org'un listesi hem betikteki sabit: sürüm yükseltilirken özet de bilerek değişir
  if (want !== NODE_SHA256 || sha256(zip) !== NODE_SHA256) {
    rmSync(zip, { force: true });
    throw new Error(`${zipName} SHA-256 özeti tutmadı (nodejs.org: ${want ?? 'yok'}, betik: ${NODE_SHA256}); dosya silindi, yeniden deneyin`);
  }
  const tmp = mkdtempSync(join(tmpdir(), 'asilpos-node-'));
  const members = [`node-v${NODE_VERSION}-win-x64/node.exe`, `node-v${NODE_VERSION}-win-x64/LICENSE`];
  if (process.platform === 'linux') run('unzip', ['-q', '-o', zip, ...members, '-d', tmp]);
  else run(TAR, ['-xf', zip, '-C', tmp, ...members]);
  mkdirSync(join(YUK, 'node'), { recursive: true });
  for (const m of members) cpSync(join(tmp, m), join(YUK, 'node', m.split('/').pop()));
  rmTree(tmp);
  assertWinX64(join(YUK, 'node/node.exe'));
}

function windowsFiles() {
  step('Kısayollar, yönetim betiği, notlar');
  cpSync(join(ROOT, 'scripts/kasa/windows/AsilPOS-Kasa.bat'), join(KOK, 'AsilPOS-Kasa.bat'));
  cpSync(join(HERE, 'asilpos.ico'), join(KOK, 'asilpos.ico'));
  // Ad değişikliğinden önceki kısayollar ve Uygulamalar kaydı eski adları çağırır: kasa kısayolu yenisine yönlendirir,
  // simge aynı dosyanın kopyası (web-kurucu.mjs shellFiles ile aynı)
  cpSync(join(ROOT, 'scripts/kasa/windows/LafPOS-Kasa.bat'), join(KOK, 'LafPOS-Kasa.bat'));
  cpSync(join(HERE, 'asilpos.ico'), join(KOK, 'lafpos.ico'));
  writeFileSync(join(KOK, 'yonet.ps1'), crlf(readFileSync(join(HERE, 'yonet.ps1'), 'utf8')));
  // Eski Not Defteri UTF-8'i BOM'la tanır
  writeFileSync(join(KOK, 'BENIOKU.txt'), `\uFEFF${crlf(readFileSync(join(HERE, 'BENIOKU.txt'), 'utf8'))}`);
  writeFileSync(join(KOK, 'ayarlar.env.ornek'), `\uFEFF${crlf(envSample(readFileSync(join(ROOT, '.env.example'), 'utf8')))}`);
  // Onarım betiği (KK1): Windows PowerShell 5.1 UTF-8'i BOM'la tanır (web-kurucu.mjs onarimBetigi ile aynı baytlar)
  mkdirSync(ONARIM, { recursive: true });
  writeFileSync(join(ONARIM, 'kurulum-onarim.ps1'), onarimBetigi(ROOT));
}

/**
 * Paketi bekçi üzerinden açıp dener. Windows'ta kurulumun taşıyacağı ikili çiftiyle (paketteki node.exe ve
 * better-sqlite3'ün indirilen Windows ikilisi): gerçekten yüklenen, kafeye gidenin aynısıdır. macOS ve Linux'ta
 * Windows ikilisi yüklenemez: bu bilgisayarın Node'u ve kendi sqlite ikilisi konur, gerisi aynı paket
 */
async function smokeTest() {
  step(`Paket deneniyor (bekçi, göçler, ilk kurulum, giriş, arayüz, günlük; ${WIN ? `paketteki Node ${NODE_VERSION}` : `bu bilgisayarın Node'u ${process.versions.node}`})`);
  const tmp = mkdtempSync(join(tmpdir(), 'asilpos-deneme-'));
  const home = join(tmp, 'veri');
  try {
    cpSync(APP, join(tmp, 'app'), { recursive: true });
    if (!existsSync(join(tmp, 'app', YAZI_LISANSI[1]))) throw new Error(`Pakette yazı tipinin lisansı yok: ${YAZI_LISANSI[1]}`);
    if (!WIN) cpSync(join(ROOT, 'node_modules/better-sqlite3/build/Release/better_sqlite3.node'), join(tmp, 'app/node_modules/better-sqlite3/build/Release/better_sqlite3.node'));
    const port = await freePort();
    const base = `http://127.0.0.1:${port}`;
    const node = WIN ? join(YUK, 'node', 'node.exe') : process.execPath;
    // ASILPOS_PAKET_DENEME: bekçi kurulumu yenilemez. Yenilese kök dosyaları deneme klasörüne koyar ve (yönetici
    // kabuğunda) bu bilgisayarda kurulu AsilPOS'un Başlat menüsü, masaüstü ve Başlangıç kısayollarını deneme bitince
    // silinen klasöre çevirirdi (inceleme, 23 Kas 2026)
    const env = { ...process.env, ASILPOS_HOME: home, ASILPOS_PORT: String(port), ASILPOS_HOST: '127.0.0.1', ASILPOS_NO_JOBS: '1', ASILPOS_PAKET_DENEME: '1', ...(WIN ? { LAFPOS_BEKCI_STDIN: '1' } : {}) };
    // Bellek sınırı ayar dosyasından gelsin: gerçek ortam değişkeni dosyadakini ezerdi
    delete env.ASILPOS_MAX_HEAP_MB;
    const child = spawn(node, [join(tmp, 'app/bekci.mjs')], {
      cwd: tmp,
      env,
      // Windows'ta sinyal yok (kill süreci sonlandırır, bekçi sunucuyu kapatamaz): durdurma standart girdiden
      stdio: [WIN ? 'pipe' : 'ignore', 'ignore', 'ignore'],
    });
    const fail = (msg) => {
      const log = existsSync(join(home, 'logs/sunucu.log')) ? readFileSync(join(home, 'logs/sunucu.log'), 'utf8') : '(günlük yok)';
      throw new Error(`${msg}\n--- sunucu.log ---\n${log}`);
    };
    try {
      for (let i = 0; ; i++) {
        // İlk açılış göçleri ve kurulum verisini yazar; Windows'ta virüs taraması yeni ikilileri bir süre tutabilir
        if (i > 300) fail('Sunucu 60 sn içinde açılmadı');
        const ok = await fetch(`${base}/api/health`).then((r) => r.ok, () => false);
        if (ok) break;
        await new Promise((r) => setTimeout(r, 200));
      }
      const html = await (await fetch(`${base}/`)).text();
      if (!html.includes('id="root"')) fail('Arayüz sayfası gelmedi');
      if (!(await (await fetch(`${base}/yonetim/genel`)).text()).includes('id="root"')) fail('Derin bağlantı arayüze düşmedi');
      const asset = html.match(/\/assets\/[^"]+\.js/)?.[0];
      if (!asset || !(await fetch(`${base}${asset}`)).ok) fail('Arayüz dosyaları gelmedi');
      // Arayüzün yedek sayfası API'yi yutmasın: bilinmeyen uç JSON hata döner (girişsiz 401)
      const unknown = await fetch(`${base}/api/olmayan-uc`);
      if (unknown.ok || !unknown.headers.get('content-type')?.includes('json')) fail(`Bilinmeyen API ucu JSON hata vermedi (${unknown.status})`);
      // Güncelleyicinin iki sorusu: sunucunun derlemesi ve (yalnız bu bilgisayardan) açık gün var mı
      const health = await (await fetch(`${base}/api/health`)).json();
      if (health.build !== BUILD.build) fail(`/api/health derleme numarasını vermedi (${health.build}, beklenen ${BUILD.build})`);
      const day = await (await fetch(`${base}/api/kasa/guncelleme-durumu`)).json();
      if (day.dayOpen !== false) fail(`Güncelleme durumu ucu açık gün yokken dayOpen: false demedi (${JSON.stringify(day)})`);
      const durum = join(home, 'guncelleme/durum.json');
      const st = existsSync(durum) ? JSON.parse(readFileSync(durum, 'utf8')) : null;
      if (st?.kurulu?.build !== BUILD.build) fail(`Bekçinin güncelleyicisi durum dosyasını yazmadı (${durum})`);
      // Kurulumu yenileyen bekçi açılışta önce kök dosyaları koyar (kısayollardan önce): deneme klasöründe olmamalı
      if (existsSync(join(tmp, 'AsilPOS-Kasa.bat'))) fail('Paket denemesinde bekçi kurulumu yeniledi (ASILPOS_PAKET_DENEME)');
      console.log(`  tamam: derleme ${BUILD.build}, güncelleme durumu "${st.durum}"`);
      const login = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ pin: '1897' }) });
      if (!login.ok) fail(`Örnek PIN'le giriş olmadı (${login.status})`);
      const { token } = await login.json();
      const boot = await fetch(`${base}/api/bootstrap`, { headers: { authorization: `Bearer ${token}` } });
      const data = boot.ok ? await boot.json() : null;
      if (!data?.products?.length) fail('Açılış verisinde ürün yok (menü anlık görüntüsü yüklenmedi)');
      console.log(`  tamam: ${data.products.length} ürün, ${data.tables?.length ?? 0} masa`);
      const logText = () => (existsSync(join(home, 'logs/sunucu.log')) ? readFileSync(join(home, 'logs/sunucu.log'), 'utf8') : '');
      // Ayarsız bellek sınırı bilgisayarın belleğinden (dörtte biri, 1024-4096 MB)
      const heapDefault = heapLimitMb(undefined, totalmem());
      if (!logText().includes(`bellek sınırı ${heapDefault} MB`)) fail(`Bekçi varsayılan bellek sınırını (${heapDefault} MB) yazmadı`);

      // ayarlar.env kaydedilince bekçi sunucuyu yeni ayarlarla (bellek sınırı dahil) yeniden başlatır
      writeFileSync(join(home, 'ayarlar.env'), '\uFEFF# deneme\r\nASILPOS_SESSION_HOURS=13\r\nASILPOS_MAX_HEAP_MB=768\r\n');
      for (let i = 0; ; i++) {
        // Bekçi ayar dosyasına 5 sn'de bir bakar; sunucu kapanıp yeniden açılır
        if (i > 200) fail('ayarlar.env değişince sunucu 40 sn içinde yeniden başlamadı');
        const restarted = logText().split('AsilPOS sunucusu hazır').length > 2;
        if (restarted && (await fetch(`${base}/api/health`).then((r) => r.ok, () => false))) break;
        await new Promise((r) => setTimeout(r, 200));
      }
      if (!logText().includes('bellek sınırı 768 MB')) fail('ayarlar.env\'deki ASILPOS_MAX_HEAP_MB bekçiye geçmedi');
      console.log(`  tamam: ayar değişince sunucu yeni ayarlarla açıldı (bellek sınırı ${heapDefault} → 768 MB)`);
    } finally {
      await stopWatchdog(child);
    }
    // Kurulumların kısayol adımı pakette çalışır (iki kurulum aynı listeyi buradan yazar): yalnız liste, Windows'a dokunmaz
    const liste = JSON.parse(execFileSync(node, [join(tmp, 'app/kurulum-yenile.mjs'), 'kisayollar', '--gruplar', 'masaustu,baslangic', '--yalniz-liste', '--kurulum', 'C:\\Program Files\\LafPOS'], { encoding: 'utf8' }));
    const kasa = liste.filter((k) => k.ad.endsWith('AsilPOS Kasa.lnk'));
    if (kasa.length !== 3 || !kasa.every((k) => k.arguman.endsWith('kasa-yazici.ps1" -Ac'))) throw new Error(`Kısayol listesi beklenmedik: ${JSON.stringify(kasa)}`);
    console.log(`  tamam: kurulumların kısayol listesi pakette (${liste.length} kısayol)`);
    const log = readFileSync(join(home, 'logs/sunucu.log'), 'utf8');
    if (!log.includes('AsilPOS sunucusu hazır')) throw new Error(`Günlükte sunucunun açıldığı yazmıyor:\n${log}`);
    for (const f of ['lafpos.db', 'secret.key']) if (!existsSync(join(home, f))) throw new Error(`${f} veri klasöründe yok`);
    // Bekçi durunca sunucu veritabanını düzgün kapatır: WAL ana dosyaya yazılır, -wal dosyası kalmaz
    if (existsSync(join(home, 'lafpos.db-wal'))) throw new Error(`Sunucu kapanırken veritabanını kapatmadı (lafpos.db-wal kaldı):\n${log}`);
    console.log('  tamam: bekçi durunca veritabanı düzgün kapandı');
  } finally {
    rmTree(tmp);
  }
}

/** Bekçiyi düzgün durdurur (sunucu veritabanını kapatır); süresinde kapanmazsa sonlandırır */
async function stopWatchdog(child) {
  if (child.exitCode != null || child.signalCode != null) return;
  const exited = once(child, 'exit');
  if (WIN) {
    child.stdin.on('error', () => {});
    child.stdin.write('kapat\n');
  } else child.kill();
  const timer = setTimeout(() => child.kill('SIGKILL'), 15_000);
  await exited;
  clearTimeout(timer);
}

/** makensis: MAKENSIS, PATH, Windows'ta NSIS'in varsayılan klasörleri */
function findMakensis() {
  if (process.env.MAKENSIS) return process.env.MAKENSIS;
  if (WIN) {
    for (const base of [process.env['ProgramFiles(x86)'], process.env.ProgramFiles]) {
      const exe = base && join(base, 'NSIS', 'makensis.exe');
      if (exe && existsSync(exe)) return exe;
    }
  }
  return 'makensis';
}

function makeInstaller() {
  step('Kurulum dosyası (makensis)');
  const outfile = join(OUT, `AsilPOS-Kurulum-${VERSION}.exe`);
  const makensis = findMakensis();
  // macOS ve Linux'ta makensis Türkçe harfleri ancak UTF-8 yereliyle okur ("Bad text encoding")
  const utf8 = /utf-?8/i.test(process.env.LC_ALL || process.env.LC_CTYPE || process.env.LANG || '');
  const locale = process.platform === 'win32' || utf8 ? undefined : { LC_ALL: process.platform === 'darwin' ? 'en_US.UTF-8' : 'C.UTF-8' };
  run(makensis, ['-V2', '-INPUTCHARSET', 'UTF8', `-DVERSION=${VERSION}`, `-DBUILD=${BUILD.build}`, `-DMENU_KIPLERI=${MENU_KIPLERI.join(',')}`, `-DMENU_KIP_SEVIYESI=${MENU_KIP_SEVIYESI}`, `-DPROFIL_SEVIYESI=${PROFIL_SEVIYESI}`, `-DSTAGE=${STAGE}`, `-DOUTFILE=${outfile}`, join(HERE, 'asilpos.nsi')], locale);
  const mb = (statSync(outfile).size / 1024 / 1024).toFixed(1);
  console.log(`\n✓ ${outfile}\n  ${mb} MB · SHA-256 ${sha256(outfile)}`);
}

if (!fast || !existsSync(join(ROOT, 'dist/web/index.html'))) {
  step('Arayüz derleniyor');
  run(process.execPath, [join(ROOT, 'node_modules/vite/bin/vite.js'), 'build']);
}
rmTree(STAGE);
await bundleServer();
await nativeSqlite();
await windowsNode();
windowsFiles();
if (!fast) await smokeTest();
makeInstaller();
