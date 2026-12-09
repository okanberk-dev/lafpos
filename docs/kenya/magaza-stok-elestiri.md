> **Ek (çalışma belgesi).** `magaza-stok-tasarim.md`'nin koda karşı eleştirisi. Önerilerin plana nasıl girdiği
> `docs/09-KENYA-PERAKENDE.md` §4 "Dalga 2b"de.

# Eleştiri: "mağazada panelin farkı, barkodla sayım, Kenya'da isteğe bağlı fatura bağlantısı" tasarımı

9 Aralık 2026. Yalnız okuma; hiçbir depoda dosya değişmedi, dal değişmedi, test koşmadı.
Sınanan: `tasarim.md` (bu klasör) ve plan `docs/09-KENYA-PERAKENDE.md` (dal
plan dalı, `8821480`). Kod: panel `panel deposu` (çalışma ağacı `kp8-gun-para-birimi`; tip
kuralları `git show is-turu-ekranlari:…`), kasa `kasa deposu` (çalışma ağacı `para-metinleri`). Satır numaraları
"tasarım:" ile başlıyorsa `tasarim.md`'nin, "plan:" ile başlıyorsa planın satırıdır.

## Kısa sonuç

Tasarımın ana kararı (defter kasada, sayım panelde belge) savunulabilir; ama dört yerde veri kaybı ya da çift sayım
üretiyor, bir yerde koddaki kimlik modeliyle çelişiyor ve sahibin iki sözünden ikisini de eksik karşılıyor.

- **Veri (yüksek):** (1) panelden gelen mal kabul ve stok çıkışı kasaya "uygulandığı an" tarihiyle yazıldığı için, sayım
  sırasında ya da hemen öncesinde gelen mal **iki kez** sayılır; (2) kasada karşılığı olmayan ürünlü onaylı sayım sonsuza
  dek bekler, iptal edilemez ve tek açık sayım kısıtıyla şubenin bütün sonraki sayımlarını kilitler; (3) "Bitir"den sonra
  gelen çevrimdışı okutmalar atılır ve "Sıfırla" o ürünleri sıfırlar.
- **Sahibin sözü (yüksek):** "kendileri isterlerse ekleyebilsinler" karşılanmıyor: kart yalnız "hangi yazılımı
  kullanıyorsunuz" kaydeder, düzenleyen L'Affogato'nun yöneticisidir, gerçek ekleme (KP-54) Dalga 5'te koşullu.
- **Kodla çelişen (orta):** panel kasayı **şube başına tek anahtarla** tanır; tasarımın "ilk çeken kasanın anahtarı,
  başka kasa 409" koruması hiçbir durumu ayırmaz. "Müdür ve personel yalnız kendi şubesine" iddiası şubesiz personelde
  yanlış; "Tümü"de ekran kapısı serbest ve yazma hedefi Tuzla.
- **İlk açılış kümesi kendi içinde tutarsız:** KP-53 kümede, bağımlı olduğu KP-23 "açılışı beklemeyenler"de.

## Tasarımın sağlam olan yanları (kısa)

Kafe sayımına dokunmaması (ayrı ekran, ayrı tablo), Tuzla ve Marina'nın bağlantı yanıtına alanı yalnız belgesi olan
şubede eklemesi, "Tümü"de mağaza ekranlarını gizlemek için yeni işaret gerektiğini görmesi (gerçekten de
`tipKosuluTutar` tip yokken her zaman `true` döner: `git show is-turu-ekranlari:src/lib/sube-tipi.ts` 513-518), olay
temelli toplama (ezme yok), kör sayımı ilke yapması, Paraşüt'ün KES ile neden bağlanamayacağını ve eTIMS'in ayrı
olduğunu açıkça yazması, `branch_settings`'te yeni grubun göç istemediği (`schema.ts:3737-3760`, `value` ve `secrets`
jsonb) doğru.

---

## Bulgular

### Y1 (yüksek, d) Panelden gelen mal kabul ve çıkış sayımda çift sayılır

**Kanıt.** Hareket "yazıldığı an" tarihini taşır, geriye tarih yok (tasarım:335-336); panel kasaya itmez, kasa belgeyi
bağlantı sorusunda, en geç 10 dakikada (kasa `server/sync/baglanti-dagitim.ts:65` `PULL_MS = 10 * 60_000`), kasa
kapalıysa saatler sonra çeker (tasarım:161-163). Beklenen = t*'daki bakiye, t* = ürünün ilk okutulduğu an
(tasarım:166-168). Tasarım "açıkken mal kabul ve çıkış yapılabilir (t* kuralı onları ayırır)" diyor (tasarım:181-182) ve
uygulamadaki yeniden hesabın hiç tutmayamayacağını varsayıyor (tasarım:221-222).

