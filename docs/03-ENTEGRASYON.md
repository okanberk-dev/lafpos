# Entegrasyon sözleşmesi: AsilPOS ↔ laffogato ↔ lafmaliyet

Bu belge AsilPOS'un diğer iki sistemle hangi uçtan, hangi alanlarla, ne sıklıkla konuştuğunu tanımlar.
Bir alan burada yoksa sistemler arasında gitmez (KVKK beyaz liste kuralı).

**Bütün bağlantılar varsayılan kapalı** (sahibin 26 Ekim 2026 kararı: "asilposu tüm hepsinde aktif edince kullanmaya
başlayayım, hemen aktif olmasın ki şu anki sistem bozulmasın"). `.env`'de adres ve anahtar yokken AsilPOS dışarıya
hiç istek atmaz; kasa ModPOS'ken laffogato ve lafmaliyet bugünkü gibi çalışır. Açma adımları tek listede: §8
**Açılış sırası** (lafmaliyet `docs/ASILPOS.md` › "Açılış sırası" ile aynı adımlar).

## 1. Sahiplik

| Veri | Sahibi | AsilPOS'ta |
| --- | --- | --- |
| Satış fiyatı (M, L), Satışta/Tükendi, KDV oranı, ürün adı, kategori, görsel, alerjen | laffogato | salt okunur kopya; Tükendi değişikliği önce siteye yazılır (internet yokken kasada hemen geçerli, siteye giden kutusundan gider); sitenin kapattığını kasiyer açamaz (§2.3 Tükendi kilidi) |
| Seçenekler (süt, kavrum, şurup, ekstra shot, şeker) ve fiyatları | laffogato (kod sabiti; panelde düzenlenmez, site koduyla değişir) | menüyle birlikte gelir, salt okunur; kasaya özel seçenek AsilPOS'ta yerel gruptur. Seçeneğin kasadaki Tükendi'si (`option_items.soldOut`) yalnız AsilPOS'ta, siteye gitmez (§2.3 Seçenek tükendi) |
| POS'a özel alanlar: istasyon, kısa ad, düğme rengi, POS sırası, gizli, porsiyon sayacı, `posName` | AsilPOS | senkron dokunmaz |
| POS'a özel ürünler (karaoke saati, kampanya) | AsilPOS | `extSource` boş |
| Asil yönetim panelinde şubeye eklenen, laffogato.net'te olmayan ürünler (yalnız şubenin kipi `karma` iken; §4e) | lafmaliyet (Asil yönetim paneli) | `extSource = 'panel'`: ad, kategori, fiyat (M, L), KDV ve "şubenin menüsünde mi" panelden; kasada ve Uzaktan'da değişmez (409 `synced_field`). Tükendi, Gizle ve öteki POS alanları kasanın |
| Ürünün laffogato.net kimliği (`mnu-0011`) | laffogato | `products.site_menu_id`: ürünü kim yönetirse yönetsin (`extSource`: `laffogato`, `panel` ya da boş) siteyle ilgili her eşleşme bu sütunla yapılır (§2.2 "Site kimliği"); dolu olanlar tekildir |
| Reçete, hammadde, maliyet, stok (mağaza şubesi hariç, alttaki satır), tedarikçi, cari, kasa raporu | lafmaliyet | AsilPOS kopyalamaz |
| Mağaza şubesinin stoğu (profil `perakende`, `stok` açık; §4k, §4l) | defter AsilPOS'ta; sayım, mal kabul ve stok çıkışı belgesi lafmaliyet'te (Asil yönetim paneli) | Kasa onaylı belgeyi çeker ve kendi defterine tek işlemde uygular; panel defter tutmaz, kasanın özetini gösterir. Kafe şubesinde üstteki satır geçerli |
| Masa, adisyon, ödeme, gün sonu, personel PIN'leri | AsilPOS | |
| Online sipariş (uygulama, web, masa QR) | laffogato (şubeli; §2 "Şube") | kasanın şubesinin siparişleri bar ekranında gösterilir, aşaması geri yazılır, tahsil edilmez; başka şubenin siparişi gelmez |
| Karaoke rezervasyonu (gün, saat, ödeme) | laffogato (`/karaoke` ve uygulama) | bugünkü liste salt okunur (§2.4); oda yerel rezervasyona verilmez, sayaç rezervasyona bağlanır |
| Sadakat damgası | laffogato (uygulama) | AsilPOS'un yerel damga kartı varsayılan kapalı (`stampCategoryKeys: []`), site bağlantısı kuruluyken hiç açılmaz |

## 2. laffogato → AsilPOS: menü

**Bağlantı varsayılan kapalı** (sahibin 26 Ekim kararı): AsilPOS siteye yalnız kasa bilgisayarının `.env`'inde
(Windows kurulumunda `ayarlar.env`) `LAFFOGATO_URL` açıkça yazılıysa bağlanır; varsayılan adres yoktur. Yazılmamışsa
hiçbir istek gitmez: menü yoklaması, ürün görseli, sipariş sürüm sinyali, Tükendi yazımı. Yönetim › Site ve lafmaliyet
"Site bağlantısı kurulmadı" der, elle "Siteyle eşitle" ve online sipariş "Yenile" aynı mesajla 409 `not_configured`
döner, Tükendi yalnız AsilPOS'ta değişir. İmzalı uçlar (§2.3) ayrıca `LAFFOGATO_SYNC_SECRET` ister. Kurulum betiği
(`scripts/vercel/baglanti-kur.sh`) kafeye girecek ayar dosyasına `LAFFOGATO_URL=https://laffogato.net` satırını yazar;
`.env.example`'da (ve ondan üretilen `ayarlar.env.ornek`'te) satır yorumludur. Kurulum ayar dosyasını yalnız ilk
kurulumda yazar, güncelleme dokunmaz: bu sürümden önce kurulmuş bir kasada `ayarlar.env`'de yorumsuz
`LAFFOGATO_URL=https://laffogato.net` kalır ve bağlantı açık kalır; açılış sırasına kadar satır silinir ya da başına
`#` konur (`docs/05-KASA-BILGISAYARI.md` "Güncelleme").

### Şube (22 Kasım 2026; laffogato #279)

Site şubelidir: sipariş, masa kodu (`cafe_tables`), masa çağrısı ve Satışta bilgisi bir şubenindir (masa siparişi ve
çağrısı masanın şubesi; gel-al, kurye, kargo ve karaoke Tuzla'nın). AsilPOS'un anahtarı sitenin `LAFPOS_BRANCHES`'teki
şubeler adına konuşur (varsayılan `marina`; laffogato `docs/LAFPOS.md` "Şube"). AsilPOS her imzalı istekte kendi şubesini
söyler (`siteBranch()` = Yönetim › Ayarlar ve yedek › Şube kimliği `branchId`, ladmin kurulumundan; şube seçilmemiş
kasa imzalı uçlara hiç gitmez, §4c; `server/sync/laffogato-link.ts`):

- GET'te sorguda `?branch=<id>` (imzanın içinde): `/api/panel/orders`, `/api/panel/menu`, `/api/panel/karaoke` ve
  sürüm sinyali `/api/pos/orders/version`. Sinyal laffogato #298'den beri şubenindir (`version` ve `menu` şubenin
  okuyacağı listenin özeti); şube söylenmezse site anahtarın ilk şubesini varsayar, sitede birden çok AsilPOS şubesi
  olunca kasa başka şubenin işaretini okurdu.
- POST / PUT gövdesinde `"branch": "<id>"`: aşama, çağrıya "Gördüm", Satışta yazımı (giden kutusundaki de, gönderim
  anındaki şubeyle) ve masa kodları.
- **Yanıtın şubesi:** `GET /api/panel/orders` ve `GET /api/panel/menu` yanıtındaki `branch` kasanın şubesi değilse liste
  okunmaz: siparişler için çekim 502 `site_branch` olur, hiçbir sipariş yazılmaz ya da kapanmaz; panel menüsünde
  Satışta bilgisine dokunulmaz (fiyat ve ürünler herkese açık listeden uygulanır, eşitleme uyarı yazar). Alanı
  göndermeyen eski site bugünkü gibi okunur.
- **Başka şubenin kaydı** (site 409 `wrong_branch`): aşama yazımında yeniden denenmez, sipariş bu kasanın ekranından
  kalkar (`extStage = 'gone'`, `extOutcome = 'other'`, "Online (sitede ödendi)" toplamına girmez, denetim
  `online.gone`), kullanıcıya 409 `wrong_branch`. Çağrıya "Gördüm"de kart düşer (sitede yok gibi; denetim metni
  "çağrı başka şubenin"). Masa kodlarında liste park edilir; Site ve lafmaliyet "bir kod sitede başka şubenin masası" der,
  düzeltme sitenin panelinde (Masalar › masa › Düzenle › Şube).
- Karaoke odası Tuzla'dadır: başka şube adına site boş liste (`complete: true`) verir.
- Fiyat sitenindir; AsilPOS yazamaz. 23 Kasım 2026'dan beri (laffogato #301) şubenin kendi satış fiyatı olabilir: imzalı
  okumada fiyat kasanın şubesinde **şu an geçerli** fiyattır. Herkese açık menü şubesiz okunursa Tuzla'nın (ana şube)
  fiyatıdır. Ayrıntı §2.1 "Şube fiyatı".
- **Herkese açık menü de şubeyle** (29 Kasım 2026; site 23 Kasım'dan beri kabul eder): `GET /api/mobile/v1/menu?branch=<id>`
  (anahtarsız uç, imza yok). Liste o şubenin Satışta / Tükendi'si ve o an geçerli fiyatıyla gelir; ana şube (Tuzla) için
  yanıt şubesizle aynıdır. Şube seçilmemiş kasa şubesiz okur. Site şubeyi tanımıyorsa (`SITE_BRANCHES`'te yok; 400
  `invalid_branch`) kasa o süreç boyunca şubesiz okur (bugünkü gibi; uyarı günlüğe). Şubeyi yok sayan eski site Tuzla'nın
  listesini verir: davranış öncekiyle aynıdır. Ayrıntı §2.1.

### 2.1 Herkese açık menü

`GET {LAFFOGATO_URL}/api/mobile/v1/menu?branch=<kasanın şubesi>` · `If-None-Match: <son ETag>` · anahtar gerekmez.
Şube yoksa sorgusuz (§2 "Şube"). ETag durum kaydında adresinin şubesiyle tutulur (`laffogato.menu` `etagBranch`; alanı
olmayan eski kayıt şubesiz adresindir): yoklama onu yalnız aynı şubenin adresine gönderir.

- CDN'den gelir (`s-maxage=60, stale-while-revalidate=60`; 21 Kasım 2026'da sitenin kodundan doğrulandı). CDN'deki kopya eskiyince istek sitenin veritabanını
  okur (laffogato `listMenuItems`); Neon 5 dakika boşta kalınca uyuduğu için her ıska bir uyanmadır, gece
  uyanmaları en büyük israftır.
- 304 gelirse değişiklik yok. 200 gelirse fark hesaplanır.
- **Sıklık:** açık iş günü varken 15 dakikada bir otomatik (ayarla kapatılabilir). Açık gün yokken (gece) hiç; gün
  açılınca (ya da yeniden açılınca) bir kez. AsilPOS siteye kendi Satışta yazımını yaptıktan (Tükendi, Satışa aç,
  porsiyon) 5 saniye sonra bir kez: site o an zaten uyanık; bekleyen bir eşitleme varsa ya da son 20 saniyede
  eşitlendiyse bu eşitleme kurulmaz (işaret eşitlemesi onu kapsar). Ayrıca "Siteyle eşitle" düğmesi. **Sitede fiyat
  ya da Satışta değişince, ya da yeni ürün açılınca** (sitenin menü formu ya da lafmaliyet panelinin yazımı) 20 saniyelik
  sipariş sürüm sinyalindeki `menu` işareti değişir; AsilPOS gün açıkken 1 saniye sonra ETag'siz eşitler, **işaret
  eşitlemeleri arası en az 60 saniye**: art arda düzenlemeler (lafmaliyet'ten 30 fiyat) sonda tek eşitlemede, en yeni
  işaretle toplanır (`server/jobs.ts` `MARKER_SYNC_MIN_MS`). **İşarete bağlı adres** (29 Kasım 2026): bu eşitleme herkese
  açık menüyü `?branch=<şube>&m=<işaretin değeri>` ile okur. Site `m`'yi yok sayar, yanıt aynıdır; CDN için yeni bir
  adrestir, eski kopya atlanır ve istek sitenin o yazımla zaten uyanık veritabanından okunur. Sitede açılan yeni ürün
  yalnız herkese açık listeden oluştuğu için CDN'deki eski liste onu 15 dakikalık yoklamaya bırakırdı (1-17 dk); şimdi
  gün açıkken sinyal (≤ 20 sn) ve işaret eşitlemesiyle (≤ 60 sn) en geç ~1,5 dakikada gelir. Aynı işaret ikinci istek
  doğurmaz. **Gece** (açık gün yokken) işaret değişse de istek gitmez; gün açılınca bir kez ETag'siz, son işaretin
  adresiyle. Elle "Siteyle eşitle" (önizleme ve uygula) da ETag'siz ve zamana bağlı adresle (`&m=<zaman>`) okur. 15
  dakikalık yoklama, gün açılışındaki yoklama, kendi Satışta yazımından sonraki eşitleme ve fiyat anı eşitlemesi `m`'siz
  kalır.
  Sitenin her yayını (deploy) genel işaretleri yeniler (laffogato işaret anahtarı `VERCEL_DEPLOYMENT_ID` içerir):
  `karaoke` değişir (bir karaoke okuması); `version` ve `menu` şubenin özetidir (aşağıda "Sipariş sürüm sinyali"),
  içerik aynıysa değişmez, özet okunamadıysa genel işarete döner ve bir eşitleme olur (gece hiçbir şey). Eski site işareti göndermez:
  15 dakikalık yoklama.
- **Fiyatın taze kaynağı imzalı panel listesidir** (anahtar varsa, `GET /api/panel/menu`; `withPanelPrices`): CDN'deki
  herkese açık menü 2 dakikaya kadar bayat olabilir, kasa eski fiyattan satmasın. Herkese açık listede olmayan bağlı
  ürünün (sitede Tükendi, ya da yeniden açıldı ama CDN henüz eski) fiyatı da panelden yazılır; önizleme bunu "fiyat" ve
  "boy" diye gösterir. Panel alınamazsa var olan bağlı ürünün fiyatı değişmez (son imzalı fiyat kalır, aşağıda "Şube
  fiyatı"); yalnız yeni ürün herkese açık menünün fiyatıyla oluşur, sonraki imzalı okuma düzeltir. Anahtar yoksa fiyat
  herkese açık menünün fiyatıdır (kasanın şubesinin; şubesiz ya da eski sitede Tuzla'nın).
- **Şube fiyatı** (sahibin 23.11.2026 kararı 1; laffogato #301, laffogato `docs/PANEL-MENU.md` "Şube fiyatı"): köşkün
  paneli (lafmaliyet) bir kalemin Marina'daki satış fiyatını bir andan itibaren yazar. Marina adına imzalı okumada
  `priceMinor` / `priceMinorL` o an Marina'da geçerli fiyattır: kasa onu hiçbir değişiklik yapmadan alır (yanındaki
  `basePriceMinor`, `basePriceMinorL`, `priceFrom` okunmaz). Herkese açık menü CDN'de bayat olabilir, şubesiz ya da eski
  sitede Tuzla'nın fiyatıdır; bu yüzden imzalı okuma alınamazsa (saat kayması, anahtar, site hatası, tanınmayan biçim, başka şubenin listesi) **var olan bağlı
  ürünün M ve L fiyatı herkese açık menüden yazılmaz**, son imzalı fiyat kalır (`applyMenu` `keep`; önizleme de "fiyat"
  / "boy" göstermez). Ad, KDV, görsel ve yeni ürünler yine uygulanır. Eşitleme uyarısı ve Yönetim › Site ve
  lafmaliyet'teki hata "Satışta ve fiyat bilgisi alınamadı, ürünlerin Satışta durumu ve fiyatı değişmedi: …" der, ETag
  yazılmaz, sonraki tur yeniden dener.
  **Fiyat anı.** Okumanın en üstündeki `nextPriceAt` şubenin bir sonraki fiyat anıdır (yoksa `null`; alanı göndermeyen
  eski site ve bozuk değer yok sayılır). O an gelince site hiçbir şey yazmaz: ne herkese açık menünün ETag'i ne `menu`
  işareti değişir. Kasa uygulanan her imzalı okumadan sonra anı ve okumanın anını sitenin saatiyle (`now`) ve kendi
  saatiyle durum kaydına yazar (`laffogato.menu` `nextPriceAt`, `priceReadAt`, `priceReadLocalAt`) ve **gün açıkken o
  andan 5 saniye sonrasına tek bir ETag'siz eşitleme** kurar (`server/jobs.ts` `schedulePriceSync`,
  `PRICE_SYNC_DELAY_MS`). An kasanın saatine okumadaki iki saatin farkıyla çevrilir (en çok 10 dk; imza 300 sn'den
  büyük kaymayı zaten reddeder): kasanın saati ileriyse eşitleme de o kadar geç kurulur, site anı geçmeden okunmaz. O
  eşitleme yeni fiyatı ve bir sonraki anı okur; aynı an ikinci kez kurulmaz. Zorunlu eşitlemeler (işaret ve fiyat anı)
  arası en az 60 sn (`MARKER_SYNC_MIN_MS`): yakın fiyat anları tek okumada toplanır. Bekleyen daha erken bir eşitleme
  varsa ona katılmaz (onu ETag'siz yapmaz), o eşitlemeden sonra kurulur. 24 saatten uzak an zamanlayıcıya kurulmaz
  (site 90 güne kadar ileri yazar), gün açıkken her yoklama yeniden bakar. Gün kapalıyken kurulmaz; an gece geçtiyse
  gün açılınca ilk eşitleme ETag'siz olur (herkese açık menü değişmediği için 304 dönüp imzalı okuma yapılmazdı). An
  son okumadan sonra geçmiş ama okunamamışsa (site yanıt vermedi) 15 dakikalık yoklama ETag'siz eşitler, okununca
  biter; geçmiş ana zamanlayıcı kurulmaz (döngü yok). **Kasa yeniden başlayınca** (gece kapalı bilgisayar, güncelleme)
  ilk eşitleme (ilk yoklama ya da gün açılışı) bir kez ETag'siz olur (`processSynced`): menü işareti ve fiyat anı
  bellekte ya da son okumadadır, kasa kapalıyken yazılan şube fiyatını herkese açık menü göstermez. Bütçe: fiyat anı
  başına en çok bir, süreç başına bir imzalı okuma (AGENTS.md kural 6).
- **CDN bayatlığı (emniyet ağı):** panelde satışta olan bağlı ürün ya da panelde menüde ve satışta olup kasada henüz
  olmayan kalem (sitede yeni açılan ürün) herkese açık listede yoksa liste CDN'de eskidir (`cdnStale`, eksik kalemlerin
  kimlikleri): 2 dakika sonra (s-maxage + swr) **bir kez** ETag'siz yeniden eşitler; ad, KDV ve görsel de taze listeden
  gelsin, yeni ürün oluşsun. Aynı kalemlerle yine bayatsa 15 dakikalık yoklama bekler (döngü yok); başka kalemler (bir
  yeni ürün daha) bir kez daha kurar. İşarete bağlı adres CDN'i zaten atlar; ağ, işaretsiz zorunlu eşitlemeler (fiyat anı,
  kasa yeniden başlayınca) ve sinyali kaçan değişiklik için. ETag yine yazılır: CDN yenilenince ETag değişir, yoklama
  taze listeyi alır. Liste kasanın şubesinindir (`?branch=`): Marina'da Tuzla'da tükenen ürün artık "bayat" görünmez,
  Tuzla'da tükenmişken açılan yeni ürün Marina'ya gelir. Yalnız Marina'da Tükendi olan yeni kalem Marina'nın listesinde
  yoktur ve Marina'da Satışa açılana dek kasada oluşmaz (önceden Tükendi olarak oluşurdu); Marina'da Tükendi olan var olan
  ürünün adı, KDV'si ve görseli de Marina'da satışa dönene dek yenilenmez (fiyatı panelden yenilenir). Şubeyi yok sayan
  eski sitede liste Tuzla'nındır ve bugünkü durum sürer: Tuzla'da tükenen, Marina'da satılan ürün "bayat" görünür,
  Tuzla'da tükenmişken açılan yeni ürün Marina'da Tuzla'da satışa dönene dek oluşmaz.
- **Sessiz bayatlama uyarısı** (`menuStaleError`): gün açıkken, bağlantı ve otomatik eşitleme açıkken menü 40 dakikadır
  (iki yoklama ve pay; gün açılışından önce sayılmaz) başarıyla kontrol edilmediyse ve kayıtlı hata yoksa
  `GET /api/sync/status` bunu menünün hatası olarak verir: Site ve lafmaliyet "Hata" der, yönetim çubuğu sayar. Yoklama hiç
  çalışmazsa hata yazılmaz ve kasa eski fiyattan satmaya devam ederdi.
- Yalnız satıştaki kalemleri içerir ve dakikalarca bayat kalabilir. **Satışta bilgisinde karar imzalı panel
  listesinindir** (anahtar varsa, §2.3 `GET /api/panel/menu`; her kalemi satışta olsun olmasın veritabanından taze
  verir): herkese açık listede görünen ama panelde kapalı kalem kapanır, listede görünmeyen ama panelde açık kalem
  kapanmaz (kapalıysa açılır), panelde hiç olmayan kalem sitede silinmiştir. Anahtar varken panel listesi alınamazsa
  (saat kayması, anahtar uyuşmazlığı, site hatası) ad, KDV, açıklama, görsel ve yeni ürünler yine uygulanır, var olan
  ürünlerin Satışta bilgisine ve fiyatına dokunulmaz: bayat liste Tükendi ürünü yeniden açmasın, Tuzla'nın fiyatı
  Marina'nınkinin üstüne yazılmasın (yukarıda "Şube fiyatı"). Hata Yönetim › Site ve lafmaliyet'te görünür, ETag yazılmaz, sonraki tur yeniden dener. Anahtar yoksa listede
  olmayan bağlı ürün "sitede satışta değil" sayılır. Kapanan ürün POS'ta Tükendi olur (silinmez,
  geçmiş satışlar bozulmasın); porsiyonu biten ürünü site açamaz.
- Ürün kartının görseli bir kez indirilip veri klasöründe kalır: sitenin küçültme ucuna (`/_next/image`, 256 px)
  sürümlü adresle (`?v=`) gidilir, site fotoğrafı değişince yenisi gelir; uç yanıt vermezse sürümlü asıl görsel.

### 2.2 Eşleme

| Site alanı | AsilPOS alanı | Kural |
| --- | --- | --- |
| `categories[].key` | `categories.extKey` | 12 sabit kategori; `title` → ad |
| `items[].id` (`mnu-0011`) | `products.extId`, `extSource = 'laffogato'`; kopyası `products.site_menu_id` | `(extSource, extId)` tekil; `site_menu_id` dolu olanlarda tekil |
| `name` | `name` | |
| `description` | `description` | |
| `priceMinor` | `price` | M ya da tek boy, kuruş, KDV dahil |
| `priceLargeMinor` (null = tek boy) | `priceL` | |
| `taxRatePct` | `kdvRate` | satış anında kaleme dondurulur |
| `image` | `image` | sürümlü mutlak adres |
| `allergens`, `tags` | `allergens`, `tags` | |
| `customization.milks/roasts/syrups/extraShotMinor/sugarMax` | `option_groups` + `option_items` (`extKey`: `milk`, `roast`, `syrup`, `extraShot`, `sugar`; kalem `code`: site kimliği) | `dessert`, `snack`, `extras` kategorilerindeki ürünlere bağlanmaz (sitenin `NON_CUSTOMIZABLE_CATEGORIES` kuralı) |

**Site kimliği (`products.site_menu_id`; 30 Kasım 2026).** Ürünün iki ayrı sorusu iki ayrı sütundadır: "bu ürünü kim
yönetiyor" (`extSource` + `extId`: `laffogato`, menü Asil yönetim panelinden alınınca `panel`, kasada açılanda boş) ve
"bu ürün laffogato.net'te hangi kalem" (`site_menu_id`). Siteyle ilgili her eşleşme ikincisine bakar:

- online sipariş kalemi (`lines[].menuItemId`) kasadaki ürünü `site_menu_id` ile bulur;
- kasada satılan kalemin `order_items.ext_product_id`'si satış anında `site_menu_id`'den dondurulur; gün sonu satırının
  `siteMenuId`'si ve `slot`'u (§4) ile maliyet (§4.1) bunu okur;
- Tükendi / Satışa aç ve porsiyon sayacının siteye yazımı (`POST /api/panel/menu`, giden kutusunun anahtarı
  `menu:<site kimliği>`) `site_menu_id`'yi gönderir; boşsa ürün "siteye bağlı değil"dir, istek gitmez;
- eklerin (shot, şurup, süt) site kimlikleri, seçenek profili, CDN bayatlık denetimi, "Menü siteden geldi" adımının
  sayısı ve satış adı çakışması denetimi de bu sütunla.

Site eşitlemesi yalnız `extSource = 'laffogato'` ürünleri okur ve yazar; ürünü açarken ve her güncellemede
`site_menu_id`'yi kalemin kimliğiyle yazar. Kalemin kimliğini başka kaynaktan bir ürün taşıyorsa (kaynağı `panel` olan
ürün) eşitleme o ürüne dokunmaz, önizlemede "yeni ürün" saymaz ve ikizini açmaz; aynı `site_menu_id` ikinci bir üründe
veritabanında da reddedilir (`products_site_menu_idx`, boşlar sayılmaz). Bu sürümden önce kurulmuş kasada sütun göçle
boş gelir; sunucu her açılışta siteden gelen ürünlerde boş olanı `ext_id`'den doldurur (`server/db/site-kimligi.ts`: tek
işlem, ikinci açılışta yazacak satır yoktur; tarayıcı demosu ve testler aynı yoldan). Kasa bir önceki sürüme dönerse
sütunlar yerinde ve zararsız durur (eski sürüm onları okumaz, yeni ürünü boş `site_menu_id` ile açar); yeniden
güncellenince açılış onları da doldurur. `ext_rev`'i (panel kaleminin son uygulanan sürümü) yalnız panel eşitlemesi
yazar (§4e; şubenin kipi `karma` iken, kaynağı `panel` olan üründe). `ext_removed_at`'i (şubenin menüsünden kaldırıldı)
panelden gelen üründe panel eşitlemesi, siteden gelen üründe site eşitlemesi yazar (aşağıda "Kaldırılan ürün"); kasada
açılan üründe hep boştur. Kasanın `GET /api/bootstrap` yanıtında ürün `siteMenuId` taşır
(isteğe bağlı alan; arayüz alan yoksa `extSource = 'laffogato'` ürünün `extId`'sini kullanır:
`shared/urun-kaynagi.ts`). AsilPOS Uzaktan'a giden özet
aynı ürün verisini taşıdığı için (`server/sync/cloud.ts` › `buildSnapshot`, `bootstrap.products[]`) alan oraya da
eklenir: yalnız ekleme, değeri `extId` ile aynı, bulut gövdeyi şemasız saklar ve eski alanların hiçbiri değişmez.
Güncellemeden sonraki ilk özette açılış verisinin içerik özeti bir kez değişir, açık Uzaktan oturumları açılış verisini
bir kez yeniden çeker (docs/07-UZAKTAN-ERISIM.md). Siteye ve panele giden gövdelere alan eklenmedi. Bugün görünen hiçbir
davranış değişmez: her siteden gelen üründe `site_menu_id = ext_id`.

Elle "Siteyle eşitle" önce **önizleme** gösterir: yeni ürün, fiyatı değişen, adı değişen, KDV'si değişen, siteden
kalkan, yeniden satışa çıkan; onaylanınca uygular. Otomatik senkron önizlemesiz uygular. İkisi de tek veritabanı
işleminde yapılır ve değişiklik varsa `audit_log`'a "menü senkronu" olarak yazılır. POS sırası yalnız ürün ilk
gelirken sitenin sırasından verilir; sonra AsilPOS'undur.

**Satışta / Tükendi:**

- Anahtar varsa imzalı panelin `isActive` bilgisi geçerlidir (§2.1; CDN'deki herkese açık menü birkaç dakika eski
  olabilir): sitede Tükendi olan ürün, eski menü listelese de açılmaz; sitede yeniden açılan, eski menü
  listelemese de kapanmaz.
- Anahtar yokken herkese açık menüde listelenen satışta sayılır; yalnız son eşitlemede de listelenmiş ve o
  zamandan beri AsilPOS'ta Tükendi yapılmış ürün (site değişmedikçe) kapalı kalır.
- Porsiyon sayacı biten ürünü site açamaz. Sayaç 0'dan doldurulunca (Yönetim › Ürünler) Tükendi ürün önce sitede
  satışa açılır (`POST /api/panel/menu`); site kabul etmezse sayaç da değişmez. Sayacı bitmemiş ürünün başka bir
  alanını (istasyon, renk) kaydetmek Satışta bilgisine dokunmaz, siteye istek göndermez.
- AsilPOS'un siteye henüz gönderemediği Satışta yazımı bekleyen ürünün (giden kutusu, §2.3 "Porsiyon") Satışta
  bilgisine eşitleme dokunmaz: site görüntüsü o yazımdan eskidir. Site zaten istenen durumdaysa ya da kalem sitede
  artık yoksa bekleyen yazım düşer.
- Eşitlemenin panel okuması ve uygulaması, siteye giden Satışta yazımlarıyla aynı kilitte yapılır: istek yoldayken
  kasada basılan Tükendi, yazımdan önceki panel görüntüsüyle geri alınmaz.

**Kaldırılan ürün (`products.ext_removed_at`; K8, 30 Kasım 2026; lafmaliyet `docs/planlar/kasa-menu-panelden.md` §8.1,
menü yönetimi M-C3).** Tükendi geçicidir (bugün bitti); "menüden kaldırıldı" kalıcıdır (bu şubede artık satılmıyor).
Ürün silinmez (geçmiş satışlar, raporlar ve bağlar korunur), yalnız işaretlenir:

- Site eşitlemesi (imzalı okuma alındıysa, bekleyen Satışta yazımı olmayan siteden gelen üründe) kalemi kaldırılmış sayar:
  `listed: false` (site S3: kalem bu şubenin menüsünde değil; ör. Tuzla'ya özel ürün Marina'da), `archived: true` (site
  S4 gelince: her şubede menüden kaldırıldı) ya da eksiksiz imzalı listede hiç yok (sitede silindi). Eksiksiz liste: en az
  bir kalem var ve her kalem okundu; eksik ya da bozuk listede ve imzalı okuma alınamadığında hiçbir ürün kaldırılmaz
  (bugünkü gibi yalnız Satışta değil olur). `listed` ve `archived` alanlarını göndermeyen eski sitede bu iki kural yoktur:
  yalnız sitede silinen kalemin (eksiksiz listede hiç olmayan) ürünü kaldırılır (menü yönetimi §6.5 "Yeni kasa, eski
  site"). Kaldırılan ürün satışta olmaz, Tükendi
  kilidi sitenindir (`soldOutBy = 'site'`), an korunur; kalem yeniden listelenince `ext_removed_at` boşalır ve bugünkü
  Satışta kuralı geçerlidir. Bu şubede listelenmeyen yeni kalem için ürün açılmaz. Önizleme ve denetim kaydı
  "Menüden kaldırıldı" / "Yeniden menüde" der.
- Panel eşitlemesi (`karma` ve `panel`) panelin `onMenu`'sundan yazar (§4e). `panel` kipinde site eşitlemesi dardır
  (§4f): hiçbir ürünü kaldırmaz, geri almaz; `laffogato` kalan eski site ürünlerine dokunmaz.
- Açılış verisinde ürün `extRemovedAt` taşır (isteğe bağlı alan; eski istemci yok sayar). Satış ekranı, arama, Tükenen
  ürünler, yönetim çubuğunun tükendi sayacı ve AsilPOS Uzaktan'ın Menü listesi kaldırılan ürünü göstermez
  (`satistaGorunur`, `shared/urun-kaynagi.ts`); Yönetim › Ürünler'de yalnız "Kaldırılanlar" sekmesinde durur (Tükendi,
  Satışa aç, sık kullanılan ve gizle eylemleri yok). Sunucu da kasada yeni kaleme eklemeyi (409 `removed`; platform
  siparişi kendi kuralıyla) ve kasadan satışa açmayı (409 `removed`) reddeder. Porsiyonla izlenen kaldırılmış üründe
  kalem iptali ve porsiyon doldurma yalnız sayacı yazar: ürün satışa açılmaz, siteye "Satışa aç" gitmez. Açık
  adisyondaki kalem olduğu gibi ödenir.

**Tuzla Tükendi notu (`homeBranch`; menü yönetimi §10).** Site imzalı okumada `homeBranch` (uygulamanın ve webin şubesi,
bugün `tuzla`) gönderir; kasa uygulanan son okumanınkini `laffogato.menu` durum kaydına yazar, açılış verisinde
`integrations.anaSube` (bu kasa o şubenin mi) olarak verir. Ana şubede Tükenen ürünler penceresi ve Uzaktan'ın Menü
listesi "Bu şube uygulamanın ve webin şubesi: burada tükenen ürün uygulamada ve webde de satılmaz." der, bildirim "Latte
tükendi: kasada, uygulamada ve webde"; öbür şubede "Latte tükendi (yalnız Marina)". Site göndermezse alan yoktur, metin
bugünkü gibidir.

**Menüyü yenile (`POST /api/sync/menu/refresh`; menü yönetimi §5.2).** Satış ekranının İşlemler menüsünde ve Yönetim ›
Ürünler'de, menü siteden ya da Asil yönetim panelinden (`karma` ve `panel`) geliyorsa (`integrations.menuYenile`; alan
yalnız `true` iken gönderilir, yoksa düğme yok: menüsü yenilenmeyen kasanın açılış verisi bugünkü gibi).
Oturumdaki her kullanıcı basabilir (yalnız okur). Önizlemesiz uygular (otomatik eşitlemenin aynısı), herkese açık menüyü
ETag'siz ve zamana bağlı adresle (`&m=<an>`) okur; `karma`da ve `panel`de panelin menü ucunu da çeker (`panel`de site
eşitlemesi dardır: yalnız Satışta bilgisi; ad, fiyat ve kaldırma panelden). Kullanıcı işlemidir: gün
kapalıyken de çalışır, kural 6'nın otomatik isteklere koyduğu sınırların dışındadır; yine de sunucuda bütün kullanıcılar
için en sık 30 saniyede bir (429 "Menü az önce yenilendi; N saniye sonra yeniden deneyin"). Denetim kaydı `menu.refresh`
("… menüyü yeniledi: N değişiklik"); ürün değişiklikleri eşitlemenin kendi kaydında. Bağlantı yoksa 409
`menu_bagli_degil`, iki kaynak da alınamazsa 502.

**Asil yönetim panelinde aç (menü yönetimi M-A4'ün kalanı).** Yönetim › Ürünler'de ürün satırının eylemlerinde ve hızlı
bakışta: panelden gelen ürün `<panel>/panel/urunler?kalem=<extId>&sube=<şube>`, siteden gelen (ya da siteye bağlı) ürün
`?site=<site kimliği>&sube=<şube>` ile yeni sekmede açılır (`panelUrunAdresi`). Panelin adresi açılış verisinde
`integrations.panel` (yalnız köken, `LAFMALIYET_URL`'den) ve kasanın şubesi; panel bağlantısı yoksa ve kasada açılan
üründe bağlantı yoktur. Panel bu sorguları okuyup ürün kartına yönlendirene dek (panelin A3 adımı) bağlantı panelin
Ürünler listesini açar.

### 2.3 İmzalı panel uçları (anahtar verilirse)

`.env`: `LAFFOGATO_URL` ve `LAFFOGATO_SYNC_SECRET`. Anahtarın değeri sitenin **`LAFPOS_SYNC_SECRET`** ortam
değişkeniyle aynıdır (en az 32 karakter). Site bu anahtarı panel uçlarında `KARAOKE_SYNC_SECRET`'a ek olarak kabul eder
(laffogato#263); iki anahtar ayrı döndürülür. **Panelin `KARAOKE_SYNC_SECRET`'ı kafe makinesine konmaz:** site, AsilPOS
anahtarı panelinkiyle aynıysa onu AsilPOS anahtarı saymaz (laffogato `src/lib/panel/signed-callers.ts`); sürüm sinyali
503 döner, yazımlar panelinmiş gibi kaydedilirdi.

İmza sitenin `src/lib/panel/karaoke-sync-core.ts` kuralının aynısı:

```
kanonik = ts + "\n" + METHOD + "\n" + path + "\n" + sıralı-ve-kodlanmış-sorgu + "\n" + sha256hex(gövde)
x-laf-timestamp: <unix saniye>
x-laf-signature: v1=<hmac_sha256_hex(anahtar, kanonik)>
```

Uyum `tests/signature.test.ts`'te doğrulanır: lafmaliyet'in testlerinin sabitlediği vektörler (karaoke çekimi ve
pingi, gün sonu, maliyet okuması) ve sitenin belgesindeki çağrı yanıtı vektörü (laffogato `docs/PANEL-ORDERS.md`).
Sitenin kendi imza testi 16 Kasım 2026'da kaldırıldı.

| Uç | AsilPOS kullanımı | Sıklık |
| --- | --- | --- |
| `GET /api/panel/menu` | Satışta bilgisinin ve fiyatın taze kaynağı (`isActive`, §2.1); şubenin şu anki fiyatı ve bir sonraki fiyat anı (`nextPriceAt`, §2.1 "Şube fiyatı") | menü senkronunda: herkese açık menü değişince, `menu` işareti değişince (gün açıkken en sık 60 sn, gece yok), şubenin fiyat anında bir kez (gün açıkken, zorunlu eşitlemeler arası en az 60 sn; gece geçtiyse gün açılınca), kasa yeniden başlayınca bir kez ve elle |
| `POST /api/panel/menu {id, isActive, actor, branch}` | POS'ta Tükendi / Satışa aç ve porsiyon sayacının doldurulması → önce site, 2xx gelince yerel; Tükendi / Satışa aç'ta ve porsiyon doldurmada siteye ulaşılamazsa (internet yok ya da site 5xx/429) yerelde hemen, yazım giden kutusundan (aşağıda "İnternet yokken Tükendi"); porsiyon sayacı sıfıra inince Tükendi, hazırlanmadan iptal edilen kalemle sıfırdan dönünce Satışta (`actor`: eski adla "… porsiyon", `shared/eski-adlar.ts` `SITE_AKTOR`; giden kutusundan) | kullanıcı işlemi ya da porsiyon |
| `GET /api/pos/orders/version?branch=<id>` | sipariş sürüm sinyali (aşağıda) | gün açıkken 20 sn'de bir, gece en sık 3 dk'da bir; site veritabanını yalnız genel işaret değişince, şubenin özeti için bir kez okur |
| `GET /api/panel/orders` | online siparişler (masa, gel-al, kurye): bar ekranı ve masa planı; yanındaki `calls` masa çağrıları (aşağıda) | sinyal değişince; gün açılınca bir kez; gün açıkken 15 dk'da bir güvenlik çekimi; elle "Yenile" (en sık 30 sn); sinyal yoksa 5 dk'da bir |
| `POST /api/panel/orders/stage {id, action, from, actor, branch}` | Hazırlanıyor / Hazır / Teslim edildi; 409 ve 404'te liste yeniden çekilir. İnternet yokken (biliniyorsa istek denenmez; ağ hatasında da) aşama kasada uygulanır, yazım giden kutusunda (`order.stage`, anahtar `stage:<id>`, sipariş başına tek kayıt, `from` sitenin bilinen aşaması); internet gelince sitenin koşullu ilerlemesine uygun adımlarla bir kez gider (gel-al: önce `ready`, sonra `delivered`). Her adımdan önce siparişin güncel kaydı okunur: gönderim sürerken basılan aşama eskisinin yerini alır, ilerleme (`from`) yenisine yazılır, son basılan sitenin vardığı aşamadan gider. 409'da site siparişi istenen aşamada gösteriyorsa adım tamamdır; başka aşamada gösteriyor ve adım oradan basılabiliyorsa o aşamayla yeniden denenir; `order: null` (bar ekranında değil) ekrandan kaldıran adımda sitenin `closed` listesine bakılır: `cancelled` ya da `refunded` ise ret, değilse ulaşmış sayılır. 404, 400, 403, 413, 422 ve basılamayan aşama reddedilir (uyarı, denetim kaydı `online.stage_rejected`, liste yeniden çekilir). Yazım bekleyen siparişin aşamasına çekim dokunmaz | kullanıcı işlemi; giden kutusu internet gelince |
| `POST /api/panel/calls/ack {id, actor, branch}` | masa çağrısına "Gördüm" (aşağıda "Masa çağrıları") | kullanıcı işlemi |
| `GET /api/panel/karaoke?from=<gün>&to=<gün>&branch=<id>` | bugünün karaoke rezervasyonları: oda kutusu, masa planı, oda ücreti (§2.4) | `karaoke` işareti değişince, gün açıkken en sık 5 dk'da bir; oda kutusu açılınca ve sayaç dururken liste geride kaldıysa; elle (en sık 30 sn) |

`actor` AsilPOS kullanıcısının adıdır. AsilPOS anahtarıyla gelen yazımlar site olay kaydına `lafpos:<ad>` diye düşer.

**Sipariş sürüm sinyali:** `GET /api/pos/orders/version?branch=<id>` (imzalı, `LAFPOS_SYNC_SECRET`) → `{ "version":
"<metin>", "karaoke": "<metin>", "menu": "<metin>" }` (`karaoke` laffogato#264'ten beri, karaoke okumasının işareti,
§2.4; `menu` menü işareti, §2.1). Değerler sitenin veri önbelleğindeki genel işaretlerden gelir (`live:orders`,
`live:karaoke`, `pub:menu` etiketleri): genel işaret yerinde durdukça site veritabanına dokunmaz. laffogato #298'den beri
`version` ve `menu` şubenindir: genel işaret değişince (herhangi bir şubenin yazımı) site o şubenin okuyacağı listeyi
bir kez okur ve özetini verir; değer yalnız o şubenin listesi değişince değişir (Tuzla'nın siparişi Marina'nın kasasına
çekim yaptırmaz). Özet okunamazsa genel işaret döner ve site aynı işaret altında 2 dakika yeniden denemez (laffogato
#299). laffogato #306'dan (S1) beri yanıtta isteğe bağlı `panel` da var: Asil yönetim panelinin o şubenin menüsünü
yazdığını söyleyen işaret (sitenin belirteci, veri taşımaz; panel `POST /api/panel/menu/mark` atınca değişir; önbellek
yoksa alan gelmez). AsilPOS onu menüyü panelden alırken okur (§4e "İstek ve tetik", tetik A). AsilPOS bunu gün açıkken
20 saniyede bir sorar, değer değişince `GET /api/panel/orders`'ı çeker. Böylece online
sipariş Neon kotasını harcamadan yarım dakika içinde bar ekranına düşer. Veritabanına yalnız bir yazımın ardından,
veritabanı o yazımla uyanıkken dokunduğu için 5 dakika kuralının (`AGENTS.md` kural 6) dışındadır.
- **Gece** (açık iş günü yokken) sinyal en sık 3 dakikada bir sorulur (21 Kasım 2026; kasa bilgisayarı ve site gece
  boşuna çalışmasın). Gece de sorulur, çünkü gün kapalıyken gelen sipariş ödeme anının iş gününe işlenir. Gün açılınca
  (Kasa › Gün açılışı ya da günü yeniden açma) bir tur hemen döner ve sinyal değişmemiş olsa da liste bir kez çekilir;
  sonra yeniden 20 saniyede bir.
- **Hiç iş günü yokken** (ilk kurulum, henüz gün açılmadı) siparişin yazılacağı gün yoktur: zamanlayıcı siteye istek
  atmaz, elle "Yenile" listeyi alır ama sipariş yazmaz, sürüm kaydedilmez ve Yönetim › Site ve lafmaliyet "Gün açılmadı;
  online siparişler gün açılınca alınır" der. İlk gün açılınca liste hemen çekilir.
- Sürüm yalnız çekim başarılıysa kaydedilir: başarısız çekim sonraki turda (20 sn) yeniden denenir, art arda
  başarısızlıkta bekleme katlanır (en çok 5 dk). Sipariş kaybolmaz. Sinyal okunamazsa (5xx, bozuk gövde) 5 dakikalık
  çekmeye düşülür.
- Sinyal çalışırken de açık iş günü varken 15 dakikada bir tam çekim yapılır: sinyali kaçan bir değişiklik ya da
  süresi dolup listeden sessizce düşen sipariş (sitede yazım olmaz, sinyal değişmez) kalmasın. Gece yapılmaz.

`GET /api/panel/orders` yanıtında `orders` dizisi yoksa (bakım sayfası, ağ geçidi, beklenmeyen gövde) çekme
başarısız sayılır, hiçbir sipariş kapatılmaz. **Biçim sürümü:** iki imzalı liste de `version` taşır (laffogato
`PANEL_ORDERS_VERSION`, `PANEL_MENU_VERSION`; bugün `1`). Değer `1` değilse (başka sayı, metin, `null`) AsilPOS listeyi
okumaz: sipariş çekimi başarısız sayılır (502 `site_orders`, "Site siparişleri tanınmayan biçimde (sürüm N)"; hiçbir
sipariş kapanmaz, hata Yönetim › Site ve lafmaliyet'te görünür), menü senkronu panel listesi alınamamış gibi davranır
(fiyat, ad, KDV ve yeni ürünler uygulanır, Satışta bilgisine dokunulmaz). Alanı hiç göndermeyen eski site okunur.

Liste, istendiği andaki hâldir: istek gittikten sonra AsilPOS'ta değişen sipariş (kasada "Teslim edildi", aşama, araya
giren daha yeni bir çekmenin getirdiği yeni sipariş) o listeyle ne yeniden açılır ne kapanır ne de aşaması geri
alınır; sonraki çekme geçerlidir.

**Sözleşme eklemeleri (21 Kasım 2026; laffogato #298 ile 23 Kasım 2026'dan beri sitede):** `GET /api/panel/orders` yanıtına üç
alan eklenir. Hepsi isteğe bağlıdır; göndermeyen site bugünkü gibi okunur.

1. `orders[].paidAtTill: boolean` — kasada ödendi. Site, siparişin `payment_transactions`'ında `manual:nakit` ya da
   `manual:kart` varsa `true` yazar (sitenin `paidAtTill(paymentsFor(order))` kuralı; `havale` ve `diger` `false`;
   laffogato `docs/PANEL-SALES.md` "paidAtTill"). Bkz. aşağıda "Kasada ödenen".
2. `orders[].lines[].index: number` — satırın `orders.items` içindeki konumu. `set_order_item_status` yerinde yazdığı
   için sabittir; iptal edilen satır listeden çıkar, konumu değişmez. Bkz. "Kalem iptali".
3. `closed: [{ id, outcome }]` — son 48 saatte akıştan çıkan kafe siparişleri, `outcome`: `completed`, `cancelled` ya
   da `refunded`. Okunamayan satır atlanır. Bkz. "Kapanış".

Online siparişler AsilPOS'ta `orders.source = 'laffogato'`, `extPaid = true` olarak tutulur:
tahsilat düğmesi kapalıdır, gün sonu cirosuna ve lafmaliyet satış listesine girmez (çift sayım). Raporlarda
"Online (sitede ödendi)" olarak görünür: gün açıksa açık güne, değilse ödeme anının iş gününe (05:00 kuralı)
yazılır; o tarihin günü henüz açılmadıysa gün açılınca oraya taşınır.
- **Masa:** `fulfillment = 'table'` olan sipariş masa planında ilgili masada rozet olarak görünür. Masa önce Yönetim ›
  Masa planı'ndaki "Sitedeki masa adı" (`tables.siteTableCode`) `label` ile kıyaslanarak bulunur; o alanı boş
  masalarda yedek, yerel masa adıdır, sitenin etiket kuralıyla (ad "masa" diye başlamıyorsa önüne "Masa " gelir:
  yerel `S4` ↔ sitedeki `Masa S4`). Büyük-küçük harf ve boşluk farkı gözetilmez, birden çok masaya uyan ad eşlenmez;
  sitenin masa QR kodu gerekmez. Masayı tutmaz: garson masaya dokununca kendi adisyonunu açar (masada yalnız online
  sipariş varsa seçimde "Yeni hesap aç"), masa taşımada dolu sayılmaz ve online siparişle birleştirilmez.
- **Masa QR'ı AsilPOS üretir** (27 Ekim 2026, `claude/qr-self-servis`): Yönetim › Masa planı'nda masa başına 10 simgelik
  Crockford kod (`tables.qrCode`; sitenin `cafe_tables.code` kuralıyla aynı: `shared/table-qr.ts`, laffogato
  `src/lib/admin/cafe-tables-core.ts`), QR içeriği sitenin masa adresi `https://laffogato.net/masa/<kod>` (apex'e
  sabit; basılı kart adres değişse de çalışır). A4 masa kartları aynı ekrandan yazdırılır; "Kodu yenile" yeni kod
  üretir, eski kod siteye `active: false` ile gider (sitede de kapanır; site ucu gelene dek eski kart menüyü açmaya
  devam eder, sipariş kodla değil etiketle eşlenir). Liste sitenin sınırını (200 masa, `PANEL_TABLES_MAX`) aşmaz:
  canlı masalar tam, emekli kodlardan en yenileri sığdığı kadar (eskiler sitede zaten kapandı; aşan liste 400 alır ve
  hiçbir kod gitmezdi). Sipariş eşlemesi önce `tableCode` (yalnız etkin masa; aşağıda),
  sonra yukarıdaki etiket kuralı.
  Sitenin AsilPOS'un kodunu tanıması için sözleşmeye iki alan eklendi; ikisi de **laffogato#268 (28 Ekim 2026) ile
  sitede**:
  1. `GET /api/panel/orders` masa siparişinde `tableCode` (siparişin `orders.tableCode` anlık görüntüsü; eski site
     göndermez, AsilPOS etiketle eşlemeye düşer).
  2. İmzalı `PUT /api/panel/tables` (AsilPOS'un anahtarı) `{ tables: [{ code, name, active }], actor }`: kodu
     `cafe_tables`'a ekler (yeni satır, `rotatedAt` boş) ya da aynı kodlu satırın adını ve etkinliğini günceller;
     listede olmayan, sitede tanımlı masaya dokunmaz; `active: false` sitede devre dışı bırakır. Liste en çok 200
     masa, gövde en çok 64 KB. 200 `{ ok: true, count, created, updated, unchanged }`, 400 `{ error: "invalid", field }`,
     401, 413 `too_large` (64 KB'ı aşan gövde), 503 `not_configured` (sitede `LAFPOS_SYNC_SECRET` yok) ya da
     `unavailable` (veritabanına yazılamadı). AsilPOS kod üretince, yenileyince ve QR'lı masanın adı ya da etkinliği
     değişince tam listeyi giden kutusundan gönderir (kind `tables.sync`, tek kayıt, son liste geçerli).
     Site 404 / 405 / 501 dönerse "site henüz almıyor" sayılır, kayıt kalır ve 6 saatte bir yeniden denenir (kod
     üretimi ve Yönetim › Site ve lafmaliyet'teki "Şimdi yeniden gönder" (`POST /api/admin/tables/qr/sync`) hemen dener);
     400 / 403 / 409 / 413 / 422 park edilir; 503 ve ağ hatası artan beklemeyle (en çok 6 saat) yeniden denenir.
- **Kapanış:** site listeyi keserse (`complete: false`, en çok 200 sipariş) ya da okunamayan kalem varsa AsilPOS
  `closed`'da adı geçenler dışında hiçbir siparişi kapatmaz. Bütün listede olmayan açık online sipariş "Siteden kalktı"
  diye kapanır (`extStage = 'gone'`): servis edilmiş sayılmaz, bar ve çağrı ekranından düşer, denetim kaydına yazılır.
  Neden kalktığını `closed` söyler (`orders.extOutcome`; denetim metni "sitede iptal edildi" gibi); `closed`
  göndermeyen site için "sitede tamamlandı, iptal edildi ya da süresi geçti". Sonucu sonradan gelen kapanmış siparişe
  de yazılır; teslimden sonra sitede iptal ya da iade edilen (`completed` → `cancelled` / `refunded`) da: denetim
  `online.outcome` (tutarıyla), kasa ekranları X'i yeniden okur. Kapanmış günün Z'si dondurulmuştur, değişmez: düşüş
  Raporlar'da ve Uzaktan özette görünür. İptal ya da iade sonradan `completed`'a dönmez. **Sitede iptal ya da iade edilen** (`cancelled`, `refunded`) ve kasada ödenen (`till`) sipariş "Online
  (sitede ödendi)" toplamına (Z, Raporlar, Uzaktan özet; `onlineCounted`) girmez: site ve lafmaliyet'in online kanalı
  onu saymaz. Sonucu bilinmeyen sayılır. Yerelde kapanmış ama sitede hâlâ açık görünen sipariş yeniden açılır (sonucu
  silinir). AsilPOS'ta son aşamaya getirilen sipariş `extStage = 'done'` kapanır.
- **Kasada ödenen** (`paidAtTill: true`; uygulama siparişinde kart düştü, müşteri kasada ödedi, personel sitede
  "Ödendi olarak işaretle"): parası ve mali fişi kasanındır, site onu `counter` sayıp online cirodan ve tüketim
  satırlarından çıkarır. AsilPOS onu **yazmaz**: "sitede ödendi" kaydı açılmaz, bara fiş düşmez, toplama girmez; tek fiş
  ve tek satış personelin çaldığı adisyondur (§8 personel yordamı). Cihazlara bir kez uyarı düşer (`orders` ›
  `online.till`, "Online sipariş #N kasada ödendi; adisyon olarak çalın"; ses ve bildirim) ve denetim kaydına uyarı
  (`online.paid_at_till`); görülen kimlik 48 saat saklanır (`sync_state` `laffogato.paidAtTill`), uyarı tekrar etmez.
  Önceden "sitede ödendi" yazılmış sipariş (alan sonradan geldi) kapanır (`extOutcome = 'till'`), hazırlanmamış
  kalemleri bar ekranında iptal görünür. Faz 2 L5 aynı alanla siparişi site fiyatlarıyla açık adisyona çevirebilir.
- **Kalem iptali** (sitede `changeItemStatus`, paid/preparing siparişte satır "İptal"): site satırı listeden çıkarır,
  tutar değişmez. AsilPOS kalemleri her çekimde uzlaştırır: satırın konumu (`lines[].index`, AsilPOS'ta
  `order_items.extLine`) listede yoksa kalem iptal olur (`voidReason` "Sitede iptal edildi", bar ekranında 10 dakika
  "iptal" görünür, denetim `online.line_cancelled`); servis edilmiş kaleme dokunulmaz. Sitede "Bekliyor"a geri alınan
  satır kalemi geri açar (`online.line_restored`), AsilPOS'ta hiç olmayan satır eklenir. Konum gelmeyen (eski) sitede
  satırlar içeriğiyle (ürün, boy, seçenek metni, not, adet) sayılarak eşlenir; aynı iki satırdan hangisinin iptal
  edildiği ayırt edilemez, birinin iptali yeter. Konumu yazılmamış eski kalem, site konum göndermeye başlayınca içeriği
  tutan satırın konumunu alır; aynı içerikli kalemlerden önce canlı olan, sonra kasada iptal edilen, en son sitede
  iptal edilen (o geri açılmasın diye). Tutar ve `extTotal` değişmez (para sitede). Siparişin bütün satırları iptal edilirse
  sipariş listeden düşer ("Kapanış").
- **Aşama:** site 409 `wrong_branch` dönerse sipariş başka şubenindir, yeniden denenmez (§2 "Şube"). 409 (`stale`,
  sipariş bu arada değişti) ya da 404 (`not_found`, "Sipariş sitede bulunamadı")
  dönerse liste yeniden çekilir.
- **Bar istasyonu** (21 Kasım 2026): kalem, sitenin `menuItemId`'sine bağlı AsilPOS ürününün ya da kategorisinin
  istasyonuna düşer. Ürün AsilPOS'ta yoksa (menü henüz eşitlenmedi, sitede yeni açılan kalem) ya da ürünün ve
  kategorisinin istasyonu yoksa barın istasyonuna (`kind = 'bar'`, yoksa `mutfak`; menü eşitlemesinin kuralı) düşer:
  sitede ödenmiş sipariş bar ekranından ve çağrı ekranından kaybolmaz. Ürünü ya da istasyonu boş kalmış kalem (eski
  sürüm, sonradan eşitlenen menü) sonraki çekimde yeniden bağlanır (ürün, KDV oranı, istasyon); tutar ve iş günü
  değişmez.
- **Planlı sipariş** (`scheduledFor`, 21 Kasım 2026): kalemlerin bar ekranına gönderim anı (`order_items.sentAt`)
  ödeme anı değil, `max(ödeme anı, planlı saat − 30 dk)`'dır; saat sitede değişince yeniden damgalanır. Geceden
  ödenmiş sabah gel-al'ı bar ekranının ve çağrı ekranının penceresinde (açık günün başı, en az 12 saat; gün yoksa 24
  saat) ve sesli uyarının 4 saatlik penceresinde (§2.5) saatinde görünür, erken ödenmiş sipariş ödendiği anda
  "gecikti" diye kızarmaz. Para, iş günü ve ödeme anı (`orders.openedAt`) değişmez. Yalnız saati ya da kaleminin
  bağlantısı değişen sipariş `online.detail` yayar (`online.updated` cihazın zilini susturur, sipariş hâlâ yeni).
- **Masa çağrıları** (21 Kasım 2026; laffogato 6 Kas 2026, `src/lib/admin/table-calls-core.ts`): uygulamada masadan
  "Garson çağır", su, peçete. Site açık çağrıları sipariş listesinin yanında verir: `calls: [{id, tableCode, label,
  reason, createdAt}]` (en eskisi önce, en çok 50, 15 dakikadan genç ve yanıtlanmamış; misafirin adı yok). **Yeni
  istek yok:** çağrılar sipariş çekimiyle gelir, sinyal değişince (çağrı yazımı sitenin `live:orders` etiketini
  düşürür). Okunamayan satır (kimlik, etiket ya da zaman yok) atlanır; bilinmeyen sebep "Çağırıyor" diye görünür; alanı
  göndermeyen eski site eldeki listeye dokunmaz. Masa siparişlerin kuralıyla bulunur (önce QR kodu, sonra etiket);
  bulunamazsa sitenin etiketiyle görünür. Liste `sync_state` (`laffogato.calls`) içinde durur ve her başarılı çekimde
  yenisiyle değişir: listeden düşen çağrı (sitede ya da köşkün panelinde yanıtlandı, süresi geçti) AsilPOS'tan da düşer,
  15 dakikası dolan çağrı liste yenilenmeden de düşer. Yeni çağrı `tables` › `site.call.new` yayar ("Masa 4 · Su
  istiyor"; yalnız masa ve sebep), cihazlarda çalar (§2.5) ve masa planında masanın kartında mor zil rozeti çıkar.
  **"Gördüm"** (`POST /api/sync/calls/:id/ack`; `siparis.al` ya da `mutfak.ekran`) çağrıyı sitede yanıtlar (imzalı
  `POST /api/panel/calls/ack {id, actor, branch}` (`branch` 22 Kasım 2026, §2 "Şube"), `actor` kullanıcının adı en çok 80 karakter; site
  `lafpos:<ad>` yazar), sonra yerelde düşürür, denetim kaydına yazar (`table.call_ack`) ve `site.call.done` yayar:
  bütün cihazlarda susar. Site 404 (çağrı sitede yok) ya da 409 `wrong_branch` (başka şubenin) derse yine düşer; siteye ulaşılamazsa ya da site başka bir kod
  dönerse 502 `site_call`, çağrı açık kalır, yeniden denenir. AsilPOS'ta yanıtlanan çağrı, yanıttan önce istenmiş bir
  listede gelse de geri gelmez; daha yeni bir listeden önce istenmiş (ağda gecikmiş) liste yok sayılır. Bilgisayarın
  saati geri alınırsa (Windows saat eşitlemesi) saklanan an ileride kalır: liste yine işlenir, an bugünün saatine döner
  (siparişlerin kuralı).
  **Panelde kapalıysa (2 Aralık 2026):** şubenin "Garson çağır" özelliği Asil yönetim panelinde kapalıyken (bağlantı
  yanıtının `ozellikler.garson` alanı `false`, §4b "Özellikler") çağrı kasada hiçbir yüzeye çıkmaz: `site.call.new` ve
  `site.call.done` yayılmaz (zil, uyarı şeridi, bildirim yok), `GET /api/sync/alerts` ve `GET /api/floor` (masa rozeti;
  AsilPOS Uzaktan da bunları okur) boş çağrı listesi verir (`tableCallsView`, tek geçit). Sitenin listesi yine saklanır
  (özellik yeniden açılınca hâlâ açık (15 dakikayı geçmemiş) çağrı şeritte görünür ve zil çalar; kapalıyken gelenler için yeni çağrı bildirimi çıkmaz). "Gördüm" ucu değişmez. Alan yoksa
  ya da bilinmiyorsa ve sitesiz kasada bugünkü davranış.

**Tükendi kilidi** (`products.soldOutBy`): AsilPOS'un kapattığı ürün (kasadan, bardan, porsiyon bitince) `lafpos` (eski adla saklanan değer),
sitenin kapattığı (senkron) `site` diye işaretlenir. Şubeli site panel menüsünde `onMenu` gönderir: kilit yalnız
sitenin menüden kaldırdığı kalemde (`onMenu: false`); menüde olup yalnız bu şubede Tükendi olan kalem (kasa ya da köşkün
paneli kapattı) `lafpos` sayılır, site onu AsilPOS'tan açtırır. `onMenu` göndermeyen eski sitede sitenin kapattığı her
kalem kilitlidir. Kasiyer (`urun.tukendi`) yalnız `lafpos`'u açar; kilitli olan kasada "Sitede satışta değil" diye
görünür, düğmesi yoktur, sunucu 403 `site_closed` döner. Menü yetkisi olan (`menu.yonet`) açmayı dener: açış önce
siteye yazılır, denetim kaydına "sitede kapatılmıştı" düşer. Site menüden kaldırılmış kalemi AsilPOS'a açtırmaz (409
`site_closed`): kasa "Site bu ürünü menüden kaldırmış; AsilPOS'tan açılamaz. Sitenin yönetim panelinde menüye geri
koyun" der (409), yerelde değişmez. İnternetsizken kuyruğa giren açışı site böyle reddederse ürün kasada hemen yeniden kapanır
(`soldOutBy = 'site'`; denetim `product.sold_out`, açışı kimin yaptığıyla) ve kayıt "Site bu ürünü menüden kaldırmış;
AsilPOS'tan açılamaz, kasada da kapatıldı" metniyle Yönetim › Site ve lafmaliyet'te kalır (yeniden denenmez).
Kalem bu şubenin menüsünde değilse (site S3b, 409 `not_listed`; kasanın anahtarı onu bu şubede açamaz, Asil yönetim
paneli ekler) kasa "Bu ürün bu şubenin menüsünde değil; Asil yönetim panelinden eklenir; AsilPOS'ta da değiştirilmedi"
der, yerelde değişmez. İnternetsizken kuyruğa giren açış bu yanıtı alırsa ürün kasada da kapanır (`soldOutBy = 'site'`;
siteden gelen üründe ayrıca `ext_removed_at`, §2.2 "Kaldırılan ürün"), denetim kaydı "… bu şubenin menüsünde değil (Asil
yönetim panelinden eklenir); … internetsizken yaptığı satışa açma geri alındı" der ve kayıt "Bu ürün bu şubenin
menüsünde değil; Asil yönetim panelinden eklenir; kasada da kapatıldı" metniyle kalır (yeniden denenmez).

**İnternet yokken Tükendi** (Tükenen ürünler penceresi, Yönetim › Ürünler; `POST /api/sync/products/:id/availability`):
kasada elle Tükendi / Satışa aç internetsiz de çalışır. Siteye ulaşılamazsa (ağ hatası, 8 sn'lik zaman aşımı; ya da
site 5xx/429 dönerse) değişiklik yerelde hemen geçerli olur, yazım giden kutusuna kimin bastığıyla girer (aşağıda
"Porsiyon": ürün başına tek kayıt, son istenen durum) ve yanıt `{ site: 'kuyrukta', neden: 'internet' | 'site' }`
olur. İnternetin olmadığı zaten biliniyorsa (son dış istek ağ hatası aldı, `server/lib/internet.ts`) istek hiç
denenmez: kasiyer her dokunuşta zaman aşımını beklemez. Kasiyere kısa uyarı: "Americano tükendi. İnternet yok: kasada
uygulandı, site internet gelince güncellenecek" (site 5xx'te "Site şu an yanıt vermiyor: ... site düzelince
güncellenecek"; `shared/tukendi.ts`). Üst çubuktaki "İnternet yok · N kayıt bekliyor" rozeti bekleyen yazımı sayar
(yazım kuyruğa girince her cihazda hemen yenilenir). Arada aynı ürüne yeni bir değişiklik gelirse eski bekleyen
düşer, siteye yalnız sonuncusu gider; siteye doğrudan yazılan değişiklik de aynı ürünün bekleyenini düşürür. İnternet
gelince (`server/sync/catch-up.ts`) yazımlar kayıt sırasıyla ve tam bir kez gider; o ana dek menü eşitlemesi ürünün
Satışta bilgisine dokunmaz (site görüntüsü yazımdan eskidir). Site açıkça reddederse (4xx) yerelde de hiçbir şey
değişmez, 502 `site_menu` (bugünkü gibi); kuyruktaki yazımı site sonradan reddederse yazım "site reddetti" diye
Site ve lafmaliyet'te kalır, sitenin durumu geçerlidir. Tükendi kilidi internetsiz de geçerlidir: sitenin kapattığını kasiyer
açamaz (403), menü yetkisi olan açar, açış kuyruktan gider. Porsiyon doldurma (Yönetim › Ürünler) kuyruğa girmez:
önce site, site yanıt vermezse hiçbir alan kaydedilmez (aşağıda "Porsiyon"). Seçeneğin Tükendi'si zaten yalnız
AsilPOS'tadır. Testler: `tests/internetsiz-tukendi.test.ts`.

**Seçenek tükendi** (`option_items.soldOut`, göç 0013): yulaf sütü bitince kasiyer ya da bar (`urun.tukendi`, menü
yetkisi olan da) Tükenen ürünler › Seçenekler'den seçeneği Tükendi yapar ve açar (`POST /api/option-items/:id/sold-out
{soldOut}`; denetim kaydı `menu.option_sold_out`, `menu` olayıyla bütün kasalar anında görür). Site grubunun seçeneği de
işaretlenir. Sözleşmede böyle bir alan olmadığı için siteye ve uygulamaya gitmez; menü senkronu ve Yönetim › Seçenekler
düzenlemesi işarete dokunmaz, gün açılışında sıfırlanmaz (ürünün Tükendi'si gibi). Seçenek penceresinde tükenen seçenek
gri ve "Tükendi" yazar, seçilemez. Varsayılanı tükenen grup önseçili gelmez. Zorunlu grupta (Türk kahvesinde Orta şeker)
başka biri seçilene kadar Ekle kapalıdır, hızlı ekleme de pencereyi açar. İsteğe bağlı grupta (Normal süt) satış
durmaz: grup başlığında yalnız bilgi notu ("Normal tükendi") çıkar, Ekle açıktır, hızlı ekleme pencere açmaz ve sunucu
o grup için seçenek yazmaz. Site Süt ve Kavrum gruplarını sudan çaya bütün içeceklere bağlar; normal süt bitti diye su
ve espresso satılamaz olmasın, yerine Laktozsuz ya da Yulaf da yazılmasın (lafmaliyet'e yanlış `ALTERNATIF SÜT`
satırı, fazladan ek fiyat). Pencere açıkken tükenen ya da sepetteki gönderilmemiş satırda açıkça seçilmiş seçenek seçili
kalır (seçim, not ve adet korunur): grubu "Yulaf tükendi, başka birini seçin" (isteğe bağlı grupta "... ya da bırakın")
der, alt çubuk aynı nedeni "Süt: ..." diye yazar, Ekle / Güncelle kasiyer onu bırakana ya da başkasını seçene dek
kapalıdır. İsteğe bağlı grubun varsayılanı (pencerenin önseçtiği Normal süt) seçili olsa da seçim sayılmaz: tükenince
pencere onu bırakır (yalnız bilgi notu, Ekle açık), sepetteki satır işaretlenmez, Gönder onu satırdan çıkarır ve sunucu
o grup için seçenek yazmaz (Su süt yazılmadan satılır; `sendableOptions`). Sepetteki gönderilemeyecek satırın altında
kırmızı neden yazar ("Yulaf tükendi", "Orta tükendi, şeker seçin", grubu kapandıysa "Seçeneği kalktı, düzenleyin");
dokununca düzenleme penceresi açılır. İşaretsiz satırın sepette, "Öde" düğmesinde ve müşteri ekranında görünen tutarı
ve seçenek metni sunucunun yazacağıyla aynıdır (`menuUnit`, `pendingOptionsText`): seçimi olmayan tek seçimlik grupta
varsayılan, tükenmemişse, ücretiyle ve adıyla girer. Ücretli varsayılan (Karton +₺5) satır eklenirken tükenikti ve satır
sepetteyken satışa açıldıysa sepet ₺85 ve "Karton" gösterir, sunucu da onu yazar; iki boylu ürünün pencere açılmadan
eklenmesi de böyle (`tests/secenek-tahmin.test.ts`, node ve sql.js). Pencere açıkken ürünün bir grubu kapanır ya da
açılırsa, seçenek tükenir ya da satışa açılırsa seçim uzlaştırılır (`reconcilePicks`): kapanan grubun seçimi atılır;
seçimi boşalan her isteğe bağlı tek seçimlik grubun (yeni açılan, varsayılanı yeniden satışa açılan, seçili seçeneği
kaldırılan) varsayılanı seçili gelir, ücretli varsayılan ekranda görünmeden ücrete girmez. Sunucu yalnız kasa satışını
(`POST /api/orders/:id/items`) reddeder: tükenen seçenek açıkça seçildiyse (her grupta) ya da zorunlu tek seçimlik grup
boş gönderildi ve varsayılanı tükendiyse 409 `option_sold_out` ("Yulaf tükendi", "Orta tükendi; Şeker seçin"). Siteden
gelen ödenmiş sipariş ve paket platformu siparişi reddedilmez.

**Porsiyon:** siteye bağlı ürünün porsiyonu bitince Tükendi yazımı adisyon kalemiyle aynı işlemde giden kutusuna
girer (`outbox`: target `laffogato`, kind `menu.isActive`, ürün başına tek kayıt `menu:<site kimliği>` (`products.site_menu_id`), son istenen durum) ve
hemen gönderilir. Hazırlanmadan iptal edilen kalemle porsiyonu sıfırdan dönen ürün yerelde açılır, aynı kayda
"Satışta" yazımı girer (bekleyen Tükendi'nin yerini alır). Gönderilemeyen yazım artan beklemeyle yeniden denenir;
site 404 dönerse (kalem sitede yok) yazım tamamlanmış sayılır, 400/403/409/413/422 dönerse "site reddetti, yeniden
denenmeyecek" diye Yönetim › Site ve lafmaliyet ve Genel bakış'ta görünür (anahtar yokken sayılmaz). Ürün bu arada başka
yoldan açılır ya da kapanırsa kayıt düşer. Porsiyon doldurulunca (Yönetim › Ürünler) kapalı ürün önce sitede açılır,
2xx'ten sonra yerelde; site kabul etmezse hiçbir alan kaydedilmez. Siteye giden bütün Satışta yazımları ve menü
eşitlemesinin panel okuması sırayla gider (tek kilit): geç kalan bir "kapalı" yeni bir açılışın üstüne yazılmaz.
Giden kutusunu lafmaliyet de kullanır; her biri yalnız kendi kayıtlarını gönderir.

### 2.4 Karaoke rezervasyonları (yalnız okuma)

Karaoke odası sitede (`/karaoke` ve uygulama) rezerve edilir ve çoğunlukla orada ödenir; sitede ödenen saat online
karaoke cirosudur (laffogato `docs/PANEL-SALES.md`, lafmaliyet onu sitenin satışlarından ekler). AsilPOS bugünün
rezervasyonlarını okur: oda sitede rezerveyken kasada boş görünmesin, sitede ödenmiş saat kasada yeniden ücretlenmesin.
Rezervasyonu yalnız site yazar, taşır, iptal eder; AsilPOS hiçbir şey yazmaz. Kod: `server/sync/laffogato-karaoke.ts`
(okuma), `shared/karaoke.ts` (kurallar), `server/services/rooms.ts` (ücret).

**Uç:** `GET /api/panel/karaoke?from=<iş günü>&to=<iş günü>`, imzalı, AsilPOS anahtarıyla (laffogato#264; yanıt panelin
aldığıyla aynı, laffogato `docs/LAFPOS.md` › "Karaoke satırını kasa nasıl okur"). Pencere kasanın iş günüdür (05:00
kuralı, `from = to`); rezervasyon en geç 24:00'te biter, gece yarısını aşmaz. Site AsilPOS'un anahtarına yalnız dünden
yarına (İstanbul) açar; daha geniş pencere 403. Hiç istek gitmez: `.env`'de `LAFFOGATO_URL` ya da
`LAFFOGATO_SYNC_SECRET` yoksa ya da planda oda türünde (`kind: 'oda'`) etkin masa yoksa. Oda Tuzla'nındır: başka şube
adına site boş liste verir (§2 "Şube").

```json
{ "now": "…", "from": "2026-10-27", "to": "2026-10-27", "complete": true,
  "reservations": [ { "id": "krk-00044", "date": "2026-10-27", "startHour": 20, "hours": 2,
    "startsAt": "…", "endsAt": "…", "guests": 4, "status": "confirmed", "paymentStatus": "paid",
    "firstName": "Ayşe", "note": "Doğum günü", "totalMinor": 180000, "channel": "web" } ] }
```

AsilPOS `id`, `date`, `startHour`, `hours`, `guests`, `status`, `paymentStatus`, `firstName`, `note`, `totalMinor` ve
`channel`'ı okur (`startsAt`/`endsAt` gün ve saatten yeniden hesaplanır, İstanbul sabit UTC+3); `createdAt`/`updatedAt`
ve `refundMinor` okunmaz. `refundMinor` (laffogato 29 Ekim 2026, ekleme) iptal edilmiş rezervasyonun iade tutarıdır;
`0` hiçbir şeyin geri gitmediğini söyler (sitede %0 kuralında misafirin geç isteğiyle saat satışa açıldı, ödeme
durumu yine `refunded`). Kasa iptal satırını ödeme durumundan önce "İptal" diye okur ve hiçbir şeye saymaz, bu yüzden
tutar kasada bir şey değiştirmez; köşkün panelindeki (lafmaliyet) bar ekranı onu "iade yok" yazmak için okur.
`reservations` dizisi olmayan 200 başarısız çekimdir, eldeki liste silinmez; okunamayan bir satır listeyi düşürmez.
Bilinmeyen durum sitenin kuralıyla güvenli tarafa okunur: bilinmeyen `status` `requested`, bilinmeyen `paymentStatus`
`none`.

**Satır nasıl okunur** (sitenin kuralı, `shared/karaoke.ts`):

| `status` | `paymentStatus` | Oda | Blok kasada | "Sayacı başlat"ta |
| --- | --- | --- | --- | --- |
| `requested` / `confirmed` | `paid` | tutulu | sitede ödendi: yalnız bloğu aşan süre, odanın saat ücretiyle | önerilir |
| `requested` / `confirmed` | `none` | tutulu | köşkte ödenecek: blok satırın `totalMinor`'ı (üye indirimi içinde), aşan süre saat ücretiyle; `totalMinor` 0 (köşkün telafi saati) ücretsiz | önerilir |
| `requested` | `pending` | tutulu | sayaç durunca ödenmişse `paid`, değilse bütün süre saat ücretiyle | önerilir |
| `requested` / `confirmed` | `refunding`, `refunded`, `expired` | tutulu | yok: bütün süre saat ücretiyle | önerilmez |
| `cancelled` | herhangi | boş | yok | önerilmez, masa planında görünmez |

**Ne zaman çekilir** (`AGENTS.md` kural 6: bu okuma sitenin veritabanına gider):
- Sürüm sinyalinin (20 sn) `karaoke` değeri değişince ya da iş günü dönünce, **açık iş günü varken**, otomatik çekimler
  arası en az 5 dakika. Gece (açık gün yokken) hiç; gün açılınca ilk turda bir kez. `karaoke` alanı olmayan (eski) site:
  günde bir, gün açılınca. Sinyal siparişlerle ortaktır ama "Online siparişleri çek" anahtarına bağlı değildir: anahtar
  kapalıyken sipariş çekilmez, sinyal yalnız karaoke için ve yalnız gün açıkken (planda oda varken) okunur. Yönetim ›
  Site ve lafmaliyet'teki site kartı son çekimi, rezervasyon sayısını ve son hatayı gösterir.
- Oda kutusu açılınca liste geride kaldıysa: sinyal canlıysa yalnız işaret değiştiyse, değilse liste 5 dakikadan
  eskiyse. Sayaç dururken bağlı rezervasyon varsa aynı kural (ödemesi bu arada tamamlanmış olabilir).
- Elle "Yenile" (oda kutusu): en sık 30 saniyede bir.
- 401, 403 ya da 503 `not_configured`: "site karaokeyi AsilPOS'a açmadı"; otomatik çekim 30 dakika bekler, oda kutusu
  bunu sakin bir notla söyler. Diğer hatalarda eldeki liste "güncel olmayabilir" notuyla gösterilir.

**Oda sayacı.** Oda kutusu listeyi alırken "Başlat" bekler ("Rezervasyonlar yükleniyor"): sitede ödenmiş rezervasyon
görünmeden sayaç rezervasyonsuz başlamaz. Bağlanabilir (tabloda "önerilir") ve bitmemiş bir rezervasyon varsa ya da
liste okunamadıysa seçim penceresi açılır: önce o saate düşenler (başlangıcına en çok bir saat kalmış), sonra "Bugün
daha sonra" (erken gelen grup). Seçilen rezervasyon sayaca bağlanır (`room_sessions.bookingId`; `booking`: ad ve not
olmadan koşulun anlık görüntüsü; `prepaidMinutes`: bloğun bu oturuma düşen kalanı). Aynı rezervasyon aynı anda tek
sayaca bağlanır; listede olmayan ya da bağlanamayan (iptal, iadesi süren, ödeme süresi dolmuş) rezervasyon 409.
"Rezervasyonsuz başlat" bugünkü gibi çalışır. Rezervasyonsuz başlamış, çalışan sayaç sonradan "Rezervasyona bağla" ile
bağlanır (`POST /api/orders/:id/room/link {bookingId}`, `siparis.al`; aynı kurallar, blok sayacın başladığı andan
sayılır, denetim kaydına `room.link`); bağlı sayaç ikinci kez bağlanmaz (409 `room_linked`).

**Ücret** (sayaç durunca, rezervasyonun o anki durumuyla):
- Blok süreyle ölçülür, saatle değil: geç gelen grup bloğunu yine tam kullanır, erken gelen bloğu erken bitirir.
- Bloğu aşan süre bugünkü kuralla faturalama adımına yukarı yuvarlanır ve odanın saat ücretiyle alınır; en az süre
  kuralı bloğa uygulanmaz. Sitede ödenen blok içinde kalan oturum adisyona satır yazmaz, denetim kaydına "kasada ücret
  yok" düşer.
- Satır oda hizmet ürünüdür (KDV ürünün oranı), metni "aşan 30 dk (2 sa sitede ödendi)" ya da "1 sa rezervasyon +
  30 dk", notu "Site rezervasyonu KRK-00044".
- Sayaç durdurulup yeniden başlarsa bloğun kalanı geçer; köşkte ödenecek blok tutarı bir kez alınır. "Alındı" yalnız
  gerçek satıra bakar (`room_sessions.blockCharge` ve `itemId`): o satır iptal edildiyse ya da adisyonu iptal olduysa
  tutar sonraki oturumda yeniden yazılır; iptal edilen adisyonun oturumu bloktan da düşülmez.
- Rezervasyon kendi gününün okunan listesinden düştüyse (panel başka güne taşıdı) blok o güne aittir, burada sayılmaz;
  oturum koşulu saklamaz (`booking` null), rezervasyon geri gelirse bloğu tam ve tutarıyla geçer. Liste başka güne
  aitse (iş günü döndü) ya da site ulaşılamıyorsa bağlanırken saklanan koşul geçer.
- Süre "Durdur"a basıldığı andan ölçülür: sayaç dururken siteden yapılan okuma (en çok 8 sn) ücrete eklenmez.
- Blokta kalan oturum satır yazmaz; adisyonda başka kalem ve ödeme yoksa adisyon da kapanır (`kapali`, 0 TL; denetim
  kaydında "boş adisyon kapandı"), oda planda boşalır.

**Ekranlar.** Adisyondaki oda kutusu: sayaç, bağlı rezervasyonun bloğu ("blokta 40 dk kaldı"), bugünün odayı tutan ve
bitmemiş rezervasyonları (saat, ad, kişi, ödeme durumu, not), "Yenile". Masa planı: boş oda kartında sıradaki
rezervasyon, yan listede bugünkü rezervasyonlar. Rezervasyon ekranında oda seçilmez. Oda kutusunun listesi
(`GET /api/sync/karaoke`) `siparis.al` ya da `rezervasyon.yonet` ister. Masa planındaki satırlar (saat, ad, kişi,
ödeme durumu) planı gören herkese görünür; serbest metin not yalnız bu iki yetkiden birine (bar ekranı, kurye gibi
roller notu boş alır).

**Yerel rezervasyon.** Oda türündeki masaya yerel rezervasyon (`POST`/`PATCH /api/reservations`) 409
`room_reservation`: "Karaoke rezervasyonu sitedeki /karaoke'den alınır". Masa rezervasyonu (kafenin kendi defteri)
olduğu gibi kalır.

**Saat ücreti.** Yönetim › Masa planı açılınca sitenin karaoke saat ücreti herkese açık
`GET /api/mobile/v1/karaoke/availability`'den (`hourlyMinor`) okunur: ekran başına bir istek (sunucuda bir dakikalık
önbellek), otomatik yoklama yok, yalnız `LAFFOGATO_URL` varken ve planda oda varken. Odanın saat ücreti farklıysa ekran
uyarır: aşan süre kasada odanın ücretiyle alınır.

**Kişisel veri.** Siteden yalnız ad, gün ve saat, kişi sayısı, durumlar, not, tutar ve kanal gelir; soyad, e-posta,
telefon, ödeme referansı gelmez (sitenin `toPanelReservation` beyaz listesi). AsilPOS listeyi yalnız son okunan iş
günü için tutar (`sync_state`, yeni gün gelince üzerine yazılır); sayaç oturumunda, adisyon satırında ve denetim
kaydında ad ve not yoktur, yalnız rezervasyon kodu. AsilPOS Uzaktan'a giden özette site rezervasyonunun adı, notu ve kodu (KRK-…; oda satırının notunda da) yoktur: yalnız
saat, kişi sayısı ve ödeme durumu. Sitenin kuralı (laffogato `docs/LAFPOS.md` "Kişisel veri"): rezervasyon yalnız
kafedeki makineye açılır.

### 2.5 Sesli uyarılar (20 Kasım 2026)

Operatör: "diğerlerine sipariş, karaoke gelince AsilPOS'ta da ötsün, ses çıkarsın ki ayarlama yapabilelim". Uyarılar
yalnız var olan çekimlerden doğar (§2.3 online siparişler, §2.4 karaoke): **yeni uç, yeni alan, yeni istek yok**, sıklık
değişmez (`AGENTS.md` kural 6); AsilPOS siteye yalnız masa çağrısının "Gördüm"ünü yazar (kullanıcı işlemi, §2.3 "Masa
çağrıları"), siparişin ve karaokenin "Gördüm"ü yalnız o cihazda kalır. Kod:
`shared/site-alerts.ts`, `src/lib/siteAlerts.ts` (kurallar), `src/components/SiteInbox.tsx` (şerit ve ses),
`src/lib/sound.ts` (zil); olay türleri `shared/events.ts` `SITE_EVENT`.

- **Yeni online sipariş** (uygulama, web, masa QR): sitenin panelindeki ve köşk bar ekranındaki (ladmin) zille aynı
  motif (Do6, Mi6, Sol6, iki kez; sıkıştırıcıdan) 3 saniyede bir çalar, masa siparişi biraz daha yüksek; ekranın üstünde
  mor şerit durur ("Yeni online sipariş · #10101 · Masa 4", dokununca liste, "Aç" adisyonu açar). Susar: o cihazda
  "Gördüm" (24 saat hatırlanır), sipariş o cihazda açılınca, aşaması değişince (AsilPOS'ta, sitede ya da köşkte
  "Hazırlanıyor"), siteden kalkınca ya da ödemesinden 4 saat geçince. Duyan: `siparis.al` ya da `mutfak.ekran`. Liste
  `GET /api/sync/alerts` (aynı yetki; yalnız yerel veritabanı, açık ve sitede hâlâ `new` aşamasındaki siparişler).
  Bar ekranı online fişte kendi sesini çalmaz (kabuğun zili çalıyorsa). Planlı siparişin 4 saati planlı saatinden 30
  dakika önce başlar (`dueAt`, §2.3 "Planlı sipariş"): geceden ödenmiş sabah siparişi o ana dek çalmaz, saati gelince
  çalar. Saatinden önce denen "Gördüm" (aşaması ya da masası değişti, ekranda açıldı) onu susturmaz: cihaz "Gördüm"ü
  planlı siparişte saatiyle hatırlar (`kimlik@dueAt`), saati sitede değişen sipariş yeni saatinde yine çalar.
- **Masa çağrısı** (§2.3 "Masa çağrıları"): aynı zil, aynı döngüde, masa siparişi gibi tam düzeyde; şeridin başında
  ("Masa çağrısı · S4 · Su istiyor") ve bildirim "Masa çağrısı · S4 · Su istiyor". "Gördüm" çağrıyı sitede yanıtlar,
  bütün cihazlarda susar; site yanıtı almazsa çağrı her cihazda açık kalır. Sitede ya da köşkte yanıtlanınca ya da 15
  dakika dolunca da susar. Duyan ve yanıtlayan: `siparis.al` ya da `mutfak.ekran`; tercihi online siparişle bir.
  Liste aynı `GET /api/sync/alerts`'in `calls` alanı (yalnız yerel kayıt).
- **Siteden kalkan sipariş** (§2.3 "Kapanış"): tek sakin nota ve bildirim "Online sipariş #N siteden kalktı".
- **Karaoke:** aynı iş gününün iki listesi kıyaslanır, günün ilk listesi kıyaslanmaz (sabahtan beri alınanlar çalmasın).
  Yeni rezervasyon (iptal olmayan) bir kez zil, iptal edilen inen ses, saati ya da süresi değişen ve (iki liste de tamsa)
  günün listesinden düşen tek nota; bildirim "Yeni rezervasyon · Karaoke 20:00 · 2 sa · 4 kişi". Ad ve not uyarıya
  girmez. Duyan: `siparis.al` ya da `rezervasyon.yonet`. Çekim en sık 5 dakikada bir olduğu için uyarı o kadar gecikebilir.
- **Tercihler cihazda** (Araçlar › Sesli uyarılar): ses açık / kapalı (kapalıyken şerit ve bildirim kalır), düzey
  (Kısık, Orta, Yüksek), online sipariş ve karaoke ayrı ayrı, "Sesi dene". Tarayıcı sesi ancak sayfaya dokunulunca
  açar: kabuk ilk dokunuşta açar, kilitliyken şerit "Sesi açmak için dokunun" der.
- `.env`'de `LAFFOGATO_URL` yoksa (varsayılan; tarayıcı demosu da) hiçbiri çalmaz: liste boş, olay yok, istek yok.

## 3. AsilPOS → lafmaliyet: elle yedek (CSV / kopyala)

Bağlantı kurulmamışken (ya da lafmaliyet'teki geçiş gününden önceki aylar için) gün sonu ve ürün satışları elle
aktarılır. Bağlantı kuruluyken günler §4 ile kendiliğinden gider; Raporlar › lafmaliyet aktarımı bunu söyler:
geçiş gününden sonraki günlerin listesi Satışlar'a yüklenmez (aynı satış iki kez sayılır; lafmaliyet geçiş gününden
sonraki ayın listesini reddeder).

### 3.1 Ürün satış listesi (Satışlar ekranına yükleme)

`GET /api/sync/lafmaliyet/satislar.csv?from=YYYY-MM-DD&to=YYYY-MM-DD` (yetki: `rapor.gor`; Raporlar › lafmaliyet
aktarımı)

Dönem raporlarla aynı denetlenir: varsayılanı bugün (açık iş günü), olmayan tarih 422 `validation`, en çok
400 gün (daha uzunu 422 `range_too_long`), ters verilen tarihler çevrilir. Hücreler `server/lib/csv.ts` ile yazılır:
lafmaliyet'in yapıştırma ayrıştırıcısı tırnak bilmediği ve sekmeyi ayraç saydığı için POS adındaki satır sonu ve
sekme boşluğa, noktalı virgül virgüle döner (her satır bir ürün, üç hücre); `=`, `+`, `-`, `@` ile başlayan adın
başına `'` konur (Excel'de formül çalışmaz, lafmaliyet adın başındaki `'`'u atar).

```
Ürün;Adet;Tutar
LATTE MEDIUM;42;8.190,00
LATTE LARGE;17;3.570,00
KARAOKE ODASI;3;3.000,00
```

- lafmaliyet'in ayrıştırıcısı (`src/lib/calc/pos-paste.ts`) başlıktaki "Ürün / Adet / Tutar"ı tanır,
  noktalı virgülü ve Türkçe ondalığı okur. Tutar KDV dahil.
- **POS adı** (`shared/pos-name.ts`, kalem satışta dondurulur): ürünün `posName`'i yoksa `BÜYÜK HARF ad + boy
  eki` (M → `MEDIUM`, L → `LARGE`, tek boy ek yok; ekler ayarlardan değişir). `posName` doluysa tek boylu üründe
  olduğu gibi; **iki boylu üründe taban addır** ve boy eki eklenir (`LATTE` → `LATTE MEDIUM` / `LATTE LARGE`;
  sonuna boy eki yazılmışsa ikinci kez eklenmez). Boşluklar lafmaliyet'teki gibi sadeleşir (`trim`, art arda
  boşluk tek); boş ya da yalnız boşluk `posName` yok sayılır, ad ürünün adından gelir (oda satırı dahil).
  Satılmış kalemin adı dondurulmuştur, boy eki ayarı sonradan değişse de aynen gider (`soldPosName`). Yalnız boy
  eki olmadan saklanmış eski iki boylu kalem (`LATTE`) satılan boyun ekini alır (`LATTE LARGE`), M ve L birleşmez.
  lafmaliyet I/İ ve büyük/küçük harf farkını yok saydığı için ModPOS'tan öğrenilmiş `pos_mappings` kayıtları
  çalışmaya devam eder; tutmayan ad bir kez eşlenir.
- **Büyük harf şubenin ülkesinden** (sahip, 15 Aralık 2026; kasa 0.58.1): Türkiye'de Türkçe kural (`İSTANBUL SİMİDİ`,
  bayt bayt eskisi gibi), Kenya'da İngilizce kural (`Pillow` → `PILLOW`, `pide` → `PIDE`). Ülke uygulanan şube profilinin
  `ulke`'sidir (§4i; profil yoksa Türkiye), arayüz dili değil; aynı kural ürün adı değişince sabitlenen `posName`'de ve
  yerel ürün listesinin (§4.13) satır adlarında. Override (`posName`) olduğu gibi kalır. Satılmış kalemin adı yeniden
  yazılmaz ve satır anahtarı ülkeden bağımsızdır (`posNameKey`, lafmaliyet `posMatchKey`): Kenya kasası sürümü gün
  açıkken kurarsa ("Şimdi güncelle") günün iki yazımı (`PİLLOW` eski kalemde, `PILLOW` yenide) tek satırda toplanır,
  satırın adı ilk görülen yazımdır; ikram, iptal ve indirim kaydı satırın adını taşır. Ertesi günden yeni yazım gider.
- **Satır anahtarı `posName | siteMenuId | slot`** (ad harf farkı gözetmeden; `slot` yalnız siteye bağlı satırda
  anahtara girer: POS-KİMLİK'in panelden gelen bağsız iki boylu üründe yazdığı boy anahtara girmez). lafmaliyet bir günde bir ada bir
  satır ister; aynı ad iki ayrı kaleme ya da boya düşerse ikincisine boy eki, yine çakışırsa site kimliği eklenir
  (`KAHVE MEDIUM (mnu-0006)`). Siteye bağlı satır `siteMenuId + slot` ile eşleştiği için ad yalnız bağsız (yerel)
  üründe önemlidir; bağsız satır adını korur. Aynı adı taşıyan iki yerel ürün tek satırda toplanır (ModPOS'taki
  gibi; panelden gelen bağsız ürün de yerel sayılır, kasada açılmış aynı adlı ürünle birleşir). Yönetim, başka bir ürünün ya da boyun adını taşıyacak `posName`'i 409 `pos_name_taken` ile reddeder.
- İkram ve iptal satırları listeye girmez (ciro değil); online ödenmiş siparişler girmez.
- Karaoke gibi `isService` ürünler aynı listede çıkar; lafmaliyet bunları HİZMET olarak eşler. Paket platformunun
  teslimat ya da ambalaj ücreti (`PLATFORM ÜCRETİ`, gizli ürün; oda sayacı karışmasın diye ürünü hizmet işaretsiz)
  gün sonu paketinde `isService: true` gider: mal maliyeti yazılmaz, net hizmet KDV'siyle hesaplanır. Ürün eşlemede
  başka ürüne bağlanmış ücret o ürünün adıyla normal satırdır.
- Masa servis ücreti `SERVİS ÜCRETİ` adıyla ayrı hizmet satırıdır (adet: servis ücretli adisyon sayısı).
  Satırların toplamı günün Z toplamına (`z_total`) eşittir.

### 3.2 Z özeti (Kasa raporu formuna)

Gün sonu ekranında, lafmaliyet Kasa raporu alanları **aynı sırada** gösterilir, "Kopyala" ile metin olarak
alınır, `GET /api/cash/days/:id/lafmaliyet.json` ile JSON indirilir.

| lafmaliyet alanı | AsilPOS kaynağı |
| --- | --- |
| `z_no` | `business_days.zNo` (geçişte ModPOS'un son Z'sinden devam eder: Yönetim › Ayarlar › İlk Z numarası, §8) |
| `receipts` | tutarı 0'dan büyük kapanan POS adisyonu sayısı (online, iptal ve tamamı ikram adisyonlar hariç) |
| `z_total` | ödemelerin toplamı (cari tahsilat ve bahşiş hariç) |
| `cash` | `zField = cash` ödemeler (ödeme anında dondurulan Z alanı; beklenen nakit de aynı alandan hesaplanır, ödeme türü sonradan değişse de ikisi aynı ödemeleri sayar. Yönetim Z'de nakdi yalnız Nakit türüne verir) |
| `card` | `zField = card` |
| `meal_card` | `zField = meal_card` (Pluxee, Multinet, Edenred, Setcard, Metropol) |
| `online` | `zField = online` (yemek platformları) |
| `other` | `zField = other` (havale, açık hesap/cari dahil) |
| `off_revenue` | kapanmış adisyonlarda ikram edilen, ödenmez ve zayi kapanan kalemlerin menü değeri |
| `discounts` | kalem + adisyon indirimleri |
| `opening_cash` | gün açılış nakiti |
| `cash_out` | harcama türü kasa hareketleri |
| `counted_cash` | gün sonu sayımı |
| `handed_over` | teslim türü kasa hareketleri |
| `cash_in` | nakit satış dışında çekmeceye giren nakit: giriş türü kasa hareketleri, nakit cari tahsilatı, nakit bahşiş |
| `expected_cash` | beklenen nakit: açılış + nakit satış + `cash_in` − harcama − teslim |
| `cash_diff` | sayılan − beklenen nakit |

Gün sonu gövdesi (§4) bu alanların ötesinde açılışın beklenen tutarını, farkını ve nedenini (`z.expectedOpening`,
`z.openingDiff`, `z.openingReason`; kasa zinciri §4.6) ve kasa hareketlerini satır satır (`cashMoves`, harcamanın
lafmaliyet gider kategorisiyle; §4.7) taşır. Elle aktarımda bunlar yoktur: `cash_out`, `handed_over` ve `cash_in`
toplamdır, harcama satırları ve kategorileri lafmaliyet'in "Kasadan çıkanlar"ına elle girilir.

İş günü tarihi lafmaliyet ile aynı kuralla belirlenir: gün 05:00'ten önce açıldıysa önceki takvim günü.
**Dünden açık kalan güne satış yazılmaz:** gün sonu alınmadan 05:00 geçerse yeni adisyon, kalem ve oda sayacı
409 `stale_day` ile reddedilir ("Dünün günü açık (25 Ekim, Z 14). Önce gün sonunu alın"; Kasa ekranında aynı
bant). Ödeme, iptal, hesap bölme (kalemi yeni adisyona taşımak yeni satış değildir) ve gün sonu serbesttir;
böylece bugünün satışı lafmaliyet'e dünün tarihiyle gitmez. Otomatik gün sonu varsayılan kapalı kalır (sayımsız
kapatır).
**Bir iş gününe tek Z:** gün sonu alındıktan sonra aynı tarihte yeni gün açılmaz; kapanıştan sonra satış
gerekirse kasa ekranındaki "Günü yeniden aç" (yetkili onayı, neden zorunlu, denetim kaydına alarm) aynı Z
numarasıyla günü açar. Gün yeniden kapanınca lafmaliyet'e aynı tarih ve Z ile gider, öncekinin yerine geçer.

## 4. AsilPOS → lafmaliyet: imzalı gün sonu (canlıda)

lafmaliyet'te canlı (lafmaliyet#34, #36; durum ve geçiş günü B07 #44, günlük satışlar B08 #46). Kafedeki sunucu
internetten erişilebilir olmadığı için "ping + çekme" yerine **imzalı itme**: AsilPOS gün sonunda ve sonradan
düzeltmede (yeniden sayım, yeniden açılıp kapanan gün) aynı iş gününü yeniden gönderir (aynı `date` üzerine yazar,
idempotent). İstek giden kutusunda (`outbox`) bekler; internet yoksa artan beklemeyle sonra gider. `.env`'de
`LAFMALIYET_URL` ve `LAFMALIYET_SYNC_SECRET` yokken hiçbir şey kuyruğa girmez, istek gitmez. Kurulum modunda kapanan
gün (eğitim günü) hiç gitmez, kurulum modu sonra kapansa da (§4.3).

**Şube (`sube`, 4 Kasım 2026; 21 Kasım 2026'da güncellendi).** lafmaliyet ciroyu şubeye göre ayırır (lafmaliyet
`docs/SUBE.md`). Paket, kasanın şubesinin kimliğini taşır: Yönetim › Ayarlar'daki `branchId`, lafmaliyet'teki
kimliğin aynısı (harfle başlar, küçük harf / rakam / tire, 2-24 karakter). 27 Kasım 2026'dan beri yeni kurulum şubesiz
açılır, şubeyi ladmin kurulumu ya da kasa açılışı (§4d) verir; eski kasa `marina` ile sürer ve şube seçilmemiş kasa gün
göndermez (§4c). **Sahibin kararı (21 Kasım 2026): ilk AsilPOS kasası Marina'da, Tuzla ModPOS'ta kalır.** 27 Kasım
2026'dan beri panel çok şubelidir (lafmaliyet `docs/ASILPOS.md` › Şubeler): her fiziksel şubenin kendi kasası, anahtarı
ve geçiş günü vardır; panel günü kasanın imza anahtarının şubesine yazar, kilit ve Z denetimi (gün, şube) başına.
Paketin `sube`'si anahtarın şubesi değilse gün yazılmaz: 409 `{ error: "wrong_branch", sube, expected }`; kasa günü
park etmez, günde bir ve şubesi ya da anahtarı değişince hemen yeniden dener (§4c). Kasası ModPOS olan şubenin
AsilPOS'tan gelen günü saklanır, hesaba girmez. Marina'nın kasa kaynağı panelde AsilPOS'tur (göç 0099); ModPOS dönemi
(13-21 Kasım 2026) saklanan föyden sayılır.

**Şube kilidi (23 Kasım 2026).** lafmaliyet bu kasanın bir gününü kabul ettikten (200) sonra şube kimliği kilitlidir:
yanlış değişiklik sonraki günleri başka şubeye yazdırır ya da 409 `wrong_branch` ile biriktirir. `PUT
/api/admin/settings` `branchId` değişince 409 `branch_locked` döner; patron gövdeye `confirmBranchChange: true`
koyarsa değişir (onay ayar değildir, saklanmaz). Denetimde `settings.branchId` uyarı önemiyle, `data.locked: true`.
Yönetim › Ayarlar ve yedek › Şube kimliği kilidi alanın altında yazar (`GET /api/admin/settings/branch-lock`
`{ locked, branchId, acceptedBranch }`) ve kayıtta onay sorar. `acceptedBranch` lafmaliyet'in en son kabul ettiği
gövdenin şubesidir (şu anki kimlik değil: yanlış bir değişiklikten sonra ikisi ayrılır); not, onay penceresi ve 409
metni onu söyler, ona dönmek onay istemez. Hiç gün kabul edilmemişse (ya da deneme bitince) kilit yoktur.

**Para birimi ve mobil para (KP-8, 9 Aralık 2026).** Panelin payı lafmaliyet `docs/ASILPOS.md` › Para birimi; birim ve
yuvarlama [hesap sözleşmesi](hesap-sozlesmesi.md) §1, §5. Kasanın payı (`server/sync/gun-parasi.ts`,
`server/sync/lafmaliyet.ts`):

- **`currency`** (ISO 4217, üç büyük harf; `sube`'nin ardından): yalnız kasanın uygulanan şube profilinin para birimi
  TRY değilken gider. Profili varsayılan (ya da hiç profil almamış) kasanın gövdesinde alan **hiç yoktur**: Türkiye'nin
  gövdesi bayt bayt aynı (altın gövdeler), panel alansız gövdeyi TRY sayar. Gövde kurulurken yazılır, gönderilirken
  değişmez (tutarlar o birimdedir; profilin para birimi gerçek kullanımdan sonra zaten değişmez).
- **Tutarlar** şubenin para biriminin ana birimindedir. TRY'de bugünkü `toTL` (iki ondalık). Kesri olmayan birimde (KES,
  profilin `kesir`'i 0) tutar tam sayıdır; yalnız KDV dökümünün vergi tutarı (`z.vat[].vat`, yazarkasa belgelerinde
  `okc.vat[].vat`) iki ondalıktır. KDV dökümünde matrah (`z.vat[].base`) ana birime yarım-yukarı yuvarlanır, vergi oranın
  netinden yuvarlanmış matrahın farkıdır (hesap sözleşmesi §6: KDV = Σnet_oran − matrah): her oranda matrah + vergi =
  oranın neti, Σ(matrah + vergi) = `zTotal` (panel dökümü yalnız böyleyken kullanır, yoksa günün KDV'sini ülkenin standart
  oranıyla cirodan yeniden hesaplar). TRY'de matrah ve vergi bugünkü gibi ayrı ayrı `toTL`. Kalemi parçalara bölen
  dağıtım (`allocate`, ek ve indirim payı) kesirle böler: parçalar da tam ana birimdir. Tam ana birim olmayan bir tutar
  (KP-5a buna izin vermez) **sessizce yuvarlanmaz**: gövde kurulmaz, neden (alan ve tutar) günlüğe, denetim kaydına
  (`sync.lafmaliyet_failed`, alarm) ve patrona gider (§4.11); "Gönder" 422 `tam_birim` alır, "Geçmiş günleri gönder" o
  günü atlar (yanıtta `failed`, `failedDays`; ekran sayar), aralıktaki sağlam günleri kuyruğa koyar.
- **Mobil para:** ödeme türünün cinsi `mobil` (M-Pesa gibi; Yönetim › Ödeme türleri'nde yalnız profili varsayılan olmayan
  şubede seçilir, yalnız Diğer alanına bağlanır). Yeni Z alanı yok: ödeme satırı `zField: "other"`, `kind: "mobil"` ile
  gider, `z.other`'ın içindedir. Panel ayrı saklar; `mobil`'i bilmeyen eski panel değeri düşürür, özet değişmez. Kenya
  şubesinin kurulum temizliği (KP-12, §4b "Mağaza ve yurt dışı ön ayarı") M-Pesa türünü bu cinsle açar.
- **İşlem kodu panele gitmez (KP-18, 11 Aralık 2026).** Ödemenin M-Pesa ya da kart onay kodu (`payments.reference`,
  kodun sorulduğu ödemeye donan cins, `payment_reference_kinds`) ve ödeme türünün kod ayarı gün yüküyle, bağlantı sorusuyla
  ya da başka bir uçla panele gitmez; gün yükü bayt bayt aynıdır. AsilPOS Uzaktan'a giden canlı özet
  (`server/sync/cloud.ts` › `buildSnapshot`) kasadakini taşır: açık satışın ödemesinde `reference` (yalnız ekleme, kodlu
  ödemede), açılış verisindeki türde `reference` ayarı, patron uyarılarında yeniden kullanımın iletisi (kod, tutar, önceki
  kullanım). Bulut gövdeyi şemasız saklar; Türkiye'de alanlar hiç yok, özet aynı.
  Kenya kurulumu M-Pesa ve Card'ı "kod zorunlu" açar (`server/sync/sitesiz-kurulum.ts`); kurulmuş kasada veri göçü yoktur,
  yönetici Yönetim › Ödeme türleri'nde seçer. Ekstreyle mutabakat kasanın gün sonu listesiyle (CSV) elle; otomatiği KP-30
  ve panelde P11.
- **Panelin iki yanıtı günü kaybettirmez:**
  - `503 {"error":"currency_not_ready","currency":"KES"}` (`Retry-After: 3600`): panel bu para birimini henüz kabul
    etmiyor. Geçicidir: park yok, alarm yok; var olan üstel beklemeyle (2 dk'dan 6 saate) yeniden denenir, `Retry-After`
    beklemeye taban olur (üst sınır aynı). Kayıt `response: { parked: "currency_not_ready" }` ile işaretlenir; sıradaki
    günler tıkanmaz. İnternetin ve panelin dönüşü (`server/sync/catch-up.ts`, §4.2a) bu kaydın beklemesini kısaltmaz ve onu internet bekleyen
    kayıt saymaz: kapı panelin ayarıdır, internetle açılmaz. Metin: "Asil yönetim paneli bu şubenin para birimini (KES) henüz kabul etmiyor; gün bekliyor, panel
    hazır olunca kendiliğinden gidecek".
  - `409 {"error":"currency_mismatch","currency","expected"}`: `wrong_branch` gibi: 365 gün park yok, alarm yok, günde
    bir yeniden denenir; şube ya da anahtar değişince hemen (`retryWrongBranch`). Kayıt `response: { parked:
    "currency_mismatch", expected }` ile işaretlenir. Gövdenin birimi kuyruğa girerken donar ve kasanın para birimi gerçek
    kullanımda kilitlidir: uyuşmazlığı panelin şubenin para birimini düzeltmesi çözer. Bu yüzden panelden gelen şube
    profili (§4i; uygulansa da, kasadakiyle aynı ya da kilitli olsa da; alan yoksa TRY) şubenin birimini gövdenin birimi
    yapmışsa ve bu birim panelin reddederken beklediği değilse gün hemen yeniden denenir (`retryCurrencyMismatch`,
    `server/sync/panel-profil.ts`); aynı haber günü bir kez öne alır (`denendi`), yeniden 409 gelirse günlük denemeye
    döner. Kayıtlar öne alınır, dakikalık zamanlayıcı gönderir. Metin: "Kasanın
    para birimi (KES) şubeninkiyle (TRY) uyuşmuyor; şube profili gelince gün yeniden gönderilecek".
  - Öteki yanıtların (400, 409 `z_conflict`, 409 `wrong_branch`, 413, 422, öteki 503'ler, 5xx, ağ hatası) işlenişi
    değişmedi. Yönetim › Entegrasyon ve Genel bakış bu iki durumdaki günleri hata saymaz: "bekliyor" ve nedeni
    (`lafmaliyetStatus` `waiting`, `waitingDays`, `waitingReason`; yalnız böyle gün varken). Kasa › Z › "Gönder" nedeni
    yazar ("Gün gönderilmedi: …").
- Yeni istek yok (§5): bekleyen günün yeniden denemesi var olan giden kutusu zamanlayıcısıyla.
- Profil seviyesi 4 (§4f): gün sonu gövdesi profile bağlandı.

```
POST {LAFMALIYET_URL}/api/pos/gun
x-laf-timestamp, x-laf-signature (aynı kural; anahtar: lafmaliyet'te ASILPOS_SYNC_SECRET ya da eski adıyla LAFPOS_SYNC_SECRET, AsilPOS'ta LAFMALIYET_SYNC_SECRET)
{
  "version": 1,
  "source": "lafpos",                 // telde eski adla (ad değişikliği: panel ikisini de okur)
  "revision": 2,
  "correction": { "kind": "reopen", "reason": "Geç gelen masa" },
  "sube": "marina",
  "date": "2026-10-26",
  "z": {
    "zNo": 128, "receipts": 214, "zTotal": 45210.5,
    "cash": 12000, "card": 29110.5, "mealCard": 3100, "online": 0, "other": 1000,
    "offRevenue": 640, "discounts": 380,
    "openingCash": 1500, "cashOut": 450, "countedCash": 10990, "handedOver": 2000, "cashDiff": -70,
    "cashIn": 10, "expectedCash": 11060, "cardTips": 120, "cardCollections": 400,
    "listValue": 46170.5, "ikramTotal": 260, "odenmezTotal": 320, "zayiTotal": 60,
    "vat": [{ "rate": 10, "base": 41100.45, "vat": 4110.05 }],
    "openedAt": "2026-10-26T04:58:00.000Z", "closedAt": "2026-10-26T21:12:00.000Z", "okcZNo": "1203",
    "expectedOpening": 1400, "openingDiff": 100, "openingReason": "Sabah bozuk para eklendi",
    "cashTips": 10, "closeNote": "Gün sonu notu",
    "methodCounts": [{ "name": "Kredi kartı", "zField": "card", "channel": null, "counted": 995 }]
  },
  "lines": [
    { "posName": "LATTE MEDIUM", "siteMenuId": "mnu-0007", "slot": "M", "qty": 42, "revenue": 8190, "gross": 8190, "isService": false, "isAddon": false,
      "listPrices": [{ "price": 195, "qty": 42 }] },
    { "posName": "ALTERNATIF SÜT", "siteMenuId": "mnu-0082", "slot": "M", "qty": 9, "revenue": 175, "gross": 175, "isService": false, "isAddon": true,
      "listPrices": [{ "price": 0, "qty": 2 }, { "price": 25, "qty": 7 }] }
  ],
  "ikram": [
    { "posName": "LATTE LARGE", "siteMenuId": "mnu-0007", "slot": "L", "qty": 1, "menuValue": 210, "reason": "Doğum günü", "kind": "ikram", "personKind": null },
    { "posName": "EXTRA SHOT", "siteMenuId": "mnu-0081", "slot": "M", "qty": 1, "menuValue": 50, "reason": "Doğum günü", "kind": "ikram", "personKind": null },
    { "posName": "ROSBEEF SANDVİÇ", "siteMenuId": "mnu-0074", "slot": "M", "qty": 1, "menuValue": 390, "reason": "Ödenmez: Personel yemeği", "kind": "odenmez", "personKind": "personel" }
  ],
  "payments": [
    { "name": "Pluxee", "zField": "meal_card", "channel": "pluxee", "count": 7, "amount": 1850, "kind": "yemek" }
  ],
  "offDevice": { "card": 870, "cash": 200, "cardTips": 20 },
  "refunds": [{ "amount": 50, "zField": "card", "name": "Kredi kartı", "channel": null, "reason": "Yanlış tutar girildi" }],
  "iptal": [
    { "posName": "MOCHA MEDIUM", "siteMenuId": "mnu-0009", "slot": "M", "qty": 1, "listValue": 245, "prepared": true, "reason": "Müşteri gitti", "refund": false }
  ],
  "cashMoves": [
    { "id": "01M5WDWP40S3V9J8M2N4P6Q8T0", "kind": "harcama", "amount": 450, "description": "Buz", "at": "2026-10-26T15:40:00.000Z", "categoryId": 1 },
    { "id": "01M5WFAEZ0X2Y4Z6A8B0C2D4E6", "kind": "teslim", "amount": 2000, "description": "Akşam teslimi", "at": "2026-10-26T18:05:00.000Z", "categoryId": null, "recipient": "Patron" }
  ],
  "okc": {
    "provider": "pavo", "zReport": false, "docs": 4, "cash": 390, "card": 800, "mealCard": 0, "other": 0, "total": 1190,
    "voided": { "count": 0, "cash": 0, "card": 0 }, "vat": [{ "rate": 10, "total": 890, "vat": 80.91 }, { "rate": 20, "total": 300, "vat": 50 }]
  },
  "collections": [{ "name": "Kredi kartı", "zField": "card", "channel": null, "kind": "kart", "count": 1, "amount": 195 }],
  "shiftCounts": [{ "at": "2026-10-26T13:30:00.000Z", "counted": 1530, "expected": 1540, "diff": -10, "confirmed": false }],
  "discountLines": [{ "scope": "order", "posName": null, "type": "percent", "value": 10, "amount": 32, "reason": "Müdavim indirimi" }]
}
```

Tutarların formülleri, yuvarlama ve hangi toplamın hangi alana bağlandığı **hesap sözleşmesindedir**
([hesap-sozlesmesi.md](hesap-sozlesmesi.md); lafmaliyet'te bayt bayt aynı kopya, `tests/hesap-sozlesmesi.test.ts`
iki tarafta özeti sabitler). Bu bölüm alanları tanımlar.

- Gövde en çok 256 KB, katı JSON. `date` ve `zNo` aynı olan ikinci istek öncekinin yerine geçer (idempotent,
  yeniden açılıp kapanan gün). Aynı `date` başka bir `zNo` ile gelirse lafmaliyet hiçbir şey yazmaz, 409
  `{ error: "z_conflict", date, zNo }` döner (`zNo` kayıtlı olanınki); AsilPOS bir tarihe tek Z verdiği için bu
  yalnız elle karışıklıkta olur.
- `cashIn` ve `expectedCash` isteğe bağlıdır (eski gövdede yok): lafmaliyet beklenen nakdi bunlarla
  AsilPOS'unkine eşitler; `cashIn` yoksa 0 sayar.
- `cardTips` (kartla bahşiş) ve `cardCollections` (kartla cari tahsilatı) isteğe bağlıdır, TL: banka POS'unun
  gördüğü ama Z'nin `card` alanına girmeyen tutarlar. lafmaliyet kart farkını bunlarla açıklar; okumayan sürüm
  alanı atar (`z.object`), yani gönderim sırası serbesttir.
  İşletme bahşiş almaz (Ayarlar `tipsEnabled` varsayılan kapalı, ödeme `tip > 0` 400 `tip_disabled`): `cardTips`
  yalnız eski kayıtlarda 0'dan büyük olur.
- `bankPos` (22 Kasım 2026, #154) isteğe bağlıdır: yazarkasa POS'unun (Pavo) banka gün sonu ve AsilPOS kıyası. Yalnız
  günün banka gün sonu denendiyse ve bittiyse gider (`status` `ok`, `failed` ya da `unknown`; cihazda sürerken alan
  gitmez); Pavo yoksa ya da denenmediyse alan yoktur. `lafposCard` kartla bahşişi ve kartla açık hesap tahsilatını
  da içerir (ikisi de bankaya gider); bankanın batch'inde olmayan kart düşer (23 Kasım 2026): yazarkasadan geçmeyen
  kart (`offDevice.card`, bahşişiyle: başka POS ya da "Başka yoldan aldım") ve gün kapandıktan sonra yazarkasada fişi
  iptal edilen ödemenin kartı (`fis_iptal`; AsilPOS'ta ödeme canlı kalır). 22.11'de ₺870 yazarkasadan geçmeyen kart
  Pavo'nun batch'inde "eksik" görünüyordu. `errorCode` (23 Kasım 2026) cihazın hata kodu (alınamayan gün sonu, ör.
  `"5085"`), alındıysa `null`. Banka gün sonu çoğu zaman gün
  kapandıktan sonra biter: sonucu gelince aynı gün yeniden gönderilir (`date` ve `zNo` aynı, idempotent). Okumayan
  sürüm alanı atar (`z.object`).
  ```
  "bankPos": {
    "status": "ok",                     // ok · failed · unknown (alındı mı bilinmiyor); cihazda sürerken alan gitmez
    "batchNo": "0042", "at": "2026-10-26T23:41:07.000Z",
    "pavoCard": 29230.5,                // cihazın bankalara gönderdiği kart toplamı (TL); bilinmiyorsa null
    "lafposCard": 29230.5,              // AsilPOS'ta bankaya giden kart tutarı (kart, kartla bahşiş, kartla açık hesap
                                        // tahsilatı; TL); aynı günün ikinci gün sonunda yalnız öncekinden sonra
                                        // alınanlar; bilinmiyorsa null
    "diff": 0,                          // pavoCard − lafposCard; ikisinden biri yoksa null
    "acquirers": [{ "name": "Garanti BBVA", "count": 51, "total": 18120.5 }],
    "message": null,                    // başarısız ya da belirsizse cihazın ya da AsilPOS'un açıklaması
    "errorCode": null,                  // cihazın hata kodu ("5085"); alındıysa ya da kod yoksa null
    "batches": [                        // günün bütün başarılı banka gün sonları, eskiden yeniye (§4.9)
      { "batchNo": "000278", "at": "2026-11-24T11:10:00.000Z", "total": 240, "trigger": "elle", "dayClosed": false },
      { "batchNo": "000279", "at": "2026-11-24T21:31:00.000Z", "total": 755, "trigger": "elle", "dayClosed": true }
    ],
    "dayCard": 995                      // AsilPOS'ta günün bankaya giden bütün kartı; gün açıkken null (§4.9)
  }
  ```
- **Ekler** (süt, şurup, ekstra shot) içeceğin satırından ayrı satırdır: `ALTERNATIF SÜT`, `SYRUP`, `EXTRA SHOT`;
  kimlik önce sitenin sabit kalemleri (`mnu-0082`, `mnu-0080`, `mnu-0081`), yoksa `extras` kategorisinde ada göre.
  Seçim fiyata göre değil **koda göre**: `milk` kodu `normal` değilse (laktozsuz süt 0 TL'dir ama alternatif
  süttür, ciro 0 satır), `syrup` kodu `none` değilse, ekstra shot adediyle. Satırın net cirosu ana ürün ve ekler
  arasında liste fiyatları oranında bölünür.
- `ikram` yalnız **kapanmış** POS adisyonlarından gelir (Z'nin `offRevenue`'uyla aynı kapsam; iptal edilen
  adisyonun ikramı tüketim değildir); ikram edilen içeceğin ekleri ayrı kayıttır, menü değeri satıştaki oranla
  bölünür. `ikram` menü değerlerinin toplamı `offRevenue`'a eşittir. Ödenmez kapanan adisyonun kalemleri
  (personel yemeği, patron hesabı) de buradadır; ayrı alan yoktur, `reason` "Ödenmez: " ile başlar
  (ör. `"Ödenmez: Personel yemeği"`); ödenmezin AsilPOS'ta bağlandığı kayıtlı kişinin (personel ya da müşteri)
  adı ve kimliği pakete girmez, yalnız türü (`personKind`, aşağıda). Zayi yazılan kalem (döküldü, yanlış
  hazırlandı, bozuk; ödeme ekranındaki "Zayi" ya da kalem sayfasındaki "Zayi yaz") de aynı listededir, `reason`
  "Zayi: " ile başlar (ör. `"Zayi: Döküldü"`);
  lafmaliyet bunları `waste_entries`'e `kind = 'zayi'` ile alabilir. Ön ekler `shared/comp.ts` `compReasonText`.
- `payments` yemek kartı ve platform kanallarını lafmaliyet'in komisyon anahtarlarıyla verir (`pluxee`,
  `multinet`, `edenred`, `setcard`, `metropol`, `yemeksepeti`, `trendyol`, `getir`, `migros`; kanalsız türde
  `null`, alan her zaman var). AsilPOS'ta kanal serbest metin değil bu listeden seçilir (`shared/labels.ts`
  `PAYMENT_CHANNELS`); Komisyon ekranı aylık kanal satışını buradan doldurabilir. Nakit türü (`kind = nakit`)
  yalnız `zField = cash`'e bağlanır, `cash`'e de yalnız nakit türü. Beklenen nakit de Z'nin nakit alanı da
  ödemeye dondurulan `zField`'dan sayılır: ödeme almış bir tür sonradan nakitten karta çevrilse de iki rakam
  ayrışmaz.

- Tutarlar TL (lafmaliyet'in para biçimi), iki ondalık. `lines` lafmaliyet'in planladığı
  `DailyProductSale` biçimiyle birebir (`date` gövdede, `productId` lafmaliyet'in `site_menu_id + slot`
  eşlemesinden bulunur, bulunamazsa `posMatchKey(posName)` ile `pos_mappings`).
- Kişisel veri: müşteri ve personel adı, AsilPOS kullanıcı ya da müşteri kimliği, telefon gitmez. Ödenmezde yalnız
  kişinin türü gider (`personKind`: personel, musteri, patron); kim olduğu gitmez (KVKK). Çalışan personelden ad
  gitmez; yalnız ladmin personel kimliği (`workedStaffRefs`, §4.8). Tahsilatta müşteri, vardiya sayımında sayan ve
devralan, indirimde indirimi yapan gitmez (§4.9). Tek istisna teslimin alıcısıdır: paranın kime verildiği yalnız adıyla
gider (`cashMoves[].recipient`, sahibin kararı 25 Kasım 2026; kimlik gitmez). Serbest metin nedenler en çok 200
  karakter, önekiyle birlikte (`ikram[].reason`'ın "Ödenmez: " ve "Zayi: " öneki dahil; `iptal[].reason`'ın "İade: "
  öneki dahil).
- lafmaliyet tarafı: gün `pos_day_reports` ve `pos_daily_sales`'e yazılır; neyin sayıldığına geçiş günü karar verir
  (§4.2). Ürün satışları aylık modele (B08), Kasa raporu ön doldurması, ikram ve ödeme kanalları geçiş gününden
  sonraki günlerde lafmaliyet partileriyle (B09-B11) okunur; ikram lafmaliyet'te `ikram[]` olarak saklanır, Zayi
  & ikram'a elle girilmez. Yanıtlar §4.2'de. 400, 409, 413 ve 422 kalıcıdır: AsilPOS tekrar denemez, kaydı giden
  kutusunda hata olarak gösterir (Yönetim › Genel bakış ve Site ve lafmaliyet; metin "Kendiliğinden yeniden denenmez" der),
  denetim kaydına alarm yazar ve patronun telefonuna bir kez bildirir (§4.11); düzeltilince Kasa › Geçmiş günler'de günün
  Z raporundaki "Gönder" ile yeniden gider.
- Aynı gün içinde `posName` tekildir (§3.1 satır anahtarı ve çakışma kuralı). lafmaliyet karşılığı:
  [RiosenBeq/lafmaliyet#34](https://github.com/RiosenBeq/lafmaliyet/pull/34).
- **Ortak örnek gövde:** `tests/fixtures/lafmaliyet-gun.golden.json` (iki boy, ek, ikram ve eki, karaoke, cari,
  kartla bahşiş ve tahsilat; 23 Kasım 2026'dan: adisyon indirimi, hazırlanmış ve hazırlanmamış iptal, kişili ödenmez,
  zayi, kalem iadesi ve ödeme iptali, yazarkasadan geçen ve geçmeyen ödeme, yeniden açılış, alınamayan banka gün
  sonu; kasa zinciriyle: beklenenli açılış ve nedeni, kategorili harcama, teslim (25 Kasım 2026'dan alıcısıyla:
  `"recipient": "Patron"`) ve giriş; 24 Kasım 2026'dan gün sonu
  tamlığıyla (§4.9): gün içinde elle alınmış önceki banka gün sonu, Pavo belgesi, nakit bahşiş, vardiya sayımı, föyde
  yazılan kart slipi ve gün sonu notu). `tests/lafmaliyet-gun.test.ts` AsilPOS'un ürettiği gövdenin bu dosyayla bayt bayt
  aynı olduğunu sabitler; lafmaliyet aynı dosyayı kendi ayrıştırıcısıyla okur (B07). Gövde bilerek değişirse
  `ASILPOS_GOLDEN=1 npx vitest run tests/lafmaliyet-gun.test.ts` ile yeniden üretilir ve lafmaliyet'teki kopya
  aynı PR serisinde güncellenir. İkinci örnek `tests/fixtures/lafmaliyet-gun-personel.golden.json` aynı gündür, üç
  kullanıcı lafmaliyet personeline bağlıyken: ilkinden tek farkı sondaki `workedStaffRefs` (§4.8); bağlantı yokken
  gövde ilk dosyayla bayt bayt aynı kalır (aynı test denetler). İmza vektörleri (`/api/pos/gun`, `/api/panel/pos/urunler`,
  `/api/panel/pos/modpos-gunler?sube=marina`, `/api/panel/pos/devir`, `/api/panel/pos/gider-kategorileri`, `/api/panel/pos/personel?sube=marina`)
  `tests/signature.test.ts`'te iki tarafta aynı.
- **Kabul günü:** `tests/fixtures/kabul-gunu-2026-11-22.json`, Marina 22.11.2026'nın AsilPOS günü (hesap sözleşmesinin
  örnek rakamları: liste 7.440,00, indirim 90,00, ikram 130,00, ödenmez 935,00, ciro 6.285,00, kart 5.030,00, nakit
  1.255,00, 26 fiş, KDV %10 matrah 5.713,64; tek harcama ₺800,00 "Diğer fatura dışı", fişsiz; sayılan ₺1.279,50, 23.11
  açılışı ₺1.279,50 bekler; Pavo'nun 22 belgesi: nakit 1.055,00 + kart 4.160,00 = Z − yazarkasadan geçmeyen, banka gün
  sonu tek batch ₺4.160,00). `tests/kabul-gunu.test.ts` günü kasada adisyonlarla kurar, gövdeyi
  dosyayla bayt bayt karşılaştırır ve her rakamı ayrıca denetler; lafmaliyet aynı adlı dosyayı okur. Bilerek değişirse
  `ASILPOS_KABUL=1 npx vitest run tests/kabul-gunu.test.ts` ile yeniden üretilir, lafmaliyet'teki kopya aynı PR
  serisinde güncellenir.

**Faz 2 alanları (23 Kasım 2026).** Hepsi isteğe bağlı ve eklemelidir (`version` 1 kalır): okumayan lafmaliyet atar
(`z.object`); lafmaliyet her yeni alanı bozuk gelse de günü reddetmeyecek biçimde okur (400 AsilPOS'ta kalıcıdır).
Saklı eski Z'de (ödenmez, zayi, yazarkasadan geçmeyen alanları yokken kapanmış gün) aynı alanlar ödemelerden ve
kalemlerden yeniden hesaplanır; gövde yine geçerlidir. Tutarlar TL, iki ondalık, 0 ya da büyük.

- `revision`: bu tarihin kaçıncı gönderimi, 1'den başlar: lafmaliyet'ten 200 almış (`sentAt` dolu) `gun:<tarih>`
  kaydı sayısı + 1. Saate bağlı değil; bekleyen kayıt yenisiyle değişince sıra artmaz. Gövde kurulurken yazılır
  (önizleme, altın gövde) ve gönderilirken yeniden (gönderimler sırayla gider, `sube` gibi): yanıtı beklenen gönderim
  (en çok 15 sn) sürerken aynı gün yeniden kuyruğa girerse yoldaki kayıt silinmez, 200 alırsa gönderilmiş sayılır ve
  sonraki gövde bir sonraki sırayı alır; gidemezse (yerine yenisi girdiyse ya da gün yeniden açıldıysa) atılır.
  Aynı sıra yalnız yanıtı yolda kaybolan (lafmaliyet'in aldığı ama AsilPOS'a 200'ü ulaşmayan) gönderimden sonra
  yeniden gidebilir; o zaman sonra gelen gövde yenisidir.
- `correction`: `{ kind: "reopen" | "recount", reason }`, yalnız düzeltmeyi taşıyan gövdede. `reopen`: kapanmış gün
  yeniden açıldı, `reason` açarken yazılan neden (`business_days.reopenReason`). `recount`: kapandıktan sonra
  kaydedilmiş kasa sayımı değiştirildi (yetkili onayıyla; ilk sayım düzeltme değil, aynı tutarla yeniden kaydetmek de
  değil: föyün notu ya da dökümü), `reason` "Kasa sayımı değiştirildi: ₺600,00 → ₺610,00"
  (`business_days.recountReason`, anı `recountedAt`). Yeniden açılış önceki sayım düzeltmesini siler. Düzeltme yalnız
  ondan (yeniden açılış ya da sayım anından) sonra kurulan ve lafmaliyet'in kabul ettiği İLK gövdeyle gider; sonraki
  gönderimler (Pavo'nun gün sonu sonucu, elle "Gönder", geçmiş günler) yeni `revision`dır ama düzeltme değildir ve
  alanı taşımaz. Yeni bir düzeltme (bir daha yeniden açılış ya da sayım) yine bir kez gider.
- `offDevice`: `{ card, cash }`, mali fişi yazarkasada kesilmeyen satış ödemeleri (bahşiş hariç; tanım
  `shared/order-calc.ts` `offDeviceTotals`, Z'deki "Yazarkasadan geçmeyen" ile aynı).
- `refunds[]`: `{ amount, zField, name, channel, reason, kind? }`, günün iptal edilen ödemeleri. `name` ödeme türünün
  adıdır (ör. "Kredi kartı"), kişi değil; `channel` `payments[].channel` ile aynı anahtarlar ya da `null`. Kalem iadesinde
  kalanı yeniden yazılan ödemenin yeniden yazılan kısmı düşülür (Raporlar › İadeler gibi, net). En çok 2000 satır.
  `kind: "tahsilat"` (KS38) yalnız aynı gün iptal edilen açık hesap tahsilatının satırındadır (siparişsiz, müşterili
  ödeme; aşağıda `collections[]`). Satış ödemesinin iptali (açık hesaba satış dahil) alansız gider: panel (0.105.11'den
  beri) alansız satırı ödeme iptali sayar; `"odeme"` bilerek gönderilmez, kafenin gövdesi önceki sürümle aynı baytta
  kalır. Panel `refunds`'u yalnız gösterir, hiçbir toplama katmaz.
- `iptal[]`: `{ posName, siteMenuId, slot, qty, listValue, prepared, reason, refund }`, günün kasa adisyonlarının
  (kapanmış, açık, iptal edilmiş; online hariç) iptal edilen kalemleri; içeceğin ekleri ayrı parça, satır anahtarıyla
  (`lines` ile aynı ad). `listValue` adet × birim fiyat. `prepared`: bar ya da mutfak başlamıştı (`startedAt`) ya da
  hazırdı (`readyAt`); "bara gönderildi" hazırlandı demek değil (sahibin kararı: kural karar verir). Hazırlanmış iptal
  lafmaliyet'te zayi tüketimidir. `refund: true` kalem iadesidir (`reason` "İade: " ile başlar; tutarı `refunds[]`'ta
  da var). En çok 2000 parça.
- `z.listValue`: liste değeri = satılan + ikram + ödenmez (servis ücreti dahil, zayi hariç). `z.ikramTotal`,
  `z.odenmezTotal`, `z.zayiTotal`: türüne göre liste değerleri; `ikramTotal + odenmezTotal + zayiTotal = offRevenue`,
  `zTotal = listValue − discounts − ikramTotal − odenmezTotal`.
- `z.vat[]`: `{ rate, base, vat }`, günün KDV dökümü (kapanmış kasa adisyonları, servis dahil; adisyon başına
  yuvarlanmış, oran başına toplam). lafmaliyet yeniden hesaplamaz; `Σ (base + vat) = zTotal`.
- `z.vat[].code` (KP-6b, kasa 0.58.0): vergi kodu. Yalnız şube profilinde vergi bölümü olan kasada (bugün Kenya: B %16,
  C %0 sıfır oranlı, A muaf) gider; orada döküm oran ve kod başınadır, aynı orandaki iki kod ayrı satırdır
  (`{ "rate": 0, "code": "A", … }` ve `{ "rate": 0, "code": "C", … }`). Kod kalemde satış anında dondurulur
  (`order_items.tax_code`, oran gibi); kodsuz eski kalem orandan çözülen kodla sayılır (o orandaki muaf olmayan ilk kod,
  yoksa o oranın muaf kodu; shared/vergi.ts `vergiKodu`). Oranı profilde hiç olmayan kalem (profilden önce açılmış %10'luk
  ürün) kodsuzdur: satırı Kenya gününde de yalnız oran başınadır, `code` yoktur (`{ "rate": 10, … }`); oranı tutmayan bir
  kod (varsayılan B %16) ona yazılmaz. Satırda başka alan gitmez (kasanın Z'sindeki muaf işareti `exempt` yalnız kasada
  kalır). **Yokken:** Türkiye kasasında (profil
  varsayılan ya da profilde vergi bölümü yok) alan hiç yoktur, döküm bugünkü gibi yalnız oran başınadır; panel kodsuz
  satırı oranın satırı olarak okur. Eski panel alanı yok sayar: Kenya gününde aynı oranın iki satırını (C ile A) oran başına
  toplarsa toplam yine `zTotal`'dir, yalnız ayrım kaybolur. Hesap sözleşmesi §6.
- `z.openedAt`, `z.closedAt`: günün açılış ve son kapanış anı (ISO). `z.okcZNo`: yazarkasanın mali Z'si, günün en son
  tamamlanan cihaz fişinden (metin; yoksa `null`). AsilPOS'un `zNo`'sundan ayrıdır. Cihaz Z numarasını sayı olarak
  verir (baştaki sıfır cihazda da yok). Pavo satış sonucunda Z numarası vermez: Marina'nın Pavo'lu gününde alan
  bugün `null`dır (Z numarası yalnız Z numarası dönen cihazda, ör. Token, dolar).
- `lines[].gross`: satırın liste değeri, indirimden önce (mutlu saat birim fiyata işlenmiştir, indirim sayılmaz);
  servis satırında servis ücreti. `Σ (gross − revenue) = z.discounts`. `lines[].isAddon`: birleşen satırda içeceğin
  seçeneğinden ayrılan ek parçası var (EXTRA SHOT, SYRUP, ALTERNATIF SÜT); satır anahtarı değişmez.
- `lines[].listPrices` (şube fiyatı, 24 Kasım 2026): `[{ price, qty }]`, satırın satılan parçalarının **dondurulan liste
  birim fiyatları** (TL) ve adetleri, fiyat sırasıyla. Ana parçada kalemin `basePrice`'ı (boyun satış anındaki liste
  fiyatı; seçenek, indirim, mutlu saat ve elle fiyat öncesi), ekte seçeneğin fiyatı. Fiyatın değiştiği gün birleşen satır
  iki fiyat taşır (eski fiyattan açılmış adisyonun kalemi eski fiyatıyla): lafmaliyet "Eski fiyattan satılanlar"ı ve
  fiyat değişikliğinin "Uygulandı" durumunu buradan okur; `revenue / qty` liste fiyatı değildir. En çok 20 fiyat (daha
  çoksa en çok satılan 20'si, eşitlikte ucuzu); hizmet satırında (servis ücreti, platform ücreti, karaoke odası: menü
  fiyatı değil) alan yok. Ad ve kişi yok. Mutlu saat yokken ana satırda `Σ price × qty = gross`. Eski lafmaliyet alanı
  okumaz (bilinmeyen alan atılır).
- `lines[].saleItemId`, `ikram[].saleItemId`, `iptal[].saleItemId` (POS-KİMLİK, 3 Aralık 2026; yalnız ekleme): Asil
  yönetim panelinin satış kalemi kimliği, metin (`"184"`; panelin menü ucunda `items[].id`, kasada panelden gelen ürünün
  `extId`'si). Panel ürünü önce bununla ve `slot`'la bulur (lafmaliyet docs/ASILPOS.md › POS-KİMLİK), ad değişse de
  satır "Eşleşmedi"ye düşmez. Yalnız panelden gelen ürünün (`extSource = 'panel'`) satırında; siteden gelen ve kasada
  açılan üründe kalem kasada bilinmez, alan **hiç yazılmaz** (null da değil; gövde büyümez). Kimlik paketin kurulduğu
  anda (gün kapanışı ya da "Gönder") ürünün o anki kaydından çözülür (`panelSaleItemIds`) ve giden kutusunda saklanır;
  gönderimde yeniden çözülmez (çevrimdışı bekleyen gün arada panele bağlanırsa o gün kimliksiz gider, panel adla bulur). Kurallar: (1) iki boylu üründe (kalem M ya da L satıldı) `slot` site bağı olmasa da
  yazılır; tek boylu bağsız üründe `slot` `null` kalır. (2) Ek parçasına (EXTRA SHOT, SYRUP, ALTERNATİF SÜT) ve hizmet
  satırına kimlik yazılmaz. (3) Kimlik ve bağsız satırın boyu satır anahtarına girmez (satır bölünmez, ad değişmez):
  aynı adla birleşen parçalar farklı kalemlerden (ya da kimliksiz parçayla) ya da farklı boylardan geliyorsa birleşen
  satıra kimlik yazılmaz, boyu `null` olur (ör. panelden gelen bağsız "Mocha" ile kasada açılmış "Mocha" aynı gün M
  satılırsa tek `MOCHA MEDIUM` satırı, kimliksiz ve boysuz; ikram ve iptal kaydı kendi kimliğini ve boyunu taşır). Eski lafmaliyet alanı okumaz (bilinmeyen alan atılır).
- `lines[].perakendeId` (16 Aralık 2026, KP-22b ve KP-20b'nin kasa payı; yalnız ekleme): panelin perakende ürün kimliği,
  **sayı** (`184`; panelde `perakende_urunler.id`). Kasada panelden gelen mağaza ürününün `extId`'sinden okunur (`r184` →
  184; shared/urun-kaynagi.ts `urunPerakendeKimligi`): `r` ve ardından sıfırla başlamayan rakamlar, en çok 2147483647
  (panelin tamsayısı). **Yalnız mağaza kasasında** (profilin mağaza ürün eki, `kasadaEkAcik('magazaUrun')`) ve yalnız
  kimliği bilinen satırda yazılır; kasada açılmış ürünün, kafe kaleminin, ek parçasının ve hizmetin satırında alan **hiç
  yoktur** (kafe kasasında hiç yazılmaz: gövde bayt bayt aynı, tests/lafmaliyet-gun.test.ts altın dosyası). Perakende
  satırı `saleItemId` taşımaz (mağaza kalemi kafe kaleminin kimlik alanını paylaşmaz). Kimlik `saleItemId` gibi paketin
  kurulduğu anda çözülür (`panelPerakendeIds`) ve giden kutusunda saklanır. Satır anahtarına girmez (satır bölünmez, ad
  değişmez): aynı adla birleşen parçalar farklı ürünlerden (ya da kimliksiz parçayla) geliyorsa birleşen satıra kimlik
  yazılmaz. Bu sürümde yalnız `lines[]`'te; `ikram[]` ve `iptal[]` taşımaz, barkod gönderilmez. Alanı bilmeyen panel atar
  (`lineSchema` `z.object`); satırı kataloğa bağlayan panel payı ayrı PR'dır (tests/gun-perakende-kimligi.test.ts).
- **Çeşit satırları** (22 Aralık 2026, kasa 0.91.0): fiş dili Türkçe olmayan mağazada (`cesitSatirda`,
  server/lib/profil-kapisi.ts) ürünün nitelik değerleri satışta kaleme dondurulur (`order_items.nitelik_ozeti`) ve satırın
  adına yazılır: `ad · değer · değer` (`DENEME TABAK · Mavi · 28 cm`; değerler paneldeki yazımıyla, çevrilmez). Bu kalemlerde
  `perakendeId` satır anahtarına girer: iki renk iki satır, her biri kendi kimliğiyle. Adı ve nitelikleri aynı iki ürün
  stok koduyla ayrılır (`… [DK-01]`; kodu yoksa `[r503]`). Karar günün satışına değil kataloğa bakar: adaşı olan ürün,
  adaşı o gün satılmasa ya da yalnız iptal veya ikram edilse de koduyla yazılır, bir ad günden güne iki ürünü göstermez
  (satıştan kalkmış ve kasada açılmış adaş da sayılır; kasada açılmış ürün adını korur). Kod, `perakendeId` gibi paketin
  kurulduğu anki katalogdan gelir: adaşı sonradan eklenen ürünün eski günü yeniden gönderilirse adı kodlanır, kimliği
  aynı kalır. Niteliksiz ürünün eski (`null`) ve yeni kalemleri aynı günde tek satırdır. Ad en çok 160 karakter (panelin
  sınırı; uzun adın sonundan kısalır, çeşit ve kod kalır) ve günde tekildir. `ikram[]`, `iptal[]` ve `discountLines[]`
  aynı adı, `iadeler.docs[].lines[]` de çeşidi taşır. Kafede, Türkçe mağazada ve bu sürümden önce satılmış kalemde sütun `null`'dur: ad, anahtar ve gövde bayt
  bayt eskisi gibi, kapanmış gün yeniden gönderilse de adları değişmez (tests/cesit-satirlari.test.ts).
- **Kasanın kendi listelerinde çeşit** (kasa 0.96.0; server/services/cesit-adi.ts, gün yüküyle ortak kural `cesitKodlari`):
  aynı mağazada Raporlar (Ürünler, Hazırlama, iptal, ikram, indirim), bunların CSV'leri, ara rapor ve gün sonunun "En çok
  satanlar"ı, patron paneli, Genel bakış, kapanan siparişlerin özeti ve AsilPOS Uzaktan'a giden günlük özet satırı aynı adla
  yazar; ad burada POS adı değil kalemin adıdır (`Deneme Tabak · Mavi [DT-01]`). Kalemin adı ürünün kısa adı
  varsa odur: kısa adı aynı iki ürün de stok koduyla ayrılır, yalnız biri satılsa da. Kapanan siparişlerin araması satırda
  yazan adla yapılır. Raporlar ve Uzaktan'da satırın anahtarı
  ürünün kimliğidir (`prod[]`'un ilk öğesi, değişmedi), gün sonunda satırın adı. Adet, ciro ve KDV değişmez: ayrılan
  satırların toplamı eski birleşik satırdır. Gün sonu kâğıdında ürün listesi yoktur. Eski dönem: Raporlar, CSV ve Uzaktan
  çeşidi dondurulmamış kalemi (0.91.0'dan önce satılmış) ürünün bugünkü nitelikleriyle yazar (Uzaktan'ın eski günleri
  güncellemeden sonraki ilk günlük taramada yenilenir, o ana dek eski adıyla görünür); kapanmış günün gün sonu ekranı kapandığı
  anda saklanan özettir, orada aynı adlı çeşitler birleşik kalır, gün yeniden açılıp kapanırsa ayrılır. Yalnız ad metni
  değişir: eski kasa yeni bulutla, yeni kasa eski bulutla çalışır. "En çok satanlar" yine en çok 15 satırdır. Kafede ve Türkçe
  mağazada katalog okunmaz, listeler bayt bayt aynıdır (tests/cesit-raporlari.test.ts).
- `ikram[].kind`: `"ikram" | "odenmez" | "zayi"` (eski kayıtta tür boşsa ikram); `reason`'ın ön eki ("Ödenmez: ",
  "Zayi: ") eski lafmaliyet için kalır. `ikram[].personKind`: yalnız ödenmezde, `"personel" | "musteri" | "patron"`
  (kayıtlı müşteri musteri; kullanıcı rolü patron ise patron, öteki kullanıcı personel), kişisiz ödenmezde ve
  ikram/zayide `null`. Kişinin adı ve kimliği gitmez.
- **"Deneme" ödenmezi** (nedeni "Deneme"): sahibin kararıyla ürün denemesidir. Tüketimdir, raporda kalır; ayrı
  işlem yoktur.

**Faz 3 alanları: kasa zinciri (23 Kasım 2026).** Yine isteğe bağlı ve eklemelidir; lafmaliyet bozuk geleni atar, günü
reddetmez.

- `z.expectedOpening`: açılışta beklenen nakit (TL), önceki gerçek günün devri (§4.6); bilinmiyorsa `null` (önceki gerçek
  gün yok, son kapanan gün eğitim günü ya da sayılmadı ve lafmaliyet bir devir söylemedi). `z.openingDiff`: açılış −
  beklenen (TL, **işaretli**: eksik açılış eksi), beklenen yoksa `null`. `z.openingReason`: farkın nedeni (en çok 200
  karakter); fark en az ₺1,00 ise zorunludur, altında isteğe bağlı, yoksa `null`. lafmaliyet bunları Kasa raporunun
  açılış notuna yazabilir ("Açılış önceki raporun devrinden X az/fazla").
- `z.openingCorrection` (2 Aralık 2026, KASA-24S): açılış nakdi gün içinde düzeltildiyse metin (en çok 200 karakter):
  "Açılış ₺1.500,00 yazılmıştı, ₺150,00 olarak düzeltildi". Yalnız düzeltilmiş günde gider; `z.openingCash`,
  `z.openingDiff` ve `z.openingReason` zaten düzeltilmiş değerle. Bugünkü panel alanı bilmez ve atar; panelde gösterimi
  ayrı panel işi (§4.6 "Açılış nakdi düzeltmesi").
- `cashMoves[]`: `{ id, kind, amount, description, at, categoryId, recipient? }`, günün kasa hareketleri yazıldığı sırayla (§4.7).
  **Hep gider**, hareketsiz günde `[]`: lafmaliyet "hareket yok"u "eski AsilPOS"tan ayırır. `id` hareketin ULID'i (26
  karakter Crockford base32, değişmez; aynı gün yeniden gönderilince aynı satırdır), `kind` `harcama` | `teslim` |
  `giris`, `amount` TL (0'dan büyük), `description` personelin yazdığı açıklama (en çok 200 karakter, boş olabilir;
  harcamada zorunlu), `at` yazıldığı an (ISO), `categoryId` harcamanın lafmaliyet gider kategorisi (`expense_categories.id`)
  ya da `null` (teslim ve girişte hep `null`). Hareketi yazan kişi gitmez (kullanıcı kimliği ve adı yok; açıklama serbest
  metindir, ekran kişi adı yazdırmaz). Tutarlılık: Σ harcama = `z.cashOut`, Σ teslim = `z.handedOver`, Σ giriş ≤ `z.cashIn`
  (`cashIn` nakit cari tahsilatını ve nakit bahşişi de sayar). Satır sınırı yoktur (bir günde birkaç hareket olur).
- `cashMoves[].recipient` (25 Kasım 2026, sahibin kararı: "teslim edilirken kime olduğu yazılsın, ladmin'e de
  gönderilsin"): teslimde paranın verildiği kişi ya da yer, metin (en çok 60 karakter: lafmaliyet'te satırın "Kime" alanı, `cash_outs.store`): kasadaki bir hesaba (patron,
  müdür) teslimde o hesabın teslim anındaki adı, "Banka" ya da personelin elle yazdığı ad. **Yalnız teslimde ve alıcı
  yazılmışsa** satırın sonunda gider; harcama ve girişte, alıcısız eski teslimde (bu sürümden önce yazılmış) alan hiç
  yoktur. AsilPOS'ta yeni teslim alıcısız kaydedilmez (400 `recipient_required`). Kullanıcı kimliği gitmez, yalnız ad.
  Okumayan lafmaliyet alanı atar (`z.object`), günü reddetmez. lafmaliyet#144'ten (25 Kasım 2026) alan okunur: AsilPOS
  teslim satırının "Kime"si (`cash_outs.store`, listede "Teslim · Patron") alıcı olur; Kime'si boş sahiplenilen ya da
  önceden yazılmış satır yeniden gönderimde dolar, panelde yazılmış Kime'ye dokunulmaz; gün görünümünde teslim kişi
  kişi.
- `companyCardExpenses[]` (6 Aralık 2026, sahibin isteği: "harcamaya kredi kartı da ekle, kasadaki şirket kartı yaz"):
  `{ id, amount, description, at, categoryId }`, şirket kartıyla ödenen harcamalar (`cash_movements.payment` =
  `sirket_karti`), alanları `cashMoves` satırınınkiyle aynı anlamda. Kasadan çıkmadıkları için **`cashMoves`'ta yoktur**
  ve `z.cashOut`'a, `z.expectedCash`'e, `z.cashDiff`'e girmez: Σ harcama = `z.cashOut` kuralı korunur. **Yalnız böyle
  harcama varken** gider (olmayan günün gövdesi bayt bayt aynı); ancak alan bir gün için panele bir kez gittiyse (200),
  o günün sonraki gövdelerinde liste boşalınca **`[]`** gider (0.77.1, panelin B-04'ü): panel alanı taşımayan gövdede
  günün kart kayıtlarına dokunmaz, `[]`'de hepsini kaldırır; günün tek kart harcaması silinince panelde de kalkar. İz
  `sync_state` `lafmaliyet.kartAlani`'nde (tarihler, en çok 400), izden önceki sürümün gönderdiği gün giden kutusunun
  gönderilmiş kaydından okunur; gövde kuyruktayken aynı günün alanlı gövdesi kabul edildiyse `[]` gönderim anında
  eklenir. Hiç kart harcaması gitmemiş günün gövdesi yine alansız. Ayrı üst alan bilerek seçildi: alanı bilmeyen panel onu
  atar (`z.object`), kart harcamasını nakit "Kasadan çıkanlar" satırı yapamaz; bu yüzden kasa ile panelin birleşme sırası
  paranın doğruluğunu etkilemez, yalnız panel önce birleşmezse aradaki günlerin kart harcamaları panele yazılmaz.
  Kategori listesi varken (panel bağlı) kasa kartla ödenen harcamada kategori ister (400 `category_required`); panel
  satırı Aylık harcamalar'a o kategoriyle, ödemesi "Kart" olarak yazar.
- `iadeler` (12 Aralık 2026, KP-17a; mağaza kasası, [kenya/iade-tasarim.md](kenya/iade-tasarim.md)): o gün yapılan,
  önceki iş günlerinin fişinden iade belgeleri. `{ count, total, cash, payments[{ name, zField, kind, channel, count,
  amount }], vat[{ rate, code?, base, vat }], docs[{ no, at, originalDate, originalZNo, reason, late, total, lines[{
  name, qty, amount, restock }] }] }`; tutarlar pozitif ve "düşülecek" (`docs` en çok 2000). **Ciro alanlarına girmez:**
  `z.*`, `lines[]`, `payments[]` ve `vat[]` iadeden etkilenmez, asıl günün gövdesi değişmez; net ciro
  `z.zTotal − iadeler.total` ([hesap-sozlesmesi.md](hesap-sozlesmesi.md) §5). Nakit iade çekmeceden çıkar:
  `z.expectedCash` onu düşer, `z.cashIn` onu içermez (`cash_in` "satış dışında giren" kalır), Kasa raporu metni onu
  "Önceki gün nakit iadesi" diye kasadan çıkanlar satırı yazar ve Z bloğundan sonra ayrı "Önceki gün iadeleri" bloğu
  (belge sayısı, toplam, yol başına, KDV dökümü, net ciro). **Yalnız iadesi olan günde** gider (kafe kasasının gövdesi
  bayt bayt aynı, tests/iade-kafe-sabit.test.ts). Kişi, alıcının adı ve telefonu gitmez. **Bayt bütçesi** (16 Aralık
  2026, panel B-03): panel 256 KB'tan büyük gövdeyi 413'le kalıcı reddeder; belge listesi yaklaşık 1.200 belgeden sonra
  bunu aşar. Gövde (kurulduğu anda) `GUN_GOVDE_BAYT`'ı (224 KB; gönderimde eklenen alanlara pay kalır) aşıyorsa `docs`
  **sondan** kısalır (en yeni belgeler gider; kalan liste en uzun sığan ön ektir, `iadeBelgeleriniSigdir`). `count`,
  `total`, `cash`, `payments` ve `vat` tam kalır; panel kısa listeyi kabul eder (liste `count`'tan kısaysa Σ belge ≤
  `total`, tamsa eşit). Belgelerden başkası bütçeyi aşıyorsa liste boşalır, blok kalır. Bütçe gövdenin bütünüdür:
  böyle bir günde kasada açılan ürünlerin listesi (`localProducts`, §4.13) gönderimde kalan yere göre kısalır
  (`truncated`; yer kalmazsa alan gitmez, panel önceki listeyi korur) (tests/gun-perakende-kimligi.test.ts). **Yokken:** alanı bilmeyen panel
  atar (`z.object`), günü reddetmez; ama panel beklenen nakdi gövdeden kendisi kurar (açılış + `z.cash` + `z.cashIn` −
  `z.cashOut` − `z.handedOver`; kasanın `z.expectedCash`'i ve `z.cashDiff`'i yalnız bilgi satırıdır), nakit iade bu alanların
  hiçbirinde olmadığından Kasa raporu formunda ve kayıtlı raporlu günün gün sonu e-postasında sayılan nakit, nakit iade
  kadar **eksik** (kasa açığı) görünür; Z dosyası yolu da aynı. Bu yüzden **günler arası iadeyi getiren kasa sürümü
  (0.58.0) panelin `iadeler` PR'ından sonra birleşir** (o PR Asil yönetim panelinin ana dalında): panel ev ve yaşam perakende şubesinde `iade` özelliğini varsayılan
  açık gönderir (özellik kataloğunda `durum: "sirada"` olsa da profile girer) ve kasada ayrıca kapı yoktur. O PR KES gününün
  panelde açılmasının da ön koşuludur. Panelin bloğu kabulü ve
  gösterimi (Kasa raporu, Satışlar, beklenen nakitten `iadeler.cash`), Kasa raporu metninin "Önceki gün iadeleri"
  bloğunun aynası ayrı PR'dır.

**Personel alanı (24 Kasım 2026; §4.8).** İsteğe bağlı ve eklemeli; lafmaliyet bozuk geleni atar, günü reddetmez.

- `workedStaffRefs`: `string[]`, o gün çalışanların lafmaliyet personel kimlikleri (`"s:<staff.id>"`, bordro satırı),
  tekil, sayı sırasıyla (`s:7` `s:12`'den önce). **Yalnız en az bir AsilPOS kullanıcısı lafmaliyet personeline bağlıyken
  gider**; yoksa alan hiç yoktur ("bilinmiyor": eski gövde bayt bayt aynı). `[]`: bağlı kişi var ama o gün bağlı
  kişilerden kimse çalışmadı. Gövdenin sonundadır. Ad, saat ya da AsilPOS kullanıcı kimliği gitmez; yalnız o gün var
  olup olmadığı. Liste gönderim anında çözülür (`sube` gibi): gün kapandıktan sonra kurulan bağlantı ve "Bugün
  çalışanlar" düzeltmesi sonraki gönderimde gider.

### 4.1 Ürün maliyetleri (lafmaliyet → AsilPOS)

```
GET {LAFMALIYET_URL}/api/panel/pos/urunler?[sube=<şube>&]v=2     (imzalı, aynı anahtar; şube belliyse sorguda, §4c)
{ "version": 1, "now": "…", "items": [
  { "siteMenuId": "mnu-0003", "slot": "M", "name": "Latte", "size": "M", "costMinor": 4210, "active": true, "id": "12" },
  { "id": "184", "slot": "M", "name": "Vişneli Soda", "size": "Tek", "costMinor": 1840, "active": true },
  { "id": "201", "slot": "L", "name": "Buzlu Ihlamur", "size": "L", "costMinor": 2650, "active": true }
] }
```

**Konuşulan seviye (`v`, 27 Aralık 2026).** Kasa sorguda `v=2` der: "`siteMenuId`'siz satırı `id` ile okurum". Kurulu eski kasa
böyle tek bir satırda listenin tamamını reddeder; bu yüzden panel yeni satırları **yalnız `v` 2 ve üstüyse** gönderir. `v`
yoksa ya da okunamıyorsa seviye 1'dir ve gövde bayt bayt eskisidir; bilinmeyen seviye 400 değildir. Yanıtın `version`'ı
iki seviyede de 1 kalır. Sorgu imzaya girer (vektör `tests/signature.test.ts`'te, panelin testinde aynısı). Eski panel
yalnız `sube`'yi okur, `v` sorgusu onu etkilemez.

- **Siteye bağlı satır** (`siteMenuId` dolu): bugünkü satır, listenin başında; `id`'si okunmaz.
- **Siteye bağlı olmayan satır** (`siteMenuId` alanı yok): `id` panelin satış kalemi kimliğidir (menü ucunun `items[].id`'si,
  kasada `products.ext_id`), `slot` satırın **kendi boyu**: `L` → `L`, `M` ve tek boy → `M`. Panelde yalnız L boyu olan ürün
  `L` gelir (gün sonunun kuralı; menü ucu onu tek fiyat olarak M'ye taşır). `costMinor` ötekiyle aynı.
- Panel yeni satırları yalnız para birimi ana birim olan kafe şubesine gönderir: reçete maliyeti Türk lirasıdır, yurt dışı
  şubesinde aynı kimlik numarası kendi parası gibi görünürdü. Kapı paneldedir, kasa profiline bakmaz (`PROFIL_SEVIYESI`
  değişmedi).

`costMinor`: reçeteden birim maliyet, kuruş, KDV hariç. AsilPOS bunu yalnız `rapor.maliyet` yetkisi olanlara
gösterir (patron panelinde ve Raporlar › Ürünler'de brüt kâr, Yönetim › Ürünler'de marj). Başka alan gitmez.
Kâr ve marj **KDV hariç** fiyattan hesaplanır (`shared/money.ts` `netOfKdv`, `netMarginPct`): Yönetim › Ürünler'deki
"KDV hariç marj" M / tek boy fiyatından (maliyet M'nin; iki boylu üründe "(M)"). Raporlar'ın brüt kârı eklerin
(şurup `mnu-0080`, ekstra shot `mnu-0081`, alternatif süt `mnu-0082`) reçete maliyetini de sayar: gün sonunun kuralıyla
(`addonsOf`, `addonSiteIds`), ekin M maliyeti × kalem adedi × ek adedi, ana ürünün satırına; maliyeti bilinmeyen ek 0
sayılır ve satır "maliyet eksik" işaretlenir (`costPartial`, tabloda `*`).
Maliyetin son çekim tarihi ve çekim hatası da yalnız bu yetkiye gider: `GET /api/sync/status` (Site ve lafmaliyet, Genel
bakış, menü sayacı; giriş yapan herkes okur) `costsAt` ve `costsError`'u başkasına göndermez, Site ve lafmaliyet'teki
maliyet bölümü ve "Maliyetleri çek" (`senkron.yonet` **ve** `rapor.maliyet`) yalnız ona görünür.

- **Doğrulama:** gövdenin dışı katıdır (200, `version: 1`, `items` en çok 10.000 satırlık dizi), satırlar **tek tek** okunur
  (`server/sync/maliyetler.ts` `maliyetSatiri`): `slot` `M`/`L`, `costMinor` ≥ 0 ve `siteMenuId` (1-64 harf) ya da, o yoksa,
  geçerli `id`. Bozuk satır yalnız kendi maliyetini kaybeder; günlüğe yalnız sayısı yazılır, "Maliyetleri çek"in yanıtında
  `atlanan` olur (`{ "count": 5, "known": 4, "atlanan": 1 }`; atlanan yoksa alan yok). Dolu listede **hiç** geçerli satır
  yoksa biçim değişmiş demektir: bozuk gövde sayılır. Bozuk gövdede ya da HTTP hatasında önceki maliyetler (iki türü de)
  olduğu gibi kalır, istek 502 `lafmaliyet_costs` döner ve hata Yönetim › Site ve lafmaliyet'te görünür.
- **0 = bilinmiyor:** reçetesi olmayan ürün 0 gelir; saklanmaz, kâr "maliyet yok" görünür. Tek istisna: Orta'sı 0, Büyük'ünün
  maliyeti belli panel ürününün Orta'sı `panel`'de 0 durur; boysuz satışı Büyük'ün maliyetini almaz, "maliyet yok" kalır.
- **Saklama ve eşleme:** `sync_state` › `lafmaliyet.costs`: `map` (`<siteMenuId>:<M|L>`, eskisi gibi) ve yanında `panel`
  (`<id>:<M|L>`; başarılı her çekim yazar, boşsa `{}`). Satılan kalemin maliyetini tek işlev bulur (`birimMaliyet`): siteye
  bağlı ürün yalnız `map`'ten (panel kimliğine düşmez); siteye bağlı olmayan panel ürünü `panel`'den satılan boyuyla, tek
  boyda (`TEK`) M, listede M satırı hiç yoksa L; kasada açılmış ürün ve mağaza ürünü (`r<numara>`) bilinmez. Ekler yalnız `map`'ten.
- **`products.cost` önbellektir:** tek boy ve M maliyeti siteye bağlı ürünün alanına gösterim için yazılır; haritada olmayan site
  ürünününki boşalır (eski rakam kalmasın). Siteye bağlı olmayan panel ürününe **yazılmaz**, ürün listesi kurulurken
  `panel`'den bulunur: önceki sürüm bu sütunu yalnız siteye bağlı üründe tazeler, dönüşte eski rakam kalırdı. Hesabın
  sahibi lafmaliyet'tir.
- **Geçmiş satışlar:** kasada dondurulmuş maliyet yoktur, Raporlar her dönemi son çekilen maliyetle hesaplar (siteye bağlı
  üründe de böyle). İlk çekimden sonra bu ürünlerin geçmiş satırları da "maliyet yok"tan rakama döner; satış, fiş ve gün
  sonu değişmez. Bilinen iki sınır: panelde yalnız Büyük'ü olan ürüne sonradan Orta eklenirse eski boysuz satışları Orta'nın
  maliyetiyle görünür (kasa satışta boyu yazmamıştır); panel ürünü sonradan, kasada zaten satılan bir site ürününe bağlanırsa
  menüden kalkan panel ürününün eski satışları yeniden "maliyet yok" olur.
- **Sürüm uyumu:** önceki sürüm (GERİ1 dönüşü) yalnız `map`'i okur, `v` göndermez ve eski listeyi alır; ilk çekimi `panel`'i
  düşürür. Yeniden yükselince ilk çekime dek bu ürünler "maliyet yok". Göç yok.
- **Şube değişince** (§4c) `panel` boşalır, sonraki çekime dek bilinmez: satış kalemi kimlikleri şubelerde ortaktır, para
  birimi olmayabilir.
- **Sıklık:** her gün sonunda (kasadan ya da otomatik gün sonu) maliyetler o iş gününde (05:00 kuralı) çekilmediyse
  bir kez çekilir; kapanış saati bir öncekinden erken olsa da her gün yenilenir. Ayrıca Yönetim › Site ve lafmaliyet ›
  "Maliyetleri çek". Hata gün sonunu bozmaz, sonraki gün sonu yeniden dener. Son çekim 7 günden eskiyse Raporlar ›
  Ürünler ve patron paneli "Maliyetler N gün önce alındı" der; bu satır ve tarihi yalnız `rapor.maliyet` yetkisine
  gider, personel maliyetin varlığını da görmez.
- **Geçiş günü bu uçta yoktur:** AsilPOS onu yalnız gün sonu yanıtından öğrenir (§4.2; tek kaynak). Bu uç kurulum
  modunda da çalışır: yazmayan imzalı GET olduğu için anahtarı ve saati sınamanın yoludur.

### 4.2 Yanıt ve geçiş günü

AsilPOS'a geçiş gününün **sahibi lafmaliyet'tir** (Ayarlar › AsilPOS (kasa) › AsilPOS'a geçiş günü). AsilPOS kendi
tarihini tutmaz, bütün gerçek günleri gönderir; neyin hesaplara girdiğine lafmaliyet karar verir ve yanıtta söyler:
geçiş gününden önceki (ya da geçiş günü seçilmemişken gelen) gün **deneme** olarak saklanır, hiçbir hesaba girmez.

| Yanıt | Gövde | AsilPOS |
| --- | --- | --- |
| 200 | `{ ok, date, lines, matched, unmatched[], counted, switchDay, nextOpening, staff }` | Gönderildi, ancak gövde `ok: true` ve gönderilen `date` ise (değilse adres lafmaliyet değil: yeniden denenir, gün işaretlenmez). `counted`, `switchDay`, `matched`, `unmatched` (en çok 50 ad), `lines`, `nextOpening`, `staff` giden kutusu satırında (`outbox.response`) ve `lafmaliyet.push` durumunda (`lastAnswer`) saklanır; gün `business_days.exportedAt` ile işaretlenir (paket günün son kapanışından sonra hazırlandıysa) |
| 400 | `{ error: "invalid", field }` | Kalıcı: tekrar denenmez, alan `lastError`'da ("Kendiliğinden yeniden denenmez; AsilPOS'u ve lafmaliyet'i güncelleyip Kasa › Geçmiş günler › Z › Gönder ile yeniden gönderin") |
| 401 | `{ error: "unauthorized" }` | Yeniden denenir (sonraki günler sıra bekler, aşağıda "Gün sırası"); ipucu: "LAFMALIYET_SYNC_SECRET paneldeki ASILPOS_SYNC_SECRET (eski adıyla LAFPOS_SYNC_SECRET) ile aynı mı, kasa bilgisayarının saati doğru mu (±5 dk)" |
| 409 | `{ error: "wrong_branch", sube, expected }` | Kasanın şubesi (`sube`) lafmaliyet'in bu anahtarla beklediği şube (`expected`, bugün marina) değil; Yönetim › Ayarlar ve yedek › Şube kimliği ya da ladmin'deki şube anahtarı düzeltilir. Park edilmez: günde bir kendiliğinden, kasanın şubesi ya da lafmaliyet anahtarı değişince hemen yeniden denenir (§4c). Şube gönderirken güncel ayardan yazılır |
| 409 | `{ error: "z_conflict", date, zNo }` | Kalıcı; `lastError` "lafmaliyet'te bu güne Z 127 kayıtlı, gönderilen Z 128. Kendiliğinden yeniden denenmez: lafmaliyet Ayarlar › AsilPOS (kasa)'da günün kaydı silinince Kasa › Geçmiş günler › Z › Gönder ile yeniden gönderin" der |
| 413 | `{ error: "too_large" }` | Kalıcı (gövde 256 KB'tan büyük) |
| 422 | (lafmaliyet bugün göndermez) | Kalıcı |
| 503 | `{ error: "not_configured" }` | Yeniden denenir. Panel bu kasayı daha önce hiç kabul etmediyse "lafmaliyet'te ASILPOS_SYNC_SECRET (eski adıyla LAFPOS_SYNC_SECRET) tanımlı değil"; daha önce kabul ettiyse iki olasılık birlikte: "Asil yönetim paneli şu an yanıt veremiyor ya da bu kasanın anahtarı panelden kaldırıldı; …" (§4.2a "Söylenenler"). Gövdesi başka olan 503 (bakım, barındırma), 502 ve 504: "şu an yanıt vermiyor; bekleyen kayıtlar kasada durur, panel açılınca kendiliğinden gider" |
| 404, 405 | — | Yeniden denenir; adres yanlış ("adreste lafmaliyet yok") |
| 3xx | — | İzlenmez, yeniden denenir; adres yönlendiriyor (http, www ya da sonda yol): adres yönlendirmesiz yazılır |
| 500 | `{ error: "server_error" }` | Yeniden denenir; metin öbür 5xx'inki |

- `nextOpening` (23 Kasım 2026): `{ amount, source }` ya da `null`, ertesi günün beklenen açılışı (TL; kasa zinciri
  §4.6). `source: "kasa_raporu"`: lafmaliyet'te bu günün (tarih, şube) Kasa raporu var, `amount` = sayılan − teslim;
  `source: "lafpos"` (yeni panel `"asilpos"` da gönderebilir, kasa ikisini okur): rapor yok, gövdenin `z.countedCash`'i; `null`: gün sayılmadı. Eski lafmaliyet göndermez; bozuksa
  yazılmaz. Kasa rakamlarını görmeyen kullanıcıya (kör kasiyer) bağlantı durumunda ve "Gönder"in yanıtında gitmez.
- `staff` (24 Kasım 2026): `{ counted: string[], unknown: string[], otherBranch: string[] }`, yalnız gövde
  `workedStaffRefs` taşıdıysa: lafmaliyet'in o gün saydığı, bulamadığı (ladmin'de silinmiş ya da yeniden açılmış kayıt)
  ve başka şubenin kaydı olan personel kimlikleri (§4.8). Eski lafmaliyet göndermez; bozuksa yazılmaz (gün yine
  gönderilmiş sayılır). Yalnız personel ya da bağlantı yöneticisine (`personel.yonet`, `senkron.yonet`) gider: bağlantı
  durumunda `staffIssues` bulunamayan ve başka şubenin kimliklerini bu kasadaki adıyla verir, Yönetim › Entegrasyon
  "lafmaliyet N personelin gününü saydı; …" satırını yazar.
- `counted`: gün geçiş gününden önce değilse `true`. `switchDay`: lafmaliyet'teki geçiş günü (`null`: seçilmedi, kasa
  ModPOS). Eski lafmaliyet bu alanları göndermez: yoksa ya da bozuksa yazılmaz, AsilPOS "geçiş günü bilinmiyor" der.
- Yönetim › Site ve lafmaliyet son gönderilen günü yazar: "lafmaliyet 3 Kasım gününü saymıyor (geçiş günü 10 Kasım): deneme
  olarak saklandı" ya da "12 Kasım lafmaliyet'te sayılıyor"; eşleşmeyen satır varsa "lafmaliyet'te eşleşmeyen N ürün"
  ve adları (lafmaliyet Ayarlar › AsilPOS (kasa) › Bağla ya da Ürünler › Site menüsü; kayıtlı günler yeniden
  gönderilmeden bağlanır). N = `lines - matched` (lafmaliyet en çok 50 ad gönderir; ikisi yoksa gelen adların sayısı).
  Şube profilinin para birimi varsayılanınkinden başkaysa (Kenya) panel o şubenin satırlarını ürüne bağlamaz ve orada
  Bağla yoktur: satır sakin bilgidir, "Asil yönetim panelinde ürüne bağlanmayan N ürün" ve "Bu şubede ürün bağlama yok:
  satırlar panelin ürünlerine bağlanmaz, gün yine sayılır" der (20 Aralık 2026; `src/lib/lafmaliyet.ts` `unmatchedLine`).
  Profili gelmeyen ve Türk lirası kasada metin aynı.
- Giden kutusu sayıları: `pending` gönderilmemiş bütün günler, `failing` bunlardan denenip gidemeyenler (hata ya da
  kalıcı ret). Genel bakış'ın alarmı ve menü sayacı yalnız `failing`'i sayar; "Geçmiş günleri gönder"le kuyruğa yeni
  giren gün hata değildir, "N gün sırada" görünür (dakikada 20 gün gider).
- **"Gönder"** (Kasa › Geçmiş günler › Z, `POST /api/sync/lafmaliyet/gun/:dayId/push`, `kasa.gun` ya da
  `senkron.yonet`): sonuç günün kendi giden kutusu kaydından (`dedupeKey = gun:<tarih>`) okunur; o gün gitmediyse
  502 `lafmaliyet_push` (başka bir günün gitmesi başarı sayılmaz). Kuyrukta bekleyen öbür günleri ne bekler ne dener;
  süren bir gönderim varsa yalnız yoldaki isteğin bitmesini bekler. Yanıtta `answer` (yukarıdaki alanlar) döner. Hata yeniden denenecekse metin
  "Giden kutusunda bekliyor, sonra tekrar denenecek" der; kalıcı retteyse demez (ne yapılacağını `lastError` söyler).
  Panelin yanıt veremediği metinlerde de demez: kaydın bekleyip kendiliğinden gideceği cümlenin içindedir.
- **Gün sırası (28 Aralık 2026, `sendDue`):** panel açılışı önceki günün sayımıyla karşılaştırır (§4.6), bu yüzden panele hiç
  gitmemiş günler iş günü sırasıyla gider. Kural üç cümledir:
  1. **Panel, beklemenin başından beri iyi yanıt vermediyse** turda yalnız bekleyen en eski gün sorulur; o düşerse öbürleri
     onun sonraki denemesini bekler (panele istek gitmez, `attempts` ve `lastError` değişmez, Genel bakış'ta hata değil
     "sırada"). Bekleyen gün sayısı kesintideki isteği artırmaz.
  2. **Panel yanıt verince** günler en eskiden başlayarak aynı turda art arda gider. Gün kuyruğa girdikten sonra gelen ilk iyi
     yanıttan **yarım saat** sonra (`SIRA_BEKLEME_MS`), panel ayaktayken hâlâ düşen gün geçilir ve bir daha kimseyi tutmaz.
  3. **Elle gönderilen gün** ("Gönder", "Geçmiş günleri gönder") hemen ve tek başına gider, ne beklerse beklesin. İşaret
     kaydındır, günün değil: ilk denemesi düşerse o kayıt da sıraya girer.
  - Yarım saat her günde bir kez sayılır, yeni bir dönüş onu baştan başlatmaz. Bir yayını, yeniden başlayan sunucuyu ve soğuk
    veritabanını geçirir; panel yalnız eski günde düşüyorsa bugünün gün sonu (ve e-postası) en çok bu kadar gecikir. Bu sürede
    düşen günün beklemesi de yarım saati geçmez.
  - Panelin iyi yanıtı hiç görünmüyorsa (bağlantı sorusu da düşüyor) en eski gün altı saat bekledikten sonra, onun düşmesinden
    15 dakika sonra bir kez daha o, yine düşerse arkadaki bir gün de sorulur (`YOKLAMA_MS`; günde en çok bir). Bu arada panel yanıt verirse yoklama
    düşer, sıra bozulmaz. Yoklanan gün kabul edilirse eski gün geçilir, kalanlar aynı turda gider (`yokla` izi).
  - Panel yeniden dönünce (§4.2a) geçilmiş günler de o turda gün sırasında sorulur ama kimseyi tutmaz. Kabul edilen gün,
    geçilmişlere ve bekleyen düzeltmelere aynı turda bir deneme daha verir (son denemesinin üstünden yarım saat geçmişse).
  - **Sıraya girmeyenler ve kimseyi tutmayanlar:** kalıcı ret (400, 409 `z_conflict`, 413, 422), `wrong_branch`, para birimi
    beklemesi, 429 (`Retry-After` panelin kendi cevabıdır), Pavo'nun gün sonunu bekleyen ilk gövde. Panele bir kez gitmiş
    günün yeni gövdesi (düzeltme, yeniden açılan gün, yeniden sayım) de öyle: kendi kuralları aynen.
  - **İz kaydın kendisindedir** (gönderilmemiş kaydın `response` alanı): `parked` (`sira` sırasını bekliyor, `gecildi`), `elle`,
    `denendi` (son deneme), `iyi` (ilk iyi yanıt), `donus` (kaç dönüşte öne alındı). Kasa kapanıp açılınca da durur. Şema
    değişmez; önceki sürüme dönen kasa bu alanları tanımaz, günleri kendi eski düzeniyle gönderir.
  - Kesinti yaşamamış kasada istekler, sayıları ve sıraları aynıdır (`tests/panel-normal-gun.test.ts`: değişiklikten önce
    yazılan döküm). Uzun kesintide istek sayısı önceki sürümünkini geçmez (`tests/panel-gun-sirasi.test.ts`); sık düşüp kalkan
    panelde dönüşlerin denemesi yüzünden bir gün birkaç kez fazla sorulabilir (gün en çok üç dönüşte öne alınır). Rastgele 200
    kesintide gün sonu istekleri toplamda yaklaşık %12 azaldı, 37'sinde biraz arttı (arkadaki günün yoklamasından önceki ölçüm).

### 4.2a Panel yanıt veremeyince (28 Aralık 2026)

27 Aralık'ta panelin veritabanı yaklaşık bir gün bağlantı kabul etmedi. Kasa hiçbir kaydı kaybetmedi ama panel açılınca gün
sonları kendi artan beklemelerinin dolmasını (4 saat 16 dakikaya kadar), mal girişleri ve stok bildirimleri bir saati bekledi.

- **Dönüş yeni istek atmadan anlaşılır** (`server/lib/panel-durumu.ts`): panele giden her imzalı isteğin sonucu izlenir
  (bağlantı sorusu, menü, stok belgeleri, …). Bir dakikadan uzun süredir düşen bir uç 200 ya da 304 verince panel dönmüştür;
  kasa açıldıktan sonraki ilk iyi yanıt da dönüştür (kasa kesinti sırasında kapanıp açılmış olabilir). Gün sonu ucunun kendi
  yanıtı dönüş değildir: günlerin sırasını kendi turu yürütür (§4.2). 400, 409, 413, 422, 429, `currency_not_ready` ve `no_storage` panelin kendi cevabıdır: ne kesinti ne dönüş.
- **Dönünce** panelin yanıt verememesi yüzünden bekleyen kayıtlar (gün sonu, mal girişi §4.14, stok bildirimleri ve denemenin
  devri §4l) beklemelerinin dolmasını beklemeden **bir kez** gönderilir: internet dönüşünün yolu (`catch-up.ts` `catchUp`,
  kapsam `panel`; siteye ve Uzaktan'a istek yok), iki eşitleme arası en az 5 dakika. Bekleyen kayıt yoksa istek de yok.
  Dönüş bellekte tutulmaz, kaydın sonraki deneme anına yazılır: süren bir gönderimin içinde gelse de unutulmaz.
  10 dakikalık bağlantı sorusu aynı kalır: kesinti bitince bekleyenler en geç bir sonraki sorunun yanıtıyla gider (az önce bir
  eşitleme olduysa en çok 5 dakika sonra).
- **Kendi beklemesi sürenler:** kalıcı ret, `wrong_branch`, para birimi, 429 (`Retry-After`), eski panelin tanımadığı uç (404).
- **Döngü yok:** dönüş uç uç sayılır. Bağlantı sorusu yanıt alırken teslim ucu düşüyorsa soru hiç düşmemiştir, dönüş yoktur;
  kayıtlar kendi artan beklemesiyle denenir. Bir düşüp bir kalkan panelde kayıt her kalkışta öne alınmaz: gün ilk üç
  dönüşte, mal girişi ve stok bildirimi ilk dönüşte; sonrakilerde yalnız panel, kaydın en uzun beklemesi kadar sustuysa (gün
  sonunda 4 saat 16 dakika, ötekilerde bir saat).
- **Belge listesinin saatlik beklemesi değişmedi** (§4l, §5): 401, 404, 409 ve 503'ten sonra liste yine saatte bir çekilir.
- **Söylenenler:** 5xx ve zaman aşımı "Asil yönetim paneli şu an yanıt vermiyor" / "zamanında yanıt vermedi" der ve kaydın
  kasada durup kendiliğinden gideceğini söyler (gün sonu, mal girişi, stok bildirimleri). Okumalarda (maliyetler, devir, gider
  kategorileri, malzeme listesi, personel, AsilPOS öncesi günler, stok belgesi listesi) bekleyen kayıt yoktur: "birkaç dakika
  sonra yeniden deneyin". Menüde "kasa son menüyle sürüyor, panel açılınca menü yeniden alınacak". Bir panel sürümü veritabanı kapalıyken de `503 not_configured` diyordu: kasa bu koda "anahtar
  tanımlı değil" demeden önce panelin onu daha önce kabul edip etmediğine bakar (`panelKasayiTanidi`: bu süreçte iyi yanıt
  ya da 200 almış bir gün). Ettiyse iki olasılık tek cümlede: "şu an yanıt veremiyor ya da bu kasanın anahtarı panelden
  kaldırıldı". Etmediyse metin aynı kalır (kurulum eksik).
- **Genel bakış** bekleyen mal girişlerini "İnternet" satırının sayısında gösterir (`pendingCounts` `mal`); panelin
  reddettikleri (`malRed`) kendiliğinden gitmediği için toplama girmez, "Dikkat"te Yönetim › Mal girişi'ne bağlanır (§4.14).
- **Patronun telefonu:** §4.11 "Uzun süre gidemeyen gün".
- **Testler:** `tests/panel-kesintisi.test.ts`, `tests/panel-gun-sirasi.test.ts` (sıra ve istek sayıları),
  `tests/panel-bekleyen-haberi.test.ts`, `tests/panel-yanit-metni.test.ts`
  (sahte panel `tests/sahte-kesinti.ts`: 503 iki biçimi, 500, 502, 401, zaman aşımı, bağlantı reddi; saat testte ilerletilir).

### 4.3 Deneme (kurulum) modu: eğitim günleri gitmez

Kurulum verisi deneme (kurulum) modunda başlar (`demoMode: true`, örnek PIN'ler; `okcProvider: 'simulator'`, eğitim
yazarkasası); kasa her ekranda "Deneme modu: yapılan satışlar gerçek sayılmaz" şeridini gösterir (bootstrap
`integrations.deneme`). `demoMode` açıkken **ya da** yazarkasa simülatördeyken:

- Gün sonu **eğitim günü** olarak işaretlenir (`business_days.trainingDay = true`, gün sonunda yazılır). Eğitim günü
  lafmaliyet'e **hiç** gitmez, kurulum modu sonradan kapansa da: gün sonu ve yeniden sayım kuyruğa koymaz, "Geçmiş
  günleri gönder" onu atlar (yanıtta `training`: atlanan eğitim günü sayısı), "Gönder" 409 `training_day` döner
  ("Bu gün kurulum modunda kapandı (eğitim günü); lafmaliyet'e gönderilmez"). Kasa › Geçmiş günler › Z'de "Gönder"
  görünmez, kart nedenini yazar.
- Kurulum modu açıkken "Gönder" ve "Geçmiş günleri gönder" 409 `training_mode` döner ("Kurulum modunda lafmaliyet'e
  gün gönderilmez").
- Bu işaretten önce kapanan gün (`trainingDay` boş) de gitmez: AsilPOS o zaman canlıda değildi, o günler eğitimdi.
  lafmaliyet'e yalnız kurulum modu dışında kapanan gün (`trainingDay = false`) gider. Gün yeniden açılınca işaret
  silinir, yeniden kapanışta yeniden yazılır.

Böylece eğitim günleri lafmaliyet'e düşmez. Deneme bitince patron Yönetim › Ayarlar ve yedek › Deneme modu ›
**Denemeyi bitir, gerçek kullanıma başla** der (`POST /api/admin/deneme/bitir`, yalnız patron, kendi PIN'iyle;
`server/services/deneme.ts`): önce yedek (`backups/lafpos-deneme-oncesi-<an>.db`), sonra tek işlemde bütün deneme
hareketleri (adisyon, ödeme, fiş, gün, kasa hareketi, rezervasyon, platform siparişi, müşteri, denetim kaydı,
lafmaliyet'e bekleyen kayıt) silinir; kurulum kalır. `demoMode` kapanır, simülatör `kapali` olur, patronun örnek PIN'i
değişir, örnek PIN'li öbür hesaplar kapanır, `liveSince` yazılır ve denetime `deneme.bitir` düşer. Açık gün varken
409 `day_open`, deneme dışında kapanmış gün (`trainingDay = false`) varken 409 `real_days`; ikinci kez yalnız
`already: true` döner, hiçbir şey silinmez. Ayrıntı `docs/05-KASA-BILGISAYARI.md` §2 "İlk açılış". Veri klasörünü
silmek çözüm değildir: kurulumu (personel, masalar, ödeme türleri) de siler ve boş veritabanı yeniden deneme modunda
başlar.

**Mağazanın sayımı ve stoğu korunur (0.105.1):** mağaza stoğu açıkken (§4k) ya da kasaya panelden stok belgesi
uygulanmışken (`stock_docs_applied` boş değil; stok sonradan kapatılsa da) deneme yalnız aşağıdaki iki uçla biter. Eski yol
(`POST /api/admin/deneme/bitir`, "Geçişi tamamla" dahil) o kasada 409 `sayfa_eski` döner: yedek alınmaz, hiçbir şey
silinmez. Denetim yedekten önce ve silmeyle aynı işlemde yapılır, açık gün denetiminden önce gelir. `GET
/api/admin/deneme` orada şunları taşır (kafede ve stok tutmayan mağazada alanlar yok, bitirme ve pencere yukarıdaki gibi):

| Alan | Anlamı |
|---|---|
| `stokKorunur: true` | Stoğu koruyan bitirme var. Yoksa (sayfadan eski sunucu) pencere yeşil kutu ve düğme çizmez, nedeni yazar |
| `bitirilemez: "stok_korunuyor"` | Daha eski sayfalar için; bu sürümün penceresi `stokKorunur`'a bakar |
| `stokEngel` | Bitirmeyi şimdi engelleyen: `stok_kapali`, `panel_eski`, `sayim_ayrintisi`. Kart ve pencere gün sonu istemeden bunu söyler; yeni kasanın giriş ve şube adımında da yazar |
| `stokSilinebilir: true` | Temiz başlangıç sunulabilir (aşağıda) |

Kurulum modunu kapatmak yalnız ayarı yazar; stok tabloları, satışlar ve bu kural aynı kalır.

**Stoğu koruyarak bitirme (0.111.0; penceresi ve seviye 4 0.112.0):** `POST /api/admin/deneme/bitir-stoklu`
(`server/services/deneme-stoklu.ts`), yalnız yukarıdaki kuralın geçerli olduğu mağaza kasasında. Yarım kalmış geçişi de
tamamlar. Belgesi olan mağazada kasa ile panelin stok seviyesi 4 olmalıdır (§4l); panel 4'ü duyurmadıysa `panel_eski` der.

- **Silinir:** adisyon, kalem, ödeme, mali fiş, platform siparişi, iade, değişim, kasa hareketi, vardiya sayımı, iş günü (Z
  yeniden 1'den), onların stok hareketleri, müşteri borcu ve denetim satırları, panele gitmeyecek eğitim günü kayıtları.
- **Kalır:** sayım, mal kabul, stok çıkışı, depo transferi, depolar, uygulanan belgeler (`egitim` false olur), ürünler,
  müşteriler, adresler, rezervasyonlar, personel ve ayarlar. Müşterinin damgası, ziyareti ve harcaması sıfırlanır, bakiyesi
  kalan satırların toplamıdır. Yarım kalmış geçişte "Geçişi tamamla"nın silme listesi geçerlidir.
- **Sayımların farkı** deneme satışları hiç olmamış gibi yeniden yazılır (§4k "Sayımların yeniden hesabı").
- **Önce önizleme:** `GET` aynı yolda (`?purgeReal=1`: ilk gerçek günler de) bitirmenin kendisini geri alınan bir işlemde çalıştırır:
  kalan ve silinen sayılar, yalnız sıfırdan büyükken yazılanlar (`ek`), gün aralıkları (`gunler`, durum yanıtındaki adlarıyla), adedi
  değişecek ürünler (`neden`, `belirsiz`, `rafaBak`) ve `parmak` döner; `.csv` aynı liste. `parmak` önceki hâli ve bu sayıların hepsini
  kapsar. Hiçbir şey yazılmaz. Sayımdan önce satılıp sayımdan sonra iptal ya da iade edilen ürün rafa bakılsın diye işaretlenir. Sayımları
  düzeltmeyen bir sürüm gün silmişse önceki sayımların ürünleri, silinecek stok hareketi kalmamış olsa da, listelenir.
- **Bitirme** gövdesi `{ pin, newPin?, purgeReal?, parmak, gordum? }`; kişi, PIN ve ladmin kuralları `POST /admin/deneme/bitir` ile aynıdır.
  Sonra yedek (`deneme-oncesi`) alınır, açılıp denetlenir (`dogrulanmisYedek`; alınamazsa ya da bozuksa 500
  `backup_failed`), sonra her şey tek işlemde. Yazdıktan sonra defter yeniden okunur: her sayım satırı rafta sayılan
  adedi, her bakiye hareketlerinin toplamını vermeli. Tutmazsa ya da bir adım başarısız olursa hepsi geri alınır (500
  `silme_geri_alindi`). İkinci basış `already: true` döner, yedeği kalmaz. Yanıtın ve denetim kaydının `stok` alanı kalan ve
  silinen sayıları, adedi değişen ürün sayısını, rafa bakılacakları ve panelde kaydı olmayan ürünleri taşır.
- **Retler** yedekten önce ve silmenin işleminde yeniden bakılır, hiçbir şey değişmez (409): `stok_yok` (kafe, stoksuz mağaza),
  `stok_kapali`, `panel_eski`, `sayim_ayrintisi` (ayrıntısı alınamamış sayım; "Panelden belgeleri al"), `day_open`, `purge_not_allowed`,
  `sayilar_degisti` (önizlemeden sonra defter, belge, ürün, gün ya da pencerede yazan bir sayı değişmiş) ve `liste_gorulmedi` (karar verilemeyen ürün
  varken `gordum` gelmemiş). Belgesi olmayan stoklu mağazada panel seviyesi aranmaz, özet `deneme_bitti` olarak gider. Deneme
  kipi bitirmeden önce kapanmışsa (yarım kalmış geçiş dahil) panelde gerçek özet olabilir: orada özet, kalan günlerin
  bakiyeleriyle ve `belge` nedeniyle gider.
- **Panele** aynı işlemde yazılır: devir mesajı (`gecis`, neden `deneme_bitti`; belgeler ve düzeltilen farklar, §4l "Denemenin
  devri") ve `egitim: false` ile yeni stok özeti (neden `belge`). Panelin kataloğunda olmayan ürünün farkı mesaja
  girmez, `panelDisi` listesinde döner.
- **Pencere** (`src/components/admin/DenemeCard.tsx`, `StokluBitir.tsx`): yeşil kutu "Stok ve sayımlar KALIR" ve kırmızı kutu
  "Yalnız deneme satışları SİLİNİR" önizlemenin sayılarıyla; bitirme isteği o sayıların `parmak`'ını taşır, PIN alanı ve düğme
  sayılar gelmeden yoktur. Öbür satırlar (müşteri borcu ve damgası, rezervasyon, mali fiş, platform siparişi, denetim kaydı)
  yalnız sıfırdan büyükken yazılır. Adedi değişecek ürünler listelenir (karar verilemeyen önce, en çok 100 satır, karar verilemeyenlerin hepsi;
  tamamı CSV'de); `listeGorulmeli` ise liste açık gelir ve "Listeyi gördüm" istenir. Sayılar değişmişse pencere yenilerini
  getirir, işaret düşer. Silinecek günlerin aralığı da önizlemedendir. Önizleme `ek` ya da `gunler` taşımıyorsa (sayfadan eski sunucu)
  pencere sayı ve düğme çizmez, nedeni yazar. Her ret kendi cümlesiyle ve "Yeniden dene" ile görünür.

**Uzaktan bitirme (0.118.0):** mağazanın sahibi denemeyi AsilPOS Uzaktan'dan da bitirir (`deneme.bitir`, docs/UZAKTAN-YONETIM.md
"Denemeyi bitirme"; `server/services/deneme-uzaktan.ts`). İkinci bir silme yolu değildir: yukarıdaki önizleme, retler, doğrulanmış
yedek ve tek işlem aynen çalışır; bir adım tutmazsa hiçbir şey silinmez.

- **Uçlar:** `POST /api/admin/deneme/uzaktan/onizle` ve `.../bitir` yalnız süreç içi isteğin sahip kimliğine açıktır (kasadaki
  hesaplar ve ağ 403 / 401 alır). `bitir-stoklu`, `temiz-baslangic`, `deneme/bitir`, gün silme ve `purgeReal` o kimliği reddeder.
- **Ladmin kapısı** (§4d, 409 `ladmin_gerekli`) kasadaki pencerenindir ve orada aynen durur. Uzaktan yolda
  bakılmaz: onu sahibin imzalı komutu açar, kapının istediği giriş uzaktan yapılamaz.
- **Kimse dışarıda kalmaz:** uzaktan yeni PIN verilmez. Bitince PIN'i örnek olmayan en az bir açık patron hesabı kalmayacaksa
  409 `patron_ornek_pin` (önce Ekip'ten PIN değiştirilir); panelden gelen ilk patron PIN'i örnek PIN'li patron hesabını bekliyorsa
  409 `ilk_personel_bekliyor`. Önizleme kapanacak öbür hesapları adıyla yazar.
- **İz:** uzaktan yolda kapanacak hesaplar, ürün satırları ve panele yazılamayan düzeltmeler de sayıların izine girer: kasa arada
  güncellenip başka hesaplarsa 409 `sayilar_degisti`. Deneme zaten bittiyse ikinci bitirme isteği 409 `already_live` alır.
- **Yarım kalmış geçiş ve gerçek görünen gün** uzaktan bitirilmez (409 `yarim_gecis`).
- **Yedek:** kasadaki doğrulanmış yedek (`deneme-oncesi`) şarttır. Bulut yedeği kuruluysa aynı dosya silmeden önce buluta da
  yüklenir (en çok 2 dakika beklenir); gitmesi şart değildir, sonuç gidip gitmediğini söyler.
- **Kayıt:** denetim satırları "Uzaktan (e-posta)" adını, sayıları ve yedeğin adını taşır. Sonuç iletisi silinen satış ve günü,
  kalan sayımı ve yedeğin yerini yazar. `deneme.bitir` satırı komutun kimliğini de taşır (`entity: 'kontrol'`, `entityId`) ve
  silmeyle aynı işlemde yazılır: sonucunu yazamadan kapanan kasa komutu bundan tanır, uygulandı diye bildirir; satır
  yoksa hiçbir şey silinmemiştir, ret bunu söyler.
- **Yapılmayan:** uzaktan yedek geri yükleme, kafenin denemesini uzaktan bitirme, tek deneme gününü uzaktan silme.

**Temiz başlangıç (0.112.0):** `POST /api/admin/deneme/temiz-baslangic` (`server/services/deneme-temiz.ts`), mağazanın stoğunu
silen tek yol. Pencerenin en altında kapalı bir satırdır, kendiliğinden seçilmez; gerçek gün ya da gerçek kullanımda
uygulanmış belge varken sunulmaz (409 `stok_gercek`); pencere açıkken öyle olursa satır kalkar, pencere stoğu koruyan yola döner ve
PIN'ler yeniden yazılır. `GET` silinecek sayıları verir (yazarkasa fişi, paket siparişi ve denetim kaydı dahil), mağaza stoğu kapalıyken de tablodaki
gerçek sayılar. Gövde `{ pin, newPin?, stokSil: true, soz, parmak }`: `soz` iki dilin yazılı sözüdür (`shared/deneme-temiz.ts`;
eksik ya da yanlışsa ya da `stokSil` true değilse 422 `soz_yanlis`), `parmak` bu önizlemenindir, stoğu koruyanınki geçmez. Hepsine
yedekten önce ve silmenin işleminde bakılır. Kafenin bitirmesindeki her şeyi ve stok tablolarını siler; ürünler, fiyatlar,
personel, depolar ve ayarlar kalır. Panele `gecis` gitmez, `deneme_bitti` özeti gider; panelin seviyesi aranmaz. Denetim
kaydı silinen sayımı, belgeyi ve adedi yazar. `bitir-stoklu` hangi gövdeyle çağrılırsa çağrılsın stoğu silmez.

Patron PIN'i değişince kurulum modu kapanır (Yönetim › Ayarlar'dan da kapatılır; yalnız `demoMode`, kayıtlar
silinmez); yazarkasa Yönetim › Yazarkasa POS'ta `kapali` ya da `tokenx` olur. Kurulum modu kapandıktan sonra açılıp kapanan ilk gerçek gün §8'deki **deneme
gönderimidir** (gün kurulum modu açıkken açıldıysa sabahki eğitim satışları da onda olur; kurulum modunu gün
açılmadan kapatın). İmzayı sınamak için kurulum modunda da "Maliyetleri çek" (§4.1) yeterli.

**Deneme gününü sil (GS1, 0.21.0):** gerçek kullanımdan sonra kafede deneme için açılıp kapatılmış tek bir gün Kasa ›
Geçmiş günler › gün › "Deneme gününü sil" ile silinir (`GET`/`POST /api/cash/days/:id/delete`, `server/services/deneme.ts`
`deleteTrialDay`). Yalnız patron (kasadaki; Uzaktan'ın kimliği değil), yalnız kapanmış gün; patron günün tarihini yazarak
onaylar (`confirmDate`), önce adlı yedek (`gun-silme-oncesi`; alınamazsa hiçbir şey silinmez), sonra "Geçişi tamamla"nın
silme yolu (`purgeDays`: adisyon, kalem, ödeme, fiş, kasa hareketi, vardiya sayımı, gün; gönderilmemiş panel kaydı;
AsilPOS Uzaktan'da tarih boşaltılır), denetim kaydı `day.delete` (alarm). Silinmez (409 `day_not_deletable`, nedeniyle):
simülatör dışı mali fişi olan, Asil yönetim paneline gönderilmiş (`exportedAt` ya da gönderilmiş `gun:<tarih>`), online ya
da paket platformu siparişi olan, başka güne bağlı ödemesi olan ve açık hesap hareketi olan gün. Z numarası boşluk bırakır.
Panelden sayım uygulanmış kasada satışının ya da iadesinin stok hareketi olan gün silinince (0.111.0; seviye 4 0.112.0) sayımların
farkı aynı işlemde düzeltilir, panele yalnız düzeltmeler (`gecis`, neden `gun_silindi`, belgesiz) ve kasanın o anki kipiyle yeni özet yazılır;
yanıttaki `stok` (denetim kaydında da) rafa bakılacak ürünleri ve düzeltmesi panele yazılamayanları (`panelDisi`) söyler. Engel varken (`stok_kapali`, `panel_eski`, `sayim_ayrintisi`) o gün silinmez: denetim `block` ile `blockCode`, silme 409 aynı kodla. Stok hareketi olmayan gün engele bakmaz. Korunacak stoğu olan kasada yedek açılıp denetlenir.
**Panel payı ayrı iş:** panele gitmiş günün silinmesi panelde gün silme sözleşmesi gelince açılır; bugün kasada kapalı.

### 4.4 Geçmiş günler

Bağlantı sonradan kurulduysa (`enqueueDay` yapılandırma yokken kuyruğa koymaz) ya da günler gidemediyse:
`POST /api/sync/lafmaliyet/backfill { from, to }` (`senkron.yonet`; Yönetim › Site ve lafmaliyet › "Geçmiş günleri gönder").

- Aralıktaki **gün sonu alınmış ve hiç 200 almamış** (`business_days.exportedAt` boş) gerçek günler tarih sırasıyla
  kuyruğa girer (gün başına tek kayıt, bekleyen kaydın yerine geçer) ve gönderim başlar. Açık gün, eğitim günü (§4.3)
  ve daha önce gitmiş gün gitmez; tek günü yeniden göndermek Kasa › Geçmiş günler › Z › Gönder'dir (ör. lafmaliyet'te silinen gün).
- Varsayılan aralık: son yanıttaki `switchDay`'den (yoksa elle seçilir) düne. Ekran o aralıkta gönderilmemiş
  kapanmış gerçek gün sayısını yazar. Yanıt `{ queued, days, training }`: `training` aralıkta atlanan eğitim günü
  sayısıdır, ekran "N eğitim günü (kurulum modunda kapandı) gönderilmez" der. En çok 400 gün; bitiş bugünden sonra olamaz, başlangıç bitişten sonra olamaz (422).
- Kuyruğa giren gün varsa denetim kaydına `sync.lafmaliyet_backfill` (aralık ve günler) düşer. Kurulum modunda 409
  `training_mode`.
- `exportedAt` yalnız `reopenDay` ile sıfırlanır (gün yeniden açılınca yeniden kapanışta tekrar gider).

### 4.5 ModPOS dönemi (lafmaliyet → AsilPOS)

> **Ekranda artık görünmez (MK4-a, 1 Aralık 2026, sahibin isteği: "Uzaktan yönetimde ModPOS ile ilgili uyarılar çıkıyor,
> onları da kaldır; ModPOS ile ilgili verileri al ve tamamını kaldır").** Bu bölümde anlatılan "ModPOS" etiketi, Tarih seç
> ipucu, "N gününde bilinmiyor" ve kaynak notları, "dönemi · indirim öncesi" kartının kaynak adı, günlük grafiğin ipucundaki
> önceki programın Z'si, Ürünler'in "ay ay tutulur, genişletin" notları, Yönetim › Site ve Asil paneli'ndeki "ModPOS dönemi"
> bölümü ve "ModPOS dönemini çek" düğmesi kasada ve AsilPOS Uzaktan'da kalktı. Geçmiş günler Raporlar'da sıradan geçmiş gün
> olarak görünür; yalnız günlük grafiğin gün ipucunda sade "AsilPOS öncesi" yazar (`shared/gecmis.ts` `HISTORY_DAY_LABEL`).
> Bilinmeyen indirim "—" görünür; dönemin ürün listesi "AsilPOS öncesi · indirim öncesi" kartında, dönemi tam kapsamayan
> aralıkta kart çizilmez (kısmi rakam gösterilmez, ipucu da yazılmaz). Rakamlar, Z zinciri, kıyaslar ve bulut raporları
> değişmedi. **Değişmeyenler (uyumluluk):** `GET /api/panel/pos/modpos-gunler` istemi, `sync_state` anahtarları
> (`lafmaliyet.modpos*`, `MODPOS_KEY`), arka plan çekimi (`modposTick`, bağlantı yanıtındaki `modpos.isaret`),
> `POST /api/sync/lafmaliyet/modpos/pull` ucu (eski kasa ya da Uzaktan çağırabilir; arayüz çağırmaz), `/api/sync/status`'un
> `modpos` alanı, `BootstrapDTO.history`, gün raporunun `kaynak`, `zText`, `indirimBilinmiyor` alanları ve API
> yanıtlarındaki `history.kaynak` (eski kasanın ittiği `kaynak: "ModPOS"` bulutta aynen durur; görüntüleme katmanı onu
> yazmaz). Çekimin hata ve denetim iletileri "AsilPOS öncesi günler" der. Koruma: `tests/modpos-gorunmez.test.ts` (src, api,
> shared ve server dizgilerinde "ModPOS" geçmez; izin listesi açık ve gerekçeli). Aşağıdaki ekran anlatımları bu nottan
> önceki durumu tarif eder; veri ve uç anlatımları geçerlidir.

AsilPOS'tan önceki kasa programının (ModPOS) günleri lafmaliyet'ten gelir; sahibin Merkez'e elle yüklediği geçmiş ciro
(docs/07-UZAKTAN-ERISIM.md "Geçmiş ciro") aynı tarihte bunun yerine geçmez, bu onun yerine geçer.

```
GET {LAFMALIYET_URL}/api/panel/pos/modpos-gunler?sube=<şube kimliği>     (imzalı, aynı anahtar; başka şube 409)
{ "version": 1, "now": "…", "sube": "marina", "switchDay": "2026-11-22" | null,
  "days": [{ "date": "2026-11-13", "ciro": 390.00, "kart": 195.00, "nakit": 195.00, "yemek": 0, "online": 0,
             "diger": 0, "indirim": 0 | null, "odenmez": 0, "ikram": 0, "fis": 2, "zNo": "Z-2026-002",
             "kaynak": "kasa_raporu" | "foy", "kdv": [{ "rate": 10, "base": 354.55, "vat": 35.45 }] }],
  "urunler": { "from": "2026-11-13", "to": "2026-11-21",
               "rows": [{ "ad": "LATTE", "boy": "M" | "L" | null, "adet": 31, "tutar": 4650.00 }] } | null,
  "urunlerAylik": [{ "ay": "2026-11", "from": "2026-11-01", "to": "2026-11-28", "tam": true,
                     "rows": [{ "ad": "LATTE", "boy": "M", "adet": 31, "tutar": 4650.00 }] }] }   (yeni panel; isteğe bağlı)
```

- **Gün:** şubenin geçiş gününden önceki günleri (en çok 400), kasa raporundan ya da yalnız ModPOS föyünden (`kaynak`;
  eski lafmaliyet göndermez). `ciro` = ödemelerin toplamı (indirim sonrası, ödenmez ve ikram hariç). Tutarlar TL, AsilPOS
  kuruşa çevirir (`server/sync/modpos.ts` `modposDays`): ciro dışı = ödenmez + ikram (lafmaliyet ikisini `odenmez`'de
  tek tutar gönderir, `ikram` 0); `indirim: null` (föy günü) "indirim bilinmiyor"dur: brüt = ciro, raporlar indirimi ₺0
  gibi göstermez, "N ModPOS gününde bilinmiyor" der. KDV satırları geldiği gibi kullanılır (Marina'da %20 yalnız
  karaoke); ciroyu kuruşu kuruşuna tutmuyorsa ya da yoksa rapor %10 sayar, %20 hiç varsayılmaz. Ödeme türünün adedi
  bilinmez (0). Geçiş günü ve AsilPOS'un bugünü ile sonrası alınmaz.
- **Ürün listesi:** dönem için tek blok, indirim öncesi; ad, boy (tek boyluda null), adet (ondalıklı olabilir) ve tutar.
  Toplamı günlerin cirosuyla denetlenmez (lafmaliyet'in listesi kuruşu kuruşuna tutmayabilir); bozuk satır (eksi ya da
  sayı olmayan tutar) tek başına düşer, 120 karakterden uzun ad kısaltılır; zarfı bozuksa ya da satır kalmazsa alınmaz.
- **Ay ay ürün listeleri** (`urunlerAylik`, 30 Kasım 2026; panel #239, yalnız ekleme; sözleşme Asil yönetim panelinin
  docs/ASILPOS.md › ModPOS dönemi › "Ay ay ürün listeleri"). Neden: sahibin isteği ("ModPOS'tan alınan verileri ürün
  ürün detaylı döküm şeklinde mutlaka gir"); dönem bloğu tek parça olduğundan Raporlar › Ürünler'de "Bu ay" ya da
  "Geçen ay" seçilince ModPOS ürünleri görünmüyordu (Tuzla: dönem 9 Temmuz – 28 Kasım). Her ay `ay` ("YYYY-MM"),
  `from`–`to` (ayın listeli ModPOS günleri; geçiş gününden önce biter), `tam` (ayın bütün ModPOS günleri aralıkta; değilse
  liste `to`'ya kadar) ve dönem bloğunun biçiminde satırlar (ay başına en çok 500). Okuma hoşgörülü (`server/sync/modpos.ts`
  `modposMonths`, `modposDays`): alan yoksa ya da dizi değilse ay listesi yok (eski panel: dönem bloğunun kuralı aynen);
  bozuk ay bloğu, satırı kalmayan ay, aralığı ayın dışına taşan ay ve geçiş gününe ya da bugüne uzanan ay tek başına
  düşer (AsilPOS günleriyle çift sayılmasın); öbür aylar, günler ve dönem bloğu kalır. Kasa en yeni 14 ayı saklar
  (`HISTORY_MAX_MONTHS`; panelin penceresi 13 ay); `lafmaliyet.modpos`'a `urunlerAylik` olarak eklenir (göç yok, eski
  kayıt okunur). Ay listeleri içeriktir: ilk kez gelince ya da değişince kaydın anı değişir, Uzaktan'a giden günlere bir
  kez bakılır. Entegrasyon durumu `modpos.productMonths` (ay sayısı) taşır.
- **Raporlar › Ürünler'in kuralı** (kasa ve Uzaktan tek işlev: shared/gecmis.ts `historyProductsBlock`): ay listeleri
  varsa seçilen aralığın tamamen kapsadığı ayların satırları gösterilir; birden çok ay kapsanıyorsa (ad, boy) bazında
  toplanır. Aralık bir ayın yalnız bir kısmını kesiyorsa o ay gösterilmez (liste günlere bölünemez; yanlış rakam yerine
  tek satır not: "ModPOS ürünleri ay ay tutulur; Kasım için aralığı ayın tamamına genişletin"). Kapsanan ayın bir günü
  raporda geçmiş günü değilse (gerçek AsilPOS günüyle değişti ya da Uzaktan'da eksik) ay gösterilmez, not söyler.
  `tam: false` ayda kart listenin hangi günleri kapsadığını yazar. ModPOS satırları AsilPOS ürünlerine karışmaz:
  ayrı "ModPOS dönemi · indirim öncesi" kartında; AsilPOS günlerinin satırları "Ürün satışları"nda. Toplam çift saymaz:
  ay listeleri geçiş gününden önce biter, AsilPOS'un kendi satışları geçiş gününden. Örnek (Tuzla, geçiş 29 Kasım): "Bu
  ay" (1–30 Kasım) Kasım listesini (1–28) ve AsilPOS'un 29–30 Kasım satırlarını ayrı gösterir; "Geçen ay" (Ekim) Ekim
  listesini; "Bu hafta" (24–30 Kasım) Kasım için not. Ay listesi yoksa (eski panel) dönem bloğu bugünkü gibi yalnız dönemin
  hepsi seçiliyse. Aralık hiçbir ay listesiyle kesişmiyor ama ModPOS günlerine düşüyorsa (liste ayın sonundan önce
  bitiyor, `tam: false`; ya da arada listesi olmayan ay) dönem bloğunun kuralı geçer: kasa ve Uzaktan aynı "tek parça"
  notunu verir. Testler `tests/modpos-urunler-aylik.test.ts`.
- **Hoşgörülü okuma:** bilinmeyen alan yok sayılır, isteğe bağlı alan bozuksa yok sayılır, bozuk gün tek başına düşer;
  yalnız zarf bozuksa ya da gün geldiği hâlde hiçbiri okunamıyorsa çekim hata sayılır (önceki günler kalır).
- **Saklama:** kasada `sync_state` `lafmaliyet.modpos` (shared/gecmis.ts `HistoryStore` biçimi, kaynak "ModPOS").
  Bozuk gövdede, HTTP hatasında ya da başka şubenin yanıtında önceki günler kalır; hata Yönetim › Site ve lafmaliyet ›
  "ModPOS dönemi"nde görünür. Yalnız gün sayısı ve aralık görünür, tutar değil. Bölüm yalnız o döneme ait gün ya da
  hata varken çizilir (28 Kasım 2026): ModPOS'u hiç olmamış yeni şubede görünmez, çekim yine kendiliğinden sürer.
- **Kullanım:** patron panelinin kıyası, kasadaki Raporlar (Ciro, Ürünler, Saatlik; "ModPOS" etiketli; Ürünler'de dönem
  bloğu yalnız dönemin hepsi seçiliyse; ay listeleri varsa yukarıdaki kural) ve AsilPOS Uzaktan: kasa bu günleri kendi
  dükkân kimliğiyle gün raporu olarak iter (server/sync/cloud-reports.ts), yalnız AsilPOS'ta gerçek ve satışlı iş günü
  olmayan tarihte (satışsız kapalı gerçek gün de ModPOS gününe yer bırakır: Tuzla 28 Kasım 2026, 1 Aralık; kasa yeni
  sürümle açılınca geçmişin geçtiği tarihler değiştiğinden o gün bir kez yeniden gider) ve içerik değişince; ürün listesi o günlerle gider (satırları yalnız son günde; ay listesi `urunlerAy`'da,
  satırları yalnız ayın son günde), lafmaliyet'te silinen gün Uzaktan'da boşaltılır (docs/07-UZAKTAN-ERISIM.md "Geçmiş ciro"). İş günü,
  Z zinciri ve lafmaliyet'e giden gün paketi (§4) bu günleri hiç görmez.
- **Sıklık (30 Kasım 2026; `server/sync/modpos.ts` `modposOtoKarari`):** kendiliğinden çekim dakikalık turda şu üç
  durumdan birinde olur: (a) iş günü başına bir kez (05:00'ten ya da kasa açıldıktan sonraki ilk tur); (b) panelin
  ModPOS işareti kasanın son başarıyla çektiğinden farklıysa, işaret başına bir kez (aşağıda); (c) son kendiliğinden
  deneme başarısızsa 30 dakika sonra yeniden. Başarısız kendiliğinden deneme iş günü başına en çok 4'tür; dördüncüden
  sonra o gün yalnız henüz hiç denenmemiş yeni işaret bir kez denenir, ertesi iş günü defter sıfırlanır. Henüz hiç
  denenmemiş yeni işaret 30 dakikayı da beklemez (son denemeden 5 dakika sonraki ilk tur); o işaretle deneme düşerse
  sonrakiler (c)'ye ve bütçeye uyar (`lafmaliyet.modpos.oto` `denenen`). Başarılı çekim ve yeni işaretin ilk denemesi bu
  bütçeden düşmez: işaret yalnız panelde içerik değişince ve başarılı bir bağlantı sorusuyla gelir, deneme işaret başına
  bir kez olduğundan kendiliğinden sınırlıdır (AGENTS.md kural 6). Böylece sabah internetsiz açılıp dört denemesi düşen
  kasa, internet dönüp panel yeni işaret bildirince o gün beklemeden çeker.
  Elle Yönetim › Site ve Asil paneli › "ModPOS dönemini çek" (`senkron.yonet`,
  denetim kaydı `sync.lafmaliyet_modpos`; yetkisiz kullanıcıda düğme kapalı, altında "Bu düğme yalnız patron ve yönetici
  içindir; geçmiş kendiliğinden de iner."). Bütün çekimler arası en az 5 dakika (elle 429 `too_soon`). Bağlantı tanımlı
  değilse ya da şube seçilmediyse hiç istek yok. Hata satışı ve öbür işleri durdurmaz; Entegrasyon satırı son başarılı
  çekimi (gün sayısı, aralık, saat), son hatayı ve sonraki kendiliğinden denemenin saatini gösterir (`/api/sync/status`
  `modpos.nextAutoAt`, `nextAutoReason`, `autoFailures`, `autoMaxFailures`, `panelSignal`, `pendingSignal`). İmza
  vektörü (`?sube=marina`) `tests/signature.test.ts`'te iki tarafta aynı; kural `tests/modpos-oto.test.ts`'te.
- **Panelin işareti:** bağlantı sorusunun yanıtında (`GET /api/panel/pos/baglanti`, §4b) isteğe bağlı
  `"modpos": { "isaret": "<1–64 karakter, [A-Za-z0-9._:-]>" }`. Panel işareti şubenin ModPOS döneminin içeriği
  değişince (yeni içe aktarma, Geri al, dönemdeki kasa raporu ya da föy değişikliği) değiştirir. Kasa işareti yalnız
  geçerli yanıtta (`ok: true`), bağlantı tanımlı ve şube seçiliyken okur (`modposHaber`; istek atmaz) ve `sync_state`
  `lafmaliyet.modpos.haber`'de şubesiyle saklar; son başarılı çekimde bilinen işaret `lafmaliyet.modpos.oto`'da
  (aynı kayıtta günün başarısız kendiliğinden denemeleri). Bozuk değer yok sayılır (önceki işaret kalır); alan yoksa
  (eski panel) işaret unutulur ve kasa bugünkü gibi iş günü başına bir kez çeker. Alanı okurken çıkan hata bağlantı,
  paket servis anahtarları ve menü haberinin işlenmesini durdurmaz. Göç yok; eski kasa alanı okumaz.

### 4.6 Kasa zinciri: açılış ve devir (23 Kasım 2026)

Sahibin kararı (Faz 3): gün açılırken çekmecedeki nakit önceki günün devriyle karşılaştırılır; fark varsa nedeni yazılır.
Kural ve hesap `server/services/devir.ts`; açılış `server/services/days.ts` `openDay`.

- **Devir (beklenen açılış):** en son kapanan gün (Z sırasıyla) gerçek günse (kurulum modu dışında kapandı, §4.3) onun
  devri; eğitim günüyse ya da hiç kapanan gün yoksa beklenen yoktur. AsilPOS'ta gün sonundan sonra teslim yok (teslim gün
  içinde yazılır ve beklenenden düşer; gün sonu akışının teslimi kapanışla aynı işlemde, kapanıştan önce yazılır): yerel
  devir günün sayımıdır (`countedCash`, gün sonu akışında kasada kalan). lafmaliyet'in değeri varsa o geçer
  (panelde düzeltilen Kasa raporunu da görür): günün kendi 200 almış gönderim kaydının `nextOpening`'i (en yenisi; tek
  `lastAnswer` değil, geçmiş günler sırasız gidebilir) ya da tembel devir okumasının değeri, hangisi daha yeniyse. Günün
  gönderilmemiş kaydı varsa (yeniden sayım yolda) lafmaliyet eski günü bilir: yerel sayım geçer. lafmaliyet `null`
  derse ya da bir şey söylemediyse yerel sayım; o da yoksa (sayımsız kapanış) beklenen yok.
- **Yeniden gönderimin yanıtı eskidir:** lafmaliyet devri kayıtlı Kasa raporundan hesaplar ve raporu yanıtı gönderdikten
  sonra yazar (`after()`): bir gönderimin yanıtı o gönderimin sayımını görmez. Yeniden sayım ya da yeniden açılıp
  kapanan günün yanıtı `kasa_raporu` der ve tutarı günün önceki bir gönderiminin sayımına eşitse (bu gönderiminkine
  değil), rapor AsilPOS'un önceki gönderiminden yazılmış otomatik rapordur: yanıt okunmaz, yerel sayım geçer (lafmaliyet
  raporu bu sayımla günceller). Panelde düzeltilen rapor önceki sayımın yankısı değildir, yanıtı geçer; sayımsız
  yeniden kapanışta da (lafmaliyet raporun sayımını korur). Günün son gönderiminden önce okunan devir de eskidir.
  Doğrusu ertesi sabahki tembel devir okumasıyla gelir (lafmaliyet o anda raporu yazmıştır).
- **`GET /api/cash/day`** gün kapalıyken `opening` döner: kasa rakamlarını gören kullanıcıya (`kasa.rakam` ya da
  `rapor.gor`) `{ suggested, source, ladminSource?, fromDate }` (`suggested` kuruş, `source` `lafmaliyet` | `lafpos` (kasanın sayımı; eski adla),
  `fromDate` devrin günü; `ladminSource` yalnız `source: "lafmaliyet"`'te, lafmaliyet'in kaynağı `kasa_raporu` |
  `lafpos`); kör kasiyere yalnız `{ check: true }`; beklenen yoksa `null`. Kasa ekranı "Günü aç" kartında beklenen
  tutarı, kaynağını ve "Bu tutarı yaz"ı gösterir (sayım yerine geçmez): "22 Kasım 2026 Pazar devri, lafmaliyet kasa
  raporundan" yalnız lafmaliyet devri Kasa raporundan hesapladıysa; rapor yokken lafmaliyet kasanın sayımını geri
  söyler, kart "… gün sonu sayımı, lafmaliyet'ten" der; yerel sayımda "… gün sonu sayımı". Kör kasiyere "Çekmeceyi
  sayıp girin; önceki günün devriyle karşılaştırılır" der.
- **Neden zorunlu:** `POST /api/cash/day/open { openingCash, reason? }`. Beklenen varsa ve |açılış − beklenen| ≥ ₺1,00
  (100 kuruş; lafmaliyet'in kasa raporu toleransı) ve neden boşsa 422 `opening_reason_required`, gün açılmaz. Kör
  kasiyere ileti yalnız "Sayımınız beklenenden farklı; nedenini yazın" (tutar, yön ve beklenen yok); rakam görene
  "Açılış beklenenden ₺20,50 fazla (beklenen ₺1.279,50, 22 Kas Paz devri); nedenini yazın" ve gövdede `expected`,
  `diff` (kuruş). Her nedensiz deneme ayrı işlemde denetime yazılır (`day.open_attempt`: açılış, beklenen, fark, kör mü;
  kör kasiyerde uyarı önemiyle patronun uyarılarına düşer): beklenen tutar sessizce denenerek bulunamaz.
- **Gün sonu teslimi (30 Kasım 2026, sözleşme değişmez):** gün sonu akışı (Kasayı say → Devredecek nakit → Günü kapat)
  çekmecenin bütün nakdini sayar, yarına kalanı seçer; aradaki fark `POST /api/cash/day/close` gövdesinin `handover`
  alanıyla (yalnız ekleme: `amount`, `recipientUserId?`, `recipientName?`, `description?`) teslim olarak kapanışla aynı
  veritabanı işleminde yazılır, kapanış reddedilirse teslim de yazılmaz. `countedCash` kasada kalandır. Gövdede yeni alan
  yok: teslim var olan `cashMoves` satırı (`recipient` ile), `z.handedOver`'a girer, `z.countedCash` kasada kalan,
  `z.cashDiff` = kalan − teslimden sonraki beklenen (= sayılan bütün nakit − teslimden önceki beklenen). Teslim
  `closedAt`'ten önce yazıldığı için "gün sonundan sonra teslim yok" kuralı bozulmaz; panelin otomatik raporunda devir =
  sayılan = kalan. Uzaktan gün sonu teslim taşırsa 400 `handover_not_allowed` (uzaktan kapanış sayımsızdır).
- **Gün sonunda neden (30 Kasım 2026):** gövdede `askReason: true` (gün sonu akışı gönderir; eski istemci, uzaktan ve
  otomatik gün sonu göndermez) ve kasada kişi varken |sayılan − beklenen| ≥ kasa farkı alarmı (`alertCashDiffKurus`,
  varsayılan ₺100) ve not boşsa 422 `close_reason_required`, gün kapanmaz (aynı işlemdeki teslim de yazılmaz). Kör
  kasiyere ileti "Sayımınız beklenenden farklı; yeniden sayın ya da nedenini yazın" (tutar, yön ve beklenen yok); rakam
  görene "Kasa ₺150,00 eksik; nedenini yazın" ve gövdede `expected`, `diff` (kuruş). Her nedensiz deneme ayrı işlemde
  denetime yazılır (`day.close_attempt`; kör kasiyerde uyarı önemiyle). Neden gün sonu notu olarak saklanır.
- **Sayımsız kapanan günün sayımı Kasa'dan (2 Aralık 2026, KT1-PR2, sözleşme değişmez):** gün sayımsız kapandıysa
  (gün sonunda "Şimdi sayamıyorum", Uzaktan ya da otomatik gün sonu) zincir kopar: devir yoktur. `GET /api/cash/day` gün
  kapalıyken yalnız ekleme olarak `closedToday.needsCount` (bugünün kapanmış günü sayımsız ve son kapanan günse `true`)
  ve `countDue` (sayımsız kapanan son gün; otomatik gün sonu 05:00'ten sonra kapattığında bugünün günü yoktur, "Günü
  aç" kartı bunu sorar) döner; eğitim günü de sorulur (devri yalnız gerçek gün verir). İkisi de yalnız gün DTO'su (`dayToDTO`: kimlik, Z, tarih,
  açılış nakdi, açan, kapanış anı; açık gün ve `closedToday` ile aynı); beklenen, sayılan ve fark yok: kör kasada beklenen
  nakit ve fark gitmez (DTO'ya rakam eklenirse bu iki alanda da kör kasa ayrımı gerekir). Kasa ekranı "Sayımı şimdi gir" der; sayım `POST /api/cash/days/:id/count` ile (föyle aynı uç)
  girilir, panele giden gün yeniden kuyruğa girer, sonraki açılışın beklenen tutarı bu sayım olur. Kural (sorun 11):
  ilk sayımı rapor yetkisi (`rapor.gor`) olmayan kullanıcı yalnız son kapanan güne girer; daha eski günün ilk sayımı
  da, kaydedilmiş sayımı değiştirmek de yetkili onayı ister (403 `approval_required`, PIN'le geçer; denetimde
  `day.count`, onaylayan yazılır). `methodCounts` gönderilmezse kaydedilmiş slip tutarları kalır (Kasa yalnız nakdi
  sorar); gönderilen liste föydeki gibi yerine geçer. Kör kasiyere yanıt eskisi gibi özetsiz (`summary: null`).
- **Açılış nakdi düzeltmesi (2 Aralık 2026, KASA-24S, yalnız ekleme):** günü açarken yanlış yazılan tutar açık günde
  düzeltilir: `POST /api/cash/day/opening { dayId, from, openingCash, reason?, approverPin? }` (`from` düzeltilen eski
  tutar, kuruş; `server/services/days.ts` `correctOpening`, tek işlem). Yalnız açık gün (dünden açık kalan dahil); gün
  kapandıysa 409 `day_closed` (bugünün günüyse yeniden açılıp düzeltilir; kapanmış güne yeni düzeltme türü panele
  gitmez). `dayId` açık gün değilse 409 `day_changed`, `from` şimdiki açılış değilse 409 `opening_changed`, aynı tutar
  400. Yetki: `kasa.gun`; günü açan kişi günde vardiya sayımı yokken doğrudan, başkası ya da sayımdan sonra yetkili onayı
  (`rapor.gor`, 403 `approval_required`; patron ve müdür kendisi geçer). AsilPOS Uzaktan'dan `gun.acilis` (sahip ve
  yönetici, `docs/UZAKTAN-YONETIM.md`) aynı uçla gelir. Neden açılıştaki kuralla: beklenen açılış (günün
  `expectedOpening`'i) biliniyorsa ve |yeni − beklenen| ≥ ₺1,00 ise zorunlu, 422 `opening_reason_required` (kör kasiyere
  tutarsız metin; her nedensiz deneme ayrı işlemde `day.opening_correct_attempt`). `openingDiff` ve `openingReason`
  yeniden yazılır. Vardiya sayımları: Δ = yeni − eski kadar `expected` artar, `diff` azalır (sayılan para değişmez).
  İz: `business_days.opening_entered` (ilk yazılan tutar; ilk düzeltmede dolar, sonra değişmez) ve
  `opening_corrected_at` (göç 0029, yalnız ekleme); denetimde `day.opening_correct` (uyarı, |Δ| ≥ `alertCashDiffKurus`
  ise alarm) `data: { dayId, from, to, expected, diff, reason, via: 'kasa' | 'uzaktan', approver, shiftCountsAdjusted }`.
  Açık günün `GET /api/cash/day` yanıtı rakam görene yalnız ekleme olarak `openingExpected` (beklenen açılış, kuruş ya
  da null) verir; kör kasaya gitmez. Gövdede `z.openingCash` ve fark düzeltilmiş tutarla; düzeltilmiş günde yalnız
  ekleme `z.openingCorrection` (metin, en çok 200: "Açılış ₺1.500,00 yazılmıştı, ₺150,00 olarak düzeltildi"),
  düzeltilmemiş günde alan yok (gövde öncekiyle aynı).
- **Saklama ve denetim:** `business_days.expectedOpening`, `openingDiff` (kuruş, işaretli), `openingReason` (en çok 200).
  Denetimde `day.open` `data: { expected, diff, source, ladminSource, fromDate, reason }`; önem fark ₺1,00 altındaysa
  bilgi, gün sonu kasa farkı eşiğinden (`alertCashDiffKurus`) büyükse alarm, arada uyarı. Gövdede `z.expectedOpening`,
  `z.openingDiff`, `z.openingReason` (TL; §4 "Faz 3 alanları").
- **Tembel devir okuması:**
  ```
  GET {LAFMALIYET_URL}/api/panel/pos/devir?date=YYYY-MM-DD&sube=<şube>     (imzalı, aynı anahtar; sorgu imzaya girer)
  { "version": 1, "date": "2026-11-22", "nextOpening": { "amount": 1279.5, "source": "lafpos" } }
  ```
  `nextOpening` gün sonu yanıtındakiyle aynı nesne. Yalnız bağlantı tanımlıyken, gün kapalıyken (Kasa ekranı
  `GET /api/cash/day`'i sorunca), devrin günü varken ve onun gönderilmemiş kaydı yokken, son denemeden en az 5 dakika
  sonra sorulur (`devirIfStale`, sync_state `lafmaliyet.devir`). Bugünün günü kapandıysa sorulmaz: yeni gün 05:00'ten
  önce açılmaz, gece açık kalan Kasa ekranı lafmaliyet'i uyandırmaz; ertesi iş gününde ekran yine sorar. Bozuk yanıt (başka gün, başka sürüm), HTTP hatası ya
  da internet yokken önceki değer kalır, hata saklanır. Değer değişince Kasa ekranı yenilenir (`cash` olayı).
  Şubeli (27 Kasım 2026, §4c): sorguda kasanın şubesi gider (bugünkü panel görmezden gelir); yanıt isteğe bağlı `sube`
  taşıyabilir, kasanınkinden farklıysa ya da 409 `wrong_branch` gelirse değer alınmaz, önceki kalır. Durum okunduğu
  şubeyi tutar; şube değişince silinir. Şube seçilmemiş kasa devir sormaz.

### 4.7 Kasa hareketleri satır satır ve gider kategorileri (23 Kasım 2026)

Sahibin kararı (lafmaliyet `docs/ASILPOS.md` "Soru 5"): kasadan çıkan para lafmaliyet'in "Kasadan çıkanlar"ına satır
satır gider. Gövdenin `cashMoves[]`'ı (§4 "Faz 3 alanları") her harcama, teslim ve girişi kimliğiyle taşır; lafmaliyet
harcama ve teslimi kendi satırına alır (girişi değil), aynı gün yeniden gönderilince aynı kimlikli satırı günceller.

- **Harcama kategorisi:** harcamaya lafmaliyet'in personelin seçebildiği gider kategorilerinden biri bağlanabilir
  (isteğe bağlı; Kasa › Harcama penceresinde çip). `cash_movements.categoryId` ve yazıldığı andaki adı
  `categoryName` saklanır (kategori lafmaliyet'te sonra değişse ya da liste çekilemese de hareket adını korur).
  `POST /api/cash/movements { kind, amount, description, categoryId?, recipientUserId?, recipientName? }`: kategori yalnız
  harcamada (başkasında 400 `category_not_allowed`), son çekilen listede olmalı (değilse 422 `invalid_category`). Gövdeye
  kimlik gider.
- **Teslimin alıcısı (25 Kasım 2026):** teslimde zorunlu (yoksa 400 `recipient_required`), harcama ve girişte verilirse
  400 `recipient_not_allowed`. Kasa › Teslim penceresinde "Kime": patron ve müdür hesapları, "Banka" ya da "Başka" (elle
  ad). Hesap seçilince `recipientUserId` (etkin hesap olmalı, değilse 422 `invalid_reference`) ve adı o anki hâliyle
  `cash_movements.recipientName`'e yazılır; elle yazılan ad sadeleşir (boşluklar teke iner, en çok 60 karakter).
  Beklenen nakit formülü değişmez (teslim kime olursa olsun çekmeceden çıkar); Z özeti teslimi alıcıya göre döker
  (`ZSummary.handedOverBy`, Σ = `handedOver`; alıcısız eski teslim "Belirtilmemiş"), ekran, Z fişi ve WhatsApp metni
  bunu yazar. Gövdeye yalnız ad gider (`cashMoves[].recipient`, §4 "Faz 3 alanları").
- **Ödeme yolu (6 Aralık 2026):** harcama Nakit (varsayılan; eski kayıtlar, göç 0031 `cash_movements.payment` varsayılanı
  `nakit`) ya da Şirket kartı ile ödenir. `POST /api/cash/movements { …, payment? }`: `nakit` | `sirket_karti`, yalnız
  harcamada (başkasında 400 `payment_not_allowed`); şirket kartında kategori listesi varken kategori zorunlu (400
  `category_required`). Şirket kartı harcaması çekmeceden çıkmaz: beklenen nakit, Z'nin harcaması (`cashOut`) ve kasa
  farkı onu saymaz; Z özetinde ayrı toplam `ZSummary.companyCard` (yalnız varken), ekranda, Z fişinde ve gün sonu
  metninde "Şirket kartı" diye ayrı yazılır. Gövdede `cashMoves` yerine `companyCardExpenses[]` (§4 "Faz 3 alanları").
  Göç yalnız ekleme: önceki sürüme dönülürse eski sürüm sütunu okumaz ve açık gündeki kart harcamasını nakit sayar
  (kapanmış günlerin Z'si saklıdır, değişmez).
- **Liste:**
  ```
  GET {LAFMALIYET_URL}/api/panel/pos/gider-kategorileri[?sube=<şube>]     (imzalı, aynı anahtar; şube belliyse sorguda, §4c)
  { "version": 1, "now": "…", "items": [{ "id": 3, "name": "Diğer fatura dışı", "section": "genel" }] }
  ```
  Yalnız personelin kullanabildiği kategoriler; tutar yok. `GET /api/cash/expense-categories` (`kasa.hareket` ya da
  `kasa.gun`) son çekilen listeyi hemen döner (`{ items, configured }`); gün açıkken ve son denemeden en az 5 dakika
  geçtiyse arka planda yeniler (`categoriesIfStale`, sync_state `lafmaliyet.expenseCategories`), gelen liste değişince
  ekran yenilenir. İnternet yokken, HTTP hatasında ya da bozuk yanıtta son liste kalır (bağlantı sonradan kaldırılsa da);
  hiç çekilmediyse liste boştur ve harcama kategorisiz kaydedilir.
- **Bağlantı yokken** (`LAFMALIYET_URL` boş) devir de kategori de istenmez (`tests/kasa-zinciri-butce.test.ts`).
- İmza vektörleri (`/api/panel/pos/devir?date=2026-11-22`, `/api/panel/pos/gider-kategorileri`) `tests/signature.test.ts`'te
  ve lafmaliyet `tests/asilpos.test.ts`'te aynı.

### 4.8 Personel bağlantısı ve o gün çalışanlar (24 Kasım 2026)

Sahibin kararı (23 Kasım 2026): personel kimliği bağlanır; "ladmin'de zaten hesapları var, doğru hesabı bağladığından
emin ol". lafmaliyet yemek kartını ve çalışılan günleri bordro satırına (`staff`) yazar; AsilPOS kullanıcısı o satıra
**yalnız elle ve onayla** bağlanır. Hiçbir şey kendiliğinden bağlanmaz ya da önceden seçilmez; ad benzerliği yalnız
ipucudur.

- **Bağlantı:** `users.staffRef` (`"s:<staff.id>"`, boş olabilir, tekil; göç `0025_personel_baglanti`). Yönetim ›
  Personel › kişi › "lafmaliyet personeli": aday listesi ad benzerliğine göre sıralı (Türkçe katlanmış: büyük-küçük
  harf, ı/i, ş/s, ç/c, ğ/g, ö/o, ü/u farkı sayılmaz; `shared/name-match.ts`), hiçbiri işaretli gelmez. Seçince onay
  penceresi iki tarafı yan yana gösterir ("AsilPOS: Ayşe · Kasiyer / Barista" ↔ "ladmin (s:12): Ayşe Yılmaz · hesap:
  ayse@… · Marina"); ad tam uymuyorsa ya da aynı ada uyan birden çok etkin kayıt varsa ayrıca "Eminim" işaretlenir.
  "Ad uyuyor" yalnız ilk ad uyup öteki sözcükler (ya da baş harfleri) ladmin adıyla çelişmediğinde çıkar ("Ayşe" ↔
  "Ayşe Yılmaz", "Ayşe Y." ↔ "Ayşe Yılmaz"); ilk ad uyup soyad ya da baş harf çelişirse ("Ayşe Kara", "Ayşe K." ↔ "Ayşe
  Yılmaz") "Ad kısmen uyuyor" çıkar ve "Eminim" istenir.
  Bağlı kişinin kimliği listede yoksa "ladmin'de bulunamadı" rozeti çıkar (kayıt silinmiş ya da başka şubeye
  taşınmış: lafmaliyet o kişinin günlerini saymaz; kaldırılıp yeniden bağlanır).
- **Liste:**
  ```
  GET {LAFMALIYET_URL}/api/panel/pos/personel?sube=marina     (imzalı, aynı anahtar; sorgu imzaya girer)
  { "version": 1, "now": "…", "sube": "marina",
    "items": [{ "ref": "s:12", "name": "Ayşe Yılmaz", "active": true, "account": "ayse@laffogato.net" }] }
  ```
  Şubenin bu ay ya da geçen ay geçerli bordro satırları; `account` satıra bağlı ladmin giriş hesabının görünen adı ya
  da `null`. Maaş, e-posta (hesap adı dışında) ve ay gitmez; `Cache-Control: no-store`. `sube` kasanın şubesi değilse
  lafmaliyet 409 `wrong_branch` döner. AsilPOS'ta `GET /api/admin/ladmin-personel` (`personel.yonet`) listeyi yalnız
  istenince çeker ve **yalnız bellekte** en çok 5 dakika tutar (diske, yedeğe girmez): `{ at, sube, items[] (+
  linkedUserId), missing[] }`; `?yenile=1` önbelleği atlar (en sık 30 saniyede bir). Bağlantı yoksa 503
  `not_configured`, ladmin'e ulaşılamazsa, eski sürümse (404) ya da yanıt bozuksa (başka şubenin listesi dahil) 503
  `ladmin_unavailable`; liste uydurulmaz. Adlar yalnız seçicide görünür.
- **Doğrulama:** `PATCH /api/admin/users/:id { staffRef }` (`patchOf` ile): bağlamak taze liste ister (5 dakikadan
  eski liste yeniden çekilir; çekilemezse 503, bağlantı kurulmaz), kayıt listede olmalı (değilse 422
  `staff_ref_unknown`), ladmin'de etkin olmalı (422 `staff_ref_inactive`), başka AsilPOS kullanıcısına bağlı olmamalı (409
  `staff_ref_taken`; veritabanında da tekil dizin). `staffRef: null` bağlantıyı kaldırır, internetsiz de olur.
  Denetimde `user.staff_link` (`entity: user`, `data: { staffRef, previous }`; yeni bağlantı bilgi, değiştirme ve
  kaldırma uyarı önemiyle): AsilPOS adı ve kimlik yazılır, ladmin'deki ad yazılmaz. `GET /api/admin/users` `staffRef`'i
  verir.
- **O gün çalışanlar:** mesai kaydı yok (4 Kasım 2026'da kaldırıldı). Liste günün kayıtlarından çıkar: günü açan ve
  kapatan, adisyonu açan, kapatan ve garsonu, kalemi yazan, ödemeyi alan, kasa hareketini yazan, vardiya sayımını yapan
  ve devralan (`derivedWorkedUserIds`). Ortak girişle çalışan ya da hiç giriş yapmayan (bar) personel görünmez, yalnız
  günü kapatan yönetici görünür: **Kasa › Geçmiş günler › "Bugün çalışanlar" › Düzelt** (`rapor.gor`, yalnız kapanmış
  gün; `PUT /api/cash/days/:id/worked { userIds: string[] | null }`) seçilen kişiler o günün listesi olur; `null`
  kayıtlara döndürür, `[]` "kimse". Düzeltme kayıtlardan çıkan listeye göre fark olarak saklanır
  (`business_days.workedCorrection`, sütun `worked_user_ids`: `{ add, remove }`); geçerli liste kayıtlardan çıkan +
  `add` − `remove`. Kapanmış günde bu seçilenin tamamıdır; gün yeniden açılıp kapanırsa düzeltmenin eklediği ve
  çıkardığı kalır, yeniden açılıştan sonra iş yapan da listeye katılır (eski düzeltme onu dışarıda bırakmaz).
  Denetimde `day.worked_staff` uyarı önemiyle (`data: { userIds, previous }`; `previous` önceki düzeltilmiş liste,
  düzeltme yoksa `null`). Bağlı kullanıcı varsa gün yeniden kuyruğa girer (yeni `revision`, düzeltme
  değil). `GET /api/cash/days/:id` `worked: { ids, derivedIds, corrected, people[] }` verir (`people[].linked` bağlı mı;
  kimlik vermez).
- **Gövde:** `workedStaffRefs` (§4 "Personel alanı") bağlı kullanıcıların kimliklerinden gönderim anında çözülür;
  lafmaliyet'in sayıp saymadığı 200 yanıtının `staff`'ında döner (§4.2).
- **KVKK:** lafmaliyet'e ad gitmez; yalnız ladmin personel kimliği ve o gün var olup olmadığı (saat yok). Kimlik
  takma addır (lafmaliyet kişiyi bulur): amaç bordro ve yemek kartı, lafmaliyet'te yalnız yöneticiye görünür. Adlar
  lafmaliyet → AsilPOS yönünde, yalnız seçicide ve bellekte.
- İmza vektörü (`GET /api/panel/pos/personel?sube=marina`, zaman 1760000000, testlerin anahtarı)
  `tests/signature.test.ts`'te; lafmaliyet `tests/asilpos.test.ts` aynısını sabitler. Testler `tests/personel-baglanti.test.ts`
  (sahte lafmaliyet sunucusuyla).

**Kişi dilleri (yalnız ekleme).** Kasadaki kişi panelin personel kaydına bağlıysa (`users.staffRef`) ve o kaydın panel
hesabında dil seçiliyse, dil bağlantı sorusunun (§4b) yanıtıyla gelir. Yeni istek ve zamanlayıcı yok.

- _Yanıt:_ `kisiDilleri: { "s:<staff.id>": "tr" | "en" }`; yalnız anahtarın şubesindeki, panel hesabında dili seçili kişiler,
  en çok 500. Ad gitmez. Panel alanı harita doluyken ya da soruda `kdil` varken (o zaman boş `{}` de olabilir) koyar;
  `surum`'a girmez. Alan yoksa kasa elindekini korur, `{}` siler, bozuk satır atlanır.
- _Sorgu:_ kasada n kişinin panel dili duruyorsa `kdil=<n>` (en sonda). Hiç yokken alan gitmez: kafe kasasının sorusu ve
  yanıtı bayt bayt aynıdır.
- Kasa haritayı `sync_state` `panel.kisiDilleri`'nde ve bellekte tutar (`server/lib/panel-kisi-dili.ts`). Kişinin kasadaki
  kendi seçimi (`users.dil`; Araçlar'daki TR | EN, `PATCH /api/auth/me/dil`, ya da Yönetim › Personel) hep önce gelir ve
  panele gitmez (sıranın tamamı `docs/10-DIL.md` §1). Yeni değer kişinin sonraki
  girişinde ya da sayfa açılışında görünür; açık ekranın dili iş ortasında değişmez. Yönetim › Personel'de kişinin dili
  "Varsayılan"ken "Panel hesabından: English" yazar.
- Fiş, Z, müşteri ekranı ve gün sonu metni kişinin dilinden etkilenmez; şubenin dilindedir.

### 4.9 Gün sonu tamlığı: kasa ve cihaz verisi eksiksiz (24 Kasım 2026)

Sahibin isteği (24 Kasım 2026): AsilPOS'a girilen her şey lafmaliyet'e eksiksiz gitsin; AsilPOS günü kapatınca kasa raporu
AsilPOS'tan ve kasanın zaten bildiği cihaz (Pavo) verisinden tamamlansın; gün sonunda personelin ladmin'de yaptığı tek
iş fotoğraf yüklemek olsun. Bunun için gövdeye aşağıdaki alanlar eklendi. Hepsi isteğe bağlı ve eklemelidir (`version` 1
kalır); lafmaliyet her birini bozuk gelse de günü reddetmeyecek biçimde okur (`.optional().catch(undefined)`), eski
AsilPOS'ta alanlar yoktur. Tutarlar TL, iki ondalık; kişi adı ve kimliği gitmez. lafmaliyet bunları gün özetinin
(`dayHash`) dışında tutar: aynı günün yeniden gönderimi "Düzeltildi" e-postası açmaz.

- `bankPos.batches[]`: `{ batchNo, at, total, trigger: "otomatik" | "elle", dayClosed }`, bu AsilPOS gününe bağlı bütün
  başarılı (`ok`) Pavo banka gün sonları, eskiden yeniye, en çok 20 (fazlası olursa yeniler kalır). Gün içinde elle
  alınan gün sonu (`dayClosed: false`) ve kapanıştan sonrakiler; `at` AsilPOS'un denediği an (ISO), `total` cihazın
  `grandTotals` TL satırı (bilinmiyorsa `null`). `bankPos` varken hep var: hiçbiri alınamadıysa `[]` (ör. `failed`,
  önceki batch yok). Denetimde gün içinde elle alınan batch 000278 (₺240,00) lafmaliyet'e hiç ulaşmıyordu, yalnız son
  batch 000279 (₺755,00) gidiyordu; günün bankaya gideni ₺995,00'dı. `pavoCard`, `lafposCard` ve `diff` eski
  anlamındadır (yalnız son batch).
- `bankPos.dayCard`: AsilPOS'ta günün bankaya giden bütün kartı (`cardBasis(gün, [])`: Z kartı + kart bahşişi + kartla
  açık hesap tahsilatı − yazarkasadan geçmeyen kart, bahşişiyle − gün kapandıktan sonra cihazda fişi iptal edilen kart).
  Gün açıkken ya da özetsiz `null`. lafmaliyet Banka POS'u Pavo'nun batch'lerinden doldurur ve bununla kıyaslar.
  Kartla açık hesap tahsilatı Pavo'dan çekildi sayılır; başka POS'tan çekildiyse fark çıkar.
- `okc`: yazarkasanın (ÖKC) kendi belgeleri: `{ provider: "pavo" | "tokenx", zReport, docs, cash, card, mealCard,
  other, total, voided: { count, cash, card }, vat: [{ rate, total, vat }] | null }`. Gerçek cihazın (eğitim simülatörü
  değil) belgesi varsa ya da yazarkasa Pavo veya Token'sa gider; cihaz yoksa alan yoktur (hiç `null` değil).
  `provider` günün son gerçek belgesinin cihazı, yoksa ayardaki. `zReport` cihaz mali Z basar mı: Token `true`, Pavo
  `false` (Marina'nın Pavo'su VUK 507, e-Arşiv; satış belgelerinde Z no yok, `z.okcZNo` hep `null`). Pavo istenince
  gün sonunda ayrıntılı bir Z fişi (batch'ler ve Z rakamları) basar (sahip, 24.11.2026; docs/04-YAZARKASA.md §8):
  personel o fişin fotoğrafını lafmaliyet'e ekler, lafmaliyet onu gövdeyle karşılaştırır (lafmaliyet `docs/ASILPOS.md`
  "Gün sonu otomasyonu"). `docs` günün adisyonlarının tamamlanan (`tamamlandi`) cihaz belgeleri. `cash`, `card`,
  `mealCard`, `other`: o belgelerden geçen, iade edilmemiş ödemeler, ödemenin Z alanına göre (online ve diğer
  `other`'da); `total` dördünün toplamı. `voided`: gün kapandıktan sonra cihazda iptal edilen (`fis_iptal`) belgeler,
  yukarıdakilere girmez (aynı gün iptal edilen belgenin ödemesi zaten iadedir, sayıya girer, tutara girmez). Böylece
  `okc.cash = z.cash − offDevice.cash − voided.cash`, `okc.card = z.card − offDevice.card − voided.card`. Kapanmış
  günün fişi cihazda iptal edilince (`okc.void_closed_day`) gün yeniden kuyruğa girer (yeni `revision`, düzeltme
  değil): `okc.voided`, `okc.card` ve `bankPos.dayCard` lafmaliyet'e elle "Gönder" beklemeden ulaşır. `vat` tamamlanan
  belgelerin sepetlerinden, oran başına KDV dahil toplam ve KDV (belge başına yuvarlanır, cihaz gibi); sepet
  okunamazsa `null`. lafmaliyet bu günde yazarkasa alanlarını bundan doldurur (yazarkasa ↔ AsilPOS kıyası böylece
  kendiliğinden tutar; gerçek denetim personelin fotoğrafıdır).
- `offDevice.cardTips`: yazarkasadan geçmeyen (hiçbir cihaz fişinde olmayan) iade edilmemiş kart satışlarının bahşişi
  (`cardBasis`'in batch dışı kısmının bahşişi). `offDevice` ile hep gider. lafmaliyet bankaya beklenen kartı
  (`card − offDevice.card + cardTips + cardCollections`) bununla düzeltir: yoksa yazarkasadan geçmeyen kartın bahşişi
  yanlış bir fark gösterirdi.
- `z.cashTips`: iade edilmemiş nakit satışların bahşişi; `z.cashIn`'in içinde kalır (ayrıca eklenmez). Hep gider (yoksa 0).
- `z.closeNote`: gün sonu ya da föy notu (`business_days.note`, kırpılmış, en çok 200 karakter); boşsa `null`. lafmaliyet
  otomatik raporun notuna ekler.
- `z.methodCounts[]`: `{ name, zField, channel, counted }`, föyde ödeme türü başına yazılan tutarlar (banka POS slipi,
  yemek kartı raporu; `cash_counts` `m:<tür>`). Hiçbiri yazılmadıysa alan yok. lafmaliyet yalnız bilgi olarak Banka POS ve
  Yemek kartı'nın yanında gösterir; Banka POS'u bununla doldurmak sahibin kararıdır (varsayılan: hayır).
- `payments[].kind`: ödeme türünün türü (`"nakit" | "kart" | "yemek" | "havale" | "cari" | "online" | "diger"`; KP-8'den
  `"mobil"`, mobil para, yalnız profili varsayılan olmayan şubede, `zField: "other"`; `payment_methods.kind`): "Diğer"deki
  açık hesap ile havale ada bakmadan ayrılır.
- `collections[]`: `{ name, zField, channel, kind, count, amount }`, siparişsiz iade edilmemiş ödemeler (açık hesap
  tahsilatı) ödeme türüne göre, en çok 200 satır. Hep gider (`[]`). Kart satırlarının toplamı `z.cardCollections`; nakit
  tahsilat `z.cashIn`'in içindedir. Müşteri adı ve kimliği gitmez. Aynı gün iptal edilen tahsilat (KS33; iptal ucu
  yalnız mağazada, `POST /api/cash/collections/:id/void`) burada ve `z`'de yoktur (tahsilat hiç olmamış gibi);
  `refunds[]`'ta `kind: "tahsilat"` ile, nedeniyle gider (KS38). "Aynı gün" açık gündür: Z'si alınıp panele gitmiş
  gün yeniden açılırsa (`POST /api/cash/days/:id/reopen`, yetkili onayıyla) o günün tahsilatı yine iptal edilir; gün yeniden
  kapanınca gövde yeniden açmanın düzeltmesiyle (`correction: { kind: "reopen" }`) öncekinin yerine gider, `collections`,
  `refunds`, `z` ve kart tabanı iptali taşır (bilerek: yeniden açma yetkili bir işlem ve gün yeniden açık). Panel
  tahsilat iptalini ödeme iptallerinin sayısına ve toplamına katmaz, ayrı "Tahsilat iptalleri" olarak gösterir.
- `shiftCounts[]`: `{ at, counted, expected, diff, confirmed }`, günün vardiya sayımları sırayla, en çok 50 (`diff`
  işaretli; gün başından birikir). Hep gider (`[]`). Sayan ve devralan gitmez.
- `discountLines[]`: `{ scope: "order" | "item", posName, type: "percent" | "amount", value, amount, reason }`,
  kapanmış kasa adisyonlarının indirimleri (en çok 2000): adisyon indirimi türüyle (`value` yüzde ya da TL) ve kalem
  indirimi (`posName` `lines` ile aynı ad; AsilPOS kalem indirimini tutar olarak saklar: `type` hep `amount`). `amount`
  uygulanan tutar; `Σ amount = z.discounts`. Hep gider (`[]`). İndirimi yapan gitmez.
- Gövdenin sırası: yeni üst alanlar `cashMoves`'tan sonra, `workedStaffRefs`'ten (sonda kalır) önce.

### 4.10 Pavo'yu beklerken gün sonu e-postası (25 Kasım 2026)

25 Kasım akşamı Marina'nın gün sonu e-postası gitmedi. lafmaliyet e-postayı Pavo'nun sonucunu (`bankPos`) taşıyan gövdeyle
tek seferde gönderir ve ilk gövde sonucsuz gelince bekler. AsilPOS sonucu taşıyan ikinci gövdeyi göndermediğinde gece
beklemeyi bitiren bir tetik yoktu. İki tarafta düzeltildi; eski AsilPOS ile yeni lafmaliyet ve tersi birlikte çalışır.

- **`bankPosPending`** (isteğe bağlı, yalnız Pavo seçiliyken ve gövdede `bankPos` yokken gider): `true` Pavo'nun banka gün
  sonu bu gün için sürüyor ya da kapanışta başlayacak; `false` başlamayacak, atlandı ya da bitti. lafmaliyet `false`'ta
  beklemez, `true`'da en çok 2 dakika bekler; alan yoksa (eski AsilPOS) önceki günün sonucuna bakar.
- **İlk gövde tutulur:** gün kapanınca Pavo'nun otomatik gün sonu başlayacaksa (`autoEodExpected`: Pavo seçili, ayar açık,
  cihaz eşleşmiş ve boş, önceki sonuç belirsiz değil) gövde giden kutusunda en çok `EOD_FIRST_PUSH_HOLD_MS` (150 sn)
  tutulur. Gün sonu bitince (alındı, alınamadı, belirsiz) gün sonucuyla yeniden kuyruğa girer ve **hemen** gönderilir
  (`saveEod`, dakikalık işi beklemez); tutulan gövdenin yerine geçer, lafmaliyet'e tek gövde gider. Gün sonu bitmezse tutulan
  gövde sürenin sonunda `bankPosPending: true` ile gider.
- **Atlanan deneme de gönderilir:** kapanıştaki otomatik deneme atlanırsa (cihaz meşgul, ayar kapalı, eşleşme yok, önceki
  sonuç belirsiz) gün `bankPosPending: false` ile hemen gider; lafmaliyet boşuna beklemez.
- **lafmaliyet tarafı** (lafmaliyet docs/ASILPOS.md "Pavo'yu bekler"): bekleme günün ilk gelişinden sayılır; beklemeye alan
  gönderimin kendi işi süresi içinde sonucu yoklar, gelmezse e-postayı Pavo'suz gönderir (sonuç sonra gelirse kısa Pavo
  e-postası). E-posta hiçbir gece sonraki bir tetiğe kalmaz.

### 4.11 Gün gitmediyse patron bilir (26 Kasım 2026)

25 Kasım teşhisinde iki sessiz yol daha bulundu: ikisinde de gün lafmaliyet'e gitmiyor, e-posta gelmiyor ve kimse
bilmiyordu. İkisi de artık denetim kaydına alarm yazar ve patronun telefonuna bildirim gönderir (Web Push, tür
`lafmaliyet`; Telefon bildirimleri açıkken her zaman, ayrı anahtarı yok, kartta tek satırla yazar; `docs/07-UZAKTAN-ERISIM.md`
§4). Sözleşme değişmez, lafmaliyet'e yeni alan gitmez.

- **Kapanışta gövde kurulamazsa** (`afterDayClosed` → `enqueueDay` → `buildDayPayload` atarsa; `POST /api/cash/day/close`
  ve otomatik gün sonu): gün kapalı kalır ve kapanış 200 döner (önce 500 dönüyordu, gün yine kapanmıştı). Giden kutusuna
  bir şey girmez; denetimde `sync.lafmaliyet_failed` (alarm: gün, Z, hata ve "Kasa › Geçmiş günler › Z › Gönder"),
  patrona "Gün sonu lafmaliyet'e gitmedi (Z n)" bildirimi, kapanış başına bir kez. Ardından gelenler yine çalışır:
  Pavo'nun banka gün sonu (`deviceEndOfDay`) ve kasa farkı bildirimi (önce hiç çağrılmıyordu). Pavo'nun sonucu gelince
  gün yeniden kuyruğa girer (`saveEod`); gövde o zaman kurulabiliyorsa gün yine gider. Entegrasyon'daki "Geçmiş günleri
  gönder" günü gönderilmemiş sayar. Otomatik gün sonunun zamanlayıcısı hatayı yakalar: süreç düşmez, sonraki tur dener.
- **Kalıcı ret** (400, 409, 413, 422; kayıt 365 gün park edilir, kendiliğinden yeniden denenmez): denetimde
  `sync.lafmaliyet_rejected` (alarm, `lastError`'ın tam metni) ve patrona "lafmaliyet gün sonunu reddetti (Z n)"
  bildirimi: gün, nedenin kısası (`pushRejectNotice`, `pushErrorText`'in sınıflandırmasıyla: şube, başka Z ya da sürüm
  farkı) ve yol "Kasa › Geçmiş günler › Z › Gönder" (site gövdeyi 240 karakterde keser; tam metin denetim kaydında).
  Aynı gün ve neden (`pushErrorText`) için bir kez: elle "Gönder" aynı nedenle yine reddedilirse yeniden bildirmez,
  başka nedenle reddedilirse bildirir. Gün lafmaliyet'e ulaşınca (200) o günün anahtarları silinir. Yanıtı beklenirken
  yerine yenisi giren ya da gün yeniden açıldığı için atılan kayıt bildirilmez. Anahtarlar `sync_state`
  `lafmaliyet.alarms`'ta (en yeni 50).
- **Uzun süre gidemeyen gün** (28 Aralık 2026; `bekleyenGunHaberi`, dakikalık iş; yeni istek yalnız haber varken): gün geçici
  hatayla ya da sırada **12 saattir** gidemiyorsa patronun telefonuna "Gün sonu Asil yönetim paneline gidemiyor" bildirimi:
  hangi günden beri kaç gün sonunun beklediği, hiçbir kaydın kaybolmadığı ve ne yapılacağı. Yalnız **10:00 ile 21:00** arasında
  (İstanbul saati): 22:00'de kapanan günün haberi ertesi sabah 10:00'da gelir, gece kimse uyandırılmaz. Haber
  **kesintinindir**, günün değil: 12 saat dolunca bir, **3 gün** dolunca bir kez daha ("… 3 gündür …"), sonra hiç; aradan bir gün gitse ya da
  yeni gün kapansa da yenilenmez. Süre yalnız kasa açıkken ve internet varken işler: kapalı kasa (gece, tatil) hiçbir şey
  denememiştir. Kapanış hatırlatması gibi kuyruğa
  girmez (kuyruk gece boşalabilir, bekleyen haber bayatlar): site yanıt vermezse en sık 5 dakikada bir, o anki durumla yeniden
  denenir. Kesintinin izi (`sync_state` `lafmaliyet.bekleyis`: başlangıcı, işleyen süresi, giden haber) bekleyen gün kalmayınca
  silinir. Kendi nedeniyle bekleyen gün (`gecildi`, §4.2) ayrı
  sayılır, yeni bir kesintinin haberini susturmaz. Denetim kaydına alarm yazılmaz: kayıp yoktur, kasa denemeyi sürdürür.
  Panel bağlantısı, AsilPOS Uzaktan'ı ya da telefon bildirimi olmayan kasada ve internet yokken haber yok. Kalıcı ret, başka
  şube ve para birimi bekleyen günler buraya girmez (onların kendi haberi ve metni var).

### 4.12 Gün sonundan sonra yazarkasa fişinin fotoğrafı (GF1, 1 Aralık 2026)

Sahibin isteği (30 Kasım 2026, 23:00): gün sonu alınınca kasa bilgisayarından da yazarkasanın gün sonu fişinin fotoğrafı
eklenebilsin; ipucu "WhatsApp Web'den masaüstüne alıp ekleyebilirsiniz veya Asil yönetim panelinden telefonunuzdan
ekleyebilirsiniz". Panelin sözleşmesi lafmaliyet `docs/ASILPOS.md` › "Kasanın gün sonu fotoğrafı" (panel #251); kasa
yalnız ona göre gönderir. **Gün sonunu engellemez:** `POST /api/pos/gun`'un gövdesi, giden kutusu ve kapanış değişmedi;
yazarkasa ve ödeme cihazı (Pavo, Beko) akışına dokunulmadı.

- **Kart** (`src/pages/cash/DayClosePhoto.tsx`): gün kapanınca sonuç ekranında, isteğe bağlı. Marina'da (Pavo) "Pavo gün
  sonu fişinin fotoğrafı", Tuzla'da (Token kablolu ya da TokenX Beko) "Beko Z raporunun fotoğrafı" (Z no fotoğraftan
  okunur); ikisinde de sahibin ipucu (`shared/gun-fotografi.ts` › `FOTO_FISI`, `FOTO_IPUCU`). Fiş kasanın kendi yazarkasa
  ayarından seçilir; ayar yoksa panelin `beko` / `etiket` alanından. Dosya seçilir (JPG, PNG, WebP) ya da sürüklenip
  bırakılır, önizleme, "Gönder". "Şimdi değil" kartı kapatır, "Bitti" pencereyi her zaman kapatır. Panel fotoğrafı
  saydıkça "Eklendi (n)". Kart yalnız panel bağlantısı olan kasada, eğitim günü değilse ve kasanın kendi ekranında
  görünür (AsilPOS Uzaktan'da ve demoda yok; `fotoKartiAcik`); yetkisi olmayana (403) hiç görünmez. Fiş dakikalar sonra
  gelebildiği için (Pavo'nun fişi banka gün sonundan sonra basılır, fotoğraf WhatsApp Web'den indirilir) "Bitti"den sonra
  da eklenir: Kasa'nın "Bugünün gün sonu alındı" ekranında "Yazarkasa fişinin fotoğrafını ekle" düğmesi aynı kartı açar
  (`kasa.gun`; ertesi günün açılışına dek). Fotoğraf eklenemeyen durumda (eski panel, son 14 gün dışı, elle rapor,
  panelin saymadığı gün) kart "buradan ekleyebilirsiniz" ipucunu göstermez, yalnız telefon yolunu söyleyen notu. Kart
  açıkken kartın dışına bırakılan dosya pencereyi açmaz (`pencereSurukleme`; kioskta adres çubuğu yok).
- **Küçültme tarayıcıda**, panelin telefondaki kuralıyla (`FOTO_KUCULT`: uzun kenar ≤ 2576 px, ~3,7 MP, JPEG 0,7; ~1,8 MB'ı
  aşarsa 0,6 / 0,5 ve daha küçük ölçü). Kısa kenarı 200 px'ten küçük fotoğraf gönderilmez. Yeniden kodlama EXIF'i (konum)
  da atar.
- **Kasanın ucu:** `GET` ve `POST /api/sync/lafmaliyet/gun/:dayId/fotograf` (`server/routes/sync.ts`; yetki `kasa.gun`,
  yoksa `senkron.yonet`, "Gönder" gibi). Gün kapanmış olmalı (açık gün 409 `day_open`). POST gövdesi `{ gorsel }`
  (base64, öneksiz); gövde sınırı **yalnız bu yolda** 3 MB (`hono/body-limit`; fazlası okunmadan 413). Kasa sunucusunun
  genel bir gövde sınırı yoktu, öteki yollar değişmedi. Sunucu görselin içeriğine bakar (JPEG / PNG / WebP, ≤ 2 MB;
  değilse 422).
- **Panele iletim** (`server/sync/gun-fotografi.ts`): gün sonuyla aynı anahtar ve imza (`signedFetch`, `x-laf-timestamp`,
  `x-laf-signature: v1=…`); anahtar tarayıcıya çıkmaz. Gövde `{ version: 1, date, tur: "kasa-okc", requestId, gonderen,
  sube, gorsel }`; `gonderen` oturumdaki kişinin adı (en çok 80), `sube` kasanın şubesi. Zaman aşımı 60 sn.
- **Tekrar güvenli:** `requestId` kasada fotoğrafın baytlarından, şubeden ve iş gününden türetilir (`fotoIstekKimligi`,
  `k` + 31 onaltılık). Aynı fotoğrafın her yeniden denemesi (yanıt gelmedi, panel meşgul, sayfa yenilendi) aynı kimlikle
  gider, panel ikinci kaydı açmaz; başka fotoğraf başka kimlik. Kuyruk yok: gönderilemeyen fotoğraf telefondan eklenir.
  Yönetici fotoğrafı rapordan kaldırdıktan sonra aynı fotoğraf yeniden gelirse panel yeniden bağlamaz, 200 `yeni: false`
  `durum: "kaldirildi"` döner; kasa bunu "gönderildi" saymaz, kasiyere başka fotoğraf seçmesini ya da telefondan eklemesini
  söyler (`FOTO_METIN.kaldirildi`, panel #251'in ikinci doğrulama düzeltmesi).
- **Durum:** kart açılınca `GET /api/panel/pos/gun-fotografi?date=&sube=` (imzalı, 8 sn). Sonuç sunucuda gün başına 60
  sn saklanır (gönderimde silinir); kart gün sonu panele ulaşmamışken (`gun_yok`, kasada gönderilmemiş), internet yokken
  ya da soru düştüyse (`internet_yok`, `hata`) dakikada bir yeniden sorar (`durumYenileme`), ötekilerde sormaz. Başarılı
  gönderimden sonra kartın durumu "açık"a döner, eski not kalmaz (`gonderimSonrasi`).
  Yanıt: `durum` (`acik`, `gun_yok`, `gun_disi`, `rapor_elle`; kasanın eklediği `eski_panel`, `internet_yok`, `kapali`,
  `hata`), `istenir`, `var`, `etiket`, `beko`, `kalan`, `gonderildi`, `mesaj`.
- **Eski panel:** uç yoksa (404) kart düğmesiz bir not gösterir: "Asil yönetim paneli henüz güncel değil; fotoğrafı
  telefondan Asil yönetim panelinden ekleyin". Hata sayılmaz. **İnternet yok:** "İnternet yok; fotoğrafı sonra telefondan
  ekleyebilirsiniz". Zaman aşımı internet yok sayılmaz: kart durur ve panelin şu an yanıt vermediğini söyler (`hata`);
  gönderimde "yeniden deneyin (aynı fotoğraf iki kez kaydedilmez)" der, çünkü panel kaydetmiş olabilir.
- **Panelin kodları** (`fotoYaniti`): 200 yalnız `ok: true` ve gönderilen günle başarı; 409 `mesgul` → `Retry-After` kadar
  (en çok 10 sn) beklenip aynı kimlikle en çok iki kez yeniden denenir, sürerse "birkaç saniye sonra yeniden deneyin";
  409 `gun_yok` → gün sonu panele ulaşmadıysa giden kutusu dürtülür (vakti gelmemiş kayda, ör. Pavo'yu bekleyen ilk
  gövdeye dokunmaz) ve "birkaç dakika sonra"; ulaştıysa "panel bu günü AsilPOS günü saymıyor"; 409 `gun_disi`,
  `rapor_elle`, `rejected` → panelin kuralı; 429 `bolum_dolu` / `gunluk_sinir` → "Bu gün için fotoğraf sınırı doldu",
  `rate_limited` → "10 dakika sonra"; 413 ve 400 → "Fotoğraf çok büyük ya da okunamadı"; 401 anahtar, 403 `wrong_branch`
  şube metni; 503 `no_storage` ve kasayı hiç kabul etmemiş panelin `not_configured`'ı → telefondan ekleyin (durumda kart
  gizlenir); kasayı daha önce kabul etmiş panelin `not_configured`'ı, 500 ve öteki 5xx → "yanıt vermiyor": kart durur,
  dakikada bir yeniden sorar, aynı fotoğraf aynı gün yeniden denenir (§4.2a). Sonuç kasiyere `{ ok: false, kod, mesaj, yeniden }` olarak döner;
  `yeniden` ise düğme "Yeniden dene" olur.
- **Sürüm uyumu:** yeni kasa ile eski panel 404'ü sade notla karşılar; eski kasa yeni panele hiç istek atmaz. Geri alma:
  kod geri alınır (göç yok); panele gitmiş fotoğraflar panelde kalır.
- **Testler:** `tests/gun-fotografi.test.ts` (sahte panel: imza, gövde, aynı `requestId`, `mesgul`'de yeniden deneme,
  404, internet yok, durum sorusunun zaman aşımı, yetki ve gövde sınırı; hata kodlarının metinleri; kartın Pavo / Beko
  metinleri ve durumları, gönderimden sonraki durum, yeniden sorma, eklenemeyen durumun metni, pencereye bırakma; kartın
  gün sonu sonucuna ve "gün sonu alındı" ekranına aynı koşulla bağlandığı). "Şimdi değil"e basma gibi etkileşim yalnız
  kodla doğrulandı: depoda DOM test kitaplığı yok, e2e kasasında panel bağlantısı olmadığından kart çıkmaz.

### 4.13 Kasada açılmış ürünler panele (K7, HER-ÜRÜN kasa payı, 3 Aralık 2026)

Sahibin isteği: "kasalardaki her ürün ladmin'de görünsün, her şey bağlı olsun". Kasada elle açılmış (kaynağı boş,
`extSource` boş) ürün panelde bilinmez: adı ve fiyatı yalnız kasadadır, gün sonu satırı panelde ancak adla eşlenir.
Kasa bu ürünlerin listesini panele bildirir; panel "Kasada var, panelde yok" listesini ve "Panele al"ı bununla
gösterir (lafmaliyet HER-ÜRÜN panel payı; tasarım lafmaliyet `docs/planlar/kasa-menu-panelden.md` K7/P9). **Kasa hiçbir
ürünü değiştirmez, panele ürün açmaz;** ürünü panelde açmak ve bağlamak panelin işidir.

- **Kanal:** gün sonu gövdesinin (`POST /api/pos/gun`, §4) **yalnız ekleme** alanı `localProducts`. Gün sonu her iki
  şubede, her menü kipinde (`site`, `karma`, `panel`) ve internet yokken giden kutusunda bekleyerek gider; bağlantı
  sorusu (GET) liste taşıyamaz, geçiş raporu (§4f) yalnız `karma` kipinde çıkar. Liste **gönderim anında**
  (`finalBody`) çıkar: yeniden gönderilen eski gün de o anın listesini taşır (`at`). Giden kutusunda saklanmaz.
  Eski panel bilmediği alanı atar (gövde beyaz listeyle okunur); eski kasa alanı göndermez (panel "bilinmiyor" sayar,
  boş liste değil).
- **Biçim:**
  ```
  "localProducts": {
    "version": 1, "at": "2026-12-03T21:12:00.000Z", "total": 23, "truncated": 0, "twins": 1,
    "items": [
      { "id": "01JC…", "name": "Papatya Çayı", "category": "Sıcak İçecekler", "posNames": ["PAPATYA ÇAYI"],
        "price": 90, "priceL": null, "kdv": 10, "active": true, "hidden": false, "twin": null },
      { "id": "01JE…", "name": "Maize Seed", "category": "Seeds", "posNames": ["MAIZE SEED"],
        "price": 300, "priceL": null, "kdv": 0, "taxCode": "A", "active": true, "hidden": false, "twin": null },
      { "id": "01JD…", "name": "LOTUS MAGNOLYA", "category": "Tatlılar", "posNames": ["LOTUS MAGNOLYA"],
        "price": 290, "priceL": null, "kdv": 10, "active": true, "hidden": true,
        "twin": { "source": "laffogato", "name": "Lotus Magnolia", "siteMenuId": "mnu-0123", "panelId": null, "count": 1, "hidden": false } }
    ]
  }
  ```
  `id` kasanın ürün kimliğidir (panel ileride ürünü bununla bağlar); `posNames` gün sonu satırındaki lafmaliyet adları
  (iki boylu üründe M ve L, §3.1 kuralıyla); `price`/`priceL` TL, KDV dahil (gövdenin geri kalanı gibi); `active`
  false: Tükendi; `hidden`: kasa ekranında gizli. Ad en çok 120, kategori 80 karakter. `taxCode` (KP-6b, kasa 0.58.0,
  yalnız ekleme): ürünün vergi kodu, yalnız vergi kodlu şubede (Kenya; kodsuz ürünün kodu orandan çözülmüş, oranı
  profilde olmayan üründe yok). Aynı oranlı muaf (A) ile sıfır oranlı (C) ürün yalnız bununla ayrılır: panel "Panele
  al"da kalemin kodunu buradan almalı, yoksa kasa kodsuz gelen %0'lık panel kalemini C açar. **Yokken:** Türkiye
  kasasında alan hiç gitmez (null olarak da), liste bayt bayt aynı; eski panel alanı atar (kalem şeması beyaz listeyle).
- **Kapsam:** kaynağı boş bütün ürünler (Tükendi ve gizli olanlar dahil, işaretli). Hizmet satırı (`isService`: karaoke,
  etkinlik; panelde ayrı eşlenir), kasanın paket servis için kendi açtığı gizli sistem ürünleri ("Platform ücreti"
  `PLATFORM ÜCRETİ`: gün sonunda hizmet satırı; "Platform ürünü" `PLATFORM ÜRÜNÜ`: eşleşmeyen platform kalemi; satır
  adıyla, `posNameKey`) ve MARINA-İKİZ'in sahibin kararıyla kaldırdığı ya da kasadan kalkacak adları (`KALDIRILAN`,
  `TEMIZLENECEK`, §4h) girmez. Sistem ürünü listeye girseydi panelde "Panele al" çıkar, 0 TL'lik ürün açılırdı.
- **Panelin şemasına uyum:** panel listeyi bütün olarak okur; tek kalem uymazsa liste hiç yazılmaz. Bu yüzden adı ya da
  satır adı yalnız boşluk olan, fiyatı 1.000.000 TL'yi aşan, KDV'si 0–100 tamsayı olmayan ya da kimliği
  `[A-Za-z0-9_-]{1,64}` olmayan ürün girmez; adlar panelin `cleanName`'i gibi sadeleşir (baş/son boşluk, çoklu boşluk);
  ikizin `siteMenuId`/`panelId`'si 40 karakteri aşarsa null gider.
- **İkiz** (§4h, `shared/menu-ikiz.ts` ile aynı kural): aynı adlı (ya da `ELLE_IKIZLER`'deki) siteli ya da panelli
  kopyası olan yerel ürün `twin` taşır: kopyanın kaynağı, adı, site kalemi (`siteMenuId`), panel kalemi (`panelId`,
  panelli kopyada), aynı ada uyan dış ürün sayısı (`count` > 1: belirsiz, elle bakılır) ve kopyanın kasada gizli olup
  olmadığı. **Panel ikizli ürünü "Panele al"la açmamalı** (çift ürün olur); ikiz MARINA-İKİZ'de çözülür (yerel kopya
  gizlenir, `hidden: true`). `twins` bütün listedeki ikizli ürün sayısı.
- **Sıra ve boyut:** görünen ikizsizler önce (adı Türkçe sırayla), sonra ikizliler, en sonda gizliler. En çok 400 ürün
  ve 96 KB; gövdenin tamamı 224 KB'ı (panelin sınırı 256 KB) aşacaksa liste sondan kısalır; `truncated` gitmeyen ürün
  sayısı, `total` hepsi. Boş liste nesnesine bile yer yoksa ya da liste okunamazsa alan hiç gitmez (panel saklanan
  önceki listeyi korur; boş listeyle ezilmez). Gün sonu bu alan yüzünden reddedilmez.
- **Kişisel veri yok:** ürün adı, kategori, satır adı, fiyat, KDV, durum. Açıklama, maliyet, kim açtı gitmez.
- **Geri alma:** kod geri alınır (göç yok); panel alanın yokluğunu "bilinmiyor" sayar.
- **Testler:** `tests/yerel-urunler.test.ts` (sahte panel: alan her gün sonunda, kapsam, platform sistem ürünlerinin
  girmemesi, panel şemasına uymayan kalem, ikiz, sıra, giden kutusunda saklanmama, bütçe ve ürün sınırı).

### 4.14 Kasadan mal girişi (ST1-4k, kasa payı; panel ST1-4b, 4 Aralık 2026)

Faturası panele gelmeyen şubede (Marina; ileride dışarıya satılan işletmeler) yetkili personel teslim aldığı malı kasadan
panelin stok defterine yazar. Sözleşme panelin `docs/ASILPOS.md` › "Kasadan mal girişi (ST1-4b)"; kod
`server/sync/stok-girisi.ts`, `shared/stok-girisi.ts`, ekran `src/pages/admin/MalGirisiAdmin.tsx`.

- **Ekran:** Yönetim › Menü › Mal girişi; yalnız `stok.yonet` (patron ve müdür; Roller'den başka role verilebilir) ve
  yalnız Asil yönetim paneline bağlı kasada (açılış verisinin `lafmaliyetPush`'u; bağlı değilse bölüm menülerde ve komut
  paletinde yok; adresle açılırsa "bağlı değil" notu, panele istek gitmez). Site bağı gerekmez (`siteLinked()` yokken de çalışır). Kurulum modunda giriş gönderilmez (409
  `training_mode`).
- **Malzeme listesi:** imzalı `GET /api/panel/pos/stok/malzemeler?sube=` yalnız ekran açılınca, en sık 5 dakikada bir
  ("Listeyi yenile" en sık 15 sn). Fiyat ve tutar taşımaz; kasada `sync_state` › `stok.malzemeler`'de saklanır: internet
  yokken ekran saklanan listeyle açılır. `faturali: true` ise "Bu şubede mal girişi faturayla yapılır" uyarısı (giriş
  kapanmaz). Panel ucu yoksa (404) ekran notu gösterir.
- **Fatura kalemi uyarısı (`v=2`):** liste isteği sorguda `v=2` der; panel aynı yanıtın sonuna, kasadan kabul ettiği iki gün
  (bugün ve dün) için hangi malzemenin fatura kaleminin stok defterine girdiğini ekler:
  `"faturaKalemleri": [{ "gun": "2026-12-27", "malzemeler": [57] }, { "gun": "2026-12-26", "malzemeler": [] }]`. Kural ve
  veri panelin kendi mal girişi formununkidir. Yalnız gün ve listede zaten olan malzeme kimlikleri: miktar, tutar, tedarikçi,
  fatura numarası, kalem sayısı ya da stok rakamı **yok**. Boş liste "o gün yok", alanın olmaması "bilinmiyor" (eski
  panel, panel o an okuyamadı) demektir. Yeni istek yoktur; yanıtın `version`'ı 1 kalır.
  - *Kasada okunuşu hoşgörülüdür:* dizi olmayan alan yok sayılır, bozuk gün ve bozuk kimlik düşer (en çok 7 gün, günde 5.000
    kimlik); alanın hiçbir değeri listeyi düşürmez. `stok.malzemeler`'de öteki alanların yanında saklanır, alansız yanıt siler.
  - *Ekrana giden:* `GET /api/sync/lafmaliyet/stok/malzemeler` (yalnız `stok.yonet`) `faturaKalemleri`'ni değil, girişin o an
    yazılacağı günü verir: `"faturaUyarisi": { "gun": "2026-12-27", "malzemeler": [57] }`. Gün girişinkiyle aynı işlevden
    (`girisGunu`: açık gün dünse dün) ve her yanıtta, saklanan listeden de yeniden bulunur; o gün listede yoksa alan yoktur.
  - *Ekran:* malzeme seçilince, miktar yazılmadan, satırın altında "Bu gün bu malzemenin fatura kalemi deftere girdi / Giriş 27
    Aralık gününe yazılır. Faturalı malı yeniden girmeyin, iki kez sayılır". Hiçbir düğmeyi kapatmaz, soru sormaz; girişle
    gönderilmez, saklanmaz, denetim kaydına yazılmaz: giriş uyarısız girişle bayt bayt aynıdır (panel bilinmeyen alana 400
    der). `faturali` uyarısından bağımsızdır.
  - *Gün değişince:* ekran açıkken gün kapanır ya da açılırsa, 05:00 geçerse ve ekrana dönülünce uyarı yeni güne geçer:
    `GET /api/sync/lafmaliyet/stok/fatura-uyarisi` (yalnız `stok.yonet`; `{ "faturaUyarisi": … }` ya da `{}`) yalnız kasada saklanan
    listeden okur, panele istek gitmez.
  - *Sınırı:* ekran açılınca liste en çok 5 dakikalıktır (her açılış kasanın sunucusuna sorar, o da eskiyse panele). Açık bırakılan
    ekran listeyi kendiliğinden yenilemez: saatler sonra da açılıştaki listeyledir, o arada gelen fatura ekran yeniden açılınca ya da
    "Listeyi yenile" ile görünür. Listenin yaşı kartın başlığının altında yazar. Kuyrukta bekleyen girişten sonra gelen fatura
    için uyarı yok (panelde de).
- **Giriş:** imzalı `POST /api/panel/pos/stok/giris?sube=`; gövde `sube`, `gun`, `anahtar`, `kisi` (girenin görünen adı,
  en çok 60), `kalemler` (malzeme, miktar, panelin verdiği birim ve çarpan çifti), isteğe bağlı `tedarikci` ve `not`.
  **Tutar yok.** Kalemler kasada saklanan listeyle denetlenir (422). `gun`: açık gün bugünün ya da dünün iş günüyse onun
  tarihi, değilse şu anın iş günü (05:00 kuralı). Şube girişin yapıldığı anınkidir, kayıtta durur.
- **Kuyruk ve tekrar:** giriş önce giden kutusuna (`outbox`, hedef `lafmaliyet-stok`) yazılır, sonra hemen gönderilir.
  Ağ hatası, zaman aşımı ve 5xx artan beklemeyle (30 sn … 30 dk) kendiliğinden yeniden denenir (dakikalık iş, internetin ve
  panelin dönüşü, §4.2a); 429 `Retry-After` kadar; 401, 404, 409 `wrong_branch` ve 503 `not_configured` saatte bir. 400 ve 413
  kalıcıdır (ekranda "Gönderilemedi" ve nedeni; `gun` reddi: girişi panelden yapın; `donem` reddi (panel, mühürlü stok
  dönemi): giriş günü sayımla kapatılmış dönemde, sayımdan önce gelen mal sayımda zaten var, yeniden girilmez; mal
  sayımdan sonra geldiyse panelde bugünün tarihiyle girilir, kasa tarih seçtirmediği için; `malzeme`/`kalemler…` ve
  `birim`: liste yenilenip yeniden girilir; bilinmeyen alan: "girişi kabul etmedi (alan: …)"). Her deneme aynı `anahtar`ı taşır;
  panel tekrarı her denetimden önce yanıtlar (`tekrar: true`), yanıtı yolda kalan giriş ikinci kez yazılmaz. Anahtarı
  arayüz form açılınca üretir (`crypto.getRandomValues`; yerel ağdaki http sayfasında da çalışır): aynı formun ikinci
  basışı kasada da yeni kayıt açmaz. "Şimdi dene" bekleyenleri hemen gönderir.
- **Reddedilen giriş görülene kadar uyarır:** kalıcı ret kayda `response: { reddedildi: true, uyar: true }` yazar. Genel bakış ›
  "Dikkat" bunları sayar (`malRed`): kendiliğinden gitmeyeceğini ve nedenin yerini (Mal girişi › Son girişler) söyler; "yeniden
  girin" demez, çünkü bazı retlerde (`donem`) mal zaten sayılmıştır. Son girişler son 20 kayda ek olarak sayılan her reddi
  gösterir (`yeniRet`). "Reddedilenleri gördüm" (`POST /api/sync/lafmaliyet/stok/girisler/goruldu`, `{ anahtarlar }`, yalnız
  `stok.yonet`) yalnız ekrandaki girişleri kapatır: o arada gelen ret uyarmayı sürdürür, giriş ve nedeni listede kalır. Kimse
  basmazsa uyarı 14 gün sonra kendiliğinden kalkar. Önceki sürümün reddi (`uyar` yok) uyarmaz.
- **Eski sürüm uyumu:** gün sonu ve site gönderenleri kayıtları hedefe göre seçer; eski sürüm (GERİ1 dönüşü) bu hedefi
  okumaz, kayıt dokunulmadan bekler. Göç yok. Eski panel bu uçları bilmez: liste 404, giriş saatte bir yeniden denenir.
  `v`'yi bilmeyen panel onu okumaz: liste bugünkü gibi, uyarı yok. Eski kasa saklanan `faturaKalemleri`'ni okumaz, ilk
  çekiminde düşürür.
- **Mağaza kasası:** bu ekran ve uçları mağazada kapalıdır (`malGirisi` kapısı) ve panel perakende şubesine 409
  `perakende_sube` der. Mağazanın mal kabulü panelin stok belgesidir (§4l), kasadan okutulan da; faturalar mağaza stoğuna
  girmez, orada çift sayım yoktur.
- **Kişisel veri ve günlük:** panele kişi olarak yalnız girenin görünen adı gider. Sunucu günlüğüne yalnız gün, kalem
  sayısı ve sonuç; denetim kaydına kişi, gün ve kalem sayısı (`stok.giris`). Gönderilmiş girişler 60 gün listede kalır.
- **Testler:** `tests/stok-girisi.test.ts` (sahte panel: imza, gövdenin alanları ve tutarsızlığı, aynı anahtar, ağ
  kesikken kuyruk ve tekrar, kalıcı ret, yetki, gün sonu kutusundan ayrılık, kurulum modu); `tests/panel-kesintisi.test.ts`
  (bekleyen ve reddedilen sayısı, "Reddedilenleri gördüm"); `tests/stok-girisi-fatura-uyarisi.test.ts`
  (seviye ve imza, girişin günü, bozuk alan, panel kapalıyken, yetki, girişin değişmediği, önceki sürüm); tarayıcıda `e2e/run.mjs`
  taraması ve `e2e/dil.mjs` (sahte kafe paneli: iki dil, günün değişmesi, ekranın yeniden açılması).

## 4b. Şube kurulumu: lafmaliyet (ladmin) → AsilPOS (26 Kasım 2026)

Yeni şube ladmin'de eklenir, kasası kendiliğinden kurulur (ladmin `docs/ASILPOS.md` › Şube kurulumu):

1. ladmin › Ayarlar › Şubeler'de **yalnız ana yönetici** (`info@nextgenlab.com.tr`) şubeyi e-postasıyla ekler. Şubenin
   panel hesabı açılır, şubeye özel **kurulum bağlantısı** (`https://ladmin.laffogato.net/asilpos/indir/<kod>`, 14 gün,
   tek kurulumluk) şubenin e-postasına gider ve şube hesabının Hesabım sayfasında durur.
2. Bağlantı, kanaldaki genel web kurucusunu (`AsilPOS-Kur.cmd`, `scripts/kasa/windows/kurulum/web-kurucu.ps1`) indirir;
   ladmin içindeki iki boş satırı doldurur: `$KurulumAdresi = '<ladmin kökü>'`, `$KurulumKodu = '<kod>'`. Satırların
   yazımı sözleşmedir (iki depoda testli). Genel kurucuda ikisi boştur, kod taşımaz.
3. Kurucu kodu veri klasörüne yazar: `C:\ProgramData\LafPOS\kurulum-kodu.json` `{ "adres", "kod" }` (UTF-8, BOM'suz).
4. Sunucu açılışta (ve kod durdukça 5 dakikada bir) kodu verir (`server/sync/kurulum-kodu.ts`):

```
POST {adres}/api/asilpos/kurulum   { "kod": "…" }   (404: eski panel, aynısı /api/lafpos/kurulum'a)
200 { "ok": true, "sube": { "id": "kadikoy", "ad": "Kadıköy" },
      "baglanti": { "LAFMALIYET_URL", "LAFMALIYET_SYNC_SECRET", "LAFPOS_CLOUD_URL"?, "LAFPOS_CLOUD_SECRET"?, "LAFFOGATO_URL"?, "LAFFOGATO_SYNC_SECRET"? } }
      (Uzaktan anahtarları telde eski adla; kasa ASILPOS_CLOUD_* adıyla da kabul eder; ayarlar dosyasına yeni adla yazar)
      (yurt dışındaki ya da mağaza şubesinde LAFPOS_CLOUD_SECRET yerine "ASILPOS_CLOUD_SUBE_SECRET": şubenin kendi anahtarı)
404 kod yok · 410 kullanılmış, iptal ya da süresi dolmuş · 400 biçim · 429 çok deneme
```

   - Şube kimliği (`branchId`) `sube.id` olur; lafmaliyet bu kasanın bir gününü kabul ettiyse (şube kilidi) ve kimlik
     farklıysa değişmez, denetime alarm düşer.
   - `baglanti`'dan yalnız bu yedi anahtar, Bağlantı bilgileri'nin kurallarıyla (`checkConnValue`: https, en az 32
     karakterlik anahtar) ayarlar dosyasına yazılır; bekçi sunucuyu yeni ayarlarla yeniden başlatır.
   - Başarıda ve kalıcı hatada (404, 410) dosya `kurulum-kodu.json.kullanildi` olur; internet yoksa kalır, yeniden denenir.
     Durum `sync_state` `kurulum.sube`: son denemenin sonucu. Şubenin panelden gelen adı başarısız ya da kilitli denemede
     de aynı kayıtta kalır (`bilinen`); ad kayıttan doğrudan değil `panelinSubeAdi` ile okunur.
5. AsilPOS Uzaktan'a (Merkez) ilk kayıt kasanın bugünkü şubesinin adını ve kodunu taşır (`sube: { ad, kod }`; kod şube kimliğinin büyük
   harflisi): dükkân bu adla açılır, sahip yine onaylar.

**Sitesiz kurulum (DS-2, 1 Aralık 2026; panel DS-1).** Kurulum kodunun ve Yönetim konsolu hesabıyla bağlamanın
(`POST {adres}/api/asilpos/acilis/bagla`, §4d) 200 yanıtında üst düzeyde iki alan daha gelir (yalnız ekleme; eski panel
göndermez, eski kasa yok sayar):

```
200 { "ok": true, "sube": {…}, "baglanti": {…}, "site": false, "kip": "panel" }
      site: şube siteye bağlı mı (panel siteBagli); kip: şubenin menü kaynağı (site | karma | panel; okunamazsa yok)
      isletme?: işletmenin adı (bugün gönderilmez; gelirse işletme adı ve fiş başlığı onu yazar, gelmezse aşağıdaki sıra)
```

**Kendi adı olmayan mağaza (0.97.0).** Siteye bağlı olmayan ve profili varsayılandan farklı kasada işletme adı sırasıyla
panelin kimliğinden (`kimlik.isletme`), kasada yazılandan, panelin verdiği şube adından gelir; hiçbiri yoksa boştur. "Yazılmamış"
demek ayar satırının olmaması ya da eski varsayılanın kendisidir (0.96.0 ve öncesinin kurulumu). Fiş üstü, fiş altı ve müşteri
ekranının metinleri aynı kuralla okunur. Değer okunurken hesaplanır, kayda yazılmaz: şubenin adı değişince kendiliğinden izler;
`GET /api/admin/settings` böyle alanları `turetilen` listesinde söyler, değiştirilmeden geri gönderilen değer kaydedilmez
(`server/lib/settings.ts` `adsizMagazaAyarlari`). Yazılmamış fiş üstü formda boş alandır, ad silik yazıyla durur; fişte ilk satırı
adın aynısı olan fiş üstünün o satırı basılmaz. Kasa içi asistan işletme adı söylemez (0.144.0; docs/ASISTAN-SES.md). Profili varsayılan kasada (Tuzla, Marina ve siteye bağlı olmayan franchise kafe) hiçbir
değer ve yanıt değişmez.

- Tohum ilk açılışta, kod panele verilmeden ÖNCE koşar (`server/index.ts` `seedIfEmpty`) ve her yeni kasaya
  L'Affogato'nun menüsünü, köşkün masa planını ve karaokeyi yazar; yazdığı satırların kimlikleri `sync_state`
  `kurulum.tohum`'dadır. Yanıt `site: false` derse (`server/sync/sitesiz-kurulum.ts`, kurulum-kodu.ts `apply` içinden)
  ve kasa deneme modunda, hiç adisyon, gün, oda oturumu ya da rezervasyon yokken yalnız bu satırlar kaldırılır: menü boş,
  tek "Salon" bölümü ve 8 masa, karaoke yok; ödeme türleri, istasyonlar, yazıcı ve personel yerinde. Kasada sonradan
  açılan ürünün kategorisi ve masası olan bölüm kalır. Satış yapmış ya da gerçek kullanıma geçmiş kasada ya da temizlik
  işlemi geri döndüyse (ör. tohum ürününe bağlanmış paket platformu eşlemesi) hiçbir şey silinmez, neden `sync_state`
  `kurulum.sitesiz`'e ve denetime (`kurulum.sitesiz`, uyarı: Genel bakış'ta görünür) yazılır (DS-3'ün yolu). Başarılı
  temizlik denetime bilgi olarak yazılır. Temizlik bir kez. Sitenin seçenek grupları (süt, şurup, shot) da tohumla kalkar
  (bilinçli: sitesiz kasada sitenin sabit listesi düzenlenemezdi); panel kipinde siteye bağlı kalem onları bulamazsa
  seçeneksiz açılır, grup kasada açılır. Oda ücretinin yazıldığı gizli "Karaoke odası" ürünü de kalktığından sitesiz
  kasada masa, gizli bir hizmet ürünü yokken odaya çevrilemez (Masa planı).
- `kip: "panel"` ise ve kasada siteden gelen ürün kalmadıysa menünün kaynağı kurulumda `panel` yazılır (denetimde
  `menu.kaynak`; rapor ve yeniden etiketleme gerekmez, §4f). Menü panelden gün açıkken gelir (§4e).
- Fiş altı ve adres hâlâ varsayılandaysa fiş altında site adresi kalmaz, köşkün adresi boşalır. İşletme adı ve fiş
  başlığı yalnız yanıt `isletme` verirse (ve varsayılandaysa) onu yazar: panelde sitesiz şube franchise'tır, marka
  L'Affogato'dur (tasarım K-5, P-15); satılan işletmenin adı DS-8'in işletme profiliyle. Değiştirilmiş ayara dokunulmaz.
- `site: true` (Tuzla, Marina), alan yok (eski panel) ya da tanınmayan değer: bugünkü gibi, tohum aynen kalır, kip
  değişmez (`tests/sitesiz-kurulum-siteli.test.ts`).
- **Mağaza ve yurt dışı ön ayarı (KP-12, 9 Aralık 2026).** Temizlik kurulum ve bağlama yanıtıyla uygulanan şube
  profilini (§4i; `profil` aynı yanıtta, temizlikten önce uygulanır) okur. Profil varsayılan değilse (iş türü `perakende`
  ya da ülke `TR` değil; laffogato sitesine bağlanamaz) yanıt `site` demese de temizlik yapılır ve AYNI tek işlemde:
  mağazada masa ve bölüm yazılmaz (masasız kip), garson ve bar ekranı örnek hesapları kapatılır (kayıt kalır); tohumun
  ödeme türleri (adı, cinsi ve kanalıyla eşleşen dokuzu; kasada sonradan açılan tür kalır) şubenin diliyle Nakit ve Kart
  (`en`: Cash, Card), ülke `KE` iken ayrıca M-Pesa (`kind: "mobil"`, `zField: "other"`) olur; kasada kalan ürünlerden
  oranı profilin listesinde olmayan (Türkiye'nin %10'u Kenya'da) satılmamışsa kaldırılır, satılmışsa satıştan kalkar. Tohumun
  kafeye özgü yerel ürünleri (Karaoke odası, Karaoke kişi başı, Etkinlik ücreti %20; Yenilebilir bardak %10) tohumla zaten
  kalkar: temizlikten sonra kasada profilin listesinde olmayan oranlı satışta ürün yoktur (KP-6a'nın açık noktası).
  Yabancı anahtar ya da disk yüzünden işlem geri dönerse hiçbir şey değişmez (ödeme türleri dahil), neden yukarıdaki gibi
  yazılır. Tohumun kendisi değişmez: kafe ve Türkiye kurulumu bayt bayt aynı (`tests/profil-kapilari-sabit.test.ts`).
  Kayıt: `kurulum.sitesiz`'in `profil` alanı (`{isTuru, ulke}`); denetim iletisi "Şube kurulumu (Nairobi, mağaza, KE): …
  masa yok; ödeme türleri Cash, Card, M-Pesa".
- **Mağazanın hazır metinleri şubenin dilinde (KP-19, 15 Aralık 2026; kasa 0.61.0).** Profili `isTuru: perakende` ve
  `dil: en` olan şubenin kurulumunda, aynı işlemde, fişe ve müşteriye görünen varsayılanlar İngilizce yazılır
  (`onAyarMetinleri`): fiş altı, iptal, indirim, ikram, ödenmez ve zayi nedenleri, boy adları, müşteri ekranının yazıları,
  açık kalan örnek hesapların adı (Owner, Manager, Cashier). Yalnız hâlâ varsayılanında duran ayar değişir. Ayrım şube
  profilinin dilinden, cihazın dilinden değil. Türkçe dilli mağazada ve her kafede yazılan değerler aynıdır; kurulmuş kasada
  veri göçü yok, metinler Yönetim › Ayarlar'dan düzenlenir. Panelin `kimlik.fisAlt`'ı doluysa fiş altının üstüne biner.
  Giriş ekranının örnek PIN listesi de bu adlarla ve tek dildedir: hesabın adı sonradan değişse de İngilizce kalır; örnek
  hesabı tohumun Türkçe adıyla duran (önceki sürümle kurulmuş) mağazada Türkçedir. Ödenmez penceresinin neden önerisi dili
  İngilizce olan her şubede (kurulu kasa ve kafe dahil) neden listesinde duran karşılığıdır; listede karşılığı yoksa öneri
  gelmez (`tests/sitesiz-kurulum.test.ts`, `tests/odenmez-kisi.test.ts`).
- **Sonradan gelen profil kurulumu değiştirmez.** Temizlik bir kez yapılır. Bağlantı sorusuyla (§4b), gün kapanınca
  bekleyen olarak ya da yeniden kurulumla gelen ya da değişen profil, gerçek kullanımdan önce de (gün kapalı, satış yok;
  kilit yalnız gerçek kullanımda, §4i), masalara, ödeme türlerine, ürünlere ve hesaplara dokunmaz. Uygulanan profilin iş
  türü ya da ülkesi kasanın kurulduğundan (ön ayarlı temizliğin profili, yoksa kafe ve Türkiye) başkaysa yöneticiye uyarı
  düşer: denetim kaydı (`kurulum.profil`, uyarı önemiyle: Genel bakış'ta görünür) ve AsilPOS Uzaktan kuruluysa telefon
  bildirimi; aynı durum için bir kez (`sync_state` `kurulum.profil-uyari`), kurulduğu profile dönünce kayıt temizlenir.
  Ekranlar ve uçlar profilin kapılarıyla hemen kapanır (§4i "Perakende ve yurt dışı ön ayarı"); ödeme türleri Yönetim ›
  Ödeme türleri'nde elle düzenlenir (`tests/perakende-kurulum.test.ts`, `tests/perakende-kurulum-sonra.test.ts`).
- Site bağı olmayan kasada (`siteLinked()`: ayarlarda `LAFFOGATO_URL` yok) site öğeleri görünmez: Siparişler'in Online
  sekmesi, Masalar'ın "Online" işareti, Masa planı'nın QR düğmeleri, "Sitedeki masa adı" ve sitenin karaoke ücreti,
  Site ve Asil paneli ekranının iki site kartı (ekranın ve menüdeki bölümün adı "Asil paneli" olur), Ürünler'in site
  metinleri, Genel bakış'ın "Site menüsü" ve "Online siparişler" satırları ve Online karosu, Raporlar'ın Online karosu
  (dönemde online sipariş varsa ikisi de kalır), Seçenekler'in ve Ayarlar'ın site ipuçları, Ayarlar'ın "Ürün kartlarında
  görsel" anahtarı (görsel sitenindir) ve "QR + self servis" modu (seçiliyse kalır), Araçlar › Sesli uyarılar'ın online
  sipariş ve karaoke satırları. AsilPOS Uzaktan › Menüyü düzenle metinleri kasanın özetindeki `laffogatoUrl`'e göre
  (`uzaktanMenuMetinleri`). Taraması `e2e/sitesiz.mjs` (dokuz ekran ve Araçlar çekmecesi; aynı dosyada siteli kasanın
  Online sekmesi, masa QR'ı ve site kartları karşılaştırma olarak).

**Anahtar değişimi (26 Kasım 2026).** Kurulu kasalar Uzaktan ve site bağlantısını da ladmin'den alır
(`server/sync/baglanti-dagitim.ts`): 10 dakikada bir `GET {LAFMALIYET_URL}/api/panel/pos/baglanti?sube=<id>&uygulanan=<sürüm>`
(lafmaliyet anahtarıyla imzalı) → `{ ok, surum, baglanti: { LAFPOS_CLOUD_URL, LAFPOS_CLOUD_SECRET, LAFFOGATO_URL,
LAFFOGATO_SYNC_SECRET } }` (Uzaktan anahtarları telde eski adla; kasa ASILPOS_CLOUD_* adıyla da kabul eder). Değişen
değer bekletilir (`sync_state` `baglanti.bekleyen`) ve **gün kapanınca** (gün açık
değilse hemen) ayarlar dosyasına yazılır, bekçi yeniden başlatır; denetime `settings.connections` (anahtar adları,
değer değil). Yalnız kasada tanımlı bağlantı (adresi dolu) güncellenir: kapalı tutulan site bağlantısı kendiliğinden
açılmaz. Böylece anahtar değiştirmek satış gününü bozmaz (`uygulanan` ladmin'in günlüğünde görünür).

**Şube anahtarı (`ASILPOS_CLOUD_SUBE_SECRET`, 21 Aralık 2026, M-K1, kasa 0.88.0).** Kafelerle ilgisi olmayan şubeye (yurt
dışı ya da mağaza) panel ortak anahtar yerine Uzaktan'ın adresiyle birlikte yalnız şubenin kendi anahtarını gönderebilir;
kurulum kodunun yanıtında da aynı ad. Yalnız ekleme: alan yoksa (kafeler, eski panel) kasada elle girilmiş şube anahtarına
dokunulmaz, eski kasa alanı yok sayar. Adres ve iki anahtardan en az biri gelmezse Uzaktan'ın hiçbir değeri yazılmaz.
Kasadaki öbür satırlara dokunulmaz. Kasa yalnız bu anahtarla Uzaktan'ı tam kullanır (`docs/07-UZAKTAN-ERISIM.md` §6).

**Özellikler (`ozellikler`, 2 Aralık 2026).** Aynı yanıtın isteğe bağlı `ozellikler: { garson: boolean }` alanı (yalnız
ekleme) şubenin Asil yönetim panelindeki "Garson çağır" anahtarını taşır (`server/sync/panel-ozellikler.ts`). Kasa
geçerli (`ok: true`) yanıtta değeri `sync_state`'te (`panel.ozellikler`) saklar; bağlantı değerlerinin aksine gün
kapanışını BEKLEMEZ, hemen geçerlidir (ayarlar dosyasına yazılmaz, yeniden başlatma yok). `garson: false` iken masadan
gelen çağrılar kasada görünmez (§2.3 "Masa çağrıları"). `true`, alan yok (eski panel), boolean olmayan değer ve panel
bağlantısı kurulmamış kasa "açık ya da bilinmiyor": davranış değişmez. Yanıtlı ama geçersiz (`ok: true` değil) ya da
hiç gelmeyen yanıtta (HTTP hatası, ağ yok) son değer kalır; panel bağlantısı kaldırılırsa (adres, anahtar ya da şube yok) saklanan değer yok sayılır. Değer değişince açık ekranlar yenilensin diye bir
`site.call.done` (masasız) yayılır. Yeni istek yok (AGENTS.md kural 6): var olan bağlantı sorusunun yanıtı okunur.

**Kimlik (`kimlik`, 3 Aralık 2026, TUT-1, kasa 0.14.0).** Aynı yanıtın isteğe bağlı `kimlik: { isletme, adres, telefon,
fisUst, fisAlt }` alanı (yalnız ekleme; hepsi metin, her biri isteğe bağlı) şubenin Asil yönetim panelindeki kaydından
işletme adını, adresi, telefonu, fiş üstünü ve fiş altını taşır: Tuzla ve Marina'nın adı ve adresi tek yerden
(`server/sync/panel-kimlik.ts`). Kasa geçerli yanıtta saklar (`sync_state` `panel.kimlik`) ve değerleri yerel ayarın
(Yönetim › Ayarlar › İşletme ve fiş) **üstüne bindirir**; yerel değer silinmez. Gün kapanışını beklemez (yalnız fişte,
başlıkta ve bildirimde görünen yazı). Boş ya da metin olmayan alan "panel bilmiyor" sayılır, yerel değer geçerli; denetim
karakterleri düşer (fiş üstü ve altında satır sonu kalır), uzunluk Ayarlar'ın sınırına kırpılır (ad 60, adres 200,
telefon 30, fiş üstü ve altı 300). Geçerli yanıtta `kimlik` yoksa (eski panel ya da panel kimliği kaldırdı) saklanan
silinir ve yerel değerler geri gelir; geçersiz ya da gelmeyen yanıtta son değer kalır; panel bağlantısı kaldırılırsa
saklanan yok sayılır. Ayarlar ekranı panelden gelen alanı kilitli gösterir ("Asil yönetim panelindeki şube kaydından
gelir"), kayıt ucu o alanı yazmaz (`GET /api/admin/settings` yerel değerleri ve `panelden`i ayrı verir). Değişince
`settings` konusu yayılır. Yeni istek yok. **Adres varsayılanı** boş oldu (eskiden her kasada "Tuzla, İstanbul"); kurulu
kasada (gün ya da adisyon var) adres hiç kaydedilmediyse eski varsayılan bir kez kayda yazılır, fişi değişmez.

**Değişimin sırası (27 Kasım 2026 olayından sonra; `docs/07-UZAKTAN-ERISIM.md` §7).** Eski sıra "ladmin'e yeni değer,
kasalar gece alır, sunucudaki anahtar sonra değişir" iki anı eşlemeyi sahibe bırakıyordu: 26 Kasım'da kasalar gün sonunda
geçti, Uzaktan ve site eski değerde kaldı, kasanın bütün istekleri reddedildi. Artık karşı taraf iki değeri birden kabul
eder: önce Uzaktan'da (Vercel `lafpos`) ve sitede yeni değer şimdiki, eski değer `_ONCEKI` adıyla
(`LAFPOS_CLOUD_SECRET_ONCEKI`; yeni adıyla `ASILPOS_CLOUD_SECRET_ONCEKI` da, ikisi birden tanımlıysa ikisi de sayılır;
sitede `LAFPOS_SYNC_SECRET` adına `_ONCEKI` eklenmiş adla), yeniden yayım; sonra ladmin'de yeni değer; kasalar gün
kapanınca geçer; birkaç gün sonra `_ONCEKI` silinir. Önce karşı taraf: gün kapalıyken kasa yeni değeri 10 dakika içinde
yazar, karşı taraf onu henüz bilmeseydi kasa reddedilirdi.

**Değişimin izlenmesi (ladmin ↔ Uzaktan; 27 Kasım 2026 incelemesi).** ladmin dağıttığı Uzaktan anahtarını şubesiz imzalı
`GET <Uzaktan adresi>/api/uzaktan/anahtarlar` ile sınar (veri vermez, Redis'e dokunmaz). Uzaktan'ın iki ek alanı, ikisi
de sır taşımaz:

```
200 (kasa imzası tuttu)   x-laf-anahtar: simdiki | onceki
                          (onceki: imza yalnız _ONCEKI değerle tuttu; ret, 4xx/5xx ve imzasız yanıtta başlık yok)
GET <Uzaktan adresi>/api/health   (oturumsuz)
200 { "ok": true, "remote": true, "time": …, "onceki": false | true, "oncekiAdlari": ["LAFPOS_CLOUD_SECRET_ONCEKI", "ASILPOS_CLOUD_SECRET_ONCEKI"] }
                          (onceki: ortak anahtarın geçerli bir önceki değeri tanımlı; oncekiAdlari: tanımlı ve
                          geçerli olanların adları, değer değil; çoğu zaman tek ad. Şube
                          anahtarlarınınki girmez. Uzaktan kurulmamışsa false)
```

`onceki` başlığı ladmin'in değerinin yalnız önceki değer olarak kabul edildiğini söyler (ladmin güncellenmemiş: `_ONCEKI`
silinirse kasalar kesilir). Sağlıktaki `onceki: true` bütün kasalar uyguladıktan sonra da duruyorsa `_ONCEKI` unutulmuştur.
Eski Uzaktan (bu alanlardan önceki sürüm) ikisini de göndermez: başlıksız 2xx ve alansız sağlık "bilinmiyor" sayılır.

**Paket servis bağlantıları (29 Kasım 2026).** Sahibin isteği: _"ladmin üzerinden yazalım, bağlantı kursun, otomatik
yansısın"_ ve _"API'sini girer girmez aktifleştir"_. Sahip Trendyol Go ve Yemeksepeti değerlerini panelde (Asil yönetim
paneli) Şube ayarları › Paket servis bağlantıları'na girer; kasa onları **aynı 10 dakikalık bağlantı sorusunun**
yanıtından alır, bağlantıyı sınar ve platformu kendiliğinden açar. Yeni düzenli istek yoktur. Kod:
`server/sync/platform-anahtar.ts` (`applyPanelKeys`), `server/sync/platform-sinama.ts`, `shared/platform-panel.ts`;
kasadaki anlatım `docs/PAKET-PLATFORMLARI.md` "Anahtarlar Asil yönetim panelinden".

_Yanıt (panel → kasa):_ var olan yanıta bir bölüm eklenir.

```
200 { "ok": true, "surum": "…", "baglanti": { … },
      "platform": { "sube": "tuzla", "surum": "<16 onaltılık>", "otomatik": true,
                    "anahtarlar": { "TRENDYOL_SUPPLIER_ID": "…", "TRENDYOL_API_KEY": "…", "TRENDYOL_API_SECRET": "…",
                                    "TRENDYOL_EXECUTOR_EMAIL": "…", "YEMEKSEPETI_REMOTE_ID": "…",
                                    "YEMEKSEPETI_RESTORAN_KODU": "…" } } }
```

- `platform` yalnız imzadaki kasa anahtarının şubesinindir; şubede hiç kayıtlı değer yoksa bölüm hiç gitmez. Kasa `sube`
  kendi şubesi değilse hiçbir şey uygulamaz (ikinci kilit); `anahtarlar` AsilPOS Uzaktan'ın süzgecinden geçer
  (`cleanCloudKeys`: yalnız bu altı ad, dolu ve alanın kuralına uyan; eski panelin gönderebileceği
  `YEMEKSEPETI_MW_URL`, `_USERNAME`, `_PASSWORD` yok sayılır: entegratörün bilgileri yalnız AsilPOS Uzaktan'da).
- `surum` yalnız değerlerin özetidir (`otomatik` özete katılmaz).
- `otomatik`: şubenin "Anahtar gelince platformu kendiliğinden aç" işareti (panelde şube başına, varsayılan açık). Alan
  yoksa (eski panel) kasa `false` sayar: mod değişmez.
- Öncelik platform başınadır: panelde değeri olan platformun bütün değerleri panelden gelir, AsilPOS Uzaktan'ınkiler o
  platformda kullanılmaz; panelde değeri olmayan platform Uzaktan'daki ya da yerel değerlerle sürer.

_Sorgu (kasa → panel):_ kasanın raporu, `sube` ve `uygulanan`'ın yanında dört alan.

```
GET …/api/panel/pos/baglanti?sube=tuzla&uygulanan=<sürüm>&psurum=<16 onaltılık>&pdurum=trendyol:canli:ok,yemeksepeti:kapali:yetki&ksurum=0.13.0&kbuild=1796300000
```

- `kdil`: panelden dili gelmiş kişi sayısı; hiç yokken gönderilmez (§4.8 "Kişi dilleri").
- `ksurum`, `kbuild` (0.13.0, TUT-1): kasanın kurulu sürüm adı (en çok 40 karakter) ve derlemesi (commit zamanı, saniye;
  bilinmiyorsa gönderilmez). Panel geride kalan kasayı bununla görür; karar derlemeye bakar, sürüm adı yalnız görünür.
  Eski kasa göndermez: panel o zaman "geride" demez (iddia yok).

- `psurum`: kasanın uyguladığı `platform.surum`. Kasa panelden değer almadıysa `psurum` da `pdurum` da gönderilmez
  (eski panel bu alanları hiç görmez).
- `pdurum`: yalnız değerleri panelden gelen platformlar, virgülle ayrılmış `<platform>:<mod>:<sonuc>`.
  platform `trendyol` | `yemeksepeti`; mod `kapali` | `deneme` | `canli`; sonuc:

  | Kod | Anlamı | Kasa yeniden dener mi |
  | --- | --- | --- |
  | `ok` | bağlantı sınandı, platform bilgileri kabul etti | hayır |
  | `bekliyor` | henüz sınanmadı (değer bu soruda geldi; sonuç sonraki soruda) | evet, her soruda |
  | `yetki` | platform bilgileri reddetti (401, 403) | yeni değer gelene dek hayır |
  | `merkez` | (Yemeksepeti) entegratörün bilgileri AsilPOS Uzaktan'da tanımlı değil | evet, her soruda |
  | `kayit` | (Yemeksepeti) POS kimliği başka şubeye kayıtlı | yeni değer gelene dek hayır |
  | `ag` | platforma ulaşılamadı (ağ, zaman aşımı, 408, 429, 5xx, beklenen biçimde olmayan yanıt) | evet, her soruda (10 dk) |
  | `eksik` | zorunlu alan eksik: bağlantı tanımlı değil, istek atılmadı (Yemeksepeti'nde AsilPOS Uzaktan'ın kurulu olmaması da) | yeni değer gelene dek hayır |
  | `hata` | başka hata (400, 404 gibi) | yeni değer gelene dek hayır |
  | `elle` | sınama geçmişti, platform kasada elle kapatıldı; kendiliğinden yeniden açılmaz | hayır |

- Sorguya değer, anahtar ya da serbest hata metni girmez: yalnız bu sabit kodlar. Panel `psurum`'u `^[0-9a-f]{16}$`,
  `pdurum`'u en çok 200 karakter ve öğe başına `^(trendyol|yemeksepeti):(kapali|deneme|canli):(ok|bekliyor|yetki|ag|eksik|hata|elle)$`
  ile doğrular; bozuk öğe yok sayılır, istek yine 200 döner.
- İki yönde eski sürüm: imza gönderilen adresin tamamını kapsar (kasa yeni alanları da imzalar), eski panel bilmediği
  alanı okumaz (yalnız `sube` ve `uygulanan`); eski kasa yanıttaki `platform`'u okumaz (`dagitimFarki` yalnız `ok`,
  `surum`, `baglanti`).

_Kasa davranışı:_

1. **Uygulama.** Değerler yerel kopyaya (`platform-anahtarlari.json`, 0600; veritabanına ve yedeğe girmez) yazılır,
   değişen platformun bağdaştırıcısı hemen yeniden kurulur; gün sonu beklenmez, sunucu yeniden başlamaz. Denetim kaydı
   `ayar.platform-anahtar` (alan adları ve "kaynak: Asil yönetim paneli"; değer değil).
2. **Sınama.** Bir platformun değerleri ilk kez gelince ya da değişince (o platformun değerlerinin parmak izi değişti)
   kasa platforma **tek, yan etkisiz** istek atar (zaman aşımı 5 sn):
   - Trendyol Go: yoklamanın ilk isteğinin aynısı, tek sayfa: `GET /integrator/order/meal/suppliers/{satıcı no}/packages`
     (`packageStatuses=Created`, son 10 dakikanın değişiklik penceresi). Yalnız okur; dönen paket kasaya yazılmaz (onu
     yoklama alır). Sınama geçtiyse yoklamanın isteği de geçer: aynı adres, aynı kimlik, aynı sorgu.
   - Yemeksepeti: middleware'e giriş, `POST {middleware}/v2/login` (yanıtı 200, 401, 500 ya da 502). Jeton alır;
     siparişe, gelen kutusuna ve restoranın açık/kapalı durumuna dokunmaz. Restoranın POS kimliği bu istekle sınanmaz
     (giriş onu sormaz) ve aktarıcıya (AsilPOS Uzaktan) gidilmez: ikisi ilk siparişte ve yoklamada görünür.
   - Var olan yoklama (`poll`) sınama için kullanılmaz: Trendyol Go'da iki ayrı liste okur ve sipariş kaydı açar,
     Yemeksepeti'nde platforma değil aktarıcıya gider (platformun kimliğini sınamaz).
   Parmak izi değer taşımayan kısa özettir (HMAC-SHA256'nın ilk 16 onaltılığı; anahtarı kasaya özgü, yalnız yerel
   dosyada duran tuz). Durum `sync_state` `platform.panel`'dedir: parmak izi, sonuç kodu, zaman, iki işaret.
3. **Kendiliğinden açma.** Sınama geçti, `otomatik` açık ve platform Kapalı ise mod Canlı olur (elle geçişin koşulları:
   bağdaştırıcı var ve tanımlı; ayar, denetim kaydı ve olay tek işlemde). Denetim kaydı `platform.settings`, uyarı:
   "Trendyol Go kendiliğinden açıldı: Asil yönetim panelinden anahtar geldi, bağlantı sınandı". Karar parmak izi başına
   **bir kez** verilir: sahip kasada kapatırsa sonraki sorularda yeniden açılmaz (rapor `elle`). Yeniden açmak: kasada
   elle açmak ya da panelde değeri değiştirip kaydetmek (değişen değer yeni denemedir). Deneme modundaki ya da zaten
   Canlı olan platformun modu değişmez; `otomatik` kapalıyken de sınanır ve raporlanır, mod değişmez (işaret sonradan
   açılsa da aynı değerlerle açılmaz).
4. **Sınama geçmezse** mod değişmez; neden kasada Yönetim › Paket platformları'nda ve Bağlantı bilgileri'ndeki platform
   kartında sade Türkçe görünür, panele `pdurum` ile gider. Sonuç değişince denetim kaydı `ayar.platform-sinama`
   (sahibin düzeltmesi gerekenler uyarı); platformun hata metni saklanmaz.
5. **Panelden silinince** kasa o platformda AsilPOS Uzaktan'daki ya da yerel değerlere döner. Kalan değerlerle bağlantı
   tanımlı değilse ve platform Canlı ise Kapalı yapılır ("Trendyol Go kendiliğinden kapatıldı: anahtarlar Asil yönetim
   panelinden silindi"). Değerler yeniden girilirse ilk kez gelmiş sayılır. Yanıtta `platform` bölümünün olmaması
   "silindi" demektir: panel eski sürüme döndürülürse kasalar panelden gelen değerleri bırakır.
6. **Panelden şimdi al.** Yönetim › Bağlantı bilgileri'nde Trendyol Go ve Yemeksepeti kartlarındaki düğme bağlantı
   sorusunu bir kez hemen sorar, değerleri uygular ve panelden gelen platformları yeniden sınar (sonucu bekler, ekranda
   gösterir): `POST /api/admin/baglanti/panelden-al`, yalnız patron, en sık 30 saniyede bir (429). Bekleyen Uzaktan ve
   site anahtarlarını yazmaz (onlar gün kapanınca, zamanlayıcının turunda).
7. **Satış etkilenmez.** Sınama bağlantı turunun ardından arka planda koşar; hata yutulur ve duruma yazılır. Kasa
   internetsizken ya da panel 5xx verirken tur sessizce geçer; `ag` sonucu eldeki değerlerle sonraki turda yeniden
   denenir (panel yanıt vermese de).

**Çok şube:** panel şubeyi kasanın anahtarından tanır (§4 "Şube"): her şubenin kasası kendi kurulum koduyla (ya da kasa
açılışında ladmin girişiyle, §4d) kendi anahtarını alır. Yanlış şubeyle gelen gün `wrong_branch` ile kasada bekler,
günde bir yeniden denenir (§4c).

**Kurulum kodunun eklemeleri (28 Kasım 2026, §4d).** İstek `{ kod, surum }` olduğu gibi kalır; yeni kasa (gerçek
kullanımda olmayan, §4d "Kapı") ek olarak üst düzeyde `kimlik` ve gerçek kullanım başlamadıysa `acikAnahtar` gönderir.
Panel başarıda şubenin kasa kaydını yazar; açık anahtar geldiyse ve şubenin ilk personeli ayarlıysa 200 yanıtına
`personel` girer (§4d "İlk personel"). Eski panel bilinmeyen alanı yok sayar; canlı kasanın isteği bugünküyle aynı.

## 4c. Çok şubeli kasa (27 Kasım 2026)

Sahibin kararı (26–27 Kasım 2026): her fiziksel şubenin kendi AsilPOS kasası olabilir. Panel (ladmin) şubeyi kasanın
kendi imza anahtarından tanır (lafmaliyet `docs/ASILPOS.md` › Şubeler, göç 0099). Kasanın tarafı
`server/lib/sube.ts` ve `server/sync/sube-degisti.ts`'te; ekranın ortak metni `shared/sube.ts` `SUBE_YOK_METNI`.

- **Şubesiz yeni kurulum.** Yeni kurulum şube kimliği olmadan açılır (`branchId: null`; eskiden varsayılan `marina`).
  Şubeyi ladmin'in kurulum bağlantısı verir (§4b) ya da patron Yönetim › Ayarlar ve yedek › Şube kimliği'ne yazar.
  Tarayıcı demosu Marina'nın kasasıdır.
- **Eski kasa Marina olarak sürer.** Açılışta, göçlerden hemen sonra, veritabanı başına bir kez: şube satırı yok ama
  kasanın geçmişi varsa (iş günü, eğitim günü dahil; lafmaliyet'in kabul ettiği gün sonu; gerçek kullanım işareti
  `liveSince`) `marina` kalıcı yazılır, denetime `settings.branchId` düşer (`eskiKasaSubesiniYaz`). Şube satırı olan
  kasaya dokunulmaz. Sonuç ne olursa olsun `sync_state` `sube.eskiKasaDenetimi` işareti aynı işlemde yazılır ve denetim
  bir daha yapılmaz: yalnız çok şubeli sürümden önceki veritabanı (yükseltilen kasa, geri yüklenen eski yedek) denetlenir.
  Yeni kasa ilk açılışta, veritabanı boşken işaretlenir; sonra açtığı deneme günü ya da gerçek kullanımı onu Marina
  yapmaz (bağlantılar yazılınca, güncellemede ya da elektrik kesilince yeniden açılsa da), şubesi kurulumdan gelir.
- **Şube belli olana dek şubeye bağlı senkron bekler**, hata döngüsüne girmez: lafmaliyet gün sonu (gün giden kutusunda
  bekler), devir, ModPOS dönemi, personel listesi, bağlantı dağıtımı (`/api/panel/pos/baglanti`), sitenin imzalı uçları
  (siparişler, sürüm sinyali, Tükendi, masa çağrıları, karaoke, panel menüsü) ve platform anahtarları istek atmaz. Elle
  işlemler (Gönder, Geçmiş günleri gönder, ModPOS dönemini çek, personel listesi, karaokeyi yenile) 409 `no_branch` ile
  ne yapılacağını söyler; Entegrasyon (`lafmaliyet.branch: null`), Bağlantı bilgileri ve Ayarlar aynı metni gösterir.
  Maliyet ve gider kategorileri şubeye bağlı değildir, sorulmaya devam eder; herkese açık menü de şubesizdir.
- **Şube değişince ya da ilk kez belli olunca** (Ayarlar, ladmin kurulumu): eski şubenin devri (`sync_state`
  `lafmaliyet.devir`) ve personel listesi bırakılır, platform anahtarları yeni şube için hemen çekilir
  (`platformKeysBranchChanged`; kurulumdan sonra da), şube retiyle bekleyen günler ve şubesizken biriken günler hemen
  gönderilir.
- **Devir şubeli** (§4.6): `GET /api/panel/pos/devir?date=…&sube=<şube>`. Bugünkü panel `sube`'yi görmezden gelir ve
  yanıtında şube yoktur: yanıt alınır. Çok şubeli panel yanıtta `sube`'yi geri söylerse ve kasanınkinden farklıysa değer
  alınmaz, önceki kalır, hata yazılır; 409 `wrong_branch` da öyle. Devrin durumu okunduğu şubeyi taşır (`sube`); başka
  şubeninki ve başka şubeyle gönderilmiş günün gün sonu yanıtındaki devir öneride kullanılmaz (yerel sayım geçer).
- **İsteğe bağlı `?sube`:** `GET /api/panel/pos/urunler` ve `/api/panel/pos/gider-kategorileri` şube belliyse sorguda
  şubeyi taşır (imzaya girer; panel şubeyi anahtardan tanır, sorgudaki yalnız denetimdir). `modpos-gunler`, `personel`
  ve `baglanti` zaten taşıyordu.
- **409 `wrong_branch` günde bir yeniden** (§4.2): gün sonu reti park edilmez; kayıt `response: { "parked":
  "wrong_branch" }` işaretiyle 24 saat sonra yeniden denenir, kasanın şubesi değişince hemen (`retryWrongBranch`).
  Şube aynı kalıp lafmaliyet anahtarı (ya da adresi) değişince de hemen: ladmin'in yeni kurulum bağlantısı aynı şubeye
  kendi anahtarını verir ya da patron anahtarı Bağlantı bilgileri'nden veya ayarlar dosyasından değiştirir. Anahtar
  yalnız açılışta okunduğu için bunu yeni anahtarla açılan sunucu yapar (`lafmaliyetBaglantisiDegisti`, zamanlayıcılardan
  önce); `sync_state` `lafmaliyet.baglantiIzi` bağlantının kısa özetini tutar, anahtarın kendisini değil. Panel şubeyi bu
  kasanın anahtarına bağlayınca bekleyen günler elle "Gönder"e kalmadan gider. Öbür kalıcı retler (400, 409 `z_conflict`,
  413, 422) eskisi gibi park edilir.
- **Bildirim ve gün sonu başlığı şubenin adını taşır:** bildirimin `shop`'u ve WhatsApp gün sonu metninin başlığı işletme
  adı ve şube ("L'Affogato Marina"; işletme adı şubeyi zaten içeriyorsa eklenmez). Şubenin adı ladmin kurulumundan,
  yoksa kimlikten ("marina" → "Marina"); açılış verisinde `branchName`.
- **Başka şubenin yedeği yüklenmez:** buluttan geri yüklemede şubesi belli kasa yedeğin şubesini okur (ayar satırı;
  satır yoksa açılıştaki kuralla: eski kasa denetimi yapılmış yedek şubesiz, denetimsiz eski yedekte geçmiş varsa
  `marina`); başka şubeninse 409 `wrong_branch`, hazır dosya bırakılmaz. Şubesiz kasa ve
  şubesi okunamayan yedek serbest (yeni bilgisayara kendi yedeğini yüklemek).
- **Merkez kapalıyken uyarı:** `ASILPOS_MERKEZ_URL=0` iken Uzaktan özet, rapor ve yedekleri bütün kasaların ortak
  `default` dükkânına yazar; Marina dışındaki şubenin kasası Yönetim › Bağlantı bilgileri › Şube kurulumu'nda uyarı görür.
- **Bağlantı bilgileri › Şube kurulumu:** kasanın şubesi, ladmin'e verilmeyi bekleyen kurulum kodu, son denemenin saati
  ve hatası (kalıcıysa yeni bağlantı gerekir, geçiciyse 5 dakikada bir yeniden denenir) ve Merkez uyarısı.
  `GET /api/admin/baglanti` `kurulum: { sube, subeAdi, kodBekliyor, durum, merkezUyarisi }` (kod ve anahtar dönmez).
- **Tel bugünkü panelle aynı:** gövde, alanlar ve anahtar değişmedi; eklenen yalnız sorgudaki `sube` (bugünkü panel
  görmezden gelir) ve yanıtta isteğe bağlı `sube`. Testler `tests/cok-sube-kasa.test.ts`, `tests/cok-sube-eski-kasa.test.ts`.
- **Kalan:** isteğe bağlı `x-laf-sube` başlığı yok; ModPOS döneminin önbelleği şube değişince silinmez (yanıtın şubesi
  zaten denetlenir). Site deposunda: yeni şubenin sitenin şube listesine eklenmesi (`SITE_SUBELER_ENV`,
  `shared/eski-adlar.ts`) ve herkese açık menünün şubeye göre ayrılması.

## 4d. Kasa açılışı: ladmin girişi ve şube seçimi (28 Kasım 2026)

Sahibin isteği: yeni şubenin bilgisayarına kurulan kasa deneme modundan çıkarken asıl yöneticinin e-postasını ve
parolasını sorsun, birden fazla şube varsa şube seçtirsin; **kurulu şubeye geçiş olmasın** (bilgisayar değişikliği yalnız
Yönetim konsolundan, asıl yöneticinin "Kasayı serbest bırak" işlemiyle). Panelin sözleşmesi lafmaliyet `docs/ASILPOS.md`
› "Kasa açılışı" (üç uç; kasadan devralma yok). Kasa tarafı `server/sync/ladmin-acilis.ts` (giriş, bağlama, erteleme,
kapı), `server/sync/acilis-kasa.ts` (yerel koşullar, kasanın kimliği, ilk personelin çözülmesi, teslim),
`server/services/ilk-personel.ts` (ilk personelin hesaplara yazılması), pencere `src/components/admin/AcilisAdimlari.tsx`
ve `DenemeCard.tsx`.

**Kapı.** Yeni akış yalnız şu koşulların hepsi doğruysa devrededir: kasa gerçek kullanıma geçmemiş (`liveSince` yok) ya
da doğrulaması "bekliyor" (bu kaydı yalnız yeni akış yazar); şube kilitli değil (lafmaliyet bir gün kabul etmemiş);
gerçek gün yok (`trainingDay = false` kapanmış gün; doğrulaması "bekliyor" olan kasada bu koşul aranmaz, şube
bağlanana dek hatırlatma sürer); eski kasa işareti yazılı değil (`sube.eskiKasaDenetimi.yazildi`);
tarayıcı demosu değil; panelin açılış ucu yanıt veriyor. Panel, pencere açılınca (`GET /api/admin/acilis`, patronun
işlemi; zamanlayıcı yok) bir kez yoklanır: giriş ucuna boş gövde gider, panel 400 `gecersiz` (kendi JSON'u) dönerse
"var", JSON'u olmayan 404 (eski panel) ya da başka yanıt "yok", ağ hatası ve 5xx "ağ". Yoklamanın sonucu bellekte 2
dakika durur. Kapı kapalıysa uçlar `{ gerekli: false }` döner, ağa çıkmaz; "Denemeyi bitir", "Geçişi tamamla",
açılış verisi ve Ayarlar bugünkü gibidir. Zaten gerçek kullanımda olan kasa (Marina) en az iki koşulu bozar (gerçek
kullanım, şube kilidi, gerçek gün; eski kasa işareti): `tests/acilis-marina.test.ts` dört hâli ayrı ayrı sınar (sıfır
ağ çağrısı, yanıtların alanları bugünküyle aynı). "Denemeyi bitir" ağa hiç çıkmaz: pencerenin yoklamasını okur; yoklama
yoksa (eski arayüz, doğrudan API) bugünkü gibi biter.

**Uçlar** (yalnız patron, `ayar.yonet`; yazan uçlar PIN onay kilidindeyken çalışmaz):

```
GET  /api/admin/acilis        → { gerekli: false } | { gerekli: true, adim: "giris"|"sube"|"hazir"|"bekliyor", adres,
                                ertelenebilir, agHatasi, kisi, subeler, sube, yenidenBasliyor, canli, ilkPersonel? }
POST /api/admin/acilis/giris  { eposta, parola, kod?, adres? } → adim "sube" | { ikiAdim: true, mesaj }
POST /api/admin/acilis/bagla  { sube }                          → adim "hazir"
POST /api/admin/acilis/ertele                                   → adim "bekliyor" (yalnız son deneme ağ hatasıyla bittiyse)
POST /api/admin/deneme/bitir  (var olan uç) kapı açık ve doğrulama yoksa 409 ladmin_gerekli { ertelenebilir }
```

- **Adres:** `LAFMALIYET_URL`, yoksa kurulum kodu dosyasındaki adres (kullanılmış dosyada da), yoksa yerleşik
  `https://ladmin.laffogato.net` (`shared/baglanti.ts` `VARSAYILAN_PANEL_ADRESI`). Pencereden değiştirilebilir (https;
  yerel ağda http; yönetim konsolunun adresi olamaz); değiştirilen adres yalnız giriş ve bağlamada kullanılır.
- **Kasanın kimliği** (`kasa: { kimlik, surum?, acikAnahtar? }`): Merkez kurulum kimliği (`merkez.kimlik.id`), yoksa
  bir kez üretilip `sync_state` `kasa.kimlik`'te tutulan kimlik. `acikAnahtar` Uzaktan yönetimin RSA-OAEP anahtar çiftinin
  açık yarısıdır (`server/sync/kontrol.ts`); yalnız bağlamada ve gerçek kullanım başlamadıysa gider.
- **İmza:** kasa bir şubenin anahtarını taşıyorsa (`LAFMALIYET_SYNC_SECRET`) giriş ve bağlama bugünkü imzayla da
  imzalanır; panel "bu kasa" der. Bu kasanın şubesi listede varsa yalnız o seçilebilir (kasa başka şubeye taşınmaz).
- **Belirteç** yalnız sunucunun belleğinde, kasa oturumuna (PIN girişi) bağlı, 15 dakika; pencereye dönmez. Parola
  yalnız istekte ve pencerenin belleğinde (iki adımlı kod sorulursa yeniden gönderilir). Parola, belirteç ve düz PIN
  günlüğe, denetim kaydına, `sync_state`'e ve ayarlar dosyasına yazılmaz (testli).
- **Bağlama:** panelin 200 yanıtı kurulum kodunun yanıtıyla aynı biçimdedir; `readRedeemAnswer` ve kurulum kodunun
  yazma yolu (`kurulumuUygula`: şube kimliği, ayarlar dosyası, denetim, `subeDegisti`) kullanılır. Önce doğrulama kaydı
  (`sync_state` `acilis.dogrulama` = `{ sube: { id, ad }, at, kisi }`) ve ilk personelin özetleri yazılır, sonra
  bağlantılar: ayarlar dosyası değişince bekçi sunucuyu yeniden başlatır, pencere kaldığı adımdan (`hazir`) sürer ve
  yeniden başlama bitene dek "Denemeyi bitir"i kilitli tutar. Kurulu şube her zaman 409: satır griye döner ("Kurulu:
  değiştirmek için Yönetim konsolu"), kasa bağlanmaz.
- **Hata cümleleri:** panelin kodları kasada okunur cümleye çevrilir (kasa 401 dönmez, oturum düşmez): yanlış parola
  422 `ladmin_hatali`, iki adımlı kod 422 `ladmin_kod_hatali`, kilit 429 `ladmin_kilitli` (panelin süresiyle), IP sınırı
  429 `ladmin_cok_deneme`, asıl yönetici değil 403 `ladmin_asil_degil`, iki adımlı kurulmalı 403
  `ladmin_iki_adim_kurulmali`, oturum doldu 409 `ladmin_oturum_doldu`, zaten kurulu 409 `ladmin_zaten_kurulu`, şube
  hazır değil ya da kapalı 409 `ladmin_sube_secilemez`, panel hatası 502, ağ hatası 503 `ladmin_ulasilamadi`
  (`ertelenebilir`).
- **İnternet yokken:** açılış engellenmez. Son deneme ağ hatasıyla bittiyse "Sonraya bırak" doğrulamayı
  `{ bekliyor: true, at, kisi }` yazar; "Denemeyi bitir" geçer, kabukta patrona "ladmin doğrulaması bekliyor" şeridi kalır
  (açılış verisinde `integrations.acilisBekliyor`, yalnız o durumda). Şeridin "Bağla"sı giriş ve şube adımını açar;
  bağlanınca şerit kalkar. Sonraya bırakılmış kasada kapı ilk gerçek gün kapanınca kapanmaz, şerit kalır ve kasa sonradan
  bağlanabilir (`yeniKasa`, `tests/ladmin-acilis.test.ts`); canlıya geçtikten sonra bağlanan kasaya ilk personel inmez,
  PIN'ler kasada verilir. Kapı şube kilitlenince (panel bir günü kabul etti) kapanır, şerit de kalkar.
- **Şube kimliği:** ladmin'le bağlanan kasada Yönetim › Ayarlar › Şube kimliği elle değişmez (409 `branch_managed`,
  "Değiştirmek için Yönetim konsolu"; `GET /api/admin/settings/branch-lock` `ladmin: { sube }`). Bağlanmamış kasada
  (Marina) bugünkü kural.

**İlk personel.** Panel bağlama (ya da kurulum kodu) yanıtına isteğe bağlı `personel: [{ rol: "patron"|"mudur"|"kasiyer",
ad, pin, dil? }]` koyar; `pin` kasanın açık anahtarıyla RSA-OAEP (SHA-256) şifreli, base64. `dil` (`tr` | `en`) yalnız
panelde seçildiyse gelir ve kişinin ekran dili olur; yoksa hesabın diline dokunulmaz, eski kasa alanı okumaz.
Kasa her PIN'i çözer, kuralları yeniden denetler (4-6 rakam, örnek PIN değil, tek rakamın tekrarı değil, üçü farklı; ad en çok 40 karakter), hemen
kendi PIN özetiyle özetler ve yalnız özeti tutar (`sync_state` `acilis.personel`). Sonra panele şubenin yeni anahtarıyla
imzalı teslim onayı gider (`POST /api/asilpos/acilis/teslim`, `{ "tamam": true }`); gidemezse `acilis.teslim` kalır,
sunucu sonraki açılışta bir kez yeniden dener (kayıt yoksa istek yok). Uygulama anı "Denemeyi bitir" ya da "Geçişi
tamamla"nın işlemidir, denetim kaydı silindikten sonra ve örnek PIN'li hesaplar kapanmadan önce: Patron işlemi yapan
patron hesabına, Müdür örnek PIN'li Müdür satırına, Barista örnek PIN'li Kasa (`kasiyer`) satırına yazılır (ad ve PIN;
hesap açık kalır, eski oturumu kapanır). O rolde örnek PIN'li satır kalmadıysa kasadaki geçerli, panelinki atlanır;
PIN başka bir hesabın PIN'iyle aynıysa kişi atlanır (kimde olduğu söylenmez); pencere atlananları nedenleriyle
gösterir. Bekleyen patron PIN'i işlenecekse yeni PIN zorunlu değil; patron yeni PIN yazarsa o geçer. Garson ve Bar ekranı
bugünkü gibi kapanır. Denetime `personel.ilk`: "ladmin'den ilk personel işlendi: Patron (ad), Müdür (ad), Barista (ad)"
(PIN, özet ve şifreli metin yok). Gerçek kullanımdan sonra bağlanan kasaya personel inmez (açık anahtar gitmez).

**Testler:** `tests/ladmin-acilis.test.ts` (sahte panel: kapı, eski panel, giriş hataları, iki adımlı, şube listesi,
kurulu şube, belirtecin süresi ve oturumu, internet yokken erteleme ve şerit, canlıdan sonra bağlama, imza, Şube kimliği
kilidi, sırlar), `tests/acilis-marina.test.ts` (dört canlı kasa hâli ve eski panel), `tests/ilk-personel.test.ts`
(kurulum kodu, teslim, kurallar, uygulama ve giriş). Sahte panel `tests/sahte-ladmin.ts`. Uçtan uca: `e2e/acilis.mjs`
aynı sahte paneli gerçek HTTP ile sunar; kasa gerçek sunucu, pencere gerçek tarayıcıdır ve bekçinin yeniden başlatmasını
akış yapar (ayarlar dosyasını okuyup sunucuyu aynı veri klasörüyle yeniden açar). Üç senaryo: internet varken giriş, iki
adımlı kod, şube, bağlantılar, yeniden başlama ve ilk personel; internet yokken sonraya bırakma, şerit ve sonradan
bağlama; Ayarlar'daki kartın yolu ve atlanan kişi. Gerçek Windows bekçisi ve canlı panel bu akışla denenmez.

**Sonuç penceresi (12 Aralık 2026).** İlk personel işlendiyse pencere bitince kimin yeni PIN'iyle girdiğini ve atlananı
nedeniyle gösterir ve Tamam'a basılana dek durur. Gerçek kullanım başlayınca deneme durumu yenilenir, kart ve şerit
kalkar; önce pencere de onlarla birlikte kapanıyor, şeritten açıldıysa "Gerçek kullanım zaten başlamış" uyarısı
çıkıyordu (uçtan uca akış buldu). Sonuç artık pencerenin kendisinde durur ve pencereyi açan (kart ya da şerit) onu tutar
(`src/components/admin/DenemeCard.tsx` `onBitti`; `tests/acilis-sonuc-penceresi.test.ts`).

## 4e. Menü Asil yönetim panelinden (30 Kasım 2026)

Sahibin kararı (29 Kasım 2026): kasa menüyü Asil yönetim panelinden alacak; ürünün tek kaydı panelde durur. Tasarım
lafmaliyet `docs/planlar/kasa-menu-panelden.md` (§3 uç, §4 kasada ürünün kaynağı, §5.1 kip, §11.1 adımlar); panelin
sözleşmesi lafmaliyet `docs/ASILPOS.md` › "Kasanın menü ucu" ve kodu (`src/server/asilpos/menu.ts`,
`src/lib/menu/pos-menu.ts`). Bu bölüm kasadaki ikinci adımdır (K2): kasa panelin menü ucunu tanır ve **geçiş dönemi**
(`karma` kipi) çalışır.

**Bugün her şubenin kipi `site`tir ve panelde değiştirilemez. Bu sürüm kurulunca hiçbir kasada görünen bir davranış
değişmez; panelin menü ucuna tek istek gitmez** (`tests/panel-menu-kip.test.ts` istek sayacıyla denetler).

Kod: `server/sync/panel-menu.ts` (doğrulama, uygulama, kip, tetik, durum), `shared/panel-menu.ts` (kip ve kartın
verisi), bağlantı sorusuna bağlandığı yer `server/sync/baglanti-dagitim.ts`, olaylar `server/jobs.ts`.

### Kip (menünün kaynağı)

Kip şubenin panel ayarıdır (`site`, `karma`, `panel`). Kasa onu bağlantı sorusunun yanıtındaki `menu.kaynak`tan
(`GET /api/panel/pos/baglanti`, §4b; 10 dakikada bir) ve menü ucunun `kaynak` alanından öğrenir; uyguladığı kipi
`sync_state` › `panel.menu`'de tutar (kayıt yoksa `site`).

| Kip | Kasa ne yapar |
| --- | --- |
| `site` (varsayılan) | Bugünkü gibi: ürünler siteden (site bağı yoksa kasadan). Menü ucuna **hiç istek gitmez** |
| `karma` (geçiş dönemi) | Site eşitlemesi aynen sürer. Panel eşitlemesi yalnız siteye bağlı **olmayan** kalemleri (`siteMenuId` boş) yönetir |
| `panel` | **Gün açıkken uygulanmaz.** Panel bu kipi isteyince kasa `karma`da kalır; gün kapalıyken, engelleyen satır ve elle dönüşün kilidi yokken kasa kendisi geçer (GEÇ-OTO), ya da yetkili kullanıcı "Menüyü tamamen panelden al"la (kasada ya da Uzaktan'dan, aynı koşullar; §4f "Kendiliğinden rapor ve geçiş"). Geçtikten sonra ürün, ad, fiyat ve KDV yalnız panelden; site eşitlemesi daralır (§4f) |

- **Kip yalnız panelin açıkça söylediği, tanınan değerle değişir.** Bağlantı yanıtında `menu` alanının olmaması (eski ya
  da geri alınmış panel), tanınmayan değer ve menü ucunun 404'ü kipi oynatmaz. `menu` alanı gelmeyen kasa menü ucuna
  hiç gitmez. Panel bağlantısı olmayan (adres, anahtar ya da şube yok) kasa kayıtta ne yazarsa yazsın `site` gibi
  davranır.
- **`karma`ya geçiş yalnız gün kapalıyken**: gün açıkken öğrenilen kip bekletilir (`bekleyen`), gün kapanınca uygulanır
  (bağlantı dağıtımının "bekleyen" kalıbı). Önce adlı yedek alınır (`<önek>menu-kaynagi-oncesi-<an>.db`, günlük yedek
  döngüsüne girmez); yedek alınamazsa geçiş yapılmaz, neden kartta yazar, gün kapalıyken sonraki bağlantı sorusunda yeniden
  denenir. Denetim kaydı `menu.kaynak`: "Menünün kaynağı değişti: …".
- **`site`ye dönüş hemen** (gün açıkken de, yedeksiz): yalnız istekler durur, hiçbir ürün yazılmaz, silinmez. Tasarım
  §5.1 her kipi gün kapanışına bağlar; `site`ye dönüş geri alma kolu olduğu ve veri yazmadığı için bekletilmedi.
  Panelden gelmiş ürünler kasada olduğu gibi kalır (satılır, eşitlenmez, kasada düzenlenmez; Gizle ve Tükendi serbest).

### İstek ve tetik

```
GET {LAFMALIYET_URL}/api/panel/pos/menu?sube=marina&uygulanan=41.1796436000&kip=karma
x-laf-timestamp, x-laf-signature (şubenin kasa anahtarı; yol ve sıralı sorgu imzada)
If-None-Match: "41.1796436000"
```

- `uygulanan` ve `kip` kasanın raporudur: bütünüyle uyguladığı son işaret ve kipi (panel şubenin satırına yazar:
  `pos_menu_kasa:<şube>`). Rapor bir sonraki menü isteğinde gider; ilk istekte `uygulanan` yoktur.
- **Kendi zamanlayıcısı yok** (AGENTS.md kural 6). Menü turu şunlardan başlar: (1) bağlantı sorusunun yanıtındaki
  `menu.isaret` kasanın uyguladığından farklıysa (işaret başına bir kez); (2) gün açılınca bir kez; (3) kasa yeniden
  başlayınca bir kez (ilk bağlantı sorusundan sonra); (4) şubenin fiyat anında (`nextPriceAt`, 5 sn pay; yalnız gün
  açıkken ve 24 saat içindeyse tek seferlik zamanlayıcı); (5) **Tetik A:** sitenin sürüm sinyalindeki `panel` işareti
  değişince (§2.3; sinyal 20 sn'de bir, kip `karma` ya da `panel` iken gün açıkken sipariş, karaoke ve menü eşitlemesi
  kapalı olsa da okunur); (6) **Tetik B:** AsilPOS Uzaktan'a canlı özet itmesinin yanıtındaki `menu` işareti yeni ve
  kasanın uyguladığından farklıysa (kasa itmede şubesini `menuSube` ile söyler; satış sürerken en sık 15 sn, boşta gün
  açıkken 5 dk; `docs/07-UZAKTAN-ERISIM.md` §4 "Menü işareti"). İstekler arası en az 60 sn. **Gün kapalıyken çekilmez;
  tek istisna** mağaza kasasında ürünü kasada olmayan stok belgesidir (§4l): belge `urun_yok` ile beklerken ya da biten
  sayımın sonucu hesaplanmadan önce (1) gün kapalıyken de geçerlidir, işaret başına bir kez, aynı 60 sn ve aynı başarısızlık
  beklemesiyle. Ürünler inince bekleyen belge yeniden denenir, sayımın sonucu onlarla hesaplanır; mağazada kimsenin bir
  şeye basması gerekmez (`tests/stok-belgesi-gun-kapali.test.ts`). Öbür başlangıçlar gün kapalıyken yine yok; böyle belge
  yokken, kafe kasasında ve kip `site` iken gece hiç istek gitmez.
  Kod: `server/sync/panel-menu.ts` › `panelMenuTetik`; taşıyıcılar `server/sync/laffogato-orders.ts` (sinyal) ve
  `server/sync/cloud.ts` (itme). Tetiklerin kuralları:
  - **İşaret başına bir kez, koşullu:** A'nın ilk görülen değeri yalnız kaydedilir (kasa yeniden başlayınca zaten bir kez
    çeker); aynı değer ikinci kez çekmez. B'nin değeri panelin işaretidir: kasanın uyguladığına eşitse ya da daha önce
    görüldüyse çekmez. Çekim `If-None-Match` ile: değişiklik yoksa 304, hiçbir şey yazılmaz. Tek istisna: şube profilinin
    oranları uygulanan işaretin listesini değerlendirdiğinden beri değiştiyse (aşağıda "KDV oranları") ya da mağaza
    kasasında o liste mağaza alanlarıyla okunmadıysa (aşağıda "Mağaza kalemi") sıradaki olağan çekim koşulsuzdur; yeni
    tetik yok.
  - **Tek çekim:** aynı değişikliği A ve B birlikte getirirse tek çekim: tur tek uçuştur, istekler arası 60 sn; önce A
    çekerse B'nin aynı işareti uygulanmış sayılır (A'nın çekimi sürerken gelse de bekleyen tetiği düşer); önce B çekerse
    A'nın en çok 25 sn sonra görülen değişikliği aynı yazımdan sayılır (o kısa arada panelde ikinci bir yazım olduysa onu B
    sonraki itmede, olmazsa bağlantı sorusu getirir). Bu yalnız işareti B'nin kendi tetiği çekip uyguladıysa: A'nın zaten
    çektiği işaretin itme yanıtındaki yankısı A'nın sonraki değişikliğini açıklamaz, o değişiklik çekilir.
    60 sn dolmadan gelen tetik bekler, sinyalin ya da itmenin sonraki gözleminde çekilir: art arda değişiklikler sonda tek
    çekimde toplanır.
  - **Başarısız çekim** tetikle yeniden denenmez (işaret görülmüş sayılır); yeniden deneme bugünkü kuralla: bağlantı
    sorusunun işareti (en geç 10 dk), 429'da `Retry-After`, 404'te bir saat.
  - **Alan yoksa bugünkü gibi:** eski site (`panel` yok), eski Uzaktan bulutu (`menu` yok), panelin işaret göndermemesi
    (panel P4'ten önce ya da `ASILPOS_UZAKTAN_PANEL_SECRET` tanımlı değil) ve kip `site`: menü ucuna tetikten istek gitmez,
    değişiklik en geç 10 dakikada bağlantı sorusuyla gelir. Bağlantı yanıtında `menu` alanı yoksa (eski panel) tetikler de
    menü ucuna gitmez.
- Emniyet sınırını (2.000 kalem) aşan şubede yanıt `complete: false` ve `nextAfter` taşır: kasa `?after=` ile sürdürür
  (en çok 5 sayfa); liste tamamlanmadan hiçbir ürün kaldırılmaz, işaret uygulanmış sayılmaz.

### Yanıtlar

| Durum | Kasa ne yapar | Durum kartı |
| --- | --- | --- |
| 200 | Zarfı doğrular (`version` 1, `sube` kasanın şubesi, tanınan `kaynak`, `isaret` biçimi, listeler); geçerliyse uygular. Tanınmıyorsa hiçbir şey yazmaz | Son eşitleme; atlanan kalem (mağaza kasasında yazılamayan mağaza bilgisi de) varsa uyarı |
| 200, `kaynak: "site"` | Hiçbir ürünü yazmaz, kaldırmaz; kipi `site` yapar | Menünün kaynağı |
| 304 | Hiçbir şey yazılmaz (yalnız son başarılı yoklama anı) | Son eşitleme |
| 400 | Aynı işaret için yeniden denemez | "menü isteğini kabul etmedi (alan: …)" |
| 401 | Son menüyle sürer; sonraki soruda yeniden | "kasanın anahtarını kabul etmedi … panel anahtarını ve kasa bilgisayarının saatini denetleyin" |
| 409 `wrong_branch` | Uygulamaz | "bu kasayı başka şubenin kasası olarak tanıyor (kasa: …, panel: …)" |
| 429 | `Retry-After` kadar (yoksa 60 sn) menü ucuna gitmez | "çok sık soruldu; menü N saniye sonra yeniden istenecek" |
| 503 `not_configured` | Son menüyle sürer | Kasa hiç kabul edilmediyse "bu şubenin kasa anahtarı tanımlı değil"; daha önce kabul edildiyse "şu an yanıt veremiyor ya da bu kasanın anahtarı panelden kaldırıldı; kasa son menüyle sürüyor, …" (§4.2a) |
| 5xx, zaman aşımı | Son menüyle sürer; sonraki soruda yeniden | "şu an yanıt vermiyor (HTTP …); kasa son menüyle sürüyor, panel açılınca menü yeniden alınacak" (zaman aşımında kod yok) |
| ötekiler, ağ hatası | Son menüyle sürer; sonraki soruda yeniden | "menüyü veremedi (HTTP …)" / "ulaşılamadı" |
| 404 (uç yok) | **Kip aynı kalır**, hata sayılmaz; bir saat yeniden denenmez | Sakin not: "menü göndermiyor … kasa son menüyle sürüyor" |

Hiçbiri satışı durdurmaz: hiçbir satış yolu eşitlemeyi beklemez, hata yalnız kayda ve karta düşer.

### Kalemlerin doğrulanması

Kalem tek tek doğrulanır; **eksik ya da bozuk kalem bütünüyle atlanır**, günlüğe (`[panel menü] kalem atlandı`) ve
kartın uyarısına düşer, kalan kalemler uygulanır. Hiçbir kalem yarım, sıfır ya da eksi fiyatla ya da geçersiz KDV ile
yazılmaz. Bilinmeyen alanlar okunmaz.

| Alan | Kural | Kasadaki karşılığı |
| --- | --- | --- |
| `id` | metin, `[A-Za-z0-9_-]{1,40}`; listede bir kez | `products.extId`, `extSource = 'panel'` |
| `rev` | tam sayı ≥ 0 | `products.ext_rev` |
| `name` | 1–120 karakter | `name` |
| `category` | `categories[]`'te olan anahtar | `categoryId`: `siteKey` varsa kasadaki site kategorisi, yoksa `extSource = 'panel'`, `extKey = key` kategori (yoksa açılır: ad ve sıra panelin, istasyon bar; sonra istasyon, renk ve görünürlük kasanın) |
| `kdv` | şube profilinin oranlarından biri (aşağıda "KDV oranları"); Türkiye'de 0, 1, 10 ya da 20 | `kdvRate` (satış anında kaleme dondurulur) |
| `priceMinor` | tam sayı, > 0 | `price` (kuruş, KDV dahil) |
| `priceMinorL` | tam sayı, ≥ 0 | `priceL` (0 → boş, tek boy) |
| `onMenu` | boolean (zorunlu) | `false`: `ext_removed_at` yazılır; `true`: boşaltılır |
| `sort` | tam sayı (yoksa 0) | `sort`, **yalnız ürün ilk gelirken**; sonra kasanın |
| `siteMenuId` | alan zorunlu: `null` ya da metin | iki kaynak kuralı (aşağıda) |
| `service` | boolean (yoksa `false`) | `isService` |
| `image` | https adresi ya da `null`; yalnız `imageBase` doluyken okunur (0.37.0) | `image`, sessiz (değişiklik listesine girmez) |
| `barcode`, `sku`, `grup`, `nitelikler`, `birim`, `listPriceMinor` | yalnız mağaza kasasında ve `r<numara>` kimlikli kalemde (aşağıda "Mağaza kalemi"); bozuk alan kalemi atlatmaz | `barcode`, `sku`, `group_code`, `attributes`, `sale_unit`, `list_price` |
| `azEsigi` | yalnız mağaza kasasında ve `r<numara>` kimlikli kalemde (aşağıda "Mağaza kalemi"); 0 … 9999 tam sayı, başka değer alan yokmuş gibi | `low_stock_limit` |
| `raf` | yalnız mağaza kasasında ve `r<numara>` kimlikli kalemde (aşağıda "Mağaza kalemi"); 1 … 120 harf metin, başka değer alan yokmuş gibi | `shelf_text` |

**KDV oranları (KP-6a, 9 Aralık 2026).** Kabul edilen oranlar kasanın şube profilinden gelir (§4i; tek kaynak
`shared/vergi.ts`). Profilde vergi bölümü yoksa (bugünkü her Türkiye kasası) liste bugünkü gibi 0, 1, 10, 20'dir.
Profilde vergi bölümü varsa (Kenya: B %16, C %0, A muaf) yalnız profilin oranları kabul edilir (16, 0); başka oranlı
kalem "KDV oranı geçersiz (10)" nedeniyle atlanır, ürün açılmaz ve var olan ürün değişmez. Vergi kodu (KP-6b, kasa
0.58.0): kalemin `taxCode`'u (panel mağaza kaleminde gönderir) yalnız vergi kodlu kasada okunur; profilin kodlarından olmalı ve
oranı `kdv` olmalı, değilse kalem "vergi kodu geçersiz (A)" nedeniyle atlanır. Kalem kod göndermezse
ürünün kodu o oranda geçerliyse kalır, değilse orandan çözülür (%0 → C, %16 → B); muaf (A) ancak panelin koduyla ya da
kasanın ürün ekranında seçilir. Kodsuz ürüne kodun ilk yazılışı sessizdir, bir koddan ötekine geçiş değişiklik listesinde
("vergi kodu C → A"). Türkiye kasasında alan okunmaz, ürünlere kod yazılmaz. Kasanın kendi ürün yazımı (Yönetim › Ürünler; Türkiye'de 0, 10, 20) ve AsilPOS Uzaktan'dan gelen ürün
komutunun kasadaki doğrulaması da aynı profilden; Uzaktan da kasanın özetindeki vergi görüntüsüyle (`KontrolDurumu.vergi`,
KS23) doğrular, görüntüsü olmayan kasada Türkiye listesiyle (docs/UZAKTAN-YONETIM.md, `urun.ekle`). Oranı listede olmayan ürün (profilden önce açılmış; Türkiye'de kip `site`e dönünce kasada
düzenlenen %1'li panel ürünü) Yönetim › Ürünler çekmecesinde kendi oranını başta ek seçenek olarak görür ve oran
değişmedikçe çekmece onu göndermez: ürünün öteki alanları kaydedilir, yeni oran yine profilin listesinden olmalıdır.
Profil seviyesi 5 (§4f).

Oranı yüzünden atlanan kalem, profilin oranları değişince kasaya iner: kasa bütünüyle uyguladığı işaretin yanına o listeyi
hangi oranlarla değerlendirdiğini yazar (`panel.menu` › `vergi`; yalnız Türkiye'nin listesinden farklıysa, Türkiye
kasasının kaydı aynı; vergi kodlu kasada 0.58.0'dan beri kodlarla, `B=16,C=0,A=0m`: kodu yüzünden atlanan kalem de profilin
kodları değişince iner). Oranlar o işaretinkinden farklıysa (profil gün kapalıyken uygulandı; ya da kasa %16'yı bilmeyen
bir derlemeden geldi) sıradaki olağan çekim (gün açılışı, yeniden başlama, fiyat anı, yeni işaret) `If-None-Match`'siz
gider ve liste yeniden değerlendirilir; kendiliğinden geçiş raporu da az önce uygulanan listeyi o zaman yeniden kullanmaz.
Yeni tetik ve yeni zamanlayıcı yoktur (kural 6'nın bütçesi aynı): profil yalnız gün kapalıyken uygulandığından değişikliği
gün açılış çekimi karşılar.

**Görsel (0.37.0, panel 0.61.0):** zarfın `imageBase`'i görsellerin kökü (panel bugün sitenin kökünü yazar:
`https://laffogato.net/`). Kök https, sorgusuz ve `/` ile biten bir adres değilse (ya da `null`: eski panel) hiçbir kalemin
`image`'ı okunmaz, kasadaki görsele dokunulmaz. Kök geçerliyse kalemin `image`'ı kökte başlayan, en çok 300 karakterlik bir
adresse yazılır; değilse görselsiz sayılır (kalem atlanmaz). Panelin `image`'ı: panelde ürüne elle verilen görsel, yoksa
siteye bağlı kalemde laffogato.net'teki fotoğraf. Küçük kopya yine yalnız sitenin kökünden iner (`server/services/media.ts`,
kural değişmedi); `karma`da siteye bağlı kalemin görseli bugünkü gibi site eşitlemesinden gelir. Site seçenek grupları (süt, şurup, shot) panelden gelen ürüne bağlanmaz: `karma`da
uygulanan kalemin site kategorisi olmaz.

**Mağaza kalemi (KP-22a).** Panel mağaza şubesinin menüsünü perakende kataloğundan kurar; kalemin kimliği
`r<ürün numarası>`'dır (satış kaleminin kimliği yalnız rakamdır) ve altı mağaza alanını taşır. Kasa bunları
(`server/sync/panel-magaza.ts`) yalnız iki koşul birden varsa okur: kasa mağaza kasasıdır (profil `isTuru: perakende`,
`PROFIL_EKLERI.magazaUrun`) ve kalemin kimliği `^r[1-9]\d*$`'tır. Kafe kasasında ve sayısal kimlikli kalemde hiçbiri okunmaz,
ürünün sütunlarına dokunulmaz.

```json
{ "id": "r184", "rev": 3, "name": "Duvet Cover Set Beige King", "category": "rk-2c0ba0223b0d4456", "kdv": 16,
  "priceMinor": 199000, "priceMinorL": 0, "onMenu": true, "sort": 0, "image": null, "siteMenuId": null,
  "barcode": "8680000000013", "sku": "MC-DCS-BEJ-200", "grup": "MC-DCS",
  "nitelikler": [{ "name": "Colour", "value": "Beige" }, { "name": "Size", "value": "200x220" }],
  "birim": "takim", "taxCode": "B", "listPriceMinor": 284000, "azEsigi": 10,
  "raf": "Raf 3 · Arka depo: R1, R4" }
```

| Alan | Kural | Sütun (§4j) |
| --- | --- | --- |
| `barcode` | metin; `barkodYaz` ile çevrilir, en çok 40 | `barcode` |
| `sku`, `grup` | metin; `urunKoduYaz` ile çevrilir, en çok 40 | `sku`, `group_code` |
| `nitelikler` | `{ name, value }[]`; §4j'nin sınırları (en çok 8 çift, ad tekil); çiftin bilinmeyen alanı okunmaz | `attributes` |
| `birim` | `SATIS_BIRIMLERI` kodlarından biri | `sale_unit` |
| `listPriceMinor` | tam sayı > 0, şubenin parasında tam birim, `priceMinor`'dan küçük değil (eşit olabilir) | `list_price` |
| `azEsigi` | isteğe bağlı, 0 … 9999 tam sayı: ürünün kendi stok eşiği, yoksa mağazanın seçtiği; ikisi de yoksa alan gelmez | `low_stock_limit` |
| `raf` | isteğe bağlı, 1 … 120 harf bitmiş metin (panel sığdırır, uzunu "…" ile biter): ürünün son bilinen yeri; bilinmiyorsa alan gelmez | `shelf_text` |

- **Az kalan eşiği (`azEsigi`, 0.103.0; göç 0042 yalnız ekleme).** Kalanı sıfırdan büyük ve eşikten küçük ya da eşit olan ürün
  az kalandır; 0 ise hiç az kalan sayılmaz. Yönetim › Stok'un az kalan listesi, sayısı ve CSV'si bu eşiği kullanır; alanı
  gelmeyen ürün ekranın kendi sınırıyla süzülür (§4l). Panel yalnız eşik değişince menü işaretini oynatır, kalemin `rev`'ini
  artırmaz: kasa değeri `rev` aynıyken de karşılaştırır. Alan kalkınca sütun boşalır. Geçersiz değer alan yokmuş gibidir:
  kalem yazılır, uyarı çıkmaz. Yazım sessizdir (değişiklik listesine ve denetim kaydına girmez): mağazanın eşiği değişince
  bütün ürünler listeye dökülmez. Alanı göndermeyen panelde her şey eskisi gibi; kafede okunmaz. Okuma sürümü 2 oldu:
  eşiği okumayan sürümden geçen kasa aynı işareti bir kez koşulsuz çeker.
- **Son bilinen yer (`raf`, 0.126.0; göç 0044 yalnız ekleme).** Panelde sayımda yazılan raf notlarından gelen bitmiş metindir
  ("Raf 3 · Arka depo: R1, R4"): yalnız raf ve yer adları, adet yok. Kasa onu bölmez, çevirmez, kısaltmaz; olduğu gibi saklar ve
  "Son bilinen yeri: …" diye gösterir: "Ürün bul" sonucunda, etiket ekranının aramasında, satış satırının penceresinde ve Yönetim ›
  Stok'un ürün penceresinde. Basılan etikete, fişe, stok listesine ve CSV'ye girmez. Ürünün orada kaldığını söylemez.
  - Yazımı eşiğinki gibidir: panel yalnız yer değişince menü işaretini oynatır, `rev`'i artırmaz, kasa değeri `rev` aynıyken de
    karşılaştırır. Alan kalkınca sütun boşalır. Metin olmayan, boş ya da 120 harften uzun değer alan yokmuş gibidir: kalem
    yazılır, uyarı çıkmaz. Yazım sessizdir (değişiklik listesinde ve denetim kaydında yok), açık ekranlar kendiliğinden yenilenir.
  - `ProductDTO.shelf` yalnız doluyken yazılır: yeri olmayan üründe ve kafede yanıtlar bayt bayt aynı. Adetten bağımsızdır: "Ürün
    bul'da stok adedini göster" kapalıyken ve sayım sürerken de görünür. AsilPOS Uzaktan'a giden özete girmez.
  - Panele yeni bir şey gitmez, yeni istek ve zamanlayıcı yoktur. Okuma sürümü 3 oldu: yeri okumayan sürümden geçen kasa,
    sıradaki olağan menü çekiminde aynı işareti **bir kez** koşulsuz çeker (tek fazladan tam yanıt), sonra yine 304 alır. Önceki
    sürüme dönülüp yeniden gelinirse bir kez daha. Menüsü panelden gelmeyen kasada çekim yoktur.
- **Alan yoksa boştur.** Panel bu alanları yalnız doluyken yazar: alanın hiç gelmemesi (`null`, boş metin ve boş liste de)
  "panelde boş" demektir, kasadaki sütun boşalır. Alanları bilmeyen panel `r<numara>` kimliği de göndermez (ikisi aynı sürümde
  geldi), o yüzden "panel eski" ile "alan boş" karışmaz.
- **Bozuk alan yalnız kendini düşürür.** Kalem ve öteki alanlar yazılır, o sütun boşalır (eski değer artık panelin değeri
  değildir; eski liste fiyatı yanlış indirim gösterirdi); nedeni günlüğe ve kartın uyarısına düşer ("1 mağaza bilgisi
  geçersiz geldi, yalnız o bilgi boş bırakıldı (Duvet Cover Set Beige King: satış birimi bilinmiyor (litre))"). Kalem atlanmış
  sayılmaz, işaret uygulanır.
- **Karşılaştırma ve denetim kaydı.** Altı alan da ürün karşılaştırmasındadır (`rev` aynıyken de). Liste fiyatı fiyat gibi sayılır
  ve eski → yeni tutarıyla yazılır; barkod, stok kodu, grup kodu, nitelik ve satış birimi "N mağaza bilgisi" olarak sayılır,
  eski → yeni değerleri kaydın ayrıntısındadır.
- **Kod başka üründeyse çekim düşmez.** Mağazada barkod ve stok kodu tekildir (§4j; GTIN denkleri ve barkod / stok kodu
  çaprazı dahil): ikinci kopya yazılsaydı okutma `barcode_ambiguous` verir, o barkodda satış dururdu. Ürün kodsuz yazılır;
  kartta uyarı, denetim kaydında bir kez uyarı (aynı çakışma yinelenmez). Kodu kim tutar: (1) panelin listesinin yönetmediği
  ürün (kasada açılmış, siteden gelmiş, sayısal kimlikli; gizli olsa da): eşitleme ona dokunmaz, okutma bugün onu buluyor ve
  kodu taşımak kasiyerin okuttuğu ürünü habersiz değiştirirdi; (2) panelin kalemleri arasında menüdeki menüde olmayandan,
  barkod stok kodundan, önceki kimlik sonrakinden önce; (3) panelin tam listesinden düşmüş ürün kodunu listedekine bırakır
  (liste tamamlanmadıysa ya da kalemi bozuk geldiyse bırakmaz). Hesap listenin son haline bakar: iki ürünün barkodu yer
  değiştirince sahte çakışma doğmaz. Yönetici kodu öteki üründen kaldırınca kod sıradaki olağan çekimde (gün açılışı, yeniden
  başlama, fiyat anı, yeni işaret) yazılır.
- **304 tuzağı.** Panel bu alanları kasadan önce göndermeye başladı: alanları bilmeyen sürüm o işareti zaten uygulamıştır,
  koşullu istek 304 alır ve alanlar panelde ürün değişene dek gelmezdi. Mağaza kasası bütünüyle uyguladığı işaretin yanına
  `panel.menu` › `magazaIzi`'ni yazar (`"<okuma sürümü>@<işaret>"`); iz yoksa ya da başka işaretinse sıradaki olağan çekim bir
  kez koşulsuz gider, sonra yine koşullu. Çakışma sürerken iz yazılmaz (kodu tutan ürün kasada değişince panelin işareti
  değişmez). Yeni istek ve yeni tetik yoktur. Kafe kasasının kaydına bu alanlar hiç girmez, isteği aynıdır.
- **Kasada değişmez.** Bu ürünlerde altı alan panelindir (aşağıda "Kasada ve Uzaktan'da düzenleme").
- **Seviyeler artmaz, göç yok.** Sütunlar KP-13'ün (göç 0032). Profil seviyesi (§4f): para, vergi, vergi bildirimi ya da
  stok davranışı profile bağlanmıyor; alanlar veri ve kilittir. Menü kipi seviyesi: yeni kip yok, kiplerin anlamı ve kafe
  kasasının kaydı aynı (docs/09-KENYA-PERAKENDE.md §3.3 kural 3). Alanları bilmeyen sürüme dönen mağaza kasasında değerler durur,
  yalnız yenilenmez ve kilit kalkar. İleri dönünce: o arada yeni bir işaret uygulandıysa iz tutmaz, liste bir kez yeniden
  okunur; uygulanmadıysa iz tutar ve istek koşullu kalır (değerler paneldekidir; eski sürümde kasada elle değiştirilen alan,
  panelde ürün değişene dek kasadaki haliyle kalır).

**Testler:** `tests/panel-magaza-alanlari-kafe.test.ts` (kafe kasasında aynı kayıt, ürün, denetim ve istek),
`tests/panel-magaza-alanlari.test.ts` (panelin gerçek kalemi ve okutma, boşalan ve bozuk alan, sürüm geçişi, çakışmalar,
kilit, geçiş, çekmece), `tests/urun-alanlari.test.ts` (sayısal kimlikli kalemde alanlar kasanındır).

### Uygulama

Tek veritabanı işlemi (ürünler, kategoriler, denetim kaydı ve kasanın işareti birlikte): yarıda kesilirse eski menü ve
eski işaret kalır, sonraki soruda yeniden denenir. Sonra `menu` olayı; değişiklik varsa denetim kaydı `menu.sync`
("Menü Asil yönetim panelinden eşitlendi: 3 değişiklik (1 yeni, 1 fiyat, 1 menüden kaldırıldı); fiyat: Limonata ₺90,00
→ ₺95,00").

- **Yalnız değişen satır yazılır.** Karşılaştırma alan alanadır (ad, kategori, fiyat, L, KDV, hizmet, site kimliği,
  `rev`, menüde mi; mağaza kaleminde altı mağaza alanı da): panelde yazım olmadan gelen fiyat anı `rev`'i artırmaz, kasa fiyatı yine yakalar.
- **Kasanın alanlarına dokunulmaz:** Tükendi (`active`, `soldOutBy`), Gizle (`hidden`), istasyon, kısa ad, renk, sık
  kullanılan, porsiyon sayacı, satış adı, sıra.
- **Ürün silinmez.** `onMenu: false` ürünü `ext_removed_at` ile işaretler (adisyon kalemleri, Z ve raporlar geçmiş ürünü
  okumaya devam eder); `true`'ya dönünce işaret kalkar. Hiç gelmemiş ve menüden kaldırılmış kalem için ürün açılmaz.
- **Listede hiç olmayan** panel ürünü (panelde kalem silinmiş) yalnız tam listede ve **art arda iki çekimde** yoksa
  işaretlenir: ilk çekimde aday olur, işaret uygulanmış sayılmaz, sonraki bağlantı sorusunda menü bir kez daha çekilir.
  Kalemi bozuk gelen ürün "listeden düşmüş" sayılmaz; kimliği okunamayan kalem varsa o listeyle hiçbir ürün kaldırılmaz.
- **Açık adisyon etkilenmez:** kalem `unitPrice`, `basePrice` ve `kdvRate`'i eklendiği anda taşır.
- `ext_removed_at`'li ürün satış ekranında, aramada, Tükenenler'de ve Uzaktan'ın listesinde görünmez, kasada yeni kaleme
  eklenmez; Yönetim › Ürünler'de "Kaldırılanlar"da durur (K8, §2.2 "Kaldırılan ürün").
- **Kategori yalnız gerektiğinde açılır** (K2 notu c, K8): değişmeyen (`rev` aynı) ya da şubenin menüsünden kalkan panel
  ürünü için yeni kategori açılmaz, kategorinin adı ve sırası da yazılmaz; ürün kendi kategorisinde kalır (var olan
  kategori bulunursa ona geçer). Kategori yalnız menüde olan ve panelde değişen (ya da yeni) ürün için açılır.

### İki kaynak kuralı (`karma`)

Aynı ürün iki kaynaktan iki kez oluşmaz:

1. Site eşitlemesi yalnız `extSource = 'laffogato'` ürünleri okur ve yazar (değişmedi); panel eşitlemesi yalnız
   `extSource = 'panel'` ürünleri.
2. **Siteye bağlı kalem (`siteMenuId` dolu) için panel eşitlemesi ürün açmaz:** o ürün siteden gelir. Kasada siteden gelmiş
   ürüne (aynı site kimliği) panel eşitlemesi dokunmaz.
3. Ürünler adla birleştirilmez: aynı adda iki ayrı kalem iki ayrı üründür, her kaynak yalnız kendisininkini yönetir.
4. Kasada zaten `panel` kaynaklı duran ürünün kalemi sonradan siteye bağlanırsa (panel bunu `karma` kipinde engeller;
   emniyet): ürün panelden yönetilmeye devam eder ve site kimliği `site_menu_id`'ye yazılır; site eşitlemesi kimliği
   taşıyan ürün varken ikizini açmaz (§2.2). Kimliği o sırada siteden gelmiş başka bir ürün taşıyorsa panel ürünü yerini
   ona bırakır: `ext_removed_at` alır, site ürününe dokunulmaz.

### Kasada ve Uzaktan'da düzenleme

"Bu alan kasada değişir mi" sorusu ürünün kaynağına bakar (`server/routes/admin.ts`): kaynağı dolu olan ürünün (site ya
da panel) adı, fiyatı, boyu, KDV'si, kategorisi ve görseli kasada değişmez, ürün kaldırılamaz (409 `synced_field`).
Panelden gelen üründe ileti "Asil yönetim panelinde değişir" der, hizmet işareti de değişmez. Mağaza kasasında panelin
mağaza ürününün (`r<numara>`, KP-22a) barkodu, stok kodu, grup kodu, nitelikleri, satış birimi ve liste fiyatı da değişmez (409
`synced_field`, `kural: "magaza"`; ileti istemcide çevrilir, kayıtlı değerin aynısı geçer): ürün çekmecesi bunları panelden
geldiğini söyleyerek salt okunur gösterir ve göndermez. Uzaktan'ın `urun.duzenle`,
`urun.kaldir` ve `urun.gorsel` komutları kasanın aynı ucuyla uygulandığı için aynı nedenle reddedilir. Kasa alanları,
**Tükendi ve Gizle kasanındır** (Uzaktan'ın `urun.satis` ve `urun.gorunum` komutları dahil); site kimliği olmayan ürünün
Tükendi'si siteye gitmez. Yönetim › Ürünler kaynağı "Panelden" diye ayrı gösterir. **Kip `site` iken** (panel şubeyi
siteye aldı ya da panel bağlantısı kalktı) panelden gelmiş ürünün kilidi kalkar: artık hiçbir eşitleme onu yazmaz, ad,
fiyat, KDV, kategori, hizmet işareti ve kaldırma kasada (Yönetim › Ürünler) açılır (`server/sync/panel-menu.ts`
`kasadaDuzenlenir`; `GET /api/admin/menu` › `panelUrunleriKasada`, eski sunucu göndermez, ekran o zaman kilitli sayar).
Uzaktan'ın Menü düzeni kaynağı dolu ürünü hiç listelemez (`src/pages/kontrol/yardimci.ts` › `kasaUrunleri`): panelden
gelmiş ürün orada bu sürümde de düzenlenmez. Siteden gelen ürün kilitli kalır. Kasadaki değişikliğin panele
bildirilmesi sonraki adımdadır (tasarım K7).

**Uzaktan'dan fiyat (K5, 0.17.0; docs/UZAKTAN-YONETIM.md › "Fiyat Asil yönetim panelinden").** Siteden ya da panelden
gelen ürünün fiyatı Uzaktan › Menü'den değişir, ama kasaya komut olarak değil: Uzaktan'ın bulutu panelin imzalı ucuna
yazar (`POST {ASILPOS_PANEL_URL}/api/asilpos/uzaktan/menu`, `op: "oku" | "fiyat"`, anahtar `ASILPOS_UZAKTAN_PANEL_SECRET`;
panelin sözleşmesi oradaki `docs/ASILPOS.md` › "Uzaktan'ın fiyat ucu"). Kasa bu uca hiç gitmez, anahtarı bilmez; fiyatı
bugünkü yollarla alır (menü işareti, şubenin fiyat anı, gün açılışı; siteli üründe siteden). Kasanın Uzaktan yönetim
özetine (`KontrolDurumu.menu`) yalnız ekleme iki alan girer: `sube` (kasanın panel şubesi) ve `uygulanan` (panel
menüsünden bütünüyle uygulanan son işaret); eski kasa göndermez, Uzaktan o zaman açılış verisindeki panel şubesini
kullanır.

**K1 (0.34.0):** panelin fiyat ucuna yazım isteği yalnız ekleme `takipci: "sabitle" | "birlikte"` taşır (ana şubenin
yazımında öteki şubeler bugünkü fiyatında kalsın ya da birlikte değişsin; `birlikte` yalnız sahip). Uzaktan `takipci`yi
yalnız panelin `oku` yanıtı yetenek alanını (`takipci: ["sabitle", "birlikte"]`) taşıyorsa gönderir; yoksa bugünkü onay
yalnız `tabanOnay: true` ile gider. İkisi asla birlikte gitmez. Panelin yanıtı (ve sabitlemeden sonraki hata yanıtı)
isteğe bağlı `sabitlenen: { id, ad }[]` döner. Yazım beklemesi 45 sn. Kasa ile Uzaktan arasında yalnız
ekleme iki şey: kasanın özetinde `hizliKomut: true` ve kasanın imzalı küçük sorusu `POST /api/merkez/komut-var`
(docs/UZAKTAN-YONETIM.md › "Hızlı komut sorusu"; eski bulut 404, kasa bir saat sormaz).

### Durum kartı

Yönetim › Site ve Asil paneli › "Asil yönetim paneli · menü" (kasa panele bağlıyken): "Menünün kaynağı: …", "Asil
yönetim panelinden: N ürün" (menüden kaldırılanlar ayrı sayılır), geçiş döneminde son eşitleme, son hata, sakin not ve
atlanan kalem uyarısı; bekleyen kip ve uygulanmayan `panel` isteği de burada. Veri `GET /api/sync/status` ›
`panelMenu` (`shared/panel-menu.ts` › `PanelMenuDurumu`; eski sunucu göndermez, kart çizilmez).

### Sürüm uyumu ve geri alma

- **Yeni kasa, eski panel:** bağlantı yanıtında `menu` yok → kasa menü ucuna gitmez, kip değişmez.
- **Yeni kasa, panel geri alındı:** alan gitmez; alan varken uç yoksa 404 → kip aynı, bir saat arayla yeniden.
- **Eski kasa, yeni panel:** eski kasa `menu` alanını okumaz, menü ucunu çağırmaz.
- **Yeni kasa, eski site ya da eski Uzaktan bulutu:** sinyalde `panel`, itme yanıtında `menu` yok: tetik A ya da B
  çalışmaz, öbürleri ve bağlantı sorusu sürer. Eski kasa sinyalin `panel`'ini ve itmenin `menu`'sünü yok sayar, itmede
  şubesini söylemez (bulutun yanıtı bugünkü gibi).
- **Geri alma:** panelde kip `site` yeter (kasa en geç 10 dakikada öğrenir, hemen uygular). Gerekirse bu sürümün squash'ı
  geri alınır: göç yok, `sync_state` › `panel.menu` satırı ve `panel` kaynaklı ürünler zararsız durur. Eski sürüm menü
  ucunu hiç sormaz; panelden gelmiş ürünler kasada kalır ve satılır, adı ve fiyatı kasada düzenlenebilir olur (o sürümde
  yalnız Kaldır kapalıdır).

**Testler:** `tests/panel-menu.test.ts` (sahte panelle `karma`: yeni ürün, fiyat, ad, KDV, `onMenu`, listeden düşme,
sayfalama, 304'te sıfır yazım, işaret ve kasanın raporu, bozuk kalem, zarf, 400/401/409/429/503/500/404 ve ağ hatası,
yarıda kesilen yazım, açık adisyon, iki kaynak, düzenleme kuralı), `tests/panel-menu-kip.test.ts` (kip `site` iken sıfır
istek, eski panel, tanınmayan kip, `panel` kipi, bağlantısız kasa, geçişin bekletilmesi ve yedeği, geri dönüş, kural 6),
`tests/panel-menu-tetik.test.ts` (tetik A ve B: değişince bir kez, değişmeyince hiç, ikisi birlikte tek çekim, 60 sn
aralığı, başarısız çekim, gün kapalı, eski panel, eski site ve eski bulut, kip `site`), `tests/uzaktan-menu-isareti.test.ts`
(bulutun ucu ve itmenin yanıtı; Upstash komut sayısı). Sahte panel `tests/sahte-panel-menu.ts` panelin sırasını taşır: 503/401 → 400 → 409 → 429 → ETag / 304 / 200.

## 4f. Panele geçiş (K4)

Tasarım lafmaliyet `docs/planlar/kasa-menu-panelden.md` §5.2 (yeniden etiketleme ve geri dönüş), §5.3 (kuru çalıştırma
raporu), §5.4 (site bağlantısından kalanlar), §11.1 K4. Kod: `server/sync/panel-menu.ts` (`gecisPlani`,
`panelGecisiDene`, `paneleGec`, `menuyuSitedenAl`, ters etiketleme), `server/sync/laffogato-menu.ts`
(`panelKipiSiteEsitlemesi`), uçlar `server/routes/sync.ts`, ekran Yönetim › Site ve Asil paneli › "Asil yönetim paneli ·
menü" › "Menüyü panelden alma".

**Ekranda görünen adlar (TERİM-1, 0.11.0).** Kasanın ve AsilPOS Uzaktan'ın görünen metni Asil yönetim panelinin sade
sözcükleriyle aynıdır (`shared/terimler.ts`; panelin `src/lib/terimler.ts`'iyle eşleşen satırlar `PANELLE_AYNI`): kip
`karma` ekranda hep "Geçiş dönemi" yazılır; düğmeler "Menüyü panelden almayı dene" (eski ad "Panele geçişi dene"), "Menüyü tamamen
panelden al" (eski ad "Panele geç") ve "Menüyü yine siteden al" (eski ad "Menüyü yeniden siteden al"), bölüm başlığı "Menüyü
panelden alma" (eski ad "Panele geçiş"). Yalnız görünen metindir: kip değerleri (`site`, `karma`, `panel`), kayıt
değerleri, uç adları (`/api/sync/panel-menu/gecis`, `…/gecis/dene`, `…/geri`) ve panel ile Uzaktan sözleşmesi aynen. Aşağıda
düğmeler eski adlarıyla (başlıklarda) ve yeni adlarıyla (tırnakta) geçer.

**Kasa `panel` kipine yalnız gün kapalıyken ve engel yokken geçer** (0.12.0'dan, GEÇ-OTO; aşağıda "Kendiliğinden rapor
ve geçiş"). Önceden geçiş yalnız yetkili kullanıcının (`senkron.yonet`: patron ve yönetici) düğmesiyleydi; düğmeler
kasada kalır ve aynı çalışır, AsilPOS Uzaktan'dan da (`menu.panel` komutu) verilir. Kip `site` olan şubede (bugün
Tuzla) bu yolların hiçbiri çalışmaz, istek de gitmez; düğmeler yalnız geçiş döneminde (`karma`) görünür.

### Panele geçişi dene (kuru çalıştırma)

`POST /api/sync/panel-menu/gecis/dene` (kasa `karma`dayken; değilse 409 `karma_degil`). Panelin listesinin tamamı
koşulsuz çekilir (`If-None-Match` yok; sorguda kasanın `kip`i) ve kasanın ürünleriyle karşılaştırılır. **Hiçbir ürün,
kategori, seçenek, kip ya da denetim kaydı yazılmaz**; yalnız son rapor `sync_state` › `panel.menu` › `rapor`'a girer
(kart göstersin; en çok 200 satır). Eşleşme site kimliğiyle: kasadaki site ürününün `site_menu_id`'si ↔ panel kaleminin
`siteMenuId`'si; ürünler adla birleştirilmez.

| Satır | Anlamı | Geçişi engeller mi |
| --- | --- | --- |
| Eşleşen | Kasadaki site ürünü ↔ panel kalemi | Hayır (sayı) |
| Alan farkı | Eşleşen üründe M, L ya da KDV farklı; ad ya da kategori farklı | Fiyat ve KDV evet; ad ve kategori uyarı |
| Kasada var, panelde yok | Kasada satışta (`active`) site ürünü panelin bu şubeye listesinde yok ya da panelde şubenin menüsünden kaldırılmış (`onMenu: false`) | Evet |
| Çakışan | Aynı site kalemi panelde iki kalemde ya da kasada iki üründe (geçiş onu iki kez bağlardı; `(ext_source, ext_id)` ve `site_menu_id` benzersiz) | Evet |
| Kasada var, panelde yok (kapalı) | Kasada kapalı (Tükendi, porsiyonu bitmiş) ama sitenin menüsünde hâlâ duran ya da sitenin menüsü okunamadığı için durup durmadığı bilinmeyen, panelin listesinde olmayan site ürünü (kasanın Tükendi'si gün kapanınca sıfırlanmaz: "kapalı" tek başına eski demek değildir) | Evet |
| Eski site ürünü | Kasada kapalı VE sitenin listesinden düşmüş (imzalı okumada yok ya da `onMenu: false`), panelin listesinde olmayan `laffogato` ürünü | Hayır: yeniden etiketlenmez, `ext_removed_at` alır, `laffogato` kalır; `panel` kipinde hiçbir eşitleme ona dokunmaz |
| Panelde var, kasada yok | Geçişte kasada açılır (fiyatı ve kategorisiyle listelenir) | Hayır |
| Yerel | Kaynağı boş ürün | Hayır: yerel kalır |

Genel engeller (satırsız): panelin kipi `site`, liste tam gelmedi (`complete: false`), kalem eksik ya da bozuk geldi.
Geçiş döneminde panelden açılmış ürünler "zaten panelden" diye yalnız sayılır.

Eski site ürününü ayırmak için rapor (ve "Menüyü tamamen panelden al") sitenin imzalı menüsünü bir kez okur (`GET /api/panel/menu`,
§2.1; düğmeyle, otomatik istek değil). Site bağlı değilse, anahtarı yoksa ya da okuma başarısızsa kasada kapalı duran her
eşleşmeyen site ürünü engelleyen satır olur (nedeniyle); satıştaki ürünün kuralı okumaya bakmaz. Boş liste ya da
kısmen bozuk okuma (kimliği ya da Satışta bilgisi okunamayan kalem) da okunamadı sayılır (K4b): listede görünmeyen
kapalı ürün eski site ürünü sayılıp menüden kaldırılmaz.

Raporun özeti panele gider: `POST {LAFMALIYET_URL}/api/panel/pos/menu/rapor` (şubenin kasa anahtarıyla imzalı; gövde
`{ version: 1, sube, isaret, kaynak, kip, at, engelleyen, genel, sayilar, satirlar }`, satırlar en çok 50 ve yalnız
engelleyen, alan farkı ve açılacak olanlar; kişi adı yok). Uç panelde P6 ile açılır; yokken (404) rapor yalnız kasada
kalır (`panele: "yalniz-kasa"`), başka hata da raporu bozmaz (`panele: "hata"`).

### Kendiliğinden rapor ve geçiş (GEÇ-OTO, 3 Aralık 2026)

Kod `server/sync/panel-menu.ts` › `otomatikTur` (kendi zamanlayıcısı yok). Yalnız kasa panele bağlı, kip `karma`, son
bağlantı yanıtında `menu` alanı var ve menü ucunun geri çekilme süresi (429, 404) dolmuşken; başka her durumda hiçbir şey
yapmaz ve istek atmaz.

- **Rapor:** gün açıkken hiç rapor yoksa ya da kasanın bütünüyle uyguladığı menü işareti son kendiliğinden raporunkinden
  farklıysa; ve gün açık ya da kapalı, panele son gidenin üzerinden 20 saat geçtiyse (panel raporu aldığı andan 24 saat
  sonra "çok eski" sayar ve kipi `panel` yaptırmaz: tazeleme o süre dolmadan gelir, dükkânın açılmadığı günde de). Tetikler: başarılı menü çekimi (tetik A, B, C, gün
  açılışı, yeniden başlama) ve 10 dakikalık bağlantı sorusunun menü turu (`panelMenuTuru`). Kendiliğinden raporlar
  arası en az 15 dakika. "Menüyü panelden almayı dene" ile aynı iç işlev (`raporuCikar`): hiçbir ürün yazılmaz, son rapor
  `rapor`'a, özet panele aynı gövdeyle (`POST /api/panel/pos/menu/rapor`; sözleşme değişmedi). Kasanın az önce
  bütünüyle uyguladığı listenin işareti aynıysa menü ucuna yeniden gidilmez (yalnız sitenin imzalı menüsü bir kez ve
  raporun özeti). **Aynı rapor yeniden gitmez:** raporun özünden (işaret, panelin ve kasanın kipi, sayılar, engelleyen,
  genel nedenler) parmak izi (`oto.izi`); aynıysa ve son gönderim 20 saatten yeniyse panele gitmez. Elle "Menüyü panelden
  almayı dene" bugünkü gibi her zaman gönderir, izi de kaydeder. Gün kapalıyken rapor için menü ucuna yalnız bu günlük
  tazelemede gidilir (az önce uygulanan listenin işaretiyse hiç; kural 6).
- **Geçiş:** panel `panel` istiyor, gün KAPALI ve elle dönüşün kilidi yok: `paneleGec` adla ("Otomatik, gün
  kapalıyken"; denetim kaydı "Menünün kaynağı Asil yönetim paneli oldu (Otomatik, gün kapalıyken): …", geçiş kaydında
  `kim` aynı). Rapor o an yeniden çıkarılır; engel varsa hiçbir şey yazılmaz ve rapor panele gider (aynı süzgeçten;
  0.12.0'dan "Menüyü tamamen panelden al"ın engelinde de); adlı yedek (`panele-gecis-oncesi`) alınamazsa geçilmez; tek işlem ve geri dönüş
  yolu aynı. Tetikler: gün kapanınca (`onPanelMenuDayClosed`: önce bekleyen kip, sonra geçiş), panelin isteği `panel`e
  yeni döndüğünde (bağlantı sorusu ya da menü ucu) beklemeden; sonra gün kapalıyken saatte en çok bir yeniden deneme.
  Gün açıkken `paneleGec`'in iki gün denetimi aynı: menüye hiçbir şey yazılmaz.
- **Elle dönüşün kilidi (`otoKilit`):** kasada "Menüyü yine siteden al" denince konur (yalnız kasadaki düğme; Uzaktan'da
  geri dönüş komutu yok); panel
  `panel` demeye devam etse de kasa kendiliğinden yeniden geçmez. Panelin istediği kip `panel`den başka bir şeye
  (`karma`, `site`) dönünce ya da yetkili biri elle (kasada, Uzaktan'dan) "Menüyü tamamen panelden al"ı başlatınca kalkar (gün açıkken
  başlatılan geçiş reddedilir ama kilit kalkar: kasa gün kapanınca kendisi geçer). Kart bunu söyler
  (`PanelMenuDurumu.kilit`).
- **Hata** kullanıcının ekranına kırmızı hata olarak düşmez (`lastError`, `kipHata` değişmez): `sync_state` ›
  `panel.menu` › `oto` (`denemeAt`, `raporAt`, `isaret`, `izi`, `gonderimAt`, `panele`, `gecisAt`, `gecisSonuc`, `hata`;
  yalnız ekleme). Başarısız rapor son raporu ilerletmez, sonraki tetikte yeniden denenir. Rapor ya da geçiş sürerken
  (`tekGecis` meşgul) kendiliğinden tetik sessizce sonrakine kalır.
- **AsilPOS Uzaktan (`menu.panel`, `{ islem: 'dene' | 'gec' }`):** sahip ve yönetici; yalnız kasa bağlıyken ve kasanın
  son özetinde kip `karma` iken (bulut `kasa_cevrimdisi`, `karma_degil`; bulut özetin `menu` alanını biçimiyle saklar,
  bozuksa düşer), 30 dakikalık ömür. Kasa kasadaki uçları
  uzaktan kimlikle çağırır (önkoşullar aynı); sonuç Geçmiş'te sade Türkçe ("Rapor çıktı: 2 engel var …", "Geçildi: …",
  "Gün açıkken panele geçilmez …", "Geçiş yapılmadı: önce alınması gereken yedek yazılamadı …"). Özette yalnız ekleme
  `menu: { kip, istenen, kilit }`; bu işten önceki kasa türü bildirmez, Uzaktan düğmeyi göstermez, bulut göndermez
  (`kasa_eski`).

Marina'da güncellemeden sonra: kip `karma` ise ilk rapor gün açıkken kasanın ilk menü çekiminden hemen sonra gelir
(yeniden başlama çekimi; gün kapalıyken kurulduysa gün açılınca). Panel `panel` istiyorsa kasa ilk gün kapanışında (ya da
gün zaten kapalıyken bağlantı sorusunun ilk turunda, en geç 10 dakika) engel yoksa geçer; engel varsa geçmez, raporu panele
verir ve gün kapalıyken saatte bir yeniden dener.

### Panele geç (yeniden etiketleme)

`POST /api/sync/panel-menu/gecis`. Önkoşullar sırasıyla: kasa panele bağlı ve `karma`da (`karma_degil`, `zaten_panel`),
panel bu şubede `panel` kipini istiyor (`panel_istemiyor`; bağlantı sorusunun ve menü ucunun `kaynak`'ı), gün kapalı
(`gun_acik`). Sonra:

1. Panelin listesinin tamamı yeniden çekilir, rapor yeniden çıkarılır; **engelleyen satır varsa hiçbir şey yazılmaz**
   (409 `gecis_engelli`, rapor yanıtta ve kartta), yedek de alınmaz.
2. Adlı yedek: `data/backups/<önek>panele-gecis-oncesi-<an>.db` (günlük yedek döngüsüne girmez, silinmez). Alınamazsa
   geçiş yok (500 `yedek_yok`).
3. **Tek veritabanı işleminde:** rapor ürünlerin o anki hâliyle yeniden denetlenir (yedek sürerken site eşitlemesi bir şey
   yazdıysa); eşleşen her site ürünü `extSource = 'panel'`, `extId = <panelin kalem kimliği>` olur (`site_menu_id`,
   `products.id`, kasa alanları, Tükendi, Gizle, istasyon, sıra ve seçenek bağları aynı); eski site ürünleri
   `ext_removed_at` alır; olağan panel eşitlemesi `panel` kuralıyla uygulanır (panelde olup kasada olmayan açılır, ad ve
   kategori panelinki olur; fiyat ve KDV zaten aynı); kip `panel` olur, denetim kaydı `menu.kaynak` ("Menünün kaynağı Asil
   yönetim paneli oldu (Patron): 131 ürün eşlendi, …; satırlar, adisyon kalemleri ve Z aynı (önce yedek alındı: …)").

Ürün satırı silinmediği ve kimliği değişmediği için **adisyon kalemleri, Z, raporlar ve gün sonu gövdesi aynı kalır**
(adisyon kalemi `extProductId`'yi satış anında dondurur; `tests/panel-gecisi.test.ts` ürün sayısını, kimlikleri, adisyon
kalemlerini, iş gününü, Ciro ve Ürünler raporunu ve gün sonu gövdesini geçişten ve geri dönüşten önce ve sonra
karşılaştırır).

### `panel` kipinde

- **Panel eşitlemesi** siteye bağlı kalemi de yönetir (ad, fiyat, L, KDV, kategori, `onMenu`). Kasada o site kimliğini
  taşıyan siteden kalmış ürün varsa yeni ürün açılmaz, o ürün panele bağlanır; yoksa ürün site kimliğiyle açılır ve
  kategorisi siteninse site seçenek grupları (süt, şurup, shot) ilk gelişte bağlanır (`option-profile.ts`). Tetik ve
  istek bütçesi `karma`daki gibi (§4e; kendi zamanlayıcısı yok).
- **Site eşitlemesi daralır** (`panelKipiSiteEsitlemesi`): herkese açık menü yalnız seçenek grupları için okunur, imzalı
  okuma yalnız Satışta / Tükendi ve Tükendi kilidi için (site kimliği olan `panel` ürünlerine, `site_menu_id` ile). Ürün
  açılmaz; ad, fiyat, boy, KDV, görsel ve kategori yazılmaz; CDN bayatlığı yeniden eşitleme istemez. Aralıklar aynı.
  Karar kayıttaki kipten (`panelMenuKaydiKipi`): panel bağlantısı kalksa da (şube seçimi boşaldı, anahtar silindi)
  site eşitlemesi dar kalır; durum kartı sorunu söyler ve "Menüyü yine siteden al" bağlantısız da çalışır.
- Online sipariş, Tükendi yazımı, masa QR'ı, karaoke ve gün sonu satırı bugünkü yollarından, `site_menu_id` ile (K1).
- Kasada ve Uzaktan'da panelden gelen ürünün adı ve fiyatı kilitli (§4e); Tükendi ve Gizle serbest. Panel bağlantısı
  kopsa da (şube seçimi boşaldı, anahtar silindi) kayıttaki kip `panel` kaldıkça kilitli (K4b): bağlantı dönünce panel
  eşitlemesi kasadaki değişikliği ezerdi.

### Geri dönüş (ters etiketleme)

Site kimliği dolu her `panel` ürünü yeniden `laffogato` olur (`extId = site_menu_id`, `ext_rev` ve `ext_removed_at`
boşalır); site kimliği olmayan panel ürünü `panel` kalır (`karma`da panel eşitlemesi yönetir); geçişte işaretlenen eski
site ürünlerinin işareti kalkar. Kip ve etiketler tek işlemde değişir; satır silinmez, kimlik değişmez. Site bağlıysa site
menüsü bir kez eşitlenir (ürünler yeniden siteden): gün açıkken hemen; gün kapalıyken (panelin istediği `karma`ya dönüş
hep gece uygulanır) siteye istek gitmez, gün açılınca bir kez ETag'siz (`server/jobs.ts` › `onSiteMenuChanged`, gece
işaret kalıbı; kural 6). O eşitleme otomatik menü eşitlemesiyle gelir: "Otomatik eşitle" kapalı kasada gelmez; son
geri dönüşten sonra başarılı bir site eşitlemesi olana dek kart (Asil yönetim paneli · menü) Site · menü kartındaki
"Şimdi eşitle"yi önerir (`siteOnerisi`, K4b; gece istek yine yok). Üç yol:

| Yol | Ne zaman | Yedek |
| --- | --- | --- |
| Kasada "Menüyü yine siteden al" (`POST /api/sync/panel-menu/geri`, `senkron.yonet` ve patron PIN'i) | Hemen, gün açıkken de (etiket değişikliği açık adisyonu etkilemez); kip `karma` | `<önek>siteye-donus-oncesi-<an>.db` denenir; alınamazsa da dönülür (güvenli yön) |
| Panelde kip `karma` | Gün kapanınca (bekleyen kip kalıbı) | `<önek>menu-kaynagi-oncesi-<an>.db`; alınamazsa dönülmez, gün kapalıyken yeniden denenir |
| Panelde kip `site` | Hemen; kip `site` | Yok (veri silinmez) |

**Yetki (0.54.0, sahibin kararı 14 Aralık 2026; tasarım §5.2):** "Menüyü tamamen panelden al" ve "Menüyü yine siteden
al" `senkron.yonet` yetkisi (varsayılanda patron ve yönetici), onay penceresi ve **patronun PIN'i** ister (`approverPin`,
server/lib/auth.ts `patronOnayi`): işlemi yapan patron olsa da PIN'ini yeniden girer, yöneticinin isteğini patronun PIN'i
onaylar; patron olmayanın PIN'i hatalı PIN gibi sayılır. PIN denetimi kipin denetiminden önce gelir. Denetim kaydındaki ad
"Müdür, onay: Patron" biçiminde. Uzaktan'da PIN yok: "Menüyü tamamen panelden al"ı yalnız sahip başlatır (`uyeYapabilir`,
bulut ve kasa aynı kuralla; `MENU_GECIS_YALNIZ_SAHIP`), raporu ("dene") yönetici de alır. Kasa kendiliğinden geçişte
(GEÇ-OTO) PIN istemez: o yol panelin isteğine bağlıdır. "Menüyü panelden almayı dene" hiçbir şey yazmaz, PIN istemez.

Kasada dönüldükten sonra panel `panel` demeye devam etse de kasa yeniden kendiliğinden geçmez (`otoKilit`): yeniden geçmek
için yine "Menüyü tamamen panelden al" (kasada ya da Uzaktan'dan); panelin isteği `panel`den başka bir kipe dönüp yeniden
`panel` olursa kasa yine kendisi geçer. Denetim kaydı `menu.kaynak` ("… (Asil yönetim panelinden geri dönüş, Patron). N ürün yeniden siteden
eşitlenecek …"); durum kartında "Geçiş dönemine dönüldü".

**Yedekten geri yükleme** (son çare; ters etiketleme yetmezse): adlı yedekler kasa bilgisayarında
`data\backups\` altındadır (`<önek>panele-gecis-oncesi-<an>.db`, `<önek>siteye-donus-oncesi-<an>.db`,
`<önek>menu-kaynagi-oncesi-<an>.db`). Gün kapalıyken AsilPOS kapatılır, veri klasöründeki veritabanı dosyası (`-wal` ve
`-shm` ile) kenara taşınır, yedek dosyası aynı adla yerine konur ve AsilPOS açılır; yedekten sonraki satışlar kaybolacağı
için yalnız geçişin hemen ardından ve satış yokken yapılır. Buluttan geri yükleme sihirbazı (§4c, `docs/05-KASA-BILGISAYARI.md`)
aynı işi bulut yedeğiyle yapar.

**Sürüm uyumu:** kip `panel`deyken kasa bu sürümden eski bir sürüme dönerse eski sürüm `panel` kaynaklı ürünleri yerel
ürün gibi görür (satış sürer, eşitleme durur); K1 ve sonrası site eşitlemesi kimliği taşıyan ürün varken ikiz açmaz. Yine de
**geri dönüşten önce kip `karma`ya alınır** ("Menüyü yine siteden al"). 0.4.1'den (MO-51a) beri güncelleyici, Merkez ve
kurulum dosyaları bunu kendileri de denetler: aşağıda.

### Menü kipini bilmeyen sürüme inilmez (MO-51a, 1 Aralık 2026)

Kip `karma` ya da `panel` iken kasa o kipi bilmeyen bir sürüme geçmez. Güncelleme kararı derleme numarasına bakar
(`build`, commit zamanı) ve eski derlemeyi zaten kurmaz; ama main'de geri alınan (revert) bir PR **daha yeni numaralı ama
kipi bilmeyen** bir derleme üretir, elle çalıştırılan eski kurulum dosyası da kaldırılmış kurulumun yerine eski kodu
koyabilir. Bu yüzden karar derlemenin **kendi beyanına** bakar (tasarım §11.4 son satır, R4). Beyan iki parçadır, çünkü
kipin adı aynı kalıp anlamı değişebilir (K2'de `panel` panelin sözlüğünde vardı ama kasa onu `site` okuyordu; `panel`
kipini uygulamak K4'te geldi):

- **Derlemenin bildiği kipler:** kanalın `surum.json`'ında `menuKipleri` (ör. `["site","karma","panel"]`; `kanal.mjs`,
  güncelleyicinin `MENU_KIPLERI`'nden). Liste kasanın **uyguladığı** kiplerdir (`shared/panel-menu.ts` `UYGULANAN_KIPLER`,
  `UygulananKip` ondan türer), panelin isteyebileceği kipler (`MENU_KIPLERI`) değil; `tests/menu-kipi-uyumu.test.ts`
  ikisinin eşitliğini denetler. Kasaya yeni bir kip gelirse iki liste birlikte büyür, o PR geri alınınca birlikte küçülür.
- **Kip yetenek seviyesi:** `surum.json` `menuKipSeviyesi` (tam sayı; `shared/panel-menu.ts` `MENU_KIP_SEVIYESI`, güncelleyicide
  aynı değer, test eşit tutar; bugün 1). **Kasanın kipleri uygulama biçimini değiştiren her PR** (yeni kip; bir kipin
  anlamı: site eşitlemesinin daralması, ürün kilidi, ters etiketleme; `panel.menu` kaydının şeması) **bu değeri bir
  artırır** (`AGENTS.md` › Sürüm ve sürüm notları). Kip `site` değilken seviyesi kasadakinden düşük derleme kurulmaz: böyle
  bir PR geri alınınca seviye kendiliğinden düşer, daha yeni numaralı ama kipi eski biçimde uygulayan derleme panel
  kipindeki kasaya gitmez (liste aynı kalsa da).
- Yeni alanlar yalnız eklemedir: eski güncelleyiciler ve Merkez onları yok sayar. `menuKipleri` **yoksa** (0.4.1'den önceki
  derleme) derleme hiçbir kipi bilmez sayılır; `menuKipSeviyesi` yoksa 0.
- **Kasanın kaydı:** sunucu veri klasörüne `guncelleme/menu-kipi.json` yazar (`{kip, bekleyen, seviye, at}`; `seviye`
  çalışan sürümün `MENU_KIP_SEVIYESI`'si; açılışta ve kip ya da gün kapanınca uygulanacak kip değişince;
  `server/lib/surum.ts` `writeMenuKipi`, `server/sync/panel-menu.ts` `menuKipiDosyasi`). Gereken kipler kayıttaki kip ile
  bekleyen kiptir, `site` hariç (`shared/menu-kipi-uyumu.ts` `gerekenKipler`). Dosya yoksa ya da okunamazsa gereken kip
  yoktur (bugünkü davranış); `seviye` yoksa yalnız listeye bakılır.
- **Karar** (`bilinmeyenKipler`): gereken kip yoksa her derleme uygun. Varsa hedefin seviyesi kayıttakinden düşükse gereken
  kiplerin hepsi bilinmez sayılır; değilse listede olmayanlar.
- **Güncelleyici** (`guncelle.mjs` `planUpdate`, `readMenuKipi`): kanaldaki derleme gereken kiplerden birini bilmiyorsa ya da
  seviyesi düşükse indirmez ve kurmaz; elle "Şimdi güncelle" ve Merkez'in gönderimi de aşamaz. İndirilmiş sürüm kurulmadan hemen önce kayıt
  yeniden okunur (gün içinde geçiş dönemi açıldıysa gün kapanınca kurulmaz). Durumda Türkçe not: "Yeni sürüm 0.4.2 (…)
  kurulmadı: menünün Asil yönetim panelinden alınmasını bilmiyor, menü bozulmasın diye bu kasaya kurulmaz. Daha yeni bir
  sürüm çıkınca kurulur" (Yönetim › Ayarlar ve yedek, Merkez'de satırın ayrıntısı).
- **Merkez** (`api/_merkez.ts`): kasa nabızda `gerekenKipler` ve `menuKipSeviyesi` söyler (eski kasa göndermez: kısıt
  yok). Kanalın son sürümü bunları bilmiyorsa (ya da seviyesi düşükse) "Şimdi güncelle" ve "Güncellemeyi gönder" o dükkâna
  yazmaz (yanıtta `kipEngeli` sayısı), hedef kanalın sonuna taşınmaz (otomatik dükkân kurulu derlemesinde kalır), satır
  "Güncelleme gönderilmedi" yerine "Son sürüm bu dükkâna gönderilmez" der ve nedeni yazar (`installView` › `kipEngeli`).
  Engel gönderimden sonra çıktıysa (panel geçiş dönemini sonra açtı) o gönderimin "Gönderildi" adımı gösterilmez.
- **AsilPOS Uzaktan** › Kasa › "Gün sonu al ve güncelle": aynı karar (`requestUpdateNowFor`). Engel varsa gün sonu yine
  alınır, güncelleme gönderilmez; `POST /api/kontrol/komut` yanıtı `guncelleme: {sonuc: 'kip', not}` taşır (yalnız
  ekleme; `istendi` ve `guncel` de) ve panel duyuruda nedeni yazar.
- **Kurulum dosyası** (`asilpos.nsi`, derleme `-DMENU_KIPLERI` ve `-DMENU_KIP_SEVIYESI`) ve **siteden kurulum**
  (`web-kurucu.ps1`, gömülü ve kanaldan okunan sürümün `menuKipleri` ve `menuKipSeviyesi`): "daha yeni kurulu"
  denetiminden sonra veri klasöründeki kaydı okur; bilinmeyen kipte ya da kayıttakinden düşük seviyede kurmadan çıkar
  (kurulum dosyası çıkış kodu 7, iletiyle; siteden kurulum iletiyle).
- **Açılış (güvenli kip):** kayıttaki kip bu sürümün tanımadığı bir değerse (kasa daha yeni bir sürümden indirilmiş) kasa
  menüyü hiçbir kaynaktan değiştirmez: site eşitlemesi `panel`deki gibi dar, panel eşitlemesi, bekleyen kip ve "Menüyü
  yeniden siteden al" durur, panelden gelen ürünler kilitli; satış sürer, durum kartı "AsilPOS'u güncelleyin" der.

**Sınırlar (kodla kapatılamaz):** seviye yalnız artırılınca işe yarar: kipin uygulanışını değiştirip `MENU_KIP_SEVIYESI`'yi
artırmayan PR geri alınırsa denetim onu görmez (kural `AGENTS.md`'de; inceleme yakalar). 0.4.1'den önceki sürümler bu
denetimleri taşımaz. Onların kurulum dosyası, kurulu
derleme okunabildiği sürece zaten kurmaz ("daha yeni kurulu"); ama AsilPOS kaldırılıp (veriler kalır) eski bir kurulum
dosyası çalıştırılırsa ya da main'de bu işi de içine alan bir aralık geri alınırsa denetim yoktur. K2'den önceki sürüm
`sync_state` › `panel.menu`'yü hiç okumaz (güvenli kipe de giremez). O durumda yol yukarıdakidir: önce kip `karma`, sonra
sürüm; kasada yanlış sürüm açıldıysa "Şimdi güncelle" ile geri gelinir.

**Testler:** `tests/menu-kipi-uyumu.test.ts` (kuralın iki kopyası, manifest, Merkez, kurulum dosyaları, sunucunun kaydı ve
güvenli kip), `tests/guncelleme.test.ts` › "menünün kaynağı" (kip `site` iken bugünkü gibi; `panel`/`karma` iken kipi
bilmeyen ya da seviyesi düşük derleme reddedilir, bilen kurulur; indirildikten sonra kip değişince kurulmaz),
`tests/kontrol-bulut.test.ts` (Uzaktan'ın "Gün sonu al ve güncelle"si engelde nedeni döner).

### Şube profilini bilmeyen sürüme inilmez (profil seviyesi, KP-4, 9 Aralık 2026)

Yukarıdaki düzenin eşi, şube profili için (ülke, para birimi, vergi; profilin kendisi panelden gelir, `shared/profil.ts`).
Göçlerin hepsi yalnız ekleme olduğundan önceki sürüme dönüş, Merkez'in hedefi ya da eski bir kurulum dosyası Kenya kasasını
profili bilmeyen bir derlemeye indirebilirdi: o derleme KES'i ₺ gösterir, %16'lı kalemi atlar.

- **Profil yetenek seviyesi:** `shared/profil.ts` `PROFIL_SEVIYESI` (güncelleyicide `guncelle.mjs` aynı değer, test eşit
  tutar; bugün 15: 1 profil okunur ve saklanır, KP-4; 2 para biçimi ve tam şilin yuvarlaması profilden, KP-5a; 3 elle
  yazılan simge, fişin son eki, sayımın küpürleri, nakit önerisi ve tuş takımı profilden, KP-5b; 4 gün sonu gövdesi
  profilden: `currency`, tutarlar şubenin para biriminin ana biriminde ve mobil para, KP-8, §4 "Para birimi"; 5 vergi
  oranı listeleri profilden: ürün ekranı, ürün yazımı, panel menüsünün kabulü ve kasanın Uzaktan ürün komutu doğrulaması,
  KP-6a, §4e "KDV oranları" ve §4i; 6 mağaza ve yurt dışı ön ayarı: servis ücreti (Türkiye KDV'siyle Z satırı) ve yazarkasa
  (Türkiye'nin mali cihazı) Türkiye kafesine, ekranlar ve uçlar profilin kapılarına bağlı, KP-12, §4i; 7 mağaza kasasının
  stok defteri: `perakende` ve `stok` özelliğiyle satış stoğu düşürür, KP-16a, §4k; 8 vergi kodu: profilde vergi bölümü
  varsa ürünün ve kalemin kodu saklanır, kalemde satışta donar, KDV dökümü oran ve kod başınadır, KP-6b, §4 `z.vat[].code`; 9 … 12 `shared/profil.ts`'teki açıklamada: işlem kodu, panelden stok belgesi,
  günler arası iade, Uzaktan ürün komutunda vergi; 13 iç depolar ve depo transferi: stok hareketi yer taşır, sayım yalnız
  kendi yerini sayar, §4l seviye 3; 14 deneme bitirilirken mağazanın sayımı ve stoğu korunur, §4.3; 15 fiyatı girilmemiş ürün mağazada fiyatsız satılmaz (docs/09-KENYA-PERAKENDE.md) (stok belgesi seviyesinin 4 olması profil seviyesini değiştirmez: o seviye panelle bağlantıda pazarlık edilir, §4l)). **Para,
  vergi, vergi bildirimi ve stok davranışını profile bağlayan her PR bu değeri bir artırır**; o PR geri alınınca seviye de
  düşer (`AGENTS.md` › Sürüm ve sürüm notları). Derleme seviyesini kanala yazar: `surum.json` `profilSeviyesi`
  (`kanal.mjs`); alanı olmayan eski derleme 0 sayılır.
- **Kasanın kaydı:** uygulanan ya da gün kapanınca uygulanacak profil varsayılan değilse kasanın gerektirdiği seviye çalışan
  sürümün `PROFIL_SEVIYESI`'sidir (`gerekenProfilSeviyesi`), değilse 0. Sunucu onu veri klasörüne `guncelleme/profil.json`
  (`{seviye, at}`; şubenin dili Türkçe değilse `dil` de, denetim bu alana bakmaz: `docs/10-DIL.md` §3; menü kipinin
  `menu-kipi.json`'ından ayrı) yazar: açılışta ve profil kaydı değişince
  (`server/lib/surum.ts` `writeProfilSeviyesi`, `server/sync/panel-profil.ts` `profilSeviyesiDosyasi`). Profil varsayılana
  dönünce dosya silinir. Merkez nabzında `profilSeviyesi` (0 ya da seviye).
- **Karar** (`profilEngeli`): hedefin seviyesi (alan yoksa 0) kasanın gerektirdiğinden düşükse hedef profili uygulayamaz.
  **Profili varsayılan olan (ya da hiç profil almamış) kasada gereken seviye 0'dır: denetim hiçbir şeyi engellemez**
  (bugünkü her Türkiye kasası; `tests/profil-seviyesi.test.ts` sabitler).
- **Güncelleyici** (`planUpdate`, `readProfil`): seviyesi düşük derlemeyi indirmez, kurmaz; indirilmiş sürümü kurmadan önce
  dosyayı yeniden okur; bilinçli dönüş (`rollback`) de inmez. Durumda Türkçe not ("… şube profilini (ülke, para birimi,
  vergi) bilmiyor, tutarlar ve vergi yanlış görünmesin diye bu kasaya kurulmaz").
- **Merkez** (`api/_merkez.ts` `profilEngeliFor`, `uyumEngeliNotu`): menü kipi engeliyle aynı yol: "Şimdi güncelle" ve
  "Güncellemeyi gönder" yazmaz (yanıttaki `kipEngeli` sayısına girer), hedef kanalın sonuna taşınmaz, satırın `kipEngeli`
  notu profilin nedenini söyler.
- **Önceki sürüme dönüş** (§4g): yeni denetim satırı "Şube profili" (`profil`; reddin kodu `donus_profil`); "Bu sürümde
  kalsın" da (`kalmaEngeli`) profili uygulayamayan daha yeni sürümü sabitlemez. Uzaktan aynı denetimi Merkez kaydındaki
  `profilSeviyesi`'yle yapar.
- **Kurulum dosyası** (`asilpos.nsi`, derleme `-DPROFIL_SEVIYESI`; çıkış kodu 8, iletiyle) ve **siteden kurulum**
  (`web-kurucu.ps1`, gömülü ve kanaldan okunan sürümün `profilSeviyesi`): menü kipi denetiminden sonra `profil.json`'ı okur,
  kayıttakinden düşük seviyede kurmadan çıkar.

**Sınır:** menü kipindeki gibi seviye yalnız artırılınca işe yarar; bu işten önceki sürümler denetimi taşımaz (kurulum
dosyaları dosyayı okumaz). Profilli kasa bugün yoktur: ilk Kenya kasası bu işten sonraki sürümle kurulur.

## 4g. Önceki sürüme bilinçli dönüş (GERİ1, 1 Aralık 2026)

Sahip: "Daha önceki sürüme de inebilsin; kasa da bunu yapsın, Uzaktan da yapılabilsin." MO-51a (§4f) **kazara** inmeyi
kapatır (güncelleyici, Merkez ve kurulum kendiliğinden eski derlemeye inmez); bu iş patronun, yöneticinin ya da sahibin
**bilerek** başlattığı dönüşü ekler. İkisi çelişmez: "daha eski" denetimi yalnız güncelleyicinin dönüş isteğiyle (`donus`
bayrağı) aşılır; MO-51a'nın kip engeli dönüşte de geçerlidir.

**Seçilebilir sürümler (kanal):** `kanal.mjs` her main derlemesinde `dist/web/guncelleme/surumler.json` yazar
(`scripts/kasa/windows/kurulum/surum-gecmisi.mjs`): `{v: 1, uretildi, surumler: [...], gocler: [...]}`. `surumler` bu derlemenin
`surum.json`'ı ve canlı kanaldaki önceki derlemelerdir, en yeni üstte, en çok 10 (GitHub Releases'teki son 10 kuralıyla aynı
sayı); her kayıt bir `surum.json`'dır, yanında sürüm notlarından o sürümün maddeleri (`ozet`, `CHANGELOG.md`). Önceki
derlemelerin yükü (`lafpos-app-<build>.zip`, ~2 MB) Vercel'in **üretim** derlemesinde canlı kanaldan
(`https://lafpos.laffogato.net/guncelleme/`) indirilir, manifestteki SHA-256 ve boyla doğrulanır ve yeni derlemenin yanına
yeniden konur: kasa önceki sürümü her zamanki kanaldan, her zamanki doğrulamayla alır; GitHub'a ve deponun görünürlüğüne
bağlı kalmaz (GitHub Release'te yalnız kurulum dosyası var ve eski kurulum dosyaları "daha yeni kurulu" diye inmez).
Doğrulanamayan derleme listeye girmez; canlı kanal okunamazsa liste yalnız bu derlemeyle yazılır (derleme düşmez). Önizleme,
Windows CI ve yerel kanal derlemesi canlı kanala sormaz (`ASILPOS_KANAL_GECMIS` ile açıkça verilebilir, `0` kapatır). İlk
üretim derlemesinde liste canlı `surum.json`'dan başlar: 0.4.1'e (MO-51a) dönülebilir. `vercel.json` listeyi önbelleksiz sunar.

Manifestte yeni alanlar (yalnız ekleme; eski güncelleyiciler yok sayar): `goc` (`{son, ad}`: derlemenin bildiği son göç,
drizzle günlüğünden; eski derlemede yükteki `drizzle/meta/_journal.json`'dan okunur) ve `sabitleme: 1` (sabitlemeyi ve
dönüşü bilen güncelleyici, 0.5.0 ve sonrası).

**Denetimler** (`shared/surum-donusu.ts` `donusDenetimleri`; kasa ve Uzaktan aynı kuralla, sırasıyla):

| Denetim | Geçer | Geçmezse |
| --- | --- | --- |
| Önceki sürüm | Hedef kurulu derlemeden eski | "Bu sürüm zaten kurulu", "kurulu sürümden yeni", derlemesi bilinmeyen sunucu (git) |
| Gün kapalı | Açık gün yok | "Kasada gün açık: dönüş gün sonundan sonra yapılır" (canlı şubede plansız kesinti yok); banka gün sonu sürerken de ret |
| Veritabanı uyumu | Veritabanının son göçü (`__drizzle_migrations.created_at`) hedefin bildiğinden yeni değil ya da aradaki göçlerin hepsi ileri uyumlu | Geri alınamaz göçün adı ve nedeni; düzey bilinmiyorsa ya da veritabanının son göçü listede yoksa da ret |
| Menünün kaynağı | Kip `site` ya da hedef kasanın kipini (seviyesiyle) biliyor (§4f `bilinmeyenKipler`) | Ret ve yol: önce kasada "Menüyü yine siteden al" ya da panelde menünün kaynağını siteye almak (kip `site`), sonra yeniden dene |
| Şube profili | Profil varsayılan ya da hedefin profil seviyesi kasanınkinden düşük değil (§4f "Şube profilini bilmeyen sürüme inilmez") | Ret: tutarlar ve vergi yanlış görünürdü; daha yeni bir sürüm seçilir |
| Uzaktan anahtarı (yalnız ortak anahtarı olmayan kasada; kafede satır yok) | Hedef 0.88.0 ya da yenisi | Ret: eski sürüm yalnız şube anahtarıyla Uzaktan'a bağlanamaz, uzaktan görünüm ve bulut yedeği sessizce kapanırdı. Uzaktan'ın listesi bunu bilmez (nabızda yok), kasa komutu alınca reddeder |
| Sürüm sabitlenir | Hedef sabitlemeyi biliyor ya da kasa Merkez'e bağlı | Ret: dönülen eski sürüm ertesi gün yine yeni sürüme çıkardı |

**İleri uyumlu göç** (`gocUyumu`; kanal `gocler`'e yazar): yalnız ekleme: `CREATE TABLE`, `CREATE INDEX`, boş bırakılabilir ya
da varsayılanlı `ADD` sütun, yeni tabloya ya da bu göçte eklenen boş sütunu içeren benzersiz dizin (eski sürüm o sütunu
yazmaz, SQLite'ta NULL'lar çakışmaz). Silme, ad değiştirme, veri değiştirme (`UPDATE`/`INSERT`/`DELETE`), tablonun yeniden
kurulması (`PRAGMA`), varsayılansız zorunlu sütun, var olan tabloya benzersizlik kuralı uyumsuzdur: o göçü içeren aralığa
dönülmez. Bugünkü 29 göçün hepsi ileri uyumludur (test denetler; uyumsuz bir göç yazan bunu bilerek değiştirir). Eski
sürümün drizzle göçleyicisi veritabanındaki daha yeni göçü görünce hiçbir şey uygulamaz; yeni tablo ve sütunları yok sayar.

**Menü kipinde neden ret:** kipi kendiliğinden `site`ye almak menünün kaynağını değiştirir (ürün, ad, fiyat); bu panelin ve
kasadaki yedekli "Menüyü yine siteden al"ın (§4f, K4 geri dönüş yolu) kararıdır, sürüm dönüşünün yan etkisi olamaz.
Güvenli olan reddetmek ve yolu yazmaktır.

**Kasada:** Yönetim › Ayarlar ve yedek › Sürüm ve güncelleme › "Sürüm seç" (2 Aralık 2026'ya dek adı "Önceki sürüme dön";
patron ve yönetici; `ayar.yonet`).
Liste yalnız açılınca okunur (`GET /api/admin/guncelleme/surumler`; kanaldan, bir dakika bellekte; düzenli istek yok),
her sürüm notu, maddeleri ve denetimleriyle; "Bu sürüme dön" onay penceresi kasayı, sürümü, denetimleri gösterir, neden
zorunludur. `POST /api/admin/guncelleme/donus` `{build, neden}` (`server/sync/surum-donusu.ts` `onceSurumeDon`): yalnız
Windows kurulumunda (bekçi); denetimler yeniden; **adlı yedek** `<önek>surum-donusu-oncesi-<an>.db` (var olan yedek yolu,
Yönetim › Yedekler'den geri yüklenir; alınamazsa dönülmez, 409 `donus_yedek`); **sabitleme** (veri klasöründe
`guncelleme/sabit.json`: `{build, surum, at, kim, neden, donus}`); denetim kaydı (`guncelleme`, "Önceki sürüme dönüş: 0.4.1
(…), isteyen …. Neden: …. Yedek: …. Sürüm sabitlendi"); güncelleyiciye istek (`guncelleme/istek.json` `{by: 'donus',
donus: {build, surum}}`). Reddin kodu `donus_<denetim>` (`donus_gun`, `donus_goc`, `donus_kip`, `donus_profil`, `donus_sabitleme`,
`donus_surum`), iletisi Türkçe neden.

**Merkez'e bağlı kasada sıra:** dönülen eski sürüm sabitlemeyi bilmez; onu Merkez'in hedefi tutar (eski güncelleyiciler
Merkez'in derlemesini üst sınır sayar, `merkezCap`). Bu yüzden istek ancak Merkez sabitlemeyi aldıktan sonra yazılır: kasa
nabızda `sabit` gönderir, yanıt `sabit: {build, at}` ile geri söyler (`nabizSonrasi`). Kasadaki düğme bir nabzı öne alır
(yeni düzenli istek yok); onay gelmezse dönüş bekler (`sync_state` › `guncelleme.donus`) ve 30 dakikada bırakılır, sabitleme
kalkar (`bekleyenDonusuBirak`). Süre nabzın başarısına bağlı değildir: dakikalık tik (`server/jobs.ts` `donusTiki`; yerel
okuma, ağ isteği yok), nabızdan önce ve sonra, ekranın listesi ve açılış bakar; süre onaydan önce denetlenir, internet saatler
sonra dönünce gelen onay dönüşü başlatmaz. Merkez'e bağlı olmayan kasada istek hemen yazılır.

**Güncelleyici** (`guncelle.mjs` `rollback`): kanalın `surumler.json`'undan hedefi bulur (aynı host, manifest doğrulaması),
kurmadan hemen önce yeniden bakar: hedef kurulu derlemeden eski, MO-51a kip engeli yok, gün kapalı ve banka gün sonu
sürmüyor. Sonra olağan yol: yükü indirir ve doğrular (Node ve better-sqlite3 gerekirse), `app.yeni`, sunucu durur,
veritabanının kopyası (`<önek>guncelleme-<build>-…db`), `app` ↔ `app.eski`, deneme (60 sn'de `/api/health` hedef derlemeyi
söylemeli), başarıda 75 koduyla yeni (eski) sürümle açılış. Dönüş kurulmazsa (gün bu arada açıldı, yedek ya da dosya
değişimi olmadı, dönülen sürüm açılmadı) kurulu sürüm çalışır, sabitleme kalkar, neden durumda: `durum.json` `donus`
`{build, surum, at, durum: suruyor | tamam | basarisiz | reddedildi, mesaj}` (güncelleyici meşgulken reddedilen dönüşün izi
de o dönüşün hedefini taşır). Sunucu yapılmayan dönüşü denetim kaydına bir kez yazar (`donusSonucunuKaydet`): açılışta ve
dakikalık tikte; güncelleyici sunucuyu durdurmadan reddettiğinde (gün açık, liste yok, kip engeli, meşgul) kayıt sunucunun
yeniden açılmasını beklemez. Dönülen eski derleme `basarisiz` listesine yazılmaz.

**Sabitleme:** güncelleyici (0.5.0 ve sonrası) sabitlenen derlemeden yenisini kurmaz, "Şimdi güncelle" de (sunucu 409
`sabit`); durum "Sabit sürüm: 0.4.1; yeni sürüm … sabitleme kaldırılınca kurulur". Kasada "Sürümü sabitle" (kurulu sürüm) ve
"Sabitlemeyi kaldır" (`POST /api/admin/guncelleme/sabit` `{sabit, neden?}`; patron ve yönetici; denetim kaydı; nabız hemen).
Merkez (`api/_merkez.ts`): nabızdaki `sabit` saklanır; alan **yoksa** (sabitlemeyi bilmeyen eski sürüm, yani dönülen kasa)
son bildirilen korunur, `null` gelirse kalkar. Geçerli sabitleme varken `targetFor` sabitlenen derlemeyi söyler, "Şimdi
güncelle" ve "Güncellemeyi gönder" o dükkâna gitmez (`UpdateAsk` `sabit`, yanıtta `sabit` sayısı), satır "Sabit sürüm: …"
ya da "0.4.1 sürümüne dönüldü" der (kim, ne zaman, neden ipucunda). Uzaktan'dan kaldırmak: `POST merkez/sabit-kaldir`
`{id}` (sahip) kaldırılan sabitlemenin anını panelin alanına yazar (`sabitKaldirildi`); nabız yanıtı onu kasaya söyler,
sabitlemeyi bilen kasa kendisindekini kaldırır; eski kasayı zaten yalnız Merkez tutuyordu, olağan güncellemeyle yeni sürüme
çıkar. Sabitlemeyi bilmeyen eski sürümde kasada "Şimdi güncelle"yle yeni sürüm kurulursa yeni sürüm açılışta sabitlemeyi
kaldırır (sabitlemeden sonra kurulmuş, daha yeni derleme).

**Bu sürümde kalsın (MERKEZ-SURUM, 0.10.0):** listede eski sürümün düğmesi "Bu sürüme dön", kurulu ve daha yeni sürümün
düğmesi "Bu sürümde kalsın". Denetim `shared/surum-donusu.ts` `kalmaEngeli` (kasa, bulut ve arayüz aynı): kasanın derlemesi
bilinmeli; eski sürüm seçilmez (ona yalnız dönüş iner, göç uyumu ve yedekle); kasanın menü kipini bilmeyen yeni sürüm seçilmez
(MO-51a, `bilinmeyenKipler`). Liste her satırda nedeni taşır (`kalEngel`; kasada `GET /api/admin/guncelleme/surumler`,
Uzaktan'da `KontrolPaneli.surum`; eski bulut alanı göndermez). Kasada `POST /api/admin/guncelleme/sabit` `{sabit: true,
build, neden?}` (`surumdeKal`; `build` yoksa eskisi gibi kurulu sürüm): kanalın listesinden doğrulanır, `sabit.json`
`{donus: false}` yazılır, denetim kaydı "Sürüm seçildi: 0.6.0 (…), seçen …"; bekleyen dönüş varken 409 `donus_bekliyor`,
ret kodu `sabit_engeli`. Kurulu sürüm seçilirse "Sürümü sabitle" ile aynıdır. Daha yeni sürüm seçilirse kasa ona **gün
kapalıyken** geçer ve orada kalır: güncelleyici (`guncelle.mjs` `sabitHedefi`, saf) sabit yokken kanalın son sürümünü,
sabitlenen derleme kurulandan yeniyse **o derlemeyi** hedefler (yükü `surumler.json`'dan, 30 dakika bellekte; yalnız bu
durumda okunur. Sabitlenen derleme bellekteki listede yoksa `surumlerBellektenMi`: elle istekte ve listeden sonra yazılan
sabitlemede hemen, yoksa en geç 5 dakikada bir yeniden okunur), sabitlenen derleme kurulu ya da eskiyse yerinde kalır. Kurulum olağan yoldan (veritabanının kopyası,
deneme, MO-51a `planUpdate` ve kurmadan hemen önce yeniden). Seçilen sürüm listede artık yoksa kurulmaz, durum "Seçilen
sürüm … güncelleme kanalının listesinde artık yok". **"Şimdi güncelle"** sabit yokken bugünkü gibi en yeni sürümü kurar;
sabitlenen derleme kurulandan yeniyse onu ister (`POST /api/admin/guncelleme` 200; kurulu ya da eskiyse eskisi gibi 409
`sabit`) ve **gün açıkken asla kurmaz**: sunucu `simdi`'yi yok sayar, güncelleyici indirilen yükü `sabitli` işaretler ve
`force`'u aşmaz, kasadaki güncelleme teklifi (`/guncelleme/teklif`) seçilen sürümde "Şimdi" sormaz. Merkez'in "Şimdi
güncelle"si ve Uzaktan'ın "Gün sonu al ve güncelle"si (`askUpdate` → `updateAskFor(…, sabitliKurar)`) sabitlenen yeni
derlemeyi ister, hedefi o derlemeye yazar; "Güncellemeyi gönder" sabit kasaya eskisi gibi gitmez. Merkez'in hedefi
(`targetFor`) zaten sabitlenen derlemedir: "Ben gönderince"de de kasa seçilen sürüme gün kapalıyken geçer.

**Uzaktan:** Kasa sekmesinde "Sürüm" kartı (`KontrolPaneli.surum`: kanalın listesi aynı sitenin statik dosyasından, Merkez'in
zaten okunan kaydıyla; Redis komutu eklenmez): kasadaki sürüm, sabitleme, sürümler ve kasanın son nabzına göre denetimler;
"Bu sürüme dön" onay penceresi (şube, sürüm, denetimler, neden) `surum.donus` komutunu var olan komut yoluyla kuyruğa koyar
(`docs/UZAKTAN-YONETIM.md`; yalnız sahip, yalnız kasa bağlıyken, 30 dakikalık ömür; bulut denetimleri önceden yapar, kasa
yeniden yapar). Sonuç Geçmiş'te ("uygulandı": dönüş başladı; "reddedildi": neden); dönüş bitince satır "0.4.1 sürümüne
dönüldü". Nabız yalnız iki alan büyür (`sabit`, `gocSon`); Upstash komut sayısı değişmez. Kart ve Merkez'in dükkân
penceresindeki Sürüm bölümü tek bileşendir (`src/pages/kontrol/SurumBolumu.tsx`; kart `kap="kart"`, pencere `kap="bolum"`):
kasada şu anki sürüm, son sürüm, liste (en çok 10), "Bu sürüme dön" (`surum.donus`) ve kasa türü bildiriyorsa "Bu sürümde
kalsın" (`surum.sabit`: yalnız sahip, yalnız kasa bağlıyken, 30 dakikalık ömür; bulut `kalEngel`'e göre önceden reddeder
(`sabit_engeli`), kasa `surumdeKal` ile yeniden denetler). Türü bildirmeyen kasada düğme yok, bulut 409 `kasa_eski`.
Merkez penceresinde bölüm yalnız sahipte, örnek görünümde değil ve kasa `surum.donus`'u bildiriyorsa görünür
(`surumBolumuGorunur`); komut seçili şubeden bağımsız o dükkânın kasasına gider (`x-laf-dukkan` ve `hedef` dükkânın
kurulumu). Son sürüm isteği son 24 saatte reddedildiyse nedeni bölümde yazar (pencerede Geçmiş yok).

**Testler:** `tests/geri-donus.test.ts` (denetimlerin her dalı, göçlerin ileri uyumu, kanalın listesi, güncelleyicinin
dönüşü, sabitleme, MO-51a engelinin bozulmadığı), `tests/geri-donus-kasa.test.ts` (kasa ve Merkez uçtan uca: liste, ret
dalları, yedek alınamadı, dönüş, sabitken güncelleme yok, eski sürümün nabzı, Uzaktan'dan kaldırma, `surum.donus` komutu;
"Bu sürümde kalsın", seçilen sürümde "Şimdi güncelle" ve `surum.sabit` komutu), `tests/merkez-surum.test.ts` (ortak bileşen,
Merkez penceresinde kim görür, `kalmaEngeli`, Merkez'in seçilen sürümü istemesi, pencerenin düzeni) ve
`tests/kontrol-bulut.test.ts` (`surum.sabit` bulut ön denetimi, eski kasa).

## 4h. Yerel ikizler (MARINA-İKİZ, 3 Aralık 2026)

Marina'da ModPOS döneminden kasada açılmış ~100 yerel ürün (kaynağı boş) satılıyor, aynı adlı siteli kopyaları gizli.
Yerel ürün panelden ve siteden fiyat almaz: panelde yapılan fiyat değişikliği Marina'da etkisiz kalır ve panele geçiş
(§4f) yerel kopyayı satmayı sürdürürdü. Sahibin kararı (3 Ara): Marina'da müşterinin gördüğü fiyat ve boylar bugünküyle
aynı kalır.

- **Eşleme** (`shared/menu-ikiz.ts`): ad anahtarı (küçük harf, ı/i ş/s ç/c ğ/g ö/o ü/u, noktalama ve boşluk yok sayılır)
  aynıysa kesin ikiz; adı farklı ama elle doğrulanmış aynı fiyatlı 12 çift `ELLE_IKIZLER`'de (magnolyalar, Crunchy
  Granola, L'Af Mango, Iced White Chocolate Mocha, Koska Fındık, Rosbeef Sandviç, Tiramisu, Hindistan Cevizli Bar).
  "HİNDİ FÜME BAGEL ↔ Hindi Fümeli Sandviç" ve "Limon Melisa ↔ Limonlu Cheesecake" eşlenmez (`ESLENMEZ`). Menüden
  kaldırılmış siteli ürün ikiz sayılmaz; aynı anahtarda birden çok siteli/panelli ürün varsa satır "elle bakılmalı".
- **Geçiş raporu** (§4f): görünen yerel ürünün ikizi varsa satır `ikiz` türünde ve **engeller** (`sayilar.ikiz`, yalnız
  ekleme); yerel kopya gizlenince engel kalkar, ürün "yerel" satırına döner. Panel bilmediği türü adıyla gösterir.
- **Kuru çalıştırma** (`POST /api/sync/menu-ikiz/dene`, Uzaktan `menu.ikiz` `dene`): hiçbir şey yazmaz; liste
  `sync_state` › `menu.ikiz`'e ve Uzaktan özetine. Satır durumları: Uygulanır, Fiyat farkı (fiyat, L fiyatı ya da KDV
  oranı farklı: dokunulmaz; önce panelde Fiyatlar › Şube fiyatı kasadaki fiyata, KDV oranı kasadakine eşitlenir. KDV
  farkında müşterinin ödediği aynı kalırdı ama fişteki vergi ve yazarkasanın KDV kısmı ürünün oranından seçilir; vergi
  kodlu şubede (KP-6b) oran aynıyken vergi kodu farklıysa da, ör. kasada muaf A, panelli kopyada sıfır oranlı C: fişteki
  ve Z'deki vergi satırı değişirdi; Türkiye'de kod yok, karşılaştırılmaz), Elle
  bakılmalı (aynı anahtarda birden çok dış ürün, siteli kopya Tükendi ya da onu kapsayan etkin happy hour kuralları yerel
  kopyanınkinden farklı: indirim değişirdi), Zaten tamam (iki kopya da gizliyse de: bugün satılmayan ürün menüye
  çıkmaz). Uygulanır satırda `uyari` (yalnız ekleme): sipariş fişinin düştüğü hazırlık yeri (`stationFor`: ürünün ya da
  kategorisinin istasyonu) ya da kategori değişir, paket platformunun Ürün eşlemesi yerel kopyaya bağlı (eşlenmiş
  platform kalemi gizli yerel kopyaya düşmeyi sürdürür). Adı farklı her satırda notta "adı ekranda ve fişte … olur".
  Uzaktan özetindeki liste bayt bütçesine sığdırılır (`ikizOzetiniSigdir`; kasa özeti en çok 64 KB,
  `KONTROL_DURUM_EN_COK`, aşarsa bulut özetin tamamını saklamazdı): sondan kısalır, `kesilen` artar, sayılar ve parmak
  izi aynı kalır.
- **Uygulama** (`.../uygula`): yalnız gün kapalıyken, kuru çalıştırmanın parmak izi şimdiki planla aynıyken (değiştiyse
  yeni liste yazılır, 409 `plan_changed`), isteyenin gördüğü listenin parmak izi (`{ iz }`, Uzaktan `MenuIkiz.iz`, yalnız
  ekleme; bulut da özetteki listeyle karşılaştırır) son kuru çalıştırmanınkiyle aynıyken (kart eski listeyi gösterirken
  yeni liste uygulanmaz), bekleyen İKİZ-OTO onayı yokken ve adlı yedekten (`ikiz-oncesi`) sonra, tek işlemde. Yalnız
  notsuz kesin satırlar yazılır (`elleSecimi`, 0.33.1: `otoSecimi`'yle aynı kural, sahibin hariç tuttukları yok):
  dikkat notlu, elle eşlenen (`ELLE_IKIZLER`), sahibin kaldırdığı (`KALDIRILAN`) ve temizlenecek (`TEMIZLENECEK`)
  satırlar toplu uygulanmaz. Kart ve sonuç iletisi dışarıda kalanları nedene göre sayar (`disaridaDokumu`: "1 dikkat
  notlu, 1 elle eşlenen, 1 temizlenecek"); kart her dışarıda kalan satırın altında nedenini ve yolunu yazar: dikkat
  notlu satır notun nedeni giderilince (platform eşlemesi siteli kopyaya, hazırlık yeri ve kategori eşitlenince…), elle
  eşlenen satır yerel kopyanın adı siteli kopyanınkiyle aynı yapılınca (`kesin` olur) toplu uygulanır; kaldırılan ve
  temizlenecek ürün ürün ürün gizlenir. Ürünü elle gizleyip açmak Büyük boyu kapalı tutmaz (`menu.boy-kapali`'ye yalnız
  uygulama yazar): Büyük boyu kapanacak satırda kart bunu ayrıca söyler. Parmak izi yine bütün "Uygulanır"
  satırlarındandır. **Yetenek kapısı (0.33.1, yalnız ekleme):** kasa özette `ikiz.elleNotsuz: true` bildirir (bulut ve
  arayüz yalnız `true`'yu tanır). Bildirmeyen (0.26.x–0.33.0) kasa `uygula`da bütün "Uygulanır" satırlarını yazar
  (dikkat notlu, elle eşlenen, kaldırma, temizlik dahil): bulut ona elle `uygula` göndermez (409 `kasa_eski`,
  `IKIZ_ELLE_KASA_ESKI`; komut kuyruğa girmez), arayüz "Uygula"yı kapatır, nedeni yazar ve "yalnız notsuz satırlar"
  demez. Kuru çalıştırma, geri alma, İKİZ-OTO onayı ve geri çekilmesi bu alana bakmaz, eski kasada da aynen gider.
  **Görülen satırlar (0.33.1, yalnız ekleme):** Uzaktan'ın elle `uygula`sı onay penceresinde sayılan notsuz kesin
  satırların yerel ürün kimlikleriyle gider (`{ islem: 'uygula', iz, secilen }`, `elleUygulamaVerisi`; bulut `secilen`siz
  `uygula`yı 400 ile reddeder: eski sayfa yenilenmeli). Kasa yalnız bunların o an hâlâ notsuz kesin olanlarını yazar;
  komutta olmayan satıra dokunmaz. Parmak izi dikkat notunu, kategoriyi ve Tükendi'yi bağlamadığından arada durum
  değişebilir: seçili olup artık notsuz kesin olmayan satır (ör. Tükendi oldu) atlanır ve sonuç iletisi bunu başta sayar
  ("Uygulandı: N satır; M seçili satır o an değiştiği için atlandı. Geri almak için “Geri al”…"); görülen listede notlu
  olup artık notsuz kesin olan seçilmemiş satır (ör. kategorisi eşitlendi) yazılmaz, ayrı sayılır ve ayrıntıda ayrı
  cümleyle söylenir ("K satır artık uygulanabilir ama seçili değildi, dokunulmadı"). Seçililerin hiçbiri kalmadıysa 409
  `nothing` (iki sayı aynı ayrımla). `secilen`siz istek (kasa ekranı, eski bulut) bugünkü gibi o anki bütün notsuz
  kesin satırları yazar. Özete uygulanacak satırların hepsi sığmadıysa (`kesilen`) arayüz elle "Uygula"yı da kapatır
  (onaydaki gibi). Sonuç iletisi bulutta 300 karakterde saklanır (`SONUC_MESAJ_EN_COK`; kasa da aynı sınırla sözcük
  sınırında kısaltır, `sonucMetniniKisalt`): yazılan ve seçilip atlanan satır ile geri alma iletinin başındadır, ayrıntı
  sonda.
  Onay beklerken arayüz düğmeyi kapatır, bulut (özetteki `ikiz.oto.onay`; eski kasada da, yetenek kapısından önce) ve
  kasa (işlem öncesi ve işlemin içinde) 409 `oto_bekliyor` ile reddeder; onay silinmez. Metin (`IKIZ_ONAY_BEKLIYOR`,
  `ikizOnayNedeni`) onayı geri çekmeyi önermez: kasa gün kapalı olduğu ilk anda onaylı satırları kendisi uygular, o
  zamana dek elle "Uygula" kapalıdır; kasa eskiyse ikinci cümle onu söyler (geri çekmek o kasada düğmeyi açmaz, o
  geceki kendiliğinden uygulamayı iptal ederdi). Eski kasa metni (`IKIZ_ELLE_KASA_ESKI`) elle düzeltmeyi önermez: kasa
  yeni sürümü gün kapalıyken kurar, ne zaman alacağı Merkez'deki güncelleme kipine bağlıdır (yalnız "Otomatik"te
  kendiliğinden gelir; "Ben gönderince"de ya da sabitlenmiş sürümde gelmez, metin bunu vaat etmez); o zamana dek ikiz
  ürünleri elle gizleyip açmak Büyük boyu kapalı tutmaz. Bulut ayrıca
  kuyrukta kasaya giden bir `oto` komutu varken de `uygula`yı 409 `oto_bekliyor` ile reddeder: onay kasanın özetine
  ancak kasa komutu alıp yeni özetini bildirince (bir nabız, en geç ~5 dk) girer, kuyruk eskiden yeniye işlenir.
  Bilinen pencereler: (1) kasa sonucu ve yeni özeti aynı nabızda bildirir, bulut önce sonucu işleyip komutu kuyruktan
  siler, hemen ardından özeti yazar; arada (milisaniyeler) gelen istek onay kapılarından geçebilir. Bu yalnız
  `elleNotsuz` bildiren kasada olur (bildirmeyen kasaya `uygula` hiç gitmez, koşulsuz 409 `kasa_eski`) ve o kasa onayı
  kendisi denetler: istek orada `oto_bekliyor` ile reddedilir. (2) Bilinen dar pencere, sürüm geri alma: kasa
  0.33.1'den eski bir sürüme döndürülünce Redis'teki özet kasanın ilk nabzına dek (yeniden başladıktan ~10 sn sonra;
  kasa kapalıysa açılana dek) `elleNotsuz: true` kalır, bulut bu arada `uygula`yı kuyruğa alabilir. Eski kasa onu
  uygulayamaz: doğrulaması `secilen`i düşürür (`{ islem, iz }`), bulutun imzası tutmaz; komut "İmza tutmadı…" diye
  reddedilir ve kasa bir imza alarmı (`uzaktan.imza`) yazar. İleti yanıltıcıdır ama ürün değişmez. Özetin ya da nabzın
  sürümüne bakmak pencereyi kapatmaz: ikisi de aynı nabızda güncellenir. Yerel kopya `hidden`,
  siteli kopya görünür. Yerelde Büyük boyu olmayan ürünün siteli kopyasında Büyük boy bu şubede kapalı kalır: ürünün
  kimliği `sync_state` › `menu.boy-kapali`'ye yazılır, `priceL` boşalır; site eşitlemesi (önizleme ve uygulama) ve panel
  eşitlemesi bu ürünlere L yazmaz, geçiş raporu L farkı saymaz. Şube fiyatı L'yi kaldıramaz (`priceMinorL: 0` "taban L"
  demektir), bu yüzden kapatma kasadadır. Sahibin kaldırdığı L'Af Chocolate'ın yerel ve siteli kopyası gizli kalır;
  "Burger Yiyelim MEDIUM TEA" ve "deneme 2" kasadan kalkar (gizlenir; satış geçmişi silinmez). Denetim kaydı `menu.ikiz`.
- **Geri alma** (`.../geri`): adlı yedekten (`ikiz-geri-oncesi`) sonra, gün açıkken de; değişen her ürünün ilk
  uygulamadan önceki gizliliği ve L fiyatı geri yazılır, Büyük boy listesi boşalır (sonraki eşitleme L'yi yeniden yazar).
- Adisyon kalemleri, satış geçmişi ve Z değişmez; ürün silinmez. Yeni satışlar siteli kopyanın kimliğiyle (site kimliği)
  gider.
- **Gün kapalıyken kendiliğinden uygulama (İKİZ-OTO, 4 Aralık 2026):** Marina kasası gün sonundan birkaç dakika sonra
  kapatıldığı için elle "Uygula"nın anı (gün kapalı, kasa açık) yakalanmıyordu. Sahip Uzaktan › Kasa › Yerel ikizler ›
  "Gün kapalıyken kendiliğinden uygula"da bir kez onay verir (`menu.ikiz` `{ islem: 'oto', iz, secilen, haric }`, yalnız
  sahip; `uyeYapabilir` ve `IKIZ_OTO_YALNIZ_SAHIP`, bulut ve kasa aynı kural; kasadaki uç da yalnız patron rolünü kabul
  eder). Onay gün açıkken de verilir; kasa bağlı
  olmalı (komutun 30 dakikalık ömrü). Kasa (`POST /api/sync/menu-ikiz/oto`) kuru çalıştırmayı yeniden yapar; görülen liste
  ya da seçilen satırlar şimdiki listeyle tutmazsa onayı kaydetmez (409 `plan_changed`), tutarsa `sync_state` ›
  `menu.ikiz.oto`'ya yazar (kim, ne zaman, liste, seçilen yerel ürün kimlikleri, hariç adlar; denetim kaydı). Seçim
  `otoSecimi` ile (Uzaktan önizlemesi ve kasa aynı kural): yalnız `kesin` ve "Uygulanır" satırlar; elle eşlenen, kaldırma
  ve temizlik, dikkat notlu (hazırlık yeri, kategori, paket platformu, yerel kopya Tükendi ya da porsiyon sayaçlı, iki
  kopyanın seçenekleri farklı; KDV, istasyon ya da happy hour notu), onayda hariç
  tutulan ve her zaman `OTO_HARIC` (HİNDİ FÜME BAGEL, Limon Melisa) dışarıda; fiyat ya da KDV farkı ve "elle bakılmalı"
  satırlar zaten uygulanmaz. Kasa gün kapalı olduğu ilk anda (`server/jobs.ts`: gün sonundan hemen sonra, panel menü
  işi bittikten sonra (dakikalık tur da onu bekler); açılıştan 20 sn sonra; dakikada bir; yalnız yerel veritabanı, ağ isteği yok) kuru çalıştırmayı yeniden
  yapar: parmak izi onaydakiyle aynıysa onaydaki ve hâlâ uygun satırların değişikliklerini adlı yedekten
  (`ikiz-oto-oncesi`) sonra tek işlemde, elle uygulamanın yazıcısıyla (`yaz`) uygular; liste değiştiyse, onayın 7 günlük
  süresi dolduysa, yedek yazılamadıysa ya da yazımda beklenmeyen bir hata olduysa uygulamaz. Her durumda onay düşer (tek seferlik) ve sonuç (`uygulandi` ya da
  `uygulanmadi`, ileti, uygulanan satırların adları) Uzaktan özetine (`IkizOzeti.oto`, yalnız ekleme) yazılır; gün açıldıysa
  onay bir sonraki gün kapalı ana kalır. "Geri al" aynen çalışır; onay beklerken (ve onay kuyrukta kasaya giderken) elle
  "Uygula" reddedilir (0.33.1'den önce kasa onayı düşürüyordu); `oto-iptal`
  (yönetici de) onayı geri çeker. Bu işten önceki kasa `oto` alanını göndermez: bulut onayı ona göndermez (409
  `kasa_eski`), kart onay bölümünü göstermez.
- **Paket platformları:** Ürün eşlemesi olmayan platform kalemi ada göre görünen ürüne eşlenir; aynı ad bulunmazsa ikiz
  anahtarıyla ve `ELLE_IKIZLER` adıyla da aranır (aynı anahtarda birden çok görünen ürün varsa eşlenmez). Yerel kopya
  gizlenince platformdaki "LOTUS MAGNOLYA" siteli "Lotus Magnolia"ya düşer, "Platform ürünü" satırına değil.
- **Önceki sürüme dönüş (GERİ1):** bu işten önceki kasa `menu.boy-kapali`'yi bilmez: site eşitlemesi kapatılan Büyük
  boyları siteli fiyatla yeniden açar, eski sürümde "Geri al" da yoktur. Dönüş denetimi bunu engellemez; Marina önceki
  sürüme döndürülecekse önce Uzaktan › Yerel ikizler › "Geri al" (kartta ve onay penceresinde yazar).
- **Seçeneklerin içerikle karşılaştırılması (İKİZ-SEÇENEK, 0.33.0, 4 Aralık 2026):** "Seçenekler farklı" notu grup
  kimliğine değil içeriğe bakar (`secenekFarki`; kasa `urunler()` ürünün etkin gruplarını ve etkin seçeneklerini
  kimliksiz okur: grup adı, tür, zorunlu, en çok seçim; seçenek adı, ek fiyatı, varsayılanı, en çok adedi; adlar
  `ikizAnahtari` ile). Siteli ürünün grupları sitenin ortak grupları, yerel ürününkiler kasada açılmış başka gruplar
  olduğundan eski kimlik karşılaştırması içerik aynıyken de not veriyordu. Şimdi: içerik aynıysa not yok (onaya girebilir);
  kasiyerin seçimleri değişip ücret değişmiyorsa "Seçenekler farklı, ücret aynı: …" (siteli kopyada fazladan grup ya da
  seçenek, siteli kopyada olmayan ücretsiz seçenek, kural ya da ücretsiz varsayılan farkı); ücret değişiyorsa "Seçenekler
  farklı, ücret değişir: …" (yerelde ücretli seçenek siteli kopyada yok, aynı seçeneğin ek fiyatı ya da ücretli adet sınırı
  farklı, seçim yapılmadan eklenince yazılan tek seçimlik varsayılanların ücreti farklı). İki not da dikkat notudur:
  kendiliğinden uygulanmaz, satır "Uygulanır" kalır (0.33.1'den beri elle "Uygula" da dokunmaz). Not yalnız `uyari` metnini değiştirir;
  değişiklik listesi ve parmak izi (`iz`) aynı kalır, verilmiş onay geçerlidir. Seçenek kodu (`code`, sitenin `oat`
  gibi kimliği) karşılaştırmaya girmez. Ücret farkı sayılanlar ayrıca: ücretli grubun kuralı (tür, en çok seçim) farkı,
  siteli kopyada zorunlu olup ücretsiz seçeneği olmayan grup, bir yanda aynı adlı iki grup ya da bir grupta aynı adlı iki
  seçenek (adla eşleme güvenilmez); seçimsiz ücrette isteğe bağlı grubun Tükendi varsayılanı yazılmaz (`resolveOptions`).
  İçeriği aynı satırın tek yan etkisi (müşterinin ödediği değişmez): siteli grupların seçenekleri grup anahtarı (`milk`,
  `syrup`, `extraShot`) taşır; Asil yönetim paneline giden satışta süt, şurup ve shot ekleri maliyet satırı olarak gider
  (`server/sync/lafmaliyet.ts` `addonsOf`) ve fiş metni sitenin biçiminde yazar ("+1 shot", "Yoğun kavrum"). İçerik iki
  kopyada yoksa (eski çağıran) kimlik karşılaştırması aynen.
- **Bilgi notu (İKİZ-BİLGİ, 0.40.0, 8 Aralık 2026; sahibin kararı):** iki not artık dikkat notu (`uyari`) değil, satırın
  yeni `bilgi` alanındadır (yalnız ekleme) ve toplu uygulamayı engellemez: (1) "Kategori değişir" (yalnız satış ekranındaki
  sekme ve rapordaki kategori değişir); (2) yalnız siteli kopyada fazladan seçenek (B türü, `yalnizFazlaSecenek`): yerel
  kopyanın her grubu siteli kopyada aynı tür, en çok seçim ve zorunlulukla, her seçeneği aynı ek fiyat, en çok adet ve
  varsayılanla var; siteli kopyada ayrıca grup ya da seçenek var; fazladan grup isteğe bağlı ya da zorunluysa tek
  seçimlik ve varsayılanı ücretsiz; seçim yapılmadan eklenince yazılan ücret aynı. Metin: "Siteli kopyada fazladan seçenek:
  Süt, Şurup (ücretli seçim isteğe bağlı)". Öbür seçenek farkları dikkat notu kalır (C türü: "Seçenekler farklı, ücret
  değişir. Yerelde olup siteli kopyada olmayan: Ekstra shot (+20 ₺)" ya da ek fiyat farkı; ücretsiz de olsa yerelde olup
  siteli kopyada olmayan grup ya da seçenek, aynı grubun kuralı, zorunluluğu ya da varsayılanı farkı "ücret aynı" dikkat
  notudur). Sipariş fişinin yeri, Tükendi, porsiyon sayacı, paket platformu, KDV, happy hour aynen. Uyum: seçim
  (`notsuzKesinler`) yalnız `uyari`ya bakar ve kasa, bulut ve Uzaktan aynı paylaşılan işlevle seçer. Eski kasa bu notları
  yine `uyari` gönderir: her yer dışarıda bırakır. Yeni kasa `bilgi` gönderir: eski bulut ya da arayüz alanı düşürür
  (`ikizOzetiTemiz`), satırda uyarı olmadığı için kasa gibi seçer. Değişiklik listesi ve parmak izi aynı kalır.
- **Uygulamadan önce panelde (veri adımı, kasa yapmaz):** uygulamadan sonra siteli kopyanın Marina fiyatı panelden ve
  siteden gelir. (1) Marina'nın anı gelmemiş (ileri tarihli) şube fiyatı satırları o saatte Marina fiyatını kendiliğinden
  değiştirir; uygulamadan önce bakılmalı. (2) Marina'nın kendi şube fiyatı satırı olmayan üründe taban (Tuzla) fiyatı
  değişince Marina da değişir; "Marina fiyatları şimdiki gibi kalsın" kalıcıysa bu ürünlere "Hemen" geçerli Marina şube
  fiyatı satırı gerekir (sahibin kararı). (3) Fiyat farkı için girilen Marina şube fiyatı siteye de yazılır: sitedeki
  Marina online fiyatı da değişir. Marina'da istasyon, happy hour ve Ürün eşleme kuru çalıştırmanın notlarında.

## 4i. Şube profili (KP-1, 8 Aralık 2026)

Şubenin ülkesi, iş türü, para birimi, dili ve açık özellikleri Asil yönetim panelinde durur ve kasaya **şube profili**
olarak gelir. Plan ve görevler: `docs/09-KENYA-PERAKENDE.md`. Bu bölüm sözleşmedir; kasa payı KP-4, panel payı KP-2 ve
KP-3'tür (panelde `docs/ASILPOS.md` › Şube profili aynı alanları anlatır). **Yalnız sözleşme: bu bölüm yazıldığında kod
değişmedi.**

### Panelde şubenin alanları

| Alan | Değerler | Varsayılan | Not |
| --- | --- | --- | --- |
| ülke | `TR`, `KE` | `TR` | İlk satıştan sonra değişmez |
| para birimi | `TRY`, `KES` | `TRY` | Ülkeden gelir; ilk satıştan sonra değişmez |
| iş türü | `kafe`, `perakende` | `kafe` | İlk satıştan sonra değişmez |
| sektör | yok, `ev_yasam` (ileride `market`, `giyim`) | yok | Yalnız perakendede; liste kodda durur, yeni sektör göç istemez |
| dil | `tr`, `en` | `tr` | Şubenin varsayılan dili; ekranda cihaz düzeyinde değiştirilebilir, fişte değişmez |
| sahiplik | `kendi`, `franchise` | `kendi` | Kasaya gitmez |
| özellikler | plan §3.4'teki kimlikler | iş türünün varsayılan kümesi | Kafe şubelerinin bugünkü kayıtlı dizisi değişmez |

### Kasaya giden nesne

```
"profil": {
  "v": 1,
  "ulke": "KE",                 // ISO 3166-1 alpha-2
  "isTuru": "perakende",        // kafe | perakende
  "sektor": "ev_yasam",         // yalnız perakendede; kafede alan yok
  "paraBirimi": "KES",          // ISO 4217
  "yerel": "en-KE",             // sayı ve tarih biçimi (BCP 47)
  "kesir": 0,                   // fiyat ve toplam gösteriminde ondalık hane; saklanan tutar hep alt birim tam sayıdır
  "dil": "en",                  // tr | en: arayüzün varsayılan dili, fişin dili
  "vergi": {
    "varsayilan": "B",
    "kodlar": [ { "kod": "B", "oran": 16 }, { "kod": "C", "oran": 0 }, { "kod": "A", "oran": 0, "muaf": true } ]
  },
  "ozellikler": ["barkod", "stok", "iade", "mobilpara", "haricikart"]
}
```

- **Alan yoksa bugünkü kasa.** Panel profili yalnız şube varsayılanın dışındaysa gönderir (ülke `TR`, para birimi `TRY`,
  iş türü `kafe`, dil `tr` olan şubede alan hiç yoktur): Tuzla'nın ve Marina'nın yanıtı bayt bayt aynı kalır.
- **Varsayılana dönüş açıkça gelir.** Profili panelde bir kez düzenlenmiş şube (şubede "profil değişti" damgası; şube
  açılırken yazılmaz) varsayılana dönerse panel varsayılan profili açıkça gönderir (`ulke: "TR"`, `isTuru: "kafe"`,
  `paraBirimi: "TRY"`, `dil: "tr"`; sektör ve vergi yok). Yoksa kasa "alan yok = değişiklik yok" kuralıyla eski profilde
  kalırdı (ör. dili İngilizce yapılıp yeniden Türkçe'ye alınan şube). Hiç düzenlenmemiş varsayılan şubede alan yoktur. Kasa
  açıkça gelen varsayılan profili alanı hiç gelmeyen kasanın profiline indirger: kayıt boşalır, açılış verisinde alan kalmaz;
  varsayılan profilde `ozellikler` kasada saklanmaz (kafe özellikleri bugünkü `ozellikler` nesnesiyle gelir).
- **Taşıyan üç yanıt** (yeni istek yok, kural 6): kurulum kodunun yanıtı ve Yönetim konsolu hesabıyla bağlama (§4b, §4d;
  üst düzeyde, `site` ve `kip`'in yanında) ve 10 dakikalık bağlantı sorusu (`GET /api/panel/pos/baglanti`; `ozellikler`
  ve `kimlik`'in yanında). Yalnız ekleme: eski kasa alanı yok sayar, eski panel göndermez.
- **`vergi`** bugün yalnız `KE` için dolar; `TR`'de alan yoktur ve kasanın bugünkü KDV listeleri geçerlidir. Varsayılan
  kod, mağazanın mali müşaviri KDV kaydını ve oranı teyit edince panelde yazılır. Kod kaleme satış anında dondurulur
  (kural 2'nin eşi; kasa payı KP-6).
- **`ozellikler`** şubede açık özellik kimlikleridir (plan §3.4). Kasa bilmediği kimliği yok sayar; bir özelliğin
  davranışı kendi göreviyle gelir. Bugün `baglanti` yanıtındaki `ozellikler: { garson }` nesnesi aynen kalır: bu dizi onun
  yerine geçmez, profilin içindedir.
- **`vergiBildirimi`** (eTIMS) bugün gönderilmez; eTIMS dalgasında eklenir.
- **`kimlik`:** ülkesi `TR` olmayan ya da iş türü `perakende` olan şube panelde işletme adı ve fiş başlığı girilmeden
  açılamaz; `kimlik` bu şubelerde kurulum ve bağlama yanıtında da gelir (bugün yalnız bağlantı sorusunda; yoksa yeni
  kasa L'Affogato başlıklı fiş basar).

### Kasada

- **Okuma:** `profil` nesne değilse, `ulke`, `isTuru`, `paraBirimi`, `dil` tanınmayan bir değer taşıyorsa ya da `vergi`
  bölümü gelmiş ama bozuksa profil bütünüyle uygulanmaz, eldeki korunur ve denetime uyarı düşer (`profil.gecersiz`; aynı
  uyarı her soruda yinelenmez). `v` bilinenden büyükse bilinen alanlar okunur. Bozuk `yerel` ya da `kesir` ülkenin ve para
  biriminin olağan değerine döner.
- **Alanın yokluğu "değişiklik yok" demektir:** profil bir kez uygulandıktan sonra alan gelmese de düşmez (bağlantı
  kaldırılınca KES kasası TRY'ye dönmez). Tek istisna henüz uygulanmamış **bekleyen** profildir: geçerli bir yanıtta alan
  yoksa varsayılan dışı bekleyen düşer (panelde aynı gün geri alınan değişiklik gece uygulanmasın).
- **Şube değişirse** (kurulum ya da bağlama kasayı başka şubeye geçirdi) ve yanıtta profil yoksa yeni şubenin profili
  varsayılan sayılır: yanlış şubenin koduyla kurulup düzeltilen kasa eski şubenin profilinde kalmaz. Kilit kuralı burada
  da geçerlidir.
- **Saklama:** `sync_state` `panel.profil` (`uygulanan`, `bekleyen`, `at`).
- **Uygulama gün kapalıyken.** Gün açıkken gelen profil `bekleyen` olur, gün kapanınca uygulanır (§4c'deki bekleyen
  bağlantı düzeni). İlk kurulumda (gün hiç açılmamışken) hemen uygulanır.
- **Kilit.** Kasada gerçek kullanımda açılmış bir adisyon ya da kapanmış gerçek bir gün varken `ulke`, `paraBirimi` ve
  `isTuru` değişikliği reddedilir: o profilin **tamamı** uygulanmaz (başka ülkenin vergi listesi ve dili kilitli kasaya
  girmesin), eldeki korunur, denetime uyarı düşer (`profil.kilitli`, uyarı önemiyle: yöneticinin uyarılarında görünür).
  Eğitim günü sayılmaz. Kilitli alanları aynı kalan profilde `dil`, `vergi` ve `ozellikler` serbestçe değişir.
- **Uygulanınca** denetime `profil.uygulandi` yazılır ve ayarların değiştiği yayılır; değer değişmiyorsa olay yoktur.
- **Vergi kodları değişince** (KP-6b, kasa 0.58.0): saklı kodu yeni profilde geçersiz kalan ürünün kodu aynı işlemde yeni
  profile taşınır: eski profilde muaf olan kod yeni profilin aynı orandaki muaf koduna (KRA'nın A'sı kalkıp muaf D
  gelirse A → D), öteki kod orandan çözülür, oranı yeni profilde olmayan üründe kod silinir. Her ürün fiyat değişikliği
  gibi denetime yazılır (`menu.price`, uyarı önemiyle, eski → yeni). Muaf ürün sessizce sıfır oranlıya dönmez. Satılmış
  kalemin kodu değişmez; kapanmış günün Z'sindeki muaf satır işaretini (`exempt`, yalnız kasada) taşıdığından yeniden
  basılınca da "Muaf" yazar. Bilinen sınır: muaflık kaleme dondurulmaz; kalemlerden yeniden toplanan döküm (Raporlar, o
  günün yeniden açılıp kapanınca saklanan yeni Z'si) yeni profilde olmayan muaf kodu "KDV A %0" diye etiketler. Tutar ve
  kod doğrudur, yalnız etiket değişir; KRA'nın kod listesi değişmedikçe olmaz. Profilde vergi bölümü yoksa (Türkiye)
  hiçbir şey yazılmaz.
- **Açılış verisi:** uygulanan profil varsayılan değilse `bootstrap` `profil` alanını taşır; yoksa alan yoktur.
- **Dil:** `dil` şubenin varsayılanıdır. Ekranda sıra: kişinin kendi seçimi (`users.dil`, `PATCH /api/auth/me/dil`),
  panel hesabındaki dili (§4.8 "Kişi dilleri"), bu cihazın dili (cihazda saklanır, sunucuya yazılmaz), şubenin dili; kuralın
  tamamı `docs/10-DIL.md`'de. Kişi de cihaz da seçmemişse ekran şubenin dilinde açılır (KS04; `src/lib/dil.ts` `varsayilanDil`): giriş ekranı dili
  oturumsuz `GET /api/auth/users` yanıtının `dil` alanından (yalnız `tr` değilse gider), girişten sonra açılış verisinin
  `profil`inden öğrenir. Son bilinen şube dili cihazda ayrı anahtarla saklanır (`asilpos.pref.subeDili`, demoda
  `demo.subeDili`; yalnız `tr` değilse yazılır, şube Türkçeye dönünce silinir): sunucuya ulaşılamayan açılış da o dilde
  olur; seçim sayılmaz, seçimi yazmaz. Seçim cihazda saklanamazsa (özel pencere, dolu depo) oturum boyunca bellekte
  kalır, şubenin dili onu ezmez. Profilsiz kasada yanıt ve yerel depo eskisi gibidir. `index.html`'in
  betikten önce çizilen açılış yazısı Türkçe kalır; AsilPOS Uzaktan'ın kuralı `docs/07-UZAKTAN-ERISIM.md` "Hesabın
  dili"nde. Fişte değil: fişin dili hep şubenin `dil`idir (kasa 0.60.0; `shared/profil.ts` `fisDili`), kişinin ya da
  cihazın dili kâğıdı değiştirmez. Profil yoksa fiş
  Türkçedir. Ülkeye bakılmaz: dili `en` seçilmiş Türkiye şubesinin fişi de ekranı da İngilizcedir.
- **Profil seviyesi** (KP-4'ün ikinci parçası): profili varsayılan olmayan kasa, profilini uygulayamayan derlemeye
  dönmez ve onu kurmaz (§4f "Menü kipini bilmeyen sürüme inilmez"in eşi; derlemenin seviyesi `surum.json`'da). Para,
  vergi, bildirim ve stok davranışını profile bağlayan her PR seviyeyi artırır. Profilsiz kasada bu denetim hiçbir şeyi
  engellemez.

### Sonraki görevlerin bu sözleşmeye ekleyecekleri

Adlar burada sabitlenir, ayrıntı kendi PR'ında yazılır; hiçbiri bugün gönderilmez.

| Nerede | Alan | Görev | Kural |
| --- | --- | --- | --- |
| Gün yükü (§4) | `currency` | KP-8 | Yoksa `TRY`. Panel, para birimi şubeninkiyle uyuşmayan günü kabul etmez (409 `currency_mismatch`); o para birimini göstermeye hazır değilse ya da tanımıyorsa 503 `currency_not_ready` döner. İkisinde de hiçbir şey yazılmaz ve gün kasada bekler, kalıcı ret sayılmaz. Kasa alanı yalnız profilin para birimi `TRY` değilken gönderir; tutarlar ana birimdedir (KES'te tam şilin; KDV dökümünde vergi = oranın neti − yuvarlanmış matrah) |
| Gün yükü, ödeme | `kind: "mobil"` | KP-8 | Yeni Z alanı açılmaz: M-Pesa `zField: "other"` ile gider |
| Gün yükü | `oncekiGunIadeleri` | KP-17 | Önceki günün iadesi bugünün satırına ve ödeme alanına eksi yazılmaz; ayrı bloktur |
| Gün yükü, satır | `perakendeId`, `barcode` | KP-20b | Kasa `perakendeId`'yi 16 Aralık 2026'dan beri gönderiyor (§4 `lines[].perakendeId`, yalnız mağaza kasası), panel KP-20b'de okur; `barcode` gönderilmez. Perakende satırı `saleItemId` göndermez: kafe ürünlerinin kimlik alanını paylaşmaz |
| Gün yükü, satış | `kanal` | KP-15 | `magaza`, `telefon`, `site`, `pazaryeri`; yoksa `magaza` |
| Menü kalemi (§4e "Mağaza kalemi") | `barcode`, `sku`, `grup`, `nitelikler` (`{ name, value }` listesi), `birim`, `taxCode`, `listPriceMinor` | KP-22 | Panel gönderiyor, kasa KP-22a'dan beri okuyor. Eski kasa yok sayar. Menü kipi seviyesi artmaz |
| Menü kalemi (§4e "Mağaza kalemi") | `azEsigi` (0 … 9999 tam sayı, isteğe bağlı) | KP-22 | Ürünün az kalan eşiği. Kasa 0.103.0'dan beri okuyor, eski kasa yok sayar. Yalnız eşik değişince `rev` artmaz |
| Menü kalemi (§4e "Mağaza kalemi") | `raf` (en çok 120 harf metin, isteğe bağlı) | raf notu | Ürünün son bilinen yeri. Kasa 0.126.0'dan beri okuyor, eski kasa yok sayar. Yalnız yer değişince `rev` artmaz |
| Menü kalemi | KRA alanları (menşe ülke, ambalaj ve miktar birimi, sınıflandırma kodu) | eTIMS dalgası | KRA ürün kodunu kasa üretir; menü eşitlemesi ona dokunmaz |

Hesap sözleşmesi (`docs/hesap-sozlesmesi.md`, iki depoda SHA ile kilitli) şu görevlerde değişir: KP-8 (§1 birim ve para
birimi), KP-6 (§6 vergi kodlu döküm; KP-6b ile yazıldı, kasa 0.58.0), KP-17 (§5 önceki gün iadesi). Belge ve SHA sabiti iki
depoda aynı PR serisinde güncellenir; Türkiye'ye ilişkin hiçbir cümlenin anlamı değişmez.

### Kasa payı: mağaza ve yurt dışı ön ayarı (KP-12, 9 Aralık 2026)

Sözleşmenin tamamı (profil nesnesi, okuma, kilit, seviye) yukarıda; burada kasanın profile bağladığı ekranlar ve
kurulum. **Kafe ve Türkiye kasasında (varsayılan profil, bugünkü her kasa) hiçbir şey
değişmez** (`tests/profil-kapilari-sabit.test.ts`: menü, açılış verisi, kurulum kayıtları ve uçların yanıtı dosyada).

- **Tek tablo, iki boyut** (`shared/profil-ekranlari.ts`; panelin KP-10'undaki `TIPLI_EKRANLAR`'ın eşi): iş türü
  `perakende` iken kafeye özel olan kapalı (masa ve masa planı, bar ve mutfak ekranı, istasyonlar, bahşiş, rezervasyon,
  çağrı ekranı, karaoke, seçenek grupları ve happy hour, Mal girişi, günlük porsiyon sayacı); ülke `TR` değilken Türkiye'ye
  özel olan kapalı (yazarkasa ve eğitim cihazı, AsilPOS öncesi dönemin günleri); ikisinde birden Türkiye kafesinin parçası
  olan kapalı (yemek kartı, paket platformları, laffogato sitesi, servis ücreti). Servis ücreti ikisine bağlıdır: oranı
  Türkiye'nin KDV'sine sabit (`SERVICE_KDV_RATE`, yurt dışında yanlış vergi) ve yalnız masa siparişine biner (mağazada masa
  yok); Kenya'nın Z'sinde %10'luk satır çıkmaz. Tablo kasanın her ekranına bir sınıf verir (`kapi`, `ortak` ya da `kp15`):
  yeni ekran tabloya girmeden eklenemez (`tests/perakende-on-ayari.test.ts`).
- **Kapı sunucuda** (`server/lib/profil-kapisi.ts`, kural 3): kapalı ekranın ucu `403 {"error":"Masalar mağaza
  şubesinde kullanılmıyor","code":"profil_kapali","kapi":"masa"}` döner (ülke kapısında "… Türkiye dışındaki şubede
  kullanılmıyor"; çeviri anahtarı `hata.profil_kapali.403`), veri vermez, yazmaz. Gövdeye bağlı kapılar kendi ucunda:
  masa siparişi ve masaya bağlı yeni adisyon, kişi sayısı ve garson ataması, yemek kartı ve yemek platformu türüyle ödeme
  ve o cinste tür açma, dolu seçenek grubu, kapısı kapalı ayarın farklı değeri (`PUT /api/admin/settings` ve
  `PUT /api/sync/settings` aynı kuralla), kapısı kapalı ürün ve kategori alanı (mağazada porsiyon ve istasyon: kayıtlı
  değerden farklı dolu değer 403, aynısı yazılmaz ve kayıt yine yazılır, boşaltmak serbest), Yönetim › Bağlantı
  bilgileri'nin kapalı kartının anahtarı (yurt dışında Token yazarkasası, mağazada ve yurt dışında paket platformları ve
  site; kart görünümde de yok, `PROFIL_BAGLANTILARI`). Kafe iken açılmış happy hour ve yazılmış porsiyon sayacı mağazada
  uygulanmaz (fiyata binmez, satışta sayılmaz, açılış verisinde yok); kayıtları yerinde kalır. Ayarların etkin değeri
  (`getSettings`): mağazada servis modu self (yeni satış tezgâhta), bar ekranı, bahşiş ve servis ücreti kapalı; Türkiye
  dışında yazarkasa `kapali`, site eşitlemesi kapalı. Kayıtlı değer değişmez; profil varsayılana dönerse yerindedir.
  Açılış verisi mağazada masa ve bölüm, mağazada ve yurt dışında yemek kartı türlerini taşımaz; site bağlantısı mağaza ve
  yurt dışında kurulmamış sayılır (`siteLinked`). Ödeme sonrası nüsha kuyruğu (`/api/okc/store-copies`) her profilde açık.
- **Ekran aynı tabloya bakar** (`src/lib/profilKapisi.ts`): menü, rotalar (kapalı adres ana ekrana döner), komut paleti,
  yönetim bölümleri, rapor sekmeleri (hazırlama süresi, happy hour, paket platformları), Yönetim › Ayarlar'ın kartları,
  ödeme türü seçicisi, ürün çekmecesi (istasyon, porsiyon, seçenek grupları), adisyonun masa işlemleri (taşı, böl, kalem
  taşı, paylaş), kategori çubuğunun istasyonu, Bağlantı bilgileri'nin kartları, gün sonunun sayım metni ve Z'nin panel
  alanları tablosu (yemek kartı ve online satırı; gövde ve "Kopyala" metni değişmez), Sık sorulan sorular ve karşılama
  sihirbazının adımları. Çağrı ekranı (oturumsuz) sunucunun nedenini yazar.
- **Yetkiler ve roller:** kapalı ekranın yetkileri (`masa.islem`, `mutfak.ekran`, `rezervasyon.yonet`) rol ve personel
  ekranında görünmez; düzenleme onları ne siler ne ekler (kayıtlı rol setleri ve kişinin ek ya da kaldırılan yetkileri
  korunur). İşi kapalı ekranda olan rol (garson, bar ekranı) yeni personele ve rol değişikliğinde seçilemez (403); var olan
  hesap rolünde kalır. Yeni kişinin formu mağazada kasiyerle açılır (`yeniKisiRolu`), kutuda görünen rol kaydedilenle aynıdır.
  Mağazada yetki adları kafe sözü geçmeden ("Satış açma ve ürün ekleme"), "Kasiyer / Barista" da "Kasiyer" (`rolAnahtari`).
- **AsilPOS Uzaktan komutları** kasada aynı kapıdan geçer: servis modu ve seçenek komutları mağazada, yerel ikiz ve paket
  eşlemesi komutu mağazada ve yurt dışında reddedilir, ret kasanın denetim kaydına yazılır (`uzaktan.red`); komutun
  çağırdığı uç da aynı uç kapısından geçer. Uzaktan'ın Ekip sekmesinde seçili kasanın kabul etmediği
  rol listelenmez ve yeni kişi aynı ilk rolle başlar (`yeniKisiRolu`); rol adları genel adıyla kalır, kendi arayüzünün
  geri kalanı değişmez (KP-11).
- **Eğitim kipi:** deneme modu (`demoMode`, "Denemeyi bitir") mağaza ve yurt dışı kasada da çalışır; Türkiye dışında
  yazarkasa kapalı olduğundan eğitim cihazı kipi açmaz. Vergi bildirimi (KRA eTIMS) bu sürümde yok; eğitim kipinin tek okuma
  noktası `server/lib/settings.ts` `trainingMode` (vergi bildirimi geldiğinde ona oradan bağlanır).
- **Kurulum:** §4b "Mağaza ve yurt dışı ön ayarı" ve "Sonradan gelen profil kurulumu değiştirmez". Sonradan gelen
  profilin uyarısı kafeden kalan etkin happy hour ve porsiyon sayaçlı ürünleri de sayar (mağazada uygulanmazlar).
- **Profil seviyesi 6** (§4f): servis ücreti ve yazarkasa (vergi bildirimi) profile bağlandı; bunu bilmeyen derleme Kenya
  kasasının Z'sine %10'luk servis satırı yazabilir, mağaza kasasında masa ve bar ekranını açar.

## 4j. Mağaza ürün alanları (KP-13, 9 Aralık 2026)

Mağaza (ilk olarak Kenya'da ev tekstili; aynı ürünün renk ve ebat çeşitleri, her çeşidin kendi barkodu ve stok kodu)
için ürün kaydına beş alan ve barkod dizini. Bu iş **yalnız alanları** ekler: büyük katalog ve barkodla ürün ucu KP-14,
perakende satış ekranı KP-15, stok defteri KP-16, panelden gelen kalemin bu alanları doldurması KP-22a'dır (§4e "Mağaza kalemi"). KRA alanları
(menşe ülke, ambalaj ve miktar birimi kodları, sınıflandırma kodu, KRA ürün kodu) eTIMS dalgasında. **Kafe kasasında
hiçbir şey değişmez** (`tests/urun-alanlari-sabit.test.ts`: açılış verisindeki ürün kayıtları, Yönetim › Ürünler listesi,
ürün yazma uçlarının yanıtı dosyada).

| Sütun (`products`) | Alan (`ProductDTO`) | Tip | Kural |
| --- | --- | --- | --- |
| `sku` | `sku` | metin, en çok 40 | Stok kodu; büyük harfle ve tek boşluklu saklanır (`urunKoduYaz`: 'nv-bej-200' → 'NV-BEJ-200'); mağaza kasasında ürünler arasında tekil |
| `group_code` | `groupCode` | metin, en çok 40 | Aynı grup kodunu taşıyan ürünler birbirinin çeşididir (renk, ebat); stok kodu gibi saklanır (`urunKoduYaz`) |
| `attributes` | `attributes` | JSON metni → `{ name, value }[]` | Yazımda en çok 8 çift; ad 1–30, değer 1–60 harf (baştaki ve sondaki boşluk atılır); ad tekil (büyük / küçük harf ayrımı yok, dilden bağımsız: `nitelikAnahtari`, 'Size' ile 'SIZE' aynı ad). Okuma hoşgörülü (aşağıda) |
| `sale_unit` | `saleUnit` | kod | `adet`, `cift`, `takim`, `paket`, `metre`, `kg` (`shared/urun-alanlari.ts` `SATIS_BIRIMLERI`; kod kararlı, eTIMS KRA birim kodlarına buradan eşler). Kayıtlı kodun aynısı listede olmasa da geçer (aşağıda) |
| `low_stock_limit` | yok | tam sayı, 0 … 9999 | Az kalan eşiği (göç 0042): yalnız panelin mağaza kaleminden yazılır (§4e `azEsigi`), kasada girilmez, `ProductDTO`'da yer almaz |
| `shelf_text` | `shelf` | metin, en çok 120 | Son bilinen yer (göç 0044): yalnız panelin mağaza kaleminden yazılır (§4e `raf`), kasada girilmez; Uzaktan'ın özetinde yok |
| `list_price` | `listPrice` | alt birim tam sayı, KDV dahil | Üstü çizili eski fiyat; satış fiyatı `price`'tır. KES'te tam şilin (`tam_birim`); girilirken satış fiyatından küçük olamaz (eşitse ya da boşsa indirim yok) |

- **Göç 0032 yalnız ekleme** (kural 9): beş boş bırakılabilir, varsayılansız sütun ve üç kısmi okuma dizini
  (`products_barcode_idx`, `products_sku_idx`, `products_group_code_idx`; `WHERE … IS NOT NULL`). **Tekil dizin yok:** canlı
  kafede yinelenen barkod olabilir, göç düşerse kasa açılmaz; tekillik mağaza kasasında yazma anında denetlenir. Barkod ve
  stok kodu dizini okutmada tek ürünü ve yazma anındaki tekillik sorgusunu, grup kodu dizini çeşitleri (KP-15) 3.500–10.000
  üründe tablo taramadan bulur. Önceki sürüme bilinçli dönüş (§4g) açık kalır: eski derleme sütunları okumaz, değerler
  veritabanında durur.
- **Nitelikler düz metin sütunda** (JSON kipi değil): bozuk metin okumada atlanır (`niteliklerOku`), açılış verisi düşmez.
- **İleri uyum (§4g bilinçli dönüş):** okuma hoşgörülüdür: sonraki bir sürümün yazdığı sınır dışı nitelik listesi (9. çift,
  daha uzun değer, çiftte fazla alan) okunur ve ekranda görünür. Çekmece mağaza alanlarını KDV gibi yalnız değiştiyse
  gönderir: dokunulmayan değer başka bir alanın kaydını engellemez ve sessizce silinmez. Sunucuda satış biriminin kayıtlı
  kodunun aynısı bu sürümün listesinde olmasa da geçer ve yazılmaz (KP-12 `kapaliAlan` düzeni); başka bilinmeyen kod `422
  validation`. Değiştirilen nitelik listesi sınırlara uymalıdır.
- **Yanıt:** alanlar `ProductDTO`'da isteğe bağlıdır ve **boşken hiç yazılmaz** (`null` olarak da değil;
  `urunMagazaAlanlari`): kafe kasasının açılış verisi ve Yönetim › Ürünler listesi bayt bayt aynı. Doluysa `posName`'den
  sonra, `cost`'tan önce.
- **Yazım** (`POST /api/admin/products`, `PATCH /api/admin/products/:id`; `menu.yonet`; düzenleme `patchOf` ile, gönderilmeyen
  alan yerinde kalır): alanlar yalnız mağaza kasasında (profil `isTuru: perakende`) yazılır. Kapı `shared/profil-ekranlari.ts`
  `PROFIL_EKLERI.magazaUrun`: KP-12'nin kapılarının tersi (kafede kapalı, mağazada açık; `PROFIL_KAPI_ANAHTARLARI`'na girmez).
  Kafe kasasında KP-12'nin kuralı: kayıtlı değerin aynısı geçer (yazılmaz, kayıt yine yazılır), farklı dolu değer `403
  {"error":"Mağaza ürün bilgileri yalnız mağaza şubesinde kullanılır","code":"profil_kapali","ek":"magazaUrun"}`, boşaltmak
  serbest. Mağaza alanları kasa alanıdır (siteden gelen ve panelin sayısal kimlikli ürününde de yazılır); tek istisna
  panelin mağaza ürünü (`r<numara>`, KP-22a): orada panelindir, kasada değişmez (§4e).
- **Tekillik (yalnız mağaza kasasında):** barkod ve stok kodu ürünler arasında tekil; ürünün kendisi hariç, yalnız değişen
  değer için (eski bir yinelenme ilgisiz kaydı engellemez). Kasada gizli ve şubenin menüsünden kaldırılmış ürün sayılır (geri
  gelebilir, okutma onu bulur), silinmiş ürün sayılmaz. `409 barcode_taken` / `sku_taken` ("Barkod 6001234567890 Nevresim
  takımı ürününde kullanılıyor (kasada gizli); aynı barkod iki üründe olamaz"), sahibi `productId`'de. **Harf ve boşluk
  duyarsız:** mağaza kasasında değerler yazılırken çevrilir ve tekillik saklanan hal üzerinden dizinle bakılır: stok kodu
  `urunKoduYaz` (baştaki ve sondaki boşluk atılır, iç boşluklar teke iner, harfler büyür), barkod `barkodYaz` (bütün
  boşluklar atılır, harfler büyür; Caps Lock açıkken okutucu harfleri ters gönderebilir). 'nv-bej-200' 'NV-BEJ-200'ye, 'ab12'
  'AB12'ye takılır. KP-14'ün okutma ve arama ucu aranan metni aynı yardımcılarla çevirir. Çevirmeden önce (kafe kasasıyken)
  yazılmış barkod mağazaya geçişte ve mağaza kasası açılırken bir kez çevrilir (KP-14). KP-14'le tekillik çapraz ve GTIN
  denkleriyledir: barkod başka ürünün stok kodu, stok kodu başka ürünün barkodu olamaz; `036000291452` ile `0036000291452`
  aynı GTIN'dir (`barkodDenkleri`). Kafe kasasında barkod kuralı bugünkü gibi (tekillik yok, değer olduğu gibi).
- **Liste fiyatı:** `tamBirim` (KES'te `400 tam_birim`); mağaza kasasında yalnız **liste fiyatının kendisi değişirken** (yeni
  üründe dolu, düzenlemede kayıtlı değerden farklı) satış fiyatından küçükse `422 list_price_below_price` (aynı istekte fiyat
  da değişiyorsa yeni fiyatla, değişmiyorsa kayıtlı fiyatla). Satış fiyatını yükselten yazım (Yönetim › Ürünler, AsilPOS
  Uzaktan'ın fiyat komutu, panel ve site eşitlemesi) liste fiyatına bakmaz ve reddedilmez: satış fiyatı liste fiyatına ulaşınca
  ya da onu aşınca indirim gösterilmez (`listeFiyatiIndirimli`). Kural bir veri değişmezi değil, girilen değerin yazma anındaki
  denetimidir; aynı anda gelen iki düzenleme de yalnız indirimsiz bir ürün bırakabilir. Değişikliği denetim kaydına fiyat değişikliği gibi yazılır (`menu.price`, "…
  liste fiyatını değiştirdi: liste fiyatı KES 6,500 → KES 7,000", `data.from/to.listPrice`; kural 4).
- **Hataların dili (0.58.0):** iletiler Türkçe ve değişmez (eski istemciler ve AsilPOS Uzaktan onu gösterir); mağaza
  kasasında yanıt istemcinin çevirmesi için alan da taşır (`shared/dil` › `hata.*`, src/lib/api.ts `hataCevirisi`).
  `barcode_taken` / `sku_taken`: `deger` (saklanan değer), `urun` (ürünün adı), varsa `yer` (`gizli` ya da `kaldirildi`);
  `list_price_below_price`: `listPrice`, `price` (alt birim); KP-13'ün `422 validation` hataları: `kural` (`stokKoduUzun`,
  `grupKoduUzun`, `nitelikTekrar`, `satisBirimi`; sonuncusunda `deger` de). Kod ve durum aynı. Kafe kasasının gövdeleri alan
  alan aynı (`kural` yalnız mağaza kasasında; `tests/urun-alanlari-tr.test.ts`); kapalı ekin 403'ü istemcide `ek` alanından
  çevrilir (`hata.profil_kapali.ek.magazaUrun`).
- **Panelden gelen değer (KP-22a):** panelin mağaza kalemi (`r<numara>`) `barcode`, `sku`, `grup` → `group_code`, `nitelikler`
  → `attributes`, `birim` → `sale_unit` ve `listPriceMinor` → `list_price` alanlarını mağaza kasasında bu sütunlara yazar (§4e
  "Mağaza kalemi").
- **Dokunmayanlar:** panelin sayısal kimlikli kalemi (§4e), site eşitlemesi ve AsilPOS Uzaktan'ın ürün komutları bu alanlara
  dokunmaz; ürün güncellenirken kasada girilen değer korunur (`tests/urun-alanlari.test.ts`).
- **Ekran:** Yönetim › Ürünler çekmecesinde yalnız mağaza kasasında "Mağaza bilgileri" bölümü (barkod, stok kodu, grup kodu,
  satış birimi, şubenin parasıyla liste fiyatı, nitelik çiftleri: ekle ve sil); listede ikincil satırda stok kodu ve nitelik
  özeti ("PIL-WHT-5070 · White · 50x70"), aramada barkod ve stok kodu (istemcide; sunucu araması KP-14). Kafe kasasında
  çekmecenin DOM'u ve isteği aynı (barkod yerinde). Bölümün, liste satırının, aramanın ve satış birimlerinin metni çeviri
  sözlüğünden (`magazaUrun.*`, `satisBirimi.*`; 0.58.0): İngilizce seçili mağaza kasasında İngilizce; kafe kasasında liste
  satırı Türkçe kalır. Mağaza taraması: `e2e/perakende.mjs` (İngilizce adımı dahil).
- **Profil seviyesi artmaz** (§4f, AGENTS.md "Profil seviyesi"): bu iş para, vergi, vergi bildirimi ya da stok davranışını
  profile bağlamıyor; alanlar veri, ekran bölümü ve yazma anındaki tekillik. Alanları bilmeyen derlemeye dönen mağaza kasası
  yalnız onları göremez ve düzenleyemez; değerler durur, tutar ve vergi aynı hesaplanır.

### KP-14: büyük katalog (11 Aralık 2026, kasa 0.58.0)

Ölçüm ve hedefler `docs/olcum/KP-14-buyuk-katalog.md`'de. **Kasa içi iş: panele ve siteye yeni istek yok**, gün yükü ve
menü eşitlemesi aynı; profil seviyesi ve menü kipi seviyesi artmaz, göç yok (KP-13'ün dizinleri yeterli). Üç uç da
`magazaUrun` kapısının arkasında: kafe kasasında `403 profil_kapali`, açılış verisi bayt bayt aynı
(`tests/buyuk-katalog-tr-sabit.test.ts`, taban dalda üretildi).

- **Koşullu ürün listesi:** mağaza kasasında `GET /api/bootstrap` ürünleri taşımaz; yerine `urunIsareti` (listenin içerik
  özeti) gelir. Liste `GET /api/urunler`'den iner: `ETag` işaretin kendisi. Maliyeti gören (`rapor.maliyet`) ve görmeyenin
  listesi ayrı içerik, ayrı işaret (`"m-…"` / `"g-…"`). Maliyetsiz liste `cache-control: private, no-cache`, aynı işaretle
  `If-None-Match` `304`; maliyetli liste `no-store` ve hep `200` (tarayıcı önbelleğine yazılmaz: oturum kapandıktan sonra
  önbellekten maliyet okunmasın). İstemci listeyi ayrı tutar, yalnız işaret değişince ister (`src/lib/boot.ts` `acilisiTamamla`);
  ekranlar ürünleri yine açılış verisinden okur. Sunucu listeyi bellekte tutar ve yalnız ürün tablosu ya da menü / ayar
  olayı değişince yeniden kurar. AsilPOS Uzaktan'ın anlık görüntüsü listeyi eskisi gibi içinde taşır.
- **Barkodla ürün:** `GET /api/urunler/barkod?kod=` (oturum yeter). Okunan değer `barkodYaz` ile barkodda ve `urunKoduYaz`
  ile stok kodunda, ikisinde de GTIN denkleriyle aranır (iki dizinli sorgu, her okutmada ikisi de). Yanıt `{ product, via:
  'barcode' | 'sku' }` (barkod eşleşmesi önce), ürün listedekiyle aynı biçimde (maliyet yalnız `rapor.maliyet` ile); gizli,
  tükenmiş ya da şubenin menüsünden kaldırılmış ürün durumuyla döner. Yok: `404 barcode_not_found`; iki ürün eşleşirse (eski
  kayıtta aynı barkod, bir ürünün barkodu öbürünün stok kodu, aynı GTIN'in iki biçimi): `409 barcode_ambiguous`, `matches:
  [{ id, name }]`.
- **Sunucuda arama:** `GET /api/urunler/ara?q=&limit=` (varsayılan 20, en çok 50): ad, kısa ad, barkod, stok kodu, grup
  kodu ve nitelik değerlerinde, istemcinin katlama kuralıyla (`shared/urun-arama.ts` `fold`). Sıra: tam barkod ya da stok
  kodu, adın başı, içerik (iki harften itibaren, bütün sözcükler); bunlar kesin sonuçlardır. Sonra benzerler, kasa ekranının
  aramasıyla aynı işlevlerle: Türkçe ↔ İngilizce karşılıklar (`variants`, `karsilikEslesir`: karşılığın her sözcüğü adın ya
  da kısa adın bir sözcüğünün başında, üç ve daha az harfliyse aynen; kodlarda ve niteliklerde aranmaz) ve bunlarla bulunan
  üçten azsa en çok sekiz yazım hatası benzeri (`similarTo`: dört-beş harfli sözcükte bir, altı ve üstünde iki harf; yalnız
  ad ve kısa adda). Kesin sonuçlar ve sıraları değişmez, benzerler yalnız sona eklenir. Yalnız satış ekranında görünen
  ürünler; `{ products, more, similarFrom }` (`similarFrom` benzerlerin ilk yeri, benzer yoksa listenin boyu). Satış ekranı
  benzerleri "Benzer" başlığıyla gösterir; Enter yalnız kesin sonucu ekler, kesin sonuç yokken hiçbir şey eklemez.
  **Stok adedi (KS35; sahibin kararı S-03):** stok defteri açık mağazada (`stok` özelliği) yanıt isteğe bağlı `stock`
  alanını taşır: bulunan stoklu ürünlerin (hizmet değil) kimliği → stok defterinin bugünkü bakiyesi (`stock_balances`,
  hareketsiz ürün 0; Yönetim › Stok'un ve panele giden özetin kaynağı). Alan yok: "Ürün bul'da stok adedini göster" ayarı
  kapalı (Yönetim › Ayarlar; `GET`/`PUT /api/urunler/stok-adedi` `{ goster }`, `ayar.yonet`, yalnız stok defteri açıkken,
  `sync_state` `stok.urunBulAdet`, varsayılan açık, yazım denetim kaydında), panelin son belge listesinde açık sayım var
  (`acik`'te `tur: sayim`; kör sayım: sayan beklenen adedi görmez; kasa bölüm sayımının ürünlerini bitişe dek bilmediği
  için açık her sayım bütün adetleri gizler) ya da sonuçlarda stoklu ürün yok. Alan yokken yanıt bugünküyle bayt aynı;
  kafede uç zaten 403. Panele ve siteye yeni istek yok.
  Metin araması dizinle yapılamaz (FTS5 elle göç ister, kural 9): sunucu katlanmış satırları bellekte tutar, ürünler
  değişince bir kez yeniden kurar.
- Eski kafe barkodları (mağazaya geçmeden önce boşluklu ya da küçük harfle yazılmış) profil mağazaya geçerken ve mağaza
  kasası açılırken bir kez `barkodYaz` biçimine çevrilir; her çevrim denetim kaydında, çevrimden sonra yinelenen barkod uyarı
  olarak. Okutma yinelenmeyi görür (409); kafe kasasında hiçbir şey yazılmaz. Bu kasanın kendi verisidir, panele gitmez.

### KP-15a: perakende satış ekranı (11 Aralık 2026, kasa 0.58.0)

**Kasa içi iş: panele ve siteye yeni istek yok**, gün yükü, menü eşitlemesi ve fiş aynı; göç, profil seviyesi ve menü kipi
seviyesi yok. Satış ekranı KP-14'ün barkod ve arama uçlarını, var olan sipariş, indirim, iptal ve ödeme uçlarını kullanır.
Tek yeni uç `POST /api/orders/:id/items/:itemId/adet` (`{ ekle: 1…98 }`): aynı ürün yeniden okutulunca satırın adedini
artırır; `magazaSatis` kapısının arkasında (kafe kasasında `403 profil_kapali`), `siparis.al` ister, yazımla aynı işlemde
yeniden hesaplar ve `order.items_added` olayını yayar. Satır indirimli, notlu, seçenekli, ikramlı, bekletilmiş, bara gitmiş,
ödemesi alınmış ya da fiyatı ve vergisi ürünün bugünkünden farklıysa `409 line_not_mergeable`: ürün yeni satır olarak eklenir.

**Satışı bekletme (KP-15b, 15 Aralık 2026, kasa 0.62.0):** yine kasa içi, panele ve siteye yeni istek yok. Bekletilen satış
açık sipariş olarak kalır (`orders.status` `acik`), bekletildiği yalnız `parked_sales` tablosunda durur (göç 0037, yalnız
ekleme); gün yükü, anlık görüntü ve Uzaktan onu olağan açık satış olarak görür. Kasiyerin verdiği kısa ad (müşteriyi
anabilir) buluta ve denetim kaydına yazılmaz. Geri çağırmanın yanıtı yolda kaybolursa kasa aynı istek kimliğiyle (`istek`)
yineler; sunucu ilk sonucu kasa içi `sync_state`'te (`geri-cagir:` anahtarı: satış, kişi ve sonuç; 24 saat) tutar ve
yinelemeye onu döner, ikinci kez yazmaz.

**Satırın adedinde ve iptalinde yineleme anahtarı (KS05):** yine kasa içi, panele ve siteye yeni istek yok; göç, profil
seviyesi ve menü kipi seviyesi yok. Adet ucu ve kalem iptali (`POST /api/orders/:id/items/:itemId/void`) isteğe bağlı
`istek` alır (geri çağırmanın deseni, `^[A-Za-z0-9_-]{8,64}$`). Sunucu ilk isteği yazarken kimliği aynı işlemde kasa içi
`sync_state`'e yazar (`satir-istek:` anahtarı: işlem, satış, satır, kişi ve işi belirleyen gövde, yani adet; iptalde adet ve
neden; 24 saat); reddedilen ya da yetkili onayı isteyen deneme kimliği harcamaz. Aynı kişinin aynı kimlikli yinelemesi hiçbir
şey yazmaz, satışın güncel hâlini alır. Aynı kimlik başka kişiden, başka satış ya da satırdan, başka işlemden ya da başka
gövdeyle gelirse `409 istek_kullanildi` ve hiçbir şey yazılmaz (yeni istek sayılsaydı ilk isteğin kaydı ezilir, ilk kasanın
yinelemesi ikinci kez yazardı). Kimliksiz istek (kafe ekranı, eski istemci) bugünkü gibi yazar ve kayıt tutmaz; kafe
kasasında adet ucu kimlikle de `403 profil_kapali`. İptal ucu kimliği kafe kasasında da tanır ve kaydını yazar: kafe ekranı
kimlik göndermediği için kafenin çıktısı değişmez, profil kapısı ise kafenin iptal yoluna profil okuması eklerdi. Mağazanın satış ekranı her okutma, adet artışı, azaltma ve satır silme
için yeni kimlik üretir (yeni satırın kalem gönderimi zaten `clientBatchId` taşır); yanıt alınamazsa aynı kimlikle yanıt
gelene dek yineler (0,8, 2, 4 sn, sonra 5 sn'de bir; kasiyer bir kez uyarılır) ve kuyrukta ya da yolda istek varken Ödeme
ile sıfır tutarlı Kapat kapalıdır.

**Başı görülmeyen okutma** (0.115.1) kod sayılmaz. Ekranın dinleyicisi (`useOkuyucu`) okutmanın ortasında kurulduysa ya da ilk
haneleri başka dinleyici veya işlem kodu alanı aldıysa kalan haneler aranmaz: uyarı sesi ve "Barkod tam okunmadı. Yeniden
okutun" bildirimi çıkar; PIN istenen yerde pencerenin kendi uyarısı. index.html'deki `tusKosusu` aralıksız süren tuşların
yalnız sayısını ve zamanını tutar, ne basıldığını tutmaz. Kodun parçaları birleştirilmez, yeniden oynatılmaz. Okutma çıkmayan
tuşlar ve başından görülen okutma 0.115.0'daki gibidir (`tests/erken-okutma.test.ts` o sürümle karşılaştırır). Yönetim › Stok'un
arama kutusunda dinleyici yoktur, okuyucu kutuya yazar.

**PIN istenirken okutulan barkod** PIN denemesi sayılmaz (giriş ve kilit ekranı, yetkili onayı): okuyucunun yazdığı tuş
takımına düşmez, giriş ya da onay isteği gitmez. Giriş ve kilit ekranı "Önce giriş yapın, sonra ürünü yeniden okutun" yazar;
onay penceresi PIN'i boşaltır ve satış ekranının bildirimini verir ("Okutulan ürün eklenmedi: önce açık pencereyi
kapatın"). Giriş ekranı oturumsuz olduğu için profili açılış verisinden bilemez: oturumsuz `GET /api/auth/users` yanıtı yalnız
`magazaSatis` açıkken (iş türü perakende) `okuyucu: true` taşır; onay penceresi profili önbellekteki açılış verisinden okur.
Kafe kasasında alan hiç gitmez (yanıt bayt bayt eskisi) ve dinleyici kurulmaz (`tests/giris-okutma.test.ts`). Aynı yanıt
şubenin dili `tr` değilse en sonda `dil` taşır (ekranın varsayılan dili, §4i "Dil"); profilsiz kasada gitmez. PIN istenen
yerde okutmayı ayıran uzunluktur (`PIN_AYARI`): arada 50 ms'lik duraklama olmadan gelen en az 8 karakter (en kısa mağaza
barkodu EAN-8, PIN en çok 6 hane) okutmadır. Klavyeden yazılan PIN en çok 50 ms gecikir, ekrandaki tuşlarda gecikme yoktur.
4-7 karakterlik kod ve tuşları 50 ms'den aralıklı yazan okuyucu PIN'den ayrılmaz. Uzunluk kuralı PIN istenen her yerde
geçerlidir: giriş ve kilit ekranında, satış ekranı dinlemezken açılan onayda (kapanmış satışı yeniden açma, iade ve öbür
ekranlar) ve 0.71.1'den beri düzenlenebilir satış ekranının üstünde açılan yetkili onayında da (satır silme, adet azaltma,
indirim). Orada satış ekranının dinleyicisi önce kurulmuştur, onayınki sonra ama öncelikli kurulur: onay açıkken satış
ekranının dinleyicisi tuşa dokunmaz. Tek istisna onay açılırken yarıda tutulan okutmadır, başladığı kuralla biter (yoksa kod
ikiye bölünür, PIN'e düşen yarısı 8 haneden kısaysa Enter'la onaya PIN diye giderdi). Böylece çok hızlı yazılan PIN ve Enter
onaya gider (eskiden okutma sayılıp kayboluyordu), tuşları 35-50 ms aralıklı okuyucunun kodu PIN kutusuna düşmez (eskiden
ilk altı hanesi düşüp Enter'la onay denemesi oluyordu) (`tests/giris-okutma-ekran.test.ts`, e2e `kilitliOkutma`). Gerçek
okuyucularla eşik denemesi yapılmadı (§7).

**Fiyat sorulurken okutulan barkod** (0.122.0; yalnız mağazanın satış ekranı) kaybolmaz ve kutuya düşmez: fiyat penceresinin
öncelikli dinleyicisi (`FIYAT_AYARI`: en az 4 karakter, tuşlar arası ortalama en çok 50 ms, sonunda Enter) onu ayırır, kod satışın
sırasına girer ve pencere kapanınca işlenir. Bu fiyat için açılan yetkili onayında da öyle: PIN boşaltılmaz, "önce açık pencereyi
kapatın" denmez. Tam okunmayan kod ikisinde de sıraya girmez, sesle "Yeniden okutun" denir. Öbür onaylar yukarıdaki gibidir.

Vardiya devrinde devralanın PIN'i ve yönetimdeki PIN alanları yazı kutusudur, Enter'la gönderilmez: okutma kutuda görünür,
istek gitmez.

## 4k. Mağaza kasasında stok defteri (KP-16a, 11 Aralık 2026)

Stoğun sahibi kasadır (`docs/09-KENYA-PERAKENDE.md` K3; tasarım `docs/kenya/magaza-stok-tasarim.md` §3.4 ve "KP-16a'da
kesinleşenler"). Bu iş **yalnız kasanın kendi defterini** kurar: satış ve geri alınması deftere satışla aynı işlemde
yazılır, Yönetim › Stok onu salt okunur gösterir. **Panele hiçbir yeni istek gitmez**; sayım, mal kabul ve stok çıkışı
belgelerinin çekimi ve uygulanması KP-16b'dir (sözleşmesi ve bütçe satırları §4l ve §5, KP-45). Kafe kasasında hiçbir şey değişmez
(`tests/stok-kafe-sabit.test.ts`: satış, parça ve tam ödeme, ödeme iptali, kalem iptali, ikram, kalem iadesi, yeniden
açma, kapanmış siparişi iptal ve gün sonunun bütün tabloları ve yanıtları, menü ve yönetim bölümleri dosyada;
`tests/stok-kafe-kapi.test.ts`).

- **Ne zaman açık:** profil `isTuru: perakende` ve şubenin `ozellikler`'inde `stok` (panelin `sube-tipi.ts`'inde ev ve
  yaşam tipinde varsayılan açık). Kapı `shared/profil-ekranlari.ts` `PROFIL_EKLERI.magazaStok` (KP-13'ün ters kapısı gibi:
  kafede kapalı, `PROFIL_KAPI_ANAHTARLARI`'na girmez); sunucuda `stokAcik(t)` (`server/services/stok.ts`). Profil yok ya da
  varsayılansa defter işlevleri stok tablolarını okumaz ve yazmaz (yalnız profil kaydına bakılır).
- **Göç 0033 yalnız ekleme** (kural 9; önceki sürüme bilinçli dönüş, §4g, açık kalır): `stock_moves` (`id`, `product_id`,
  işaretli `qty`, `type`, `ref`, `at`, KP-16b için boş `effective_at`, `user_id`; dizinler `(product_id, at)` ve `ref`),
  `stock_balances` (`product_id` PK, `qty`, `updated_at`), `stock_docs_applied` (yalnız tablo; KP-16b doldurur). Hareket
  türleri: `satis`, `iptal`, `iade`, `iade_hasarli`, `mal_kabul`, `cikis`, `sayim`, `acilis` (son dördü KP-16b).
- **Satışın kesinleştiği an** adisyonun kapandığı andır (`closeOrderRow`: son ödeme, ödemesiz kapanış, tam ikram, sıfır
  tutar). Açık adisyonun kalemi ve parça ödeme stok düşürmez; iptal edilen kalem hiç düşmemiştir. Hareket, aynı veritabanı
  işleminde ve yazıldığı anla (`at`) durur; geriye tarih yoktur. Bakiye hareketle aynı işlemde güncellenir ve her an
  hareketlerin toplamıdır.
- **Geri alma:** ödeme iptali (kapanmış adisyon açılır; yazarkasada fiş iptali dahil), yeniden açma ve kapanmış siparişi
  iptal `iptal` (+), kalem iadesi `iade` (+, parça iade dahil) yazar; satış yeniden kapanınca yeniden `satis` (−). Defter
  sipariş başına "kapanmışsa kalemlerinin adedi kadar düşük, değilse hiç" durumuna eşitlenir: yinelenen istek, yeniden
  deneme ve aynı yolun ikinci çağrısı ikinci kez düşmez. İptal ve iade hiçbir zaman mal çıkarmaz (o nedenlerde eksi fark
  yazılmaz). `ref` siparişin kimliğidir (geçmişte sipariş numarasıyla görünür).
- **Defterin başı:** defter kasada stoğun açıldığı anda başlar (`sync_state` `stok.defter`: `basi` ve o an açık
  adisyonlar). Stok açık profil uygulanınca (gün kapalıyken) kurulur, stok kapatılınca silinir; yükseltilen mağaza kasasında
  ilk eşitlemede. O an kapanmış (defter açılmadan satılmış) adisyon defterin dışındadır: gün yeniden açılıp iade, iptal,
  ödeme düzeltmesi ya da yeniden kapanış görse de hareket yazılmaz, hasar satırı da yazılmaz (mal defterden önce çıkmıştı;
  rafa dönen iade sayımla düzelir). Böyle bir adisyon yeniden açılıp ona yeni mal eklenirse o mal da düşmez: yeni satış
  yeni adisyonla yapılır, kalan fark sayımla düzelir. Baş, o anki en büyük sipariş kayıt sırasını da yazar (`sira`,
  `orders` rowid'i; saate bakmaz, eklemeyle artar). Sıra kaydı olan defterde yalnız sıraya bakılır: sipariş, sırası `sira`yı
  aşmıyorsa dışarıdadır. Defterden sonra açılan satış, kasanın saati geri alınsa da içeridedir (stoktan düşer); defterden
  önce saat ileriyken açılmış satış da sırasıyla dışarıdadır (yeniden açılıp kapanınca ya da ödemesi düzeltilince malı
  ikinci kez düşmez). Deneme günlerinin silinmesi ve "Denemeyi bitir" boşalan en üst sıralar yeniden verildiği için `sira`yı
  kalan siparişlerin en büyüğüne indirir; siparişi silen başka yol yoktur (testle denetlenir) ve bu daraltma şarttır
  (yoksa yeniden verilen sıradaki yeni satış dışarıda sayılırdı). `sira`sız (önceki sürümün yazdığı) kayıtta yalnız saate
  bakılır: açılışı baştan önceyse dışarıda. Sipariş numarası ve kimliği
  (ULID, saati taşır) kullanılmaz; rowid'i değiştiren VACUUM ve `orders`'ı yeniden kuran göç depoda yoktur (testle
  denetlenir); yedek ve geri yükleme dosyanın bütünüdür, sırayı ve kaydı birlikte taşır.
- **Hasarlı iade** stoğa dönmez: `POST /api/orders/:id/refund-items` kaleminde `damaged: true` (yalnız stok defteri açık
  mağaza kasasında; stok kapalıyken, kafede de, alan yok sayılır: yanıt ve etki alanın hiç gelmediği iadeyle aynı). İade
  satırı (`iade` +n) ile aynı işlemde `iade_hasarli` (−n) yazılır, yalnız siparişte o ürünün satış hareketi varsa; bakiye
  değişmez; denetim kaydı `stok.hasarli_iade` (uyarı). Kalem iade penceresinde anahtar yalnız mağazada.
- **Aynı gün iadesinin kodu ve fişi** (yalnız mağaza, 0.101.0; panele gitmez): aynı uç isteğe bağlı `references: { methodId,
  reference }[]` alır (biçimi iade belgesinin koduyla aynı denetlenir, denetim kaydında `data.references`) ve yanıtta iade
  fişinin içeriğini döner (`fis`). Kafede istek ve yanıt değişmez.
- **Düşmeyenler:** hizmet (kalemin satış anında dondurulan `isService`'i: karaoke saati, etkinlik ücreti; ürün sonradan
  hizmete ya da mala çevrilse de satılan kalem aynı kuralla geri alınır), ürünü olmayan kalem.
  Bakiye eksiye inebilir; satış engellenmez ("stok yetersizse satma" KP-16c, eTIMS dalgası). Site ve paket platformu
  siparişleri mağaza profilinde kapılarıyla kapalıdır.
- **Uçlar** (kasa içi; önce mağaza kapısı, sonra `stok.yonet`: patron ve müdür; kafede her rolde `403 profil_kapali`):
  `GET /api/stock?q=&durum=&esik=&sayfa=` → `{ satirlar, toplam, tam, sayfa, sayfaBoyu }` (50'lik sayfa; hizmet olmayan
  ürünler, adla sıralı; `q` ad, kısa ad, barkod ya da stok kodunda geçen; `tam` barkodu ya da stok kodu aranan metnin tam
  aynısı olan ürün, okuyucu için, durumdan bağımsız; isteğe bağlı `durum`: `biten` izlenen ve kalanı 0, hareketsiz ürün
  değil; `eksi` kalanı 0'dan küçük; `az` kalanı 0'dan büyük ve `esik`ten küçük ya da eşit; `esik` tam sayı 1 … 999,
  verilmezse 3, öbür durumlarda bakılmaz; geçersiz değer 422; süzgeçsiz yanıt önceki sürümle bayt bayt aynı),
  `GET /api/stock/export.csv?q=&durum=&esik=` (listenin süzgeci ve sırasıyla bütün ürünler, sayfasız; sütunlar ürün, barkod,
  stok kodu, kalan, son hareket; maliyet, fiyat ve değer yok; başlık ve dosya adı şubenin dilinde, biçim şubenin:
  ana para birimli şubede Excel'in Türkçe ayarı, başka para birimli şubede virgül ayraç ve "2026-12-11 19:20";
  formül koruması `shared/report-csv.ts`; hareketsiz ürünün kalanı 0, son hareketi boş; en çok 50.000 satır, aşılınca
  dosya kesilmez, 422 `stock_too_many_rows`), `GET /api/stock/:id/moves?once=` → `{ urun, hareketler, devami }` (en yeni
  üstte, 50'lik sayfa; sipariş numarası ve kişi). Olay: `stock` konusu, `stok.hareket` (yalnız hareket yazıldıysa; kafede
  hiç). Panele bu uçlar için istek gitmez; sözleşme değişmez. Yer (iç depolar): liste ve CSV isteğe bağlı `depo` alır
  (`magaza`: toplam eksi depolar, ürün kümesi aynı; depo kimliği 1 … 2 147 483 647: yalnız o depoda bakiye kaydı olan
  ürünler, deponun adediyle; bilinmeyen depo boş liste; geçersiz değer 422; süzgeçler ve CSV'nin "Kalan"ı seçilen yerin
  adedinde, sütunlar ve dosya adı aynı; `tam` yerden de bağımsız: okutulan ürün seçilen yerde varsa o yerin adediyle,
  depoda kaydı yoksa adedi 0 ve izlenmiyor, ekran geçmişini yine açar); `depo` yoksa yanıt ve sorgu depolardan önceki gibi. `GET /api/stock/depolar` →
  `{ depolar: [{ id, name, code, active, urunSayisi }] }` (kasanın bildiği depolar, arşivdekiler dahil, ada göre;
  `urunSayisi` bakiyesi sıfırdan farklı ürün). Geçmişte hareketin `depo`'su (`{ id, name }`) yalnız yeri iç depo olan
  harekette, yanıtın `dagilim`'i (`{ magaza, depolar: [{ id, name, qty }] }`) yalnız ürünün en az bir depo bakiyesi kaydı
  varken bulunur. Son bilinen yeri olan üründe `urun.shelf` da gelir (§4e `raf`); listede ve CSV'de yoktur.
- **Ekran:** Yönetim › Stok (`/yonetim/stok`; Menü grubunda, `stok.yonet`), salt okunur: bakiye listesi, durum sekmeleri
  (Tümü, Biten, Eksi, Az kalan; az kalanın sınırı cihazın tercihi, varsayılan 3; panelden eşiği gelen ürün onunla süzülür
  (§4e `azEsigi`), o zaman yanıt `panelEsigi: true` taşır, sınırın altında bunu söyleyen cümle çıkar ve CSV'nin adında sayı
  olmaz), arama, "CSV indir" (ekrandaki süzgeçle),
  okuyucu (klavye gibi yazar ve Enter basar; tam eşleşen ürünün geçmişi açılır, süzgeçte olmasa da), ürünün hareket
  geçmişi. Kasa en az bir depo biliyorsa sekmelerin yanında "Yer" (Tümü, Mağaza, depolar; arşivdeki depo ürünü varsa
  "(arşiv)" ekiyle; cihazda saklanmaz); geçmişin başında yerlere dağılım, satırlarda hareketin yeri. Satış ekranı adet
  göstermez (kasiyerin stok görmesi sahibin kararında, §9 soru 16). Kafe kasasında menüde yok, adresle açılmaz.
- **Deneme:** stoğu açık ya da belge uygulanmış kasada bitirme yalnız deneme satışlarını siler (§4.3 "Stoğu koruyarak
  bitirme"); stok tablolarını yalnız temiz başlangıç boşaltır (§4.3; aşağıda ve §4l'de stok tablolarını boşaltan "Denemeyi bitir"
  odur). Stoğu koruyarak bitirme ve deneme günlerinin silinmesi o
  siparişlerin hareketlerini siler, sayımların farkını düzeltir ve bakiyeyi kalan hareketlerden yeniden hesaplar. Hareketi olan ürün silinmez, gizlenir (yabancı anahtar).
- **Yer (iç depolar; göç 0038 yalnız ekleme, §4l seviye 3):** hareket bir yer taşır (`stock_moves.location_id`; boş:
  Mağaza, satış alanı). Satış, iptal, iade ve hasarlı iade her zaman Mağaza'dadır. Panelin iç depoları `stock_locations`'ta
  (kimlik panelinki), deponun ürün bakiyesi `stock_location_balances`'ta; `stock_balances` ürünün bütün yerlerdeki
  toplamıdır, Mağaza'nınki toplam eksi depolar. Depolu belge, depo transferi (tür `transfer`: kaynakta eksi, hedefte artı,
  toplam değişmez) ve yere göre sayım §4l'de. "Denemeyi bitir" depo bakiyelerini de boşaltır, depo listesini bırakır.
- **Belgenin sırası ve sayımın ayrıntısı (göç 0043 yalnız ekleme, eski kayıtta boş):** belge uygulanınca aynı işlemde
  `stock_docs_applied.sira` (belgeden önceki en büyük `stock_moves.id`; uygulanmış belgelerin en büyük sırasının altına
  düşmez) ve sayımda `detail` yazılır (`StokSayimAyrintisi`, `server/db/schema.ts`): yer, bitiş anı, açılış mı, kapsam ve
  bölümün ürünleri, sayılmayanların kararı, uygulanan satırlar (`[perakendeId, ürün, sayılan, ilk okutma]`), panelde
  reddedilen satırlar (kasanın son sonucundan; sonuç kaydı yoksa `null`: bilinmiyor), uygulanmayan satırlar ve "Sıfırla"nın dokunmadığı ürünler
  (kimliksiz, kesirli, hizmet ya da bitişte adedi varken belgede olmayan). Ürünler sayım günkü eşlemeyle, anlar kasa
  saatinde. İkisi de kasada kalır: panele gitmez, ekranda ve CSV'de yoktur, bakiye ve hareketler değişmez. Sonuç kaydı,
  perakende kimliği yerine koduyla eşlenen satırların ürününü `ozet.kodla`'da saklar (panele gitmez); bunu yazmayan sürümün sonucunda reddedilen satırın ürünü bulunamazsa ayrıntı `reddedilenEksik: true` taşır. Aynı sıradaki
  belgelerin yerini `applied_at` belirler: kasanın saati ilerlememiş ya da geri alınmışsa sonraki belgeninki (hareketlerinin
  `at`'i de) aynı sıradakilerin en sonuncusundan 1 ms sonradır.
- **Sayımların yeniden hesabı** (`server/services/stok-sayim-duzelt.ts`, saf modül; defterden satış silen tek yol `server/services/stok-yeniden-kur.ts`
  `sayimlariYenidenKur` onu çağırır, `sira`ları yazar, iki bakiye tablosunu yeniden kurar ve defteri yeniden okuyup denetler): defterden
  satış silinince ya da deftere belge konunca sayımların farkını, satışlar hiç olmasaydı çıkacak değere getirir. Sıra: satış
  hareketi kendi numarasında, belge `sira`'nın hemen ardında (eşitse `applied_at`, sonra `panel_doc_id`); boş `sira` belgenin
  en küçük hareket numarasının bir eksiği, hareketi yoksa uygulandığı ana göre. Beklenen, belgenin yerinde ondan önce duran
  ve etkin anı t ya da öncesi olan hareketlerdir; kasanın saati arada değiştiyse anlar panel saatinde karşılaştırılır (§4l "Saat
  ve sıra"). Sayımlar sırayla tek döngüde: önce satırlar `raftaki adet − beklenen`,
  sonra beklenen adedi tam 0 iken artık 0 olmayan ürünün eksik sıfırlama satırı. Düzeltilen hareketin ilk adedi
  `stock_moves.original_qty`'dedir (eklenen satırda 0; yalnız ilk düzeltmede yazılır). Ürünün hareket geçmişi düzeltilen satırda ilk ve şimdiki adedi gösterir (`ilkAdet`). Öz denetim her sayım satırının raftaki adedi, her
  bakiyenin hareketlerin toplamını verdiğini sınar. Ayrıntı sonradan panelden geldiyse (`kaynak: 'panel'`) ürünler bugünkü
  katalogladır: 0 adetlik hareketi yazan satırın onaylı mı reddedilmiş mi olduğu anlaşılmıyorsa ürün `belirsiz` listesinde
  döner; sayılanların toplamı beklenen adedi tutuyorsa düzeltilir, tutmuyorsa hareketine dokunulmaz. Baş satırı bugün
  reddedilmiş görünen ürün de, öbür satırları beklenen adedi veriyorsa listededir: reddedilen satır ürüne sayımdan sonra
  bağlanmış olabilir. Satırı olup belgede hareketi olmayan sessiz ürüne sıfırlama satırı eklenmez, listelenir. Panelin arşivindeki
  sayılan adet yalnız üç koşul birden tutunca kullanılır (`arsivKarari`); kasanın kendi ayrıntısı yokken, bugünkü ürününün
  belgede hareketi olmayan reddedilen satır başka ürünün satırı sayılabilir, o ürünler listelenir. Onarımda arşivin bir
  satırı bugün hiçbir ürüne bağlanmıyorsa ya da ayrıntı panelden dolmuşsa sıfırlama satırı eklenmez, adedi 0 olmayan
  satırsız ürünler `belirsiz` listesinde döner. Altındaki gün sayım düzeltilmeden silinmiş ve arşiv kararı olmayan "sıfırla" kararlı
  sayımda (denemeyi bitirme, gün silme) hiçbir adet değişmez; sayımın satırlarıyla birlikte, kapsamdaki satırsız ve beklenen
  adedi 0'dan farklı ürünler de listelenir (o yerde sonradan sayılmadıysa): sayım onları bulmamış, adet silmeden sonra ortaya
  çıkmıştır. Böyle bir sayımın ayrıntısı ne kasada ne panelin arşivinde varsa kapsamı bilinmez: satırı olmayan ve adedi bu
  işlemde değişmeyen ürün listelenmez, o ürünler de rafta sayılmalıdır. `tests/stok-sayim-duzelt.test.ts` sonucu bağımsız bir yeniden oynatmayla karşılaştırır.
- **Eksik belgeleri geri getirme (0.119.0; göç ve profil seviyesi yok):** panelde bu kasanın uyguladığı görünen, kasada olmayan belgeler Yönetim ›
  Stok'tan geri konur (`server/services/stok-geri-getir.ts`; uçlar `GET /api/stock/geri-getir`, `POST …/onizle`, `POST …`).
  Yalnız patron, kendi PIN'iyle, mağaza stoğu açıkken; gün açıkken de. Konuşulan seviye 4'ün altında liste `acik: false` döner,
  pencere işlemin henüz açılmadığını söyler, panele istek gitmez (`tests/stok-geri-getir-uyku.test.ts`).
  - **Liste:** panelin bütün arşivi (`uygulananlar`, `belge`siz) `stock_docs_applied` ile karşılaştırılır; deneme ya da gerçek
    her eksik belge yazar. Bir ürünü (`urun_yok`) ya da deposu (`depo_yok`) kasada bulunmayan belge bütünüyle bekler, hiçbir kısmı
    geri gelmez. Başka kasanın uyguladığı belge listelenmez.
  - **Pencere öğüt vermez:** kasa nelerin yeniden girildiğini bilemez. Listenin ve önizlemenin üstünde her zaman bunu söyleyen
    ve "Sonra" sütununu raftakiyle karşılaştırmayı isteyen aynı cümle durur; hiçbir belge seçili gelmez, seçim engellenmez.
    Belge başına tür, numara, yer (`yerler`), an, ürünler ve adetleri (`satirlar`; sayımın sıfırladığı 0) ve bilinenler yazar:
    aynı ürünlerden birini yazan öbür belgeler, kasada olan ve olmayan (`ayni`); belgeden sonra temiz başlangıçta stoğun
    bilerek silindiği (`silindi`); belgeden sonra veritabanının yedekten yüklendiği, yedekten sonraki satışların kasada
    olmadığı (`satisEksik`).
  - **Belge günlüğü** (`geri-yukle/stok-belgeleri.json`, veri klasöründe; `server/services/stok-belge-gunlugu.ts`): her belge
    uygulanırken kasada hangi belgelerin durduğu ve belgeleri götüren olayların anları (`kayiplar`: stoğu boşaltan bitirme,
    temiz başlangıç, geri yükleme; `silindi` ve `satisEksik` buradan ve denetim kaydından). Veritabanı yedeğe dönünce içindeki
    kayıt da döner, bu yüzden dışında durur. Belge uygulanınca, bağlantı sorusunda, liste ve önizlemede, geri getirmeden önce
    ve sonra, bir de açılışta eşitlenir; hiç belge uygulanmamış kasada dosya yoktur, yazılamazsa stok işlemi durmaz.
  - **Eski anlar ve sıra:** `applied_at`, panelde yazan uygulama anının kasada duran en yakın belgenin farkıyla çevrilmişi; panelin
    sırası korunur. `sira`, stoğu boşaltan bitirmeden önceki belgede 0, öbürlerinde uygulandığı ana göre. Kasanın
    saati arada geri alınmışsa aradaki belgelerin anı sonraki belgenin farkıyla çevrilir, öncekinden sonra durduklarını `sira`
    söyler: hiçbir belge, panelde kendisinden sonra uygulanıp kasada duran belgeyi geçmez. Geri konan sayımda
    raftaki adet sayılan adettir ve sayılmayan her ürün sıfırlama adayıdır (`detail.kaynak: "geri"`); kasadaki sonraki sayımlar
    aynı döngüde yeniden hesaplanır.
  - **Onarım:** altındaki bir gün sayım düzeltilmeden silinmiş sayımlar aynı işlemde arşivle onarılır (`arsivKarari`, üç koşul
    birden; tutmazsa defter kalır ve ürün listelenir), belge seçilmese de. Onarılan sayım denetim kaydına yazılır ve bir daha onarılmaz.
    Satışı ve iadesi olmayan günün ve sayımdan sonra açılan günün silinmesi sayımı bozmuş sayılmaz (`bozanSilmeler`; sayıları
    yazmayan kayıt sayılır); sayımın sırasına kadar hiçbir hareket numarası eksik değilse de. Onarılan sayımın ayrıntısı bugünkü
    katalogdan geldiyse satırsız ürün sıfırlanmaz, ürün o yerde sonradan sayılmadıysa `belirsiz` listelenir. Karar
    verilemeyen ürünü kalan sayım onarılmış sayılmaz: `kararsiz`'da listelenir, panelin kaydı düzelince onarılır; düzeltilen ürünleri (`onarilanUrunler`) yeniden sorulmaz.
  - **Onay bekleyen sayım:** sonucu panele gitmiş "sıfırla" kararlı sayım onaylanmadan belge geri gelirse ve sonucun
    bilmediği, kapsamdaki bir ürünün beklenen adedi varsa sayım uygulanmaz, `yeniden_hesap` ile panele döner.
  - **Önizleme** aynı işlevin geri alınan hâlidir: adedi değişen, karar verilemeyen (`belirsiz`) ve bir sayımın sıfırladığı
    (`sifirlandi`; 0'dan 0'a da) her ürün, yeriyle, o anki ve sonraki adediyle (`once`, `sonra`); hiçbiri gizlenmez. Her onay
    `gordum` ister (409 `geri_liste_gorulmedi`). Parmak izi seçilen belgeleri, kasadaki belgeleri ve bu adetleri kapsar:
    önizlemeden sonra biri değişirse, listedeki bir ürünün satılması dahil, 409 `geri_degisti` döner; böylece `sonra` her zaman
    onaydan sonraki adettir. Geri getirme arşivi yeniden okur, parmak izini yedekten
    önce ve işlemde yeniden denetler; `stok-geri-oncesi` yedeği açılıp denetlenmeden hiçbir şey yazılmaz. Tek işlemde: belgeler
    ve hareketleri, sayımlar, bakiyeler, öz denetim, `stok.denemede`'den düşme, `gecis` (`geri_yukle`; gerçek kullanımda) ve
    özet, denetim kaydı `stok.geri_getir`. Hiçbir hareket, belge ya da bakiye silinmez; bir adım tutmazsa hepsi geri alınır.
  - **Kendiliğinden karşılaştırma** (`server/sync/stok-eksik.ts`, `sync_state` `stok.eksik`): veritabanı yedekten geri yüklenince,
    kasanın derlemesi ya da panel, şube, kasa kimliği değişince ve "Panelden belgeleri al"da. Kırmızı uyarı
    (`eksik`) panelde bu kasanın uyguladığı görünüp kasada bulunmayan belgeler içindir: gerçek stok (`egitim: false`) olanların
    hepsi ve kaybolan deneme belgeleri (deneme sürerken yedeğe dönülünce). Uygulandıktan sonra stoğu boşaltan bir bitirme
    olduysa (bu veritabanının kendi kaydında) eksik deneme belgesi uyarı vermez. Temiz başlangıç eski uyarıyı stokla aynı işlemde siler ve sonraki bağlantı
    sorusunda yeniden karşılaştırır. Panele ulaşılamazsa son bilinen sonuç kalır.
- **Profil seviyesi 7** (§4f): bunu bilmeyen derlemeye inen mağaza kasası stoğu düşmeden satardı.

## 4l. Mağaza stok belgeleri (KP-45, 11 Aralık 2026)

Mağaza şubesinde (profil `isTuru: perakende`, `stok` özelliği açık) stoğun defteri kasadadır (§4k); sayım, mal kabul ve
stok çıkışı Asil yönetim panelinde barkod okutularak **belge** olarak yapılır. Kasa belgeyi çeker: sayımda farkı kendi
defterinden hesaplayıp panele yollar, yetkili panelde onaylar, kasa onaylı belgeyi tek işlemde uygular. Panel defter
tutmaz, kasanın gönderdiği özeti gösterir (KP-24). Kaynaklar: plan `docs/09-KENYA-PERAKENDE.md` K3, KP-16 (b), KP-24,
KP-45 … KP-49, KP-55; tasarım `docs/kenya/magaza-stok-tasarim.md` §2.3, §3.1, §3.4 … §3.7 ve eleştirinin kabul edilen
maddeleri (`docs/kenya/magaza-stok-elestiri.md` Y1 … Y3, O1, O7, O10, D2, D6).

**Bu bölüm yalnız sözleşmedir:** kod, göç ve istek yoktur. Kasada uygulaması KP-16b (okutma olayı KP-55), panelde KP-46a
ve KP-46b (ekranlar KP-48, KP-49; özet ekranı KP-24). Panelde aynı tablolar `docs/MAGAZA-STOK-SOZLESME.md`'dedir (Asil
yönetim paneli deposu); alan adları, yollar ve hata kodları iki belgede birebir aynıdır. **Kafe şubesinde hiçbir şey
değişmez:** Tuzla'nın ve Marina'nın bağlantı sorusu ve yanıtı bayt bayt aynı kalır, panel onların sorusunda stok
tablosunu okumaz, kafe kasası bu uçlara hiç gitmez.

### Uçlar

| Yöntem ve yol | Kim, ne zaman | Gövde | 200 yanıtı |
| --- | --- | --- | --- |
| `GET /api/panel/pos/baglanti` (var olan soru) | kasa, 10 dakikada bir | sorguya `stok` | yanıta `stok: { isaret, v }` |
| `GET /api/panel/pos/stok/isaret?sube=` | kasa, panelin söylediği aralıkla (3, 15 ya da 60 sn) | yok | `{ ok, stok: { isaret, v }, sonra, suren, simdi }` (Kısa stok sorusu) |
| `GET /api/panel/pos/stok/belgeler?sube=&kasa=&v=&devam=` | kasa, `stok.isaret` değişince | yok | `{ v, sube, simdi, isaret, depolar, belgeler, acik, devam }` |
| `POST /api/panel/pos/stok/belge/sonuc?sube=` | kasa, `kasada` sayımın farkını hesaplayınca | sayım sonucu | `{ ok, simdi, tekrar }` |
| `POST /api/panel/pos/stok/belge/durum?sube=` | kasa, belgeyi işleyemeyince | bekliyor ve nedeni | `{ ok, simdi, tekrar }` |
| `POST /api/panel/pos/stok/belge/uygulandi?sube=` | kasa, onaylı belgeyi uygulayınca | uygulanan ve uygulanmayan satırlar, yeni bakiyeler | `{ ok, simdi, tekrar }` |
| `POST /api/panel/pos/stok/ozet?sube=` | kasa, gün kapanınca, belge uygulamasından sonra, deneme bitince | stok özeti (KP-24) | `{ ok, simdi, tekrar }` |
| `POST /api/panel/pos/stok/belge/olaylar?sube=` | kasa, Yönetim › Stok'ta okutunca (KP-55; uygulaması sonra) | okutma olayları | `{ ok, simdi, yazilan, yinelenen }` |
| `GET /api/panel/pos/stok/uygulananlar?sube=&kasa=&v=4&belge=&devam=` | kasa, deneme bitmeden önce ve belgeleri geri getirirken | yok | `{ v, sube, simdi, belgeler, devam }` (Denemenin devri) |
| `POST /api/panel/pos/stok/gecis?sube=` | kasa, deneme bitince, deneme günü silinince, belgeler geri getirilince | gerçek olan belgeler ve düzeltilen sayım satırları | `{ ok, simdi, tekrar, yok, baskaKasa }` (Denemenin devri) |
| `POST /api/panel/pos/stok/transfer?sube=` | kasa, satış sırasında onaylanan depo transferi deftere yazılınca | uygulanmış transfer (Kasadan depo transferi) | `{ ok, simdi, tekrar, belge, surum }` |

- Hepsi kasanın şube anahtarıyla imzalıdır (öteki kasa uçlarıyla aynı imza, sorgu imzaya girer); oturumla açılmaz,
  önbelleğe alınmaz. **Şube yalnız imzadaki anahtardan bulunur.** Sorgudaki ve gövdedeki `sube` yalnız denetimdir:
  anahtarınkinden farklıysa 409 `wrong_branch`. Başka şubenin belgesi, kimliği bilinse de okunmaz ve yazılmaz (404
  `belge_yok`).
- Uçlar yalnız iş türü `perakende` ve `stok` özelliği açık şubede çalışır; öbür şubede 409 `perakende_degil`. Panelin
  hammadde uçları (`GET /api/panel/pos/stok/malzemeler`, `POST /api/panel/pos/stok/giris`) perakende şubeden 409
  `perakende_sube` döner.
- **Kasa kimliği** (`kasa`): kasanın kurulumda ürettiği, sır olmayan kalıcı kimliği (8–64 karakter, `[A-Za-z0-9_-]`; kasa
  açılışında panele giden `kasa.kimlik`). Anahtar şube başınadır; kimlik aynı şubedeki iki kasa sunucusunu ayırır. Panel
  belgeyi ilk çeken kimliği belgeye yazar; o belge başka kimliğe listede görünmez, başka kimlikle gelen bildirim 409
  `baska_kasa` alır. Panelin "Kasayı serbest bırak"ı uygulanmamış belgelerin sahipliğini de bırakır.
- **Gövdenin ortak alanları:** her POST'ta `v` (konuşulan sözleşme seviyesi: 1 … 5), `sube`, `kasa`. Olaylar dışında `anahtar`
  (8–80 karakter, `[A-Za-z0-9_-]`): kasa kaydı açarken üretir, her denemede aynıdır. Panel tekrarı her denetimden önce
  yanıtlar (`tekrar: true`). Aynı belge, sürüm ve bildirim türüne farklı anahtarla gelen ikinci bildirim de `tekrar: true`
  alır; ilk yazılan geçer. `durum`'da tekrar ölçüsü belge, sürüm, `neden` ve `sayi`dır: aynı sürüme başka nedenle ya da aynı
  nedenin başka sayısıyla (ürünlerin bir kısmı indi) gelen durum yazılır ve öncekinin yerine geçer.
- Her 200 yanıtı panelin saatini taşır: `simdi`. Kasa yalnız 200 ve `ok: true`'yu başarı sayar.
- Bütün alanların "yokken" kuralı kendi tablosundadır; zorunlu alan yoksa panel 400 `invalid` döner, `field` o alandır.
- **Sınırlar:** liste yanıtı en çok 1 MB (sıkıştırmasız); sonuç, uygulandı ve özet gövdesi en çok 1 MB, durum 4 KB,
  olaylar 64 KB (en çok 200 olay); aşan 413 `too_large`. Belge en çok 12.000 satırdır: `satirlar` ve `sifirla` toplamı
  (panel sayımı bitirirken `satirlar`'ı, onaylarken toplamı denetler; aşarsa "Sıfırla" seçilemez, bölüm sayımı önerilir).
  Satır sınırı tek başına sayfayı tutmaz (uzun barkod ve stok koduyla 12.000 satır 1 MB'ı aşabilir): panel sayımı
  bitirirken, mal kabulü ve çıkışı tamamlarken ve onaylarken belgenin kasaya giden biçimini de ölçer; 1 MB'dan zarf payı
  (32 KB) düşülünce sığmıyorsa eylem geri alınır ("kasaya tek parça gidemeyecek kadar büyük"). Böylece kasaya giden her
  belge tek sayfaya sığar. 10.000 satırlık sayım listede yaklaşık 700 KB, sonucu 250 KB; 10.000 ürünlük özet yaklaşık
  150 KB tutar. Belge listesi ve bildirimler şube başına dakikada 30 istek; olaylar ayrı sayılır, kasa kimliği başına
  dakikada 60; kısa stok sorusu da ayrı, şube başına dakikada 60; bağlantı sorusu bu sınırlara girmez. Aşan 429 ve `Retry-After` alır.
- **Bilinmeyen alan:** kasa yanıttaki bilmediği alanı ve satır dizisinin sonuna eklenmiş konumu yok sayar; panel gövdedeki
  bilinmeyen alanı reddeder (400 `invalid`, `field`). Bu yüzden kasa → panel gövdesine yeni alan yalnız seviye artınca
  girer ve kasa onu yalnız panelin bildirdiği seviye izin verince gönderir (Sürüm uyumu).

### Bağlantı sorusu (yalnız ekleme)

| Yön | Alan | Tür | Ne zaman gider | Yokken |
| --- | --- | --- | --- | --- |
| sorgu (kasa → panel) | `stok` | `0` ya da sözleşme seviyesi (`1`; `numune`'u bilen kasada `2`; depoları bilen kasada `3`; denemeyi devreden kasada `4`; `ortak_kod`'u bilen kasada `5`) | yalnız profili `perakende` olan kasada: defter açıksa seviye; sürüm belgeyi biliyor ama defter kapalıysa `0` | eski kasa ya da kafe kasası: panel perakende şubede "Kasanın sürümü stok belgesini desteklemiyor" der; kafe şubesinde hiçbir şey olmaz |
| yanıt (panel → kasa) | `stok: { isaret, v }` | `isaret`: metin, 1–32 karakter, `[0-9A-Za-z_-]`; `v`: panelin bildiği en yüksek sözleşme seviyesi (`1`; `numune`'u bilen panelde `2`; depoları bilen panelde `3`; denemeyi devralan panelde `4`; `ortak_kod`'u bilen panelde `5`) | yalnız şube `perakende` ve `stok` açıkken; belge hiç yokken `isaret: "0"` | `stok` yoksa (kafe şubesi, eski panel ya da okunamadı): kasa belge çekmez, yeni özet göndermez; bekleyen bildirimler kendi kurallarıyla gider. `stok` var ama `v` yoksa ya da tam sayı değilse kasa `1` sayar |

- `isaret` şubenin belgelerindeki en büyük `surum`dur; kasa yalnız eşitliğe bakar. Belge kasanın işini gerektiren duruma
  geçince (`kasada`, `onaylandi`), kasanın işi kalkınca (iptal, geri çekme, saymaya devam, geç gelen okutma) ve sayım, mal
  kabul ya da stok çıkışı açılıp kapanınca (KP-55) değişir. Tek tek okutmada değişmez. Depo eklemek, adını değiştirmek ya da arşivlemek
  işareti değiştirmez.
- Panel `stok`'a şubenin zaten okunan satırından karar verir; stok belgesi tablolarını yalnız perakende şubede okur.
  **Tuzla'nın ve Marina'nın bağlantı sorusu ve yanıtı bayt bayt aynıdır; sorularında stok tablosu okunmaz.** Okunamazsa
  alan gitmez, yanıtın gerisi döner.
- Panel son sorudaki `stok` değerini şubenin satırına yazar (yanıttan sonra, `ksurum` gibi).

### Kısa stok sorusu

`GET /api/panel/pos/stok/isaret`; sorgu yalnız `sube` (denetim). Bağlantı sorusu 10 dakikada bir gittiği için biten sayım ve
onaylanan belge kasayı o kadar bekletirdi; bu soru yalnız "yeni belge var mı" der, belge vermez, hiçbir şey yazmaz.

| Alan | Tür | Anlamı | Yokken |
| --- | --- | --- | --- |
| `ok` | `true` | kabul | kasa yanıtı geçersiz sayar |
| `stok` | `{ isaret, v }` | bağlantı yanıtındaki alanın aynısı; kasa ikisini aynı yerde saklar | kasa yanıtı geçersiz sayar |
| `sonra` | sayı (saniye) | sıradaki soruya kadar bekleme: şubenin bir belgesine ya da okutan telefonuna son 15 dakikada dokunulduysa 3, açık belge var ama durmuşsa 15, yoksa (ya da 48 saattir dokunulmadıysa) 60. Kasa 3 ile 300 arasına kırpar | 60 |
| `suren` | `true`/`false` | sürmekte olan iş var mı: son 15 dakikada bir belgeye ya da okutan telefona, ya da son 2 saatte açık bir belgeye dokunulduysa `true` | `true` |
| `simdi` | ISO an | panelin saati | okunmaz |

- Kasa yalnız `perakende` ve `stok` açıkken, panel bağlı ve şube seçiliyken sorar. Gün kapalıyken `suren` `false`
  gelince sormayı bırakır (son listede açık belge dursa da: unutulan taslak geceyi uyanık geçirtmez); gün açılınca, kasa
  yeniden başlayınca ya da bağlantı sorusu yeni işaret getirince yeniden başlar.
- `isaret` kasanın son işlediğinden farklıysa kasa belge listesini hemen çeker (Sıklık'taki bekleme kuralları aynen geçerlidir).
- 404 (eski panel): bir saat sorulmaz, belgeler bağlantı sorusuyla gelir. 409 `perakende_degil`, 401 ve 503: bir saat. 429:
  `Retry-After`. Ağ hatası ve 5xx: 30 sn'den başlayıp iki katına, en çok 15 dakika. Ağ hatası kasanın internet durumunu değiştirmez.

### Belge listesi

`GET /api/panel/pos/stok/belgeler`; sorgu `sube` (denetim), `kasa` (kasa kimliği), `v` (konuşulan seviye: kasanınki ile
panelin bağlantı yanıtındaki `v`'nin küçüğü), `devam` (isteğe bağlı: önceki sayfanın `devam`'ı; yoksa ilk sayfa).

| Alan | Tür | Zorunlu | Anlamı | Yokken |
| --- | --- | --- | --- | --- |
| `v` | tam sayı | evet | yanıtın seviyesi (kasanın istediği) | kasa yanıtı okumaz |
| `sube` | metin | evet | anahtarın şubesi | kasa yanıtı okumaz; kendi şubesi değilse de |
| `simdi` | ISO an | evet | panelin saati | kasa yanıtı okumaz |
| `isaret` | metin | evet | listenin işareti; kasa işini bitirince "işlendi" diye saklar | kasa yanıtı okumaz |
| `depolar` | dizi, en çok 100 | hayır (yalnız `v` 3 ve üstünde) | şubenin bütün iç depoları `{ id, ad, kod, aktif }`, arşivdekiler dahil (`aktif: false`); her sayfada. Kasa belgeleri işlemeden önce kendi depo listesine yazar; listede olmayanı silmez | kasa depo listesine dokunmaz |
| `belgeler` | dizi | evet | kasanın işi olan belgeler: `kasada` sayımlar ve `onaylandi` belgeler; önce mal kabul ve çıkış, sonra sayım, her grupta eskisi önce | kasa yanıtı okumaz |
| `acik` | dizi | hayır | açık belgelerin başlığı `{ id, tur, kapsam, yer, acildi }` (KP-55): `sayim` (sayılıyor), `mal_kabul` ve `cikis` (taslak). `kapsam` yalnız sayımda (`tam`, `bolum`); `yer` isteğe bağlı, belgenin iç deposunun adı (en çok 60 karakter; Mağaza'daki belgede yok). Adet ve beklenen yok (kör sayım). Kasa bilmediği türü atlar | kasada açık belge görünmez; `yer` yokken belge yersiz görünür (eski panel) |
| `devam` | metin, en çok 64 | hayır | sonraki sayfanın imleci: 1 MB'a sığmayan belge kaldı; kasa onu sorguda `devam` diye geri yollar, sıra aynı kalır | son sayfa |

Belge (`belgeler[]`); bozuk belge atlanır ve kasa durum bildirir, öbür belgeler işlenir:

| Alan | Tür | Zorunlu | Anlamı | Yokken ya da bozuksa |
| --- | --- | --- | --- | --- |
| `id` | tam sayı > 0 | evet | panelin belge kimliği; kasada hareketin `ref`'i ve `stock_docs_applied.panel_doc_id` | atlanır, `bicim` |
| `surum` | tam sayı > 0 | evet | belgenin kasaya dönük sürümü; bildirimler bunu geri söyler; kasada `stock_docs_applied.isaret` | atlanır, `bicim` |
| `tur` | `sayim`, `mal_kabul`, `cikis`, `transfer` | evet | belgenin türü | tanınmayan tür atlanır, `seviye` |
| `durum` | `kasada`, `onaylandi` | evet | `kasada` (yalnız sayım): farkı hesapla; `onaylandi`: uygula | atlanır, `bicim` |
| `onaylandi` | ISO an | `onaylandi`'da evet | panelin onay (mal kabul ve çıkışta tamamlama) anı | atlanır, `bicim` |
| `onaylayan` | metin, en çok 60 | hayır | onaylayanın görünen adı (kasanın denetim kaydı) | denetim kaydında "Asil yönetim paneli" |
| `neden` | `hasar`, `kayip`, `tedarikciye_iade`, `ic_kullanim`, `numune`, `diger` | hayır | çıkışın nedeni; `ic_kullanim` mağaza kullanımı, `numune` numune olarak verilen ürün (yalnız konuşulan seviye 2 ve üstünde: Sürüm uyumu) | `diger` |
| `depo` | tam sayı > 0 | hayır (yalnız `v` 3 ve üstünde) | belgenin yeri (iç depo): mal kabulde giriş yeri, çıkışta çıkış yeri, sayımda sayılan yer, transferde kaynak. Açılış sayımında bulunmaz | Mağaza (satış alanı); bozuksa atlanır, `bicim`; kasada tanımlı değilse `depo_yok` |
| `hedefDepo` | tam sayı > 0 | hayır (yalnız transferde) | transferin hedefi | Mağaza; kaynakla aynıysa atlanır, `bicim`; kasada tanımlı değilse `depo_yok` |
| `kapsam` | `tam`, `bolum` | sayımda evet | tam: şubenin bütün ürünleri; bölüm: seçilen kategoriler | atlanır, `bicim` |
| `kapsamUrunler` | perakende kimliği dizisi | `bolum`'de evet | bölümün bitiş anındaki ürünleri | atlanır, `bicim` |
| `acilis` | boolean | hayır | açılış sayımı: hareket türü `acilis` | `false` |
| `bitti` | ISO an | sayımda evet | "Bitir" anı: sayılmayanların beklenen anı | atlanır, `bicim` |
| `egitim` | boolean | onaylı sayımda evet | kasanın sonucu hesapladığı kip (sonuç bildiriminden) | atlanır, `bicim` |
| `sayilmayanlar` | `degistirme`, `sifirla` | onaylı sayımda evet | onaydaki zorunlu seçim (varsayılan yok) | atlanır, `bicim` |
| `satirlar` | dizi | evet (boş olabilir) | aşağıdaki biçimde | atlanır, `bicim` |
| `sifirla` | dizi | `sayilmayanlar: sifirla` iken evet | `[perakendeId, barkod, sku, beklenen]`: sonuçtaki sayılmayanlar | atlanır, `bicim` |

| Belge | Satır (dizi, konumlar sabit) |
| --- | --- |
| sayım, `kasada` | `[perakendeId, barkod, sku, sayilan, ilkOkutma, sonOkutma]` |
| sayım, `onaylandi` | `[perakendeId, barkod, sku, sayilan, ilkOkutma, fark]`: yalnız onaylanan satırlar |
| mal kabul, çıkış ve transfer, `onaylandi` | `[perakendeId, barkod, sku, adet]`: `adet` > 0, çıkışta kasa eksi yazar; transferde kaynaktan düşer, hedefe ekler |

- `perakendeId`: panelin perakende ürün kimliği (`perakende_urunler.id`; gün yükünde KP-20b'nin `perakendeId`'si, menüde
  KP-22'nin perakende kalemi). Ürüne bağlanmamış okutma (bilinmeyen barkod) kasaya gitmez.
- `barkod`, `sku`: ürünün katalogdaki barkodu ve stok kodu ya da `null`.
- **Eşleme (tek kural):** kasa belge satırını kendi ürününe önce perakende kimliğiyle, bulamazsa barkodla, sonra stok
  koduyla eşler. Böyle eşlenen ürün "kasada karşılığı olan" üründür: sonuçta, uygulamada ve bakiyelerde satırın
  `perakendeId`'siyle yer alır. Kasadan panele kendiliğinden giden listeler (`sayilmayanlar`, özetin `bakiyeler`'i) ise
  yalnız perakende kimliği yazılmış kasa ürünlerini kapsar: kimliği olmayan stoklu ürün yalnız `disarida` sayısına girer,
  "Sıfırla" ona dokunmaz.
- **Birim:** `adet`, `cift`, `takim` ve `paket` birimli ürün tam sayıyla belgeye girer; kesirli birimli ürün (`metre`, `kg`)
  girmez (panel okutmada "Bu ürün adetle sayılmıyor" der) ve `sayilmayanlar`'a da konmaz, sonuçta `disarida` sayısına
  girer. `sayilan` sıfır ya da artı, `fark` ve `beklenen` işaretli tam sayıdır. `ilkOkutma`, `sonOkutma` Unix ms (UTC, panel
  saati).

### Bildirimler (kasa → panel)

Ortak alanlara ek olarak sonuç, durum ve uygulandı `belge` (belgenin `id`'si), `surum` (kasanın işlediği sürüm) ve `egitim`
(kasanın o anki deneme kipi) taşır; özet `egitim` taşır; olaylar `belge` taşır. "Zorunlu alan yok" her yerde 400
`invalid` ve `field` demektir; kasa böyle bir gövde göndermez.

| Uç | Alan | Tür | Anlamı | Yokken |
| --- | --- | --- | --- | --- |
| hepsi | `v` | tam sayı | konuşulan seviye | 400 `invalid` (`field: "v"`) |
| hepsi | `sube` | metin | kasanın şubesi (denetim; sorguda da) | 400 `invalid` (`field: "sube"`); eski kasa bu uçlara gelmediği için `null` geçişi yok |
| hepsi | `kasa` | metin | kasa kimliği | 400 `invalid` |
| olaylar dışı | `anahtar` | metin | kaydın tekrar anahtarı | 400 `invalid` |
| sonuç, durum, uygulandı, olaylar | `belge` | tam sayı > 0 | belgenin `id`'si | 400 `invalid` |
| sonuç, durum, uygulandı | `surum` | tam sayı > 0 | kasanın işlediği sürüm | 400 `invalid` |
| sonuç, durum, uygulandı, özet | `egitim` | boolean | kasanın deneme kipi | 400 `invalid` (gerçek güne karışmasın diye varsayılan yok) |
| `sonuc` | `satirlar` | `[perakendeId, beklenen, fark, hareketGordu]` dizisi | sayılan ve kasada karşılığı olan her ürün; `hareketGordu` 0 ya da 1 | 400 `invalid` (boş dizi olabilir) |
| `sonuc` | `sayilmayanlar` | `[perakendeId, beklenen]` dizisi | kapsamda olup sayılmayan, perakende kimliği yazılmış, birimi kesirli olmayan ve bitiş anında beklenen sıfır olmayan kasa ürünleri | 400 `invalid` (boş dizi olabilir) |
| `sonuc` | `kasadaYok` | perakende kimliği dizisi | kasada karşılığı bulunmayan sayılan ürünler (önce ürün listesine bakılır: "Sıklık") | boş dizi |
| `sonuc` | `disarida` | tam sayı | kapsamda olup sonuca giremeyen stoklu kasa ürünü sayısı (perakende kimliği yok ya da birimi kesirli) | `0` |
| `durum` | `durum` | `bekliyor` | belge kasada bekliyor | 400 `invalid` |
| `durum` | `neden` | `yeniden_hesap`, `egitim_degisti`, `urun_yok`, `onceki_belge`, `seviye`, `bicim` | aşağıdaki tablo | 400 `invalid` |
| `durum` | `sayi` | tam sayı | tutmayan satır sayısı (`yeniden_hesap`), kasada olmayan ürün sayısı (`urun_yok`) ya da bekleyen belge sayısı (`onceki_belge`) | ekranda sayı yazmaz |
| `uygulandi` | `an` | ISO an | uygulama anı, panel saatine çevrilmiş | 400 `invalid` |
| `uygulandi` | `uygulanan` | `[perakendeId, adet]` dizisi | yazılan hareket (işaretli; sıfırlama dahil) | 400 `invalid` (boş dizi olabilir) |
| `uygulandi` | `uygulanmayan` | `[perakendeId, neden]` dizisi | `urun_yok` (yalnız sayımda: kasada karşılığı yok), `hizmet` (kasada hizmet ürünü) ya da yalnız `v` 5 ve üstünde `ortak_kod` (yalnız sayımda: birkaç satır tek kasa ürününe düştü, farkı yazılamadı) | boş dizi |
| `uygulandi` | `bakiyeler` | `[perakendeId, miktar]` dizisi | etkilenen ürünlerin yeni bakiyesi | boş dizi; panel özeti bir sonraki özete dek değiştirmez |
| `uygulandi` | `depoBakiyeleri` | `[depoId, perakendeId, miktar]` dizisi, en çok 24.000 | yalnız `v` 3 ve üstünde: belgenin dokunduğu her depo ve ürün çiftinin yeni bakiyesi, sıfır dahil; Mağaza yazılmaz | `[]` |
| `ozet` | `an` | ISO an | bakiyenin okunduğu an, panel saatine çevrilmiş | 400 `invalid` |
| `ozet` | `neden` | `gun_sonu`, `belge`, `deneme_bitti` | özetin nedeni | 400 `invalid` |
| `ozet` | `gun` | `YYYY-AA-GG` | gün sonunda kapanan iş günü | ekranda gün yazmaz |
| `ozet` | `bakiyeler` | `[perakendeId, miktar]` dizisi | perakende kimliği olan bütün stoklu ürünler, sıfır dahil | 400 `invalid` (`deneme_bitti`'de boş dizi) |
| `ozet` | `depoBakiyeleri` | `[depoId, perakendeId, miktar]` dizisi, en çok 100.000 | yalnız `v` 3 ve üstünde, her özette: perakende kimliği olan ürünlerin sıfırdan farklı bütün depo bakiyeleri (tam liste). `bakiyeler` ürünün bütün yerlerdeki toplamıdır; Mağaza'nınki toplam eksi depolar | panel depo dağılımını "bilinmiyor" sayar; seviye 3'ün altındaki gövdede 400 `invalid` |
| `ozet` | `disarida` | tam sayı | perakende kimliği olmayan stoklu kasa ürünü sayısı | `0` |
| `olaylar` | `gonderim` | ISO an | kasanın saatiyle gönderim anı; her denemede imzadan hemen önce yazılır, kuyruk kaydında saklanmaz | 400 `invalid` |
| `olaylar` | `olaylar` | en çok 200 nesne | `{ id, perakendeId, barkod, adet, geriAlinan, bolum, kisi, zaman }` | 400 `invalid` |

| 200 yanıtı | Alan | Anlamı | Yokken |
| --- | --- | --- | --- |
| hepsi | `ok` | `true` | kasa başarı saymaz, artan beklemeyle yeniden dener |
| hepsi | `simdi` | panelin saati | kasa bu yanıttan saat farkı ölçmez, sonuncuyu kullanır |
| sonuç, durum, uygulandı, özet | `tekrar` | bildirim daha önce yazılmıştı | `false`; kasa için ikisi de başarıdır |
| olaylar | `yazilan`, `yinelenen` | yeni yazılan ve önceden yazılmış olay sayısı | olaylar yine gitmiş sayılır; ekranda sayı yazmaz |

- **Olay:** `id` kasanın ürettiği uuid (olayın tekrar anahtarı; aynı kimlik bir kez yazılır), `perakendeId` tam sayı ya da
  `null`, `barkod` okunan ham kod ya da `null`, `adet` sıfırdan farklı (eksi yalnız geri almada), `geriAlinan` geri alınan
  olayın kimliği ya da `null`, `bolum` en çok 40 karakter ya da `null`, `kisi` kasadaki kişinin görünen adı (en çok 60),
  `zaman` kasanın saatiyle ISO an. Panel olayı `zaman + (alış anı − gonderim)` ile kendi saatine çevirir; cihazı
  `kasa:<kasa kimliği>` yazar, kişi hesabı bağlamaz. `gonderim` kuyrukta beklemeyi saymasın diye her denemede yeniden
  yazılır (gövde her denemede kurulur). Olayda `id`, `adet` ya da `zaman` yoksa 400 `invalid` (`field: "olaylar"`); `perakendeId`
  ve `barkod` ikisi birden yoksa da; `geriAlinan` ve `bolum` yoksa `null`, `kisi` yoksa ekranda "Kasa" yazar.
- **Aynı kasa ürününe düşen satırlar (`sonuc`, `uygulandi`):** birden çok sayım satırı kasada tek ürüne eşlenirse (ör.
  barkodu bir panel ürününün, stok kodu ötekinin olan tek ürün) fark ürün başına bir kez hesaplanır: t* satırların en
  erken ilk okutması, ürünün farkı `Σ sayilan − beklenen(t*)`. Sonuçta perakende kimliği en küçük satır
  `beklenen(t*) − öbürlerinin sayılanı` ve ürünün farkını, öbürleri `beklenen = sayilan`, `fark = 0` taşır; her satırda
  `fark = sayilan − beklenen`. Kasa onaylı belgeyi sonuçtaki bölüşümle yeniden hesaplar ve ürüne tek hareketle yazar.
  `uygulandi`'da `uygulanan` satır başına, `bakiyeler` ürünün bakiyesiyle.
  **Böyle ürünün farkı yazılamıyorsa** (kasa 0.139.1) yalnız onun satırları uygulanmaz (`uygulanmayan`; konuşulan seviye 5'te `ortak_kod`, altında `urun_yok`), sayımın
  kalanı uygulanır; ürünün adedine dokunulmaz, "Sıfırla" da onu sıfırlamaz. Bölüştürülen beklenenin satır satır anlamı
  yoktur, yalnız toplamı doğrudur; panel ise satırları tek tek değiştirir. Dört hâl: bölüm sayımı (`kapsam`
  `bolum`, `kapsamUrunler` boş; "Sayımları topla" da böyle gider: panel deponun toplamını o beklenenden kurar), onaylanan
  farkı sonuçtakinden ayrılan satır (ör. "sayılan adetlerin içinde" yanıtı), onaylı belgede olmayan satır (reddedildi ya da adedi eksiye düştüğü için
  panel çıkardı: kasa ikisini ayıramaz; 0.139.1'den önce yalnız kalan satırın farkı yazılıyordu) ve satırların ilk okutmaları
  arasında ürünün hareket görmesi. Önce bu sayımların çoğu her onayda `yeniden_hesap` ile dönüyordu: yeni sonuç aynı bölüşümü
  verir, panel aynı rakamı yine değiştirir. Satır belgede duruyor ama kodu sonuçtan sonra değiştirildiği için artık bu ürüne
  eşlenmiyorsa sayım bir kez `yeniden_hesap` olur ve yeni eşlemeyle hesaplanır. Defter sonuçtan beri gerçekten değiştiyse (`sayilan − fark` kasanın bugünkü beklenenini tutmuyor)
  `yeniden_hesap` eskisi gibidir. Yapılacak: ürünün panelde ya da kasada yanlış yazılmış kodu düzeltilir, ürün yeniden sayılır.

| Bildirim | Panel ne yapar |
| --- | --- |
| `sonuc` | Belge `kasada` ve sürümü aynıysa satırlar yazılır, belge `incelemede` olur |
| `durum` `yeniden_hesap`, `egitim_degisti` | Sayım `kasada`'ya döner: sürüm artar, kasanın farkı silinir, yetkili yeniden onaylar |
| `durum` `urun_yok`, `depo_yok`, `onceki_belge`, `seviye`, `bicim` | Belgenin durumu ve sürümü değişmez; belgede "Kasa bekliyor" ve nedeni yazar (son gelen durum geçer). Belge listede kalır |
| `uygulandi` | Her zaman yazılır (kasanın defteri değişmiştir): belge `uygulandi` (eğitimde "Eğitimde uygulandı"); bu arada geri çekilmişse de yazılır ve işlem geçmişine "geri çekme geç kaldı" düşer. Yalnız başka kasa kimliği ve başka şube reddedilir |
| `ozet` | Anı panelin saatinden 10 dakikadan çok ileriyse 400 `invalid` (`field: an`): kasanın saati bozuktur, kabul edilse sonraki özetler eski sayılıp özet donardı. Anı saklanandan yeni değilse yok sayılır (`tekrar: true`); `egitim: true` özet gerçek özetin yerine geçmez; `deneme_bitti` ve her `egitim: false` özet deneme özetini siler (kuyrukta `deneme_bitti`'nin yerine gerçek özet geçmiş olabilir) |
| `olaylar` | Belge `sayiliyor` ya da `taslak` iken yazılır; `kasada` ya da `incelemede` iken "geç gelen" diye yazılır, sayım `kasada`'ya döner; onaydan sonra 409 `belge_kapali` |

| Neden | Anlamı |
| --- | --- |
| `yeniden_hesap` | Onaylı sayımda kasanın yeniden hesabı onaylanan farktan ayrıldı (en az bir satırda); hiçbir satır yazılmadı |
| `egitim_degisti` | Sonuç deneme kipinde hesaplandı, kasa şimdi gerçek kullanımda (ya da tersi); hiçbir satır yazılmadı |
| `urun_yok` | Onaylı mal kabul, çıkış ya da transferde en az bir ürünün kasada karşılığı yok (menü henüz inmedi ya da ürün satış dışı); hiçbir satır yazılmadı. Kasa ürün inince yeniden dener; ürün inmeyecekse yetkili belgeyi geri çeker ve o satır olmadan yeni belge açar |
| `depo_yok` | Belgedeki iç depo kasada tanımlı değil (liste yanıtındaki `depolar`'da yoktu); hiçbir satır yazılmadı. Kasa listeyi yeniden çekince dener |
| `onceki_belge` | Sayım, `urun_yok` ya da `depo_yok` ile bekleyen bir mal kabul, çıkış ya da transferin ardından gelir; o belge uygulanana ya da geri çekilene dek sayımın sonucu hesaplanmaz ve onaylı sayım uygulanmaz |
| `seviye` | Belgenin türü ya da bir alanın değeri bu kasa sürümünde yok |
| `bicim` | Belge okunamadı (zorunlu alan yok ya da biçim bozuk) |

### Kasadan depo transferi

Satışta Mağaza'nın stoğu yetmeyince, yetkili onayıyla kasa malı iç depodan Mağaza'ya kendi defterinde taşır (tek işlem, internetsiz
de) ve olanı bildirir. Panel onu `uygulandi` durumunda bir `transfer` belgesi olarak yazar; belge kasaya uygulanmak üzere geri gitmez.

| Alan | Tür | Anlam |
| --- | --- | --- |
| `v`, `sube`, `kasa`, `egitim`, `an` | öbür bildirimlerdeki gibi | `an`: taşımanın anı, panel saatine çevrilmiş. Deneme diye yazılmış transfer aynı `islem` ve `egitim: false` ile gelirse gerçek olur |
| `islem` | UUID | tekrar ölçüsü: aynı `islem` ikinci belge açmaz, `tekrar: true` ve ilk belgenin numarası döner |
| `depo` | tam sayı | malın çıktığı iç depo; hedef her zaman Mağaza'dır |
| `onaylayan`, `isteyen` | metin (1–60) | onaylayan yetkilinin ve satışı yapanın görünen adı; `isteyen` yoksa onaylayan kendisidir |
| `satirlar` | `[perakendeId, adet][]` | en çok 200, adet 1 ve üstü, ürün bir kez |
| `bakiyeler`, `depoBakiyeleri` | `uygulandi`'daki gibi | ürünlerin yeni toplamı ve depodaki yeni miktarı |

Yanıtın `belge` ve `surum`'uyla kasa hareketlerini o belgeye bağlar: belge bundan sonra panelden gelmiş bir transferle aynıdır
(arşiv, geri getirme, denemenin devri). Yanıt gelene dek bildirim aynı gövdeyle yinelenir. Başka şubenin deposu 400 `depo`, ürünü
400 `satirlar`. Seviye değişmez: uç yeni, öbür uçların gövdesi aynıdır; kafe kasası bu uca hiç gitmez.

### Hata kodları

| Kod | HTTP | Anlamı | Kasa ne yapar |
| --- | --- | --- | --- |
| `not_configured` | 503 | panelde kasa anahtarı tanımlı değil | saatte bir yeniden dener; kuyruktaki bildirimler panel dönünce hemen (§4.2a) |
| `unauthorized` | 401 | imza tutmadı ya da anahtar hiçbir şubenin değil | saatte bir yeniden dener; kuyruktaki bildirimler panel dönünce hemen (§4.2a) |
| `wrong_branch` | 409 `{ sube, expected }` | sorgudaki ya da gövdedeki şube anahtarınki değil | saatte bir; şube ya da anahtar değişince hemen |
| `perakende_degil` | 409 | şube perakende değil ya da `stok` kapalı | saatte bir; bağlantı yanıtında `stok` yeniden gelince hemen |
| `belge_yok` | 404 | belge bu şubede yok | kaydı düşürür |
| `belge_degisti` | 409 `{ durum, surum }` | belgenin sürümü ya da durumu değişti (iptal, geri çekme, saymaya devam, geç gelen okutma) | kaydı düşürür; yeni işaretle yeniden çeker |
| `baska_kasa` | 409 | belge başka kasa kimliğinin | kaydı düşürür; denetim kaydına uyarı |
| `belge_kapali` | 409 | belge okutmaya kapalı (onaylandı, uygulandı, iptal) | olayları düşürür; ekranda "yazılmadı (N)" |
| `invalid` | 400 `{ field }` | biçim; `field` ilk sorunlu alan (`v` dahil) | kalıcı: kayıt bekler, denetim kaydı |
| `too_large` | 413 | sınır aşıldı | kalıcı: kayıt bekler, denetim kaydı |
| `rate_limited` | 429 ve `Retry-After` | çok istek | `Retry-After` kadar bekler |
| `server_error` | 500 | panelde beklenmeyen hata | artan bekleme (30 sn … 30 dk) |
| (gövdesiz) | 404 | uç yok: eski panel | saatte bir yeniden dener |

### Saat ve sıra

- Panelin bütün anları UTC'dir: tekil anlar ISO 8601 (milisaniyeli, `Z` ile), satır dizilerindeki anlar Unix ms.
- Kasa saat farkını her 200 yanıtının `simdi`'sinden ölçer: `fark = simdi − (istek anı + yanıt anı) / 2`; panel anı −
  fark = kasa anı. İmzanın zaman penceresi (±300 sn) farkı zaten beş dakikanın altında tutar. `Date` başlığı saniyeliktir,
  belgenin anları onunla çevrilmez.
- **Kasanın saati değişirse** (kasa 0.139.1): belgenin ve satışın sayımdan önce mi sonra mı olduğunu kasanın o anki saati değil
  hareketin defterdeki sırası belirler. Kasa ölçümleri dönem dönem saklar (`stok.belgeler` `saatler`: fark ve yanılma payı; dönemin
  ilk ve son ölçümünde defterin sonu, yani son numara ve o sıradaki son belgenin uygulandığı an, ve panelin saati; en yeni 200
  dönem). Payların üstünde 1 sn'ye kadar oynama yeni dönem açmaz, dönemin farkını yalnız daha kesin bir ölçüm düzeltir: ölçümdeki
  oynama t* yakınındaki satışı farka sokmaz. Satışın anı numarasının, belgenin hareketleri ve kendi anları belgenin yerinin (`sira`, eşitse `applied_at`) düştüğü dönemin farkıyla
  çevrilir (`panelAnina`, server/services/stok-belge-hesap.ts). Belge, farkın ölçüldüğü listeyle gelip hemen yazıldığından iki
  dönemin arasına düşerse öncekindedir.
  - İki ölçümün arasında yapılmış satışta saatin tam ne zaman değiştiği bilinmez: yeni fark, onunla an iki ölçümün arasına
    düşmüyorsa eskisi; satış iki ölçümün arasında tutulur. Ara kısa kalsın diye kasa farkı listelerden başka on
    dakikalık bağlantı sorusunun yanıtından da ölçer (`Date` başlığı, `stokSaatiOlc`; yalnız belge alan mağaza kasasında, yeni
    istek yok). Saat bu aradan uzun bir süre değiştiyse satışın yeri kesindir; daha az değiştiyse aranın içindeki yeri, iki
    ölçümün arasında değiştirilip geri getirildiyse anı yanlış kalabilir (ölçüm bunu görmez).
  - Dönemleri yazmayan sürüm (0.139.0 ve öncesi; ona dönülüp yeniden ilerlenince de) yalnız son `saatFarki`'yı bırakır.
    `saatlerFarki` dönemlerin bildiği son `saatFarki`'dır: ikisi ayrıysa bilinen son ölçümden sonrası `saatFarki` ile sayılır
    (`donemsizOlcum`). Geçişten sonraki ilk ölçüm başka bir fark bulursa eski dönem o sürümün son listesinde (`sonBasari`) biter,
    sonrası iki ölçümün arasıdır (`donemsizSon`): uygulanmış belgeler ve onlardan önceki satışlar o listeden öncedir. Saat geri
    alındıysa listeden az önce yapılmış satış sonraya da düşebilir; o satış önceki sürümdeki gibi yeni farkla çevrilir.
  - Panelden geri getirilen belge (§4k) defterde başka bir dönemin arasına girebilir: etkin anları girdiği yerin farkıyla kasa
    saatine çevrilip yazılır (`kasaYerleri`), hesap onları aynı farkla geri çevirir. Belge arşivinin yanıtı da ölçülür. Komşu
    belgeler dönemlerin bilmediği eski bir saatle yazılmışsa (0.139.0 ve öncesi) belge onlar kadar kayar, aralarındaki sıra kalır.
  - Yalnız sıraya bakılmaz: sayımdan önce onaylanıp kasaya sonra ulaşan mal kabul, numarası büyük olsa da sayımdan öncedir.
  - Sayımların sonraki yeniden hesabı (§4k) anları aynı dönemlerle karşılaştırır. Çevrilen an deftere yazılmaz.
- **İlk okutma anı** (t*): ürünün belgedeki geri alınmamış en eski olayının panel saatindeki anı. Geri alınan olay ve onu
  geri alan olay t*'a girmez: yanlışlıkla okutulup hemen geri alınan ürünün t*'ı asıl sayıldığı andır. Telefonun
  kuyruğundan gelen olayda cihazın saati ve ölçtüğü fark, kasadan gelende `zaman + (alış anı − gonderim)`, dosyadan
  yüklenende dosyadaki sayım zamanı. Telefondan ya da kasadan gelen olayın anı belgenin açılışından
  önceye düşmez (açılışa çekilir, cihazın saati ayrıca saklanır); dosyadan yüklenen sayım bu alt sınıra bağlı değildir. Elle adet
  düzeltmesi "geri al + yeni olay"dır; t* o ürünün kalan en eski olayıdır.
  `ilkOkutma` bu t*'dır, `sonOkutma` geri alınmamış en yeni olay.
- **Etkin an:** mal kabul ve çıkışta `onaylandi`, sayım satırında t*, sıfırlamada `bitti`; kasa saatine çevrilir, yazıldığı
  andan sonra olamaz (kasada `stock_moves.effective_at`; satış hareketinde boş).
- **Beklenen(t):** ürünün etkin anı (yoksa yazıldığı an) t ya da öncesi olan hareketlerinin toplamı. Sayımda fark =
  `sayilan − beklenen(t*)`: t*'dan sonraki satış, iade, mal kabul ve çıkış farka girmez.
- **Hareket gördü:** t* ± 2 dakikada ya da ilk ve son okutma arasında etkin anı olan hareket varsa 1.
- **Sıra:** kasa aynı listede önce onaylı mal kabul ve çıkışları (onay anına göre), sonra sayımları işler. Bekleyen mal
  kabul sayım sonucundan önce deftere girer; sayım sırasında tamamlanıp sonra uygulanan mal iki kez sayılmaz.
- **Sayılmayanları sıfırla** bitiş anındaki beklenene göre yazar: hareket `−beklenen(bitti)` (beklenen eksiyse artı).
  Bitişten sonraki mal kabul ve satış korunur.
- **Aynı belge iki kez uygulanmaz:** kasa `stock_docs_applied`'ı belge kimliğiyle tutar (birincil anahtar); uygulanan sürüm
  `isaret` sütunundadır. Uygulanmış belge yeniden gelirse yazılmaz; bildirimi gitmemişse yeniden kuyruğa girer.
- **Yarım uygulama da kilit de yoktur:** onaylı sayımda yeniden hesap tek satırda bile tutmazsa hiçbir satır yazılmaz
  (`yeniden_hesap`). Sayımda kasada karşılığı olmayan satır belgeyi bekletmez (sayımın sonucunda `kasadaYok` olarak
  onaydan önce görünmüştür): "uygulanmadı" diye bildirilir, kalanı uygulanır. **Mal kabul ve çıkışta** kasada karşılığı
  olmayan satır varsa belge hiç uygulanmaz, `durum` `urun_yok` ile bekler: ürün kasaya sonra inse de o adet kaybolmaz.
  Kasa, bekleyen `urun_yok` belgesi varken panel menüsünü uygulayınca ve gün açılınca listeyi birer kez yeniden çeker.
  Ürün inmeyecekse (satış dışı ürün kasaya gitmez) yetkili belgeyi geri çeker ve o satır olmadan yeni belge açar.
  Sıra kuralı bozulmasın diye böyle bir belge beklerken kasa sayımın sonucunu hesaplamaz ve onaylı sayımı uygulamaz
  (`durum` `onceki_belge`): sonradan uygulanan mal kabul, onu zaten saymış sayımın üstüne ikinci kez eklenmez. Hizmet
  ürünlü satır her belgede "uygulanmadı" (`hizmet`) diye bildirilir, kalanı uygulanır: hizmetin stoğu yoktur.
- **Geri çekme:** onaylı ama uygulanmamış belgeyi yetkili panelde nedenle geri çeker; belge listeden çıkar, işaret değişir.
  Kasa henüz uygulamadıysa hiçbir şey yazmaz; bekleyen bildirimi `belge_degisti` ile düşer. Kasa geri çekmeden önce
  uyguladıysa (bildirimi yoldaysa) uygulama geçerlidir: panel `uygulandi`'yı kabul eder; düzeltme yeni sayım ya da çıkış
  belgesiyle yapılır.

### Eğitim (deneme kipi)

- Kasa deneme kipindeyken de belgeyi çeker, hesaplar ve uygular; bildirimler ve özet `egitim: true` taşır. Panel bunları
  ayrı gösterir: belge "Eğitimde uygulandı", deneme özeti gerçek stok sayılmaz. Onay penceresi sonucu `egitim: true` olan
  sayımda, kasa seviye 4 konuşuyorsa sayımın deneme bitince kalacağını, yalnız deneme satışlarının silineceğini söyler;
  altındaysa "Kasa eğitim kipinde: bu sayım gerçek stoğa uygulanmaz" der ve kasa hâlâ denemedeyken denemeyi bitirmeden
  beklemeyi de söyler (panelin `docs/MAGAZA-STOK.md`'si › Deneme sürerken uyarı).
- Onaylı sayımın `egitim`'i kasanın şimdiki kipinden farklıysa kasa uygulamaz (`egitim_degisti`): deneme bitince silinen
  defterle hesaplanmış fark gerçek deftere yazılmaz.
- Seviye 4 konuşan kasada "Denemeyi bitir" stoğu devreder (aşağıda): yalnız deneme satışları silinir, `gecis`'in andığı belge
  panelde "Uygulandı" olur. Aşağıdaki iki madde seviye 4'ün altındaki kasanın ve kasadaki temiz başlangıcın kuralıdır.
- "Denemeyi bitir" kasanın stok tablolarını boşaltır (`stock_docs_applied` ve depo bakiyeleri dahil; depo listesi kalır) ve `neden: deneme_bitti` özetini
  gönderir; panel deneme özetini siler (o özet kuyrukta gerçek özetle değiştirildiyse gerçek özet de siler). Eğitimde uygulanmış belge panelde öyle kalır, kasaya yeniden gitmez. Açılış sayımı
  gerçek kullanıma geçtikten sonra yapılır.

### Denemenin devri (seviye 4)

Deneme bitince yalnız deneme satışları silinir; denemede yapılan sayım, mal kabul, çıkış ve depo transferi kasada ve panelde
gerçek stok olarak kalır. İki uç bunun içindir ve **yalnız `v` 4 ile** konuşur; öbür uçlar 4'ü de kabul eder ve seviye
3'teki gibi yanıtlar. Bağlantı yanıtındaki `stok.v` 4 değilken kasa bu uçlara gitmez, yukarıdaki "Denemeyi bitir" kuralı
geçerlidir. İmza, şube, kasa
kimliği, hız sınırı (öbür bildirimlerle ortak, dakikada 30), hata kodları ve bilinmeyen alan kuralı öbür uçlarınkidir.

**`uygulananlar` (yalnız okur).** Bu kasanın uyguladığı belgeler, uygulama anına (eşitse kimliğe) göre. `belge=1,2,…` (en çok
100 kimlik) verilirse yalnız onlar, kimliğe göre: uygulanmışların yanında `onaylandi` ve `geri_cekildi` olanlar da, kasa kimliği
bu kasanınki ya da boşsa. Olmayan, başka şubenin ve başka kasanın belgesi yanıtta yoktur, hata değildir. Sayfa en çok 200 belge
ve 1 MB'dır, en az bir belge taşır; devamı varsa `devam` (sonraki isteğin sorgusuna aynen). Belge, listedeki onaylı belgenin
biçimindedir (seviye 3 alanları dahil); farkları:

| Alan | Değer |
| --- | --- |
| `durum` | belgenin bugünkü durumu: `uygulandi`, `onaylandi`, `geri_cekildi` |
| `egitim` | boolean, her türde: belge deneme stoğunda mı (gerçek olunca `false`) |
| `uygulandi` | ISO an; yalnız `durum` `uygulandi` iken |
| `reddedilen` | yalnız sayımda: yetkilinin onaylamadığı satırlar, `[perakendeId, barkod, sku, sayilan]` dizisi |
| `uygulanmayan` | `[perakendeId, neden]` dizisi (`urun_yok`, `hizmet`, `ortak_kod`): kasanın yazmadığı satırlar; sayılmış ama kasada karşılığı olmayan ürün de `urun_yok` ile |

**`gecis`.** Ortak alanlara (`v`, `sube`, `kasa`, `anahtar`) ek olarak, hepsi zorunlu:

| Alan | Değer | Bozuksa |
| --- | --- | --- |
| `an` | ISO an, panel saatiyle: denemenin bittiği, günün silindiği ya da geri getirmenin yapıldığı an. Bölünmüş mesajın her parçasında aynı | 400 `an`; panelin saatinden 10 dakikadan çok ileriyse de |
| `neden` | `deneme_bitti`, `gun_silindi`, `geri_yukle` | 400 `neden` |
| `belgeler` | `[belge, uygulama anı, [[perakendeId, uygulanmama nedeni]]]` dizisi: gerçek stok olan belgeler. Üçüncü değer yalnız belgenin `uygulandi` bildirimi panele ulaşmadıysa doludur, yoksa boş dizi | 400 `belgeler`; `gun_silindi`'de dolu dizi de |
| `duzeltmeler` | `[belge, perakendeId, beklenen, fark]` dizisi: sayım satırının yeni değerleri (artış değil, değerin kendisi). Ayrıntısı bilinmeyen sayım düzeltme taşımaz | 400 `duzeltmeler`; şubenin kataloğunda olmayan ürün ve sayım olmayan belge de |

- **Sınırlar:** en çok 500 belge, 20.000 düzeltme, 1 MB; aşan 413. Fazlası parçalara bölünür: her parça kendi `anahtar`'ıyla,
  hepsi aynı `an` ile. `uygulandi`'sı ulaşmamış belgeler ve düzeltmeleri ilk parçaya konur: 4. madde onları kasaya hiç
  döndürmez. Parçalar başka sırada gelse de sonuç aynıdır.
- **Panel tek işlemde yapar;** 400 alan mesajdan hiçbir şey yazılmaz:
  1. Mesajın andığı belgelerin hepsi bu `anahtar`'ı zaten saklıyorsa `tekrar: true`; hiçbir şey yazılmaz.
  2. Bu şubede olmayan ya da uygulanmış sayılamayan belge (iptal edilmiş, yeniden sayılan, onaylanmamış) `yok`'ta, başka
     kasanınki `baskaKasa`'da kimliğiyle döner; ikisi de gerçek olmaz, düzeltilmez, kasaya bağlanmaz, gerisi işlenir. Belgeyi
     `belgeler` ya da yalnız `duzeltmeler` ansın, kural aynıdır. Boş kasa kimliği `uygulandi`'daki gibi alınır.
  3. `belgeler`'deki belge gerçek olur (`egitim: false`) ve devrin anını saklar. Onaylı ya da geri çekilmişse uygulanmış
     da olur. Gerçek belge bir daha gerçek olmaz ve denemeye dönmez: geç gelen `uygulandi` `tekrar` alır. Düzeltmeler
     yazılır; satırı olmayan ürün sayılmamış satır olarak açılır. Bir ürünün düzeltmesi yalnız anı **daha yeni** bir mesajın
     düzelttiği aynı üründe atlanır: mesajlar ters sırada ya da parça parça gelse de hiçbir düzeltme kaybolmaz. Mağaza'nın
     uygulanmış gerçek açılış sayımlarından en eskisi açılış kalır, sonrakiler düz sayım olur.
  4. Yalnız `deneme_bitti`'de: bu kasanın (ya da kasa kimliği boş), denemede hesaplanmış, henüz uygulanmamış sayımları yeni
     sürümle `kasada`'ya döner; kasa farkı yeniden hesaplar, yetkili yeniden onaylar. Bu mesajın ya da önceki bir mesajın
     uygulanmış diye andığı sayım dönmez: kasa yalnız uyguladığı sayımı listeler ve düzeltir. Onaylıyken dönen sayımı sonraki
     bir mesaj anarsa panel önceki onayını ve satırlarını geri alır, sonra 3. madde işler. Araya giren geç okutma ve barkod
     eşleşmesi bunu değiştirmez: okutma belgede kalır, uygulanmış sayıma katılmaz, işlem geçmişi bunu yazar. Sayımı bu arada
     panelde bir kişi yeniden açtıysa, bitirdiyse, iptal ettiyse ya da onayladıysa yeni durumu geçerlidir (2. madde).
- **`gun_silindi`** yalnız düzeltir: `belgeler` boştur, hiçbir belge gerçek olmaz.
- Bakiyeler bu mesajda gitmez; `ozet`, `neden: belge` ile gider.
- Ortak örnek iki depoda da `tests/fixtures/stok-belgesi-panel.json`: `uygulananlar` ve `gecis`.

### Sürüm uyumu

- Sözleşme seviyesi bugün 5'tir. Pazarlık iki yönlüdür: kasa kendi seviyesini bağlantı sorusunda (`stok`), panel kendi
  en yüksek seviyesini yanıtta (`stok.v`) söyler. Kasa listede ve her gövdede ikisinin küçüğüyle (`v`) konuşur; panel o
  seviyede yanıtlar. Bilmediği seviyeye panel 400 `invalid` (`field: "v"`) döner; bu, kasa panelden yüksek seviyede
  konuşmadıkça olmaz. Panel → kasa yanıtına yeni alan seviye artırmadan eklenebilir (kasa yok sayar); kasa → panel
  gövdesine yeni alan ve anlamı değişen alan seviyeyi artırır. Seviye ya da kasanın derlemesi değişince kasa son işlediği
  işareti unutur ve listeyi bir kez çeker: eski sürümün `seviye` ya da `bicim` ile beklettiği belge güncellemeden sonra
  işaret değişmeden de işlenir.
- **Seviye 2: çıkış nedeni `numune`** (S-14). Kasa → panel gövdeleri seviye 1'dekiyle aynıdır; yalnız listedeki çıkışın
  `neden`'ine `numune` eklenir. Panel `numune`'u çıkış açarken yalnız kasanın son bağlantı sorusundaki seviyesi 2 ve
  üstüyken sunar ve kabul eder. Konuşulan seviyesi 1 olan listede (`v=1`) `numune` nedenli çıkış verilmez (belgeye kasa
  kimliği de yazılmaz): seviye 1 kasası onu `seviye` ile bekletirdi. Kasa seviye 2'yi bilen sürüme geçince konuşulan seviye
  değişir, kasa listeyi bir kez çeker ve belgeyi alır. Seviye 2'yi bilen kasa `numune` çıkışını öbür çıkışlar gibi uygular
  (hareket türü `cikis`).
- **Seviye 3: depolar ve depo transferi.** Mağazanın satış alanından ("Mağaza") ayrı izlenen iç depolar panelde açılır;
  kasa onları liste yanıtındaki `depolar`'dan öğrenir. Belgeye `depo` (mal kabulde giriş yeri, çıkışta çıkış yeri, sayımda
  sayılan yer, transferde kaynak) ve transferde `hedefDepo` eklenir; alan yoksa yer Mağaza'dır. Yeni tür `transfer` onaylı
  gelir ve tek işlemde uygulanır: satır başına kaynaktan eksi, hedefe artı iki hareket (tür `transfer`), ürünün toplamı
  değişmez, kaynakta yeterli stok aranmaz. Sayım yalnız kendi yerini sayar: beklenen miktar, hareket gördü işareti ve
  "Sıfırla" o yerin hareketlerinden hesaplanır; depo yokken sonuç seviye 2'dekiyle aynıdır. Satış, iade ve iptal her
  zaman Mağaza'dadır. Kasa → panel: `uygulandi` ve `ozet` gövdesine `depoBakiyeleri`, bekleme nedenlerine `depo_yok`
  eklenir; bunlar yalnız konuşulan seviye 3 ve üstünde gider. Panel yer seçimini ve transferi yalnız kasanın son bağlantı
  sorusundaki seviyesi 3 ve üstüyken sunar ve kabul eder; konuşulan seviyesi 3'ün altındaki listede `depolar`, transfer
  ve depolu belge verilmez (belgeye kasa kimliği de yazılmaz). İşaret değişmez: depo listesi belge çekimlerinde ve
  Yönetim › Stok açılınca tazelenir.
- **Seviye 4: denemenin devri.** `uygulananlar` ve `gecis` uçlarını açar (yukarıda); liste ve öbür gövdeler seviye 3'teki
  gibidir, seviye 1–3 konuşan kasa aynı yanıtları alır. Panel 4 numaralı gövdeyi duyurduğu seviyeden bağımsız kabul eder:
  duyuru 3'e indirilirse kasa seviye 3 konuşur, `gecis`'i 4 yeniden duyurulana kadar bekletir; yolda olan bildirimler yazılır.
- **Seviye 5: uygulanmama nedeni `ortak_kod`.** Kodu iki panel ürününde olan kasa ürününün sayımda yazılamayan satırları
  (yukarıda "Aynı kasa ürününe düşen satırlar") `uygulandi`'nın `uygulanmayan`'ında `urun_yok` yerine `ortak_kod` ile gider;
  konuşulan seviye 5'in altındayken eskisi gibi `urun_yok`. Liste ve öbür gövdeler seviye 4'teki gibidir; `uygulananlar` ve
  `gecis` 4 ile konuşulmayı sürdürür, `gecis` ulaşmamış `uygulandi`'nın satırlarını kendi nedenleriyle taşır. Panel nedeni her
  seviyede kabul eder.
- Panel kasanın seviyesini son bağlantı sorusundan bilir. Perakende şubede `stok` hiç gelmediyse belge ve Stok ekranı
  "Kasanın sürümü stok belgesini desteklemiyor; kasa güncellenince kendiliğinden alır", `0` geldiyse "Kasada stok kapalı
  (şube profili kasaya henüz ulaşmadı)" der. Belge yine açılır, biter ve onaylanır; kasa destekleyince çeker. Kasada stok
  sonradan kapanırsa ayrı bildirim gitmez: panel bunu bir sonraki sorudaki `stok=0`'dan görür.
- Stok belgesini uygulayan kasa sürümü (KP-16b) profil seviyesini bir artırır: profili varsayılan olmayan kasa onu
  bilmeyen derlemeye inmez, dönmez, Merkez'den almaz. Kafe kasasında bu denetim hiçbir şeyi engellemez.

### Sıklık

- **Kısa stok sorusu:** aralığı panel söyler (3, 15, 60 sn); kasa bir şey sürmüyorken ve gün kapalıyken sormaz.
- **Belge listesi:** kendi zamanlayıcısı yok. Bağlantı yanıtındaki ya da kısa sorunun yanıtındaki `stok.isaret` kasanın son işlediğinden farklıysa işaret
  başına bir kez; yanıtta `devam` varsa aynı turda sonraki sayfa (sayfa başına bir) ve işaret ancak son sayfa işlenince
  "işlendi" sayılır. Ayrıca kasanın derlemesi ya da konuşulan seviye değişince bir kez; `urun_yok` ya da `depo_yok` ile bekleyen belge
  varken panel menüsü uygulanınca ve gün açılınca birer kez (o sırada süren tur varsa bitince; kasa arada kapansa da açılınca).
  Biten sayımın sonucu hesaplanmadan önce, sayılan bir ürün kasada yoksa ve menü işareti uygulanandan farklıysa ürün listesi
  bir kez çekilir (§4e; süren çekim beklenir); alınamazsa ya da ürün yine yoksa sonuç `kasadaYok` ile yazılır, liste için
  bekletilmez. Başarısızlıkta (bu yeniden denemede de) aynı işaret için 2 dk, 10 dk, sonra bağlantı sorusu başına bir (10 dk); 401, gövdesiz 404, 409 ve 503 saatte bir; 429 `Retry-After` kadar. Elle: Yönetim ›
  Stok açılınca (en sık 60 sn; saatlik beklemeye ve `Retry-After`'a uyar) ve "Panelden belgeleri al" ile (en sık 30 sn;
  saatlik beklemeyi aşar, çünkü anahtar ya da şube düzeltilmiş olabilir; `Retry-After`'ı aşmaz). Gün kapalıyken de (gece
  sayımı).
- **Ürün listesi (elle):** "Panelden belgeleri al"dan sonra `urun_yok` ile bekleyen belge kaldıysa, bir de o belgenin
  satırındaki "Ürünleri yenile" ile. Yalnız bu iki basışta (kullanıcı işlemi, gün kapalıyken de); ekranın açılışı, dakikalık iş,
  bağlantı sorusu ve günün açılışı bunun için istek yapmaz. Yol "Menüyü yenile"nindir (§2.2): kişiler arası 30 sn'nin
  yanında panelin menü ucuna en sık 60 sn ve onun `Retry-After`'ı da geçerlidir; süre dolmadıysa istek gitmez, ekran kalan
  süreyi yazar. `urun_yok` ile bekleyen belge yoksa menü istenmez.
- **Sonuç, durum ve uygulandı** yalnız çekilen belgenin işinden doğar; giden kutusundan gider, internet yokken denenmez.
- **Özet:** gün kapanınca, belge uygulamasından sonra (aynı turda bir) ve deneme bitince birer kez; kuyrukta tek bekleyen
  (yenisi eskisinin yerine). Panel son 24 saatte bağlantı yanıtında `stok` göndermediyse özet gitmez, bekler.
- **Okutma olayları (KP-55):** kullanıcı işlemi; 20 olayda ya da 2 sn'de bir toplu, giden kutusundan. Ayrı sınırla
  sayılır (kasa kimliği başına dakikada 60), belge listesinin ve bildirimlerin payını yemez.
- **Kasadan depo transferi:** satışta yetkilinin onayladığı her taşıma için bir bildirim; giden kutusundan, zamanlayıcısı yok. Uç panelde
  yokken (404), 401, 409 ve 503'te saatte bir, 429'da `Retry-After`, öbür hatada bildirimlerin artan beklemesiyle. Satıştaki stok uyarısı kasa
  içidir, istek atmaz.
- Kafe kasasında, profil perakende değilken, `stok` kapalıyken, panel bağlantısı ya da şube yokken yeni istek doğmaz (stok
  sonradan kapanırsa kuyrukta kalan bildirimler gider). Site bağlantısı (`LAFFOGATO_URL`) gerekmez; stok belgesi siteye
  gitmez.

### Yokken

- **Kafe şubesi (Tuzla, Marina):** kasanın sorusu ve panelin yanıtı bayt bayt aynı; kasa bu uçlara hiç gitmez; panel stok
  belgesi tablolarını okumaz.
- **Eski kasa** (perakende şubede KP-16b'den önceki sürüm): sorguda `stok` yok, yanıttaki `stok`'u okumaz. Belgeler panelde
  bekler; panel "Kasanın sürümü stok belgesini desteklemiyor" der.
- **Kısa stok sorusu yokken** (eski kasa sormaz, eski panel 404 der): belge ve onay kasaya en geç 10 dakikada, bağlantı sorusuyla
  iner.
- **Eski panel:** yanıtta `stok` yok; kasa belge çekmez, özeti kuyrukta tek kayıt olarak bekletir. Uç yoksa (gövdesiz
  404) saatte bir yeniden dener.
- **Panel bağlantısı ya da şube yok, profil perakende değil, `stok` kapalı:** kasada yeni istek doğmaz.

### Kasada (KP-16b)

- **Kasadan depo transferi (kasa 0.149.0):** `server/services/kasa-transfer.ts`, göndericisi `server/sync/stok-transfer.ts`. Ürün satışa girince ya da
  adedi artınca satış ekranı `GET /api/orders/:id/stok-uyarisi?urun=`'u sorar (kasa içi): satıştaki adet Mağaza'nın defterini aşıyorsa eksik adet ve
  ürünün bulunduğu etkin depolar. Depoda da yoksa yalnız uyarı; varsa `DepodanPenceresi` sorar. `POST /api/orders/:id/depodan-aktar` `stok.yonet`
  ister (`approval_required`, yetkili PIN'i), adet deponun miktarını aşarsa `409 depo_yetmiyor`. Tek işlemde iki `transfer` hareketi (`ref`
  `kasa:<islem>`), denetim satırı (`stok.kasa_transfer`, onaylayan ve satış) ve giden kutusu kaydı (`lafmaliyet-stok-transfer`, tekrar ölçüsü `islem`). Panelin
  numarası gelince hareketler o belgeye bağlanır ve `stock_docs_applied`'a yazılır. Bildirim yoldayken panelin arşivindeki transferler "kasada yok"
  sayılmaz. Deneme stok korunarak biterse bekleyen kaydın `egitim`'i kalkar. Uyarı satışı hiçbir durumda durdurmaz; stoğu kapalı, iç deposu olmayan
  kasada uyarı yoktur, kafe kasasında iki uç da `403 profil_kapali`. Testler `tests/kasa-transfer.test.ts`.
- **Kasa kimliği:** `kasaKimligi()` (`server/sync/acilis-kasa.ts`; Merkez kurulum kimliği, yoksa bir kez üretilip
  `sync_state` `kasa.kimlik`'te tutulan, §4d). İlk belge çekiminde değer `sync_state` `stok.kasa`'ya yazılır ve sonra hep o
  gönderilir: Merkez kimliği sonradan oluşsa ya da yeniden üretilse de belgenin sahibi değişmez. "Denemeyi bitir" bu kaydı
  silmez.
- **Durum:** `sync_state` `stok.belgeler` (son işlenen işaret, son deneme ve hatası, son saat farkı, saatin
  dönemleri, sonucu hesaplanan belgelerin aynı kasa ürününe düşen satır grupları, panelin bildirdiği seviye, işaretin işlendiği derleme, `urun_yok` ya da `depo_yok` ile bekleyen belge var mı (alanın adı `urunYok`),
  panelin `stok` alanını en son gönderdiği an). Bağlantı sorusu yalnız haber verir (`menu` ve `modpos` gibi istek atmaz); çekimi zamanlayıcının
  turu yapar.
- **Kısa stok sorusu (kasa 0.148.0):** `server/sync/stok-sinyali.ts`, saniyelik tik; durumu (sıradaki an, hata sayısı, son `suren`) yalnız bellekte,
  açılıştan 10 sn sonra ilk soru. Yanıt `stokHaber`'e verilir (aynı işaret dakikada birden sık yazılmaz) ve `sinyal` turu başlar: aynı anda tek tur,
  listenin bekleme kuralları (2 dk, 10 dk, saatlik, `Retry-After`) yeni işarette de geçerli, üçüncü ağ hatasından sonrası bağlantı sorusunun; bağlantı
  sorusunun son işlerini (belge günlüğü, arşiv, devir) başlatmaz. Sayımın sonucu ve
  `uygulandi` turun sonunda hemen gider, zamanlayıcı beklemez. Kısa soru menünün işaretini taşımaz: bu turda biten sayımın bir ürünü kasada yoksa
  sonuç hesaplanmadan önce bağlantı sorusu bir kez sorulur, menü işareti değiştiyse ürün listesi çekilir (panelde az önce açılan ürün `kasadaYok`
  olmasın).
- **Eşleme:** "Belge listesi"ndeki tek kural: perakende kimliği, yoksa barkod (`barkodYaz`), yoksa stok kodu
  (`urunKoduYaz`); eşlenen ürün satırın `perakendeId`'siyle bildirilir. Perakende kimliği (KP-22b, 16 Aralık 2026) panelden
  gelen mağaza ürününün `extId`'sinden okunur (`r184` → 184; shared/urun-kaynagi.ts `urunPerakendeKimligi`, gün yükünün
  `lines[].perakendeId`'siyle aynı kural); kasada açılan ürünün ve kafe kaleminin kimliği yoktur. Kendiliğinden giden
  listelerde (`sayilmayanlar`, özet) perakende kimliği olmayan ürün yalnız `disarida` sayısına girer. Birim
  `SATIS_BIRIMLERI`'nden okunur: `metre` ve `kg` kesirli sayılır.
- **Tek işlem:** hareketler (`mal_kabul` artı, `cikis` eksi, `sayim` işaretli, açılış sayımında `acilis`, transferde satır
  başına iki `transfer`; `ref` belge kimliği, `effective_at` etkin an, `location_id` belgenin yeri, `user_id` boş), bakiyeler
  (depoda deponun bakiyesi de), `stock_docs_applied` satırı (`panel_doc_id` = `id`, `kind` =
  `tur`, `isaret` = `surum`, `applied_at`, `egitim`, `sira`, sayımda `detail`; §4k), denetim kaydı (`stok.sayim_uygula`, `stok.malkabul_uygula`,
  `stok.cikis_uygula`: belge, onaylayan, satır ve net adet; `stok.transfer_uygula`: kaynak, hedef, satır ve taşınan adet;
  bekletmede `stok.belge_bekliyor`) ve giden kutusu kaydı tek
  veritabanı işleminde yazılır, ardından `bus.publish` (`stock`, `stok.hareket`). `reported_at` panelin 200'ünde yazılır.
- **Giden kutusu:** hedef `lafmaliyet-stok-belge` (göç yok: `target` metin sütunu), türler `sonuc`, `durum`, `uygulandi`,
  `ozet`, `olaylar`. Özette `dedupeKey` `stok-ozet` (bekleyen tek özet), durumda belge başına bir. Olaylar kaydı gövdeyi
  değil olayları saklar; `gonderim` her denemede yazılır (bugünkü mal girişi kaydı gövdeyi saklar, bu kayıt saklamaz). Tekrar kuralları §4.14'ün
  aynısı: ağ hatası, zaman aşımı ve 5xx artan beklemeyle (30 sn … 30 dk), 429 `Retry-After` kadar; 401, gövdesiz 404, 409
  `wrong_branch` ve `perakende_degil`, 503 saatte bir (panel dönünce 401 ve 5xx bekleyenler hemen, §4.2a); 400 ve 413 kalıcı (denetim kaydı); `belge_yok`, `belge_degisti`,
  `baska_kasa` ve `belge_kapali` kaydı düşürür (nedeni `response`'ta). Önceki sürüme dönen kasa (§4g) bu hedefi okumaz,
  kayıt bekler; profil seviyesi mağaza kasasını zaten öyle bir sürüme indirmez.
- **Kişisel veri ve günlük:** panele kişi olarak yalnız onaylayanın (panelden gelir) ve okutanın (KP-55) görünen adı geçer.
  Sunucu günlüğüne belge, sürüm, satır sayısı ve sonuç yazılır; satırların içeriği yazılmaz.
- **Kabul ölçütleri** planın KP-16 (b) satırındadır; ayrıca kafe kasasının bağlantı sorgusu bayt bayt aynı kalır (test).
- **Uygulamada (kasa 0.58.0, profil seviyesi 10):** çekim ve gönderim `server/sync/stok-belgesi.ts`, okuma, eşleme, sonuç ve
  uygulama `server/services/stok-belgesi.ts`, fark hesabı saf işlev olarak `server/services/stok-belge-hesap.ts`. Bir
  listenin (bütün sayfaları) içinde önce onaylı mal kabul ve çıkış onay anına göre, sonra sayımlar panelin sırasıyla işlenir;
  `urun_yok` ya da `depo_yok` ile bekleyen mal kabul, çıkış ya da transfer varken aynı listedeki sayımın sonucu hesaplanmaz,
  onaylı sayım uygulanmaz (`onceki_belge`, `sayi` bekleyen belge sayısı). `urun_yok` ya da `depo_yok` (sayımınki dahil)
  varken liste panel menüsü uygulanınca ve gün açılınca birer kez yeniden çekilir (yeni ürün eşlenebilir, depo listesi
  tazelenir); yoksa bu iki olay istek doğurmaz. Konuşulan seviye 3'ün altında kasa depolu belgeyi ve transferi `seviye`
  ile bekletir (panel o listede vermez; savunma), `depolar`'ı okumaz, `depoBakiyeleri` ve `depo_yok` göndermez. Mal kabul ve çıkışın etkin anı panelin onay anı
  (kasa saatine çevrilmiş), sayım satırınınki ilk okutma anı, sıfırlamanınki bitiş anı. Farkı sıfır çıkan sayılan ürüne de
  0 adetlik hareket yazılır (ürün "hareketi var" olur, sayım geçmişte görünür) ve `uygulanan`'da `0` ile bildirilir.
  Aynı kasa ürününe düşen sayım satırları "Bildirimler"deki kuralla (ürün başına tek fark ve tek hareket): kasa sonuçtaki
  her grubun satırlarını (perakende kimliği, sayılan, ilk okutma) `stok.belgeler` `gruplar`'da belge başına saklar (en yeni
  100 belge); onaylı listede grubun bir satırı yoksa o ürünün satırları uygulanmaz. Saklı grup
  yoksa (başka kurulum) onaylı satırlarla hesaplanır; tutmazsa `yeniden_hesap` ve yeni sonuç grubu saklar. Sayılan ya da
  önceki sıfırla satırının ürününe düşen sıfırla satırı ikinci kez düşmez (`uygulanan`'da `0`). Elle çekimde "Panelden
  belgeleri al" saatlik beklemeyi aşar, `Retry-After`'ı aşmaz (429 `rate_limited`, kalan saniye `beklemeSn` ile: İngilizce
  arayüz iletiyi süresiyle yazar); Yönetim › Stok'un açılışı ikisini de bekler. Sayım sonucunun grupları
  `stok.belgeler`'e sonuçla, silinmeleri uygulamayla aynı işlemde yazılır.
  "Denemeyi bitir" stok tablolarını boşaltmadan önce `uygulandi` bildirimi panele gitmemiş belgelerin kimliğini `sync_state`
  `stok.denemede`'ye yazar: panel belgeyi bildirimi alana dek listede verse de kasa onu gerçek deftere yeniden uygulamaz
  (bildirim giden kutusunda kalır ve gider). Yönetim › Stok'un kartı `GET /api/stock/belgeler` (`?ekran=1` ilk açılışta,
  liste en sık dakikada bir), `POST /api/stock/belgeler/al` (en sık 30 sn) ve `POST /api/stock/belgeler/urunler` uçlarıyla;
  hepsi `stok.yonet` ister, kafe kasasında 403.
  **Ürünü kasada olmayan belge:** "Panelden belgeleri al" önce belge listesini alıp işler; `urun_yok` kaldıysa (belge o
  basışta ilk kez gelmiş olsa da) ürün listesini yeniler ve ürünlerde değişen olduysa belgeleri aynı basışta yeniden dener.
  "Ürünleri yenile" (`/belgeler/urunler`) aynı işi ürünlerden başlatır, ürünler alınınca belge listesini her durumda
  yeniden alır; kasada yenilenecek menü yoksa (`integrations.menuYenile`) düğme çıkmaz. Ayrı yetki yok: "Menüyü yenile" her kullanıcıya açıktır,
  `stok.yonet` ondan dardır. İki yanıtta `urunler`: `{durum:'yenilendi', islenen, kalan}` (belge numaraları),
  `{durum:'bekle', bekleMs}` ya da `{durum:'hata', hata}`; ürünler alınamasa da belgeler alınmış sayılır (yanıt 200) ve
  ekran nedeni yazar. Yenilendiği hâlde `kalan` belgede ürün panelde arşivde, satış dışı ya da fiyatsız olabilir; ekran
  bunu söyler. Stok özeti (KP-24) kasa 0.73.0'dan beri gider (aşağıda). 16 Aralık 2026'ya (KP-22b) dek kasa perakende
  kimliğini okumuyordu: `sayilmayanlar` boştu, bütün stoklu ürünler `disarida` sayılıyordu; şimdi panelden gelen mağaza
  ürünü kimliğiyle `sayilmayanlar`'a girer, yalnız kasada açılan (ya da kesirli birimli) stoklu ürün `disarida` kalır.
- **Kasadan okutma (KP-55a mal kabul, kasa 0.72.0; KP-55b sayım ve KP-55c stok çıkışı, kasa 0.90.0; göç, sözleşme seviyesi ve
  profil seviyesi yok):** listenin `acik`'indeki `sayim`, `mal_kabul` ve `cikis` başlıkları (bozuk başlık ve bilinmeyen tür
  atlanır; depo transferi kasada okutulmaz; açık sayımların kimliği ayrıca `acikSayimlar`'da: KS35'in kör sayımı)
  `stok.belgeler` `acik`'te listenin son çekimiyle saklanır ve Yönetim › Stok'ta "Açık belgeler" olarak türü, sayımın kapsamı
  ve yeriyle görünür. Yer panelde seçilir, kasada değişmez; olay gövdesinde yer yoktur (fark ve hareket belgenin yerine
  yazılır). Kör sayım: başlıkta, pencerede ve okutma yanıtlarında beklenen adet ve stok yoktur, pencere açıkken arkadaki stok
  listesi gizlenir. Belge panelde açılır, tamamlanır ve onaylanır. Okutma (`POST /api/stock/belge/:belge/okut`,
  `{ kod, adet, id?, gecikme? }`; belge açık değilse 409 `belge_kapali`; eski `/api/stock/mal-kabul/:belge` yolları aynı işleyicinin takma
  adıdır, onlarda kod 409 `mal_kabul_kapali`) kodu panelin `aramaMetni` kuralıyla arındırır (görünmeyen Cc/Cf karakterleri
  atılır, boşluklar düzelir; boş kalırsa 400 `kod_bos`), satış ekranının okutmasıyla aynı kuralla kasa ürününe eşler
  (barkod ve stok kodu, GTIN denkleri; tek ürün): eşleşirse olay ürünün perakende kimliğini taşır, eşleşmezse yalnız okunan
  kodu (panel kendi kataloğuyla eşler). Kasada birimi kesirli (metre, kg) ürün 409 `adetle_sayilmiyor` (panelin
  `adetleSayilir`'ı). Deneme modunda (kurulum modu ya da eğitim cihazı) okutma ve geri alma 409 `training_mode`: olay
  gövdesinde `egitim` yok, okutma panelin gerçek belgesine yazılırdı; deneme açılmadan önce kuyruğa girenler düşmez, deneme
  sürerken gönderilmez, kapanınca gider. Olay `{ id, perakendeId, barkod, adet, geriAlinan, bolum: null, kisi, zaman }`:
  `id` okutmanın kimliği (aşağıda), `kisi` kasadaki kişinin görünen adı, `zaman` kasanın saati (geç yazılan okutmada `gecikme` kadar öncesi). Giden kutusuna olay
  başına bir kayıt (`kind` `olaylar`, `dedupeKey` `olay:<belge>:<id>`; ortak alanlar ve olay saklanır, gövde değil); 20
  bekleyen olayda hemen, yoksa ilk olaydan 2 sn sonra gönderilir. Gönderim belge başına, eskisi önce, en çok 100 olaylık
  gövdelerle; `gonderim` ve `v` (o an konuşulan seviye; olayın biçimi her seviyede aynı) her denemede imzadan hemen önce
  yazılır. Belgenin en eski bekleyen olayının vakti gelmediyse sonrakiler de beklenir, seviye arada değişse de (geri alma
  asıl olaydan önce gitmez); başarısız gövdenin sonucu belgenin kalan olaylarına da yazılır.
  Tekrar kuralları öbür bildirimlerin aynısı (internet yokken denenmez, dönünce bekleyenlerle gider); `belge_kapali`,
  `belge_yok` ve `baska_kasa` olayları düşürür (denetim kaydı `stok.okutma_dusuruldu` ya da `stok.baska_kasa`), pencerede
  "Yazılmadı (N)". 200 yanıtında `yazilan + yinelenen` gönderilenden azsa (panel olay başına reddi sayıyla bildirir:
  adetle sayılmayan ürün, çok yüksek toplam, bulunamayan geri alma) gönderimin kayıtları "Panelde denetleyin" olur
  (`response` `{ eksik, gonderim }`; hangi olay olduğu kasada bilinmez), denetim kaydı `stok.okutma_eksik`, yeniden
  gönderilmez. Düşürülen ve reddedilen okutma kayıtları gönderilmişler gibi 90 günden sonra silinir. "Geri al" (`POST …/geri-al`, `{ olay }`) bu kasanın okuttuğu, geri alınmamış ve yazılmamış olmayan olayın
  eksi adedini `geriAlinan` ile gönderir. Pencere (`GET /api/stock/belge/:belge`) bu kasanın okuttuklarını, net adedi,
  bekleyen ve yazılmayan sayısını gösterir; telefonun okuttukları panelde. İstekleri tarayıcının çevrimdışı
  durumunu beklemez (kasanın kendi sunucusuna gider) ve belge numarasını taşır; odak adet kutusundayken okutulan kod adede
  eklenmez, yazılı adetle okutulur. Yönetim › Stok'un "panele gidecek" sayısına
  okutmalar girmez. Uçlar mağaza kapısının ve `stok.yonet`'in arkasında (kasada ayrı sayım yetkisi yok); kafe kasasında 403, istek yok.
- **Okutmanın kimliği (kasa 0.105.0; panelin gövdesi, seviye ve göç değişmez):** kimliği (uuid) okutan ekran bir kez üretir
  ve okutma isteğiyle gönderir (`id`); olay panele aynı `id` ile gider. Sunucu kimliği belgenin açıklığından ve deneme
  modundan önce arar: aynı belge, kasa, kod ve adetle yazılmışsa yeni olay yazmaz, yazılmış okutmayı aynı yanıtla döndürür
  (belge bu arada kapandıysa da). Kimlik başka belgenin, kasanın, kodun ya da adedin olayındaysa ya da bir geri almanınsa
  409 `okutma_kimligi`; biçimi uuid değilse 422 `validation`. Kimliksiz istek (güncellemeden önce açılmış sayfa) çalışır, kimliği sunucu
  üretir. İki ayrı okutmanın kimliği ayrıdır, ikisi de sayılır. `gecikme` okutmayla bu istek arasındaki süredir (ms, en çok 7
  gün sayılır): sayımın ilk okutma anı geç giden istekte de doğru kalır.
  Ekran okutmayı göndermeden önce cihazda saklar (`src/lib/okutma-kuyrugu.ts`; demoda kendi anahtarında). Yanıt 10
  saniyede gelmezse ya da bağlantı koparsa okutma "Sayıldığı doğrulanmadı" diye görünür kalır, ekran açıkken aynı kimlikle
  kendiliğinden ve "Yeniden gönder" ile gider; sayfa yenilense de durur, aynı cihazda stok ekranı açık öbür sekmede de
  görünür. Yalnız kesin ret (400, 409 ve 422, koduyla) "Sayılmadı"dır ve "Kaldır" ile listeden çıkar; yeniden gönderildiği
  an yine "Sayıldığı doğrulanmadı" olur. Tekrar gelen kimliğe kasa 200 ile `yazilmadi` derse (panel okutmayı belgeye
  almadı) okutma "Sayılmadı" diye nedeniyle kalır, yalnız "Kaldır" vardır. Nedenin cümlesi saklanmaz, ret yanıtından
  okuyanın dilinde kurulur. `geriAlindi` ise "sayıldı" denmez, `denetle` ise panelde denetlenmesi söylenir. Belge listeden
  düştüyse bekleyen okutması Yönetim › Stok'ta belgenin numarasıyla durur.
- **Stok özeti (KP-24, kasa 0.73.0; göç ve profil seviyesi yok):** gün kapanınca (zamanlayıcının `day.closed` olayı;
  kapanan iş gününün tarihi `gun`), belge uygulamasından sonra (uygulama olan turun sonunda bir; yarıda kalan turda da) ve
  "Denemeyi bitir"de (iki yolda da, stok tablolarıyla aynı işlemde; `deneme_bitti`, stoğu koruyan bitirmenin `belge` yazdığı
  durumlar §4.3'te) giden kutusuna yazılır
  (`server/sync/stok-belgesi.ts` `stokOzetiYaz`, `server/services/stok-belgesi.ts` `ozetiKuyrugaYaz`). Yalnız mağaza
  kasasında, stok açık, panel bağlı ve şube seçiliyken; kafede kayıt da istek de yok. Kuyrukta tek özet: yeni özet önceki
  özet kaydını (bekleyen, gönderilmiş ya da reddedilmiş) siler, yolda olan gönderimin sonucu silinen kayda yazılmaz.
  Gövde kayıtta saklanır, her denemede aynıdır (`anahtar`, `an`): `an` bakiyenin okunduğu an, son ölçülen saat farkıyla
  panel saatine çevrilmiş; `bakiyeler` perakende kimliği olan bütün stoklu ürünler (hizmet değil, satışta ya da bakiyeli;
  sıfır dahil, kesirli birim kesriyle, kimliğe göre; aynı kimliğe düşen iki kasa ürününün bakiyesi toplanır), `disarida`
  kimliksiz stoklu ürün sayısı; `gun` yalnız gün sonunda. `deneme_bitti` boş bakiye ve `disarida: 0` ile, `egitim: false`
  gider (ayarlar aynı işlemde gerçek kullanıma döner); öbür özetlerde `egitim` kasanın o anki deneme kipi: deneme kipindeki
  özet `egitim: true` taşır, panel onu gerçek özetin yerine koymaz ("Eğitim"). Gönderim `POST /api/panel/pos/stok/ozet`,
  öbür bildirimlerle aynı giden kutusu turunda ve tekrar kurallarıyla (internet yokken denenmez, dönünce bir kez); panel
  son 24 saatte bağlantı yanıtında `stok` göndermediyse (`stok.belgeler` `panelAt`) istek yok, kayıt bekler. 400 (ör.
  `field: an`: kasanın saati panelinkinden 10 dakikadan çok ileri) ve 413 kalıcıdır: kayıt bekler, denetim kaydı
  `stok.bildirim_reddedildi` (`entity` `stok_ozet`; `an` reddinde saati denetleme notuyla), öbür bildirimler sürer,
  sonraki özet onun yerine geçer. Yönetim › Stok'un "panele gidecek" sayısına özet girmez. Günlüğe neden, ürün ve
  dışarıda sayısı yazılır; bakiyeler yazılmaz.
- **Denemenin devri (kasa 0.109.0; göç ve profil seviyesi yok):** kasa 0.112.0'dan beri seviye 4'ü bilir. Panel seviye
  3 konuşurken `uygulananlar` ve `gecis` istekleri hiç çıkmaz, öbür istekler ve gövdeleri aynıdır (`tests/stok-devir-uyku.test.ts`);
  `gecis`i stoğu koruyarak bitirme ve gün silme yazar, ikisi de konuşulan seviye 4'ü ister (§4.3). Kod `server/services/stok-devir.ts`
  (mesajın kurulması, arşivden ayrıntı) ve `server/sync/stok-devir.ts` (istekler).
  - **Kuyruk:** hedef `lafmaliyet-stok-gecis`, tür `gecis`, `dedupeKey` `gecis:<anahtar>`; gövde kayıtta, her denemede aynı.
    0.105 ve öncesi bu hedefi ne gönderir ne kapatır, mesaj o sürüm çalışırken bekler. Mesaj değişikliği yapan işlemin
    içinde yazılır ve sınırlarda bölünür (500 belge, 20.000 düzeltme, 1.000.000 bayt); `an` kuyruktaki önceki mesajınkinden hep sonradır.
    Uygulanmamış belge ve sayım olmayan belgenin düzeltmesi mesaja girmez.
  - **Sıra kesindir:** önce bekleyen `uygulandi` bildirimleri (kalıcı reddedilen ve düşürülen beklenmez, belgeyi mesaj taşır),
    sonra en eski mesaj. Bekleyen ya da başarısız mesaj sonrakileri bekletir. Panel 4'ten 3'e inerse mesaj istek atmadan bekler.
  - **Tekrar:** ağ hatası, zaman aşımı ve öbür 5xx artan beklemeyle; 429 `Retry-After` kadar; 401, 404, 409 ve 503 saatte
    bir; 400 ve 413 günde bir (mesaj düşmez; denetim kaydı `stok.gecis_reddedildi` ilk rette, Yönetim › Stok'ta kırmızı uyarı).
    409 `wrong_branch`'ta kırmızı uyarı ve denetim kaydı (`stok.gecis_sube`, ilkinde). Kabul edilen mesajın belgeleri
    (`yok` ve `baskaKasa` dışında) bildirilmiş sayılır, reddedilmiş `uygulandi` kayıtları kapanır.
    `yok` ve `baskaKasa` mesajı bekletmez: kimlikler kayıtta (`response`), `stok.gecis_eksik` denetim kaydında ve kırmızı
    uyarıda durur. "Panelden belgeleri al" bekleyen mesajı hemen dener (429 beklemesi dışında) ve panelin işlemediği belgeleri,
    düzeltmeleriyle, yeni `anahtar` ve aynı `an` ile `geri_yukle` olarak yeniden sorar. Sorunsuz gönderilen mesaj 90 gün kalır.
  - **Kasanın saati ileriyken yazılan mesaj:** en uzun beklemeden (bir gün; `Retry-After` da en çok bir gün beklenir) sonraya
    kalmış kayıt beklemez, hemen denenir. Panel anı reddederse (400 `an`) panelin saati `uygulananlar`'ın `simdi`'sinden bir
    kez ölçülür, gitmemiş mesajlardan anı ileri olanlar yeni an ve yeni `anahtar` alır (bir devrin parçaları aynı anı paylaşır,
    sıra ve kabul edilenlerden sonra olma kuralı korunur) ve mesaj aynı turda yeniden gider. Olmazsa olağan ret; uyarı ve
    denetim kaydı saati denetlemeyi söyler.
  - **Şube değişince** önceki şubenin gitmemiş `gecis` mesajları ve belge bildirimleri gönderilmez, yeni şubeninkileri
    bekletmez; kutuda durur, Yönetim › Stok ve denetim kaydı (`stok.gecis_onceki_sube`) söyler. Şube geri alınırsa gider.
  - **Arşiv:** yalnız ayrıntısı saklanmamış sayımlar (0.106.0'dan önce uygulananlar), kimlikle, istek başına en çok 100; bekleyen
    bildirimlerden sonra. Gelen ayrıntı `detail`'e `kaynak: "panel"` ile yazılır (§4k): ürünler bugünkü katalogla
    bağlanır, sayım günkü eşlemenin kanıtı sayılmaz; reddedilen satırın ilk okutma anı, listesi okunamazsa reddedilenlerin
    tümü "bilinmiyor"dur. Hareket, bakiye ve belgenin kendisi değişmez; kasanın kendi ayrıntısının üstüne yazılmaz. Panelde olmayan,
    okunamayan ya da başka sürümü onaylı sayım için "yok" cevabı `sync_state` `stok.arsiv`'de saklanır; yalnız "Panelden
    belgeleri al"da ve panel, şube ya da kasa kimliği değişince yeniden sorulur. Alınamazsa nedeni ve cevapsız sayım sayısı
    Yönetim › Stok'ta yazar (`arsiv`), alınınca kalkar.
  - **Deneme bitişinin kuyruk hazırlığı** (`denemeBitisineHazirla`; stoğu koruyarak bitirme çağırır): kalıcı reddedilen `uygulandi`'lar yeniden sıraya
    girer, gönderilmemiş `sonuc` kayıtları, saklanan farklar ve gruplar kalkar, son işlenen işaret unutulur: sonraki bağlantı
    sorusu listeyi bir kez çeker ve sonuçlar kalan defterle yeniden hesaplanır. O sırada yolda olan liste yarıda bırakılır.
  - Sınayan: `tests/stok-devir.test.ts` (0.105'in gönderici kurallarının kopyasıyla: `tests/fixtures/stok-gonderici-0-105.ts`).

## 4m. Uyarı kodu: yanıttaki `kod` (28 Aralık 2026)

Kasanın ve panelin hata yanıtı, bilinen alanların (`error`, `code`, `field`) yanında isteğe bağlı `kod` taşıyabilir:
ekranda yazan kısa kod (`K-301` kasa, `P-101` panel, `U-105` Uzaktan). Kasanınki `shared/uyari-kodlari.ts`'te ve
`docs/UYARILAR.md`'de, panelinki panelin deposundadır; bir kod iki depoda da aynı anlama gelir, silinmez, başka anlama verilmez.

- **Yalnız ekleme.** `error` ve `code` bayt bayt aynı kalır. Eski kasa `kod`u okumaz; eski panel göndermezse yalnız kasanın
  kodu yazılır. Kasanın 500 yanıtı ayrıca `kayit` (Yönetim › Hata kaydı'ndaki satır) ve hata veren işlem kesin geri
  alındıysa `yazilmadi: true` taşır; "Kaydedilmedi" yalnız bu alanla yazılır.
- **Karar için kullanılmaz.** Yeniden deneme, kuyruk ve oturum kararı durum, `error` ve `code` ile verilir. `kod` yalnız
  ekrandaki metin ve Kopyala içindir.
- **Biçim denetlenir.** Panelin kodu `P-` ve üç rakamsa olduğu gibi gösterilir (listede olmayan yeni kod da); değilse yok
  sayılır.

## 5. Sıklık ve bütçe

`.env`'de `LAFFOGATO_URL` yoksa aşağıdaki site işlerinin hiçbiri çalışmaz (§2).

| İş | Sıklık | Neon'a etkisi |
| --- | --- | --- |
| Herkese açık menü (`?branch=<şube>`) | gün açıkken 15 dk (ETag); gece yok; gün açılınca ve kendi Satışta yazımından sonra bir kez; `menu` işareti değişince gün açıkken en sık 60 sn, sonda tek eşitleme, işarete bağlı adresle (`&m=<işaret>`, ETag'siz, işaret başına bir kez), gece yok (gün açılınca bir kez ETag'siz, son işaretle); CDN bayatsa (yeni ürün dahil) 2 dk sonra bir kez, aynı kalemler için bir kez; şubenin fiyat anında bir kez ETag'siz (§2.1 "Şube fiyatı"); kasa yeniden başlayınca ilk eşitleme bir kez ETag'siz; panele geçişten geri dönüşte (ters etiketleme, §4f) gün açıkken bir kez ETag'siz, gece yok (gün açılınca bir kez); elle (`&m=<zaman>`) | CDN ıskasında okuma (uyanma); işarete bağlı adres her zaman ıska ama veritabanı o yazımla uyanık |
| İmzalı menü okuma | senkronda (herkese açık menü değişince, `menu` işareti değişince: gün açıkken en sık 60 sn, gece yok) ve elle; şubenin fiyat anında bir kez (gün açıkken, zorunlu eşitlemeler arası en az 60 sn; gece geçtiyse gün açılınca; okunamazsa 15 dk'lık yoklamada yeniden); kasa yeniden başlayınca bir kez; "Menüyü panelden almayı dene" ve "Menüyü tamamen panelden al" düğmesinde birer kez (§4f; otomatik değil); panele geçişten geri dönüşte gün açıkken bir kez, gece dönüldüyse gün açılınca | küçük okuma |
| Sipariş sürüm sinyali | gün açıkken 20 sn, gece en sık 3 dk; hiç iş günü yokken hiç; "Online siparişleri çek" kapalıyken yalnız karaoke için (gün açıkken ve planda oda varken), menü eşitlemesi için (gün açıkken) ve kasa menüyü panelden alıyorsa (`karma`, `panel`; gün açıkken) panel işareti için | genel işaret yerinde durdukça yok (veri önbelleği); bir yazımdan sonra şubenin özeti için bir okuma |
| Online sipariş okuma (masa çağrıları dahil; kasanın şubesinin, §2 "Şube") | sinyal değişince + gün açılınca bir kez + gün açıkken 15 dk'da bir güvenlik + elle (en sık 30 sn); sinyal yoksa 5 dk | küçük okuma |
| Menüyü yenile (§2.2) | kullanıcı işlemi; sunucuda bütün kullanıcılar için en sık 30 sn; herkese açık menü ETag'siz ve zamana bağlı adresle, imzalı okuma ve (`karma`da ve `panel`de) panelin menü ucu birer kez; gün kapalıyken de | CDN ıskası, küçük okuma |
| Tükendi / aşama yazma, masa çağrısı "Gördüm" | kullanıcı işlemi; porsiyon Tükendi'si ve internetsiz basılan Tükendi / Satışa aç giden kutusundan (internet yokken istek denenmez, internet gelince tek yazım) | tek yazım |
| Karaoke rezervasyonları (§2.4) | `karaoke` işareti değişince ya da gün dönünce, gün açıkken en sık 5 dk ("Online siparişleri çek" kapalıyken de); oda kutusu açılınca ve sayaç dururken liste geride kaldıysa; elle (en sık 30 sn); gece yok; planda oda yoksa hiç | küçük okuma |
| Karaoke saat ücreti (§2.4) | Yönetim › Masa planı açılınca (en sık dakikada bir) | küçük okuma (herkese açık uç) |
| Sesli uyarılar (§2.5) | yeni istek yok: sipariş (masa çağrıları dahil) ve karaoke çekimlerinin listesinden | yok |
| ladmin bağlantı sorusu (§4b; Uzaktan ve site anahtarları, paket servis anahtarları, kasanın raporu, mağaza kasasında stok işareti §4l) | 10 dk (açılıştan 45 sn sonra ilki); Yönetim › Bağlantı bilgileri › "Panelden şimdi al" ile elle, en sık 30 sn; mağaza kasasında kısa stok sorusunun getirdiği biten sayımda kasada olmayan ürün varsa o turda bir kez (menü işareti için, §4l); şube seçilmemiş ya da lafmaliyet bağlantısı olmayan kasada hiç. Paket servis bağlantı sınaması yeni düzenli istek değildir: platforma tek istek, yalnız değer değişince, "Panelden şimdi al"da ve sonuç `ag` iken bu turla birlikte | yok (panelin kendi veritabanı) |
| Asil yönetim panelinin menü ucu (§4e, §4f) | şubenin kipi `site` iken ve panel bağlantısı yokken **hiç**; "Menüyü panelden almayı dene" ve "Menüyü tamamen panelden al" elle, basış başına bir koşulsuz çekim (geçiş raporunun özeti rapor ucuna bir POST); `karma` ve `panel` kipinde kendi zamanlayıcısı yok: bağlantı sorusunun yanıtındaki menü işareti kasanın uyguladığından farklıysa, sitenin sürüm sinyalindeki `panel` işareti değişince ya da Uzaktan itmesinin yanıtındaki `menu` işareti yeni olunca (işaret başına bir kez, koşullu `If-None-Match`; aynı değişikliği getiren iki tetik tek çekim), gün açılınca, kasa yeniden başlayınca ve şubenin fiyat anında birer kez; istekler arası en az 60 sn; gün kapalıyken yalnız ürünü kasada olmayan stok belgesi (`urun_yok`) beklerken ve öyle bir sayımın sonucu hesaplanmadan önce, bağlantı sorusunun işareti için, yoksa hiç; 429'da `Retry-After` kadar, 404'te bir saat beklenir | yok (panelin kendi veritabanı) |
| lafmaliyet günlük itme | gün sonunda bir kez (+ düzeltme, + elle "Geçmiş günleri gönder"); eğitim günü hiç; şube seçilmemiş kasada hiç (gün bekler, §4c); `wrong_branch` ve `currency_mismatch` alan gün günde bir (şube ya da anahtar değişince hemen; `currency_mismatch` ayrıca var olan bağlantı sorusunun profili şubenin birimini gövdeninkine çevirince bir kez hemen); `currency_not_ready` alan gün öteki geçici hatalar gibi üstel beklemeyle (`Retry-After` taban, en çok 6 saatte bir). KP-8 yeni istek eklemedi. Panel yanıt veremediyse dönüşünde bekleyenler bir kez hemen (iki dönüş arası en az 5 dk; dönüş var olan isteklerin yanıtından anlaşılır, §4.2a); kesintide turda yalnız en eski gün sorulur, bekleyen gün sayısı isteği artırmaz (§4.2) | yok (lafmaliyet'in kendi veritabanı) |
| lafmaliyet maliyet okuma | her gün sonunda bir kez (o iş gününde çekilmediyse); + elle. Siteye bağlı olmayan ürünler aynı istekte (`v=2`, §4.1) | yok |
| lafmaliyet malzeme listesi (§4.14) | yalnız Yönetim › Mal girişi açılınca (tembel), en sık 5 dakikada bir; "Listeyi yenile" en sık 15 saniyede bir; fatura kalemi uyarısı aynı istekte (`v=2`); kendiliğinden hiç; bağlantı yoksa hiç | yok |
| lafmaliyet ModPOS dönemi okuma (§4.5) | iş günü başına bir kez (05:00'ten ya da açılıştan sonraki ilk tur); + elle; ikisi de en sık 5 dk; bağlantı yoksa hiç | yok |
| lafmaliyet devir okuma (§4.6) | yalnız Kasa ekranı gün kapalıyken sorunca (tembel), en sık 5 dakikada bir; gün açıkken, bugünün günü kapandıktan sonra (gece), devrin günü yokken ya da günün gönderilmemiş kaydı varken hiç; bağlantı yoksa hiç | yok |
| lafmaliyet gider kategorileri (§4.7) | yalnız harcama penceresi açılınca (tembel), gün açıkken, en sık 5 dakikada bir; bağlantı yoksa hiç | yok |
| lafmaliyet personel listesi (§4.8) | yalnız Yönetim › Personel'de kişinin "lafmaliyet personeli" bölümü açılınca ve bağlarken (tembel), bellekte 5 dakika; "Listeyi yenile" en sık 30 saniyede bir; kendiliğinden hiç; bağlantı yoksa hiç | yok |
| lafmaliyet gün sonu fotoğrafı (§4.12) | yalnız kart açılınca (gün sonunun sonuç ekranı ya da "gün sonu alındı" ekranındaki düğme) bir durum sorusu (sunucuda 60 sn saklanır), gün sonu panele ulaşana dek, internet yokken ya da soru düştüyse en sık dakikada bir; gönderim yalnız kasiyerin düğmesiyle (meşgulde en çok iki yeniden deneme); bağlantı yoksa, eğitim gününde ve Uzaktan'da hiç | yok |
| Mağaza kasasının kısa stok sorusu (§4l; `GET /api/panel/pos/stok/isaret`) | aralığı panel söyler (`sonra`: iş sürerken 3, açık iş durmuşken 15, yokken 60 sn; 3 ile 300 sn arasına kırpılır); gün kapalıyken, süren iş yoksa (`suren: false`) sormaz, son listede açık belge dursa da (gün açılınca, kasa yeniden başlayınca ya da bağlantı sorusu yeni işaret getirince sürer); 404, 401, 409 ve 503 bir saat, 429 `Retry-After`, ağ hatası ve 5xx 30 sn … 15 dk; kafe kasasında, stok kapalıyken, panel bağlantısı ya da şube yokken hiç | yok (panelin kendi veritabanı) |
| Mağaza stok belgeleri (§4l): belge listesi | kendi zamanlayıcısı yok: bağlantı sorusunun ya da kısa stok sorusunun yanıtındaki `stok.isaret` kasanın son işlediğinden farklıysa işaret başına bir kez (yanıtta `devam` varsa sayfa başına bir; işaret son sayfadan sonra işlenmiş sayılır); kasanın derlemesi ya da konuşulan seviye değişince bir kez; `urun_yok` ya da `depo_yok` ile bekleyen belge varken panel menüsü uygulanınca ve gün açılınca birer kez; başarısızlıkta aynı işaret için 2 dk, 10 dk, sonra bağlantı sorusu başına bir; 401, gövdesiz 404, 409 ve 503 saatte bir; 429 `Retry-After` kadar; elle Yönetim › Stok açılınca (en sık 60 sn) ve "Panelden belgeleri al" (en sık 30 sn), orada `urun_yok` kaldıysa ve "Ürünleri yenile"de "Menüyü yenile"nin istekleri (panelin menü ucuna en sık 60 sn); gün kapalıyken de; kafe kasasında, stok kapalıyken, panel bağlantısı ya da şube yokken hiç | yok (panelin kendi veritabanı) |
| Kasadan depo transferi (§4l; `POST /api/panel/pos/stok/transfer`) | satışta onaylanan taşıma başına bir; giden kutusundan, internet yokken bekler, aynı `islem` ikinci belge açmaz | yok |
| Mağaza stok belgeleri: sonuç, durum, uygulandı | yalnız çekilen belgenin işinden doğar; giden kutusundan (§4.14'ün tekrar kuralları), internet yokken denenmez | yok |
| Denemenin devri (§4l; konuşulan seviye 4'ün altında **hiç**) | arşiv: ayrıntısı saklanmamış eski sayım varsa bağlantı sorusunun ardından bir kez (100 sayımda bir istek, yanıtta `devam` varsa sayfa başına bir), cevap alınınca bir daha yok; başarısızlıkta 10 dk ya da saatte bir, 429 `Retry-After`; elle "Panelden belgeleri al". `gecis`: yalnız kuyrukta mesaj varken, turda en çok 10 (anı reddedilen mesajda turda bir kez arşiv ucundan saat); 400 ve 413 günde bir, 401, 404, 409 ve 503 saatte bir | yok |
| Belge arşivinin karşılaştırılması (§4k; konuşulan seviye 4'ün altında **hiç**) | veritabanı yedekten geri yüklenince, kasanın derlemesi ya da panel, şube, kasa kimliği değişince birer kez (bağlantı sorusunun ardından; yanıtta `devam` varsa sayfa başına bir istek); başarısızlıkta 10 dk ya da saatte bir, 429 `Retry-After`; elle "Panelden belgeleri al", "Eksik stok belgelerini geri getir" penceresi açılınca ve geri getirirken birer kez, önizleme son 10 dakikada okunanı kullanır | yok |
| Mağaza stok özeti (KP-24) | gün kapanınca, belge uygulamasından sonra (aynı turda bir) ve "Denemeyi bitir"de birer kez; kuyrukta tek bekleyen; panel son 24 saatte bağlantı yanıtında `stok` göndermediyse bekler | yok |
| Kasadan okutma olayı (KP-55) | kullanıcı işlemi; 20 olayda ya da 2 sn'de bir toplu, giden kutusundan; panelde ayrı sınır (kasa kimliği başına dakikada 60) | yok |

## 6. Durum (24 Kasım 2026)

| Durum | Repo | İş |
| --- | --- | --- |
| Birleşti | laffogato#263 (d1de10f) | `LAFPOS_SYNC_SECRET` panel uçlarında ek anahtar; `GET /api/pos/orders/version` |
| Birleşti | lafmaliyet#34, #36 | `POST /api/pos/gun`, `GET /api/panel/pos/urunler`, `pos_daily_sales`, Kasa raporunda "AsilPOS'tan doldur" |
| Birleşti | lafmaliyet#44 (B07) | AsilPOS durumu ve onarımı (Ayarlar › AsilPOS (kasa)), geçiş günü ayarı, 200 yanıtına `counted` ve `switchDay`, Kasa bandı geçiş gününe bağlı, eşit anahtar engeli |
| Birleşti | lafmaliyet#46 (B08) | AsilPOS günlük satışları aylık modele; 200 yanıtına `matched` ve `unmatched` |
| Birleşti | lafpos#11 (L1), #12 (L3), #22 (L2) | Gün sonu satırları, ekler, eski gün engeli; site bağlantısı (sipariş sinyali, Tükendi, menü yoklaması, `.env`'siz istek yok); eğitim günü kapısı, geçmiş günler, yanıt alanları, maliyet doğrulaması ve günlük çekim, açılış sırası (§8) |
| Birleşti | laffogato#264 (cc0e40a), #265 (F1) | `GET /api/panel/karaoke` AsilPOS anahtarına açık (dünden yarına), sürüm yanıtında `karaoke` işareti |
| Birleşti | lafpos#24 | Ödeme ekranında Zayi: gün sonu `ikram[]` satırında `reason` "Zayi: " ile başlar (§4) |
| Birleşti | lafpos#26 | Masa QR'ı AsilPOS üretir; siparişte `tableCode` ile eşleme, kodlar giden kutusundan `PUT /api/panel/tables`'a (§2.3) |
| Birleşti | lafpos#25 (L4) | Karaoke: AsilPOS bugünün site rezervasyonlarını okur (§2.4), sayaç rezervasyona bağlanır, ödenmiş saat yeniden ücretlenmez, oda yerel rezervasyona verilmez |
| Birleşti | laffogato#268 | Panel siparişinde `tableCode`; imzalı `PUT /api/panel/tables` (AsilPOS anahtarı; §2.3) |
| Birleşti | lafmaliyet#49 (B09), #51 (B10), #54 (B11) | Kasa raporu uzlaşması; komisyon kanalları ve ikram; geçişten sonra ModPOS metinleri ve "Kasadaki fiyatlar" |
| Birleşti | laffogato#279 + asilpos | Site şubeli; AsilPOS her imzalı istekte şubesini söyler, başka şubenin listesini ve kaydını yazmaz (§2 "Şube") |
| Birleşti | laffogato#298, #299 + lafpos#160, #163 | Panel siparişinde `paidAtTill`, `lines[].index` ve yanıtta `closed` (§2.3 "Sözleşme eklemeleri"); şubenin sürüm sinyali ve menü işareti, `?branch=`; şubede kapalı ürünün Tükendi kilidi (`onMenu`, 409 `site_closed`) |
| Birleşti | lafpos#167 + lafmaliyet#124, #125 (hesap uyumu) | Gün sonu gövdesinin Faz 2 alanları (§4), hesap sözleşmesi, kabul günü dosyası, banka gün sonu kıyasında yazarkasadan geçmeyen kart, şube kilidi |
| Birleşti | lafpos#169 + lafmaliyet#126 (kasa zinciri, Faz 3) | Açılışta devir ve fark nedeni (§4.6), 200 yanıtında ve `GET /api/panel/pos/devir`'de `nextOpening`, kasa hareketleri satır satır ve gider kategorileri (§4.7) |
| Birleşti | lafpos#170 + lafmaliyet#134 (personel bağlantısı) | Kullanıcının lafmaliyet personeline elle, onaylı bağlanması, `GET /api/panel/pos/personel`, gövdede `workedStaffRefs`, 200 yanıtında `staff`, "Bugün çalışanlar" düzeltmesi (§4.8) |
| Birleşti | lafpos#171 + lafmaliyet#132, #135 (gün sonu tamlığı) | Gövdede günün bütün banka gün sonları ve bütün kıyası, yazarkasanın belgeleri (`okc`), yazarkasadan geçmeyen kartın bahşişi, nakit bahşiş, tahsilatlar, ödeme türünün türü, gün sonu notu, föy slipleri, vardiya sayımları, indirim satırları (§4.9); lafmaliyet'te AsilPOS gününün kasa raporu bunlardan, personel yalnız fotoğraf yükler |
| Birleşti | lafpos#168 + lafmaliyet#123 (ModPOS dönemi) | Geçişten önceki ModPOS günleri ve ürün listesi lafmaliyet'ten (`GET /api/panel/pos/modpos-gunler`, §4.5); kasa Raporlar'da ve Uzaktan'da gösterir |
| Birleşti | lafpos#173 + laffogato#301 (şube fiyatı) | Şubenin satış fiyatı imzalı okumadan, fiyat anında (`nextPriceAt`) tek eşitleme, imzalı okuma yoksa fiyat korunur (§2 "Şube fiyatı"); gün sonunda `lines[].listPrices` (§4) |
| Birleşti | lafmaliyet#137 (LM-5, şube fiyatı) | lafmaliyet'in şube fiyatı yazımı (Fiyatlar'da şube ve geçerlilik) ve gün sonunun `lines[].listPrices`'ı ("Eski fiyattan satılanlar"); AsilPOS'un `listPrices`'lı sürümünden önce gelen günlerde rapor "Bilinmiyor" der |
| Birleşti | lafpos#176, #177 + lafmaliyet#144 (teslimin alıcısı) | `cashMoves[].recipient` (§4 "Faz 3 alanları", §4.7): AsilPOS teslimde alıcıyı zorunlu tutar ve gönderir (birleşti); lafmaliyet alanı okur, AsilPOS teslim satırının "Kime"si (`cash_outs.store`) yapar, gün görünümünde teslimi kişi kişi döker, altın kopyası yeni (#144, birleşti). Okumayan sürüm alanı atar, gün reddedilmez |
| Birleşti | cok-sube-kasa (B2, kasa) + lafmaliyet (çok şube, göç 0099) | Çok şubeli kasa (§4c): şubesiz yeni kurulum, eski kasa `marina`, şubeye bağlı senkronun beklemesi, devirde `?sube` ve yankı denetimi, `wrong_branch` günde bir; panel şubeyi kasanın anahtarından tanır |
| Bu dal | acilis-ladmin-girisi (K5, kasa) + lafmaliyet P-B2 | Kasa açılışı (§4d): yeni kasada ladmin girişi, şube seçimi, ilk personel; kurulu şube seçilemez |
| Bu dal | panel-menu-esitleme (K2, kasa) + lafmaliyet#231 (P2, birleşti) | Menü Asil yönetim panelinden de (§4e): panel menü eşitlemesi, `karma` kipi, bağlantı yanıtındaki `menu` alanı, durum kartı; kip `site` iken istek yok |
| Faz 2 | laffogato F2 + asilpos L5 | Kasada ödenen site siparişinin adisyona aktarılması (bugün §8'deki personel yordamı; `paidAtTill` ile AsilPOS onu bara düşürmez) |
| Faz 2 | laffogato | Kasada damga (M2M) ucu |

## 7. Yazarkasa POS (ÖKC) bağlantısı

Mali fiş ÖKC'den kesilir; AsilPOS adisyonu cihaza "sepet" olarak gönderir, ödeme ve fiş cihazda olur, sonuç
(Z no, fiş no, ödeme kalemleri) AsilPOS'a döner ve adisyonun ödemesi olarak kaydedilir. Ayrıntı:
`docs/04-YAZARKASA.md`.

## 8. Açılış sırası

Sahibin istediği tek liste (26 Ekim 2026). lafmaliyet deposunda `docs/ASILPOS.md` › "Açılış sırası" aynı adımlardır:
**1. anahtarlar → 2. deneme gönderimi → 3. geçiş günü**; aşağıdakiler her adımın AsilPOS tarafındaki ayrıntısıdır.
PR'ların birleşip yayına çıkması hiçbir şeyi açmaz: anahtar, `.env` ve geçiş günü yokken laffogato, lafmaliyet ve
AsilPOS bugünkü gibi çalışır, kasa ModPOS'tur.

**Ön koşul.** AsilPOS (L1-L4), lafmaliyet (B07-B08; B09-B11 durumu §6) ve laffogato (F1) birleşmiş ve yayında (durum
§6); AsilPOS kafe bilgisayarına kurulmuş. Anahtarlar **en erken lafmaliyet B07 yayındayken** girilir: o sürümden önce
lafmaliyet Kasa formu AsilPOS gününü geçiş günü olmadan gösterirdi.

1. **Anahtarlar**
   - lafmaliyet Production (Vercel): `ASILPOS_SYNC_SECRET` (eski adıyla `LAFPOS_SYNC_SECRET`), en az 32 karakter (`openssl rand -base64 48`); paneli
     yeniden yayınlayın.
   - laffogato Production: `LAFPOS_SYNC_SECRET`, **ayrı bir değer**. İki projenin değerleri ayrıdır (panelde yeni ad,
     eski adı da okunur; sitede ad değişikliğinden önceki ad); ikisi de sitenin `KARAOKE_SYNC_SECRET`'ından ayrıdır
     (aynıysa site ve panel AsilPOS'u kabul etmez).
   - AsilPOS `.env` (Windows kurulumunda Başlat › AsilPOS › AsilPOS ayarları, `ayarlar.env`), şimdilik yalnız
     lafmaliyet satırları: `LAFMALIYET_URL=https://ladmin.laffogato.net`, `LAFMALIYET_SYNC_SECRET` = panelin
     `ASILPOS_SYNC_SECRET`'ı (eski adıyla `LAFPOS_SYNC_SECRET`; `server/env-config.ts`). Kurulum modundayken bunlar güvenlidir: gün gitmez (§4.3),
     yalnız maliyet okuma çalışır (gün sonunda ve "Maliyetleri çek"; yazmayan imzalı GET). İsteğe bağlı AsilPOS Uzaktan: `ASILPOS_CLOUD_URL`,
     `ASILPOS_CLOUD_SECRET`.
   - **Şube:** site şubelidir (§2 "Şube"); Marina kasasının Şube kimliği `marina` kalır (sitenin `LAFPOS_BRANCHES`
     varsayılanı da `marina`). Anahtar girilince kasa yalnız Marina'nın siparişlerini, çağrılarını ve Satışta'sını
     okur ve yazar; Tuzla'nınkine dokunmaz.
   - Site satırları (`LAFFOGATO_URL`, `LAFFOGATO_SYNC_SECRET`) bu adımda **girilmez**, 2. adımın başında girilir:
     girildiği andan itibaren AsilPOS'taki Tükendi / Satışa aç ve online sipariş aşamaları canlı siteyi ve uygulamayı
     değiştirir, kurulum modunda da. `scripts/vercel/baglanti-kur.sh` anahtarları üretip üç projeye yazar ve kafeye
     girecek satırları bir dosyaya döker; site satırlarını o dosyadan 2. adımda alın.
   - Panelin `KARAOKE_SYNC_SECRET`'ı kafe makinesine konmaz (laffogato `docs/LAFPOS.md`).
2. **Deneme gönderimi**
   - Eğitim bitti: AsilPOS'ta "Denemeyi bitir, gerçek kullanıma başla" (§4.3) yapıldı; kurulum modu kapalı, Yönetim ›
     Yazarkasa POS **`kapali`** (eğitim simülatörü değil). ModPOS'la paralel deneme gününde `kapali` kalır, mali fişi ModPOS
     keser; `tokenx` ancak geçiş gününden itibaren ve Token'ın test ortamından sonra açılır (`docs/04-YAZARKASA.md`).
     Simülatörde kalan gün eğitim günüdür ve hiç gitmez (§4.3).
   - Şimdi site satırları AsilPOS `.env`'ine girilir: `LAFFOGATO_URL=https://laffogato.net` (varsayılanı yok),
     `LAFFOGATO_SYNC_SECRET` = sitenin `LAFPOS_SYNC_SECRET`'ı; AsilPOS yeniden başlatılır.
   - Yönetim › Site ve lafmaliyet › "Maliyetleri çek" 200 döner: imza ve saat çalışıyor. Kart "Kurulum modu" demiyor.
   - Karaoke (§2.4): karaoke odasının adisyonunda oda kutusu bugünün site rezervasyonlarını gösterir ("site karaokeyi
     AsilPOS'a açmadı" diyorsa sitenin `LAFPOS_SYNC_SECRET`'ı ile `LAFFOGATO_SYNC_SECRET` aynı değil). Yönetim › Masa
     planı'nda saat ücreti uyarısı yoksa odanın ücreti sitedekiyle aynıdır.
   - Gerçek bir gün AsilPOS'ta (kurulum modu kapandıktan sonra) açılıp kapatılır (ModPOS'la paralel olabilir).
     lafmaliyet Ayarlar › AsilPOS (kasa)'da gün **Deneme** görünür, yanıt `counted: false`; AsilPOS Site ve lafmaliyet'te
     "lafmaliyet … gününü saymıyor: geçiş günü seçilmedi". Başka hiçbir ekranda görünmez. Retler iki kartta da
     görünür.
   - Eşleşmeyen ürünler (iki kartta da listelenir): lafmaliyet'te **Bağla** ya da Ürünler › Site menüsü'nde sitenin
     kalemine bağlanır; "Yalnız sitede" boşlukları satılan her kalem için kapanır. Liste öneridir, ön koşul değil.
   - Yalnız ModPOS'ta satılan ürünler (Su (PET), Kuzu Kulağı, Ice Caramel Latte …) için karar: siteye eklenir
     (tercih) ya da AsilPOS yerel ürünü olur, `posName` = eski ModPOS adı.
   - AsilPOS Yönetim › Ödeme türleri'nde yemek kartı ve platform kanalları (`pluxee` … `yemeksepeti` …) seçili.
   - Eğitim günleri lafmaliyet'e gitmez (§4.3); "Denemeyi bitir" onları AsilPOS'tan da siler (öncesinde yedek). Veri
     klasörü silinmez (kurulumu da siler, AsilPOS deneme moduna döner). lafmaliyet kartında yine de bir eğitim günü görünürse orada silinir.
3. **Geçiş günü**
   - lafmaliyet Ayarlar › AsilPOS (kasa) › AsilPOS'a geçiş günü girilir (tercihen ayın 1'i). Ay ortasıysa o ayın
     ModPOS ürün listesi geçiş gününden önceki günler için Satışlar'a yüklenir (1-9 Kasım; yükleme o güne kırpar).
   - AsilPOS geçiş gününü bir sonraki gün sonunun yanıtından öğrenir (Site ve lafmaliyet'te yazar, "Geçmiş günler"in
     varsayılan başlangıcı olur). Geçiş gününden bu yana kapanmış ama gitmemiş gün varsa "Geçmiş günleri gönder" (§4.4);
     eğitim günlerini atlar.
   - Yazarkasa gerçek fişe geçecekse Yönetim › Yazarkasa POS `tokenx` (Token'ın test ortamında denendikten sonra).
   - **İlk Z numarası:** ModPOS'ta son gün sonu alındıktan sonra, geçiş günü AsilPOS'ta gün açılmadan önce Yönetim ›
     Ayarlar › Kasa ve gün › İlk Z numarası = ModPOS'un son Z numarası + 1 (son Z 1200 ise 1201); Z zinciri, dolayısıyla
     Kasa raporunun Z no'su ModPOS'unkinden devam eder. Açılan günün Z'si kayıtlı en büyük Z + 1'dir, ilk Z numarası daha
     büyükse odur (`shared/z-no.ts`): ayar yalnız yukarı doğru etkiler, kayıtlı günlerin numarası değişmez (eğitim ve
     deneme günleri de zincirdedir), geçmiş gün yeniden gönderilince `z_conflict` çıkmaz. Son Z ve altı reddedilir
     (422 `z_start_low`, "Z numarası geri alınamaz; son Z N"); boşaltmak zinciri geri almaz. Yalnız ayar yetkisiyle
     (`ayar.yonet`) değişir, denetim kaydına uyarı olarak düşer (`settings.z_start`, eski → yeni). Alanın altında son Z
     ve sıradaki günün Z'si yazar.
   - İlk gün: AsilPOS'ta gün sonu → lafmaliyet kartında gün, `counted: true`; Kasa raporu kendiliğinden dolu, banka
     POS ve yazarkasa Z eklenip gönderilir; Kasadaki fiyatlar kaybolur.

**Personel yordamı** (kod değil): uygulama / web siparişi kasada nakit ya da kartla ödenirse sitede "Ödendi"
işaretlenir ve AsilPOS'ta normal adisyon olarak çalınır, bugün ModPOS'ta olduğu gibi (site onu `counter` sayıp online
cirodan ve tüketim satırlarından çıkarır, çift sayım olmaz; otomatik aktarım Faz 2). Site `paidAtTill` gönderince
AsilPOS o siparişi "sitede ödendi" diye yazmaz ve bara düşürmez, yalnız "#N kasada ödendi; adisyon olarak çalın" uyarısı
verir: bara tek fiş, Z'ye tek satış gider (§2.3 "Kasada ödenen").

**Geri almak:** lafmaliyet'te geçiş gününü boşaltmak her şeyi ModPOS'a döndürür, hiçbir kayıt silinmez. AsilPOS
`.env`'deki satırları silmek (ya da başına `#`) bağlantıyı kapatır; AsilPOS yeniden başlayınca dışarıya istek gitmez.
