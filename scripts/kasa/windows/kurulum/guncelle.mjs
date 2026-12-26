// AsilPOS'un otomatik güncellemesi (Windows kurulumu). Bekçi (bekci.mjs) bunu SYSTEM olarak çalıştırır; ayar ve anahtar
// gerekmez. Güncelleme kanalını Vercel'deki proje (adı ad değişikliğinde kaldı) her main derlemesinde yazar (kanal.mjs).
// Sırayla MANIFEST_URLS'teki surum.json okunur, yalnız HTTPS, başka hosta yönlendirme reddedilir; açılıştan 2 dk sonra, sonra 3 dk'da
// bir (ETag: değişmeyen kanal gövde göndermez). Yeni derleme (`build`, HEAD commit'inin zamanı) varsa uygulama yükünü
// (lafpos-app-<build>.zip) aynı adresten indirir, boyunu ve SHA-256'sını doğrular; Node ya da better-sqlite3 değiştiyse
// onları açık kaynaklarından (nodejs.org, WiseLibs'in GitHub sürümü) indirip manifestteki özetle doğrular.
// Kurulum yalnız açık iş günü yokken (sunucuya bu bilgisayardan sorulur): yük app.yeni'ye açılır, sunucu düzgün durur,
// veritabanının kopyası alınır, app → app.eski ve app.yeni → app olur, yeni sürüm (yeni bekçi ve sunucu) deneme olarak
// açılır; 60 sn içinde /api/health yeni derlemeyi söylemezse eski klasöre dönülür ve o derleme bir daha denenmez.
// Başarıda bekçi 75 koduyla çıkar: zamanlanmış görevin başlatıcısı (baslat.cmd) varsa yeni node.exe'yi yerine koyup
// bekçiyi yeni sürümle yeniden açar. ASILPOS_GUNCELLEME=kapali (ayarlar.env; kurulu kasada eski adla da) kapatır.
// Ad değişikliği (26 Kasım 2026): kanal adresleri, yükün adı (lafpos-app-<build>.zip), veritabanı ve kopyalarının adı
// eski adla kalır (shared/eski-adlar.ts): eski güncelleyiciler ve eski sürüme dönüş onları arar
// Durum veri klasöründe guncelleme\durum.json; sunucu onu Yönetim › Ayarlar ve yedek'te gösterir.
// Menünün kaynağı (MO-51a): kasa menüyü Asil yönetim panelinden alıyorsa (veri klasöründe guncelleme\menu-kipi.json,
// sunucu yazar) o kipi bilmeyen sürüm kurulmaz; kanaldaki derlemenin bildiği kipler surum.json'da `menuKipleri`, kip
// yetenek seviyesi `menuKipSeviyesi` (kayıttakinden düşükse de kurulmaz).
// Şube profili (KP-4, profil seviyesi): profili varsayılan olmayan kasa (veri klasöründe guncelleme\profil.json, sunucu
// yazar) profil seviyesi kayıttakinden düşük sürümü kurmaz ve ona dönmez; derlemenin seviyesi surum.json'da
// `profilSeviyesi` (alan yoksa 0). Dosya yoksa (profil varsayılan) hiçbir şey engellenmez.
// Önceki sürüme bilinçli dönüş (GERİ1): sunucu istek.json'a `donus` yazar (patron ya da yönetici kasada, sahip Uzaktan'dan;
// denetimleri sunucu yapar: shared/surum-donusu.ts). Güncelleyici kanalın surumler.json'undan o derlemeyi bulur, gün kapalı
// ve menü kipi uyumluyken indirip olağan kurulum yolundan (yedek, klasör değişimi, deneme) kurar: "daha eski" denetimi
// yalnız bu bayrakla aşılır. Dönülen sürüm sabittir (guncelleme\sabit.json, sunucu yazar): otomatik güncelleme sabitlenen
// derlemeden yenisini kurmaz, "Şimdi güncelle" de; sabitleme kaldırılınca olağan yola dönülür. "Bu sürümde kalsın" kurulu
// sürümden yeni bir derlemeyi de sabitleyebilir: o zaman kanalın son sürümü değil sabitlenen derleme kurulur (sabitHedefi;
// yükü surumler.json'dan), yalnız gün kapalıyken ("Şimdi güncelle" de gün açıkken kurmaz) ve menü kipi uyumluysa.
// Bağımlılıksız; pakete girer (paket.mjs). Saf yardımcıların ve kurulum akışının testi tests/guncelleme.test.ts ve
// tests/geri-donus.test.ts.
import { execFile, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { entryData, extractZip, readTarGz, readZip } from './arsiv.mjs';

/** `ASILPOS_X`, yoksa kurulu kasanın ayarlar.env'indeki eski adla X */
const posEnv = (vars, ad) => vars?.[`ASILPOS_${ad}`] ?? vars?.[`LAFPOS_${ad}`];

/** Güncelleme kanalı: önce alan adı, o yoksa Vercel'in kendi adresi */
export const MANIFEST_URLS = ['https://lafpos.laffogato.net/guncelleme/surum.json', 'https://lafpos.vercel.app/guncelleme/surum.json'];
const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]']);
/** Adres izinli mi: HTTPS ya da (yalnız bu bilgisayardaki deneme kanalı için) loopback HTTP */
export const allowedUrl = (u) => u.protocol === 'https:' || (u.protocol === 'http:' && LOOPBACK.has(u.hostname));

/**
 * Kanalın adresleri: ayarlar.env'de ASILPOS_GUNCELLEME_KANAL (virgülle) varsa onlar (Windows CI'daki gerçek kurulum
 * denemesi yerel kanalı böyle gösterir; .github/workflows/windows.yml), yoksa sitenin kanalı. Geçersiz adres düşer
 */
