> **Ek (çalışma belgesi).** Bağlayıcı olan `docs/09-KENYA-PERAKENDE.md` §4 "Dalga 2b" ve §9'daki sorulardır. Bu ek
> tasarımın ilk hâlidir; koda karşı eleştiriyle düzeltilen yerler `magaza-stok-elestiri.md`'dedir (kasa kimliği, etkin
> an, geç gelen okutma, geri çekme, kasada okuyucuyla sayım, görevlerin bölünmesi). İkisi çelişirse eleştiri ve plan geçer.

# Tasarım: mağazada panelin farkı, barkodla sayım, Kenya'da isteğe bağlı fatura bağlantısı

9 Aralık 2026. Yalnız tasarım; hiçbir depoda dosya değişmedi. Dayandığı belgeler: dört keşif raporu (bu klasörde
`kesif-panel-stok.md`, `kesif-kasa-stok.md`, `kesif-fatura.md`, `arastirma-dis.md`), plan
`docs/09-KENYA-PERAKENDE.md`. Ayrıca koddan doğrulananlar: panel `src/lib/roles.ts:30-63`
(yetenekler), `src/app/api/panel/pos/baglanti/route.ts:110-119` (bağlantı yanıtının alanları), `git show
is-turu-ekranlari:src/lib/sube-tipi.ts:465-579` (tip kuralları), `src/lib/csp.ts:99,105` (script-src'de WASM izni yok),
`next.config.ts:35` (kamera izni panelde açık), `src/server/db/schema.ts:1714` (`activityLog`, işlem geçmişi); kasa
`shared/permissions.ts:43,70-88` (`stok.yonet` yalnız patron ve müdürde), `docs/03-ENTEGRASYON.md` §4.14 (kasadan mal
girişi) ve §5 (bütçe tablosu), `server/db/schema.ts:817` (`auditLog`).

Kısaltmalar: "kasa" bu depo (`kasa deposu`), "panel" Asil yönetim paneli (`panel deposu`). "Perakende
ürün" KP-20'nin kuracağı kataloğun satırıdır; tablo adı KP-20'de kesinleşir, burada `perakende_urunler` diye anılır.

---

## Kısa sonuç

1. **Defter kasada kalır, iş panele taşınır.** Stoğun bakiyesi kasada tutulur (satış internetsiz de doğru düşer; ileride
   eTIMS stok bildirimini kasa yapar). Sayım, mal kabul ve stok çıkışı panelde, telefonla barkod okutularak **belge**
   olarak yapılır; kasa belgeyi çeker, sayımda farkı kendi defterinden hesaplar, yetkili farkı panelde onaylar, kasa
   onaylı belgeyi tek işlemde uygular. Kasada sayım ve mal kabul ekranı yazılmaz (KP-16b değişir).
2. **Neden panel:** telefon kamerası yalnız `https`'te açılır (panel öyle, kasanın yerel ağ sayfası `http`); telefonlar
   mağazanın Wi-Fi'ı ve kasa bilgisayarı olmadan kendi 4G'siyle çalışır; birden çok kişi aynı sayıma katılır; onay
   uzaktan verilebilir; alış maliyeti zaten panelin işidir. Kasa bilgisayarı da paneli tarayıcıda açıp USB okuyucuyla
   sayabilir: ayrı bir kasa ekranına gerek kalmaz.
3. **Sayım kafenin hammadde sayımından ayrı ekran ve ayrı tablodur;** ortak olan yalnız telefon kalıpları ve yeni barkod
   okuyucu bileşeni. Tuzla ve Marina'nın sayımı, menüsü ve bağlantı yanıtı bayt bayt aynı kalır.
4. **Fatura bağlantısı bir özellik kimliği değil, bir bağlantıdır.** Kenya'da Paraşüt yoktur (KES desteklemez; KP-10'un
   kuralı yerinde kalır). Yurt dışı şubenin Şube ayarları'na "Fatura ve muhasebe bağlantısı" kartı gelir: "Bağlı değil,
   isteğe bağlı", ülkede hazır sağlayıcı olmadığını dürüstçe söyler, mağazanın kullandığı yazılımı kaydeder. Gerçek
   Kenya bağdaştırıcısı (ör. Zoho Books) ayrı, koşullu iştir. eTIMS bu bağlantı değildir.
5. **10 yeni görev (KP-45…KP-54), 7 değişen satır** (K3, §3.2, KP-12, KP-16, KP-17, KP-23, KP-24). İlk açılış kümesine
   KP-45…KP-49, KP-51, KP-53 girer; KP-16c (stok yetersizse satma) eTIMS dalgasına geçer.

---

## 1. Yorum

### 1.1 "kasa bilgisayarına dikkat ederken aynı zamanda ladmin sayfasına da bak, onlarda daha farklı oluyor ve barkod okutarak vs. sayıyorlar"

**Okunuşum:** Kenya perakende planı yalnız kasaya bakıyordu; panelin mağaza şubesindeki ekranları da mağazanın işine
göre kurulmalı. "Onlarda" = mağazada (Madame Coco): işler kafedekinden farklı yürür. "Barkod okutarak sayıyorlar" =
stok sayımı ürün ürün barkod okutularak yapılır (kafede ayda bir, hammadde, elle yazılarak yapılıyor). "vs." = mal kabul,
ürün bulma (fiyat ve stok sorma), etiket gibi barkodlu öteki mağaza işleri. "Kasa bilgisayarına dikkat ederken" =
kasadaki iş (satış, iade) sürüyor, ondan vazgeçilmiyor.

**Öteki okunuşlar ve tasarıma etkisi:**

- **B: sayım kasa bilgisayarında, panel yalnız sonucu gösterir.** Tasarım bunu da karşılar: kasa bilgisayarında panel
  tarayıcıda açılır, USB okuyucu panelin sayım sayfasına yazar (klavye gibi okuyucu dinleyicisi, §3.4). Ayrı kasa ekranı
  gerekmez. Tasarım değişmez.
- **C: "onlarda" = Madame Coco'nun bugünkü sistemi** (bugün kullandıkları yazılımda barkodla sayıyorlar, ona bakın).
  Etkisi: el terminalleri varsa (Zebra gibi) klavye gibi çalışır, panel sayfasında doğrudan çalışır; veri aktarımı plan
  §9 soru 8'in işidir. Tasarım değişmez.
- **D: "vs." etiket basımını da istiyor.** Etiket ancak barkodsuz ürün varsa açılış için gerekir (plan §9 soru 6).
  KP-52 koşullu yazıldı; yanıt "var" gelirse ilk açılış kümesine girer.

### 1.2 "kenya şubede paraşüt vs. gibi fatura entegrasyonu olmasın, kendileri isterlerse ekleyebilsinler"

**Okunuşum:** Kenya şubesinde hiçbir fatura ya da muhasebe bağlantısı (Paraşüt ve benzeri: alış faturası çekme, kalem
eşleme, muhasebe yazılımına aktarım) kendiliğinden kurulmaz, zorunlu değildir, şube onsuz tam çalışır. Şube isterse
sonradan, yazılımcı müdahalesi olmadan panelden bağlantı ekleyebilmelidir.

**Bugünkü durum:** ilk yarısı KP-10 ile zaten tutuyor (Paraşüt ülke TR şartına bağlı, Tuzla'ya örtük bağ yok;
`sube-tipi.ts:507,545,576-579`). İkinci yarısı yok: Kenya şubesinin açabileceği bir bağlantı ya da yer yok. Ayrıca iki
küçük açık var: Kenya şubesi elle "Tuzla ile aynı" yapılabiliyor ve bir Türk şubesi Kenya şubesine "aynı" bağlanabiliyor
(`kesif-fatura.md` §2.3).

**Öteki okunuşlar:**

- **"Fatura entegrasyonu" KRA eTIMS'i de kapsıyor:** eTIMS de isteğe bağlı olsun. Plan zaten erteledi (karar 2). Fark:
  eTIMS dalgası (KP-26…29) "sonra kesin yapılacak" mı, "şube isterse açılacak" mı. Yasal yük kalkmaz: Kenya'da her
  işletme eTIMS belgesi kesmek zorunda (`arastirma-dis.md` C.1); AsilPOS yapmazsa mağaza KRA'nın kendi uygulamasıyla keser.
  Soru 1.
- **"Kendileri" = Madame Coco'nun kendi yöneticisi:** bağlantıyı Asil'in yöneticisi değil mağaza kurar. Bu, kartın
  düzenleme yetkisini KP-34'teki "Şube sahibi" rolüne bağlar ve KP-34'ü öne çeker. Soru 2.
- **Dar okunuş:** yalnız "Tuzla'nın Paraşüt'üne bağlanmasın". Bugün zaten öyle; KP-51'in açık kapatma payı yeter.

### 1.3 Sahibe sorular (yalnız tasarımı değiştirenler)

| # | Soru | Yanıta göre ne değişir | Yanıt gelmezse varsayım |
| --- | --- | --- | --- |
| S1 | "Fatura entegrasyonu olmasın" derken KRA'ya satış bildirimi (eTIMS) de mi isteğe bağlı olsun, yoksa yalnız Paraşüt gibi muhasebe / alış faturası bağlantısı mı? | Evet ise eTIMS dalgası (KP-26…29) şubenin açıp kapadığı bir ayar olur ve sırası mağazanın isteğine bağlanır | Yalnız muhasebe bağlantısı; eTIMS planın 8 Aralık kararındaki gibi ertelenmiş ayrı dalga |
| S2 | Bağlantıyı (ve şubenin öbür ayarlarını) kim açacak: Asil'in yöneticisi mi, Madame Coco'nun kendi yöneticisi mi? | Mağaza ise KP-34 (Şube sahibi rolü) KP-54'ten ve mağazanın panel hesaplarından önce gelir | Asil'in yöneticisi açar; KP-34 gelince Şube sahibi kendi şubesinde açar (kart buna hazır yazılır) |
| S3 | Kenya mağazası (ya da muhasebecisi) hangi muhasebe yazılımını kullanıyor ya da kullanacak? | KP-54'ün hangi sağlayıcıya yazılacağını belirler | Hiçbir bağdaştırıcı yazılmaz; kart mağazanın seçimini kaydeder, KP-54 sırası gelene dek bekler |

Plan §9'daki soru 6 (barkodsuz ürün var mı) ve soru 11 (alış maliyeti izlenecek mi) burada da açıktır. Yanıtları KP-52'nin
ilk açılışa girmesini ve mal kabuldeki maliyet alanının kullanımını belirler, tasarımı değiştirmez.

