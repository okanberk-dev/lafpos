> **Ek (çalışma belgesi, 9 Aralık 2026).** Tasarımın dayandığı keşif raporu; bağlayıcı olan plandır.

# Dış araştırma: perakendede barkodla sayım, tarayıcıda barkod, Kenya'da fatura bağlantısı, Paraşüt

Tarih: 9 Aralık 2026. Yalnız okuma ve web araştırması; depolarda hiçbir şey değişmedi.
"Doğrulanmadı" yazan yerler kaynağa bağlanamadı ya da kaynaklar çelişti.
Dış isteklere mağaza ya da sahip adı konmadı.

## Kısa sonuç

1. **Sayım:** Tanınmış ürünlerin hepsinde aynı iskelet var: sayım belgesi açılır (tam ya da bölüm/döngüsel),
   telefon ya da el okuyucusuyla okutulur (her okutma +1, adet tuşla da girilir), birden çok kişi aynı sayıma
   katılır, sayan "incelemeye gönderir", yönetici beklenen ile sayılanı yan yana görüp satır satır onaylar ya da
   reddeder, onay geri alınamaz ve her fark bir düzeltme kaydı olarak yazılır. Beklenen adet sayana varsayılan
   olarak gösterilmez (kör sayım). Tam sayımda sayılmayan kalemler sıfırlanır; döngüsel sayımda dokunulmaz.
2. **Tarayıcıda barkod:** Kasa bilgisayarında (Windows) en güvenilir yol klavye gibi çalışan USB/Bluetooth okuyucu
   (HID). Telefonda kamera: Android Chrome'da yerleşik `BarcodeDetector` var; iPhone Safari'de 2026 sonunda hâlâ
   kapalı, Windows/Linux masaüstü Chrome'da hiç yok. Yedek olarak bakımı süren `barcode-detector` (MIT, ZXing-C++
   WebAssembly) çoklu doldurucu öneriliyor; html5-qrcode ve zxing-js bakım kipinde.
