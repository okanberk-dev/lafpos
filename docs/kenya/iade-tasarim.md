> **Ek (tasarım belgesi).** Bağlayıcı olan `docs/09-KENYA-PERAKENDE.md` §4 KP-17 satırı ve §3.4 özellik kataloğudur
> (`iade`, `magazakredisi`). Bu belge KP-17'nin (a) bölümünün ve (c)'nin kasa tarafının kararlarıdır; (b) değişim ve mağaza
> kredisi ile panelin bloğu kabul edip göstermesi ayrı işlerdir (aşağıda "Kapsam dışı").

# Tasarım: mağaza kasasında günler arası iade (KP-17a)

12 Aralık 2026. Dayandığı kod: `server/services/orders.ts` (`refundItems`, `refundPayment`, `reopenOrder`,
`cancelClosedOrder`; hepsi "Önceki günün siparişi …" diye bugünün iş günüyle sınırlı), `shared/order-calc.ts`
(`calcOrder`'ın `lineNet`'i, `allocate`), `server/services/days.ts` (`computeSummary`, `lafmaliyetZ`),
`server/sync/lafmaliyet.ts` (`buildDayPayload`), `server/services/stok.ts` (KP-16a; `iade` ve `iade_hasarli` türleri),
`server/lib/auth.ts` (`need`, `approverFor`, PIN kilidi), `server/services/islem-kodu.ts` (KP-18), `server/services/deneme.ts`.
Panelin gün sonu şeması (`lafmaliyet` ana dal, `src/lib/asilpos/day.ts` `posDaySchema`): `z.object`, bilinmeyen alan atılır
("Beyaz liste"); şema bloğu reddetmez.

## Kısa sonuç

1. **İade belgesi ayrı kayıttır;** asıl satış ve kalemleri hiç değişmez. Kapanmış günün Z'si, gün yükü ve fişi aynı kalır.
2. **Yalnız önceki iş günlerinin fişi.** Bugünkü kapanmış fiş var olan aynı gün akışıyla (kalem iadesi, ödeme iptali, yeniden
   açma) geri alınır; iki yol aynı Z'yi iki biçimde değiştirmesin. Kafede hiçbir şey değişmez: "önceki gün iade edilemez"
   kuralı ve aynı gün akışları olduğu gibi.
3. **Kapı:** profil `perakende` ve `iade` özelliği açık (`PROFIL_EKLERI.magazaIade`). Kafe kasasında uçlar 403
   `profil_kapali`, ekran menüde yok ve adresle açılmaz, yetkiler rol ekranında görünmez.
4. **Para:** iade tutarı kalemin müşterinin ödediği payıdır (`lineNet`, kalem ve sipariş indirimi dahil, KDV dahil) ve
   `shared/order-calc.ts`'te saf işlevle hesaplanır; kısmi adette yuvarlama farkı son iadede kapanır. İade satış cirosunu
   bozmaz: Z'de ayrı "Önceki gün iadeleri" bloğu; nakit iade beklenen nakdi düşürür.
5. **Gün yükü:** yalnız iadesi olan mağaza gününde ayrı `iadeler` bloğu (yalnız ekleme). Türkiye'nin gövdesi bayt bayt aynı.

## 1. Veri modeli (göç 0036, yalnız ekleme)

| Tablo | Alanlar | Not |
| --- | --- | --- |
| `returns` | `id` (ULID), `no` (şube içinde artan, tekil), `order_id`, `order_day_id`, `day_id` (iadenin yapıldığı BUGÜNÜN iş günü), `created_at`, `user_id`, `approver_id`, `reason` (kod), `note`, `buyer_name`, `buyer_phone`, `total`, `late` (süre dışı), `training`, `request_id` (yinelenen istek ikinci belge yazmaz, tekil) | Fişte `R-000001` (`iadeNo`) |
| `return_items` | `id`, `return_id`, `order_item_id`, `product_id`, `name`, `qty`, `amount`, `kdv_rate`, `tax_code`, `restock` | Oran ve vergi kodu asıl kalemden (satışta dondurulan); ürünün bugünkü oranı okunmaz |
| `return_payments` | `id`, `return_id`, `method_id`, `method_name`, `z_field`, `kind`, `amount`, `reference` | Tür adı, Z alanı ve cinsi iade anında donar |
| `product_no_return` | `product_id`, `set_at`, `set_by` | "İade edilmez (hijyen)": satır varsa ürün hijyen ürünüdür |

