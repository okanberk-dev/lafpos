# KP-14: büyük katalog ölçümü

Mağaza kasası (Kenya, ev ve yaşam) 3.500 ürünle açılacak, ileride 10.000'e çıkabilir. Bu belge kasanın o büyüklükte
nasıl davrandığını önce ve sonra ölçer, hedefleri koyar ve hedeflerin hangi denetimle tutulduğunu yazar
(`docs/09-KENYA-PERAKENDE.md` KP-14, risk "Katalog büyüklüğü").

## Yöntem

```bash
npm run build
npm run olcum:katalog -- --n 3500,10000 --etiket sonra    # node --import tsx scripts/olcum/buyuk-katalog.mjs
```

- **Katalog** (`scripts/olcum/katalog.ts`): her koşu kendi geçici veri klasöründe ve boş portta, Kenya mağaza profiliyle
  (`isTuru: perakende`, KES, barkod, mobil para, stok) kurulur. Kafenin hizmet dışı ürünleri silinir; yerine belirlenimci
  (aynı tohumla aynı) ürünler yazılır: 40 tür ve kategori, renk, ebat, malzeme, EAN-13 barkod (616 önekli), stok kodu, grup
  kodu, 2–3 nitelik. Ürün başına JSON boyutu gerçek bir mağaza ürününe yakın (~680 bayt).
- **Sunucu**: derlenmiş üretim sunucusu (`e2e/lib.mjs` `startServer`), istekler yerel ağ arayüzünden (sıkıştırmasız; kasa
  penceresi kasa bilgisayarındadır). Boyutun gzip hâli ayrıca hesaplanır (Wi-Fi'deki tablet ve telefon için).
- **Tarayıcı**: sistemdeki Chrome, kasa penceresi gibi kalıcı profille (`--user-data-dir`, disk önbelleği), kasa ekranı
  (`kucuk-pc`) ve 320 px telefon (`kucuk-telefon`), her biri 3 koşu, ortanca. Giriş: adresten (`/adisyon/<id>`) satış
  ekranında ilk ürün kartının görünmesine kadar. Bellek: çöp toplandıktan sonra JS yığını. Yeniden açılış: sayfa yeniden
  yüklenince inen API baytı ve teldeki durum kodu.
- **Arama**: istemcinin bugünkü araması (`shared/urun-arama.ts` `searchProducts`, aynı işlev Node'da) 300 sorgu; sunucu
  araması 1.000 istek. Sorgular karışık: ad sözcüğü, iki sözcük, renk, stok kodu başı, grup kodu, barkod.
- **Okutmadan satıra**: 50 satışta 20'şer satır, 1.000 okutma: barkodun ürüne çözülmesi (önce istemcinin aramasıyla, sonra
  barkod ucuyla) + var olan kalem ekleme ucu (`POST /api/orders/:id/items`).
- **Önce**: sabit testin commit'i (`db2135b`, KP-14'ten önceki kod), aynı betikle. **Sonra**: bu dal.
- **Makine**: Intel Xeon 2,10 GHz, 4 çekirdek, 17 GB, Linux, Node v24.22.3, Chrome. Aynı makinede başka işler (e2e) de
  koşuyordu: süreler gürültülüdür, oranlar ve baytlar değildir. Ham sonuçlar `e2e/out/olcum-kp14-once.json` ve
  `-sonra.json` (depoya girmez).

## Sonuçlar (11 Aralık 2026)

Süreler ms, p50 / p95; boyutlar KB.

