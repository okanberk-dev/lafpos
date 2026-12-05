# Kalan işler (devir notu)

Bu dosya, işi başka bir oturumun (ya da başka bir Claude'un) kaldığı yerden sürdürmesi içindir. Önce `AGENTS.md`'yi
oku; kurallar orada. Bitirdiğin maddeyi buradan sil, yarım bıraktığını "Durum" satırıyla güncelle.

Son güncelleme: 4 Aralık 2026.

## 0. Şu anki durum (4 Aralık 2026 akşamı; devralan buradan başlar)

- **Main:** 0.33.0 (İKİZ-SEÇENEK, #290), güncelleme kanalında (`curl -s https://lafpos.laffogato.net/guncelleme/surum.json`);
  0.33.1 (elle ikiz koruması) PR'da; 0.33.2 (mal girişinin panelde mühürlü stok dönemine düşen reddine okunur metin) onun
  üstüne kurulu ayrı PR'da. İki şubenin kasası Merkez'de "Otomatik"; yeni sürümü gün kapalıyken (gün sonunda
  hemen) kendisi kurar. Tuzla ve Marina ayrı denetlenir (Uzaktan › Merkez'de her kasanın sürümü).
- **Birleştirme:** ana oturum yapar; kasada squash ve `--match-head-commit`, yalnız "denetim", "windows" ve "iz denetimi"
  yeşilken. Birbirinin üstüne açılmış PR'larda önceki squash olunca sıradakinde sürüm satırları çakışır: dalın tarafı
  alınır ve ağacın incelenmiş başla aynı kaldığı `git diff --stat <eski baş> HEAD` ile doğrulanır. Squash başlığı
  içerdiği bütün işleri söylemeli (#285 E1 başlığıyla PS2-Getir'i de getirdi; aşağıda).
- **Sıra (4 Aralık akşamı):** (1) Elle ikiz koruması (0.33.1): bekleyen İKİZ-OTO onayı varken (ve onay kuyrukta kasaya
  giderken) elle "Uygula" arayüzde kapalı, bulutta ve kasada reddedilir (onay silinmez); elle "Uygula" yalnız notsuz
  kesin satırları uygular ve yalnız bunu özetinde bildiren kasada (`ikiz.elleNotsuz`, 0.33.1) açıktır. Bulut birleşince
  hemen yeni kodla çalışır; 0.26.x–0.33.0 kasada "Uygula" kapalı kalır (bulut 409 `kasa_eski`), kuru çalıştırma, "Geri al"
  ve İKİZ-OTO aynen çalışır. Elle "Uygula" onay penceresinde görülen satırlarla gider; kasa yalnız onların o an hâlâ
  notsuz kesin olanlarını yazar, arada değişeni atlar. Kasa kanalın en yeni sürümünü gün kapalıyken kendisi yalnız
  Merkez'de güncelleme "Otomatik" iken kurar (sürüm sabitlenmemişse ve kanalın sürümü kasanın menü kipini biliyorsa);
  "Ben gönderince"de sahip Merkez'den gönderince kurar. Bu iş kanala çıkıp kasa onu kurana dek elle "Uygula" kapalıdır → (2) Marina'da dışarıda kalan ikiz satırları: dikkat notlu satırda notun nedeni giderilir (paket
  platformu eşlemesi siteli kopyaya, sipariş fişinin yeri, kategori, "ücret değişir" seçenekleri), sonra "Uygula";
  elle eşlenen satırda yerel kopyanın adı siteli kopyanınkiyle aynı yapılır, satır kesinleşir, sonra "Uygula". Bu
  ürünleri Yönetim › Ürünler'de elle gizleyip açmayın: Büyük boyu kapalı tutmaz (siteli kopyanın L'si satışa çıkar).
  Sahibin kaldırdığı ve KASA-TEMİZ ürünleri toplu gizlenmez, tek tek gizlenir → (3) KEL-2b/KEL-3 (kasa
  asistanının sesli kısmı; AsilPOS Uzaktan'ın Vercel projesindeki `ELEVENLABS_API_KEY` sahipte, anahtarsız kapalı ve
  zararsız). Her iş ayrı dal ve ayrı PR; dal adı `claude/` ile başlamaz.
- **Canlıda bakılacak:** Marina İKİZ-OTO onayı (4 Ara 13:2x, 27 satır, adı aynı ve notsuz) bu gece gün kapalı ilk anda
  uygulanır; sonucu Uzaktan › Marina › Kasa › Yerel ikizler'de okunur. Onay beklerken elle "Uygula"ya basılmaz (0.33.1
  bulutuyla düğme kapalı; eski kasada da). Uçtan uca fiyat testi (panelden değişen fiyat iki kasada ≤ 5 dk); ayrıntı
  lafmaliyet `KALANLAR.md` §4.1.
- **Panel payı (bitti):** O1 (kasaların güncellemesi panelin Yönetim konsolundan, kasa payı 0.28.0) panel 0.44.0'da,
  PS2-Getir (Getir anahtarları panelden, kasa payı 0.29.0) panel 0.45.0'da birleşti; iki ekran da panelde açık.
- **Sahipte:** `ELEVENLABS_API_KEY` (yukarıda); merkez penceresi ve ürün kartı logosunun görsel denetimi (MERKEZ-SURUM,
  LOGO-KART).
- **Eşik (sahip, 4 Aralık 2026):** 5 saatlik ya da haftalık sayaç %90'da her şey main'e: yeşil ve incelenmiş PR'lar
  birleşir, yarım iş "ARA KAYIT (yarım)" commit'iyle PR'da kalır, şubelere güncelleme gider, bu bölüm güncellenir.
  Koordinasyon notları: `~/Downloads/lafmaliyet-ekler/DURUM.md` ("[kasa]" satırları).

## Main'de olanlar (bitti)

- **4 Aralık 2026 (gün boyu), 0.21.2–0.33.0:** 0.21.2 güvenlik güncellemesi (Dependabot: sayfa geçiş kitaplığı ve bir
  geliştirme aracı, #275); 0.21.3 sitesiz kasada bağlantı yetkisinin adı ve Bağlantı bilgileri'nin site kartı (DS-2
  kalanları, #276); 0.22.0 Kasa Asistanı çekirdeği (KEL-1, #279; aşağıda); 0.23.0 Trendyol ve Yemeksepeti bilgileri
  Uzaktan › Kasa'dan (PS1-tel, #277); 0.24.0 kasada hata kaydı (HK1, #278); 0.26.0 yerel ikizlerin gün kapalıyken
  kendiliğinden uygulanması, sahip Uzaktan'dan bir kez onay verir (İKİZ-OTO, #282); 0.26.1 kurulum yarıda kesilirse kasa
  açılışta kendini onarır (KK1, #281); 0.26.2 gün sonunda bekleyen güncelleme hemen kurulur (KAPANIŞTA-GÜNCELLE, #287);
  0.28.0 kasaların güncellemesi Asil yönetim panelinin Yönetim konsolundan (O1 kasa payı, #284); 0.29.0 Getir Yemek
  anahtarları Uzaktan'dan, panel ekranı panel 0.45.0'da açıldı (PS2-Getir kasa payı: #286 kapandı, içeriği #285'in squash'ıyla `73b36a8`'de main'e
  girdi; aynı commit E1 erişilebilirlik denetimini de getirdi); 0.30.0 kasadan mal girişi (ST1-4k, #280); 0.31.0 ekran
  estetiği (E2, #288); 0.32.0 Uzaktan'da yazılı Kasa Asistanı, Tükendi ve servis modu taslakları (KEL-2, #289); 0.33.0
  "Seçenekler farklı" notu içerikle ve ücrete göre (İKİZ-SEÇENEK, #290). 0.25.x ve 0.27.0 hiç çıkmadı.
- **KEL-1 Kasa Asistanı çekirdeği** (4 Aralık 2026, 0.22.0): AsilPOS Uzaktan'da `asistan-ses/*` uçları (oturum,
  araç, webhook, ayar), on okuma aracı (mevcut rapor uçlarını sarar; maliyet yok), Uzaktan yönetim › Erişim'de "Asistan"
  kartı, `scripts/elevenlabs-setup.ts`. Anahtarlar Vercel'e girilmeden kapalı ve zararsız. Ayrıntı `docs/ASISTAN-SES.md`.
  KEL-2 (yazılı sohbet, taslaklar) 0.32.0'da bitti; sırada KEL-2b (bas-konuş) ve KEL-3.
- **4 Aralık 2026 gecesi:** 0.19.0 gün sonu kasada açılmış, panelde karşılığı olmayan ürünleri panele bildirir (K7, #269);
  0.19.1 WhatsApp gün sonu metni panelin biçiminde (TUT-1 PR-3, #270); 0.20.0 AsilPOS Uzaktan'da gün sonu alırken açık
  adisyonlar isteyenin adıyla iptal edilebilir (UG1, #271; varsayılan iptal, sahip kararı); 0.21.0 patron kafede deneme
  için açılmış günü Geçmiş günler'den siler (GS1, #272; mali fişli gün silinmez); 0.21.1 AsilPOS Uzaktan şube kalanları:
  geçişte takılma ve çift sayım düzeltildi (U2, #273).
- **3 Aralık 2026:** Y1 yemek kartı kalanları (#260: POS'tan alınan kartın cihaza gidişi ayarda yazar; eksik, tanınmayan
  ya da kapatılmış kartla gönderim anlaşılır iletiyle reddedilir); şubeler aynı sürümde kalsın (#263: yeni dükkân
  kendiliğinden güncellenir, iki gündür eski sürümde kalan kasa Uzaktan'da ve bildirimle söylenir); işletme adı, adres,
  telefon ve fiş yazıları panelin şube kaydından (#264; yeni kasada adres boş); Uzaktan › Tümü'nde şubelerin ayar farkı
  (#265); Yerel ikizler (MARINA-İKİZ, 0.16.0, #266: kasada açılmış ürünün siteli kopyası gösterilir, geçiş raporu ikizi
  engel sayar); Uzaktan › Menü'de siteden ve panelden gelen ürünün fiyatı değişir (K5, 0.17.0, #267; panele yazılır);
  POS-KİMLİK kasa payı (0.18.0, #268: gün sonu satırları panel ürününün satış kalemi kimliğini taşır).

- **GEÇ-OTO** (3 Aralık 2026, 0.12.0, #261): menünün panelden alınması
  kendiliğinden. Geçiş döneminde (`karma`) kasa raporu kendisi çıkarır ve panele gönderir (gün açıkken, işaret değişince
  ve günde en az bir kez: panele son gidenin üzerinden 20 saat geçince gün kapalıyken de, çünkü panel raporu 24 saatte
  eski sayar; aynı rapor 20 saat içinde yeniden gitmez); panel `panel` isteyince kasa gün kapalıyken ve engel
  yokken aynı `paneleGec` ile kendisi geçer (adlı yedek, denetim kaydında "Otomatik, gün kapalıyken"; engelde rapor
  panele gider, gün kapalıyken saatte bir yeniden dener). Kasada "Menüyü yine siteden al"dan sonra kendiliğinden
  yeniden geçmez (kilit; panelin isteği başka kipe dönüp yeniden `panel` olunca ya da elle geçiş başlatılınca kalkar).
  Uzaktan'da yeni komut `menu.panel` (sahip ve yönetici; Kasa sekmesinde "Menünün kaynağı" kartı, yalnız `karma`da ve
  kasa bildiriyorsa). Kip `site` (Tuzla) için hiçbir şey değişmez. **Marina'da güncellemeden sonra:** kip `karma` ise ilk
  rapor gün açıkken kasanın ilk menü çekiminden hemen sonra gelir (gün kapalıyken kurulduysa gün açılınca); panel
  `panel` istiyorsa kasa ilk gün kapanışında (ya da gün zaten kapalıyken en geç 10 dakikada, bağlantı sorusunun turunda)
  engel yoksa geçer. Kasadaki düğmeler aynı; panel sözleşmesi aynı (rapor gövdesi değişmedi). Belge:
  `docs/03-ENTEGRASYON.md` §4f "Kendiliğinden rapor ve geçiş".
- **TERİM-1 kasa payı** (2 Aralık 2026, 0.11.0): kasada ve AsilPOS Uzaktan'da teknik sözcükler sade Türkçe ya da açıklamalı
  ("Karma nedir?" isteği; panel payı lafmaliyet #292, 0.16.0). Tek sözlük `shared/terimler.ts` (panelin `src/lib/terimler.ts`'iyle
  aynı sözcükleri anlatan satırlar harfi harfine aynı: `PANELLE_AYNI`), açıklama bileşeni `src/components/ui/Terim.tsx`
  (gerçek `<button>`, üzerine gelince ya da dokununca ya da klavyeyle açılır, `aria-describedby`, Esc kapatır), Yardım
  sayfasında "Terimler" bölümü, sık sorulan sorular aynı sözcüklere uydu. Menü kipi kartı (kip `karma` ekranda zaten "Geçiş dönemi" yazıyordu):
  düğmeler "Menüyü panelden almayı dene" (eski "Panele geçişi dene"), "Menüyü tamamen panelden al" (eski "Panele geç"),
  "Menüyü yine siteden al" (eski "Menüyü yeniden siteden al"); rapor sayıları açıklamalı. Yalnız görünen metin: kip
  değerleri, kayıt değerleri, uç adları ve sözleşme aynen. Ayrıca "Kanalın son sürümü" iletisi "Son sürüm" oldu
  (`kipEngeliNotu`), "Uzaktan imza tutmadı" denetim etiketi "Uzaktan isteği doğrulanamadı". **Panele not:** panel kasadaki
  düğme adlarını tırnakta anıyorsa yeni adlara geçmeli (yukarıdaki üç ad).
- **MERKEZ-SURUM** (2 Aralık 2026, 0.10.0): Uzaktan › Merkez'in dükkân penceresi kitin pencere kalıbıyla düzeldi (gövdede
  iç pay, hizalı Lisans ve Güncelleme seçicileri, açıklama alt şeridin arkasında kalmıyor). Pencerede Kasa sekmesindeki
  Sürüm kartıyla ortak bileşen (`src/pages/kontrol/SurumBolumu.tsx`): şimdiki sürüm, son sürüm, liste (≤10), "Bu sürüme dön"
  ve "Bu sürümde kalsın" (yeni komut `surum.sabit`, yalnız ekleme; eski kasada düğme yok). Yalnız sahipte ve kasa
  bildiriyorsa. Sürüm yeni bir derlemeye sabitliyse kasada, Merkez'de ve "Gün sonu al ve güncelle"de "Şimdi güncelle" o
  derlemeyi kurar (`guncelle.mjs` `sabitHedefi`), gün açıkken asla; sabit yoksa bugünkü gibi en yenisi. Kasada düğmenin adı
  "Sürüm seç". MO-51a korunur. Belge: `docs/03-ENTEGRASYON.md` §4g. **Not:** güncelleyicinin yeni kararı kasa bu sürüme
  güncellendikten sonra çalışır (güncelleyici pakette); o zamana dek eski kasada "Bu sürümde kalsın" düğmesi çıkmaz.
- **LOGO-KART** (2 Aralık 2026, 0.9.0): fotoğrafı olmayan ürün kartında işletmenin soluk logosu (site bağlı kasada L'Af;
  sitesizde baş harfler); ürün görselleri açıkken bütün kartlar aynı görsel alanıyla çizilir (eskiden listede görselli
  ürün varsa: kategori değişince kart boyu değişiyordu); En çok satanlar'da aynı kural. Tek marka noktası
  `src/components/IsletmeLogosu.tsx`, saf kararlar `shared/urun-karti.ts`. Yalnız arayüz: sunucu, veri ve uç değişmedi.
- **Ş-E6 kasa payı** (2 Aralık 2026, 0.7.1): şubenin "Garson çağır" özelliği Asil yönetim panelinde kapalıyken masa
  çağrıları kasada görünmez (zil, şerit, masa rozeti, Uzaktan; `server/sync/panel-ozellikler.ts`). Kasa bağlantı yanıtının
  `ozellikler.garson` alanını okur, yeni istek yok. **Panel payı bekleniyor:** panel bağlantı yanıtına `ozellikler: {
  garson: boolean }` ekleyene dek alan gelmez ve davranış bugünkü gibi kalır (çağrılar görünür).
- **Kasa:** Pavo N86 (satış, iptal, eşleştirme, banka gün sonu; `docs/04-YAZARKASA.md` §8), lafmobil masa çağrıları,
  Windows 10'da düşük kaynak, deneme modu ve "Denemeyi bitir, gerçek kullanıma başla".
- **Kurulum ve güncelleme:** AsilPOS-Kurulum.exe her main push'unda GitHub Release; anahtarsız otomatik güncelleme
  (`/guncelleme/`, gün kapalıyken); Windows CI'da gerçek kurulum, güncelleme (75 kodu, `app.eski`, `node.yeni`) ve
  geri dönüş denemesi (`ci-kurulum.mjs`); Vercel kanalının derleme numarası commit zamanı (doğrulandı).
- **Site:** lafpos.laffogato.net'te e-posta, parola ve davet koduyla üyelik; İndir ve anahtarsız web kurucusu.
- **Merkez** (`/merkez`): dükkânlar, kayıt ve imza, lisans (14 gün deneme, bitişe 14 gün kala uyarı, süresi dolunca
  uyarı, 7 gün sonra satış kapanır; internetsiz kasada satış hiç kapanmaz, yalnız uyarı), şube kodu, seçerek
  güncelleme gönderme ve dükkân bazında "Şimdi güncelle", dükkân bazında uzaktan görünüm ve dükkân seçici.
- **Uzaktan raporlar:** bütün sekmeler ve CSV kasadakiyle birebir (`shared/remote-calc.ts`, `shared/report-csv.ts`),
  gün aşırı ödeme ve bugünkü kategori, "Raporları yeniden gönder".
- **Sağlamlık:** internet kesintisi e2e (`e2e/internet.mjs`), telefonda Yönetim şeridinde internet rozeti; tabletler
  kasaya ulaşamayınca siparişi bekletip kendiliğinden ve tam bir kez gönderir (`SendBatch`).
- **Patrona telefon bildirimi** (Web Push): büyük iptal ve ikram, kasa farkı, internet kesintisi, güncelleme ve Pavo
  sorunları; eşikler Yönetim › Ağ ve uzaktan erişim.
- **Bulut yedeği:** günlük şifreli yedek Vercel Blob'a (özel), buluttan geri yükleme sihirbazı (patron, PIN).
- **Karşılama sihirbazı:** Genel bakış'ta kurulum adımları.
- **Fiyat işareti:** sitede değişen fiyat, online sipariş ve karaoke kapalıyken de gün açıkken hemen eşitlenir.
- **Fiş yazıcısı kendiliğinden** (kablolu/USB): kasa kısayolu yazıcıları bildirir, tek fiş yazıcısını varsayılan yapar;
  Yönetim › Ayarlar ve yedek › Fiş yazıcısı (`docs/05-KASA-BILGISAYARI.md` §3). İndirim nedenleri Öğrenci ve Çalışan,
  dokununca %15. Sekmesiz ekranda üst çubuk yok (`DESIGN.md` Kabuk).
- **1 Aralık 2026: AsilPOS 0.4.0, sürüm notları ve sürüm her ekranda görünür (SÜR1, PR açık; birleşmedi).** Sahibin isteği
  (1 Ara 10:05): "sürüm numaraları güncellensin"; AsilPOS dışarıya da satılacak, hangi kasanın hangi sürümde olduğu ve
  sürümde ne değiştiği görünmeli. `package.json` 0.3.0 → 0.4.0 (tek kaynak; kurulum dosyası `ASILPOS_SURUM` major.minor'u
  buradan alır, `windows.yml`); `CHANGELOG.md` Türkçe ve kullanıcıya dönük (0.3.0'dan bu yana birleşenler). Kasada Yönetim ›
  Ayarlar ve yedek › Sürüm ve güncelleme "AsilPOS 0.4.0 (2ae0a9e)" yazar (`server/lib/surum.ts` `installedVersion` kurulumun
  `app\package.json`'ındaki `commit`'in ilk 7 hanesini de verir; git ile çalışan sunucuda commit yok, yalnız sürüm). Uzaktan'da
  şubenin satırı ve Kontrol kartı kasanın Merkez nabzıyla gönderdiği sürümü zaten gösteriyordu (`surum`, `build`; nabza yeni
  alan ve yeni Upstash komutu eklenmedi). **Güncelleyici sürüm adına bakmaz:** karar `build`'e (commit zamanı) bağlı
  (`planUpdate`, `merkezCap`, `updateAskFor`, `targetFor`, NSIS "daha yeni kurulu" denetimi); sürüm adı yalnız ekran ve
  Uygulamalar listesi etiketidir. CI: "sürüm uyarısı" işi (zorunlu değil, iş düşmez) kod değişip sürüm artmadıysa uyarır.
  Kural `AGENTS.md` › Sürüm ve sürüm notları. Göç yok. Test: `tests/surum.test.ts`. Geri alma: squash geri alınır; sürüm
  0.3.0'a döner, güncelleme kararı etkilenmez.

- **1 Aralık 2026: AsilPOS 0.5.0, önceki sürüme bilinçli dönüş: kasadan ve Uzaktan'dan, denetimli ve yedekli (GERİ1, PR
  açık; birleşmedi).** Sahip (1 Ara 14:30): "Daha önceki sürüme de inebilsin; kasa da bunu yapsın, Uzaktan da yapılabilsin."
  MO-51a kazara inmeyi kapatır; bu iş bilerek başlatılan dönüşü ekler (yalnız güncelleyicinin `donus` isteği "daha eski"
  denetimini aşar; MO-51a'nın kip engeli dönüşte de geçerli). **Kanal** her main derlemesinde `surumler.json` yazar: bu
  derleme ve canlı kanaldaki önceki derlemeler (en çok 10, GitHub Releases'teki son 10 kuralıyla aynı), yükleri özetiyle
  doğrulanıp kanalda yeniden konur (GitHub'a bağlı değil); her birinin bildiği son göç (`goc`) ve depodaki göçlerin ileri
  uyumu (`gocler`; bugünkü 29 göçün hepsi uyumlu). **Denetimler** (`shared/surum-donusu.ts`, kasa ve Uzaktan aynı): gün
  kapalı; veritabanının son göçüyle hedef arasındaki göçler ileri uyumlu (değilse nedeniyle ret); menü kipi panel/karma iken
  kipi bilmeyen sürüme ret (kipi kendiliğinden `site`ye almak menünün kaynağını değiştirir: güvenli olan ret, yol yazılır);
  sabitleme tutulabilir (hedef biliyor ya da Merkez'e bağlı). **Kasada** Yönetim › Ayarlar ve yedek › Sürüm ve güncelleme ›
  "Önceki sürüme dön" (patron, yönetici; neden zorunlu): adlı yedek (`surum-donusu-oncesi`, alınamazsa ret), sabitleme
  (`guncelleme/sabit.json`), denetim kaydı, güncelleyiciye istek; Merkez'e bağlı kasada istek Merkez sabitlemeyi aldıktan
  sonra (dönülen eski sürümü Merkez'in hedefi tutar). "Sürümü sabitle" / "Sabitlemeyi kaldır"; sabitken "Şimdi güncelle"
  reddedilir. **Uzaktan:** Kasa sekmesinde "Sürüm" kartı, `surum.donus` komutu (yalnız sahip, kasa bağlıyken, 30 dk ömür),
  Merkez satırında "0.4.1 sürümüne dönüldü" ve "Sabitlemeyi kaldır". Nabza iki alan (`sabit`, `gocSon`); yeni düzenli istek
  ve Upstash komutu yok. **Sınır:** listeye önceki sürümler bu işin ilk üretim derlemesinden itibaren birikir (ilk gün
  0.4.1'e dönülebilir); 0.4.1'den eski sürüme dönülemez. Sabitlemeyi bilmeyen 0.4.1'e dönülen kasada kasadaki "Şimdi
  güncelle" sabitlemeyi aşar (bilerek basılan düğme; yeni sürüm açılınca sabitlemeyi kaldırır). Belge: `docs/03-ENTEGRASYON.md`
  §4g, `docs/07-UZAKTAN-ERISIM.md`, `docs/UZAKTAN-YONETIM.md`. Test: `tests/geri-donus.test.ts`,
  `tests/geri-donus-kasa.test.ts`. Göç yok. Geri alma: squash geri alınır; kanal listeyi yazmayı bırakır, sabitlemesi kalan
  kasa yoksa hiçbir şey değişmez (sabit kasada önce "Sabitlemeyi kaldır").

- **1 Aralık 2026: AsilPOS 0.4.1, menüsü panelden gelen kasa o kipi bilmeyen sürüme inmez (MO-51a, PR açık; birleşmedi).**
  Tamlık denetiminde bulundu (K4'ün "Kalan (1)"i; GEÇİŞ Marina'nın önkoşulu). **Kip `site` iken (bugün her şube) hiçbir
  karar değişmez.** Kip `karma` ya da `panel` iken (ya da gün kapanınca öyle olacakken) kipi bilmeyen derleme kurulmaz:
  derleme uyguladığı kipleri (`menuKipleri`, kasanın `UYGULANAN_KIPLER`'ine bağlı) ve kip yetenek seviyesini
  (`menuKipSeviyesi`, `MENU_KIP_SEVIYESI`; kipin uygulanışını değiştiren her PR artırır, geri alınınca düşer) kanalın
  `surum.json`'ında söyler (alan yoksa, yani 0.4.1'den önceki derleme, hiçbirini bilmez); kasa kipini ve kendi seviyesini
  veri klasöründe `guncelleme/menu-kipi.json`'a yazar, nabızda `gerekenKipler` ve `menuKipSeviyesi` söyler; seviyesi
  kayıttakinden düşük derleme de kurulmaz.
  Güncelleyici (`planUpdate`; indirilen sürüm kurulmadan önce yeniden bakar; "Şimdi güncelle" ve Merkez de aşamaz), Merkez
  (istek ve gönderim yazılmaz, hedef taşınmaz, satırda "Son sürüm bu dükkâna gönderilmez" ve Türkçe neden), AsilPOS
  Uzaktan'ın "Gün sonu al ve güncelle"si (gün sonu alınır, güncelleme gönderilmez, duyuru nedeni yazar), kurulum dosyası
  (çıkış kodu 7) ve siteden kurulum reddeder. Açılışta kayıttaki kip tanınmıyorsa kasa güvenli kipte kalır (menü hiçbir
  kaynaktan değişmez, satış sürer, kart "AsilPOS'u güncelleyin" der). Karar derleme numarasıyla değil derlemenin beyanıyla:
  numara eski derlemeyi zaten engelliyor, asıl açık main'de geri alınan PR'ın yeni numaralı ama kipi bilmeyen derlemesi.
  **Sınır:** seviye ancak kipin uygulanışını değiştiren PR onu artırdıysa korur (kural `AGENTS.md`; inceleme yakalar);
  0.4.1'den önceki kurulum dosyası, AsilPOS kaldırılıp (veriler kalır) çalıştırılırsa denetlemez; K2'den önceki
  sürüm güvenli kipe giremez: kural yine "önce kip `karma`, sonra sürüm". Belge: `docs/03-ENTEGRASYON.md` §4f "Menü kipini
  bilmeyen sürüme inilmez". Göç yok. Test: `tests/menu-kipi-uyumu.test.ts`, `tests/guncelleme.test.ts` › "menünün
  kaynağı", `tests/kontrol-bulut.test.ts`. Geri alma: squash geri alınır (alanlar yalnız eklemeydi; kayıt dosyası zararsız durur). Doğrulanmadı: gerçek
  Windows kasasında kurulum dosyasının reddi (Windows CI kip kaydı olmadan kurar).

- **1 Aralık 2026: AsilPOS 0.6.0, sitesiz kurulum (DS-2, Ş-E9 kasa payı; PR açık, birleşmedi).** Tasarım lafmaliyet
  `docs/planlar/disariya-satis.md` §1 (K-2, K-3, K-5, K-7, K-8, K-9, K-15), §5 DS-2 ve R-1; panel payı DS-1 (#266) kurulum
  yanıtına üst düzeyde `site` ve `kip` ekledi. **Sıra kararı (R-1): seçenek 2.** Tohum bugünkü gibi ilk açılışta koşar ve
  yazdığı satırların kimliklerini `kurulum.tohum`'a kaydeder; kurulum yanıtı (kod ya da Yönetim konsolu hesabıyla bağlama)
  `site: false` derse, kasa deneme modunda ve hiç adisyon, gün, oda oturumu, rezervasyon yokken yalnız o satırlar kalkar:
  menü boş, tek "Salon" ve 8 masa, karaoke yok; `kip: 'panel'` ise menünün kaynağı kurulumda panel (site ürünü kalmadığı
  için rapor gerekmez); fiş altında site adresi yok, işletme adı ve fiş başlığı yalnız panel `isletme` verirse değişir
  (sitesiz şube franchise'tır, marka kalır; K-5, P-15). Seçenek 1
  (menüyü yanıta dek bekletmek) seçilmedi: internetsiz ilk açılışta siteli kasa da menüsüz kalırdı ve Yönetim konsolu
  hesabıyla bağlama (kodsuz) yine temizlik isterdi. Site bağı olmayan kasada (`siteLinked()`) Online sekmesi, Masalar'ın
  "Online" işareti, Masa planı'nın QR düğmeleri ve sitedeki masa adı, Site ve Asil paneli ekranının site kartları (ekran ve
  bölüm adı "Asil paneli"), Ürünler'in site metinleri, Genel bakış'ın site satırları ve Online karosu, Raporlar'ın Online
  karosu, Seçenekler'in, Ayarlar'ın (ürün görseli anahtarı, QR + self servis) ve Araçlar'ın site sözü görünmez; Uzaktan ›
  Menüyü düzenle metinleri kasanın özetindeki site bağına göre (U-4). Tuzla ve Marina (siteli) ve eski panel (alan yok):
  bugünkü gibi. Belge `docs/03-ENTEGRASYON.md` §4b "Sitesiz kurulum". Göç yok; menü kipi seviyesi değişmedi (kipin anlamı
  aynı, yalnız kuruluşta yazılıyor). Test: `tests/sitesiz-kurulum*.test.ts` (sahte panelle uçtan uca, siteli ve eski panel
  satır satır aynı, satış yapmış kasada ve işlem geri dönünce temizlik yok, denetime uyarı), e2e `e2e/sitesiz.mjs`
  (dokuz ekranda ve Araçlar çekmecesinde "site", "uygulama", "web", "laffogato" yok; siteli kasa karşılaştırması: Online
  sekmesi, masa QR'ı ve laffogato.net/masa adresi, site kartları). Taramanın kasası siteye bağlı olmadığı için akıştaki
  Masa planı QR adımı QR'ın görünmediğini dener. **Bilinçli kararlar:** sitenin seçenek grupları (süt, şurup, shot) da
  tohumla kalkar (panel kipinde siteye bağlı kalem onları bulamazsa seçeneksiz açılır; grup kasada açılır); gizli "Karaoke
  odası" ürünü kalktığından sitesiz kasada gizli hizmet ürünü yokken masa odaya çevrilmez. **Kalan:** kasanın marka işareti
  (K-6, DS-8); işletme adını panel bugün göndermiyor (`isletme` okunur, gelmezse marka kalır); satış yapmış sitesiz
  kasanın site ürünleri DS-3. (4 Aralık: Roller, Personel, Uzaktan › Roller ve yetkili onayında bağlantı yetkisinin adı
  sitesiz kasada "Asil yönetim paneli bağlantısı"; Bağlantı bilgileri'nde Site kartı yalnız site alanı tanımlıyken; e2e
  `e2e/sitesiz.mjs` hedefli bakar, test `tests/sitesiz-adlar.test.ts`.)
  Geri alma: squash geri alınır (kurulmuş sitesiz kasa menüsüz kalır, menü panelden gelir; siteli kasada iz yok).
- **1 Aralık 2026: gün sonundan sonra yazarkasa fişinin fotoğrafı kasa bilgisayarından eklenir (GF1, kasa payı).** Gün
  kapanınca sonuç ekranında isteğe bağlı kart: Marina'da "Pavo gün sonu fişinin fotoğrafı", Tuzla'da "Beko Z raporunun
  fotoğrafı" ve sahibin ipucu (WhatsApp Web'den masaüstüne indirip buradan ya da telefondan Asil yönetim panelinden).
  Dosya seç ya da sürükle, önizleme, Gönder; "Şimdi değil" geçer, gün sonunu hiçbir koşulda bekletmez. "Bitti"den sonra
  da Kasa'nın "Bugünün gün sonu alındı" ekranındaki "Yazarkasa fişinin fotoğrafını ekle" düğmesiyle (ertesi gün açılana
  dek); daha eski günler telefondan. Tarayıcı panelin
  kuralıyla küçültür, kasa sunucusu gün sonuyla aynı imzayla panele iletir (`server/sync/gun-fotografi.ts`; `requestId`
  fotoğrafın baytlarından: yeniden deneme çift kayıt açmaz). Eski panelde (404) ve internetsizken sade not. Sözleşme
  panel #251 (`docs/ASILPOS.md` › Kasanın gün sonu fotoğrafı); kasada `docs/03-ENTEGRASYON.md` §4.12, test
  `tests/gun-fotografi.test.ts`. **Kalan:** panel #251 canlıya çıkınca kasada gerçek bir Pavo fişi ve bir Beko Z raporu
  fotoğrafıyla bir kez denenmeli (WhatsApp Web'den indirilmiş dosya, sürükle-bırak); o zamana dek kart "panel henüz
  güncel değil" der.
- **1 Aralık 2026: geçmiş günlerin adisyonları rapor yetkisi ister; Pavo gün sonunu almayacaksa kart slibi satırı görünür**
  (genel denetim, kasa bulguları). `GET /api/orders` ve `/orders/:id` yetki aramıyordu: garson, kurye ve mutfak
  `?status=kapali&limit=500` ya da `?dayId=<eski gün>` ile geçmiş günlerin kapanan adisyonlarını alabiliyordu. Şimdi bugünün
  açık ve kapananları herkese açık (satış, mutfak, kurye ve garson akışları aynen), bugünün dışı `rapor.gor` ister
  (`/history/orders` ile aynı kural; `docs/02-PLAN.md`). Kapanış ekranı Pavo'da kart slibini gizleyip "Pavo alacak" demek
  için sunucunun kararına bakar (`integrations.okc.autoEod`, yalnız ekleme; `docs/04-YAZARKASA.md` §8.5): ayar kapalı,
  kurulum modu, cihaz eşleşmemiş, önceki gün sonu belirsiz ya da gün yeniden açılıp kapanmışsa slip satırı görünür.
  Beko metinleri aynı. Testler `tests/adisyon-gecmis-yetki.test.ts`, `tests/pavo-gun-sonu-karar.test.ts`.
- **30 Kasım 2026: fişlerde başlıklar ve tutarlar daha kalın.** Adisyon, müşteri ve işyeri nüshası, X/Z, banka gün sonu
  ve deneme fişinde işletme adı, fişin adı, bölüm başlıkları, ürün adı ve sağ sütun (tutarlar) kalın; işletme adı, fişin
  adı, vurgulu satırlar ve TOPLAM daha büyük, seçenek ve not gövde boyunda (`src/index.css` `.rc-*`;
  `docs/05-KASA-BILGISAYARI.md` §3 "Kalın ve okunaklı yazı"). İstek ESC/POS'un kalın (ESC E) ve büyük yazı (GS !)
  komutlarıydı; fiş iki yolda da görüntü olarak basıldığından (ağ yazıcısında raster, USB yazıcıda tarayıcının
  yazdırması) o komutlar etki etmez, iş biçemde yapıldı: `server/lib/escpos.ts` ve yazarkasanın mali fişi
  (`server/okc/`) değişmedi, `print.tsx`'in ürettiği HTML aynı. TOPLAM satırı sığmayınca tutar alt satıra iner. 58 mm
  kâğıt seçeneği üründe yok (uç yalnız 576 nokta kabul eder); biçem 48 mm yazı alanında da taşmaz
  (`tests/fis-bicimi.test.ts`, `node e2e/run.mjs --only=fis`). Örnek fişler 80 mm'de %3-8 uzadı. **Kalan:** gerçek
  kâğıtta bir kez bakılmalı (geliştirme makinesinde Consolas ve yazıcı yok, önizleme yedek yazıyla alındı): ağ
  yazıcısında ve USB yazıcıda birer deneme fişi ve dolu bir adisyon; banka gün sonu kâğıdı Asil yönetim panelinin
  kâğıt okuyucusuna bir kez okutulmalı.
- **Tek kart ve açık sol menü (29 Kasım 2026, sahibin isteği):** Raporlar'ın kartı (çizgisiz başlık, 13 px açıklama)
  kasanın, Uzaktan'ın ve yönetimin bütün kartlarında: tek kap `FLOAT_CARD` = `CARD`, tek başlık `CardHeader`
  (`src/components/ui/misc.tsx`). Sol menü açık temada beyaz ve saç telli, seçili ekran yumuşak turuncu karo; gecede
  mürekkep panel (`--rail-*`, `DESIGN.md` §0). Satış, bar ve müşteri ekranı değişmedi.
  Uzaktan'da AsilPOS logosu (`src/components/AsilPosLogo.tsx`, asilpos.com'un işareti; imza da bunu çizer), yeni
  demo şeridi (`DemoSerit`) ve Merkez başlığı (karo, kısa ad, büyük sayılar). **Kalan:** açılış ekranı
  (`index.html`) ve uygulama simgesi hâlâ L'Af (kasa ile Uzaktan aynı `index.html`'i paylaşır; Uzaktan'a ayrı açılış
  istenirse derleme modu gerekir).
- **Her şey programın içinden:** Pavo'nun adresi ve seri no'su Yönetim › Yazarkasa POS'tan (ağda arama, kaydedince
  hemen eşleştirme; `docs/04-YAZARKASA.md` §8.1); lafmaliyet, Uzaktan, site, Token ve paket platformu anahtarları
  Yönetim › Bağlantı bilgileri'nden (hazır satırları yapıştırma da; `docs/05-KASA-BILGISAYARI.md` §2); "Şimdi
  güncelle" düğmesi (§6).

- **22 Kasım 2026 (#89-#102):** koyu tema "gece" (finans paneli dili) ve patron panelinde Kıyas; kaymalar (sol ray
  sabit); işyeri nüshası kaçmaz; internetsiz Tükendi; X/Z ve Uzaktan'da "Yazarkasadan geçmeyen"; telefonda yüzen alt
  menü ve alttan açılan Daha; **Uzaktan yönetim** (personel, PIN, roller, Tükendi, servis modu, panel erişimi;
  `docs/UZAKTAN-YONETIM.md`); patron panelinde dönem kıyası (hafta, ay, son 7 gün), ödeme dağılımı ve yeni sıra; **kasa
  güncellemesinde seçim** (Şimdi güncelle / Gün sonunda güncelle, kaldığı yerden devam; `docs/05-KASA-BILGISAYARI.md`
  §6); **tasarım sistemi AsilPOS Keel** (`DESIGN.md` §0, `src/styles/keel.css`, `.claude/skills/asilpos-design`).
  Marina Merkez'de otomatik güncellemede.
- **25 Kasım 2026 (#176 ve ardı; lafmaliyet#144):** kapanış saati hatırlatması (Ayarlar › Gün sonu ve Z; 30 dk kala
  sağ altta "Gün sonu al", kabuğun akışında, hiçbir şeyi örtmez), teslimde zorunlu **Kime** (Z, fiş, WhatsApp, gün sonu
  penceresi kişi kişi; lafmaliyet'e `cashMoves[].recipient`, orada satırın "Kime"si), **Ayrıntılı gün sonu** penceresi
  ("Kayda geçecekler", sonuçta özet), oturum kapanınca önbellek boşalır (sonra giren öncekinin verisini görmez).
- **Paket gelen kutusu şubeye ayrıldı:** Yemeksepeti ve Getir kaydı Vercel'de tanımlı restoranın kendi listesine girer
  (Getir'de de `GETIR_<ŞUBE>_RESTAURANT_ID`), kasa imzalı `?restoran=` ile yalnız kendininkini çeker ve siler; ortak
  kutuda başka restoranın siparişini silmez. Komut sayısı aynı (`docs/PAKET-PLATFORMLARI.md`).
- **Silinen deneme günleri Uzaktan'dan da kalkar:** "Denemeyi bitir" ve "Geçişi tamamla"nın sildiği tarihlere en geç
  5 dk'da boş gün raporu gider; gerçek günü ya da ModPOS günü olan tarih boşalmaz (`docs/07-UZAKTAN-ERISIM.md` §4).
- **26 Kasım 2026:** kapanış hatırlatması patronun telefonuna da gider (Web Push, tür `kapanis`; Yönetim › Ağ ve uzaktan
  erişim › Telefon bildirimleri › "Kapanış saati yaklaşınca", varsayılan açık; gün başına bir kez, yeniden açılan günde
  bir kez daha, bayat gitmez) ve kart ilk göründüğünde kasada bir kez kısa ses çalar; sitenin kabul etmediği bildirim
  (400) kuyruğu tıkamaz; kartın "Gün sonu al"ı önbellek tazeyken de pencereyi hemen açar.
- **Gün sonu e-postası Pavo'yu beklerken kaybolmaz (26 Kasım 2026):** 25 Kasım akşamı Marina'nın gün sonu e-postası
  gitmedi (ladmin sonucu taşıyan ikinci gövdeyi bekliyordu, gelmedi; gece bekleme bitmiyordu). AsilPOS Pavo bekleniyorsa
  ilk gövdeyi en çok 150 sn tutar, gün sonu bitince (ya da atlanınca) gün hemen ve tek gövdeyle gider; yeni alan
  `bankPosPending` (`docs/03-ENTEGRASYON.md` §4.10). ladmin tarafı (lafmaliyet aynı adlı dal) beklemeyi aynı istekte
  bitirir; e-postalar orada ortak, ferah ve telefona uygun tasarıma geçti.
- **Gün gitmediyse patron bilir (26 Kasım 2026):** kapanışta lafmaliyet gövdesi kurulamazsa gün kapalı kalır, kapanış
  200 döner, Pavo gün sonu ve kasa farkı bildirimi yine çalışır (otomatik gün sonu süreci düşürmez); lafmaliyet günü
  kalıcı reddederse (400/409/413/422) de sessiz kalmaz. İkisinde denetim kaydına alarm ve patrona bir kez telefon
  bildirimi (tür `lafmaliyet`: gün, neden, "Kasa › Geçmiş günler › Z › Gönder"; `docs/03-ENTEGRASYON.md` §4.11).
- **Banka gün sonu kâğıdının kıyas başlığı yeni adla (27 Kasım 2026):** "PAVO - ASILPOS KARŞILAŞTIRMA"
  (`src/lib/print.tsx` `BANKA_KIYAS_BASLIGI`); eski kasaların bastığı eski başlık `shared/eski-adlar.ts`
  `ESKI_BANKA_KIYAS_BASLIGI`'nde belgeli. ladmin'in kâğıt okuyucusu lafmaliyet#166 ile ikisini de tanır; bu sürüm ondan
  önce kurulursa yalnız yapay zekâ okuması kullanılamadığında kodla okuma kıyas satırlarını banka sayar (düşük güvenli
  tutar, kişi bakar). Bu yüzden lafmaliyet#166 önce birleşir. lafmaliyet'in fotoğraf okuma istemi de iki başlığı tanır.
- **Şube anahtarı (27 Kasım 2026):** şube başına ayrı AsilPOS Uzaktan anahtarı, isteğe bağlı (`docs/07-UZAKTAN-ERISIM.md`
  §6). Vercel'de `ASILPOS_CLOUD_SECRET_<ŞUBE>`, kasada Bağlantı bilgileri › AsilPOS Uzaktan › Şube anahtarı. O şubenin
  platform anahtarları, restoranının paket gelen kutusu, dükkânının özeti, raporları ve bulut yedeği, uzaktan yönetim
  komutları yalnız bu anahtarla; ortak anahtarı bilen başka şubenin kasası açamaz (`?sube=` ve `?restoran=` artık yetki
  sınırı). Anahtarı olmayan şube ve eski kasa eskisi gibi ortak anahtarla; bulut şube anahtarını tanımıyorsa kasa ortak
  anahtarla yineler. Geçiş sırası önemli: önce bütün kasalar bu sürüme, sonra kasaya şube anahtarı, en son Vercel
  (Vercel önce girilirse o şubenin paket siparişleri ve platform anahtarları kasa anahtarı alana dek durur). ladmin'in
  dağıttığı ortak anahtar satırı ayrı, şube anahtarına dokunmaz. İnceleme düzeltmeleri (27 Kasım 2026): dükkân şubeye
  yalnız kendi kasasının kanıtıyla bağlanır (kurulumun anahtarıyla; başka şube başkasının dükkânını kendine bağlayamaz),
  bağ süresiz ayrı alanda (görünüm silmez), ileri tarihli özet ve rapor saklanmaz; uzaktan yönetim şube anahtarına
  yalnız bulut kabul edince geçer; geçersiz anahtarın nedeni yedek, bildirim ve Merkez kaydında da görünür, imzasız
  isteğe söylenmez.
- **Bağımlılık açıkları (27 Kasım 2026, Dependabot):** hono 4.13.23, @hono/node-server 2.1.11; drizzle-kit'in eski
  esbuild'i ve @vercel/blob altındaki eski zod `overrides` ile güncel sürüme bağlı. `npm audit` (üretim ve geliştirme)
  0. Kodumuz `csrf()`, `validator()`, `mount()`, `css` ve WebSocket kullanmıyor; yetki `/api/*` joker ara katmanında
  (satır sonlu yolda da çalıştığını ve ters eğik çizgili yolun 400 aldığını `tests/bagimlilik-guvenlik.test.ts` denetler).

- **28 Kasım 2026: kasa penceresi kapatınca kapanır** (sahibin isteği). Bekçi (sürüm 6) kullanıcının kapattığı kasa
  penceresini artık yeniden açmaz ve müşteri ekranını da kapatır; uygulama "AsilPOS Kasa" kısayoluyla açılır. Kısayol
  sunucuyu beklerken açma isteği bırakır, sunucu gelince pencereyi bekçi açar (`docs/05-KASA-BILGISAYARI.md` §3).

- **28 Kasım 2026: kasa daha hızlı ve markalı açılır; çöken pencere kendiliğinden geri gelir** (sahibin isteği: "PC'yi
  doğrudan AsilPOS'a geçir, estetikleştir, hızlandır"). Kasa kısayolu tam ekran, ev yeşili açılış penceresiyle açılır;
  sıra açılış penceresi, sunucu, kasa penceresi, müşteri ekranı, yazıcılar (yazıcı sorgusu artık pencereyi
  bekletmez). C# derlemesi yok, tarayıcı önbelleği yalnız derleme değişince silinir, yazıcılar bir kez sorulur.
  `index.html` betik gelene dek markalı açılış ekranı gösterir. Kasa programının günlüğü
  `%LocalAppData%\LafPOS\logs\kasa-programi.log` (adım süreleri, bekçinin kararları, hatalar). Bekçi (sürüm 7)
  çöken (zorla kapatılan) pencereyi yeniden açar, kullanıcının kapattığını açmaz. Uygulamalar listesi güncellemeden sonra
  yeni sürümü gösterir (`docs/05-KASA-BILGISAYARI.md` §3, §6, §9). Windows ayarlarını değiştiren "kasa bilgisayarı modu"
  ayrı iş.

- **1 Aralık 2026: AsilPOS 0.6.1, ModPOS'un görünen her izi kalktı (MK4-a, PR açık; birleşmedi).** Sahip (1 Ara 19:20): "Hâlâ
  Uzaktan yönetimde ModPOS ile ilgili uyarılar çıkıyor, onları da kaldır; ModPOS ile ilgili verileri al ve tamamını kaldır."
  Kasa Raporlar'ında ve AsilPOS Uzaktan'da AsilPOS öncesi günler sıradan geçmiş gün olarak görünür (günlük grafiğin gün
  ipucunda en çok "AsilPOS öncesi"; kaynak adı ve önceki programın Z'si yok); Tarih seç ipucu, kaynak notları, "indirim
  bilinmiyor" (yerine "—"), Ürünler'in ay ay ipuçları ve Yönetim › Site ve Asil paneli › "ModPOS dönemi" bölümü ile "dönemini çek"
  düğmesi kalktı; çekim arka planda sürer. Hata ve denetim iletileri "AsilPOS öncesi günler" der; daha önce yazılmış denetim kayıtları ("ModPOS dönemi çekildi") DB'de aynen durur, Denetim kaydı yanıtında (`GET /api/admin/audit`) ve son hata durumunda sade gösterilir (`plainHistoryText`). Rakamlar, Z zinciri,
  kıyaslar, bulut raporları ve iç adlar (`MODPOS_KEY`, `modpos-gunler` istemi, `POST /api/sync/lafmaliyet/modpos/pull`,
  `kaynak`/`zText` alanları) aynen. Koruma testi `tests/modpos-gorunmez.test.ts`. Kurulum betiğinin `-SadeceModpos` anahtarı
  bilerek kaldı (eski sürümden kalan çağrı hata vermesin; ekranda yok). Panelde MK4-b (Kasa ekranı, Satışlar, Analiz…) ayrı
  iş. Geri alma: squash geri alınır, sürüm 0.5.0'a döner; göç ve veri değişikliği yok. Canlıda bakılacak: Tuzla Uzaktan ›
  Raporlar'da 28 Kasım ve öncesi sade görünüyor mu ("ModPOS" yazısı yok), Entegrasyon'da bölüm yok, Denetim kaydında eski "ModPOS dönemi çekildi" satırı yok.

- **28 Kasım 2026: eski kasa programı sorusu açılışta çıkmaz** (sahibin isteği: "ModPOS kısımlarını kaldır"). Kasa
  programı haftada bir "Eski kasa programı bilgisayar açılınca hâlâ başlıyor" kutusunu açmaz; elle açılan Kasa
  hazırlığı da eski kasa programını sormaz (dört ayar sorusu kalır). Kullanıcı Başlat menüsündeki simgesiz ikinci "Kasa hazirligi" silinir,
  ortak menüdeki kalır. Ayarlar › İlk Z numarası ipucu ve lafmaliyet durum cümlesi eski programın adını anmaz;
  Entegrasyon'daki "ModPOS dönemi" bölümü yalnız o döneme ait gün ya da hata varken görünür. Raporlardaki "ModPOS"
  etiketi ve geçmiş günler aynen kalır. Kurulum ve yardım metinleri "kapanırsa 15 saniyede yeniden açılır" yerine
  "kapatınca kapanır" diyor; güncelleme denetimi 3 dakikada bir (eskiden "yarım saat" yazıyordu).

- **28 Kasım 2026: Token kablolu kurulumu "Cihaz görünmedi; Token sürücüsü kuruluyor"da kalmaz.** Token'ın sürücü
  aracı pencereli bir sihirbazmış; kasa onu görünmez oturumda çalıştırıp bekliyordu, sürücü hiç kurulmuyordu. Artık
  aracın içindeki iki kurucu (X30TR libusbK, 300TR FTDI) sessiz kurulur; yarım kalan kurulum kaydı açılışta kapanır
  (`docs/04-YAZARKASA.md` §9.2 adım 4). Gerçek Windows denemesi: "Token sürücü kurulumu" iş akışı.

- **28 Kasım 2026: siteden kurulum çalışan kasada da tamamlanır.** Sahibin kasasında `AsilPOS-Kur.cmd` "Kurulum yarıda
  kaldı: The process cannot access the file because it is being used by another process" diye durdu: görev sorgusu
  görevi bulamadı, sunucu durdurulmadı, çalışma klasörü `app\` olan sunucu klasörün taşınmasını engelledi. Kurucu artık
  görevi her durumda kapatır ve kurulum klasörünün Node'undan çalışan süreçleri (bekçi önce) durdurur; dört yer
  değiştirme yeniden denenir, olmazsa eski sürüm geri gelir ve sunucu yeniden açılır, ekran ne olduğunu ve ne
  yapılacağını söyler (Yönetim › Ayarlar ve yedek › Sürüm ve güncelleme › Şimdi güncelle). Kurulu sürüm daha yeniyse
  kurmaz, aynı anda ikinci kurulum çalışmaz, başarıda pencere kendiliğinden kapanır (`docs/05-KASA-BILGISAYARI.md` §9).
  Windows CI çalışan kasanın üzerine, görevin dışında çalışan sunucuyla ve klasör başka programda açıkken dener.

- **28 Kasım 2026: kurulum dosyası hiçbir şey sormaz, yeni sürümü de kendisi alır.** Sahibin isteği: "Windows'a kurarken
  hiçbir şey sormasın, tek seferde bitsin; güncelleme varsa onu da alsın." `AsilPOS-Kurulum.exe`'de Hoş geldiniz,
  Bileşenler ve Bitiş sayfaları yok; masaüstü kısayolu, oturum açılınca kasa ekranı ve prizdeyken uyku kapalı her
  kurulumda açık; başarıda kasa ekranı açılır, pencere kapanır. Kalan sorular: gün açıkken "yine de kurulsun mu",
  veritabanı kopyası alınamadı, hata kutuları, kaldırma onayı. Siteden kurulumla aynı kilit (aynı anda tek kurulum),
  kurulu sürüm daha yeniyse kurmaz, yarıda kalınca eski sürüm ve sunucusu geri gelir (`.onInstFailed`, geri alma
  bayraklarla), sağlık beklemesi bu derleme ya da yenisi. Sunucuyu açmadan önce güncelleme isteği yazar: bekçi kanala
  hemen sorar, daha yeni sürümü gün kapalıyken kurar (otomatik güncelleme kapalıysa yok sayar). Windows CI: eski
  derlemeli kurulum dosyası daha yeni kurulumun üzerine kurmadan çıkar; gün açıkken iki kurulum da kurmadan çıkar;
  kurulumun isteği bekçiye ulaşır; görev karşılaştırması boş geçmez (`docs/05-KASA-BILGISAYARI.md` §9 "Sorusuz kurulum").

- **28 Kasım 2026: yeni kasa gerçek kullanıma geçerken ladmin girişi ve şube seçimi ister (K5).** "Denemeyi bitir"de
  yeni kasa önce asıl yöneticinin Yönetim konsolu hesabıyla girer (iki adımlı kod dahil), şubesini seçer (tek şubede
  onay, kurulu şube gri ve seçilemez: "Kurulu: değiştirmek için Yönetim konsolu"), bağlantı bilgileri ve ilk personel
  (Patron, Müdür, Barista) kasaya iner; sonra bugünkü PIN adımı. İnternet yoksa sonraya bırakılır, kabukta "ladmin
  doğrulaması bekliyor" şeridi. Kapı yalnız yeni kasada açılır: gerçek kullanımdaki kasa (Marina), şubesi kilitli ya da
  gerçek günü olan kasa, eski kasa ve tarayıcı demosu bugünkü gibi, ağ çağrısı yok (`tests/acilis-marina.test.ts`).
  Panelin açılış ucu yoksa (eski panel) de bugünkü gibi. Ladmin'le bağlanan kasada Şube kimliği elle değişmez. Kurulum
  kodu da kimlik ve açık anahtar gönderir, ilk personeli aynı yolla alır. `docs/03-ENTEGRASYON.md` §4d.

- **28 Kasım 2026: kasa bilgisayarı modu.** Sahibin isteği: "PC'yi doğrudan AsilPOS sürümüne geçir; ana masaüstü
  ekranını AsilPOS için düzenle, sistemi güzelleştir, estetikleştir, hızlandır." Yönetim › Ayarlar ve yedek › Kasa
  bilgisayarı modu: tek anahtar ve öğe başına anahtar; güç planı "AsilPOS Kasa", ağ kartı, Windows Update saatleri, kenar
  kaydırma, kilit ekranı (sunucu bekçisi, SYSTEM) ve AsilPOS duvar kâğıdı, ekran koruyucu, başlangıç gecikmesi,
  bildirimler, dokunmatik klavye (kasa bekçisi). Önceki değerler bir kez saklanır; "Eski hâline döndür" ve iki kaldırıcı
  geri koyar. Yeni kurulumda açık, var olan kurulumda (Marina) kapalı: güncelleme Windows ayarına dokunmaz. Windows CI
  uygula, ikinci uygula, geri al, temiz kurulum ve iki kaldırıcıyı dener (`docs/05-KASA-BILGISAYARI.md` §10).
- **30 Kasım 2026: uyarı sesleri yalnız bilgisayarın hoparlöründen** (sorun: yeni sipariş ve zil sesleri bazen
  müşteri ekranından ya da kulaklıktan çıkıyor). Yönetim › Ayarlar ve yedek › Kasa bilgisayarı modu'nda yeni öğe "Uyarı
  sesleri yalnız bu bilgisayarın hoparlöründen"; varsayılan **kapalı** (modu açık kasada güncellemeyle ses çıkışı
  değişmez), öğenin anahtarıyla açılır, kapatınca önceki çıkışa döner. Açıkken kasa bekçisi (sürüm 10) Windows'un
  varsayılan ses çıkışını dakikada bir ayrı süreçte denetletir ve bilgisayarın kendi hoparlörüne aldırır (HDMI ekranı,
  kulaklık, USB ve Bluetooth hoparlör seçilmez); olmazsa kartta "Uygulanamadı: neden", satış etkilenmez. Görev metni
  sunucu bekçisini (`bekci.mjs`) diyordu; ses çıkışı oturumdaki kullanıcınındır, denetimi kasa bekçisi yapar
  (`docs/05-KASA-BILGISAYARI.md` §10). Kafede bakılacak: öğeyi açıp müşteri ekranı ve kulaklık takılıyken zilin
  bilgisayarın hoparlöründen geldiği, kartta "Uygulandı"; hoparlörü yoksa nedenin okunur olduğu. **Gerçek kasa
  bilgisayarında denenmedi.**
- **28 Kasım 2026: "Kurulumu yap" fiş yazıcısını da bulur, deneme fişi oradan basılır.** Sahibin isteği. Yönetim ›
  Yazarkasa POS'ta Token kablolu ve Pavo kurulumunun son adımı **Fiş yazıcısı**: tek yazıcı "POS-80C · kendiliğinden
  seçildi", birden çoksa seçilen ve "Yazıcıyı değiştir" (Ayarlar ve yedek › Fiş yazıcısı), yazıcı yoksa uyarı (hata
  değil; yazarkasa kurulumu yine tamamlanır). Adımın altında "Deneme fişi yazdır" (Ayarlar'dakiyle aynı ortak kanca).
  Kasa bekçisi (sürüm 9) kasa açıkken takılan yazıcıyı yarım dakika içinde yeniden bildirir (eskiden yalnız kasa
  kısayolu açılırken). Karşılama sihirbazında yazarkasa adımı Token kablolu kurulu ve çalışırken, Fiş adımı deneme fişi
  basılınca da tamamlanır (`docs/04-YAZARKASA.md` §9.2 adım 6, `docs/05-KASA-BILGISAYARI.md` §3).
- **28 Kasım 2026: açılış ekranı yenilendi** (sahibin isteği: "lafpos.laffogato.net'e girerken 'AsilPOS yükleniyor'
  diyor; orayı estetik ve yenilikçi şekilde aç"). Kasa, Uzaktan ve demo tek açılış ekranında: karo, ad, aşamaya bağlı
  ilerleme çizgisi ve durum satırı; 8 sn'de yavaş, 20 sn'de Yeniden dene, yüklenemezse ve sunucuya bağlanılamazsa hata
  hâli; uygulamanın biçemi ilk çizimi bekletmez (`DESIGN.md` §3 "Açılış ekranı"). Windows'un açılış penceresi (yeşil
  degrade, `kasa-yazici.ps1`) ayrı: iki ekranın geçişi gerçek kasada bir kez görülmeli.
- **30 Kasım 2026: AsilPOS Uzaktan'ın açılış ekranı, simgesi ve manifest'i AsilPOS** (kasa ile Uzaktan aynı `index.html`'i
  ve `public/`'i kullandığı için lafpos.laffogato.net'in açılış ekranında, sekme simgesinde ve "ana ekrana ekle"
  manifest'inde L'Af görünüyordu). Uzaktan derlemesi (`VITE_ASILPOS_UZAKTAN=1`) açılış ekranının karosunu AsilPOS
  işaretine çevirir, `public-uzaktan/`'taki simgeleri ve manifest'i ("AsilPOS Uzaktan") kasanınkilerle aynı adreslere
  yazar: ana ekrana eklenmiş Uzaktan aynı uygulama kalır, bildirim simgesi de AsilPOS olur (`vite.config.ts`
  `uzaktanKimligi`, `docs/07-UZAKTAN-ERISIM.md` §4 "Kimlik", `DESIGN.md` §3 "Açılış ekranı"). Kasa aynı: `index.html` ve
  `public/` değişmedi, bayraksız derlemede (kasa, Windows paketi, güncelleme kanalı) ve demoda eklenti hiçbir şey
  yapmaz; `tests/uzaktan-kimlik.test.ts` kasanın kimlik dosyalarının özetini sabitler, `e2e/uzaktan.mjs` Uzaktan, kasa
  ve demo çıktılarını karşılaştırır. Simgeleri `node scripts/uzaktan-simge.mjs` üretir. **Kalan (sahip):** iPhone ana
  ekrandaki simgeyi ve adı eklendiği an saklar; eski L'Af simgesi kısayol silinip Safari'den yeniden eklenince değişir
  (yeniden eklenen uygulamada giriş ve Merkez › Telefon bildirimleri › "Bu telefonda aç" yeniden yapılır). Android'de
  Chrome manifest'i kendisi yeniler.

- **28 Kasım 2026: giderler gün sonu penceresinden de girilir.** Ayrıntılı gün sonu penceresinde karoların altında
  günün kasa hareketleri ve "Harcama ekle" / "Teslim ekle" (`kasa.hareket`); Kasa'nın hareket penceresi gün sonu
  penceresinin üstünde açılır, kayıt aynı uç. Girilen sayım silinmez, beklenen nakit ve fark yenilenir; Z ve ladmin
  gövdesi var olan yoldan (`cashMoves`, sözleşme aynı). Rehberde sayımdan önce "Gün içindeki harcama ve teslimleri
  girin" adımı. Kör kasada ekleme çalışır, rakam görünmez (`tests/gun-sonu-gider.test.ts`, `docs/02-PLAN.md`). Basılı
  rehber (`~/Downloads/Gun-Sonu-Rehberi.html`) bu sürümle yeniden basılmalı: depoda üreticisi yok, adımlar
  `src/pages/cash/DayCloseGuide.tsx` `DAY_CLOSE_STEPS`'te.
- **29 Kasım 2026: gün sonunda açık adisyonlar listelenir ve onayla topluca kapatılır.** Sahibin isteği: "açık adisyon
  var" diyen gün sonu kasiyeri Masalar'a döndürüp tek tek kapattırıyordu. Ayrıntılı gün sonu penceresinin başında açık
  adisyonlar (ad, numara, kalem, ne zamandır açık; rakam görene tutar) ve "Hepsini kapat": boş olan silinir, ürünlü olan
  iptal (varsayılan) ya da ödenmez; her adisyon kendi işleminde var olan servisle ve denetime tek tek. Online ödenmiş,
  yazarkasada fişi kesilmiş ya da bekleyen, kısmen ödenmiş, oda sayacı çalışan ve başka kişinin iki dakika içinde
  dokunduğu adisyon "Elle kapatılacaklar"da nedeniyle kalır. Satırdan adisyon açılır, "Geri" pencereye sayım ve notla
  döner (`GET/POST /cash/open-orders`, `tests/gun-sonu-acik-adisyon.test.ts`, `docs/02-PLAN.md`). Rehberin "Açık adisyon
  kalmasın" adımı değişti: basılı rehber (`~/Downloads/Gun-Sonu-Rehberi.html`) yeniden basılmalı.
  **Uzaktan (UG1, 0.20.0):** AsilPOS Uzaktan'ın gün sonunda "Açık adisyon kaldıysa iptal edilsin" (varsayılan işaretli;
  sahibin kararı: isteyenin adıyla, varsayılan iptal). Aynı uçlar ve servis (`closeOpenCheck`) uzaktan kimlikle; elle
  kapatılacak adisyon varsa hiçbiri iptal edilmez, gün sonu alınmaz; liste sonuç metninde tutarsız
  (`docs/UZAKTAN-YONETIM.md` `gun.sonu` satırı, `tests/kontrol-kasa.test.ts`). Ödenmez uzaktan yok.
- **2 Aralık 2026: kapanış saati gece saatleriyle, açılış nakdi düzeltmesi (KASA-24S, 0.8.0; PR açık, birleşmedi).**
  Sahibin isteği: "kapanış saatini 01:00 olunca yapamıyoruz; açılışta nakit yanlış yazılabiliyor". (a) Yönetim › Ayarlar
  › Gün sonu ve Z'de kapanış ve otomatik gün sonu saati iş günü sırasıyla açılır liste (`shared/time.ts`
  `isGunuSaatleri`; kayıt biçimi aynı); Uzaktan'a `ayar.kapanis` (kapanış sahip ve yönetici, otomatik gün sonu yalnız
  sahip). (b) Kasa › Kasa'da "Açılış nakdi · Düzelt" (`POST /api/cash/day/opening`, `correctOpening`: yalnız açık gün,
  dayId + from eşzamanlılığı, açan kişi sayımsız doğrudan, aksi yetkili PIN'i, ₺1,00 farkta neden, vardiya sayımları
  kayar, denetim `day.opening_correct`); Uzaktan'a `gun.acilis` (sahip ve yönetici, kasa bağlıyken). Göç 0029 yalnız
  ekleme (`opening_entered`, `opening_corrected_at`); `KontrolDurumu`'na yalnız ekleme `kapanis`, `gun`; `KONTROL_SURUM`
  aynı. Panel gövdesine yalnız düzeltilmiş günde `z.openingCorrection` (`docs/03-ENTEGRASYON.md` §4.6,
  `docs/UZAKTAN-YONETIM.md`, `tests/kasa-24s.test.ts`). **Panel payı (ayrı panel işi):** `z.openingCorrection`'ın panelde
  (Kasa raporu açılış notu) gösterimi; panel bugün alanı atar. **Kafede bakılacak:** dokunmatik kasada listeden 01:00
  seçimi; günü açan kasiyerin düzeltmesi ve devirden sonra PIN istenmesi.
- **2 Aralık 2026: sayımsız günün sayımı Kasa'da, "Kasayı devret" (KT1-PR2, 0.7.0; PR açık, birleşmedi).** Tasarım
  §5 PR2: "Bugünün gün sonu alındı" kartında (otomatik gün sonu 05:00'ten sonra kapattıysa "Günü aç" kartında) "Sayımı
  şimdi gir"; `GET /cash/day`'e yalnız ekleme `closedToday.needsCount` ve `countDue`; rapor yetkisi olmayan ilk föyü
  yalnız son kapanan güne girer (sorun 11), kör kasada beklenen ve fark gitmez. Vardiya devri "Kasayı devret": toplam
  tutar, devralan çipleri, devralansız "Ara sayımı kaydet"; 05:00 kuralı aynen. Göç yok, panel gövdesi değişmedi
  (`docs/02-PLAN.md`, `docs/03-ENTEGRASYON.md` §4.6, `tests/kasa-sayim-devret.test.ts`). **Kafede bakılacak:** sayımsız
  kapanan günden sonra kasiyerin sayımı girip ertesi açılışta beklenen tutarın gelmesi. **Sonraki (PR3, sahibin
  kararıyla):** teslim alanın PIN onayı, otomatik gün sonu saatinin 05:00'ten önceye çekilmesi, Uzaktan'dan sayım.
- **30 Kasım 2026: gün sonu üç adımda (KT1, main'de, #233).** Sahibin onayladığı tasarım
  (`~/Downloads/lafmaliyet-ekler/kt1-teslim-devir-tasarim.md` §5 PR1, EK, EK 2): "Kasayı say → Devredecek nakit → Günü
  kapat"; teslim sayılandan türetilir, "Teslim edilen nakit" ile "Kasada kalan" bağlı, teslim kapanışla aynı işlemde
  (`handover`), büyük farkta neden (`askReason`, kör kasiyere tutarsız), sayımsız kapanış açık, sonuçta özet ve imzalı
  teslim fişi. Banknot banknot sayım ayarı (Yönetim › Ayarlar › Kasa ve gün) varsayılan kapalı: Marina ve Tuzla yalnız
  toplam nakitle sayar. Marina'da (Pavo) kart slibi elle istenmez; Tuzla'da (Beko) Z ve fotoğraf hatırlatması. Panel
  gövdesi değişmedi, göç yok (`docs/02-PLAN.md` "Gün sonu üç adımda", `docs/03-ENTEGRASYON.md` §4.6,
  `tests/gun-sonu-sade.test.ts`). **Kafede bakılacak:** ilk gün sonunda teslimli kapanış (teslim fişi fiş yazıcısından
  çıkıyor mu, imza yeri yeterli mi), Tuzla'da Beko Z hatırlatmasının görünmesi; basılı rehber
  (`~/Downloads/Gun-Sonu-Rehberi.html`) `DAY_CLOSE_STEPS`'in yeni sırasıyla yeniden basılmalı. **Panel payı (ayrı küçük
  iş):** kasa gün sonunu gönderdiğinde Kasa raporunda Z fotoğrafının eksik olduğunun panelde görünüp görünmediği bu
  depodan doğrulanamadı; görünmüyorsa panelde not. **PR2:** yukarıdaki madde. **KT2 (ayrı, mali cihaz):** Beko'ya AsilPOS'tan Z
  komutu gönderilebiliyor mu, önce salt okur keşif.
- **28 Kasım 2026: seçili menü satırı üstüne gelinince kaybolmaz.** Sahibin bildirimi (Tuzla kasası, dokunmatik): Yönetim'in
  alt menüsünde açık sayfanın satırı (ve adisyonda seçili kategori) üstüne gelinince görünmüyordu. Sütun düzenindeki
  hover kuralı zemini açık renge çeviriyor, yazı seçilinin beyazında kalıyordu; dokunmatikte dokunulan satırda hover
  kaldığı için satır hep kayıptı. Seçili satır artık üstüne gelinince de seçili zeminde (`src/index.css`
  `.lp-menu-col .lp-menu-item`; test `tests/design-tokens.test.ts`).
- **30 Kasım 2026: telefondan alınan yemek kartında onay (YK1, PR açık; birleşmedi).** Sahibin isteği: telefondan
  alınan yemek kartında Öde'ye basınca "Ödemeyi aldığınıza emin misiniz?" (Evet, aldım / Vazgeç; vazgeçilirse ödeme ve
  cihaza sepet gitmez; ek PIN yok; aynı ödemede tek onay; cihaz düşünce "Başka yoldan aldım" fişin ayrıca kesileceğini
  söyleyerek yeniden sorar; Müşteriler › açık hesap tahsilatında da aynı soru). Ödeme türleri'nde segment "Telefondan" / "POS’tan", altında
  yolun notu; POS'tan alınacak kartın eşleme, araç ya da uygulama eksikse uyarı. Tuzla (Beko) ve Marina (Pavo)
  Telefondan, göç yok (`docs/04-YAZARKASA.md` §10, §10.1, §10.2; `shared/odeme-onay.ts`). **Kafede bakılacak:** iki
  şubede ilk telefon yemek kartı satışında onay penceresi çıkıyor mu, Vazgeç'te adisyon açık kalıyor mu, Evet'te ödeme
  yazılıyor mu (§10.1).
- **29 Kasım 2026: yemek kartı cihaz dışında (telefon uygulaması).** Sahibin isteği: "Yemek kartları iki şube için de
  telden alınıyor, POS'tan değil; sonradan kolayca POS'a geçebileyim." Yönetim › Ödeme türleri'nde yemek kartı başına
  **Tahsilat yolu** (POS cihazı / Telefon); yemek kartında varsayılan telefon, güncellenen kasada da. Telefondan alınan
  yemek kartında yazarkasada kart işlemi başlamaz: Token kabloluda kartın uygulaması cihazda yoksa cihaz yemek kartı
  fişini işlem başlatmadan keser (Token'ın belgesi), yüklüyse ya da Pavo'da ödeme AsilPOS'a yazılır, fiş cihazdan ayrıca
  kesilir. Gün sonunda satır "Telefondaki uygulamanın toplamı" der. Z ve ladmin paketi değişmedi
  (`docs/04-YAZARKASA.md` §10). **Kafede bakılacak:** Marina'da ilk telefon yemek kartı satışı (§10.1); basılı gün sonu
  rehberi yeniden basılmalı (adım "Yemek kartlarının gün toplamını alın").
- **29 Kasım 2026: sitede açılan yeni ürün kasaya bir iki dakikada gelir** (menü yönetimi tasarımının A4 adımının
  çekirdeği). Sahibin sözü: "ladmin'den ürün ekleyince yansımadı AsilPOS'a; … anlık yansısın". Yeni ürün yalnız herkese
  açık listeden oluşur; CDN'deki liste eskiyse 15 dakikalık yoklamaya kalıyordu (1-17 dk). Herkese açık menü kasanın
  şubesiyle (`?branch=`) okunur; sinyalin değişen `menu` işareti eşitlemeyi işarete bağlı adresle (`&m=<işaret>`,
  ETag'siz) yaptırır, elle "Siteyle eşitle" `&m=<zaman>` ile; `cdnStale` yeni ürünü de sayar (2 dk sonra bir kez, aynı
  kalemler için bir kez). Gün açıkken en geç ~1,5 dk. Kural 6'nın metni netleşti, yeni istisna yok
  (`docs/03-ENTEGRASYON.md` §2 "Şube", §2.1, §5; `tests/menu-yeni-urun.test.ts`). Marina'da artık Tuzla'da tükenen ürün
  "CDN bayat" sayılmaz. **Kalan (tasarımın A4'ü):** "Menüyü yenile" düğmesi (`POST /api/sync/menu/refresh`), panele
  derin bağlantılar, açılış verisinde `branchId`; C3 (`ext_removed_at`), `homeBranch` ve Tükendi notu ayrı adımlar.
  **Canlıda bakılacak:** sitenin `SITE_BRANCHES`'inde kasanın şubesi yoksa kasa herkese açık menüyü şubesiz okur ve
  günlüğe "site herkese açık menüde şubeyi tanımadı" yazar.
- **29 Kasım 2026: paket servis anahtarları Asil yönetim panelinden gelir, bağlantı kurulunca platform kendiliğinden
  açılır.** Sahibin sözü: "ladmin üzerinden yazalım, bağlantı kursun, otomatik yansısın" ve "API'sini girer girmez
  aktifleştir". Trendyol Go ve Yemeksepeti bilgileri panelde Şube ayarları › Paket servis bağlantıları'na girilir; kasa
  10 dakikalık bağlantı sorusunun yanıtından alır (yeni düzenli istek yok), platforma tek ve yan etkisiz istekle sınar
  (Trendyol Go: yoklamanın ilk isteği; Yemeksepeti: middleware'e giriş), sınama geçince platformu bir kez kendiliğinden
  açar; kasada elle kapatılan platform aynı değerlerle yeniden açılmaz. Neden kasada Paket platformları'nda ve Bağlantı
  bilgileri'nde yazar, panele `psurum` ve `pdurum` ile gider (yalnız sabit kodlar). Bağlantı bilgileri'nde "Panelden
  şimdi al" (yalnız patron, en sık 30 sn). Eski kural ("modu açmak sahibin kararı") panelden gelen anahtar için
  değişti; AsilPOS Uzaktan'dan (Vercel) gelen anahtar eskisi gibi platformu açmaz, kapatmak kasada her zaman mümkün.
  `docs/03-ENTEGRASYON.md` §4b "Paket servis bağlantıları", `docs/PAKET-PLATFORMLARI.md` "Anahtarlar Asil yönetim
  panelinden", `tests/platform-anahtar-panel.test.ts`. Panel payı: lafmaliyet #209 (panel önce yayına girer).

- **29 Kasım 2026: yazarkasada eşlenmemiş KDV oranı cihazdan kendiliğinden eşlenir, kısım yoksa ne yapılacağı yazar.**
  Sahibin bildirimi (Tuzla Köşk, Token kablolu): %20'li ürün satılırken "Cihazda %20 KDV kısmı eşlenmemiş". Satışta
  eşlenmemiş (ya da cihazla çelişen) oran için cihazın kısımları okunur (en sık 60 sn'de bir), oranı tutan kısım
  eşlemeye ve denetime yazılır, satış sürer; kısım yoksa sepet gitmez ve ileti cihazın kısımlarını sayar. Oran tek
  yardımcıdan (`kisimOrani`: ×100, tam yüzde ve "20.00"; bilinmeyen null). Yazarkasa POS kartı cihazın kısımlarını ve
  menünün her oranını gösterir, "Cihazdan yeniden oku" ve "Kurulumu yap" kartta; uyarı Genel bakış'ta ve Ürünler
  formunda. Pavo'da %0/%1'li ürün önceden uyarılır; POS'tan alınan yemek kartının uygulaması cihazda yoksa sepet gitmez
  (`docs/04-YAZARKASA.md` §9.4, §8.2).

- **30 Kasım 2026: ekranlarda "lafmaliyet" ve "ladmin" yerine Asil yönetim paneli yazar** (menü yönetimi planı M-A2,
  lafmaliyet `docs/planlar/menu-yonetimi.md` §9). Sahibin sözü: program başka firmalara da satılacak. Kasa, AsilPOS
  Uzaktan, SSS, telefon bildirimleri, sunucunun ileti ve denetim metinleri ve kurulum notu (BENIOKU) "Asil yönetim
  paneli" der, dar yerde "Asil paneli": kenar çubuğu "Site ve Asil paneli" (sayfa başlığı "Site ve Asil yönetim
  paneli"), Raporlar sekmesi "Asil paneline aktarım" (günün panele gidip gitmediğini gösterir), "Asil panelindeki
  personel", "Gün sonu Asil yönetim paneline gitmedi". Kasa açılışının hesabı "Yönetim konsolu" ("Yönetim konsolu
  doğrulaması bekliyor"); sitenin kendi paneli "sitenin paneli", site kartları "Site · menü". "AP" kısaltması
  kullanılmaz. Değişmeyenler: ortam değişkenleri (`LAFMALIYET_*`), kod adları, `sync_state` anahtarları, bildirim türü ve
  SSS kimliği `lafmaliyet`, denetim türleri `sync.lafmaliyet_*`, alan adı; günlük satırları. Koruma: e2e taraması
  görünen yazıda (`code` hariç; adres ve `LAFMALIYET_URL` gibi kimlikler sayılmaz) eski adı hata sayar
  (`e2e/lib.mjs` `oldNameTexts`), birim testi yetki, ayar ve SSS metinlerini denetler (`tests/asil-paneli-adi.test.ts`).

- **30 Kasım 2026: ürünlerin site kimliği ayrı sütunda (`products.site_menu_id`); menünün panelden alınmasına hazırlık**
  (lafmaliyet `docs/planlar/kasa-menu-panelden.md` §4.1, adım K1). Davranış aynı: kasada, sitede ve panelde görünen
  hiçbir şey değişmedi. Göç 0028 üç boş sütun (`site_menu_id`, `ext_rev`, `ext_removed_at`) ve dolu `site_menu_id` için
  tekil dizin ekler; kurulu kasada sütunu sunucu açılışı doldurur (`server/db/site-kimligi.ts`: siteden gelen üründe
  boşsa `ext_id`; ikinci açılışta yazacak satır yok). Online sipariş kalemi, adisyon kaleminin `extProductId`'si, Tükendi
  yazımı ve giden kutusu, gün sonu satırı, maliyet, ek kimlikleri, seçenek profili ve satış adı çakışması artık bu
  sütunu okur; site eşitlemesi sütunu yazar, kimliği başka kaynaktan bir ürün taşıyorsa ikizini açmaz. `extSource`
  `'panel'` değerini de alabilir (henüz hiçbir kod yazmaz). `ext_rev` ve `ext_removed_at` yalnız sütun. Ürün verisine
  eklenen `siteMenuId` alanı kasanın açılış verisiyle birlikte AsilPOS Uzaktan'a giden özete de girer (yalnız ekleme,
  değeri `extId` ile aynı; güncellemeden sonraki ilk özette açık Uzaktan oturumları açılış verisini bir kez yeniden
  çeker); siteye ve panele giden gövdeler aynı. Belge: `docs/03-ENTEGRASYON.md` §1 ve §2.2 "Site kimliği"; test:
  `tests/urun-kaynagi.test.ts` (açılıştaki doldurmanın yeri ve sırası da burada denetlenir). Geri alma: squash geri
  alınır, sütunlar boş ve zararsız kalır (eski sürüm okumaz).

- **30 Kasım 2026: kasa menüyü Asil yönetim panelinden de alır; panel menü eşitlemesi ve geçiş dönemi (`karma` kipi)**
  (lafmaliyet `docs/planlar/kasa-menu-panelden.md` §3, §4, §5.1, adım K2; panelin ucu lafmaliyet#231). **Kip bugün her
  şubede `site` ve panelde değiştirilemiyor: canlı kasalarda hiçbir şey değişmez, panelin menü ucuna tek istek gitmez**
  (`tests/panel-menu-kip.test.ts` istek sayacıyla). `server/sync/panel-menu.ts`: imzalı, koşullu
  `GET /api/panel/pos/menu`; zarf ve kalem doğrulaması (bozuk kalem atlanır, sıfır fiyat ve geçersiz KDV yazılmaz);
  kaynağı `panel` olan ürünler tek işlemde eklenir ve güncellenir, yalnız değişen satır yazılır, ürün silinmez
  (`ext_removed_at`), kasanın alanlarına ve açık adisyona dokunulmaz. Kip bağlantı sorusunun yanıtındaki `menu`
  alanından öğrenilir: `karma` gün kapalıyken ve yedekten sonra, `site`ye dönüş hemen; `panel` kipi, tanınmayan değer,
  alanı olmayan yanıt, 404 ve bağlantısız kasa kipi oynatmaz. Tetik: bağlantı yanıtının işareti (10 dk), gün açılışı,
  yeniden başlama, şubenin fiyat anı; kendi zamanlayıcısı yok (AGENTS.md kural 6). `karma`da siteye bağlı kalem için
  panel eşitlemesi ürün açmaz, siteden gelene dokunmaz. Panelden gelen ürünün adı, fiyatı, KDV'si, kategorisi, görseli ve
  kaldırılması kasada ve Uzaktan'da kapalı (409 `synced_field`); Tükendi ve Gizle kasanın. Yönetim › Site ve Asil
  paneli'nde "Asil yönetim paneli · menü" kartı; Yönetim › Ürünler'de kaynak "Panelden". Göç yok. Belge:
  `docs/03-ENTEGRASYON.md` §4e. Geri alma: panelde kip `site`; gerekirse squash geri alınır.

- **30 Kasım 2026: kaldırılan ürün kasadan kalkar; "Kaldırılanlar", "Menüyü yenile", Tuzla Tükendi notu, panel kartına
  bağlantı** (lafmaliyet `docs/planlar/kasa-menu-panelden.md` §11.1 K8; menü yönetimi M-C3, M-A4'ün kalanı). Şubenin
  menüsünden kaldırılan ürün (`products.ext_removed_at`) satış ekranında, aramada, Tükenenler'de, yönetim çubuğunun
  sayacında ve Uzaktan'ın Menü listesinde görünmez, kasada yeni kaleme eklenmez (409 `removed`), kasadan satışa açılmaz;
  Yönetim › Ürünler'de "Kaldırılanlar" sekmesinde durur. Site eşitlemesi imzalı okumanın `listed: false`'unu (site S3:
  kalem bu şubenin menüsünde değil; Marina'nın Tükenenler'ini dolduran Tuzla ürünleri buradan çıkar), `archived`'ını (site
  S4 gelince) ve eksiksiz listede hiç olmayan kalemi (sitede silindi) kaldırma sayar; eksik ya da bozuk listede ve imzalı
  okuma alınamazken kaldırma yok; alanları göndermeyen eski sitede yalnız sitede silinen kalemin ürünü kaldırılır (menü
  yönetimi §6.5). `panel` kipinde site eşitlemesi dar kalır (K4): ürün kaldırmaz, eski site ürünlerine dokunmaz.
  Kaldırılmış porsiyonlu üründe kalem iptali ve porsiyon doldurma ürünü satışa açmaz. "Menüyü yenile"
  (`POST /api/sync/menu/refresh`) satış ekranının İşlemler menüsünde ve Yönetim › Ürünler'de, her kullanıcıya, sunucuda
  30 sn'de bir, gün kapalıyken de, denetim kaydıyla; `karma`da ve `panel`de panelin menüsünü de çeker; açılış verisinde
  `menuYenile` yalnız true iken. Tuzla notu: sitenin `homeBranch`'ı açılış verisine `anaSube` olarak girer; Tuzla'da Tükenenler ve
  Uzaktan'ın Menü'sü "uygulamada ve webde de satılmaz" der, bildirim "kasada, uygulamada ve webde", Marina'da "yalnız
  Marina". Ürün satırında ve hızlı bakışta "Asil yönetim panelinde aç" (`?kalem=<extId>` ya da `?site=<site kimliği>`,
  `&sube=`): panel bu sorguları okuyana dek (panelin A3 adımı) panelin Ürünler listesini açar. K2 notu (c): panel
  eşitlemesi değişmeyen ya da menüden kalkan üründe kategori açmaz. S3b notu: internetsizken kuyruğa giren "Satışa aç" 409
  `not_listed` alınca ürün kasada da kapanır (siteden gelende kaldırılır), not "Bu ürün bu şubenin menüsünde değil;
  Asil yönetim panelinden eklenir"; internet varken aynı yanıt bu metinle 409. K4b (K4 doğrulamasının üç küçük
  bulgusu, yalnız `panel` kipindeki kasada etkili): (1) panel bağlantısı kopukken kayıttaki kip `panel` ise panel
  ürünleri kasada kilitli kalır (`panelUrunleriKasada`); (2) "Panele geçişi dene"de boş ya da kısmen bozuk site okuması
  okunamadı sayılır (kapalı ürün eski site ürünü sayılmaz, engeller); (3) otomatik menü eşitlemesi kapalı kasada geri
  dönüşten sonra kart "Şimdi eşitle"yi önerir. Göç yok (sütun K1'de). Belge:
  `docs/03-ENTEGRASYON.md` §2.2 "Kaldırılan ürün", "Tuzla Tükendi notu", "Menüyü yenile", "Asil yönetim panelinde aç";
  test `tests/menuden-kaldirilan.test.ts`. Geri alma: squash geri alınır; sütun dolu kalır, eski sürüm okumaz (ürünler
  bugünkü gibi gri "Sitede satışta değil" görünür).
- **30 Kasım 2026: panele geçiş: kuru çalıştırma raporu, yeniden etiketleme, yedek ve geri dönüş** (lafmaliyet
  `docs/planlar/kasa-menu-panelden.md` §5.2–5.4, adım K4). **Kasa `panel` kipine kendiliğinden geçmez; varsayılan kip
  değişmedi (iki şubede `site`), bu sürüm kurulunca hiçbir kasada görünen bir şey değişmez.** Yönetim › Site ve Asil
  paneli › "Asil yönetim paneli · menü" › "Panele geçiş" (yalnız `karma`da ve `panel`de, yalnız patron ve yönetici):
  "Panele geçişi dene" panelin listesinin tamamını kasanın ürünleriyle site kimliğiyle karşılaştırır ve hiçbir şey
  yazmadan rapor verir (eşleşen, alan farkı, kasada var panelde yok, çakışan, eski site ürünü, panelde var kasada yok,
  yerel; engelleyenler: fiyat ve KDV farkı, satıştaki eşleşmeyen site ürünü, kasada kapalı (Tükendi) ama sitenin
  menüsünde duran eşleşmeyen site ürünü, çakışan, bozuk ya da eksik liste; eski site ürünü yalnız kasada kapalı ve
  sitenin imzalı menüsünden düşmüşse sayılır, okuma düğmeyle bir kez, okunamazsa kapalı ürün engeller); özeti
  panelin `POST /api/panel/pos/menu/rapor` ucuna gider (P6'da açılır; yokken 404 yutulur, rapor yalnız kasada). "Panele
  geç" yalnız panel `panel` isterken, gün kapalıyken ve engelleyen yokken: adlı yedek (`panele-gecis-oncesi`), sonra tek
  işlemde yeniden etiketleme (site ürünü `extSource = 'panel'`, `extId` panelin kimliği; satır, kimlik, site kimliği,
  adisyon kalemleri ve Z aynı), eski site ürünleri `ext_removed_at`, olağan panel eşitlemesi, kip `panel`. `panel`
  kipinde site eşitlemesi daralır (karar kayıttaki kipten: panel bağlantısı kalksa da dar kalır, kart sorunu söyler):
  yalnız seçenek grupları ve site kimliği olan ürünlerin Satışta bilgisi; ürün açılmaz, ad ve fiyat yazılmaz. Geri dönüş
  ters etiketlemedir: kasada "Menüyü yeniden siteden al" hemen (kip `karma`; bağlantısız da), panel `karma` derse gün
  kapanınca yedekle, `site` derse hemen; ardından site menüsü gün açıkken hemen, gece dönüldüyse gün açılınca bir kez
  (gece siteye istek yok). K2 notu (b) kapandı: kip `site` iken panelden gelmiş ürünün adı, fiyatı ve kaldırılması
  kasada (Yönetim › Ürünler) açılır; Uzaktan'ın Menü düzeni kaynağı dolu ürünü zaten listelemez. Göç yok. Belge: `docs/03-ENTEGRASYON.md` §4f (yedekten geri
  yükleme yolu dahil); test: `tests/panel-gecisi.test.ts` (gerçek menüyle ve satışlı kapanmış günle geçiş ve geri
  dönüşte ürün sayısı, kimlikler, adisyon kalemleri, Z, Ciro ve Ürünler raporu ve gün sonu gövdesi aynı; engelleyen
  satırda geçiş yok, yedek yok; kuru çalıştırma hiçbir şey yazmaz; kasa kendiliğinden geçmez). Geri alma: kasada "Menüyü
  yeniden siteden al" (ters etiketleme) ya da yedek; gerekirse squash geri alınır (kip `panel`deki kasada önce geri
  dönülür). **Kalan:** (1) kip `panel`deyken eski sürüme inmenin engellenmesi MO-51a ile yapıldı (0.4.1, yukarıda).
  Birleşince güncelleyici, Merkez, Uzaktan ve kurulum dosyaları bunu denetler; ama koruma, kipin uygulanışını değiştiren
  PR'ların `MENU_KIP_SEVIYESI`'yi artırmasına dayanır ve 0.4.1'den önceki kurulum dosyasını kapsamaz. GEÇİŞ Marina'dan
  önce kural yine: eski sürüme inmeden önce "Menüyü yeniden siteden al". (2) **Sahibe soru:**
  tasarım §5.2 acil geri dönüşü "patron PIN'iyle" ister; bu sürümde "Panele geç" ve "Menüyü yeniden siteden al"
  `senkron.yonet` (varsayılanda patron ve yönetici) ve onay penceresiyle, ayrı patron PIN adımı yok. Sahip patron PIN'i
  isterse uçlara `approverPin` ve yalnız patron kuralı eklenir. (3) Geçiş gerçek kasa yedeğinin kopyasında denenmedi
  (test kurulum verisindeki gerçek site menüsüyle); panelin rapor ucu ve geçiş ekranı P6.

- **1 Aralık 2026: kasa paneldeki menü değişikliğini hızlı öğrenir: tetik A ve B** (lafmaliyet
  `docs/planlar/kasa-menu-panelden.md` §3.5, §11.1 K3). **Kip `site` iken (bugün her şube) hiçbir şey değişmez.** Kip
  `karma` ya da `panel` iken kasa panelin menü ucunu bağlantı sorusunu (en geç 10 dk) beklemeden çeker: (A) sitenin sürüm
  sinyalindeki `panel` işareti değişince (site S1, laffogato #306: canlıda, alanı yayıyor; sinyal bu kiplerde gün açıkken
  sipariş ve karaoke kapalı olsa da okunur), (B) AsilPOS Uzaktan'a canlı özet itmesinin yanıtındaki `menu` işareti yeni
  olunca. Bulutta yeni uç `POST /api/uzaktan/menu-isareti {sube, isaret}` (`api/_menu-isareti.ts`; yalnız
  `ASILPOS_UZAKTAN_PANEL_SECRET` ile imzalı, kasanın anahtarı 403, anahtar yoksa 503 ve hiçbir şey yazmaz; değer sürüm
  hash'inde `menu:<şube>`); kasa itmede şubesini söyler (`menuSube`), bulut alanı itmenin var olan HMGET'ine ekler:
  **Upstash komut sayısı değişmez** (`tests/uzaktan-kota.test.ts` değişmeden yeşil). İşaret başına bir kez, koşullu;
  aynı değişikliği getiren A ve B tek çekim; 60 sn'lik aralık içinde gelen tetik bekler; başarısız çekim tetikle yeniden
  denenmez (bağlantı sorusu bugünkü gibi yeniden dener). Eski site, eski bulut, eski panel: bugünkü gibi. K2 notu (a)
  kapandı: AGENTS.md kural 6'daki A ve B artık kodda (alan gelmezse yalnız bağlantı sorusu). Göç yok. Belge:
  `docs/03-ENTEGRASYON.md` §2.3 ve §4e "İstek ve tetik", `docs/07-UZAKTAN-ERISIM.md` §4 "Menü işareti"; test:
  `tests/panel-menu-tetik.test.ts`, `tests/uzaktan-menu-isareti.test.ts`. Geri alma: squash geri alınır (kasa ve bulut
  aynı derlemede; panel 404'ü yutar, `menu:<şube>` alanları zararsız durur). **Kalan:** (1) **Sahipte / ana oturumda:**
  tetik B için Vercel'in `lafpos` ve Asil yönetim paneli projelerine aynı değerle `ASILPOS_UZAKTAN_PANEL_SECRET` (en az 32
  karakter, kasa anahtarlarından farklı; okunabilir türde, "sensitive" değil). Girilmezse B kapalı kalır, A ve bağlantı
  sorusu sürer. (2) Panelin işaret taşıyıcıları (P4: yazımdan sonra siteye `POST /api/panel/menu/mark`, Uzaktan'a bu uç)
  ayrı PR'dır; o gelmeden A ve B'nin işareti hiç değişmez. (3) Tetikler gerçek kasada ve canlı bulutta denenmedi.

- **30 Kasım 2026: internetsiz çalışma iyileştirmeleri, Patron kıyasında "o saate kadar", POS cihazı yanıt vermiyor**
  (sahip: "internet yokken de çalışır sistem yap mümkünse"; Marina'nın "Dün: satış yok"u; Tuzla'da takılan POS
  cihazı). Kasanın temel işleri zaten internetsiz çalışıyordu; düzeltilenler (`docs/05-KASA-BILGISAYARI.md` §6
  "İnternet yokken ve internet gelince", sahibin okuyacağı "ne çalışır, ne çalışmaz" listesi orada):
  (1) internet yokken ve site ya da paket platformu bağlıyken kalıcı, sakin şerit "İnternet yok: online ve paket
  siparişleri gelmiyor, satış sürüyor" (`src/components/InternetBadge.tsx` `InternetStrip`, `/api/sync/internet`'e
  eklenen `online`); (2) dış ağ hatası 503 ve "İnternet yok: siteye ulaşılamadı, satış sürüyor" (`server/app.ts`), iç
  hata 500; (3) online siparişin aşaması internetsizken kasada uygulanır, sitenin giden kutusuna girer (`order.stage`,
  sipariş başına tek kayıt), internet gelince bir kez ve son durumla gider, sitenin reddi cihazlarda uyarı ve denetim
  kaydı (`online.stage_rejected`) olur; gönderim sürerken basılan aşama da son durumla gider, sitede iptal edilmiş
  siparişin (site `409, order: null` ve `closed` listesinde iptal ya da iade) aşaması ret sayılır (`docs/03-ENTEGRASYON.md` §2.3); (4) saat son gün sonundan ya da tarihi son iş
  gününden gerideyse gün açılmaz (`server/services/days.ts` `assertClockAhead`, 409 `clock_behind`); (5) internetsizken
  görsel indirilmez (404), porsiyonla açılan ürün kuyruğa girer (önceden 502 alıp açılmıyordu), kasa farkı ve "gün sonu
  gitmedi" bildirimleri kuyrukta öncelikli (düşerse denetim kaydı `bildirim.dustu`); (6) Patron kıyasında o saate kadar
  boş ama gün sonunda satışı olan gün "14:30'a kadar satış yoktu · gün sonu ₺X" der (saat saat bilinen günde
  "14:00'e kadar"; `src/lib/compareText.ts`; hesap aynı); (7) POS cihazı ya da Token köprüsü yanıt vermiyorsa ödeme penceresi "POS cihazını kapatıp açın, sonra Yeniden
  dene" der (`shared/pos-yonlendirme.ts`; Token X bulutuna ulaşılamadığında, yani internette, demez; KDV kısmı koruması
  değişmedi). Göç yok. Test:
  `tests/internetsiz-calisma.test.ts`. Geri alma: squash geri alınır; kuyrukta kalmış `order.stage` kaydını eski sürüm
  Satışta yazımı sanıp düşürür (aşama siteye gitmez, zararsız).

- **1 Aralık 2026: Uzaktan'da şube şube son sipariş ve gün sonu saati (UZ2, PR açık; birleşmedi).** Sahibin isteği (30 Kas
  22:50 ve 23:04): "Uzaktan yönetimde kasa gün sonu ne zaman alındı görebileyim", "bir yerde son alınan sipariş saatini de
  göster". Her şubenin satırının altında tek küçük satır: "Son sipariş 22:41 · Gün sonu: 23:12 · Z 3" (gün açıksa "Gün açık ·
  19:05'ten beri", altında önceki gün sonu; bugün sipariş yoksa "Bugün sipariş yok"; saatler İstanbul saatiyle, bugünse yalnız
  saat). Kasa uzun süredir veri göndermediyse "Kafeden son veri 22:50 · bilgi eski olabilir". Görünür yerler: Patron paneli
  (tek şube, kasada da), Patron paneli "Tümü" (iki şube iki satır), Uzaktan yönetim (kasa kartı; "Tümü"de şube seçtiren
  ekranda iki satır). Veri kasanın zaten ittiği özetten: `patronLive`'a yalnız ekleme `lastOrderAt` (iptal sayılmaz, online ve
  platform siparişi kapanınca sayılır, dakikaya yuvarlı), `openSince`, `lastDayClose`; bulut itmede sürüm kaydına `g`
  olarak çıkarır (ek komut yok), "Tümü" yanıtına `gun` girer. Yeni düzenli istek ve itme sıklığı değişikliği yok. Eski kasa
  alanları göndermez (yalnız bildiği parça görünür), eski Uzaktan alanı atar. Göç yok. Test: `tests/gun-durumu.test.ts`,
  `tests/gun-durumu-kasa.test.ts`, `tests/uzaktan-sube.test.ts`. Ayrıntı: `docs/UZAKTAN-YONETIM.md` "Son sipariş ve gün
  sonu saati", `docs/07-UZAKTAN-ERISIM.md` §4 "Şube seçimi ve Tümü". Geri alma: squash geri alınır; kasa ve bulutta alan
  yalnız ekleme olduğundan eski sürümle birlikte çalışır.

## 1. Kafede ilk kurulumda bakılacaklar (sahibin ya da kafedeki birinin)

Kod hazır ve denendi; aşağıdakiler yalnız gerçek cihaz ve gerçek internetle görülür.

- **Paket servis anahtarları panelden (29 Kasım 2026): ilk gerçek deneme Trendyol Go Yemek ile Tuzla'da.** Bugüne dek
  yalnız sahte sunucuyla denendi; gerçek Trendyol'a hiç istek atılmadı. Sıra: Tuzla'nın kasası bu sürümde ve panel
  payı yayında olmalı; panelde Tuzla › Şube ayarları › Paket servis bağlantıları'na Trendyol satıcı no, API anahtarı
  ve gizli anahtar girilir; kasada Yönetim › Bağlantı bilgileri › Trendyol Go kartında "Panelden şimdi al"a basılır
  (ya da 10 dakika beklenir). Bakılacaklar: (1) kart "Kaynak: Asil yönetim paneli" ve "Bağlantı sınandı, platform
  açık" diyor mu; (2) Paket platformları'nda Trendyol Go Canlı ve rozet "Bağlı" oldu mu (ilk yoklama 20 saniyede);
  (3) panelde şubenin kartı en geç 10 dakika sonra "Kasa aldı · bağlantı kuruldu, platform açık" diyor mu;
  (4) Trendyol satıcı panelinden bir test siparişi kasaya düşüyor, zil çalıyor mu; (5) bilerek yanlış gizli anahtar
  girilince kasa "Trendyol Go bu bilgileri kabul etmedi" diyor ve platform kapalı kalıyor mu (Trendyol'un yanlış
  anahtara 401 mi başka kod mu döndüğü ilk kez burada görülecek; 401 ve 403 dışındaki kod "beklenmeyen yanıt" diye
  görünür); (6) platform kasada kapatılınca 10 dakika sonra kendiliğinden açılmıyor mu. Yemeksepeti'nde sınama yalnız
  kullanıcı adı ve parolayı doğrular: restoranın POS kimliği ve aktarıcı ilk gerçek siparişte görülür.
  **Dikkat:** panel eski sürüme döndürülürse yanıtta `platform` bölümü olmaz; kasalar bunu "silindi" sayar, panelden
  gelen değerleri bırakır ve başka değeri olmayan Canlı platformu kapatır (panel yeniden ileri alınınca kendiliğinden
  açılır).
- **İlk kurulum:** AsilPOS-Kurulum.exe (ya da sitede İndir) ile kurulum; Yönetim › Bağlantı bilgileri › "Hazır
  satırları yapıştır"a bağlantı satırları (aşağıda; "deneme bittikten sonra" notlu satırlar o an atlanır). Genel
  bakış'taki Kurulum kartı adımları sırayla gösterir. İlk gerçek Windows'ta bakılacak: kaydedince bekçinin sunucuyu
  birkaç saniyede yeniden başlattığı ve ekranın "yeni bilgilerle açıldı" dediği.
- **Tuzla'da ilk %20'li satış (29 Kasım 2026):** Yönetim › Yazarkasa POS › "KDV oranı → cihazdaki kısım" kartında
  "Cihazın bildirdiği kısımlar" listesine bakın (cihaz bağlıyken; boşsa "Cihazdan yeniden oku"). %20'li kısım yoksa
  ya da %18 görünüyorsa Token yetkili servisine %20 KDV'li kısım tanımlatın; sonra "Cihazdan yeniden oku" (ya da ilk
  %20'li satış) kendiliğinden eşler, kartta %20 "Eşli" olmalı ve denetim kaydında "%20 KDV → kısım N, cihazın
  kısımlarından eşlendi" görünmeli. Küçük bir %20'li satışta cihaz fişinde KDV %20 yazmalı. Listede %20 varken eşlenmiyorsa
  kısmın oranı tanınmayan biçimde geliyordur ("oran okunamadı: …" yazar): o değeri bildirin.
- **Pavo:** Yönetim › Yazarkasa POS › Pavo › "Cihazı ağda ara" (ya da IP), seri no, Kaydet, Eşleştir; küçük bir
  deneme satışı ve "Cihazın son yanıtları". Ağda aramanın gerçek N86'yı bulduğu ilk kurulumda görülür.
- **Fiş yazıcısı:** yazıcı USB ile takılı ve sürücüsü kurulu; kasa ekranını kapatıp açınca Ayarlar ve yedek › Fiş
  yazıcısı'nda listelenmeli ve "Fiş buradan" yazmalı; "Deneme fişi yazdır" kasa bilgisayarında basılınca kâğıt çıkmalı.
  28 Kasım 2026'dan beri: Yazarkasa POS › "Kurulumu yap"ın son adımı "Fiş yazıcısı" yazıcıyı adıyla göstermeli, adımın
  altındaki "Deneme fişi yazdır" kâğıt çıkarmalı (kodda ve CI'da denendi, gerçek kâğıt çıkışı yalnız kafede görülür).
  Kasa açıkken bilgisayara yeni bir yazıcı kurulunca (Windows'un yazıcı listesine eklenince) yarım dakika içinde Ayarlar
  ve yedek › Fiş yazıcısı'nda görünmeli, "Son bildirim" yenilenmeli ve kasa programının günlüğünde `yazicilar degisti:
  yeniden bildiriliyor` olmalı (bekçi sürümü 9). Zaten kurulu yazıcıyı aynı girişe çıkarıp takmak listeyi değiştirmez
  (Windows yazıcı kaydını tutar): "Son bildirim" yenilenmez, bu beklenen durumdur. Windows CI bunu
  yönetici hesabında dener; kafedeki standart kullanıcı hesabında yazıcı kaydı okunamazsa günlükte bir kez `yazici
  listesi okunamadi` yazar, liste eskisi gibi kasa açılırken yenilenir.
- **Şimdi güncelle:** bu sürümden sonraki ilk yayında Ayarlar ve yedek › Sürüm ve güncelleme › "Şimdi güncelle";
  gün kapalıyken bir dakika içinde kurulup "Yeni sürüm kuruldu · Yenile" demeli.
- **Sorusuz kurulum dosyası (28 Kasım 2026):** ilk gerçek Windows'ta pencereli kurulumda Windows'un izin sorusundan
  sonra soru çıkmamalı; bitince kasa ekranı açılıp kurulum penceresi kapanmalı. CI yalnız sessiz kipi dener. Kurulum
  dosyası iki kez art arda açılırsa ikincisi "başka bir AsilPOS kurulumu sürüyor" demeli.
- **Siteden kurulum çalışan kasada (28 Kasım 2026):** Marina'da düzeltme "Şimdi güncelle" ile gelir; kurulum dosyası
  gerekmez. Yine de bir kez çalışan kasada `AsilPOS-Kur.cmd` çalıştırılırsa sonda "kuruldu ve çalışıyor" yazıp pencere
  10 sn'de kendiliğinden kapanmalı. Türkçe Windows'ta görev sorgusunun neden yanıldığı (konsolun UTF-8'i mi) yalnız orada
  görülür: komut isteminde `chcp 65001`, sonra `schtasks /Query /TN "LafPOS Sunucu"` ve `echo %errorlevel%` (0 değilse
  tahmin doğru; kurucu artık bu sonuca dayanmıyor).
- **Denemeyi bitir:** gün sonu, sonra Yönetim › Ayarlar ve yedek › Denemeyi bitir; yedeğin
  `C:\ProgramData\LafPOS\backups`'a yazıldığı ve kapanan hesapların Personel'den yeni PIN'le açıldığı görülür.
  Silinen deneme günleri AsilPOS Uzaktan › Raporlar'dan da birkaç dakikada kalkmalı.
- **İnternet:** kafede interneti kesip bir gün sonu; üst çubukta "İnternet yok · 1 kayıt bekliyor", internet gelince
  "Bekleyenler gönderildi" ve lafmaliyet'te gün bir kez.
- **Uzaktan raporlar:** kafe bağlanınca tarama yaklaşık bir saatte 400 günü iter; Raporlar › Ciro "Geçen ay"
  kafedekiyle aynı olmalı. Upstash › Usage'de günlük komut sayısı izlenir: uzaktan ekranın yoklaması koşullu (özet
  değişmediyse 304, tek küçük okuma), tek ekran gün boyu açıkken (12 saat açık gün, 12 saat gece) ekran ve kasanın
  itmesi günde ~5 bin komut (eskiden ~27 bin; `docs/07-UZAKTAN-ERISIM.md` §4 "Upstash bütçesi"). Merkez nabzı ve
  rapor itmesi bunun üstüne; ilk tam günde toplam bu düzeyde kalmalı.
- **Telefon bildirimi:** Uzaktan › Merkez › Telefon bildirimleri › "Bu telefonda aç" (iPhone'da önce Ana Ekrana
  Ekle); Yönetim › Ağ › "Deneme bildirimi gönder".
- **Bulut yedeği:** ilk gün sonundan sonra Ayarlar ve yedek › Bulut yedeği'nde "Son yedek" dolmalı.
- **Kasa bilgisayarı modu (28 Kasım 2026):** Marina'da kendiliğinden kapalı kalır; sahip isterse Yönetim › Ayarlar ve
  yedek › Kasa bilgisayarı modu'ndan açar. Açılınca bakılacak: duvar kâğıdı ve kilit ekranı gerçek ekranda nasıl görünüyor
  (Windows Home'da kilit ekranı "Uygulanamadı" der), kartta öğeler bir dakika içinde "Uygulandı", ağ kartı ayarı yeniden
  başlatmadan sonra Aygıt Yöneticisi'nde işaretsiz, "Eski hâline döndür" eski duvar kâğıdını geri getiriyor. Marina
  bu sürümden önceki kurulum dosyasıyla kurulduysa kaldırıcısı (`Kaldir.exe`) modu bilmez: kaldırmadan önce "Eski hâline
  döndür".

Kafedeki bağlantı satırları (Yönetim › Bağlantı bilgileri'ne yapıştırılır). **Anahtarlar 21 Kasım 2026'da yenilendi:**
Vercel kayıtlarında kasanın 20 Kasım'daki istekleri siteden ve lafmaliyet'ten 401 almıştı (kasadaki anahtarlar
Vercel'dekilerle uyuşmuyordu), AsilPOS Uzaktan'a imzalı istek hiç gelmemişti. Üç projede anahtar yeniden üretildi
(laffogato ve lafmaliyet `LAFPOS_SYNC_SECRET`, `lafpos` projesi `LAFPOS_CLOUD_SECRET`; lafmaliyet ve `lafpos` projesinde
ad değişikliğinden önceki adlar, yeni kod ikisini de okur; laffogato'da ad bu; üretim yeniden yayımlandı) ve yeni satırlar sahibe dosya olarak verildi (`lafpos-kasa-ayarlari.env`,
21 Kasım). Mac'teki eski `~/Downloads/lafpos-kasa-ayarlari.env`
**geçersiz**. Dosya kaybolursa anahtarlar yeniden üretilir (`scripts/vercel/baglanti-kur.sh --yenile` ya da Vercel'de
elle) ve kasaya yeniden yapıştırılır; Vercel'deki değerler "sensitive", geri okunamaz. Kasa bağlanınca doğrulama: Yönetim
› Genel bakış › Sistem sağlığı ve Site ve lafmaliyet sayfasındaki durum satırları. Çalışan kafede anahtar `--yenile` ile
değil, iki değerli sırayla değiştirilir (27 Kasım 2026 olayı; `docs/07-UZAKTAN-ERISIM.md` §7): yeni değer Uzaktan'da ve
panelde şimdiki, eski değer `_ONCEKI` adıyla; kasalar gece geçer, birkaç gün sonra `_ONCEKI` silinir.

```
LAFMALIYET_URL=https://ladmin.laffogato.net
LAFMALIYET_SYNC_SECRET=...
ASILPOS_CLOUD_URL=https://lafpos.laffogato.net
ASILPOS_CLOUD_SECRET=...
LAFFOGATO_URL=https://laffogato.net        (deneme bittikten sonra)
LAFFOGATO_SYNC_SECRET=...                  (deneme bittikten sonra)
PAVO_URL=https://<cihazın IP adresi>:4567
PAVO_SERIAL=<cihazın seri numarası>
```

- **Satışsız geçiş günü ve Raporlar ipucu (UZ1, 1 Aralık 2026):** Tuzla kasası bu sürümü kurunca AsilPOS Uzaktan'da (ve
  kasanın Raporlar'ında) 28 Kasım ModPOS günüyle, yaklaşık 22.740 TL satışla görünmeli (o gün AsilPOS'ta yalnız geçiş günü
  açıldı: Z 1, kapalı, satış yok; kasa yeni sürümle açılınca raporu bir kez yeniden gönderir, dakikalar içinde). Bakılacaklar:
  (1) Uzaktan › Raporlar › Tarih seç ile 28 Kasım görünüyor mu (MK4-a'dan sonra kaynak etiketi yok), Kasım toplamı o günü içeriyor mu;
  (2) 29 Kasım (ilk satışlı AsilPOS günü) hâlâ AsilPOS'un cirosu mu; (3) (MK4-a ile ipucu kalktı) dönem "Bugün" iken dönem seçicinin
  altında hiçbir geçmiş ipucu ya da "Aralığı aç" düğmesi olmamalı. Z numarası, kasa sayımı ve Asil yönetim paneline giden gün sonu değişmez.
- **Gün sonu e-postası (26 Kasım 2026):** bu sürüm Marina'ya kurulduktan sonraki ilk gün sonunda ladmin'in e-postası
  gün sonundan en geç ~3 dakika sonra (Pavo'nun banka gün sonu bitince) tek e-posta olarak gelmeli; Pavo atlanırsa
  hemen. Gelmezse Yönetim › Entegrasyon'da lafmaliyet satırına ve ladmin › Ayarlar › AsilPOS kartına bakılır. ladmin'de
  gün sonu e-postasını yalnız Kasa › Rapor alıcıları alır (25 Kasım'dan beri).
- **Kapanış saati (25 Kasım 2026):** yeni sürüm Marina'ya kurulunca Yönetim › Ayarlar ve yedek › Gün sonu ve Z ›
  "Kapanış saati hatırlatması" açılıp saat girilir (varsayılan kapalı). Saat girilince patronun telefonuna da
  bildirim gider (Yönetim › Ağ ve uzaktan erişim › Telefon bildirimleri › "Kapanış saati yaklaşınca", varsayılan açık). Merkez'de Marina "Ben gönderince"yse yeni sürüm
  için Merkez › Marina › "Güncellemeyi şimdi gönder".

## 2. Sahibin kararını bekleyenler (sormadan yapılmaz)

- **Personel mesaisi:** 4 Kasım 2026'da sahibin kararıyla kaldırıldı (`docs/02-PLAN.md` "Mesai kaldırıldı"). Yeniden
  istenirse eski tasarım ve tablo (`time_entries`) duruyor; yalnız vardiya kasa sayımı kullanılıyor.
- **Marina şubesi (karar verildi, 21 Kasım 2026):** önce Marina AsilPOS'a geçer, Tuzla ModPOS'ta kalır. Eski kasa
  `marina` ile sürer; panel 27 Kasım'dan beri çok şubeli, şubeyi kasanın anahtarından tanır, başka şubenin anahtarıyla
  gelen gün reddedilir (`wrong_branch`). Marina'nın kasa kaynağı panelde AsilPOS (göç 0099). Tuzla da geçecekse
  Yönetim konsolunda kasa programı AsilPOS yapılır ya da şube "Bilgisayara kur" ile hazırlanır; yeni kasa açılışta
  şubeyi kendisi seçer (`docs/03-ENTEGRASYON.md` §4d).
- **Stok ve reçete düşümü (karar beklemiyor, Asil yönetim panelinde):** sürekli stok şube başına açılır (panel 0.5.0);
  AsilPOS gün sonunun satışları reçeteyle stoktan en eski partiden düşer (panel 0.6.0); kasadan mal girişi 0.30.0'dan
  beri oraya yazar; azalan ve biten malzeme uyarısı ile "Kritik stok" kartı panel 0.41.1'den beri sürekli stoktan gelir
  (kaynak: lafmaliyet `SURUM-NOTLARI.md`). Kasada yapılacak iş yok.
- **Merkez için iki aşamalı giriş:** üye girişi davet kodu, parola ve deneme sınırıyla korunuyor. Telefonda doğrulama
  uygulaması (TOTP) isteğe bağlı eklenebilir; tasarım §4 madde 5'te, sahip isterse yapılır.
- **Kod imzası:** sertifika alınırsa izlenecek yol `docs/05-KASA-BILGISAYARI.md` §2 "Kod imzası"; alınmazsa
  "Yine de çalıştır" anlatımı kalır.
- **Kasa hareketi ladmin'e anında mı (25 Kasım 2026):** harcama ve teslim bugün gün sonu paketiyle (Z'den sonra)
  ladmin'e gider. Sahip "girildiği an gitsin" derse sözleşme değişir: lafmaliyet'te açık günün hareketleri için ayrı
  imzalı uç ve AsilPOS'ta senkron bütçesine (AGENTS.md kural 6) uyan itme gerekir. Sorulmadan yapılmaz.
- **Şube anahtarı kullanılsın mı (27 Kasım 2026):** kod hazır, varsayılan kapalı. Bugün yalnız Marina AsilPOS'ta;
  ikinci şube (Tuzla) AsilPOS'a geçince ya da paket platformları (Trendyol, Yemeksepeti, Getir) şubeye göre açılınca
  her şubeye ayrı anahtar verilmesi önerilir. Adımlar `docs/07-UZAKTAN-ERISIM.md` §6 (Vercel'de bir satır, kasada bir
  alan; birkaç dakika).
- **Vercel planı:** ekip ücretli planda görünüyor (21 Kasım faturası günde ~0,4 $, AsilPOS'un payı çok küçük). Kafe
  bağlanınca bir ay sonra Vercel › Usage ve Upstash › Usage bir kez bakılır.

## 3. Dış bilgi gelince yapılacaklar

- **Pavo bulut kanalı (UniCloud) ve masada ödeme listesi:** Pavo App Token ve belgeleri gelmeden tahmin yürütülmez
  (`docs/04-YAZARKASA.md` §8.4).
- **Yemeksepeti ve Getir canlı denemesi:** platformların verdiği anahtarlar ve test restoranı gerekir
  (`docs/PAKET-PLATFORMLARI.md`); aktarıcılar hazır.

- **1 Aralık 2026: Uzaktan'da bekleyen işlem aynı düğmeyle geri alınır (UZ3, kasa PR `uz3-bekleyen-geri-al`).** Sahip
  Tuzla Köşk'te Matcha Latte'yi Tükendi yaptı; kasa kapalıydı, satır "Bekliyor"da kaldı ve Satışta düğmesi gri oldu
  (geri almanın tek yolu Geçmiş › İptal'di). Artık "son niyet kazanır" (`docs/UZAKTAN-YONETIM.md` "Sahibe kısaca"):
  yeniden basmak kasaya gitmemiş isteği iptal eder, kasa almışsa ters istek kuyruğa girer; Menüyü düzenle'de bekleyen
  kaldırma, düzenleme ve Geri koy için **Geri al**, Kasa'da servis modu ve gün sonu için de. Kapalı düğmelerin nedeni
  telefonda görünen metinle yazılı; KontrolPage'in bozuk cümlesi düzeldi. Aynı adlı iki satır (istek adla eşlenir)
  birbirinin isteğini iptal etmez: paylaşılan istek kuyrukta kalır, yalnız bu satır için ters istek gider. Yalnız Uzaktan (Vercel) değişti: bulut uçları,
  komut biçimi ve kasa değişmedi, eski kasa etkilenmez. Test: `tests/kontrol-arayuz.test.ts`,
  `tests/kontrol-bulut.test.ts`. **Kalan:** canlıda bir kez bakılacak: Tuzla'nın kuyruğundaki üç istek (1 Ara 01:22-01:23;
  Matcha Latte Tükendi ve iki Kaldır) satırlarında artık Geri al ile çekilebilir; kasa 24 saat içinde bağlanmazsa
  onları uygulamaz, reddeder (Geçmiş'te "Süresi doldu").

## 4. Sıradaki geliştirmeler (öneri sırası)

- **ModPOS ürünleri ay ay (30 Kasım 2026, kasa PR `modpos-urunleri-ay-ay`; panel #239 birleşti).** Kasa panelin
  `urunlerAylik`'ini okur, saklar ve Raporlar › Ürünler'de (kasa ve Uzaktan) "Bu ay", "Geçen ay" ve ay içeren aralıkta
  ModPOS ürünlerini ürün ürün gösterir (`docs/03-ENTEGRASYON.md` §4.5). Birleşip kasaya kurulunca canlıda doğrulanacak:
  Tuzla kasası ModPOS dönemini yeniden çeker (panelin işareti ya da ertesi iş günü; beklemeden: Entegrasyon'daki "dönemini çek"
  düğmesi MK4-a ile ekrandan kalktı, çekim yalnız kendiliğinden ya da `POST /api/sync/lafmaliyet/modpos/pull` ile), durum yanıtında `productMonths` 5; lafpos.laffogato.net › Raporlar › Ürünler'de Tuzla için "Geçen
  ay" Ekim listesini, "Bu ay" Kasım (1–28) listesini ve AsilPOS satırlarını ayrı gösterir. Uzaktan'ın görmesi için kasanın
  geçmiş günlerini yeniden itmesi gerekir (kayıt anı değişince kendiliğinden, bir kez). İnceleme düzeltmesi: aralık
  hiçbir ay listesiyle kesişmiyor ama ModPOS günlerine düşüyorsa (liste ayın sonundan önce biter ya da arada listesi
  olmayan ay) dönem bloğunun notu çıkar; kasa ve Uzaktan aynı yanıtı verir.

- **Tuzla'nın geçmiş cirosu (ModPOS): kasada doğrulanacak.** Sahip Tuzla'nın geçiş gününü ladmin'de girdi (29 Kasım 2026
  akşam). lafmaliyet `GET /api/panel/pos/modpos-gunler` geçiş günü girilmiş AsilPOS şubesine geçmiş günleri verir; kasa
  iş günü başına bir kez, panelin ModPOS işareti değişince ve başarısız denemeden 30 dakika sonra (günde en çok 4
  başarısız deneme; henüz denenmemiş yeni işaret bu sınırdan ve 30 dakikadan bağımsız bir kez) kendiliğinden çeker
  (30 Kasım 2026, `docs/03-ENTEGRASYON.md` §4.5); beklemeden çekim için Yönetim ›
  Entegrasyon'daki düğme vardı (MK4-a ile ekrandan kalktı; uç `POST /api/sync/lafmaliyet/modpos/pull` kaldı, `senkron.yonet`). İşaret
  panelin bağlantı yanıtına `modpos.isaret` eklenince çalışır (panel PR'ı ayrı); eklenene dek kasa iş günü başına bir
  kez ve hatada 30 dakikada bir çeker. Canlıda doğrulanacak: Tuzla açıkken panelde içe aktarma yapılınca kasa en geç
  ~11 dakikada (10 dakikalık bağlantı sorusu + dakikalık tur) çeker; Entegrasyon satırında sonraki deneme saati. Hâlâ boşsa bakılacak:
  ladmin Yönetim konsolunda Tuzla'nın kasa programı AsilPOS mu (ModPOS ise uç `days: []` döner), ve ladmin'de o günlerin
  kasa raporu ya da föyü var mı (ladmin › Ayarlar › ModPOS geçmişi içe aktarma).
- **İşletmeye özel logo alanı** (sahip, 29 Kasım 2026): Yönetim › Müşteri ekranı'nda logo yükleme; müşteri ekranı,
  çağrı ekranı ve kasa bilgisayarının duvar kâğıdının ortasında. L'Affogato'nun iki şubesi orijinal yeşil-beyaz L'Af
  logosu; logosuz işletmeye işletme adıyla sade bir varsayılan. Karşılama başlığı, alt satır ve karekod yazısı yine
  düzenlenebilir. Duvar kâğıdı yeşil kalır (yeni turuncu kullanılmaz), köşede küçük Asil Pos işareti ve "Asil Pos"
  yazısı (`scripts/kasa/windows/kurulum/kasa-bilgisayari.ps1`, ASCII + CRLF; işaret `src/lib/imza.ts`). Taslak görsel
  gösterildi, onayı alınmadı. Ürün kartının fotoğrafsız yer tutucusu için bağlanma noktası hazır: `IsletmeLogosu`
  (`src/components/IsletmeLogosu.tsx`; bugün site bağlıyken L'Af, işletmenin yüklediği logo gelince buraya bağlanır, çağıranlar değişmez).
- **Kasa menüyü panelden alır (lafmaliyet `docs/planlar/kasa-menu-panelden.md` §11): kasada sıradaki adımlar K5, K6, K7.**
  K1 (site kimliği sütunu), K2 (panel menü eşitlemesi, `karma` kipi), K3 (tetik A ve B), K4 (panele geçiş) ve K8
  (kaldırılan ürün kasadan kalkar, "Menüyü yenile"; yukarıda) bitti. Kalanlar: (a) panelin "Asil yönetim panelinde aç" bağlantısını ürün kartına
  yönlendirmesi (`/panel/urunler?kalem=` ve `?site=`; panelin işi, A3); (b) **K3 bitti** (1 Aralık: işaret sitenin sürüm
  sinyali ve Uzaktan itmesiyle gelir, yukarıda; panelin P4'ü ve Vercel'de `ASILPOS_UZAKTAN_PANEL_SECRET` bekleniyor); (c) **K4 bitti** (30
  Kasım: panele geçiş, yukarıda; siteye bağlı kalemin site seçenek grupları `panel` kipinde ilk gelişte bağlanır);
  (d) **K6:** görsel (`image`, `imageBase` okunmuyor); (e) **K7:** kasadaki ürün değişikliğinin panele bildirilmesi
  (bugün panelden gelen ürünün adı ve fiyatı kasada kapalı) ve gün sonunda `urunId`: panelden gelen, siteye bağlı
  olmayan ürün gün sonunda adıyla gider; panelde aynı adda başka bir satır varsa eşleşme elle yapılır. Kasanın uyguladığı
  işaret panele yalnız bir sonraki menü isteğinde gider (ayrı istek atılmaz).
- **Tasarımda küçük kalan:** "Kısmen ödendi" pembesi (`--admin-hue-rose`) tehlike kırmızısına yakın; ayrı bir ton seçilebilir.

1. **baslat.cmd güncellemeyle değişmez (bilerek):** kurulum klasöründe durur, otomatik güncelleme yalnız `app\`'i
   değiştirir. Çalışan toplu dosyayı değiştirmek güvenli değil (cmd.exe dosyayı satır satır okur). 21 Kasım'daki Node
   değişimi yeniden denemesi yeni kurulumlarda var; eski kurulumda değişim ertelenirse bir sonraki açılışta tamamlanır.
   Ad değişikliğinde (26 Kasım 2026) de baytları değişmedi: kurulu kasadakinden farklı olsaydı her açılışta "Kurulumu
   yenileyin" uyarısı çıkardı (`tests/asilpos-adi.test.ts` özeti sabitler).
2. **Ad değişikliğinin kalanları (ladmin ile birlikte):** (a) `docs/hesap-sozlesmesi.md` ladmin'deki kopyasıyla bayt
   bayt aynı kaldığı için eski adla duruyor; iki kopya aynı PR serisinde birlikte yeniden adlandırılır, iki depodaki
   SHA-256 sabiti birlikte değişir (ladmin'in ad değişikliği PR'ı bu dosyayı ya dışarıda bırakır ya da aynı baytlarla
   değiştirir). (b) bitti (Main'de olanlar, 27 Kasım). (c) Ayarlar dosyasına yazım eski adla (`shared/pos-env.ts`
   `yazilacakEnvAdi`); bütün kasalar bu sürümü geçince ve eski sürüme dönüş gerekmeyince yeni ada geçer.
3. **Tasarım turu:** dil AsilPOS Keel'e geçti (`DESIGN.md` §0); yeni ekran ve değişiklikler `asilpos-design` kontrol
   listesine uyar. Sırada ekran ekran ince ayar: adisyon ürün karoları, yönetim formları, raporların grafikleri.
4. **Şube başına ayrı kafe anahtarı:** bitti (Main'de olanlar, 27 Kasım); kullanmak sahibin kararı (§2).
5. **Merkez için iki aşamalı giriş (TOTP), tasarım notu (27 Kasım 2026; yapılmadı):** isteğe bağlı, üye başına, varsayılan
   kapalı. Bulut tarafı küçük ve tek yerde (`api/uzaktan.ts` üye girişi): üye kaydına (`UyeKaydi`) isteğe bağlı `t`
   (TOTP sırrı, `ASILPOS_CLOUD_SECRET`'ten türeyen anahtarla AES-GCM şifreli: Redis tek başına sızarsa sır açılmaz).
   `uzaktan/giris` parola tuttuktan sonra kayıtta `t` varsa `kod` ister: yoksa 401 `totp_required`, yanlışsa
   `bad_totp` (IP başına 15 dakikada 8 deneme aynen); RFC 6238, 30 sn, ±1 adım; kullanılan adım
   `${REDIS_ONEKI}totp:<eposta>` (EX 90) ile ikinci kez geçmez. `t`'siz üyenin girişi bugünkü gibi kalır. Uçlar üyenin
   kendi oturumuyla: `uzaktan/iki-adim/baslat` (parolayla; sır 10 dk bekler, yanıtta `otpauth://` adresi, karekod `uqr`),
   `.../onayla` (ilk kodla açar), `.../kapat` (parola ve kodla). **Neden şimdi yapılmadı:** (1) kurulum ekranı gerekir ve
   bugün her üyenin kendi hesabını yönettiği bir yer yok (Uzaktan yönetim › Erişim yalnız sahibin): yeni "Hesabım" yüzeyi
   (karekod, kod doğrulama, kapatma) ve giriş ekranında ikinci adım, `e2e/run.mjs` `ROUTES` ve tasarım turu ister;
   (2) telefon kaybında kurtarma tasarlanmalı: sahip Erişim'de üyenin iki adımını sıfırlar, sahibin kendisi için ortamdan
   tek seferlik yol (ör. `ASILPOS_UYE_IKI_ADIM_SIFIRLA=<eposta>`); (3) canlı Uzaktan girişini değiştirir: bir hata sahibi
   dışarıda bırakır, ayrı bir bağımsız inceleme ister. Sıra: bulut uçları ve testleri → giriş ekranında ikinci adım →
   Hesabım kartı → Erişim'de rozet ve sıfırlama. Örnek: ladmin'in isteğe bağlı iki adımlı girişi (lafmaliyet#154).
6. **Kurulumların kalanları (28 Kasım 2026):** (a) Kurulum dosyasının korumaları (kilit, daha yeni sürümü kurmama,
   `.onInstFailed`, `-ge`): bitti (Main'de olanlar, sorusuz kurulum). (b) Bitti (KK1, 0.26.1): iki kurulum da sunucu
   görevini kapatmadan önce açılışta bir kez çalışan onarım görevini kurar (yarım yer değiştirmeyi geri alır, ana görevi
   açar, kendini siler), kurulum sonunda siler; `baslat.cmd`'ye dokunmaz (`docs/05-KASA-BILGISAYARI.md` "Kurulum
   onarımı"; Windows CI F5c). (c) Görev yokken durdurulan
   sunucu yarıda kalan kurulumdan sonra başlatıcıyla, kurulumu çalıştıran kullanıcı olarak açılır (SYSTEM değil);
   oturum kapanınca durur. Görev yokken çalışan sunucu kafede beklenmiyor.
7. **Kasa açılışının kalanları (28 Kasım 2026):** (a) İnternet yokken sonraya bırakılan doğrulama, ilk gerçek gün
   kapandıktan sonra da hatırlatılır: şerit kalır, kasa ladmin girişiyle şubesine bağlanabilir (bu kaydı yalnız yeni akış
   yazar; Marina'da yok). Canlıya geçtikten sonra bağlanan kasaya ilk personel inmez; PIN'ler kasada verilir. (b) Teslim onayı panele gidemezse yalnız sunucu açılışında bir
   kez yeniden denenir; panel onaysız mührü 24 saatte zaten siler. (c) Gerçek Windows kasasında ve canlı panelle uçtan uca
   denenmedi; e2e yalnız pencerenin durumlarını tarar (sahte yanıtla).
8. **ladmin'de eski günlerin "Kime"si:** lafmaliyet#144 birleşti (25 Kasım 2026). Ondan önce gelmiş alıcılı bir gün
   varsa ladmin "Kime"yi yeniden gönderimde doldurur (`planAsilposRecipientFill`); gerekirse Kasa › Geçmiş günler › Z ›
   "Gönder".
9. **Uzaktan açılış ekranı devri (1 Aralık 2026, e2e kararlılığı):** CI'ın "uzaktan · telefon/koyu · akış:
   locator.waitFor: Timeout 15000ms exceeded" düşmesinin nedeni e2e'nin kimlik adımıydı (`e2e/uzaktan.mjs`
   `identityCheck`): `#acilis[data-asama="kurulum"]` 15 sn beklenirdi. Oturumdan girişe yönlendirme (`App.tsx`
   `Navigate`) sürerken ekranı tutan bileşen yok; o birkaç karelik boşlukta `kapatmayiPlanla`'nın bir kare sonraki
   denetimi index.html'in ekranını kaldırırsa aynı aşamayı React'in eşi (`.acilis--sayfa`) yazar, seçici hiç eşleşmez.
   Üç düşen koşuda da Uzaktan 168 yerine 152 ekran saydı (bir görünüm boyunun 16 ekranı kayıp: kimlik adımı). e2e artık
   kurulum sorusunun gitmesini (olay) bekler ve iki ekrandan hangisi tutuyorsa onu denetler; devir olursa günlüğe
   "not" satırı düşer, takılırsa ileti adımı ve ekranın durumunu yazar. **Uygulama tarafı (2 Aralık 2026, 0.8.1,
   bitti):** `App.tsx`'teki her yönlendirme `Yonlendir`den geçer: `Navigate` yanında `AcilisYonlendirme` ekran açıksa
   yeni ekran takılana dek tutar, kalktıysa hiçbir şey çizmez (`AcilisBekle` gibi ekranı yeniden göstermez; oturum
   kapanınca parlama yok). e2e iki ekranı kabul etmeye devam eder.

## Çalışma kuralları (kısa)

- Her iş ayrı dal ve PR; dal adı `claude/` ile başlamaz; `main`'e doğrudan push yok. CI yeşilse squash ile birleşir
  (kurallar `AGENTS.md` › Git).
- Commit öncesi `npm run typecheck && npm test`; arayüze dokunduysan `npm run build && npm run e2e`
  (`ASILPOS_E2E_CHROME=/opt/pw-browsers/chromium` bulut ortamında).
- CI'ın "denetim" işi 25–29 dk sürer (e2e ~23 dk); süre sınırı 45 dk (30 Kas 2026; 30 dk sınırında iş iptal
  oluyordu). İş iptal olursa önce bir kez yeniden koşturulur. "uzaktan · … · akış" düşmesi 1 Aralık 2026'da giderildi
  (madde 4.9); yine düşerse iletideki adım ve ekran durumu nedeni söyler, yeniden koşturmak yetmez.
- Gizli değer hiçbir dosyaya ve commit'e girmez; `data/` ve `.env` asla.
- Sahip yazılımcı değil: arayüz ve belge dili sade Türkçe; ondan teknik adım istenmez.
