# Kalan işler (devir notu)

Bitmiş işlerin anlatısı ve eski sürüm dökümleri `a8b4c5f` commit'indeki sürümde: `git show a8b4c5f:docs/KALANLAR.md`.
Komut ve yollardaki `<SABİT>` yer tutucusu `shared/eski-adlar.ts`'teki o sabitin değeriyle doldurulur (eski ad belgede
yazılmaz).

Bu dosya, işi başka bir oturumun (ya da başka bir Claude'un) kaldığı yerden sürdürmesi içindir. Önce `AGENTS.md`'yi
oku; kurallar orada. Bitirdiğin maddeyi buradan sil, yarım bıraktığını "Durum" satırıyla güncelle. Yalnız açık iş,
geçerli kural ve sahibin bekleyen kararı yazılır; bitmiş iş `CHANGELOG.md`'de ve git geçmişinde durur.

Son güncelleme: 13 Aralık 2026 (Kenya bölümü 10 Aralık).

## 0. Şu anki durum (13 Aralık 2026)

- **Main ve kanal:** 0.51.0 (13 Aralık 2026; kanalın sürümü: `curl -s https://<ALAN_ADI>/guncelleme/surum.json`).
  İki şubenin kasası Merkez'de "Otomatik"; kanalın en yeni sürümünü gün kapalıyken (gün sonunda hemen) kendisi kurar.
  Tuzla ve Marina ayrı denetlenir (Uzaktan › Merkez'de her kasanın sürümü).
- **Açık PR'lar:** #324 … #332, dokuz taslak; hepsi Kenya mağaza kuyruğu (ayrı oturum yürütür; aşağıda Kenya bölümü).
  Kafe tarafının işleri bu dosyanın §4'ünden, ayrı dal ve taslak PR'larla.
- **Birleştirme:** ana oturum yapar; kasada squash ve `--match-head-commit`, yalnız "denetim", "windows" ve "iz denetimi"
  yeşilken. Birbirinin üstüne açılmış PR'larda önceki squash olunca sıradakinde sürüm satırları çakışır: dalın tarafı
  alınır ve ağacın incelenmiş başla aynı kaldığı `git diff --stat <eski baş> HEAD` ile doğrulanır. Squash başlığı
  içerdiği bütün işleri söylemeli.
- **Elle ikiz "Uygula" (0.33.1):** bekleyen İKİZ-OTO onayı varken (ve onay kuyrukta kasaya giderken) arayüzde kapalı,
  bulutta ve kasada reddedilir (onay silinmez); yalnız notsuz kesin satırları uygular ve yalnız bunu özetinde bildiren
  kasada (`ikiz.elleNotsuz`) açıktır. Kasa 0.33.1'i kurana dek "Uygula" kapalı kalır (bulut 409 `kasa_eski`); kuru
  çalıştırma, "Geri al" ve İKİZ-OTO aynen çalışır. Kasa kanalın en yeni sürümünü yalnız Merkez'de güncelleme
  "Otomatik" iken kendisi kurar (sürüm sabitlenmemişse ve kanalın sürümü kasanın menü kipini biliyorsa); "Ben
  gönderince"de sahip Merkez'den gönderince kurar.
- **Sıra:** (1) Marina'da dışarıda kalan ikiz satırları: 0.40.0'dan (`ikiz-secenek-icerik` PR'ı) sonra yalnız kategori
  değişen ve siteli kopyada yalnız fazladan seçenek olan satırlar "Bilgi" notuyla toplu uygulanır (Marina 0.40.0'ı
  kurduktan sonra kuru çalıştırma yeniden yapılır, dağılım okunur). Dikkat notlu satırda notun nedeni giderilir (paket
  platformu eşlemesi siteli kopyaya, sipariş fişinin yeri, "ücret değişir" ya da yerelde olup siteli kopyada olmayan
  seçenekler; 0.42.0'dan beri fişin yeri ve paket eşlemesi Uzaktan'da ikiz satırındaki "Fişin yerini eşitle" ve "Paket
  eşlemesini siteli kopyaya taşı" düğmeleriyle, yalnız sahip), sonra "Uygula"; elle eşlenen satırda yerel kopyanın adı
  siteli kopyanınkiyle aynı yapılır, satır kesinleşir, sonra "Uygula". Bu ürünleri Yönetim › Ürünler'de elle gizleyip
  açmayın: Büyük boyu kapalı tutmaz (siteli kopyanın L'si satışa çıkar). Sahibin kaldırdığı ve KASA-TEMİZ ürünleri toplu
  gizlenmez, tek tek gizlenir → (2) Kasa Asistanı (`docs/ASISTAN-SES.md`): Uzaktan'daki yazılı sohbet, sahibin gördüğü
  görüşme geçmişi (0.50.0) ve kasanın içindeki yazılı asistan (0.51.0; "1 latte kredi kartı" satışı açar ve ödemeyi alır)
  ana dalda; üçü aynı ElevenLabs ajanını kullanır. Gerçek ElevenLabs'e karşı denendiği kayıtlı değil (testler sahte
  bağlantıyla); kalanlar KEL-2b (bas-konuş) ve KEL-3'ün telaffuz sözlüğü. Kasa içi asistan için yeni değer girilmez:
  kurulum betiği 0.51.0 ile bir kez yeniden çalıştırılır (kasa araçları ve istem izni), sonra kasada Yönetim › Ayarlar ›
  Kasa asistanı açılır (varsayılan kapalı). Asistan AsilPOS Uzaktan'ın Vercel projesinde beş değer girilmeden kapalı ve
  zararsızdır (`ELEVENLABS_API_KEY`, `ELEVENLABS_POS_AGENT_ID`, `AGENT_TOOL_SECRET`, `AGENT_SESSION_SECRET`,
  `ELEVENLABS_WEBHOOK_SECRET`; ajan ElevenLabs'te önceden açılır, kurulum betiği önce `--kuru` ile okunur; adımlar aynı
  belgede "Kurulum betiği"). Öneri: bas-konuş, yazılı sohbet gerçek anahtarlarla bir kez denendikten sonra yazılsın →
  (3) §4'teki işler. Her iş ayrı dal ve ayrı PR; dal adı `claude/` ile başlamaz.
- **Canlıda bakılacak:** Marina'nın yerel ikiz listesi (6 Aralık'taki kuru çalıştırmada 101 satır; 0.34.1'den beri liste
  Uzaktan'a eksiksiz gelir ve "Gün kapalıyken kendiliğinden uygula" onayı verilebilir) ve onayın sonucu Uzaktan › Marina ›
  Kasa › Yerel ikizler'de okunur. Onay beklerken elle "Uygula"ya basılmaz. GEÇİŞ Marina'nın ölçütleri lafmaliyet
  `KALANLAR.md` §4 › Ön koşul bekleyenler'de.
- **Sahipte:** Kasa Asistanının beş ortam değeri ve kurulum betiğinin 0.51.0 ile yeniden çalıştırılması (yukarıda); merkez penceresi ve ürün kartı logosunun görsel denetimi
  (MERKEZ-SURUM, LOGO-KART); işletme logosu taslağının onayı (§4).
- **Eşik (sahip, 4 Aralık 2026; tek değer %95, lafmaliyet `KALANLAR.md` §2):** 5 saatlik ya da haftalık sayaç %95'te her şey main'e: yeşil ve incelenmiş PR'lar
  birleşir, yarım iş "ARA KAYIT (yarım)" commit'iyle PR'da kalır, şubelere güncelleme gider, bu bölüm güncellenir.
  Koordinasyon notları: `~/Downloads/lafmaliyet-ekler/DURUM.md` ("[kasa]" satırları).
- **Menü kipi ve sürüm:** menüsü panelden gelen (kip `karma` ya da `panel`) kasada eski sürüme inmeden önce "Menüyü yine
  siteden al". Kipi bilmeyen sürüme inmeyi MO-51a engeller (`AGENTS.md` › Menü kipi seviyesi), ama koruma kipin
  uygulanışını değiştiren PR'ların `MENU_KIP_SEVIYESI`'yi artırmasına dayanır ve 0.4.1'den önceki kurulum dosyasını
  kapsamaz; kural yine "önce kip `karma`, sonra sürüm".

## Kenya perakende (Madame Coco): ana dalda olanlar ve kalanlar (11 Aralık 2026)

Plan ve görev tanımları: `docs/09-KENYA-PERAKENDE.md` (§4 görevler, §5.1 panelde para birimi sırası, Durum tablosu);
sözleşme: `docs/03-ENTEGRASYON.md` §4i. Bu bölüm yalnız "ne ana dalda, ne kaldı" kaydıdır.

**Kasada ana dalda (hepsi squash ile birleşti; kafe kasasında davranış aynı, sabit testlerle bağlı):**

| PR | İş | Sürüm |
| --- | --- | --- |
| #309 | Plan ve şube profili sözleşmesi (KP-1) | belge |
| #310 | Kart başka POS'tan çekildi (KP-41) | 0.43.0 |
| #312 | Dil seçimi TR / EN ve çeviri sözlüğü (KP-7) | 0.44.0 |
| #311, #313 | Şube profili: oku, sakla, uygula; profil seviyesi (KP-4) | — |
| #314, #315 | Para biçimi ve elle yazılmış para metinleri şube profilinden (KP-5) | 0.45.0 |
| #316 | Gün yükünde para birimi ve mobil para, kasanın payı (K1 … K4) | — |
| #317 | Vergi oranı listeleri tek kaynaktan ve profilden (KP-6a) | 0.45.1 |
| #318 | Mağaza ve yurt dışı ön ayarı: kapıların tek tablosu, kurulum temizliği (KP-12; profil seviyesi 6) | 0.46.0 |
| #319 | Mağaza ürün alanları: stok kodu, grup kodu, nitelikler, satış birimi, liste fiyatı (KP-13; göç 0032, yalnız ekleme) | 0.48.0 |

**Kasada dalda, PR'ı bekliyor** (birleşince yukarıdaki tabloya PR numarasıyla girer): `urun-alanlari-dil`, KP-13'ün ekran
metinleri ve sunucu hataları çeviri sözlüğünde (kural 8; 0.48.1).

**Panelde ana dalda:** şube tipi, profil yanıtları ve Yeni şube sihirbazı (KP-2, KP-3, KP-42 … KP-44; göç 0127), iş türüne
göre ekranlar (KP-10), para birimi sırasının P0 … P5 adımları. Açık: P6 (ekran dışı çıktılar). Yabancı para birimli şube
panelde henüz AÇILAMAZ (kapı kod sabiti; P9'da açılır), o şubenin günü henüz KABUL EDİLMEZ (P12).

**Kalanlar, sırayla (her biri ayrı dal ve PR):**

1. ~~**KP-13'ün ekran metinleri çeviri sözlüğüne** (kural 8)~~ **Dalda yazıldı** (0.48.1, dal `urun-alanlari-dil`): "Mağaza
   bilgileri" bölümü, listedeki ikincil satır ve arama, istemcinin iletileri, satış birimi adları sözlükte; sunucunun KP-13
   hataları Türkçe iletisi aynı kalarak istemcinin çevireceği alanları taşır (`kural`, `deger`, `urun`, `yer`). Kafe kasası
   aynı (`tests/urun-alanlari-tr.test.ts`). Ürünler ekranının geri kalanı KP-33'te; İngilizce mağaza kasasında bugün
   Türkçe kalanlar orada alınır: çekmecenin alt başlığındaki ve masaüstü kaynak süzgecindeki kaynak adı (liste satırı
   "Local" derken çekmece "Yerel"; aynı `magazaUrun.kaynak.*` anahtarları kullanılabilir, kafede Türkçesi aynı kalır),
   çekmecenin geri kalan alanları ve düğmeleri, kayıt bildirimi ("… kaydedildi"), satırdaki simgelerin erişilebilir adları
   ("POS’ta gizli", "Sık kullanılan"), liste başlığı, süzgeçler ve sayaç. KP-32'ye (sunucunun perakende hataları): Zod'un
   kendi sınır iletileri (dokuz nitelik, uzun ad; arayüzden tetiklenmez) ve `tam_birim` ("Liste fiyatı tam şilin olmalı";
   sözlükte yok, yalnız API'den). Ayrı küçük iş: Ürünler aramasının Türkçe yer tutucusu ("Ürün, barkod ya da stok kodu
   ara") en dar telefonda ve küçük kasa bilgisayarında, nitelik satırının Türkçe örnekleri ("Ad (ör. Renk)", "Değer (ör.
   Bej)") en dar telefonda kırpılıyor (ana dalda da böyle; İngilizceleri sığar ve mağaza taramasında denetlenir).
2. **KP-6b vergi kodu sütunu** yazıldı (aşağıda); panel eşi: hesap sözleşmesinin §6 eki lafmaliyet'e aynı baytla.
3. **KP-18 ödemede işlem kodu**, **KP-14 büyük katalog**, **KP-15a perakende satış ekranı**, **KP-16b panelden stok
   belgesi** ve **KP-17a günler arası iade** yazıldı (aşağıda). Sıradaki: **KP-15b** (beklet ve geri çağır, aynı grubun
   öbür renk ve ebatları, müşteri ve KRA PIN'i), stokta **KP-55 kasadan okutma** ve **KP-24 stok özeti**, **KP-17b değişim
   ve mağaza kredisi**, **KP-19 fiş**, **KP-32 ortak ekranların İngilizcesi**, **KP-25 demo ve e2e**.
4. **KP-11 Uzaktan'da kasa başına profil:** Uzaktan bugün kasanın profilini bilmiyor; mağaza kasası için masa, bar ve
   platform ekranlarını gösterir (kasa komutu reddeder ve denetim kaydına yazar), Kenya kasasına %16'lı ürün ekleyemez.
5. **Panel:** P6 → P7 (ad eşlemesinin şube ayrımı) → P8 → P9 (açılış kapısına KES) → P10 … P12; KP-51 (fatura bağlantısı
   kartı) ve KP-47 (barkod okuyucu bileşeni) araya alınabilir; perakende kataloğu KP-20'den başlar; mağaza stoğu (Dalga 2b)
   KP-20'den sonra.
6. **eTIMS (KRA) ertelendi:** ilk açılışta yok; eğitim kipinin tek okuma noktası `server/lib/settings.ts` `trainingMode`.

**KP-16a stok defteri (dal `stok-defteri`, kasa 0.49.0, profil seviyesi 7; henüz PR yok):** mağaza kasasında satış
kapanınca stok düşer, iptal, ödeme iptali, yeniden açma ve iadede aynı işlemde geri gelir, hasarlı iade dönmez; Yönetim ›
Stok salt okunur (bakiye, okuyucuyla arama, hareket geçmişi). Kafe kasasında hiçbir şey değişmez (`docs/03-ENTEGRASYON.md`
§4k). Kalan: KP-16b (panel belgesi; `stock_docs_applied` ve `effective_at` hazır), kasiyerin stok görmesi sahibin
kararında (§9 soru 16), eksi bakiyede satışı durdurma KP-16c. Defter stoğun açıldığı anda başlar: o an kapanmış satış
(stok kapalıyken ya da 0.48 ile) gün yeniden açılıp iade ya da ödeme düzeltmesi görse de deftere yazılmaz; rafa dönen
iade sayımla düzelir (KP-16b'nin açılış sayımı).

**KP-6b vergi kodu (dal `vergi-kodu`, `stok-defteri`'nin üstünde; kasa 0.50.0, profil seviyesi 8, göç 0034; henüz PR yok):**
ürün ve kalemde `tax_code` (yalnız profilinde vergi bölümü olan kasada yazılır); kalemin kodu satışta donar, kopyalanan
kalem (bölme, taşıma, iptal, iade) kodu taşır. KDV dökümü (adisyon, gün sonu, Raporlar, X ve Z fişi, panele gün yükü
`z.vat[].code`, Uzaktan raporunun beşinci öğesi) oran ve kod başına: Kenya'da %16, %0 ve muaf ayrı satır. Ürün ekranı
Kenya'da oran yerine kod seçer; kodsuz ürün ve panelden kodsuz gelen kalem orandan çözülür (`shared/vergi.ts` `vergiKodu`).
Türkiye'nin dökümü, fişi, Z'si ve gün yükü aynı (`tests/vergi-kodu-tr-sabit.test.ts`, taban dalda üretildi). İnceleme
düzeltmeleri: oranı profilde olmayan ürün (%10) kodsuz kalır ("B %10" satırı yok), gün sonunun yerel ürün listesi kodu
taşır ve ikiz planı kodu farklı kopyayı uygulamaz, profilden düşen muaf kod aynı orandaki muaf koda taşınır (denetimde),
eski Z'nin muaf satırı işaretli, Türkiye'de biçimsiz kod alanı yok sayılır. Kalan: panel
eşi (hesap sözleşmesi §6'nın eki ve SHA, gün yükünde `code`'u okuma, "Panele al"da kalemin kodunu yerel ürün listesinin
`taxCode`'undan alma), KP-22 (panel kalemde `taxCode` gönderir; kasa hazır),
KP-11 (Uzaktan'ın ürün komutunda kod seçimi ve dökümü kod başına göstermesi; bugün Uzaktan oranla yazar, kasa kodu
orandan çözer, muaf kod korunur), KP-19 (fişin "KDV oranı / matrah" başlığının İngilizcesi).

**KP-18 ödemede işlem kodu (dal `islem-kodu`, `vergi-kodu`'nun üstünde; kasa 0.51.0, profil seviyesi 9, göç 0035; henüz
PR yok):** ödeme türünde `reference` ayarı (sorulmaz, isteğe bağlı, zorunlu) ve ödemede `reference`; yalnız profili
varsayılan olmayan kasada okunur, Türkiye'de gelen kod ve ayar yok sayılır, hiçbir yanıtta anahtar yok
(`tests/islem-kodu-tr-sabit.test.ts`, taban dalda üretildi). Kod boşluksuz büyük harfle saklanır: M-Pesa'da tam 10 harf ve
rakam, öbür türlerde 4–20 harf, rakam ya da tire. Aynı cinste iptal edilmemiş ödemeler arasında tekil (M-Pesa bütün
geçmişte, kart ve öbürleri aynı iş gününde); denetim yazımla aynı işlemde. Kodun sorulduğu ödemeye türün cinsi donar
(`payment_reference_kinds`, kod girilmese de; ödemede boş metin): türün cinsi ya da ayarı sonradan değişse de geçmiş ödeme başka cinse
taşınmaz, kapanmış günün listesi değişmez; tür bugün kod sormasa da o günün listesi görünür. İkinci kullanım 409 `reference_taken` (önceki
kullanımın saati, tutarı ve satış numarası; kasiyer adı yok); "Yine de kullan" `odeme.iade` ya da yetkili PIN'i ister ve
denetim kaydına `payment.reference_reuse` yazar; ödeme iptali kodu serbest bırakır. Yollar: ödeme (tam, kısmi, kalem, pay,
yeniden deneme), kalem iadesinin yeniden yazdığı ödeme (kod taşınır), açık hesap tahsilatı. Uzaktan'ın ve toplu kapatmanın
ödeme yazan komutu yok; yazarkasa ve platform ödemeleri Türkiye'nin, kapının dışında. Gün sonu (özet adımı) ve günün raporu
işlem kodları listesini ve CSV'sini verir (kör kasaya gitmez). Kurulmuş Kenya kasasında veri göçü yok: yönetici Yönetim ›
Ödeme türleri'nde M-Pesa ve Card için "Zorunlu"yu seçer; yeni Kenya kurulumu ikisini zorunlu açar. Kod panele gitmez
(gün yükü aynı); AsilPOS Uzaktan'ın canlı özetinde açık satışın ödemesiyle, türün ayarıyla ve yeniden kullanım uyarısında
görünür (kasada görenin gördüğü). M-Pesa ekstresiyle otomatik mutabakat KP-30 ve panelde P11. Bilinen sınır: açık hesap
tahsilatının iptal yolu yok, tahsilata yanlış yazılan M-Pesa kodu serbest kalmaz; kodun doğru kullanımı her seferinde
yetkili onayı ister ve denetim kaydına girer (tahsilat düzeltmesi gelene kadar).

**KP-14 büyük katalog (dal `buyuk-katalog`, `islem-kodu`'nun üstünde; kasa 0.51.1; göç ve seviye yok; henüz PR yok):**
3.500 ve 10.000 ürünlü mağaza kasasında ölçüm, önce ve sonra (`docs/olcum/KP-14-buyuk-katalog.md`, betik `npm run
olcum:katalog`). Mağaza kasasında açılış verisi ürün listesini taşımaz, listenin işaretini taşır; liste ayrı uçtan ETag ile
iner ve değişmediyse 304 döner (yeniden açılışta ve her menü olayında liste yeniden inmez). Barkodla ürün ucu (barkod, sonra
stok kodu ikisi de her okutmada, GTIN denkleriyle; 404, iki ürün eşleşirse 409) ve sunucuda arama ucu (ad başı, içerik, tam kod; en çok 50). Kafe kasasında
açılış verisi bayt bayt aynı, uçlar 403 (`tests/buyuk-katalog-tr-sabit.test.ts`, taban dalda üretildi). Panele ve siteye yeni
istek yok (`docs/03-ENTEGRASYON.md` §4j "KP-14"). Uçları satış ekranı kullanıyor (KP-15a). Kalan: AsilPOS Uzaktan'ın anlık görüntüsü listeyi eskisi gibi taşır (KP-11); maliyet gören
patron ve müdürün listesi tarayıcı önbelleğine yazılmaz, her açılışta iner; boyut hedefinin payı dar (gerçek katalogda
açıklama ve görselle yeniden ölçülür, KP-22); uçlar açılış verisi gibi yalnız oturumla korunur (kural 3'ten bilinçli sapma,
gerekçe ölçüm belgesinde "Yetki"); sunucu araması istemcideki kafe sözlüğünü (TR ↔ EN) ve yazım hatası toleransını kullanmaz.

**KP-15a perakende satış ekranı (dal `perakende-satis`, `buyuk-katalog`'un üstünde; kasa 0.52.0; göç ve seviye yok; henüz PR
yok):** mağaza kasasında sipariş adresi (`/adisyon/:id`, `/satis`) kafenin ekranı yerine satış ekranını açar
(`src/pages/order/perakende/`). Okuyucu katmanı (`src/lib/okuyucu/`): saf algılayıcı ve belge düzeyinde, yakalama evresinde
dinleyen kanca; hızlı tuş dizisi ve Enter okutmadır, odaklı kutuya yazılmaz (insan yazması yazılır); işlem kodu kutusu
(`data-okuyucu-alani`) okutmayı kendisi alır. Okuyucu yalnız mağazanın satış ekranında, satış açıkken kurulur; kafe
kasasında hiç kurulmaz (`e2e/flows.mjs`, taban dalda sabitlendi). Okutmalar sırayla işlenir: barkod ucu, aynı ürünün
birleşebilir satırı varsa yeni adet ucu (`POST /orders/:id/items/:itemId/adet`, yalnız mağazada; indirimli, notlu, ikramlı,
ödemesi alınmış ve bara gitmiş satır birleşmez, 409 `line_not_mergeable` ve yeni satır), yoksa var olan kalem ekleme ucu. 404'te uyarı,
ses ve titreşim, kod "Aramada aç" ile aramaya; 409'da eşleşenlerden seçim; pencere açıkken okutma eklenmez (ödemenin sonuç
ekranında yeni satışı açar). Arama sunucuda (150 ms bekleyerek, eski yanıt atılır, ok tuşları ve Enter). Adet: + ve −,
yazarak; − ve azaltma var olan iptal kuralıyla ("Adet azaltıldı" nedeniyle; satır mağazada servis durumunda olduğundan
kasiyer için yetkili PIN'i ister). İndirim, ödeme ve fiş var olan uçlar ve pencerelerle; ikram (ciro dışı kapatma) mağazada
gizli. İnceleme düzeltmeleri: okuyucunun bıraktığı insan tuşları tek tek ve çizimle gider (tuş takımı: ödeme tutarı,
yetkili PIN'i, indirim 40-45 ms aralıkla da hanesini kaybetmez); okutma otomatik kilitte etkinlik sayılır
(`src/lib/okuyucu/etkinlik.ts`); ödeme sonucunda okutulanlar bellekte bekleyip yeni satışa bir kez eklenir (yenileme ve
Geri yeniden eklemez; aralıksız okutma kaybolmaz); yazılmamış adet kutusu çıkışta bir şey yapmaz; indirimli satıra yazılan
fazla adet yeni satır olur; 320 px'te arama sonucu kutuda kalır; mağazanın ödeme sonucunda çağrı satırı yok ve sonuç ekranı
sözlükte (`odemeSonuc.*`); satış ekranı kafe paketinden ayrı parça. Tabandaki tarihe bağlı altın test
(`tests/islem-kodu-tr-sabit.test.ts`, rapor adı ve Türkçe gün) bu dalda düzeldi; KP-18 dalına da taşınmalı. Ölçüm
`docs/olcum/KP-14-buyuk-katalog.md` "KP-15a". Kalan: KP-15b (beklet ve geri çağır, aynı grubun öbür renk ve
ebatları, müşteri ve KRA PIN'i); kesirli adet (metre, kilo; plan §9 "adetle satılmayan ürün" sorusu, bugün tam adetle ve
birim adı görünerek satılır); yanlış okutulan satırı kasiyerin PIN'siz silmesi (bugün yetkili onayı); müşteri ekranı
eşleştirmesi satış ekranında yok (Yönetim'den); "adisyon" sözü satış ekranı dışında 18 yerde (yardım, patron, kasa ve gün
sonu, raporlar, yönetim); AsilPOS Uzaktan mağaza kasasında da kafenin ekranını gösterir (KP-11); fiş değişmedi (KP-19);
ilk açılışta ürün listesi yine iner (ölçüm belgesinde karar); ödeme penceresinin sonuç ekranı dışı İngilizcesi yok (bugünkü
Türkçe; mağazada da); kilitten sonra giriş ekranında okutulan barkod PIN denemesi sayılır (okuyucu giriş ekranında yok;
ayrı iş).

**KP-45 stok belgesi sözleşmesi (dal `stok-belgesi`, `stok-defteri`'nin üstüne; yalnız belge, sürüm artmaz):** `docs/03-ENTEGRASYON.md` §4l. Sayım, mal kabul ve stok çıkışı panelde belgedir; kasa bağlantı sorusundaki `stok` işareti
değişince belge listesini çeker, sonucu, durumu ve uygulandığını giden kutusundan bildirir, gün sonunda ve belgeden sonra
özet yollar. Panelde aynı tablolar `docs/MAGAZA-STOK-SOZLESME.md`'de (Asil yönetim paneli deposu, dal `stok-belgesi`).
Kafe kasasının sorusu ve panelin Tuzla ve Marina'ya yanıtı değişmez. Kalan: KP-16b (kasa) ve KP-46a/b (panel) bu
sözleşmeyle yazılır; KP-16b profil seviyesini bir artırır ve kasa kimliğini `sync_state` `stok.kasa`'da sabitler.

**KP-16b panelden stok belgesi (dal `kasa-stok-belgesi`, `buyuk-katalog` ile `stok-belgesi`'nin birleşimi üstüne; kasa
0.53.0, profil seviyesi 10; göç yok; taslak PR):** mağaza kasası bağlantı sorusunda `stok` seviyesini söyler, yanıttaki
işaret değişince belge listesini bir kez (sayfalı) çeker; onaylı mal kabul ve çıkışı, sonra sayımları işler. Sayımın sonucu
ürün başına ilk okutma anındaki bakiyeye göre (t* sonrası satış ve mal kabul farka girmez), onaylı sayım uygulanmadan önce
yeniden hesaplanır (tutmazsa `yeniden_hesap`, kip değiştiyse `egitim_degisti`); kasada olmayan ürünlü mal kabul bekler
(`urun_yok`), şube kilitlenmez, ürün gelince menü uygulanınca ya da gün açılınca yeniden denenir. Her uygulama tek işlemde
(hareket, bakiye, `stock_docs_applied`, denetim kaydı, bildirim). Yönetim › Stok'ta "Panelden gelen belgeler" kartı. Kafe
kasasının bağlantı sorusu ve istek düzeni aynı (`tests/stok-belgesi-kafe-sabit.test.ts`, taban dalda üretildi). Kalan:
**KP-55** (kasadan okutma olayları, `olaylar`) ve **KP-24** (stok özeti, `ozet`) sıradaki; KP-22 perakende kimliğini ürüne
yazana dek `sayilmayanlar` boş gider ve stoklu ürünler `disarida` sayılır (sayılmayan ürün yalnız "sıfırla" ile düzelir);
kesirli birimli ürün (metre, kg) sayımda uygulanmaz. Panel tarafı (KP-46b uçları, KP-48b onay) dalda; uçtan uca deneme
ikisi birleşince.

**KP-17a günler arası iade (dal `gunler-arasi-iade`, `kasa-stok-belgesi`'nin üstüne; kasa 0.54.0, profil seviyesi 11; göç
0036 yalnız ekleme; taslak PR yok):** mağaza kasasında (profil `perakende` ve `iade` özelliği) Kasa › Bugün'den "İade":
önceki iş günlerinin fişi fiş no, işlem kodu, tarih ve tutarla bulunur; satır ve adet, neden, satılabilir ya da hasarlı,
iade yolu asıl fişin ödeme türlerinden (tür başına kalan kadar; kart ve M-Pesa'da geri ödemenin işlem kodu), yetkili onayı
(`iade.onay`, yoksa PIN), iade fişi. Asıl günün Z'si ve gövdesi değişmez; bugünün Z'sinde "Önceki gün iadeleri" bloğu,
nakit iade beklenen nakitten düşer; gün yükünde yalnız iadesi olan günde `iadeler` bloğu (`docs/03-ENTEGRASYON.md` §4,
`docs/hesap-sozlesmesi.md` §5 ve §9; tasarım `docs/kenya/iade-tasarim.md`). İade süresi Yönetim › Ayarlar'da (varsayılan
14 gün), "iade edilmez (hijyen)" işareti ürün çekmecesinde. Kafe kasasında hiçbir şey değişmez
(`tests/iade-kafe-sabit.test.ts`, taban dalda üretildi). Kalan: **KP-17b** (değişim iki kayıt, mağaza kredisi; iade yolu
listesine `magaza_kredisi`), **panel** (Asil yönetim paneli deposunda ayrı PR: `iadeler` bloğunun kabulü, Kasa raporu ve
Satışlar'da gösterimi, beklenen nakitten `iadeler.cash`, Kasa raporu metninin aynası, hesap sözleşmesinin yeni kopyası ve
SHA sabiti; o PR'a dek panel bloğu atar ve beklenen nakdi gövdeden kendisi kurduğu için nakit iade kadar sahte kasa açığı
gösterir: **bu kasa sürümü (0.54.0) panelin `iadeler` PR'ından sonra birleşir**, çünkü panel ev ve yaşam perakende şubesinde `iade`
özelliğini varsayılan açık gönderir; PR KES gününün panelde açılmasının da ön koşulu; özellik açık ama panel hazır değilken
kasada kapı ya da uyarı ayrıca düşünülebilir), **KP-15a satış ekranından İade girişi** (KP-15a
ana dala girince), AsilPOS Uzaktan özetinde iade. Görevden bilinçli sapmalar (gerekçe tasarım belgesi §1): "iade edilmez
(hijyen)" işareti ürün sütunu değil ayrı tablo (`product_no_return`; Türkiye'nin ürün satırı ve açılış verisi değişmesin),
iade süresi ayar tablosu değil `sync_state` `iade.ayar` (Yönetim › Ayarlar'ın yanıtı Türkiye'de aynı kalsın). Hasarlı
iade satırı stok defterine iki hareket yazar (`iade` +adet ve `iade_hasarli` −adet; bakiye değişmez). Önceden
özelleştirilmiş mağaza rol setlerine `iade.yap` ve `iade.onay` profil mağazaya geçince bir kez eklenir (kafede eklenmez).

**Bilinen küçük açıklar:** kafeden mağazaya sonradan dönen kasada önceden yazılmış barkodlar mağazaya geçişte çevrilir,
ama çevrimde çıkan yinelenme kendiliğinden düzelmez (okutma 409 verir, denetim kaydındaki uyarıyla elle düzeltilir); gün sonunun "Kopyala" metni ve gün gövdesi mağazada da Yemek kartı ve Online
satırlarını taşır (panelin formuyla aynı sırada); bozuk nitelik metni çekmecede boş görünür. Uzakta bayat iki dal
silinebilir: `urun-alanlari` (KP-13'ün ana dala taşınmadan önceki hâli) ve birleşmiş iş dalları.

**Sahibin kararını bekleyenler** (`docs/09-KENYA-PERAKENDE.md` §9, soru 12 … 17): eTIMS mi yalnız muhasebe mi; Kenya
şubesini kim yönetecek; hangi muhasebe yazılımı; sayım cihazı; kasiyer stok adedini görür mü; Kenya'da fatura bağlantısı.
Öneri olarak bekleyen kural cümleleri (dosyaya dokunulmadı): kural 6'ya "şube profilinin oranları uygulanan listeden beri
değiştiyse sıradaki olağan menü çekimi koşulsuzdur; yeni tetik yok"; kural 11'e "yeni ekran `shared/profil-ekranlari.ts`'e
de sınıfıyla girer"; profil seviyesi maddesinin örneklerine 5 ve 6.

## 1. Canlıda ve kafede bakılacaklar

Kod hazır ve denendi; aşağıdakiler yalnız gerçek cihaz, gerçek internet ya da canlı veriyle görülür.

### Tuzla ve Marina'da (bugünkü kasalar)

- **ModPOS ürünleri ay ay:** Tuzla kasası ModPOS dönemini yeniden çeker (panelin işareti ya da ertesi iş günü; beklemeden
  `POST /api/sync/lafmaliyet/modpos/pull`, `senkron.yonet`); durum yanıtında `productMonths` 5; Uzaktan › Raporlar ›
  Ürünler Tuzla için Ekim listesini, Kasım (1–28) listesini ve AsilPOS satırlarını ayrı gösterir (Aralık'ta "Geçen ay"
  Kasım'dır: ilk 28 gün ModPOS, son iki gün AsilPOS).
  Uzaktan'ın görmesi için kasanın geçmiş günlerini yeniden itmesi gerekir (kayıt anı değişince kendiliğinden, bir kez).
- **Tuzla'nın geçmiş cirosu (ModPOS):** sahip geçiş gününü 29 Kasım akşamı ladmin'de girdi; kasa iş günü başına bir kez,
  panelin ModPOS işareti (`modpos.isaret`) değişince ve başarısız denemeden 30 dakika sonra çeker (`docs/03-ENTEGRASYON.md`
  §4.5). İşaret panelin bağlantı yanıtına eklenince (panel PR'ı ayrı) Tuzla açıkken panelde içe aktarma yapılınca kasa en
  geç ~11 dakikada çeker; Entegrasyon satırında sonraki deneme saati. Hâlâ boşsa: ladmin Yönetim konsolunda Tuzla'nın kasa
  programı AsilPOS mu (ModPOS ise uç `days: []` döner), ladmin'de o günlerin kasa raporu ya da föyü var mı (ladmin ›
  Ayarlar › ModPOS geçmişi içe aktarma).
- **Satışsız geçiş günü (UZ1):** Uzaktan'da ve kasanın Raporlar'ında 28 Kasım ModPOS günüyle, yaklaşık 22.740 TL satışla
  görünmeli; Kasım toplamı o günü içermeli; 29 Kasım (ilk satışlı AsilPOS günü) AsilPOS'un cirosu kalmalı; "Bugün"
  döneminde geçmiş ipucu ya da "Aralığı aç" düğmesi olmamalı. Z numarası, kasa sayımı ve panele giden gün sonu değişmez.
- **ModPOS izi (MK4-a):** Tuzla Uzaktan › Raporlar'da 28 Kasım ve öncesi sade görünmeli ("ModPOS" yazısı yok), Entegrasyon'da
  ModPOS bölümü yok, Denetim kaydında eski "ModPOS dönemi çekildi" satırı sade metinle.
- **Sitenin şube listesi:** sitenin `SITE_BRANCHES`'inde kasanın şubesi yoksa kasa herkese açık menüyü şubesiz okur ve
  günlüğe "site herkese açık menüde şubeyi tanımadı" yazar.
- **Menü tetikleri (K3):** tetik A ve B gerçek kasada ve canlı bulutta denenmedi (§4, menü maddesi).
- **Gün sonu (KT1):** ilk teslimli kapanışta teslim fişi fiş yazıcısından çıkıyor mu, imza yeri yeterli mi; Tuzla'da
  Beko Z hatırlatması görünüyor mu. Sayımsız kapanan günden sonra kasiyer sayımı girince ertesi açılışta beklenen tutar
  geliyor mu (KT1-PR2).
- **Kapanış saati ve açılış nakdi (KASA-24S):** dokunmatik kasada listeden 01:00 seçimi; günü açan kasiyerin açılış nakdi
  düzeltmesi ve devirden sonra PIN istenmesi.
- **Yemek kartı telefondan (YK1):** iki şubede ilk telefon yemek kartı satışında onay penceresi çıkıyor mu, Vazgeç'te
  adisyon açık kalıyor mu, Evet'te ödeme yazılıyor mu (`docs/04-YAZARKASA.md` §10.1). Akış tarayıcıda uçtan uca
  deneniyor (e2e, 13 Aralık: onay penceresi, Vazgeç ve Evet); sahada ilk satış yine bakılmalı.
- **Yazarkasa fişinin fotoğrafı (GF1):** panel #251 canlıya çıkınca kasada gerçek bir Pavo fişi ve bir Beko Z raporu
  fotoğrafıyla bir kez denenmeli (WhatsApp Web'den indirilmiş dosya, sürükle-bırak); o zamana dek kart "panel henüz güncel
  değil" der.
- **Kalın fişler:** gerçek kâğıtta bir kez bakılmalı: ağ yazıcısında ve USB yazıcıda birer deneme fişi ve dolu bir
  adisyon; banka gün sonu kâğıdı Asil yönetim panelinin kâğıt okuyucusuna bir kez okutulmalı.
- **Uyarı sesleri yalnız bilgisayarın hoparlöründen:** öğe açılıp müşteri ekranı ve kulaklık takılıyken zilin
  bilgisayarın hoparlöründen geldiği, kartta "Uygulandı"; hoparlörü yoksa nedenin okunur olduğu. Gerçek kasa
  bilgisayarında denenmedi.
- **Açılış ekranı:** Windows'un açılış penceresi (yeşil degrade, `kasa-yazici.ps1`) ile uygulamanın açılış ekranı arasındaki
  geçiş gerçek kasada bir kez görülmeli.
- **Kasa açılışı (K5):** gerçek Windows kasasında ve canlı panelle uçtan uca denenmedi. Zincir sahte panelle e2e'de
  deneniyor (`e2e/acilis.mjs`, 12 Aralık: giriş, iki adımlı kod, şube, bağlantıların yazılması ve yeniden başlama, ilk
  personel, internet yokken sonraya bırakma ve sonradan bağlama); sahada kalan gerçek bekçi ve canlı panelin kendisi.
  Kurulum dosyasının menü kipi reddi (MO-51a) Windows CI'da deneniyor (13 Aralık: "bilinmeyen menü kipi" ve "başka
  kurulum sürüyor" çıkışları); gerçek kasa bilgisayarında denenmedi.
- **Basılı gün sonu rehberi** (`~/Downloads/Gun-Sonu-Rehberi.html`): adımları kasadaki `DAY_CLOSE_STEPS`
  (`src/pages/cash/DayCloseGuide.tsx`) izlemeli (depoda üreticisi yok). Dosya 4 Aralık'ta panelin E5 işiyle yenilendi;
  kasanın son adımlarıyla (açık adisyonlar, giderler, üç adımlı gün sonu, yemek kartı toplamı) aynı mı denetlenmedi.
- **Vercel ve Upstash kullanımı:** ekip Vercel'in Pro planında (5 Aralık 2026'da faturalama kaydından okundu); kafeler
  bağlandıktan bir ay sonra Vercel › Usage ve Upstash › Usage bir kez bakılır. Komutların kalemleri
  `docs/07-UZAKTAN-ERISIM.md` §4 "Upstash bütçesi"nde; Uzaktan yönetimi açık kasa bunun üstüne hızlı komut sorusuyla günde
  ~1.440 komut ekler (`docs/UZAKTAN-YONETIM.md` "Bütçe"), Merkez nabzı ve rapor itmesi de ayrıca.
- **Gün sonu e-postası:** ladmin'in e-postası gün sonundan en geç ~3 dakika sonra (Pavo'nun banka gün sonu bitince) tek
  e-posta olarak gelmeli; Pavo atlanırsa hemen. Gelmezse Yönetim › Entegrasyon'da Asil yönetim paneli satırına ve
  ladmin › Ayarlar › AsilPOS kartına bakılır. Gün sonu e-postasını yalnız ladmin › Kasa › Rapor alıcıları alır.
- **Kapanış saati hatırlatması:** varsayılan kapalı; Yönetim › Ayarlar ve yedek › Gün sonu ve Z › "Kapanış saati
  hatırlatması" açılıp saat girilir. Saat girilince patronun telefonuna da bildirim gider (Yönetim › Ağ ve uzaktan
  erişim › Telefon bildirimleri › "Kapanış saati yaklaşınca", varsayılan açık).
- **Uzaktan'ın iPhone simgesi (sahip):** iPhone ana ekrandaki simgeyi ve adı eklendiği an saklar; eski L'Af simgesi
  kısayol silinip Safari'den yeniden eklenince değişir (yeniden eklenen uygulamada giriş ve Merkez › Telefon
  bildirimleri › "Bu telefonda aç" yeniden yapılır). Android'de Chrome manifest'i kendisi yeniler.

### Yeni kurulumda (yeni kafe ya da yeniden kurulan kasa)

- **Paket servis anahtarları panelden (Trendyol Go Yemek).** Trendyol Go kafede Canlı çalışıyor (10 Aralık 2026'daki
  açılış olayı ve 0.47.0 … 0.47.1, `docs/PAKET-PLATFORMLARI.md`); aşağıdaki altı maddeden hangilerinin canlıda görüldüğü
  kayıtlı değil, bir kez üstünden geçilmeli. Ayrıca bakılacak: gün açılınca restoran Trendyol Go'da kendiliğinden
  açılıyor mu ve sonucu Trendyol Go kartında yazıyor mu (0.47.0); yeni sipariş kasaya ~10 saniyede düşüyor mu (0.47.1).
  Panelde Tuzla › Şube ayarları › Paket servis bağlantıları'na Trendyol satıcı no, API anahtarı ve gizli anahtar
  girilir; kasada Yönetim › Bağlantı bilgileri › Trendyol Go kartında "Panelden şimdi al"a basılır (ya da 10 dakika
  beklenir). Bakılacaklar: (1) kart "Kaynak: Asil yönetim paneli" ve "Bağlantı sınandı, platform açık" diyor mu; (2)
  Paket platformları'nda Trendyol Go Canlı ve rozet "Bağlı" oldu mu (ilk yoklama 20 saniyede); (3) panelde şubenin kartı
  en geç 10 dakika sonra "Kasa aldı · bağlantı kuruldu, platform açık" diyor mu; (4) Trendyol satıcı panelinden bir test
  siparişi kasaya düşüyor, zil çalıyor mu; (5) bilerek yanlış gizli anahtar girilince kasa "Trendyol Go bu bilgileri
  kabul etmedi" diyor ve platform kapalı kalıyor mu (401 ve 403 dışındaki kod "beklenmeyen yanıt" diye görünür); (6)
  platform kasada kapatılınca 10 dakika sonra kendiliğinden açılmıyor mu. Yemeksepeti'nde sınama yalnız kullanıcı adı ve
  parolayı doğrular: restoranın POS kimliği ve aktarıcı ilk gerçek siparişte görülür. **Dikkat:** panel eski sürüme
  döndürülürse yanıtta `platform` bölümü olmaz; kasalar bunu "silindi" sayar, panelden gelen değerleri bırakır ve başka
  değeri olmayan Canlı platformu kapatır (panel yeniden ileri alınınca kendiliğinden açılır).
- **İlk kurulum:** AsilPOS-Kurulum.exe (ya da sitede İndir) ile kurulum; Yönetim › Bağlantı bilgileri › "Hazır
  satırları yapıştır"a bağlantı satırları (aşağıda; "deneme bittikten sonra" notlu satırlar o an atlanır). Genel
  bakış'taki Kurulum kartı adımları sırayla gösterir. Kaydedince bekçinin sunucuyu birkaç saniyede yeniden başlattığı ve
  ekranın "yeni bilgilerle açıldı" dediği görülmeli.
- **%20 KDV kısmı (Token):** Yönetim › Yazarkasa POS › "KDV oranı → cihazdaki kısım" kartında "Cihazın bildirdiği
  kısımlar" listesine bakın (cihaz bağlıyken; boşsa "Cihazdan yeniden oku"). %20'li kısım yoksa ya da %18 görünüyorsa
  Token yetkili servisine %20 KDV'li kısım tanımlatın; sonra "Cihazdan yeniden oku" (ya da ilk %20'li satış) kendiliğinden
  eşler, kartta %20 "Eşli" ve denetim kaydında "%20 KDV → kısım N, cihazın kısımlarından eşlendi" görünmeli. Küçük bir
  %20'li satışta cihaz fişinde KDV %20 yazmalı. Listede %20 varken eşlenmiyorsa ("oran okunamadı: …") o değeri bildirin.
- **Pavo:** Yönetim › Yazarkasa POS › Pavo › "Cihazı ağda ara" (ya da IP), seri no, Kaydet, Eşleştir; küçük bir
  deneme satışı ve "Cihazın son yanıtları". Ağda aramanın gerçek N86'yı bulduğu ilk kurulumda görülür.
- **Fiş yazıcısı:** yazıcı USB ile takılı ve sürücüsü kurulu; kasa ekranını kapatıp açınca Ayarlar ve yedek › Fiş
  yazıcısı'nda listelenmeli ve "Fiş buradan" yazmalı; "Deneme fişi yazdır" kâğıt çıkarmalı. Yazarkasa POS › "Kurulumu
  yap"ın son adımı "Fiş yazıcısı" yazıcıyı adıyla göstermeli. Kasa açıkken kurulan yeni yazıcı yarım dakika içinde
  listede görünmeli, "Son bildirim" yenilenmeli, kasa programının günlüğünde `yazicilar degisti: yeniden bildiriliyor`
  olmalı (bekçi sürümü 9). Zaten kurulu yazıcıyı çıkarıp takmak listeyi değiştirmez (beklenen). Standart kullanıcı
  hesabında yazıcı kaydı okunamazsa günlükte bir kez `yazici listesi okunamadi` yazar, liste kasa açılırken yenilenir.
- **Şimdi güncelle:** Ayarlar ve yedek › Sürüm ve güncelleme › "Şimdi güncelle"; gün kapalıyken bir dakika içinde
  kurulup "Yeni sürüm kuruldu · Yenile" demeli.
- **Sorusuz kurulum dosyası:** pencereli kurulumda Windows'un izin sorusundan sonra soru çıkmamalı; bitince kasa ekranı
  açılıp kurulum penceresi kapanmalı (CI yalnız sessiz kipi dener). Kurulum dosyası iki kez art arda açılırsa ikincisi
  "başka bir AsilPOS kurulumu sürüyor" demeli.
- **Siteden kurulum çalışan kasada:** `AsilPOS-Kur.cmd` sonda "kuruldu ve çalışıyor" yazıp pencere 10 sn'de
  kendiliğinden kapanmalı. Türkçe Windows'ta görev sorgusunun neden yanıldığı (konsolun UTF-8'i mi) yalnız orada görülür:
  komut isteminde `chcp 65001`, sonra `schtasks /Query /TN "<SUNUCU_GOREVI>"` ve `echo %errorlevel%` (0 değilse tahmin
  doğru; kurucu artık bu sonuca dayanmıyor).
- **Denemeyi bitir:** gün sonu, sonra Yönetim › Ayarlar ve yedek › Denemeyi bitir; yedeğin
  `C:\ProgramData\<KURULUM_KLASORU>\backups`'a yazıldığı ve kapanan hesapların Personel'den yeni PIN'le açıldığı
  görülür. Silinen deneme günleri AsilPOS Uzaktan › Raporlar'dan da birkaç dakikada kalkmalı.
- **İnternet:** kafede interneti kesip bir gün sonu; üst çubukta "İnternet yok · 1 kayıt bekliyor", internet gelince
  "Bekleyenler gönderildi" ve panelde gün bir kez.
- **Uzaktan raporlar:** kafe bağlanınca tarama yaklaşık bir saatte 400 günü iter; Raporlar › Ciro "Geçen ay"
  kafedekiyle aynı olmalı.
- **Telefon bildirimi:** Uzaktan › Merkez › Telefon bildirimleri › "Bu telefonda aç" (iPhone'da önce Ana Ekrana
  Ekle); Yönetim › Ağ › "Deneme bildirimi gönder".
- **Bulut yedeği:** ilk gün sonundan sonra Ayarlar ve yedek › Bulut yedeği'nde "Son yedek" dolmalı.
- **Kasa bilgisayarı modu:** var olan kurulumda (Marina) kendiliğinden kapalı; sahip isterse Yönetim › Ayarlar ve yedek ›
  Kasa bilgisayarı modu'ndan açar. Açılınca: duvar kâğıdı ve kilit ekranı gerçek ekranda nasıl görünüyor (Windows Home'da
  kilit ekranı "Uygulanamadı" der), kartta öğeler bir dakika içinde "Uygulandı", ağ kartı ayarı yeniden başlatmadan sonra
  Aygıt Yöneticisi'nde işaretsiz, "Eski hâline döndür" eski duvar kâğıdını geri getiriyor. Mod öncesi kurulum dosyasıyla
  kurulan kasanın kaldırıcısı (`Kaldir.exe`) modu bilmez: kaldırmadan önce "Eski hâline döndür".

### Bağlantı satırları ve anahtarlar

Kafedeki bağlantı satırları (Yönetim › Bağlantı bilgileri'ne yapıştırılır):

```
LAFMALIYET_URL=https://ladmin.laffogato.net
LAFMALIYET_SYNC_SECRET=...
ASILPOS_CLOUD_URL=https://<ALAN_ADI>
ASILPOS_CLOUD_SECRET=...
LAFFOGATO_URL=https://laffogato.net        (deneme bittikten sonra)
LAFFOGATO_SYNC_SECRET=...                  (deneme bittikten sonra)
PAVO_URL=https://<cihazın IP adresi>:4567
PAVO_SERIAL=<cihazın seri numarası>
```

- Anahtarlar 21 Kasım 2026'da yenilendi ve sahibe dosya olarak verildi; Mac'te bundan önce inmiş kasa ayarları dosyası
  **geçersiz**. Dosya kaybolursa anahtarlar yeniden üretilir (`scripts/vercel/baglanti-kur.sh --yenile` ya da Vercel'de
  elle) ve kasaya yeniden yapıştırılır; Vercel'deki değerler "sensitive", geri okunamaz. Kasa bağlanınca doğrulama: Yönetim
  › Genel bakış › Sistem sağlığı ve Site ve Asil paneli sayfasındaki durum satırları.
- Çalışan kafede anahtar `--yenile` ile değil, iki değerli sırayla değiştirilir (27 Kasım 2026 olayı;
  `docs/07-UZAKTAN-ERISIM.md` §7): yeni değer Uzaktan'da ve panelde şimdiki, eski değer `_ONCEKI` adıyla; kasalar gece
  geçer, birkaç gün sonra `_ONCEKI` silinir.

## 2. Sahibin kararını bekleyenler (sormadan yapılmaz)

- **Personel mesaisi:** 4 Kasım 2026'da sahibin kararıyla kaldırıldı (`docs/02-PLAN.md` "Mesai kaldırıldı"). Yeniden
  istenirse eski tasarım ve tablo (`time_entries`) duruyor; yalnız vardiya kasa sayımı kullanılıyor.
- **Merkez için iki aşamalı giriş:** üye girişi davet kodu, parola ve deneme sınırıyla korunuyor. Telefonda doğrulama
  uygulaması (TOTP) isteğe bağlı eklenebilir; tasarım §4 madde 4'te, sahip isterse yapılır.
- **Kod imzası:** sertifika alınırsa izlenecek yol `docs/05-KASA-BILGISAYARI.md` §2 "Kod imzası"; alınmazsa
  "Yine de çalıştır" anlatımı kalır.
- **Kasa hareketi ladmin'e anında mı (25 Kasım 2026):** harcama ve teslim bugün gün sonu paketiyle (Z'den sonra)
  ladmin'e gider. Sahip "girildiği an gitsin" derse sözleşme değişir: lafmaliyet'te açık günün hareketleri için ayrı
  imzalı uç ve AsilPOS'ta senkron bütçesine (AGENTS.md kural 6) uyan itme gerekir. Sorulmadan yapılmaz.
- **Şube anahtarı kullanılsın mı (27 Kasım 2026):** kod hazır, varsayılan kapalı. İki şube de AsilPOS'ta; her şubeye ayrı
  anahtar verilmesi önerilir (paket platformları şubeye göre açılınca özellikle). Adımlar `docs/07-UZAKTAN-ERISIM.md` §6
  (Vercel'de bir satır, kasada bir alan; birkaç dakika). Geçiş sırası önemli: önce bütün kasalar şube anahtarını bilen
  sürüme, sonra kasaya şube anahtarı, en son Vercel (Vercel önce girilirse o şubenin paket siparişleri ve platform
  anahtarları kasa anahtarı alana dek durur).
- **Panele geçişte patron PIN'i:** tasarımın (lafmaliyet `docs/planlar/kasa-menu-panelden.md` §5.2) acil geri dönüşü
  "patron PIN'iyle" ister; bugün "Menüyü tamamen panelden al" ve "Menüyü yine siteden al" `senkron.yonet` (varsayılanda
  patron ve yönetici) ve onay penceresiyle, ayrı patron PIN adımı yok. Sahip isterse uçlara `approverPin` ve yalnız patron
  kuralı eklenir.
- **Kasa devri, sonraki adım (KT1-PR3):** teslim alanın PIN onayı, otomatik gün sonu saatinin 05:00'ten önceye çekilmesi,
  Uzaktan'dan sayım. Sahibin kararıyla.
- **Beko'ya Z komutu (KT2, mali cihaz):** AsilPOS'tan Z komutu gönderilebiliyor mu; önce salt okur keşif.

## 3. Dış bilgi gelince yapılacaklar

- **Pavo bulut kanalı (UniCloud) ve masada ödeme listesi:** Pavo App Token ve belgeleri gelmeden tahmin yürütülmez
  (`docs/04-YAZARKASA.md` §8.4).
- **Yemeksepeti ve Getir canlı denemesi:** platformların verdiği anahtarlar ve test restoranı gerekir
  (`docs/PAKET-PLATFORMLARI.md`); aktarıcılar hazır. Yemeksepeti'nin bilgileri gelince (issue #75; vaka no orada) önce
  bağdaştırıcı (`server/delivery/yemeksepeti.ts`, `api/uzaktan.ts`) resmi belgeyle (integration.yemeksepeti.com) satır
  satır karşılaştırılır (giriş ucu, `callbackUrls`, durum adları, JWT alanı, ret nedenleri; Trendyol'da yapıldığı gibi),
  sonra Delivery Hero'nun test mağazasında tur atılır; ikisi olmadan Canlı'ya alınmaz. Trendyol Go'da otomatik kabulün
  açılıp açılmadığı da issue #75'in son adımı.

## 4. Sıradaki geliştirmeler (öneri sırası)

- **Kasa menüyü panelden alır (lafmaliyet `docs/planlar/kasa-menu-panelden.md` §11): kasada sıradaki adım K7-kasa.**
  K1, K2 (`karma` kipi), K3 (tetik A ve B), K4
  (panele geçiş: kuru çalıştırma raporu, yeniden etiketleme, yedek ve geri dönüş; `docs/03-ENTEGRASYON.md` §4f), K5
  (Uzaktan'da fiyat), K6 (ürün görseli panelden, 0.37.0), K8 (kaldırılan ürün, "Menüyü yenile") ve GEÇ-OTO bitti.
  Kalanlar: (a) K3'ün panel tarafı: panelin işaret taşıyıcıları (P4: yazımdan sonra siteye
  `POST /api/panel/menu/mark`, Uzaktan'a `POST /api/uzaktan/menu-isareti`) ve Vercel'in iki
  projesinde (`<VERCEL_PROJESI>` ve Asil yönetim paneli) aynı değerle `ASILPOS_UZAKTAN_PANEL_SECRET` (sahipte / ana
  oturumda; en az 32 karakter, kasa anahtarlarından farklı, okunabilir türde, "sensitive" değil; girilmezse tetik B
  kapalı kalır, A ve bağlantı sorusu sürer); (b) **K7-kasa** (sahibin kararıyla; panel payı yapıldı): kasada ürün
  değişikliğinin panele bildirilmesi; bugün panelden gelen ürünün adı ve fiyatı kasada kapalı, yerel ürünler her gün
  sonunda listeyle gider; kasada düzenleme açılacaksa bildirim kasanın işi. Kasanın uyguladığı işaret panele yalnız
  bir sonraki menü isteğinde gider (ayrı istek atılmaz). Panele geçiş gerçek kasa yedeğinin kopyasında denenmedi.
- **İşletmeye özel logo alanı** (sahip, 29 Kasım 2026): Yönetim › Müşteri ekranı'nda logo yükleme; müşteri ekranı,
  çağrı ekranı ve kasa bilgisayarının duvar kâğıdının ortasında. L'Affogato'nun iki şubesi orijinal yeşil-beyaz L'Af
  logosu; logosuz işletmeye işletme adıyla sade bir varsayılan. Karşılama başlığı, alt satır ve karekod yazısı yine
  düzenlenebilir. Duvar kâğıdı yeşil kalır (yeni turuncu kullanılmaz), köşede küçük Asil Pos işareti ve "Asil Pos"
  yazısı (`scripts/kasa/windows/kurulum/kasa-bilgisayari.ps1`, ASCII + CRLF; işaret `src/lib/imza.ts`). Taslak görsel
  gösterildi, onayı alınmadı. Ürün kartının fotoğrafsız yer tutucusu için bağlanma noktası hazır: `IsletmeLogosu`
  (`src/components/IsletmeLogosu.tsx`; bugün site bağlıyken L'Af, işletmenin yüklediği logo gelince buraya bağlanır, çağıranlar değişmez).
- **Sitesiz kurulumun kalanları (DS-2):** kasanın marka işareti (K-6, DS-8); satış yapmış sitesiz kasanın site ürünleri
  (DS-3).
- **Kasanın açılış ekranı ve uygulama simgesi** hâlâ L'Af (Uzaktan'ınki 30 Kasım'dan beri AsilPOS; kasa ile Uzaktan aynı
  `index.html`'i paylaşır, Uzaktan derleme bayrağıyla ayrılır).
- **Kafe tarafında sahibin kararıyla alınabilecek küçük işler** (12 Aralık 2026'da kodla doğrulandı, yapılmadı; kaynak
  `docs/02-PLAN.md` "Sonra" ve "Açık kalan", `docs/08-POS-ARASTIRMA.md`): tek zorunlu tek seçimlik grupta (Türk kahvesinin
  şekeri) seçime dokunmak ürünü eklesin (kasiyerin her gün kullandığı akışı değiştirir); ürün kartına uzun basınca
  Tükendi (siteli üründe sitede de kapatır); grup başına "her seferinde göster" (göç ister); adisyon indiriminin 1-2
  kuruşluk yuvarlaması için adisyon düzeyinde yuvarlama alanı (göç ve `shared/order-calc.ts` ister; tam liralı menüde
  canlıda çıkması beklenmez); müşteri ekranına ad seçimi (bugün her cihaz `kasa` adlı tek ekrana yansır; ikinci kasa
  aynı ekranı ezer); Trendyol Go'nun gerçek komisyonu (hesap kesimi ucu bağdaştırıcıda yok, bugün tahmin).

1. **baslat.cmd güncellemeyle değişmez (bilerek):** kurulum klasöründe durur, otomatik güncelleme yalnız `app\`'i
   değiştirir. Çalışan toplu dosyayı değiştirmek güvenli değil (cmd.exe dosyayı satır satır okur). 21 Kasım'daki Node
   değişimi yeniden denemesi yeni kurulumlarda var; eski kurulumda değişim ertelenirse bir sonraki açılışta tamamlanır.
   Ad değişikliğinde (26 Kasım 2026) de baytları değişmedi: kurulu kasadakinden farklı olsaydı her açılışta "Kurulumu
   yenileyin" uyarısı çıkardı (`tests/asilpos-adi.test.ts` özeti sabitler).
2. **Ad değişikliğinin kalanı (ladmin ile birlikte):** Ayarlar dosyasına yazım 13 Aralık 2026'dan (0.51.1) beri yeni
   adla ✓: kasa yazınca dosyadaki eski adlı satırı yerinde yeni ada çevirir (`server/lib/ayar-dosyasi.ts`
   `applyEnvEdits`). Kalan: ladmin'in `baglanti{}` alanı Uzaktan anahtarlarını telde eski adla gönderir (plan A3; kasa
   iki adı da kabul eder).
3. **Tasarım turu:** dil AsilPOS Keel'e geçti (`DESIGN.md` §0); yeni ekran ve değişiklikler `asilpos-design` kontrol
   listesine uyar. Ekran ekran ince ayar (adisyon ürün karoları, yönetim formları, raporların grafikleri) somut kusur
   ya da ölçü yazılı olmadığı için yapılmadı: sahip somut bir kusur gösterirse yapılır.
4. **Merkez için iki aşamalı giriş (TOTP), tasarım notu (27 Kasım 2026; yapılmadı):** isteğe bağlı, üye başına, varsayılan
   kapalı. Bulut tarafı küçük ve tek yerde (`api/uzaktan.ts` üye girişi): üye kaydına (`UyeKaydi`) isteğe bağlı `t`
   (TOTP sırrı, `ASILPOS_CLOUD_SECRET`'ten türeyen anahtarla AES-GCM şifreli: Redis tek başına sızarsa sır açılmaz).
   `uzaktan/giris` parola tuttuktan sonra kayıtta `t` varsa `kod` ister: yoksa 401 `totp_required`, yanlışsa
   `bad_totp` (IP başına 15 dakikada 8 deneme aynen); RFC 6238, 30 sn, ±1 adım; kullanılan adım
   `${REDIS_ONEKI}totp:<eposta>` (EX 90) ile ikinci kez geçmez. `t`'siz üyenin girişi bugünkü gibi kalır. Uçlar üyenin
   kendi oturumuyla: `uzaktan/iki-adim/baslat` (parolayla; sır 10 dk bekler, yanıtta `otpauth://` adresi, karekod `uqr`),
   `.../onayla` (ilk kodla açar), `.../kapat` (parola ve kodla). **Neden şimdi yapılmadı:** (1) kurulum ekranı gerekir ve
   bugün her üyenin kendi hesabını yönettiği bir yer yok (Uzaktan yönetim › Erişim yalnız sahibin): yeni "Hesabım" yüzeyi
   (karekod, kod doğrulama, kapatma) ve giriş ekranında ikinci adım, `e2e/run.mjs` `ROUTES` ve tasarım turu ister;
   (2) telefon kaybında kurtarma tasarlanmalı: sahip Erişim'de üyenin iki adımını sıfırlar, sahibin kendisi için ortamdan
   tek seferlik yol (ör. `ASILPOS_UYE_IKI_ADIM_SIFIRLA=<eposta>`); (3) canlı Uzaktan girişini değiştirir: bir hata sahibi
   dışarıda bırakır, ayrı bir bağımsız inceleme ister. Sıra: bulut uçları ve testleri → giriş ekranında ikinci adım →
   Hesabım kartı → Erişim'de rozet ve sıfırlama. Örnek: ladmin'in isteğe bağlı iki adımlı girişi (lafmaliyet#154).
5. **Kurulumun kalanı (28 Kasım 2026):** görev yokken durdurulan sunucu yarıda kalan kurulumdan sonra başlatıcıyla,
   kurulumu çalıştıran kullanıcı olarak açılır (SYSTEM değil); oturum kapanınca durur. Görev yokken çalışan sunucu
   kafede beklenmiyor.
6. **Kasa açılışının kalanları (28 Kasım 2026):** (a) İnternet yokken sonraya bırakılan doğrulama, ilk gerçek gün
   kapandıktan sonra da hatırlatılır: şerit kalır, kasa ladmin girişiyle şubesine bağlanabilir (bu kaydı yalnız yeni akış
   yazar; Marina'da yok). Canlıya geçtikten sonra bağlanan kasaya ilk personel inmez; PIN'ler kasada verilir. (b) Teslim
   onayı panele gidemezse yalnız sunucu açılışında bir kez yeniden denenir; panel onaysız mührü 24 saatte zaten siler.
7. **ladmin'de eski günlerin "Kime"si:** lafmaliyet#144'ten (25 Kasım 2026) önce gelmiş alıcılı bir gün varsa ladmin
   "Kime"yi yeniden gönderimde doldurur (`planAsilposRecipientFill`); gerekirse Kasa › Geçmiş günler › Z › "Gönder".

## Çalışma kuralları (kısa)

- Her iş ayrı dal ve PR; dal adı `claude/` ile başlamaz; `main`'e doğrudan push yok. CI yeşilse squash ile birleşir
  (kurallar `AGENTS.md` › Git).
- Commit öncesi `npm run typecheck && npm test`; arayüze dokunduysan `npm run build && npm run e2e`
  (`ASILPOS_E2E_CHROME=/opt/pw-browsers/chromium` bulut ortamında).
- CI'ın "denetim" işi 36–41 dk sürer (9–12 Aralık 2026 koşuları; 30 Kasım'da 25–29 dk idi); süre sınırı 60 dk (45 dk
  sınırında pay 4–9 dakikaya inmişti). İş iptal olursa önce bir kez yeniden koşturulur. Koşu 50 dakikayı bulursa e2e
  bölünür (shard). "uzaktan · … · akış" düşmesi 1 Aralık 2026'da giderildi
  (e2e kurulum sorusunun gitmesini bekler ve iki açılış ekranından hangisi tutuyorsa onu denetler); yine düşerse iletideki
  adım ve ekran durumu nedeni söyler, yeniden koşturmak yetmez.
- Gizli değer hiçbir dosyaya ve commit'e girmez; `data/` ve `.env` asla.
- Sahip yazılımcı değil: arayüz ve belge dili sade Türkçe; ondan teknik adım istenmez.