**Senaryo.** 11:00'de koli gelir, personel panelde mal kabulü okutup 11:02'de "Tamamla"r. Başka biri 11:05'te rafta o
ürünü okutur (t* = 11:05; yeni gelen 12 adet de rafta, sayılır). Kasa mal kabulü 11:09'da uygular (hareket `at` =
11:09 > t*). Bitişte kasa: beklenen(11:05) = şimdiki bakiye − 11:05'ten sonraki hareketler = mal kabulsüz bakiye; sayılan
mal kabullü. Fark = +12, onaylanır, `sayim` +12 yazılır. Mal kabulün +12'si de duruyor: stok **24 fazla**. Ürün bir kez
okutulduysa ilk = son okutma; ±2 dakikalık pencere (11:03-11:07) 11:09'u kapsamaz, "hareket gördü" işareti de yanmaz.
Stok çıkışında aynısı ters yönde (hasarlı mal iki kez düşer). Kasa çevrimdışıyken bekleyen mal kabul belgesi varken
sayım sonucu hesaplanırsa da aynı.

**Öneri.** Panel belgesinin hareketi kasada **iki zamanla** yazılsın: `at` (yazıldığı an, denetim için) ve `etkin_at`
(fiziksel an: panelin `onaylandi_at`'i, kasanın saatine çevrilmiş). Beklenen(t*) hesabı panel kaynaklı hareketlerde
`etkin_at`'e baksın. Ek olarak: kasa bir sayım sonucunu hesaplamadan önce eldeki `onaylandi` mal kabul ve çıkış
belgelerini uygulasın (aynı çekimde sıralama: önce kabul ve çıkış, sonra sayım sonucu). Kabul ölçütüne test: "sayım
açıkken tamamlanan ve t*'dan sonra uygulanan mal kabul farka girmez".

### Y2 (yüksek, d) Kasada olmayan ürünlü onaylı sayım şubeyi kalıcı kilitler

**Kanıt.** Onaylı satırlardan biri kasada yoksa belge bütünüyle bekler, yarım uygulama yok (tasarım:222-223); onaydan
sonra iptal yok (tasarım:224-225); tek açık sayım kısmi tekil dizini `onaylandi`'yı da kapsar (tasarım:292-293). Kasa,
panelden menüde olmayan kalemi hiç ürün olarak açmaz: "Hiç gelmemiş ve şubenin menüsünden kaldırılmış kalem için ürün
açılmaz" (kasa `server/sync/panel-menu.ts:634-636`, `if (!i.onMenu) continue;`).

**Senaryo.** Satışa henüz çıkarılmamış (menüde değil) ama rafta ya da depoda duran ürün sayılır; satır "kasada yok"
listesine düşer ama onay varsayılanı "onay" (tasarım:211-212). Onaylanır; ürün hiç kasaya inmeyeceği için belge
`onaylandi`'da kalır. Yeni sayım açılamaz, belge iptal edilemez. Tek çıkış yolu veritabanına elle müdahale.

**Öneri.** "Kasada yok" satırı onaylanamasın (karar zorunlu "ret" ya da satır kapsam dışı), ya da kasa bu satırları
"uygulanmadı" diye bildirip kalanı uygulasın ve panel bunları ayrı listede göstersin. En azından `onaylandi` ama
uygulanmamış belgeye yöneticinin nedenli "geri çek" eylemi olsun (stoğa etkisi yok, denetim kaydında). Kabul ölçütü: "menüde
olmayan ürünlü sayım şubeyi kilitlemez".

### Y3 (yüksek, d) Bitişten sonra gelen okutmalar atılıyor, "Sıfırla" o ürünleri sıfırlıyor

**Kanıt.** "Bitişten sonra gelen olay reddedilir ve cihazda 'Sayım bitti, bu okutmalar yazılmadı (N)' diye kalır"
(tasarım:398-399). Bitiş öncesi tek güvence, yetkilinin "Bütün sayanların göstergesi 0 mı?" sorusu (tasarım:397-398).
Tam sayımda sayılmayanlar "Değiştirme" ya da "Sıfırla" ile kapanır (tasarım:212-214).

**Senaryo.** Depoda sinyal yok; bir telefonda 300 okutma kuyrukta. Yönetici salonda "Bitir"e basar (soruya "evet" der,
çünkü öbür telefonu göremez). Depodaki ürünler "sayılmayan" görünür; tam sayımda yönetici "Sıfırla" seçer; depodaki
gerçek stok defterden silinir. Telefon bağlanınca okutmalar reddedilir: veri kalıcı kaybolur.

**Öneri.** Panel sayıma katılan cihazları ve her cihazın son gönderim anını zaten bilir (`cihaz`, `sunucu_zamani`
sütunları, tasarım:308-311): "Bitir" penceresi "Depo-telefon-2 son 14 dakikadır göndermedi, 0'dan fazla okutması olabilir"
desin. Bitişten sonra gelen olay atılmasın: belge `incelemede` ya da `kasada` iken gelen olay "geç gelen" diye yazılıp
belge kendiliğinden `kasada`'ya dönsün (kasanın farkı yeniden hesaplanır; "Saymaya devam" zaten bu yolu var,
tasarım:216). Yalnız `onaylandi`'dan sonra gelen olay reddedilsin.