- **Hijyen işareti ayrı tablo** (görevin önerdiği ürün sütunu yerine): `products`'a sütun eklemek Türkiye'nin ürün
  satırlarını (kafe kilit testlerinin veritabanı dökümü, açılış verisi) değiştirirdi; KP-18'in `payment_reference_kinds`
  kararıyla aynı gerekçe. Ürün yanıtı ve açılış verisi değişmez: işaret kendi ucuyla okunur ve yazılır (`GET /api/iade/hijyen`,
  `PUT /api/iade/hijyen/:productId`, `menu.yonet`, denetim kaydına), Yönetim › Ürünler çekmecesinde yalnız mağazada anahtar.
- **İade süresi** `sync_state` `iade.ayar`'da (`{ sureGun }`, varsayılan 14, 1–365), ayar tablosunda değil: Yönetim ›
  Ayarlar'ın yanıtı Türkiye'de aynı kalsın. Ekranı Yönetim › Ayarlar'da yalnız mağazada görünen kart (kendi ucuyla).
- **İade no** `sync_state` `iade.no` sayacından: hiç geri gitmez (deneme günü silinse de); "Denemeyi bitir" sıfırlar.
  KP-26 vergi bildirimi her geri almayı bu belgeden geçirecek: belge kendi numarasıyla ayrı kayıttır.

## 2. Akış

Giriş iki yerden, aynı kapıyla (`magazaIade` eki ve `iade.yap`): Kasa › Bugün'ün "İade" düğmesi ve satış ekranının İşlemler
menüsü (15 Aralık 2026, kasa 0.59.0). Satış ekranından gelince satışın kimliği adres durumunda taşınır (`state: { satis }`,
`src/lib/nav.ts` `iadeDonusu`): İade'nin başlığında, iade bitince sonuç kartında "Satışa dön" o satışa döner, rayda Satış
etkin kalır. Açık satış sunucuda durur; geçiş ona hiçbir şey yazmaz. Bugünün fişi iki girişte de Siparişler › kapananlardan.
"Satışa dön" geçmişi geri sarar, satışın ikinci kaydı oluşmaz: Geri satıştan önceki ekrana gider, ödemeden sonra kapanan
satışı açmaz. İade isteği yoldayken ekrandan çıkılırsa sonucu bildirim söyler (yapıldı, yapılmadı, sonucu alınamadı).

