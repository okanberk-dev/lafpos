# Uzaktan erişim: AsilPOS'a kafenin dışından canlı bakmak

AsilPOS'un sunucusu kafedeki kasa bilgisayarında çalışır (`docs/05-KASA-BILGISAYARI.md`). Kafenin Wi-Fi'ındaki
tabletler ona yerel adresle bağlanır. Patron evden ya da yoldan aynı ekranları **Tailscale** ile açar: masalar,
adisyonlar, bar ekranı, kasa, raporlar, patron paneli ve yönetim, kafedeki ekranlarla aynı anda güncellenir
(sunucu olayları anlık iletir). Uzaktan yapılan her işlem kafedeki gibi PIN ve yetkiyle olur, denetim
kaydına düşer.

## 1. Neden Tailscale

| Yol | Durum |
|---|---|
| **Tailscale** (önerilen) | Kasa bilgisayarı ve telefon aynı özel ağa girer; bağlantı uçtan uca şifreli, yalnız sizin hesabınızdaki cihazlar görür. Modemde ayar yok, sabit IP gerekmez. Kişisel kullanım ücretsiz |
| Modemden port açmak | **Yapmayın.** AsilPOS internete açılır, PIN'i tahmin etmeye çalışan herkes kapıya gelir |
| Bulut sunucusu | Kafede internet kesilince kasa durur; AsilPOS bilerek yerelde çalışır (`docs/06-TEK-SISTEM.md`) |

Gün sonu rakamları lafmaliyet'e zaten gider (`docs/03-ENTEGRASYON.md`); Tailscale anlık ekranlar ve uzaktan
işlem içindir.

## 2. Kurulum (bir kez, 10 dakika)

1. **Kasa bilgisayarı:** https://tailscale.com/download adresinden Windows sürümünü kurun, Google ya da
   Apple hesabınızla girin. Saat yanındaki Tailscale simgesinden **Preferences › Run unattended**'ı açın:
   Windows'a kimse girmeden de (elektrik kesintisinden sonra) bağlı kalır.
2. **Telefon:** App Store ya da Google Play'den Tailscale'i kurun, **aynı hesapla** girin.
3. Kafede AsilPOS'ta **Yönetim › Ağ ve uzaktan erişim**'i açın. "Dışarıdan (Tailscale)" kartında "Bağlı"
   yazar; adres `http://100.x.y.z:4000` ve karekodu oradadır.
4. Telefonda Tailscale açıkken karekodu okutun ya da adresi yazın, PIN'inizle girin. iPhone'da Safari › Paylaş ›
   "Ana Ekrana Ekle" ile uygulama gibi açılır; Android'de bu http adresinde yalnız kısayol eklenir (adres çubuğuyla;
   `docs/05-KASA-BILGISAYARI.md` §5).

AsilPOS'un Windows kurulumu güvenlik duvarında 4000 numaralı portu yalnız kafenin ağına ve Tailscale aralığına
(`100.64.0.0/10`) açar; başka ayar gerekmez. Git ile kurulan bilgisayarda Windows ilk açılışta izin sorar:
"Özel ağlar"ı işaretleyin.

## 3. Ayrıntılar

- **Adres değişmez:** Tailscale cihaza sabit bir `100.x` adresi verir. Tailscale'de MagicDNS açıksa
  bilgisayarın adıyla da açılır (`http://<bilgisayar-adı>:4000`).
- **HTTPS (isteğe bağlı):** kasa bilgisayarında yönetici komut isteminde `tailscale serve --bg 4000` AsilPOS'u
  `https://<bilgisayar-adı>.<tailnet>.ts.net` adresinde geçerli sertifikayla sunar. Tarayıcı bu adreste ekran
  kilidini ve panoyu da açar. Bu yolda bütün uzak istekler sunucuya bilgisayarın kendisinden gelmiş görünür:
  PIN deneme sınırı uzaktaki cihazları birbirinden ayıramaz, adres yine yalnız sizin Tailscale ağınıza açıktır.
  Kapatmak: `tailscale serve reset`.
- **Funnel kullanmayın:** `tailscale funnel` AsilPOS'u herkese açık internete çıkarır.
- **Personel telefonları** uzaktan erişime gerek duymaz; kafede yerel adresle bağlanır. Tailscale hesabına
  yalnız patron ve yönetici cihazlarını ekleyin.
- **Bağlantı kopunca** ekranın üstündeki durum noktası kırmızıya döner, AsilPOS kendini yeniden bağlar.

## 4. AsilPOS Uzaktan (Vercel): kurulumsuz

Telefona uygulama kurmadan, herhangi bir tarayıcıdan: `https://lafpos.laffogato.net` (eski `lafpos.vercel.app` adresi
aynı yere gider), e-posta ve parolayla ("Üyelik" aşağıda). Patron
paneli, masalar, açık adisyonların kalemleri, bar kuyruğu ve Raporlar (aşağıda) salt okunurdur: sipariş, ödeme ve adisyon iptali
kafedeki kasadan ya da Tailscale ile yapılır. Personel, rol, Tükendi, kasa ürünü ve gün sonu işlemleri **Uzaktan yönetim**'den
kasaya, siteden ve panelden gelen ürünün fiyatı Asil yönetim paneline gider (`docs/UZAKTAN-YONETIM.md`). Kafedeki sunucu canlı özeti (`server/sync/cloud.ts`) şu ritimle iter:

- **Değişiklikte** (sipariş, ödeme, masa, bar): en sık 15 sn'de bir; aradaki değişiklikler bir sonrakine girer.
- **Değişmeyen özet gitmez:** içerik aynıysa istek atılmaz (özetin, açılış verisinin ve panelin saati değişiklik
  sayılmaz). Sunucu 5 dk'da bir nabızla bakar.
