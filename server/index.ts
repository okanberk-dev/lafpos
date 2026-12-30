import { networkInterfaces } from 'node:os';
import { serve } from '@hono/node-server';
import { createApp } from './app';
import { runMigrations, sqlite } from './db/client';
import { fillSiteMenuIds } from './db/site-kimligi';
import { seedIfEmpty } from './db/seed';
import { upgradeRoleSets, upgradeStoredSettings } from './lib/settings';
import { eskiKasaSubesiniYaz } from './lib/sube';
import { yeniKurulumIsaretiniAl } from './lib/kasa-bilgisayari';
import { env } from './env';
import { upgradeOptionProfiles } from './sync/option-profile';
import { startJobs, stopJobs } from './jobs';
import { recordRestoreResult } from './sync/yedek';
import { lafmaliyetBaglantisiDegisti } from './sync/lafmaliyet';
import { menuKipiDosyasi } from './sync/panel-menu';
import { profilSeviyesiDosyasi } from './sync/panel-profil';
import { paraProfiliniKur } from './lib/para';
import { acilistaDonus } from './sync/surum-donusu';
import { posEnv } from '@shared/pos-env';
import { hataKaydet } from './lib/hata-kaydi';
import { installedVersion } from './lib/surum';
import { etiketTemeli } from './services/etiket-raf';
import { etiketKoprusuAyarla, etiketKoprusunuDurdur } from './services/etiket-yazici';
import { belgeGunlugunuEsitle } from './services/stok-belge-gunlugu';
import { acilistaMagazaBarkodlari } from './services/urun-katalogu';

runMigrations();
// Bu sürümden önce kurulmuş kasada siteden gelen ürünlerin site kimliği kendi sütununa kopyalanır (bir kez; sonraki
// açılışlarda yazacak satır kalmaz). Site kimliğini okuyan her şeyden (seçenek profili, eşitleme, satış) önce
const siteKimligi = fillSiteMenuIds();
if (siteKimligi) console.log(`Ürünlerin site kimliği ayrı sütuna yazıldı: ${siteKimligi} ürün`);
// Çok şubeli sürümden önce kurulmuş kasa (geçmişi var, şube satırı yok) eski varsayılan şubesiyle sürer: `marina`.
// Veritabanı başına bir kez: yeni kasanın sonraki açılışları dokunulmaz (şubesi ladmin kurulumundan)
if (eskiKasaSubesiniYaz()) console.log('Şube kimliği eski varsayılandan kalıcı yazıldı: marina');
if (seedIfEmpty()) console.log('İlk kurulum: köşk masa planı, site menüsü ve örnek personel yüklendi; AsilPOS deneme modunda (satışlar gerçek sayılmaz)');
upgradeRoleSets();
upgradeStoredSettings();
upgradeOptionProfiles();
// Menünün kaynağı veri klasörüne (guncelleme/menu-kipi.json): güncelleyici ve kurulum dosyaları kasanın kipini bilmeyen
// sürümü kurmaz (MO-51a). Kip değişince yeniden yazılır (sync/panel-menu.ts)
menuKipiDosyasi();
// Şube profili varsayılan değilse profil seviyesi veri klasörüne (guncelleme/profil.json): güncelleyici ve kurulum
// dosyaları profili uygulayamayan sürümü kurmaz; profil varsayılansa dosya silinir (sync/panel-profil.ts)
profilSeviyesiDosyasi();
// Para biçimi şube profilinden (KP-5a): denetim, bildirim ve hata metinlerindeki tutar ile adisyon hesabının kesri; profil
// yoksa Türk lirası. Profil değişince yeniden kurulur (sync/panel-profil.ts)
paraProfiliniKur();
// Mağaza kasasında kafe döneminden kalan barkodlar okutmanın biçimine (KP-14; bir kez, sonra yazacak satır kalmaz; kafede
// hiçbir şey)
const barkodlar = acilistaMagazaBarkodlari();
if (barkodlar) console.log(`Mağaza barkodları okutmanın biçimine çevrildi: ${barkodlar} ürün`);
// Etiket basımı açık mağazada raftaki etiketlerin temeli (bir kez): eşitleme yeni fiyat getirmeden önce, bugünkü fiyatlarla.
// Yazılamazsa kayda düşer, kasa yine açılır
const temel = etiketTemeli();
if (temel) console.log(`Raftaki etiketlerin fiyatı bugünkü fiyatla başladı: ${temel} ürün`);
// Bekçinin buluttan geri yükleme sonucu denetim kaydına (bir kez)
recordRestoreResult();
// Kasada hangi stok belgelerinin durduğu veri klasörüne: veritabanı bir yedeğe dönünce de bilinir (belge uygulanmamış kasada dosya yok)
belgeGunlugunuEsitle();
// Önceki sürüme dönüşün sonucu kayda (yapılmadıysa) ve elle yeni sürüm kurulduysa kalmış sabitleme kalkar (GERİ1)
acilistaDonus();
// Kasa bilgisayarı modu: yeni kurulumun işareti (program klasörü yokken kurulan bilgisayar) modu açar; üstüne kurulum ve
// güncelleme işaret bırakmaz, var olan kasada (Marina) mod kapalı kalır (lib/kasa-bilgisayari.ts)
const yeniKurulum = yeniKurulumIsaretiniAl();
if (yeniKurulum) console.log(yeniKurulum);
// lafmaliyet anahtarı değiştiyse (ladmin'in yeni kurulum bağlantısı, Bağlantı bilgileri): şube retiyle bekleyen günler hemen
const yenidenDenenen = lafmaliyetBaglantisiDegisti();
if (yenidenDenenen) console.log(`lafmaliyet bağlantısı değişti: şube retiyle bekleyen ${yenidenDenenen} gün yeniden gönderilecek`);

