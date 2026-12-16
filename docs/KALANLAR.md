# Kalan işler (devir notu)

Bitmiş işlerin anlatısı ve eski sürüm dökümleri `a8b4c5f` commit'indeki sürümde: `git show a8b4c5f:docs/KALANLAR.md`.
Komut ve yollardaki `<SABİT>` yer tutucusu `shared/eski-adlar.ts`'teki o sabitin değeriyle doldurulur (eski ad belgede
yazılmaz).

Bu dosya, işi başka bir oturumun (ya da başka bir Claude'un) kaldığı yerden sürdürmesi içindir. Önce `AGENTS.md`'yi
oku; kurallar orada. Bitirdiğin maddeyi buradan sil, yarım bıraktığını "Durum" satırıyla güncelle. Yalnız açık iş,
geçerli kural ve sahibin bekleyen kararı yazılır; bitmiş iş `CHANGELOG.md`'de ve git geçmişinde durur.

Son güncelleme: 15 Aralık 2026 (mağaza kasası #354 birleşti).

## 0. Şu anki durum (15 Aralık 2026)

- **Main ve kanal:** 0.58.0 (15 Aralık 2026, mağaza kasası #354; kanalın sürümü:
  `curl -s https://<ALAN_ADI>/guncelleme/surum.json`). Kafe kasasında davranış aynı (sabit testlerle bağlı); kafeler
  0.58.0'ı gün kapalıyken kendiliğinden kurar.
  İki şubenin kasası Merkez'de "Otomatik"; kanalın en yeni sürümünü gün kapalıyken (gün sonunda hemen) kendisi kurar.
  Tuzla ve Marina ayrı denetlenir (Uzaktan › Merkez'de her kasanın sürümü).
- **14 Aralık 2026'da yapılanlar (0.52.1 … 0.57.0, hepsi main'de):** Beko'lu kasada gün sonu hatırlatması Z fotoğrafını
  hemen alttaki karttan istiyor (0.52.1); ürün kartına uzun basınca Tükendi işaretle / Satışa aç (0.53.0); menüyü panele
  geçirme ve siteye geri alma patron PIN'i ister, sunucuda denetlenir (0.54.0); müşteri ekranına ad seçimi, "Kasa 2"
  ayrı ekrana yansır (0.55.0); arama boşken bu cihazda son eklenen 6 ürün (0.56.0); AsilPOS Uzaktan'da isteğe bağlı iki
  adımlı giriş (0.57.0); Pavo akış testleri kasanın arka plan sorgusuyla yarışmaz (CI arada bir düşmüyor). K7-kasa
  sahibin kararıyla kapandı; Marina'daki 16 yerel Kenya kopyası satışta kalır. **Canlıda bakılacak:** dokunmatik
  kasada uzun basışın kısa dokunuşu yutmadığı; ikinci kasada "Kasa 2" seçilince müşteri ekranlarının ayrıldığı;
  Uzaktan'da iki adım varsayılan kapalı, açan üye için `ASILPOS_CLOUD_SECRET` değişirse `_ONCEKI` değeri iki adımı açık
  her üye bir kez girene dek silinmez (yoksa giriş 503 `totp_unreadable`, sahip Erişim'den sıfırlar);
  `ASILPOS_UYE_IKI_ADIM_SIFIRLA` yalnız kurtarmada girilir, kullanılınca hemen silinir (dururken o üye parolayla girer).
  Bu turda "iz denetimi" her PR'da kırmızıydı: ortam PR açıklamasının sonuna kendi imza satırını ekliyor (kod ve commit
  temiz); birleştirmede "denetim" ve "windows" yeşili beklendi, her PR'a bunu söyleyen bir yorum yazıldı.
- **Açık PR'lar:** yok. #354 mağaza kasası 15 Aralık 2026'da squash ile birleşti (0.58.0, profil seviyesi 11); eski
  taslaklar #324 … #332 "#354 ile ana dala alındı" yorumuyla kapatıldı, dalları uzakta duruyor (aşağıda, Kenya bölümünde).
  Kafe tarafının işleri bu dosyanın §4'ünden, ayrı dal ve PR'larla.
- **Birleştirme:** ana oturum yapar; kasada squash ve `--match-head-commit`, yalnız "denetim", "windows" ve "iz denetimi"
  yeşilken. Birbirinin üstüne açılmış PR'larda önceki squash olunca sıradakinde sürüm satırları çakışır: dalın tarafı
  alınır ve ağacın incelenmiş başla aynı kaldığı `git diff --stat <eski baş> HEAD` ile doğrulanır. Squash başlığı
  içerdiği bütün işleri söylemeli.
- **Elle ikiz "Uygula" (0.33.1):** bekleyen İKİZ-OTO onayı varken (ve onay kuyrukta kasaya giderken) arayüzde kapalı,
  bulutta ve kasada reddedilir (onay silinmez); yalnız notsuz kesin satırları uygular ve yalnız bunu özetinde bildiren
  kasada (`ikiz.elleNotsuz`) açıktır. Kasa 0.33.1'i kurana dek "Uygula" kapalı kalır (bulut 409 `kasa_eski`); kuru
  çalıştırma, "Geri al" ve İKİZ-OTO aynen çalışır. Kasa kanalın en yeni sürümünü yalnız Merkez'de güncelleme
  "Otomatik" iken kendisi kurar (sürüm sabitlenmemişse ve kanalın sürümü kasanın menü kipini biliyorsa); "Ben
  gönderince"de sahip Merkez'den gönderince kurar.
- **Sıra:** (1) Marina'da dışarıda kalan ikiz satırları: 0.40.0'dan (`ikiz-secenek-icerik` PR'ı) sonra yalnız kategori
  değişen ve siteli kopyada yalnız fazladan seçenek olan satırlar "Bilgi" notuyla toplu uygulanır (Marina 0.40.0'ı
  kurduktan sonra kuru çalıştırma yeniden yapılır, dağılım okunur). Dikkat notlu satırda notun nedeni giderilir (paket
  platformu eşlemesi siteli kopyaya, sipariş fişinin yeri, "ücret değişir" ya da yerelde olup siteli kopyada olmayan
  seçenekler; 0.42.0'dan beri fişin yeri ve paket eşlemesi Uzaktan'da ikiz satırındaki "Fişin yerini eşitle" ve "Paket
  eşlemesini siteli kopyaya taşı" düğmeleriyle, yalnız sahip), sonra "Uygula"; elle eşlenen satırda yerel kopyanın adı
  siteli kopyanınkiyle aynı yapılır, satır kesinleşir, sonra "Uygula". Bu ürünleri Yönetim › Ürünler'de elle gizleyip
  açmayın: Büyük boyu kapalı tutmaz (siteli kopyanın L'si satışa çıkar). Sahibin kaldırdığı ve KASA-TEMİZ ürünleri toplu
  gizlenmez, tek tek gizlenir → (2) Kasa Asistanı (`docs/ASISTAN-SES.md`): Uzaktan'daki yazılı sohbet, sahibin gördüğü
  görüşme geçmişi (0.50.0) ve kasanın içindeki yazılı asistan (0.51.0; "1 latte kredi kartı" satışı açar ve ödemeyi alır)
  ana dalda; üçü aynı ElevenLabs ajanını kullanır. Gerçek ElevenLabs'e karşı denendiği kayıtlı değil (testler sahte
  bağlantıyla); kalanlar KEL-2b (bas-konuş) ve KEL-3'ün telaffuz sözlüğü. Kasa içi asistan için yeni değer girilmez:
  kurulum betiği 0.51.0 ile bir kez yeniden çalıştırılır (kasa araçları ve istem izni), sonra kasada Yönetim › Ayarlar ›
  Kasa asistanı açılır (varsayılan kapalı). Asistan AsilPOS Uzaktan'ın Vercel projesinde beş değer girilmeden kapalı ve
  zararsızdır (`ELEVENLABS_API_KEY`, `ELEVENLABS_POS_AGENT_ID`, `AGENT_TOOL_SECRET`, `AGENT_SESSION_SECRET`,
  `ELEVENLABS_WEBHOOK_SECRET`; ajan ElevenLabs'te önceden açılır, kurulum betiği önce `--kuru` ile okunur; adımlar aynı
  belgede "Kurulum betiği"). Öneri: bas-konuş, yazılı sohbet gerçek anahtarlarla bir kez denendikten sonra yazılsın →
  (3) §4'teki işler. Her iş ayrı dal ve ayrı PR; dal adı `claude/` ile başlamaz.
- **Canlıda bakılacak:** Marina'nın yerel ikiz listesi (6 Aralık'taki kuru çalıştırmada 101 satır; 0.34.1'den beri liste
  Uzaktan'a eksiksiz gelir ve "Gün kapalıyken kendiliğinden uygula" onayı verilebilir) ve onayın sonucu Uzaktan › Marina ›
  Kasa › Yerel ikizler'de okunur. Onay beklerken elle "Uygula"ya basılmaz. GEÇİŞ Marina'nın ölçütleri lafmaliyet
  `KALANLAR.md` §4 › Ön koşul bekleyenler'de.
- **Marina'daki 16 yerel Kenya kopyası satışta kalır (sahip, 14 Aralık 2026):** bilerek satılıyor; satıştan kaldırılmaz,
  ikiz temizliğinde de dokunulmaz.
- **Sahipte:** Kasa Asistanının beş ortam değeri ve kurulum betiğinin 0.51.0 ile yeniden çalıştırılması (yukarıda); merkez penceresi ve ürün kartı logosunun görsel denetimi
  (MERKEZ-SURUM, LOGO-KART); işletme logosu taslağının onayı (§4).
- **Eşik (sahip, 4 Aralık 2026; tek değer %95, lafmaliyet `KALANLAR.md` §2):** 5 saatlik ya da haftalık sayaç %95'te her şey main'e: yeşil ve incelenmiş PR'lar
  birleşir, yarım iş "ARA KAYIT (yarım)" commit'iyle PR'da kalır, şubelere güncelleme gider, bu bölüm güncellenir.
  Koordinasyon notları: `~/Downloads/lafmaliyet-ekler/DURUM.md` ("[kasa]" satırları).
- **Menü kipi ve sürüm:** menüsü panelden gelen (kip `karma` ya da `panel`) kasada eski sürüme inmeden önce "Menüyü yine
  siteden al". Kipi bilmeyen sürüme inmeyi MO-51a engeller (`AGENTS.md` › Menü kipi seviyesi), ama koruma kipin
  uygulanışını değiştiren PR'ların `MENU_KIP_SEVIYESI`'yi artırmasına dayanır ve 0.4.1'den önceki kurulum dosyasını
  kapsamaz; kural yine "önce kip `karma`, sonra sürüm".

## Kenya perakende (Madame Coco): ana dalda olanlar ve kalanlar (14 Aralık 2026)

Plan ve görev tanımları: `docs/09-KENYA-PERAKENDE.md` (§4 görevler, §5.1 panelde para birimi sırası, Durum tablosu);
sözleşme: `docs/03-ENTEGRASYON.md` §4i … §4l. Bu bölüm yalnız "ne ana dalda, ne kaldı" kaydıdır.

**Kasada ana dalda (hepsi squash ile birleşti; kafe kasasında davranış aynı, sabit testlerle bağlı):**

| PR | İş | Sürüm |
| --- | --- | --- |
| #309 | Plan ve şube profili sözleşmesi (KP-1) | belge |
| #310 | Kart başka POS'tan çekildi (KP-41) | 0.43.0 |
| #312 | Dil seçimi TR / EN ve çeviri sözlüğü (KP-7) | 0.44.0 |
| #311, #313 | Şube profili: oku, sakla, uygula; profil seviyesi (KP-4) | — |
| #314, #315 | Para biçimi ve elle yazılmış para metinleri şube profilinden (KP-5) | 0.45.0 |
| #316 | Gün yükünde para birimi ve mobil para, kasanın payı (K1 … K4) | — |
| #317 | Vergi oranı listeleri tek kaynaktan ve profilden (KP-6a) | 0.45.1 |
| #318 | Mağaza ve yurt dışı ön ayarı: kapıların tek tablosu, kurulum temizliği (KP-12; profil seviyesi 6) | 0.46.0 |
| #319 | Mağaza ürün alanları: stok kodu, grup kodu, nitelikler, satış birimi, liste fiyatı (KP-13; göç 0032, yalnız ekleme) | 0.48.0 |
| #354 | Mağaza kasası, eski #324 … #332 tek PR'da (dal `magaza-kasasi`): KP-13'ün ekran metinleri ve hataları sözlükte; stok defteri (KP-16a, göç 0033); vergi kodu (KP-6b, göç 0034); ödemede işlem kodu (KP-18, göç 0035); büyük katalog ve barkod ucu (KP-14); okuyucuyla satış ekranı (KP-15a); stok belgesi sözleşmesi ve panelden sayım ve mal kabul (KP-45, KP-16b); günler arası iade (KP-17a, göç 0036). Profil seviyesi 11; göçler yalnız ekleme | 0.58.0 |
| #364 | Panelin mağaza alanları kasaya: panelin perakende kaleminde (r<numara>) barkod, stok kodu, grup kodu, nitelikler, satış birimi, liste fiyatı ve vergi kodu iner; bozuk alan yalnız kendini düşürür; kod başka üründeyse çekim düşmez; alanları bilmeyen sürümden geçişte bir kez koşulsuz çekim; bu ürünlerde altı alan kasada salt okunur (KP-22a; göç yok, profil ve menü kipi seviyesi artmaz) | 0.64.0 |
| #366 | Giriş ve kilit ekranında, yetkili onayında okutulan barkod PIN denemesi sayılmaz (göç ve seviye yok) | 0.65.1 |
| #367 | Mağazada kasiyer yanlış okuttuğu satırı ilk 2 dakikada yetkilisiz siler ya da azaltır (sahibin 15 Aralık kararı; yalnız satır, satışın iptali yetkili; göç ve profil seviyesi yok; kafe sabit testle bağlı) | 0.66.0 |
| #… | AsilPOS Uzaktan'da tek şube seçiliyken o kasanın profili: para biçimi, vergi listesi ve kapılar seçili kasanın açılış verisinden (şube değişince yeniden, "Tümü"de profilsiz); patron paneli, raporlar, ürün listesi, şubeler yan yana ve yerel ürünün fiyat penceresi şubenin parasıyla; mağazada masa, bar ve kafe raporları yok (KP-11'in 2. dilimi; göç ve seviye yok, kasa güncellemesi gerekmez) | 0.67.0 |
| #… | Mağaza kasası panelin perakende kimliğini okur: sayımda panelden gelen ürün kimliğiyle bulunur, `sayilmayanlar` dolar, kimlikli ürün `disarida` sayılmaz; gün yükünde mağaza satırı `perakendeId` taşır; önceki gün iadelerinin belge listesi gövdenin bayt bütçesine sığar (KP-22b, panelin B-03'ünün kasa payı; göç yok, profil ve menü kipi seviyesi artmaz; kafe kasasında gün yükü ve sayım aynı) | 0.67.1 |
| #… | Mağaza kasasında kasada gizli ürün hiçbir yoldan yeni kaleme eklenmez ve satırının adedi artmaz (409 `gizli_urun`); bekleyen satışa ürün eklenmez, satırın adedi artmaz, ödeme alınmaz ve satış yazarkasaya gönderilmez (409 `bekleyen_satis`); kafede davranış ve yanıtlar aynı (göç yok, profil seviyesi artmaz) | 0.67.2 |
| #… | Ekranın varsayılan dili şube profilinden: cihazda seçim yoksa kasa şubenin dilinde açılır (giriş ekranı oturumsuz giriş yanıtının `dil` alanından, girişten sonra açılış verisinin profilinden; son bilinen şube dili cihazda ayrı anahtarda, sunucuya ulaşılamayan açılış da o dilde); cihaz seçimi üstün. Açılış ekranı, sunucuya bağlanılamadı ekranı, internet rozeti ve şeridi, güncelleme teklifi ve kabuğun şeritleri sözlükte (KP-32/1, KP-32/9; göç ve profil seviyesi yok; profilsiz kasada giriş yanıtı ve yerel depo aynı) | 0.68.0 |

Ayrıntılar belgelerde: stok `docs/kenya/magaza-stok-tasarim.md` ve `docs/03-ENTEGRASYON.md` §4k, §4l; iade
`docs/kenya/iade-tasarim.md`; büyük katalog ve satış ekranının ölçümü `docs/olcum/KP-14-buyuk-katalog.md`; hesap sözleşmesi
§5, §6 ve §9 (`docs/hesap-sozlesmesi.md`, panelin kopyasıyla aynı bayt). İşletirken bilinecekler:

- Kurulmuş Kenya kasasında ödeme türlerine veri göçü yok: yönetici Yönetim › Ödeme türleri'nde M-Pesa ve Card için
  "Zorunlu"yu seçer; yeni Kenya kurulumu ikisini zorunlu açar. Kod panele gitmez.
- Stok defteri stoğun açıldığı anda başlar: o an kapanmış satış sonradan iade ya da ödeme düzeltmesi görse de deftere
  yazılmaz; rafa dönen iade sayımla düzelir (panelden açılış sayımı).
- Önceki gün iadesi panelin `iadeler` bloğunu ister: panel ev ve yaşam perakende şubesinde `iade` özelliğini varsayılan
  açık gönderir, bloğu bilmeyen panel nakit iade kadar sahte kasa açığı gösterirdi. Bu yüzden bu kasa sürümü (0.58.0)
  panelin `iadeler` PR'ından sonra birleşir; o PR Asil yönetim panelinin ana dalında (#460). Profili mağaza olan kasa
  0.58.0'dan eskiye inmez (profil seviyesi 11).

**Panelde ana dalda:** şube tipi, profil yanıtları ve Yeni şube sihirbazı (KP-2, KP-3, KP-42 … KP-44; göç 0127), iş türüne
göre ekranlar (KP-10), para birimi sırasının P0 … P5 adımları, vergi kodu (#454), stok belgesi (#455 … #459, #461) ve
iadeler (#460). Açık: P6 (ekran dışı çıktılar). Yabancı para birimli şube panelde henüz AÇILAMAZ (kapı kod sabiti; P9'da
açılır), o şubenin günü henüz KABUL EDİLMEZ (P12).

**Kalanlar, sırayla (her biri ayrı dal ve PR):**

1. **KP-15b** satış ekranında aynı grubun öbür renk ve ebatları, müşteri ve KRA PIN'i (beklet ve geri çağır 0.62.0'da).
2. **KP-17b** değişim (iade belgesi + yeni satış) ve mağaza kredisi (iade yolu listesine `magaza_kredisi`, kendi defteri;
   `magazakredisi` özelliğinin kapısı).
3. **KP-19 fiş:** fişin dili şube profilinden (0.60.0; `fisDili`, yeni fiş metni `cevir(dil, …)` ile yazılır, `t()` ile
   değil); dili İngilizce mağazanın yeni kurulumunda fiş altı, neden listeleri ve boy adları İngilizce (0.61.0); satış
   fişi, müşteri ve işyeri nüshası, bütün fişlerin şube satırı ve KDV dökümünün başlığı İngilizce, iade fişinin tarihi
   profilin yereliyle (0.63.0; mağazada fiş no, ödemeyi alan kasiyer ve para üstü, masa, garson ve kişi sayısı yok).
   Kalan: gün sonu (X/Z), banka gün sonu, teslim ve deneme fişinin öteki yazılarının İngilizcesi; iade fişinin
   okutulabilir kodu (bugün fişte barkod ya da QR yok, iade fiş no ile aranır). Müşavir teyidi bekleyen metin: alt yazı
   "THIS IS NOT A TAX INVOICE" (işyeri nüshasında "MERCHANT COPY · NOT A TAX INVOICE"). Türkçe mağaza fişinin düzeni
   kafeninki gibi kaldı (tezgâh, garson, kişi; yeniden yazdırınca yazdırma anının tarihi); değişecekse
   `tests/fixtures/fis-dili-tr.golden.json` bilerek yenilenir.
   Panelde ayrı küçük PR: Yeni şube sihirbazının "Ülke ve dil" açıklaması ("Dil, kasanın ve fişin varsayılan dilidir;
   kasada cihaz cihaz değiştirilebilir") fiş için artık yanlış, fişin dili cihazda değişmez. Yazarken: cihazda seçim
   yoksa ekran şubenin dilinde açılır (0.68.0); son bilinen şube dili cihazda ayrı anahtarda (`asilpos.pref.subeDili`)
   saklanır, seçim sayılmaz.
4. **KP-32 ortak ekranların İngilizcesi:** ödeme penceresinin sonuç ekranı dışı, Zod'un kendi sınır iletileri ve
   `tam_birim` ("Liste fiyatı tam şilin olmalı"); Ürünler ekranının geri kalanı KP-33'te (çekmecenin kaynak adı,
   düğmeler, kayıt bildirimi, simgelerin erişilebilir adları, liste başlığı, süzgeçler, sayaç). Kabuk (KS04, 0.68.0):
   ekranın varsayılan dili şubenin dili; açılış, bağlantı, internet, güncelleme ve kabuğun şeritleri İngilizce. Bilerek
   kalan (Türkçe): `index.html`'de betik çalışmadan önce çizilen açılış yazısı ("AsilPOS açılıyor";
   `tests/acilis-ekrani.test.ts` işaretlemeyi ve tek satır içi betiği sabitler, React'teki açılış ve hata ekranı
   İngilizce); komut paleti, tükendi penceresi, gün kapanış hatırlatıcısı, lisans şeridi, site gelen kutusu, kasa
   asistanı, Yardım içeriği ve yönetimdeki "Denemeyi bitir" penceresi; müşteri ekranı ve çağrı ekranı (işletme adını
   aynı giriş sorgusundan alır, şube dilini kurmaz); güncelleyicinin kendi hata iletisi (İngilizce ekranda yerine genel
   metin çıkar); Uzaktan'ın dili (plana göre Türkçe; "Kafeye bağlanılıyor", "Kafenin son durumu alınıyor" ve "Çıkış") ve
   yönetim ekranları. İlk açılışta (şube dili henüz saklanmamışken) giriş ekranı yanıt gelene dek bir an Türkçe çizilir;
   saklanan şube dili bozuksa kayıt silinmez, Türkçe açılır.
5. **KP-25 demo ve e2e** (mağaza taraması var; demo verisi ve tam akış kalan).
6. **KP-11 Uzaktan'da kasa başına profil:** 1. dilim ana dalda (0.65.0): "Tümü"nün toplamı, toplamın günü, açılış
   verisinin şubesi, şubelerin ayar farkı ve asistanın `acik_adisyon` ile `sube_karsilastirma` araçları para birimine
   göre; başka para birimli şube kendi satırında, toplama girmez. 2. dilim (0.67.0): tek şube seçiliyken o kasanın
   profili kurulur (şube değişince yeniden, "Tümü"de profilsiz); patron paneli, raporlar, ürün listesi, şubeler yan yana
   ve yerel ürünün fiyat penceresi şubenin parasıyla yazar ve okur (Kenya kasasına yazılan "5,000" beş bin şilin),
   mağazada masa, bar ve kafe raporları görünmez. Bilerek: mağazanın ekleri (perakende satış, iade, stok) Uzaktan'da
   açılmaz, adisyon ve ürün ekranları salt okunur; profil seviyesi artmadı (değişiklik yalnız Uzaktan'ın istemcisinde).
   Kalan: (a) menü fiyat penceresi ve ürün formları seçili kasanın biçimiyle okur ama etiketlerinde ₺ yazar; fiyat
   kutusunun ilk değeri virgüllü ondalıkla yazılır (tam şilinde etkisiz, noktalı ondalıklı para biriminde yanlış
   okunur); şubeler yan yana ekranında para birimi seçili şubeninkinden başka olan sütun yazılmaz ("Başka para
   biriminde: şubeyi seçip değiştirin"; fiyat penceresi sütunun parasını alınca kilit kalkar); Kasa sekmesinin kafe
   kartları görünür. (b) Uzaktan'ın ürün komutu ve formları Türkiye'nin KDV listesini kullanır: Kenya kasasına %16'lı
   ürün eklenemez, ürün komutunda vergi kodu seçilmez. (c) Raporun vergi kodları ve asistanın tek şube araçları o
   kasanın tutarını Türk lirası simgesiyle yazar. (d) Anlık görüntü ürün listesini eskisi gibi taşır, canlı özette iade
   toplamı yok. (e) Ayar farkı aynı yabancı para birimli şubeleri kendi aralarında karşılaştırmaz. (f) Patron panelinin
   ödeme dökümünde mağaza için de "Yemek kartı" satırı çıkar (ekran `yemekKarti` kapısına bakmaz) ve "Adisyon" rapor
   sekmesi mağazada da açıktır (kapı tablosunda kapısı yok, Uzaktan kasanın tablosunu izler); ikisi kasada da aynı.
   (g) Uzaktan yönetim › Menü telefonda yana kayar (önceden beri, Tuzla ve Marina'da da): ürün satırının sağındaki
   fiyat, Düzenle, Görsel, Gizle ve Satışta tek sırada kalır; 320 px'te yaprak 159 px, 390 px'te 89 px kayar, Satışta
   anahtarına yana kaydırarak ulaşılır; Kenya mağazasında "KES 215" yüzünden 45 px daha fazla. Ayrı düzeltme PR'ı
   (üçüncü hane): satırın sağ grubu sarsın (telefonda satır 109 px'ten 161 px'e uzar, tablet ve bilgisayar aynı); aynı
   PR e2e taşma denetimine sayfa yaprağını (`section.lp-leaf`) katsın, bugün denetim yalnız `overflow-y-auto` sınıflı
   kaplara bakıyor.
7. **KP-55 kasadan okutma** (stok belgesinin `olaylar`'ı) ve **KP-24 stok özeti** (`ozet`), ikisinin kasa yarısı; gerçek
   katalogla (açıklama ve görsel) liste boyutu yeniden ölçülür. **KP-22**'nin kasa yarısı bitti: panelin mağaza alanları
   ve `taxCode` kasaya iner (KP-22a, 0.64.0); perakende kimliği kasada okunur (KP-22b, 0.67.1): sayım panelden gelen
   ürünü kimliğiyle bulur, `sayilmayanlar` dolar, kimlikli ürün `disarida` sayılmaz; gün yükünde mağaza satırı
   `lines[].perakendeId` taşır; önceki gün iadelerinin belge listesi (`iadeler.docs`) gövdenin bayt bütçesine sığar,
   sayı, toplamlar ve KDV tam kalır (panelin B-03'ünün kasa payı). Açık kalan panel payı (KP-20b): panel satırı kataloğa
   bağlar; o güne dek alanı satır şemasıyla atar. Bilerek: profil seviyesi artmadı (eski derlemeye inen kasa barkod ve
   stok koduyla eşler, alanı göndermez; veri bozulmaz); kimlik yalnız `lines[]`'te gider (ikram ve iptal taşımaz); aynı
   adla birleşen satır (panelden gelen ürünle kasada açılan aynı adlı ürün) kimliksiz gider, satır bölünmez; barkod gün
   yükünde gitmez; bütçe gövdenin tamamı için (224 KB): aşırı iadeli günde kasada açılan ürünler listesi kalan yere göre
   kısalabilir ya da hiç gitmeyebilir (panel önceki listeyi korur); panelin tam sayısını aşan numara (2147483647 üstü)
   kimliksiz sayılır.
8. **Panel:** P6 → P7 (ad eşlemesinin şube ayrımı) → P8 → P9 (açılış kapısına KES) → P10 … P12; KP-51 (fatura bağlantısı
   kartı) ve KP-47 (barkod okuyucu bileşeni) araya alınabilir; perakende kataloğu KP-20'den başlar.
9. **eTIMS (KRA) ertelendi:** ilk açılışta yok; eğitim kipinin tek okuma noktası `server/lib/settings.ts` `trainingMode`.

**Bilinen küçük açıklar (mağaza kasası; kafede yok):**

- Stok defterinin başı sipariş kayıt sırasını da tutar (kasa 0.66.1): defterden sonra açılan satış, kasanın saati geri
  alınsa da stoktan düşer. Kalan dar açık: defter açılmadan önce kasanın saati ileriyken kapanmış satış, açılışı defterin
  başından sonra göründüğü için içeride sayılır; ödeme düzeltmesi ya da yeniden açılıp kapanma o malı ikinci kez düşer,
  fark sayımla düzelir (iadesi ve iptali hareket yazmaz). Sıra kaydı olan defterde yalnız sıraya bakmak bu açığı kapatır,
  ama sırayı yeniden veren her silme yolunun (bugün deneme günlerinin silinmesi ve "Denemeyi bitir") sırayı daraltmasını
  şart koşar.
- Satırın adet ucu (`POST /orders/:id/items/:itemId/adet`) yineleme anahtarı taşımaz: sunucu yazar ama yanıt kaybolursa
  kasiyer yeniden okutur ve satır bir fazla olur (ekran yenilenince görünür, ödemeden önce fark edilmeli). Öneri: istemci
  parti kimliği ya da beklenen adet.
- Okuyucu eşikleri (satış ekranında ortalama 35 ms; PIN istenen yerde en az 8 karakter, karakterler arası 50 ms;
  `keyCode 229` okutma sayılmaz) yalnız yapay tuş olaylarıyla denendi; mağazanın gerçek okuyucularıyla açılıştan önce
  denenmeli. PIN istenen yerde 4-7 karakterlik kod ve tuşları 50 ms'den aralıklı yazan okuyucu PIN'den ayrılmaz.
  Düzenlenebilir satış ekranının üstünde açılan yetkili onayında (satır silme, adet azaltma, indirim) tuşu önce satış
  ekranının dinleyicisi görür ve onun kuralı geçerlidir: çok hızlı yazılan PIN ve Enter okutma sayılabilir (onaya gitmez,
  pencere açık kalır), tuşları 35-50 ms aralıklı yazan okuyucunun kodu ise ilk altı hanesiyle onay PIN'i olarak gider;
  ikisi taban sürümde de böyle. Öneri: PIN penceresi açıkken onun dinleyicisi tuşu önce görsün (satış ekranının
  dinleyicisine dokunur).
- Satış ekranı: kesirli adet yok (metre, kilo tam adetle; plan §9), müşteri ekranı eşleştirmesi satış ekranında yok,
  "adisyon" sözü satış ekranı dışında 18 yerde, ilk açılışta ürün listesi yine iner; adet azaltmanın kayda geçen nedeni
  ("Adet azaltıldı") cihazın dilinden gelir, şubenin dilinden değil (silme nedenleri şubenin ayarlarından).
- Bekleyen satış: sunucu bekleyen satışa ürün eklemeyi, satırın adedini artırmayı ve ödemeyi 409 `bekleyen_satis` ile
  reddeder, satış yazarkasaya da gönderilmez (0.67.2); cihazdan gelen sonuç bilerek reddedilmez (cihazda çekilmiş para
  kayıtsız kalmasın). Bilerek bırakılan: bekleyen satışta satır silme ve iptal, indirim, ikram ve ödenmez, not, taşıma
  ve birleştirme sunucuda hâlâ serbest (plan yalnız eklemeyi, adedi ve ödemeyi istiyordu; ekran bunları zaten salt
  okunur tutuyor); toplu kapatmada "ödenmez" ve "iptal" bekleyen satışı kapatabilir (gün sonu tıkanmasın diye). Başka
  kasada geri çağrılan satışı izleyen ekranın salt okunurluğu da yalnız o sekmenin belleğinde: sayfa yenilenince satış
  olağan açık satış görünür ve düzenlenebilir (iki kasanın aynı açık satışa yazması bugün de serbest). Yanıtı kaybolan
  geri çağırmanın satırı da sekme belleğinde; yenilenirse satış Siparişler'de açık satış olarak bulunur. Gün sonunda
  geri çağrılmamış satış toplu kapatmada bugünkü kuralla iptal olur ve Z'nin iptaline girer.
- Büyük katalog: maliyet gören patron ve müdürün listesi tarayıcı önbelleğine yazılmaz; uçlar açılış verisi gibi yalnız
  oturumla korunur (gerekçe ölçüm belgesinde); sunucu araması istemcideki TR ↔ EN sözlüğünü ve yazım hatası toleransını
  kullanmaz.
- İşlem kodu: açık hesap tahsilatının iptal yolu yok; tahsilata yanlış yazılan M-Pesa kodu serbest kalmaz.
- Stok belgesi: kesirli birimli ürün (metre, kg) sayımda uygulanmaz.
- Kafeden mağazaya sonradan dönen kasada barkodların çevriminde çıkan yinelenme kendiliğinden düzelmez (okutma 409 verir);
  gün sonunun "Kopyala" metni ve gün gövdesi mağazada da Yemek kartı ve Online satırlarını taşır; bozuk nitelik metni
  çekmecede boş görünür.
- Uzakta bayat dallar: mağaza kasası (#354) birleşti, eski zincirin dokuz dalı uzakta duruyor (`urun-alanlari-dil`,
  `stok-defteri`, `vergi-kodu`, `stok-belgesi`, `islem-kodu`, `buyuk-katalog`, `perakende-satis`, `kasa-stok-belgesi`,
  `gunler-arasi-iade`) ve yerel `magaza-kasasi` dalı; silmek sahibin onayıyla.
- AsilPOS Uzaktan'ın boy uyarısındaki satır adı (`src/pages/kontrol/yardimci.ts` `boyUyarisi`) ülkesiz, Türkçe kuralla
  hesaplanıyor; Kenya kasasında uyarı metni "PİLLOW" gösterir. Kasa başına profil KP-11 ile gelince ülke geçirilecek.

**Sahibin kararını bekleyenler** (`docs/09-KENYA-PERAKENDE.md` §9, soru 12 … 17): eTIMS mi yalnız muhasebe mi; Kenya
şubesini kim yönetecek; hangi muhasebe yazılımı; sayım cihazı; kasiyer stok adedini görür mü; Kenya'da fatura bağlantısı.
Öneri olarak bekleyen kural cümleleri (dosyaya dokunulmadı): kural 6'ya "şube profilinin oranları uygulanan listeden beri
değiştiyse sıradaki olağan menü çekimi koşulsuzdur; yeni tetik yok"; kural 11'e "yeni ekran `shared/profil-ekranlari.ts`'e
de sınıfıyla girer"; profil seviyesi maddesinin örneklerine 5 ve 6.

## 1. Canlıda ve kafede bakılacaklar

Kod hazır ve denendi; aşağıdakiler yalnız gerçek cihaz, gerçek internet ya da canlı veriyle görülür.

### Tuzla ve Marina'da (bugünkü kasalar)

- **ModPOS ürünleri ay ay:** Tuzla kasası ModPOS dönemini yeniden çeker (panelin işareti ya da ertesi iş günü; beklemeden
  `POST /api/sync/lafmaliyet/modpos/pull`, `senkron.yonet`); durum yanıtında `productMonths` 5; Uzaktan › Raporlar ›
  Ürünler Tuzla için Ekim listesini, Kasım (1–28) listesini ve AsilPOS satırlarını ayrı gösterir (Aralık'ta "Geçen ay"
  Kasım'dır: ilk 28 gün ModPOS, son iki gün AsilPOS).
  Uzaktan'ın görmesi için kasanın geçmiş günlerini yeniden itmesi gerekir (kayıt anı değişince kendiliğinden, bir kez).
- **Tuzla'nın geçmiş cirosu (ModPOS):** sahip geçiş gününü 29 Kasım akşamı ladmin'de girdi; kasa iş günü başına bir kez,
  panelin ModPOS işareti (`modpos.isaret`) değişince ve başarısız denemeden 30 dakika sonra çeker (`docs/03-ENTEGRASYON.md`
  §4.5). İşaret panelin bağlantı yanıtına eklenince (panel PR'ı ayrı) Tuzla açıkken panelde içe aktarma yapılınca kasa en
  geç ~11 dakikada çeker; Entegrasyon satırında sonraki deneme saati. Hâlâ boşsa: ladmin Yönetim konsolunda Tuzla'nın kasa
  programı AsilPOS mu (ModPOS ise uç `days: []` döner), ladmin'de o günlerin kasa raporu ya da föyü var mı (ladmin ›
  Ayarlar › ModPOS geçmişi içe aktarma).
- **Satışsız geçiş günü (UZ1):** Uzaktan'da ve kasanın Raporlar'ında 28 Kasım ModPOS günüyle, yaklaşık 22.740 TL satışla
  görünmeli; Kasım toplamı o günü içermeli; 29 Kasım (ilk satışlı AsilPOS günü) AsilPOS'un cirosu kalmalı; "Bugün"
  döneminde geçmiş ipucu ya da "Aralığı aç" düğmesi olmamalı. Z numarası, kasa sayımı ve panele giden gün sonu değişmez.
- **ModPOS izi (MK4-a):** Tuzla Uzaktan › Raporlar'da 28 Kasım ve öncesi sade görünmeli ("ModPOS" yazısı yok), Entegrasyon'da
  ModPOS bölümü yok, Denetim kaydında eski "ModPOS dönemi çekildi" satırı sade metinle.
- **Sitenin şube listesi:** sitenin `SITE_BRANCHES`'inde kasanın şubesi yoksa kasa herkese açık menüyü şubesiz okur ve
  günlüğe "site herkese açık menüde şubeyi tanımadı" yazar.
- **Menü tetikleri (K3):** tetik A ve B gerçek kasada ve canlı bulutta denenmedi (§4, menü maddesi).
- **Gün sonu (KT1):** ilk teslimli kapanışta teslim fişi fiş yazıcısından çıkıyor mu, imza yeri yeterli mi; Tuzla'da
  Beko Z hatırlatması görünüyor mu. Sayımsız kapanan günden sonra kasiyer sayımı girince ertesi açılışta beklenen tutar
  geliyor mu (KT1-PR2).
- **Kapanış saati ve açılış nakdi (KASA-24S):** dokunmatik kasada listeden 01:00 seçimi; günü açan kasiyerin açılış nakdi
  düzeltmesi ve devirden sonra PIN istenmesi.
- **Yemek kartı telefondan (YK1):** iki şubede ilk telefon yemek kartı satışında onay penceresi çıkıyor mu, Vazgeç'te
  adisyon açık kalıyor mu, Evet'te ödeme yazılıyor mu (`docs/04-YAZARKASA.md` §10.1). Akış tarayıcıda uçtan uca
  deneniyor (e2e, 13 Aralık: onay penceresi, Vazgeç ve Evet); sahada ilk satış yine bakılmalı.
- **Yazarkasa fişinin fotoğrafı (GF1):** panel #251 canlıya çıkınca kasada gerçek bir Pavo fişi ve bir Beko Z raporu
  fotoğrafıyla bir kez denenmeli (WhatsApp Web'den indirilmiş dosya, sürükle-bırak); o zamana dek kart "panel henüz güncel
  değil" der.
- **Kalın fişler:** gerçek kâğıtta bir kez bakılmalı: ağ yazıcısında ve USB yazıcıda birer deneme fişi ve dolu bir
  adisyon; banka gün sonu kâğıdı Asil yönetim panelinin kâğıt okuyucusuna bir kez okutulmalı.
- **Uyarı sesleri yalnız bilgisayarın hoparlöründen:** öğe açılıp müşteri ekranı ve kulaklık takılıyken zilin
  bilgisayarın hoparlöründen geldiği, kartta "Uygulandı"; hoparlörü yoksa nedenin okunur olduğu. Gerçek kasa
  bilgisayarında denenmedi.
- **Açılış ekranı:** Windows'un açılış penceresi (yeşil degrade, `kasa-yazici.ps1`) ile uygulamanın açılış ekranı arasındaki
  geçiş gerçek kasada bir kez görülmeli.
- **Kasa açılışı (K5):** gerçek Windows kasasında ve canlı panelle uçtan uca denenmedi. Zincir sahte panelle e2e'de
  deneniyor (`e2e/acilis.mjs`, 12 Aralık: giriş, iki adımlı kod, şube, bağlantıların yazılması ve yeniden başlama, ilk
  personel, internet yokken sonraya bırakma ve sonradan bağlama); sahada kalan gerçek bekçi ve canlı panelin kendisi.
  Kurulum dosyasının menü kipi reddi (MO-51a) Windows CI'da deneniyor (13 Aralık: "bilinmeyen menü kipi" ve "başka
  kurulum sürüyor" çıkışları); gerçek kasa bilgisayarında denenmedi.
- **Basılı gün sonu rehberi** (`~/Downloads/Gun-Sonu-Rehberi.html`): adımları kasadaki `DAY_CLOSE_STEPS`
  (`src/pages/cash/DayCloseGuide.tsx`) izlemeli (depoda üreticisi yok). Dosya 4 Aralık'ta panelin E5 işiyle yenilendi;
  kasanın son adımlarıyla (açık adisyonlar, giderler, üç adımlı gün sonu, yemek kartı toplamı) aynı mı denetlenmedi.
- **Vercel ve Upstash kullanımı:** ekip Vercel'in Pro planında (5 Aralık 2026'da faturalama kaydından okundu); kafeler
  bağlandıktan bir ay sonra Vercel › Usage ve Upstash › Usage bir kez bakılır. Komutların kalemleri
  `docs/07-UZAKTAN-ERISIM.md` §4 "Upstash bütçesi"nde; Uzaktan yönetimi açık kasa bunun üstüne hızlı komut sorusuyla günde
  ~1.440 komut ekler (`docs/UZAKTAN-YONETIM.md` "Bütçe"), Merkez nabzı ve rapor itmesi de ayrıca.
- **Gün sonu e-postası:** ladmin'in e-postası gün sonundan en geç ~3 dakika sonra (Pavo'nun banka gün sonu bitince) tek
  e-posta olarak gelmeli; Pavo atlanırsa hemen. Gelmezse Yönetim › Entegrasyon'da Asil yönetim paneli satırına ve
  ladmin › Ayarlar › AsilPOS kartına bakılır. Gün sonu e-postasını yalnız ladmin › Kasa › Rapor alıcıları alır.
- **Kapanış saati hatırlatması:** varsayılan kapalı; Yönetim › Ayarlar ve yedek › Gün sonu ve Z › "Kapanış saati
  hatırlatması" açılıp saat girilir. Saat girilince patronun telefonuna da bildirim gider (Yönetim › Ağ ve uzaktan
  erişim › Telefon bildirimleri › "Kapanış saati yaklaşınca", varsayılan açık).
- **Uzaktan'ın iPhone simgesi (sahip):** iPhone ana ekrandaki simgeyi ve adı eklendiği an saklar; eski L'Af simgesi
  kısayol silinip Safari'den yeniden eklenince değişir (yeniden eklenen uygulamada giriş ve Merkez › Telefon
  bildirimleri › "Bu telefonda aç" yeniden yapılır). Android'de Chrome manifest'i kendisi yeniler.

### Yeni kurulumda (yeni kafe ya da yeniden kurulan kasa)

- **Paket servis anahtarları panelden (Trendyol Go Yemek).** Trendyol Go kafede Canlı çalışıyor (10 Aralık 2026'daki
  açılış olayı ve 0.47.0 … 0.47.1, `docs/PAKET-PLATFORMLARI.md`); aşağıdaki altı maddeden hangilerinin canlıda görüldüğü
  kayıtlı değil, bir kez üstünden geçilmeli. Ayrıca bakılacak: gün açılınca restoran Trendyol Go'da kendiliğinden
  açılıyor mu ve sonucu Trendyol Go kartında yazıyor mu (0.47.0); yeni sipariş kasaya ~10 saniyede düşüyor mu (0.47.1).
  Panelde Tuzla › Şube ayarları › Paket servis bağlantıları'na Trendyol satıcı no, API anahtarı ve gizli anahtar
  girilir; kasada Yönetim › Bağlantı bilgileri › Trendyol Go kartında "Panelden şimdi al"a basılır (ya da 10 dakika
  beklenir). Bakılacaklar: (1) kart "Kaynak: Asil yönetim paneli" ve "Bağlantı sınandı, platform açık" diyor mu; (2)
  Paket platformları'nda Trendyol Go Canlı ve rozet "Bağlı" oldu mu (ilk yoklama 20 saniyede); (3) panelde şubenin kartı
  en geç 10 dakika sonra "Kasa aldı · bağlantı kuruldu, platform açık" diyor mu; (4) Trendyol satıcı panelinden bir test
  siparişi kasaya düşüyor, zil çalıyor mu; (5) bilerek yanlış gizli anahtar girilince kasa "Trendyol Go bu bilgileri
  kabul etmedi" diyor ve platform kapalı kalıyor mu (401 ve 403 dışındaki kod "beklenmeyen yanıt" diye görünür); (6)
  platform kasada kapatılınca 10 dakika sonra kendiliğinden açılmıyor mu. Yemeksepeti'nde sınama yalnız kullanıcı adı ve
  parolayı doğrular: restoranın POS kimliği ve aktarıcı ilk gerçek siparişte görülür. **Dikkat:** panel eski sürüme
  döndürülürse yanıtta `platform` bölümü olmaz; kasalar bunu "silindi" sayar, panelden gelen değerleri bırakır ve başka
  değeri olmayan Canlı platformu kapatır (panel yeniden ileri alınınca kendiliğinden açılır).
- **İlk kurulum:** AsilPOS-Kurulum.exe (ya da sitede İndir) ile kurulum; Yönetim › Bağlantı bilgileri › "Hazır
  satırları yapıştır"a bağlantı satırları (aşağıda; "deneme bittikten sonra" notlu satırlar o an atlanır). Genel
  bakış'taki Kurulum kartı adımları sırayla gösterir. Kaydedince bekçinin sunucuyu birkaç saniyede yeniden başlattığı ve
  ekranın "yeni bilgilerle açıldı" dediği görülmeli.
- **%20 KDV kısmı (Token):** Yönetim › Yazarkasa POS › "KDV oranı → cihazdaki kısım" kartında "Cihazın bildirdiği
  kısımlar" listesine bakın (cihaz bağlıyken; boşsa "Cihazdan yeniden oku"). %20'li kısım yoksa ya da %18 görünüyorsa
  Token yetkili servisine %20 KDV'li kısım tanımlatın; sonra "Cihazdan yeniden oku" (ya da ilk %20'li satış) kendiliğinden
  eşler, kartta %20 "Eşli" ve denetim kaydında "%20 KDV → kısım N, cihazın kısımlarından eşlendi" görünmeli. Küçük bir
  %20'li satışta cihaz fişinde KDV %20 yazmalı. Listede %20 varken eşlenmiyorsa ("oran okunamadı: …") o değeri bildirin.
- **Pavo:** Yönetim › Yazarkasa POS › Pavo › "Cihazı ağda ara" (ya da IP), seri no, Kaydet, Eşleştir; küçük bir
  deneme satışı ve "Cihazın son yanıtları". Ağda aramanın gerçek N86'yı bulduğu ilk kurulumda görülür.
- **Fiş yazıcısı:** yazıcı USB ile takılı ve sürücüsü kurulu; kasa ekranını kapatıp açınca Ayarlar ve yedek › Fiş
  yazıcısı'nda listelenmeli ve "Fiş buradan" yazmalı; "Deneme fişi yazdır" kâğıt çıkarmalı. Yazarkasa POS › "Kurulumu
  yap"ın son adımı "Fiş yazıcısı" yazıcıyı adıyla göstermeli. Kasa açıkken kurulan yeni yazıcı yarım dakika içinde
  listede görünmeli, "Son bildirim" yenilenmeli, kasa programının günlüğünde `yazicilar degisti: yeniden bildiriliyor`
  olmalı (bekçi sürümü 9). Zaten kurulu yazıcıyı çıkarıp takmak listeyi değiştirmez (beklenen). Standart kullanıcı
  hesabında yazıcı kaydı okunamazsa günlükte bir kez `yazici listesi okunamadi` yazar, liste kasa açılırken yenilenir.
- **Şimdi güncelle:** Ayarlar ve yedek › Sürüm ve güncelleme › "Şimdi güncelle"; gün kapalıyken bir dakika içinde
  kurulup "Yeni sürüm kuruldu · Yenile" demeli.
- **Sorusuz kurulum dosyası:** pencereli kurulumda Windows'un izin sorusundan sonra soru çıkmamalı; bitince kasa ekranı
  açılıp kurulum penceresi kapanmalı (CI yalnız sessiz kipi dener). Kurulum dosyası iki kez art arda açılırsa ikincisi
  "başka bir AsilPOS kurulumu sürüyor" demeli.
- **Siteden kurulum çalışan kasada:** `AsilPOS-Kur.cmd` sonda "kuruldu ve çalışıyor" yazıp pencere 10 sn'de
  kendiliğinden kapanmalı. Türkçe Windows'ta görev sorgusunun neden yanıldığı (konsolun UTF-8'i mi) yalnız orada görülür:
  komut isteminde `chcp 65001`, sonra `schtasks /Query /TN "<SUNUCU_GOREVI>"` ve `echo %errorlevel%` (0 değilse tahmin
  doğru; kurucu artık bu sonuca dayanmıyor).
- **Denemeyi bitir:** gün sonu, sonra Yönetim › Ayarlar ve yedek › Denemeyi bitir; yedeğin
  `C:\ProgramData\<KURULUM_KLASORU>\backups`'a yazıldığı ve kapanan hesapların Personel'den yeni PIN'le açıldığı
  görülür. Silinen deneme günleri AsilPOS Uzaktan › Raporlar'dan da birkaç dakikada kalkmalı.
- **İnternet:** kafede interneti kesip bir gün sonu; üst çubukta "İnternet yok · 1 kayıt bekliyor", internet gelince
  "Bekleyenler gönderildi" ve panelde gün bir kez.
- **Uzaktan raporlar:** kafe bağlanınca tarama yaklaşık bir saatte 400 günü iter; Raporlar › Ciro "Geçen ay"
  kafedekiyle aynı olmalı.
- **Telefon bildirimi:** Uzaktan › Merkez › Telefon bildirimleri › "Bu telefonda aç" (iPhone'da önce Ana Ekrana
  Ekle); Yönetim › Ağ › "Deneme bildirimi gönder".
- **Bulut yedeği:** ilk gün sonundan sonra Ayarlar ve yedek › Bulut yedeği'nde "Son yedek" dolmalı.
- **Kasa bilgisayarı modu:** var olan kurulumda (Marina) kendiliğinden kapalı; sahip isterse Yönetim › Ayarlar ve yedek ›
  Kasa bilgisayarı modu'ndan açar. Açılınca: duvar kâğıdı ve kilit ekranı gerçek ekranda nasıl görünüyor (Windows Home'da
  kilit ekranı "Uygulanamadı" der), kartta öğeler bir dakika içinde "Uygulandı", ağ kartı ayarı yeniden başlatmadan sonra
  Aygıt Yöneticisi'nde işaretsiz, "Eski hâline döndür" eski duvar kâğıdını geri getiriyor. Mod öncesi kurulum dosyasıyla
  kurulan kasanın kaldırıcısı (`Kaldir.exe`) modu bilmez: kaldırmadan önce "Eski hâline döndür".

### Bağlantı satırları ve anahtarlar

Kafedeki bağlantı satırları (Yönetim › Bağlantı bilgileri'ne yapıştırılır):

```
LAFMALIYET_URL=https://ladmin.laffogato.net
LAFMALIYET_SYNC_SECRET=...
ASILPOS_CLOUD_URL=https://<ALAN_ADI>
ASILPOS_CLOUD_SECRET=...
LAFFOGATO_URL=https://laffogato.net        (deneme bittikten sonra)
LAFFOGATO_SYNC_SECRET=...                  (deneme bittikten sonra)
PAVO_URL=https://<cihazın IP adresi>:4567
PAVO_SERIAL=<cihazın seri numarası>
```

- Anahtarlar 21 Kasım 2026'da yenilendi ve sahibe dosya olarak verildi; Mac'te bundan önce inmiş kasa ayarları dosyası
  **geçersiz**. Dosya kaybolursa anahtarlar yeniden üretilir (`scripts/vercel/baglanti-kur.sh --yenile` ya da Vercel'de
  elle) ve kasaya yeniden yapıştırılır; Vercel'deki değerler "sensitive", geri okunamaz. Kasa bağlanınca doğrulama: Yönetim
  › Genel bakış › Sistem sağlığı ve Site ve Asil paneli sayfasındaki durum satırları.
- Çalışan kafede anahtar `--yenile` ile değil, iki değerli sırayla değiştirilir (27 Kasım 2026 olayı;
  `docs/07-UZAKTAN-ERISIM.md` §7): yeni değer Uzaktan'da ve panelde şimdiki, eski değer `_ONCEKI` adıyla; kasalar gece
  geçer, birkaç gün sonra `_ONCEKI` silinir.

## 2. Sahibin kararını bekleyenler (sormadan yapılmaz)

- **Personel mesaisi:** 4 Kasım 2026'da sahibin kararıyla kaldırıldı (`docs/02-PLAN.md` "Mesai kaldırıldı"). Yeniden
  istenirse eski tasarım ve tablo (`time_entries`) duruyor; yalnız vardiya kasa sayımı kullanılıyor.
- **Kod imzası:** sertifika alınırsa izlenecek yol `docs/05-KASA-BILGISAYARI.md` §2 "Kod imzası"; alınmazsa
  "Yine de çalıştır" anlatımı kalır.
- **Kasa hareketi ladmin'e anında mı (25 Kasım 2026):** harcama ve teslim bugün gün sonu paketiyle (Z'den sonra)
  ladmin'e gider. Sahip "girildiği an gitsin" derse sözleşme değişir: lafmaliyet'te açık günün hareketleri için ayrı
  imzalı uç ve AsilPOS'ta senkron bütçesine (AGENTS.md kural 6) uyan itme gerekir. Sorulmadan yapılmaz.
- **Şube anahtarı kullanılsın mı (27 Kasım 2026):** kod hazır, varsayılan kapalı. İki şube de AsilPOS'ta; her şubeye ayrı
  anahtar verilmesi önerilir (paket platformları şubeye göre açılınca özellikle). Adımlar `docs/07-UZAKTAN-ERISIM.md` §6
  (Vercel'de bir satır, kasada bir alan; birkaç dakika). Geçiş sırası önemli: önce bütün kasalar şube anahtarını bilen
  sürüme, sonra kasaya şube anahtarı, en son Vercel (Vercel önce girilirse o şubenin paket siparişleri ve platform
  anahtarları kasa anahtarı alana dek durur).
- **Kasa devri, sonraki adım (KT1-PR3):** teslim alanın PIN onayı, otomatik gün sonu saatinin 05:00'ten önceye çekilmesi,
  Uzaktan'dan sayım. Sahibin kararıyla.
- **Beko'ya Z komutu (KT2, mali cihaz):** AsilPOS'tan Z komutu gönderilebiliyor mu; önce salt okur keşif.

## 3. Dış bilgi gelince yapılacaklar

- **Pavo bulut kanalı (UniCloud) ve masada ödeme listesi:** Pavo App Token ve belgeleri gelmeden tahmin yürütülmez
  (`docs/04-YAZARKASA.md` §8.4).
- **Yemeksepeti ve Getir canlı denemesi:** platformların verdiği anahtarlar ve test restoranı gerekir
  (`docs/PAKET-PLATFORMLARI.md`); aktarıcılar hazır. Yemeksepeti'nin bilgileri gelince (issue #75; vaka no orada) önce
  bağdaştırıcı (`server/delivery/yemeksepeti.ts`, `api/uzaktan.ts`) resmi belgeyle (integration.yemeksepeti.com) satır
  satır karşılaştırılır (giriş ucu, `callbackUrls`, durum adları, JWT alanı, ret nedenleri; Trendyol'da yapıldığı gibi),
  sonra Delivery Hero'nun test mağazasında tur atılır; ikisi olmadan Canlı'ya alınmaz. Trendyol Go'da otomatik kabulün
  açılıp açılmadığı da issue #75'in son adımı.

## 4. Sıradaki geliştirmeler (öneri sırası)

- **Kasa menüyü panelden alır (lafmaliyet `docs/planlar/kasa-menu-panelden.md` §11):** kasa payı bitti.
  K1, K2 (`karma` kipi), K3 (tetik A ve B), K4
  (panele geçiş: kuru çalıştırma raporu, yeniden etiketleme, yedek ve geri dönüş; `docs/03-ENTEGRASYON.md` §4f), K5
  (Uzaktan'da fiyat), K6 (ürün görseli panelden, 0.37.0), K8 (kaldırılan ürün, "Menüyü yenile") ve GEÇ-OTO bitti.
  Kalanlar: (a) K3'ün panel tarafı: panelin işaret taşıyıcıları (P4: yazımdan sonra siteye
  `POST /api/panel/menu/mark`, Uzaktan'a `POST /api/uzaktan/menu-isareti`) ve Vercel'in iki
  projesinde (`<VERCEL_PROJESI>` ve Asil yönetim paneli) aynı değerle `ASILPOS_UZAKTAN_PANEL_SECRET` (sahipte / ana
  oturumda; en az 32 karakter, kasa anahtarlarından farklı, okunabilir türde, "sensitive" değil; girilmezse tetik B
  kapalı kalır, A ve bağlantı sorusu sürer). **K7-kasa yapılmaz (sahip, 14 Aralık 2026):** panelden gelen ürünün adı ve
  fiyatı kasada kapalı kalır, kasada ürün değişikliği panele bildirilmez; yerel ürünler her gün sonunda listeyle gider.
  Kasanın uyguladığı işaret panele yalnız bir sonraki menü isteğinde gider (ayrı istek atılmaz). Panele geçiş ve siteye
  dönüş 0.54.0'dan beri patron PIN'i ister (sunucuda denetlenir; "Panele geçişi dene" PIN istemez). Panele geçiş gerçek
  kasa yedeğinin kopyasında denenmedi.
- **İşletmeye özel logo alanı** (sahip, 29 Kasım 2026): Yönetim › Müşteri ekranı'nda logo yükleme; müşteri ekranı,
  çağrı ekranı ve kasa bilgisayarının duvar kâğıdının ortasında. L'Affogato'nun iki şubesi orijinal yeşil-beyaz L'Af
  logosu; logosuz işletmeye işletme adıyla sade bir varsayılan. Karşılama başlığı, alt satır ve karekod yazısı yine
  düzenlenebilir. Duvar kâğıdı yeşil kalır (yeni turuncu kullanılmaz), köşede küçük Asil Pos işareti ve "Asil Pos"
  yazısı (`scripts/kasa/windows/kurulum/kasa-bilgisayari.ps1`, ASCII + CRLF; işaret `src/lib/imza.ts`). Taslak görsel
  gösterildi, onayı alınmadı. Ürün kartının fotoğrafsız yer tutucusu için bağlanma noktası hazır: `IsletmeLogosu`
  (`src/components/IsletmeLogosu.tsx`; bugün site bağlıyken L'Af, işletmenin yüklediği logo gelince buraya bağlanır, çağıranlar değişmez).
- **Sitesiz kurulumun kalanları (DS-2):** kasanın marka işareti (K-6, DS-8); satış yapmış sitesiz kasanın site ürünleri
  (DS-3).
- **Kasanın açılış ekranı ve uygulama simgesi** hâlâ L'Af (Uzaktan'ınki 30 Kasım'dan beri AsilPOS; kasa ile Uzaktan aynı
  `index.html`'i paylaşır, Uzaktan derleme bayrağıyla ayrılır).
- **Kafe tarafında sahibin kararıyla alınabilecek küçük işler** (12 Aralık 2026'da kodla doğrulandı, yapılmadı; kaynak
  `docs/02-PLAN.md` "Sonra" ve "Açık kalan", `docs/08-POS-ARASTIRMA.md`): tek zorunlu tek seçimlik grupta (Türk kahvesinin
  şekeri) seçime dokunmak ürünü eklesin (kasiyerin her gün kullandığı akışı değiştirir); grup başına "her seferinde
  göster" (göç ister); adisyon indiriminin 1-2 kuruşluk yuvarlaması için adisyon düzeyinde yuvarlama alanı (göç ve
  `shared/order-calc.ts` ister; tam liralı menüde canlıda çıkması beklenmez); Trendyol Go'nun gerçek komisyonu (hesap
  kesimi ucu bağdaştırıcıda yok, bugün tahmin).

1. **baslat.cmd güncellemeyle değişmez (bilerek):** kurulum klasöründe durur, otomatik güncelleme yalnız `app\`'i
   değiştirir. Çalışan toplu dosyayı değiştirmek güvenli değil (cmd.exe dosyayı satır satır okur). 21 Kasım'daki Node
   değişimi yeniden denemesi yeni kurulumlarda var; eski kurulumda değişim ertelenirse bir sonraki açılışta tamamlanır.
   Ad değişikliğinde (26 Kasım 2026) de baytları değişmedi: kurulu kasadakinden farklı olsaydı her açılışta "Kurulumu
   yenileyin" uyarısı çıkardı (`tests/asilpos-adi.test.ts` özeti sabitler).
2. **Ad değişikliğinin kalanı (ladmin ile birlikte):** Ayarlar dosyasına yazım 13 Aralık 2026'dan (0.51.1) beri yeni
   adla ✓: kasa yazınca dosyadaki eski adlı satırı yerinde yeni ada çevirir (`server/lib/ayar-dosyasi.ts`
   `applyEnvEdits`). Kalan: ladmin'in `baglanti{}` alanı Uzaktan anahtarlarını telde eski adla gönderir (plan A3; kasa
   iki adı da kabul eder).
3. **Tasarım turu:** dil AsilPOS Keel'e geçti (`DESIGN.md` §0); yeni ekran ve değişiklikler `asilpos-design` kontrol
   listesine uyar. Ekran ekran ince ayar (adisyon ürün karoları, yönetim formları, raporların grafikleri) somut kusur
   ya da ölçü yazılı olmadığı için yapılmadı: sahip somut bir kusur gösterirse yapılır.
4. **Kurulumun kalanı (28 Kasım 2026):** görev yokken durdurulan sunucu yarıda kalan kurulumdan sonra başlatıcıyla,
   kurulumu çalıştıran kullanıcı olarak açılır (SYSTEM değil); oturum kapanınca durur. Görev yokken çalışan sunucu
   kafede beklenmiyor.
5. **Kasa açılışının kalanları (28 Kasım 2026):** (a) İnternet yokken sonraya bırakılan doğrulama, ilk gerçek gün
   kapandıktan sonra da hatırlatılır: şerit kalır, kasa ladmin girişiyle şubesine bağlanabilir (bu kaydı yalnız yeni akış
   yazar; Marina'da yok). Canlıya geçtikten sonra bağlanan kasaya ilk personel inmez; PIN'ler kasada verilir. (b) Teslim
   onayı panele gidemezse yalnız sunucu açılışında bir kez yeniden denenir; panel onaysız mührü 24 saatte zaten siler.
6. **ladmin'de eski günlerin "Kime"si:** lafmaliyet#144'ten (25 Kasım 2026) önce gelmiş alıcılı bir gün varsa ladmin
   "Kime"yi yeniden gönderimde doldurur (`planAsilposRecipientFill`); gerekirse Kasa › Geçmiş günler › Z › "Gönder".

## Çalışma kuralları (kısa)

- Her iş ayrı dal ve PR; dal adı `claude/` ile başlamaz; `main`'e doğrudan push yok. CI yeşilse squash ile birleşir
  (kurallar `AGENTS.md` › Git).
- Commit öncesi `npm run typecheck && npm test`; arayüze dokunduysan `npm run build && npm run e2e`
  (`ASILPOS_E2E_CHROME=/opt/pw-browsers/chromium` bulut ortamında).
- CI'ın "denetim" işi 36–41 dk sürer (9–12 Aralık 2026 koşuları; 30 Kasım'da 25–29 dk idi); süre sınırı 60 dk (45 dk
  sınırında pay 4–9 dakikaya inmişti). İş iptal olursa önce bir kez yeniden koşturulur. Koşu 50 dakikayı bulursa e2e
  bölünür (shard). "uzaktan · … · akış" düşmesi 1 Aralık 2026'da giderildi
  (e2e kurulum sorusunun gitmesini bekler ve iki açılış ekranından hangisi tutuyorsa onu denetler); yine düşerse iletideki
  adım ve ekran durumu nedeni söyler, yeniden koşturmak yetmez.
- Gizli değer hiçbir dosyaya ve commit'e girmez; `data/` ve `.env` asla.
- Sahip yazılımcı değil: arayüz ve belge dili sade Türkçe; ondan teknik adım istenmez.
