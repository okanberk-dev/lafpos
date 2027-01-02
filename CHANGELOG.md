# Sürüm notları

AsilPOS'un kullanıcıya görünen değişiklikleri, en yenisi üstte. Sürümü kasada Yönetim › Ayarlar ve yedek › Sürüm ve
güncelleme'de ("AsilPOS 0.4.0 (2ae0a9e)": sürüm ve derlemenin kısa kodu), AsilPOS Uzaktan'da şubenin satırında
("sürüm 0.4.0") görürsünüz. Kasa yeni sürümü kendiliğinden indirir ve gün kapalıyken kurar; hemen kurmak için "Şimdi güncelle".

## 0.149.0 (3 Ocak 2027)

- Mağazada okutulan ya da adedi artırılan ürün Mağaza stoğunda yetmiyorsa kasa uyarır. Depoda da yoksa "Stokta yok" yazar; depoda varsa "Oradan transfer
  edilsin mi?" diye sorar. Evet derseniz müdür PIN'iyle istediğiniz adet depodan Mağaza'ya geçer ve Asil yönetim panelinin Depo transferi listesinde görünür.
  Hayır derseniz satış uyarıyla sürer. İnternet yokken de çalışır; kafe kasalarında değişen bir şey yok.

## 0.148.0 (2 Ocak 2027)

- Mağazada sayım telefonda bitince ve panelde onaylanınca kasa belgeyi artık birkaç saniyede alır; eskiden on dakikayı bulabiliyordu.

## 0.147.0 (2 Ocak 2027)

- Mağazada kasa asistanı stoğu da söyler: "Gri havlu kaldı mı?" deyin; adedini ve yerini söyler, birden çok ürün uyarsa ekranda listeler.
- Mağazada etiketi asistana bastırabilirsiniz: "Zeytin mumundan 3 etiket bas". Dört saniye bekler, "Dur" derseniz göndermez; ürün
  indirimdeyse ürün etiketi mi indirim etiketi mi diye sorar. "Değişen etiket var mı?" diye de sorabilirsiniz.
- Aynı adı taşıyan ürünleri asistan artık renk ve ebadıyla ayırır.

## 0.146.0 (2 Ocak 2027)

- Kasa asistanını kurmak için artık AsilPOS Uzaktan'da düğmeye basmanız gerekmez: kasada asistan ilk açıldığında kendisi kurulur,
  her yeni sürümden sonra da kendisi güncellenir. İlk açılışta "hazırlanıyor" derse bir dakika sonra yeniden deneyin.
- Asistan en üst konuşma modeliyle konuşur; yanıtın ilk sözü yarım saniye kadar geç gelebilir.

## 0.145.2 (1 Ocak 2027)

- Raporlar'da ayın 1'i artık öteki günler gibi geçen haftanın aynı günüyle karşılaştırılır (cuma cumayla); önceki ayın 1'iyle değil. O gün "Bu ay" da
  aynı güne bakar.

## 0.145.1 (1 Ocak 2027)

- Kasa asistanı aynı ürünü yeniden eklemeden önce sorarken o üründen adisyonda şu an kaç tane olduğunu da yazar.
- Asistanın eklemesi geri alınınca adisyon boş kalıp açık duruyorsa kart bunu söyler: "Boş adisyon açık kaldı".

## 0.145.0 (1 Ocak 2027)

- Kasa asistanıyla konuşabilirsiniz: asistan penceresindeki mikrofon düğmesini ya da F8'i basılı tutup söyleyin, bırakınca
  yapar. Sesiniz yalnız siz basarken ya da kısa dokunuştan sonra siz susana dek gönderilir; görüşme kapanınca mikrofon kapanır. Ses
  kaydedilmez. İlk basışta tarayıcı mikrofon izni sorar: bir kez "İzin ver"e basın.
- Asistanla yapılan satış ve ödeme, yazılı da sesli de olsa, artık ekranda tutarı görüp iki kez onaylamadan alınmaz. Son onay hep
  ekrana dokunarak verilir; bir sözle en çok bir satış yapılır, aynı tutar bir dakika içinde yinelenirse kasa ayrıca sorar.
- Asistanın adisyona eklediği ürün birkaç saniye bekler, "Dur" diyebilirsiniz; eklenen ürün ve Tükendi kısa süre "Geri al" ile
  döner (ürünü silmek yetkili istiyorsa düğme çıkmaz). Asistanın yaptığı iş denetim kaydında ayrıca görünür.
- Sesi açmak için: AsilPOS Uzaktan › Uzaktan yönetim › Erişim › Asistan kartından kasa asistanını bir kez güncelleyin ve kasada
  otomatik kilidi 1 ile 10 dakika arasına ayarlayın. Yazarak kullanmak için bir şey yapmanız gerekmez.

## 0.144.0 (1 Ocak 2027)

- Kasa asistanı AsilPOS Uzaktan › Uzaktan yönetim › Erişim › Asistan kartından tek düğmeyle kurulur: önce ne oluşacağını ve
  hangi ayarın değişeceğini görür, sonra onaylarsınız. Kasa asistanını kullanıyorsanız güncellemeden sonra bu düğmeyle bir kez
  kurun; kurulana kadar asistan kasada çalışmaz.
- Gün özetinin ve açık adisyon listesinin tutarları artık yalnız kasanın ekranında görünür. Tek bir adisyonun tutarını
  sorarsanız ("masa 5 ne kadar") asistan yine söyler.

## 0.143.2 (31 Aralık 2026)

- 1 Ocak 2027'de bilgi fişinin yerine gelen "tahsilat belgesi" ve "yemek kartı ödeme belgesi", Pavo'yla alınan ödemede adisyonda ve
  işlem geçmişinde kendi adıyla görünür. Eskiden ikisine de "e-Arşiv" yazılacaktı. Satış, ödeme ve basılan kâğıtlar aynıdır.

## 0.143.1 (31 Aralık 2026)

- Mağazada etiket basımı yarıda durdurulursa ürün "Fiyatı değişenler" listesinde kalır: listede, rafta hâlâ eski fiyatı yazan
  kaç etiket kaldığı görünür. Eskiden ürün ilk birkaç etiketi basılınca listeden düşüyor, kalan etiketler rafta eski fiyatla
  unutulabiliyordu.
- Yarıda kalan etiketler yüzünden altta yanlış fiyatlı etiket olabilecek üründe "Alttaki etiket duruyor" artık sunulmaz.

## 0.143.0 (30 Aralık 2026)

- Ağa bağlı fiş yazıcısı kapalıysa ya da adresi değiştiyse kasa artık sessiz kalmaz: fişin yazıcıya ulaşmadığını ve neye
  bakacağınızı söyler (K-401).
- Kartlı ödemenin nüshası yazıcıya ulaşılamadığında basılmış sayılmaz; gün kapanmadan yazıcı dönerse kendiliğinden
  basılır. Yazıcı kâğıdı yarıda bırakıyorsa kasa üç kez dener, sonra adisyondan yeniden basmanızı söyler.
- Kasa bilgisayarının ağ adresi değişince çıkan sarı satırın da kısa kodu var (K-206); Yardım'da kodu yazınca ne yapılacağı
  çıkar.

## 0.142.0 (30 Aralık 2026)

- Uyarılar artık ne olduğunu, neyin güvende olduğunu ve ne yapmanız gerektiğini söyler; sonunda kısa bir kod yazar (ör.
  K-301). "Kopyala" ile geliştiriciye gönderebilirsiniz; kopyalanan metinde isim, tutar ve adres yoktur.
- Yazarkasada alınan ama adisyona yazılamayan ödeme, bir yetkili kapatana kadar bütün kasa ekranlarında kırmızı kutuda
  durur; o adisyondan yeniden ödeme alınmaz ve hesabı değişmez. Uyarı kapatılınca aynı tutar "Başka yoldan aldım" ile
  yazılır, cihaza ikinci kez gitmez. Başka müşterinin kendi kalemi için ödediği para bu tutarın yerine sayılmaz.
- Müşteri aynı ürünü hem cihazda hem kasada ödediyse kasa bunu söyler, fişi iptal etmenizi ya da parayı geri vermenizi ister;
  o para başka müşterinin hesabına yazılmaz. Cihazda alınan para yazılmadan adisyon kapanırsa uyarı yeniden çıkar. Geri
  verdiğinizi söylediğiniz tutar bir daha istenmez; yeri yeniden açılırsa kasa yalnız "Geri verildi" mi "Para bizde" mi sorar.
- Ödeme sırasında bağlantı koparsa "Yeniden dene" kartı ikinci kez çekmez, ödemeyi ikinci kez yazmaz. Bağlantı dönünce
  sonuç kendiliğinden görünür; ödeme penceresi kapansa da kaybolmaz. Para üstü en son yazdığınız nakde göre hesaplanır.
  Asistana söylenen ödeme de böyledir.
- Kaydederken bağlantı koparsa kasa işlemin yapılmış olabileceğini söyler; yeniden denemeden önce kayda bakın.
- Bağlantı yokken bekleyen sipariş kabul edilmezse uyarı hangi masa olduğunu yazar; birkaç masaysa hepsini sayar.
- Ekranda aynı anda en çok iki uyarı durur, telefonda bir; kalanların sayısı altında yazar, sırası gelen görünür.
- Yardım sayfasında o cihazın son uyarıları durur. Uyarının kodunu, yalnız rakamını ya da kopyaladığınız metni yazınca
  anlamı ve yapılacak iş çıkar.
- Bir ekran bozulursa sayfa boş kalmaz, menü çalışmaya devam eder. Kasa kısa süre yanıt vermezse oturumunuz kapanmaz.

## 0.141.2 (30 Aralık 2026)

- Mağaza: kasadaki tek ürün, Asil yönetim panelindeki iki ürünün kodunu taşıyorsa ve sayımın o satırları bu yüzden
  yazılamadıysa panel artık gerçek nedeni gösterir: "kasada başka bir ürünle aynı". Eskiden "kasada karşılığı yok" yazıyordu.

## 0.141.1 (29 Aralık 2026)

- Bilgisayara kısayol yazılamazsa kasanın günlüğünde kısayolun adı ve nedeni artık Türkçe harfleriyle okunur; harfler bozuk
  çıkıyordu.

## 0.141.0 (29 Aralık 2026)

- Modem kasa bilgisayarına yeni ağ adresi verirse kasa bunu kendisi söyler: giriş yapılmış kasa ekranlarının üstünde sarı bir
  satır çıkar, dokununca tablet ve telefonların okutacağı yeni karekod açılır; patronun telefonuna da haber gider. Eski adres
  geri gelirse satır kendiliğinden kalkar.
- Müşteriye dönük tablet için yazan adres artık kasanın ağdaki adresidir ve karekoduyla görünür; kasa bilgisayarında tablette
  açılmayan bir adres yazıyordu.

## 0.140.0 (29 Aralık 2026)

- Mağaza: Yönetim › Stok'taki "Panelden belgeleri al" artık bekleyen belgenin eksik ürünlerini de getirir, belge aynı basışta
  işlenir; gün kapalıyken de.
- Mağaza: ürünü eksik belgenin satırında kaç ürünün kasada olmadığı ve "Ürünleri yenile" düğmesi görünür. Basmak zorunlu
  değildir, ürünler kendiliğinden de gelir. Yenilemeden sonra da gelmeyen ürün için nereye bakılacağını yazar.

## 0.139.3 (29 Aralık 2026)

- Mağaza: biten sayımda henüz kasada olmayan bir ürün varsa kasa, sonucu hesaplamadan önce yeni ürünleri Asil yönetim
  panelinden kendiliğinden alır; gün kapalıyken de. Ürünler alınamazsa sayım yine beklemeden sonuçlanır.
- Mağaza: kasa yeni ürünleri aldıktan hemen sonra kapanırsa, açılınca bekleyen belgeyi yine kendiliğinden işler.

## 0.139.2 (29 Aralık 2026)

- Mağaza: ürünü henüz kasada olmayan mal kabul, stok çıkışı ya da transfer beklerken kasa yeni ürünleri gün kapalıyken de Asil
  yönetim panelinden kendiliğinden alır, belge ve onu bekleyen sayımlar kendiliğinden işlenir. Kasada düğmeye basmak ya da gün
  açmak gerekmez.

## 0.139.1 (29 Aralık 2026)

- Mağaza: kasadaki tek ürün Asil yönetim panelinde iki ayrı ürünün koduyla kayıtlıysa sayım artık her onayda geri dönmez. O
  ürünün farkı kesin hesaplanamıyorsa yalnız onun satırları uygulanmadı görünür ve adedi değişmez, sayımın kalanı uygulanır; kodu
  düzeltip ürünü yeniden sayın.
- Mağaza: sayım sürerken kasanın saati ileri ya da geri alınırsa mal kabul, çıkış ve satış sayımın doğru tarafında kalır; deneme
  satışları sonradan silinince ve eksik belgeler geri getirilince de. Yalnız saatin değiştiği sırada, kasa panele yeniden
  ulaşana kadar (internet varken en çok on dakika) yapılan satış ayrı düşebilir.
- Merkez'den güncelleme gönderince çıkan yazı doğrusunu söyler: gün kapalıysa hemen, açıksa gün sonunda kurulur. Beklemeden kurmak
  için kasada Yönetim › Ayarlar ve yedek › Şimdi güncelle'ye basılır.

## 0.139.0 (29 Aralık 2026)

- Pavo bir KDV oranını reddedince (kod 224) kasiyer kısa bir cümle ve altında cihazın kendi sözünü görür; fişin kesilmediği yalnız
  cihaza sorulup görülünce yazılır.
- Yönetim › Yazarkasa POS ve Genel bakış reddi gösterir: ilk ret, son başarılı satış, kaç ürünü etkilediği, sırayla ne yapılacağı ve
  Pavo desteğine gönderilecek hazır metin. O oranla ilk satış geçince kendiliğinden kalkar; patrona günde en çok bir bildirim gider.
- Ret sürerken ürünün KDV oranı değiştirilirse fişe yanlış oran yazılacağı söylenir; ret bitince geri alınmamış ürünler listelenir.

## 0.138.0 (29 Aralık 2026)

- Yönetim › Yazarkasa POS'ta "KDV gruplarını cihazdan oku": Pavo'ya tanımlı KDV gruplarını sorar ve yanıtını olduğu gibi
  gösterir, kopyalanır. Satışa ve ayarlara dokunmaz; cihaz bu isteği tanımıyorsa onu da yazar.

## 0.137.0 (29 Aralık 2026)

- Pavo bir satışı reddedince cihazın yanıtının tamamı saklanır: Yönetim › Yazarkasa POS › Cihazın son yanıtları'nda görünür,
  "Yanıtı kopyala" ile Pavo desteğine gönderilir. Kişi ve kart bilgisi gizlenir; reddedilen son beş satış kasa yeniden
  başlasa da durur.

## 0.136.0 (28 Aralık 2026)

- Asil yönetim paneli bir süre yanıt vermeyip geri gelince bekleyen gün sonları, mal girişleri ve stok bildirimleri saatlerce
  beklemez: çoğu birkaç dakikada, gün sonları gün sırasıyla gider.
- Gün sonu, kasa açıkken 12 saat boyunca Asil yönetim paneline gidemezse patronun telefonuna gündüz tek bir bildirim gelir; üç
  günü geçerse bir kez daha. Neyin beklediğini, hiçbir kaydın kaybolmadığını ve ne yapılacağını yazar.
- Asil yönetim paneli yanıt vermediğinde kasa hemen anahtarın eksik olduğunu söylemez; kayıtların bekleyip kendiliğinden
  gideceğini yazar. Gün sonu fotoğrafının kartı da kaybolmaz.
- Genel bakış bekleyen mal girişlerini de sayar, panelin kabul etmediklerini ayrıca gösterir. Mal girişi ekranındaki
  "Reddedilenleri gördüm" uyarıyı kapatır.
- "Gönder", seçilen günü başka günler beklese de hemen ve tek başına gönderir.

## 0.135.1 (28 Aralık 2026)

- Güncelleme ya da kurulum sırasında Windows kasa kısayolunu o an meşgul tutuyorsa kısayol kısa süre yeniden denenir;
  boş yere "Kurulumu yenileyin" uyarısı çıkmaz.

## 0.135.0 (28 Aralık 2026)

- Paket platformu bir aşamayı (Hazır, Yolda, Teslim edildi) kabul etmediğinde nedeni siparişin kartında ve adisyonunda
  yazar; "Yeniden dene" ile kasadan yeniden gönderirsiniz. Platform kabul edince patronun uyarısı da kalkar.
- Platforma o an ulaşılamazsa kasa kendiliğinden yeniden dener. Düğmeye aynı siparişte dakikada bir basabilirsiniz.

## 0.134.0 (27 Aralık 2026)

- Modem Pavo cihazına yeni bir adres verirse kasa cihazı ağda kendisi bulur; yeniden eşleştirmeniz gerekmez, cihazda ödenmiş
  hesabın sonucu da kendiliğinden gelir. O sırada gönderilemeyen hesap için kasiyer "kasa buldu, yeniden gönderin" yazısını
  görür; satış kendiliğinden ikinci kez gitmez. Kasa hangisinin sizin cihazınız olduğundan emin olamazsa adresi değiştirmez,
  bulduklarını Yönetim › Yazarkasa POS'ta gösterir.
- Yönetim › Yazarkasa POS'ta "Cihazda sonucu beklenen hesaplar" var: cihazı bekleten hesabı numarasıyla görür, adisyonunu
  açar ya da sepetini iptal edersiniz. Bekleyen hesap varken de cihazın yalnız adresini değiştirebilirsiniz.
- Kart reddedildiğinde ya da bağlantı koptuğunda sepet, cihaz boşta olduğunu söyleyince kendiliğinden kapanır. Cihaz
  söylemezse kasa satışı kendisi iptal saymaz; sepeti iptal etmek yetkili onayı ister. Kart böylece iki kez çekilmez.

## 0.133.0 (27 Aralık 2026)

- Yönetim › Müşteri ekranı'nda "İşletme logosu" var: logonuzu yükler, açık ve gece temasında nasıl duracağını görür, değiştirir ya da
  kaldırırsınız. Müşteri ekranı logoyu yarım dakika içinde alır; kafede çağrı ekranında, siteye bağlı kafede
  fotoğrafı olmayan ürün kartında da görünür.
- Logo yüklemezseniz ekranlarınız eskisi gibi kalır. Sağ alt köşedeki Asil Pos imzası durur; fişe ve etikete logo basılmaz.

## 0.132.0 (27 Aralık 2026)

- Mal girişinde seçtiğiniz malzemenin aynı gün faturası da gelmişse satırının altında uyarı çıkar: aynı mal hem faturayla hem elle
  girilip iki kez sayılmasın. Uyarı girişi engellemez, karar sizindir.
- Siteye bağlı olmayan ürünlerin maliyeti de Asil yönetim panelinden gelir: raporlarda ve ürün listesinde "maliyet yok" yerine maliyet
  ve kâr görünür. İlk çekimden sonra geçmiş dönemlerin raporunda da görünür; satışlar ve gün sonları değişmez.