### Y4 (yüksek, a) "Kendileri isterlerse ekleyebilsinler" karşılanmıyor

**Kanıt.** Kart yalnız bilgi ve seçim: "Kullandığınız muhasebe yazılımını seçin; bağlantısı yazılınca burada
açabilirsiniz" (tasarım:482-484); kartı bugün yalnız yönetici, yani L'Affogato'nun panel yöneticisi düzenler
(tasarım:489; panel `src/lib/roles.ts` `yonetim: ["admin"]`). Gerçek ekleme KP-54'te: Dalga 5, koşullu, P3, P4, KP-20 ve
belki KP-34'e bağlı (tasarım:620). Plan değişikliği bunu "fatura bağlantısı … kartı" diye karşılanmış gibi yazıyor
(tasarım:538-540). Ayrıca Paraşüt Kenya'da kalıcı kilitleniyor (KP-51a, tasarım:492-495) oysa sahip Paraşüt'ü de
"isterlerse ekleyebilecekleri" şeyler arasında saydı.

**Neden önemli.** Sahibin iki isteğinden biri "olmasın" (zaten tutuyor), öbürü "ekleyebilsinler". Tasarım ikincisini
ileriye, koşula ve başka kişinin yetkisine bırakıyor; ilk açılışta mağazanın "ekleyebileceği" hiçbir şey yok.

**Öneri.**
- Sahibe açık cümleyle söylensin: "Bugün Kenya'da eklenebilecek hazır bağlantı yok; Paraşüt KES ile çalışmadığı için
  Kenya'da hiç açılamaz. Ekleme bir geliştirme işidir (KP-54)." Paraşüt kilidi S1'in yanına soru olarak girsin, sessiz
  kural olarak değil.
- Mağazanın gerçekten "kendisi" yapabileceği tek şey veri çıkarmaktır: KP-50 (muhasebeci için aylık Excel) Dalga 4'ten
  ilk açılışın hemen arkasına alınsın; "isterlerse ekleyebilsinler"in ilk karşılığı bu olur.
- "Hangi yazılımı kullanıyorsunuz" seçim listesi ürüne yazılmasın (F1); soru S3 olarak sahibe gitsin.
- KP-54'ün kabul ölçütüne "bağlayan ve ayıran şubenin kendi yetkilisi" yazılsın (KP-34'e bağımlılık koşul değil şart).

### O1 (orta, c ve g) Kasa anahtarı şube başınadır: "başka kasa 409" koruması çalışmaz, `?sube=` tehlikeli

**Kanıt.** Panel "Anahtarlar az (şube başına bir)" (panel `src/server/asilpos/branch.ts:137`); "Her AsilPOS kasasının
kendi imza anahtarı vardır … kasanın şubesini panel anahtardan bulur" (`branch.ts:20-23`); iki şubenin anahtarı aynıysa
ikisi de kullanılmaz (`branch.ts:24-25`, `:69-75`). Kasanın bağlantı sorgusunda kurulum kimliği yok: yalnız `sube`,
`uygulanan`, `psurum`, `pdurum`, `ksurum`, `kbuild` (panel `src/app/api/panel/pos/baglanti/route.ts:91-99`). Tasarım
"Belgeyi ilk çeken kasanın anahtarı belgeye yazılır; başka kasa anahtarı 409 alır" (tasarım:170-171), sütun
`kasa_anahtari` (tasarım:287), hata kodu `baska_kasa` (tasarım:367); uçlar `?sube=` taşıyor (tasarım:360-365).

**Sorun.** Aynı şubede iki bağımsız kasa sunucusu aynı anahtarı taşır: ikisi de belgeyi çeker, ikisi de kendi defterine
uygular, `baska_kasa` hiç tetiklenmez. Başka şubenin kasası belgeye zaten ulaşamaz (anahtarı başka). Yani sütun hiçbir
durumu ayırmıyor. Sütuna "anahtar" yazılırsa (adından anlaşılan) sır düz metin olarak belge tablosuna girer; bugün
anahtarlar `branch_settings.secrets`'ta şifreli. `?sube=` ile şube seçen bir uç yazılırsa (bugünkü kural "imzadaki kasa
anahtarının şubesi, sorgudaki `sube` değil", `baglanti/route.ts:38-39`, `:51-52`, kasa `docs/03-ENTEGRASYON.md` §4c "panel şubeyi
anahtardan tanır, sorgudaki yalnız denetimdir") franchise kasasının anahtarı başka şubenin belgesini okuyabilir.

