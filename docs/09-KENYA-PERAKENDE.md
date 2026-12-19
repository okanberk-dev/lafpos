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

8 ve 9'un tasarımı (9 Aralık; dört keşif, tasarım ve koda karşı eleştiri; görevler §4 "Dalga 2b", çalışma belgeleri
`docs/kenya/magaza-stok-*.md`):

- **Stoğun defteri kasada kalır; sayım, mal kabul ve stok çıkışı panelde belge olarak barkod okutularak yapılır.**
  Telefonla (kamera ya da Bluetooth okuyucu) panelde, ya da kasa bilgisayarında okuyucuyla aynı belgeye (KP-55). Kasa
  belgeyi çeker, farkı kendi defterinden hesaplar, yetkili panelde onaylar, kasa tek işlemde uygular. Neden panel: telefon
  kamerası yalnız `https`'te açılır (panel `https`, kasanın yerel ağ sayfası `http`), telefon kasadan bağımsız çalışır,
  birden çok kişi aynı sayıma katılır, onay uzaktan verilir. Bugün panelde mağaza hiçbir şey sayamıyor: sayım yalnız
  kafenin aylık hammadde sayımı, barkod alanı ve okuyucu yok.
- **Fatura ve muhasebe bağlantısı Kenya'da kapalı doğar ve zorunlu değildir.** Bugün eklenebilecek hazır bir bağlantı
  yok: Paraşüt Kenya şilinini desteklemediği için Kenya şubesinde açılamaz; başka sağlayıcı yazılmadı. İlk adımda şube
  ayarlarında durumu açıkça söyleyen kart ve muhasebeciye aylık Excel dışa aktarımı gelir (KP-51, KP-50); mağazanın
  seçeceği yazılıma bağlantı ayrı iştir ve o şubenin kendi yetkilisi bağlar (KP-54). KRA'ya satış bildirimi (eTIMS) bu
  bağlantı değildir, 2. karardaki gibi ayrı dalgadır.
- Yanıtı tasarımı değiştiren sorular §9'da (12–17); yanıt gelene dek oradaki varsayımla ilerlenir.

Ek (15 Aralık 2026):

10. **Mağazada kasiyer yanlış okuttuğu ürünü ilk 2 dakikada PIN'siz silebilir** (ya da adedini azaltabilir). Yalnız
    satır: bütün satışın iptali, süresi geçmiş satır, başka kasiyerin satırı, fişi yazdırılmış ya da ödemesi alınmış satış
    yetkili onayı ister. Onaysız silme de denetim kaydına yazılır (kasa 0.66.0).

Uygulama sırası (8 Aralık): KP-1 (sözleşme) → KP-41 (kasa), KP-4 (kasa), KP-2 + KP-3 + KP-42 (panel) → KP-7 (dil).

## Durum (10 Aralık 2026, 22:30)