- İkisi de Asil yönetim panelinin yeni sürümüyle birlikte çalışır; panel yenilenene kadar her şey bugünkü gibidir.

## 0.131.0 (27 Aralık 2026)

- AsilPOS Uzaktan'da panelin sahibi, Geçmiş'te "Panel erişimi" kartını görür: kimi davet ettiğiniz, kime yeni kod verdiğiniz,
  kimin rolünü ya da göreceği şubeleri değiştirdiğiniz, kimin iki adımlı girişini sıfırladığınız ve kimi kaldırdığınız; kimin
  yaptığı ve saatiyle. Davet edilen kişi üyeliğini açınca o da yazılır. Kayıt bu sürümle başlar, önceki işlemler listede yoktur.
- Bu kartı yalnız sahip görür; yöneticiye ve yalnız görene hiç gösterilmez. Davet kodu ve parola hiçbir satırda yazmaz.

## 0.130.0 (26 Aralık 2026)

- Raporlar'ın üstünde "Karşılaştır" var: geçen haftanın aynı günü, önceki dönem ya da geçen yıl. Seçince tablolar döneminizi,
  kıyas dönemini ve fark yüzdesini yan yana yazar. Seçmezseniz raporlar eskisi gibidir.
- Bugün bitmediyse kıyas günü de aynı saate kadar sayılır; yarım gün bütün günle kıyaslanmaz. Kıyas döneminde kayıt yoksa
  "Veri yok" yazar, sıfırdan gelen satışa yüzde yazılmaz. Karşılaştırma en çok 92 günlük dönemde yapılır.
- İkram, ödenmez, zayi ve indirimin saati tutulmaz: bu listelerde kıyas gününün bütün kayıtları sayılır, ekranda yazar.
- Karşılaştırma açıkken Ürünler, Saatlik ve Paket platformları'nın CSV'sine kıyas sütunları da eklenir;
  bugünkü sütunlar yerinde kalır.
- İptal ve indirim'deki ikram, ödenmez ve zayi satırlarında kimin onayladığı yazar. Onay gerekmediyse "kendi yetkisiyle",
  eski kayıtta yoksa "onaylayan kayıtlı değil" görürsünüz.

## 0.129.0 (26 Aralık 2026)