**Öneri.** `kasa_anahtari` yerine kasanın kurulumda ürettiği rastgele, sır olmayan `kasa_kimligi` (sorguda, imzaya
girer); "ilk çeken sahiplenir" bununla. Sözleşmeye (KP-45) açık satır: "üç uç şubeyi yalnız imzadaki anahtardan bulur;
sorgudaki `sube` yalnız denetimdir, uyuşmazsa 409 `wrong_branch`". KP-46 kabul ölçütüne: "Marina'nın anahtarıyla
`?sube=nairobi` istek Kenya'nın belgesini almaz".

### O2 (orta, a ve c) "Kasa bilgisayarına dikkat ederken": kasada sayım tamamen kalkıyor, kiosk gerçeği yok sayılmış

**Kanıt.** Tasarım kasada sayım ve mal kabul ekranını kaldırıyor ve "kasa bilgisayarı da paneli tarayıcıda açıp USB
okuyucuyla sayabilir" diyor (tasarım:21-26, 50-52, 118). Kasa penceresi kiosk Chrome'dur: "adres çubuğu ve sekme yok;
kasiyer başka siteye geçemez" (kasa `docs/05-KASA-BILGISAYARI.md:344`), kısayol "Chrome'u kiosk açar" (`:266`), çıkış
Alt+F4 ve "personelin bunu kullanmaması için Windows'ta ayrı bir standart" hesap (`:421`). Müşteri ekranı açılınca odak
kasa penceresine döner (`:285`).

**Sorun.** Okunuş B ("kasa bilgisayarında okuyucuyla sayıyorlar") tasarımın dediği gibi "değişmeden" karşılanmıyor:
personel kiosktan çıkıp ayrı tarayıcıda panele kendi panel hesabıyla (e-posta + parola, panel `schema.ts` `users.email`
`notNull().unique()`) girmeli. İnternet yokken mağaza ne sayabilir ne mal kabul yapabilir; tasarım bunu risk tablosuna
bile yazmıyor (yalnız "kasa kapalıysa bekler" var, tasarım:670).

**Öneri.** İki yoldan biri plana girsin: (a) kasada Yönetim › Stok'ta "Okuyucuyla say" düğmesi: kasanın kendi ekranı
okutmaları aynı panel belgesine imzalı uçla, giden kutusundan olay olarak yollar (aynı olay modeli, aynı kimlik kuralı;
internet yokken kuyrukta bekler). Ya da (b) kasada "Panelde sayım" düğmesi panelin sayım sayfasını müşteri ekranı gibi
ayrı profilli bir pencerede açar. Seçim sahibe sorulsun: "Sayımı telefonla mı, kasa bilgisayarındaki okuyucuyla mı
yapıyorlar?" (keşif raporu `kesif-panel-stok.md` §7 bunu sormayı önermişti; tasarım soruyu düşürdü).

### O3 (orta, a) "Ladmin sayfasına da bak" stokla daraltılmış: mağazanın panel deneyimi bütün olarak taranmamış

**Kanıt ve eksikler.**
- Ürün ve fiyat ekranları yalnız yönetici: `Ürünler & kârlılık` ve `Fiyatlar` `roles: ["admin"]` (`git show
  is-turu-ekranlari:src/components/panel/nav.ts` 382, 384), sayfa `requireAdmin` (`src/app/panel/urunler/page.tsx:70`).
  Kenya'nın müdürü kendi mağazasının fiyatını değiştiremez, alış maliyeti giremez (`muhasebe.oku` yalnız admin,
  `roles.ts`); bunu L'Affogato'nun yöneticisi yapar. Tasarımın §2.1 tablosu kimin yapacağını yazmıyor.
- Telefon alt menüsü: perakendede personelin yedekleri Zayi, Kontrol, Vardiya (`nav.ts` 701-708). KP-49 Zayi'yi
  perakendede kapatınca (tasarım:600) personel ve müdür menüsünde hücre boşalır; mağazanın telefondaki ana işi olan
  "Sayım" alt menüde hiç yok. `BOTTOM_SPARES` hiçbir görevde geçmiyor.
- Panelin kabuğu (giriş, menü, "bu şubede kullanılmıyor" kartı, çıkış koruması penceresi) Türkçe; tasarım yalnız yeni
  sayfalara iki dilli tablo koyuyor (tasarım:416-417). Kenya personeli sayıma Türkçe giriş ekranından ve Türkçe menüden
  ulaşacak; KP-34 ilk açılışta değil.
- Kafe ürünlerini gösteren Ürünler, Fiyatlar ve Analiz (plan:69 "bilinen açıklar") yalnız KP-53'ün görünürlük testine
  bırakılmış; mağazanın Bugün ekranında ne göreceği (sepet ortalaması, kalem başına satış, tükenen ürün) hiç yok.

