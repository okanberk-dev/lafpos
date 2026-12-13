# Kasa Asistanı: AsilPOS Uzaktan'da sesli ve yazılı asistan (ElevenLabs)

EL1 planının kasa payı. Bu belge KEL-1'i (çekirdek ve ayar) anlatır; sağ panel, bas-konuş ve Tükendi/servis modu
taslakları KEL-2'de, telaffuz sözlüğü ve görüşme geçmişi KEL-3'te. Asil yönetim panelinin asistanından (lafmaliyet
`docs/ASISTAN-SES.md`) bağımsızdır: iki depo birbirini çağırmaz, ortak paket yoktur; belirteç biçimi ve araç başlıkları
aynıdır.

Kod: `api/_asistan.ts` (uçlar), `api/_asistan-belirtec.ts` (belirteç, webhook imzası, ortam), `api/_asistan-araclar.ts`
(okuma araçları ve ElevenLabs araç tanımı), `shared/asistan.ts` (ekranla ortak sözleşme), `src/pages/kontrol/AsistanKarti.tsx`
(Uzaktan yönetim › Erişim'deki kart), `scripts/elevenlabs-setup.ts` (kurulum betiği). Yönlendirme `api/uzaktan.ts`
(`asistan-ses/*`).

## Sahibe kısaca

- Asistan **anahtar girilince açılır.** Vercel'de (AsilPOS Uzaktan'ın projesi) aşağıdaki beş değer girilmeden asistan kapalıdır ve
  hiçbir şeyi etkilemez: Uzaktan'ın bugünkü bütün ekranları ve uçları aynen çalışır.
- Değerler girildikten sonra Uzaktan yönetim › **Erişim** › **Asistan** kartında: aç/kapat, deneme modu (yalnız siz
  kullanırsınız; birden çok şubede isteğe bağlı tek şube), kişi başı günlük görüşme sınırı. Kart her değişken için yalnız
  "Var / Yok" yazar; değer hiçbir zaman ekrana gelmez.
- Asistan yalnız **okur** (ciro, fiş sayısı, ortalama sepet, ödeme türleri, açık adisyon, indirim/ikram/iptal, en çok
  satanlar, saatlik yoğunluk, şube karşılaştırma, dönem kıyası, platformlar). Hiçbir şeyi değiştiremez. Maliyet ve kâr
  hiçbir rolde söylenmez; personel ve müşteri bilgisi asistana gitmez.

## Ortam değişkenleri (adlar; değerler hiçbir yere yazılmaz)

| Ad | Ne |
|---|---|
| `ELEVENLABS_API_KEY` | ElevenLabs anahtarı; yalnız sunucuda (imzalı adres ve kurulum betiği) |
| `ELEVENLABS_POS_AGENT_ID` | Asistanın ajanı (telefon ajanınınkinden ayrı); Uzaktan'daki asistan da kasa içi asistan da bunu kullanır |
| `AGENT_TOOL_SECRET` | Araç başlığının (`X-Agent-Secret`) gizli değeri, en az 32; ElevenLabs'te "secret" olarak durur |
| `AGENT_SESSION_SECRET` | Oturum belirtecinin imza anahtarı, en az 32; `AGENT_TOOL_SECRET`'tan farklı olmalı |
| `ELEVENLABS_WEBHOOK_SECRET` | Görüşme sonrası webhook'un HMAC gizli değeri |
| `ASISTAN_ISLETME_ADI` | İsteğe bağlı: ajanın andığı işletme adı (yoksa "işletmeniz"; kodda işletme adı yok) |

Biri eksik ya da kısaysa (`shared/asistan.ts` `ORTAM_EN_KISA`), ajan kimliği biçimsizse ya da iki gizli değer aynıysa
ortam "hazır değil" sayılır.

## Kapalıyken davranış (anahtarsız kapalı ve zararsız)

