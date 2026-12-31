# Yazarkasa POS (ÖKC) bağlantısı

Mali fiş ÖKC'den (yazarkasa POS) kesilir. AsilPOS adisyonu cihaza **sepet** olarak gönderir; ödeme ve mali fiş
cihazda alınır; sonuç (Z no, fiş no, ödeme kalemleri) AsilPOS'a döner ve adisyonun ödemesi olarak kaydedilir.
Kod: `server/okc/` (markadan bağımsız akış `service.ts`, sepet hesabı `basket.ts`, sağlayıcılar `providers/`:
sözleşme `types.ts`, Token `tokenx.ts` + istemci `../tokenx.ts`, Pavo `pavo.ts` + istemci `../pavo.ts`, eğitim cihazı
`index.ts`), uçlar
`server/routes/okc.ts`, ekranlar adisyondaki **Yazarkasa** bölümü, `/cihaz` (eğitim cihazı) ve
Yönetim › Yazarkasa POS. Testler: `tests/okc-basket.test.ts`, `tests/tokenx-client.test.ts`,
`tests/api-flow.test.ts`, `tests/okc-providers.test.ts`, `tests/pavo.test.ts` (sahte Pavo cihazı `tests/fake-pavo.ts`),
`tests/audit-yazarkasa.test.ts` (27 Eki 2026 denetimi:
birleşen adisyonda fiş iptali, kapanmış güne ait iptal, yanıtı alınamayan gönderim, ödemesiz kapanan fiş, servis
ve KDV dökümü, açılışta sorgu, denetim kaydı).

## 1. Sağlayıcılar

| Ayar (`okcProvider`) | Ne olur |
|---|---|
| `kapali` | Yazarkasa düğmeleri görünmez; ödeme AsilPOS'ta alınır, mali fiş ayrıca kesilir |
| `simulator` (eğitim cihazı) | Sepet `/cihaz` ekranına düşer; orada nakit/kart/yemek kartı seçilip "ödendi" denir. **Gerçek fiş kesilmez**; kurulum ve personel eğitimi içindir. İlk kurulum bununla gelir |
| `tokenx` | TokenX Connect (Cloud) üzerinden gerçek cihaz |
| `tokenkablo` | Token (Beko 300TR, X30TR) kasa bilgisayarına kabloyla: TokenX Connect Wire / Integration Hub; internet ve Token hesabı gerekmez, yalnız kasada ödeme (§9) |
| `pavo` | Pavo (N86 ve diğer PavoPay cihazları) kafenin yerel ağında REST ile; yalnız kasada ödeme (§8) |

Gerçek cihazla deneme yapılmaz: önce eğitim cihazı, sonra Token'ın test ortamı, en son canlı cihaz.

### 1.1 Yeni marka eklemek

Her marka `providers/` altında bir `FiscalProvider`'dır: `send` (sepeti cihaza yolla; çekme kanalında sepet
AsilPOS'ta bekler), `cancel` (cihazdan sil), `poll` (durum sorgula), `test` (bağlantıyı dene) ve yetenekler
(kasada/masada ödeme, bölünmüş ödeme, belge türleri). Cihazın cevabı markadan bağımsız `FiscalResult`'a
çevrilir: `paid` / `cancelled` / `voided`, belge türü (`okc_fis`, `bilgi_fisi`, `tahsilat_belgesi`, `yemek_karti_belgesi`, `e_arsiv`, `e_fatura`; adı tanınmayan `belge`), Z no,
fiş no, e-belge no ve ödemeler. Bekleyen sepet, kilit, zorla iptal, geç gelen sonuç ve ödemelerin sepet
tutarına kırpılması `service.ts`'te her marka için aynıdır; yeni marka bunlara dokunmaz.

### 1.2 Markalar (Ekim 2026)

| Marka | Kanal | Durum | Üreticiden istenecek |
|---|---|---|---|
| **Token · Beko** (300TR, X30TR; 400TR e-belge) | TokenX Connect Cloud; kablolu (TokenX Connect Wire, §9) | **Bağlı** (bulut); **kablolu Kasım 2026**, gerçek cihazda ilk satışla doğrulanacak | Canlı ve test client-id/secret; 300TR ve 400TR'nin Cloud desteği; Cloud'dan iade ve `documentType` değerleri; terminal başına TokenX Connect üyelik ücreti; webhook'ların geldiği IP listesi |
| **Hugin** (Tiger T300, S1...) | Cloud Link: Hugin TSM bizim HTTPS adresimizi çağırır (`GET /orders`, `GET /orders/{id}`, `POST /orders/{id}/result`, `POST /sales`, `X-ApiKey`) | Belge eksik; para yolu tahminle kurulmaz | Postman koleksiyonu ya da OpenAPI; `/sales` gövdesinin tamamı (ödeme kalemleri ve türleri, Z no, fiş no, cihaz seri no, siparişle bağı); iptal/iade bildirimi; tekrar gönderim ve idempotency; satıştan sonra siparişin listeden düşme kuralı, iki cihaz aynı masayı açarsa kilit; `documentType` değerleri; ödeme kodlarının anlamı (`CHECK`); desteklenen modeller, lisans ve kayıt |
| **Pavo** (N86, N96, UN20, N6, CT20) | Yerel ağda REST (cihazda "Eşleştir"); Intent, Cloud, UniCloud da var | **Bağlı (yerel ağ, Kasım 2026)**; gerçek cihazda ilk satışla doğrulanacak (§8). VUK 507 cihazları e-Arşiv keser, kafenin e-Arşiv hesabı gerekir | §8.4'teki liste: PavoPay REST belgesi, ödeme tipi ve belge türü kodları, `GetSaleResult` yanıtı, iptal ve iade |
| **Ingenico** (Move5000F, iDE280, A910SF) | GMP-3, Windows DLL (USB/TCP) | Geliştirici ücreti ve her sürümün hash kaydı gerekir | Geliştirici programı, GMPSmartDLL ve belgesi, test cihazı, sürüm başına hash kaydı, bulut/TSM kanalı var mı |
| **Verifone, Inpos, Profilo, PayGo, Vera** | TSM ya da kablolu | Açık belge yok | TSM/bulut satış API'si var mı; belge, sözleşme, test cihazı |
| **Hepsi** | | | Güvenlik Taahhütnamesi (GMP-3 §5.3, §5.5: yazılım değişikliği üreticiye bildirilir); masada ödeme için GMP-3 §6.1'e uygunluğun yazılı teyidi |