**Öneri.** Ayrı, küçük bir görev: "Perakende şubede panelin her açık ekranı: kim, ne görür, ne yapar" tablosu (rol ×
ekran, Kenya şubesi seçili), çıktısı görev satırları. KP-48/KP-49'un kabul ölçütüne: "perakende şubede personel ve müdürün
alt menüsünde Sayım var, boş hücre yok (test)". S2'ye "ürün ve fiyatı da Kenya'nın müdürü mü yönetecek?" eklensin.

### O4 (orta, c) Kör sayım iddiası tasarımın kendi görevleriyle çelişiyor

**Kanıt.** "Panelde beklenen zaten yoktur (kasa onu ancak bitişte hesaplar)" (tasarım:197-198) ve A seçeneğinin artısı
"kör sayım kendiliğinden (beklenen panelde yok)" (tasarım:140). Ama KP-24 panelde stok ekranı kurar (tasarım:584) ve
KP-23'ün barkodla bulması "son bilinen stok" gösterir (tasarım:583); "Fiyat sorma: rafta telefonla panelin ürün ekranında
okut" (tasarım:115). Ürün ekranı bugün yalnız yönetici (O3). Satış ekranında adet gösterilmiyor (tasarım:581).

**Sorun.** Ya ürün ekranı personele açılır (o zaman "son bilinen stok" kör sayımı deler ve maliyet gizlenmeli), ya açılmaz
(o zaman §2.2'deki "rafta fiyat sorma" personel için yoktur). Ayrıca satış ekranında ve rafta stok göstermemek
perakendede "mavisi var mı?" sorusunu yanıtsız bırakır; tasarım bunu §1.1'de "ürün bulma (fiyat ve stok sorma)" diye
sahibin isteğine sayıp sonra her yerde gizliyor.

**Öneri.** Kör sayımı yalnız **açık sayım sırasında ve sayan kişinin ekranında** uygula: KP-23'ün stok sütunu ve kasadaki
ürün bulma stok gösterir, ama sayım açıkken personelin hesabında gizlenir (sayımın kapsamındaki ürünlerde). Yetki
tablosuna KP-23 satırı (kim açar, kim stok görür, kim maliyet görür) eklensin. Bu bir ürün kararı: sahibe "kasiyer
rafta/satışta stok görsün mü?" diye sorulsun.

### O5 (orta, b ve g) "Tümü"de ekran kapısı serbest, yazma hedefi Tuzla

**Kanıt.** `ekranKapaliHatasi`: "Kütükte olmayan şube ve 'Tümü' serbest (asıl doğrulamayı eylemin kendisi yapar)"
(`git show is-turu-ekranlari:src/server/ekran-tipi.ts`, satır 27); "Tümü" seçiliyken yeni kaydın hedefi varsayılan
şube, Tuzla (`src/server/branch-scope.ts:51-56`, `:120` `writeId: scope === ALL_BRANCHES ? DEFAULT_BRANCH_ID : scope`). Tasarım eylemleri "`ekranAcikOlmali` ile perakende şubede açık" sayıyor (tasarım:345-346); `yalnizSubede` yalnız
menüyü gizliyor (tasarım:244-245).

**Sorun.** "Tümü"deki bir yönetici adresi doğrudan açar ya da eski sekmeden "Sayım aç"a basarsa belge Tuzla'ya açılır;
Tuzla'nın bağlantı yanıtına `stok` girer ("bayt bayt aynı" bozulur), Tuzla'nın kasası alanı yok sayar ama belge açık
kalır.

**Öneri.** Mağaza eylemlerinin hepsi şubeyi belgeden (ya da açılışta açıkça verilen şubeden) alsın ve "şube perakende
değilse ya da kapsam Tümü ise UserError" kuralını kendisi uygulasın; `writeId`'ye hiç düşmesin. KP-46 kabul ölçütüne:
"Tümü seçiliyken hiçbir mağaza eylemi kayıt açmaz; kafe şubesine stok belgesi açılamaz (test)".

### O6 (orta, g) Şubesiz personel serbest: "yalnız kendi şubesine" iddiası eksik

**Kanıt.** "Yönetici, şubesiz personel ve şubesi pasif personel serbest" (panel `src/server/branch-scope.ts:101`);
`lockedBranch` kişide şube yoksa `null` döner (`:74-80`). `roles.ts` `sube.tumu` açıklaması: "müdür ve şubesi seçilmiş
personel şubesine kilitli". Tasarım "müdür ve personel yalnız kendi şubesine" diyor (tasarım:345-346).

**Sorun.** Kenya personeline şubesi seçilmeden hesap açılırsa "Tümü"yü ve Tuzla'yı seçebilir; L'Affogato'nun kasa
raporları ve personel tarafı görünür.

**Öneri.** KP-53'e kural: ülkesi TR olmayan ya da perakende şubenin personeli şubesiz kaydedilemez (kullanıcı formunda
ve sunucuda); mağaza ekranları şubesi kilitli olmayan personele açılmaz. Tarama testine "şubesiz personel" durumu girsin.