- `POST /api/asistan-ses/oturum`: 404 `asistan_kapali`; ElevenLabs'e istek gitmez, Redis'e komut gitmez.
- `POST /api/asistan-ses/arac/<ad>`: 403 "bu işlem için yetkin yok"; gövde okunmaz, Redis'e gidilmez.
- `POST /api/asistan-ses/webhook`: 401; gövde okunmaz, Redis'e gidilmez.
- `GET /api/asistan-ses/ayar` (yalnız sahip): ortam var/yok ve varsayılan ayar; Redis'e gidilmez. `POST` 409.
- Kart "Ortam hazır değil" der, düğmeler kapalıdır. Kart açılınca bir kez okunur; yoklama yok.
- Uzaktan'ın mevcut uçlarının yanıtları ve Redis komutları ortam değişkenleri tanımlıyken de tanımsızken de aynıdır
  (`tests/asistan-uzaktan.test.ts`). Tek istisna (KEL-2): ortam tamken seçili kasanın panelinde `asistan: true` alanı
  eklenir; Redis komutları yine aynıdır.

## Uçlar

| Uç | Kim | Ne |
|---|---|---|
| `GET asistan-ses/ayar` | sahip | `{ demo, hazir, ortam: { AD: var mı }, ayar }` |
| `POST asistan-ses/ayar` | sahip, aynı köken | `{ acik?, deneme?, gunlukSinir? (1-100), denemeSubesi? }`; yalnız gönderilen alan değişir |
| `POST asistan-ses/oturum` | Uzaktan üyesi, aynı köken | `{ kanal?: "yazili" \| "sesli" }` → imzalı adres, belirteç, dinamik değişkenler |
| `POST asistan-ses/arac/<ad>` | ElevenLabs | başlıklar `X-Agent-Secret`, `X-Asistan-Oturum`; gövde aracın şeması |
| `POST asistan-ses/webhook` | ElevenLabs | `ElevenLabs-Signature`; yalnız `post_call_transcription` |
| `POST asistan-ses/kasa-oturum` | kasa sunucusu, kafe anahtarıyla imzalı | `{ rol }` → kasa ajanının imzalı adresi, dinamik değişkenler |

## Güvenlik akışı

1. Üye Uzaktan'da oturum açmıştır (üye jetonu). Parolalı ya da parolasız görünümde asistan yok (kişi bilinmez).
2. **Oturum ucu** sırasıyla: ortam hazır mı; aynı köken (Origin, Uzaktan'ın kendi adresi); örnek görünüm değil; üye
   oturumu; ayarda açık mı; deneme modunda yalnız sahip; kişi başı dakikada 6 istek; günlük görüşme sınırı (imzalı
   adres alınmadan önce bakılır, alındıktan sonra sayılır: ElevenLabs düşerse hak yanmaz). Kapsam: deneme şubesi
   seçiliyse yalnız o şube, değilse bütün şubeler. Sonra ElevenLabs'ten imzalı adres (`GET /v1/convai/conversation/get-signed-url`,
   anahtar yalnız `xi-api-key` başlığında; hata 502 ve anlaşılır Türkçe metin, anahtar ve yanıt sızmaz) ve kısa ömürlü
   **oturum belirteci**: `<yük base64url>.<HMAC-SHA256 base64url>` (`asistan-ses:` önekli; Asil yönetim paneliyle aynı
   biçim). Yük: sürüm, üyenin opak kimliği (e-postanın HMAC'i; e-posta ElevenLabs'e gitmez), rol, kapsam, kanal, bitiş
   (2 saat), nonce. Belirtecin kişisi Redis'te nonce ile durur (2 saat).
3. Tarayıcı ajana `secret__oturum` (belirteç; modele gitmez, yalnız araç başlığında), `isletme`, `kullanici_rolu` ve
   `oturum_kimligi` dinamik değişkenlerini verir.
