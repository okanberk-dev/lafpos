// Gerçek Windows'ta kurulum, otomatik güncelleme ve kasa penceresi denemesi (.github/workflows/windows.yml, yönetici
// olarak). Kafedeki kasanın yolunu baştan sona yürür:
//   A. Önceki sürüm: GitHub'daki son AsilPOS-Kurulum.exe (kafede kurulu olan; iş akışı indirir) sessiz kurulur (/S).
//   B. Kasa penceresi önceki sürümün Başlat menüsündeki "AsilPOS Kasa" kısayoluyla açılır (kısayolun yaptığı gibi).
//      Pencere yerel bir vekilden bağlanır (ci-vekil.mjs, ASILPOS_URL): vekil 27 Kasım öncesinin sunucusunu taklit eder
//      (arayüz dosyaları önbellek başlıksız, eski Last-Modified'la: Chrome sayfayı saklar) ve sayfaya, pencerenin gerçekten
//      gösterdiği derlemeyi bildiren küçük bir betik ekler.
//   C. Otomatik güncelleme: yerel kanaldan bu derleme (Node da değişir): bekçi indirir, gün kapalıyken kurar, dener, 75
//      koduyla çıkar; baslat.cmd node.yeni'yi yerine koyup bekçiyi yeniden açar (app ↔ app.eski).
//   D. İlk açılış yeni sürümle (27 Kasım şikâyeti: "güncellemeden sonra ilk açılışta eski sürüm, yenileyince düzeliyor"):
//      güncellemeden önce açılmış pencere kendiliğinden yeni sürüme geçer; pencere kapanıp (gece) yeni kısayolla açılınca
//      ilk sayfa yeni derlemedir ve sunucudan gelir (önbellekten değil). Program: kısayollar konsolsuz programa döndü,
//      eski bekçi yenisiyle değişti, ikinci tıklama ikinci pencere açmaz ve öne getirir, bekçi düzgün kapatılan pencereyi
//      açmaz, çökeni (zorla kapatılanı) yeniden açar (bakım arasında açmaz), Edge kalıcı profille açılır (InPrivate değil).
//      Kasa programının günlüğü açılışın adım sürelerini yazar; Uygulamalar kaydı güncellemeden sonra yeni sürümü gösterir.
//   E. Bozuk derleme: kurulur, açılmaz, eski sürüme dönülür. Sonra gece kapanmış pencere (sayfası eski sunucu gibi
//      saklanmış), yeni arayüz ve yeni kasa betiğiyle güncelleme: bekçi kendini yeniler, sabah ilk açılış yeni sürüm.
//      Bu derlemenin (artık daha eski) kurulum dosyası daha yeni kurulumun üzerine sessiz çalışınca kurmadan çıkar.
//   F. Kaldırma ve iki kurulumun eşitliği: kafedeki kaldırıcı (önceki sürümün Kaldir.exe'si) iz bırakmaz; bu derlemenin
//      kurulum dosyası ve siteden kurulum (AsilPOS-Kur.cmd, yerel kanaldan) aynı dosyaları, kısayolları, görevi, güvenlik
//      duvarını ve Uygulamalar kaydını yazar. Siteden kurulum çalışan kasanın üzerine de tamamlanır (kasa penceresi açık;
//      sunucu görevin dışında çalışırken de), program klasörü başka bir programda açıksa yarıda kalır ve eski sürüm
//      çalışmayı sürdürür (28 Kasım şikâyeti: "Kurulum yarıda kaldı: The process cannot access the file...").
//      Kurulumlar onarım görevini (KK1) sonda siler; yer değiştirirken elektrik kesilmiş gibi bırakılan kasada (görev
//      kapalı, app\ ve node\ .eski'de) onarım görevi eski sürümü geri koyar, görevi açar, kendini siler (F5c).
//      Başka bir kurulum sürerken (ortak kilit tutulurken) ve kasa bu sürümün bilmediği menü kipindeyken sessiz kurulum
//      dosyası kurmadan, kendi çıkış koduyla çıkar (F5d). Gün açıkken sessiz kurulum dosyası ve sessiz siteden kurulum
//      kurmadan çıkar. Kurulum dosyasının güncelleme isteği
//      (guncelleme\istek.json) bekçiye ulaşır; otomatik güncelleme kapalıyken yok sayılır.
//   G. Kasa bilgisayarı modu (kasa-bilgisayari.ps1): bütün .ps1 dosyaları Windows PowerShell 5.1'in ayrıştırıcısından
//      geçer; önceki sürümden güncelleme hiçbir Windows değerine dokunmaz (Marina: mod kapalı, bekçiler betiği çalıştırmaz);
//      -Uygula güç planını, kayıt değerlerini, duvar kâğıdını ve durum dosyalarını yazar, ikinci -Uygula saklanan önceki
//      değerleri değiştirmez, -GeriAl baştaki dökümü geri getirir. Temiz kurulum modu açar (işaret, iki bekçi uygular),
//      üstüne kurulum açmaz; Yönetim'deki "Eski hâline döndür" ve iki kaldırıcı değerleri kurulumdan önceki hâline döndürür.
//      Uyarı sesleri hoparlörde (hoparlor, 30 Kasım 2026; varsayılan kapalı, var olan adımlar açmaz): seçimin saf işlevi
//      (-SesSec) örneklerle, -Uygula / -Denetle / -GeriAl ayrı adımda (G4; runner'da ses aygıtı olmayabilir: "uygulandı" ya
//      da beklenen nedenle "uygulanamadı", derleme ya da PowerShell hatası düşürür); Yönetim'den açılınca kasa bekçisi
//      uygular, dakikada bir denetler, durumu bildirir, siteden kurulumun kaldırıcısı geri alır (F7b).
// Ekran görüntüleri dist/ci-ekran'a (iş akışı yükler). Başarısızlıkta sunucu ve bekçi günlüğünün sonu, vekilin son
// kayıtları ve süreçler yazılır.
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, extname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { extractZip, zipFiles } from './arsiv.mjs';
import { CI_DEPO_ANAHTARI, mainScript, startProxy } from './ci-vekil.mjs';
import { displayVersion, WATCHER_VERSION } from './kurulum-yenile.mjs';
import { buildInfo, ROOT } from './paket.mjs';
import { NODE_VERSION } from './surumler.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
// İş akışının adımı pwsh'ta (PowerShell 7) koşar; pwsh PSModulePath'e kendi modül klasörlerini koyar. Buradan açılan
// Windows PowerShell 5.1 (ci-windows.ps1, kurulumların kisayollar.ps1'i, siteden kurulum) önce 7'nin modüllerini bulur ve
// Get-FileHash gibi komutları yükleyemez. Kafede kısayol, görev ve kurulum dosyası 5.1'i temiz ortamla açar: denemede de
// değişken silinir, 5.1 kendi varsayılan yolunu kurar
delete process.env.PSModulePath;
const INSTALL = join(process.env.ProgramFiles || 'C:\\Program Files', 'LafPOS'); // eski-ad: kurulu kasanın klasörü
const HOME = join(process.env.ProgramData || 'C:\\ProgramData', 'LafPOS'); // eski-ad
const ENV_FILE = join(HOME, 'ayarlar.env');
const PORT = 4000;
const KANAL_PORT = 8765;
const VEKIL_PORT = 4100;
const VEKIL = `http://127.0.0.1:${VEKIL_PORT}/`;
const WEB = join(ROOT, 'dist', 'web');
const KANAL = join(WEB, 'guncelleme');
const EKRAN = join(ROOT, 'dist', 'ci-ekran');
/** Kafede kurulu olan: GitHub'daki son sürüm (iş akışı indirir) */
const ONCEKI_EXE = process.env.ASILPOS_CI_ONCEKI || join(ROOT, 'dist', 'onceki', 'AsilPOS-Kurulum.exe');
/** Bu derlemenin kurulum dosyası (npm run kurulum:windows) */
const BU_EXE = join(ROOT, 'dist', 'windows', `AsilPOS-Kurulum-${process.env.ASILPOS_SURUM}.exe`);
const BU_DERLEME = buildInfo().build;
const MENU = join(process.env.ProgramData || 'C:\\ProgramData', 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'AsilPOS');
/** Kasa programının günlüğü (kasa-yazici.ps1; oturumdaki kullanıcının, kasa profillerinin klasöründe) */
const KASA_GUNLUGU = join(process.env.LOCALAPPDATA ?? '', 'LafPOS', 'logs', 'kasa-programi.log'); // eski-ad: profil klasörü
const KASA_KISAYOLU = join(MENU, 'AsilPOS Kasa.lnk');
/** Kasa bilgisayarı modu: makine bölümünün dosyaları veri klasöründe, kullanıcı bölümününkiler oturumdaki kullanıcıda */
const MOD = join(HOME, 'bilgisayar-modu');
const MOD_DURUM = join(MOD, 'durum.json');
const MOD_ONCEKI = join(MOD, 'onceki.json');
const KULLANICI_MOD = join(process.env.LOCALAPPDATA ?? '', 'LafPOS'); // eski-ad: kasa profillerinin klasörü
const KULLANICI_DURUM = join(KULLANICI_MOD, 'bilgisayar-modu-durum.json');
const KULLANICI_ONCEKI = join(KULLANICI_MOD, 'bilgisayar-modu.json');
const DUVAR_KAGIDI = join(KULLANICI_MOD, 'asilpos-duvar-kagidi.png');
/** kasa-bilgisayari.ps1'in "AsilPOS Kasa" güç planının sabit kimliği */
const ASILPOS_PLANI = 'c0a1a5f0-a51f-40b5-9a5e-6e5241505053';

const step = (s) => console.log(`\n▸ ${s}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let vekil = null;
let ekranNo = 0;

function tail(file, n = 60) {
  try {
    return readFileSync(file, 'utf8').split(/\r?\n/).slice(-n).join('\n');
  } catch {
    return '(yok)';
  }
}

/** ci-windows.ps1'in bir işlemi (JSON) */
function ps(islem, args = [], env = {}) {
  const out = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', join(HERE, 'ci-windows.ps1'), '-Islem', islem, ...args], {
    encoding: 'utf8',
    env: { ...process.env, ...env },
    timeout: 120_000,
  });
  const line = out.trim().split(/\r?\n/).at(-1) ?? '';
  return line ? JSON.parse(line) : null;
}

function ekran(ad) {
  mkdirSync(EKRAN, { recursive: true });
  ekranNo += 1;
  try {
    const r = ps('ekran', ['-Dosya', join(EKRAN, `${String(ekranNo).padStart(2, '0')}-${ad}.png`)]);
    if (r !== true) console.log(`  (${r})`);
  } catch (e) {
    console.log(`  (ekran görüntüsü alınamadı: ${e.message})`);
  }
}

function fail(msg) {
  console.error(`\n✗ ${msg}`);
  const logs = join(HOME, 'logs');
  if (existsSync(logs)) for (const f of readdirSync(logs)) console.error(`\n--- ${f} ---\n${tail(join(logs, f))}`);
  console.error(`\n--- kasa-programi.log ---\n${tail(KASA_GUNLUGU)}`);
  console.error(`\n--- guncelleme/durum.json ---\n${tail(join(HOME, 'guncelleme', 'durum.json'), 40)}`);
  if (vekil) console.error(`\n--- vekil (son 40) ---\n${vekil.log.slice(-40).map((e) => JSON.stringify(e)).join('\n')}`);
  try {
    console.error(`\n--- süreçler ---\n${JSON.stringify(ps('surecler'), null, 2)}`);
  } catch {
    /* süreç listesi alınamadı */
  }
  ekran('hata');
  process.exit(1);
}

async function health() {
  try {
    const r = await fetch(`http://127.0.0.1:${PORT}/api/health`, { signal: AbortSignal.timeout(3000) });
    return r.ok ? await r.json() : null;
  } catch {
    return null;
  }
}

async function until(label, fn, timeoutMs, everyMs = 2000) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > deadline) fail(`${label}: ${Math.round(timeoutMs / 1000)} sn içinde olmadı`);
    await sleep(everyMs);
  }
}

const readJson = (f) => {
  try {
    return JSON.parse(readFileSync(f, 'utf8'));
  } catch {
    return null;
  }
};
const installedBuild = () => readJson(join(INSTALL, 'app', 'package.json'))?.build ?? null;
const status = () => readJson(join(HOME, 'guncelleme', 'durum.json'));
const marker = () => readJson(join(HOME, 'guncelleme', 'kurulum-yenileme.json'));
const sha = (buf) => createHash('sha256').update(buf).digest('hex');
/** Kurulu arayüzün ana betiği (hangi derleme) */
const appScript = () => mainScript(readFileSync(join(INSTALL, 'app', 'dist', 'web', 'index.html'), 'utf8'));
const taskExists = () => spawnSync('schtasks', ['/Query', '/TN', 'LafPOS Sunucu'], { stdio: 'ignore' }).status === 0;
/** Kurulum onarım görevi ve betiği (KK1; asilpos.nsi ONARIM, web-kurucu.ps1 $OnarimGorevi): kurulum sonunda kalmaz */
const ONARIM_GOREVI = 'AsilPOS Kurulum Onarimi';
const ONARIM_BETIGI = join(INSTALL, 'kurulum-onarim.ps1');
const onarimGoreviVar = () => spawnSync('schtasks', ['/Query', '/TN', ONARIM_GOREVI], { stdio: 'ignore' }).status === 0;
function onarimKalmadi(label) {
  if (onarimGoreviVar()) fail(`${label}: onarım görevi kaldı`);
  if (existsSync(ONARIM_BETIGI)) fail(`${label}: onarım betiği kaldı`);
}

/** Kurulum dosyasını sessiz çalıştırır, bitmesini bekler; sonuç çıkış kodu */
function kurKod(exe) {
  if (!existsSync(exe)) fail(`kurulum dosyası yok: ${exe}`);
  return spawnSync('powershell.exe', ['-NoProfile', '-Command', `$p = Start-Process -FilePath '${exe}' -ArgumentList '/S' -Wait -PassThru; exit $p.ExitCode`], { stdio: 'inherit' }).status;
}
/** Kurulum dosyasını sessiz kurar (bitmesini bekler) */
function kur(exe) {
  const kod = kurKod(exe);
  if (kod !== 0) fail(`${exe} ${kod} koduyla bitti`);
}
/** Kurulum dosyasının kurmadan çıkış kodları (asilpos.nsi KOD_GUN_ACIK, KOD_YENISI_KURULU, KOD_KURULUM_SURUYOR, KOD_MENU_KIPI) */
const KOD_GUN_ACIK = 3;
const KOD_YENISI_KURULU = 5;
const KOD_KURULUM_SURUYOR = 6;
const KOD_MENU_KIPI = 7;
/** Kurulumların ortak kilidi (asilpos.nsi KILIT, web-kurucu.ps1): aynı anda tek kurulum */
const KURULUM_KILIDI = 'Global\\AsilPOS-Kurulum';
/** Kurulum kilidini başka bir süreçte tutar (süren bir kurulum gibi); dönen işlev kilidi bırakır */
async function kilitTut() {
  const kilitSureci = spawn(
    'powershell.exe',
    [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      `$m = New-Object System.Threading.Mutex($false, '${KURULUM_KILIDI}'); try { $bende = $m.WaitOne(30000) } catch [System.Threading.AbandonedMutexException] { $bende = $true }; if (-not $bende) { exit 3 }; [Console]::Out.WriteLine('kilit-tutuluyor'); [Console]::Out.Flush(); Start-Sleep -Seconds 900`,
    ],
    { stdio: ['ignore', 'pipe', 'inherit'] },
  );
  let kilitCikti = '';
  kilitSureci.stdout.on('data', (d) => (kilitCikti += d));
  await until('kurulum kilidi tutulamadı', () => (kilitCikti.includes('kilit-tutuluyor') ? true : kilitSureci.exitCode != null ? fail(`kilidi tutan süreç ${kilitSureci.exitCode} koduyla bitti`) : null), 90_000, 500);
  return async () => {
    kilitSureci.kill();
    await until('kilidi tutan süreç kapanmadı', () => (kilitSureci.exitCode != null || kilitSureci.signalCode != null ? true : null), 30_000, 500);
  };
}

/** Kasanın dili (server/lib/surum.ts writeProfilSeviyesi): bekçi, kısayollar ve iki kurulum buradan okur */
const PROFIL = join(HOME, 'guncelleme', 'profil.json');
const DIL_DOSYASI = join(INSTALL, 'app', 'dil.txt');
const PROFIL_EN = `${JSON.stringify({ seviye: 1, dil: 'en', at: '2026-12-26T08:00:00.000Z' })}\n`;
const profilYaz = (icerik) => {
  if (icerik == null) return rmSync(PROFIL, { force: true });
  mkdirSync(dirname(PROFIL), { recursive: true });
  writeFileSync(PROFIL, icerik);
};

/**
 * Bir programı penceresiyle (sessiz değil) açar, penceresindeki yazıları okur, pencereyi kapatır ve bitmesini bekler:
 * `{ metin, kod }`. Yazılar `beklenen`i taşıyana dek en çok 60 sn
 */
async function pencereOku(label, exe, args, beklenen) {
  const child = spawn(exe, args, { stdio: 'ignore', windowsVerbatimArguments: true });
  let bitti = false;
  child.on('exit', () => (bitti = true));
  child.on('error', (e) => fail(`${label}: ${exe} açılamadı (${e.message})`));
  let metin = '';
  await until(
    `${label}: pencerede ${beklenen} yok`,
    () => {
      if (bitti) fail(`${label}: pencere göstermeden ${child.exitCode} koduyla bitti (son okunan: ${metin})`);
      metin = (ps('pencere', ['-Surec', String(child.pid)]) ?? []).join(' | ');
      return beklenen.test(metin) ? true : null;
    },
    60_000,
    500,
  );
  for (let i = 0; i < 20 && !bitti; i++) {
    ps('pencere', ['-Surec', String(child.pid), '-Duzgun']);
    await sleep(500);
  }
  if (!bitti) {
    child.kill();
    fail(`${label}: pencere kapanmadı (${metin})`);
  }
  return { metin, kod: child.exitCode };
}