### O7 (orta, d) "Sıfırla" uygulama anında sıfıra çekerse bitişten sonraki mal kabulü siler

**Kanıt.** Kasa "sıfırlanan her ürün için bakiyeyi sıfıra getiren hareket" yazar (tasarım:219-220); oysa sonuç bitiş
anındaki bakiyeyi taşıyor (`sayilmayanlar [urunId, beklenen]`, tasarım:364).

**Senaryo.** Akşam tam sayım biter, P sayılmamış. Sabah P'den 20 adet mal kabul uygulanır. Öğlen yönetici "Sıfırla" ile
onaylar; kasa P'yi sıfıra çeker, sabahki 20 adet defterden gider.

**Öneri.** Sıfırlama hareketi delta olsun: `−beklenen(bitiş)` (sayılan satırlardaki fark gibi). Metin "Bakiye bitiş
anındaki miktar kadar düşer; bitişten sonraki giriş ve satışlar korunur" desin. Test: "bitişten sonra gelen mal kabul
sıfırlamada kaybolmaz".

### O8 (orta, e) İlk açılış kümesi ve bağımlılıklar tutarsız; iki görev tek PR'a sığmaz

- KP-53 ilk açılış kümesinde (tasarım:640) ve KP-23'e bağımlı (tasarım:601); KP-23 ise planda "Açılışı beklemeyenler"de
  (plan:469) ve tasarım bunu değiştirmiyor (tasarım:652). Ya KP-23 kümeye girer ya KP-53'ün KP-23 bağı düşer.
- "Açılış sayımı işareti yalnız kasanın defteri boşken sunulur" (tasarım:181) panelin kasanın defterini bilmesini ister;
  bu bilgi KP-24'te (kümede değil) ya da sonuç bildiriminde gelir. Panel açılış işaretini neye bakarak sunacak, yazılı
  değil.
- KP-17'nin bağımlılığı "KP-8, KP-16" kaldı (tasarım:582); KP-16 artık (b)'yi de içeriyor ve (b) KP-22 ile KP-45'i bekliyor
  (tasarım:581). İade için yalnız defter (KP-16a) gerekir: KP-17 → KP-16a yazılsın, kritik yol gereksiz uzamasın.
- KP-23 "son bilinen stok" gösterir ama KP-24'e bağımlı değil (tasarım:583).
- KP-48 (L) tek PR'da: liste, okutma, çevrimdışı kuyruk, saat farkı, dosyadan yükle, bitir, 10.000 satırlık inceleme ve
  onay, iptal, iki dilli metin, menü işareti, e2e (tasarım:599). En az üçe bölünmeli: (a) okutma + kuyruk, (b) bitiş +
  inceleme + onay, (c) dosyadan yükle. KP-46 (M) göç + durum makinesi + bütün eylemler + üç imzalı uç + bağlantı alanı +
  409: (a) model ve eylemler, (b) kasa uçları.
- KP-24'ün yeni ucu (`POST …/stok/ozet`, tasarım:584) KP-45'in sözleşme listesinde yok (tasarım:596).

### O9 (orta, d) Kuyruk sunucu eylemiyle boşaltılırsa yeni yayında takılır

**Kanıt.** Olaylar "sunucu eylemleri" ile yazılıyor (tasarım:343); sayfa saatlerce açık kalacak, çevrimdışıyken yeniden
yüklenemiyor (tasarım:400-401). Panel Vercel'de (`vercel.json`); depoda sürüm kayması için bir işleyici bulamadım
(`skew`, `Failed to find Server Action` araması boş). Vercel'in Skew Protection ayarı depodan görünmüyor: **doğrulanmadı**.

**Sorun.** Sayım sürerken main'e giren her birleşme yeni yayın demek; eski sayfanın eylem kimliği geçersiz kalırsa kuyruk
boşalmaz, gösterge "bekliyor"da kalır.

**Öneri.** Olay yazımı sabit sözleşmeli bir yol işleyicisiyle olsun (`POST /api/panel/magaza/sayim/[id]/olaylar`, oturum
çerezi + `requireCan`), sunucu eylemi değil; istemci 404/400'de sayfayı (kuyruk IndexedDB'de kalarak) yenilesin. Kabul
ölçütüne: "sayım sırasında yeni yayın kuyruğu kaybettirmez".

### O10 (orta, d ve e) Kasadan panele "uygulanamadı" ve "bekliyor" bildirimi yok