4. **Araç kapısı** sırasıyla: ortam; `X-Agent-Secret` (sabit süreli); belirteç (imza metin olarak sabit sürede, süre,
   biçim, sürüm); araç listede mi; ayar açık mı, deneme kuralı (rol ve kapsam: ayar sonradan değişirse eski belirteç
   genişlemez); oturum kaydı belirteçle aynı mı; üye Redis'ten **önbelleksiz** okunur, hâlâ var ve rolü aynı mı (panelden
   kaldırılan ya da rolü değişen üyenin belirteci hemen düşer); aracın rol izni; kişi + araç başına dakikada 20 çağrı;
   gövde aracın zod şemasından (bilinmeyen alan da ret); istenen şube kapsamda mı. Biri tutmazsa **403 ve "bu işlem için
   yetkin yok"**: hangi denetimin düştüğü yanıtta söylenmez, sunucu günlüğüne kısa neden yazılır (başlık, belirteç, gövde
   yazılmaz).
5. Geçen her çağrı asistan günlüğüne kısa satır yazar: araç, dönem, üye, rol, kanal (değer yok; 30 gün, en çok 500).
6. **Webhook**: ham gövde ve `ElevenLabs-Signature` (`t=<sn>,v0=<hex HMAC-SHA256(gizli, "<t>.<gövde>")>`; SDK'nın
   `constructEvent`'iyle aynı algoritma, paket eklenmeden; aynı test vektörüyle kilitli). İmzasız, bozuk ya da 30 dakikadan
   eski zaman damgalı istek 401. Yalnız `post_call_transcription` ve yalnız `ELEVENLABS_POS_AGENT_ID`'nin olayı (telefon
   ajanının müşteri görüşmeleri saklanmaz); asistan kapalıyken saklanmaz; `conversation_id` ile tekilleşir. Saklanan özet:
   tarih, süre, araç sayısı ve adları, durum, hata, kanal, ElevenLabs'in özet metni (kırpılmış), oturum kimliği. Döküm,
   ses ve dinamik değişkenler saklanmaz. 30 gün.
7. **Araç yanıtı**: rakam Uzaktan'ın mevcut rapor işlevlerinden (yeni hesap yok); para kuruş tam sayı ve yanında okunur
   biçim (`ciro: 1245050`, `ciroOkunur: "12.450,50 ₺"`), yüzde "%12,3". Maliyet/kâr alanı hiçbir rolde dönmez (araç seçmez,
   çıktı süzgeci ikinci kilit). Serbest metin (ürün, kategori, şube, ödeme, platform adı) veridir: denetim karakteri
   atılır, istem enjeksiyonu kalıpları "[kırpıldı]", e-posta ve telefona benzeyen dizi "[gizli]", en çok 80 karakter.

## Yazılı sohbet ve taslaklar (KEL-2, 4 Aralık 2026)

- **Yer:** AsilPOS Uzaktan › Uzaktan yönetim, sekmelerin altında "Asistan" kartı (örnek görünümde yok). Kart yalnız
  ortam tamken görünür: seçili kasanın paneli (`GET /api/kontrol/durum`) o zaman `asistan: true` taşır (yalnız ortam
  değişkenine bakılır; Redis'e ve ElevenLabs'e gidilmez, başka alan değişmez; "Tümü"de yok). Anahtarsız Uzaktan bayt bayt
  eskisi gibidir. "Asistanı aç" oturum ucunu (`kanal: yazili`) çağırır; asistan Erişim'de kapalıysa ya da sınır dolduysa
  ucun Türkçe nedeni kartta görünür.
- **Bağlantı:** tarayıcı imzalı adrese doğrudan WebSocket'le bağlanır (paket eklenmedi; `shared/asistan-istemci.ts`).
  Adres yalnız `wss://…elevenlabs.io/…` olabilir. İlk ileti `conversation_initiation_client_data`: yalnız metin
  (`text_only`, mikrofon ve ses yok) ve oturum ucunun dinamik değişkenleri. `ping`e `pong`; ajanın metni en çok 4000
  karakter, denetim karakterleri atılır; kişinin iletisi en çok 500 karakter. Kart kapanınca bağlantı kapanır.
