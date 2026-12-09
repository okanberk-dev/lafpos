> **Ek (çalışma belgesi, 9 Aralık 2026).** Tasarımın dayandığı keşif raporu; bağlayıcı olan plandır.

# Keşif: fatura ve muhasebe bağlantıları (Kenya şubesinde isteğe bağlı)

9 Aralık 2026. Yalnız okuma; hiçbir depoda değişiklik yok.
Okunan: panel deposu `panel deposu` çalışma ağacı (dal `kp8-gun-para-birimi`, `is-turu-ekranlari`'nı içerir;
`git diff main is-turu-ekranlari` ile KP-10'un payı ayrıca okundu), kasa deposu `kasa deposu` (dal `para-bicimi`,
profil için `git show profil-seviyesi:shared/profil.ts`), plan `docs/09-KENYA-PERAKENDE.md`.
Satır numaraları bu dalların bugünkü hâline göre.

## Kısa sonuç

- Panelde tek fatura bağlantısı **Paraşüt**. Yalnız **alış** yönünde çalışır: gider faturalarını ve gelen e-faturaları her
  sabah çeker, kalemleri hammaddeye bağlar, fiyat ve maliyeti besler. Panel satış faturası kesmez (laffogato.net keser,
  belirteci panelden alır).
- KP-10'dan sonra ülkesi TR olmayan şubede Paraşüt **kesin kapalıdır** (tip kuralı, açılıp kapanan bir özellik değil):
  ekran, Şube ayarları kartı ve 18 eylem kapalı, şube Paraşüt hesap listesine hiç girmez, Tuzla'nın hesabına
  kendiliğinden bağlanmaz. Yani sahibin isteğinin "kendiliğinden gelmesin, zorunlu olmasın" yarısı bugün **zaten yerine
  geliyor**. "İsterlerse kendileri ekleyebilsin" yarısı **yok**: Kenya şubesinin açabileceği hiçbir fatura bağlantısı yok.
- KES şubesini Paraşüt'e bağlamanın **anlamı yok, zararı var**: deponun Paraşüt araştırma notuna göre Paraşüt'ün para
  birimleri `TRL | USD | EUR | GBP` (KES yok); panel her faturayı TL'ye çevirip TL defterine yazar, faturalar tablosunda
  para birimi sütunu yok. Kenya'nın karşılığı Paraşüt değil, Kenya'da kullanılan muhasebe yazılımları ve KRA eTIMS
  (doğrulanmadı, aşağıda).
- En küçük doğru değişiklik: bugün **yeni davranış yazmamak**; Paraşüt'ü TR'ye kilitli tutup iki küçük açığı kapatmak ve
  Şube ayarları'nda Kenya şubesine "Fatura ve muhasebe bağlantısı: yok (isteğe bağlı)" diyen, ülkenin sağlayıcılarını
  listeleyen bir kart koymak (yazarkasa kartının `tillDevicesFor(country)` kalıbı). Gerçek bir Kenya sağlayıcısı
  bağdaştırıcısı ayrı ve büyük iştir; para birimi işleri (P3, P4) bitmeden yazılmamalı.
- "Kendileri" Madame Coco'nun insanlarıysa: bugün özellik ve ayarları yalnız panelin **Yönetici** rolü değiştirir;
  şubenin sahibine ait rol (KP-34, "Şube sahibi") henüz yok.

## 1. Panelde Paraşüt ve öbür fatura / muhasebe işleri ne yapıyor

### 1.1 Paraşüt: ekranlar ve kartlar