| Ölçü | 3.500 önce | 3.500 sonra | 10.000 önce | 10.000 sonra |
| --- | --- | --- | --- | --- |
| Açılış verisi (kasa), ham / gzip | 2.340 / 133 | 16 / 3,6 | 6.657 / 372 | 16 / 3,5 |
| Açılış verisi sunucu süresi | 89 / 126 | 5,5 / 83 ¹ | 239 / 299 | 5,2 / 171 ¹ |
| Ürün listesi (ayrı uç), ham / gzip | — | 2.324 / 129 | — | 6.641 / 369 |
| Ürün listesi 200 / 304 süresi (p50) | — | 23,5 / 2,3 | — | 57,5 / 2,9 |
| Ürün başına bayt (ham / gzip) | 679 / 37,8 | 679 / 37,7 | 680 / 37,7 | 680 / 37,7 |
| İlk açılışta inen (gzip) | 133 | 133 | 372 | 372 |
| Yeniden açılışta inen API (tarayıcı, ham) | 2.340 | 16,7 (liste 304) | 6.658 | 16,7 (liste 304) |
| Menü olayında yeniden inen (gzip) ² | 133 | 3,6 | 372 | 3,5 |
| Satış ekranına giriş, kasa ekranı / telefon | 1.012 / 1.107 | 996 / 1.000 | 1.125 / 1.031 | 1.018 / 990 |
| Yeniden yükleme, kasa ekranı | 987 | 965 | 1.057 | 957 |
| JS belleği (MB) | 9,1 | 9,1 | 16,3 | 16,1 |
| Aramaya yazınca çizim (tarayıcı, kasa ekranı) | 104 | 86 | 224 | 150 |
| İstemci araması (Node) | 51 / 74 | 40 / 53 | 138 / 198 | 129 / 183 |
| Barkod ucu | — | 2,2 / 3,9 | — | 2,0 / 3,1 |
| Sunucu araması | — | 2,6 / 4,1 | — | 3,5 / 5,4 |
| Okutmadan satıra: çözüm | 65 / 85 ³ | 2,0 / 6,8 | 185 / 235 ³ | 2,0 / 6,9 |
| Okutmadan satıra: toplam (çözüm + kalem ekleme) | 76 / 98 | 7,6 / 13 | 195 / 249 | 7,5 / 13 |

1. p95 ürün tablosu değiştikten sonraki ilk istektir: sunucu listeyi (ve işaretini) bir kez kurar, sonraki istekler
   bellekten. 20 istekten biri.
2. Önce: her `menu` olayında (fiyat, tükendi, yeni ürün) istemci açılış verisini, dolayısıyla bütün listeyi yeniden çeker.
   Sonra: açılış verisi küçük; liste yalnız işaret değiştiyse (ürünlerde bir şey değiştiyse) iner, değişmediyse hiç
   istenmez. Ürün değiştiğinde liste yine bütünüyle iner (aşağıda "Kalanlar").
3. Önce okutma istemcinin aramasıyla çözülüyordu (bütün listeyi tarar); süre tarayıcıda, kasa bilgisayarının işlemcisinde.

**Okuma:** asıl kazanç okutmada (10.000 üründe çözüm 185 ms'den 2 ms'ye, okutmadan satıra p95 249 ms'den 13 ms'ye), menü
olaylarında ve yeniden açılışta (6,6 MB yerine 17 KB). Satış ekranına giriş (~1 s) değişmedi: yerel ağda listenin inmesi
bu sürenin küçük bir parçası; giriş süresi arayüzün yüklenmesinden gelir ve katalog büyüklüğüyle büyümüyor (3.500 ile
10.000 arasında fark gürültü içinde). İstemci araması 10.000 üründe tuş başına ~130 ms: KP-15'in satış ekranı aramada
sunucu ucunu kullanacak (~4 ms).

## Hedefler (10.000 ürün, bu makine)

| Hedef | Bugün | Nasıl tutulur |
| --- | --- | --- |
| Barkod ucu p95 ≤ 10 ms | 3,1 | Barkod ve stok kodu dizinli birer sorgu (ikisi de her okutmada koşar; GTIN denkleri `IN (…)` ile, en çok dört değer): `tests/buyuk-katalog.test.ts` sorgu planını denetler (`SEARCH products USING INDEX products_barcode_idx (barcode=?)`, `products_sku_idx`, ürünün kendisi birincil anahtarla, seçenek bağları dizinle); tablo taraması olursa test düşer |
| Okutmadan satıra (sunucu: çözüm + kalem ekleme) p95 ≤ 50 ms | 13 | Çözüm yukarıdaki gibi; kalem ekleme katalog büyüklüğüne bakmaz |
| Sunucu araması p95 ≤ 20 ms, en çok 50 sonuç | 5,4 | `limit` 1–50 (51 ve 0 `422`), sorgunun SQL'inde `LIMIT`; arama dizini ürünler değişmedikçe yeniden kurulmaz (test sayacıyla) |
| Mağaza kasasının açılış verisi ürün sayısıyla büyümez (≤ 10 KB gzip) | 3,5 | Test: 300 ürün eklenince açılış verisinin boyutu değişmez |
| Ürün başına ≤ 760 bayt (ham JSON) | 680 | Test: `URUN_BASINA_BAYT` (alan eklenirse görünür biçimde düşer; ölçümle birlikte güncellenir) |
| İlk açılışta ≤ 400 KB gzip (kasiyer, maliyetsiz liste); ürün başına ≤ 39 bayt gzip | 372 (testte ~378) / 37,7 (~38,0) | Test: `tests/buyuk-katalog-yuk.test.ts` ölçümün katalog üreticisiyle 10.000 ürünlü kasa kurar ve açılış verisiyle listenin gzip boyutunu sınırlar (`SINIR`). Ham bayt sınırı bu hedefi tek başına tutmaz: 10.000 × 760 bayt ölçülen sıkıştırmayla ~421 KB eder (inceleme, 11 Ara 2026) |
| Maliyet gören (patron, müdür) ilk açılışta ≤ 450 KB gzip; ürün başına ≤ 45 bayt gzip | ~430 / ~43,3 | Aynı test; maliyet alanı ürün başına ~5 bayt gzip ekler. Bu liste `no-store`: her açılışta iner |
| Yeniden açılışta ve değişmeyen listede kasiyerin listesi inmez (304) | 304 | Test: aynı işaretle `If-None-Match` → 304; ayar olayı işareti değiştirmez (liste bellekte bir kez yeniden kurulur), ürün yazımı değiştirir; mağaza taraması (`e2e/perakende.mjs`) tarayıcıda kasiyerle ilk açılışta bir 200, ürün adı değişince bir 200 daha, yeniden yüklemede 304; patronla yeniden yüklemede 200 ve `no-store` bekler |