- **İstemci araçları** (tarayıcıda çalışır, kurulum betiği ajana `type: client` olarak yazar): `sayfa_ac` (yalnız Menü,
  Kasa, Ekip, Geçmiş, Raporlar), `tukendi_taslagi(ad, tur: urun|secenek, satista)`, `servis_modu_taslagi(mod)`. Taslak
  araçları hiçbir şeyi değiştirmez: ekranda TASLAK kartı açılır; kişi "Uygula"ya basınca Uzaktan'ın mevcut komut ucu
  (`urun.satis`, `secenek.satis`, `ayar.servis`; rol, imza, kuyruk, Geçmiş) çalışır, "Vazgeç" hiçbir şey göndermez. Ad
  menüdeki adla birebir (büyük/küçük ve Türkçe harf yok sayılır) eşleşmezse taslak açılmaz, ajana en çok 6 aday döner;
  zaten istenen durumdaysa taslak gerekmez. İzleyici rolünde taslak açılmaz. Ajanın istemi buna göre güncellendi (kural 5).
- **Bas-konuş (sesli)** sonraki adım (KEL-2b): ses yakalama ve çalma; yazılı sohbet varsayılan kalır.

## Araçlar ve besledikleri rapor

| Araç | Rapor ucu (api/uzaktan.ts) |
|---|---|
| `bugun_ciro` | `reports/summary` (bugün; kıyas geçen haftanın aynı saati) |
| `fis_sayisi_ortalama_sepet` | `reports/summary` |
| `odeme_turleri` | `reports/summary` › `payments` |
| `acik_adisyon` | `uzaktan/tumu` (şubenin açık hesap adedi ve tutarı) |
| `indirim_ikram_iptal` | `reports/summary` (indirim, ikram, iptal, ödenmez, zayi) ve `reports/refunds` (iade toplamı) |
| `en_cok_satanlar` | `reports/products` (maliyetsiz) |
| `saatlik_yogunluk` | `reports/hourly` |
| `sube_karsilastirma` | `uzaktan/tumu` |
| `donem_kiyasi` | `reports/summary` › `previous` |
| `platformlar` | `reports/platforms` |