- Stok tutan mağazada "Etiket bas"ta bütün listeye satış alanındaki adet kadar etiket seçebilirsiniz ("Her üründen: Satış
  alanındaki adet kadar"). Seçmezseniz eskisi gibi her üründen 1 etiket basılır; elle yazdığınız sayı değişmez.
- Stokta kaydı olmayan, adedi sıfır ya da eksi olan ve metre ya da kiloyla satılan üründen 1 etiket basılır, nedeni satırında
  yazar. Bir üründen en çok 100, bir işte en çok 2.000 etiket basılır.
- Yönetim › Stok'ta uygulanan mal kabulün ve mağazaya gelen transferin yanında "Etiketleri bas" var: ürünler listeye 1 etiketle
  gelir, gelen adet yanında yazar, isterseniz "Kabul edilen adet kadar" basarsınız. Yönetim › Ürünler'de ürünün penceresinde
  de "Etiket bas" var.
- Bu sayıları yalnız stok yetkisi olanlar görür. Etiket basabilen ama stoğu göremeyen kişiye seçim, işin toplamı ve raftaki etiket
  sayısı yazılmaz. Etiketi böyle basılmış ürünün fiyatı değişince ya da indirimi bitince o kişi raftaki etiketleri sayar, sayısını
  yazar, sonra basar: rafta eski etiket unutulmaz.

## 0.128.0 (26 Aralık 2026)

- Etiket basılan mağazada "Etiket bas" ekranı, rafındaki etiket eski fiyatı gösteren ürünleri listeler: "Fiyatı değişenler"i açın,
  seçtiklerinizi listeye ekleyip hepsini bir kerede basın. Kasa bugünkü fiyatları başlangıç sayar; liste bundan sonraki
  değişikliklerle dolar.
- "İndirim etiketi rafta" şu an indirim etiketi asılı ürünleri, "İndirimi bitenler" indirimi bittiği halde etiketi rafta kalanları
  gösterir. İndirimi biten ürüne tek dokunuşla ürün etiketi basılır; ürün etiketi alttaysa "Alttaki etiket duruyor" yeter.
- Asil yönetim paneli ürünün liste fiyatını göndermiyorsa indirim etiketindeki eski fiyat ürünün son etiketinden gelebilir: o
  etiket kasadan basılmış ve en az 24 saat rafta durmuş olmalıdır. Böyle ürüne ürün etiketi basılır; indirim etiketini isterseniz
  ürünün satırından seçersiniz.

## 0.127.0 (26 Aralık 2026)

- Etiket yazıcısındaki rulonun boyu düğmelerde yoksa "Başka boy"a basıp genişliğini (30-104 mm) ve yüksekliğini (25-100 mm)
  yazabilirsiniz. Önizleme ve basılan etiket o boyda çizilir; hazır boylarda etiketler eskisi gibi çıkar.

## 0.126.0 (26 Aralık 2026)

- Mağaza kasasında ürün ararken ürünün son bilinen yeri de yazar ("Son bilinen yeri: Raf 3"). Yer, Asil yönetim panelinde
  sayımda yazılan raf notundan gelir; stok adedini ve üründen kalıp kalmadığını göstermez.
- Aynı satır, okutulan ürünün satırına dokununca açılan pencerede, etiket basarken ürün aramasında ve Yönetim › Stok'ta ürünün
  penceresinde de var. Basılan etikete ve fişe yazılmaz.
- Yeri bilinmeyen üründe ve kafelerde ekranlar değişmez.

## 0.125.0 (26 Aralık 2026)

- İngilizce şubede kasa ilk saniyeden İngilizcedir: açılış ekranı, ilk giriş ve müşteri ekranı açılırken Türkçe yazı görünmez.
- Yeni kurulan mağazada giriş ekranı, şubenin dili gelir gelmez kendiliğinden İngilizceye geçer; yazmaya başladığınız PIN silinmez.
- İngilizce şubenin bilgisayarında Başlat menüsündeki adlar, açılış penceresi, kasa hazırlığının soruları ve kurulum notları
  İngilizcedir. Masaüstündeki "AsilPOS Kasa"nın adı değişmez.
- Kurulum ve kaldırma pencereleri de İngilizce konuşur: kurulu kasada şubenin dilinde, yeni bilgisayarda Windows'un dilinde.
- İngilizce ekranda adı okunmayan yazıcı, adsız kalem ve sitenin kabul etmediği fiyatın nedeni de İngilizcedir.
- Türkçe kasalarda değişiklik yoktur.

## 0.124.0 (26 Aralık 2026)

- Etikette nelerin yazacağını seçersiniz: Etiket bas ekranına "Etiketin içeriği" geldi. Ürün etiketi ve indirim etiketi ayrı
  ayarlanır; her değişikliği basmadan resminde görürsünüz.
- Yeni satırlar: stok kodu, mağaza adı ve indirim etiketinde indirim tutarı ("₺1.948 indirim"). Hepsi kapalı gelir. Renk ve
  ebat, indirim etiketinde barkod ve indirim yüzdesi kapatılabilir; barkodsuz indirim etiketinde fiyat daha büyük yazar.
- Ad, fiyat ve indirim etiketinde eski fiyat her zaman yazar. İndirim tutarı ve yüzde, etiketin üstündeki iki fiyattan
  hesaplanır.
- Etiketin boyuna sığmayan satır basılmaz, hangisi olduğu ekranda yazar. Stok kodu için barkodun rakamları küçülmez.
- Seçimi ayar yetkisi olan yapar. Hiçbir şeyi değiştirmezseniz etiketleriniz bugünkü gibi çıkar.
- Kafelerde değişiklik yoktur.

## 0.123.0 (26 Aralık 2026)

- İngilizce seçiliyken AsilPOS Uzaktan'da Türkçe söz kalmaz: gönderdiğiniz isteğin özeti, sonucu ve reddedilme nedeni,
  Geçmiş, sürüm kartı, deneme kartı, Merkez ve hata iletileri İngilizcedir. Ürün adı, kişi adı ve yazdığınız neden yazıldığı
  gibi durur.
- İngilizce ekranda patron panelinde ve raporlarda hazır boy adları da İngilizcedir ("Büyük" yerine "Large").
- Telefon bildirimleri her kişiye kendi hesabının dilinde gelir. Dil seçmemiş kişiye bugünkü gibi Türkçe gelir.
- Yalnız bir mağazayı gören kişi dil seçmediyse hesap ekranlarını da mağazasının dilinde görür.
- İngilizce mağaza ekranlarında servis modu, masa ve bar geçmez; menü yerine ürün, hesap yerine satış yazar.
- Tümü ekranında denemedeki kasanın yanında "Canlı" yerine "Deneme" yazar.
- Bunun dışında Türkçe ekranlar olduğu gibidir.

## 0.122.0 (26 Aralık 2026)

- Mağazada fiyatı girilmemiş ürün fiyatsız satılmaz: okutunca, arayınca ya da seçince kasa fiyatını sorar. Yazdığınız fiyat
  yalnız o satışta geçer; ürünün fiyatını yine Ürünler'den girersiniz.
- Fiyat değiştirme yetkisi olmayan kasiyerden yetkili PIN'i istenir. Yetkili yoksa Vazgeç'e basın: o ürün eklenmez, öbür
  ürünlerle satış sürer. Denetim kaydı fiyatı kimin yazdığını ve kimin onayladığını gösterir.
- Fiyat sorulurken okutmayı sürdürebilirsiniz: okutulanlar fiyat kutusuna yazılmaz, sırasını bekler ve pencere kapanınca satışa
  eklenir.
- Ürün aramasında fiyatı olmayan ürünün yanında 0 yerine "Fiyat girilmemiş" yazar.
- Kafelerde değişiklik yoktur.

## 0.121.0 (26 Aralık 2026)

- İngilizce seçiliyken mağazanın kasasında Türkçe söz kalmaz: ekranlar, bildirimler, sorular, hata iletileri, kopyalanan
  metinler ve tarihler İngilizcedir. Ürün adı, kişi adı ve yazdığınız neden ya da not yazıldığı gibi durur.
- Yönetim › Denetim kaydı İngilizce okunur ve aranır; eski kayıtlar da. Kaydın kendisi değişmez, tanınmayan eski bir satır
  yazıldığı gibi görünür.
- İndirilen dosyalar (Raporlar, Denetim kaydı, Stok, İşlem kodları) bütünüyle baktığınız ekranın dilindedir: satışın durumu, hazır
  nedenler ve dosyanın adı da. Mağazada sütunlar İngilizce Excel'de doğru açılır. Asil yönetim paneline yapıştırılan satış
  listesi aynı kalır.
- İngilizce mağaza ekranlarında menü, hesap ve garson yerine ürün, satış ve kasiyer yazar ("Refresh products", "Open sales").
- Yönetim › Ödeme türleri'nde kurulumla gelen türler İngilizce ekranda İngilizce adıyla listelenir ("Cash"); kayıttaki adı
  değişmez.
- Türkçe ekranlar, fişler ve gün sonu olduğu gibidir.

## 0.120.0 (25 Aralık 2026)

- Zebra etiket yazıcısında kâğıt bitince baskı bekler, nedeni ekranda yazar, ruloyu takınca kaldığı yerden sürer; etiket
  eksilmez. Son etiketlerde bitse de öyledir: iş kapanır, yazıcıda kalanları ekran izler.
- Yazıcıda bekleyen bir etiketin fiyatı değişirse yazıcıdaki etiketler hemen silinir, eski fiyatlısı çıkmaz. Fiyatı değişen
  ürün listelenir, öbürleri yeniden basılır; yazıcıdan silinip basılmayan etiketler, siz görene dek sonraki baskının
  kartında da yazar. Kaç etiketin çıktığı bilinmiyorsa ekran tahmin etmez, "en çok" diye söyler.
- Baskıyı durdurunca Zebra'dan en çok on etiket daha çıkar. Biten işin ardından yeni iş beklemeden başlar.
- Yazıcı ısınınca, çıkan etiketin alınmasını bekleyince ya da etiketlerin arasını bulamayınca ekran bunu ve ne yapacağınızı
  söyler.
- Deneme etiketi düzgün çıkmadıysa nasıl çıktığını seçersiniz (boş, harfler ve işaretler, kaymış ya da bölünmüş); ekran o
  sorunun çaresini yazar. Hizaladıktan sonra da kaymış çıkan Zebra için "Yazıcının kendi kaydırmasını yok say" ayarı geldi.

## 0.119.0 (25 Aralık 2026)

- Yönetim › Stok'a "Eksik stok belgelerini geri getir" geldi. Asil yönetim panelinde bu kasanın uyguladığı görünen
  ama kasada bulunmayan sayım, mal kabul, stok çıkışı ve depo transferlerini geri getirir; hiçbir satışı ya da belgeyi silmez.
  Önce hangi ürünün adedinin kaç olacağını görürsünüz, sonra yedek alınır ve patron kendi PIN'iyle onaylar.
- Hangi belgelerin geri geleceğini siz işaretlersiniz. Kasa her belgenin yerini, tarihini, ürünlerini ve bildiklerini yazar:
  aynı ürünleri yazan öbür belgeler, temiz başlangıçta bilerek silinen stok, yedekten sonra yapılıp bu kasada olmayan
  satışlar. Nelerin yeniden girildiğini kasa bilemez: önizleme, adedi değişen her ürünü "Şimdi kasada" ve "Sonra" diye yan
  yana gösterir, raftakiyle karşılaştırdığınızı işaretlemeden hiçbir belge geri gelmez.
- Kasa bir yedeğe dönünce kaybolan sayım ve stok belgeleri Yönetim › Stok'ta kırmızı uyarıyla yazar; deneme sürerken de.
- Denemeyi bitirirken ve deneme günü silerken, eski bir gün silme yüzünden adedi belirsiz kalan ürün, sayımda hiç bulunmamış
  olsa da rafta sayılacak ürünler arasında yazar (sayımın ayrıntısı kasada ya da panelde duruyorsa).

## 0.118.0 (25 Aralık 2026)

- Mağazanın denemesini AsilPOS Uzaktan'dan da bitirebilirsiniz: Uzaktan yönetim › Kasa › "Denemeyi bitir". Yalnız deneme
  satışları silinir; sayımlar, stok, ürünler ve müşteriler kalır. Kart yalnız panelin sahibinde ve denemesi süren mağazada görünür.
- Önce "Sayıları getir" ile neyin kaldığını, neyin silineceğini, adedi değişecek ürünleri ve kapanacak hesapları görürsünüz.
  Bitirmek için şubenin adını yazarsınız. Sayılar o arada değişirse ya da yedek alınamazsa hiçbir şey silinmez.
- Bütün patron hesapları örnek PIN ile duruyorsa deneme uzaktan bitmez; önce Ekip sekmesinden PIN'i değiştirirsiniz.
- Bitirme isteği 30 dakika geçerlidir. Kasa almadan önce karttaki "Geri al" ile vazgeçebilirsiniz. Kasanın bağlantısı o
  arada koparsa istek yolda kalır; kasa 30 dakika içinde bağlanırsa deneme biter, kart bunu da yazar. Kasa isteği aldıktan
  sonra bağlantı koparsa kart denemenin bitmiş olabileceğini söyler ve Geri al görünmez.
- Kasanın 30 dakika içinde almadığı istek sonradan uygulanmaz ve Geçmiş'te nedeniyle görünür. Sayı isteğinin süresi de budur.
- Deneme bitince silinen satış ve gün, kalan sayım ve yedeğin yeri bildirimde ve Kasa sekmesinde yazar. Sonuç siz sayfayı
  kapattıktan sonra gelse de Kasa sekmesinde bir hafta durur.
- AsilPOS Uzaktan'da üstteki deneme şeridinin "Denemeyi bitir" düğmesi sahibi bu karta götürür; öbür üyelerde düğme görünmez.

## 0.115.1 (25 Aralık 2026)

- Mağazada ekran açılırken okuttuğunuz barkodun ilk haneleri kaçtıysa kasa kalan haneleri aramaz: ses çıkarır ve yeniden
  okutmanızı ister. Satış, etiket ve iade ekranlarında geçerlidir.
- Dar telefonda geçmiş günün başlığı "WhatsApp için kopyala" düğmesinin altında kalmaz; kasa sayımında kart ve mobil para
  satırının sistem tutarı kutuyla çakışmaz.

## 0.115.0 (25 Aralık 2026)

- 300 dpi Zebra etiket yazıcıları da etiket basar; yazılar ve barkod daha keskin çıkar. Ekrandaki önizleme yazıcının
  çözünürlüğünde çizilir, çıkacak etiketin aynısıdır. 600 dpi yazıcılar ve Zebra dışındaki 300 dpi yazıcılar desteklenmez.
- Yazıcı çözünürlüğünü kendisi söylemezse deneme etiketinden sonra etiketin nasıl çıktığı sorulur: "Düzgün", "Çerçeve küçük
  kaldı", "Çerçeve taştı" ya da "Düzgün değil". Gerekirse etiket öbür çözünürlükte yeniden basılır. Çözünürlüğü
  bilinmeyen yazıcıya ürün etiketi, siz yanıtlayana kadar basılmaz.
- Yazıcı kartında bağlı Zebra'nın çözünürlüğü yazar.

## 0.113.0 (25 Aralık 2026)

- Etiket basarken iki etiketten birini seçersiniz: ürün etiketi (kasanın aldığı fiyat) ya da indirim etiketi (üstü çizili
  eski fiyat, indirim yüzdesi ve büyük yazıyla indirimli fiyat). Seçmeden önce ikisini de ekranda görürsünüz; listede birden
  çok indirimli ürün varsa her birininkini ayrıca değiştirebilirsiniz. İndirim etiketi yalnız indirimdeki ürüne basılır.
- Etiketteki indirim yüzdesi, Asil yönetim panelinden bastığınız A4 etiketlerdekiyle aynıdır.
- Uzun ürün adları etikette iki satıra yazılır. Etikete sığmayan bir bilgi varsa önizleme hangisi olduğunu söyler.
- Bas düğmesi uzun listede de hep ekranın altında durur. Toplu eklenen ürünler kasadaki kategori sırasıyla basılır.
- Baskı sürerken fiyatı değişen ürünün kaç etiketinin eski fiyatla gönderildiği yazar; o etiketleri kullanmayın.

## 0.112.0 (25 Aralık 2026)

- Mağazada "Denemeyi bitir" yalnız deneme satışlarını siler; sayımlar, mal kabuller, stok çıkışları, depo transferleri, ürünler
  ve müşteriler kalır. Pencere neyin kaldığını ve neyin silindiğini sayılarla gösterir; siz onaylamadan hiçbir şey silinmez.
- Eldeki adedi değişecek ürünleri bitirmeden önce listede görürsünüz ve dosya olarak indirirsiniz. Rafta sayılması gereken ürün
  varsa listenin başındadır.
- Şimdi bitirilemiyorsa pencere nedenini, neye basacağınızı ve neyi bekleyeceğinizi yazar.
- Stoğu da silip baştan saymak isteyen için en altta kapalı bir satır vardır: "Stoku da sil (temiz başlangıç)". "STOKU SİL"
  yazmadan ve PIN'inizi girmeden çalışmaz, gerçek satış günü varsa hiç görünmez.
- Sayım yapılmış mağazada deneme günü silinebilir: sayımlar kalır, kasa hangi ürünleri rafta bir kez saymanız gerektiğini söyler.

## 0.111.0 (25 Aralık 2026)

- Mağaza kasası, deneme bitince yalnız deneme satışlarını silip sayımları, mal kabulleri, stok çıkışlarını, depo
  transferlerini, ürünleri ve müşterileri bırakmaya hazır. Önce yedek alınır ve denetlenir; bir adım tutmazsa hiçbir şey
  silinmez. Bitirme penceresi sonraki sürümde gelir; o zamana kadar stok tutan mağazada "Denemeyi bitir" kapalı kalır.
- Yönetim › Stok'ta "Panelden belgeleri al" 30 saniye sonra kendiliğinden yeniden açılır; sayfayı yenilemek gerekmez.

## 0.110.0 (25 Aralık 2026)

- Etiket yazıcınız Zebra ise artık hemen hemen her modeli tanınır (203 dpi olanlar) ve USB'ye takınca bağlanır. Etiket
  basamayan bir modelse ekran nedenini yazar.
- Bazı küçük Zebra yazıcılar 56 mm'den geniş basamaz. Böyle bir yazıcıda 58 ve 60 mm'lik etiketin yazısı kesilmez, biraz
  dar çizilir; ekrandaki önizleme de aynısını gösterir.
- Yazıcıyı başka bir program kullanıyorsa ekran bunu ve ne yapacağınızı söyler. Yazıcı daha önce başka bir programla
  kullanıldıysa ilk etiketten önce bir kez kapatıp açın.
- Fişler Zebra etiket yazıcısına gitmez; fiş yazıcınız aynı kalır. Kafelerde bir şey değişmez.

## 0.109.0 (25 Aralık 2026)

- Mağaza kasası, deneme bitince sayımların ve stok belgelerinin gerçek stok olduğunu Asil yönetim paneline sırayla
  bildirmeye hazır. Bunu kullanan "Denemeyi bitir" henüz gelmedi; bugün ekranlar, stok ve panele giden istekler aynı kalır.

## 0.107.0 (24 Aralık 2026)

- Mağaza kasasında etiket basılır: satış ekranında İşlemler › Etiket bas ya da Yönetim › Etiket. Ürünü okutun, arayın,
  kategoriden ya da İndirimdekiler'den ekleyin, sayısını yazın, basın. Ekrandaki önizleme yazıcıdan çıkanın aynısıdır.
  Etikette her zaman kasanın o anda aldığı fiyat yazar; fiyatı bu arada değişen ürün basılmaz, size söylenir.
  Yazıcı kâğıt beklerken fiyat değişirse çıkan etiketler de sayısıyla söylenir; tek düğmeyle yeniden listeye girer.
  Durdurduğunuz baskının basılmayan etiketleri de tek düğmeyle listeye gelir.
- İndirimdeki ürünün etiketinde eski fiyat üstü çizili, yeni fiyat büyük basılır. Her listede bir kez sorulur, ürün ürün de
  değiştirilir. Eski fiyat Asil yönetim panelindeki liste fiyatıdır, elle yazılmaz.
- Etiket yazıcısını USB'ye takmanız yeter, kasa onu kendiliğinden bağlar (XP-420B, TSC TE200, Zebra ZD220 gibi). İlk seferde
  etiketin boyunu seçip Etiketi hizala'ya basın. Etiket biterse ruloyu takın, baskı kaldığı yerden sürer.
  Kapak açıksa ya da şerit bittiyse ekran bunu adıyla söyler.
- Etiket basmak için yeni yetki "Etiket basma": kasiyer ve müdürde açık gelir, Yönetim › Roller'den değişir. Yazıcının ayarı
  ayar yetkisi ister. Bu ekran yalnız etiket basımı açık mağazada görünür; kafelerde bir şey değişmez.

## 0.106.0 (24 Aralık 2026)

- Mağaza kasası uyguladığı her sayımın ayrıntısını da saklar; ekranlar ve stok adetleri aynı kalır.

## 0.105.1 (24 Aralık 2026)

- Stok tutan mağazada kasa, denemeyi bitirirken sayımları, mal kabulleri ve eldeki adetleri korur: deneme verisini stoğu
  bozmadan silen sürüm gelene kadar "Denemeyi bitir" hiçbir şey silmez; nedenini Ayarlar'daki kart ve
  pencere söyler. Kasaya sayım işlendiyse stoktan düşmüş satışı ya da iadesi olan deneme günü de silinmez; öbür deneme
  günleri silinebilir. Kafede ve stok tutmayan mağazada değişen bir şey yok.

## 0.105.0 (24 Aralık 2026)

- Mağazada sayıma, mal kabule ya da stok çıkışına okutulan ürün, kasadan yanıt gelmese de bir kez sayılır. Yanıtı gelmeyen
  okutma ekranda "Sayıldığı doğrulanmadı" diye durur ve kendiliğinden yeniden gönderilir; sayfa yenilense de kaybolmaz,
  aynı cihazda stok ekranı açık başka sekmede de görünür. Ürünü yeniden okutmayın. Aynı üründen iki adet
  okuttuysanız ikisi de sayılır.
- Sayılmayan okutma "Sayılmadı" diye nedeniyle görünür; "Yeniden gönder" ya da "Kaldır" ile siz karar verirsiniz. Belge bu
  arada kapandıysa Yönetim › Stok bunu belgenin numarasıyla söyler; panelin belgeye yazmadığı okutma da "Sayılmadı" diye kalır.
- Mağazada gün sonu sayımında kart ve M-Pesa satırının değişim ve iade notu telefonda satırın bütün enini kullanır;
  en dar telefonda o satırın "Sistem" tutarı kutunun altında kalmaz.
- Türkçe mağazada gün sonunun açık satışlar bölümü ve "Hepsini kapat" penceresi adisyon yerine satış der.
- Gel-al çağrı ekranından çıkınca ekran okuyucu, ekranı kullanan kişinin dilinde okumayı sürdürür.

## 0.104.1 (24 Aralık 2026)

- Mağaza kasasına etiket yazıcısı takılınca fişler fiş yazıcısından çıkmaya devam eder: etiket yazıcısı kendiliğinden fiş
  yazıcısı seçilmez, Yönetim › Ayarlar ve yedek › Fiş yazıcısı onu "etiket yazıcısı" diye gösterir. Windows'un varsayılan yazıcısı
  etiket yazıcısı kaldıysa ya da bilinmiyorsa aynı yer kasa penceresini kapatıp açmanızı söyler.
- Mağazada Yönetim › Stok'taki bölüm sayımının adı Kategori sayımı oldu.

## 0.104.0 (24 Aralık 2026)

- Mağazada önceki günün fişinden yapılan değişim ve iade gün sonunda kart ya da M-Pesa farkı göstermez: "Sistem" tutarı ve
  işlem sayısı bugün cihazdan geçendir, karta ya da M-Pesa'ya geri verilen düşülür; değişimle geçen ve geri verilen tutar
  satırın altında yazar. Bugünkü fişin bir ürünü değişince kart ödemesi bir işlem sayılır.
- Mağazada Yönetim › Personel'de yeni kişinin rolü Kasiyer gelir; listede görünen rol neyse o kaydedilir.
  AsilPOS Uzaktan'daki personel formu da mağazada böyledir, mağazada olmayan rolleri göstermez.
- Mağazada kasiyer rolünün adı "Kasiyer"dir. Yönetim › Ayarlar ve yedek'te adisyon yerine satış ve fiş, menü yerine
  ürünler yazar, M ve L boy alanları görünmez; yetkilerin adları ve fiş yazıcısının açıklaması da mağazanın sözüyledir.

## 0.103.0 (23 Aralık 2026)

- Mağazada Yönetim › Stok'un "Az kalan" listesi, Asil yönetim panelinde ürüne ya da mağazaya verdiğiniz eşiği kullanır. Eşiği
  0 olan ürün az kalan sayılmaz; eşiği olmayan ürünler ekrandaki sınırla süzülür.

## 0.102.0 (23 Aralık 2026)

- Mağazada değişim tek akışta: satışta İşlemler › Değişim'e basın, getirilen ürünün fişini bulup ürünü seçin, yeni ürünü okutun.
  Şerit iadeyi, yeni ürünü ve farkı gösterir; yalnız fark alınır ya da geri verilir. Bugünün fişi de seçilebilir.
- Mağazada değişimin tek fişi var: getirilen ve yeni ürünler, fark, ödeme ve iade kodu aynı kâğıtta. Siparişler › Kapanan'dan
  yeniden yazdırılır.
- Mağazada değişimi yarıda bırakırsanız hiçbir şey yazılmaz; "Satış"a basınca aynı satışa ve seçtiğiniz ürüne dönersiniz.
- Mağazada gün raporu ve gün sonu fişi o günkü değişim sayısını yazar. İşlem kodu listesinde önceki günün fişinden geçen ödeme
  "Değişimden" diye ayrılır; bugünün ekstresinde aranmaz.
- Mağazada değişimi bitirirken bağlantı koparsa girdikleriniz durur; yeniden bastığınızda değişim ikinci kez yazılmaz, para üstü
  ve fiş yine gelir. Değişim ya da iade daha önce başka ödemeyle yazıldıysa ekran nasıl yazıldığını söyler.
- Mağazada değişimi bitirirken fiş başka kasada değiştiyse getirilen ürünü yeniden seçersiniz; okuttuğunuz yeni ürünler kalır.
- Mağazada iptal edilen satışın değişim fişi iptali yazar ve iade kodu taşımaz.

## 0.101.0 (23 Aralık 2026)

- Mağazada yarım kalan satış kaybolmaz: başka ekrana geçip "Satış"a basınca aynı satışa dönersiniz. Öbür yarım satışlar
  "Bekleyen satışlar"da "Yarım kaldı" işaretiyle durur ve "Aç" ile açılır. Bekletilen satışı başka kasa geri çağırdıysa
  "Satış" yeni satış açar.
- Mağazada kasiyer değişince boş satış geride kalmaz; gün sonunda boş satışlar sayılmaz, doğrudan kasa sayımı açılır.
- Mağazada iade bitince "Değişim için yeni satış" düğmesi çıkar. Yeni satışın üstünde neyin geri verildiği yazar; yeni ürünü
  okutup tam fiyatını alırsınız. Yardım'da "Ürün değişimi nasıl yapılır?" sorusu var.
- Mağazada aynı gün iadesinde kart ya da M-Pesa iadesinin kodu yazılabilir ve iade fişi basılır.
- Mağazanın satış ekranında İşlemler › Ürünleri yenile: panelde az önce kaydedilen ürün ve fiyat hemen gelir.
- Mağazada kasada açılmış ürün, panelde aynı barkodla açılan ürüne kendiliğinden bağlanır; stoku ve geçmiş satışları kalır.
  Değişen fiyat menü değişikliklerinde yazar.
- Mağazada yazılan adet hemen sayılır; okutmanın hemen ardından basılan "Ödeme al" kaybolmaz. Satışa eklenemeyen ürün adıyla
  ve sesle söylenir.
- Mağazada gün sonu özeti M-Pesa'yı ve öbür ödemeleri de gösterir; rakamlar net satışı tamamlar.
- Mağazada veresiye satış kart cirosu sayılmaz. Veresiye kapalıysa Müşteriler ekranı nereden açılacağını söyler.
- Mağazada hazır indirim nedenine dokunmak yazdığınız indirimi değiştirmez.
- "Denemeyi bitir" penceresi mağazada stoğun da silineceğini söyler: açılış sayımını bu adımdan sonra yapın.
- Mağaza fişinde ürüne yapılan indirim bir kez yazılır: ürünün altında. Alttaki ara toplam ve indirim satırı yalnız satışın
  bütününe yapılan indirimi gösterir; ödenecek toplam ve KDV aynıdır.
- Mağazada kasa rakamlarını görmeyen kasiyerin yeniden yazdırdığı bugünün fişinde ödeme satırları da var.
- Mağazanın boş ürün listesi, ürünlerin gün açılınca geleceğini söyler; Yardım'daki terimler yalnız mağazada geçenlerdir.
- İngilizce ekranda müşteri kartının tarihleri, gün sonunun teslim satırı ve "Hepsini kapat"ta kapanmayan satışın nedeni de
  İngilizce.
- AsilPOS Uzaktan'da telefonda seçili şubenin adı yarım kalmaz.
- Kapanan siparişin penceresinde yazılar kenara yapışmaz.

## 0.100.0 (23 Aralık 2026)

- Yönetim'in kalan ekranları İngilizce kullanan kişiye ve İngilizce konuşulan mağazaya artık İngilizce: Genel bakış'taki
  Kurulum kartı (mağazada mağazanın sözcükleriyle), Site ve Asil paneli, Bağlantı bilgileri, Müşteri ekranı, Yazarkasa POS,
  Paket platformları, Masa planı, Seçenekler ve Mal girişi; bu ekranların gösterdiği hata, uyarı ve durum yazıları da.
  Genel bakış'ın ve patron panelinin dikkat isteyenler listesi de İngilizce okunur. Yazarkasanın kendi menüsündeki adlar
  cihazda göründüğü gibi kalır, Denetim kaydı'nın satırları yazıldığı gibi durur. Türkçe kullanan kişinin ekranında hiçbir
  şey değişmez.

## 0.99.0 (23 Aralık 2026)

- Ekranını İngilizce gören kişi AsilPOS Uzaktan'ın kalan ekranlarını da İngilizce görür: "Tümü" ve şubelerin ayar farkı,
  Merkez, İndir, yerel ikizler, servis modu, paket anahtarları ve asistan. Türkçe gören kişide hiçbir şey değişmez.
- Yardım İngilizce de okunur: sorular, yanıtlar ve terimler kişinin dilinde; arama da o dilde çalışır.
- Kasadaki ve Uzaktan'daki asistan, ekranını İngilizce gören kişiye İngilizce yanıt verir.
- Raporlar'dan, denetim kaydından, stoktan ve işlem listesinden indirilen CSV dosyalarının sütun başlıkları baktığınız
  ekranın dilindedir. Değerler, sayı biçimi ve sütunların sırası değişmez; Asil yönetim paneline giden liste Türkçe kalır.
- AsilPOS Uzaktan'ın ve asistanın hata iletileri de İngilizce görünür; Menü'deki fiyat nedenleri ve yerel ikizlerin notları da.
- Mağazada Yardım'ın yanıtları mağaza satışının düğmelerini anar; mağazada olmayan ikramın sorusu görünmez, site ve online
  sipariş anılmaz.

## 0.98.0 (23 Aralık 2026)

- Dili İngilizce olan kişi kafenin satış ekranlarını da İngilizce görür: masalar, sipariş ekranı ve sepet, seçenekler, hesap
  bölme, bahşiş, yemek kartı ve ödenmez, yazarkasa kutusu, bar ekranı, eğitim cihazı, rezervasyonlar, online ve paket
  siparişi şeritleri, gün sonundaki çalışanlar ve gün fotoğrafı. Bu ekranların hata iletileri de İngilizce gelir. Kurulumla
  gelen ödeme türü, neden ve boy adları ("Nakit", "Yanlış giriş", "Büyük") ekranda çevrilir; sizin yazdığınız adlar, fiş ve
  raporlar değişmez. Dil seçmeyen ve Türkçe kullanan kişide hiçbir ekran değişmez.
- Paket siparişinin ödemesi (kapıda mı online mı, ne ile), platformun hazır notları ("Kapıyı çalmayın", teslim kodu) ve
  kampanyası İngilizce kullanan kişiye İngilizce görünür; müşterinin notu yazıldığı gibi kalır. İptal, ikram ve indirim
  nedenine elle yazılan metin yazıldığı gibi kaydedilir.
- Müşterinin gördüğü çağrı ekranı ve müşteri ekranı şubenin dilindedir; kasadaki kişinin dili onları değiştirmez.
- Mağazada gün sonunun çalışanlar notunda yemek kartı, deneme gününü silme sorusunda kafe sözü geçmez.

## 0.97.0 (23 Aralık 2026)

- Mağazalarda ve siteye bağlı olmayan kasalarda müşteri ekranının yeni karşılaması: üstte ışıkla çizilen noktalı A, altında
  karşılama yazısı ve en büyük yazı olarak mağazanın adı. Tema, başlık, alt satır, teşekkür, duyurular, karekod, saat ve ekran
  görselleri yine değiştirilir; Yönetim › Müşteri ekranı'ndaki "AsilPOS karşılamasına dön" ilk hâline getirir, görselleri
  silmez. Ortadaki işaret "Karşılamada Asil Pos işareti" ile kapatılabilir.
- Müşteri ekranının sağ alt köşesinde her görünümde Asil Pos işareti, adı ve asilpos.com durur; kapatılmaz. Kafelerin müşteri
  ekranında yalnız bu imza ve ona ayrılan yer değişti: alçak ekranda uzun duyuru imzanın solunda alt satıra geçer, uzun masa
  adlı ("Masa Bahçe 12") teşekkür bir boy küçülür. Fişlere bir şey eklenmedi.
- İşletme adı girilmemiş mağazada ekranlarda, fişte ve mesajlarda artık kafenin adı değil şubenin adı yazar. Yönetim ›
  Ayarlar'da adın şubeden geldiği söylenir; kendi adınızı yazınca o geçer. Kurulum bağlantısı yeniden denenip
  başarısız olsa da ad kalır. Fişte aynı ad şube satırında yinelenmez, yalnız şubenin kodu yazar. Fiş üstüne
  yazdığınız satırlar adın altına basılır, ad iki kez yazılmaz; kasanın sesli asistanı da mağazanın adını söyler. Kafe
  kasalarının adı değişmez.
- Türkçe mağazada müşteri ekranının hazır teşekkürü "Bizi tercih ettiğiniz için teşekkürler" oldu.

## 0.96.0 (22 Aralık 2026)

- Mağazada aynı ürünün renkleri ve bedenleri kasanın kendi listelerinde de ayrı satırdır ("Deneme Tabak · Mavi"): Raporlar'da
  ürünler, iptal, ikram ve indirim, bunların CSV dosyaları, ara rapor ve gün sonunda en çok satanlar, patron paneli, kapanan
  siparişler ve AsilPOS Uzaktan'ın raporları. Adı (ya da kısa adı) ve rengi aynı iki ürün stok koduyla ayrılır; kapanan
  siparişler satırda yazan renk, beden ve stok koduyla da aranır. Toplamlar, adetler ve KDV değişmez. Eski dönemin
  raporu ürünün bugünkü rengiyle yazılır; daha önce kapanmış günlerin gün sonu ekranı kapandığı gibi kalır. Kafe kasalarında ve Türkçe mağazada hiçbir şey değişmez.

## 0.95.0 (22 Aralık 2026)

- Mağaza kasasında hediye fişi: satıştan sonra ödeme sonucundaki "Hediye fişi yazdır", eski fişte Siparişler › Kapanan'daki
  dökümden ya da satışın İşlemler'inden basılır. Kâğıtta mağazanın adı, tarih, fiş no, ürünler (renk ve bedeniyle) ve adet
  yazar; fiyat, toplam, ödeme, vergi ve müşteri yazmaz. Satış fişindeki iade kodunu taşır: ürünü hediye alan bu fişle iade
  başlatabilir. İade edilen ürünler fişte yer almaz; hepsi iade edilen satışa hediye fişi basılmaz. Fişin dili şubenin
  dilidir. Basınca satış, stok ve gün sonu değişmez, yalnız denetim kaydına yazılır. Kafelerde hiçbir şey değişmez.

## 0.94.0 (22 Aralık 2026)

- Herkes kasayı kendi dilinde kullanır: Araçlar'daki TR | EN seçimi hesabınıza kaydedilir ve giriş yaptığınız her cihazda
  geçer; ortak tablette sıradaki kişi kendi dilini görür. Yetkili kişi Yönetim › Personel'de "Ekran dili"nden de seçer.
  Dil seçmeyen kişi ekranı bugünkü gibi görür. Kafe satışı ve kafe yönetiminde bazı metinler şimdilik Türkçe kalır.
- Fişler, gün sonu ve müşteri ekranı kişinin dilinden etkilenmez, şubenin dilinde kalır.
- Giriş ekranındaki TR | EN artık yalnız giriş ekranını değiştirir. Dili seçilmemiş kişi bu düğmeyi kullanıp girince bir kez
  "Hesabınızda da bu dil kullanılsın mı?" diye sorulur. Cihazın dilini ayar yetkisi olan kişi Araçlar'dan değiştirir.
- Asil yönetim panelinde hesabının dilini seçen personelin dili kasaya da gelir; kasada yaptığı seçim öndedir.
- AsilPOS Uzaktan'da ekran dilinizi Uzaktan yönetim › Hesabım'dan seçersiniz; bütün cihazlarınızda geçer. Ekip, Roller,
  Erişim, Geçmiş, Hesabım ve Sürüm ekranları da İngilizce görünebilir.
- Açık ekranın bağlantısı kısa süre kesilince oturum kapanmaz. Yönetim › Personel'de yalnız adı, rengi ya da ekran dili
  değişen kişi çalışmayı sürdürür; oturumu rolü, yetkisi ya da PIN'i değişince kapanır.

## 0.93.0 (22 Aralık 2026)

- AsilPOS Uzaktan'da kişinin göreceği şubeler seçilir: Erişim'de kişi eklerken "Bütün şubeler" ya da "Seçili şubeler"
  sorulur, sonra kişinin satırındaki "Şubeler"den değişir. Sınırlanan kişi yalnız kendi şubelerini görür ve yönetir;
  listede, "Tümü" toplamında, raporlarda ve asistanda öteki şubeler yer almaz. Değişiklik hemen geçerli olur, kişi yeniden
  giriş yapmaz. Bugünkü kişiler siz değiştirene kadar bütün şubeleri görür.
- Sahiplikten çıkacak kişinin rolü ve göreceği şubeler önceden yazılır ("Sahiplikten çıkınca"); kişi sahipken etkisizdir.
- Telefon bildirimleri yalnız sahibin cihazına gider. Bildirimleri açık olan telefonda bu sürümden sonra AsilPOS Uzaktan'ı
  bir kez açın: bildirimler kendiliğinden sürer.

## 0.92.0 (22 Aralık 2026)

- İngilizce çalışan mağazada kasiyer ürünü İngilizce sözcükle arayınca Türkçe adlı ürünü de bulur: "towel" havluları,
  "blue mug" mavi kupaları, "duvet covers" nevresimleri getirir; ürünün İngilizce kategorisi de aranır. Bulunanlar "Benzer"
  başlığının altında durur, dokunarak eklenir. Ürünün adı ve rengi değişmez. Kafelerde ve Türkçe mağazada arama eskisi gibi.
- İngilizce ekranda kalan Türkçe yazılar düzeldi: altı kesik çizgili terimlerin açıklaması, kaydedilmemiş değişiklik sorusu,
  deneme fişinin bildirimleri ve çizilemeyen karekodun iletisi. Deneme modu kartında sayılar ekranın diliyle yazılır;
  Türkiye dışındaki mağazada silinecekler listesi rezervasyon, paket platformu ve yazarkasa fişi saymaz.

## 0.91.0 (22 Aralık 2026)

- Mağaza kasasında ürünün rengi ve bedeni satış fişinde, iki nüshada, iade ekranı ve fişinde, müşteri ekranında ve kapanan
  siparişlerde adın yanında yazar ("Deneme Tabak · Mavi"). Gün sonunda her renk ve beden Asil yönetim paneline ayrı satır
  gider; adı ve rengi aynı iki ürün stok koduyla ayrılır. Daha önce kapanmış günler değişmez. Kafe kasalarında ve Türkçe
  mağazada hiçbir şey değişmez.

## 0.90.0 (22 Aralık 2026)

- Mağaza kasasında sayım ve stok çıkışı da barkod okuyucuyla yapılır: Asil yönetim panelinde açık belgeler Yönetim › Stok'ta
  "Açık belgeler" altında türü, sayımın kapsamı ve iç depodaysa yeriyle görünür; "Okut" ile okutulanlar panelin aynı
  belgesine gider ve telefondan okutulanlarla toplanır. Sayarken beklenen adet ve stok görünmez. Belge panelde açılır ve
  tamamlanır. İnternet yokken okutulanlar kasada bekler, gelince bir kez gider.
- Okutma penceresinde önce adedi yazıp imleç adet kutusundayken de okutabilirsiniz: barkodun rakamları adede karışmaz.
  Kasa bilgisayarının ağı düştüğünde de okutulanlar hemen kasaya yazılır.
- Kasa bilgisayarının ağı tamamen kopsa da (kablo, Wi-Fi) satış ve öbür ekranlar beklemeden çalışır. Önceden tarayıcı ağ
  gelene kadar istekleri bekletebiliyordu.

## 0.89.0 (22 Aralık 2026)

- Mağaza kasası iç depoları tanıyor: Asil yönetim panelinde açılan depolar Yönetim › Stok'ta "Yer" seçimiyle ayrı ayrı
  görünür (Tümü, Mağaza, depolar). Panelde tamamlanan depo transferi stoğa kendiliğinden işlenir: adet bir yerden
  düşer, öbürüne eklenir, ürünün toplamı değişmez. Mal kabul, stok çıkışı ve sayım seçilen yere işlenir; sayım yalnız
  o yeri sayar. Satışlar her zaman Mağaza'dan düşer. Kafe kasalarında hiçbir şey değişmez.

## 0.88.0 (22 Aralık 2026)

- AsilPOS Uzaktan'da her şube kendi anahtarıyla çalışabilir: şube anahtarı yalnız o şubenin kasasını açar. Kasa ortak
  anahtar olmadan, yalnız şube anahtarıyla da Uzaktan'ı, bulut yedeğini ve bildirimleri kullanır. Bulut yedeği gidemiyorsa
  nedeni Yönetim'de yazar; anahtar kalmadıysa "Durdu" görünür. Kafelerde bugünkü çalışma değişmez.
- AsilPOS Uzaktan › Merkez'de her kasanın hangi şubeye bağlı olduğu görünür; kasa şubesine bağlanamadıysa ya da yanlış
  şubeye bağlıysa sahip oradan seçer. Ortak anahtar değişince telefondan girilen paket servisi anahtarları yeniden
  yazılmadan çalışmayı sürdürür.
- Mağazada gün sonu: yazarkasası olmayan şubede yazarkasa fişinin fotoğrafı istenmez; "WhatsApp için kopyala" metni
  İngilizce şubede İngilizcedir ve ödemeleri kendi adıyla yazar (M-Pesa, Card); devredecek nakdin uyarıları da İngilizce.
- Sitesi olmayan kasada müşteri ekranı, giriş ekranı ve sol menü L'Affogato logosu yerine işletmenin adını ya da AsilPOS
  işaretini gösterir; müşteri ekranındaki kafe sloganı mağazada kalkar.

## 0.87.0 (22 Aralık 2026)

- Yönetim › Ayarlar ve yedek'e iki fiş ayarı geldi: "Fişte KDV dökümü" kapatılınca müşteriye verilen satış ve iade fişinde
  KDV satırları basılmaz (gün sonu ve raporlarda kalır). Yazıcı fişin sağ kenarını kesiyorsa
  "Fişin sağ boşluğu"nu artırın: fiş sağdan daralır, yazı küçülmez; deneme fişi yazdırıp hemen bakabilirsiniz.
- Fişi İngilizce olan mağazalarda bu ayarlar bir kez hazır gelir: KDV dökümü yok, ödemeden sonra yalnız müşteri nüshası
  çıkar ve sağda 4 mm boşluk kalır; dilediğiniz gibi değiştirebilirsiniz. Kafelerin ve Türkçe mağazaların fişi aynı.
- İngilizce iade fişinde uzun kişi adları satır başlığını bölmez, alt satıra kayar.
- Siparişler › Kapanan'da çok uzun müşteri adı artık kartın dışına taşmaz.

## 0.86.0 (22 Aralık 2026)

- Müşteriler'de açık hesap tahsilatından sonra "Tahsilat alındı" bildirimi ve "Fiş yazdır" düğmesi çıkar: müşteriye
  alınan tutarı, ödeme türünü ve kalan bakiyesini gösteren bir fiş verilebilir (fiş kendiliğinden basılmaz). Müşterinin
  hesap hareketleri kartındaki "Yazdır" ile hareketler ve bakiye kâğıda dökülür.

## 0.85.0 (22 Aralık 2026)

- Müşteriler ekranında iki sekme var: Tümü ve Borcu olanlar. Borcu olanlar en çok borçludan başlayarak sıralanır;
  üstte borçlu müşteri sayısı ve "Toplam açık hesap" yazar. Toplamı yalnız kasanın rakamlarını görme yetkisi olan kişi
  görür; kasiyer müşterileri ve bakiyelerini bugünkü gibi görür. Arama iki sekmede de ad ya da telefonla çalışır.

## 0.84.0 (21 Aralık 2026)

- Mağaza kasasının Stok ekranında biten, eksiye düşen ve az kalan ürünler tek dokunuşla süzülür; az kalan sınırını siz
  seçersiniz (bu cihazda hatırlanır). Ekrandaki liste maliyet ya da fiyat içermeden CSV olarak indirilebilir.

## 0.83.0 (21 Aralık 2026)

- Siparişler › Kapanan'da rapor yetkisi olan kişi artık yalnız tek günü değil, son 7 günü, son 30 günü ya da seçtiği bir
  günü arayabilir; aralıkta her kartın başında adisyonun günü yazar. Personelin görünümü aynı (yalnız bugün).
- Kapanan adisyonlarda tutarla da arayabilirsiniz: "450" ya da "450,00" yazınca toplamı 450 olan adisyonlar da gelir
  (450 numaralı adisyon da bulunmaya devam eder).

## 0.82.0 (21 Aralık 2026)

- Yönetim › Denetim kaydı'nda artık gün ya da tarih aralığı seçebilirsiniz (Bugün, Dün, Bu hafta, Geçen hafta, Bu ay,
  Geçen ay, Tarih seç). Açılışta görünüm eskisi gibi son kayıtlar; altta "Daha eski kayıtlar" düğmesiyle geriye doğru
  devam edilir.