/** Bir PowerShell ya da cmd betiğini çalıştırıp çıktısını okur: `{ cikti, kod }` (ekrana da basar) */
function ciktiOku(komut, args, env = {}) {
  return new Promise((done) => {
    const child = spawn(komut, args, { stdio: ['ignore', 'pipe', 'inherit'], env: { ...process.env, ...env } });
    const parca = [];
    child.stdout.on('data', (d) => parca.push(d));
    const timer = setTimeout(() => child.kill(), 20 * 60_000);
    let bitti = false;
    const bitir = (kod) => {
      if (bitti) return;
      bitti = true;
      clearTimeout(timer);
      const cikti = Buffer.concat(parca).toString('utf8');
      console.log(cikti.trim().replace(/^/gm, '    '));
      done({ cikti, kod });
    };
    child.on('error', (e) => done({ cikti: e.message, kod: null }));
    child.on('close', bitir);
    // Açtığı bir süreç çıktıyı tutarsa 'close' gelmez: çıkıştan sonra kısa bir süre beklenir
    child.on('exit', (kod) => setTimeout(() => bitir(kod), 3000));
  });
}

/** Menüdeki adlar (kaldırma kısayolu dışında), sıralı */
const menuAdlari = () => readdirSync(MENU).filter((f) => !f.includes('kaldır')).sort();
const MENU_EN = ['AsilPOS (in browser).url', 'AsilPOS Kasa.lnk', 'AsilPOS settings.lnk', 'Restart server.lnk', 'Server log.lnk', 'Setup notes.lnk', 'Till preparation.lnk'];
const MENU_TR = ['AsilPOS (tarayıcıda).url', 'AsilPOS Kasa.lnk', 'AsilPOS ayarları.lnk', 'Kasa hazırlığı.lnk', 'Kurulum notları.lnk', 'Sunucu günlüğü.lnk', 'Sunucuyu yeniden başlat.lnk'].sort();
const menuDilinde = (ingilizce) => JSON.stringify(menuAdlari()) === JSON.stringify(ingilizce ? MENU_EN : MENU_TR);
/** Çalışan kasada profil kaydı değişince bekçi yeniden başlamadan dili alır: dil.txt, kısayolların adları */
async function dilDegisti(label, icerik, ingilizce) {
  const once = marker()?.at;
  const surecler = () => JSON.stringify(ps('sunucu', ['-Klasor', INSTALL]).map((p) => p.pid).sort());
  const acilis = surecler();
  profilYaz(icerik);
  await until(
    `${label}: bekçi dili almadı`,
    () => (existsSync(DIL_DOSYASI) === ingilizce && marker()?.at !== once && marker()?.ok === true && menuDilinde(ingilizce) ? true : null),
    90_000,
  );
  checkLinks(ps('kisayollar'), label);
  if ((await health())?.build !== BU_DERLEME || surecler() !== acilis) fail(`${label}: sunucu yeniden başladı ya da açık değil`);
  console.log(`  ${label}: ${menuAdlari().join(', ')}`);
}

/** Menünün kaynağı (server/lib/surum.ts writeMenuKipi): kurulum dosyası kasanın kipini buradan okur */
const MENU_KIPI = join(HOME, 'guncelleme', 'menu-kipi.json');
/** Kurulumun güncelleme isteği (asilpos.nsi, bekci.mjs takeRequest) */
const ISTEK = join(HOME, 'guncelleme', 'istek.json');
const sunucuGunlugu = () => tail(join(HOME, 'logs', 'sunucu.log'), 2000);

/** Kurulu Kaldir.exe'yi sessiz ve yerinde çalıştırır (_?=: kopyalayıp arkada sürmesin, bitmesi beklensin) */
function kaldir() {
  const exe = join(INSTALL, 'Kaldir.exe');
  if (!existsSync(exe)) fail(`Kaldir.exe yok (${readdirSync(INSTALL).join(', ')})`);
  const r = spawnSync('powershell.exe', ['-NoProfile', '-Command', `$p = Start-Process -FilePath '${exe}' -ArgumentList '/S','_?=${INSTALL}' -Wait -PassThru; exit $p.ExitCode`], { stdio: 'inherit' });
  if (r.status !== 0) fail(`Kaldir.exe ${r.status} koduyla bitti`);
}

function setEnv(drop, add = []) {
  const lines = existsSync(ENV_FILE) ? readFileSync(ENV_FILE, 'utf8').split(/\r?\n/) : [];
  const kept = lines.filter((l) => !drop.some((k) => l.startsWith(`${k}=`)));
  writeFileSync(ENV_FILE, `${[...kept, ...add].join('\r\n').replace(/(\r\n)+$/, '')}\r\n`);
}

async function login() {
  const r = await fetch(`http://127.0.0.1:${PORT}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ pin: '1897' }) });
  if (!r.ok) fail(`patron girişi olmadı (${r.status})`);
  return (await r.json()).token;
}

/**
 * Kasa penceresinin bakım arası (Yönetim › Ağ › Bu bilgisayar › 15 dakika bakım arası). Güncellemeden hemen sonra sunucu
 * bir kez daha yeniden başlar (yeni sürümün deneme açılışı sağlık denetimine yanıt verir, sonra bekçi 75 koduyla yeni
 * sürümle açılır): bağlantı o arada koparsa (ECONNRESET; 27 Kasım koşusu) birkaç saniye sonra yeniden denenir
 */
async function bakim(on) {
  for (let deneme = 1; ; deneme++) {
    try {
      const r = await fetch(`http://127.0.0.1:${PORT}/api/admin/kasa-bakim`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${await login()}` },
        body: JSON.stringify({ on }),
      });
      if (!r.ok) fail(`bakım arası ${on ? 'açılamadı' : 'bitirilemedi'} (${r.status} ${await r.text()})`);
      return;
    } catch (e) {
      if (deneme >= 30) fail(`bakım arası ${on ? 'açılamadı' : 'bitirilemedi'}: sunucuya ulaşılamadı (${e.cause?.code ?? e.message})`);
      await sleep(2000);
    }
  }
}

/** Kasa kısayolunu (Başlat menüsü) kısayolun yaptığı gibi çalıştırır; pencere vekilden bağlanır */
function kasaAc(env = {}) {
  if (!existsSync(KASA_KISAYOLU)) fail(`kasa kısayolu yok: ${KASA_KISAYOLU}`);
  const r = ps('ac', ['-Kisayol', KASA_KISAYOLU], { ASILPOS_URL: VEKIL, ...env });
  console.log(`  kısayol: ${r.hedef} ${r.arguman}`);
  return r;
}

/** Kasa penceresinin ana tarayıcı süreçleri (profil: chrome ya da edge) */
const kasaSurecleri = (profil = 'chrome') => (ps('surecler').tarayici ?? []).filter((p) => new RegExp(`\\\\LafPOS\\\\${profil}(?![\\w-])`).test(p.komut)); // eski-ad: profil klasörü
const bekciler = () => ps('surecler').bekci ?? [];
/** Vekilin kasa sayfası bildirimleri (müşteri ekranı hariç) */
const sayfalar = (since) => vekil.log.filter((e) => e.tur === 'sayfa' && e.t >= since && !String(e.yol).startsWith('/musteri-ekrani'));
const waitSayfa = (since, pred, label, ms) => until(label, () => sayfalar(since).find(pred) ?? null, ms, 1000);
/**
 * Bekçi bu kasa penceresini gördü (günlükte "izleniyor"; en çok 15 sn'de bir bakar). Görmediği pencere kapanınca bekçi
 * karar vermez: kapatma denemeleri bunu bekler. Dönen: pencerenin süreci
 */
async function bekciGordu(label) {
  const k = await until(`${label}: kasa penceresinin süreci yok`, () => (kasaSurecleri().length === 1 ? kasaSurecleri() : null), 30_000);
  await until(`${label}: bekçi kasa penceresini görmedi`, () => kasaGunlugu().includes(`kasa penceresi izleniyor: surec ${k[0].pid} `), 40_000, 1000);
  return k;
}

/** Kasa programının günlüğü (yoksa boş) */
const kasaGunlugu = () => {
  try {
    return readFileSync(KASA_GUNLUGU, 'utf8');
  } catch {
    return '';
  }
};
/**
 * Kasa profilinin Default\Preferences'ındaki profile.exit_type: tarayıcı açılışta "Crashed" yazar (birkaç saniye içinde
 * diske), düzgün kapanınca "Normal"; bir çökmeden sonra geri yükleme sorusu kapalıyken "Crashed" kalır. Bekçinin çökme
 * ayrımının ön koşulu; belirleyici işaret sürecin çıkış kodu (kasa-yazici.ps1 Get-KasaKapanis)
 */
function exitType(profil = 'chrome') {
  try {
    const m = [...readFileSync(join(process.env.LOCALAPPDATA ?? '', 'LafPOS', profil, 'Default', 'Preferences'), 'utf8').matchAll(/"exit_type"\s*:\s*"(\w+)"/g)]; // eski-ad: profil klasörü
    return m.length === 1 ? m[0][1] : null;
  } catch {
    return null;
  }
}

/** Kasa profilinin yerel deposunun dosyaları (Chromium: Default\Local Storage\leveldb) ve sayfanın anahtarı diskte mi */
function depoDiski(profil) {
  const dir = join(process.env.LOCALAPPDATA ?? '', 'LafPOS', profil, 'Default', 'Local Storage', 'leveldb'); // eski-ad: profil klasörü
  let adlar = [];
  try {
    adlar = readdirSync(dir);
  } catch {
    return { dir, dosyalar: [], anahtar: false };
  }
  const dosyalar = adlar.map((ad) => {
    try {
      // Tarayıcı açıkken de okunur (LevelDB paylaşımlı yazar); kilitli dosya (LOCK) atlanır
      const b = readFileSync(join(dir, ad));
      return { ad, boyut: b.length, anahtar: b.includes(CI_DEPO_ANAHTARI) };
    } catch {
      return { ad, boyut: null, anahtar: false };
    }
  });
  return { dir, dosyalar, anahtar: dosyalar.some((d) => d.anahtar) };
}

/** Edge ve Chrome politikaları (kayıt defteri): InPrivate'ı zorlayan ya da çıkışta veriyi silen bir ayar var mı */
function politikalar() {
  try {
    return JSON.stringify(ps('politika'));
  } catch (e) {
    return `(okunamadı: ${e.message})`;
  }
}

/** dist/web'i (güncelleme kanalı dahil) yalnız bu bilgisayara sunar */
function serveWeb() {
  const types = { '.json': 'application/json', '.zip': 'application/zip', '.cmd': 'application/octet-stream' };
  const server = createServer((req, res) => {
    const path = join(WEB, decodeURIComponent(new URL(req.url, 'http://x').pathname));
    if (relative(WEB, path).startsWith('..') || !existsSync(path) || statSync(path).isDirectory()) return res.writeHead(404).end();
    res.writeHead(200, { 'content-type': types[extname(path)] ?? 'application/octet-stream' }).end(readFileSync(path));
  });
  return new Promise((ok) => server.listen(KANAL_PORT, '127.0.0.1', () => ok(server)));
}

/** Kanal derlemesi (kanal.mjs). `isaret`: ana betiği derlemeye göre değiştirir (main.tsx VITE_ASILPOS_CI_DERLEME) */
function kanal(build, isaret) {
  const env = { ...process.env, ASILPOS_BUILD: String(build) };
  if (isaret) env.VITE_ASILPOS_CI_DERLEME = String(isaret);
  else delete env.VITE_ASILPOS_CI_DERLEME;
  execFileSync(process.execPath, [join(HERE, 'kanal.mjs')], { cwd: ROOT, stdio: 'inherit', env });
}

/** Node'un başka bir 24.x sürümü (Windows x64 zip'i olan): node.yeni değişimi denensin */
async function otherNode() {
  const index = await (await fetch('https://nodejs.org/dist/index.json')).json();
  const major = NODE_VERSION.split('.')[0];
  const v = index.map((r) => r.version.slice(1)).find((x) => x.startsWith(`${major}.`) && x !== NODE_VERSION && index.find((r) => r.version === `v${x}`).files.includes('win-x64-zip'));
  if (!v) fail(`Node ${major}.x'in başka bir sürümü bulunamadı`);
  const sums = await (await fetch(`https://nodejs.org/dist/v${v}/SHASUMS256.txt`)).text();
  const line = sums.split('\n').find((l) => l.endsWith(`node-v${v}-win-x64.zip`));
  return { version: v, sha256: line.split(/\s+/)[0] };
}

/** Bir kanal derlemesinden yeni numarayla değiştirilmiş derleme yayımlar (`mutate(ad, veri)` dosyayı değiştirir) */
function republish(m, build, mutate) {
  const dir = mkdtempSync(join(tmpdir(), 'asilpos-yeniden-'));
  extractZip(readFileSync(join(KANAL, m.app.file)), dir);
  const files = [];
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      else files.push(relative(dir, p).split('\\').join('/'));
    }
  };
  walk(dir);
  const entries = files.map((name) => {
    let data = readFileSync(join(dir, name));
    if (name === 'package.json') data = Buffer.from(JSON.stringify({ ...JSON.parse(data.toString('utf8')), build }, null, 2));
    return { name, data: mutate(name, data) };
  });
  rmSync(dir, { recursive: true, force: true });
  const zip = zipFiles(entries);
  const file = `lafpos-app-${build}.zip`; // eski-ad: güncelleyicinin beklediği ad (shared/eski-adlar.ts UYGULAMA_ZIP_ONEKI)
  writeFileSync(join(KANAL, file), zip);
  writeFileSync(join(KANAL, 'surum.json'), JSON.stringify({ ...m, build, date: new Date(build * 1000).toISOString(), app: { file, sha256: sha(zip), size: zip.length } }, null, 2));
}

/** Kurulu kasanın kısayolları, kaydı, görevi, güvenlik duvarı ve dosyaları (iki kurulumun karşılaştırması) */
function snapshot() {
  return { kisayollar: ps('kisayollar'), kayit: ps('kayit'), gorev: ps('gorev'), duvar: ps('duvar'), agac: ps('agac', ['-Klasor', INSTALL]) };
}

/** Kurulu derlemenin kısayol listesi (iki kurulum ve güncelleme bunu yazar) */
const expectedLinks = () =>
  JSON.parse(execFileSync(join(INSTALL, 'node', 'node.exe'), [join(INSTALL, 'app', 'kurulum-yenile.mjs'), 'kisayollar', '--gruplar', 'masaustu,baslangic', '--yalniz-liste'], { encoding: 'utf8' }));

const low = (s) => String(s ?? '').toLowerCase();
/** Kısayollar listeyle aynı mı (hedef, argüman, simge, pencere, çalışma klasörü; .url'de adres) */
function checkLinks(links, label) {
  const want = expectedLinks();
  const key = (k) => low(`${k.klasor}\\${k.ad ?? k.goreli}`);
  const have = new Map(links.map((k) => [low(`${k.klasor}\\${k.goreli}`), k]));
  for (const w of want) {
    const h = have.get(key(w));
    if (!h) fail(`${label}: kısayol yok: ${w.klasor}\\${w.ad} (olanlar: ${links.map((k) => `${k.klasor}\\${k.goreli}`).join(', ')})`);
    if (w.url) {
      if (h.url !== w.url) fail(`${label}: ${w.ad} adresi ${h.url}`);
      continue;
    }
    for (const [a, b] of [
      ['hedef', 'hedef'],
      ['arguman', 'arguman'],
      ['ikon', 'ikon'],
      ['calismaKlasoru', 'calismaKlasoru'],
    ]) {
      if (low(h[a]) !== low(w[b])) fail(`${label}: ${w.ad} ${a} "${h[a]}", beklenen "${w[b]}"`);
    }
    if (h.pencere !== w.pencere) fail(`${label}: ${w.ad} pencere ${h.pencere}, beklenen ${w.pencere}`);
  }
  return want.length;
}

