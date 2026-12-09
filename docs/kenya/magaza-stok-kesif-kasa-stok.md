> **Ek (çalışma belgesi, 9 Aralık 2026).** Tasarımın dayandığı keşif raporu; bağlayıcı olan plandır.

# Keşif: kasada ürün, barkod ve stok (sahibin 9 Aralık isteği için)

Yalnız okundu, hiçbir dosya değişmedi. Kasa: `kasa deposu`, dal `para-bicimi` (`85f7be0`; `profil-seviyesi`
bunun atası, ürün/stok dosyalarında ikisi aynı). Plan: `docs/09-KENYA-PERAKENDE.md` (dal
plan dalı). Panelden yalnız karşılaştırma için birkaç dosya okundu (`panel deposu`, dal
`kp8-gun-para-birimi`). Yollar aksi yazılmadıkça kasa deposuna göredir.

## Kısa özet

1. **Barkod alanı var ama işlevi yok gibi.** `products.barcode` serbest metin, dizinsiz ve tekil değil. Yalnız elle
   girilir ve ad aramasına eklenen bir sözcük gibi aranır (alt dize). Okuyucu desteği yok: okutunca ürün eklenmez,
   kamerayla okutma da yok. Panelden gelen menü kaleminde barkod gelmez.
2. **Kasada stok yok.** Stok tablosu, hareket, sayım, mal kabul yok. Olanlar: günlük porsiyon sayacı, Tükendi
   işaretleri (86 listesi) ve panele faturasız mal girişi. Mal girişinde kasa yalnız istemcidir: girişi panelin
   hammadde defterine yazar.
3. **Panelden kasaya stok verisi ya da komut inmiyor.** Panelden kasaya gelen her şeyi kasa kendisi çekiyor (menü,
   profil, özellik, malzeme listesi). Uzaktan'ın komut beyaz listesinde stokla ilgili komut yok. Panelin kasaya
   açık ucu yalnız güncelleme ve sabitleme işlemlerini yapıyor. Kasadan panele giden gün yükünde satış satırı var ama
   stok, sayım ya da barkod yok.
4. **Planda stoğun sahibi kasa (K3).** Sayım ve mal kabul ekranları kasada (KP-16), panel yalnız özeti gösteriyor
   (KP-24). Bu, sahibin 9 Aralık sözüyle ("panelde barkodla sayıyorlar"; plandaki karar 8) çelişiyor. Kasanın kendi
   entegrasyon sözleşmesiyle de çelişiyor: `docs/03-ENTEGRASYON.md:21` "stok lafmaliyet'te, AsilPOS kopyalamaz" diyor.
5. **Telefonla sayım kasanın arayüzünden yapılabilir ama yalnız el okuyucusuyla.** Telefon kasaya yerel ağda `http://`
   ile bağlanıyor. `http` güvenli bağlam sayılmadığı için tarayıcı kamerayı açmaz, yani telefon kamerasıyla barkod
   okunmaz. Telefona Bluetooth ile bağlanan, klavye gibi yazan okuyucu çalışır. Panel `https` olduğundan orada
   telefon kamerasıyla okutmak mümkün.

---

## 1. Ürün modeli, arama ve barkod okuyucu

### 1.1 Şema

- `server/db/schema.ts:182-248` `products`: ad, kısa ad, fiyat (M ve L), `kdvRate`, `active` ve `soldOutBy`
  (Tükendi), `hidden`, `portionsLeft`, `cost`, kaynak alanları (`extSource`, `extId`, `siteMenuId`, `extRev`,
  `extRemovedAt`).
- **`barcode: text('barcode')`** (`schema.ts:214`; ilk göç `drizzle/0000_ilk_sema.sql:342`). Üstünde **dizin yok,
  tekillik yok**: dizinler yalnız `products_ext_idx`, `products_site_menu_idx` ve `products_category_idx`
  (`schema.ts:243-247`). Aynı barkod iki üründe olabilir.