- "CSV indir" seçili dönemin ve önem sekmesinin bütün kayıtlarını Excel'de açılan bir dosya olarak indirir (en çok 92
  gün; "Son kayıtlar"dayken dosya son 92 günle sınırlıdır ve ekran bunu söyler). Maliyeti görmeyen kullanıcı dosyada da
  göremeyeceği bilgiyi görmez. İngilizce mağazada ekran ve dosyanın sütun adları İngilizcedir.

## 0.81.0 (21 Aralık 2026)

- AsilPOS Uzaktan'da İngilizce bir mağaza şubesi seçiliyken uzaktan yönetimin menü ve kasa ekranları, pencereleri,
  açılış yazıları ve sayfa başlığı da mağazanın dilinde görünür. Ekip, Roller ve sürüm kartı bilerek Türkçe kalır;
  bunların duyuruları da Türkçe. Türkiye şubelerinin ekranı değişmedi.
- Başka para birimli mağazada Menü listesindeki panel fiyatı cümleleri ve Geçmiş'teki "Önceki fiyata dön" ipucu artık
  şubenin parasıyla yazılır (önce ₺ görünüyordu). Türkiye kasalarında yazım aynı.

## 0.80.0 (20 Aralık 2026)

- AsilPOS Uzaktan'da İngilizce bir mağaza şubesi (Kenya mağazası gibi) seçilince patron paneli, raporlar ve ürün
  ekranları o şubenin dilinde açılır. "Tümü" ve Türkiye şubeleri Türkçe kalır; kasaların kendi ekranı değişmedi.
- Başka para birimli şubenin kasasında Entegrasyon ekranındaki "eşleşmeyen ürünler" satırı artık orada bulunmayan
  bağlama adımını önermiyor; satır sakin bir bilgi olarak görünür, gün yine sayılır. Türkiye kasalarında satır aynı.

## 0.79.0 (20 Aralık 2026)

- Mağaza kasası stok çıkışının yeni "Numune" nedenini tanır: Asil yönetim panelinde numune olarak verilen ürünün
  çıkışı kasada stoktan düşer. Bu sürümden eski kasaya panel numune çıkışı göndermez, kasa güncellenince kendiliğinden
  alır. Öbür çıkış nedenleri, sayım ve mal kabul değişmedi; kafede hiçbir şey değişmedi.

## 0.78.3 (20 Aralık 2026)

- Mağazada aynı gün iptal edilen açık hesap tahsilatı Asil yönetim paneline ayrı işaretle gider; panel onu ödeme
  iptallerine karıştırmaz, gün kartında ve gün sonu e-postasında "Tahsilat iptalleri" olarak ayrı yazar. Kafe kasası ve
  satış ödemesi iptalleri değişmedi.

## 0.78.2 (19 Aralık 2026)

- İngilizce mağazada Denetim kaydı, Ağ ve uzaktan erişim (Telefon bildirimleri kartıyla), Hata kaydı, Bağlantı
  bilgileri, komut paleti (Ctrl+K), Tükenen ürünler penceresi ve kasayı şubesine bağlama adımları İngilizce. Sürüme dönüş denetimleri, güncelleme durumu ve hataları, kasa
  bilgisayarı ayarlarının uygulanamama nedenleri ve ilk personelin atlanma nedeni de ekranın dilinde. Telefonda ürün
  ararken sonucun renk, ebat, kod ve barkod satırı artık kesilmez, sığmazsa alt satıra iner. Türkçe kasalar değişmedi.

## 0.78.1 (19 Aralık 2026)

- İngilizce mağazada Raporlar (bütün sekmeleri), Genel bakış ve Patron ekranı İngilizce. Tarihler ve sayılar da ekranın
  dilinde ("18 Dec", "12.5%"); tutarlar şubenin para birimiyle eskisi gibi. Rapor rakamları, CSV dosyaları ve Türkçe
  kasalar değişmedi.

## 0.78.0 (19 Aralık 2026)

- Mağazanın satış ekranında ürün ararken her ürünün yanında eldeki stok adedi görünür; müşteri "var mı?" diye sorduğunda
  kasiyer hemen söyler. Yönetim › Ayarlar'daki "Ürün bul'da stok adedini göster" ile kapatılabilir (varsayılan açık).
  Asil yönetim panelinde bir sayım açıkken adetler gizlenir, sayan kişi beklenen adedi görmez. Kafede hiçbir şey değişmedi.

## 0.77.2 (19 Aralık 2026)

- İngilizce mağazada Türkçe kalan ekranlar İngilizce: Müşteriler (liste, müşteri kartı, hesap hareketleri, yeni müşteri,
  açık hesap tahsilatı ve adres pencereleri), lisans uyarısı, "Denemeyi bitir" penceresi, sürüm seçme listesi ve onayları,
  kasa bilgisayarı modu kartı ve tarayıcı demosunun açılamadı ekranı. Hesap hareketindeki "#12 adisyon" gibi açıklamalar
  İngilizcede "Sale #12" olarak görünür. Türkçe kasalarda hiçbir şey değişmedi.

## 0.77.1 (19 Aralık 2026)

- Kasada günün tek şirket kartı harcaması silinirse Asil yönetim paneli de onu Aylık harcamalar'dan kaldırır; önceden
  panelde eski kayıt kalıyordu. Kart harcaması olmayan günler ve öbür gönderimler değişmedi.

## 0.77.0 (19 Aralık 2026)

- Mağaza kasasında yanlış girilen açık hesap tahsilatı aynı gün iptal edilir: Müşteriler'de tahsilatın satırındaki
  "İptal et" nedeni sorar ve yetkili onayı ister. Müşterinin bakiyesi, kasada beklenen nakit ve gün sonu tahsilat hiç
  alınmamış gibi olur; iptal denetim kaydında ve gün sonunda ayrı satırda görünür, tahsilatın M-Pesa kodu yeniden
  kullanılabilir. İptal edilen tahsilat aynı tutarla yeniden alınırken pencere hata verip takılı kalmaz. Kafe kasaları
  değişmedi.

## 0.76.2 (19 Aralık 2026)

- İngilizce şubede gün sonu (Z) fişi ve teslim fişi bankaya yatırılan parayı ekrandaki gibi "Bank" yazar; alıcısı
  yazılmamış eski teslim de "Not specified" olarak basılır. Türkçe fişler aynı kaldı.

## 0.76.1 (19 Aralık 2026)

- Siteye bağlı olmayan şubenin kasası (mağaza, yurt dışındaki şube) açılış ekranında, sekme ve pencere simgesinde ve ana
  ekrana eklenen uygulamada AsilPOS işaretini gösterir; işletmenin markası görünmez. Siteye bağlı kafe kasaları aynı
  kaldı.

## 0.76.0 (19 Aralık 2026)

- Tarayıcı demosunda mağaza çeşidi: demo şeridinden "Mağaza (Kenya)" seçilince kasa İngilizce, şilinle çalışan örnek bir
  ev ve yaşam mağazası olarak açılır; ürün okutup satış, iade ve gün sonu denenebilir. Kafe demosu ve verisi olduğu gibi
  kalır, şeritten geri dönülür. Demonun şeridi ve rol seçimi mağazada İngilizce.

## 0.75.6 (19 Aralık 2026)

