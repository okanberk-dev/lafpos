# Ekranın dili: kişiye bağlı, kâğıt şubenin

Her kişi ekranını Türkçe ya da İngilizce görür (0.94.0). Kasada dil kişinin kaydında (`users.dil`), AsilPOS Uzaktan'da
üyenin kaydında durur; boş bırakılırsa bugüne kadarki kural geçer. Kimsenin dil seçmediği kafede hiçbir ekran, yanıt ve
fiş değişmez. Yalnız Türkçe ve İngilizce (`shared/dil`).

## 1. Hangi dil geçer

| Nerede | Sıra |
| --- | --- |
| Kasa, oturum açık | kişinin kendi seçimi › panel hesabındaki dili (kişi panele bağlıysa) › bu cihazın dili › şubenin dili › Türkçe |
| Kasa, giriş ekranı | giriş ekranında seçilen › bu cihazın dili › şubenin dili › Türkçe |
| Uzaktan, üye | hesabın dili › seçili mağaza şubesinin dili › Türkçe (hesap ekranları şubeye bakmaz; yalnız tek şubeyi gören üyede bakar) |
| Uzaktan, giriş sayfası ve ortak parola | bu cihazda giriş sayfasında seçilen › seçili mağaza şubesinin dili › Türkçe |
| Telefon bildirimi | aboneliğin sahibi olan üyenin hesap dili › Türkçe |

- **Kendi seçimi:** Araçlar'daki TR | EN (`PATCH /api/auth/me/dil`, `{ "dil": "tr" | "en" | null }`; oturum yeter, yetki
  istemez) ya da Yönetim › Personel'de kişinin "Ekran dili" (`personel.yonet` yetkisi, denetim kaydına yazılır). null seçimi
  kaldırır. Ekran yanıtı beklemeden değişir; yazılamazsa eski dile döner.
- **Panel hesabındaki dil:** bağlantı sorusunun yanıtıyla gelir (`docs/03-ENTEGRASYON.md` §4.8 "Kişi dilleri"); kasadaki
  seçim hep üstündür. Kişinin sonraki girişinde görünür.
- **Bu cihazın dili:** yalnız ayar yetkisi olan kişi değiştirir (Araçlar › "Bu cihazın dili"); dil seçmemiş herkes o
  cihazda bunu görür.
- **Şubenin dili:** şube profilinden (`docs/09-KENYA-PERAKENDE.md`).

Sunucu kişinin dilini yalnız seçilmişse gönderir: `MeDTO.dil` yoksa kişi seçmemiştir. PIN'den önce kimin hangi dili
kullandığı söylenmez.

## 2. Ortak tablet

Bir cihazı sırayla kullanan kişilerin dili birbirine karışmaz:

- Girişte dil, kişinin ilk ekranı çizilmeden önce kurulur; kilitlenince ya da oturum kapanınca giriş ekranı çizilmeden önce
  bırakılır. Kişinin dili cihaza yazılmaz.