**Kanıt.** "tutmazsa belgeyi uygulamaz, panele 409 ile döner, belge `kasada`'ya düşer" (tasarım:221-222): istekleri kasa
başlatır, panel kasadan 409 alamaz. §3.5'te yalnız `sonuc` ve `uygulandi` uçları var (tasarım:363-365). "Belge
bütünüyle bekler" durumu yalnız kasanın denetim kaydına gidiyor (`stok.belge_bekliyor`, tasarım:389); panel neden
beklediğini bilmez. Kasa eski sürümdeyse belge sonsuza dek `kasada` kalır; panel kasanın sürümünü zaten alıyor
(`ksurum`, `kbuild`, `baglanti/route.ts:98-99`) ama tasarım kullanmıyor.

**Öneri.** Üçüncü bildirim: `POST …/stok/belge/durum` (`bekliyor` + neden: `urun_yok`, `yeniden_hesap`); panel belgede
"Kasa bekliyor: 3 ürün kasada yok" der. Panel, kasanın derlemesi stok belgesini bilmiyorsa "Kasaya gönder"i "Kasanın
sürümü bunu desteklemiyor" diye göstersin.

### O11 (orta, g) KP-54'te kimlik bilgisi ve franchise verisi

**Kanıt.** Tasarım "şube başına şifreli saklanır (Paraşüt'ün `secret-box` kalıbı), başka şubeye sızmaz" diyor
(tasarım:490-491). Paraşüt'ün sırrı `AUTH_SECRET`'tan türeyen tek anahtarla şifreli (`kesif-fatura.md` §1.5,
`src/server/parasut/config.ts:97`); Paraşüt'ün 18 eyleminin hepsi `requireAdmin` (`kesif-fatura.md` §1.6).

**Sorun.** "Şube başına" yalnız kaydın yeridir, şifreleme panel geneli tek anahtar. Madame Coco ayrı bir şirket
(franchise, plan karar 4); kendi muhasebe hesabının belirteci L'Affogato'nun panelinde durur ve L'Affogato'nun her
yöneticisi o hesapla eşitleme başlatabilir, faturalarını görebilir. Kimin OAuth uygulaması (Asil'inki mi, mağazanınki
mi), "ayır"ın sağlayıcıda belirteci iptal edip etmediği yazılı değil.

**Öneri.** KP-54'ün kabul ölçütüne: bağlayan ve ayıran şubenin kendi yetkilisi; belirtecin her kullanımı işlem
geçmişinde; L'Affogato yöneticisinin o şubenin muhasebe verisine erişimi sahibin açık kararı (S2'ye ekle); "ayır"
sağlayıcıda belirteci iptal eder; sır `branch_settings.secrets`'ta (zaten var) ve yedeğe girmez.

### D1 (düşük, c ve b) CSP: "eklenmezse çalışmaz" koşullu; değişiklik bütün panele yayılıyor

**Kanıt.** Tam politika `CSP_ENFORCE=1` olana dek Report-Only (panel `src/lib/csp.ts:15-17`, `next.config.ts:11-14`);
`script-src` `["'self'", "'unsafe-inline'"]` (`csp.ts:99`) ve `tests/csp.test.ts:25,115,189` bunu sabitliyor. Tasarım
"Eklenmezse iPhone'da kamerayla okutma çalışmaz" diyor (tasarım:260-262).

