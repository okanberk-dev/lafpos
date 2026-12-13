# Kasa Asistanı: AsilPOS Uzaktan'da sesli ve yazılı asistan (ElevenLabs)

EL1 planının kasa payı. Bu belge KEL-1'i (çekirdek ve ayar) ve KEL-2'yi (yazılı sohbet kartı, Tükendi ve servis modu
taslakları) anlatır; bas-konuş KEL-2b'de, telaffuz sözlüğü KEL-3'te (ikisi de yapılmadı); görüşme geçmişi (KEL-3'ün ilk
yarısı) aşağıda, "Görüşme geçmişi"nde. Asil yönetim panelinin asistanından (lafmaliyet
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
| `ELEVENLABS_POS_AGENT_ID` | Kasa ajanının kimliği (telefon ajanınınkinden ayrı) |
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
| `GET asistan-ses/gecmis` | sahip | `{ demo, hazir, gorusmeler }`: son 20 görüşmenin özeti, en yenisi önce |
| `POST asistan-ses/oturum` | Uzaktan üyesi, aynı köken | `{ kanal?: "yazili" \| "sesli" }` → imzalı adres, belirteç, dinamik değişkenler |
| `POST asistan-ses/arac/<ad>` | ElevenLabs | başlıklar `X-Agent-Secret`, `X-Asistan-Oturum`; gövde aracın şeması |
| `POST asistan-ses/webhook` | ElevenLabs | `ElevenLabs-Signature`; yalnız `post_call_transcription` |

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
5. Geçen her çağrı asistan günlüğüne kısa satır yazar: araç, dönem, üye, rol, kanal (değer yok; en çok son 500 çağrı).
   Süre listenindir, satırın değil: her çağrı listenin süresini yeniden 30 güne kurar. Satır 500 yeni çağrının arkasında
   kalınca ya da 30 gün hiç çağrı olmayınca silinir; kullanım sürdükçe 30 günü aşabilir.
6. **Webhook**: ham gövde ve `ElevenLabs-Signature` (`t=<sn>,v0=<hex HMAC-SHA256(gizli, "<t>.<gövde>")>`; SDK'nın
   `constructEvent`'iyle aynı algoritma, paket eklenmeden; aynı test vektörüyle kilitli). İmzasız, bozuk ya da 30 dakikadan
   eski zaman damgalı istek 401. Yalnız `post_call_transcription` ve yalnız `ELEVENLABS_POS_AGENT_ID`'nin olayı (telefon
   ajanının müşteri görüşmeleri saklanmaz); asistan kapalıyken saklanmaz; `conversation_id` ile tekilleşir. Saklanan özet:
   tarih, süre, okunan rapor sayısı ve adları, durum, hata, kanal, ElevenLabs'in özet metni (kırpılmış), oturum
   kimliği. Döküm, ses ve dinamik değişkenler AsilPOS'ta saklanmaz (döküm ElevenLabs hesabının görüşme geçmişinde,
   ElevenLabs'in saklama süresince kalır; kurulum betiği yalnız ses kaydını kapatır). 30 gün.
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
| `lafpos:asistan:gunluk` | LIST: araç çağrıları (değer yok), en çok 500, EX 30 gün (her çağrıda yeniden; satır başına değil) |
| `lafpos:asistan:gorusme:<id özeti>` | Görüşme özeti (tekilleştirme, SET NX), EX 30 gün |
| `lafpos:asistan:gorusmeler` | LIST: görüşme özeti anahtarları, en çok 200, EX 30 gün |

Ortam hazır değilken bu anahtarların hiçbiri okunmaz ve yazılmaz.

## Görüşme geçmişi

Erişim'deki Asistan kartının altında, ortam hazırken "Son görüşmeler" (yalnız sahip): her görüşmenin başladığı an, süresi,
kanalı (sesli, yazılı), kaç rapor okunduğu, ElevenLabs'in özeti ve yarıda kaldıysa nedeni. Kaynak webhook'un sakladığı
özettir (yukarıda, 6. adım); görüşme bittikten birkaç dakika sonra gelir, 30 gün durur. AsilPOS döküm ve ses
saklamadığından ekranda da yoktur; döküm ElevenLabs hesabının görüşme geçmişinde kalır (ElevenLabs'in saklama süresi;
kartın alt notu bunu söyler). Kimin sorduğu bu listede gösterilmez: görüşme özeti üyeyi yazmaz, ama asistan günlüğü geçen
her araç çağrısının üyesini son 500 çağrı içinde ve son çağrıdan 30 gün sonrasına dek (yukarıda, 5. adım), oturum kaydı
da belirtecin kişisini 2 saat tutar (2. adım; özetteki oturum kimliği bu süre içinde üyeye bağlanabilir); oturum kimliği
ekrana gitmez. "Kaç rapor okunduğu" yalnız raporu getiren rapor aracı çağrısını sayar: ekran araçları (`sayfa_ac`,
`tukendi_taslagi`, `servis_modu_taslagi`) ve raporu getirmeyen çağrı sayılmaz, adları da listeye girmez. Raporu getirmeyen
çağrı: ElevenLabs'in hata saydığı yanıt (reddedilen 403, 500, zaman aşımı 504; dökümde `tool_results[].is_error`),
engellediği ya da çağırmadığı araç (`tool_results[].is_blocked`, `tool_has_been_called: false`) ya da araç ucunun 200
ile döndürdüğü `tamam: false` (rapor okunamadı, kasadan henüz veri yok, hangi şube sorusu; `tool_results[].result_value`).
Sonuç çağrıya `request_id` ile eşlenir; sonucu olan çağrıda sonuç kazanır. Sonucu dökümde olmayan çağrı, ElevenLabs onu
`tool_calls[].tool_has_been_called: false` (söz kesildi, görüşme araç çalışmadan bitti) diye yazmadıysa sayılır. Bu kural
0.50.0'la geldi: daha önce yazılan kayıtlarda (en çok 30 gün) ekran araçları okunurken düşülür, ama hata ile dönen rapor
çağrısı kayıtta ayırt edilemez ve sayılmış olabilir.

`GET asistan-ses/gecmis` listenin ilk 20 anahtarını (`LRANGE`) ve kayıtlarını tek `MGET`'le okur; yazmaz. Listede yalnız
görüşme özetinin anahtar biçimi okunur, süresi dolmuş ya da bozuk kayıt atlanır. Örnek görünümde ve ortam hazır değilken
boş liste döner, Redis'e gidilmez. Asistan kapatılsa da geçmiş görünür. Kart açılınca bir kez okunur, "Yenile" ile
yeniden sorulur; yoklanmaz.

## Kurulum betiği

`npx tsx --env-file=<depo dışı dosya> scripts/elevenlabs-setup.ts --kuru` önce; sonra `--kok https://<Uzaktan adresi>`.
Ajan ElevenLabs'te önceden oluşturulur, kimliği `ELEVENLABS_POS_AGENT_ID`'ye girilir; betik ajan oluşturmaz. Tekrar
çalıştırılabilir: araç gizli değeri (`asilpos_asistani_arac_gizli`) yoksa oluşturur, varsa yalnız `--gizli-yenile` ile
günceller; araçları ajanın kendi araçları arasında adıyla bulur, fark varsa günceller, yoksa oluşturur; ajanın yalnız
yönetilen alanlarını (Türkçe, istem, araç listesi, `enable_auth`, ses kaydı kapalı, en çok 10 dakika, "yalnız metin"
geçersiz kılma izni, tarayıcıya giden olaylar) farklıysa yazar. **Yalnız metin izni:** yazılı sohbet her görüşmenin başında
`conversation_config_override.conversation.text_only` gönderir; ElevenLabs geçersiz kılmaları varsayılan olarak kapalı
tutar ve izni açılmamış alanı görüşme başında reddeder (ajanın Security sekmesi). Betik yalnız bu alanın iznini açar
(`platform_settings.overrides.conversation_config_override.conversation.text_only`, `GECERSIZ_KILMA_IZINLERI`); tarayıcı
başka bir alan gönderirse izni de oraya eklenir (test ikisini karşılaştırır). **Olaylar:** ajanın `client_events` listesinde
`agent_response` ve `client_tool_call` yoksa eklenir, listedeki öbür olaylar kalır; liste hiç yoksa yazılmaz. Bu iki alan
ElevenLabs'in belgesinden yazıldı, gerçek ajana karşı denenmedi: ilk kurulumda `--kuru` çıktısında `platform_settings.overrides`
satırı görülmeli, sonra bir deneme görüşmesi açılmalı.
Telefon ajanının kimliği (ve `ELEVENLABS_KORUNAN_AJANLAR`) hedefte, yolda ya da gövdede görülürse durur. Gizli değer
çıktıya yazılmaz. Webhook'u betik oluşturmaz (gizli değeri yalnız oluşturulurken bir kez verilir): ElevenLabs › Settings ›
Webhooks'ta HMAC'li webhook oluşturulur (adres `<kök>/api/asistan-ses/webhook`), gizli değeri Vercel'e girilir, betik
`--webhook <kimlik>` ile yeniden çalıştırılınca ajana bağlanır (yalnız döküm, ses kapalı). Düz `fetch`; yeni paket yok.

## Testler

`tests/asistan-belirtec.test.ts` (belirteç: üret/doğrula, bozuk imza, başka anahtar, süre, ömür, sürüm, boy; webhook
imzası SDK algoritmasıyla, eski ve gelecek damga; ortam), `tests/asistan-uzaktan.test.ts` (gerçek işleyiciyle: ayar
yalnız sahip; oturum ucu kapalı, deneme, köken, günlük sınır, anahtar yok: ElevenLabs sahtesi hiç çağrılmaz; araç kapısı
gizli değer, belirteç, rol değişti, üye silindi, kapsam dışı şube, hız sınırı, şema dışı gövde hepsi 403 ve aynı metin;
okuma araçları rol, maliyet yok, "₺" biçimi, kötü niyetli ürün adı; webhook imzasız/bozuk/eski 401, tekrar eden görüşme
tek kayıt, başka ajan saklanmaz; okunan rapor sayısı ekran aracını, hata ile ve `tamam: false` ile dönen, engellenen ve çağrılmayan çağrıyı saymaz;
geçmiş yalnız sahip, en yenisi önce, oturum ve gizli dize yok, bozuk ve yabancı anahtar
atlanır, ortam yokken Redis'e gidilmez; anahtarsızken mevcut uçların yanıtı ve Redis komutları aynı), `tests/asistan-kurulum.test.ts`
(kurulum betiği sahte istemciyle: ikinci çalıştırma yazmaz, `--kuru` yazmaz, telefon ajanında durur, gizli değer çıktıda yok).
