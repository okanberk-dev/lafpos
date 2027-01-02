# Kasa Asistanı: AsilPOS Uzaktan'da sesli ve yazılı asistan (ElevenLabs)

EL1 planının kasa payı. Bu belge KEL-1'i (çekirdek ve ayar) ve KEL-2'yi (yazılı sohbet kartı, Tükendi ve servis modu
taslakları) anlatır; bas-konuş KEL-2b'de, telaffuz sözlüğü KEL-3'te (ikisi de yapılmadı); görüşme geçmişi (KEL-3'ün ilk
yarısı) "Görüşme geçmişi"nde, kasanın içindeki asistan (KEL-4) "Kasa içi asistan"da, onunla sesle konuşma ve satışın iki
aşamalı onayı "Sesle konuşma"da, ayrı ajanı ve kurulum düğmesi "Kasa asistanının ajanı"nda. Asil yönetim panelinin
asistanından (lafmaliyet
`docs/ASISTAN-SES.md`) bağımsızdır: iki depo birbirini çağırmaz, ortak paket yoktur; belirteç biçimi ve araç başlıkları
aynıdır.

Kod: `api/_asistan.ts` (uçlar), `api/_asistan-belirtec.ts` (belirteç, webhook imzası, ortam), `api/_asistan-araclar.ts`
(okuma araçları ve ElevenLabs araç tanımı), `shared/asistan.ts` (ekranla ortak sözleşme), `src/pages/kontrol/AsistanKarti.tsx`
(Uzaktan yönetim › Erişim'deki kart), `api/_asistan-kurulum.ts` (ElevenLabs kurulumunun çekirdeği), `scripts/elevenlabs-setup.ts`
(Uzaktan'ın asistanının kurulum betiği). Yönlendirme `api/uzaktan.ts`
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
- **Kasadaki asistan ayrıdır** ve yalnız `ELEVENLABS_API_KEY` ister. Ajanı canlı yayında, kasada asistan ilk açılınca
  **kendiliğinden kurulur** ve AsilPOS'un her yeni sürümünden sonraki ilk açılışta güncellenir (0.146.0; aşağıda "Kasa asistanının
  ajanı"). Aynı karttaki "Kasa asistanını kur / Güncelle" düğmesi yedektir: kurulum olmuyorsa önizlemesi nedenini yazar.
- **Kasadaki asistanla sesle konuşulur** (0.145.0): asistan penceresindeki mikrofon düğmesi ya da F8 basılı tutulur. Koşulu:
  kasada otomatik kilit 1 ile 10 dakika arası (harcama sınırlarını kurulum kendisi yazar). Satış ve
  ödeme, yazılı da sesli de olsa, ekranda iki kez onaylanmadan alınmaz.

## Ortam değişkenleri (adlar; değerler hiçbir yere yazılmaz)

| Ad | Ne |
|---|---|
| `ELEVENLABS_API_KEY` | ElevenLabs anahtarı; yalnız sunucuda (imzalı adres ve kurulum). Kasa asistanını kurmak için ajanlara yazma izni (`convai_write`) olmalı |
| `ELEVENLABS_POS_AGENT_ID` | Uzaktan'daki rapor asistanının ajanı (telefon ajanınınkinden ayrı). Kasa içi asistan bunu kullanmaz: kendi ajanının kimliği Redis'tedir |
| `ELEVENLABS_KORUNAN_AJANLAR` | İsteğe bağlı, virgülle: kurulumun asla yazmayacağı başka ajanlar (telefon ajanı zaten korunur) |
| `AGENT_TOOL_SECRET` | Araç başlığının (`X-Agent-Secret`) gizli değeri, en az 32; ElevenLabs'te "secret" olarak durur |
| `AGENT_SESSION_SECRET` | Oturum belirtecinin imza anahtarı, en az 32; `AGENT_TOOL_SECRET`'tan farklı olmalı |
| `ELEVENLABS_WEBHOOK_SECRET` | Görüşme sonrası webhook'un HMAC gizli değeri |
| `ASISTAN_ISLETME_ADI` | İsteğe bağlı: Uzaktan'daki asistanın andığı işletme adı (yoksa "işletmeniz"; kodda işletme adı yok). Kasa içi asistan işletme adı söylemez |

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
| `GET asistan-ses/kasa-kurulum` | sahip | `{ demo, anahtar, onizlemeDagitimi, etkin, guncel, yarim, at }`; ajan kimliği yok |
| `POST asistan-ses/kasa-kurulum/onizle` | sahip, aynı köken | Kuru çalıştırma: plan ve `onay` (planın özeti); hiçbir şey yazmaz |
| `POST asistan-ses/kasa-kurulum` | sahip, aynı köken | `{ onay }`: plan hâlâ aynıysa kurar ya da günceller; `{ …durum, tutmayan }` |
| `POST asistan-ses/kasa-oturum` | kasa sunucusu, kafe anahtarıyla imzalı | `{ rol, sube?, kisi, kanal }` → kasa ajanının tek kullanımlık imzalı adresi ve bitişi |

## Güvenlik akışı

1. Üye Uzaktan'da oturum açmıştır (üye jetonu). Parolalı ya da parolasız görünümde asistan yok (kişi bilinmez).
2. **Oturum ucu** sırasıyla: ortam hazır mı; aynı köken (Origin, Uzaktan'ın kendi adresi); örnek görünüm değil; üye
   oturumu; ayarda açık mı; deneme modunda yalnız sahip; kişi başı dakikada 6 istek; günlük görüşme sınırı (imzalı
   adres alınmadan önce bakılır, alındıktan sonra sayılır: ElevenLabs düşerse hak yanmaz). Kapsam: deneme şubesi
   seçiliyse yalnız o şube, değilse üyenin şubeleri (`docs/07-UZAKTAN-ERISIM.md` §4 "Üye başına şube"), üye sınırsızsa
   bütün şubeler; hiç şubesi olmayan üye 403 `uye_subesiz` alır. Sonra ElevenLabs'ten imzalı adres (`GET /v1/convai/conversation/get-signed-url`,
   anahtar yalnız `xi-api-key` başlığında; hata 502 ve anlaşılır Türkçe metin, anahtar ve yanıt sızmaz) ve kısa ömürlü
   **oturum belirteci**: `<yük base64url>.<HMAC-SHA256 base64url>` (`asistan-ses:` önekli; Asil yönetim paneliyle aynı
   biçim). Yük: sürüm, üyenin opak kimliği (e-postanın HMAC'i; e-posta ElevenLabs'e gitmez), rol, kapsam, kanal, bitiş
   (2 saat), nonce. Belirtecin kişisi Redis'te nonce ile durur (2 saat).
3. Tarayıcı ajana `secret__oturum` (belirteç; modele gitmez, yalnız araç başlığında), `isletme`, `kullanici_rolu` ve
   `oturum_kimligi` dinamik değişkenlerini verir.
4. **Araç kapısı** sırasıyla: ortam; `X-Agent-Secret` (sabit süreli); belirteç (imza metin olarak sabit sürede, süre,
   biçim, sürüm); araç listede mi; ayar açık mı, deneme kuralı (rol ve kapsam: ayar sonradan değişirse eski belirteç
   genişlemez); oturum kaydı belirteçle aynı mı; üye Redis'ten **önbelleksiz** okunur, hâlâ var ve rolü aynı mı (panelden
   kaldırılan ya da rolü değişen üyenin belirteci hemen düşer), şubeleri de o anki kayıttan: görüşme sürerken daraltılan
   üyenin araçları hemen dar kümeyle çalışır, genişletme eski belirtecin kapsamını genişletmez, hiç şubesi kalmadıysa 403; aracın rol izni; kişi + araç başına dakikada 20 çağrı;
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
  ucun nedeni ekranın dilinde kartta görünür.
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

Para birimi (KP-11, 1. dilim): `acik_adisyon` ve `sube_karsilastirma` başka para birimiyle çalışan şubenin satırına
`paraBirimi` ekler ve okunur tutarı o birimle yazar ("KES 5,260"); `sube_karsilastirma`da `toplam` yalnız Türk lirasıyla
çalışan şubelerin, öteki şubenin satırında `toplamaDahil: false`, kendi günü (`tarih`) ve `not`. Bütün şubeler Türk lirasıyla
çalışırken çıktı aynı. Tek şubenin rapor araçları (`bugun_ciro` ve ötekiler; 3. dilim) başka para birimli şubede çıktıya
`paraBirimi` ekler (şubenin sürüm kaydındaki `p`); `guvenliCikti` birimi içteki nesnelere de geçirir (kıyas, ödeme, ürün,
saat satırları), bütün okunur tutarlar o birimle. Türk lirası şubede alan yok, çıktı bayt bayt aynı.

Dönem: `bugun`, `dun`, `bu_hafta`, `gecen_hafta`, `bu_ay`, `gecen_ay`, `son_7_gun`, `son_30_gun` ya da açık
`baslangic`/`bitis` (en çok 400 gün; Raporlar'ın kuralı). Birden çok şubede şube verilmezse araç "adaylar"la sorar.
Sonraya kalan (araçların okuduğu uçlar beslemiyor): "dikkat isteyenler" ve "kasa farkı" (ikisi de Uzaktan'a yalnız kasanın
canlı özetinde gider: günün uyarıları ve son kapanan günün beklenen, sayılan ve fark tutarı, `server/sync/cloud.ts`
`lastCloseCard`; araçların okuduğu rapor uçları ve `uzaktan/tumu` bunları taşımaz) ve "neden düştü". Yazarkasadan geçmeyen
satışın ayrı aracı da yok (tutar `reports/summary` › `offDevice`'ta var).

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
| `lafpos:asistan:kasa-sayac:<dakika>:<şube>` | Kasa içi asistanın oturum hız sayacı (şube başına: başlıktaki ya da gövdedeki şube etiketi; şubesiz kasada `kafe`), EX 2 dk |
| `lafpos:asistan:kasa-kisi-sayac:<dakika>:<kişi>` | Aynı sayaç kişi başına (opak kimlik), EX 2 dk |
| `lafpos:asistan:kasa-gun:<tarih>:<şube>` | Kasa içi asistanın yazılı günlük görüşme sayacı (imzalı adres alınınca artar), EX 2 gün |
| `lafpos:asistan:kasa-ses-gun:<tarih>:<şube>` | Sesli görüşmenin ayrı günlük sayacı (kasada ses henüz yok), EX 2 gün |
| `lafpos:asistan:kasa-kisi-gun:<tarih>:<kanal>:<kişi>` | Kişinin günlük görüşme sayacı, EX 2 gün |
| `lafpos:asistan:kasa-ajan` | Kasa asistanının ajanı ve araçları: `{ isaret, ajan, araclar, etkin, surum, at, kim }`. Kurulumun yazabildiği kimliklerin listesi budur; kalıcı |
| `lafpos:asistan:kasa-kurulum-kilit` | Aynı anda tek kurulum, EX 90 sn |
| `lafpos:asistan:kasa-kurulum-oto` | Kendiliğinden kurulumun son denemesi (`suruyor` ya da `olmadi`), EX 10 dk |

Ortam hazır değilken bu anahtarların hiçbiri okunmaz ve yazılmaz (kasa anahtarları için yalnız `ELEVENLABS_API_KEY`).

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

## Kurulum betiği (Uzaktan'ın asistanı)

`npx tsx --env-file=<depo dışı dosya> scripts/elevenlabs-setup.ts --kuru` önce; sonra `--kok https://<Uzaktan adresi>`.
Ajan ElevenLabs'te önceden oluşturulur, kimliği `ELEVENLABS_POS_AGENT_ID`'ye girilir; betik ajan oluşturmaz. Tekrar
çalıştırılabilir: araç gizli değeri (`asilpos_asistani_arac_gizli`) yoksa oluşturur, varsa yalnız `--gizli-yenile` ile
günceller; araçları ajanın kendi araçları arasında adıyla bulur, fark varsa günceller, yoksa oluşturur; ajanın yalnız
yönetilen alanlarını (Türkçe, istem, araç listesi, `enable_auth`, ses kaydı kapalı, en çok 10 dakika, "yalnız metin"
ve istem geçersiz kılma izni, tarayıcıya giden olaylar) farklıysa yazar. Kasanın araçları bu ajana eklenmez (0.144.0'dan
önce eklenenler ajanda kalır, zararsızdır: yalnız kasanın tarayıcısında çalışırlar). Betiğin çekirdeği (`kur`, yazma kapısı,
ağ istemcisi) kasa asistanının düğmesiyle ortaktır: `api/_asistan-kurulum.ts`. **Geçersiz kılma izinleri:** yazılı sohbet her
görüşmenin başında `conversation_config_override.conversation.text_only`, İngilizcede ayrıca `agent.prompt.prompt` gönderir;
ElevenLabs geçersiz kılmaları varsayılan olarak kapalı tutar ve izni açılmamış alanı görüşme başında reddeder (ajanın Security sekmesi). Betik yalnız bu iki alanın iznini açar
(`platform_settings.overrides.conversation_config_override`, `GECERSIZ_KILMA_IZINLERI`); tarayıcı başka bir alan
gönderirse izni de oraya eklenir (test iki istemcinin iletisini kendi ajanının izinleriyle karşılaştırır). İstem izni yetki genişletmez:
Uzaktan'ın araçları belirteçle denetlenir. **Olaylar:** ajanın `client_events` listesinde
`agent_response` ve `client_tool_call` yoksa eklenir, listedeki öbür olaylar kalır; liste hiç yoksa yazılmaz. Bu iki alan
ElevenLabs'in belgesinden yazıldı, gerçek ajana karşı denenmedi: ilk kurulumda `--kuru` çıktısında `platform_settings.overrides`
satırı görülmeli, sonra bir deneme görüşmesi açılmalı.
Telefon ajanının kimliği (ve `ELEVENLABS_KORUNAN_AJANLAR`) hedefte, yolda ya da gövdede görülürse, hedef kasa asistanının
ajanıysa da durur. Gizli değer
çıktıya yazılmaz. Webhook'u betik oluşturmaz (gizli değeri yalnız oluşturulurken bir kez verilir): ElevenLabs › Settings ›
Webhooks'ta HMAC'li webhook oluşturulur (adres `<kök>/api/asistan-ses/webhook`), gizli değeri Vercel'e girilir, betik
`--webhook <kimlik>` ile yeniden çalıştırılınca ajana bağlanır (yalnız döküm, ses kapalı). Düz `fetch`; yeni paket yok.

## Kasa içi asistan (KEL-4, 13 Aralık 2026)

Kasanın kendi ekranında yazılı ve sesli asistan: personel soru sorar ("açık adisyonlar", "latte kaç lira", "bugünkü ciro") ve iş
yaptırır. "1 latte kredi kartı" yeni tezgâh satışını açar, ürünü ekler ve ekranda iki kez onaylanınca ödemeyi alır; "B3'e 2 çay" masaya ekleyip bara
gönderir; "B3'ü nakit kapat, 500 verdi" adisyonu öder ve para üstünü söyler; "yulaf sütü bitti" seçeneği Tükendi yapar.
Ajanı **ayrıdır** (0.144.0; aşağıda "Kasa asistanının ajanı"): Uzaktan'ın rapor araçlarını taşımaz, yalnız `kasa_` önekli
araçları vardır. Kasa araçları **istemci aracıdır**: kasanın tarayıcısında çalışır, kasanın kendi uçlarını oturumdaki
kişinin yetkisiyle çağırır. Sunucu her uçta yetkiyi, günü ve tutarı kendisi denetler; asistan için yeni para hesabı ve yeni
yazma ucu yoktur. İstem ajanda durur; kasa görüşme başında yalnız "yalnız metin" bayrağını (yazılıda) ve değişkenleri gönderir
(`kasaBaslangicIletisi`).

Kod: `shared/kasa-asistan.ts` (araç tanımları, istem, sınırlar, ad eşleme), `shared/asistan-model.ts` (model ve ses ayarları),
`src/lib/kasa-asistan.ts` (araçların kasadaki işi), `src/components/KasaAsistani.tsx` (pencere ve görüşme),
`server/routes/asistan.ts` (kasanın oturum ucu), `api/_asistan.ts` `kasaOturumUcu` ve `kurulumUcu` (bulut),
`api/_asistan-kurulum.ts` `kasaKur` (kurulum), `src/pages/kontrol/KasaAsistaniKurulumu.tsx` (kurulum düğmesi).

**Açmak:** (1) Vercel'de (AsilPOS Uzaktan'ın projesi) `ELEVENLABS_API_KEY` olmalı; öbür değerler gerekmez. (2) AsilPOS Uzaktan ›
Uzaktan yönetim › Erişim › Asistan kartında kurmak gerekmez: ajan ilk açılışta kendiliğinden kurulur (düğme yedektir). (3) Kasada Yönetim › Ayarlar
ve yedek › Kasa ve gün › **Kasa asistanı**'nı açın (varsayılan kapalı; şube başına). Kasa AsilPOS Uzaktan'a bağlı olmalı.
İlk açılışta kurulum yetişmezse kasa asistanın hazırlandığını söyler, bir dakika sonra açılır; kurulamıyorsa "Asistan henüz kurulmadı" der. Ajanın ayarı bu sürümle uyuşmazsa ElevenLabs görüşmeyi
başlatmadan kapatır (`error` olayı `override_error`); kasa bunu yalnız o rette "ajanın ayarları bu sürümle uyuşmuyor" diye
söyler ve sahibi aynı karttan günceller. Görüşme başka bir nedenle başlamadan kapanırsa (kota, ElevenLabs'in hatası, kopan ağ)
kurulum söylenmez, yeniden denenmesi istenir. Hiç açılmayan bağlantı "bağlantı koptu" der.

**Yanıtın dili (0.99.0).** Asistan, ekranını Türkçe görene Türkçe, İngilizce görene İngilizce yanıt verir. Kasada İngilizce
kuralı ajanın isteminin içindedir; görüşme yalnız `yanit_dili` değişkenini verir ("Türkçe" ya da "İngilizce", kapalı liste).
Kasada kişinin son iletisinin dili önce gelir (Türkçe ekranda İngilizce yazana İngilizce), anlaşılmıyorsa ekranın dili.
Uzaktan'ın görüşmesi İngilizcede istemi (betiğin ajana yazdığı aynı metin, `shared/asistan-istemci.ts` `UZAKTAN_SISTEM_ISTEMI`,
artı `UZAKTAN_INGILIZCE_KURALI`) görüşme başında geçersiz kılar, bunun için yukarıdaki istem izni gerekir. İzin yazılmamışsa
yalnız İngilizce görüşme başlamaz ve panel kurulumun yenilenmesi gerektiğini söyler. Araçlar,
parametreleri ve ajana dönen iletiler iki dilde de Türkçedir; ajan kişiye çevirerek anlatır, ürün ve masa adlarını çevirmez
(`tests/asistan-dil.test.ts`).

**Kimde:** sipariş alma yetkisi olan herkes (sol rayda ve telefonda üst çubukta asistan düğmesi; kısayol Ctrl+J).
Araçlar kişinin yetkisiyle çalışır: ödeme yetkisi olmayan garson satış açar ama ödeme alamaz (adisyon açık kalır, kalemler
bara gitmez); gün özeti rapor yetkisi ister; maliyet ve kâr hiç okunmaz.

**Kurallar:**

- Ad, boy, seçenek ya da ödeme türü tek kayda oturmazsa **hiçbir istek gitmez**; ajana adaylar döner, ajan kişiye sorar.
  İki boylu üründe boy söylenmezse Orta (kasadaki dokunuş gibi); zorunlu seçenek söylenmezse sorulur; tükenen ürün ve
  seçenek satılmaz; fiyatı ekrandan girilen ürün asistanla satılmaz.
- Hızlı satış her seferinde **yeni** bir tezgâh adisyonu açar ve kalemler ödeme alınınca bara gider (kasadaki "Öde" gibi):
  ödeme alınmazsa bara bir şey düşmez. Kasiyerin ekrandaki tezgâh taslağı (bu sekmenin boş tezgâh adisyonu) yeniden
  kullanılmaz: onun gönderilmemiş kalemleri yalnız tarayıcıda durur, asistan onu kapatsaydı kaybolurlardı. Kalemler
  eklenemezse (ürün az önce tükendi, yetkili PIN'inden vazgeçildi) satışın az önce açtığı boş tezgâh adisyonu kapatılır
  (kasadaki "Masayı boşalt" gibi): her başarısız deneme açık listede boş bir adisyon bırakmaz. Masaya eklemede açılan
  adisyon kapatılmaz: masa bu arada başka cihazda açıldıysa sunucu o adisyonu döner, o cihazın gönderilmemiş kalemi olabilir.
  Adisyonda bu ekranda gönderilmemiş kalem varsa (sepet ya da kasaya ulaşamamış gönderim) asistan ödeme almaz, kart
  ödeme ekranını açar.
- Adisyon sözü: "#12", "adisyon 12", "fiş 12", "sipariş 12" adisyon numarasıdır; yalnız sayı ("5") masadır, "5 numara",
  "5 nolu", "no 5" de (Türkçede çoğunlukla masanın numarası; başka masada açık #5 adisyonu alınmaz): adı o sayı olan
  ya da adında o sayı ayrı sözcük geçen masa ("Masa 5", "Masa 05"; "Masa 15" ve "B5" değil). Böyle masa yoksa adı o
  sayıyla biten masalar ("S5", "B5") yalnız aday olur, ajan kişiye sorar; numara tahmin edilmez, "#5" önerilmez. Birden
  çok masa ya da aynı numaralı birden çok açık adisyon (sitenin siparişi sitenin numarasını taşır, kasanınkiyle
  çakışabilir) tutarsa hiçbir şey yapılmaz, ajana adaylar döner. Adaylar çözülebilir biçimdedir: "#12 Tezgâh", "#12
  Online", masalı site siparişi "#12 B3 Online", masada iki adisyon "#41 Masa 5" ve "#42 Masa 5"; ajan kişinin seçtiğini
  aynen gönderince tek adisyona iner ("12 tezgah", "tezgah 12" de olur). Seçilen ad da birden çok adisyona uyarsa yeniden
  sorulmaz, iş ekrandan yapılır. Masanın adisyonu kasanınkidir: sitede ödenmiş QR siparişi masada dursa da sayılmaz
  (sunucunun kuralı). Ardından masa gelen numara ("5 nolu masa", "12 numaralı masa", "5 no masa", "5. masa") Türkçede
  masanın numarasıdır: yalnız sayı gibi masa aranır; başka masada açık #5 adisyonu alınmaz. Ardından başka bir söz gelince
  ("5 nolu tezgah") "5 tezgah" gibi önce o adlı masa ("Tezgah 5") aranır, yoksa türüyle numara (#5 tezgâh satışı).
  "#5 masa" ve "adisyon 5 masa" açıkça adisyondur. Sayının ve sözün eki söz sayılmaz: "3'ü", "9'a", "3 ü" yalın sayı gibi
  aranır, birden çok masa tutarsa sorulur (ek, "Üst 3" ya da "Alt 9" adının öbür sözcüğüne uymaz); "5 no'lu masa'ya" ve
  "5 no.lu masa" "5 nolu masa"dır. Adla aramada sözdeki sayı addaki sayının kendisidir: "masa 1" "Masa 10"u, "tezgah 5"
  "Tezgah 50"yi bulmaz (ürün adında da: "kola 33" "Kola 330 ml"yi bulmaz).
- Tükendi kasadaki Tükenen ürünler penceresinin kuralıyla: tükendi ya da menü yetkisi; yalnız satışta bir ürüne bağlı
  grupların seçenekleri, sitenin "hiçbiri" seçeneği hariç.
- **İkinci satış yok:** satış, ekleme, ödeme ve tükendi araçlarının yanıt süresi süresizdir (`response_timeout_secs: -1`,
  ElevenLabs'te yalnız yanıt bekleyen araçta; okuma araçları 15 sn): kişi onay penceresinde ya da yetkili PIN'inde yavaş
  kalınca süre dolmaz. Araçlar sırayla çalışır; satış, ekleme ya da ödeme sürerken (onay bekliyor olabilir) gelen ikincisi
  yapılmaz, ajana "bekleyen işlem var" döner. İstem de ajana zaman aşımında, hatada ya da bu yanıtta işlemi kendiliğinden
  yinelememesini, kişiden ekrana bakmasını istemesini söyler. Görüşme bir araç sürerken biterse (düğme, ElevenLabs
  bağlantıyı kapattı; boşta kalma araç sürerken bitirmez) sonucu yeni görüşmenin soketine gitmez, ama kartı ekranda
  görünür: kasiyer aynıdır, onayladığı satışın yapıldığını görür (yoksa yapılmadı sanıp yinelerdi). Oturum kapandıysa (kilit, çıkış) kart da düşer: sonraki
  kasiyerin listesine girmez. O görüşmeden sırada bekleyen
  araç (ör. tükendi sitenin yanıtını beklerken istenen satış) hiç çalışmaz: görüşme bittikten sonra satış ya da ödeme
  kendiliğinden, kartsız yapılmaz.
- **Yanıtı gelmeyen ödeme "alınmadı" sayılmaz** (K-303, K-306): kart "ödemenin sonucu belli değil" yazar, ajan yeniden
  denemez. İstek kimliğiyle ödeme penceresinin deposunda kalır (`src/lib/cihaz-gonderimi.ts`); o adisyonda asistan hangi tür
  söylenirse söylensin ödeme almaz, onay sormaz. Kişi ödeme penceresinde "Yeniden dene" ile aynı kimlikle sonucu öğrenir:
  ikinci sepet ya da ikinci ödeme yazılmaz (`tests/uyari-cihaz-tekrar.test.ts`).
- Ödeme ödeme penceresinin yolundan geçer: yazarkasa otomatik gönderimdeyse ödeme cihaza gider ve müşteri cihazda ödeyince
  kapanır. Yazarkasada bu adisyonun bekleyen sepeti varsa (ör. ödeme ekranından kalem seçilerek gönderilmiş) asistan,
  ödeme penceresi gibi, buna onaydan önce bakar: onay sormaz, ödeme almaz, cihaza bir şey göndermez ve "gönderildi"
  demez; kart ödeme ekranını açar (telefondan yemek kartında kişi parayı çekip sonra reddedilmez). Penceredeki onaylar
  (telefondan yemek kartı, cihazsız kart) aynı metinle sorulur; yetkili PIN'i gerekirse
  sorulur; fiş basılır. Bölünmüş, kısmen ödenmiş, online ya da platform siparişi, oda sayacı, açık hesap, mobil para ve
  online türü asistanla ödenmez: kartın "Ödeme için adisyonu aç" düğmesi adisyonu açar, ödeme oradan alınır.
- İptal, iade, indirim, ikram, fiyat değişikliği, gün sonu ve kasa hareketi asistanla yapılmaz.
- Gün özetinin ve açık adisyon listesinin tutarları **ajana (ElevenLabs'e) gitmez**: yalnız ekrandaki kartta görünür, ajan "özet
  ekranda" der. Listedeki adisyonların adı, dakikası ve kalem sayısı gider (hangisini kastettiğini sorabilsin). Tek adisyonun
  kalemleri ve tutarı sorulunca **gider** ("masa 5 ne kadar"; `kasa_adisyon_detay`), satışın ve ödemenin tutarı da: ajan
  sonucu söyleyebilsin.
- Her işlemin sonucu ajanın yanıtından ayrı bir kartla ekranda görünür (ne satıldı, tutar, ödeme türü, para üstü). Kartın
  metinleri sözlükten (`asistan.kart.*`, kasanın dilinde); ürün, masa ve ödeme türü adları kasanın kaydı olduğu gibi. Ajana
  giden yanıt Türkçedir.

**Yazılı görüşme** metin kipindedir (ses ücreti yok). Pencere kapansa da sürer;
5 dakika boşta kalınca kasa kapatır (o görüşmenin bir aracı çalışırken ya da sırada beklerken, onay penceresi, yetkili
PIN'i ve okuma araçları dahil, boşta sayılmaz: süre yeniden kurulur, araç bitince baştan başlar), ajanın görüşme
başına süresi (10 dakika) dolunca ElevenLabs kapatır; pencerede "Yeniden bağlan" ile yenisi açılır. **Sınırlar**
(`KASA_GUNLUK_SINIR`): günde şube başına 200, kişi başına 60 yazılı görüşme; dakikada şube başına 10, kişi başına 4 oturum.
Sesin sayacı ayrı ve düşüktür (şube 40, kişi 15; boşta 60 sn). Hepsinin arkasında ajanın
ElevenLabs'teki kendi günlük sınırı durur (bütün kasalar için 600; `shared/asistan-model.ts` `gunlukGorusme`, kurulum yazar ve
önizlemede "Bütün kasaların günlük görüşmesi" diye görünür). Sınır dolunca kasa nedeni ekranın dilinde
söyler: kişinin kendi sınırı ("Sizin bugünkü…"), şubenin sınırı ve dakikalık sınır ayrı cümledir.

**Ses sayacı güvenlik sınırı değildir:** kanalı kasa bildirir, sayaç olağan kullanımda maliyeti tutar. Asıl tavan
ElevenLabs'in kendi günlük sınırıdır ve ses onsuz açılmaz: kurulum günlük sınırı (`sinir`) ya da görüşme süresini (`sure`)
ElevenLabs'te doğrulayamadıysa yazılı asistan çalışır, sesli istek `asistan_ses` ile döner (`SES_KODLARI`; kayıtta `ses`). Günlük
sınır yazılı ve sesli görüşmenin ortak sayısıdır.

Şube, şube anahtarıyla imzalı istekte başlıktan; ortak kafe anahtarıyla imzalı istekte imzalı gövdedeki şube
etiketinden (`subeEtiketi`; o biçimde değilse 400) okunur, ikisi de yoksa `kafe`: ortak anahtarı paylaşan şubeler
birbirinin sınırını doldurmaz. Buluta yalnız kişinin rolü ve opak kimliği (kullanıcı kimliğinin kafe anahtarıyla HMAC'i) ile
kasanın şube etiketi gider (ad, PIN ve adisyon gitmez); imzalı adres tek görüşmeliktir.
ElevenLabs anahtarı kasaya ve tarayıcıya gelmez. Kasa görüşmeleri AsilPOS'ta saklanmaz: kasa görüşmesi `kaynak: kasa`
dinamik değişkenini taşır, webhook onu Uzaktan'ın görüşme geçmişine yazmaz; dökümü ElevenLabs'in kendi panelinde durur.

**Kapalıyken:** ayar kapalıysa kasa buluta istek göndermez, düğme görünmez. Vercel'de ElevenLabs anahtarı yoksa bulut ucu
404 döner, Redis'e ve ElevenLabs'e gitmez. Kasa asistanı kurulmadıysa ya da kurulum güvenlik ayarlarını doğrulayamadıysa da 404
döner (canlı yayında önce kendiliğinden kurulur, `kendindenKur`); kasa "Asistan henüz kurulmadı" der. Uzaktan'ın ajanı kasaya yedek olarak verilmez. İstemi kendisi gönderen eski kasa
sürümü (0.143 ve öncesi) bulutta bugünkü gibi Uzaktan'ın ajanını alır, güncellenince yeni ajana geçer.

## Sesle konuşma (0.145.0, 1 Ocak 2027)

Asistan penceresindeki büyük mikrofon düğmesi ya da kasa bilgisayarında **F8** basılı tutulur, söz bitince bırakılır. Kısa
dokunuş dinlemeyi açar; ikinci dokunuş, bir buçuk saniyelik susma ya da başka pencereye geçmek kapatır. Görüşme ilk basışta açılır
("basınca bağlan"), 60 saniye sessizlikte ya da 10 dakikada kapanır. Basış dışında ses gitmez: sürekli dinleme ve uyandırma sözü
yoktur. Mikrofonun kendisi görüşme boyunca açıktır (susturulmuş), görüşme kapanınca kapanır; ElevenLabs 15 saniyede yanıt vermezse
ya da bağlanırken vazgeçilirse de kapanır. ElevenLabs'in paketi (`@elevenlabs/client`) ayrı parçadadır ve ilk basışta iner; yazılı
görüşme onu yüklemez. Açık yazılı görüşme, mikrofon izni ve sesli oturum alınınca kapanır: ses açılamazsa yazılı olan sürer; onun işi
ya da sorusu sürerken ses açılmaz. Elle satış yolunun hiçbir yeri değişmedi.

Kod: `src/lib/sesli-onay.ts` (basış, söz, iki aşama, yineleme; saf), `src/lib/asistan-sorusu.ts` (ekrandaki tek soru),
`src/lib/kasa-asistan-ses.ts` (ses görüşmesi), `src/lib/mikrofon.ts` (izin ve cihazın durumu), `src/components/AsistanSorusu.tsx`
(onay ekranı), `server/lib/asistan-izi.ts` (denetim kaydı).

**İki aşamalı onay (yazılı ve sesli aynı).** Onayı ajan değil kasanın kodu işler: ajan "onaylandı" dese de hiçbir şey olmaz,
ajanın sözü onay koduna ulaşmaz.

| İş | Ne olur |
|---|---|
| Okuma (adisyon, fiyat, özet) | Hemen |
| Adisyona ekleme | 4 saniye bekler, "Dur" düğmesi ya da sözü durdurur; yapılınca, bu kişi yetkili istemeden silebiliyorsa, kartta bir süre "Geri al" |
| Tükendi, Satışa aç | Ürünün adı kişinin sözünde geçiyorsa hemen, kartta "Geri al"; geçmiyorsa ekranda bir kez sorulur |
| Satış, ödeme | Ekranda iki kez sorulur. Sormadan alınan tutar yoktur |

- Tutar her zaman sunucunun adisyon yanıtından gelir ve ekranda büyük yazar. Ajan yalnız "Ekrandaki ödemeyi alayım mı?" diye
  sorar; soruyla birlikte ona tutar gitmez, sonuçla gider.
- **Birinci onay** dokunarak ya da sesle verilir. Sesli "evet" ancak soru okunduktan sonra başlayan **yeni** bir basışta ve söz
  bütünüyle tek bir onay sözüyse sayılır ("evet", "onaylıyorum", "yap", "kesin"; "evet ama bekle" sayılmaz).
- **İkinci onay yalnız ekrana dokunarak** verilir; düğmesi iki saniye kapalı başlar (çift dokunuş geçmesin). "Hayır", "dur",
  "vazgeç" her aşamada geçerlidir.
- Bir söz (bir basış ya da yazılan bir ileti) en çok **bir** satış ya da ödeme yaptırır. Ekrandaki soruya söylenen "evet" ya
  da "tamam" yeni satışa hak vermez ("tamam" onay da sayılmaz).
- 60 saniye içinde aynı adisyondan ya da aynı tutarda ikinci ödeme istenirse ekran önce bunu söyler, sonra iki kez sorar. Aynı
  ekleme yinelenirse geri sayım yerine sorulur; o ürün adisyonda duruyorsa soru "Adisyonda şu an: 1× …" diye yazar.
- Kasada bir şey yazan araç kişinin sözünün bitmesini bekler: düğme bırakılmadan ve dökümü gelmeden istek gitmez; çağrıdan sonra söz
  uzadıysa ("bir latte… yok, iki") o çağrı yapılmaz. Sırası gelen çağrı çalışmadan hemen önce söze bir daha bakılır.
- Yanıtı gelmeyen eklemede kart "eklenmiş olabilir, adisyona bakın" der; aynısı bir dakika içinde yeniden istenirse aynı
  gönderim kimliğiyle gider, kasa ikinci kez yazmaz; daha sonra istenirse yeni istek olabilir, dokunuşla sorulur.
- "Geri al" yalnız asistanın eklediğini siler: satırın adedi sonradan değiştiyse (mağazada yeniden okutulan ürün aynı satırı artırır)
  ona dokunmaz, "ekrandan iptal edin" der. Yarım kalırsa kart neyin silindiğini ve neyin durduğunu yazar. Masanın adisyonunu ekleme
  açtıysa, kalem kalmadıysa ve sırada başka iş yoksa adisyon kapanır; boş kalıp kapanmazsa kart "Boş adisyon açık kaldı" der.
- Ödeme alma yetkisi olmayan kişide satış ve ödeme sorulmadan reddedilir, satış adisyonu açılmaz.
- Soru açıkken hesap başka cihazda değişirse ödeme alınmaz. Görüşme koparsa soru ekranda kalır ve dokunarak biter, iş yinelenmez;
  yanıtı gelmeyen ödemede yukarıdaki kural (aynı istek kimliği) geçerlidir. Pencere kapanırsa, görüşme bitirilirse ya da oturum
  kapanırsa soru vazgeçilmiş sayılır. Vazgeçilen satışın tezgâh adisyonu açık kalır.
- İşin sonucu ajana `[KASA]` ile başlayan iletiyle söylenir; ürün adı gitmez.

**Yetki ve kilit.** Her iş kasanın kendi uçlarıyla ve kişinin yetkisiyle yapılır. Yetkili PIN'i penceresi açıkken mikrofon
kapalıdır: PIN sesten alınmaz. Kilit ya da çıkış görüşmeyi kapatır, satırları ve son sözü siler; onay beklerken kişi değişirse kalan
istekler gitmez. **Otomatik kilit** kapalıyken ya da 10 dakikadan uzunken ses açılmaz (`KASA_SESLI_KILIT_DK`): açık bırakılan kasada
başkası konuşarak iş yaptıramasın. Kasa sunucusu da aynı denetimi yapar (`asistan_ses_kilit`).

**Denetim kaydı.** Asistanla yapılan ekleme, ödeme ve tükendi, ucun kendi kaydına ek bir satır bırakır: "Sesli asistan" ya da
"Yazılı asistan". Başlık (`x-asistan`) yalnız iz içindir, yetki vermez.

**Açılamadığı durumlar** ekranda nedeniyle yazar, iki dilde: mikrofon izni yok; mikrofon bulunamadı ya da başka program kullanıyor;
adres güvenli değil (http ile bağlanan tablet: düğme yerine neden yazar, kasa bilgisayarında ya da https adresinde açılır); tarayıcı
desteklemiyor; otomatik kilit uygun değil; internet yok; asistan kurulmadı ya da ses için güncellenmedi; sesin günlük sınırı doldu
(yazarak sürer); görüşme koptu.

**Ses.** Türkçe ve İngilizcede aynı ses: Nergis (`shared/asistan-model.ts` `sesKimligi`). Kurulum sesi bir kez yazar; sahip sonra
ElevenLabs'te başka ses seçerse güncelleme onunkini korur (kayıtta `yazilanSes`). Ses kaydı kapalıdır; gün özetinin ve açık adisyon
listesinin tutarları seste de ajana gitmez.

**Kasa penceresinin mikrofon izni:** `docs/05-KASA-BILGISAYARI.md` ("Kasa asistanının mikrofonu").

**Mağazada denenecek (burada denenemedi):** gerçek mikrofonla ve gerçek ElevenLabs görüşmesiyle Türkçe ve İngilizce konuşma, ürün
adlarının gürültüde tanınması, yanıtın gecikmesi, sesin hoparlörden anlaşılması; Windows kasa penceresinde (Chrome ve Edge) ilk basışta izin
sorusunun görünmesi ve hatırlanması; F8'in mağazanın klavyesinde çalışması.

**Yok:** iptal, indirim ve ikram (K4), uyandırma sözü, sormadan satış; mağazada stok düzeltme, sayım, transfer, mal
kabulü ve fiyat değişikliği (ekranından yapılır).

## Mağaza işleri (0.147.0, K5, 2 Ocak 2027)

Yalnız mağaza şubesinde (`ekAcik`: `magazaStok`, `magazaEtiket`). Kafede araçlar hiçbir istek göndermeden "yalnız mağaza şubesinde var"
der. Yazılı ve sesli aynıdır. Kod `src/lib/kasa-asistan.ts` ("Mağaza işleri"), testler `tests/kasa-asistan-magaza.test.ts`.

| Araç | Ne yapar |
|---|---|
| `kasa_stok_sor` | Bir ürünün adedini ve raf yerini okur. Ad, barkod ya da stok koduyla. Birden çok ürün uyarsa adetler yalnız ekrandaki kartta listelenir |
| `kasa_etiket_bas` | Ürün ya da indirim etiketini yazıcıya gönderir: 4 saniyelik geri sayım, "Dur" durdurur. Bir istekte en çok 10 ürün, ürün başına en çok 20 etiket |
| `kasa_raf_etiketleri` | Fiyatı değişen, indirimi biten ve rafta indirim etiketi olan ürün sayısı; kartın düğmesi Etiket bas'ı açar |
| `kasa_ekran_ac` | "etiket" (Etiket bas, `etiket.bas`) ve "stok" (Yönetim › Stok, `stok.yonet`) |

- **Stok adedi** satış ekranının "Ürün bul"undan gelir (`GET /urunler/ara`): kör sayım sürerken, adet gösterme kapalıyken ya da ürünün
  stoğu tutulmuyorsa adet ne ajana ne karta gider, asistan "şu an gösterilmiyor" der. Kasanın ret gerekçesi de ajana
  değil karta yazılır. Yerlere dağılımı yalnız `stok.yonet` yetkilisinin
  kartı gösterir, ajana gitmez. Eksi kayıtta "sayım gerekir" der.
- **Etiket** Etiket bas ekranının yolundan gider: fiyat önizlemeden okunur, sunucu kendi kaydıyla karşılaştırır ve kendi kaydından basar.
  İndirimdeki üründe etiketin türü söylenmediyse sorulur, tahmin edilmez. Sayısı kişiye gizli ürün, süren ya da yarıda kalan iş, bağlı ya
  da ayarlı olmayan yazıcı: gönderilmez, kart nedeniyle Etiket bas'ı açar.
- Asistan "yazıcıya gönderildi" der, "basıldı" demez: kâğıda çıktığını kasa görmez.
- Aynı etiketler bir dakika içinde yinelenirse geri sayım yerine dokunuşla sorulur. Yanıtı kaybolan iş kimliğiyle sorulur; bulunamazsa kart
  "yazıcıya bakın" der. Sonraki etiket isteğinde o iş (ya da Etiket bas ekranının yanıtsız işi) yeniden sorulur: gitmişse yenisi
  gönderilmeden söylenir; gitmemişse bir dakika içindeki yineleme aynı kimlikle gider, iki kez basılmaz.
- Aynı adı taşıyan çeşitler nitelikleriyle ayrılır ("Nevresim · Beyaz"), o da aynıysa stok koduyla; satışta, ödeme onayında ve
  Tükendi'de de böyle. Barkod ve stok kodu yalnız bütünüyle söylenince uyar. Yazım yanlışıyla bulunan benzer ürünün adedi yanıt sayılmaz,
  ekranda listelenir.
- Denetim kaydı: "Asistanla etiket yazıcıya gönderildi".

**Mağazada denenecek:** gerçek etiket yazıcısı ve mikrofonla bütün bu işler, iki dilde.

## Kasa asistanının ajanı (0.144.0, 1 Ocak 2027)

AsilPOS Uzaktan › Uzaktan yönetim › Erişim › Asistan kartının altındaki **Kasa asistanı** bölümü (yalnız sahip) kasanın ajanını
kurar, günceller ya da ayarlarını denetler. İki adım: **önizleme** hiçbir şey yazmaz ve ne oluşacağını, hangi ayarın neye
döneceğini ve anahtarın ajanlara yazıp yazamadığını gösterir; **onay** yalnız o planı yazar (arada bir şey değiştiyse yazmadan
yeni önizleme ister). Vercel'in önizleme dağıtımından kurulmaz.

- **Kendiliğinden kurulur ve güncellenir** (0.146.0, sahibin kararı, 2 Ocak 2027; `kendindenKur`). Kasada asistan açılınca (imzalı
  `kasa-oturum` isteği; ayarı kasada yönetici açmıştır) ajan yoksa ya da bu yayının ayarında değilse aynı akış kişisiz ve önizlemesiz
  çalışır: kuru çalıştırma, yazma, geri okuma. Ajan yoksa kişi en çok 7 saniye bekler; bitmezse iş arkada sürer ve kasa "hazırlanıyor;
  bir dakika sonra yeniden deneyin" der. Kurulu ajan eski ayardaysa görüşme onunla hemen açılır, güncelleme arkada biter. Ajan güncelken
  Redis'e ve ElevenLabs'e fazladan istek gitmez. Denemeler arası en az 10 dakika (`…:asistan:kasa-kurulum-oto`); kurulamazsa (anahtar, izin,
  ağ) kasa "henüz kurulmadı" deyip sahibi karta yollar; karttaki önizleme nedenini yazar. Yalnız canlı yayında (`VERCEL_ENV=production`) çalışır.
  Ajana elle eklenenler (aşağıda) sonraki sürümde sorulmadan kalkar.
  Kişisiz kurulum `ELEVENLABS_POS_AGENT_ID`'ye hiç bakmaz (Uzaktan'ın yarım girilmiş ajanı olabilir), hep kendi ajanını açar. Ajan
  ElevenLabs'ten silinirse aynı sürümde kendiliğinden yeniden kurulmaz: karttan kurulur ya da sonraki sürümü bekler.
- **Araç değişikliği geriye uyumlu yazılır:** ajan bulutun yeni sürümüyle ilk açılışta güncellenir, kasalar ise gün kapanınca. Arada
  eski kasa yeni ajanla konuşur: bilmediği araca "Bu araç kasada yok" der (`aracCalistir`); var olan aracın adı ve alanlarının
  anlamı değiştirilmez.
- **Yazabildiği yerler bir izin listesidir** (`YazmaKapisi`, `kasaKur`): Redis kaydındaki ajan ve araç kimlikleri, yeni ajan ve
  yeni araç oluşturma. Kayıtta ajan yokken `ELEVENLABS_POS_AGENT_ID` doluysa ve o ajan **boşsa** o kullanılır. Boş ajanın istemi,
  ilk iletisi, aracı, ElevenLabs'in hazır aracı, MCP sunucusu, bilgi tabanı, kendi dil modeli, topladığı veri, başarı ölçütü,
  iş akışı ve bağlı numarası yoktur (`kasayaUygun`). ElevenLabs'in panelinden hazır ilk iletiyle açılan ajan da dolu sayılır. Biri doluysa, ajan başka bir kurulumun işaretini (`asilpos-kasa-<işaret>`) taşıyorsa ya da Uzaktan'ın
  asistanı kuruluysa ona dokunulmaz, ayrı ajan açılır. Korunan ajanlar (telefon ajanı dahil) kimliklerinin
  özetiyle tanınır; onlara yazma hem kapıda hem ağ katmanında durur.
- **İkinci basış yeni ajan açmaz.** Rastgele bir işaret ajandan önce, ajanın kimliği araçlardan önce, her aracın kimliği
  sonrakinden önce kaydedilir. Ajan oluşup kimliği kaydedilemediyse sonraki kurulum onu etiketindeki işaretle bulur; işareti
  taşımayan aynı adlı ajan alınmaz.
- **Kurulu ajan ElevenLabs'te silindiyse** etiket aranmaz: silinenin kopyası etiketi de taşır ve üstüne yazılırdı. Önizleme
  ajanın bulunamadığını söyler, onaylanınca yeni ajan yeni işaretle ve kendi araçlarıyla oluşur. Kopyaya ve onun da kullandığı
  eski araç kayıtlarına dokunulmaz; eski araçlar ElevenLabs'te kalır, isterseniz oradan silersiniz.
- **Önizlemeden sonraki değişiklik görülür.** Onay yalnız ekrandaki satırları değil, ajanın bütün yönetilen alanlarının o anki
  değerini (istem dahil) özetler: biri bu arada değiştiyse hiçbir şey yazılmaz, yeni önizleme istenir.
- **Elle eklenen hazır araç, MCP sunucusu ve bilgi tabanı** kasanın ajanında olmaz: önizlemede "Kaldırılır" diye görünür,
  onaylanınca boşaltılır. Elle açılan başka geçersiz kılma izinleri de adıyla kapatılır: tek basış yeter. Ajanın adı,
  etiketleri ve yönetilmeyen öbür alanları kalır.
- **Ajan zaten yeni sürümün ayarlarındaysa** onay ajana yazmaz, yalnız kurulum kaydını yeniler; pencere bunu söyler.
- **Yazılan geri okunur.** Tutmayan ayar ekranda söylenir. Giriş zorunluluğu (`enable_auth`), geçersiz kılma izinleri, istem, araç
  listesi, elle eklenenlerin kalkması, kasaya giden olaylar ya da ses kaydının kapalı olması tutmazsa (`GUVENLIK_KODLARI`) ajan
  etkinleşmez, kasaya adres verilmez. ElevenLabs'in reddettiği model, ses ya da sınır ayarı kurulumu durdurmaz: öbürleri yazılır,
  reddedilen söylenir.
- **Tarayıcı yalnız dili ve "yalnız metin"i değiştirebilir.** İstemin, modelin ve araçların izni kapalıdır: imzalı adresi alan
  kişi görüşmeyi kendi istemiyle başlatamaz. Bu, ajana başka iş yaptırmayı zorlaştırır, kesin engel değildir: kişinin
  yazdığı ileti ve görüşmenin değişkenleri de modele gider. Kesin sınırlar araçların kasada kişinin yetkisiyle denetlenmesi,
  görüşmenin süresi ve günlük sayısıdır.
- **Kafe ve mağaza tek ajandır.** Fark tek paragraftır; iki ajan iki kurulum, iki güncelleme ve iki güvenlik ayarı demekti. Şube
  türü (`sube_turu`), rol ve yanıt dili kasanın kapalı listelerinden, bugünün tarihi (`takvim`) kasanın saatinden değişken
  olarak her görüşmede gider; işletme adı gibi serbest metin isteme girmez.
- **Model ve ses ayarları** tek yerdedir: `shared/asistan-model.ts` `KASA_AJAN_AYARI` (dil modeli ve yedeği, ses, dinleme, söz
  sırası, süre, saklama, sınırlar; ses modeli 2 Ocak 2027'den beri en üst model `eleven_v4`; `realtime` doluysa tek parça ses modeli kullanılır). Seçim 1 Ocak 2027'deki yazılı
  denemeye dayanır (uydurma veriyle panel asistanının soruları; kasanın kendi araçlarıyla ve canlı sesle ölçülmedi). Oradan
  gelen istem kuralları: birden çok okunabilen sayıyı sormak ("on beş elli"), aracın sonucu gelmeden "yaptım" dememek,
  kişinin dilinde yanıt vermek. İstem, araç ya da bu değerler değişince
  kart "Güncelleme var" der. Ses kaydı kapalıdır, döküm ElevenLabs'te 7 gün durur.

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
Kasa içi asistan: `tests/kasa-asistan.test.ts` (araçlar gerçek kasa sunucusuyla: "1 latte kredi kartı" satışı ve kapanış,
boy, seçenek, para üstü, belirsiz ad ve ödeme türünde hiçbir istek gitmemesi, zorunlu seçenek, tükendi, masaya ekleme ve
ödeme, ödeme yetkisi olmayan garson, telefondan yemek kartı onayı, yazarkasaya gönderim, cihazda bekleyen sepet (onaydan
önce bakılır), kısmen ödenmiş adisyon, gün özeti
yetkisi ve maliyetsiz yanıt; ekrandaki tezgâh taslağına dokunmama, gönderilmemiş kalemde ödeme almama, onay beklerken
ikinci satışın reddi, süresiz yanıt süresi, adisyon sözü ("5 nolu masa", "5 numara" masadır; "5 nolu tezgah" önce
"Tezgah 5"; kesmeli ek ve sayının eki söz sayılmaz), masa adayları ve aynı numaralı
adisyonların çözülen adayları,
ödenmiş QR siparişi, başarısız satışın boş adisyonunun kapanması, tükendinin yetkisi ve seçenekleri, kartın iki dilde
metni, bitmiş görüşmenin sonucunun yenisine düşmemesi, kartının yalnız oturum kapanınca düşmesi ve sıradaki aracının
çalışmaması, kapanışın nedeni),
`tests/sesli-onay.test.ts` (basış, söz, iki aşama, geri sayım, yineleme; saf), `tests/asistan-sorusu.test.ts` (ekrandaki soru),
`tests/kasa-asistan-ses.test.ts` (sahte ses istemcisiyle olay sırası: ajan "evet" uydurunca, aynı basışta iki evet gelince, döküm
araçtan sonra gelince, soru okunmadan evet denince, kişi değişince ve görüşme kopunca para işi yapılmaz;
rastgele olay sırasıyla düğme basılı değilken mikrofonun göndermediği), `tests/asistan-izi.test.ts`
(denetim kaydı), e2e "Kasa asistanı sesle" (gerçek paket, sahte mikrofon ve sahte bağlantı; altı boyut, iki tema),
`tests/kasa-asistan-bulut.test.ts` (kasa → bulut → sahte ElevenLabs: rol, şube ve opak kişi gider, ayar kapalıyken istek
yok, anahtar ya da etkin ajan yoksa kapalı, eski kasa, imza, şube ve kişi başına günlük ve dakikalık sınır, sesin ayrı
sayacı, şube etiketinin biçimi, ElevenLabs hatası), `tests/asistan-uzaktan.test.ts` (kasa görüşmesi webhook'ta saklanmaz),
`tests/asistan-kurulum.test.ts` (`kasa_` öneki, adlar çakışmaz, iki istemcinin gönderdiği alanlar kendi ajanının izinlerinde),
`tests/kasa-asistan-kurulum.test.ts` (kurulumun çekirdeği sahte ElevenLabs'le, `tests/fake-elevenlabs.ts`: kuru çalıştırma,
ikinci basış, yarıda kalma, geri okuma, izin listesi, korunan ajanlar), `tests/kasa-asistan-kurulum-bulut.test.ts` (kurulum
uçları: yalnız sahip, onay, kilit, anahtar ve izin), e2e `kasa-asistan` akışı (sahte ElevenLabs bağlantısıyla pencereden
satış; ilk iletide istem yok) ve Uzaktan'da `kasa-asistani-kurulum` (önizleme, onay, sonuç).
