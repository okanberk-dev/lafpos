> **Ek (çalışma belgesi, 9 Aralık 2026).** Tasarımın dayandığı keşif raporu; bağlayıcı olan plandır.

# Keşif: panelde (ladmin) stok, sayım, barkod ve fatura bağlantısı, perakende gözüyle

Depo: panel deposu. Çalışma ağacı `kp8-gun-para-birimi` dalında; `is-turu-ekranlari` bu dalın atası (git
merge-base doğruladı), `src/lib/sube-tipi.ts`, `nav.ts` ve `sayim/` iki dalda aynı. Satır numaraları aksi yazmadıkça
çalışma ağacının, `sube-tipi.ts` ve `nav.ts` için `git show is-turu-ekranlari:<yol>`ın numaraları. Hiçbir dosya
değiştirilmedi.

## Kısa sonuç

1. **Paneldeki sayım bugün tamamen kafeye göre:** ayda bir, ay sonunda, **hammadde** (süt, kahve, bardak) sayılır;
   miktar elle yazılır (KG, LT, ADET, DİLİM). Ürün, barkod, raf, renk, ebat ve tekrar okutma yok.
2. **Panelde barkod yok:** hiçbir tabloda barkod, SKU ya da EAN sütunu yok; kamerayla ya da okuyucuyla kod okuma da yok.
   Tek "SKU" demo bir tablo bileşeninde (hiçbir sayfada kullanılmıyor).
3. **Perakende şubede bütün sayım ekranları kapalı** (KP-10): Stok sayımı, Eldeki stok, Mal girişi, Tahmini stok,
   Geçmiş dönem, Hammaddeler, Reçeteler, Tutarlılık, Kaçak. Açık kalan stokla ilgili tek ekran Zayi & ikram, o da kafe
   ürünü ve hammadde listesiyle. Yani mağaza panelde bugün **hiçbir şey sayamaz**.
4. **Perakende kataloğunda** stokla ilgili beş kimlik var (`stok`, `malkabul`, `sayim`, `etiket`, `transfer`) ve
   satıştaki `barkod`, `varyant`. **Hepsi "sırada"** (seçilir, saklanır; davranışı yok). Kataloğun açıklaması mal kabul ve
   sayımı **kasada** yaptırıyor (plan K3: stoğun sahibi kasa).