1. **Fişi bul** (`POST /api/iade/ara`, `iade.yap`): fiş no (adisyon no), ödeme işlem kodu (KP-18; M-Pesa ya da kart onay
   kodu, normal biçimde aranır), tarih ve tutar aralığı. Yalnız kapanmış, kasada satılmış (`source: pos`, online ödenmemiş,
   platformsuz) ve **bugünün iş gününden önceki** günlerin siparişleri; iade süresinin içindeki günlerle sınırlı. Süre dışı
   arama `sureDisi: true` ve `iade.onay` ister (kendisi ya da yetkili PIN'i). Eğitim kipinde yalnız eğitim günleri
   (`trainingDay` true ya da boş), gerçek kipte yalnız gerçek günler (`false`). En çok 50 sonuç. Fişte barkod ya da QR yok:
   okutma KP-19'un fişiyle gelir.
2. **Satır seç** (`GET /api/iade/siparis/:id`): her kalemin satılan, önceden iade edilen ve iade edilebilir adedi, `lineNet`'i
   ve önceden iade edilen tutarı. İkram, ödenmez, zayi ve iptal edilmiş kalem iade edilmez. Adet tam sayıdır.
3. **Neden ve stok durumu:** neden kodları sabit liste (`shared/iade.ts`): `kusurlu`, `beden` (beden/ebat/renk uymadı),
   `vazgecti`, `yanlis` (yanlış ürün), `diger` (not zorunlu). Satır başına stok durumu: `satilabilir` (stoğa döner) ya da
   `hasarli` (satılamaz; döner sayılmaz). Varsayılan: `kusurlu` → hasarlı, öteki nedenler → satılabilir; kasiyer değiştirir.
4. **Süre ve hijyen:** süre iade gününün iş günü tarihi ile asıl satışın iş günü tarihi arasındaki gün farkıdır
   (`> sureGun` ise süre dışı). Hijyen ürünü yalnız `kusurlu` nedeniyle ve `hasarli` olarak iade edilir (aksi 422
   `iade_hijyen`). Süre dışı iade yalnız `iade.onay` ile, denetim kaydına uyarı önemiyle.
5. **İade yolu:** kasiyer yolları seçer. Her yol asıl fişte o ödeme türüyle ödenenden, önceki iadelerde o türle geri
   verilen düşülmüş kalanı aşamaz (`iadeYoluSiniri`). Yolların toplamı seçilen satırların tutarına kuruşu kuruşuna eşittir.
   Nakit kasadan çıkar (beklenen nakit düşer). Nakit dışı yolda (M-Pesa, kart) geri ödemenin işlem kodu alınır; türün KP-18
   ayarı `zorunlu` ise kodsuz iade reddedilir (400 `reference_required`), biçim KP-18'in kuralıyla denetlenir (400
   `reference_format`). Kod tekilliği
   aranmaz (geri ödeme kodu satış kodu değildir).
6. **Yetkili onayı:** kasiyer `iade.yap` ile başlatır; iade `iade.onay` ister (`need`: kendisinde yoksa yetkili PIN'i, var
   olan PIN penceresi ve kaba deneme kilidi). Yapan ve onaylayan belgeye ve denetim kaydına yazılır.
7. **Alıcı:** ad ve telefon isteğe bağlı (KRA için ad tutulur); denetim kaydına, günlüğe ve gün yüküne yazılmaz.
8. **Bitti:** iade fişi (`IadeFisi`, var olan fiş üreticisi): "İADE / RETURN", iade no, asıl fiş no ve tarihi, satırlar eksi,
   iade yolu ve kodu, KDV dökümü, imza satırı. Yazıcı yoksa ekranda gösterilir.

Yazma tek veritabanı işlemidir (`POST /api/iade`): denetimler (adet, süre, hijyen, yetki, yol sınırları, beklenen toplam)
işlemin içinde yeniden yapılır; kalem başına iade edilen adetlerin toplamı satılanı aşamaz, aynı işlemde okunur
(better-sqlite3 ve sql.js eşzamanlıdır: iki istek araya girmez, ikincisi birincinin yazdığını görür ve 409 `iade_adet`
alır). İşlemden sonra `bus.publish` (`cash`, `orders`; stok hareketi yazıldıysa `stock`). İşlem ortasında hata hiçbir şey yazmaz.

## 3. Para hesabı (`shared/order-calc.ts`)

