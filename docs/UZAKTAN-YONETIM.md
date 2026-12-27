# Uzaktan yönetim: kasayı AsilPOS Uzaktan'dan yönetmek

Sözleşme (türler, doğrulama, imza metni): `shared/kontrol.ts`. Bulut: `api/_kontrol.ts` (panel uçları ve kuyruk),
`api/_merkez.ts` (nabızla teslim), `api/uzaktan.ts` (yönlendirme ve üye rolleri). Kasa: `server/sync/kontrol.ts`
(uygulama), `server/sync/merkez.ts` (nabız), `server/lib/auth.ts` (iç istek kimliği). Arayüz: `src/pages/kontrol/`.

## Sahibe kısaca

- lafpos.laffogato.net'te soldaki menüde **Uzaktan yönetim**: telefondan personel ekleme, rol ve indirim sınırı
  değiştirme, hesabı kapatma/açma, **kasa şifresini (PIN) değiştirme**, rollerin yetkileri, ürün ve seçeneklerde
  **Tükendi / Satışa aç**, **servis modu**. Patron panelinde de "Kasayı uzaktan yönet" kartı.
- **Yalnız kasada satılan ürün** (sitede olmayan; karaoke, etkinlik ücreti): Menü › Menüyü düzenle › "Yalnız kasada
  satılanlar"da **Düzenle** (ad, kategori, fiyat, L fiyatı, KDV; yalnız değişen alan gider) ve **Kaldır**. Kaldır silmez:
  ürün kasada gizlenir ve satışa kapanır, geçmiş satışlar ve raporlar değişmez; aynı kartta Kasada gizli › **Geri koy**
  (`urun.gorunum` ve `urun.satis`, sırayla) geri getirir. Siteden gelen ürünün **fiyatı** Satışta ve tükendi listesinde
  satırın Düzenle'siyle Asil yönetim paneline yazılır (aşağıda "Fiyat Asil yönetim panelinden"); adı, boyu, KDV'si ve kategorisi kaynağında değişir (listede yok, kasa da reddeder):
  laffogato.net'in panelinde, menünün kaynağı panelle paylaşılıyorsa (`karma`) Asil yönetim panelinde (Ürünler) de; panelden
  gelen ürün yalnız Asil yönetim panelinde. Menü kartının alt yazısı ve kasanın 409 `synced_field` metni nerede
  düzenleneceğini kipe ve ürünün kaynağına göre söyler (`urunDuzenlemeYeri`, shared/urun-kaynagi.ts; açılış verisinde
  `integrations.menuKipi`, yalnız `karma` ve `panel` kipinde). Fiyat değişikliği kasanın denetim kaydına eski → yeni tutarla yazılır; açık adisyondaki kalem eklendiği
  fiyatla kalır. **Yalnız sahip** yapar (fiyat hassas işlem): yönetici ve yalnız görür reddedilir, ekranda nedeni yazar.
  Ad değişince Asil yönetim panelindeki satış adı (lafmaliyet adı) boşsa kasa onu eski adla sabitler: paneldeki reçete
  eşleşmesi kopmaz. Büyük boy (L fiyatı) eklenip kaldırılınca satış adı boy ekiyle değişir; pencere göndermeden önce
  söyler ve onay ister. Bilerek gizli hizmet ürünü (saatlik oda ücreti) listede yok, kasa da reddeder; kaldırılan hizmet
  ürünü kasada Yönetim › Ürünler'den geri açılır. Kasa uyguladıktan sonra satır, liste yenilenene dek "Uygulandı; liste
  birazdan yenilenir" der. Kasa bu sürümde değilse düğmeler kapalı ("Kasanın sürümü
  bu işlemi bilmiyor"), bulut da göndermez.