**Öneri.** Cümle "CSP uygulanıyorsa (CSP_ENFORCE=1)" diye düzeltilsin. `'wasm-unsafe-eval'` yalnız mağaza yollarına
verilsin (`next.config.ts` `headers()`'ta `/panel/magaza/:path*` için ayrı politika); Tuzla ve Marina'nın ekranlarının
politikası değişmesin.

### D2 (düşük, b) Bağlantı yanıtı için her şubeye her 10 dakikada ek sorgu

**Kanıt.** `stok` alanı "yalnız şubede en az bir stok belgesi varken" (tasarım:358-359); bunu bilmek için Tuzla ve
Marina'nın sorusunda da sorgu gerekir. Bugünkü ek alanlar okunamazsa alan gitmez, yanıt yine döner
(`baglanti/route.ts:108-118`).

**Öneri.** Sorgu yalnız `businessType = perakende` şubede yapılsın (şube zaten okunuyor, `route.ts:88`); okunamazsa alan
gitmesin. Altın test "Tuzla'nın yanıtı aynı" yanında "Tuzla'nın sorusunda stok tablosu okunmaz" da denetlesin.

### D3 (düşük, c) "Bugünkü durum: ilk yarısı KP-10 ile zaten tutuyor" henüz canlıda değil

**Kanıt.** `is-turu-ekranlari` `origin/main`'e birleşmedi (`git merge-base --is-ancestor` olumsuz); `origin/main`
(`35d7ad2`) üzerinde `src/lib/sube-tipi.ts` yok. Tasarım:65-66 "bugünkü durum" diyor.

**Öneri.** "KP-10 (#438) birleşince" diye yazılsın; KP-51'in bağımlılığı zaten KP-10, o doğru.

### D4 (düşük, a) Öbür "fatura" yüzeyleri envantersiz

**Kanıt.** Kenya şubesinde bugün açık kalan Türk fatura işleri: Faturalar ve Tedarikçiler (P3 kapatacak, plan:436),
kasa raporundaki fotoğraftan fiş, e-Arşiv, yazarkasa Z okuma (tip kapısı yok, `kesif-fatura.md` §1.7), muhasebe paketi
(P6). `kurumsal` ("şirketlere faturalı satış") ev ve yaşamda varsayılan açık (plan:282).

**Öneri.** KP-51'e bir tablo: her fatura ve muhasebe yüzeyi, Kenya'da durumu, kapatan görev. `kurumsal`'ın varsayılanı
S1'in yanıtına bağlansın (tasarım bunu risk tablosunda söylüyor, görev satırında yok).

### D5 (düşük, f) Gereksiz ya da bugün tüketicisi olmayan işler

- Sağlayıcı kaydı `FATURA_SAGLAYICILARI` ve `faturaSaglayicilariFor` Kenya için boş liste döndürmek için yazılıyor
  (tasarım:471-474); kartın "hangi yazılım" seçimi ürüne gömülmüş bir anket (tasarım:482-484). İkisi KP-54'e kadar
  ertelenebilir; KP-51 = açık kapatma + düz bilgi kartı.
- Mal kabulde `birim_maliyet` (tasarım:312, 327) hiçbir hesaba girmiyor (perakende maliyet ve değerleme yok; plan §9 soru
  11 açık). Soru yanıtlanana dek alan yazılmasın.
- `kasa_anahtari` sütunu ve `baska_kasa` kodu (O1) bugünkü kimlik modelinde işe yaramıyor.

### D6 (düşük, d) Küçük olay modeli boşlukları

- "Elle adet … tek olay olarak yazılır" ile "eksi yalnız geri alma" (tasarım:186-187, 303) çelişir: gönderilmiş 12'yi
  10'a düzeltmek −2 olayı ister. Düzeltme "geri al + yeni olay" diye tanımlansın.
- Dosyadan yüklenen olayların zamanı yükleme anı; el terminalinin dökümü saatler önce sayıldıysa t* yanlış (tasarım:203-
  204). Dosya yüklemesinde "sayım zamanı" alanı istensin.
- İki cihazın aynı rafı sayması (en sık sayım hatası, `arastirma-dis.md` A.5) incelemede işaretlenmiyor: aynı ürünün
  aynı bölüm etiketinde iki cihazdan okutulması "iki kez sayılmış olabilir" süzgecine girsin.
- Eğitim kipinde uygulanan açılış sayımı "Denemeyi bitir"de silinir (tasarım:226-228); sonuç `egitim` taşıdığı için
  (tasarım:363) onay penceresi "Kasa deneme kipinde: bu sayım silinecek" desin.
- `kisi_id` istemciden değil oturumdan yazılsın (tasarım:307; açıkça yazılmamış).

---

## Tasarımın atladığı okunuşlar

1. **"Kasa bilgisayarına dikkat ederken" = sayım kasa bilgisayarında, okuyucuyla.** Tasarım bunu "değişmez" diye geçiyor
   (tasarım:50-52); kiosk düzeninde değişir (O2). Sahibe sorulmalı.
2. **"Onlarda daha farklı oluyor" = franchise'ın panel deneyimi farklı:** kendi müdürü kendi fiyatını, ürününü ve
   sayım onayını yönetir; L'Affogato'nun verisini görmez. Bu okunuş KP-34'ü (Şube sahibi rolü, İngilizce kabuk) ilk
   açılışa çeker (O3).
3. **"Kendileri isterlerse ekleyebilsinler" = "biz yapmayalım; isterlerse kendi muhasebecileriyle dışarıdan
   halletsinler".** Bu okunuşta hiçbir kart ya da sağlayıcı kaydı gerekmez; gereken tek şey verinin dışarı
   alınabilmesidir (KP-50 öne). Tasarımın kartı bu okunuşta fazladır, öbür okunuşta yetersizdir (Y4, D5).
4. **"Paraşüt vs." Paraşüt'ü de "isterlerse eklenecekler"e sayıyor:** sahip Kenya şirketinin Türkiye'deki ana şirketin
   Paraşüt'ünü kullanabileceğini düşünüyor olabilir. Tasarım bunu sormadan kalıcı kilide çeviriyor (Y4).

## Doğrulanmayanlar

Vercel projesinde Skew Protection açık mı (O9); canlıda `CSP_ENFORCE` değeri (D1); Kenya'da iki bağımsız kasa sunucusu
kurulup kurulmayacağı (O1, plan §9 soru 4); KP-22'de perakende kalemi için `onMenu` anlamının değişip değişmeyeceği
(Y2). Hiçbir test koşturulmadı; senaryolar koddan ve tasarım metninden çıkarımdır.