- `iadeSatirTutari(net, qty, onceAdet, onceTutar, adet, kesir)`: kalemin `lineNet`'i adetlere `allocate` ile bölünür
  (kesir 0'da tam şilin); iade edilen adetler sıradaki payları alır. Kalemin son adetleri iade edilince tutar
  `net − önceki iadelerin tutarı`dır: yuvarlama son iadede kapanır, toplam iade kalemin ödenen payını hiç aşmaz.
- `iadeKdvDokumu(satirlar)`: belge başına oran ve vergi kodu başına (`vergiAnahtari`), `splitKdv` ile; Türkiye'deki gibi
  belge başına yuvarlanır, gün toplamı belgelerin toplamıdır (`vergiDokumuTopla`).
- `iadeYoluSiniri(odemeler, oncekiIadeler)`: tür başına kalan.
- Sunucu tutarı her yazmada yeniden hesaplar; istemcinin gönderdiği `beklenenToplam` yalnız "ekranın gördüğü tutar" denetimidir
  (tutmazsa 409 `iade_degisti`).

## 4. Z, Kasa raporu ve gün yükü

- **Ciro bozulmaz:** asıl günün kalemleri değişmez; bugünün `netSales`, `gross`, ödeme dökümü, KDV dökümü ve `byZField`'ı
  iadeden etkilenmez. Z'de (ve Kasa ekranının X'inde, fişte) ayrı **"Önceki gün iadeleri"** bloğu: belge sayısı, toplam,
  ödeme türüne göre, KDV oran/kod dökümü (`ZSummary.oncekiGunIadeleri`, yalnız iadesi olan günde; eski Z'lerde ve kafede yok).
- **Beklenen nakit** nakit iade kadar düşer (kasa sayımı tutar). `lafmaliyetZ`'nin `cash_in`'i nakit iadeyi geri ekleyerek
  hesaplanır: "satış dışında giren nakit" anlamı korunur. Bloğu bilen panel kendi beklenen nakdinden `iadeler.cash`'i düşer.
  Panel beklenen nakdi kasanın `expectedCash`'inden okumaz, gövdenin alanlarından kendisi kurar (açılış + nakit + giren −
  çıkan); kasanın rakamı yalnız bir bilgi satırında görünür. Nakit iade bu alanların hiçbirinde değildir (aşağıda "Yokken").
- **Kasa raporu metni** (kasadaki "WhatsApp için kopyala"): Z bloğundan sonra ayrı "Önceki gün iadeleri" bloğu (belge
  sayısı ve toplam, yol başına tutar, KDV oran ve kodu başına matrah ve KDV, net ciro = Z toplamı − iade); nakit iade
  Kasa bloğunda "Gün içinde çıkan"ın "Önceki gün nakit iadesi" satırıdır. İadesiz günde ikisi de yok: Türkiye'nin metni aynı.
- **Gün yükü** (`buildDayPayload`): yalnız iadesi olan mağaza gününde, yalnız ekleme blok:

  ```json
  "iadeler": {
    "count": 1, "total": 1180, "cash": 1180,
    "payments": [{ "name": "Cash", "zField": "cash", "kind": "nakit", "channel": null, "count": 1, "amount": 1180 }],
    "vat": [{ "rate": 16, "code": "B", "base": 1017.24, "vat": 162.76 }],
    "docs": [{ "no": "R-000001", "at": "…", "originalDate": "2026-12-10", "originalZNo": 3, "reason": "beden", "late": false,
               "total": 1180, "lines": [{ "name": "…", "qty": 1, "amount": 1180, "restock": true }] }]
  }
  ```

  Tutarlar öteki alanlar gibi şubenin para biriminin ana biriminde ve **pozitiftir** (gövdede eksi tutar yok): blok
  "düşülecek"tir. Kişi ve alıcı gitmez. **Yokken:** panel bloğu tanımıyorsa (bugün `z.object`, bilinmeyen alan atılır)
  gün reddedilmez, ama panelin hesabı nakit iade kadar YANLIŞ olur: Kasa raporu formu beklenen nakdi gövdeden kurar
  (`asilposPrefill`: açılış + `z.cash` + `z.cashIn` − (`z.cashOut` + `z.handedOver`)), nakit iade bunlardan hiçbirinde
  olmadığı için olması gereken nakit iade kadar yüksek çıkar ve sayılan nakit o kadar **eksik** (kasa açığı) görünür;
  kayıtlı raporlu günün gün sonu e-postası farkı rapordan alır, Z dosyası (`lafmaliyet.json`) yolu da aynı. İade Satışlar'da
  da görünmez. Bu yüzden **bu kasa sürümü (0.58.0) panelin `iadeler` PR'ından sonra birleşir** (o PR Asil yönetim panelinin ana dalında): özellik panelin şube
  profilinden gelir ve panel ev ve yaşam perakende şubesinde onu varsayılan açık gönderir (özellik kataloğunda
  `durum: "sirada"` olsa da profile girer); kasada ayrıca kapı yoktur. Kenya günü bugün panelde zaten `currency_not_ready` ile bekler:
  panelin `iadeler` PR'ı KES gününün panelde açılmasının (P9) da ön koşuludur. Gövdeyle düzeltme denendi ve bırakıldı:
  nakit iadeyi `z.cashOut`'a katmak panelde "fişsiz çıkış" uyarısı doğurur (kasadan çıkanlar satırlarında yok), harcama
  satırı olarak göndermek iadeyi Aylık harcamalar'a yazar; `z.cashIn`'den düşmek giren alanını eksiye indirir.