Süre hedefleri testle değil sorgu planı, sınır ve baytla tutulur: süre makineye ve yüke bağlıdır, plan ve bayt değildir.
Süreler bu betikle yeniden ölçülür.

**Payın darlığı:** kasiyerin ilk açılışı hedefin ~%7 altında (372 / 400 KB). Ölçüm kataloğunda ürün açıklaması ve görseli
yok; gerçek mağaza kataloğunda bunlar doluysa ürün başına bayt artar ve hedef aşılabilir. Panelden gelen gerçek katalogla
(KP-22) yeniden ölçülür; o zamana dek boyut testi ölçüm kataloğunun biçimini kilitler.

## Önbellek ve maliyet

Liste iki görünümdedir: maliyetsiz (`g-` ETag) ve maliyetli (`m-`, `rapor.maliyet`). Maliyetsiz liste `private, no-cache`
ile tarayıcı önbelleğinde durur ve her açılışta ETag ile sorulur. Maliyetli liste `no-store` ile gider: diske yazılmaz,
kendi işaretiyle sorulsa da hep 200 döner (önceki sürümün önbelleğe yazdığı maliyetli kayıt böylece silinir). Neden: kasa
penceresi kalıcı profille açılır; maliyetli liste önbellekte kalsaydı patron çıktıktan sonra oturumsuz biri
`fetch('/api/urunler', { cache: 'only-if-cached' })` ile sunucuya gitmeden maliyeti okurdu (inceleme, 11 Ara 2026). KP-14'ten
önce maliyet yalnız `no-store` açılış verisindeydi. Test: `tests/buyuk-katalog.test.ts` "maliyetli liste tarayıcı önbelleğine
yazılmaz".

## Okutma kuralları

- Okunan metin barkod (`barkodYaz`) ve stok kodu (`urunKoduYaz`) olarak, ikisi de HER okutmada aranır. Bir ürünün barkodu
  başka bir ürünün stok koduyla aynıysa iki ürün eşleşir ve 409 `barcode_ambiguous` döner (raf etiketi okutulunca yanlış ürün
  satılmaz). Mağazada yazma anında da çapraz tekillik vardır: barkod başka ürünün stok kodu, stok kodu başka ürünün barkodu
  olamaz (`barcode_taken`, `sku_taken`).
- GTIN denkleri (`barkodDenkleri`, shared/urun-alanlari.ts): yalnız rakamdan oluşan 8, 12, 13 ve 14 haneli kod soldan sıfırla
  GTIN-14'e tamamlanınca aynıysa aynı koddur. EAN-13 olarak gönderilen UPC-A (`0036000291452` ↔ `036000291452`) bulunur ve
  aynı GTIN iki ürüne yazılamaz. Sorgu en çok dört değerli `IN (…)`, dizinden.