- **Olmayan alanlar:** `sku`, grup kodu, renk ve ebat gibi nitelikler, satış birimi, liste fiyatı, vergi kodu
  (KP-13'te planlı). Varyant da yok.
- Ürünle ilgili başka tablolar: `categories` (`schema.ts:162`), `option_groups`, `option_items` ve
  `product_option_groups` (`250-306`), `happy_hours` (`308`). Hepsi kafeye göre kurulmuş.

### 1.2 Barkodun girilmesi ve taşınması

- Yönetim › Ürünler formunda serbest metin: `src/pages/admin/MenuAdmin.tsx:873-874` (alan "Barkod"). Sunucuda
  `server/routes/admin.ts:152` doğruluyor: `z.string().max(40).nullish()`. Biçim (EAN-13 sağlama hanesi gibi) ve
  tekillik denetimi yok.
- Açılış verisinde istemciye gidiyor: `server/services/bootstrap.ts:55`, `shared/types.ts:116`.
- **Panel menüsünde barkod yok.** Panel kaleminin alanları `server/sync/panel-menu.ts:290-308` (`PanelKalemi`: id,
  rev, ad, kategori, kdv, fiyat, L fiyat, onMenu, sıra, siteMenuId, hizmet, görsel). `kalemOku` (`383-429`) barkodu
  okumuyor. Panelden gelen üründe barkod kasada elle girilebiliyor: barkod, panelin sahip olduğu alanlar arasında
  değil (`panel-menu.ts:271-278`). KP-22 barkodu menü kalemine eklemeyi planlıyor (sözleşme taslağı:
  lafpos-belge `docs/03-ENTEGRASYON.md:2991`).
- Yan bulgu: `PANEL_KDV = [0, 1, 10, 20]` (`panel-menu.ts:80`, denetim `400`). Bu yüzden %16 KDV'li Kenya kalemi
  bugün atlanır. Plan bunu KP-22'de profilden okumaya bağlamış.
- Yazarkasa (Token) sepet türünde `barcode?` alanı var (`server/okc/tokenx.ts:32`) ama hiçbir yerde doldurulmuyor.

### 1.3 Ürün arama

- `shared/urun-arama.ts:66`: barkod, aranan metne eklenen bir sözcük gibi duruyor
  (`hay = ad + kısa ad + barkod`). `searchProducts` (`122-148`) alt dizeyle arıyor (`hay(p).includes(v)`, `138`).
  **Tam barkod eşleşmesi önce gelmiyor**: "868" yazmak, bu önekle başlayan bütün barkodlu ürünleri getirir.
  Benzer sonuç önerisi (yazım hatası toleransı) barkodda da çalışır.
- Arama tarayıcıda, bütün menü üstünde yapılıyor (`src/pages/order/ProductPanel.tsx:88`). Bütün ürünler açılışta tek
  seferde iniyor (`bootstrap.ts:33-34`, `142`). 3.500 ile 10.000 ürünlük katalogda bu yöntem ölçülmedi (KP-14).
- Boş sonuç metni barkoddan söz ediyor: `ProductPanel.tsx:208` "Adın, kısa adın ya da barkodun bir bölümünü yazın".

### 1.4 Barkod okuyucu (klavye gibi yazan)

- **Okuyucuya özel dinleyici yok.** Sayfaya bağlı tuş dinleyicilerinin hiçbiri okuyucu için değil. Satış ekranındaki
  tek dinleyici `/` tuşuyla aramaya odaklanıyor (`ProductPanel.tsx:61-73`).
- Okutulan barkod o an odakta hangi alan varsa oraya yazılıyor:
  - Arama alanı odaktaysa liste süzülüyor. Okuyucunun gönderdiği Enter hiçbir iş yapmıyor: `SearchInput`
    yalnız Escape'i karşılıyor (`src/components/ui/Field.tsx:180-187`). Yani **ürün kendiliğinden sepete eklenmiyor**.
  - Odakta alan yoksa yazılan kayboluyor.
- **Kamerayla okutma yok.** Depoda `getUserMedia`, `BarcodeDetector`, zxing ya da quagga geçmiyor.
- Donanım tarafı düşünülmüş: müşteri ekranı açılınca odak yeniden kasa penceresine dönüyor, "klavye ve barkod
  okuyucu kasaya yazsın" diye (`docs/05-KASA-BILGISAYARI.md:285`, `scripts/kasa/windows/kurulum/kasa-yazici.ps1:1144`).
- Masasız satış ekranı var (`/satis`, `src/App.tsx:140`). KP-15 barkoda öncelik veren yeni bir ekranı bunun
  servisleri üstüne kurmayı planlıyor.

## 2. Stok: bugün ne var

| Konu | Bugün | Kanıt |
| --- | --- | --- |
| Stok tablosu ve hareket defteri | **Yok** (şemada 31 tablo var, hiçbiri stok değil) | `server/db/schema.ts` tablo listesi `23-973` |
| Porsiyon sayacı | Ürün başına günlük sayaç. Satış aynı veritabanı işleminde düşürüyor, 0'a inince ürün Tükendi oluyor. İptalde geri ekleniyor. Yönetim'den dolduruluyor. Bir stok defteri değil: tarih yok, hareket yok, kim değiştirdi yok | `schema.ts:219-220`; `server/services/orders.ts:438-442` (düşme), `599-607` (iptalde geri); `server/routes/admin.ts:324-341` (doldurma, denetim kaydıyla) |
| "Stokta yok" (86 listesi) | Ürünün Tükendi'si (`active` + `soldOutBy`: kasa ya da site) ve seçeneğin Tükendi'si (`option_items.soldOut`). Uzaktan'dan da açılıp kapanıyor (`urun.satis`, `secenek.satis`) | `schema.ts:201-207`, `289`; `shared/tukendi.ts`; `src/components/SoldOutDialog.tsx`; `shared/kontrol.ts:37-38` |
| Zayi | Satışı ciro dışında kapatma türü. Gün yüküyle panele gidiyor; stok hareketi değil | `shared/comp.ts:10-20`; `server/sync/lafmaliyet.ts:490` |
| Mal kabul | **Kasada defter yok.** "Mal girişi" ekranı yalnız panelin stoğuna yazıyor: malzeme listesini panelden alıyor (hammadde, KG ya da LT gibi birimlerle; fiyat yok), girişi giden kutusundan imzalı istekle panele yolluyor. Barkod ve ürün kavramı yok. Yalnız panele bağlı kasada görünüyor; `stok.yonet` yetkisi istiyor | `server/sync/stok-girisi.ts:16-34`, `91-114`, `252-305`; `shared/stok-girisi.ts:10-15`; `src/pages/admin/MalGirisiAdmin.tsx`; `src/components/admin/sections.ts:34` |
| Sayım | **Kasada yok.** `shiftCounts` kasa (nakit) sayımı, mal sayımı değil. Mal sayımı panelde: "Stok sayımı" ve "Eldeki stok", hammadde ve reçete üstünde, en eski partiden düşen defter, mühürlü dönemlerle | `schema.ts:453-456`; panel: `docs/STOK-DEFTERI.md:1-30`, `src/app/panel/sayim/*`; kasanın metninde de geçiyor: `shared/stok-girisi.ts:72-77` ("Stok sayımı › Mal girişi") |
| Kimin malı (sözleşme) | "Reçete, hammadde, maliyet, **stok**, tedarikçi, cari: lafmaliyet. AsilPOS kopyalamaz" | `docs/03-ENTEGRASYON.md:21` |

Şube profili `ozellikler` alanında `barkod` ve `stok` kimliklerini saklıyor ama kasada bunları okuyan kod yok
(`shared/profil.ts:44-45`, `103`). Profil seviyesi bugün 2 (`shared/profil.ts:157`). Kural: stok davranışını profile
bağlayan PR bu seviyeyi bir artırır (`148-150`; plan §3.3 kural 3).

## 3. Panel ile kasa arasındaki akışlar

### 3.1 Panelden kasaya (hepsini kasa çekiyor, panel itmiyor)

- **Menü** (`server/sync/panel-menu.ts`): yalnız değişen işaret görülünce çekiliyor (AGENTS kural 6). Kalemde stok,
  barkod ve birim yok (§1.2).
- **Profil** (`server/sync/panel-profil.ts`) ve **özellikler** (`server/sync/panel-ozellikler.ts:9-36`; bugün yalnız
  `garson`): kurulum ve açılış yanıtlarından, bir de 10 dakikada bir sorulan bağlantı sorusundan.
- **Malzeme listesi** (`stok-girisi.ts:91-134`): yalnız ekran açılınca, en sık 5 dakikada bir.
- Ayrıca maliyetler (`lafmaliyet.ts:1642-1686`), devir (`1784-1823`), gider kategorileri (`1839-1882`), personel
  (`server/sync/lafmaliyet-personel.ts`).

### 3.2 Kasadan panele

- **Gün yükü** satırı (`lafmaliyet.ts:204-225`, gövde `625`): `posName`, `siteMenuId`, `slot`, `qty`, `revenue`,
  `gross`, `isService`, `isAddon`, `saleItemId`, `listPrices`. Ayrıca ikram, ödenmez ve zayi satırları. **Stok, sayım
  ve barkod yok.** Panel stoğu bu satış satırlarından reçeteyle düşüyor. Kafede bu yeterli; perakendede her satır
  tek ürünü bire bir düşürür.
- KP-1 taslağının eklemeyi planladığı alanlar: satırda `perakendeId` ve `barcode` (KP-20b), satışta `kanal`
  (lafpos-belge `docs/03-ENTEGRASYON.md:2989-2990`). Stok özeti alanı sözleşmede adlandırılmamış; KP-24'e bırakılmış.
- **Mal girişi** `POST /api/panel/pos/stok/giris` (`stok-girisi.ts:36-37`).

### 3.3 Panelden kasaya komut yolu

- **AsilPOS Uzaktan komutları:** beyaz listede 22 tür var (`shared/kontrol.ts:29`). Ürünün satışta olup olmadığı,
  ürün ekleme ve düzenleme, gün sonu gibi işler. **Stok, sayım ya da barkod komutu yok.** `UrunEkle` ve
  `UrunDuzenle` barkod da taşımıyor (`kontrol.ts:124-153`).
  - Komut buluttaki kuyruğa giriyor, kasa onu Merkez nabzıyla alıyor. Nabız 5 dakikada bir
    (`server/sync/merkez.ts:41`); komut gelince 10 dakika boyunca dakikada bir.
  - Sınırlar: kuyrukta en çok 50, saatte en çok 120 komut, ömür 24 saat (`kontrol.ts:629-643`); kasanın özeti en
    çok 64 KB (`26`).
- **Panelin kasa ucu** `api/_panel-kasa.ts:25-29`: yalnız `liste`, `simdi-guncelle`, `sabitle`, `sabit-kaldir`
  işlemleri var. Komut "Asil yönetim paneli" adına Uzaktan kuyruğuna giriyor, ama yalnız sürüm işleri için.
- **Sonuç:** panelde yapılan bir sayımı kasaya indirmek için bugün hazır bir yol yok. Üç seçenek var:
  - yeni bir komut türü (Uzaktan kuyruğu: boyut ve saatlik sınırla, bulutun imzasıyla);
  - yeni bir çekme ucu (var olan 10 dakikalık sorunun işaretine bağlanır; AGENTS kural 6 ve `docs/03-ENTEGRASYON.md`
    §5'in bütçe tablosuna eklenmesi gerekir);
  - sayımı kasada tutmak.

## 4. Planın stok satırları: sahibi kim, sayım nerede

| Görev | Depo | Planın dediği | Sayım ve mal kabul nerede |
| --- | --- | --- | --- |
| K3 (`:182`), §3.2 (`:235`) | — | Stoğun sahibi kasa. "Satış, iade, mal kabul, sayım kasada → gün sonuyla panele özet" | Kasa |
| KP-13 (`:346`) | kasa | `sku`, grup, nitelikler, birim, liste fiyatı, barkod dizini | — |
| KP-14 (`:347`) | kasa | Barkodla ürün ucu, sunucuda arama, büyük katalog ölçümü | — |
| KP-15 (`:348`) | kasa | Okut ve satıra ekle; "odak nerede olursa olsun ürün eklenir" | — |
| KP-16 (`:349`) | kasa | (a) hareket tablosu; (b) **mal kabul ve sayım ekranları**, açılış sayımı dosyadan; (c) stok raporu, "stok yetersizse satma" | **Kasa** |
| KP-20 (`:353`) | panel | Perakende kataloğu (barkod şubede tekil, alış maliyeti) | — |
| KP-21 (`:355`) | panel | Dosyadan toplu aktarma, EAN-13 sağlaması | — |
| KP-22 (`:356`) | panel + kasa | Menü kaleminde barkod, SKU ve öteki alanlar, kasaya iniyor | — |
| KP-23 (`:357`) | panel | Perakende ürün ekranı (stok ve sayım yok) | — |
| KP-24 (`:358`) | kasa + panel | Kasa gün sonunda stok özetini yolluyor; panelde **salt okunur** stok ekranı (kalan, tükenen, hareket toplamı) | Panel yalnız gösteriyor |

### 4.1 Sahibin isteğiyle çelişen ya da eksik kalan yerler

1. **Sayım yeri çelişiyor.** Planda sayım yalnız kasada (KP-16b), panel yalnız özet görüyor (KP-24). Sahibin sözü ve
   plandaki karar 8 (`:36-37`) ise şöyle: "Panelin perakende şubedeki ekranları (ürün, mal kabul, stok, sayım) buna
   göre tasarlanır". Plan bunu kendisi de not etmiş: görev satırları henüz güncellenmedi (`:41`).
2. **K3 sözleşmeyle çelişiyor.** `docs/03-ENTEGRASYON.md:21` "stok lafmaliyet'te, AsilPOS kopyalamaz" diyor. K3 bunu
   perakende için tersine çeviriyor ama sözleşmede bu istisna yazılı değil. Panelde de olgun bir stok defteri var
   (eldeki stok, en eski partiden çıkış, sayım, mal girişi, mühürlü dönem; panel `docs/STOK-DEFTERI.md`). Bu defter
   hammaddeye ve reçeteye göre kurulu, ürüne göre değil.
3. **Barkodla sayımın modeli hiçbir görevde yok.** Eksikler:
   - sayım oturumu: başlat, okut ve adet artsın, elle adet, bitir, fark raporu, onay;
   - kör sayım: sayan kişi beklenen miktarı görmez. Panel bu ilkeyi hammaddede zaten kullanıyor
     (`STOK-DEFTERI.md` "sayım kör kalır"); kasadaki eşi kör kasa (`kasa.rakam`);
   - birden çok telefonla aynı anda raf raf sayım;
   - sayım sürerken satış: sayım anının kesiti nasıl alınır;
   - bilinmeyen barkod ("listede yok" listesi);
   - kısmi sayım (bir kategori ya da raf) ile tam sayımın farkı.
4. **Mal kabulde barkod yok.** KP-16b mal kabulün kaynağını (ithalat ve fatura numarası) yazıyor ama okutarak kabulü
   yazmıyor. Bugünkü "Mal girişi" ekranı hammadde listesinden seçtiriyor.
5. **Etiket basma** (`etiket`, `:290`) katalogda var ama görevi yok. Barkodsuz ya da yerel ürün için barkod üretme de
   yok. Sahibe sorulan soru açık duruyor (`:512`).
6. **"Stok yetersizse satma" (KP-16c) ve stok nerede tutulmalı.** Bu kural kasada, internet olmadan çalışmak için
   stoğun kasada olmasını istiyor. Stok yalnız panelde tutulursa kasa satışları ancak gün sonunda bildirir: gün
   içinde panelin stoğu geride kalır.

### 4.2 Seçenekler (karar ana oturumun ve sahibin)

- **A. K3 kalır, sayım ekranı panelde de olur.** Defter kasada. Panelde okutularak yapılan sayım bitince kasaya
  "sayım düzeltmesi" olarak iner (yeni çekme ucu ya da komut, §3.3). Kasada da aynı ekran olur, internet yokken
  sayım yapılabilsin diye. Bedeli: iki yönlü eşitleme ve sayım anının saat farkı.
- **B. Defter panelde olur (K3 tersine döner).** Sayım, mal kabul ve stok panelin var olan defterine perakende ürün
  olarak eklenir. Kasa satışı gün yüküyle yollar. Bedeli: stok gün içinde geride kalır, "stok yetersizse satma"
  internetsiz çalışmaz, eTIMS stok bildirimi kasadan yapılacaksa veri panelden geri gelmek zorunda kalır.
- **C. Sayım kasada kalır, telefonlar kasaya yerel ağdan bağlanır** (§5). Plan bugün böyle. Ama sahibin "panelde
  sayıyorlar" sözünü karşılamaz.
- Sahibin sözünün öteki okunuşları:
  - "onlarda" panelin perakende sayfaları değil, **mağazanın bugünkü işleyişi** olabilir: Madame Coco bugün
    kullandığı sistemde barkodla sayıyor, buna bakın. Bu okunuşta sorulacak soru şu: bugün hangi yazılımı ve hangi
    cihazı (el terminali, telefon) kullanıyorlar?
  - "vs." mal kabulü, transferi ve etiketi de kapsıyor olabilir.

## 5. Telefonla sayım: kasanın telefon arayüzü

- **Nasıl bağlanıyor:** kasa sunucusu bütün ağ kartlarını dinliyor (`server/env-config.ts:12`, `HOST` varsayılanı
  `0.0.0.0`). Yönetim › Ağ ekranı yerel ağ adresini karekodla veriyor ("Tablet, garson telefonu":
  `src/pages/admin/NetworkAdmin.tsx:169-230`; adresler `server/lib/network.ts:15-26`). Dışarıdan Tailscale ile
  bağlanılıyor. Adres `http://192.168.x.x:port` biçiminde.
- **Kamera açılmaz.** `http` adres güvenli bağlam sayılmıyor. Kod bunu biliyor: pano (`src/lib/clipboard.ts:4-6`),
  `randomUUID` (`src/lib/requestId.ts:3`, `shared/stok-girisi.ts:62-63`), PWA (`src/lib/pwa.ts:58`). Tarayıcı
  `getUserMedia` ve `BarcodeDetector`'ı da yalnız güvenli bağlamda açar. Bu yüzden **kasanın yerel ağ sayfasında
  telefon kamerasıyla barkod okunmaz**. Çalışan yol telefona Bluetooth ile bağlanan, klavye gibi yazan okuyucu ya da
  okuyuculu bir el terminali (KP-39). Panel `https` olduğu için orada kamerayla okutmak mümkün.
- **Yetkiler:** `stok.yonet` ("Stok, reçete, sayım ve zayi", `shared/permissions.ts:43`) varsayılanda yalnız patron ve
  müdürde (`70-72`). Kasiyer ve garsonda yok (`73-88`). Sayım yapacak personel için ya ayrı bir yetki gerekir (ör.
  yalnız saydırıp beklenen miktarı göstermeyen bir "sayım" yetkisi) ya da rol ayarı. Bütün uçlar `requirePermission`
  ile korunuyor; mal girişinde `server/routes/sync.ts:450-471`.
- **Ekranlar:** Yönetim bölümleri telefonda çalışıyor. "Mal girişi" e2e taramasında var (`e2e/run.mjs:717`; AGENTS
  kural 10'daki telefon ve küçük telefon boyları). Malzeme arama, miktar, giden kutusu ve "Son girişler" düzeniyle
  `MalGirisiAdmin.tsx` bir sayım ekranı için hazır kalıp olabilir.
- **Kısıtlar:**
  - Telefonun aynı Wi-Fi'de olması ve kasa bilgisayarının açık olması gerekiyor (sunucu o bilgisayar).
  - Buna karşılık internet olmadan da çalışıyor; Kenya'da bu bir artı.
  - Açılış verisi bütün ürünleri telefona indiriyor (`bootstrap.ts:142`). 3.500 ile 10.000 üründe telefon için
    sunucuda barkod ucu gerekir (KP-14).

## 6. Fatura bağlantısıyla ilgili kasa notu

Kasada Paraşüt ya da başka bir muhasebe bağlantısı **yok** (`server`, `shared`, `src`, `api` içinde geçmiyor). Tek
dokunma noktası mal girişi listesindeki `faturali` bayrağı. Panel bunu "şubeye son 62 günde fatura geldi" diye
gönderiyor (`shared/stok-girisi.ts:21-22`, `server/sync/stok-girisi.ts:65`). Faturası panele gelmeyen Kenya
şubesinde bayrak `false` olur; o zaman "faturayla gelen malı yeniden girmeyin" uyarısı görünmez. Kasa tarafında
fatura bağlantısının isteğe bağlı olması için iş yok. İş panelde.