- Yönetim › Ayarlar ve yedek ekranı İngilizce şubede İngilizce: işletme ve fiş, kasa ve gün, gün sonu ve Z, şube
  kimliği, uyarılar, nedenler ve yedek bölümleri, fiş yazıcısı, bulut yedeği, sürüm ve güncelleme ile deneme modu
  kartları, kaydetme şeridi ve bildirimler. Kaydedilen ayarlar dile göre değişmez; Türkçe kasada ekran aynı kaldı.

## 0.75.5 (19 Aralık 2026)

- Mağaza kasası: stok açılmadan önce kasanın saati ileriyken satılmış malın ödemesi düzeltilince ya da satış yeniden
  açılıp kapanınca mal ikinci kez stoktan düşmez. Satış ekranının ürün araması Türkçe ve İngilizce karşılıkla
  ("strawberry" ile çilekli ürün, "bal" ile honey) ve tek harf hatasıyla da bulur; bugünkü sonuçlar aynı sırada önde
  kalır. Kafe kasası değişmedi.

## 0.75.4 (19 Aralık 2026)

- Yönetim › Ödeme türleri ekranı İngilizce şubede İngilizce: liste, tür ve rapor alanı adları, ödeme türünün çekmecesi
  ve bildirimler; M-Pesa ve kartın işlem kodu ayarı "Required" olarak görünür. Türkçe kasada ekran ve kaydedilen ödeme
  türü bilgisi değişmedi.

## 0.75.3 (19 Aralık 2026)

- Yönetim › Personel ve Roller ve yetkiler ekranları İngilizce şubede İngilizce: kişi listesi, kişinin çekmecesi, yetki
  adları ve grupları, rol adları, rol matrisi ve bildirimler. Türkçe kasada ekranlar, yetki adları ve kaydedilen bilgi
  değişmedi.

## 0.75.2 (19 Aralık 2026)

- Yönetim › Ürünler ekranı İngilizce şubede İngilizce: liste, süzgeçler, ürün sayısı, ürün çekmecesi, düğmeler ve kayıt
  bildirimleri; yönetim menüsündeki bölüm adları da. Türkçe kasada ekran ve kaydedilen ürün bilgisi değişmedi.

## 0.75.1 (18 Aralık 2026)

- Mağazada önceki günlerin satışına yapılan iadeler patron panelinde, AsilPOS Uzaktan'da ve Uzaktan'ın son gün sonu
  kartında ayrı satırda görünür: belge sayısı ve toplamı, gün sonu raporundakiyle aynı (ciroya dahil değil). Büyük ürün
  listesi olan mağazanın AsilPOS Uzaktan'daki kaydı sıkıştırılarak saklanır; ekranlar aynı veriyi gösterir. İadesi
  olmayan gün ve kafeler değişmedi.

## 0.75.0 (18 Aralık 2026)

- Kenya mağazasına AsilPOS Uzaktan'dan %16'lı, sıfır oranlı ve muaf ürün eklenebilir: ürün formunda KDV, kasanın vergi
  kodlarıyla seçilir (ör. "%16 · B", "Muaf · A") ve düzenlemede kod da değişebilir. Kasa gelen ürünü kendi vergi
  kodlarıyla yeniden denetler; güncel olmayan kasaya kodlu ürün gönderilmez, panel kasanın güncellenmesi gerektiğini
  söyler. Kodsuz gelen %0'lı ürün (sıfır oranlı mı muaf mı belli değil) yazılmaz; Uzaktan ve kasa hangi vergi kodu
  olduğunu sorar, muaf ürün sessizce sıfır oranlı olmaz. Türkiye şubelerinin ürün formu ve kasaya giden işlemleri
  değişmedi.

## 0.74.1 (18 Aralık 2026)

- AsilPOS Uzaktan'da başka para birimiyle çalışan şubenin raporları kendi biçiminde: Ciro'nun KDV dökümünde aynı
  orandaki vergi kodları (sıfır oranlı ve muaf) ayrı satırda görünür, raporların CSV'si şubenin biçiminde (virgül ayraç,
  noktalı ondalık) iner, Kasa Asistanı o şubenin tutarlarını kendi parasıyla okur. Türkiye şubelerinin raporları ve
  CSV'leri değişmedi.

## 0.74.0 (18 Aralık 2026)

- Mağaza fişinin altında okutulabilir iade kodu basılır. İade ekranında bu kod okutulunca satış tek adımda açılır; satış
  ekranında okutulursa iade yetkisi olan kasiyere "İadeye git" çıkar. Bozuk okunan ya da başka şubenin fişi açık bir
  iletiyle reddedilir. Kafe fişi ve Türkiye mağaza fişi değişmedi.

## 0.73.0 (18 Aralık 2026)

- Mağaza kasası stok özetini Asil yönetim paneline gönderir: gün kapanınca, panelden gelen belge stoğa işlenince ve
  deneme bitince ürünlerin kalan adetleri panele gider. İnternet yokken özet kasada bekler, gelince bir kez gider;
  deneme modundaki özet panelde gerçek stok sayılmaz.

## 0.72.1 (18 Aralık 2026)

- Kafede adisyonun İşlemler › Müşteri ekranı'ndan açılan yansıtma artık o adisyonda hemen başlar. Ekran
  değiştirildiğinde ya da yansıtma kapatıldığında da adisyonu yeniden açmak gerekmez.

## 0.72.0 (18 Aralık 2026)

- Mağazada panelde açılan mal kabule kasadan okuyucuyla ürün okutulur: Yönetim › Stok'ta açık mal kabulün "Okut"
  penceresinde okutulan ürünler ve adetleri Asil yönetim panelindeki aynı belgeye eklenir, telefondan okutulanlarla
  toplanır. İnternet yokken okutmalar kasada bekler, gelince bir kez gider; yanlış okutma "Geri al" ile düzelir. Deneme
  modunda okutma kapalıdır.

## 0.71.1 (18 Aralık 2026)

- Mağazada satışın üstünde açılan yetkili onayında okutulan barkod artık PIN kutusuna düşmez, hızlı yazılan PIN de onaya
  gider. Adet azaltmanın kayda geçen nedeni şubenin dilinde yazılır.

## 0.71.0 (18 Aralık 2026)

- Mağazada müşteri ekranı şubenin dilinde açılır: kasiyer kendi ekranını başka dile çevirse de müşteri şubenin dilini
  görür. Satış ekranının İşlemler menüsünden müşteri ekranı açılıp kapatılır, ikinci kasa "Kasa 2"yi seçer.

## 0.70.0 (18 Aralık 2026)

- Mağaza kasasında satırdaki ürünün öbür renk ve ebatları satırın penceresinden açılır; her biri fiyatı ve stok koduyla
  listelenir, seçilen ürün satışa eklenir.

## 0.69.0 (17 Aralık 2026)

- Mağaza kasasında satışa müşteri seçilir; müşterinin adı satış ekranında ve fişte yazar.

## 0.68.12 (17 Aralık 2026)

- Mağazada Siparişler ekranı, kapanan satışın dökümü, kalem iadesi ve satış iptali şubenin dilinde. İade ekranında
  bugünün fişi aranınca "bulunamadı" yerine Siparişler'e götüren ayrı bir listede gelir; kör kasada bu listede ödemeler
  görünmez.

## 0.68.11 (17 Aralık 2026)

- İngilizce kullanan mağazada gün sonu özeti ve Z raporu ekranı İngilizce; banka teslimi "Bank" görünür. Mağazada kafeye
  özgü "yazarkasadan geçmeyen" ve "hazırlandıktan sonra iptal" satırları çıkmaz.

## 0.68.10 (17 Aralık 2026)

- Kasa İngilizceyken gün sonu baştan sona İngilizce açılır: açık satışlar, kasa sayımı, devredilecek nakit ve günün
  kapanışı. Sayılan tutar şilinde doğru yazılır (5,000), bankaya teslim "Bank" görünür.

## 0.68.9 (17 Aralık 2026)

- Patron panelinde gün gece yarısından sonra (ya da akşam son saatte) açıkken saatlik grafikteki "bu saat" etiketi
  telefonda ekranın dışına taşmaz, sayfa yana kaymaz.

## 0.68.8 (17 Aralık 2026)

- İngilizce şubede Kasa ekranının günü açma, harcama, teslim ve kasaya giriş, açılış nakdini düzeltme ve kasayı devretme
  bölümleri artık İngilizce; tarihler de şubenin dilinde. Önerilen açılış tutarı "Bu tutarı yaz" ile şubenin parasıyla
  doğru yazılır.

## 0.68.7 (17 Aralık 2026)

- Mağazanın gün sonu, ara rapor, teslim ve deneme fişi şubenin dilinde basılır; İngilizce mağaza fişinde kafeye özgü
  satırlar yok. Eğitim (deneme) gününün fişlerinde, satış ekranından ya da banka gün sonuyla yeniden basılanlar dahil,
  "resmi fiş değildir" damgası çıkar; gerçek günün fişinde hiç çıkmaz.

## 0.68.6 (17 Aralık 2026)

- Mağaza kasasında reddedilen satış, ödeme, iade ve kasa işlemlerinin nedeni şubenin dilinde görünür (tam şilin kuralı,
  indirim sınırı, onaylayanın sınırı, fazla ya da eksik ödeme, gün açma ve kapama nedenleri); Türkçe kasada iletiler
  aynı kaldı.

## 0.68.5 (17 Aralık 2026)

- Mağaza kasasında ödeme penceresi artık şubenin dilinde açılıyor; nakit, kart ve M-Pesa ödemesi, para üstü, alınan
  ödemeler ve ödeme iptali İngilizce. Kafe kasalarında hiçbir şey değişmedi.

## 0.68.4 (17 Aralık 2026)

- İngilizce seçili kasada yetkili onayı, indirim penceresi ve iptal ya da yeniden açma nedeni pencereleri artık
  İngilizce açılıyor; yalnız patronun onaylayabildiği işlemde pencere sahibin PIN'ini ister. Ortak düğmeler (Kapat,
  Vazgeç ve benzerleri) ve kapanış saati hatırlatması da İngilizce. Türkçe kasada hiçbir şey değişmedi.

## 0.68.3 (17 Aralık 2026)

- AsilPOS Uzaktan'da Menü ekranı telefonda artık yana kaymaz: ürünün fiyatı ve düğmeleri sığmayınca alt satıra iner,
  Satışta anahtarına kaydırmadan ulaşılır. Erişim ekranında da en dar telefonlarda rol seçimi ekrandan taşmaz.

## 0.68.2 (17 Aralık 2026)

- AsilPOS Uzaktan'da mağaza seçiliyken menünün fiyat penceresi ve ürün formları şubenin parasıyla çalışıyor: "5,000"
  yazınca beş bin şilin gidiyor. Kasa sekmesinde ve ödeme dağılımında kafeye özel kartlar artık görünmüyor; büyük boy
  uyarısında ürünün satış adı ülkenin kuralına göre büyük harfle yazılıyor.

## 0.68.1 (17 Aralık 2026)

- Mağaza kasasında bağlantı anlık koptuğunda okutulan ya da azaltılan ürünün adedi artık iki kez değişmez: kasa aynı
  işlemi kendiliğinden yeniden dener, yanıt gelene dek ödeme düğmesi bekler.

## 0.68.0 (16 Aralık 2026)

- Dil seçilmemiş kasa artık şubenin dilinde açılır: İngilizce şubede giriş ekranı, açılış ekranı ve sunucuya
  ulaşılamadığında çıkan uyarı da İngilizce görünür. Cihazda seçilen dil her zaman önceliklidir. İnternet rozeti,
  güncelleme penceresi ve kabuğun şeritleri de İngilizceye çevrildi. Dili Türkçe olan şubelerde (bugünkü Türkiye
  kasaları) hiçbir şey değişmedi.

## 0.67.2 (16 Aralık 2026)

- Mağaza kasasında kasada gizlenmiş ürün artık hiçbir yoldan satışa eklenemiyor. Bekletilen satışa da geri çağrılmadan
  ürün eklenemiyor, ödeme alınamıyor ve satış yazarkasaya gönderilemiyor; önce satışa devam edilir. Kafelerde hiçbir şey
  değişmedi.

## 0.67.1 (16 Aralık 2026)

- Mağaza kasası, Asil yönetim panelinden gelen ürünleri stok sayımında kendi kimliğiyle buluyor; sayılmayan ürünler
  artık panele bildiriliyor. Gün sonunda bu ürünlerin satış satırları da kimlikleriyle gidiyor. Çok iade yapılan bir
  günün gün sonu artık panel tarafından reddedilmiyor. Kafe kasalarında hiçbir şey değişmedi.

## 0.67.0 (16 Aralık 2026)

- AsilPOS Uzaktan'da tek bir şube seçildiğinde ekran o şubenin para birimiyle açılır. Kenya mağazası seçiliyken tutarlar
  şilinle görünür ve fiyat kutusuna yazılan tutar şilin olarak gider. Mağazada masa, bar ve kafeye özel raporlar
  görünmez. Kasa güncellemesi gerekmez. Tüm şubelerin toplamı ve Türkiye şubelerinin ekranları değişmez.

## 0.66.1 (15 Aralık 2026)

- Mağaza kasasında saat geri alınınca yapılan satış da stoktan düşer.

## 0.66.0 (15 Aralık 2026)

- Mağaza kasasında kasiyer yanlış okuttuğu ürünü ilk 2 dakika içinde yetkili PIN'i olmadan silebilir ya da adedini
  azaltabilir. Süre ürünün ilk okutulmasından işler; aynı ürünü yeniden okutmak süreyi uzatmaz. Silerken neden yine
  sorulur, adedi azaltırken sorulmaz; ikisi de kimin yaptığıyla denetim kaydına geçer. Süre geçince, başka kasiyerin
  okuttuğu üründe, fiş yazdırıldıktan ya da ödeme alındıktan sonra yetkili onayı bugünkü gibi istenir; bütün satışı iptal
  etmek her zaman yetkili ister. Kafe kasalarında hiçbir şey değişmedi.

## 0.65.1 (15 Aralık 2026)

- Mağaza kasasında giriş ve kilit ekranında okutulan barkod artık PIN denemesi sayılmıyor: rakamlar PIN kutusuna
  düşmüyor, giriş denemesi gitmiyor, "Önce giriş yapın, sonra ürünü yeniden okutun" uyarısı çıkıyor. Yetkili onayı
  penceresinde okutulan barkod da onay PIN'i olarak gitmiyor, "önce açık pencereyi kapatın" uyarısı çıkıyor. Elle
  girilen PIN eskisi gibi çalışır; kafe kasalarında değişiklik yok.

## 0.65.0 (15 Aralık 2026)

- AsilPOS Uzaktan'da "Tümü" yalnız Türk lirasıyla çalışan şubeleri toplar. Başka para birimiyle çalışan şube (yurt
  dışındaki mağaza) kendi satırında kendi para birimiyle görünür ve toplama girmediği yazılır. O şubenin yeni güne önce
  geçmesi öteki şubeleri toplamdan düşürmez. Şubelerin ayar farkı o şubeyi kafelerle karşılaştırmaz; asistanın şube
  karşılaştırması da aynı kuralla çalışır. Kasa güncellemesi gerekmez. Bütün şubeleri Türk lirasıyla çalışan işletmede
  hiçbir şey değişmedi.

## 0.64.0 (15 Aralık 2026)

- Mağaza kasasında Asil yönetim panelinden gelen ürünlerin barkodu, stok kodu, grup kodu, renk ve ebat gibi nitelikleri,
  satış birimi ve liste fiyatı artık kasaya iner; okutulan ürün bulunur. Bu bilgiler Asil yönetim panelinde değişir;
  kasada Yönetim › Ürünler'de "Mağaza bilgileri" altında yalnız görünür. Panelden gelen barkod kasada başka bir üründe
  varsa kasadaki ürün kodunu korur, panelin ürünü kodsuz gelir ve uyarı çıkar. Kafe kasalarında hiçbir şey değişmedi.

## 0.63.0 (15 Aralık 2026)

- Dili İngilizce olan şubede satış fişi, müşteri nüshası ve işyeri nüshası baştan sona İngilizce basılır: fişin adı, fiş
  no, tarih, kasiyer, ara toplam, indirim, toplam, kalan, vergi dökümü ve alt yazı. Alt yazı fişin vergi faturası
  olmadığını açıkça söyler. Mağaza fişinde masa, garson ve kişi sayısı yer almaz; fiş no ve ödemeyi alan kasiyer
  yazılır, nakitte verilen tutar ve para üstü de görünür. Henüz ödenmemiş satışın çıktısında kalan tutar yazar; yeniden
  yazdırılan fişte satışın kendi tarihi durur.
- Aynı şubelerin iade fişinde şube satırı da İngilizce, tarih şubenin biçimiyle (15/12/2026, 18:30) yazılır. Gün sonu,
  ara rapor, banka gün sonu, teslim ve deneme fişinde şube satırı (gün sonu ve ara raporda vergi dökümünün başlığı da)
  İngilizce; bu fişlerin öteki yazıları şimdilik Türkçe. Dili Türkçe olan şubelerde (bugünkü Türkiye kasaları) hiçbir
  fiş değişmedi.

## 0.62.0 (15 Aralık 2026)

- Mağaza kasasında satış bekletilir ve geri çağrılır: İşlemler › Beklet (isterseniz "mavi montlu" gibi kısa bir ad
  verin), kasa hemen yeni satışa geçer. Başlıktaki "Bekleyen satışlar" mağazanın bütün kasalarında aynı listeyi gösterir;
  "Geri çağır" deyince ekrandaki satış doluysa o da kendiliğinden bekler. Aynı satışı iki kasa birden alamaz: geç kalan
  kasada satış "Bu satış başka kasada sürüyor" notuyla salt okunur kalır, okutulan ürün öbür kasanın satışına girmez,
  "Yeni satış" ile sıradaki müşteriye geçilir. Geri çağırırken bağlantı koparsa kasa bir kez kendiliğinden yeniden dener;
  olmazsa satış listede kalır ve yeniden "Geri çağır" aynı satışa götürür, satış iki kez işlenmez. Ödemesi alınmış satış
  bekletilmez. Bekleyen satış açık satıştır: gün sonundan önce geri çağrılıp bitirilir ya da iptal edilir. Kafe
  kasalarında hiçbir şey değişmedi.
- Dikey tutulan tablette satış satırında ürün adı artık adet düğmelerinin yanında ezilmez: liste dar kalınca ad
  telefondaki gibi kendi satırına iner.

## 0.61.0 (15 Aralık 2026)

- İngilizce kullanılan mağaza şubesinin kasası yeni kurulurken fişin altındaki teşekkür cümlesi, iptal ve indirim
  nedenleri, boy adları, müşteri ekranının yazıları ve örnek hesapların adları da İngilizce gelir. Kurulu kasaların kayıtlı
  metinleri değişmez.
- Dili İngilizce olan şubede Ödenmez penceresi kişi seçilince nedeni yalnız Ayarlar'daki Ödenmez nedenleri listesinde
  karşılığı varsa kendisi yazar; yoksa neden boş kalır, kasiyer seçer ya da yazar. Türkçe şubelerde hiçbir şey değişmedi.