---

## 2. Mağaza işleri: ne nerede yapılır

### 2.1 Panelin bugünkü kafe ekranlarından farklı olması gereken yerler

| İş | Kafede bugün (panel) | Mağazada olması gereken | Görev |
| --- | --- | --- | --- |
| Ürün ve fiyat | `products` (ad + boy, reçeteli, şubesiz ortak); Ürünler, Fiyatlar | Şubeye bağlı perakende kataloğu: barkod, SKU, grup, renk, ebat, liste ve satış fiyatı, vergi kodu, alış maliyeti; barkodla arama (kamera ya da okuyucu) | KP-20, KP-21, KP-23 (değişir: barkodla bulma) |
| Mal kabul | Mal girişi: hammadde seç, miktar yaz; faturalı şubede Paraşüt kaleminden FIFO | Okut → adet; kaynak (ithalat beyanı no, tedarikçi faturası no ya da düzeltme nedeni); tedarikçi adı serbest metin (P3 Tedarikçiler'i yabancı şubede kapatır); birim maliyet yalnız yöneticiye | KP-49 |
| Sayım | Ayda bir, hammadde, elle; ay + şube + kalem başına tek satır, ikinci yazan öncekini ezer; geçen ayın miktarı görünür; onay yok | Oturumlu belge: tam ya da bölüm; okutma olayları toplanır (ezilmez); birden çok telefon; kör; fark listesi; yetkili onayı; düzeltme hareketi | KP-46, KP-48 |
| Fire, hasar, kayıp | Zayi & ikram: kafe nedenleri ("Yanlış hazırlandı"), kafe ürünü ve hammadde listesi | Stok çıkışı belgesi: hasarlı, kayıp ya da çalıntı, tedarikçiye iade, iç kullanım; okut → adet. Panelin Zayi ekranı perakende şubede kapanır | KP-49 |
| Stok görüntüleme | Eldeki stok, Tahmini stok (reçeteden) | Kasanın defterinin özeti: kalan, tükenen, eksiye düşen, son sayım tarihi; stok değeri yalnız yöneticiye | KP-24 (değişir) |
| İade | Yok (kafede aynı gün) | Kasada (satışa ve ödemeye bağlı); panel raporda gösterir | KP-17 (değişir: hasarlı iade stoğa dönmez) |
| Etiket | Yok | Raf etiketi, barkodsuz ürüne mağaza içi barkod | KP-52 (koşullu) |
| Raporlar | Kaçak, Tutarlılık (reçeteye göre) | Sayım farkı raporu (belge belge, ürün ürün), stok hareket özeti | KP-48, KP-24 |
| Menü yerleşimi | "Stok" bölümü: Stok sayımı, Eldeki stok, Mal girişi, Tahmini, Geçmiş dönem, Zayi | Mağaza şubesi seçiliyken "Stok": Sayım, Mal kabul, Stok. "Tümü"de bu ekranlar görünmez (Tuzla'nın yöneticisinin menüsü değişmesin) | KP-48 |

### 2.2 Hangi iş nerede

| İş | Nerede | Neden (cihaz, bağlantı, yetki) |
| --- | --- | --- |
| Satış (barkodla) | Kasa | Çekmece, fiş yazıcısı, hız; internet yokken de çalışır |
| İade ve değişim | Kasa | Asıl fişe, ödemeye ve çekmeceye bağlı; stok aynı işlemde geri gelir |
| Fiyat sorma | İkisi | Kasada satış ekranında okut; rafta telefonla panelin ürün ekranında okut |
| Ürün, fiyat, toplu aktarım | Panel | Kataloğun sahibi panel (K2); kasa menü ucuyla alır |
| Mal kabul | Panel | Arka odada telefonla; kaynak belge ve maliyet panelin işi (personel maliyet görmez); kasa uygular |
| Sayım ve fark onayı | Panel | Kamera `https` ister; telefonlar 4G ile kasadan bağımsız; çok kişi; onay uzaktan; kasa bilgisayarı da paneli açıp USB okuyucuyla sayabilir |
| Stok çıkışı (hasar, kayıp) | Panel | Sayımla aynı belge düzeni; yetkili işi |
| Stok defteri (bakiye) | Kasa | Satışla aynı veritabanı işleminde düşer; internetsiz doğru; ileride eTIMS stok bildirimi kasadan |
| Anlık stok görme | Kasa (Yönetim › Stok, `stok.yonet`) | Defter orada |
| Günlük ve belge sonrası stok görme | Panel (KP-24) | Kasanın yolladığı özet |
| Etiket basımı | Panel (KP-52) | PDF, A4 etiket kâğıdı; kasanın yazıcısı 80 mm fiş yazıcısı |
| Şubeler arası aktarım | Panel (KP-38, sonra) | İki kasanın defterine iki belge |

### 2.3 Stok defterinin sahibi

**Planın bugünkü öngörüsü:** K3 "stoğun sahibi kasa"; §3.2 "satış, iade, mal kabul, sayım kasada → gün sonuyla panele
özet"; KP-16b mal kabul ve sayım ekranlarını kasaya koyuyor; panelde yalnız salt okunur özet (KP-24). Kasanın
sözleşmesi ise genel kuralı tersinden söylüyor: "stok lafmaliyet'te, AsilPOS kopyalamaz" (`docs/03-ENTEGRASYON.md:21`);
K3 perakende için bir istisnadır ve sözleşmeye yazılmamış.

**Sahibin isteğiyle uyumu:** sahip defterin nerede durduğunu değil, işin nerede yapıldığını söylüyor: mağaza panelde
barkodla sayar. Planın "sayım kasada" kısmı istekle çelişiyor; "defter kasada" kısmı çelişmiyor.

**Seçenekler:**

| | Defter | Sayım ve mal kabul | Artı | Eksi |
| --- | --- | --- | --- | --- |
| A (öneri) | Kasa | Panelde belge; kasa çeker, farkı hesaplar, onaylanınca uygular | Satış anında ve internetsiz doğru; kamera ve çok telefon; kör sayım kendiliğinden (beklenen panelde yok); eTIMS'e hazır | İki yönlü akış; fark ve uygulama kasanın bir sonraki bağlantı sorusunu bekler (en çok 10 dk, elle hemen) |
| B | Panel | Panelde | Tek yer, panelin defter deneyimi | Panel satışı gün sonunda öğrenir: gün içi sayımda satışları düşemez, kasa stok göremez, "stok yetersizse satma" internetsiz çalışmaz, eTIMS stok verisi panelden geri gelmek zorunda; hammadde defteri ürüne göre değil, yeniden yazılır |
| C | Kasa | Kasada; telefon yerel ağdan | İnternetsiz | `http`'de kamera açılmaz; telefon mağaza Wi-Fi'ına ve açık kasa bilgisayarına bağlı; sahibin "panelde" sözünü karşılamaz |

**Öneri: A.** Defter kasada kalır (K3'ün özü), iş panelde belge olur. Kasada sayım ve mal kabul ekranı yazılmaz.

**Veri akışı (A):**

```
Telefon (panel, https)                Panel (bulut)                        Kasa (mağaza)
okut → yerel kuyruk  ──POST olaylar──▶ magaza_stok_okutmalari
                                       "Bitir" → durum kasada, işaret+1
                                       bağlantı yanıtında stok.isaret ───▶ işaret değişti → GET belgeler
                                                                            fark = sayılan − bakiye(t*)
                                       durum incelemede ◀──POST sonuç───── (giden kutusu)
Yetkili: fark listesi, onay ─────────▶ durum onaylandi, işaret+1  ───────▶ GET belgeler → tek işlemde uygula
                                       durum uygulandi ◀──POST uygulandı── (+ etkilenen ürünlerin bakiyesi)
```

Mal kabul ve stok çıkışında fark adımı yoktur: belge "Tamamla" ile `onaylandi` olur, kasa doğrudan uygular.

- **Çevrimdışı:** telefon okutmaları cihazdaki kuyrukta bekler (§3.5). Mağazanın interneti yoksa telefonlar kendi 4G'siyle
  devam eder; satış kasada sürer. Kasa kapalı ya da internetsizse belge `kasada` ya da `onaylandi` durumunda bekler,
  kasa ilk bağlantı sorusunda çeker. Panel kasaya hiçbir şey itmez (yerel ağdaki kasaya ulaşamaz); bugünkü düzen.
- **İki cihaz aynı anda:** her okutma ayrı bir olaydır (istemcinin ürettiği tekil kimlikle); toplam olayların toplamıdır,
  ezilmez. Aynı olay iki kez gelirse bir kez yazılır.
- **Satış sürerken sayım:** her ürünün sayım anı (t*) o ürünün ilk okutulduğu andır. Kasa beklenen miktarı t* anındaki
  bakiye olarak hesaplar (şimdiki bakiye − t*'dan sonraki hareketler); t*'dan sonraki satış, iade ve kabuller farka
  karışmaz. t* çevresinde (±2 dk) ya da ilk ve son okutma arasında hareket görmüş ürün işaretlenir ("Sayım sırasında
  hareket gördü"); yetkili onaylar ya da reddeder. Mağaza kapanmadan bölüm bölüm sayılabilir.
- **Kasa bir tane:** perakende şubenin defteri tek kasa sunucusundadır (ikinci kasa bilgisayarı aynı sunucuya bağlanan
  istemcidir; bugünkü çok cihaz düzeni). Belgeyi ilk çeken kasanın anahtarı belgeye yazılır; başka kasa anahtarı 409 alır.

---

## 3. Barkodla sayım

### 3.1 Akış

1. **Sayım aç** (yetkili: `isletme.yonet`, yani yönetici ve müdür). Tür: **tam** (şubenin bütün ürünleri) ya da **bölüm**
   (bir ya da birkaç kategori yolu). İsteğe bağlı not. **Açılış sayımı** işareti yalnız kasanın defteri boşken (hiç
   gerçek hareket yokken) sunulur. Şubede aynı anda **tek açık sayım** olur (veritabanı kısıtı); açıkken mal kabul ve
   çıkış yapılabilir (t* kuralı onları ayırır).
2. **Sayıma katıl** (her `kayit.yaz`: personel dahil). Cihaz bölüm etiketi seçer ("Raf A3", "Depo"; son kullanılanlar
   öneri olarak). Ekran o belgenin barkod sözlüğünü indirir (§3.6).
3. **Okut → +1.** Kamera ya da klavye gibi okuyucu. Ekranda büyük kart: ürün adı, renk ve ebat, barkod, "+1 · bu cihazda
   toplam 4". Kısa onay sesi ve Android'de titreşim.
4. **Elle adet:** son okutmanın adedi (varsayılan 1) − / + ya da sayı kutusuyla değiştirilir (üst üste aynı barkodlu
   koliler); tek olay olarak yazılır. **Geri al:** son olayın eksi eşi yazılır (silinmez).
5. **Aynı ürün ikinci kez:** normaldir, toplam artar; kart "2. okutma · toplam 2" der. Kamerada aynı kod 1,5 sn içinde
   yok sayılır (kamera her karede yeniden görür); okuyucuda 150 ms altındaki aynı kod tekrarı yok sayılır.
6. **Barkod denetimi:** 8, 12, 13 haneli kodda sağlama hanesi denetlenir; tutmuyorsa olay yazılmaz, "Okunamadı, yeniden
   okutun". Code128 iç kodları sağlamasız kabul edilir.
7. **Bilinmeyen barkod:** kırmızı kart, uyarı sesi, "Not ekle" (ürünün adı); olay ürünsüz yazılır. Sayım sürer.
8. **Etiketsiz ürün:** arama kutusu (ad, SKU, barkodun bir bölümü) → ürünü seç → adet.
9. **Kapsam dışı ürün** (bölüm sayımında başka kategori): sarı uyarı "Bu sayımın kapsamında değil"; yine de yazılır,
   incelemede ayrı listelenir.
10. **Kör sayım:** sayan hiçbir yerde beklenen miktarı görmez; panelde beklenen zaten yoktur (kasa onu ancak bitişte
    hesaplar). Sayanın gördüğü yalnız kendi cihazının saydığıdır. Kör sayım kapatılamaz (ayar yok).
11. **Duraklat ve sürdür:** ayrı düğme yok. Her olay anında (ya da kuyruktan) yazılır; ekrandan çıkıp dönen kaldığı
    yerden sürer. Kaydedilmemiş olay varken sayfadan çıkış sorulur (bugünkü `useLeaveGuard`).
12. **İlerleme** (yetkili): sayılan ürün, olay sayısı, sayan kişiler, bölüm bölüm dağılım; tam sayımda "katalogda N, sayılan
    M". Ekran açıkken 15 sn'de bir tazelenir.
13. **Dosyadan yükle** (yetkili): CSV ya da XLSX, `barkod;adet` (ya da `sku;adet`); önizleme, hatalı satır nedeniyle;
    olaylar bölüm "Dosya" ile yazılır. Açılış stoğu ya da el terminalinin dökümü için.
14. **Bitir** (yetkili): özet (sayılan ürün, olay, bilinmeyen barkod, kapsamda sayılmayan) → "Kasaya gönder". Durum
    `kasada`, okutma kapanır. Metin: "Fark kasada hesaplanır. Kasa açık ve bağlıysa en geç 10 dakika; hemen için kasada
    Yönetim › Stok'u açın."
15. **Kasa hesaplar** (§2.3): her ürün için sayılan, beklenen (t*'da), fark, hareket gördü; tam ve bölüm sayımında kapsamda
    sayılmayan ürünlerin bitiş anındaki bakiyesi; kasada karşılığı olmayan ürünler (menü henüz inmemiş). Durum
    `incelemede`.
16. **İnceleme ve onay** (yetkili): satırlar mutlak farka göre sıralı, süzgeçler (yalnız farklı, hareket gördü, kapsam
    dışı, sayılmayan, bilinmeyen), barkod araması. Her satırda onay (varsayılan) ya da ret. **Sayılmayanlar** için seçim
    zorunludur, varsayılan yoktur: "Değiştirme" ya da "Sıfırla" (tam sayımda listesi ve adedi gösterilerek). **Bilinmeyen**
    barkodlar için: "Ürüne ata" (bu sayımda; kataloğun barkodu değişmez, işlem geçmişine yazılır), "Yeni ürün aç" (KP-23
    formuna barkodla gider; ürün kasaya inince satır bağlanır), "Çıkar". Çözülmemiş bilinmeyen satır onayı engellemez,
    onay penceresinde sayısıyla "uygulanmayacak" diye yazılır. **Saymaya devam:** belge `sayiliyor`'a döner, kasanın
    farkı silinir.
17. **Onayla:** pencere net artı ve eksi adedi, değişen satır sayısını ve "Onay geri alınamaz" yazar. Durum `onaylandi`.
18. **Kasa uygular:** onaylı her satır için `sayim` hareketi (fark kadar), sıfırlanan her ürün için bakiyeyi sıfıra getiren
    hareket, tek veritabanı işleminde; denetim kaydı; panele "uygulandı" ve etkilenen ürünlerin yeni bakiyesi. Durum
    `uygulandi`. Kasa onaylı farkı yeniden hesaplar (t* bakiyesi değişmez, çünkü hareketler hep yazıldığı anla kaydedilir);
    tutmazsa belgeyi uygulamaz, panele 409 ile döner, belge `kasada`'ya düşer ve yeniden hesaplanır. Onaylı satırlardan
    biri kasada yoksa belge bütünüyle bekler (menü inince uygulanır): yarım uygulama yoktur.
19. **İptal** (yetkili, neden zorunlu): `sayiliyor`, `kasada`, `incelemede` durumunda. Stoğa etkisi yoktur.
    `onaylandi`'dan sonra iptal yoktur; yanlış onay yeni sayımla ya da çıkış belgesiyle düzeltilir.
20. **Eğitim kipi:** kasa deneme kipindeyken de belgeyi uygular ve panele `egitim: true` bildirir; panel belgeyi
    "Eğitimde uygulandı" diye gösterir. "Denemeyi bitir" kasadaki stok ve uygulanan belge kayıtlarını siler. Açılış
    sayımı gerçek kullanıma geçtikten sonra yapılır (plan §5.1 "Eğitim kipi").

Sayım farkı raporu: uygulanmış belgelerin listesi ve belge içinde ürün ürün fark; yalnız yetkiliye. Maliyetli fark
toplamı (fark × alış maliyeti) yalnız yöneticiye.

### 3.2 Ekranlar (telefon önce)

| Adres | Kim | İçerik |
| --- | --- | --- |
| `/panel/magaza/sayim` | `kayit.yaz` görür; açma `isletme.yonet` | Açık sayım kartı ("Sayıma katıl"), geçmiş sayımlar (durum; fark özeti yalnız yetkiliye), "Yeni sayım" |
| `/panel/magaza/sayim/[id]` (okutma) | `kayit.yaz` | Üstte bölüm etiketi ve gönderim göstergesi ("3 gönderilmeyi bekliyor"); son okutma kartı; adet; Geri al; kamera alanı (fener düğmesi, aç/kapat); arama kutusu; bu cihazın son okutmaları |
| aynı adres, yetkili görünümü | `isletme.yonet` | İlerleme, Dosyadan yükle, Bitir, İptal |
| aynı adres, `incelemede` | `isletme.yonet` | Fark listesi, sayılmayanlar ve bilinmeyenler, Saymaya devam, Onayla |
| `/panel/magaza/mal-kabul` | `kayit.yaz`; çıkış ve maliyet ayrı yetki (§4.1 KP-49) | Mal kabul ve stok çıkışı belgeleri |
| `/panel/magaza/stok` | `isletme.yonet` | KP-24 |

Kurallar: ekranlar yalnız perakende şube seçiliyken menüde; "Tümü"de görünmez (yeni `yalnizSubede` işareti,
§4.1 KP-48). Bütün hedefler en az 44 px; satır en az 64 px, sayı kutusu 48 px (bugünkü sayım formunun ölçüleri); 320 px'te
çalışır (plan §3.3 kural 7). Kamera alanı ekranın en çok %40'ı; kamera kapalıyken okuyucuyla çalışılır. Kafenin
`/panel/sayim` adresi mağaza şubesinde bugünkü "bu şubede kullanılmıyor" kartını gösterir ve karta "Mağaza sayımı"
bağlantısı eklenir (ana ekran kısayolu "Stok sayımı" oraya düşer).

### 3.3 Okuyucu katmanı (panel, yeni bileşen)

- **Klavye gibi okuyucu** (USB, Bluetooth, el terminalinin "keyboard wedge"i): sayfa düzeyinde tuş dinleyicisi. Ardışık
  tuşlar arası ortalama ≤ 35 ms, en az 6 karakter, sonda Enter (ya da Tab) → okutma. Okutma algılanınca olay yutulur
  (odaktaki kutuya yazılmaz). Odak arama kutusundayken insan hızındaki yazım arama olarak kalır. Eşik bir sabittir;
  Bluetooth gecikmesi için kurulumda denenir.
- **Kamera:** `BarcodeDetector` varsa ve `getSupportedFormats()` `ean_13` içeriyorsa o (Android Chrome); yoksa
  `barcode-detector` çoklu doldurucusu (MIT; ZXing-C++ WebAssembly; iPhone ve masaüstü Chrome). WASM dosyası panelin kendi
  adresinden sunulur, CDN'den çekilmez. Biçimler: `ean_13`, `ean_8`, `upc_a`, `upc_e`, `code_128`. Arka kamera ve fener
  için bugünkü canlı vizör (`src/components/panel/live-camera.tsx`) örnek alınır.
- **İçerik güvenliği politikası:** `src/lib/csp.ts:99` script-src'de `'wasm-unsafe-eval'` yok; çoklu doldurucu WASM
  derler. KP-47 bu yönergeyi ekler (yalnız bu, başka yönerge gevşemez) ve güvenlik başlıkları testi güncellenir.
  Eklenmezse iPhone'da kamerayla okutma çalışmaz; okuyucu çalışır.
- Aynı katman KP-23'te ürün bulmada ve KP-49'da mal kabulde kullanılır.

### 3.4 Veri modeli (yalnız ekleme)

**Panel (Postgres; göç KP-46):**

`magaza_stok_belgeleri`

| Sütun | Tür | Not |
| --- | --- | --- |
| `id` | serial PK | |
| `branch_id` | int, FK `branches`, zorunlu | |
| `tur` | text, zorunlu | `sayim`, `mal_kabul`, `cikis` (denetim kısıtı) |
| `kapsam` | text, boş olabilir | sayımda `tam` ya da `bolum` |
| `kapsam_kategoriler` | jsonb, boş olabilir | bölüm sayımının kategori yolları |
| `acilis` | boolean, varsayılan false | açılış sayımı |
| `durum` | text, zorunlu | sayım: `sayiliyor`, `kasada`, `incelemede`, `onaylandi`, `uygulandi`, `iptal`; kabul ve çıkış: `taslak`, `onaylandi`, `uygulandi`, `iptal` |
| `kaynak_tur`, `kaynak_no`, `tedarikci_adi` | text, boş olabilir | mal kabul: `ithalat`, `tedarikci`, `diger`; serbest metin tedarikçi (P3 Tedarikçiler'i kapattığı için FK değil) |
| `neden` | text, boş olabilir | çıkış: `hasar`, `kayip`, `tedarikciye_iade`, `ic_kullanim`, `numune` (sözleşme seviyesi 2; S-14), `diger` |
| `not` | text, boş olabilir | |
| `sayilmayanlar` | text, boş olabilir | onayda `degistirme` ya da `sifirla` |
| `acan_id`, `bitiren_id`, `onaylayan_id`, `iptal_eden_id` | int FK `users`, boş olabilir | |
| `acildi_at`, `bitti_at`, `onaylandi_at`, `iptal_at`, `sonuc_at`, `uygulandi_at` | timestamptz, boş olabilir | |
| `iptal_nedeni` | text, boş olabilir | |
| `kasa_anahtari` | text, boş olabilir | belgeyi çeken kasa |
| `egitim` | boolean, boş olabilir | kasanın bildirdiği |
| `kasa_isareti` | bigint, varsayılan 0 | belge kasanın işini gerektiren duruma her geçişte ortak diziden yeni değer alır |
| `created_at`, `updated_at` | timestamptz | |

Dizin: `(branch_id, durum)`; kısmi tekil dizin `(branch_id) WHERE tur = 'sayim' AND durum IN ('sayiliyor','kasada',
'incelemede','onaylandi')` (tek açık sayım).

`magaza_stok_okutmalari` (her okutma bir olay)

| Sütun | Tür | Not |
| --- | --- | --- |
| `id` | uuid PK | istemci üretir; tekrarda `ON CONFLICT DO NOTHING` |
| `belge_id` | int FK, zorunlu | |
| `urun_id` | int FK `perakende_urunler`, boş olabilir | bilinmeyen barkodda boş |
| `barkod` | text, boş olabilir | okunan ham kod (elle seçimde boş) |
| `adet` | int, zorunlu, ≠ 0 | eksi yalnız geri alma |
| `geri_alinan` | uuid, boş olabilir | geri alınan olay |
| `bolum` | text, boş olabilir | |
| `not` | text, boş olabilir | bilinmeyen barkodun notu |
| `kisi_id` | int FK `users`, zorunlu | |
| `cihaz` | text, zorunlu | cihazın rastgele kimliği |
| `istemci_zamani` | timestamptz, zorunlu | |
| `zaman` | timestamptz, zorunlu | sunucu saatine çevrilmiş an (§3.5) |
| `sunucu_zamani` | timestamptz, varsayılan now() | |
| `birim_maliyet` | int, boş olabilir | mal kabul; şubenin para biriminin alt biriminde tam sayı (kural 1) |

Dizin: `(belge_id, urun_id)`, `(belge_id) WHERE urun_id IS NULL`.

`magaza_stok_belge_satirlari` (bitişte olaylardan toplanır, kasa doldurur, yetkili karar verir)

| Sütun | Tür | Not |
| --- | --- | --- |
| `belge_id`, `urun_id` | PK | |
| `sayilan` | int, zorunlu | sayılmayan satırda 0 |
| `ilk_okutma`, `son_okutma` | timestamptz, boş olabilir | |
| `kapsam_disi`, `sayilmadi` | boolean, varsayılan false | |
| `beklenen`, `fark` | int, boş olabilir | kasadan |
| `hareket_gordu` | boolean, boş olabilir | kasadan |
| `karar` | text, boş olabilir | `onay`, `ret` |
| `birim_maliyet` | int, boş olabilir | mal kabul satırı (yönetici) |

Birim: adet, tam sayı. Satış birimi adet olmayan ürün (metre gibi; Madame Coco'da var mı doğrulanmadı) sayım ve kabulde
kabul edilmez, "Bu ürün adetle sayılmıyor" der; ihtiyaç doğarsa ayrı görev.

**Kasa (SQLite; göç KP-16a):**

- `stock_moves`: `id`, `product_id` FK, `qty` int (işaretli), `type` (`satis`, `iptal`, `iade`, `iade_hasarli`,
  `mal_kabul`, `cikis`, `sayim`, `acilis`), `ref` (sipariş kalemi ya da panel belge kimliği), `at` (yazıldığı an;
  geriye tarihli hareket yoktur), `user_id` boş olabilir. Dizin `(product_id, at)`.
- `stock_balances`: `product_id` PK, `qty` int, `updated_at`; hareketle aynı işlemde güncellenir.
- `stock_docs_applied`: `panel_doc_id` PK, `kind`, `isaret`, `applied_at`, `egitim`, `reported_at`. Uygulamanın tekrarını
  engeller.

**KP-16a'da kesinleşenler (11 Aralık 2026; kasa dalı `stok-defteri`, kasa 0.58.0 ile ana dalda, profil seviyesi 7; sözleşme
`docs/03-ENTEGRASYON.md` §4k).** Yukarıdaki kasa satırlarından ayrılan ya da açık kalan yerler:

1. **Satışın kesinleştiği an** adisyonun kapandığı andır (`closeOrderRow`; son ödeme, ödemesiz kapanış, tam ikram, sıfır
   tutar). Mağaza masasız kipte satar; açık adisyonun kalemi ve parça ödeme satış değildir. Kapanmış adisyonun kalemi
   değişmez (bütün kalem işlemleri açık adisyon ister), bu yüzden defter yalnız "kapanmaya girme ve çıkma"yı izler.
2. **Eşitleme, olay değil:** defter sipariş başına "kapanmışsa iptal edilmemiş ve stoklu kalemlerinin adedi kadar düşük,
   değilse hiç" durumuna getirilir; yazılan, istenenle o siparişe şimdiye dek yazılanın farkıdır (`server/services/stok.ts`
   `siparisiEsitle`). Böylece aynı isteğin yinelenmesi, yeniden deneme, bir yolun iki kez çağrılması ya da yeni bir kapanış
   yolu iki kez düşmez. Birleşik işlemler (kalem iadesi, kapanmış siparişi iptal) içlerinde adisyonu açıp kapattığı için
   eşitleme işlemin sonuna bırakılır (`stokToplu`): parça iade geçmişte "İade +1" olarak görünür.
3. **`ref` siparişin kimliğidir** (kalem kimliği değil): geçmiş satırı sipariş numarasıyla gösterilir, eşitleme sipariş
   başına yapılır. Panel belgesinin hareketlerinde (KP-16b) `ref` belge numarasıdır.
4. **Etkin an sütunu şimdiden var** (`effective_at`, boş): eleştirinin Y1'i için KP-16b ayrı göç yazmasın diye. Satış
   hareketinde boştur; `at` yazıldığı andır, geriye tarih yoktur.
5. **Hasarlı iade** bir çift satırdır: `iade` +n (eşitlemeden) ve aynı işlemde `iade_hasarli` −n; bakiye değişmez, ikisi de
   geçmişte görünür, denetim kaydı `stok.hasarli_iade`. Kalem iadesinin isteğinde kalem başına `damaged`; hasar satırı
   yalnız siparişte o ürünün satış hareketi varsa yazılır. Stok kapalıyken (kafede de) alan yok sayılır: ilk yazımdaki
   "kafede 403" bırakıldı, çünkü kafe kasasının iade yanıtı alanın gelip gelmemesinden bağımsız olarak bugünküyle aynı
   kalmalı (bugün bilinmeyen alan atılıp iade yapılıyordu).
6. **Stok dışı:** hizmet (kalemin satış anında dondurulan `isService`'i; ürün sonradan hizmete çevrilse de satılmış mal
   aynı kuralla geri alınır, ürünün bugünkü türüne bakılmaz) ve ürünü olmayan kalem düşmez; bakiye eksiye iner, satış
   engellenmez (KP-16c). Hareketi olan ürün silinmez, gizlenir.
7. **Ne zaman açık:** profil `perakende` ve `stok` özelliği (`PROFIL_EKLERI.magazaStok`); kafede tablolar ne okunur ne
   yazılır, menüde Stok yok, uçlar 403. Panele istek yok (KP-16b'nin işi).
8. **"Denemeyi bitir"** üç tabloyu boşaltır; deneme günlerinin silinmesi o siparişlerin hareketlerini siler ve bakiyeyi
   kalan hareketlerden yeniden hesaplar.
9. **Defterin başı** (inceleme düzeltmesi): defter, kasada stoğun açıldığı anda başlar (`sync_state` `stok.defter`; stok
   açık profil uygulanınca, stok kapatılınca silinir, yükseltilen mağaza kasasında ilk eşitlemede). O an kapanmış adisyon
   (stok kapalıyken ya da 0.48 ile satılmış) defterin dışındadır: gün yeniden açılıp iade, iptal, ödeme düzeltmesi ya da
   yeniden kapanış görse de hareket yazılmaz. Gerekçe: mal defterden önce çıkmıştı; düşmeden geri almak bakiyeyi ters yöne,
   ödeme düzeltmesinde yeniden kapanışı ikinci kez düşürürdü (açılış sayımıyla iki kez sayılmış olurdu). İade edilen malın
   rafa dönüşü bu dar durumda sayımla düzelir. Böyle bir adisyon yeniden açılıp ona yeni mal eklenirse o mal da düşmez
   (adisyon bütünüyle defterin dışındadır); yeni satış yeni adisyonla yapılır, kalan fark sayımla düzelir. Ayrıca iptal ve iade nedeni hiçbir zaman eksi (çıkış) hareket yazmaz.
   Baş o anki en büyük sipariş kayıt sırasını da yazar (`sira`, `orders` rowid'i); sıra kaydı olan defterde yalnız sıraya
   bakılır: sipariş, sırası `sira`yı aşmıyorsa dışarıdadır. Defterden sonra açılan satış, kasanın saati geri alınsa da
   içeridedir (düşer); defterden önce saat ileriyken açılmış satış da dışarıdadır (yeniden açılıp kapanınca ya da ödemesi
   düzeltilince malı ikinci kez düşmez). Deneme günleri silinince ve "Denemeyi bitir"de `sira` kalan siparişlerin en
   büyüğüne iner (boşalan sıralar yeniden verilir; bu şarttır); `sira`sız eski kayıtta yalnız saate bakılır.

### 3.5 Uçlar, yetkiler, saat

**Panel, istemciye (sunucu eylemleri):** belge aç, katıl, olay toplu yaz (en çok 200 olay; tekrar zararsız), son olayı
geri al, dosyadan yükle, bitir, saymaya devam, bilinmeyeni ata, satır kararı, sayılmayanlar kararı, onayla, iptal; mal
kabul ve çıkış için aç, olay yaz, tamamla, iptal. Her biri `requireCan` ve şube kilidiyle (müdür ve personel yalnız kendi
şubesine; `src/server/branch-scope.ts`); ekran ve eylemler `ekranAcikOlmali` ile perakende şubede açık.

| Eylem | Yetenek (`src/lib/roles.ts`) |
| --- | --- |
| Katıl, okut, geri al, mal kabul yaz ve tamamla | `kayit.yaz` (yönetici, müdür, personel) |
| Sayım aç, bitir, dosyadan yükle, saymaya devam, bilinmeyeni ata, onayla, iptal; stok çıkışı; fark ve beklenen görmek | `isletme.yonet` (yönetici, müdür) |
| Birim maliyet yazmak ve görmek, maliyetli fark toplamı | `muhasebe.oku` (yönetici; bugünkü mal girişinde tutarı yalnız yönetici görür) |

Yeni yetenek eklenmez.

**Panel, kasaya (imzalı, `docs/ASILPOS.md` › yeni bölüm):**

- Bağlantı yanıtına `stok: { isaret }` eklenir: yalnız şubede en az bir stok belgesi varken (Tuzla ve Marina'nın yanıtı
  bayt bayt aynı). `isaret` = şubenin belgelerindeki en büyük `kasa_isareti`.
- `GET /api/panel/pos/stok/belgeler?sube=` → `{ simdi, isaret, belgeler: [...] }`: `kasada` ve `onaylandi` durumundaki
  belgeler; satırlar dizi biçiminde (`[urunId, sayilan, ilkOkutma, sonOkutma]`; onaylıda `[urunId, fark]` ve
  sayılmayanlar kararı); bölüm sayımında kapsamdaki ürün kimlikleri. 10.000 satır ≈ 250 KB; uç sınırı 1 MB.
- `POST /api/panel/pos/stok/belge/sonuc?sube=`: `belgeId`, `isaret`, `kasaAnahtari`, `egitim`, satırlar `[urunId,
  beklenen, fark, hareketGordu]`, sayılmayanlar `[urunId, beklenen]`, kasada olmayanlar `[urunId]`.
- `POST /api/panel/pos/stok/belge/uygulandi?sube=`: `belgeId`, `isaret`, `egitim`, bakiyeler `[urunId, miktar]`.
- İkisi de `belgeId + isaret` ile tekrara dayanıklı (`tekrar: true`); belge bu arada iptal ya da geri çekilmişse 409
  `belge_degisti` (kasa kaydı düşürür); başka kasa anahtarıyla 409 `baska_kasa`.
- Panelin hammadde mal girişi ucu (`POST /api/panel/pos/stok/giris`) perakende şubeden 409 `perakende_sube` döner.

**Kasa (KP-16):** çekim yalnız şu anlarda (AGENTS.md kural 6 ve `docs/03-ENTEGRASYON.md` §5'e satır): yanıttaki
`stok.isaret` uygulanandan farklıysa işaret başına bir kez; Yönetim › Stok açılınca en sık 60 sn'de bir; "Panelden şimdi
al"da. Kendi zamanlayıcısı yok; gün kapalıyken de (gece sayımı). Profil perakende değilse ya da `stok` özelliği kapalıysa
hiç. Sonuç ve uygulandı bildirimleri giden kutusundan (hedef `lafmaliyet-stok-belge`, §4.14'teki tekrar kuralları).
Kasa içi uçlar: `GET /api/stock` (bakiye listesi, barkodla arama) ve `GET /api/stock/:id/moves`; ikisi `stok.yonet`.

**Saat:** her olayın `zaman`ı panel sunucusunun saatidir. Çevrimiçi olayda sunucunun alış anı; kuyruktan gelen olayda
`istemci_zamani + fark` (fark, sayfa açılışında ve her başarılı gönderimde sunucunun döndürdüğü `simdi`'den ölçülür).
Kasa çekimde `simdi`'yi kendi saatiyle karşılaştırır, t*'ları kendi saatine çevirir; t* çevresindeki ±2 dakikalık
hareketleri "hareket gördü" sayar.

### 3.6 Denetim kaydı

- **Panel** (`activityLog`, işlem geçmişi; aynı veritabanı işleminde): `magaza.sayim.ac`, `.bitir`, `.devam`, `.iptal`
  (neden), `.ata` (bilinmeyen barkod → ürün), `.onay` (değişen satır, net artı ve eksi adet, sayılmayanlar kararı),
  `magaza.malkabul.tamamla` (kaynak, kalem ve adet), `magaza.cikis.tamamla` (neden, adet). Tek tek okutmalar kayda
  yazılmaz (olay tablosu kendisi kayıttır).
- **Kasa** (`auditLog`, kural 4; uygulama işleminin içinde; ardından `bus.publish`): `stok.sayim_uygula`,
  `stok.malkabul_uygula`, `stok.cikis_uygula` (panel belge no, onaylayanın görünen adı, satır ve net adet),
  `stok.belge_bekliyor` (kasada olmayan ürün yüzünden).

### 3.7 Çevrimdışı davranış

- Okutma ekranı açılırken sözlüğü (barkod → ürün; §3.8) ve belgeyi indirir, IndexedDB'de saklar. Sayfa açıldıktan sonra
  internet giderse okutma, arama, adet ve geri alma çalışır; olaylar IndexedDB kuyruğuna yazılır.
- Kuyruk `online` olayında, `visibilitychange`'te, sayfa açılışında ve 2 sn'de bir (bağlıyken) boşaltılır (iPhone'da
  arka plan eşitlemesi yok).
- Gösterge: "Çevrimdışı · 47 okutma bekliyor". Bekleyen olay varken "Bitir" kapalıdır (yetkili cihazında); başka
  cihazda bekleyen olay olabileceği için bitiş penceresi "Bütün sayanların göstergesi 0 mı?" diye sorar. Bitişten sonra
  gelen olay reddedilir ve cihazda "Sayım bitti, bu okutmalar yazılmadı (N)" diye kalır.
- Çevrimdışıyken sayfa yeniden yüklenemez (servis çalışanı sayfa önbelleklemiyor, `public/sw.js:2`); metin: "Bağlantı
  gelene kadar bu sayfayı kapatmayın". Sayfa önbelleği bu görevde yazılmaz.

### 3.8 3.500 SKU'da başarım

- Sözlük: `[id, barkod, sku, ad, nitelik özeti, kategori kısa]`; 3.500 ürün ≈ 280 KB, sıkıştırılmış ≈ 60 KB; katalog
  sürümüyle önbellekli (değişmediyse inmez). Bellekte `Map` (barkod → ürün); okutmadan karta yerel arama, ağ beklenmez.
- Gönderim: 20 olayda bir ya da 2 sn'de bir toplu; sunucuda tek `INSERT … ON CONFLICT`.
- Tam sayımda beklenen olay sayısı 20.000–50.000; sorgular `(belge_id, urun_id)` dizininden.
- İnceleme listesi sunucuda sıralı, 200'lük sayfalar; satır sayısı 10.000'e çıkabilir.
- Kasada fark hesabı tek sorgu: t*'lar geçici tabloya, `stock_moves` `(product_id, at)` dizininden toplanır.
- Kabul ölçütleri ölçümle: okutmadan karta 100 ms altı (orta sınıf Android), 3.500 ürünlü sözlüğün ilk yüklenişi 3 sn
  altı (4G), 10.000 satırlı belgenin kasada hesabı 2 sn altı.

### 3.9 Metinler (Türkçe / İngilizce)

Panelde çeviri altyapısı yok (İngilizcesi KP-34'te). Yeni mağaza ekranları kendi iki dilli metin tablosuyla yazılır;
dil seçili şubenin profilindeki `dil`dir. KP-34 gelince bu tablo onun sözlüğüne taşınır.

| Türkçe | İngilizce |
| --- | --- |
| Sayım | Stock count |
| Yeni sayım · Tam sayım · Bölüm sayımı | New count · Full count · Partial count |
| Açılış sayımı | Opening count |
| Sayıma katıl | Join count |
| Bölüm | Section |
| Barkod okutun ya da ürün arayın | Scan a barcode or search for a product |
| Bu cihazda toplam {n} | {n} counted on this device |
| Geri al | Undo |
| Bilinmeyen barkod | Unknown barcode |
| Okunamadı, yeniden okutun | Could not read, scan again |
| Bu sayımın kapsamında değil | Not part of this count |
| Çevrimdışı · {n} okutma bekliyor | Offline · {n} scans waiting |
| Bağlantı gelene kadar bu sayfayı kapatmayın | Keep this page open until you are back online |
| Sayımı bitir | Finish count |
| Fark kasada hesaplanıyor | The till is calculating the differences |
| Sayılan · Beklenen · Fark | Counted · Expected · Difference |
| Sayım sırasında hareket gördü | Sold or moved during the count |
| Sayılmayan ürünler: Değiştirme / Sıfırla | Items not counted: Leave unchanged / Set to zero |
| Saymaya devam | Resume counting |
| Onayla · Onay geri alınamaz | Approve · Approval cannot be undone |
| Mal kabul · Stok çıkışı | Goods receipt · Stock write-off |
| İthalat beyanı no · Tedarikçi faturası no | Import entry no. · Supplier invoice no. |
| Hasarlı · Kayıp ya da çalıntı · Tedarikçiye iade · İç kullanım | Damaged · Lost or stolen · Returned to supplier · Internal use |
| Kasaya gönderildi · Kasada uygulandı | Sent to till · Applied at the till |

### 3.10 Kafe sayımıyla ilişkisi: ayrı ekran

Ayrı ekran ve ayrı tablo, çünkü:

1. **Sayılan şey farklı:** kafe hammaddeyi (`ingredients`; KG, LT, ADET, DİLİM; ondalıklı) sayar, mağaza ürünü (perakende
   kataloğu; adet, tam sayı).
2. **Kayıt modeli farklı:** kafede ay + kalem başına tek satır üzerine yazılır (sahibin 26 Ekim'de istediği sade
   "normal sayım"); mağazada olaylar toplanır, onaylanır.
3. **Defter farklı:** kafenin defteri panelde (FIFO, mühürlü dönem), mağazanınki kasada.
4. **Canlı şubeler:** kafe sayımına dokunmak Tuzla ve Marina'nın ay sonu işini değiştirir; ayrı ekran onlara hiç dokunmaz.

Ortak olanlar: telefon kalıpları (yapışık arama, büyük kutu, `enterKeyHint`, çıkış koruması) ve yeni okuyucu bileşeni.
Kafe ileride hammaddeye barkod eklerse bileşen oraya da takılır (görev değil).

---

## 4. Fatura bağlantısı

### 4.1 Model

- **Özellik kimliği değil, bağlantı.** Katalogdaki kimlikler (`OZELLIK_KATALOGU`) kasaya profilde giden açık / kapalı
  davranışlardır. Fatura bağlantısı kasaya hiçbir şey taşımaz, bir hesaba bağlanır (kimlik bilgisi, OAuth) ve durumu
  "bağlı / bağlı değil"dir: açma anahtarı bağlantının kendisidir. Katalogda kimlik açmak Tuzla ve Marina'nın kartına ve
  kafe listesine (`BRANCH_FEATURES`) dokunmayı gerektirir, karşılığında bir şey vermez (`kesif-fatura.md` §5.2 C).
  §3.4 kataloğuna kimlik eklenmez, tablonun altına not düşülür.
- **Sağlayıcı kaydı** (kod sabiti, panel `src/lib/fatura-baglantisi.ts`):
  `FATURA_SAGLAYICILARI = [{ id: "parasut", ad: "Paraşüt", ulkeler: ["TR"], paraBirimleri: ["TRY"], durum: "var" }]`,
  `faturaSaglayicilariFor(ulke, paraBirimi)`. Kenya için bugün boş liste. Bir sağlayıcı yalnız bağdaştırıcısı yazılınca
  eklenir (KP-54); listede "yakında" diye hayalî sağlayıcı durmaz.
- **Varsayılanlar:** Türkiye şubesinde bugünkü davranış bayt bayt aynı: kafe şubesi Paraşüt'te Tuzla'ya örtük bağlı,
  Türkiye perakende şubesi kendi boş hesabıyla (KP-10). Yurt dışı şubede hiçbir bağlantı yok; Paraşüt kesin kapalı.
- **Kart:** `TIPLI_AYAR_KARTLARI`'na `faturaBaglantisi` (koşul: ülkesi TR olmayan; `ulkeler`'de TR dışındaki bilinen
  ülkeler). Türkiye şubesinde görünmez; orada bugünkü Paraşüt kartı kalır. Kenya'daki kart:
  - Başlık "Fatura ve muhasebe bağlantısı"; durum "Bağlı değil · İsteğe bağlı".
  - "Bu şube bağlantı olmadan tam çalışır: satış, stok ve raporlar etkilenmez."
  - "Paraşüt bu şubede kullanılamaz: Türkiye'deki şirketler ve TL içindir."
  - "Bu ülke için hazır bağlantı henüz yok. Kullandığınız muhasebe yazılımını seçin; bağlantısı yazılınca burada
    açabilirsiniz." Seçim: Zoho Books, QuickBooks Online, Xero, Odoo, Sage, Başka (ad), Kullanmıyoruz; not. Değer
    `branch_settings`'te yeni grup `fatura` (göç yok); kaydı işlem geçmişine yazılır.
  - "KRA eTIMS bu bağlantı değildir. Satış belgesinin KRA'ya bildirimi kasanın işidir ve henüz yok; o güne dek satış
    belgesi KRA'nın kendi uygulamasıyla kesilir."
  - Muhasebeci için dışa aktarım: KP-50 yayına girince karta "Aylık dışa aktarım (Excel)" düğmesi eklenir; o güne dek
    düğme yok (sahte düğme yok).
- **Kim açar:** bugün yönetici (`yonetim`, Şube ayarları'nın bugünkü kuralı). KP-34 gelince Şube sahibi kendi şubesinin
  kartını görür ve düzenler; başka şubenin kartını göremez. Gerçek bağlantıda (KP-54) kimlik bilgisi şube başına
  şifreli saklanır (Paraşüt'ün `secret-box` kalıbı), başka şubeye sızmaz.
- **İki açığın kapanması:** Paraşüt grubunda (`PARASUT_GROUP`) ülkesi TR olmayan şube ne bağlanan ne hedef olur
  (`settingLinkError`, `settingLinkTargets`, `src/lib/branch-settings/rules.ts`); `parasutAccounts` hesabın sahibi şubeye
  de `turkiyede` bakar (`src/lib/parasut/accounts.ts`). `tests/is-turu-ekranlari.test.ts:359-364` bugün Kenya → Tuzla bağını
  geçerli sayıyor; bilerek değişir ve PR'da listelenir.

### 4.2 KP-10'un kesin kapatma kuralı

Paraşüt'ün tip kuralı (`TURKIYEDE`, `sube-tipi.ts:507,545`) yerinde kalır, ama anlamı yazıya geçer: bu şubenin tercihi
değil, **sağlayıcının kendi sınırıdır** (ülke TR, para birimi TRY). Şubenin tercihi yeni karttadır. Bugünkü şubeler için
iki koşul aynı sonucu verir; kural koda kayıttan türetilerek yazılmaz (gereksiz değişiklik), açıklama satırı ve
`docs/SUBE.md` güncellenir. Tuzla ve Marina'da hiçbir şey değişmez.

### 4.3 Para birimi KES iken Paraşüt

Kullanılamaz: Paraşüt'ün para birimleri `TRL | USD | EUR | GBP` (panel `docs/parasut-api-spec.md:164,372`; canlı API'de
denenmedi); panel her faturayı TL'ye çevirip TL defterine yazar, `invoices`'ta para birimi sütunu yok. KES'li şube Paraşüt'e
bağlansa tutarlar TL sanılır ya da Tuzla'nın toplamına karışır.

### 4.4 P3 ile ilişkisi

P3 "Faturalar, Tedarikçiler, cari, Ödemeler yabancı para birimli şubede kapalı" der. Bu istekle uyumludur: bağlantı
yokken faturalar ekranı da gerekmez. Sonuçları: (1) mal kabulde tedarikçi serbest metindir, `suppliers`'a bağlanmaz
(KP-49); (2) gerçek bir Kenya bağlantısı (KP-54) faturaları ancak `invoices`'a para birimi sütunu (yalnız ekleme) gelip
P3'ün kapısı o şube için açıldıktan sonra yazabilir; KP-54 P3'e ve P4'e bağımlıdır. (3) Kasanın mal girişi listesindeki
`faturali` bayrağı Kenya'da `false` gelir; perakende kasada o ekran zaten kapanır (KP-12).

### 4.5 eTIMS ile ilişkisi

eTIMS **vergi bildirimidir** (kasa satışı KRA'ya bildirir, fiş KRA'nın imzasıyla basılır; profilde `vergiBildirimi`),
muhasebe bağlantısı değildir. Ayrı ayar, ayrı dalga (KP-0, KP-26…29), ilk açılışta yok (karar 2). Kart bunu tek satırla
söyler. Yasal yük kalkmaz (`arastirma-dis.md` C.1). İlgili açık: Zoho Books gibi KRA onaylı bir muhasebe yazılımı
mağazanın faturasını KRA'ya kendisi bildiriyorsa, K4'te "kasadan OSCU" yerine "muhasebe yazılımı üzerinden" yolu
müşavire sorulmalıdır (perakendede fiş anında imza gerekir; günlük toplu aktarımın yetip yetmediği doğrulanmadı).

---

## 5. Plan değişikliği

### 5.1 "Sahibin kararları" bölümü

Satır 41'deki "8 ve 9'un tasarımı yazılıyor (keşif, tasarım, koda karşı eleştiri); görev satırları tasarım bitince §4'e
girer." yerine:

```
8 ve 9'un tasarımı (9 Aralık): **stoğun defteri kasada kalır, sayım, mal kabul ve stok çıkışı panelde belge olarak
telefonla okutularak yapılır** (kasa farkı hesaplar, yetkili panelde onaylar, kasa uygular; KP-45…KP-49, KP-16 değişti).
Kasada sayım ve mal kabul ekranı yazılmaz. **Fatura bağlantısı özellik değil bağlantıdır:** yurt dışı şubede Şube
ayarları'nda "Bağlı değil, isteğe bağlı" kartı, Paraşüt Türkiye'de kalır, Kenya sağlayıcısı mağazanın seçimiyle ayrı
görevdir (KP-51, KP-54). eTIMS bu bağlantı değildir.
```

### 5.2 §2 Kararlar: K3 satırı (yeni metin)

```
| K3 | Stoğun sahibi | **Kasa** defteri tutar (satışta ve iadede aynı işlemde); **sayım, mal kabul ve stok çıkışı panelde belge** olarak telefonla okutularak yapılır, kasa çeker ve uygular; panele gün sonu ve belge sonrası özet (sahibin 9 Aralık isteği) | İnternet yokken satış doğru düşer; kamera yalnız `https`'te (panel) açılır, telefon kasadan bağımsız 4G ile çalışır; kör sayım ve uzaktan onay; eTIMS stok bildirimini kasa yapar. Kasanın sözleşmesindeki "stok lafmaliyet'te" kuralına perakende istisnası KP-45'te yazılır |
```

### 5.3 §3.2 "Ne nerede durur": Stok satırı (yeni metin) ve yeni satır

```
| Stok defteri | Kasa | Satış, iptal ve iade kasada aynı işlemde; sayım, mal kabul ve çıkış panelden belge olarak gelir; gün sonu ve belge sonrası özet panele |
| Stok belgeleri (sayım, mal kabul, çıkış) | Panel | Telefonla okutulur → kasa çeker (bağlantı sorusunun işareti) → sayımda fark kasadan panele → yetkili onayı → kasa tek işlemde uygular |
```

### 5.4 §3.4 Özellik kataloğu

Değişen satırlar:

```
| `barkod` | Barkodla satış / Barcode sales | o | + | + | + | sırada (KP-15; panelde okuyucu KP-47) |
| `stok`, `malkabul`, `sayim` | Stok, mal kabul, sayım / Stock, goods receipt, count | o | + | + | + | sırada (defter KP-16; panelde belge KP-46, KP-48, KP-49) |
| `etiket` | Raf ve ürün etiketi / Label printing | - | + | + | + | sırada (KP-52, koşullu) |
```

Eklenen ya da çıkan kimlik yok. Tablonun altına not:

```
Fatura ve muhasebe bağlantısı (Paraşüt; ileride ülkenin sağlayıcısı) özellik kimliği değildir: kasaya gitmez, bir hesaba
bağlanır; Şube ayarları'ndaki kartta "bağlı / bağlı değil" olarak durur (KP-51). Yurt dışı şubede kapalı doğar, zorunlu
değildir. KRA eTIMS ayrıdır (profilde `vergiBildirimi`, Dalga 3).
```

Panelin katalog metni de değişir (KP-49'un payı): `malkabul` açıklaması "Gelen ürün kasada sayılarak stoğa girer." →
"Gelen ürün telefonla ya da okuyucuyla okutularak stoğa girer."

### 5.5 Var olan görev satırlarının yeni metni

```
| KP-12 | kasa | **Perakende ön ayarı.** `isTuru = perakende` → masasız kip, bar ve bahşiş kapalı; Masalar, Mutfak/Bar, rezervasyon, çağrı ekranı, karaoke, platformlar, seçenekler, yemek kartı, yazarkasa cihazı ayarı ve **Mal girişi (panelin hammadde defterine, §4.14)** gizli ve uçları kapalı; perakende mal kabul panelde (KP-49). Tohum değişmez: `server/sync/sitesiz-kurulum.ts` temizliği kurulum ve açılış yanıtındaki profili okur; perakendede masa yazmaz, tohumun ödeme türlerini Cash, Card, M-Pesa ile değiştirir (aynı tek işlemde). Temizlikten sonra gelen profil bunları değiştirmez, yöneticiye uyarı düşer. Eğitim kipi `demoMode`'a ve vergi bildirimi durumuna bağlanır | KP-3, KP-4 | M | Perakende kasada bu ekranlar ve uçlar yok; kafe kasasında aynı; e2e perakende taraması |
| KP-16 | kasa | **Stok defteri.** (a) `stock_moves`, `stock_balances`, `stock_docs_applied` (göç yalnız ekleme); satışta düşme, iptalde ve iadede geri alma aynı işlemde; hareket hep yazıldığı anla (geriye tarih yok); yalnız profil perakende ve `stok` açıkken; profil seviyesi +1; Yönetim › Stok: bakiye listesi, okuyucuyla arama, hareket geçmişi (`stok.yonet`); satış ekranı adet göstermez (kör sayım; sahibin S-03 kararıyla KS35'ten beri "Ürün bul" adedi gösterir, ayarla kapanır, açık sayımda gizli). (b) **Panelden stok belgesi:** bağlantı yanıtındaki `stok.isaret`, belge çekimi (§5 bütçe satırı), sayımda ürün başına ilk okutma anına göre fark, sonuç ve uygulandı bildirimleri giden kutusundan, onaylı belgeyi yeniden hesaplayıp tek işlemde uygulama, eğitim işareti; kasada sayım ve mal kabul ekranı yok. (c) **eTIMS dalgasına taşındı:** "stok yetersizse satma" (eTIMS açıkken kilitli açık) ve yetkili onayıyla anında düzeltme | (a) KP-13; (b) KP-16a, KP-22, KP-45 | M + M | Satış ve stok tek işlemde; aynı belge iki kez uygulanmaz; satış sürerken yapılan sayımda t*'dan sonraki satış farka girmez (test); kasada olmayan ürünlü belge yarım uygulanmaz; her uygulama denetim kaydında; "Denemeyi bitir" stok tablolarını temizler; kafe kasasında stok kapalı ve davranış aynı; profilsiz kasada panele stok isteği gitmez |
| KP-17 | kasa, panel | **Günler arası iade ve değişim.** (a) Fişi bul, satır seç, neden, süre ve hijyen kuralı, yetkili onayı, iade yolu: asıl fişe bağlı ayrı iade belgesi (yalnız eksi tutar, neden kodu ve alıcı adı). **Satılabilir iadede stok geri gelir; "hasarlı ya da satılamaz" iadede gelmez** (aynı işlemde `iade` ve `iade_hasarli` hareketi). (b) Değişim iki kayıttır: iade belgesi + yeni satış, fark yeni satışın ödemesidir; mağaza kredisi. (c) Gün yükünde önceki gün iadesi ayrı blok; panel kabul eder, Kasa raporu ve Satışlar'da ayrı gösterir; hesap sözleşmesi | KP-8, KP-16 | L | Aynı satır iki kez iade edilemez; satılabilir iade stoğa döner, hasarlı dönmez; iade asıl günün ve bugünün cirosunu bozmaz; kafede "önceki gün iade edilemez" kuralı aynı; "Denemeyi bitir" iade ve kredi kayıtlarını temizler |
| KP-23 | panel | **Perakende ürün ekranı:** arama, **barkodla bulma (kamera ya da okuyucu: fiyat, varyantlar, son bilinen stok)**, kategori ağacı, grup, toplu fiyat ve indirimli fiyat, vergi kodu, kategoriye toplu sınıflandırma kodu atama | KP-20, KP-47 | M | 3.500 kalemde liste akıcı (ölçüm); okutulan barkod ürünü açar; fiyat değişikliği denetim kaydında |
| KP-24 | kasa, panel | **Stok özeti panelde:** kasa gün sonunda ve her belge uygulamasından sonra ayrı uçla (`POST /api/panel/pos/stok/ozet`, dizi biçimi, gün yükünden ayrı) yollar; panelde Stok ekranı (`/panel/magaza/stok`): kalan, tükenen, eksiye düşen, son sayım tarihi (`isletme.yonet`; personel görmez, kör sayım); stok değeri yalnız yöneticiye | KP-16a, KP-20, KP-46 | M + M | 10.000 üründe yük tek istekte 1 MB altında; kafe şubesinde ekran ve istek yok; özet kasanın bakiyesiyle aynı (test) |
```

### 5.6 Yeni görevler

Yeni başlık, §4'te "Dalga 2"nin altına:

```
### Dalga 2b: mağaza stoğu panelde (sahibin 9 Aralık isteği)

| # | Depo | İş | Bağımlı | Boyut | Kabul ölçütü |
| --- | --- | --- | --- | --- | --- |
| KP-45 | kasa, panel (belge) | **Stok belgesi sözleşmesi:** kasada `docs/03-ENTEGRASYON.md`'ye yeni bölüm (§1 sahiplik satırına perakende istisnası: defter kasada, belge panelde) ve §5 bütçe satırı, AGENTS.md kural 6'ya çekim kuralı; panelde `docs/ASILPOS.md` bölümü. Bağlantı yanıtında `stok.isaret`; `GET …/stok/belgeler`, `POST …/stok/belge/sonuc`, `POST …/stok/belge/uygulandi`; dizi biçimleri, saat farkı, t* kuralı, hata kodları (`belge_degisti`, `baska_kasa`, `perakende_sube`), eğitim işareti | KP-1 | S | İki depoda aynı alan adları; her alan için "yokken ne olur"; Tuzla ve Marina'nın bağlantı yanıtının değişmediği yazılı |
| KP-46 | panel | **Stok belgesi modeli ve kasa uçları:** göç (`magaza_stok_belgeleri`, `magaza_stok_okutmalari`, `magaza_stok_belge_satirlari`; yalnız ekleme, tek açık sayım kısıtı); durum makinesi ve sunucu eylemleri (§3.5 yetki tablosu); bağlantı yanıtına `stok` (yalnız belgesi olan şubede); üç imzalı uç; hammadde mal girişi ucu perakende şubeden 409; işlem geçmişi kayıtları; `docs/MAGAZA-STOK.md` | KP-20, KP-45 | M | Tuzla ve Marina'nın bağlantı yanıtı bayt bayt aynı (altın test); aynı olay iki kez gelince bir kez yazılır; onaylanmış belge iptal edilemez; başka kasa anahtarı 409; müdür başka şubenin belgesini hiçbir yoldan okuyamaz |
| KP-47 | panel | **Barkod okuyucu bileşeni:** klavye gibi okuyucu dinleyicisi (zamanlama eşiği, Enter soneki, olayı yutma), kamera (`BarcodeDetector`, yoksa `barcode-detector` çoklu doldurucusu; WASM panelden sunulur), sağlama hanesi, aynı kod susturması, ses ve titreşim; CSP'ye yalnız `'wasm-unsafe-eval'` | — | M | Android Chrome, iPhone Safari ve masaüstü Chrome'da EAN-13 okunur (elle deneme listesi PR'da); okuyucunun yazdığı kod odaktaki kutuya düşmez, insan yazımı düşer; güvenlik başlıkları testi yalnız bu yönergeyle değişir |
| KP-48 | panel | **Mağaza sayımı ekranları** (telefon önce): Sayımlar, okutma, ilerleme, dosyadan yükle, bitir, inceleme ve onay, iptal; çevrimdışı kuyruk (IndexedDB) ve saat farkı; iki dilli metin tablosu (şubenin `dil`i); `TipliEkran`'a `yalnizSubede` (Tümü'de gizli) ve perakende koşulu; menü yerleşimi; kafe sayım kartına "Mağaza sayımı" bağlantısı (yalnız perakende şubede); `e2e` rotaları | KP-46, KP-47 | L | Tuzla ve Marina'nın menü ağacı ve Tümü menüsü PR öncesiyle aynı (test); personel hiçbir yanıtta beklenen miktarı almaz (test); iki cihazın aynı ürünü saydığı ve çevrimdışı kuyruğun boşaldığı e2e; tam sayımda sayılmayanlar kararı seçilmeden onay olmaz; 3.500 ürünlü sözlük ve 100 ms ölçümü PR'da; 320 px ve kasa bilgisayarında tarama |
| KP-49 | panel | **Mal kabul ve stok çıkışı ekranları:** okut → adet, kaynak türü ve no, serbest tedarikçi adı, birim maliyet (`muhasebe.oku`), Tamamla; çıkış nedenleri (`isletme.yonet`); perakende şubede panelin Zayi & ikram ekranı kapanır (`TIPLI_EKRANLAR`, kafede); katalogda `malkabul` metni | KP-46, KP-47 | M | Personel maliyet alanını hiçbir yanıtta almaz; tamamlanan belge kasada uygulanınca durumu "uygulandı"; kafe şubesinde Zayi aynı |
| KP-53 | panel | **Mağaza hesaplarının görünürlük taraması:** müdür ve personel rolüyle Kenya şubesi seçiliyken L'Affogato'nun ürün, fiyat, hammadde, tedarikçi ve rakamlarının hiçbir ekranda, eylemde, asistanda ve dışa aktarımda görünmediği test; bulunan açıklar aynı PR'da ya da adı konmuş görevle kapanır | KP-20, KP-23, KP-48 | S | Tarama testi yeşil; Kenya personeline panel hesabı bu PR'dan sonra açılır |
```

Dalga 1b'ye eklenecek satır:

```
| KP-51 | panel | **Fatura ve muhasebe bağlantısı isteğe bağlı:** (a) Paraşüt grubunda ülkesi TR olmayan şube ne bağlanan ne hedef (`settingLinkError`, `settingLinkTargets`, `parasutAccounts`); (b) sağlayıcı kaydı `FATURA_SAGLAYICILARI` (bugün yalnız Paraşüt, TR/TRY); (c) yurt dışı şubede Şube ayarları kartı "Fatura ve muhasebe bağlantısı: bağlı değil, isteğe bağlı" (Paraşüt'ün kullanılamadığı, ülkede hazır bağlantı olmadığı, eTIMS'in ayrı olduğu; kullanılan yazılımın seçimi `branch_settings` › `fatura`, işlem geçmişine yazılır); `docs/SUBE.md` ve `docs/PARASUT.md`'ye kural | KP-10 | S | Tuzla ve Marina'nın Şube ayarları sayfası ve Paraşüt hesapları aynı (test); Kenya şubesi Tuzla'ya bağlanamaz, Türk şubesi Kenya'ya bağlanamaz (`tests/is-turu-ekranlari.test.ts:359-364` bilerek değişir); P9'dan önce yayında |
```

Dalga 4'e eklenecek satır:

```
| KP-50 | panel | **Muhasebeci için dışa aktarım (yurt dışı şube):** aylık Excel: gün gün brüt satış, vergi koduna göre matrah ve vergi, ödeme türleri (M-Pesa ayrı), iadeler, stok çıkışları; şubenin para biriminde; KP-51 kartına düğme | P6, P11, KP-6b, KP-17 | M | Tutarlar kasanın Z'leriyle aynı (test); TL ile KES hiçbir dosyada birleşmez; Türkiye'nin muhasebe paketi aynı |
```

Dalga 5'e eklenecek satırlar:

```
| KP-52 | panel | Etiket basımı: raf etiketi (ad, fiyat, barkod) ve barkodsuz ürüne mağaza içi kod (EAN-13 20–29 önekli RCN ya da Code128 SKU), A4 etiket kâğıdına PDF. **Koşul:** §9 soru 6'nın yanıtı "barkodsuz ürün var" ise ilk açılış kümesine girer |
| KP-54 | panel | Yurt dışı şubenin muhasebe sağlayıcısı bağdaştırıcısı (mağazanın seçtiği; aday Zoho Books, KRA onaylı, OAuth): şube başına şifreli kimlik, bağla / ayır, kartta durum; `invoices`'a para birimi sütunu (yalnız ekleme) ve o şube için P3 kapısının açılması; kalem eşleme perakende kataloğuna. **Koşul:** S3'ün yanıtı ve müşavirin onayı; P3, P4, KP-20 yayında; mağaza kendisi bağlayacaksa KP-34 |
```

### 5.7 §5 Sıra (eklenecekler)

- Panel koluna: `KP-20 → KP-46 → KP-48, KP-49 → KP-53`; `KP-47` paralel (bağımlılığı yok), KP-48 ve KP-49'dan önce;
  `KP-51` P9'dan önce, her an.
- Kasa koluna: `KP-13 → KP-16a → KP-16b`; `KP-16b` ayrıca KP-22 ve KP-45'e bağlı.
- Panelde göç sırası: KP-20 → KP-46 → KP-24 (aynı şema dosyası). Kasada göç sırası değişmez (KP-16b göçsüz; üç tablo
  KP-16a'nın göçünde).
- Kasa birleşme sırası: `server/sync/` bağlantı işleyicisine yazanlar KP-16b ve KP-24 (bu sırayla).
- İlk açılış için yeni kritik yol: KP-20 → KP-46 → KP-48 → **açılış sayımı** (gerçek kullanıma geçtikten sonra) ve
  KP-13 → KP-16a → KP-16b.

### 5.8 §6 İlk açılış kümesi

Yeni metin:

```
Mağazada ilk satış için gerekenler (eTIMS'siz, sahibin 8 Aralık kararı): **KP-1 … KP-22 (KP-20b dahil; KP-16c hariç,
eTIMS dalgasına geçti), KP-32, KP-41 … KP-49, KP-51, KP-53.** eTIMS dalgası (KP-0, KP-16c, KP-26 … KP-29) sonradan gelir;
o güne kadar satış belgesini mağaza başka yoldan keser.
```

Açılış koşullarına eklenecek iki madde:

```
5. Kenya personeline ve müdürüne panel hesabı KP-53'ün taraması yeşil olduktan sonra açılır.
6. Açılış sayımı panelde (KP-48, açılış işaretiyle) kasa gerçek kullanıma geçtikten sonra yapılır ve uygulanır; stok
   defteri bundan doğar.
```

"Açılışı beklemeyenler" satırına KP-50 eklenir; KP-52 ve KP-54 Dalga 5'te koşula bağlı.

### 5.9 §10 "Doğrulanmayanlar"a eklenecekler

```
- Panelde kamerayla okutma: iPhone Safari'de çoklu doldurucunun hızı; CSP'ye `'wasm-unsafe-eval'` eklenince başka
  sayfanın etkilenmediği; Bluetooth okuyucunun tuş aralığı.
- Madame Coco'da adetle satılmayan ürün (metre gibi) olup olmadığı.
- Kenya'daki muhasebe yazılımının KRA'ya satış bildirimini (eTIMS) mağaza adına yapıp yapamayacağı ve perakende fişi için
  yeterli olup olmadığı.
```

---

## 6. Riskler ve doğrulanmayanlar

| Risk | Karşılığı |
| --- | --- |
| Fark ve uygulama kasanın bağlantı sorusunu bekler (en çok 10 dk her biri); kasa kapalıysa sayım bekler | Ekranda dürüst metin; kasada Yönetim › Stok ya da "Panelden şimdi al" hemen çeker; belge kaybolmaz, bekler |
| Kasa ile panelin saati farklı; t* çevresindeki satış yanlış tarafa düşer | Çekimde ölçülen saat farkı; ±2 dk'lık "hareket gördü" işareti; yetkili satırı reddedip yeniden saydırır |
| Kör sayımın delinmesi: sayan kişi kasada ya da panelde stok rakamını görür | Kasada stok listesi `stok.yonet`, satış ekranında adet yok; panelde Stok ekranı `isletme.yonet`; personel hiçbir yanıtta beklenen almaz (KP-48 testi). Müdür hem sayıp hem onaylarsa kör değildir: ilke olarak sayımı personel yapar (rehber metni), engellenmez |
| Kenya personeline panel hesabı L'Affogato'nun verisini açabilir (bugün perakende şubede Ürünler kafe ürünlerini gösteriyor) | KP-53 açılış koşulu; KP-34 (Şube sahibi, işletme geneli ekranlar kapalı) |
| iPhone'da kamera çoklu doldurucuya ve CSP değişikliğine bağlı | KP-47; olmazsa Bluetooth okuyucu (tam sayım için zaten önerilir: kamera yavaş) |
| Kasa bilgisayarında panel açıkken müşteri ekranı odağı kasa penceresine geri çeker (`docs/05-KASA-BILGISAYARI.md:285`), okuyucu yanlış pencereye yazar | Sayım kasa bilgisayarında yapılacaksa müşteri ekranı o sırada kapalı ya da sayım telefondan; KP-48 PR'ında kasa bilgisayarında elle denenir |
| Aynı şubede iki bağımsız kasa sunucusu iki defter tutar | Belgeyi ilk çeken kasa sahiplenir, öbürü 409; sahibe "kaç kasa" sorusu (§9 soru 4) |
| Tam sayımda unutulan raf toplu sıfırlanır | Sayılmayanlar kararı zorunlu ve varsayılansız; listesi ve adedi gösterilir; onay penceresi net eksi adedi yazar |
| Olay tablosu büyür (tam sayım başına 20–50 bin satır) | Dizinli; yıllık birkaç tam sayımda sorun beklenmez; arşiv görevi gerekmez (ölçülmedi) |
| eTIMS gelince kasa stok yetersizken satış kesemez; mal kabul panelden en çok 10 dk gecikmeyle gelir | KP-16c'de kasada anında yetkili düzeltmesi; o dalgada ölçülür |
| Sahip "fatura entegrasyonu"nda eTIMS'i de kastediyorsa plan K4'ün yönü değişir | S1 |
| Kartın sağlayıcı seçimi beklenti yaratır ("seçtim, neden bağlanmıyor") | Metin "bağlantısı yazılınca burada açabilirsiniz" der; seçim yalnız bilgi |
| `kurumsal` ("şirketlere faturalı satış") ev ve yaşamda varsayılan açık; Kenya'da faturalı satış eTIMS'siz yasal fatura üretmez | Davranışı yok (`sirada`); KP-15b'de alıcı PIN'i fişe yazılır ama "fatura" denmez; sahibin S1 yanıtına göre varsayılanı gözden geçirilir |

Doğrulanmayanlar: Paraşüt'ün KES desteklemediği yalnız depodaki API notundan (canlı API denenmedi); KRA onaylı
entegratör listesi ve Zoho Books'un Kenya veri merkezi; Madame Coco'nun bugün kullandığı sayım düzeni ve cihazları;
mağazada barkodsuz ve adetle satılmayan ürün; kasa sayısı; KP-20'nin tablo adları (burada `perakende_urunler`);
başarım hedefleri ölçülmedi, tahmindir; boyutlar tahmindir.