**Son durum.** Kasada okanberk-dev/lafpos#309 … #319 ana dalda: plan ve sözleşme, kart başka POS'tan, şube profili ve
profil seviyesi, dil seçimi, para biçimi ve metinleri, gün yükünde para birimi, vergi oranları, perakende ön ayarı (0.46.0,
profil seviyesi 6) ve mağaza ürün alanları (KP-13, 0.48.0). Panelde okanberk-dev/lafmaliyet#437 … #443 ana dalda (KP-2,
KP-3, KP-10, KP-42 … KP-44, P0 … P5; göç 0127 canlıda); #437'nin ilk yayını düşmüş, sonraki yayın göçü uygulamıştı. Panelde
açık kalan tek iş okanberk-dev/lafmaliyet#445 (P6). Kalan işlerin sırası ve bilinen açıklar `docs/KALANLAR.md` › "Kenya
perakende" bölümünde. Aşağıdaki tablo her işin dalını ve inceleme özetini tutar; "Yazıldı" satırları birleşmiştir.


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
| P2 Gün yükünde para birimi ve mobil para, kabul kapısı, para birimi kilidi, hesap sözleşmesi (panel 0.67.1) | panel | `kp8-gun-para-birimi` (P1'in üstüne) | okanberk-dev/lafmaliyet#440 | Yazıldı; inceleme Tuzla ve Marina'nın yanıtını ve gün özetini taban dalla aynı buldu, üç bulgu düzeltildi. Hesap sözleşmesinin yeni baytlarını kasa K4'te alacak |
| P3 Dönüşmemiş para ekranları yabancı para birimli şubede kapalı; oraya tutar da yazılamaz (panel 0.67.2) | panel | `para-hazir-ekranlar` (P2'nin üstüne) | okanberk-dev/lafmaliyet#441 | Yazıldı; 59 ekran sınıflı (17 parasız, 42 para, hazır yok); incelemenin altı bulgusu düzeltildi (ikisi tutar yazan açık yoldu) |
| P4 "Tümü" yalnız ana para birimini toplar; yabancı şube seçicide ayrı grupta (panel 0.68.0) | panel | `tumu-ana-para` (P3'ün üstüne) | okanberk-dev/lafmaliyet#442 | Yazıldı; yabancı şube yokken 4.048 veri sorgusu taban dalla bayt bayt aynı; incelemenin üç bulgusu düzeltildi; "Kenya şubesi var" ölçümünde kalan satırların hepsi P6'nın. Düzeltme turunda eklenen istek belleği gerçek sunucuda ayrıca doğrulandı (33 sayfa × kapsam, dışa aktarım, zil, iki eylem: veri sorguları ve çıktı aynı; istekler arası sızıntı yok); denetim yeşil |
| P5 Para biçimleyicisinin temeli: `paraBicimi`, `seciliPara`, sayfa sağlayıcısı `SayfaParasi` ve `useParaBicimi`, kılavuz (panel 0.68.1) | panel | `para-bicimi-temel` (P4'ün üstüne) | okanberk-dev/lafmaliyet#443 | Yazıldı; hiçbir ekran dönüşmedi, Türkiye çıktısı aynı. İncelemenin beş bulgusu düzeltildi; en önemlisi: kabuktaki tek sağlayıcı gezinmede eski şubede kalıyordu (iki sekmeyle gösterildi), sağlayıcı sayfaya alındı |
| P6 Özet e-postaları, asistan (sesli asistan dahil), MCP, dışa aktarım, muhasebe paketi: ekran dışı çıktıların tek kaydı, kapalı yanıt, alıcı sessizce düşmez (panel 0.68.2) | panel | `tumu-eposta-asistan-mcp` (P5'in üstüne) | okanberk-dev/lafmaliyet#445 | Yazıldı; yabancı şube yokken 256 çıktı taban dalla bayt bayt aynı; "Kenya şubesi var" ölçümünde değişen satır kalmadı; incelemenin beş bulgusu düzeltildi. Sürüm numarası okanberk-dev/lafmaliyet#444 ile aynı: sonra birleşen artırır |
| P7 … P12 (§5.1) | panel | | | Sırada |
| Dalga 2b: mağaza stoğu panelde, barkodla; fatura bağlantısı isteğe bağlı (KP-45 … KP-56) | kasa, panel | | | Tasarım yazıldı ve koda karşı sınandı (9 Aralık); uygulama KP-20'den sonra, KP-51 ve KP-47 daha önce başlayabilir |
| KP-5a Para biçimi şube profilinden: biçimleyici, tam şilin yuvarlaması, profil seviyesi 2 | kasa | `para-bicimi` (`profil-seviyesi` üstüne) | okanberk-dev/lafpos#314 | Yazıldı; inceleme Türkiye çıktısını bayt bayt aynı buldu, üç bulgu ve bir köşe durumu düzeltildi |
| KP-5b Elle yazılmış simgeler, fiş son ekleri, banknot listeleri, Kenya profilli ekran taraması (kasa 0.45.0, profil seviyesi 3) | kasa | `para-metinleri` (KP-5a'nın üstüne) | okanberk-dev/lafpos#315 | Yazıldı; incelemenin beş bulgusu düzeltildi; Türkiye taraması 918 ekran, Kenya taraması 116 ekran, ikisi de sorunsuz |
| K1 … K4 Gün yükünde para birimi (kasanın payı): alan, iki yanıtın bekletilmesi, mobil para, hesap sözleşmesi (profil seviyesi 4) | kasa | `gun-para-birimi` (KP-5b'nin üstüne) | okanberk-dev/lafpos#316 | Yazıldı; gerçek Kenya gövdesi panelin şema okuyucusundan geçti; incelemenin dört bulgusu düzeltildi |
| KP-6a Vergi oranı listeleri tek kaynaktan ve profilden (kasa 0.45.1, profil seviyesi 5) | kasa | `vergi-oranlari` (K1 … K4'ün üstüne) | okanberk-dev/lafpos#317 | Yazıldı; inceleme Türkiye'de listeleri ve ret metinlerini taban dalla aynı buldu, dört bulgu düzeltildi (ikisi Kenya'da gerçek açıktı: oranı yüzünden atlanan panel kalemi hiç inmiyordu, profilden önce açılmış ürün kaydedilemiyordu); tam e2e sorunsuz |
| KP-12 Perakende ve yurt dışı ön ayarı: kapıların tek tablosu, sunucu kapısı, kurulum temizliği, mağaza ekran taraması (kasa 0.46.0, profil seviyesi 6) | kasa | `perakende-on-ayari` (KP-6a'nın üstüne) | okanberk-dev/lafpos#318 | Yazıldı; kafe kasasının menüsü, açılış verisi ve kurulumu sabit testlerle aynı; incelemenin yedi bulgusu düzeltildi; tam e2e sorunsuz (Türkiye 918, mağaza 149 ekran). "Adisyon" sözü mağazada 20 yerde KP-15'e bırakıldı |
| KP-13 Mağaza ürün alanları (stok kodu, grup kodu, nitelikler, satış birimi, liste fiyatı; yalnız ekleme göçü; kasa 0.48.0) | kasa | `magaza-urun-alanlari` (ana dalın üstüne) | okanberk-dev/lafpos#319 | Yazıldı; kafe kasasının ürün yanıtları sabit testlerle bayt bayt aynı; incelemenin dört bulgusu düzeltildi; ana dalın üstünde tam e2e sorunsuz (Türkiye 918, mağaza 153 ekran) |
| KP-13'ün ekran metinleri ve hataları çeviri sözlüğünde (kural 8; KP-32 ve KP-33'ün ilk parçası, kasa 0.58.0) | kasa | `urun-alanlari-dil` (ana dalın üstüne) | ana dalın tek PR'ı (dal `magaza-kasasi`) | Kasa 0.58.0 ile ana dalda (zincirin dokuz dalı tek PR'da birleşti); Türkçe metinler, hata iletileri ve kafe kasasının hata gövdeleri önce sabitlendi (`tests/urun-alanlari-tr.test.ts`, tabanda geçti), çeviriden sonra bayt bayt aynı; İngilizce seçili mağaza kasasında Mağaza bilgileri bölümü ve liste satırı İngilizce, yer tutucular en dar telefonda ve küçük kasa bilgisayarında sığar (mağaza taramasında denetlenir); incelemenin altı bulgusu düzeltildi (süslü parantezli ürün adında tekillik hatası Türkçeye düşüyordu) |
| KP-6b Vergi kodu sütunu: ürün ve kalemde `tax_code` (göç 0034, yalnız ekleme), satışta dondurma, döküm oran + kod anahtarlı (Z, gün sonu, Raporlar, fiş, gün yükü `z.vat[].code`), ürün ekranında kod seçimi, hesap sözleşmesi §6 (kasa 0.58.0, profil seviyesi 8) | kasa | `vergi-kodu` (`stok-defteri`'nin üstüne) | ana dalın tek PR'ı (dal `magaza-kasasi`) | Kasa 0.58.0 ile ana dalda (zincirin dokuz dalı tek PR'da birleşti); Türkiye'nin dökümü, fişi, Z'si ve gün yükü önce taban dalda sabitlendi, dalda aynı (`tests/vergi-kodu-tr-sabit.test.ts`); Kenya'da %16, %0 ve muaf ayrı satır (`tests/vergi-kodu.test.ts`); tam e2e sorunsuz (Türkiye 934, mağaza 165, Kenya 116 ekran). İncelemenin dört bulgusu düzeltildi (profilde olmayan oranın "B %10" satırı, yerel ürün listesinde ve ikiz planında kod, profilden düşen muaf kod, Türkiye'de biçimsiz kod alanı). Panel eşi: hesap sözleşmesinin §6 eki |
| KP-16a Mağaza kasasında stok defteri: hareket ve bakiye tabloları (göç 0033, yalnız ekleme), satış kapanınca düşme, iptal, ödeme iptali, yeniden açma ve iadede aynı işlemde geri alma, hasarlı iade, Yönetim › Stok (kasa 0.58.0, profil seviyesi 7) | kasa | `stok-defteri` (ana dalın e0a82c4'ü üstüne) | ana dalın tek PR'ı (dal `magaza-kasasi`) | Kasa 0.58.0 ile ana dalda (zincirin dokuz dalı tek PR'da birleşti); kafe kasasının satış, iptal, iade ve gün sonu etkileri önce taban dalda sabitlendi, dalda aynı (`tests/stok-kafe-sabit.test.ts`); panele istek yok (KP-16b). İnceleme düzeltmeleri: defter stoğun açıldığı anda başlar (önceki satışın iadesi ve ödeme düzeltmesi deftere yazılmaz), hizmet kalemin satış anındaki türüdür, kafede hasarlı iade alanı yok sayılır (`tests/stok-defter-basi.test.ts`); defterin başı sipariş kayıt sırasını da tutar: defterden sonra açılan satış, kasanın saati geri alınınca da düşer; deneme günleri silinince sıra daralır (kasa 0.66.1, `tests/stok-defter-sira.test.ts`) |
| KP-18 Ödemede işlem kodu: ödeme türünde ayar (sorulmaz, isteğe bağlı, zorunlu) ve ödemede `reference` (göç 0035, yalnız ekleme), aynı cinste tekillik (M-Pesa bütün geçmişte, kart aynı günde; cins kodun sorulduğu ödemeye donar, `payment_reference_kinds`), ikinci kullanım yetkili onayıyla ve denetim kaydında, iptal kodu serbest bırakır; ödeme penceresinde ve tahsilatta kod alanı, fişte kısa satır, gün sonunda ve günün raporunda kod listesi ve CSV (kasa 0.58.0, profil seviyesi 9) | kasa | `islem-kodu` (`vergi-kodu`'nun üstüne) | ana dalın tek PR'ı (dal `magaza-kasasi`) | Kasa 0.58.0 ile ana dalda (zincirin dokuz dalı tek PR'da birleşti); kafe kasasının ödeme, ödeme türleri, gün sonu, fiş ve veritabanı etkisi önce taban dalda sabitlendi, dalda aynı (`tests/islem-kodu-tr-sabit.test.ts`); Kenya kuralları `tests/islem-kodu.test.ts`'te (yarış dahil); mağaza taraması kod alanını, ayarı ve gün sonu listesini gezer. Kurulmuş Kenya kasasında veri göçü yok: yönetici Yönetim › Ödeme türleri'nde M-Pesa ve Card için "Zorunlu"yu seçer (yeni kurulum kendiliğinden zorunlu). Bilinen sınır: açık hesap tahsilatının iptal yolu yok, tahsilata yanlış yazılan kod serbest kalmaz (doğru kullanımı yetkili onayıyla) |
| KP-14 Büyük katalog: 3.500 ve 10.000 ürünle ölçüm (önce ve sonra), mağaza kasasında koşullu ürün listesi (açılışta işaret, liste ETag ve 304 ile), barkodla ürün ucu (barkod ve stok kodu, GTIN denkleriyle; 404, iki ürün eşleşirse 409), sunucuda arama (kasa 0.58.0; göç ve seviye yok) | kasa | `buyuk-katalog` (`islem-kodu`'nun üstüne) | ana dalın tek PR'ı (dal `magaza-kasasi`) | Kasa 0.58.0 ile ana dalda (zincirin dokuz dalı tek PR'da birleşti); kafe kasasının açılış verisi, menü yanıtı ve menü olayları önce taban dalda sabitlendi, dalda aynı (`tests/buyuk-katalog-tr-sabit.test.ts`); hedefler `docs/olcum/KP-14-buyuk-katalog.md`'de, deterministik denetimlerle tutulur (`tests/buyuk-katalog.test.ts`: dizinli sorgu planı, LIMIT, ürün başına bayt, 304); mağaza taraması koşullu yükü ve 304'ü dener. Panele ve siteye yeni istek yok. Uçları satış ekranı KP-15'te kullanacak |
| KP-15a Perakende satış ekranı: okutmadan satıra (odak neredeyse orada; arama ve adet kutusuna okutulan kod yazılmaz, işlem kodu kutusu okutmayı alır), aynı ürün yeniden okutulunca adet artar (indirimli ya da notlu satıra yeni satır), bilinmeyen kodda uyarı, sesli ve titreşimli; iki ürün eşleşirse seçim; sunucuda arama; adet, satır ve satış indirimi, ödeme ve fiş aynı ekranda (kasa 0.58.0; göç ve seviye yok) | kasa | `perakende-satis` (`buyuk-katalog`'un üstüne) | ana dalın tek PR'ı (dal `magaza-kasasi`) | Kasa 0.58.0 ile ana dalda (zincirin dokuz dalı tek PR'da birleşti); kafe kasasının sipariş ekranı, ödeme penceresi, fişi, Z'si, gün yükü ve açılış verisi aynı (kafe kasasında okuyucu dinleyicisi kurulmaz: önce taban dalda sabitlenen akış, `e2e/flows.mjs`); okutmadan satıra tarayıcıda ölçüldü (`docs/olcum/KP-14-buyuk-katalog.md` "KP-15a"). "Adisyon" sözü satış ekranında kalktı, satış ekranı dışında 18 yerde (yardım, patron, kasa ve gün sonu, raporlar, yönetim) kaldı; mağaza taraması adlarıyla raporlar. Panele ve siteye yeni istek yok. Giriş ve kilit ekranında ve yetkili onayında okutulan barkod PIN denemesi sayılmaz (kasa 0.65.1; yalnız perakende profilde, kafede giriş yanıtı ve ekran aynı; satış ekranının üstündeki onayda okutmayı satış ekranının kuralı ayırır). Yanlış okutulan satır: kasiyer kendi okuttuğu satırı ilk 2 dakikada yetkilisiz siler ya da azaltır, satışın iptali yine yetkili ister (sahibin 15 Aralık kararı; kasa 0.66.0, dal `kasiyer-satir-silme`; kafede istasyonsuz ürünün iptali onaylı kalır, `tests/satir-silme-kafe-sabit.test.ts`). Sırada KP-15b (beklet ve geri çağır aşağıda; kalanı aynı grubun öbür renk ve ebatları, müşteri ve KRA PIN'i) |
| KP-15b (ilk dilim) Satışı beklet ve geri çağır: İşlemler › Beklet (isteğe bağlı kısa ad), başlıkta "Bekleyen satışlar (n)", bütün kasalarda aynı liste; geri çağırınca ekrandaki dolu satış aynı işlemde bekler, boş satış açık kalır (o kasanın taslağıysa sıradaki yeni satış odur, başka kasanınsa onun kalır) ya da ürünsüzse kapanır; ikinci kasa 409 alır ve salt okunur kalır ("Bu satış başka kasada sürüyor", okutulan ürün eklenmez, ana eylem "Yeni satış"), bekleyen satışı izleyen kasa da öyle; yanıtı kaybolan geri çağırma aynı istek kimliğiyle bir kez kendiliğinden, sonra elle yinelenir (sunucu ilk sonucu döner, ikinci kez yazmaz; `sync_state` `geri-cagir:`, 24 saat); ödemesi alınmış satış bekletilmez; bekleyen satış Siparişler'den salt okunur açılır, "Satışa devam et" ile sürer; dar sütunda durum rozeti alt satıra iner, başlık kırpılmaz (kasa 0.62.0; göç 0037 yalnız ekleme: `parked_sales`; profil seviyesi artmaz: para, vergi, bildirim ve stok davranışı değişmez, geri inilen sürüm bekleyen satışı olağan açık satış görür) | kasa | `kp15b-beklet` (0.61.0'ın üstüne) | #368 (zincirin tek PR'ı) | Kasa 0.66.1 ile ana dalda (#368: zincirin yedi dalı 16 Aralık 2026'da tek squash'la birleşti). Yazıldı; `tests/perakende-beklet.test.ts` ve `e2e/perakende.mjs` `bekletAkisi` (iki kasa, kaybolan yanıt, dikey tablet ve başlık denetimi dahil). Uçlar `magazaSatis` ekinin arkasında (kafede 403, yazma yok); sipariş, ödeme ve gün sonu servislerine dokunulmadı. Bekleyen satış açık satıştır: gün sonunu tutar, toplu kapatmada bugünkü kuralla iptal sayılır. Panele ve siteye yeni istek yok |
| KS03 Sunucu kilitleri (KP-15a ve KP-15b'nin bilinen iki açığı): mağaza kasasında kasada gizli ürün yeni kaleme eklenmez ve satırının adedi artmaz (409 `gizli_urun`, ürünün adı yanıtta); bekleyen satışa ürün eklenmez, satırın adedi artmaz ve ödeme alınmaz, yazarkasaya da gönderilmez (409 `bekleyen_satis`, cihaz sepeti yazılmaz; geri çağrılınca hepsi çalışır; cihazdan gelen sonuç reddedilmez, çekilmiş para kayıtsız kalmasın). Ekran ikisini zaten engelliyordu; kilit öbür yollar için (eski sekme, ikinci kasa, kasa asistanı, başka cihazdan ya da AsilPOS Uzaktan'dan gizlenen ürün). Satırda kalan gizli ürün olduğu gibi ödenir; kalem iadesinin kalanı yeniden yazması yeni ödeme sayılmaz (kasa 0.67.2; göç yok, profil seviyesi artmaz: para, vergi, bildirim ve stok davranışı değişmez) | kasa | `ks03-sunucu-kilitleri` (`ks02-perakende-kimligi`'nin üstüne) | PR açılacak | Yazıldı; `tests/perakende-satis.test.ts`, `tests/perakende-beklet.test.ts`, `tests/perakende-beklet-yazarkasa.test.ts` (Türkiye mağazası: yazarkasa kapısı açık), `tests/perakende-kafe-kalanlari.test.ts`. Kafede gizli ürün bugünkü gibi satılır, elle kalmış bekletme satırı hiçbir şeyi engellemez (yazarkasaya gönderim dahil); yanıtlar ikizininkiyle aynı (testte karşılaştırılır). Reddedilen istek hiçbir satır yazmaz, tabletin gönderim kimliği ve ödeme denemesinin kimliği harcanmaz. Ekran değişmedi; ekranın yanıtsız isteği için yineleme anahtarı KS05'te. Panele ve siteye yeni istek yok |
| KS05 Satırın adedinde ve iptalinde yineleme anahtarı (bilinen açık D): adet ucu ve kalem iptali isteğe bağlı istek kimliği alır; aynı kişinin aynı kimlikli yinelemesi yazmaz, satışın güncel hâlini alır; aynı kimlik başka kişi, satır, işlem ya da gövdeyle 409 `istek_kullanildi` (`sync_state` `satir-istek:`, 24 saat). Satış ekranı her okutma, artış, azaltma ve satır silme için kimlik üretir, yanıt alınamazsa aynı kimlikle yanıt gelene dek yineler; kuyrukta ya da yolda istek varken Ödeme ve sıfır tutarlı Kapat kapalı (göç yok, profil seviyesi artmaz: para, vergi, bildirim ve stok davranışı değişmez) | kasa | `ks05-yineleme-anahtari` | PR açılacak | Yazıldı; `tests/perakende-yineleme.test.ts` (iki sürücüde) ve `e2e/perakende.mjs` `satisAkisi` (yanıtı kesilen artırma ve azaltma). Kimliksiz istek ve kafe uçları bugünkü gibi; yeni satırın kalem gönderimi zaten kimlikliydi, artık yanıt alınamayınca o da aynı kimlikle yinelenir. Panele ve siteye yeni istek yok |
| KP-45 Stok belgesi sözleşmesi: bağlantı sorusunda `stok` (sorguda kasanın seviyesi, yanıtta işaret ve panelin seviyesi), altı yeni imzalı uç (belge listesi, sonuç, durum, uygulandı, stok özeti, kasadan okutma olayı), kasa kimliği, saat ve sıra, eğitim, sürüm uyumu, "yokken" kuralları (yalnız belge, sürüm artmaz) | kasa, panel | `stok-belgesi` (kasada `stok-defteri`'nin üstüne, panelde ana dalın üstüne) | ana dalın tek PR'ı (dal `magaza-kasasi`) | Kasa 0.58.0 ile ana dalda (zincirin dokuz dalı tek PR'da birleşti); Kasada `docs/03-ENTEGRASYON.md` §4l, §1'e istisna satırı, §5'e dört satır, AGENTS.md kural 6; panelde `docs/MAGAZA-STOK-SOZLESME.md` (asistanın bilgisine girmez) ve `docs/ASILPOS.md`'de kısa bağlantı. İki belgenin ortak bölümü birebir aynı (karşılaştırıldı); Tuzla ve Marina'nın bağlantı sorusu ve yanıtının değişmediği yazılı. Uygulama KP-16b (kasa) ve KP-46a/b (panel) |
| KP-16b Panelden stok belgesi: bağlantı sorusunda `stok`, işaret başına belge listesi (sayfalı), mal kabul ve çıkışın tek işlemde uygulanması, sayım sonucu ilk okutma anındaki bakiyeye göre, onaylı sayımın yeniden hesabı, sonuç, durum ve uygulandı bildirimleri giden kutusundan, Yönetim › Stok'ta "Panelden gelen belgeler" (kasa 0.58.0, profil seviyesi 10; göç yok) | kasa | `kasa-stok-belgesi` (`buyuk-katalog` ile `stok-belgesi`'nin birleşimi üstüne) | ana dalın tek PR'ı (dal `magaza-kasasi`) | Kasa 0.58.0 ile ana dalda (zincirin dokuz dalı tek PR'da birleşti); kafe kasasının bağlantı sorusu ve istek düzeni önce taban dalda sabitlendi, dalda aynı (`tests/stok-belgesi-kafe-sabit.test.ts`); sözleşme uyumu panelin gövde şemalarının kopyasıyla ve sahte panelle (`tests/stok-belgesi.test.ts`), fark hesabı `tests/stok-belge-hesap.test.ts`. Kalan: özet (KP-24), kasadan okutma (KP-55). Perakende kimliği KP-22b ile okunuyor (`sayilmayanlar` doluyor) |
| KP-17a Günler arası iade: önceki iş günlerinin fişinden iade belgesi (fiş no, işlem kodu, tarih ve tutarla arama; satır ve adet, neden, satılabilir ya da hasarlı stok, iade süresi ve süre dışı yetkili onayı, "iade edilmez (hijyen)" işareti, `iade.yap` ve `iade.onay`, iade yolu asıl ödeme türlerinden ve tür başına sınırla, işlem kodu), iade fişi; Z'de "Önceki gün iadeleri" bloğu, nakit iade beklenen nakitten düşer; gün yükünde `iadeler` bloğu; hesap sözleşmesi §5 ve §9 (kasa 0.58.0, profil seviyesi 11; göç 0036 yalnız ekleme) | kasa | `gunler-arasi-iade` (`kasa-stok-belgesi`'nin üstüne) | ana dalın tek PR'ı (dal `magaza-kasasi`) | Kasa 0.58.0 ile ana dalda (zincirin dokuz dalı tek PR'da birleşti); kafe kasasında aynı günün iadesi, önceki günün reddi, Z ve gün sonu gövdesi önce taban dalda sabitlendi, dalda aynı (`tests/iade-kafe-sabit.test.ts`); akış `tests/iade.test.ts`. Kalan: KP-17b (değişim, mağaza kredisi); panelin `iadeler` bloğunu kabulü ve gösterimi yazıldı (Kasa raporu, Satışlar, beklenen nakitten nakit iade; Kasa raporu metninin aynası ve hesap sözleşmesinin kopyası, SHA; panelin o PR'ı panelin ana dalında, bu kasa sürümü ondan sonra birleşti). Satış ekranının (KP-15a) İşlemler menüsünden İade girişi ve "Satışa dön" kasa 0.59.0 ile (dal `kp17-satis-iade`) |
| KP-19 Fişin dili: şube profilinden, cihazdan değil (kasa 0.60.0); dili İngilizce mağazanın yeni kurulumunda hazır metinler İngilizce (kasa 0.61.0); satış fişi, müşteri ve işyeri nüshası, bütün fişlerin şube satırı ve KDV dökümünün başlığı İngilizce, mağazada fiş no, ödemeyi alan kasiyer ve para üstülü düzen, satış ve iade fişinde tarih profilin yereliyle (satış fişinde satışın kapandığı an) (kasa 0.63.0; göç ve seviye yok) | kasa | `kp19-fis-basliklari` (`kp15b-beklet`'in üstüne) | #368 (zincirin tek PR'ı) | Kasa 0.66.1 ile ana dalda (#368: zincirin yedi dalı 16 Aralık 2026'da tek squash'la birleşti). Satış fişlerinin İngilizcesi yazıldı; kafenin ve Türkçe mağazanın fişleri sabit dosyalarıyla aynı (`tests/para-sabit.test.ts`, `tests/fis-dili.test.ts`), Kenya mağazasının fişleri `tests/fis-kenya.test.ts` ile kilitli (öteki fişlerin şube satırı ve iade fişinin tarihi dahil), 80 mm ve 58 mm düzeni `e2e/fis.mjs`'te. Müşavire sorulacak: alt yazı "THIS IS NOT A TAX INVOICE" yeterli mi (§7.2). Gün sonu (X/Z), teslim ve deneme fişi İngilizce, eğitim gününün fişlerinde "THIS IS NOT AN OFFICIAL RECEIPT" damgası (yalnız dili Türkçe olmayan fişte, gün fişin ait olduğu günden; `tests/fis-gun-sonu-en.test.ts`; damga metni de müşavir teyidine açık). Banka gün sonu fişi bilerek Türkçe (Pavo'nun, Kenya'da yazarkasa yok). Satış fişinin okutulabilir iade kodu KS21'de |
| KP-22a Panelin mağaza alanları kasaya: menü eşitlemesi panelin perakende kaleminde (r<numara>) barkod, stok kodu, grup kodu, nitelikler, satış birimi ve liste fiyatını yalnız mağaza kasasında okur (kasa 0.64.0; göç yok, profil ve menü kipi seviyesi artmaz) | kasa | `kp22a-magaza-alanlari` (`kp19-fis-basliklari`'nin üstüne) | #368 (zincirin tek PR'ı) | Kasa 0.66.1 ile ana dalda (#368: zincirin yedi dalı 16 Aralık 2026'da tek squash'la birleşti). Yazıldı. Ayrım ülke ya da para biriminden değil, profilin mağaza ürün ekinden (isTuru perakende) ve kalemin kimliğinden; liste fiyatının tam birim kuralı şubenin parasından. Alan yoksa, null, boş metin ya da boş listeyse sütun boşalır; bozuk alan uyarıyla yalnız kendini düşürür; değişiklik ürün karşılaştırmasında ve denetim kaydında (liste fiyatı fiyat gibi). Barkod ya da stok kodu başka üründeyse (GTIN denkleri ve çapraz dahil) ürün kodsuz yazılır, uyarı ve bir kez denetim kaydı; kodu panelin yönetmediği ürün tutar. 304 tuzağına `magazaIzi`: geçişte bir kez koşulsuz çekim, sonra koşullu. Bu ürünlerde altı alan kasada 409 `synced_field`, çekmecede salt okunur. Kafe kasasında kayıt, ürün, denetim ve istek aynı (`tests/panel-magaza-alanlari-kafe.test.ts`); Kenya kuralları `tests/panel-magaza-alanlari.test.ts`'te. İncelemenin bulgusu (boş liste satış biriminde menünün tamamını düşürüyordu) düzeltildi |
| KP-11 (1. dilim) Uzaktan'da "Tümü" para birimine göre: toplam, toplamın günü, açılış verisinin şubesi, şubelerin ayar farkı ve asistanın `acik_adisyon` ile `sube_karsilastirma` araçları; başka para birimli şube kendi satırında kendi parasıyla, toplama girmez (kasa 0.65.0; göç ve seviye yok, kasa güncellemesi gerekmez: para biçimi kasanın gönderdiği profilden) | kasa (Uzaktan) | `kp11-tumu-para-birimi` (`kp22a-magaza-alanlari`'nin üstüne) | #368 (zincirin tek PR'ı) | Kasa 0.66.1 ile ana dalda (#368: zincirin yedi dalı 16 Aralık 2026'da tek squash'la birleşti). 1. dilim hazır ("Tümü" para birimine göre). Bütün şubeleri TL olan işletmede kayıt, yanıtlar, ETag'ler, ayar farkı, asistan araçları ve Upstash komutları bayt bayt aynı (`tests/uzaktan-tumu-tr-sabit.test.ts`); kural `tests/uzaktan-tumu-para.test.ts`'te, üç şubeli akış `e2e/uzaktan.mjs`'te. Kalan: tek şube ekranları ve ürün komutunun vergi listesi |
| KP-11 (2. dilim) Uzaktan'da tek şube seçiliyken o kasanın profili: para biçimi, vergi listesi ve kapılar seçili kasanın açılış verisinden, şube değişince yeniden, "Tümü"de profilsiz; patron paneli, raporlar, şubeler yan yana ve yerel ürünün fiyat penceresi şubenin parasıyla; mağazada masa, bar ve kafe raporları yok (kasa 0.67.0; göç ve seviye yok, kasa güncellemesi gerekmez) | kasa (Uzaktan) | `ks01-uzaktan-magaza` (`stok-defter-basi`'nin üstüne) | PR açılacak | Yazıldı; profilsiz kasada Uzaktan'ın çizimi bugünkü gibi (mevcut Uzaktan e2e'si değişmeden), kasa geçişi `tests/para-bicimi.test.ts`'te, kapılar ve sütunlar `tests/uzaktan-tek-sube.test.ts`'te, Kenya mağazası akışı `e2e/uzaktan.mjs`'te. Bilerek: mağazanın ekleri (perakende satış, iade, stok) Uzaktan'da açılmaz, adisyon ve ürün ekranları salt okunur; profil seviyesi artmadı (değişiklik yalnız Uzaktan'ın istemcisinde). Kalan: menü fiyat penceresi ve ürün formları (4. dilim), ürün komutunun vergi listesi (5. dilim), raporun vergi kodları ve asistan (3. dilim) |
| KP-11 (4. dilim) Uzaktan yönetimde mağaza: menünün fiyat penceresi ve ürün formları şubenin para biçimiyle (etiket, ilk değer, "5,000" beş bin şilin); şubeler yan yana'da pencere sütunun parasıyla (başka para birimi kilidi kalktı); Kasa sekmesinde servis modu, paket servis anahtarları ve yerel ikizler kartı ile ödeme dağılımının yemek kartı satırı profil kapısıyla; büyük boy uyarısında satış adı kasanın ülkesinin büyük harfiyle (göç ve seviye yok, kasa güncellemesi gerekmez) | kasa (Uzaktan) | `ks06-uzaktan-yonetim` (`k-b1-kalanlar`'ın üstüne) | PR açılacak | Yazıldı; profilsiz kasada ve "Tümü"de çizim bayt bayt aynı, kural `tests/uzaktan-yonetim-magaza.test.ts`'te, Kenya mağazası akışı `e2e/uzaktan.mjs`'te (Kasa sekmesi ve boy uyarısı adımları). Bilerek: raporların "Adisyon" sekmesi mağazada da kalır (satışların tek listesi; garson sütunu zaten "Kasiyer"); Kasa sekmesindeki gün sonu kartının kafe sözü ve "Pavo" metni dil işine kalır; profil seviyesi artmadı |
| KP-22b Panelin perakende kimliği kasada (KP-20b'nin kasa payı, panel B-03): ürünün kimliği panelden gelen mağaza kaleminin `r<numara>`'sından; stok sayımı panelden gelen ürünü kimliğiyle bulur, `sayilmayanlar` dolar, kimlikli ürün `disarida` sayılmaz; gün yükünde mağaza satırı `perakendeId` taşır; önceki gün iadelerinin belge listesi gövdenin bayt bütçesine sığar (kasa 0.67.1; göç yok, profil ve menü kipi seviyesi artmaz) | kasa | `ks02-perakende-kimligi` (`ks01-uzaktan-magaza`'nın üstüne) | PR açılacak | Yazıldı. Ayrım profilin mağaza ürün ekinden ve ürünün kimliğinden; kafe kasasında gün yükü, sayım ve istekler aynı (`tests/lafmaliyet-gun.test.ts` altın dosyası, `tests/stok-belgesi-kafe-sabit.test.ts`). Kimlik yalnız `lines[]`'te (ikram ve iptal taşımaz), aynı adla birleşen satır kimliksiz gider, barkod gönderilmez; 2.000 iade belgeli günde liste sondan kısalır, sayı, toplamlar ve KDV tam (`tests/gun-perakende-kimligi.test.ts`). Panel alanı KP-20b'ye dek atar |
| KS04 Ekranın varsayılan dili şube profilinden, kabuk metinleri İngilizce (KP-32/1, KP-32/9): cihazda seçim yoksa ekran şubenin dilinde açılır; giriş ekranı dili oturumsuz giriş yanıtının `dil` alanından (yalnız Türkçe değilse), girişten sonra açılış verisinin profilinden öğrenir; son bilinen şube dili cihazda ayrı anahtarla saklanır (seçim sayılmaz), sunucuya ulaşılamayan açılış da o dilde; cihaz seçimi üstün. Açılış ekranı, sunucuya bağlanılamadı ekranı, internet rozeti ve şeridi, güncelleme teklifi ve kabuğun şeritleri sözlükte (kasa 0.68.0; göç ve profil seviyesi yok) | kasa | `ks04-ekran-dili` (`ks03-sunucu-kilitleri`'nin üstüne) | PR açılacak | Yazıldı. Profilsiz kasada giriş yanıtı ve yerel depo bayt bayt aynı, Türkçe sözlük değerleri eski metinle harfi harfine aynı (`tests/ekran-dili.test.ts`); İngilizce şubede seçimsiz cihazın giriş ekranı, sunucu kapalıyken giriş ve açılış hatası, oturumlu kabuk İngilizce, Türkçe seçili cihaz Türkçe (`e2e/perakende.mjs` `ekranDili`). Kalan: `index.html`'in betikten önce çizilen açılış yazısı Türkçe; Uzaktan ve yönetim ekranları Türkçe (kapsam dışı) |
| KS07 Yetkili onayı, indirim ve neden pencereleri, ortak parçalar İngilizce (KP-32/2): yetkili onayının başlığı, uyarısı, düğmeleri ve işlemin adı (yetki adları sözlükte, mağazada kafe sözü geçmeyen adla); onay isteğinin ve yanlış PIN'in iletisi koddan (`approval_required`, `approval_invalid`, `approval_forbidden`); indirim penceresi ve neden penceresi (iptal, yeniden açma); ortak parçalar (Kapat, Vazgeç, zorunlu, boş alan iletisi, arama temizleme, adet seçici, yükleniyor, yeniden dene, zil, şifre kutusu) ve kapanış saati hatırlatması (göç ve profil seviyesi yok) | kasa | `ks07-onay-en` (`k-b1-kalanlar`'ın üstüne) | PR açılacak | Yazıldı. Türkçe sözlük değerleri eski metnin aynısı; Türkçe çizim değişmedi (`tests/onay-pencereleri-dil.test.ts`; sunucu ve yanıtlar dokunulmadı). İngilizce kasada 320 px telefonda satış indirimi, iptal ve yeniden açma pencereleri ve yetkili onayı Türkçesiz, taşmasız (`e2e/perakende.mjs` `bekletAkisi`). Hazır nedenler şubenin ayarından gelir, çevrilmez. Kalan: komut paleti, tükendi penceresi (mağazada açılmaz), lisans şeridi (iletisi sunucudan), site gelen kutusu, kasa asistanı |
| KS08 Ödeme penceresinin mağazada görünen metinleri İngilizce (KP-32/3): başlık ve toplam, tutar ve kalem seçimi, kalandan fazla tutar, ödeme türleri, nakit (verilen, tam, para üstü, eksik), kart ve M-Pesa, açık hesap, ödeme düğmesinin adımları, alınan ödemeler ve ödeme iptali sözlükte (`odeme.*`; göç ve profil seviyesi yok) | kasa | `ks08-odeme-en` (`k-b1-kalanlar`'ın üstüne) | PR açılacak | Yazıldı. Türkçe sözlük değerleri eski metinle harfi harfine aynı, ödeme mantığı ve istek gövdesi değişmedi (`tests/odeme-dili.test.ts`); seçimsiz mağaza kasasında kart, nakit ve M-Pesa ödemesi İngilizce taranır, Türkçe yok, istek gövdeleri bugünkü alanlarla (`e2e/perakende.mjs` `odemeIngilizce`). Bilerek Türkçe: mağazada kapalı kafe yolları (hesap bölme ve paylar, yemek kartı, bahşiş, yazarkasa, ciro dışı kapanış); pencerenin içindeki ortak düğmeler (Kapat, adet seçici, Vazgeç) KS07'de; hata iletileri KS09'da |
| KS09 Satış, ödeme, iade ve kasa yollarının hata iletileri şubenin dilinde (KP-32/4): sunucu Türkçe metni sözlükten kurar (`hata.*`; tam birim, indirim sınırı ve onaylayanın sınırı kişinin adı ve oranıyla, föy onayı, ödeme, iade ve kasa hareketi retleri, gün açma ve kapama nedenleri, geçersiz alan iletisi), şubenin dili Türkçe değilse yanıta anahtarı ve değerleri ekler; ekran iletiyi kendi dilinde kurar, Türkçe seçili cihazda sunucunun cümlesi aynen (göç ve profil seviyesi yok) | kasa | `ks09-hata-en` (`ks08-odeme-en`'in üstüne) | PR açılacak | Yazıldı. Profilsiz kasada hata gövdeleri eskisiyle bayt bayt aynı (seçilmiş 20 ret, KS09 öncesi ağaçta kaydedildi), Türkçe sözlük değerleri eski metnin harfi harfine aynısı; İngilizce mağazada aynı retler İngilizce ve Türkçesiz, tam birim şilinle (`tests/hata-dili.test.ts`). İngilizce kasada sınırı aşan indirimin yetkili onayı İngilizce iletiyle (`e2e/perakende.mjs` `bekletAkisi`). Bilerek Türkçe: mağazada kapalı kafe yolları (masa, birleştirme, hesap bölme, ikram ve ödenmez, yazarkasa, platform, bahşiş, oda), genel "bulunamadı" iletileri (İngilizcesi koddan), yönetim paneli uçları, kasa ekranının kendi metinleri |
| KS12 Gün sonu akışı İngilizce (KP-32/7a): açık satışlar adımı ve listesi (satışın adı türünden, elle kapatma nedeni kodundan; Türkçede sunucunun metni aynen), Hepsini kapat onayı ve ödenmez penceresinin başlığı, Kasayı say, Devredecek nakit, Günü kapat özeti, sonuç penceresinin başlığı ve düğmeleri; nakit sayımı, banknot satırları ve slip tutarları sözlükte (`gunSonu.*`, `sayim.*`, `acikSatis.*`); sayımın tuş takımına yazılan tutar şubenin parasıyla (tam şilinde "5,000"), özetteki teslim alıcısı "Bank" (göç ve profil seviyesi yok) | kasa | `ks12-gun-sonu-en` (`patron-gece-tasma`'nın üstüne) | #385 | Yazıldı. Türkçe sözlük değerleri eski metnin harfi harfine aynısı; profilsiz Türkçe kasada akışın, sayımın ve açık adisyonların 53 çizimi KS12 öncesi ağaçla bayt bayt aynı (`tests/gun-sonu-dil.test.ts`; sunucu ve yanıtlar dokunulmadı). İngilizce mağaza kasasında açık satışlar, Hepsini kapat onayı, sayım, devir, özet ve sayımsız kapanış Türkçesiz, 320 px'te taşmasız (`e2e/perakende.mjs` `gunSonuIngilizce`). Bilerek Türkçe: sayım adımının kasa hareketleri bölümü, sonuçtaki gün sonu özeti ve Z ekranı (KS13), ödenmez penceresinin içi (ödeme ekranıyla ortak), terimlerin açıklaması |
| KS13 Gün sonu özeti ve Z ekranı şubenin dilinde, mağazada kafe satırı yok (KP-32/7b, açık F'nin ekran yarısı): Z raporu ve ara rapor (X) gövdesi (karolar, ödeme türleri ve dağılım çubuğu, satış ve kasa dökümü, KDV, panel raporu kartı, en çok satanlar, "Gönder" bildirimi), gün sonunun sonuç özeti ve "Kasayı say" adımının hareket bölümü sözlükte (`kasa.z.*`, `kasa.ozet.*`; tarih ve saat dilde). Mağazada "Yazarkasadan geçmeyen" bloğu yazarkasası olmayan şubede (kapı `yazarkasa`), iptaldeki "hazırlandıktan sonra" dili Türkçe olmayan, bar ve mutfak ekranı kapalı şubede çizilmez: Z fişiyle aynı kapı (`zMutfaksiz`). Teslimin alıcısı "Banka" kayıtta Türkçe, ekranda dilin karşılığı (göç ve profil seviyesi yok) | kasa | `ks13-z-ekrani-en` (`patron-gece-tasma`'nın üstüne) | #386 | Yazıldı. Türkçe sözlük değerleri eski metnin harfi harfine aynısı; kafe ve Türkiye mağazasında Z ekranı, ara rapor, gün sonu özeti, hareket bölümü ve dağılım çubuğu eski ağaçla 36 senaryoda bayt bayt aynı çizilir; İngilizce mağazada Türkçesiz, kafe satırsız (`tests/z-ekrani-dil.test.ts`). Seçimsiz mağaza kasasında ara rapor, hareket bölümü, sonuç özeti ve ayrıntılı Z raporu patron ve kör kasiyerde, 320 px telefon dahil Türkçesiz ve taşmasız (`e2e/perakende.mjs` `zEkraniIngilizce`; kapanış isteği sayfada yanıtlanır, gün kapanmaz). Bilerek Türkçe: "Kopyala"nın panele yapıştırılan metni (panelin Kasa raporu formunun etiketleri) ve sunucunun WhatsApp metni; terim balonlarının açıklaması (terim sözlüğü Türkçe). Gün sonu penceresinin kendi adımları, onay özetindeki "Bugünkü hareketler" satırı (`movesLine`) ve alıcının adı (`recipientLabel`) KS12'de |
| KS14 Siparişler ve bugünün iadesi şubenin dilinde (KP-32/5, KP-19/3): Siparişler ekranı (sekmeler, kartlar, geçen süre, paket aşamaları, boş durumlar), Kapanan listesi ve araması, kapanan satışın dökümü, kalem iadesi penceresi ve satışın iptali sözlükte (`siparisler.*`; göç ve profil seviyesi yok); İade aramasında bugünün fişi "bulunamadı" yerine ayrı listede (yanıtta `todayRows`, yalnız eşleşen bugünkü fiş varken), satırı Siparişler › Kapanan'ı o fişin dökümüyle açar (Siparişler'e giremeyen rolde bağlantısız, "Siparişler’den yetkili yapar" notuyla); kör kasada listenin ödemeleri boş (Kapanan listesi ve dökümü gibi); bugünün fişine iade yazımı yine 409 `iade_bugun` | kasa | `ks14-siparisler-en` (`patron-gece-tasma`'nın üstüne) | #387 | Yazıldı. Türkçe sözlük değerleri eski metnin harfi harfine aynısı (`tests/siparisler-dili.test.ts`); profilsiz kasada Siparişler, Kapanan listesi, döküm (tam, kör kasa, online, ödemesiz) ve kalem iadesi penceresinin Türkçe çizimi KS14 öncesi ağaçla bayt bayt aynı (15 durum); bugünün fişi eşleşmeyince iade aramasının yanıtı eskisi gibi `{"rows":[]}`, önceki günlerin iadesi değişmedi, kafe iade uçlarına zaten giremez, kör kasiyere bugünün fişi ödemesiz (`tests/iade.test.ts`). İngilizce kasada İade aramasından bugünün fişine, Siparişler › Closed'da döküm, kalem iadesi (müdür PIN'iyle) ve satışın iptali Türkçesiz (`e2e/perakende.mjs` `siparislerIngilizce`). Bilerek Türkçe: kartın adı numarasız kafe siparişinde (`orderCardName`: "Tezgâh", "Gel-al", "Paket", numaratörde "Masa"; mağazada satış "No 12" adıyla görünür), ortak bileşenlerin kendi metinleri (başka dilim) |
| KS15 Mağaza satışına müşteri (KP-15b; KRA PIN alanı hariç, sahibin S-02 kararı): satış ekranının İşlemler › Müşteri seç'i kafenin müşteri penceresini açar (telefon ya da adla bul, yeni müşteri ekle, kaldır); müşteri adisyonun var olan ucuyla bağlanır (PATCH /api/orders/:id `customerId`, yeni uç yok), adı başlığın altında ve dili Türkçe olmayan mağazanın fişinde (fişte müşteri adı ayarından bağımsız; Türkçe fişler ayara bakar). Pencerenin metinleri sözlükte (`musteri.*`), mağazada damga kartı ve "adisyon" sözü yok. Sunucu kilidi: bekleyen satışın müşterisi değişmez (409 `bekleyen_satis`); aynı telefonun iletisi şubenin dilinde, adıyla (göç ve profil seviyesi yok) | kasa | `ks15-satis-musteri` (`patron-gece-tasma`'nın üstüne) | #388 | Yazıldı. Kafenin Türkçe penceresi KS15 öncesiyle bayt bayt aynı (sabit dosya KS15 öncesi ağaçta üretildi: `tests/musteri-penceresi-dil.test.ts`), Türkçe sözlük değerleri eski metnin aynısı; kafenin yanıt gövdeleri (aynı telefon, kapalı adisyon) eskisiyle aynı, kapanmış satışa müşteri bağlanmaz, yetkisiz kişi 403 (`tests/perakende-musteri.test.ts`). İngilizce kasada 320 px telefonda ve bilgisayarda müşteri seçimi, yeni müşteri, ret ve kaldırma Türkçesiz, fişte "Customer: …" (`e2e/perakende.mjs` `musteriAkisi`); Türkçe taramada pencere bütün satış görünümlerinde. Bilerek: müşteri ekranında müşteri adı yok (KS17), Müşteriler ekranı ve müşteri düzenlemenin iletisi Türkçe (KP-33), KRA PIN eTIMS ile (S-02) |
| KS16 Satış ekranında aynı grubun öbür renk ve ebatları (KP-15b): grup kodu olan satırın penceresinde "Öbür renk ve ebatlar"; pencere aynı grup kodunu taşıyan, satışta görünen ürünleri niteliği, stok kodu ve fiyatıyla listeler (satırdaki ürün işaretli, Tükendi durumuyla, kasada gizli ve şubenin menüsünden kaldırılmış ürün yok), seçilen ürün aramadan seçilmiş gibi satışa eklenir, satırdaki ürün seçilirse adedi artar. Yeni uç `GET /api/urunler/grup?kod=&limit=` (mağaza kapısı; en çok 50 ürün, fazlası `more`; ürünler açılış verisindeki biçimde, maliyet yalnız `rapor.maliyet` ile); kimlikler grup kodu dizininden, ürünler birincil anahtardan okunur, katalog belleği kurulmaz (göç ve profil seviyesi yok) | kasa | `ks16-renk-ebat` (`ks15-satis-musteri`'nin üstüne) | #389 | Yazıldı. Kafe kasasında uç 403 `profil_kapali`, hiçbir şey okunmaz; grupsuz ürünün satır penceresi eskisiyle aynı (düğme yok). Uç: sıra, gizli ve kaldırılmış ürün, limit, maliyet ve sorgu planı (`tests/urun-grubu.test.ts`); pencere ve satır düğmesi iki dilde (`tests/urun-grubu-penceresi.test.ts`). İngilizce kasada 320 px telefonda ve bilgisayarda seçim, tek istek, eklenen satır ve tek ürünlü grup (`e2e/perakende.mjs` `grupAkisi`). Bilerek: seçilen ürün satırın yerine geçmez, yeni satırdır (istenmeyen satır silinir); stok adedi pencerede yok (KS34); grup 50 üründen büyükse kalanı aramayla bulunur |
| KS17 Müşteri ekranı mağazada (KP-32/8, açık E): `GET /api/public/display-config` şubenin dilini taşır (`dil`; yalnız Türkçe değilse, para alanları gibi: profilsiz kasanın yanıtı bayt bayt aynı), müşteri ekranının kendi metinleri (`CustomerDisplayView`: sipariş başlığı, boş sipariş, toplam, kalan, ürün sayısı, indirim, ödenen, ödeme alındı, çağrı numarası) sözlükten (`musteriEkrani.*`) ve o dilde çizilir; cihazda seçilen dil ekranı değiştirmez (kasiyer Türkçe seçse de ekran şubenin dilinde), ekrandaki satışın adı da şubenin dilinde. İşletmenin yazdığı karşılama, teşekkür, duyuru ve karekod yazısı çevrilmez; yalnız boş bırakılan karşılama ve teşekkür sözlükten gelir. Yönetim › Müşteri ekranı önizlemesi aynı dili kullanır. Satış ekranı › İşlemler › Müşteri ekranı (yalnız ödeme alana; AsilPOS Uzaktan'da yok): yansıtmayı açıp kapatan anahtar, Kasa ve Kasa 2 seçimi (kasa bilgisayarında seçici yok), ekranı yeni pencerede açma ve tablete yazılacak adres; kafedeki pencerenin mağaza sözüyle aynısı (`MusteriEkraniPenceresi`, metinler `perakende.musteriEkrani*`). Açılan ya da değiştirilen ekran o satışta yansımaya başlar (`useCustomerDisplay`'e ekran adı verilir; kafede cihazın tercihi, eskisi gibi) | kasa | `ks17-musteri-ekrani` (`ks16-renk-ebat`'ın üstüne) | #390 | Yazıldı. Profilsiz kasada yanıtta `dil` yok; kafe ekranının 180 çizimi (üç tema, on durum) ve 27 kafe yanıtı önceki ağaçla bayt bayt aynı. Yanıt, çizim (Türkçe eski metinlerle harfi harfine, İngilizce), sözlük ve mağaza penceresi (`tests/musteri-ekrani-dili.test.ts`). Kasiyer Türkçe seçiliyken 320 px telefonda ve bilgisayarda yansıtmayı açma, Kasa 2, İngilizce ekran, kapatıp açma ve ödeme sonrası durumu (`e2e/perakende.mjs` `musteriEkraniAkisi`); pencere Türkçe taramada. Bilerek: Yönetim › Müşteri ekranı sayfasının kendisi ve önizlemenin örnek ürün adları Türkçe (KS28); müşteri ekranında müşteri adı yok; kafenin penceresine ve yansıtmasına dokunulmadı (kafede pencereden açılan yansıtma, adisyon ekranı yeniden açılınca başlar: kod okunarak görüldü, ayrı iş) |
| KS18 Yetkili onayında PIN dinleyicisi önce; azaltma nedeni şubenin dilinde (iki bilinen açık): düzenlenebilir satış ekranının üstünde açılan yetkili onayında (satır silme, adet azaltma, indirim) onayın PIN dinleyicisi öncelikli kurulur, satış ekranının dinleyicisi o sürede tuşa dokunmaz (onay açılırken yarıda tutulan okutma başladığı kuralla biter); okutmayı PIN istenen her yerdeki gibi uzunluk ayırır (§4j). Adet azaltmanın kayda geçen nedeni şubenin dilinde, kasiyerin ekran dilinde değil | kasa | `ks18-pin-once` (`ks17-musteri-ekrani`'nın üstüne) | #391 | Yazıldı. Hızlı yazılan PIN ve Enter onaya gider, 40 ms aralıklı 13 haneli kod PIN kutusuna düşmez, yarıda tutulan okutma ikiye bölünmez (`tests/giris-okutma-ekran.test.ts`; eski kancayla kırmızı); tarayıcıda satışın üstündeki onayda 40 ms aralıklı okutma uyarı verir ve istek atmaz, 5 ms aralıklı PIN ve Enter azaltmayı onaylar, kayıtta "Quantity reduced" (`e2e/perakende.mjs` `kilitliOkutma`). Profilsiz kasada neden eskisi gibi "Adet azaltıldı" (`tests/perakende-yineleme.test.ts`); kafede dinleyici hiç kurulmaz, kafe yanıtları ve çizimleri önceki ağaçla bayt bayt aynı. Bilerek: gerçek okuyucularla eşik denemesi yapılmadı (§7) |
| KS19 Kasada okuyucuyla mal kabul (KP-55a): belge listesinin `acik`'indeki mal kabuller Yönetim › Stok'ta "Açık mal kabuller" olarak görünür; "Okut" penceresinde okuyucunun yazdığı kod (barkod ya da stok kodu, adetle) olay olarak panelin AYNI belgesine gider (`POST /api/panel/pos/stok/belge/olaylar`, sözleşme §4l). Olay okutmada bir kez kimliklenir (uuid), giden kutusuna olay başına bir kayıt olarak yazılır, 20 olayda ya da 2 sn'de bir belge başına toplu gider (en çok 100 olay; `gonderim` her denemede); internet yokken bekler, yanıtı kaybolan gönderim aynı kimliklerle yeniden gider. "Geri al" eksi adetli olay (`geriAlinan`); `belge_kapali` olayları düşürür ("Yazılmadı (N)"); panelin sayıyla bildirdiği yazılmayan olaylar "Panelde denetleyin". Deneme modunda okutma 409 `training_mode`, kesirli birimli ürün 409, görünmez karakterler atılır. Uçlar `GET /api/stock/mal-kabul/:belge`, `POST …/okut`, `POST …/geri-al` (mağaza kapısı ve `stok.yonet`; kafede 403). Göç ve profil seviyesi yok | kasa | `ks19-mal-kabul` (`ks18-pin-once`'nin üstüne) | #392 | Yazıldı. Telefonun ve kasanın okuttukları sahte panelin tek belgesinde toplanır, gövde panelin şemasının kopyasıyla denetlenir; internet yokken istek yok, gelince bir kez; yanıtı kaybolan gönderimde olay belgede bir kez; en eski bekleyen olay beklerken sonrakiler gitmez; deneme modunda uçlar 409 ve kuyruk beklemede; kesirli birim 409, yalnız görünmez karakterli kod 400; panelin yazmadığı olay "denetleyin"; kafede uçlar 403 ve istek yok (`tests/stok-belgesi-olay.test.ts`). Tarayıcıda okuyucu gibi yazılan kod ve adetli okutma panele uuid'li olay olarak bir kez gider, geri alma asılın kimliğiyle (`e2e/perakende.mjs` `malKabulAkisi`); pencere taramada. Kafe yanıtları önceki ağaçla bayt bayt aynı. Bilerek: sayım okutması (KP-55b, sahibin S-06'sı) ve numune çıkış nedeni (S-14: sözleşmenin `neden` listesi, panel değişikliği ister) bu dilimde yok; kasa telefonun okuttuklarını göstermez (panelde) |
| KS20 Stok özeti panele gider (KP-24'ün kasa yarısı): mağaza kasası gün kapanınca, belge uygulamasından sonra (turda bir) ve "Denemeyi bitir"de (`deneme_bitti`, aynı işlemde) stok özetini giden kutusuna TEK kayıt olarak yazar (yenisi eskisinin yerine) ve `POST /api/panel/pos/stok/ozet`'e gönderir (sözleşme §4l): perakende kimliği olan bütün stoklu ürünlerin bakiyesi (sıfır dahil), kimliksiz stoklu ürün sayısı (`disarida`), panel saatine çevrilmiş an, gün sonunda gün. Deneme kipindeki özet `egitim: true` taşır (panel gerçek özetin yerine koymaz); `deneme_bitti` boş bakiyeyle. Panel son 24 saatte `stok` göndermediyse beklenir; 400 (saat kayması) ve 413 kalıcı, denetim kaydı, sonraki özet yerine geçer. Göç ve profil seviyesi yok | kasa | `ks20-stok-ozeti` (`kafe-yansitma`'nın üstüne) | #394 | Yazıldı. Gün sonunda (zamanlayıcının olayıyla) tek özet gider, gövde panelin şemasının kopyasına birebir uyar, bakiyeler kasanınki; internet yokken kuyrukta tek özet bekler, gelince bir kez; yanıtı kaybolan gönderim aynı anahtarla; panelin 400'ü (saat kayması) kuyruğu tıkamaz, denetim kaydı düşer; iki belge uygulanan turda bir özet; 24 saat kuralı; deneme kipinde `egitim: true`, "Denemeyi bitir" iki yolda da `deneme_bitti`; kafede kayıt da istek de yok (`tests/stok-ozeti.test.ts`, `tests/stok-belgesi.test.ts`). Tarayıcı koşusunda sahte panel özeti panelin şemasıyla denetler (`e2e/perakende.mjs` `stokOzetiDenetimi`). Bilerek: KP-24'ün panel ekranı panelde |
| KS21 Satış fişinde okutulabilir iade kodu (KP-19/4, KP-19/5): dili Türkçe olmayan mağazanın kasada açılan satışının yanıtında `fisKodu` (22 rakam: sürüm, şube izi, kasa izi, Z no, fiş no, satış kimliğinin izi, ISO 7064 MOD 97-10 sağlaması; `shared/fis-kodu.ts`), satış fişinin (müşteri nüshası; işyeri nüshasında yok) KDV dökümünün altında Code 128 (C kümesi, kendi kodlayıcı, `shared/barkod128.ts`) ve dörderli rakamlar. İade aramasında okutulan kod (KS19'un görünmez karakter arındırmasıyla) yalnız o şubenin o kasasının tek satışını açar; bozuk kod 400 `fis_kodu_bozuk`, başka şube ya da kasa 409 `fis_kodu_sube`/`fis_kodu_kasa`; bugünün fişi KS14 listesine. İade ekranında okuyucu dinlenir; satış ekranında ürün olmayan geçerli kod iade yetkisi olana "İadeye git". Deneme: kod deneme gününün fişinde de basılır, açılış iadenin kip kuralıyla (gerçek kipte deneme günü açılmaz). Göç ve profil seviyesi yok | kasa | `ks21-iade-kodu` (`ks20-stok-ozeti`'nin üstüne) | #395 | Yazıldı. Biçim, tek hane ve yer değiştirme hataları, arındırma, Code 128 tablosu ve sağlaması (`tests/fis-kodu.test.ts`, `tests/barkod128.test.ts`); fişin çizgilerinden 576 noktalık bitmap'e çizilip ayrı çözücüyle (`e2e/barkod-coz.mjs`) okunan kod İade aramasında tek satışı açar; 80 ve 58 mm kâğıdın görüntüsünden okunur (`e2e/fis.mjs`); tarayıcıda doğrudan basmanın yazıcıya giden görüntüsünden çözülen kod ertesi gün okutulunca döküm açılır, satış ekranında "İadeye git", iade yetkisiz kasiyerde yok (`e2e/perakende.mjs` `iadeKoduAkisi`). `fis-dili-tr` ve Kenya fişlerinin sabit dosyaları, kafe fişleri değişmedi. Dış bilgi: gerçek yazıcı ve okuyucuyla deneme yapılmadı |
| KS22 Uzaktan raporunda vergi kodları ayrı satır, CSV şubenin biçiminde, asistanın tek şube araçları şubenin parasıyla (KP-11/3, KP-11/8): Ciro'nun KDV dökümü uzakta da oran ve kodla toplanır (aynı %0 oranlı C ve A iki satır; anahtar ve sıra kasadaki `vergiDokumuTopla`'nınki). Raporların CSV'si sürüm kaydı başka para birimi söyleyen şubede virgül ayraç, noktalı ondalık, şubenin kesri ve ISO tarihle (`csvBicimi`); Türk lirası şubede bugünkü. Asistanın tek şube araçları başka para birimli şubede `paraBirimi` ekler; `guvenliCikti` birimi içteki satırlara da geçirir. Tutar hesabı değişmedi; göç ve profil seviyesi yok | kasa | `ks22-uzaktan-vergi` (`ks21-iade-kodu`'nun üstüne) | #396 | Yazıldı. Kodlu veride ayrı satırlar, kodlar toplanınca oran başına tutarlar ve dökümün dışındaki bütün alanlar kodsuzla aynı (`tests/uzaktan-raporlar.test.ts`); başka para birimli şubenin CSV'si şubenin biçiminde, Türk lirası şubeninki baytıyla aynı; Kenya şubesinde tek şube araçlarının bütün okunur tutarları KES, Türk lirası şubenin çıktısı aynı (`tests/asistan-uzaktan.test.ts`). Türkiye kasasının bütün Uzaktan rapor uçları, yedi CSV türü ve asistan araçlarının yanıtları önceki sürümle bayt bayt aynı (geçici aynılık koşusu). Bilerek: CSV başlıkları Türkçe; kasanın kendi Raporlar CSV'si Türkçe biçimde; asistan okunur tutarı birimin varsayılan kesriyle |
| KS23 Uzaktan'dan %16'lı ve muaf ürün, vergi kodu (KP-11/5): profilinde vergi bölümü olan kasa Uzaktan özetine `vergi` (profilin vergi bölümü) yazar; Uzaktan'ın ürün komutu oranları ve kodları bu görüntüden doğrular, ürün formu kasanın kodlarını gösterir ("%16 · B", "Muaf · A"); `urun.ekle`/`urun.duzenle` isteğe bağlı `kod` taşır (verinin sonunda, kasada `taxCode`). Görüntüsüz kasaya kodlu komut 409 `kasa_eski`; kasa imzadan sonra kendi profiliyle yeniden doğrular. Profil seviyesi 12 (kodlu komutu bilmeyen derlemeye Kenya kasası inmez; Türkiye kasası engellenmez). Göç yok | kasa | `ks23-uzaktan-kdv16` (`ks22-uzaktan-vergi`'nin üstüne) | #397 | Yazıldı. Sözleşme, bulut (409, görüntüyle doğrulama) ve Kenya kasası (%16 B, %0 C, muaf A yazılır; eski görüntünün D'si ve oranla çelişen kod reddedilir, denetim kaydında) `tests/uzaktan-vergi-kodu.test.ts`'te; Uzaktan'dan %16'lı ve muaf ürün eklemesi `e2e/uzaktan.mjs` (Kenya mağazası › vergi-kodu). Türkiye kasasına giden kodsuz ürün komutlarının doğrulaması, imza metni, HMAC'i, bulutun yanıtı ve kuyruğa yazılan kayıt, kasanın uygulaması ve özeti önceki sürümle bayt bayt aynı (geçici aynılık koşusu). Bilerek: Uzaktan'ın görüntüsü kasanın bir sonraki nabzına kadar eski olabilir (kasa yeniden doğruladığı için güvenli) |
| KS24 Önceki günlerin iadesi Patron'da, Uzaktan'da ve son gün sonu kartında; büyük kataloğun özeti bulutta sıkıştırılmış (KP-11/6, KP-11/7): patron panelinin canlı özeti bugünün iş günlerinde yazılan önceki gün iadelerini `iadeler` (`{count, total}`) olarak, Uzaktan'ın son gün sonu kartı Z'nin `oncekiGunIadeleri` bloğundan taşır; ekranda "Önceki gün iadeleri" satırı (belge sayısı ve toplam, ciroya dahil değil). Bulut 512 KB'ı aşan anlık görüntüyü Redis'e `gz:` önekli gzip olarak yazar, okurken açar; komut sayısı aynı. Para hesabı, Z ve fiş değişmedi; göç ve profil seviyesi yok | kasa | `ks24-iade-ozet` (`ks23-uzaktan-kdv16`'nın üstüne) | #398 | Yazıldı. İadeli günde canlı özetin, buluta giden özetin ve gün sonu kartının tutarı Z'nin bloğuyla eşit, ciro değişmez, iadesiz günde alan yok (`tests/iade.test.ts`); 10.000 ürünlü özet sıkıştırılıp yazılır, açılış verisi ve patron paneli aynı içerikle okunur, yazma ve okuma komutları eşiğin altıyla aynı, eşiğin altı düz JSON (`tests/uzaktan-kota.test.ts`); Uzaktan'da Kenya mağazasının iki satırı şilinle (`e2e/uzaktan.mjs` › iade). Türkiye kasasının patron özeti, buluta giden özeti ve gün sonu kartı, bulutun saklama ve sunuşu önceki sürümle bayt bayt aynı (geçici aynılık koşusu). Bilerek: bu sürümden önceki bulut sıkıştırılmış kaydı okuyamaz (503, sessiz yanlış okuma yok); patron panelinin öteki metinleri Türkçe |
| KS25 Ürünler ve yönetim kabuğu İngilizce (KP-33a): Yönetim › Ürünler'in görünen bütün metinleri (başlık ve açıklama, süzgeçler ve sekmeler, sayaç, tablo ve telefon kartları, satır eylemleri, boş durumlar, kurulum notu, site menüsü önizlemesi, kategori çubuğu, ürün çekmecesi ve formu, kayıt, kaldırma, tükendi ve eşitleme bildirimleri) ile yönetim kabuğu (kenar çubuğunun grupları, bölümlerin adı ve açıklaması, sayaçlar, üst şerit, Yönetim ana sayfasının başlığı, tablonun ve kurulum notunun varsayılan metni) sözlükten (`urunler.*`, `yonetim.*`); ekranın dili cihazın seçimi ya da şubenin profili. Kafede de seçili dilde (kafe Türkçe çalışır). Sunucu, yanıtlar ve kaydedilen veri değişmedi; göç ve profil seviyesi yok | kasa | `ks25-menu-ingilizce` (`ks24-iade-ozet`'in üstüne) | #399 | Yazıldı. Sözlüğün Türkçesi eski metnin harfi harfine aynısı, İngilizcede Türkçe harf yok, yer tutucular aynı; tükendi bildiriminin ve düzenleme yerinin Türkçesi ortak yardımcılarla eşit, bölüm adları dil değişince değişir (`tests/urunler-dil.test.ts`); İngilizce mağazada müdür listeyi, boş aramayı, çekmeceyi, kayıt bildirimini ve yeni ürünün uyarısını İngilizce görür, 320 px telefonda ve bilgisayarda (`e2e/perakende.mjs` › `yonetimIngilizce`). Türkçe kasanın Ürünler, Yönetim, Personel, Roller ve Ödeme türleri çizimleri (beş açılış, iki rol, çekmeceler) ve yönetim yanıtları önceki sürümle bayt bayt aynı (geçici aynılık koşusu). Bilerek: arama sözcükleri Türkçe kalır (İngilizce ad da aranır); Personel, Roller ve Ödeme türleri sonraki iki dilimde |
| KS26 Personel ve Roller ve yetkiler İngilizce (KP-33b): Yönetim › Personel (liste, sekmeler, arama, kişinin çekmecesi, yetki adları ve grupları, Asil panelindeki personel bölümü ve bağlama penceresi, bildirimler) ve Roller ve yetkiler (rol matrisi, telefonda rol seçimi, varsayılana dönüş, kaydedilmemiş değişiklik şeridi, bildirimler) sözlükten (`personel.*`, `roller.*`, `yetkiGrubu.*`; rol adı `rol.*`, yetki adı `yetki.*`). Yetkinin, rolün ve grubun kayıttaki anahtarı ve sunucunun Türkçe adları değişmedi; yalnız ekranın gösterdiği ad seçili dilde. Göç ve profil seviyesi yok | kasa | `ks26-personel-ingilizce` (`ks25-menu-ingilizce`'nin üstüne) | #400 | Yazıldı. Sözlüğün Türkçesi eski metnin harfi harfine aynısı, rol ve grup adlarının Türkçesi `shared/permissions.ts` ile aynı, Türkçe yetki ve grup adı bugünkü yardımcılarla eşit, İngilizcede Türkçe yok (`tests/personel-dil.test.ts`); İngilizce mağazada patron Personel listesini, kişinin çekmecesini ve kayıt bildirimini, yeni kişinin uyarılarını ve rol matrisini (telefonda ve bilgisayarda) İngilizce görür (`e2e/perakende.mjs` › `yonetimIngilizce`). Türkçe kasanın Personel ve Roller çizimleri ve yanıtları önceki sürümle bayt bayt aynı (geçici aynılık koşusu). Bilerek: denetim kaydına ve sunucunun hata iletilerine yazılan metin Türkçe |
| KS27 Ödeme türleri İngilizce (KP-33c): Yönetim › Ödeme türleri'nin görünen bütün metinleri (başlık ve açıklama, tablo sütunları ve telefon kartları, tür ve rapor alanı adları, satır eylemleri, boş durum, türün çekmecesi: kasa düğmesi, tahsilat yolu, işlem kodu ayarı, Asil yönetim panelinin Kasa raporu; bildirimler) sözlükten (`odemeTurleri.*`; işlem kodu ayarı `islemKodu.ayar.*`). M-Pesa ve kartın işlem kodu ayarı İngilizcede "Required". Kayıttaki tür ve alan anahtarları (`nakit`, `cash`…) ve yanıtlar değişmedi; göç ve profil seviyesi yok | kasa | `ks27-odeme-ingilizce` (`ks26-personel-ingilizce`'nin üstüne) | #401 | Yazıldı. Sözlüğün Türkçesi eski metnin harfi harfine aynısı, İngilizcede Türkçe yok, tür ve alan adları yalnız seçeneğin metninde (`tests/odeme-turleri-dil.test.ts`); İngilizce mağazada patron listeyi, M-Pesa ve kartın çekmecesini (işlem kodu "Required") ve yeni türün uyarısını İngilizce görür (`e2e/perakende.mjs` › `yonetimIngilizce`). Türkçe kasanın Ödeme türleri çizimi ve yanıtları önceki sürümle bayt bayt aynı (geçici aynılık koşusu). Bilerek: yemek kartının tahsilat yolu adları ve sunucunun yazarkasa notu (yalnız Türkiye kafesinde görünür) Türkçe; terimin açıklama balonu yalnız Türkçede |
| KS31 Stok defteri sırası ve sunucu araması (iki bilinen açık): sıra kaydı olan defterde sipariş yalnız kayıt sırasıyla defterin içinde ya da dışında sayılır (`defterDisi`; saate bakılmaz), sırasız eski kayıtta bugünkü gibi saatle; siparişi silen tek yol deneme silmesi, iki yolu da (deneme günlerinin silinmesi, "Denemeyi bitir") sırayı daraltır. Sunucu araması (`GET /api/urunler/ara`) kasa ekranının Türkçe ↔ İngilizce sözlüğünü ve yazım hatası toleransını aynı işlevlerle (`shared/urun-arama.ts` `variants`, `similarTo`) kesin sonuçlardan sonra ekler; benzerler yalnız ad ve kısa adda (göç ve profil seviyesi yok) | kasa | `ks31-stok-defter` (`ks27-odeme-ingilizce`'nin üstüne) | #402 | Yazıldı. Defterden önce saat ileriyken kapanmış satışın ödeme düzeltmesi ve yeniden açılıp kapanması malı ikinci kez düşürmez, sırasız kayıtta aynı satış saatle içeride (`tests/stok-defter-sira.test.ts`; eski kodla kırmızı); siparişi silen yolların taraması ve silmeden sonra saat doğruyken yeni satışın düşmesi daraltmayı bekler. İngilizce adla, Türkçe adla İngilizce ürün ve tek harf hatasıyla arama bulur, kasa ekranının benzerleriyle aynı (`tests/buyuk-katalog.test.ts`; eski kodla kırmızı). Türkçe aramanın bugünkü sonuçları aynı sırada önde (geçici aynılık: 64 Türkçe ve kod sorgusunun 192 yanıtından 165'i bayt aynı, 27'sinde yalnız sona eklenen ürünler); stok defteri ve bakiye çıktıları (iadeli, sırasız ve deneme silmeli senaryo) bayt aynı. Bilerek: sözlüğün kısa karşılıkları alt dize olarak eşleşir (kasa ekranındaki gibi: "çay" → "tea" "Teal"i de bulur) |
| KS28 Ayarlar İngilizce (KP-33d): Yönetim › Ayarlar ve yedek'in görünen bütün metinleri (başlık ve açıklama, servis modu, işletme ve fiş, kasa ve gün, gün sonu ve Z, şube kimliği ve kilidi, ödeme ve kilit, bar ve uyarılar, nedenler, yedek, kaydedilmemiş değişiklik şeridi, bildirimler ve onaylar) ile kartları (fiş yazıcısı, bulut yedeği ve geri yükleme penceresi, sürüm ve güncelleme, deneme modu ve yarım geçiş kartı) sözlükten (`ayarlar.*`); gece saatinin etiketi "01:00 (night)", sayılar ve büyük harf ekranın dilinde. Kaydedilen değerler (servis modu, seçenek sorma, saatler "SS:DD", nedenler) ve yanıtlar değişmedi; göç ve profil seviyesi yok | kasa | `ks28-ayarlar-ingilizce` (`ks31-stok-defter`'in üstüne) | #403 | Yazıldı. Sözlüğün Türkçesi eski metnin harfi harfine aynısı (servis modu adları, şubesiz kasa notu, Z yer tutucusu ve gece etiketi ortak sabitlerle eşit), İngilizcede Türkçe yok, kayıtta anahtar ve değer durur (`tests/ayarlar-dil.test.ts`); İngilizce mağazada patron sayfayı ve kartları, kaydedilmemiş değişiklik şeridini ve kayıt bildirimini İngilizce görür, İngilizce ekranda kaydedilen banknot sayımı ve "01:00 (night)" kapanış saati Türkçedekiyle aynı değeri yazar (`e2e/perakende.mjs` › `yonetimIngilizce`). Türkçe kasanın Ayarlar çizimi (üç kasa, iki rol, on bir durum) önceki sürümle bayt bayt aynı (geçici aynılık koşusu). Bilerek: "Denemeyi bitir" penceresi, sürüm seçme listesi ve onayları, sunucunun güncelleme ve lisans iletileri, kasa bilgisayarı modu kartı (yalnız Windows) ve ayarlara yazılmış metinler (nedenler, fiş üstü ve altı) Türkçe kalır |
| KS29 Tarayıcı demosunda Kenya mağaza çeşidi (KP-25a): demo şeridinde çeşit seçimi (kafe ya da "Store (Kenya)"; telefonda seçenekler penceresinde); mağaza çeşidi panelden kurulan mağazanın yolundan kurulur (`profilHaber` ile perakende profili, şilin, `en-KE`, İngilizce; `sitesizKurulum` ile kafe tohumu kalkar, ödeme türleri Cash, Card, M-Pesa, hesaplar Owner, Manager, Cashier) ve sahte ev tekstili kataloğuyla (13 ürün, mağaza içi barkodlar) ilk günün beş satışıyla açılır (`demo/magaza-senaryosu.ts`); iki çeşidin veritabanı ayrı saklanır, çeşit değişince sekmeler yeni çeşitle açılır, sıfırlama yalnız açık çeşidi siler. Demo şeridi ve rol seçimi sözlükten (`demo.*`); kafede servis modu ve platform siparişi eskisi gibi, mağazada yok. Ülke sabiti yok: çeşit profil ve kurulum yoluyla kurulur | kasa | `ks29-demo-magaza` (`ks28-ayarlar-ingilizce`'nin üstüne) | #404 | Yazıldı. Kurulumun profili, şube kimliği, ödeme türleri, katalog, hesaplar ve ilk gün; bugünkü satışın iadesi beklenen nakdi iade kadar düşürür, gün kapanır (`tests/demo-magaza.test.ts`). Tarayıcıda şeritten mağazaya geçiş, İngilizce sayfa, barkod okutup nakitle satış, satışın iadesi, gün sonu penceresi ve günün kapanışı, kafeye dönünce kafe verisi ve Türkçe yerinde (`e2e/demo.mjs`); kafe demosunun akışları ve taraması değişmeden yeşil, kafe çıktıları önceki ağaçla bayt bayt aynı (geçici aynılık koşusu). Bilerek: demo açılamadı ekranı (`DemoFailed`) Türkçe; mağaza demosunda örnek kampanya yok (kafenin happy hour'u) |
| KS32 Sitesiz kasada AsilPOS kimliği (kasa KALANLAR §4): siteye bağlı olmayan kasa (Madame Coco; mağaza, Türkiye dışındaki şube ya da `LAFFOGATO_URL`'siz kasa) açılış ekranında, sekme ve pencere simgesinde, bildirim simgesinde ve ana ekrana eklenen uygulamada (manifest "AsilPOS", açıklamada işletme adı yok) AsilPOS işaretini gösterir. Kasa derlemesi AsilPOS açılış sayfasını, manifest'i ve Uzaktan'ın simgelerini `dist/web/asilpos-kimligi/`'ne yazar (`vite.config.ts` `sitesizKimligi`, `sitesizAcilisi`, `sitesizManifesti`); kasa sunucusu sayfayı ve kimlik dosyalarını şubenin site bağına göre (`siteLinked`) aynı adreslerden verir, klasör adresle açılmaz (`server/app.ts`). Sayfanın `<html data-kimlik="asilpos">` işaretiyle React'teki açılış ekranı da AsilPOS karosunu çizer. Kimlik dosyalarının listesi tek yerde (`shared/kimlik.ts`). API yanıtı, göç ve profil seviyesi yok | kasa | `ks32-kasa-kimligi` (`ks29-demo-magaza`'nın üstüne) | #405 | Yazıldı. Sayfa, biçem, işaret ve manifest kuralları, eklentinin kasa, Uzaktan ve demo derlemelerindeki davranışı, sunucunun siteli, sitesiz, Kenya profilli ve klasörsüz derlemedeki yanıtları, React'teki eş (`tests/sitesiz-kimlik.test.ts`); tarayıcıda sitesiz kurulumun açılış ekranı ve React eşi AsilPOS, simge ve manifest bağlantıları AsilPOS dosyaları, siteli kasada sayfa ve kimlik dosyaları kasa derlemesinin kendi dosyaları (`e2e/sitesiz.mjs`). Siteye bağlı kasanın arayüz yanıtları (sayfa, simgeler, manifest, servis çalışanı, kimlik klasörü yolları), React'teki açılış ekranı ve Uzaktan derlemesinin kimlik çıktısı önceki sürümle bayt bayt aynı (derleme özetleri yer tutucuyla; geçici aynılık koşusu). Bilerek: giriş ekranının, rayın, müşteri ve çağrı ekranının L'Af karosu ve kasa bilgisayarının duvar kâğıdı işletme logosu işinde (DK2); geliştirme sunucusu (vite) kasanın kimliğiyle açılır |
| KS30 Mağazanın bir günü uçtan uca (KP-25b; yalnız test): seçimsiz cihazda (şubenin dili İngilizce) patron günü Kasa'dan açar, satış ekranında barkod okutup nakitle satar, gün sonunu üç adımda alır (sayılan beklenene eşit, sabahki kadar devreder, kalanı Bank'a teslim eder) ve günü kapatır; sonuç ekranından basılan Z fişi ve teslim fişi şubenin dilinde (`lang="en"`, Türkçe söz yok). Ertesi gün dünkü satış İade'de fiş koduyla bulunur, bir adet nakitle iade edilir; beklenen nakit iade tutarı kadar düşer | kasa | `ks30-magaza-gunu-e2e` (`ks32-kasa-kimligi`'nin üstüne) | PR açılacak | Yazıldı. `e2e/perakende.mjs` › `magazaninGunu` (tam koşuda ve akış koşusunda en sona). Uygulama kodu ve sürüm değişmedi. Bilerek: tarama kasası deneme modunda olduğundan açılış önerisi (dünün devri) yoktur, açılış tuş takımından yazılır; öneri varsa "Use this amount" kullanılır |

Sahipte: her PR'ın açıklamasının sonundaki araç satırını silmek ("iz denetimi" onu yakalıyor); panel göçünün provası;
birleştirme (ajan birleştirmez). Sıra: kasada lafpos#309 → #310 → #311 → #313 → #312 → #314 → #315 → #316 → #317 → #318; panelde
lafmaliyet#437 → #438 → #439 → #440 → #441 → #442 → #443.
Kasada sonra birleşen PR'da sürüm ve CHANGELOG çakışması beklenir (ana dal dala alınarak çözülür). Kasa ve panel PR'ları
birbirini beklemez: eski kasa profil alanını yok sayar, eski panel göndermez.

Bilinen açıklar (sıradaki işlerde kapanacak): panelde perakende şubede Ürünler, Fiyatlar ve Analiz ekranları kafenin ürünlerini gösteriyor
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
| K3 | Stoğun sahibi | **Kasa** defteri tutar (satışta ve iadede aynı işlemde); **sayım, mal kabul ve stok çıkışı panelde belge** olarak barkod okutularak yapılır, kasa çeker ve uygular; panele gün sonu ve belge sonrası özet (sahibin 9 Aralık isteği) | İnternet yokken satış doğru düşer; kamera yalnız `https`'te (panel) açılır, telefon kasadan bağımsız çalışır; kör sayım ve uzaktan onay; eTIMS stok bildirimini kasa yapar. Kasanın sözleşmesindeki "stok lafmaliyet'te" kuralına perakende istisnası KP-45'te yazılır. Reddedilenler: defter panelde (panel satışı gün sonunda öğrenir, internetsiz stok olmaz); sayım yalnız kasada (`http`'de kamera açılmaz, sahibin isteğini karşılamaz) |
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
| Stok defteri | Kasa | Satış, iptal ve iade kasada aynı işlemde; sayım, mal kabul ve çıkış panelden belge olarak gelir; gün sonu ve belge sonrası özet panele |
| Stok belgeleri (sayım, mal kabul, çıkış) | Panel | Barkod okutulur (telefon ya da kasadaki okuyucu) → kasa çeker (bağlantı sorusunun işareti) → sayımda fark kasadan panele → yetkili onayı → kasa tek işlemde uygular ve sonucu bildirir |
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
| `barkod` | Barkodla satış / Barcode sales | o | + | + | + | kasada satış ekranı (KP-15a), beklet ve geri çağır (KP-15b), öbür renk ve ebatlar (KS16) var |
| `varyant` | Renk ve ebat / Variants | - | + | o | + | kasada var: ürün alanları (KP-13), satış ekranında aynı grubun ürünleri (KS16) |
| `stok`, `malkabul`, `sayim` | Stok, mal kabul, sayım / Stock, goods receipt, count | o | + | + | + | `stok` kasada var (KP-16a: defter ve Yönetim › Stok); belgeler sırada (KP-16b) |
| `iade` | İade ve değişim / Returns and exchange | o | + | + | + | sırada (KP-17) |
| `magazakredisi` | Mağaza kredisi / Store credit | - | + | o | + | sırada (KP-17) |
| `mobilpara` | Mobil para (M-Pesa) / Mobile money | - | + (KE) | + (KE) | + (KE) | ödeme türü ve elle işlem kodu kasada var (KP-8, KP-18); otomatik onay sırada (KP-30) |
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

Fatura ve muhasebe bağlantısı (Paraşüt; ileride ülkenin sağlayıcısı) özellik kimliği değildir: kasaya gitmez, bir hesaba
bağlanır; Şube ayarları'ndaki kartta "bağlı / bağlı değil" olarak durur (KP-51). Yurt dışı şubede kapalı doğar, zorunlu
değildir. KRA eTIMS ayrıdır (Dalga 3). `stok`, `malkabul` ve `sayim` özelliklerinin defteri kasada (KP-16), belgeleri
panelde yazılır (KP-46, KP-48, KP-49); `barkod` kasada satışta (KP-15), panelde okuyucu bileşeninde (KP-47).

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
| KP-51 | panel | **Fatura ve muhasebe bağlantısı isteğe bağlı (yurt dışı şube).** (a) Paraşüt bağlantısında ülkesi TR olmayan şube ne bağlanan ne hedef olur (bugün Kenya şubesi Tuzla'ya, bir Türk şubesi Kenya'ya "aynı" bağlanabiliyor); (b) yurt dışı şubenin Şube ayarları'nda düz bilgi kartı: "Fatura ve muhasebe bağlantısı: bağlı değil (isteğe bağlı)"; Paraşüt'ün bu para biriminde kullanılamadığını, ülkede hazır bağlantı olmadığını, eTIMS'in ayrı olduğunu ve verinin Excel'le dışarı alınabildiğini (KP-50) söyler; (c) belgede fatura ile ilgili her yüzeyin (Faturalar, Tedarikçiler, fotoğraftan fiş, e-Arşiv ve Z okuma, muhasebe paketi, faturalı satış özelliği) Kenya'daki durumu ve onu kapatan görev. Sağlayıcı kaydı ve yazılım seçimi bu işte yok (KP-54) | KP-10 | S | Tuzla ve Marina'nın Şube ayarları sayfası ve Paraşüt hesapları aynı (test); Kenya şubesi Tuzla'ya, Türk şubesi Kenya'ya bağlanamaz; P9'dan önce yayında |

### Dalga 2: perakende çekirdeği

| # | Depo | İş | Bağımlı | Boyut | Kabul ölçütü |
| --- | --- | --- | --- | --- | --- |
| KP-12 | kasa | **Perakende ön ayarı.** `isTuru = perakende` → masasız kip, bar ve bahşiş kapalı; Masalar, Mutfak/Bar, rezervasyon, çağrı ekranı, karaoke, platformlar, seçenekler, yemek kartı, yazarkasa cihazı ayarı ve **Mal girişi (panelin hammadde defterine yazan ekran)** gizli ve uçları kapalı; perakende mal kabul panelde (KP-49). Tohum değişmez: `server/sync/sitesiz-kurulum.ts` temizliği kurulum ve açılış yanıtındaki profili okur; perakendede masa yazmaz, tohumun ödeme türlerini Cash, Card, M-Pesa ile değiştirir (aynı tek işlemde). Temizlikten sonra gelen profil bunları değiştirmez, yöneticiye uyarı düşer. Eğitim kipi `demoMode`'a ve vergi bildirimi durumuna bağlanır | KP-3, KP-4 | M | Perakende kasada bu ekranlar ve uçlar yok; kafe kasasında aynı; e2e perakende taraması |
| KP-13 | kasa | **Ürün alanları:** `sku`, grup kodu, serbest nitelikler (ad, değer: renk, ebat), satış birimi, liste fiyatı (boş bırakılabilir sütunlar), barkod dizini. KRA alanları (menşe ülke, ambalaj ve miktar birimi, sınıflandırma kodu, KRA ürün kodu) eTIMS dalgasında | — | S | Göç yalnız ekleme (`tests/geri-donus.test.ts`); kafe ürünleri etkilenmez |
| KP-14 | kasa | **Büyük katalog:** 3.500 ve 10.000 ürünle ölçüm (açılış yükü, arama); barkodla ürün ucu; sunucuda arama; ürün yükü koşullu | KP-13 | M | Ölçüm belgede; 10.000 üründe barkod okutmadan satıra süre ve açılış yükü hedefi ölçümle konur ve tutulur |
| KP-15 | kasa | **Perakende satış ekranı.** (a) Okut → satır, arama, adet, indirim, ödeme, fiş; (b) beklet ve geri çağır, aynı grubun öbür renk ve ebatları, müşteri ve KRA PIN'i. Var olan sipariş ve ödeme servisleri; "adisyon" ve "masa" sözü yok | KP-7, KP-12, KP-14 | L | Klavye gibi çalışan okuyucuyla odak nerede olursa olsun ürün eklenir; 320 px ve kasa ekranında e2e; toplamı sunucu hesaplar |
| KP-16 | kasa | **Stok defteri.** (a) Hareket, bakiye ve uygulanan belge tabloları (göç yalnız ekleme); satışta düşme, iptalde ve iadede geri alma aynı işlemde; hareket yazıldığı anla durur, panelden gelen harekette ayrıca **etkin an** (panelin onay anı, kasa saatine çevrilmiş); yalnız profil perakende ve `stok` açıkken; profil seviyesi +1; Yönetim › Stok: bakiye listesi, okuyucuyla arama, hareket geçmişi (`stok.yonet`). (b) **Panelden stok belgesi** (yazıldı: kasa 0.58.0, profil seviyesi 10): bağlantı yanıtındaki stok işareti, belge çekimi (bütçe satırı KP-45), bekleyen mal kabul ve çıkışlar sayım sonucundan ÖNCE uygulanır, sayımda ürün başına ilk okutma anındaki bakiyeye göre fark (etkin ana bakılır), sonuç, durum (bekliyor + neden) ve uygulandı bildirimleri giden kutusundan, onaylı belgeyi yeniden hesaplayıp tek işlemde uygulama; kasada karşılığı olmayan satır "uygulanmadı" diye bildirilir, kalanı uygulanır; "sayılmayanları sıfırla" bitiş anındaki beklenene göre eksi hareket yazar; eğitim işareti. (c) **eTIMS dalgasına taşındı:** "stok yetersizse satma" ve yetkili onayıyla anında düzeltme | (a) KP-13; (b) KP-16a, KP-22, KP-45 | M + M | Satış ve stok tek işlemde; aynı belge iki kez uygulanmaz; sayım açıkken tamamlanıp ilk okutmadan sonra uygulanan mal kabul farka girmez (test); bitişten sonra gelen mal kabul sıfırlamada kaybolmaz (test); menüde olmayan ürün şubeyi kilitlemez (test); her uygulama denetim kaydında; "Denemeyi bitir" stok tablolarını temizler; kafe kasasında stok kapalı ve davranış aynı; profilsiz kasada panele stok isteği gitmez |
| KP-17 | kasa, panel | **Günler arası iade ve değişim.** (a) Fişi bul, satır seç, neden, süre ve hijyen kuralı, yetkili onayı, iade yolu: asıl fişe bağlı ayrı iade belgesi (yalnız eksi tutar, neden kodu ve alıcı adı). **Satılabilir iadede stok geri gelir; hasarlı ya da satılamaz iadede gelmez** (aynı işlemde ayrı hareket türü). (b) Değişim iki kayıttır: iade belgesi + yeni satış, fark yeni satışın ödemesidir; mağaza kredisi. (c) Gün yükünde önceki gün iadesi ayrı blok; panel kabul eder, Kasa raporu ve Satışlar'da ayrı gösterir; hesap sözleşmesi | KP-8, KP-16a | L | Aynı satır iki kez iade edilemez; satılabilir iade stoğa döner, hasarlı dönmez; iade asıl günün ve bugünün cirosunu bozmaz; kafede "önceki gün iade edilemez" kuralı aynı; "Denemeyi bitir" iade ve kredi kayıtlarını temizler |
| KP-18 | kasa | **Ödemede işlem kodu:** ödeme kaydında referans alanı (M-Pesa kodu, kart onay kodu). Kod tür içinde tekildir; ikinci kullanım reddedilir, yetkili onayıyla aşılır ve denetim kaydına yazılır | KP-12 | S | Gün sonu M-Pesa ve kart için işlem listesi verir (kod, tutar, saat, kasiyer) ve dışa aktarılır |
| KP-19 | kasa | **Fiş:** dil ve para profili; oran başına matrah ve vergi tablosu (2 ondalık); mağaza adı, adresi ve PIN'i; iade fişi; eğitim fişi "THIS IS NOT AN OFFICIAL RECEIPT"; eTIMS alanları için yer | KP-5, KP-6, KP-7 | M | TR fişinin HTML'i bayt bayt aynı (KP-5a'nın testi); KES fişinde Türkçe sözcük yok |
| KP-20 | panel | **Perakende kataloğu:** şubeye bağlı, kafe ürün tablolarından ayrı model (barkod, SKU, ad, grup, renk, ebat, kategori yolu, liste ve satış fiyatı, vergi kodu, alış maliyeti; KRA alanları); kısa tasarım notu + göç | KP-2, K1 | M | Kafe ekranlarında tek perakende kalemi görünmez (tarama testi); barkod şubede tekil |
| KP-20b | panel | **Gün alımında perakende satırı:** satır şubenin perakende kataloğuna bağlanır; `resolvePosLine`'ın kafe adımları (kalem, site, ad eşleştirmesi) perakende şubede atlanır; Satışlar ve kâr bu katalogla hesaplanır | KP-8, KP-20 | M | Kenya gününün hiçbir satırı `products`'a bağlanmaz (test); Satışlar perakende şubede dolu |
| KP-21 | panel | **Toplu içe aktarma** (CSV/XLSX): şablon (KRA sütunları dahil), önizleme, doğrulama (tekillik, fiyat, vergi kodu; EAN-13 ise sağlama, başka biçim uyarıyla kabul), fark raporu, geri alma | KP-20 | M | 3.500 satırlık dosya önizlenir ve tek işlemde yazılır; hatalı satır nedeni ile listelenir; ikinci aktarım yalnız farkı yazar |
| KP-22 | panel, kasa | **Menü ucunda perakende kalemi:** kalemde barkod, SKU, grup, renk, ebat, vergi kodu, liste fiyatı, KRA alanları; sayfa tavanı; kasa okur ve ürünlere yazar (KRA ürün koduna dokunmaz); `PANEL_KDV` profildeki oranlardan. Menü kipi seviyesi artmaz (§3.3 kural 3) | KP-6, KP-13, KP-20 | M + M | Eski kasa ek alanları yok sayar; 3.500 kalem kasaya eksiksiz iner |
| KP-23 | panel | **Perakende ürün ekranı:** arama, **barkodla bulma (kamera ya da okuyucu: fiyat, öbür renk ve ebatlar, son bilinen stok)**, kategori ağacı, grup, toplu fiyat ve indirimli fiyat, vergi kodu, kategoriye toplu sınıflandırma kodu atama. Kim ne görür KP-56'nın tablosundan: stok adedi açık sayımın kapsamındaki üründe sayan personele gösterilmez (kör sayım), maliyet yalnız yetkiliye | KP-20, KP-47 | M | 3.500 kalemde liste akıcı (ölçüm); okutulan barkod ürünü açar; fiyat değişikliği denetim kaydında |
| KP-24 | kasa, panel | **Stok özeti panelde:** kasa gün sonunda ve her belge uygulamasından sonra ayrı uçla (gün yükünden ayrı; sözleşmesi KP-45'te) yollar; panelde Stok ekranı: kalan, tükenen, eksiye düşen, son sayım tarihi; stok değeri yalnız yöneticiye; açılış sayımının yapılıp yapılmadığı buradan okunur | KP-16a, KP-20, KP-46 | M + M | 10.000 üründe yük tek istekte 1 MB altında; kafe şubesinde ekran ve istek yok; özet kasanın bakiyesiyle aynı (test) |
| KP-32 | kasa | **Ortak ekranların İngilizcesi:** giriş, ödeme, kasa ve gün sonu, sunucunun perakende yollarındaki hata iletileri (kod + sözlük), bildirimler | KP-7, K6 | L | Kasiyerin bir günde gördüğü her ekran İngilizce (e2e akışı); TR çıktısı aynı |
| KP-25 | kasa | **Demo ve e2e:** tarayıcı demosunda Kenya perakende profili (`docs/DEMO.md`), e2e'de perakende rotaları ve İngilizce tarama | KP-15, KP-32 | M | Sahip demoyu tarayıcıda açıp satış, iade ve gün sonunu dener; perakende rotalarında Türkçe metin kalmaz |

### Dalga 2b: mağaza stoğu panelde, barkodla (sahibin 9 Aralık isteği)

| # | Depo | İş | Bağımlı | Boyut | Kabul ölçütü |
| --- | --- | --- | --- | --- | --- |
| KP-45 | kasa, panel (belge) | **Stok belgesi sözleşmesi:** kasanın `docs/03-ENTEGRASYON.md`'sinde yeni bölüm (sahiplik satırına perakende istisnası: defter kasada, belge panelde), senkron bütçesine satır ve AGENTS.md kural 6'ya çekim kuralı; panelde `docs/ASILPOS.md` bölümü. Bağlantı yanıtında stok işareti (yalnız perakende şubede, belgesi varken); kasa için imzalı uçlar: belgeleri çek, sayım sonucu, durum (bekliyor + neden), uygulandı, stok özeti, kasadan okutma olayı; dizi biçimleri, saat farkı, ilk okutma anı ve etkin an kuralları, hata kodları, eğitim işareti. **Şube yalnız imzadaki anahtardan bulunur; sorgudaki şube yalnız denetimdir.** Kasa, kurulumda ürettiği sır olmayan kasa kimliğiyle tanınır | KP-1 | S | İki depoda aynı alan adları; her alan için "yokken ne olur"; Tuzla ve Marina'nın bağlantı yanıtının değişmediği yazılı |
| KP-46a | panel | **Stok belgesi modeli ve eylemleri:** göç (belge, okutma olayı ve satır tabloları; yalnız ekleme; şubede tek açık sayım); durum makinesi ve sunucu eylemleri (yetki tablosu KP-56'dan); onaylı ama uygulanmamış belge nedenli "geri çek" ile geri alınır (stoğa etkisiz, işlem geçmişinde); bitirdikten sonra gelen okutma atılmaz, "geç gelen" diye yazılır ve belge yeniden kasaya gider (yalnız onaydan sonra reddedilir); mağaza eylemleri şubeyi belgeden alır, kapsam "Tümü" ise ya da şube perakende değilse reddeder; `docs/MAGAZA-STOK.md` | KP-20, KP-45 | M | Aynı olay iki kez gelince bir kez yazılır; "Tümü"de ve kafe şubesinde stok belgesi açılamaz (test); müdür başka şubenin belgesini hiçbir yoldan okuyamaz; menüde olmayan ürünlü belge şubeyi kilitlemez |
| KP-46b | panel | **Kasa uçları:** bağlantı yanıtına stok işareti (sorgu yalnız perakende şubede yapılır; okunamazsa alan gitmez); KP-45'teki imzalı uçlar; hammadde mal girişi ucu perakende şubeden 409; kasanın sürümü stok belgesini bilmiyorsa panel "kasanın sürümü desteklemiyor" der | KP-46a | M | Tuzla ve Marina'nın bağlantı yanıtı bayt bayt aynı ve sorularında stok tablosu okunmaz (altın test); başka şubenin anahtarıyla gelen istek o şubenin belgesini alamaz (test) |
| KP-47 | panel | **Barkod okuyucu bileşeni:** klavye gibi çalışan okuyucu dinleyicisi (zamanlama eşiği, Enter son eki, olayı yutma), kamera (tarayıcının kendi okuyucusu; yoksa çoklu doldurucu, WASM panelden sunulur), sağlama hanesi, aynı kod susturması, ses ve titreşim; güvenlik başlığına WASM izni yalnız mağaza sayfalarında | — | M | Android Chrome, iPhone Safari ve masaüstü Chrome'da EAN-13 okunur (elle deneme listesi PR'da); okuyucunun yazdığı kod odaktaki kutuya düşmez, insan yazımı düşer; Tuzla ve Marina'nın sayfalarında güvenlik başlığı aynı (test) |
| KP-48a | panel | **Mağaza sayımı, okutma** (telefon önce): Sayımlar, sayım aç (tam ya da bölüm), okut → adet, bilinmeyen barkod, elle adet ("geri al + yeni olay"), ilerleme; okutmalar sabit sözleşmeli uçla gider (sunucu eylemi değil: yeni yayın kuyruğu bozmaz), çevrimdışı kuyruk telefonda bekler; kör sayım: sayan personel, açık sayımın kapsamındaki ürünün beklenen miktarını hiçbir yanıtta almaz; iki dilli metin (şubenin dili); menüde ve telefonun alt menüsünde Sayım (boş hücre yok); "Tümü"de gizli | KP-46a, KP-47 | M | Tuzla ve Marina'nın menü ağacı ve "Tümü" menüsü aynı (test); iki cihazın aynı ürünü saydığı ve çevrimdışı kuyruğun boşaldığı e2e; sayım sürerken yeni yayın veri kaybettirmez; 3.500 ürünlü sözlükte okutmadan satıra 100 ms (ölçüm PR'da); 320 px'te tarama |
| KP-48b | panel | **Mağaza sayımı, bitiş ve onay:** Bitir (geride kalan cihazı adıyla söyler), fark listesi, tam sayımda sayılmayanlar için zorunlu seçim ("Değiştirme" ya da "Sıfırla"; varsayılan yok), yetkili onayı, iptal ve geri çek; aynı bölümde iki cihazdan gelen okutma "iki kez sayılmış olabilir" süzgecinde; eğitim kipinde onay uyarısı | KP-48a, KP-46b | M | Seçim yapılmadan onay olmaz; onay geri alınamaz, uygulanmamış belge geri çekilebilir; onaylanan belge kasada uygulanınca durumu "uygulandı" |
| KP-48c | panel | **Açılış sayımı dosyadan:** CSV/XLSX (barkod, adet, sayım zamanı), önizleme ve doğrulama, belgeye olay olarak yazma | KP-48a | S | 3.500 satır önizlenir; bilinmeyen barkod nedeniyle listelenir; sayım zamanı yükleme anı değil dosyadaki andır |
| KP-49 | panel | **Mal kabul ve stok çıkışı ekranları:** okut → adet, kaynak türü ve no (ithalat beyanı, tedarikçi faturası ya da düzeltme nedeni), serbest tedarikçi adı, Tamamla; çıkış nedenleri (hasar, kayıp, numune, mağaza kullanımı; yetkili); perakende şubede panelin kafeye özgü Zayi ekranı kapanır; katalogda `malkabul` metni "telefonla ya da okuyucuyla okutularak" | KP-46a, KP-47 | M | Tamamlanan belge kasada uygulanınca durumu "uygulandı"; kafe şubesinde Zayi aynı; alt menüde boş hücre kalmaz |
| KP-55 | kasa | **Kasa bilgisayarında okuyucuyla sayım ve mal kabul:** Yönetim › Stok'ta "Okuyucuyla say" ve "Mal kabul": okutmalar panelin AYNI belgesine imzalı uçla, giden kutusundan olay olarak gider (internet yokken bekler); kasa tam ekran kipinden çıkmaz, panel girişi gerekmez; kör sayım kuralı aynı | KP-15, KP-16b, KP-46b | M | Telefondan ve kasadan aynı sayıma okutulan adetler tek belgede toplanır; internet kesilip gelince olaylar bir kez yazılır; kafe kasasında ekran yok |
| KP-56 | panel | **Mağaza şubesinde kim ne görür, ne yapar:** rol × ekran × eylem tablosu belgede ve kodda (müdür kendi şubesinin ürün ve fiyatını yönetir mi: §9 soru 13; personel sayar ve mal kabul eder; fark, onay ve stok değeri yetkilide; kasiyer stok adedini görür mü: §9 soru 16); mağazanın Bugün ekranı ve telefon alt menüsü; yurt dışı ya da perakende şubenin personeli şubesiz kaydedilemez | KP-23, KP-48a | S | Tablodaki her hücre testle bağlı; şubesiz personel mağaza ekranlarını açamaz |
| KP-53 | panel | **Mağaza hesaplarının görünürlük taraması:** müdür ve personel rolüyle Kenya şubesi seçiliyken L'Affogato'nun ürün, fiyat, hammadde, tedarikçi ve rakamlarının hiçbir ekranda, eylemde, asistanda ve dışa aktarımda görünmediği test (şubesiz personel durumu dahil); bulunan açıklar aynı PR'da ya da adı konmuş görevle kapanır | KP-20, KP-23, KP-48a, KP-56 | S | Tarama yeşil; Kenya personeline panel hesabı bu PR'dan sonra açılır |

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
| KP-50 | panel | **Muhasebeci için dışa aktarım (yurt dışı şube):** aylık Excel: gün gün brüt satış, vergi koduna göre matrah ve vergi, ödeme türleri (M-Pesa ayrı), iadeler, stok çıkışları; şubenin para biriminde; KP-51 kartında düğme. Mağazanın bugün kendi başına yapabildiği tek "bağlantı" budur: açılışın hemen ardından | P6, P11, KP-6b, KP-17 | M | Tutarlar kasanın Z'leriyle aynı (test); TL ile KES hiçbir dosyada birleşmez; Türkiye'nin muhasebe paketi aynı |

### Dalga 5: sonrası (sahip isterse)

| # | Depo | İş |
| --- | --- | --- |
| KP-35 | panel, kasa | Kampanya: ürün ve kategori indirimi, promosyon kodu, "X al Y öde" (sitedeki kurallarla aynı: ürün başına tek indirim) |
| KP-36 | kasa | Müşteri kaydı ve Prestige hesabına bağlama; fiyatsız hediye fişi |
| KP-37 | panel, site | Site ile ürün, stok ve sipariş eşitleme; mağazadan teslim (site tarafı API verirse) |
| KP-38 | kasa, panel | Mağazalar arası stok aktarımı (ikinci mağaza açılırsa) |
| KP-39 | kasa | El terminali: AsilPOS'u açan, cihazın yazıcısını ve kartını kullanan Android uygulaması (cihaz belli olunca) |
| KP-40 | kasa, panel | Sürüm halkası (DS-12): Kenya kasası güncellemeyi ileri alınınca alır |
| KP-52 | panel | Etiket basımı: raf etiketi (ad, fiyat, barkod) ve barkodsuz ürüne mağaza içi kod, A4 etiket kâğıdına PDF. **Koşul:** §9 soru 6'nın yanıtı "barkodsuz ürün var" ise ilk açılış kümesine girer |
| KP-54 | panel | Yurt dışı şubenin muhasebe sağlayıcısı bağlantısı (mağazanın seçtiği yazılım; §9 soru 14): şubenin kendi yetkilisi bağlar ve ayırır (KP-34), "ayır" belirteci sağlayıcıda iptal eder, belirtecin her kullanımı işlem geçmişinde, sır yedeğe girmez; faturalara para birimi (yalnız ekleme) ve o şube için ilgili ekranların açılması; L'Affogato yöneticisinin bu veriye erişimi sahibin kararı (§9 soru 13). **Koşul:** soru 14'ün yanıtı ve müşavirin onayı; P3, P4, KP-20 yayında |

## 5. Sıra

Bağlayıcı olan §4'teki **Bağımlı** sütunudur. Üç kol paralel yürür:

- **Panel:** KP-2 → KP-3; KP-2 → KP-10; K1 gelince KP-9 ve KP-20 → KP-20b, KP-21, KP-23.
- **Kasa:** KP-4 → KP-5, KP-6, KP-7, KP-12; KP-13 → KP-14 → KP-15; KP-13 → KP-16 → KP-17.
- **Süreç:** KP-0 ilk gün başlar (kod beklemez).
- **Mağaza stoğu (Dalga 2b):** panelde KP-20 → KP-46a → KP-46b, KP-48a → KP-48b, KP-48c, KP-49 → KP-56 → KP-53; KP-47
  bağımsız, KP-48a ve KP-49'dan önce; KP-51 her an, P9'dan önce. Kasada KP-13 → KP-16a → KP-16b → KP-55. Sözleşme (KP-45)
  hepsinden önce. Panelde göç sırası: KP-20 → KP-46a → KP-24.

**Kritik yol:** KP-13 → KP-16 → KP-17 → KP-26 → KP-27 → KP-28 → KP-29 (a, b). KP-27 ayrıca K4'e ve test hesabına,
KP-29b KRA'nın inceleme süresine bağlıdır.

Aynı dosyaya yazan PR'lar aynı anda açılmaz; birleşme sırası:

- Göç üreten kasa PR'ları (aynı şema dosyası, sıradaki göç numarası): KP-13 → KP-6b → KP-18 → KP-16a → KP-17 → KP-15b (0037).
- `src/lib/print.tsx`: KP-5b → KP-7 → KP-19.
- Gün yükü (`server/sync/lafmaliyet.ts`): KP-8 → KP-17 → KP-24.

### 5.1 Panelde para birimi: kesin sıra (KP-8'in panel payı ve KP-9)

Tasarım koda karşı sınandı (9 Aralık). Kararlar:

- **Biçim:** açık biçimleyici, `paraBicimi(birim)`. TRY'de bugünkü `tl`, `tl2`, `tlUnit`, `money` fonksiyonlarının kendisi
  döner (kimlik eşitliği testle sabit), bugünkü çağrılar değişmez. Sunucuda `seciliPara()`; istemcide sayfanın koyduğu
  bağlam. Bağlamın varsayılanı TRY değil "bilinmiyor"dur: sağlayıcı yokken yabancı şubede tutar "—" yazılır, ₺ yazılmaz.
  Sağlayıcı panelin kabuğunda değil sayfadadır (P5'in incelemesi: Next gezinmede düzeni yeniden çizmez, kabuktaki değer
  başka sekmede şube değişince eski şubede kalır); zil ve asistan tutarı kendi eylemlerinde `seciliPara()` ile üretir.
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

Mağazada ilk satış için gerekenler (eTIMS'siz, sahibin 8 Aralık kararı): **KP-1 … KP-23 (KP-20b dahil; KP-16c hariç,
eTIMS dalgasına geçti), KP-32, KP-41 … KP-49 (KP-46a/b, KP-48a/b/c), KP-51, KP-53, KP-55, KP-56.** eTIMS dalgası (KP-0,
KP-16c, KP-26 … KP-29) sonradan gelir; o güne kadar satış belgesini mağaza başka yoldan keser.

Açılış koşulları (görev değil, denetim listesi):

1. KP-9 (b, c) yayında: yoksa panel Kenya şubesini açtırmaz ve gününü kabul etmez (§5.1'in iki kapısı: P9 ve P12).
2. KP-11 birleşene kadar Kenya kasası sahibin Uzaktan hesabına bağlanmaz (yoksa Uzaktan'ın "Tümü"sü TL ile KES'i
   toplar). KP-11'in 1. dilimiyle (kasa 0.65.0) "Tümü" TL ile KES'i toplamaz ve Kenya'nın ileri günü kafeleri toplamdan
   düşürmez. 2. dilimle (kasa 0.67.0) tek şube ekranları (patron paneli, raporlar, ürün listesi, şubeler yan yana)
   şilinle yazar, yerel ürünün fiyatı şilin kuralıyla okunur ve mağazada masa, bar ve kafe raporları görünmez. 4. dilimle
   menü fiyat penceresi ve ürün formları şilinle yazar ve okur, Kasa sekmesinde ve ödeme dağılımında kafe kartları yok.
   Koşul 5. dilim (Uzaktan'ın ürün komutunda %16 ve vergi kodu) birleşene kadar sürer.
3. Kenya kasası canlı başlatmadan önce elle gönderime alınır (K9); güncelleme, eTIMS sözleşme testleri o derlemede
   geçtikten sonra gönderilir.
4. §7'deki müşavir teyitleri alındı.
5. Kenya personeline ve müdürüne panel hesabı KP-53'ün taraması yeşil olduktan sonra açılır.
6. Açılış sayımı panelde (KP-48, dosyadan ya da okutarak) kasa gerçek kullanıma geçtikten sonra yapılır ve uygulanır;
   stok defteri bundan doğar.

Açılışı beklemeyenler: KP-24, KP-25, KP-30, KP-33 ve KP-50 açılıştan hemen sonra; KP-31, KP-34 ve Dalga 5 (KP-52, KP-54
dahil) koşula bağlı.

## 7. Kod dışı ön koşullar (mağaza ve sahip)

1. Mağazayı işleten Kenya şirketinin adı, KRA PIN'i, KDV kaydı; eTIMS test ortamına (etims-sbx.kra.go.ke) kayıt (KP-0).
2. **Kenya'daki mali müşavire sorulacaklar:** KDV kaydı ve ürünlerin oranı; etikette KDV dahil fiyat; nakitte
   yuvarlama; stok bildirimi yükümlülüğü (ciro eşiği, yürürlük); internet kesintisi prosedürü (24 saat içinde KRA'ya
   yazılı bildirim, yedek kayıt yolu; mağazaya yazılı talimat); bağımsız kart cihazında tutarın elle işaretlenmesi; ODPC
   kaydı (müşteri adı ve PIN'i saklanacak); kasanın bilgi fişindeki "THIS IS NOT A TAX INVOICE" yazısının yeterliliği.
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
| Katalog büyüklüğü (3.500+, ileride 10.000) kasayı ve menü ucunu zorlar | KP-14 kasada ölçtü ve hedefleri koydu (`docs/olcum/KP-14-buyuk-katalog.md`): 10.000 üründe okutmadan satıra p95 13 ms (önce 249), yeniden açılışta ve menü olayında liste inmez (önce 6,6 MB), ilk açılış 372 KB gzip (kasiyer; maliyet gören ~430 KB, önbelleğe yazılmaz); hedefler sorgu planı, sınır ve bayt denetimiyle tutulur (10.000 ürünlü boyut testi dahil). KP-15a satış ekranında tarayıcıda ölçtü: okutmadan satırın çizilmesine 10.000 üründe p95 78 ms (hedef 150), katalogla büyümüyor. Menü ucunun (panel) 3.500 kalemi KP-22'de |
| 3.500 kaleme KRA sınıflandırma kodu atamak el işi | Dosyada sütun; kategoriye toplu atama (KP-23); kodsuz kalem satışa çıkmaz |
| Site lansman öncesi: fiyat ve stok verisi gerçek değil | Katalog mağazanın dosyasından; site verisi yalnız örnek |
| eTIMS şartnamesi çelişkili ve değişiyor (stok duyurusu Eylül 2026) | Her belirsizlik test ortamında doğrulanır; oranlar ve kodlar KRA'nın listesinden okunur, koda gömülmez |
| Kart cihazı belirsiz | Elle işaret yolu açılışa yeter (K5); işlem kodu tekil ve gün sonunda listeli (KP-18, kasada yazıldı: M-Pesa kodu bütün geçmişte, kart onay kodu aynı günde tekil; ikinci kullanım yetkili onayıyla ve denetim kaydında; gün sonu ve günün raporu kod listesini ve CSV'sini verir, kodsuz ödemeyi ayrıca sayar; türün cinsi ya da ayarı sonradan değişse de geçmiş günün listesi değişmez; kod panele gitmez, Uzaktan'ın canlı özetinde açık satışla görünür; otomatik mutabakat KP-30 ve P11'de) |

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
12. "Fatura entegrasyonu olmasın" derken KRA'ya satış bildirimi (eTIMS) de mi isteğe bağlı, yoksa yalnız Paraşüt gibi
    muhasebe ve alış faturası bağlantısı mı? **Varsayım:** yalnız muhasebe bağlantısı; eTIMS 2. karardaki gibi ayrı dalga.
13. Kenya şubesinin ayarlarını, ürün ve fiyatını ve ilerideki muhasebe bağlantısını kim yönetecek: Asil'in yöneticisi
    mi, mağazanın kendi yöneticisi mi? L'Affogato'nun yöneticileri mağazanın muhasebe bağlantısını görebilsin mi?
    **Varsayım:** bugün Asil'in yöneticisi; "Şube sahibi" rolü (KP-34) gelince mağaza kendi şubesinde kendisi yönetir.
14. Kenya mağazası ya da muhasebecisi hangi muhasebe yazılımını kullanıyor ya da kullanacak? **Varsayım:** bağlantı
    yazılmaz; aylık Excel dışa aktarımı (KP-50) yeter, KP-54 bekler.
15. Sayım mağazada neyle yapılıyor: telefon, el terminali, kasa bilgisayarındaki okuyucu? **Varsayım:** ikisi de;
    telefonla panelde (KP-48) ve kasadaki okuyucuyla (KP-55), aynı belgeye.
16. Kasiyer satış ekranında stok adedini görsün mü ("mavisi var mı?")? **Varsayım:** görür; yalnız açık sayım sırasında,
    sayımın kapsamındaki üründe sayan kişiye gösterilmez.
17. Paraşüt Kenya şubesinde hiç açılabilsin mi? Paraşüt Kenya şilinini desteklemiyor. **Varsayım:** açılamaz
    (sağlayıcının sınırı); mağaza Türkiye'deki bir şirket adına Paraşüt kullanacaksa söyleyin.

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
- Panelde kamerayla barkod okutma: iPhone Safari'de çoklu doldurucunun hızı; Bluetooth okuyucunun tuş aralığı; WASM
  izninin yalnız mağaza sayfalarına verilebildiği.
- Madame Coco'da adetle satılmayan ürün (metre gibi) olup olmadığı.
- Paraşüt'ün Kenya şilinini desteklemediği dış kaynaktan okundu; hesap üstünde denenmedi.
- Panelin yayın sırasında açık sayfaların eski sürümle çalışmayı sürdürüp sürdürmediği (okutma ucu bu yüzden sabit
  sözleşmeli yazılır).

## 11. Kaynaklar

- KRA: `kra.go.ke/images/publications/OSCU_Specification_Document_v2.0.pdf`, `VSCU_Specification_Document_v2.0.pdf`,
  `TIS-for-OSCU--VSCU-Technical-Specifications-v2.0.pdf`; `etims.kra.go.ke/main/signup/indexLearnMore`; stok duyurusu
  (7 Eylül 2026): `kra.go.ke/news-center/public-notices/2390-implementation-of-the-stock-management-functionality-for-electronic-invoicing`
- KDV ve yönetmelik (ikincil): `taxsummaries.pwc.com/kenya/corporate/other-taxes`,
  `ey.com/en_gl/technical/tax-alerts/kenya-gazettes-tax-procedures-electronic-tax-invoice-regulations-2024`
- M-Pesa (ikincil kopya): `github.com/JacksCodeVault/mpesa-daraja-mcp`; kart: `developer.pesapal.com/how-to-integrate/point-of-sale/api-reference`
- Veri koruma: `odpc.go.ke/faqs`
- Cihaz: `topwisesz.com/spec-pdf/TOPWISE-MP45P.pdf`