- Kafe döneminin barkodları (boşluklu, küçük harfli; kafe barkodu olduğu gibi saklar) profil mağazaya geçerken ve mağaza
  kasası açılırken bir kez `barkodYaz` biçimine çevrilir (`magazaBarkodlariniYaz`; denetim kaydına yazılır, çevrimden sonra
  iki ürün aynı barkodu taşıyorsa uyarı yazılır). Böylece okutmanın eşit sorgusu yinelenmeyi görür ve 409 verir; çevrilmemiş
  kayıt yüzünden yeni ürün tek sanılmaz. Kafe kasasında hiçbir şey yazılmaz.

## Yetki

Üç uç açılış verisi gibi yalnız oturumla ve mağaza kapısıyla korunur, `requirePermission` çağırmaz (AGENTS.md kural 3'ün
lafzından bilinçli sapma): satış ekranını kullanan her rol (bar ve mutfak ekranının rolü dahil) açılış verisinden bugün de
aynı listeyi okur; uçlar fazladan veri vermez, maliyet yalnız `rapor.maliyet` ile. `siparis.al` gibi bir izin bar ve mutfak
rollerinin ürün listesini keserdi.

## KP-15a: satış ekranında okutmadan satıra (11 Aralık 2026)

KP-15a mağaza kasasının satış ekranını yazdı (okuyucu katmanı, barkod ucu, sunucuda arama). Aynı betik tarayıcı bölümünde artık
bu ekranı ölçer (`npm run olcum:katalog -- --n 3500,10000 --etiket kp15a`; ham sonuç `e2e/out/olcum-kp14-kp15a.json`):

- **Okutmadan satıra (tarayıcı):** okuyucu benzetimi (5 ms aralıklı tuşlar ve Enter, Playwright), Enter'ın anından (sayfanın
  ilk dinleyicisi, okuyucu katmanından önce) satırların adet toplamının beklenene ulaştığı değişikliğin çizildiği kareye
  (`requestAnimationFrame`). Yol: okuyucu katmanı → sıra → barkod ucu → aynı ürünün satırı varsa adet ucu, yoksa kalem ekleme
  ucu → sipariş önbelleği → çizim. Kasa ekranında ve 320 px telefonda 40'ar okutma (iki satış, katalogdan seyrek seçilmiş 40
  barkod; her dördüncü okutma önceki ürünün yinelenmesi, adet artışı).
- **Giriş:** adresten (`/adisyon/<id>`) okuyucunun kurulmasına ve arama kutusunun çizilmesine (KP-14'ün ölçüsü ilk ürün
  karosunaydı; mağaza ekranında karo yok, sayılar doğrudan karşılaştırılmaz).
- **Listesiz:** aynı ölçü, `GET /api/urunler` tarayıcıda boş listeyle karşılanarak: ilk açılışta tam liste gerekiyor mu.
- **Arama:** kutuya "beige" yazılınca sunucunun sonucunun listede çizilmesi; ekran son tuştan 150 ms sonra sorar.

| Ölçü (ms, p50 / p95; tarayıcıda ortanca) | 3.500 | 10.000 | Hedef |
| --- | --- | --- | --- |
| Okutmadan satıra, kasa ekranı (`kucuk-pc`) | 37 / 55 | 48 / 78 | p95 ≤ 150 |
| Okutmadan satıra, 320 px telefon | 39 / 47 | 35 / 53 | p95 ≤ 150 |
| Okutmadan satıra, listesiz kasa ekranı | 39 / 54 | 42 / 54 | — |
| Satış ekranına giriş, kasa ekranı / telefon / listesiz | 601 / 619 / 535 | 740 / 685 / 534 | — |
| Yeniden açılış, kasa ekranı (liste 304) | 557 | 659 | — |
| JS belleği (MB), listeyle / listesiz | 6,8 / 4,7 | 10,6 / 4,7 | — |
| İlk açılışta inen API (ham KB), listeyle / listesiz | 2.341 / 17 | 6.658 / 17 | — |
| Aramada sonucun çizilmesi (150 ms bekleme dahil) | 249 | 240 | — |
| Sunucu araması (uç) | 2,5 / 3,9 | 3,5 / 6,2 | p95 ≤ 20 |
| Okutmadan satıra, sunucu (çözüm + kalem ekleme) | 7,5 / 15 | 7,9 / 14 | p95 ≤ 50 |