Dönem: `bugun`, `dun`, `bu_hafta`, `gecen_hafta`, `bu_ay`, `gecen_ay`, `son_7_gun`, `son_30_gun` ya da açık
`baslangic`/`bitis` (en çok 400 gün; Raporlar'ın kuralı). Birden çok şubede şube verilmezse araç "adaylar"la sorar.
Sonraya kalan (bugünkü rapor uçları beslemiyor): "dikkat isteyenler", "kasa farkı" (sayım farkı uzağa gitmiyor),
"neden düştü", yazarkasa dışı satışın ayrı aracı.

## Redis

| Anahtar | İçerik |
|---|---|
| `lafpos:asistan:ayar` | Ayar `{ acik, deneme, gunlukSinir, denemeSubesi, at, kim }` |
| `lafpos:asistan:oturum:<nonce>` | Belirtecin kişisi `{ e, r, u, k }`, EX 2 saat |
| `lafpos:asistan:oturum-sayac:<dakika>:<uid>` | Oturum hız sayacı, EX 2 dk |
| `lafpos:asistan:arac-sayac:<dakika>:<uid>:<araç>` | Araç hız sayacı, EX 2 dk |
| `lafpos:asistan:gun:<tarih>:<uid>` | Günlük görüşme sayacı, EX 2 gün |
| `lafpos:asistan:gunluk` | LIST: araç çağrıları (değer yok), en çok 500, EX 30 gün |
| `lafpos:asistan:gorusme:<id özeti>` | Görüşme özeti (tekilleştirme, SET NX), EX 30 gün |
| `lafpos:asistan:gorusmeler` | LIST: görüşme özeti anahtarları, en çok 200, EX 30 gün |
| `lafpos:asistan:kasa-sayac:<dakika>:<şube>` | Kasa içi asistanın oturum hız sayacı (şube başına; şubesiz kasada `kafe`), EX 2 dk |
| `lafpos:asistan:kasa-gun:<tarih>:<şube>` | Kasa içi asistanın günlük görüşme sayacı (imzalı adres alınınca artar), EX 2 gün |

Ortam hazır değilken bu anahtarların hiçbiri okunmaz ve yazılmaz (kasa anahtarları için: `ELEVENLABS_API_KEY` ve
`ELEVENLABS_POS_AGENT_ID`).

## Kurulum betiği

`npx tsx --env-file=<depo dışı dosya> scripts/elevenlabs-setup.ts --kuru` önce; sonra `--kok https://<Uzaktan adresi>`.
Ajan ElevenLabs'te önceden oluşturulur, kimliği `ELEVENLABS_POS_AGENT_ID`'ye girilir; betik ajan oluşturmaz. Tekrar
çalıştırılabilir: araç gizli değeri (`asilpos_asistani_arac_gizli`) yoksa oluşturur, varsa yalnız `--gizli-yenile` ile
günceller; araçları ajanın kendi araçları arasında adıyla bulur, fark varsa günceller, yoksa oluşturur; ajanın yalnız
yönetilen alanlarını (Türkçe, istem, araç listesi, `enable_auth`, ses kaydı kapalı, en çok 10 dakika, "yalnız metin"
ve istem geçersiz kılma izni, tarayıcıya giden olaylar) farklıysa yazar. Araç listesinde kasa içi asistanın 10 `kasa_`
önekli istemci aracı da vardır (aşağıda "Kasa içi asistan"; aynı ajan). **Geçersiz kılma izinleri:** yazılı sohbet her
görüşmenin başında `conversation_config_override.conversation.text_only` gönderir, kasa görüşmesi ayrıca
`agent.prompt.prompt` (kasanın istemi); ElevenLabs geçersiz kılmaları varsayılan olarak kapalı tutar ve izni açılmamış
alanı görüşme başında reddeder (ajanın Security sekmesi). Betik yalnız bu iki alanın iznini açar
(`platform_settings.overrides.conversation_config_override`, `GECERSIZ_KILMA_IZINLERI`); tarayıcılar başka bir alan
gönderirse izni de oraya eklenir (test iki istemcinin iletisini izinlerle karşılaştırır). İstem izni yetki genişletmez:
Uzaktan'ın araçları belirteçle, kasanın araçları kasadaki kişinin oturumuyla denetlenir. **Olaylar:** ajanın `client_events` listesinde
`agent_response` ve `client_tool_call` yoksa eklenir, listedeki öbür olaylar kalır; liste hiç yoksa yazılmaz. Bu iki alan
ElevenLabs'in belgesinden yazıldı, gerçek ajana karşı denenmedi: ilk kurulumda `--kuru` çıktısında `platform_settings.overrides`
satırı görülmeli, sonra bir deneme görüşmesi açılmalı.
Telefon ajanının kimliği (ve `ELEVENLABS_KORUNAN_AJANLAR`) hedefte, yolda ya da gövdede görülürse durur. Gizli değer
çıktıya yazılmaz. Webhook'u betik oluşturmaz (gizli değeri yalnız oluşturulurken bir kez verilir): ElevenLabs › Settings ›
Webhooks'ta HMAC'li webhook oluşturulur (adres `<kök>/api/asistan-ses/webhook`), gizli değeri Vercel'e girilir, betik
`--webhook <kimlik>` ile yeniden çalıştırılınca ajana bağlanır (yalnız döküm, ses kapalı). Düz `fetch`; yeni paket yok.

## Kasa içi asistan (KEL-4, 13 Aralık 2026)

Kasanın kendi ekranında yazılı asistan: personel soru sorar ("açık adisyonlar", "latte kaç lira", "bugünkü ciro") ve iş
yaptırır. "1 latte kredi kartı" yeni tezgâh satışını açar, ürünü ekler ve ödemeyi alır; "B3'e 2 çay" masaya ekleyip bara
gönderir; "B3'ü nakit kapat, 500 verdi" adisyonu öder ve para üstünü söyler; "yulaf sütü bitti" seçeneği Tükendi yapar.
Ajan Uzaktan'daki asistanla **aynıdır** (`ELEVENLABS_POS_AGENT_ID`): ayrı ajan ve yeni Vercel değişkeni yoktur. Kasa
görüşmesi başta istemi kendi istemiyle geçersiz kılar (`kasaBaslangicIletisi`) ve yalnız `kasa_` önekli araçları kullanır;
Uzaktan'ın araçlarında bu önek yoktur, adlar karışmaz. Kasa araçları **istemci aracıdır**: kasanın tarayıcısında çalışır,
kasanın kendi uçlarını oturumdaki kişinin yetkisiyle çağırır. Sunucu her uçta yetkiyi, günü ve tutarı kendisi denetler;
asistan için yeni para hesabı ve yeni yazma ucu yoktur. Uzaktan'ın sunucu araçları kasa görüşmesinde çalışmaz (başlıktaki
oturum değişkeni belirteç taşımaz, bulut 403 döner); kasa araçları da Uzaktan'da çalışmaz ("Bu araç bu ekranda yok").