Kablolu (DLL) markalar için ileride kafe bilgisayarında küçük bir yardımcı program (üreticinin kütüphanesini
yükler, AsilPOS'la localhost üzerinden konuşur) gerekir; GMP-3 §3.3 tarayıcıdan çalışan satış yazılımı için bunu
ister. Eşleştirme ve hash o programa bağlı olduğundan ayrı sürümlenir.

### 1.3 Mevzuat notları

- **Masada ödeme (GMP-3 §6.1 madde 2-4):** hizmetten sonra ödenen masada ÖKC siparişin başında tekil bir kimlik
  verir ve mutfağa giden her satırı (iptaller dahil) kaydeder. AsilPOS sepeti ödeme anında gönderir; madde 17'deki
  TSM yolu (Hesap Özeti Bilgi Fişi ve TSM'de saklama) bunu karşılar, bu yüzden üreticinin bulut kanalının bunu
  yaptığı yazılı teyit edilmeli. Önce ödenen tezgâh satışı bundan muaftır (madde 16).
- **Yemek kartı:** yemek kartı ödemesinde mali fiş değil bilgi fişi kesilir (§6.1 madde 9). AsilPOS sonucu
  `bilgi_fisi` olarak kaydeder (Token'da yemek kartı ödeme kalemi gelince).
- **VUK 507 cihazları** (Pavo, Token 400TR) ÖKC fişi ve Z yerine e-Arşiv/e-Fatura keser; sonuçta e-belge no
  (`docId`) saklanır.
- VUK Tebliğ 483 m.8(3): adisyon sistemi kullanan işletmede ÖKC ile entegrasyon zorunlu. GİB yazılımı
  onaylamaz; her üretici kendi yetkili servisiyle eşleştirir.

## 2. Token'dan istenecekler ve `.env`

| Değişken | Ne |
|---|---|
| `TOKENX_AUTH_URL` | Kimlik doğrulama adresi (AsilPOS `POST {auth}/v1/auth/token`, Basic kimlikle erişim jetonu alır, süresi dolmadan yeniler) |
| `TOKENX_BASKET_URL` | Sepet servisinin adresi (`/v1/basket/...`) |
| `TOKENX_SETTINGS_URL` | Ayar servisi (kısımlar, terminaller); boşsa sepet adresi kullanılır |
| `TOKENX_CLIENT_ID`, `TOKENX_CLIENT_SECRET` | Uygulama kimliği |
| `TOKENX_TERMINAL_ID` | **Anlık** sepette hedef cihaz |
| `TOKENX_BRANCH_ID` | **Liste** sepette şube |
| `TOKENX_APP_RESOURCE` | `x-application-resource` başlığı (Token isterse) |
| `ASILPOS_PUBLIC_URL` | Webhook için AsilPOS'un internetten erişilen adresi (yoksa yoklama) |
| `TOKENX_WEBHOOK_SECRET` | Webhook'un `Authorization: Bearer` anahtarı, en az 16 karakter |

Değerler yalnız kasa bilgisayarındaki `.env` dosyasında durur; depoya girmez. Windows kurulum dosyasıyla
kurulan bilgisayarda bu dosya `C:\ProgramData\LafPOS\ayarlar.env` ve **Yönetim › Bağlantı bilgileri › Token
yazarkasa**'dan yazılır (patron; gizli değer ekrana geri gelmez); kaydedince sunucu birkaç saniyede yeniden başlar
(`docs/05-KASA-BILGISAYARI.md` §2 "Bağlantı bilgileri"). Başlat › AsilPOS › AsilPOS ayarları dosyayı Not Defteri'nde
de açar.

## 3. Kurulum adımları

1. Yönetim › Bağlantı bilgileri › Token yazarkasa'yı doldurun (AsilPOS kendiliğinden yeniden başlar).
2. Yönetim › Yazarkasa POS: sağlayıcı **TokenX**, mod **Anlık** ya da **Liste**.
3. **Bağlantıyı dene**: jeton alınır, terminal ve kısımlar okunur; hata Türkçe gösterilir (`STATUS_TEXT`).
4. **KDV → kısım eşlemesi**: cihazdaki kısımlar okunup oranına göre otomatik eşlenir (`autoSectionMap`);
   varsayılan `%1 → 3`, `%10 → 1`, `%20 → 2`. Cihazınızın kısım numaraları farklıysa buradan düzeltin. Kart cihazın
   kısımlarını ve menünün her oranının durumunu gösterir; satışta eşlenmemiş oran cihazdan onarılır (§9.4).
5. **Sonuç bildirimi**: `ASILPOS_PUBLIC_URL` ve `TOKENX_WEBHOOK_SECRET` varsa "Webhook'u kaydet"
   (`POST /api/okc/webhook/register`); adres `…/api/public/okc/tokenx/webhook`. Yoksa AsilPOS sonucu
   kendisi sorar (anlık sepette 2,5 sn, listede 10 sn); sunucu yeniden başlarsa bekleyen sepetleri sormaya
   açılışta devam eder.
6. Eğitim cihazıyla bir tur: tezgâh satışı → Yazarkasa → `/cihaz`'da öde → adisyon kendiliğinden kapanır.

## 4. Anlık ve liste sepet

| | Anlık (`okcMode: anlik`) | Liste (`okcMode: liste`) |
|---|---|---|
| Hedef | Tek cihaz (`TOKENX_TERMINAL_ID`) | Şubedeki her cihaz (`TOKENX_BRANCH_ID`) |
| Cihazda | Sepet ekrana kendiliğinden düşer | Kasiyer listeden seçer |
| Ne zaman | Tek kasa | Birden çok POS cihazı, masaya giden el terminali |

### 4.1 Tek dokunuş: "Ödemeyi al" cihaza gönderir (Kasım 2026)

Yönetim › Yazarkasa POS › **Ödemeyi alınca cihaza gönder** (`okcAuto`; yalnız kasada ödemede görünür). Varsayılan
gerçek cihazda (Pavo, Token) açık, eğitim cihazında kapalı: deneme modunda nakit satış eğitim cihazını beklemez;
elle açılır ya da kapatılır, seçilen değer bağlantı değişse de kalır (`okcAutoOn`). Açıkken ödeme penceresinde ayrı "Yazarkasaya gönder" düğmesi yoktur: kasiyer türü seçip **Ödemeyi al**'a
basınca hesap (ya da seçilen kalemler) aynı uçla (`POST /api/okc/orders/:id/send`) cihaza gider, pencere "Cihazda ödeme
bekleniyor" der. Kasada seçilen tür Pavo'da `PaymentInformations` (§8.2, §8.6), Token kabloluda sepetin `paymentItems`'ı
(§9.1) ile gider, cihaz o türle açılır; Token bulutta `paymentItems` sahada denenmediği için kullanılmaz, tür cihazda
seçilir. Cihaz ödeyince
ödeme bugünkü sonuç yoluyla (`applyResult`, `okc.paid`) yazılır, pencere sonuç ekranını (nakitte para üstü) gösterir.

| Durum | Ne olur |
|---|---|
| Tamamı nakit, kart; yemek kartı (Token ve eğitim cihazında her yemek kartı, Pavo'da cihazın ödeme aracına eşlenen; §8.6) | Sepet cihaza gider. Token kabloluda ve Pavo'da seçilen tür sepetle gider (`odeme`, `methodId`): cihaz o türle açılır. Cihaz dışında (telefondan) alınan yemek kartı cihazda işlem başlatmaz (§10) |
| Kalem seç | Seçilen kalemler cihaza gider |
| Kısmi tutar, bahşiş, paylaşımlı hesap (pay), açık hesap, havale, AsilPOS'ta alınmış ödeme varken bütün hesap | Bugünkü gibi AsilPOS'a yazılır; düğmenin yanında nedeni bir cümle (`shared/odeme-fisi.ts` › `deviceRoute`) |
| Cihaz reddetti, cihazda vazgeçildi, cihaza ulaşılamadı | Sade neden ve **Yeniden dene**; adisyon açık kalır, ödeme yazılmaz |
| Yanıt alınamadı (`okc_unknown`) | Sepet bekleyen kalır, sonucu sorgulanır (§7) |
| Çift dokunuş, yeniden deneme | Tek sepet: süren istek düğmeyi kilitler; bekleyen sepet varken sunucu ikincisini yazmaz (`okc_pending`, pencere bunu hata saymaz) |
| Kasadan yanıt gelmedi (K-303) | Uyarı fişi görünene dek durur, pencere kapanıp açılsa da. **Yeniden dene** aynı kimlikle (`requestId`) gider: sunucu ilk sepeti bulursa yenisini yazmaz, onun sonucunu döner (§6) |

Online ödenmiş sipariş cihaza gitmez ve tahsil edilmez; ikram, ödenmez ve zayi ödeme penceresinin ciro dışı kapanışıyla
bugünkü gibi. Ayar kapalıysa ya da bağlantı masada ödemedeyse pencere bugünkü gibidir. Testler:
`tests/yazarkasa-tek-dokunus.test.ts`, `tests/yazarkasa-tek-dokunus-pavo.test.ts`; e2e akışı eğitim cihazıyla.

**Ödeme sonrası fişler.** Müşterinin mali fişini cihaz basar. Başarılı ödemeden sonra fiş yazıcısından iki ayrı kâğıt
çıkar, yazarkasa bağlıyken de (`src/lib/after-payment.tsx`, `src/lib/print.tsx`): önce **müşteri nüshası** (sipariş
numarası ya da masa çok büyük, çağrı için; kalemler; "mali değeri yoktur"; `BillReceipt`), sonra **işyeri nüshası** (bar
ve hazırlık için: adisyon no, masa ya da tür, tarih-saat, kalemler ve seçenekler, ikram edilen kalemde tutar yerine türü,
indirimli kalemin altında indirimi, adisyondaki gibi ara toplam, indirim ve servis, adisyon toplamı, ödeme türleri,
yazarkasa fiş ve Z no'su varsa, kasiyer; `StoreCopyReceipt`). Ayarlar Yönetim › Ayarlar
ve yedek › Fiş yazıcısı kartında, her kâğıt kendi ayarıyla: "Ödeme sonrası müşteri nüshası" (`receiptInfoSlip`) ve
"Ödeme sonrası işyeri nüshası" (`receiptStoreCopy`), ikisi de varsayılan açık (`shared/odeme-fisi.ts` ›
`afterPaymentParts`); dili Türkçe olmayan mağazada işyeri nüshası bir kez kapatılır (0.87.0; docs/05-KASA-BILGISAYARI.md §3
"KDV'siz fiş ve sağ boşluk"). İkram, ödenmez ve zayi kapanışında da aynı iki kâğıt (işyeri nüshasında kapanış türü). Her ödeme
için tam bir kez; yalnız kasa bilgisayarının ekranında (`localhost`) ve kasa kısayolu bir fiş yazıcısı bildirdiyse
(`integrations.receiptPrinter`); yoksa sessizce atlanır. AsilPOS'ta alınan ödemenin kâğıtlarını ödemeyi alan ekran basar.
Her kâğıt ayrı yazdırma işi, yazıcı her birinin sonunda keser. Bütün çıktılar (nüshalar, Z, X, gün sonu kâğıdı, deneme
fişi) tek sıradan geçer (`printQueue`, `tests/fis-sirasi.test.ts`): biri bitmeden (doğrudan basmada sunucunun yanıtı,
tarayıcıda `afterprint`) öteki başlamaz; eskiden art arda iki ödemenin kâğıtları üst üste binince biri öbürünün fişini,
öteki boş kâğıt basabiliyordu. Pavo'nun banka gün sonu kâğıdı (Z ve Pavo - AsilPOS kıyası) bu iki ayara bağlı değil: fiş
yazıcılı kasa ekranında, kendi ayarıyla (Yönetim › Yazarkasa POS › "Gün sonu kâğıdı fiş yazıcısından da çıksın";
`shared/odeme-fisi.ts` › `bankEodSlipHere`).

**Cihaz ödemesinin işyeri nüshası sunucuda bekler** (22 Kasım 2026; sunucu `server/okc/store-copy.ts`, ekran
`src/lib/store-copies.ts`). Eskiden nüshayı yalnız canlı olay (`okc.paid`) bastırıyordu: ödeme anında kasa ekranı
kapalıysa, yenileniyorsa, kilitliyse ya da canlı bağlantı (SSE) kopuksa nüsha hiç çıkmıyordu.

- Sepeti nüsha basan kasa ekranı (fiş yazıcısı var, iki nüshadan en az biri açık) gönderirse
  (`POST /api/okc/orders/:id/send`, `storeCopy: true`) fişe "bekliyor" yazılır (`fiscal_receipts.store_copy`).
  Telefondan ya da yazıcısız ekrandan giden sepetin nüshası yoktur (eskisi gibi).
- Cihaz ödeyince `okc.paid` olayı fişin kimliğini (`receiptId`) taşır; kasa ekranı nüshayı bu kimlikle alır
  (`POST /api/okc/store-copies/:id/claim`), basar ve "basıldı" der (`…/printed`; denetim kaydı `okc.store_copy`,
  geç basıldıysa "ödemeden 12 dk sonra"). Fiş kimliği taşımayan eski olayda ekran bekleyenleri sorar.
- Olay kaçtıysa kasa ekranı açılınca (giriş, sayfa yenileme) ve canlı bağlantı yeniden kurulunca bekleyenleri sorar
  (`GET /api/okc/store-copies`) ve her birini basar: her ödemenin müşteri ve işyeri nüshası (ayarı açık olanlar) ayrı
  yazdırma işi. İşyeri nüshası ödemenin saatini yazar. Görünmeyen sekme (arkada ya da simge durumunda; tarayıcı orada
  yazdırmayı bekletir) nüsha almaz, görünür olunca sorar.
- Alma atomiktir: iki sekme ya da iki cihaz aynı nüshayı isterse yalnız biri alır, öbürü 409 `copy_taken` alır ve
  basmaz. Alınıp 2 dk içinde "basıldı" denmeyen nüsha (ekran basarken kapandı) yeniden verilir; denetim kaydı iki kez
  basılmış olabileceğini yazar.
- **Ağdaki yazıcı yanıt vermiyorsa nüsha basıldı sayılmaz** (29 Aralık 2026): tarayıcıdan da denenmez (Windows'un kuyruğunda
  bekleyen kopya sonra ikinci kâğıt olurdu), ekran nüshayı geri bırakır (`POST /api/okc/store-copies/:id/birak`, yalnız alan
  ekranın anahtarıyla) ve dakikada bir yeniden dener. Bırakma, liste ya da alma isteği düşse de deneme durmaz; bırakılan nüshayı
  öbür kasa ekranları da duyar (`okc.store_copy_bekliyor`), bırakan ekran kapansa da biri sorar. Kasiyer K-402'yi görür, yazıcı gün
  kapanmadan açılınca bekleyen nüshalar sırayla kendiliğinden çıkar. Müşteri nüshası çıktıktan sonra yazıcı sustuysa yeniden
  denemede yalnız işyeri nüshası basılır. Yazıcı bağlanıp kâğıdı yarıda bıraktıysa (`printer_unreachable`, `yarim: true`; ör. kâğıt
  bitti) denetim kaydı yazılır ve ekran en çok üç kez dener, sonra adisyondan yeniden basılmasını söyler. Bilinen sınır: bağlantıyı
  kabul edip veriyi okumayan yazıcıda küçük iş "basıldı" görünebilir. Öbür kâğıtlar (müşteri nüshası, hesap, yeniden yazdırma) eskisi gibi tarayıcıdan da
  denenir ama artık sessizce değil: K-401 çıkar, elle istenen kâğıtta her seferinde, kendiliğinden basılanda en sık 10 dakikada
  bir. USB yazıcıda değişen bir şey yok.
- Yalnız açık günün ödemeleri: gün kapanınca bekleyen nüsha basılmaz. İki nüsha ayarı da kapalıysa hiçbiri; yalnız
  müşteri nüshası açıksa nüsha yine bekler ve ekran yalnız onu basar (eskiden işyeri nüshası kapalıyken cihaz
  ödemesinin müşteri nüshası hiç çıkmıyordu). Fişi iptal edilen ödemenin nüshası da basılmaz. Uçlar `odeme.al` ister.
  Kör kasada nüsha yine bu fişin ödemesini yazar (aynı döküm `okc.paid` olayıyla zaten her ekrana gider); adisyonun
  öteki ödemeleri gitmez.
- Testler: `tests/isyeri-nushasi.test.ts`.

### 4.2 Yazarkasadan geçmeyen (X, Z, patron paneli, Uzaktan; Kasım 2026)

Sahip gün içinde cihazdan geçmeyen satışı görür: satış ödemelerinden mali fişi yazarkasada kesilmeyenlerin **kart** ve
**nakit** toplamı. Tanım tek yerde: `shared/order-calc.ts` › `offDeviceTotals` (saf işlev, kuruş).

- Ödeme cihazdan geçmiştir, ancak bir yazarkasa fişinin ödemesiyse: cihaz belgeyi kesip sonucu AsilPOS'a işleyince ödemenin
  kimliği fişin `paymentIds`'ine yazılır (§6; eksik ödenen `hata` fişinin işlenen ödemeleri de). Eğitim cihazının fişi de
  sayılır: eğitimde satır gerçek kullanımdaki gibi çalışır (eğitim günü lafmaliyet'e gitmez).
- Geri kalan kart ve nakit sayılır: "AsilPOS'a yaz (fiş ayrıca)", "cihazsız kaydet", cihaz reddedince "Başka yoldan aldım",
  kısmi tutar, paylaşımlı hesabın payı, yazarkasa bağlantısı kapalıyken alınan. Bunların mali fişi cihazda ayrıca kesilir.
- Tür, ödemenin Z alanından: `cash` nakit, `card` kart. Yemek kartı (mali fiş değil bilgi fişi kesilir; Pavo'da cihaza
  hiç gitmez), havale, açık hesap, online ve diğer girmez; Z'de kendi satırlarındadır.
- Bahşiş girmez (satış değil; mali fiş satış tutarına kesilir). Kısmi ödemede her ödeme ayrı sayılır: hesabın AsilPOS'ta
  alınan kısmı girer, aynı hesabın cihazdan geçen kısmı girmez. İptal edilen ödeme (cihazda fişi iptal edilen dahil) ve
  açık hesap tahsilatı girmez.
- Değişmez: X ve Z'nin kart ve nakit alanı = cihazdan geçen + yazarkasadan geçmeyen.
- Bilinen sınır: alarm düşen iki durumda (cihazda eksik ödenen fiş, `okc.underpaid`; AsilPOS'ta iptal sayılıp cihazda
  ödenen sepet, `okc.late_paid`) kalanı kasadan alınan tutar yazarkasadan geçmeyen görünür, oysa fişi cihazda kesilmiştir.
  AsilPOS hangi kasa ödemesinin o fişe düştüğünü bilmez; alarm durumu ayrıca söyler.

**Başka POS'tan çekildi (Aralık 2026):** kart cihaza gidecekken (otomatik gönderim açık, tam tutar ya da kalem) ödeme
penceresinde ana düğmenin yanında "Başka POS’tan çekildi" düğmesi çıkar (`otherPosButton`, `shared/odeme-fisi.ts`). Bugünkü
"Para yazarkasada alınmadı" onayını sorar; gövdede isteğe bağlı "Onay kodu" alanı var ve mali fişin yazarkasadan ayrıca
kesileceğini söyler. Ödeme "Başka yoldan aldım" yoluyla cihazsız yazılır; istek gövdesine yalnız `cihazDisi: true` eklenir,
kod `note`'a gider ("Başka POS · onay 123456", kod yoksa "Başka POS"). Sunucu kart (Z alanı `card`) ve yazarkasa kapalı
değilken aynı işlemde `payment.off_device` denetim kaydı yazar (tutar, tür, onay kodu; bilgi düzeyi, patron panelinin
uyarı listesine düşmez). Yeni izin yok (`odeme.al`), göç yok. Ödeme hiçbir cihaz fişinde olmadığından yukarıdaki "Kart"
satırına zaten girer; X, Z, banka kıyası (`cardBasis`, §8.5) ve lafmaliyet gövdesi değişmez. Yazarkasası kapalı kasada ve
cihaza gitmeyen ödemede düğme yoktur. Test: `tests/kart-elle.test.ts`.

| Nerede | Ne görünür |
|---|---|
| Kasa › Ara rapor (X) ve Z ekranı | Ödeme türleri kartında "Yazarkasadan geçmeyen": Kart, Nakit ve tek cümle açıklama |
| X ve Z fişi | "Yazarkasadan geçmeyen" başlığı altında Kart ve Nakit |
| Patron paneli › Gün içi | Bugünün toplamı, altında kart ve nakit; dokununca neyi saydığı yazar; ikisi de sıfırsa "yok" |
| Raporlar › Ciro (kafede ve Uzaktan'da) | Ödeme türleri kartının altında dönemin kartı ve nakdi |
| AsilPOS Uzaktan › Patron paneli | Gün içi satırı; gün kapalıyken gün sonu kartında |

**Kör kasa:** `kasa.rakam` ya da `rapor.gor` yetkisi olmayan bu rakamı görmez: X ve Z özeti ona hiç gitmez, patron paneli
verilmiş olsa da satır gelmez. Buluta yalnız patron rolü kasa rakamlarını görüyorsa gider (gün sonu kartının kasa farkıyla
aynı kural; patron rolü kilitli olduğundan bugün hep gider).

**Eski kayıt:** bu sürümden önce kapanan Z'de alan yoktur; ekran, fiş ve gün sonu kartı satırı yazmaz (₺0 göstermez).
Uzakta dönemin bir günü eski kasadan geldiyse dönem toplamı yazılmaz (`shared/remote-calc.ts` › `sumOffDevice`); kasa
güncellenince günlük tarama geçmiş günleri yeni alanla yeniden iter (yaklaşık bir saat), sonra satır görünür. lafmaliyet'e
gitmez (sözleşmede yok). Testler: `tests/yazarkasadan-gecmeyen.test.ts`, `tests/report-reconciliation.test.ts`.

## 5. Sepet nasıl hesaplanır (`basket.ts`)

- Tutarlar kuruş; `taxPercent` oran × 100, `quantity` adet × 1000, kısım KDV oranından.
- İkram ve iptal edilen kalem gitmez; ödenmiş adet düşülür; istenirse yalnız seçili kalemler gönderilir
  (kalem bazlı ödeme). Seçilen adetlerin tutarı ödeme ekranıyla aynı hesaptır (`itemsBreakdown`): satırın kalan
  bütün adetleri satırın kalanını alır (net pay eksi canlı ödemelerin bu satıra ödediği), kısmi adetler adet
  paylarından sırayla. Sepetin satır tutarları cihaz ödemesinin kalem işaretine yazılır; ödeme iptal edilip adet
  yeniden ödenince kuruş kalmaz.
- Adisyon indirimi satırlara en büyük kalan yöntemiyle dağıtılır (`adjust.totalValue`). Servis ücreti ayrı
  "Servis ücreti" satırıdır ve yalnız bütün adisyon gönderilince gider; daha önce cihaza giden servis düşülür.
  Kalem kalem ödenen masada kalan servis tek satırlık sepet olur.
- Bütün adisyon gönderilince sepet her KDV oranında AsilPOS'un KDV dökümüne tamamlanır: o orandan daha önce ödenen
  kısım (cihaz fişleri gönderilen sepetten, AsilPOS'ta kalem seçerek alınan ödemeler kalemlerin payıyla) düşülür,
  sepetin toplamı adisyonun kalanıdır. Kalem bazlı ödemeden sonra kalem eklenip adisyon indirimi yeniden
  dağıldığında fark aynı oranın kalemlerine işlenir; o oranda ödenmemiş kalem yoksa o oranda "İndirim farkı"
  satırı olur. Kalem başına 2 kuruşa kadar yuvarlama oranlar arasında dengelenir. Ödenmiş orana düşen fark eksiyse
  (ödemeden sonra indirim artırıldı ya da ödenmemiş kalem iptal edildi) cihaz eksi satır almadığı için fark diğer
  oranların indirimine yazılır.
- Fark hiçbir zaman servis satırına yazılmaz: cihazdaki "Servis ücreti" AsilPOS'un servisinin cihaza gitmemiş
  kısmıdır, müşteri iki ayrı servis tutarı görmez. Tek istisna sepette indirimi taşıyacak kalem kalmamasıdır
  (yalnız servis kaldı); o zaman sepetin toplamı adisyonun kalanından sapmasın diye fark servis satırından düşer.
- Cihazdan gelen ödeme (bölünmüş ödemenin ikincisi, servis fişi) kalem taşımasa da "tutar olarak alınmış ödeme"
  sayılmaz. AsilPOS'ta tutar ya da pay olarak alınmış ödeme varsa bütün adisyon gitmez (`okc_partial`), kalem
  seçilerek gider.
- Aynı adisyon için açık bir sepet varken ikincisi gönderilmez (409). Sepet cihazda beklerken adisyonun tutarı ve
  ödemeleri kilitlidir (iptal, ikram, indirim, ödeme, taşıma, birleştirme, iptal: 409 `okc_pending`); kalem
  eklenebilir. Karaoke oda sayacı çalışırken hesap cihaza gönderilmez (`room_running`), sepet cihazda beklerken de
  sayaç başlamaz (`okc_pending`). Sayaç yine de çalışıyorsa (eski veri, gönderimi hata görünen sepet) cihazdan gelen
  ödeme adisyonu kapatmaz: adisyon açık kalır, uyarı düşer, oda ücreti sayaç durunca ayrıca alınır.
- **Paylaşımlı hesap:** hesap kişilere bölünmüş olsa da cihaza tek sepet gider, mali fiş tek kesilir; paylar
  cihazda ayrı ödemeler olarak alınır (kişi başı nakit ya da kart). Adisyondaki Yazarkasa bölümü pay tutarlarını
  sırayla gösterir. Kişiye ayrı fiş gerekiyorsa paylar yerine **Kalem** ile ödenir: her kişinin kalemleri ayrı
  sepet olur.

## 6. Sonuç

Token sonucu `fromTokenxSale` ile ortak sonuca çevrilir (`0` → `paid`, `99` → `voided`, `-1` → `cancelled`).

| Cihazdan gelen (Token) | AsilPOS'ta |
|---|---|
| `sale.status = 0` | Ödeme kalemleri adisyona işlenir (1 nakit, 3 kart, 7 yemek kartı, 17 açık hesap, 18 havale; ödeme türü eşlemesi Yönetim › Yazarkasa'da), Z ve fiş no yazılır, kalan yoksa (oda sayacı çalışmıyorsa) adisyon kapanır |
| `0`, ödemeler sepeti karşılamıyor | Cihaz ikram (9), ödemesiz (8) ya da AsilPOS'ta karşılığı olmayan türle kapattıysa alınan ödemeler tutar olarak işlenir, kalemler ödenmiş sayılmaz; sepet `hata` olur ve yöneticiye alarm düşer (`okc.underpaid`). Bu fişin kalemleri cihaza yeniden gönderilmez, başka adisyona taşınmaz ve sepet AsilPOS'ta silinemez (`okc_unresolved`): aynı kalemler ikinci fişe girerdi. Kalan kasadan (tutar ya da kalem olarak) alınır ya da fiş cihazdan iptal edilir; adisyonun fişe girmemiş kalemleri bu arada "Kalem seç" ile cihaza gönderilebilir. Bütün adisyon, fişteki kalemler AsilPOS'ta ödenmedikçe gitmez. AsilPOS'a işlenemeyen "ödendi" sonucu da böyle |
| `-1` | Kasiyer cihazda vazgeçti; sepet kapanır, adisyon açık kalır |
| `0`, sepet AsilPOS'ta iptal sayılmış | Adisyon kendiliğinden kapanmaz, yöneticiye alarm düşer (`okc.late_paid`); Z ve fiş no sepete yazılır. Aynı bildirim tekrar gelirse alarm tekrarlanmaz |
| `99` | Fiş iptal edildi; o fişin ödemeleri iade olarak düşülür, adisyon yeniden ödenebilir. Ödeme birleştirmeyle başka adisyona geçtiyse o adisyondan düşer (birleştirmede fişler de hedef adisyona taşınır). Kapanmış adisyon yalnız ödenecek tutar doğarsa açılır: ödemesi AsilPOS'ta zaten iptal edilip yeniden alınmışsa kapalı kalır. AsilPOS'a ödemesi işlenmiş her fiş (eksik ödenmiş `hata` fişi de) böyle geri alınır |
| `99`, fiş kesilmemiş sepet | Bekleyen sepet `iptal` olur (`okc.cancelled`). AsilPOS'ta silinmiş ya da cihazda vazgeçilmiş sepetin durumu değişmez; bir kez not düşülür (`okc.void`, uyarı). Geç "ödendi" bildirimi gelmiş sepette fiş kesilip iptal edilmiştir: fiş `fis_iptal` olur, alarm düşer |
| `99`, fiş kapanmış güne ait | Kapanmış günün Z'si değişmez: ödeme geri alınmaz, adisyon açılmaz, fiş `fis_iptal` olur ve yöneticiye alarm düşer (`okc.void_closed_day`). Müşteriye para iade edildiyse bugünün kasasından çıkış olarak işlenir. Eğitim cihazında bu iptal hiç yapılamaz (`day_closed`) |
| `BASKET_LOCKED` / `UNLOCKED` | Sepet cihazda açıkken AsilPOS'ta kilit gösterilir |

Her sonuç denetim kaydına yazılır: gönderim (`okc.send`), ödendi (`okc.paid`), cihazda vazgeçme ya da cihazdan
silinme (`okc.cancelled`), AsilPOS'tan sepet iptali (`okc.delete`, ulaşılamadıysa `okc.force_cancel`), cihaza
ulaşmayan gönderim (`okc.not_delivered`), fiş iptali (`okc.void`, `okc.void_closed_day`) ve alarmlar
(`okc.underpaid`, `okc.apply_failed`, `okc.late_paid`). Pavo'da cihazın banka gün sonu `okc.eod` (§8.5). İşyeri
nüshası basılınca `okc.store_copy` (§4.1). Aynı sonuç ikinci kez gelirse işlem ve kayıt tekrarlanmaz.
Son hata Genel bakış › Sistem sağlığı'nda ve Yazarkasa sayfasında görünür.

**Para uyarısı** (28 Aralık 2026; `server/okc/para-uyarisi.ts`, ekran `src/components/ParaUyarisi.tsx`): cihaz ödemeyi
aldı ama adisyona yazılırken hata çıktıysa (K-301) ya da cihaz fişi eksik ödemeyle kapattıysa (K-302) bütün kasa
ekranlarında kırmızı kutu durur. Uyarı fişin `result` alanında saklanır (göç yok): sayfa ve kasa programı yeniden açılınca
da görünür. K-301 varken o adisyona kart ya da nakit ödeme, cihaza yeni sepet ve ciro dışı kapanış kabul edilmez (409
`okc_alindi`): aynı para iki kez alınmaz. Kapatma ("Anladım") denetim kaydına yazılır (`okc.uyari_onay`); K-301'i
`odeme.iade`, K-302'yi `odeme.al` yetkisi kapatır, yetkisi olmayan yetkili PIN'i ister. Fiş cihazda iptal edilince ikisi de,
kalan alınınca K-302 kendiliğinden kalkar. "Anladım"dan sonra fişin tutarı yalnız elle işlenir ("Başka yoldan aldım"):
kalemleri cihaza yeniden gitmez; tutar işlenene kadar indirim, iptal edilen kalem, ikram ve taşıma da bekler (409
`okc_elle`). Uyarının kendisi kayıt dosyasına yazılamıyorsa (disk dolu, dosya kilitli) uyarı ve kilidi kasa programının
belleğinde durur, 30 sn'de bir yeniden denenir; o sırada "Anladım" 409 `okc_uyari_yazilamiyor` alır. Bellekteyken fiş cihazda
iptal edilirse uyarı kalkar ve fiş `fis_iptal` olur, geri dönmez; iptal de yazılamıyorsa hatırlanır, yeniden denenen iptaldir
ve o sırada yinelenen "ödendi" yok sayılır. Ödemesi adisyona yazılmış fişin iptali yazılamazsa da bellekte bekler (uyarı
göstermez, hata kaydına düşer): cihaz iptali bir daha söylemeyebilir, unutulsa dönen para adisyonda ödenmiş kalırdı. Token'ın webhook'u sonuç yalnız bellekteyken 503 alır (`okc_yazilamadi`): "alındı"
denmez. Liste yoklanmaz: ekran açılınca, yazarkasa olayı gelince ve canlı bağlantı
yeniden kurulunca okunur (`GET /api/okc/para-uyarilari`).

Elle işlenecek tutar adisyonla birlikte gelir (`OrderDTO.elle`: `{ tutar, kalemler: [{ itemId, qty }] }`; işlenecek yoksa
alan yok, Uzaktan'a gitmez): ekran onu fiş listesinden okumaz, ödenenden eski kalamaz. Ödeme isteği elle işlemeyi kendisi
söyler (`elle: true`); söylemeyen ve kalem de seçmeyen ödeme o sırada 409 `okc_elle`, işlenecek tutar kalmadıysa `elle: true`
409 `okc_elle_yok` alır. **`elle: true` ödemenin tamamı cihazın aldığı para olmalıdır:** bekleyenden fazlası, fişin dışındaki
kalem ya da adet 409 `okc_elle` alır (`elleDagit`; hesap toplanmamış parayla kapanmasın). Ödeme penceresi o sırada tutar
alanına ve "Tamamı"ya kalanı değil bekleyen tutarı yazar (`shared/elle-islem.ts`), cihazın kalemiyle başkasınınki birlikte
seçilince düğmeyi kapatır. Fişin kalemleri dışındaki ödeme (öbür müşteri) elle işleme sayılmaz; aynı satırda iki müşterinin
malı varsa önce satırın fişte olmayan adedi ödenir. Bölünmüş hesapta tutar beklerken pay alınmaz (409 `okc_elle`; fiş kalanın
hepsiyse paylar onu işler), tutar paylardan ayrı işlenir ve kalan paylara yeniden bölünür. Hangi ödemenin hangi fişi
karşıladığı fişin `result.uyariElle`'sindedir; ödeme iptal edilince tutar yeniden bekler. Kalem iadesinde işaret yeni ödemeye
geçer, geri verilen kısmı (satış iptalinde tamamı) kimliksiz (`id: null`) kalır ve bir daha istenmez. O para müşterinin
borcuna yazılmaz (açık hesap 409 `okc_elle`; yalnız cihazın açık hesaba kapattığı kısım yazılır, `elle.cari`). Mağazada değişim, yeni
satışın cihazda alınmış parası işlenmeden yapılmaz (409 `okc_alindi`, `okc_elle`). Fiş sonradan cihazda iptal edilirse elle yazılan ödeme de geri alınır ve adisyon açılır; o para başka parayla aynı
ödemedeyse ödeme durur, denetim kaydı ve bildirim ne yapılacağını söyler (iki K-301 fişi tek ödemede işlendiyse ikincisi de
iptal edilince ödeme bütünüyle geri alınır).

**Cihazın aldığı para adisyona sığmıyorsa** (29 Aralık 2026; `k301Durumu`): uyarının tutarı fişin değil cihazın gerçekten
aldığıdır (cihazda ikram edilen kısım hariç; o kısım olağan borçtur, kasadan alınır). Cihaz hiç para almadıysa uyarı K-302'dir.
Elle işlenecek tutar fişin adisyonda hâlâ ödenmemiş kalemlerinin bugünkü tutarını geçmez. Kalemler o arada başka yoldan
ödendiyse (sepet iptal edildi, müşteri nakit ödedi, cihazın "ödendi"si sonradan geldi) tutar öbür müşterilere yazılmaz: kutu
kapanmış adisyondaki gibi "müşteri iki kez ödemiş olabilir, fişi iptal edin ya da parayı geri verin" der (`islenecek` 0).
"Anladım"dan sonra da para kaybolmaz (`uyarilariTazele`): o para işlenmeden adisyon kapanır, iptal edilir ya da kalemleri
başka yoldan ödenirse uyarı "geri verin" diye döner. "Geri verdim" denen tutar not edilir (`uyariElle`'de `soz`), bir daha
istenmez. Yalnız adisyonun ödemesi (ya da öbür fiş cihazda) iptal edilip ya da ikram geri alınıp o tutarın yeri açılırsa kutu bir kez sorar (`geri`):
"Geri verildi" sözü kesinleştirir, adisyon olağan ödenir; "Para bizde" tutarı elle işlemeye bırakır. O fişin işlenecek başka
parası da varsa uyarı onun için açık kalır. Soru dururken adisyon başka parayla kapanırsa kutu "geri verin" der.
Bilinen küçük kusur, güvenli yönde: aynı ürünler için birden çok fiş gittiyse ve biri kalem seçilmeden işlendiyse öbüründe gerekenden
fazlası için "geri verin" denebilir; o tutar kasada yeniden alınır, para kaybolmaz. Yalnız bir kısmı sığıyorsa kutu iki tutarı da yazar. Uyarı açıkken adisyonun ödemesi iptal edilir ya da
adisyon yeniden açılırsa ekranlar kutuyu yeniden okur (`okc.uyari_degisti`); "Anladım" ekranda yazan durumla gider
(`gorulen`), adisyon o arada değiştiyse 409 `okc_uyari_degisti`. Cihazın "ödendi"si yazılmadan önce fişin kalemlerine bakılır:
biri başka yoldan ödenmiş, taşınmış, iptal ya da ikram edilmişse (gönderimi hata görünen sepet adisyonu kilitlemez) o da K-301
olur, öbür müşterinin hesabına yazılmaz; eksik kapanan fişte de böyledir. Aynı satırın elle işlenmiş adedi ödenmiş sayılır, öbür adedi cihaza gider; adetlere bölünmeyen satırın
kuruş farkı beklenmez. Bilinmeyen: tutarla (kalem seçmeden) alınan ödemenin ve aynı satırdaki adedin hangi müşterinin olduğu;
orada para adisyona sığdığı kadar işlenir. Testler: `tests/uyari-para-kalan.test.ts`, `uyari-para-geri`, `uyari-para-degisim`.

Açık kalan: K-301 yalnız bellekteyken (kayıt dosyasına yazılamıyor) kasa programı yeniden başlarsa uyarı kaybolur. Bekleyen
sepetin sonucu yeniden sorulur; AsilPOS'ta iptal edilmiş sepetin geç gelen ödemesi yalnız Token webhook'u yeniden gönderirse
görülür ve 5xx alınca yeniden gönderdiği doğrulanmadı (`docs/KALANLAR.md` §3).

Cihaza gönderirken yanıt gelmezse (K-303) ya da ödeme isteği yanıtsız kalırsa (K-306) sonuç bilinmez: ödeme penceresi bunu
yazar, "Yeniden dene" aynı istek kimliğiyle (`requestId`) gider ve sunucu ikinci kez yazmaz. Bu iki kutuda "Anladım" yoktur:
sonuç belli olana dek durur. K-306'da yalnız aynı istek yinelenir; K-303'te başka yoldan almak önce onay sorar ("cihaz
ödemeyi almış olabilir"). Sesli ya da yazılı asistanın gönderdiği ödemenin yanıtı
kaybolursa da aynıdır: asistan ödemeyi yinelemez, "yapılmış olabilir" der, uyarı aynı kimlikle ödeme penceresinde bekler ve
sonucu belli olmadan asistan o adisyondan ödeme almaz (`src/lib/kasa-asistan.ts`).

Cihaza gönderimin kimliği saklanan sepetin `istek` alanındadır (göç yok), cihaza gitmez. Aynı kimlikle gelen istek, gövdesi
değişmiş olsa da, ilk sepetin bugünkü hâlini alır: iki aynı üründen biri cihazda ödenip yanıtı kaybolduysa yineleme ötekini
çekmez. Ekran kimliği ilk sepetin fişini görene ya da kesin ret alana dek bırakmaz (`src/lib/cihaz-gonderimi.ts`); "Hesabı
yazarkasaya gönder" düğmesi de aynı kimliği kullanır. Yanıtsız kalan denemeden sonra tür ya da verilen nakit değişebilir:
sonuç ekranı türü ve tutarı cihazın bildirdiğinden, para üstünü kasiyerin o tutar için son yazdığı nakitten hesaplar; bilinmiyorsa
sıfır demez, cihazın fişine baktırır. `okc.paid` olayı kimliği (`istek`) ve fişin tutarını taşır: başka ekranın sepeti ödenince bu
ekranın tutarı "alındı" diye yazılmaz, kendi K-303'ü durur. Kimlik göndermeyen eski ekran eskisi gibi çalışır. Testler:
`tests/uyari-cihaz-tekrar.test.ts`, e2e `uyarilar.mjs`.

## 7. Sık sorunlar

- **"TokenX bilgileri .env dosyasında eksik"**: `TOKENX_AUTH_URL`, `TOKENX_BASKET_URL`, `TOKENX_CLIENT_ID`,
  `TOKENX_CLIENT_SECRET` ve moda göre terminal ya da şube kimliği gerekli.
- **1106 terminal bulunamadı**: `TOKENX_TERMINAL_ID` yanlış ya da cihaz Token'da tanımlı değil.
- **Toplam farkı**: kısım eşlemesindeki KDV oranı cihazdakiyle aynı olmalı.
- **"Cihazda %20 KDV'li kısım yok"** (`okc_kisim`): cihazda o oranlı kısım tanımlı değil (ya da eski %18 oranıyla
  kalmış). İleti cihazın kısımlarını sayar; Token yetkili servisi kısmı tanımlayınca kasa kendiliğinden eşler (§9.4).
- **Sonuç gelmiyor**: webhook adresine dışarıdan erişilemiyorsa anahtarı kaldırın; AsilPOS yoklamaya döner.
- **Yazarkasadan yanıt alınamadı** (`okc_unknown`): gönderim zaman aşımına uğradı, bağlantı koptu (yanıtın gövdesi
  okunurken kopması da) ya da Token durum kodu olmayan bir yanıt verdi (JSON olmayan 2xx, 5xx); sepet cihaza ulaşmış
  olabilir. Sepet bekleyen kalır (adisyon kilitli, AsilPOS'ta ikinci kez tahsil edilmez) ve AsilPOS durumunu sorar:
  cihazda ödendiyse adisyon kendiliğinden kapanır; Token sepeti hiç görmediyse (1006) sepet hataya düşer ve adisyon
  kasadan alınabilir. Token'ın kodla reddettiği, 4xx dönen ya da bağlantının hiç kurulamadığı gönderim hemen
  hataya düşer. Sonuç gönderim isteği sürerken geldiyse (webhook) işlenmiş sepet hatayla ezilmez; silme
  sürerken gelen "ödendi" de öyle.
- **POS cihazı yanıt vermiyor** (30 Kasım 2026; Tuzla'da kart ödemesi POS cihazı kapatılıp açılınca geçti): cihaz ya
  da Token köprüsü yanıt vermediğinde ("Cihazdan yanıt alınamadı", "Token köprüsü çalışmıyor", "Yazarkasadan yanıt
  alınamadı"), Token cihazı bağlı görünmediğinde ödeme penceresinin kırmızı iletisinin altında "POS cihazını kapatıp
  açın, sonra Yeniden dene" yazar (`shared/pos-yonlendirme.ts`). Yalnız bu hata türleri: sepeti reddeden cihaz, KDV
  kısmı eksikliği (`okc_kisim`, §9.4) ve tutar hataları olduğu gibi kalır. Token X (bulut) sunucusuna ulaşılamadığında
  ("Token'a ulaşılamadı", "Token'dan yanıt alınamadı") sorun internettedir, cihazı kapatıp açmak çözmez: yönlendirme
  yazmaz.
- **İnternet ya da Token kesik, sepet silinemiyor** (`okc_delete`): adisyondaki "İptal"e basınca AsilPOS sorar;
  onaylanırsa sepet yetkili PIN'iyle AsilPOS'ta iptal sayılır, adisyon kasadan alınır ve gün kapanabilir. Denetim
  kaydına alarm düşer (`okc.force_cancel`). Cihazda yine de o sepetten ödeme alındıysa geç gelen sonuç ikinci bir
  alarm verir (`okc.late_paid`): mali fiş cihazdan iptal edilir. Onay penceresi açıkken cihazda fiş kesildiyse
  (sepet ödendi ya da eksik ödenip `hata` oldu) iptal reddedilir (`okc_paid`, `okc_unresolved`): fişi kesilmiş
  sepet hiçbir yoldan "silindi" sayılmaz, fiş iptali ödemesini geri alabilsin.

## 8. Pavo (N86) yerel ağ bağlantısı

Pavo cihazı kafenin ağında bir HTTP sunucusudur; AsilPOS (kasa bilgisayarı) satışı ona gönderir, kasiyer ödemeyi
cihazda (nakit, kart; bölünmüş de) alır, cihaz VUK 507 belgesini keser (e-Arşiv, e-Fatura; bilgi fişi ya da 1 Ocak 2027'den sonra onun yerine gelen belge, §8.8). Satış
belgelerinde Z no yoktur (`z.okcZNo` boş gider); ama cihazdan istenince gün sonunda ayrıntılı bir Z fişi basılır
(sahip, 24.11.2026). Personel lafmaliyet'e bu fişin fotoğrafını ekler; lafmaliyet fotoğraftaki banka ve Z rakamlarını
AsilPOS'un gövdesiyle karşılaştırır (lafmaliyet `docs/ASILPOS.md` "Gün sonu otomasyonu").
İnternet ya da bulut gerekmez; cihaz ile kasa bilgisayarı aynı ağda olmalı. Kod: istemci `server/okc/pavo.ts`,
sağlayıcı `server/okc/providers/pavo.ts`, testler `tests/pavo.test.ts`.

### 8.1 Kurulum

1. Cihazda Ayarlar › Çevresel Donanımlar › Network Ayarları: REST açık, REST ağı Wi-Fi ya da Ethernet (mobil veri
   REST'te çalışmaz). Cihazın IP adresini modemden sabitleyin (modemin DHCP rezervasyonu: cihazın MAC adresine hep aynı
   IP). Sabitlenmemiş adres değişirse kasa eşleştirilmiş cihazı kendisi bulur ("Adres değişince", aşağıda).
2. Yönetim › Yazarkasa POS: bağlantı **Pavo** (ödeme yeri kendiliğinden kasada ödeme). Pavo kartında cihazın **IP
   adresi** ve **seri numarası** yazılır (21 Kasım 2026'dan beri ayar dosyası gerekmez). Seri no cihazda Terminal
   Ayarları › Terminal Bilgileri › Seri Numarası'dır (N86'da `PAV86…`, 12 karakter); aynı ekrandaki Terminal ID
   (bankanın terminal no'su) REST'te kullanılmaz. Adres `192.168.1.50` gibi
   yazılır: şema yoksa `https`, port yoksa `4567` (`pavoAddress`); `192.168.1.50:4568` ya da `http://…` da kabul.
   **Cihazı ağda ara** kasanın yerel ağında (yalnız özel adresler, `/24`, en çok üç ağ) 4567 ve 4568 portlarını
   yoklar, açık bulduğuna `/Ping` gönderir (`server/okc/pavo-bul.ts`); yanıt veren adresler listelenir, tek cihaz
   bulunursa adres kendiliğinden yazılır. Seri no yazılıysa `/Ping` onunla gider ve "Seri no tutuyor" görünür. Kaydet
   (`PUT /api/okc/pavo`, `ayar.yonet`) yeniden başlatma istemez; denetim kaydına `okc.pavo_device` düşer. **Aynı cihazın
   yalnız adresi** değiştiyse (seri no aynı, iki adres de HTTPS, eşleştirmede sertifika saklanmış) eşleştirme kalır, sonucu
   beklenen sepet varken de değişir ve sepetler yeni adreste kendiliğinden sorulur (8 saati geçmiş olanlar da). Başka seri
   no'da, HTTP'de ve sertifikasız eşleşmede eşleştirme sıfırlanır (sıra no ve sertifika izi silinir) ve sonucu beklenen sepet
   varken cihaz değişmez (409 `okc_pending`; ileti hesabın no'sunu ve adını söyler). Cihazda süren satış ya da gün sonu
   varken hiç değişmez (409 `okc_busy`).

   | Ayar | Ne |
   |---|---|
   | Yönetimden (`pavoDevice` ayarı) | Cihazın adresi ve seri no'su; varsa geçerli olan budur |
   | `PAVO_URL`, `PAVO_SERIAL` | Eski kurulumların ayar dosyası satırları; yönetimden girilmediyse kullanılır ("Kaynak: Ayarlar dosyası") |
   | `PAVO_FINGERPRINT` | İsteğe bağlı; tanımlıysa her şeyden önce o gider (aşağıda "Program kimliği") |

   **Program kimliği** (Pavo'nun `Fingerprint` alanı, eşleştirmede cihaza kaydedilir, her istekte aynısı gider):
   kuruluma özel ve kalıcıdır. İlk eşleştirmede üretilir ve saklanır (`sync_state` `pavo.fingerprint`): ürünün ad
   değişikliğinden önceki adı (`shared/eski-adlar.ts` `PAVO_KIMLIGI`; cihazlar eşleştirmeyi onunla sakladığı için
   değişmedi), tire ve 6 harf-rakam (biçim en çok 32 karakter, harf, rakam ve tire). Geriye uyum: kimlik saklanmadan
   eşleştirilmiş eski kurulum yalnız o eski adla devam eder (ilk okunuşta saklanır; yeniden eşleştirme gerekmez).
   Cihaz değişince (başka seri no) eşleştirme sıfırlanır ama kimlik aynı kalır. Kimlik Yönetim › Yazarkasa POS ›
   Pavo kartında salt okunur görünür. Cihaz başka programla eşleşmişse (73/74) "Son hata" kutusunda doğrudan **Yeniden
   eşleştir** düğmesi çıkar. Testler: `tests/pavo-kimlik.test.ts`, `tests/pavo-panel.test.ts`.

   **Adres değişince** (0.134.0; mağazada modem cihaza yeni IP verdi, kasa eski adrese sormayı sürdürdü): cihazı tanıtan
   adresi değil, eşleştirmede saklanan seri no'su ve sertifika izidir (`server/okc/pavo-takip.ts`).
   - *Ne zaman arar:* bir istek cihaza hiç ulaşamayınca (bağlantı reddedildi, adres yanıtsız, TLS 10 sn'de kurulamadı ya da o
     adreste başka sertifikalı bir makine var): satış, sonuç sorgusu, Bağlantıyı dene, banka gün sonu. Ayrıca gün açılınca ve
     gün açıkken sunucu başlayınca cihaza tek `/Ping` gider; yanıtsızsa aranır. Kendi zamanlayıcısı yoktur, eğitim cihazında
     ve tarayıcı demosunda hiç aranmaz.
   - *Nasıl:* önce bilinen adres bir kez daha yoklanır (cihaz uyanmış olabilir), sonra "Cihazı ağda ara"nın taraması bilinen
     adresin ağından başlar. Aynı anda tek arama; sonuçsuz aramadan sonra kendiliğinden yenisi 2, 10, sonra 30 dk bekler
     (cihaz yanıt verince, ayar değişince ve gün açılınca sıfırlanır; Bağlantıyı dene her zaman arar).
   - *Kendiliğinden geçer* yalnız sertifika saklıysa ve bilinen adres HTTPS ise; oradaki sertifika birebir aynıysa, cihaz
     `/Ping`'i bu seri no ile hatasız yanıtladıysa ve buna uyan tek adres varsa. Eşleştirme, sıra no ve bekleyen sepetler
     kalır, denetim kaydına kişisiz satır düşer, ekranlara "Pavo cihazının adresi değişmişti; kasa cihazı yeni adresinde
     buldu" bildirimi gider, "Son hata" silinir. Modem eski adresi geri verirse aynı yolla geri döner.
   - *Emin olamazsa* (sertifika yok, HTTP, birden çok adres, başka sertifika) hiçbir şey değişmez; Pavo kartı bulunan
     adresleri **Bu adresi kullan** ile gösterir. Yanlış cihaz seçilse de bekleyen sepet orada iptal sayılmaz (§8.2 Sonuç).
   - *Sertifikası değişmiş cihaz* (sıfırlandı, uygulaması güncellendi) yeniden eşleştirilir: kart "Yeniden eşleştirin" der ve
     düğmesini gösterir, denetim kaydı "eşleştirme korundu" demez, "Pavo'yu kur" da eşleştirmenin geçtiğini cihaza sorar
     (`/PaymentMediators`), geçmiyorsa yeniden eşleştirir. Olmayan eşleştirme, o arada kaydedilen başka cihazınkini ezmez.
   - *Eski adresi başka bir Pavo aldıysa* (iki cihazın sertifikası aynı olabilir; `/Ping`'i "seri no" diye reddeder)
     Bağlantıyı dene ağda kendi cihazımızı arar; bulamazsa o adresin yanıtını gösterir.
   - *Satış kendiliğinden yeniden gitmez:* kasiyer "Cihazın adresi değişmiş; kasa buldu, yeniden gönderin" görür. Gönderim en
     çok 24 sn bekler; arama o sürede bitmezse "Kasa cihazı ağda arıyor" der, sonucu bildirim söyler. Arama sürerken gelen
     satış sepet yazılmadan geri döner (409 `okc_searching`). Banka gün sonu da kendiliğinden yinelenmez. Satış cihaza
     gitmeden (`gonderim`: `baglaniyor`, `araniyor`) ödeme penceresi "Hesap henüz cihaza gitmedi: cihazdan ödeme almayın" der,
     sepet "cihazda sonucu beklenen hesaplar"a girmez.
   - *Sınırı:* satış cihazın ekranındayken adres değişirse istek cihaza ulaşmıştır; kasa yanıtı en çok 5 dk bekler, sonra
     sonucu sorar, ulaşamayınca cihazı arar ve gerçek sonucu yeni adresten alır.
   Testler: `tests/pavo-adres.test.ts`, `tests/pavo-takip.test.ts`, `tests/pavo-ekran.test.ts`.

   **Cihazda sonucu beklenen hesaplar** (Yönetim › Yazarkasa POS; yalnız varsa): eğitim cihazı dışındaki sağlayıcıların
   bekleyen sepetleri, adisyonu kapanmış olanlar da (`GET /api/okc/bekleyenler`, `ayar.yonet`; kör kasada tutar yok). Satırdan
   adisyon açılır ve sepet, ödeme penceresindeki yolla iptal edilir (`odeme.al`; cihaza sorulur, ulaşılamazsa yetkili onayı).

   Pavo'nun belgesi 4568 HTTPS, 4567 HTTP der; entegratörlerin kodu N86'da `https://…:4567` kullanır. "Cihazı ağda
   ara" ve "Bağlantıyı dene" hangisinin açık olduğunu söyler.
3. **Eşleştir** (cihazda onay ekranı açılır, kasiyer onaylar; AsilPOS en çok 2 dk bekler), **Bağlantıyı dene** (cihaz
   yanıt veriyor mu, eşleştirme geçerli mi, cihazdaki ödeme araçları). Testler: `tests/pavo-panel.test.ts`.
   Tek düğmeyle de olur: **Pavo’yu kur** (seri no, isteğe bağlı adres; `POST /api/okc/pavo/kur`) adımları sırayla yapar:
   Cihazı ağda bul, Adres ve seri no, Eşleştirme, Bağlantı ve ödeme araçları, sonra **Fiş yazıcısı** (§9.2 adım 6; 28
   Kasım 2026). Yazıcı adımı yazarkasa adımları yarım kalsa da değerlendirilir ve kurulumun sonucunu değiştirmez.
4. İlk satışı küçük tutarla deneyin: cihaz gerçek e-Arşiv belgesi keser. "Cihazın son yanıtları" (yönetim
   sayfasının altında) yanıtın alanlarını gösterir; tanınmayan biçim orada görünür. **Hatalı yanıt tam durur** (0.137.0):
   `Errors`, `Data` ve belgesiz alanlar girintili JSON olarak görünür ve "Yanıtı kopyala" ile kopyalanır. Cihazın istediği
   alanın adı `Message`'da değil orada olabilir. Alan adları hep kalır; kişi, kart, cihaz ve anahtar alanlarının değeri
   gizlenir, öbür değerler hata kaydının maskesinden geçer (`server/okc/cihaz-yaniti.ts`). Reddedilen son beş satışın yanıtı
   kalıcıdır (`sync_state` `pavo.retler`, seri no'ya bağlı): sonraki sorgular ve kasanın yeniden başlaması silmez.
   Test: `tests/pavo-yanit.test.ts`.
5. **Gün sonu (banka)** kartı: "Gün kapanınca cihazda gün sonu al" varsayılan açık; AsilPOS gün sonundan hemen sonra
   cihaz bankalardaki kart işlemlerini kapatır (§8.5). Cihazın kendi menüsünden gün sonu alınıyorsa kapatın. İlk
   kurulumda "Cihazda gün sonu al" ile bir kez elle deneyin.

Pavo bulut API anahtarı (PavoPay portalında üretilen, 64 karakterlik) bu bağlantıda kullanılmaz: bulut kanalı ayrıca
Pavo'nun entegratöre verdiği "App Token"ı ister (§8.4). Cihazın adresi ve seri no'su gizli değildir (cihaz yerel ağda,
kimliği eşleştirme ve sertifika izi); veritabanındaki ayarlarda durur, depoya girmez.

### 8.2 Akış

- **Eşleştirme** (`/Pairing`): sıra no 1'e döner; AsilPOS cihazın sertifikasının parmak izini saklar. Sonraki her
  istekte gövde gönderilmeden sertifika karşılaştırılır; farklıysa istek gitmez ("Cihazın sertifikası
  eşleştirmedekinden farklı"): aynı ağdaki başka bir makine kendini cihaz gibi gösteremez. Cihaz değiştiyse ya da
  uygulaması güncellendiyse yeniden eşleştirilir. Reddedilen ya da cihaza ulaşmayan eşleştirme öncekini bozmaz (sıra no ve
  sertifika izi geri gelir). Pavo günde bir eşleştirmeyi önerir.
- **Her istek**: `TransactionHandle` (seri no, parmak izi, sıra no, yerel saat `yyyy-MM-ddTHH:mm:ss.fff`). Sıra no
  kalıcıdır (`sync_state` `pavo.sequence`) ve istek gitmeden artırılır; yanıtı alınamayan istekten sonra da aynı
  numara tekrar gitmez (cihaz tekrarı reddeder). Kasa bilgisayarının saati cihazınkinden 5 dakikadan fazla sapmamalı.
- **Satış** (`/CompleteSale`): sepet Pavo satışına çevrilir (`pavoSale`). Tutarlar TL, KDV dahil; KDV grubu orandan
  (`KDV10`, `KDV20`); birim `C62` (adet); sipariş no sepet kimliğinden (`pavoOrderNo`, 16 karakter). İndirim ayrı
  alanla değil kalemin tutarıyla gider: tutar adede tam bölünmüyorsa satır iki olur (n-1 adet ve son adet), fiş
  toplamı AsilPOS'un hesabıyla kuruşu kuruşuna aynıdır. Kasada seçilen tür (nakit, kart) `PaymentInformations`
  (`Mediator` 1 nakit, 2 kart; tutar fişin toplamı) ile gider, cihaz o türle açılır (Yönetim › Yazarkasa POS › "Ödeme türü
  cihazda hazır gelsin", varsayılan açık; alan adları entegratörlerin açık kodundan, ilk gerçek satışta doğrulanacak).
  Yemek kartı ve öteki türlerde ödeme bilgisi gönderilmez: kasiyer cihazda seçer. `KDV10` ve
  `KDV20` dışındaki oranlı kalem (%0, %1) cihaza gitmez: sepet kaydı yazılmadan "%0 KDV'li kalem Pavo'ya
  gönderilemez; ürünün KDV oranını düzeltin ya da hesabı kasadan alın" (400 `okc_basket`), adisyon kilitlenmez.
  Cihazın başka grupları bilip bilmediği belgede yok (§8.4): `KDV1` ve `KDV0` tahminle eklenmez (yanlış grupla mali
  belge kesilirdi). Bunun yerine önceden uyarı (29 Kasım 2026): menüde %0 ya da %1'li ürün varsa Yönetim › Yazarkasa
  POS'ta "KDV oranları" kartı, Genel bakış'ın dikkat listesi ve Yönetim › Ürünler'in formu kaç ürünün (ilk üçü)
  gönderilemeyeceğini söyler (`shared/okc-kisim.ts` `kisimRaporu`, durum `pavo_yok`). Grup listesi Pavo'dan gelince
  `PAVO_KDV_ORANLARI`'na eklenir.
- **Bekleme**: cihaz aynı anda tek istek işler; satış ekranı açıkken (yanıt gelene dek) sepet AsilPOS'ta "kilitli"
  görünür ve AsilPOS cihaza başka istek göndermez. Cihaz ilk 6 sn içinde reddederse (KDV grubu, eşleştirme) kasiyer
  hatayı hemen görür, sepet hataya düşer, adisyon kilitli kalmaz. 6 sn satışın gövdesi gidince başlar; bağlantı 10 sn'de
  kurulamazsa satış hiç gitmemiştir, sepet hataya düşer ve cihaz ağda aranır (§8.1 "Adres değişince").
- **Sonuç**: cihazın yanıtındaki satış kaydı (`Data` ya da `Data.Sale`): `AddedPayments` (`StatusId` 2 etkin;
  `PaymentTypeId` 1 nakit, 2 kart; `PaymentAmount` TL) ve `FinancialDocuments` (`InvoiceNo` belge no, `Type.Name`
  belge türü). Kasiyer vazgeçerse (`HasAbondon`) sepet kapanır, adisyon açık kalır. Hata dönen satışta belge kesilip
  kesilmediği bir kez `/GetSaleResult` ile sorulur; belge yoksa sepet vazgeçildi sayılır, bu sorguyu cihaz eşleştirme
  bozuk diye reddederse (73, 74) sepet kapanmaz (aşağıda). Yanıt gelmezse (sunucu yeniden başladı, bağlantı koptu)
  sonuç sipariş no ile `/GetSaleResult`'tan sorulur (en sık 5 sn'de bir). 8 saatten eski bekleyen sepet kendiliğinden
  sorgulanmaz (yalnız onlar kaldıysa sorgu döngüsü durur); adisyondaki "Yenile" ile elle sorulur.
  Sorgu "başarısız" derse (hata, satış kaydı yok; kart reddinden sonra satış cihazdan düştü) ve cihaz o satışla meşgul
  değilse sepet vazgeçildi sayılır, adisyon açılır ve yeniden gönderilebilir (#131, sahada kart reddinden sonra sepet
  "Cihazda ödeme bekleniyor"da kalıyordu). Cihazın "satış yok" kodu belgesiz ve tek okuma isteğin geçici reddi de
  olabilir (cihaz meşgul): sepet ancak aynı kodlu okuma en az 15 sn sonraki bir sorguda da gelirse kapanır
  (`pavoTiming.failConfirmMs`); arada gelen başka her okuma (başka kodlu "başarısız" da) sayacı baştan başlatır.
  Süre dolunca önce **cihazın boşta olduğu görülür**: eşleştirme isteyen, para etkisi olmayan `/PaymentMediators` hatasız
  yanıtlanmalı, sonra sonuç bir kez daha sorulup yine aynı kod gelmeli (27 Aralık 2026). Kasa yanıtı kaybettiyse satış cihazın
  ekranında sürüyor olabilir ("Cihaz meşgul"), adres değişince aynı sertifikalı başka bir Pavo seçilmiş olabilir ("seri no
  tutmuyor"): ikisi de her isteği reddeder, sepet bekler ve "Cihaz satışın sonucunu vermiyor" yazar. Yoksa iptal sayılan
  hesap yeniden gider, kart ikinci kez çekilirdi.
  Eşleştirme bozuk derse (73, 74) sepet hiç kapanmaz: yanıt satış hakkında değil, müşteri cihazda ödemiş olabilir
  (yeniden gönderim kartı ikinci kez çekerdi). Sorgu eşleştirme mesajıyla hata verir ("Son hata"da "Yeniden
  eşleştir"), eşleşince sonuç gelir (hata dönen satışın belge sorgusunda da: eşleşince sonuç sorgusu belgeyi ya da
  kesinleşen "satış yok"u okur). Kapanan sepetin sonucunda cihazın ham yanıtı saklanır: gerçek cihazın "satış yok"
  kodu oradan öğrenilir.
- **İptal**: satış cihazın ekranındayken AsilPOS'tan silinmez, cihazda vazgeçilir. Ekranda değilse AsilPOS cihaza
  sorar: ödenmişse sonuç işlenir; ödenmemişse cihazın boşta olduğu aynı yolla görülür, bir kez daha sorulur ve cihazda
  silinecek bir şey yoktur. Cihaza ulaşılamazsa ya da boşta olduğu görülemezse yetkili onayıyla
  AsilPOS'ta iptal sayılır (§7, `okc.force_cancel`). AsilPOS cihaza iptal (`/CancelSale`) göndermez: belgenin
  anlamı belgesiz.

### 8.3 Temkin kuralları (para yolu tahminle kurulmaz)

- Satış kaydı tanınmayan **hatasız** yanıt ödendi sayılmaz; sonuç sorulur. Hatasız ama satış kaydı yoksa sepet
  bekler. Hata dönen ama satış kaydı olmayan sorgu sepeti ancak aynı kodla en az 15 sn arayla iki kez gelirse ve cihazın
  boşta olduğu görülürse kapatır (vazgeçildi; §8.2 Sonuç); eşleştirme reddi (73, 74) hiç kapatmaz, hata dönen satışın belge sorgusunda da.
  Eşleştirme bozukken elle iptal de cihaza ulaşılamamış gibi yalnız yetkili onayıyla yapılır (`okc.force_cancel`):
  sepetin cihazda ödenip ödenmediği bilinmez.
- Anlamı belgelenmemiş ödeme tipi (1 ve 2 dışı: yemek kartı, havale...) tahminle bir türe yazılmaz: ödemesi
  AsilPOS'a işlenmez, sepet eksik ödenmiş sayılır (`okc.underpaid` alarmı), kalemler yeniden gönderilmez; kalanı
  yönetici doğru türle kasadan alır.
- Belge kesilmişse (`InvoiceNo` ya da etkin ödeme var) hata dönen yanıt da ödendi sayılır (ör. yazıcı hatası).
- Cihazın ham yanıtı sepetin sonucunda (`fiscal_receipts.result.raw`) saklanır; ilk gerçek satıştan sonra alan
  adları buradan doğrulanır.

#### Sahada deneme listesi (gerçek cihazla; simülatör bunları göstermez)

Güncellemeden sonra Marina'da bir kez, gün açıkken ve tezgâhta müşteri yokken:

1. **Kart reddi:** küçük tutarlı bir adisyonu Pavo'ya gönderin, cihazda kartı reddettirin (bakiyesiz ya da yanlış PIN).
   Adisyonda "Cihazda ödeme bekleniyor" en çok ~20 sn kalmalı, sonra açılmalı ve yeniden gönderilebilmeli. Açılmazsa
   Yönetim › Yazarkasa POS › Son hata'daki kodu not edin (cihazın "satış yok" kodu belgesiz; `failConfirmMs` 15 sn).
   "Cihaz satışın sonucunu vermiyor" yazıyorsa Bağlantıyı dene'nin ödeme araçlarını listeleyip listelemediğini de not edin:
   sepet ancak cihaz o soruyu yanıtlayınca kendiliğinden kapanır.
2. **Vazgeçme:** gönderip cihazda iptal edin: adisyon hemen açılmalı.
3. **Bağlantı kesintisi:** gönderip cihazın ağ kablosunu ya da Wi-Fi'sını 30 sn kesin, kartla ödeyin, bağlantıyı geri
   verin: ödeme AsilPOS'a bir kez düşmeli (ikinci tahsilat yok), adisyon kapanmalı.
4. **Gün sonu kâğıdı:** gün sonunda fiş yazıcısını kapalı tutun; açınca Yönetim › Yazarkasa POS › Gün sonu (banka) ›
   **Kâğıdı yeniden bas** AsilPOS Z'sini ve banka kıyasını basmalı.

Biri beklendiği gibi değilse ekranın fotoğrafını ve saati not edin; cihazın kodu Yönetim › Yazarkasa POS › Son hata'da
ve sepetin sonucunda (ham yanıt saklanır) görünür.

### 8.4 Kaynaklar ve Pavo'dan istenecekler

Pavo'nun belge sitesi (docs.pavopay.dev) projeye özel ve kapalı. Doğrulanan: REST bağlantı kuralları ve eşleştirme
(Pavo'nun REST sayfasının Ağustos 2026 kaydı); satış kaydının biçimi (Pavo'nun satış API'sinin yanıt modeli, bir
entegratörün açık kodu); banka gün sonu (`/PerformEOD`, `/PrintEODCopy`) ve hata kodları (Pavo'nun REST paketi
"BKM TechPOS 509 REST V39", örnek istek ve yanıtlarıyla). Entegratör kodundan, belgesiz: `/CompleteSale` ve
`/GetSaleResult` uç adları ve satış gövdesi, `MainDocumentType: 1`, `KDV{oran}` grup kodu, N86'da port. Pavo'dan
(info@pavo.com.tr, 0850 611 04 44) istenecekler:

1. N86 / PavoPay (VUK 507) REST belgesine erişim (docs.pavopay.dev) ve hata kodları.
2. `/CompleteSale` ve `/GetSaleResult` yanıtının tam biçimi; `PaymentTypeId`, `MainDocumentType`, `TaxGroupCode` ve
   belge türü değerlerinin listesi (`KDV1` ve `KDV0` grubu var mı; yoksa %1'lik ürün nasıl satılır).
3. Kesilmiş belgenin iptali ve iadesi (e-Arşiv iptali) ve AsilPOS'a nasıl bildirildiği.
4. Bulut kanalı için App Token (kafenin PavoPay API anahtarıyla kullanılır) ve bulutta kalemli satışın seri no ile
   cihaza gönderilmesi.
5. Masada ödeme (cihazın açık hesap listesi) desteği.
6. Banka gün sonunun VUK 507 cihazında (N86) da aynı uçla alındığı; boş batch'te gün sonunun yanıtı.
7. Cihaza tanımlı KDV gruplarını (kod, oran, bağlı faaliyet kodu) okuyan uç ve biçimi. Belgede görülmedi. Yönetim ›
   Yazarkasa POS › **KDV gruplarını cihazdan oku** (0.138.0) üç adı sırayla sorar (`/TaxGroups`, `/GetTaxGroups`,
   `/TaxGroupList`; `KDV_GRUBU_UCLARI`, server/okc/pavo.ts). Adlar kalemin `TaxGroupCode` alanından **türetildi, kaynağı
   yok**. İstek yalnız yönetici düğmeye basınca, gövdesiz (yalnız zarf) gider; N86 bilmediği uca gövdesiz HTTP 404 döner.
   Yanıt olduğu gibi gösterilir, satışın grubu (`KDV{oran}`) buna göre kendiliğinden değişmez. Ucun gerçek adı öğrenilince
   liste onunla değişir. Test: `tests/pavo-kdv-grup.test.ts`.
8. **Kod 224** (§8.7): cihazda tanımlı faaliyet kodları ve her birinin KDV oranları; denetim harici satışta ve cihazın kendi
   ekranında aynı mı, yalnız ana faaliyet koduna mı bakıyor. Satış isteğinde faaliyet kodu (NACE) alanı olduğunu gösteren bir
   kaynak yok; varsa adı, yeri ve biçimi.

### 8.5 Gün sonu (banka)

Kartla alınan ödemeler bankada bir "batch"te birikir; cihazın banka gün sonu batch'i kapatır ve para hesaba geçer.
Gün sonundan sonra o işlemler cihazda iptal edilemez, yalnız iade edilir. AsilPOS bunu kendi gün sonuna bağlar ama
**ona bağımlı kılmaz**: AsilPOS günü önce kapanır (tek işlem, Z yazılır), cihaz gün sonu ardından arka planda başlar
(`deviceEndOfDay`, `server/okc/service.ts`; elle ve otomatik gün sonu ikisi de). Cihaz yanıt vermese, hata dönse ya da
hiç bağlı olmasa da gün kapalı kalır.

- **İstek** (`/PerformEOD`): `useSummary: true`, `print: true` (cihaz kendi gün sonu slibini basar; gün kapanınca da
  elle de, sahibin isteği), `receiptImage: false`, `printData` kapalı (slip görüntüsü, JSON ve metin istenmez).
  `POST /api/okc/eod` gövdesinde `print: false` yalnız o istekte slipi kapatır (arayüzde yok). Yanıt en çok 3 dk
  beklenir; süre boyunca cihaz meşgul sayılır, yeni satış "Cihazda gün sonu sürüyor" diye reddedilir; bekleyen sepet
  sorgulanmaz (cihaz satışı hatayla bitirdiyse de belge sorgusu gün sonunun arkasında kuyruğa girmez: yanıt saklanır,
  gün sonu bitince sorulur), iptali 409 `okc_busy` alır (cihaz meşgul ama ulaşılabilir: "ulaşılamadı, AsilPOS'ta iptal
  say" yoluna düşmez). Kasa da meşgul sayılır (`server/lib/mesgul.ts`; `GET /api/kasa/guncelleme-durumu` ayrıca
  `eod: true` der): güncelleme gün sonu bitmeden kurulmaz, sunucu yeniden başlayıp sonucu belirsiz bırakmaz. Gün
  kapalıyken güncelleyicinin beklediği tek meşguliyet budur (`guncelle.mjs` `installDecision`; en çok 3 dk, 5 dk'da bir
  yeniden sorar): bekleyen sepet gün kapalıyken de kalabildiğinden (site siparişi) kurulumu süresiz tutmaz.
- **Kâğıt**: cihazın slibi her gün sonunda (yukarıda). Yönetim › Yazarkasa POS › "Gün sonu kâğıdı fiş yazıcısından da
  çıksın" (`okcPavoEodFis`, varsayılan açık) yalnız fiş yazıcısını yönetir: açıkken fiş yazıcılı kasa ekranı (Pavo
  bağlı; ödeme sonrası nüsha ayarlarından bağımsız) `POST /api/okc/eod/slip` (`odeme.al`) ile son başarılı gün sonunun kâğıdını alır (batch başına bir kez, ilk soran
  ekrana; 12 saatten eskisi basılmaz) ve önce kapanan günün AsilPOS Z'sini, sonra bankalar, toplam ve Pavo - AsilPOS
  kart kıyasını basar. Kıyas kayıt kâğıdı olduğundan kör kasada da basılır; Z kasa uçlarının kuralıyla gider
  (`server/lib/kor-kasa.ts`): kasa rakamlarını görmeyene hiç (`z: null`, kâğıt yalnız banka kısmıyla), maliyet yetkisi
  olmayana personel tutarları gizli.
  Kâğıt ilk soran ekrana verildiği anda "basıldı" sayılır: yazıcı o an kapalıysa ya da kâğıt bittiyse Yönetim ›
  Yazarkasa POS › Gün sonu (banka) › **Kâğıdı yeniden bas** (`POST /api/okc/eod/slip` `{ again: true }`, `kasa.gun`)
  son başarılı gün sonunun kâğıdını yeniden verir: ayardan bağımsız, bir haftaya kadar, Z aynı kuralla; batch'i
  "basılmadı" yapmaz (kasa ekranları ikinci kez basmaz).
- **Göndermeden önce** (cihaz meşgul işaretliyken, araya satış girmez): cihazın son gün sonu `/PrintEODCopy` ile
  okunur (`print: false`) ve denemenin **tabanı** olur (`prevBatchNo`, `prevBatchFrom`: `cihaz`; cihazda kayıtlı gün
  sonu yoksa `bos`; uç yanıt verip özet vermezse AsilPOS'un bildiği son batch, `lafpos`: saklanan değer eski adla). "Özet vermedi" yalnız uç
  yoksa (HTTP 404, 405, 501) ya da başarılı yanıtın gövdesi boşsa (2xx) sayılır (`eodCopyUnavailable`); cihazın iç
  hatası (HTTP 500, 503...) kopya yok sayılmaz. Cihaz bu soruya yanıt vermezse (bağlantı, zaman aşımı) ya da iç hata
  verirse gün sonu **gönderilmez**: sonuç `failed` ("gün sonu gönderilmedi"), yeniden
  denenebilir. Ardından "sürüyor" kaydı yazılır (`running`, yönetimde "Sürüyor"); süreç gün sonu sürerken kapanırsa
  açılışta (`startJobs` › `recoverDeviceEod`) `unknown` olur ve alarm düşer.
- **Ne zaman atlanır** (bilgi kaydı `okc.eod`, sonuç `skipped`): Pavo bilgileri eksik, kurulum (eğitim) modu, cihaz
  eşleştirilmemiş, cihazda süren satış var, ya da "Gün kapanınca cihazda gün sonu al" kapalı (`okcPavoAutoEod`;
  yalnız otomatik denemede). Otomatik denemede ayrıca: son sonuç ya da bu günün sonucu belirsiz / sürüyor ("önce
  Doğrula", `okc_eod_unknown`), ya da bu gün için gün kapandıktan sonra cihaz gün sonu zaten alınmış
  (`okc_eod_done`). Yeniden açılan gün aynı kimlikle kapanır: ikinci `/PerformEOD` kendiliğinden gitmez, gerekirse
  elle alınır. Gün açıkken elle alınan gün sonu kapanışın gün sonunu engellemez (sonraki kart işlemlerini o kapatır).
  Atlanan deneme belirsiz ya da süren sonucu ve aynı günün sonucunu ezmez. Bağlantı Pavo değilse hiçbir şey yazılmaz
  (Pavo'suz kurulumda her gün sonunda kayıt gürültü olurdu).
- **Kapanış ekranına karar** (1 Aralık 2026): kasa ekranı eskiden yalnız bağlantının Pavo olmasına bakıp kart slibi satırını
  gizliyor ve "Pavo alacak" diyordu; yukarıdaki durumlarda gün sonu gitmeyecekken slip istenmiyordu. Açılış verisi
  (`bootstrap`) Pavo bağlıyken ve gün açıkken sunucunun kararını taşır: `integrations.okc.autoEod` (boolean: gün şimdi
  kapanırsa otomatik deneme gidecek mi; `autoEodExpected` ile aynı engeller, cihazın geçici "meşgul" hali sayılmaz, çünkü
  kapanışa dek değişir ve açılış verisi titremesin) ve `false` iken `autoEodReason` (kısa neden: ayar kapalı, kurulum modu,
  cihaz eşleşmemiş, önceki gün sonu belirsiz, bu gün için gün sonu zaten alınmış). Yalnız ekleme: gün kapalıyken, Pavo
  dışında ve eski sunucuda alan yok; eski istemci yok sayar. Ekran kart satırını gizlemeyi ve "Banka gün sonunu Pavo alacak"
  metnini yalnız `autoEod === true` iken yapar; değilse (ya da alan yoksa) kart satırı görünür ve "Pavo gün sonunu bu gün
  kendiliğinden almayacak; cihazdan elle alın ve slibi yazın" ile neden yazar. Beko (Token) metinleri değişmez. Cihaz gün
  sonu olayı (`okc.eod`) açılış verisini yeniletir (belirsiz sonuç doğrulanınca karar güncellenir).
- **Sonuç** (`sync_state` `pavo.eod.<gün kimliği>` ve `pavo.eod.last`): yalnız özet. Batch no, cihaz saati
  (`gg.aa.yyyy ss:dd`), genel toplam (TL satırı, kuruş; "1.234,56 TL" `parseTL` ile), banka başına ad, işlem sayısı ve
  toplam, AsilPOS günün kart toplamı (Z'nin kart alanı ve kartla alınan bahşiş). Kart numarası, işlem dökümü, işyeri
  ve vergi bilgisi, slip **saklanmaz**. Durum: `ok` alındı · `failed` cihaz alamadı (ör. 5085 "Günsonu alınamadı",
  bağlantı kurulamadı) · `unknown` istek gitti ama yanıt gelmedi (zaman aşımı, bağlantı koptu) ya da özetsiz yazıcı
  hatası (5066-5072): gün sonu alınmış olabilir · `running` sürüyor · `skipped` denenmedi. Özeti olan yanıt hata
  taşısa da alındı sayılır. Bir günün başarılı gün sonları ezilmez: günün kaydı öncekileri `earlier`'da (batch no,
  cihaz saati, toplam, deneme anı, gün kapalı mıydı) taşır.
- **Denetim kaydı** `okc.eod`: alındıysa bilgi; cihazın genel toplamı AsilPOS'un kıyas tutarından farklıysa uyarı
  (cihazda AsilPOS dışı ya da başka güne ait kart işlemi, başka cihazda alınan kart ödemesi); alınamadı ve belirsiz
  alarm. Gün kapanınca alınamayan ya da belirsiz kalan gün sonu patronun telefonuna da bildirilir (`afterDeviceEod`;
  kasadan, uzaktan ve otomatik gün sonunda). Kıyas tutarı (`dayCardKurus`) günün ilk gün sonunda kapanmış günün kart
  toplamı; aynı günün sonraki gün sonunda önceki gün sonundan (`dayCardSinceBatch`) sonra alınan, iade edilmemiş kart
  ödemeleri (bahşiş dahil).
- **Yeniden deneme kendiliğinden yapılmaz.** Belirsiz sonucun üstüne ikinci gün sonu, bankada boş ya da yanlış batch
  açar. Yönetim › Yazarkasa POS › Gün sonu (banka):
  - **Cihazda gün sonu al** (`POST /api/okc/eod`, `kasa.gun`): onay sorulur; ayar kapalı olsa da çalışır. Son
    kapanan günün denemesi alınamadı ya da atlandıysa bu onun yenisidir ve o güne yazılır (ertesi sabah gün açılmış
    olsa da); değilse açık güne, yoksa son kapanan güne. Son sonuç belirsizse önce doğrulama ister (409
    `okc_eod_unknown`; cihaz doğrulamaya da yanıt vermiyorsa gövdede `force: true` bu korumayı yalnız o istek için
    aşar, arayüzde yok). Cihazın hatası 502 (`pavo_eod`, belirsizse `pavo_eod_unknown`).
  - **Doğrula** (`POST /api/okc/eod/verify`, `kasa.gun`): cihazın son gün sonu `/PrintEODCopy` ile sorulur
    (`batchNo` yok: son gün sonu; Pavo'da bu ucun varsayılanı slip basmak olduğundan `print: false` açıkça gider).
    Son deneme alınamadı, belirsiz ya da atlandıysa ve cihazdaki gün sonu ondan sonraysa (`eodAfter`: batch no
    tabandan büyük, taban `bos` ise her batch; cihaz saati okunabiliyorsa denemeden en çok 6 dk önce, daha eskisi
    cihazın menüsünden önceden alınmıştır; taban bilinmiyorsa cihaz saati karar verir) sonuç "alındı" olur, tutarlar
    cihazınki. Taban gönderimden hemen önce cihazdan okunduğu için menüden önceden alınmış gün sonu bu denemenin
    sonucu sanılmaz. Açılışta belirsize dönen "sürüyor" kaydı da böyle doğrulanır.
    Cihazın menüsünden alınan gün sonu da böyle AsilPOS'a işlenir. Belirsiz deneme cihazda karşılık bulamazsa
    "alınamadı" olur ve yeniden denenebilir. 5075 "Batch bulunamadı": cihazda kayıtlı gün sonu yok (belirsiz deneme
    de alınmamış sayılır).
- **Kör kasa**: son sonuç `GET /api/okc/status` › `pavo.eod`'da; kasa rakamlarını görmeyen (`kasa.rakam` ya da
  `rapor.gor` yok) durum, batch no ve işlem sayılarını görür, tutarları görmez (`amountsHidden`). Kullanıcısız durum
  (Genel bakış › Sistem sağlığı) tutar taşımaz.
- **Testler**: `tests/pavo.test.ts` (sahte cihaz `tests/fake-pavo.ts`: kartla alınan ödemeler açık batch'e girer;
  `eodMode` `ok`, `fail` 5085, `silent` gün sonu alınır ama yanıt gelmez, `drop` istek işlenmez ve yanıt gelmez;
  `eodDelayMs` yanıtı geciktirir; `menuEod` cihazın menüsünden gün sonu; `saleResultReply` sonuç sorgusunu isteğin
  reddiyle yanıtlar, ör. 73). Bekleme süreleri `pavoTiming.eodMs` ve `eodCopyMs` (taban ve doğrulama) ile kısalır;
  testler "satış yok" okumasını `failConfirmMs: 0` ile ilk okumada kesinleştirir (süreli hâlinin ayrı testi var).
  Testler yeni gün için bugün kapanan günleri geçmiş tarihe alır (bir iş gününe tek Z).

### 8.6 Yemek kartı (Kasım 2026)

Aşağıdaki yalnız POS cihazından alınan yemek kartı içindir (Yönetim › Ödeme türleri › Tahsilat yolu "POS’tan");
cihaz dışında (telefondan) alınan yemek kartı Pavo'ya gitmez (§10, §10.2).

Pavo'nun belgesi yalnız nakit (1) ve kartı (2) tanımlar; yemek kartlarının ödeme aracı no'su cihazdan cihaza değişir ve
belgesizdir. AsilPOS tahmin etmez, cihazın kendi listesini (`/PaymentMediators`, "Bağlantıyı dene") okur ve yemek kartı
ödeme türlerini **adıyla** eşler (`shared/yemek-karti.ts` › `pavoMealMap`: "Multinet", "Sodexo"/"Pluxee",
"Ticket"/"Edenred", "Setcard", "Metropol"); eşleme Yönetim › Yazarkasa POS › **Yemek kartları cihazda** kartından elle
de değişir (`okcPavoMediatorMethods`: araç no → ödeme türü).

- Kasada eşlenmiş yemek kartı seçilip "Ödemeyi al"a basılınca sepet `PaymentInformations` (`Mediator` = aracın no'su)
  ile gider, cihaz o araçla açılır ("Ödeme türü cihazda hazır gelsin" açıkken). Eşlenmemiş yemek kartı cihaza gitmez,
  AsilPOS'a yazılır (`deviceRoute`: `mealOnDevice`, `boot.integrations.okc.mealMethods`).
- Cihazın yanıtındaki eşlenmiş araç yemek kartı ödemesidir (`readSale`: `operatorId` = aracın no'su) ve eşlenen türe
  (Multinet...) yazılır; eşlenmemiş araç bugünkü gibi tahminle işlenmez (§8.3).
- "Pavo'yu kur" (tek düğme) ve "Bağlantıyı dene" listeyi okur, saklar (`pavo.mediators`) ve boş eşlemeyi kendiliğinden
  doldurur.

### 8.7 Kod 224: Pavo bir KDV oranını reddediyor (29 Aralık 2026)

**Olay (Marina).** Cihaz, AsilPOS'tan gelen %10'lu satışı "NACE faaliyet kodunuza göre %10.0 KDV ile satış yapamazsınız."
(kod 224) ile reddediyor; %20'li satış geçiyor. Bir gün önce gün sonuna kadar %10 aynı kasadan geçti.

**Aynı gün saat 13.44'te %10'luk satış yeniden geçti;** kasa 0.136.0'daydı. Neyin değiştiği bilinmiyor.

**Bilinen**
- Kasanın isteği değişmedi: 0.80.0'dan 0.136.0'a 52 sürümün cihaza gönderdiği her şey (eşleştirme, `/Ping`, ödeme araçları,
  satış, sonuç sorgusu, gün sonu) sahte cihazda birebir aynı. Cümle kodda geçmez, cihazdan gelir.
- **Denetim Pavo'nundur.** Aynı kalıptaki cümleyi başka bir kasa programının kullanıcıları da alıyor: DİA'nın satış ekranından %0
  KDV'li satışta "NACE faaliyet kodunuza göre (351+ istisna olmayan diğer) istisnalı satış yapamazsınız". DİA'nın yanıtı: önce
  işletmenin o oranla satış hakkı var mı bakılır; varsa faaliyet koduna göre tanımlama için Pavo ile iletişime geçilir
  ([DİA, Pavo bölümü, 19. soru](https://www.diaakademi.com/bilgi-bankasi/okc-yazar-kasa-pos-sss/)). Satış isteğimizde eksik alan
  olduğunu gösteren bir kaynak yok.
- Eşleştirme kaldırılınca cihaz kendi ekranından %10 ile satıyor; yeniden eşleştirince AsilPOS'un %10'u yine 224. Denetimin iki
  yolda neden ayrıldığını Pavo söyleyecek.
- Adres araması (0.134.0) nedeni değil: kasa başka bir Pavo'ya geçse o cihaz her satışı seri no hatasıyla reddederdi
  (`tests/pavo-takip.test.ts`).

**Bilinmeyen:** cihazda hangi faaliyet kodlarının tanımlı olduğu, harici satışta yalnız ana koda mı bakıldığı, denetimin neden o
gün başladığı ve %10'un neden yeniden geçtiği.

**Alanlar için bulunan kaynaklar.** Pavo'nun belgesi kapalı. Aynı mevzuata (VUK 507) göre çalışan iyzico'nun herkese açık belgesi
aynı alan kümesini kullanır; iki sistemin aynı tabandan geldiği **çıkarımdır**, belgede yazmaz.

| Bizim alanımız | iyzico'daki karşılığı ve anlamı |
|---|---|
| `MainDocumentType: 1` | `saleDocumentType`: "Belge tipi. E-Fatura için 1"; başka değer yazmaz |
| `IsGeneric: false` | `generic`: "Genel ürün bilgisi", örneği false |
| `UnitCode: C62` | `unitCode`: zorunlu; C62 adet, KGM kilogram |
| `TaxGroupCode: KDV10` | `taxGroupCode`: "KDV grubu kodu", zorunlu; örnekleri KDV10 ve KDV20 |
| `RefererApp`, `RefererAppVersion` | `saleAppName`, `saleAppVersion`: satış uygulamasının adı ve sürümü |
| `PaymentInformations` | `paymentType`: CARD ya da CASH |

Kaynaklar: [satış ve sorgulama](https://docs.iyzico.com/urunler/fiziki-pos-1/terminal-api-entegrasyonu/app-to-app/vuk-507/satis-ve-islem-sorgulama.md),
[ödeme servisleri](https://docs.iyzico.com/urunler/fiziki-pos-1/terminal-api-entegrasyonu/cloud-to-app/vuk-507-servisleri/odeme-ve-islem-servisleri.md),
[hata kodları](https://docs.iyzico.com/urunler/fiziki-pos-1/terminal-api-entegrasyonu/hata-kodlari.md). **Hiçbirinde satış
isteğinde faaliyet kodu alanı yok, 224 de yok.** Pavo'nun sayfası yalnız iki harici satış yolu olduğunu söyler
([harici satış](https://www.pavo.com.tr/en/harici-satis-entegrasyonu)). Başka kasa programları KDV oranını cihazdan okunan KDV
kimliğiyle eşler ([Bilnex](https://bilgibankasi.bilnex.com.tr/bilgi-bankasi/pavopay-uygulamasi-entegrasyonu-pavo-n86-pavo-un20-pavo-n96-pavo-n6-pavo-ct20/)).

**Kasada**
- Kasiyer "Pavo bu satışı reddetti; yöneticiye haber verin" görür, altında cihazın sözü. "Fiş kesilmedi, para çekilmedi" yalnız
  cihaz sorulup belge olmadığı görülünce yazılır (`reddinSonucu`). Belge çıkarsa sepet bekler.
- Yönetim › Yazarkasa POS kartı ve Genel bakış satırı: ilk ret, son başarılı satış, geçen oranlar, ürün sayısı, adımlar ve
  Pavo'ya gönderilecek metin (`pavoyaOkunacak`, shared/pavo-kdv-ret.ts). Kayıt tutulmaz, sepetlerden çıkarılır
  (server/okc/kdv-ret.ts); o oranla ilk satış geçince kalkar. Patrona günde en çok bir bildirim.
- Sahibin iki adımı: işyerinin vergi dairesindeki faaliyet kodlarında yeme-içme var mı bakar, yoksa mali müşaviriyle ekletir;
  sonra Pavo desteğine cihazın seri numarasıyla 224'ü ve cihazda tanımlı faaliyet kodlarını sorar (hazır metin ve tam yanıtla).
  Yeniden eşleştirmek Marina'da çözmedi, adım değildir. Geçici yol: bağlantıyı Kapalı yapıp fişi cihazda elle %10 ile kesmek.
- Ret sürerken ürünün oranını değiştirmek engellenmez, uyarılır. Ret bitince oranı geri alınmamış ürünler listelenir.

**Yapılmaz:** satış isteği bu ret için değiştirilmez: %10'lu kalem %20 ile gönderilmez, KDV grubu değiştirilmez, belgede
görülmeyen alan gönderilmez. GİB'in 555 kodu (KDV oran kontrolüne tabi olmayan satışlar) yansıtma ve demirbaş gibi işler
içindir, bu denetimi aşmak için kullanılmaz. İşyerinin adı, vergi no'su, faaliyet kodu ve cihazın seri no'su depoya yazılmaz.
**Pavo bir alan isterse yeri:** `PavoSale` / `PavoSaleItem` (server/okc/pavo.ts) ve `pavoSale` (server/okc/providers/pavo.ts).
Test: `tests/pavo-kdv-ret.test.ts`.

### 8.8 Bilgi fişinin yerine gelen belgeler (VUK 598, 1 Ocak 2027)

VUK 598 (Resmî Gazete 24 Kasım 2026, 33440) bilgi fişini 1 Ocak 2027'de kaldırır; yerine Tahsilat Belgesi ve Yemek Kartı Ödeme Belgesi
gelir (kaynaklar ve üreticilere sorulacaklar docs/KALANLAR.md §3). Cihaz ancak güncellenince yeni adı verir, güncellenmemişi eskisini.

- **Pavo** belgenin adını yanıtta verir (`FinancialDocuments[].Type`). Kasa türü o addan çıkarır (`docKindOf`; büyük harfle ya da Türkçe
  harfsiz yazılmış da olur): `bilgi_fisi`, `tahsilat_belgesi`, `yemek_karti_belgesi`, `e_arsiv`, `e_fatura`, `okc_fis`. Tanınmayan ad `belge`
  olur ve öyle yazılır; başka bir belgenin adı yazılmaz. Pavo'nun vereceği tam adlar henüz bilinmiyor: ad "tahsilat" ya da "yemek" sözünü
  içeriyorsa tanınır.
- **Token** belge adı göndermez: yemek kartı kalemi varsa kasa `bilgi_fisi` yazar. Token'ın yanıtı gelene dek ad değişmez.
- Tür yalnız yazı seçer: adisyondaki yazarkasa satırı, ödemenin notu, işlem geçmişi ve Yönetim › Yazarkasa POS'taki belge listesi. Kasanın bastığı
  kâğıtta Pavo'nun belge adı yazmaz (yalnız belge numarası; adı fiş numarası veren cihazda yazılır). Cihaza giden istek, para, KDV ve ödeme türü
  aynıdır. Adlar iki dilde `shared/belge-turu.ts` ve `shared/dil`'de, Yönetim'in listesininki `OkcAdmin.tsx`'te; yeni tür eklenince derleme üçünü de ister.
- Yanıtta ad yoksa ya da belge listesi boşsa "belge" yazar (0.143.2'den önce e-Arşiv). Gerçek cihazın `Type.Name`'i henüz görülmedi: ilk satışın ham
  yanıtından (`fiscal_receipts.result.raw`) not edilir.
- Daha eski sürüme dönülürse kayıtta yeni tür kalır; eski sürüm adisyonda ona "e-Arşiv" yazar.

## 9. Token kablolu (TokenX Connect Wire, Kasım 2026)

Beko 300TR ve X30TR kasa bilgisayarına kabloyla bağlanır (300TR: beşikteki RS232-USB entegrasyon kablosu; X30TR: soldaki
Type-C). Token'ın belgesi: developer.tokeninc.com › X Platform › Token X Connect Wire (Genel Tanıtım, Geliştirici
Dokümanı, Banka / Yemek Uygulamaları, Sık Sorulan Sorular). Kod: köprü `server/okc/token-kablo-kopru.ts`, yönetici
`token-kablo.ts`, kurulum `token-kablo-kurulum.ts`, saf kararlar `token-kablo-plan.ts`, AsilPOS'a bağlanışı
`token-kablo-servis.ts`, sağlayıcı `providers/tokenkablo.ts`; ekran `src/pages/admin/OkcKurulum.tsx`. Testler
`tests/token-kablo.test.ts` (sahte köprüyle uçtan uca), `tests/yemek-karti.test.ts`.

### 9.1 Nasıl çalışır

- Token'ın kütüphanesi (IntegrationHub.dll, C#; içindeki yerel kütüphane x86) yalnız Windows'ta çalışır. AsilPOS onu
  **ayrı süreçte** yükler: 32 bit Windows PowerShell, C# köprüsünü açılışta kendisi derler (Add-Type); ek program
  kurulmaz. Köprü AsilPOS'la satır satır konuşur (komut: `kimlik<TAB>komut<TAB>base64 gövde`; yanıt ve olaylar JSON
  satırı). Kütüphane çökse de kasa sunucusu düşmez; köprü 3 sn, 10 sn, 30 sn, sonra dakikada bir yeniden başlar.
  Kütüphane hiç yüklenemiyorsa (Visual C++ yok, DLL bozuk) yeniden denenmez, neden ekranda kalır.
- **Kablo takılınca** köprü cihazı bildirir (mali no: X30TR `AV…`, 300TR `AT…`); AsilPOS kısımları ve ödeme
  uygulamalarını okur (`getFiscalInfo`; Token'a göre her bağlantıda zorunlu) ve modeli (`getActiveDeviceIndex`).
  Sonra kendiliğinden (`kabloPlan`, ayar `okcTokenKabloOto`, varsayılan açık):
  - **Bağlantı:** Kapalı'dan her zaman, eğitim cihazından gün açık değilken Token kabloluya geçer (açık eğitim gününe
    gerçek fiş karışmaz; neden kartta görünür). Pavo ya da Token bulut seçiliyse dokunulmaz.
  - **KDV → kısım:** cihazda olmayan ya da oranı tutmayan kısım cihazdakiyle değişir, tutan kalır. Oran
    `kisimOrani` ile okunur; cihazda oranı tutan kısım yoksa o oran eşlemeden düşer (§9.4).
  - **Yemek kartı:** kanalı bilinen ödeme türleri cihazdaki uygulamasına eşlenir (Token'ın belgeli operatör no'ları:
    Edenred 1001, Multinet 1002, Setcard 1003, Pluxee/Sodexo 1004, TokenFlex 1005, Metropol 1006); elle eşleme korunur.
  - Değişen her şey denetim kaydına (`okc.settings`) yazılır.
- **Satış:** sepet bulutla aynı biçimde (kuruş, adet x1000, KDV x100, kısım no) `sendBasket` ile gider; bulutun liste
  alanları (masa adı, filtre, webhook) gitmez (`wireBasket`). Kasada seçilen tür sepetle gider ("Ödeme türü cihazda
  hazır gelsin", `okcTokenOdemeSecili`, varsayılan açık): nakit `type 1` (cihaz fişi hemen keser), kart `type 3`, yemek
  kartı `type 7` ve kartın `operatorId`'si (cihaz o yemek kartı uygulamasını açar, bilgi fişi keser; cihaz dışında alınan
  yemek kartında yalnız uygulaması cihazda yokken, fiş işlem başlatmadan kesilir: §10). Tutar sepetin
  toplamı; bölünmüş ödeme cihazda yapılır.
- Kütüphane `0` dönerse ya da cihaz 9 tipli paket yollarsa (300TR satış ekranında değil, X30TR'de kablolu uygulama açık
  değil) sepet hataya düşer, adisyon kilitlenmez, kasiyer nedeni görür. Yanıt gelmezse sepet bekleyen kalır.
- **Sonuç** cihazdan geri çağrıyla gelir (3 tipli paket; biçim bulutun satış sonucuyla aynı: `status` 0 ödendi, -1
  vazgeçildi, 99 fiş iptal; `paymentItems`, `zNo`, `receiptNo`) ve hemen adisyona işlenir (`kabloSale` → `applyResult`);
  sorgu döngüsü de aynı sonucu okur. Durum sorgusu yoktur: kablo koptuysa cihaz, bağlantı gelince sonucu yeniden yollar.
- **İptal:** kablolu protokolde sepet cihazdan silinmez. Satış cihazın ekranındaysa kasiyer cihazda vazgeçer (sonuç
  "vazgeçildi" gelir). Cihaz bağlı değilse sepet yalnız yetkili onayıyla AsilPOS'ta iptal sayılır (`okc.force_cancel`).
- Yalnız kasada ödeme: cihaz açık hesap listesi tutmaz (masada ödeme seçilemez, 409 `okc_mode`).

### 9.2 Kurulum (tek düğme)

Kasa bilgisayarına AsilPOS'u kurmak yeter; gerisini Yönetim › Yazarkasa POS › Token kablolu › **Kurulumu yap** yapar
(`POST /api/okc/token-kablo/kur`, arka planda; adımlar kartta canlı; son adım fiş yazıcısı). Kasa sunucusu SYSTEM olarak çalıştığı için
(Görev Zamanlayıcı, `asilpos.nsi`) kurulumlar onay penceresi açmadan sessiz yapılır; dosyalar
`C:\ProgramData\LafPOS\token-kablo`'da:

1. **Visual C++ çalışma kitaplığı (x86)** yoksa Microsoft'un kalıcı adresinden (`aka.ms/vs/17/release/vc_redist.x86.exe`)
   indirilir; Microsoft imzası geçerliyse `/install /quiet /norestart` ile kurulur.
2. **Token kütüphanesi** (IntegrationHub.dll v2.5.5) Token'ın açık örnek projesinden sabit commit ve SHA-256 ile
   indirilir (`HUB_DLL`); özet tutmazsa yazılmaz.
3. **Köprü** başlar.
4. **Cihaz** 20 sn beklenir. Görünmezse iki modelin sürücüsü de kurulur (bir kez), köprü yeniden başlar, 45 sn daha
   beklenir. Sürücüler Token'ın sürücü kurulum aracından (v2.9.3, sabit SHA-256) gelir ama **araç çalıştırılmaz**: araç
   pencereli bir sihirbazdır, komut satırı okumaz ve kasa sunucusunun görünmez oturumunda (SYSTEM) hiç kapanmaz (28
   Kasım 2026'ya kadar böyle çalıştırılıyordu; adım "Cihaz görünmedi; Token sürücüsü kuruluyor"da kalıyor, sürücü hiç
   kurulmuyordu). Aracın içindeki iki kurucu dosyadaki yerinden alınır, her biri kendi SHA-256'sıyla doğrulanır
   (`DRIVER_TOOL.parts`):
   - **X30TR (libusbK):** Token'ın wdi-simple'ı argümansız, pencere açmadan çalışır; sürücü deposuna koyduğu .inf'ler
     `pnputil /add-driver … /install` ile kurulur.
   - **300TR (FTDI):** FTDI'nin kendi kendini açan paketindeki zip'ten `ftdibus.inf` ve `ftdiport.inf` pnputil ile kurulur.

   İki arşiv de sunucuda açılır (`unzip`), Windows'un `Expand-Archive`'i ile değil: o komut Token'ın arşivinde hata
   veriyor (gerçek Windows denemesinde görüldü). Aracın kendisi diske yazılmaz.

   Biri kurulamazsa öteki yine kurulur ve eksik kalan sonraki "Kurulumu yap"ta yeniden denenir (`surucu.json` model
   başına tutar). Süre aşımında kurucu, başlattıklarıyla birlikte kapatılır; kurulumun başında sürücü klasöründen
   çalışan eski süreçler (önceki sürümün asılı bıraktığı sihirbaz) kapatılır. Gerçek Windows'taki deneme:
   `.github/workflows/token-surucu.yml` (`scripts/kasa/windows/surucu-dene.ts`). Sürücü kurulduğu hâlde cihaz
   görünmezse önce kablonun çıkarılıp yeniden takılması istenir (yeni sürücü çoğu zaman böyle etkinleşir), sonra cihazdaki
   ayar söylenir: 300TR'de Menü › Ayarlar › Harici Cihaz Modu › GMP3 › TOKENX CONNECT, kablo beşikte RS232'de, cihaz satış
   ekranında; X30TR'de Satış Uygulamaları › "TokenX Connect Uygulaması (Kablolu)" açık ("Sepet bekleniyor"), ADB kapalı,
   cihazdaki izin sorusu onaylı.
5. **Kısımlar, yemek kartları ve bağlantı** (§9.1); patron bastıysa bağlantı her durumda Token kabloluya geçer.
6. **Fiş yazıcısı** (28 Kasım 2026, sahibin isteği: "Kurulumu yap fiş yazıcısını da bulsun ve oradan denenebilsin"; Pavo’yu
   kur'un da son adımı). Kasa programının son bildirdiği yazıcı listesinden (`server/lib/yazici.ts` `printerSetupStep`,
   seçim kuralı `pickReceiptPrinter`, docs/05-KASA-BILGISAYARI.md §3 "Fiş yazıcısı"):
   - tek fiş yazıcısı: **tamam**, "POS-80C · kendiliğinden seçildi" (Ayarlar'dan seçildiyse "· seçildi");
   - birden çok yazıcı: kullanılacak belliyse (seçilen ya da adından fiş yazıcısı olduğu anlaşılan) **tamam** ve sayısı
     ("· bilgisayarda 2 yazıcı var"); belli değilse **uyarı** ("fişin çıkacağı seçilmedi"). Adımın altındaki
     **Yazıcıyı değiştir** (seçilmediyse "Yazıcıyı seç") Ayarlar ve yedek › Fiş yazıcısı kartına götürür
     (`/yonetim/ayarlar#fis-yazicisi`);
   - yazıcı görünmüyor (hiç bildirilmedi ya da yalnız PDF, XPS, OneNote, faks): **uyarı**, "Yazıcı görünmüyor: USB
     kablosunu ve Windows sürücüsünü kontrol edin, sonra AsilPOS Kasa’yı kapatıp açın".

   Uyarı hata değildir: yazarkasa adımları bittiyse kart yine "Kurulum tamamlandı" der, `ok` yalnız yazarkasa
   adımlarından gelir (yazıcısız kasada Token ve Pavo kurulumu bugünkü gibi tamamlanır). Adım yazarkasa adımları yarım
   kalsa da değerlendirilir (anında, diske ya da ağa gitmez). Adımın altında **Deneme fişi yazdır**: Ayarlar ve yedek ›
   Fiş yazıcısı'ndakiyle aynı iş (ortak `useTestReceipt`, `src/lib/deneme-fisi.tsx`); basılınca karşılama sihirbazının
   Fiş adımı tamamlanır (`POST /api/admin/yazici/deneme`). Adım koşu anının sonucudur; liste o andan beri değiştiyse
   altında şimdiki yazıcı da yazılır ("Şu an fiş … yazıcısından çıkar").

   **Liste ne zaman yenilenir:** yazıcıları sunucu (SYSTEM) göremez, kasa programı (oturumdaki kullanıcı) bildirir.
   28 Kasım 2026'ya kadar yalnız AsilPOS Kasa kısayolu açılırken bildiriliyordu: kasa açıkken takılan yazıcı bayat
   listede görünmüyor, "Kurulumu yap" onu bulamıyordu. Bekçi sürümü 9'dan beri kasa bekçisi her turda (15 sn) yazıcı
   listesinin imzasını kayıt defterinden okur ve değişince yeniden bildirir: Windows sürücüyü kurup yazıcıyı ekledikten
   sonra yarım dakika içinde listede. Adımın altındaki not bunu ve son bildirimin zamanını söyler; görünmüyorsa AsilPOS
   Kasa kapatılıp açılır, sonra yeniden "Kurulumu yap"a basılır. Testler: `tests/yazici.test.ts` (adımın üç durumu,
   Pavo’yu kur), `tests/token-kablo.test.ts` (Token kablolu koşusu: yazıcı yokken koşu düşmez), e2e
   `/yonetim/yazarkasa#kurulum-yazici`. Gerçek kâğıt çıkışı yalnız kafede görülür.

Kurulum sürerken kasa yeniden başlarsa (güncelleme) kayıtlı koşu açılışta "yarım kaldı" diye kapatılır; yoksa kart
"Kurulum sürüyor"da kalır ve düğmeye basılamazdı (`closeStaleSetup`).

Kurulumdan sonra köprü her açılışta kendiliğinden başlar (Token kablolu seçiliyken ya da kendiliğinden geçiş açıkken
Kapalı ve eğitim cihazında); kablo takılınca cihaz tanınır. Windows dışında (geliştirme, tarayıcı demosu) köprü çalışmaz,
kurulum düğmesi nedeniyle reddedilir. USB seçmeli askıya alma kurulumda kapatılır (`asilpos.nsi`), Token'ın uzun
beklemeden sonraki libusb hatasını önler.

### 9.3 Sahada ilk deneme

Gün açıkken ve tezgâhta müşteri yokken: (1) kabloyu takın, kartta "Bağlı · 300TR · AT…" görünsün; (2) küçük tutarlı
nakit satış: cihaz fişi kendiliğinden kesmeli, adisyon kapanmalı; (3) kart ve bir yemek kartıyla birer küçük satış:
cihaz ilgili uygulamayı açmalı, yemek kartında bilgi fişi çıkmalı ve ödeme AsilPOS'ta o yemek kartına yazılmalı; (4)
cihazda vazgeçin: adisyon açık kalmalı. Ham yanıt sepetin sonucunda saklanır (`fiscal_receipts.result.raw`).

### 9.4 KDV kısımları ve satışta kendini onarma (29 Kasım 2026)

**Neden:** Tuzla Köşk'te (Token kablolu) %20 KDV'li ürün satılırken "Cihazda %20 KDV kısmı eşlenmemiş" hatası geldi,
%10'lular gitti. Eşleme yalnız iki yoldan boşalır: kablo takılınca plan (`kabloPlan`) cihazın bildirdiği kısımlarda
oranı 20 olan kısım bulamadı, ya da elle silindi. %10 gittiğine göre ölçek doğru okunuyor (aynı ölçekte bildirilen
%10 tutuyor); en olası neden cihazda %20 kısmının hiç tanımlı olmaması ya da eski %18 oranıyla kalması. Kart artık
cihazın kısımlarını gösterir; hangisi olduğu oradan görülür.

**Oranın okunması** (`shared/okc-kisim.ts` `kisimOrani`; autoSectionMap, kabloPlan, satıştaki onarım ve yönetim ekranı
bunu kullanır, Pavo kullanmaz). Token'ın belgelediği biçim oran × 100 (`taxPercent` 1000 = %10, 2000 = %20, 100 =
%1; §5). **Tahmin (belgede yok):** bazı cihazlar ya da yazılım sürümleri oranı tam yüzde (20) ya da ondalıklı dizge
("20.00") bildirebilir; geçerli oranlarda (0, 1, 10, 20 ve eski 8, 18) iki küme 0 dışında ayrık olduğundan (100, 800,
1000, 1800, 2000 ile 1, 8, 10, 18, 20) belirsizlik yoktur ve ikisi de kabul edilir. Başka her değer (37, 200, 0,2,
"%20") `null`: o kısım hiçbir orana eşlenmez. Eski %18 kısım %20 sayılmaz (yanlış KDV'yle mali fiş kesilmez). Kablolu
`getFiscalInfo` yanıtında kısmın durumu (`status`) okunmaz (Token'ın örneğinde yok); bulutun `status: 0`'ı kapalı
kısımdır, eşlenmez.

**Satışta kendini onarma** (`server/okc/kisim.ts` `healSectionMap`, gönderimin başında; Token kablolu ve Token bulut):
sepetin oranlarından (iptal ve ikram dışı kalemler, bütün adisyonda servis ücreti) biri eşlenmemişse ya da eşli
kısım cihazın bilinen kısımlarında yoksa veya oranı başkaysa:

1. Cihazdan güncel kısımlar bir kez okunur (kablolu: köprünün `fiscal` komutu, `kablo.refreshSections`; bulut:
   `/v1/fiscal-parameters`). **En sık 60 sn'de bir** (`kisimOkuma`); sınırın içinde son bilinen kısımlarla karar
   verilir.
2. Oranı tutan etkin kısım varsa eşlemeye yazılır (ayara kalıcı; denetim kaydına değersiz satır `okc.settings`:
   "%20 KDV → kısım 3, cihazın kısımlarından eşlendi") ve gönderim bütün denetimleriyle baştan yapılır.
3. Tutan kısım yoksa sepet **gönderilmez**, kaydı yazılmaz, adisyon kilitlenmez (400 `okc_kisim`). Kasiyer ödeme
   penceresinin altında (cihaz hatasının yerinde; "Yeniden dene" ve "Başka yoldan aldım" yanında) şunu görür:
   "Cihazda %20 KDV'li kısım yok. Cihazdaki kısımlar: 1 · GIDA %10, 4 · SU %1. %20'li ürünü yazarkasadan geçirmek
   için Token yetkili servisine %20 KDV'li kısım tanımlatın; tanımlanınca kasa kendiliğinden eşler." Kısımlar
   okunamadıysa nedeni ve "Cihazdan yeniden oku" söylenir. Eğitim cihazında eşleme yeri söylenir.

**Önceden uyarı** (satıştan önce): Yönetim › Yazarkasa POS › "KDV oranı → cihazdaki kısım" kartı cihazın bildirdiği
kısımları (no, ad, oran) ve menüde kullanılan her oranın durumunu gösterir (Eşli, Satışta eşlenir, Cihazda yok,
Cihazla çelişiyor, Eşlenmedi); cihazda karşılığı olmayan oran için kaç ürün etkilendiği (ilk üç adı) ve ne yapılacağı
yazar. Aynı uyarı Genel bakış'ın dikkat listesinde ve Yönetim › Ürünler formunda (seçilen oran cihazda yoksa, Pavo
grubu yoksa ya da eski %8/%18 ise). Veri `okcStatus().kisim` (`kisimRaporu`). Eşlenmemiş oran kartta kaydı artık
engellemez: cihazda karşılığı olmayan orana kısım no yazmaya zorlamak yanlış KDV'li fişe götürürdü.

**Düğmeler** (kartın dibinde): **Cihazdan yeniden oku** (`POST /api/okc/kisimlar/oku`, `ayar.yonet`): kablolu ise
kısımları şimdi okur ve kablo takılınca yapılanı uygular (`kabloConnected`, denetimde "kısımları yeniden okundu");
bulutta menünün eşlenmemiş ya da çelişen oranlarını eşler. **Kurulumu yap** (Token kablolu kartındakiyle aynı; artık
"Kısımlar" adımında kısımları da yeniden okur, servisin sonradan tanımladığı kısım da eşlenir).

**Aynı türden ötekiler** (29 Kasım 2026 taraması): servis ücreti (`SERVICE_KDV_RATE` %10) sepetin oranlarına girer,
kartta "servis ücreti" olarak sayılır; %0'lı ürün de bir orandır (cihazda %0 kısmı yoksa uyarılır); Token kablolu
ödeme türü cihazda hazırken POS'tan alınan yemek kartının uygulaması cihazda yüklü değilse sepet gitmez (cihaz kartı
çekmeden yalnız fiş keserdi, §10'daki yol): "… uygulaması cihazda yüklü değil" (400 `okc_basket`).
Testler: `tests/kdv-kisim.test.ts` (yardımcı, plan, ileti, uyarının verisi), `tests/token-kablo.test.ts` (sahte
köprüyle: kısım yok, 60 sn sınırı, servis tanımlayınca eşlenip satış, çelişen eşleme, yeniden oku, yemek kartı
uygulaması), e2e `/yonetim/yazarkasa#kdv-kisim`.

## 10. Yemek kartı cihaz dışında (telefon uygulaması, 29 Kasım 2026)

Sahip: "Yemek kartları şu anda iki şube için de telden alınıyor, POS'tan değil; ona göre ayarla ama sonradan kolayca
POS'a yapınca geçebileyim." Yemek kartının parası kafede telefondaki üye işyeri uygulamasından (Multinet, Pluxee,
Edenred, Setcard, Metropol) alınıyor, yazarkasa POS'taki yemek kartı uygulamasından değil.

**Ayar:** Yönetim › Ödeme türleri › her yemek kartı türünde **Tahsilat yolu**: **Telefondan** ya da **POS’tan** (sahip,
30 Kas 2026; uzun adları "Cihaz dışında (telefon uygulaması)" / "Yazarkasa POS cihazından" ipucunda ve denetim kaydında).
Satırda iki seçenekli segment (tek dokunuş; telefonda eylem menüsünde "POS’tan al" / "Telefondan al"), çekmecede de
seçilir. Segmentin altında seçili yolun bu kurulumda ne yaptığı yazar: Telefondan'da "Kasada onayla alınır" ve fişin nasıl
kesileceği; POS'tan'da yazarkasaya nasıl gittiği ya da eşleme, araç ya da uygulama eksikse neden gitmediği, uyarı
renginde (§10.2; satırın `pos` ve `phone` alanları, yalnız ekleme). Kasa ekranı
yazarkasa takılıp çıkınca açılış verisini yeniler (`okc.device` olayı): karar cihazın uygulama listesine bağlı. Kayıt `payment_methods.collect_via` (göç `0027_tahsilat_yolu`, boş sütun); boşken yemek kartında
cihaz dışı (`shared/yemek-karti.ts` › `tahsilatYolu`): yeni kurulumda da güncellenen kurulumda da yemek kartları
kendiliğinden cihaz dışıdır. Nakit, kredi kartı ve öteki türler hep "cihaz", bugünkü gibi (cihaz dışı yapılamaz: 400
`collect_via_kind`). Değiştirmek `ayar.yonet` ister; değişiklik denetim kaydına `method.collect_via` (uyarı, eski → yeni)
olarak aynı işlemde yazılır. Geri dönüş tek dokunuştur ve yazarkasa eşlemesi (Token operatörü, Pavo ödeme aracı) silinmez.

**Kasada ne olur** (karar tek yerde: `externalMealPlan`, sunucuda `server/okc/yemek-harici.ts`; açılış verisinin
`mealMethods`'u, gönderim ve Yazarkasa POS sayfası aynı kararı okur):

| Bağlantı | Cihaz dışı yemek kartında "Ödemeyi al" |
|---|---|
| Token kablolu, kartın uygulaması cihazda **yok** | Sepet cihaza gider, ödeme kalemi yalnız `{ amount, type: 7, operatorId }` (şirketin Token operatör no'su, komisyon kanalından ya da adından; Multinet 1002, Pluxee 1004...). Token'ın belgesi ("Sık Sorulan Sorular › Farklı cihazdan yemek kartı ödemesi alınırsa nasıl fiş çıkartabilirim?"): ÖKC'nin dışında alınan yemek kartı ödemesi böyle gönderilince cihaz fişi matraha dahil etmeden keser (yemek kartı bilgi fişi); kart işlemi başlamaz. Sonuç bugünkü yoldan işlenir, ödeme kasada seçilen türe yazılır (sepetin `harici` alanı; cihaz operatör vermese de) |
| Token kablolu, kartın uygulaması cihazda **yüklü** | Cihaza hiçbir şey gitmez: Token aynı isteği "cihazda yüklü olması şartıyla" o uygulamaya yönlendirir, yani kart işlemi başlardı. Ödeme AsilPOS'a yemek kartı olarak yazılır, fiş cihazdan ayrıca kesilir |
| Token kablolu, cihazın uygulama listesi okunamadı, şirketi bilinmiyor ya da "Ödeme türü cihazda hazır gelsin" kapalı | Aynı: cihaza gitmez (uygulamanın açılıp açılmayacağı bilinmez) |
| Pavo | Cihaza gitmez. Pavo'nun belgesinde işlem başlatmayan yemek kartı kaydı yok (ödeme araçları cihazdan cihaza değişir, belgesiz; eşlenmiş araç cihazın yemek kartı uygulamasını açar) |
| Token bulut | Cihaza gitmez (bulutta ödeme sepetle gönderilmiyor, kasiyer cihazda seçer) |
| Eğitim cihazı | Gider (gerçek işlem yok) |
| Yazarkasa kapalı | Bugünkü gibi AsilPOS'a yazılır |

Cihaza gitmeyen cihaz dışı yemek kartında ödeme penceresinin düğmesi "₺… Multinet: AsilPOS’a yaz (fiş ayrıca)" der;
altında "Yemek kartı telefondan alınıyor: AsilPOS’a yazılır, mali fişi cihazdan ayrıca kesin". Cihaza giden cihaz dışı
yemek kartında not "Ödemeyi telefondaki uygulamadan alın; yazarkasa yalnız fişi keser". Sunucu da denetler: cihaza
gidemeyen cihaz dışı yemek kartının gönderimi sepet yazılmadan 409 `okc_meal_external` (nedeniyle) alır; ekran eski
kalmışsa kasiyer hatayı görür, "Başka yoldan aldım" ile yazar.

**Onay (sahip, 30 Kas 2026):** telefondan alınan yemek kartında Öde'ye basınca (düğme, Enter kısayolu; Tutar, Kalem ve
Paylaş kipleri, bölünmüş ödeme; yazarkasa bağlı olsun olmasın) önce **"Ödemeyi aldığınıza emin misiniz?"** sorulur.
Gövdede tutar (bahşiş dahil), türün adı, "Telefondaki uygulamadan alındıysa onaylayın; onaylayınca ödeme alınmış sayılır"
ve mali fişin bugünkü kuralla nasıl kesileceği (cihaza gidiyorsa "yazarkasa yemek kartı bilgi fişini keser, cihazda kart
işlemi başlamaz", gitmiyorsa "ödeme AsilPOS’a yazılır, fişi yazarkasadan ayrıca kesin"); düğmeler **Evet, aldım** ve
**Vazgeç** (odak Vazgeç'te: Enter'a basılı tutmak onaylamaz). Vazgeçilirse ödeme isteği gitmez, cihaza sepet gitmez,
pencere açık kalır; onaylanınca bugünkü yol (cihaza gidiyorsa sepet, gitmiyorsa ödeme AsilPOS'a). Ek PIN istenmez, yetki
kuralı aynı. Aynı ödemede tek pencere: telefon yemek kartında "Para yazarkasada alınmadı" onayı çıkmaz. Onaylanan ödeme
cihazda düşerse (pencerede cihaz hatası) "Yeniden dene" yeniden sormaz (aynı deneme: tür, tutar, kip, pay, kalemler,
bahşiş ve ödeme listesi aynı). **"Başka yoldan aldım"** aynı soruyu bir kez daha sorar, bu kez "Mali fiş: ödeme AsilPOS’a
yazılır, fişi yazarkasadan ayrıca kesin" metniyle: ilk onay fişi yazarkasanın keseceğini söylemişti, cihaz düşünce fiş
kesilmedi (ayrı bir basış, üst üste iki pencere değil). Cihaz denemesi hatasız biterse (AsilPOS'tan "Sepeti iptal et",
ödeme kaydı yazılamadı, yetkili PIN'inden vazgeçildi) sonraki Öde yeniden sorar; pencere yeniden açılınca ya da deneme
değişince de. Onay açıkken ikinci basış ikinci pencere açmaz. Nakit, kredi kartı ve POS'tan yemek kartında akış
değişmedi (cihaza gitmeyen kartta "Para yazarkasada alınmadı" her basışta). Karar ve kapı tek yerde, saf:
`shared/odeme-onay.ts` (`payConfirmFor`, `payConfirmGate`).

**Müşteriler › açık hesap tahsilatı** telefondan alınan yemek kartıyla da aynı soruyu sorar (`collectConfirmFor`):
"₺… · Multinet. Telefondaki uygulamadan alındıysa onaylayın; onaylayınca tahsilat alınmış sayılır", Evet, aldım / Vazgeç;
vazgeçilirse tahsilat isteği gitmez. Tahsilat bugünkü gibi yazarkasaya gitmez, gövdede mali fiş satırı yok.

**Yazarkasa POS › Yemek kartları cihazda:** cihaz dışı türün satırında seçim yok; "Cihaz dışında alınıyor: eşleme
kullanılmıyor", fişin nasıl kesileceği (cihazdan bilgi fişi ya da nedeniyle "AsilPOS’a yazılır") ve saklı eşleme (POS'a
geri alınınca geçerli; Token'da eşlemesizse komisyon kanalından). "Eşlemeyi kaydet" cihaz dışı türün saklı eşlemesine
dokunmaz. Durum ucunda `mealExternal` (tür → karar).

**Kimliksiz istek:** yemek kartı gönderimi (`POST /api/okc/orders/:id/send`, `odeme: 'yemek'`) hangi kart olduğunu
(`methodId`) taşımalıdır; kimlik yoksa, bilinmiyorsa ya da türü yemek kartı değilse sunucu sepet yazmadan 400 `okc_meal_method`
("Yemek kartı gönderiminde hangi yemek kartı olduğu belirtilmemiş …") der. Kimlik olmadan kartın tahsilat yolu ve operatörü
bilinemez: telefondan alınan kartın cihazda uygulama açmaması kuralı atlanırdı. Ekran her zaman kimliği yollar; nakit ve
kartta kimlik zorunlu değildir.

**Bölünmüş ödeme (nakit ya da kart payı + yemek kartı payı):** pay kalem seçerek bölünür; nakit ya da kart payı AsilPOS'ta
alınır. Yemek kartı POS'tan alınıyorsa cihaza yalnız yemek kartı payının kalemleri ve tutarı gider (Token kabloluda tek
`type: 7` kalemi, Pavo'da `Mediator`); nakit alınan kalem ikinci kez gitmez. Telefondan alınıyorsa cihaza hiçbir şey gitmez
(Token'da sunucu `externalMealPlan` ile gönder diyorsa, §10; demiyorsa yalnız yemek kartı payı bilgi fişi olarak gider), yemek kartı payı
da AsilPOS'a yazılır. Hesabın bütünü kısmi tutarla bölünürse cihaza gitmez (`deviceRoute`).

**Z, raporlar ve lafmaliyet:** ödeme her iki yolda da yemek kartı türüne ve Z'nin yemek kartı alanına (`meal_card`)
yazılır; Z, X, raporlar ve gün paketi tahsilat yolundan bağımsızdır, pakete alan eklenmedi (`docs/03-ENTEGRASYON.md`).
Paketin `okc.mealCard`'ı tanımı gereği yalnız cihaz belgesinden geçen yemek kartıdır: cihaza gitmeyen cihaz dışı yemek
kartı orada yoktur (cihazda belge yok), `z.mealCard`'da vardır. "Yazarkasadan geçmeyen" (§4.2) yemek kartını hiç saymaz,
değişmedi.

**Gün sonu:** sayım satırı cihaz dışı türde "Slip" yerine **Telefondaki uygulamanın toplamı** der (yer tutucu "Uygulama");
rehberin adımı iki yolu da anlatır ("Yemek kartlarının gün toplamını alın": telefondan alınanlarda uygulamadaki günün
toplamı, POS cihazından alınanlarda slipteki toplam). Basılı rehber aynı metinden yeniden basılmalı.

**Doğrulanmayan:** Token'ın cihaz dışı yemek kartı yolu yalnız belgesinden (300TR ve X30TR'de sahada denenmedi): Tuzla'da
(Token kablolu, §10.1) ilk satışta fişin bilgi fişi olarak çıktığı ve cihazda kart işlemi başlamadığı görülmeli. Pavo'nun cihaz dışı karşılığı
Pavo'dan istenecek (§8.4 listesine ek: "ÖKC dışında alınmış yemek kartı ödemesinin belgesi").

Testler: `tests/yemek-karti-onay.test.ts` (onay kararı ve kapısı, vazgeçilen ödemenin yazılmadığı, POS yolu kararı,
Ödeme türleri satırı), `tests/yemek-karti-harici.test.ts` (saf kararlar, güncellemede varsayılan, yetki ve denetim, Z ve gün paketi),
`tests/yemek-karti-harici-pavo.test.ts` (sahte Pavo), `tests/token-kablo.test.ts` (sahte köprü: uygulama yüklü/yok,
operatörsüz sonuç, ayar kapalı, POS'a geri dönüş; kimliksiz istek 400; bölünmüş ödeme; operatörsüz POS kartının satırı ve
`mealPos`). Pavo'da kimliksiz istek ve bölünmüş ödeme `tests/yemek-karti-harici-pavo.test.ts`'te.

### 10.1 Sahada ilk deneme (Tuzla: Token kablolu, Beko; Marina: Pavo)

Tuzla'nın yazarkasası Beko (Token kablolu), Marina'nınki Pavo (`docs/03-ENTEGRASYON.md`, `docs/KALANLAR.md`); bu
başlık önce "Marina, Token kablolu" diyordu, yanlıştı. İki şubede de yemek kartları telefondan alınıyor: Tahsilat yolu
"Telefondan" (boş kayıt da Telefondan; kurulu veriye göç yok).

Güncellemeden sonra, gün açıkken ve tezgâhta müşteri yokken: (1) Yönetim › Ödeme türleri'nde yemek kartı satırları
"Telefondan" seçili olmalı; Yönetim › Yazarkasa POS › Yemek kartları cihazda'da kartların satırı "Cihaz dışında alınıyor"
demeli; altındaki cümle fişin cihazdan bilgi fişi olarak mı çıkacağını, yoksa "AsilPOS’a yazılır" mı olduğunu söyler.
(2) Küçük tutarlı bir adisyonda Multinet'i seçip Öde: önce "Ödemeyi aldığınıza emin misiniz?" çıkmalı; Vazgeç'te hiçbir
şey olmamalı (cihazda ekran açılmaz, adisyon açık kalır). Evet, aldım: **Tuzla (Beko)** kartın uygulaması cihazda
yüklü değilse cihazda kart ya da yemek kartı ekranı açılmamalı, cihaz yemek kartı bilgi fişini kesmeli, adisyon
kapanmalı; uygulama yüklüyse ödeme AsilPOS'a yazılır, fiş cihazdan elle kesilir. **Marina (Pavo)** ödeme AsilPOS'a
yazılır, fiş cihazdan elle kesilir. (3) Gün sonunda Multinet satırı "Telefondaki uygulamanın toplamı" demeli. Cihaz
beklenmedik davranırsa (yemek kartı ekranı açıldıysa) cihazda vazgeçin ve haber verin.

### 10.2 POS'tan alınan yemek kartı (tahsilat yolu `cihaz`, 30 Kasım 2026)

"POS’tan" seçilen yemek kartı yazarkasa POS'a gider ("Ödemeyi alınca cihaza gönder" açıkken Öde, ya da Yazarkasa
bölümünden elle; elle gönderilen sepette ödeme türü gitmez, kasiyer cihazda seçer). Otomatik gönderim kapalıysa ya da
kip "liste" ise Öde ödemeyi AsilPOS'a yazar, cihaza bir şey gitmez: satırın notu bunu uyarı renginde söyler (POS'tan:
"“Ödemeyi alınca cihaza gönder” kapalı … Öde ödemeyi AsilPOS’a yazar, cihaza bir şey gitmez"; Telefondan: "fiş
yazarkasadan ayrıca kesilir"; satırın `deviceAuto` alanı, yalnız ekleme). Eğitim cihazında bu ayar varsayılan kapalıdır. Altyapı 29 Kasım'dan önce de vardı (§8.6, §9.1); bu sürüm yolu Ödeme türleri satırında önceden söyler
(`shared/yemek-karti.ts` › `mealPosPlan`, sunucuda `server/okc/yemek-harici.ts` › `mealPosPlanFor`; gönderimin kendisi
`server/okc/service.ts` › `sendOrderToDevice`, yalnız hata metnindeki ayar adı değişti):

| Bağlantı | POS'tan yemek kartında Öde | Satırın notu |
|---|---|---|
| Pavo, kart cihazın ödeme aracına eşlenmiş | Sepet `PaymentInformations` (`Mediator` = aracın no'su) ile gider, cihaz o araçla açılır; "Ödeme türü cihazda hazır gelsin" kapalıysa araç gitmez, kasiyer cihazda seçer | "Pavo’ya gider, cihazda N no’lu ödeme aracıyla açılır" |
| Pavo, eşlemesiz | Cihaza gitmez (cihaz yanıtında tanınmazdı, §8.3); ödeme penceresi "Bu yemek kartı cihazın ödeme aracına eşlenmedi, AsilPOS’a yazılır" der, kart "cihazsız kaydet" onayıyla yazılır | **Uyarı:** "Pavo’nun ödeme aracına eşlenmedi … Yemek kartları cihazda’dan eşleyin" |
| Token kablolu (Beko), uygulama cihazda yüklü | `type: 7` ve operatör no'su (elle eşleme, yoksa komisyon kanalı: Multinet 1002, Pluxee 1004…), cihaz o uygulamayı açar | "Yazarkasaya gider, cihazda Multinet uygulaması açılır" |
| Token kablolu, uygulama cihazda **yok** | Gönderilmez (cihaz kartı çekmeden fiş keserdi): 400 "… uygulaması cihazda yüklü değil", ödeme penceresinde hata ve "Başka yoldan aldım" | **Uyarı:** "… uygulaması cihazda yüklü değil … Token’a uygulamayı yükletin ya da Telefondan seçin" |
| Token kablolu, şirket bilinmiyor (kanal ve eşleme yok) | Sepet operatörsüz `type: 7` gider, kasiyer uygulamayı cihazda seçer; ödeme penceresi de Öde'nin yanında uyarır ("Bu yemek kartının şirketi bilinmiyor …", `mealPosCashierWarning`; eşleme yazarkasa durumundan yalnız kanal çözülmeyince okunur) | **Uyarı:** "Yemek kartı şirketi bilinmiyor …" |
| Token kablolu, "Ödeme türü cihazda hazır gelsin" kapalı | Sepet ödeme türsüz gider, kasiyer cihazda seçer | "kasiyer yemek kartını cihazda seçer" |
| Token bulut | Sepet gider, ödeme türü sepetle gitmez (bulut belgesinde yok): kasiyer yemek kartını cihazda seçer | "Token bulutta ödeme türü sepetle gitmez …" |
| Eğitim cihazı | Gider (gerçek işlem yok) | "Eğitim cihazına gider" |
| Yazarkasa kapalı | Cihaza bir şey gitmez, ödeme AsilPOS'a yazılır | **Uyarı:** "Yazarkasa POS bağlı değil …" |

Yönetim › Yazarkasa POS › Yemek kartları cihazda'da POS'tan alınan her kartın seçicisinin altında aynı karar (`mealPos`
durum alanı, yalnız ekleme) tek satırda görünür; eşleme, araç ya da uygulama eksik olan kart uyarı renginde. Seçim kaydedilmeden
değiştirilmişse satır gizlenir (eskimiş olurdu). Telefondan alınan kartın satırı bu kartta ayrıdır ("Cihaz dışında alınıyor").

**Desteklenmeyen ve nedeni:** Pavo'da eşlemesiz yemek kartı (Pavo'nun belgesi yalnız nakit 1 ve kart 2'yi tanımlar, yemek
kartı araç no'ları cihaza özgü ve belgesiz; AsilPOS tahmin etmez). Token bulutta ödeme türünü önceden seçmek (bulutun sepet
belgesinde ödeme alanı yok). Pavo'da telefondan alınan yemek kartının bilgi fişi (işlem başlatmayan yemek kartı kaydı Pavo
belgesinde yok; §8.4 listesine ek istek). Eksik eşleme ödeme penceresinde Pavo'da gönderimden önce söylenir; Token
kablolu'da bilinmeyen şirket de gönderimden önce pencerede söylenir. POS'tan alınan kartın uygulaması cihazda yoksa pencere
bunu önceden bilmez: açılış verisinin `mealMethods` alanı (`server/services/bootstrap.ts` › `mealOnDevice`) Token'da POS'tan
alınan bütün yemek kartlarını taşır, cihazın uygulama listesine yalnız telefondan alınan kartta bakar. Eksik uygulama
Ödeme türleri satırında uyarı olarak görünür, gönderimde 400 ile söylenir.

**Gün sonu ve mali kurallar:** iki yolda da ödeme yemek kartı türüne ve Z'nin `meal_card` alanına yazılır; gün sonu yemek
kartı satırları (cihaz "Slip", telefon "Telefondaki uygulamanın toplamı") ve KDV kısım koruması (`server/okc/kisim.ts`)
değişmedi.