const app = createApp();

const server = serve({ fetch: app.fetch, port: env.port, hostname: env.host }, (info) => {
  const lan = Object.values(networkInterfaces())
    .flat()
    .filter((n) => n && n.family === 'IPv4' && !n.internal)
    .map((n) => `http://${n!.address}:${info.port}`);
  console.log(`AsilPOS sunucusu hazır: http://localhost:${info.port}${lan.length ? `  ·  ağdan: ${lan.join(', ')}` : ''}`);
});

startJobs();
// USB etiket yazıcısının köprüsü: yalnız etiket basımı açık mağazada (kafede süreç başlamaz)
etiketKoprusuAyarla();

/**
 * Düzgün kapanış: veritabanı kapanınca WAL ana dosyaya yazılır, veritabanı dosyası tek başına da eksiksiz olur. Windows'ta
 * bekçi sinyal gönderemez (süreci sonlandırmak kapanış kodunu çalıştırmaz); ona standart girdiden "kapat" yazar
 * (ASILPOS_STDIN_CONTROL=1).
 */
let closing = false;
function shutdown() {
  if (closing) return;
  closing = true;
  stopJobs();
  etiketKoprusunuDurdur();
  server.close();
  try {
    sqlite.close();
  } catch {
    /* zaten kapalı */
  }
  process.exit(0);
}
for (const sig of ['SIGINT', 'SIGTERM', 'SIGBREAK'] as const) process.on(sig, shutdown);
// Hata kaydı (HK1): yakalanmamış hata ve sahipsiz söz (Promise) reddi kayda düşer. `uncaughtExceptionMonitor` yalnız izler:
// Node'un çökme davranışı (bekçinin yeniden başlatması) değişmez; kayıt zaman uyumlu yazılır, süreç ondan sonra kapanır
process.on('uncaughtExceptionMonitor', (err, origin) => {
  const e = err instanceof Error ? err : null;
  hataKaydet({ kaynak: 'surec', ileti: e ? `${e.name}: ${e.message}` : String(err), yer: origin === 'unhandledRejection' ? 'sahipsiz söz reddi' : 'yakalanmamış hata', yigin: e?.stack, kod: 'K-900', surum: installedVersion().version });
});
if (posEnv(process.env, 'STDIN_CONTROL') === '1') {
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (d) => String(d).includes('kapat') && shutdown());
}
