# Plan: AsilPOS'un Kenya'da Madame Coco mağazasında perakende kullanımı (KP)

8 Aralık 2026. Yalnız plandır; **kod değişmedi**. Koda bakılarak yazıldı: kasa (bu depo) main `367fc62` (0.42.0), Asil
yönetim paneli (`okanberk-dev/lafmaliyet`) main `35d7ad2` (0.65.0). "Kasa" (Uzaktan dahil: `api/`, `src/pages/kontrol/`)
ve "panel" diye anılır; yollar o depoya göredir. Site: madamecoco.co.ke (8 Aralık'ta okundu). Koddan, siteden ya da
birincil kaynaktan okunamayan her şey **doğrulanmadı** diye yazılıdır. Sır değeri yoktur. Plan iki bağımsız denetimden
geçti (Kenya ve perakende eksikleri; iki deponun koduyla tutarlılık); bulguları işlendi.

Sahibin sözü (8 Aralık 2026): "Kenya'da AsilPOS Madame Coco'da perakende sistemi olarak kullanılacak; yönetim
konsolundan şube açarken seçilebilsin; iki depoyu buna göre planla, görevlere ayır." Kart cihazı (Topwise MP45P) belli
değil: plan hiçbir cihaza bağlı değildir.

Üstüne kurulduğu tasarımlar: panel `docs/planlar/disariya-satis.md` (DS-1…DS-13; DS-1 ve DS-2 bitti),
`docs/planlar/ks1-sube-sihirbazi.md`; kasa `docs/03-ENTEGRASYON.md` (Sitesiz kurulum), `docs/04-YAZARKASA.md`.

## Sahibin kararları (8 Aralık 2026, akşam)

Bu bölüm aşağıdaki her şeyin önündedir; çelişen satır buna göre okunur.

1. **Aynı panelde şube** (K1 kapandı). Madame Coco Kenya, Asil yönetim panelinde şube olarak açılır.
2. **eTIMS ilk açılışta yok** (K4 ertelendi). KP-0 ve KP-26…KP-29 "eTIMS dalgası"na ertelendi; ilk açılış kümesi (§6)
   onlarsız okunur. Kasa o güne kadar KRA'ya bildirim yapmaz: mağazanın satış belgesini başka yoldan (KRA'nın kendi
   eTIMS uygulaması ya da var olan çözümü) kesmesi mağazanın sorumluluğudur; mali müşavire sorulacaklara (§7.2) eklenir.
3. **Dil Türkçe ve İngilizce arasında seçilir** (K6 kapandı). Şubenin varsayılan dili profilden gelir; kasada cihaz
   düzeyinde değiştirilebilir (giriş ekranı ve kullanıcı menüsü; KP-7). Panelde sihirbaz şubenin dilini sorar; panelin
   kendi arayüzünün İngilizcesi ayrı görevdir (KP-34).
4. **Franchise kapsamda.** Sihirbazda sahiplik (kendi şubemiz / franchise) seçilir; "Şube sahibi" rolü (DS-4, DS-5) ve
   Uzaktan'da şube kapsamı (DS-6) koşullu olmaktan çıktı, sıraya girdi (KP-34).
5. **Şube tipi genişler.** Bugün iki iş türü: **kafe** ve **perakende**; perakendenin sektörü **ev ve yaşam** (Madame
   Coco). İleride **market** ve **giyim** eklenecek. Her tipin kendi özellik kümesi vardır (§3.4); şubede tek tek açılır.
6. **Şube açma sihirbazı.** Yönetim konsolunda şube, tip seçilen adım adım bir sihirbazla açılır (KP-42).
7. **Kart başka POS'tan çekildiğinde** kasada kaydedilebilir (genel eksik, her kasa; KP-41).

Ek (9 Aralık 2026, sabah):

8. **Panel de mağazaya göre düşünülür, yalnız kasa değil.** Mağazada işler kafedekinden farklı yürür; stok **barkod
   okutarak sayılır**. Panelin perakende şubedeki ekranları (ürün, mal kabul, stok, sayım) buna göre tasarlanır.
9. **Kenya şubesinde fatura ve muhasebe bağlantısı (Paraşüt ve benzeri) kendiliğinden gelmez ve zorunlu değildir;**
   şube isterse kendisi ekler.

8 ve 9'un tasarımı yazılıyor (keşif, tasarım, koda karşı eleştiri); görev satırları tasarım bitince §4'e girer.

Uygulama sırası (8 Aralık): KP-1 (sözleşme) → KP-41 (kasa), KP-4 (kasa), KP-2 + KP-3 + KP-42 (panel) → KP-7 (dil).

## Durum (9 Aralık 2026, 08:10)

