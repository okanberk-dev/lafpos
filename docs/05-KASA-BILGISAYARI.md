# Kasa bilgisayarı: Windows kurulumu, kasa programı

AsilPOS'un sunucusu kafedeki **kasa bilgisayarında** çalışır; kasa ekranı aynı bilgisayarda bir program gibi tam ekran
açık durur (kasa programı: kendi simgesi ve kısayolu, tek pencere, Windows açılınca kendiliğinden; §3 ve §9). Tezgâh tableti, garson telefonları ve bar ekranı aynı sunucuya kafenin ağından bağlanır
(`http://<kasa-ip>:4000`). Ödeme yazarkasa POS'a gider (`docs/04-YAZARKASA.md`), fişler 80 mm yazıcıdan
sessizce çıkar. Neden tek sistem: `docs/06-TEK-SISTEM.md`.

## 1. Gerekenler

| | |
|---|---|
| Bilgisayar | Windows 10/11 (önerilen) ya da macOS; SSD, 8 GB bellek yeter |
| Yazılım | Google Chrome (güncel; yoksa Windows'un Edge'i kullanılır). Kurulum dosyasıyla başka bir şey gerekmez (geliştiricinin git ile kurulumunda Node.js 24 LTS, 22.11 ile 24 arası, ve Git) |
| Fiş yazıcısı | 80 mm termal; Windows'ta **varsayılan yazıcı** yapılır, kağıt 80 mm |
| Para çekmecesi | Yazıcıya bağlı; açılması yazıcı sürücüsünün "belge yazdırılınca çekmeceyi aç" ayarıyla (tarayıcı çekmece açamaz) |
| Ağ | Kasa bilgisayarına sabit IP (modemde DHCP rezervasyonu); tablet ve telefonlar aynı ağda |
| Yazarkasa POS | TokenX Connect bilgileri `.env`'de (kurulum dosyasıyla: Başlat › AsilPOS › AsilPOS ayarları) |

## 2. Kurulum (bir kez)

### Windows: kurulum dosyası (önerilen)

`AsilPOS-Kurulum.exe` GitHub'daki sürüm sayfasından (Releases › Latest; `main`'e her push'ta yayımlanır) bir kez
indirilir; Node, Git ya da komut satırı gerekmez, sahibin adımları README'de ("Windows'a kurulum"). Sonraki
sürümleri kasa kendisi alır (§6). Dosya imzasız olduğu için Windows "Bilgisayarınız korundu" der: **Ek bilgi ›
Yine de çalıştır**. Kurulum yönetici izni ister, başka bir şey sormaz (sayfa yok; §9 "Sorusuz kurulum") ve şunları
yapar:

| | |
|---|---|
| Uygulama | `C:\Program Files\LafPOS`: Node 24 LTS (24.22.3), sunucu, arayüz, kasa kısayolu. Yalnız yöneticiler değiştirir |
| Veri | `C:\ProgramData\LafPOS`: veritabanı, `secret.key`, günlük yedekler (`backups\`), `ayarlar.env`, sunucu günlüğü (`logs\`). Yalnız SYSTEM ve yöneticiler açar |
| Sunucu | Görev Zamanlayıcı'da "LafPOS Sunucu": Windows açılınca SYSTEM olarak, kimse oturum açmasa da; süre sınırı yok, pilde de çalışır. Görev bekçiyi başlatıcıdan açar (`baslat.cmd`, çalışma klasörü kurulum klasörü): otomatik güncelleme bekçiyi 75 koduyla kapatınca başlatıcı onu yeni sürümle yeniden açar, güncelleme Node'u da değiştirdiyse önce `node.yeni`'yi `node`'un yerine koyar. Bekçi (`app\bekci.mjs`) düşen sunucuyu 1-30 sn içinde yeniden başlatır; bekçi düşerse görevin beş dakikalık güvence tetiği yeniden açar. Sunucunun JavaScript belleği sınırlı (`--max-old-space-size`): varsayılan bilgisayarın belleğinin dörtte biri, en az 1024, en çok 4096 MB (8 GB'lık bilgisayarda 2048). Bir sızıntı kasa bilgisayarının belleğini bitirmez, sınıra varan sunucu düşer ve bekçi yeniden açar; taban, uzun dönem raporunun (bir yıl, iki dönem birden) sığması için. Gerekirse `ayarlar.env`'de `ASILPOS_MAX_HEAP_MB` (256-4096; örnek dosyada açıklamalı, yorumlu satır); bekçi seçilen sınırı günlüğe yazar |
| Güvenlik duvarı | TCP 4000 yalnız kafenin ağına ve Tailscale'e (`100.64.0.0/10`) açık |
| Kısayollar | Masaüstünde ve Başlangıç'ta "AsilPOS Kasa" (her kurulumda; Başlangıç'ta yanında kasa bekçisi); Başlat › AsilPOS: kasa, tarayıcıda aç, ayarlar, sunucuyu yeniden başlat, sunucu günlüğü, kurulum notları, kaldır. "AsilPOS Kasa" kasa programını konsolsuz açar (§3). Liste tek yerde (`kurulum-yenile.mjs` `shortcutSpec`): kurulum dosyası, siteden kurulum ve güncelleme aynı betikle yazar (§9) |
| Güç | "Prizdeyken uyku kapalı" (her kurulumda): uyku, hazırda bekletme ve USB'nin seçmeli askıya alınması prizdeyken kapanır (`powercfg`; uyuyan bilgisayara tablet bağlanamaz, uyuyan USB'deki fiş yazıcısı ve dokunmatik ekran kopar). Ağ kartının güç tasarrufu elle kapatılır: Aygıt Yöneticisi › Ağ bağdaştırıcıları › kart › Güç Yönetimi › "Güç tasarrufu için bilgisayarın bu aygıtı kapatmasına izin ver" işaretsiz (BENIOKU'da da yazar). Yeni kurulumda kasa bilgisayarı modu açık başlar ve bunları da yapar (§10) |

- **Ayarlar** (site, lafmaliyet, AsilPOS Uzaktan, Token ve paket platformu anahtarları): programın içinden,
  **Yönetim › Bağlantı bilgileri** (aşağıda). Dosyanın kendisi `C:\ProgramData\LafPOS\ayarlar.env`; Başlat › AsilPOS ›
  AsilPOS ayarları onu Not Defteri'nde de açar. Kaydedince (panelden ya da Ctrl+S) bekçi değişikliği (5 sn'de bir
  bakar) görür ve sunucuyu yeni ayarlarla yeniden başlatır. Pavo'nun adresi ve seri no'su bu dosyada değil, Yönetim ›
  Yazarkasa POS'ta (`docs/04-YAZARKASA.md` §8.1).
  İlk kurulumda site bağlantısı kapalıdır (`LAFFOGATO_URL` satırı yorumlu): AsilPOS siteye hiç bağlanmaz, menü
  kurulumdaki gibi kalır. Açmak için `docs/03-ENTEGRASYON.md` §8 (açılış sırası).
- **Güncelleme:** kendiliğinden (§6). Elle: yeni kurulum dosyasını çalıştırın. Bu bilgisayarda daha yeni bir derleme
  kuruluysa bir şey değiştirmez; aynı anda ikinci kurulum çalışmaz. Gün açıksa sorar (sessiz kurulumda kurmaz), yeni
  sürümü önce yan klasöre (`kurulum.gecici`) açar, sunucuyu durdurur, veritabanını
  `backups\lafpos-guncelleme-<tarih>.db` olarak kopyalar, uygulamayı eskisiyle yer değiştirir (yazılamazsa ya da kurulum
  başka bir yerde yarıda kalırsa eski sürüm döner, sunucu eskisiyle açılır), güncelleme isteğini yazar, sunucuyu başlatıp
  bu sürümle (ya da isteğin hemen getirdiği daha yenisiyle) açıldığını bekler (en çok 2 dk); veri ve ayarlar kalır. **27 Ekim 2026'dan önceki kurulumu güncellerken:** eski `ayarlar.env`'de
  `LAFFOGATO_URL=https://laffogato.net` satırı yorumsuz durur (o günkü örnek dosyadan gelir) ve güncelleme ayar
  dosyasına dokunmaz; site bağlantısı açık kalır. Açılış sırasına (`docs/03-ENTEGRASYON.md` §8) kadar satırı silin
  ya da başına `#` koyun.
- **Kaldırma:** Ayarlar › Uygulamalar › AsilPOS. Görev, güvenlik duvarı kuralı ve kısayollar gider, kasa penceresi ve
  kasa bekçisi kapanır, veri klasörü kalır.
- **Daha önce git ile kurduysanız:** önce `kur.ps1 -Kaldir` ve bilgisayarı yeniden başlatın; eski `data\`'daki
  `lafpos.db`, `lafpos.db-wal` (varsa), `secret.key` ve `uploads\`'ı `C:\ProgramData\LafPOS`'a kopyalayıp
  kurulumu çalıştırın. Veritabanı WAL kipinde: son işlemler `-wal` dosyasında durabilir, onsuz kopya eksik kalır
  (sunucu beş dakikada bir ve düzgün kapanırken bunları ana dosyaya yazar). `secret.key` olmadan eski PIN'ler
  çalışmaz.
- **Kurulum klasörü sabit** (`C:\Program Files\LafPOS`, seçim yok): görev oradaki `node.exe`'yi SYSTEM olarak
  çalıştırır; standart kullanıcının yazabildiği bir klasörde kasiyer hesabı SYSTEM yetkisi alabilirdi.
- **Açılmıyorsa:** imzasız dosyada Windows "Bilgisayarınız korundu" der (Ek bilgi › Yine de çalıştır). Windows
  11'de Akıllı Uygulama Denetimi açıksa imzasız dosyalar (kurulum ve `better_sqlite3.node`) engellenir:
  Windows Güvenliği › Uygulama ve tarayıcı denetimi'nden bakın. Kalıcı çözüm kod imzası (aşağıda).
- **Kod imzası (sertifika alınırsa):** bugün dosya imzasızdır ve "Yine de çalıştır" adımı gerekir. Uyarının hiç
  çıkmaması için bir kod imzalama sertifikası gerekir; en kolayı Microsoft'un **Azure Trusted Signing** hizmeti
  (aylık ücretli, kimlik doğrulaması şirket adına yapılır) ya da bir sertifika sağlayıcısının (Sectigo, DigiCert)
  EV/OV kod imzalama sertifikası (yıllık ücretli, donanım anahtarıyla gelir). Sertifika alınınca yapılacaklar:
  `.github/workflows/windows.yml`'de "Sürümü yayımla"dan önce bir imzalama adımı (Trusted Signing için
  `azure/trusted-signing-action`; anahtarlar depo sırlarına), imzalanacaklar `AsilPOS-Kurulum.exe` ve paketteki
  `node.exe` dışındaki ikililer (`better_sqlite3.node`, Kaldir.exe). İmzalı dosyada SmartScreen itibarı birkaç
  yüz indirmede oluşur; EV sertifika uyarıyı hemen kaldırır.

### Bağlantı bilgileri (Yönetim › Bağlantı bilgileri)

Kurulumdan sonra sahibin dosya açması gerekmez: dış sistemlerin adresleri ve anahtarları programın içinden girilir.
Kod: katalog `shared/baglanti.ts`, dosya yazımı `server/lib/ayar-dosyasi.ts`, uçlar `GET`/`PUT /api/admin/baglanti`,
ekran `src/pages/admin/ConnectionsAdmin.tsx`, testler `tests/baglanti.test.ts` (e2e akışı da yazar).

- **Ne yazılır:** yalnız katalogdaki anahtarlar: lafmaliyet (`LAFMALIYET_URL`, `LAFMALIYET_SYNC_SECRET`), AsilPOS
  Uzaktan (`ASILPOS_CLOUD_URL`, `ASILPOS_CLOUD_SECRET`, isteğe bağlı şube anahtarı `ASILPOS_CLOUD_SUBE_SECRET`;
  `docs/07-UZAKTAN-ERISIM.md` §6), site (`LAFFOGATO_URL`, `LAFFOGATO_SYNC_SECRET`; deneme
  bittikten sonra, `docs/03-ENTEGRASYON.md` §8), Token (`TOKENX_*`, `ASILPOS_PUBLIC_URL`), Yemeksepeti, Getir ve
  Trendyol Go. Bilinmeyen anahtar 400. Adres http(s) olmalı, gizli anahtarın en kısa boyu denetlenir (Uzaktan ve site
  32, webhook 16), boşluk, tırnak ve satır sonu kabul edilmez; boş değer satırı kaldırır.
- **Neden veritabanında değil:** veritabanı buluta yedeklenir ve yedeğin şifresi `ASILPOS_CLOUD_SECRET`'ten türer;
  anahtarlar dosyada kalır, veritabanı dosyası tek başına sızarsa anahtar sızmaz.
- **Yetki:** görmek ayar yetkisiyle (`ayar.yonet`), yazmak yalnız patron (yanlış adrese satış verisi gidebilir).
  Gizli anahtarların değeri hiçbir yanıtta dönmez, yalnız "tanımlı" bilgisi; alan boş gelir, yazılırsa değişir.
  Denetim kaydına `ayar.baglanti` düşer: anahtarların adı ve adreslerin yenisi, gizli değer değil.
- **Dosya:** etkin satır yerinde değişir (aynı anahtarın tekrarı düşer), yoksa örnek dosyadaki yorumlu satırın
  (`# ANAHTAR=`) altına, o da yoksa sona "Yönetim › Bağlantı bilgileri" başlığıyla eklenir. Öbür satırlar, yorumlar,
  BOM ve CRLF korunur; önce geçici dosyaya yazılıp yerine konur. Bekçi dosyanın yerini sunucuya `ASILPOS_AYAR_DOSYASI`
  ile söyler (eski bekçide veri klasöründeki `ayarlar.env`).
- **Yeniden başlama:** bekçi dosyanın değiştiğini görüp sunucuyu yeni ayarlarla açar (birkaç saniye, tabletler bekler).
  Ekran dosya ile çalışan sunucunun ayarları aynı olana dek "AsilPOS yeni bilgilerle yeniden başlıyor" der
  (`pending`), sonra "yeni bilgilerle açıldı".
- **Hazır satırları yapıştır:** sahibe verilen ayar satırları (`asilpos-kasa-ayarlari.env`) olduğu gibi yapıştırılır;
  bilinen anahtarlar tek kayıtta yazılır, `PAVO_URL` ve `PAVO_SERIAL` Pavo'nun ayarına gider, satır sonundaki
  "(deneme bittikten sonra)" gibi notlar düşer, tanınmayan satırlar söylenir.
- Git ile çalışan sunucuda ve tarayıcı demosunda panelden yazılmaz (`.env` elle); e2e sunucusu veri klasöründe bir
  `ayarlar.env` ile açılır (`ASILPOS_AYAR_DOSYASI`).
- **Şube kurulumu kartı** (27 Kasım 2026, salt durum): kasanın şubesi (seçilmediyse neyin beklediği), ladmin'e verilmeyi
  bekleyen kurulum kodu, son denemenin saati ve hatası (kalıcı hata: ladmin › Şubeler'den yeni bağlantı; geçici hata:
  kod durdukça 5 dakikada bir yeniden denenir) ve Merkez kapalıyken (`ASILPOS_MERKEZ_URL=0`) Marina dışındaki şubenin
  uyarısı. Görmek ayar yetkisiyle; kod ve anahtar gösterilmez (`docs/03-ENTEGRASYON.md` §4c).
- **Paket servis anahtarları Asil yönetim panelinden** (29 Kasım 2026; `docs/PAKET-PLATFORMLARI.md` "Anahtarlar Asil
  yönetim panelinden"): Trendyol Go ve Yemeksepeti bilgileri kasaya yazılmaz, panelde Şube ayarları › Paket servis
  bağlantıları'na girilir. Platform kartı kaynağı söyler: **"Kaynak: Asil yönetim paneli · son alım SS:DD"** (alanlar
  "Panelden · tanımlı" yazar; değer gösterilmez), altında bağlantı sınamasının sonucu sade bir cümleyle ("Bağlantı
  sınandı, platform açık", "Trendyol Go bu bilgileri kabul etmedi: Asil yönetim panelindeki değerleri kontrol edin"…).
  Panelde değeri olmayan platform eskisi gibi "Kaynak: bulut" ya da "Kaynak: yerel" der.
- **Panelden şimdi al** (Trendyol Go ve Yemeksepeti kartlarında, yalnız patrona ve kasa panele bağlıyken görünür): kasa
  panele 10 dakikada bir sorar; düğme soruyu bir kez hemen sorar, gelen anahtarı uygular, bağlantıyı sınar ve sonucu
  bildirimde ve kartta gösterir. Sınama geçerse platform kendiliğinden açılır. En sık yarım dakikada bir (düğme o sürede
  bekler; sunucu da 429 döner). Uç `POST /api/admin/baglanti/panelden-al`; testler `tests/platform-anahtar-panel.test.ts`.

**Kurulum dosyasını derlemek** (macOS, Linux ya da Windows): `npm run kurulum:windows`; gereken NSIS
(`brew install makensis`, `apt install nsis`; Windows'ta NSIS 3, PATH'te değilse `Program Files\NSIS`'te aranır,
`MAKENSIS` ile de verilir). Betik (`scripts/kasa/windows/kurulum/derle.mjs`) arayüzü derler, sunucuyu esbuild'le
tek dosyaya paketler, nodejs.org'dan Node'u ve better-sqlite3'ün Windows ikilisini indirir, paketi bekçi üzerinden
açıp dener (göçler, ilk kurulum, giriş, açılış verisi, arayüz, ayar değişince yeniden başlama, düzgün kapanış:
`-wal` kalmaz), sonra `dist/windows/AsilPOS-Kurulum-<sürüm>.exe`'yi üretir. Deneme Windows'ta kafeye gidecek
çiftle koşar (paketteki `node.exe` ve indirilen `better_sqlite3.node`); macOS ve Linux'ta Windows ikilisi
yüklenemediği için bu bilgisayarın Node'u ve kendi sqlite ikilisi konur, gerisi aynı paket. Windows'a giden iki ikili
`scripts/kasa/windows/kurulum/surumler.mjs`'te: `NODE_VERSION` (24 LTS'in son güvenlik sürümü), `NODE_ABI`
(nodejs.org/dist/index.json'da "modules"; better-sqlite3'ün ikilisi buna göre iner) ve `NODE_SHA256` (o sürümün
`SHASUMS256.txt`'sindeki `win-x64.zip` özeti; indirilen zip hem listeye hem bu sabite uymalı) birlikte değişir;
`SQLITE_SHA256` better-sqlite3'ün sürümüne göre Windows ikilisinin (`…-node-v<ABI>-win32-x64.tar.gz`) özetidir,
kilit dosyası better-sqlite3'ü yükseltince yeni satır eklenir (yoksa kurulum ve güncelleme kanalı derlenmez).
Kurulum dosyası ile güncelleme kanalı aynı uygulama yükünü kurar (`paket.mjs`: tek dosyalık sunucu, arayüz,
göçler, menü anlık görüntüsü, bekçi ve güncelleyici); sunucuya çalışırken diskten dosya okuyan yeni bir şey
eklenirse (göç, anlık görüntü gibi) orada pakete de eklenir.

**CI'da Windows** (`.github/workflows/windows.yml`, Linux denetiminden ayrı iş akışı): `main`'e her push'ta,
kasaya giden dosyalara dokunan PR'da (`scripts/kasa/windows/**`, `server/**`, `shared/**`, `drizzle/**`, `package.json`,
kilit dosyası, iş akışının kendisi; kasa penceresinin ilk açılışını etkileyen `index.html`, `public/**`,
`src/lib/buildWatch.ts`, `src/main.tsx`) ve Actions'tan elle `windows-latest` üzerinde Node 22 ile `npm ci`, NSIS (imajda
yoksa `choco install nsis`) ve `npm run kurulum:windows` koşar: kurulum dosyası gerçek Windows'ta derlenir ve paket
kafeye gidecek ikililerle açılıp denenir. Sonra kafedeki yol gerçek Windows'ta baştan sona yürünür
(`scripts/kasa/windows/kurulum/ci-kurulum.mjs`, §9 "Windows CI"): GitHub'daki son sürüm (kafede kurulu olan) kurulur,
kasa penceresi kısayoluyla açılır, bu derlemeye kendiliğinden güncellenir; güncellemeden sonraki ilk açılışta pencerenin
yeni sürümü gösterdiği, kasa programı, geri dönüş, kaldırma ve iki kurulumun eşitliği denetlenir. Ekran görüntüleri iş
akışının dosyalarında (`ci-ekran`). `main`'e push'ta ardından GitHub Release yayımlanır: etiket
`v<major.minor>.<çalıştırma no>`, sabit adlı iki dosya (`AsilPOS-Kurulum.exe`, `AsilPOS-Kurulum.exe.sha256`),
`--latest`; son 10 sürüm kalır (`permissions: contents: write`, iş akışının kendi `GITHUB_TOKEN`'ı; ayrıca anahtar
yok). Kurulamayan ya da güncellenemeyen dosya yayımlanmaz. Linux işiyle paralel, onu beklemez. İndirilen Node ve sqlite
ikilisi `actions/cache`'te durur. Özel depoda Windows dakikası Actions kotasından iki kat düşer; yalnız arayüze dokunan
PR bu yüzden onu koşmaz.

**CI'ın denetleyemedikleri** (ilk gerçek kurulumda bakılır): gerçek yeniden başlatma ve otomatik oturum açma, dokunmatik
ekran, ikinci ekran (müşteri ekranı), kafenin fiş yazıcısı ve çekmecesi, SmartScreen ve Akıllı Uygulama Denetimi,
tabletin kafenin ağından bağlanması. İlk kurulumda: bilgisayar yeniden başlayınca sunucu ve kasa ekranı kendiliğinden
geliyor; `C:\ProgramData\LafPOS\logs\sunucu.log` yazılıyor; tablet bağlanıyor; deneme fişi önizlemesiz basılıyor.

### Yeni şube: ladmin'den kurulum

Yeni şubede kurucu ladmin'den gelir: ana yönetici şubeyi e-postasıyla ekleyince şubenin e-postasına (ve şube hesabının
Hesabım sayfasına) şubeye özel indirme bağlantısı gider. Kasa bilgisayarında açılıp inen `AsilPOS-Kur-<şube>.cmd`
çalıştırılır; kurulum bitince kasa şubesini, gün sonu bağlantısını ve AsilPOS Uzaktan'ı kendiliğinden alır, Merkez'e
şubenin adıyla kaydolur. Şube kimliği ya da anahtar elle yazılmaz (`docs/03-ENTEGRASYON.md` §4b).

**Kasa yeniden kurulduysa** Merkez'de yeni bir kurulum olarak görünür. AsilPOS Uzaktan'da şubeleri seçilmiş kişiler varsa
sahip Uzaktan yönetim › Erişim'de o kişilerin "Şubeler"inden şubeyi yeniden seçer: eski seçim eski kurulumu gösterir
(`docs/07-UZAKTAN-ERISIM.md` §4 "Üye başına şube").