- **Son sipariş ve gün sonu saati** (UZ2): Uzaktan yönetimin üstündeki kasa kartında, Patron panelinde ve Patron
  panelinin "Tümü" ekranında her şubenin satırının altında küçük bir satır: **"Son sipariş 22:41 · Gün sonu: 23:12 · Z 3"**.
  Gün açıksa **"Son sipariş 22:41 · Gün açık · 19:05'ten beri"** ve altında **"Önceki gün sonu: 30 Kas 23:12 · Z 3"**;
  bugün sipariş yoksa **"Bugün sipariş yok"**. Saatler İstanbul saatiyle; bugünse yalnız saat, değilse tarihle ("30 Kas
  23:12"). Tuzla ile Marina ayrı satırdır; "Tümü" seçiliyken (Patron paneli ve yönetimin şube seçtiren ekranı) iki satır
  görünür. Son sipariş bugünün iş gününün son kapanan adisyonudur (kapanış anı): iptal edilen, birleştirilen ve açık
  adisyon sayılmaz; online (site) siparişi ve paket platformu siparişi kapanınca sayılır (sitede iptal ya da iade edileni
  sayılmaz). Kasa uzun süredir veri göndermediyse (gün açıkken 10 dakika, kapalıyken yarım saat) satır bilginin hangi
  andan olduğunu yazar: **"Kafeden son veri 22:50 · bilgi eski olabilir"**. Bilgi yoksa (kasa bu sürümde değil) satır
  görünmez ya da yalnız kasanın bildiği parçayı yazar (gün sonu). Veri kasanın zaten ittiği özetten gelir, yeni düzenli
  istek yoktur (`docs/07-UZAKTAN-ERISIM.md` §4 "Gün durumu").
- **Kapanış saati ve açılış nakdi** (KASA-24S, 2 Aralık 2026): Kasa sekmesinde "Kapanış saati ve otomatik gün sonu"
  kartı kasadaki listelerle aynı (05:30 … 23:30, 00:00 (gece) … 05:00 (gece); 01:00 seçilince günün kapanışı ertesi gece
  01:00). Kapanış saatini sahip ve yönetici, otomatik gün sonunu **yalnız sahip** değiştirir (kasada da patron ayarı).
  "Açılış nakdi" kartı gün açıkken açılış tutarını, Z'yi ve günü açanı gösterir; sahip ve yönetici doğru tutarı ve nedeni
  yazıp düzeltir (yalnız kasa bağlıyken, gün sonu gibi 30 dakikalık ömür). Kasa günü ve eski tutarı yeniden denetler: bu
  arada açılış değiştiyse ya da gün kapandıysa düzeltmez, nedeni Geçmiş'te yazar. Kasa bu sürümde değilse iki kart da
  görünmez.
- Değişiklik bağlı kasaya **genelde 1 dakika** içinde ulaşır: kasa bekleyen işlem var mı diye küçük bir soru sorar (Uzaktan
  yönetim açıkken 20 saniyede, değilse dakikada bir; aşağıda "Hızlı komut sorusu"). Soruyu bilmeyen eski kasa Merkez'e uğradıkça
  alır: 5 dakikada bir, bir işlem aldıktan sonraki 10 dakika boyunca her dakika. Ekranda
  her işlem "Bekliyor → Uygulandı" ya da "Reddedildi (neden)" olarak görünür.
- **Bekleyen işlem aynı düğmeyle geri alınır** (sahibin bildirdiği hata, 1 Aralık 2026: Matcha Latte'yi Tükendi yaptı,
  kasa kapalıydı, Satışta düğmesi "Bekliyor"da gri kaldı; geri almanın tek yolu Geçmiş'teki İptal'di). Kural "son niyet
  kazanır" (`src/pages/kontrol/yardimci.ts` `sonNiyet`): bekleyen işlem varken düğmeye yeniden basmak, işlem kasaya
  henüz gitmediyse onu kuyruktan çeker (Geçmiş'teki İptal'in ucu: geçmişe "İptal", denetim aynı) ve satır asıl durumuna
  döner; kasa almışsa (iptal 409 `delivered`, teslim payı dahil) ya da artık kuyrukta değilse ters istek kuyruğa girer
  ve "Kasa ilk isteği almıştı; geri alma da gönderildi" duyurulur. Aynı satırda birbirini götüren istekler birikmez:
  basınca bekleyenlerin hepsi çekilir, gerekiyorsa tek istek gider; aynı yönde yeniden basmak hiçbir şey yapmaz.
  Başkasının isteğini yalnız sahip iptal eder; yönetici basınca ters istek gider (Menüyü düzenle'deki Geri al'da da).
  Geçmiş satırı ürün kimliği taşımaz, istek adla eşlenir: aynı özet adlı iki satırın (iki kategoride "Limonata", iki
  "Boy" grubunda "Büyük", aynı adlı gizli ve görünür ürün) paylaştığı istek satırın düğmesiyle iptal edilmez
  (`paylasilanIsler`; öteki satırın isteği olabilir), kuyrukta kalır, gerekiyorsa yalnız bu satır için ters istek gider;
  satır bunu yazar, iptali Geçmiş'ten. Kasa almış kaldırmanın tersi ürünü kaldırmadan önceki satış durumuna döndürür
  (Tükendi'yken kaldırılan Tükendi döner). Ters istek kuyruktayken Geri al ikinci kez göndermez; örnek görünümde,
  izleyicide ya da tersi olmayan başkasının düzenlemesinde Geri al kapalıdır ve nedeni satırda yazılıdır. Nerede: Menü › Satışta ve tükendi
  (ürün ve seçenek anahtarı; satırda "Bekliyor" ve "Dokunarak geri alabilirsiniz"), Menüyü düzenle › Yalnız kasada
  satılanlar (bekleyen düzenleme ya da kaldırmada **Geri al**; kasa kaldırmayı almışsa Geri koy'un iki isteği gider,
  düzenlemeyi almışsa ürün yeniden düzenlenir), Kasada gizli (Göster / Geri koy bekliyorsa **Geri al**; alınmışsa gizle
  ve satışa kapat), Kasa › Servis modu ("Kasada şu an" yazan mod seçilince düğme **İsteği geri al** olur), Kasa › Gün
  sonu (sıradaki gün sonu **Geri al**). İşlem kapalıyken de (kasa güncel değil, uzaktan yönetim kapalı) yalnız iptal
  gereken geri alma açıktır: iptal kasanın durumuna bakmaz. Geçmiş'teki İptal de duruyor.
- Kasa kapalıysa ya da internet yoksa işlem bekler, kasa açılınca uygulanır; 24 saat içinde ulaşmazsa uygulanmaz.
  Bekleyen satır bunu da yazar: "Kasa çevrimdışı: açılınca uygulanır; <tarih saat> sonrasına kalırsa uygulanmaz".
- **Telefonda hiçbir düğme nedensiz gri kalmaz:** kapalı düğmenin nedeni ipucunda (title) değil, yanında yazıyla durur
  (bütün işlemleri kapatan neden sayfanın üstünde bir kez; işleme özgü olan kartta ya da satırda). Seçim gerektiren
  düğmede (Servis modunu değiştir, Gruba seçenek ekle) ne yapılacağı yazılır; gün kapalıyken gün sonu düğmesinin
  altında "Kasada gün kapalı: alınacak gün sonu yok".
- **Gün sonu al ve güncelle** (Kasa sekmesi, yalnız sahip): yalnız kasa bağlıyken (çevrimdışı kasada düğme kapalı, bulut
  da reddeder). Kasa isteği 30 dakika içinde almazsa ya da bu arada kasada gün kapatılıp yeniden açılırsa gün sonu
  alınmaz: gece çevrimdışı kasaya verilen istek ertesi sabah açılan günü kapatmasın. Güncelleme Merkez'in "Şimdi
  güncelle"siyle aynı yoldan gider (hedef, gönderim, istek) ve ancak gün sonu kasada uygulanınca istenir; gün sonu
  reddedilirse (açık adisyon, eski istek) hemen kurulmaz, Merkez'in gönderdiği sürüm olağan yoldan gün kapanınca kurulur.
  Gün sonu kasaya gitmeden iptal edilirse güncelleme isteği de geri alınır (Merkez'de "Güncelleme istendi" kalmaz,
  "Şimdi güncelle" açılır); gönderilen sürüm yine gün kapanınca kurulur. Denetim kaydında "Uzaktan (e-posta) gün sonu
  aldı".
- **Panele kim girer** (Uzaktan yönetim › Panel erişimi): Sahip (Vercel'deki e-postalar) e-posta ekler ve rol seçer:
  **Yönetici** (personeli, Tükendi'yi, servis modunu, kapanış saatini ve açılış nakdini yönetir; patron hesabına, rol
  yetkilerine, gün sonuna, otomatik gün sonuna ve kasa
  ürününün adına, fiyatına, KDV'sine ve kaldırılmasına dokunamaz) ya da
  **Yalnız görür**. Eklenen kişiye bir kez görünen **davet kodu** verilir (7 gün geçerli; kaybolursa satırdaki **Yeni kod**);
  kişi Üye girişi › **Davet kodum var** ile kodu yazıp kendi parolasını belirler. Kaldırılan kişinin oturumu sonraki
  isteğinde kapanır. Merkez ve bildirimler yalnız sahibe açık (menüde de yalnız sahipte). Bu, kasadaki "Patron paneli"
  yetkisinden ayrıdır: o yetki kasadaki ekranı açar; burası internetteki paneli. Parolasız görünümde (üye girişi yok)
  Uzaktan yönetim kapalıdır; menüde görünmez.
- **Hangi şubeleri görür:** sahip davette ve kişinin Erişim satırında seçer (bütün şubeler ya da seçili şubeler; 0.93.0).
  Kural, uçlar ve sahiplikten çıkarma sırası `docs/07-UZAKTAN-ERISIM.md` §4 "Üye başına şube".
- **Panel erişiminde kim ne yaptı** (0.131.0): Uzaktan yönetim › Geçmiş'te sahibin gördüğü "Panel erişimi" kartı. Davet, yeni kod,
  rol, şubeler, iki adım sıfırlama ve kaldırma birer satırdır (ne, kime, kim, ne zaman; şube seçildiyse şubeler); davetli
  üyeliğini açınca o da yazılır. Üç satır açık durur, düğme hepsini gösterir. Liste bütün şubelerin ortağıdır: hangi şube seçili
  olursa olsun aynıdır, kasanın kendi işlemleri ("Bitenler") ayrı kalır. Yönetici ve yalnız görür rolündeki üye kartı görmez,
  sunucu da vermez. Kural `docs/07-UZAKTAN-ERISIM.md` §4 "Panel erişiminin geçmişi".
- Kasada Yönetim › Ağ ve uzaktan erişim › **Uzaktan yönetim** anahtarı: kapatılırsa kasa uzaktan gelen her işlemi
  reddeder (varsayılan açık). Uzaktan yapılan her işlem kasanın denetim kaydına "Uzaktan (e-posta)" adıyla yazılır.
- Uzaktan yönetimi bilmeyen eski sürümdeki kasada ekran "Kasa güncel değil" der: sahibe "Merkez'den güncelleme gönderin",
  yönetici ve izleyiciye "panelin sahibine haber verin". Kasa hiç bağlanmadıysa "Kasa henüz bağlanmadı" ve İndir.
- Kasa çevrimdışıyken ekran bunu söyler; gönderilen işlem kasa açılınca (24 saat içinde) uygulanır.

## Akış

1. Panel `POST /api/kontrol/komut` (kasa: gövdedeki `hedef` ve `x-laf-dukkan` başlığı, aşağıda "Hedef kasa"). Bulut:
   üyenin rolünü denetler (`uyeYapabilir`), kasanın son özeti var ve komut türünü destekliyor mu bakar, `komutDogrula`
   ile doğrular (gün sonunda kasanın son nabzı Merkez'in "çevrimiçi" süresinde mi: değilse 409 `kasa_cevrimdisi`),
   `komutOzeti` ile özetler, `imzaMetni`ni (kurulum kimliği ve üyenin rolü dahil) ASILPOS_CLOUD_SECRET ile HMAC-SHA256
   imzalar, kuyruğa koyar.
2. Kasa nabzı (`POST /api/merkez/nabiz`) isteğe `kontrol: { ozet, durum?, sonuclar? }` ekler. Bulut yanıta
   `kontrol: { durumIste, komutlar }` ekler (eski kasa alanı görmez, eski bulut alanı göndermez: iki yön geriye uyumlu).
3. Kasa her komutu sırayla: `komutDogrula` → imza (kendi kurulum kimliğiyle; sabit zamanlı karşılaştırma) → daha önce
   işlendi mi (son 500 kimlik; listeden düşenlerin en yeni anı alt sınır olur, ondan eski komut uygulanmaz) → süre
   (`KOMUT_OMRU_MS`; gün sonu `GUN_SONU_OMRU_MS`, açık gün istekten sonra açıldıysa ya da yeniden açıldıysa da ret;
   gelecekten `SAAT_PAYI_MS`) → kasada uzaktan yönetim açık mı → üyenin rolü (izleyici hiç; yönetici
   patron hesabına ve rol yetkilerine dokunamaz, hedefin rolü kasanın kendi kaydından) → PIN'i özel anahtarla çözer →
   kasadaki yönetim ekranının kullandığı uca iç istek (aşağıda) → sonucu kendi adlarıyla özetleyip saklar. Sonra hemen
   bir nabız daha atar (sonuçlar ve değişen özet beklemesin) ve 10 dakika hızlı nabza geçer.
4. Bulut sonuçları geçmişe yazar (özet kasanınki: kuyruktaki ürün adı istekten gelir, doğrulanmaz), komutları kuyruktan
   siler; panel bekleyen/geçmiş listesini gösterir, reddedileni ayrıca duyurur.

## Kasada uygulama: iç istek

Komut, kasanın kendi uçlarına süreç içi istekle gider; yetki, doğrulama, denetim kaydı ve canlı olaylar yönetim
ekranındakiyle birebir aynıdır (ayrı iş kuralı yazılmaz):

| Komut | Uç |
|---|---|
| `personel.ekle` | `POST /api/admin/users` `{ name, role, color?, maxDiscountPct?, pin }` |
| `personel.duzenle` | `PATCH /api/admin/users/:id` `{ name?, role?, active?, maxDiscountPct? }` |
| `personel.pin` | `PATCH /api/admin/users/:id` `{ pin }` |
| `rol.yetki` | `PUT /api/admin/roles/:role` `{ permissions }` |
| `urun.satis` | `POST /api/sync/products/:id/availability` `{ active }` |
| `secenek.satis` | `POST /api/option-items/:id/sold-out` `{ soldOut }` |
| `ayar.servis` | `PUT /api/admin/settings` `{ serviceMode }` |
| `urun.gorunum` | `PATCH /api/admin/products/:id` `{ hidden }` (siteden gelen üründe de: kasa alanı) |
| `urun.gorsel` | `PATCH /api/admin/products/:id` `{ image }` (yalnız `https://laffogato.net/` adresi ya da null). Yalnız kasaya özel üründe: siteden gelen ürünün görselini menü eşitlemesi her seferinde yeniden yazar, uç reddeder (409 `synced_field`, "görseli siteden gelir"). Uzaktan › Menü'de satırın **Görsel** düğmesi (dalga 2, 0.36.0) |
| `urun.ekle` | `POST /api/admin/products` `{ categoryId, name, price, kdvRate, groupIds }`. KDV Uzaktan'da Türkiye listesiyle (0, 10, 20) doğrulanır; kasa ayrıca kendi şube profilinin oranlarıyla doğrular (KP-6a, `shared/vergi.ts`): profilinde vergi bölümü olan kasa (Kenya: 16, 0) başka oranı "KDV 16 ya da 0 olmalı" diye reddeder, ürün yazılmaz (`urun.duzenle`'nin `kdv`'si de). Türkiye'de iki liste aynı: kasa hiçbir komutu bu yüzden reddetmez. **0.75.0** (KS23, KP-11/5; yalnız ekleme): profilinde vergi bölümü olan kasa özetine `vergi` (profilin vergi bölümü: `varsayilan`, `kodlar[{kod, oran, muaf?}]`) yazar; Uzaktan oranları bu görüntüden doğrular (Kenya: 16, 0), ürün formu kasanın kodlarını ("%16 · B", "Muaf · A") gösterir. İsteğe bağlı `kod` (1–4 büyük harf ya da rakam; görüntüde olmalı, oranı `kdv` olmalı) verinin sonuna girer, kasada `taxCode`'a yazılır. Görüntüsü olmayan kasaya (Türkiye ya da eski kasa) kodlu komut gönderilmez: bulut 409 `kasa_eski` (eski kasa bilinmeyen alanı düşürür, imza tutmazdı). Kasa imza doğrulandıktan sonra komutu kendi profiliyle yeniden doğrular (Uzaktan'ın görüntüsü eski olabilir): profilde olmayan oran ya da kod, oranla çelişen kod reddedilir, ret denetim kaydına (`uzaktan.red`). Oranı birden çok kod paylaşıyorsa (Kenya %0: sıfır oranlı C ve muaf A) kod da gelmeli: kodsuz komut bulutta 400 `vergi_kodu_secilmeli` (`degerler: { oran, kodlar }`; "%0 oranında birden çok vergi kodu var (C, A); hangi vergi kodu olduğunu seçin"), görüntüsü eski ya da yoksa kasada reddedilir (denetim kaydına); kasa muaf olmayanı seçmez. Tek kodlu oran (Kenya %16) kodsuz da o koda çözülür (`urun.duzenle`'nin kodsuz `kdv`'si de aynı kuralla). Kodsuz komutun verisi ve imzası değişmedi; Türkiye kasasının özetinde `vergi` yok |
| `urun.duzenle` | `PATCH /api/admin/products/:id` `{ name?, categoryId?, price?, priceL?, kdvRate? }` (yalnız değişenler; kuruş, KDV kasanın listesinden (yukarıda), `priceL: null` tek boy; **0.75.0** `kod?` → `taxCode`, yalnız `kdv` ile birlikte ve en sonda; özet "KDV %0 C → %0 A"; kasa kodu ve görüntüsü yukarıdaki kuralla). Siteden ya da Asil yönetim panelinden gelen üründe 409 `synced_field` (`docs/03-ENTEGRASYON.md` §4e). Fiyat, L ve KDV değişikliği `menu.price`, ad ve kategori `menu.product` denetim kaydına eski → yeni, ürün yazımıyla aynı işlemde ("Uzaktan (e-posta) Karaoke saati fiyatını değiştirdi: ₺400,00 → ₺450,00"); kasanın Yönetim › Ürünler'i de aynı kaydı yazar. Kasada olmayan kategori 422 (`invalid_reference`), hiçbir şey yazılmaz. Ad değişince lafmaliyet adı (`posName`) boşsa eski etkin adla sabitlenir (aynı işlemde; kayıtta "panel satış adı korundu: X"), kasanın kendi düzenlemesinde de. Yalnız sahip; gizli hizmet ürününde kasa reddeder. Sonucun özeti eski değerle ("fiyat 400 → 450 ₺"). **0.42.0** (yalnız ekleme): `istasyon?: string \| null` → `stationId` (sipariş fişinin yeri; null kategorinin yeri). Kasa alanıdır: siteden ya da panelden gelen üründe de yazılır, eşitleme ürünün istasyonuna dokunmaz. Değişiklik `menu.product` kaydına "sipariş fişinin yeri “Bar” → “Mutfak”"; kasada olmayan istasyon 422 (`invalid_reference`). Kasa özette `urunIstasyon: true` bildirir; bildirmeyen (eski) kasaya istasyonlu düzenleme gönderilmez (bulut 409 `kasa_eski`; eski kasada imza tutmazdı), Uzaktan seçimi ve "Fişin yerini eşitle"yi göstermez |
| `urun.kaldir` | `DELETE /api/admin/products/:id`. Uzaktan kimliğiyle hiç silmez: ürün gizlenir ve satışa kapanır (`hidden`, `active: false`), satılmamış olsa da; Kasada gizli › Geri koy ile döner. Kasanın kendi Kaldır'ı değişmedi (satılmamışı siler, satılmışı gizler). Siteden ya da Asil yönetim panelinden gelen üründe 409 `synced_field`. Denetim kaydı `menu.product_delete` aynı işlemde. Yalnız sahip; gizli hizmet ürününde kasa reddeder |
| `gun.sonu` | `POST /api/cash/day/close` `{ countedCash: null, note }` (yalnız sahip ve kasa bağlıyken; kapanış sistem kapanışı gibi, `closedBy` boş; denetim kaydı `uzaktan` kimliği ve "Uzaktan (e-posta) gün sonu aldı"). `guncelle: true` ise Merkez'in "Şimdi güncelle"si (`requestUpdateNow`: hedef, gönderim, istek) bu gün sonuna bağlı yazılır (`guncelleKomut`): kasa güncellemeyi ancak gün sonu uygulanınca ister, reddedilirse ya da 30 dakikada gelmezse istek güncelleme başlatmadan kapanır. **UG1** (yalnız ekleme, sahibin kararı: isteyenin adıyla, varsayılan iptal): veri `{ not, acik: 'iptal' }` ise kasa önce gün sonu penceresinin uçlarını uzaktan kimlikle çağırır (`GET /api/cash/open-orders`, `POST /api/cash/open-orders/close` `mode: 'iptal'`, neden "Uzaktan gün sonu"; servis `closeOpenCheck`, denetim kaydı "Uzaktan (e-posta)" adıyla tek tek, adisyonun `closedBy`'ı boş). Elle kapatılacak adisyon (online, yazarkasada, kısmen ödenmiş, oda sayacı, son iki dakikada kafede dokunulmuş) varsa hiçbirine dokunmadan ret; biri kapatılamazsa gün sonu alınmaz. Sonuç metni adisyonların adını ve numarasını yazar, tutarı yazmaz. Kasa özette `gunSonuIptal: true` bildirir; bildirmeyen (eski) kasaya `acik`lı gün sonu gönderilmez (bulut 409 `kasa_eski`; eski kasada imza tutmazdı). Ödenmez uzaktan yok (kayıtlı kişi ister) |
| `secenek.duzenle` | `PUT /api/admin/option-groups/:id` (grubun bugünkü seçenekleri ve bağları + yenileri; yalnız ekleme) |
| `secenek.grubu` | `POST /api/admin/option-groups` `{ name, kind: 'single', required, maxSelect: 1, items, productIds }` |
| `ayar.kapanis` | `PUT /api/admin/settings` `{ closingTime?, autoDayEnd?, autoDayEndHour? }` (KASA-24S): veri `{ kapanis?: "SS:DD" \| null, otomatik?: { acik, saat } }`, yalnız değişen kısım, alan sırası sabit. Kayıt biçimi kasadakiyle aynı (`closingTime` "SS:DD", `autoDayEndHour` 0–23,5). Kapanış saati sahip ve yönetici; `otomatik` yalnız sahip (bulut 403 `not_allowed`, kasa da `uyeYapabilir` ile reddeder; kasada `autoDayEnd` `PATRON_SETTINGS`'te). Özette yalnız ekleme `kapanis: { saat, otomatik, otomatikSaat }` |
| `gun.acilis` | `POST /api/cash/day/opening` `{ dayId, from, openingCash, reason }` (KASA-24S, `docs/03-ENTEGRASYON.md` §4.6): veri `{ gun, eski, yeni, neden }` (kuruş, alan sırası sabit). Sahip ve yönetici (izleyici değil); yalnız kasa bağlıyken ve kasanın son özetinde gün açıkken (bulut 409 `kasa_cevrimdisi` / `day_closed`), gün sonu gibi 30 dakikalık ömür. Kasa açık günü (`day_changed`, `day_closed`) ve eski tutarı (`opening_changed`) yeniden denetler, beklenenden ₺1,00 ve üstü farkta nedeni ister; uzaktan kimlik onay istemez. Denetim kaydı `day.opening_correct` "Uzaktan (e-posta) açılış nakdini düzeltti (Z 12): ₺1.500,00 → ₺150,00: neden · Uzaktan", `via: 'uzaktan'`. Özette yalnız ekleme `gun: { id, z, acilis, acan } \| null` |
| `surum.donus` | `POST /api/admin/guncelleme/donus` `{ build, neden }` (GERİ1, `docs/03-ENTEGRASYON.md` §4g): önceki sürüme bilinçli dönüş. Yalnız sahip, yalnız kasa bağlıyken (bulut kasanın son nabzına göre denetimleri de yapar), gün sonu gibi 30 dakikalık ömür. Kasa denetimleri yeniden yapar (gün kapalı, veritabanı uyumu, menünün kaynağı, sabitleme), adlı yedek alır (alınamazsa ret), sürümü sabitler, denetim kaydına yazar; güncelleyiciye istek komutun ek nabzı sabitlemeyi Merkez'e taşıyınca yazılır. Uzaktan'da Kasa sekmesinin Sürüm kartı |
| `surum.sabit` | `POST /api/admin/guncelleme/sabit` `{ sabit: true, build, neden }` (MERKEZ-SURUM, `docs/03-ENTEGRASYON.md` §4g): "Bu sürümde kalsın". Kurulu ya da daha yeni bir sürüm sabitlenir; daha yenisine kasa gün kapalıyken geçer ("Şimdi güncelle" de gün açıkken kurmaz) ve orada kalır. Eski sürüm seçilmez (ona yalnız `surum.donus` iner), kasanın menü kipini bilmeyen yeni sürüm de (MO-51a). Yalnız sahip, yalnız kasa bağlıyken (bulut `kalEngel`'e göre önceden reddeder: `sabit_engeli`), 30 dakikalık ömür; neden isteğe bağlı. Kasa `surumdeKal` ile yeniden denetler, denetim kaydına yazar. Bu işten önceki kasa türü bildirmez: düğme çıkmaz, bulut 409 `kasa_eski`. Uzaktan'da Kasa sekmesinin Sürüm kartı ve Merkez'in dükkân penceresi (aynı bileşen) |
| `deneme.bitir` | `POST /api/admin/deneme/uzaktan/onizle` ya da `POST /api/admin/deneme/uzaktan/bitir` `{ iz, gordum?, onay }` (aşağıda "Denemeyi bitirme"; `docs/03-ENTEGRASYON.md` §4.3 "Uzaktan bitirme"): mağazanın denemesini stoğu ve sayımları koruyarak bitirir. Yalnız sahip, yalnız kasa bağlıyken, 30 dakikalık ömür. Türü yalnız denemesi süren, stoğu olan mağaza bildirir; öbür kasalara gönderilmez (409 `kasa_eski`) |
| `platform.ikiz` | `POST /api/platforms/products/ikiz` `{ yerelId, ikizId }` (0.42.0): yerel kopyaya bağlı bütün paket platformu ürün eşlemeleri (bütün platformlar) siteli ya da panelli kopyaya, tek işlemde; tek `platform.product_map` denetim kaydı ("… ürününe bağlı 2 paket platformu eşlemesini (Yemeksepeti, Trendyol Go) … siteli kopyasına taşıdı"). Yerel kopya kasada açılmış, ikiz siteden ya da panelden gelen ve menüde duran ürün olmalı (409 `not_local` / `not_synced`). Taşınacak eşleme yoksa uygulandı der, hiçbir şey yazmaz. Yalnız sahip. Bu işten önceki kasa türü bildirmez: düğme çıkmaz, bulut 409 `kasa_eski` |
| `menu.panel` | `POST /api/sync/panel-menu/gecis/dene` (`islem: 'dene'`) ya da `POST /api/sync/panel-menu/gecis` (`islem: 'gec'`) (GEÇ-OTO, `docs/03-ENTEGRASYON.md` §4f): kasadaki "Menüyü panelden almayı dene" ve "Menüyü tamamen panelden al". Rapor sahip ve yönetici, geçiş yalnız sahip (0.54.0: kasada patron PIN'i ister, Uzaktan'da PIN yok; `MENU_GECIS_YALNIZ_SAHIP`, bulut 403); yalnız kasa bağlıyken ve kasanın son özetinde kip `karma` iken (bulut `kasa_cevrimdisi`, `karma_degil`), 30 dakikalık ömür. Kasa önkoşulları yeniden denetler (geçiş dönemi, panel istiyor, gün kapalı, engel yok, adlı yedek); uzaktan kimlik elle başlatmış sayılır (elle dönüşün kilidi kalkar). Sonuç Geçmiş'te sade Türkçe (rapor: engel sayısı ve panele gidişi; geçiş: eşlenen ürün sayısı ya da gün açık, engel, yedek yok). Özette yalnız ekleme `menu: { kip, istenen, kilit }` (bulut biçimiyle saklar, bozuksa düşer); bu işten önceki kasa türü bildirmez: Uzaktan'ın Kasa sekmesindeki "Menünün kaynağı" kartı çıkmaz, bulut 409 `kasa_eski` |

İç isteğin kimliği: `server/lib/auth.ts`'te süreç içi `WeakMap<Request, AuthUser>`; kimlik doğrulama ara katmanı
isteğin kendisi bu haritadaysa oturum aramaz. Harita yalnız bellekte: ağdan gelen hiçbir istek bu kimliği taşıyamaz.
Adı `Uzaktan (e-posta)`. Sahibin komutu patron rolüyle; yöneticinin komutu müdür rolüyle (`remoteActor`): kasanın
kendi kuralları onu kasadaki müdür gibi tutar (patron hesabını açamaz, değiştiremez; personele PIN verme denemesi saatte
12, çakışma uyarı olarak kayda düşer: patronun PIN'i taranamaz). `assertPatronRemains`, PIN tekilliği, örnek PIN yasağı
ikisinde de işler.

## Hedef kasa (iki şube, 29 Kasım 2026)

Tuzla Köşk canlıya geçince iki kasa aynı ortak anahtarla aynı buluta itiyor. Eskiden seçim yoksa (seçici "Son veri
gelen"de) komutun ve panelin kasası **en son veri gönderen** kasaydı: sahip Marina'nın panelini görürken Köşk o arada
itince "Gün sonu al" Köşk'e gidebilirdi. Bir komut iki kasaya birden gidemezdi (kuyruk kurulum başına, nabız yalnız kendi
kuyruğunu verir, imza kurulumu taşır). Kural artık (`api/_kontrol.ts` `hedefKasa`, `tests/uzaktan-sube.test.ts`):

- Arayüz komutu ve iptali panelin gösterdiği kasayla gönderir (`hedef` = `KontrolPaneli.kurulum`); başlıktaki seçimle
  farklıysa 409 `hedef_uyusmuyor` (şube o arada değişti), komut kuyruğa girmez.
- "Tümü" seçiliyken komut yok (409 `sube_secilmeli`); panel yalnız üyenin rolünü döner, ekran şube seçtirir.
- Seçim de hedef de yoksa eski yol (en son veri gönderen) yalnız tek kasalı kurulumda; iki ve daha çok kurulum veri
  gönderiyorsa komut, iptal ve panel 409 `hedef_gerekli` (güncellenmemiş açık sekme de böylece yanlış kasaya yazamaz).
- Kasa yalnız kendi kurulumuna imzalı komutu uygular; başka kurulumun komutu "İmza tutmadı: işlem başka bir şubenin
  kasası için gönderilmiş" diye reddedilir (yalnız Redis'e yazabilen biri taşıyabilir), önemli kayıt düşer.
- Sözleşme sürümü (`KONTROL_SURUM`) değişmedi: `hedef` yalnız panel ile bulut arasında; kasa ile bulut arasındaki
  alanlar aynı, eski kasa olduğu gibi çalışır.

### Şubelerin ayar farkı (TUT-1, 0.15.0)

Kasanın özeti (`KontrolDurumu`) yalnız ekleme `ayarlar` alanını taşır: seçili ayarların okunur karşılığı
(`shared/ayar-farki.ts` `AYAR_FARKI_ALANLARI`; işletme ve fiş, servis, nedenler listeleri, hızlı nakit, banknot sayımı,
uyarı eşikleri, kapanış, yazarkasa cihazı gibi; sır, anahtar, PIN ve kişisel veri yok). Bulut yalnız listedeki
anahtarları ve 300 karakterlik metni saklar. `GET kontrol/ayar-farki` (her üye; salt okunur, kasaya komut gitmez)
veri gönderen dükkânların son özetlerini tek MGET'te okur ve farklı olan ayarları listeler; roller yetki yetki
karşılaştırılır (özetteki `roller`). Her satır "Ortak olmalı" ya da "Şubeye özgü" (adres, telefon, çalışma saati,
yazarkasa, karaoke odası). AsilPOS Uzaktan › Tümü'nün altında "Şubelerin ayar farkı" kartı (iki ve daha çok şubede;
beş dakikada bir yenilenir). Özeti olmayan ya da bu sürümden eski kasa "eksik" diye yazar. Başka para birimiyle çalışan
şube (KP-11; Kenya mağazası) karşılaştırılmaz, nedeniyle yazar: hızlı nakit düğmeleri ve fiş metinleri kafelerinkiyle aynı
olamayacağından "Ortak olmalı" yanlış uyarı olurdu. Örnek görünümde boş liste.

### Denemeyi bitirme (0.118.0)

`deneme.bitir`, yalnız sahip. İki adım, `menu.ikiz` gibi:

- `{ islem: 'onizle' }`: kasa bitirmeyi geri alınan bir işlemde dener ve sonucu özetine koyar (`KontrolDurumu.deneme`, yalnız
  ekleme): anı, şubenin adı, sayıların izi, kalanlar, silinenler, adedi değişecek ürünler (en çok 50 satır, bütün satırların ve
  onlardaki ürünlerin sayısı; karar verilemeyenler başta), panele yazılamayacak düzeltme sayısı, kapanacak hesapların
  adları. Şimdi bitirilemiyorsa sayıların yerinde neden (`engel`) durur; kart onu anıyla yazar, 30 dakikadan eskiyse yazmaz.
  Kayıtlar değişmez.
- `{ islem: 'bitir', iz, gordum?, onay }`: `iz` sahibin gördüğü sayılarındır; `onay` sahibin yazdığı şube adı (büyük küçük harf
  ve fazla boşluk fark etmez); `gordum` rafta sayılması gereken ürün varken zorunludur.

Bulut kuyruğa almadan önce bakar: sahip (403), kasanın türü bildirmesi (`kasa_eski`), bağlantı (`kasa_cevrimdisi`), kapalı gün
(`day_open`), 30 dakikadan yeni sayılar (`sayilar_eski`), iz (`sayilar_degisti`), liste (`liste_gorulmedi`), şube adı
(`sube_adi_tutmadi`). Kasa hepsine kendisi yeniden bakar ve sayıları yeniden hesaplar. Kart AsilPOS Uzaktan › Kasa'da gün sonu
kartının altındadır, yalnız sahipte ve yalnız türü bildiren kasada; sonuç Geçmiş'te. Stoğu da silen yol Uzaktan'da yoktur.

- **Deneme şeridi:** şeritteki "Denemeyi bitir" Uzaktan'da bu kartı açar (`/uzaktan-yonetim?sekme=kasa#deneme`). Denemeyi
  oradan bitiremeyen üyede düğme çizilmez, şeridin yazısı kalır. Kasada şerit değişmez.
- **Beklerken:** istek yalnız 30 dakika geçerlidir. Bu süreyi bulut da tutar: o ana kadar kasaya gitmemiş isteği sonraki nabızda
  vermez, `reddedildi` ve nedeniyle geçmişe yazar; kasanın saati geride olsa da istek uygulanmaz. Formun yerinde isteğin son anı ve **Geri al** durur; kasanın bağlantısı
  koptuysa isteğin yolda olduğu ve bu sürede bağlanan kasada uygulanacağı yazar. Sayfanın üstü, çevrimdışı uyarısı ve Geçmiş
  de bu istek için 24 saat değil 30 dakika der. Geri al'ı yalnız kartı gören sahibe söyler. Sayı isteğinin ömrü de budur;
  metinleri ve reddi (`DENEME_ESKIDI`) onu bitirme isteği diye anmaz.
- **Kasa aldıysa** bekleyen satır `teslim: true` taşır (yalnız ekleme, yalnız `deneme.bitir`; iptalin 409 `delivered` kuralıyla
  aynı). Geri al ve Geçmiş'teki İptal kapanır; süre ve "hiçbir şey silinmez" yazılmaz. Kasa sonucunu bildirmeden bağlantısı
  koptuysa ya da 30 dakika dolduysa kart denemenin bitmiş olabileceğini söyler; sonuç kasa bağlanınca gelir.
  Kasanın aldığı isteği bulut süresi dolsa da kapatmaz.
- **Bitince:** bildirim kasanın sonucunu söyler; Kasa sekmesinde kartın yerinde "Deneme bitti" ve sonuç durur (Geçmiş'teki son
  bitirmeden, 7 gün; sonuç sayfa kapalıyken gelse de). Kasa işlemi yeniden bildirirse kart geri gelir.
- **Dil:** bu işlemin Geçmiş'teki adı, sonucu, reddi ve iptali okuyanın dilindedir (`sunucu.deneme.*`; kayıt Türkçe kalır).
- **Yarıda kalırsa:** kasa silmeyi işledikten sonra sonucunu yazamadan kapanırsa, yeniden açılınca komutu denetim satırından
  tanır ve uygulandı diye, sonucuyla bildirir. Silmeden önce kapandıysa reddeder,
  isteğin hiçbir şey silmediğini ve sayıların yeniden getirileceğini söyler. Kasa yeniden başlamadan, komut hâlâ sürerken
  aynı komut başka bir nabızla yeniden gelirse sonuç yazılmaz; sonucu uygulayan nabız bildirir.

### Yerel ikizler (MARINA-İKİZ, 0.16.0)

`menu.ikiz` (`{ islem: 'dene' | 'uygula' | 'geri'; iz?: string }`, sahip ve yönetici, yalnız kasa bağlıyken, 30 dakikalık ömür):
ModPOS döneminden kasada açılmış yerel ürünün aynı adlı (ya da elle eşlenmiş) siteli kopyası varsa yerel kopya gizlenir,
siteli kopya gösterilir. `dene` hiçbir şey yazmaz, listeyi kasanın özetine (`KontrolDurumu.ikiz`, yalnız ekleme; ikizi
olmayan şube ve eski kasa göndermez) koyar; `uygula` yalnız kasada gün kapalıyken (bulut özetteki `gun`a, kasa yeniden
bakar), kuru çalıştırmanın listesi değişmemişken, kartta görülen listenin parmak izi (`iz`) kasanın son kuru
çalıştırmasınınkiyle aynıyken ve adlı yedekten sonra; `geri` bütün uygulamayı yedekten sonra geri
yazar. Fiyatı ya da KDV oranı farklı ikize dokunulmaz (önce panelde şube fiyatı eşitlenir); yerelde Büyük boyu olmayan ürünün siteli
kopyasında Büyük boy bu şubede kapalı kalır (`sync_state` › `menu.boy-kapali`; site ve panel eşitlemesi L yazmaz).
AsilPOS Uzaktan › Kasa'da "Yerel ikizler" kartı (Kuru çalıştır, Uygula, Geri al; liste kartta, sonuç Geçmiş'te).
0.33.1'den beri `uygula` yalnız notsuz kesin satırları yazar ve yalnız bunu özetinde bildiren kasaya gider
(`ikiz.elleNotsuz: true`, yalnız ekleme): bildirmeyen eski kasa bütün "Uygulanır" satırlarını yazardı, bulut 409
`kasa_eski` ile reddeder (kuyruğa girmez), kart "Uygula"yı kapatır. Bekleyen ya da kuyrukta kasaya giden İKİZ-OTO onayı
varken her kasada 409 `oto_bekliyor` (metin onayı geri çekmeyi önermez: kasa gün kapalı olduğu ilk anda onaylı satırları
kendisi uygular). `uygula` onay penceresinde görülen satırların kimlikleriyle gider (`secilen`; bulut onsuz `uygula`yı 400
ile reddeder): kasa yalnız onların o an hâlâ notsuz kesin olanlarını yazar, seçili olup arada değişeni atlar ve sonuç
iletisinin başında sayar; arada uygun hâle gelen seçilmemiş satıra dokunmaz, iletide ayrı söyler. `dene`, `geri`, `oto`
ve `oto-iptal` bu alana bakmaz.
0.42.0'dan beri kartta iki dikkat notu tek dokunuşla giderilir (onay penceresiyle, yalnız sahip; kasa bildirmiyorsa düğme
yok): sipariş fişinin yeri farklı satırda "Fişin yerini eşitle" siteli kopyaya yerel kopyanın fişinin düştüğü yeri yazar
(`urun.duzenle` `istasyon`; yerel kopyanın yeri siteli kopyanın kategorisininkiyle aynıysa null, yerel kopyanın fişi hiçbir
yere düşmüyorken siteli kopyanın kategorisi bir yere gönderiyorsa düğme yerine nedeni), paket platformu eşlemesi yerel
kopyaya bağlı satırda "Paket eşlemesini siteli kopyaya taşı" (`platform.ikiz`). Kasa uygulayınca yeniden kuru çalıştırılır;
satırda o not kalkar.
Kurallar ve kapsam: `shared/menu-ikiz.ts`, docs/03-ENTEGRASYON.md §4h. Testler: `tests/menu-ikiz.test.ts`,
`tests/menu-ikiz-oto.test.ts`, `tests/kontrol-bulut.test.ts`, `tests/ikiz-duzeltme.test.ts`.

### Fiyat Asil yönetim panelinden (K5, 0.17.0)

Sahibin isteği (3 Aralık 2026): "Uzaktan yönetim sitesinden de fiyat değişebilsin, panelle iki yönlü." Tasarım panelin
deposunda `docs/planlar/k5-p7-tasarim.md`; panelin ucu P7-a (oradaki `docs/ASILPOS.md` › "Uzaktan'ın fiyat ucu").
Sözleşme `shared/panel-fiyat.ts`, bulut `api/_kontrol.ts` › `kontrolMenu` ve `api/_panel-fiyat.ts`, ekran
`src/pages/kontrol/MenuSekmesi.tsx` ve `FiyatPenceresi.tsx`.

- **Fiyatın tek yazanı panel.** Siteden ya da panelden gelen ürünün fiyatı (Menü › Satışta ve tükendi, satırdaki
  **Düzenle**) kasaya komut olarak gitmez: bulut panelin imzalı ucuna yazar (`POST {ASILPOS_PANEL_URL}/api/asilpos/uzaktan/menu`,
  anahtar `ASILPOS_UZAKTAN_PANEL_SECRET`: menü işaretinin ters yönüyle aynı, kasaya hiç gitmez). Panel bugünkü yollarından
  geçirir (siteli kalemde önce laffogato.net'e), menü işaretini oynatır; kasa fiyatı bugünkü yollarla alır (işaret, fiyat
  anı, gün açılışı). **Kasa kapalıyken de yazılır.** Kasada açılmış (kaynağı boş) ürün bugünkü gibi kasanın kendi
  düzenlemesiyle (`urun.duzenle`, Menüyü düzenle › Yalnız kasada satılanlar); panelde karşılığı yoktur (panel 404
  `item_not_found`), satırda "Yalnız kasada" (`karma`/`panel` kipinde "· Panelde karşılığı yok"). Karar şubeye değil
  ürünün kaynağına bakar (`duzenleyiciOf`): Tuzla ve Marina aynı kod, aynı metin.
- **Ekran:** satırda kaynak ("Panelden" ya da "Yalnız kasada"), fiyatın yanında kasadaki fiyat, altında panelin cümleleri:
  "Panelde şu an …" (Hemen yazılmış, kasa henüz almamış: "Kasaya geçiyor" ya da "Kasa kapalı: açılınca uygulanır"),
  "Panelde bekleyen M 75 ₺ · L 100 ₺ (4 Ara 05:00 itibarıyla)" ve "Kasa açık: o anda kendiliğinden geçer". Listenin
  üstünde hangi şubenin fiyatı olduğu ("Fiyatlar Marina şubesinin") ya da panel yolu kapalıysa nedeni; kartın alt yazısında
  seçili şube. Pencere: şubenin adı, kaynak etiketi ("Asil yönetim panelinden (laffogato.net'e de yazılır)"), Kasada şu an,
  Panelde şu an, Panelde bekleyen; M ve L alanları; Geçerlilik **Hemen / Yarın 05:00 (gece 05:00'ten önce "Bugün 05:00") /
  Başka an**. Ana şubede siteden gelen ürün yalnız Hemen (panelin nedeni yazar). Panel bu arada değiştiyse (409 `stale`)
  güncel fiyat gösterilir, "Yine de yaz" yeni `surum`la gönderir; ana şubenin fiyatı başka şubeyi de etkiliyorsa (409
  `taban_etkiler`) etkilenen şubeler sayılıp onay istenir. Aynı gövdenin yeniden denemesi aynı `requestId`'yle (panel
  ikinci satır yazmaz).
- **Çakışma koruması pencerenin gördüğüne göre:** gönderilen `surum` ve "hangi boy değişti" pencerenin gördüğü kalemden
  gelir, ekranın arka planda yenilenen okumasından değil. Pencere açıkken panelin okuması değişirse (Düzenle'nin
  yenilemesi, dakikalık okuma) ya da panel `stale` derse görülen kalem yenilenir: dokunulmamış alan yeni değere geçer,
  dokunulan kalır, "Panelde bu arada değişti" uyarısı ve "Yine de yaz" çıkar. Dakikalık okuma bir kez tutmazsa (panel
  soğuk açılışta geç kaldı) pencere kapanmaz, son okumayla kalır.
- **Yalnız değişen boy gönderilir** (panelin kendi şube fiyatı penceresiyle aynı kural): Marina'da yalnız M değişirse L
  gönderilmez, şubenin kendi L'si korunur ya da ana şubenin L'sini izlemeye devam eder; hiçbir boy değişmediyse yalnız M
  gider (panel "değişmedi" der). Kasada Büyük boyu kapalı ürün (L'si boş, `menu.boy-kapali`) tek boy sayılır: L ne
  karşılaştırılır ne gösterilir ne gönderilir. Panelde bekleyen satırın L'si 0 ise "L ana şubenin fiyatı" yazar.
- **Kasanın "uzaktan yönetim kapalı" ayarı fiyatı kapatmaz:** o ayar kasaya giden komutlar içindir; fiyat kasaya değil
  Asil yönetim paneline yazılır ve panelin kendi yetkisiyle (etkin yönetici) denetlenir. Panelde fiyatı değiştirebilen
  kişi Uzaktan'dan da değiştirebilir.
- **Yetki:** sahip ve yönetici; "yalnız görür" ve e-postasız (parolalı) oturum yazamaz (panelde kim olduğu bilinmez).
  Panel kişinin e-postasının panelde **etkin yönetici** olduğunu her istekte yeniden denetler (403 `not_admin`). Kasa
  ürününün yerel düzenlemesi bugünkü gibi yalnız sahip.
- **Şube:** seçili kasanın son özetindeki `menu.sube` (kasa 0.17.0 ve sonrası gönderir); eski kasa göndermiyorsa ekranın
  açılış verisinden gönderdiği `integrations.panel.sube`; ikisi gelip tutmazsa 409 `sube_uyusmuyor`, hiçbiri yoksa okuma
  "Kasanın Asil yönetim panelindeki şubesi bilinmiyor" der. "Tümü"de şube seçilmeli.
- **Uçlar:** `GET kontrol/menu?hedef=&panelSube=` (panelin `oku`'su: kalemler, şu anki fiyat, bekleyen satırlar, `surum`;
  panel kapalıysa 200 `{ ok: false, neden, kod }`: anahtar ya da adres yok, panele ulaşılamadı, panel eski, anahtar
  tutmuyor) ve `POST kontrol/menu` (`FiyatIstegi`: `requestId`, `item`, `set`, `effectiveFrom` null = Hemen, `surum`,
  `tabanOnay`). Panelin Türkçe hata iletisi olduğu gibi gelir; yalnız `item`, `subeler` ve `kismi` ekleri geçer.
- **Geçmiş:** başarılı yazım Geçmiş'e "Fiyat: Marina · Tea: hemen 50 ₺ / 75 ₺ → 75 ₺ / 100 ₺" satırı (`tur:
  'fiyat.panel'`, kim e-posta) olarak düşer; kasaya komut değildir, kuyruğa girmez. İstek başına bir satır (kimliği
  `requestId`'den türer; `lafpos:kontrol:fiyat-gecmis:<requestId>` NX, 2 gün): zaman aşımından sonraki "tekrar dene" panelin
  saklı yanıtını alır, ikinci satır yazılmaz. Ana şubede M yazılıp L yazılamadıysa (panelin `kismi`'si) "yalnız M yazıldı,
  L yazılamadı" satırı düşer ve pencerede panelin iletisi görünür. Panelde de "Uzaktan'dan" ve kişinin adı
  fiyat geçmişine ve işlem günlüğüne yazılır.
- **Sınır:** e-posta başına saatte 60 yazım (`lafpos:kontrol:fiyat-sayac:<saat>:<e-posta>`, EX 2 saat); panelde ayrıca kaba
  sınır. Okuma Menü sekmesi açıkken dakikada bir ve pencere açılınca (panelin veritabanını uyandırır; sekme gizliyken hiç).
- **Ortam:** Uzaktan'ın Vercel projesinde `ASILPOS_UZAKTAN_PANEL_SECRET` (menü işaretiyle aynı, zaten tanımlı) ve
  isteğe bağlı `ASILPOS_PANEL_URL` (yalnız https; tanımsızsa panelin canlı adresi). Anahtar yanıta, günlüğe ve hata
  iletisine girmez (testle). İşlevin süre sınırı `vercel.json` › `functions` › `api/uzaktan.ts` › `maxDuration: 60`
  (her planda geçerli üst sınır): panel yazımının bekleme süresi 45 sn (`PANEL_YAZ_MS`), işlev ondan önce kesilmez.

### Fiyat: dokunarak, geçişin kanıtı, hızlı komut sorusu (K1, 0.34.0)

Tasarım: panelin deposunda `docs/planlar/uzaktan-fiyat-tasarim.md` §3 ve §5 Adım 2. Ekran `MenuSekmesi.tsx`,
`FiyatPenceresi.tsx`, `YerelFiyatPenceresi.tsx`; yardımcılar `shared/panel-fiyat.ts` ve `src/pages/kontrol/yardimci.ts`.

- **Satıra dokunmak:** Menü › Satışta ve tükendi'de ürünün adına ya da fiyatına dokunmak doğru pencereyi açar. Siteden
  ya da panelden gelen ürün fiyat penceresini (Asil yönetim paneline yazılır), kasada açılmış ürün (kaynağı boş, gizli
  değil) yalnız fiyatlık pencereyi açar: `urun.duzenle` komutu, yalnız `id`, `fiyat`, `fiyatL` (kuruş; Menüyü düzenle'nin
  denetimi, 1 ₺ altı kabul edilmez, iki boylu üründe L boş bırakılmaz), aynı rol kapısı (yalnız sahip). Düzenle düğmesi
  kalır. Düzenleme kapalıysa nedeni listenin üstünde bir kez yazılır ("Fiyat düzenleme kapalı"); geçici sorunda (panele
  ulaşılamadı) "Yeniden dene", bilinen kodda ne yapılacağı (`fiyatKapaliIpucu`). Panel yolu kapalıyken de kasada açılmış
  ürünün fiyatı değişir.
- **Pencere:** özet satırı ("Marina · Latte: 120 ₺ → 135 ₺ (+12,5 %) · Hemen"), açık adisyon notu ("Açık adisyondaki
  ürünler eski fiyatıyla kalır") ve değişimin büyüklüğü (`degisimOrani`): ±25 % sarı uyarı, ±50 % ya da iki katından
  fazlası kırmızı onay ("Fiyat çok değişiyor"), 1 ₺ altı kabul edilmez. İki boyda büyük olan sayılır.
- **Tuzla'nın iki seçeneği (`takipci`; panelin PR-P1'i, sözleşme panelin `docs/ASILPOS.md` › Öteki şubeler):** ilk
  yazım seçimsiz gider. Ana şubenin yazımında panel öteki şubelerin de etkileneceğini söylerse (409 `taban_etkiler` +
  `subeler`) ve panelin `oku` yanıtı yetenek alanını taşıyorsa (`takipci: ["sabitle", "birlikte"]`, `takipciBilinir`)
  pencerede iki seçenek çıkar: "Yalnız Tuzla (Marina bugünkü fiyatında kalsın)" (`sabitle`, varsayılan) ve "Marina'da da
  değişsin" (`birlikte`, yalnız sahip; yöneticide seçilemez). Seçimle yazım yalnız `takipci` taşır. Alan yoksa (PR-P1'den
  önceki panel) bugünkü onay: sahibe "Başka şubede de değişecek / Yine de değiştir", sonra yalnız `tabanOnay: true`;
  yöneticiye neden yazılır, yazım yapılmaz. **`takipci` ile `tabanOnay` asla birlikte gitmez** (panel geri alınırsa
  `takipci` düşer, `tabanOnay` "birlikte" sayılır, Marina sessizce değişirdi): ikisini birden taşıyan istek bulutta 400.
  Bulut `birlikte`yi ve eski `tabanOnay`'ı yalnız sahipten kabul eder (403 `not_allowed`, panele gidilmez); panel de
  yeniden denetler (403 `not_owner` + `subeler`, ekrana aynen). Panel sabitlediği şubeleri `sabitlenen` ile döner (iletisi
  " · Marina bugünkü fiyatında kaldı" ile biter); sabitlemeden sonraki her hata yanıtı da `sabitlenen` taşır, bulut onu
  ekrana geçirir (`sabitlenemedi` ve `not_owner`'da `subeler` de). Hiçbir yol öteki şubenin fiyatını sessizce değiştirmez.
- **Yazımın süresi:** `sabitle` arka arkaya üç site yazımı yapabilir; bulutun panel yazım beklemesi (`PANEL_YAZ_MS`) 45 sn
  (işlevin 60 sn'lik süresinin içinde). Zaman aşımında ileti "fiyat yazılmış olabilir, yeniden deneyin" der; pencere aynı
  gövdeyi aynı `requestId` ile yeniden gönderir, panel ikinci kez yazmaz.
- **Geçişin kanıtı:** Hemen yazılan panel fiyatında satır "Kasaya geçiyor (genelde 1 dk içinde)" der; ekran izleme
  sürerken (en çok 3 dk) kasanın açılış verisini 15 sn'de bir sorar (değişmediyse 304, tek Redis komutu). Kasadaki fiyat
  yazılana gelince "Kasaya geçti hh:mm:ss" (kasanın anı). 2 dk sonra kasa açıkken "Kasa henüz almadı: kasada Menüyü
  yenile'ye basın"; kasa çevrimdışı ya da günü kapalıysa "Kasa kapalı: açılınca uygulanır". Kasada açılmış ürünün
  komutunda aynı satır komutun sonucundan: bekliyor, uygulandı (anıyla), reddedildi (nedeniyle); eski kasada eşik 6 dk.
  Komut günün açılmasını beklemez: bu satır yalnız kasa çevrimdışıyken "açılınca uygulanır" der (gece, gün kapalıyken
  çevrimiçi kasada "Kasaya geçiyor").
- **Tuzla'da öteki şubeler seçimi:** büyük değişimin kırmızı onayı verildiyse panelin 409 `taban_etkiler`inden sonra
  seçimle yeniden gönderilen aynı yazım bir daha sorulmaz (fiyat, geçerlilik ya da paneldeki önceki fiyat değişirse
  sorulur). 409 `taban_etkiler` denemesi saatlik sayaçtan düşülür (panel bir şey yazmadı): yazım bir kez sayılır. Panel
  şube listesi göndermezse seçenek "Öteki şubelerde de değişsin" der.
- **Geçmiş'ten açılan pencere:** panelin okuması gelene dek bekler; şubeyi ve satırın kapısını (yetki, panel kapalı,
  kalemin nedeni) okumayla denetler, kapalıysa pencere yerine nedeni söyler.
- **Geçmiş'ten "Önceki fiyata dön":** başarılı fiyat yazımının Geçmiş satırı artık ayrıntıyı da taşır (`fiyat`: şube,
  ürün, önceki ve yeni fiyat, Hemen mi; yalnız ekleme, eski satırda yok). Düğme Menü sekmesine geçer, pencereyi önceki
  fiyatla açar; gönderim her zamanki yeni bir yazımdır (çakışma denetimi, onaylar aynı). Başka şubenin satırıysa açılmaz.
  Düğme yalnız Hemen yazılan fiyatta: zamanlı yazımda (ör. "Yarın 05:00") o an fiyat zaten öncekidir ve yeni yazım
  bekleyen fiyatı iptal etmez (bekleyen fiyat penceresindeki "İptal et" ile iptal edilir, aşağıda dalga 2).
- **Süre metinleri:** kasa hızlı komut sorusunu biliyorsa (özetinde `hizliKomut: true`) "genelde 1 dk içinde", bilmiyorsa
  "en geç 5 dakikada" / "1–5 dk içinde". Eski bulut alanı düşürür, ekran eski metni yazar.

### Fiyat: Tuzla'nın zamanlı fiyatı, iptal, şubeler yan yana, görsel, toplu % (dalga 2, 0.36.0)

Sahibin isteği (5 Aralık 2026). Panelin karşılığı aynı adlı panel PR'ı (panelin `docs/ASILPOS.md` › "Uzaktan'ın fiyat
ucu": `op: "iptal"`, okumada `iptal: true`, Tuzla'nın zamanlı satırı). Ekran `MenuSekmesi.tsx`, `FiyatPenceresi.tsx`,
`SubelerYanYana.tsx`, `GorselPenceresi.tsx`, `TopluPenceresi.tsx`; yardımcılar `shared/panel-fiyat.ts` (dalga 2 bölümü) ve
`src/pages/kontrol/yardimci.ts`.

- **Tuzla'da zamanlı fiyat:** panel, site Tuzla'nın ileri anlı satırını bildiriyorsa (sitenin `writes.homeBranchPrice`'ı)
  siteden gelen üründe ayrı bir alan gönderir (`anaZamanli: true`); `zamanli` eski kasa için nedenini korur (0.36.0'dan
  önceki Uzaktan Tuzla notlarını göstermez, zamanlı pencereyi açmamalı). Bu kasa `panelKalemiOku`'da `anaZamanli`yi
  `zamanli: true` sayar ve "Yarın 05:00 / Başka an" verir; alan yoksa bugünkü gibi yalnız Hemen (kalemin nedeni yazar). Öteki şubeler seçimi (`takipci`) zamanlı yazımda da aynı: panel izleyen şubeleri o anki
  duruma göre sayar. Yalnız L'nin zamanlı değişiminde satır M'yi de taşır, pencere söyler (`tuzlaMNotu`). Hemen yazılırken
  anı gelmemiş bir fiyat bekliyorsa "anı gelince bu fiyatın yerine geçer; istemiyorsanız önce onu iptal edin"
  (`bekleyenYerineGecerNotu`).
- **Bekleyen fiyatın iptali:** panelin okuması `iptal: true` diyorsa penceredeki her bekleyen satırda **İptal et**
  (onayla). `POST kontrol/menu` `{ islem: "iptal", requestId, item, effectiveFrom, surum }` (`iptalIstegiDogrula`); bulut
  panelin `op: "iptal"`'ine imzalı gönderir, saatlik sayaca girer, Geçmiş'e "Fiyat iptali: …" satırı istek başına bir kez.
  Tuzla'nın bekleyen satırını izleyen şube varsa iptali yalnız sahip yapar (panel 403 `not_owner` + `subeler`, ekrana
  aynen). Marina'nın kendi bekleyen satırı iptal edilince Marina tabanı izlemeye dönüp Tuzla'nın bekleyen fiyatını alacaksa
  da yalnız sahip (panel denetler). Satır bu arada uygulandıysa ya da silindiyse 409 `stale` (güncel kalemle). Eski panel `op`'u tanımazsa bulut
  `panel_eski` der; eski panelin okumasında alan yoktur, düğme hiç görünmez. Ağ belirsizliğinde aynı istek kimliğiyle
  yeniden denenir.
- **Şubeler yan yana:** birden çok şubede Menü'nün listesinde "Şubeler yan yana". Her şubenin kasasının açılış verisi,
  panelin okuması ve oturumun o kasadaki rolü o kurulumun başlığıyla (`x-laf-dukkan`) okunur; ürünler site ya da panel
  kimliğiyle eşlenir (`subeAnahtari`), kasada açılmış ürün yalnız kendi sütununda (adı aynı olsa da eşlenmez, buradan
  değişmez). Hücreye dokunmak o şubenin fiyat penceresini açar: istek o kurulumun başlığıyla ve `hedef`iyle gider,
  pencere başlığında şube adı yazar. İki kasa panelde aynı şubeyi gösteriyorsa yan yana düzenleme kapanır.
- **Ürün görseli:** satırda **Görsel**. Kasada açılmış üründe `urun.gorsel` komutu: menüdeki laffogato.net görsellerinden
  biri seçilir, adres yapıştırılır ya da görsel kaldırılır (komutun denetimi gönderimden önce ekranda da). Siteden ya da
  panelden gelen üründe pencere görselin nerede değiştiğini söyler; panelden gelende panelin ürün kartını açar. Ekran
  yalnız `https://laffogato.net/` adresli görseli çizer.
- **Toplu % değiştir:** ürünler seçilir (bir seferde en çok 30, `TOPLU_EN_COK`: saatlik 60 yazımın yarısı), pencerede
  yüzde (−90 ile +300 arası, bir ondalık), yuvarlama (tam lira, 5 ₺, kuruşlu) ve geçerlilik. Önizleme her ürünün eski →
  yeni fiyatını ve değişimini tek pencereyle aynı kuralla gösterir (±25 % sarı, ±50 % ya da iki katı kırmızı); yazılamayan
  ürün (yalnız Hemen değişen, panelde karşılığı yok, yuvarlamada değişmeyen) nedeniyle atlanır. Kırmızı değişim varsa
  gönderimden önce kırmızı onay. **Yalnız sahip onaylar:** her panel yazımı `toplu: true` taşır, bulut sahip değilse 403
  `not_allowed` der (panele gitmez; bayrak panele iletilmez). Onaylanan önizleme dondurulur: gönderilen fiyat ve `surum`
  onaylanandır, bu arada panelde değişen ürün 409 `stale` ile yazılmaz; geçerlilik anı ve öteki şubeler seçimi de onayda
  dondurulur (yeniden deneme başka güne yazmaz). Bekleyen fiyat (`topluBekleyen`): Hemen'de satırın altında "anı gelince
  yerine geçer" notu ve onayda sayısı; zamanlı yazımda o andan önce bekleyen satırı olan ürün yazılmaz. Kasada açılmış
  ürün gönderimden hemen önce kasanın açılış verisi ve kuyrukla karşılaştırılır: önizlemeden sonra değiştiyse ya da
  düzenlemesi bekliyorsa yazılmaz (komutun kendisi yalnız sahibin). **Sunucuda da toplu sayılır:** sahip olmayan e-posta
  10 dakikada en çok `FIYAT_SERI_EN_COK` (10) fiyat yazar, bayrak olmasa da (403 `not_allowed`; saatlik sayaca girmez).
  Yalnız başarılı ve yeni yazım sayılır (panel değiştirdi, `requestId` ilk kez); panelin reddi, "değişmedi" ve aynı
  kimliğin saklı yanıtı sayılmaz, sayılmış isteğin yeniden denemesi sınır dolu olsa da geçer.
  Ürünler sırayla, ürün başına sabit istek
  kimliğiyle; panel ürünü panele, kasada açılmış ürün `urun.duzenle` komutuyla. Tuzla'da öteki şubeler seçimi bir kez
  (varsayılan "bugünkü fiyatında kalsın"; "birlikte" yalnız sahip); panel seçimi bilmiyorsa öteki şubeyi etkileyen ürün
  yazılmaz (409 `taban_etkiler`, kendi penceresinden). Saatlik sınıra takılınca durur, kalanlar "yazılmadı" der; sonuçta
  yazılamayanlar yeniden denenir (aynı kimlikle).

#### Hızlı komut sorusu

Komut (kasada açılmış ürünün fiyatı, Tükendi, servis modu) bugüne dek yalnız Merkez nabzıyla gelirdi: 5 dakikada bir,
komuttan sonra 10 dakika dakikada bir. K1'de kasa ayrıca küçük bir soru sorar: `POST /api/merkez/komut-var`
(`server/sync/komut-sinyali.ts`, bulutta `api/_merkez.ts` `komutVar`).

- **Kimlik:** nabızla aynı imza (kurulumun kendi anahtarı, `x-laf-kurulum`), gövde `{"v":1}` (en çok 256 bayt). Bilinmeyen
  kurulum ve tutmayan imza aynı 401 `bad_signature`: hangi kurulumun var olduğu sızmaz. Yanıt yalnız `{ ok, komut, sonra }`.
- **Maliyet:** tek Redis komutu (MGET: kurulum kaydı, `var`, `teslim`, `izleniyor`). `komut` = işaret son teslimden yeni
  (`komutEkle` işarete girişin anını yazar; eski bulutun `'1'`i teslim yoksa "var"). Kasaya gitmiş, sonucu beklenen komut
  "var" sayılmaz.
- **Aralık bulutun `sonra`sı:** komut bekliyorsa ya da bu kurulumun Uzaktan yönetimi son 10 dakikada açıldıysa
  (`lafpos:kontrol:izleniyor:<kurulum>`, ekranın okuması yoksa yazar, EX 600) 20 sn, değilse 60 sn; kasa 15 sn ile 5 dk
  arasına kırpar. Günün açık ya da kapalı olmasına bakılmaz (komut gün kapalıyken de uygulanır); bulut söylemezse 60 sn.
  Kasada uzaktan yönetim kapalıysa (Yönetim › Ağ ve uzaktan erişim; `remoteControl === false`) soru hiç gitmez: bulut o
  kasaya komut kabul etmez. Ayar 60 sn'de bir yeniden okunur, açılınca en geç bir dakikada sorulur.
- **"Var" yanıtı:** kasa hemen bir Merkez nabzı atar (`merkezHemen`; nabız sürüyorsa ya da son nabız 10 sn'den yeniyse
  atmaz: o zaman bir sonraki "var" yeniden dener); komut o nabızla, imzası ve denetimi değişmeden gelir, sonuç bugünkü ek
  nabızla döner. Art arda "var" (işaret temizlenmedi) dakikada en çok bir nabız.
- **Sınırlar:** IP başına dakikada 30 soru (Redis'e gitmeden 429), kurulum başına 10 sn'de bir (imzadan sonra; 429 ve
  `sonra`). Sayaçlar işlevin belleğinde (Vercel örneği başına; kaba sınır). Kasa 429'da en az 60 sn bekler.
- **Geriye uyum:** eski kasa soruyu hiç sormaz, nabzı aynı. Yeni kasa eski bulutta 404 alır: bir saat sormaz, sonra bir
  kez yeniden dener (günlüğe bir kez, anahtarsız). Başka hata (ağ, 401, 5xx) üstel bekler: 30 sn, 1, 2, 4… en çok 15 dk.
  Kasanın günlüğüne anahtar, imza ve yanıt gövdesi yazılmaz. Zaman aşımı nabızla aynı (8 sn); bu sorunun zaman aşımı ya
  da ağ hatası kasanın internet durumunu "yok"a çevirmez (en sık giden istek: yanlış "İnternet yok" şeridi çıkmasın;
  durumu nabız, site ve öbür istekler yazar), yanıt gelirse "var" yazar. Tik hiçbir yolda atmaz (kimlik ya da ayar
  okunamazsa hata beklemesi): kasanın süreci bu yüzden düşmez.
- **Bozuk kuyruk kaydı:** nabız kuyruğu boş görünce işareti siler; kuyrukta kayıt kaldıysa işareti yalnız teslim
  edilebilir komut varsa geri koyar. Okunamayan (bozuk ya da eski biçim) kayıt işareti tutmaz: soru "yok" der, kasa
  boşuna nabız atmaz. Kayıt silinmez.
- **Beklenen gecikme (kasa çevrimiçi, gün açık ya da kapalı):** sahip Uzaktan yönetimi açıkken soru 20 sn'de bir: komutun
  kasaya varışı ortalama ~10 sn, en kötü ~25 sn (20 sn + soru + nabız). Uzaktan'ı yeni açan sahibin ilk komutu kasanın
  60 sn'lik sorusuna denk gelebilir: **en kötü ~75 sn** (60 sn + soru ≤ 8 sn + nabız). Tek soru kaybolursa (zaman aşımı,
  30 sn hata beklemesi) en kötü ~2 dk; 5 dakikalık nabız her zaman yedektir. Ekran "genelde 1 dk içinde" yazar, 2 dk'yı
  aşınca "Kasa henüz almadı". Sonucun ekrana dönüşü ekranın 15 sn'lik yoklamasıyla. Eski kasa: 1–5 dk.
- **Bütçe:** soru başına bir Redis komutu (MGET) ve bir işlev çağrısı. Kasa başına boşta 60 sn'de bir: **günde ~1.440**
  (ayda ~43 bin); Uzaktan yönetimin açık olduğu her saat +120 (20 sn'de bir: saatte 180). Örnek: Tuzla ve Marina, sahip
  günde bir saat Uzaktan'da: günde ~3.100, ayda ~93 bin Redis komutu ve aynı sayıda işlev çağrısı. Önceki sürümün gün
  açıkken 30 sn'lik üst sınırı kasa başına ~2.400/gün ederdi (iki kasa ~4.800); koşulsuz 20 sn ~4.320/gün. Uzaktan yönetimi
  kapalı kasa hiç sormaz. Komutun kendisi ve nabız aynı. Neden ayrı soru: bulut özetinin itmesi (`/api/uzaktan/push`) yalnız kasada olay olunca 15 sn'de bir, sakin
  dükkânda 5 dakikada bir gider; site sinyali laffogato'nundur (kural 6 bütçesi) ve kuyruğu bilmez.

## Kasa Asistanı (KEL-1, 0.22.0)

Uzaktan yönetim › Erişim'in en altında **Asistan** kartı (yalnız sahip): aç/kapat, deneme modu, kişi başı günlük görüşme
sınırı ve ortamın var/yok durumu. Asistan ElevenLabs anahtarları Vercel'e girilmeden kapalıdır ve Uzaktan'ın hiçbir
yanıtını değiştirmez. Uçlar (`asistan-ses/*`), ortam değişkenleri, güvenlik akışı ve Redis anahtarları `docs/ASISTAN-SES.md`'de.
Ortam tamken sekmelerin altında yazılı sohbet kartı da görünür (KEL-2, 0.32.0: sayfa açma, Tükendi ve servis modu
taslakları; aynı belgede "Yazılı sohbet ve taslaklar"); anahtarsız Uzaktan'da kart yoktur.

## Hesabım ve iki adımlı giriş (0.57.0)

Sekmelerin sonunda **Hesabım** (her rol; yalnız üye girişinde, parolalı girişte hesap yok): kişinin kendi **iki adımlı
girişi**. İsteğe bağlı, varsayılan kapalı: **İki adımı aç** parolayı sorar, sonra karekodu (ve elle girilecek anahtarı)
gösterir; telefonun doğrulama uygulamasının ilk koduyla açılır. **İki adımı kapat** parola ve güncel kodla. Açıkken
girişte parolanın ardından 6 haneli kod sorulur. **Erişim**'de (yalnız sahip) iki adımı açık kişinin satırında "İki
adım" rozeti ve **İki adımı sıfırla** (telefonunu kaybeden kişi için; sahip kendisininkini buradan değil Hesabım'dan
kapatır); son sıfırlama satırda yazar. Sahibin kendisi telefonunu kaybederse Vercel'de tek seferlik
`ASILPOS_UYE_IKI_ADIM_SIFIRLA`. Bulut uçları, şifreleme, deneme sınırı ve kurtarma `docs/07-UZAKTAN-ERISIM.md` §4
"İki adımlı giriş"te; sıfırlama ucu `POST /api/kontrol/uye-iki-adim` (`{ eposta }`, yalnız sahip; kendisi 409 `kendisi`,
kapalıysa 409 `iki_adim_kapali`; oturum düşmez).

## Güvenlik

- Yalnız gerçek oturum (üye ya da parolalı giriş); `izleyici` ve parolasız görünüm 403, demo 403 `remote_readonly`.
- Patron hesabına dokunan personel komutları ve rol yetkileri yalnız `sahip`.
- Komut bulutta HMAC'le imzalanır; imza metninde kurulum kimliği ve üyenin rolü de var. Redis'e yazabilen biri
  (ASILPOS_CLOUD_SECRET'ı bilmeden) kasaya komut sokamaz, bir şubenin komutunu başka şubeye taşıyamaz, rolü
  değiştiremez. Kasa kimliği ve alt sınır tekrar oynatmayı, süre ve saat payı eski/gelecek komutu engeller.
- Rol kapısı iki yerde: bulut kasanın son özetiyle, kasa uygulama anında kendi kaydıyla (özet eski olabilir: kuyrukta
  bekleyen rol değişikliği, kasada yeni patron).
- PIN tarayıcıda kasanın açık anahtarıyla şifrelenir (RSA-OAEP 2048, SHA-256; Web Crypto). Kasa açık anahtarı kurulum
  kimliğine bağlı olarak ASILPOS_CLOUD_SECRET ile imzalar (`anahtarImza`); bulut anahtarı panele yalnız imza tutarsa
  verir. Bulut yalnız şifreli metni görür ve saklar; kasa uygulayınca komut kuyruktan silinir. Açık PIN hiçbir günlüğe,
  özete, geçmişe, denetim kaydına, hata iletisine girmez (testle). Özel anahtar yalnız kasanın veritabanında.
- Güvencenin sınırı: Redis'e yazabilen ama ortak anahtarı bilmeyen saldırgana karşıdır. Vercel ortamını (ortak anahtar)
  ele geçiren her şeyi yapabilir; anahtar kasada ve Vercel'de saklı tutulur.
- Şube anahtarı (27 Kasım 2026, `docs/07-UZAKTAN-ERISIM.md` §6): bulut kasanın şube anahtarını kabul ettiyse kasa
  özetinde şubesini söyler (`sube`); bulut o kasanın komutlarını ve açık anahtar imzasını `ASILPOS_CLOUD_SECRET_<ŞUBE>`
  ile işler (yoksa ortak anahtar). Kasa o sırada ortak anahtarla imzalı komutu reddeder: ortak anahtarı bilen ve
  Redis'e yazabilen biri şube anahtarlı kasaya komut sokamaz. Uzaktan yönetim şube anahtarına yalnız bulutun kabulüyle
  geçer (`server/lib/kafe-anahtari.ts` `kontrolAnahtari`; kabul kasada kalıcı, retle silinir): bulut tanımıyorken
  kasanın 10 dakikada bir yaptığı yeniden deneme özeti ve komut imzasını değiştirmez, iki taraf aynı anahtarda kalır.
  Anahtarın başladığı ya da kaldırıldığı anda kuyrukta bekleyen bir komut reddedilebilir; panelden yeniden gönderilir.
- Anahtar değişimi (27 Kasım 2026, `docs/07-UZAKTAN-ERISIM.md` §7): Vercel'de önceki değer (`…_ONCEKI`) tanımlıyken
  bulut komutu kasanın kullandığı anahtarla imzalar: kasanın son özetindeki açık anahtar imzası önceki değerle tutuyorsa
  önceki değerle, yoksa şimdiki değerle (`api/_kontrol.ts` `kasaninAnahtari`). Kasa gün sonunda yeni değere geçince
  özetinin imzası, dolayısıyla parmak izi değişir, özet bir sonraki nabızla gider ve bulut yeni değere döner. Geçiş
  anında kuyrukta kalmış komut reddedilebilir; panelden yeniden gönderilir. Bilinmeyen anahtarla imzalı açık anahtar
  yine verilmez.
- Kuyruk dükkân başına en çok `KUYRUK_EN_COK` (son 10 yer sahibe ayrılır), saatte üye başına `SAATLIK_EN_COK` komut:
  bir yönetici sınırı doldurup sahibin acil işlemini (hesabı kapat) bekletemez.

## Redis (Upstash) ve bütçe

| Anahtar | İçerik |
|---|---|
| `lafpos:kontrol:komut:<kurulum>` | HASH: komut kimliği → `KomutKaydi` JSON |
| `lafpos:kontrol:var:<kurulum>` | Kuyrukta komut var işareti (nabzın tek MGET'ine girer); değeri kuyruğa son girişin anı (K1; eski bulut `'1'` yazardı). Kuyruk boş görülünce silinir ve kuyruk yeniden sayılır: arada komut girdiyse geri konur |
| `lafpos:kontrol:izleniyor:<kurulum>` | Uzaktan yönetim son 10 dakikada açıldı (K1; EX 600, yalnız yoksa yazılır): hızlı komut sorusu 20 sn'ye iner |
| `lafpos:kontrol:teslim:<kurulum>` | Kasaya teslim anı: nabız kuyruğu okumadan önce yazar (şimdi + 2 sn); bu andan eski komut iptal edilmez (409 `delivered`). İptal silmeden sonra yeniden bakar, arada teslim edildiyse komutu geri koyar |
| `lafpos:kontrol:durum:<kurulum>` | Kasanın son `KontrolDurumu` |
| `lafpos:kontrol:ozet:<kurulum>` | O özetin parmak izi (nabzın tek MGET'ine girer) |
| `lafpos:kontrol:gecmis:<kurulum>` | LIST: bitmiş işlemler (`KontrolGecmisi`, en çok `GECMIS_EN_COK`) |
| `lafpos:kontrol:uye-gecmis` | LIST: panel erişiminin geçmişi (`KontrolGecmisi`, `tur: "uye.islem"`, isteğe bağlı `subeler`; en çok `GECMIS_EN_COK`); kasaya bağlı değil, e-posta taşır, yalnız sahip okur (`GET kontrol/uye-gecmis`) |
| `lafpos:kontrol:sayac:<kurulum>:<saat>:<üye>` | Üye başına saatlik sınır sayacı (EX 2 saat) |
| `lafpos:kontrol:fiyat-sayac:<saat>:<e-posta>` | Panele fiyat yazımının saatlik sayacı (K5; EX 2 saat) |
| `lafpos:kontrol:fiyat-gecmis:<requestId>` | Fiyat isteğinin Geçmiş satırı yazıldı işareti (K5; NX, EX 2 gün) |
| `lafpos:uye:<e-posta>` | Üye kaydı `{ h, at, rol?, t?, ts?, dil?, subeler? }` (rol yalnız panelden davet edilende ya da sahiplikten çıkınca kalacağı yazılanda; `t` iki adımlı girişin sırrı, şifreli; `ts` son sıfırlama: an ve kim; `dil` hesabın ekran dili; `subeler` göreceği şubeler, yoksa hepsi) |
| `lafpos:totp:<e-posta>` | İki adımlı girişte son kullanılan adım (EX 90 sn): aynı kod ikinci kez geçmez |
| `lafpos:totp-bekleyen:<e-posta>` | Hesabım'da açılmakta olan sır, şifreli (EX 10 dakika) |
| `lafpos:totp-deneme:<e-posta>` | İki adımlı girişte üyenin yanlış kod sayacı (15 dakikada 5; EX 15 dakika, yalnız kendi doğru koduyla silinir) |
| `lafpos:uye-davet:<e-posta>` | Davet `{ kod (özet), rol, at, kim, dil?, subeler? }`, EX 7 gün |
| `lafpos:uyeler` | SET: panelden davet edilen e-postalar |

Hızlı komut sorusu (K1) soru başına tek MGET; Uzaktan yönetimin açılışı işaret yoksa bir SET ekler (10 dakikada en çok bir).
Nabız Redis komut sayısını artırmaz: kurulum, durum, `var`, `ozet` ve `teslim` anahtarları tek MGET'te okunur; kuyruk
yalnız `var` işaretliyse okunur (teslim anı yazılır, HVALS). Sonuç ve özet yazımı yalnız değişince. Hızlı nabız
(10 dakika boyunca her dakika) yalnız komut gelince; kasanın saati geri alınırsa nabız durmaz. Panel bekleyen işlem varken ve
kasa çevrimiçiyken 15 sn'de bir, yoksa 60 sn'de bir sorar. Üye rolü oturum denetiminin zaten okuduğu üye kaydından gelir
(ek okuma yok). Panel erişiminin geçmişi yoklanmaz: sahibin işlemi başına LPUSH + LTRIM, sahip Geçmiş'i açınca bir LRANGE.

## Testler

`tests/kontrol-sozlesme.test.ts` (doğrulama, imza metni, parmak izi, üye yetkisi; api/uzaktan.ts'in eriştiği dosyalar
Vercel gibi dosya dosya ESM'e derlenip Node'la yüklenir: uzantısız göreli yol bütün /api/* uçlarını düşürürdü),
`tests/kontrol-bulut.test.ts` (rol kapısı, kuyruk, üye başına sınır ve sahibin payı, nabızla teslim ve sonuç, işaret ve
iptal yarışları, son niyet: teslim edilmemiş Tükendi'nin iptali ve kasa almışsa 409 ile ters isteğin sırayla gitmesi, anahtarın imzası, PIN sızmaz, davet ve üye kaldırma, çevrimdışı kasaya gün sonu yok, "Gün sonu al ve
güncelle" Merkez'in "Şimdi güncelle"siyle aynı kayıt), `tests/kontrol-kasa.test.ts` (imza, başka şube ve rol değişimi,
tekrar ve alt sınır, süre, eski ya da günü değişmiş gün sonu, uzaktan gün sonunun denetim kaydı, bağlı güncelleme yalnız
gün sonu uygulanınca, siteden gelen ürünün görseli, kapalı anahtar, yöneticinin kasadaki rol kapısı ve PIN sınırı, PIN
çözülür ve yeni PIN'le giriş, son patron korunur, sonuç ve kasanın özeti, saat geri alınınca nabız, eski bulut),
`tests/kontrol-arayuz.test.ts` (rol kapısı, kasa bağlı değil, gün sonu düğmesi ve duyurusu, güncelleme isteği gider,
yoklama, son giriş, menü erişimi, davetlinin ilk girişi, kasa ürünü listesi, formu ve bekleyen satırı),
`tests/kontrol-kasa-urun.test.ts` (kasa ürünü düzenle ve kaldır: siteden gelen ürüne ret, denetim kaydı eski → yeni ve
yazımla aynı işlemde, açık adisyon eski fiyatla, kaldırılan ürün silinmez, satış ekranından çıkar, raporda kalır ve geri
gelir, eski kasa bilinmeyen işlemi reddeder), `tests/uzaktan-k1.test.ts` (K1: değişimin büyüklüğü, özet satırı, geçişin
satır durumu, kasada açılmış ürünün fiyat komutu, süre metinleri, hızlı sorunun yanıtı), `tests/komut-sinyali.test.ts`
(hızlı komut sorusu: imza ve sızıntı, tek okuma, hız sınırı, "var"da nabız, eski bulutta bir saat bekleme, üstel hata
beklemesi, eski kasa uyumu, `hizliKomut`), `tests/uzaktan-panel-fiyat.test.ts` (K5 ve K1: `takipci`, sahip kapısı,
`sabitlenen`, Geçmiş'in fiyat ayrıntısı; dalga 2: iptalin doğrulaması, bulutu ve hataları, toplu yazımın sahip kapısı,
toplu yeni fiyat ve önizleme satırı, Tuzla notları, `anaZamanli`, bekleyen fiyatın toplu kuralı, sahip olmayanın art arda
yazım sınırı), `tests/uzaktan-iki-adim.test.ts` ve `tests/uzaktan-iki-adim-arayuz.test.ts` (iki adımlı giriş: bulut,
Hesabım, Erişim'de sıfırlama), `tests/uzaktan-dalga2-arayuz.test.ts` (dalga 2: şubeler yan yana
eşleşmesi, görsel adresi ve seçenekleri). Pencereler Uzaktan e2e taramasında (`e2e/uzaktan.mjs` `REMOTE_STATES`: büyük
değişimin onayı, Tuzla'nın seçimi, "Kasaya geçti", kapalı bant ve kasada açılmış ürünün penceresi; iki adımı açma ve
kapatma, Erişim'de sıfırlama).