| Görev | Depo | Dal | PR | Durum |
| --- | --- | --- | --- | --- |
| Plan ve KP-1 (sözleşme, `docs/03-ENTEGRASYON.md` §4i) | kasa | `claude/busy-planck-ln0xvk` | okanberk-dev/lafpos#309 | Yazıldı; denetim yeşil |
| KP-41 Kart başka POS'tan çekildi (0.43.0) | kasa | `kart-baska-pos` | okanberk-dev/lafpos#310 | İnceleme temiz; denetim ve windows yeşil |
| KP-4 Şube profili: oku, sakla, uygula | kasa | `sube-profili` | okanberk-dev/lafpos#311 | İncelemenin üç bulgusu ve testin yakaladığı bir hata düzeltildi; denetim ve windows yeşil |
| KP-7 Dil seçimi TR / EN (0.44.0) | kasa | `dil-secimi` | okanberk-dev/lafpos#312 | İncelemenin altı bulgusu düzeltildi; tam e2e, denetim ve windows yeşil |
| KP-4 ikinci parça: profil seviyesi | kasa | `profil-seviyesi` (#311'in üstüne) | okanberk-dev/lafpos#313 | İnceleme temiz, iki küçük düzeltme; windows işi kurulum betiklerini deneyecek |
| KP-2, KP-3, KP-42, KP-43, KP-44 Şube tipi, profil yanıtları, Yeni şube sihirbazı (panel 0.66.0, göç 0127) | panel | `sube-tipi-sihirbazi` | okanberk-dev/lafmaliyet#437 | İki inceleme ve iki doğrulama turu temiz; denetim yeşil; göç `lm_yedek_prova`'da denenmedi |
| KP-10 Şube tipine göre ekranlar, örtük Tuzla bağı (panel 0.67.0) | panel | `is-turu-ekranlari` (#437'nin üstüne) | okanberk-dev/lafmaliyet#438 | İncelemenin dört bulgusu ve sekiz küçük açık kapandı |
| P0 Şube açılış kapısı: yabancı para birimli şube henüz açılamaz, sihirbazda Kenya "Yakında" | panel | `sube-tipi-sihirbazi` ve `is-turu-ekranlari` | okanberk-dev/lafmaliyet#437, #438 | Yazıldı; bağımsız doğrulama kapıyı delemedi, iki küçük not düzeltildi; denetimler yeşil |
| P1 Tuzla ve Marina'nın bugünkü çıktısını sabitleyen testler; "Kenya şubesi var" durumunun ölçümü | panel | `para-altin-testleri` (#438'in üstüne) | okanberk-dev/lafmaliyet#439 | Yazıldı; bağımsız doğrulama kodu bozarak denedi, yakalanmayan yedi yer eklendi |
| P2 Gün yükünde para birimi ve mobil para, kabul kapısı, para birimi kilidi, hesap sözleşmesi | panel | `kp8-gun-para-birimi` (P1'in üstüne) | | Yazılıyor |
| P3 … P12 (§5.1) | panel | | | Sırada |
| KP-5a Para biçimi şube profilinden: biçimleyici, tam şilin yuvarlaması, profil seviyesi 2 | kasa | `para-bicimi` (`profil-seviyesi` üstüne) | | Yazıldı; bağımsız inceleme sürüyor |
| KP-5b Elle yazılmış simgeler ve banknot listeleri, KP-6 Vergi | kasa | | | Sırada |

Sahipte: her PR'ın açıklamasının sonundaki araç satırını silmek ("iz denetimi" onu yakalıyor); panel göçünün provası;
birleştirme (ajan birleştirmez). Sıra: kasada lafpos#309 → #310 → #311 → #313 → #312; panelde lafmaliyet#437 → #438.
Kasada sonra birleşen PR'da sürüm ve CHANGELOG çakışması beklenir (ana dal dala alınarak çözülür). Kasa ve panel PR'ları
birbirini beklemez: eski kasa profil alanını yok sayar, eski panel göndermez.

Bilinen açıklar (sıradaki işlerde kapanacak): kasada varsayılan dilin şube profilinden bağlanması (#311 ve #312
birleşince tek satır); panelde perakende şubede Ürünler, Fiyatlar ve Analiz ekranları kafenin ürünlerini gösteriyor
(perakende kataloğu KP-20 ile); yurt dışı şubenin çalışanı Türkiye'nin SGK oranlarıyla hesaplanıyor (ülkeye göre bordro).

## Özet

- **Bugün ikisi de Türkiye'de kafeye göre yazılmış.** Ülke, para birimi ve iş türü kavramı iki depoda da yok. Para TL'ye,
  KDV listeleri 0/10/20'ye, metinler Türkçe'ye sabit; kasada stok defteri, günler arası iade ve barkodla satış yok.
- **Çözüm tek kavram: şube profili** (ülke + iş türü). Konsolda şube açarken seçilir; panel bunu kasaya var olan kurulum
  ve bağlantı yanıtlarının içinde gönderir (yeni istek yok). Para birimi, vergi, dil, ödeme türleri ve açık ekranlar
  profilden gelir. Profil yoksa her şey bugünkü gibidir: Tuzla ve Marina'nın kasasında hiçbir şey değişmez.
- **Kenya'da yasal satışın kapısı eTIMS'tir** (KRA'nın fatura bildirimi). Kasa bunu kendisi yapar; cihaz gerekmez. Ama
  onay mağazanın Kenya'daki şirketi adına yürür ve süresi KRA'ya bağlıdır: kritik yol budur, kod değil. Seçilen yolda
  (OSCU) **KRA yanıt vermeden fiş basılmaz**; internet kesilince satış bekler.
- **Kart ve M-Pesa cihazdan bağımsız başlar:** kasiyer ödemeyi alır, kasada türünü ve işlem kodunu işaretler (kartta
  bu yol bugün var). M-Pesa'nın otomatik onayı ve kart cihazı sonradan takılır; MP45P gelirse de gelmezse de plan aynı.
- **46 görev.** İlk açılış için gereken küme §6'da. En büyük kalemler: eTIMS, kasada stok, İngilizce arayüz,
  panelde TL ile KES'in ayrılması.
- **İki karar işi kilitliyor:** aynı panel mi ayrı panel mi (K1; 1 Aralık'ta "marka dışı işletme ayrı panelde" denmişti)
  ve eTIMS'e hangi yoldan gidileceği (K4). Bunlara bağlı görevler karar gelmeden başlamaz; kalanı ilerler.

## 1. Bulgular

### 1.1 madamecoco.co.ke

- **Özel yazılım** (Next.js, kendi yönetim paneli, çok mağazalı yapı izleri); Shopify değil. **Belgelenmiş ürün API'si
  yok.** Ürün verisi sayfalardan okunabiliyor ama kalıcı yol değildir.
- **Lansman öncesi durumda:** M-Pesa "simülasyon" kipinde, ödeme sayfası "demo" diyor; şirket adı, KRA PIN'i ve telefon
  boş, ayarında "KDV mükellefi: hayır" yazıyor. Bugünkü fiyat ve stok rakamları gerçek mağazayı yansıtmayabilir.
- **Katalog:** 3.492 ürün, 284 kategori, 3–4 seviyeli ağaç (Bedroom 1.329, Tableware 699, Bathroom 632, Kitchen 400…).
- **Her varyant ayrı üründür:** kendi barkodu ve kendi stoğu var; renk ve ebat aynı grup koduyla bağlanıyor. Ürün kodu =
  barkod = EAN-13 (868 önekli, Türkiye). Setler tek barkodlu tek ürün. Mağazadaki bütün ürünlerin bu barkodla etiketli
  olduğu **doğrulanmadı**.
- **Fiyat:** KES, ondalıksız, hepsi 10 KES'in katı; 90 – 56.200 KES. Liste fiyatı ve satış fiyatı ayrı tutuluyor
  (incelenen her üründe %30 indirim). KDV dahil mi: **doğrulanmadı** (sitede "VAT" sözü geçmiyor).
- **Ödeme:** M-Pesa (telefona ödeme istemi) ve telefonla alınan kart; kapıda ödeme yok. Teslimat Fargo Courier.
- **İade:** 14 gün, kullanılmamış; açılmış kozmetik ve yıkanmış tekstil alınmaz. Para iadesi, değişim ya da 1 yıl
  geçerli mağaza kredisi.
- **Prestige** puan programı değil, üyelik hesabı. Hediye kartı yok. İşletme müşterisine KRA PIN'li fatura seçeneği var.
- **Fiziksel mağaza:** yalnız "Nairobi, Pazartesi–Cumartesi 9:00–18:00"; adres ve mağaza sayısı **doğrulanmadı**.

### 1.2 Kenya'nın kuralları

Kaynak: KRA'nın OSCU, VSCU ve TIS şartnameleri (v2.0), KRA duyuruları; KDV ve veri koruma ikincil kaynaklardan.

- **eTIMS, iki yol.** OSCU: kasa her faturayı internetten KRA'ya yollar (JSON, Node'a uygun, ek yazılım yok). VSCU:
  KRA'nın Java programı kasada çalışır, çevrimdışı imzalar (24 saate kadar). **OSCU'da KRA yanıtı gelmeden hiçbir fiş
  basılamaz** ve şartnamede sonradan imzalama kuyruğu yoktur: internet kesilince satış belgesi kesilemez. Yönetmelik
  kesintide 24 saat içinde KRA'ya yazılı bildirim ister (ikincil kaynak).
- **Fatura:** vergi kodu harfle gider (A muaf, B %16, C %0, D KDV dışı, E %8). Her ürünün KRA'da kaydı olmalı: KRA ürün
  kodu (menşe ülke + ürün türü + ambalaj birimi + miktar birimi + sıra no) ve KRA'nın listesinden seçilen sınıflandırma
  kodu. Fişte KRA'nın döndürdüğü fatura no, imza ve QR basılır. Tutarların KDV dahil gittiği şartnamedeki örnekten
  çıkarımdır.
- **Bildirilen fatura değiştirilemez.** Düzeltme asıl işlemin bir kez iptaliyle, iade yalnız eksi tutarlı ve asıl
  faturaya bağlı ayrı belgeyle olur (neden kodu ve alıcı adıyla).
- **Stok:** şartname stok yetersizken mal fişi kesilmesini yasaklıyor; mal girişi kaynağına göre kodlanıp (ithalat,
  alış, düzeltme) KRA'ya bildirilir. İthal mal mükellefin PIN'ine gümrük beyanından düşen satırla eşlenir. Küçük
  işletme istisnası (ikincil kaynak: cirosu 25 milyon KES altı) ve KRA'nın Eylül 2026 stok duyurusunun yürürlük takvimi
  **doğrulanmadı**.
- **Onay süreci:** test ortamı → başvuru → KRA incelemesi → geçici onay → canlı (test ve canlı ayrı ortamlardır). Kendi
  bağlanan mükellef vergi uyum belgesi, en az 3 teknik personel kanıtı ve mimari belge sunar; aracı firma olmak Kenya
  şirket belgeleri ister. Test senaryoları ve süre yayımlanmamış. Alternatif: KRA onaylı bir aracı firmanın API'si.
- **KDV:** genel oran %16; ev tekstili, dekorasyon ve kozmetik için ayrı oran bulunmadı (**cetveller satır satır
  okunmadı**).
- **M-Pesa (Daraja):** telefona ödeme istemi ve sonucu sorgulama kasadan dışarı doğru istekle yapılır; geri çağrı ve
  müşterinin kendisi ödediği till ödemeleri **genel bir https adresi** ister (kasa yerel ağda: bulutta karşılayıcı şart).
  Tutar tam şilin.
- **Saat:** Nairobi UTC+3, yaz saati yok: İstanbul'la aynı. İş günü hesabı değişmez.
- **Diğer:** eTIMS'in Z raporu takvim günü ister (bizim iş günümüzden farklı). Veri koruma kaydı (ODPC), nakitte
  yuvarlama, etikette KDV: **doğrulanmadı**, Kenya'daki mali müşavir teyit etmeli.

### 1.3 Kasa (bu depo)

| Konu | Bugün | Kenya perakende için |
| --- | --- | --- |
| Para | `shared/money.ts` TL'ye sabit; `tl()` ~490 çağrı; elle "₺" ~230 yerde | Biçimleyici ayarlanır; çağrılar değişmez. Uzaktan çok kasaya baktığı için orada kasa başına |
| KDV | Oran listeleri 5 yerde, birbirinden farklı; vergi kodu yok | Tek kaynak (profil); %0 ile muafı ayırmak için kod |
| Dil | Çeviri altyapısı yok; ~10.000 Türkçe metin (src ~5.000) | Sözlük + yalnız perakende yüzü |
| Satış akışı | Masasız satış var (`/satis`, kip `self`, bar kapalı) | Barkod öncelikli yeni ekran, aynı sunucu servisleri |
| Ürün | `barcode` alanı var (dizinsiz), okuyucu akışı yok; varyant yok | Varyant = ayrı ürün + grup kodu; barkod dizini; KRA alanları |
| Stok | Yok (yalnız porsiyon sayacı ve panele mal girişi) | Stok defteri: en büyük kalemlerden |
| İade | Yalnız aynı gün; kapanmış hesabı yeniden açma ve ödeme iadesi var | Günler arası iade ve değişim, ayrı belgeyle; eTIMS açıkken yeniden açma kapalı |
| Ödeme | Türler veri güdümlü; kart elle işaretlenebiliyor; işlem kodu için yalnız not alanı | M-Pesa türü veriyle eklenir; işlem kodu alanı |
| Vergi cihazı | Pavo, Token: "cihaz ödemeyi alır, sonuç döner" | eTIMS ters sırada (ödeme, sonra bildirim): ayrı katman |
| Büyük katalog | Bütün ürünler açılışta gider; ölçülmedi | 3.500–10.000 üründe ölçüm ve sunucu araması |
| Kurulum tohumu | Kasa ilk açılışta tohumlanır; sitesiz kurulum yanıtı gelince bir kez temizlenir | Temizlik profili okur (masa yok, ödeme türleri) |
| Panel bağı | Kurulum ve 10 dakikalık bağlantı sorusu; `kimlik` örneği | Profil aynı yanıtlara eklenir |
| Gün sonu yükü | Para birimi alanı yok; eksi tutar kabul edilmez; ödeme alanı 5 değerli | `currency`; önceki gün iadesi ayrı blok; M-Pesa `kind: mobil` |
| Önceki sürüme dönüş | Denetimler: sürüm, gün, göç, kip, sabitleme | Profilli kasa profil bilmeyen derlemeye dönmemeli |

### 1.4 Panel

| Konu | Bugün | Kenya perakende için |
| --- | --- | --- |
| Şube | `branches`: ad, tür, kasa programı, özellikler; ülke/para/iş türü yok | Üç alan + formda seçim |
| İşletme | Tek işletme, tek veritabanı; yönetici her şubeyi görür; "Tümü" koşulsuz toplar | TL ile KES ayrılmalı |
| Ürün | `products` ad + boy tekil, reçeteli, şubesiz ortak; barkod, alış maliyeti yok | Ayrı perakende kataloğu |
| Gün satırı | Kasanın `saleItemId`'si bütün ürünlerin dizininde aranır (şube süzülmez) | Perakende satırı kendi kataloğuna bağlanır |
| KDV | Kalem KDV'sini yazan kod yok (kasaya hep %10); KDV hariç ciro tek genel oranla (%10, hizmet %20) | Vergi kodu yazılır; yabancı şubede net ciro kasanın dökümünden |
| İçe aktarma | Yok (yalnız dışa aktarma) | Barkodlu dosyadan toplu aktarma |
| Stok | Tümüyle hammadde üstünde, reçeteden düşer | Kasanın stok özeti görüntülenir |
| Özellik düzeni | 5 özellik, 3 ekran kuralı (`FEATURE_SCREENS`, `screenFeatureOn`, `featureHere`) | Aynı kurallara iş türü koşulu |
| Türkiye'ye özel | Paraşüt, fatura okuma, bordro, yemek kartı, yazarkasa Z | Perakende şubede gizli |
| Örtük bağ | Yeni şube Paraşüt, komisyon, eski kasa ve çalışma takvimi ayarında Tuzla'ya bağlı başlar | Yabancı şubede bağlanmaz |
| Dil | Altyapı yok; ~1.480 dosyada Türkçe | İlk aşamada Türkçe kalır (§2 K6) |

## 2. Kararlar

Öneri yazılıdır. **(sahip)** işaretliler onay bekler: kilitledikleri görevler onaysız başlamaz, diğer görevler ilerler.

| # | Konu | Öneri | Neden ve kilitlediği |
| --- | --- | --- | --- |
| K1 (kapandı: aynı panel) | Aynı panel mi, ayrı panel mi | **Aynı panelde şube** | 1 Aralık kararı marka dışı işletmeye ayrı panel diyordu. İki yolda ortak: KP-0…KP-8, KP-11…KP-19, KP-21…KP-33 (KP-20 ve KP-20b iki yolda da var, tasarımı K1'e göre değişir). Yalnız aynı panelde: KP-9 (b, c), KP-10'un örtük bağ payı, KP-34. Yalnız ayrı panelde: DS-8 ve DS-9 (kod), DS-10…12 (kurulum). **Kilitler: KP-9, KP-20, KP-20b, KP-34** |
| K2 | Kataloğun sahibi | **Panel** (menü kipi `panel`); dosyadan toplu aktarma; kasada yerel kopya | Sitesiz şubenin var olan yolu bu; çok mağazaya hazır; site API vermiyor |
| K3 | Stoğun sahibi | **Kasa** (mağazanın defteri); panele gün sonuyla özet | İnternet yokken de doğru; eTIMS stok bildirimini kasa yapar |
| K4 (ertelendi) | eTIMS yolu | İlk açılışta yok. Sırası gelince: **OSCU, kasadan doğrudan**, değiştirilebilir bağdaştırıcıyla | En az parça. Bedeli: internet kesilince fiş yok, satış bekler; yedek hat (4G) şart. Kesintide satış şartsa seçim VSCU'dur; hızlı başlangıç şartsa onaylı aracı firma. KP-0 bu kararı besler. **Kilitler: KP-27, KP-29** |
| K5 | Kart ve M-Pesa | Önce **elle işaret + işlem kodu**; M-Pesa otomatik onayı ve kart cihazı ayrı görev | Cihaz belirsiz; satış buna beklemez |
| K6 (kapandı: seçilebilir) | Dil | **Türkçe ve İngilizce seçilir**: şubenin varsayılanı profilden, kasada cihaz düzeyinde değişir; çeviri ekran ekran gelir (önce perakende yüzü ve sihirbaz) | ~10.000 metnin tamamı yerine kasiyerin gördüğü ekranlar. `AGENTS.md` kural 8 buna göre güncellenir. Çeviri altyapısı (KP-7) dilden bağımsızdır. **Kilitler: KP-32** |
| K7 | Para | KES; alt birim cent tam sayı (kural 1 aynen); fiyat ve toplam tam şilin, ondalıksız; vergi dökümü 2 ondalık | M-Pesa tam şilin ister; KRA'ya vergi 2 ondalıkla gider |
| K8 | Varyant | Matris yok: **her varyant ayrı ürün**, ortak grup kodu ve serbest nitelikler (ad, değer: renk, ebat, beden, gramaj) | Sitedeki model bu; barkod ürünü doğrudan bulur. Sabit renk ve ebat sütunu giyim ve markette yeniden göç isterdi |
| K10 | Satış kanalı ve ödeme türü | Kafedeki paket platformu perakendede ikiye bölünür: satışta **kanal** (mağaza, telefon ve WhatsApp, site, pazaryeri) ve **ödeme türü** (nakit, kart, başka POS'tan kart, M-Pesa, mağaza kredisi) | Raporu kanal böler; pazaryerinde ödenmiş sipariş tahsil edilmez (kural 7'nin eşi) |
| K11 | Bakiye taşıyan araçlar | Mağaza kredisi, hediye kartı ve puan **tek bakiye defteri** üstünde; Kenya açılışında yalnız mağaza kredisi | Üç ayrı defter üç kez çift harcama riski demek |
| K9 | Güncelleme | Kenya kasası canlıya geçmeden **elle gönderime** alınır (Merkez'de "ben gönderince") | Kafe için main'e giren commit eTIMS'e bağlı kasaya kendiliğinden gitmesin. KP-40 bunu otomatikleştirir, açılışı bekletmez |

## 3. Mimari

### 3.1 Şube profili

Panelde şubenin alanları: **ülke** (`TR`, `KE`), **para birimi** (`TRY`, `KES`), **iş türü** (`kafe`, `perakende`),
**sektör** (perakendede `ev_yasam`; ileride `market`, `giyim`), **dil** (`tr`, `en`), **sahiplik** (`kendi`,
`franchise`). Sihirbazda tip, ülke ve dil seçilir; para birimi ülkeden gelir. Şubenin ilk satışından sonra ülke, para
birimi ve iş türü değişmez. İş türü ve sektör listesi kodda durur: market ve giyim göçsüz eklenir. Sözleşmenin tamamı:
`docs/03-ENTEGRASYON.md` §4i.

Kasaya giden `profil` nesnesi (alan adları KP-1'de kesinleşir):

| Alan | Kenya perakende | Yokken (bugünkü kasa) |
| --- | --- | --- |
| `ulke`, `isTuru`, `sektor` | `KE`, `perakende`, `ev_yasam` | `TR`, `kafe`, yok |
| `paraBirimi`, `yerel`, `kesir` | `KES`, `en-KE`, 0 | `TRY`, `tr-TR`, 2 |
| `vergi` | kod + oran listesi (`B` %16, `C` %0, `A` muaf…) ve varsayılan kod | bugünkü oran listeleri, kod yok |
| `dil` | `en` | `tr` |
| `ozellikler` | şubede açık özellik kimlikleri (§3.4) | yok |
| `vergiBildirimi` | bugün gönderilmez (eTIMS ertelendi) | bugünkü yazarkasa ayarı |

Kurallar:

1. Profil **var olan** yanıtlara biner: kurulum kodu, kasa açılışı, 10 dakikalık bağlantı sorusu. Yeni istek yok (kural 6).
2. Yalnız ekleme: eski kasa alanı yok sayar, eski panel göndermez; ikisinde de sonuç bugünkü davranıştır.
3. Kasa profili **gün kapalıyken** uygular; ilk satıştan sonra para birimi ve ülke değişikliğini reddeder ve yöneticiye
   uyarı düşer.
4. Kasada tek bayrak `isTuru`'dur; panelde iş türü var olan ekran kurallarına koşul olarak eklenir. İkinci bir gizleme
   düzeni kurulmaz, şubelerin kayıtlı özellik verisi değişmez.
5. **Profil seviyesi:** profili varsayılan olmayan kasa, profilini uygulayamayan derlemeye dönmez ve onu kurmaz (menü
   kipi seviyesinin eşi; KP-4). Yoksa "Önceki sürüme dön" Kenya kasasını KES'i ₺ gösteren, %16'lı kalemi atlayan
   derlemeye indirebilir.
6. `kesir` yalnız fiyat ve toplam gösterimidir. Varsayılan vergi kodu, Kenya'daki müşavir KDV kaydını ve oranı teyit
   edince profile yazılır.
7. Ülkesi TR olmayan ya da iş türü perakende olan şube, işletme adı ve fiş başlığı girilmeden açılamaz; kimlik kasaya
   kurulum anında gider (yoksa kasa L'Affogato başlıklı fiş basar).

### 3.2 Ne nerede durur

| Ne | Sahibi | Akış |
| --- | --- | --- |
| Katalog (ürün, fiyat, vergi kodu, barkod; KRA için menşe ülke, ambalaj ve miktar birimi, sınıflandırma kodu) | Panel | Dosyadan panele → menü ucuyla kasaya (ek alanlarla) |
| KRA ürün kodu | Kasa | Ürün KRA'ya kaydedilirken bir kez üretilir, değişmez; menü eşitlemesi dokunmaz |
| Stok | Kasa | Satış, iade, mal kabul, sayım kasada → gün sonuyla panele özet |
| Satış ve iade | Kasa | Bugünkü gibi: tek veritabanı işlemi, sunucu toplamı yeniden hesaplar |
| Vergi bildirimi (eTIMS) | Kasa | Ödeme alınır → KRA'ya bildirilir → **başarı yanıtıyla** satış kapanır ve fiş basılır. Yanıt yoksa satış "KRA bekleniyor" durumunda kalır |
| M-Pesa otomatik onay | Kasa + Uzaktan | Kasa isteği yollar ve sorar; geri çağrıyı Uzaktan karşılar |
| Gün sonu ve raporlar | Kasa → panel | Bugünkü yük + para birimi; panel şubenin para birimiyle gösterir |

### 3.3 Koruma kuralları (her görevin kabul ölçütü)

1. **Türkiye'de üretilen çıktı değişmez:** ekran metni, fiş HTML'i, Z, panele giden yük. Kaynak metnini sabitleyen
   testler (kasada 65 dosya) aynı PR'da yalnız aranan dizenin yeri için güncellenir; değişen her test PR açıklamasında
   listelenir. Kenya için yeni test yazılır.
2. **Hesap sözleşmesi** (`docs/hesap-sozlesmesi.md`, iki depoda SHA ile kilitli) üç yerde değişir: KP-8 (birim ve para
   birimi), KP-6b (vergi kodlu döküm), KP-17 (önceki gün iadesi). Belge ve SHA sabiti iki depoda aynı PR serisinde
   güncellenir; Türkiye'ye ilişkin hiçbir cümlenin anlamı değişmez.
3. Göçler yalnız eklemedir (kural 9; panelde varsayılanlı sütun). **KP-22 menü kipi seviyesini artırmaz** (yeni kip yok,
   kipin anlamı ve `panel.menu` kaydı değişmiyor; artırmak Türkiye kasalarının geri dönüşünü de kapatırdı). Para, vergi,
   bildirim ve stok davranışını profile bağlayan her PR (KP-5, KP-6, KP-16, KP-26, KP-27) **profil seviyesini** artırır.
4. TL ile KES hiçbir toplamda, e-postada, asistan yanıtında birleşmez (tarama testi).
5. Perakende kataloğu kafenin ürün, kategori ve hammadde listelerine karışmaz; perakende gün satırı kafe ürününe
   bağlanmaz.
6. İade, stok düzeltmesi, fiyat değişikliği, vergi bildirimi hatası denetim kaydına yazılır (kural 4).
7. Yeni her perakende ekranı çeviri sözlüğüyle yazılır ve `e2e/run.mjs` `ROUTES`'a girer (kural 11); 320 px'te de
   çalışır (el terminali gelirse hazır).
8. Her PR açıklamasında tek satır: "Türkiye'deki kasada ne olur".

### 3.4 Özellik kataloğu (tip → özellik kümesi)

Kaynak: madamecoco.com, madamecoco.co.ke ve sektör araştırması (8 Aralık). **+** o tipte varsayılan açık, **o** isteğe
bağlı, **-** o tipte yok. Durum: **var** bugün çalışıyor, **sırada** görevi planda (kimlik sihirbazda seçilir ve
saklanır, davranışı görevi bitince gelir). Kimlikler iki depoda aynıdır ve profilin `ozellikler` alanında gider.

| Kimlik | Ad (TR / EN) | Kafe | Ev ve yaşam | Market | Giyim | Durum |
| --- | --- | --- | --- | --- | --- | --- |
| `masa` | Masa ve adisyon / Tables | + | - | - | - | var |
| `mutfak` | Mutfak ve bar ekranı / Kitchen display | + | - | - | - | var |
| `paketplatform` | Paket platformları / Delivery platforms | + | - | o | - | var |
| `yemek_karti` | Yemek kartı / Meal vouchers | + | - | o | - | var |
| `karaoke`, `siparis`, `garson` | Karaoke, uygulama siparişi, garson çağır | o | - | - | - | var |
| `bahsis` | Bahşiş / Tips | + | - | - | - | var |
| `haricikart` | Başka POS'tan kart / Card on other terminal | + | + | + | + | KP-41 |
| `barkod` | Barkodla satış / Barcode sales | o | + | + | + | sırada (KP-15) |
| `varyant` | Renk ve ebat / Variants | - | + | o | + | sırada (KP-13) |
| `stok`, `malkabul`, `sayim` | Stok, mal kabul, sayım / Stock, goods receipt, count | o | + | + | + | sırada (KP-16) |
| `iade` | İade ve değişim / Returns and exchange | o | + | + | + | sırada (KP-17) |
| `magazakredisi` | Mağaza kredisi / Store credit | - | + | o | + | sırada (KP-17) |
| `mobilpara` | Mobil para (M-Pesa) / Mobile money | - | + (KE) | + (KE) | + (KE) | sırada (KP-18) |
| `musteri` | Müşteri kaydı / Customers | + | + | o | + | var (kasa) |
| `kurumsal` | Kurumsal ve toptan satış / B2B and wholesale | o | + | o | o | sırada |
| `siparis_telefon` | Telefon ve WhatsApp siparişi / Phone and WhatsApp orders | o | + | o | o | sırada |
| `kurye` | Kurye teslimatı / Courier delivery | o | o | o | o | sırada |
| `kampanya`, `kupon` | Kampanya, kupon / Promotions, coupons | o | + | + | + | sırada (KP-35) |
| `set` | Set ve çeyiz paketi / Bundles | o | + | o | o | sırada |
| `hediyefisi` | Hediye fişi / Gift receipt | - | + | - | + | sırada (KP-36) |
| `hediyekarti` | Hediye kartı / Gift card | o | o | o | o | sırada |
| `sadakat` | Sadakat puanı / Loyalty | o | o | o | o | sırada (KP-36) |
| `etiket` | Raf ve ürün etiketi / Label printing | - | + | + | + | sırada |
| `pazaryeri` | Pazaryeri / Marketplace | - | o | o | o | sırada |
| `onlineteslim` | Mağazadan teslim / Click and collect | o | o | o | o | sırada (KP-37) |
| `transfer` | Şubeler arası aktarım / Transfer | o | o | o | + | sırada (KP-38) |
| `tartili`, `skt` | Tartılı ürün, son kullanma ve parti | - | - | + | - | market gelince |
| `bedentablosu`, `kabin`, `satisdanismani` | Beden tablosu, deneme kabini, satış danışmanı | - | - | - | + | giyim gelince |

Bulgular: Madame Coco'da Yemeksepeti ve Uber türü paket platformu yok. Karşılıkları: Kenya'da **WhatsApp ve telefon
siparişi** (sitede "Order on WhatsApp"), **kurye** (Fargo), **M-Pesa**, **mağaza kredisi**; Türkiye'de pazaryeri
(Trendyol'da resmi mağaza), hediye kartı, Prestige puanı, "4 al 3 öde" ve "2. ürüne %30" kampanyaları, çeyiz setleri,
kurumsal satış. Kenya açılışında pazaryeri, hediye kartı ve sadakat kapalı başlar. Market ve giyim için bugünden doğru
kurulanlar: varyant = grup + serbest nitelik, miktarda birim alanı, stok hareket defteri, satışta kanal, tek bakiye
defteri.

## 4. Görevler

Boyut: **S** bir günden az, **M** 1–3 gün, **L** 3 günden fazla (tahmin, ölçülmedi). Her satır ayrı dal ve ayrı PR
(harfli parçalar ayrı PR'dır). Kasada squash, panelde merge commit; panelde göçlü PR 22:00–03:00 birleşmez. Görev
numarası sıra değildir: bağlayıcı olan **Bağımlı** sütunudur.

### Dalga 0: keşif ve sözleşme

| # | Depo | İş | Bağımlı | Boyut | Kabul ölçütü |
| --- | --- | --- | --- | --- | --- |
| KP-0 | süreç | **eTIMS yol keşfi:** mağazanın şirketi kendi bağlantısı için istenen belgeleri (vergi uyum belgesi, 3 teknik personel kanıtı) verebiliyor mu; KRA'nın listesinden iki onaylı aracı firmadan API belgesi ve fiyat; test ortamı (etims-sbx) kaydı | — | S | K4 bu çıktıyla karara bağlandı; test hesabı açıldı |
| KP-1 | kasa, panel (belge) | **Şube profili sözleşmesi:** `docs/03-ENTEGRASYON.md`'ye yeni bölüm, panelde `docs/ASILPOS.md`. Profil nesnesi, taşıyan üç yanıt, kilit ve seviye kuralları. Gün yükü: `currency`, ödeme `kind: mobil`, önceki gün iadesi ayrı blok (bugünün satırına eksi yazılmaz), perakende satırının kimliği (kafe `saleItemId` ad alanını paylaşmaz: ayrı alan + barkod). Menü kalemi: perakende ve KRA alanları; sınıflandırma kodunun nerede atanıp nerede doğrulandığı | — | S | İki depoda aynı alan adları; her alan için "yokken ne olur"; hesap sözleşmesinin değişecek bölümleri listeli |

### Dalga 1: temel (Türkiye'de görünür değişiklik yok)

| # | Depo | İş | Bağımlı | Boyut | Kabul ölçütü |
| --- | --- | --- | --- | --- | --- |
| KP-2 | panel | **Şubeye ülke, para birimi, iş türü:** göç (varsayılan TR/TRY/kafe), `BranchRow`, `listBranches`/`getBranch`, `createBranch`/`updateBranch`; Şube ekle formunda "Ülke" ve "İş türü"; konsolun şube sayfasında salt okunur. İş türü yeni şubenin varsayılan özelliklerini belirler. Yabancı ya da perakende şube kimlik (işletme adı, fiş başlığı) girilmeden açılamaz | KP-1 | M | Var olan şubeler TR/TRY/kafe; form varsayılanı bugünkü; `tests/sube-*.test.ts` geçer; ilk satıştan sonra değişiklik reddedilir |
| KP-3 | panel | **Profil kasaya gider:** kurulum, açılış ve bağlantı yanıtında `profil` (yalnız ekleme); yabancı ya da perakende şubede `kimlik` kurulum yanıtında da gider | KP-2 | S | TR/kafe şubede yanıt bugünküyle aynı; eski kasa testleri geçer |
| KP-4 | kasa | **Profili oku ve uygula:** `server/sync/panel-profil.ts` (`panel-kimlik.ts` örneği), `sync_state`, ayarlar ve bootstrap; gün kapalıyken uygulama, ilk satış kilidi. **Profil seviyesi:** `surum.json`'da alan, `shared/surum-donusu.ts`'te denetim, `guncelle.mjs` kopyası | KP-1 | M | Profilsiz kasada hiçbir şey değişmez ve denetim hiçbir şeyi engellemez (test); profil gün açıkken bekler; profilli kasa profil bilmeyen derlemeye dönemez |
| KP-5 | kasa | **Para biçimi tek noktadan.** (a) Önce Türkiye fişlerinin HTML'ini sabitleyen karşılaştırma testi; `shared/money.ts`'te profil parametresi alan saf biçimleyici + modül düzeyinde ayar (yalnız kasa sunucusu ve kasa istemcisi kullanır; `api/` ve `src/pages/kontrol/` hiç okumaz: tarama testi); `kesir: 0` iken indirim sonrası satır ve fiş toplamı tam ana birime yuvarlanır (`shared/order-calc.ts`). (b) `src` ve fişlerde elle "₺", " TL", banknot listeleri | KP-4 | M + M | TR çıktısı aynı (§3.3 kural 1); KES profilinde hiçbir ekranda ve fişte "₺" ya da "TL" yok (tarama); KES fişinin toplamı kesirli cent taşımaz |
| KP-6 | kasa | **Vergi.** (a) Oran listeleri tek kaynaktan: `server/routes/admin.ts`, `MenuAdmin.tsx`, `PANEL_KDV`, `shared/kontrol.ts` (Uzaktan komut sözleşmesi testiyle); `shared/okc-kisim.ts` (Türkiye yazarkasa kısımları) dışarıda. (b) `tax_code` sütunu ürün ve kalemde, satışta dondurma, döküm oran + kod anahtarlı, raporlar, hesap sözleşmesi | KP-4 | M + M | TR'de listeler ve Z aynı; KES'te %16, %0 ve muaf ayrı satır; kalemin kodu ürün değişse de değişmez |
| KP-7 | kasa | **Çeviri altyapısı ve dil seçimi:** bağımlılıksız sözlük (`t('anahtar')`, Türkçe varsayılan, eksikse Türkçe'ye düşer); giriş ekranında ve kullanıcı menüsünde TR / EN düğmesi (cihaz düzeyinde saklanır, varsayılanı profilden); dil çalışma anında ayarlanır (`index.html`'deki `lang="tr"` yerinde kalır); büyük harf ve tarih yardımcıları profilden; `AGENTS.md` kural 8 güncellenir | KP-4 | M | TR'de çıktı aynı; `en` profilinde "i" büyütülünce "İ" olmaz; sözlükte eksik anahtar testte görünür |
| KP-8 | panel, kasa | **Gün sonu yükünde para birimi ve mobil para.** Yeni Z alanı açılmaz: M-Pesa `zField: other`, `kind: mobil` gider; panelde `PAYMENT_KINDS`'e `mobil` eklenir ve ayrı satır gösterilir. Sıra: önce panel payı yayına girer, sonra kasa `currency` gönderir. Panel, KP-9 (b, c) yayında değilken para birimi TRY olmayan günü kabul etmez; gün kasanın kuyruğunda bekler | KP-2, KP-4 | M + M | Eski panele giden Kenya günü yanlış toplanmaz; alansız yük TRY sayılır; hesap sözleşmesi iki depoda güncel |
| KP-9 | panel | **Para birimine göre gösterim ve "Tümü" ayrımı.** (a) Şube seçiliyken şubenin para birimi; (b) "Tümü", şube karşılaştırma ve kıyas yalnız aynı para birimini toplar; (c) e-postalar, asistan, MCP, dışa aktarım; (d) KDV hariç ciro ve kâr yabancı şubede kasanın gün dökümünden ve kalemin oranından (genel `settings.kdv` yalnız TR şubelerinde) | KP-2, K1 | L | TL ile KES'i toplayan tek yol kalmaz (tarama testi); KES şubesinde net ciro kasanın Z'sindeki matrah toplamına eşit; Tuzla ve Marina'nın rakamları ve e-postaları aynı |
| KP-10 | panel | **İş türü → açık ekranlar.** Yeni özellik kimliği eklenmez, `branches.features` verisi değişmez: `FEATURE_SCREENS` kuralına iş türü koşulu eklenir; `screenFeatureOn`, `navTreeFor`, `featureHere` iş türünü de okur. Perakendede gizli: karaoke, sipariş, garson, site menüsü, reçete, hammadde, komisyon ve yemek kartı, Paraşüt, fatura okuma, bordro, yazarkasa Z, KDV ve nakit planı, muhasebe paketi, WhatsApp kasa metni. Yabancı şube Paraşüt, komisyon, eski kasa ve çalışma takvimi ayarında Tuzla'ya bağlanmaz | KP-2 | M | Tuzla ve Marina'nın menü ağacı ve adresle açılan ekranları PR öncesiyle aynı (test); perakende şubede bu ekranlar yok |
| KP-11 | kasa (Uzaktan) | **Uzaktan'da kasa başına para birimi:** özet, raporlar, "Tümü" toplamı, asistan araçları, Merkez özeti; Uzaktan ürün komutlarında kasanın vergi listesi | KP-5, KP-6 | M | İki para birimli iki kasa aynı Uzaktan'da doğru simgeyle; "Tümü" farklı para birimini toplamaz |

### Dalga 1b: sahibin 8 Aralık istekleri

| # | Depo | İş | Bağımlı | Boyut | Kabul ölçütü |
| --- | --- | --- | --- | --- | --- |
| KP-41 | kasa | **Kart başka POS'tan çekildi** (genel, her kasa). Yazarkasa bağlıyken tam tutarlı kartta ikincil düğme: ödeme cihaza gitmeden "Kart" olarak yazılır, isteğe bağlı onay kodu nota düşer, denetim kaydına yazılır. Z ve banka kıyası var olan "yazarkasadan geçmeyen" hesabını kullanır | — | M | Yazarkasası kapalı kasada hiçbir şey değişmez; elle kart Z'de "yazarkasadan geçmeyen › Kart"ta, Pavo kıyasında düşülmüş; her kayıt denetimde |
| KP-42 | panel | **Şube açma sihirbazı** (konsol, `/yonetim/yeni-sube`): tip (iş türü, sektör) → ülke ve dil → kimlik ve fiş → özellikler (tipin kümesi, §3.4) → sahiplik → kasa ve ilk personel → gözden geçir. Var olan `wizard.tsx`; bitirince tek `createBranch`. Eski form "Hızlı ekle" olarak kalır | KP-2 | L | Türkiye'de kafe şubesi sihirbazla bugünkü formla aynı kaydı üretir; telefon ve bilgisayar taraması; `tests/sihirbaz-cift-dokunus.test.ts` |
| KP-43 | panel, kasa | **Özellik kataloğu:** tip başına özellik kümesi tek kayıtta (panel `src/lib/sube-tipi.ts`); yeni kimlikler tipe bağlıdır (kafe şubelerinin kayıtlı dizisi, kartı ve çipleri değişmez); şubenin seçimi `profil.ozellikler` ile kasaya gider, kasa bilmediğini yok sayar | KP-2, KP-3 | M | Tuzla ve Marina'nın Özellikler kartı PR öncesiyle aynı (test); perakende şube kafe özelliklerini görmez |
| KP-44 | panel | **Sahiplik (franchise ilk dilim):** şubede sahiplik alanı ve franchise sahibinin adı, e-postası. Davet ve rol yok (KP-34) | KP-2 | S | Sahiplik sihirbazda ve konsolun şube sayfasında görünür; hiçbir yetki değişmez |

### Dalga 2: perakende çekirdeği

| # | Depo | İş | Bağımlı | Boyut | Kabul ölçütü |
| --- | --- | --- | --- | --- | --- |
| KP-12 | kasa | **Perakende ön ayarı.** `isTuru = perakende` → masasız kip, bar ve bahşiş kapalı; Masalar, Mutfak/Bar, rezervasyon, çağrı ekranı, karaoke, platformlar, seçenekler, yemek kartı, yazarkasa cihazı ayarı gizli ve uçları kapalı. Tohum değişmez: `server/sync/sitesiz-kurulum.ts` temizliği kurulum ve açılış yanıtındaki profili okur; perakendede masa yazmaz, tohumun ödeme türlerini Cash, Card, M-Pesa ile değiştirir (aynı tek işlemde). Temizlikten sonra gelen profil bunları değiştirmez, yöneticiye uyarı düşer. Eğitim kipi `demoMode`'a ve vergi bildirimi durumuna bağlanır | KP-3, KP-4 | M | Perakende kasada bu ekranlar ve uçlar yok; kafe kasasında aynı; e2e perakende taraması |
| KP-13 | kasa | **Ürün alanları:** `sku`, grup kodu, serbest nitelikler (ad, değer: renk, ebat), satış birimi, liste fiyatı (boş bırakılabilir sütunlar), barkod dizini. KRA alanları (menşe ülke, ambalaj ve miktar birimi, sınıflandırma kodu, KRA ürün kodu) eTIMS dalgasında | — | S | Göç yalnız ekleme (`tests/geri-donus.test.ts`); kafe ürünleri etkilenmez |
| KP-14 | kasa | **Büyük katalog:** 3.500 ve 10.000 ürünle ölçüm (açılış yükü, arama); barkodla ürün ucu; sunucuda arama; ürün yükü koşullu | KP-13 | M | Ölçüm belgede; 10.000 üründe barkod okutmadan satıra süre ve açılış yükü hedefi ölçümle konur ve tutulur |
| KP-15 | kasa | **Perakende satış ekranı.** (a) Okut → satır, arama, adet, indirim, ödeme, fiş; (b) beklet ve geri çağır, aynı grubun öbür renk ve ebatları, müşteri ve KRA PIN'i. Var olan sipariş ve ödeme servisleri; "adisyon" ve "masa" sözü yok | KP-7, KP-12, KP-14 | L | Klavye gibi çalışan okuyucuyla odak nerede olursa olsun ürün eklenir; 320 px ve kasa ekranında e2e; toplamı sunucu hesaplar |
| KP-16 | kasa | **Stok defteri.** (a) Hareket tablosu; satışta düşme ve iadede geri alma aynı işlemde. (b) Mal kabul ve sayım ekranları: her mal kabul kaynak taşır (ithalat beyanı no, tedarikçi faturası no ya da düzeltme nedeni); hareket türleri KRA'nın stok kodlarıyla eşlenebilir; açılış sayımı dosyadan toplu girilir. (c) Stok raporu; "stok yetersizse satma" (eTIMS açıkken kilitli açık; yetkili onayıyla anında sayım düzeltmesi) | KP-13 | L | Satış ve stok tek işlemde; her düzeltme denetim kaydında; "Denemeyi bitir" stok tablolarını da temizler; kafe kasasında stok kapalı ve davranış aynı |
| KP-17 | kasa, panel | **Günler arası iade ve değişim.** (a) Fişi bul, satır seç, neden, süre ve hijyen kuralı, yetkili onayı, iade yolu: asıl fişe bağlı ayrı iade belgesi (yalnız eksi tutar, neden kodu ve alıcı adı). (b) Değişim iki kayıttır: iade belgesi + yeni satış, fark yeni satışın ödemesidir; mağaza kredisi. (c) Gün yükünde önceki gün iadesi ayrı blok; panel kabul eder, Kasa raporu ve Satışlar'da ayrı gösterir; hesap sözleşmesi | KP-8, KP-16 | L | Aynı satır iki kez iade edilemez; stok geri gelir; iade asıl günün ve bugünün cirosunu bozmaz; kafede "önceki gün iade edilemez" kuralı aynı; "Denemeyi bitir" iade ve kredi kayıtlarını temizler |
| KP-18 | kasa | **Ödemede işlem kodu:** ödeme kaydında referans alanı (M-Pesa kodu, kart onay kodu). Kod tür içinde tekildir; ikinci kullanım reddedilir, yetkili onayıyla aşılır ve denetim kaydına yazılır | KP-12 | S | Gün sonu M-Pesa ve kart için işlem listesi verir (kod, tutar, saat, kasiyer) ve dışa aktarılır |
| KP-19 | kasa | **Fiş:** dil ve para profili; oran başına matrah ve vergi tablosu (2 ondalık); mağaza adı, adresi ve PIN'i; iade fişi; eğitim fişi "THIS IS NOT AN OFFICIAL RECEIPT"; eTIMS alanları için yer | KP-5, KP-6, KP-7 | M | TR fişinin HTML'i bayt bayt aynı (KP-5a'nın testi); KES fişinde Türkçe sözcük yok |
| KP-20 | panel | **Perakende kataloğu:** şubeye bağlı, kafe ürün tablolarından ayrı model (barkod, SKU, ad, grup, renk, ebat, kategori yolu, liste ve satış fiyatı, vergi kodu, alış maliyeti; KRA alanları); kısa tasarım notu + göç | KP-2, K1 | M | Kafe ekranlarında tek perakende kalemi görünmez (tarama testi); barkod şubede tekil |
| KP-20b | panel | **Gün alımında perakende satırı:** satır şubenin perakende kataloğuna bağlanır; `resolvePosLine`'ın kafe adımları (kalem, site, ad eşleştirmesi) perakende şubede atlanır; Satışlar ve kâr bu katalogla hesaplanır | KP-8, KP-20 | M | Kenya gününün hiçbir satırı `products`'a bağlanmaz (test); Satışlar perakende şubede dolu |
| KP-21 | panel | **Toplu içe aktarma** (CSV/XLSX): şablon (KRA sütunları dahil), önizleme, doğrulama (tekillik, fiyat, vergi kodu; EAN-13 ise sağlama, başka biçim uyarıyla kabul), fark raporu, geri alma | KP-20 | M | 3.500 satırlık dosya önizlenir ve tek işlemde yazılır; hatalı satır nedeni ile listelenir; ikinci aktarım yalnız farkı yazar |
| KP-22 | panel, kasa | **Menü ucunda perakende kalemi:** kalemde barkod, SKU, grup, renk, ebat, vergi kodu, liste fiyatı, KRA alanları; sayfa tavanı; kasa okur ve ürünlere yazar (KRA ürün koduna dokunmaz); `PANEL_KDV` profildeki oranlardan. Menü kipi seviyesi artmaz (§3.3 kural 3) | KP-6, KP-13, KP-20 | M + M | Eski kasa ek alanları yok sayar; 3.500 kalem kasaya eksiksiz iner |
| KP-23 | panel | **Perakende ürün ekranı:** arama, kategori ağacı, grup, toplu fiyat ve indirimli fiyat, vergi kodu, kategoriye toplu sınıflandırma kodu atama | KP-20 | M | 3.500 kalemde liste akıcı (ölçüm); fiyat değişikliği denetim kaydında |
| KP-24 | kasa, panel | **Stok özeti panelde:** kasa gün sonuyla stok özetini yollar; panelde perakende stok ekranı (kalan, tükenen, hareket toplamı) | KP-17, KP-20 | M + M | Yük 256 KB sınırını aşmaz (sayfalı ya da ayrı uç: PR'da karar); kafe şubesinde ekran yok |
| KP-32 | kasa | **Ortak ekranların İngilizcesi:** giriş, ödeme, kasa ve gün sonu, sunucunun perakende yollarındaki hata iletileri (kod + sözlük), bildirimler | KP-7, K6 | L | Kasiyerin bir günde gördüğü her ekran İngilizce (e2e akışı); TR çıktısı aynı |
| KP-25 | kasa | **Demo ve e2e:** tarayıcı demosunda Kenya perakende profili (`docs/DEMO.md`), e2e'de perakende rotaları ve İngilizce tarama | KP-15, KP-32 | M | Sahip demoyu tarayıcıda açıp satış, iade ve gün sonunu dener; perakende rotalarında Türkçe metin kalmaz |

### Dalga 3: Kenya uyumu (KP-26…KP-29 ve KP-0 ertelendi: eTIMS ilk açılışta yok)

| # | Depo | İş | Bağımlı | Boyut | Kabul ölçütü |
| --- | --- | --- | --- | --- | --- |
| KP-26 | kasa | **Vergi bildirim katmanı:** cihazsız sağlayıcı arayüzü; sonuçta fatura no, imza, QR; eğitim simülatörü. Satış KRA'dan başarı yanıtı gelince kapanır ve fiş o zaman basılır; yanıt yoksa "KRA bekleniyor". Kuyruk (`outbox`) yalnız yanıtı alınamayan aynı isteğin yinelenmesi içindir; mükerrer yanıtı ikinci fatura üretmez. "Beklemede" fişi ve kesintide satış varsayılan kapalıdır, yalnız müşavirin yazılı görüşüyle açılır. Bildirim açıkken bildirilmiş satışta yeniden açma, ödeme iadesi ve kalem iadesi uçları reddedilir: her geri alma (aynı gün dahil) KP-17'nin iade belgesinden geçer. Yazarkasa sağlayıcı dallarına dokunmaz | KP-6, KP-15, KP-17 | L | Aynı satış iki kez bildirilmez; TR kasasında katman kapalı; "Denemeyi bitir" vergi kuyruğunu temizler |
| KP-27 | kasa | **eTIMS OSCU bağdaştırıcısı.** (a) Cihaz başlatma, anahtarın saklanması, kod ve sınıflandırma listeleri (sınıflandırma kodu KRA listesine karşı doğrulanır; kodu boş ya da geçersiz kalem eTIMS açıkken satışa çıkmaz); (b) ürün kaydı ve satış; (c) iade belgesi; (d) stok hareketi, açılış stoğu, ithalat ve alış eşlemesi (ithalat satırı onaylanan mal ayrıca düzeltme girişi olarak bildirilmez). Kenya profilinde "gerçek kullanıma başla" canlı başlatma yapılmadan açılmaz | KP-0, K4, KP-16, KP-17, KP-26 | L | Test ortamına karşı kayıtlı yanıtlarla sözleşme testleri; şartnamedeki belirsizlikler (kimlik başlıkta mı, QR biçimi, karma ödeme kodu, tutarın KDV dahil gitmesi, açılış stoğunun hareket türü) test ortamında doğrulanıp belgeye yazılır |
| KP-28 | kasa | **eTIMS fişi ve raporları:** zorunlu alanlar, QR, kopya ve eğitim damgası; takvim gününe göre X, Z ve ürün raporu | KP-19, KP-27 | M | Fiş şartnamedeki alan listesini karşılar (denetim listesi belgede) |
| KP-29 | belge, süreç | **Onay ve canlıya geçiş.** (a) Başvuru: mimari belge, test kanıtları, mağazanın şirketi adına dosya (K4 aracı firma olursa bunun yerine aynı arayüze aracı firma bağdaştırıcısı). (b) Canlıya geçiş: geçici onay alındı, canlı ortamda cihaz başlatıldı, ürünler kaydedildi, açılış stoğu bildirildi, ilk gerçek fatura KRA'da göründü | KP-28 | M | **Yasal ilk satış (b)'nin kabulüdür** |
| KP-30 | kasa, Uzaktan | **M-Pesa otomatik onay:** ödeme istemi, sonuç sorgusu, Uzaktan'da geri çağrı ucu, till ödemesini satışa eşleme, mutabakat raporu, iade | KP-18, Daraja hesabı | L | Onaylanmamış ödeme satışı kapatmaz; anahtarlar ortamda, kodda değil |
| KP-31 | kasa | **Kart cihazı bağdaştırıcısı** (yalnız cihaz ve belgesi belli olunca: MP45P, Pesapal Sabi ya da banka cihazı) | KP-18, cihaz belgesi | ? | Tutar elle girilmez; sonuç gelmeden satış kapanmaz |

### Dalga 4: yönetim ve dil

| # | Depo | İş | Bağımlı | Boyut | Kabul ölçütü |
| --- | --- | --- | --- | --- | --- |
| KP-33 | kasa | **Perakendeye gereken yönetim ekranları İngilizce:** ürün, personel, ödeme türleri, stok, ayarlar | KP-32 | M | Mağaza müdürü kasadan bu ekranları İngilizce kullanır |
| KP-34 | panel (+ Uzaktan) | **"Şube sahibi" rolü (DS-4/5), Uzaktan'da şube kapsamı (DS-6) ve panelin dar kapsamlı İngilizcesi** (giriş, Bugün, Kasa raporu, Stok, e-postalar). Franchise kapsamda olduğu için koşulsuz | KP-9, KP-10, KP-44 | L | Bu rol öbür şubelerin hiçbir rakamını hiçbir yoldan okuyamaz (uç uç test) |

### Dalga 5: sonrası (sahip isterse)

| # | Depo | İş |
| --- | --- | --- |
| KP-35 | panel, kasa | Kampanya: ürün ve kategori indirimi, promosyon kodu, "X al Y öde" (sitedeki kurallarla aynı: ürün başına tek indirim) |
| KP-36 | kasa | Müşteri kaydı ve Prestige hesabına bağlama; fiyatsız hediye fişi |
| KP-37 | panel, site | Site ile ürün, stok ve sipariş eşitleme; mağazadan teslim (site tarafı API verirse) |
| KP-38 | kasa, panel | Mağazalar arası stok aktarımı (ikinci mağaza açılırsa) |
| KP-39 | kasa | El terminali: AsilPOS'u açan, cihazın yazıcısını ve kartını kullanan Android uygulaması (cihaz belli olunca) |
| KP-40 | kasa, panel | Sürüm halkası (DS-12): Kenya kasası güncellemeyi ileri alınınca alır |

## 5. Sıra

Bağlayıcı olan §4'teki **Bağımlı** sütunudur. Üç kol paralel yürür:

- **Panel:** KP-2 → KP-3; KP-2 → KP-10; K1 gelince KP-9 ve KP-20 → KP-20b, KP-21, KP-23.
- **Kasa:** KP-4 → KP-5, KP-6, KP-7, KP-12; KP-13 → KP-14 → KP-15; KP-13 → KP-16 → KP-17.
- **Süreç:** KP-0 ilk gün başlar (kod beklemez).

**Kritik yol:** KP-13 → KP-16 → KP-17 → KP-26 → KP-27 → KP-28 → KP-29 (a, b). KP-27 ayrıca K4'e ve test hesabına,
KP-29b KRA'nın inceleme süresine bağlıdır.

Aynı dosyaya yazan PR'lar aynı anda açılmaz; birleşme sırası:

- Göç üreten kasa PR'ları (aynı şema dosyası, sıradaki göç numarası): KP-13 → KP-6b → KP-18 → KP-16a → KP-17.
- `src/lib/print.tsx`: KP-5b → KP-7 → KP-19.
- Gün yükü (`server/sync/lafmaliyet.ts`): KP-8 → KP-17 → KP-24.

### 5.1 Panelde para birimi: kesin sıra (KP-8'in panel payı ve KP-9)

Tasarım koda karşı sınandı (9 Aralık). Kararlar:

- **Biçim:** açık biçimleyici, `paraBicimi(birim)`. TRY'de bugünkü `tl`, `tl2`, `tlUnit`, `money` fonksiyonlarının kendisi
  döner (kimlik eşitliği testle sabit), bugünkü çağrılar değişmez. Sunucuda `seciliPara()`; istemcide sayfanın koyduğu
  bağlam. Bağlamın varsayılanı TRY değil "bilinmiyor"dur: sağlayıcı yokken yabancı şubede tutar "—" yazılır, ₺ yazılmaz.
  Modül değişkeni (eşzamanlı isteklerde güvensiz), AsyncLocalStorage ve React `cache` kutusu (sessizce TRY'ye düşer)
  reddedildi.
- **KES gösterimi:** simge yerine kod, mağazanın kendi sitesindeki gibi ("KES 5,260"). Kasada şubenin yereliyle
  "KES 5,260", panelde panelin diliyle "5.260 KES"; kesir yok. Biçim `Intl`'in para birimi stiline bırakılmaz (sürüme göre
  "Ksh" ya da "KES" yazar): sayı yerelin biçimleyicisinden, kod tablodan gelir.
- **"Tümü"** yalnız ana para birimindeki (TRY) şubeleri toplar. `branchWhere` DEĞİŞMEZ (denetim kaydı, bildirim günlüğü,
  personel, vardiya ve özel günler "Tümü"de Kenya'yı göstermeye devam eder); para tabloları yeni `paraBranchWhere` ve
  `paraBranchWhereWithShared`'den okur, şube listesi üstünden toplayanlar `toplamaSubeleri()`'nden.
- **Saklama:** para birimi sütunu ve göç yok; `branches.currency`'den türetilir. Şubede para kaydı varken para birimi
  değişmez (kilit genişler).
- **İki kapı, ikisi de ayar değil kod sabiti:** `SUBE_ACILABILIR_PARA_BIRIMLERI` (yabancı para birimli şube açılabilir
  mi) ve `GUN_KABUL_PARA_BIRIMLERI` (o şubenin günü kabul edilir mi). İkisi de `["TRY"]` ile başlar.
- **Ret, kasada gün kaybettirmez:** kapı kapalıyken ve tanınmayan para biriminde 503 `currency_not_ready` (bugünkü kasa
  bunu kendiliğinden yeniden dener); şubeninkiyle uyuşmayan para biriminde 409 `currency_mismatch`, kasa onu
  `wrong_branch` gibi işlemeyi öğrendikten sonra (K2) görülebilir.

| Sıra | Dal | İş | Tuzla ve Marina |
| --- | --- | --- | --- |
| P0 | #437 ve #438'in içinde | **Şube açılış kapısı.** Yabancı para birimli şube açılamaz, TR şubesi öyle bir ülkeye çevrilemez; sihirbazda Kenya "Yakında". Neden: öyle bir şube yalnız var olarak sabah özetinin alıcı gruplarını, Bugün'ün "Tümü"sünü, zili ve asistanın şube listesini değiştirir | Değişmez |
| P1 | `para-altin-testleri` | Bugünkü çıktı bayt bayt sabitlenir: gün sonu e-postası, sabah ve haftalık özet (alıcı grupları dahil), MCP yanıtları, dışa aktarım, Gelir-gider rakamları, zil metinleri, Genel bakış içgörüleri; ayrıca "Kenya şubesi var, verisi yok" durumu | Yalnız test |
| P2 | `kp8-gun-para-birimi` | Gün yükünde `currency` (yoksa TRY) ve `kind: mobil`; 503 `currency_not_ready`, 409 `currency_mismatch`; kabul kapısı; para kaydı olan şubede para birimi kilidi; hesap sözleşmesi §1, §5, §6 (iki depoda aynı bayt, aynı gün) | Alan gelmez, yanıt ve özet aynı |
| P3 | `para-hazir-ekranlar` | Biçimleyiciye geçmemiş her para ekranı yabancı şubede "bu şubenin para biriminde henüz gösterilmiyor" der; Faturalar, Tedarikçiler ve cari yabancı şubede kapalı (şubesiz kayıtlar TRY sayılır) | Değişmez |
| P4 | `tumu-ana-para` | `paraBranchWhere`, `toplamaSubeleri()`; veri kümesi, şube karşılaştırma, kıyas, Bugün, nakit planı, zil, işçilik, kayıp önleme, sayım, stok tahmini, içgörüler, personel avansı, kâr payı; yabancı şubede firma kipi ve işletme geneli kayıt yok; seçicide para birimi rozetli ayrı grup; kaynak taraması (`kind === "fiziksel"` süzgeci ve para tablosunu `inArray` ile okuma dahil) | Sonuç kümeleri aynı (altın testler) |
| P5 | `para-bicimi-temel` | Yalnız temel: `paraBicimi`, simge, `seciliPara()`, istemci bağlamı, kimlik eşitliği testi | Değişmez |
| P6 | `tumu-eposta-asistan-mcp` | Özet e-postalarının grupları para birimine göre; yabancı şubenin alıcısı sessizce düşmez (desteklenene dek düştüğü günlüğe yazılır); MCP, asistan, dışa aktarım, muhasebe paketi | E-posta, yanıt ve dosya aynı |
| P7 | `ad-esleme-sube-ayrimi` | Ad eşlemesi ve "adı hatırla" yabancı şubenin satırını Türkiye ürününe bağlamaz (bugün küresel: "Espresso" adlı Kenya satırı TR ürününe bağlanır, TR reçetesiyle stok düşer). KP-20b gelene dek yabancı şubenin satırı ürünsüz kalır | Değişmez |
| P8 | `para-bicimi-kasa-ekranlari` | Bugün, Kasa raporu (mobil ödeme ayrı satır), gün sonu e-postası, zil ve asistanın tutar metinleri | Aynı |
| P9 | `sube-kapisi-ac` | Açılış kapısına KES. Koşul: P3, P4, P6 yayında; kasada K1, K2 yayında | Değişmez |
| P10a, P10b | `para-bicimi-raporlar` | Genel bakış, Satışlar, Gelir-gider; Giderler, Harcamalar, Zayi, Raporlar | Aynı |
| P11 | `yabanci-kdv` | Yabancı şubede KDV hariç ciro ve kâr: kasanın gün dökümündeki matrah, dökümsüz günde ülkenin oranı (KE %16) | Aynı |
| P12 | `kenya-gunu-ac` | Para sızıntısı taraması CI'da (Kenya kapsamında "₺" ve " TL" yok; Tümü, Tuzla ve Marina'da Kenya'nın tutarı yok; zil ve asistan yanıtları dahil), sonra kabul kapısına KES. Koşul: P7, P8 yayında | Değişmez |

Kasanın payı (KP-5'ten sonra, `profil-seviyesi` üstüne): **K1** `currency` yalnız profil TRY değilken gönderilir; **K2**
`currency_not_ready` ve `currency_mismatch` `wrong_branch` gibi bekletilir, profil değişince hemen yeniden denenir, hata
metni "Panel bu para birimini henüz kabul etmiyor"; **K3** mobil para `kind: mobil`, `zField: other`; **K4** hesap
sözleşmesi ve SHA sabiti. Sonraya: KP-6b'de `lines[].vatRate`, KP-11'de Uzaktan'ın "Tümü"sü.

**Eğitim kipi:** Dalga 2 bitince (KP-25 dahil) mağaza eğitim kipinde dener. Eğitim fişi resmî fiş değildir. "Denemeyi
bitir" stok, iade, kredi ve vergi kuyruğu kayıtlarını temizler; açılış sayımı gerçek kullanıma geçtikten sonra girilir.

## 6. İlk açılış kümesi

Mağazada ilk satış için gerekenler (eTIMS'siz, sahibin 8 Aralık kararı): **KP-1 … KP-22 (KP-20b dahil), KP-32,
KP-41 … KP-44.** eTIMS dalgası (KP-0, KP-26 … KP-29) sonradan gelir; o güne kadar satış belgesini mağaza başka yoldan
keser.

Açılış koşulları (görev değil, denetim listesi):

1. KP-9 (b, c) yayında: yoksa panel Kenya şubesini açtırmaz ve gününü kabul etmez (§5.1'in iki kapısı: P9 ve P12).
2. KP-11 birleşene kadar Kenya kasası sahibin Uzaktan hesabına bağlanmaz (yoksa Uzaktan'ın "Tümü"sü TL ile KES'i toplar).
3. Kenya kasası canlı başlatmadan önce elle gönderime alınır (K9); güncelleme, eTIMS sözleşme testleri o derlemede
   geçtikten sonra gönderilir.
4. §7'deki müşavir teyitleri alındı.

Açılışı beklemeyenler: KP-23, KP-24, KP-25, KP-30, KP-33 açılıştan hemen sonra; KP-31, KP-34 ve Dalga 5 koşula bağlı.

## 7. Kod dışı ön koşullar (mağaza ve sahip)

1. Mağazayı işleten Kenya şirketinin adı, KRA PIN'i, KDV kaydı; eTIMS test ortamına (etims-sbx.kra.go.ke) kayıt (KP-0).
2. **Kenya'daki mali müşavire sorulacaklar:** KDV kaydı ve ürünlerin oranı; etikette KDV dahil fiyat; nakitte
   yuvarlama; stok bildirimi yükümlülüğü (ciro eşiği, yürürlük); internet kesintisi prosedürü (24 saat içinde KRA'ya
   yazılı bildirim, yedek kayıt yolu; mağazaya yazılı talimat); bağımsız kart cihazında tutarın elle işaretlenmesi; ODPC
   kaydı (müşteri adı ve PIN'i saklanacak).
3. Malı kim ithal ediyor: mağazanın PIN'i mi, ayrı şirket mi (mal kabulün ve açılış stoğunun biçimini belirler).
4. Ürün dosyası: barkod, ad, kategori, renk, ebat, raf fiyatı (KES), vergi kodu, alış maliyeti, menşe ülke, birim. Yoksa
   sitenin geliştiricisinden dışa aktarım.
5. Açılış sayımı (stok defterinin ve eTIMS'in açılış stoğu).
6. M-Pesa: till ya da paybill numarası kimin adına; otomatik onay için Daraja hesabı.
7. Donanım: Windows kasa bilgisayarı, klavye gibi çalışan barkod okuyucu, 80 mm fiş yazıcısı, para çekmecesi, **yedek
   internet (4G)**.
8. Kart: hangi banka ya da kuruluş; cihaz belli olunca geliştirici belgesi (KP-31).

## 8. Riskler

| Risk | Karşılığı |
| --- | --- |
| eTIMS onayı uzar ya da kendi bağlantımız kabul edilmez (3 teknik personel, Kenya belgeleri) | KP-0 ilk gün; KP-27 K4'ten önce başlamaz; bağdaştırıcı değiştirilebilir; aracı firma yolu açık |
| OSCU'da internet kesilince fiş yok, satış bekler | Yedek hat; kesinti prosedürü (§7.2); kesintide satış şartsa VSCU bağdaştırıcısı |
| Aynı derleme Türkiye'deki canlı kasaya gider | Her şey profille kapalı; §3.3 kuralları; profil seviyesi; Kenya kasası elle gönderimde |
| Panelde TL ile KES karışır, Madame Coco verisi L'Affogato yöneticilerine açık | KP-8'in kapısı; KP-9; ayrı katalog (KP-20, KP-20b); gerekirse KP-34 ya da ayrı panel (K1) |
| Bildirilmiş fatura kasada değiştirilir, KRA kaydıyla ayrışır | eTIMS açıkken yeniden açma ve ödeme iadesi kapalı; her geri alma iade belgesi (KP-26, KP-17) |
| İngilizce arayüz her sonraki PR'a iki dil yükü getirir | Yalnız perakende yüzü; sözlük eksikse Türkçe'ye düşer; eksik anahtar testi |
| Katalog büyüklüğü (3.500+, ileride 10.000) kasayı ve menü ucunu zorlar | KP-14 önce ölçer; hedef ölçümle konur |
| 3.500 kaleme KRA sınıflandırma kodu atamak el işi | Dosyada sütun; kategoriye toplu atama (KP-23); kodsuz kalem satışa çıkmaz |
| Site lansman öncesi: fiyat ve stok verisi gerçek değil | Katalog mağazanın dosyasından; site verisi yalnız örnek |
| eTIMS şartnamesi çelişkili ve değişiyor (stok duyurusu Eylül 2026) | Her belirsizlik test ortamında doğrulanır; oranlar ve kodlar KRA'nın listesinden okunur, koda gömülmez |
| Kart cihazı belirsiz | Elle işaret yolu açılışa yeter (K5); işlem kodu tekil ve gün sonunda listeli (KP-18) |

## 9. Sahibe açık sorular

1. **K1:** Madame Coco Kenya L'Affogato'nun panelinde şube mi olsun (öneri, bugünkü istek), yoksa 1 Aralık kararındaki
   gibi ayrı panel mi? Kenya'dan biri panele ya da Uzaktan'a girecek mi, L'Affogato'nun rakamlarını görmemeli mi?
2. **K4:** eTIMS'e kendi bağlantımızla mı, onaylı aracı firmayla mı gidilsin? Mağazanın bugün kullandığı bir eTIMS
   çözümü ya da POS var mı? İnternet kesilince satışın beklemesi kabul edilebilir mi?
3. **K6:** Kasada İngilizce yeterli mi, Svahili gerekli mi? Panel Türkçe kalabilir mi?
4. Kaç mağaza, kaç kasa? Adres ve açılış tarihi?
5. Ürün dosyası kimde; raf fiyatı sitedeki indirimli fiyat mı, liste fiyatı mı; fiyatlar KDV dahil mi?
6. Mağazadaki bütün ürünler sitedeki EAN-13'le mi etiketli; yerel ya da barkodsuz ürün var mı?
7. Malı kim ithal ediyor: mağazanın şirketi mi, ayrı bir şirket mi?
8. madamecoco.co.ke'yi kim geliştiriyor; ürün ve stok dışa aktarımı verebilir mi; site ve mağaza stoğu ortak mı?
9. İade kuralı sitedekiyle aynı mı (14 gün, mağaza kredisi)?
10. Kenya'nın rakamları sabah e-postasına ve "Tümü"ye girsin mi (öneri: ayrı gösterilsin, toplanmasın)?
11. Panelde alış maliyeti ve kâr izlenecek mi; alış hangi para biriminde?

## 10. Bu belgede doğrulanmayanlar

- Ev tekstili ve kozmetiğin KDV oranı; işletmenin KDV kaydı; etikette KDV dahil fiyat zorunluluğu; nakitte yuvarlama;
  ODPC kaydı; bağımsız kart cihazında elle işaretin uygunluğu.
- eTIMS: test senaryoları ve onay süresi, karma ödemenin kodu, kısmi iadenin tekrarı, stok sıfırken sunucunun reddi,
  kimlik alanlarının başlıkta mı gövdede mi gittiği, QR biçimi, tutarların KDV dahil gitmesi (örnekten çıkarım), açılış
  stoğunun hareket türü, stok bildirimi yükümlülüğünün ciro eşiği ve yürürlük tarihi, aracı firmaların API'si ve ücreti.
- M-Pesa belgeleri resmî kaynağın bir kopyasından okundu; kart sağlayıcılarının kasa bağlantısı.
- Mağaza sayısı, adresi, işleten şirket; ürünlerin etiket barkodu; sitedeki fiyat ve stokların gerçekliği.
- Kasada 3.500–10.000 ürünle açılış yükü ve arama hızı; panelde aynı ölçekte ekran hızı.
- Boyutlar tahmindir.

## 11. Kaynaklar

- KRA: `kra.go.ke/images/publications/OSCU_Specification_Document_v2.0.pdf`, `VSCU_Specification_Document_v2.0.pdf`,
  `TIS-for-OSCU--VSCU-Technical-Specifications-v2.0.pdf`; `etims.kra.go.ke/main/signup/indexLearnMore`; stok duyurusu
  (7 Eylül 2026): `kra.go.ke/news-center/public-notices/2390-implementation-of-the-stock-management-functionality-for-electronic-invoicing`
- KDV ve yönetmelik (ikincil): `taxsummaries.pwc.com/kenya/corporate/other-taxes`,
  `ey.com/en_gl/technical/tax-alerts/kenya-gazettes-tax-procedures-electronic-tax-invoice-regulations-2024`
- M-Pesa (ikincil kopya): `github.com/JacksCodeVault/mpesa-daraja-mcp`; kart: `developer.pesapal.com/how-to-integrate/point-of-sale/api-reference`
- Veri koruma: `odpc.go.ke/faqs`
- Cihaz: `topwisesz.com/spec-pdf/TOPWISE-MP45P.pdf`