5. **Telefon altyapısı iyi, ama elle yazmaya göre:** sayım formu telefon için ayarlı (yapışık arama, grup çipleri, büyük
   kutu, Enter'la sıradaki, cihazda taslak). PWA var (ana ekrana eklenir, "Stok sayımı" kısayolu), **çevrimdışı yok**
   (service worker yalnız bildirim). Panelde kamera izni açık ve belge tarayıcının canlı vizörü var: barkod okuyucusu
   için yeniden kullanılabilecek tek altyapı.
6. **Paraşüt Kenya'da bugün kapalı, ama açılamaz da:** ekran ve Şube ayarlarındaki "Paraşüt hesabı" kartı "Türkiye'de"
   koşuluyla gizli. Sahibin istediği "isterlerse kendileri eklesin" için hiçbir yol yok: katalogda fatura/muhasebe
   özelliği yok, Paraşüt dışında sağlayıcı yok.

---

## 1. Sayım bugün nasıl çalışıyor

### Ekranlar (hepsi `src/app/panel/sayim/` altında, menüde "Stok" bölümü)

| Ekran | Adres | Kim | Ne yapar |
| --- | --- | --- | --- |
| Stok sayımı | `/panel/sayim` | yönetici, müdür, personel (`requireCan("kayit.yaz")`, page.tsx:85; roles.ts:413) | Ayın sayım formu |
| Eldeki stok | `/panel/sayim/eldeki` | yalnız yönetici (page.tsx:244-248, eldeki/page.tsx:93-100) | Sürekli stok defteri: başlangıç sayımı + fatura + mal girişi − satış (reçeteden) − zayi/ikram; dönem mührü |
| Mal girişi | `/panel/sayim/mal-girisi` | personel bugüne yazar, tutarı görmez; yönetici geçmiş gün, tutar, düzeltme, iptal, transfer (mal-girisi/page.tsx:36-42) | Faturasız gelen mal |
| Tahmini stok | `/panel/sayim/tahmini` | personel de açar (stock-estimate.ts:37) | Son sayım + alış − satış × reçete × fire − zayi; kritik eşik |
| Geçmiş dönem | `/panel/sayim/gecmis-donem` | yönetici | İki tam sayım arası defter raporu |
| Zayi & ikram | `/panel/zayi` | üç rol | Atılan/ikram edilen ürün ya da hammadde (waste.ts:4-8) |

### Neyi sayıyor

- **Yalnız hammadde.** Liste `ingredients` tablosundan gelir (`model.stockSheet(month)`, page.tsx:172-225). Ürün
  (`products`) sayılmaz.
- Hammaddenin adı işletme genelinde tekil (`schema.ts:401`), birimi `gr | ml | adet | dilim` (`schema.ts:407`), sayım
  birimi `KG | LT | ADET | DİLİM` (`schema.ts:412`), grubu serbest metin (`count_group`). Barkod, SKU, varyant, raf yok.
- Personel listede olmayan kalemi "Listeye ekle" ile hemen hammadde olarak açabilir (actions.ts:25-53) ya da "Listede
  olmayanlar"a ad + birim + miktar yazar (`stock_extras`, schema.ts:1366-1375).

### Sayım ne zaman ve nasıl

- **Ay sonu sayımı:** "ayın son günü kapanıştan sonra sayın" (page.tsx:39). Ayın sayımı tek; ara sayım, döngüsel sayım
  ya da bölge sayımı yok. "Haftalık hızlı sayım" vardı, **26 Ekim 2026'da sahibin isteğiyle kaldırıldı** ("normal sayım
  olsun"; tablolar duruyor: schema.ts:2517-2575).
- **Sayım oturumu kavramı yok.** Kayıt `stock_counts` (schema.ts:1344-1360): ay + şube + hammadde başına **tek satır**
  (tekil dizin, satır 1359), `qty` üzerine yazılır, `counted_by` son yazanın adı. İki kişi aynı kalemi sayarsa
  toplanmaz, sonraki öncekinin yerine geçer; form bunu "çakışma" diye söyler (logic.ts `mergeCounts`, 761-784).
- **Personel penceresi:** bu ay, ayın ilk 10 gününde geçen ay da (logic.ts:20, 791-800, `staffCountIssue` 810-813).
  Mühürlü döneme personel yazamaz (actions.ts:89-92).
- **Kör sayım yok (stokta):** personel geçen ayın miktarını satırda görür ("Geçen ay 3 KG", stock-form.tsx:766-768) ve
  "Geçen aydan doldur" düğmesi var (stock-form.tsx:901, 1722-1736). Fiyat, tutar, FIFO katmanı personele gitmez
  (page.tsx:212-220). `src/lib/kor-sayim.ts` **kasadaki nakdin** kör sayımıdır, stokla ilgisi yok.
- **Fark:** sayım ekranında fark yok; yalnız yazım hatası uyarısı (geçen ayın 5 katı ya da beşte biri, logic.ts:755-760).
  Gerçek fark (sayılan − beklenen) yalnız sürekli stok defterinin mührüde `sayim_farki` hareketi olarak yazılır
  (stok-defteri/muhur.ts:8, 747) ve Kaçak raporunda (tahmini − sayım).
- **Onay:** sayım onaya gitmez. Yönetici "Kalan kalemleri 0 say" ve geri al (schema.ts:1648-1674), dönem mührü, personelin
  geç düzeltmesinin bildirimi (logic.ts `staffLateEditNotice`, 990).
- **Hatırlatma:** ayın son iş günü sabah bildirimi "Bugün ay sonu stok sayımı" (logic.ts:820-836,
  server/notify/count-push.ts); ayın ilk 10 günü yöneticinin zil ve sabah e-postası satırı "X sayımı yarım"
  (logic.ts:839-851). İlerleme `server/data/count-progress.ts`: **perakende şube bu sayıma hiç girmez** (count-progress.ts,
  `countProgressByBranch` içinde `ekranTipteAcik("/panel/sayim", b)` süzgeci ve açıklaması).
- **Tahmini stok** (stock-estimate.ts:1-15): yalnız AsilPOS'lu kafe şubesi, reçete üstünden; perakendede anlamsız
  (reçete yok).

### Mal girişi, fatura ve tedarikçi → stok

- **Faturadan stoğa:** Paraşüt'ten gelen fatura kalemi (`parasut_bill_lines`) hammaddeye bağlanır
  (`parasut_product_links`); bağlı kalem şubenin defterine FIFO partisi olarak girer (stok-defteri/giris.ts:1-11). Kalemi
  olan fatura yalnız Paraşüt'ten gelir; elle girilen fatura kalemsizdir. Şube ayarı "Faturayla stok girişi" kapalıysa
  fatura "Stoğa ekle bekliyor" durur (`stock_invoice_accepts`, schema.ts:1612-1646).
- **Fatura okuma** (invoice-reading.ts:1-5): Claude ile faturadan yalnız birim çarpanı okunur, Türk faturasına göre
  ("Miktar", "Mal Hizmet Tutarı", lira).
- **Faturasız mal girişi** (`stock_entries`, schema.ts:1559-1610; stok-defteri/mal-girisi.ts:1-15): hammadde seç, miktar,
  birim; tutar isteğe bağlı; en çok 40 satır ("telefon formu", mal-girisi.ts:37); düzeltme nedenleri (satır 40);
  şubeler arası transfer; kalemsiz bir faturaya bağlanabilir. Kaynak `panel | kasa | uzaktan | asistan` (kasa kaynağı
  şemada hazır).
- **Zayi** (`waste_entries`, schema.ts:2485-2512): ürün (adet) ya da hammadde; nedenler kafeye göre ("Yanlış hazırlandı",
  waste.ts:13-16).

---

## 2. Barkod

`barkod|barcode|ean|sku|gtin|BarcodeDetector|zxing|quagga` için `src`, `tests`, `docs`, `package.json` tarandı:

- **Veri modelinde yok:** `ingredients`, `products`, `sale_items` ve stok tablolarında barkod/SKU sütunu yok
  (schema.ts:399-560, 1344-1680).
- **Kod okuyucu yok:** `BarcodeDetector`, zxing, quagga, html5-qrcode hiçbir yerde yok; `package.json`'da da yok.
- Geçen yerler yalnız metin ya da demo:
  - `src/lib/sube-tipi.ts:158, 303, 322` (katalog açıklamaları: "Barkodla satış", "barkodlu ürün etiketi"),
  - `src/lib/sube-sihirbazi.ts:105, 115` (sihirbazın "öne çıkanlar" metni),
  - `src/lib/calc/pos-paste.ts:139` (yapıştırılan kasa raporunda "barkod" başlıklı sütunu sayı saymamak için),
  - `src/components/akmanos/product-list-table/*` (sahte `SKU-1000` verili demo tablo; hiçbir sayfa kullanmıyor).
- **Okuyucu cihaz (USB/Bluetooth, klavye gibi yazan):** sayım formundaki "Kalem ara" kutusuna kod yazar ama eşleşecek
  barkod alanı olmadığı için hiçbir şey bulmaz (stock-form.tsx:1150).
- **Kamera:** panelde izin açık (`next.config.ts:35`: `camera=(self)`), belge tarayıcının canlı vizörü var
  (`src/components/panel/live-camera.tsx`: arka kamera, `getUserMedia`, Web Worker'da kare işleme, fener düğmesi,
  izin yoksa eski yol `camera-shot.ts`). Barkod okumaya uyarlanabilecek tek parça bu.

---

## 3. KP-10: perakende şubede ne kapanıyor (`is-turu-ekranlari`)

`TIPLI_EKRANLAR` (sube-tipi.ts:497-510):

| Ekran | Koşul | Kenya perakende |
| --- | --- | --- |
| Siparişler, Karaoke, Site menüsü | kafede | kapalı |
| **Hammaddeler** (fatura okuma, fiyat onayı dahil) | kafede | kapalı |
| **Reçete defteri** | kafede | kapalı |
| **Stok sayımı** ve bütün alt adresleri (Eldeki stok, Mal girişi, Tahmini, Geçmiş dönem) | kafede | kapalı |
| **Tutarlılık**, **Kaçak raporu** | kafede | kapalı |
| Komisyon & hakediş | kafe ve TR | kapalı |
| **Paraşüt** | TR | kapalı |
| Maaşlar (yalnız ana adres), Nakit planı | TR | kapalı |

- Açıklama: "stok sayımı (sayım, eldeki stok, mal girişi, tahmini stok; hepsi hammadde üstünde)" (sube-tipi.ts:490-495).
  Kapalı ekran adresle açılırsa `tipKapisi` "… bu şubede kullanılmıyor · Kafe şubelerinde kullanılır" kartı çizer
  (components/panel/tip-kapisi.tsx). Sayım sayfasının kapısı page.tsx:87-95.
- Şube ayarları kartları (sube-tipi.ts:536-551): `parasut` TR'de; `faturaStok` (faturayla stok girişi) ve `stokKipi`
  (stok defteri kipi) kafede. Perakende ve Kenya'da üçü de görünmez.
- **Açık kalan:** Zayi & ikram (Stok sekmesinde tek kalır, zayi/page.tsx:56), Ürünler, Faturalar, Tedarikçiler,
  Gelir-gider. Ürünler kafe ürünü (`products.size` M/L/Tek, schema.ts:456), Zayi'nin seçenekleri kafe ürünü ve hammadde
  (waste.ts:20-30): perakendeye uygun değil.
- `FEATURE_SCREENS` (nav.ts:530-534) yalnız Siparişler, Karaoke, Komisyon; perakende kimliklerine bağlı ekran yok.
- Telefon alt menüsü: perakendede Siparişler/Karaoke/Reçeteler düşer, yerine Zayi, Kontrol, Vardiya girer
  (nav.ts `BOTTOM_SPARES`, ~700-712).
- Örtük Tuzla bağı: perakende ya da yurt dışı şube Tuzla'nın Paraşüt hesabını kendiliğinden almaz
  (sube-tipi.ts:576-579 `varsayilanSubeyeOrtukBaglanir`; branch-settings/rules.ts:44).

### Perakende özellik kataloğu, stok ve sayımla ilgili (sube-tipi.ts:303-325, gruplar 345-350)

| Kimlik | Ad | Ev ve yaşamda | Durum | Görev | Açıklama |
| --- | --- | --- | --- | --- | --- |
| `barkod` | Barkodla satış | açık | sırada | KP-15 | "Ürün barkod okutularak satılır." (satış grubu) |
| `varyant` | Renk ve ebat | açık | sırada | KP-13 | ayrı stokla izlenir |
| `stok` | Stok | açık | sırada | KP-16 | "Satış ve iadeyle düşen, artan ürün stoğu." |
| `malkabul` | Mal kabul | açık | sırada | KP-16 | "Gelen ürün **kasada** sayılarak stoğa girer." |
| `sayim` | Sayım | açık | sırada | KP-16 | "Raftaki ürün sayılır, fark stoğa düzeltme olarak yazılır." |
| `etiket` | Raf ve ürün etiketi | açık | sırada | (görev yok) | fiyatlı raf etiketi, barkodlu ürün etiketi |
| `transfer` | Şubeler arası aktarım | isteğe bağlı | sırada | KP-38 | |

Stok grubu: `stok, malkabul, sayim, etiket, transfer` (sube-tipi.ts:346). **Bugün "var" (çalışan) olan perakende
kimliği yalnız `musteri`** (satır 312); stok ve sayımla ilgili hiçbiri çalışmıyor. Katalogda **fatura ya da muhasebe
bağlantısı kimliği yok.**

---

## 4. Panelin telefon kullanımı

- **Sayım formu telefona göre yapılmış** (stock-form.tsx): yapışık araç çubuğu ve "Kalem ara" (1139-1150), telefonda
  "Kalan" çipi ve grup çipleri (491-527, 1151-1218), satır en az 64 px, sayı kutusu 48 px yüksek, büyük yazı (737, 819),
  klavyenin "İleri" tuşuyla sıradaki kutu (`enterKeyHint`, 178, 810), ekran dışındaki sayaçlar her tuşta boyanmaz
  (198-199), kaydedilmemiş sayım cihazda taslak (localStorage, şube + ay anahtarı; logic.ts:432-477), sayfadan çıkarken
  sorar (`useLeaveGuard`, 1523), başkası kaydederse birleştirir.
- **PWA:** `src/app/manifest.ts` (standalone, ana ekrana eklenir; uzun basınca "Stok sayımı" kısayolu, satır 41).
- **Çevrimdışı yok:** `public/sw.js` "Yalnız bildirim işi yapar: sayfa önbelleklemez, istekleri yakalamaz" (satır 2).
  İnternet giderse kayıt gitmez; yalnız yazılanlar taslakta kalır.
- **Kamera:** izin panelde açık, canlı vizör belge için (bölüm 2). Mikrofon yalnız hoparlör seçimi ve asistan için.

---

## 5. Perakende mağaza için eksik olanlar (panel tarafı)

Hepsi bugün yok; plan görevi varsa yanına yazıldı.

1. **Perakende ürün kataloğu panelde** (barkod, SKU, ad, grup, renk, ebat, kategori, fiyat, alış maliyeti, vergi kodu):
   KP-20. Sayım, mal kabul ve etiketin hepsi buna dayanır; bugün sayılacak "ürün" panelde yok.
2. **Barkod alanı ve dizini** (ürün başına bir ya da çok barkod; EAN-13 sağlaması): KP-13 (kasa), KP-20/KP-21 (panel).
3. **Barkodla sayım ekranı (telefon):** okut → ürün bulunur → her okutuş +1 ya da adet yaz; bulunamayan barkod listesi;
   aynı ürünü iki kez okutmanın uyarısı. Kamera okuyucusu (`BarcodeDetector` ya da zxing; canlı vizör altyapısı) ve
   klavye gibi yazan Bluetooth okuyucu. **Planda panel tarafı için görev yok** (KP-16 sayımı kasaya koyuyor).
4. **Sayım oturumu:** başlat, bölge/raf ata, birden çok kişi aynı anda, sayımları **topla** (bugünkü model tek satırı
   ezer), bitir, fark listesi, yönetici onayı, onayda stoğa düzeltme. Bugün oturum, onay ve toplama yok.
5. **Kör sayım seçeneği:** sayan beklenen miktarı görmesin (bugün geçen ayın miktarı ve "Geçen aydan doldur" görünür).
6. **Kısmi ve döngüsel sayım:** bir kategori, bir raf, bir marka; ay sonu dışında (hızlı sayım kaldırıldı).
7. **Raf / konum:** ürünün yeri, sayımın bölgesi. Yok.
8. **Varyant (renk, ebat):** her varyant ayrı ürün + grup kodu (plan K8, KP-13). Panelde yok.
9. **Açılış sayımı:** mağazanın ilk stoğu dosyadan toplu (KP-16b, KP-21). Panelde ürün içe aktarma yok (plan §3 tablosu:
   "İçe aktarma: Yok").
10. **Devir:** dönem sonu stok değeri (bugün hammadde FIFO'suyla; perakende ürün maliyetiyle olmalı).
11. **Fire / hasar / kayıp:** zayinin perakende nedenleri ("hasarlı geldi", "kayıp/çalıntı", "teşhir ürünü") ve ürünle;
   bugünkü Zayi kafe nedenleriyle ve kafe listesiyle.
12. **Mal kabul (barkodla):** tedarikçi / ithalat beyanı no, okut ve say, beklenenle karşılaştır; bugünkü mal girişi
   hammaddeyle ve perakendede kapalı. KP-16b kasada.
13. **Etiket basımı:** raf etiketi ve barkodlu ürün etiketi; katalogda `etiket` var, görev yok, panelde hiçbir parça yok.
14. **Ürün bulma:** barkod okut → fiyat, stok (şube şube), yeri, varyantları. Yok.
15. **Perakende stok ekranı panelde:** kalan, tükenen, hareketler (KP-24; kasanın gün sonu özetinden).
16. **Çevrimdışı sayım:** depoda/arka odada internet zayıfsa okutulanların cihazda bekleyip sonra gitmesi (bugün SW
    önbelleksiz, kayıt sunucu eylemi).
17. **İngilizce:** panelin bütün sayım metinleri Türkçe (plan K6: ilk aşamada Türkçe kalır); Kenya personeli telefonda
    sayacaksa bu bir engel.

---

## 6. Kenya'da Paraşüt ve benzeri fatura bağlantısı: bugünkü durum

- **Kendiliğinden gelmiyor (istenen bu kısım tamam):** `/panel/parasut` TR koşuluyla kapalı (sube-tipi.ts:507), Şube
  ayarlarındaki "Paraşüt hesabı" kartı TR'de (545), yeni yurt dışı/perakende şube Tuzla'nın Paraşüt hesabına örtük
  bağlanmaz (576-579). "Faturayla stok girişi" kartı kafede (548).
- **Kendileri ekleyemiyor (eksik kısım):** koşul sabit kodda; ülke TR değilse ekran ve kart hiç çıkmaz, `tipKapisi`
  "Türkiye'deki şubelerde kullanılır" der. Katalogda (özellikler kartı, sihirbaz) "Fatura / muhasebe bağlantısı" diye
  seçilebilir bir kimlik yok; Paraşüt dışında sağlayıcı da yok (`src/lib/parasut/`, `src/server/parasut/` yalnız
  Paraşüt).
- **Bağlantısız da çalışıyor mu:** Faturalar ve Tedarikçiler ekranı Kenya'da açık; fatura elle girilebilir ama
  **kalemsizdir** (kalem yalnız Paraşüt'ten gelir), dolayısıyla faturadan stoğa giriş olmaz. Stoğa giriş mal kabulle
  olmalı (bugün o da perakendede kapalı). Aylık muhasebe paketi (`src/lib/muhasebe/paket.ts`, .xlsx) bağlantıdan
  bağımsız; Türkiye'ye göre (KDV, yazarkasa Z), para birimi TL.
- **Dikkat (eTIMS):** Kenya'da yasal satış belgesinin kapısı KRA eTIMS'tir; plan bunu ilk açılıştan erteledi (K4,
  09-KENYA-PERAKENDE.md:21-23). Sahibin "fatura entegrasyonu olmasın, isterlerse eklesinler" sözü eTIMS'i de kapsıyorsa
  bu, planın "satış belgesini mağaza başka yoldan keser" kabulüyle uyumlu; ama eTIMS'in zorunluluğu mali müşavirle
  doğrulanmalı.

---

## 7. İsteğin okunuşları

**Sayım ve panel için:**

- **A (ana oturumun okunuşu):** Mağazada stok, personelin telefonla (panelde, kamerayla ya da Bluetooth okuyucuyla)
  barkod okutarak sayılır; panelin perakende ekranları (ürün, mal kabul, stok, sayım) buna göre kurulur. Bu okunuşta
  plandaki K3 ("sayım kasada", katalogda "kasada sayılarak") gözden geçirilmeli: sayım panelde yapılıp sonuç kasanın
  defterine düzeltme olarak inebilir ya da kasada ve panelde iki ayrı sayım ekranı olur.
- **B:** "Onlarda daha farklı oluyor" mağazanın yöneticisinin panelde **göreceği** ekranları anlatıyor; barkodla sayım
  kasa bilgisayarında (el okuyucusuyla) yapılır, panel sonucu, farkı ve onayı gösterir (KP-24'ün genişlemesi). Kasanın
  okuyucusu zaten satış için gerekli; bu okunuşta panelde kamera gerekmez.
- **C:** "Barkod okutarak vs." yalnız sayım değil, mal kabul, ürün bulma ve etiket için de barkodla çalışan bir
  mağaza düzeni demek: barkod mağazanın ortak anahtarı olur, panelin her perakende ekranı barkodla aranır.

A ile B arasında seçim sahibin cevabını ister: "Sayımı telefonla mı (panel), kasa bilgisayarında mı yapıyorlar, yoksa
ikisi de mi?" Ayrıca sayım sıklığı (yılda bir tam sayım + döngüsel mi, ay sonu mu) sorulmalı.

**Fatura bağlantısı için:**

- **1:** Paraşüt ve benzeri muhasebe bağlantısı Kenya şubesinde varsayılan kapalı, şube ayarlarından (ya da özellikler
  kartından) açılabilir; açınca sağlayıcı seçilir (Paraşüt bugün tek; Kenya için QuickBooks, Xero, Zoho Books gibi bir
  sağlayıcı ileride). Bugünkü sabit "yalnız Türkiye" koşulu bunun yerine "varsayılan kapalı, isteğe bağlı" olur.
- **2:** "Fatura entegrasyonu" KRA eTIMS'i de anlatıyor olabilir: eTIMS ilk açılışta zorunlu olmasın, mağaza isterse
  sonradan açsın. Plan K4 bunu zaten erteledi; isteğe bağlı açılabilen bir özellik kimliği (`etims`, KE) olarak
  kataloğa girmesi bu okunuşa uyar.
- **3:** Paraşüt'e bağlı panel işleri (fatura kalemlerinden stok girişi, fatura okuma, fiyat onayı) Kenya'da kapalı
  kalsın; alış ve stok mal kabulle yürüsün. Bugünkü KP-10 durumu buna zaten yakın.