- Önceki kişinin geç gelen yanıtı (kişisi, çıkışı ya da 401'i) sonraki kişinin ekranını ve oturumunu değiştirmez: yanıt
  uygulanmadan oturumun hâlâ aynı olduğuna bakılır (`src/lib/auth.ts`, `api.ts`, `live.ts`).
- Giriş ekranındaki TR | EN yalnız giriş ekranını değiştirir. Düğmeyi kullanıp giren, dili seçilmemiş kişiye bir kez
  "Hesabınızda da bu dil kullanılsın mı?" sorulur; kabul ederse hesabına yazılır. Sonraki kişiye sorulmaz.
- Uzaktan'ın giriş sayfası da öyle; kendi anahtarını kullanır.

| Cihazdaki anahtar (`asilpos.pref.…`) | Ne |
| --- | --- |
| `girisDili` | Kasanın giriş ekranında seçilen; yalnız oturum yokken okunur |
| `dil` | Bu cihazın dili |
| `subeDili` | Son bilinen şube dili; seçim sayılmaz, şubenin dili Türkçeyse yazılmaz |
| `uzaktanDil` | Uzaktan'ın giriş sayfasında seçilen; üyenin oturumunda okunmaz |

## 3. Kişinin dilinden etkilenmeyenler

- **Bütün kâğıtlar** (adisyon, satış, iade, tahsilat, ara rapor, Z, teslim, deneme fişi) ve yazarkasa: şubenin dili
  (`fisDili`). `src/lib/print.tsx` ve çevresi `t()` ve kişinin dilini içe aktarmaz; yeni fiş metni `cevir(dil, …)` ile yazılır
  (`tests/kisi-dili-kagit-sabit.test.ts`).
- **Müşterinin gördüğü ekranlar** (müşteri ekranı, çağrı ekranı) ve WhatsApp gün sonu metni.
- **Para ve sayı biçimi:** şubenin profili; ekran bastığı fişle aynı yazar.
- **Veri:** ürün, renk, kategori, müşteri ve personel adı, not, denetim kaydının iletisi girildiği gibi. Satış ekranının
  İngilizce sözcükle araması da kişiye değil şubeye bağlıdır.
- **Kişiden önce çizilenler** şubenin dilindedir, kişinin dili sorulmaz:
  - `index.html`'in açılış yazısı: `initDil` ile aynı sıra (oturum varsa kişinin dili, giriş sayfasında cihazın son dili,
    müşteri ekranı ve çağrı ekranında şubenin son dili), betik yüklenmeden önce. Dil bilinmiyorsa Türkçe.
  - Kasa bilgisayarının kendi metinleri: sunucu şubenin dilini veri klasöründe `guncelleme/profil.json`'a yazar (`dil`, yalnız
    Türkçe değilken). Bekçi dosyayı izler; dil değişince kısayolların adlarını ve açıklamalarını bir kez yeniden yazar, önceki
    dildeki adları siler (`kurulum-yenile.mjs` `kasaDili`, `shortcutSpec`). Veri klasörünü yalnız yöneticiler okuduğu için
    açılış penceresi, kasa hazırlığı ve kaldırıcı dili `app\dil.txt`'den okur; onu da bekçi yazar.
  - İki kurulum: kurulu kasada kasanın dili, hiç kurulmamış bilgisayarda (`app\` ve veri klasörü yok; ilk
    kurulum yarıda kaldıysa da) Windows'un görüntü dili (Türkçe değilse İngilizce).
  - Dosya yoksa, boşsa, bozuksa ya da eskiyse Türkçe (duruyor ama o an okunamıyorsa bekçi son yazılan dili korur); hiçbir betik bunun için durmaz, beklemez, soru sormaz.
  - Kurulum dosyasının ilk denetim iletilerinde (başka kurulum sürüyor, daha yeni sürüm kurulu) pencerenin başlığı
    Windows'un dilindedir; metin kuralla seçilir.
  - Türkçe kalanlar: kısayolun ve uygulamanın adı "AsilPOS Kasa", kaldırma kısayolunun adı, görevlerin açıklaması,
    `ayarlar.env`'in açıklama satırları, `durum.json` ve günlükler.
- **Uzaktan'ın imzalı personel komutları:** dil taşımaz; kasadaki kişinin dili kasada ya da panelden seçilir.
- **Şube profili ve seviyesi:** kişinin dili profile girmez, `PROFIL_SEVIYESI` artmaz; eski sürüm alanı okumaz.

## 4. Hata iletileri

Sunucu Türkçe metni hep gönderir. Kişinin ya da şubenin dili Türkçe değilse yanıta sözlük anahtarını ve değerlerini de
ekler, ekran iletiyi kendi dilinde kurar. Türkçe gören kişinin yanıtı Türkçe şubede bayt bayt aynıdır. İngilizcesi henüz
olmayanlar `tests/hata-kodlari-dil.test.ts`'teki listede; liste yalnız kısalır. Her çağrı kendi durumu ve çeşidiyle (`kural`)
sayılır: kodun bir çeşidinin çevrilmesi çeşitsiz çağrısını çevrilmiş yapmaz, o çağrı listede `kod.durum` adıyla durur.
Kodu olmayan hatanın iletisi `sunucu.*` anahtarıyla çevrilir; çevrilmeyenler aynı testin ikinci listesinde (`KODSUZ_KALAN`).

Aynı kodu çok sayıda ayrı iletiyle atan yerlerde (yazarkasa, paket platformları, site ve panel eşitlemesi) ve kayıtlı durum
metinlerinde (son hata, kurulum adımı, geçiş raporunun satırı) çeviri istemcidedir, yanıt ve kayıt değişmez:

- `shared/dil`'deki `sunucu.*` anahtarının Türkçesi sunucunun metninin harfi harfine aynısıdır, `{ad}` değişken parçadır
  (boş da olabilir). `shared/sunucu-metni.ts` (ekran, kasanın sunucusu ve bulut aynı kuralı kullanır) metni anahtarla baştan sona eşleştirir; değişken parça ve "ad: neden; ad:
  neden" listesinin nedenleri de biliniyorsa çevrilir, adlar ve sistemin iletisi olduğu gibi kalır.
- Birden çok kalıp uyarsa sabit metni en uzun olan seçilir: genel kalıp ("{tutar} eksik") özel cümlenin önüne geçmez.
- Denetim kaydı Türkçe yazılır, kayıt hiç değişmez; okunurken çevrilir: Denetim kaydı ekranı, indirilen dosyası, Genel
  bakış'ın ve patron panelinin dikkat isteyenler listesi satırı `uyari.*` anahtarından kurar (`uyariMetni`,
  `shared/anomali-metni.ts`). Birden çok parçalı cümlenin (değişen alanlar, yetkiler, ödeme yolları) her parçası kendi
  anahtar önekinden okunur; biri tanınmazsa satır yazıldığı gibi kalır, yarısı çevrilmez. Kişinin yazdığı ad ve not hiçbir kalıpla
  aranmaz: "Su Bardağı 6'lı" ya da "Diğer" adlı ürün olduğu gibi durur. Programın sözünü taşıyabilen parça
  `shared/sunucu-metni.ts`'teki `BILINEN` listesine kendi anahtarlarıyla yazılır; listede olmayan parça çevrilmez. Tarih ve
  ondalık biçimi de yalnız tarih ve oran parçasında değişir. Cümlenin başındaki kişi birden çok sözcükse ürün ya da müşteri
  adından kaydı yapanın adıyla ayrılır: satırı çizen her ekran adı `uyariMetni`'ye verir (patron özetinde `alerts[].kisi`, yalnız
  profili varsayılan olmayan kasada; canlı olayda `byUserId`). Yetkinin adı Roller ekranındakiyle aynıdır.
- Yeni denetim satırı, önemi ne olursa olsun, İngilizcesiyle gelir (`tests/uyari-dili.test.ts`; birleşik cümlenin gerçek bir
  örneği `tests/uyari-satirlari.ts`'e eklenir). Yalnız kafeye ve Türkiye'ye özgü yazarkasa, paket platformu ve site
  satırları Türkçe kalabilir, nedeniyle listelenir.
- Sunucudaki öteki Türkçe metin de İngilizcesiyle gelir: `tests/sunucu-turkce.test.ts` sunucunun kaynağındaki Türkçe harfli
  her sabiti toplar; sözlükte karşılığı olmayan ve `tests/sunucu-turkce-kalan.ts`'te nedeni yazılmayan sabit testi düşürür.
- Hata iletisinde sıra (`errorMessage`): yanıttaki `anahtar`, kodun çeşidi (`kural`, `ek`), iletinin `sunucu.*` karşılığı,
  kodun genel karşılığı (`hata.<kod>`), sunucunun iletisi.
- Sunucudaki bir metni değiştiren PR `sunucu.*` anahtarını da değiştirir (`tests/yonetim-dil-ks37.test.ts` kaynakla
  karşılaştırır).

**Uyarı kodları** (28 Aralık 2026): kişinin düzeltemediği ya da sonucu belirsiz hata kodludur (`shared/uyari-kodlari.ts`,
`docs/UYARILAR.md`). Metni sözlükte `uyariKod.<kod>.*` (iki dilde kod aynı), mağazanınki `magaza.` önekiyle. Biçim: ne oldu,
neden, ne güvende ya da belirsiz, ne yapmalı, sonunda kod. "Kaydedilmedi" yalnız kesinse yazılır. Ham hata iletisi ekrana
çıkmaz; kişiye söylenecek cümlesi olan istemci hatası `KullaniciHatasi` ile atılır (`src/lib/uyari-sinifi.ts`). Kopyala'nın
metni ekranın dilinden bağımsız Türkçedir. Yeni kod: listeye, iki sözlüğe ve `tests/fixtures/uyari-kodlari.json`'a eklenir,
`npm run uyari:belge` çalıştırılır.

## 5. Yeni ekran metni nasıl yazılır

1. Metni `shared/dil/tr.ts` ve `en.ts`'e ekle; `t('ekran.ad')` ya da `useT()` ile oku.
2. Çeviri bileşenin ya da işlevin içinde yapılır. Modül gövdesinde `t()` yazılmaz: sayfa yüklenirken bir kez çalışır,
   ortak tablette ilk kişinin dilinde donar (`tests/kisi-dili-istemci.test.ts` denetler). Sabit listede anahtar tutulur.
3. Sunucunun hatası `hata.*` anahtarıyla atılır.
4. Çevrilen dosya `tests/dil.test.ts`'teki `CEVRILEN_DOSYALAR`'a, sözlük öneki `CEVRILEN` listesine girer.
5. İngilizce, İngiltere İngilizcesidir; resmî terimin aslı parantezde kalır ("VAT (KDV)"). Yazarkasanın kendi menüsündeki
   adlar Türkçe kalır, kişi cihazda o yazıyı arar; izinli terimler `tests/dil-terimleri.ts`'te.
   Ekrandaki düğmeyi, alanı ya da "A › B" yolunu anan metin o adın sözlükteki İngilizcesini kullanır; "Yönetim konsolu"
   "management console", "Yönetim paneli" "admin panel"dir. Sayı "Products: {n}" gibi ya da 8. kuraldaki gibi yazılır, bir için de doğru kalır
   (üçünü `tests/ingilizce-etiketler.test.ts` denetler).
6. Mağazada menü, hesap ve garson yerine ürün, satış ve kasiyer denir: anahtarın mağazadaki hâli `magaza.<anahtar>` adıyla eklenir
   (Türkçesi aynısı; yalnız alanın örnek metninde Türkçesi de mağaza ürünüdür), ekran `useMagazaT()` ile okunur (bileşen dışında `magazaAnahtari(anahtar, etkinMagaza())`). Sunucunun metni ve hata bildirimi (`sunucuMetni`, `errorMessage`)
   şubenin sözünü açılış verisinden bilir. Mağazada okunan metin düğmeyi mağazadaki adıyla anar
   (`tests/ingilizce-etiketler.test.ts`). Türkçesi de değişen metnin ayrı anahtarı vardır (`ayarlar.otoGunSonu.ipucuMagaza`,
   `rol.magaza.kasiyer`); ekran şubenin kapısına bakıp seçer. Pencerenin bütünü değişiyorsa `useSatisT()` ile okunur:
   `<anahtar>Magaza` varsa onu alır (gün sonunun açık satışları). Rolün adı kasanın
   ekranında `useRolAdi()` ile okunur. Uzaktan'ın sekmeleri mağazanın sözünü `useUzaktanT()` ile okur; hesap sekmelerinde
   rolün adı İngilizcede mağazanındır ("Cashier"), Türkçede genel adı kalır.
7. Metni kaynakta arayan test dosyayı `tests/turkce-kaynak.ts` ile okur: sözlük çağrılarının yerine Türkçesi konur, test
   Türkçe ekranın yazdığını denetlemeye devam eder.
8. Sayıyla değişen sözcük İngilizcede `{n?bill:bills}` yazılır: değer 1 ise soldaki, değilse sağdaki (`tests/dil-cogul.test.ts`).
   Türkçede sözcük değişmez, gerekmez.
9. Metin başka bir ekrana yol gösteriyorsa ekranın sözlükteki adı yazılır ("Admin › Fiscal POS";
   `tests/dil-ekran-adlari.test.ts`).
10. Yalnız Etiket bas ekranında okunan metin `shared/dil/etiket.ts`'e yazılır, ekran onu `useEtiketT()` ile okur: sözlük
    ekranla birlikte iner, açılış betiğine girmez (`tests/etiket-ekrani.test.ts`). Ekranın dışında da anılan adlar
    (menü, satış, asistan, sunucu) ana sözlüktedir.

## 6. Hangi ekran İngilizce

İngilizcesi olmayan metin Türkçe görünür.

| Alan | Durum |
| --- | --- |
| Giriş, kabuk, Araçlar, sipariş listesi, mağaza satışı, ödeme, iade, Kasa ve gün sonu, raporlar, müşteriler | İngilizce |
| Yönetim'in ortak bölümleri (ürünler, personel, roller, ayarlar, ödeme türleri, stok, denetim kaydı) | İngilizce |
| Uzaktan: mağaza ekranları, giriş sayfası, hesap ekranları (Ekip, Roller, Erişim, Geçmiş, Hesabım, Sürüm) | İngilizce |
| Kafe satışı (masalar, sipariş ekranı, sepet, seçenekler, bölme, bahşiş, yemek kartı, ödenmez, yazarkasa kutusu), bar ekranı, eğitim cihazı, rezervasyon, site ve paket siparişi kutuları, gün sonunun çalışanları ve fotoğrafı | İngilizce (0.98.0) |
| Çağrı ekranı (müşterinin gördüğü) | Şubenin dilinde; kişinin dili sorulmaz |
| Gün sonu rehberi (yazdırılıp asılan sayfa) | Türkçe: kâğıttır, Türkiye kafesi için yazılmıştır |
| Yönetim'in kalanı: Kurulum kartı, Site ve Asil paneli, bağlantı bilgileri, müşteri ekranı, yazarkasa, paket platformları, masa planı, seçenekler, mal girişi | İngilizce (0.100.0) |
| Uzaktan'ın kalanı: "Tümü" ve ayar farkı, Merkez, İndir, yerel ikizler, servis modu, paket anahtarları, asistan; Yardım (sorular ve terimler) ve kasa asistanı | İngilizce |
| Uzaktan › Menü'de Asil yönetim panelinin fiyat nedenleri ve hataları, yerel ikizlerin satır notları | İngilizce: bilinen cümle ekranda çevrilir |
| Kasanın Uzaktan'a yazdığı metinler (Geçmiş'teki isteğin özeti, sonucu ve ret nedeni, menü eşitleme uyarıları, ikizlerin kendiliğinden işlem sonucu) | İngilizce (0.123.0): kayıt Türkçe kalır, ekran bilinen cümleyi çizerken çevirir |
| Telefon bildirimleri ve son bildirimlerin yanıtı | Kişinin hesap dilinde (0.123.0); saklanan kayıt Türkçe |
| Merkez'de kişinin yazdığı lisans notu, sürümün yayın notu, asistan görüşmesinin özeti | Yazıldığı gibi; yayın notu İngilizce ekranda gösterilmez |
| Açılış ekranı, ilk giriş, müşteri ekranının ilk hâli; Windows'ta kısayollar, açılış penceresi, kasa hazırlığı, iki kurulum, kaldırıcılar ve kurulum notları | Şubenin dilinde (0.125.0); kurulmamış bilgisayarda Windows'un dilinde |

Kısa kurallar:

- **Uzaktan'da hangi dil:** bir şubeye bağlı olmayan ekran (Merkez, İndir, asistan, hesap ekranları) hesabın dilinde
  (`HesapDilinde`), şubenin sekmeleri ekranın dilinde.
- **İşlemin özeti ve sonucu:** kasa ve bulut Türkçe yazar; komut, imza, saklanan satır ve bekleyen işlemin hangi satıra ait
  olduğunu bulan karşılaştırma o metinle sürer. Ekran yalnız çizerken `gecmisMetni` ile çevirir
  (`shared/sunucu-metni.ts` `islemMetni`): önce bütün cümle, sonra parçaları (`komut.*`, `sunucu.*`, `hata.*`). Bir parçası
  tanınmayan cümle yarım çevrilmez, saklandığı gibi durur. Uzun olduğu için kesilen metin (sonuç 300, özet 200 karakter)
  tam bölümlerine dek çevrilir, yarım kalan son bölüm düşer, "…" durur (`kesikCevirisi`). Asil yönetim panelinin yazdığı
  cümle bu depoda yoktur: biçimi `tests/panel-cumleleri.ts`'e, İngilizcesi `sunucu.panelFiyat.*`'a yazılır. Yeni komut türü
  ya da yeni özet dalı İngilizcesiz eklenirse `tests/uzaktan-ingilizce.test.ts` düşer; bulutun cümleleri de
  `tests/sunucu-turkce.test.ts`'in denetimindedir.
- **Telefon bildirimi:** kasa Türkçe metni gönderir (masasız mağaza `magaza: true` ekler), bulut her aboneliğe sahibinin dilinde yazar
  (`api/_bildirim.ts`, `bildirimMetni`); dil seçmemiş kişiye bugünkü metin aynen gider. Yeni bildirim cümlesinin İngilizcesi
  `uyari.parca.bildirimMetni.*`'e yazılır (`tests/bildirim-dili.test.ts`). Sahibi yazılı olmayan eski aboneliğe giden "Uzaktan'ı
  bir kez açın" haberi Türkçedir: kimin olduğu bilinmez.
- **Bulutun kurduğu kısa etiketler** (güncelleme durumu, gönderim adımı, ayar farkının değerleri) yanıtta Türkçe kalır; ekran onları
  `src/lib/uzaktan-metni.ts` ile kendi diline çevirir, tanımadığını olduğu gibi yazar. Yeni etiket sözlüğe de yazılır
  (`tests/uzaktan-metni.test.ts`).
- **Panel fiyatı:** neden ve hata metni bulutta Türkçe, yanında kodu ve çeşidi (`kural: 'fiyat'`); ekran `hata.<kod>.fiyat`
  metnini ya da panelin sabit cümlesinin karşılığını (`kontrol.fiyatNedeni.*`) yazar (`src/lib/fiyat-metni.ts`). Şubesi
  sınırlı üyeye öteki şube hiçbir dilde söylenmez: bulut çeşidi `fiyatSubesiz` ya da `iptalSubesiz` gönderir. Değişim
  yüzdesinin ondalığı şubenin sayı biçimindedir.
- **İkizlerin notları:** kasa notu Türkçe kurar (`shared/menu-ikiz.ts`); `src/lib/ikiz-notu.ts` cümleleri sözlüğün
  Türkçesiyle (`ikizNot.*`) tanıyıp çevirir, tanımadığını aynen yazar. Kasaya yeni not cümlesi eklenince sözlüğe de eklenir.
- **Asistan:** İngilizce gören kişiye İngilizce yanıt verir; araçların adları, parametreleri ve ajana dönen iletileri
  Türkçedir (docs/ASISTAN-SES.md "Yanıtın dili").
- **Yardım:** soruların İngilizcesi `src/lib/faq-en.ts`'te; kimin hangi soruyu göreceği iki dilde aynı koşuldan gelir. Kafe
  ekranlarının düğme adları da o ekranların sözlüğünden okunur (`KAFE_ADLARI`). Mağazada yanıtlar mağaza satışının
  düğmelerini anar (`perakende.*`); mağazada olmayan özelliğin sorusu görünmez, öteki yanıtlar da onu (siteyi, online siparişi) anmaz.
- **İndirilen CSV (0.121.0'da değişen kural):** başlıklar, programın sabit değerleri (satışın durumu ve yeri, hazır neden ve ödeme
  türü, denetim cümlesi) ve dosyanın adı indirenin baktığı ekranın dilindedir (istekte `dil=tr|en`; göndermeyen istekte raporlar
  Türkçe, ötekiler şubenin dilinde). Ayraç, ondalık ve tarih mağazada şubenin biçimindedir. Sayılar, satırlar, sıra ve kişinin yazdığı metin iki dilde aynıdır.
  Başka bir sistemin geri okuduğu dosya çevrilmez: panele yapıştırılan satış listesi (`satislar.csv`) hep Türkçe başlıklı ve aynı
  biçimdedir (`tests/csv-dil.test.ts` panelin okuyuşuyla gidip dönerek denetler).

Kafe ekranlarında ekranın kendi metni olmayan beş şey de kişinin dilinde görünür, kayıttaki hâli değişmez (`src/lib/kafe-dil.ts`):

- **Hazır adlar** (`hazirAd.*`): kurulumun yazdığı ödeme türü, neden ve boy adı hâlâ aynıysa çevrilir ("Nakit" → "Cash").
  İşletmenin değiştirdiği ya da eklediği ad olduğu gibi kalır. Sunucuya, fişe ve panele hep kayıttaki ad gider;
  Raporlar ve indirilen dosyası çevrilmiş adı yazar (`shared/rapor-dili.ts`). Kurulumun
  adı değişirse sözlükteki eşi de değişir (`tests/kafe-satis-dil.test.ts` denetler). İptal, ikram, indirim ve ödeme iptali
  nedeni `nedenAdi` ile yazılır: sunucunun yazdığı neden de ("İade: …", "Sitede iptal edildi", "Getir Yemek kampanyası")
  tanınır. Neden yazılan alan `NedenGirdisi`'dir: düğmeyle seçilen neden kişinin dilinde görünür, şubenin adıyla kaydedilir;
  elle yazılan yazıldığı gibi görünür ve kaydedilir.
- **Satırın seçenek metni** (`secenekMetni`): programın kendi sözcükleri ("2 şeker", "Koyu kavrum", oda ücretinin süresi)
  çevrilir, seçeneğin adı çevrilmez. Bar ve mutfak fişi kayıttaki metinle basılır. Müşteri ekranına giden adisyon
  (`displayOrder`) gönderilmemiş satırla birlikte şubenin dilindedir; kasadaki kişinin dili onu değiştirmez.
- **Platform siparişinin metni** (`sunucu.paket.odeme.*`, `.not.*`, `.ucret.*`): ödeme etiketi `paketOdemesi`, adisyonun ve
  paket kartının notu `siparisNotu`, satırın notu ve ücret satırının adı `kalemNotu` ile gösterilir. Nottaki sabit sözler
  ("Kapıyı çalmayın", "Teslim kodu 4821") çevrilir; kart markası ve müşterinin yazdığı olduğu gibi kalır.
  `tests/paket-metni-dil.test.ts` etiketleri ve sözleri üç platformun kaynağından toplar.
- **Canlı olaylar ve etiketler** (`canli.*`): "Tezgâh #3 · 2 ürün hazır" her cihaza aynı metinle gider; ekran Türkçe
  kalıbından tanır. Tanınmayan metin olduğu gibi görünür.
- **Cihazın, sitenin ve platformun nedeni** (`sunucu.*`, `shared/sunucu-metni.ts`): hata yanıtının `neden` değeri sunucunun
  bildiği bir metinse çevrilir; cihazın kendi yazdığı ileti çevrilmez. İçindeki neden de aranır, hata iletisiyse `hata.*`
  anahtarlarıyla. `tests/sunucu-metni-dil.test.ts` yazarkasanın, paket siparişinin ve sitedeki oda listesinin nedenlerini
  sunucunun kaynağından toplar: karşılığı olmayan yeni neden orada düşer.

İngilizcede bir işin tek adı vardır: alınan ödemenin iptali "cancel", silinen satır ve iptal edilen mali fiş "void",
rezervasyon "booking". "Refund" yalnız iadedir.

Kapalı özelliğin iletisi (403 `profil_kapali`) özelliğin adını da taşır: dili Türkçe olmayan şubede ya da kişide yanıta
`anahtar` ve `degerler` eklenir.

## 7. Testler

`tests/kafe-satis-dil.test.ts` (kafe ekranlarının sözlüğü, hazır adlar, canlı metin), `sunucu-metni-dil` (sunucunun yazdığı nedenler), `paket-metni-dil` (platform siparişinin ödemesi ve notu, neden alanı), `tests/kisi-dili.test.ts` (kayıt, uçlar, hata anahtarı), `kisi-dili-istemci` (sıra, ortak tablet), `giris-dili` (giriş ekranı ve
teklif), `kisi-dili-kafe-sabit` ve `kisi-dili-kagit-sabit` (kafe ve kâğıt değişmez), `panel-kisi-dilleri` (panelden gelen dil),
`ingilizce-etiketler` (adlar, sayılar, terimler), `yonetim-dil-ks37`, `yonetim-dil-kafe`, `kurulum-dil` ve `uyari-dili`
(yönetim ekranları, sunucunun metinleri, Kurulum kartı, dikkat isteyenler),
`uzaktan-hesap-dili`, `uzaktan-hesap-ekranlari-dil`, `uzaktan-kalan-dil`, `uzaktan-metni`, `uzaktan-ingilizce` (işlemin özeti, sonucu ve
reddi), `uzaktan-dil-ekranlar`, `bildirim-dili`, `fiyat-metni-dil`, `ikiz-notu-dil`, `uzaktan-personel-imza-sabit`, `yardim-dil`,
`asistan-dil`, `csv-dil`, `sunucu-turkce` (sunucunun İngilizcesiz sabiti), `magaza-ingilizce-kasa` (ekranın dilsiz sabiti),
`acilis-dili` (açılış yazısı ve ilk giriş), `kurulum-dili` (kısayollar, bekçi, betiklerin iki dilli iletileri; Türkçesi
harfi harfine) ve `magaza-ingilizce-ekran` (İngilizce mağazada bütün ekranlar, gerçek bir günün kayıtlarıyla: Türkçe ve kafe sözü yok); uçtan uca `e2e/dil.mjs`
(`npm run e2e -- --only=dil`) ve `e2e/uzaktan.mjs` `hesapDiliFlow`. Betiklerin kendisi Windows CI'da iki dilde
çalıştırılır (`ci-kurulum.mjs` F1b, F2d, F4c, F7b).