/** Kurulum dosyasıyla ve siteden kurulumla kurulan program aynı mı (yalnız kaldırıcı ve sürüm satırı farklı) */
function compareInstalls(a, b) {
  const KALDIR = "asilpos\\asilpos'u kaldır.lnk";
  const links = (s) => new Map(s.kisayollar.map((k) => [low(`${k.klasor}\\${k.goreli}`), k]));
  const la = links(a);
  const lb = links(b);
  const names = (m) => [...m.keys()].sort().join(' | ');
  if (names(la) !== names(lb)) fail(`kısayolların adları farklı:\n  exe: ${names(la)}\n  web: ${names(lb)}`);
  for (const [k, x] of la) {
    if (k.endsWith(KALDIR)) continue;
    const y = lb.get(k);
    for (const f of ['hedef', 'arguman', 'ikon', 'calismaKlasoru', 'pencere', 'url']) if (low(x[f]) !== low(y[f])) fail(`kısayol ${k} ${f}: exe "${x[f]}", web "${y[f]}"`);
  }
  for (const f of ['DisplayName', 'Publisher', 'DisplayIcon', 'InstallLocation', 'NoModify', 'NoRepair']) if (low(a.kayit?.[f]) !== low(b.kayit?.[f])) fail(`Uygulamalar kaydı ${f}: exe "${a.kayit?.[f]}", web "${b.kayit?.[f]}"`);
  // Görev okunamadıysa karşılaştırma boş geçmez
  if (!a.gorev || !b.gorev) fail(`görev okunamadı: exe ${a.gorev ? 'var' : 'yok'}, web ${b.gorev ? 'var' : 'yok'}`);
  if (low(a.gorev) !== low(b.gorev)) fail(`görev farklı:\n--- exe ---\n${a.gorev}\n--- web ---\n${b.gorev}`);
  const rules = (t) => low(t).split('\n').map((l) => l.trim()).filter(Boolean).sort().join('\n');
  if (rules(a.duvar) !== rules(b.duvar)) fail(`güvenlik duvarı farklı:\n--- exe ---\n${a.duvar}\n--- web ---\n${b.duvar}`);
  const kok = (s, drop) => s.agac.kok.filter((f) => f.ad !== drop);
  const ka = kok(a, 'Kaldir.exe');
  const kb = kok(b, 'LafPOS-Kaldir.ps1'); // eski-ad: siteden kurulumun kaldırıcısı
  if (JSON.stringify(ka) !== JSON.stringify(kb)) fail(`kök dosyalar farklı:\n  exe: ${JSON.stringify(ka)}\n  web: ${JSON.stringify(kb)}`);
  if (JSON.stringify(a.agac.klasorler) !== JSON.stringify(b.agac.klasorler)) fail(`klasörler farklı: exe ${a.agac.klasorler}, web ${b.agac.klasorler}`);
  // Arayüz dosyalarının adındaki içerik özeti iki derlemede ayrı çıkabilir: yalnız yollar
  const norm = (l) => l.map((p) => p.replace(/-[A-Za-z0-9_-]{8}\.(js|css)$/, '.$1')).join('\n');
  if (norm(a.agac.dosyalar) !== norm(b.agac.dosyalar)) {
    const sa = new Set(a.agac.dosyalar);
    const sb = new Set(b.agac.dosyalar);
    fail(`app\\ ve node\\ farklı: yalnız exe ${a.agac.dosyalar.filter((x) => !sb.has(x)).slice(0, 20)}; yalnız web ${b.agac.dosyalar.filter((x) => !sa.has(x)).slice(0, 20)}`);
  }
}

/** Kaldırmadan sonra iz yok: görev, güvenlik duvarı, kısayollar; veri klasörü yerinde; kurulum klasöründe yalnız Kaldir.exe */
function checkUninstalled(label) {
  if (taskExists()) fail(`${label}: görev kaldı`);
  if (/LafPOS Sunucu/i.test(ps('duvar') ?? '') && !/No rules match|kural yok|eşleşen kural/i.test(ps('duvar'))) fail(`${label}: güvenlik duvarı kuralı kaldı`);
  const links = ps('kisayollar') ?? [];
  if (links.length) fail(`${label}: kısayollar kaldı: ${links.map((k) => k.yol).join(', ')}`);
  if (!existsSync(join(HOME, 'lafpos.db'))) fail(`${label}: veritabanı silindi`); // eski-ad: veritabanının adı
  const left = existsSync(INSTALL) ? readdirSync(INSTALL).filter((f) => f !== 'Kaldir.exe') : [];
  if (left.length) fail(`${label}: kurulum klasöründe kalanlar: ${left.join(', ')}`);
  if (ps('kayit')) fail(`${label}: Uygulamalar kaydı kaldı`);
  rmSync(INSTALL, { recursive: true, force: true });
}

/** Kurulum klasöründeki Node'dan çalışan süreçler (bekçi, sunucu) */
const sunucuSurecleri = () => ps('sunucu', ['-Klasor', INSTALL]) ?? [];
const guncellemeYedekleri = () => (existsSync(join(HOME, 'backups')) ? readdirSync(join(HOME, 'backups')) : []).filter((f) => f.startsWith('lafpos-guncelleme-') && f.endsWith('.db')).length; // eski-ad: yedeğin adı
/** Görev açık ve çalışıyor (Görev Zamanlayıcı'nın durumu 4) olana dek, en çok 60 sn */
async function gorevCalisiyor(label) {
  let g = null;
  for (const bitis = Date.now() + 60_000; Date.now() < bitis; await sleep(2000)) {
    g = ps('gorev-durum');
    if (g?.acik === true && g.durum === 4) return g;
  }
  fail(`${label}: görev açık ve çalışır değil (${JSON.stringify(g)})`);
}

/**
 * Kurulum kurmadan çıktı: kurulu derleme, sunucunun süreçleri ve derlemesi, eski app\ klasöründeki işaret aynı; yan
 * klasör, yeni veritabanı kopyası yok; görev açık ve çalışıyor
 */
async function kurmadi(label, once) {
  if (installedBuild() !== once.build) fail(`${label}: kurulu derleme değişti (${once.build} → ${installedBuild()})`);
  if (!existsSync(once.isaret)) fail(`${label}: app\\ değişti (eski klasördeki işaret yok)`);
  if (existsSync(join(INSTALL, 'kurulum.gecici'))) fail(`${label}: kurulum.gecici kaldı`);
  if (guncellemeYedekleri() !== once.yedek) fail(`${label}: veritabanının kopyası alındı (sunucu durdurulmuş)`);
  // Sağlık tek okumayla değil kısa bir süre içinde beklenir: CI makinesinde yeni başlamış sunucu bir an yanıt vermeyebilir
  // (12 Aralık, F5d'nin üçüncü denemesinde bir kez "sağlık null"). Sunucunun durup yeniden açılması yine yakalanır:
  // süreçler aşağıda karşılaştırılır. Bekleme gerektiyse günlüğe yazılır, iz kalır
  let h = await health();
  if (h?.build !== once.build) {
    const ilk = h;
    const t0 = Date.now();
    h = await until(`${label}: sağlık ${JSON.stringify(ilk)}, beklenen derleme ${once.build}`, async () => {
      const x = await health();
      return x?.build === once.build ? x : null;
    }, 30_000, 1000);
    console.log(`  (${label}: sağlık ilk okumada ${JSON.stringify(ilk)}; ${Math.round((Date.now() - t0) / 1000)} sn sonra yanıt verdi)`);
  }
  const simdi = sunucuSurecleri().map((p) => p.pid).sort((a, b) => a - b);
  if (JSON.stringify(simdi) !== JSON.stringify(once.pids)) fail(`${label}: sunucu yeniden başladı (süreçler ${once.pids} → ${simdi})`);
  await gorevCalisiyor(label);
}
/** Kurmadan çıkış denemesinden önce: app\'e işaret konur, derleme, süreçler ve kopyalar saklanır */
function kurulumOncesi(ad) {
  const isaret = join(INSTALL, 'app', 'ci-kurulmadi.txt');
  writeFileSync(isaret, ad);
  return { isaret, build: installedBuild(), pids: sunucuSurecleri().map((p) => p.pid).sort((a, b) => a - b), yedek: guncellemeYedekleri() };
}

