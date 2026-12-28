# AsilPOS tasarım sistemi: AsilPOS Pano

> Ürün bağlamı `PRODUCT.md`'de. **20 Kasım 2026** operatör kararları: _"Modern Financial Dashboard UI … bu tasarım
> metrikleriyle uygun bizim renklerimize uygun şekilde uyarlayıp asilposa uyarlar mısın … olmayanları sen bu metriklerle
> uyarla branding yap"_, _"tüm tasarımı o şekilde yaptığından menüsüne kadar 1:1 olduğundan da emin ol … kullanıcı
> davranışı çok önemli, daha kolay olduğunu anlarsan öyle yap"_, _"yazı tipini de görseldeki gibi yapabilirsin"_ ve
> _"menü kısımlarını da daha güzel tasarla"_. Kaynak Dribbble'daki "Modern Financial Dashboard UI" (Qubecoe, M. Zeeshan
> Nadeem): tek açık gri zemin, zeminde yüzen beyaz kartlar (köşe 18, yumuşak gölge), solda doygun marka rengi dikey ray
> (ikon üstte ad altta, seçili ekran beyaz karo), üst çubukta logo, ortada sekmeler, sağda arama ve kişi; başlık satırında
> "Welcome back, Alex" (ad marka renginde) ve sağda tarih ile ana eylem; kartta başlık, soluk alt satır ve sağda yumuşak
> tonlu ikon dairesi; değişim rozeti, vurgulu tek sütunlu grafik ve değer hapı; yazı Inter. Panonun mavisi yerine
> AsilPOS'un kendi rengi (20 Kasım'da ev yeşili; **29 Kasım 2026'dan beri sitenin turuncusu ve gecesi**, §0 "Renk
> sistemi"); kimlik (L'Af logosu, marka karosu, ok halkası, çizimler) korunur. Panoda olmayan ekranlar
> (adisyon, bar, kasa, giriş, müşteri ekranı) aynı ölçülerle kuruldu; kullanıcı akışını yavaşlatacak yerde (ürün
> yoğunluğu, 44 px hedef, telefonda alt sekme) panodan bilerek ayrılındı. Değerler `src/index.css`'te; erişilebilirlik
> oranları `tests/design-tokens.test.ts` ve `tests/ui-kit.test.ts`'te sabit. Test düşerse değeri düzelt, eşiği gevşetme.
> Önceki "AsilPOS Sahne" (17-18 Kasım 2026, gnbsite'ın Area Board kiti: sahne, yaprak, mürekkep ana eylem, Poppins ve
> Gabarito) bunun yerine geçti; ok halkası, tek açılış anı ve bantlar ondan kaldı.

## 0. AsilPOS Keel: güncel dil (22 Kasım 2026)