| Yer | Ne | Kanıt |
| --- | --- | --- |
| Ayarlar › Paraşüt entegrasyonu (`/panel/parasut`) | Bağlantı kartı (Client ID, Client Secret, firma no, ilk eşitleme tarihi; "Paraşüt hesabını bağla", "Bağlantıyı dene", "Şimdi eşitle", "Tarihten eşitle", "Kalemleri şimdi oku", "Oturumu sıfırla"), eşitleme geçmişi, iadeler, bekleyen ürün bağlantıları, kategori kuralları, "hammadde değil" listesi | `src/app/panel/parasut/page.tsx:106` (`requireAdmin`), `:108` (`tipKapisi`); belge `docs/PARASUT.md` §1, §7 |
| Şube ayarları › Paraşüt hesabı kartı | "Kendi ayarı" ya da "X ile aynı" (şubeler aynı firmadaysa tek bağlantı) | `src/app/panel/subeler/[id]/page.tsx:169`; `src/server/parasut/link-card.ts:37` |
| Şube ayarları › Faturayla stok girişi | Şubeye fatura geliyorsa, faturadaki kalem stoğa girer mi | `src/app/panel/subeler/[id]/page.tsx:207` (`invoiceSource.linked && kartAcik("faturaStok")`) |
| Faturalar, Tedarikçiler, Ödemeler | Paraşüt'ten gelen kayıtlar burada; "Geçmiş faturaları al", "Faturadan doldur" Paraşüt'e gider | `src/server/actions/suppliers.ts:379-380`, `:461-464` |
| Bugün, zil, sabah e-postası, Ayarlar › Günlük işler | Eşitleme durumu, kontrol bekleyen faturalar, bağlanmayı bekleyen ürünler | `src/server/data/today.ts:205-238`; `src/server/notify/digest.ts:225-230` |

### 1.2 Veri akışı

- **Gider faturaları** (`purchase_bills`): 75 gün geriye bakan pencereyle okunur; tutar, KDV, iskonto, vade, kategori,
  kalemler. Döviz faturası `exchange_rate` ile TL'ye çevrilir (`src/server/parasut/mapping.ts:213-214`, `:312`).