export function channelUrls(vars) {
  const list = String(posEnv(vars, 'GUNCELLEME_KANAL') ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter((s) => {
      try {
        return allowedUrl(new URL(s));
      } catch {
        return false;
      }
    });
  return list.length ? list : MANIFEST_URLS;
}
export const FIRST_CHECK_MS = 2 * 60_000;
/**
 * Açılışta sunucuya gün sorma aralığı (KAPANIŞTA-GÜNCELLE, 4 Aralık 2026): gün kapalıysa ilk denetim 2 dakika beklenmez,
 * sunucu yanıt verir vermez yapılır (Marina kasası gün sonundan kısa süre sonra kapatıldığı için hiç güncellenmedi). Gün
 * açıksa ilk denetim bugünkü gibi açılıştan 2 dakika sonra; sunucu 2 dakikada yanıt vermezse de o an denetlenir
 */
export const FIRST_POLL_MS = 5_000;
/**
 * Kanal denetimi 3 dakikada bir (sahip: güncelleme anlığa yakın gelsin, 22 Kas 2026). surum.json Vercel'in statik
 * dosyası: Redis ya da işlev çağrısı harcamaz; günde ~480 küçük istek. Kurulum yine Merkez'in hedefiyle ve gün
 * kapalıyken (ya da kasada "Şimdi güncelle"yle); nabız 5 dakikada bir kalır (Upstash komut sınırı)
 */
export const CHECK_EVERY_MS = 3 * 60_000;
/** Kurulum hazırken gün açıksa sunucuya (yalnız bu bilgisayardan) bu aralıkla yeniden sorulur */
export const DAY_POLL_MS = 5 * 60_000;
/**
 * Gün kapalı ama cihazda banka gün sonu sürüyorsa (en çok 3 dk) bu aralıkla: gün sonu biter bitmez kurulur, kasa
 * kapatılmadan (KAPANIŞTA-GÜNCELLE). Yalnız bu bilgisayardaki sunucuya sorulur
 */
export const EOD_POLL_MS = 15_000;
/** Yeni sürümün açılıp /api/health'te yeni derlemeyi söylemesi için süre */
export const HEALTH_TIMEOUT_MS = 60_000;
/** Bekçinin "beni yeni sürümle yeniden aç" çıkış kodu (baslat.cmd döngüsü) */
export const RESTART_EXIT_CODE = 75;
/** İndirmelerin üst sınırı: bundan büyük yanıt indirilmez */
export const MAX_BYTES = { app: 200 * 2 ** 20, node: 150 * 2 ** 20, sqlite: 50 * 2 ** 20, manifest: 64 * 1024 };
/** Açık kaynakların izinli yönlendirmesi: GitHub sürüm dosyası imzalı bir depolama adresine yönlenir */
export const SQLITE_REDIRECT_HOSTS = ['objects.githubusercontent.com', 'release-assets.githubusercontent.com'];
/** Yük içinde better-sqlite3'ün Windows ikilisi (paket.mjs SQLITE_BINARY ile aynı) */
export const SQLITE_BINARY = 'node_modules/better-sqlite3/build/Release/better_sqlite3.node';
/** Güncellemenin aldığı veritabanı kopyalarından tutulan (kurulum dosyasının kopyaları da aynı adla başlar) */
export const KEEP_UPDATE_BACKUPS = 5;
export const STATES = ['guncel', 'indiriliyor', 'bekliyor', 'kuruluyor', 'geri-dondu', 'hata', 'kapali'];
const SHA_RE = /^[0-9a-f]{64}$/;
const SEMVER_RE = /^\d{1,5}\.\d{1,5}\.\d{1,5}$/;

// ─── Menünün kaynağı ve sürüm uyumu (MO-51a) ─────────────────────────────────
// shared/menu-kipi-uyumu.ts'nin bağımlılıksız kopyası (bekçi TypeScript okumaz); tests/menu-kipi-uyumu.test.ts ikisinin
// aynı karar verdiğini, MENU_KIPLERI'nin shared/panel-menu.ts UYGULANAN_KIPLER'le ve MENU_KIP_SEVIYESI'nin oradaki
// MENU_KIP_SEVIYESI'yle aynı olduğunu denetler.

/**
 * Bu derlemenin uygulayabildiği menü kipleri (shared/panel-menu.ts UYGULANAN_KIPLER: kasanın uyguladığı kipler, panelin
 * isteyebileceği MENU_KIPLERI değil). Kanalın manifestine (`menuKipleri`, kanal.mjs) ve kurulum dosyasına (derle.mjs,
 * asilpos.nsi) buradan yazılır. Kasaya yeni bir kip gelince ikisi birlikte değişir: o kipteki kasa bu listeyi taşımayan
 * sürüme inmez
 */
export const MENU_KIPLERI = ['site', 'karma', 'panel'];
/**
 * Bu derlemenin kip yetenek seviyesi (shared/panel-menu.ts MENU_KIP_SEVIYESI): kipin uygulanışını değiştiren her PR
 * ikisini birlikte artırır, geri alınınca ikisi birlikte düşer. Manifeste `menuKipSeviyesi`, kurulum dosyasına
 * -DMENU_KIP_SEVIYESI olarak yazılır; kip `site` değilken seviyesi kayıttakinden düşük derleme kurulmaz
 */
export const MENU_KIP_SEVIYESI = 1;
const KIP_RE = /^[a-z][a-z0-9-]{0,19}$/;

/** Kasanın kayıtlı ve bekleyen kipinden hedef sürümün bilmesi gerekenler (`site` hariç) */
export function gerekenKipler(kip, bekleyen) {
  const out = [];
  for (const k of [kip, bekleyen]) if (typeof k === 'string' && KIP_RE.test(k) && k !== 'site' && !out.includes(k)) out.push(k);
  return out;
}

/** Kip listesi (manifestin `menuKipleri`): dizi değilse null (alan yok: bu işten önceki derleme); biçimsiz öğe düşer */
export function kipListesi(v) {
  if (!Array.isArray(v)) return null;
  const out = [];
  for (const k of v.slice(0, 10)) if (typeof k === 'string' && KIP_RE.test(k) && !out.includes(k)) out.push(k);
  return out;
}

/** Kip yetenek seviyesi (manifestin `menuKipSeviyesi`, kaydın `seviye`si): pozitif tam sayı değilse 0 */
export function kipSeviyesi(v) {
  return Number.isInteger(v) && v > 0 && v <= 1_000_000 ? v : 0;
}

/**
 * Hedef sürümün bilmediği gereken kipler; `destek` null ise hiçbirini bilmez. Gereken kip varken hedefin seviyesi
 * kasadakinden düşükse hepsi (kipi kasadaki biçimiyle bilmez); kip `site` iken seviyeye bakılmaz
 */
export function bilinmeyenKipler(gereken, destek, gerekenSeviye = 0, hedefSeviye = 0) {
  const g = gereken ?? [];
  if (g.length && kipSeviyesi(hedefSeviye) < kipSeviyesi(gerekenSeviye)) return [...g];
  return g.filter((k) => !(destek ?? []).includes(k));
}

/** Reddedilen inmenin notu (durum.json; kasada ve Merkez'de görünür) */
export function kipEngeliNotu(surum, kipler) {
  const neyi = kipler.every((k) => k === 'karma' || k === 'panel') ? 'menünün Asil yönetim panelinden alınmasını' : `bu kasanın menü kaynağını (${kipler.join(', ')})`;
  return `Yeni sürüm ${surum} kurulmadı: ${neyi} bilmiyor, menü bozulmasın diye bu kasaya kurulmaz. Daha yeni bir sürüm çıkınca kurulur`;
}

/**
 * Veri klasöründeki guncelleme\menu-kipi.json (sunucu yazar: server/lib/surum.ts writeMenuKipi) → gereken kipler ve
 * kasada çalışan sürümün kip seviyesi. Dosya yoksa ya da okunamazsa boş: kip `site` (bugünkü davranış; bu işten önceki
 * sunucu dosyayı yazmaz)
 */
export function readMenuKipi(home) {
  try {
    const k = JSON.parse(readFileSync(join(home, 'guncelleme', 'menu-kipi.json'), 'utf8'));
    return k && typeof k === 'object' ? { kipler: gerekenKipler(k.kip, k.bekleyen), seviye: kipSeviyesi(k.seviye) } : { kipler: [], seviye: 0 };
  } catch {
    return { kipler: [], seviye: 0 };
  }
}

/** Kasanın kaydına (`gereken`: readMenuKipi) göre hedef manifestin bilmediği kipler (boşsa kurulabilir) */
export const kipEngeliOf = (gereken, manifest) => bilinmeyenKipler(gereken?.kipler, manifest?.menuKipleri, gereken?.seviye, manifest?.menuKipSeviyesi);

// ─── Şube profili ve sürüm uyumu (KP-4, profil seviyesi) ─────────────────────
// shared/profil.ts'nin profil seviyesi kurallarının bağımlılıksız kopyası; tests/profil-seviyesi.test.ts ikisinin aynı
// karar verdiğini ve PROFIL_SEVIYESI'nin oradakiyle aynı olduğunu denetler.

/**
 * Bu derlemenin profil yetenek seviyesi (shared/profil.ts PROFIL_SEVIYESI): para, vergi, vergi bildirimi ya da stok
 * davranışını profile bağlayan her PR ikisini birlikte artırır, geri alınınca ikisi birlikte düşer. Manifeste
 * `profilSeviyesi`, kurulum dosyasına -DPROFIL_SEVIYESI olarak yazılır; profili olan kasaya seviyesi kayıttakinden düşük
 * derleme kurulmaz. 14: deneme bitirilirken mağazanın sayımı ve stoğu korunur; bu kuralı taşımayan derlemeye inilmez.
 * 15: fiyatı girilmemiş ürün mağazada fiyatsız satılmaz
 */
export const PROFIL_SEVIYESI = 15;

/** Profil seviyesi (manifestin `profilSeviyesi`, kaydın `seviye`si): pozitif tam sayı değilse 0 */
export function profilSeviyesi(v) {
  return Number.isInteger(v) && v > 0 && v <= 1_000_000 ? v : 0;
}

/** Hedefin seviyesi (alan yoksa 0) kasanın gerektirdiğinden düşükse profili uygulayamaz; gereken 0 iken hiçbir zaman */
export function profilEngeli(gereken, hedef) {
  return profilSeviyesi(hedef) < profilSeviyesi(gereken);
}

/** Profil yüzünden reddedilen inmenin notu (durum.json; kasada ve Merkez'de görünür) */
export function profilEngeliNotu(surum) {
  return `Yeni sürüm ${surum} kurulmadı: şube profilini (ülke, para birimi, vergi) bilmiyor, tutarlar ve vergi yanlış görünmesin diye bu kasaya kurulmaz. Daha yeni bir sürüm çıkınca kurulur`;
}

/**
 * Veri klasöründeki guncelleme\profil.json (sunucu yazar: server/lib/surum.ts writeProfilSeviyesi) → kasanın gerektirdiği
 * profil seviyesi. Dosya yoksa ya da okunamazsa 0: profil varsayılan (bugünkü davranış; bu işten önceki sunucu dosyayı
 * yazmaz), hiçbir şey engellenmez
 */
export function readProfil(home) {
  try {
    const p = JSON.parse(readFileSync(join(home, 'guncelleme', 'profil.json'), 'utf8'));
    return p && typeof p === 'object' ? profilSeviyesi(p.seviye) : 0;
  } catch {
    return 0;
  }
}

/** Kasanın kaydına (`gerekenProfil`: readProfil) göre hedef manifest profili uygulayamıyor mu */
export const profilEngeliOf = (gerekenProfil, manifest) => profilEngeli(gerekenProfil ?? 0, manifest?.profilSeviyesi);

// ─── Sürüm sabitleme ve sürüm listesi (GERİ1) ────────────────────────────────

/** Veri klasöründe guncelleme\sabit.json: sabitlenen derleme (sunucu yazar ve kaldırır; başarısız dönüşte güncelleyici kaldırır) */
export const SABIT_DOSYASI = 'sabit.json';

/** Sabitleme kaydı; yoksa ya da okunamazsa null (sabit değil) */
export function readSabit(home) {
  try {
    const s = JSON.parse(readFileSync(join(home, 'guncelleme', SABIT_DOSYASI), 'utf8'));
    return s && Number.isInteger(s.build) && s.build > 1e9 && Number.isSafeInteger(s.at) ? { build: s.build, surum: typeof s.surum === 'string' ? s.surum : '', at: s.at } : null;
  } catch {
    return null;
  }
}

/** Sabitlemeyi kaldırır (yalnız verilen derlemeninse: arada başka bir sabitleme yazıldıysa ona dokunmaz) */
export function clearSabit(home, build = null) {
  const s = readSabit(home);
  if (!s || (build != null && s.build !== build)) return false;
  rmSync(join(home, 'guncelleme', SABIT_DOSYASI), { force: true });
  return true;
}

/**
 * Kurulacak derleme (saf; GERİ1): sabit yoksa kanalın son sürümü (bugünkü gibi). Sabitlenen derleme kurulandan yeniyse
 * ("Bu sürümde kalsın" daha yeni bir sürümü seçti) o derleme: kanalın son sürümü değilse yükü surumler.json'dan (`liste`).
 * Sabitlenen derleme kurulu ya da eskiyse null: yerinde kalınır (eski sürüme yalnız dönüş iner). Kurulup kurulmayacağına
 * planUpdate karar verir (menü kipi, başarısız derleme); burası yalnız hedefi seçer
 */
export function sabitHedefi({ sabit, installedBuild, manifestBuild }) {
  if (!sabit) return { build: manifestBuild, liste: false };
  if (sabit.build > (installedBuild ?? 0)) return { build: sabit.build, liste: sabit.build !== manifestBuild };
  return null;
}

/** Sabitlenen yeni derleme için okunan listenin bellekte kalma süresi */
export const SURUMLER_BELLEK_MS = 30 * 60_000;
/** Sabitlenen derleme bellekteki listede yoksa liste en geç bu sürede yeniden okunur (o arada yayımlanmış olabilir) */
export const SURUMLER_EKSIK_MS = 5 * 60_000;

/**
 * Bellekteki sürüm listesi kullanılır mı (saf): süresi geçmemiş ve sabitlenen derleme içindeyse evet. Derleme listede
 * yoksa liste o sürüm yayımlanmadan önce okunmuş olabilir: elle istekte ("Şimdi güncelle") ya da sabitleme listeden sonra
 * yazıldıysa hemen, yoksa en geç 5 dakikada bir yeniden okunur. Gerçekten listede olmayan derleme her denetimde indirtmez
 */
export function surumlerBellektenMi({ bellek, build, simdi, elle = false, sabitAt = null }) {
  if (!bellek || simdi - bellek.at >= SURUMLER_BELLEK_MS) return false;
  if (bellek.liste.has(build)) return true;
  if (elle) return false;
  if (sabitAt != null && sabitAt >= bellek.at) return false;
  return simdi - bellek.at < SURUMLER_EKSIK_MS;
}

/** Kanalın sürüm listesi manifestle aynı klasörde */
export const surumlerUrlOf = (manifestUrl) => new URL('surumler.json', manifestUrl).href;

/** surumler.json → derleme numarasına göre doğrulanmış manifestler (yük aynı klasörde); bozuk kayıt düşer */
export function parseSurumler(json, listUrl) {
  const out = new Map();
  if (!json || typeof json !== 'object' || json.v !== 1 || !Array.isArray(json.surumler)) throw new Error('surumler.json anlaşılamadı');
  for (const m of json.surumler.slice(0, 20)) {
    try {
      const p = parseManifest(m, listUrl);
      if (!out.has(p.build)) out.set(p.build, p);
    } catch {
      /* bozuk kayıt listeye girmez */
    }
  }
  return out;
}

// ─── Ayar ve manifest ────────────────────────────────────────────────────────

/** ayarlar.env'deki ASILPOS_GUNCELLEME: "kapali" (kapalı, off, hayir, 0, false) değilse otomatik */
export function updateMode(vars) {
  const raw = String(posEnv(vars, 'GUNCELLEME') ?? '')
    .trim()
    .toLocaleLowerCase('tr');
  return ['kapali', 'kapalı', 'kapat', 'off', 'hayir', 'hayır', 'no', 'false', '0'].includes(raw) ? 'kapali' : 'otomatik';
}

/** Yükün adı: eski güncelleyiciler `lafpos-app-<build>.zip`'ten başkasını reddeder; bu sürüm ileride yeni adı da kabul eder */
export const appZipName = (build) => `lafpos-app-${build}.zip`;
const yeniZipAdi = (build) => `asilpos-app-${build}.zip`;
export const nodeZipUrl = (v) => `https://nodejs.org/dist/v${v}/node-v${v}-win-x64.zip`;
export const sqliteTarUrl = (v, abi) => `https://github.com/WiseLibs/better-sqlite3/releases/download/v${v}/better-sqlite3-v${v}-node-v${abi}-win32-x64.tar.gz`;

/**
 * surum.json → doğrulanmış güncelleme. Uygulama yükünün adresi manifestin adresinden kurulur (aynı host); Node ve
 * better-sqlite3'ün adresleri sabit kalıptan (manifest yalnız sürüm ve özet verir). Anlaşılmayan alan hata
 */
export function parseManifest(json, manifestUrl) {
  const m = json && typeof json === 'object' ? json : null;
  if (!m || m.v !== 1) throw new Error('surum.json anlaşılamadı (v)');
  const build = m.build;
  if (!Number.isInteger(build) || build < 1e9 || build > 1e11) throw new Error('surum.json: derleme numarası anlaşılamadı');
  if (typeof m.version !== 'string' || !SEMVER_RE.test(m.version)) throw new Error('surum.json: sürüm anlaşılamadı');
  const app = m.app ?? {};
  if (app.file !== appZipName(build) && app.file !== yeniZipAdi(build)) throw new Error('surum.json: uygulama yükünün adı beklenmedik');
  if (!SHA_RE.test(String(app.sha256))) throw new Error('surum.json: uygulama yükünün özeti anlaşılamadı');
  if (!Number.isInteger(app.size) || app.size <= 0 || app.size > MAX_BYTES.app) throw new Error('surum.json: uygulama yükünün boyu anlaşılamadı');
  const node = m.node ?? {};
  if (!SEMVER_RE.test(String(node.version)) || !/^\d{2,4}$/.test(String(node.abi)) || !SHA_RE.test(String(node.sha256))) throw new Error('surum.json: Node bilgisi anlaşılamadı');
  const sqlite = m.sqlite ?? {};
  if (!SEMVER_RE.test(String(sqlite.version)) || !SHA_RE.test(String(sqlite.sha256))) throw new Error('surum.json: better-sqlite3 bilgisi anlaşılamadı');
  const base = new URL(manifestUrl);
  const url = new URL(app.file, base);
  if (url.origin !== base.origin) throw new Error('surum.json: uygulama yükü başka adreste');
  return {
    build,
    version: m.version,
    commit: typeof m.commit === 'string' ? m.commit.slice(0, 40) : '',
    // Derlemenin bildiği menü kipleri; alan yoksa null (bu işten önceki derleme: menüsü panelden gelen kasaya kurulmaz)
    menuKipleri: kipListesi(m.menuKipleri),
    // Kip yetenek seviyesi; alan yoksa 0 (kip `site` değilken seviyesi kayıttakinden düşük derleme kurulmaz)
    menuKipSeviyesi: kipSeviyesi(m.menuKipSeviyesi),
    // Profil yetenek seviyesi; alan yoksa 0 (profili varsayılan olmayan kasaya seviyesi kayıttakinden düşük derleme kurulmaz)
    profilSeviyesi: profilSeviyesi(m.profilSeviyesi),
    app: { file: app.file, url: url.href, sha256: app.sha256, size: app.size },
    node: { version: node.version, abi: String(node.abi), sha256: node.sha256, url: nodeZipUrl(node.version) },
    sqlite: { version: sqlite.version, sha256: sqlite.sha256, url: sqliteTarUrl(sqlite.version, node.abi) },
  };
}

/** Yönlendirmeye izin var mı: yalnız HTTPS; aynı host ya da açıkça izin verilen depolama hostu */
export function redirectAllowed(from, to, extraHosts = []) {
  let a;
  let b;
  try {
    a = new URL(from);
    b = new URL(to, from);
  } catch {
    return false;
  }
  return b.protocol === 'https:' && (b.host === a.host || extraHosts.includes(b.host));
}

/** app\package.json → kurulu sürüm; okunamazsa derleme 0 (her derleme yenidir) */
export function readInstalled(appDir) {
  try {
    const p = JSON.parse(readFileSync(join(appDir, 'package.json'), 'utf8'));
    return {
      version: typeof p.version === 'string' ? p.version : '',
      build: Number.isInteger(p.build) ? p.build : 0,
      sqlite: typeof p.sqlite === 'string' ? p.sqlite : '',
      nodeAbi: p.nodeAbi != null ? String(p.nodeAbi) : '',
    };
  } catch {
    return { version: '', build: 0, sqlite: '', nodeAbi: '' };
  }
}

/**
 * Ne kurulacak (saf): manifestteki derleme kurulandan yeni değilse ya da daha önce denenip geri dönüldüyse hiçbir şey.
 * Kasanın menü kipini (`gereken`: readMenuKipi; {kipler, seviye}) bilmeyen ya da seviyesi kasadakinden düşük derleme de
 * kurulmaz (MO-51a; kip `site` iken gereken kip yok). Şube profilini uygulayamayan da (`profil`: readProfil, kasanın
 * gerektirdiği profil seviyesi; profil varsayılanken 0, hiçbir şey engellenmez).
 * Node, çalışan Node'dan farklıysa değişir; better-sqlite3 sürümü ya da Node ABI'si değişince yerel modül de
 */
export function planUpdate({ installed, nodeVersion, manifest, failed = [], cap = Infinity, gereken = null, profil = 0 }) {
  if (!manifest || manifest.build <= installed.build || failed.includes(manifest.build) || manifest.build > cap) return null;
  if (kipEngeliOf(gereken, manifest).length || profilEngeliOf(profil, manifest)) return null;
  return {
    build: manifest.build,
    version: manifest.version,
    node: manifest.node.version !== nodeVersion,
    sqlite: manifest.sqlite.version !== installed.sqlite || manifest.node.abi !== installed.nodeAbi,
  };
}

/**
 * Merkez'in sınırı (saf): kurulacak en yeni derleme. Sunucu Merkez açık derse izin gönderilen derlemeye bağlıdır:
 * kurulu derlemeden yeni hedef gönderildiyse en çok o kurulur (sonradan main'e giren, gönderilmemiş derleme kendiliğinden
 * kurulmaz). Kanal ilerlerse indirilmiş yük tutulur (check); yük yoksa kasa bekler, panel "gönderilmedi" gösterir.
 * Hedef yoksa ya da kurulu derlemeden yeni değilse yerinde kalınır. Merkez kapalıysa sınır yok (kanalın son sürümü).
 * Sunucuya ulaşılamazsa son bilinen karar geçerli. `merkez`: durum.json'a yazılacak son karar
 */
const allowed = (hedef, installedBuild) => (hedef != null && hedef > (installedBuild ?? 0) ? hedef : (installedBuild ?? 0));
export function merkezCap({ server, last, installedBuild }) {
  const m = server?.merkez;
  if (m && typeof m.enabled === 'boolean') {
    const hedef = Number.isInteger(m.hedef) ? m.hedef : null;
    if (!m.enabled) return { cap: Infinity, merkez: { acik: false, hedef: null } };
    return { cap: allowed(hedef, installedBuild), merkez: { acik: true, hedef } };
  }
  if (last?.acik) return { cap: allowed(Number.isInteger(last.hedef) ? last.hedef : null, installedBuild), merkez: last };
  return { cap: Infinity, merkez: last ?? null };
}

/** "Şimdi güncelle"de satış/ödeme bitsin diye bekleme: 5 sn'de bir sorulur, en çok 15 dakika */
export const BUSY_POLL_MS = 5_000;
export const BUSY_WAIT_MAX_MS = 15 * 60_000;

/**
 * Kurulum için an uygun mu (saf): yalnız sunucu "açık gün yok" derse. Gün kapalı ama cihazda banka gün sonu sürüyorsa
 * (`eod`: gün kapanınca arka planda başlar, en çok 3 dk) sonraki soruya kalır: kurulum sunucuyu durdurursa gün sonunun
 * sonucu belirsiz kalır, kâğıdı basılmaz (inceleme, 23 Kas 2026). Gün kapalıyken sunucunun öbür meşguliyeti (`mesgul`)
 * beklenmez: yazarkasada bekleyen sepet gün kapalıyken de kalabilir (gün sonunu yalnız kasanın açık adisyonu tutar,
 * site siparişinin sepeti tutmaz) ve biri çözene dek sürer; bekleme gün sonuyla sınırlı kalır
 */
export function installDecision(dayOpen, eod = false) {
  if (dayOpen === false) return eod === true ? 'gun-sonu' : 'kur';
  return dayOpen === true ? 'gun-acik' : 'bilinmiyor';
}

/** Zip'teki kayıt → app.yeni'deki yeri. Yerel modül yükte olmamalı (eskisinden ya da indirilenden gelir) */
export function appEntry(name) {
  if (name === SQLITE_BINARY) throw new Error('Uygulama yükünde better-sqlite3 ikilisi olmamalı');
  return name;
}

const pad = (n) => String(n).padStart(2, '0');
/** Güncellemenin aldığı veritabanı kopyasının adı (yerel saat; kurulum dosyasının kopyalarıyla aynı önek) */
export function backupName(build, at) {
  const d = new Date(at);
  return `lafpos-guncelleme-${build}-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}.db`;
}

/** Tutulacak sayıdan fazla güncelleme kopyası: en eskiler (ada göre değil, verilen zamana göre) */
export function oldUpdateBackups(files, keep = KEEP_UPDATE_BACKUPS) {
  const dbs = files.filter((f) => /^lafpos-guncelleme-.*\.db$/.test(f.name)).sort((a, b) => b.at - a.at);
  return dbs.slice(keep).flatMap((f) => [f.name, `${f.name}-wal`]);
}

/** İndirme klasöründe artık gerekmeyenler: yarım indirmeler ve kurulmuş ya da eskimiş derlemelerin yükü */
export function staleDownloads(names, keepBuild) {
  return names.filter((n) => {
    if (n.endsWith('.part')) return true;
    const m = /^(?:lafpos-app-|asilpos-app-)(\d+)\.zip$/.exec(n);
    return !!m && Number(m[1]) !== keepBuild;
  });
}

// ─── Durum ───────────────────────────────────────────────────────────────────

const iso = (ms) => new Date(ms).toISOString();
const BASE = { durum: 'guncel', mesaj: '', kurulu: null, yeni: null, sonKontrol: null, sonBasariliKontrol: null, sonHata: null, sonKurulum: null, sonIstek: null, basarisiz: [], merkez: null, kurulumUyari: null, donus: null };
const label = (x) => (x ? `${x.surum} (${x.build})` : '');

/**
 * durum.json'un bir sonraki hâli (saf). Olaylar: acilis {kurulu, mode, now} · kontrol {plan, manifest, now} ·
 * kontrol-hata {mesaj, now} · indiriliyor {yeni} · hazir {yeni} · gun-acik · kuruluyor {yeni, now} ·
 * kuruldu {kurulu, now} · geri-dondu {yeni, neden, now} · hata {mesaj, now} · mod {mode} · istek {simdi, now} ·
 * kip-engeli {yeni, kipler} (indirilen sürüm kasanın menü kipini bilmiyor; kontrol'de de `kipEngeli`) ·
 * profil-engeli {yeni} (indirilen sürüm kasanın şube profilini uygulayamıyor; kontrol'de de `profilEngeli`) ·
 * kurulum {uyari} (kök dosyalar ya da kısayollar yenilenemedi: kurulum-yenile.mjs; null: sorun yok) ·
 * donus {hedef, now} (önceki sürüme dönüş başladı) · donus-red {mesaj, now, hedef?, mesgul?} (dönülmedi; kurulu sürüm
 * çalışıyor; `mesgul`: dönüş hiç başlamadı, iz `hedef`le yazılır). `kuruldu` ve
 * `geri-dondu` dönüşte `donus: true` taşır; `kontrol` sabitlemede `sabit` ({build, surum}).
 * `donus` alanı son dönüşün izi: {build, surum, at, durum: suruyor | tamam | basarisiz | reddedildi, mesaj}
 */
export function nextStatus(prev, ev) {
  const p = { ...BASE, ...(prev && typeof prev === 'object' ? prev : {}) };
  if (!Array.isArray(p.basarisiz)) p.basarisiz = [];
  switch (ev.type) {
    case 'acilis': {
      const base = { ...p, kurulu: ev.kurulu, sonHata: null };
      if (p.durum === 'kuruluyor' && p.yeni) {
        if (ev.kurulu?.build === p.yeni.build) return { ...base, durum: 'guncel', yeni: null, sonKurulum: iso(ev.now), mesaj: 'Güncellendi' };
        return { ...base, durum: 'hata', yeni: null, mesaj: 'Kurulum yarıda kaldı (bilgisayar kapanmış olabilir); eski sürüm çalışıyor, yeniden denenecek' };
      }
      if (ev.mode === 'kapali') return { ...base, durum: 'kapali', mesaj: 'Otomatik güncelleme kapalı (ayarlar.env: ASILPOS_GUNCELLEME=kapali)' };
      // Elle (kurulum dosyasıyla) daha yeni bir sürüm kurulduysa bekleyen yeni sürüm artık eskidir
      if (p.yeni && ev.kurulu && p.yeni.build <= ev.kurulu.build) return { ...base, durum: 'guncel', yeni: null, mesaj: 'Güncel' };
      if (p.durum === 'kapali' || p.durum === 'indiriliyor' || p.durum === 'kuruluyor' || !prev) return { ...base, durum: 'guncel', yeni: null, mesaj: 'Yeni sürüm birkaç dakika içinde denetlenecek' };
      return base;
    }
    case 'mesgul':
      // "Şimdi güncelle" istendi ama kasada satış ya da ödeme sürüyor: bitince kurulur
      return p.yeni ? { ...p, durum: 'bekliyor', mesaj: `${p.yeni.surum} hazır; satış ya da ödeme bitince hemen kurulacak` } : p;
    case 'istek':
      // Yönetim › Ayarlar ve yedek › "Şimdi güncelle": güncelleyici isteği aldı, kanala bakıyor
      return { ...p, sonIstek: iso(ev.now), mesaj: ev.simdi ? 'Yeni sürüm denetleniyor; varsa hemen kurulacak' : 'Yeni sürüm denetleniyor' };
    case 'mod':
      if (ev.mode === 'kapali') return { ...p, durum: 'kapali', mesaj: 'Otomatik güncelleme kapalı (ayarlar.env: ASILPOS_GUNCELLEME=kapali)' };
      return p.durum === 'kapali' ? { ...p, durum: 'guncel', mesaj: 'Otomatik güncelleme açıldı; yeni sürüm birkaç dakika içinde denetlenecek' } : p;
    case 'kontrol': {
      const base = { ...p, sonKontrol: iso(ev.now), sonBasariliKontrol: iso(ev.now), sonHata: null, merkez: ev.merkez ?? p.merkez };
      if (ev.plan) return base;
      // Seçilen (sabitlenen) yeni sürüm kanalın listesinde artık yok: kurulamaz
      if (ev.sabit && ev.sabitYok) {
        return { ...base, durum: 'guncel', yeni: null, mesaj: `Seçilen sürüm ${ev.sabit.surum || ev.sabit.build} güncelleme kanalının listesinde artık yok (son 10 sürüm tutulur); kurulamıyor. Sabitlemeyi kaldırın ya da başka bir sürüm seçin` };
      }
      // Sürüm sabit (GERİ1): kanaldaki daha yeni sürüm sabitleme kaldırılınca kurulur
      if (ev.sabit && ev.manifest && ev.manifest.build > ev.sabit.build && ev.manifest.build > (p.kurulu?.build ?? 0)) {
        return { ...base, durum: 'guncel', yeni: null, mesaj: `Sabit sürüm: ${ev.sabit.surum || ev.sabit.build}; yeni sürüm ${label({ surum: ev.manifest.version, build: ev.manifest.build })} sabitleme kaldırılınca kurulur` };
      }
      // Kanaldaki yeni sürüm kasanın menü kipini bilmiyor (MO-51a): kurulmaz, Merkez'in tutmasından önce söylenir
      if (ev.manifest && Array.isArray(ev.kipEngeli) && ev.kipEngeli.length) {
        return { ...base, durum: 'guncel', yeni: null, mesaj: kipEngeliNotu(label({ surum: ev.manifest.version, build: ev.manifest.build }), ev.kipEngeli) };
      }
      // Kanaldaki yeni sürüm kasanın şube profilini uygulayamıyor (KP-4): kurulmaz
      if (ev.manifest && ev.profilEngeli === true) {
        return { ...base, durum: 'guncel', yeni: null, mesaj: profilEngeliNotu(label({ surum: ev.manifest.version, build: ev.manifest.build })) };
      }
      // Kanalda yeni sürüm var ama Merkez bu dükkâna henüz göndermedi
      if (ev.held && ev.manifest && ev.kanalIlerledi) {
        return { ...base, durum: 'guncel', yeni: null, mesaj: `Gönderilen derleme (${ev.gonderilen}) kanalda yok, kanal ${label({ surum: ev.manifest.version, build: ev.manifest.build })} sürümüne ilerledi; Merkez'den yeniden gönderin` };
      }
      if (ev.held && ev.manifest) return { ...base, durum: 'guncel', yeni: null, mesaj: `Yeni sürüm ${label({ surum: ev.manifest.version, build: ev.manifest.build })} hazır; Merkez'den gönderilince kurulacak` };
      if (ev.manifest && p.basarisiz.includes(ev.manifest.build) && ev.manifest.build > (p.kurulu?.build ?? 0)) {
        return { ...base, durum: 'geri-dondu', yeni: null, mesaj: `${label({ surum: ev.manifest.version, build: ev.manifest.build })} kurulunca sorun çıkmıştı; eski sürüm çalışıyor. Bu sürüm bir daha denenmeyecek, sonraki sürüm beklenecek` };
      }
      return { ...base, durum: 'guncel', yeni: null, mesaj: 'Güncel' };
    }
    case 'kip-engeli':
      // İndirilmiş sürüm kurulacakken kasanın menü kipi değişti (gün içinde panel geçiş dönemini açtı): kurulmaz
      return { ...p, durum: 'guncel', yeni: null, mesaj: kipEngeliNotu(label(ev.yeni), ev.kipler ?? []) };
    case 'profil-engeli':
      // İndirilmiş sürüm kurulacakken kasanın şube profili değişti (gün içinde gelen profil gün kapanınca uygulandı): kurulmaz
      return { ...p, durum: 'guncel', yeni: null, mesaj: profilEngeliNotu(label(ev.yeni)) };
    case 'kontrol-hata':
      return { ...p, sonKontrol: iso(ev.now), sonHata: { mesaj: String(ev.mesaj ?? '').slice(0, 300), at: iso(ev.now) } };
    case 'indiriliyor':
      return { ...p, durum: 'indiriliyor', yeni: ev.yeni, mesaj: 'Yeni sürüm indiriliyor' };
    case 'hazir':
      return { ...p, durum: 'bekliyor', yeni: ev.yeni, mesaj: 'Yeni sürüm indirildi; gün kapalıyken kurulacak' };
    case 'gun-acik':
      return { ...p, durum: 'bekliyor', mesaj: 'Yeni sürüm hazır; gün sonundan sonra kendiliğinden kurulacak' };
    case 'kuruluyor':
      return { ...p, durum: 'kuruluyor', yeni: ev.yeni, mesaj: 'Yeni sürüm kuruluyor; sunucu bir dakika kadar kapalı kalır' };
    case 'kuruldu':
      if (ev.donus) {
        return { ...p, durum: 'guncel', kurulu: ev.kurulu, yeni: null, sonKurulum: iso(ev.now), sonHata: null, mesaj: `Önceki sürüme dönüldü: ${label(ev.kurulu)}`, donus: { ...(p.donus ?? {}), build: ev.kurulu.build, surum: ev.kurulu.surum, durum: 'tamam', mesaj: '' } };
      }
      return { ...p, durum: 'guncel', kurulu: ev.kurulu, yeni: null, sonKurulum: iso(ev.now), sonHata: null, mesaj: 'Güncellendi' };
    case 'donus':
      return {
        ...p,
        durum: 'indiriliyor',
        yeni: ev.hedef,
        mesaj: `Önceki sürüme dönülüyor: ${label(ev.hedef)} indiriliyor`,
        donus: { build: ev.hedef.build, surum: ev.hedef.surum, at: iso(ev.now), durum: 'suruyor', mesaj: '' },
      };
    case 'donus-red': {
      const mesaj = String(ev.mesaj ?? '').slice(0, 300);
      // Güncelleyici meşgulken dönüş hiç başlamadı (`donus` olayı yok): iz bu dönüşün hedefiyle yazılır (öncekinin izi
      // taşınmaz), olağan denetimin durumu ve iletisi değişmez
      if (ev.mesgul && ev.hedef) {
        return { ...p, sonHata: { mesaj, at: iso(ev.now) }, donus: { build: ev.hedef.build, surum: ev.hedef.surum, at: iso(ev.now), durum: 'reddedildi', mesaj } };
      }
      return {
        ...p,
        durum: p.durum === 'indiriliyor' || p.durum === 'kuruluyor' ? 'guncel' : p.durum,
        yeni: null,
        mesaj: `Önceki sürüme dönülmedi: ${mesaj}`,
        sonHata: { mesaj, at: iso(ev.now) },
        donus: { ...(p.donus ?? {}), durum: 'reddedildi', mesaj },
      };
    }
    case 'geri-dondu':
      if (ev.donus) {
        // Dönülen sürüm açılmadı: kurulu sürüm çalışıyor. Eski derleme `basarisiz`a yazılmaz (zaten kurulmaz)
        return {
          ...p,
          durum: 'geri-dondu',
          yeni: null,
          sonHata: { mesaj: String(ev.neden ?? '').slice(0, 300), at: iso(ev.now) },
          mesaj: `Önceki sürüm ${label(ev.yeni)} açılmadı; kurulu sürüme geri dönüldü, sabitleme kaldırıldı`,
          donus: { ...(p.donus ?? {}), durum: 'basarisiz', mesaj: String(ev.neden ?? '').slice(0, 300) },
        };
      }
      return {
        ...p,
        durum: 'geri-dondu',
        yeni: null,
        basarisiz: [...p.basarisiz.filter((b) => b !== ev.yeni.build), ev.yeni.build].slice(-20),
        sonHata: { mesaj: String(ev.neden ?? '').slice(0, 300), at: iso(ev.now) },
        mesaj: `${label(ev.yeni)} kurulunca sorun çıktı; eski sürüme dönüldü. Bu sürüm bir daha denenmeyecek, sonraki sürüm beklenecek`,
      };
    case 'kurulum':
      return { ...p, kurulumUyari: typeof ev.uyari === 'string' && ev.uyari ? ev.uyari.slice(0, 300) : null };
    case 'hata':
      return { ...p, durum: 'hata', sonHata: { mesaj: String(ev.mesaj ?? '').slice(0, 300), at: iso(ev.now) }, mesaj: String(ev.mesaj ?? 'Bilinmeyen hata').slice(0, 300) };
    default:
      return p;
  }
}

// ─── Çalıştırıcı ─────────────────────────────────────────────────────────────

const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');
const errText = (e) => (e instanceof Error ? e.message : String(e));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Dosya Windows x64 ikilisi mi (MZ + PE başlığı, makine 0x8664) */
export function assertWinX64(file) {
  const b = readFileSync(file);
  const pe = b.length > 0x40 ? b.readUInt32LE(0x3c) : 0;
  if (b.toString('latin1', 0, 2) !== 'MZ' || pe + 6 > b.length || b.toString('latin1', pe, pe + 4) !== 'PE\0\0' || b.readUInt16LE(pe + 4) !== 0x8664) {
    throw new Error(`${file} Windows x64 ikilisi değil`);
  }
}

/** Windows'ta süreç ağacını sonlandırır (deneme bekçisi ve onun sunucusu); başka sistemde SIGKILL */
function killTree(child) {
  return new Promise((ok) => {
    if (child.exitCode != null || child.signalCode != null) return ok();
    if (process.platform !== 'win32') {
      child.kill('SIGKILL');
      return ok();
    }
    const exe = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'taskkill.exe');
    execFile(exe, ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, timeout: 30_000 }, () => ok());
  });
}