**Okuma:** okutmadan satıra katalog büyüklüğüne bakmaz (sunucuda iki dizinli sorgu ve tek yazım; tarayıcıda yalnız siparişin
satırları çizilir) ve hedefin çok altında; süre iki isteğin gidiş dönüşü ve satırın çizimidir. Ürün listesi okutmayı
hızlandırmıyor da yavaşlatmıyor da (listesiz aynı). Arama da katalogla büyümüyor: 150 ms bilinçli bekleme + ~90 ms (istek ve
çizim); KP-14'ün istemci araması 10.000 üründe tuş başına ~130 ms işlemci harcıyordu, sunucu araması 6 ms.

**Karar: ilk açılışta ürün listesi şimdilik yine iner.** Liste satış ekranının okutma ve arama yolunda değil (yukarıda
listesiz satır aynı); ama uygulamanın açılış verisinin parçası (`src/lib/boot.ts` `acilisiTamamla`): Yönetim › Ürünler ve
seçenekler, komut paleti, tükendi penceresi, Raporlar, sayfa yeniden açılınca satırın nitelik ve stok kodu özeti onu okur. Listesiz
açılış 10.000 üründe ~200 ms (yerelde, ilk açılış) ve ~6 MB bellek kazandırır; yeniden açılışta liste zaten 304 ile
önbellekten gelir (17 KB). Bu kazanç, listeyi bütün ekranlardan ayırmanın işini bugün karşılamıyor. Wi-Fi'deki telefon ya
da tablette ilk açılıştaki 369 KB gzip ağın hızına bağlı olarak giriş süresine eklenir; gerçek mağaza ağında ölçülür
(KP-22'nin gerçek kataloğuyla), listeyi tembel yükleme o zaman ele alınır.

**Ölçümün sınırı:** benzetimin tuşları CDP ile tek tek gider ve sayfa her birini işleyince sıradakine geçer: gerçek okuyucu
beklemez. Sayfanın ilk etkileşiminde ilk tuş 50 ms'den geç gelebildiği için (algılayıcının kopma sınırı) her satışın ilk
okutmasından önce sayfaya bir kez tıklanır; e2e akışı da öyle yapar. Gerçek okuyucuyla (USB HID, Zebra DataWedge) kasada
denenecek (§9, sayım cihazı sorusu).

## Kalanlar

- **İlk açılışta liste bütünüyle iner** (10.000'de 369 KB gzip, yerelde 6,6 MB). Kasa penceresinin kalıcı profili kasiyerin
  listesini disk önbelleğinde tutar; gizli pencere ya da profilsiz tarayıcı her açılışta indirir. Maliyet gören patron ve
  müdürün listesi önbelleğe yazılmaz, her açılışta iner (~430 KB gzip). Ürünlerden biri değişince liste yine
  bütünüyle iner (fark yüklemesi yok); olay sıklığı fiyat ve tükendi değişikliğiyle sınırlı.
- **İlk açılışta liste yine iner** (yukarıda, "KP-15a" kararı): satış ekranı okutmada barkod ucunu, aramada sunucu ucunu
  kullanıyor; liste ötekilerin ve satır özetinin.
- **Metin araması dizinle yapılamaz:** SQLite'ın tam metin dizini (FTS5) elle yazılmış göç ister (AGENTS.md kural 9). Sunucu
  katlanmış ad ve içerik satırlarını bellekte tutar, ürün tablosu değişince ya da menü veya ayar olayından sonra bir kez kurar.
  Değişiklik denetimi tabloyu sayar (`count`, `max(updated_at)`; ~1 ms).
- **AsilPOS Uzaktan'ın anlık görüntüsü** listeyi eskisi gibi içinde taşır (KP-11).
- **Eski kafe barkodları** artık mağazaya geçişte ve açılışta çevrilir ("Okutma kuralları"). Çevrimde çıkan yinelenme
  kendiliğinden düzelmez: okutma o barkodda 409 verir, denetim kaydındaki uyarıyla Yönetim › Ürünler'de düzeltilir.
- Sunucu araması istemcideki kafe sözlüğünü (Türkçe ↔ İngilizce karşılıklar) ve yazım hatası toleransını ("Benzer ürünler")
  KS31'den beri aynı işlevlerle (`shared/urun-arama.ts` `variants`, `karsilikEslesir`, `similarTo`) kullanır; karşılık
  yalnız adın ve kısa adın sözcük başında aranır. İkisi de kesin sonuçlardan (tam kod, adın başı, içerik) sonra, benzer
  olarak eklenir (`similarFrom`), onların sırası değişmez. 10.000 ürünlü katalogda yerelde, sonuçsuz ya da yazım
  hatalı sorguda (bütün dizin taranır) p95 ~6 ms (hedef ≤ 20 ms).