3. **Kenya'da fatura:** Kenya'da her işletme (KDV'ye kayıtlı olmayan dahil) eTIMS faturası kesmek zorunda; yani
   "fatura bağlantısı kendiliğinden olmasın" yasal yükü kaldırmaz, yalnız AsilPOS'un yapmadığı anlamına gelir.
   Mağaza bağlantıyı açmazsa eTIMS'i KRA'nın kendi kanallarıyla (eTIMS Client, Lite, portal) ayrıca yürütür.
   "Kendi hesabını bağla" için en temiz aday **Zoho Books** (KRA onaylı OSCU entegratörü, OAuth 2.0 API);
   ikinci aday **Odoo** (KRA onaylı, Kenya yerelleştirmesi). QuickBooks ve Xero KRA listesinde yok.
4. **Paraşüt:** Türkiye'ye özgü (GİB e-Fatura/e-Arşiv, VUK). Fatura döviz türü yalnız TL, USD, EUR, GBP; KES yok.
   Kenya şubesi için anlamsız; Kenya profilinde varsayılan kapalı olmalı.

---

## A. Perakende mağazada barkodla stok sayımı

### A.1 Sayım türleri

| Tür | Ne | Ne zaman | Sayılmayan kalem |
|---|---|---|---|
| Tam sayım | Şubedeki her kalem, bir seferde | Açılışta, yıl sonunda, büyük fark şüphesinde | Onayda **sıfıra çekilir** (Square, Lightspeed X-Series) |
| Döngüsel (cycle) sayım | Küçük bir alt küme (bölüm, kategori, raf, tedarikçi) | Sürekli; her varyant yaklaşık 90 günde bir (Square önerisi) | **Dokunulmaz** |
| Kısmi sayım | Döngüselin elle seçilmiş hâli | Şüpheli kalem, yeni gelen mal | Dokunulmaz; listede kalan sayılmamışları çıkarmak gerekir (Lightspeed uyarısı) |
| Açılış sayımı | İlk tam sayım; sistemdeki stok bundan doğar | Mağaza sisteme geçerken bir kez | Hepsi sayılan değerle başlar |

- Square: tam sayımda sayılmayan varyantlar onayda sıfırlanır; döngüsel sayım bunu yapmaz; her varyantı en az 90 günde bir sayma önerisi ([Square 7401](https://squareup.com/help/us/en/article/7401-inventory-counting-with-square-for-retail)).
- Lightspeed X-Series: sayılmamış kalem varken tamamlanırsa "bu kalemler 0 olacak" uyarısı verir; kısmi sayımda listede her zaman kalem kalır, çıkarılmalı ([Lightspeed Partial Inventory Counts](https://x-series-support.lightspeedhq.com/hc/articles/360000308015-Partial-Inventory-Counts)). Lightspeed Retail (R-Series) belgesi ise sayılmayanlara dokunmadığını, istenirse "Zero Selected Items" ile sıfırlandığını söylüyor ([Lightspeed Retail](https://retail-support.lightspeedhq.com/hc/articles/229129948)). İki ürün sürümü farklı davranıyor: **en iyi uygulama, sıfırlamayı açık bir seçim yapmak.**
- Yalnız döngüsel sayıma güvenen işletmede zamanla net kayıp birikir; arada tam sayım gerekir; bir kez sağlam tam sayım yapıp döngüsele geçmek yaygın ([Infor](https://docs.infor.com/csi/2026.x/en-us/csbiolh/inventory_user_cl_sl/lsm1454144394136.html), [Shopify blog](https://www.shopify.com/blog/cycle-count)).

### A.2 Akış (ürünlerin ortak ilkeleri)

1. **Sayım belgesi** açılır: tür (tam/döngüsel), şube, kapsam süzgeci (kategori, bölüm, tedarikçi, raf). Shopify Stocky: kapsam dışı ürün okutulursa uyarı, satırdan silinebilir ([Stocky stocktakes](https://help.shopify.com/en/manual/products/inventory/stocky/stocktakes)).
2. **Görev atama:** Odoo ve Zoho Inventory'de yönetici sayımı yere ve ürüne göre kişiye atar; kişi yalnız kendine atananı görür ([Odoo 19 barkod sayımı](https://www.odoo.com/documentation/19.0/applications/inventory_and_mrp/barcode/operations/adjustments.html), [Zoho Inventory stock counts](https://www.zoho.com/inventory/help/items/stock-counts.html)).
3. **Okutma:** her okutma +1; çok adetli kalemde adet tuşla girilir; aynı kalemi yeniden okutmak sayıyı artırır (Lightspeed, Shopify, Square, Oracle Xstore aynı).
   Odoo'da önce **yer (raf) barkodu**, sonra ürün okutulur; "tüm yeri say" seçeneği o rafta okutulmayanları sıfıra çeker.
4. **Çok kişi:** aynı sayıma birden çok cihaz katılır, her satırda "kim saydı" tutulur (Shopify "Counted by", Square aynı oturuma ikinci cihaz katılır; Square'de yalnız tam sayımda) ([Shopify](https://help.shopify.com/en/manual/inventory-and-locations/inventory-counts/performing-and-reviewing-counts), [Square](https://squareup.com/help/us/en/article/7401-inventory-counting-with-square-for-retail)).
5. **Kör sayım:** sayan beklenen adedi görmez. Odoo'da varsayılan gizli, yönetici açabilir; Zoho'da sistem adedini yalnız yetkili görür ([Odoo](https://www.odoo.com/documentation/19.0/applications/inventory_and_mrp/barcode/operations/adjustments.html), [Zoho](https://www.zoho.com/inventory/help/items/stock-counts.html)). Eğitimsiz sayan kör sayımı atlıyor uyarısı ([PackageX](https://packagex.io/blog/cycle-counting-best-practices), satıcı içeriği).
6. **Ara kayıt:** sayım her okutmada kaydedilir, duraklatılıp sürdürülebilir (Shopify, Square).
7. **İncelemeye gönder → onay:** sayan "incelemeye gönderir"; yönetici beklenen/sayılan/fark sütunlarını farka göre sıralar, satır satır onaylar ya da reddeder. Reddedilen satır stoku değiştirmez ve yeni sayımda yeniden sayılır (Shopify). Eksik kalem için inceleme geri çekilip sayım sürdürülür (Square). **Onay geri alınamaz** (Shopify, Square ikisi de uyarıyor).
8. **Düzeltme kaydı:** onaylanan her fark stok hareket geçmişine "sayım farkı" nedeniyle yazılır (Shopify adjustment history; Zoho varsayılan neden "Stock taking results", SMM'ye gider).
9. **Sayım sırasında satış:** iki kalıp var.
   - **Anlık görüntü:** sayım açılırken beklenen adet dondurulur, fark ona göre (Oracle Xstore döngüsel sayım).
   - **Zaman damgası:** her kalemin ilk okutulduğu an saklanır; o andan sonraki satışlar/iadeler farka eklenir (Oracle SIM; Xstore "sayım sırasındaki satış ve iadeler hesaba katılır"). Zoho, onaycıya "sayım sırasında hareket görmüş kalemler"i gösterir ([Oracle Xstore physical count](https://docs.oracle.com/en/industries/retail/retail-xstore-point-of-service/21.0/rpxsg/physical-count-process.htm), [Oracle SIM](https://docs.oracle.com/cd/E12454_01/sim/pdf/160/html/store_user_guide/stock_counts.htm)).
   - Mağaza açıkken sayıma izin verilir ama uyarılır (Xstore). Lightspeed: sayım sırasındaki satış satış geçmişine doğru yazılır; beklenene etkisi belgede yok. Shopify: açıkken sayıyorsan rakamlar oynar, uyar.
   - Depo kaynakları: tam sayımda alan dondurulur; döngüselde yalnız sayılan bölge (mal kabul, transfer, düzeltme durur).
   - **AsilPOS için öneri (çıkarım):** küçük mağazada en sağlamı kalem başına zaman damgası: sayılan adet + (okutmadan sonra o kalemin satışları) ile karşılaştır. Böylece mağaza kapanmadan bölüm bölüm sayılabilir.
10. **Toplu giriş yedeği:** Lightspeed büyük sayımda kâğıt liste ya da CSV/XLSX (ID + adet; ID barkod, SKU olabilir) kabul ediyor.

### A.3 Sayım dışında barkodlu perakende işleri (kısaca)

- **Mal kabul:** gelen sipariş okutularak sayılır; sipariş adedinden farklıysa uyarı, "kaydet" ya da "yeniden say" (Lightspeed Scanner).
- **Etiket:** barkodu olmayan kaleme mağaza içi barkod basılır (bkz. B.5).
- **Ürün bulma / fiyat sorma:** okut, stok ve fiyat gör (ürünlerde yaygın; tek kaynakla doğrulanmadı).

### A.4 Donanım

- **Klavye gibi okuyucu (USB ya da Bluetooth HID):** kasa bilgisayarı için en sorunsuz; tarayıcıda klavye girişi gibi gelir.
- **Telefon/tablet kamerası:** Square iPhone/iPad kamerası, Shopify, Zoho mobil uygulama kamera ya da okuyucu kabul ediyor. Çok kalemli tam sayımda yavaş; döngüsel sayıma uygun.
- **El terminali (Android, dahili okuyuculu, ör. Zebra):** okuyucu "keyboard wedge" ya da DataWedge ile klavye olayı üretir; tarayıcıdaki web uygulaması HID kalıbıyla çalışır ([Zebra DataWedge](https://developer.zebra.com/blog/listening-keypress-events-datawedge)).
- Lightspeed: tarama küçük sayımlar ve cihaza yakın mal için; büyük sayım mobil uygulama ya da dosya ile; onay masaüstünde.

### A.5 Tipik hatalar

- Kalemi atlamak ya da iki kez saymak (Lightspeed uzlaştırma yazısı).
- Varyant karışması: aynı modelin farklı renk/ebadı ayrı barkod; tek barkod okutup adedi elle değiştirmek (ev tekstilinde en olası hata; çıkarım).
- Sayım sırasında satış ya da mal kabul (hayalet fark).
- Kapsam dışı kalem okutmak (Stocky uyarısı bunun için).
- Kısmi sayımı tam sayım gibi tamamlayıp sayılmayanları sıfırlamak (Lightspeed uyarısı).
- Kör sayımın uygulanmaması; sayanın sistem rakamını yazması.
- Okuyucunun klavye düzeni (ör. Türkçe Q/F düzeninde rakam ya da harf kayması) yüzünden yanlış kod (çıkarım, okuyucu ayarıyla ilgili; doğrulanmadı).

---

## B. Tarayıcıda barkod okuma

### B.1 BarcodeDetector API desteği

| Ortam | Durum | Kaynak |
|---|---|---|
| Android Chrome | Var (83+), Google Play Hizmetleri gerekir | [Chrome shape detection](https://developer.chrome.com/docs/capabilities/shape-detection), [MDN BCD](https://chromium.googlesource.com/external/github.com/mdn/browser-compat-data/+/HEAD/api/BarcodeDetector.json) |
| macOS / ChromeOS Chrome | Var (88+) | aynı |
| **Windows / Linux masaüstü Chrome** | **Yok** | aynı |
| **iPhone/iPad (Safari ve iOS'taki tüm tarayıcılar)** | 17+ yalnız deneysel bayrakla, varsayılan kapalı; iOS 18'den beri bayrakla da bozuk raporu | [caniuse](https://caniuse.com/mdn-api_barcodedetector), [WebKit 281848](https://bugs.webkit.org/show_bug.cgi?id=281848) |

Caniuse sayfaları birbiriyle tam tutmuyor; 2026'da Apple'ın açtığına dair duyuru bulunamadı (doğrulanmadı ama olumsuz yönde).
Chrome özelliği yalnız arayüz varlığıyla değil `getSupportedFormats()` içinde istenen biçimle (ör. `ean_13`) sınamayı öneriyor.

### B.2 Yedek kitaplıklar

| Kitaplık | Lisans | Bakım | Not |
|---|---|---|---|
| `barcode-detector` (eski adı `@sec-ant/barcode-detector`) | MIT; altındaki zxing-wasm-build Apache-2.0 | Etkin (3.x sürümleri) | `BarcodeDetector` ile aynı arayüz; ZXing-C++ WebAssembly. Yerel API yoksa devreye girer ([npm](https://npmjs.com/package/barcode-detector), [GitHub](https://www.Github.com/Sec-ant/barcode-detector)) |
| `@zxing/library` (zxing-js) | Apache-2.0 | **Bakım kipinde**: yalnız katkıyla gelen hata düzeltmesi | [GitHub](https://github.com/zxing-js/library) |
| `html5-qrcode` | Apache-2.0 | **Bakım kipinde**, yeni sahip aranıyor; son sürüm 2023 | zxing-js üzerine kurulu ([GitHub](https://WWW.GITHUB.COM/mebjas/html5-qrcode)) |
| `@ericblade/quagga2` | MIT | Etkin görünüyor (belgeler Kasım 2025) | Yalnız 1B barkodlar (EAN, UPC, Code128); QR yok ([GitHub](https://github.com/ericblade/quagga2), [Snyk](https://security.snyk.io/package/npm/%40ericblade%2Fquagga2)) |

Öneri (çıkarım): yerel `BarcodeDetector` varsa onu, yoksa `barcode-detector` çoklu doldurucusunu kullan; WASM dosyası
çevrimdışı için yerelde paketlenmeli (kitaplık varsayılanda CDN'den çekebilir; doğrulanmadı, kurulumda bakılmalı).
AsilPOS kuralı 13 gereği tarayıcı demosunda da çalışması gerekir.

### B.3 Klavye gibi çalışan (HID) okuyucuyla güvenilir okuma kalıbı

Kaynaklar: [onScan.js](https://www.npmjs.com/package/onscan.js), [Zebra keystroke delay](https://docs.zebra.com/us/en/scanners/general/ds4-series/ds4678-prg/radio-communications/hid-host-parameters/keyboard-keystroke-delay.html), [Laracasts](https://laracasts.com/discuss/channels/general-discussion/detect-barcode-scanner-javascript).

1. Okuyucuyu **sonek Enter** (CR, 13) gönderecek şekilde ayarla; bitişi Enter'la anla.
2. Tuşlar arası süre: okuyucu karakterleri ~10 ms'den kısa aralıkla yazar; insan bundan yavaş. Bir eşik
   (ör. 30–50 ms) ve en az uzunluk (ör. 6) ile "okutma" ile "elle yazma" ayrılır. Eşik okuyucuya göre ayarlanmalı;
   Bluetooth'ta gecikme artabilir.
3. Sayfa düzeyinde dinle (odak bir kutuda olmasa da); okutma algılanınca olayı yut ki başka alana yazılmasın.
   İsteğe bağlı önek karakteri de ayırıcı olarak kullanılabilir.
4. Okunan kodun denetim hanesini (EAN-13/UPC-A) doğrula; yanlış okuma ya da klavye düzeni kayması erken yakalanır.
5. Bilinmeyen kodda sesli/görsel uyarı; bilinen kodda kısa onay sesi ve son okutulan kalemin büyük gösterimi.

### B.4 Çevrimdışı sayım (PWA)

- Okutmaları cihazda **IndexedDB kuyruğu**na yaz (her satır: kod, adet, kişi, zaman damgası, cihaz, sayım kimliği).
- **iOS Safari'de Background Sync yok** (caniuse 26.5 dahil; WebKit isteği açık); kuyruğu uygulama açılışında,
  `online` olayında ve `visibilitychange`'te boşalt ([caniuse](https://caniuse.com/wf-background-sync), [firt.dev](https://firt.dev/notes/pwa-ios/), [Workbox #2516](https://github.com/GoogleChrome/workbox/issues/2516)).
- Ürün kataloğunun (barkod → kalem) bir kopyasını cihazda tut; bilinmeyen kod çevrimdışıyken de kaydedilir, sonra eşlenir.
- Sunucuya gönderimde her okutma için tekil kimlik ver (aynı kayıt iki kez gelirse bir kez sayılsın). Çıkarım; ürünlerin
  "çok cihaz aynı sayım" davranışıyla uyumlu.

### B.5 Barkod türleri ve mağaza içi etiket

- Hazır ürünlerde **EAN-13** (ya da UPC-A); kutu/koli ve iç kodlarda **Code128** yaygın.
- Barkodu olmayan kalem için GS1 **"sınırlı dolaşım numarası" (RCN), önek 20–29**: EAN-13 içinde, yalnız şirket ya da
  bölge içinde geçerli; yapısını ülkenin GS1 üye kuruluşu belirler ([GS1 RCN](https://www.gs1.org/docs/barcodes/GSCN-23-006-RCN.pdf), [GS1 20–29 özeti](https://www.gs1.org/docs/barcodes/SummaryOfGS1MOPrefixes20-29.pdf)).
  GS1 Kenya'nın 20–29 aralığını nasıl böldüğü **doğrulanmadı**; özet belgede bakılmalı. Avusturya örneği: önek 20 mağaza
  içi numaralama, standart denetim hanesi ile.
- Alternatif: mağaza içi etikette Code128 ile kalem kodu (SKU). Okuyucular ikisini de okur.

---

## C. Kenya: fatura/muhasebe yazılımları ve KRA eTIMS

### C.1 Yasal çerçeve

- 1 Eylül 2023'ten beri KDV'ye kayıtlı olmayanlar dahil **her işletme eTIMS'e geçmek zorunda** ([KRA eTIMS SSS](https://www.kra.go.ke/helping-tax-payers/faqs/learn-about-etims)).
- 1 Ocak 2026'dan itibaren KRA'nın vergi beyanındaki gelir ve giderleri eTIMS kayıtlarıyla eşleştirdiği iddiası var
  (Greytrix, satıcı içeriği; [Greytrix](https://www.greytrix.com/africa/navigating-kenyas-etims-requirements/)). KRA SSS'si
  gider indirimi için geçerli elektronik fatura istiyor. Tarih **doğrulanmadı**.
- **Sonuç:** Kenya şubesinde AsilPOS fatura bağlantısı kurmasa da mağaza satışlarını eTIMS'e bildirmek zorunda.
  "Kendiliğinden gelmesin, isterlerse eklesinler" isteği yasal yükü değil, **kimin yaptığını** belirler. Kapalıyken
  ekranda bunu belirten tek satırlık bir not yerinde olur (çıkarım).

### C.2 eTIMS'in kendi kanalları

| Kanal | Kim için | Kaynak |
|---|---|---|
| eTIMS Lite (Web, eCitizen) | KDV'ye kayıtsız, az işlemli; başka etkin eTIMS çözümü olmayan | [KRA basın](https://www.kra.go.ke/news-center/press-release/2093-simplified-etims-solutions-for-informal-sector-and-small-businesses), [KPMG](https://assets.kpmg.com/content/dam/kpmg/ke/pdf/tax/2024/Kenya%20Revenue%20Authority%20launches%20eTIMS%20Lite%20platform%20for%20non-VAT%20registered%20taxpayers%20-%20Tax%20Alert.pdf) |
| eTIMS Lite USSD (*222#) | Bireyler, şahıs işletmeleri | aynı |
| eTIMS mobil uygulama ("eTIMS Non VAT") | Az işlemli; yıllık cirosu 5 milyon KES'i aşmayan | [KRA rehber](https://www.kra.go.ke/images/publications/How-to-use-the-eTIMS-Mobile-App---Non-VAT.pdf) |
| Online portal | Yalnız hizmet satan (mal satmayan) | [KRA SSS](https://www.kra.go.ke/component/kra_faq/faqcategory/58) |
| eTIMS Client (masaüstü) | **Mal satan**, çok şubeli olabilir; mağaza için elle yol budur | aynı |
| **OSCU** (Online Sales Control Unit) | Sürekli çevrimiçi fatura sistemi; API ile sistemden sisteme | [KRA S2S](https://www.kra.go.ke/business/etims-electronic-tax-invoice-management-system/learn-about-etims/etims-system-to-system-integration) |
| **VSCU** (Virtual Sales Control Unit) | Toplu faturalayan, her zaman çevrimiçi olmayan sistem; API | aynı |

OSCU/VSCU için: KRA belirtimleri (v2.0), sandbox (`etims-sbx.kra.go.ke`), test, belgelendirme. İşletme **kendisi entegre olabilir**
ya da **KRA onaylı üçüncü taraf entegratör** kullanır; ikisi de belgelendirmeden geçer. Odoo belgesine göre KRA her satış yerini
ayrı şube sayar ve her şube için OSCU ayrı başlatılır ([Odoo Kenya](https://www.odoo.com/documentation/19.0/applications/finance/fiscal_localizations/kenya.html)).
AsilPOS'un kendisi OSCU/VSCU entegratörü olmak isterse KRA belgelendirmesi gerekir; büyük iş.

### C.3 KRA onaylı entegratör listesi (26 Ocak 2026)

Kaynak: [KRA listesi PDF](https://www.kra.go.ke/images/publications/List-of-Approved-eTIMS-3rd-party-integrators-as-at-26th-January-2026.pdf) — 53 entegratör.
Tanınmış yazılımlar: **Zoho** (Zoho Software, "Zoho Online 2.0", OSCU, sıra 45); **Odoo** (Odoo KE, Odoo 16, OSCU; ayrıca
Innovus ve Serpentcs Odoo 16 üzerinden); **Sage 50/100/200/300** (Advatech üzerinden, VSCU); **Microsoft Dynamics**
(Interswitch, Codecs); **SAP Business One** (Eleven Degrees, OSCU); **ERPNext** (Upande, OSCU); **Tally Prime** (OSCU).
Yerel POS ve API ürünleri: Uza Smart (OSCU+VSCU), Hiduka POS, Biashara Box, Digitax, TSL eTIMS API, Smart eTIMS API,
SCL eTIMS API, PesaPal Fiscal, Compulynx Nexx Retail vb.
**QuickBooks ve Xero listede yok.**

### C.4 "Kendi hesabını bağla" biçiminde bağlanabilenler

| Yazılım | eTIMS | Bağlantı (API) | Değerlendirme |
|---|---|---|---|
| **Zoho Books** (Kenya sürümü) | KRA onaylı OSCU entegratörü. Kurulum: Zoho Books'ta cihaz seri no üret, eTIMS portalında hizmet isteği, Zoho desteğinden entegrasyon belirteci. Kalem, müşteri ve faturayı eTIMS'e iter; şube bazlı. eTIMS modülü Zoho Inventory bağlantısı ister ([Zoho KE eTIMS](https://www.zoho.com/ke/books/help/etims)) | **OAuth 2.0**, `organization_id` ile; veri merkezi kullanıcıya göre (`api_domain`), Kenya hesaplarının hangi merkezde olduğu **doğrulanmadı** ([Zoho Books API OAuth](https://www.zoho.com/books/api/v3/oauth/), [Multi DC](https://www.zoho.com/developer/oauth/multi-dc-support.html)) | **En uygun aday**: mağaza kendi Zoho hesabını OAuth ile bağlar; AsilPOS günlük satışı ya da faturaları Zoho'ya yazar, eTIMS'i Zoho yapar. Zoho Inventory de stok tutar: çift stok kaynağına dikkat |
| **Odoo** | KRA onaylı; Kenya yerelleştirmesi eTIMS EDI modülüyle gelir; OSCU başlatma, şube başına | Odoo dış API'si (XML-RPC/JSON-RPC, kullanıcı API anahtarı) — genel bilgi, bu oturumda kaynakla **doğrulanmadı** | Uygun ama Odoo kendi başına tam ERP/POS; küçük mağaza için ağır |
| **QuickBooks Online** | Doğrudan eTIMS **yok**; topluluk yanıtı "uygulama pazarında eTIMS ara" diyor, satıcı adı yok ([QB topluluk](https://quickbooks.intuit.com/community/other-questions-88/etims-invoicing-kenya-376172)) | OAuth 2.0 (genel bilgi, **doğrulanmadı**) | eTIMS için ek üçüncü taraf gerekir; muhasebe bağlantısı olarak olur, eTIMS olarak değil |
| **Xero** | eTIMS uygulaması **bulunamadı** | OAuth 2.0 (genel bilgi, **doğrulanmadı**) | QuickBooks ile aynı |
| **Sage** | Sage 50/100/200/300 Advatech üzerinden onaylı (VSCU); X3/300/Intacct için Greytrix iddiası. Sage Business Cloud Accounting için kanıt yok | Doğrulanmadı | Bulut "bağla" biçimi için zayıf aday |
| **Yerel eTIMS API aracıları** (TSL eTIMS API, Smart eTIMS API, SCL eTIMS API, Digitax, Uza Smart…) | KRA onaylı | Genellikle API anahtarı (her birinin belgesi **doğrulanmadı**) | AsilPOS doğrudan eTIMS faturası kesmek isterse en kısa yol bunlardan biri; muhasebe yazılımı gerekmez |

**Tasarım için çıkarım:** Fatura bağlantısı şube profilinde bir "bağlantılar" listesi olsun; Kenya profilinde hiçbiri açık
gelmesin; şube yöneticisi panelden sağlayıcı seçip kendi hesabıyla (OAuth ya da API anahtarı) bağlasın, istediğinde
ayırsın. Türkiye profilinde Paraşüt bugünkü gibi kalır. Sağlayıcı listesi ülkeye göre süzülür (Paraşüt yalnız TR;
Zoho Books ve yerel eTIMS aracıları KE).

---

## D. Paraşüt

- Türk mevzuatına göre çalışır: e-Fatura, e-Arşiv, e-İhracat (GİB); döviz fatura kuralları VUK 215 ([Paraşüt dövizli fatura](https://www.parasut.com/blog/e-fatura-ve-e-arsiv-de-dovizli-fatura-nasil-kesilir), [Paraşüt e-Belge](https://www.parasut.com/e-belge)).
- Fatura döviz türü: **TL dışında yalnız USD, EUR, GBP** ([Paraşüt kılavuz](https://www.parasut.com/kullanim-kilavuzu/dovizli-fatura-yazdirmak)); API istemcilerinde de `TRL, USD, EUR, GBP` ([salyangoz/parasut](https://github.com/salyangoz/parasut)). **KES yok.**
- Yabancı para faturası Türk şirketinin yurt dışı satışı (ihracat) içindir; Türkiye dışında kurulu şirketin muhasebesi
  için kullanıldığına dair belge bulunamadı (doğrulanmadı; yapısı gereği beklenmez).
- API: OAuth 2.0 (authorization code), `api.parasut.com/v4`, istemci kimliği destekten alınır ([APIs.io](https://apis.io/providers/para-t/), [Odoo Paraşüt modülü](https://apps.odoo.com/apps/modules/18.0/parasut)).
- **Sonuç:** Paraşüt yalnız Türkiye şubeleri (TRY) için anlamlı. Kenya şubesinde hiç gösterilmemeli ya da en azından
  varsayılan kapalı ve "bu ülkede kullanılamaz" olmalı; KES satışı Paraşüt'e gidemez.

---

## İsteğin başka okunuşları

1. "Fatura entegrasyonu olmasın" = yalnız Paraşüt değil, **hiçbir** fatura/muhasebe bağlantısı varsayılan gelmesin; ama
   şube isterse yerelde uygun olanı (Zoho Books, eTIMS aracısı) kendisi bağlayabilsin. Raporun önerisi bu okunuşa göre.
2. Daha dar okunuş: Kenya'da Paraşüt ekranı/ayarı hiç görünmesin; başka sağlayıcı şimdilik yapılmasın, ileride eklensin.
   İki okunuş da "Kenya profilinde fatura bağlantısı kapalı" noktasında birleşiyor; fark, sağlayıcı seçme ekranının şimdi
   mi yapılacağı.
3. "Kendileri ekleyebilsinler" yazılımcı müdahalesi olmadan panelden açıp bağlamak demek; yalnız ayar anahtarı değil,
   hesabı bağlama (OAuth/API anahtarı) akışı gerekir. KRA eTIMS'e doğrudan bağlanmak (OSCU/VSCU belgelendirmesi) bu
   "kendileri ekler" kapsamına sığmaz.
4. "Barkod okutarak sayıyorlar" yalnız sayımı değil, mağazanın satışta da barkodla çalıştığını ima edebilir (kasada
   okutarak satış). Sayım için seçilen okuma katmanı (HID + kamera) satışta da kullanılmalı.