## 0.60.0 (15 Aralık 2026)

- Kasadan çıkan fişin dili artık şubenin dilidir; kasiyerin cihazında seçtiği dil yalnız ekranı değiştirir. Kenya
  mağazasında cihaz Türkçe olsa da iade fişi, fişlerdeki vergi satırları ve gün sonu çıktısındaki iade bölümü İngilizce
  basılır; satış fişinin ve gün sonunun öteki yazıları şimdilik Türkçe. Dili Türkçe olan şubelerde (bugünkü Türkiye
  kasaları) fiş değişmedi; cihazda İngilizce seçiliyken de aynı basılır.

## 0.59.0 (15 Aralık 2026)

- Mağaza kasasında önceki günlerin fişinden iade satış ekranından da başlar: İşlemler › İade. İade bitince ya da
  vazgeçilince "Satışa dön" ile aynı satışa dönülür, satıştaki ürünler yerinde kalır. Kafe kasalarında hiçbir şey
  değişmedi.

## 0.58.1 (15 Aralık 2026)

- Kenya şubesinin kasasında ürünün Asil yönetim paneline giden adı ve görselsiz ürün kartındaki baş harfleri İngilizce
  kurala göre büyük harfle yazılır: "Pillow" artık "PİLLOW" değil "PILLOW" olur. Panelde ürünün eşleşmesi bozulmaz, daha
  önce satılmış ürünlerin adı değişmez. Türkiye kasalarında hiçbir şey değişmedi.

## 0.58.0 (14 Aralık 2026)

- Mağaza kasasında dil İngilizce seçiliyken ürün ekranındaki mağaza bilgileri (stok kodu, grup kodu, satış birimi, liste
  fiyatı, nitelikler), ürün listesindeki satır ve bu alanların uyarıları da İngilizce görünür. Kafe kasalarında hiçbir şey
  değişmedi.
- Mağaza şubesinin kasası satılan ürünün stoğunu tutar: satış kapanınca stok düşer, iptal ve iadede geri gelir (hasarlı
  iade stoğa dönmez). Kalan adetler, barkodla arama ve ürünün hareket geçmişi Yönetim › Stok'ta görülür. Kafe kasalarında
  hiçbir şey değişmedi.
- Kenya mağazasında sıfır oranlı ürünle KDV'den muaf ürün ayrı tutulur: ürün ekranında vergi kodu seçilir, satılan ürünün
  kodu satış anında saklanır, gün sonu raporunda, fişte ve Asil yönetim paneline giden günde %16, %0 ve muaf ayrı
  satırdır. Kafe kasalarında hiçbir şey değişmedi.
- Kenya şubesinde M-Pesa ve kart ödemesinde işlem kodu yazılır: aynı kod ikinci kez yalnız yetkili onayıyla kullanılır,
  gün sonunda ve günün raporunda kodların listesi çıkar ve indirilir. Kafe kasalarında hiçbir şey değişmedi.
- Mağaza kasası binlerce ürünlü listeyi daha hızlı açar, ürün listesi yalnız değişince yeniden iner ve barkodla ürünü
  bulur. Kafe kasalarında değişiklik yok.
- Mağaza kasasında barkod okutarak satış: okutulan ürün satıra eklenir, aynı ürün yeniden okutulunca adedi artar; ürün adıyla
  da aranır, adet, indirim ve ödeme aynı ekranda. Kafe kasalarında değişiklik yok.
- Mağaza kasası Asil yönetim panelinde onaylanan stok sayımını ve mal kabulünü stoğa işler; gelen belgeler ve bekleyenler
  Yönetim › Stok'ta görülür. Kafe kasalarında değişiklik yok.
- Mağaza kasasında önceki günlerin fişinden iade yapılır: fiş numarası ya da işlem koduyla bulunur, para ödendiği yolla
  geri verilir, iade fişi basılır ve gün sonu raporunda ayrı görünür. Kafe kasalarında değişiklik yok.

## 0.57.0 (14 Aralık 2026)

- AsilPOS Uzaktan'da isteyen kişi girişine ikinci bir adım ekleyebilir: Uzaktan yönetim › Hesabım'dan telefonundaki
  doğrulama uygulamasıyla karekodu okutur, girişte parolanın ardından uygulamadaki 6 haneli kodu da yazar. İsteğe bağlıdır,
  açmayanın girişi aynı kalır. Telefonunu kaybeden kişinin ikinci adımını sahip Erişim'den sıfırlar.

## 0.56.0 (14 Aralık 2026)

- Satış ekranında arama kutusuna dokununca, kutu boşken altında bu cihazda son eklediğiniz ürünler çıkar; birine dokunmak
  ürünü ekler. Sık kullanılanlar ve en çok satanlar olduğu gibi kalır.

## 0.55.0 (14 Aralık 2026)

- İkinci kasa kendi müşteri ekranına yansıtabilir: Adisyon › İşlemler › Müşteri ekranı'nda "Kasa" ya da "Kasa 2"yi seçin.
  İki kasa artık aynı ekranı ezmez. Kasa bilgisayarının ikinci monitörü eskisi gibi çalışır.

## 0.54.0 (14 Aralık 2026)

- Menünün kaynağını değiştirmek ("Menüyü tamamen panelden al" ve "Menüyü yine siteden al") artık patronun PIN'ini ister;
  yönetici yaparken patron PIN'ini girer. AsilPOS Uzaktan'dan menüyü panele geçirmeyi yalnız sahip başlatır.

## 0.53.0 (14 Aralık 2026)

- Satışta ürünün kartına yarım saniye basılı tutunca küçük bir pencere açılır: "Tükendi işaretle" ya da "Satışa aç".
  Tükenen ürünler listesini açmaya gerek kalmaz; yetki ve site güncellemesi aynıdır. Kısa dokunuş eskisi gibi ürünü ekler.

## 0.52.1 (14 Aralık 2026)

- Beko yazarkasalı kasada gün kapanınca çıkan hatırlatma, Z raporunun fotoğrafını hemen altındaki karttan eklemenizi
  söyler (ya da telefondan Asil yönetim panelinden). Basılı gün sonu rehberindeki adım da buna göre yazıldı.

## 0.52.0 (14 Aralık 2026)

- AsilPOS Uzaktan daha hızlı açılır: değişmeyen uygulama dosyaları her açılışta yeniden sorulmaz, telefonda saklanır.
  Yeni sürüm çıkınca değişen dosyalar yine hemen gelir. Bildirim izni sorulmaz, kasada bir şey değişmez.

## 0.51.2 (14 Aralık 2026)

- Kasa ayar dosyasını artık AsilPOS adlarıyla yazar: bir ayar kaydedilince dosyada eski adla duran satırlar
  yerinde yeni ada döner; sıra ve notlar kalır, aynı ayar iki adla durmaz. Ayarların değerleri değişmez.

## 0.51.1 (13 Aralık 2026)

- Trendyol Go bağlantı ayarı yanlışsa (adres ya da yürütücü e-postası gibi) uyarı birkaç deneme beklenmeden hemen gelir;
  bu yüzden gün açılınca restoran açılamazsa da boşuna yeniden denenmez, uyarı hemen düşer. İnternet kopması ya da
  yarıda kesilen yanıt gibi geçici sorunlarda eskisi gibi birkaç kez yeniden denenir.

## 0.51.0 (13 Aralık 2026)

- Kasada yazılı asistan: personel sorusunu yazar ("açık adisyonlar", "latte kaç lira", "bugünkü ciro") ya da işi
  yaptırır. "1 latte kredi kartı" satışı açar ve ödemeyi alır; "B3'e 2 çay" masaya ekleyip bara gönderir; "B3'ü nakit
  kapat" adisyonu öder, "yulaf sütü bitti" Tükendi yapar. Ürün, masa, adisyon ya da ödeme türü belirsizse hiçbir şey
  yapmaz, sorar ("5" birden çok masaya uyuyorsa hangisi olduğunu sorar); ödeme ödeme penceresinin onaylarıyla ve
  yazarkasayla alınır, aynı anda ikinci satış ya da ödeme başlatılmaz, ekranda gönderilmemiş kalemi olan adisyon
  asistanla ödenmez; iptal, iade ve indirim yapmaz. Varsayılan kapalı: Yönetim › Ayarlar › Kasa ve gün › Kasa
  asistanı'ndan açılır. AsilPOS Uzaktan'daki asistanın ajanını kullanır: yeni ajan ya da yeni anahtar gerekmez, asistanın
  kurulumu bu sürümle bir kez yeniden çalıştırılır (yapılmazsa kasada görüşme başlamaz ve kasa bunu söyler). Kapalıyken
  kasada hiçbir şey değişmez.

## 0.50.0 (13 Aralık 2026)

- AsilPOS Uzaktan'da panelin sahibi, Erişim'deki Asistan kartının altında asistanla yapılan son görüşmeleri görür: ne
  zaman, ne kadar sürdüğü, sesli mi yazılı mı, kaç rapor okunduğu, kısa özeti ve yarıda kaldıysa nedeni. Görüşmenin
  dökümü ve sesi AsilPOS'ta saklanmaz (döküm ElevenLabs hesabınızın görüşme geçmişinde kalır), kimin sorduğu bu listede
  görünmez; kayıtlar 30 gün durur. Asistanı kullanmayan işletmede hiçbir şey değişmez.

## 0.49.0 (13 Aralık 2026)

- Adisyonda gönderilmiş bir kaleme dokununca açılan pencerenin en üstünde "Bir daha" düğmesi var: aynı ürünü aynı boy,
  seçenek ve notla bir adet daha sepete ekler; "Bara gönder" deyince gider. Çay, su, Türk kahvesi gibi yinelenen
  siparişte ürünü yeniden arayıp seçenekleri baştan seçmek gerekmez. Ürün ya da seçilen seçenek tükendiyse düğme kapalıdır
  ve neyin tükendiğini söyler. Fiyatı elle girilmiş kalemde ve ürün o kalemden sonra değiştiyse (boyu değişti, seçeneği
  kalktı, yeni zorunlu seçim eklendi ya da seçenek sınırı düştü) düğme çıkmaz; ürün ekrandan seçilir.
- Sepette bekleyen kalemin seçenek sınırı sonradan düştüyse (ör. en çok 2 shot) satır bunu kırmızıyla söyler; dokunup
  düzeltince gönderilir.

## 0.48.1 (13 Aralık 2026)

- Yeni kasa, Asil yönetim panelinde girilen ilk personelle gerçek kullanıma geçince kimin yeni PIN'iyle gireceğini ve
  kimin neden atlandığını gösteren pencere Tamam'a basılana dek açık kalır. Önce pencere bir an görünüp kendiliğinden
  kapanıyor, üstteki şeritten açıldıysa yerine yanıltıcı bir "Gerçek kullanım zaten başlamış" uyarısı çıkıyordu.
  Gerçek kullanımdaki kasalarda hiçbir şey değişmedi.

## 0.48.0 (10 Aralık 2026)

- Mağaza şubesinin kasasında ürüne stok kodu, renk ve ebat gibi nitelikler, satış birimi ve liste fiyatı yazılabilir;
  aynı ürünün çeşitleri grup koduyla bağlanır. Barkod ve stok kodu iki üründe aynı olamaz; ürün listesinde stok kodu ve
  nitelikler görünür, barkod ya da stok koduyla aranır. Kafe kasalarında hiçbir şey değişmedi.

## 0.47.2 (10 Aralık 2026)

- Kasa girişten sonra daha çabuk açılır: masalar ekranı ve ilk masaya basınca adisyon daha erken gelir (yavaş
  bilgisayarda masalar ekranı yaklaşık üçte bir daha erken), ürüne basınca sepet daha hızlı tepki verir.
- Patron ekranının günlük özeti yaklaşık iki kat çabuk hazırlanır; kasaya yerel ağdan bağlanan telefon ve tablet ekranı
  üçte bir boyutunda indirir.

## 0.47.1 (10 Aralık 2026)

- Trendyol Go (Uber Eats) siparişi kasaya daha çabuk düşer: kasa yeni siparişi 20 yerine 10 saniyede bir sorar. Sipariş
  kasada çoğunlukla 10 saniye içinde görünür (önce 20 saniyeyi bulabiliyordu); otomatik kabul açıksa kabul de o kadar
  erken gider.

## 0.47.0 (10 Aralık 2026)

- Kasada gün açılınca restoran Trendyol Go'da (Uber Eats) kapalıysa kendiliğinden açılır; uygulamadan ayrıca açmanız
  gerekmez. Gün içinde uygulamadan kapatırsanız kasa yeniden açmaz. İstemezseniz Yönetim › Paket platformları'nda
  Trendyol Go kartındaki "Gün açılınca restoranı aç" anahtarını kapatın; açılışın sonucu da aynı kartta yazar.
- Kasa bilgisayarı açılırken internet birkaç saniye geç gelince çıkan "Trendyol Go yoklanamadı" uyarısı artık hemen
  gelmiyor: kasa önce sessizce yeniden dener, bağlantı kırk saniyedir yoksa uyarır. Uyarı gittiyse bağlantı dönünce
  "bağlantısı düzeldi" bildirimi de gelir. Yemeksepeti ve Getir'de de aynı.

## 0.46.0 (9 Aralık 2026)

- Mağaza şubesinin kasası kafe ekranları olmadan açılır: masa, bar ve mutfak ekranı, rezervasyon, çağrı ekranı, karaoke,
  seçenek grupları ve bahşiş yok, satış tezgâhta başlar. Türkiye dışındaki şubede yazarkasa, yemek kartı ve paket
  platformları görünmez. Kurulumda ödeme türleri Nakit ve Kart gelir, Kenya'da ayrıca M-Pesa. Kafe kasalarında hiçbir şey
  değişmedi.

## 0.45.1 (9 Aralık 2026)

- Yönetim › Ürünler'de KDV oranı kasanın listesinde olmayan ürün artık kendi oranını gösterir ve oranına dokunulmadan
  kaydedilebilir (önce yanlış oran görünüyor, kayıt reddediliyordu). Türkiye dışındaki şubede ürünün vergi oranı o
  ülkenin oranlarından seçilir (Kenya'da %16 ve %0); Türkiye'deki kasalarda oranlar aynı.

## 0.45.0 (9 Aralık 2026)

- Kasa şubenin para birimiyle çalışır: Türkiye dışındaki şubede tutarlar, fişler ve nakit sayımı o ülkenin parasıyla
  yazılır (ilk olarak Kenya şilini, tam şilin; sayımda şilin banknotları ve madeni paraları, nakit önerileri şilinle).
  Türkiye'deki kasalarda hiçbir şey değişmedi.

## 0.44.0 (9 Aralık 2026)

- Kasada dil Türkçe ya da İngilizce seçilebiliyor: giriş ekranında ve Araçlar menüsünde "TR | EN" seçimi bu cihazda
  saklanır, hemen uygulanır. Bu sürümde giriş ekranı, ana menü ve Araçlar menüsü İngilizce; öbür ekranlar şimdilik
  Türkçe. Varsayılan Türkçe, Türkçe ekranlar değişmedi.

## 0.43.0 (8 Aralık 2026)

- Kart başka bir POS'tan çekildiğinde yazarkasa bağlı kasada ödeme penceresindeki "Başka POS'tan çekildi" düğmesiyle
  kaydedilebiliyor; isteğe bağlı onay kodu ödemenin notuna ve denetim kaydına yazılır, mali fişi yazarkasadan ayrıca kesin.

## 0.42.0 (8 Aralık 2026)

- Yerel ikizler (Tuzla Viaport Marina): AsilPOS Uzaktan'da ikiz listesinde sipariş fişi başka yere düşen satırda
  "Fişin yerini eşitle" düğmesi siteli kopyanın fişini yerel kopyanın düştüğü yere (bar ya da mutfak) gönderir; paket
  platformu eşlemesi yerel kopyaya bağlı satırda "Paket eşlemesini siteli kopyaya taşı" bütün platformların eşlemesini
  tek seferde siteli kopyaya bağlar. İkisi de onay ister, yalnız sahip yapar ve kasanın denetim kaydına yazılır; kasa
  uyguladıktan sonra "Kuru çalıştır" yapılınca satırdaki not kalkar. Uzaktan'da kasa ürününü düzenleme penceresinde
  sipariş fişinin yeri de seçilebilir. Kasa bu sürüme geçmeden düğmeler görünmez.

## 0.41.0 (8 Aralık 2026)

- Gün sonunda sayılan nakit beklenenden 100 ₺ ya da daha çok farklıysa kasa farkın olası nedenini gösterir: farkı
  karta eklenmiş bahşişler kadarsa bahşişin kasadan çıkan olarak girilmesini, kart slibi o kadar fazlaysa bir ödemenin
  yanlış türle (nakit yerine kart ya da tersi) alınmış olabileceğini söyler; özetten "Sayıma dön"le geri dönülür. Bu
  yalnız bir ipucudur: beklenen tutar ve fark hesabı değişmedi.

## 0.40.0 (8 Aralık 2026)

- Yerel ikizler (Tuzla Viaport Marina): yalnız kategorisi değişen ürünle, siteli kopyasında fazladan seçenek olan ürün
  (yerel kopyadaki seçeneklerin hepsi aynı ek fiyatla siteli kopyada da var, fazladan seçim isteğe bağlı) artık "Uygula"
  ve gün kapalıyken kendiliğinden uygulamaya girer; satırda "Bilgi" olarak yazar. Yerelde olup siteli kopyada olmayan ya
  da ek fiyatı farklı seçenek "Dikkat" kalır ve hangi seçeneğin eksik olduğunu, ücretiyle söyler.

## 0.39.0 (7 Aralık 2026)

- Müşteri ekranı artık kasa penceresine bağlı değil: kasa programı kapatılsa da ikinci ekranda karşılama ya da eklenen
  görsel kalır, müşteri Windows masaüstünü görmez. Kasa penceresini kapatmak yine yalnız kasayı kapatır; "AsilPOS Kasa"
  kısayoluyla yeniden açılır. İki şubenin müşteri ekranı artık aynı görünür. Kasa penceresi bir adisyon ekrandayken
  kapatılırsa müşteri ekranı bir buçuk dakika içinde karşılamaya döner (son adisyonun tutarı ekranda kalmaz).

## 0.38.0 (7 Aralık 2026)

- Müşteri ekranına görsel eklenebiliyor: Yönetim › Müşteri ekranı › Ekran görselleri'nden en çok 5 görsel (afiş,
  kampanya, menü görseli). Ekran boştayken karşılama yerine eklenen görsel tam ekran görünür, birden çoksa 10 saniyede bir
  döner; adisyon açılınca sipariş ve tutar, ödemeden sonra teşekkür her zamanki gibi. "Asil Pos · asilpos.com" yazısı artık
  her görünümde sağ alt köşede soluk bir yazı filigranı.

## 0.37.0 (7 Aralık 2026)

