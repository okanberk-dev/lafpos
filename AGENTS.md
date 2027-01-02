# AsilPOS: çalışma kuralları

Bu repoda çalışan her ajan ve geliştirici için.

## Okunacaklar

1. `docs/02-PLAN.md`: mimari, veri modeli, dalgalar.
2. `docs/03-ENTEGRASYON.md`: laffogato ve lafmaliyet ile sözleşme. Burada olmayan alan sistemler arasında gitmez.
3. Arayüze dokunacaksan `DESIGN.md` (AsilPOS Pano: finans panosu ölçüleri AsilPOS kimliğinde; Inter, sis beyazı zemin ve turuncu, gecede sitenin gecesi, açık ray (gecede mürekkep) ve ortalı sekmeler, Raporlar'ın saç telli kartı her ekranda, mürekkep ana eylem ve turuncu ok halkası, kasa ekranları, yönetim paneli, telefon ve tablet) ve `PRODUCT.md`.
   Yönetim paneline alan eklerken `build-admin-panel`, telefona uyarlarken `impeccable` skill'i
   (`docs/SKILLS.md`).

## Kurallar

1. **Para kuruş tam sayıdır.** Hesap yalnız `shared/order-calc.ts` ve `shared/money.ts` ile yapılır; sunucu
   her yazmada toplamları yeniden hesaplar, istemcinin gönderdiği tutara güvenilmez.
2. **Fiyatlar KDV dahildir.** KDV oranı satış anında kaleme dondurulur; ürünün oranı sonradan değişse de
   eski kalem değişmez.
3. **Yetki sunucuda denetlenir.** Her uç `requirePermission` ile korunur; istemcideki gizleme yalnız kolaylık.
   Personel maliyet ve kârı görmez (`rapor.maliyet`). Rol yetki setleri ayarlarda (`rolePermissions`,
   Yönetim › Roller ve yetkiler); patron rolü kilitli. `kasa.rakam` yoksa kasa uçları ara raporu ve beklenen
   nakdi göndermez (kör kasa).
4. **Hassas işlem denetim kaydına yazılır:** iptal, ikram, indirim, ödeme iptali, yeniden açma, kasa
   hareketi, gün sonu, fiyat değişikliği, senkron.
5. **Her yazma işlemi tek veritabanı işlemidir** ve bittikten sonra `bus.publish` ile ilgili konuya olay yayar.
6. **Senkron bütçesi:** laffogato'nun imzalı uçlarına 5 dakikadan sık otomatik istek yok; istisnalar sürüm sinyali
   (`/api/pos/orders/version`, 20 sn; site veritabanını yalnız bir yazımdan sonra, şubenin özeti için okur) ve onun
   değişen işaretinin tetiklediği çekimler (siparişler; imzalı menü gün açıkken en sık 60 sn; herkese açık menü işarete
   bağlı adresle dahil: `?branch=<şube>&m=<işaret>`, ETag'siz, işaret başına bir kez), çünkü veritabanı o yazımla zaten
   uyanıktır; ayrıca şubenin fiyat anında bir imzalı menü okuması (sitenin `nextPriceAt`'i; zorunlu eşitlemelerle arası
   en az 60 sn) ve kasa yeniden başlayınca bir kez. Herkese açık menü ucu kasanın şubesiyle ve ETag ile, gün açıkken 15
   dakikada bir çekilir, gece hiç; CDN'deki liste bayatsa (panelde satışta kalem listede yok, yeni ürün dahil) 2 dakika
   sonra bir kez, aynı durum için bir kez. `.env`'de `LAFFOGATO_URL` yoksa siteye hiç istek gitmez (varsayılan kapalı).
   Asil yönetim panelinin menü ucu (`GET /api/panel/pos/menu`) kendi zamanlayıcısıyla yoklanmaz: yalnız değişen menü
   işaretiyle çekilir (sitenin sürüm sinyalindeki `panel` alanı, AsilPOS Uzaktan'a canlı özet itmesinin yanıtındaki
   `menu` alanı ya da 10 dakikalık bağlantı sorusunun yanıtı; ilk ikisi alan geldikçe, eski site, eski bulut ya da işaret
   göndermeyen panelde yalnız bağlantı sorusu), işaret başına bir kez, koşullu (ETag) ve zorunlu eşitlemeler
   arası en az 60 sn; aynı değişikliği getiren iki tetik tek çekim; ayrıca gün açılınca, kasa yeniden başlayınca ve şubenin
   fiyat anında birer kez. Gün kapalıyken çekilmez; tek istisna: mağaza kasasında ürünü kasada olmayan stok belgesi
   (`urun_yok`) beklerken ya da biten sayımın sonucu hesaplanmadan önce, sayılan bir ürün kasada yoksa, bağlantı sorusunun
   yanıtındaki işaret uygulanandan farklıysa; yine işaret başına bir kez ve en az 60 sn arayla. Sürüm sinyali kip
   `karma` ya da `panel` iken gün açıkken bu işaret için de okunur; Uzaktan itmesi şubeyi söyler, yeni istek ve yeni Upstash komutu yoktur. Panel bağlantısı yoksa ya da
   şubenin kipi `site` ise hiç istek gitmez. Geçiş döneminde (`karma`) kendiliğinden geçiş raporu (GEÇ-OTO) gün açıkken
   işaret değişince, panele son gidenin üzerinden 20 saat geçince (gün kapalıyken de, günde en çok bir), raporlar arası
   en az 15 dakika (az önce uygulanan listenin işaretiyse menü
   ucuna yeniden gidilmez; sitenin imzalı menüsü bir kez); panel `panel` isteyince gün kapalıyken kendiliğinden geçiş
   denemesi (listenin tamamı ve sitenin imzalı menüsü) gün kapanınca ve saatte en çok bir. Panelin ModPOS dönemi ucu
   (`GET /api/panel/pos/modpos-gunler`) kendiliğinden iş günü başına bir kez, bağlantı sorusunun yanıtındaki ModPOS
   işareti (`modpos.isaret`) değişince işaret başına bir kez ve başarısız denemeden 30 dakika sonra çekilir; başarısız
   kendiliğinden deneme iş günü başına en çok 4 (henüz denenmemiş yeni işaretin tek denemesi bu sayıya bakmaz),
   çekimler arası en az 5 dakika (docs/03-ENTEGRASYON.md §4.5). Mağaza kasasında panelin stok belgeleri
   (`GET /api/panel/pos/stok/belgeler`) kendi zamanlayıcısıyla yoklanmaz: bağlantı sorusunun ya da kısa stok sorusunun
   (`GET /api/panel/pos/stok/isaret`; aralığını panel söyler: iş sürerken 3, açık iş durmuşken 15, yokken 60 sn; gün
   kapalıyken, süren iş yoksa sormaz; 404, 401, 409 ve 503'te bir saat, 429'da `Retry-After`, ağ
   hatası ve 5xx'te 30 sn'den 15 dk'ya) yanıtındaki `stok` işareti değişince, işaret başına bir kez çekilir (sayfa başına bir; başarısızlıkta 2 dk, 10 dk, sonra bağlantı sorusu
   başına bir; 401, gövdesiz 404, 409 ve 503'te saatte bir, 429'da `Retry-After` kadar); ayrıca derleme ya da seviye
   değişince ve ürünü kasada olmayan belge beklerken menü uygulanınca ve gün açılınca birer kez, Yönetim › Stok açılınca
   en sık 60 sn, "Panelden belgeleri al" ile en sık 30 sn; gün kapalıyken de (gece sayımı). Kısa sorunun getirdiği biten
   sayımda kasada olmayan ürün varsa menü işareti için bağlantı sorusu o turda bir kez sorulur. Panelin belge arşivi ayrıca "Eksik stok
   belgelerini geri getir" penceresi açılınca ve geri getirirken birer kez okunur. Stok özeti gün kapanınca,
   belge uygulamasından sonra ve deneme bitince birer kez; sonuç, durum ve uygulandı bildirimleri giden kutusundan gider.
   Kasadan depo transferi (satışta yetkilinin onayladığı taşıma) taşıma başına bir bildirimdir, giden kutusundan gider.
   Kafe kasasında, stok kapalıyken ya da panel bağlantısı yokken hiç istek gitmez (docs/03-ENTEGRASYON.md §4l).
7. **Online ödenmiş sipariş tahsil edilmez** ve lafmaliyet satış listesine girmez.
8. **Arayüz metinleri Türkçe ve doğal**; İngilizcesi `shared/dil` sözlüğünden gelir (`t('ekran.ad')`), İngilizcede eksik
   anahtar Türkçeye düşer. Yeni ekran metni sözlükle yazılır. Başlıklarda sonda nokta yok ve dokunmatik hedefler en az
   44 px; ikisi de iki dilde geçerli.
9. Şema değişince `npm run db:generate` ile göç üretilir ve commit'lenir; elle SQL yazılmaz. Düzenleme (PATCH)
   gövdesi `patchOf(şema)` ile doğrulanır, `.partial()` ile değil: Zod 4'te `.partial()` varsayılanları uygular,
   gönderilmeyen alan varsayılanla ezilir (`tests/review-fixes.test.ts` denetler).
   Göç yalnız ekleme olursa (yeni tablo, boş bırakılabilir ya da varsayılanlı sütun, dizin) önceki sürüme bilinçli dönüş
   (GERİ1, docs/03-ENTEGRASYON.md §4g) o göçün üstünden açık kalır; silme, ad değiştirme, veri değiştirme ya da zorunlu
   sütun dönüşü o göçten öncesine kapatır (`tests/geri-donus.test.ts` bugünkü göçlerin hepsini uyumlu bekler: böyle bir göç
   yazan testi bilerek değiştirir).
10. Commit öncesi: `npm run typecheck && npm test`. Arayüze dokunduysan ayrıca `npm run build && npm run e2e`
    (telefon, küçük telefon, dikey ve yatay tablet, bilgisayar, küçük ve dokunmatik kasa bilgisayarı, yatay telefon ve
    koyu temada tarama ve akışlar; 44 px altı hedef, yatay taşma, kırpılan ya da ulaşılamayan düğme hata sayılır).
11. Yeni ekran ya da yönetim bölümü `e2e/run.mjs` `ROUTES`'a eklenir (`tests/ui-rules.test.ts` denetler).
12. Sunucu çalışırken diskten dosya okuyan yeni kod (göç, anlık görüntü gibi; yolu `ROOT`'tan) Windows paketine
    de girer: `scripts/kasa/windows/kurulum/derle.mjs`. `npm run kurulum:windows` paketi açıp dener.
13. Sunucu tarayıcı demosunda da çalışır (`docs/DEMO.md`): yeni Node modülü ya da disk okuması `demo/`'da karşılık
    ister (`demo/vite-plugin.ts`, `demo/shims/`). Sunucu testleri sql.js ile de koşar; demo bozulursa `npm test`
    düşer.

## Sürüm ve sürüm notları

- Kullanıcıya dönük her PR sürümü artırır: özellik ikinci hane (`0.4.0` → `0.5.0`), düzeltme üçüncü hane (`0.4.0` → `0.4.1`).
  Birinci hane yalnız sahibin kararıyla. Sürüm tek yerde, `package.json` `version`'dadır; kasa, kurulum dosyası, Merkez ve
  AsilPOS Uzaktan onu oradan okur (`package-lock.json`'ın ilk iki `version` alanı da güncellenir).
- Aynı PR `CHANGELOG.md`'ye kullanıcının anlayacağı sade Türkçe bir satır ekler (en yeni sürüm üstte; teknik ad, dosya adı
  ve PR numarası yazılmaz; "lafmaliyet" ve "ladmin" yerine "Asil yönetim paneli"). Ana dal sizden önce aynı sürüme çıktıysa
  sürümü yeniden artırın ve satırı yeni başlığa taşıyın; bir sürüm başlığına yalnız o sürümü artıran PR satır yazar.
  Başlığın tarihi sürümün çıktığı gündür.
- Sürüm adı yalnız görünür ve etikettir: güncelleme, kurulum ve Merkez kararı derleme numarasına (`build`, commit zamanı)
  bakar (`planUpdate`, `merkezCap`, `updateAskFor`; `tests/surum.test.ts`). Sürüm adını artırmak güncellemeyi hızlandırmaz
  ve geciktirmez; sürümü artırmayı unutmak da güncellemeyi engellemez.
- **Menü kipi seviyesi:** kasanın menü kiplerini uygulama biçimini değiştiren PR (yeni kip; bir kipin anlamı: site
  eşitlemesinin daralması, ürün kilidi, ters etiketleme; `panel.menu` kaydının şeması) `shared/panel-menu.ts`
  `MENU_KIP_SEVIYESI`'yi ve guncelle.mjs'deki kopyasını bir artırır; yeni kip `UYGULANAN_KIPLER`'e ve guncelle.mjs
  `MENU_KIPLERI`'ne birlikte eklenir. Menüsü panelden gelen kasa seviyesi kendisininkinden düşük derlemeye inmez; o PR geri
  alınırsa seviye de düşer (docs/03-ENTEGRASYON.md §4f "Menü kipini bilmeyen sürüme inilmez").
- **Profil seviyesi:** para, vergi, vergi bildirimi ve stok davranışını şube profiline bağlayan PR `shared/profil.ts`
  `PROFIL_SEVIYESI`'yi ve guncelle.mjs'deki kopyasını bir artırır. Profili varsayılan olmayan kasa seviyesi kendisininkinden
  düşük derlemeye inmez, dönmez, Merkez'den almaz; profili varsayılan olan kasada denetim hiçbir şeyi engellemez. O PR geri
  alınırsa seviye de düşer (docs/03-ENTEGRASYON.md §4f "Şube profilini bilmeyen sürüme inilmez").
- CI'ın "sürüm uyarısı" işi (zorunlu değil, iş düşmez): `src/`, `server/`, `shared/` ya da `api/` değişip sürüm ana daldakinden
  büyük değilse, ya da `CHANGELOG.md` değişmediyse PR'a uyarı yazar. Yalnız belge, test ya da betik değişen PR sürümü artırmaz.

## Git

- Her iş ayrı dal ve ayrı PR. Dal adı kısa bir konu adıdır, `claude/` ile başlamaz. `main`'e doğrudan push yok.
- PR squash ile birleşir; başlığı Türkçe ve kullanıcıya dönük tek cümledir, çünkü kasada güncelleme notu olarak görünür.
  Yalnız "denetim" (ve Windows yollarına dokunulduysa "windows") yeşilken birleşir. Main'e giren her commit canlı kasaya
  güncelleme olarak gider.
- Commit iletisinde ve PR başlığında yapay zekâ izi olmaz: `Co-Authored-By`, "Generated with" satırı ya da model adı yazılmaz.
  "iz denetimi" işi bu kuralı CI'da denetler; kırmızıysa commit'i RiosenBeq kimliğiyle yeniden yazın. PR açıklamasının
  sonundaki araç imzası serbesttir.
- `data/` ve `.env` asla commit'lenmez.