/** Yönetim ucu patron girişiyle; güncelleme ya da kurulum sırasında kopan bağlantı yeniden denenir */
async function yonetim(method, path, body) {
  for (let deneme = 1; ; deneme++) {
    try {
      const r = await fetch(`http://127.0.0.1:${PORT}/api${path}`, {
        method,
        headers: { 'content-type': 'application/json', authorization: `Bearer ${await login()}` },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      if (!r.ok) fail(`${method} ${path}: ${r.status} ${await r.text()}`);
      return await r.json();
    } catch (e) {
      if (deneme >= 30) fail(`${method} ${path}: sunucuya ulaşılamadı (${e.cause?.code ?? e.message})`);
      await sleep(2000);
    }
  }
}

/** Kurulu kasa-bilgisayari.ps1'i bu oturumun kullanıcısı (yönetici) olarak çalıştırır: iki bölüm birden (kaldırıcılar gibi) */
function modBetigi(args) {
  const betik = join(INSTALL, 'app', 'kasa-bilgisayari.ps1');
  if (!existsSync(betik)) fail(`kasa bilgisayarı betiği yok: ${betik}`);
  const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', betik, ...args], { encoding: 'utf8', timeout: 300_000 });
  const out = `${r.stdout ?? ''}${r.stderr ?? ''}`.trim();
  if (out) console.log(out.split(/\r?\n/).map((l) => `  ${l}`).join('\n'));
  if (r.status !== 0) fail(`kasa-bilgisayari.ps1 ${args.join(' ')} ${r.status} koduyla bitti`);
  return out;
}

/** İki döküm (kasa bilgisayarı modunun dokunduğu her değer; ci-windows.ps1 bilgisayar-dokum) aynı olmalı */
function dokumAyni(a, b, label) {
  const fark = [];
  if (a.aktifPlan !== b.aktifPlan) fark.push(`etkin güç planı ${a.aktifPlan} → ${b.aktifPlan}`);
  if (JSON.stringify(a.planlar) !== JSON.stringify(b.planlar)) fark.push(`güç planları ${a.planlar} → ${b.planlar}`);
  for (const k of new Set([...Object.keys(a.kayit ?? {}), ...Object.keys(b.kayit ?? {})])) if (a.kayit?.[k] !== b.kayit?.[k]) fark.push(`${k}: ${a.kayit?.[k]} → ${b.kayit?.[k]}`);
  if (JSON.stringify(a.ag) !== JSON.stringify(b.ag)) fark.push(`ağ kartları ${JSON.stringify(a.ag)} → ${JSON.stringify(b.ag)}`);
  if (fark.length) fail(`${label}: Windows değerleri baştakiyle aynı değil:\n  ${fark.join('\n  ')}`);
}

/** PNG'nin eni ve boyu (IHDR); PNG değilse null */
function pngBoyu(f) {
  const b = readFileSync(f);
  if (b.length < 24 || b.toString('latin1', 1, 4) !== 'PNG') return null;
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
}

/** Sunucu günlüğünün tamamı (dönen dosyalar dahil) ve yeni kurulum işaretinin alındığı satırlar (açtı ya da yok saydı) */
const tumSunucuGunlugu = () =>
  ['sunucu.log.3', 'sunucu.log.2', 'sunucu.log.1', 'sunucu.log']
    .map((f) => {
      try {
        return readFileSync(join(HOME, 'logs', f), 'utf8');
      } catch {
        return '';
      }
    })
    .join('\n');
const isaretSatirlari = () => tumSunucuGunlugu().split(/\r?\n/).filter((l) => l.includes('[kasa bilgisayarı] yeni kurulum')).length;
/** Bölümün durum dosyası verilen isteğin uygulamasını (ya da geri almasını) söylüyor mu */
const bolumBitti = (f, islem, istek, oge) => {
  const d = readJson(f);
  return d?.islem === islem && (istek == null || String(d.istek) === String(istek)) && (!oge || d.ogeler?.[oge]?.durum === (islem === 'uygula' ? 'uygulandi' : 'kapali')) ? d : null;
};

// ─── 0. Ortam ────────────────────────────────────────────────────────────────

step('Ortam');
const ortam = ps('on');
const masaustu = ortam.oturum > 0;
console.log(`  oturum ${ortam.oturum} (${masaustu ? 'masaüstü var: pencere ve öne getirme denenir' : 'etkileşimsiz: öne getirme atlanır'}), bu derleme ${BU_DERLEME}`);
if (!existsSync(ONCEKI_EXE)) fail(`önceki sürümün kurulum dosyası yok: ${ONCEKI_EXE} (iş akışı GitHub'daki son sürümü indirir)`);

step('0b. Windows PowerShell 5.1 ayrıştırıcısı: depodaki ve kurulum paketindeki bütün .ps1 dosyaları hatasız');
for (const kok of [join(ROOT, 'scripts', 'kasa', 'windows'), join(ROOT, 'dist', 'windows', 'stage')]) {
  const r = ps('ayristir', ['-Klasor', kok]);
  if (!r?.dosyalar?.length) fail(`${kok}: .ps1 bulunamadı`);
  if (!String(r.surum).startsWith('5.1')) fail(`ayrıştırıcı Windows PowerShell 5.1 değil: ${r.surum}`);
  const bozuk = r.dosyalar.filter((f) => f.hata?.length);
  if (bozuk.length) fail(`PowerShell 5.1 ayrıştıramadı: ${JSON.stringify(bozuk, null, 2)}`);
  console.log(`  ${relative(ROOT, kok)}: ${r.dosyalar.length} dosya (${r.dosyalar.map((f) => f.dosya).join(', ')})`);
}
if (!ps('ayristir', ['-Klasor', join(ROOT, 'dist', 'windows', 'stage')]).dosyalar.some((f) => f.dosya.endsWith('kasa-bilgisayari.ps1'))) fail('kasa-bilgisayari.ps1 kurulum paketinde yok');
// Kasa bilgisayarı modunun dokunduğu değerlerin baştaki hâli: güncelleme bunlara dokunmamalı (D7), geri alma buna dönmeli
const dokum0 = ps('bilgisayar-dokum');
console.log(`  baştaki güç planı ${dokum0.aktifPlan}; ${Object.keys(dokum0.kayit).length} kayıt değeri, ${Object.keys(dokum0.ag).length} ağ kartı`);

// ─── A. Önceki sürüm ────────────────────────────────────────────────────────

step('A. Önceki sürüm (kafede kurulu olan): sessiz kurulum');
// Güncelleme kanalı baştan yerel kanal (C'de açılır, o zamana dek yanıt yok): kurulum dosyası sunucuyu açmadan önce
// güncelleme isteği yazar (asilpos.nsi; 28 Kasım 2026'dan sonraki sürümler), bekçi kanala hemen sorar. Sitenin kanalında
// daha yeni bir derleme varsa (main'de koşu) deneme o sürüme geçerdi. Ayar dosyası kurulumun örneğiyle başlar (kurulum
// yalnız dosya yoksa örneği koyar)
mkdirSync(HOME, { recursive: true });
// Kafedeki kasa (Marina) kasa bilgisayarı modundan önce kurulmuştu: program klasörü vardı, kurulum "ilk kurulum" işaretini
// bırakmadı, mod kapalı. GitHub'daki son sürüm 28 Kasım 2026'dan (#202) beri modu bilir; boş bilgisayara kurulunca ilk
// kurulum sayıp modu açar (asilpos.nsi `$ILK`: program klasörü yoksa) ve D7 kafedeki yolu denemez olur. Klasör önceden
// açılır: önceki sürüm kafedeki gibi var olan klasöre kurulur (klasördeki app ve node'a bakan adımlar boş klasörü atlar)
mkdirSync(INSTALL, { recursive: true });
const ornek = join(ROOT, 'dist', 'windows', 'stage', 'kok', 'ayarlar.env.ornek');
writeFileSync(ENV_FILE, `${existsSync(ornek) ? readFileSync(ornek, 'utf8').replace(/(\r?\n)+$/, '') : ''}\r\nASILPOS_GUNCELLEME_KANAL=http://127.0.0.1:${KANAL_PORT}/guncelleme/surum.json\r\n`);
kur(ONCEKI_EXE);
for (const f of [join(INSTALL, 'node', 'node.exe'), join(INSTALL, 'app', 'bekci.mjs'), join(INSTALL, 'baslat.cmd'), ENV_FILE]) if (!existsSync(f)) fail(`kurulumda yok: ${f}`);
if (!taskExists()) fail('görev yok');
if (!/LafPOS Sunucu/i.test(ps('duvar') ?? '')) fail('güvenlik duvarı kuralı yok');
const bOnceki = installedBuild();
const h0 = await until('sunucu açılmadı', health, 180_000);
if (h0.build !== bOnceki) fail(`sağlık denetimi derlemeyi ${h0.build} dedi, beklenen ${bOnceki}`);
const sOnceki = appScript();
console.log(`  derleme ${bOnceki}, arayüz ${sOnceki}`);

// ─── B. Kasa penceresi (önceki sürüm) ───────────────────────────────────────

vekil = await startProxy({ port: VEKIL_PORT, upstreamPort: PORT });
step('B. Önceki sürümün kasa kısayolu pencereyi açar (sunucu 27 Kasım öncesi gibi önbellek başlıksız)');
const tB = Date.now();
kasaAc();
const sayfaB = await waitSayfa(tB, (s) => s.script === sOnceki, 'kasa penceresi önceki sürümle açılmadı', 180_000);
console.log(`  pencere: ${sayfaB.script} · ${sayfaB.baslik} · ${sayfaB.ekran}`);
if (!vekil.log.some((e) => e.tur === 'istek' && e.t >= tB && e.dest === 'document' && e.cc === null)) fail('vekil eski sunucu başlıklarını vermedi');
const kasaB = kasaSurecleri();
if (kasaB.length !== 1 || !kasaB[0].komut.includes('--kiosk')) fail(`kasa penceresi beklenmedik: ${JSON.stringify(kasaB)}`);
ekran('onceki-surum-kasa');

// ─── C. Otomatik güncelleme ─────────────────────────────────────────────────

const b1 = Math.max(BU_DERLEME, bOnceki + 100);
step(`C. Otomatik güncelleme: yerel kanal, derleme ${b1} (bu derlemenin kodu), Node da değişir`);
kanal(b1, b1);
const node = await otherNode();
const m1 = JSON.parse(readFileSync(join(KANAL, 'surum.json'), 'utf8'));
const m1n = { ...m1, node: { ...m1.node, version: node.version, sha256: node.sha256 } };
writeFileSync(join(KANAL, 'surum.json'), JSON.stringify(m1n, null, 2));
console.log(`  Node ${NODE_VERSION} → ${node.version}`);
const kanalSunucusu = await serveWeb();
mkdirSync(HOME, { recursive: true });
appendFileSync(ENV_FILE, `\r\nASILPOS_GUNCELLEME_KANAL=http://127.0.0.1:${KANAL_PORT}/guncelleme/surum.json\r\n`);
await until(
  `derleme ${b1} açılmadı`,
  async () => {
    const h = await health();
    return h?.build === b1 ? h : null;
  },
  600_000,
  1000,
);
// Yeni sunucu: vekil artık başlıklara dokunmaz (no-store, no-cache, değişmez derleme dosyaları)
const T1 = Date.now();
vekil.mode = 'gercek';
if (installedBuild() !== b1) fail('app klasörü yeni derlemeyi taşımıyor');
if (!existsSync(join(INSTALL, 'app.eski'))) fail('app.eski yok (eski sürüm saklanmadı)');
const nodeOf = () => {
  try {
    return execFileSync(join(INSTALL, 'node', 'node.exe'), ['-v'], { encoding: 'utf8' }).trim();
  } catch {
    return null;
  }
};
const nodeNow = await until(`node.exe v${node.version} olmadı (node.yeni yerine geçmedi)`, () => (nodeOf() === `v${node.version}` ? nodeOf() : null), 90_000);
if (existsSync(join(INSTALL, 'node.yeni'))) fail('node.yeni kaldı');
const s1 = await until('durum "Güncellendi" olmadı', () => (status()?.mesaj === 'Güncellendi' ? status() : null), 60_000);
const sYeni = appScript();
if (sYeni === sOnceki) fail(`yeni derlemenin ana betiği öncekiyle aynı (${sYeni}): CI işareti derlemeye girmedi`);
console.log(`  ${s1.mesaj} · kurulu ${JSON.stringify(s1.kurulu)} · Node ${nodeNow} · arayüz ${sYeni}`);

// ─── D. İlk açılış yeni sürümle; program ────────────────────────────────────

/** T'den sonra eski sürümün gösterildiği sayfa: şikâyetin kendisi */
const noStale = (t, label) => {
  const eski = sayfalar(t).filter((s) => s.script === sOnceki);
  if (eski.length) fail(`${label}: güncellemeden sonra eski sürüm gösterildi (${JSON.stringify(eski)})`);
};

step('D1. Güncellemeden önce açılmış kasa penceresi kendiliğinden yeni sürüme geçer');
// Yeni derlemenin betiği güncellemeden önce yoktu: B'den sonraki her bildirim sayılır (sağlık yoklaması geç kalabilir)
const d1 = await waitSayfa(tB, (s) => s.script === sYeni, 'açık kasa penceresi yeni sürüme geçmedi', 240_000);
console.log(`  güncellemeden ${Math.round((d1.t - T1) / 1000)} sn sonra yeni sürüm: ${d1.script}`);
noStale(T1, 'açık pencere');
ekran('acik-pencere-yeni-surum');

step('D2. Güncelleme kısayolları konsolsuz programa çevirdi; kurulum uyarısı yok');
await until('kısayollar yeni derleme için yenilenmedi', () => (marker()?.build === b1 && marker()?.ok === true ? marker() : null), 120_000);
const nLinks = checkLinks(ps('kisayollar'), 'güncellemeden sonra');
if (status()?.kurulumUyari) fail(`kurulum uyarısı: ${status().kurulumUyari}`);
const kasaLnk = ps('kisayollar').find((k) => k.goreli === 'AsilPOS\\AsilPOS Kasa.lnk');
if (!/powershell\.exe$/i.test(kasaLnk.hedef) || !kasaLnk.arguman.endsWith('kasa-yazici.ps1" -Ac') || !kasaLnk.arguman.includes('-WindowStyle Hidden')) fail(`kasa kısayolu programı açmıyor: ${JSON.stringify(kasaLnk)}`);
console.log(`  ${nLinks} kısayol listeyle aynı; kasa kısayolu: ${kasaLnk.hedef} ${kasaLnk.arguman}`);
// Uygulamalar kaydı yeni sürümü gösterir (otomatik güncelleme eskiden yalnız adı ve simgeyi yeniliyordu)
const kayitD2 = ps('kayit');
const surumD2 = displayVersion(readJson(join(INSTALL, 'app', 'package.json'))?.version, b1);
if (!surumD2 || kayitD2?.DisplayVersion !== surumD2) fail(`Uygulamalar kaydı güncellemeden sonra yeni sürümü göstermiyor: "${kayitD2?.DisplayVersion}" (beklenen "${surumD2}")`);
if (!/^\d{8}$/.test(String(kayitD2.InstallDate ?? ''))) fail(`Uygulamalar kaydının tarihi yok: ${JSON.stringify(kayitD2)}`);
if (!(Number(kayitD2.EstimatedSize) > 10_000)) fail(`Uygulamalar kaydının boyutu yok: ${JSON.stringify(kayitD2)}`);
console.log(`  Uygulamalar kaydı: ${kayitD2.DisplayVersion}, ${kayitD2.InstallDate}, ${Math.round(Number(kayitD2.EstimatedSize) / 1024)} MB`);

step('D3. Kapanan pencereyi yeni kasa kısayolu açar: ilk sayfa yeni sürüm ve sunucudan; eski bekçi yenisiyle değişir');
const bekciOnce = bekciler();
console.log(`  çalışan bekçi: ${bekciOnce.map((b) => b.komut.replace(/.*-Bekci/, '-Bekci')).join(', ') || 'yok'}`);
await bakim(true);
const tKapat = Date.now();
ps('kapat');
await sleep(25_000);
if (kasaSurecleri().length) fail('bakım arasında kasa penceresi yeniden açıldı');
kasaAc();
const d3 = await waitSayfa(tKapat, () => true, 'kasa kısayolu pencereyi açmadı', 180_000);
if (d3.script !== sYeni) fail(`kasa penceresi eski sürümle açıldı: ${d3.script} (yeni ${sYeni})`);
if (!vekil.log.some((e) => e.tur === 'istek' && e.t >= tKapat && e.dest === 'document' && e.status === 200)) fail('ilk sayfa sunucudan gelmedi (tarayıcı önbelleğinden açıldı)');
if (!d3.depo || d3.depo === 'yok') fail(`kasa profilinin yerel deposu kalıcı değil (oturum ve sepet kaybolur): "${d3.depo}"`);
if (d3.baslik !== 'AsilPOS') fail(`pencerenin başlığı: ${d3.baslik}`);
noStale(T1, 'yeniden açılış');
const kasaD3 = await until('kasa penceresinin süreci yok', () => (kasaSurecleri().length === 1 ? kasaSurecleri() : null), 30_000);
for (const f of ['--kiosk', '--kiosk-printing', `--app=${VEKIL}`]) if (!kasaD3[0].komut.includes(f)) fail(`kasa penceresinde ${f} yok: ${kasaD3[0].komut}`);
const bekciD3 = await until('yeni bekçi açılmadı', () => {
  const b = bekciler();
  return b.length === 1 && b[0].komut.includes(`-BekciSurum ${WATCHER_VERSION}`) ? b : null;
}, 60_000);
console.log(`  ilk sayfa ${d3.script}, başlık ${d3.baslik}; bekçi ${bekciD3[0].pid} (${bekciD3[0].komut.replace(/.*-Bekci/, '-Bekci')})`);
// Kasa programının günlüğü: açılış penceresi göründü, açılışın adım süreleri (yazıcılardan sonra yazılır)
const acilisD3 = await until(
  'kasa programının günlüğünde açılış satırı yok',
  () => kasaGunlugu().split(/\r?\n/).filter((l) => / ac\[\d+\] acilis: /.test(l)).at(-1) ?? null,
  90_000,
  1000,
);
if (masaustu && !/ acilis penceresi gorundu \(\d+ ms\)/.test(kasaGunlugu())) fail(`açılış penceresi görünmedi:\n${tail(KASA_GUNLUGU, 30)}`);
if (/acilis penceresi hatasi/.test(kasaGunlugu())) fail(`açılış penceresinde hata:\n${tail(KASA_GUNLUGU, 30)}`);
console.log(`  günlük: ${acilisD3.replace(/^.*? acilis: /, '')}`);
ekran('ilk-acilis-yeni-surum');

step('D4. Tek pencere: kısayola yeniden basınca ikinci pencere açılmaz, açık olan öne gelir');
let notDefteri = null;
if (masaustu) {
  notDefteri = ps('not-defteri').pid;
  const on = ps('on');
  console.log(`  önde: ${on.baslik} (${on.pid})`);
}
kasaAc();
await sleep(12_000);
const kasaD4 = kasaSurecleri();
if (kasaD4.length !== 1 || kasaD4[0].pid !== kasaD3[0].pid) fail(`ikinci kısayol yeni pencere açtı: ${JSON.stringify(kasaD4.map((k) => k.pid))} (önce ${kasaD3[0].pid})`);
if (masaustu) {
  // Windows ön planı kısıtlayabilir (kullanıcı başka yere yazarken): öne gelmemek uyarıdır, ikinci pencere hatadır
  let on = ps('on');
  if (on.pid !== kasaD3[0].pid) {
    kasaAc();
    await sleep(8000);
    on = ps('on');
  }
  if (on.pid === kasaD3[0].pid) console.log(`  önde: ${on.baslik}`);
  else console.log(`::warning title=Kasa penceresi öne gelmedi::önde ${on.baslik} (${on.pid}); kasa ${kasaD3[0].pid}`);
  if (notDefteri) spawnSync('taskkill', ['/PID', String(notDefteri), '/F'], { stdio: 'ignore' });
}
ekran('ikinci-tiklama-one-getirir');

step('D5. Kullanıcının kapattığı pencereyi bekçi yeniden açmaz (sahibin isteği, 28 Kas 2026); kısayol açar');
await bakim(false);
// Kullanıcının Alt+F4'u gibi (pencereye kapatma iletisi): tarayıcı düzgün kapanır, çıkış kodu 0. Profil D3'teki zorla
// kapatmadan beri "Crashed" (geri yükleme sorusu kapalı, Chromium çökmeyi onaylanana dek tutar): ayrım çıkış kodundan
await until('kasa profili açılışta exit_type "Crashed" yazmadı', () => exitType() === 'Crashed', 60_000, 1000);
await bekciGordu('D5');
const kapatD5 = ps('kapat', ['-Duzgun']);
if (kapatD5.gonderilen < 1 || kapatD5.kalan) fail(`kasa penceresi düzgün kapanmadı: ${JSON.stringify(kapatD5)}`);
console.log(`  düzgün kapanış: profil exit_type "${exitType()}"`);
await sleep(35_000);
if (kasaSurecleri().length) fail('bekçi kullanıcının kapattığı kasa penceresini yeniden açtı');
// Bekçinin son kapanış kararı bu pencereninki (D4'te pencere kapanmadı)
const kapanisD5 = kasaGunlugu().split(/\r?\n/).filter((l) => l.includes('kasa penceresi kapandi, ')).at(-1);
if (!kapanisD5 || !/kullanici kapatti[^\n]*cikis kodu 0 /.test(kapanisD5)) fail(`bekçi düzgün kapanışı (çıkış kodu 0) görmedi:\n${tail(KASA_GUNLUGU, 30)}`);
console.log(`  düzgün kapatılan pencere 35 sn sonra hâlâ kapalı; ${kapanisD5.replace(/^.*kasa penceresi kapandi, /, '')}`);
const tD5 = Date.now();
kasaAc();
const d5 = await waitSayfa(tD5, () => true, 'kasa kısayolu pencereyi açmadı', 120_000);
if (d5.script !== sYeni) fail(`kısayol pencereyi eski sürümle açtı: ${d5.script}`);

step('D5b. Çöken (zorla kapatılan) pencereyi bekçi yeniden açar');
// Tarayıcı exit_type'ı açılıştan birkaç saniye sonra diske yazar; o yazılmadan zorla kapanan pencere çökme sayılmaz
await until('kasa profili açılışta exit_type "Crashed" yazmadı', () => exitType() === 'Crashed', 60_000, 1000);
const kasaOnceD5b = await bekciGordu('D5b');
const tCokme = Date.now();
ps('kapat');
const d5b = await waitSayfa(tCokme, () => true, 'bekçi çöken kasa penceresini yeniden açmadı', 120_000);
if (d5b.script !== sYeni) fail(`yeniden açılan pencere eski sürümü gösterdi: ${d5b.script}`);
const kasaSonraD5b = await until('yeniden açılan kasa penceresinin süreci yok', () => (kasaSurecleri().length === 1 ? kasaSurecleri() : null), 30_000);
if (kasaSonraD5b[0].pid === kasaOnceD5b[0].pid) fail('zorla kapatılan pencerenin süreci hâlâ çalışıyor');
for (const f of ['--kiosk', '--kiosk-printing', `--app=${VEKIL}`]) if (!kasaSonraD5b[0].komut.includes(f)) fail(`yeniden açılan pencerede ${f} yok: ${kasaSonraD5b[0].komut}`);
if (!/kasa penceresi kapandi, coktu: exit_type Crashed, cikis kodu -?[1-9]/.test(kasaGunlugu()) || !/coken kasa penceresi yeniden acilacak/.test(kasaGunlugu())) fail(`bekçi çökmeyi günlüğe yazmadı:\n${tail(KASA_GUNLUGU, 30)}`);
console.log(`  çöken pencere ${Math.round((d5b.t - tCokme) / 1000)} sn içinde yeniden açıldı (süreç ${kasaOnceD5b[0].pid} → ${kasaSonraD5b[0].pid})`);
ekran('coken-pencere-geri-geldi');
await bakim(true);
ps('kapat');

step('D6. Edge: kalıcı profille tam ekran (InPrivate değil, oturum ve sepet kalır)');
const tE = Date.now();
kasaAc({ ASILPOS_TARAYICI: 'edge' });
const e1 = await waitSayfa(tE, () => true, 'Edge kasa penceresini açmadı', 180_000);
const edge = await until('Edge kasa süreci yok', () => (kasaSurecleri('edge').length === 1 ? kasaSurecleri('edge') : null), 30_000);
if (!/msedge\.exe/i.test(edge[0].ad) || /--kiosk(\s|$)/.test(edge[0].komut) || !edge[0].komut.includes('--start-fullscreen') || !edge[0].komut.includes('--kiosk-printing')) fail(`Edge argümanları: ${edge[0].komut}`);
if (/--inprivate/i.test(edge[0].komut)) fail(`Edge InPrivate açıldı: ${edge[0].komut}`);
if (e1.script !== sYeni) fail(`Edge eski sürümü gösterdi: ${e1.script}`);
if (e1.depo === 'yok') fail('Edge sayfası yerel depoya yazamadı');
// Chromium (Chrome da Edge de) yerel depoyu diske toplu yazar: değişiklikten yaklaşık 5 sn sonra. Süreç zorla kapanınca
// (Stop-Process; elektrik kesintisi gibi) yalnız diske geçmemiş son birkaç saniye kaybolur. İlk koşu (27 Kas 2026) Edge'i
// sayfanın yazımından 2 sn sonra kapatıyordu: iki okuma da boştu, profil kalıcıydı. Kasiyer de pencereyi kapatmadan önce
// sayfada çalışmıştır: sayfanın yazdığı değer profilin diskine geçene dek beklenir (en çok 30 sn), sonra zorla kapatılır
const tYaz = Date.now();
let disk = depoDiski('edge');
while (!disk.anahtar && Date.now() - tYaz < 30_000) {
  await sleep(1000);
  disk = depoDiski('edge');
}
if (disk.anahtar) console.log(`  sayfanın yazımı ${Math.round((Date.now() - e1.t) / 1000)} sn içinde Edge profilinin diskinde`);
else console.log(`::warning title=Edge yerel deposu diskte görülmedi::${JSON.stringify(disk)}`);
ps('kapat', ['-Profil', 'edge']);
await sleep(3000);
const tE2 = Date.now();
kasaAc({ ASILPOS_TARAYICI: 'edge' });
const e2 = await waitSayfa(tE2, () => true, 'Edge yeniden açılmadı', 120_000);
if (!e2.depo || e2.depo === 'yok' || (e1.depo && e2.depo !== e1.depo)) {
  fail(`Edge yerel depoyu tutmadı: ilk "${e1.depo}", sonra "${e2.depo}"; disk ${JSON.stringify(depoDiski('edge'))}; tarayıcı politikaları ${politikalar()}`);
}
console.log(`  Edge yerel deposu kalıcı (${e2.depo}); ${edge[0].komut.slice(0, 160)}…`);
ekran('edge-tam-ekran');
ps('kapat', ['-Profil', 'edge']);
await bakim(false);
const tChrome = Date.now();
kasaAc();
await waitSayfa(tChrome, () => true, 'kasa kısayolu pencereyi Chrome ile açmadı', 120_000);

step('D7. Güncellemeyle kasa bilgisayarı modu kendiliğinden açılmaz (Marina): hiçbir Windows değeri değişmedi');
// Önceki sürümden bu derlemeye otomatik güncelleme, yeni kasa bekçisi (D3'ten beri çalışıyor, dakikada bir sorar) ve sunucu
// bekçisi: mod kapalı, işaret yok, iki bekçi de betiği hiç çalıştırmadı
const modD7 = await yonetim('GET', '/admin/kasa-bilgisayari');
if (modD7.destek !== true || modD7.acik !== false || modD7.yeniKurulum != null || modD7.degisti != null) fail(`güncellemeden sonra kasa bilgisayarı modu beklenmedik: ${JSON.stringify(modD7)}`);
for (const f of [MOD_ONCEKI, MOD_DURUM, join(MOD, 'istek.json'), join(MOD, 'yeni-kurulum.json'), KULLANICI_ONCEKI, KULLANICI_DURUM, DUVAR_KAGIDI]) if (existsSync(f)) fail(`güncellemeden sonra ${f} var`);
dokumAyni(dokum0, ps('bilgisayar-dokum'), 'güncellemeden sonra');
if (kasaGunlugu().includes('kasa bilgisayari modu: ')) fail('kasa bekçisi mod kapalıyken kasa bilgisayarı betiğini çalıştırdı');
if (tumSunucuGunlugu().includes('[kasa bilgisayarı]')) fail('sunucu bekçisi mod kapalıyken kasa bilgisayarı modunu çalıştırdı');
console.log('  mod kapalı; güç planı, kayıt değerleri ve ağ kartları baştakiyle aynı; iki bekçi de betiği çalıştırmadı');

step('D8. Kasa açıkken eklenen yazıcıyı bekçi yarım dakikada bildirir (Yazarkasa POS › Kurulumu yap görsün; bekçi sürümü 9)');
// Kasa penceresi D6'nın sonundan beri açık, bekçi D3'ten beri yeni sürüm: kısayol çalışmadan yalnız bekçi bildirebilir.
// Yazıcı bilgisayardaki herhangi bir sürücüyle ve FILE: kapısıyla eklenir (kâğıda basmaz); runner'da yazdırma hizmeti
// yoksa adım uyarıyla geçilir (bekçinin kaydı okuyamaması değil, CI ortamı)
const DENEME_YAZICI = 'AsilPOS CI Yazici';
const yaziciKomut = (komut) => spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', komut], { encoding: 'utf8', timeout: 120_000 });
const yaziciVar = async () => (await yonetim('GET', '/admin/yazici')).printers.some((p) => p.name === DENEME_YAZICI);
if (await yaziciVar()) fail(`deneme yazıcısı daha eklenmeden listede: ${DENEME_YAZICI}`);
const tYazici = Date.now();
const ekleD8 = yaziciKomut(
  `$ErrorActionPreference = 'Stop'; $d = Get-PrinterDriver | Select-Object -First 1; if (-not $d) { throw 'yazici surucusu yok' }; Add-Printer -Name '${DENEME_YAZICI}' -DriverName $d.Name -PortName 'FILE:'`,
);
if (ekleD8.status !== 0) {
  console.log(`::warning title=Deneme yazıcısı eklenemedi::${`${ekleD8.stderr ?? ''}${ekleD8.stdout ?? ''}`.trim().replace(/\s+/g, ' ').slice(0, 300)}`);
} else {
  await until('bekçi kasa açıkken eklenen yazıcıyı bildirmedi', async () => ((await yaziciVar()) ? true : null), 120_000, 3000);
  if (!/ bekci\[\d+\] yazicilar degisti: yeniden bildiriliyor/.test(kasaGunlugu())) fail(`yazıcıyı bekçi bildirmedi (günlükte yok):\n${tail(KASA_GUNLUGU, 30)}`);
  console.log(`  eklenen yazıcı ${Math.round((Date.now() - tYazici) / 1000)} sn içinde Yönetim'de`);
  const silD8 = yaziciKomut(`Remove-Printer -Name '${DENEME_YAZICI}'`);
  if (silD8.status !== 0) console.log(`::warning title=Deneme yazıcısı silinemedi::${`${silD8.stderr ?? ''}`.trim().slice(0, 200)}`);
}

// ─── E. Bozuk derleme, bekçinin kendini yenilemesi ──────────────────────────

const b2 = b1 + 100;
step(`E1. Bozuk derleme ${b2}: kurulur, açılmaz, ${b1}'e dönülür`);
republish(m1n, b2, (name, data) => (name === 'server/index.mjs' ? Buffer.from("console.error('bozuk derleme (deneme)'); process.exit(1);\n") : data));
appendFileSync(ENV_FILE, `# deneme ${Date.now()}\r\n`);
await until('geri dönülmedi', () => (status()?.durum === 'geri-dondu' ? status() : null), 600_000);
const h2 = await until('eski sürüm yeniden açılmadı', health, 120_000);
if (h2.build !== b1 || installedBuild() !== b1) fail(`geri dönüşten sonra derleme ${h2.build}/${installedBuild()}, beklenen ${b1}`);
if (!(status()?.basarisiz ?? []).includes(b2)) fail('bozuk derleme "bir daha denenmeyecek" listesine girmedi');
console.log(`  ${status().mesaj}`);

const b3 = b1 + 200;
step(`E2. Gece kapanan pencere, güncelleme (derleme ${b3}: yeni arayüz ve yeni kasa betiği), sabah ilk açılış yeni sürümle`);
// Sayfa 27 Kasım öncesinin sunucusundan gelmiş gibi saklanır (vekil eski kipte): şikâyetteki durum. Pencere gece kapanır
// (bakım arası: bekçi yeniden açmasın), güncelleme kurulur; sabah kısayolla açılan ilk sayfa yeni sürüm olmalı
vekil.mode = 'eski';
await bakim(true);
ps('kapat');
const tGece = Date.now();
kasaAc();
await waitSayfa(tGece, (s) => s.script === sYeni, 'kasa penceresi açılmadı', 180_000);
// Tarayıcı sayfayı önbelleğe diske yazsın (kapatma zorla)
await sleep(10_000);
ps('kapat');
const bekciE = bekciler();
if (bekciE.length !== 1) fail(`bir bekçi bekleniyordu: ${JSON.stringify(bekciE)}`);
// Bakım arası 15 dakika: kanal derlemesi ve güncelleme boyunca sürsün
await bakim(true);
kanal(b3, b3);
// Node değişmez (kurulu olan): yalnız uygulama; kasa betiği değişir (bekçi kendini yenilemeli)
const m3 = { ...JSON.parse(readFileSync(join(KANAL, 'surum.json'), 'utf8')), node: m1n.node };
republish(m3, b3, (name, data) => (name === 'kasa-yazici.ps1' ? Buffer.concat([data, Buffer.from(`# ci ${b3}\r\n`)]) : data));
appendFileSync(ENV_FILE, `# deneme ${Date.now()}\r\n`);
await until(
  `derleme ${b3} açılmadı`,
  async () => {
    const h = await health();
    return h?.build === b3 ? h : null;
  },
  600_000,
  1000,
);
const T3 = Date.now();
vekil.mode = 'gercek';
await bakim(true);
const s3 = appScript();
if (s3 === sYeni) fail(`derleme ${b3}'ün ana betiği öncekiyle aynı (${s3})`);
const bekciYeni = await until(
  'bekçi kendini yenilemedi (diskteki yeni betikle)',
  () => {
    const b = bekciler();
    return b.length === 1 && b[0].pid !== bekciE[0].pid && b[0].komut.includes(`-BekciSurum ${WATCHER_VERSION}`) ? b : null;
  },
  120_000,
);
console.log(`  bekçi kendini yeniledi: ${bekciE[0].pid} → ${bekciYeni[0].pid}`);
// Sabah: kasa kısayolu (bakım arası beklenmedik biçimde bittiyse pencereyi bekçi açmıştır: o da ilk açılıştır)
if (!kasaSurecleri().length) kasaAc();
else console.log('  pencereyi bekçi açtı');
const sabah = await waitSayfa(T3, () => true, 'sabah kasa kısayolu pencereyi açmadı', 180_000);
if (sabah.script !== s3) fail(`güncellemeden sonraki ilk açılışta eski sürüm göründü: ${sabah.script} (yeni ${s3})`);
if (!vekil.log.some((e) => e.tur === 'istek' && e.t >= T3 && e.dest === 'document' && e.status === 200)) fail('ilk sayfa sunucudan gelmedi (önbellekten açıldı)');
if (sayfalar(T3).some((s) => s.script === sYeni)) fail(`güncellemeden sonra önceki derleme gösterildi: ${JSON.stringify(sayfalar(T3))}`);
console.log(`  sabah ilk sayfa ${sabah.script} (sunucudan)`);
ekran('sabah-ilk-acilis');
await bakim(false);

step(`E3. Daha yeni kurulumun (derleme ${b3}) üzerine eski derlemeli kurulum dosyası (${BU_DERLEME}): kurmadan çıkar`);
// Sürüm geri düşmez (asilpos.nsi .onInit): kurulu sürüm, çalışan sunucu ve görev aynen kalır
const onceE3 = kurulumOncesi('E3');
const kodE3 = kurKod(BU_EXE);
if (kodE3 !== KOD_YENISI_KURULU) fail(`eski derlemeli kurulum dosyası ${kodE3} koduyla bitti, beklenen ${KOD_YENISI_KURULU} (daha yeni sürüm kurulu)`);
await kurmadi('eski derlemeli kurulum dosyası', onceE3);
rmSync(onceE3.isaret, { force: true });
console.log(`  ${kodE3} koduyla çıktı; derleme ${b3}, sunucu ve görev yerinde`);

// ─── G. Kasa bilgisayarı modu: uygula, ikinci uygulama, geri al (kurulu betik, yönetici) ─

step('G1. Kasa bilgisayarı modu -Uygula (iki bölüm, bütün öğeler): güç planı, kayıt değerleri, duvar kâğıdı, durum dosyaları');
// Mod Yönetim'de kapalı: kasa bekçisi bu kullanıcıda uygulananı geri alırdı (doğru davranış). Deneme sürerken karışmasın
// diye kasa penceresi ve bekçi kapanır (F1 de kapatır)
ps('kapat');
ps('bekci-kapat');
const dokumG = ps('bilgisayar-dokum');
dokumAyni(dokum0, dokumG, 'A-E boyunca (güncellemeler, kasa programı)');
modBetigi(['-Uygula']);
const planG1 = ps('guc-plan');
console.log(`  etkin güç planı: ${planG1.ad} ${planG1.guid} · prizdeyken ${JSON.stringify(planG1.ac)}`);
if (planG1.guid !== ASILPOS_PLANI || planG1.ad !== 'AsilPOS Kasa') fail(`etkin güç planı AsilPOS Kasa değil: ${JSON.stringify(planG1)}`);
if (planG1.ac.VIDEOIDLE !== 0 || planG1.ac.STANDBYIDLE !== 0) fail(`prizdeyken ekran ya da uyku kapanıyor: ${JSON.stringify(planG1.ac)}`);
for (const [ad, v] of Object.entries(planG1.ac)) if (v !== null && v !== 0) fail(`${ad} prizdeyken ${v} sn, beklenen 0 (hiç)`);
const kayitG1 = ps('bilgisayar-dokum').kayit;
const beklenenG1 = {
  'HKLM:\\SOFTWARE\\Microsoft\\WindowsUpdate\\UX\\Settings\\SmartActiveHoursState': 'DWord:0',
  'HKLM:\\SOFTWARE\\Microsoft\\WindowsUpdate\\UX\\Settings\\ActiveHoursStart': 'DWord:7',
  'HKLM:\\SOFTWARE\\Microsoft\\WindowsUpdate\\UX\\Settings\\ActiveHoursEnd': 'DWord:1',
  'HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\EdgeUI\\AllowEdgeSwipe': 'DWord:0',
  'HKCU:\\Control Panel\\Desktop\\Wallpaper': `String:${DUVAR_KAGIDI}`,
  'HKCU:\\Control Panel\\Desktop\\WallpaperStyle': 'String:10',
  'HKCU:\\Control Panel\\Desktop\\ScreenSaveActive': 'String:0',
  'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Serialize\\StartupDelayInMSec': 'DWord:0',
  'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\PushNotifications\\ToastEnabled': 'DWord:0',
  'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\UserProfileEngagement\\ScoobeSystemSettingEnabled': 'DWord:0',
  'HKCU:\\Software\\Microsoft\\TabletTip\\1.7\\EnableDesktopModeAutoInvoke': 'DWord:1',
  'HKCU:\\Software\\Microsoft\\TabletTip\\1.7\\TouchKeyboardTapInvoke': 'DWord:1',
};
for (const [k, v] of Object.entries(beklenenG1)) if (kayitG1[k] !== v) fail(`${k}: ${kayitG1[k]}, beklenen ${v}`);
const durumG1 = { makine: readJson(MOD_DURUM), kullanici: readJson(KULLANICI_DURUM) };
for (const o of ['guc', 'etkinSaatler', 'kenarKaydirma']) if (durumG1.makine?.ogeler?.[o]?.durum !== 'uygulandi') fail(`makine öğesi ${o}: ${JSON.stringify(durumG1.makine?.ogeler?.[o])}`);
for (const o of ['ag', 'kilitEkrani']) {
  const d = durumG1.makine?.ogeler?.[o];
  if (!['uygulandi', 'uygulanamadi'].includes(d?.durum)) fail(`makine öğesi ${o}: ${JSON.stringify(d)}`);
  console.log(`  ${o}: ${d.durum}${d.neden ? ` (${d.neden})` : ''}`);
}
for (const o of ['duvarKagidi', 'ekranKoruyucu', 'baslangicGecikmesi', 'bildirimler', 'dokunmatikKlavye']) {
  if (durumG1.kullanici?.ogeler?.[o]?.durum !== 'uygulandi') fail(`kullanıcı öğesi ${o}: ${JSON.stringify(durumG1.kullanici?.ogeler?.[o])}`);
}
const pngG1 = existsSync(DUVAR_KAGIDI) ? pngBoyu(DUVAR_KAGIDI) : null;
if (!pngG1 || pngG1.w < 640 || pngG1.h < 480) fail(`duvar kâğıdı PNG değil ya da küçük: ${JSON.stringify(pngG1)}`);
for (const f of [MOD_ONCEKI, KULLANICI_ONCEKI]) if (!existsSync(f)) fail(`önceki değerler saklanmadı: ${f}`);
if (readJson(MOD_ONCEKI)?.ogeler?.guc?.deger?.plan !== dokumG.aktifPlan) fail(`saklanan önceki güç planı ${JSON.stringify(readJson(MOD_ONCEKI)?.ogeler?.guc)}, beklenen ${dokumG.aktifPlan}`);
console.log(`  duvar kâğıdı ${pngG1.w}x${pngG1.h}${durumG1.kullanici.ogeler.duvarKagidi.not ? ` (${durumG1.kullanici.ogeler.duvarKagidi.not})` : ''}; durum ve önceki değer dosyaları yazıldı`);
ekran('kasa-bilgisayari-duvar-kagidi');

step('G2. İkinci -Uygula saklanan önceki değerleri değiştirmez');
const oncekiG1 = [readFileSync(MOD_ONCEKI), readFileSync(KULLANICI_ONCEKI)];
modBetigi(['-Uygula']);
const oncekiG2 = [readFileSync(MOD_ONCEKI), readFileSync(KULLANICI_ONCEKI)];
if (!oncekiG1[0].equals(oncekiG2[0]) || !oncekiG1[1].equals(oncekiG2[1])) fail('ikinci uygulama saklanan önceki değerleri değiştirdi');
if (ps('guc-plan').guid !== ASILPOS_PLANI) fail('ikinci uygulamadan sonra etkin plan AsilPOS Kasa değil');
console.log('  önceki değer dosyaları bayt bayt aynı; plan yerinde');

step('G3. -GeriAl: değerler baştaki dökümle aynı; saklanan önceki değerler ve duvar kâğıdı silinir');
modBetigi(['-GeriAl']);
dokumAyni(dokumG, ps('bilgisayar-dokum'), 'geri almadan sonra');
for (const f of [MOD_ONCEKI, KULLANICI_ONCEKI, DUVAR_KAGIDI]) if (existsSync(f)) fail(`geri almadan sonra ${f} kaldı`);
for (const f of [MOD_DURUM, KULLANICI_DURUM]) {
  const d = readJson(f);
  if (d?.islem !== 'geri-al' || Object.values(d.ogeler ?? {}).some((o) => o.durum !== 'kapali')) fail(`geri almadan sonra durum: ${JSON.stringify(d)}`);
}
console.log(`  güç planı ${dokumG.aktifPlan}, AsilPOS planı silindi; kayıt değerleri ve ağ kartları baştakiyle aynı`);

step('G4. Uyarı sesleri hoparlörde (hoparlor): seçim örnekleri, -Uygula, -Denetle (değişmeyen durumu yazmaz), -GeriAl');
// Seçim saf işlevdir (-SesSec; Windows'un ses ayarına dokunmaz): dahili hoparlör seçilir; müşteri ekranı (HDMI),
// kulaklık, dış USB ve Bluetooth hoparlör seçilmez; iki dahili çıkıştan varsayılan olan kalır
const sesSec = (cihazlar, varsayilan = '') => {
  const out = modBetigi(['-SesSec', Buffer.from(JSON.stringify({ cihazlar, varsayilan }), 'utf8').toString('base64')]);
  const m = /^SECIM (\S+)/m.exec(out);
  if (!m) fail(`-SesSec seçim yazmadı: ${out}`);
  return m[1].replace(/:$/, '');
};
const DAHILI = { id: '{0.0.0.00000000}.{dahili}', ad: 'Hoparlor (Realtek Audio)', tur: 1, arayuz: 'HDAUDIO', dahili: true };
const ARKA = { id: '{0.0.0.00000000}.{arka}', ad: 'Arka hoparlor (Realtek Audio)', tur: 1, arayuz: 'HDAUDIO', dahili: true };
const HDMI = { id: '{0.0.0.00000000}.{hdmi}', ad: 'Musteri ekrani (NVIDIA High Definition Audio)', tur: 9, arayuz: 'HDAUDIO', dahili: false };
const KULAKLIK = { id: '{0.0.0.00000000}.{kulaklik}', ad: 'Kulaklik (USB Audio)', tur: 3, arayuz: 'USB', dahili: false };
for (const [ad, cihazlar, varsayilan, beklenen] of [
  ['dahili hoparlör, HDMI ekranı, USB kulaklık (varsayılan HDMI)', [HDMI, DAHILI, KULAKLIK], HDMI.id, DAHILI.id],
  ['yalnız HDMI ekranı', [HDMI], HDMI.id, 'YOK'],
  ['iki dahili, varsayılan sırada sonraki', [ARKA, DAHILI], DAHILI.id, DAHILI.id],
  ['iki dahili, varsayılan HDMI', [HDMI, DAHILI, ARKA], HDMI.id, ARKA.id],
  ['Bluetooth hoparlör', [HDMI, { id: 'bt', ad: 'JBL Go 3', tur: 1, arayuz: 'BTHENUM', dahili: false }], 'bt', 'YOK'],
  ['dış USB hoparlör ve dahili', [{ id: 'usb-dis', ad: 'A USB hoparlor', tur: 1, arayuz: 'USB', dahili: false }, DAHILI], 'usb-dis', DAHILI.id],
  ['bilgisayarın kendi kabında USB hoparlör (tümleşik kasa)', [HDMI, { id: 'usb-dahili', ad: 'USB ses', tur: 1, arayuz: 'USB', dahili: true }], HDMI.id, 'usb-dahili'],
  ['dahili kapta olmayan HDAUDIO hoparlörü yedek sınıf', [HDMI, { id: 'kapsiz', ad: 'Hoparlor', tur: 1, arayuz: 'HDAUDIO', dahili: false }], '', 'kapsiz'],
  ['hiç çıkış yok', [], '', 'YOK'],
]) {
  const secim = sesSec(cihazlar, varsayilan);
  if (secim !== beklenen) fail(`-SesSec ${ad}: ${secim}, beklenen ${beklenen}`);
}
console.log('  -SesSec: 9 seçim örneği beklendiği gibi');
// Gerçek ses aygıtı: runner'da büyük olasılıkla yok. Beklenen: uygulandı ya da sade nedenle uygulanamadı. Derleme
// (Add-Type, CS) ya da PowerShell istisnası metni düşürür
const HOPARLOR_NEDENI = /^(Bu bilgisayarda kendi hoparlörü bulunamadı; görülen ses çıkışları: .+|Windows ses ayarına ulaşılamadı: hata 0x[0-9A-F]{8})$/;
const HATA_METNI = /derlenemedi|\.cs\(|Cannot add type|Add-Type|error CS|Exception|is not recognized|null-valued|Cannot convert|Cannot find|Unable to find type|Method invocation|property .* cannot be found/i;
function hoparlorBeklenen(o, label) {
  if (!o || !['uygulandi', 'uygulanamadi'].includes(o.durum)) fail(`${label}: hoparlör öğesi ${JSON.stringify(o)}`);
  if (o.durum === 'uygulanamadi' && HATA_METNI.test(o.neden ?? '')) fail(`${label}: hoparlör öğesinde derleme ya da PowerShell hatası: ${o.neden}`);
  if (o.durum === 'uygulanamadi' && !HOPARLOR_NEDENI.test(o.neden ?? '')) fail(`${label}: hoparlör öğesinin nedeni beklenmedik: ${o.neden}`);
  return o;
}
const dokumG4 = ps('bilgisayar-dokum');
const uygulaG4 = modBetigi(['-Uygula', '-Bolum', 'Kullanici', '-Ogeler', 'hoparlor']);
if (/^HATA /m.test(uygulaG4)) fail(`hoparlör uygulanırken betik hata yazdı: ${uygulaG4}`);
const durumG4 = readJson(KULLANICI_DURUM);
const hopG4 = hoparlorBeklenen(durumG4?.ogeler?.hoparlor, '-Uygula');
console.log(`  hoparlor: ${hopG4.durum}${hopG4.neden ? ` (${hopG4.neden})` : ''}${hopG4.not ? ` · ${hopG4.not}` : ''}`);
// Öteki kullanıcı öğeleri etkilenmez (istenmedi, uygulanmamıştı); Windows değerleri aynı
for (const o of ['duvarKagidi', 'ekranKoruyucu', 'baslangicGecikmesi', 'bildirimler', 'dokunmatikKlavye']) if (durumG4?.ogeler?.[o]?.durum !== 'kapali') fail(`hoparlör uygulanırken ${o} değişti: ${JSON.stringify(durumG4?.ogeler?.[o])}`);
dokumAyni(dokumG4, ps('bilgisayar-dokum'), 'hoparlör uygulandıktan sonra');
// Önceki varsayılan çıkışlar saklandı (ses ayarına ulaşıldıysa): yalnız bu öğe
const saklandi = !!readJson(KULLANICI_ONCEKI)?.ogeler?.hoparlor;
if ((hopG4.durum === 'uygulandi' || hopG4.neden.startsWith('Bu bilgisayarda')) && !saklandi) fail('hoparlörün önceki değeri saklanmadı');
if (saklandi && Object.keys(readJson(KULLANICI_ONCEKI).ogeler).join(',') !== 'hoparlor') fail(`önceki değerlerde başka öğe var: ${Object.keys(readJson(KULLANICI_ONCEKI).ogeler)}`);
// -Denetle: durum değişmediyse dosyaya dokunmaz
const durumDosyasiG4 = readFileSync(KULLANICI_DURUM);
const denetleG4 = modBetigi(['-Denetle', '-Bolum', 'Kullanici']);
if (!/^TAMAM kullanici denetle: 0 degisti$/m.test(denetleG4)) fail(`-Denetle beklenmedik: ${denetleG4}`);
if (!readFileSync(KULLANICI_DURUM).equals(durumDosyasiG4)) fail('-Denetle durum değişmediği hâlde durum dosyasını yeniden yazdı');
// -GeriAl: hoparlör de geri alınır, saklanan silinir; geri alınmış öğe sonra denetlenmez
modBetigi(['-GeriAl', '-Bolum', 'Kullanici']);
const geriG4 = readJson(KULLANICI_DURUM);
if (geriG4?.islem !== 'geri-al' || geriG4.ogeler?.hoparlor?.durum !== 'kapali') fail(`hoparlör geri alınamadı: ${JSON.stringify(geriG4?.ogeler?.hoparlor)}`);
if (existsSync(KULLANICI_ONCEKI)) fail('hoparlör geri alındıktan sonra önceki değerler kaldı');
const geriDosyasiG4 = readFileSync(KULLANICI_DURUM);
const denetleGeri = modBetigi(['-Denetle', '-Bolum', 'Kullanici']);
if (!/^TAMAM kullanici denetle: denetlenecek oge yok$/m.test(denetleGeri) || !readFileSync(KULLANICI_DURUM).equals(geriDosyasiG4)) fail(`geri almadan sonra -Denetle bir şey yaptı: ${denetleGeri}`);
dokumAyni(dokumG4, ps('bilgisayar-dokum'), 'hoparlör geri alındıktan sonra');
console.log('  -Uygula, -Denetle (dosya bayt bayt aynı), -GeriAl ve geri almadan sonraki -Denetle temiz');

// ─── F. Kaldırma; kurulum dosyası ve siteden kurulum aynı programı kurar ────

step('F1. Kafedeki kaldırıcı (önceki sürümün Kaldir.exe\'si) iz bırakmaz; veriler kalır');
kaldir();
// Önceki sürümün kaldırıcısı oturumdaki süreçlere dokunmaz (bu sürümünkü kapatır, F2)
ps('kapat');
ps('bekci-kapat');
checkUninstalled('önceki sürümün kaldırıcısı');

step('F1b. Kurulumların dili: boş bilgisayarda Windows, kasanın kaydı varsa onun dili; okunamazsa Türkçe (kilit tutulurken: hiçbir şey kurulmaz)');
// İki kurulum da kilidi görünce iletisini gösterip çıkar: dil seçimi gerçek Windows'ta, kurulum yapmadan görünür. CI
// Windows'unun dili İngilizce. Program klasörü F1'de kalktı; veri klasörü duruyor (boş bilgisayar için kenara alınır)
{
  const birak = await kilitTut();
  // Virüs taraması klasörü bir an tutabilir: taşıma yeniden denenir
  const tasi = (a, b) =>
    until(
      `${a} taşınamadı`,
      () => {
        try {
          renameSync(a, b);
          return true;
        } catch {
          return null;
        }
      },
      30_000,
      1000,
    );
  const KENAR = `${HOME}-f1b`;
  const kurucuF1b = join(KANAL, 'AsilPOS-Kur.cmd');
  const TR_ILETI = /Bu bilgisayarda başka bir AsilPOS kurulumu sürüyor/;
  const EN_ILETI = /Another AsilPOS setup is running on this computer/;
  try {
    for (const [ad, hazirla, ileti] of [
      ['boş bilgisayar, İngilizce Windows', () => tasi(HOME, KENAR), EN_ILETI],
      ['kasanın verisi var, dil kaydı yok', () => tasi(KENAR, HOME), TR_ILETI],
      ['dil kaydı İngilizce', () => profilYaz(PROFIL_EN), EN_ILETI],
      ['dil kaydı yarım', () => profilYaz(PROFIL_EN.slice(0, 20)), TR_ILETI],
      ['dil kaydı boş', () => profilYaz(''), TR_ILETI],
      ['dil alanı olmayan eski kayıt', () => profilYaz('{"seviye":1,"at":"2026-12-01T08:00:00.000Z"}\n'), TR_ILETI],
    ]) {
      await hazirla();
      const exe = await pencereOku(`${ad}: kurulum dosyası`, BU_EXE, [], ileti);
      if (exe.kod !== KOD_KURULUM_SURUYOR) fail(`${ad}: kurulum dosyası ${exe.kod} koduyla bitti, beklenen ${KOD_KURULUM_SURUYOR}`);
      const web = await ciktiOku('cmd.exe', ['/d', '/c', kurucuF1b], { ASILPOS_KUR_KANAL: `http://127.0.0.1:${KANAL_PORT}/guncelleme/`, ASILPOS_KUR_SESSIZ: '1' });
      if (web.kod !== 1 || !ileti.test(web.cikti)) fail(`${ad}: siteden kurulum ${web.kod} koduyla bitti, ileti: ${web.cikti}`);
      if (existsSync(INSTALL)) fail(`${ad}: kilit tutulurken kurulum klasörü oluştu`);
      console.log(`  ${ad}: ${exe.metin}`);
    }
  } finally {
    if (existsSync(KENAR)) renameSync(KENAR, HOME);
    profilYaz(null);
    await birak();
  }
}

step(`F2. Bu derlemenin kurulum dosyası (derleme ${BU_DERLEME})`);
// Kanal ve otomatik güncelleme kapalı: karşılaştırma sürerken başka sürüm kurulmasın
setEnv(['ASILPOS_GUNCELLEME_KANAL', 'ASILPOS_GUNCELLEME'], ['ASILPOS_GUNCELLEME=kapali']);
// Kasa bilgisayarı modu: kurulumdan önceki değerler (temiz kurulum modu açar; iki kaldırıcı ve "Eski hâline döndür" buna döndürür)
const dokumF2 = ps('bilgisayar-dokum');
dokumAyni(dokumG, dokumF2, 'kaldırmadan sonra');
const isaretF1 = isaretSatirlari();
kur(BU_EXE);
await until(
  `derleme ${BU_DERLEME} açılmadı`,
  async () => {
    const h = await health();
    return h?.build === BU_DERLEME ? h : null;
  },
  180_000,
);
await until('kısayollar yenilenmedi', () => (marker()?.build === BU_DERLEME && marker()?.ok === true ? marker() : null), 120_000);
checkLinks(ps('kisayollar'), 'kurulum dosyası');
if (existsSync(join(INSTALL, 'kurulum.gecici'))) fail('kurulum.gecici kaldı');
// Kurulumun güncelleme isteği bekçiye ulaştı (biçimi ve anı geçerli); otomatik güncelleme kapalı olduğu için yok sayıldı
await until('kurulumun güncelleme isteği bekçiye ulaşmadı', () => (!existsSync(ISTEK) && sunucuGunlugu().includes('kurulumun güncelleme isteği yok sayıldı') ? true : null), 60_000);
console.log('  kurulumun güncelleme isteği bekçiye ulaştı (otomatik güncelleme kapalı: yok sayıldı)');
step('F2a. Kısayolları Windows kısa süre bellekte tutarken: yenisi yazılır, eski adlısı silinir, geçici kopya kalmaz (28 Ara 2026: bir kez böyle düştü)');
const MASAUSTU = join(process.env.PUBLIC || 'C:\\Users\\Public', 'Desktop');
const geciciler = () => [MENU, MASAUSTU, join(dirname(MENU), 'StartUp')].flatMap((d) => readdirSync(d).filter((f) => f.startsWith('~asilpos-')).map((f) => join(d, f)));
if (geciciler().length) fail(`F2a'dan önce geçici kısayol kalmış: ${geciciler().join(', ')}`);
// Masaüstünde eski adlı kısayol ve elektrik kesilince kalmış bir geçici kopya
const eskiAdli = join(MASAUSTU, 'LafPOS Kasa.lnk'); // eski-ad: kısayolun eski adı
copyFileSync(KASA_KISAYOLU, eskiAdli);
const kalinti = join(MASAUSTU, '~asilpos-00000000000000000000000000000000.lnk');
copyFileSync(KASA_KISAYOLU, kalinti);
execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `(Get-Item -LiteralPath '${kalinti}').CreationTimeUtc = [DateTime]::UtcNow.AddHours(-1)`], { stdio: 'inherit' });
// Yenisi bellekte tutulur (üzerine yazılamaz). Eski adlısı silmeye izin vermeden açık tutulur, daha uzun: yenisi yazılıp
// sıra silmeye gelince de açık olsun (yalnız bellekte tutulan dosyayı bu Windows bekletmeden siliyor, deneme bir şey göstermezdi)
const tutulan = [[KASA_KISAYOLU, 8000, 'esle'], [eskiAdli, 14_000, 'tut']].map(([yol, ms, islem], i) => {
  const eslendi = join(tmpdir(), `asilpos-eslendi-${process.pid}-${i}.txt`);
  const surec = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', join(HERE, 'ci-windows.ps1'), '-Islem', islem, '-Kisayol', yol, '-Dosya', eslendi, '-Surec', String(ms)], { stdio: 'inherit' });
  return { yol, ms, eslendi, surec };
});
await until('kısayollar bellekte tutulamadı', () => (tutulan.every((t) => existsSync(t.eslendi)) ? true : null), 60_000, 250);
const tEsle = Date.now();
const esliyken = spawnSync(join(INSTALL, 'node', 'node.exe'), [join(INSTALL, 'app', 'kurulum-yenile.mjs'), 'kisayollar', '--gruplar', 'masaustu,baslangic'], { encoding: 'utf8', timeout: 90_000 });
const tBitti = Date.now();
const esliykenSn = Math.round((tBitti - tEsle) / 100) / 10;
if (esliyken.status !== 0) fail(`kısayol kısa süre tutulunca kısayollar yazılamadı (${esliykenSn} sn): ${esliyken.stdout} ${esliyken.stderr}`);
// Yazma, tutulurken başladı mı: kopya kısayolun yazıldığı anı taşır (başlamadıysa deneme bir şey göstermez)
const { ms: tutulanMs, eslendi: tutulanAn } = tutulan[0];
if (statSync(KASA_KISAYOLU).mtimeMs >= statSync(tutulanAn).mtimeMs + tutulanMs) fail('kısayollar ancak tutma bitince yazılmaya başladı: deneme geçersiz');
// Silme gerçekten bekledi mi: komut, eski adlısı bırakılmadan bitemez
const { ms: eskiMs, eslendi: eskiAn } = tutulan[1];
if (tBitti < statSync(eskiAn).mtimeMs + eskiMs) fail(`eski adlı kısayol açıkken komut bitti (${esliykenSn} sn): silme beklemedi`);
await until('kısayolları tutan programlar kapanmadı', () => (tutulan.every((t) => t.surec.exitCode != null) ? true : null), 60_000);
for (const t of tutulan) {
  if (t.surec.exitCode !== 0) fail(`${t.yol} dosyasını tutan program hata verdi (kod ${t.surec.exitCode})`);
  rmSync(t.eslendi, { force: true });
}
checkLinks(ps('kisayollar'), 'kısayol tutulurken');
if (existsSync(eskiAdli)) fail('açık tutulan eski adlı kısayol silinmedi');
if (geciciler().length) fail(`geçici kısayol kaldı: ${geciciler().join(', ')}`);
// Betiğin iletisi günlüğe Türkçe harfleriyle geçer (kasadaki Windows'un konsolu UTF-8 değildir). Hiçbir kısayol yazılmaz
const olmayan = 'C:\\asilpos-yok\\ığüşöçİĞÜŞÖÇ.exe';
const denemeListesi = join(tmpdir(), `asilpos-harf-${process.pid}.json`);
writeFileSync(denemeListesi, JSON.stringify([{ klasor: 'CommonPrograms', ad: 'ığüşöç.lnk', hedef: olmayan }]));
const harfli = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', join(INSTALL, 'app', 'kisayollar.ps1'), '-Liste', denemeListesi, '-Kur'], { encoding: 'utf8', timeout: 60_000, windowsHide: true });
rmSync(denemeListesi, { force: true });
if (harfli.status !== 1 || !harfli.stdout.includes(`HATA 1: hedef yok: ${olmayan}`)) fail(`kısayol betiğinin iletisinde Türkçe harfler bozuk (kod ${harfli.status}): ${harfli.stdout} ${harfli.stderr}`);
console.log(`  kısayollar ${esliykenSn} sn'de yazıldı (kasa kısayolu 8 sn, eski adlısı 14 sn tutuldu); eski adlı ve kalıntı yok`);
step('F2c. Temiz kurulum kasa bilgisayarı modunu açar: işaret alınır, sunucu bekçisi makine bölümünü uygular');
// Program klasörü yoktu (F1): kurulum yeni-kurulum işaretini bıraktı; sunucu açılışta aldı (ayar yoktu, kasanın geçmişi yok)
await until('yeni kurulumun işareti alınmadı', () => (isaretSatirlari() === isaretF1 + 1 && tumSunucuGunlugu().includes('[kasa bilgisayarı] yeni kurulum: mod açık başladı') ? true : null), 60_000);
if (existsSync(join(MOD, 'yeni-kurulum.json'))) fail('yeni kurulum işareti alınınca silinmedi');
const modF2 = await yonetim('GET', '/admin/kasa-bilgisayari');
if (!modF2.acik || !modF2.yeniKurulum || !modF2.degisti) fail(`temiz kurulumdan sonra mod açık değil: ${JSON.stringify(modF2)}`);
await until('sunucu bekçisi makine bölümünü uygulamadı', () => bolumBitti(MOD_DURUM, 'uygula', modF2.degisti, 'guc'), 180_000);
if (ps('guc-plan').guid !== ASILPOS_PLANI) fail('temiz kurulumdan sonra etkin plan AsilPOS Kasa değil');
const isaretF2 = isaretSatirlari();
console.log(`  mod açık başladı (${new Date(modF2.yeniKurulum).toISOString()}); makine bölümü uygulandı`);
const exeDurum = snapshot();
step('F2b. Kurulum dosyası çalışan kurulumun üzerine (elle güncelleme): kasa penceresi açıkken, sunucu çalışırken');
const tF2 = Date.now();
kasaAc();
await waitSayfa(tF2, () => true, 'kasa penceresi açılmadı', 180_000);
const pencereF2 = kasaSurecleri();
kur(BU_EXE);
await until(
  'elle güncellemeden sonra sunucu açılmadı',
  async () => {
    const h = await health();
    return h?.build === BU_DERLEME ? h : null;
  },
  180_000,
);
for (const d of ['kurulum.gecici', 'app.eski', 'node.eski']) if (existsSync(join(INSTALL, d))) fail(`elle güncellemeden sonra ${d} kaldı`);
onarimKalmadi('elle güncellemeden sonra');
if (!readdirSync(join(HOME, 'backups')).some((f) => f.startsWith('lafpos-guncelleme-'))) fail('elle güncelleme veritabanının kopyasını almadı'); // eski-ad: yedeğin adı
if (kasaSurecleri()[0]?.pid !== pencereF2[0]?.pid) console.log('  (kasa penceresi yeniden açıldı)');
checkLinks(ps('kisayollar'), 'elle güncelleme');
console.log('  yan klasörden yer değiştirdi, veritabanı kopyalandı, sunucu açıldı');
// Üstüne kurulum kasa bilgisayarı modu işareti bırakmaz (yalnız ilk kurulum)
await sleep(5000);
if (isaretSatirlari() !== isaretF2) fail('üstüne kurulum yeni kurulum işareti bıraktı');
// Kasa bekçisi (F2b'de açıldı, dakikada bir sorar) kullanıcı bölümünü uygular ve bildirir
await until('kasa bekçisi kullanıcı bölümünü uygulamadı', () => bolumBitti(KULLANICI_DURUM, 'uygula', modF2.degisti, 'duvarKagidi'), 180_000);
await until(
  'kasa bekçisi kullanıcı bölümünü sunucuya bildirmedi',
  async () => ((await yonetim('GET', '/admin/kasa-bilgisayari')).ogeler.find((o) => o.id === 'duvarKagidi')?.durum === 'uygulandi' ? true : null),
  120_000,
);
console.log('  üstüne kurulum işaret bırakmadı; kasa bekçisi kullanıcı bölümünü uyguladı ve bildirdi');
step('F2d. Kasanın dili sonradan gelir (kurulum kodunun yanıtı): kısayollar, açılış penceresi ve kaldırıcı İngilizce; kayıt bozulunca Türkçe');
await dilDegisti('İngilizce kasa', PROFIL_EN, true);
if (!readFileSync(join(INSTALL, 'app', 'README-EN.txt'), 'utf8').includes('WHAT WAS INSTALLED')) fail('kurulum notlarının İngilizcesi okunamadı');
// Kaldırıcının penceresi (onay sayfası) kasanın dilinde; kapatınca hiçbir şey silinmez
const kaldirF2d = await pencereOku('İngilizce kaldırıcı', join(INSTALL, 'Kaldir.exe'), [`_?=${INSTALL}`], /Remove AsilPOS|Uninstall AsilPOS/);
if (/Kaldır|kaldır/.test(kaldirF2d.metin)) fail(`İngilizce kaldırıcıda Türkçe söz: ${kaldirF2d.metin}`);
console.log(`  kaldırıcı: ${kaldirF2d.metin}`);
// Açılış penceresi: kasa penceresi ve bekçi kapalı, adres yanıtsız; pencere önce hazırlanıyor, 20 sn sonra bekliyor der
ps('kapat', ['-Duzgun']);
ps('bekci-kapat');
kasaAc({ ASILPOS_URL: 'http://127.0.0.1:4999/' });
await sleep(8000);
ekran('acilis-penceresi-ingilizce');
await sleep(18_000);
ekran('acilis-penceresi-ingilizce-bekliyor');
ps('bekci-kapat');
if (/acilis penceresi hatasi/.test(kasaGunlugu())) fail(`açılış penceresinde hata:\n${tail(KASA_GUNLUGU, 30)}`);
await dilDegisti('kayıt yarım yazılmış', PROFIL_EN.slice(0, 20), false);
profilYaz(null);
// Kaldırıcı açık kasa penceresini ve bekçiyi kapatsın diye ikisi yeniden açılır
const tF2d = Date.now();
kasaAc();
await waitSayfa(tF2d, () => true, 'dil denemesinden sonra kasa penceresi açılmadı', 180_000);
await until('dil denemesinden sonra bekçi açılmadı', () => (bekciler().length ? true : null), 60_000);

// Bu sürümün kaldırıcısı kasa penceresini ve bekçiyi de kapatır; kasa bilgisayarı modunu önceki hâline döndürür
kaldir();
await sleep(3000);
if (kasaSurecleri().length || bekciler().length) fail(`kaldırıcı kasa penceresini ya da bekçiyi kapatmadı: ${JSON.stringify(ps('surecler'))}`);
checkUninstalled('bu sürümün kaldırıcısı');
dokumAyni(dokumF2, ps('bilgisayar-dokum'), 'kurulum dosyasının kaldırıcısından sonra');
for (const f of [MOD_ONCEKI, KULLANICI_ONCEKI, DUVAR_KAGIDI]) if (existsSync(f)) fail(`kaldırmadan sonra ${f} kaldı`);
console.log('  kaldırıcı kasa bilgisayarı modunu geri aldı: değerler kurulumdan öncekiyle aynı');

step('F3. Siteden kurulum (AsilPOS-Kur.cmd, yerel kanaldan, aynı derleme)');
kanal(BU_DERLEME, null);
const kurucu = join(KANAL, 'AsilPOS-Kur.cmd');
// Kurucu yerel kanaldan indirir: kanal sunucusu bu süreçte çalışır. spawnSync olay döngüsünü durdurur, kanal yanıt
// veremez (27 Kasım koşusu: surum.json 30 sn, uygulama zip'i 15 dk bekleyip düştü); kurucu ayrı süreçte, beklenerek
/** Siteden kurulumu sessiz kipte çalıştırır, bitmesini bekler: `{ status, hata? }` */
function siteden(ekEnv = {}) {
  return new Promise((done) => {
    const child = spawn('cmd.exe', ['/d', '/c', kurucu], {
      stdio: 'inherit',
      env: { ...process.env, ASILPOS_KUR_KANAL: `http://127.0.0.1:${KANAL_PORT}/guncelleme/`, ASILPOS_KUR_SESSIZ: '1', ...ekEnv },
    });
    const timer = setTimeout(() => child.kill(), 20 * 60_000);
    child.on('error', (e) => {
      clearTimeout(timer);
      done({ status: null, hata: e.message });
    });
    child.on('exit', (status) => {
      clearTimeout(timer);
      done({ status });
    });
  });
}
const web = await siteden();
if (web.status !== 0) fail(`siteden kurulum ${web.status} koduyla bitti${web.hata ? ` (${web.hata})` : ''}`);
await until(
  `siteden kurulum: derleme ${BU_DERLEME} açılmadı`,
  async () => {
    const h = await health();
    return h?.build === BU_DERLEME ? h : null;
  },
  180_000,
);
await until('siteden kurulum: kısayollar yenilenmedi', () => (marker()?.build === BU_DERLEME && marker()?.ok === true ? marker() : null), 120_000);
checkLinks(ps('kisayollar'), 'siteden kurulum');
// Temiz siteden kurulum da işaret bırakır; ayar (F2'den beri açık) zaten var: sunucu yok sayar
await until('siteden kurulumun yeni kurulum işareti alınmadı', () => (isaretSatirlari() === isaretF2 + 1 ? true : null), 60_000);
if (!tumSunucuGunlugu().includes('[kasa bilgisayarı] yeni kurulum işareti yok sayıldı: ayar zaten var')) fail('siteden kurulumun işareti beklenmedik biçimde işlendi');
const isaretF3 = isaretSatirlari();
const webDurum = snapshot();
compareInstalls(exeDurum, webDurum);
console.log(`  aynı: ${webDurum.kisayollar.length} kısayol, görev (${webDurum.gorev.length} karakter), güvenlik duvarı, Uygulamalar kaydı, ${webDurum.agac.kok.length} kök dosya, ${webDurum.agac.dosyalar.length} program dosyası`);
ekran('siteden-kurulum');

/** Siteden kurulum tamamlandı: çıkış 0, sunucu bu derlemeyle, artık klasör yok, görev açık ve çalışıyor, app\ yenilendi */
async function sitedenTamam(r, label, isaret) {
  if (r.status !== 0) fail(`${label}: kurucu ${r.status} koduyla bitti${r.hata ? ` (${r.hata})` : ''}`);
  await until(`${label}: derleme ${BU_DERLEME} açılmadı`, async () => ((await health())?.build === BU_DERLEME ? true : null), 180_000);
  for (const d of ['kurulum.gecici', 'app.eski', 'node.eski']) if (existsSync(join(INSTALL, d))) fail(`${label}: ${d} kaldı`);
  await gorevCalisiyor(label);
  // Eski sürümün app\ klasörüne konan işaret: yer değiştirme olduysa yeni klasörde yoktur
  if (existsSync(isaret)) fail(`${label}: app\\ yenilenmedi (eski klasördeki işaret duruyor)`);
}
const isaret = join(INSTALL, 'app', 'ci-eski-surum.txt');

step('F4. Siteden kurulum çalışan kasanın üzerine: kasa penceresi açık, sunucu görevle çalışırken');
const tF4 = Date.now();
kasaAc();
await waitSayfa(tF4, () => true, 'kasa penceresi açılmadı', 180_000);
await gorevCalisiyor('siteden kurulumdan önce');
// Kurucu sunucuyu süreçlerinden de bulur (çalıştırılan dosya kurulumun Node'u): görevin SYSTEM süreçleri yönetici
// oturumundan görünmeli, yoksa görev durdurulamadığında kurucu onları bulamazdı
const f4Once = sunucuSurecleri();
if (!f4Once.length) fail('görevin çalıştırdığı sunucu süreçleri kurulum klasörünün Node\'u olarak görünmüyor (Win32_Process ExecutablePath)');
console.log(`  görevin süreçleri: ${f4Once.map((p) => p.pid).join(', ')}`);
writeFileSync(isaret, 'F4');
const yedekF4 = guncellemeYedekleri();
const f4 = await siteden();
await sitedenTamam(f4, 'çalışan kasanın üzerine siteden kurulum', isaret);
if (guncellemeYedekleri() <= yedekF4) fail('çalışan kasanın üzerine siteden kurulum veritabanının kopyasını almadı');
checkLinks(ps('kisayollar'), 'çalışan kasanın üzerine siteden kurulum');
console.log('  sunucu durdu, veritabanı kopyalandı, yer değiştirdi, görev açık ve çalışıyor');
ekran('siteden-kurulum-calisan-kasa');

step('F4b. Sunucu görevin dışında çalışırken: siteden kurulum sunucuyu süreçlerinden bulup durdurur, tamamlanır');
// Sahibin kasasında (28 Kasım) görev sorgusu yanıldı, sunucu durdurulmadan yer değiştirme denendi: sunucunun çalışma
// klasörü app\ olduğu için Windows taşımayı reddetti. Burada görev kapatılır, bekçi görevin dışından açılır; görevi
// kapatmak ve bitirmek sunucuya dokunmaz, kurucu onu kurulum klasöründeki Node süreçlerinden bulmalı
spawnSync('schtasks', ['/Change', '/TN', 'LafPOS Sunucu', '/DISABLE'], { stdio: 'ignore' });
spawnSync('schtasks', ['/End', '/TN', 'LafPOS Sunucu'], { stdio: 'ignore' });
await sleep(3000);
// Görevin bitişi bekçiyi de kapatmadıysa denemenin kendisi kapatır (bekçi önce)
const gorevSonrasi = sunucuSurecleri();
if (gorevSonrasi.length) console.log(`  görev bittikten sonra açık: ${gorevSonrasi.map((p) => `${p.pid} ${p.komut}`).join(' · ')}`);
for (const p of [...gorevSonrasi].sort((a, b) => Number(/bekci\.mjs/.test(b.komut)) - Number(/bekci\.mjs/.test(a.komut)))) {
  spawnSync('taskkill', ['/F', '/PID', String(p.pid)], { stdio: 'ignore' });
}
await until('görevin sunucusu durmadı', () => (sunucuSurecleri().length === 0 ? true : null), 60_000);
const elle = spawn(join(INSTALL, 'node', 'node.exe'), [join(INSTALL, 'app', 'bekci.mjs')], { cwd: INSTALL, detached: true, stdio: 'ignore', windowsHide: true });
elle.unref();
await until('görevin dışından açılan sunucu yanıt vermedi', async () => ((await health())?.build === BU_DERLEME ? true : null), 120_000);
const elleSurecler = sunucuSurecleri();
if (!elleSurecler.some((p) => /bekci\.mjs/.test(p.komut))) fail(`görevin dışından açılan bekçi görünmüyor: ${JSON.stringify(elleSurecler)}`);
console.log(`  görevin dışında: ${elleSurecler.map((p) => p.pid).join(', ')}`);
writeFileSync(isaret, 'F4b');
const f4b = await siteden();
await sitedenTamam(f4b, 'görevin dışında çalışan sunucuyla siteden kurulum', isaret);
const durmayan = sunucuSurecleri().filter((p) => elleSurecler.some((e) => e.pid === p.pid));
if (durmayan.length) fail(`görevin dışından açılan süreçler durdurulmadı: ${JSON.stringify(durmayan)}`);
console.log('  görevin dışındaki bekçi ve sunucu durduruldu, kurulum tamamlandı, sunucu görevle açıldı');

step('F4c. İngilizce kasanın üzerine kurulum dosyası, sonra siteden kurulum: ikisi de tamamlanır, iletiler İngilizce');
// Bu kasanın profili varsayılan: elle yazılan dil kaydını sunucu açılışta siler (kaydın sahibi sunucudur) ve kasa
// kendiliğinden Türkçeye döner. İngilizce şubede sunucu kaydı kendisi yazar (tests/profil-seviyesi.test.ts)
async function kendiDilineDondu(label) {
  await until(`${label}: sunucu açılınca kasa kendi diline dönmedi`, () => (!existsSync(PROFIL) && !existsSync(DIL_DOSYASI) && menuDilinde(false) && marker()?.ok === true ? true : null), 120_000);
  checkLinks(ps('kisayollar'), label);
}
await dilDegisti('kurulum dosyasından önce İngilizce kasa', PROFIL_EN, true);
writeFileSync(isaret, 'F4c');
kur(BU_EXE);
await sitedenTamam({ status: 0 }, 'İngilizce kasanın üzerine kurulum dosyası', isaret);
await kendiDilineDondu('İngilizce kasanın üzerine kurulum dosyası');
await dilDegisti('siteden kurulumdan önce İngilizce kasa', PROFIL_EN, true);
writeFileSync(isaret, 'F4c');
const f4c = await ciktiOku('cmd.exe', ['/d', '/c', kurucu], { ASILPOS_KUR_KANAL: `http://127.0.0.1:${KANAL_PORT}/guncelleme/`, ASILPOS_KUR_SESSIZ: '1' });
await sitedenTamam({ status: f4c.kod }, 'İngilizce kasanın üzerine siteden kurulum', isaret);
if (!f4c.cikti.includes('is installed and running.') || /[çğıöşüÇĞİÖŞÜ]/.test(f4c.cikti)) fail(`siteden kurulumun iletileri İngilizce değil: ${f4c.cikti}`);
await kendiDilineDondu('İngilizce kasanın üzerine siteden kurulum');

step('F5. Program klasörü başka bir programda açıkken: kurulum yarıda kalır, eski sürüm çalışmayı sürdürür');
// Kurulumun durdurmadığı bir süreç (çalışma klasörü app\) klasörü tutar: yer değiştirme 10 sn denenir, olmaz; yeni
// klasörler kalkar, eski sürüm yerinde kalır, görev yeniden açılır. Süreç kapanınca kurulum tamamlanır
writeFileSync(isaret, 'F5');
const tutan = spawn(process.execPath, ['-e', 'setInterval(() => {}, 60000)'], { cwd: join(INSTALL, 'app'), stdio: 'ignore', windowsHide: true });
await sleep(2000);
const f5 = await siteden();
if (f5.status === 0) fail('app\\ klasörü başka bir programda açıkken siteden kurulum başarılı bitti');
console.log(`  kurucu ${f5.status} koduyla bitti (beklenen)`);
await until('yarıda kalan kurulumdan sonra eski sürüm yanıt vermedi', async () => ((await health())?.build === BU_DERLEME ? true : null), 120_000);
if (!existsSync(isaret)) fail('yarıda kalan kurulumdan sonra eski app\\ yerinde değil (işaret yok)');
for (const f of [join(INSTALL, 'app', 'bekci.mjs'), join(INSTALL, 'node', 'node.exe')]) if (!existsSync(f)) fail(`yarıda kalan kurulumdan sonra yok: ${f}`);
for (const d of ['kurulum.gecici', 'app.eski', 'node.eski']) if (existsSync(join(INSTALL, d))) fail(`yarıda kalan kurulumdan sonra ${d} kaldı`);
onarimKalmadi('yarıda kalan kurulumdan sonra');
await gorevCalisiyor('yarıda kalan kurulumdan sonra');
tutan.kill();
await sleep(2000);
const f5b = await siteden();
await sitedenTamam(f5b, 'klasörü tutan program kapandıktan sonra siteden kurulum', isaret);
onarimKalmadi('klasörü tutan program kapandıktan sonra siteden kurulum');
console.log('  yarıda kaldı, eski sürüm ve görev yerinde; program kapanınca kurulum tamamlandı');

step('F5c. Kurulum yer değiştirirken elektrik kesildi: kurulumun onarım görevi eski sürümü geri koyar, sunucu görevini açar, kendini siler');
// Kurulum onarım görevini (KK1) kurar ve sonda siler; bu denemede silmez (ASILPOS_KUR_ONARIM_KALSIN, yalnız sessiz kipte):
// kurulumun gerçek görevi (XML, açılış ve oturum tetikleri, SYSTEM) sorgulanır ve onunla onarılır
writeFileSync(isaret, 'F5c-kurulum');
const f5c = await siteden({ ASILPOS_KUR_ONARIM_KALSIN: '1' });
await sitedenTamam(f5c, 'onarım görevi kalan siteden kurulum', isaret);
const onarimXml = spawnSync('schtasks', ['/Query', '/TN', ONARIM_GOREVI, '/XML'], { encoding: 'utf8' });
if (onarimXml.status !== 0) fail(`kurulum onarım görevini kurmadı (schtasks /Query ${onarimXml.status})`);
// Görev Zamanlayıcı boş tetiği kısa biçimde verir (<BootTrigger />)
for (const parca of ['<BootTrigger', '<LogonTrigger', 'S-1-5-18', 'kurulum-onarim.ps1', '<DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>']) {
  if (!onarimXml.stdout.includes(parca)) fail(`onarım görevinde ${parca} yok:\n${onarimXml.stdout}`);
}
if (!existsSync(ONARIM_BETIGI)) fail('kurulum onarım betiğini yazmadı');
// Kesintinin bıraktığı durum: sunucu görevi kapalı, sunucu durmuş, kurulum.gecici duruyor, app\ ve node\ .eski'ye
// taşınmış, app\'in yerinde yarım kopyalanmış yeni klasör, node\ yok. Açılış tetiği CI'da denenemez: kurulumun görevi
// elle başlatılır (açılışta da SYSTEM olarak çalışır)
spawnSync('schtasks', ['/Change', '/TN', 'LafPOS Sunucu', '/DISABLE'], { stdio: 'ignore' });
spawnSync('schtasks', ['/End', '/TN', 'LafPOS Sunucu'], { stdio: 'ignore' });
await sleep(3000);
for (const p of [...sunucuSurecleri()].sort((a, b) => Number(/bekci\.mjs/.test(b.komut)) - Number(/bekci\.mjs/.test(a.komut)))) {
  spawnSync('taskkill', ['/F', '/PID', String(p.pid)], { stdio: 'ignore' });
}
await until('kesinti denemesi: sunucu durmadı', () => (sunucuSurecleri().length === 0 ? true : null), 60_000);
writeFileSync(isaret, 'F5c');
/** Klasörü taşır; sunucu yeni durdu, Windows bir an tutabilir: 30 sn'ye kadar yeniden denenir */
const tasiF5c = (ad, hedef) =>
  until(
    `kesinti denemesi: ${ad} taşınamadı`,
    () => {
      try {
        renameSync(join(INSTALL, ad), join(INSTALL, hedef));
        return true;
      } catch {
        return null;
      }
    },
    30_000,
    1000,
  );
await tasiF5c('app', 'app.eski');
await tasiF5c('node', 'node.eski');
mkdirSync(join(INSTALL, 'app'));
writeFileSync(join(INSTALL, 'app', 'yarim-kopya.txt'), 'F5c');
mkdirSync(join(INSTALL, 'kurulum.gecici', 'node'), { recursive: true });
const rOnarim = spawnSync('schtasks', ['/Run', '/TN', ONARIM_GOREVI], { stdio: 'inherit' });
if (rOnarim.status !== 0) fail(`onarım görevi başlatılamadı (kod ${rOnarim.status})`);
const onarimGunlugu = () => tail(join(HOME, 'kurulum-onarim.log'), 40);
await until('onarım görevi kendini ve betiği silmedi', () => (!onarimGoreviVar() && !existsSync(ONARIM_BETIGI) ? true : null), 120_000);
await until('onarımdan sonra sunucu açılmadı', async () => ((await health())?.build === BU_DERLEME ? true : null), 180_000);
if (!existsSync(isaret)) fail(`onarımdan sonra eski app\\ yerinde değil (işaret yok)\n${onarimGunlugu()}`);
for (const f of [join(INSTALL, 'app', 'bekci.mjs'), join(INSTALL, 'node', 'node.exe')]) if (!existsSync(f)) fail(`onarımdan sonra yok: ${f}\n${onarimGunlugu()}`);
for (const d of ['kurulum.gecici', 'app.eski', 'node.eski', 'app.bozuk']) if (existsSync(join(INSTALL, d))) fail(`onarımdan sonra ${d} kaldı\n${onarimGunlugu()}`);
await gorevCalisiyor('onarımdan sonra');
console.log(`  kurulumun onarım görevi (açılış ve oturum tetikli, SYSTEM) eski sürümü geri koydu, görev açık ve çalışıyor, görev kendini sildi\n${onarimGunlugu().replace(/^/gm, '    ')}`);

step('F5d. Başka bir kurulum sürerken ve kasa bu sürümün bilmediği menü kipindeyken sessiz kurulum dosyası kurmadan çıkar');
// Aynı anda tek kurulum (asilpos.nsi .onInit): kilidi başka bir süreç tutarken kurulum dosyası hiçbir şeye dokunmadan
// çıkar. Kilidi burada bir PowerShell süreci tutar (siteden kurulumun aldığı gibi); süreç kapanınca kilit bırakılır
const onceF5d = kurulumOncesi('F5d');
const birakF5d = await kilitTut();
try {
  const kodKilit = kurKod(BU_EXE);
  if (kodKilit !== KOD_KURULUM_SURUYOR) fail(`başka kurulum sürerken sessiz kurulum dosyası ${kodKilit} koduyla bitti, beklenen ${KOD_KURULUM_SURUYOR}`);
  await kurmadi('başka kurulum sürerken kurulum dosyası', onceF5d);
  console.log(`  kilit tutulurken kurulum dosyası ${kodKilit} koduyla çıktı; sunucu ve görev yerinde`);
} finally {
  await birakF5d();
}

// Menünün kaynağı (MO-51a, asilpos.nsi .onInit): kasa bu kurulum dosyasının bilmediği bir kipteyse, ya da bildiği kipte
// ama kayıttaki kip seviyesi dosyanınkinden yüksekse kurulmaz (eski sürüm panelden gelen ürünleri yerel sanardı). Kip
// `site` iken seviyeye bakılmaz. Kaydı sunucu açılışta yazar ve değişmedikçe yeniden yazmaz: deneme için burada
// değiştirilir, sonunda eski hâline döner
const kipOnce = existsSync(MENU_KIPI) ? readFileSync(MENU_KIPI) : null;
const kipYaz = (kayit) => writeFileSync(MENU_KIPI, `${JSON.stringify({ ...kayit, at: new Date().toISOString() })}\n`);
try {
  for (const [ad, kayit] of [
    ['bilinmeyen menü kipi', { kip: 'gelecek-kip', bekleyen: null, seviye: 1 }],
    ['gün kapanınca uygulanacak bilinmeyen kip', { kip: 'site', bekleyen: 'gelecek-kip', seviye: 1 }],
    ['daha yüksek kip seviyesi', { kip: 'panel', bekleyen: null, seviye: 999 }],
  ]) {
    kipYaz(kayit);
    const kodKip = kurKod(BU_EXE);
    if (kodKip !== KOD_MENU_KIPI) fail(`${ad} kayıtlıyken sessiz kurulum dosyası ${kodKip} koduyla bitti, beklenen ${KOD_MENU_KIPI}`);
    await kurmadi(`${ad} kayıtlıyken kurulum dosyası`, onceF5d);
    console.log(`  ${ad}: kurulum dosyası ${kodKip} koduyla çıktı; sunucu ve görev yerinde`);
  }
} finally {
  if (kipOnce) writeFileSync(MENU_KIPI, kipOnce);
  else rmSync(MENU_KIPI, { force: true });
}
rmSync(onceF5d.isaret, { force: true });

step('F6. Gün açıkken sessiz kurulum dosyası ve sessiz siteden kurulum kurmadan çıkar');
// Satış sırasında kurmak sunucuyu bir dakika durdururdu. Gün patron girişiyle açılır (sıfır açılış; kasa zinciri boş)
const gunAc = await fetch(`http://127.0.0.1:${PORT}/api/cash/day/open`, {
  method: 'POST',
  headers: { 'content-type': 'application/json', authorization: `Bearer ${await login()}` },
  body: JSON.stringify({ openingCash: 0 }),
});
if (!gunAc.ok) fail(`gün açılamadı (${gunAc.status} ${await gunAc.text()})`);
const gunDurumu = await (await fetch(`http://127.0.0.1:${PORT}/api/kasa/guncelleme-durumu`)).json();
if (gunDurumu.dayOpen !== true) fail(`gün açık görünmüyor: ${JSON.stringify(gunDurumu)}`);
const onceF6 = kurulumOncesi('F6');
const kodF6 = kurKod(BU_EXE);
if (kodF6 !== KOD_GUN_ACIK) fail(`gün açıkken sessiz kurulum dosyası ${kodF6} koduyla bitti, beklenen ${KOD_GUN_ACIK}`);
await kurmadi('gün açıkken kurulum dosyası', onceF6);
console.log(`  kurulum dosyası ${kodF6} koduyla çıktı; sunucu ve görev yerinde`);
const f6 = await siteden();
if (f6.status !== 0) fail(`gün açıkken sessiz siteden kurulum ${f6.status} koduyla bitti${f6.hata ? ` (${f6.hata})` : ''}`);
await kurmadi('gün açıkken siteden kurulum', onceF6);
console.log('  siteden kurulum kurmadan çıktı; sunucu ve görev yerinde');
if (isaretSatirlari() !== isaretF3) fail('çalışan kasanın üzerine siteden kurulum yeni kurulum işareti bıraktı');

step('F7. Kasa bilgisayarı modu: Yönetim\'de Eski hâline döndür, yeniden aç; siteden kurulumun kaldırıcısı geri alır');
// Mod F2'den beri açık: siteden kurulumlardan sonra sunucu bekçisi yeni derlemede bir kez yeniden uyguladı, kasa bekçisi de
if (!bekciler().length) kasaAc();
await until('makine bölümü yeniden uygulanmadı', () => bolumBitti(MOD_DURUM, 'uygula', null, 'guc'), 180_000);
await until('kullanıcı bölümü yeniden uygulanmadı', () => bolumBitti(KULLANICI_DURUM, 'uygula', null, 'duvarKagidi'), 180_000);
const geri = await yonetim('PUT', '/admin/kasa-bilgisayari', { acik: false });
if (geri.acik !== false) fail(`Eski hâline döndür modu kapatmadı: ${JSON.stringify(geri)}`);
await until('Eski hâline döndür: makine bölümü geri alınmadı', () => bolumBitti(MOD_DURUM, 'geri-al', geri.degisti, 'guc'), 180_000);
await until('Eski hâline döndür: kullanıcı bölümü geri alınmadı', () => bolumBitti(KULLANICI_DURUM, 'geri-al', geri.degisti, 'duvarKagidi'), 180_000);
dokumAyni(dokumF2, ps('bilgisayar-dokum'), 'Yönetim\'den eski hâline döndürdükten sonra');
const denetim = await yonetim('GET', '/admin/audit?limit=50');
if (!denetim.some((a) => a.action === 'ayar.kasa_bilgisayari' && /eski hâline döndürdü/.test(a.message))) fail('Eski hâline döndür denetim kaydına düşmedi');
console.log('  Eski hâline döndür: iki bekçi geri aldı, değerler kurulumdan öncekiyle aynı, denetim kaydında');
const ac = await yonetim('PUT', '/admin/kasa-bilgisayari', { acik: true });
await until('yeniden açılan mod: makine bölümü uygulanmadı', () => bolumBitti(MOD_DURUM, 'uygula', ac.degisti, 'guc'), 180_000);
await until('yeniden açılan mod: kullanıcı bölümü uygulanmadı', () => bolumBitti(KULLANICI_DURUM, 'uygula', ac.degisti, 'duvarKagidi'), 180_000);
if (ac.ogeler.find((o) => o.id === 'hoparlor')?.istenen !== false || readJson(KULLANICI_DURUM)?.ogeler?.hoparlor?.durum !== 'kapali') fail('uyarı sesleri öğesi açılmadan uygulandı (varsayılan kapalı)');

step('F7b. Uyarı sesleri hoparlörde Yönetim\'den açılır: kasa bekçisi uygular, dakikada bir denetler, durumu bildirir');
const hopAc = await yonetim('PUT', '/admin/kasa-bilgisayari', { acik: true, ogeler: { hoparlor: true } });
if (hopAc.ogeler.find((o) => o.id === 'hoparlor')?.istenen !== true) fail(`hoparlör öğesi açılmadı: ${JSON.stringify(hopAc.ogeler)}`);
await until('hoparlör açılınca makine bölümü yeniden uygulanmadı', () => bolumBitti(MOD_DURUM, 'uygula', hopAc.degisti, 'guc'), 180_000);
const hopF7 = await until(
  'kasa bekçisi hoparlör öğesini uygulamadı',
  () => {
    const d = bolumBitti(KULLANICI_DURUM, 'uygula', hopAc.degisti, 'duvarKagidi');
    return d && d.ogeler?.hoparlor?.durum !== 'kapali' ? d.ogeler.hoparlor : null;
  },
  180_000,
);
hoparlorBeklenen(hopF7, 'kasa bekçisi');
const kartF7 = await until(
  'hoparlör durumu sunucuya bildirilmedi',
  async () => {
    const o = (await yonetim('GET', '/admin/kasa-bilgisayari')).ogeler.find((x) => x.id === 'hoparlor');
    return o && o.durum !== 'bekliyor' ? o : null;
  },
  120_000,
);
if (kartF7.durum !== hopF7.durum || (kartF7.durum === 'uygulanamadi' && kartF7.neden !== hopF7.neden)) fail(`kartta hoparlör ${JSON.stringify(kartF7)}, bekçinin durumu ${JSON.stringify(hopF7)}`);
// Bir sonraki turda (dakikada bir) bekçi -Denetle'yi ayrı süreçte çalıştırır: ilk denetim günlüğe bir kez yazılır
await until('kasa bekçisi uyarı seslerini denetlemedi', () => (kasaGunlugu().includes('uyari sesleri: ses cikisi dakikada bir denetleniyor') ? true : null), 150_000);
const hataF7 = kasaGunlugu().split(/\r?\n/).filter((l) => /uyari sesleri: denetim |uyari sesleri denetimi hatasi/.test(l));
if (hataF7.length) fail(`kasa bekçisinin uyarı sesleri denetimi hata verdi:\n${hataF7.join('\n')}`);
console.log(`  kartta ${kartF7.durum}${kartF7.neden ? ` (${kartF7.neden})` : ''}; bekçi dakikada bir denetliyor, hata yok`);
const kaldirici = join(INSTALL, 'LafPOS-Kaldir.ps1'); // eski-ad: siteden kurulumun kaldırıcısı
if (!existsSync(kaldirici)) fail(`siteden kurulumun kaldırıcısı yok: ${kaldirici}`);
// Kaldırıcının sorusu kasanın dilinde; Hayır (H, N) yanıtında hiçbir şey silinmez. Soru çıktıya yazılır, yanıtı deneme verir
for (const [ad, icerik, soru] of [
  ['İngilizce kasa', PROFIL_EN, 'Remove AsilPOS from this computer? The data isn\'t deleted. (Y/N)'],
  ['Türkçe kasa', null, 'AsilPOS bu bilgisayardan kaldırılsın mı? Veriler silinmez. (E/H)'],
]) {
  await dilDegisti(ad, icerik, icerik != null);
  const komut = `[Console]::OutputEncoding = [Text.Encoding]::UTF8; function Read-Host([string]$p) { [Console]::Out.WriteLine($p); 'N' }; & '${kaldirici}'`;
  const r = await ciktiOku('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', komut]);
  if (!r.cikti.includes(soru)) fail(`${ad}: kaldırıcının sorusu beklenmedik: ${r.cikti}`);
  if (!taskExists() || !existsSync(join(INSTALL, 'app', 'bekci.mjs'))) fail(`${ad}: Hayır yanıtına rağmen kaldırıcı sildi`);
}
const rK = spawnSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', kaldirici, '-Sessiz'], { stdio: 'inherit', timeout: 300_000 });
if (rK.status !== 0) fail(`siteden kurulumun kaldırıcısı ${rK.status} koduyla bitti`);
await sleep(3000);
if (taskExists()) fail('siteden kurulumun kaldırıcısı görevi silmedi');
dokumAyni(dokumF2, ps('bilgisayar-dokum'), 'siteden kurulumun kaldırıcısından sonra');
for (const f of [MOD_ONCEKI, KULLANICI_ONCEKI, DUVAR_KAGIDI]) if (existsSync(f)) fail(`siteden kurulumun kaldırıcısından sonra ${f} kaldı`);
console.log('  siteden kurulumun kaldırıcısı modu geri aldı; değerler kurulumdan öncekiyle aynı');

kanalSunucusu.closeAllConnections?.();
kanalSunucusu.close();
await vekil.close();
console.log('\n✓ Gerçek Windows: önceki sürümden güncelleme, ilk açılış yeni sürümle, kasa programı (tek pencere, bekçi, Edge), geri dönüş, eski kurulum dosyasının kurmaması, kaldırma, iki kurulumun eşitliği, çalışan kasada siteden kurulum, gün açıkken kurmama ve kasa bilgisayarı modu (uygula, geri al, iki kaldırıcı) tamam');
process.exit(0);