/** Windows'ta yeni silinen ya da adı değişen klasördeki dosyayı virüs taraması bir an tutabilir: birkaç kez denenir */
async function retry(fn, tries = 10) {
  for (let i = 0; ; i++) {
    try {
      return fn();
    } catch (e) {
      if (i >= tries - 1) throw e;
      await sleep(300 * (i + 1));
    }
  }
}
const rmDir = (dir) => rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });

/**
 * Bekçinin güncelleyicisi.
 * @param {{
 *   installDir: string,          // Program Files\LafPOS (app\, node\ ve baslat.cmd burada)
 *   home: string,                // veri klasörü (C:\ProgramData\LafPOS)
 *   log: (line: string) => void,
 *   port: () => number,
 *   mode: () => 'otomatik' | 'kapali',
 *   server: { stop: () => Promise<void>, start: () => void },
 *   exit: (code: number) => void,
 *   manifestUrls?: string[],
 *   fetch?: typeof fetch,
 *   now?: () => number,
 *   timers?: { setTimeout: typeof setTimeout, clearTimeout: typeof clearTimeout },
 *   platform?: string,
 *   nodeVersion?: string,
 *   execPath?: string,
 *   healthTimeoutMs?: number,
 *   verifyBinary?: (file: string) => void,
 *   spawnTrial?: (nodeExe: string, appDir: string) => import('node:child_process').ChildProcess,
 * }} deps
 */