- **Gün açıkken** nabız özet değişmese de iter: uzaktan panelin saati ve adisyon süreleri 5 dk'da bir tazelenir.
- **Gün kapalıyken** (gece) nabız değişmeyen özeti yalnız son itmenin üstünden 15 dk geçtiyse iter: boşta 15 dk'da
  bir (bir değişiklikten sonraki ilk boş itme, nabız 5 dk'da bir baktığı için 15-20 dk içinde). Uzaktan sayfadaki
  "… itibarıyla" saati son itmenin saatidir.

Bulut özeti Upstash Redis'te tutar (`api/uzaktan.ts`), ekran gün açıkken 15 sn'de bir, kapalıyken 60 sn'de bir
yenilenir (aşağıda "Upstash bütçesi"). Maliyet ve kâr, PIN'ler, müşteri telefonları gitmez. Mağazada önceki
günlerin satışına bugün yazılan iadeler (KS24, KP-11/6) patron özetinde `iadeler` (`{count, total}`; Z'nin
`oncekiGunIadeleri` kuralı, belgenin yazıldığı iş günü), son gün sonu kartında (`lastClose.iadeler`) Z'nin bloğundan;
yalnız iadesi olan günde (iadesiz gün ve kafe özeti bayt bayt aynı). Ekran ikisini "Önceki gün iadeleri" satırında,
ciroya katmadan gösterir (`tests/iade.test.ts`).

- **Upstash bütçesi** (`tests/uzaktan-kota.test.ts`): ekran gün boyu açık kalsa da ücretsiz planın komut sınırına
  yaklaşmasın diye:
  - **Hızlı komut sorusu (K1, docs/UZAKTAN-YONETIM.md):** kasa başına soru başına tek komut; boşta 60 sn'de bir (gün açık
    ya da kapalı; günde ~1.440), Uzaktan yönetim ekranı açıkken ya da komut bekliyorken 20 sn'de bir (saatte +120). Kasada
    uzaktan yönetim kapalıysa hiç sorulmaz. Ekranın kendi yoklaması değişmedi.
  - **Sürüm kaydı:** her dükkânın özet sürümü tek bir hash'te (`lafpos:surum`, alan dükkân kimliği; kasanın son
    itmesinin anı, içerik özeti, açılış verisinin özeti, gün açık mı). Görünümün her yoklaması yalnız bunu okur
    (HGETALL, tek komut): dükkân listesi, en son veri gönderen dükkân ve sürüm aynı okumada. Eskiden istek başına
    dükkân listesi iki kez ve bütün özet (~100 KB) okunurdu.
  - **Koşullu yanıt (ETag, 304):** canlı uçlar (`reports/patron`, `floor`, `kitchen`, `kitchen/board`, `orders/<id>`)
    sürümle, `bootstrap` açılış verisinin kendi özetiyle etiketlenir. İstemci (`src/lib/api.ts`, yalnız Uzaktan
    derlemesinde) etiketi adresle saklar ve `If-None-Match` ile sorar; sürüm aynıysa 304 döner, özet Redis'ten
    okunmaz, ekran aynı nesneyi tutar. `auth/me` ve bar ekranının boş Hazır ve Geçmiş sekmeleri Redis'e hiç gitmez.
  - **Değişmeyen özet yeniden yazılmaz:** kasanın gün açıkken 5 dakikalık nabzı içerik aynıysa yalnız sürümü
    ilerletir (HMGET + HSET; aynı okuma dükkânın şube bağını da getirir, §6); özetin saatleri sunulurken sürümün anına çekilir, "son güncelleme" ve "Kafeden veri
    gelmiyor" uyarısı eskisi gibi çalışır. Özetin süresi (7 gün) günde bir uzatılır; özet silinmişse sürüm düşer ve
    kasanın bir sonraki itmesi yazar. Eski ya da yeniden gönderilen özetin denetimi de yalnız sürümü okur.
  - **Büyük özet sıkıştırılır (KS24, KP-11/7; `api/uzaktan.ts` `ozetDegeri`/`ozetOku`):** mağazanın büyük kataloğu
    açılış verisinin içinde gider (10.000 üründe birkaç MB). JSON metni 512 KB'ı aşan özet Redis'e `gz:` önekli gzip
    (base64) olarak yazılır, okunurken açılır; komut sayısı aynı (tek SET, tek GET), değer birkaç kat küçük. Eşiğin
    altındaki özet (bugünkü kafeler) eskisi gibi düz JSON, bayt bayt aynı. Kasanın itmesi değişmedi. Bu sürümden önceki
    bulut önekli değeri okuyamaz (JSON hatası, 503; sessiz yanlış okuma yok): geri alınırsa kasanın bir sonraki
    değişikliği düz yazar.
  - **Menü işareti (tetik B; 1 Aralık 2026, `api/_menu-isareti.ts`, `tests/uzaktan-menu-isareti.test.ts`):** Asil yönetim
    paneli bir şubenin menüsünü yazınca `POST /api/uzaktan/menu-isareti {sube, isaret}` atar (imza öteki uçlarla aynı
    kural, anahtar `ASILPOS_UZAKTAN_PANEL_SECRET`; değişimde `_ONCEKI` de kabul edilir). Bulut değeri sürüm hash'ine
    `menu:<şube>` alanı olarak yazar: işaret başına tek HSET. Kasa menüyü panelden alıyorsa (kip `karma` ya da `panel`)
    itmenin imzalı gövdesinde şubesini söyler (`menuSube`); bulut alanı itmenin zaten yaptığı HMGET'e ekler ve yanıta
    `menu` koyar (değer varsa). **İtmede yeni komut yok** (nabız yine HMGET + HSET, değişiklik HMGET + SET + HSET);
    görünümün HGETALL'u şube başına bir küçük alan fazla okur, alanı dükkân saymaz. Kasa yanıttaki işaret yeniyse ve
    uyguladığından farklıysa panelin menü ucunu koşullu çeker (`docs/03-ENTEGRASYON.md` §4e "İstek ve tetik"). Kasanın
    anahtarı (ortak ya da şube, şimdiki ya da önceki) bu uçta 403, gövde okunmaz; imzasız 401; anahtar tanımlı değilse ya
    da bir kasa anahtarıyla aynıysa 503 (`not_configured`, `panel_key_invalid`) ve hiçbir şey yazılmaz; bozuk gövde 400
    `bad_body`, şube (`[a-z0-9-]{1,24}`) ya da işaret (`"<n>.<p>"`) biçimi tutmazsa 400 `invalid` ve `field`; 1 KB'tan
    büyük gövde 413. Tuzla ve Marina'nın işareti ayrı alanda. Eski kasa `menuSube` göndermez, yanıtı aynı kalır; eski
    bulut alanı yok sayar, kasa menüyü öbür yollardan öğrenir. Anahtar yalnız iki Vercel projesinde (`lafpos` ve Asil
    yönetim paneli) durur, kasaya gitmez.
  - **Panelin kasa ucu (O1; 4 Aralık 2026, `api/_panel-kasa.ts`, `tests/kontrol-bulut.test.ts`):** Asil yönetim
    panelinin Yönetim konsolu kasaların güncellemesini Merkez'e gitmeden yönetir: `POST /api/uzaktan/panel/kasa`
    `{ islem, kurulum?, build? }`, menü işaretiyle aynı anahtar, imza ve kapı sırası (405, 503, 413, kasanın anahtarı 403,
    imzasız 401, bozuk gövde 400; 2 KB). `liste`: Merkez'in satırları (`installView`, anahtar yok) ve her satırda `sube`
    (Merkez'in şube kodu `kod` büyük harfle ve en çok 12 karakter tutulur; `sube` onun küçük harflisi, panel kendi şube
    kimliğiyle bunu eşler), `enYeni` ve GERİ1 listesi `surumler` (en çok 10). `simdi-guncelle`: Merkez'in "Şimdi
    güncelle"si (`requestUpdateNowFor`; `sonuc` `istendi | guncel | kip | sabit`, `not`, hedef `build`/`surum`: kasa sabitse
    sabitlenen sürüm). `sabitle` `{ build }`: kasaya `surum.sabit` komutu Uzaktan'ın komut yoluyla (aynı denetimler: kasa
    bağlı, sürüm kanalın listesinde, göç ve menü kipi uyumu; kasa yeniden denetler), sahip yetkisiyle "Asil yönetim
    paneli" adına; yanıt komut ucununki. `sabit-kaldir` `{ at? }`: Merkez'in "Sabitlemeyi kaldır"ı; `at` verilirse
    yalnız o anki sabitleme kaldırılır (arada yenisi konduysa 409 `pin_changed`). İşlemler yalnız lisansı aktif ve süresi
    geçmemiş kurulumda (409 `license_inactive`), bilinmeyen kurulum 404. İşlem isteğinin imzası tek kullanımlık
    (`lafpos:panel-kasa:imza:<özet>`, 10 dk; aynı imzayla ikinci istek 409 `replay`). "Şimdi güncelle" ve "Sabitlemeyi
    kaldır" Uzaktan › Geçmiş'e `kasa.panel` satırı olarak ("Asil yönetim paneli" adıyla), sabitleme komut satırı olarak
    düşer. Sahibin Merkez oturumu yolu değişmedi.
  - **Yoklama:** gün açıkken 15 sn (kasa en sık 15 sn'de bir iter: satıştan ekrana en geç ~30 sn), gün kapalıyken
    60 sn, açılış verisi ve menüdeki Masalar 5 dk. Sekme gizliyken (telefon kilitli, başka sekme) hiç sorulmaz,
    görünür olunca bir kez yenilenir. Salon ve adisyon da 15 sn; bar ekranında yalnız aktif fişler yoklanır.
  - **Raporlar:** kasanın "bugün"ü, dönemin ve kıyas döneminin günleri ve ek sekmelerin verisi tek MGET'te (60
    anahtarlık parçalar); kasanın rapor itmesinde de "bugün" günlerle birlikte okunur.
  - Bir saat açık Patron paneli (gün açık, tek dükkân): sakin saatte (yalnız nabız) 1116 komut yerine 276, her
    dakika satışta 1260 yerine 480, gece (gün kapalı) 1092 yerine 72; Redis'ten okunan veri saatte ~38 MB yerine
    ~1,3 MB (sakin). Kafe bağlanmadan (demo) istek başına iki küçük komut.
  - **Uzaktan yönetim** (`api/_kontrol.ts`, `docs/UZAKTAN-YONETIM.md`, `tests/kontrol-bulut.test.ts`): Merkez nabzının
    komut sayısı artmaz (komut yokken yine MGET + SET + MGET). Kuyruk işareti `lafpos:kontrol:var:<kurulum>`, kasa
    özetinin parmak izi `…:ozet:<kurulum>` ve kasaya giden son komutun anı `…:teslim:<kurulum>` (kasaya ulaşan komut
    iptal edilmez) kurulum kaydıyla aynı MGET'te; kuyruk (HASH `…:komut:<kurulum>`) yalnız işaret varsa okunur. Özet
    (`…:durum:<kurulum>`, en çok 64 KB) ve sonuçlar (LIST `…:gecmis:<kurulum>`, en çok 100 satır) yalnız değişince
    yazılır; saatlik sayaç `…:sayac:<kurulum>:<saat>` (2 saat). Panelin `kontrol/durum` yoklaması MGET + LRANGE
    (bekleyen varken + HVALS); bir komut GET + HLEN + INCR + HSET + SET. Panel üyeleri: `lafpos:uye:<e-posta>` (rol
    ve isteğe bağlı şubeleri yalnız davetle eklenende), `lafpos:uye-davet:<e-posta>` (kodun özeti, 7 gün), `lafpos:uyeler`
    (küme); rol ve şubeler oturumun okuduğu üye kaydından gelir. Sahibin kaydı bir dakika bellekte tutulur; panelden
    eklenen üyeninki istek başına bir GET ile taze okunur (daraltma hemen geçerli olsun). Panel erişiminin geçmişi
    (LIST `lafpos:kontrol:uye-gecmis`, en çok 100 satır): sahibin değişikliği ve üyeliğin açılması başına LPUSH + LTRIM; yoklamaya
    girmez, yalnız sahip Geçmiş'i açınca bir LRANGE.
  - **Platform gelen kutusu** (Yemeksepeti, Getir; `docs/PAKET-PLATFORMLARI.md`): kasanın 20 saniyelik çekimi iki
    liste (iptaller, siparişler) için LRANGE + LLEN, silmesi liste başına LRANGE ve silinen kayıt başına LREM. Kutu
    restorana ayrılınca da (`?restoran=`, kimlik Vercel'de tanımlıysa) kasa yalnız kendi iki listesini okur: komut
    sayısı ortak kutuyla aynı, şube eklense de artmaz (Getir'de kimlik kasada saklanır, girişi düşen kasa da kendi
    kutusunu ister). Yalnız sorgusuz istek, yani güncellenmemiş eski kasa ya da Getir'e hiç girememiş yeni kurulum,
    ortak listeyle birlikte bütün restoranlarınkini okur (restoran başına iki LRANGE + iki LLEN fazla).
  - Geçiş: bu sürümden önce yazılmış kayıt (`lafpos:dukkanlar`, eski kasanın `lafpos:snapshot`'ı) sürüm yokken
    okunmaya devam eder (koşullu yanıt yok); kasanın ilk itmesi sürümü yazar, `lafpos:dukkanlar` artık yazılmaz.

- **İnternet yokken** itme gidemez; özet kaybolmaz, bir sonraki itme son hâli taşır. İnternet gelince bekleyenlerle
  birlikte hemen bir kez itilir (`server/sync/catch-up.ts`, `docs/05-KASA-BILGISAYARI.md` §6 "İnternet yokken").
  Kafede durum alanı "İnternet yok · N kayıt bekliyor", sonra "Bekleyenler gönderildi"; son başarılı itme Yönetim ›
  Genel bakış › Sistem sağlığı › AsilPOS Uzaktan'da.
- **Anlık ciro (patron paneli):** bugünün cirosu, adisyon sayısı ve ortalaması, açık masaların tahsil edilecek
  tutarı, ödeme türleri, yazarkasadan geçmeyen kart ve nakit (Gün içi; kör kasa kuralıyla, `docs/04-YAZARKASA.md`
  §4.2), geçen haftanın aynı günüyle "bu saate kadar" kıyas ve saat saat grafik (bugün ve geçen
  hafta aynı gün), uyarılar (iptal, ikram, indirim sıçraması) canlı özetten gelir: satıştan en geç ~15 sn sonra
  itilir, sayfa gün açıkken 15 sn'de bir koşullu yeniler (yeni yoklama yok; özet değişmediyse 304). Durum satırı saniyesiyle "son güncelleme 14:05:09" yazar; gün açıkken son
  veri 10 dakikadan eskiyse (kasa nabzı 5 dk'da bir) "Kafeden veri gelmiyor" uyarısı çıkar (`remoteFreshness`,
  `src/lib/remote.ts`). Gün kapalıyken son gün sonunun kartı: Z, ciro, adisyon, ödeme türleri, yazarkasadan geçmeyen ve
  kasa farkı (beklenen, sayılan; kasa rakamları yalnız patron rolü kasa rakamlarını görüyorsa, kör kasa kuralı; bu alandan
  önce kapanan Z'de yazarkasadan geçmeyen satırı yok). Maliyet ve kâr yok.
- **"Bugün" kıyasları (patron paneli, kafede ve Uzaktan'da aynı; 22 Kasım 2026):** ciro kartında adisyon, ortalama
  adisyon ve masada oturan kişi; altında **Kıyas** kartı: dün, geçen hafta aynı gün ve geçen ay aynı gün (takvimde aynı
  gün; "22 Ekim Perşembe" gibi tarih ve gün adı yazılı). Her satır tutar, adisyon, fark (₺, işaretli) ve değişim
  (ok, işaret, yüzde; renk tek başına değil). Gün sürerken kıyas o günün **aynı saatine kadar** (gün başından, 05:00,
  aynı dakikaya kadar kapanan adisyonlar), küçük satırda o günün gün sonu toplamı; gün kapanınca tam gün; gün henüz
  açılmadıysa kıyas günlerinin gün sonu, yüzdesiz. O tarihte iş günü yoksa (kafe kapalıydı, AsilPOS'a geçişten önce)
  "Veri yok" yazar, ₺0 değil; geçen ayda o gün yoksa (31 Ekim → Eylül) "Eylül ayında 31 yok". Altında **Gün boyu
  ciro** (bugün ve geçen hafta aynı gün birikimli, üst üste; dokununca ya da oklarla saatin iki değeri, ekran okuyucuya
  tablo), **Hafta ve ay** (hafta Pazartesi'den, ay 1'inden bugüne; önceki hafta ya da ayın aynı gün sayısıyla, aynı
  gün aynı saate kadar; geçen ayda bugünün günü yoksa önceki ayın tamamı) ve **gün sonu tahmini** (yalnız gün sürerken,
  "tahmini" etiketli: son 4 aynı haftagününün bu saate kadarki payı Σ aynı saate kadar / Σ gün sonu; bugünkü ciro bu
  paya bölünür; en az 2 satışlı gün ve %10 pay gerekir). En çok satanlar ilk 5 ve geçen haftanın aynı günü (aynı saate
  kadar adet ve değişim).
  - Hesap `shared/today-stats.ts`'te (saf; kasa ve Uzaktan aynı kod), ölçüt Raporlar › Ciro'nunki: kapanmış POS
    adisyonu (online ödenmiş sipariş, ikram ve ödenmez dışı), adisyon tutarı olan kapanmış adisyon, İstanbul iş günü.
    Hafta ve ay kıyası Raporlar'ın kıyas dönemiyle (`comparison`) aynı rakamı verir (`tests/patron-kiyas.test.ts`;
    altın testler `tests/today-stats.test.ts`: eksik gün, gün aşırı kapanış, hafta ve ay sınırı, 29-31 gün farkı).
    Bilinen iki fark: ayın 1'inde Raporlar'ın "Bu ay"ı tek gün olduğundan geçen haftanın aynı gününe, buradaki ay kıyası
    önceki ayın 1'ine bakar; kıyas döneminin önceki bir gününde kıyas saatinden sonra kapanan adisyon (gün ertesi güne açık
    kalıp geç kapanan) burada tam gün sayılır.
  - Upstash bütçesi değişmez: kasa girdiyi patron özetine koyar (`stats`: kıyas günlerinin kapanış dakikaları, hafta ve
    ay için geçmiş günlerin toplamı, en çok satanların geçen haftaki kapanışları; birkaç KB). Girdi saatten bağımsızdır,
    yalnız satışla değişir; "aynı saate kadar" kesimini ekran özetin anıyla yapar. Yeni Redis okuması ya da yoklama
    yok, kıyas her yoklamada yeniden okunmaz (304 aynı). `stats` göndermeyen eski kasada (güncelleme gün
    kapanınca kurulur; o güne dek kasa eski derlemeyle iter) Uzaktan girdiyi bulutta zaten duran gün raporlarından kurar
    (`api/uzaktan.ts` `withStats`, `shared/remote-calc.ts` `statsFromReports`; yanıtta `stats.src: "rapor"`): kıyas
    günlerinin kapanış dakikaları gün raporunun `closes`'undan (yoksa saatlik kırılım, o da yoksa gün sonu toplamı ve
    satırda "gün sonu" notu), hafta ve ay toplamı geçmiş günlerin raporundan. Yeni yoklama yok: okuma yalnız özetin zaten
    okunduğu yanıtta (sürüm değişti) yapılır ve işlev örneğinin belleğinde yarım saat tutulur (dükkân başına yarım saatte
    en çok bir okuma, ~65 anahtar, iki MGET; `tests/uzaktan-kota.test.ts` "eski kasa"). Kasa güncellenince bu yol
    kendiliğinden kapanır. Gün raporu da yoksa (kafe bağlı değil, demo özeti) kart özetin iki rakamıyla çizilir: dünün gün
    sonu toplamı ve geçen haftanın bu saati (`summaryCompares`).
- **Raporlar:** kasa her iş gününün rapor özetini ayrıca iter (`server/sync/cloud-reports.ts`,
  `POST /api/uzaktan/rapor`): ciro ve döküm, ödeme türleri, yazarkasadan geçmeyen kart ve nakit (`s.off`; eski kasanın
  gününde yok, dönemde böyle bir gün varsa Ciro satırı yazmaz, `sumOffDevice`), satış türleri, KDV, ürün ürün satış (maliyetsiz), saatlik
  dağılım, Z numaraları, iptal, ikram, ödenmez, zayi, indirim, personel satışı ve kapanışların dakikası (bugünü
  içeren dönemin "aynı saate kadar" kıyası). Rakamlar Raporlar'ın kendi servisleriyle kurulur; Uzaktan'daki Raporlar
  (Ciro, Ürünler, Saatlik, Personel) dönemin günlerini toplar ve kafedekiyle aynı rakamı verir
  (`tests/uzaktan-raporlar.test.ts`). Fiş dili Türkçe olmayan mağazada (0.96.0) ürün satırının adı rengi ve bedeniyle
  gelir; satırın anahtarı ürünün kimliğidir ve değişmez, ad bulutta yalnız metindir (docs/03 §4 "Kasanın kendi
  listelerinde çeşit"). Dönem en çok 400 gün; kıyas dönemi 420 günden eskiyse boş görünür.
  - Ritim: bugün ve dün değişiklikte en sık 5 dk'da bir (değişmeyen gün gitmez); ilk açılışta geçmiş 400 gün dakikada
    7 günlük paketlerle (yaklaşık bir saat); sonra günde bir kez, gün kapalıyken aynı tarama yalnız sonradan değişen
    günü (ör. eski güne ödeme iptali) iter. İnternetsizken gidemeyen gün kuyrukta bekler, durum alanında sayılır
    ("Uzaktan raporu N gün"); internet dönünce catch-up onu bir kez gönderir.
  - Upstash: gün başına bir anahtar `lafpos:rapor:<dükkân>:gun:<tarih>` (dükkân Merkez'e bağlı kasada kurulum
    kimliği, bağlı olmayan eski kasada `default`), süresi günün kendisinden 420 gün (EXAT); kasanın "bugün"ü `lafpos:rapor:<dükkân>:son`. Okuma
    parça parça MGET (60 gün). Eski özet (aynı günün önceki kuruluşu) yenisini ezmez.
  - **Ek sekmeler** (hazırlama süresi, adisyonlar, paket platformları, iptal, ikram, indirim ve ödeme iptali
    listeleri, happy hour) ve CSV'ler de uzakta: kasa her günün tek günlük çıktısını ayrı anahtarda iter
    (`lafpos:rapor:<dükkân>:ek:<tarih>`), dönem `shared/remote-calc.ts` ile kasadaki kuralla birleşir; CSV satırları
    `shared/report-csv.ts`'ten (kasa da aynısını kullanır). Dönemde ürünün kategorisi kasadaki gibi bugünkü (itme
    bugünkü kategori haritasını taşır); gün aşırı ödeme (adisyon başka günde) dönemin içine düşüyorsa kapanmışların
    ödemesi ve adisyonun ödeme türü sayılır (`xpay`). Yalnız lafmaliyet aktarımı kafede. Kasadakiyle eşitlik
    `tests/uzaktan-raporlar.test.ts`. CSV'nin biçimi şubenin (KP-11, 3. dilim): sürüm kaydı başka para birimi
    söyleyen (`p`) şubede virgül ayraç, noktalı ondalık, şubenin kesri ve "2026-12-11 19:20" tarih (`csvBicimi`, kasanın
    işlem kodları listesiyle aynı); Türk lirası şubede Excel'in Türkçe ayarı, baytı bugünkü. Ciro'nun KDV dökümü oran
    başına; vergi kodlu şubede (günün KDV satırının beşinci öğesi) oran ve kod başına: aynı orandaki iki kod (%0 sıfır
    oranlı ile muaf) iki satır, anahtar ve sıra kasadaki gibi (`shared/vergi.ts`). Kodsuz veride döküm bugünkü.
  - **Yeniden gönder:** Redis silinir ya da eksik kalırsa Yönetim › Ağ ve uzaktan erişim › AsilPOS Uzaktan ›
    "Raporları yeniden gönder" gönderim geçmişini sıfırlar; tarama 400 günü yaklaşık bir saatte yeniden iter.
  - **Silinen günler:** "Denemeyi bitir" ve "Geçişi tamamla" (`server/services/deneme.ts`) kasada sildiği günlerin
    tarihlerini silmeyle aynı işlemde yazar (`sync_state` `cloud.reports.silinen`). Sıradaki canlı bakışta (en geç 5 dk)
    o tarihlere satışsız gün raporu (`n: 0`, ek verisiz) gider: bulut eski deneme raporunun ve ek verisinin üstüne yazar,
    Uzaktan o günü gün listesine ve toplamlara katmaz. API değişmedi. O tarihte AsilPOS günü kaldıysa (deneme günüyle aynı
    tarihte gerçek gün) ya da geçmiş ciro (ModPOS) günü varsa boş gün gitmez, aynı bakışta o günün raporu gider (deneme
    satışı çıkmış hâliyle; günlük taramayı beklemez). Gidemeyen tarih
    listede kalır; "Raporları yeniden gönder" listeyi silmez. Daha önce gönderilmiş ama kasada artık hiçbir şeyi olmayan
    tarih (bu sürümden önce yapılmış geçiş) günlük tarama ona gelince (en geç bir gün) aynı yolla boşaltılır
    (`tests/deneme-uzaktan.test.ts`).
  - Buluta gitmez: maliyet, kâr ve komisyon, PIN'ler, müşteri adı ve telefonu (ödenmez kişisi "Müşteri"), iptal,
    ikram, indirim ve iade nedenleri.
- **Güncelleme kanalı da bu projede:** aynı derleme `dist/web/guncelleme/`'yi yazar (`npm run kanal`): kafedeki
  kasa `https://lafpos.laffogato.net/guncelleme/surum.json`'dan yeni sürümü alır (anahtarsız; ayrıntı
  `docs/05-KASA-BILGISAYARI.md` §6 "Otomatik güncelleme"). `vercel.json` `/guncelleme/*`'ı arayüz sayfasına çevirmez.
- **Kimlik: açılış ekranı, simge ve manifest AsilPOS** (30 Kasım 2026). Kasa ile Uzaktan aynı `index.html`'den ve aynı
  `public/` klasöründen derlenir; kasada açılış ekranı, simge ve manifest işletmenin markasıdır (L'Af), Uzaktan ürünün
  kendi yüzüdür. Fark yalnız Uzaktan derlemesinin çıktısında yapılır (`vite.config.ts` `uzaktanKimligi`): eklenti
  `src/lib/remote.ts`'teki `REMOTE` ile aynı kuralla çalışır (`VITE_ASILPOS_UZAKTAN=1`, eski adıyla da; tarayıcı
  demosunda kapalı).
  - **Açılış ekranı:** `index.html`'in karosundaki L'Af harfleri ve çekirdeği yerine AsilPOS işareti yazılır (noktalar
    `src/lib/imza.ts` `ASILPOS_ISARET`; üç turuncu nokta çekirdeğin katmanında, açılışta o yerine düşer) ve kare işaretin
    biçemi sayfanın biçemine eklenir. React'teki eş (`src/components/Acilis.tsx`) Uzaktan'da aynı katmanları çizer.
  - **Simge ve manifest:** `public-uzaktan/`'taki dosyalar paket yazıldıktan sonra kasanınkilerin (`public/`) üstüne,
    **aynı adreslere** yazılır: `/favicon.ico`, `/favicon.svg`, `/manifest.webmanifest`, `/icons/icon-32.png`,
    `icon-192.png`, `icon-512.png`, `icon-maskable-512.png` ve `apple-touch-icon.png`. Manifest'in adı "AsilPOS Uzaktan";
    `id`, `start_url`, `scope`, görünüm ve renkler kasanınkiyle aynı: ana ekrana eklenmiş Uzaktan aynı uygulama kalır.
    `public/sw.js` değişmedi; bildirimin simgesi (`/icons/icon-192.png`) adresinden AsilPOS olur.
  - **Kasa aynı kalır:** `index.html` ve `public/` kasanın hâliyle durur; bayraksız derlemelerde (`npm run build`,
    Windows paketi, güncelleme kanalı: `kanal.mjs` bayrağı siler) ve demoda eklenti hiçbir şey yapmaz. Yeni bir kimlik
    dosyası (simge boyu, manifest alanı) `public/`'e eklenirse AsilPOS karşılığı `public-uzaktan/`'a da eklenir.
  - **Simgeleri üretmek:** `node scripts/uzaktan-simge.mjs` (Chromium ister: e2e'deki gibi `ASILPOS_E2E_CHROME`, yoksa
    kurulu Chrome) `public-uzaktan/`'a `favicon.svg`, `favicon.ico` (16, 32, 48) ve `icons/*.png` yazar. Görünüm
    uygulamadaki `AsilPosKaro`: gece karosu, açık noktalar, turuncu çizgi. PNG'ler kasanınkilerle aynı boyda ve kuralda
    (opak, tam kare; maskable'da işaret güvenli alanda), sekme simgelerinde işaret büyür ki küçük boyda okunsun. Betik
    CI'da koşmaz, dosyalar depoda durur: işaret ya da ölçüler değişince yeniden çalıştırılır. `manifest.webmanifest`
    elle yazılır.
  - **Telefonda eski simge:** iPhone ana ekrana eklenen simgeyi ve adı eklendiği an saklar. AsilPOS simgesi için
    kısayol silinip Safari'den yeniden eklenir; yeniden eklenen uygulamada giriş ve Merkez › Telefon bildirimleri ›
    "Bu telefonda aç" yeniden yapılır (silmeyen eski simgeyle çalışmayı sürdürür). Android'de Chrome manifest'i kendisi
    yeniler (birkaç gün sürebilir).
  - **Denetim:** `tests/uzaktan-kimlik.test.ts` (etkinlik kuralı, dönüşüm, dosyalar, kasanın kimlik dosyalarının sabit
    özetleri) ve `e2e/uzaktan.mjs` (Uzaktan, kasa ve demo çıktılarının karşılaştırması; tarayıcıda açılış ekranı,
    manifest ve simgeler).
- **Üyelik (e-posta ve parola):** Vercel'de `ASILPOS_UYE_EPOSTA` (virgülle birden çok e-posta) tanımlıysa giriş e-posta
  ve parolayla çalışır ve gerçek veri yalnız üyeye açılır; parolasız görünüm ve `ASILPOS_UZAKTAN_PAROLA` o zaman
  kullanılmaz. Parola hiçbir ortam değişkeninde ya da dosyada durmaz: üye ilk girişte ("Üyeliği oluştur") kendisi
  belirler, Redis'te yalnız scrypt özeti (`lafpos:uye:<e-posta>`) saklanır. İlk girişte davet kodu istenir
  (`ASILPOS_UYE_DAVET`, gizli, en az 8; büyük-küçük harf, boşluk ve tire fark etmez): e-postayı bilen başkası üyeliği
  sahipten önce açamaz; kod tanımlı değilse üyelik açılmaz. Üyelik bir kez açılır (sonraki deneme 409); parolayı
  sıfırlamak için Upstash'te o anahtar silinir, üye giriş ekranında "İlk kez mi giriyorsunuz? Üyeliği oluştur"a
  basıp davet koduyla yeniden oluşturur (başka üye varken de). Oturum 30 gün; imzaya parola
  özeti girer, parola değişince bütün oturumlar düşer. Deneme sınırı aynı (IP başına 15 dakikada 8); yanlış parola ve
  bilinmeyen e-posta aynı yanıtı alır ve aynı sürede (her yolda tek parola özeti). Kafe bağlanmadan önce site demoya yönlenmez: giriş ekranı görünür, demo orada
  "Demoyu dene" bağlantısıdır (`tests/uzaktan-uyelik.test.ts`, `e2e/uzaktan.mjs`). Ortamdaki e-posta sahiptir; sahip
  panelden başkasını da ekler (Uzaktan yönetim › Panel erişimi: yönetici ya da yalnız görür): kişiye bir kez görünen
  kişisel davet kodu verilir (7 gün), ilk girişte o kodla parolasını belirler. Kaldırılanın kaydı silinir, sonraki
  isteği oturumu kapatır; ortamdaki e-posta panelden değişmez (`tests/kontrol-bulut.test.ts`).
- **Panel erişiminin geçmişi (0.131.0; `tests/uzaktan-uye-gecmisi.test.ts`):** sahibin davet, yeni kod, rol, şube, sahiplikten
  çıkınca kalacağı rol, iki adım sıfırlama ve kaldırma işlemlerinin her biri ile davetlinin üyeliğini açması tek satır yazar: ne
  yapıldı, kime, kim yaptı (e-posta; ortak parolayla giren sahipte `parola`), ne zaman, şube seçildiyse hangi şubeler. Davet
  kodu, parola, özetleri ve iki adımın sırrı yazılmaz.
  - **Yeri:** kasaların geçmişinden ayrı, işletmenin tek listesi (`lafpos:kontrol:uye-gecmis`, son 100 satır). Okuyan uç
    `GET /api/kontrol/uye-gecmis` yalnız sahibe açıktır (başkasına 403; şubesi sınırlı üyeye de kapalı), çünkü satırda e-posta var.
    Ekranda Uzaktan yönetim › Geçmiş'te "Panel erişimi" kartı: hangi şube seçiliyse seçilsin aynı liste.
  - **Ne zaman yazılır:** değişikliği yapan yazımın hemen ardından, temizlik komutlarından önce: temizlik düşerse (503) satır
    durur, yeniden denemek onu ikinci kez yazmaz. Kaldırmada satırı kaydı silen istek yazar. Reddedilen ya da çakışan istek ve
    kayıttakini yeniden seçen istek satır yazmaz; yeniden davet ("Yeni kod") her seferinde yazar, çünkü önceki kod geçersiz
    olur. Satır yazılamazsa işlem yine yapılmıştır: yanıt başarılı kalır, sunucu günlüğüne e-postasız bir uyarı düşer.
  - Üyenin kendi hesabındaki işlemler (parolası, iki adımı, dili) ve ortam değişkeniyle iki adım sıfırlama listede yoktur.
- **Üye başına şube (M-K7; 0.93.0; `api/_kapsam.ts`):** sahip, panelden eklediği kişinin göreceği şubeleri seçer: davette
  sorulur ("Bütün şubeler" ya da "Seçili şubeler"; varsayılan yok), sonra kişinin Erişim satırındaki "Şubeler"den değişir.
  - **Kayıt:** üye ve davet kaydının isteğe bağlı `subeler` alanı, dükkân kimlikleri (en çok 20). Alan yoksa bütün şubeler
    (0.93.0 öncesi üyeler ve davetler değişmeden böyle), boş liste hiçbir şube; okunamayan ya da bozuk alan kapalı sayılır.
    Ortamdaki sahip ve parolalı giriş sınırlanmaz. Kapsam role ek bir süzgeçtir, rolü genişletmez.
  - **Kapı:** her eylemin sınıfı `EYLEMLER` tablosundadır (`acik`, `makine`, `kisisel`, `sube`, `kume`, `isletme`) ve kapı
    işlemden önce bir kez çalışır. Sınırlı üyeye bütün işletmeyi yöneten eylemler (Merkez, erişim, anahtarlar, asistan ayarı,
    bildirim aboneliği) kapalıdır; kapsamında olmayan şube, hiç olmayan şubeyle aynı yanıtı alır (404 `sube_yok`). Şube
    listesi, "Tümü"nün toplamı, para birimi, ayar farkı ve asistanın araçları yalnız kapsamdan kurulur. Hiç şubesi olmayan
    üyeye 404 `uye_subesiz` ve ekranda ne yapılacağı. **Yeni uç tabloya sınıfıyla yazılır:** yazılmazsa sınırlı üyeye
    kapalıdır ve kaynak taraması düşer.
  - **Tek şubeli üyenin dili (0.123.0):** kapsamı tek şube olan üyenin `auth/me` yanıtında `tekSube: true` vardır; dil
    seçmediyse hesap ekranları da o şubenin dilindedir (`docs/10-DIL.md` §1). Alan yoksa bugünkü kural.
  - **Anında:** kapsam her istekte üye kaydından okunur; daraltma sonraki istekte geçerlidir, oturum düşmez. Kayıt
    okunamazsa istek 503 alır, geniş görünüm verilmez. Açık ekran kapanan şubeyi bırakır ve baştan açılır; birden çok
    şubede şube listesi açık ekranda 5 dakikada bir yenilenir (bir HGETALL ve adlar için bir MGET), seçicide kapanan şube
    kalmaz. Üye ve davet kaydının her değişikliği yalnız okunan kayıt duruyorsa yazılır (`KAYIT_BETIGI`, `DAVET_BETIGI`,
    `DAVET_YAZ_BETIGI`): daraltma, davet, davetin kabulü ve üyenin kendi yazımı aynı anda gelse de son seçim kalır.
  - **Fiyat:** panelin kendi yetki denetimi aynen kalır; Uzaktan'ın kapısı ondan önce çalışır. Sınırlı üyede şube yalnız
    kasanın imzalı özetinden alınır; yanıtta ve Geçmiş'te öteki şubelerin adı yazılmaz.
  - **Uçlar:** `POST /api/kontrol/uye` `subeler` ister (null: bütün şubeler; yoksa 400 `sube_sorulur`);
    `POST /api/kontrol/uye-sube` `{eposta, subeler, rol?}` yalnız sahibe açık.
  - **Bir sahibi sahiplikten çıkarma sırası:** (1) çıkacak kişi en az bir kez giriş yapmış olmalı; (2) kalan sahip
    Uzaktan yönetim › Erişim'de o kişinin satırındaki "Sahiplikten çıkınca" ile rolünü ve göreceği şubeleri yazar (kişi
    sahipken etkisizdir) ve satırda göründüğünü denetler; (3) e-posta `ASILPOS_UYE_EPOSTA`'dan çıkarılır (en az bir sahip
    kalmalı) ve proje yeniden dağıtılır; (4) Erişim'de kişinin seçilen rol ve şubelerle göründüğü denetlenir. Kişi parolasını
    ve oturumunu korur. (2) hiç yazılmadıysa kişi sahiplikten çıktığı an panele giremez, sahip Erişim'den davet edebilir.
    **Kişi önceden panele davetle eklenmiş, sonra sahip yapılmışsa** satırında "Sahiplikten çıkınca" zaten yazılıdır ve o rol
    ve şubeler geçerli olur ("Bütün şubeler" dahil): (3)'ten önce o satır her durumda okunur, gerekirse değiştirilir.
    Telefon bildirimleri yalnız sahiplere gider: sahiplikten çıkanın aboneliği kendiliğinden düşer (aşağıda "Telefon
    bildirimleri"); kişinin bir şey yapması gerekmez.
  - **Kasa yeniden kurulunca:** `subeler` kurulum kimliklerini tutar, yeniden kurulan kasa yeni kimlik alır (eski kimliğin
    son rakamları yedi gün durur). Şubeleri seçilmiş kişiler yeni kurulumu kendiliğinden görmez: sahip Erişim'de o kişilerin
    "Şubeler"inden şubeyi yeniden seçer (sahiplikten çıkınca seçimi dahil). Sahip ve bütün şubeleri gören kişi yeni kasayı
    hemen gördüğünden fark etmeyebilir.
  - Testler: `tests/uzaktan-uye-subeleri.test.ts` (bütün eylemler üzerinde döngü, sınıf taraması, "Tümü", asistan, davet,
    sahiplikten çıkma), `e2e/uzaktan.mjs` (davette seçim, şubesiz üye).
- **İki adımlı giriş (TOTP, isteğe bağlı; 0.57.0):** her üye Uzaktan yönetim › Hesabım'dan açar: parola, sonra karekod
  (ya da elle girilecek anahtar) telefonun doğrulama uygulamasına okutulur, uygulamanın ilk koduyla açılır; kapatmak
  parola ve güncel kodla. Varsayılan kapalı, hiçbir üyeye zorunlu değil: sırrı olmayan üyenin girişi değişmez (aynı
  yanıt, aynı Redis komutları, aynı deneme sınırı). Açık üyede `uzaktan/giris` parola tuttuktan sonra `kod` ister: yoksa
  401 `totp_required` (giriş ekranı kod adımını açar), yanlış ya da kullanılmışsa 401 `bad_totp`. Deneme sınırı iki
  katmanlı: girişin IP sayacı (IP başına 15 dakikada 8, kod denemeleri dahil; o IP'den herhangi bir başarılı girişte
  sıfırlanır) ve üye başına kod sayacı `lafpos:totp-deneme:<e-posta>` (15 dakikada 5 yanlış kod, IP'den bağımsız; yalnız o
  üyenin kendi doğru koduyla silinir, yanlış parola ve kodsuz istek saymaz). Sınır dolunca ikinci adım, hangi IP'den
  gelirse gelsin, girişin sınır yanıtını verir: 429 `rate_limited` (Hesabım'daki açma ve kapatma da aynı sayaçla). Böylece
  parolayı bilen biri kodu başka IP'lerden ya da araya kendi başarılı girişini sokarak tahmin edemez; bedeli, o kişinin
  üyenin kod adımını 15 dakikalığına kilitleyebilmesidir (parola zaten sızmıştır: değiştirin). Sayaç önce artar, sonra
  kod denenir, eşzamanlı istekler de sınırı aşamaz. RFC 6238: HMAC-SHA1, 6 hane, 30 sn, ±1 adım; kullanılan adım
  `lafpos:totp:<e-posta>`'da 90 sn durur ve tek bir Redis betiğiyle (EVAL, "yalnız büyükse yaz") yazılır: aynı kod ikinci
  kez, eşzamanlı iki istekte de, geçmez. Sır (20 bayt) üye kaydının `t` alanında AES-256-GCM
  ile şifreli durur; anahtar `ASILPOS_CLOUD_SECRET`'ten HKDF-SHA256 ile türer, ek veri üyenin e-postası (Redis tek başına
  sızarsa sır açılmaz, başka kayda taşınırsa da açılmaz). Anahtar değişiminde (§7) `_ONCEKI` tanımlıyken eski değerle de
  açılır ve yalnız o üyenin kendi girişinde yeni anahtarla yeniden yazılır; önceki değer, iki adımı açık her üye bir kez
  girene kadar durmalı (§7, 4. adım). Önceki değer
  silinmiş ve sır açılamıyorsa giriş 503 `totp_unreadable` der (kapı kapalı kalır, aşağıdaki kurtarmayla açılır). Açma
  uçları üyenin kendi oturumuyla (`GET /api/uzaktan/iki-adim`, `POST …/baslat`, `…/onayla`, `…/kapat`); bekleyen sır
  `lafpos:totp-bekleyen:<e-posta>`'da şifreli ve 10 dakika; yanlış parola ya da kod burada 403 (oturum düşmez). Oturumlar
  açınca ve kapatınca düşmez (imzaya yalnız parola özeti girer). Sır yalnız açma yanıtında, üyenin kendisine bir kez
  görünür; günlüğe yazılmaz.
  - **Telefon kaybolursa:** sahip Uzaktan yönetim › Erişim'de kişinin satırındaki "İki adımı sıfırla" ile sırrı siler
    (ortamdaki başka sahip için de; kendisininkini buradan değil Hesabım'dan kapatır). Kişi yalnız parolasıyla girer,
    isterse yeniden açar. İz üye kaydında durur (`ts`: an ve sahibin e-postası), satırda "İki adım … sıfırlandı" diye
    görünür ve panel erişiminin geçmişine yazılır (yukarıda).
  - **Sahibin kendisi:** Vercel'de tek seferlik `ASILPOS_UYE_IKI_ADIM_SIFIRLA=<e-posta>` (virgülle birden çok) girilir,
    yeniden dağıtılır; o e-postayla doğru parolayla yapılan ilk girişte sır silinir, kod sorulmaz (iz `ortam`). **Girişten
    sonra değeri silin ve yeniden dağıtın:** değer tanımlıyken o üye iki adımı açamaz (açsaydı bir sonraki girişte
    yeniden silinirdi; Hesabım bunu yazar). Değer parolayı atlatmaz.
  - Denetim: `tests/uzaktan-iki-adim.test.ts` (RFC 6238 örnekleri, sırsız girişin değişmediği, kod, yeniden kullanım,
    IP ve üye başına deneme sınırı, eşzamanlı aynı kod, anahtar değişimi, ortamdan sıfırlama, Hesabım uçları, Erişim'de sıfırlama, sızıntı taraması),
    `tests/uzaktan-iki-adim-arayuz.test.ts` ve `e2e/uzaktan.mjs` (giriş ekranında kod adımı, Hesabım'ın pencereleri,
    Erişim'de sıfırlama).
- **Üye girişi ve İndir (siteden kurulum):** giriş ekranı sitenin "Üye girişi"dir; girişten sonra menüde **İndir**
  (`/indir`, yalnız Uzaktan derlemesinde). Kafeden veri gelmemişken üye girişten sonra doğrudan kabuksuz İndir'i görür;
  sayfa yarım dakikada bir `/api/uzaktan/durum`'a bakar, kafe bağlanınca canlı görünüm kendiliğinden açılır.
  Sayfa kanalın yanındaki anahtarsız web kurucusuna bağlanır: `/guncelleme/AsilPOS-Kur.cmd` (`npm run kanal`
  yazar, `scripts/kasa/windows/kurulum/web-kurucu.mjs`; `vercel.json` onu indirme olarak sunar). Dosya herkese
  açıktır ama gizli bir şey taşımaz (`tests/web-kurucu.test.ts`); bağlantı yalnız oturumda görünür. Kurucu cmd ve
  PowerShell 5.1 iki dilli tek dosyadır: yönetici izni ister, kanalın surum.json'unu okur (okunamazsa içine gömülü
  derlemeyi kullanır), Node'u nodejs.org'dan, better-sqlite3'ün Windows ikilisini GitHub'dan, uygulama yükünü
  kanaldan SHA-256 ile doğrulayarak indirir, `asilpos.nsi` ile aynı klasörleri, görevi, güvenlik duvarını,
  kısayolları (aynı listeden aynı betikle: `app\kurulum-yenile.mjs kisayollar`) ve Uygulamalar kaydını yazar: kurulan
  program kurulum dosyasınınkiyle aynıdır, Windows CI ikisini kurup karşılaştırır (`docs/05-KASA-BILGISAYARI.md` §9).
  Yeniden çalıştırmak onarır ya da son sürüme günceller (gün açıksa sorar, önce veritabanının kopyasını alır).
  Kurulum dosyasının Kaldir.exe'si yoksa kaldırma `LafPOS-Kaldir.ps1` ile. Tam kurulum dosyası (AsilPOS-Kurulum.exe)
  GitHub Releases'ta kalır: depo özel ve Vercel NSIS derleyemez; İndir sayfası iki yolun aynı programı kurduğunu söyler.

- **Merkez (`/merkez`): dükkânlar, lisans, seçerek güncelleme** (`api/_merkez.ts`, kasada `server/sync/merkez.ts`,
  kural `shared/lisans.ts`, `tests/merkez.test.ts`, `tests/denetim-merkez.test.ts`). Yalnız sahibin oturumuyla
  (ortamdaki üye ya da parolalı giriş); parolasız görünümde ve panele eklenen yönetici ya da izleyicide uçları 403
  `remote_admin` (oturum düşmez), kafe bağlanmadan örnek satır salt okunur.
  - **Kayıt:** kasa ilk açılışta gizli anahtar üretir, kurulum kimliği anahtarın özetidir (sha256'nın ilk 24'ü;
    `sync_state` `merkez.kimlik`, deneme bitirme silmez): kimliği gören başkası onu kendi anahtarıyla kaydedemez.
    Merkez adresi `ASILPOS_MERKEZ_URL`, yoksa `ASILPOS_CLOUD_URL`; `ASILPOS_MERKEZ_URL=0` kapatır, ne ortak
    anahtar ne şube anahtarı varsa da kapalıdır. İnternete ilk çıktığında `POST /api/merkez/kayit`, kafe anahtarıyla
    (şube anahtarı ya da `ASILPOS_CLOUD_SECRET`; §6) imzalı: dışarıdan kimse kurulum açamaz; aynı kimliğe başka anahtar 409 (kasa o zaman yeni
    kimlik üretir), IP başına saatte 10 kayıt, onay bekleyen en çok 50 (429). Merkez'de "Onay bekliyor". Sonra 5
    dakikada bir `POST /api/merkez/nabiz`, kurulumun kendi anahtarıyla imzalı (`x-laf-kurulum` + imza başlıkları):
    sürüm, güncelleme durumu, gün açık mı. Nabız yalnız kendi alanlarını ayrı anahtara yazar
    (`lafpos:merkez:durum:<id>`): panelin aynı anda verdiği lisans ya da hedef ezilmez. Güncelleme sorunu bildirimi
    yalnız onaylı (aktif) dükkândan, sabit metinle ve kurulum başına 6 saatte en çok bir kez gider. Kayıt Merkez'de
    silinirse (panelde "Kaydı sil" ya da Redis sıfırlandı; 404) kasa bir sonraki nabızda yeniden kaydolur.
  - **Lisans:** onaysız kurulum kuruluştan 14 gün deneme; aktif lisans bitiş gününün (Uzaktan'da "Son gün")
    sonuna (İstanbul) kadar, bitişsiz süresiz. Bitişe 14 gün kala yalnız uyarı ("Lisans … tarihinde bitiyor"; kasada
    ayar yetkisi olana sarı şerit, panelde "Yakında bitiyor"). Pasif ya da süresi dolmuşta önce uyarı (kasada sarı
    şerit), 7 gün sonra yeni satış kapanır (adisyon açma, kalem ekleme, platform siparişi kabulü 403
    `license_blocked`; otomatik kabul "lisans kapalı" deyip siparişi bekletir); tahsilat, kalem taşıma, sitede ödenmiş
    online sipariş, kayıtlar ve raporlar her durumda açık. Kasa son yanıtı (`merkez.son`) saklar ve kendi saatiyle
    hesaplar.
    **Çevrimdışı kural (kesin): internetsiz kasada satış hiç kapanmaz.** Satışın kapanması için kasanın lisans
    kaydını Merkez'den son 15 dakikada (`CONFIRM_MS`, üç nabız) almış olması gerekir; değilse süresi dolmuş lisans en
    çok uyarıdır ("kasa Merkez'e ulaşamıyor, satış sürüyor"). Böylece sahibin uzattığı lisansı henüz alamamış kasa
    durmaz; bedeli, internetten kopan kasanın kapanmamasıdır. Panel aynı kuralı kasanın son görülmesiyle hesaplar
    (`shared/lisans.ts` `licenseState` `confirmedAt`). **Lisans zorlayıcı değildir:** Merkez adresi yoksa
    (`ASILPOS_MERKEZ_URL=0`, `ASILPOS_CLOUD_URL` ya da `ASILPOS_CLOUD_SECRET` tanımsız) lisans uygulanmaz; kasanın
    ayarlar.env'ine erişen kişi kapatabilir. Durum Yönetim › Ayarlar ve yedek › Sürüm ve güncelleme'de (lisans, son
    günü, şube kodu).
  - **Şube kodu:** sahip dükkânın ayarlarında verir ("TZL"; büyük harf, rakam ve tire, en çok 12). Nabzın yanıtıyla
    kasaya gider (`kod`), Yönetim › Ayarlar ve yedek › Sürüm ve güncelleme'de ve fişin başlığında ("Şube Tuzla · TZL",
    bootstrap `branch`) görünür. lafmaliyet'in şube kimliğinden (`branchId`) ayrıdır, sistemler arasında gitmez.
  - **Şimdi güncelle (uzaktan):** dükkânın ayarlarında "Şimdi güncelle" (`POST /api/merkez/simdi-guncelle`): hedef
    kanalın son derlemesi olur, kasa bir sonraki nabızda alır ve kasadaki "Şimdi güncelle"nin isteğini yazar; gün
    açıkken kurdurmaz (`docs/05-KASA-BILGISAYARI.md` §6). Panelde kasa alana kadar "Güncelleme istendi". Uzaktan
    yönetimin "Gün sonu al ve güncelle"si aynı kaydı yazar (`api/_merkez.ts` `requestUpdateNow`: hedef, gönderim anı,
    istek), isteğe gün sonunun komut kimliğiyle (`guncelleKomut`, nabzın yanıtında): kasa önce komutları uygular,
    güncellemeyi ancak o gün sonu uygulandıysa ister. Gün sonu reddedildiyse ya da 30 dakikada kasaya gelmediyse istek
    güncelleme başlatmadan kapanır ve kayda düşer; gönderilen hedef geçerli kalır (olağan yoldan gün kapanınca kurulur).
    Gün sonu kasaya gitmeden iptal edilirse bulut isteği de geri alır (`withdrawLinkedUpdate`; istek hâlâ o gün sonuna
    bağlıysa), hedef kalır. Eski kasa alanı görmez, isteği hemen işler.
  - **Geride kalan kasa (TUT-1, 0.13.0):** yeni kaydolan dükkân "Otomatik" başlar (eskiden "Ben gönderince"; silinip geri
    gelen dükkân eski seçimini korur). Kasa kanalda kurmadığı ilk derlemeden beri iki gündür eski derlemedeyse
    (`shared/surum-geride.ts`; sabitlenmiş sürüm sayılmaz) Tümü satırında "… gündür eski sürüm" rozeti çıkar ve nabızda
    onaylı dükkânın patronuna günde en çok bir bildirim gider (`guncelleme` türü, "Kasa eski sürümde"). Kanal okunamazsa
    iddia yok.
  - **Seçerek güncelleme:** dükkân "Ben gönderince" ya da "Otomatik" (yeni dükkânda varsayılan). Panelde dükkânlar seçilip
    "Güncelleme gönder": hedef kanalın o anki son derlemesi olur. Nabzın yanıtı hedefi taşır; güncelleyici
    (`guncelle.mjs` `merkezCap`) kanalda daha yeni derleme görünce sunucuya (`/api/kasa/guncelleme-durumu`, yalnız bu
    bilgisayardan; Merkez'le imzalı konuşan sunucudur) sorar. Gönderilen hedef "kurulabilir" iznidir, üst sınır değil:
    kanal yalnız son derlemeyi tutar, hedef kurulu derlemeden yeniyse kasa gün kapanınca kanalda o an olanı kurar
    (gönderimden sonra main'e yeni PR girse de). Hedef kurulu derlemeyi geçmiyorsa beklenir. Sunucuya ulaşamazsa son
    bildiği kararda kalır; Merkez kapalıysa kanalın son sürümünü izler (eski davranış). Durum "Yeni sürüm … hazır;
    Merkez'den gönderilince kurulacak". Panel satırı kasanın bildirdiği durumu gösterir: "İndiriliyor", "Gün kapanınca
    kurulacak", "Kuruldu", "Sorun çıktı, eski sürüme döndü".
  - **Önceki sürüme dönüş ve sürüm sabitleme (GERİ1, `docs/03-ENTEGRASYON.md` §4g):** Uzaktan › Kasa › "Sürüm" kartı
    kanalın son 10 sürümünü (`/guncelleme/surumler.json`, aynı sitenin statik dosyası) kasanın son nabzına göre
    denetimleriyle gösterir (gün kapalı, veritabanı uyumu, menünün kaynağı, sabitleme). "Bu sürüme dön" (yalnız sahip,
    kasa bağlıyken; onay penceresinde şube, sürüm, denetimler ve zorunlu neden) var olan komut yoluyla `surum.donus`
    komutunu kuyruğa koyar (`POST /api/kontrol/komut`; bulut denetimleri önceden yapar, reddederse 409 ve nedeni). Kasa
    komutu kendi ucuyla uygular (yeniden denetim, adlı yedek, sabitleme, denetim kaydı), sonucu Geçmiş'e gelir; dönüş
    bitince Merkez satırı ve kart "0.4.1 sürümüne dönüldü" der, kim, ne zaman, neden ipucunda. Nabız yeni iki alan taşır:
    `sabit` (sabitlenen sürüm; yoksa `null`; alanı hiç göndermeyen eski sürümde Merkez son bildirileni korur) ve `gocSon`
    (veritabanının son göçü); yanıt `sabit` (Merkez'in tuttuğu sabitleme: kasa dönüşü ancak bunu görünce başlatır) ve
    `sabitKaldirildi` döner. Sabitken Merkez'in hedefi sabitlenen derlemedir (dönülen eski sürümü de o tutar), "Şimdi
    güncelle" ve "Güncelleme gönder" o dükkâna gitmez (yanıtta `sabit` sayısı). Merkez'de dükkânın penceresinde ve Uzaktan
    kartında "Sabitlemeyi kaldır" (`POST /api/merkez/sabit-kaldir` `{id}`, sahip). Yeni düzenli istek ve yeni Upstash
    komutu yok: nabzın komut sayısı aynı.
  - **Merkez'in dükkân penceresinde sürüm (MERKEZ-SURUM, 0.10.0):** dükkânın satırına basınca açılan pencere (ad, şube
    kodu, lisans, son gün, güncelleme) kitin pencere kalıbıyla: gövdenin iç payı başlıkla aynı (`px-5 sm:px-6`, alt şeridin
    üstünde alt pay), Lisans ve Güncelleme seçicileri alanlarla aynı genişlikte ve eşit seçenekli, Vazgeç ve Kaydet alt
    şeritte (telefonda iki eşit düğme). Pencerenin altında Kasa sekmesindeki kartla **aynı bileşen** (`SurumBolumu`):
    kasada şu anki sürüm, son sürüm, kanalın listesi (en çok 10), "Bu sürüme dön" (`surum.donus`) ve kasa bildiriyorsa
    "Bu sürümde kalsın" (`surum.sabit`). Bölüm yalnız panelin sahibinde, örnek görünümde değil ve kasa `surum.donus`'u
    bildiriyorsa görünür; eski kasada (türü yok) bölüm yok, eski sabitleme satırı ve kaldırma düğmesi pencerede kalır.
    Panel o dükkânın kurulumuyla okunur (`GET /api/kontrol/durum`, istek başına `x-laf-dukkan`: seçili şube "Tümü" ya da
    başka bir şube olsa da), komut da o kasaya gider (`hedef`). Denetimler, rol kuralı ve ömür Kasa sekmesindekinin
    aynısı (`docs/03-ENTEGRASYON.md` §4g). Sürüm kurulu sürümden yeni bir derlemeye sabitlendiyse pencerenin ve listenin
    "Şimdi güncelle"si o derlemeyi ister (kanalın son sürümünü değil); kasa onu gün kapalıyken kurar.
  - **Yeni sürüm hazır:** kanalın `surum.json`'u `not` taşır (son commit'in başlığı, squash'ta PR başlığı;
    `kanal.mjs` `changeNote`). Panel gönderilmemiş dükkânları "Bekleyenleri seç" ile seçer.
  - **Bildirim:** güncelleme sorunu (eski sürüme dönüş, hata) yalnız lisansı aktif dükkândan, sabit metinle ("Yeni
    sürüm kurulamadı; eski sürüm çalışıyor") ve sahibin verdiği adla; bir kurulumdan 6 saatte en çok bir kez. Kasanın
    yazdığı ileti yalnız panelde görünür. Bilinmeyen güncelleme durumu "bilinmiyor" olarak saklanır.
  - Redis: `lafpos:merkez:kurulum:<id>` (panelin alanları), `lafpos:merkez:durum:<id>` (nabzın alanları),
    `lafpos:merkez:kurulumlar` ve `lafpos:merkez:bekleyen` (küme). Panel listesi 100 kimlikte bir okunur.
  - **Dükkân bazında görünüm** (`tests/dukkan-raporlar.test.ts`): kasa canlı özeti ve raporları kurulum kimliğiyle
    iter (`x-laf-dukkan`; özet `lafpos:snapshot:<id>`, eski kasa `lafpos:snapshot`). Kimlik değişince (kasa Merkez'e
    ilk bağlandığında) rapor gönderimi geçmişi yeni kimlikle baştan iter (yaklaşık bir saat; `default` verisi okunur
    kalır, 420 günde düşer). Dükkânların son itme anı sürüm kaydında (`lafpos:surum`, yukarıda "Upstash bütçesi").
  - **Şube seçimi ve "Tümü"** (29 Kasım 2026, Tuzla Köşk canlıya geçti; `shared/uzaktan-sube.ts`,
    `src/components/RemoteShopPicker.tsx`, `src/pages/patron/TumuPaneli.tsx`, `tests/uzaktan-sube.test.ts`, e2e
    `REMOTE_SHOP_ROUTES`): birden çok dükkân veri gönderirken her ekranın üstünde, her boyda şube şeridi: "Tümü" ve
    şubeler (ad Merkez'den, yoksa kasanın bildirdiği şube adı). Seçim adreste (`?sube=<dükkân>`, `?sube=tumu`; paylaşılan
    bağlantı aynı şubeyi açar) ve cihazda; ilk açılışta "Tümü". Seçim değişince şubeden bağımsız olmayan bütün sorgular
    sıfırlanır (önceki şubenin verisi yeni şubenin adıyla görünmez). Sayfa başlığı şubeyi söyler ("Tuzla Marina ·
    AsilPOS Uzaktan"). Tek şubede şerit yok, başlık ve adres değişmez, kalmış "Tümü" yok sayılır. Eskiden üst çubukta
    (bilgisayarda yalnız sekmeli ekranda görünen) bir seçici vardı, varsayılanı "Son veri gelen"di: iki kasa itince
    ekran yoklamadan yoklamaya şube değiştiriyordu.
    - **Tek şube:** patron paneli, masalar, bar, adisyonlar, raporlar ve uzaktan yönetim o şubenin; komutlar yalnız
      onun kasasına (aşağıda, `docs/UZAKTAN-YONETIM.md` "Hedef kasa").
    - **Tümü** (`GET /api/uzaktan/tumu`, patron panelinin yerine): bütün şubelerin bugünkü cirosu, adisyonu, ortalama
      adisyonu ve açık hesabı; altında şube şube ciro ve payı, adisyon, gün açık mı, son veri, Merkez'deki sürüm.
      Toplam şubelerin kendi patron panellerindeki rakamların toplamıdır (yeni hesap yok; ortalama kasadaki kural: ciro /
      adisyon). Yalnız aynı iş gününün rakamları toplanır: en yeni gün toplamın günüdür, başka günde kalan şube (bugün
      açılmamış, günlerdir çevrimdışı) ya da rakamı gelmeyen şube toplama girmez ve adıyla söylenir ("Toplamda yok:
      Köşk (bugünün verisi yok)"). Gün açıkken 10 dakikadır, kapalıyken yarım saattir veri göndermeyen şube "Veri eski" /
      "Çevrimdışı" diye işaretlenir, son rakamlarıyla toplamda kalır, üstte uyarı. Şubeye dokununca şubenin paneli.
      Masalar, bar, raporlar ve uzaktan yönetim "Tümü"de şube seçtirir (yönetimde nedeniyle: "Tümü"de kasaya işlem
      gitmez). Kör kasa ve maliyet yok (yalnız patron panelinin üç rakamı, her üye rolü zaten görüyor).
    - **Para birimi (KP-11, 1. dilim, 15 Aralık 2026; `tests/uzaktan-tumu-para.test.ts`):** toplam, paylar ve toplamın günü
      yalnız Türk lirasıyla çalışan şubelerden; kur çevirisi yok. Başka para birimiyle çalışan şube (Kenya mağazası) kendi
      satırında kendi simgesi ve ondalığıyla durur ("KES 5,260"), altında "toplama girmez", toplamın altında "Toplamda yok:
      Nairobi (başka para biriminde)" (`dahil: 'baska-para'`, satırda `para`: `paraBirimi`, `yerel`, `kesir`). Yeni güne
      önce geçen mağaza kafeleri toplamdan düşürmez: tutarı tarihiyle görünür; günü toplamınkinden geride kalırsa öteki
      şubeler gibi "Bugün veri yok". Öyle şube varken başlık "Türk lirasıyla çalışan şubelerin bugünkü cirosu". Para birimi
      kasanın açılış verisindeki profilden (`bootstrap.profil`; yalnız varsayılan olmayan kasada gelir, kasa güncellemesi
      gerekmez); profili gelmeyen kasa (kafe, eski sürüm) Türk lirası sayılır, tanınmayan para birimi sayılmaz (koduyla
      yazılır). Yalnız yabancı para birimli şubeler varsa toplam sıfırdır ve nedeni yazar. Bütün şubeler Türk lirasıyla
      çalışırken yanıt ve ekran bayt bayt aynı (`tests/uzaktan-tumu-tr-sabit.test.ts`). Aynı kural "Şubelerin ayar farkı"nda
      (o şube karşılaştırılmaz) ve asistanın iki aracında (`docs/ASISTAN-SES.md`).
    - **Tek şube (KP-11, 2. dilim; `tests/uzaktan-tek-sube.test.ts`, `tests/para-bicimi.test.ts` "kasa geçişi"):** şube
      seçiliyken ekran o kasanın profiliyle kurulur (açılış verisi o kasanın anlık görüntüsü, `bootstrap.profil`): para
      biçimi ve vergi listesi (`src/lib/para.ts`), kapılar (`src/lib/profilKapisi.ts`). Kenya mağazası seçiliyken patron
      paneli, raporlar ve ürün listesi tutarları şilinle ve profilin yereliyle yazar; yerel ürünün fiyat penceresinde etiket
      "Fiyat (KES)", yazılan "5,000" beş bin şilin gider. Menüde Masalar ve Bar, raporlarda hazırlama süresi, paket
      platformları ve happy hour yok (kasanın aynı tablosu); adresle açılan kapalı ekran patron paneline döner. Mağazanın
      ekleri (perakende satış, iade, stok) Uzaktan'da açılmaz: adisyon ve ürün ekranları salt okunur kalır. Şube değişince
      yeni kasanın açılış verisiyle yeniden kurulur; hızlı geçişte geç dönen önceki kasanın yanıtı yeni kasanın biçimini
      ezmez (istek anındaki kasa tutulur). "Tümü"de profil yok sayılır: Türk lirası ve kapısız (yukarıdaki toplam aynı).
      Şubeler yan yana her sütunu kendi şubesinin parasıyla yazar. Profilsiz kasada (Tuzla, Marina) çizim bugünkü gibi.
      Raporun vergi kodları, CSV'nin biçimi ve asistanın tek şube araçları 3. dilimde (yukarıdaki Raporlar maddesi,
      docs/ASISTAN-SES.md), Uzaktan'ın ürün komutunda kasanın vergi listesi 5. dilimde (`tests/uzaktan-vergi-kodu.test.ts`).
    - **Ekran dili (S-08, 1. dilim: altyapı; `tests/uzaktan-dil.test.ts`):** tek mağaza şubesi seçiliyken (tek şubeli
      hesapta kasanın kendisi) ekran o şubenin profil dilindedir (`bootstrap.profil.dil`; src/lib/dil.ts
      `uzaktanDiliniKur`). Dil para biçimiyle aynı noktada, açılış verisi her gelişinde kurulur (src/lib/boot.ts
      `acilisiTamamla`) ve aynı yarış korumasıyla: geç dönen önceki şubenin yanıtı yeni şubenin dilini ezmez. Şube
      değişince ekran yeni şubenin açılış verisi gelene dek Türkçedir; oturum kapanınca da Türkçeye döner (kapanmadan önce
      giden açılış isteğinin geç yanıtı da dili yeniden kurmaz: oturumun sırası istek anında tutulur). "Tümü", kafe
      şubesi (Kenya kafesi dahil), profilsiz şube (Tuzla, Marina) ve dili Türkçe mağaza Türkçe kalır, çizim bayt bayt aynı
      ("Tümü" paneli Kenya mağazası açıldıktan sonra da: `tests/uzaktan-tumu-tr-sabit.test.ts`). Kasanın cihaz dili ve
      son bilinen şube dili Uzaktan'da okunmaz ve yazılmaz (kabuğun dil satırı gizli; aynı adreste açılan demonun seçimi
      taşınmaz). Üyenin dili hesabındadır; giriş sayfasında seçilen dil (`asilpos.pref.uzaktanDil`) üyenin oturumunda
      okunmaz (aşağıdaki "Hesabın dili"). Kasada zaten çevrilmiş ortak ekranlar (patron paneli, raporlar, ürün
      listesi, Genel bakış; KS25-KS28, KS36) Kenya mağazası seçiliyken kendiliğinden İngilizcedir. Yönetim kartının
      dibindeki "Patron paneline dön" bağlantısının İngilizcesi 240 px kartta kırpılıyordu, "Back to dashboard" oldu. Bu
      dilimde Türkçe kalanlar (Uzaktan'a özgü ekranlar, hesap ekranları, CSV başlıkları) sonraki dilimlerde çevrildi: aşağıdaki
      iki madde ve bugünkü tam liste `docs/10-DIL.md`. Bulut ucu, göç ve profil seviyesi değişmedi; kasa güncellemesi
      gerekmez.
    - **Ekran dili (S-08, 2. dilim: Uzaktan'a özgü ekranlar; `tests/uzaktan-dil-ekranlar.test.ts`):** mağaza şubesi
      seçiliyken Uzaktan yönetimin mağaza sekmeleri şubenin dilindedir: sekme şeridinin Menü ve Kasa adları, sayfanın
      uyarıları ve kasa kartı, Menü sekmesi (satışta ve tükendi listesi, fiyat cümleleri, "Menüyü düzenle" kartı, ürün ve
      grup pencereleri, fiyat, toplu fiyat, yerel fiyat ve görsel pencereleri, şubeler yan yana), Kasa sekmesi (gün sonu
      kartı, kapanış saati, açılış nakdi, menünün kaynağı) ve bunların neden, onay ve duyuru metinleri (sözlükte
      `kontrol.*`; ortak fiyat cümleleri `shared/panel-fiyat.ts`'te dil alır). Menü listesinin panel fiyat cümleleri ve
      Geçmiş'in "Önceki fiyata dön" ipucu seçili şubenin parasıyla (şilinli mağazada "₺" yok; Türk lirasında bugünkü
      yazım). İşlemin sıraya giriş ve kasadaki sonuç duyurusu işlemi veren ekranın dilinde: hesap sekmelerinin (personel,
      rol yetkileri) ve Sürüm kartının işlemi Türkçe, öteki şubenin dilinde (`yardimci.ts` `duyuruCevirisi`). Uzaktan'ın
      açılış aşamaları, sayfa başlığı ("Westlands · AsilPOS Uzaktan"; ürünün adı İngilizcede de çevrilmez), şube şeridinin
      adı, menünün "Yönetim" bağlantısı (İngilizcede kasanınki gibi "Admin"), kabuğun Uzaktan hapı ve "Çıkış" da
      (`uzaktan.*`). Türkçe ekran bugünkü metindir: Uzaktan yönetimin 9 durumda sekmeleri ve bütün pencereleri
      çevirmeden önceki kodla üretilen dosyayla bayt bayt aynı (`tests/fixtures/uzaktan-dil-ekranlar-tr.golden.json`;
      kasa kartındaki kasa sürümü dosyanın sürümünde sabit, uygulamanın sürüm artışı dosyayı bozmaz),
      sözlüğün Türkçesi ortak sabitlerle aynı, "Tümü"nün başlığı her dilde "Tümü · AsilPOS Uzaktan". Kenya mağazası
      seçiliyken sekmelerde ve pencerelerde Türkçe kalan sözcük yok (birim testi ve `e2e/uzaktan.mjs` `kenyaFlow`'un
      Türkçe kalıntı taraması; Tuzla'ya dönünce Uzaktan yönetim yine Türkçe). Şubenin diline bakmayan: hesap ekranları
      (Ekip, Roller, Erişim, Geçmiş, Hesabım sekmeleri, adları, nedenleri, onayları ve ortak bileşenleri `HesapDilinde` ile
      hesabın dilinde, seçilmediyse Türkçe: aşağıdaki "Hesabın dili"), Kasa sekmesindeki ve Merkez'deki Sürüm kartı, Merkez ve İndir
      (onlar da hesabın dilinde). Bu dilimde Türkçe kalanlar (asistan paneli, "Tümü", yalnız Türkiye kafesinde açılan kartlar,
      CSV'nin sütun adları, sunucunun yazdığı metinler) sonra çevrildi: `docs/10-DIL.md`. Bulut ucu, göç ve profil
      seviyesi değişmedi; kasa güncellemesi gerekmez.
    - **Hesabın dili (`tests/uzaktan-hesap-dili.test.ts`, `tests/uzaktan-hesap-ekranlari-dil.test.ts`):** her üye ekran
      dilini Uzaktan yönetim › Hesabım › "Ekran dili"nden (TR | EN) seçer; seçim üyenin bulut kaydında durur (`dil`, isteğe
      bağlı) ve bütün cihazlarında geçer. Seçen üye bütün ekranları kendi dilinde görür: "Tümü" ve Türkçe şubede İngilizce,
      İngilizce mağazada Türkçe. Seçmemiş üye bugünkü gibi: mağaza sekmeleri şubenin dilinde, hesap ekranları (Ekip,
      Roller, Erişim, Geçmiş, Hesabım, Sürüm) Türkçe. Sıra: hesabın dili, seçili mağaza şubesinin dili, Türkçe.
      - `POST /api/uzaktan/dil` (`{ "dil": "tr" | "en" | null }`; null seçimi kaldırır): yalnız üyenin kendi oturumuyla, rolü ne
        olursa olsun (şubesi sınırlı üye dahil), salt okunur kapısından önce; yalnız kendi kaydındaki `dil`'i ve kayıt okunduğu
        gibi duruyorsa yazar, yanıtı kişinin kendisidir. Araya sahibin değişikliği (rol, şubeler, iki adım) girdiyse kayıt
        yeniden okunur ve değişiklik korunur; hep araya girilirse 409 `cakisti`, kayıt kaldırıldıysa 401. Ortak parolada hesap yok: 403 `uye_gerekli`. Örnek görünümde yazmadan döner. Giriş yanıtının `me`'si ve
        `GET auth/me` `dil`'i yalnız seçilmişse taşır, seçmemiş üyenin yanıtları bayt bayt aynıdır.
      - Sahip kişi eklerken dilini de seçebilir (`POST kontrol/uye` `dil`, isteğe bağlı): davette durur, ilk girişte kişinin
        kaydına geçer. Yeni kod penceresi önceki davetin dilini
        seçili gösterir; "Seçilmedi" onu kaldırır, dilden söz etmeyen istek korur.
      - Giriş sayfasındaki TR | EN yalnız o sayfayı ve o cihazı değiştirir (`asilpos.pref.uzaktanDil`; kasanın anahtarlarından
        ayrı) ve üyenin oturumuna geçmez. Düğmeyi kullanıp giren, dili seçilmemiş üyeye bir kez "Hesabınızda da bu dil
        kullanılsın mı?" sorulur. Ortak parolayla girişte kişi olmadığından cihazın bu seçimi oturumda da geçer.
      - Uzaktan'ın imzalı personel komutları (`personel.ekle`, `personel.duzenle`, `personel.pin`) ve kasanın personel özeti dil
        taşımaz (`tests/uzaktan-personel-imza-sabit.test.ts`): kasadaki kişinin dili kasada ya da panelden seçilir.
      - Aynı hata kodunun birden çok anlamı olan yanıtlarda (`not_allowed`, `not_found`, `not_configured`, `member_exists`, `rate_limited`, `bad_password`, `remote_admin`) `kural`
        alanı anlamı söyler; ekran İngilizce iletiyi ondan kurar. Uzaktan ekranlarının çağırdığı uçların kodlarının İngilizcesi
        var; Türkçe kalanlar (uygulamalar arası uçlar) `tests/hata-kodlari-dil.test.ts`'te. Komut özetleri ve sonuçları Türkçe
        saklanır, İngilizce ekranda çevrilir (`docs/10-DIL.md`).
    - **Uzaktan yönetimde mağaza (KP-11, 4. dilim; `tests/uzaktan-yonetim-magaza.test.ts`):** menünün fiyat penceresi
      (panel kalemi) şubenin para biçimiyle yazar ve okur: etiket "Fiyat (KES)", kutunun ilk değeri o biçimin ondalık
      ayracıyla, "5,000" beş bin şilin, alt sınır metni şilinle. Şubeler yan yana'da pencere sütunun şubesinin parasını alır:
      para birimi seçili şubeninkinden başka olan sütun da burada yazılır (önceki "Başka para biriminde: şubeyi seçip
      değiştirin" kilidi kalktı). Ürün formlarının, seçenek grubunun ve açılış nakdinin etiketleri seçili kasanın simgesiyle;
      toplu değişimin yuvarlaması şubenin parasıyla ("Tam şilin", "KES 5"; tam şilinde kuruşlu seçenek yok). Kasa sekmesinde
      servis modu (masa kapısı), paket servis anahtarları (paket platformu) ve yerel ikizler (site) kartı kasanın profil
      kapısıyla: mağazada yok. Büyük boy uyarısında paneldeki satış adı seçili kasanın ülkesinin büyük harfiyle yazılır
      (Kenya'da "PILLOW", Türkiye'de ve "Tümü"de bugünkü gibi "PİLLOW"; kasanın kendi kuralı, shared/pos-name.ts). Patron
      panelinin ödeme dağılımında yemek kartı satırı yemek kartı kapısıyla: mağazada yok, adıyla o gruba düşecek ödeme
      Diğer'e girer. Raporların "Adisyon" sekmesi bilerek kalır: mağazada da satışların tek listesi (garson sütunu zaten
      "Kasiyer"). Profilsiz kasada ve "Tümü"de çizim bayt bayt aynı.
    - **Bütçe:** rakamlar kasanın itmesinde özetten çıkarılıp sürüm kaydına yazılır (`s`: gün, ciro, adisyon, açık
      adisyon ve tutarı; `a`: kasanın şube adı; `p`: para biçimi, yalnız Türk lirası değilse, en çok ~70 bayt), ek komut
      yok; bu sürümden önce yazılmış kayıtta yok, kasanın sonraki itmesi (en geç 5-15 dk) yazar, o arada şube "rakam
      gelmedi". "Tümü"nün yoklaması sürüm kaydı (HGETALL) ve Merkez kaydı ile nabzı (tek MGET), büyük özet okunmaz; yanıt
      içerik özetiyle etiketli (değişmediyse 304). Açılış verisi "Tümü"de Türk lirasıyla çalışan şubelerin kimliğe göre
      ilkinden (sabit; öyle şube yoksa kimliğe göre ilk şube). Kasa `tumu` adında dükkân yazamaz (400).
    - **Şube kalanları (U2, 3 Aralık 2026; #209'un incelemesi):** (1) Yeni şubenin açılış verisi alınamazsa (özeti düşmüş
      şube, ağ) ekran kilitlenmez ve önceki şubenin verisi yeni adla görünmez: "Şubenin verisi alınamadı" ve "Yeniden
      dene", şerit açık; veri sonra gelirse kalkar (`useShopSwitchFailed`). (2) Hızlı geçişte (A → B → C) yalnız son
      geçişin açılış isteği ekranı açar (`nextShopSwitch`); yarıda kesilen isteğin sonu "Şube açılıyor"u kaldırmaz. (3)
      Yeniden kurulan kasanın eski Merkez kimliği "Tümü"de çift sayılmaz: aynı adı taşıyan şubelerden en son veri
      göndereni geçer, ondan yarım saatten çok önce susmuş olan `eski-kurulum` (toplam dışı, satırında "Eski kurulum");
      ikisi de veri gönderiyorsa ayıklanmaz (`eskiKurulumlar`). (4) Hedefsiz komutun iletisi sayfayı yenilemeyi söyler
      (eski sekmede şerit yok). Zaten main'de olanlar: "Tümü"nün açılış verisi sabit şubeden, Tümü yoklamasının Upstash
      bütçesi (iki komut; testli). Sorgu anahtarları şubeyi taşımaz: geçişte bütün şubeye bağlı sorgular sıfırlanır,
      sürenler iptal edilir (TanStack `resetQueries`), gecikmiş yanıt yeni şubenin önbelleğine yazılmaz; açılış verisinin
      anahtarına şube eklemek kabuğu her geçişte boş bırakırdı, yapılmadı.
    - **Gün durumu: son sipariş ve gün sonu** (UZ2, 1 Aralık 2026; `shared/gun-durumu.ts`, `src/components/GunSatiri.tsx`,
      `tests/gun-durumu*.test.ts`): her şubenin satırının altında "Son sipariş 22:41 · Gün sonu: 23:12 · Z 3" ya da "Gün açık ·
      19:05'ten beri" (`docs/UZAKTAN-YONETIM.md`). Kasanın patron özetine yalnız ekleme üç alan girer (`patronLive`:
      `lastOrderAt`, `openSince`, `lastDayClose`; gün sonu kartı `lastClose` zaten vardı); bulut itmede `s` gibi özetten
      çıkarıp sürüm kaydına `g` olarak yazar (`so`, `gs`, `ac`; en çok ~100 bayt), "Tümü" yanıtında `gun`. **Bütçe değişmez:**
      itmede ek komut yok (HMGET, SET, HSET / nabızda HMGET, HSET; `tests/uzaktan-sube.test.ts`), "Tümü" yoklaması aynı iki
      komut; kasanın itme sıklığı aynı, çünkü `lastOrderAt` yalnız bir adisyon kapanınca değişir (ciro, adisyon ve saat
      dizisi o anda zaten değişir) ve dakikaya yuvarlıdır; iptal, açık adisyon ve boş kapanış özeti değiştirmez
      (`tests/gun-durumu-kasa.test.ts`). Uzaktan yönetim sayfası ve "Tümü"nün şube seçtirdiği ekran satırı için "Tümü"
      sorgusunu yalnız açılışta, odağa dönünce ve işlem bitince okur (düzenli yoklama yok). Eski kasa alanları göndermez:
      yalnız bildiği parça (`lastClose`'tan gün sonu) görünür, hiç yoksa satır yok; eski Uzaktan alanı atar, kayıtta `g`
      olmayan şube "gun: null". Yeni alan yalnız ekleme: iki yönde uyumlu.
    - **Denemedeki kasa (0.123.0):** "Tümü" satırının rozeti "Canlı" yerine "Deneme" yazar. Kasa zaten açılış verisinde
      söyler (`integrations.deneme`); bulut itmede sürüm kaydına `dn: true` yazar, "Tümü" yanıtında `deneme: true`. Ek
      komut yok; alanı olmayan eski kayıtta rozet bugünkü gibi.
    - **Seçici listesi** son yazımı yedi günden eski dükkânı göstermez (özeti zaten düşmüştür: Merkez'e bağlanmadan
      önceki `default` ya da kaldırılmış kasa).

- **Telefon bildirimleri** (Web Push; `api/_bildirim.ts`, kasada `server/sync/bildirim.ts`, `tests/bildirim.test.ts`):
  kasa önemli olayı imzalı iter (`POST /api/uzaktan/bildirim`), site abonelere bildirim atar. Olaylar: tek seferde
  eşik üstü iptal ya da ikram (varsayılan ₺500), gün sonunda kasa farkı (₺100), uzun internet kesintisi (15 dakika;
  dönünce süresiyle), Pavo gün sonu alınamadı, **kapanış saati** (`kapanis`; kapanışa 30 dakika kala gün hâlâ açıksa;
  yalnız Ayarlar › Gün sonu ve Z'de kapanış saati girilince, kural kasadaki kartla ortak `shared/closing.ts`), **gün sonu
  lafmaliyet'e gitmedi** (`lafmaliyet`; kapanışta gövde kurulamadı ya da lafmaliyet kalıcı reddetti, gün ve neden için bir
  kez, yeniden gönderme yolu "Kasa › Geçmiş günler › Z › Gönder"; ya da gün 12 saattir gidemiyor: kesinti başına bir kez,
  3 günü geçerse bir kez daha (kasanın kapalı olduğu süre sayılmaz), yalnız 10:00 ile 21:00 arasında; ayrı anahtarı yok, `docs/03-ENTEGRASYON.md` §4.11), **kasa
  bilgisayarının ağ adresi değişti** (`ag`; değişiklik başına bir kez, ayrı anahtarı yok, `docs/05-KASA-BILGISAYARI.md` §5); güncelleme
  sorununu (eski sürüme dönüş) Merkez nabızdan kendisi görür. Eşikler ve aç/kapa kasada Yönetim › Ağ ve uzaktan erişim
  › Telefon bildirimleri (kapatmak ya da eşiği yükseltmek yalnız patron); internet yokken olay kuyrukta bekler (en çok
  20, 24 saat). Başlıkta şube ("Büyük iptal · L'Affogato Marina", kasa yazar); kasa dükkân kimliğini de gönderir
  (`dukkan`), bildirime dokununca o şubenin paneli açılır (`/patron?sube=`; eski kasada `/patron`). Kapanış bildirimi kuyruğa girmez: gün başına bir kez (yeniden açılan günde bir kez daha), metni gittiği
  an yazılır; internet yoksa dakika turunda (gidemezse en sık 5 dakikada bir) o anki durumla yeniden denenir, gün o
  arada kapandıysa hiç gitmez. Uzun süre gidemeyen gün
  sonunun haberi de kuyruğa girmez. Push servisinde en çok 1 saat bekler (öteki türler 6 saat). Site bir bildirimi kabul
  etmezse (400: eski sitede yeni tür) kasa onu düşürür, yeniden denemez; kuyruğun arkasındakini bekletmez. Telefonda patron Uzaktan › Merkez › Telefon bildirimleri › "Bu telefonda aç" der
  (iPhone'da önce Ana Ekrana Ekle); abonelik yalnız gerçek oturumla. Üyelik açıkken bildirim yalnız sahibi yazılı ve o an
  ortamda sahip olan aboneliğe gider (0.93.0); sahiplikten çıkanın aboneliği ilk bildirimde silinir. 0.93.0 öncesi
  aboneliklerde sahip yazılı değildir: onlara şube bildirimi gitmez, cihaz bir kez "Uzaktan'ı bir kez açın" haberi alır
  (şube ve olay yazmaz). Sahip o cihazda Uzaktan'ı açınca ekran aboneliği kendiliğinden yeniden bildirir ve bildirimler
  sürer; yenilenmeyen abonelik haberden 14 gün sonra silinir. Sahip olmayan üyenin cihazında abonelik açılışta bırakılır
  (`uzaktan/bildirim/birak` kendi cihazı için her üyeye açık). Bildirimde neden, müşteri adı ve maliyet yok.
  **Dili (0.123.0):** başlık ve metin aboneliğin sahibinin hesap dilinde gider, dil seçmemiş kişiye kasanın yazdığı Türkçe
  aynen. Sahiplerin dili son bildirimlerle aynı okumada gelir (GET yerine tek MGET; komut sayısı aynı). Masasız mağazanın
  kasası gövdeye `magaza: true` ekler ("bill" yerine "sale"); eski bulut alanı atar, eski kasa göndermez. Saklanan kayıt
  (`bildirim:son`) Türkçe kalır, `uzaktan/bildirim/son` okuyanın diline çevirir (`docs/10-DIL.md` §6).
  Anahtarlar `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` (Vercel); servis çalışanı `public/sw.js` (sayfa ve veri saklamaz).
- **Derleme dosyalarının önbelleği (13 Aralık 2026):** Vercel `/assets/` dosyalarını `max-age=0, must-revalidate` ile
  verir; telefon her açılışta her dosyayı siteye soruyordu (dosya başına bir 304). Siteye `immutable` başlığı yazılmaz:
  `vercel.json` başlık kuralı 404'e de uyar, dağıtım sırasında henüz olmayan özet bir yıl "yok" diye saklanırdı. Onun
  yerine Uzaktan sayfa yüklendikten sonra `public/sw.js`'i kaydeder (`src/lib/servis-calisani.ts`; bildirim izni sormaz,
  kasa ve demo kaydetmez) ve sayfanın yüklediği dosyaları ona bildirir. Çalışan yalnız aynı kökenden, sorgusuz, adı
  `<ad>-<özet>.<uzantı>` olan `/assets/` isteğini önce önbellekten (`asilpos-varlik-v1`) verir; yalnız 200, `basic`,
  yönlendirmesiz ve HTML olmayan yanıtı saklar (404, opak, yönlendirilmiş yanıt saklanmaz). Sayfa (`index.html`),
  `/api/`, `/guncelleme/`, `/demo/` ve adı özetsiz dosyalar işlenmez; Chrome'da yönlendirme kuralıyla çalışan onlar için
  hiç uyanmaz. Sayfa her açılışta siteden geldiği için yeni derleme yeni adları ister: eski kod açılmaz. Önbellek en çok
  200 giriştir (bir derleme ~120 dosya, telefon çoğunu hiç yüklemez); dolunca en eski girişler düşer, çalışanın sürümü
  değişince (`asilpos-varlik-v<n>`) eski önbellek silinir. Kasa bu dosyaları zaten bir yıllık başlıkla verir
  (`server/app.ts` `arayuzOnbellegi`); çalışan orada bildirim için kaydedilmişse de aynı kuralla çalışır.

| Nerede | Ne |
|---|---|
| Vercel › `lafpos` projesi › Storage | Upstash Redis (ücretsiz plan yeter; `KV_REST_API_URL`, `KV_REST_API_TOKEN` kendiliğinden gelir) |
| Vercel › `lafpos` projesi › Environment Variables | Ad değişikliğinden önce girilen `LAFPOS_*` adları da okunur (aynı ayar iki adla girilirse `ASILPOS_*` geçer). `ASILPOS_CLOUD_SECRET` (en az 32 karakter); üyelik için `ASILPOS_UYE_EPOSTA` ve gizli `ASILPOS_UYE_DAVET` (parola ilk girişte belirlenir); yalnız telefonunu kaybeden sahip için, girişten sonra silinmek üzere `ASILPOS_UYE_IKI_ADIM_SIFIRLA=<e-posta>` (iki adımlı giriş, §4); eski düzende parolayı açmak için `ASILPOS_UZAKTAN_PAROLA_GEREKLI=1` ve `ASILPOS_UZAKTAN_PAROLA` (en az 10) |
| Kafede `ayarlar.env` / `.env` | `ASILPOS_CLOUD_URL=https://lafpos.laffogato.net` (eski `lafpos.vercel.app` da aynı yere gider), `ASILPOS_CLOUD_SECRET` (Vercel'dekiyle aynı); isteğe bağlı şube anahtarı `ASILPOS_CLOUD_SUBE_SECRET` (§6) |
| Vercel › `lafpos` projesi › Environment Variables (şube anahtarı) | İsteğe bağlı, şube başına `ASILPOS_CLOUD_SECRET_<ŞUBE>` (ör. `ASILPOS_CLOUD_SECRET_MARINA`; en az 32 karakter, ortak anahtardan ve öbür şubelerinkinden farklı); §6 |
| Vercel › `lafpos` projesi › Environment Variables (anahtar değişimi) | Yalnız değişim süresince, birkaç gün: önceki değerler `LAFPOS_CLOUD_SECRET_ONCEKI` (şimdiki değerin bugünkü adının yanında; yeni adıyla `ASILPOS_CLOUD_SECRET_ONCEKI` da sayılır) ve `ASILPOS_CLOUD_SECRET_<ŞUBE>_ONCEKI`; §7 |
| Vercel › `lafpos` projesi › Environment Variables (Yemeksepeti) | Entegratörün (NextGen Yazılım) bilgileri, şubesiz: `YEMEKSEPETI_MW_URL`, `YEMEKSEPETI_USERNAME`, `YEMEKSEPETI_PASSWORD`, `YEMEKSEPETI_PLUGIN_SECRET` (Delivery Hero'nun JWT anahtarı), isteğe bağlı `YEMEKSEPETI_CHAIN_CODE`. Restoranların POS kimliği panelden gelir ve kasa onu Uzaktan'a kaydeder; eski `YEMEKSEPETI_<ŞUBE>_REMOTE_ID` adları da sayılır. Plugin adresi `https://lafpos.laffogato.net/api/yemeksepeti`; ayrıntı `docs/PAKET-PLATFORMLARI.md` |
| Vercel › `lafpos` projesi › Environment Variables (menü işareti) | İsteğe bağlı `ASILPOS_UZAKTAN_PANEL_SECRET` (en az 32 karakter; Asil yönetim panelinin Vercel projesindekiyle aynı değer, hiçbir kasa anahtarıyla aynı olamaz; okunabilir türde, "sensitive" değil). Yoksa `POST /api/uzaktan/menu-isareti` 503 der ve kasa menü değişikliğini sitenin sinyalinden ya da 10 dakikalık bağlantı sorusundan öğrenir. Değişimde önceki değer `ASILPOS_UZAKTAN_PANEL_SECRET_ONCEKI` |
| Vercel › `lafpos` projesi › Environment Variables (Uzaktan'dan fiyat, K5) | Aynı `ASILPOS_UZAKTAN_PANEL_SECRET` ters yönde de kullanılır: Uzaktan › Menü'deki fiyat panelin `/api/asilpos/uzaktan/menu` ucuna bu anahtarla imzalı yazılır. İsteğe bağlı `ASILPOS_PANEL_URL` (panelin adresi, yalnız https; sır değil; tanımsızsa panelin canlı adresi). Anahtar yoksa Menü'de siteden ve panelden gelen ürünün Düzenle'si kapalıdır, nedeni yazar; kasada açılmış ürün bugünkü gibi düzenlenir |
| Vercel › `lafpos` projesi › Environment Variables (Getir) | `GETIR_WEBHOOK_SECRET` (bizim ürettiğimiz, en az 16 karakter, `ASILPOS_CLOUD_SECRET`'ten ve Yemeksepeti anahtarından ayrı, ör. `openssl rand -hex 24`; Getir'e `x-api-key` olarak sipariş ve iptal adresleriyle birlikte verilir), isteğe bağlı `GETIR_<ŞUBE>_RESTAURANT_ID` (eski öneksiz `GETIR_RESTAURANT_ID` de sayılır; tanımlı her restoranın kendi gelen kutusu olur); aktarıcı `docs/PAKET-PLATFORMLARI.md` |

**Üyelik kapalıyken parolasız** (27 Ekim 2026 kararı): `ASILPOS_UYE_EPOSTA` ve `ASILPOS_UZAKTAN_PAROLA_GEREKLI=1` ikisi de
yokken kafe bağlıyken de giriş parola sormaz; bağlantıyı bilen herkes gerçek ciroyu ve personel adlarını salt okunur
görür. `ASILPOS_UYE_EPOSTA` tanımlıysa (yukarıda "Üyelik") `ASILPOS_UZAKTAN_PAROLA_GEREKLI` ve `ASILPOS_UZAKTAN_PAROLA`'ya
bakılmaz: gerçek veri yalnız üyeye açılır.

Vercel `claude/**` adlı dallara önizleme açmaz (`vercel.json` `git.deploymentEnabled`; 26 Ekim 2026: ekip Hobby planın 24
saatte 100 dağıtım sınırına takıldı ve canlı dağıtımlar da reddedildi). Başka adlı dalı bu ayar durdurmaz. Dalda değişiklik
yerelde `npm run build` ile denenir.

Neden kasa Neon'a taşınmadı: kasa internet kesilince de çalışmalı; Neon'un ücretsiz planındaki aylık işlem süresi
açık saatler boyunca uyanık bir veritabanına yetmez ve lafmaliyet'in veritabanını da durdururdu. Kalıcı geçmiş gün
sonunda lafmaliyet'e (Neon) gider; anlık görünüm için Redis yeterli ve ucuz. Parola denemesi IP başına 15 dakikada 8.
Durum: Yönetim › Ağ ve uzaktan erişim › AsilPOS Uzaktan. Giriş ekranı kurulumu baştan sorar (`GET
/api/uzaktan/kurulum`, yalnız var/yok döner): eksik adım varsa parola alanı yerine kontrol listesi görünür.

**Tek komutla kurulum** (operatörün Mac'inde, Vercel CLI girişiyle): `scripts/vercel/baglanti-kur.sh`. Üç ortak
anahtarı üretir ve Vercel'e yazar (her biri iki adla, aynı değer: laffogato ve lafmaliyet'e `ASILPOS_SYNC_SECRET` ve `LAFPOS_SYNC_SECRET`, Vercel'deki
`lafpos` projesine `ASILPOS_CLOUD_SECRET` ve `LAFPOS_CLOUD_SECRET`; site ve henüz güncellenmemiş panel eski adı okur),
parolayı sorar (tanımlıysa dokunmaz), Upstash Redis'i ekler (koşulları operatör onaylar), üç projenin main'den gelen
son üretim dağıtımını yeniden derler ve kafe bilgisayarına girecek satırları `~/Downloads/asilpos-kasa-ayarlari.env`
dosyasına yazar (izin 600; lafmaliyet ve Uzaktan satırları 1. adım, site satırları kurulum modu kapandıktan sonra 2.
adım başlığıyla, `docs/03-ENTEGRASYON.md` §8). Anahtarlar ekrana basılmaz; tanımlı bir değişkene `--yenile` olmadan dokunmaz.
`--yenile` hiçbir şeye dokunmadan ne olacağını yazar ve terminalde onay sözcüğü ister (`yenile`); terminal yoksa ya da başka bir
şey yazılırsa hiçbir şeyi değiştirmeden durur (`tests/baglanti-kur-onay.test.ts`).

## 5. Sorun giderme

| Belirti | Bakılacak yer |
|---|---|
| Kartta "Kurulmadı" | Kasa bilgisayarında Tailscale kurulu ve girişli mi; sayfa 15 sn'de bir yenilenir |
| Telefonda sayfa açılmıyor | Telefonda Tailscale açık mı, iki cihaz aynı hesapta mı; Tailscale uygulamasında kasa bilgisayarı "Connected" mı |
| Kafede açılıyor, dışarıda açılmıyor | Kasa bilgisayarı uykuda olabilir: Windows kurulumundaki "Prizdeyken uyku kapalı" seçeneği |
| "Bu işlem için yetkiniz yok" | Uzaktan da rol yetkileri geçerli (Yönetim › Roller ve yetkiler) |
| AsilPOS Uzaktan "Kafeden henüz veri gelmedi" | Kafede `ASILPOS_CLOUD_URL` ve `ASILPOS_CLOUD_SECRET`, Vercel'de aynı anahtar; Yönetim › Ağ'daki son hata |
| AsilPOS Uzaktan "Upstash Redis bağlı değil" | Vercel › `lafpos` projesi › Storage'dan Upstash Redis ekleyip yeniden yayınlayın |
| Bağlantı bilgileri "Şube anahtarı bulutta yok ya da farklı" | Vercel'deki `ASILPOS_CLOUD_SECRET_<ŞUBE>` adı ve değeri kasadaki Şube anahtarıyla aynı mı, yeniden yayımlandı mı (§6) |
| Bulut yedeği kartında "Durdu" ya da Genel bakış'ta "AsilPOS Uzaktan · Durdu" | Kasada kullanılabilir Uzaktan anahtarı yok: Bağlantı bilgileri › AsilPOS Uzaktan'da adres ve (kafede) Anahtar ya da (mağaza ve yurt dışı şubesinde) Şube anahtarı (§6) |
| "Bu kayıt AsilPOS Uzaktan'da şubenize bağlı değil" | Yeni kurulan kasada birkaç dakikada geçer (önce Merkez kaydı); sürüyorsa `ASILPOS_MERKEZ_URL=0` satırı var mı (§6) |
| "Kasa AsilPOS Uzaktan'da şubenize bağlanamadı" | Uzaktan › Merkez'de bu kasayı açın, **Uzaktan bağı**'ndan şubesini seçip Bağla (§6 "Uzaktan bağı") |
| "AsilPOS Uzaktan bu kasanın anahtarını tanımadı" | Mağaza ya da yurt dışı şubesinin kasasında Şube anahtarı boş: Bağlantı bilgileri'nde yazın (§6) |
| Platform kartında "Bu şubenin kendi anahtarı var" | Vercel'de şube anahtarı var ama kasada Şube anahtarı boş: aynı değeri kasaya yazın (§6) |
| Anahtar değiştikten sonra Uzaktan dondu, kasanın istekleri 401 `bad_signature` | Vercel'deki değer kasadakinden önce değişti ve önceki değer `_ONCEKI` adıyla girilmedi: eski değeri `LAFPOS_CLOUD_SECRET_ONCEKI` (ya da `ASILPOS_CLOUD_SECRET_ONCEKI`) olarak ekleyip yeniden yayımlayın (§7) |

Kod: adresler `server/lib/network.ts`, sayfa `src/pages/admin/NetworkAdmin.tsx`, bulut `api/uzaktan.ts`, `server/sync/cloud.ts` ve `server/sync/cloud-reports.ts`; testler `tests/network.test.ts`, `tests/cloud-api.test.ts`, `tests/uzaktan-raporlar.test.ts`.

## 6. Şube anahtarı (şube başına ayrı Uzaktan anahtarı)

Ortak anahtar (`ASILPOS_CLOUD_SECRET`) bütün şubelerin kasalarında aynıdır. Tek başına o, bir şubenin kasasının öbür
şubenin platform anahtarlarını (Trendyol, Yemeksepeti), paket gelen kutusunu ve uzaktan görünümünü de isteyebilmesi
demektir (`?sube=` ve `?restoran=` yalnız yanlışlık önlemiydi). Şube anahtarı bunu yetki sınırı yapar. İsteğe bağlıdır:
anahtarı olmayan şube her şeyi eskisi gibi ortak anahtarla yapar; hiçbir şubeye anahtar verilmezse hiçbir şey değişmez.

**Mağaza ve yurt dışı şubesi.** Bu şubelerin kasası Uzaktan'ı **yalnız şube anahtarıyla** kullanır (0.88.0'dan beri):
kayıt, özet, raporlar, bulut yedeği, bildirim ve Uzaktan yönetim ortak anahtar olmadan çalışır. Şube anahtarı bulutta
yalnız kendi şubesine bağlı dükkânı açar; bağsız dükkânı (eski bilgisayar, `default`) ve başka şubeninkini açmaz.

**Sahibin yapacağı (bir şube için, birkaç dakika; sıra önemli):**

1. Bütün kasalar bu sürümde olmalı (Merkez'de her kasanın sürümü; kasa güncellemeyi yalnız gün kapalıyken kurar).
   Eski kasada Şube anahtarı alanı yoktur: Vercel'e önce girilirse o şubenin kasası güncellenene dek ortak anahtarla
   kalır ve şubenin paket siparişleri ile platform anahtarları gelmez (403 `branch_key_required`).
2. Yeni bir anahtar üretin (en az 32 karakter; ör. Mac'te Terminal'de `openssl rand -hex 32`). Bunu yalnız bu şube
   kullanacak: ortak anahtarla ya da başka şubeninkiyle aynı olmamalı.
3. Önce kasa: o şubenin kasasında Yönetim › Bağlantı bilgileri › AsilPOS Uzaktan › **Şube anahtarı** alanına değeri
   yapıştırıp Kaydet. Ortak anahtar alanına dokunmayın (ladmin onu güncel tutar). Vercel'de henüz yokken kasa ortak
   anahtarla sürer, hiçbir şey kesilmez; kartta "Bulutta yok ya da farklı" yazması bu adımda normaldir.
4. Sonra Vercel › `lafpos` projesi › Settings › Environment Variables › Add: ad `ASILPOS_CLOUD_SECRET_` ve şubenin adı
   büyük harfle, Türkçe harfsiz (Marina için `ASILPOS_CLOUD_SECRET_MARINA`; adı kasada Yönetim › Bağlantı bilgileri'ndeki
   platform kartı "Şube: MARINA" diye gösterir), değer kasaya yazılanla aynı, ortam Production, "Sensitive" işaretli.
   Kaydedip Deployments › son Production dağıtımı › Redeploy.
5. En geç 10 dakika sonra kasadaki kartta "Şube anahtarı kullanılıyor (Vercel'de ASILPOS_CLOUD_SECRET_MARINA)" yazmalı.
   Hâlâ "Bulutta yok ya da farklı" yazıyorsa Vercel'deki ad ya da değer kasadakiyle aynı değildir. Bu durumda kasa
   ortak anahtarla sürer, satış ve gün sonu etkilenmez, ama Vercel'de şube anahtarı olduğu için o şubenin paket
   siparişleri ve platform anahtarları gelmez: değerleri hemen eşitleyin (ya da Vercel'deki satırı silip yeniden
   yayımlayın).

**Her şubeyi kendi anahtarına geçirmek, ardından ortak anahtarı değiştirmek.** Her şube kendi anahtarını kullanır, ortak
anahtar geçiş bitince değişir. Sıra önemli; hiçbir adımda satış durmaz, yedek kaybolmaz. 3. ve 4. adımı **bütün kafeler
kapalıyken** (gün kapandıktan sonra) yapın:

1. **Sürüm:** bütün kasalar 0.88.0 ya da yenisinde (Merkez'de görünür). Uzaktan (Vercel) aynı sürümle kendiliğinden
   yayımlanır. Panel de mağaza ve yurt dışı şubesine şube anahtarını dağıtan sürümde olmalı.
2. **Her şubeye ayrı anahtar** üretin (`openssl rand -hex 32`). Şubenin adını kasada Yönetim › Bağlantı bilgileri ›
   AsilPOS Uzaktan kartından okuyun (3. adımdan sonra "Vercel'de ASILPOS_CLOUD_SECRET_…" yazar). Değerleri kendi
   kasanızda saklayın: Vercel'den geri okunamaz, bilgisayar değişince yeni kasaya da yazılır (yoksa eski yedekler açılmaz).
3. **Önce kasalar:** her kasada kendi anahtarını Yönetim › Bağlantı bilgileri › AsilPOS Uzaktan › Şube anahtarı'na
   yazıp Kaydet (sunucu birkaç saniye yeniden başlar: gün kapalıyken yapın).
4. **Sonra Vercel (`lafpos` projesi), önce kafeler:** kafelerin satırları (`ASILPOS_CLOUD_SECRET_<ŞUBE>`), Redeploy. Kasa yeni
   anahtara en geç 10 dakikada geçer; bu arada paket platformlarının siparişi kasaya düşmeyebilir, bu yüzden kafe açıkken
   yapılmaz (beklememek için kasada AsilPOS'u yeniden başlatın). En geç 10 dakika sonra AsilPOS Uzaktan › Merkez'de her kafenin satırında "Uzaktan bağı" kendi şubesi olmalı; yoksa ya da
   kasada "şubenize bağlanamadı" yazıyorsa Merkez'de kasayı açıp Uzaktan bağı'ndan şubesini seçin. **Kafeler bağlandıktan
   sonra** mağaza ve yurt dışı şubesinin satırını girip yeniden yayımlayın (aynı ad ve değer panelin, lafmaliyet, projesine
   de).
5. **Denetim, her kasada** (en geç 10 dakika sonra): Merkez'de Uzaktan bağı kendi şubesi, kasadaki kart "Şube anahtarı
   kullanılıyor"; sonra Yönetim › Ayarlar ve yedek › Bulut yedeği › "Şimdi yedekle" "Açık" kalmalı. Biri "Bulutta yok ya
   da farklı" ya da "bağlanamadı" diyorsa 6. adıma geçmeyin.
6. **Ortak anahtarı değiştirin** (§7'nin sırası: önce Uzaktan'da yeni değer ve `_ONCEKI`, sonra panel). Kafeler yeni
   değeri gün kapanınca alır; mağaza ve yurt dışı şubesi şube anahtarıyla sürer.
7. **`_ONCEKI`'yi silin:** kafeler yeni değeri aldıktan ve iki adımlı girişi açık üyeler bir kez girdikten sonra, geçiş
   biter bitmez (telefondan girilen paket servis anahtarları için §7'nin 4. adımı). Silmeden önce bütün şubelerin kartı
   hâlâ "Şube anahtarı kullanılıyor" demeli.
8. Geçişten önce alınmış yedekler önceki anahtarla şifrelidir: kasadaki öbür anahtar satırlarını silmeyin.

Sıra bozulursa kasa susmaz: anahtar tanınmıyorsa ya da dükkân bağlanamıyorsa Genel bakış'ta "AsilPOS Uzaktan · Gidemedi",
Bulut yedeği kartında "Gidemedi" ve nedeni yazar; kullanılabilir anahtar hiç kalmadıysa ikisinde de "Durdu". Paket
platformu: Getir'i açık bir kafeye anahtar vermeden önce Vercel'de `GETIR_<ŞUBE>_RESTAURANT_ID` tanımlı olsun (tanımsız
restoranın siparişleri ortak kutudadır; onu yalnız ortak anahtarı da olan kasa çeker).

Geri almak (**yalnız kafede**): önce Vercel'deki satırı silip yeniden yayımlayın, sonra kasadaki Şube anahtarı alanını
boşaltın; kafe ortak anahtara döner. Mağaza ve yurt dışı şubesinde satır silinmez: kasa yalnız şube anahtarıyla çalışır,
satır silinirse uzaktan görünüm ve bulut yedeği durur; alan boşaltılsa da panel onu gün kapanınca yeniden yazar. Orada bir
sorun varsa değeri üç yerde (Uzaktan, panel, kasa) eşitleyin. Yalnız şube anahtarı olan kasa 0.88.0'dan eski sürüme dönmez
("Önceki sürüme dön" nedenini yazar): eski sürüm şube anahtarını tek başına bilmez. Anahtar
kaybolursa yenisini üretip 3. ve 4. adımı yineleyin (Vercel'deki değer "Sensitive" olduğu için geri okunamaz).

**Ne değişir (anahtarı olan şube için):**
- Platform anahtarları (`GET /api/uzaktan/anahtarlar?sube=`) ve restoranının paket gelen kutusu (`?restoran=`, restoran
  kimliği `YEMEKSEPETI_<ŞUBE>_REMOTE_ID` / `GETIR_<ŞUBE>_RESTAURANT_ID` adındaki şubeden) yalnız bu anahtarla imzalı
  isteğe açılır; ortak anahtarla gelen istek 403 `branch_key_required` alır (neden kasada Bağlantı bilgileri'nde görünür).
  Sorgusuz eski kasa ortak listelerle yalnız açık restoranlarınkini görür.
- Şube anahtarı yalnız kendi şubesine bağlı kaydı açar: başka şubeninki 403 `other_branch`, hiçbir şubeye bağlı olmayan
  (bağsız dükkân, `default`, kimliği ortamda şube adıyla tanımlanmamış restoranın ortak gelen kutusu) 403
  `branch_not_bound`. Bağsız kayıt ortak anahtara eskisi gibi açıktır; iki anahtarı da olan kasa 403 `branch_not_bound`
  yanıtında aynı isteği ortak anahtarla yineler (eski bilgisayarın yedekleri kafenin listesinde kalır). Yalnız şube
  anahtarı olan kasa yinelemez.
- Kasanın dükkânı (Merkez kurulum kimliği) şubeye bağlanır: kasa bu anahtarla imzalı özet, rapor ve yedek isteklerine dükkânın
  kendisi olduğunun kanıtını ekler (`x-laf-dukkan-kanit`: kurulumun kendi anahtarıyla HMAC; bulut Merkez'deki kurulum
  kaydının anahtarıyla doğrular). Sonra o dükkânın özetini, raporlarını ve bulut yedeklerini başka kasa yazamaz,
  listeleyemez, indiremez. Kanıtsız istek bağ kuramaz, bağı değiştiremez.
- **Uzaktan bağı.** Kurulmuş bağı kasa kendisi değiştirmez: dükkân kendi anahtarı olan başka bir şubeye bağlıysa ya da
  Merkez'deki şube kodu başka bir şubeninkiyse bulut 403 `branch_bind_refused` der ve bağı yalnız sahip seçer. Şube kodu
  şubenin etiketi (ya da ilk 12 karakteri) olmalı; "TZL" gibi bir kısaltma başka kod sayılır. Sahibin yeri: AsilPOS
  Uzaktan › Merkez › dükkân › **Uzaktan bağı** (`POST /api/merkez/bag`, yalnız sahibin oturumu; yalnız kendi anahtarı olan
  şubeler; "Bağı kaldır" bağsız bırakır, kasa yeniden kendi bağlanır). Bilgisayarı başka şubeye taşımak da buradan yapılır.
  Bağlanamayan kasa susmaz: Bağlantı bilgileri'ndeki kartta ve gönderimin hatasında "şubenize bağlanamadı" ve ne
  yapılacağı yazar; ortak anahtarı da olan kafe bu sırada ortak anahtarla eskisi gibi gönderir. Hiçbir şubenin anahtarı
  yoksa Merkez'de bu bölüm görünmez.
- Bağ sürüm hash'inde (`lafpos:surum`) ayrı alanda (`sube:<dükkân>`), süresiz: özetin süresi dolup görünüm sürümü
  silince de kalır. Kanıt yalnız bağ yokken ya da başka şubedeyken okunur (bir GET, bir HSET); bağlı dükkânın özet
  itmesinde ve yedek uçlarında ek komut yok (sürümle aynı HMGET), rapor itmesinde bir HGET. Merkez kapalı kasanın
  `default` dükkânı bağlanmaz.
- İleri tarihli özet ya da rapor (kasanın saatinden 5 dakikadan fazla ileride) saklanmaz (400 `future`): saklansaydı
  kasanın gerçek itmeleri "eski" sayılıp yazılmazdı. Daha önce yazılmış ileri tarihli kayıt yenisini kilitlemez.
- Uzaktan yönetimin komutları ve kasanın açık anahtar imzası (`anahtarImza`) bu anahtarla, ama yalnız bulut onu kabul
  ettikten sonra: kasa özetinde şubesini (`sube`) o zaman söyler, bulut imzayı ona göre seçer (`docs/UZAKTAN-YONETIM.md`).
  Kabul kasada kalıcıdır (yeniden başlayınca da); bulut reddedince ortak anahtara döner.
- Bulut yedeği bu anahtarla şifrelenir; geri yüklemede önce şube anahtarı, sonra ortak anahtar denenir (şube anahtarından
  önce alınmış yedekler ortak anahtarla şifreli). Yeni bilgisayarda iki anahtar da yazılınca bütün yedekler açılır.
- Merkez kaydı ve telefon bildirimi ikisini de kabul eder; şube anahtarıyla gelen yalnız kendi şubesi adına yapar. Kayıtta
  başka şubenin kodu varsa ad ve kod yazılmaz (sahip Merkez'den verir). Bildirim yalnız o şubeye bağlı dükkân adına gider
  (değilse 403 `branch_not_bound`), adı kasanın yazdığı değil Merkez'deki addır. Ortak anahtarla ikisi de eskisi gibi.
- Uzaktan yönetimin özetindeki şube (`sube`) de bağla aynı kurala bakar; dükkânın şubesi değilse özet şubesiz sayılır.

**Nasıl çalışır.** Kasa (`server/lib/kafe-anahtari.ts`) şube anahtarı tanımlıysa ve şubesi belliyse Uzaktan'a giden her
isteği onunla imzalar ve şubesini `x-laf-sube` başlığıyla söyler. Bulut (`api/_kafe.ts`) başlıktaki şubenin
`ASILPOS_CLOUD_SECRET_<ŞUBE>`'si varsa yalnız onunla, yoksa ortak anahtarla doğrular; başlık imzaya girmez ama yanlış şubeyi
söyleyen o şubenin anahtarını bilmeden imzayı tutturamaz. Başlıksız istek ortak anahtarla doğrulanır. Bulut şube
anahtarını tanımıyorsa (401 `bad_signature`) kasa aynı isteği ortak anahtarla başlıksız yineler ve 10 dakika ortak
anahtarla sürer, sonra şube anahtarını yeniden dener. Uzaktan yönetim bu denemeye katılmaz, bulutun son kabulüne bakar
(yoksa deneme anında kasa şube anahtarına, bulut ortak anahtara bakar, komut reddedilirdi). Şube anahtarı geçersizse
(32'den kısa, ortakla ya da başka şubeninkiyle aynı) bulut o şubeye 503 `branch_key_invalid` der, yedek, bildirim ve
Merkez kaydında da: yanlışlık sessizce ortak anahtara düşmez, kasa nedeni Bağlantı bilgileri'nde gösterir. Neden yalnız
imzası Vercel'deki değerle ya da ortak anahtarla tutan isteğe söylenir; anahtarı bilmeyen düz 401 alır. Getir'e verilen anahtar bir şube anahtarıyla aynıysa aktarıcı kurulmamış sayılır.

Şube anahtarı ladmin'in dağıttığı satırdan ayrıdır (`ASILPOS_CLOUD_SUBE_SECRET`; ayarlar dosyasında eski önekle de
okunur): ladmin ortak anahtarı değiştirse de şube anahtarına dokunmaz. Yurt dışındaki ya da mağaza şubesine ladmin ortak
anahtar yerine şube anahtarını gönderebilir (kurulum kodunda ve bağlantı sorusunda `ASILPOS_CLOUD_SUBE_SECRET`); kasa onu
aynı kuralla (gün kapanınca) yazar. Kafede ortak anahtar kasada kalır (geçişteki yineleme ona bakar). Yalnız şube anahtarı
olan kasada Uzaktan yine açıktır (`uzaktanKurulu`); dönecek anahtar olmadığından ret yinelenmez, nedeni ekranda yazar.
Bulut iki anahtarı da reddettiyse kasa ortak anahtarı geçersiz sayar, şube anahtarını her istekte yeniden dener ve kart
"ortak anahtar kullanılıyor" demez.
Merkez kapalıysa (`ASILPOS_MERKEZ_URL=0`) böyle bir kasanın dükkânı bağlanamaz ve hiçbir şey gitmez: Bağlantı bilgileri
uyarır. Güvencenin sınırı: Vercel ortamını ele geçiren her şubeyi açar; şube anahtarı ortak anahtarı bilen başka şubenin
kasasına karşıdır. Testler: `tests/sube-anahtari.test.ts`, `tests/yalniz-sube-anahtari.test.ts` (şube anahtarı yalnız kendi
şubesini açar; ortak anahtarsız kasa), `tests/sube-bagi.test.ts` (Uzaktan bağının kuralları, Merkez'de bağ, kasanın
ekranındaki neden).

## 7. Anahtar değişimi (kasalar koparılmadan)

**Neden (27 Kasım 2026).** Sahip 26 Kasım'da iki bağlantı anahtarını değiştirdi. Panel (ladmin) yeni değerleri kasalara
dağıttı (`GET /api/panel/pos/baglanti`, `docs/03-ENTEGRASYON.md` §4b), kasa onları gün sonunda uyguladı; ama Uzaktan
(Vercel `lafpos` projesi, `LAFPOS_CLOUD_SECRET`) ve site (laffogato, `LAFPOS_SYNC_SECRET`) eski değerde kaldı. Kasanın
bütün istekleri reddedildi, Uzaktan perşembe gününde donup kaldı; değerler elle kopyalanınca düzeldi. Kural artık şu:
**bir anahtar hiçbir anda yalnız bir tarafta değişmez.** Bulut değişim boyunca iki değeri birden kabul eder: şimdiki ve
önceki. Kasa hangisiyle gelirse gelsin çalışır.

**Değişkenler (Vercel › `lafpos` projesi › Settings › Environment Variables, Production, "Sensitive"):**

| Anahtar | Şimdiki değer | Önceki değer (yalnız değişim süresince) |
|---|---|---|
| Ortak anahtar (bütün kasalar; ladmin dağıtır) | `ASILPOS_CLOUD_SECRET` (bugün Vercel'de eski adıyla `LAFPOS_CLOUD_SECRET`) | `LAFPOS_CLOUD_SECRET_ONCEKI` (ladmin'in uyarısı da bu adı yazar); yeni adıyla `ASILPOS_CLOUD_SECRET_ONCEKI` da sayılır, ikisi birden tanımlıysa ikisi de |
| Şube anahtarı (§6; kafede kasaya elle yazılır, mağaza ve yurt dışı şubesine panel dağıtır) | `ASILPOS_CLOUD_SECRET_<ŞUBE>` | `ASILPOS_CLOUD_SECRET_<ŞUBE>_ONCEKI` |

Şimdiki değer hangi adla duruyorsa onu değiştirin: iki ad birden tanımlıysa yeni ad (`ASILPOS_*`) geçer, eski addaki
değer şimdiki değer sayılmaz. Önceki değerde ad yarışı yok (27 Kasım 2026 incelemesi): iki ad birden tanımlıysa bulut
ikisini de kabul eder. Eskiden yalnız yeni ad okunuyordu; önceki bir değişimden `ASILPOS_CLOUD_SECRET_ONCEKI` kalmışsa
ladmin'in öğrettiği adla girilen gerçek önceki değer hiç okunmaz, eski anahtarla çalışan kasalar 401 alırdı. Kalmış bir
`_ONCEKI` eski anahtarı geçerli tutar: `/api/health` hangi adların tanımlı olduğunu söyler (aşağıda), değişim bitince
hepsini silin. Site anahtarı aynı kuralla laffogato projesinde: şimdiki `LAFPOS_SYNC_SECRET`, önceki
değer aynı adın sonuna `_ONCEKI` eklenmiş adla (ayrıntı laffogato deposunda).

**Ortak anahtarı değiştirmek (sıra önemli):**

1. Yeni değer üretin (Mac'te Terminal'de `openssl rand -hex 32`). Eski değeri bulun: kasanın ayarlar dosyasında
   (Windows kurulumunda veri klasöründeki `ayarlar.env`, `LAFPOS_CLOUD_SECRET` ya da `ASILPOS_CLOUD_SECRET` satırı) ya da
   sahibe verilen kurulum dosyasında (`asilpos-kasa-ayarlari.env`). Vercel'deki değer "Sensitive" olduğu için oradan geri
   okunamaz.
2. **Önce Uzaktan:** Vercel › `lafpos` projesinde eski değeri yeni bir değişkene yazın:
   `LAFPOS_CLOUD_SECRET_ONCEKI` (şimdiki değer `ASILPOS_CLOUD_SECRET` adıyla duruyorsa `ASILPOS_CLOUD_SECRET_ONCEKI`). Şimdiki
   değişkene (`LAFPOS_CLOUD_SECRET` ya da `ASILPOS_CLOUD_SECRET`) yeni değeri yazın, Deployments › son Production
   dağıtımı › Redeploy. Bu andan sonra bulut iki değeri de kabul eder; kasalar eskiyle sürer, hiçbir şey kesilmez.
   Bu sıra yalnız `_ONCEKI`'yi okuyan Uzaktan'da (27 Kasım 2026 ve sonrası) güvenli: canlıdaki sürüm onu okumuyorsa önce
   bu sürüm yayına çıkar.
3. **Sonra panel:** ladmin'de (lafmaliyet projesi) Uzaktan anahtarını yeni değerle güncelleyip yeniden yayımlayın. Kasalar
   10 dakika içinde yeni değeri görür ve bekletir; gün açıksa **gün kapanınca**, kapalıysa hemen yazar ve yeniden başlar.
   Sıra bu yüzden önce Uzaktan: gün kapalıyken kasa birkaç dakikada geçer, Uzaktan yeni değeri henüz bilmiyorsa kasa
   reddedilirdi.
4. **Birkaç gün sonra** (her kasa en az bir gün sonu aldıktan sonra) önceki değeri silip yeniden yayımlayın:
   `LAFPOS_CLOUD_SECRET_ONCEKI` ve varsa `ASILPOS_CLOUD_SECRET_ONCEKI`. Kasanın geçtiği kasada Yönetim › Denetim kaydında
   "Bağlantı bilgileri ladmin'den güncellendi" satırından, ladmin'de şubenin uygulanan sürümünden görülür. Silmeden önce
   ladmin'in anahtar sınaması "önceki değerle" demiyor olmalı (aşağıda `x-laf-anahtar`): diyorsa ladmin'deki değer hâlâ
   eski, 3. adım yapılmamış; silinirse bütün kasalar kesilir. Kapanmamış (hiç gün sonu almamış) kasa silindikten sonra
   401 alır; gün sonu alınınca düzelir.
   **İki adımlı girişi açık üyeler de** (§4) silmeden önce birer kez girmiş olmalı: üyenin sırrı ancak o üyenin kendi
   girişinde yeni anahtarla yeniden şifrelenir, başka hiçbir şey (kasanın geçmesi, gün sonu, sahibin girişi) onu taşımaz.
   Önceki değer, iki adımı açık son üye de girene kadar durur; daha önce silinirse girmemiş üye 503 `totp_unreadable` alır
   ve kapı kapalı kalır: sahip Erişim'den o kişinin iki adımını sıfırlar (sahibin kendisi için `ASILPOS_UYE_IKI_ADIM_SIFIRLA`).
   **Telefondan girilen paket servis anahtarları** (Uzaktan › Kasa) yeni değere kendiliğinden geçer: kasa açıkken 10 dakikada
   bir sorarken yeniden şifrelenir (Uzaktan 0.88.0 ve sonrası). O günlerde kasası hiç açılmamış şube varsa silmeden önce o
   şubede "Paket servis anahtarları" kartını bir kez açın; geçmeden silinirse o platform kasada kapanır.

**Değişimden vazgeçmek:** eski değeri geri yazarken yeni değeri silmeyin, `_ONCEKI`'ye yazın: telefondan girilen paket servis
anahtarları değişimden sonra yeni değerle saklanır, o değer tanımlı değilse kasaya gitmezler.

**Şube anahtarını değiştirmek, kafe:** Vercel'de `ASILPOS_CLOUD_SECRET_<ŞUBE>_ONCEKI` = eski değer,
`ASILPOS_CLOUD_SECRET_<ŞUBE>` = yeni değer, Redeploy; sonra o şubenin kasasında Yönetim › Bağlantı bilgileri › AsilPOS
Uzaktan › Şube anahtarı'na yeni değeri yazın (kaydedince sunucu birkaç saniye yeniden başlar: gün sonundan sonra ya da
sakin bir anda). Kart "Şube anahtarı kullanılıyor" deyince `_ONCEKI`'yi silip yeniden yayımlayın.

**Şube anahtarını değiştirmek, mağaza ve yurt dışı şubesi:** bu anahtarı kasaya panel dağıtır. Panelde eski değer
durdukça kasaya elle yazılan yeni değer gün kapanınca eskisiyle ezilir ve kasa Uzaktan'dan kopar; bu yüzden panel kasadan
önce değişir (panelin belgesinde aynısı: "Şube anahtarını değiştirmek"):

1. Yeni değer üretin (`openssl rand -hex 32`).
2. **Uzaktan:** `lafpos` projesinde `ASILPOS_CLOUD_SECRET_<ŞUBE>_ONCEKI` = eski değer, `ASILPOS_CLOUD_SECRET_<ŞUBE>` = yeni
   değer, Redeploy. Bulut ikisini de kabul eder.
3. **Panel, hemen ardından:** lafmaliyet projesinde `ASILPOS_CLOUD_SECRET_<ŞUBE>` = aynı yeni değer, Redeploy (`_ONCEKI`
   panelde gerekmez). Bu adımdan önce kasaya bir şey yazmayın.
4. **Kasa** yeni değeri 10 dakika içinde kendisi alır, gün kapanınca yazar (gün kapalıysa hemen). Elle yazmak gerekmez.
5. **`_ONCEKI`'yi** aynı gün silmeyin: gün kapanmadan kart eski değerle de "Şube anahtarı kullanılıyor" der. Bir gün
   kapandıktan sonra kasada Denetim kaydında bağlantı bilgilerinin güncellendiği yazıyor ve kart hâlâ "Şube anahtarı
   kullanılıyor" diyorsa silip yeniden yayımlayın.

**Anahtar sızdıysa:** aynı sıra, ama kafe kapalıyken yapın (gün kapalı kasa yeni değeri 10 dakika içinde yazar) ve kasalar
geçer geçmez `_ONCEKI`'yi silin. Önceki değer tanımlı oldukça onu bilen herkes de kabul edilir.

**Ne kabul edilir, ne değişmez:**
- Kasanın imzalı her isteği (özet ve rapor itmesi, platform anahtarları, paket gelen kutusu, bulut yedeği, telefon
  bildirimi, Merkez kaydı) önce şimdiki, tutmazsa önceki değerle doğrulanır (`api/_kafe.ts` `kafeKimligi`; karşılaştırma
  sabit zamanlı). Önceki değerle gelen kasa aynı kimliği alır (şube, kendi anahtarı), yalnız `onceki` işaretli.
- **Hangi değerle tuttu** (27 Kasım 2026 incelemesi): imzası tutan kasa isteğinin 2xx yanıtı `x-laf-anahtar: simdiki`
  ya da `x-laf-anahtar: onceki` başlığını taşır (`api/_kafe.ts` `anahtarBasligi`; sır taşımaz, ret ve imzasız yanıtta
  yok). ladmin'in sınaması (`GET /api/uzaktan/anahtarlar`, panelin değeriyle imzalı) yalnız 2xx'e bakarsa kendi değerinin
  yalnız `_ONCEKI` olarak kabul edildiğini (panel güncellenmemiş) göremezdi; başlık bunu söyler.
- **Önceki değer duruyor mu:** herkese açık `GET /api/health` `onceki` (ortak anahtarın geçerli bir önceki değeri tanımlı
  mı) ve `oncekiAdlari` (tanımlı adlar, değer değil) döner. Bütün kasalar yeni değeri uyguladığı halde `onceki: true`
  kalıyorsa ladmin silmeyi hatırlatır: unutulan `_ONCEKI` eski anahtarı süresiz geçerli tutar. Şube anahtarının önceki
  değeri bu alana girmez (kasada Bağlantı bilgileri kartı söyler; ladmin'in sınaması yalnız ortak anahtara bakar).
- Bulutun kasaya imzaladığı tek şey uzaktan yönetim komutudur: kasanın kullandığı anahtarla imzalanır. Bulut bunu kasanın
  son özetindeki açık anahtar imzasından (`anahtarImza`) anlar: o imza önceki değerle tutuyorsa komut da önceki değerle,
  yoksa şimdiki değerle (`api/_kontrol.ts`). Kasa yeni değere geçince özeti değişir ve hemen yeniden gider. Kasa tam geçiş
  anında (gün sonuyla yeniden başlarken) kuyrukta kalmış eski imzalı komutu reddeder; sonucu panelde görünür, yeniden
  gönderilir.
- Uzaktan oturumları (parolalı giriş, üye jetonları) kafe anahtarıyla imzalı: önceki değer tanımlıyken eski jeton da
  tutar, sahibin telefonu oturumdan düşmez; yeni jeton hep şimdiki değerle verilir. `_ONCEKI` silinince değişimden önce
  açılmış oturumlar düşer, yeniden girilir.
- İki adımlı girişin sırları (§4) ortak anahtardan türeyen anahtarla şifreli: önceki değerle de açılır ve yalnız o
  üyenin kendi girişinde yeni anahtarla yeniden yazılır. `_ONCEKI` iki adımı açık her üye bir kez girene kadar silinmez
  (4. adım); silinirse girmemiş üye 503 `totp_unreadable` alır, sahibin sıfırlaması gerekir.
- Önceki değer yetki genişletemez: 32 karakterden kısa, şimdikiyle aynı ya da başka bir anahtarın aynısıysa (ortak
  anahtarınki bir şube anahtarıyla; şubeninki ortak anahtarın şimdiki ya da önceki değeriyle ya da başka şubeninkiyle)
  yok sayılır. Şubenin önceki değeri yalnız şubenin şimdiki anahtarı geçerliyken sayılır, yalnız o şubeyi açar. `ONCEKI`
  şube adı olamaz (`ASILPOS_CLOUD_SECRET_ONCEKI` ortak anahtarın önceki değeridir). Getir'e verilen anahtar
  (`GETIR_WEBHOOK_SECRET`) önceki değerlerden biriyle de aynı olamaz: aynıysa Getir aktarıcısı kurulmamış sayılır.
- Telefondan girilen paket servis anahtarları (`lafpos:pk:<ŞUBE>`) da ortak anahtardan türeyen anahtarla şifreli: önceki
  değerle açılan kayıt okunduğu anda (kasanın çekimi ya da sahibin kartı) yeni anahtarla yeniden yazılır.
- **Bulut yedeği:** kasa yedeği kafe anahtarıyla şifreler (§6). Değişimden önce alınmış yedekler eski değerle şifreli
  kalır. Kasa yeni değeri ayarlar dosyasına yazarken eskisini `ASILPOS_CLOUD_SECRET_ONCEKI` satırında tutar (şube anahtarı
  için `ASILPOS_CLOUD_SUBE_SECRET_ONCEKI`; eski önekli satırı yerinde yeni ada çevirerek) ve geri yüklerken onu da dener. Yeni anahtarla
  açılınca veritabanını yarım dakika içinde yeni anahtarla da yükler: yeni bilgisayara yalnız yeni anahtarla kurulsa da
  en az bir yedek açılır (`docs/05-KASA-BILGISAYARI.md` › Bulut yedeği). Eski değeri yine saklayın: disk bozulursa
  kasadaki satır da gider, değişimden önceki bir yedeği açmak için lazım olur.
- `scripts/vercel/baglanti-kur.sh --yenile` bu sırayı izlemez: değerleri Vercel'de hemen değiştirir, kasalar elle
  güncellenene dek koparılır. Betik bunu başta yazar ve onay sözcüğü ister. Çalışan kafede kullanmayın; yukarıdaki sırayla
  elle değiştirin.

Testler: `tests/anahtar-degisimi.test.ts` (olayın kendisi: önceki değer yokken eski anahtarlı kasa 401; varken değişimin
her anında itme, komut ve oturum çalışır; iki ad birden; `x-laf-anahtar` ve `/api/health`), `tests/anahtar-yedek.test.ts`
(yedek: önceki satır, geri yükleme, yeni anahtarla hemen yükleme).

## Geçmiş ciro (AsilPOS'tan önceki kasa programı)

> **MK4-a (1 Aralık 2026): kaynağın adı ekranda yok.** Aşağıda "ModPOS" etiketi, Z'si, "bilinmiyor" ve ipucu notları diye
> anlatılanlar kasa Raporlar'ında ve AsilPOS Uzaktan'da artık yazılmaz: geçmiş günler sıradan geçmiş gün olarak görünür,
> günlük grafiğin gün ipucunda en çok "AsilPOS öncesi" yazar; bilinmeyen indirim "—"dir; Tarih seç ipucu ve "Aralığı aç"
> düğmesi kalktı. Veri ve alanlar (`kaynak`, `zText`, `indirimBilinmiyor`, `history`) değişmeden gider ve tanınır (eski kasanın
> ittiği `kaynak: "ModPOS"` Uzaktan'da da yalnız veridir, görüntüleme katmanı yazmaz). Ayrıntı: docs/03-ENTEGRASYON.md §4.5.

Dükkân AsilPOS'a geçmeden önceki günlerini (ör. ModPOS) kaybetmesin diye o günler raporlarda görünür
(`shared/gecmis.ts`). İki kaynak var:

1. **lafmaliyet (asıl kaynak):** kasa ModPOS dönemini lafmaliyet'ten çeker (`GET /api/panel/pos/modpos-gunler`,
   docs/03-ENTEGRASYON.md §4.5): ciro, ödeme türleri, indirim, ciro dışı (ödenmez ve ikram), KDV (oran oran, geldiği
   gibi), ModPOS Z numarası ve dönemin ürün listesi. Yalnız föyden gelen günde indirim bilinmez: raporlar ₺0 değil "N
   ModPOS gününde bilinmiyor" der. İş günü başına bir kez kendiliğinden, Yönetim › Site ve lafmaliyet › "ModPOS dönemini
   çek" ile elle. Kasada `sync_state` `lafmaliyet.modpos`.
2. **Merkez (elle yüklenen, eski yol):** `POST merkez/gecmis` (yalnız panelin sahibi; ekranı yok). Kayıt dükkân başına
   tek anahtarda (`lafpos:gecmis:<kurulum>`); Merkez nabzıyla kasaya da gelir (yalnız değişince; kasa elindekinin anını
   `gecmisAt` ile söyler, kaynağın adını taşımayan eski kopyası için -1 söyler: kayıt bir kez adıyla yeniden gelir, Merkez'de
   silinmişse kopya da silinir), kasada `sync_state` `merkez.gecmis`.

Kasa ikisini birleştirir (aynı tarihte lafmaliyet'inki geçer; `mergeHistory`, `server/sync/modpos.ts` `historyStore`):

- **Kasanın kendi ekranları:** patron panelinin kıyası ve Raporlar › Ciro, Ürünler, Saatlik o günleri görür. Günler
  "ModPOS" etiketli (günlük grafiğin ipucunda ModPOS Z'siyle), ciro dökümüne indirimi, ciro dışı ve KDV'siyle girer;
  ürün listesi Ürünler'de ayrı "ModPOS dönemi · indirim öncesi" kartı (AsilPOS ürün cirosuna eklenmez). Panel listeyi ay
  ay veriyorsa (`urunlerAylik`, docs/03-ENTEGRASYON.md §4.5) seçilen aralığın tamamen kapsadığı aylar gösterilir ("Bu
  ay", "Geçen ay"; birden çok ay (ad, boy) bazında toplanır), aralığın yalnız bir kısmını kestiği ay için tek satır not
  ("ModPOS ürünleri ay ay tutulur; Kasım için aralığı ayın tamamına genişletin"); vermiyorsa (eski panel) dönem bloğu
  yalnız dönemin hepsi seçiliyse, bir kısmı seçiliyse not. Kural kasada ve Uzaktan'da tek işlev (shared/gecmis.ts
  `historyProductsBlock`); İndirim ve İkram listeleri ModPOS günlerinin toplamını, İptal, Happy hour ve
  Adisyonlar yalnız notu söyler (kalem ve adisyon kaydı yok; Adisyonlar fiş sayısını yazar). Saatlik'e kapanış dakikası
  olmayan gün girmez (gün sayısına ve haftanın günü ortalamasına da); Paket platformlarının payı AsilPOS günlerinin
  cirosundandır. Bugünü içeren dönemin "aynı saate kadar" kıyasında kesimden önce biten geçmiş günü bütün sayılır, kesimi
  içeren gün kapanış dakikalarıyla (dakikası olmayan ModPOS günü orada sayılmaz); Uzaktan'ın `salesUntil`'i de aynı
  kuralla. Geçmiş günü yalnız AsilPOS'ta gerçek ve satışlı iş günü olmayan tarihte geçer (`server/services/gecmis.ts`
  `historyFor`): gerçek kullanımda deneme günlerinin yerine geçer; **satışsız gerçek gün** de (AsilPOS'un bütün günleri o
  tarihte kapalı, kapanmış POS adisyonu ve sitede ödenip sayılan online sipariş yok; yalnız iptal olabilir: sahip o gün
  eski programla sattı, AsilPOS'ta yalnız geçiş gününü açtı, Tuzla 28 Kasım 2026) ModPOS gününe yer bırakır, çift sayım
  olmaz (ModPOS günü AsilPOS'un 0'ına eklenmez, yerine geçer). Satışlı gerçek gün ya da açık gün varsa AsilPOS'unki
  kalır (kurulum modunda da hiçbir AsilPOS günü değişmez). Yerine ModPOS günü geçen günlerin adisyonları hiçbir sekmede
  (İndirim, İkram, Adisyonlar, İade, Hazırlama, Personel, Paket platformları, CSV) okunmaz. Z raporu, Kasa › Geçmiş
  günler, kasa sayımı, gün sonu kayıtları, iş günü, Z zinciri ve lafmaliyet'e giden gün paketi geçmişi hiç görmez: kural
  yalnız rapor görünümüdür. Patron panelinin kıyası (`mergeHistoryStats`) satışsız günde (ciro 0) zaten geçmişi alır; satışlı
  günde iki kaynaktan cirosu büyük olan kuralı değişmedi.
- **Raporlar'da ipucu:** seçili dönem geçmişi hiç kapsamıyorsa ("Bugün", "Dün", "Bu hafta"…) ve dükkânın AsilPOS öncesi
  günleri varsa dönem seçicinin altında kapatılamayan bir not: "AsilPOS öncesi günler (ModPOS, 9 Temmuz–28 Kasım) için
  Tarih seç'ten aralığı seçin" (kaynağın adı ve aralık veriden) ve "Aralığı aç" düğmesi (Tarih seç'e geçip geçmişin ilk
  gününden bugüne aralığı kurar; uzakta saklanan 400 günün içinde). Veri açılış verisindeki `history` alanından
  (`BootstrapDTO.history`, `historyBoot`; yalnız geçmişi olan dükkânda; Uzaktan'da kasanın özetiyle gelir): yeni istek ve
  Redis komutu yok (tests/gecmis-ipucu.test.ts).
- **AsilPOS Uzaktan:** kasa bu günleri kendi dükkân kimliğiyle gün raporu olarak iter (`server/sync/cloud-reports.ts`,
  `historyReport`: kaynak ve `zText` alanlarıyla; bulut ikisini kısa metin olarak doğrular). Yalnız AsilPOS'ta gerçek iş
  günü olmayan tarihte ve içerik değişince gider (kayıt ya da geçmişin geçtiği tarihler değişince, ör. kurulum modundan
  çıkınca deneme gününün yerine geçmiş geçer, bütün geçmiş günlerine bir kez bakılır; gün özeti aynıysa gitmez). Dönemin
  ürün listesi `urunler` alanında gider: bloğun dönemindeki her geçmiş günü dönemi ve dönemin geçmiş günü sayısını (`n`)
  taşır, satırları yalnız bloğun son geçmiş günü (liste her gün anahtarında kopyalanmaz: 400 gün × 500 satır uzun dönemin
  MGET'ini şişirirdi; bulut biçimini doğrular). Uzaktan Ürünler bloğu, seçilen dönem onu kapsıyor, `n` günün hepsi ve
  satırları taşıyan gün raporda duruyorsa ürün ürün gösterir, değilse not. Ay listeleri (yalnız ekleme) `urunlerAy`
  alanında aynı kuralla gider: ayın listesindeki her geçmiş günü ayı, aralığı, `tam`'ı ve ayın giden geçmiş günü
  sayısını (`n`, 1–31) taşır, satırları yalnız ayın son geçmiş günü (ay başına en çok 500 satır; en kötü durumda dönem
  ve ay satırlarını birlikte taşıyan gün ~170 KB, bulutun 256 KB'lık gün sınırının altında; gerçekçi 5 ay × 150 satır
  toplam ~45 KB). Bulut işaretin biçimini ve günün ayına ait olduğunu doğrular (`validPushedMonth`); Uzaktan Raporlar ›
  Ürünler ayı yalnız seçilen dönem ayın aralığını kapsıyor, aynı aralığı taşıyan `n` gün ve satırlı gün raporda
  duruyorsa gösterir (`pushedHistoryMonths`), kural kasayla aynı (`historyProductsBlock`). Eski Uzaktan alanı yok sayar;
  eski kasanın günü işaretsizdir, dönem bloğunun kuralı geçer. lafmaliyet'te silinen ya da başka güne taşınan gün Uzaktan'da kalmaz: önceki bakışta
  geçmiş günü olarak giden tarih kayıttan çıkınca yerine satışsız gün raporu (`n: 0`; o tarihte artık AsilPOS günü varsa
  onun raporu) gider. Böylece geçmiş bulutta başka bir dükkânın anahtarında dursa ya da hiç yüklenmemiş olsa da "Geçen
  hafta" ModPOS günlerini gösterir; "Denemeyi bitir"den önce itilmiş eski deneme raporunun yerine geçer (yeni an).
- **Buluttaki elle yüklenmiş kayıt** yine okunur: aynı tarihte AsilPOS'un da gün raporu varsa cirosu büyük olan geçer
  (geçiş gününde AsilPOS'ta yalnız deneme satışı olur); iki kaynak toplanmaz. Ek Redis komutu yok: kayıt gün raporlarıyla
  aynı MGET'te okunur; yeni kasanın özetinde yalnız geçmişi olan dükkânda, işlev örneği başına bir kez. Patron panelinin
  ETag'i geçmişin yükleme anını taşır (yeni yükleme 304'ün arkasında kalmaz).

Merkez gövdesi: `{ id, kaynak, gunler: [{ date, ciro, adisyon, kart?: [tutar, adet], nakit?, yemek?, indirim?, odenmez?,
kdv?: [[oran, dahil, matrah, kdv]], z?, closes?: [[dakika, kuruş, adisyon]] }] }` (tutarlar kuruş, dakika 05:00'ten;
KDV dahil toplamı ciroyu, matrah + KDV dahili tutmalı; KDV verilmezse %10 sayılır; Z en çok 40 karakter). Boş `gunler`
kaydı siler.