> Sahibin isteği: _"sayfayı ekran ekran incele: renk, tipografi, boşluk, köşe yarıçapı, kart yapısı, grafik stili, mobil
> yerleşim, durum renkleri … bundan sonraki her ekleme bu sisteme uysun"_. Kaynak: Behance "Keel: Fintech SaaS
> Dashboard UX/UI Case Study" (yalnız görsel dil; marka adı, logo, illüstrasyon ve metin alınmadı). Bu bölüm
> aşağıdaki bölümlerle çelişirse **bu bölüm geçerlidir**; ayrıntılar (kabuk, kasa ekranları, bileşen ölçüleri) aşağıda
> durur. Belirteçler `src/styles/keel.css`'te (`--k-*`), eşikler `tests/keel-tokens.test.ts`'te. Kontrol listesi:
> `.claude/skills/asilpos-design/SKILL.md`. Uymayan bir ihtiyaç çıkarsa önce bu bölüm ve belirteç dosyası güncellenir.
>
> **29 Kasım 2026, renk:** sahibin isteği _"sitenin renkleri uygulamada da kullanılsın … en iyi, en estetik şekilde"_.
> Yeşil kimlik kalktı: açık tema **beyaz zemin ve turuncu**, koyu tema sitenin **gece zemini ve turuncu**. Palet, roller
> ve kurallar aşağıdaki "Renk sistemi"nde; bu belgenin aşağısında kalan "ev yeşili", "nane" ve eski onaltılık değerler
> tarihçedir, geçerli olan bu bölümdür.
>
> **29 Kasım 2026, ince ayar** (sahibin seçimleri; kaynak "Bonanza renk raporu", üç karar iki görüntüyle soruldu):
> zemin **sis beyazı, noktasız** (`#fcfcfa`; kartlar beyaz kalır), sol menü iki temada **mürekkep panel** (seçili ekran
> bir ton açık karo, beyaz yazı, turuncu ikon), seçili olmayan sekme zeminde beyaz hap ve saç teli, seçili sekmenin
> ikonu turuncu. Bar ekranında geciken fiş ince kırmızı çizgi, üstte şerit ve dolu kırmızı süre rozetiyle okunur (kalın
> halka ve dolgu başlık yok: çok fiş gecikince ekran "kırmızı duvar" oluyordu); sayaç şeridinde her durum kendi renginde.
> Uzaktan görünümün bağlantı noktası yeşil (bağlı = yeşil). _(Sol menünün açık temadaki rengi aynı gün aşağıdaki
> "kart ve menü" kararıyla değişti.)_
>
> **29 Kasım 2026, kart ve menü** (sahibin isteği: _"lafpos.laffogato.net'teki kart tasarımını da raporlar sayfasında
> olan kart tasarımı olsun site genelinde lütfen, ayrıca sidebar da açık renk bir şekilde olursa daha ferah olur açık
> temada"_): **tek kart**, Raporlar'ın kartı: beyaz, saç teli, köşe 18 (gecede 20), gölgesiz; başlık çizgisiz (16 px
> yarı kalın, altında 13 px soluk açıklama, sağda eylemler), içerik başlığın hemen altında kendi payıyla. Kasanın ve
> Uzaktan'ın kartı (`ui/misc.tsx` `Card`) ile yönetimin kartı (`admin/ui.tsx` `Card`) aynı kabı (`FLOAT_CARD` = `CARD`)
> ve aynı başlığı (`CardHeader`) kullanır; eski kasa kartının 56 px başlık şeridi ve altındaki çizgi kalktı (çizgi
> yalnız `divided` ile). Satış ekranı (adisyon, ürün karosu), bar ve müşteri ekranı kart değildir, değişmedi. **Sol
> menü açık temada açık ve ferah:** kartın beyazı ve saç teli sis beyazı zeminde, yazı soluk mürekkep, seçili ekran
> yumuşak turuncu karo (mürekkep ve yarı kalın yazı, ikon turuncunun koyusu); #216'nın "iki temada mürekkep panel"
> kararı açık tema için geri çevrildi. Gecede mürekkep panel aynen kalır. _(Seçili ekranın karosu aynı gün aşağıdaki
> "zeminsiz seçim" kararıyla kalktı.)_
>
> **29 Kasım 2026, zeminsiz seçim** (sahibin isteği: _"lafpos.laffogato.net sitesinde sidebarda tıklayınca işaretin
> rengini değiştir, arka planı öyle yapma; minimalist bir tasarımla devam etmeliyiz, estetik olmalı, güzel
> olmalıyız"_): sol menüde (ray) seçili ekranın **zemini yok**, karo kalktı (`--rail-active-bg` silindi). Seçim yalnız
> renkle okunur: ikon **marka turuncusu** `#ff5a1f` (açıkta beyaz rayda 3.1:1, gecede mürekkep rayda 6.1:1; grafik
> nesnesi kuralı 3:1), ad mürekkep (gecede beyaz) ve yarı kalın; seçim ekran okuyucuya `aria-current="page"` ile
> bildirilir. Üzerine gelince zemin yok, soluk yazı ve ikon mürekkebe koyulaşır; basınca hafif solar (opaklık). Klavye
> odak halkası yerinde. Telefonun alt sekme çubuğu, üst çubuğun sekmeleri ve kartlar değişmedi.
>
> **29 Kasım 2026, AsilPOS logosu, demo şeridi, Merkez** (sahibin isteği: _"Demo veriler yazan kısmı, arka planını vs.
> de daha estetik güzel tasarla. En üstte 'Merkez: Dükkânlar ve Lisans' yazan kısmı da estetik tasarla … logoyu da
> AsilPOS'un logosu yap"_): **AsilPOS logosu** asilpos.com'un işareti (nokta matrisli "A", turuncu çizgi; kaynak
> `RiosenBeq/asilpos-site` `src/data/mark.ts`), tek bileşen `src/components/AsilPosLogo.tsx` (`AsilPosIsaret`,
> gece karolu `AsilPosKaro`; noktalar `src/lib/imza.ts`, müşteri ekranı imzası da bunu çizer). Ürünün kendi yüzünde
> (AsilPOS Uzaktan'ın rayı ve telefon şeridi, Uzaktan girişi, İndir, Merkez başlığı) L'Af karosunun yerinde; işletmenin
> markası olan yerlerde (kasanın rayı, müşteri ve çağrı ekranı, fiş, uygulama simgesi ve açılış ekranı) L'Af kalır
> (30 Kasım 2026: Uzaktan'ın açılış ekranı, simgesi ve manifest'i de AsilPOS, kasanınkiler L'Af; §3 "Açılış ekranı").
> **Demo şeridi** (`DemoSerit`, Uzaktan'ın örnek verisi; tarayıcı demosunun şeridi de aynı dilde): camgöbeği uyarı
> kutusu yerine kartın yüzeyi ve saç teli, yumuşak turuncu "Demo" hapı (canlı nokta), mürekkep "Örnek veriler", soluk
> açıklama (telefonda gizli, tek satır), sağda "Kasa ekranını dene" (telefonda "Kasayı dene", 44 px). **Merkez:**
> kısa ad "Merkez" (telefon şeridinde kesilmez), başlıkta AsilPOS karosu (telefonda şeritte), açıklama ve yanında büyük
> sayılar: dükkân, çevrimiçi, son sürüm.
>
> **29 Kasım 2026, adisyon ve kişi:** baş harf avatarı yumuşak tonda (zemin kişinin renginin %16'sı, harf rengin koyusu,
> ince kenar; dolu renkli daire yok). Seçenek penceresinde çipler eş genişlikte ızgarada (telefonda 2, genişte 3 sütun;
> ad solda, ek ücret sağda; dokunmatikte 48 px), hızlı notlar yuvarlak hap. Ürün aramasında sonuçların başında "N ürün ·
> “aranan” araması" satırı; komut paletinde seçili satırın ikonu turuncu. Değişim hapı (`KPill`) iki yönde yumuşak. Self
> serviste hızlı işlemlerde Taşı yok (İşlemler › "Masa taşı / birleştir"). Uzaktan yönetim › Menü'de ürünün fiyatı (iki
> boyluda "orta / büyük") ve seçeneğin ek ücreti satırda.

### İlkeler

1. **Tek rakam konuşur.** Her ekranda bir kahraman rakam (bugünün cirosu, adisyon toplamı); gerisi onu açıklar. Rakam iri
   ve 500-600 ağırlıkta, sıkı aralıklı; kuruş ve ek bilgi soluk. Etiket küçük (13 px) ve soluk.
2. **Kart gölgesizdir, saç teliyle ayrılır.** Açıkta zemin sis beyazı, kart beyaz; gecede kart zeminden yalnız bir ton açık
   (1.06:1): kartı ince çizgi çizer (`--k-card-line`, `--card-line`), köşe 18 (operatör, 20 Kas 2026: "radiusu biraz
   azalt"; gecede 20). Kart içinde kart yok: iç gruplama kuyu (karo, köşe 14, `--k-well`, `--k-well-2`). Gölge yalnız yüzen
   yüzeyde (menü, pencere, telefonun alt doku).
3. **Mürekkep seçer ve yaptırır.** Seçili durum (sekme, alt menü, sol menüdeki ekran, seçim kartı) ve ana eylem (Öde,
   Kaydet, Bara gönder) mürekkep dolgu, beyaz yazı; ana eylemin ok halkası turuncu (Keel'in koyu düğmesi).
   İstisna segment (aynı görünümde seçim: dönem, Saatlik / Birikimli): gri ray, seçili beyaz başparmak (aşağıda).
   Ekranda tek ana eylem. Sol menü (ray) kartın yüzeyinde ve sade; marka L'Af karosunda ve turuncu vurgularda. Raydaki
   seçili ekran istisnadır (29 Kas 2026): zemin yok, ikonu marka turuncusu, adı mürekkep (gecede beyaz) ve yarı kalın.
   Gecede dolgu tersine döner (açık dolgu, mürekkep yazı).
4. **Renk yalnız anlam taşır.** Turuncu marka ve "şimdi" (vurgu, etkin durum, ilerleme, zamanı daralan iş); artış ve
   olumlu yeşil, düşüş ve tehlike pembeye kayan kırmızı, uyarı sarı, bilgi camgöbeği; hepsi yumuşak zeminli hap, yanında
   ok ya da işaret. Süs için renk kullanılmaz; turuncu az kullanılır.
5. **Grafik sade.** Izgara yok ya da çok soluk; gri bağlam çubukları, vurgulanan aralık turuncu; değer küçük hapta; eksen
   12 px soluk.
6. **Önce telefon.** Tek sütun, yatay kaydırma yok, hedef en az 44 px, alt menü yüzen dok, ek seçenekler alttan açılan
   pencere. Bilgisayarda aynı kartlar iki ve üç sütuna dizilir.
7. **Kasa hızı dokunulmazdır.** Satış akışına ek dokunuş, bekleme ya da küçük hedef getiren hiçbir süs yapılmaz.

### Renk sistemi (29 Kasım 2026)

İki tema, tek kimlik: açıkta **sis beyazı zemin, beyaz kart ve turuncu**, gecede sitenin **gece zemini ve turuncu**. Değerler
`src/index.css` (`--admin-*`; `:root` açık, `.dark` gece) ve `src/styles/keel.css`'te (`--k-*`); oranlar WCAG 2.1 (metin
4.5:1, iri metin ve arayüz öğesi 3:1) ve `tests/design-tokens.test.ts`, `tests/keel-tokens.test.ts`,
`tests/koyu-tema.test.ts`'te sabit.

| Rol | Açık | Gece | Not |
| --- | --- | --- | --- |
| Zemin `--admin-bg` = `--admin-stage` | `#ffffff` | `#050607` | Üst çubuk ve sahne tek zeminde |
| Kart, yaprak `--admin-surface` | `#ffffff` | `#0d1012` | Saç teliyle ayrılır (`--card-line`) |
| İkincil yüzey `--admin-surface-2` | `#fafaf7` | `#181b1d` | Tablo başlığı, pasif alan, kart içi alan |
| Kuyu, gruplanmış alan `--admin-panel` | `#eef0ec` | `#212426` | Segment rayı, tuş, sekme hapı; gecede yüzen yüzey de |
| Çizgi / güçlü çizgi / alan kenarı | `#e9e9ea` / `#c5c6c6` / `#868c88` | `#212828` / `#36403d` / `#727c77` | Alan kenarı kartta 3:1'in üstünde |
| Metin / gövde / etiket | `#0d1012` / `#3b423e` / `#5b6560` | `#eef0ec` / `#bcbfbc` / `#9aa59f` | Gecede saf beyaz metin yok |
| Silik (yalnız devre dışı ve süs) | `#9aa59f` | `#5b6560` | Yazıda kullanılmaz (2.5:1); iri soluk yazı `--k-faint` |
| **Birincil** `--admin-primary` | `#ff5a1f` | `#ff5a1f` | Dolgu ve grafik nesnesi; açıkta beyazda 3.1:1 |
| Birincil, üzerine gelme / basma | `#f04e14` / `#e64a12` | `#ff7a47` / `#f04e14` | |
| **Turuncu yazı** `--admin-primary-ink` | `#bf3908` | `#ff7a47` | Bağlantı, turuncu etiket; her yüzeyde 4.5:1 |
| Birincil üstü yazı `--admin-on-primary` / `-small` | `#ffffff` / `#0d1012` | aynı | Beyaz yalnız iri ya da kalın etikette (3.1:1); küçükte mürekkep (6.1:1) |
| Birincil yumuşak zemin / üzerine gelme / çizgi | `#ffeee9` / `#ffe5db` / `#ffcab7` | `#341c14` / `#472215` / `#8a3a1c` | Seçili satır, etiket, bilgi kutusu |
| Odak halkası `--focus` | `#f04e14` | `#ff5a1f` | 2 px, 2 px boşlukla; her yüzeyde 3:1 |
| Eylem dolgusu `--admin-ink-fill` / `--admin-on-ink` | `#0d1012` / `#ffffff` | `#ffffff` / `#0d1012` | Ana eylem; ok halkası `#ff5a1f`, oku `#0d1012` |
| Seçili sekme `--menu-active-bg` / `-ink` | `#0d1012` / `#ffffff` | `#eef0ec` / `#0d1012` | Sekme, alt menü |
| Sol menü (ray) `--rail-bg` / çizgi / yazı | `#ffffff` / `--k-card-line` / `#535d58` | `#0d1012` / `#212828` / `#9aa59f` | Açıkta açık ve ferah (29 Kas 2026), gecede mürekkep panel |
| Raydaki seçili ekran `--rail-active-ink` / `-icon` | `#0d1012` / `#ff5a1f` | `#ffffff` / `#ff5a1f` | Zeminsiz (29 Kas 2026); ikon rayda 3.1:1 (gecede 6.1:1), ad yarı kalın |
| Başarı | `#0f7a45` zemin `#e7f2ec` | `#3ee08a` zemin `#142d23` | Hazır, ödendi, bağlı, artış |
| Bilgi | `#0b6f8a` zemin `#e7f1f3` | `#2fd6ff` zemin `#122c33` | |
| Uyarı | `#8a5a00` zemin `#fdf2d5` | `#f5c542` zemin `#2d2919` | Sarı: kehribar turuncuya yakındı |
| Tehlike | `#d11a3f` zemin `#fbeaee` | `#ff5c7a` zemin `#341c23` | Pembeye kayan kırmızı: "sil" ile "onayla" karışmaz |
| Zamanı daralan `--admin-signal*` | turuncu yazı ve yumuşak turuncu | aynı | Hesap istendi, onay bekleyen platform siparişi |
| Durum mavisi / mor / pirinç | `#2459e0` / `#6d28d9` / `#765923` | `#2fd6ff` / `#c9b8ff` / `#f2c94c` | Hazırlanıyor / online sipariş / ödül |
| Kısmen ödendi `--admin-partial` | `#a3168f` zemin `#fae6f6` | `#f08ae0` zemin `#33162f` | Fuşya: tehlikeden ve online morundan en az 35° uzak (eski gül tehlikeye 12° yakındı) |
| Dolu masa `--table-busy` | `linear-gradient(155deg, #d6410b → #c23a08 → #9f2f05)`, beyaz yazı | aynı | En açık durakta 4.5:1; işaretler beyaz hapta |
| Marka karosu `--brand-tile` | gece degradesi `#2a2f33 → #0d1012 → #050607`, krem harf, turuncu çekirdek | bir ton açık | Uygulama ikonu (`public/favicon.svg`) |

Kurallar:

- **Turuncu az kullanılır:** ok halkası, etkin durum (anahtar, ilerleme, seçim çizgisi, odak), grafik vurgusu, dolu masa,
  zamanı daralan iş. Geniş alan boyanmaz; ana eylem ve seçim mürekkeptir (ilke 3).
- **Turuncu iki belirteçtir.** `--admin-primary` dolgu ve grafik nesnesidir, yazı rengi değildir (beyazda 3.1:1).
  Turuncu yazı, bağlantı ve yumuşak turuncu zemindeki etiket `--admin-primary-ink` (`text-primary-ink`) ile yazılır.
  `text-primary` ve `text-[var(--admin-primary)]` yazıda kullanılmaz (`tests/ui-rules.test.ts`).
- **Turuncu dolgunun üstündeki yazı:** küçük etikette mürekkep (`--admin-on-primary-small`), beyaz yalnız iri ya da kalın
  etikette (≥ 18,7 px kalın, ≥ 24 px normal). Dolu masada beyaz yazı okunsun diye degrade marka tonundan koyudur.
- **Başarı yeşil kalır:** "ödendi", "hazır", "bağlı", artış yeşille; marka turuncusuyla aynı ekranda karışmaz. Ahududu
  kalktı: zamanı daralan iş turuncudur (tehlikenin pembe kırmızısıyla karışıyordu).
- **Gecede gölge yok;** katman yüzey tonuyla (zemin → yüzey → ikincil yüzey → kuyu) ve ince çizgiyle ayrılır. Saf beyaz
  metin ve saf siyah zemin kullanılmaz; ters dolgu (ana eylem) beyazdır.
- **Renk tek başına anlam taşımaz:** durum simge ya da yazıyla da belirtilir (renk körlüğü, güneş altında tablet).
- **Kafenin kendi yüzeyleri ayrıdır:** müşteri ekranının "ev yeşili" teması ve bayrak çizgisi L'Affogato'nun kimliğidir,
  uygulamanın paletine bağlı değildir. Müşteri ekranının "gece" ve "açık" temaları uygulamanın iki temasını izler.
- **Kasa bilgisayarı:** açılış penceresi (PowerShell, `scripts/kasa/windows/kurulum/kasa-yazici.ps1`) aynı gecede çizilir;
  duvar kâğıdı müşteriye de göründüğü için kafenin yeşilinde kalır (sahibin kararı, 29 Kas 2026):

| Yüzey | Değer |
| --- | --- |
| Kasa bilgisayarının gecesi | `linear-gradient(180deg, #14181B → #0D1012 → #050607)` |

### Belirteçler (`src/styles/keel.css`)

| Rol | Açık | Gece | Not |
| --- | --- | --- | --- |
| Zemin `--k-canvas` | `#fcfcfa` | `#050607` | Sis beyazı, noktasız (sis `#fafaf7`'nin bir tık açığı: turuncu dolgu zeminde 3:1 kalır); gecede sitenin gece siyahı |
| Kart `--k-surface` | `#ffffff` | `#0d1012` | Gölgesiz; saç teli `--k-card-line` (`#e9e9ea` / `#212828`) |
| Kuyu `--k-well` / `--k-well-2` | `#fafaf7` / `#eef0ec` | `#181b1d` / `#212426` | Kart içi karo, basılı durum |
| Mürekkep `--k-ink` / `--k-ink-2` | `#0d1012` / `#3b423e` | `#eef0ec` / `#bcbfbc` | Başlık ve rakam / gövde |
| İkincil `--k-mute` | `#5b6560` | `#9aa59f` | Etiket; kartta ve kuyuda ≥ 4.5:1 |
| Soluk `--k-faint` | `#7f8682` | `#6b756f` | Kuruş, ek; yalnız iri yazı (kartta ve kuyuda 3:1'in üstünde) |
| Ayraç `--k-line` | `#e9e9ea` | `#212828` | Satır arası, alan kenarı |
| Seçili `--k-select` / `--k-on-select` | `#0d1012` / `#ffffff` | `#eef0ec` / `#0d1012` | Sekme, segment, alt menü |
| Vurgu `--k-accent` / `-soft` / `-ink` | `#ff5a1f` / `#ffeee9` / `#bf3908` | `#ff5a1f` / `#341c14` / `#ff7a47` | Grafik vurgusu (`--k-chart-hi`), ışık; üstündeki yazı `--k-on-accent` mürekkep |
| Artış `--k-mint` / `-soft` / `-ink` | `#3ee08a` / `#e7f2ec` / `#0f7a45` | `#3ee08a` / `#142d23` / `#3ee08a` | Artış hapı, canlı nokta |
| Düşüş `--k-neg-soft` / `-ink` | `#fbeaee` / `#d11a3f` | `#341c23` / `#ff5c7a` | Düşüş ve hata hapı |
| Uyarı, bilgi | `--k-warn-*`, `--k-info-*` | aynı adlar | Yumuşak zeminli hap |
| Sekme hapı `--k-tab-bg` | `#ffffff` | `#0d1012` | Zeminde beyaz hap ve saç teli (`--k-tab-line`; gecede kart tonu); kart ve pencerede kuyu, çizgisiz (`.k-on-card`, `[role=dialog]`) |
| Segment `--k-seg-track` / `-thumb` / `-ink` | `rgb(13 16 18 / .06)` / `#ffffff` / `#535d58` | `rgb(255 255 255 / .08)` / `#2e3336` / `#9aa59f` | Saydam ray kartta ve zeminde görünür; seçilmeyen yazı rayda 4.5:1 |
| Açılır liste `--k-pop` / `--k-pop-hover` | `#ffffff` / `#f4f4f2` | `#282c2e` / `#33383b` | Select'in açılan listesi |
| Köşe | kart 18 · karo 14 · denetim 12 · sekme ve segment başparmağı 12 (ray 15) · hap | kart 20 | `--k-r-card/tile/control/pill`, `--r-segment` |
| Boşluk | kart içi 20 · kartlar arası 12 | aynı | 4'ün katları |
| Rakam | kahraman 44-72 px / 500 · KPI 28 px / 600 | aynı | `--k-num-hero`, `--k-num-kpi`; aralık −0,035 em |

Ana eylem ve marka belirteçleri (`--admin-ink-fill`, `--rail-*`) yukarıdaki "Renk sistemi"nde; yazı ailesi Inter (pakette, çevrimdışı).

### Bileşen kuralları

- **Kart (29 Kas 2026: Raporlar'ın kartı her ekranda):** tek kap `FLOAT_CARD` (= yönetimin `CARD`): kartın yüzeyi, saç
  teli `--card-line`, köşe `--r-card` (18; gecede 20), gölgesiz. Başlık `CardHeader`: çizgisiz, iç pay telefonda 16
  (kasa kartında 20), genişte 20; başlık 16 px yarı kalın mürekkep, altında 13 px soluk açıklama, sağda segment, arama
  ya da rozet dikeyde ortalı; sığmazsa eylem alt satıra iner, başlık kesilmez. İçerik başlığın hemen altında kendi
  payıyla (satır listesi 12, gövde 20); başlığın altına çizgi yalnız `divided` ile. Alt eylemler kartın dibinde tek
  satır. Kasa (`ui/misc.tsx` `Card`) ve yönetim (`admin/ui.tsx` `Card`) aynı bileşenleri kullanır: kart görünümü bir
  yerde değişir.
- **KPI kartı (sahibin örneği, 26 Kas 2026: "34 · Days of runway"):** zeminde beyaz kart (köşe 18; kartın içindeyse kuyu
  karo, köşe 14), ikonsuz. Üstte rakam (28-30 px / 500, sıkı aralık), değişim hapı sağ üst köşede (`KPill`: artış yumuşak
  yeşil, düşüş yumuşak kırmızı, iki yön eş ağırlıkta ve okla; 29 Kas 2026'ya dek artış dolu parlak yeşildi); altında 13 px soluk etiket, en altta 12 px açıklama. Şeridin kahraman rakamı tek koyu
  kart (`inverse`, `.k-inverse`: raporların Ciro'su, Genel bakış'ın Net ciro'su). `KpiStrip` ve patronun `KpiTile`'ı.
- **Düğme:** ana eylem mürekkep dolgu ve turuncu ok halkası (tek); ikincil beyaz/kuyu zeminde mürekkep yazı; yumuşak
  düğme (`soft`) yumuşak turuncu zeminde koyu turuncu yazı; yıkıcı eylem kırmızı yazı, onayla.
  Yükseklik 44 (telefon ve dokunmatik), köşe 12. Simge + kısa fiil.
- **Sekme (sahibin örneği, 26 Kas 2026: "Overview · Customer · Analytics"):** görünümler arası gezinme (üst çubuğun
  sekmeleri, raporun Ciro · Ürünler'i, yönetimin süzgeçleri, bölümler). Her sekme kendi hapı: zeminde beyaz ve saç telli (gecede
  kart tonu), kart ve pencerede kuyu (`--k-tab-bg`, `--k-tab-line`), köşe 12, aralarında 6 px; seçili mürekkep dolgu ve beyaz yazı,
  ikonu turuncu (`--menu-active-icon`; gecede açık hapta turuncunun koyusu). Seçili yazı
  kalınlaşınca genişlik değişmez (`data-text`, `TabText`). Sınıf `.k-tab` (yönetimde `StatusTabs`, kasada `Tabs`,
  üst çubukta `.lp-menu-item`).
- **Segment (sahibin örnekleri: "Monthly · Annually", "Hiring plan A · Conservative"):** aynı görünümde seçim (dönem,
  görünüm, tema, ödeme yolu). Saydam mürekkep ray (`--k-seg-track`, köşe 15, 3 px iç pay), seçili beyaz başparmak (köşe
  12) ve hafif gölge, yazı mürekkep; ötekiler `--k-seg-ink`. Ağırlık değişmez. Sınıf `.k-seg` / `.k-seg-opt`.
- **Açılır liste (select):** kapalıyken alan (44 px, köşe 12, ok sağda `--k-mute`); açılınca tablette ve bilgisayarda
  yüzen yüzey (`--k-pop`, köşe 14, tek yumuşak gölge, ince kenar), satır 40 px (dokunmatikte 44), üstüne gelince
  `--k-pop-hover`, seçili satır mürekkep ve kalın, tik sağda. Tarayıcının özelleştirilebilir select'i (`appearance:
  base-select`, Chrome ve Edge 135+, Safari 27); telefonda ve desteklemeyen tarayıcıda işletim sisteminin listesi kalır.
  Sınıf `.k-select` (`Select` bileşeni verir; yerel `<select>` yazılmaz).
- **Seçim kartı ve çipi (servis modu, ödeme türü, seçenek, rol):** dinlenmede ince kenar; seçili mürekkep kenar (2 px
  görünür), kart zemini, mürekkep yazı (`.k-picked`; seçim dairesi `.k-picked-dot`). Renkli seçim kullanılmaz.
- **Anahtar (toggle):** açıkken turuncu ray (etkin durum) ve beyaz topta mürekkep tik, kapalıyken alan kenarı grisi (3:1).
- **Üst çubuk (sahibin örneği; sağ küme 29 Kas 2026, sahibin isteği: "en sağ arama, profil, saat kısmını daha estetik
  yap"):** zeminde, kendi yüzeyi yok: ortada sekmeler (44 px haplar), sağda aynı boyda ve tonda üç hap (`TOP_BTN`,
  `.lp-top-pill`: açıkta kâğıt tonu, gecede kart tonu ve ince çizgi): **durum** (canlı nokta, yarı kalın saat, ince
  ayraç, soluk gün; dokununca kasa; kopunca dolu kırmızı ve "Bağlantı koptu", gün kapalıyken sarı), **arama** (geniş
  ekranda alan gibi: büyüteç, "Ara" ve fareyle kullanılan ekranda `Ctrl K` çipi; darda kare ikon) ve **kişi** (yuvarlak
  avatar; geniş ekranda adı, rolü ve aşağı ok, darda yalnız avatar; kişinin menüsünü açar). Hâlâ yalnız ekranın
  sekmeleri varken görünür (21 Kas 2026 kararı).
- **Telefonun üst şeridi (29 Kas 2026, sahibin isteği: "telde en üst bölümü güzel tasarla"):** solda marka karosu,
  yanında iki satır: ekranın adı (18/700) ve altında 12 px soluk durum (nokta ve "Z 1 açık"; gün kapalıyken sarı "Gün
  kapalı", kopunca kırmızı "Bağlantı koptu"); sağda yuvarlak arama düğmesi ve kişinin yuvarlak avatarı (44 px hedef).
  Durum satırı dokunulmaz (44 px altı hedef olmaz); kasaya alt sekmeden gidilir. Yönetimin telefon şeridi aynı düğmelerle.
- **Gelen işin şeridi (platform siparişi, sitenin uyarıları; 29 Kas 2026, sahibin isteği: "onay bekliyor kısmı çirkin,
  daha estetik yap"; `src/components/ui/inboxStrip.ts`):** tam genişlikte renkli hap değil, sakin bir bildirim kartı:
  kartın yüzeyinde işin renginden çok hafif yıkama (platform turuncu, sitenin uyarısı mor) ve aynı tonda ince çizgi,
  köşe kartın köşesi; başında dolu dairede zil (`InboxBell`), başlık mürekkepte ve yarı kalın, ek bilgi (platform, kod,
  tutar) soluk; sağda **süre hapı** (beyaz hap, kum saati turuncu; son dakikada dolu kırmızı hap ve beyaz yazı: değişim
  yalnız renge kalmaz) ve küçük yumuşak **eylem hapı** ("Gör", "Gördüm"). En az 48 px; platform şeridinin tamamı tek
  düğmedir. Telefonda üst şeridin altında, kenardan 8 px içeride yuvarlak kart; başlık kısalmaz, alt satıra iner.
- **Alan (input):** etiket üstte, 44 px, köşe 12, kenar `--k-line-strong`; odakta halka; hata alanın altında kısa metin.
- **Tablo ve liste:** satır ≥ 52 px, ince ayraç, sayılar sağda ve `tabular`; telefonda sütunlar satır kartına iner.
- **Hap ve rozet:** tam yuvarlak, 22-24 px, 12-13 px orta kalın yazı; yumuşak zemin + koyu yazı, kenarsız; yönü ok ya da
  işaret söyler. İkon karosu (boş durum, komut paleti, liste satırı): kuyu tonunda yumuşak kare (köşe 10-14), mürekkep ikon.
- **Grafik:** yığılmış ya da ince çubuk; gri bağlam, turuncu vurgu; değer hapı (turuncu, mürekkep yazı); ızgara yok. Dağılım için yatay yığılmış çubuk
  ve altında tutar + yüzde satırları (patron panelinin Ödeme türleri kartı).
- **Boş durum:** tek cümle ve sıradaki adım; sıfır yerine "veri yok" / "satış yok".
- **Uyarı:** yumuşak zeminli şerit ya da kart satırı; ikon + kısa metin + tek eylem. Dikkat isteyenler listenin sonunda.
- **Pencere:** bilgisayarda ortada kart (köşe 18); telefonda alttan açılan pencere (üst köşeler 28, tutamaç).
- **Patron paneli (Keel panosu birebir; `src/pages/patron/KeelPanel.tsx`):** en üstte "Bugünkü ciro" etiketi ve dev
  rakam (kuruş soluk), yanında mürekkep "Raporlar" düğmesi; altında dört karo (fiş sayısı, ortalama sepet, açık hesap,
  tahmin ya da hafta; köşede değişim hapı). Sağda mini grafikli beyaz kart (bugün, dün, geçen hafta aynı saat) ve koyu
  kart (ödeme türleri yarım halka göstergede, tür tür tutar ve yüzde). Altında ince çubuklu "Gün boyu" grafiği (gri
  bağlam, turuncu vurgu, yüzen değer çipi, hap eksen), Kıyas, Dönem kıyası, Gün içi; en altta açık adisyonlar, en çok
  satanlar ve dikkat isteyenler. Telefonda ciro bloğu turuncu ışıklı kartta, sağ üstte yuvarlak ok; sıra aynı.
- **Mobil:** üst şeritte marka karosu ve ekranın adı; altta yüzen dok (etkin sekme mürekkep dolgu); içerik tek sütun.

## 1. İlkeler

1. **Zemin, kart, ray:** üst çubuk ve içerik tek zeminde (`--admin-bg` = `--admin-stage`; açıkta beyaz, gecede sitenin gece
   siyahı); içerik beyaz kartlarda (köşe 18, saç teli çerçeve, gölgesiz: kartı zeminden ton değil çizgi ayırır) ya da
   ekranın büyük beyaz yaprağında (o da çerçeveli), kendi içinde kayar. Kart içinde kart yok; yaprağın içindeki kart saç
   teli kenarlı ve gölgesizdir (`--card-line`, `--card-shadow`). Tablette ve bilgisayarda solda sade marka rayı (kartın
   yüzeyinde, saç teli kenarlı): ekranlar arası gezinme yalnız orada.
2. **Renk anlam taşır:** mürekkep ana eylem ve seçimdir (Öde, Kaydet, seçili çip, sekme, alt menü satırı ve kategori:
   mürekkep dolgu, beyaz yazı; gecede açık dolgu, mürekkep yazı); turuncu marka ve "şimdi"dir: ok halkası, etkin durum
   (anahtar, ilerleme, seçim çizgisi, odak), grafik vurgusu, dolu masa (derin turuncu degrade, beyaz yazı) ve zamanı
   daralan iş (hesap istendi, onay bekleyen platform siparişi); yeşil olumlu (hazır, ödendi, bağlı, artış), sarı uyarı ve
   gecikme, pembeye kayan kırmızı hata ve iptal, kobalt hazırlanıyor, camgöbeği bilgi, mor online sipariş, pirinç ödül,
   fuşya kısmen ödendi.
   Renk tek başına durum taşımaz, yanında yazı ya da ikon olur.
3. **Sakin başlık, iri rakam:** ekranın adı başlık satırında (Inter 700, 28-32 px, büyük harf yok); öne çıkan rakamdır
   (tutar, KPI, büyük sayılar: Inter kalın, sıkı aralık).
4. **Dokunmatik önce, aşırı büyük değil:** dokunmatikte her hedef en az 44 px (AGENTS.md kural 8); fareyle ölçülü:
   düğme ve alan 40 px, küçük düğme 32, büyük 44, en büyük 48; yönetimde fareyle 36, sıkı görünümde 32 px. Raydaki ekran
   56 px (alçak ekranda 54, 768 px ve altında 44); alt menü ve kategori satırı 38 px, dokunmatikte 44.
5. **Kullanıcı davranışı önce:** panonun görünümü akışı yavaşlatmaz: ürün kartları sık (ızgarada 4-6 sütun), kategoriler
   tek dokunuş, ana eylem başlık satırının ya da hesabın dibinde hep aynı yerde; telefonda ray yerine alt sekme çubuğu.
6. **Tek açılış anı:** ekrana girerken başlık aşağıdan açılır, yaprak ve kartlar gelir, ilk satırlar 30 ms arayla; sonra
   sakin. Hareket azaltmada hepsi kapalı.

## 2. Belirteçler

### Yazı

- **Inter** (değişken: ağırlık 100-900 ve optik boy; `@fontsource-variable/inter`, `opsz` dosyaları, latin ve latin-ext
  ayrı, pakette, çevrimdışı). Gövde, denetim, başlık ve rakam tek aileden (`--font-sans` = `--font-headline` = Inter);
  iri başlık ve tutarda optik boy kendiliğinden Display'e yaklaşır. Tutarlar `.tabular` / `tabular-nums` ile eşit
  genişlikte. Türkçe harfler (ğ, ş, İ, ı) ve ₺ Inter'de var (latin-ext). Dış kaynaktan yazı yüklenmez.
- **Ölçek:** başlık satırı (`.lp-name`) telefonda 22, tablette 28, geniş ekranda 32 px / 700 / -0.035em; durum cümlesi
  14 px soluk; kart başlığı 17/700 -0.025em, alt satır 13 px soluk; gövde 14-15; mikro 12/500 (en küçük 11). Büyük sayılar
  (`.lp-hs`) 20-22 px kalın; KPI 30-34 px; marka ciro kartında 42 px; müşteri ekranında tutar 48-88/800. Büyük harf
  dönüşümü yok.

### Renk

Palet, roller ve kurallar §0 "Renk sistemi"nde (29 Kasım 2026: sis beyazı zemin ve turuncu, gecede sitenin gece zemini ve
turuncu). Burada yalnız belirteçlerin nasıl bağlandığı durur:

- Değer adları `--admin-*` (`:root` açık, `.dark` koyu); ortak adlar (`--bg`, `--ink`, `--primary`, `--focus`...) onlara
  çözülür; panonun adları: `--rail*`, `--card-line`, `--card-shadow`, `--chart-soft`. Tailwind anlam
  adları iki temada doğru tonu verir: `text-primary-ink` (turuncu yazı), `bg-primary-soft`, `text-signal-ink`,
  `text-blue-ink`, `bg-warning-soft`... Ham ölçekler (`danger-600`, `success-600`...) koyuda değişmez; yalnız beyaz
  yazılı dolu yüzeyde kalır, `tests/ui-rules.test.ts` izinli listeyle tutar. Ham ölçeklerin tonu da paleti izler:
  `danger-*` pembeye kayan kırmızı, `warn-*` sarı, `success-600/700` başarı yeşili, `night` mürekkep.
- **Koyu tema: gece** (22 Kasım 2026'da nötr gece; 29 Kasım 2026'da sitenin gecesi). Kurallar:
  - **Ton merdiveni (gecenin soğuk tonu, düşük doygunluk):** zemin `--admin-bg` `#050607` → kart `--admin-surface`
    `#0d1012` → kart içi alan `--admin-surface-2` `#181b1d` → kuyu `--admin-panel` `#212426`; yüzen yüzey
    `--surface-raised` `#282c2e`. Gölge yok. Kart zeminden yalnız bir ton açık olduğu için zemindeki kartı da
    (pano, bar ekranı) ince çizgi çizer (`--admin-border` `#212828`). Satır ayracı aynı ince çizgi.
  - **Metin** kâğıt beyazı `--admin-text` `#eef0ec`; ikincil `#bcbfbc`, soluk `#9aa59f` (kuyuda da 6:1).
  - **Kimlik turuncu** (açık temayla aynı ton; bordo yok): ok halkası, etkin durum, grafik ve dolu masa turuncu; ana
    eylem dolgusu (Öde, Kaydet, Tezgâh satışı, barın "Hepsi hazır"ı) `--admin-ink-fill` beyaz, üstünde mürekkep; seçili
    sekme ve raydaki ekran kâğıt beyazı hap. İnce üç renk ayraç yalnız müşteri ekranının ev yeşili temasında.
  - **Durum renkleri canlı, zeminleri yumuşak hap:** artış ve başarı yeşil `#3ee08a` (zemin `#142d23`), düşüş ve tehlike
    pembe kırmızı `#ff5c7a` (zemin `#341c23`), uyarı sarı `#f5c542`, bilgi camgöbeği `#2fd6ff`, zamanı daralan turuncu.
    Yön ve durum hep ok, işaret ya da yazıyla birlikte; renk tek başına taşımaz.
  - Deneme şeridi gecede nötr yüzeyde durur (bilgi rengi yalnız küçük noktada); bandın turuncu hâlesi kısık.
  - Bileşen sabit renk yazmaz; her şey `.dark` belirteçlerinden. Müşteri ekranının "gece" paleti aynı değerlerde. Bar
    ekranı, çağrı ekranı, Uzaktan ve Merkez aynı belirteçleri okur.
  - Ölçü `tests/koyu-tema.test.ts`: zemin ve yüzeyler düşük doygunlukta ve soğuk tonda (kırmızı kanal baskın değil), her
    metin ve durum rengi her yüzeyde 4.5:1, rozet yazısı kendi zemininde 4.5:1, eylem dolgusu, alan kenarı ve odak
    halkası her yüzeyde 3:1; turuncunun açık temanın tonunda olduğu, tehlike ve uyarının turuncudan en az 20° uzak durduğu
    ve hiçbir koyu yüzeyin bordo olmadığı da denetlenir.
- **Odak halkası** 2 px turuncu (açıkta birincilin bir ton koyusu `#f04e14`: sis ve kâğıt yüzeyde de 3:1), 2 px
  dışarıda; rayda mürekkep, mürekkep zeminli bildirimde beyaz. Alan odakta turuncu kenar ve 3 px yumuşak turuncu hâle.

### Biçim

- **Köşeler** (panonun merdiveni, 20 Kasım 2026'da bir boy sıkı; operatör: "radiusu biraz azalt"): ray ve pencere 22
  (`--r-stage`), yaprak, kart, üst çubuk ve cam çubuk 18 (`--r-leaf`, `--r-card`, `--r-glass`), kart içindeki karo ve ürün
  karosu 12 (`--r-tile`), alan ve düğme 10 (`--r-control`, `--r-btn`), rozet ve süzgeç çipi 6 (`--r-chip`); Tailwind'in
  `rounded-lg/xl/2xl/3xl`'i 8/10/14/18. Sekme ve segment başparmağı 12, segment rayı 15 (§0, 26 Kas 2026); adet seçici ve iz hap. Sütun grafiğinin üst köşesi 6, yatay çubuk hap.
  `.surface-soft` müşteri ekranının yönetimdeki önizlemesinde aynı merdiveni çizer. Patron panelinin gruplanmış liste
  kartı rayın köşesinde (`--r-group` 22): geniş köşe, ferah iç boşluk.
- **Gölge** mürekkep (`#0D1012`): kart gölgesiz (`--shadow-card` yok), yaprak `--shadow-leaf`, açılan ve yüzen parça
  (pencere, menü) `--shadow-pop`. Koyuda gölge yok; ayrımı ton merdiveni ve ince çizgi yapar.
- **Boşluk:** 4'ün katları; kabuk payı 12, kartlar arası 16, kart iç payı 20, sahnede başlık satırıyla yaprak arası 16.
- **Hareket:** üzerine gelme 160 ms, durum 280 ms, açılış 620-1000 ms; hep `--ease-out` (0.16, 1, 0.3, 1). Basılı ölçek
  0.97; kart üstüne gelince 2 px kalkar; ok halkası üstüne gelince ve odakta 45° döner.

### Çizimler

laffogato'nun çizimleri (`public/illustrations/`, docs/BRAND.md §6.1: düz dolgu, 2 px espresso kontur, altı renk,
yazısız) `src/assets/illustrations/`'ta; `EmptyState art=` ya da `<Illustration>` basar (`alt=""`, anlamı başlık taşır;
koyu temada porselen bir disk üstünde). Eşleme: fiş (açık sipariş yok), boş fincan tabağı (sonuçsuz arama), boş kek
standı (kategoride ürün yok), fincan (adisyon boş), espresso (bekleyen fiş yok), çalar saat (hazırlanan kalem yok), bilet
(rezervasyon yok), kupon (müşteri yok), kapı (gün açılmadı), affogato (bugün satış yok), kalp (her şey yolunda).

## 3. Kasa ekranları (masalar, adisyon, bar, kasa, patron)

- **Kabuk** (`src/components/AppShell.tsx`; panonun kabuğu, "menüsüne kadar 1:1"): tablette ve bilgisayarda (md+)
  solda **tam boy marka rayı** (`.lp-rail`, 84 / 100 px, köşe kartın köşesi; açıkta beyaz ve saç telli, yazı soluk
  mürekkep; gecede mürekkep panel; seçili ekranda zemin yok, ikonu marka turuncusu, adı mürekkep (gecede beyaz) ve yarı
  kalın (29 Kas 2026, "zeminsiz seçim"); başında L'Af karosu, ana
  ekrana götürür), sağ sütunda 64 px **üst çubuk**: **ortada ekranın sekmeleri** (sayfanın `Stage menu`'sü buraya
  taşınır: Masalar'ın bölümleri, Siparişler'in görünümleri, Kasa'nın günleri; panonun ortalı sekmeleri, seçili mürekkep
  dolgu, beyaz yazı), sağda durum (canlı nokta, saat, Z; dokununca kasa; kopunca kırmızı, gün kapalıyken sarı hap),
  arama (⌘K) ve kişinin düğmesi (avatar ve aşağı ok; kişinin menüsünü açar). **Üst çubuk yalnız ekranın sekmeleri
  varken görünür** (sahibin isteği, 21 Kas 2026): sekmesiz ekranda (yönetim, raporlar, patron) kalkar, içerik yukarı
  yayılır; durum (nokta ve saat, dokununca kasa), internet rozeti ve genişte arama rayın dibinde tek satırda, kişinin
  menüsü raydaki Araçlar'da. **Kayma yok** (sahibin isteği, 22 Kas 2026): üst çubuk ve uyarı şeritleri (platform
  siparişi, site zili, deneme, lisans) yalnız sağ sütunda açılıp kapanır, ray hiçbir ekranda ve hiçbir uyarıda yerinden
  oynamaz (e2e taraması her ekranda rayın yerini karşılaştırır); çubuğun açılıp kapanması çizimden önce belirlenir
  (`TopTabsClaim`); seçili sekmenin kalın yazısı genişliği önceden ayırır (`data-text`); yaprakta `scrollbar-gutter:
  stable`. Rayda her ekran ikon üstte kısa ad altta (`NavItem.label`), satır 56 px (alçak ekranda 52 ve 44); seçili
  ekran zeminsiz: ikonu turuncu, adı yarı kalın; üzerine gelince yalnız renk koyulaşır, basınca hafif solar; menüde olmayan ekranın
  yeri de seçili görünür (adisyonun geldiği ekran, Eğitim cihazında Kasa; `data-on`). Dipte ince çizginin altında
  **Yenile** (sayfayı yeniden yükler: kasa programının penceresinde tarayıcının yenile düğmesi yok; gönderilmemiş
  kalemler cihazda durur, kaydedilmemiş ayarı tarayıcı sorar; sahibin isteği, 28 Kas 2026), **Araçlar** (kişinin
  menüsü: tema, tam ekran, ekranlar) ve **Kilitle** (oturumu kapatır; uzaktan görünümde Çıkış).
  Ray sığmazsa kendi içinde kayar, dip yerinde kalır. Telefonda ray yok: üst şerit (karo, ekranın adı, arama,
  bağlantı ve gün, kişi) ve alt sekme çubuğu (etkin sekme mürekkep dolgu, beyaz yazı). Platform siparişi onay
  bekliyorsa üst çubuğun altında sakin bir bildirim kartı (§0 "Gelen işin şeridi").
- **Araçlar çekmecesi** (`src/components/ToolsDrawer.tsx`): tam ekran, uygulamanın yüzeyinde, vurgu turuncu; yukarıdan
  perde gibi iner; satırlar ölçülü (18 px yarı kalın, 56 px), sırayla gelir, üstüne gelince ve etkin ekranda küçük ok
  halkası belirir. İki grup: Ekranlar; Bu cihaz ve oturum (Ekranı kilitle, Ekranı yenile (telefonda ray olmadığı için burada da), tema
  Açık / Koyu / Cihaz ya da bar teması, tam ekran, uzaktan çıkış). Raydaki Araçlar, üst çubuktaki kişinin düğmesi ve telefonda avatar ile "Daha" açar.
- **Sahne** (`src/components/ui/Stage.tsx`; panonun içerik alanı): zeminin üstünde **başlık satırı** (panonun "Welcome
  back, Alex" satırı): solda başlık (Inter 700, 28-32 px) ve tek cümle durum, sağda büyük sayılar (`Hero`: küçük beyaz
  kartlar, köşe 12, etiket üstte soluk, sayı kalın) ve eylemler (önce ikincil, en sağda ana eylem). Altında içeriğin
  kendi içinde kaydığı **beyaz yaprak** (köşe 18) ve geniş ekranda (lg) sağda **ikinci dizin kartı** (`aside`: Masalar'da
  masasız siparişler ve bugünkü rezervasyonlar). `float` yaprak zeminsizdir: kartlar zeminde yüzer (patron paneli,
  yönetim, raporlar). Telefonda başlığı üst şerit yazar (sahnedeki yalnız ekran okuyucuda), durum cümlesi, sayılar ve
  eylemler alt alta, sekmeler başlığın altında yatay hap şeridi. Sayfanın `PageHeader`'ı başlık satırına, eylemleri
  eylemlerin yerine taşınır (portal). Yönetimde (`headerInLeaf`) başlık yaprağın başında, solda beyaz **alt menü kartı**.
- **Sekmeler** (`.lp-menu`, `.lp-menu-item`): ikon, ad ve sağda soluk sayı. Yatayda her sekme zeminde kâğıt tonunda kendi hapı
  (köşe 12; §0 "Sekme"), seçili mürekkep dolgu, beyaz yazı, kalın; kenar, gölge yok. Üst çubukta 44 px, alt menü kartında
  (`.lp-subnav`, kenarsız beyaz kart) alt alta zeminsiz satır (38 px, grup başlığı 12 px soluk). Üst çubuğun
  sekmesi, telefonun sekme şeridi, yönetimin alt menüsü ve adisyonun kategorileri aynı bileşendir (§5 "Yerleşim ve
  ızgara").
- **Durum renkleri:** masa boş kesikli kenarlı açık kart, dolu marka turuncusunun derin degradesinde beyaz yazılı kart (iki
  temada), hesap istendi soldaki beyaz şerit ve beyaz "Hesap" hapı, kısmen ödendi altta beyaz ilerleme çubuğu ve "₺X kaldı";
  hazır kalem beyaz hapta nabızlı; online (siteden gelen) sipariş her
  ekranda mor. Bar ekranında kalem bekliyor nötr (gri halka), hazırlanıyor mavi, hazır yeşil, teslim edildi gri (yazıyla
  "Teslim edildi"); sarı yalnız zamanı söyler (ayardaki dakikayı geçen fişin süre rozeti, planlı saat), kırmızı alarm ve
  iptal.
- **Masalar:** başlık satırında "Masalar" ve tarihli durum cümlesi; sağda büyük sayılar (dolu masa, hesap istendi
  turuncu, açık hesap) ve eylemler (Gel-al, Paket, ana eylem Tezgâh satışı); bölümler üst çubuğun ortasında (dolu
  sayısıyla). Yaprakta bölümün adı, görünüm (plan / liste) ve plan: kabın hem enine hem boyuna sığar (16:10). Geniş
  ekranda sağdaki kartta masasız siparişler ve bugünkü rezervasyonlar, darda yaprağın altında. Masa kartı köşe 18, ad
  kalın, tutar kartın en büyük yazısı (26/700), altında süre ve garson; bara gitmiş ve hazır kalemler küçük hap, hazır
  olan yeşil ve nabızlı. **Plan düğme olmaktan çıkacak kadar küçülmez** (23 Kasım 2026, sahip: "butonlar her ekrana tam
  uyumlu değil"): planın en küçük boyu en küçük masayı 64 × 56 px'in üstünde tutar (`planMinHeight`, 280-640 px);
  alçak ekranda (küçük kasa bilgisayarı, Windows ölçeği %125-150, yatay telefon) plan bunun altına inmez, yaprak kayar.
  **Kart içeriğini kesmez, sadeleştirir:** ene göre tutarın boyu ve süre satırı (`@min-[…]`), planda boya göre de
  (`tile-low/short/mini/flat`, `index.css`): 108 px'in altında süre ve garson satırı, 88'in altında iç boşluk 8 ve tutar
  20 px, 80'in altında rozet satırı çekilir (hazır sayısı köşede ✓ hapı), 52'nin altında ad ve tutar tek satır. Kısmen
  ödenmiş masada süre satırının yerinde kalan tutar yazar. Kısalan masa adı ipucunda (`title`).
- **Adisyon** (20 Kasım 2026, operatör: "espresso based vs. kısmı da ekteki gibi olabilir, componentleri bir yap"):
  geniş ekranda (xl) solda **alt menü kartı**, yönetimin alt menüsüyle aynı bileşen (`.lp-subnav`, `.lp-menu-col`,
  genişlik `--side-w` 240): "Kategoriler" grup başlığı küçük ve soluk, kategoriler alt alta 38 px satırlarda
  (dokunmatikte 44); her satırda adından eşlenen **tek renk ikon** (16 px; `src/lib/categoryIcon.ts`: matcha yaprak,
  espresso ve sıcak fincan, soğuk kahve ve frappe pipetli bardak, smoothie narenciye, frozen kar tanesi, tatlı pasta
  dilimi, atıştırmalık sandviç, karaoke mikrofon, ekstra artı…; eşleşmeyende etiket; sık kullanılanlar yıldız), ad ve
  sağda soluk ürün sayısı. Seçili kategori mürekkep dolgu, beyaz yazı ve kalın. Tablette ve telefonda aynı satırlar yatay
  **sekme şeridinde** (üst çubuğun sekmeleri gibi; seçili sekme görünür alana kayar, şeridin sağı solarak biter).
  Renkli karo, dolu yeşil seçim ve gölgeli hap çip kalktı.
- **Satış ekranı sade** (20 Kasım 2026, operatör: "satış kısmını minimalist, güzel, temiz bir yapıda sun"): ortada arama
  (beyaz, saç teli, gölgesiz, "/" kısayolu) ve ürün **karoları**: beyaz, köşe 12, saç teli çerçeve; gölge, kalkma, süs
  şerit ve ekle dairesi yok (kartın tamamı ekler). Ad 14.5/600 iki satır, tek boyluda fiyat dipte (15/600); seçenekli
  üründe sağ üstte zeminsiz soluk seçenek simgesi (44 px dokunma alanı); iki boyluda kartın dibinde ikiye bölünmüş sade
  şerit (saç teli, ortada ayraç; boy adı soluk, fiyat mürekkep; dokununca kuyu tonu). Durum yalnız yazıyla (Tükendi
  kırmızı, Son N sarı). Sağda hesap yaprağı: masanın adı (24-28/700) ve künye; gönderilmemişler öteki gruplarla aynı
  sade başlıkta (sarı yalnız noktada; sarı zemin, başlık çipi ve toplamın altındaki uyarı satırı kalktı: durumu grup
  başlığı ve "Bara gönder (N)" söyler); satırda sade adet seçici (ince çerçeveli boş daireler, çöp soluk), satırın
  kendisi düzenlemeye açar; seçenekler soluk tek satır. Toplam 32 px, gönderilmemiş varken etiketi "Toplam · tahmini".
  Altta tek saç teliyle ayrılan blok: hızlı işlemler (48 px), ikincil "Bara gönder (N)" ve tek ana eylem "Öde · ₺X"
  mürekkep dolgu ve turuncu ok halkası.
- **Mağazanın satış ekranı** (KP-15a, `src/pages/order/perakende`; profil `perakende`, adres yine `/adisyon/:id`): ürün
  karosu yok, iş ekranı iki yaprak. Solda başlık ("Satış" ve #no, künye, sağda "Okuyucu hazır" ve okutma kuyruğu), altında
  arama (sunucuda; sonuçlar alanın altında yüzen yüzeyde, satır 48 px, ok tuşları ve Enter) ve satırlar: ad 15/500,
  altında soluk nitelik · stok kodu · birim fiyat ("/ Metre"), sağda adet seçici (44 px eksi ya da çöp, yazılabilen adet,
  artı) ve satır tutarı 15/600; yeni eklenen satır kısa süre yumuşak turuncu zeminde, görünür alana kayar. Sağda
  (`--cart-w`) dipte toplamlar (32 px toplam) ve eylem satırı: kare İndirim ve İşlemler, kalanı mürekkep "Ödeme al".
  Telefonda tek sütun: satırlar kayar, toplam ve eylem satırı altta sabit (320 px'te de görünür). "Adisyon" ve "masa"
  geçmez; okutulan ürün eklenemezse (pencere açık, barkod yok) kısa uyarı, ses ve titreşim. İşlemler › İade kendi
  ekranına geçer; orada "Satışa dön" (ikincil düğme) başlığın sağında, iade bitince sonuç kartında durur. **Beklet ve geri
  çağır** (KP-15b): İşlemler › Beklet kısa pencere açar (isteğe bağlı ad, Enter bekletir). Başlığın sağında "Bekleyen
  satışlar (n)": bekleyen yokken sessiz düğme, varken yumuşak turuncu zemin ve sayı (dar ekranda yalnız simge ve sayı).
  Liste penceresinde satır: ad ya da "Satış" ve #no, altında soluk saat · adet · bekleten, sağda tutar ve "Geri çağır"
  (44 px); geri çağrılamıyorsa düğmeler kapalı, nedeni listenin üstünde. Bekleyen satış salt okunur: arama alanının
  yerinde "Bu satış bekliyor" notu, ana eylem "Satışa devam et"; Siparişler kartında sarı "Bekliyor" rozeti. Ekranın
  bekliyor gördüğü satışı başka kasa geri çağırırsa (ya da "Satışa devam et"te geç kalınırsa) salt okunurluk sürer: mavi
  "Bu satış başka kasada sürüyor" notu, ana eylem "Yeni satış". Başlık satırında durum rozeti dar sütunda (telefon, dikey
  tablet) alt satıra iner; "Okuyucu hazır" yazısı 1024 px altında yalnız simge (yazı ekran okuyucuya): "Satış" kırpılmaz.
- **Bar ekranı ve "Bara gönder" ayarı** (Yönetim › Ayarlar, varsayılan açık; operatör 20 Kas 2026): kapalıyken kalem
  hiçbir istasyona gitmez (istasyonsuz yazılır, teslim sayılır), adisyonda "Bara gönder (N)" yerine "Kaydet (N)" (onay
  ikonu), Bar rayda, telefon sekmelerinde ve komut paletinde yok; adres elle açılırsa "Bar ekranı kapalı" notu.
- **Patron paneli** (sahibin örneği, 22 Kasım 2026: telefonun gruplanmış listesi; `src/pages/patron`). En üstte
  **bugünün cirosu** kartsız, zeminde, ekranın en büyük öğesi (Inter kalın, tablo rakamı; ₺ işareti ve kuruş soluk; boyu
  kabın enine göre, telefonda "₺357" ekranın yarısını doldurur); altında küçük satır "KDV dahil · N adisyon · ortalama ₺X"
  ve canlılık (nokta ve yazı: "Gün açık · az önce", "3 dk önce", eskiyse "son güncelleme 11:41"). Onun altında tek küçük
  soluk satır (`GunSatiri`, UZ2): "Son sipariş 22:41 · Gün sonu: 23:12 · Z 3" ya da "· Gün açık · 19:05'ten beri" (altında
  önceki gün sonu); kasa susmuşsa amber ikinci satır "Kafeden son veri 22:50 · bilgi eski olabilir"; aynı satır "Tümü"
  şube satırında, Uzaktan yönetimin kasa kartında. Hemen altında **Kıyas**
  kartı: başlık satırı solda "Kıyas · 11:40 itibarıyla" (gün kapandıysa "Kıyas · gün sonu"), sağda soluk canlılık; ince
  ayraçlı satırlar "Dün", "Geçen hafta bugün", "Geçen ay bugün": solda soluk etiket, sağda yarı kalın tutar (aynı saate
  kadar) ve **değişim hapı** (tam yuvarlak, yumuşak zemin; düşüş ok aşağı ve "%63,4", artış ok yukarı ve "+%83,1"). O gün
  satış yoksa "satış yok", veri yoksa "veri yok", yalnız gün sonu toplamı biliniyorsa tutarın yanında "gün sonu". Satıra
  dokununca ayrıntı açılır (tarih ve gün adı, gün sonu toplamı, adisyon, ₺ fark). Öteki kartlar aynı dilde (`Group`,
  `Row`): Gün boyu (birikimli, saatlik ya da tablo; sakin yazı sekmeleri), Gün içi (açık adisyon, indirim ve ikram, iptal,
  yazarkasadan geçmeyen, online, masadaki kişi), Ödeme türleri (Kasa ve Raporlar), Hafta ve ay (gün sonu tahminiyle), Açık adisyonlar, Dikkat
  isteyenler, En çok satanlar. Kart başına tek başlık satırı; ikon karosu, tekrar eden kenarlık ve gölge yok (kartı iki
  temada yalnız saç teli çizer). Yerleşim `.lp-patron`: telefonda ve dik tablette tek sütun
  (ciro, kıyas, grafik, gün içi, ödemeler, hafta ve ay, sonra listeler), 1024'ten iki, 1440'tan üç sütun. Kıyasın verisi
  üç yoldan gelir (`shared/today-stats.ts` `StatsSource`): kasa, eski kasada bulutun gün raporları, ikisi de yoksa özetin
  iki rakamı.
- **Kasa, Siparişler, Rezervasyon, Müşteriler, Eğitim cihazı:** aynı sahne; görünüm sekmeleri (Bugün / Geçmiş günler;
  Açık / Online / Paket ve gel-al / Kapanan) üst çubuğun ortasında, içerik yaprakta; Müşteriler iki yaprak (liste, kayıt).
- **Gün sonu üç adım** (30 Kasım 2026, `src/pages/cash/DayCloseFlow.tsx`): tek pencere, üstte dokunulmaz adım çubuğu
  (`1 Kasayı say · 2 Devredecek nakit · 3 Günü kapat`; geçerli adım mürekkep çizgi ve yarı kalın, geçilen soluk
  mürekkep, gelecek ayraç rengi). Adım başına kısa ekran ve başlık (`text-lg`) ile tek satır açıklama; birincil düğme
  hep altta sağda ("Devam", son adımda "Günü kapat" ya da "Sayımsız kapat"), solunda "Vazgeç" ya da "Geri". Açık
  adisyon varsa çubuksuz bir ön adım (liste, "Devam" kapalı). Kasayı say "Günü aç" gibi büyük tutar kutusu ve tuş
  takımı (`Numpad md`, klavyeyle de); rakam görene canlı "Beklenen nakit" ve fark hücresi (denkse yeşil, değilse sarı;
  sabit eşikli kırmızı yok, alarm eşiği sunucunun). Devredecek nakit iki bağlı alan ve üç çip; teslimde "Kime" çipleri.
  Günü kapat özet listesi (`dl`, saç telli satırlar, kasada kalan kalın), sayımsızda sarı `Notice`, Token'da (Beko)
  sarı Z ve fotoğraf hatırlatması. Sonuç tek ekran: nane rengi onay ikonu, karolar (kör kasada yalnız sayılan, teslim,
  devreden), yazdırma düğmeleri, katlı "Ayrıntılı Z raporu" (`details`, 44 px özet satırı) ve "Bitti".
- **Bar ekranı:** sahnede üstte cam çubuk (karo, "Bar ve mutfak", sekmeler, araçlar), altında sayaç şeridi (34 px rakam)
  ve fiş ızgarası.
- **Yaprağın içindeki kartlar** saç teli kenarlı ve gölgesizdir, zemindekiler de saç teli çerçeveli ve gölgesiz
  (`--card-line`, `--card-shadow`); seçili kartın kenarı mürekkep.
- **Logo:** L'Af, laffogato.net ve uygulama ikonuyla aynı vektör (`src/components/LafMark.tsx`); karoda (`LafTile`)
  uygulama ikonunun kendisi. Yazı tipine bağlı değil, Didot'u olmayan Windows ve Android'de de aynı. Karo uygulama
  ikonunun oranında: logo karonun yüksekliğinin yarısı, köşe kenarın %22'si (arayüzün köşe ölçeğinden bağımsız; `TILE`,
  `src/components/LafMark.tsx`).
- **Açılış ekranı** (28 Kasım 2026, sahibin isteği: "lafpos.laffogato.net'e girerken 'AsilPOS yükleniyor' diyor; orayı
  estetik ve yenilikçi şekilde aç"; `index.html` `#acilis`, `src/lib/acilis.ts`, `src/components/Acilis.tsx`). Kasa
  penceresinde, Uzaktan'da ve demoda **tek** açılış: zeminde ortada uygulama ikonu (L'Af karosu, `--brand-tile`;
  Uzaktan'da AsilPOS karosu, aşağıda), altında "AsilPOS" (sistemin yazısı, 22 px / 600), ince **ilerleme çizgisi**
  (160 px, 3 px; turuncu, açıkta koyu tonu) ve **durum satırı** (13 px soluk). Marka optik ortada: alttaki blok hata
  hâlinin yerini önceden ayırır, durumlar arasında karo kıpırdamaz.
  - **Uzaktan'ın kimliği** (30 Kasım 2026): AsilPOS Uzaktan ürünün kendi yüzüdür; açılış ekranının karosu, sekme
    simgesi ve "ana ekrana ekle" manifest'i ("AsilPOS Uzaktan") AsilPOS'tur. Kasada ve tarayıcı demosunda üçü de
    işletmenin markası (L'Af) olarak kalır. Karo `AsilPosKaro`'nun görünümünde: gece zemini `#050607`, 1 px açık çizgi
    (gecede karo zeminle aynı renktedir, çizgiyle görünür; açıkta açılış karosunun gölgesi), nokta matrisli "A" karonun
    %62'si. Gövde noktaları harflerin, üç turuncu nokta çekirdeğin katmanında: açılış anında turuncu çizgi yerine düşer.
    Tek kaynak `src/lib/imza.ts` (`ASILPOS_ISARET`, `ASILPOS_KARO`). `index.html` ve `public/` kasanın hâliyle kalır; fark
    Uzaktan derlemesinin çıktısında yapılır (`vite.config.ts` `uzaktanKimligi`: karo ve kare işaretin biçemi; simgeler
    ve manifest `public-uzaktan/`'tan aynı adreslere), React'teki eş `REMOTE` iken aynı katmanları çizer. Simgeler:
    uygulama simgelerinde işaret karonun %62'si (maskable'da %50, güvenli alanda), sekme simgelerinde büyür (favicon.svg
    %75 ve imzadaki kalın nokta; 32 pikselde noktalar piksele oturur, 16 pikselde birleşir); üreticisi
    `scripts/uzaktan-simge.mjs`. Ayrıntı `docs/07-UZAKTAN-ERISIM.md` §4 "Kimlik"; `tests/uzaktan-kimlik.test.ts`,
    `e2e/uzaktan.mjs`.
  - **Sitesiz kasanın kimliği** (KS32): siteye bağlı olmayan kasada (mağaza, Türkiye dışındaki şube, `LAFFOGATO_URL`'siz
    kasa) açılış ekranı, sekme ve pencere simgesi ve ana ekrana eklenen uygulama ("AsilPOS") Uzaktan'ınkiyle aynı
    AsilPOS karosu ve simgeleri; işletmenin markası görünmez. Kasa derlemesi bunları `dist/web/asilpos-kimligi/`'ne yazar
    (`vite.config.ts` `sitesizKimligi`), kasa sunucusu şubenin site bağına göre aynı adreslerden verir (`server/app.ts`);
    sayfanın `<html data-kimlik="asilpos">` işaretiyle React'teki eş de AsilPOS karosunu çizer. Siteye bağlı kasa (Tuzla,
    Marina) L'Af olarak kalır, yanıtları bayt bayt aynı (`tests/sitesiz-kimlik.test.ts`, `e2e/sitesiz.mjs`). Kasanın
    kendi ekranları da aynı kuralı izler (M-K3): rayda, telefonun üst şeridinde, yönetimde ve Yardım'da `MarkaKarosu`,
    girişte sayfanın kimliği (`src/lib/kimlik.ts`): sitesiz kasada L'Af karosunun yerinde AsilPOS karosu. Müşteri ekranı
    boşta AsilPOS karşılamasını çizer (aşağıda "Müşteriye dönük ekranlar"), satışta ve teşekkürde logo yerine işletmenin
    adını yazar (işletme logosunu yüklediyse hepsinde o durur); L'Affogato'nun sloganı siteye bağlı olmayan hiçbir kasada görünmez. Çağrı ekranının karosu da bu kasalarda
    AsilPOS'unki (0.97.0). Girişin sağ alt köşesinde müşteri ekranındaki köşe imzası durur (`KoseImzasi`); siteye bağlı
    kasanın girişi değişmez. **Kendi adı olmayan mağaza kafenin adını taşımaz** (`tests/magaza-adi.test.ts`)
  - **Hız:** durağan HTML ve satır içi biçem, dış kaynak yok (yollar satır içi SVG); uygulamanın biçemi ilk çizimi
    bekletmez (`vite.config.ts` `acilisBicemi`), ekran biçem yerine oturmadan kalkmaz. Zemin ilk karede uygulamanın
    zemini (iki temada; tema kararı uygulamanınkiyle aynı, tarayıcı çubuğu da); içerik **140 ms sonra** belirir: kasada
    hızlı açılışta yalnız zemin görünür, titreme yok. Zorla bekletme yok: uygulama hazır olunca ekran 220 ms'de söner,
    sönerken altındaki ekrana dokunulur. Yerleşim kayması yok (ekran sabit, uygulamanın üstünde).
  - **Tek açılış anı** (~1 sn, bir kez; yalnız saydamlık ve konum, betik çalışırken de akar): karo belirir, turuncu
    çekirdek yukarıdan yerine düşer (affogato'nun dökülen espressosu), ad yükselir, çizgi ve satır gelir; çizginin
    üstünden yumuşak bir ışık geçer. Hareket azaltmada hiçbiri yok, durağan hâli aynı.
  - **Durum satırı gerçek aşama** (`acilisAsama`): "Uygulama yükleniyor" (betik), "Kafeye bağlanılıyor" (Uzaktan
    kurulumu), "Demo kasa hazırlanıyor", "Oturum açılıyor", "Menü ve masalar alınıyor" (Uzaktan'da "Kafenin son durumu
    alınıyor"), "Ekran hazırlanıyor" (ilk ekranın parçası ve verisi); çizgi aşamayla dolar, geri gitmez. Bekleten her
    yer (`AcilisBekle`, ilk açılışta `PageLoading`) ekranı tutar; sonuncusu kalkınca söner. Ekran bir kez kalkar:
    sonraki beklemeler kendi göstergesini çizer, girişten sonra açılış verisi beklenirken aynı ekran (geç belirir).
  - **Yavaş ve hata:** 8 sn'de sarı noktalı "Bağlantı yavaş, bekleniyor", 20 sn'de kenarlı "Yeniden dene" (sayfayı
    yeniler). Betik ya da biçem yüklenemezse "AsilPOS açılamadı" ve "Program dosyaları yüklenemedi; …" ile mürekkep
    "Yeniden dene" (44 px). Açılış verisi gelmezse aynı ekranda hatanın adı ("Bu cihaz kasaya ulaşamıyor"), kodu, Kopyala, Yeniden dene ve (Uzaktan'da
    parola soran girişte) Çıkış; demo açılamazsa "Demo açılamadı". Uzaktan'da kafe bağlanmadıysa İndir açılır (değişmedi).
  - **Erişilebilirlik:** ekran okuyucuya tek durum bölgesi ("AsilPOS açılıyor", yavaşta "Bağlantı yavaş, bekleniyor"),
    görünen satırlar gizli; hata uyarı bölgesinde. Yazılar rem (büyütülünce taşmaz, ekran kayar, ortalama kırpmaz),
    alçak ekranda karo küçülür. Renkler iki temada AA, çizgi ve odak 3:1 (`tests/acilis-ekrani.test.ts`). e2e açılışı
    bekletilen, yavaş, hatalı ve yüklenemeyen hâlleriyle her boyutta tarar (`e2e/run.mjs` `acilisEkrani`).
- **Giriş ekranı** (pano): zeminde solda ters **marka kartı** (mürekkep zemin, gecede açık; sağ üstte yumuşak turuncu
  ışık; köşe 22; L'Af karosu, işletmenin adı, 112 px saat, tarih ve ekip), sağda beyaz PIN kartı (köşe 22, yumuşak gölge):
  "Hoş geldiniz", PIN noktaları, sis tonunda yumuşak tuşlar (köşe 18, kalın rakam) ve mürekkep "Giriş" tuşu turuncu ok
  halkasıyla. Telefonda marka ve saat kartın üstünde mürekkep şerit. Kilit ekranında yalnız oturum açılır (mesai 4 Kasım
  2026'da kaldırıldı).
- **Ödeme penceresi** üç yol: Tutar (nakit ya da kart, para üstü), Kalem (seçili kalemler), Paylaş. Paylaş'ta önce
  "Kaç kişiye bölünsün?": 2, 3, 4, 5, 6 büyük çipler (56 px, kalın rakam) tek dokunuşla böler, daha kalabalık masa
  adet seçiciyle (en çok 30). Altında **Eşit | Elle**: Eşit'te kalan kuruşu kuruşuna bölünür; Elle'de her ödenmemiş
  payın kendi tutar alanı olur, eşit bölüşle dolu gelir, son pay kalanı kendisi gösterir ("Kalanı alır"); pay sıfır ya
  da eksi olamaz, toplam kalana eşittir, düğme "Payları kaydet" (kaydedilmeden ödeme düğmesi "Önce payları kaydedin"
  der). Paylar sırayla ve istenen yöntemle alınır: sıradaki pay mürekkep kenarlı, ödenen pay yeşil onaylı. Pay tutarını
  sunucu hesaplar (`shared/order-calc.ts` `splitState`, elle tutarlar `orders.split_amounts`); hesap değişince (kalem,
  iptal, indirim, ödeme iptali) elle paylar düşer, kalan yeniden eşit bölünür ve pencere bunu kısa notla söyler.
- **Ödenmez kişi seçimi** (`OdenmezModal`): ödenmez (adisyonun tamamı, ödeme penceresinden ya da İşlemler'den; tek
  kalem, kalem sayfasındaki "Ödenmez yaz") kayıtlı bir kişi seçilmeden yapılmaz. Tek pencere: "Kimin adına?" araması
  (ad ya da telefon), iki grup: Personel (etkin kullanıcılar, avatar ve rolüyle) ve Müşteriler (boş aramada son gelenler,
  telefonun son 4 hanesiyle "Telefon •• 1122"); seçili satır mürekkep kenar ve tik. Altında neden çipleri (mürekkep) ve
  alan; personel seçilince "Personel yemeği", patron seçilince "Patron hesabı" önerilir, yazılan neden ezilmez. Kişi
  seçilmeden onaylanınca ileti alanın altında ("Kimin adına yazılacağını seçin"). İkram ve zayide kişi sorulmaz.
  Sepette ödenmez kalem "Ödenmez · Garson" diye işaretlenir; raporda "Garson adına", Z'de ödenmez satırının altında
  kişi kişi döküm. Yazarkasada fiş tek kesilir, paylar cihazda ayrı ödeme. Ödeme düğmesi
  pencerenin alt şeridinde, kaydırınca kaybolmaz; yanında para üstü, eksik ya da bahşiş notu. Düğmenin tutarı bahşişi
  içerir (kartta bankanın POS'una girilen tutar) ve eksik adımı söyler ("Ödenecek kalemleri seçin", "Önce hesabı
  bölün"; açık hesapta "açık hesaba yaz"). Tablet ve bilgisayarda iki sütun: solda tutar, tuş takımı, yazarkasa ve
  alınan ödemeler; sağda ödeme türleri, Verilen, Bahşiş ve ciro dışı kapanış. Sepet yazarkasada beklerken AsilPOS'ta
  ödeme, ciro dışı kapanış ve ödeme iptali kapalı; durum ve "Sepeti iptal et" en üstte. Sonuç ekranında para üstü en
  üstte, mürekkep kenarlı nötr kutuda.
- **Adisyon** (4 Kasım 2026 yenilemesi): iki kart, ürünler | hesap. Ürünlerde üstte arama ("/" ile), geniş ekranda
  solda kategorilerin alt menü kartı (sayılarıyla), darda aynı sekmeler şeritte; kartta sitedeki görsel ya da (fotoğrafsızda) kategori tonunda sahnede işletmenin soluk logosu (`IsletmeLogosu`; yüklediği logo, koyu temada daha az soluk; yoksa L'Af; sitesizde baş
  harf; görseller açıkken bütün kartlar aynı görsel alanlı, boy değişmez), ad, fiyat, iki boylu üründe boy düğmeleri, tükendi soluk ve rozetli. Hesap bir bakışta okunur:
  - **Başlık:** masa adı (22/700) ve numara; künye (kişi, garson, açılış saati ve süresi, müşteri, not); durum
    çipleri (Kapandı, İptal, Birleşti; Hesap yazdırıldı sarı, Kısmen ödendi fuşya, "3 kişiye bölündü", "2 ürün
    gönderilmedi").
  - **Kalemler duruma göre gruplu** (`src/pages/order/cartGroups.ts`): Gönderilmedi (sarı, cihazdaki sepet, en üstte),
    Barda (kobalt nokta; bekliyor mu hazırlanıyor mu kalemde yazar), Hazır (yeşil), Teslim (nötr; bara gitmeyen kalem
    de), İptal edilenler (kırmızı). Grup başlığı yapışkan, sayısıyla. Her kalemde adet hapı, ad ve boy, seçenek çipleri,
    not ve sağa hizalı kalın tutar.
  - **Kalem işlemleri kalemden tek dokunuşta:** İkram et, Ödenmez yaz (kişi seçilir), Zayi yaz, Kaleme indirim, Taşı
    (taşıma penceresi kalem seçili açılır), Not ekle (bar fişi canlı görür, `PUT /orders/:id/items/:itemId/note`), en
    altta kırmızı İptal et.
  - **Toplam** 28/700; altında hızlı işlemler sakin bir sırada, ikon ve kısa ad: Böl, İndirim, Taşı (self serviste yalnız İşlemler'de), Hesap
    yazdır, İşlemler (İşlemler telefonda başlıkta). Tek birincil eylem mürekkep "Öde · ₺X" (gönderilmemiş varsa önce
    gönderir); gönderilmemiş kalem varken ikincil "Bara gönder (N)" ve geri alınabilir çöp kutusu. Ödeme alamayan rolde
    (garson) birincil eylem "Bara gönder (N)" ya da "Hesap yazdır" ve altında "Ödemeyi kasa alır".
  - **Telefonda önce ürünler:** alttaki yapışkan sepet çubuğu ("3 ürün · ₺780 · Sepet", gönderilmemiş sayısı sarı
    rozette: yumuşak zemin, koyu sarı yazı) sepeti açar, yanında "Bara gönder" (erişilebilir adı "Bara gönder (N)");
    tutar kısa yazılır, 360 px'te de kesilmez. Kalemsiz adisyonda da durur ("Sepet boş"): oda sayacı, "Masayı boşalt"
    ve boş durum sepette. Sepette en üstte "Ürün ekle" ürünlere döner; geçişte odak öteki görünümün geçiş düğmesine
    geçer. Bildirim alttaki bloğun (hızlı işlemler ve eylem şeridi ya da sepet çubuğu) ölçülen boyunun üstünde durur
    (`--action-bar-h`).
  - **Durumlar:** boş masa (fincan çizimi, "Masayı boşalt"), kapanmış adisyon (yeşil "Kapandı", katalog yok, adisyon
    ortada), sitede ödenmiş online sipariş (mor şerit, tahsil edilmez, Z'ye girmez), tezgâh satışı (Öde kalemleri ödeme
    bekleyen olarak yazar ve ödemeyi açar, ödeme alınınca kalemler kendiliğinden bara gider, satış bitince yeni satış).
  - **Ödeme bekliyor:** tezgâh satışında "Öde"den sonra ödeme alınmadan pencere kapanırsa kalemler sepette en üstte
    sarı noktalı "Ödeme bekliyor" grubunda ("Ödeme alınınca bara ve mutfağa gider"); bar ve çağrı ekranı görmez,
    Siparişler kartı "barda" saymaz, sarı "Ödeme bekliyor" rozeti gösterir. Grubun "Ödemeden gönder"i (sipariş
    yetkisi) bekleyenleri hemen bara yollar; istek sürerken kilitli. Ödeme alamayan rol (garson) "Öde" görmez, boş
    sepette "Bara gönder" ipucunu görür.
- **Bar ekranı:** fişler kabın genişliğine göre 1-5 sütunlu ızgarada (telefon 1, tablet dikey 2, bilgisayar 3, geniş
  ekran 4-5; container query). Aynı satırdaki fişler eşit boyda, Başla ve Hepsi hazır dipte hizalı. Üstte sayaç şeridi
  tek çerçevede, ince bölmeli (Bekliyor, Hazırlanıyor, Teslim bekliyor, Geciken; sıfırken gri; telefonda başlıkta hap
  sayaç). İkon kutusu yalnız geniş ekranda (lg); tablet dikeyde hücre etiket ve rakamdır, etiket kesilmez. Şerit veriye
  bağlı: bağlantı kopunca eski fişlerle birlikte kalır. Fişin üstünde 4 px durum çizgisi (gri bekliyor, mavi
  hazırlanıyor (gecede camgöbeği: `--admin-blue` gecede sitenin camgöbeği), yeşil hazır, sarı ve kırmızı gecikme); geciken fişte ayrıca ince renkli kenar, alarmda dolu kırmızı süre
  rozeti ve başlıkta hafif kırmızı iz (halka ve dolgu başlık yok). Sayaç şeridinde her hücrenin altında durumun renginde
  ince çizgi (sıfırken soluk), değer varken ikon kutusu aynı tonda; başlıkta yer (masa, numara, çağrı) en büyük yazı, ikinci satırda
  numara, garson ve gönderim saati, tahsil edilecek bir şey yoksa yeşil "Ödendi" (hesap kapanmış ya da tamamı ödenmiş,
  ya da fişin kalemleri seçilerek ödenmiş; tezgâh satışı ödeme alınınca düşer; "Ödemeden gönder" ile gidende yok,
  teslimde tahsil edilir). Ödeme ya da iade anında görünür ya da kalkar.
- **Müşteriye dönük ekranlar** (kasa menüsü olmadan, otomatik kilit yok):
  - **Müşteri ekranı** `/musteri-ekrani` (iki ekranlı kasanın ikinci monitörü ya da müşteriye dönük tablet): boşta
    karşılama (L'Af, 800 ağırlıkta başlık, bayrak çizgisi, slogan; dönen duyurular, karekod, saat), adisyon açıkken
    kalemler (saç telli kart; adet yuvarlakta, birden çok adet vurgu tonunda; boy ve seçenekler adın altında tek satır,
    kuruş soluk, ikram vurgu tonlu hap) ve ters kartta hesap özeti: ortada büyük tutar, altında döküm kuyusu (indirim,
    servis; kısmi ödemede toplam, ödenen ve dolan çubuk, başlık "Ödeme alınıyor", tutar "Kalan tutar"), en altta
    karekod ve dönen duyuru (karekod yalnız yatay kapta; alçak ve dar dikey kapta şerit çizilmez). Ödemeden sonra
    teşekkür: haleli onay imi, "Ödeme alındı" hapı (0 TL'de yazılmaz) ve self serviste bilet gibi çağrı numarası (uzun
    kimlik, "Masa WWWWWW", ekranla küçülen yazı ve kırılan kelimeyle telefonda da taşmaz). Bu karşılama siteye bağlı kafenindir (Tuzla, Marina).
    **AsilPOS karşılaması** (0.97.0; siteye bağlı olmayan kasa, `AsilPosKarsilama`): yukarıdan inen ince turuncu ışık
    küçük noktalı A'nın ilk nokta sırasında biter, altında yere düşen ışık gibi nokta nokta yayılır; zeminde işaretin
    kendi ızgarası (aynı adım, aynı hiza), karşılama yazısından önce söner. Altında karşılama (1280'de 55 px, ikincil
    mürekkep) ve en büyük yazı olarak **mağazanın adı** (99 px / 600): mağaza ev sahibidir, A onun logosu sanılmasın diye
    ada yapışmaz. Ad bilinmiyorsa karşılama adın boyunu alır. Boylar harf sayısından gelir (38 harfli ad iki satır), ölçüm
    kodu yok; karşılamanın tavanı adın boyunun %94'ü, telefonda adın tabanı 32 px, karşılamanınki 28 px (uzun büyük harfli ad
    üç satır olabilir). Karekod varken yazı kartın üstündeki yere sığar: 1000 px'ten alçak geniş ekranda (1600×900) işaret ve
    kart 1280'deki boyda, kısa dikey telefonda öbek kartın üstünde kalan yerde ortalanır; tümü büyük harf adda satır aralığı 1.2. Dikey ekranda yazı öbeğinin ortası yüksekliğin %45'inde. Tek
    hareket: 30 saniyede bir, ışının içinden inen 2,5 saniyelik ışık (dönüşüm ve opaklık); sayfa gizliyken ve hareket
    azaltmada zamanlayıcı kurulmaz. Yeşil temada ışık ve noktalar altın sarısı, turuncu yok. Ekran görseli eklenince
    karşılamanın yerine görsel çizilir. **Köşe imzası** (`KoseImzasi`; sahip, 22 Aralık 2026: "değişse de sağ alt köşede
    asilpos yazsın ve logo ile asilpos com yazsın"): her kasada, her temada ve her durumda (karşılama, sipariş, ödeme,
    teşekkür, çağrı numarası, görsel) sağ altta noktalı A, "Asil Pos" (600) ve "asilpos.com" (ikincil mürekkep). Zemin
    renginde opak bir köşe sekmesidir: karşılamada ayırt edilmez, fotoğrafın üstünde küçük bir kâğıt köşe olur. 1280'de
    17 px yazı, 27 px işaret, 56 px şerit (1920'de 23/36/76, telefonda 14/22/46); şerit sipariş ve teşekkürde alttan,
    karşılamada duyuru ve karekoddan ayrılır, hiçbir öğe ona değmez (`e2e/sitesiz.mjs` alçak ekranlarda ölçer); yanındaki
    duyurunun bırakacağı en `--d-imza-yeri`. Alçak kapta (576-704 px ve altı) çağrı numaralı teşekkür mağazada bir boy
    küçülür; kafede yalnız 8 harften uzun masa adında, "No 34" ve "Masa 12" aynı kalır. Dar ekranda sipariş başlığında uzun
    mağaza adı kısalır, sipariş numarası kısalmaz. Ayarı ve onu gizleyen bir parametresi yoktur
    (`tests/imza.test.ts`), kâğıt fişte yoktur. Ölçü takımı tek yerde: `src/styles/musteri-ekrani.css` `.d-olcu`.
    **Değiştirilebilir:** Yönetim ›
    Müşteri ekranı'ndan tema (gece ve porselen uygulamanın iki temasının değerlerinde, ev yeşili kafenin kendi rengi; §0
    "Renk sistemi"), karşılama başlığı ve alt satırı, teşekkür başlığı, en çok 6
    duyuru, karekod adresi ve yazısı, saat ve seçenekler; sağda gerçek ekranın canlı önizlemesi (aynı bileşen,
    `CustomerDisplayView`). **İşletmenin yüklediği logo** (0.133.0; `shared/isletme-logosu.ts`, `YuklenenLogo`): her kasada
    tek kural, yüklenen logo ya da bugünkü çizim. AsilPOS karşılamasında A'nın yerinde durur (ışık logonun üstünde biter,
    zemin noktaları arkasında silinir; "Karşılamada Asil Pos işareti" kapalıyken de), kafede L'Af'ın yerinde (ortada ve sol
    üstte); siparişin başlığında ve teşekkürün sol üstünde logo ya da adın yerinde. Köşe imzası değişmez; ekran görseli
    varken boşta görsel çizilir. Logo kutusuna oranı bozulmadan sığar, kendi pikselinin iki katından çok büyümez
    (1280×720'de ortada 122 px, başlıkta 36-44 px; ölçüler `.logo-yeri`). Siparişte ve teşekkürde kareye yakın (eni boyunun
    iki katından az) logonun yanında işletmenin adı da yazar: logonun içindeki ad o boyda okunmaz. Dikliği 1:2'den, uzunluğu
    12:1'den çok olan logo başlık satırına hiç girmez, yerinde yalnız ad durur; karşılamada yine logo. 480 px'ten dar ekranda
    siparişin başlığında 4:1'den uzun logo ve adıyla duran logo (ad kalır), 360 px'ten darda hiçbiri çizilmez. Zeminde
    okunmayan logonun altına beyaz ya da mürekkep taban konur (`logoTabani`; koyu logo gecede, beyaz logo açık temada): bakılan
    logonun parçalarıdır, renkli amblemin altındaki küçük koyu ad okunmuyorsa taban gelir; taban başka bir parçayı yutacaksa
    ve kendi zemini olan logoda konmaz. Müşteri ekranında logo inmeden bugünkü logo belirmez, yeri boş kalır (sitesiz kasanın
    siparişinde ad durur); bozuk ya da inmeyen logoda bugünkü çizim durur, kırık görsel simgesi hiç çıkmaz
    (`e2e/sitesiz.mjs` her boyda ölçer). Kartta iki küçük önizleme (açık ve gece), "Logoyu değiştir"
    ve "Logoyu kaldır"; hemen kaydedilir. Ayar sunucuda (`customerDisplay`), ekran oturumsuz okur (`GET /api/public/display-config`,
    yarım dakikada bir; son görünüm cihazda saklanır). Siteye bağlı olmayan kasada ayrıca "AsilPOS karşılamasına dön"
    (başlık, alt satır, teşekkür ve tema şubenin dilindeki ilk hâline; taslağa yazar, görselleri silmez) ve "Karşılamada
    Asil Pos işareti" (kapalıyken yalnız ortadaki A gider; alan yalnız kapalıyken yazılır). `?tema=acik` porselen açar (eski kurulum adresleri).
  - **Çağrı ekranı** `/cagri`: Hazırlanıyor ve büyük numaralı Hazır; platformun gel-al siparişinde platformun kodu ve adı.
    Başlıkta işletmenin adının solunda yüklediği logo (48 px boyda), yoksa bugünkü karo. Sayfa açılırken karo bir an görünür,
    logo inince yerine geçer. 480 px'ten dar ekranda 4:1'den uzun logo, 360 px'ten darda hiçbiri çizilmez: ad kalır.
  İkisi de ilk karesinden koyu açılır (gece loş salonda en parlak yüzey olmasın).
- **Grafik** (pano): tek seri; sütunlar gri bağlam, tek vurgulu sütun turuncu (en yüksek değer ya da sayfanın seçtiği;
  değer hapı turuncu, yazısı mürekkep; üzerine gelinen sütun vurguyu alır), sütun en çok 36 px, üst
  köşe 6; kıyas serisi gri çizgi, tek eksen; tutar ekseninde kesirli
  adım yok, verisi olmayan dönemde eksen yerine ekranın zamanını söyleyen boş durum çizilir (Bugün henüz satış
  yok, Bu günde satış yok, Bu dönemde satış yok; `ColumnChart` `emptyLabel`, `src/components/charts.tsx`). Dokunmatikte
  grafiğin tamamı tek hedeftir (telefonda 24 saatin sütunu 11 px): dokunulan ya da parmak yana kaydırılınca altına gelen
  sütunun değeri dışarı dokunulana dek kalır, dikey kaydırma sayfanındır; klavyede grafik odak alır, oklar sütunlar
  arasında gezer; ekran okuyucu gizli veri tablosundan okur. Süre grafiğinin ekseni dakikayla (0, 2 dk, 4 dk;
  `ColumnChart` `unitDivisor` 60 ve `tickFormat`). Kıyas döneminde hiç değer yoksa kıyas çizgisi, açıklaması ve ipucu
  satırı çizilmez. Isı haritası aynı turuncunun tonları; dokunmatikte hücresi 44 px (harita yana kayar), dokunulan hücrenin
  değeri lejantın altında.

## 4. Yönetim paneli

Panel açıkken `<html data-area="admin">`; aynı renkler ve aynı sahne, sıklık farklı (fareyle 36 px düğme, "Sıkı
görünüm"de 32). Kurumsal 6 px yüzey (4 Kasım 2026) kalktı: yönetim ve raporlar kasayla aynı köşe merdiveninde.

- **Yerleşim** (`src/components/admin/AdminShell.tsx`): kabuğun rayında "Yönetim" seçili; sahnede geniş ekranda (lg)
  solda beyaz **alt menü kartı** (köşe 18, zeminde yüzer): grup başlıkları küçük ve soluk (Genel, Menü, Salon ve kasa,
  Ekip, Bağlantılar, Sistem), altında bölümler ikon ve adlarıyla; seçili satır mürekkep dolgu, beyaz yazı; sayaç yalnız iş
  bekleyen yerde (tükenen ürün, gönderilemeyen gün), ne saydığı ipucunda ve ekran okuyucuda; dipte "Kasa ekranlarına
  dön" ve "Sıkı görünüm". Sağda pano yaprağı (`float`): sayfanın başlığı zeminin üstünde (30/700, çizgisiz), açıklaması ve
  eylemleri (sağda önce ikincil sonra ana eylem), altında zeminde yüzen kartlar (`Stage headerInLeaf`). Tablette alt
  menü yatay kayan hap şeridi, telefonda kabuğun kendi üst şeridi (geri, bölümün adı, arama, bağlantı, kişi) ve
  `/yonetim`'de gruplu bölüm listesi.
- **Tablolar:** yalnız başlık ve satır çizgileri (başlık şeridi zeminsiz, `--table-head-bg`), rakam sağa hizalı ve
  tablo rakamı (`tabular-nums`); kitin `DataTable`'ı, raporların `ReportTable`'ı ve roller matrisi aynı başlığı çizer; seçili
  satır yumuşak turuncu zeminde, solda 3 px turuncu çizgi.
- **Kasa ekranının önizlemesi:** yönetimdeki birebir önizleme (Yönetim › Müşteri ekranı) `.surface-soft` ile kasa
  köşelerinde kalır (@theme köşeleri ve `:root`'un `--r-*` değerleri); gerçek ekranla aynı görünür.
- **KPI şeridi** (pano): her hücre kendi kartı (`KpiStrip`, köşe 18, aralarında 12 px), solda yumuşak tonlu ikon karosu ve
  etiket, rakam 34 px kalın sıkı, değişim rozeti (köşe 8) rakamın sağında; seçili hücre mürekkep kenarlı.
- **Bileşenler** (`src/components/admin/ui.tsx`): `PageHeader` (yaprağın başında zeminin üstünde; `headerInLeaf` değilse başlık
  satırına taşınır), `Card` (köşe 18, saç teli çerçeve, gölgesiz; başlık 16/600, alt
  satır 13 px), `KpiStrip`, `StatusTabs` (kâğıt tonunda çipler, köşe 8, seçili mürekkep dolgu), `Segmented` (kitin `.seg`'i: açık gri hap ray, ince kenar, seçili beyaz başparmak; telefonda tam
  genişlikte satıra kırılır; radyo grubu klavyesi), `DataTable`, `ActionMenu` (⋯, köşe 14, portalda), `QuickLook` (sağdan
  hızlı bakış, köşe 22, telefonda alt sayfa), `ActionRows`, `Timeline`, `Badge`, `EmptyState`, `SearchField`. Düğme köşe 10;
  dokunmatikte 44, farede 36, sıkı görünümde 32 px.
- **Sayfalar:** Genel bakış (KPI şeridi: net ciro geçen haftanın aynı günü aynı saatine göre, adisyon,
  açık adisyon, indirim ve ikram, online sipariş; saatlik grafik; en çok satanlar; dikkat isteyenler;
  sistem sağlığı), Ürünler, Seçenekler, Masa planı, Ödeme türleri, Personel ve yetki, Yazarkasa, Site
  ve Asil paneli, Ağ ve uzaktan erişim (yerel adres ve Tailscale karekodu), Ayarlar, Denetim kaydı (zaman çizelgesi),
  Raporlar (dönem segmenti, Karşılaştır seçimi, rapor sekmeleri, önceki dönemle KPI şeridi; kıyas açıkken tablolar dönem,
  kıyas dönemi ve fark sütunlarıyla), Mal girişi (yalnız Asil yönetim paneline bağlı
  kasada: malzeme arama, satır başına miktar ve birim, o gün fatura kalemi girmiş malzemenin satırı altında uyarı kutusu, ana
  eylem "Panele yaz"; altta Son girişler durum rozetiyle).

### AsilPOS'un eklemeleri (Innex ve Area Board kitine göre)

1. **Koyu tema:** aynı roller sitenin gece değerleriyle (§2 "Koyu tema: gece"), her çift AA'da test ediliyor.
2. **⌘K komut paleti** (Innex §1.2 önerisi): ekranlara, yönetim bölümlerine, ürünlere ve personele atlar;
   "Yerel ürün ekle", "Personel ekle", tema, kilit gibi eylemler. Türkçe harfleri katlayarak arar
   ("cay" Çay'ı, "sut" Süt'ü bulur). Kasa ekranlarında da çalışır (Ctrl K ya da sol menüdeki büyüteç).
3. **Daraltılabilen kenar çubuğu** ve **sıkı görünüm** (Innex §4 "yoğunluğu bir ayar olarak düşün"):
   cihazda saklanır. Sıkı görünüm yalnız fareyle etkilidir; dokunmatikte hedefler 44 px kalır.
4. **Telefon ve tablet** (Innex'in hiç çizmediği; impeccable `adapt`): telefonda kart yok, yönetimin
   girişi gruplu bölüm listesi, tablo satır kartına, çekmece alt sayfaya döner; tablette dar ikon menüsü
   ve sığmayan ikincil sütunlar gizlenir.
5. **Derin bağlantı:** hızlı bakış adresle açılır (`?urun=`, `?kisi=`); geri tuşu çekmeceyi kapatır, komut
   paleti doğrudan kayda götürür.
6. **Sistem sağlığı kartı** (Innex §3 fikir 5): site menüsü, online sipariş, Asil yönetim paneli, yazarkasa ve
   yedeğin durumu tek yerde.
7. **Menüyü panelden alma bölümü** (Yönetim › Site ve Asil paneli › "Asil yönetim paneli · menü", 30 Kasım 2026; adlar
   2 Aralık 2026'da panelin sade sözcüklerine geçti, TERİM-1): kartın
   bölüm ayracının altında (`SECTION`) son geçiş ya da geri dönüş satırı, son geçiş raporunun özeti (engelleyen yoksa yeşil onay,
   varsa kırmızı çarpı; sayılar tek gri satırda, genel engeller kırmızı), rapor satırları gri karoda (ilk 12; "Bütün
   satırlar" ile tamamı; engelleyenin etiketi kırmızı, ayrıntısı gri). Düğmeler: "Menüyü panelden almayı dene" (ikincil; eski
   adı "Panele geçişi dene"), "Menüyü tamamen panelden al" (mürekkep ana eylem; eski adı "Panele geç"; kapalıyken nedeni
   altta tek satır), panel kipinde "Menüyü yine siteden al" (kırmızı kenarlı; eski adı "Menüyü yeniden siteden al"). Geçiş ve geri dönüş onay penceresiyle (geçiş mürekkep onay, geri dönüş kırmızı); düğmeler yalnız
   patron ve yöneticiye, öbürlerine tek satır açıklama.

## 5. Ortak bileşenler ve etkileşim (28 Ekim 2026, 17 Kasım 2026'da kitin diline geçti)

Kasa ekranları `src/components/ui/*`, yönetim `src/components/admin/ui.tsx` kullanır; ikisi aynı belirteçlerden
ve aynı kurallardan çizilir. Yeni ekran önce bu parçalara bakar, kendi denetimini yazmaz.

- **Düğme** (`src/components/ui/Button.tsx`; panonun düğmesi): köşe 10 (`--r-btn`). `primary` ve `ink` ekranın tek ana
  eylemi: mürekkep dolgu, beyaz kalın yazı (gecede açık dolgu, mürekkep yazı), sağında turuncu **ok halkası** (`Ring`,
  `.lp-ring`; oku mürekkep, üstüne gelince ve odakta 45° döner, devre dışıyken gri); geniş ana düğmede yazı solda, halka
  sağda. Ana eylemde baştaki ikon yok. `soft` yumuşak turuncu zeminde koyu turuncu yazı (panonun "Receive" düğmesi),
  `secondary` beyaz ve ince kenar (üstüne gelince mürekkep kenar), `ghost` kenarsız, `success` dolu yeşil (bar ekranında
  "Hepsi hazır"),
  `danger*` kırmızı. Kapat düğmesi yumuşak gri daire (panonun ikon dairesi). Kare ikon düğmesinde halka yok.
  Gölgeler: ana eylem mürekkep yumuşak gölge (`--shadow-action`), ikincil, alan ve çip çok hafif gölge
  (`--shadow-control`); gecede ikisi de yok. İkincil düğmenin üstüne gelince zemin sis tonu, kenar alanın kenarı. Ölçü merdiveni (fareyle /
  dokunmatikte): `sm` 32 / 44, `md` 40 / 44 (yönetimde fareyle 36), `lg` 44 / 48, `xl` 48 / 56; yazı 13, 14, 15, 16 px.
  Giriş alanı, açılır liste ve arama alanı düğmeyle aynı boyda (40 / 44; yönetimde fareyle 36), yazı fareyle 14 px.
- **Ölçek:** sayfa başlığı 28-32/700 ve 13 px açıklama (`PageHeader`), bölüm 16/700, kart başlığı 17/700, mikro
  etiket 12/500; kart arası 16 px. KPI karosu tek bileşen (`Stat`: 13 px etiket, 30 px kalın rakam, `strong` 40
  px, sıkı aralık); rakam yerine kelime yazılmaz ("—" ve ipucunda "Sayılmadı").
- **Durumlar:** her denetimin dinlenme, üzerine gelme, basılı (zemin bir ton koyu; dokunmatikte `hover`
  çalışmadığı için basılı renk ayrıca yazılır), odak (2 px birincil halka) ve devre dışı hali var. Devre dışı
  birincil düğme gri zemin ve soluk yazıdır, yarı saydam değil; bir bilgi cümlesi devre dışı düğme olarak
  çizilmez ("Ödemeyi kasa alır" düğmenin altında yazıdır).
- **Sekme ve seçim** (§0 ilke 3: seçim mürekkeptir): `Tabs` (bölüm, istasyon, sipariş listesi; seçili mürekkep hap,
  sayı hapı sıfırsa gizli, dar ekranda yatay kayar: seçili sekme rayda görünür kalır, içeriğin gizlendiği kenar solar,
  `useRail`) ve `Segmented` (2-4 eşit seçenek; açık gri hap ray, ince kenar, seçili beyaz başparmak). Seçim çipi `Chip`
  (`src/components/ui/Field.tsx`; hap, `aria-pressed`): beyaz, ince kenar, seçili mürekkep dolgu; hazır neden ve süre
  seçiminde (`tone="ink"`) ayrıca tik. Dolu yeşil hap yalnız olumlu durumdur (hazır, ödendi); sarı durum rengidir,
  seçim için kullanılmaz; bağlantı koyu turuncu (`text-primary-ink`), kobalt yalnız durum. Adet ve kişi sayısı `Stepper`
  ile: hap grup, yuvarlak eksi ve artı, değer; en küçük adette Kaldır; tek değerli pencerede `size="lg"`. Tuş takımı
  (`Numpad`): sis tonunda yumuşak tuşlar (köşe 18, kalın rakam), onay tuşu mürekkep ve turuncu ok halkalı.
- **Boş, yükleniyor, hata:** `EmptyState` (kart içinde `compact`, sayfada varsayılan, bar ve çağrı ekranında
  `large`; başlık ekranın sözüyle, "Liste boş" değil), `Skeleton` / `ListSkeleton` (ilk yüklemede), `ErrorState`
  (boş durumla aynı ölçek ve üç boy: kart içinde `compact`, sayfada varsayılan, tam ekranda ve bar ekranında `large`;
  yeniden dene ile; kodlu hatada altta küçük "K-900 · kayıt 12" ve Kopyala, `KodSatiri`). Yüklenirken ya da hata varken "yok" yazılmaz. Uygulamanın açılışı (oturum, açılış verisi, ilk
  ekran) çarkla değil açılış ekranıyla beklenir (§3 "Açılış ekranı"); `PageLoading` ilk açılışta onu tutar.
- **Onay ve metin isteme:** tarayıcının `confirm()` / `prompt()` pencereleri yok; `confirmDialog` /
  `promptDialog` (`src/components/ui/Confirm.tsx`) eylemi adlandıran düğmeyle, yıkıcı eylemde kırmızı. Para ya da
  kayıt değiştiren her düğme istek sürerken kilitlidir (`loading`), ikinci dokunuş gitmez. Pencere ve hızlı bakış
  çekmecesi köşe 22, kenarsız, derin yumuşak gölge (gecede saç teli); başlık 20/700, Kapat
  (yumuşak gri daire) başlığın ilk satırında; pencerede başlık kesilmez, hızlı bakış çekmecesinde en çok iki satır. Onay ve
  metin isteme penceresinde Kapat yok (Vazgeç aynı işi yapar, Escape ve arka plan da vazgeçer).
- **Tutar girişi:** ekrandaki tuş takımı (`Numpad`) fiziksel klavyeyle de çalışır: rakam, `,` ve sayısal
  takımın ondalığı virgül; ana sıradaki `.` ardından üç rakam gelirse binlik ayıracı ("2.000"), değilse ondalık
  ("45.90" = 45,90 TL); Enter onaylar, odaktaki tuşa yeniden basmaz. Önceden dolu tutarın üstüne ilk tuş yazar.
  Kalandan fazlası sessizce kırpılmaz, alan uyarır. Tümünü silen tuş "Temizle", tek rakamı ⌫ siler.
- **Alan:** kısa ipucu (16 karaktere kadar: "zorunlu", "5–120") etiketin sağında; uzunu alanın altında yardım metni ve
  alanın açıklaması (`aria-describedby`); etiket satırı tek satır kalır (13/600 mürekkep), iki sütunlu formda alanlar
  hizalı. Köşe 12 (arama alanı da), çok hafif gölge. Odakta turuncu kenar ve 3 px yumuşak turuncu hâle, hatada kırmızı kenar,
  açık kırmızı hâle ve ileti alanın altında (`Field`, `src/components/ui/Field.tsx`). Aramanın temizle düğmesi küçük gri
  dairede çarpı. **Anahtar** (`Toggle`): açıkken turuncu ve beyaz topta küçük mürekkep tik, kapalıyken gri (3:1).
  **Adet seçici** (`Stepper`): sis tonunda hap ray, içinde beyaz yuvarlak eksi ve artı. **Şifre kutusu** (`PasswordInput`;
  yerli `type="password"` yok): alanın görünümünde, gizliyken yalnız noktalar (gerçek karakter sayfaya yazılmaz), göz
  düğmesiyle karakterler noktaların yerinde belirir ("Şifreyi göster" / "Şifreyi gizle"; PIN'de "PIN'i", Uzaktan'da
  "Parolayı"); güç çubuğu (Zayıf, Orta, İyi, Güçlü) yalnız yeni şifre alanında. `Field` içinde etiket yalnız yazıyı sarar
  ve alana `for` ile bağlanır: göz düğmesinin adı alanın adına karışmaz.
- **Gelen işin zili:** platform siparişi ve sitenin uyarıları şeridinin başındaki dolu dairede zil (`InboxBell`): yeni
  sipariş ya da çağrı gelince bir kez sallanır, sağ üstteki mürekkep rozetin rakamı kayan sayaçla döner (99'dan çoğu
  "99+"). Hareket kütüphanesi tembel parçada; hareket azaltmada sallanmaz.
- **Bildirim:** mürekkep zeminli kart (köşe 18 = ikon karosunun 10'u + 8 iç pay, eş merkezli; rare-ui toast'tan); dört
  tonda da (başarı, bilgi, uyarı, hata) durum rengi yalnız ikon karosunda: açık karo (yeşil, pembe kırmızı, sarı), üstünde mürekkep
  işaret (tik, çarpı, ünlem, i); bilgi renksiz. Kart yerine oturunca karo belirir, işaret çizilerek gelir (yalnız CSS,
  `.toast-tile`; hareket azaltmada hemen yerinde). Eylem ("Geri al") küçük yumuşak düğme; koyu temada yüzen yüzey. Telefonda alt sekme çubuğunun üstünde, ev çubuğu payıyla; alt eylem şeridi olan
  ekranda (`data-action-bar`: adisyonun Gönder / Ödeme şeridi) şeridin de üstünde. Tablet ve bilgisayarda üst ortada;
  `data-toast-ust` işaretli ekranda (Etiket bas) telefonda da, alttaki soru ve liste örtülmesin.
  "Geri al" gibi tek eylem taşıyabilir, eylem bir kez çalışır; hata ve uyarı hemen okunur ve daha uzun kalır.
  Kodlu hata 20 sn durur, dokununca sayaç durur; kod cümlenin sonunda soluk ve bölünmez, Kopyala metnin altında (telefonda
  cümle daralmasın). Aynı uyarı (kodsuz olsa da) üst üste dizilmez: yinelenince yerinde kalır, açık kopya kutusu kapanmaz. Ekranda en
  çok iki bildirim durur (telefonda ve kısa ekranda bir); fazlası altta "2 uyarı daha" hapıyla söylenir, sırası gelince
  görünür: süresi görünene dek işlemez. Aynı nedenle geri gelen birkaç masanın siparişi tek bildirimdir, masaları adıyla
  sayar. Müşteri ekranında ve çağrı ekranında bildirim çizilmez.
- **Para uyarısı** (`ParaUyarisiKutusu`, K-301 ve K-302): bildirim değil, kabuğun akışında duran açık kırmızı kutu (`role="alert"`,
  köşe 16, tehlike kenarı, beyaz dairede ikon); kendiliğinden gitmez. Eylemler sessiz (`secondary`): Adisyona git, Kopyala,
  Anladım. Kısa ekranda en çok 45dvh, kendi içinde kayar. Aynı kutu ödeme penceresinin başında.
  Sonucu belli olmayan ödeme (K-303, K-306) aynı renkte küçük kutuyla ödeme penceresinin altında, Öde'nin yanında yazar;
  Anladım'ı yoktur, sonuç belli olunca kalkar.
- **Yardım** (`/yardim`): arama en üstte; uyarının kodu ("K-301", "301") ya da kopyalanan metnin tamamı yazılınca kodun
  açıklaması çıkar. Altında bu cihazın Son uyarılar'ı: üç satır, gerisi "Tümünü göster" ile. Arama yazılırken liste gizlenir.
- **Hata sınırı** (`HataSiniri`): çizimi bozulan ekran boş kalmaz; kabuğun içinde `ErrorState`, kökte açılış ekranı. Müşterinin
  gördüğü ekranda neden ve kod yoktur, ekran bir dakikada bir kendiliğinden yenilenir.
- **Kapanış hatırlatması** (`src/components/ClosingReminder.tsx`, 25 Kasım 2026, sahibin isteği): geçici bildirim değil,
  duran kart ve **kabuğun akışında**: ekran sütununun dibinde, ana alanın altında; ekranın üstüne binmez, kart varken ana
  alan onun kadar kısalır (listenin son satırı, Kasa'nın "Gün sonu (Z)"si, adisyonun Toplam'ı ve Gönder / Öde'si hiç
  örtülmez). Tablet ve bilgisayarda **sağ alt köşe** (en çok 34 rem, tek satır), telefonda alt sekme çubuğunun hemen
  üstünde tam genişlik (yazı üstte, düğmeler altta). Beyaz kart (saç teli kenar, hafif gölge), solda sarı ikon karosu
  (çalar saat), başlık "Kapanışa N dk kaldı" ya da "Kapanış saati geçti", altında saat ve tek cümle; düğmeler sağda:
  "Sonra" (kenarsız) ve ana eylem "Gün sonu al" (Kasa'da gün sonu penceresini açar). Boyu html'de `--closing-card-h`:
  telefonda geçici bildirim kartın üstünde çıkar. Bar ekranında ve yönetimde çıkmaz. İlk göründüğünde cihazda bir kez
  tek sakin nota (`beep('tek')`, Araçlar › Sesli uyarılar'ın düzeyiyle; kapalıysa sessiz).
- **Sınıflar:** `cn()` (`src/lib/cn.ts`) çakışan Tailwind sınıflarını birleştirir, sonraki kazanır (`px-0`
  `px-3`'ü ezer). Yalnız aynı varyanttaki sınıflar birleşir: sayfanın `max-md:hidden` sınıfı kitin `max-sm:flex`
  sınıfını ezmez, ikisi de kalır ve derlenmiş CSS'te sonra gelen kazanır; kit bileşenini bir kırılımda gizlemek için ona
  sınıf vermeyin, `max-md:hidden` sınıflı bir kaba sarın. Geçiş yalnız değişen özelliklere, 150 ms; hareket azaltmada
  dekoratif hareket ve nabız durur.
- **Kaydedilmemiş değişiklik:** uzun ayar formu değişiklik varken altta yapışkan şerit (Vazgeç, Kaydet) gösterir;
  sekme kapanırken, uygulama içi geçişte ve geri tuşunda sorar (`src/lib/unsavedGuard.ts`).

### Terim açıklaması (2 Aralık 2026, TERİM-1)

Sahibin isteği: "Karma nedir? Bu tarz terimleri basitleştir ya da üstüne gelince açıklar şekilde yap." İki yol: (a) sözcük sade
Türkçeye çevrilir ("Karma" yerine "Geçiş dönemi", "Panele geç" yerine "Menüyü tamamen panelden al"); (b) sözcük kalacaksa
(Z raporu, kör sayım, devir, ÖKC, anahtar, derleme, sabitleme…) `<Terim ad="…">` (`src/components/ui/Terim.tsx`) kesik alt
çizgiyle yazar, üzerine gelince (bilgisayar), dokununca (telefon, tablet) ya da klavyeyle odaklanınca kısa açıklaması açılır.
Sözlük tek dosyada: `shared/terimler.ts` (terim → sade ad + bir iki cümle; Asil yönetim panelinin sözlüğüyle aynı sözcüğü
anlatan satırlar harfi harfine aynı, `PANELLE_AYNI`); Yardım sayfasının "Terimler" bölümü ve sık sorulan sorular aynı
sözcüklere uyar. Kurallar: terim gerçek bir `<button>`dır (Enter ve Boşluk aç/kapar, `aria-expanded`, açıkken `aria-describedby`
ile `role="tooltip"` balonuna bağlı: ekran okuyucu açıklamayı okur); Esc, dışarı dokunma, kaydırma ve boyutlandırma kapatır;
balon sayfaya (açık pencerenin içindeyse pencereye) çizilir, kartın kesmesine takılmaz, kenardan taşmaz ve iki temada aynı
belirteçle okunur. Dokunma alanı: cümle içindeki sözcük WCAG 2.5.8'in satır içi istisnasında, ama dokunmatikte görünmez halka
44 px'lik alan verir; tek başına duran terim `blok` ile 44 px yüksekliğinde gerçek hedef olur. Düğmenin, etiketin ve bağlantının
içine konmaz (onların adı sade yazılır). Terim bir ekranda tekrarlanırsa yalnız ilk geçişi işaretlenir. İç değerler (kip adları,
kayıt değerleri, uç adları) ve denetim kaydı iletileri değişmez; yalnız görünen metin.

### Bileşen turu (20 Kasım 2026, operatör: "bileşenleri ve elementleri tek tek daha estetik hale getir")

Panonun ölçüleriyle her parça tek tek elden geçti; davranış ve erişilebilirlik aynı (44 px, 3:1 kenar, AA metin).

- **Rozet:** köşe 8, 12 px yarı kalın, açık tonlu zemin ve aynı tonda çok ince iç kenar (panonun "+12,8%" rozeti).
- **Süzgeç sekmesi ve seçim çipi** (`StatusTabs`, `Chip`): köşe 10, beyaz ve çok hafif gölge; üstüne gelince sis tonunda zemin
  ve alanın kenarı; seçili mürekkep dolgu ve mürekkep yumuşak gölge. Kasanın `Tabs`'ı hap, seçili aynı dolgu ve gölge.
- **Boş durum ve hata:** boş durumda ikon kuyu tonunda yumuşak karede, mürekkep; hatada açık kırmızı dairede, çevresinde
  daha açık bir hâle; çizimli boş durum aynı. Pano yaprağında tek başına duran boş durum ve hata kartta (`FLOAT_CARD`).
- **Uyarı kutusu** (`Notice`): ikon beyaz dairede, renk ikonda; zemin durumun yumuşak tonu.
- **Tablo** (`DataTable`): başlık 12,5 px soluk, satır 56 px; seçili satır yumuşak turuncu ve solda 3 px turuncu çizgi;
  yapışkan eylem sütununun gölgesi mürekkep.
- **Açılır menü** (`ActionMenu`): köşe 14, her öğenin ikonu küçük yumuşak karede (tehlikelide açık kırmızı).
- **Hızlı işlem satırları** (`ActionRows`): sis tonunda kap, ince iç kenar, köşe 18.
- **Komut paleti:** köşe 18, kenarsız; büyüteç kuyu tonunda karede; seçili satır mürekkep dolgu ve beyaz yazı, ikon karede.
- **Araçlar çekmecesi:** uygulamanın yüzeyinde (açıkta beyaz, gecede koyu kart), vurgu ve odak turuncu; tema segmenti yarı
  saydam rayda.
- **Ödeme türleri** (`PaymentModal`): her tür kendi renginin açık tonunda karoda ikonuyla (nakit banknot, kart, yemek
  kartı çatal bıçak, havale banka, açık hesap defter); seçili tür mürekkep kenarlı (`.k-picked`), karo beyaz. Türler
  gruplu (operatör 20 Kas 2026: "seçenekleri kolay bulacak şekilde"): önce sık kullanılan **Nakit ve Kart** iri (56 px,
  iki sütun), sonra **Yemek kartı** ve **Diğer** (havale, açık hesap) sıkı düğmelerde (44 px); boş grup çizilmez.
- **Ödeme penceresinin yerleşimi** (`.lp-pay`; operatör: "küçült, geniş yap"): pencere geniş ekranda 70rem ve üç sütun:
  tutar ve sıkı tuş takımı (44 px tuş, altında Tamamı ve Yarısı) | ödeme türleri, verilen ve bahşiş | yazarkasa, alınan
  ödemeler ve ciro dışı kapanış. Tablette iki sütun (sağda türlerin altında ek işler), telefonda tek sütun ve türler
  tutarın hemen altında (tuş takımından önce). Tutarın üstünde tek satır "Alınacak tutar · Kalan ₺X". Tablet ve
  bilgisayarda kaydırmadan sığar; ödeme düğmesi pencerenin alt şeridinde.
- **Masa kartı:** boş masa açık gri ve kesikli kenarlı; üstüne gelince düz turuncu kenar, beyaz zemin ve yumuşak gölge.
- **Sipariş ve rezervasyon kartı:** pano kartı (köşe 18, zeminde yüzer), üstüne gelince kalkar. Kasa, Siparişler ve
  Rezervasyon pano yaprağında (`float`): kartlar zeminde yüzer, eylem çubuğu zeminin üstünde.

### İskelet, çerçeve ve yazı ölçeği (20 Kasım 2026, operatör: "belli bir iskelet, çerçevelerle ayrım, yazı tiplerini aynı yap")

- **İskelet:** tablette ve bilgisayarda ekran üç çerçeveli bloktan oluşur, aralarında hep 12 px: üstte beyaz **üst çubuk**
  (ince kenar, köşe 18), solda sade **marka rayı** (köşe 22), sağda içerik. Platform şeridi üst çubukla içerik arasında
  aynı aralıkla, köşe 18. İçerikte başlık satırı zeminin üstünde, altında çerçeveli beyaz yaprak ya da çerçeveli kartlar.
- **Çerçeve:** bölgeler gölgeyle değil ince çerçeveyle ayrılır: yaprak, kart, büyük sayı kartı, ikinci dizin, menü ve
  alt menü kartı, ürün ve masa kartı 1 px saç teli (`--admin-border`), gölge yalnız çok hafif derinlik
  (`--shadow-card`, `--shadow-control`). Kart içindeki bölümler satır ayracıyla.
- **Yazı ölçeği (Inter, tek aile):** ekran başlığı 28 (geniş ekranda 30) / 700; pencere ve çekmece başlığı 20 / 700;
  bölüm başlığı (yaprağın başı) 18 / 700; kart başlığı 16 / 600, alt satırı 13 / 400 soluk; etiket 13 / 500 soluk; gövde
  14; mikro 12; büyük sayı kartı 22 / 700; KPI ve karo rakamı 30 / 700; marka ciro kartı 40 / 700. 800 ağırlık yalnız
  müşteri ekranında.
- **Salon ve masalar (sade):** yaprağın başında bölümün adı (18 / 700) ve yanında üç sayaç (toplam masa, turuncu
  noktalı dolu, boş); plan görünümünde masalar sis tonunda **noktalı salon zemininde** (20 px aralık, köşe 18, ince
  çerçeve): boş masa beyaz kart, ince düz çerçeve (kesikli değil), adı mürekkepte, altında kişi sayısı; dolu masa derin
  turuncu degrade; açıklama satırında kutucuklar masa kartının küçük kopyası.

### Yerleşim ve ızgara (20 Kasım 2026, operatör: "componentleri bir yap, belli yerlerde sabit olsun; layoutları gridleri de belirle")

- **Aralık belirteçleri** (`src/index.css`, `:root`; bileşen sayı yazmaz, adı okur): kabuk `--shell-gap` 12 (ray, üst
  çubuk, bildirim şeridi ve sahne arası, ekran kenarı); sahne `--grid-gap` 16 (sütunlar, başlık satırı ile gövde, pano
  kartları ve bölümler arası); kart ızgarası `--tile-gap` 12 (ürün, masa, sipariş ve KPI kartları arası). Kart içinde
  boşluk 16-20, satırlar arası 8-12.
- **Sabit sütunlar:** marka rayı solda (tablette 84, bilgisayarda 100 px); alt menü kartı `--side-w` 240 **hep solda**
  (yönetimin bölümleri, adisyonun kategorileri); sağ dizin kartı `--aside-w` 312 **hep sağda** (masasız siparişler,
  bugünkü rezervasyonlar); adisyonun hesabı `--cart-w` 320-440 **hep sağda**. Orta sütun kalan yeri alır
  (`minmax(0, 1fr)`); sabit sütun hiçbir ekranda yer değiştirmez, darda gizlenir ya da şeride döner.
- **Dört sayfa kalıbı** (başkası yok):
  1. **Pano** (`Stage float`): başlık satırı, altında zeminde yüzen kartlar; patron panelinde `.lp-patron` (telefonda ve
     dik tablette tek sütun, 1024'ten iki, 1440'tan üç). Patron, raporlar, siparişler, kasa, rezervasyonlar.
  2. **Liste** (`Stage` yaprak ve `aside`): başlık satırı, altında çerçeveli beyaz yaprak, geniş ekranda (lg) sağda
     ikinci dizin kartı. Masalar.
  3. **Alt menülü** (`Stage headerInLeaf`): iki sütunlu ızgara, solda alt menü kartı, sağda içerik (başlık içeriğin
     başında). Yönetim; tablette alt menü içeriğin üstünde sekme şeridi.
  4. **İş ekranı** (adisyon): solda kategorilerin alt menü kartı (xl), ortada arama, kategori şeridi (xl altında) ve
     ürün karoları, sağda hesap yaprağı. Bar ekranı tam en (`side={false}`).
- **Kart ızgaraları:** karo ızgarası `.lp-tiles` (ürün ve masa; en dar sütun `--tile-min` 140, masada 150) ve kart
  ızgarası `.lp-cards` (sipariş kartı; en dar sütun `--card-min` 280); ikisinde de aralık `--tile-gap`, satır içeriği
  kadar, sütun sayısını genişlik belirler (kaç sığarsa). KPI şeridi aynı aralıkla kendi ızgarasında (telefonda 2,
  tablette 2-3, geniş ekranda hücre sayısı kadar; iskeleti de ayrı kartlar).
- **Sabit yerler:** ekranlar arası gezinme yalnız marka rayında (telefonda alt sekme çubuğu; ray 768 px yüksekliğe
  kadar kaydırmadan sığar); ekranın sekmeleri üst çubuğun ortasında (telefonda başlığın altında şerit); bölüm ve kategori
  menüsü solda alt menü kartında (darda içeriğin üstünde aynı sekmeler şeritte); ana eylem başlık satırının en sağında,
  adisyonda hesabın dibinde; ikinci dizin sağda; bildirim şeridi üst çubuğun altında.
- **Tek menü bileşeni:** üst çubuğun sekmeleri, telefonun sekme şeridi, yönetimin alt menüsü ve adisyonun kategorileri
  aynı `.lp-menu-item` satırıdır: tek renk ikon (16 px), ad, sağda soluk sayı; üstüne gelince çok açık gri, seçili mürekkep
  dolgu, beyaz yazı ve kalın. Alt alta dizilişte (`.lp-menu-col`) grup başlığı 12 px soluk ("Genel", "Kategoriler"),
  satır 38 px (dokunmatikte 44). Menüde renkli karo, renkli seçim ya da gölgeli hap çip kullanılmaz.

## 6. Telefon ve tablet (impeccable `adapt`)

- Kırılımlar: telefon `< 768`, tablet `768-1023`, bilgisayar `1024+`. Giriş türü genişlikten değil
  `pointer-coarse` / `pointer-fine` sorgusundan: dokunmatikte her hedef en az 44 px.
- Telefon: tek sütun, alt sekme çubuğu (beş yer: ekran azsa hepsi sekme, "Daha" yok; çoksa dört ekran ve "Daha";
  patron panelini görende Patron sekmesi Bar'ın yerinde; üst şeridi olmayan bar ve adisyon ekranında yer varsa son
  sekme kişinin menüsü; `phoneTabs`, `src/lib/nav.ts`), birincil eylem altta (adisyonda "Bara gönder" / "Öde" şeridi; ürünlerdeyken yapışkan sepet çubuğu), modal
  yerine alt sayfa, tablo yerine satır kartı, çentik için `safe-area`.
- Tablet: solda dar marka rayı (84 px, ekranlar ikon ve kısa adla), üst çubuğun ortasında ekranın sekmeleri; sahnede
  başlık satırı (sayılar ve eylemler sığmazsa alt satırda); adisyonda ürünler ve hesap yan yana (`min-width: 768px`),
  kategoriler ve yönetimin bölümleri aynı sekme şeridinde (alt menü kartının yatay hali).
- Yönetim › Masa planı'nda masa klavyeyle seçilir (Tab, Enter ya da boşluk), oklarla taşınır, Shift ve oklarla
  boyutlanır; kutunun boyu plandan geldiği için `data-tap-ok` taşır (44 px denetiminin dışında).
- Dokunmatikte alan yazısı en az 16 px (iOS odaklanınca yakınlaştırmasın). Kural katmansızdır ve alanın yazı boyu
  sınıfını ezer: daha büyük alan yazısı (ör. 36 px tutar) alanın kabına verilir, alan onu 1em ile alır.
- **Alçak ekran** (`min-width: 768px` ve `max-height: 544px`: yatay telefon, %150 ölçekli küçük Windows tableti):
  başlık satırı ve büyük sayılar ekranın yarısını tutmasın diye sahne kendi içinde kayar; aşağı kaydırınca başlık
  çekilir, yaprak sahnenin tam boyunu alır (`.lp-stage`, `index.css`).
- **Düğme her ekranda tam görünür:** uzun etiket `wrap` ile alt satıra iner (Button); sabit enli karoda kısalan ad
  `title` taşır; dar tuşta süs (ok halkası) çekilir, yazı kalır (tuş takımının Giriş'i 360 px'in altında).
- **Doğrulama:** `npm run build && npm run e2e`. Tarama her rolün her ekranını telefonda (390 ve 320 px), tablette
  (768 px dikey, 1024 px yatay), bilgisayarda (1280 px), dokunmatik kasa bilgisayarında (1366 × 768 ve Windows ölçeği
  %125 iken 1093 × 614), yatay telefonda (844 × 390) ve koyu temada açar (`e2e/lib.mjs` `SWEEP_VIEWPORTS`); konsol ve
  ağ hatası, yatay taşma, okunmayan yazı, kırpılan ya da ulaşılamayan düğme (kaydırılamayan kabın ya da ekranın
  dışında kalan) ve 44 px altı hedefi hata sayar; görüntüler `e2e/out/`. Emülasyon gerçek iPhone ve Android
  dokunuşunu, Safari'yi kanıtlamaz; ilk kurulumda gerçek cihazda bir tur atılmalı.