**Her şubenin kendi kasası (27 Kasım 2026).** Yeni kurulum şubesiz açılır (eskiden `marina` varsayılırdı): şube ladmin
kurulumundan gelene dek gün sonu, devir, personel listesi, site ve platform anahtarları bekler; Yönetim › Bağlantı
bilgileri › Şube kurulumu ve Entegrasyon bunu söyler, hata vermez. Kapanan günler giden kutusunda kalır, şube gelince
hemen gider. Kurulum kodu olmadan elle kurulan kasada şubeyi patron Yönetim › Ayarlar ve yedek › Şube kimliği'ne yazar.
Çok şubeli sürümden önce kurulmuş kasa (geçmişi olan, şube satırı olmayan) bu sürümdeki ilk açılışında `marina`'yı
kalıcı yazar ve Marina'nın kasası olarak sürer; bu denetim veritabanı başına bir kez yapılır, yeni kasanın deneme günleri
ve sonraki açılışları onu Marina yapmaz. Panel çok şubelidir ve şubeyi kasanın anahtarından tanır: her şubenin kasası
kendi kurulum bağlantısıyla (ya da kasa açılışında asıl yöneticinin girişiyle) kendi anahtarını alır. Yanlış şubeyle
gelen gün `wrong_branch` ile kasada bekler, günde bir ve kasa yeni anahtarla açılınca hemen yeniden denenir. Ayrıntı
`docs/03-ENTEGRASYON.md` §4c.

### İlk açılış: deneme modu, sonra gerçek kullanım

Yeni kurulumda sahte işletme verisi yoktur: adisyon, ödeme, gün, müşteri, rezervasyon, platform siparişi yok
(`tests/deneme-modu.test.ts`). Yalnız başlamak için gerekenler gelir: rol hesapları (Patron, Müdür, Kasa, Garson,
Bar ekranı; örnek PIN'li), Bar ve Mutfak istasyonları, tarayıcı yazıcısı, köşkün masa planı ve karaoke odası, ödeme
türleri, sitenin menüsü (pakette anlık görüntü; site bağlantısı açılınca güncellenir) ve kasaya özgü ürünler (karaoke
saati, kişi başı ve etkinlik ücreti, yenilebilir bardak, şeker ve bardak seçimi). Örnek kampanya (happy hour) yalnız
tarayıcı demosunda (`seedIfEmpty({ demo: true })`, ya da `ASILPOS_DEMO_SEED=1`).

Kurulum **deneme modunda** açılır (`docs/03-ENTEGRASYON.md` §4.3): giriş ekranında örnek PIN'ler, yazarkasa eğitim
simülatöründe, her ekranın üstünde "Deneme modu: yapılan satışlar gerçek sayılmaz" şeridi. Bu sırada kapanan gün
eğitim günüdür, lafmaliyet'e gitmez. Kafede her şey gönül rahatlığıyla denenir (satış, ödeme, iptal, gün sonu,
tabletler, yazıcı).

Deneme bitince patron: her ekranın üstündeki deneme şeridinde **Denemeyi bitir** (yalnız patrona görünür; gün açıksa
önce gün sonunu ister) ya da Yönetim › Ayarlar ve yedek › Deneme modu › **Denemeyi bitir, gerçek kullanıma başla**;
ikisi aynı pencereyi açar.
Yalnız patron görür ve çalıştırır; kendi PIN'iyle onaylar. Açık gün varken (önce gün sonu) ve deneme dışında kapanmış
gerçek gün varken çalışmaz.

**Stok tutan mağazada yalnız deneme satışları silinir** (0.112.0; `docs/03-ENTEGRASYON.md` §4.3). Sayımlar, mal kabuller, stok
çıkışları, depo transferleri, ürünler ve müşteriler kalır. Sırası:

1. Gün sonunu alın, sonra Yönetim › Stok › **Panelden belgeleri al**: bekleyen belge ve kırmızı uyarı kalmasın. Pencere "Deneme şimdi
   bitirilemez" derse altındaki cümle neye basılacağını ve neyin bekleneceğini yazar.
2. **Denemeyi bitir**'i açın. Yeşil kutuda kalan sayım, belge, ürün ve adet, kırmızı kutuda silinecek satışlar yazar. Yeşil
   sayılardan biri beklediğinizden azsa pencereyi kapatın: hiçbir şey silinmemiştir.
3. Eldeki adedi değişecek ürünlerin listesine bakın, **CSV indir** ile saklayın. "Kasa karar veremedi, rafta sayın" yazanlar önce gelir;
   varsa **Listeyi gördüm** işaretlenmeden bitmez.
4. PIN'inizi yazıp **Yalnız satışları sil, gerçek kullanıma başla**'ya basın. Rafta bakılacak ürün varsa kasa adlarını son bir kez söyler.

Pencerenin en altındaki kapalı **Stoku da sil (temiz başlangıç)** satırı stoğu da siler; yalnız sayımlar da denemeyse
kullanılır. Silinecek sayıları gösterir, "STOKU SİL" yazılmadan ve PIN girilmeden çalışmaz, gerçek gün varken görünmez.
Aşağıdaki silme listesi kafenin ve temiz başlangıcındır.

**Yeni kasada önce asıl yönetici ve şube (28 Kasım 2026; `docs/03-ENTEGRASYON.md` §4d).** Pencere önce kasanın durumunu
sorar. Kasa yeniyse (gerçek gün yok, şube kilitli değil, eski kasa değil) ve panelin kasa açılışı varsa üç adım olur:

1. **Asıl yönetici girişi:** Yönetim konsolundaki asıl yöneticinin e-postası ve parolası; hesapta iki adımlı açıksa
   doğrulama kodu. Yalnız asıl yönetici açar; başka yöneticinin hesabı, yanlış parola, kilit ve süre pencerede okunur
   cümleyle söylenir. Panelin adresi gerekirse pencereden değiştirilir.
2. **Şube:** tek seçilebilir şube varsa liste çıkmaz, "<Şube> açılacak" onayı gelir; birden çoksa liste (kurulu şube
   gri ve seçilemez: "Kurulu: değiştirmek için Yönetim konsolu"); hiç yoksa nedenleriyle liste ve **Yenile**. Bağlanınca
   şubenin bağlantı bilgileri ve Yönetim konsolunda girilen ilk personel (Patron, Müdür, Barista) kasaya iner; AsilPOS
   birkaç saniyede yeniden başlar, pencere kaldığı yerden sürer.
3. **PIN ve açılış** (aşağıdaki adımlar; başlıkta şubenin adı). İlk personelin PIN'leri bu işlemde geçerli olur:
   Patron'unki patronun hesabına, Müdür ve Barista'nınki örnek PIN'li Müdür ve Kasa hesaplarına. Patron isterse kendi
   yeni PIN'ini yazar (o geçer). Deneme sırasında PIN'i elle değiştirilmiş hesap korunur; PIN'i başka hesaptakiyle aynı
   kişi atlanır. Pencere kimin geçtiğini, kimin atlandığını söyler.

İnternet yoksa açılış engellenmez: **Sonraya bırak** ile deneme biter, kabukta patrona "ladmin doğrulaması bekliyor"
şeridi kalır; internet gelince şeridin **Bağla**sı giriş ve şube adımlarını açar. Kasa ladmin hesabıyla bağlandıktan sonra
Ayarlar'daki Şube kimliği elle değişmez; bilgisayar değişecekse Yönetim konsolunda "Kasayı serbest bırak". Zaten gerçek
kullanımdaki kasada (Marina) ve panelin bu özelliği olmayan sürümünde pencere bugünkü gibidir.

Sırasıyla:

1. Veritabanının yedeği alınır: `backups\lafpos-deneme-oncesi-<an>.db` (günlük yedeklerin döngüsüne girmez,
   silinmez). Yedek alınamazsa hiçbir şey silinmez.
2. Tek işlemde bütün deneme hareketleri silinir: adisyonlar ve satırları, ödemeler, yazarkasa fişleri, oda
   sayaçları, iş günleri ve Z'ler, kasa hareketleri, vardiya sayımları, rezervasyonlar, paket platformu
   siparişleri, müşteriler ve açık hesapları, denetim kaydı, lafmaliyet'e bekleyen kayıtlar, yazarkasanın deneme
   sayaçları. Kalanlar: menü, personel ve roller, masa planı ve QR kodları, ödeme türleri, istasyonlar, yazıcılar,
   bütün ayarlar, siteye bekleyen kurulum yazımları.
3. Örnek PIN'ler kapanır: patron PIN'i hâlâ örnekse aynı pencerede yeni PIN'ini verir; örnek PIN'iyle duran öbür
   hesaplar kapatılır (Personel'den yeni PIN verilip açılır). Gerçek kullanımda örnek PIN'ler bir daha verilmez.
4. Kurulum modu kapanır, yazarkasa simülatörden **Kapalı**'ya geçer (Pavo'yu patron Yönetim › Yazarkasa POS'tan
   seçer), paket platformlarının Deneme modu kapanır. Z numarası baştan (ya da İlk Z numarasından) başlar.
5. Denetim kaydına tek bir uyarı düşer (`deneme.bitir`: silinen sayılar, yedeğin adı, kapatılan hesaplar).
6. AsilPOS Uzaktan bağlıysa silinen günler oradan da en geç 5 dk'da kalkar (raporu boşaltılır; o tarihte geçmiş ciro
   günü varsa o görünür; `docs/07-UZAKTAN-ERISIM.md` §4 "Silinen günler"). "Geçişi tamamla" da aynı.

Bir kez çalışır (`liveSince` ayarı): yeniden basmak hiçbir şey silmez. Sonra kurulum modu yeniden açılmaz.