- Menüyü Asil yönetim panelinden alan kasada ürün kartlarındaki fotoğraf da panelden gelir: laffogato.net'teki ürünün
  fotoğrafı ya da panelde ürüne verilen görsel. Tuzla Köşk ve Tuzla Viaport Marina'da aynı. Fotoğraf yine kasa
  bilgisayarında saklanır, internet kesikken de görünür; görsel yalnız laffogato.net'ten alınır.

## 0.36.0 (7 Aralık 2026)

- AsilPOS Uzaktan › Uzaktan yönetim › Menü: Tuzla'da da ileri tarihli fiyat yazılır ("Yarın 05:00" ya da seçilen an).
  Panelde bekleyen bir fiyat artık "İptal et" ile geri alınır; Tuzla'nın bekleyen fiyatı Marina'yı da etkiliyorsa
  iptali yalnız sahip yapar. Hemen yazılan fiyattan sonra anı gelecek bir fiyat bekliyorsa pencere bunu hatırlatır.
- Birden çok şubede "Şubeler yan yana": Tuzla Köşk ve Tuzla Viaport Marina fiyatları aynı satırda görünür. Dokunduğunuz
  hücre yalnız o şubeye yazılır; pencerenin başlığında hangi şube olduğu yazar.
- Ürün satırında "Görsel": kasada açılmış ürüne menüdeki görsellerden biri seçilir ya da laffogato.net adresi yapıştırılır;
  siteden ya da panelden gelen ürünün görselinin nerede değiştiği söylenir.
- "Toplu % değiştir": seçilen ürünlerin (en çok 30) fiyatı aynı yüzdeyle değişir, tam liraya ya da 5 liraya yuvarlanır.
  Göndermeden önce her ürünün eski ve yeni fiyatı görünür; büyük değişimde ayrıca onay istenir. Panelde bekleyen fiyatı
  olan ürün önizlemede işaretlenir. Yalnız sahip onaylar; sahip olmayan 10 dakikada en çok 10 ürünün fiyatını değiştirir.

## 0.35.0 (7 Aralık 2026)

- Kasa › Harcama: harcamanın nasıl ödendiği seçilir: "Nakit" (bugünkü gibi, kasadan çıkar) ya da "Şirket kartı".
  Şirket kartıyla ödenen harcama kasadaki nakitten düşmez; beklenen nakit ve kasa farkı değişmez. Kasa hareketlerinde,
  gün sonu özetinde, Z raporunda ve fişinde, gün sonu mesajında "Şirket kartı" diye ayrı görünür. Asil yönetim paneline
  bağlı kasada şirket kartı harcamasının kategorisi seçilir; panel onu Aylık harcamalar'a kartla ödenmiş gider olarak yazar.

## 0.34.1 (6 Aralık 2026)

- AsilPOS Uzaktan › Kasa › Yerel ikizler: kuru çalıştırmanın listesi uzun olunca son satırlar Uzaktan'a ulaşmıyor ve
  "Gün kapalıyken kendiliğinden uygula" onayı kilitli kalıyordu. Kasa artık daha uzun listeyi eksiksiz gönderir;
  Marina'nın 101 satırlık listesi tam görünür ve onay verilebilir.

## 0.34.0 (6 Aralık 2026)

- AsilPOS Uzaktan › Uzaktan yönetim › Menü: ürünün adına ya da fiyatına dokununca fiyat penceresi açılır. Kasada açılmış
  ürünlerin fiyatı da buradan değişir (yalnız sahip); Düzenle düğmesi yerinde. Fiyat düzenlenemiyorsa nedeni listenin
  üstünde bir kez yazar, panele ulaşılamadıysa "Yeniden dene" çıkar.
- Fiyat penceresi değişikliği tek satırda gösterir ("Marina · Latte: 120 ₺ → 135 ₺ (+12,5 %) · Hemen") ve açık
  adisyondaki ürünlerin eski fiyatıyla kaldığını hatırlatır. %25'ten büyük değişimde uyarı, yarıdan büyük ya da iki
  katını aşan değişimde ayrıca onay istenir; 1 ₺'nin altı kabul edilmez.
- Tuzla'da fiyat değişince Marina'yı da etkileyecekse pencere sorar: "Yalnız Tuzla (Marina bugünkü fiyatında kalsın)"
  ya da "Marina'da da değişsin". İkincisini yalnız sahip seçer. Bir şubenin fiyatı artık öteki şubede kendiliğinden
  değişmez.
- Yazılan fiyatın kasaya geçişi ürünün satırında görünür: "Kasaya geçiyor", kasa alınca "Kasaya geçti 14:32:05".
  Kasa almadıysa ne yapılacağını, kasa kapalıysa açılınca uygulanacağını yazar.
- Uzaktan'dan gönderilen işlemler (Tükendi, servis modu, kasa ürününün fiyatı) güncel kasaya artık genelde 1 dakika
  içinde ulaşır, gece gün kapalıyken de; eskiden 1–5 dakika sürerdi. Ekran beklenen süreyi kasanın sürümüne göre yazar.
  Kasada uzaktan yönetim kapalıysa kasa Uzaktan'a hiç sormaz; bu soru yüzünden kasada yanlışlıkla "İnternet yok" yazmaz.
- Geçmiş'teki fiyat satırında "Önceki fiyata dön": pencere önceki fiyatla açılır, gönderince yeni bir değişiklik olarak
  yazılır.

## 0.33.3 (5 Aralık 2026)

- "Kısmen ödendi" artık fuşya renginde: adisyondaki durum etiketi, Siparişler'deki "₺X kaldı" ve Patron ekranının açık
  adisyonları. Eski pembe hata ve iptalin kırmızısına çok yakındı; kalan tutar artık hata gibi görünmez. Tutarlar ve
  ödeme durumu değişmedi.

## 0.33.2 (5 Aralık 2026)

- Mal girişi: Asil yönetim paneli girişi, günü sayımla kapatılmış stok dönemine düştüğü için kabul etmezse kasa artık
  nedenini açıkça yazar: sayımdan önce gelen mal o sayımda zaten sayıldı, yeniden girilmez; mal sayımdan sonra geldiyse
  Asil yönetim panelinden bugünün tarihiyle girilir. Giriş Son girişler'de "Gönderilemedi" olarak nedeniyle kalır ve
  kendiliğinden yeniden gönderilmez.

## 0.33.1 (4 Aralık 2026)

