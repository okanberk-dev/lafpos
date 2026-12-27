# Tarayıcı demosu (lafpos.vercel.app/demo)

Kasa ekranlarını kurulum yapmadan denemek için: gerçek AsilPOS sunucusu (aynı uçlar, yetkiler, hesap ve denetim
kaydı) tarayıcının içinde çalışır. AsilPOS Uzaktan'la (salt okunur patron görünümü, kafeden gelen özet) ilgisi
yoktur; ayrı adres, ayrı veri.

## Nasıl çalışır

- `npm run build:demo` (`vite build --mode demo`) arayüzle birlikte sunucuyu da paketler: `dist/web/demo`. Yalnız
  Vercel derler (`vercel.json`, `/demo/*` buraya yönlenir); kasa derlemesine (`npm run build`) ve Windows paketine
  girmez. Oturum jetonu ayrı anahtarda (`asilpos.demo.token`): aynı alan adındaki Uzaktan'ı düşürmez.
- Veritabanı sql.js (WASM SQLite). `demo/db.ts` `server/db/client.ts`'in yerine geçer; göçler (`drizzle/*.sql`)
  ve kurulumdaki menü pakete gömülür. Yazan istek yanıtını veritabanı IndexedDB'ye kaydedildikten sonra alır.
  Kayıt önceki bir iş gününden kaldıysa demo yeni günle açılır (dünden açık gün satışı durdururdu).
- Arayüzün `/api/*` istekleri ağa çıkmaz, sayfadaki `app.fetch`'e gider (`demo/runtime.ts`); canlı olaylar da
  aynı yoldan (SSE). Dış sistemlere (laffogato, lafmaliyet, Uzaktan) istek gitmez; ürün görselleri sitenin
  küçültme ucundan gelir.
- Node modüllerinin karşılıkları `demo/shims/` altında; hangi modülün neye çevrildiği `demo/vite-plugin.ts`'te.
- Birden çok sekme (kasadan açılan müşteri ve çağrı ekranı): sunucuyu biri çalıştırır, diğerleri isteklerini
  ona iletir; o sekme kapanınca sıra diğerine geçer (`demo/tabs.ts`).
- İlk açılışta örnek gün kurulur (`demo/scenario.ts`): gün açık, kapanmış satışlar, açık masalar, mutfakta
  bekleyen kalemler, çalışan karaoke sayacı.
- PIN yok: son seçilen rolle (ilk açılışta Patron) girilir; üstteki şeritten rol değişir. Yetkili onayında PIN
  yerine "Müdür onaylasın" düğmesi. "Sıfırla" bu tarayıcıdaki demo verisini siler.
- Şeritte **servis modu** (masaya servis, yarı self, self) ve **Platform siparişi** (Yemeksepeti, Getir, Trendyol Go
  deneme siparişi; üstteki onay şeridinden kabul edilir, platformun otomatik kabulü Yönetim › Paket platformları'nda
  açılırsa koşulları tutan sipariş kendiliğinden kabul edilir). İkisi de patron adına kısa bir oturumla yapılır.
- Kafe bağlanmamışken ve üyelik kapalıyken `lafpos.laffogato.net` doğrudan demoyu açar; uzaktan görünüm (örnek özet)
  `?uzaktan=1` ile. Üyelik açıksa (`ASILPOS_UYE_EPOSTA`) giriş ekranı görünür, demo orada "Demoyu dene" bağlantısıdır.
- **İki çeşit** (KP-25a): şeritteki "Demo çeşidi" kafe (profilsiz Türkiye kafesi, yukarıdaki ilk gün) ile mağaza
  arasında geçer. Seçim bu tarayıcıda (`asilpos.demo.cesit`), her çeşidin veritabanı IndexedDB'de ayrı anahtarda
  (`demo/store.ts`; kafeninki eski anahtarında): geçiş veriyi silmez, bütün sekmeler yeni çeşitle yeniden açılır.
  "Sıfırla" yalnız açık çeşidin verisini siler.
- Mağaza (`demo/magaza-senaryosu.ts`): kasa Asil yönetim panelinden kurulmuş gibi açılır. Perakende profili (ev ve
  yaşam, şilin, İngilizce, KDV kodları, barkod, M-Pesa, stok, iade) gün kapalıyken uygulanır, kurulum temizliği
  (`server/sync/sitesiz-kurulum.ts`) kafenin menüsünü, masalarını ve garson ile bar ekranı hesaplarını kaldırır, ödeme
  türlerini Cash, Card, M-Pesa yapar; açık hesaplar Owner, Manager, Cashier. İlk gün gerçek uçlardan: 13 ürünlük
  katalog, gün açık (açılış nakdi KES 5,000), nakit, kart ve M-Pesa ile kapanmış beş satış. Satış ekranında okuyucuyla
  satış (barkodlar 20… mağaza içi aralığında), Siparişler › kapananlardan iade, İşlemler › Print labels (deneme
  yazıcısı; iki ürün indirimde) ve gün sonu İngilizce denenir. "Bath Towel 70x140" aranınca son bilinen yeri de yazar. Şeritte
  servis modu ve platform siparişi yok (mağazada kapalı). Bütün veri uydurmadır: ürün, fiyat, işlem kodu ve mağaza adı
  gerçek bir işletmenin değildir.
- Şeridin ve rol seçiminin metinleri sözlükten (`demo.*`): mağaza demosu İngilizce. "Demo açılamadı" ekranı sunucu
  açılmadan çıktığı için Türkçe.

## Denetim

- `npm test`: sunucu testlerinin hepsi bir de sql.js ile koşar (vitest "sqljs" projesi); demonun parçaları
  `tests/demo-runtime.test.ts`, ilk gün `tests/demo-gunu.test.ts`, mağazanın kurulumu ve ilk günü (satış, iade, gün
  sonu dahil) `tests/demo-magaza.test.ts`.
- `npm run e2e`: demoyu kendisi derler; tarama ve akışlar (`e2e/demo.mjs`): PIN'siz açılış, ödeme ve yenileme,
  rol ve onay, iki sekme, sıfırlama; mağaza çeşidine geçiş, okutup satış, iade, gün sonu ve kafeye dönüş.
- Yerelde: `npm run dev:demo` → http://localhost:5173/demo/