- **Gelen e-faturalar** (GİB e-Fatura ağından, Paraşüt'te "içeri al" yapılmamış olanlar dahil): belgelenmemiş
  `e_invoices` listesiyle; kalemler ve vade imzalı UBL'den (`src/server/parasut/einvoice.ts`, `ubl.ts`; `docs/PARASUT.md` §6).
  Döviz olan e-fatura alınmaz.
- **Geç girilen eski faturalar** kimliğe göre taranır (`late-bills.ts`; §2).
- **İadeler**: satış iadesi gider sayılmaz, tedarikçiye iade listelenir (`returns.ts`; §2a).
- **Tedarikçi / cari / ödeme**: ödendi-ödenmedi panelde işaretlenir; Paraşüt'ün kalanı yalnız ipucu; cari takipteki
  tedarikçide ödemeler yeniden dengelenir (§2 "Ödeme, vade ve cari takipteki tedarikçi"). Tedarikçi vergi no'su
  tamamlanır (`tax-backfill*.ts`).
- **Ürün bağlantıları**: fatura kalemi hammaddeye çarpanla bağlanır; alınan miktar, birim fiyat, zam uyarısı, fiyat onayı
  bundan (§5). Kategori kuralları ve ürün bağlantıları bütün hesaplarda ortak.
- **Satış faturası**: panel kesmez. laffogato.net e-Arşiv / e-Fatura'yı aynı Paraşüt firmasında keser; Paraşüt'ün
  erişim belirtecini imzalı uçla panelden alır (`src/app/api/panel/parasut/anahtar/route.ts`, `src/server/parasut/araci.ts`;
  §2b). Bu yalnız kafe sitesi içindir.
- **Belge**: faturanın PDF'i Paraşüt'ten indirilip saklanır (§6a).

### 1.3 Zamanlanmış işler

- `GET /api/cron/parasut`, her sabah 04:30 UTC (`vercel.json:9`; `src/app/api/cron/parasut/route.ts`): ayarları tamam her
  hesabı bir kez, sırayla eşitler (`configuredParasutAccounts` → `syncParasutAccounts`, `src/server/parasut/sync.ts:1511`).
  Önce dünkü işin bekçisi.
- `GET /api/cron/gunluk` 05:00 UTC: sabah e-postası; Paraşüt işi o sabah başarısızsa bir kez daha eşitler (§7).

### 1.4 Şube kapsamı

- Bağlantı **şubeye** bağlıdır ama "hesap = kendi ayarı olan şube": şube ya kendi Paraşüt firmasına bağlanır ya da
  başka şubenin hesabını kullanır (`src/lib/parasut/accounts.ts:1-17`, `branch_settings` grubu `parasut`,
  `src/lib/branch-settings/groups.ts:131-141`). Bugün Tuzla ve Marina aynı hesapta (Tuzla'nınki).
- Faturanın şubesi: önce tedarikçinin varsayılan şubesi, yoksa hesap tek şubeninse o şube, değilse "şubesi seçilmemiş"
  (`invoiceBranchOf`, `src/lib/parasut/accounts.ts`).
- Firma geneli kalanlar: vergi, nakit planı, ödemeler; kategori kuralları ve ürün bağlantıları; zil ve sabah e-postasının
  Paraşüt satırları.

### 1.5 Kimlik bilgisi nerede (değer yazılmadı)

| Ne | Nerede | Durum |
| --- | --- | --- |
| Client ID, firma no, ilk eşitleme tarihi | `integration_state` › `parasut.settings` (öbür hesaplarda `parasut.settings:<şube>`), düz metin | VAR (alanlar) |
| Client Secret | Aynı kayıtta, `AUTH_SECRET`'tan türeyen anahtarla şifreli (`src/server/parasut/config.ts:97`) | VAR (şifreli alan); ekrana gelmez, yedeğe girmez |
| OAuth oturumu (refresh / access token) | `integration_state` › `parasut.token[:<hesap>]`, şifreli (`src/server/parasut/client.ts:25`, `:181`) | VAR |
| Ortam değişkenleri `PARASUT_*` | Yalnız varsayılan hesabın (Tuzla) yedeği (`config.ts:68` `envOf`); öbür şubenin hesabı ortamdan okumaz | Belgeye göre canlıda yetki / belirteç adresleri tanımlı; istemci değerlerinin panelde mi ortamda mı olduğu doğrulanmadı |
| Site aracısının imzası | `KARAOKE_SYNC_SECRET` | VAR (belgeye göre) |

### 1.6 Kim açıp kapatır

- Paraşüt ekranının ve eylemlerinin hepsi **yalnız Yönetici** (`requireAdmin`; `src/server/actions/parasut.ts`, 18 eylem;
  rol tablosunda `yonetim: ["admin"]`, `src/lib/roles.ts:63`). Müdür ve personel göremez.
- Şube ayarları'ndaki "Paraşüt hesabı: kendi / X ile aynı" seçimi de yalnız Yönetici (`setBranchSettingLink`,
  `src/server/actions/branch-settings.ts:68-70`).
- Asıl yöneticiye özel değil; panelin her yöneticisi yapar.

### 1.7 Öbür fatura / muhasebe işleri

| İş | Ne | Kenya şubesinde bugün |
| --- | --- | --- |
| Faturadan okuma ("Faturadan oku", Claude Haiku) | Paraşüt'ten gelen faturanın belgesinden paket boyu / çarpan kanıtı (`docs/FATURA-OKUMA.md`; `src/server/invoice-reading/`) | Kapalı: eylemler `/panel/parasut` kapısından geçer (`src/server/actions/invoice-readings.ts:43`, `:75`) |
| Kalem eşleme ve sınıflandırma önerisi (Claude) | Fatura kalemini hammaddeye bağlama önerisi (`src/server/parasut/ai-match.ts`, `src/server/invoice-line-ai.ts`; §5e, §5f) | Kapalı (Paraşüt eylemi) |
| Fotoğraftan okuma (Claude) | Kasa raporunda eski kasa Z'si, yazarkasa Z'si, kasadan çıkan fiş / e-Arşiv / fatura fotoğrafı; asistanın kamerası (`docs/FOTOGRAF.md` §1) | Tip kapısı görmedim: fiş okuma açık; Türkiye'nin KDV oranları ve belge türleriyle yazılmış |
| Muhasebe paketi (.xlsx) | Ayın faturaları, harcamaları, kasa raporları, Z KDV dökümü (`docs/MUHASEBE-PAKETI.md`; `src/app/panel/ayarlar/page.tsx:577`) | Tip kapısı yok (plan bunu P6'ya bırakmış); ₺ ve KDV'ye göre |
| e-Fatura / e-Arşiv / GİB | Gelen e-fatura Paraşüt üzerinden; "GİB portalı numarası" eşleştirmesi; satış e-Arşiv'i sitede | Paraşüt'le birlikte kapalı |
| Yazarkasa (ÖKC, GİB) Z'si ve cihaz türü | Pavo, TokenX, Beko; Z KDV dökümü | Cihaz listesi Kenya'da yalnız "Başka bir cihaz" (`src/lib/branch-settings/groups.ts:306-325`) |
| Nakit planı (KDV, SGK ödemeleri) | | Kapalı (`TURKIYEDE`) |

## 2. KP-10 yurt dışı ve perakende şubede bunları nasıl kapatıyor

### 2.1 Kural

- Paraşüt **ülke** koşuluna bağlı, iş türüne değil: `{ href: "/panel/parasut", ad: "Paraşüt", kosul: TURKIYEDE }`
  (`src/lib/sube-tipi.ts:507`) ve Şube ayarları kartı `parasut: TURKIYEDE` (`:545`). Perakende **Türkiye** şubesinde
  Paraşüt açık kalır (test `tests/is-turu-ekranlari.test.ts:211-213`, `:313`).
- Bu bir kod sabiti; şube özelliği değil. Kenya şubesinde **açılamaz**: ayar yok, özellik yok, düğme yok.

### 2.2 Kilitler (dört ayrı yer)

1. **Menü ve adres**: tek şube seçiliyken menüde yok; adresle açılırsa "Paraşüt bu şubede kullanılmıyor"
   (`src/components/panel/tip-kapisi.tsx`, `src/app/panel/parasut/page.tsx:108`).
2. **Eylemler**: Paraşüt'ün 18 eylemi ve iki fatura okuma eylemi `ekranAcikOlmali("/panel/parasut")` ile başlar
   (`src/server/actions/parasut.ts:56…481`; `src/server/ekran-tipi.ts:37-40`). Seçili şube Kenya'ysa reddedilir.
3. **Hesap listesi**: ülkesi TR olmayan şube Paraşüt hesabı açmaz, hesabı kullanan şubeler listesine girmez, eşitlenmez
   (`src/lib/parasut/accounts.ts:66` `turkiyede`, `:82`). Eylemin hesap girdisi bu listede değilse ret
   (`src/server/parasut/accounts.ts:60-64`).
4. **Örtük Tuzla bağı yok**: satırı olmayan Kenya şubesi Paraşüt (ve komisyon, eski kasa, takvim) ayarında Tuzla'ya
   bağlı sayılmaz, "kendi (boş)" ayarındadır (`src/lib/branch-settings/rules.ts:45`; `src/lib/sube-tipi.ts:576`).

Testler: `tests/is-turu-ekranlari.test.ts:343-397`, `tests/is-turu-ekranlari-db.test.ts:172-213` ("Paraşüt: yabancı şube
hesap açmaz"; eylem "Paraşüt bu şubede kullanılmıyor" der).

### 2.3 Örtük bağ kalktıktan sonra yabancı şube kendi bağlantısını kurabilir mi

**Hayır, bugün kuramaz.** Kendi (boş) ayarındadır ama o "hesap" listeye hiç girmez (2.2/3), ekran ve eylemler kapalı
(2.2/1-2). Kodu okuyarak gördüğüm iki küçük açık (test edilmedi, yalnız okuma):

- **Kenya şubesi elle "Tuzla ile aynı" yapılabilir.** Kart gizli ama `setBranchSettingLink` ülkeye bakmaz
  (`src/server/actions/branch-settings.ts:68-87`; `settingLinkError` de bakmaz, `src/lib/branch-settings/rules.ts:81-99`; `settingLinkTargets` `:102`);
  test bunu bilerek geçerli sayıyor (`tests/is-turu-ekranlari.test.ts:359-364`). Etkisi küçük: Kenya hesabın
  kullanıcılarına girmez; ama `invoiceSourceOf` Kenya için Tuzla'nın hesabını döndürür
  (`src/server/parasut/accounts.ts:72-80`) ve bir tedarikçinin varsayılan şubesi Kenya yapılırsa Tuzla'nın Paraşüt
  faturası Kenya şubesine düşebilir (TL tutarla).
- **Türk şubesi Kenya şubesine "aynı" bağlanabilir.** Kenya şubesi kendi ayarında olduğu için Türk şubenin Paraşüt
  kartındaki hedef listesinde çıkar (`settingLinkTargets`, `link-card.ts:51`). Marina "Nairobi ile aynı" seçilirse
  `accountOfBranch(marina)` = `nairobi` olur ve `parasutAccounts` Marina üzerinden `nairobi` adlı bir hesap açar
  (`src/lib/parasut/accounts.ts:79-87`; süzgeç hesabı kullanan şubeye bakıyor, hesabın sahibine değil). Marina seçiliyken
  ekran açık olduğu için bu hesap ayarlanıp eşitlenebilir. Sonuç Kenya'nın kendi bağlantısı değil, Marina'nın "Nairobi"
  adlı hesabı olur.
  Bugün Kenya şubesi zaten açılamıyor (açılış kapısı `SUBE_ACILABILIR_PARA_BIRIMLERI = ["TRY"]`, `src/lib/sube-tipi.ts:118`),
  yani ikisi de canlıda olamaz. Kapı açılmadan Paraşüt grubunda yabancı şubeyi hem bağlanan hem hedef olarak reddetmek iyi olur.

## 3. Özellik kataloğu ve "varsayılan kapalı, şube açabilir"

### 3.1 Düzen

- Katalog: `OZELLIK_KATALOGU` (`src/lib/sube-tipi.ts:296`). Her özellik bir tipte `acik` (yeni şubede açık doğar) ya da
  `secimli` (kapalı doğar, açılabilir); ülke koşulu `ulkeler` (M-Pesa yalnız KE, yemek kartı yalnız TR); `durum: "sirada"`:
  seçilir ve saklanır, davranışı görevi bitince gelir.
- Yeni şubenin özellikleri `yeniSubeOzellikleri` (`:411`): tipin `acik` olanları.
- Şubenin listesi ve kuralı: `featureListFor`, `featureChangeError` (`src/lib/branch-features.ts:65-75`, `:258-276`);
  yazım `setBranchFeatureTx` (`src/server/branch-features.ts`), eylem `setBranchFeature`
  (`src/server/actions/branch-settings.ts:104-110`). Değer `branches.features` (metin dizisi); kasaya profilin
  `ozellikler` alanında gider.
- Sihirbaz: Yönetim konsolunda, 7 adım; 4. adım "Özellikler" (`src/lib/sube-sihirbazi.ts:39-47`), varsayılanı tipten
  (`:199-202`), perakendede konu gruplarıyla.
- Şube ayarları › Özellikler kartı (`src/app/panel/subeler/[id]/page.tsx:167`): sonradan aç / kapat.
- Ayrı olarak **tip kuralı** (KP-10): `TIPLI_EKRANLAR`, `TIPLI_AYAR_KARTLARI` (`src/lib/sube-tipi.ts:497`, `:544`).
  Bunlar açılıp kapanmaz; Paraşüt buradadır.

### 3.2 "Varsayılan kapalı ama şube açabilir" örnekleri bugün var mı

- **Evet, özellik düzeyinde:** `secimli` olanlar. Kafede karaoke, uygulama siparişi, garson çağır; "Ev ve yaşam"da kurye,
  hediye kartı, sadakat, pazaryeri, mağazadan teslim, şubeler arası aktarım (`src/lib/sube-tipi.ts:296-327`). Ama bunların
  hepsi ya bugün çalışan ama bağlantısız işlerdir ya da `sirada` (davranışı yok). **Dış hesaba bağlanan (OAuth, sır)
  isteğe bağlı bir özellik örneği yok.**
- **Evet, ayar düzeyinde ve tam bu anlamda, ama yalnız Türkiye'de:** KP-10'dan sonra yeni bir **Türkiye perakende**
  şubesi Paraşüt'te Tuzla'ya bağlı doğmaz, boş kendi hesabıyla doğar; bağlanana kadar eşitlenmez; yönetici isterse
  Paraşüt ekranından kendi firmasını bağlar ya da "Tuzla ile aynı" yapar (`tests/is-turu-ekranlari.test.ts:385-393`).
  Sahibin Kenya için istediği davranışın aynısı budur; Kenya'da yalnız sağlayıcı yok.
- Yakın kalıp: **yazarkasa kartı** ülkeye göre seçenek süzüyor (`tillDevicesFor(country)`,
  `src/lib/branch-settings/groups.ts:313-325`): Kenya'da Türkiye'nin cihazları yok, "Başka bir cihaz" var. Fatura
  bağlantısı için de aynı kalıp kullanılabilir.

### 3.3 Yurt dışı şubede kim değiştirebilir

- Şube açarken özellikler: **asıl yönetici**, yalnız Yönetim konsolunda (`requireAnaAdmin`; `docs/ROLLER.md` "Asıl
  yönetici").
- Sonradan özellik aç / kapat, Şube ayarları kartları, Paraşüt: **her Yönetici** (`requireAdmin`). Müdür yapamaz.
- **Şube sahibi rolü yok.** Plan KP-34 ("Şube sahibi" rolü DS-4/5, Uzaktan'da şube kapsamı, panelin dar İngilizcesi;
  `09-KENYA-PERAKENDE.md:378`); DS-4 "işletme geneli ekranlar kapalı" diyor (`docs/planlar/disariya-satis.md:339`).
  Sahiplik alanı var ama hiçbir yetki vermiyor (KP-44). Yani bugün Madame Coco'nun kendi insanları hiçbir şeyi
  "kendileri" açamaz; Asil'in yöneticisi açar.

## 4. Kasa (`kasa deposu`) tarafında fatura

- Kasa fatura bağlantısı yapmaz. Türkiye'de belgeyi **yazarkasa cihazı** keser: VUK 507 cihazları (Pavo, Token 400TR)
  ÖKC fişi yerine e-Arşiv / e-Fatura keser; kasa yalnız sonucu (belge türü, no) saklar ve gösterir
  (`server/okc/providers/types.ts:25-26`, `:45`; `server/okc/service.ts:590`; `src/lib/after-payment.tsx:16`;
  `docs/04-YAZARKASA.md`). TokenX sepetinde `createInvoice: false` (`server/okc/basket.ts:177`): kasa faturalı belge istemez.
- **Fatura isteyen müşteri** (vergi no ile e-Fatura) kasada yok: veritabanı şemasında müşteri vergi no ya da KRA PIN
  alanı yok (`server/db/schema.ts` taraması boş).
- **Paraşüt'le doğrudan işi yok.** "Kasadan mal girişi" ekranı panelden gelen `faturali` bayrağına bakar (şubeye son 62
  günde fatura geldiyse faturayla gelen mal yeniden girilmez; `shared/stok-girisi.ts:19-22`).
- Profil: `ozellikler` dizisi kasaya gider (`shared/profil.ts:45`, `:103`); tanımadığı kimliği yok saymaz, saklar ama
  bir davranışa bağlamaz. Yeni bir panel özellik kimliği kasada bir şey değiştirmez.
- Plan: KRA PIN'i yalnız kasada ve satış yönünde geçiyor. KP-15(b) "müşteri ve KRA PIN'i" (`09-KENYA-PERAKENDE.md:348`),
  KP-19 fişte mağazanın PIN'i (`:352`), sitedeki "işletme müşterisine KRA PIN'li fatura" (`:106`); eTIMS (KRA'ya satış
  bildirimi) ertelendi (kararlar 2, `:21-23`). Katalogda `kurumsal` ("Şirketlere faturalı ve toptan fiyatla satış")
  ev ve yaşamda **varsayılan açık**, `sirada` (`src/lib/sube-tipi.ts:313`).

## 5. Sahibin isteği için en küçük doğru değişiklik

### 5.1 KES şubesini Paraşüt'e bağlamanın anlamı var mı

**Yok.**

- Paraşüt'ün para birimleri: deponun araştırma notunda `currency` enum `TRL | USD | EUR | GBP`
  (`docs/parasut-api-spec.md:164`, `:372`, kaynak Paraşüt'ün swagger'ı). KES yok. Bunu canlı API'de doğrulamadım.
- Paraşüt Türkiye'ye göre: GİB e-Fatura / e-Arşiv, VKN / TCKN, Türk KDV'si. Kenya şirketini kabul edip etmediği
  **doğrulanmadı**, ama Kenya'daki bir şirketin Paraşüt kullanması beklenmez.
- Panel her faturayı TL'ye çevirir (`mapping.ts:213-214`); `invoices` tablosunda para birimi sütunu yok. Gelir-gider,
  maliyet ve fiyatlar TL. Kenya'nın faturası bu yoldan gelirse KES tutar TL sanılır ya da Tuzla'nın toplamına karışır.
  Plan zaten "Faturalar, Tedarikçiler ve cari yabancı şubede kapalı" diyor (P3, `09-KENYA-PERAKENDE.md:436`).

Kenya'da "Paraşüt ve benzeri"nin karşılığı (genel bilgi, **doğrulanmadı**): bulut muhasebe yazılımları (QuickBooks
Online, Xero, Zoho Books, Sage) ve KRA'nın eTIMS'i. eTIMS'in OSCU arayüzünde alıcıya gelen alış faturalarını okuma ucu
olduğunu sanıyorum (Paraşüt'ün "gelen e-fatura"sının karşılığı), ama **doğrulanmadı**; K4 / eTIMS dalgasında bakılmalı.

### 5.2 Seçenekler

**A. Bugün kod yok; yalnız açıkları kapat ve kararı belgele (önerilen ilk adım).** Küçük, Tuzla ve Marina'yı değiştirmez.
- Paraşüt grubunda (`PARASUT_GROUP`) ülkesi TR olmayan şube ne bağlanan ne hedef olsun: `settingLinkError` ve
  `settingLinkTargets` gruba özgü bir ülke koşuluyla (ya da `parasutAccounts`'ta hesabın sahibi şubeye de `turkiyede`
  bakılsın). Dokunur: `src/lib/branch-settings/rules.ts`, `src/lib/parasut/accounts.ts`, `src/server/parasut/link-card.ts`,
  `tests/is-turu-ekranlari.test.ts:359-364` (bugün bağı geçerli sayıyor; bilerek değişir).
- Plan karar 9'a bugünkü durumu yaz: "Paraşüt Kenya'da kapalı ve kendiliğinden gelmez; Kenya'nın kendi bağlantısı ayrı
  bir görevdir, sağlayıcısı mağazanın muhasebecisine sorulur (§7.2)".

**B. Şube ayarları'nda "Fatura ve muhasebe bağlantısı" kartı, ülkeye göre sağlayıcı listesiyle (önerilen ikinci adım).**
- Kod sabiti bir sağlayıcı listesi: `[{ id: "parasut", ad: "Paraşüt", ulkeler: ["TR"] }]` ve
  `faturaSaglayicilariFor(country)` (yazarkasa kartının kalıbı). Türkiye'de kart bugünkü Paraşüt kartıdır, hiçbir şey
  değişmez. Kenya'da kart "Bağlı değil. İsteğe bağlı; bu ülke için henüz bir bağlantı yok" der; istenen sağlayıcı not
  olarak saklanabilir.
- Dokunur: `src/lib/sube-tipi.ts` (`TIPLI_AYAR_KARTLARI`'nda Paraşüt kartı TR'de kalır, yeni kart her ülkede),
  `src/app/panel/subeler/[id]/page.tsx`, yeni kart bileşeni, test. Göç gerekmez (değer `branch_settings`'e yeni grup
  olarak ya da hiç saklanmadan). Kasaya hiçbir şey gitmez.
- Artısı: "isterse ekler" yeri görünür olur, Paraşüt'ün kendi kuralları (hesap, OAuth, eşitleme) Türkiye'de olduğu gibi kalır.

**C. Katalogda özellik: `muhasebe_baglantisi` ("Fatura ve muhasebe bağlantısı"), her tipte `secimli`, `durum: "sirada"`.**
- Sihirbazın Özellikler adımında ve Şube ayarları › Özellikler kartında kendiliğinden görünür; Kenya'da kapalı doğar,
  yönetici açabilir; açınca bugün hiçbir şey olmaz (davranış "sirada").
- Eksileri: (1) Türkiye'de Paraşüt bu anahtara bağlanırsa Tuzla ve Marina'nın davranışı değişme riski var; bağlanmazsa
  TR'de anahtar anlamsız durur. (2) `featureListFor` kafede yalnız `BRANCH_FEATURES`'ı gösterir
  (`src/lib/branch-features.ts:65-69`): kafe kimliği olacaksa o liste de değişir. (3) Her perakende kimliği bir gruba
  girmeli (`OZELLIK_GRUPLARI`, `tests/sube-tipi.test.ts`). (4) Kimlik kasanın profiline gider; kasa yok sayar ama profil
  damgası yazılır (`profilDegisiyor`). (5) `BRANCH_FEATURE_IDS` sonuna eklenir.
- B'den daha çok yere dokunur, karşılığında fazla bir şey vermez. Gerçek bir Kenya sağlayıcısı geldiğinde açılış
  anahtarı lazımsa o zaman eklenebilir.

**D. Gerçek Kenya bağdaştırıcısı (QuickBooks / Xero / Zoho / eTIMS alış okuması).** Büyük iş: OAuth ve sır saklama
(Paraşüt'ünkü örnek: `src/server/parasut/connect.ts`, `secret-box`), faturalar tablosuna para birimi, KES'li gelir-gider
ve maliyet (P3, P4, P10), kalem eşleme perakende kataloğuna (KP-20; Kenya'da hammadde ve reçete yok). P3 ve P4 bitmeden
başlamamalı; sağlayıcıyı mağazanın muhasebecisi seçmeli.

**"Kendileri ekleyebilsin" için:** B ya da C'nin anahtarını bugün yalnız Asil'in yöneticisi değiştirir. Madame Coco'nun
kendi yöneticisinin değiştirmesi KP-34'e (Şube sahibi rolü) bağlı; o rolün yetki tablosuna "kendi şubesinin fatura
bağlantısı" eklenir, sırrı ve faturaları başka şubeye sızmaz (DS-4'ün uç uç testi).

**Öneri:** A şimdi (küçük, güvenli, Kenya şubesi açılmadan önce). B, KP-34 ve P3 ile birlikte ya da Kenya'nın muhasebecisi
bir sağlayıcı söylediğinde. C'ye gerek görmüyorum. D ayrı görev, sağlayıcı belli olunca.

## 6. İsteğin başka okunuşları

1. **Ana okunuş** (ana oturumunki): alış / muhasebe bağlantısı (Paraşüt gibi) Kenya'da kendiliğinden gelmesin, zorunlu
   olmasın, isterlerse açsınlar. Yukarıdaki rapor bunu esas aldı.
2. **"Fatura entegrasyonu" = satış faturası / vergi bildirimi (eTIMS)**: Sahip Türkiye'deki e-Arşiv / e-Fatura'yı (sitenin
   Paraşüt'le kestiği ya da yazarkasanın kestiği) düşünüyor olabilir. O zaman karşılığı kasadaki eTIMS'tir ve karar 2
   ("eTIMS ilk açılışta yok") ile aynı yöne gider; "isterlerse eklesinler" eTIMS'in sonradan, mağazanın onayıyla
   açılması olur. Bu okunuşta `kurumsal` ("şirketlere faturalı satış") özelliğinin ev ve yaşamda **varsayılan açık**
   olması (`src/lib/sube-tipi.ts:313`) sahibin sözüyle çelişebilir; sorulmalı.
3. **"Kendileri" = Madame Coco'nun ekibi, Asil değil**: istek bir yetki isteğidir: bağlantıyı mağazanın sahibi kendi
   hesabıyla kursun. Bu okunuş KP-34'ü (Şube sahibi) bu iş için öne çeker; bugün panel bunu hiçbir yoldan vermez.
4. **Daha dar okunuş**: yalnız "Tuzla'nın Paraşüt'üne bağlanmasın, ondan uyarı ve iş çıkmasın". Bu bugün zaten böyle
   (KP-10); yalnız 2.3'teki iki açık kapanmalı. "Ekleyebilsinler" ileride bir sağlayıcı istenince yapılacak iş demek.

Sahibe sorulacaklar: Kenya mağazası hangi muhasebe yazılımını kullanıyor (ya da muhasebecisi hangisini istiyor)? "Fatura"
dediği alış faturaları mı, satış faturası / KRA bildirimi mi? Bağlantıyı Asil'in yöneticisi mi kuracak, mağazanın kendi
yöneticisi mi?