- AsilPOS Uzaktan › Kasa › Yerel ikizler: gün kapalıyken kendiliğinden uygulama onayı beklerken (onay kasaya giderken
  de) "Uygula" kapalıdır ("Kendiliğinden uygulama onaylı: kasa gün kapalı olduğu ilk anda onaylı satırları kendisi
  uygular. O zamana dek elle “Uygula” kapalı"); kasa da isteği reddeder, verilmiş onay silinmez. Onayı geri çekmek
  önerilmez: o geceki kendiliğinden uygulamayı iptal eder.
- "Uygula" artık yalnız adı aynı ve dikkat notu olmayan satırları uygular. Dikkat notlu (sipariş fişinin yeri,
  kategori, seçenekler ya da paket platformu) ve elle eşlenen satırlar dışarıda kalır. Sahibin kaldırdığı ürünler ve
  temizlenecek ürünler de artık "Uygula" ile toplu gizlenmez; kasada tek tek gizlenir. Kart kaç satırın hangi nedenle
  dışarıda kaldığını, her satırın altında da yolunu yazar: dikkat notlu satır notun nedeni giderilince, elle eşlenen satır
  yerel kopyanın adı siteli kopyanınkiyle aynı yapılınca "Uygula"ya girer. Bu ürünleri elle gizleyip açmak Büyük boyu
  kapalı tutmaz.
- "Uygula" onay penceresinde sayılan satırları gönderir; kasa yalnız onların o an hâlâ uygun olanlarını yazar, seçili
  olup arada durumu değişen satırı (ör. Tükendi olan) atlar ve sonuçta sayar ("Uygulandı: 5 satır; 1 seçili satır o an
  değiştiği için atlandı. Geri almak için “Geri al”…"). Arada uygun hâle gelen ama seçilmemiş satıra (ör. kategorisi
  eşitlenen) dokunmaz; sonuç bunu ayrıca söyler ("1 satır artık uygulanabilir ama seçili değildi"). Sonucun önemli kısmı
  başta; uzun ayrıntı Geçmiş'te kısaltılır. Listenin bir kısmı Uzaktan'da gösterilemediyse "Uygula" kapalıdır.
- "Uygula" yalnız bu sürüme güncellenmiş kasada açıktır: daha eski kasa dikkat notlu satırları da yazardı, orada düğme
  kapalıdır ("Kasa eski sürümde: elle “Uygula” kasa güncellenince açılır. Kasa yeni sürümü gün kapalıyken kurar; ne
  zaman alacağı Merkez’deki güncelleme ayarına bağlıdır. O zamana dek ikiz ürünleri elle gizleyip açmayın: Büyük boy
  kapalı kalmaz"). Kuru çalıştırma, "Geri al" ve kendiliğinden uygulama onayı eski kasada da eskisi gibi çalışır.

## 0.33.0 (4 Aralık 2026)

- AsilPOS Uzaktan › Kasa › Yerel ikizler: "Seçenekler farklı" notu artık yalnız gerçekten fark varken çıkar ve ne
  değiştiğini söyler. Seçenekleri (süt, şurup, ekstra shot ve ek fiyatları) aynı olan ikizler not almaz ve gün kapalıyken
  kendiliğinden uygulama onayına girebilir. Fark varsa not "ücret aynı" (ör. sitedeki kopyada fazladan seçenek) ya da
  "ücret değişir" (ör. kasadaki ücretli bir seçenek sitedeki kopyada yok) diye ayrılır; ikisi de kendiliğinden uygulanmaz.
  Hiçbir ürün kendiliğinden değişmez; verilmiş onaylar aynen geçerli.

## 0.32.0 (4 Aralık 2026)

- AsilPOS Uzaktan › Uzaktan yönetim'de "Asistan" kartı: raporları yazarak sorarsınız ("bugün ciro ne kadar?"). Asistan
  ilgili ekranı açabilir; bir ürünü Tükendi yapmak ya da servis modunu değiştirmek isterseniz taslak hazırlar, siz
  "Uygula"ya basınca kasaya gider. Asistan hiçbir şeyi kendisi değiştirmez. Kart yalnız asistan anahtarı girilmişse
  görünür ve Erişim'den açılınca çalışır; şimdilik yalnız yazılı. Anahtar girilmeden hiçbir ekran değişmez.

## 0.31.0 (4 Aralık 2026)

- Telefonda ekranların üstündeki büyük sayılar (Masalar'da dolu masa, hesap istendi, açık hesap) satırı eşit dolduruyor.
- Adisyondaki hızlı işlem düğmelerinin simgeleri hizalı: iki satıra inen "Hesap yazdır" artık öbürlerinden yukarıda durmuyor.
- Kasa ekranında açılış nakdinin yanındaki "Düzelt" kalem simgesiyle düğme olduğu belli.

## 0.30.0 (4 Aralık 2026)

- Kasada yeni "Mal girişi" (Yönetim › Menü): faturasız gelen malı malzeme ve miktarıyla seçip Asil yönetim panelinin
  stoğuna yazabilirsiniz; tutar girilmez. İnternet yoksa giriş kasada bekler ve bağlantı gelince kendiliğinden gönderilir,
  iki kez yazılmaz. Faturası panele gelen şubede ekran uyarır. Yalnız stok yetkisi olanlar görür; panele bağlı olmayan
  kasada ekran yoktur.

## 0.29.0 (4 Aralık 2026)

- Getir Yemek anahtarları da Asil yönetim panelinden ve AsilPOS Uzaktan'dan (telefondan) girilebilir. Panelden
  girilince kasa bağlantıyı sınar, geçerse Getir'i kendiliğinden açar; sonuç Yönetim › Paket platformları'nda görünür.
  Telefondan girilen anahtar kasaya gelir, Getir'i açmak kasada (Paket platformları). Anahtarlar hiçbir ekranda ve
  kayıtta görünmez. Trendyol ve Yemeksepeti aynen sürer.

## 0.28.0 (4 Aralık 2026)

- Asil yönetim paneli, kasaların güncellemesini kendi Yönetim konsolundan yönetebilecek: kasaları ve sürümlerini
  listeleme, "Şimdi güncelle", bir sürümde sabitleme ve sabitlemeyi kaldırma. İşlemler AsilPOS Merkez'dekiyle aynı
  denetimlerden geçer; Merkez'in kendi ekranı olduğu gibi kalır.

## 0.26.2 (4 Aralık 2026)

- Gün sonu alınınca bekleyen güncelleme artık hemen kuruluyor: gün sonu penceresi "Güncelleme kuruluyor, bilgisayarı
  kapatmayın (1–2 dk)" der, bitince "Kapatabilirsiniz". Kasa gün sonundan hemen sonra kapatılsa da sabah açılınca, gün
  açılmadan güncellenir. Gün açıkken hiçbir şey değişmedi; yeni sürüm açılmazsa eski sürüme dönülmesi aynen sürüyor.

## 0.26.1 (4 Aralık 2026)

- Kurulum ya da elle güncelleme tam program dosyaları yer değiştirirken elektrik kesilir, bilgisayar kapanır ya da pencere
  kapatılırsa kasa artık kendini onarıyor: bilgisayar açılınca önceki sürüm yerine konur ve AsilPOS sunucusu kendiliğinden
  başlar (önceden kurulumu yeniden çalıştırmak gerekiyordu). Kurulum normal bittiğinde bu onarım adımı iz bırakmadan kalkar.

## 0.26.0 (4 Aralık 2026)

- AsilPOS Uzaktan › Kasa › Yerel ikizler'de sahip bir kez "Gün kapalıyken kendiliğinden uygula" onayı verebilir: kasa,
  gün sonundan hemen sonra ya da açılışta gün açılmadan önce listeyi yeniden çıkarır ve liste onaydakiyle aynıysa önce
  yedek alıp yalnız adı birebir aynı, fiyatı ve KDV'si aynı, dikkat notu olmayan satırlarda yerel kopyayı gizler, siteli
  kopyayı gösterir. Kasa gün sonundan hemen sonra kapatılsa da iş kaçmaz. Onay tek seferliktir; liste değişirse
  uygulanmaz, sonuç ve uygulanan ürünler aynı kartta görünür, "Geri al" her zaman çalışır.

## 0.24.0 (4 Aralık 2026)

- Kasada yeni "Hata kaydı" (Yönetim › Sistem): kasa programının ve ekranların beklenmeyen hataları tarih, yer ve kaç kez
  olduğuyla burada birikir; "Kopyala" ile destekle paylaşılır. Satış, ödeme ve gün sonu bundan etkilenmez; kayıtta PIN,
  anahtar ve kişisel bilgi yoktur. En çok 500 kayıt tutulur.

## 0.23.0 (4 Aralık 2026)

- Trendyol ve Yemeksepeti bilgileri artık telefondan girilebiliyor: AsilPOS Uzaktan › Kasa › Paket servis anahtarları
  (yalnız panelin sahibi). Girilen değer bir daha hiçbir ekranda görünmez; kart yalnız tanımlı olup olmadığını, ne zaman ve
  kimin girdiğini söyler. Kasa en geç 10 dakikada alır; kasanın güncellenmesi gerekmez. Asil yönetim panelinde o şube için
  girilmiş bilgi varsa kasada o geçer; platform kendiliğinden açılmaz, kasada Paket platformları'ndan açılır.

## 0.22.0 (4 Aralık 2026)

- AsilPOS Uzaktan'a raporları soran sesli ve yazılı asistanın altyapısı geldi. Asistan şimdilik kapalı ve hiçbir şeyi
  etkilemez: ElevenLabs anahtarları girilince Uzaktan yönetim › Erişim'deki "Asistan" kartından açılır (aç/kapat, deneme
  modu, kişi başı günlük görüşme sınırı). Asistan yalnız okur (ciro, fiş, ödeme türleri, açık adisyon, en çok satanlar,
  şube karşılaştırması gibi); hiçbir şeyi değiştiremez, maliyet ve kâr söylemez.

## 0.21.3 (4 Aralık 2026)

- Siteye bağlı olmayan kasada Roller ve yetkiler, Personel ve AsilPOS Uzaktan › Roller'de bağlantı yetkisinin adı artık
  "Asil yönetim paneli bağlantısı" yazıyor (sitesiz kasada site sözü geçmiyor). Bağlantı bilgileri'nde Site kartı yalnız
  site adresi ya da anahtarı tanımlıyken görünür. Tuzla ve Marina siteye bağlı olduğu için onlarda hiçbir şey değişmez.

## 0.21.2 (4 Aralık 2026)

- Güvenlik güncellemesi: kasanın ve AsilPOS Uzaktan'ın sayfa geçiş kitaplığı ile geliştirme araçlarından biri, bildirilen
  açıkları kapatan sürümlerine yükseltildi. Ekranlarda ve kasanın işleyişinde değişiklik yok.

## 0.21.1 (4 Aralık 2026)

- AsilPOS Uzaktan'da şube değiştirirken: şubenin verisi alınamazsa ekran "Şube açılıyor"da kalmıyor ve önceki şubenin
  bilgileri yeni şubenin adıyla görünmüyor; "Şubenin verisi alınamadı" ve "Yeniden dene" çıkıyor, şube şeridi açık
  kalıyor. Şubeler arasında hızlı geçişte ekran yalnız son seçilen şubenin verisiyle açılıyor. Kasası yeniden kurulan
  şube "Tümü"de iki kez sayılmıyor (eski kurulumun son rakamları toplamda yok, satırında "Eski kurulum" yazar). Eski
  açık kalmış bir sekmeden işlem gönderilince ileti sayfayı yenilemeyi söylüyor.

## 0.21.0 (4 Aralık 2026)

- Kasa › Geçmiş günler'de patron, kafede deneme için açılıp kapatılmış bir günü "Deneme gününü sil" ile silebiliyor. Onay
  penceresi neyin silineceğini yazar ve geri alınamayacağını söyler; patron günün tarihini yazarak onaylar. Silmeden önce
  kasa yedek alır, işlem denetim kaydına patronun adıyla yazılır; gün raporlardan, Geçmiş günler'den ve AsilPOS
  Uzaktan'dan kalkar. Yazarkasadan mali fiş kesilmiş, Asil yönetim paneline gönderilmiş, online siparişi, başka güne
  bağlı ödemesi ya da açık hesap hareketi olan gün silinmez; pencere nedenini yazar.

## 0.20.0 (4 Aralık 2026)

- AsilPOS Uzaktan › Kasa'da gün sonu alırken kasada açık adisyon kaldıysa artık istek reddedilmiyor: "Açık adisyon
  kaldıysa iptal edilsin" işaretliyse (varsayılan) kasa açık adisyonları sizin adınıza iptal eder (boş olanları siler),
  her birini denetim kaydına tek tek yazar, sonra gün sonunu alır. Geçmiş'te hangi adisyonların iptal edildiği adıyla ve
  numarasıyla yazar, tutar yazmaz. Yazarkasada bekleyen ya da fişi kesilmiş, online ödenmiş, kısmen ödenmiş, oda sayacı
  çalışan ya da kafede az önce dokunulmuş adisyon varsa hiçbiri iptal edilmez ve gün sonu alınmaz; nedeni Geçmiş'te
  yazar. İşareti kaldırırsanız eskisi gibi açık adisyon varken gün sonu alınmaz. Kasanın bu sürüme güncellenmesi gerekir.

## 0.19.1 (4 Aralık 2026)

- Gün sonu penceresindeki ve Geçmiş günler'deki "WhatsApp için kopyala" artık Asil yönetim panelinin Kasa raporu
  metniyle aynı biçimi yazıyor: aynı başlık ("Gün sonu kasa raporu" ve şube adı), aynı bölümler (AsilPOS gün sonu, Kasa,
  Kart ya da Yazarkasa Z raporu, Zayi ve ikram, Not) ve aynı sıra. Tuzla ve Marina'da biçim aynı, yalnız rakamlar
  şubenin kendisi. Harcama ve teslimin neye çıktığı, açılış önceki günün devriyle tutmadığında uyarı ve nedeni, kapanıştan
  sonra yazarkasada iptal edilen fişin kartı ve hazırlanmış iptallerin zayisi de paneldeki gibi yazılır. Eski kısa
  metindeki "Dün", "Geçen hafta" ve "En çok satan 5" satırları yok; metni internet olmadan da kopyalayabilirsiniz.

## 0.19.0 (3 Aralık 2026)

- Gün sonu Asil yönetim paneline giderken kasada elle açılmış, panelde karşılığı olmayan ürünlerin listesini de
  götürür (adı, kategorisi, fiyatı, satışta ya da gizli olduğu); panel bunları "Kasada var, panelde yok" diye
  gösterebilir. Siteden gelen aynı adlı kopyası olan ürün "ikiz" diye işaretlenir. Kasada hiçbir ürün değişmez.

## 0.18.0 (3 Aralık 2026)

- Gün sonunda Asil yönetim paneline giden satış, ikram ve iptal satırları, panelden gelen ürünün paneldeki kimliğini de
  taşıyor. Asil yönetim panelinin yeni sürümüyle panel satışı ürünün adına bakmadan doğru ürüne (ve doğru boya) yazar,
  ürünün adı değişse de satır "Eşleşmedi"ye düşmez; panelin bugünkü sürümü bu bilgiyi kullanmaz, satışlar bugünkü gibi
  eşleşir. Siteden gelen ve kasada açılan ürünlerde bugünkü gibi devam eder.

## 0.17.0 (3 Aralık 2026)

- AsilPOS Uzaktan › Menü'de siteden ya da Asil yönetim panelinden gelen ürünün fiyatı da değişiyor: satırdaki Düzenle
  ile yazdığınız fiyat Asil yönetim paneline (gerekirse laffogato.net'e de) yazılır, kasa oradan alır; panelde
  değiştirilen fiyat da burada görünür. Geçerlilik "Hemen", "Yarın 05:00" ya da başka bir an seçilir; kasa kapalıysa
  fiyat açılınca uygulanır. Her satırda kasadaki fiyat ve panelde bekleyen fiyat (hangi andan itibaren) ayrı yazar,
  pencerenin başında hangi şubenin fiyatının değiştiği görünür. Sahip ve yönetici yapar; kasada açılmış ürünler bugünkü
  gibi kasanın kendi düzenlemesiyle değişir. İki boylu üründe yalnız değiştirdiğiniz boy yazılır; pencere açıkken
  fiyat panelde değişirse pencere bunu uyarıyla gösterir, sizin yazdığınız alan korunur.

## 0.16.0 (3 Aralık 2026)

- AsilPOS Uzaktan › Kasa'da "Yerel ikizler": eski kasa döneminden kasada elle açılmış bir ürünün siteden gelen aynı adlı
  kopyası varsa liste çıkar ("Kuru çalıştır" hiçbir şeyi değiştirmez). "Uygula" yalnız gün kapalıyken ve önce yedek
  alarak elle açılmış kopyayı gizler, siteden gelen kopyayı gösterir; böylece panelde ve sitede yapılan fiyat
  değişiklikleri o şubenin kasasına da gelir. Fiyatı ya da KDV'si farklı, satışta olmayan, happy hour'u farklı ve iki
  kopyası da gizli ürüne dokunulmaz; bugün tek boy satılan ürün tek boy kalır (Büyük boy o şubede kapalı). Adı değişen
  ürün, sipariş fişinin başka yere düşmesi ve paket platformu eşlemesi listede yazar; ekranda görülen liste kasadakinden
  farklıysa uygulanmaz. "Geri al" hepsini önceki hâline döndürür; kasayı önceki bir sürüme döndürmeden önce de "Geri al".
  Menünün panelden alınması raporu da bu ikizleri engel olarak adıyla gösterir.
- Paket platformundan gelen ürün adı kasadakiyle yazımca farklıysa (büyük/küçük harf, Türkçe harf) da doğru ürüne
  eşlenir.

## 0.15.1 (3 Aralık 2026)

- Yemek kartı: Yönetim › Yazarkasa POS › Yemek kartları cihazda'da POS'tan alınan kartın altında (cihazın uygulama listesi
  okunduysa) kartın cihaza nasıl gideceği yazıyor; şirketi bilinmeyen ya da uygulaması cihazda olmayan kart önceden uyarılıyor.
- Yazarkasaya yemek kartı gönderilirken kart eksik, tanınmıyor ya da kapatılmışsa istek anlaşılır bir iletiyle reddediliyor.

## 0.15.0 (3 Aralık 2026)

- AsilPOS Uzaktan'ın Tümü ekranında "Şubelerin ayar farkı": şubelerin kasa ayarları yan yana karşılaştırılır, yalnız
  farklı olanlar listelenir (fiş yazıları, nedenler listeleri, hızlı nakit, banknot sayımı, uyarı eşikleri, rollerin
  yetkileri gibi). Her farkın yanında "Ortak olmalı" ya da "Şubeye özgü" (adres, çalışma saati, yazarkasa) yazar. Yalnız
  gösterir, hiçbir ayarı değiştirmez.

## 0.14.0 (3 Aralık 2026)

- İşletme adı, adres, telefon, fiş üstü ve fiş altı Asil yönetim panelindeki şube kaydından gelebiliyor: panel bu
  bilgileri gönderdiğinde kasa fişte ve ekranda onları kullanır, Yönetim › Ayarlar'da o alanlar kilitli görünür. Kasanın
  kendi yazdığı değer silinmez; panel göndermeyi bırakırsa geri gelir. Yeni kurulan kasada adres boş başlar (eskiden her
  kasada "Tuzla, İstanbul" yazıyordu); bugünkü kasaların fişi değişmez. Ayarlar'a telefon alanı eklendi.

## 0.13.0 (3 Aralık 2026)

- Şubeler aynı sürümde kalsın: Merkez'e yeni eklenen dükkân artık kendiliğinden güncellenir (eskiden "Ben gönderince"
  başlıyordu ve gönderilmedikçe eski sürümde kalıyordu). Bir kasa iki gündür yeni sürümü kurmadıysa AsilPOS Uzaktan'ın
  Tümü ekranında şubenin satırında "… gündür eski sürüm" yazar ve patrona günde bir kez bildirim gider. Kasa kendi
  sürümünü Asil yönetim paneline de bildirir.

## 0.12.0 (3 Aralık 2026)

- Menünün Asil yönetim panelinden alınması kendiliğinden ilerliyor: geçiş döneminde kasa karşılaştırma raporunu menü
  değişince ve günde en az bir kez kendisi çıkarıp panele gönderir; panel menünün tamamını istiyorsa kasa gün kapalıyken
  ve engel yoksa önce yedek alıp kendisi geçer. Gün açıkken menüye dokunmaz; kasada menü yeniden siteden alındıysa
  kendiliğinden yeniden geçmez. AsilPOS Uzaktan'ın Kasa sekmesinde de "Menüyü panelden almayı dene" ve "Menüyü tamamen
  panelden al" düğmeleri var.

## 0.11.0 (2 Aralık 2026)

- Kasada ve AsilPOS Uzaktan'da teknik sözcükler sadeleşti, geri kalanlar açıklanıyor. Kesik alt çizgiyle yazılan sözcüğün
  (Z raporu, kör sayım, devir, ÖKC, anahtar, derleme, sürüm sabitleme gibi) üzerine gelince, dokununca ya da klavyeyle
  odaklanınca ne demek olduğu kısa bir kutuda çıkar. Yardım sayfasının altında "Terimler" bölümü hepsini toplu gösterir.
- Menünün Asil yönetim panelinden alınması Asil yönetim paneliyle aynı sözcükleri kullanıyor: "Geçiş dönemi" ve geçiş
  raporu (eşleşen, alan farkı, çakışan gibi sayılar da açıklamalı). Düğmeler "Menüyü panelden almayı dene", "Menüyü tamamen
  panelden al" ve "Menüyü yine siteden al" oldu; yaptıkları iş aynı.

## 0.10.0 (2 Aralık 2026)

- AsilPOS Uzaktan › Merkez'de dükkâna tıklayınca açılan pencere düzeldi: alanlar kenara yapışmıyor, Lisans ve Güncelleme
  seçimleri alanlarla aynı hizada, en alttaki açıklama Kaydet şeridinin arkasında kalmıyor; telefonda ve gece temasında da.
- Aynı pencerede artık kasanın sürümü de var: kasada şu an hangi sürüm olduğu, son sürüm ve son 10 sürümün listesi.
  Eski bir sürüme "Bu sürüme dön", kurulu ya da daha yeni bir sürüme "Bu sürümde kalsın" denebilir (yalnız panelin
  sahibi). Uzaktan yönetim › Kasa sekmesindeki sürüm kartıyla aynı denetimler geçerli: gün kapalı, veritabanı ve menü
  uyumu, dönmeden önce yedek.
- Kasada Yönetim › Ayarlar ve yedek › Sürüm ve güncelleme'deki düğmenin adı "Sürüm seç" oldu; listeden eski sürüme
  dönülebilir ya da bir sürümde kalınabilir.
- Bir sürüm seçildiyse "Şimdi güncelle" en yeni sürümü değil seçilen sürümü kurar; seçilen sürüm hiçbir zaman gün açıkken
  kurulmaz, gün kapanınca kurulur. Seçim yoksa "Şimdi güncelle" eskisi gibi en yeni sürümü kurar.

## 0.9.0 (2 Aralık 2026)

- Fotoğrafı olmayan ürünün kartında işletmenin logosu görünür; ürün görselleri açıkken bütün kartlar aynı boyda, bir
  ürüne fotoğraf eklenince öbürleri kaymaz. En çok satanlar şeridinde de fotoğrafsız ürün küçük soluk logo gösterir.

## 0.8.1 (2 Aralık 2026)

- Kasa ve AsilPOS Uzaktan açılırken açılış ekranı ilk ekrana ya da girişe geçerken bir an kaybolup yeniden belirmiyor
  (titreme giderildi).

## 0.8.0 (2 Aralık 2026)

- Kapanış saati ve otomatik gün sonu saati artık listeden seçilir: liste sabah 05:30'dan başlar, gece yarısından sonraki
  saatler "(gece)" yazılı olarak sonda durur (01:00 seçilince günün kapanışı ertesi gece 01:00'dir). Kapanış saati
  AsilPOS Uzaktan'ın Kasa sekmesinden de değişir (sahip ve yönetici); otomatik gün sonunu orada yalnız sahip değiştirir.
- Günü açarken yanlış yazılan açılış nakdi gün içinde düzeltilir: Kasa ekranında "Açılış nakdi · Düzelt" (günü açan kişi
  kasayı devretmeden kendisi, başkası yetkili onayıyla) ya da AsilPOS Uzaktan'ın Kasa sekmesinden (sahip ve yönetici).
  Kimin neyi neyle değiştirdiği kayda düşer; kasa devredildiyse devirlerin beklenen tutarı da düzelir.

## 0.7.1 (2 Aralık 2026)

- Garson çağırma Asil yönetim panelinde şube için kapalıyken masadan gelen çağrı kasada zil çalmaz, uyarı şeridinde ve
  masa kartında görünmez, AsilPOS Uzaktan'da da çıkmaz.

## 0.7.0 (2 Aralık 2026)

- Sayım girilmeden kapanan günün sayımı artık Kasa ekranından girilir: "Bugünün gün sonu alındı" kartında (gün gece
  kendiliğinden kapandıysa "Günü aç" kartında) "Sayımı şimdi gir". Kasiyer çekmecedeki nakdi yazar, beklenen tutarı ve
  farkı görmez; ertesi açılışta kasa bu sayımla karşılaştırılır. Kasiyer yalnız son kapanan günün sayımını girer, daha
  eski günler yetkili onayı ister.
- "Vardiya devri" düğmesinin adı "Kasayı devret" oldu ve sadeleşti: sayım toplam tutarla açılır, devralan tek dokunuşla
  seçilir, PIN alanı yalnız devralan seçilince görünür; devralan seçilmezse düğme "Ara sayımı kaydet" olur.

## 0.6.1 (1 Aralık 2026)

- Eski kasa programının adı ve uyarıları ekranlardan kalktı: Raporlar'da ve AsilPOS Uzaktan'da AsilPOS'tan önceki günler
  sıradan geçmiş gün olarak görünür (gün ayrıntısında en çok "AsilPOS öncesi" yazar); "Tarih seç" ipucu, kaynak notları ve
  "indirim bilinmiyor" yazıları gitti, bilinmeyen indirim yerine "—" görünür. Yönetim › Site ve Asil paneli'ndeki eski dönem
  bölümü ve düğmesi de kalktı; geçmiş günler arka planda eskisi gibi iner. Geçmiş günlerin rakamları değişmedi.
  Daha önce yazılmış denetim kayıtlarındaki eski ad da Denetim kaydında "AsilPOS öncesi günler" diye görünür; Ürünler'de yalnız
  eski günlerden oluşan, ayı tam kapsamayan aralıkta "liste yok" yazılmaz, sessiz "—" görünür.

## 0.6.0 (1 Aralık 2026)

- Sitesi olmayan bir şubeye kurulan kasa L'Affogato'nun menüsü, masa planı ve karaokesi olmadan açılır: tek "Salon" ve 8
  masa, menü Asil yönetim panelinden gelir; fişin altında site adresi yazmaz.
- Siteye bağlı olmayan kasada online sipariş sekmesi ve karosu, masa QR'ı, site kartları ve sitenin sözü geçen ipuçları
  görünmez (Genel bakış, Raporlar, Seçenekler, Ayarlar, Araçlar; AsilPOS Uzaktan'ın menü ekranı da). Tuzla ve Marina'da
  hiçbir şey değişmez.

## 0.5.0 (1 Aralık 2026)

- Önceki bir sürüme bilerek dönülebilir: kasada Yönetim › Ayarlar ve yedek › Sürüm ve güncelleme › "Önceki sürüme dön",
  AsilPOS Uzaktan'da şubenin Kasa sekmesindeki Sürüm kartı. Son 10 sürüm notlarıyla listelenir; dönüş yalnız gün kapalıyken,
  veritabanı ve menü kaynağı uyumluysa yapılır, önce yedek alınır, kim, ne zaman ve neden kayda yazılır. Onay penceresi
  şubenin adını söyler; Merkez'e bağlı kasa 30 dakikada Merkez'e ulaşamazsa dönüş başlamaz, yapılmayan dönüş hemen kayda düşer.
- Dönülen sürüm sabitlenir: otomatik güncelleme o sürümde kalır, "Sabitlemeyi kaldır" ile yeniden açılır. Kasada "Sürümü
  sabitle" de var.

## 0.4.1 (1 Aralık 2026)

- Menüsünü Asil yönetim panelinden alan kasa, bunu bilmeyen eski bir sürüme geçmez: güncelleme, Merkez'den gönderim,
  AsilPOS Uzaktan'daki "Gün sonu al ve güncelle" ve kurulum dosyası böyle bir sürümü kurmaz, nedenini Türkçe yazar.
  Menüsü siteden gelen kasada hiçbir şey değişmez.

## 0.4.0 (1 Aralık 2026)

**Asil yönetim paneliyle çalışma**
- Menü Asil yönetim panelinden de alınabilir; şube kipi (site, karma, panel) ve geçiş için kuru çalıştırma raporu, yedek ve
  geri dönüş hazır. Panel menüyü değiştirince kasa bunu kısa sürede öğrenir.
- Panelden kaldırılan ürünler kasadan da kalkar: Yönetim'de Kaldırılanlar listesi ve "Menüyü yenile".
- Sitede açılan yeni ürün kasaya bir iki dakikada düşer; telefondan ürünün adı ve fiyatı değiştirilebilir.

**Gün sonu ve ödeme**
- Gün sonu üç adımda: kasayı say, devredecek nakdi seç, günü kapat. Sonunda özet ve teslim fişi gelir.
- Gün sonundan sonra yazarkasa fişinin fotoğrafı kasa bilgisayarından da eklenebilir.
- Yemek kartı telefondan alınıyorsa kasa onay sorar; Ödeme türleri'nde "Telefondan" ya da "POS'tan" seçilir, POS'tan seçilince
  ödeme cihaza gider.
- Geçmiş günlerin adisyonlarını görmek rapor yetkisi ister. Pavo gün sonunu almayacaksa kart slibi satırı görünür.
- Yazarkasada eşlenmemiş KDV oranı cihazdan kendiliğinden eşlenir; fişlerde başlıklar, ürün adları ve tutarlar daha okunaklı.

**AsilPOS Uzaktan**
- Şube şube son sipariş ve son gün sonu saati görünür (Tuzla ve Marina ayrı satırlarda).
- Bekleyen bir işlem yanlış yapıldıysa aynı düğmeyle geri alınır; Satışta düğmesi kilitlenmez.
- Raporlar'da AsilPOS öncesi günler için ipucu çıkar; satışsız bir AsilPOS günü eski ModPOS gününü gizlemez.
- Şube seçilir, "Tümü" şubelerin toplamını gösterir; açılış ekranı ve ana ekran simgesi AsilPOS.

**Kasa ve kurulum**
- Kasa bilgisayarı modu: AsilPOS duvar kâğıdı, güç ve bildirim ayarları tek anahtarla; uyarı sesleri yalnız bilgisayarın
  hoparlöründen çalınabilir.
- İnternet kesilince kalıcı bir "İnternet yok" şeridi görünür; online siparişin aşaması kuyrukta bekler, kasa saati geriyse gün
  açılmaz.
- ModPOS dönemi kendiliğinden iner; Raporlar › Ürünler'de ModPOS döneminin ürünleri ay ay görünür.
- Daha hızlı ve markalı açılış ekranı; kurulum hiçbir şey sormaz, yeni sürümü kendisi alır.
- Yeni renkler ve kartlar: zemin sis beyazı, sitenin turuncusu ve gecesi.

## 0.3.0 (26 Kasım 2026)

- Token kablolu yazarkasa; yemek kartı ödemesi cihaza gider; tek düğmeyle kurulum.