Kod: `shared/kasa-asistan.ts` (araç tanımları, istem, ad eşleme), `src/lib/kasa-asistan.ts` (araçların kasadaki işi),
`src/components/KasaAsistani.tsx` (pencere ve görüşme), `server/routes/asistan.ts` (kasanın oturum ucu),
`api/_asistan.ts` `kasaOturumUcu` (bulut), `scripts/elevenlabs-setup.ts` (Uzaktan'la ortak kurulum betiği).

**Açmak:** Vercel'de (AsilPOS Uzaktan'ın projesi) `ELEVENLABS_API_KEY` ve `ELEVENLABS_POS_AGENT_ID` zaten varsa yeni değer
girilmez. (1) Kurulum betiğini bu sürümle bir kez yeniden çalıştırın (yukarıda "Kurulum betiği"; önce `--kuru`): kasanın
10 aracını aynı ajana ekler ve görüşme başında istemin geçersiz kılınmasına izin verir; Uzaktan'ın araçlarına ve istemine
başka dokunmaz. (2) Kasada Yönetim › Ayarlar › Kasa ve gün › **Kasa asistanı**'nı açın (varsayılan kapalı; şube başına).
Kasa AsilPOS Uzaktan'a bağlı olmalı. Betik çalışmadan ayar açılırsa ajan kasa araçlarını tanımaz: asistan yanıt verir ama
satış yapamaz.

**Kimde:** sipariş alma yetkisi olan herkes (sol rayda ve telefonda üst çubukta asistan düğmesi; kısayol Ctrl+J).
Araçlar kişinin yetkisiyle çalışır: ödeme yetkisi olmayan garson satış açar ama ödeme alamaz (adisyon açık kalır, kalemler
bara gitmez); gün özeti rapor yetkisi ister; maliyet ve kâr hiç okunmaz.

**Kurallar:**

- Ad, boy, seçenek ya da ödeme türü tek kayda oturmazsa **hiçbir istek gitmez**; ajana adaylar döner, ajan kişiye sorar.
  İki boylu üründe boy söylenmezse Orta (kasadaki dokunuş gibi); zorunlu seçenek söylenmezse sorulur; tükenen ürün ve
  seçenek satılmaz; fiyatı ekrandan girilen ürün asistanla satılmaz.
- Hızlı satış tezgâh satışıdır ve kalemler ödeme alınınca bara gider (kasadaki "Öde" gibi): ödeme alınmazsa bara bir şey
  düşmez.
- Ödeme ödeme penceresinin yolundan geçer: yazarkasa otomatik gönderimdeyse ödeme cihaza gider ve müşteri cihazda ödeyince
  kapanır; penceredeki onaylar (telefondan yemek kartı, cihazsız kart) aynı metinle sorulur; yetkili PIN'i gerekirse
  sorulur; fiş basılır. Bölünmüş, kısmen ödenmiş, online ya da platform siparişi, oda sayacı, açık hesap, mobil para ve
  online türü asistanla ödenmez: kartın "Ödeme için adisyonu aç" düğmesi adisyonu açar, ödeme oradan alınır.
- İptal, iade, indirim, ikram, fiyat değişikliği, gün sonu ve kasa hareketi asistanla yapılmaz.
- Her işlemin sonucu ajanın yanıtından ayrı bir kartla ekranda görünür (ne satıldı, tutar, ödeme türü, para üstü).