**`deneme-oncesi` yedeğine ne zaman dönülür:** yalnız deneme bittikten sonra **hiç gerçek satış yapılmadıysa ve hiç stok
belgesi (sayım, mal kabul, stok çıkışı, depo transferi) uygulanmadıysa**. Geri yüklenen veritabanında sonraki satışlar ve
belgeler yoktur; Asil yönetim paneli de kasanın uyguladığı belgeyi kendiliğinden yeniden göndermez. Satış ya da belge
varsa veritabanına dokunulmaz: stok tutan mağazada eksik sayım ve mal kabul Yönetim › Stok › **Eksik stok belgelerini geri
getir** ile gelir (yalnız patron, kendi PIN'iyle; AsilPOS ve panel stok sözleşmesinin 4. seviyesini konuşunca açılır). O
işlem hiçbir satışı ve belgeyi silmez, önce kendi yedeğini alır: `backups\lafpos-stok-geri-oncesi-<an>.db`. Bir yedek yine de
geri yüklendiyse kasa belgelerini panelle karşılaştırır; kaybolan sayım ya da stok belgesi varsa, deneme sürerken de, Yönetim ›
Stok kırmızı uyarıyla söyler, aynı düğmeyle geri getirilir. Belgeleri patron tek tek işaretler; kasa nelerin yeniden girildiğini bilemez. Onaylamadan önce
önizlemedeki "Sonra" sütunu raftakiyle karşılaştırılır; adet tutmuyorsa geri dönülüp işaretler değiştirilir. Yedekten sonraki
satışlar bu kasada yoktur, o günden beri satılan ürünlerin adedi raftakinden fazla çıkabilir.
Veritabanı dosyasının AsilPOS dışında elle değiştirilmesi bu işlemin kapsamı dışındadır: kasa bunu ayrıca söylemez, önizleme o anki stoktan hesaplanır.

### Git ile (yalnız geliştirici; Windows ya da macOS)

Kafedeki kasa bilgisayarına bu yol **kurulmaz**; orada kurulum dosyası kullanılır. `kur.ps1` sunucuyu `npm start`
ile (tsx: TypeScript her açılışta yeniden derlenir) çalıştırır: bekçi, bellek sınırı ve günlük dönmesi yoktur,
`data/sunucu.log` sınırsız büyür. Geliştiricinin kendi bilgisayarında denemek içindir.

```bash
git clone https://github.com/okanberk-dev/lafpos.git
cd lafpos
npm ci
npm run build
copy .env.example .env    # macOS: cp .env.example .env ; sonra değerleri doldurun
```

Windows (PowerShell):

```bash
powershell -ExecutionPolicy Bypass -File scripts\kasa\windows\kur.ps1
```

macOS:

```bash
sh scripts/kasa/mac/kur.sh
```

Kurulum betiği şunları yapar:

1. **Sunucu kendiliğinden başlar:** oturum açılınca `npm start` görünmeden çalışır (Windows'ta Görev
   Zamanlayıcı "LafPOS Sunucu", macOS'ta launchd). Çökerse bir dakika içinde yeniden başlar; çıktı
   `data/sunucu.log`.
2. **Kasa ekranı kendiliğinden açılır:** Başlangıç klasörüne (macOS'ta oturum ajanı) "AsilPOS Kasa" kısayolu
   konur; masaüstüne de. Kısayol sunucu hazır olana dek bekler, sonra Chrome'u kiosk açar.
3. Kaldırmak için aynı betik `-Kaldir` (Windows) ya da `--kaldir` (macOS) ile; veriler (`data/`) silinmez.

Windows'ta ayrıca: Ayarlar › Hesaplar › Oturum açma seçeneklerinde otomatik oturum açmayı ve
Güç ayarlarında "ekranı kapatma: hiçbir zaman", "uyku: hiçbir zaman"ı seçin.

## 3. Kasa programı ve kiosk tarayıcının ayarları (`app\kasa-yazici.ps1 -Ac`)

**Kasa programı (27 Kasım 2026, sahibin isteği: "tamamen bir program olacak şekilde").** Masaüstündeki, Başlat
menüsündeki ve Başlangıç'taki **AsilPOS Kasa** kısayolu konsolsuz PowerShell'le `app\kasa-yazici.ps1 -Ac`'yi açar
(görev çubuğunda konsol yok; eskiden `AsilPOS-Kasa.bat` 90 sn'ye kadar küçültülmüş bir konsolla bekliyordu):

1. Kasa penceresi zaten açıksa **öne getirir** (küçültülmüşse açar): ikinci tıklama ikinci pencere açmaz. İki tıklama üst
   üste gelirse ikincisi beklemez.
2. Açık değilse tam ekran markalı **açılış penceresi** görünür (28 Kasım 2026, sahibin isteği: "estetikleştir,
   hızlandır"): gece degradesi (DESIGN.md §0 "Kasa bilgisayarının gecesi"), ortada AsilPOS simgesi, "AsilPOS açılıyor" ve
   "Kasa ekranı hazırlanıyor"; görev çubuğunda AsilPOS simgesiyle, kendi iş parçacığında (bekleme onu dondurmaz). Sıra:
   açılış penceresi, sunucu (en çok 90 sn), **kasa penceresi** (ekrana gelince açılış penceresi kapanır), sonra müşteri
   ekranı ve yazıcılar. Yazıcı sorgusu 15 sn'ye kadar sürebildiği için pencereyi artık bekletmez; ilk fişten önce biter
   (araya PIN girişi girer). Müşteri ekranı yeni açıldıysa kasa penceresi yeniden öne gelir (klavye ve barkod okuyucu
   kasaya yazar). Sunucu 20 sn'de gelmezse yazı "Sunucu bekleniyor..." olur; Esc her an, 20 sn'den sonra ekrana dokunmak
   da açılış penceresini kapatır (kasiyer kilitlenmez, kasa sunucu gelince yine açılır). Sunucu 90 sn'de gelmezse pencere
   açılmaz (hata sayfası kalmaz): kısayol bir açma isteği bırakır (kasa profilinin yanında `kasa-ac.istek`), sunucu
   gelince bekçi pencereyi açar ve isteği siler (30 dakikadan eski istek sayılmaz). Sunucu hazırsa bekçiye pencereden
   sonra bakılır; değilse beklemeden önce (sunucu geç gelirse pencereyi o açar).

**Kapatınca kapanır** (sahibin isteği, 28 Kasım 2026; bekçi sürümü 6): kullanıcı kasa penceresini kapatırsa bekçi onu
yeniden açmaz (eskiden 15 sn içinde açıyordu); uygulama "AsilPOS Kasa" kısayoluyla yeniden açılır. **Müşteri ekranı
hep açık** (sahibin isteği, 7 Aralık 2026: iki şubenin müşteri ekranı "bir olsun"; bekçi sürümü 11): bekçi müşteri
ekranını kasa penceresine bağlı tutmaz, sunucu çalışıp ikinci ekran takılıyken kasa kapalıyken de açık tutar (müşteri
masaüstünü değil karşılamayı ya da eklenen görseli görür). Sürüm 6–10 kasa kapatılınca müşteri ekranını da kapatıyordu;
Marina'da kasa kapalıyken müşteriye duvar kâğıdı görünüyordu. Güncelleme pencereyi kapatmaz
(sayfa yeni sürümü kendisi yükler); güncellemeyle gelen yeni betik bekçiyi oturum kapanmadan yeniler.

**Çöken pencere geri gelir** (28 Kasım 2026; bekçi sürümü 7). Sürüm 6 kullanıcının kapattığıyla çökeni ayırmıyordu:
vardiya ortasında tarayıcı düşerse kasa ve müşteri ekranı kapanır, kasiyer masaüstünde kalırdı. Belirleyici işaret
tarayıcı sürecinin çıkış kodu: bekçi pencereyi görünce sürecin tutamağını alır; düzgün kapanışta (Alt+F4, kapatma düğmesi)
kod 0, süreç çöker ya da zorla kapatılırsa (Görev Yöneticisi'nde "Görevi sonlandır", bellek) 0 değil (zorla kapatmada -1).
Ön koşul profilin `Default\Preferences` dosyasındaki `profile.exit_type`: Chromium (Chrome da Edge de) açılıştan birkaç
saniye sonra `"Crashed"` yazar, düzgün kapanınca `"Normal"` (Windows oturumu kapanırken `"SessionEnded"`); çöken süreç
`"Crashed"` bırakır. Tek başına yetmez: bir çökmeden sonra Chromium `"Crashed"`ı kullanıcı "sayfaları geri yükle" sorusunu
kapatana dek korur; soru kasada kapalı (`--disable-session-crashed-bubble`) olduğu için sonraki düzgün kapanışlarda da
`"Crashed"` kalır (Windows CI'ın ilk koşusu, 28 Kasım 2026; Chromium `exit_type_service.cc`). Bekçi pencereyi yalnız dosya
iki okumada da (3 sn arayla) `"Crashed"` derse ve çıkış kodu bilinip 0 değilse çökmüş sayar; o zaman açma isteği bırakır,
pencere sunucu gelince (en geç yarım dakikada) yeniden açılır ve öne gelir. Dosya okunamazsa, değer başkaysa, çıkış kodu 0
ya da bilinmiyorsa çökme sayılmaz: emin olunamayan pencere açılmaz. Hiç çökmemiş profilde tarayıcı değeri açılıştan ~10 sn
sonra diske yazdığı için açılır açılmaz çöken pencere de açılmaz (güvenli taraf). Bakım arasında
(aşağıda) çöken pencere açılmaz; tarayıcı her açılışta çöküyorsa döngü olmasın diye 10 dakikada en çok 3 kez açılır,
sonra kısayolla açılır. Bekçinin görmediği pencere (bekçi açılmadan önce kapanan) için karar verilmez. Pencere açıkken
bekleyen açma isteği silinir: kullanıcının sonra kapattığı pencere eski bir istekle yeniden açılmaz. Windows CI ikisini
de gerçek Chrome'la dener (§9): düzgün kapatılan (pencereye kapatma iletisi) gelmez, zorla kapatılan gelir.
3. Chrome ya da Edge yoksa Windows uyarısı ("Chrome ya da Edge bulunamadı").

Pencerenin başlığı "AsilPOS", görev çubuğunda ve Alt+Tab'da AsilPOS simgesi (`public/favicon.ico` ve 32 px PNG; sekmede
SVG). Kasa profili ayrı olduğu için pencere kişisel Chrome'dan ayrı durur; Chrome güncellenince açık pencere eski sürümle
çalışmayı sürdürür, yeni Chrome pencere yeniden açılınca gelir. Kasa bekçisi ve tarayıcı kurulum klasöründe çalışır
(`app\` güncellemede taşınabilsin). `AsilPOS-Kasa.bat` eski ya da elle kopyalanmış (görev çubuğuna sabitlenmiş) kısayollar
için aynı programı küçültülmüş açıp (`start /min`; ekranda konsol belirmez) hemen kapanır; betik yoksa (git ile
geliştirici kurulumu) eski yolla Chrome'u açar. Güncelleme bu dosyayı 27 Kasım öncesinin hâli çalışırken (sabah
oturum açılırken sunucuyu bekliyor) değiştirebilir: cmd kaldığı bayttan yeni dosyayı okur. Yeni dosyada o baytlar
(eski hâlin uzun komutlarından sonrası: 881, 1243, 1575) boş etiket satırları; cmd oradan programı açar, program açık
pencereyi öne getirir (ikinci pencere ya da Edge açılmaz; `tests/masaustu-programi.test.ts`).

**Edge (Chrome yoksa ya da `ASILPOS_TARAYICI=edge`):** Edge'in kiosk kipi her zaman InPrivate açar: pencere her yeniden
açılışta oturumu, gönderilmemiş sepeti ve tercihleri kaybediyordu. Artık Edge kalıcı profille tam ekran uygulama
penceresi (`--app=<adres> --start-fullscreen --kiosk-printing`, profil `…\LafPOS\edge`, `--kiosk` ve `--inprivate`
yok); adres çubuğu yine yok, F11 tam ekrandan çıkar. Chrome kiosk kipinde kalır (Chrome'un kiosk'u kalıcı profille).
Kullanıcı ortam değişkeni `ASILPOS_TARAYICI=edge` Chrome kurulu olsa da Edge'i seçer.

Oturum, sepet ve tercihler pencere kapanıp açılınca (kasiyer kapatır, kısayolla açılır) yerinde kalır. Yerel
depoyu Chromium (Chrome da Edge de) diske toplu yazar: değişiklikten yaklaşık 5 sn sonra. Pencere düzgün kapanınca
hepsi yazılır; elektrik kesilir ya da tarayıcı zorla kapatılırsa yalnız son birkaç saniyenin değişikliği kaybolabilir
(Chrome'da da böyle). Windows CI bunu gerçek Edge'le dener (§9): sayfanın yazdığı değer profilin diskine
(`Default\Local Storage\leveldb`) geçince pencere zorla kapatılır, yeniden açılan pencere değeri okur. 27 Kasım'ın ilk
koşusu pencereyi yazımdan 2 sn sonra kapattığı için "tutmadı" görünmüştü; profil kalıcıydı, beklenen deneme yanlıştı.

| Bayrak | Neden |
|---|---|
| `--kiosk` | Tam ekran, adres çubuğu ve sekme yok; kasiyer başka siteye geçemez (yalnız Chrome; Edge'de `--start-fullscreen`) |
| `--kiosk-printing` | Fiş, Z ve X raporu önizlemesiz, doğrudan varsayılan yazıcıdan çıkar |
| `--app=http://localhost:4000/` | Uygulama penceresi; başka bir adres için `ASILPOS_URL` |
| `--user-data-dir=…\LafPOS\chrome` | Kasaya ayrı Chrome profili: kişisel Chrome açık olsa da kiosk ayarları karışmaz |
| `--disable-pinch`, `--overscroll-history-navigation=0` | Dokunmatik ekranda yanlışlıkla yakınlaşma ve kaydırarak geri gitme olmaz |
| `--autoplay-policy=no-user-gesture-required` | Bar ve sipariş zil sesi ilk dokunuşu beklemeden çalar |
| `--auto-accept-camera-and-microphone-capture` | Kasa asistanına sesle konuşurken mikrofon izni sorulmaz (aşağıda) |
| `--no-first-run`, `--disable-session-crashed-bubble`, `--noerrdialogs` | Elektrik kesintisinden sonra "geri yükle" balonu çıkmaz |

**Kasa asistanının mikrofonu (0.145.0):** kasa penceresi mikrofon iznini sormaz; bayrak yalnız kasa penceresinin kendi
profilinde geçerlidir, kişisel Chrome ve müşteri ekranı etkilenmez. Mikrofonu sayfa yalnız konuşma düğmesi basılıyken açar. Bayrak
pencerenin bir sonraki açılışında geçer (Alt+F4, masaüstünde AsilPOS Kasa); geçmediyse ya da tarayıcı bayrağı tanımıyorsa Chrome ilk
basışta bir kez sorar, "İzin ver" deyince profil hatırlar. Windows'un kendi izni
de açık olmalı: Ayarlar › Gizlilik ve güvenlik › Mikrofon › "Masaüstü uygulamalarının mikrofonunuza erişmesine izin verin". Mikrofon
Windows'un varsayılan giriş aygıtıdır. Bayrak Linux'ta Chrome 159 ile denendi; Windows kasa penceresinde (Chrome ve Edge)
**mağazada denenecek.**

**Fiş yazıcısı (kablolu/USB, kendiliğinden):** yazıcıyı USB ile takın; Windows sürücüsünü kurar (kurmazsa
üreticinin sürücüsü). Kasa programı (`app\kasa-yazici.ps1 -Ac`, oturumdaki kullanıcı) kasa penceresini açtıktan sonra
(28 Kasım 2026'dan beri; önceden pencere yazıcı sorgusunu bekliyordu):
bilgisayardaki yazıcıları AsilPOS'a bildirir (`POST /api/kasa/yazicilar`, oturumsuz, yalnız bu bilgisayardan) ve
AsilPOS'un söylediği yazıcıyı o kullanıcının **varsayılan yazıcısı** yapar ("varsayılan yazıcıyı Windows yönetsin"
kapanır); `--kiosk-printing` fişi, Z'yi ve X'i önizlemesiz ona basar. Hangi yazıcı: Yönetim › Ayarlar ve yedek › **Fiş
yazıcısı**'nda seçilen; seçilmediyse PDF, XPS, OneNote ve faks dışındaki tek yazıcı, birden çoksa adından fiş yazıcısı
olduğu anlaşılan tek yazıcı (`server/lib/yazici.ts`, testi `tests/yazici.test.ts`). Kart yazıcıları ve son bildirimi
gösterir; "Bunu kullan" seçer, "Deneme fişi yazdır" kasa bilgisayarında basılınca seçili yazıcıdan çıkar. Seçim kasa
ekranının bir sonraki açılışında geçer (Alt+F4, masaüstünde AsilPOS Kasa). Yazıcılar bir kez sorulur (eskiden iki
kez). Yazıcı adımı hata verirse kasa programının günlüğüne yazılıp geçilir; kasa penceresi zaten açıktır. Betik güncellemeyle gelir (`app\`); kısayolları sunucu bekçisi güncellemeden sonra aynı listeden
yeniden yazar (`kurulum-yenile.mjs`). Chrome bir yazıcıya elle
basıldıysa "son kullanılan"ı hatırlayabilir: yazdırma önizlemesini kapatan Chrome ayarını açmayın.

**Etiket yazıcısı fiş yazıcısı seçilmez (24 Aralık 2026; yalnız etiket basımı açık mağazada,
`PROFIL_EKLERI.magazaEtiket`).** Kendiliğinden seçim, adından ya da sürücüsünden etiket yazıcısı olduğu anlaşılan
yazıcıları saymaz (model tablosu `shared/etiket-yazici.ts`; `etiketYaziciAdlari`): fiş ve etiket yazıcısı birlikte
takılıyken fiş yazıcısı aynı kalır, yalnız etiket yazıcısı takılıysa fiş yazıcısı yoktur. Zebra'nın etiket modelleri ve etiket basamadığımız modelleri de
öyledir; KR serisi fiş yazıcısıdır. Genel sürücüyle kurulmuş ("Generic / Text Only") etiket yazıcısı USB kimliğinden
tanınır; Windows adı kasada saklanır, fişler yazıcı çıkarılınca da ona gitmez. Etiket de fiş de basan
modeller ancak yanlarında adındaki sözden (POS, receipt, 80 mm) ya da model tablosundan anlaşılan bir fiş yazıcısı varsa
çıkarılır; üretici adı yetmez. Karttan elle seçilen yazıcı, etiket yazıcısı da olsa geçerlidir. Tabloda olmayan yazıcıda
bugünkü kural sürer. Kart etiket yazıcısını satırında söyler. Tarayıcıdan basılan fiş Windows'un varsayılanına gittiği
için sunucu her bildirimin ardından varsayılanı saklar (`sync_state` `kasa.yaziciYanit`): betiğe söylenen yazıcı;
söylenen o bildirimde yoksa bildirilen varsayılan. Ad söylenmediyse betik varsayılanı sabitlemez, Windows onu son
kullanılan yazıcıya çevirebilir: varsayılan bilinmiyor sayılır (bildirimde varsayılan yazmıyorsa da). Son bildirim
etiket basımı açılmadan önce geldiyse aynı kuralla o günkü yanıt bulunur; yazıcı seçimi o günden sonra değiştiyse, ya da
seçilen yazıcının o bildirimde olup olmadığı anlaşılmıyor ve varsayılan etiket yazıcısıysa yine bilinmiyor sayılır.
Bildirim kendiliğinden fişin durumunu değiştirirse açık kasa ekranı haber alır. Varsayılan etiket yazıcısıysa ya da
bilinmiyorsa ödeme sonrası fişler kendiliğinden basılmaz ve kart "Fişler için kasa penceresini kapatıp açın" der;
pencere açılınca varsayılan düzelir. Fiş doğrudan ağdaki yazıcıya gidiyorsa kendiliğinden basılmaya devam eder, kart
yine uyarır; yazıcıya ulaşılamazsa o fiş tarayıcıdan basılmaz (`receiptDirectOnly`). Kafede ve etiket basımı kapalı
mağazada küme boştur, hiçbir şey saklanmaz (`server/services/fis-yazicisi.ts`; `tests/yazici.test.ts`,
`tests/etiket-yazici.test.ts`, `tests/etiket-yazici-kasa.test.ts`).

**Kasa açıkken takılan yazıcı (28 Kasım 2026; bekçi sürümü 9).** Yazıcıları yalnız oturumdaki kullanıcının süreci
görür (sunucu SYSTEM olarak çalışır, kullanıcının varsayılan yazıcısını da ayarlayamaz). Liste eskiden yalnız AsilPOS Kasa
kısayolu açılırken bildiriliyordu: kasa açıkken takılan yazıcı bayat listede görünmüyor, Yazarkasa POS › "Kurulumu yap"
onu bulamıyordu. Artık kasa bekçisi (`app\kasa-yazici.ps1 -Bekci`) her turda (15 sn) yazıcı listesinin imzasını kayıt
defterinden okur (`Get-YaziciImzasi`: `HKLM\SYSTEM\CurrentControlSet\Control\Print\Printers` altındaki yazıcılar ve
kapıları, kullanıcının `HKCU\Printers\Connections` ağ yazıcısı bağlantıları; milisaniyeler sürer). İlk turda yalnız not
eder (kısayol zaten bildirdi); imza değişince ve sunucu cevap verirken `Send-Printers` listeyi yeniden bildirir ve
seçilen fiş yazıcısını varsayılan yapar (kısayoldaki adımın aynısı; 15 sn'ye kadar süren Win32_Printer sorgusu yalnız
o zaman). Windows yazıcıyı ekledikten sonra yarım dakika içinde Ayarlar ve yedek › Fiş yazıcısı'nda ve "Kurulumu yap"ta
görünür; günlükte `yazicilar degisti: yeniden bildiriliyor`. Zaten kurulu yazıcıyı çıkarıp takmak imzayı değiştirmez
(Windows yazıcı kaydını tutar): liste yenilenmez, gerek de yoktur. Kayıt okunamazsa (izin) aynı hata günlüğe bir kez yazılır,
bekçi sürer, liste kısayol açılırken yenilenir. Yeni betik güncellemeyle gelir, bekçi kendini yeniler (sürüm 5'ten
beri). Windows CI kasa açıkken bir yazıcı ekleyip bekçinin bildirdiğini dener (`ci-kurulum.mjs` D8; testler
`tests/masaustu-programi.test.ts`).

**Uyarı sesleri hoparlörde (30 Kasım 2026; bekçi sürümü 10).** Kasa bilgisayarı modunda "Uyarı sesleri yalnız bu
bilgisayarın hoparlöründen" seçiliyse (§10) bekçi dakikada bir (`Sync-BilgisayarModu`, sunucunun yanıtında mod açık ve
öğe listede, betik o turda çalışmadıysa) `app\kasa-bilgisayari.ps1 -Denetle -Bolum Kullanici`'yi gizli ve ayrı süreçte
çalıştırır (`Invoke-HoparlorDenetimi`; düşük öncelik, en çok 60 sn, aşarsa durdurulur): ses kodundaki bir hata kasa
penceresini izleyen döngüyü düşürmez, satışı durdurmaz. Günlüğe her dakika satır yazılmaz: bekçi başladıktan sonraki ilk
denetim bir kez (`uyari sesleri: ses cikisi dakikada bir denetleniyor (...)`), sonra yalnız sıfırdan farklı çıkış kodu ya
da süre aşımı (aynı hata bir kez) ve öğenin durum değişikliği. Öğe ya da mod kapalıyken bekçi sürüm 9'daki gibi davranır.

**"Kurulumu yap"ta Fiş yazıcısı adımı (28 Kasım 2026).** Yönetim › Yazarkasa POS'ta Token kablolu ve Pavo kurulumunun son
adımı yazıcıyı bu listeden bulur: tek yazıcı "kendiliğinden seçildi", birden çoksa seçilen (ve "Yazıcıyı değiştir", bu
karta götürür), yazıcı yoksa uyarı (hata değil; yazarkasa kurulumu yine tamamlanır). Adımın altındaki "Deneme fişi
yazdır" bu karttakiyle aynıdır (`src/lib/deneme-fisi.tsx`); deneme fişi basılınca karşılama sihirbazının Fiş adımı da
tamamlanır. Ayrıntı: `docs/04-YAZARKASA.md` §9.2 adım 6.

**Fişin düzeni** (`src/lib/print.tsx`, `src/index.css` `.rc-*`): adisyon, X/Z ve deneme fişi aynı düzende. Başlıkta
işletme adı, fiş üstü, adres, telefon ve Merkez'den gelen şube (dükkân adı ve şube kodu), kalın çizgiler arasında fişin
adı; sonra yer ve adisyon no, tarih, garson. Kalemler adet, ad (uzun ad kesilmez, alta kayar) ve tutar sütununda;
seçenek, not ve kalem indirimi girintili. Ara toplam ve indirim (mağazada yalnız satışın bütününe yapılan indirim), kalın çizgiler arasında TOPLAM, ödemeler, kalan, KDV
dökümü ve alt yazı. Yazdırma alanı 80 mm, iki yanda 4 mm boşlukla yazı 72 mm (XP-80C'nin basabildiği genişlik); yalnız
siyah yazı ve çizgi (termal kâğıtta gri ve zemin noktalı basılır), sistemin eş aralıklı yazısı (Consolas; yazdırma
anında yüklenecek yazı tipi yok), sütunlu rakam. Tutarlar sunucunun hesabıdır; fiş yeniden hesaplamaz. Adisyona bağlı
müşterinin adı yalnız Yönetim › Ayarlar › İşletme ve fiş › "Fişte müşteri adı" açıkken basılır (varsayılan kapalı;
`tests/fis.test.ts`). Fişin dili şubenindir (şube profilinin `dil`i; profil yoksa Türkçe), kasiyerin
cihazda seçtiği dil kâğıdı değiştirmez (`tests/fis-dili.test.ts`). Dili İngilizce mağazada düzen de ayrılır: yer ve
garson satırı yerine fiş no ve ödemeyi alan kasiyer (bilinmiyorsa satır yok: kör kasada yeniden yazdırılan fiş), kişi
sayısı ve çağrı numarası yok; nakitte verilen tutar ve para üstü, ödenmemiş satışta kalan tutar yazar. Kör kasada
ödemeden hemen sonra basılan müşteri nüshasında o ödeme (işlem kodu ve para üstüyle) görünür. İngilizce fişin tarihi
satışın kapandığı andır, yeniden yazdırınca değişmez; Türkçe fişte yazdırma anı kalır (`tests/fis-kenya.test.ts`).
Gün sonu (Z), ara rapor (X), teslim ve deneme fişi de şubenin dilinde; dili İngilizce mağazanın Z'sinde kişi sayısı ve
iptalde "hazırlandıktan sonra" yok, yazarkasası olmayan şubede (Türkiye dışı) "Yazarkasadan geçmeyen" bloğu yok
(`tests/fis-gun-sonu-en.test.ts`). Eğitim (deneme) gününün fişine, dili Türkçe değilse, başında ve sonunda çerçeveli
"THIS IS NOT AN OFFICIAL RECEIPT" damgası (`.rc-stamp`): satış, müşteri ve işyeri nüshası, iade, X/Z, teslim ve deneme
fişi. Gün fişin ait olduğu günden okunur: kapanmış günde günün işareti (`business_days.trainingDay`; Siparişler'de başka
günün satışını yeniden yazdırırken, Siparişler'den açılan satışı mağaza satış ekranında ya da kafenin adisyon ekranında
yazdırırken dökümün `trainingDay`'i, `satisGunuIsareti`; Pavo'nun banka gün sonuyla basılan Z'de kâğıdın `z.trainingDay`'i),
açık günde açılış verisinin `integrations.trainingDay`'i
(`trainingDayNow`). Canlıya geçmiş kasada ikisi de hep false: deneme yeniden açılsa da gerçek günün fişine damga
basılmaz. Türkiye'nin fişi eğitimde de damgasız, bugünkü gibi (sabit dosyalar değişmez).

**KDV'siz fiş ve sağ boşluk (0.87.0).** Yönetim › Ayarlar ve yedek › İşletme ve fiş › "Fişte KDV dökümü" (`receiptVat`,
varsayılan açık) kapanınca müşteriye verilen satış fişinde (müşteri nüshası, yeniden yazdırma, pay) ve iade fişinde KDV
satırları basılmaz; Z, X ve raporlar ayara bakmaz, alttaki "mali değeri yoktur" satırı kalır. Yazıcı kâğıdın sağ kenarını
kesiyorsa (tutarın son hanesi eksik, çerçevenin sağ çizgisi yok) Fiş yazıcısı kartında "Fişin sağ boşluğu" (0, 2, 4 ya da
6 mm; `receiptRightMargin`, uç 0–12 kabul eder) artırılır ve aynı karttan deneme fişi basılıp bakılır: gövde sağdan
daralır, satırlar daha erken alta kayar, yazı küçülmez, sol kenar yerinde. İki basım yolunda da geçerli (`print.tsx`
`sagPay`, index.css `[data-sag-pay]`): doğrudan basmada görüntü yine 576 nokta, sağ şerit beyaz; yazdırmada 80 mm sayfanın
sağ dolgusu büyür. 0 iken çıktı eskisiyle aynı, A4 masa kartları etkilenmez. İki ayar da varsayılanındayken açılış
verisine ve Uzaktan özetine yazılmaz (Uzaktan'ın ayar farkı eksik alanı varsayılan okur: `shared/ayar-farki.ts` `varsayilan`). Dili Türkçe olmayan mağaza kasasına bir kez hazır değer yazılır (`magazaFisiniSadelestir`; açılışta ve
şube profili uygulanınca): işyeri nüshası ve KDV dökümü kapalı, sağ boşluk 4 mm; sahibin sonraki seçimi ezilmez. Kafede ve
fişi Türkçe olan mağazada hiçbir şey değişmez. Denetim: `tests/magaza-fisi-ayari.test.ts`, `tests/fis-kenya.test.ts`,
`tests/fis-bicimi.test.ts`, `e2e/fis.mjs` (iki yolda 4 mm payla bütün örnek fişler, iade kodu görüntüden okunur).
**Etiket yazıcısı ve Etiket bas ekranı (0.107.0, 24 Aralık 2026; yalnız etiket basımı açık mağazada).** Yazıcı USB'ye
takılır, sürücü kurulmaz; kasa onu birkaç saniyede bulur. Tek renk doğrudan termal, TSPL ya da ZPL konuşan bir model
alın: XP-420B, TSC TE200 (203 dpi) ya da Zebra ZD220, ZD421 gibi (203 ya da 300 dpi); fiş de basan modeller ve Brother QL uygun
değil. Zebra'nın ZPL konuşan 203 ve 300 dpi modellerinin hepsi tanınır (ZD, GC, GK, GX, GT, ZT, ZM ve öbürleri; 0.110.0, 300 dpi
0.115.0). 600 dpi yazıcılar ve öbür markaların 300 dpi modelleri basılmaz.

- **Zebra (0.110.0):**
  - **Windows yazıcısı kurulmaz, kuruluysa kaldırılır.** Zebra'nın kendi Windows yazıcısı (adı "ZDesigner …") yazıcıyı tutarsa
    AsilPOS ona ulaşamaz; ekran bunu söyler. Ayarlar › Bluetooth ve cihazlar › Yazıcılar ve tarayıcılar'da yazıcıyı kaldırın.
    Sonra sürücüsünü de kaldırın ki Windows yazıcı takılınca yeniden kurmasın: Yazdırma sunucusu özellikleri › Sürücüler ›
    ZDesigner › Kaldır › **Sürücüyü ve sürücü paketini kaldır**, ya da Zebra'nın kurulum programı `PrnInst.exe` ile kaldırma.
    Yazıcı 30 saniye içinde kendiliğinden bağlanır. Fişler Zebra'nın Windows yazıcısından çıkıyorsa kaldırmayın.
  - **Daha önce başka programla kullanılmış yazıcıyı takmadan önce bir kez kapatıp açın:** bellekte kalmış resim ilk etikete
    basılabilir. Her etiket başka programdan kalan ayarları (başlangıç noktası, ters ya da ayna baskı, birim) kendisi
    sıfırlar; yazıcının kalıcı ayarına hiçbir şey yazılmaz.
  - **Çözünürlük ve model:** bağlı etiket yazıcısına bir kez sorulur (`~HI`; yanıt gelmezse üç kez) ve yazıcının kaydında
    saklanır. 203 ve 300 dpi basılır; başka çözünürlük söyleyen yazıcıya bir şey gönderilmez, nedeni kartta yazar. Etiket ve
    önizleme yazıcının çözünürlüğünde çizilir (203 dpi milimetrede 8 nokta, 300 dpi 11,8); çözünürlük değişince
    eski önizlemeyle iş başlamaz.
  - **Çözünürlüğünü söylemeyen yazıcı (0.115.0):** sırayla yazıcının yanıtına, kişinin yanıtına, yazıcının adına bakılır. Yazıcı
    yanıt vermediyse "Etiketi hizala" ve deneme etiketinden sonra etiketin nasıl çıktığı sorulur. Çerçeve etiketin dört
    kenarına yakınsa **Düzgün**; küçük kaldıysa etiket 300 dpi, taştıysa 203 dpi yeniden basılır ve yine sorulur. **Düzgün
    değil** bir şey basmaz, öğrenilen dili ve çözünürlüğü silmez, etiketin nasıl çıktığını sorar (aşağıda). Dil yanlış
    öğretildiyse (hiç etiket çıkmıyorsa) **Bu yazıcıyı bırak**'a basılıp yazıcı yeniden seçilir. Yanıt yalnız son deneme
    etiketini basan yazıcıya yazılır; başka yazıcı seçilince soru kalkar. Adı da çözünürlük söylemeyen yazıcıya ürün etiketi, biri
    "Düzgün" diyene kadar gitmez. Yanıt USB kapısı değişince kalır. TSPL yazıcılarına sorulmaz, hep 203 dpi basılır.
  - Başka programın tuttuğu yazıcıya sorulmaz, bırakılınca sorulur; tutulduğu soru
    ya da baskı ona ulaşmayınca da anlaşılır, kartta yazar ve 30 saniyede bir yeniden bakılır. Soru sürerken
    gelen baskı yanıtı bekler; etiketin ölçüsü değişirse iş başlamaz ya da durur, önizlemeye bakıp yeniden basılır.
  - **Fişler için seçilmiş Zebra'ya hiçbir bayt gitmez,** başka USB kapısına takılsa da, etiket yazıcısı seçimi
    kaldırılsa ya da değişse de. O olup olmadığı anlaşılmayan yazıcı kendiliğinden bağlanmaz, kartta sorulur. Fiş yazıcısı
    değiştirilince Zebra çıkarılıp takılmadan bağlanır.
  - **Düzgün çıkmayan etiket (0.120.0):** dili bilinmeyen yazıcıda önce öbür dil denenir. Dili bilinende etiketin nasıl
    çıktığı seçilir. **Boş:** rulo ters takılı ya da yazıcı şerit ister (tırnak çizgisi iz bırakmıyorsa). **Harfler ve
    işaretler:** yazıcı başka dile ayarlı, Zebra Setup Utilities ile ZPL'e alınır. **Kaymış ya da bölünmüş:** Etiketi hizala,
    sonra Yazıyı kaydır; yine kaymışsa Yazıcı ayarı › **Yazıcının kendi kaydırmasını yok say** (her etikete `^LT0` ekler,
    yazıcının kalıcı ayarına dokunmaz; yazıcının kaydında durur, başka yazıcıya geçmez).
  - **Kâğıt bitince beklemek (0.120.0; `server/lib/etiket-bellek.ts`):** Zebra gelen etiketleri belleğine alır ve kaç etiketinin
    kaldığını söyler (`~HS`). Takılalı bir kez bile söylemişse: içinde beşten az etiket kalınca sıradaki öbek gider, durdurulunca
    en çok on etiket daha çıkar (önceki işlerin yazıcıda bekleyenleri dahil). Susarsa (kâğıt ya da şerit bitince, kapak
    açılınca, kafa ısınınca öyle yapar) hiçbir şey gönderilmez; nedeni USB kapısından, sonra hata listesinden (`~HQES`)
    okunur, düzelince baskı sürer. Hiç söylemeyen Zebra öbür yazıcılar gibidir; iş kâğıtsızken başladıysa ya da
    sürdürüldüyse rulo takılınca yazıcıya bir kez daha sorulur. USB kapısı hata bildiriyorsa (kapak açık) hata listesi hemen
    okunur: neden yazıyorsa iş bekler, yazmıyorsa hata kalkınca yeniden sorulur.
  - **Yazıcıdaki etiketin fiyatı değişirse** önce bellek silinir (`~JA`), boş olduğunu yazıcı söyleyene dek yeni etiket gitmez.
    Yazıcı yanıt verdiği, bir neden söylemediği halde sayısı 5 saniye hiç değişmezse boş sayılır, baskı sürer. Silme komutu
    gitmezse iş yarıda kalır, durdurulduysa kapanır. Deneme etiketinin yazımı takılıyken fiyat değişirse yazım bırakılır:
    yazıcı kapatılıp açılır. Bellek silindikten sonra basılan deneme etiketi, yazıcı ondan çoğunu saymıyorsa silinmez.
    Değişen ürün listelenir, kendiliğinden basılmaz. Süren işin öbür etiketleri yeniden gider: birkaçı iki kez çıkabilir, ekran
    en çok kaç olduğunu yazar. Yarıda kalan işte son etiketler için "çıkmadı" denince de bellek önce silinir, rulo takılı
    olmasa da; sonra yeniden basılır. "Çıktı" denen etiketleri yazıcı hâlâ sayıyorsa izlenirler, yeniden sorulmazlar.
    Kapanan işin silinenleri listelenir, **Kalan etiketleri listeye ekle** ile basılır. Silinenler ve çıktığı bilinmeyenler,
    kişi kartı kapatana ya da ürünü listeye alana dek sonraki işlerin kartında da yazar; kapatılan kart, yazıcıdaki
    etiketlerinden biri sonradan silinirse yeniden görünür.
  - **İş, son etiket gidince kapanır;** yazıcıda kalanları arkada izlenir (`sync_state` `etiket.bellek`, sunucu yeniden açılınca
    da). Yeni iş ya da deneme etiketi izlemeyi bitirir, beklemez. Yazıcı kapanırsa ya da sayacı nedensiz 5 saniye durursa
    etiketlerin çıktığı bilinmez: ekran adıyla yazar, çıktı saymaz. Yazıcının sustuğu ya da neden söylediği süre bu beş
    saniyeye girmez; o sırada son etiket de çıkmış sayılmaz (yarım kalan etiket sonra baştan basılır).
  - **Etiketi varken çıkarılıp takılan yazıcı** bekleyenleri tutuyor olabilir: arada deneme etiketi basılsa da izlenirler.
    Seri numarası olmayan yazıcı başka USB kapısına takılınca da kimliğinden tanınır, izleme sürer. Köprü programı düşüp geri
    gelince de yazıcı çıkarılmış gibi yeniden sorulur: o sırada kapatılıp açıldıysa bekleyenlerin çıktığı bilinmez denir.
    Yalnız sonradan gönderileni sayan yazıcıda öncekilerin çıktığı bilinmez. Takıldıktan sonra hiçbir soruya yanıt vermez ve
    nedeni de okunamazsa 30 saniye beklenir; sonra bekleyenlerin çıktığı bilinmez denir, baskı hiç söylemeyen Zebra'daki gibi
    sürer.
  - **Sonraki iş bir saniyeden önce başlar,** sayacı duran yazıcıda da: ilk etiketi gider. Yavaş basan yazıcının sayacı da o
    kadar durabildiği için ilk öbeğin kalanı, sayaç nedensiz 5 saniye durunca ya da yazıcıda beşten az etiket kalınca gider.
    Hata sorusunu yanıtlamayan yazıcı bağlanırken öğrenilir. Tek istisna, yazıcı bağlanırken (ilk saniyelerde ya da
    kâğıtsızken) başlayan iş: soru ondan sonraya kalır, o bağlantıda bir kez en çok iki saniye bekletebilir.
  - **Dar kafalı modeller:** ZD410, ZD411, ZD611 ve LP/TLP 2824 en çok 56 mm, QLn220, iMZ220, ZQ310 ve ZQ610 en çok 48 mm,
    QLn320, iMZ320, ZQ320, ZQ510 ve ZQ620 en çok 72 mm basar (56 mm'likler 300 dpi'da 54 mm). Rulo daha genişse etiket bu genişlikte çizilir; önizleme de öyledir, kart yazar.

- **İlk kullanım:** Yönetim › Etiket (ya da satışta İşlemler › Etiket bas) › Etiket yazıcısı kartı: etiketin boyunu seçin
  (40 x 30, 50 x 30, 58 x 40, 60 x 40 mm; ruloda başka bir ölçü varsa **Başka boy** ile genişliği 30-104, yüksekliği 25-100 mm
  arasında tam sayı olarak yazıp **Kaydet**'e basın), **Etiketi hizala**'ya basın (yazıcı iki etiketin arasını öğrenir), sonra **Deneme etiketi
  bas**. Yazı kayıksa **Yazıyı kaydır**, soluksa **Baskı koyuluğu**. Bu ayarlar `ayar.yonet` ister, etiket basmak
  `etiket.bas` (kasiyer ve müdürde açık gelir).
- **Hangi yazıcı:** etiket yazıcısı olduğu kesin olan tek yazıcı kendiliğinden bağlanır. Emin olunamıyorsa ya da birden çoksa
  kart sorar, sorulmadan hiçbir yazıcıya bir şey gönderilmez. Fişler için seçilmiş yazıcı alınmaz; fişlerin kendiliğinden
  gittiği yazıcı ancak onayla etiket yazıcısı olur. Seçim yazıcının kimliğiyle saklanır (`sync_state` `etiket.yazici`),
  başka USB kapısında da tanınır. Windows yeni kapıya ikinci bir yazıcı ekleyip eskisini bırakabilir: aynı yazıcı seçili
  kaldıkça iki ad da etiket yazıcısının sayılır, fişler hiçbirine gitmez; ad Windows'ta başka kapıya alınınca, seçim
  bırakılınca ya da değişince unutulur. Yeni takılan yazıcının modeli birkaç saniye okunamayabilir; o sürede bağlı kalır.
  Takılı yazıcı etiket basamıyorsa kart nedenini kasiyere de yazar.
- **Hizalama ve deneme** yazıcının durumunu önce sorar: kapak açık, şerit bitmiş ya da yazıcı duraklatılmışsa bir şey
  gönderilmez, nedeni yazar. Etiket bitmişse gönderilir (arasını bilmeyen yazıcı da "etiket yok" der, çaresi hizalamadır) ve
  ekran ruloyu taktırır.
- **Etiketteki fiyat:** ürün yazıcıya gitmeden hemen önce kasadan yeniden okunur. Ekranda görülenden başkaysa o ürün
  basılmaz ve listelenir. Yazıcıya gitmiş etiket (kaç etiketinin kaldığını söyleyen Zebra dışında, yukarıda) geri alınmaz: kâğıt beklerken fiyatı değişen ürünün çıkan etiketleri
  sayısıyla listelenir (iş durdurulsa da; etiketlerinin hepsi gitmiş ürün de, iş bitmeden fiyatı değiştiyse), kullanılmaz ve
  yeniden basılır (**Bunları listeye ekle**).
  Gün kapalıyken panelde değişen fiyat için ekrandaki **Ürünleri yenile**.
- **Ürün etiketi ve indirim etiketi (0.113.0):** ürün etiketinde kasanın aldığı fiyat yazar. İndirim etiketi yalnız
  indirimdeki ürüne basılır: üstü çizili eski fiyat, yüzde ve büyük indirimli fiyat. Listede indirimli ürün varsa hangisinin
  basılacağı bir kez sorulur, önceden yanıtlanmaz, sorulmadan basılmaz; o sırada ürünün iki etiketi de adıyla önizlenir.
  Listede indirimli ürün kalmayınca yanıt unutulur. En az iki indirimli ürün varsa her satır ayrıca değiştirilir. Eski fiyat
  ürünün liste fiyatıdır, etikete elle yazılmaz: panelden gelen üründe panelde, kasada açılan üründe Yönetim › Ürünler'de
  değişir; liste fiyatı yoksa ürünün son etiketinden gelebilir ("Raftaki etiketler"), o ürün soruya girmez. Yüzde panelin A4 etiketiyle aynı kuraldan (`etiketYuzdesi`, `shared/etiket.ts`; panelde
  `src/lib/perakende/etiket.ts`): biri değişirse öbürü de değişir. İndirimde olmayan ürünün önizlemesi bunu söyler, fiyat
  yetkisi olan **İndirimli fiyat ver** ile ürüne gider.
- **Raftaki etiketler (0.128.0):** kasa her ürünün yazıcıya giden son ürün ve indirim etiketini saklar (`label_prints`, göç
  0045 yalnız ekleme; kurallar `shared/etiket-raf.ts`, kayıt `server/services/etiket-raf.ts`). Karar fiyatlardan verilir;
  tarih yalnız son etiketten gelen eski fiyatta sayılır. Gizli, menüden kaldırılmış ve fiyatı 0 olan ürün hiçbir listede yoktur.

  | Liste | Ürün ne zaman girer | Örnek |
  |---|---|---|
  | Fiyatı değişenler | son etiketindeki fiyat kasanınkinden ayrı ya da üstü çizili fiyatı panelinkinden ayrı; indirim etiketi doğru olan ürün girmez. Yarıda kalan işin yenilemediği etiketi olan da | etikette 1.000, kasada 900 |
  | İndirim etiketi rafta | indirim etiketi basıldı, daha kaldırılmadı | 1.000'den 800'e etiket asılı |
  | İndirimi bitenler | indirim etiketi rafta, ürün artık indirimde değil | etikette 800, kasada yine 1.000 |

  İlk iki liste seçilenleri basılacaklara ekler. İndirimi bitenlerde **Ürün etiketi bas** indirim etiketi kadar ürün etiketi
  basar; **Alttaki etiket duruyor** yalnız alttaki etiket bugünkü fiyatı gösteriyorsa açıktır, bir şey basmaz, denetim kaydına
  yazılır. İndirim sürerken alınan başlangıçta alttaki etiketin fiyatı bilinmez: indirimli fiyat kalıcı olursa sunulmaz. Pencere açılınca bir işe sığan ilk ürünler seçilidir (en çok 2.000 etiket).
  - **Başlangıç:** kasa bu sürümle ilk açılışında, eşitleme yeni fiyat getirmeden, satıştaki ürünlerin bugünkü fiyatını rafta
    sayar (bir kez; `sync_state` `etiket.temel`). Etiket basımı sonradan açılan mağazada o anda, ürünü daha gelmemiş yeni mağazada
    ilk ürünlerle. Sonradan gelen ürün ilk etiketi basılınca izlenir. Yazılamazsa hata kayda düşer, kasa yine açılır; sonraki
    açılışta ya da ürünler değişince yeniden denenir.
  - **Yarıda kalan iş (0.143.1; göç yok):** ürünün satırı ilk giden etiketle yenilenir, yenilenmeyenler eski tutarlarıyla ayrıca
    saklanır (`sync_state` `etiket.raf.kalan`, ürün başına bir kayıt; kural `shared/etiket-raf.ts` `rafaAsilan`, saf). Listede rafta
    yanlış duran etiketlerin hepsi sayılır (en çok 100), doğru olanlar saklanır ama sayılmaz. Örnek: 100 lira yazan 12 etiketten
    5'i 80'e yenilendi: listede 7 etiket. Fiyat 100'e dönerse o 7 yeniden doğrudur, yalnız yeni 5'i listelenir; 90 olursa 12'si.
    İndirimi biten üründe de kalkmayan indirim etiketleri sayılır. Kalan basılınca kayıt silinir. İki iş art arda yarıda kaldıysa
    kalanların bir kısmı daha da eski fiyatı taşır (`karisik`): hangi fiyata dönülürse dönülsün hepsi yanlış sayılır ve "Alttaki
    etiket duruyor" sunulmaz. Sonuç işin başındaki rafa göre hesaplanır, kaç öbekte gittiğine bağlı değildir; raftaki yerlerin
    toplamı işten işe büyümez. İndirim sürerken basılan ürün etiketi indirim etiketinin yerine değil altına girer; altta başka
    fiyat kalmış olabilecek üründe (`altKarisik`) de "Alttaki etiket duruyor" sunulmaz. Kayıt, yazıldığı andaki satırların izini
    (`iz`) taşır: önceki sürüme dönülüp orada satırı değiştiren bir etiket basıldıysa iz tutmaz, kayıt sayılmaz. Stoktan gelen sayı kalanlarda da
    `stoktan`dır, stok yetkisi olmayana gösterilmez. Kural, yerleri tek tek izleyen rastgele raflarla sınanır
    (`tests/etiket-raf.test.ts`): altı işlik geçmişte yanlış
    etiketi olan ürün yüz binde birden seyrek düşer.
    Bilinen sınırlar: kalan etiketler basılmayıp ürüne başka bir iş bütünüyle basılırsa (ör. elle 1 etiket) hepsi yenilenmiş
    sayılır; sayıyı değiştiren kişi raftakileri bilir. Fiyat, etiketler tam yazıcıya giderken değişirse o etiketler asılmamış
    olabilir: ürün listede kalır ama sayı şaşabilir. Fiyat gidip gelirken aynı ürünün işleri art arda birçok kez yarıda kalırsa
    (on iki işlik geçmişte binde birden seyrek) kayıt şaşabilir; hangi etiketin nereye asıldığı kasadan bilinemez.
  - **Satırı yazan** yazıcıya giden etikettir: yarıda kalan işte yalnız gidenler. Zebra'nın belleğinden silinen ya da "çıkmadı"
    denen etiketin satırı öncekine döner. Çıkıp çıkmadığı bilinmeyen etiket (yazıcı iş kapandıktan sonra kapandı) çıkmamış
    sayılır: ürün listede kalır, en kötü bir etiket iki kez basılır.
  - **Son etiketten eski fiyat:** panel liste fiyatı göndermiyorsa ürün etiketindeki fiyat, bugünkünden büyükse ve o etiket
    AsilPOS'tan basılıp en az 24 saat rafta durduysa. Aynı fiyatla yeniden basmak süreyi baştan başlatmaz, başka fiyatla basmak
    başlatır; başlangıç kaydı sayılmaz. Aynı indirim etiketi yeniden basılırken onun eski fiyatı. Böyle ürüne ürün etiketi
    basılır, indirim etiketi satırından seçilir. Bugünkü fiyatla ürün etiketi basılınca bu indirim etiketi raftan kalkmış sayılır.
  - "Denemeyi bitir" bu kayda dokunmaz: kâğıt etiketler rafta kalır. Önceki sürüme dönülürse tablo durur, o sürümde basılan etiket
    yazılmaz; yeniden güncellenince o ürünler bir kez daha listede görünebilir.
- **Etiket sayısı stoktan (0.129.0; göç yok; `server/services/etiket-stok.ts`, kural `shared/etiket-adet.ts`):** yalnız `stok`
  özelliği de açık mağazada ve `stok.yonet` yetkisi olan kişide. Stok kapalıysa ya da yetki yoksa seçim hiç çizilmez, uçlar 403
  verir, her üründen 1 etiket basılır.
  - **Her üründen:** 1 etiket (varsayılan, hatırlanmaz: yeni liste yine 1 ile başlar) ya da **Satış alanındaki adet kadar**. Satış
    alanı, Yönetim › Stok'ta "Mağaza" yerinin adedidir (toplam eksi iç depolar). Sayı bir kez yazılır, arada satış olursa
    değişmez; elle yazılan ve önceki işten gelen sayıya dokunulmaz; "1 etiket"e dönülünce satır önceki sayısına döner.

    | Ürün | Basılan |
    |---|---|
    | satış alanında 12 adet | 12 |
    | satış alanında 140 adet | 100 (üründen en çok) |
    | stokta kaydı yok, adedi 0 ya da eksi | 1 |
    | metre ya da kiloyla satılıyor | 1 |

    Nedeni satırında, kaç üründe olduğu seçimin altında yazar. Toplam basma düğmesindedir; 2.000'i geçen iş ne ekranda ne
    sunucuda başlar.
  - **Etiketleri bas:** Yönetim › Stok › Panelden gelen belgeler'de uygulanan mal kabulün (iç depoya gelenin de) ve mağazaya
    giren transferin satırında. Ürünler 1 etiketle listeye gelir, gelen adet bilgi olarak yazar; **Kabul edilen adet kadar**
    seçilebilir. Hizmet ve menüden kaldırılmış ürün gelmez. Listede olan ürün sayısını korur. Yönetim › Ürünler'de ürünün penceresindeki
    **Etiket bas** tek ürünü listeye koyar.
  - **Kör sayım:** sayısı stoktan gelen işte ve raf satırında `stok.yonet`i olmayana hiçbir sayı gitmez (sunucu ayıklar): iş
    kartı yalnız ürün adlarını yazar, meşgul hatası ve denetim kaydı sayısızdır. Raf listelerindeki ("Fiyatı değişenler", "İndirim
    etiketi rafta", "İndirimi bitenler") böyle ürün ona işaretsiz ve boş sayı alanıyla gelir: raftaki etiketleri sayıp sayısını
    yazmadan basılmaz ve listeye girmez, okutulup listeye girende de. Sunucu da yazılmamış sayıyı reddeder (409 `etiket_sayilmali`;
    satırda `sayildi`), yazılan sayının tutup tutmadığını söylemez. İşi yine sürdürebilir ya da durdurabilir; durdurulan işte kalan
    ürünlerin adını görür, sayılarıyla listeye stok yetkisi olan ekler. Aynı üründe hem elle yazılan hem stoktan gelen etiket kaldıysa
    yalnız elle yazılanı görür. Kapatılan iş kartı yeni bir kayıpta yeniden görünür: sunucu her kayıpta `kayipIsareti`'ni değiştirir
    (`sync_state` `etiket.kayip`; sayı taşımaz). Elle yazılıp basılan sayılar herkese eskisi gibi yazar. Stoktan gelen sayılar oturum kapanınca
    listeden silinir (ortak kasa). Raf satırının sayısının stoktan geldiği `sync_state` `etiket.raf.stoktan`da durur; `label_prints` aynı.
    Bilinen sınır: basılan etiketleri rafta sayan kişi sayıyı yine bulur.
- **Etiketin dizgisi:** uzun ad ikinci satıra iner. Satış fiyatı bunun için eşiğin altına inmez: önce adın yazısı
  küçülür (en az 2,3 mm), indirim etiketinde sonra fiyatın eşiği 7 mm'den 6,5 mm'ye iner, yine olmazsa ad ortasından
  kısalır. Sığmayan renk, ebat ya da yüzde etiketten düşer ve önizleme adıyla söyler. 30 mm yüksek ruloda indirim
  etiketinin barkodu 5 mm, ürün etiketininki 6,5 mm. Toplu eklenen ürünler kasanın kategori sırasıyla, sonra
  kategorideki ürün sırasıyla dizilir ve basılır.
- **Etiketin içeriği (0.124.0):** Etiket bas ekranındaki kart, yalnız ayar yetkisi olana. Her etiketin kendi anahtarları
  var; varsayılanla, kuruşsuz fiyatlarda her etiket 0.123.0'dakinin bayt bayt aynısıdır (kuruşlu şilin fiyatında yüzde bir puan
  farklı çıkabilir; panel ve ürün formu öyle fiyat kabul etmez).

  | Satır | Ürün etiketi | İndirim etiketi |
  |---|---|---|
  | Ad, fiyat (metreyle ya da kiloyla satılanda birimi) | hep | hep |
  | Eski fiyat | hiç | hep |
  | Renk ve ebat | açık | açık |
  | Barkod ve rakamları | hep | açık |
  | Stok kodu | kapalı | kapalı |
  | İndirim yüzdesi | | açık |
  | İndirim tutarı | | kapalı |
  | Mağaza adı (Ayarlar ve yedek'teki işletme adı) | kapalı | kapalı |

  Stok kodu barkodun rakamlarının yanına yazılır: rakamlar onun için küçülmez, sığmazsa düşer. Barkodu olmayan üründe
  ayara bakılmadan tek başına yazar (kasada elle yazılabilen odur). İndirim tutarı eski fiyatın satırındadır ve iki
  yazısından ("₺1.948 indirim", "1.948 indirim") sığanı basılır; dar etikette yüzde kapatılınca yer açılır. Mağaza adı en
  üstte 2,3 mm'dir; satıra sığmıyorsa ya da onun için fiyat eşiğinin altına inecek, ad kısalacak ya da renk ve ebat
  düşecekse basılmaz (fiyat eşiğine kadar küçülebilir).
  Yüzde ve tutar etikette yazan iki fiyattan çıkar; yuvarlama yüzünden tutmayan tutar yazılmaz. Etiketin metinlerini
  sunucu şubenin dilinde kurar (`etiketKur`), ekran çevirmez. Kartın resmi seçili üründür; indirim etiketi için ürün
  indirimde değilse sunucunun örneğidir (`GET /api/etiket/yazici/ornek`). Yalnız varsayılandan farklı olan saklanır
  (`sync_state` `etiket.yazici` › `alanlar`), değişiklik etiket ayarının sürümünü artırır: eski önizlemeyle hazırlanan iş
  başlamaz, ekran yeniden baktırır. Eski sürüme dönülürse o sürüm bu alanı okumaz, etiketi varsayılan içerikle basar.
- **Baskı işi** (`server/services/etiket-is.ts`; `sync_state` `etiket.is`): aynı anda tek iş, kopyalar en çok beşerli gider.
  Etiket biter ya da kapak açılırsa iş bekler, düzelince sürer. Sunucu kapanır ya da yazıcı çıkarılırsa iş yarıda kalır ve
  kendiliğinden sürmez: ekran yazıcıya en son giden etiketin çıkıp çıkmadığını ürünün adı ve sayısıyla sorar. Köprü yazımın
  bitmediğini bildirdiyse o etiketler çıkmamıştır, sorulmadan yeniden basılır. Durdurulan işin basılmayanları **Kalan
  etiketleri listeye ekle** ile geri gelir. Yanıtı kaybolan istek kimliğiyle sorulur (`GET /api/etiket/is/:id`), ikinci kez
  basılmaz. Yarım kalan etiket gönderildiği yazıcıya yazılır:
  o yazıcı kapatılıp açılana (ya da kişi "kapatıp açtım" diyene) dek ona basılmaz, seçim bırakılsa ya da değişse de. Biten ya da durdurulan iş denetim kaydına bir satır
  yazar.
- **Önizleme** geniş ekranda listenin yanında yapışık durur, dar ekranda dokunulan satırın içinde açılır; okutulan ürün başa gelir.
  **Bas** düğmesi ve basılamıyorsa nedeni her genişlikte ekranın altında durur.
- **Ekranın metinleri** ayrı sözlükte (`shared/dil/etiket.ts`) ve ekranla birlikte iner: kafenin açılışı büyümez.
- **Köprü** (`server/lib/etiket-kopru.ts`): sunucunun açtığı küçük bir PowerShell süreci, klasörü veri klasöründeki
  `etiket-kopru`; özellik açılınca başlar, kapanınca durur, kafede hiç çalışmaz. Windows dışında ekran bunu söyler.
- **Deneme yazıcısı:** `ASILPOS_ETIKET_SANAL=1` (TSPL) `zpl203` (203 dpi Zebra) ya da `zpl300` (çözünürlüğünü söylemeyen
  Zebra; 300 dpi sorusu bununla denenir) ile sunucu gerçek yazıcı aramaz, giden baytları (Zebra'da kâğıda çıkanı)
  veri klasöründeki `etiket-sanal.bin`'e ekler (geliştirme, demo ve e2e). Yanına konan `etiket-sanal.bin.kagit` Zebra'nın
  rulosunda kalan etiket sayısıdır: 0'da kâğıt biter, dosya silinince rulo takılmış olur. Denetim: `tests/etiket-kasa.test.ts`,
  `tests/etiket-bekleme.test.ts`, `tests/etiket-kopru.test.ts`,
  `tests/etiket-cizim.test.ts`, `tests/etiket-icerigi.test.ts`, `tests/etiket-ekrani.test.ts` ve `e2e/perakende.mjs`
  `etiketAkisi`, `etiketIcerigi`, `etiketZebra`, `etiketBekleme`, `etiketCozunurluk`.

Mağazanın fiyatsız hediye fişi (0.95.0; `print.tsx` `HediyeFisi`) aynı iki yoldan ve aynı payla basılır; KDV ayarına bakmaz,
vergi hiç yazmaz.

**Kalın ve okunaklı yazı (30 Kasım 2026).** İnce yazı termal kâğıtta soluk çıkıyordu. Adisyon, müşteri ve işyeri
nüshası, X/Z, banka gün sonu ve deneme fişinde işletme adı, fişin adı, bölüm başlıkları (Ödemeler, Kasa…), ürün adı ve
sağ sütun (tutarlar, adisyon no, tarih) kalın; işletme adı (20 px), fişin adı (15 px), vurgulu satırlar (yer ve adisyon
no, kalan, pay, beklenen nakit, fark; 14 px) ve TOPLAM (18 px) gövdeden (12 px) büyük. Seçenek ve not gövde boyunda:
bar ve hazırlık işyeri nüshasını bunlardan okur. Fiş iki yolda da **görüntü olarak** basılır (doğrudan basmada 1 bitlik
raster, yoksa tarayıcının yazdırması): ESC/POS'un kalın (ESC E) ve büyük yazı (GS !) komutları yazıcının kendi yazısına
etki eder, görüntüye etmez; kalınlık ve boy bu yüzden biçemdedir, `server/lib/escpos.ts` komut eklemez. Consolas'ta
yalnız Regular ve Bold var (600 ve üstü Bold çizilir); eş aralıklı yazıda kalınlık harfin genişliğini değiştirmez,
satırlar eskisi gibi kırılır. Boy büyüdükçe satır kısalır ve fiş uzar: gövde 12 px'te kaldı, örnek fişler %3-8 uzadı.
Boylar tam sayı px: doğrudan basmada html-to-image yazı boyunu aşağı yuvarlar (10,5 px yazı 9,9 px basılıyordu, arada
boş satır kalabiliyordu). Tutar hiç kırılmaz, sığmayan sol metin alta kayar; TOPLAM satırı sığmazsa tutar alt satıra
iner ve sağa yaslanır (eskiden adı harf harf bölünüyordu). 58 mm kâğıt seçeneği yok (uç yalnız 576 nokta kabul eder);
biçem 48 mm yazı alanında da taşmaz. Denetim: `tests/fis-bicimi.test.ts` (kurallar ve satır genişliği hesabı) ve
`e2e/fis.mjs` (`npm run build`, sonra `node e2e/run.mjs --only=fis`: örnek fişler 80 mm'de iki basım yoluyla, paysız ve
4 mm sağ payla, ve 48 mm yazı alanında; taşma, kırılan tutar, kırılmayan uzun ad, ince kalan başlık; görüntüler `e2e/out/fis-*.png`).

Kiosktan çıkmak: **Alt+F4** (macOS'ta Cmd+Q). Personelin bunu kullanmaması için Windows'ta ayrı bir standart
kullanıcı hesabı önerilir.

Windows kurulumunda kasa bekçisi (`app\kasa-yazici.ps1 -Bekci`) kapatılan kasa penceresini yeniden açmaz (28 Kasım 2026'dan
beri; önceden 15 sn içinde açıyordu, §3 "Kapatınca kapanır"); yalnız kasa kısayolunun bıraktığı açma isteğini yerine getirir
ve çöken pencereyi yeniden açar (§3 "Çöken pencere geri gelir").
Bakım için (Windows ayarı, yazıcı kurulumu, başka bir program) Yönetim › Ağ ve uzaktan erişim › Bu bilgisayar ›
**15 dakika bakım arası** (`ayar.yonet`; `POST /api/admin/kasa-bakim`): bekçi o süre boyunca kısayolun bekleyen açma
isteğini de yerine getirmez, pencere sunucu gelince kendiliğinden açılmaz (`GET /api/kasa/bakim`, oturumsuz, yalnız bu
bilgisayardan; sunucuya ulaşılamazsa ara yok sayılır). Süre bitince ya da **Bakımı bitir**le bekleyen istek yine yerine
getirilir; kalıcı kapatma yoktur. Denetim kaydına yazılır. Kasa kısayolu (`-Ac`) aradan etkilenmez.
Bekçi pencereyi arka planda açar ama öne getirmez (başka bir programın üstüne fırlamaz).

**Bekçi sürümü 5 ve kendini yenileme (27 Kasım 2026).** Bekçi diskteki betiğin özetini 15 sn'de bir karşılaştırır;
otomatik güncelleme `app\`'i değiştirince (betik farklı) kilidini bırakıp yeni betikle yeniden başlar: sonraki pencere
kuralları oturum kapanmayı beklemez. Betik silme paylaşımıyla okunur (güncelleme o an `app\`'i taşıyabilir). Diskteki
betik 5'ten eskiyse (elle geri dönüş) çalışan bekçi sürer. 5'ten önceki bekçi (kendini yenilemeyi bilmez) kasa kısayolunun
güncellemeden sonraki ilk açılışında ya da oturum yeniden açılınca yenisiyle değişir.

**Hız** (28 Kasım 2026, sahibin isteği: "hızlandır"). Açılışı yavaşlatanlar kalktı: Win32 işlevleri (DPI, pencereyi öne
getirme) C# derlemesiyle (`Add-Type`, yavaş kasada 1-3 sn) değil bellekte kurulan tipten çağrılır; tarayıcı önbelleği her
açılışta değil kurulu derleme değişince silinir (§6 "Tarayıcının kendi önbelleği"); yazıcı sorgusu pencereden sonraya
alındı ve bir kez sorulur; bekçi turda tarayıcı süreçlerini bir kez sorar. Arayüzün kendisi de beklerken boş kalmaz:
`index.html` betik yüklenene dek `#root`'ta markalı açılış ekranını (uygulamanın zemini, AsilPOS simgesi ve adı; dış
kaynak yok, koyu temada koyu) gösterir, React ilk çizimde yerini alır (`tests/acilis-ekrani.test.ts`).

### Kasa programının günlüğü

`%LocalAppData%\LafPOS\logs\kasa-programi.log` (oturumdaki kullanıcının, kasa profillerinin yanında; 28 Kasım 2026).
1 MB'a varınca `kasa-programi.log.1`'e döner (tek yedek). Kasa kısayolu (`ac`) ve bekçi (`bekci`) aynı dosyaya yazar;
satır başında an, kip ve süreç numarası. İçinde: her açılışın adım süreleri tek satırda (`acilis: powershell … ms,
denetim … ms, acilis penceresi … ms, sunucu … ms, kasa penceresi … ms, bekci … ms, musteri ekrani … ms, yazicilar … ms;
toplam … ms`), açılış penceresinin göründüğü an, açılan pencereler, silinen önbellek, bekçinin gördüğü ve kapanan
pencereler (`exit_type` ve çıkış kodu, karar), yeniden açmalar, eski bekçinin değişmesi ve eskiden sessizce geçilen her
hatanın iletisi. PIN, parola, anahtar ya da istek gövdesi yazılmaz (`tests/masaustu-programi.test.ts`). Başlat menüsünde
kısayolu yok: dosya Not Defteri'yle açılır. Sunucunun günlüğü ayrı (`C:\ProgramData\LafPOS\logs\sunucu.log`).

### Müşteri ekranı ikinci ekranda (kendiliğinden)

Kasa bilgisayarına ikinci bir ekran takılıysa kasa programı (`app\kasa-yazici.ps1 -Ac`) müşteri
ekranını o ekranda tam ekran açar (`/musteri-ekrani?ekran=kasa`, ayrı Chrome profili `LafPOS\chrome-musteri`); zaten
açıksa yeniden açmaz. Kasa penceresi (Windows'ta, sunucunun çalıştığı bilgisayarda) bu ekrana kendiliğinden yansıtır:
adisyon açıkken kalemler ve tutar, ödemeden sonra teşekkür. İkinci ekranda Windows masaüstü görünüyorsa: ekranın
Windows'ta "Genişlet" modunda olduğuna bakın (Win + P › Genişlet) ve kasa kısayolunu kapatıp yeniden açın. Görünüm,
metinler, işletmenin logosu (`shared/isletme-logosu.ts`) ve boştayken gösterilen görseller (en çok 5, 10 sn'de bir döner;
`shared/musteri-gorselleri.ts`) Yönetim ›
Müşteri ekranı'ndan. Müşteri ekranı kasa penceresi kapalıyken de açık kalır (bekçi sürümü 11, 7 Aralık 2026; §3 "Müşteri ekranı hep
açık"): ikinci ekranda masaüstü ve duvar kâğıdı (§10, Kasa bilgisayarı modu) yalnız müşteri ekranı henüz açılmamışken
görünür (sunucu kalkmadan ya da bekçi çalışmıyorken). Kasa penceresi adisyon ekrandayken kapatılırsa adisyon görüntüsü
yenilenmez; ekran 90 sn sonra karşılamaya döner (`DISPLAY_ORDER_STALE_MS`, kalemler ve tutar müşteriye süresiz kalmaz).

Tarayıcı sayfayı çevirmeyi önermez: `index.html` sayfayı çevrilmez diye işaretler (`translate="no"` ve
`<meta name="google" content="notranslate">`). Pencere `--disable-features=Translate` ile açılsa da tarayıcının dili
Türkçe olmayan bilgisayarda müşteri ekranında "Google Translate" balonu çıkıyordu (28 Kasım 2026); işaret sayfanın
kendisinde olduğu için kasa, tablet ve Uzaktan'da da geçerli (`tests/ui-rules.test.ts`).

## 4. Uygulamanın kasa ayarları

- **Ekran kararmasın** (Yönetim › Ayarlar › Kasa ve gün, varsayılan açık): AsilPOS ekran kilidi ister (Screen
  Wake Lock); tabletler ve bar ekranı da gün boyu açık kalır.
- **Otomatik kilit** (dk): dokunulmazsa ekran PIN ekranına döner; kasa paylaşılıyorsa 2-5 dk önerilir.
- **Hatalı PIN sınırı**: aynı cihazda art arda 5 hatadan sonra 15 sn (her hatada ikiye katlanır, en çok 5 dk).
  Araya doğru PIN girmek sayacı sıfırlar ama hatalar ayrıca birikir: cihaz (yetkili onayında PIN'i soran kişi de)
  saatte 12'den fazla hatalı PIN deneyemez, kilit denetim kaydına alarm yazar. Yetkili onayında yanlış PIN ile
  işlemi onaylayamayan kişinin PIN'i aynı yanıtı alır, adı söylenmez. Patron olmayan personel yöneticisi de
  saatte 12'den fazla PIN veremez ("Bu PIN kullanılamaz" yanıtıyla PIN taranmasın; çakışma denetim kaydına
  düşer, o personelin PIN'i değiştirilmeli). Ağda 10 dakikada 30 hatalı PIN olursa son 7 günde AsilPOS'a doğru
  PIN'le girmemiş cihazlar bir süre giremez; kafedeki kasa, tablet ve telefonlar etkilenmez, denetim kaydına
  alarm düşer (ağa bilinmeyen bir cihaz bağlı olabilir).
- **Tam ekran**: kiosk kullanılmayan tablet ya da bilgisayarda kullanıcı menüsünden.
- Kasiyer rolü varsayılan olarak **kör kasa** sayar: ara raporu, beklenen nakdi ve kapanmış adisyonların
  ödeme dökümünü görmez, gün sonunda çekmeceyi sayıp yazar; fark yöneticinin ekranında (Yönetim › Roller ve
  yetkiler).
- **Personel tutarları** (kişi başına ciro) yalnız maliyet yetkisi olana görünür: X ve Z özetindeki personel
  satırları, personel raporu ve başkasının kapanmış adisyonunda garson, kalemi ekleyen ve ödemeyi alan kişi
  (adisyon raporunda Garson sütunu, CSV'de boş). Herkes kendi adisyonunu tam görür; açık adisyonda garson
  herkese görünür (masa planı, bar ekranı, hesap fişi). Kapanmış başka bir adisyonun fişi yeniden basılınca
  garson satırı çıkmaz.
- **Bir iş gününe tek Z.** Gece gün sonu alındıktan sonra satış gerekirse Kasa ekranında "Günü yeniden aç"
  (neden ve yetkili PIN'i ister, denetim kaydına alarm düşer); Z numarası aynı kalır, gün yeniden kapanınca
  lafmaliyet'teki kayıt güncellenir. Yeni gün 05:00'ten sonra açılır.

## 5. Tabletler, telefonlar, patron

- Aynı ağdaki cihazlar: `http://<kasa-ip>:4000`; adres ve karekod Yönetim › Ağ ve uzaktan erişim'de. Kurulum gerekmez.
- **Kasanın adresi değişirse** (modem bilgisayara yeni IP verdi; açık tabletler eski adrese sormayı sürdürür, kendileri
  bulamaz): kasa ağdaki cihazların bağlandığı adresleri hatırlar, açılışta ve dakikada bir kendi kart listesine bakar
  (`server/lib/adres-takip.ts`, ağa istek yok). Son bir haftada kullanılan bir adres iki tur üst üste hiçbir gerçek kartta
  yoksa (kasa yeni takılan başka karta geçtiyse on tur) giriş yapılmış bütün kasa ekranlarında "Kasa
  bilgisayarının ağ adresi değişti" satırı çıkar; dokununca yeni karekod açılır, PIN'i olan herkes okutabilir. Denetim
  kaydına yazılır, patronun telefonuna 08.00 ile 23.00 arasında bir bildirim gider (iki haber arası en az 6 saat; gidene dek
  eski adres dönerse hiç gitmez). "Tabletleri bağladım" satırı bütün ekranlarda kaldırır; kaybolan adres geri
  gelirse ya da 7 gün geçerse kendiliğinden kalkar. Kopan kablo, eklenen ikinci kart, sanal kart, Tailscale ve VPN
  değişiklik sayılmaz; yazıcının kendi ağı gibi hiçbir tabletin bağlanmadığı kart yeni adres diye gösterilmez
  (bilinen sınır: eski ağ dururken bağlanan yeni modem de böyle sayılır; eski ağ sonra kapanırsa kasa yenisini ancak bir cihaz oradan bağlanınca söyler); hiç tablet bağlanmayan kasada satır çıkmaz.
  Kasa Windows'a sabit IP yazmaz (başka cihazla çakışabilir, modem değişince kasa internetten kopar): kalıcısı modemdeki
  sabitlemedir (§1).
- Müşteriye dönük tabletin adresi kasa bilgisayarında `localhost` değil kasanın ağdaki adresidir (`src/lib/ag-adresi.ts`):
  adisyon ve mağaza satış ekranı › Müşteri ekranı'nda karekoduyla, Yönetim › Müşteri ekranı'nda yazıyla.
- **Ana ekrana ekleme (27 Kasım 2026):** kullanıcı menüsünde (kişi düğmesi › Bu cihaz ve oturum) **Ana ekrana ekle**
  cihaza göre yolu söyler ya da açar (`src/lib/pwa.ts`): iPad ve iPhone'da Safari › Paylaş › Ana Ekrana Ekle (kafenin
  ağındaki http adresinde de adres çubuksuz açılır); Chrome ve Edge güvenli adreste (https) kendi yükleme penceresini
  açar. Android'de kafenin ağındaki http adresi güvenli sayılmaz: tarayıcı menüsü › Ana ekrana ekle (Chrome, Samsung
  Internet, Firefox; satırın yol tarifi tarayıcı adı vermez) bir kısayol ekler ama adres çubuklu açılır ve "Ekran
  kararmasın" (Wake Lock) çalışmaz. Tam uygulama için https gerekir: Tailscale'in
  `tailscale serve` adresi (`docs/07-UZAKTAN-ERISIM.md`) ya da tablette `chrome://flags` › "Insecure origins treated as
  secure" alanına kasanın adresini (`http://<kasa-ip>:4000`) yazıp Chrome'u yeniden başlatmak. Uygulamanın kimliği ve
  kapsamı `public/manifest.webmanifest`'te (`id` ve `scope` `/`, `display: standalone`); sayfa önbelleğe alınmaz (`sw.js`
  Uzaktan'ın bildirimi ve adı özetli `/assets/` dosyaları; kasa onu kaydetmez), eklenen uygulama da her açılışta sunucunun güncel sürümünü alır. Kasa bilgisayarında
  (localhost) önerilmez ve tarayıcının kendi yükleme önerisi bastırılır: kiosk penceresinde yükleme çubuğu çıkmaz.
- Bar ekranı tableti: rol "Mutfak / Bar" olan personelle girilir, açılışta bar ekranı gelir.
- **Kasa yeniden başlarken sipariş kaybolmaz:** gönderilmemiş kalemler tablette saklanır. Gönderim kasaya
  ulaşamazsa (kasa yeniden başlıyor, Wi-Fi koptu) adisyonda "Kasaya ulaşılamıyor: N ürün bekliyor" yazar; tablet
  3 saniyede bir kasaya bakar ve dönünce aynı gönderim kimliğiyle kendiliğinden gönderir. Kasa aynı kimliği bir kez
  yazar: ilk deneme ulaşıp yanıtı kaybolduysa kalem ikinci kez yazılmaz (`src/lib/cart.ts` SendBatch,
  `tests/cevrimdisi.test.ts`, e2e akışı "kasa yeniden başlarken").
- Patronun dışarıdan erişimi: Tailscale (`docs/07-UZAKTAN-ERISIM.md`). AsilPOS'u modemden port açarak internete
  açmayın.

## 6. Yedek ve güncelleme

- Yedekler veri klasörünün `backups/`'ında günlük alınır (Yönetim › Ayarlar ve yedek): kurulum dosyasıyla
  `C:\ProgramData\LafPOS\backups`, git ile `data/backups/`. Haftada bir harici diske ya da buluta kopyalayın.
- Günlük yedekten sonra veritabanı bakımı (günde bir): WAL ana dosyaya yazılıp `lafpos.db-wal` sıfırlanır
  (`wal_checkpoint(TRUNCATE)`) ve SQLite sorgu istatistiklerini tazeler (`PRAGMA optimize`). Gün içinde beş
  dakikada bir PASSIVE denetim noktası; `journal_size_limit` 64 MB: yoğun bir günün şişirdiği `-wal` diski geri verir.
- Güncelleme (kurulum dosyasıyla kurulmuş kasa): kendiliğinden, aşağıda. Elle: yeni kurulum dosyasını çalıştırın
  (§2). Git ile: `git pull`, `npm ci`, `npm run build`, ardından sunucuyu yeniden başlatın (Windows'ta Görev
  Zamanlayıcı'da "LafPOS Sunucu"yu Sonlandır › Çalıştır; macOS'ta `launchctl kickstart -k gui/$UID/net.laffogato.lafpos`).

### Bulut yedeği

Günlük yedek (`backups\lafpos-<tarih>.db`) alınınca kasada sıkıştırılıp şifrelenir (AES-256-GCM; anahtar
`ASILPOS_CLOUD_SECRET`'ten, şube anahtarı varsa ondan türetilir, buluta hiç gitmez; `docs/07-UZAKTAN-ERISIM.md` §6) ve AsilPOS Uzaktan'ın verdiği 15 dakikalık imzalı adrese yüklenir
(Vercel Blob, özel depo `lafpos-yedek`; `server/sync/yedek.ts`, `api/_yedek.ts`). Dükkân başına son 30 yedek kalır;
gidemezse yarım saatte bir yeniden denenir. Durum ve "Şimdi yedekle": Yönetim › Ayarlar ve yedek › Bulut yedeği.

**Anahtar değişince** (27 Kasım 2026 incelemesi; `docs/07-UZAKTAN-ERISIM.md` §7): ladmin'in dağıttığı yeni Uzaktan anahtarı
gün sonunda yazılır, günün yedeği ise gün içinde eski anahtarla gitmiştir. Ertesi günün yedeğine dek buluttaki bütün
yedekler eski anahtarla şifreli kalırdı: o arada yeni anahtarla kurulan bilgisayar hiçbirini açamazdı. Artık:
- Sunucu yeni anahtarla açılınca ilk yedek turunda (yarım dakika) veritabanının şimdiki hâli yeni anahtarla hemen
  yüklenir. Son yüklemenin anahtarı izinden (`yedek.bulut` `lastKey`: anahtarın özeti, kendisi değil) bilinir; yükleme
  gidemezse yarım saatte bir yeniden denenir. Anlık kopya yükleme bitince silinir.
- Ayarlar dosyasındaki ortak ya da şube anahtarı başka değere geçince (ladmin'in dağıtımı, Bağlantı bilgileri, kurulum
  kodu) eski değer `ASILPOS_CLOUD_SECRET_ONCEKI` / `ASILPOS_CLOUD_SUBE_SECRET_ONCEKI` satırında kalır (dosyanın
  adlandırmasıyla; kurulu kasada eski önekle). Geri yükleme önce şimdiki anahtarları, sonra bunları dener: değişimden
  önce alınmış yedek de aynı kasada açılır. Yalnız bir önceki değer tutulur; bu satırla hiçbir istek imzalanmaz.

**Geri yükleme** (yalnız patron, kendi PIN'iyle, gün kapalıyken, Windows kurulumunda): "Buluttan geri yükle" yedeği
seçtirir; seçilen yedek indirilir, çözülür, SQLite olduğu doğrulanır ve veri klasöründe `geri-yukle\hazir.db` olarak
bekler. Sunucu kapanır; bekçi açmadan önce mevcut veritabanının kopyasını alır
(`backups\lafpos-geri-yukleme-oncesi-<an>.db`) ve yedeği yerine koyar (`geri-yukle.mjs`), AsilPOS yarım dakikada
yeniden açılır. **Yeni bilgisayarda:** AsilPOS'u kurup ayarlar.env'e aynı `ASILPOS_CLOUD_URL` ve `ASILPOS_CLOUD_SECRET`
yazılınca eski bilgisayarın yedekleri listede "Kurulum" seçiminden bulunur (şube anahtarı varsa o da yazılır: şube
anahtarıyla alınmış yedekler onunla, öncekiler ortak anahtarla açılır). Denetim kaydına yazılır. **Başka şubenin
yedeği** (27 Kasım 2026) şubesi belli kasaya yüklenmez: yedeğin şubesi kasanınkinden farklıysa 409 `wrong_branch`, hazır
dosya bırakılmaz (`docs/03-ENTEGRASYON.md` §4c).

### Otomatik güncelleme (anahtarsız)

Kasa yeni sürümü kendisi alır; sahibin anahtar ya da ayar girmesi gerekmez.

- **Kanal:** Vercel'deki `lafpos` projesi (adı değişmedi) her `main` derlemesinde `npm run kanal`'ı koşar
  (`scripts/kasa/windows/kurulum/kanal.mjs`): `dist/web/guncelleme/surum.json` ve `lafpos-app-<build>.zip`.
  Zip kurulumun `app\` yüküdür (`node.exe` ve `better_sqlite3.node` hariç), kasa arayüzü Uzaktan derlemesinden
  ayrı derlenir. `build` HEAD commit'inin unix zamanı (`git log -1 --format=%ct`; Vercel derlemesi HEAD commit'ini
  görür, 21 Kasım 2026'da doğrulandı; git geçmişi hiç yoksa derlemenin anı): aynı commit'in kurulum dosyası ve kanalı aynı numarayı taşır, kurulu derleme
  `app\package.json`'da. Manifest zip'in SHA-256'sını ve boyunu, Node ve better-sqlite3'ün sürümünü ve
  özetini (`surumler.mjs`) taşır. `vercel.json` `/guncelleme/*`'ı `index.html`'e çevirmez; `surum.json` her
  istekte yeniden doğrulanır (ETag), zip değişmez önbellekte. Paketin açık adreste durması yeni bir şey açmaz:
  aynı sunucu kodu herkese açık demoda (`/demo`).
- **Kasadaki güncelleyici** (`guncelle.mjs`, bekçinin içinde): sırayla
  `https://lafpos.laffogato.net/guncelleme/surum.json`, `https://lafpos.vercel.app/guncelleme/surum.json`; yalnız
  HTTPS, başka hosta yönlendirme reddedilir (better-sqlite3'ün GitHub dosyası yalnız GitHub'ın depolama hostlarına).
  Açılışta gün kapalıysa sunucu yanıt verir vermez (5 sn'de bir sorulur), gün açıksa açılıştan 2 dk sonra; sonra 3 dk'da
  bir (`CHECK_EVERY_MS`; KAPANIŞTA-GÜNCELLE, aşağıda). Yeni derleme varsa zip'i indirip boyunu ve SHA-256'sını
  doğrular; Node ya da better-sqlite3 değiştiyse nodejs.org'dan ve WiseLibs'in GitHub sürümünden indirip manifestteki
  özetle doğrular. İndirilenler `C:\ProgramData\LafPOS\guncelleme\indirilen`.
- **Kurulum yalnız açık iş günü yokken:** güncelleyici sunucuya `GET /api/kasa/guncelleme-durumu` ile sorar
  (oturumsuz, yalnız bu bilgisayardan: yerel ağ ve Tailscale 403; yanıtta yalnız `dayOpen`, Merkez'in hedefi
  `merkez`, satış/ödeme sürüyor mu `mesgul` ve cihazda banka gün sonu sürüyor mu `eod`). Gün açıksa 5 dk'da
  bir yeniden sorar. Gün kapalı ama yazarkasada banka gün sonu sürüyorsa (`eod`; gün kapanınca arka planda başlar,
  en çok 3 dk) de bekler, 15 sn'de bir yeniden sorar (`EOD_POLL_MS`): sunucu o sırada durursa gün sonunun sonucu
  belirsiz kalır.
  Gün kapalıyken öbür meşguliyet (`mesgul`, ör. bekleyen yazarkasa sepeti) beklenmez, kurulumu süresiz tutmasın
  (`docs/04-YAZARKASA.md` §8.5). Sıra: yük `app.yeni`'ye açılır (yerel modül eskisinden ya da indirilenden, yeni Node
  `node.yeni`'ye), sunucu düzgün durur, veritabanı `backups\lafpos-guncelleme-<build>-<tarih>.db` olarak
  kopyalanır (son 5 güncelleme kopyası kalır), `app` → `app.eski`, `app.yeni` → `app`; yeni sürüm (bekçi ve
  sunucu) deneme olarak açılır. 60 sn içinde `/api/health` yeni derlemeyi söylerse deneme düzgün kapanır, bekçi 75
  koduyla çıkar, başlatıcı onu yeni sürümle açar. Söylemezse `app.eski` geri gelir, sunucu eski sürümle açılır ve
  o derleme bir daha denenmez (durum "Eski sürüme dönüldü"). `app.eski` elle geri dönüş için bir sonraki
  güncellemeye kadar durur.
- **Şimdi güncelle** (Yönetim › Ayarlar ve yedek › Sürüm ve güncelleme; `POST /api/admin/guncelleme`, `ayar.yonet`):
  sunucu `guncelleme\istek.json` yazar, bekçi 2 sn'de bir bakar, dosyayı siler ve güncelleyiciye iletir
  (`requestNow`): kanala hemen sorar, yeni sürüm varsa indirir ve kurar. Gün kapalıysa hemen kurulur; gün açıkken
  patron onaylarsa (`simdi`, AsilPOS bir dakika kadar kapanır, tabletler bekler) hemen, onaysız istek gün sonundan sonra.
  Otomatik güncelleme kapalıyken de çalışır (kapalıyken kendiliğinden denetim olmaz, yalnız düğmeyle). Kafede basılan
  düğme Merkez'in tutmasını aşar (kanalın son sürümü; Merkez'de dükkân "elle"deyken otomatik denetim kurmaz, düğme kurar);
  sorun çıkmış sürüm bir daha denenmez. İki dakikada alınmayan istek beklenmez (bekçi çalışmıyor), bekçi de
  10 dakikadan eski isteği yok sayar. Kurulum bitince kart yeni derlemeyi görür ve "Yenile" önerir. Denetim kaydına
  `guncelleme` düşer. Yalnız Windows kurulumunda (bekçi); git ile çalışan sunucuda düğme yok.
- **Kurulumdan hemen sonra** (28 Kasım 2026): kurulum dosyası (`asilpos.nsi`) sunucuyu açmadan önce aynı dosyayı aynı
  biçimde yazar (`{"at":<ms>,"by":"kurulum","simdi":false}`). Bekçi açılışta alır, kanala hemen sorar (ilk denetimin iki
  dakikasını beklemez); daha yeni sürüm varsa indirir ve gün kapalıyken kurar, gün açıkken asla. Düğme gibi Merkez'in
  tutmasını aşar (siteden kurulum da zaten kanalın son sürümünü kurar). Kimsenin basmadığı bu istek otomatik güncelleme
  kapalıyken (`ASILPOS_GUNCELLEME=kapali`) yok sayılır (`bekci.mjs` `takeRequest`, `tests/kurulum-yenile.test.ts`).
  Siteden kurulum istek yazmaz: kanalın son sürümünü zaten kurar.
- **Gün sonunda hemen** (KAPANIŞTA-GÜNCELLE, 4 Aralık 2026; Marina kasası gün sonundan 4 dk sonra kapatıldığı için 0.13.0'da
  kaldı: kurulum gün kapanınca 5 dk'da bir soruluyordu, açılışta ilk denetim 2 dk sonraydı). Gün sonu alınınca, banka gün
  sonu bittikten sonra (Pavo yoksa hemen) sunucu `istek.json`'a `{"by":"gun-sonu","simdi":false}` yazar (bekleyen elle
  istek varsa yazmaz; `server/lib/surum.ts` `requestUpdateAfterDayClose`). Bekçi bunu güncelleyicinin gün sonu yoluna
  verir (`dayClosed`): indirilmiş sürüm varsa hemen kurulur, yoksa kanala hemen sorulur, varsa indirilip kurulur. Elle istek
  değildir: Merkez'in hedefi, sabitleme ve menü kipi geçerli, otomatik güncelleme kapalıyken yok sayılır. Gün sonu
  penceresinin alt satırı (`GET /api/admin/guncelleme/kapanis?since=`, `kasa.gun` ya da `ayar.yonet`): "Yeni sürüm var
  mı bakılıyor; bilgisayarı kapatmayın" → "Güncelleme kuruluyor, bilgisayarı kapatmayın (1–2 dk)" → "Güncelleme
  kuruldu. Kapatabilirsiniz" (kurulacak sürüm yoksa "Kapatabilirsiniz"; kurulamadıysa eski sürüm çalışıyor ve sonraki
  açılışta yeniden denenir der, sormayı sürdürür: güncelleyici 3 dk sonra yeniden denerse yeniden "kuruluyor"). Bekçi isteği
  alınca durum dosyasına anını yazar (`sonIstek`): pencere kanala sorulana dek bekler. Otomatik gün sonu da aynı isteği yazar. Kurulum
  sırasında sunucu kapalıyken son ileti kalır; pencere açıkken sayfa kendiliğinden yenilenmez, "Bitti"den sonra yeni
  sürüme geçer. Windows kurulumu değilse eski not ("10 dakika açık bırakın"). 60 sn'de açılmayan sürüme dönüş aynen
  geçerli. **Açılışta:** gün kapalıysa ilk denetim 2 dk beklenmez (`firstCheck`): kasa gün sonundan hemen sonra
  kapatılsa da sabah açılınca, gün açılmadan kurulur. Gün açıkken davranış değişmedi.
- **Uzaktan'dan Şimdi güncelle** (AsilPOS Uzaktan › Merkez › dükkân › "Şimdi güncelle"; `POST /api/merkez/simdi-guncelle`):
  Merkez dükkânın hedefini kanalın son derlemesi yapar ve isteğin anını (`guncelleIstek`) saklar. Kasa bunu bir sonraki
  nabzın yanıtında alır (en geç 5 dakika; ayrı istek yok) ve kasadaki düğmenin yazdığı `istek.json`'un aynısını yazar,
  her zaman `simdi: false`: uzaktan istek gün açıkken asla kurdurmaz, yeni sürüm gün kapalıysa hemen, açıksa gün
  sonundan sonra kurulur. Her istek bir kez işlenir (`sync_state` `merkez.istek`) ve denetim kaydına `guncelleme`
  (kullanıcısız, "Merkez'den güncelleme istendi") yazılır; kasa sonraki nabızda aldığını bildirir (`istekAlindi`),
  panelde "Güncelleme istendi" rozeti düşer. Bekçisiz kurulumda istek yazılmaz, denetim kaydı bunu söyler
  (`server/sync/merkez.ts` `takeRemoteUpdate`, `tests/merkez.test.ts`).
- **Kapatma:** `ayarlar.env`'de `ASILPOS_GUNCELLEME=kapali` (düğme yine çalışır).
- **Durum:** `C:\ProgramData\LafPOS\guncelleme\durum.json` (bekçi yazar, sunucu okur); Yönetim › Ayarlar ve yedek ›
  "Sürüm ve güncelleme" kartı kurulu sürümü, durumu, son denetimi ve son güncellemeyi gösterir; düğmesi "Şimdi güncelle".
  Kanala ulaşılamaması hata sayılmaz: kart son denetimin sonucunu yazar.
- Testler: `tests/guncelleme.test.ts` (manifest, karar, durum, kurulum ve geri dönüş akışı),
  `tests/guncelleme-sunucu.test.ts` (sunucunun iki ucu ve kart). Kurulum derlemesinin denemesi
  (`npm run kurulum:windows`) derleme numarasını, gün sorusunu ve durum dosyasını da sınar.

### Kasada seçim: Şimdi güncelle ya da Gün sonunda güncelle

Kasanın kendi bulduğu yeni sürüm indirilip gün açıkken beklediğinde kasada (gün açıp kapatan ya da ayar yetkisi olan kişiye)
bir pencere çıkar (`src/components/UpdateOffer.tsx`, `GET/POST /api/admin/guncelleme/teklif|secim`). Merkez'den gönderilen
sürümde çıkmaz (aşağıda).

- **Şimdi güncelle:** AsilPOS bir dakika kadar kapanıp kendiliğinden açılır. **Satış ya da ödeme sürerken kurulmaz**
  (`server/lib/mesgul.ts`: işlenen satış/ödeme isteği, son 5 saniyedeki yazma, yazarkasada bekleyen sepet, cihazda süren
  banka gün sonu); düğme o an reddedilir, güncelleyici de kurmadan hemen önce yeniden sorar ve kasa boşalana dek 5 sn'de
  bir bekler (en çok 15 dk, sonra gün sonuna kalır). Yeniden açılınca ekranlar kendiliğinden yenilenir ve **kaldığı
  yerden devam eder** (`src/lib/buildWatch.ts`): açık masalar ve adisyonlar veritabanında, gönderilmemiş sepet ve oturum
  cihazda, açık ekran adreste durur. Kurulum sorun çıkarırsa eski sürüme dönülür (aşağıdaki geri dönüş) ve kasiyere
  söylenir.
- **Gün sonunda güncelle:** eski davranış; gün kapatılınca (Z'den sonra) kurulur. Gün kapanınca yazarkasada banka gün
  sonu başladıysa güncelleyici onun bitmesini bekler (en çok 3 dk; 5 dk'da bir yeniden sorar), sonra kurar.

Seçim sürüme bağlıdır (yeni sürümde yeniden sorulur) ve Merkez'e nabızla bildirilir: panelde her dükkânın durumu
**Güncel / Kasada seçim bekliyor / Gün sonunda kurulacak / Sorun çıktı** olarak görünür.

**Merkez'den gönderilen sürüm kasada sorulmaz.** Uzaktan › Merkez › **Güncellemeyi şimdi gönder**, dükkânın "Şimdi
güncelle"si ve "Otomatik" kasaya en geç 5 dakikada ulaşır; gün kapalıysa hemen, açıksa gün sonunda kurulur
(`server/sync/merkez.ts` `effectiveUpdateChoice`; kasada o sürüm için daha önce seçim yapıldıysa o geçerli). Gün açıkken
beklemeden kurmak isteyen patron kasada **Yönetim › Ayarlar ve yedek › Şimdi güncelle**'ye basar.

Zorunlu test: `e2e/flows.mjs` "Şimdi güncelle: kasa yeni sürümle açılınca aynı masa ve aynı sepetle devam eder".

### Güncellemeden sonraki ilk açılış yeni sürümle (27 Kasım 2026 düzeltmesi)

Otomatik güncellemeden sonra sahip kasayı (kiosk penceresi ya da tarayıcı) ilk açtığında eski sürüm (eski yeşil kenar
çubuğu) görünüyor, elle yenileyince düzeliyordu. İki yol vardı:

1. **Tarayıcı önbelleği.** Sunucu kökü (`/`, kasa penceresinin adresi) ve derleme dosyalarını önbellek başlığı olmadan,
   yalnız Last-Modified ile veriyordu. Chrome böyle yanıtı sezgisel olarak, son değişikliğin yaşının onda biri kadar
   (birkaç gün önce kurulmuş sürümde saatlerce) sunucuya sormadan açar: güncellemeden sonraki ilk açılışta eski
   `index.html` eski betiği önbellekten yüklüyordu. Artık arayüz sayfası (kök, `/index.html`, arayüz yolları) hiç
   saklanmaz (`no-store`; `no-cache` yeni açılışta sordururdu ama geri gelişte ve oturum geri yüklemesinde tarayıcı saklı
   sayfayı sormadan açar), adı içerik özeti taşımayan dosyalar (sw.js, manifest, simgeler) her açılışta sorulur
   (`no-cache`), adına Vite'ın özetini koyduğu `/assets/` dosyaları bir yıl önbellekte kalır (`server/app.ts`
   `arayuzOnbellegi`).
2. **Güncellemeden hemen önce açılmış sayfa.** Kasa sabah açılınca kasa penceresi eski sunucudan gelir; güncelleme
   (gece kapalıysa) açılışta, gün açılmadan kurulur. Giriş ekranında canlı bağlantı olmadığı için sayfa sunucunun
   yenilendiğini görmüyor, girişten sonraki ilk derleme sorusu yeni sunucuya gidiyor ve eski sayfa yeni derlemeyi "bu
   sürüm" sanıp hiç yenilenmiyordu. Artık sayfa kendi ana betiğini sunucunun `index.html`'indekiyle karşılaştırır
   (`src/lib/buildWatch.ts`): açılışta, canlı bağlantı yokken (giriş ekranı, müşteri ve çağrı ekranı, kopukluk) dakikada
   bir, ekrana dönünce ve canlı bağlantı her kurulduğunda. Farklıysa sayfa bir kez kendiliğinden yenilenir (açık pencere
   kapanınca; oturum varsa "Yeni sürüm kuruldu" der); yenilemeden sonra da farklıysa döngüye girmez.

**Tarayıcının kendi önbelleği** (27 Kasım 2026 incelemesi): kasa bekçisi ve kasa kısayolu kasa penceresini ya da müşteri
ekranını yeni bir tarayıcı süreciyle açmadan önce o profilin HTTP önbelleğini (`%LocalAppData%\LafPOS\chrome`, `\edge`
ve `\chrome-musteri` altında `Default\Cache`) siler (`app\kasa-yazici.ps1` `Clear-BrowserCache`). Yalnız o profilin
tarayıcısı açık değilken, pencere kilidinin altında; oturum, ayarlar ve yerel depolama kalır. Böylece eski sunucunun
başlıksız verdiği ve profilde kalmış `index.html` güncellemeden sonra kullanılmaz. 28 Kasım 2026'dan beri her açılışta
değil, yalnız kurulu derleme (`app\package.json` `build`) o profilin son silindiği derlemeden farklıysa silinir: her
açılışta silmek arayüz dosyalarını yeniden yükletip açılışı yavaşlatıyordu. Profilin son silindiği derleme kasa
profillerinin yanındaki `onbellek-derleme.txt`'de (`profil=derleme` satırları); önbellek tam silinemezse yazılmaz,
sonraki açılışta yeniden denenir. Derleme okunamazsa (git ile çalışan kurulum) eskisi gibi her açılışta silinir.

**Bu sürüme geçişte bir kez:** yeni denetim yeni sürümün betiğindedir. Bu düzeltmeyi getiren güncelleme kurulurken eski
sürümün giriş ekranı açıksa o açık sayfa bir kez daha eski görünebilir: elle yenileyince (F5) düzelir. Bilgisayar
yeniden başlayınca ya da pencere kasa kısayoluyla açılınca önbellek silindiği için görünmez (güncellemeden önce başlamış
bekçi eski betiği çalıştırmaya devam eder, yenisini bilgisayar yeniden açılınca alır). Sonraki güncellemelerde görünmez.
Bekçi sürümü 5'ten beri bekçi de güncellemeyle kendini yeniler (§3). Gerçek Windows'ta, kafede kurulu sürümden bu
derlemeye güncellemeyle her CI koşusunda denenir (§9).
Testler:
`tests/arayuz-onbellek.test.ts`; e2e akışları "Güncellemeden sonra ilk açılış", "Eski sürümle açılan sayfa" ve "Giriş
ekranı güncellemeden sonra".

### İnternet yokken ve internet gelince

Uçtan uca denemesi `e2e/internet.mjs` (sahte lafmaliyet ucu kapalı ve açık). İnternetin dönüşü yapılandırılmış
adreslerin kendi portuna TCP ile denenir (adreste port yoksa https 443).

Kasa yerel sunucudur: satış, masa, ödeme ve Pavo internetsiz çalışır; açılışta ve arayüzde interneti bekleyen bir
şey yoktur (yazı tipleri ve görseller pakette, site menüsü kurulumda gelir).

- Dışarı gidecek kayıtlar kaybolmaz: lafmaliyet gün sonu ve sitenin Satışta yazımları giden kutusunda (`outbox`),
  AsilPOS Uzaktan özeti bir sonraki itmede, online siparişler bir sonraki çekimde.
- Elle Tükendi / Satışa aç internetsiz de çalışır: kasada hemen geçerli, kasiyer "İnternet yok: kasada uygulandı, site
  internet gelince güncellenecek" uyarısını görür, sitenin yazımı giden kutusunda bekler (aynı ürüne yeni değişiklik
  gelirse yalnız sonuncusu gider). İnternetin olmadığı biliniyorken siteye hiç denenmez, dokunuş beklemez. Sitenin
  açık reddi (4xx) ve Tükendi kilidi bugünkü gibi (`docs/03-ENTEGRASYON.md` §2.3 "İnternet yokken Tükendi").
- İnternetin durumu yeni istek atmadan izlenir (`server/lib/internet.ts`): imzalı her isteğin sonucu yazılır, ağ
  hatası "yok", yanıt gelen istek (hata koduyla da) "var". İnternet yokken dakikada bir yapılandırılmış hostlardan
  birine yalnız TCP bağlantısı denenir (HTTP isteği yok).
- İnternet gelince (`server/sync/catch-up.ts`) giden kutusunun artan beklemesi (6 saate kadar) beklenmez, bir kez
  gönderilir: lafmaliyet, site, Uzaktan özeti ve online sipariş çekimi (kendi bütçesiyle). İki dönüş eşitlemesi
  arasında en az 5 dakika (AGENTS.md kural 6). Tam bir kez: gönderimler kendi sırasıyla (aynı anda iki kez
  çalışmaz), gönderilen satır `sentAt` alır, kalıcı reddedilen kayıt yeniden denenmez (`tests/internet-donusu.test.ts`).
- Asil yönetim paneli dönünce de böyledir (28 Aralık 2026): internet varken panel yanıt veremediyse bekleyen gün sonları,
  mal girişleri ve stok bildirimleri panelin ilk iyi yanıtından sonra bir kez hemen gider (aynı 5 dakikalık pay; siteye ve
  Uzaktan'a istek gitmez). Gün sonları gün sırasıyla gider, en eskisi önce. Bir gün sonu 12 saattir gidemiyorsa patronun
  telefonuna gündüz tek bir haber gelir, üç günü geçerse bir kez daha (`docs/03-ENTEGRASYON.md` §4.2, §4.2a, §4.11; `tests/panel-kesintisi.test.ts`,
  `tests/panel-gun-sirasi.test.ts`).
- Bekleyen kayıt sayısına mal girişleri de girer; Asil yönetim panelinin reddettiği mal girişi kendiliğinden gitmediği için
  girmez, Genel bakış'ta "Dikkat"te ayrı yazar; Mal girişi › Son girişler'de "Reddedilenleri gördüm" denince kalkar.
- Durum alanında (üst çubuk) "İnternet yok · N kayıt bekliyor", hepsi gidince yarım saat "Bekleyenler gönderildi";
  her şey yolundayken ve dış bağlantı kurulmamış kasada rozet yok. Yönetim › Genel bakış › Sistem sağlığı'nda
  "İnternet" satırı ve her sistemin son başarılı gönderimi (site menüsü, online siparişler, lafmaliyet, AsilPOS
  Uzaktan).
- **Şerit (30 Kasım 2026):** internet yokken ve site (online sipariş çekimi açık) ya da canlı bir paket platformu
  bağlıyken her kasa ekranının üstünde sakin bir şerit: "İnternet yok: online ve paket siparişleri gelmiyor, satış
  sürüyor". Bekleyen kayıt olmasa da görünür, düğmesi ve sesi yok, internet gelince kendiliğinden kalkar (en geç bir
  dakika). Bağlantı kurulmamış kasada çıkmaz (`GET /api/sync/internet` yanıtındaki `online`; eski arayüz alanı yok sayar).
- **Anlaşılır hata:** dışarıya giden bir istek yanıt alamazsa (ad çözülemedi, bağlantı kurulamadı, zaman aşımı) ekran
  503 yanıtının cümlesini ve kodunu yazar (K-501, `server/app.ts`). Kasanın kendi hataları 500 kalır: ekranda nedenin kodu
  (disk dolu K-101, kayıt dosyası kilitli K-102 ya da bozuk K-103, tanınmayan K-900) ve hata kaydının numarası yazar
  (`docs/UYARILAR.md`).
- **Online siparişin aşaması:** internet yokken "Hazırlanıyor", "Hazır" (masaya götürüldü, kuryeye verildi) ve "Teslim
  edildi" 8 sn beklemeden kasada uygulanır, kasiyer "İnternet yok: kasada uygulandı, site internet gelince
  güncellenecek" bildirimini görür; yazım sitenin giden kutusunda bekler (sipariş başına tek kayıt, son basılan
  aşama). Gitmeden gelen sipariş listesi kasadaki aşamayı geri almaz. İnternet gelince bir kez gider; gel-al siparişi
  internetsizken hazır ve teslim edildiyse site önce hazırı, sonra teslimi alır; gönderilirken yeni bir aşamaya
  basılırsa o da son durumla gider. Site kabul etmezse (sipariş sitede iptal ya da iade edildi, kapandı) cihazlarda
  uyarı çıkar, denetim kaydına düşer, kasadaki aşama sitenin durumuna döner.
- **Saat koruması:** kasa bilgisayarının saati son gün sonundan geride ya da tarihi son iş gününden önceyse gün
  açılmaz: "Kasa bilgisayarının tarihi ya da saati yanlış görünüyor; bilgisayarın saatini düzeltip yeniden deneyin"
  (yalnız kasadaki kayıtlara bakar, internet istemez). Pil biten ya da elle geri alınan saatle açılan gün yanlış
  tarihe yazılırdı.
- **Görseller:** internet yokken önbellekte olmayan ürün görseli indirilmeye çalışılmaz, kart hemen baş harflerle
  çizilir; internet gelince indirilir.
- **Porsiyon doldurma:** porsiyonu biten (kapalı) siteye bağlı ürün sayaç doldurulunca internet yokken de kasada açılır,
  sitenin yazımı Tükendi'deki gibi giden kutusunda bekler. Sitenin açık reddi (4xx) bugünkü gibi hiçbir şeyi
  değiştirmez.
- **Patron bildirimleri:** internetsizken kuyrukta en çok 20 bildirim bekler; kasa farkı ve "gün sonu gitmedi" öncelikli
  (kuyruk dolunca önce öbürleri düşer, bunlar 7 gün bekler). Yine de düşerse denetim kaydına "Telefon bildirimi
  gitmedi" yazılır.

#### İnternet yokken ne çalışır, ne çalışmaz (sahibin okuyacağı kısa liste)

Çalışır (kasa kendi bilgisayarında çalışır, internete ihtiyacı yok):

- Satış, masa, adisyon, ödeme (nakit, POS cihazı kablo ya da yerel ağla bağlıysa kart), fiş yazıcısı, bar ekranı,
  tabletler (aynı Wi-Fi'de), gün açma ve gün sonu, raporlar.
- Tükendi / Satışa aç, porsiyon doldurma, online siparişi "Hazırlanıyor / Hazır / Teslim edildi" yapmak: kasada hemen
  geçerli, site internet gelince güncellenir.

Çalışmaz ya da bekler (internet gelince kendiliğinden tamamlanır, bir şey yapmanız gerekmez):

- Yeni online siparişler (site, uygulama, masa QR) ve paket platformu siparişleri (Yemeksepeti, Getir, Trendyol)
  kasaya gelmez: ekranın üstündeki şerit bunu söyler. Bu sürede siparişleri platformun kendi tabletinden ya da
  uygulamasından takip edin.
- Gün sonunun Asil yönetim paneline gidişi, AsilPOS Uzaktan'daki canlı özet ve patronun telefon bildirimleri: kuyrukta
  bekler, internet gelince gider.
- Site menüsünün ve fiyatların eşitlenmesi, daha önce hiç açılmamış ürün görselleri, otomatik güncelleme ve bulut
  yedeği.
- Kart ödemesi internet isteyen bir POS cihazındaysa (cihazın kendi bağlantısı) cihaz izin verdiği kadar çalışır; POS
  cihazı yanıt vermezse ödeme penceresi "POS cihazını kapatıp açın, sonra Yeniden dene" der.
- Bilgisayarın saati internetten düzeltilemez: saat yanlışsa gün açılmaz, saati elle düzeltin.

## 7. Boşta kaynak kullanımı

Kasa bilgisayarı gün boyu açık; AsilPOS boşta işlemci ve bellek yemesin diye:

- **Sunucu:** JavaScript belleği bilgisayarın belleğinin dörtte biriyle sınırlı (1024-4096 MB; bekçi, §2). AsilPOS
  Uzaktan'a (`docs/07-UZAKTAN-ERISIM.md` §4) özet değişmediyse gitmez: gün kapalıyken (gece) beş dakikalık nabız
  yalnız değişiklikte ya da son itmenin üstünden 15 dakika geçtiyse gider (boşta 15 dakikada bir); gün açıkken
  nabız sürer. Özet zlib'in iş havuzunda sıkıştırılır, kasanın istekleri beklemez.
- **Kasa ekranı:** paket platformu şeridinin saniyelik geri sayımı yalnız onay bekleyen sipariş varken işler;
  platform listesi yalnız bir platform açıkken (deneme ya da canlı) ya da bekleyen sipariş varken 30 sn'de bir
  yoklanır, yeni sipariş canlı akışla zaten gelir. "Hazır" nabzı (salon kartı, teslim ekranı) yalnız transform
  ve opacity canlandırır: ekran kartında döner, kare kare yeniden boyanmaz; hareket azaltmada durur.

## 8. Ad değişikliği (26 Kasım 2026)

Ürünün adı AsilPOS oldu; kurulu kasa olduğu gibi çalışmaya devam eder, yeniden kurmak gerekmez. Değişmeyenler (kurulu
kasada, eski güncelleyicide ve öbür sistemlerde yazılı; liste `shared/eski-adlar.ts`):

- Klasörler: `C:\Program Files\LafPOS`, `C:\ProgramData\LafPOS` (veritabanı `lafpos.db`, yedekler `backups\lafpos-*`),
  kasa ekranının tarayıcı profilleri (`%LocalAppData%\LafPOS\chrome`, `…\LafPOS\edge`, `…\LafPOS\chrome-musteri`).
- Görev Zamanlayıcı ve güvenlik duvarı: `LafPOS Sunucu`; Uygulamalar kaydının anahtarı `Uninstall\LafPOS` (görünen adı
  AsilPOS), siteden kurulumun kaldırıcısı `LafPOS-Kaldir.ps1`.
- Güncelleme kanalı `https://lafpos.laffogato.net/guncelleme/` ve `https://lafpos.vercel.app/guncelleme/`, yükün adı
  `lafpos-app-<build>.zip`. Siteden kurulum iki adla yayımlanır: `AsilPOS-Kur.cmd` ve eski bağlantılar için
  `LafPOS-Kur.cmd` (aynı dosya).
- Ayarlar: sunucu, bekçi ve güncelleyici önce `ASILPOS_*`'u, yoksa eski adı (`LAFPOS_*`) okur; bekçi sunucuya iki adı da
  verir. 13 Aralık 2026'dan (0.51.1) beri Yönetim › Bağlantı bilgileri, ladmin'in kurulum kodu ve anahtar dağıtımı
  dosyaya yeni adla yazar ve yazdıkları her seferde dosyadaki `LAFPOS_*` satırlarını yerinde `ASILPOS_*`'a çevirir
  (sıra, yorumlar ve satırın biçimi kalır; önceki değerin `_ONCEKI` satırı da). Aynı ayar iki adla durmaz: ikisi birden
  varsa bugün geçen değerle tek `ASILPOS_*` satırı kalır (tanımlı yeni ad; `ASILPOS_SECRET` boşsa dolu eski ad).
  Kaldırılan ayarın iki adı da silinir. Dosyaya hiç yazılmamış kasada eski adlı satırlar olduğu gibi okunur. Geri
  dönülebilen derlemelerin hepsi iki adı da okur (ad değişikliği 0.3.0'dan beri).

Değişenler ilk güncellemede kendiliğinden yenilenir: Başlat menüsü `AsilPOS` klasörüne taşınır, masaüstü ve Başlangıç'taki
kasa kısayolu `AsilPOS Kasa` olur (eskisi silinir; kaldırma ve tarayıcı kısayolu yeni klasöre taşınır). Kurulum
klasörüne `AsilPOS-Kasa.bat` ve `asilpos.ico` gelir; eski kısayollar için `LafPOS-Kasa.bat` yenisine yönlendirir
(yalnız `AsilPOS-Kasa.bat` konabildiyse; konamadıysa eski kısayollar ve eski dosya olduğu gibi kalır, sonraki açılışta
yeniden denenir), `lafpos.ico` aynı simgenin kopyasıdır. Uygulamalar listesinde görünen ad AsilPOS olur. Kurulum
dosyasıyla kurulmuş kasada ad değişikliğinden önceki kaldırıcı (`Kaldir.exe`) yeni adlı kısayolları bilmez (kaldırınca
Başlangıç'taki kasa kısayolu kalır, her oturumda boş bir tam ekran açardı): kısayollar yeni ada geçmeden önce silinir,
Uygulamalar listesi ve Başlat menüsündeki kaldırma siteden kurulumun kaldırıcısını (`LafPOS-Kaldir.ps1`, iki adı da
siler) çalıştırır. Güncel kurulum dosyası yeniden çalıştırılırsa kendi kaldırıcısını koyar. Tarayıcıdaki oturum, sepet ve
tercihler (`lafpos.*` anahtarları) her tarayıcı deposunda bir kez, ilk açılışta `asilpos.*`'a kopyalanır (sonra
uygulamanın sildiği anahtar eski kopyadan geri gelmez); eskiler silinmez.

## 9. Masaüstü programı: kurulum dosyası ve siteden kurulum aynı program (27 Kasım 2026)

Sahibin isteği: _"exe olarak kurulu bilgisayarda ve bu tamamen bir program olacak şekilde yap; exe ve siteden de isteyen
aynı şekilde kurup çalıştırabilmeli; bu iki şeye de uyumlu olsun."_

**Program.** Kasa ekranı bir program gibi davranır (§3): kendi kısayolu ve simgesi, konsolsuz açılış ve "AsilPOS
açılıyor" penceresi, tek pencere (ikinci tıklama öne getirir), Windows açılınca kendiliğinden (Başlangıç; oturum açılması
gerekir: otomatik oturum Başlat › AsilPOS › Kasa hazırlığı'nda), kullanıcı kapatınca kapanır (bekçi yeniden açmaz; müşteri ekranı açık kalır), çökerse bekçi yeniden açar, adres çubuğu yok,
Chrome güncellemesinden etkilenmez (kasa profili ayrı), Edge'de oturum ve sepet kalır.

**Aynı program, iki yol.** Kurulum dosyası (`AsilPOS-Kurulum.exe`, `asilpos.nsi`) ve siteden kurulum (`AsilPOS-Kur.cmd`,
`web-kurucu.ps1`) aynı şeyi kurar:

| | Kurulum dosyası | Siteden kurulum |
|---|---|---|
| Klasörler, görev, güvenlik duvarı, Uygulamalar kaydı | aynı | aynı |
| Kısayollar | `node app\kurulum-yenile.mjs kisayollar --gruplar <gruplar>`, hep iki grup (masaüstü, Başlangıç) | aynı komut, iki grup |
| Soru | yok (sayfa yok); yalnız gün açıkken, veritabanı kopyası alınamayınca ve hatada | yalnız gün açıkken ve hatada |
| Gün açıksa | sorar (sessiz kurulumda kurmaz, kod 3) | sorar (sessizde kurmaz) |
| Çalışan sunucu | görevi kapatıp bitirir | aynı, ayrıca kurulum klasörünün Node'undan çalışan süreçleri (bekçi önce) durdurur |
| Yeni sürüm | yan klasöre açılır, yer değiştirir, yazılamazsa ya da kurulum yarıda kalırsa (`.onInstFailed`) eski döner, sunucu yeniden açılır | aynı |
| Kurulu sürüm daha yeniyse | kurmaz, söyleyip çıkar (sessizde kod 5) | kurmaz, söyleyip çıkar |
| Aynı anda iki kurulum | ikincisi söyleyip çıkar (aynı kilit `Global\AsilPOS-Kurulum`; sessizde kod 6) | aynı |
| Kanaldaki daha yeni sürüm | sunucuyu açmadan önce güncelleme isteği yazar, bekçi hemen ister (§6) | gerekmez: kanalın son sürümünü kurar |
| Sonunda | sunucunun bu derlemeyle (ya da daha yenisiyle) açılmasını bekler; başarıda kasa ekranı açılır, pencere kapanır | aynı; başarıda pencere 10 sn sonra kendiliğinden kapanır |
| Güncelleme kanalı | aynı (`lafpos.laffogato.net/guncelleme`) | aynı |
| Fark | programı içinde taşır (internetsiz kurar); kaldırıcı `Kaldir.exe` | programı indirir; kaldırıcı `LafPOS-Kaldir.ps1`; şube kodu (ladmin) |

Kısayol listesi tek yerde (`kurulum-yenile.mjs` `shortcutSpec`); güncelleme aynı listeyi aynı betikle (`kisayollar.ps1`)
yeniler. Güncellemeden sonra Uygulamalar kaydında sürüm (`DisplayVersion`: kurulu sürüm ve derlemenin tarihi, Güncelleme
kartındaki gibi "0.3.0 (28.11.2026 14:05)"), boyut (`EstimatedSize`, kurulum klasörü) ve tarih (`InstallDate`) de
yenilenir (28 Kasım 2026; derleme başına bir kez, kısayollarla birlikte; `displayVersion`). Önceden otomatik güncelleme
yalnız adı ve simgeyi yeniliyor, liste kurulumdaki sürümü gösteriyordu. Kurulum dosyası kendi sürüm numarasını
(`0.3.<çalıştırma>`) yazar; ilk açılışta bekçi aynı biçime çevirir. Windows CI güncellemeden sonra kaydı denetler (D2).
Biri kuruluyken öbürüyle onarılır ya da güncellenir. Türkçe harfli adlar ("AsilPOS ayarları", "Sunucu günlüğü",
"AsilPOS'u kaldır"): Windows'un kısayol nesnesi (WScript.Shell) yolu "Unicode olmayan programlar" diline çevirir; Türkçe
olmayan Windows'ta ad en yakın harfle yazılırdı ("ayarlari.lnk"; Windows CI, 27 Kasım). Kısayol aynı klasörde ASCII adlı
geçici kopyada yazılıp asıl adına kopyalanır (`kisayollar.ps1`, `web-kurucu.ps1`); Türkçe Windows'ta sonuç aynı. İndir sayfası (AsilPOS Uzaktan) bunu söyler; kurulum
dosyası hâlâ GitHub'dan (depo özel). Siteden doğrudan `.exe` vermek için iki yol var, ikisi de sahibin bir anahtar
eklemesini ister: Vercel'de GitHub'ın salt okunur anahtarıyla sürüm dosyasının kısa ömürlü adresine yönlendiren bir uç ya
da CI'ın dosyayı herkese açık Blob deposuna yüklemesi. Bugün siteden kurulum aynı programı kurduğu için gerekmez.

Kısayolu Gezgin, dizin oluşturucu ya da virüs tarayıcısı kısa süre açık tutabilir (28 Aralık 2026, Windows denemesinde
görüldü): o an üzerine yazılamaz ya da silinemez. Betik çeyrek saniyede bir yeniden dener; beklemelerin toplamı en çok 20 sn,
sonra bugünkü uyarı kalır ve sonraki açılışta yeniden denenir. Güncellemede beklendiyse sunucu günlüğüne hangi kısayolun
beklendiği yazılır ("UYARI mesgul"). Geçici kopya (`~asilpos-….lnk`) silinemezse "UYARI kalinti" yazılır; 10 dakikadan eski
kalıntıyı kısayolların bir sonraki yazımı (çoğu zaman sonraki güncelleme) siler, bunun bekleme hakkı ayrı ve 2 sn'dir.
Denemesi `ci-kurulum.mjs` F2a.

**Kurulumun ve kısayolların dili (26 Aralık 2026).** İngilizce şubede Başlat menüsündeki adlar ("AsilPOS settings", "Restart
server", "Server log", "Till preparation", "Setup notes", "AsilPOS (in browser)"), açılış penceresi, kasa hazırlığının
soruları, iki kurulumun ve kaldırıcıların iletileri ve kurulum notları (`app\README-EN.txt`) İngilizcedir. Dil şubeyle gelir
(kurulum kodunun yanıtı); bekçi onu birkaç saniyede alır ve kısayolları yeniden yazar, sunucu yeniden başlamaz. Türkçe
kasada dosyalar, adlar ve iletiler aynıdır. "AsilPOS Kasa" ve "AsilPOS'u kaldır" iki dilde de bu adla durur. Eski sürüme
dönülen İngilizce kasada eski sürüm Türkçe adları da yazar; yeni sürüm gelince silinir. Kural: `docs/10-DIL.md` §3.

**Siteden kurulum çalışan kasada (28 Kasım 2026 düzeltmesi).** Sahibin kasasında `AsilPOS-Kur.cmd` "Çalışan AsilPOS
sunucusu durduruluyor, AsilPOS kuruluyor" dedikten sonra "Kurulum yarıda kaldı: The process cannot access the file
because it is being used by another process" diye durdu. Kurucu sunucuyu yalnız görev sorgusu görevi bulursa
durduruyordu; sorgu görevi bulamadı (olası neden: kurucu konsolu UTF-8'e çeviriyor, bazı Windows komutları o kod
sayfasında hata koduyla dönebiliyor; Türkçe Windows'ta denenmedi), sunucu çalışmaya devam etti. Sunucunun çalışma
klasörü `app\` olduğu için Windows klasörün adını değiştirmeyi reddetti. Bugün:

- Görev ayrıca sorulmaz: her durumda kapatılır ve bitirilir (`/Change /DISABLE`, başarısı görevin var olduğunu söyler;
  kurulum dosyası da böyle). Dış komutlar konsolun özgün kod sayfasıyla çalışır.
- Görevden bağımsız: kurulum klasörünün Node'undan (`node\`, `node.yeni\`) çalışan her süreç durdurulur, bekçi önce
  (yoksa durdurulan sunucuyu bir saniyede yeniden açar); hiçbiri kalmayana dek en çok 20 sn.
- Dört yer değiştirme (`app` ve `node` kenara, yenileri yerine) tek denemede, her biri 10 sn'ye kadar yeniden denenir.
  Biri olmazsa yerine konan yeni klasör kalkar, eskiler ayrı ayrı geri gelir, sunucu yeniden açılır (görev varsa görevle,
  yoksa başlatıcıyla), sonra geçici klasör silinir. Ekranda: "Program dosyaları kullanımda olduğu için değiştirilemedi;
  eski sürüm çalışıyor. En kolayı: Yönetim > Ayarlar ve yedek > Sürüm ve güncelleme > Şimdi güncelle. Ya da
  bilgisayarı yeniden başlatıp bu dosyayı yeniden çalıştırın."
- Eski sürümün artıkları (`app.eski`, `node.eski`) silinemezse kurulum yine tamamlanır; uyarı yazar, sonraki güncelleme
  siler.

Kafede bu kurulum dosyası gerekmez: kasanın içinden "Şimdi güncelle" aynı işi bekçinin güncelleyicisiyle yapar (§6).

**Sorusuz kurulum (28 Kasım 2026).** Sahibin isteği: _"Windows'a kurarken hiçbir şey sormasın, tek seferde bitsin;
güncelleme varsa onu da alsın."_ Kurulum dosyası (`asilpos.nsi`):

- Hoş geldiniz, Bileşenler ve Bitiş sayfaları yok: Windows'un izin sorusundan sonra kurulum hemen başlar. Masaüstü
  kısayolu, oturum açılınca kasa ekranı ve prizdeyken uyku kapalı her kurulumda açık (gizli bölümler; sessiz kurulum ve
  CI bugünkü gibi). Başarıda kasa ekranı kendiliğinden açılır (Gezgin üzerinden, kullanıcı olarak) ve pencere kapanır;
  sessiz kurulumda kasa ekranı açılmaz. Sunucu iki dakikada açılmazsa pencere iletiyle açık kalır. Tablet adresi ve örnek
  PIN'ler kurulum notlarında (Başlat › AsilPOS › Kurulum notları) ve programın içinde.
- Kalan sorular: gün açıkken "yine de şimdi kurulsun mu", veritabanı kopyası alınamadı (Tamam/İptal), hata kutuları ve
  kaldırma onayı. Her kutunun sessiz kip yanıtı var.
- Aynı anda tek kurulum: siteden kurulumla aynı adlı kilit (`Global\AsilPOS-Kurulum`), sahiplenilerek kurulur; tutan
  varsa "Bu bilgisayarda başka bir AsilPOS kurulumu sürüyor" deyip çıkar. Kurulu derleme (`app\package.json`) bu dosyanın
  derlemesinden büyükse kurmaz: "Bu bilgisayarda daha yeni bir AsilPOS kurulu; bir şey yapmanız gerekmez."
- Yarıda kalırsa (kopya alınamadı, yer değiştirme olmadı ya da başka bir hata, `.onInstFailed`) yalnız bu kurulumun
  taşıdığı klasörler geri alınır (bayraklarla: otomatik güncellemenin bıraktığı `app.eski` kurulu sürümün yerine geçmez),
  görevi bu kurulum kapattıysa yeniden açılır. Hiçbir hata yolunda görev kapalı, sunucu durmuş kalmaz. Yer değiştirme
  bittikten sonraki bir hatada yeni sürüm yerinde kalır, sunucu yeniden açılır (kök dosyaları yeni bekçi yeniler).
- Sessiz kurulumun çıkış kodları: 0 kuruldu, 2 yarıda kaldı, 3 gün açık (kurmadı), 5 daha yeni sürüm kurulu (kurmadı),
  6 başka kurulum sürüyor, 7 kasa bu kurulum dosyasının bilmediği menü kipinde (kurmadı), 8 kasanın şube profilini bu
  sürüm bilmiyor (kurmadı). Windows CI 3, 5, 6 ve 7'yi gerçek kurulum dosyasıyla dener (`ci-kurulum.mjs` E3, F5d, F6).
- Kurulum onarımı (KK1, 4 Aralık 2026; `kurulum-onarim.ps1`): iki kurulum da sunucu görevini kapatmadan önce "AsilPOS
  Kurulum Onarimi" görevini kurar (açılışta ve oturum açılınca, SYSTEM olarak: Hızlı Başlatma açıkken "Kapat"tan sonraki
  açılış açılış tetiğini çalıştırmaz; betik program klasöründe, yalnız yöneticiler yazabilir).
  Kurulum bitince (başarıyla ya da geri alınarak) görev ve betik silinir; ilk kurulumda (sunucu görevi yokken) kurulmaz.
  Kurulum elektrik kesintisinde, bilgisayar kapanınca ya da pencere kapatılınca yarıda kalırsa görev kalır ve açılışta:
  yer değiştirme yarıda kaldıysa (`kurulum.gecici` duruyor, `app\` ya da `node\` eksik) yarım yeni `app\` `app.bozuk`
  olur, yarım `node\` silinir, `app.eski` ve `node.eski` yerine döner; program tamsa yarım kurulumun artıkları silinir;
  sunucu görevi açılıp çalıştırılır; program tam ve görev açıldıysa görev ve betik kendini siler, değilse (bir klasör
  taşınamadı) kalır ve sonraki açılışta yeniden dener. Taşıma ve silme 10 sn'ye kadar yeniden denenir. Kurulumun kendi geri
  alması yarım kalırsa (program eksik ya da sunucu görevi açılamadı) kurulum onarım görevini ve yan klasörü silmez: açılışta
  o dener. Ne yaptığı veri klasöründeki `kurulum-onarim.log`'a yazılır. Kurulum sürüyorsa (aynı kilit) bir şey yapmaz; otomatik güncellemenin yer değiştirmesine karışmaz
  (`kurulum.gecici` kullanmaz, `app\` ile `node\` tamken klasörlere dokunulmaz); `baslat.cmd`'ye dokunmaz. Bu sürümün
  kaldırıcıları kalmış görevi ve betiği de siler. Windows CI'da F5c: siteden kurulum onarım görevini bırakarak çalıştırılır
  (`ASILPOS_KUR_ONARIM_KALSIN`, yalnız sessiz kipte), görevin XML'i (iki tetik, SYSTEM) denetlenir, kasa kesinti gibi
  bırakılır ve kurulumun görevi başlatılır: eski sürüm, görev ve sunucu geri gelir. Kalan: açılış tetiği CI'da denenemez (görev elle başlatılır); görev
  yokken (kurucunun süreçlerinden durdurduğu) sunucu yarıda kalan kurulumdan sonra açılışta kendiliğinden açılmaz.

**Bugün kurulu kasalarla uyum.** Hiçbir ad değişmedi: kısayolların adları (eski `Kaldir.exe` sabit adları siler),
tarayıcı profilleri (`%LocalAppData%\LafPOS\chrome`, `…\LafPOS\edge`, müşteri ekranınınki), kilit adları, görev, veri klasörü,
`baslat.cmd` (baytları aynı). Güncelleme kurulunca sunucu bekçisi kök dosyaları ve kısayolları yeni listeyle yeniler:
kasa kısayolları programa döner. Eski bekçi (sürüm 4) çalışmayı sürdürür ve pencereyi aynı profilden tanır (ikinci pencere
açılmaz); kasa kısayolunun ilk açılışında ya da oturum yeniden açılınca sürüm 5 ile değişir. Uygulama klasöründe kullanıcı
oturumundan açık tutulan dosya yok: geri dönüş (`app.eski`) eskisi gibi çalışır. Veri klasörüne dokunulmaz.

**Windows CI** (`ci-kurulum.mjs`, ekran görüntüleri `ci-ekran`):

1. GitHub'daki son sürüm (kafede kurulu olan) sessiz kurulur; kasa penceresi onun Başlat menüsündeki kısayoluyla (hedefi
   ve argümanları) açılır. Pencere yerel bir vekilden bağlanır (`ci-vekil.mjs`, `ASILPOS_URL`): vekil sayfaya pencerenin
   gerçekten gösterdiği ana betiği (hangi derleme), başlığı ve yerel deponun kalıcılığını bildiren bir betik ekler ve
   istenince 27 Kasım öncesinin sunucusunu taklit eder (önbellek başlıksız, eski Last-Modified: Chrome sayfayı saklar;
   şikâyetteki durum, Chrome'la denenmiştir).
2. Yerel kanaldan bu derlemeye otomatik güncelleme (Node da değişir). Kanal derlemesine verilen işaret
   (`VITE_ASILPOS_CI_DERLEME`, gerçek derlemede yok) ana betiği derlemeye göre değiştirir: yeni sürüm penceredeki betikten
   ayırt edilir.
3. Güncellemeden önce açılmış pencere kendiliğinden yeni sürüme geçer; kısayollar programa döner; kapanan pencereyi yeni
   kısayol açar (ilk sayfa yeni sürüm ve sunucudan, yerel depo kalıcı, eski bekçi yenisiyle değişir); ikinci tıklama
   ikinci pencere açmaz ve öne getirir (masaüstü varsa); Uygulamalar kaydı yeni sürümü, boyutu ve tarihi gösterir; kasa
   programının günlüğü açılış penceresinin göründüğünü ve açılışın adım sürelerini yazar; bekçi düzgün kapatılan pencereyi
   (pencereye kapatma iletisi, Alt+F4 gibi; çıkış kodu 0) yeniden açmaz, kısayol açar; zorla kapatılan (çöken; çıkış kodu
   -1, profil "Crashed") pencereyi kendisi yeniden açar ve kararını günlüğe yazar; Edge kalıcı
   profille tam ekran (`--kiosk` ve InPrivate yok): sayfanın yerel depoya yazdığı değer diske geçince (en çok 30 sn
   beklenir) pencere zorla kapatılıp yeniden açılır, değer yerindedir. Tutmazsa profilin depo dosyaları ve Edge
   politikaları (kayıt defteri) yazılır.
4. Bozuk derleme: geri dönüş. Gece kapanan pencere (sayfası eski sunucu gibi saklanmış), yeni arayüz ve yeni kasa betiğiyle
   güncelleme: bekçi kendini yeniler, sabah kısayolla açılan ilk sayfa yeni sürüm ve sunucudan.
5. Kafedeki kaldırıcı (önceki sürümün `Kaldir.exe`'si) iz bırakmaz, veriler kalır. Bu derlemenin kurulum dosyası ve
   siteden kurulum (`AsilPOS-Kur.cmd`, yalnız CI için yerel kanal `ASILPOS_KUR_KANAL` ve sessiz kip `ASILPOS_KUR_SESSIZ`)
   ayrı ayrı kurulur: dosyalar, kısayollar (listeyle de), görev, güvenlik duvarı ve Uygulamalar kaydı aynı (yalnız
   kaldırıcı ve sürüm satırı farklı). Bu sürümün kaldırıcısı kasa penceresini ve bekçiyi de kapatır.
6. Siteden kurulum çalışan kasanın üzerine (kasa penceresi açık, sunucu görevle çalışırken): çıkış 0, sunucu bu
   derlemeyle, `kurulum.gecici`, `app.eski`, `node.eski` kalmaz, veritabanı kopyalanır, görev açık ve çalışıyor. Sonra
   sahibin durumu: görev kapatılıp bekçi görevin dışından açılır (görevi kapatmak sunucuya dokunmaz); kurucu sunucuyu
   süreçlerinden bulup durdurur ve tamamlar. Son olarak çalışma klasörü `app\` olan başka bir program açıkken kurucu
   sıfırdan farklı çıkar ama eski sürüm yerinde kalır (sağlık yanıt verir, `app\bekci.mjs` yerinde, görev açık ve
   çalışıyor); program kapanınca yeniden çalıştırılan kurucu tamamlar.
7. Sorusuz kurulum: daha yeni kurulumun üzerine bu derlemenin (artık eski) kurulum dosyası sessiz çalışınca 5 koduyla
   kurmadan çıkar (kurulu derleme, sunucunun süreçleri, görev aynen); kurulum dosyasının güncelleme isteği bekçiye ulaşır
   (otomatik güncelleme kapalıyken yok sayıldığı günlükte); gün açıkken (patron girişiyle açılır) sessiz kurulum dosyası 3
   koduyla, sessiz siteden kurulum 0 koduyla kurmadan çıkar. Önceki sürüm kurulmadan önce güncelleme kanalı yerel kanala
   çevrilir: kurulumun isteği sitenin kanalına gitmez. İki kurulumun görev karşılaştırması görev okunamazsa geçmez (görev
   Görev Zamanlayıcı nesnesinden okunur).

Deneme ortamı kafeye benzetilir: adım pwsh'ta (PowerShell 7) koşar, pwsh'un `PSModulePath`'i oradan açılan Windows
PowerShell 5.1'e geçince 5.1 kendi modüllerini (`Get-FileHash` gibi) yükleyemez; deneme bu değişkeni siler (kafede
kısayol, görev ve kurulum 5.1'i temiz ortamla açar). Güncellemeden hemen sonra sunucu bir kez daha yeniden başlar (deneme
açılışı, sonra 75 koduyla yeni sürüm): denemenin sunucuya istekleri o arada kopan bağlantıyı yeniden dener. Yerel
güncelleme kanalı ve vekil denemenin kendi sürecinde çalışır: siteden kurulum (kanaldan indirir) olay döngüsünü durdurmadan
beklenir.

**Sonraki adım (isteğe bağlı): kendi penceresi olan `AsilPOS.exe`.** Bugün pencere Chrome'un (ya da Edge'in) uygulama
penceresidir: Görev Yöneticisi'nde tarayıcının altında görünür. WebView2 üzerinde küçük bir `AsilPOS.exe` (kendi süreci,
simgesi, görev çubuğu kimliği; Windows 11'de WebView2 hep var) yapılabilir; sessiz yazdırma (`PrintAsync`), imzasız
dosyanın Akıllı Uygulama Denetimi'ne takılması ve derlemenin nerede yapılacağı önce CI'da denenmeli. Uygulama klasörünün
dışında (`app\` güncellemede taşınır) ve eski bekçiyi kapatarak çalışmalı.


## 10. Kasa bilgisayarı modu (28 Kasım 2026)

Sahibin isteği: _"PC'yi doğrudan AsilPOS sürümüne geçir; ana masaüstü ekranını AsilPOS için düzenle, sistemi güzelleştir,
estetikleştir, hızlandır."_ Kurulan Windows bilgisayarı tek anahtarla bir kasa bilgisayarı gibi görünür ve davranır:
**Yönetim › Ayarlar ve yedek › Kasa bilgisayarı modu** (`ayar.yonet`). Kart yalnız Windows kurulumunda (bekçi) görünür;
Mac'te, git ile çalışan sunucuda ve tarayıcı demosunda yoktur, uçlar "desteklenmiyor" der.

**Ne değişir.** Liste sabittir (`shared/kasa-bilgisayari.ts`, betikte `$MAKINE` ve `$KULLANICI`); her öğe kartta ayrı
açılıp kapanır, durumu "Uygulandı", "Bekliyor" ya da "Uygulanamadı: neden" olur. Uygulanamayan öğe ötekileri durdurmaz.

| Öğe | Ne yapar | Kim uygular |
|---|---|---|
| Güç planı | Etkin planın kopyası "AsilPOS Kasa" (sabit kimlikli): prizdeyken ekran ve uyku hiç kapanmaz; hazırda bekletme, disk, USB seçici askıya alma, kapak ve uyanınca parola da kapalı (bilgisayarda yoksa not düşer) | Sunucu bekçisi (SYSTEM) |
| Ağ kartı | "Güç tasarrufu için bu aygıtı kapatmaya izin ver" kapalı; kart yeniden başlatılmaz (kafede bağlantı o an kopmasın), bilgisayar yeniden açılınca tam geçer | Sunucu bekçisi |
| Windows Update çalışma saatleri | 07:00 ile kapanış saatinden (Yönetim › Ayarlar) bir saat sonrası arası; kapanış saati yoksa 07:00 ile 01:00 (Windows en çok 18 saat kabul eder). Kapanış saati değişince yeniden uygulanır | Sunucu bekçisi |
| Kenardan kaydırma | Dokunmatik ekranda kenardan kaydırma kapalı (ilke) | Sunucu bekçisi |
| Kilit ekranı | AsilPOS görseli (PersonalizationCSP); Windows Home'da "Uygulanamadı" | Sunucu bekçisi |
| Duvar kâğıdı | Bu bilgisayarda, ekranın çözünürlüğünde çizilen PNG: ev yeşilinin degradesi (müşteriye de göründüğü için kafenin yeşilinde kalır), ortada yumuşak ışık, yuvarlak köşeli Asil Pos karosu (gece zemininde nokta matrisli "A", çizgisi turuncu; `src/lib/imza.ts`'teki işaret, betikte `$ASILPOS_ISARET` ve `$ASILPOS_KARO`, eşliğini `tests/kasa-bilgisayari.test.ts` denetler) ve "AsilPOS", altta şubenin adı (System.Drawing; dış kaynak yok, simge dosyası okunmaz). Kilit ekranı görseli aynı çizim | Kasa bekçisi (oturumdaki kullanıcı) |
| Ekran koruyucu | Kapalı | Kasa bekçisi |
| Açılışta bekleme | Oturum açılınca Windows'un Başlangıç gecikmesi kalkar (kasa ekranı daha erken açılır; Windows 11'de etkisi sınırlı olabilir) | Kasa bekçisi |
| Bildirimler | Windows bildirimleri ve güncellemeden sonraki tam ekran tanıtım kapalı | Kasa bekçisi |
| Dokunmatik klavye | Fiziksel klavye yokken yazı alanına dokununca ekran klavyesi açılır | Kasa bekçisi |
| Uyarı sesleri yalnız bu bilgisayarın hoparlöründen (30 Kasım 2026; varsayılan **kapalı**) | Yeni sipariş ve zil sesleri müşteri ekranından ya da kulaklıktan çıkmaz: Windows'un varsayılan ses çıkışı bilgisayarın kendi hoparlörüne alınır ve dakikada bir denetlenir (aşağıda) | Kasa bekçisi |

**Uyarı sesleri hoparlörde (`hoparlor`, 30 Kasım 2026).** Sorun: kasada yeni sipariş ve zil sesleri bazen bilgisayara
bağlı başka bir ses çıkışından (müşteri ekranının HDMI sesi, kulaklık) çıkıyordu; kasa ekranı (tarayıcı) Windows'un
varsayılan çıkışını kullanır. Öteki öğelerin tersine **varsayılan kapalıdır** (`VARSAYILAN_KAPALI_OGELER`): modu açık
canlı kasada güncellemeyle ses çıkışı kendiliğinden değişmez, yeni kurulumun işaretiyle açılan modda da kapalı kalır;
kartta ayrı anahtarla açılır, kapatınca önceki varsayılan çıkışa döner. Betik `-Ogeler` verilmezse de uygulamaz.
- **Ne yapar:** Windows'un ses aygıtı API'siyle (MMDevice; varsayılan çıkış için Ses panelinin de kullandığı
  IPolicyConfig; PowerShell'den Add-Type ile derlenen sabit C# kaynağı, ek program yok) etkin çıkışları okur ve
  "Varsayılan aygıt" rollerini (Konsol ve Multimedya; İletişim'e dokunulmaz) seçilen hoparlöre alır. İlk uygulamada iki
  rolün önceki varsayılan çıkışı saklanır; geri alınca o çıkış hâlâ takılıysa ona döner, değilse olduğu gibi kalır.
- **Nasıl seçer (saf işlev `Select-Hoparlor`):** aday, türü hoparlör olan, arayüzü bilinen ve dış ya da sanal olmayan
  çıkıştır (HDAUDIO, INTELAUDIO gibi; USB yalnız bilgisayarın kendi kabındaysa: tümleşik kasa bilgisayarının USB ses
  kartı). HDMI/DisplayPort ekranları (müşteri ekranı), kulaklık, USB ve Bluetooth hoparlör, sanal aygıtlar aday değildir.
  Bilgisayarın kendi kabındakiler önce gelir; en iyi sınıfta şu anki varsayılan varsa o kalır (iki dahili çıkış arasında
  gidip gelmez), yoksa ada göre ilki. Aday yoksa hiçbir şey değişmez; kartta "Uygulanamadı: Bu bilgisayarda kendi
  hoparlörü bulunamadı; görülen ses çıkışları: …". Windows'un ses ayarına ulaşılamazsa (ses hizmeti kapalı, derleme
  hatası) "Windows ses ayarına ulaşılamadı: …".
- **Dakikada bir denetim:** kasa bekçisi öğe istenirken `-Denetle` çalıştırır (§3): betik öğeyi yalnız bu kullanıcıda
  uygulanmışsa yeniden uygular (biri çıkışı müşteri ekranına aldıysa ya da kulaklık takılınca Windows değiştirdiyse geri
  alır); durum dosyasını yalnız durum ya da neden değişince yazar ("istek" ve "derleme" aynen kalır), değişince sunucuya
  bildirilir. Ses kodu yalnız bu öğe uygulanırken, geri alınırken ya da denetlenirken yüklenir.
- **Sınırlar:** hoparlör ve kulaklık aynı çıkışı paylaşıyorsa (tek "Hoparlör/Kulaklık" çıkışı; çoğu dizüstü ve ön panel
  girişi) kulaklık takılıyken ses kulaklıktan gelir; Windows'ta bir uygulamaya özel çıkış seçildiyse (Ayarlar › Ses ›
  Uygulama ses düzeyi ve cihaz tercihleri) o tercih geçerli kalır; yalnız HDMI sesi olan bilgisayarda (masaüstü, hoparlör
  takılı değil) "Uygulanamadı" görünür, hiçbir şey değişmez. Her dakika ayrı PowerShell süreci ve C# derlemesi (birkaç
  saniye, düşük öncelik) çalışır. **Gerçek kasa bilgisayarında denenmedi**; Windows CI'da ses aygıtı yok (aşağıda).

**Yapılmayanlar:** otomatik oturum (kartta yalnız kısa yönerge: netplwiz; parola Windows'un kendi penceresine girilir,
AsilPOS görmez ve saklamaz), görev çubuğuna ya da Başlat'a sabitleme, hızlı başlangıcı kapatma, herhangi bir programı
kaldırma. Kullanıcının dosyalarına ve öteki programlara dokunulmaz.

**Nasıl çalışır.** Betik `app\kasa-bilgisayari.ps1` (güncellemeyle gelir; ASCII, Windows PowerShell 5.1): `-Uygula`,
`-GeriAl`, `-Durum`, `-Denetle` (yalnız kullanıcı bölümü, dakikalık denetim), `-SesSec` (Windows CI: hoparlör seçiminin
saf işlevi), `-Bolum Makine|Kullanici|Hepsi`, `-Ogeler` (yalnız sabit adlar; bilinmeyen ad varsa hiçbir şey yapmadan
çıkar). Soru sormaz, pencere açmaz, yönetici izni (UAC) istemez: makine bölümünü SYSTEM olarak çalışan sunucu
bekçisi, kullanıcı bölümünü kasa bekçisi çalıştırır. Sunucudan betiğe komut ya da yol gitmez; giden yalnız öğe adları,
iki saat ve şubenin adı (base64, yalnız duvar kâğıdına yazılır).

- Makine bölümü: Yönetim'deki değişiklikte sunucu veri klasörüne `bilgisayar-modu\istek.json` yazar (güncelleme
  isteğinin kalıbı); bekçi (`bekci.mjs`, `bilgisayar-modu.mjs`) 2 sn'de bir bakar, alır, siler, doğrular ve betiği çalıştırır.
  Son istek `istenen.json`'da kalır: her yeni derlemeden sonra bir kez yeniden uygulanır. Durum `bilgisayar-modu\durum.json`
  (sunucu okur).
- Kullanıcı bölümü: kasa bekçisi (sürüm 8'den beri) ilk turda ve dakikada bir `GET /api/kasa/bilgisayar-modu`'ya sorar (oturumsuz,
  yalnız bu bilgisayardan; yerel ağ ve Tailscale 403; yanıt ASCII JSON). İstek ya da kurulu derleme son uygulanandan
  farklıysa betiği gizli çalıştırır (en çok 2 dakika), durum dosyasını ve kasa programının son açılış süresini
  (günlükteki "acilis: … toplam N ms" satırı) `POST /api/kasa/bilgisayar-durumu` ile bildirir. Kartta "Son açılış süresi".
- Önceki değerler ilk uygulamada bir kez saklanır, değiştirmeden önce diske yazılır; ikinci uygulama saklananın üstüne
  yazmaz (dosyaya hiç dokunmaz): `C:\ProgramData\LafPOS\bilgisayar-modu\onceki.json` (makine) ve
  kasa profillerinin klasöründe `bilgisayar-modu.json` (kullanıcı). Durum dosyası hangi öğenin ne zaman uygulandığını ve hatasını
  yazar.

**Nasıl geri alınır.** Kartta ana anahtarı kapatmak ya da **Eski hâline döndür**: iki bekçi uyguladıklarını saklanan
önceki değerlerine döndürür (güç planı: önceki plan etkinleşir, "AsilPOS Kasa" silinir; duvar kâğıdının yolu ve stili,
kayıt değerleri, ağ kartları), saklananı ve duvar kâğıdı dosyasını siler. Bir öğeyi kapatmak yalnız onu geri alır. İki
kaldırıcı da (kurulum dosyasının `Kaldir.exe`'si ve siteden kurulumun `LafPOS-Kaldir.ps1`'i) uygulamayı silmeden önce
`-GeriAl` çalıştırır; kaldırmayı çalıştıran Windows kullanıcısının ayarları ve bilgisayarın ayarları döner. Değişiklik
denetim kaydına yazılır (`ayar.kasa_bilgisayari`).

**Ne zaman açık başlar.** Varsayılan **kapalı**: var olan kasada (Marina) güncellemeyle hiçbir Windows ayarı
kendiliğinden değişmez; mod yalnız Yönetim'den açılınca uygulanır (iki bekçi de mod hiç açılmamışsa betiği hiç
çalıştırmaz). Yeni kurulumda açık başlar: kurulum dosyası ve siteden kurulum yalnız program klasörü kurulumdan önce
yokken veri klasörüne `bilgisayar-modu\yeni-kurulum.json` işaretini bırakır; üstüne kurulum ve güncelleme bırakmaz. Sunucu
açılışta işareti alır ve siler; ayar zaten varsa ya da kasanın geçmişi varsa (iş günü, lafmaliyet'e gün, gerçek kullanım)
yok sayar: kaldırılıp yeniden kurulan eski kasa kapalı kalır. Kart hangisi olduğunu söyler.

**Denendi (Windows CI, `ci-kurulum.mjs`):** 0b bütün `.ps1` dosyaları (depo ve kurulum paketi) PowerShell 5.1
ayrıştırıcısından geçer; D7 önceki sürümden güncellemeden ve yeni bekçilerden sonra mod kapalı, değerler baştaki dökümle
aynı; G1 `-Uygula` sonrası etkin plan "AsilPOS Kasa" ve prizdeyken 0, kayıt değerleri, duvar kâğıdı PNG'si ve yolu, durum
dosyaları; G2 ikinci `-Uygula` önceki değer dosyalarını bayt bayt değiştirmez; G3 `-GeriAl` sonrası değerler baştakiyle
aynı; F2c temiz kurulum modu açar ve bekçi makine bölümünü uygular, F2b üstüne kurulum işaret bırakmaz, kasa bekçisi
kullanıcı bölümünü uygulayıp bildirir, kurulum dosyasının kaldırıcısı geri alır; F3 temiz siteden kurulum da işaret
bırakır; F7 Yönetim'den "Eski hâline döndür" iki bölümü geri alır, yeniden açılır, siteden kurulumun kaldırıcısı geri
alır. Uyarı sesleri: G4 `-SesSec` seçim örnekleri (dahili hoparlör + HDMI ekranı + USB kulaklık → dahili; yalnız HDMI →
yok; iki dahiliden varsayılan kalır; Bluetooth ve dış USB hoparlör aday değil; kendi kabındaki USB aday), `-Uygula`
(runner'da ses aygıtı olmayabilir: "uygulandı" ya da beklenen nedenle "uygulanamadı"; derleme ya da PowerShell hatası
düşürür; öteki öğeler ve değerler değişmez), `-Denetle` durum dosyasını bayt bayt değiştirmez, `-GeriAl`; F7b Yönetim'den
açılınca kasa bekçisi uygular, kartta durum, bekçi dakikada bir hatasız denetler, siteden kurulumun kaldırıcısı geri alır.
Testler `tests/kasa-bilgisayari.test.ts` ve `tests/kasa-bilgisayari-hoparlor.test.ts`.

**CI'ın göremediği, ilk gerçek kasada bakılacaklar:** duvar kâğıdının ve kilit ekranının gerçek ekranda görünüşü,
Windows Home'da kilit ekranı ("Uygulanamadı" beklenir), Windows 11'de Başlangıç gecikmesinin ve kenar kaydırmanın etkisi,
dokunmatik klavye, ağ kartı ayarının yeniden başlatmadan sonra geçtiği; uyarı seslerinin gerçek hoparlörde, müşteri
ekranı (HDMI) ve kulaklık takılıyken doğru çıkışa alındığı (CI'da ses aygıtı yok). Bu sürümden önceki kurulum dosyasıyla kurulmuş
kasanın kaldırıcısı (`Kaldir.exe`) modu bilmez: o kasada kaldırmadan önce Yönetim'den "Eski hâline döndür" (ya da kurulum
dosyası yeniden çalıştırılınca yeni kaldırıcı gelir).

## Hata kaydı (HK1, 4 Aralık 2026)

Kasanın beklenmeyen hataları `error_log` tablosuna yazılır (`server/lib/hata-kaydi.ts`, göç `0030_hata_kaydi`, yalnız
ekleme): sunucunun 500'leri (`app.onError`; yöntem ve yol, sorgusuz), sürecin yakalanmamış hataları ve sahipsiz söz
redleri (`uncaughtExceptionMonitor`: yalnız izler, çökme ve bekçinin yeniden başlatması aynen) ve ekranların bildirdikleri
(`POST /api/hata`, oturumsuz, ≤ 8 KB, 10 dakikada en çok 30 kayıt; ekranda `src/lib/hata-kaydi.ts`, aynı ileti dakikada
bir, sayfa açılışında en çok 10; Uzaktan'da ve demoda yok). Aynı hata 10 dakika içinde birleşir (`sayi`), en çok 500 satır
tutulur. İleti, yer ve yığın kırpılır; adresteki anahtar türü sorgu değerleri ve kullanıcı:parola, `Bearer`/`Basic`
belirteci, 32 karakterden uzun belirteç dizileri, e-posta, telefon ve kart numarasına benzeyen rakam dizileri ve veritabanı
hatasının parametreleri (`params: …`; müşteri adı, telefon, adres taşıyabilir) maskelenir, yığında yalnız `at …` satırları
kalır; istek gövdesi hiç yazılmaz. Kayıt yazılamazsa sessizce geçer. Görmek: Yönetim › Hata kaydı
(ayar yetkisi; `GET /api/admin/hata-kaydi`, son 100), "Kopyala" düz metin verir: başında kasa programının ve ekranın
sürümü ile bağlantıların durumu, kayıt yokken de. Satırın kodu ve sürümü ayrıntının ilk satırındadır ("K-900 · 0.136.0");
ekrandaki uyarı aynı satırın numarasını yazar ("(K-900, kayıt 12)"), Uzaktan ve demo dışında kodlu uyarılar cihazda da
durur (Yardım › Son uyarılar, 24 saat). Bekçinin `logs\sunucu.log`'u aynen sürer.