export function createUpdater(deps) {
  const dir = join(deps.home, 'guncelleme');
  const downloads = join(dir, 'indirilen');
  const statusFile = join(dir, 'durum.json');
  const app = join(deps.installDir, 'app');
  const appNew = join(deps.installDir, 'app.yeni');
  const appOld = join(deps.installDir, 'app.eski');
  const nodeNew = join(deps.installDir, 'node.yeni');
  const fetchImpl = deps.fetch ?? globalThis.fetch;
  const now = deps.now ?? Date.now;
  const timers = deps.timers ?? { setTimeout, clearTimeout };
  const platform = deps.platform ?? process.platform;
  const nodeVersion = deps.nodeVersion ?? process.versions.node;
  const execPath = deps.execPath ?? process.execPath;
  // Adresler her denetimde okunur (ayarlar.env değişince yenisi geçerli)
  const urls = () => (typeof deps.manifestUrls === 'function' ? deps.manifestUrls() : (deps.manifestUrls ?? MANIFEST_URLS));
  const healthTimeout = deps.healthTimeoutMs ?? HEALTH_TIMEOUT_MS;
  const verifyBinary = deps.verifyBinary ?? (platform === 'win32' ? assertWinX64 : () => {});
  const spawnTrial =
    deps.spawnTrial ??
    ((nodeExe, appDir) =>
      spawn(nodeExe, [join(appDir, 'bekci.mjs')], {
        cwd: deps.installDir,
        // Deneme bekçisi güncelleme denetlemez; durdurma standart girdiden ("kapat"), Windows'ta sinyal yok. İki adla:
        // eski adı eski güncelleyiciler de verir (yeni bekçi ikisini okur)
        env: { ...process.env, ASILPOS_BEKCI_STDIN: '1', ASILPOS_GUNCELLEME_DENEME: '1', LAFPOS_BEKCI_STDIN: '1', LAFPOS_GUNCELLEME_DENEME: '1' },
        stdio: ['pipe', 'ignore', 'ignore'],
        windowsHide: true,
      }));

  let status = null;
  let busy = false;
  /** İndirilip doğrulanmış, kurulmayı bekleyen güncelleme */
  let ready = null;
  const etags = new Map();
  const cached = new Map();
  const handles = { check: null, install: null };
  /**
   * Elle istek ("Şimdi güncelle"): otomatik güncelleme kapalıyken de denetler ve kurar; `force` gün açıkken de kurar
   * (patron onayladı). İstek kurulumla, kurulacak sürüm yoksa ya da kurulum hatayla bitince düşer
   */
  let manual = null;
  const off = () => deps.mode() === 'kapali' && !manual;

  const say = (line) => deps.log(`[güncelleme] ${line}`);
  const installed = () => {
    const i = readInstalled(app);
    return { ...i, label: { surum: i.version, build: i.build } };
  };

  function readStatus() {
    try {
      const s = JSON.parse(readFileSync(statusFile, 'utf8'));
      return s && typeof s === 'object' && STATES.includes(s.durum) ? s : null;
    } catch {
      return null;
    }
  }

  function set(ev) {
    const before = status;
    status = { ...nextStatus(status, ev), guncellendi: iso(now()) };
    try {
      mkdirSync(dir, { recursive: true });
      // Önce geçici dosya: sunucu yarım yazılmış durumu okumasın
      writeFileSync(`${statusFile}.tmp`, `${JSON.stringify(status, null, 2)}\n`);
      renameSync(`${statusFile}.tmp`, statusFile);
    } catch (e) {
      say(`durum dosyası yazılamadı: ${errText(e)}`);
    }
    if (!before || before.durum !== status.durum || before.mesaj !== status.mesaj) say(status.mesaj);
    else if (ev.type === 'kontrol-hata') say(`denetlenemedi: ${ev.mesaj}`);
  }

  function schedule(key, ms, fn) {
    if (handles[key]) timers.clearTimeout(handles[key]);
    // Söz döner (Node'un zamanlayıcısı yok sayar): testler zamanlananı çalıştırıp bitmesini bekler
    handles[key] = timers.setTimeout(() => {
      handles[key] = null;
      return fn();
    }, ms);
  }

  /**
   * HTTPS isteği, yönlendirmeyi kendisi izler (yalnız aynı host ya da `extraHosts`); gövde `maxBytes`'ı aşarsa bırakır.
   * 304'te `null`
   */
  async function get(url, { maxBytes, extraHosts = [], timeoutMs = 60_000, etag } = {}) {
    let target = url;
    for (let hop = 0; hop < 5; hop++) {
      if (!allowedUrl(new URL(target))) throw new Error(`Güvensiz adres: ${target}`);
      const headers = { 'user-agent': 'AsilPOS-guncelleme', ...(etag && hop === 0 ? { 'if-none-match': etag } : {}) };
      const res = await fetchImpl(target, { headers, redirect: 'manual', signal: AbortSignal.timeout(timeoutMs) });
      if ([301, 302, 303, 307, 308].includes(res.status)) {
        const loc = res.headers.get('location');
        await res.body?.cancel?.().catch(() => {});
        if (!loc || !redirectAllowed(target, loc, extraHosts)) throw new Error(`İzin verilmeyen yönlendirme (${res.status}): ${loc ? new URL(loc, target).host : 'adres yok'}`);
        target = new URL(loc, target).href;
        continue;
      }
      if (res.status === 304) return { status: 304, body: null, etag: res.headers.get('etag') };
      if (!res.ok) {
        await res.body?.cancel?.().catch(() => {});
        throw new Error(`${new URL(target).host} yanıt vermedi (${res.status})`);
      }
      const declared = Number(res.headers.get('content-length'));
      if (Number.isFinite(declared) && declared > maxBytes) throw new Error(`${new URL(url).pathname.split('/').pop()} beklenenden büyük`);
      const chunks = [];
      let size = 0;
      for await (const chunk of res.body) {
        size += chunk.length;
        if (size > maxBytes) throw new Error(`${new URL(url).pathname.split('/').pop()} beklenenden büyük; indirme bırakıldı`);
        chunks.push(Buffer.from(chunk));
      }
      return { status: res.status, body: Buffer.concat(chunks), etag: res.headers.get('etag') };
    }
    throw new Error('Çok fazla yönlendirme');
  }

  /** Kanalın manifesti: adresler sırayla; ETag'li (değişmeyen manifest 304) */
  async function fetchManifest() {
    const errors = [];
    for (const url of urls()) {
      try {
        const res = await get(url, { maxBytes: MAX_BYTES.manifest, timeoutMs: 30_000, etag: etags.get(url) });
        if (res.status === 304 && cached.has(url)) return cached.get(url);
        const json = JSON.parse(res.body.toString('utf8'));
        const manifest = parseManifest(json, url);
        if (res.etag) etags.set(url, res.etag);
        cached.set(url, manifest);
        return manifest;
      } catch (e) {
        errors.push(`${new URL(url).host}: ${errText(e)}`);
      }
    }
    throw new Error(`Güncelleme kanalına ulaşılamadı (internet yok olabilir) · ${errors.join(' · ')}`);
  }

  /** Dosya indirilmiş ve özeti tutuyorsa onu, yoksa indirip doğrular; doğrulanmış dosyanın yolu */
  async function fetchVerified(url, file, want, { maxBytes, size, extraHosts }) {
    const path = join(downloads, file);
    if (existsSync(path) && sha256(readFileSync(path)) === want) return path;
    mkdirSync(downloads, { recursive: true });
    const res = await get(url, { maxBytes, extraHosts, timeoutMs: 20 * 60_000 });
    const got = sha256(res.body);
    if (got !== want || (size != null && res.body.length !== size)) {
      throw new Error(`${file} doğrulanamadı (SHA-256 ya da boy tutmadı: beklenen ${want.slice(0, 12)}…, gelen ${got.slice(0, 12)}…); silindi, sonraki denetimde yeniden indirilecek`);
    }
    writeFileSync(`${path}.part`, res.body);
    renameSync(`${path}.part`, path);
    return path;
  }

  async function download(m, plan) {
    const files = {
      app: await fetchVerified(m.app.url, m.app.file, m.app.sha256, { maxBytes: MAX_BYTES.app, size: m.app.size }),
    };
    if (plan.node) files.node = await fetchVerified(m.node.url, `node-v${m.node.version}-win-x64.zip`, m.node.sha256, { maxBytes: MAX_BYTES.node });
    if (plan.sqlite) {
      files.sqlite = await fetchVerified(m.sqlite.url, `better-sqlite3-v${m.sqlite.version}-node-v${m.node.abi}-win32-x64.tar.gz`, m.sqlite.sha256, {
        maxBytes: MAX_BYTES.sqlite,
        extraHosts: SQLITE_REDIRECT_HOSTS,
      });
    }
    return files;
  }

  function cleanDownloads(keepBuild) {
    try {
      const names = readdirSync(downloads);
      const keepNode = ready?.plan.node ? `node-v${ready.manifest.node.version}-win-x64.zip` : null;
      const keepSqlite = ready?.plan.sqlite ? ready.files.sqlite?.split(/[\\/]/).pop() : null;
      for (const n of names) {
        const stale = staleDownloads([n], keepBuild).length > 0 || ((n.startsWith('node-v') || n.startsWith('better-sqlite3-')) && n !== keepNode && n !== keepSqlite);
        if (stale) rmSync(join(downloads, n), { force: true });
      }
    } catch {
      /* klasör yok */
    }
  }

  /**
   * Sunucuya (yalnız bu bilgisayardan) sorar: açık gün var mı ve Merkez'in hedefi (Merkez'le imzalı konuşan sunucudur,
   * server/sync/merkez.ts). Sorulamazsa null
   */
  async function askServer() {
    try {
      const res = await fetchImpl(`http://127.0.0.1:${deps.port()}/api/kasa/guncelleme-durumu`, { signal: AbortSignal.timeout(5000) });
      if (!res.ok) return null;
      const body = await res.json();
      return body && typeof body === 'object' ? body : null;
    } catch {
      return null;
    }
  }

  /** Açık gün var mı: true / false; sorulamazsa null */
  async function askDayOpen() {
    const body = await askServer();
    return typeof body?.dayOpen === 'boolean' ? body.dayOpen : null;
  }

  async function check() {
    if (busy) return;
    if (off()) {
      set({ type: 'mod', mode: 'kapali' });
      return;
    }
    busy = true;
    try {
      const son = await fetchManifest();
      const inst = installed();
      // Sürüm sabit ve sabitlenen derleme kurulandan yeni ("Bu sürümde kalsın"): kanalın son sürümü değil o derleme
      // kurulur; yükü kanalın listesinden. Listede yoksa (son 10 sürüm tutulur) kurulmaz, nedeni durumda
      const sabit0 = readSabit(deps.home);
      const hedef = sabitHedefi({ sabit: sabit0, installedBuild: inst.build, manifestBuild: son.build });
      let manifest = son;
      let sabitYok = false;
      if (hedef?.liste) {
        const m = (await surumlerOnbellekli(hedef.build, sabit0?.at ?? null)).get(hedef.build);
        if (m) manifest = m;
        else sabitYok = true;
      }
      // Sunucuya yalnız kanalda daha yeni ve denenmemiş derleme varsa sorulur (Merkez'in hedefi o zaman gerekir)
      const failed = status?.basarisiz ?? [];
      const newer = manifest.build > (inst.build ?? 0) && !failed.includes(manifest.build);
      // Elle istek (kafede patron "Şimdi güncelle"ye bastı) Merkez'in tutmasını aşar: kanalın son sürümü kurulur
      const m0 = newer && !manual ? merkezCap({ server: await askServer(), last: status?.merkez, installedBuild: inst.build }) : { cap: Infinity, merkez: status?.merkez ?? null };
      const merkez = m0.merkez;
      // Sürüm sabit (GERİ1): sabitlenen derlemeden yenisi kurulmaz; elle istek ("Şimdi güncelle") de aşamaz (önce sabitleme
      // kaldırılır; sunucu da reddeder)
      const sabit = sabit0;
      const cap = sabit ? Math.min(m0.cap, sabit.build) : m0.cap;
      // Menünün kaynağı (MO-51a): kasanın kipini bilmeyen derleme kurulmaz; elle istek ("Şimdi güncelle") de aşamaz
      const gereken = readMenuKipi(deps.home);
      // Şube profili (KP-4): profili uygulayamayan derleme de kurulmaz; elle istek de aşamaz
      const profil = readProfil(deps.home);
      const fresh = planUpdate({ installed: inst, nodeVersion, manifest, failed: status?.basarisiz ?? [], cap, gereken, profil });
      // Gönderilen derlemenin yükü hazır ama kanal ilerledi: gönderilen kurulur (yeniden indirilmez, silinmez)
      const sent = merkez?.acik && Number.isInteger(merkez.hedef) && merkez.hedef > (inst.build ?? 0) ? merkez.hedef : null;
      const readyOk = ready && !kipEngeliOf(gereken, ready.manifest).length && !profilEngeliOf(profil, ready.manifest);
      const plan = fresh ?? (!manual && !sabit && sent != null && readyOk && ready.plan.build === sent ? ready.plan : null);
      const kipEngeli = !plan && newer ? kipEngeliOf(gereken, manifest) : [];
      const profilUyumsuz = !plan && newer && profilEngeliOf(profil, manifest);
      const held = !sabit && !plan && manifest.build > (inst.build ?? 0) && manifest.build > cap && !(status?.basarisiz ?? []).includes(manifest.build);
      const kanalIlerledi = held && sent != null && manifest.build > sent;
      set({ type: 'kontrol', plan, manifest: sabitYok ? son : manifest, now: now(), merkez, held, kanalIlerledi, gonderilen: sent, kipEngeli, profilEngeli: profilUyumsuz, sabit, sabitYok });
      if (!plan) {
        ready = null;
        manual = null;
        cleanDownloads(null);
      } else if (!ready || ready.plan.build !== plan.build) {
        const yeni = { surum: plan.version, build: plan.build };
        set({ type: 'indiriliyor', yeni });
        const files = await download(manifest, plan);
        // `sabitli`: seçilen (sabitlenen) sürüm; gün açıkken kurulmaz ("Şimdi güncelle"nin `force`'u da aşamaz)
        ready = { manifest, plan, files, yeni, sabitli: !!sabit };
        cleanDownloads(plan.build);
        set({ type: 'hazir', yeni });
      }
    } catch (e) {
      const msg = errText(e);
      manual = null;
      // Kanala ulaşılamaması hata değildir (internetsiz kasa çalışır): durum korunur, son denetimin sonucu yazılır
      if (status?.durum === 'indiriliyor') set({ type: 'hata', mesaj: `Yeni sürüm indirilemedi: ${msg}`, now: now() });
      else set({ type: 'kontrol-hata', mesaj: msg, now: now() });
    } finally {
      busy = false;
      // Otomatik güncelleme kapalıyken elle denetim sonraki denetimi kurmaz
      if (deps.mode() !== 'kapali') schedule('check', CHECK_EVERY_MS, check);
    }
    if (ready) await tryInstall();
  }

  async function tryInstall() {
    if (!ready || busy) return;
    if (off()) return;
    // İndirildikten sonra kasanın menü kipi değişmiş olabilir (gün içinde panel geçiş dönemini açtı; kip gün kapanınca
    // uygulanır, kurulum da gün kapalıyken): kurmadan hemen önce yeniden bakılır (MO-51a)
    const kipEngeli = kipEngeliOf(readMenuKipi(deps.home), ready.manifest);
    if (kipEngeli.length) {
      const yeni = ready.yeni;
      ready = null;
      manual = null;
      cleanDownloads(null);
      set({ type: 'kip-engeli', yeni, kipler: kipEngeli });
      return;
    }
    // Şube profili de (KP-4): indirildikten sonra gelen profil gün kapanınca uygulanmış olabilir
    if (profilEngeliOf(readProfil(deps.home), ready.manifest)) {
      const yeni = ready.yeni;
      ready = null;
      manual = null;
      cleanDownloads(null);
      set({ type: 'profil-engeli', yeni });
      return;
    }
    // İndirildikten sonra sürüm sabitlendi (GERİ1): sabitlenen derlemeden yenisi kurulmaz
    const sabit = readSabit(deps.home);
    if (sabit && ready.plan.build > sabit.build) {
      const m = ready.manifest;
      ready = null;
      manual = null;
      cleanDownloads(null);
      set({ type: 'kontrol', plan: null, manifest: m, now: now(), merkez: status?.merkez ?? null, sabit });
      return;
    }
    if (platform !== 'win32') {
      set({ type: 'hata', mesaj: 'Otomatik kurulum yalnız Windows kurulumunda yapılır', now: now() });
      return;
    }
    const asked = await askServer();
    // Soru sürerken başka bir çağrı (gün sonu isteği, denetimin sonu, zamanlayıcı) kurulumu başlattı ya da yük düştü: ikinci
    // kurulum başlamaz (aynı yükü iki kez kurmak app.eski'yi ve denemeyi bozardı)
    if (busy || !ready) return;
    // Seçilen (sabitlenen) sürüm gün açıkken hiç kurulmaz (GERİ1): `force` yok sayılır, gün kapanınca kurulur
    const force = !!manual?.force && !ready.sabitli;
    // "Şimdi güncelle" gün açıkken de kurar ama satış ya da ödeme sürerken asla: kasa boşalana dek 5 sn'de bir yeniden
    // sorulur (en çok 15 dk; sonra istek düşer, sürüm gün sonunda kurulur). Sunucu yanıt vermiyorsa beklenmez
    if (force && asked?.mesgul === true) {
      manual.waitedMs = (manual.waitedMs ?? 0) + BUSY_POLL_MS;
      if (manual.waitedMs > BUSY_WAIT_MAX_MS) {
        manual = null;
        set({ type: 'gun-acik' });
        schedule('install', DAY_POLL_MS, tryInstall);
        return;
      }
      set({ type: 'mesgul' });
      schedule('install', BUSY_POLL_MS, tryInstall);
      return;
    }
    const decision = force ? 'kur' : installDecision(typeof asked?.dayOpen === 'boolean' ? asked.dayOpen : null, asked?.eod === true);
    if (decision !== 'kur') {
      if (decision === 'gun-acik') set({ type: 'gun-acik' });
      schedule('install', decision === 'gun-sonu' ? EOD_POLL_MS : DAY_POLL_MS, tryInstall);
      return;
    }
    busy = true;
    try {
      await install(ready);
    } finally {
      busy = false;
    }
  }

  /** Yükü app.yeni'ye (ve gerekirse node.exe'yi node.yeni'ye) açar; sunucu bu sırada çalışmaya devam eder */
  function prepare({ manifest, plan, files }) {
    rmDir(appNew);
    rmDir(nodeNew);
    const zip = readFileSync(files.app);
    if (sha256(zip) !== manifest.app.sha256) throw new Error('Uygulama yükü indirildikten sonra değişmiş; silindi');
    extractZip(zip, appNew, appEntry);
    const bin = join(appNew, ...SQLITE_BINARY.split('/'));
    mkdirSync(join(bin, '..'), { recursive: true });
    if (plan.sqlite) {
      const entry = readTarGz(readFileSync(files.sqlite)).find((e) => e.name === 'build/Release/better_sqlite3.node');
      if (!entry) throw new Error('better-sqlite3 arşivinde ikili yok');
      writeFileSync(bin, entry.data);
    } else {
      copyFileSync(join(app, ...SQLITE_BINARY.split('/')), bin);
    }
    verifyBinary(bin);
    if (plan.node) {
      const buf = readFileSync(files.node);
      const prefix = `node-v${manifest.node.version}-win-x64/`;
      mkdirSync(nodeNew, { recursive: true });
      for (const e of readZip(buf)) {
        if (e.name === `${prefix}node.exe` || e.name === `${prefix}LICENSE`) writeFileSync(join(nodeNew, e.name.slice(prefix.length)), entryData(buf, e));
      }
      if (!existsSync(join(nodeNew, 'node.exe'))) throw new Error('Node arşivinde node.exe yok');
      verifyBinary(join(nodeNew, 'node.exe'));
    }
    const staged = readInstalled(appNew);
    if (staged.build !== plan.build || !existsSync(join(appNew, 'bekci.mjs')) || !existsSync(join(appNew, 'server', 'index.mjs'))) throw new Error('Uygulama yükü eksik');
  }

  /** Veritabanının kopyası (sunucu durduktan sonra: tek dosya, tutarlı); eski güncelleme kopyaları seyreltilir */
  function backupDb(build) {
    const db = join(deps.home, 'lafpos.db');
    if (!existsSync(db)) return null;
    const backups = join(deps.home, 'backups');
    mkdirSync(backups, { recursive: true });
    const target = join(backups, backupName(build, now()));
    copyFileSync(db, target);
    if (existsSync(`${db}-wal`)) copyFileSync(`${db}-wal`, `${target}-wal`);
    try {
      const files = readdirSync(backups).map((name) => ({ name, at: statSync(join(backups, name)).mtimeMs }));
      for (const name of oldUpdateBackups(files)) rmSync(join(backups, name), { force: true });
    } catch {
      /* seyreltme olmazsa kopyalar kalır */
    }
    return target;
  }

  /** Yeni sürüm (bekçi ve sunucu) deneme olarak açılır; /api/health yeni derlemeyi söyleyince tamam */
  async function trial(nodeExe, build) {
    const child = spawnTrial(nodeExe, app);
    let exited = false;
    child.on('exit', () => {
      exited = true;
    });
    child.on('error', () => {
      exited = true;
    });
    child.stdin?.on('error', () => {});
    let ok = false;
    const deadline = now() + healthTimeout;
    while (!exited && now() < deadline) {
      try {
        const res = await fetchImpl(`http://127.0.0.1:${deps.port()}/api/health`, { signal: AbortSignal.timeout(3000) });
        const body = res.ok ? await res.json() : null;
        if (body?.build === build) {
          ok = true;
          break;
        }
      } catch {
        /* henüz açılmadı */
      }
      await sleep(1000);
    }
    // Deneme düzgün kapanır (sunucu veritabanını kapatır); kapanmazsa ağacıyla sonlandırılır
    if (!exited) {
      const done = new Promise((r) => child.once('exit', r));
      try {
        child.stdin?.write('kapat\n');
      } catch {
        /* kapanmış */
      }
      const timedOut = await Promise.race([done.then(() => false), sleep(15_000).then(() => true)]);
      if (timedOut) await killTree(child);
    }
    return ok;
  }

  /**
   * Hata ve geri dönüş yollarındaki temizlik: silinemeyen klasör (Windows'ta kısa süre kilitli node.exe) günlüğe yazılır,
   * fırlatmaz. Fırlatsaydı sunucu yeniden açılmaz, durum yazılmaz ve yakalanmayan ret bekçiyi kapatırdı
   */
  const rmDirSafe = (dir) => {
    try {
      rmDir(dir);
    } catch (e) {
      say(`temizlenemedi: ${dir}: ${errText(e)}`);
    }
  };

  /**
   * Bilinçli dönüşün hedefi kasanın menü kipini (MO-51a) ya da şube profilini (KP-4) bilmiyor mu: nedeni ya da null.
   * İndirmeden önce ve kurmadan hemen önce bakılır (indirme sürerken gün kapalıyken gelen kip ya da profil uygulanmış olabilir)
   */
  function donusEngeli(m) {
    if (kipEngeliOf(readMenuKipi(deps.home), m).length) return `${label({ surum: m.version, build: m.build })} menünün Asil yönetim panelinden alınmasını bilmiyor; menü bozulmasın diye dönülmez`;
    if (profilEngeliOf(readProfil(deps.home), m)) return `${label({ surum: m.version, build: m.build })} şube profilini (ülke, para birimi, vergi) bilmiyor; tutarlar ve vergi yanlış görünmesin diye dönülmez`;
    return null;
  }

  /** Dönüş kurulmadan bitti: sabitleme kaldırılır (kasa kurulu sürümde, olağan güncellemeye döner), neden durumda */
  function donusBitti(job, mesaj) {
    clearSabit(deps.home, job.plan.build);
    set({ type: 'donus-red', mesaj, now: now() });
  }

  async function install(job) {
    const { plan } = job;
    const yeni = job.yeni;
    try {
      prepare(job);
    } catch (e) {
      rmDirSafe(appNew);
      rmDirSafe(nodeNew);
      ready = null;
      manual = null;
      if (job.donus) donusBitti(job, `Önceki sürüm hazırlanamadı: ${errText(e)}`);
      else set({ type: 'hata', mesaj: `Yeni sürüm hazırlanamadı: ${errText(e)}`, now: now() });
      return;
    }
    // Hazırlık sürerken gün açılmış olabilir (elle "şimdi kur" isteği gün açıkken de kurar). Dönüş beklemez: bırakılır
    if (!manual?.force && (await askDayOpen()) !== false) {
      rmDirSafe(appNew);
      rmDirSafe(nodeNew);
      if (job.donus) {
        donusBitti(job, 'Bu sırada gün açıldı; dönüş gün sonundan sonra yeniden başlatılmalı');
        return;
      }
      set({ type: 'gun-acik' });
      schedule('install', DAY_POLL_MS, tryInstall);
      return;
    }
    // Dönüşün indirmesi ve hazırlığı sürerken gün kapalıyken gelen menü kipi ya da şube profili uygulanmış olabilir: kurmadan
    // hemen önce yeniden bakılır (olağan kurulumda tryInstall bakar)
    const donusEngel = job.donus ? donusEngeli(job.manifest) : null;
    if (donusEngel) {
      rmDirSafe(appNew);
      rmDirSafe(nodeNew);
      ready = null;
      manual = null;
      donusBitti(job, donusEngel);
      return;
    }
    set({ type: 'kuruluyor', yeni, now: now() });
    await deps.server.stop();
    let backup;
    try {
      backup = backupDb(plan.build);
      if (backup) say(`veritabanının kopyası: ${backup}`);
    } catch (e) {
      rmDirSafe(appNew);
      rmDirSafe(nodeNew);
      deps.server.start();
      manual = null;
      if (job.donus) donusBitti(job, `Veritabanının kopyası alınamadı, dönülmedi: ${errText(e)}`);
      else set({ type: 'hata', mesaj: `Veritabanının kopyası alınamadı, güncelleme bırakıldı: ${errText(e)}`, now: now() });
      return;
    }
    try {
      rmDirSafe(appOld);
      await retry(() => renameSync(app, appOld));
      try {
        await retry(() => renameSync(appNew, app));
      } catch (e) {
        await retry(() => renameSync(appOld, app));
        throw e;
      }
    } catch (e) {
      rmDirSafe(appNew);
      rmDirSafe(nodeNew);
      deps.server.start();
      manual = null;
      if (job.donus) donusBitti(job, `Dosyalar değiştirilemedi, kurulu sürüm çalışıyor: ${errText(e)}`);
      else set({ type: 'hata', mesaj: `Dosyalar değiştirilemedi, eski sürüm çalışıyor: ${errText(e)}`, now: now() });
      return;
    }
    const nodeExe = plan.node ? join(nodeNew, 'node.exe') : execPath;
    let ok = false;
    try {
      ok = await trial(nodeExe, plan.build);
    } catch (e) {
      say(`deneme açılamadı: ${errText(e)}`);
    }
    if (ok) {
      ready = null;
      set({ type: 'kuruldu', kurulu: yeni, now: now(), donus: !!job.donus });
      say(`${yeni.surum} (${yeni.build}) kuruldu; bekçi yeni sürümle yeniden açılıyor`);
      deps.exit(RESTART_EXIT_CODE);
      return;
    }
    // Geri dönüş: yeni klasör kenara, eskisi yerine; yeni Node silinir
    try {
      rmDirSafe(`${app}.bozuk`);
      await retry(() => renameSync(app, `${app}.bozuk`));
      await retry(() => renameSync(appOld, app));
      rmDirSafe(`${app}.bozuk`);
    } catch (e) {
      say(`geri dönüş sırasında hata: ${errText(e)}`);
    }
    rmDirSafe(nodeNew);
    ready = null;
    manual = null;
    if (job.donus) clearSabit(deps.home, plan.build);
    set({ type: 'geri-dondu', yeni, neden: `${job.donus ? 'Önceki' : 'Yeni'} sürüm ${Math.round(healthTimeout / 1000)} sn içinde açılmadı`, now: now(), donus: !!job.donus });
    deps.server.start();
  }

  /**
   * Sabitlenen yeni derleme için liste (check): yalnız sabitlenen derleme kurulandan yeni ve kanalın son sürümü değilken
   * okunur, 30 dakika bellekte (3 dakikalık denetim her seferinde indirmesin). Derleme bellekteki listede yoksa
   * surumlerBellektenMi'ye göre yeniden okunur (elle istekte ve listeden sonra yazılan sabitlemede hemen)
   */
  let surumlerBellek = null;
  async function surumlerOnbellekli(build, sabitAt) {
    if (surumlerBellektenMi({ bellek: surumlerBellek, build, simdi: now(), elle: !!manual, sabitAt })) return surumlerBellek.liste;
    const liste = await fetchSurumler();
    surumlerBellek = { at: now(), liste };
    return liste;
  }

  /** Kanalın sürüm listesi (dönüşte ve sabitlenen yeni derlemede okunur: düzenli istek yok); adresler sırayla */
  async function fetchSurumler() {
    const errors = [];
    for (const url of urls()) {
      const listUrl = surumlerUrlOf(url);
      try {
        const res = await get(listUrl, { maxBytes: 512 * 1024, timeoutMs: 30_000 });
        return parseSurumler(JSON.parse(res.body.toString('utf8')), listUrl);
      } catch (e) {
        errors.push(`${new URL(listUrl).host}: ${errText(e)}`);
      }
    }
    throw new Error(`Sürüm listesi okunamadı (internet yok olabilir) · ${errors.join(' · ')}`);
  }

  /**
   * Önceki sürüme bilinçli dönüş (GERİ1). Denetimleri sunucu yaptı (gün, veritabanı, menü kipi, sabitleme, yedek); burada
   * kurmadan hemen önce yeniden bakılanlar: hedef kurulu derlemeden eski ve kanalın listesinde, menü kipi (MO-51a) ve şube
   * profiliyle (KP-4) uyumlu (bu ikisi indirmeden sonra install'da yeniden), gün kapalı ve banka gün sonu sürmüyor. Kurulum olağan yoldan (yedek, klasör değişimi, deneme). Kurulmazsa sabitleme
   * kaldırılır (kasa kurulu sürümde kalır, olağan güncellemeye döner) ve neden durumda yazılır
   */
  async function rollback(req) {
    const build = Number(req?.build);
    const hedef = { surum: typeof req?.surum === 'string' ? req.surum.slice(0, 40) : '', build };
    // Olağan denetim sürüyorsa (birkaç saniye) biter beklenir
    for (let i = 0; busy && i < 120; i++) await sleep(1000);
    if (busy) {
      clearSabit(deps.home, build);
      set({ type: 'donus-red', mesaj: 'Güncelleyici şu an başka bir işte; birkaç dakika sonra yeniden deneyin', now: now(), hedef, mesgul: true });
      return;
    }
    busy = true;
    let job = null;
    try {
      if (!Number.isInteger(build) || build < 1e9) throw new Error('Dönülecek sürüm anlaşılamadı');
      set({ type: 'donus', hedef, now: now() });
      const inst = installed();
      if (!(build < (inst.build ?? 0))) throw new Error('Dönülecek sürüm kurulu sürümden eski değil');
      if (platform !== 'win32') throw new Error('Önceki sürüme dönüş yalnız Windows kurulumunda yapılır');
      const list = await fetchSurumler();
      const m = list.get(build);
      if (!m) throw new Error('Bu sürüm güncelleme kanalının listesinde artık yok (son 10 sürüm tutulur)');
      // Menünün kaynağı (MO-51a) ve şube profili (KP-4): bilinçli dönüş de bunları bilmeyen sürüme inmez
      const engel = donusEngeli(m);
      if (engel) throw new Error(engel);
      const asked = await askServer();
      if (asked?.dayOpen !== false) throw new Error(asked?.dayOpen === true ? 'Gün açık: önceki sürüme dönüş gün sonundan sonra yapılır' : 'Kasanın sunucusuna gün sorulamadı');
      if (asked?.eod === true) throw new Error('Cihazda banka gün sonu sürüyor; birkaç dakika sonra yeniden deneyin');
      const plan = { build: m.build, version: m.version, node: m.node.version !== nodeVersion, sqlite: m.sqlite.version !== inst.sqlite || m.node.abi !== inst.nodeAbi };
      const yeni = { surum: m.version, build: m.build };
      set({ type: 'donus', hedef: yeni, now: now() });
      // Bekleyen yeni sürüm bırakılır (geri dönülüyor)
      ready = null;
      manual = null;
      const files = await download(m, plan);
      job = { manifest: m, plan, files, yeni, donus: true };
    } catch (e) {
      busy = false;
      clearSabit(deps.home, build);
      set({ type: 'donus-red', mesaj: errText(e), now: now() });
      return;
    }
    try {
      await install(job);
    } finally {
      busy = false;
    }
  }

  /** İlk denetimin en geç anı (açılıştan 2 dakika sonra) */
  let firstDeadline = 0;
  /**
   * Açılışın ilk denetimi (KAPANIŞTA-GÜNCELLE): sunucuya gün sorulur; gün kapalıysa hemen denetlenir (yeni sürüm varsa
   * indirilip kurulur), açıksa bugünkü gibi açılıştan 2 dakika sonra. Sunucu henüz açılmadıysa 5 sn sonra yeniden sorulur;
   * 2 dakika dolunca yine denetlenir. Elle istek ("Şimdi güncelle") bu bekleyişi siler (aynı zamanlayıcı)
   */
  async function firstCheck() {
    handles.check = null;
    if (busy) return;
    const asked = await askServer();
    if (handles.check || busy || off()) return;
    // Saat geri atlarsa (açılışta eşitleme) ilk denetim 2 dakikadan fazla gecikmez
    const kalan = Math.min(firstDeadline - now(), FIRST_CHECK_MS);
    if (asked?.dayOpen === false || kalan <= 0) return check();
    if (asked?.dayOpen === true) {
      schedule('check', kalan, check);
      return;
    }
    schedule('check', Math.min(FIRST_POLL_MS, kalan), firstCheck);
  }

  return {
    /**
     * Bekçi açılınca: durum dosyası hemen yazılır; ilk denetim gün kapalıysa sunucu yanıt verir vermez, açıksa 2 dakika
     * sonra (firstCheck)
     */
    start() {
      status = readStatus();
      set({ type: 'acilis', kurulu: installed().label, mode: deps.mode(), now: now() });
      cleanDownloads(null);
      // Kurulumdan sonra kalan yarım klasörler (başarıda app.eski elle geri dönüş için bir sonraki güncellemeye kadar durur)
      rmDirSafe(appNew);
      firstDeadline = now() + FIRST_CHECK_MS;
      if (deps.mode() !== 'kapali') schedule('check', FIRST_POLL_MS, firstCheck);
    },
    /**
     * Gün sonu alındı (KAPANIŞTA-GÜNCELLE; sunucu guncelleme\istek.json'a `by: 'gun-sonu'` yazar, banka gün sonu bittikten
     * sonra; bekçi buraya iletir): indirilmiş sürüm varsa hemen kurulur, yoksa kanala hemen sorulur (varsa indirilip
     * kurulur). Elle istek değildir: Merkez'in hedefi, sabitleme ve menü kipi geçerli; otomatik güncelleme kapalıyken bir şey
     * yapmaz. Kurulum yine yalnız sunucu "açık gün yok" deyince (tryInstall)
     */
    async dayClosed() {
      if (off()) return;
      // İsteğin anı durum dosyasına (sonIstek): gün sonu penceresi denetimin bunun ardından bitmesini bekler
      set({ type: 'istek', simdi: false, now: now() });
      if (handles.install) timers.clearTimeout(handles.install);
      handles.install = null;
      // Süren denetim (indirme) ya da kurulum varsa o bitince kurar (check sonunda tryInstall)
      if (busy) return;
      if (ready) return tryInstall();
      if (handles.check) timers.clearTimeout(handles.check);
      handles.check = null;
      await check();
    },
    /**
     * Elle istek (Yönetim › Ayarlar ve yedek › "Şimdi güncelle"; sunucu guncelleme\istek.json yazar, bekçi buraya iletir):
     * hemen denetler, yeni sürüm varsa indirir ve kurar. Otomatik güncelleme kapalıyken de çalışır. `force`: gün açıkken
     * de kurar; değilse gün kapanınca. Kafedeki elle istek Merkez'in tutmasını aşar (kanalın son sürümü); sorun çıkmış (bir
     * daha denenmeyecek) sürümler geçerli kalır
     */
    async requestNow({ force = false, donus = null } = {}) {
      // Önceki sürüme bilinçli dönüş (GERİ1): olağan denetim bekletilir, dönüş hemen
      if (donus) {
        if (handles.check) timers.clearTimeout(handles.check);
        handles.check = null;
        try {
          await rollback(donus);
        } finally {
          if (deps.mode() !== 'kapali' && !handles.check) schedule('check', CHECK_EVERY_MS, check);
        }
        return;
      }
      manual = { force: !!force };
      set({ type: 'istek', simdi: !!force, now: now() });
      if (handles.check) timers.clearTimeout(handles.check);
      handles.check = null;
      if (busy) return;
      // Sürüm zaten indirilmiş ve bekliyorsa kanala yeniden sormadan kurulur; sürüm o arada başka bir derlemeye
      // sabitlendiyse yeniden denetlenir (sabitlenen derleme kurulur)
      const s = readSabit(deps.home);
      if (ready && (!s || ready.plan.build === s.build)) return tryInstall();
      await check();
    },
    /** ayarlar.env değişti: kapatma hemen yazılır; açılınca bir dakika içinde denetlenir */
    poke() {
      const mode = deps.mode();
      set({ type: 'mod', mode });
      if (mode === 'kapali') {
        for (const key of Object.keys(handles)) if (handles[key]) timers.clearTimeout(handles[key]);
        handles.check = handles.install = null;
      } else if (!handles.check && !busy) schedule('check', 60_000, check);
    },
    /** Kurulumun kök dosyaları ya da kısayolları yenilenemedi (kurulum-yenile.mjs): panelde "Kurulumu yenileyin" */
    setInstallWarning(uyari) {
      if ((status?.kurulumUyari ?? null) === (uyari ?? null)) return;
      set({ type: 'kurulum', uyari });
    },
    stop() {
      for (const key of Object.keys(handles)) if (handles[key]) timers.clearTimeout(handles[key]);
    },
    check,
    tryInstall,
    status: () => status,
  };
}