**Görüşme:** yalnız yazılı (metin kipi; ses yok, ElevenLabs'in ses ücreti yok). Pencere kapansa da görüşme sürer;
5 dakika boşta kalınca kasa kapatır, ajanın görüşme başına süresi (10 dakika) dolunca ElevenLabs kapatır; pencerede
"Yeniden başlat" ile yenisi açılır. Bulut şube başına günde en çok 200 görüşme (`KASA_GUNLUK_GORUSME`) ve dakikada 10
oturum verir; sınır dolunca kasa Türkçe nedeni gösterir. Buluta yalnız kişinin rolü gider (ad, PIN ve adisyon gitmez);
ElevenLabs anahtarı kasaya ve tarayıcıya gelmez. Kasa görüşmeleri AsilPOS'ta saklanmaz: kasa görüşmesi `kaynak: kasa`
dinamik değişkenini taşır, webhook onu Uzaktan'ın görüşme geçmişine yazmaz; dökümü ElevenLabs'in kendi panelinde durur.

**Kapalıyken:** ayar kapalıysa kasa buluta istek göndermez, düğme görünmez. Vercel'de ElevenLabs anahtarı ya da ajan
kimliği yoksa (ya da biçimsizse) bulut ucu 404 döner, Redis'e ve ElevenLabs'e gitmez; kasa "Asistan henüz kurulmadı" der.
Kasa için Uzaktan'ın öbür değişkenleri (araç ve oturum gizlisi, webhook) gerekmez.

## Testler

`tests/asistan-belirtec.test.ts` (belirteç: üret/doğrula, bozuk imza, başka anahtar, süre, ömür, sürüm, boy; webhook
imzası SDK algoritmasıyla, eski ve gelecek damga; ortam), `tests/asistan-uzaktan.test.ts` (gerçek işleyiciyle: ayar
yalnız sahip; oturum ucu kapalı, deneme, köken, günlük sınır, anahtar yok: ElevenLabs sahtesi hiç çağrılmaz; araç kapısı
gizli değer, belirteç, rol değişti, üye silindi, kapsam dışı şube, hız sınırı, şema dışı gövde hepsi 403 ve aynı metin;
okuma araçları rol, maliyet yok, "₺" biçimi, kötü niyetli ürün adı; webhook imzasız/bozuk/eski 401, tekrar eden görüşme
tek kayıt, başka ajan saklanmaz; anahtarsızken mevcut uçların yanıtı ve Redis komutları aynı), `tests/asistan-kurulum.test.ts`
(kurulum betiği sahte istemciyle: ikinci çalıştırma yazmaz, `--kuru` yazmaz, telefon ajanında durur, gizli değer çıktıda yok).
Kasa içi asistan: `tests/kasa-asistan.test.ts` (araçlar gerçek kasa sunucusuyla: "1 latte kredi kartı" satışı ve kapanış,
boy, seçenek, para üstü, belirsiz ad ve ödeme türünde hiçbir istek gitmemesi, zorunlu seçenek, tükendi, masaya ekleme ve
ödeme, ödeme yetkisi olmayan garson, telefondan yemek kartı onayı, yazarkasaya gönderim, kısmen ödenmiş adisyon, gün özeti
yetkisi ve maliyetsiz yanıt), `tests/kasa-asistan-bulut.test.ts` (kasa → bulut → sahte ElevenLabs: yalnız rol gider,
ayar kapalıyken istek yok, anahtar ya da ajan yoksa kapalı, Uzaktan araçlarının başlık değişkeni belirteç taşımaz, imza,
günlük ve dakikalık sınır, ElevenLabs hatası), `tests/asistan-uzaktan.test.ts` (kasa görüşmesi webhook'ta saklanmaz),
`tests/asistan-kurulum.test.ts` (kasa araçları aynı ajana, `kasa_` öneki, adlar çakışmaz, istem izni), e2e `kasa-asistan`
akışı (sahte ElevenLabs bağlantısıyla pencereden satış; ilk iletide istem ve metin kipi).
