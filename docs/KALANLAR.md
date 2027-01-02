# Kalan işler (devir notu)

Bitmiş işlerin anlatısı ve eski sürüm dökümleri `a8b4c5f` commit'indeki sürümde: `git show a8b4c5f:docs/KALANLAR.md`.
Kenya bölümünün 16 Aralık'taki görev tablosu ve dalga listesi (KS01 … KS36, DK1, DK2; hepsi bitti) `dfd8cd85`'teki
sürümde: `git show dfd8cd85:docs/KALANLAR.md`. Komut ve yollardaki `<SABİT>` yer tutucusu `shared/eski-adlar.ts`'teki o
sabitin değeriyle doldurulur (eski ad belgede yazılmaz).

Bu dosya, işi başka bir oturumun ya da geliştiricinin kaldığı yerden sürdürmesi içindir. Önce `AGENTS.md`'yi
oku; kurallar orada. Bitirdiğin maddeyi buradan sil, yarım bıraktığını "Durum" satırıyla güncelle. Yalnız açık iş,
geçerli kural ve sahibin bekleyen kararı yazılır; bitmiş iş `CHANGELOG.md`'de ve git geçmişinde durur.

**İki deponun ortak, sıralı kalan iş listesi Asil yönetim panelinin deposundadır:** `KALANLAR.md` › "BURADAN DEVAM" (son durum, sahibin
geçerli sözleri, sıradaki işler, mağazada denenecekler). Yeni oturum oradan başlar; bu dosya kasanın ayrıntısıdır.

Son güncelleme: 2 Ocak 2027.

## 0. Şu anki durum (2 Ocak 2027)

- **Kasa asistanının mağaza işleri (0.147.0, K5, göç yok; docs/ASISTAN-SES.md "Mağaza işleri").** Stok adedi sorma, etiket basma, raftaki
  etiketlerin durumu, Etiket bas ve Stok ekranını açma. Kafede kapalı. Mağazada denenecek: gerçek etiket yazıcısı ve mikrofonla, iki dilde.
- **Kasa asistanıyla sesle konuşma ve iki aşamalı onay (0.145.0, K3, göç yok; docs/ASISTAN-SES.md "Sesle konuşma").** Yazılı
  asistanda da satış ve ödeme artık ekranda iki kez onaylanır. Ses, kasada
  otomatik kilit 1 ile 10 dakika arasındayken açılır (ajan 0.146.0'dan beri kendiliğinden kurulur ve güncellenir). Mağazada denenecek, hiçbiri denenmedi: gerçek
  mikrofonla ve gerçek ElevenLabs görüşmesiyle iki dilde konuşma, Windows kasa penceresinde ilk basışta izin sorusunun görünmesi ve
  hatırlanması (Chrome, Edge), F8. Bilinen sınırlar: vazgeçilen satışın tezgâh adisyonu açık kalır; iki basış bir buçuk saniyeden sık gelirse ikinci söz
  sayılmayabilir, asistan yeniden söylenmesini ister. Sıradaki dilim: K4 (iptal, indirim, ikram).
- **Kasa asistanının kendi ajanı ve kurulum düğmesi (0.144.0, göç yok; docs/ASISTAN-SES.md "Kasa asistanının ajanı").** 0.146.0'dan
  beri düğmeye basmak gerekmez: canlı yayında kasada asistan ilk açılınca kurulur, yeni sürümden sonraki ilk açılışta
  güncellenir; düğme yedektir. Gerçek ElevenLabs'e karşı denenmedi. Sahibin işi: kasada bir deneme görüşmesi açmak (anahtarda
  Agents yazma izni yoksa kurulmaz, karttaki önizleme söyler).
- **Ağa bağlı fiş yazıcısına ulaşılamayınca kasa söyler (0.143.0, göç yok; docs/04-YAZARKASA.md §4.1).** Yarım kasa işi kalmadı;
  adres işinin sahip isterse yapılacak dilimleri panel deposunda `docs/planlar/kalan/devir/kasa-adres.md`'de. Mağazada denenecek:
  ağdaki yazıcıyı kapatıp kartlı ödeme al: ödeme ekranında nüshanın basılamadığı yazar, yazıcı açılınca nüsha bir kez kendiliğinden
  çıkar. Bilinen sınır: bağlantıyı kabul edip veriyi okumayan yazıcıda küçük kâğıt "basıldı" görünebilir.
- **Uyarılar ne olduğunu söyler ve kod yazar (0.142.0, göç yok; docs/04-YAZARKASA.md §6 ve §8.7, docs/UYARILAR.md).** Gerçek Pavo'yla
  mağazada denenecek, henüz denenmedi: (1) sepeti gönder, kablosuz ağı kes, cihazda öde, ağı aç, bir kez dokun: ödeme ekranında
  "Ödeme alındı" yazar, cihaza ikinci sepet düşmez; (2) gönderilen sepeti kasada iptal et, cihaz izin verirse yine öde: ödeme
  adisyona yazılamazsa kasa ekranlarında K-301 kutusu cihazın aldığı tutarla çıkar; (3) K-301'den sonra "Başka yoldan aldım" ile
  yaz, fişi cihazda iptal et: adisyonda ödeme geri alınır, adisyon yeniden açılır. Kabul edilmiş açık: iptal edilmiş sepetin geç
  ödemesi yalnız bellekteyken kasa yeniden başlarsa ödeme, ancak Token yeniden gönderirse görülür (Token'a sorulacak). Kodsuz kalan
  bildirimler `tests/uyari-kalan.ts`'te, liste yalnız kısalır.
- **1 Ocak 2027'de belge adları değişiyor (0.143.2'de yazıldı, göç yok; hazır sorular §3 "Bilgi fişi kalkıyor").** Kasa "Tahsilat Belgesi" ile
  "Yemek Kartı Ödeme Belgesi"ni tanır; tanımadığı adı e-Arşiv saymaz, "belge" yazar. Satış ve para yolu değişmedi. Token yemek kartında belge
  adı göndermez: orada ad, Token'ın yanıtı gelene dek "bilgi fişi" kalır. Kafede cihaz güncellendikten sonra denenecek (§3).
- **Pavo %10 KDV'yi reddetti, sonra yeniden geçti (Marina, 29 Aralık 2026):** %10'luk satış aynı gün saat 13.44'te, kasa
  0.136.0'dayken yeniden geçti; neyin değiştiği bilinmiyor. Öncesinde eşleştirme kaldırılınca cihaz kendi ekranından %10 ile satıyor,
  AsilPOS'tan gelen %10 kod 224 ile dönüyordu; yeniden eşleştirmek çözmedi. Kasanın isteği 0.80.0'dan beri aynı. Yinelerse: reddedilen
  satışın tam yanıtı (0.137.0, Yönetim › Yazarkasa POS › Cihazın son yanıtları), "KDV gruplarını cihazdan oku" yanıtı (0.138.0) ve
  karttaki hazır metin (0.139.0) Pavo'ya gider. Denetim Pavo'nundur, satış isteği değiştirilmez (docs/04-YAZARKASA.md §8.7). Uzaktan'ın ürün
  formunda ret uyarısı yok.
- **Main ve kanal:** main 0.143.1 (31 Aralık 2026; yarıda durdurulan etiket işinin yenilemediği etiketler listede kalır; öncesi 0.143.0, ağdaki fiş yazıcısına ulaşılamayınca kasa söyler; 0.142.0, uyarılar ne olduğunu ve ne yapılacağını kısa kodla söyler; 0.141.2, kodu iki üründe olan sayım satırı panele kendi nedeniyle gider; 0.141.1, kısayol hatası günlükte Türkçe harfleriyle; 0.141.0, kasanın ağ adresi değişince haber; 0.140.0, "Panelden belgeleri al" eksik ürünleri de getirir; 0.139.2 ve 0.139.3, ürünü kasada olmayan stok belgesi beklerken ve öyle bir sayımın sonucundan önce ürünler gün kapalıyken de iner); güncelleme kanalının verdiği sürüm
  `curl -s https://<ALAN_ADI>/guncelleme/surum.json` ile okunur. Hangi sürümün ne getirdiği `CHANGELOG.md`'de. Ara PR'lar (#418 … #421)
  notla kapandı, dalları uzakta duruyor. Kafeler yeni sürümü gün kapalıyken kendiliğinden kurar; iki şubenin kasası Merkez'de
  "Otomatik", Tuzla ve Marina ayrı denetlenir (Uzaktan › Merkez'de her kasanın sürümü).
- **Sahibin işi (0.93.0 canlıda):** bildirimleri açık olan telefonda Uzaktan'ı bir kez açmak (bildirimler ondan
  sonra sürer), kişilerin şubelerini Erişim'den seçmek; sahiplikten çıkacak kişi varsa docs/07 §4'teki sırayla (önce rol
  ve şubeleri yazılır, sonra ortam değişkeni değişir).
- **Kişiye bağlı dil ana dalda** (K1 … K4; kurallar ve hangi ekranın İngilizce olduğu `docs/10-DIL.md`).
  `AGENTS.md` kural 8'e şu cümlenin eklenmesi sahibin onayını bekliyor (o zamana dek kural `docs/10-DIL.md`'de): "Ekranın dili giriş yapan kişinindir; kâğıt, müşteri ekranı ve çağrı ekranı şubenin dilinde kalır.
  Modül gövdesinde `t()` yazılmaz; kurallar `docs/10-DIL.md`."
- **Sahibin işi:** Uzaktan'daki asistanın İngilizce görüşmesi ajanda istem izni ister (docs/ASISTAN-SES.md "Yanıtın dili");
  kurulum betiği 0.51.0'dan bu yana çalıştırılmadıysa bir kez çalıştırılmalı. Türkçe görüşme izne bakmaz.
- **Açılış sırası baştan sona denendi (24 Aralık 2026):** yerelde, uydurma ürün ve satışlarla üç gün; kasa, panelin Kasa
  raporu, Satışlar ve aylık dosya aynı tutarı gösterdi. Çıkan kasa kusurları 0.104.0'da düzeldi. Denenmeyenler: Uzaktan'ın
  bu sıradaki ekranları ve gerçek donanım (yazıcı, okuyucu, çekmece).