- **Hesap sözleşmesi** §5'e "Önceki gün iadesi" maddeleri (belge iki depoda SHA ile kilitli: kasadaki sabit güncellenir,
  panelin kopyası ve testi aynı PR serisinde).

## 5. Stok (KP-16a defteri)

Yalnız stok özelliği açık mağazada (`stokAcik`). Satır başına: `satilabilir` → `iade` +adet; `hasarli` → `iade` +adet ve
aynı anda `iade_hasarli` −adet (bakiye değişmez; KP-16a'nın hasarlı iade tanımı). `ref` iade belgesinin kimliğidir
(asıl siparişin eşitlemesi bu hareketleri görmez). Defter kuralı KP-16a'yla aynı: asıl siparişte o ürünün `satis` hareketi
yoksa (defterden önce satılmış, hizmet, ürünsüz kalem) hareket yazılmaz; rafa dönüş sayımla düzelir. Yönetim › Stok'un
geçmişinde ref "R-000001" görünür.

## 6. Yetki

Yeni yetkiler `iade.yap` (iadeyi başlatır) ve `iade.onay` (onaylar; süre dışı istisna), "Ödeme ve kasa" grubunda;
varsayılanlar: patron (kilitli, hepsi) ve müdür ikisi, kasiyer `iade.yap`. Rol ekranında yalnız `iade` eki açıkken görünür
(`PROFIL_EK_YETKILERI`); kafede kayıtlı rol setleri düzenlemede korunur. Önceden özelleştirilmiş (kayıtlı) rol setlerine iki
yetki `ADDED_PERMISSIONS` kalıbıyla bir kez eklenir (`iade.yap` ödeme alan ve gün açan role, `iade.onay` ödeme iptal eden ve
kasa rakamını gören role); yalnız `iade` eki açıkken ve ancak o zaman "yapıldı" sayılır (profil uygulanınca yeniden
denenir): kafenin kayıtlı ayarı değişmez, patron sonra kaldırırsa geri gelmez. Ayar ucu `ayar.yonet`, hijyen işareti `menu.yonet`.
Kör kasa: Z ve rapor uçları bloğu kasa rakamlarıyla birlikte gizler (`kasa.rakam` yoksa X ve beklenen nakit gitmez).

## 7. Eğitim

Deneme kipinde iade eğitim kaydıdır (`training`); eğitim günlerinin fişleri yalnız deneme kipinde, gerçek günlerinki yalnız
gerçek kipte bulunur. "Denemeyi bitir" iade tablolarını, hijyen işaretlerini değil, iade sayacını ve iadelerin stok
hareketlerini (stok tablolarıyla birlikte) temizler; deneme günü silinince o günün iadeleri ve o günün siparişlerinin
iadeleri (stok hareketleriyle, bakiye yeniden) silinir. Bir günün fişinden **başka bir günde** iade yazılmışsa o gün
silinmez (GS1 "gün silinmez" nedeniyle; başka günde ödenmiş adisyon kuralının eşi): belge numaralıdır ve nakdi kalan günün
kasasından çıkmıştır, silinseydi o günün beklenen nakdi geri ödenen kadar artardı. "Geçişi tamamla"nın gerçek görünen gün
silmesi de böyle günü ve sonrasını önermez. Silinen iade belgeleri silme sayılarında ve denetim iletisinde yazar (yalnız
varken).

## 8. Kancalar (kapsam dışı, sonraki işler)

- **KP-17b değişim ve mağaza kredisi:** değişim iki kayıttır (bu iade belgesi + yeni satış). İlk adımı 0.101.0'da: biten iadeden
  "Değişim için yeni satış" boş satışı açar, geri verilen tutar ve yol yalnız adres durumunda taşınır (`src/lib/nav.ts`
  `degisimDurumu`); iki kayıt arasında bağ yazılmaz, tutar değişmez. İkinci adımı 0.102.0'da: ikisi tek akışta ve tek işlemde
  (§9). Mağaza kredisi başlamadı: iade yolu listesine
  `magaza_kredisi` türü eklenir (`return_payments.kind`); kredinin defteri müşteri hesabına benzer ayrı tablo olur. Bu iş
  yalnız ekleme ister; `magazakredisi` özelliği kapısı kullanılır.
- **KP-26 vergi bildirimi:** her geri alma iade belgesinden geçer; bildirim belge no'su (`R-…`), asıl satışın fatura no'su,
  neden kodu ve alıcı adıyla gider. Belgenin satırları oran ve vergi kodunu donmuş taşır.
- **Panel (ayrı PR, Asil yönetim paneli deposu):** `posDaySchema`'ya `iadeler` (soft), Kasa raporunda ve Satışlar'da ayrı
  satır, beklenen nakitten `iadeler.cash` (Kasa raporu formu, gün sonu e-postası ve Z dosyası yolunun üçünde), Kasa raporu
  metninin "Önceki gün iadeleri" bloğunun aynası, hesap sözleşmesinin kopyası ve SHA testi. Bu kasa sürümü o PR'dan sonra
  birleşir (§4 "Yokken").
- **AsilPOS Uzaktan:** canlı özette iade toplamı bu işte yok (Türkiye özeti aynı); gerekirse yalnız ekleme alan.

## 9. Tek akışta değişim (KP-17b, 0.102.0, göç 0041)

Değişim, olağan bir iade ile olağan bir satışın **tek veritabanı işleminde** yazılmasıdır. Eski ödemenin mağazada kalan kısmı
iadenin ödeme türleriyle yeni satışa geçer; her tür gerçekte el değiştiren paraya iner. Raporlar, gün sonu ve panel yeni alan
istemez. Müşteri şimdi ürün almıyorsa işlem iadedir; mağaza kredisi ve bakiye yazılmaz. İadeden sonraki "Değişim için yeni
satış" (ilk adım) durur.

**Akış.** Satış ekranı › İşlemler › Değişim → İade ekranı seçim kipinde (`src/lib/nav.ts` `degisimSecimDurumu`; bugünün fişi de
seçilir, para alanı yok) → Yeni ürünü okut → aynı satış, üstte şerit (İade, Yeni, Ödenecek ya da Geri verilecek) → Değişimi
bitir. Seçim sekmenin belleğinde, açık satışın kimliğiyle durur (`src/lib/degisim-taslagi.ts`); sunucuda bitirmeye dek hiçbir
şey yazılmaz. Ekrandan ayrılan kasiyer satışı her yarım satış gibi bulur, şerit onunla gelir; "Yeni satış" seçimi taşımaz.

**Uçlar** (`server/routes/degisim.ts`; hepsi `iade.yap`, yazma ayrıca `odeme.al` ve iadenin yetkili onayı; kafede 403
`profil_kapali`):

| Uç | İş |
| --- | --- |
| `GET /api/exchanges/receipt/:orderId` | Fişin iade edilebilir dökümü; bugünün fişi de açılır |
| `POST /api/exchanges/preview` | Seçilen satırların tutarı ve ödeme yolları; hiçbir şey yazmaz |
| `POST /api/exchanges` | Değişimi yazar (aynı istek yinelenirse ilk sonuç; aynı `requestId` başka ödemeyle gelirse 409 `request_reused`) |
| `GET /api/exchanges/sale/:saleId` | Yazılmış değişimin fişi (yeniden basım) |

**Yazma sırası** (`server/services/degisim.ts`, tek işlem; bir adım olmazsa hepsi geri alınır):

1. İade: önceki günün fişinde `iadeYaz` (iade belgesi), bugünün fişinde `refundItems`. Süre, hijyen, adet, onay ve stok
   kuralları onlarındır, burada yinelenmez.
2. Geçen tutar `min(iade, yeni)`. Kod isteyen türden başlar, nakit en son geçer (`shared/degisim.ts` `degisimPlani`): geri
   verilen para mümkünse nakittir, kart ya da M-Pesa iptali gerekmez.
3. Geçen tutar yeni satışa tür başına, ilk ödemenin işlem koduyla ve `degisim:<no>` notuyla yazılır; "kod kullanılmış"
   denetimi yalnız bu satırlarda aranmaz.
4. Yeni ürün pahalıysa fark olağan ödemeyle ve kendi koduyla alınır; ucuzsa yalnız kalan geri verilir ve iptal kodu yalnız o
   kısım için istenir. Satış kapanır.

Örnek: dün 2.000 M-Pesa, yeni ürün 2.500. İade −2.000, satış 2.500 = 2.000 (geçen) + 500 (yeni kod); bugünün M-Pesa'sı +500.
Yeni ürün 1.500 ise −2.000 + 1.500 = −500, tek iptal 500.

**Saklama.** Tek tablo `exchanges`: no (`X-000001`), asıl satış, iade belgesi (bugünün fişinde boş), yeni satış, geçen, fark,
gün, kasiyer, onaylayan, `request_id` ve basılan fişin donmuş içeriği. "Denemeyi bitir" satışlarla birlikte siler. Kafede
hep boştur.

**Sonrası.** Geçen ödeme tek başına iptal edilmez (409 `exchange_payment`); yeni satışın kendisi olağan satış gibi iptal ya da
iade edilir. Yeni satışın iadesi geçen parayı da o türle geri verir. Farkın ödemesi iptal edilince ya da satış yeniden açılınca
açık kalan satışta "Satışı iptal et" geçen ödemeyi de iptal eder (ödeme iptalinin yetkisiyle); başka ödeme duruyorsa önce o.
Geçen kısım açık hesaptaysa müşterinin sınırı yeniden sorulmaz: iade borcu az önce düşmüştür, borç artmaz. Farkın açık hesaba
yazılması sınıra bakar. Mağazada kalem iadesinin yeniden yazdığı kalan da aynı kuraldadır.

**Yanıtı alınamayan istek.** Bitirme yazılmış olabilir: pencere girilenleri kilitler, aynı isteği aynı `requestId` ile yineler
(satışın kapandığı görülünce kendiliğinden) ve sonucu gösterir (`src/pages/order/perakende/degisimBitir.ts`). Sunucu yinelenen
isteğin tutarlarını, ödemelerini ve geri ödemelerini (tür, tutar, kod) yazılanla karşılaştırır; tutmazsa 409 `request_reused`
değişimin nasıl yazıldığını söyler, ekran yazılan kaydı bu uyarıyla gösterir. `POST /api/iade` de aynı kuraldadır.

**Fiş başka kasada değiştiyse.** Seçimde (409) döküm yenilenir, seçilen adet kalana iner. Bitirme penceresinde neden bir kez
yazar ve "Getirilen ürünü yeniden seç" seçime döner; okutulan yeni ürünler satışta kalır. "Yeniden dene" yalnız bağlantı ve
sunucu hatasındadır.

**Fiş.** Tek kâğıt, şubenin dilinde (`src/lib/degisim-kagidi.tsx`): getirilen ürünler eksiyle ve asıl fişin numarasıyla, yeni
ürünler, fark, ödeme ya da geri verme, yeni ürünlerin ve iadenin vergi dökümü ayrı, yeni satışın iade kodu. Siparişler ›
Kapanan'da yeni satışın dökümünden yeniden basılır. İade ekranının "Bugünün iadeleri"nde değişimin iadesi değişim numarasıyla
durur (`IadeBelgesiDTO.exchange`) ve aynı kâğıdı basar; iade fişi basılmaz. Yeni satış iptal edildiyse (`DegisimDTO.iptal`)
kâğıdın başında ve sonunda "SATIŞ İPTAL EDİLDİ" yazar, iade kodu basılmaz. Deneme gününün fişi iki dilde de "Deneme değişimi"
satırını taşır.

**Gün sonu.** Sayım nakit dışı türde cihazın net toplamını bekler, beklenen nakitteki kuralla (`src/lib/cashCount.ts`
`slipRows`): türün bugünkü tutarı ve bahşişi, eksi önceki günlerin fişlerine bugün o türle yapılan iade (`oncekiGunIadeleri`;
değişimsiz iade de). Değişimle geçen para iadenin de yeni satışın da içindedir, kendiliğinden düşer; geri verilen fark da
düşülür. Örnek: dün kartla 300, yeni ürün 400, fark nakit; bugünün öbür kart satışı 4.500 ise kart satırı 4.800 taşır, sayım
4.500 bekler. Dün kartla 4.500, yeni ürün 4.300, 200 karta döner; öbür kart satışı 1.000 ise sayım 800 bekler. Geçen ödemenin
tutarı ve sayısı özetin ödeme satırında `oncekiGunden` ve `oncekiGundenAdet` olarak ayrılır (yalnız nakit dışı türde ve böyle
bir değişim varsa): satırın işlem sayısı onu saymaz, altında geçen ve geri verilen tutar ayrı yazar. Bugünün fişinin bir
kısmı değişince ödemesi ikiye bölünür (eski satışta kalan, yeni satışa geçen); cihazda tek işlem olduğundan fazlası
`ayniCekimAdet` ile sayıdan düşer, Z satırının sayısı değişmez. Bugün satışı olmayan ama
iadesi olan türün de satırı vardır; beklenen eksiyse (geri verilen alınandan fazla) ekran tutarı eksiyle gösterir ve kutu
çizmez, eksi sayım yazılmaz. Satırın tutarı, toplamlar, vergi, Z ve panelin gövdesi değişmez.

**Rapor ve panel.** Satışlar yeni satışı, iadeler iadeyi tam sayar (aynı günde eski satış küçülür); net fark kalır. Kasanın
gün raporu ve Z fişi (banka gün sonuyla basılan da) değişimi olan günde "Değişim: n" yazar. Gün sonunun işlem kodu
listesinde ve CSV'sinde önceki günün fişinden geçen ödeme "Değişimden" işaretlidir ve karşılaştırılacak ödemelerden
sayılmaz: para o günün ekstresindedir. Bugünün fişinden geçen ödeme bugün alınmıştır, işaretlenmez. Değişim kaydı geçen her
ödemenin asıl fişteki ödemesini de tutar (`exchanges.receipt` `kaynaklar`): yeni satış aynı gün yeniden değişirse önceki
günün parası bugün çekilenden ayrılır. Gün yükü değişmez ve `PROFIL_SEVIYESI` yükselmez: eski sürüm aynı iade, satış ve
ödeme satırlarını okur, toplamları tutar.
