# Plan: AsilPOS'un Kenya'da Madame Coco mağazasında perakende kullanımı (KP)

8 Aralık 2026. Yalnız plandır; **kod değişmedi**. Koda bakılarak yazıldı: kasa (bu depo) main `367fc62` (0.42.0), Asil
yönetim paneli (`okanberk-dev/lafmaliyet`) main `35d7ad2` (0.65.0). "Kasa" (Uzaktan dahil: `api/`, `src/pages/kontrol/`)
ve "panel" diye anılır; yollar o depoya göredir. Site: madamecoco.co.ke (8 Aralık'ta okundu). Koddan, siteden ya da
birincil kaynaktan okunamayan her şey **doğrulanmadı** diye yazılıdır. Sır değeri yoktur.

Sahibin sözü (8 Aralık 2026): "Kenya'da AsilPOS Madame Coco'da perakende sistemi olarak kullanılacak; yönetim
konsolundan şube açarken seçilebilsin; iki depoyu buna göre planla, görevlere ayır." Kart cihazı (Topwise MP45P) belli
değil: plan hiçbir cihaza bağlı değildir.

Üstüne kurulduğu tasarımlar: panel `docs/planlar/disariya-satis.md` (DS-1…DS-13; DS-1 ve DS-2 bitti),
`docs/planlar/ks1-sube-sihirbazi.md`; kasa `docs/03-ENTEGRASYON.md` (Sitesiz kurulum), `docs/04-YAZARKASA.md`.

## Özet

- **Bugün ikisi de Türkiye'de kafeye göre yazılmış.** Ülke, para birimi ve iş türü kavramı iki depoda da yok. Para TL'ye,
  KDV listeleri 0/10/20'ye, metinler Türkçe'ye sabit; kasada stok defteri, günler arası iade ve barkodla satış yok.
- **Çözüm tek kavram: şube profili** (ülke + iş türü). Konsolda şube açarken seçilir; panel bunu kasaya var olan kurulum
  ve bağlantı yanıtlarının içinde gönderir (yeni istek yok). Para birimi, vergi, dil, ödeme türleri ve açık ekranlar
  profilden gelir. Profil yoksa her şey bugünkü gibidir: Tuzla ve Marina'nın kasasında hiçbir şey değişmez.
- **Kenya'da yasal satışın kapısı eTIMS'tir** (KRA'nın fatura bildirimi). Kasa bunu kendisi yapar; cihaz gerekmez. Ama
  onay süreci mağazanın Kenya'daki şirketi adına yürür ve süresi KRA'ya bağlıdır: kritik yol budur, kod değil.
- **Kart ve M-Pesa cihazdan bağımsız başlar:** kasiyer ödemeyi alır, kasada türünü ve işlem kodunu işaretler (kartta
  bu yol bugün var). M-Pesa'nın otomatik onayı ve kart cihazı sonradan takılır; MP45P gelirse de gelmezse de plan aynı.
- **40 görev, 5 dalga.** İlk açılış için gereken küme §6'da. En büyük kalemler: eTIMS, kasada stok, İngilizce arayüz,
  panelde TL ile KES'in ayrılması.
- **Bir karar bekliyor:** 1 Aralık'ta "L'Affogato markası taşımayan işletme ayrı panelde olur" denmişti; bugünkü istek
  aynı panelde şube. İlk iki dalga iki yolda da aynıdır (§2 K1).

## 1. Bulgular

### 1.1 madamecoco.co.ke

- **Özel yazılım** (Next.js, kendi yönetim paneli, çok mağazalı yapı izleri); Shopify değil. **Belgelenmiş ürün API'si
  yok.** Ürün verisi sayfalardan okunabiliyor ama kalıcı yol değildir.
- **Lansman öncesi durumda:** M-Pesa "simülasyon" kipinde, ödeme sayfası "demo" diyor, şirket adı, KRA PIN'i ve telefon
  boş. Bugünkü fiyat ve stok rakamları gerçek mağazayı yansıtmayabilir.
- **Katalog:** 3.492 ürün, 284 kategori, 3–4 seviyeli ağaç (Bedroom 1.329, Tableware 699, Bathroom 632, Kitchen 400…).
- **Her varyant ayrı üründür:** kendi barkodu ve kendi stoğu var; renk ve ebat aynı grup koduyla bağlanıyor. Ürün kodu =
  barkod = EAN-13 (868 önekli, Türkiye). Setler tek barkodlu tek ürün.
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
  KRA'nın Java programı kasada çalışır, çevrimdışı imzalar (24 saate kadar). **OSCU'da KRA yanıtı gelmeden yasal fiş
  basılamaz:** internet kesilince satış belgesi kesilemez.
- **Fatura:** vergi kodu harfle gider (A muaf, B %16, C %0, D KDV dışı, E %8); her ürünün KRA'da kaydı (ürün kodu ve
  sınıflandırma kodu) olmalı; fişte KRA'nın döndürdüğü fatura no, imza ve QR basılır. İade ayrı belgedir ve asıl
  faturaya bağlanır.
- **Stok zorunlu:** şartname stok yetersizken mal fişi kesilmesini yasaklıyor; mal girişi, satış, iade ve sayım farkı
  KRA'ya bildirilir. İthal ürün gümrük beyanından eTIMS'e düşer ve ürünle eşlenir.
- **Onay süreci:** test ortamı → başvuru → KRA incelemesi → geçici onay → canlı. Kendi bağlanan mükellef en az 3 teknik
  personel ve mimari belge sunar; aracı firma olmak Kenya şirket belgeleri ister. Test senaryoları ve süre yayımlanmamış
  (**doğrulanmadı**). Alternatif: KRA onaylı bir aracı firmanın API'si.
- **KDV:** genel oran %16; ev tekstili, dekorasyon ve kozmetik için ayrı oran bulunmadı (**cetveller satır satır
  okunmadı**). Fiyat KDV dahil gider: "fiyatlar KDV dahildir" kuralımızla uyumlu.
- **M-Pesa (Daraja):** telefona ödeme istemi ve sonucu sorgulama kasadan dışarı doğru istekle yapılır; geri çağrı ve
  müşterinin kendisi ödediği till ödemeleri **genel bir https adresi** ister (kasa yerel ağda: bulutta karşılayıcı şart).
  Tutar tam şilin.
- **Saat:** Nairobi UTC+3, yaz saati yok: İstanbul'la aynı. İş günü hesabı değişmez.
- **Diğer:** eTIMS'in Z raporu takvim günü ister (bizim iş günümüzden farklı). Veri koruma kaydı (ODPC), nakitte
  yuvarlama, etikette KDV: **doğrulanmadı**, Kenya'daki mali müşavir teyit etmeli.

### 1.3 Kasa (bu depo)

| Konu | Bugün | Kenya perakende için |
| --- | --- | --- |
| Para | `shared/money.ts` TL'ye sabit; `tl()` ~490 çağrı; elle "₺" ~230 yerde | Biçimleyici ayarlanır; çağrılar değişmez |
| KDV | Oran listeleri 5 yerde, birbirinden farklı; vergi kodu yok | Tek kaynak (profil); %0 ile muafı ayırmak için kod |
| Dil | Çeviri altyapısı yok; ~10.000 Türkçe metin (src ~5.000) | Sözlük + yalnız perakende yüzü |
| Satış akışı | Masasız satış var (`/satis`, kip `self`, bar kapalı) | Barkod öncelikli yeni ekran, aynı sunucu servisleri |
| Ürün | `barcode` alanı var (dizinsiz), okuyucu akışı yok; varyant yok | Varyant = ayrı ürün + grup kodu; barkod dizini |
| Stok | Yok (yalnız porsiyon sayacı ve panele mal girişi) | Stok defteri: en büyük kalemlerden |
| İade | Yalnız aynı gün | Günler arası iade, değişim, iade belgesi |
| Ödeme | Türler veri güdümlü; kart elle işaretlenebiliyor | M-Pesa türü veriyle eklenir; işlem kodu alanı |
| Vergi cihazı | Pavo, Token: "cihaz ödemeyi alır, sonuç döner" | eTIMS ters sırada (önce ödeme, sonra bildirim): ayrı katman |
| Büyük katalog | Bütün ürünler açılışta gider; ölçülmedi | 3.500–10.000 üründe ölçüm ve sunucu araması |
| Panel bağı | Kurulum ve 10 dakikalık bağlantı sorusu; `kimlik` örneği | Profil aynı yanıtlara eklenir |
| Gün sonu yükü | Para birimi alanı yok; 5 ödeme alanı | `currency` ve mobil para alanı |

### 1.4 Panel

| Konu | Bugün | Kenya perakende için |
| --- | --- | --- |
| Şube | `branches`: ad, tür, kasa programı, özellikler; ülke/para/iş türü yok | Üç alan + formda seçim |
| İşletme | Tek işletme, tek veritabanı; yönetici her şubeyi görür | "Tümü" TL ile KES'i toplar: ayrılmalı |
| Ürün | `products` ad + boy tekil, reçeteli, şubesiz ortak; barkod, alış maliyeti yok | Ayrı perakende kataloğu |
| KDV | Kalem KDV'sini yazan kod yok; kasaya hep %10 gider | Vergi kodu ve oranı yazılır |
| İçe aktarma | Yok (yalnız dışa aktarma) | Barkodlu dosyadan toplu aktarma |
| Stok | Tümüyle hammadde üstünde, reçeteden düşer | Kasanın stok özeti görüntülenir |
| Özellik düzeni | `branches.features` + `FEATURE_SCREENS` + `featureHere` | İş türü aynı zincire bağlanır |
| Türkiye'ye özel | Paraşüt, fatura okuma, bordro, yemek kartı, yazarkasa Z | Perakende şubede gizli |
| Örtük bağ | Yeni şube bazı ayarlarda Tuzla'ya bağlı başlar (rapor alıcıları dahil) | Yabancı şubede bağlanmaz |
| Dil | Altyapı yok; ~1.480 dosyada Türkçe | İlk aşamada Türkçe kalır (§2 K6) |

## 2. Kararlar

Öneri yazılıdır; **(sahip)** işaretliler onay bekler, onay gelene kadar öneriyle ilerlenir.

| # | Konu | Öneri | Neden |
| --- | --- | --- | --- |
| K1 **(sahip)** | Aynı panel mi, ayrı panel mi | **Aynı panelde şube** (bugünkü istek). Para birimi ve katalog ayrımı (KP-9, KP-20) şart koşulur; Kenyalı müdür panele girecekse "Şube sahibi" rolü (KP-34) | 1 Aralık kararı marka dışı işletmeye ayrı panel diyordu. Dalga 1–2'nin kodu iki yolda da aynı; ayrı panele dönmek yalnız kurulum işidir (DS-8…12), yazılan boşa gitmez |
| K2 | Kataloğun sahibi | **Panel** (menü kipi `panel`); dosyadan toplu aktarma; kasada yerel kopya | Sitesiz şubenin var olan yolu bu; çok mağazaya hazır; site API vermiyor |
| K3 | Stoğun sahibi | **Kasa** (mağazanın defteri); panele gün sonuyla özet | İnternet yokken de doğru; eTIMS stok bildirimini kasa yapar |
| K4 **(sahip)** | eTIMS yolu | **OSCU, kasadan doğrudan**, değiştirilebilir bağdaştırıcıyla (VSCU ya da onaylı aracı firma takılabilir) | En az parça. Bedeli: internet kesilince yasal fiş yok; mağazaya yedek hat (4G) önerilir. Aracı firma hızlı başlatır ama ücretli |
| K5 | Kart ve M-Pesa | Önce **elle işaret + işlem kodu**; M-Pesa otomatik onayı ve kart cihazı ayrı görev | Cihaz belirsiz; satış buna beklemez |
| K6 **(sahip)** | Dil | **Kasanın perakende yüzü İngilizce**; yönetim ekranları ve panel ilk aşamada Türkçe | ~10.000 metnin tamamı yerine kasiyerin gördüğü ekranlar. `AGENTS.md` kural 8 buna göre güncellenir |
| K7 | Para | KES; alt birim cent tam sayı (kural 1 aynen); gösterim ondalıksız; fiyatlar tam şilin | M-Pesa tam şilin ister; site de böyle |
| K8 | Varyant | Matris yok: **her renk/ebat ayrı ürün**, ortak grup kodu | Sitedeki ve etiketteki model bu; barkod ürünü doğrudan bulur |
| K9 | Güncelleme | Pilot boyunca ortak kanal; canlıya geçmeden sürüm halkası (DS-12) kararı | Kenya kasası Türkiye'nin her güncellemesini anında almasın |

## 3. Mimari

### 3.1 Şube profili

Panelde şubenin üç alanı: **ülke** (`TR`, `KE`), **para birimi** (`TRY`, `KES`), **iş türü** (`kafe`, `perakende`).
Konsolda şube açarken iki seçim (ülke, iş türü) yapılır; para birimi ülkeden gelir. Şubenin ilk satışından sonra üçü de
değişmez.

Kasaya giden `profil` nesnesi (alan adları KP-1'de kesinleşir):

| Alan | Kenya perakende | Yokken (bugünkü kasa) |
| --- | --- | --- |
| `ulke`, `isTuru` | `KE`, `perakende` | `TR`, `kafe` |
| `paraBirimi`, `yerel`, `kesir` | `KES`, `en-KE`, 0 | `TRY`, `tr-TR`, 2 |
| `vergi` | `[{kod: B, oran: 16}, {kod: C, oran: 0}, {kod: A, oran: 0}, …]`, varsayılan `B` | bugünkü oran listeleri, kod yok |
| `dil` | `en` | `tr` |
| `vergiBildirimi` | `etims-oscu` (KP-27 gelene kadar `kapali`) | bugünkü yazarkasa ayarı |

Kurallar:

1. Profil **var olan** yanıtlara biner: kurulum kodu, kasa açılışı, 10 dakikalık bağlantı sorusu. Yeni istek yok (kural 6).
2. Yalnız ekleme: eski kasa alanı yok sayar, eski panel göndermez; ikisinde de sonuç bugünkü davranıştır.
3. Kasa profili **gün kapalıyken** uygular; ilk satıştan sonra para birimi ve ülke değişikliğini reddeder ve yöneticiye
   uyarı düşer.
4. Kasada tek bayrak `isTuru`'dur, panelde iş türü var olan özellik zincirine bağlanır. İkinci bir gizleme düzeni kurulmaz.

### 3.2 Ne nerede durur

| Ne | Sahibi | Akış |
| --- | --- | --- |
| Katalog (ürün, fiyat, vergi kodu, barkod) | Panel | Dosyadan panele → menü ucuyla kasaya (ek alanlarla) |
| Stok | Kasa | Satış, iade, mal kabul, sayım kasada → gün sonuyla panele özet |
| Satış ve iade | Kasa | Bugünkü gibi: tek veritabanı işlemi, sunucu toplamı yeniden hesaplar |
| Vergi bildirimi (eTIMS) | Kasa | Ödeme bitince kuyruğa → KRA → fatura no, imza, QR → fiş |
| M-Pesa otomatik onay | Kasa + Uzaktan | Kasa isteği yollar ve sorar; geri çağrıyı Uzaktan karşılar |
| Gün sonu ve raporlar | Kasa → panel | Bugünkü yük + para birimi; panel şubenin para birimiyle gösterir |

### 3.3 Koruma kuralları (her görevin kabul ölçütü)

1. Profil yokken çıktı bugünküyle aynıdır. Türkiye'yi sabitleyen testlere (`money`, `ui-rules`, `kdv-kisim`,
   `hesap-sozlesmesi`, `terimler`, `kontrol-sozlesme`) dokunulmaz; Kenya için yeni test yazılır.
2. Göçler yalnız eklemedir (kural 9; panelde varsayılanlı sütun). Menü kipi seviyesi yalnız `panel.menu` kaydının şeması
   değişirse artar (KP-22 karar verir).
3. TL ile KES hiçbir toplamda, e-postada, asistan yanıtında birleşmez (tarama testi).
4. Perakende kataloğu kafenin ürün, kategori ve hammadde listelerine karışmaz.
5. İade, stok düzeltmesi, fiyat değişikliği, vergi bildirimi hatası denetim kaydına yazılır (kural 4).
6. Yeni her perakende ekranı çeviri sözlüğüyle yazılır ve `e2e/run.mjs` `ROUTES`'a girer (kural 11); 320 px'te de
   çalışır (el terminali gelirse hazır).
7. Her PR açıklamasında tek satır: "Türkiye'deki kasada ne olur".

## 4. Görevler

Boyut: **S** bir günden az, **M** 1–3 gün, **L** 3 günden fazla (tahmin, ölçülmedi). Her satır ayrı dal ve ayrı PR
(L'ler parantezdeki parçalara bölünür). Kasada squash, panelde merge commit; panelde göçlü PR 22:00–03:00 birleşmez.

### Dalga 0: sözleşme

| # | Depo | İş | Bağımlı | Boyut | Kabul ölçütü |
| --- | --- | --- | --- | --- | --- |
| KP-1 | kasa, panel (belge) | **Şube profili sözleşmesi:** `docs/03-ENTEGRASYON.md`'ye yeni bölüm, panelde `docs/ASILPOS.md`. Profil nesnesi, taşıyan üç yanıt, kilit kuralları; gün yükünde `currency` ve mobil para; menü kaleminde perakende alanları | — | S | İki depoda aynı alan adları; "yokken ne olur" her alan için yazılı |

### Dalga 1: temel (Türkiye'de görünür değişiklik yok)

| # | Depo | İş | Bağımlı | Boyut | Kabul ölçütü |
| --- | --- | --- | --- | --- | --- |
| KP-2 | panel | **Şubeye ülke, para birimi, iş türü:** göç (varsayılan TR/TRY/kafe), `BranchRow`, `listBranches`/`getBranch`, `createBranch`/`updateBranch`; Şube ekle formunda "Ülke" ve "İş türü"; konsolun şube sayfasında salt okunur. İş türü yeni şubenin varsayılan özelliklerini belirler (perakendede yemek kartı kapalı) | KP-1 | M | Var olan şubeler TR/TRY/kafe; form varsayılanı bugünkü; `tests/sube-*.test.ts` geçer; ilk satıştan sonra değişiklik reddedilir |
| KP-3 | panel | **Profil kasaya gider:** kurulum, açılış ve bağlantı yanıtında `profil` (yalnız ekleme) | KP-2 | S | TR/kafe şubede yanıt bugünküyle aynı ya da yalnız ek alanlı; eski kasa testleri geçer |
| KP-4 | kasa | **Profili oku ve uygula:** `server/sync/panel-profil.ts` (`panel-kimlik.ts` örneği), `sync_state`, ayarlar ve bootstrap; gün kapalıyken uygulama, ilk satış kilidi | KP-1 | M | Profilsiz kasa bugünkü gibi; profil gün açıkken bekler; para birimi değişikliği satıştan sonra reddedilir ve uyarı düşer |
| KP-5 | kasa | **Para biçimi tek noktadan** (a: `shared/money.ts` ayarlanır biçimleyici, sunucu ve shared; b: `src` ve fişlerde elle "₺", " TL", banknot listeleri) | KP-4 | M + M | TR'de bütün testler değişmeden geçer; KES profilinde hiçbir ekranda ve fişte "₺" ya da "TL" yok (tarama) |
| KP-6 | kasa | **Vergi** (a: beş KDV listesi tek kaynaktan; b: `tax_code` sütunu ürün ve kalemde, satışta dondurma, döküm oran + kod anahtarlı, raporlar) | KP-4 | S + M | TR'de listeler ve Z bayt bayt aynı; KES'te %16, %0 ve muaf ayrı satır; kalemin kodu ürün değişse de değişmez |
| KP-7 | kasa | **Çeviri altyapısı:** bağımlılıksız sözlük (`t('anahtar')`, Türkçe varsayılan, eksikse Türkçe'ye düşer), `lang` özniteliği, büyük harf ve tarih yardımcıları profilden; `AGENTS.md` kural 8 güncellenir | KP-4 | M | TR'de çıktı aynı; `en` profilinde "i" büyütülünce "İ" olmaz; sözlükte eksik anahtar testte görünür |
| KP-8 | kasa, panel | **Gün sonu yükünde para birimi ve mobil para:** kasa `currency` ve mobil para alanını gönderir; panel kabul eder, şubenin para birimiyle uyuşmazsa reddeder | KP-2, KP-4 | S + M | Hesap sözleşmesi testleri iki depoda geçer; alansız yük TRY sayılır |
| KP-9 | panel | **Para birimine göre gösterim ve "Tümü" ayrımı** (a: şube seçiliyken şubenin para birimi; b: "Tümü", şube karşılaştırma ve kıyas yalnız aynı para birimini toplar; c: e-postalar, asistan, MCP, dışa aktarım) | KP-2 | L | TL ile KES'i toplayan tek yol kalmaz (tarama testi); Tuzla ve Marina'nın rakamları ve e-postaları aynı |
| KP-10 | panel | **İş türü → modül kümesi:** perakendede gizli: karaoke, sipariş, garson, site menüsü, reçete, hammadde, komisyon ve yemek kartı, Paraşüt, fatura okuma, bordro, yazarkasa Z, KDV ve nakit planı, muhasebe paketi, WhatsApp kasa metni. Yabancı şube Tuzla'ya örtük bağlanmaz (rapor alıcıları, takvim, Paraşüt, komisyon) | KP-2 | M | Perakende şubede bu ekranlar menüde yok ve adresle açılınca "bu şubede kullanılmıyor"; kasa raporu Tuzla'nın alıcılarına gitmez |
| KP-11 | kasa (Uzaktan) | **Uzaktan'da kasa başına para birimi:** özet ve raporlar kasanın para birimini taşır | KP-5 | M | İki para birimli iki kasa aynı Uzaktan'da doğru simgeyle; "Tümü" farklı para birimini toplamaz |

### Dalga 2: perakende çekirdeği

| # | Depo | İş | Bağımlı | Boyut | Kabul ölçütü |
| --- | --- | --- | --- | --- | --- |
| KP-12 | kasa | **Perakende ön ayarı:** `isTuru = perakende` → masasız kip, bar ve bahşiş kapalı; Masalar, Mutfak/Bar, rezervasyon, çağrı ekranı, karaoke, platformlar, seçenekler, yemek kartı, yazarkasa cihazı ayarı gizli ve uçları kapalı; kurulum tohumu masa planı ve kafe ödeme türleri yazmaz (`server/sync/sitesiz-kurulum.ts`); ödeme türleri: Cash, Card, M-Pesa | KP-4 | M | Perakende kasada bu ekranlar ve uçlar yok; kafe kasasında aynı; e2e perakende taraması |
| KP-13 | kasa | **Ürün alanları:** `sku`, grup kodu, renk, ebat, liste fiyatı (boş bırakılabilir sütunlar), barkod dizini | — | S | Göç yalnız ekleme (`tests/geri-donus.test.ts`); kafe ürünleri etkilenmez |
| KP-14 | kasa | **Büyük katalog:** 3.500 ve 10.000 ürünle ölçüm (açılış yükü, arama); barkodla ürün ucu; sunucuda arama; ürün yükü koşullu | KP-13 | M | Ölçüm belgede; 10.000 üründe barkod okutmadan satıra süre ve açılış yükü hedefi ölçümle konur ve tutulur |
| KP-15 | kasa | **Perakende satış ekranı** (a: okut → satır, arama, adet, indirim, ödeme, fiş; b: beklet ve geri çağır, aynı grubun öbür renk ve ebatları, müşteri ve KRA PIN'i). Var olan sipariş ve ödeme servisleri; "adisyon" ve "masa" sözü yok | KP-7, KP-12, KP-14 | L | Klavye gibi çalışan okuyucuyla odak nerede olursa olsun ürün eklenir; 320 px ve kasa ekranında e2e; toplamı sunucu hesaplar |
| KP-16 | kasa | **Stok defteri** (a: hareket tablosu, satışta düşme ve iadede geri alma aynı işlemde; b: mal kabul ve sayım ekranları; c: stok raporu, "stok yetersizse satma" ayarı) | KP-13 | L | Satış ve stok tek işlemde; her düzeltme denetim kaydında; kafe kasasında stok kapalı ve davranış aynı |
| KP-17 | kasa | **Günler arası iade ve değişim** (a: fişi bul, satır seç, neden, süre ve hijyen kuralı, yetkili onayı, iade yolu; b: değişim farkı ve mağaza kredisi) | KP-16 | L | İade asıl fişe bağlı, stok geri gelir, aynı satır iki kez iade edilemez; kafede "önceki gün iade edilemez" kuralı aynı |
| KP-18 | kasa | **Ödemede işlem kodu:** ödeme kaydında referans alanı (M-Pesa kodu, kart onay kodu), gün sonunda türe göre döküm | KP-12 | S | Kod zorunluluğu türe göre ayarlı; gün sonu M-Pesa'yı ayrı gösterir |
| KP-19 | kasa | **Fiş:** dil ve para profili, oran başına vergi tablosu, mağaza adı, adresi ve PIN'i, iade fişi; eTIMS alanları için yer | KP-5, KP-6, KP-7 | M | TR fişi piksel piksel aynı (var olan fiş testleri); KES fişinde Türkçe sözcük yok |
| KP-20 | panel | **Perakende kataloğu:** şubeye bağlı, kafe ürün tablolarından ayrı model (barkod, SKU, ad, grup, renk, ebat, kategori yolu, liste ve satış fiyatı, vergi kodu, alış maliyeti); kısa tasarım notu + göç | KP-2 | M | Kafe ekranlarında tek perakende kalemi görünmez (tarama testi); barkod şubede tekil |
| KP-21 | panel | **Toplu içe aktarma** (CSV/XLSX): şablon, önizleme, doğrulama (EAN-13 sağlaması, tekillik, fiyat, vergi kodu), fark raporu, geri alma | KP-20 | M | 3.500 satırlık dosya önizlenir ve tek işlemde yazılır; hatalı satır nedeni ile listelenir; ikinci aktarım yalnız farkı yazar |
| KP-22 | panel, kasa | **Menü ucunda perakende kalemi:** kalemde barkod, SKU, grup, renk, ebat, vergi kodu, liste fiyatı; sayfa tavanı; kasa okur ve ürünlere yazar; `PANEL_KDV` profildeki oranlardan | KP-6, KP-13, KP-20 | M + M | Eski kasa ek alanları yok sayar; 3.500 kalem kasaya eksiksiz iner; menü kipi seviyesi kararı PR'da yazılı |
| KP-23 | panel | **Perakende ürün ekranı:** arama, kategori ağacı, grup, toplu fiyat ve indirimli fiyat, vergi kodu | KP-20 | M | 3.500 kalemde liste akıcı (ölçüm); fiyat değişikliği denetim kaydında |
| KP-24 | kasa, panel | **Stok özeti panelde:** kasa gün sonuyla stok özetini yollar; panelde perakende stok ekranı (kalan, tükenen, hareket toplamı) | KP-8, KP-16, KP-20 | M + M | Yük 256 KB sınırını aşmaz (sayfalı ya da ayrı uç: PR'da karar); kafe şubesinde ekran yok |
| KP-25 | kasa | **Demo ve e2e:** tarayıcı demosunda Kenya perakende profili (`docs/DEMO.md`), e2e'de perakende rotaları ve İngilizce tarama | KP-15 | M | Sahip demoyu tarayıcıda açıp satış, iade ve gün sonunu dener; perakende rotalarında Türkçe metin kalmaz |

### Dalga 3: Kenya uyumu

| # | Depo | İş | Bağımlı | Boyut | Kabul ölçütü |
| --- | --- | --- | --- | --- | --- |
| KP-26 | kasa | **Vergi bildirim katmanı:** cihazsız sağlayıcı arayüzü, `outbox` kuyruğu (satış başına tek kayıt, artan bekleme), sonuçta fatura no, imza, QR; yanıt gelmeden fiş kuralı (ayar: beklet ya da "beklemede" fişi); eğitim simülatörü. Yazarkasa sağlayıcı dallarına dokunmaz | KP-6, KP-15 | L | Aynı satış iki kez bildirilmez; internet kesilip gelince kuyruk boşalır; TR kasasında katman kapalı |
| KP-27 | kasa | **eTIMS OSCU bağdaştırıcısı** (a: cihaz başlatma, anahtarın saklanması, kod ve sınıflandırma listeleri; b: ürün kaydı ve satış; c: iade belgesi; d: stok hareketi, ithalat ve alış eşlemesi) | KP-16, KP-17, KP-26, test hesabı | L | Test ortamına karşı kayıtlı yanıtlarla sözleşme testleri; şartnamedeki belirsizlikler (kimlik başlıkta mı, QR biçimi, karma ödeme kodu) test ortamında doğrulanıp belgeye yazılır |
| KP-28 | kasa | **eTIMS fişi ve raporları:** zorunlu alanlar, QR, kopya ve eğitim damgası; takvim gününe göre X, Z ve ürün raporu | KP-19, KP-27 | M | Fiş şartnamedeki alan listesini karşılar (denetim listesi belgede) |
| KP-29 | belge, süreç | **Onay dosyası:** mimari belge, test kanıtları, başvuru (mağazanın şirketi adına). K4 aracı firma olursa bunun yerine aynı arayüze aracı firma bağdaştırıcısı | KP-27 | M | Başvuru teslim edildi ya da aracı firmayla test faturası kesildi |
| KP-30 | kasa, Uzaktan | **M-Pesa otomatik onay:** ödeme istemi, sonuç sorgusu, Uzaktan'da geri çağrı ucu, till ödemesini satışa eşleme, mutabakat raporu, iade | KP-18, Daraja hesabı | L | Onaylanmamış ödeme satışı kapatmaz; aynı işlem kodu iki satışa yazılmaz; anahtarlar ortamda, kodda değil |
| KP-31 | kasa | **Kart cihazı bağdaştırıcısı** (yalnız cihaz ve belgesi belli olunca: MP45P, Pesapal Sabi ya da banka cihazı) | KP-18, cihaz belgesi | ? | Tutar elle girilmez; sonuç gelmeden satış kapanmaz |

### Dalga 4: dil ve yönetim

| # | Depo | İş | Bağımlı | Boyut | Kabul ölçütü |
| --- | --- | --- | --- | --- | --- |
| KP-32 | kasa | **Ortak ekranların İngilizcesi:** giriş, ödeme, kasa ve gün sonu, sunucunun perakende yollarındaki hata iletileri (kod + sözlük), bildirimler | KP-7 | L | Kasiyerin bir günde gördüğü her ekran İngilizce (e2e akışı); TR aynı |
| KP-33 | kasa | **Perakendeye gereken yönetim ekranları İngilizce:** ürün, personel, ödeme türleri, stok, ayarlar | KP-32 | M | Mağaza müdürü kasadan bu ekranları İngilizce kullanır |
| KP-34 | panel | **"Şube sahibi" rolü (DS-4/5) ve dar kapsamlı İngilizce** (giriş, Bugün, Kasa raporu, Stok, e-postalar). Yalnız Kenya'dan biri panele girecekse | KP-9, KP-10 | L | Bu rol öbür şubelerin hiçbir rakamını hiçbir yoldan okuyamaz (uç uç test) |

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

```
KP-1 ─┬─ KP-2 ─ KP-3 ─────────────┬─ KP-9, KP-10 (panel)
      │                           └─ KP-20 ─ KP-21, KP-23 ─┐
      └─ KP-4 ─┬─ KP-5 ─ KP-11                             ├─ KP-22 ─ KP-24
               ├─ KP-6 ────────────────────────────────────┤
               ├─ KP-7 ─┐                                  │
               └─ KP-12 ┴─ KP-14 ─ KP-15 ─ KP-25           │
   KP-13 ─ KP-16 ─ KP-17 ──────────────────────────────────┘
   KP-15 + KP-6 ─ KP-26 ─ KP-27 ─ KP-28 ─ KP-29     (test hesabı gelince; kritik yol)
```

- Panel ve kasa işleri paralel yürür; aynı depoda aynı dosyalara dokunan iki PR aynı anda açılmaz (KP-5 ile KP-7,
  KP-15 ile KP-17).
- **eTIMS test hesabı başvurusu hemen yapılır** (kod beklemez): KP-27 ona bağlıdır ve onay süresi belirsizdir.
- Dalga 2 bitince mağaza **eğitim kipinde** kullanmaya başlayabilir (KP-25'in demosu ve gerçek kasada deneme); yasal
  satış KP-27…29'a bağlıdır.

## 6. İlk açılış kümesi

Mağazada yasal ilk satış için gerekenler: **KP-1 … KP-8, KP-10, KP-12 … KP-22, KP-26 … KP-29, KP-32.**

Açılışı beklemeyenler: KP-9'un (b) ve (c) parçaları ancak Kenya şubesi panelde veri üretmeden önce bitmelidir (yoksa
"Tümü" TL ile KES'i toplar); KP-11, KP-23, KP-24, KP-25, KP-30, KP-33 açılıştan hemen sonra; KP-31, KP-34 ve Dalga 5
koşula bağlı.

## 7. Kod dışı ön koşullar (mağaza ve sahip)

1. Mağazayı işleten Kenya şirketinin adı, KRA PIN'i, KDV kaydı; eTIMS test ortamına (etims-sbx.kra.go.ke) kayıt.
2. K4 kararı: kendi bağlantımız mı, onaylı aracı firma mı. Kenya'daki mali müşavirin görüşü.
3. Ürün dosyası: barkod, ad, kategori, renk, ebat, raf fiyatı (KES), vergi kodu, alış maliyeti. Yoksa sitenin
   geliştiricisinden dışa aktarım.
4. Açılış sayımı (stok defterinin ve eTIMS'in açılış stoğu).
5. M-Pesa: till ya da paybill numarası kimin adına; otomatik onay için Daraja hesabı.
6. Donanım: Windows kasa bilgisayarı, klavye gibi çalışan barkod okuyucu, 80 mm fiş yazıcısı, para çekmecesi, yedek
   internet (4G).
7. Kart: hangi banka ya da kuruluş; cihaz belli olunca geliştirici belgesi (KP-31).

## 8. Riskler

| Risk | Karşılığı |
| --- | --- |
| eTIMS onayı uzar ya da kendi bağlantımız kabul edilmez (3 teknik personel, Kenya belgeleri) | Bağdaştırıcı değiştirilebilir (KP-26); aracı firma yolu açık; test hesabı başvurusu ilk gün |
| OSCU'da internet kesilince yasal fiş yok | Yedek hat; kuyruk ve "beklemede" fişi (hukuken teyit edilecek); gerekirse VSCU bağdaştırıcısı |
| Aynı derleme Türkiye'deki canlı kasaya gider | Her şey profille kapalı; §3.3 kuralları; Türkiye testleri değişmez; KP-40 |
| Panelde TL ile KES karışır, Madame Coco verisi L'Affogato yöneticilerine açık | KP-9 açılıştan önce; ayrı katalog (KP-20); gerekirse KP-34 ya da ayrı panel (K1) |
| İngilizce arayüz her sonraki PR'a iki dil yükü getirir | Yalnız perakende yüzü; sözlük eksikse Türkçe'ye düşer; eksik anahtar testi |
| Katalog büyüklüğü (3.500+, ileride 10.000) kasayı ve menü ucunu zorlar | KP-14 önce ölçer; hedef ölçümle konur |
| Site lansman öncesi: fiyat ve stok verisi gerçek değil | Katalog mağazanın dosyasından; site verisi yalnız örnek |
| eTIMS şartnamesi çelişkili ve değişiyor (stok duyurusu Eylül 2026) | Her belirsizlik test ortamında doğrulanır; oranlar ve kodlar KRA'nın listesinden okunur, koda gömülmez |
| Kart cihazı belirsiz | Elle işaret yolu açılışa yeter (K5) |

## 9. Sahibe açık sorular

1. **K1:** Madame Coco Kenya L'Affogato'nun panelinde şube mi olsun (öneri, bugünkü istek), yoksa 1 Aralık kararındaki
   gibi ayrı panel mi? Kenya'dan biri panele girecek mi, L'Affogato'nun rakamlarını görmemeli mi?
2. **K4:** eTIMS'e kendi bağlantımızla mı, onaylı aracı firmayla mı gidilsin? Mağazanın bugün kullandığı bir eTIMS
   çözümü ya da POS var mı?
3. **K6:** Kasada İngilizce yeterli mi, Svahili gerekli mi? Panel Türkçe kalabilir mi?
4. Kaç mağaza, kaç kasa? Adres ve açılış tarihi?
5. Ürün dosyası kimde; raf fiyatı sitedeki indirimli fiyat mı, liste fiyatı mı; fiyatlar KDV dahil mi?
6. madamecoco.co.ke'yi kim geliştiriyor; ürün ve stok dışa aktarımı verebilir mi; site ve mağaza stoğu ortak mı?
7. İade kuralı sitedekiyle aynı mı (14 gün, mağaza kredisi)?
8. Kenya'nın rakamları sabah e-postasına ve "Tümü"ye girsin mi (öneri: ayrı gösterilsin, toplanmasın)?
9. Panelde alış maliyeti ve kâr izlenecek mi; alış hangi para biriminde?

## 10. Bu belgede doğrulanmayanlar

- Ev tekstili ve kozmetiğin KDV oranı; etikette KDV dahil fiyat zorunluluğu; nakitte yuvarlama; ODPC kaydı.
- eTIMS: test senaryoları ve onay süresi, karma ödemenin kodu, kısmi iadenin tekrarı, stok sıfırken sunucunun reddi,
  kimlik alanlarının başlıkta mı gövdede mi gittiği, QR biçimi.
- M-Pesa belgeleri resmî kaynağın bir kopyasından okundu; kart sağlayıcılarının kasa bağlantısı.
- Mağaza sayısı, adresi, işleten şirket; sitedeki fiyat ve stokların gerçekliği; site fiyatının TL'den kurla üretildiği.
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