- **Kasada Etiket bas ekranı ve kendiliğinden bağlanan etiket yazıcısı, ana dalda** (0.107.0, göç yok; dal `etiket-ekrani`,
  #447; çizim #445, köprü #446 ve fiş yazıcısı koruması #444 (0.104.1) içinde; docs/05 §3 "Etiket yazıcısı"). Yalnız
  `etiket` özelliği açık mağazada; kafede ekran, uç, yetki ve köprü yok. Etikette kasanın o an aldığı fiyat yazar, eski
  fiyat ürünün liste fiyatıdır. **Gerçek yazıcıya hiç basılmadı;** mağazada, gerçek yazıcıyla sırayla bakılacak:
  1. Yazıcı üreticinin sürücüsü kurulmadan görünür ve basar; sürücü kuruluyken yeniden.
  2. Her yazıcının USB kapısı ve Windows'taki adı doğru eşleşir.
  3. Etiketi hizala çalışır; deneme etiketi ters, kaymış ya da kesik değildir, her baskıda bir etiket ilerler. Koyuluğun üç
     basamağı da denenir (değerleri kâğıtta görülmedi).
  4. Kendi yazılan boyda ("Başka boy") deneme etiketi kesiksiz ve ortalı çıkar; 300 dpi'da büyük etiketin görüntüsü bantlarla
     gider, kâğıtta bantların arasında çizgi ya da boşluk kalmaz.
  5. Kasanın okuyucusu 40 mm (ince çizgi 2 nokta) ve 50 mm (3 nokta) etiketteki barkodu okur. 2 nokta okunmazsa 40 x 30
     hazır boylardan çıkar (`RULO_HAZIR`).
  6. Etiket bitince ve kapak açıkken ekran bunu söyler, rulo takılınca baskı sürer; fişi çekip takma, başka USB kapısı,
     açılışta kapalı yazıcı.
  7. İki yazıcı takılıyken on fiş fiş yazıcısından çıkar, etiket yazıcısından hiç çıkmaz.
  8. Gün kapalıyken panelde değişen fiyat: Ürünleri yenile, sonra indirimli etiket.
  9. Mağazanın profilinde `etiket` özelliği var (panelden açılır).
- **Zebra etiket yazıcıları modelinden tanınır, ana dalda** (0.110.0, göç yok; dal `zebra-her-modeli-tani`, #451; docs/05 §3
  "Zebra"): bağlı yazıcıya modeli ve çözünürlüğü sorulur, dar kafalı modelde etiket kafanın genişliğinde çizilir, her etiket
  başka programdan kalan ayarı sıfırlar. **Gerçek Zebra'da hiç denenmedi;** yalnız
  mağazada görülebilecekler:
  1. Yazıcının altındaki etiket: modeli, dpi'si, şeritli mi doğrudan termal mi.
  2. ZDesigner yazıcısı Windows'ta kuruluyken ama boştayken basıyor mu; kaldırılıp yazıcı yeniden takılınca Windows sürücüyü geri
     getiriyor mu; tutulan yazıcıda ekranın yazısı çıkıyor mu.
  3. Yazıcının `~HI` yanıtı (`sync_state` `etiket.yazici` kaydındaki `model` ve `dpm`).
  4. Sıfırlama komutları ve `^FO`'nun üçüncü değeri bu yazıcının sürümünde sorunsuz: etiket düz, tam ve bir kez çıkar.
  5. Cetvelle: 50 mm ruloda deneme etiketinin çerçevesi 48 mm (203 dpi).
  6. Kullanılmış yazıcıda kapatıp açtıktan sonra eski kayma ya da resim kalıyor mu.
  7. On fişin hiçbiri Zebra'dan çıkmaz; okuyucu çıkan etiketleri okur.
- **Ürün etiketi ve indirim etiketi, ana dalda** (0.113.0, göç yok; dal `urun-ve-indirim-etiketi`, #454; docs/05 §3 "Ürün
  etiketi ve indirim etiketi"): hangisinin basılacağı ekranda adıyla seçilir, satır satır da değişir; yüzde panelin A4
  etiketiyle aynı kuraldan. **Kâğıtta denenmedi;** yalnız mağazada görülebilecekler:
  1. Okuyucu indirim etiketinin 5 mm'lik barkodunu ve 40 x 30 etiketi rafta, eğik ve parlak ışıkta okur. Okumazsa bu
     barkod ürün etiketindeki gibi 6,5 mm olur (`shared/etiket-cizim.ts`).
  2. İnce yazı (renk, ebat, eski fiyat, yüzde) kâğıtta okunur, üstü çizili fiyat seçilir.
  3. Panelde indirim ver, Ürünleri yenile: etiketteki fiyat kasada okutunca çıkan fiyat, yüzde panelin A4 etiketindeki.
  4. Kâğıt beklerken fiyatı değişen ürün: ekranın "eski fiyatla gönderildi" sayısı, çıkan etiketlerin sayısı. Zebra dışındaki
     yazıcıda gönderilmiş etiket geri alınamaz, ekran yalnız sayar.
- **300 dpi Zebra yazıcılar, ana dalda** (0.115.0, göç yok; dal `etiket-300-dpi`, #457; docs/05 §3 "Çözünürlüğünü söylemeyen
  yazıcı"): etiket ve önizleme yazıcının çözünürlüğünde çizilir; yazıcı söylemezse deneme etiketinden sonra sorulur.
  **300 dpi kâğıtta hiç denenmedi;** yalnız gerçek yazıcıda görülebilecekler:
  1. Cetvelle: 50 mm ruloda deneme etiketinin çerçevesi 47,4 mm geniş. 46,7 mm çıkarsa kafa milimetrede 12 noktadır:
     `shared/etiket.ts` `NOKTA_300` düzeltilir.
  2. Soruyu gören kişi doğru yanıtı buluyor mu: 203 dpi etiket 300 dpi kafada üçte iki boyda ve sol üstte çıkar, 300 dpi etiket
     203 dpi kafada taşar.
  3. 300 dpi TSPL yazıcıları (TSC TE300 gibi) hâlâ basılmaz; mağaza böyle bir yazıcı alırsa ayrı iştir.
- **Zebra'da kâğıt bitince bekleme ve silme ana dalda** (0.120.0, göç yok; #459; docs/05 §3 "Kâğıt bitince beklemek"): yazıcının sayıları izlenir, bellekteki etiketin fiyatı değişince bellek silinir, düzgün çıkmayan etiket
  için çareler. **Gerçek Zebra'da hiç denenmedi;** yalnız mağazada görülebilecekler:
  1. Yüz etiketlik işte yedinci etikette rulo biter: neden yazar, sayı durur, rulo takılınca toplam yüz çıkar.
  2. Rulo yokken fiyat değişir: takılınca eski fiyatlı etiket çıkmaz. Basılmakta olan etiket çıkabilir, ekran sayar.
  3. Kapak açıkken, şerit bitince ve etiketi ayıran modelde yazıcının sayıları ve hata listesi (`~HS`, `~HQES`) beklenen gibi.
  4. Etiketler arasında durma var mı: varsa `YAZICIDA_EN_COK` (`server/services/etiket-is.ts`) büyütülür, durdurunca çıkan artar.
  5. Hizalamadan sonra kaymış çıkan yazıcıda "Yazıcının kendi kaydırmasını yok say" düzeltiyor mu.
- **Fiyatı değişen etiketler, ana dalda** (0.128.0, göç 0045 yalnız ekleme; dal `fiyati-degisen-etiketler`; docs/05 §3 "Raftaki
  etiketler"): Etiket bas'ta Fiyatı değişenler, İndirim etiketi rafta ve İndirimi bitenler. **Kâğıtta denenmedi;** yalnız mağazada
  görülebilecekler:
  1. Güncellemeden sonraki ilk açılışta liste boştur; panelde fiyat değişip Ürünleri yenile'ye basınca yalnız o ürünler gelir.
  2. Bir günün bütün değişiklikleri tek işte basılır, raftaki etiketler değiştirilince liste boşalır.
  3. On iki etiketlik bir işi beşincide durdur (0.143.1): ürün "Fiyatı değişenler"de 7 etiketle kalır, kalanı basılınca düşer.
- **Etiket sayısı stoktan ve belgeden etiket, ana dalda** (0.129.0, göç yok; dal `etiket-adet-ve-belge`; docs/05 §3 "Etiket sayısı
  stoktan"): satış alanındaki adet kadar etiket, uygulanan mal kabul ve transferden "Etiketleri bas". **Kâğıtta denenmedi;**
  yalnız mağazada görülebilecekler:
  1. Yeni gelen malın mal kabulünden basılan etiketler ürünlerin sayısına yetiyor, sırası rafa dizmeye uygun.
  2. Kasiyer hesabıyla: seçim, işin toplamı ve raftaki etiket sayısı görünmez, baskı yine sürdürülür. Etiketi stoktan sayıyla
     basılmış ürünün fiyatı değişince kasiyer raftakileri sayıp sayısını yazar, yazmadan basılmaz.
- **Panel erişiminin geçmişi, ana dalda** (0.131.0, göç yok, kasada değişiklik yok; dal `uzaktan-kucukler`; docs/07 §4 "Panel
  erişiminin geçmişi"): Uzaktan yönetim › Geçmiş'te yalnız sahibin gördüğü "Panel erişimi" kartı. Aynı dalda
  `scripts/vercel/baglanti-kur.sh --yenile` başta uyarır ve onay sözcüğü ister. Canlıda bakılacak:
  1. Sahip birini davet edince ya da rolünü değiştirince satır Geçmiş'te hemen görünür; önceki işlemler listede olmaz.
  2. Yönetici hesabıyla girilince kart hiç yok.

  Bilinen sınır: üyenin kendi hesabındaki işlemler (iki adımını açması ve kapatması, dili) listede yoktur.
  Bilinen sınır: Redis değişikliği yapar da yanıtı yolda kaybolursa satır yazılmaz (değişiklik geçerlidir; sahip "yeniden
  deneyin" görür). Eskiden beri olan ikinci sınır: bir sahip kişiyi kaldırırken öbür sahip aynı anda yeniden davet eder ve kişi
  o anda üyeliğini açarsa Erişim listesinde görünmeyebilir (600 denemede çıkmadı); kaldırma tek betikte yapılınca kapanır.
- **Etiket, sonraki dilimler:** hiç etiketi basılmamışların listesi, toplu işler. Bilinen sınır: rulo
  etiketi kasada başlar, panelden ya da Uzaktan'dan kasanın yazıcısına iş gönderilmez.
- **Etiket yazıcısı fiş yazıcısı seçilmez, ana dalda** (0.104.1, göç yok; dal `etiket-yazici-koruma`, #444; docs/05 §3):
  yalnız `etiket` özelliği açık mağazada; kafede yok. Gerçek yazıcıyla denenecek: ikisi
  takılıyken fişler fiş yazıcısından çıkar. Aynı dalda "Bölüm sayımı"nın adı "Kategori sayımı" oldu.
- **Okutma kimliği ve küçük ekran düzeltmeleri bitti** (0.105.0, göç yok; dal `okutma-kimligi`, #443; docs/03 §4l "Okutmanın
  kimliği"): yanıtı kaybolan okutma stok belgesinde bir kez sayılır, ekranda sayılana dek durur. Panelde iş yok. Türkçe
  mağazada gün sonunun açık satışları "satış" der; Kasa'nın Geçmiş ve Z ekranları ile fark ipucunda "adisyon" sözü duruyor
  (KP-15'in kalanı).
- **"Denemeyi bitir" penceresi mağazada neyin kaldığını ve neyin silindiğini sayılarla gösterir, ana dalda** (0.112.0, göç yok,
  profil seviyesi 14; #455; docs/03 §4.3 "Pencere", "Temiz başlangıç"): kasa ve panel (0.158.0'dan beri, #628) stok
  belgelerinde seviye 4 konuşur. Mağazada denenecek: docs/05 "Stok tutan mağazada yalnız deneme satışları silinir".
- **Eksik stok belgelerini geri getirme ana dalda** (0.119.0, göç yok; #456; docs/03 §4k): panelde
  duran ama kasada olmayan sayım, mal kabul, çıkış ve transfer eski anlarıyla geri gelir; önce önizleme ve yedek, aynı belge iki
  kez yazılmaz. Yedeğe dönünce kaybolan belge, deneme sürerken de, kırmızı uyarıda yazar. Panel 0.158.0'dan beri
  bunun için gereken seviye 4'ü konuşur. Sahte panelle uçtan uca denendi (`e2e/deneme-stoklu.mjs`); gerçek mağaza kasasında denenmedi.
- **Başı görülmeyen okutma kod sayılmaz, ana dalda** (0.115.1, göç yok; #458; docs/03 §4j "Başı
  görülmeyen okutma"): ekran açılırken ilk haneleri kaçan barkodun kalanı aranmaz, sesle ve sözle yeniden istenir. Yanında dar
  telefonda geçmiş günün başlığı ve sayımın kart satırı düğme ve kutuyla çakışmaz, silinen gün bir daha sorulmaz. Mağazanın
  gerçek okuyucusuyla açılışta bir okutma denenecek.
  Kalan: ekran açıldıktan sonra takılan sayfanın ya da okuturken değişen odağın ikiye böldüğü okutma bugünkü gibi işlenir.
- **Denemeyi uzaktan bitirme (0.118.0, #460):** mağazanın sahibi denemeyi AsilPOS Uzaktan'dan bitirir; yalnız deneme satışları
  silinir, sayımlar ve stok kalır. Uzaktan yedek geri yükleme, kafenin denemesi ve tek deneme gününü silme kapsamda değil.
- **Mağaza kasası İngilizcede eksiksiz, ana dalda** (0.121.0, göç yok; dal `magaza-ingilizce-kasa`, #461): İngilizce gören kişi kasa
  ekranlarında, bildirimlerde, Denetim kaydında, raporlarda, panoya kopyalanan metinde ve indirilen dosyalarda Türkçe söz görmez;
  mağazada menü, hesap ve garson yerine ürün, satış ve kasiyer yazar. Kayıt, fiş, panele giden gövde ve kafelerin Türkçe ekranı
  değişmedi. İndirilen dosyanın sabit değerleri de kişinin dilinde (kural değişikliği, `docs/10-DIL.md` §6). İngilizcesi olmayan
  yeni sunucu cümlesi testten geçmez. Gerçek mağaza kasasında bakılacak: eski kayıtlarla Denetim kaydı ve bir CSV'nin Excel'de açılışı.
- **AsilPOS Uzaktan ve telefon bildirimleri İngilizcede eksiksiz, 26 Aralık'ta ana dalda** (0.123.0, göç yok; #464;
  `docs/10-DIL.md` §1 ve §6, docs/07 "Telefon bildirimleri"): isteklerin özeti, sonucu ve ret nedeni, hesap ekranları, Merkez ve
  bildirimler kişinin dilinde; tek mağazayı gören ve dil seçmemiş yöneticiye hesap ekranları da şubesinin dilinde açılır.
  Komut, imza, saklanan satır ve Türkçe ekran değişmedi. Bilerek yazıldığı gibi kalan: kişinin yazdığı lisans notu ve neden,
  asistan görüşmesinin özeti, sahibi yazılı olmayan aboneliğe giden haber. Türkçe ekranda mağaza seçiliyken gün sonu kartındaki
  "kafe" ve alt başlıktaki "servis modu" bugünkü gibi durur. Canlıda bakılacak: dili İngilizce olan üyenin
  telefonuna gelen gerçek bir bildirim (kapanış saati ya da kasa farkı).
- **Mağazada fiyatı girilmemiş ürün fiyatsız satılmaz, ana dalda** (0.122.0, göç yok, profil seviyesi 15; dal `fiyatsiz-urun`, #463;
  docs/09 "Fiyatı girilmemiş ürün"): sunucu fiyat ister, satış ekranı sorar, o sırada okutulanlar sırasını bekler. Kafede, online
  ve paket siparişinde fark yok. Mağazada denenecek:
  1. Gerçek okuyucuyla, ara vermeden on ürün, üçüncüsü fiyatsız: hiçbir okutma kaybolmaz, fiyat kutusuna kod düşmez, okuyucunun
     Enter'ı pencereyi ve yetkili onayını onaylamaz.
  2. Sesin duyulduğu: kasiyer ekrana bakmadan okutmayı sürdürürken pencerenin açıldığını fark ediyor mu.
  3. Fiş yazıcısında ve hediye fişinde elle yazılan fiyatlı satır.
- **Etikette nelerin yazacağı seçilir, 26 Aralık'ta ana dalda (0.124.0, #465)** (göç yok; docs/05 §3 "Etiketin içeriği"):
  iki etiketin ayrı anahtarları, resmi ve örneği; varsayılanla, kuruşsuz fiyatlarda etiketler aynı. Gerçek yazıcıda basılmadı. Mağazada denenecek:
  1. Mağazanın rulosunda her anahtar açıkken bir ürün ve bir indirim etiketi: 2,3 mm yazılar (mağaza adı, 30 mm yüksek etikette
     indirim tutarı) okunuyor mu, kenarda kesilen var mı.
  2. Stok kodu yanındayken barkod kasanın okuyucusuyla ilk seferde okunuyor mu.
  3. Barkodu kapalı indirim etiketi, kendi barkodu olan ürünün üstünde: kasiyer ürünün barkodunu okutur, fiyat etiketteki gibi.
  4. Fiyat etiketinin büyüyen rakamları uzun fiyatta (altı hane) kenara dayanmadan çıkıyor mu.

  İncelemeden açık kalan üç küçük nokta:
  1. Etiket işi sürerken işletme adı değişirse işin kalan etiketleri yeni adla çıkar.
  2. Yarıda kalan iş, etiketin içeriği değiştirildikten sonra sürdürülürse kalan etiketler yeni içerikle çıkar (rulo ölçüsünde
     bugün de böyle). Fiyatlar doğru kalır.
  3. Yüzde artık etikette yazan iki fiyattan hesaplanır: kuruşlu şilin fiyatında eskisinden bir puan farklı çıkabilir. Panel ve
     ürün formu öyle fiyat kabul etmez.
- **Açılış ekranı ve Windows kurulumu şubenin dilinde, ana dalda** (0.125.0, göç yok, profil seviyesi değişmedi; dal
  `acilis-kurulum-ingilizce`, #466; `docs/10-DIL.md` §3 "Kişiden önce çizilenler", docs/05 "Kurulumun ve kısayolların dili").
  Kafede ve Türkçe kasada adlar, iletiler ve dosyalar aynı. Mağazanın gerçek kasasında bakılacak (Windows denemesi yalnız
  GitHub'ın sanal makinesinde yapıldı):
  1. Güncellemeden sonra Başlat menüsünde yalnız İngilizce adlar var, "Setup notes" İngilizce notu açıyor.
  2. Bilgisayar yeni açılmışken açılış penceresinin yazısı İngilizce.
  3. "Till preparation"ın dört sorusu, yönetici izninden sonra da İngilizce.
  4. Müşteri ekranı bilgisayar açılırken Türkçe yazı göstermiyor.
  Bilerek kalan: kaldırma kısayolunun adı ("AsilPOS'u kaldır") iki dilde de Türkçe.
- **Satışta ürünün son bilinen yeri, ana dalda** (0.126.0, göç 0044 yalnız ekleme, profil seviyesi değişmedi; dal `kasa-raf-yeri`,
  #467; docs/03 §4e `raf`): panelin raf notundan gelen yer ürün aramasında, satır penceresinde, etiket aramasında ve Yönetim ›
  Stok'un ürün penceresinde yazar. Adet göstermez; kafede ve yeri bilinmeyen üründe ekranlar aynı. Mağazada denenecek:
  1. Panelde bir sayımı raf notuyla uygula, kasada Ürünleri yenile: aranan ürünün altında o raf yazar.
  2. Uzun yer (birkaç depo) kasanın ekranında okunuyor, fiyat yerinde duruyor.
  3. Ürün rafından alınınca yer yazmayı sürdürür: kasiyerler "son bilinen" sözünü kaldığı anlamında okumuyor mu.
- **Sıradaki (başlanmadı, öneri sırasıyla):**
  1. **Mağaza kredisi:** istenirse; başlamadan sahibe sorulur.
- **Kenya kasası (21 Aralık):** kuruldu, deneme modunda.
- **Birleştirme (sahibin 20 Aralık sözü):** ana dala parça parça alınmaz (Vercel'de derleme kotası); dallar zincirde
  bekler, haftalık sınır biterken (ya da sahip "maine gönder" deyince) depo başına tek birleştirme: kasada zincirin ucu tek squash ve `--match-head-commit`.
  Ana oturum yapar. Birbirinin üstüne açılmış PR'larda önceki squash olunca sıradakinde sürüm satırları çakışır: dalın
  tarafı alınır ve ağacın incelenmiş başla aynı kaldığı `git diff --stat <eski baş> HEAD` ile doğrulanır. Squash başlığı
  içerdiği bütün işleri söylemeli; zincirin ara PR'ları notla kapatılır. Yalnız belge değişikliği ana dala tek başına
  itilmez: her canlı derleme yeni bir derleme numarası yayımlar, kasalar onu yeniden kurar; belge bir sonraki dilimle
  girer. Ortamın PR açıklamasının sonuna eklediği imza satırı serbesttir (sahibin kararı, 27 Aralık 2026): "iz denetimi" commit'lere ve başlığa bakar.
- **CI yeniden çalışıyor (22 Aralık 2026):** birleştirmeden önce "denetim" (tip, birim, derleme), beş "e2e" parçası, "windows",
  CodeQL ve "iz denetimi" yeşil olmalı. Yerelde yalnız dokunulan testler koşulur. "windows" işi, GitHub'ın makinesine koşu
  sırasında ikinci bir ağ kartı gelirse "Windows değerleri baştakiyle aynı değil: ağ kartları" diye düşer: kod değil, yeniden koşturulur.
- **Canlıda bakılacak (14 Aralık işleri, 0.52.1 … 0.57.0):** dokunmatik kasada uzun basışın kısa dokunuşu yutmadığı;
  ikinci kasada "Kasa 2" seçilince müşteri ekranlarının ayrıldığı; Uzaktan'da iki adım varsayılan kapalı, açan üye için
  `ASILPOS_CLOUD_SECRET` değişirse `_ONCEKI` değeri iki adımı açık her üye bir kez girene dek silinmez (yoksa giriş 503
  `totp_unreadable`, sahip Erişim'den sıfırlar); `ASILPOS_UYE_IKI_ADIM_SIFIRLA` yalnız kurtarmada girilir, kullanılınca
  hemen silinir (dururken o üye parolayla girer).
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
  ana dalda. Gerçek ElevenLabs'e karşı denendiği kayıtlı değil (testler sahte
  bağlantıyla); kalanlar KEL-2b (bas-konuş) ve KEL-3'ün telaffuz sözlüğü. Kasa içi asistanın ajanı ayrıdır (0.144.0):
  yalnız `ELEVENLABS_API_KEY` ister, ilk açılışta kendiliğinden kurulur (0.146.0); kasada Yönetim › Ayarlar › Kasa asistanı açılır (varsayılan kapalı). Kasada
  sesle konuşma 0.145.0'da. Uzaktan'daki sohbet, Vercel projesinde beş değer girilmeden kapalı ve
  zararsızdır (`ELEVENLABS_API_KEY`, `ELEVENLABS_POS_AGENT_ID`, `AGENT_TOOL_SECRET`, `AGENT_SESSION_SECRET`,
  `ELEVENLABS_WEBHOOK_SECRET`; ajan ElevenLabs'te önceden açılır, kurulum betiği önce `--kuru` ile okunur; adımlar aynı
  belgede "Kurulum betiği"). Öneri: bas-konuş, yazılı sohbet gerçek anahtarlarla bir kez denendikten sonra yazılsın →
  (3) §4'teki işler. Her iş ayrı dal ve ayrı PR; dal adı `claude/` ile başlamaz.
- **Canlıda bakılacak:** Marina'nın yerel ikiz listesi (6 Aralık'taki kuru çalıştırmada 101 satır; 0.34.1'den beri liste
  Uzaktan'a eksiksiz gelir ve "Gün kapalıyken kendiliğinden uygula" onayı verilebilir) ve onayın sonucu Uzaktan › Marina ›
  Kasa › Yerel ikizler'de okunur. Onay beklerken elle "Uygula"ya basılmaz. GEÇİŞ Marina'nın ölçütleri lafmaliyet
  `KALANLAR.md` §4 › Ön koşul bekleyenler'de.
- **Marina'daki 16 yerel Kenya kopyası satışta kalır (sahip, 14 Aralık 2026):** bilerek satılıyor; satıştan kaldırılmaz,
  ikiz temizliğinde de dokunulmaz.
- **Sahipte:** kasa asistanının ilk deneme görüşmesi; Uzaktan'daki sohbetin beş ortam değeri (yukarıda); merkez
  penceresi ve ürün kartı logosunun görsel denetimi (MERKEZ-SURUM, LOGO-KART); duvar kâğıdı taslağının onayı (§4 "İşletmeye
  özel logo alanı"; işaretin köşede mi ortada mı duracağı da ona bağlı).
  Kenya'ya özgü olanlar aşağıda, Kenya bölümünün "Hâlâ sahipte"sinde.
- **Eşik (sahip; lafmaliyet `KALANLAR.md` §0 ve §2, ölçüleriyle):** beş saatlik sayaç %95'e gelmeden koşan iş durdurulur;
  haftalık sayaçta %92–93'te yeni iş başlatılmaz, zincirin ucunda tam CI koşulur ve toplu birleştirme yapılır; yarım iş
  "ARA KAYIT (yarım)" commit'iyle dalda kalır, şubelere güncelleme birleştirmeyle gider, bu bölüm güncellenir; yenilenmeden
  birkaç dakika sonrasına devam kurulur. Koordinasyon notları: `~/Downloads/lafmaliyet-ekler/DURUM.md` ("[kasa]"
  satırları).
- **Menü kipi ve sürüm:** menüsü panelden gelen (kip `karma` ya da `panel`) kasada eski sürüme inmeden önce "Menüyü yine
  siteden al". Kipi bilmeyen sürüme inmeyi MO-51a engeller (`AGENTS.md` › Menü kipi seviyesi), ama koruma kipin
  uygulanışını değiştiren PR'ların `MENU_KIP_SEVIYESI`'yi artırmasına dayanır ve 0.4.1'den önceki kurulum dosyasını
  kapsamaz; kural yine "önce kip `karma`, sonra sürüm".

## Kenya perakende (Madame Coco): ana dalda olanlar ve kalanlar (21 Aralık 2026)

Plan ve görev tanımları: `docs/09-KENYA-PERAKENDE.md` (§4 görevler, §5.1 panelde para birimi sırası; Durum tablosu her
görevin dalını, PR'ını ve inceleme özetini tutar); sözleşme: `docs/03-ENTEGRASYON.md` §4i … §4l. Bu bölüm yalnız "ne ana
dalda, ne kaldı" kaydıdır. Madame Coco Kenya'dadır; Kenya'da Paraşüt yoktur (S-07).

**Kasada ana dalda (hepsi squash ile birleşti; kafe kasasında davranış aynı, sabit testlerle bağlı):**

| Birleştirme | İşler | Sürüm |
| --- | --- | --- |
| #309 … #319 (10 Aralık) | Plan ve şube profili sözleşmesi (KP-1), kart başka POS'tan (KP-41), dil seçimi ve çeviri sözlüğü (KP-7), şube profili ve profil seviyesi (KP-4), para biçimi ve metinleri (KP-5), gün yükünde para birimi ve mobil para (K1 … K4), vergi oranı listeleri (KP-6a), mağaza ve yurt dışı ön ayarı (KP-12), mağaza ürün alanları (KP-13) | 0.43.0 … 0.48.0 |
| #354 (15 Aralık) | Mağaza kasası: KP-13'ün ekran metinleri, stok defteri (KP-16a), vergi kodu (KP-6b), ödemede işlem kodu (KP-18), büyük katalog ve barkod ucu (KP-14), okuyucuyla satış ekranı (KP-15a), stok belgesi sözleşmesi, panelden sayım ve mal kabul (KP-45, KP-16b), günler arası iade (KP-17a); göçler 0033 … 0036, yalnız ekleme | 0.58.0 |
| #359 … #362 (15 Aralık) | Ürün adının büyük harfi ülkenin kuralıyla, satış ekranından iade, fişin dili şubenin dili ve İngilizce kurulumun hazır metinleri (KP-19) | 0.58.1 … 0.61.0 |
| #368 (16 Aralık; #363 … #369) | Satışı beklet ve geri çağır (KP-15b; göç 0037), İngilizce satış fişi (KP-19), panelin mağaza alanları (KP-22a), Uzaktan'da "Tümü" para birimine göre (KP-11/1), girişte okutulan barkod, kasiyerin satır silmesi, stok defterinin başı | 0.62.0 … 0.66.1 |
| #370 (16 Aralık; dalga 1, #370 … #374) | Uzaktan'da seçili mağaza kendi parasıyla (KS01, KP-11/2), perakende kimliği (KS02, KP-22b), gizli ürün ve bekleyen satış kilitleri (KS03), ekranın varsayılan dili şubeden (KS04) | 0.67.0 … 0.68.0 |
| #379 (17 Aralık; dalga 2, #375 … #379) | Satır adedinde yineleme anahtarı (KS05), Uzaktan yönetimde mağaza (KS06, KP-11/4), Uzaktan Menü'sü telefonda kaymaz, onay ve neden pencereleri (KS07) ve ödeme penceresi (KS08) şubenin dilinde | 0.68.1 … 0.68.5 |
| `56972234` (19 Aralık; dalga 3 … 10, #380 … #413) | Hata iletileri, fişler, kasa ve gün sonu ekranları, Siparişler şubenin dilinde (KS09 … KS14), satışa müşteri (KS15), renk ve ebat (KS16), müşteri ekranı (KS17), PIN dinleyicisi (KS18), okuyucuyla mal kabul (KS19, KP-55a), stok özeti (KS20, KP-24), fişte iade kodu (KS21), Uzaktan'da vergi kodları, %16'lı ürün ve iadeler (KS22 … KS24), yönetim ekranları İngilizce (KS25 … KS28, KS34, KS36), demo (KS29), mağazanın bir günü e2e (KS30, KS30d), stok defteri sırası ve sunucu araması (KS31), sitesiz kasada AsilPOS kimliği (KS32), tahsilat iptali (KS33), Ürün bul'da stok adedi (KS35), boş kart harcaması listesi (DK1), duvar kâğıdında Asil Pos işareti (DK2) | 0.68.6 … 0.78.1 |
| #414 (19–20 Aralık gecesi) | Kalan yönetim ekranları İngilizce, dar ekranda arama özeti (KS37) | 0.78.2 |
| #415 (19–20 Aralık gecesi) | Aynı gün iptal edilen tahsilat panel gövdesinde ayrı (KS38) | 0.78.3 |
| #416 (19–20 Aralık gecesi) | Stok çıkışında numune nedeni (S-14) | 0.79.0 |
| #417 (20 Aralık) | Uzaktan'ın ekran dili seçili mağaza şubesinden (S-08, 1. dilim); başka para birimli kasada eşleşmeyen ürünler satırı sakin bilgi | 0.80.0 |
| #422 (21 Aralık, squash: #418 … #422) | Uzaktan'ın mağaza ekranları şubenin dilinde (S-08, 2. dilim); denetim kaydında gün seçimi ve CSV; kapanan adisyonlarda günler arası ve tutarla arama; mağaza stokunda biten, eksi ve az kalan süzgeci ve CSV | 0.84.0 |

Ayrıntılar belgelerde: stok `docs/kenya/magaza-stok-tasarim.md` ve `docs/03-ENTEGRASYON.md` §4k, §4l; iade
`docs/kenya/iade-tasarim.md`; büyük katalog ve satış ekranının ölçümü `docs/olcum/KP-14-buyuk-katalog.md`; hesap sözleşmesi
§5, §6 ve §9 (`docs/hesap-sozlesmesi.md`, panelin kopyasıyla aynı bayt); Uzaktan `docs/07-UZAKTAN-ERISIM.md`. İşletirken
bilinecekler:

- Kurulmuş Kenya kasasında ödeme türlerine veri göçü yok: yönetici Yönetim › Ödeme türleri'nde M-Pesa ve Card için
  "Zorunlu"yu seçer; yeni Kenya kurulumu ikisini zorunlu açar. Kod panele gitmez.
- Stok defteri stoğun açıldığı anda başlar: o an kapanmış satış sonradan iade ya da ödeme düzeltmesi görse de deftere
  yazılmaz; rafa dönen iade sayımla düzelir (panelden açılış sayımı).
- Önceki gün iadesi panelin `iadeler` bloğunu ister: panel ev ve yaşam perakende şubesinde `iade` özelliğini varsayılan
  açık gönderir, bloğu bilmeyen panel nakit iade kadar sahte kasa açığı gösterirdi. Bu yüzden bu kasa sürümü (0.58.0)
  panelin `iadeler` PR'ından sonra birleşir; o PR Asil yönetim panelinin ana dalında (#460). Profili varsayılan olmayan
  kasa kendi profil seviyesinden düşük derlemeye inmez: bugün seviye 15, Kenya kasası 0.122.0'dan eskiye dönmez.

**Panelde ana dalda:** şube tipi, profil yanıtları ve Yeni şube sihirbazı (KP-2, KP-3, KP-42 … KP-44; göç 0127), iş
türüne göre ekranlar (KP-10), para birimi sırasının P0 … P12 adımları (P12 #499 ile Kenya kasasının günü kabul ediliyor),
vergi kodu (#454), stok belgesi (#455 … #459, #461), iadeler (#460), perakende kataloğu ve PN dilimleri; 20 Aralık toplu
birleştirmesiyle numune nedeni (#558) ve tedarikçinin ürün dökümünün olduğu gibi içe aktarılması (#571, KP-21b; panel
0.111.0). Panelin kalanları panelin `KALANLAR.md`'sinde; kasa dilimleriyle paralel yürür.

**Açık işler (21 Aralık 2026):**

1. **S-08 Uzaktan'ın dili:** ana dalda (0.80.0, 0.81.0, 0.99.0): tek mağaza şubesi seçiliyken Uzaktan o şubenin dilinde
   açılır; "Tümü", Merkez, İndir, asistan ve indirilen listelerin sütun adları da kişinin dilinde. Hesap ekranları (Ekip, Roller,
   Erişim, Geçmiş, Hesabım) ve Sürüm kartı hesabın dilinde, seçilmediyse Türkçe; tek şubeli üyede şubesinin dilinde (0.123.0).
2. **Kasanın İngilizcesinin kalanı (KP-32, KP-33):** kasanın dil dilimleri (KS04, KS07 … KS14, KS17, KS25 … KS28, KS34,
   KS36, KS37) ana dalda, yönetimin kalanı K3'te (0.100.0). Bilerek Türkçe kalan:
   denetim kaydının iletileri (veri), ödeme ve kanal adları, güncelleyicinin kurulum uyarısı, Hata kaydının panoya kopyalanan
   destek metni. Ayrıca: `index.html`'de betik çalışmadan önce çizilen açılış
   yazısı ("AsilPOS açılıyor"; `tests/acilis-ekrani.test.ts` işaretlemeyi ve tek satır içi betiği sabitler),
   çağrı ekranı, güncelleyicinin bilinmeyen
   hata iletisi (İngilizce ekranda yerine genel metin çıkar). İlk açılışta (şube dili henüz saklanmamışken) giriş ekranı
   yanıt gelene dek bir an Türkçe çizilir; saklanan şube dili bozuksa kayıt silinmez, Türkçe açılır.
3. **KP-19 fiş (geçerli kurallar):** fişin dili şube profilinden (`fisDili`); yeni fiş metni `cevir(dil, …)` ile yazılır,
   `t()` ile değil. Cihazda seçim yoksa ekran şubenin dilinde açılır (0.68.0); son bilinen şube dili cihazda ayrı
   anahtarda (`asilpos.pref.subeDili`) saklanır, seçim sayılmaz. Banka gün sonu fişinin İngilizcesi geçersiz: fiş
   Pavo'nun, Kenya'da yazarkasa kapalı, panelin kâğıt okuyucusu Türkçe başlığı bekler. eTIMS alanları için yer eTIMS'le
   birlikte ertelendi (madde 6). Türkçe mağaza fişinin düzeni kafeninki gibi kaldı (tezgâh, garson, kişi; yeniden
   yazdırınca yazdırma anının tarihi); değişecekse `tests/fixtures/fis-dili-tr.golden.json` bilerek yenilenir (Türkiye
   mağaza fişinin iade kodu ve düzeni sahipte).
4. **Mağaza kredisi (KP-17b):** değişim 0.102.0'dan beri satış ekranında (docs/kenya/iade-tasarim.md §9); kredi başlamadı (S-04;
   gerekçe: muhasebe ve sahtecilik yükü getirir). `magazakredisi` özelliği `sirada` kalır; istenirse iade belgesi + yeni satış ve iade yolu listesine `magaza_kredisi` (kendi defteri).
5. **KP-11 Uzaktan'da kasa başına profil:** dilimleri ana dalda (0.65.0, 0.67.0, 0.68.2, 0.74.1, 0.75.0, 0.75.1).
   Bilerek: mağazanın ekleri (perakende satış, iade, stok) Uzaktan'da açılmaz, adisyon ve ürün ekranları salt okunur;
   raporların "Adisyon" sekmesi mağazada da kalır (satışların tek listesi). Kalan (koşula bağlı): ayar farkı aynı yabancı
   para birimli şubeleri kendi aralarında karşılaştırmaz; bugün tek yabancı şube varken etkisiz, ikincisi açılınca dilim
   olur.
6. **eTIMS (KRA):** sahibin 16 Aralık yetkisiyle önerilen seçildi: ilk aşamada muhasebeciye aylık Excel (panelde KP-50),
   eTIMS sonra (S-01; gerekçe: eTIMS KRA hesabı, sertifika ve cihaz ister, Excel bugün yapılabilir). eTIMS kodu
   yazılmaz, fiş "vergi faturası değildir" uyarısını korur; aynı gün iadesinin iade belgesine taşınması ve satışın KRA
   PIN'i (S-02) de eTIMS'e bağlı. Eğitim kipinin tek okuma noktası `server/lib/settings.ts` `trainingMode`.
7. **KP-55b/c kasada okuyucuyla sayım ve stok çıkışı:** ana dalda, 0.90.0 (S-06 kararı: ayrı cihaz yok, kasanın
   kendi okuyucusu). Kasadan mal kabul okutması (KS19) ve stok özeti (KS20) ana dalda. KP-22b'nin bilerek bıraktıkları (profil seviyesi artmadı, kimlik yalnız `lines[]`'te, aynı
   adla birleşen satır kimliksiz, gövdenin bayt bütçesi) `docs/09-KENYA-PERAKENDE.md` tablosunda.

**Bilinen küçük açıklar (mağaza kasası; kafede yok):**

- Okuyucu eşikleri (satış ekranında ortalama 35 ms; PIN istenen yerde en az 8 karakter, karakterler arası 50 ms;
  `keyCode 229` okutma sayılmaz) yalnız yapay tuş olaylarıyla denendi; mağazanın gerçek okuyucularıyla açılıştan önce
  denenmeli (dış bilgi). PIN istenen yerde 4-7 karakterlik kod ve tuşları 50 ms'den aralıklı yazan okuyucu PIN'den
  ayrılmaz.
- Satış ekranı: kesirli adet yok (metre, kilo tam adetle; plan §9): sahibin 16 Aralık yetkisiyle önerilen seçildi: şimdi
  değil (gerekçe: Madame Coco adetle satıyor). İlk açılışta ürün listesinin yine inmesi ve maliyet gören patron ile
  müdürün listesinin tarayıcı önbelleğine yazılmaması bilinçli (gerekçe `docs/olcum/KP-14-buyuk-katalog.md`'de).
- Bekleyen satış: sunucu bekleyen satışa ürün eklemeyi, satırın adedini artırmayı ve ödemeyi 409 `bekleyen_satis` ile
  reddeder, satış yazarkasaya da gönderilmez (0.67.2); cihazdan gelen sonuç bilerek reddedilmez (cihazda çekilmiş para
  kayıtsız kalmasın). Bilerek bırakılan: bekleyen satışta satır silme ve iptal, indirim, ikram ve ödenmez, not, taşıma
  ve birleştirme sunucuda hâlâ serbest (plan yalnız eklemeyi, adedi ve ödemeyi istiyordu; ekran bunları zaten salt
  okunur tutuyor); toplu kapatmada "ödenmez" ve "iptal" bekleyen satışı kapatabilir (gün sonu tıkanmasın diye). Başka
  kasada geri çağrılan satışı izleyen ekranın salt okunurluğu da yalnız o sekmenin belleğinde: sayfa yenilenince satış
  olağan açık satış görünür ve düzenlenebilir (iki kasanın aynı açık satışa yazması bugün de serbest). Yanıtı kaybolan
  geri çağırmanın satırı da sekme belleğinde; yenilenirse satış Siparişler'de açık satış olarak bulunur. Gün sonunda
  geri çağrılmamış satış toplu kapatmada bugünkü kuralla iptal olur ve Z'nin iptaline girer.
- Tahsilat iptali (KS33, 0.77.0) yalnız aynı gün: kapanmış günün tahsilatı için yol yok; yeniden açılan (Z'si panele
  gitmiş) gün yeniden açık sayılır, tahsilatı iptal edilir ve gövde düzeltmeyle yeniden gider. Kafede kapalı (sahibin
  kararı, aşağıda).
- Sayım ve kasanın saati (0.139.1; docs/03 §4l "Saat ve sıra"). Kalan:
  - Kasa farkı on dakikada bir ölçer. Saat iki ölçümün arasında, aradan daha kısa bir süre değiştiyse ya da değiştirilip geri
    getirildiyse yalnız o arada yapılmış satışın yeri kesin değildir. İnternet yokken ölçüm de yoktur:
    ara o kadar uzar. Tarif: kasanın kendi içinde, geri gitmeyen sayaçla ölçmek; bilgisayar uykudan kalkınca sayaç geride kaldığı için bugün yapılmadı.
  - 0.139.0'dan geçerken kasanın saati o sürümün son listesiyle geçiş arasında geri alındıysa, o listeden önceki son belgeden sonra
    ve listeden az önce yapılmış satışın yeri kesin değildir (önceki sürümde de öyleydi). Yalnız geçişte bir kez.
  - "Eksik stok belgelerini geri getir" belgenin defterdeki sırasını kasada duran en yakın belgelerin anından bulur
    (server/services/stok-geri-getir.ts `kasaYerleri`), saatin dönemlerinden değil: saat o günlerde değiştirildiyse önizlemedeki
    adetler rafta denetlenmeli.
- Stok belgesi: kesirli birimli ürün (metre, kg) sayımda uygulanmaz; sahibin 16 Aralık yetkisiyle önerilen seçildi:
  kesirli satış ve sayımı şimdi değil (gerekçe: Madame Coco adetle satıyor).
- Uzakta bayat dallar: birleşmiş zincirlerin dalları uzakta duruyor: mağaza kasasının (#354) dokuz dalı
  (`urun-alanlari-dil`, `stok-defteri`, `vergi-kodu`, `stok-belgesi`, `islem-kodu`, `buyuk-katalog`, `perakende-satis`,
  `kasa-stok-belgesi`, `gunler-arasi-iade`) ve yerel `magaza-kasasi` dalı; #368 zincirinin dalları (`kp15b-beklet`,
  `kp19-fis-basliklari`, `kp22a-magaza-alanlari`, `kp11-tumu-para-birimi`, `giris-okutma`, `kasiyer-satir-silme`,
  `stok-defter-basi`); dalga 1 … 10 ve sonrasının dalları (`ks01-uzaktan-magaza` … `ks38-tahsilat-iptali-turu`,
  `ks06b-menu-telefon`, `ks30d-fis-banka-alicisi`, `k-b1-kalanlar`, `saat-testleri`, `dk1-kart-harcamasi-bos-liste`,
  `dk2-duvar-kagidi-simge`, `numune-cikis-nedeni`, `kasa-20-aralik`, `s08-uzaktan-dil-altyapi`, `pos-gerekceli-artiklar`)
  ve birleşmemiş `kalanlar-kasa-19-aralik` (19 Aralık notu; işe yarayanı bu belgeye alındı). Silmek sahibin onayıyla
  (geri alınamaz; 16 Aralık yetkisinin dışında).

**Sahibin 16 Aralık 2026 kararları** (sahip "önerdiğin gibi ilerle, benim kararlarımda da" dedi;
`docs/09-KENYA-PERAKENDE.md` §9, soru 12 … 17 dahil; sahip isterse her biri sonradan değiştirilir):

- S-01 eTIMS mi, yalnız muhasebe mi: sahibin 16 Aralık yetkisiyle önerilen seçildi: ilk aşamada muhasebeciye aylık Excel
  (panelde KP-50), eTIMS sonra. Gerekçe: eTIMS KRA hesabı, sertifika ve cihaz ister, bunlar dış bilgi; Excel bugün
  yapılabilir. Sonucu: eTIMS kodu yazılmaz; fiş "vergi faturası değildir" uyarısını korur.
- S-02 KRA PIN (müşteri ve işletme): sahibin 16 Aralık yetkisiyle önerilen seçildi: eTIMS ile birlikte, şimdi değil.
  Gerekçe: PIN yalnız vergi faturasında anlamlı. Sonucu: satışa müşteri bağlanır (KS15, 0.69.0), PIN alanı yok.
- S-03 kasiyer stok adedini görür mü: sahibin 16 Aralık yetkisiyle önerilen seçildi: evet; mağaza satış ekranının "Ürün
  bul"unda adet görünür, Ayarlar'da kapatılabilir (varsayılan açık, yalnız mağaza), kör sayımda kapsam dışı ürünün adedi
  gizli kalır. Gerekçe: perakendede müşteri "var mı?" diye sorar; kör sayımın amacı bozulmamalı. Sonucu: KS35
  (0.78.0).
- S-04 değişim ve mağaza kredisi: sahibin 16 Aralık yetkisiyle önerilen seçildi: açılışta yok, yalnız iade. Gerekçe: kredi
  muhasebe ve sahtecilik yükü getirir. Sonucu: tek akışta değişim 0.102.0'da geldi; mağaza kredisi yok, `magazakredisi`
  özelliği `sirada` kalır.
- S-05 muhasebe yazılımı: sahibin 16 Aralık yetkisiyle önerilen seçildi: aylık Excel varsayımıyla ilerlenir. Gerekçe:
  yazılımın adı dış bilgi. Sonucu: panelde KP-50.
- S-06 sayım cihazı: sahibin 16 Aralık yetkisiyle önerilen seçildi: cihaz seçimi dış bilgi, kodlanmaz. Gerekçe: cihaz
  belli olmadan yazılacak bir şey yok. 21 Aralık'ta güncellendi: cihaza özgü kod yok, sayım kasanın klavye gibi yazan kendi
  okuyucusuyla yapılır. Sonucu: KP-55b/c (0.90.0).
- S-07 Kenya'da fatura bağlantısı ve Paraşüt: sahibin 16 Aralık yetkisiyle önerilen seçildi: yok. Gerekçe: Paraşüt
  Türkiye'ye özgü. Sonucu: panelin Kenya şube ayarlarında bilgi kartı "bağlı değil, isteğe bağlı".
- S-08 Kenya'yı kim yönetecek, raporlar İngilizce mi: sahibin 16 Aralık yetkisiyle önerilen seçildi: kasa ve Uzaktan'ın
  mağaza ekranları şubenin dilinde (KS dalgaları); panel şimdilik Türkçe; Şube sahibi rolü (KP-34) sonra. Gerekçe: sahip
  panelden yönetiyor, kasa personeli İngilizce. Sonucu: kasanın ve Uzaktan'ın dil dilimleri ana dalda; Yardım
  da İngilizce okunur (0.99.0).
- S-09 ülkeye göre bordro (PAYE, NSSF, SHIF): sahibin 16 Aralık yetkisiyle önerilen seçildi: şimdi değil; maaş gider
  olarak girilir. Gerekçe: hukuki ayrıntı ve yıllık değişim; muhasebeci hesaplar. Sonucu: İşçilik / ciro ve ay sonu
  tahmini koşullu kalır.
- S-10 şube karşılaştırmada kur dönüşümü: sahibin 16 Aralık yetkisiyle önerilen seçildi: yok. Gerekçe: programın kuralı,
  para dönüşümü yok.
- S-12 Kenya'da "Giderler & maaşlar" başlığı: sahibin 16 Aralık yetkisiyle önerilen seçildi: aynı kalır. Gerekçe:
  değiştirmeyi gerektiren bir ihtiyaç yok.
- S-13 Kenya ürünleri QR menüde ve uygulamada: sahibin 16 Aralık yetkisiyle önerilen seçildi: hayır. Gerekçe: mağaza,
  kafe değil.
- S-14 numune ayrı çıkış nedeni mi (KP-49): sahibin 16 Aralık yetkisiyle önerilen seçildi: evet, mal çıkışında ayrı
  neden. Gerekçe: az iş, raporda ayrı görünür. Sonucu: kasada 0.79.0 (#416), panelde #558; stok
  belgesi sözleşmesinin seviye 2'si (çıkış nedeni `numune`, `docs/03-ENTEGRASYON.md` §4l).
- Kesirli satış (metre, kilo) ve kesirli birimli ürünün sayımı: sahibin 16 Aralık yetkisiyle önerilen seçildi: şimdi
  değil. Gerekçe: Madame Coco adetle satıyor.
- Açık hesap tahsilatının iptali Tuzla ve Marina'da: sahibin 16 Aralık yetkisiyle önerilen seçildi: önce yalnız mağaza
  (KS33, 0.77.0), kafeye sonra (sahipte). Gerekçe: canlı kafeyi değiştirmemek.

**Hâlâ sahipte** (16 Aralık yetkisinin dışında): eTIMS, KRA ve M-Pesa anahtar ve hesapları; kod imzası; canlı veride
geri alınamayan işler (uzaktaki eski dalların silinmesi, Marina komutları, ModPOS tablolarını silme); canlı kafe
kasalarını yeniden başlatan panel DP-A3'ü ve canlı site fiyatına yazan panel DP10'u; para, parola ve hesap girişi;
Türkiye mağaza fişinde iade kodu ve mağaza düzeni (`fis-dili-tr` golden'ı kilitli); Kenya açılış koşulları
(`docs/09-KENYA-PERAKENDE.md` §6: Kenya kasasını elle gönderime almak, açılış sayımı, ürün dosyası, Kenya personeline
panel hesabı) ve M-Pesa özelliğinin canlıda açılması; gerçek ürünlerin canlıya yüklenmesi (aşağıda, KP-21b); dalga
5'in KP-35 … KP-40 ve KP-52'si (sahip isterse); açık hesap tahsilatının iptalinin (KS33) kafeye açılması; kasa ekranının
istemci aramasında (kafede tek arama) Türkçe ↔ İngilizce karşılığın alt dize olarak eşleşmesi ("honey" karşılığı "bal"
ile "Lip balm"ı, "çay" karşılığı "tea" ile "Teal"i, "water" karşılığı "su" ile "Casual shirt"ü bulur; mağazanın sunucu
aramasında KS31'in incelemesiyle sözcük başına daraldı, kafenin aramasını değiştirmek sahibin kararı). Öneri olarak
bekleyen kural cümleleri (dosyaya dokunulmadı): kural 6'ya "şube profilinin oranları uygulanan listeden beri
değiştiyse sıradaki olağan menü çekimi koşulsuzdur; yeni tetik yok"; kural 11'e "yeni ekran
`shared/profil-ekranlari.ts`'e de sınıfıyla girer"; profil seviyesi maddesinin örneklerine 5 ve 6.

**Mağazada bakılacak (0.87.0'dan sonra):** deneme fişinde sağ kenar tam mı (değilse Fiş yazıcısı › "Fişin sağ boşluğu"
6 mm); fişteki "THIS IS NOT AN OFFICIAL RECEIPT" damgası deneme modu bitince kalkar (Yönetim › Ayarlar ve yedek; yalnız
sahip bitirir).

**Dış bilgi bekleyenler (Kenya):** müşavir teyidi ("THIS IS NOT A TAX INVOICE", "MERCHANT COPY · NOT A TAX INVOICE",
"THIS IS NOT AN OFFICIAL RECEIPT"; KDV, yuvarlama, ODPC); mağazanın gerçek okuyucusuyla eşikler ve fişteki iade kodunun
(0.74.0) gerçek yazıcı ve okuyucuyla denenmesi; M-Pesa otomatik onayı (KP-30: Daraja hesabı, anahtarı, till numarası);
kart cihazı bağdaştırıcısı (KP-31); Madame Coco'nun gerçek ürün listesi (KP-21b):
biçimi geldi (sahibin 20 Aralık eki, tedarikçinin dökümü; panel 0.111.0'dan beri olduğu gibi tanır, #571), ürünlerin
canlıya yüklenmesi sahipte.

**Koşula bağlı:** yabancı para birimli bir kafe açılırsa Ürünler, Fiyatlar ve zayi-ikram maliyeti şubenin parasıyla
(K-23); gerçek katalog yüklenince liste
boyutunun yeniden ölçülmesi (KP-21b); ikinci yabancı para birimli şube açılınca ayar farkının o şubeleri kendi
aralarında karşılaştırması (KP-11).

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
- **Yazarkasa fişinin fotoğrafı (GF1):** panelin ucu 1 Aralık'tan beri ana dalda (#251); kasada gerçek bir Pavo fişi ve bir Beko Z
  raporu fotoğrafıyla bir kez denenmeli (WhatsApp Web'den indirilmiş dosya, sürükle-bırak).
- **Kalın fişler:** gerçek kâğıtta bir kez bakılmalı: ağ yazıcısında ve USB yazıcıda birer deneme fişi ve dolu bir
  adisyon; banka gün sonu kâğıdı Asil yönetim panelinin kâğıt okuyucusuna bir kez okutulmalı.
- **Uyarı sesleri yalnız bilgisayarın hoparlöründen:** öğe açılıp müşteri ekranı ve kulaklık takılıyken zilin
  bilgisayarın hoparlöründen geldiği, kartta "Uygulandı"; hoparlörü yoksa nedenin okunur olduğu. Gerçek kasa
  bilgisayarında denenmedi.
- **Açılış ekranı:** Windows'un açılış penceresi (gece zemini, `kasa-yazici.ps1`) ile uygulamanın açılış ekranı arasındaki
  geçiş gerçek kasada bir kez görülmeli.
- **Kasa açılışı (K5):** gerçek Windows kasasında ve canlı panelle uçtan uca denenmedi. Zincir sahte panelle e2e'de
  deneniyor (`e2e/acilis.mjs`, 12 Aralık: giriş, iki adımlı kod, şube, bağlantıların yazılması ve yeniden başlama, ilk
  personel, internet yokken sonraya bırakma ve sonradan bağlama); sahada kalan gerçek bekçi ve canlı panelin kendisi.
  Kurulum dosyasının menü kipi reddi (MO-51a) Windows CI'da deneniyor (13 Aralık: "bilinmeyen menü kipi" ve "başka
  kurulum sürüyor" çıkışları); gerçek kasa bilgisayarında denenmedi.
- **Basılı gün sonu rehberi:** metni `DAY_CLOSE_STEPS`'te (`src/pages/cash/DayCloseGuide.tsx`); üreticisi depoda yok, 4
  Aralık'taki kopyası artık bulunmuyor. Kafelerde asılı kâğıt varsa bu adımlarla karşılaştırılır, istenirse yeniden üretilir.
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
- **Pavo'nun adresi değişince (0.134.0):** gün açık ve cihaz boştayken modemden cihaza başka bir IP verin (ya da rezervasyonu
  değiştirip cihazın Wi-Fi'ını kapatıp açın), sonra küçük bir hesap gönderin: kasiyer "kasa buldu, yeniden gönderin"
  görmeli, ikinci dokunuşta hesap cihaza gitmeli; Yönetim › Yazarkasa POS'ta yeni adres ve "Eşleştirildi" yazmalı. Aramanın
  kaç saniye sürdüğüne bakın (hesaplanan 10-20 sn). Sonra cihazın IP adresini modemden sabitleyin. Aynı gün kart reddi
  ve bağlantı kesintisi denemelerini de yapın (docs/04-YAZARKASA.md §8.3): 0.134.0'dan beri sepet ancak cihaz boşta olduğunu
  söyleyince iptal sayılır.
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
  **geçersiz**. Dosya kaybolursa anahtarlar yeniden üretilir (`scripts/vercel/baglanti-kur.sh --yenile`, onay sözcüğü ister, ya da Vercel'de
  elle) ve kasaya yeniden yapıştırılır; Vercel'deki değerler "sensitive", geri okunamaz. Kasa bağlanınca doğrulama: Yönetim
  › Genel bakış › Sistem sağlığı ve Site ve Asil paneli sayfasındaki durum satırları.
- Çalışan kafede anahtar `--yenile` ile değil, iki değerli sırayla değiştirilir (27 Kasım 2026 olayı;
  `docs/07-UZAKTAN-ERISIM.md` §7): yeni değer Uzaktan'da ve panelde şimdiki, eski değer `_ONCEKI` adıyla; kasalar gece
  geçer, birkaç gün sonra `_ONCEKI` silinir.

## 2. Sahibin kararını bekleyenler (sormadan yapılmaz)

- **Personel mesaisi:** 4 Kasım 2026'da sahibin kararıyla kaldırıldı (`docs/02-PLAN.md` "Mesai kaldırıldı"). Yeniden
  istenirse eski tasarım ve tablo (`time_entries`) duruyor; yalnız vardiya kasa sayımı kullanılıyor.
- **Kod imzası:** sertifika alınırsa izlenecek yol `docs/05-KASA-BILGISAYARI.md` §2 "Kod imzası"; alınmazsa
  "Yine de çalıştır" anlatımı kalır.
- **Kasa hareketi ladmin'e anında mı (25 Kasım 2026):** harcama ve teslim bugün gün sonu paketiyle (Z'den sonra)
  ladmin'e gider. Sahip "girildiği an gitsin" derse sözleşme değişir: lafmaliyet'te açık günün hareketleri için ayrı
  imzalı uç ve AsilPOS'ta senkron bütçesine (AGENTS.md kural 6) uyan itme gerekir. Sorulmadan yapılmaz.
- **Şube anahtarları (27 Kasım 2026; sahibin işi):** her şubeye kendi anahtarı verilir, ardından ortak anahtar değişir.
  0.88.0'dan beri kasa ortak anahtar olmadan, yalnız şube anahtarıyla da çalışır. Sıra `docs/07-UZAKTAN-ERISIM.md` §6
  "Her şubeyi kendi anahtarına geçirmek"; tek şube için adımlar aynı bölümde
  (Vercel'de bir satır, kasada bir alan; birkaç dakika). Geçiş sırası önemli: önce bütün kasalar şube anahtarını bilen
  sürüme, sonra kasaya şube anahtarı, en son Vercel (Vercel önce girilirse o şubenin paket siparişleri ve platform
  anahtarları kasa anahtarı alana dek durur).
- **Kasa devri, sonraki adım (KT1-PR3):** teslim alanın PIN onayı, otomatik gün sonu saatinin 05:00'ten önceye çekilmesi,
  Uzaktan'dan sayım. Sahibin kararıyla.
- **Beko'ya Z komutu (KT2, mali cihaz):** AsilPOS'tan Z komutu gönderilebiliyor mu; önce salt okur keşif.

## 3. Dış bilgi gelince yapılacaklar

- **Bilgi fişi kalkıyor (30 Aralık 2026'da yazıldı).** VUK 598 (Resmî Gazete 24 Kasım 2026, 33440), 1 Ocak 2027'de yürürlükte: VUK 509'daki
  "bilgi fişi" tanımı kalkar. Token'ın Beko duyurusu (sahipten; açık kaynakta bulunamadı): e-belge başka sistemden kesilip ödeme
  cihazdan alınınca çıkan bilgi fişinin yerine **Tahsilat Belgesi** gelir; X30TR, 300TR ve 220TR kendiliğinden güncellenir; fişle
  belgelenen satış, kart ve nakit tahsilat değişmez; X30TR ve 300TR'ye sonra cihazdan e-Fatura/e-Arşiv gelecek (220TR yok).
  - **Yemek kartı:** duyuru söz etmiyor, ama GİB'in "YN ÖKC'lerden Düzenlenecek Fiş, e-Belge ve Diğer Belgeler" kılavuzunun **taslağı** (16
    Aralık 2025, ynokc.gib.gov.tr, §4.1) yemek kartıyla ödemede ayrı bir belge ister: **"Yemek Kartı Ödeme Belgesi"**. Karma ödemede yalnız
    yemek kartı payı için bu belge, kalanı için fiş ya da e-belge (AsilPOS'un bugünkü bölmesiyle aynı). Taslağın §7'si bilgi fişi kılavuzunu
    yürürlükten kaldırır. Taslakta yürürlük 1 Temmuz 2026 yazıyor; kesinleşmiş kılavuz 1 Ocak 2027 diye duyuruldu, metni okunamadı.
    Yani yemek kartında da belge adı büyük olasılıkla değişiyor; cihazların API'sinde ne döneceği belirsiz.
  - **Kodda bakılan (30 Aralık 2026):** satış sepeti `documentType: 0`, `createInvoice: false` ile gider (`server/okc/basket.ts`; kabloda da 0):
    mali fiş, etkilenmiyor görünüyor. Belge türü (`docKind`) yalnız yazı seçer (nüsha, adisyon ekranı, denetim kaydı); paraya, KDV'ye ve
    ödeme türüne girmez. Pavo'da türü `docKindOf` (`server/okc/providers/pavo.ts`) belgenin adından çıkarır (0.143.2'den önce yeni
    iki ad sessizce `e_arsiv` oluyordu). Token'da ad gelmez: yemek kartı kalemi (type 7) varsa kasa kendisi
    `bilgi_fisi` yazar (`server/okc/providers/tokenx.ts`), yani yalnız ad eskir.
  - **Yapıldı (0.143.2):** `docKindOf` iki adı da tanır (büyük harfle ve Türkçe harfsiz de), `DocKind` ve etiketleri tek yerde (`shared/belge-turu.ts`),
    tanınmayan ad `belge` olur, e-Arşiv sayılmaz. Cihaza giden istek değişmedi (docs/04-YAZARKASA.md §8.8).
  - **Yanıt gelince:** "bilgi fişi" yazan öbür ekran metinleri (`odemeTurleri.yol.bilgiFisi`, `yazarkasa.yemek.*`, `yazarkasa.bilgiFisi`,
    `odeme.onay.fisCihazda`) ve docs/04-YAZARKASA.md yanıta göre değişir. İsteği değiştiren bir şey çıkarsa ayrı iş olur.
  - **Kafede denenecek:** cihaz güncellendikten sonra ilk nakit, ilk kart ve ilk yemek kartı satışı: ödeme ekranında "Ödeme alındı" yazmalı, adisyon
    kapanmalı, tutar ve ödeme türü doğru, cihazın kâğıdındaki belge adı ve ham yanıttaki
    `Type.Name` (`fiscal_receipts.result.raw`) not edilmeli.
  - **Cihazdan e-Arşiv/e-Fatura:** Token entegrasyon belgesini paylaşınca ayrı iş.
  - **Token'a sorulacak (hazır metin):** "VUK 598 ile 1 Ocak 2027'de bilgi fişi kalkıyor. Kasa yazılımımız TokenX Connect (Cloud ve Wire) ile
    X30TR ve 300TR'ye sepet gönderiyor (documentType 0, createInvoice false). 1) Yemek kartı ödemesinde (paymentItems type 7, operatorId ile;
    cihaz dışında alınan yemek kartı dahil) cihaz güncellemeden sonra hangi belgeyi basacak: Yemek Kartı Ödeme Belgesi mi, Tahsilat Belgesi mi?
    2) Sepet isteğinde değişen alan ya da documentType değeri var mı, bugünkü istek aynen çalışacak mı? 3) Satış sonucunda (webhook, sepet
    detayı, kablolu yanıt) status, zNo, receiptNo, paymentItems ya da başka alan değişiyor mu, belge türü sonuçta dönecek mi? 4) Güncelleme
    hangi sürümle, hangi tarihte gelecek; güncellenmemiş cihazda yemek kartı satışı 1 Ocak'tan sonra çalışır mı? 5) Cihazdan e-Fatura/e-Arşiv
    entegrasyon belgesi ne zaman paylaşılacak?"
  - **Pavo'ya sorulacak (hazır metin):** "VUK 598 ile 1 Ocak 2027'de bilgi fişi kalkıyor. Kasa yazılımımız yerel ağdan CompleteSale ile satış
    gönderiyor. 1) Yemek kartı aracıyla (PaymentInformations Mediator) alınan ödemede cihaz hangi belgeyi basacak? 2) Yanıttaki
    FinancialDocuments[].Type alanının yeni Id ve Name değerleri neler; Tahsilat Belgesi ve Yemek Kartı Ödeme Belgesi için tam liste paylaşır
    mısınız? 3) İstekte değişen ya da zorunlu olan alan var mı, bugünkü istek aynen çalışacak mı? 4) Güncelleme hangi sürümle, hangi tarihte
    gelecek?"
- **Pavo bulut kanalı (UniCloud) ve masada ödeme listesi:** Pavo App Token ve belgeleri gelmeden tahmin yürütülmez
  (`docs/04-YAZARKASA.md` §8.4).
- **Token webhook'u yeniden gönderiyor mu (0.137.0):** kayıt dosyasına yazılamazken AsilPOS'ta iptal edilmiş sepetin geç
  ödemesi gelirse kasa uyarıyı bellekte tutar ve webhook'a 503 döner. Kasa programı o sırada yeniden başlarsa ödeme ancak
  Token yeniden gönderirse görülür; belgesinde yazmıyor, Token'a sorulacak (`docs/04-YAZARKASA.md` §6).
- **Reddedilen aşamayı yeniden deneme (0.135.0):** yalnız sahte platformla denendi. Gerçek bir platform geç gelen aşamayı
  kabul ediyor mu, ilk gerçek rette görülür: siparişin kartındaki nedeni okuyun, "Yeniden dene"ye basın, çıkan yazıyı
  bildirin (docs/PAKET-PLATFORMLARI.md "Reddedilen aşamayı yeniden deneme").
- **Yemeksepeti ve Getir canlı denemesi:** platformların verdiği anahtarlar ve test restoranı gerekir
  (`docs/PAKET-PLATFORMLARI.md`); aktarıcılar hazır. Yemeksepeti'nin bilgileri gelince (issue #75; vaka no orada) önce
  bağdaştırıcı (`server/delivery/yemeksepeti.ts`, `api/uzaktan.ts`) resmi belgeyle (integration.yemeksepeti.com) satır
  satır karşılaştırılır (giriş ucu, `callbackUrls`, durum adları, JWT alanı, ret nedenleri; Trendyol'da yapıldığı gibi),
  sonra Delivery Hero'nun test mağazasında tur atılır; ikisi olmadan Canlı'ya alınmaz. Trendyol Go'da otomatik kabulün
  açılıp açılmadığı da issue #75'in son adımı.

## 4. Sıradaki geliştirmeler (öneri sırası)

- **Kasa menüyü panelden alır (lafmaliyet `docs/planlar/kasa-menu-panelden.md` §11):** kasa payı bitti.
  K1, K2 (`karma` kipi), K3 (tetik A ve B), K4
  (panele geçiş: kuru çalıştırma raporu, yeniden etiketleme, yedek ve geri dönüş; `docs/03-ENTEGRASYON.md` §4f), K5
  (Uzaktan'da fiyat), K6 (ürün görseli panelden, 0.37.0), K8 (kaldırılan ürün, "Menüyü yenile") ve GEÇ-OTO bitti.
  K3'ün panel tarafı (işaret taşıyıcıları: yazımdan sonra siteye `POST /api/panel/menu/mark`, Uzaktan'a `POST
  /api/uzaktan/menu-isareti`) panelde yazıldı. Kalan: Vercel'in iki projesinde (`<VERCEL_PROJESI>` ve Asil yönetim
  paneli) aynı değerle `ASILPOS_UZAKTAN_PANEL_SECRET` (sahipte; en az 32 karakter, kasa anahtarlarından farklı,
  okunabilir türde, "sensitive" değil; girilmezse tetik B kapalı kalır, A ve bağlantı sorusu sürer). **K7-kasa yapılmaz
  (sahip, 14 Aralık 2026):** panelden gelen ürünün adı ve fiyatı kasada kapalı kalır, kasada ürün değişikliği panele
  bildirilmez; yerel ürünler her gün sonunda listeyle gider. Kasanın uyguladığı işaret panele yalnız bir sonraki menü
  isteğinde gider (ayrı istek atılmaz). Panele geçiş ve siteye dönüş 0.54.0'dan beri patron PIN'i ister (sunucuda
  denetlenir; "Panele geçişi dene" PIN istemez). Panele geçiş gerçek kasa yedeğinin kopyasında denenmedi.
- **İşletmeye özel logo alanı** (sahip, 29 Kasım 2026). **Yazıldı (0.133.0; göç yok, dal `isletme-logosu`):** Yönetim ›
  Müşteri ekranı › İşletme logosu: yükleme, açık ve gece temasında önizleme, değiştirme, kaldırma (JPEG, PNG, WebP; SVG
  reddedilir). Tek kural her kasada aynı: yüklenen logo, yoksa bugünkü çizim. Yerleri: müşteri ekranı (karşılamada
  ortadaki noktalı A'nın, siparişte ve teşekkürde adın yerine; kareye yakın logoda ad yanında kalır), çağrı ekranı
  (mağazada yok) ve fotoğrafsız ürün kartı (`IsletmeLogosu`; görselli kart yalnız siteye bağlı kasada). Siteye bağlı iki
  kafede yüklenen logo aynı yerlerde L'Af'ın yerine geçer, kaldırınca L'Af geri gelir; logo yüklenmedikçe ekranları ve
  yanıtları bayt bayt aynı. Logosuz işletmenin varsayılanı 0.97.0'daki AsilPOS karşılaması (sahip, 22 Aralık 2026). Köşe
  imzası kalır; fişe, etikete, raya, açılış ekranına ve uygulama simgesine girmez. `sync_state`'te durur (`isletme.logo`,
  `isletme.logo.veri`), yedekle gider, AsilPOS Uzaktan'a gitmez; önceki sürüm bu kayıtları tanımaz. Ölçüler ve kural
  DESIGN.md "Müşteriye dönük ekranlar", test `tests/isletme-logosu.test.ts` ve `e2e/sitesiz.mjs`.
  - **Kaldı, sahibin onayı:** kasa bilgisayarının duvar kâğıdının ortasında işletmenin logosu. Taslak görsel gösterildi,
    onayı alınmadı; o güne dek ortasındaki karo Asil Pos işaretidir (DK2, #410) ve yüklenen logo oraya gitmez. Duvar
    kâğıdı yeşil kalır (yeni turuncu kullanılmaz), köşede küçük Asil Pos işareti ve "Asil Pos" yazısı
    (`scripts/kasa/windows/kurulum/kasa-bilgisayari.ps1`, ASCII + CRLF; işaret `src/lib/imza.ts`).
  - **Kaldı, sahibin denemesi:** gerçek müşteri monitöründe mağazanın kendi logosu (tarayıcıda uydurma logolarla ölçüldü):
    karşılama, sipariş ve teşekkür iki temada, birkaç adımdan okunuyor mu; logo değişince ve kaldırılınca ekran yarım
    dakika içinde yenileniyor mu; kasa kapanıp açılınca logo yerinde mi. İki kafe isterse orijinal yeşil-beyaz L'Af
    logosunu yükler.
- **Sitesiz kurulumun kalanları (DS-2):** kasanın marka işareti (K-6, DS-8) 0.88.0'da AsilPOS karosu, müşteri ekranında
  işletmenin adı oldu (M-K3; işletmenin yüklediği logo yukarıdaki madde); 0.97.0'da kendi adı olmayan mağaza adını şubenin
  adından alır, kafenin adı ve sloganı hiçbir ekranında kalmaz (profili varsayılan franchise kafe adını korur); satış yapmış sitesiz kasanın site
  ürünleri (DS-3; veri siler, sahibe sorulur).
- **Siteye bağlı kasanın (Tuzla, Marina) açılış ekranı ve uygulama simgesi** hâlâ L'Af (Uzaktan'ınki 30 Kasım'dan,
  sitesiz kasanınki 0.76.1'den beri AsilPOS, KS32; kasa ile Uzaktan aynı `index.html`'i paylaşır, Uzaktan derleme
  bayrağıyla ayrılır).
- **Kafe tarafında sahibin kararıyla alınabilecek küçük işler** (12 Aralık 2026'da kodla doğrulandı, yapılmadı; kaynak
  `docs/02-PLAN.md` "Sonra" ve "Açık kalan", `docs/08-POS-ARASTIRMA.md`): tek zorunlu tek seçimlik grupta (Türk kahvesinin
  şekeri) seçime dokunmak ürünü eklesin (kasiyerin her gün kullandığı akışı değiştirir); grup başına "her seferinde
  göster" (göç ister); adisyon indiriminin 1-2 kuruşluk yuvarlaması için adisyon düzeyinde yuvarlama alanı (göç ve
  `shared/order-calc.ts` ister; tam liralı menüde canlıda çıkması beklenmez); Trendyol Go'nun gerçek komisyonu (hesap
  kesimi ucu bağdaştırıcıda yok, bugün tahmin).

1. **Ad değişikliğinin kalanı (ladmin ile birlikte):** Ayarlar dosyasına yazım 13 Aralık 2026'dan (0.51.1) beri yeni
   adla ✓: kasa yazınca dosyadaki eski adlı satırı yerinde yeni ada çevirir (`server/lib/ayar-dosyasi.ts`
   `applyEnvEdits`). Kalan: ladmin'in `baglanti{}` alanı Uzaktan anahtarlarını telde eski adla gönderir (plan A3; kasa
   iki adı da kabul eder). Panelde DP-A3: her kasa ayarını yeniden yazıp kasayı bir kez yeniden başlattığı için sahibe
   sorulur; evet derse gün kapalıyken birleşir.
2. **Tasarım turu:** dil AsilPOS Keel'e geçti (`DESIGN.md` §0); yeni ekran ve değişiklikler `asilpos-design` kontrol
   listesine uyar. Ekran ekran ince ayar (adisyon ürün karoları, yönetim formları, raporların grafikleri) somut kusur ya
   da ölçü yazılı olmadığı için yapılmadı: sahip somut bir kusur gösterirse yapılır.
3. **ladmin'de eski günlerin "Kime"si (canlı e-posta, sahibe sorulur):** lafmaliyet#144'ten (25 Kasım 2026) önce gelmiş
   alıcılı bir gün varsa ladmin "Kime"yi yeniden gönderimde doldurur (`planAsilposRecipientFill`); gerekirse Kasa ›
   Geçmiş günler › Z › "Gönder".

**Bilinenler (iş değil):** baslat.cmd güncellemeyle değişmez (bilerek): kurulum klasöründe durur, otomatik güncelleme
yalnız `app\`'i değiştirir. Çalışan toplu dosyayı değiştirmek güvenli değil (cmd.exe dosyayı satır satır okur). 21
Kasım'daki Node değişimi yeniden denemesi yeni kurulumlarda var; eski kurulumda değişim ertelenirse bir sonraki açılışta
tamamlanır. Ad değişikliğinde (26 Kasım 2026) de baytları değişmedi: kurulu kasadakinden farklı olsaydı her açılışta
"Kurulumu yenileyin" uyarısı çıkardı (`tests/asilpos-adi.test.ts` özeti sabitler). Kurulumun kalanı (28 Kasım 2026):
görev yokken durdurulan sunucu yarıda kalan kurulumdan sonra başlatıcıyla, kurulumu çalıştıran kullanıcı olarak açılır
(SYSTEM değil); oturum kapanınca durur. Görev yokken çalışan sunucu kafede beklenmiyor. Kasa açılışının kalanları (28
Kasım 2026): (a) İnternet yokken sonraya bırakılan doğrulama, ilk gerçek gün kapandıktan sonra da hatırlatılır: şerit
kalır, kasa ladmin girişiyle şubesine bağlanabilir (bu kaydı yalnız yeni akış yazar; Marina'da yok). Canlıya geçtikten
sonra bağlanan kasaya ilk personel inmez; PIN'ler kasada verilir. (b) Teslim onayı panele gidemezse yalnız sunucu
açılışında bir kez yeniden denenir; panel onaysız mührü 24 saatte zaten siler.

## Çalışma kuralları (kısa)

- Her iş ayrı dal ve PR; dal adı `claude/` ile başlamaz; `main`'e doğrudan push yok. CI yeşilse
  squash ile birleşir (kurallar `AGENTS.md` › Git).
- Commit öncesi `npm run typecheck && npm test`; arayüze dokunduysan `npm run build && npm run e2e`
  (`ASILPOS_E2E_CHROME=/opt/pw-browsers/chromium` bulut ortamında).
- CI: "denetim" ~8 dk; uçtan uca tarama 22 Aralık 2026'dan beri beş paralel parça ("e2e (…)"), en uzunu ~12 dk. Yeni e2e bölümü
  ya da ekran boyutu `.github/workflows/ci.yml` › e2e'de bir parçaya yazılır (`tests/ci-e2e.test.ts` unutulanı düşürür). "uzaktan · … · akış"
  yine düşerse iletideki adım ve ekran durumu nedeni söyler, yeniden koşturmak yetmez (kurulum sorusu 1 Aralık 2026'da giderildi).
- Gizli değer hiçbir dosyaya ve commit'e girmez; `data/` ve `.env` asla.
- Sahip yazılımcı değil: arayüz ve belge dili sade Türkçe; ondan teknik adım istenmez.
