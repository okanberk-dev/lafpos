/**
 * Mağaza (perakende) profilli Kenya kasası (KP-12; docs/09-KENYA-PERAKENDE.md, shared/profil-ekranlari.ts). Sahte Asil
 * yönetim paneli kurulum kodunun yanıtında Kenya mağazasının profilini verir (perakende, KE, KES, en): kurulum temizliği
 * masa yazmaz, menüyü boşaltır, ödeme türlerini Cash, Card, M-Pesa yapar, garson ve bar ekranı örnek hesaplarını kapatır.
 * Ekranlar telefon ve bilgisayarda, açık ve koyu temada gezilir. Kurallar:
 *
 * - Kapalı ekranlar (masalar, bar ekranı, rezervasyon, eğitim cihazı, masa planı, seçenekler, Mal girişi, yazarkasa,
 *   paket platformları) menüde yok ve adresle açılmaz (kişi ana ekranına döner); çağrı ekranı nedenini söyler.
 * - Ekran kapalı bir ucu hiç çağırmaz: her 4xx/5xx istek sorun sayılır (çağrı ekranının bilerek aldığı 403 dışında).
 * - Açık ekranlarda "masa", "garson", "mutfak", "bar", "kafe", "karaoke", "süt", "şeker" sözcükleri ve kafe öğeleri
 *   görünmez (`temiz`); seçim kutularının seçenekleri ve kapalı açılır bölümler ("Menü nasıl çalışır") de okunur. Yalnız ilk
 *   görünüm değil: Ürünler'in kategori çubuğu ve ürün çekmecesi, müşteri ekranının sipariş önizlemesi ve gün sonunun üç
 *   adımı (sayım, devir, özet; gün kapanmaz) da gezilir. Raporlar (sekmeleriyle), Genel bakış ve Patron ekranı şubenin
 *   dilinde (İngilizce) gezilir (KS36; `raporlarIngilizce`): aynı denetimler ve Türkçe kalmadığı. "Adisyon" satış belgesinin adıdır (kasa,
 *   raporlar ve patron panelinde de geçer): satış ekranının dışında KP-15'in kalan işiyle değişir, bulunduğu her ekran
 *   adıyla raporlanır (`kp15` raporu). Denetim kaydı iletileri veridir (`veri`).
 * - Satış ekranı (KP-15a; `satis`): tezgâh satışı, satış, İşlemler, ödeme penceresi, ödeme sonucu ve Siparişler'de kafe
 *   sözlüğünün hiçbir sözcüğü ("adisyon" ve "masa" dahil) yok; sorun sayılır. Bu ekranlar ayrıca 320 px telefonda, küçük
 *   ve dokunmatik kasa bilgisayarında gezilir. Okuyucu akışı (`satisAkisi`): okuyucu benzetimi (5 ms aralıklı tuşlar ve
 *   Enter) odak hiçbir yerde değilken, arama kutusunda ve adet kutusundayken ürün ekler, kutuya yazı düşmez; aynı ürün
 *   adedi artırır; insanın yazdığı (120 ms) aramaya düşer, sonuç klavyeyle eklenir; 404 uyarısı kodu aramada açar; 409
 *   seçimden ekler; art arda okutmalar kaybolmaz ve yinelenmez; yanıtı yolda kaybolan artırma ve azaltma aynı istek
 *   kimliğiyle yinelenir, adet bir kez değişir, yanıt gelene dek Ödeme kapalı (KS05); + ve yazılan adet, azaltma (az önce okutulan satırda
 *   onaysız, 2 dakikayı geçmiş satırda yetkili onayıyla), satır ve satış indirimi; ödeme penceresi açıkken ürün
 *   eklenmez; M-Pesa kodu okuyucuyla kod alanına yazılır ve ödeme alınır; fiş basılır; sonuç ekranında okutulan ürün
 *   yeni satışa eklenir.
 * - Beklet ve geri çağır (KP-15b; `bekletAkisi`): istek yoldayken okutulan ürünler varılan satışa eklenir, geri çağırınca
 *   ekrandaki dolu satış kendiliğinden bekler, ikinci kasa 409'un iletisini görür ve satışında kalır, ödemesi alınmış satış
 *   ekrandayken "Geri çağır" kapalı, bekleyen satış salt okunur ve "Satışa devam et" ile sürer, Geri Siparişler'i açar.
 *   İki kasa aynı bekleyen satışta "Satışa devam et"e birlikte basınca 409 alan kasa salt okunur kalır ("başka kasada");
 *   izleyen kasa da öyle; yanıtı yolda kaybolan geri çağırma yinelenir; öbür kasanın boş satışı bu kasanın yeni satışı
 *   olmaz; başlık (kısmen ödenmiş satış ve bekleyen satış birlikte dahil) telefondan masaüstüne kırpılmaz, rozet binmez.
 * - Açılırken okutma (`acilisOkutmasi`): ilk haneleri ekran açılmadan basılan kodun kalanı aranmaz, uyarı çıkar.
 * - Kilitliyken okutma (`kilitliOkutma`): giriş ekranında okutulan barkod (Enter'lı ve Enter'sız) giriş isteği atmaz, uyarı
 *   çıkar; elle hızlı yazılan PIN girer; kilitlenen ekranda da aynı. Satış ekranı dinlemezken (kapanmış satış) açılan yetkili
 *   onayında okutulan barkod PIN olarak gitmez.
 * - Var olan kurallar: yatay taşma ve kırpılan öğe yok, dokunmatik ekranda 44 px altı hedef yok, sayfa hatası yok.
 * - Koşullu ürün yükü (KP-14): açılış verisinde ürün listesi yok, işaret var; satış ekranı listeyi GET /api/urunler'den bir
 *   kez alır, menü değişince bir kez yeniden; kasiyerin listesi sayfa yeniden açılınca tarayıcı önbelleğinden (304),
 *   maliyet gören patronunki `no-store` (yeniden açılışta 200, diske yazılmaz); Yönetim › Ürünler açılır.
 *   10.000 ürünlü ölçüm ayrı betikte (scripts/olcum/buyuk-katalog.mjs; tam koşuyu uzatmaz).
 * - İşlem kodu (KP-18): kurulumda M-Pesa ve Card kod ister; ödeme penceresinde M-Pesa seçilince odak kod alanında, kodsuz
 *   ve biçim dışı kodla ödeme alınmaz; ödeme türü çekmecesinde ayar "Zorunlu"; gün sonunun özet adımında işlem kodları
 *   listesi kodlu M-Pesa ödemesiyle.
 * - Günler arası iade (KP-17a): bir günün satışı kapanıp önceki iş günü olur; kasiyer dört görünümde Kasa'nın "İade"
 *   düğmesinden fişi numarasıyla bulur, bir adedi müdürün PIN'iyle iade eder; arama, döküm ve sonuç ekranları denetlenir,
 *   bugünün iadeleri ve Z'nin "Önceki gün iadeleri" bloğu doğrulanır.
 * - Satış ekranından İade (KP-17; `satistanIade`): içinde ürün olan açık satışta İşlemler › İade; vazgeçince de iade bitince
 *   de "Satışa dön" aynı satışa döner, satırları durur, okuyucu yine ekler; `iade.yap`'sız kasiyerin menüsünde İade yok.
 *   Dönüş geçmişte satışın ikinci kaydını bırakmaz (Geri satıştan önceki ekrana; ödeme ve yeni satıştan sonra kapanan satışa
 *   değil); iade isteği yoldayken dönülürse olmayan iade bildirimle söylenir.
 * - Tek akışta değişim (`degisimAkisi`, akış koşusunda da): İşlemler › Değişim, getirilen ürün ve yeni ürün, farkın ödenmesi ve
 *   geri verilmesi; 1093 × 614'te yalnız klavyeyle, yarıda bırakınca hiçbir şey yazılmadan, İngilizce kasada önceki günün fişiyle.
 * - Fişin dili (KP-19): cihaz Türkçeyken Kenya mağazasının satış ve iade fişi şubenin dilinde (İngilizce) çizilir.
 * - Fişin iade kodu (KS21; `iadeKoduAkisi`, akış koşusunda da): doğrudan basmanın yazıcıya giden görüntüsünden çözülen Code 128
 *   satışın kodu; ertesi gün İade ekranında okutulunca o satışın dökümü açılır, bozuk ve başka şubenin kodu iletiyle döner;
 *   satış ekranında okutulan fiş kodu iade yetkisi olana "İadeye git" verir, yetkisiz kasiyere vermez.
 * - Panelden stok belgesi (KP-16b): sahte panelin bağlantı yanıtı stok işareti taşır; liste işaret başına bir kez çekilir
 *   (ötesi yalnız ekranın açılışı ve düğme, aralıklarıyla), yastığın mal
 *   kabulü stoğa işlenir, kasada olmayan ürünlü belge `urun_yok` ile bekler, uygulandı ve durum bildirimleri panele gider;
 *   Yönetim › Stok'un "Panelden gelen belgeler" kartı gezilir. İç depolar (stok sözleşmesi seviye 3): sahte panel seviye 3
 *   konuşur, liste bir depo, depoya mal kabul ve depodan Mağaza'ya transfer taşır; toplam, depo ve Mağaza adedi, uygulandı ve
 *   özet gövdelerinin depo bakiyeleri denetlenir; Yönetim › Stok'un "Yer" seçimi ve geçmişin yerleri Türkçe ve İngilizce gezilir.
 * - Kasada okuyucuyla mal kabul, sayım ve stok çıkışı (KP-55; `malKabulAkisi`, `sayimAkisi`, akış koşusunda da): okuyucu gibi
 *   yazılan kod panelin AYNI belgesine uuid'li olay olarak bir kez gider; sayımda beklenen adet ve arkadaki stok listesi
 *   görünmez, belgenin yeri satırda ve başlıkta, bilinmeyen tür listede yok; pencereler İngilizce kasada Türkçesiz.
 * - Stok özeti (KP-24; `stokOzetiDenetimi`, akış koşusunda da): belge uygulamasından sonra turda tek özet, gün kapanınca
 *   kapanan günün özeti; gövde sahte panelde panelin şemasının kopyasıyla denetlenir.
 * - Ekranın dili şubeden (KS04; `ekranDili`, akış koşusunda da): bu betiğin öbür ekranları cihazda Türkçe seçilmiş gibi
 *   açılır. Seçimsiz cihazın giriş ekranı İngilizce, şube dili ayrı anahtarda; sunucu kapalıyken giriş ekranı ve oturumlu
 *   cihazın açılış hatası İngilizce; oturumlu seçimsiz cihazın kabuğu İngilizce; Türkçe seçili cihaz Türkçe.
 * - İngilizce seçili kasada (320 px telefon, `bekletAkisi`) bekletme, satış indirimi, satışı iptal ve yeniden açma pencereleri
 *   ve yetkili onayı İngilizce (KS07): Türkçe harf ve sözcük yok, taşma ve 44 px kuralı. Kasiyerin sınırını aşan indirimin
 *   reddi yetkili onayında İngilizce, sınırıyla (KS09).
 * - İngilizce seçili kasada (cihazın dil tercihi) Ürünler listesinin ikincil satırı ve ürün çekmecesinin Mağaza bilgileri
 *   bölümü İngilizce: Türkçe harf ve sözcük yok (KP-13'ün çevirisi), yer tutucular kutusuna sığar; telefon, en dar
 *   telefon, küçük kasa bilgisayarı ve bilgisayarda.
 * - Ödeme penceresi şubenin dilinde (KS08; `odemeIngilizce`, akış koşusunda da): seçimsiz kasada tutar, kalem seçimi, kart,
 *   alınan ödemeler ve iptal sorusu, nakit ve M-Pesa İngilizce, Türkçe yok; ödeme istekleri bugünkü gövdeyle.
 * - Yönetim › Ürünler şubenin dilinde (KS25; `yonetimIngilizce`, akış koşusunda da): seçimsiz cihazda müdür listeyi
 *   (kabuk ve kenar çubuğu dahil), süzgeçleri, sayacı, boş aramayı, ürünün çekmecesini, kayıt bildirimini ve yeni ürünün boş
 *   alan uyarısını İngilizce görür; 320 px telefon ve bilgisayar.
 * - Kasa ekranı şubenin dilinde (KS11; `kasaIngilizce`, akış koşusunda da): seçimsiz cihazda açık gün, harcama, teslim ve
 *   kasaya giriş pencereleri, açılış nakdini düzelt, kasayı devret, dünden kalan gün, Günü aç (önerilen tutar tuş takımına
 *   şubenin parasıyla yazılır), sayımsız kapanan gün, bugünün gün sonu alındı kartı ve geçmiş günler İngilizce; kör kasiyer
 *   ve patron, telefon, en dar telefon, bilgisayar ve dokunmatik kasa bilgisayarı.
 * - Gün sonu akışı şubenin dilinde (KS12; `gunSonuIngilizce`, akış koşusunda da): seçimsiz cihazda açık satışlar (satışın
 *   adı ve elle kapatma nedeni İngilizce) ve Hepsini kapat onayı, Kasayı say (banknot sayacının tutarı tuş takımına şubenin
 *   parasıyla yazılır), Devredecek nakit (Banka "Bank"), Günü kapat özeti ve sayımsız kapanış İngilizce; gün kapatılmaz.
 * - Z ekranı ve gün sonu özeti şubenin dilinde (KS13; `zEkraniIngilizce`, akış koşusunda da): seçimsiz cihazda ara rapor
 *   (X), gün sonunun hareket bölümü, sonuç özeti ve ayrıntılı Z raporu İngilizce; mağazada "Yazarkasadan geçmeyen" ve
 *   "hazırlandıktan sonra" yok, Banka'ya teslim "Bank"; patron ve kör kasiyer, 320 px telefon dahil. Gün kapanmaz.
 * - Siparişler ve bugünün iadesi şubenin dilinde (KS14; `siparislerIngilizce`, akış koşusunda da): seçimsiz cihazda İade
 *   aramasında bugünün fişi "Today’s receipts" listesinde, satırı Siparişler › Closed'u fişin dökümüyle açar; döküm, kalem
 *   iadesi (müdür PIN'iyle), satışın iptali ve Açık sekmesi İngilizce; telefon, en dar telefon, bilgisayar, dokunmatik kasa
 *   bilgisayarı.
 *
 * - Müşteri ekranı (KS17; `musteriEkraniAkisi`, akış koşusunda da): kasiyerin cihazı Türkçe seçili; 320 px telefonda ve
 *   bilgisayarda İşlemler › Müşteri ekranı'ndan yansıtma açılır, "Kasa 2" seçilir. Oturumsuz ikinci cihazda
 *   (`/musteri-ekrani?ekran=kasa-2`) ekran şubenin dilinde: "Your order", satışın adı ("Sale #…"), ürün, adet ve şilinli tutar;
 *   yansıtma kapatılınca ekran karşılamaya döner, açılınca aynı satışta yeniden yansır; ödeme sonrası durumu "Payment received".
 *   Türkçe taramada pencere (`musteri-ekrani`) bütün satış görünümlerinde gezilir.
 *
 * - Öbür renk ve ebatlar (KS16; `grupAkisi`, akış koşusunda da): seçimsiz (İngilizce) kasada 320 px telefonda ve bilgisayarda
 *   grup kodu olan satırın penceresinden "Other colours and sizes"; grubun satışta görünen ürünleri niteliği, stok kodu ve
 *   fiyatıyla, tek istekle; seçilen ürün satışa eklenir, satırdaki ürün seçilirse adedi artar; grupsuz üründe düğme yok.
 *
 * - Fiyatı girilmemiş ürün (T04; `fiyatsizAkisi`, akış koşusunda da): art arda on okutmanın üçüncüsü fiyatsızken pencere açılır,
 *   kalan okutmalar sırada bekler ve fiyat kutusuna düşmez (45 ms aralıklı okuyucu dahil), okuyucunun Enter'ı pencereyi ve
 *   yetkili onayını onaylamaz; fiyat ve müdürün PIN'inden sonra hepsi okutuldukları sırayla satırdadır, aynı ürün yeniden
 *   sorulmaz. Vazgeçince hiçbir şey eklenmez, sıradaki öbür ürünler eklenir. Kasiyer ve müdür, iki dil, 320 px telefon,
 *   bilgisayar ve dokunmatik kasa bilgisayarı; satış ödenir, denetim kaydında fiyatı yazan ve onaylayan.
 *
 * - Ürünün son bilinen yeri (docs/03 §4e `raf`; `sonYeriAkisi`, akış koşusunda da): telefon (320), tablet, yatay tablet ve
 *   koyu bilgisayar, iki dilde. Aramada özetin altında, okutulan satırın penceresinde, etiket aramasında ve Yönetim ›
 *   Stok'un ürün penceresinde; 120 harflik yer kırılır, fiyat satırda kalır, dokununca ürün eklenir, odak aramada kalır;
 *   yeri bilinmeyen üründe satırı yok.
 *
 * - Satışa müşteri (KS15; `musteriAkisi`, akış koşusunda da): seçimsiz (İngilizce) kasada 320 px telefonda ve bilgisayarda
 *   İşlemler › Choose customer; pencere, yeni müşteri formu, boş alanın iletisi, kayıtlı telefonun reddi ve bağlı müşterinin
 *   kartı İngilizce, Türkçe ve damga kartı yok; müşteri tek PATCH isteğiyle (`customerId`) bağlanır, adı başlıkta ve satışın
 *   İngilizce fişinde ("Customer: …"; ayar kapalıyken de); kaldırılınca başlıktan düşer. Türkçe taramada pencere (`musteri`)
 *   bütün satış görünümlerinde gezilir.
 *
 * - Mağazanın bir günü uçtan uca (KS30, KP-25b; `magazaninGunu`, akış koşusunda da, akışların sonuncusu): seçimsiz cihazda
 *   patron günü Kasa'dan açar, satış ekranında okutup nakitle satar, gün sonunu üç adımda alıp günü kapatır; basılan Z fişi
 *   ve teslim fişi şubenin dilinde (`lang="en"`). Ertesi gün dünkü satış İade'de fiş koduyla bulunup nakitle iade edilir;
 *   beklenen nakit iade tutarı kadar düşer.
 *
 * - Raporlar, Genel bakış ve Patron ekranı şubenin dilinde (KS36; `raporlarIngilizce`, akış koşusunda da): seçimsiz cihazda
 *   patron dört görünümde (telefon, bilgisayar, koyu telefon, koyu) Patron ekranını, Genel bakışı, Raporlar'ın Ciro'sunu ve
 *   mağazada açık sekmelerini (Ürünler, Saatlik, Adisyonlar, İptal ve indirim, Personel, aktarım) İngilizce görür: sayfanın
 *   dili `en`, görünen metinde, erişilebilir adlarda ve ipuçlarında Türkçe harf ve sözcük yok (veri ayıklanır: kişi, ürün,
 *   kategori ve ödeme türü adları); kafe sözü, taşma ve 44 px kuralı da. Bu ekranlar Türkçe taramada gezilmez: "adisyon"
 *   KP-15 listesinden düşer, Türkçe metinleri önceki sürümle bayt bayt aynı (birim testleri ve aynılık koşusu).
 *
 * - Denetim kaydı, Ağ ve uzaktan erişim, Hata kaydı, Bağlantı bilgileri ve komut paleti şubenin dilinde (KS37;
 *   `yonetimKalanIngilizce`, akış koşusunda da): seçimsiz cihazda patron dört görünümde bu ekranları ve Ağ ekranının üstünde
 *   açılan komut paletini (Ctrl+K) İngilizce görür; denetimler KS36'nınkiler. Denetim kaydının satırları da
 *   çevrilir. Sunucunun yazdığı veri ayıklanır: ağ bilgisi, hata kaydının satırları, şube
 *   kurulumunun hatası, şube adı ve Merkez uyarısı, buluttan çekimin hatası, kişi ve ürün adları. Bu ekranlar Türkçe
 *   taramada gezilmez.
 *
 * - Etiket bas (`etiketAkisi`, akış koşusunda da): İşlemler › Print labels, okutma, ürün etiketi ya da indirim etiketi,
 *   önizleme, deneme yazıcısına giden baytlar ve baskı sürerken okutma; 320 px telefon ve bilgisayar, İngilizce. 38 indirimli
 *   ürünle uzun liste. Müdürün deneme etiketi.
 *   Raftaki etiketler (`etiketRafi`): fiyatı değişen, indirim etiketi rafta olan ve indirimi biten ürünlerin listeleri.
 *   Belgeden etiket (`etiketStoktan`): Yönetim › Stok'taki mal kabulün "Print labels"ı, gelen ve satış alanındaki adet kadar,
 *   elle yazılan sayının kalması; kasiyer ne seçimi ne sayıyı görür.
 *   Etikette nelerin yazacağı ayrı kasada (`etiketIcerigi`): örnek, anahtarlar, resimle aynı baskı; iki dilde.
 *   ZPL konuşan deneme yazıcısıyla ayrı kasada (`etiketZebra`): hizalama, okutup basma, etiketin kendi boyu, yetkisize yazan neden.
 *   Kâğıdı biten Zebra'yla (`etiketBekleme`): neden yazar, rulo takılınca sürer, fiyatı değişen silinir.
 *   Çözünürlüğünü söylemeyen yazıcıyla (`etiketCozunurluk`): iş önce beklenir, deneme etiketi sorulur, 300 dpi basılır.
 *
 * Türkiye taraması (e2e/run.mjs 1) bundan etkilenmez. Görüntüler e2e/out/perakende-*.png.
 */
import Database from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tsImport } from 'tsx/esm/api';
import { z } from 'zod';
import { fisGorselindenCoz } from './barkod-coz.mjs';
import { freePort, okut, openContext as baglamAc, overflowReport, PINS, ROOT, settle, smallTargets, startServer, SWEEP_VIEWPORTS } from './lib.mjs';

const PROFIL = { v: 1, ulke: 'KE', isTuru: 'perakende', sektor: 'ev_yasam', paraBirimi: 'KES', yerel: 'en-KE', kesir: 0, dil: 'en', vergi: { varsayilan: 'B', kodlar: [{ kod: 'B', oran: 16 }, { kod: 'C', oran: 0 }, { kod: 'A', oran: 0, muaf: true }] }, ozellikler: ['barkod', 'mobilpara', 'stok', 'iade', 'etiket'] };
/**
 * Bu betiğin ekranları cihazda Türkçe seçilmiş gibi açılır: şubenin dili İngilizce, seçimsiz cihaz şubenin dilinde açılır
 * (KS04), denetimler Türkçe metinlerle yazıldı. İngilizce kasa `{ dil: 'en' }`, seçimsiz cihaz `{}` ile açar (`ekranDili`)
 */
const openContext = (browser, viewport, token, secenek = { dil: 'tr' }) => baglamAc(browser, viewport, token, secenek);

/** Telefon ve bilgisayar, açık ve koyu tema */
const GORUNUMLER = ['telefon', 'bilgisayar', 'koyu-telefon', 'koyu'];

/** Mağazada kapalı ekranlar (shared/profil-ekranlari.ts PROFIL_EKRANLARI; perakende + KE) */
const KAPALI = ['/masalar', '/mutfak', '/rezervasyon', '/cihaz', '/yonetim/masa-plani', '/yonetim/secenekler', '/yonetim/mal-girisi', '/yonetim/yazarkasa', '/yonetim/platformlar'];

/**
 * Kafe sözlüğü: sözcük başında; "bar" yalnız tek başına ya da ekiyle ("Barkod", "Barista" değil), "masa" masaüstü değil,
 * "süt" sütun değil; kafe, karaoke ve şeker (seçenek örnekleri) de.
 * "adisyon" satış belgesinin adıdır: satış sözlüğü KP-15'in çeviri sözlüğüyle değişir, her yerde raporlanır
 */
const KAFE_SOZU = /(?<![\p{L}\d])(?:masa(?!üst)|adisyon|garson|mutfak|kafe|karaoke|şeker|süt(?!un))\p{L}*|(?<![\p{L}\d])bar(?:a|da|dan|ın|ı|lar)?(?![\p{L}\d])/giu;
const SATIS_SOZU = /^adisyon/u;
/** Satış ekranında (mağazada çağrı ekranı yok) kafenin çağrı ekranı sözü de sorundur */
const CAGRI_SOZU = /çağrı ekran\p{L}*/giu;

/** Satış ekranlarının ek görünümleri (KP-15a): 320 px telefon, küçük ve dokunmatik kasa bilgisayarı; yalnız kasiyer */
const SATIS_GORUNUMLERI = ['kucuk-telefon', 'kucuk-pc', 'dokunmatik-pc'];

/**
 * İngilizce seçiliyken Mağaza bilgileri bölümünde ve liste satırında kalmaması gereken Türkçe: Türkçe harf ya da bölümün
 * Türkçe sözcükleri (shared/dil/tr.ts `magazaUrun.*`, `satisBirimi.*`)
 */
const TURKCE = /[çğıöşüÇĞİÖŞÜ]|(?<![\p{L}\d])(?:mağaza|barkod|stok|grup|kodu|satış|birimi|seçilmedi|liste|fiyatı|nitelik\p{L}*|ekle|sil|değer|ad|ör|adet|çift|takım|paket|kısa|yerel|siteden|panelden|paneli|üstü|indirim|yok|renk|bej)(?![\p{L}\d])/iu;

const state = (path, name, act) => ({ path, name, act });
const sinif = (entry, s) => (typeof entry === 'string' ? { path: entry, sinif: s } : { ...entry, sinif: s });

/** Ödeme penceresi (satış ekranının "Ödeme al"ı, KP-15a) */
const odeme = state('@satis', 'odeme', async (page) => {
  await page.getByRole('button', { name: 'Ödeme al', exact: true }).first().click({ timeout: 5000 });
  await page.getByRole('dialog', { name: /^Ödeme · / }).waitFor({ timeout: 5000 });
});

/**
 * Ödeme penceresinde M-Pesa (KP-18): tür seçilince odak "M-Pesa kodu" alanında (okuyucu doğrudan yazar); kod yazılmadan
 * ödeme düğmesi "İşlem kodunu yazın" der, kısa kod biçim iletisiyle, doğru kod (küçük harfle ve boşlukla da) ödemeyi açar
 */
const odemeMpesa = state('@satis', 'odeme-mpesa', async (page) => {
  await odeme.act(page);
  const d = page.getByRole('dialog', { name: /^Ödeme · / });
  await d.getByRole('button', { name: /M-Pesa/ }).first().click({ timeout: 5000 });
  const alan = d.getByRole('textbox', { name: 'M-Pesa kodu' });
  await alan.waitFor({ timeout: 5000 });
  await until(() => alan.evaluate((el) => el === document.activeElement), 3000, 'odak M-Pesa kodu alanına gelmedi');
  await d.getByRole('button', { name: 'İşlem kodunu yazın' }).waitFor({ timeout: 5000 });
  await alan.fill('slk4h7', { timeout: 5000 });
  await alan.blur();
  await d.getByText('M-Pesa kodu 10 harf ve rakamdan oluşur (ör. SLK4H7Q2XY)').first().waitFor({ timeout: 5000 });
  await alan.fill('slk4h7 q2xy', { timeout: 5000 });
  await d.getByRole('button', { name: /M-Pesa al$/ }).waitFor({ timeout: 5000 });
});

/** Satışın İşlemler menüsü (masa taşıma, hesap bölme, kişi sayısı ve ciro dışı kapanış yok) */
const islemler = state('@satis', 'islemler', async (page) => {
  await page.getByRole('button', { name: 'İşlemler', exact: true }).first().click({ timeout: 5000 });
  await page.getByRole('dialog', { name: 'İşlemler' }).waitFor({ timeout: 5000 });
});

/** Etiket bas: indirimdekiler listede, indirim etiketi seçili, önizleme ve yazıcının ayarı açık */
const etiketDolu = state('/etiket', 'indirimdekiler', async (page) => {
  await page.getByRole('button', { name: 'İndirimdekiler', exact: true }).click({ timeout: 5000 });
  await page.getByText(/^\d+ ürün indirimde\./).waitFor({ timeout: 5000 });
  if ((await page.locator('[data-etiket-onizleme]').count()) !== 2) throw new Error('etiket seçilmeden iki etiket önizlenmiyor');
  await page.getByRole('button', { name: 'İndirim etiketi', exact: true }).click({ timeout: 5000 });
  await page.locator('[data-etiket-onizleme="indirim"]').waitFor({ timeout: 5000 });
  await page.locator('[data-etiket-onizleme="urun"]').waitFor({ state: 'hidden', timeout: 5000 });
  const ayar = page.getByText('Yazıcı ayarı', { exact: true });
  if (await ayar.count()) await ayar.click({ timeout: 5000 });
});
const etiketKategori = state('/etiket', 'kategoriler', async (page) => {
  await page.getByRole('button', { name: 'Kategoriden', exact: true }).click({ timeout: 5000 });
  await page.getByRole('dialog', { name: 'Kategori seçin' }).waitFor({ timeout: 5000 });
});

/** İşlemler › Müşteri seç (KS15): müşteri penceresi; damga kartı ve "adisyon" sözü yok */
const musteriSec = state('@satis', 'musteri', async (page) => {
  await islemler.act(page);
  await page.getByRole('dialog', { name: 'İşlemler' }).getByRole('button', { name: /^Müşteri seç/ }).click({ timeout: 5000 });
  await page.getByRole('dialog', { name: 'Müşteri', exact: true }).waitFor({ timeout: 5000 });
});

/** Denemenin kasası yalnız kendini dinler, ağ adresi yoktur: tabletin adresi ve karekodu görünsün diye uydurma adres */
const AG_ADRESI = '192.168.1.10:4000';
const agAdresiVer = (page) => page.route('**/api/ag/adres', (route) => route.fulfill({ json: { url: `http://${AG_ADRESI}`, degisim: null } }));

/**
 * İşlemler › Müşteri ekranı (KS17): yansıtma açık, "Kasa 2" seçili; mağaza sözüyle ("adisyon" yok). Tercih cihazda kalır,
 * tarama bağlamı kapanınca gider. Uydurma ağ adresi sonraki ekrana geçince bırakılır
 */
const musteriEkraniPenceresi = state('@satis', 'musteri-ekrani', async (page) => {
  await agAdresiVer(page);
  await page.reload({ waitUntil: 'domcontentloaded' });
  page.once('framenavigated', () => void page.unroute('**/api/ag/adres').catch(() => undefined));
  await islemler.act(page);
  await page.getByRole('dialog', { name: 'İşlemler' }).getByRole('button', { name: /^Müşteri ekranı/ }).click({ timeout: 5000 });
  const d = page.getByRole('dialog', { name: 'Müşteri ekranı', exact: true });
  const anahtar = d.getByRole('switch');
  if ((await anahtar.getAttribute('aria-checked', { timeout: 5000 })) !== 'true') await anahtar.click({ timeout: 5000 });
  await d.getByRole('group', { name: 'Hangi müşteri ekranı' }).getByRole('button', { name: 'Kasa 2', exact: true }).click({ timeout: 5000 });
  await d.getByText(AG_ADRESI).and(d.getByText('?ekran=kasa-2')).waitFor({ timeout: 5000 });
});

/**
 * Satır › Öbür renk ve ebatlar (KS16): grubun penceresi. Taramanın kataloğunda grubun tek ürünü var; pencere dolu taransın
 * diye grup ucunun yanıtı bu durumda örnek üç ürünle verilir (uzun adlı ve Tükendi olan dahil, fazlası notuyla), sonra
 * gerçeğine döner. Hiçbir ürün seçilmez
 */
const grupSecenekleri = state('@satis', 'grup', async (page) => {
  const nitelik = (renk, ebat) => [{ name: 'Colour', value: renk }, { name: 'Size', value: ebat }];
  const ornek = (id, name, price, renk, ebat, sku, active = true) => ({ id, name, price, kdvRate: 16, active, hidden: false, sku, groupCode: 'PIL-COTTON', attributes: nitelik(renk, ebat), optionGroupIds: [] });
  const products = [
    ornek('ornek-1', 'Cotton Pillow Grey', 199_000, 'Grey', '50x70', 'PIL-GRY-5070'),
    ornek('ornek-2', 'Cotton Pillow White Extra Firm Orthopaedic Support Edition', 1_249_000, 'White', '70x70', 'PIL-WHT-7070-XF'),
    ornek('ornek-3', 'Cotton Pillow Charcoal', 199_000, 'Charcoal', '50x70', 'PIL-CHR-5070', false),
  ];
  await page.route('**/api/urunler/grup?*', (route) => route.fulfill({ json: { products, more: true } }));
  try {
    await page.locator('[data-satir]').filter({ hasText: 'Cotton Pillow' }).getByRole('button').first().click({ timeout: 5000 });
    await page.getByRole('button', { name: /^Öbür renk ve ebatlar/ }).click({ timeout: 5000 });
    const d = page.getByRole('dialog', { name: 'Öbür renk ve ebatlar', exact: true });
    await d.getByRole('list', { name: 'Öbür renk ve ebatlar' }).getByRole('button').nth(2).waitFor({ timeout: 8000 });
    await d.getByText('Daha fazlası var: ürünü arayın', { exact: true }).waitFor({ timeout: 5000 });
  } finally {
    await page.unroute('**/api/urunler/grup?*');
  }
});

/** Ürünler'de kategori seçimi: kategori çubuğu (renk, istasyon, görünürlük) */
const kategori = state('/yonetim/menu', 'kategori', async (page) => {
  await page.getByRole('combobox', { name: 'Kategori' }).selectOption({ label: 'Bedding' }, { timeout: 5000 });
  await page.getByText('POS’ta göster').first().waitFor({ timeout: 5000 });
});

/**
 * Ürün çekmecesi (var olan ürün ve yeni yerel ürün). Mağaza bilgileri bölümü (KP-13): var olan üründe dolu (barkod, stok
 * kodu, grup kodu, iki nitelik, satış birimi, liste fiyatı); yeni üründe bir nitelik satırı eklenir. Bölüm görünür olana
 * dek kaydırılır: taşma ve 44 px denetimi nitelik satırlarını da görür
 */
const urun = state('@urun', 'urun', async (page) => {
  const d = page.getByRole('dialog', { name: 'Cotton Pillow ayrıntısı' });
  await d.waitFor({ timeout: 5000 });
  await d.getByRole('heading', { name: 'Mağaza bilgileri' }).waitFor({ timeout: 5000 });
  const deger = d.getByRole('textbox', { name: '2. nitelik değeri' });
  if ((await deger.inputValue({ timeout: 5000 })) !== '50x70') throw new Error('nitelik satırı dolu gelmedi');
  if ((await d.getByRole('textbox', { name: 'Stok kodu' }).inputValue()) !== 'PIL-WHT-5070') throw new Error('stok kodu dolu gelmedi');
  await d.getByRole('button', { name: '2. niteliği sil' }).scrollIntoViewIfNeeded({ timeout: 5000 });
});
const yeniUrun = state('/yonetim/menu?urun=yeni', 'yeni-urun', async (page) => {
  const d = page.getByRole('dialog', { name: 'Yeni yerel ürün' });
  await d.waitFor({ timeout: 5000 });
  await d.getByRole('button', { name: 'Nitelik ekle' }).click({ timeout: 5000 });
  await d.getByRole('textbox', { name: '1. nitelik adı' }).fill('Colour', { timeout: 5000 });
  await d.getByRole('button', { name: '1. niteliği sil' }).scrollIntoViewIfNeeded({ timeout: 5000 });
});
/** Ürün listesinde barkodla arama: satırın ikincil satırında stok kodu ve nitelik özeti (KP-13) */
const urunArama = state('/yonetim/menu', 'urun-arama', async (page) => {
  await page.getByRole('searchbox', { name: 'Ürün ara' }).fill('6001234500012', { timeout: 5000 });
  // Telefonda tablo gizli, kart görünür: görünen kopya beklenir
  await page.getByText('PIL-WHT-5070 · White · 50x70', { exact: false }).filter({ visible: true }).first().waitFor({ timeout: 5000 });
  if (await page.getByText('Duvet Cover Set King').filter({ visible: true }).count()) throw new Error('barkod araması öbür ürünleri süzmedi');
});

/**
 * Yönetim › Stok (KP-16a): okuyucu barkodu arama alanına yazıp Enter basar; tam eşleşen ürünün hareket geçmişi açılır.
 * Yastık kapanan satışta 2 adet düştü: bakiye eksi, geçmişte bir satış satırı
 */
const stokOkut = state('/yonetim/stok', 'okutma', async (page) => {
  const ara = page.getByRole('searchbox', { name: 'Stokta ara' });
  await ara.fill('6001234500012', { timeout: 5000 });
  await ara.press('Enter');
  const d = page.getByRole('dialog', { name: 'Hareket geçmişi' });
  await d.waitFor({ timeout: 5000 });
  await d.getByText('Cotton Pillow', { exact: true }).waitFor({ timeout: 5000 });
  // Geçmiş başlıktan sonra yüklenir: önce satır beklenir, sonra tek olduğu denetlenir
  await d.getByText('−2', { exact: true }).first().waitFor({ timeout: 10_000 }).catch(() => undefined);
  if ((await d.getByText('−2', { exact: true }).count()) !== 1) throw new Error('satış hareketi (−2) görünmedi');
});
/** Stokta eşleşmeyen arama: boş durum ve "Aramayı temizle" */
const stokBos = state('/yonetim/stok', 'arama-bos', async (page) => {
  await page.getByRole('searchbox', { name: 'Stokta ara' }).fill('zzz-yok', { timeout: 5000 });
  await page.getByRole('button', { name: 'Aramayı temizle' }).waitFor({ timeout: 5000 });
});

/**
 * Yönetim › Stok › Biten: durum sekmesi seçili; liste sunucuda süzülür (taramada çoğu kez boş: "Tümünü göster"li boş durum
 * ya da yastık)
 */
const stokBiten = state('/yonetim/stok', 'biten', async (page) => {
  const sekmeler = page.getByRole('tablist', { name: 'Stok durumu' });
  await sekmeler.getByRole('tab', { name: 'Biten', exact: true }).click({ timeout: 5000 });
  await sekmeler.getByRole('tab', { name: 'Biten', exact: true, selected: true }).waitFor({ timeout: 5000 });
  await page.getByText(/ürün bulundu$|^Biten ürün yok$/).first().waitFor({ timeout: 5000 });
});

/** Yönetim › Stok › Az kalan: sınır alanı görünür, 9 yazılır (cihazın tercihi; tarama bağlamı kapanınca gider) */
const stokAzKalan = state('/yonetim/stok', 'az-kalan', async (page) => {
  await page.getByRole('tablist', { name: 'Stok durumu' }).getByRole('tab', { name: 'Az kalan', exact: true }).click({ timeout: 5000 });
  const sinir = page.getByRole('textbox', { name: 'Az kalan sınırı' });
  await sinir.fill('9', { timeout: 5000 });
  await sinir.blur();
  await page.getByText(/ürün bulundu$|^9 ya da daha az kalan ürün yok$/).first().waitFor({ timeout: 5000 });
});

/**
 * Yönetim › Stok › Az kalan, panelden eşiği gelen ürün varken: sınırın altında kısa cümle. Taramanın kataloğunda böyle ürün
 * yok; listenin yanıtına yalnız panelin işareti eklenir, sonra gerçeğine döner
 */
const stokAzKalanPanel = state('/yonetim/stok', 'az-kalan-panel', async (page) => {
  const yol = /\/api\/stock\?.*durum=az/;
  await page.route(yol, async (route) => {
    const r = await route.fetch();
    await route.fulfill({ response: r, json: { ...(await r.json()), panelEsigi: true } });
  });
  try {
    await page.getByRole('tablist', { name: 'Stok durumu' }).getByRole('tab', { name: 'Az kalan', exact: true }).click({ timeout: 5000 });
    await page.getByText('Asil yönetim panelinde ürüne ya da mağazaya verilen sınır geçerlidir; bu sayı yalnız sınırı olmayan ürünler için', { exact: true }).waitFor({ timeout: 8000 });
    await page.getByText(/ürün bulundu$|^Az kalan ürün yok$/).first().waitFor({ timeout: 5000 });
  } finally {
    await page.unroute(yol);
  }
});

/**
 * Yönetim › Stok › Panelden gelen belgeler (KP-16b): kart (bağlantı sorusu taramanın ortasında gelir; önce "göndermiyor"
 * notu, sonra uygulanan ve bekleyen belge)
 */
const stokBelgeleri = state('/yonetim/stok', 'belgeler', async (page) => {
  const baslik = page.getByRole('heading', { name: 'Panelden gelen belgeler' });
  await baslik.scrollIntoViewIfNeeded({ timeout: 5000 });
  await page.getByRole('button', { name: 'Panelden belgeleri al' }).waitFor({ timeout: 5000 });
});

/**
 * Panelin okutma gönderimi şeması (kopya; Asil yönetim paneli src/lib/perakende/stok-kasa.ts `olaylarSemasi` ve
 * src/lib/perakende/stok-belgesi.ts `okutmaSemasi`; birim testteki kopyanın aynısı, tests/stok-belgesi-olay.test.ts). `v`
 * konuşulan seviye: panel 1 … kendi seviyesini kabul eder (`seviyeGecerli`; seviye 3'te 1 … 3)
 */
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PANEL_KIMLIK = z.number().int().min(1).max(2_147_483_647);
const KASA_OLAYI = z
  .object({
    id: z.string().regex(UUID_RE),
    perakendeId: PANEL_KIMLIK.nullish(),
    barkod: z.string().max(80).nullish(),
    adet: z
      .number()
      .int()
      .min(-100_000)
      .max(100_000)
      .refine((v) => v !== 0),
    geriAlinan: z.string().regex(UUID_RE).nullish(),
    bolum: z.string().max(40).nullish(),
    kisi: z.string().max(60).nullish(),
    zaman: z.iso.datetime({ offset: true }),
  })
  .strict()
  .refine((o) => o.perakendeId != null || o.barkod != null)
  .refine((o) => o.adet > 0 || !!o.geriAlinan);
const OLAYLAR_SEMASI = z
  .object({
    v: z.number().int().min(1).max(3),
    sube: z.string(),
    kasa: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/),
    belge: PANEL_KIMLIK,
    gonderim: z.iso.datetime({ offset: true }),
    olaylar: z.array(KASA_OLAYI).min(1).max(200),
  })
  .strict();

/**
 * Panelin stok özeti şeması (kopya; Asil yönetim paneli src/lib/perakende/stok-kasa.ts `ozetSemasi`, `an` için
 * src/lib/perakende/stok-belgesi.ts `anMakul`; birim testteki kopyanın aynısı, tests/stok-ozeti.test.ts). Seviye 3 (iç
 * depolar): `v` 1 … 3; `depoBakiyeleri` yalnız `v` 3 ve üstünde
 */
const OZET_SEMASI = z
  .object({
    v: z.number().int().min(1).max(3),
    sube: z.string(),
    kasa: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/),
    anahtar: z.string().regex(/^[A-Za-z0-9_-]{8,80}$/),
    egitim: z.boolean(),
    an: z.iso.datetime({ offset: true }).refine((v) => {
      const y = new Date(v).getUTCFullYear();
      return y >= 2000 && y <= 2100;
    }),
    neden: z.enum(['gun_sonu', 'belge', 'deneme_bitti']),
    gun: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .nullish(),
    bakiyeler: z.array(z.tuple([PANEL_KIMLIK, z.number().finite()])).max(100_000),
    depoBakiyeleri: z
      .array(z.tuple([PANEL_KIMLIK, PANEL_KIMLIK, z.number().finite()]))
      .max(100_000)
      .optional(),
    disarida: z.number().int().min(0).max(2_147_483_647).optional(),
  })
  .strict()
  .refine((o) => o.v >= 3 || o.depoBakiyeleri === undefined, { path: ['depoBakiyeleri'] });

/**
 * Panelin uygulandı bildirimi şeması (kopya; Asil yönetim paneli src/lib/perakende/stok-kasa.ts `uygulandiSemasi`; birim
 * testteki kopyanın aynısı, tests/stok-belgesi-depo.test.ts). Seviye 3: `depoBakiyeleri` yalnız `v` 3 ve üstünde
 */
const TAM_SAYI_32 = z.number().int().min(-2_147_483_648).max(2_147_483_647);
const UYGULANDI_SEMASI = z
  .object({
    v: z.number().int().min(1).max(3),
    sube: z.string(),
    kasa: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/),
    anahtar: z.string().regex(/^[A-Za-z0-9_-]{8,80}$/),
    egitim: z.boolean(),
    belge: PANEL_KIMLIK,
    surum: PANEL_KIMLIK,
    an: z.iso.datetime({ offset: true }),
    uygulanan: z.array(z.tuple([PANEL_KIMLIK, TAM_SAYI_32])),
    uygulanmayan: z.array(z.tuple([PANEL_KIMLIK, z.enum(['urun_yok', 'hizmet'])])).optional(),
    bakiyeler: z.array(z.tuple([PANEL_KIMLIK, z.number().finite()])).optional(),
    depoBakiyeleri: z
      .array(z.tuple([PANEL_KIMLIK, PANEL_KIMLIK, z.number().finite()]))
      .max(24_000)
      .optional(),
  })
  .strict()
  .refine((o) => o.v >= 3 || o.depoBakiyeleri === undefined, { path: ['depoBakiyeleri'] });

/** Sahte panelin iç deposu (stok sözleşmesi seviye 3): adı İngilizce taramada Türkçe sayılmaz */
const DEPO = { id: 1, ad: 'Back store' };

/**
 * Stok özeti (KP-24) sahte panele gitti mi: verilen nedenle (ve gün sonunda o günle) en az bir özet, bütün özet gövdeleri
 * panelin şemasına uyar, `an` panelin saatinden ileri değil, şube kasanınki. Kuyrukta tek özet: aynı tetik ikinci özet
 * doğurmaz (`en cok`)
 */
async function stokOzetiDenetimi(fake, failures, neden, { gun, enCok } = {}) {
  const where = `perakende · stok özeti (${neden})`;
  try {
    const uyan = () => fake.ozetGovdeleri.filter((g) => g.neden === neden && (gun === undefined || g.gun === gun));
    await until(async () => uyan().length > 0, 30_000, `özet panele gitmedi (panelin gördüğü: ${fake.seen.filter((s) => s.includes('/stok/')).join(', ')})`);
    for (const h of fake.ozetHatalari) failures.push(`${where}: gövde panelin şemasına uymuyor: ${h}`);
    const g = uyan().at(-1);
    if (g.sube !== 'westlands') failures.push(`${where}: şube ${g.sube}`);
    if (Date.parse(g.an) > Date.now() + 60_000) failures.push(`${where}: an ileri: ${g.an}`);
    if (!Array.isArray(g.bakiyeler) || typeof g.disarida !== 'number' || g.disarida < 1) failures.push(`${where}: bakiyeler ya da dışarıda sayısı beklenen gibi değil: ${JSON.stringify({ bakiyeler: g.bakiyeler?.length, disarida: g.disarida })}`);
    if (enCok !== undefined && uyan().length > enCok) failures.push(`${where}: ${uyan().length} özet gitti (en çok ${enCok} beklenirdi)`);
  } catch (e) {
    failures.push(`${where}: ${String(e?.message ?? e).split('\n')[0]}`);
  }
}

/**
 * Panelde açık belgeye kasadan okutma penceresi (KP-55): "Okut" pencereyi açar. Açık belge bağlantı sorusuyla gelir: ilk
 * görünümde beklenir
 */
const stokMalKabul = state('/yonetim/stok', 'mal-kabul', async (page) => {
  const okutDugmesi = page.getByRole('button', { name: 'Okut: Mal kabul #7', exact: true });
  await okutDugmesi.waitFor({ timeout: 90_000 });
  await okutDugmesi.click();
  const d = page.getByRole('dialog', { name: 'Mal kabul okutması' });
  await d.waitFor({ timeout: 5000 });
  // Tarama kasası deneme modunda: pencere okutmanın kapalı olduğunu söyler (okutma `malKabulAkisi`'nde, deneme kapalıyken)
  await d.getByText(/^Kasa deneme modunda/).waitFor({ timeout: 5000 });
});

/**
 * Yönetim › Stok › Yer (iç depolar; stok sözleşmesi seviye 3): panelin deposu bağlantı sorusundan sonraki belge çekimiyle
 * gelir (ilk görünümde beklenir). "Yer"de depo seçilince liste deponun adediyle gelir (yastık 7: 12 mal kabul, 5 transfer);
 * hareket geçmişinin başında yerlere dağılım, satırlarda depo transferi ve hareketin yeri
 */
const stokYer = state('/yonetim/stok', 'yer', async (page) => {
  const yer = page.getByRole('combobox', { name: 'Yer', exact: true });
  await yer.waitFor({ timeout: 90_000 });
  const secenekler = (await yer.locator('option').allTextContents()).map((x) => x.trim());
  if (secenekler.join('|') !== `Tümü|Mağaza|${DEPO.ad}`) throw new Error(`yer seçenekleri: ${secenekler.join(', ')}`);
  await yer.selectOption({ label: DEPO.ad });
  await page.getByText('1 ürün', { exact: true }).waitFor({ timeout: 8000 });
  const satir = page.getByRole('button', { name: /Cotton Pillow/ }).first();
  await satir.getByText('7', { exact: true }).waitFor({ timeout: 5000 });
  await satir.click();
  const d = page.getByRole('dialog', { name: 'Hareket geçmişi' });
  await d.getByText('Yerlere göre', { exact: true }).waitFor({ timeout: 8000 });
  await d.getByText(`Mağaza 13 · ${DEPO.ad} 7`, { exact: true }).waitFor({ timeout: 5000 });
  if ((await d.getByText('Depo transferi', { exact: true }).count()) !== 2) throw new Error('depo transferinin iki hareketi görünmedi');
  await d.getByText(`Yer: ${DEPO.ad}`, { exact: true }).first().waitFor({ timeout: 5000 });
});

/**
 * "Eksik stok belgelerini geri getir": sahte panel seviye 3 konuşur, pencere işlemin henüz açılmadığını söyler. Açık hâlin
 * ekranları sahte yanıtla: hiçbir belge seçili gelmez, bilinenler satırda yazar; adetler bu arada değişmişse önizleme
 * reddedilir, işaretler kalır; önizleme her ürünü şimdiki ve sonraki adediyle yazar, raftakiyle karşılaştırıldı denmeden geri
 * getirilmez (geri getirmenin kendisi tests/stok-geri-getir.test.ts'te)
 */
const EKSIK_BELGE = { tur: 'mal_kabul', egitim: true, durum: 'hazir', yerler: [null], satirlar: [{ name: 'Cotton Pillow 50x70', adet: 12 }], ayni: [], silindi: false, satisEksik: false };
const GERI_LISTESI = {
  acik: true,
  onarim: 1,
  kararsiz: 1,
  onarilamayan: 1,
  belgeler: [
    { ...EKSIK_BELGE, belge: 21, at: Date.parse('2026-12-10T09:00:00Z') },
    {
      ...EKSIK_BELGE, belge: 22, tur: 'transfer', at: Date.parse('2026-12-10T10:00:00Z'), yerler: [null, DEPO.ad], silindi: true, satisEksik: true,
      ayni: [{ belge: 21, tur: 'mal_kabul', at: Date.parse('2026-12-10T09:00:00Z'), eksik: true }, { belge: 31, tur: 'sayim', at: Date.parse('2026-12-12T09:00:00Z'), eksik: false }],
    },
    { ...EKSIK_BELGE, belge: 23, tur: 'sayim', at: Date.parse('2026-12-10T11:00:00Z'), satirlar: Array.from({ length: 12 }, (_, i) => ({ name: `Cotton Pillow ${i + 1}`, adet: i })) },
    { ...EKSIK_BELGE, belge: 24, tur: 'sayim', at: Date.parse('2026-12-10T12:00:00Z'), durum: 'urun_yok', satirlar: [{ name: '6009999999994', adet: 3, yok: true }] },
  ],
};
const GERI_SATIRI = { productId: 'a', name: 'Cotton Pillow 50x70', barcode: '6001234500012', sku: null, depo: null, sifirlandi: false, belirsiz: false };
const GERI_ONIZLEMESI = {
  parmak: 'ornek',
  degisen: 2,
  liste: [
    { ...GERI_SATIRI, once: 13, sonra: 13, belirsiz: true },
    { ...GERI_SATIRI, depo: { id: DEPO.id, name: DEPO.ad }, once: 7, sonra: 19 },
    { ...GERI_SATIRI, productId: 'b', name: 'Cotton Pillow 30x50', once: 4, sonra: 0, sifirlandi: true },
  ],
  onarim: 1,
  panelDisi: [],
};
const GERI_BILINMEZ = 'Kasa, nelerin yeniden girildiğini bilemez. Onaylamadan önce “Sonra” sütununu raftakiyle karşılaştırın';
async function geriGetirPenceresi(page) {
  const ad = 'Eksik stok belgelerini geri getir';
  // Sayfa önceki görünümden kalmış olabilir: ilk açılış kasanın kendi yanıtıyla
  await page.unroute('**/api/stock/geri-getir');
  const dugme = page.getByRole('button', { name: ad, exact: true });
  await dugme.waitFor({ timeout: 90_000 });
  await dugme.click();
  const d = page.getByRole('dialog', { name: ad });
  await d.getByText(/^Bu işlem henüz açılmadı/).waitFor({ timeout: 8000 });
  await d.getByRole('button', { name: 'Kapat', exact: true }).last().click();
  await d.waitFor({ state: 'hidden', timeout: 5000 });
  await page.route('**/api/stock/geri-getir', (route) => route.fulfill({ json: GERI_LISTESI }));
  await page.route('**/api/stock/geri-getir/onizle', (route) => route.fulfill({ json: GERI_ONIZLEMESI }));
  await dugme.click();
  await d.getByRole('checkbox').nth(2).waitFor({ timeout: 5000 });
  const secili = await d.getByRole('checkbox').evaluateAll((l) => l.map((x) => x.checked));
  if (secili.join() !== 'false,false,false') throw new Error(`eksik belge kendiliğinden seçili: ${secili}`);
  return d;
}
const stokGeriListe = state('/yonetim/stok', 'geri-getir', async (page) => {
  const d = await geriGetirPenceresi(page);
  await d.getByText('1 ürün bu kasada bulunamadı: 6009999999994', { exact: true }).waitFor({ timeout: 5000 });
  await d.getByText(GERI_BILINMEZ, { exact: true }).waitFor({ timeout: 5000 });
  await d.getByText(/^Uygulandı: .* · Mağaza → /).waitFor({ timeout: 5000 });
  await d.getByText('Bu ürünlerden yazan öbür belgeler (2)', { exact: true }).waitFor({ timeout: 5000 });
  await d.getByText(/#31 · .* · Kasada$/).waitFor({ timeout: 5000 });
  await d.getByText('Stok, bu belgeden sonra temiz başlangıçta bilerek silindi', { exact: true }).waitFor({ timeout: 5000 });
});
const stokGeriOnizleme = state('/yonetim/stok', 'geri-getir-onizleme', async (page, problems) => {
  const liste = await geriGetirPenceresi(page);
  const onizle = liste.getByRole('button', { name: 'Önizle', exact: true });
  const giden = [];
  await page.route('**/api/stock/geri-getir/onizle', (route) => {
    giden.push(route.request().postDataJSON().belgeler);
    return giden.length === 1 ? route.fulfill({ status: 409, json: { error: 'Belgeler ya da sayılar değişti', code: 'geri_degisti' } }) : route.fulfill({ json: GERI_ONIZLEMESI });
  });
  for (const i of [0, 2]) await liste.getByRole('checkbox').nth(i).check();
  await onizle.click();
  await until(async () => giden.length === 1, 5000, 'önizleme istenmedi');
  await liste.getByRole('checkbox').nth(1).check();
  await onizle.click();
  const d = page.getByRole('dialog', { name: 'Geri gelince değişecekler' });
  await d.getByText(GERI_BILINMEZ, { exact: true }).waitFor({ timeout: 5000 });
  const satirlar = await d.locator('tbody tr').evaluateAll((l) => l.map((x) => [...x.cells].slice(1).map((c) => c.textContent).join('>')));
  if (satirlar.join() !== '13>13,7>19,4>0') throw new Error(`önizleme satırları: ${satirlar}`);
  // Raftakiyle karşılaştırıldı denmeden geri getirilmez
  const getir = d.getByRole('button', { name: 'Geri getir', exact: true });
  if (await getir.isEnabled()) throw new Error('liste karşılaştırılmadan geri getirme açık');
  await d.getByRole('checkbox', { name: 'Bunu raftakiyle karşılaştırdım' }).check();
  if (!(await getir.isEnabled())) throw new Error('liste karşılaştırıldı, geri getirme kapalı kaldı');
  const beklenen = [[21, 23], [21, 22, 23]];
  if (JSON.stringify(giden) !== JSON.stringify(beklenen)) throw new Error(`önizlemeye giden: ${JSON.stringify(giden)}`);
  // İlk önizlemenin reddi beklenendir
  const kalan = problems.filter((x) => !/^istek 409: POST \/api\/stock\/geri-getir\/onizle$/.test(x) && !/^konsol: Failed to load resource.*409/.test(x));
  problems.splice(0, problems.length, ...kalan);
});

/** Ödeme türü çekmecesinde işlem kodu ayarı (KP-18): M-Pesa kurulumda "Zorunlu" */
const odemeKodAyari = state('/yonetim/odeme', 'kod-ayari', async (page) => {
  await page.getByRole('button', { name: /M-Pesa/ }).filter({ visible: true }).first().click({ timeout: 5000 });
  const grup = page.getByRole('radiogroup', { name: 'İşlem kodu' });
  await grup.waitFor({ timeout: 5000 });
  if ((await grup.getByRole('radio', { checked: true }).textContent())?.trim() !== 'Zorunlu') throw new Error('M-Pesa işlem kodu zorunlu gelmedi');
  await grup.scrollIntoViewIfNeeded();
});

/** Raporlar'ın mağazada açık sekmeleri, İngilizce adlarıyla (ilk görünüm Ciro, "Sales"; sekmeye dokunulur) */
/** İngilizce taramalarda Türkçe kalan metin: Türkçe harf ya da sık Türkçe sözcük (KS36, KS37) */
const TR_INGILIZCE = /[çğıöşüÇĞİÖŞÜ]|(?<![\p{L}\d])(?:adisyon\p{L}*|ciro\p{L}*|kasa\p{L}*|hafta\p{L}*|saat\p{L}*|toplam\p{L}*|ikram\p{L}*|zayi|iptal\p{L}*|indirim\p{L}*|kalem\p{L}*|adet|personel|yok|ve|ile|ortalama|rapor\p{L}*|tarih\p{L}*|dakika|dk|sn|patron|kurulum\p{L}*|yedek\p{L}*|bilgi\p{L}*|kaynak\p{L}*|nakit|kart)(?![\p{L}\d])/iu;

const RAPOR_SEKMELERI = { urunler: 'Products', saatlik: 'Hourly', adisyon: 'Receipts', kayip: 'Voids and discounts', personel: 'Staff', aktarim: 'Export to the Asil panel' };

/** Müşteri ekranının sipariş önizlemesi (mağazada tezgâh satışı) */
const musteriSiparisi = state('/yonetim/musteri-ekrani', 'siparis-onizleme', async (page) => {
  await page.getByRole('radiogroup', { name: 'Önizlenen durum' }).getByRole('radio', { name: 'Sipariş' }).click({ timeout: 5000 });
});

/**
 * Rol başına taranan ekranlar ve sınıfı: `temiz` (kafe sözü yok; "adisyon" raporlanır), `satis` (satış ekranı, KP-15a:
 * "adisyon" ve "masa" da sorun), `veri` (kayıt metni). `@satis`: içinde iki ürün olan açık tezgâh satışı
 */
const ROUTES = {
  giris: [sinif('/giris', 'temiz')],
  kasa: [sinif('/satis', 'satis'), sinif('@satis', 'satis'), sinif(islemler, 'satis'), sinif(musteriSec, 'satis'), sinif(grupSecenekleri, 'satis'), sinif(musteriEkraniPenceresi, 'satis'), sinif(odeme, 'satis'), sinif(odemeMpesa, 'satis'), sinif('/siparisler', 'satis'), sinif('/kasa', 'temiz'), sinif('/iade', 'temiz'), sinif('/etiket', 'temiz'), sinif(etiketDolu, 'temiz'), sinif('/musteriler', 'temiz'), sinif('/yardim', 'temiz')],
  patron: [
    sinif('/kasa', 'temiz'),
    sinif('/iade', 'temiz'),
    sinif('/etiket', 'temiz'),
    sinif(etiketDolu, 'temiz'),
    sinif(etiketKategori, 'temiz'),
    sinif('/yonetim/menu', 'temiz'),
    sinif(kategori, 'temiz'),
    sinif(urunArama, 'temiz'),
    sinif(urun, 'temiz'),
    sinif(yeniUrun, 'temiz'),
    sinif('/yonetim/stok', 'temiz'),
    sinif(stokOkut, 'temiz'),
    sinif(stokBos, 'temiz'),
    sinif(stokBiten, 'temiz'),
    sinif(stokAzKalan, 'temiz'),
    sinif(stokAzKalanPanel, 'temiz'),
    sinif(stokBelgeleri, 'temiz'),
    sinif(stokMalKabul, 'temiz'),
    sinif(stokYer, 'temiz'),
    sinif(stokGeriListe, 'temiz'),
    sinif(stokGeriOnizleme, 'temiz'),
    sinif('/yonetim/odeme', 'temiz'),
    sinif(odemeKodAyari, 'temiz'),
    sinif('/yonetim/personel', 'temiz'),
    sinif('/yonetim/roller', 'temiz'),
    sinif('/yonetim/ayarlar', 'temiz'),
    sinif('/yonetim/musteri-ekrani', 'temiz'),
    sinif(musteriSiparisi, 'temiz'),
    sinif('/yonetim/entegrasyon', 'temiz'),
    sinif('/yonetim/baglanti-bilgileri', 'temiz'),
  ],
};

/** Sahte panel: kurulum kodunu ve bağlantı sorusunu Kenya mağazasının profiliyle karşılar; başka her uca 404 */
function fakePanel(port) {
  const seen = [];
  /** Belge listesinin çekildiği anlar (ms) */
  const listeAnlari = [];
  /** `sayimAkisi`'nin panelde açtığı belgeler (KP-55b, KP-55c): listenin `acik`'ine #7'den sonra eklenir */
  const ekAcik = [];
  /** Kasadan okutma olayları (KP-55): kimlik başına bir kez (panelin kuralı); gelen gövdeler sırayla */
  const olaylar = new Map();
  const olayGovdeleri = [];
  /** Şemaya uymayan gövdelerin sorunları */
  const olayHatalari = [];
  /** Stok özetleri (KP-24): gelen gövdeler ve şemaya uymayanların sorunları */
  const ozetGovdeleri = [];
  const ozetHatalari = [];
  /** Uygulandı bildirimleri (seviye 3: depo bakiyeleri): gelen gövdeler ve şemaya uymayanların sorunları */
  const uygulandiGovdeleri = [];
  const uygulandiHatalari = [];
  const server = createServer((req, res) => {
    const parca = [];
    req.on('data', (c) => parca.push(c));
    req.on('end', () => {
      const url = new URL(req.url ?? '/', 'http://x');
      seen.push(`${req.method} ${url.pathname}`);
      if (req.method === 'GET' && url.pathname === '/api/panel/pos/stok/belgeler') listeAnlari.push(Date.now());
      const send = (status, body) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
      if (req.method === 'POST' && url.pathname === '/api/asilpos/kurulum') return send(200, { ok: true, sube: { id: 'westlands', ad: 'Westlands' }, baglanti: {}, profil: PROFIL });
      // Panel stok sözleşmesinin 3. seviyesini konuşur (iç depolar)
      if (req.method === 'GET' && url.pathname === '/api/panel/pos/baglanti') return send(200, { ok: true, profil: PROFIL, stok: { isaret: '1', v: 3 } });
      // Stok belgeleri (KP-16b): yastığın mal kabulü uygulanır, kasada olmayan ürünlü mal kabul bekler (urun_yok). Konuşulan
      // seviye 3'te (kasanın istediği `v`) liste depoları da taşır: arka depoya 12 yastık mal kabulü (#3) ve arka depodan
      // Mağaza'ya 5 yastık transferi (#4); seviye 3'ün altında panel depoları ve depolu belgeyi yazmaz
      if (req.method === 'GET' && url.pathname === '/api/panel/pos/stok/belgeler') {
        const v = Number(url.searchParams.get('v')) || 1;
        const onay = new Date(Date.now() - 5 * 60_000).toISOString();
        const belge = (id, satir, ek = {}) => ({ id, surum: 1, tur: 'mal_kabul', durum: 'onaylandi', onaylandi: onay, onaylayan: 'Wanjiru', ...ek, satirlar: [satir] });
        // Panelde açık mal kabul #7: kasadan okutulur (KP-55a)
        const acik = [{ id: 7, tur: 'mal_kabul', acildi: onay }, ...ekAcik];
        const depolu = v >= 3 ? [belge(3, [101, '6001234500012', 'PIL-WHT-5070', 12], { depo: DEPO.id }), belge(4, [101, '6001234500012', 'PIL-WHT-5070', 5], { tur: 'transfer', depo: DEPO.id })] : [];
        return send(200, {
          v,
          sube: url.searchParams.get('sube'),
          simdi: new Date().toISOString(),
          isaret: '1',
          ...(v >= 3 ? { depolar: [{ id: DEPO.id, ad: DEPO.ad, kod: 'BACK', aktif: true }] } : {}),
          belgeler: [belge(1, [101, '6001234500012', 'PIL-WHT-5070', 10]), belge(2, [102, '6009999999994', null, 4]), ...depolu],
          acik,
        });
      }
      if (req.method === 'POST' && url.pathname === '/api/panel/pos/stok/belge/olaylar') {
        const g = JSON.parse(Buffer.concat(parca).toString('utf8'));
        olayGovdeleri.push(g);
        // Panelin şemasına uymayan gövde 400 (kasa onu kalıcı ret sayar; akış "Panelde" beklerken düşer)
        const sema = OLAYLAR_SEMASI.safeParse(g);
        if (!sema.success) {
          olayHatalari.push(sema.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '));
          return send(400, { ok: false, error: 'gecersiz' });
        }
        let yazilan = 0;
        for (const o of g.olaylar ?? []) if (!olaylar.has(o.id)) (olaylar.set(o.id, { ...o, belge: g.belge }), yazilan++);
        return send(200, { ok: true, simdi: new Date().toISOString(), yazilan, yinelenen: (g.olaylar?.length ?? 0) - yazilan });
      }
      // Uygulandı bildirimi: panelin şeması (seviye 3: `depoBakiyeleri` yalnız `v` 3 ve üstünde)
      if (req.method === 'POST' && url.pathname === '/api/panel/pos/stok/belge/uygulandi') {
        const g = JSON.parse(Buffer.concat(parca).toString('utf8'));
        uygulandiGovdeleri.push(g);
        const sema = UYGULANDI_SEMASI.safeParse(g);
        if (!sema.success) {
          uygulandiHatalari.push(sema.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '));
          return send(400, { error: 'invalid', field: String(sema.error.issues[0]?.path[0] ?? 'govde') });
        }
        return send(200, { ok: true, simdi: new Date().toISOString(), tekrar: false });
      }
      if (req.method === 'POST' && url.pathname.startsWith('/api/panel/pos/stok/belge/')) return send(200, { ok: true, simdi: new Date().toISOString(), tekrar: false });
      // Stok özeti (KP-24): panelin şeması ve `an` kuralı (panelin saatinden 10 dakikadan çok ileri: 400 `field: an`)
      if (req.method === 'POST' && url.pathname === '/api/panel/pos/stok/ozet') {
        const g = JSON.parse(Buffer.concat(parca).toString('utf8'));
        ozetGovdeleri.push(g);
        const sema = OZET_SEMASI.safeParse(g);
        if (!sema.success) {
          ozetHatalari.push(sema.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '));
          return send(400, { error: 'invalid', field: String(sema.error.issues[0]?.path[0] ?? 'govde') });
        }
        if (Date.parse(g.an) > Date.now() + 10 * 60_000) return send(400, { error: 'invalid', field: 'an' });
        return send(200, { ok: true, simdi: new Date().toISOString(), tekrar: false });
      }
      return send(404, { ok: false, error: 'not_found' });
    });
  });
  return { seen, listeAnlari, ekAcik, olaylar, olayGovdeleri, olayHatalari, ozetGovdeleri, ozetHatalari, uygulandiGovdeleri, uygulandiHatalari, listen: () => new Promise((ok) => server.listen(port, '127.0.0.1', ok)), close: () => new Promise((ok) => server.close(() => ok())) };
}

/**
 * İade dökümünün satır düzeni (KP-17a): ad sütunu en az 150 px (dar telefonda adet grubu alt satıra iner) ve adet grubu
 * sütundaki hiçbir öğenin (ad, rozet) üstüne binmez. Sorunlar metin olarak
 */
async function dokumDuzeni(page) {
  return page.locator('[data-iade-adet]').evaluateAll((els) => {
    const out = [];
    for (const g of els) {
      const satir = g.parentElement;
      const sutun = satir?.firstElementChild;
      if (!sutun || sutun === g) continue;
      const ad = sutun.querySelector('p')?.textContent ?? '';
      const s = sutun.getBoundingClientRect();
      if (s.width < 150) out.push(`döküm: "${ad}" sütunu ${Math.round(s.width)} px`);
      const a = g.getBoundingClientRect();
      for (const el of sutun.querySelectorAll('p, span')) {
        const r = el.getBoundingClientRect();
        if (!r.width || !r.height) continue;
        const ust = a.left < r.right - 1 && r.left < a.right - 1 && a.top < r.bottom - 1 && r.top < a.bottom - 1;
        if (ust) {
          out.push(`döküm: "${ad}" adet grubu "${el.textContent}" üstüne biniyor`);
          break;
        }
      }
    }
    return out;
  });
}

async function until(fn, timeoutMs, label) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const v = await fn().catch(() => null);
    if (v) return v;
    if (Date.now() > deadline) throw new Error(`${label}: ${Math.round(timeoutMs / 1000)} sn içinde olmadı`);
    await new Promise((r) => setTimeout(r, 300));
  }
}

function api(base) {
  const tokens = {};
  async function call(who, method, path, body) {
    const res = await fetch(`${base}/api${path}`, {
      method,
      headers: { 'content-type': 'application/json', ...(tokens[who] ? { authorization: `Bearer ${tokens[who]}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    const json = text && (text.startsWith('{') || text.startsWith('[')) ? JSON.parse(text) : text;
    if (!res.ok) throw new Error(`${method} ${path} → ${res.status} ${text.slice(0, 200)}`);
    return json;
  }
  return { tokens, call, login: async (who) => (tokens[who] = (await call('', 'POST', '/auth/login', { pin: PINS[who] })).token) };
}

/** Görünen metinde ve erişilebilir adlarda kafe sözlüğü (bulunan sözcükler, tekil) */
async function kafeSozleri(page) {
  return page.evaluate((kaynak) => {
    const re = new RegExp(kaynak, 'giu');
    const out = new Set();
    // Kapalı açılır bölümler ("Menü nasıl çalışır") de okunur: açılıp taranır, sonra eski hâline döner
    const kapali = [...document.querySelectorAll('details:not([open])')];
    for (const d of kapali) d.open = true;
    const skip = (el) => !el || !!el.closest('script, style, noscript, [hidden], .sr-only') || el.getClientRects().length === 0;
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (skip(node.parentElement)) continue;
      for (const m of (node.nodeValue ?? '').matchAll(re)) out.add(m[0].toLocaleLowerCase('tr-TR'));
    }
    for (const el of document.querySelectorAll('[aria-label], [title], [placeholder]')) {
      if (el.closest('script, style, noscript, [hidden]')) continue;
      for (const v of [el.getAttribute('aria-label'), el.getAttribute('title'), el.getAttribute('placeholder')]) for (const m of (v ?? '').matchAll(re)) out.add(m[0].toLocaleLowerCase('tr-TR'));
    }
    // Seçim kutularının seçenekleri (seçili değer TreeWalker'a girmez; açılınca hepsi görünür)
    for (const sel of document.querySelectorAll('select')) {
      if (skip(sel)) continue;
      for (const o of sel.options) for (const m of (o.textContent ?? '').matchAll(re)) out.add(m[0].toLocaleLowerCase('tr-TR'));
    }
    for (const d of kapali) d.open = false;
    return [...out].sort();
  }, KAFE_SOZU.source);
}

/** Kafe öğeleri: mağazada olmaması gereken düğmeler (hesap bölme, masa taşıma, bara gönderme, bahşiş, kişi sayısı) */
const KAFE_DUGMESI = /^(Böl|Taşı|Masa taşı|Hesabı böl|Bara gönder|Bahşiş|Kişi sayısı|Paylaş)\b/u;

async function kafeDugmeleri(page) {
  return page.evaluate((kaynak) => {
    const re = new RegExp(kaynak, 'u');
    return [...document.querySelectorAll('button, a, [role="button"], [role="tab"], [role="radio"], [role="menuitem"]')]
      .filter((el) => el.getClientRects().length > 0 && !el.closest('[hidden]'))
      .map((el) => (el.getAttribute('aria-label') || el.textContent || '').trim().replace(/\s+/g, ' '))
      .filter((t) => re.test(t))
      .slice(0, 6);
  }, KAFE_DUGMESI.source);
}

/** Menüde kapalı ekrana bağlantı (ray, alt sekmeler, yönetim kenar çubuğu) */
async function kapaliBaglantilar(page) {
  return page.evaluate((kapali) => [...document.querySelectorAll('a[href]')].map((a) => new URL(a.href).pathname).filter((p) => kapali.some((k) => p === k || p.startsWith(`${k}/`))), KAPALI);
}

export async function runPerakende(browser) {
  const failures = [];
  /** KP-15'e bırakılan yerler: ekran → bulunan sözcükler */
  const kp15 = new Map();
  let pages = 0;
  const port = await freePort();
  const fake = fakePanel(port);
  await fake.listen();
  const adres = `http://127.0.0.1:${port}`;
  /**
   * Görünen ekranın denetimi: kafe sözlüğü (temiz ekranda sorun, satış sözü ve KP-15 ekranları raporlanır), menüde kapalı
   * ekran, kafe öğesi, yatay taşma, 44 px kuralı ve ekran görüntüsü
   */
  async function denetle(page, problems, { viewport, role, ad, sinif: tur, slug }) {
    const where = `perakende · ${viewport} · ${role} · ${ad}`;
    const sozler = await kafeSozleri(page);
    // Temiz ekranda masa, garson, mutfak ve bar hiç yok; satış sözlüğü (adisyon) KP-15'in kalan yerlerine bırakılır,
    // adıyla raporlanır. Satış ekranında (KP-15a) hiçbiri yok
    const kafe = tur === 'satis' ? [...sozler, ...(await page.evaluate((kaynak) => document.body.innerText.match(new RegExp(kaynak, 'giu')) ?? [], CAGRI_SOZU.source))] : tur === 'temiz' ? sozler.filter((w) => !SATIS_SOZU.test(w)) : [];
    if (kafe.length) problems.push(`kafe sözü: ${kafe.join(', ')}`);
    const birakilan = tur === 'kp15' ? sozler : tur === 'temiz' ? sozler.filter((w) => SATIS_SOZU.test(w)) : [];
    if (birakilan.length) kp15.set(ad, new Set([...(kp15.get(ad) ?? []), ...birakilan]));
    for (const k of await kapaliBaglantilar(page)) problems.push(`menüde kapalı ekran: ${k}`);
    for (const d of await kafeDugmeleri(page)) problems.push(`kafe öğesi: ${d}`);
    const overflow = await overflowReport(page);
    if (overflow.page > 1) problems.push(`sayfa ${overflow.page} px yatay taşıyor`);
    for (const o of overflow.items) problems.push(`${o.kind ?? 'taşan öğe'}: ${o.text} (sol ${o.left}, sağ ${o.right})`);
    if (SWEEP_VIEWPORTS[viewport].hasTouch) {
      const small = await smallTargets(page);
      if (small.length) problems.push(`44 px altı ${small.length} hedef: ${small.slice(0, 6).join(', ')}`);
    }
    const dosya = slug.replace(/^[/@]/, '').replace(/[^\p{L}\d]+/gu, '-');
    await page.screenshot({ path: join(ROOT, `e2e/out/perakende-${viewport}-${role}-${dosya}.png`) });
    pages++;
    for (const p of problems) failures.push(`${where}: ${p}`);
  }
  const server = await startServer({
    jobs: true,
    env: { LAFMALIYET_URL: adres, LAFMALIYET_SYNC_SECRET: 'p'.repeat(40), ASILPOS_ETIKET_SANAL: '1' },
    prepare: (dataDir) => writeFileSync(join(dataDir, 'kurulum-kodu.json'), JSON.stringify({ adres, kod: 'Magaza_kurulumu-'.repeat(2) })),
  });
  try {
    const a = api(server.base);
    await a.login('patron');
    // Kurulum temizliği profille: menü boş, masa yok, ödeme türleri Cash, Card, M-Pesa
    const boot = await until(
      async () => {
        const b = await a.call('patron', 'GET', '/bootstrap');
        return b.profil?.isTuru === 'perakende' && b.paymentMethods.some((m) => m.name === 'M-Pesa') ? b : null;
      },
      20_000,
      `mağaza profili ve kurulum temizliği olmadı (panelin gördüğü: ${fake.seen.join(', ')})`,
    );
    if (boot.tables.length) failures.push(`kurulum: ${boot.tables.length} masa var`);
    if (boot.paymentMethods.map((m) => m.name).join(', ') !== 'Cash, Card, M-Pesa') failures.push(`kurulum: ödeme türleri ${boot.paymentMethods.map((m) => m.name).join(', ')}`);
    if (boot.settings.serviceMode !== 'self' || boot.settings.barEnabled !== false) failures.push('kurulum: servis modu self ve bar kapalı değil');
    for (const who of ['garson', 'bar']) {
      const r = await fetch(`${server.base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ pin: PINS[who] }) });
      if (r.ok) failures.push(`kurulum: ${who} örnek hesabı açık`);
    }
    await a.login('kasa');
    await a.login('mudur');
    // Mağazanın küçük kataloğu ve bir açık satış
    const kat = await a.call('patron', 'POST', '/admin/categories', { name: 'Bedding', color: '#3f6b8a' });
    // Yastığın mağaza bilgileri dolu (KP-13): çekmecenin bölümü ve listenin ikincil satırı onlarla gezilir
    const yastik = await a.call('patron', 'POST', '/admin/products', {
      categoryId: kat.id,
      name: 'Cotton Pillow',
      price: 189_000,
      kdvRate: 16,
      favorite: true,
      barcode: '6001234500012',
      sku: 'PIL-WHT-5070',
      groupCode: 'PIL-COTTON',
      attributes: [{ name: 'Colour', value: 'White' }, { name: 'Size', value: '50x70' }],
      saleUnit: 'adet',
      listPrice: 229_000,
    });
    const nevresim = await a.call('patron', 'POST', '/admin/products', { categoryId: kat.id, name: 'Duvet Cover Set King', price: 1_249_000, kdvRate: 16 });
    const hediye = await a.call('patron', 'POST', '/admin/products', { categoryId: kat.id, name: 'Gift Wrap', price: 10_000, kdvRate: 0 });
    // Metreyle satılan kumaş (KP-15a: tam adetle satılır, birimi satırda yazar)
    await a.call('patron', 'POST', '/admin/products', { categoryId: kat.id, name: 'Linen Fabric', price: 120_000, kdvRate: 16, barcode: '6001234500029', saleUnit: 'metre' });
    // Uzun adlı ve nitelikli ürün: 320 px'te arama sonucunun fiyatı kutunun içinde kalır
    await a.call('patron', 'POST', '/admin/products', {
      categoryId: kat.id,
      name: 'Egyptian Cotton Bath Towel Extra Large Charcoal',
      price: 760_000,
      kdvRate: 16,
      barcode: '6001234500036',
      sku: 'TWL-CHR-90150-XL',
      attributes: [{ name: 'Colour', value: 'Charcoal' }, { name: 'Size', value: '90x150' }],
    });
    await a.call('kasa', 'POST', '/cash/day/open', { openingCash: 500_000 });
    const kapanan = await a.call('kasa', 'POST', '/orders', { type: 'tezgah' });
    const k2 = await a.call('kasa', 'POST', `/orders/${kapanan.id}/items`, { items: [{ productId: yastik.id, qty: 2 }] });
    const cash = boot.paymentMethods.find((m) => m.name === 'Cash');
    await a.call('kasa', 'POST', `/orders/${kapanan.id}/payments`, { methodId: cash.id, amount: k2.total });
    const acik = await a.call('kasa', 'POST', '/orders', { type: 'tezgah' });
    await a.call('kasa', 'POST', `/orders/${acik.id}/items`, { items: [{ productId: yastik.id, qty: 1 }, { productId: nevresim.id, qty: 1 }] });
    const yollar = { '@satis': `/adisyon/${acik.id}`, '@urun': `/yonetim/menu?urun=${yastik.id}` };

    // ASILPOS_E2E_PERAKENDE=akis: yalnız satış ekranının akışları (geliştirirken; tam koşu hepsini gezer)
    const yalnizAkis = process.env.ASILPOS_E2E_PERAKENDE === 'akis';
    const turlar = yalnizAkis ? [] : [...GORUNUMLER.flatMap((v) => Object.keys(ROUTES).map((role) => [v, role, ROUTES[role]])), ...SATIS_GORUNUMLERI.map((v) => [v, 'kasa', ROUTES.kasa.filter((e) => e.sinif === 'satis')])];
    for (const [viewport, role, girdiler] of turlar) {
      {
        const token = role === 'giris' ? null : a.tokens[role];
        const { context, page, problems } = await openContext(browser, viewport, token);
        try {
          for (const entry of girdiler) {
            const route = entry.path;
            const extra = entry.act ? entry : null;
            problems.length = 0;
            await page.goto(server.base + (yollar[route] ?? route), { waitUntil: 'domcontentloaded' });
            await settle(page);
            if (extra) {
              try {
                await extra.act(page, problems);
                await settle(page);
              } catch (e) {
                problems.push(`durum kurulamadı (${extra.name}): ${String(e?.message ?? e).split('\n')[0]}`);
              }
            }
            await denetle(page, problems, { viewport, role, route, ad: `${route}${extra ? ` › ${extra.name}` : ''}`, sinif: entry.sinif, slug: `${route}${extra ? `-${extra.name}` : ''}` });
          }
          // Kapalı ekranlar adresle açılmaz: kişi ana ekranına döner (telefon ve bilgisayarda bir kez yeter)
          if (role !== 'giris' && (viewport === 'telefon' || viewport === 'bilgisayar') && girdiler === ROUTES[role]) {
            for (const kapali of KAPALI) {
              problems.length = 0;
              await page.goto(server.base + kapali, { waitUntil: 'domcontentloaded' });
              await settle(page);
              const yer = new URL(page.url()).pathname;
              if (yer === kapali || yer.startsWith(`${kapali}/`)) problems.push('kapalı ekran adresle açıldı');
              for (const p of problems) failures.push(`perakende · ${viewport} · ${role} · ${kapali}: ${p}`);
            }
          }
        } finally {
          await context.close();
        }
      }
    }
    if (yalnizAkis) {
      await satisAkisi(browser, server, a, { hediye, yastik }, failures, denetle);
      await bekletAkisi(browser, server, a, yastik, failures, denetle);
      await yarimSatisAkisi(browser, server, a, yastik, failures);
      await aramaDarEkranda(browser, server, a, failures);
      await stokAdediAkisi(browser, server, a, yastik, failures, denetle);
      await sonYeriAkisi(browser, server, a, failures, denetle);
      await kilitliOkutma(browser, server, a, { kapanan, yastik }, failures, denetle);
      await acilisOkutmasi(browser, server, a, failures);
      await odemeIngilizce(browser, server, a, { yastik, nevresim }, failures, denetle);
      await musteriAkisi(browser, server, a, yastik, failures, denetle);
      await grupAkisi(browser, server, a, { yastik, nevresim }, failures, denetle);
      await fiyatsizAkisi(browser, server, a, failures, denetle);
      await musteriEkraniAkisi(browser, server, a, yastik, failures, denetle);
      await etiketAkisi(browser, server, a, yastik, failures, denetle);
      await etiketIcerigi(browser, failures, denetle);
      await etiketZebra(browser, failures, denetle);
      await etiketBekleme(browser, failures, denetle);
      await etiketCozunurluk(browser, failures, denetle);
      await tahsilatIptaliAkisi(browser, server, a, yastik, failures, denetle);
      await malKabulAkisi(browser, server, a, fake, failures, denetle);
      await sayimAkisi(browser, server, a, fake, failures, denetle);
      // Panelin belgesi (#1) arka planda uygulandı: turda tek stok özeti (KP-24)
      await stokOzetiDenetimi(fake, failures, 'belge', { enCok: 1 });
      pages += await ekranDili(browser, server, a, failures);
      await siparislerIngilizce(browser, server, a, { yastik }, failures, denetle);
      await yonetimIngilizce(browser, server, a, yastik, failures, denetle);
      await raporlarIngilizce(browser, server, a, failures, denetle);
      await yonetimKalanIngilizce(browser, server, a, failures, denetle);
      await stokSuzgecIngilizce(browser, server, a, failures, denetle);
      await urunYenileAkisi(browser, server, a, failures, denetle);
      await kasaIngilizce(browser, server, a, denetle);
      await gunSonuIngilizce(browser, server, a, denetle);
      await zEkraniIngilizce(browser, server, a, denetle);
      // Günü kapatıp yeni gün açar: akışların sonuncusu
      const oncekiSatis = await iadeKoduAkisi(browser, server, a, { yastik, cash }, failures, denetle);
      await degisimAkisi(browser, server, a, { yastik, hediye, cash, oncekiSatis }, failures, denetle);
      await magazaninGunu(browser, server, a, { yastik }, failures);
      return { failures, pages, kp15: [] };
    }
    // Panelden stok belgesi (KP-16b): bağlantı sorusunun işaretiyle liste bir kez çekilir, yastığın mal kabulü uygulanır
    // (satılan 2'nin üstüne +10), kasada olmayan ürünlü belge bekler; panel uygulandı ve durum bildirimlerini alır. İç depolar
    // (seviye 3): listenin deposu kasaya yazılır, arka depoya 12 mal kabul ve arka depodan Mağaza'ya 5 transfer işlenir
    // (toplam 20, depo 7, Mağaza 13); uygulandı ve özet gövdeleri depo bakiyelerini taşır
    try {
      const d = await until(
        async () => {
          const r = await a.call('patron', 'GET', '/stock/belgeler');
          return [1, 3, 4].every((n) => r.uygulananlar.some((u) => u.belge === n)) && r.bekleyenler.some((b) => b.belge === 2 && b.neden === 'urun_yok') ? r : null;
        },
        90_000,
        `stok belgesi uygulanmadı (panelin gördüğü: ${fake.seen.join(', ')})`,
      );
      if (d.hata) failures.push(`stok belgesi: hata ${d.hata}`);
      const adet = async (q) => (await a.call('patron', 'GET', `/stock?q=PIL-WHT-5070${q}`)).satirlar?.[0]?.qty;
      const adetler = { toplam: await adet(''), depo: await adet(`&depo=${DEPO.id}`), magaza: await adet('&depo=magaza') };
      if (JSON.stringify(adetler) !== JSON.stringify({ toplam: 20, depo: 7, magaza: 13 })) failures.push(`stok belgesi: yastığın bakiyeleri ${JSON.stringify(adetler)} (toplam 20, depo 7, Mağaza 13 beklenirdi)`);
      const depolar = (await a.call('patron', 'GET', '/stock/depolar')).depolar;
      if (JSON.stringify(depolar) !== JSON.stringify([{ id: DEPO.id, name: DEPO.ad, code: 'BACK', active: true, urunSayisi: 1 }])) failures.push(`stok belgesi: kasanın depoları ${JSON.stringify(depolar)}`);
      await until(async () => fake.seen.includes('POST /api/panel/pos/stok/belge/uygulandi') && fake.seen.includes('POST /api/panel/pos/stok/belge/durum'), 30_000, 'stok belgesi bildirimleri panele gitmedi');
      await until(async () => [1, 3, 4].every((n) => fake.uygulandiGovdeleri.some((g) => g.belge === n)), 30_000, 'depolu belgelerin uygulandı bildirimleri panele gitmedi');
      for (const h of fake.uygulandiHatalari) failures.push(`stok belgesi: uygulandı gövdesi panelin şemasına uymuyor: ${h}`);
      const ug = (n) => fake.uygulandiGovdeleri.filter((g) => g.belge === n).at(-1);
      // Depoya dokunmayan belgede alan yok; depoya dokunanda deponun yeni bakiyesi, transferde taşınan adet artı
      if (ug(1).v !== 3 || 'depoBakiyeleri' in ug(1)) failures.push(`stok belgesi: #1'in uygulandı gövdesi ${JSON.stringify(ug(1))}`);
      if (!ug(3).depoBakiyeleri?.some(([depo, urun]) => depo === DEPO.id && urun === 101)) failures.push(`stok belgesi: #3'ün depo bakiyeleri ${JSON.stringify(ug(3).depoBakiyeleri)}`);
      if (JSON.stringify(ug(4).uygulanan) !== '[[101,5]]' || !ug(4).depoBakiyeleri?.some(([depo, urun]) => depo === DEPO.id && urun === 101)) failures.push(`stok belgesi: transferin uygulandı gövdesi ${JSON.stringify(ug(4))}`);
      // Uygulamadan sonra turda tek stok özeti (KP-24); seviye 3'te deponun bakiyesiyle
      await stokOzetiDenetimi(fake, failures, 'belge', { enCok: 1 });
      // Özet seviye 3'te depo bakiyelerini her zaman yazar; yastık kasada açılmış yerel ürün (perakende kimliği yok,
      // `disarida`): depo bakiyesi özete girmez, alan boş dizi
      const oz = fake.ozetGovdeleri.filter((g) => g.neden === 'belge').at(-1);
      if (oz && (oz.v !== 3 || JSON.stringify(oz.depoBakiyeleri) !== '[]')) failures.push(`stok belgesi: özetin depo bakiyeleri ${JSON.stringify(oz.depoBakiyeleri)} (v ${oz.v}; boş dizi beklenirdi)`);
      // İşaret bir kez, `urun_yok` varken menü uygulanınca ve gün açılınca birer kez; ötesi yalnız Yönetim › Stok'un açılışı
      // (en sık 60 sn) ve "Panelden belgeleri al" (en sık 30 sn): taramanın süresine bağlı sayı değil, aralık denetlenir
      const anlar = fake.listeAnlari;
      if (!anlar.length) failures.push('stok belgesi: liste hiç çekilmedi');
      for (let i = 3; i < anlar.length; i++) {
        if (anlar[i] - anlar[i - 1] < 29_000) failures.push(`stok belgesi: liste ${anlar.length} kez çekildi, ${i + 1}. çekim öncekinden ${Math.round((anlar[i] - anlar[i - 1]) / 1000)} sn sonra`);
      }
    } catch (e) {
      failures.push(`stok belgesi: ${String(e?.message ?? e).split('\n')[0]}`);
    }
    await malKabulAkisi(browser, server, a, fake, failures, denetle);
    await sayimAkisi(browser, server, a, fake, failures, denetle);
    // Koşullu ürün yükü (KP-14): açılış verisi ürün listesini taşımaz, işaretini taşır; satış ekranı listeyi ayrı uçtan bir
    // kez alır, menü değişince bir kez yeniden. Kasiyerin (maliyetsiz) listesi sayfa yeniden açılınca tarayıcı önbelleğinden
    // (304); maliyet gören patronun listesi `no-store`: diske yazılmaz, yeniden açılışta yine iner (200). Yönetim › Ürünler
    // aynı listeyle açılır
    {
      const ad = 'Cotton Pillow';
      for (const [viewport, rol] of [['bilgisayar', 'kasa'], ['telefon', 'kasa'], ['bilgisayar', 'patron']]) {
        const { context, page, problems } = await openContext(browser, viewport, a.tokens[rol]);
        // Teldeki durum kodu CDP'den: önbellekten doğrulanan yanıtı Chrome (ve Playwright) 200 diye bildirir, 304 ek bilgide
        const cdp = await context.newCDPSession(page);
        await cdp.send('Network.enable');
        const tel = new Map();
        const istekler = [];
        cdp.on('Network.responseReceivedExtraInfo', (e) => tel.set(e.requestId, e.statusCode));
        cdp.on('Network.responseReceived', (e) => {
          if (new URL(e.response.url).pathname !== '/api/urunler') return;
          const basliklar = Object.fromEntries(Object.entries(e.response.headers ?? {}).map(([k, v]) => [k.toLowerCase(), v]));
          istekler.push({ id: e.requestId, status: e.response.status, onbellek: basliklar['cache-control'] ?? '' });
        });
        const durumlar = async () => {
          await page.waitForTimeout(500);
          return istekler.map((x) => tel.get(x.id) ?? x.status);
        };
        const where = `perakende · ${viewport} · ${rol} · koşullu ürün yükü`;
        const kart = (metin) => page.locator('main button', { hasText: metin }).first();
        let adim = 'satış ekranı';
        try {
          await page.goto(`${server.base}/adisyon/${acik.id}`, { waitUntil: 'domcontentloaded' });
          await kart(ad).waitFor({ timeout: 10_000 });
          const govde = await a.call(rol, 'GET', '/bootstrap');
          if ('products' in govde || typeof govde.urunIsareti !== 'string') failures.push(`${where}: açılış verisi ürün listesini taşıyor ya da işaret yok`);
          const ilk = await durumlar();
          if (ilk.join() !== '200') failures.push(`${where}: ilk açılışta ürün listesi ${ilk.join(', ') || 'istenmedi'} (bir 200 beklenirdi)`);
          const beklenenOnbellek = rol === 'patron' ? 'no-store' : 'private, no-cache';
          if (istekler.some((x) => x.onbellek !== beklenenOnbellek)) failures.push(`${where}: ürün listesinin önbellek başlığı ${istekler.map((x) => x.onbellek).join(', ')} (${beklenenOnbellek} beklenirdi)`);
          if (rol === 'kasa') {
            // Menü değişikliği (canlı olay): liste bir kez yeniden iner. Satış ekranının satırı satıştaki adı taşır
            // (KP-15a: ürün karosu yok); yeni liste gelince inmiş olur
            adim = 'menü değişikliği';
            istekler.length = 0;
            await a.call('patron', 'PATCH', `/admin/products/${yastik.id}`, { name: `${ad} Soft` });
            await until(async () => istekler.length > 0, 10_000, 'menü değişince ürün listesi istenmedi');
            const sonra = await durumlar();
            if (sonra.join() !== '200') failures.push(`${where}: menü değişince ürün listesi ${sonra.join(', ') || 'istenmedi'} (bir 200 beklenirdi)`);
            // Eski ada dönüşte panel adı da boşalır: ad değişince sunucu boş panel adını eski etkin adla sabitler
            // (ürün düzenleme kuralı, "COTTON PİLLOW"); kalırsa sonraki adımlar (İngilizce liste satırı) yastığı
            // kurulumdaki gibi görmez
            adim = 'eski ada dönüş';
            istekler.length = 0;
            await a.call('patron', 'PATCH', `/admin/products/${yastik.id}`, { name: ad, posName: null });
            await until(async () => istekler.length > 0, 10_000, 'eski ada dönünce ürün listesi istenmedi');
            await page.waitForTimeout(500);
          }
          // Yeniden açılış: kasiyerin listesi tarayıcı önbelleğinden (304, gövde inmez); patronunki yeniden iner (200)
          adim = 'yeniden açılış';
          istekler.length = 0;
          await page.reload({ waitUntil: 'domcontentloaded' });
          await kart(ad).waitFor({ timeout: 10_000 });
          const yeniden = await durumlar();
          const beklenen = rol === 'patron' ? '200' : '304';
          if (yeniden.join() !== beklenen) failures.push(`${where}: yeniden açılışta ürün listesi ${yeniden.join(', ') || 'istenmedi'} (bir ${beklenen} beklenirdi)`);
          if (rol === 'patron') {
            // Yönetim › Ürünler aynı oturumda: ürün listede
            adim = 'Yönetim › Ürünler';
            await page.goto(`${server.base}/yonetim/menu`, { waitUntil: 'domcontentloaded' });
            await settle(page);
            await page.getByText(ad, { exact: true }).filter({ visible: true }).first().waitFor({ timeout: 10_000 });
          }
          for (const p of problems) failures.push(`${where}: ${p}`);
          pages++;
        } catch (e) {
          failures.push(`${where} · ${adim}: ${String(e?.message ?? e).split('\n')[0]}`);
          await page.screenshot({ path: join(ROOT, `e2e/out/perakende-kosullu-yuk-${viewport}-${rol}.png`) }).catch(() => undefined);
        } finally {
          await context.close();
        }
      }
    }
    // Satış ekranında okuyucuyla satış (KP-15a)
    await satisAkisi(browser, server, a, { hediye, yastik }, failures, denetle);
    // Satışı bekletme ve geri çağırma (KP-15b)
    await bekletAkisi(browser, server, a, yastik, failures, denetle);
    await yarimSatisAkisi(browser, server, a, yastik, failures);
    await aramaDarEkranda(browser, server, a, failures);
    // "Ürün bul"da stok adedi (KS35; S-03): İngilizce kasada, 320 px telefonda ve bilgisayarda; ayar kapalıyken yok
    await stokAdediAkisi(browser, server, a, yastik, failures, denetle);
    // Aramada, satır penceresinde, etiket aramasında ve Yönetim › Stok'ta ürünün son bilinen yeri: dört ekran boyu, iki dil, koyu
    await sonYeriAkisi(browser, server, a, failures, denetle);
    // Mağaza stoğu yetmeyen ürün: depodan transfer sorusu, Hayır, onaylı transfer (kasa 0.149.0)
    await stokUyarisiAkisi(browser, server, a, yastik, failures, denetle);
    // Giriş ekranında ve yetkili onayında okutulan barkod PIN denemesi sayılmaz
    await kilitliOkutma(browser, server, a, { kapanan, yastik }, failures, denetle);
    // İlk haneleri ekran açılmadan basılan barkodun kalanı aranmaz
    await acilisOkutmasi(browser, server, a, failures);
    // Ödeme penceresi şubenin dilinde (KS08)
    await odemeIngilizce(browser, server, a, { yastik, nevresim }, failures, denetle);
    // Satışa müşteri (KS15): İngilizce kasada, 320 px telefonda ve bilgisayarda
    await musteriAkisi(browser, server, a, yastik, failures, denetle);
    // Aynı grubun öbür renk ve ebatları (KS16): İngilizce kasada, 320 px telefonda ve bilgisayarda
    await grupAkisi(browser, server, a, { yastik, nevresim }, failures, denetle);
    await fiyatsizAkisi(browser, server, a, failures, denetle);
    // Müşteri ekranı (KS17): kasiyer Türkçe, ekran şubenin dilinde; "Kasa 2"; 320 px telefonda ve bilgisayarda
    await musteriEkraniAkisi(browser, server, a, yastik, failures, denetle);
    await etiketAkisi(browser, server, a, yastik, failures, denetle);
    await etiketIcerigi(browser, failures, denetle);
    await etiketZebra(browser, failures, denetle);
    await etiketBekleme(browser, failures, denetle);
    await etiketCozunurluk(browser, failures, denetle);
    // Yanlış girilen açık hesap tahsilatının aynı gün iptali (KS33): İngilizce kasada, 320 px telefonda ve bilgisayarda
    await tahsilatIptaliAkisi(browser, server, a, yastik, failures, denetle);
    // Gün sonunun adımları (Kasayı say, Devredecek nakit, Günü kapat): açık satış ödenir, gün kapanmaz. Sayım adımında
    // kart ve mobil para (yemek kartı yok), devir ve özet; dört görünümde
    {
      const s2 = await a.call('kasa', 'GET', `/orders/${acik.id}`);
      // Bir kısmı M-Pesa kodla (KP-18): gün sonunun özet adımında işlem kodları listesi dolu gelir
      const mpesa = boot.paymentMethods.find((m) => m.name === 'M-Pesa');
      if (mpesa?.reference !== 'zorunlu' || boot.paymentMethods.find((m) => m.name === 'Card')?.reference !== 'zorunlu') failures.push('kurulum: M-Pesa ve Card işlem kodu zorunlu değil');
      await a.call('kasa', 'POST', `/orders/${acik.id}/payments`, { methodId: mpesa.id, amount: 100_000, reference: 'SLK4H7Q2XY' });
      await a.call('kasa', 'POST', `/orders/${acik.id}/payments`, { methodId: cash.id, amount: s2.total - 100_000 });
      // Tezgâh satışı ekranının her açılışı boş bir satış açar: gün sonunu tutmasınlar
      for (const o of (await a.call('patron', 'GET', '/cash/open-orders')).orders) await a.call('patron', 'POST', `/orders/${o.id}/cancel`, { reason: 'Tarama' });
      for (const viewport of GORUNUMLER) {
        const { context, page, problems } = await openContext(browser, viewport, a.tokens.patron);
        try {
          problems.length = 0;
          await page.goto(`${server.base}/kasa`, { waitUntil: 'domcontentloaded' });
          await settle(page);
          const adimlar = [
            ['say', async () => {
              await page.getByRole('button', { name: 'Gün sonu (Z)' }).filter({ visible: true }).first().click({ timeout: 5000 });
              await page.getByText('Kasayı say', { exact: true }).first().waitFor({ timeout: 8000 });
            }],
            ['devir', async () => {
              const pencere = page.getByRole('dialog', { name: /^Gün sonu · Z/ });
              await pencere.getByRole('button', { name: '0', exact: true }).filter({ visible: true }).first().click({ timeout: 5000 });
              await pencere.getByRole('button', { name: 'Devam', exact: true }).click({ timeout: 5000 });
              await page.getByText('Devredecek nakit', { exact: true }).first().waitFor({ timeout: 5000 });
            }],
            ['ozet', async () => {
              await page.getByRole('dialog', { name: /^Gün sonu · Z/ }).getByRole('button', { name: 'Devam', exact: true }).click({ timeout: 5000 });
              await page.getByText(/^Günü kapat · Z/).first().waitFor({ timeout: 5000 });
              // İşlem kodları (KP-18): kodlu M-Pesa ödemesi listede
              const pencere = page.getByRole('dialog', { name: /^Gün sonu · Z/ });
              await pencere.getByRole('heading', { name: 'İşlem kodları' }).waitFor({ timeout: 8000 });
              await pencere.getByText('SLK4H7Q2XY', { exact: true }).waitFor({ timeout: 8000 });
            }],
          ];
          for (const [ad, act] of adimlar) {
            problems.length = 0;
            try {
              await act();
              await settle(page);
            } catch (e) {
              problems.push(`durum kurulamadı (gün sonu ${ad}): ${String(e?.message ?? e).split('\n')[0]}`);
            }
            await denetle(page, problems, { viewport, role: 'patron', ad: `/kasa › gün sonu ${ad}`, sinif: 'temiz', slug: `kasa-gun-sonu-${ad}` });
          }
        } finally {
          await context.close();
        }
      }
    }
    // Günler arası iade (KP-17a): bugün 10 paket kâğıdı nakitle satılır, gün kapanır ve üç gün öncesinin iş günü olur
    // (veritabanında), yeni gün açılır. Kasiyer dört görünümde Kasa'nın "İade" düğmesiyle İade'ye geçer, fiş numarasıyla
    // bulur (tek sonuç: döküm açılır), bir adet ve nedeni seçer, iadeyi müdürün PIN'iyle onaylatır; arama, döküm ve sonuç
    // ekranları denetlenir. Sonunda dört iade belgesi ve Z'nin "Önceki gün iadeleri" bloğu
    try {
      // Nevresim "iade edilmez (hijyen)": dökümde rozetiyle görünür (dar telefonda adet grubu rozetin üstüne binmesin)
      await a.call('patron', 'PUT', `/iade/hijyen/${nevresim.id}`, { noReturn: true });
      const satis = await a.call('kasa', 'POST', '/orders', { type: 'tezgah' });
      const dolu = await a.call('kasa', 'POST', `/orders/${satis.id}/items`, { items: [{ productId: hediye.id, qty: 10 }, { productId: nevresim.id, qty: 1 }] });
      await a.call('kasa', 'POST', `/orders/${satis.id}/payments`, { methodId: cash.id, amount: dolu.total });
      for (const o of (await a.call('patron', 'GET', '/cash/open-orders')).orders) await a.call('patron', 'POST', `/orders/${o.id}/cancel`, { reason: 'Tarama' });
      const x = await a.call('mudur', 'GET', '/cash/day');
      await a.call('mudur', 'POST', '/cash/day/close', { countedCash: x.summary.expectedCash });
      // Gün kapanınca kapanan günün stok özeti (KP-24)
      await stokOzetiDenetimi(fake, failures, 'gun_sonu', { gun: x.day.date });
      const once = new Date(`${x.day.date}T12:00:00Z`);
      once.setUTCDate(once.getUTCDate() - 3);
      const sqlite = new Database(join(server.dataDir, 'lafpos.db'));
      try {
        sqlite.prepare('UPDATE business_days SET date = ? WHERE id = ?').run(once.toISOString().slice(0, 10), x.day.id);
      } finally {
        sqlite.close();
      }
      await a.call('kasa', 'POST', '/cash/day/open', { openingCash: x.summary.expectedCash });
      const IADE_403 = [/^istek 403: POST \/api\/iade$/, /^konsol: Failed to load resource.*403/];
      const IADE_GORUNUMLERI = ['kucuk-telefon', 'telefon', 'tablet', 'bilgisayar', 'koyu'];
      for (const viewport of IADE_GORUNUMLERI) {
        const { context, page, problems } = await openContext(browser, viewport, a.tokens.kasa);
        let adim = 'Kasa › İade';
        try {
          problems.length = 0;
          await page.goto(`${server.base}/kasa`, { waitUntil: 'domcontentloaded' });
          await settle(page);
          await page.getByRole('link', { name: 'İade', exact: true }).click({ timeout: 8000 });
          await page.waitForURL((u) => u.pathname === '/iade', { timeout: 8000 });
          await page.getByRole('textbox', { name: 'Fiş no ya da işlem kodu' }).waitFor({ timeout: 8000 });
          await settle(page);
          await denetle(page, [...problems], { viewport, role: 'kasa', ad: '/iade › arama', sinif: 'temiz', slug: 'iade-arama' });
          // Boş arama: süredeki bütün fişler (birden çok sonuç, ödemeleri ve işlem kodlarıyla); ödeme satırı kırpılmaz, sarar
          adim = 'sonuç listesi';
          problems.length = 0;
          await page.getByRole('button', { name: 'Ara', exact: true }).click();
          await page.getByText(/^\d+ fiş$/).waitFor({ timeout: 8000 });
          await settle(page);
          const kirpik = await page.locator('[data-iade-odemeler]').evaluateAll((els) =>
            els.filter((el) => el.scrollWidth > el.clientWidth + 1 || [...el.children].some((c) => c.getBoundingClientRect().right > el.getBoundingClientRect().right + 1)).map((el) => el.textContent),
          );
          if (!(await page.locator('[data-iade-odemeler]').count())) problems.push('sonuç listesinde ödeme satırı yok');
          for (const k of kirpik) problems.push(`ödeme satırı kırpılıyor: ${k}`);
          await denetle(page, [...problems], { viewport, role: 'kasa', ad: '/iade › sonuçlar', sinif: 'temiz', slug: 'iade-sonuclar' });
          adim = 'fişi bul';
          problems.length = 0;
          await page.getByRole('textbox', { name: 'Fiş no ya da işlem kodu' }).fill(String(satis.no));
          await page.getByRole('button', { name: 'Ara', exact: true }).click();
          const adet = page.locator('li', { hasText: 'Gift Wrap' }).getByRole('group', { name: 'İade adedi' });
          await adet.waitFor({ timeout: 8000 });
          // Neden seçilmeden önce hijyen ürününün satırında da adet grubu var (rozetle birlikte): üst üste binmez
          await settle(page);
          if (!(await page.locator('li', { hasText: 'Duvet Cover Set King' }).locator('[data-iade-adet]').count())) problems.push('döküm: hijyen ürününün adet grubu neden seçilmeden görünmüyor');
          for (const d of await dokumDuzeni(page)) problems.push(`neden seçilmeden ${d}`);
          await adet.getByRole('button', { name: 'Artır' }).click();
          await page.getByRole('button', { name: 'Müşteri vazgeçti', exact: true }).click();
          await settle(page);
          // Döküm satırı: ad sütunu dar telefonda da okunur genişlikte, adet grubu ve tutar hijyen rozetinin ya da adın
          // üstüne binmez (yatay taşma olmadığı için genel tarama bunu görmez)
          for (const d of await dokumDuzeni(page)) problems.push(d);
          await denetle(page, [...problems], { viewport, role: 'kasa', ad: '/iade › döküm', sinif: 'temiz', slug: 'iade-dokum' });
          adim = 'iadeyi yap';
          problems.length = 0;
          await page.getByRole('button', { name: 'İadeyi yap', exact: true }).click();
          const onay = page.getByRole('dialog', { name: 'Yetkili onayı' });
          await onay.waitFor({ timeout: 8000 });
          for (const d of PINS.mudur) await onay.getByRole('button', { name: d, exact: true }).click();
          await onay.getByRole('button', { name: 'Onayla', exact: true }).click();
          await page.getByText('İade tamam', { exact: true }).waitFor({ timeout: 8000 });
          await settle(page);
          // Sonuçtaki fiş şubenin dilinde (KP-19): cihaz Türkçe, Kenya şubesi İngilizce
          const onizleme = await page.locator('.rc').evaluate((el) => ({ lang: el.closest('[lang]')?.lang, metin: el.innerText }));
          // KDV dökümü yok: dili Türkçe olmayan mağazanın hazır ayarı (0.87.0)
          if (/VAT/.test(onizleme.metin)) problems.push(`iade fişinde KDV dökümü var: ${onizleme.metin.replace(/\n/g, ' · ').slice(0, 300)}`);
          if (onizleme.lang !== 'en' || !onizleme.metin.includes('REFUND') || !onizleme.metin.includes('RETURN') || /KDV|İADE|Şube /.test(onizleme.metin)) problems.push(`iade fişi şubenin dilinde değil (${onizleme.lang}): ${onizleme.metin.replace(/\n/g, ' · ').slice(0, 200)}`);
          await denetle(page, problems.filter((p) => !IADE_403.some((r) => r.test(p))), { viewport, role: 'kasa', ad: '/iade › sonuç', sinif: 'temiz', slug: 'iade-sonuc' });
        } catch (e) {
          failures.push(`perakende · ${viewport} · kasa · iade · ${adim}: ${String(e?.message ?? e).split('\n')[0]}`);
          await page.screenshot({ path: join(ROOT, `e2e/out/perakende-iade-hata-${viewport}.png`) }).catch(() => undefined);
        } finally {
          await context.close();
        }
      }
      const satistan = await satistanIade(browser, server, a, { yastik, satis }, IADE_GORUNUMLERI, failures, denetle, IADE_403);
      const iadeler = (await a.call('kasa', 'GET', '/iade/bugun')).rows;
      const n = IADE_GORUNUMLERI.length + satistan;
      if (iadeler.length !== n || iadeler.some((r) => r.total !== 10_000 || r.approverName == null)) failures.push(`iade: bugünün iadeleri ${JSON.stringify(iadeler.map((r) => [r.no, r.total, r.approverName]))}`);
      const z = (await a.call('mudur', 'GET', '/cash/day')).summary;
      if (z.oncekiGunIadeleri?.count !== n || z.oncekiGunIadeleri?.cash !== n * 10_000) failures.push(`iade: Z'nin önceki gün iadeleri ${JSON.stringify(z.oncekiGunIadeleri ?? null)}`);
    } catch (e) {
      failures.push(`iade: ${String(e?.message ?? e).split('\n')[0]}`);
    }
    // İngilizce seçili kasa (KP-13 çevirisi): ürün listesinin ikincil satırı ve çekmecenin Mağaza bilgileri bölümü (başlık,
    // alanlar, ipuçları, satış birimleri, nitelik satırları, düğmeler, yer tutucular, erişilebilir adlar) İngilizce, Türkçe
    // sözcük ve harf yok; telefonda, en dar telefonda (320 px), küçük kasa bilgisayarında ve bilgisayarda taşma ve 44 px
    // kuralı da. Yer tutucusu kutusuna sığar (overflowReport yer tutucunun kırpılmasını görmez; Türkçesi ayrı iş: KALANLAR)
    for (const viewport of ['telefon', 'kucuk-telefon', 'kucuk-pc', 'bilgisayar']) {
      const { context, page, problems } = await openContext(browser, viewport, a.tokens.patron, { dil: 'en' });
      try {
        /** Kapsamdaki görünür, boş kutulardan yer tutucusu kutunun içine sığmayanlar ("metin: gereken>olan px") */
        const kirpikYerTutucular = (kapsam) =>
          page.evaluate((sec) => {
            const out = [];
            for (const el of document.querySelectorAll(sec)) {
              if (!(el instanceof HTMLInputElement) || !el.placeholder || el.value || !el.offsetParent) continue;
              const cs = getComputedStyle(el);
              const span = document.createElement('span');
              span.textContent = el.placeholder;
              Object.assign(span.style, { position: 'absolute', visibility: 'hidden', whiteSpace: 'pre', font: cs.font, letterSpacing: cs.letterSpacing });
              document.body.append(span);
              const gereken = span.getBoundingClientRect().width;
              span.remove();
              // İçerik kutusu (Chrome'da input'un clientWidth'i dolguyu zaten düşer: kutunun eninden hesaplanır)
              const olan = el.getBoundingClientRect().width - ['borderLeftWidth', 'borderRightWidth', 'paddingLeft', 'paddingRight'].reduce((t, k) => t + parseFloat(cs[k]), 0);
              if (gereken > olan + 0.5) out.push(`${el.placeholder}: ${Math.ceil(gereken)}>${Math.floor(olan)} px`);
            }
            return out;
          }, kapsam);
        const adimlar = [
          ['liste', '/yonetim/menu', 'input[type="search"]', async () => {
            await page.getByRole('searchbox', { name: 'Search products' }).fill('6001234500012', { timeout: 5000 });
            const satir = page.getByText('Local · PIL-WHT-5070 · White · 50x70', { exact: true }).filter({ visible: true }).first();
            await satir.waitFor({ timeout: 5000 });
            return [await satir.textContent()];
          }],
          ['urun', yollar['@urun'], 'section[aria-labelledby="magaza-bilgileri"] input', async () => {
            const d = page.getByRole('dialog').first();
            await d.getByRole('heading', { name: 'Store details' }).waitFor({ timeout: 5000 });
            await d.getByRole('button', { name: 'Add attribute' }).click({ timeout: 5000 });
            await d.getByRole('button', { name: 'Remove attribute 3' }).scrollIntoViewIfNeeded({ timeout: 5000 });
            return page.evaluate(() => {
              const bolum = document.querySelector('section[aria-labelledby="magaza-bilgileri"]');
              if (!bolum) return ['(bölüm yok)'];
              const out = [];
              const walker = document.createTreeWalker(bolum, NodeFilter.SHOW_TEXT);
              for (let n = walker.nextNode(); n; n = walker.nextNode()) out.push(n.nodeValue ?? '');
              for (const el of bolum.querySelectorAll('[aria-label], [title], [placeholder]')) out.push(el.getAttribute('aria-label') ?? '', el.getAttribute('title') ?? '', el.getAttribute('placeholder') ?? '');
              for (const o of bolum.querySelectorAll('option')) out.push(o.textContent ?? '');
              return out.map((x) => x.trim()).filter(Boolean);
            });
          }],
        ];
        for (const [ad, yol, kutular, act] of adimlar) {
          problems.length = 0;
          await page.goto(server.base + yol, { waitUntil: 'domcontentloaded' });
          await settle(page);
          try {
            const once = await kirpikYerTutucular(kutular);
            const metinler = await act();
            await settle(page);
            const turkce = metinler.filter((x) => TURKCE.test(x));
            if (turkce.length) problems.push(`İngilizcede Türkçe kaldı: ${turkce.slice(0, 6).join(' | ')}`);
            const kirpik = [...new Set([...once, ...(await kirpikYerTutucular(kutular))])];
            if (kirpik.length) problems.push(`yer tutucu kırpılıyor: ${kirpik.join(' | ')}`);
          } catch (e) {
            problems.push(`durum kurulamadı (İngilizce ${ad}): ${String(e?.message ?? e).split('\n')[0]}`);
          }
          await denetle(page, problems, { viewport, role: 'patron', ad: `İngilizce › ${ad}`, sinif: 'temiz', slug: `en-${ad}` });
        }
      } finally {
        await context.close();
      }
    }
    // Çağrı ekranı oturumsuz: sunucu 403 profil_kapali verir, ekran nedenini şubenin dilinde söyler (cihazın dili Türkçe de olsa)
    {
      const { context, page, problems } = await openContext(browser, 'telefon', null);
      try {
        await page.goto(`${server.base}/cagri`, { waitUntil: 'domcontentloaded' });
        await page.getByText('Call screen: not used in a store branch', { exact: true }).waitFor({ timeout: 8000 });
        pages++;
        for (const p of problems.filter((x) => !/^istek 403: GET \/api\/public\/board$/.test(x) && !/^konsol: Failed to load resource.*403/.test(x))) failures.push(`perakende · telefon · /cagri: ${p}`);
      } catch (e) {
        failures.push(`perakende · telefon · /cagri: ${String(e?.message ?? e).split('\n')[0]}`);
      } finally {
        await context.close();
      }
    }
    pages += await ekranDili(browser, server, a, failures);
    await siparislerIngilizce(browser, server, a, { yastik }, failures, denetle);
    // Yönetim › Ürünler ve yönetim kabuğu şubenin dilinde (KS25)
    await yonetimIngilizce(browser, server, a, yastik, failures, denetle);
    // Raporlar, Genel bakış ve Patron ekranı şubenin dilinde (KS36)
    await raporlarIngilizce(browser, server, a, failures, denetle);
    // Denetim kaydı, Ağ ve uzaktan erişim, Hata kaydı ve komut paleti şubenin dilinde (KS37)
    await yonetimKalanIngilizce(browser, server, a, failures, denetle);
    // Yönetim › Stok'un durum sekmeleri ve CSV'si şubenin dilinde (ekran ve indirilen dosya)
    await stokSuzgecIngilizce(browser, server, a, failures, denetle);
    // Ürünü kasada olmayan belge ve "Ürünleri yenile" iki dilde
    await urunYenileAkisi(browser, server, a, failures, denetle);
    await kasaIngilizce(browser, server, a, denetle);
    await gunSonuIngilizce(browser, server, a, denetle);
    await zEkraniIngilizce(browser, server, a, denetle);
    const oncekiSatis = await iadeKoduAkisi(browser, server, a, { yastik, cash }, failures, denetle);
    await degisimAkisi(browser, server, a, { yastik, hediye, cash, oncekiSatis }, failures, denetle);
    // Mağazanın bir günü uçtan uca (KS30): günü kapatıp ertesi günü açar, en sona
    await magazaninGunu(browser, server, a, { yastik }, failures);
  } catch (e) {
    failures.push(`kurulum: ${String(e?.message ?? e).split('\n')[0]}`);
  } finally {
    await server.stop();
    await fake.close();
  }
  return { failures, pages, kp15: [...kp15].map(([ad, s]) => `${ad}: ${[...s].join(', ')}`) };
}

/**
 * Kasa ekranı şubenin dilinde (KS11): seçimsiz cihaz (şubenin dili İngilizce) Kasa'yı İngilizce açar. Açık günün başlığı,
 * eylem şeridi, açılış nakdi satırı, ara rapor başlığı, kasa hareketleri ve vardiya devirleri kartı; harcama, teslim
 * (Başka ve hata iletileriyle) ve kasaya giriş pencereleri, şirket kartı seçiliyken alt başlık; açılış nakdini düzelt
 * (rakam görende neden alanı ve ipucu); kasayı devret (devralan seçilince PIN alanı); dünden kalan günün şeridi; Günü aç
 * kartı (beklenen açılış, "Bu tutarı yaz" şubenin parasıyla: "KES 5,000"; kör kasiyerde sayım notu), sayımsız kapanan gün;
 * bugünün gün sonu alındı kartı ve yeniden açma; geçmiş günler listesi (patron). Görünen metin, gizli metin, erişilebilir
 * adlar ve yer tutucularda Türkçe yok. Veri (kişi adları, kullanıcının yazdığı açıklama) ve başka dilimlerin parçaları
 * denetimin dışında: ara raporun gövdesi ve devir penceresinin sayım bölümü (gün sonu ve Z ekranının dilimleri), pencerenin
 * Kapat düğmesinin adı (ortak bileşenler). Telefonda, en dar telefonda, bilgisayarda ve dokunmatik kasa bilgisayarında;
 * taşma ve 44 px kuralı `denetle` ile. Durumlar GET /cash/day yanıtı sayfada değiştirilerek kurulur; yazma yalnız baştaki
 * hareketler ve ara sayım (taramanın sonunda)
 */
async function kasaIngilizce(browser, server, a, denetle) {
  const TR = /[çğıöşüÇĞİÖŞÜ]|(?<![\p{L}\d])(?:kasa|günü?|tutar|kaydet|kime|banka|başka|neden|kategori|açıklama|devralan|devret|tuttu|fark|harcama|teslim|giriş|zorunlu|isteğe|vazgeç|adisyon|föy|sayım|açılış|bugün|geçmiş|ödeme|nakit|kör|ara rapor)(?![\p{L}\d])/iu;
  // Ortak bileşenlerin (src/components/ui) kendi adları başka dilimin işi
  const ORTAK = new Set(['Kapat']);
  const boot = await a.call('patron', 'GET', '/bootstrap');
  // Veri: kişi adları ve buradaki açıklamalar (uzundan kısaya: "Müdür" "Kasa"dan önce silinir)
  const veri = [...boot.users.map((u) => u.name), 'Cleaning supplies', 'Evening drop', 'Change'].sort((x, y) => y.length - x.length);
  const temizle = (s) => veri.reduce((t, ad) => t.split(ad).join(' '), s);
  // Baştaki veri: hareketler (teslim Banka'ya; kayıtta "Banka", ekranda "Bank") ve bir ara sayım
  await a.call('patron', 'POST', '/cash/movements', { kind: 'harcama', amount: 45_000, description: 'Cleaning supplies' });
  await a.call('patron', 'POST', '/cash/movements', { kind: 'teslim', amount: 100_000, description: 'Evening drop', recipientName: 'Banka' });
  await a.call('patron', 'POST', '/cash/movements', { kind: 'giris', amount: 20_000, description: 'Change' });
  await a.call('kasa', 'POST', '/cash/shift-counts', { countedCash: 300_000, toUserId: null });
  // İş günü (İstanbul, 05:00'te döner) ve dünü
  const gun = (ms) => new Date(ms + 3 * 3600e3 - 5 * 3600e3).toISOString().slice(0, 10);
  const dun = gun(Date.now() - 86_400_000);

  /**
   * Kapsamın metinleri: metin düğümleri ve erişilebilir ad, başlık, yer tutucu. `kip`: 'leaf' sayfanın gövdesi (ara raporun
   * yalnız başlığı ve içindeki hareket ve devir kartları), 'devir' devir penceresi (sayım bölümü hariç)
   */
  const metinler = (kok, kip) =>
    kok.evaluate((el, kip) => {
      const k = el.cloneNode(true);
      const out = [];
      if (kip === 'leaf') {
        const h = [...k.querySelectorAll('h2')].find((x) => x.textContent.trim() === 'Interim report (X)');
        const z = h?.closest('.space-y-3');
        if (z) {
          for (const c of [...z.children]) if (!/Cash movements|Shift handovers/.test(c.textContent)) c.remove();
          out.push(h.textContent);
        }
      }
      if (kip === 'devir') k.querySelector('.space-y-5')?.firstElementChild?.remove();
      const w = document.createTreeWalker(k, NodeFilter.SHOW_TEXT);
      for (let n = w.nextNode(); n; n = w.nextNode()) out.push(n.nodeValue ?? '');
      for (const e of k.querySelectorAll('[aria-label], [title], [placeholder]')) out.push(e.getAttribute('aria-label') ?? '', e.getAttribute('title') ?? '', e.getAttribute('placeholder') ?? '');
      return out.map((x) => x.trim()).filter(Boolean);
    }, kip ?? null);
  const kontrol = (problems, ad, liste) => {
    const turkce = liste.filter((x) => !ORTAK.has(x)).map(temizle).filter((x) => TR.test(x));
    if (turkce.length) problems.push(`${ad}: İngilizcede Türkçe kaldı: ${[...new Set(turkce)].slice(0, 8).join(' | ')}`);
  };
  /** GET /cash/day yanıtı sayfada değişmiş olarak yeniden açar, `fn`'den sonra (hata olsa da) gerçek yanıta döner */
  const gunDegistir = async (page, degistir, fn) => {
    await page.route('**/api/cash/day', async (route) => {
      const res = await route.fetch();
      await route.fulfill({ response: res, json: degistir(await res.json()) });
    });
    try {
      await page.reload({ waitUntil: 'domcontentloaded' });
      await settle(page);
      await fn();
    } finally {
      await page.unroute('**/api/cash/day');
    }
  };

  for (const [viewport, role] of [['telefon', 'kasa'], ['bilgisayar', 'patron'], ['kucuk-telefon', 'patron'], ['dokunmatik-pc', 'kasa']]) {
    const { context, page, problems } = await openContext(browser, viewport, a.tokens[role], {});
    const adim = async (ad, fn) => {
      problems.length = 0;
      try {
        await fn();
        await settle(page);
      } catch (e) {
        problems.push(`durum kurulamadı (${ad}): ${String(e?.message ?? e).split('\n')[0]}`);
        await page.screenshot({ path: join(ROOT, `e2e/out/perakende-kasa-en-${viewport}-${role}-${ad}-hata.png`) }).catch(() => undefined);
      }
      await denetle(page, problems, { viewport, role, ad: `kasa İngilizce › ${ad}`, sinif: 'temiz', slug: `kasa-en-${ad}` });
    };
    const leaf = page.locator('section.lp-leaf');
    const sekmeler = page.getByRole('tablist', { name: 'Till view' });
    const sayfa = async () => [...(await metinler(page.locator('header.lp-side').first())), ...((await sekmeler.count()) ? await metinler(sekmeler.first()) : []), ...(await metinler(leaf, 'leaf'))];
    try {
      await page.goto(`${server.base}/kasa`, { waitUntil: 'domcontentloaded' });
      await settle(page);
      const patron = role === 'patron';
      await adim('gun', async () => {
        await leaf.getByRole('heading', { name: 'Cash movements', exact: true }).waitFor({ timeout: 8000 });
        await leaf.getByText('To: Bank', { exact: false }).first().waitFor({ timeout: 5000 });
        await leaf.getByText('· interim count', { exact: false }).first().waitFor({ timeout: 5000 });
        if ((await page.evaluate(() => document.documentElement.lang)) !== 'en') problems.push('sayfanın dili İngilizce değil');
        kontrol(problems, 'açık gün', await sayfa());
      });
      for (const [dugme, ad] of [['Expense', 'harcama'], ['Cash drop', 'teslim'], ['Cash in', 'giris']]) {
        await adim(ad, async () => {
          await leaf.getByRole('button', { name: dugme, exact: true }).click({ timeout: 5000 });
          const d = page.getByRole('dialog', { name: dugme });
          await d.waitFor({ timeout: 5000 });
          // Boş kayıt: tutarın (ve teslimde alıcının) iletisi
          await d.getByRole('button', { name: /^Save / }).click({ timeout: 5000 });
          await d.getByText('Enter the amount', { exact: true }).waitFor({ timeout: 5000 });
          if (ad === 'teslim') {
            await d.getByText('Choose who received the cash', { exact: true }).waitFor({ timeout: 5000 });
            await d.getByRole('button', { name: 'Other', exact: true }).click({ timeout: 5000 });
            await d.getByRole('textbox', { name: 'Recipient’s name' }).waitFor({ timeout: 5000 });
          }
          // Şirket kartı seçeneği panel bağlıyken (kategorileriyle); varsa seçilip alt başlığı da taranır
          const kart = d.getByRole('button', { name: 'Company card', exact: true });
          if (ad === 'harcama' && (await kart.count())) {
            await kart.click({ timeout: 5000 });
            await d.getByText('An expense paid with the company card; not taken from the till cash', { exact: true }).waitFor({ timeout: 5000 });
          }
          kontrol(problems, ad, await metinler(d));
        });
        await page.keyboard.press('Escape');
        await page.getByRole('dialog').waitFor({ state: 'hidden', timeout: 5000 }).catch(() => undefined);
      }
      await adim('acilis-duzelt', async () => {
        // Rakam gören rolde beklenen açılış şimdikine eşitlenir: farklı tutarda neden alanı ve ipucu açılır
        await gunDegistir(
          page,
          (j) => (j.day && !j.blind ? { ...j, openingExpected: j.day.openingCash } : j),
          async () => {
            await leaf.getByRole('button', { name: 'Correct', exact: true }).click({ timeout: 8000 });
            const d = page.getByRole('dialog', { name: 'Correct opening cash' });
            await d.waitFor({ timeout: 5000 });
            for (const k of '1234') await d.getByRole('button', { name: k, exact: true }).click({ timeout: 5000 });
            if (patron) await d.getByText(/^\D*[\d,]+ (under|over) the expected amount; a reason is required$/).waitFor({ timeout: 5000 });
            kontrol(problems, 'açılış düzeltmesi', await metinler(d));
          },
        );
      });
      await page.keyboard.press('Escape');
      await adim('devret', async () => {
        await page.getByRole('button', { name: 'Hand over till', exact: true }).first().click({ timeout: 5000 });
        const d = page.getByRole('dialog', { name: 'Hand over till' });
        await d.waitFor({ timeout: 5000 });
        await d.getByRole('group', { name: 'Taking over' }).getByRole('button').first().click({ timeout: 5000 });
        await d.getByText('PIN of the person taking over', { exact: false }).first().waitFor({ timeout: 5000 });
        await d.getByRole('button', { name: 'Show PIN' }).waitFor({ timeout: 5000 });
        kontrol(problems, 'devret', await metinler(d, 'devir'));
      });
      await page.keyboard.press('Escape');
      await adim('dunden-kalan', async () => {
        await gunDegistir(
          page,
          (j) => ({ ...j, day: { ...j.day, date: dun }, stale: `Dünün günü açık (dün, Z ${j.day.zNo}). Önce gün sonunu alın` }),
          async () => {
            await page.getByRole('alert').filter({ hasText: /^Yesterday’s day is still open \(\d+ \w+, Z \d+\)\. Run end of day first/ }).waitFor({ timeout: 8000 });
            kontrol(problems, 'dünden kalan gün', await sayfa());
          },
        );
      });
      await adim('gunu-ac', async () => {
        const yeniGun = (j) => ({
          ...j,
          day: null,
          summary: null,
          movements: [],
          shiftCounts: [],
          closedToday: null,
          countDue: { ...j.day, date: dun, closedAt: Date.now() - 3600e3 },
          opening: j.blind ? { check: true } : { suggested: 500_000, source: 'lafpos', fromDate: dun }, // eski-ad: açılış kaynağının telde değeri
        });
        await gunDegistir(page, yeniGun, async () => {
        await leaf.getByRole('heading', { name: 'Open the day', exact: true }).waitFor({ timeout: 8000 });
        await leaf.getByText(/was closed without a count$/).waitFor({ timeout: 5000 });
        if (patron) {
          await leaf.getByRole('button', { name: 'Use this amount', exact: true }).click({ timeout: 5000 });
          // Tuş takımının metni şubenin parasıyla: tam şilin, binlik virgül ("KES 5,000"; "5.000" ya da "5,0001" değil)
          const kutu = leaf.locator('output[aria-label="Opening cash"]');
          const sayi = async () => (await kutu.textContent()).replace(/^\D+/, '');
          if ((await sayi()) !== '5,000') problems.push(`"Use this amount" tutarı ${JSON.stringify(await kutu.textContent())} (beklenen 5,000)`);
          await page.keyboard.press('1');
          if ((await sayi()) !== '50,001') problems.push(`yazılan tutarın arkasına rakam: ${JSON.stringify(await kutu.textContent())} (beklenen 50,001)`);
          // Önerilenden farklı açılışta neden alanı ve ipucu (şubenin parasıyla)
          await leaf.getByText(/^Opening is \D*45,001 over the expected amount; a reason is required$/).waitFor({ timeout: 5000 });
        } else await leaf.getByText('Count the drawer and enter it; it’s compared with the previous day’s carry-over', { exact: true }).waitFor({ timeout: 5000 });
        kontrol(problems, 'günü aç', await sayfa());
        });
      });
      await adim('gun-sonu-alindi', async () => {
        await gunDegistir(
          page,
          (j) => ({ ...j, day: null, summary: null, movements: [], shiftCounts: [], closedToday: { ...j.day, closedAt: Date.now(), needsCount: true }, countDue: null, opening: null }),
          async () => {
            await leaf.getByRole('heading', { name: 'Today’s end of day is done', exact: true }).waitFor({ timeout: 8000 });
            await leaf.getByRole('button', { name: 'Reopen the day', exact: true }).waitFor({ timeout: 5000 });
            await leaf.getByText('The day was closed without a count', { exact: true }).waitFor({ timeout: 5000 });
            kontrol(problems, 'gün sonu alındı', await sayfa());
          },
        );
      });
      if (patron) {
        await adim('gecmis', async () => {
          const gunler = /\/api\/cash\/days\?/;
          await page.route(gunler, async (route) => {
            const j = await a.call('patron', 'GET', '/cash/day');
            const d = { ...j.day, closedAt: Date.now() };
            await route.fulfill({ json: [{ ...d, id: 'g1', date: dun, netSales: 1_234_500, cashDiff: null, receipts: 12 }, { ...d, id: 'g2', zNo: d.zNo - 1, date: gun(Date.now() - 2 * 86_400_000), netSales: 800_000, cashDiff: -5_000, receipts: 7 }] });
          });
          await page.reload({ waitUntil: 'domcontentloaded' });
          await settle(page);
          await page.getByRole('tab', { name: 'Past days', exact: true }).click({ timeout: 5000 });
          await leaf.getByText('No count sheet', { exact: true }).waitFor({ timeout: 5000 });
          await leaf.getByText('Receipts: 12', { exact: true }).waitFor({ timeout: 5000 });
          kontrol(problems, 'geçmiş günler', await sayfa());
          await page.unroute(gunler);
        });
      }
    } finally {
      await context.close();
    }
  }
}

/**
 * Z ekranı ve gün sonu özeti şubenin dilinde (KS13): seçimsiz cihazda (şubenin dili İngilizce) Kasa'nın ara raporu (X),
 * gün sonu penceresinin "Kasayı say" adımındaki hareket bölümü, gün kapanınca sonuç özeti ve katlı ayrıntılı Z raporu
 * İngilizce: görünen metin, erişilebilir ad ve başlıklarda Türkçe yok. Mağazada kafe satırları yok: "Yazarkasadan
 * geçmeyen" bloğu (İngilizcesi dahil) ve iptaldeki "hazırlandıktan sonra"; Banka'ya teslim ekranda "Bank". Gün kapanmaz:
 * kapanış isteği sayfada yanıtlanır (günün gerçek özeti ve panel raporu, kapanmış gibi; yazarkasa dışı ödeme ve hazırlandıktan
 * sonra iptal eklenerek, yani kapı sınanır), WhatsApp metni de. Gün sonu penceresinin kendi metinleri ve düğmeleri başka
 * dilimin (KS12): adımlar dilden bağımsız geçilir (tuş takımı ve pencerenin alt çubuğunun son düğmesi), yalnız bu dilimin
 * parçaları taranır. Veri (kişi, ürün ve ödeme türü adları, hareket açıklamaları) denetimin dışında. Patron ve kör kasiyer;
 * telefon, en dar telefon (320 px), bilgisayar ve dokunmatik kasa bilgisayarı; taşma ve 44 px kuralı `denetle` ile
 */
async function zEkraniIngilizce(browser, server, a, denetle) {
  const TR = /[çğıöşüÇĞİÖŞÜ]|(?<![\p{L}\d])(?:kasa|gün|ciro|tutar|kime|banka|nakit|kart|teslim|harcama|iptal|ikram|zayi|toplam|satış|adisyon|matrah|sayım|sayılan|devreden|tuttu|fark|kopyala|yazdır|gönder|indir|açılış|kapanış|yazarkasa|ort|bugün|ödeme|özet)(?![\p{L}\d])/iu;
  /** Mağazada olmaması gereken kafe satırları (iki dilde) */
  const KAFE_SATIRI = /Yazarkasadan geçmeyen|Not through the fiscal device|hazırlandıktan sonra|after preparation/;
  const boot = await a.call('patron', 'GET', '/bootstrap');
  const x = await a.call('patron', 'GET', '/cash/day');
  const detay = await a.call('patron', 'GET', `/cash/days/${x.day.id}`);
  const veri = [...boot.users.map((u) => u.name), ...boot.paymentMethods.map((m) => m.name), ...detay.summary.topProducts.map((p) => p.name), ...detay.movements.map((m) => m.description).filter(Boolean)].sort((p, q) => q.length - p.length);
  const temizle = (s) => veri.reduce((t, ad) => t.split(ad).join(' '), s);
  /** Kökün metinleri: metin düğümleri, erişilebilir ad, başlık ve yer tutucu */
  const metinler = (kok) =>
    kok.evaluate((el) => {
      const out = [];
      const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let n = w.nextNode(); n; n = w.nextNode()) out.push(n.nodeValue ?? '');
      for (const e of [el, ...el.querySelectorAll('*')]) for (const at of ['aria-label', 'title', 'placeholder']) if (e.hasAttribute(at)) out.push(e.getAttribute(at));
      return out.map((t) => t.trim()).filter(Boolean);
    });
  /** Z ekranının (ZView) kökü: başlığının en yakın `.space-y-3` kabı */
  const zMetinleri = (baslik) =>
    baslik.evaluate((el) => {
      const k = el.closest('.space-y-3');
      const out = [];
      const w = document.createTreeWalker(k, NodeFilter.SHOW_TEXT);
      for (let n = w.nextNode(); n; n = w.nextNode()) out.push(n.nodeValue ?? '');
      for (const e of k.querySelectorAll('*')) for (const at of ['aria-label', 'title', 'placeholder']) if (e.hasAttribute(at)) out.push(e.getAttribute(at));
      return out.map((t) => t.trim()).filter(Boolean);
    });
  const kontrol = (problems, ad, liste) => {
    const turkce = liste.map(temizle).filter((t) => TR.test(t));
    if (turkce.length) problems.push(`${ad}: İngilizcede Türkçe kaldı: ${[...new Set(turkce)].slice(0, 8).join(' | ')}`);
    const kafe = liste.filter((t) => KAFE_SATIRI.test(t));
    if (kafe.length) problems.push(`${ad}: mağazada kafe satırı: ${[...new Set(kafe)].join(' | ')}`);
  };

  for (const [viewport, role] of [['telefon', 'patron'], ['kucuk-telefon', 'patron'], ['bilgisayar', 'patron'], ['dokunmatik-pc', 'kasa'], ['kucuk-telefon', 'kasa']]) {
    const { context, page, problems } = await openContext(browser, viewport, a.tokens[role], {});
    const kor = role !== 'patron';
    const adim = async (ad, fn) => {
      problems.length = 0;
      try {
        await fn();
        await settle(page);
      } catch (e) {
        problems.push(`durum kurulamadı (${ad}): ${String(e?.message ?? e).split('\n')[0]}`);
        await page.screenshot({ path: join(ROOT, `e2e/out/perakende-z-en-${viewport}-${role}-${ad}-hata.png`) }).catch(() => undefined);
      }
      await denetle(page, problems, { viewport, role, ad: `Z İngilizce › ${ad}`, sinif: 'temiz', slug: `z-en-${ad}` });
    };
    const leaf = page.locator('section.lp-leaf');
    try {
      // Açık satışlar gün sonunu tutmasın; kapanış ve WhatsApp metni sayfada yanıtlanır (gün açık kalır; metnin kendisi ve
      // kopyalama düğmesi gerçekten kapanan günde denetlenir: `magazaninGunu`)
      await page.route('**/api/cash/open-orders', (route) => route.fulfill({ json: { blind: kor, orders: [] } }));
      await page.route(/\/api\/cash\/days\/[^/]+\/whatsapp$/, (route) => route.fulfill({ json: { text: 'Z' } }));
      // Yazarkasası olmayan mağazada (M-K2) fişin fotoğraf kartı hiç çizilmez: durumu da sorulmaz
      page.on('request', (r) => {
        if (/\/api\/sync\/lafmaliyet\/gun\/[^/]+\/fotograf$/.test(r.url())) problems.push('yazarkasası olmayan mağazada gün sonu fişinin fotoğrafı soruldu');
      });
      await page.route('**/api/cash/day/close', (route) => {
        const s = detay.summary;
        const summary = { ...s, countedCash: s.expectedCash - 500, cashDiff: -500, offDevice: { card: 12_000, cash: 3_000 }, voidAfterSendCount: 2, voided: s.voided + 3_000 };
        return route.fulfill({ json: { day: { ...detay.day, closedAt: Date.now(), trainingDay: false }, summary: kor ? null : summary, lafmaliyet: kor ? null : detay.lafmaliyet, blind: kor } });
      });
      await page.goto(`${server.base}/kasa`, { waitUntil: 'domcontentloaded' });
      await settle(page);
      if (!kor) {
        await adim('ara-rapor', async () => {
          const h = leaf.getByRole('heading', { name: 'Interim report (X)', exact: true });
          await h.waitFor({ timeout: 8000 });
          await leaf.getByRole('heading', { name: 'Sales and cash breakdown', exact: true }).waitFor({ timeout: 5000 });
          kontrol(problems, 'ara rapor', await zMetinleri(h));
        });
      }
      const pencere = page.getByRole('dialog').last();
      await adim('hareketler', async () => {
        await page.getByRole('button', { name: 'End of day (Z)' }).filter({ visible: true }).first().click({ timeout: 5000 });
        const bolum = pencere.locator('section[aria-labelledby]').filter({ has: page.getByRole('heading', { name: 'Cash movements', exact: true }) });
        await bolum.waitFor({ timeout: 8000 });
        await bolum.getByRole('button', { name: 'Add expense', exact: true }).waitFor({ timeout: 5000 });
        await bolum.getByText('To: Bank', { exact: false }).first().waitFor({ timeout: 5000 });
        kontrol(problems, 'kasayı say › hareketler', await metinler(bolum));
      });
      await adim('ozet', async () => {
        // Sayım 1 (kalan açılıştan az: teslim yok, alıcı istenmez); adımlar alt çubuğun son düğmesiyle
        await pencere.getByRole('button', { name: '1', exact: true }).filter({ visible: true }).first().click({ timeout: 5000 });
        for (let i = 0; i < 3; i++) {
          await pencere.locator('div.border-t.pt-3').last().locator('button').last().click({ timeout: 5000 });
          await page.waitForTimeout(300);
        }
        const ozet = page.locator('section[aria-label="End of day summary"]');
        await ozet.waitFor({ timeout: 8000 });
        await ozet.getByText(/^Detailed end of day saved/).waitFor({ timeout: 5000 });
        if (kor) await ozet.getByText('Your count was saved; the difference is on the manager’s screen.', { exact: true }).waitFor({ timeout: 5000 });
        else {
          await ozet.getByText('Cash difference', { exact: true }).waitFor({ timeout: 5000 });
          await ozet.getByText(/^To:/).first().waitFor({ timeout: 5000 });
          await ozet.getByText('Bank', { exact: true }).first().waitFor({ timeout: 5000 });
        }
        kontrol(problems, 'gün sonu özeti', await metinler(ozet));
        if ((await page.getByText(/fiscal receipt|fotoğraf/i).count()) > 0) problems.push('gün sonu sonucunda yazarkasa fişinin fotoğraf kartı var');
      });
      if (!kor) {
        await adim('z-raporu', async () => {
          await page.getByRole('dialog').last().locator('details > summary').click({ timeout: 5000 });
          const h = page.getByRole('dialog').last().locator('details h2').first();
          await h.waitFor({ timeout: 5000 });
          const z = page.getByRole('dialog').last().locator('details');
          await z.getByRole('heading', { name: 'Asil admin panel report', exact: true }).waitFor({ timeout: 5000 });
          await z.getByText('Voided', { exact: true }).waitFor({ timeout: 5000 });
          await z.getByText(/^To: Bank/).first().waitFor({ timeout: 5000 });
          kontrol(problems, 'ayrıntılı Z raporu', await zMetinleri(h));
        });
      }
    } finally {
      await context.close();
    }
  }
}

/**
 * Gün sonu akışı şubenin dilinde (KS12): seçimsiz cihaz (şubenin dili İngilizce) Kasa'dan gün sonunu İngilizce açar. Açık
 * satışlar adımı (toplu kapatılabilen satış, kısmen ödenmiş ve başka cihazda açık satış: adı ve elle kapatma nedeni
 * İngilizce) ve Hepsini kapat onayı; Kasayı say (banknot sayacıyla: beş "One more ... 1,000" tuş takımına şubenin
 * parasıyla "5,000" yazar, arkasına yazılan rakam "50,001"), Devredecek nakit (hepsini teslim, alıcısız devamın iletisi,
 * Banka "Bank" yazar), Günü kapat özeti (kime ve bugünkü hareketler satırında "Bank") ve sayımsız kapanışın uyarısı.
 * Görünen metin, gizli metin, erişilebilir adlar ve yer tutucularda Türkçe yok. Veri (kişi adları, hareket açıklamaları)
 * ve başka dilimlerin parçaları denetimin dışında: sayım adımının kasa hareketleri bölümü (gün sonu özetinin bloğu, KS13),
 * pencerenin Kapat düğmesinin adı. Telefonda, en dar telefonda, bilgisayarda ve dokunmatik kasa bilgisayarında; taşma
 * ve 44 px kuralı `denetle` ile. Açık satışlar ve banknot sayacı ayarı sayfada değiştirilerek kurulur; hiçbir şey yazılmaz,
 * gün kapatılmaz
 */
async function gunSonuIngilizce(browser, server, a, denetle) {
  const TR = /[çğıöşüÇĞİÖŞÜâ]|(?<![\p{L}\d])(?:kasa|günü?|tutar|kaydet|kime|banka|başka|neden|devret|tuttu|fark|harcama|teslim|giriş|zorunlu|isteğe|vazgeç|adisyon|sayım|sayılan|beklenen|eksik|fazla|kalem|açık|masa|paket|tezgah|devam|geri|kapat|hepsini|sistem|işlem|bahşiş|ödenmez|iptal|nakit|kör)(?![\p{L}\d])/iu;
  const ORTAK = new Set(['Kapat']);
  const boot = await a.call('patron', 'GET', '/bootstrap');
  // Veri: kişi adları, hareket açıklamaları (kasaIngilizce'nin hareketleri) ve buradaki müşteri adı
  const veri = [...boot.users.map((u) => u.name), 'Cleaning supplies', 'Evening drop', 'Change', 'Wanjiru'].sort((x, y) => y.length - x.length);
  const temizle = (s) => veri.reduce((t, ad) => t.split(ad).join(' '), s);
  /** Pencerenin metinleri: metin düğümleri ve erişilebilir ad, başlık, yer tutucu; kasa hareketleri bölümü (KS13) hariç */
  const metinler = (kok) =>
    kok.evaluate((el) => {
      const k = el.cloneNode(true);
      for (const h of k.querySelectorAll('section > div h4')) if (/^(Kasa hareketleri|Cash movements)$/.test(h.textContent.trim())) h.closest('section').remove();
      const out = [];
      const w = document.createTreeWalker(k, NodeFilter.SHOW_TEXT);
      for (let n = w.nextNode(); n; n = w.nextNode()) out.push(n.nodeValue ?? '');
      for (const e of k.querySelectorAll('[aria-label], [title], [placeholder]')) out.push(e.getAttribute('aria-label') ?? '', e.getAttribute('title') ?? '', e.getAttribute('placeholder') ?? '');
      return out.map((x) => x.trim()).filter(Boolean);
    });
  const kontrol = (problems, ad, liste) => {
    const turkce = liste.filter((x) => !ORTAK.has(x)).map(temizle).filter((x) => TR.test(x));
    if (turkce.length) problems.push(`${ad}: İngilizcede Türkçe kaldı: ${[...new Set(turkce)].slice(0, 8).join(' | ')}`);
  };
  const simdi = Date.now();
  /** Açık satışlara eklenen üç satış: toplu kapatılabilen (mağazanın tezgâh satışı), kısmen ödenmiş masa, başka cihazda açık paket */
  const ekSatislar = (kor) =>
    [
      { id: 'e2e-ks12-a', no: 901, type: 'tezgah', label: 'Tezgâh', waiterName: null, items: 2, empty: false, openedAt: simdi - 3600e3, updatedAt: simdi, total: 150_000, paid: 0, manual: null },
      { id: 'e2e-ks12-b', no: 902, type: 'masa', label: 'Masa 4', waiterName: null, items: 1, empty: false, openedAt: simdi - 600e3, updatedAt: simdi, total: 80_000, paid: 20_000, manual: { code: 'paid', reason: 'Ödemesinin bir kısmı alındı; kalanını tahsil edin ya da alınan ödemeyi iptal edin' } },
      { id: 'e2e-ks12-c', no: 903, type: 'paket', label: 'Paket · Wanjiru', waiterName: null, items: 3, empty: false, openedAt: simdi - 60e3, updatedAt: simdi, total: 120_000, paid: 0, manual: { code: 'editing', reason: 'Kasa az önce açtı; başka bir cihazda açık olabilir' } },
    ].map((o) => (kor ? { ...o, total: undefined, paid: undefined } : o));

  for (const [viewport, role] of [['kucuk-telefon', 'patron'], ['telefon', 'kasa'], ['bilgisayar', 'patron'], ['dokunmatik-pc', 'kasa']]) {
    const { context, page, problems } = await openContext(browser, viewport, a.tokens[role], {});
    const adim = async (ad, fn) => {
      problems.length = 0;
      try {
        await fn();
        await settle(page);
      } catch (e) {
        problems.push(`durum kurulamadı (${ad}): ${String(e?.message ?? e).split('\n')[0]}`);
        await page.screenshot({ path: join(ROOT, `e2e/out/perakende-gun-sonu-en-${viewport}-${role}-${ad}-hata.png`) }).catch(() => undefined);
      }
      await denetle(page, problems, { viewport, role, ad: `gün sonu İngilizce › ${ad}`, sinif: 'temiz', slug: `gun-sonu-en-${ad}` });
    };
    const pencere = page.getByRole('dialog', { name: /^End of day · Z \d+$/ });
    const ac = async () => {
      await page.getByRole('button', { name: 'End of day (Z)', exact: true }).first().click({ timeout: 8000 });
      await pencere.waitFor({ timeout: 5000 });
    };
    try {
      await page.route('**/api/cash/open-orders', async (route) => {
        const res = await route.fetch();
        const j = await res.json();
        await route.fulfill({ response: res, json: { ...j, orders: [...j.orders, ...ekSatislar(j.blind)] } });
      });
      await page.goto(`${server.base}/kasa`, { waitUntil: 'domcontentloaded' });
      await settle(page);
      await adim('acik-satislar', async () => {
        await ac();
        await pencere.getByRole('heading', { name: /^Open sales · \d+$/ }).waitFor({ timeout: 8000 });
        await pencere.getByText('Table 4', { exact: true }).waitFor({ timeout: 5000 });
        await pencere.getByText('Delivery · Wanjiru', { exact: true }).waitFor({ timeout: 5000 });
        await pencere.getByText('Part of the payment is taken; collect the rest or cancel the payment taken', { exact: true }).first().waitFor({ timeout: 5000 });
        await pencere.getByText('Someone else changed it just now; it may be open on another device', { exact: true }).first().waitFor({ timeout: 5000 });
        if ((await pencere.getByText('Sale', { exact: true }).count()) === 0) problems.push('mağazanın tezgâh satışı "Sale" yazmıyor');
        kontrol(problems, 'açık satışlar', await metinler(pencere));
      });
      await adim('hepsini-kapat', async () => {
        await pencere.getByRole('button', { name: /^Close all/ }).click({ timeout: 5000 });
        const d = page.getByRole('dialog', { name: /^Close the open sales \(\d+\)\?$/ });
        await d.waitFor({ timeout: 5000 });
        await d.getByRole('radio', { name: /Close as no charge/ }).or(d.getByRole('button', { name: /Close as no charge/ })).first().waitFor({ timeout: 5000 });
        kontrol(problems, 'hepsini kapat', await metinler(d));
        await d.getByRole('button', { name: 'Cancel', exact: true }).click({ timeout: 5000 });
        await d.waitFor({ state: 'hidden', timeout: 5000 });
      });
      await page.keyboard.press('Escape');
      await pencere.waitFor({ state: 'hidden', timeout: 5000 }).catch(() => undefined);
      // Açık satış yok ve banknot sayacı açık: pencere sayımdan açılır
      await page.unroute('**/api/cash/open-orders');
      await page.route('**/api/cash/open-orders', async (route) => {
        const res = await route.fetch();
        await route.fulfill({ response: res, json: { ...(await res.json()), orders: [] } });
      });
      await page.route('**/api/bootstrap', async (route) => {
        const res = await route.fetch();
        const j = await res.json();
        await route.fulfill({ response: res, json: { ...j, settings: { ...j.settings, banknoteCount: true } } });
      });
      // Kart satırında önceki günün fişinden değişimle geçen tutar (0.104.0): notu satırın altında, bütün enini kullanır
      await page.route('**/api/cash/day', async (route) => {
        const res = await route.fetch();
        const j = await res.json();
        const slip = j.summary?.payments.find((p) => p.zField !== 'cash');
        if (slip) Object.assign(slip, { oncekiGunden: 30_000, oncekiGundenAdet: 0 });
        await route.fulfill({ response: res, json: j });
      });
      await page.reload({ waitUntil: 'domcontentloaded' });
      await settle(page);
      await adim('say', async () => {
        await ac();
        await pencere.getByRole('heading', { name: 'Count the till', exact: true }).waitFor({ timeout: 8000 });
        if (role === 'patron') {
          const not = pencere.locator('[data-slip-not]').first();
          await not.waitFor({ timeout: 5000 });
          const olcu = await not.evaluate((el) => {
            const satir = el.parentElement.getBoundingClientRect();
            const kutu = el.parentElement.querySelector('input').getBoundingClientRect();
            const n = el.getBoundingClientRect();
            return { metin: el.textContent, satirSayisi: Math.round(n.height / parseFloat(getComputedStyle(el).lineHeight)), oran: n.width / satir.width, altta: n.top >= kutu.bottom, adSigar: el.parentElement.firstElementChild.scrollWidth <= el.parentElement.firstElementChild.clientWidth + 1 };
          });
          if (olcu.satirSayisi > 2 || olcu.oran < 0.85 || !olcu.altta || !/exchanged from an earlier day/.test(olcu.metin)) problems.push(`sayımda değişim notu satırın enini kullanmıyor: ${JSON.stringify(olcu)}`);
          if (!olcu.adSigar) problems.push('sayımda sistem tutarı kutunun altında kalıyor');
          // Notsuz satırlar da: ad ve sistem tutarı kutunun altına girmez (en dar telefonda satır sarar)
          const altinda = await not.evaluate((el) =>
            [...el.parentElement.parentElement.children].filter((satir) => {
              const kutu = satir.querySelector('input')?.getBoundingClientRect();
              if (!kutu) return false;
              const r = document.createRange();
              r.selectNodeContents(satir.firstElementChild);
              return [...r.getClientRects()].some((q) => q.right > kutu.left + 0.5 && q.left < kutu.right && q.bottom > kutu.top && q.top < kutu.bottom);
            }).length);
          if (altinda) problems.push(`sayımda ${altinda} satırın adı ya da sistem tutarı kutunun altında`);
        }
        await pencere.getByRole('button', { name: 'Count note by note', exact: true }).click({ timeout: 5000 });
        const bin = pencere.getByRole('button', { name: /^One more \D*1,000$/ });
        for (let i = 0; i < 5; i++) await bin.click({ timeout: 5000 });
        // Tuş takımının metni şubenin parasıyla: tam şilin, binlik virgül ("5,000"; "5.000" ya da "5,0001" değil)
        const kutu = pencere.locator('output[aria-label="Cash in the drawer"]');
        const sayi = async () => (await kutu.textContent()).replace(/^\D+/, '');
        if ((await sayi()) !== '5,000') problems.push(`banknot sayımının tutarı ${JSON.stringify(await kutu.textContent())} (beklenen 5,000)`);
        kontrol(problems, 'banknot sayacı', await metinler(pencere));
        await pencere.getByRole('button', { name: 'Back to the keypad', exact: true }).click({ timeout: 5000 });
        await page.keyboard.press('1');
        if ((await sayi()) !== '50,001') problems.push(`sayılan tutarın arkasına rakam: ${JSON.stringify(await kutu.textContent())} (beklenen 50,001)`);
        kontrol(problems, 'kasayı say', await metinler(pencere));
      });
      await adim('devir', async () => {
        await pencere.getByRole('button', { name: 'Continue', exact: true }).click({ timeout: 5000 });
        await pencere.getByRole('heading', { name: 'Carry-over cash', exact: true }).waitFor({ timeout: 5000 });
        await pencere.getByRole('button', { name: 'Hand it all over', exact: true }).click({ timeout: 5000 });
        await pencere.getByRole('button', { name: 'Continue', exact: true }).click({ timeout: 5000 });
        await pencere.getByText('Choose who you gave the cash to', { exact: true }).waitFor({ timeout: 5000 });
        kontrol(problems, 'devredecek nakit (alıcısız)', await metinler(pencere));
        await pencere.getByRole('button', { name: 'Bank', exact: true }).click({ timeout: 5000 });
        kontrol(problems, 'devredecek nakit', await metinler(pencere));
      });
      await adim('kapat', async () => {
        await pencere.getByRole('button', { name: 'Continue', exact: true }).click({ timeout: 5000 });
        await pencere.getByRole('heading', { name: /^Close the day · Z \d+$/ }).waitFor({ timeout: 5000 });
        await pencere.getByText('To: Bank', { exact: true }).waitFor({ timeout: 5000 });
        await pencere.getByText(/^Today’s movements: .*cash drop .*\(Bank\)/).waitFor({ timeout: 5000 });
        kontrol(problems, 'günü kapat', await metinler(pencere));
      });
      await adim('sayimsiz', async () => {
        await pencere.getByRole('button', { name: 'Back', exact: true }).click({ timeout: 5000 });
        await pencere.getByRole('button', { name: 'Back', exact: true }).click({ timeout: 5000 });
        await pencere.getByRole('button', { name: 'I can’t count now', exact: true }).click({ timeout: 5000 });
        await pencere.getByText('The day will close without a count', { exact: true }).waitFor({ timeout: 5000 });
        await pencere.getByRole('button', { name: 'Close now', exact: true }).waitFor({ timeout: 5000 });
        kontrol(problems, 'sayımsız kapanış', await metinler(pencere));
      });
      await page.keyboard.press('Escape');
    } finally {
      await context.close();
    }
  }
}

/**
 * Raporlar, Genel bakış ve Patron ekranı şubenin dilinde (KS36): seçimsiz cihazda (şubenin dili İngilizce) patron dört
 * görünümde Patron ekranını, Genel bakışı, Raporlar'ın Ciro'sunu ve mağazada açık sekmelerini gezer. Sayfanın dili `en`;
 * görünen metin, erişilebilir adlar, ipuçları ve seçeneklerde Türkçe harf ve sözcük yok. Veri ayıklanır (kişi, ürün,
 * kategori ve ödeme türü adları); denetlenen metin sayfanın tamamı (kabuk dahil)
 */
async function raporlarIngilizce(browser, server, a, failures, denetle) {
  const TR = TR_INGILIZCE;
  const boot = await a.call('patron', 'GET', '/bootstrap');
  const menu = await a.call('patron', 'GET', '/admin/menu');
  // Panele yapıştırılan listenin sütun adları (panel onları okur). Uyarı, anomali ve kurulum adımları ekranda çevrilir
  const sunucu = ['Ürün; Adet; Tutar (KDV dahil)'];
  const veri = [...boot.users.map((u) => u.name), ...menu.products.map((p) => p.name), ...menu.categories.map((c) => c.name), ...boot.paymentMethods.map((m) => m.name)].filter(Boolean);
  const metinler = (kok) =>
    kok.evaluate((el) => {
      const out = [];
      const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let n = w.nextNode(); n; n = w.nextNode()) if (n.parentElement?.closest('script, style') == null) out.push(n.nodeValue ?? '');
      for (const e of el.querySelectorAll('[aria-label], [aria-description], [title], [placeholder]')) out.push(e.getAttribute('aria-label') ?? '', e.getAttribute('aria-description') ?? '', e.getAttribute('title') ?? '', e.getAttribute('placeholder') ?? '');
      for (const o of el.querySelectorAll('option')) out.push(o.textContent ?? '');
      return out.map((x) => x.trim()).filter(Boolean);
    });
  const kontrol = async (page, problems, ad) => {
    // Uzundan kısaya silinir
    const ayikla = [...veri, ...sunucu].filter(Boolean).sort((x, y) => y.length - x.length);
    const temizle = (s) => ayikla.reduce((t, ad) => t.split(ad).join(' '), s);
    if ((await page.evaluate(() => document.documentElement.lang)) !== 'en') problems.push(`${ad}: sayfanın dili İngilizce değil`);
    const turkce = (await metinler(page.locator('body'))).map(temizle).filter((x) => TR.test(x));
    if (turkce.length) problems.push(`${ad}: İngilizcede Türkçe kaldı: ${[...new Set(turkce)].slice(0, 8).join(' | ')}`);
  };
  for (const viewport of GORUNUMLER) {
    const { context, page, problems } = await openContext(browser, viewport, a.tokens.patron, {});
    const adim = async (ad, fn) => {
      problems.length = 0;
      try {
        await fn();
        await settle(page);
        await kontrol(page, problems, ad);
      } catch (e) {
        problems.push(`durum kurulamadı (${ad}): ${String(e?.message ?? e).split('\n')[0]}`);
        await page.screenshot({ path: join(ROOT, `e2e/out/perakende-rapor-en-${viewport}-${ad}-hata.png`) }).catch(() => undefined);
      }
      await denetle(page, [...problems], { viewport, role: 'patron', ad: `raporlar İngilizce › ${ad}`, sinif: 'temiz', slug: `rapor-en-${ad}` });
    };
    try {
      await adim('patron', async () => {
        await page.goto(`${server.base}/patron`, { waitUntil: 'domcontentloaded' });
        await page.getByText('Owner dashboard', { exact: true }).first().waitFor({ state: 'attached', timeout: 8000 });
      });
      await adim('genel', async () => {
        await page.goto(`${server.base}/yonetim/genel`, { waitUntil: 'domcontentloaded' });
        await page.getByRole('heading', { name: 'Overview', exact: true }).first().waitFor({ timeout: 8000 });
      });
      await adim('ciro', async () => {
        await page.goto(`${server.base}/raporlar`, { waitUntil: 'domcontentloaded' });
        await page.getByRole('heading', { name: 'Reports', exact: true }).first().waitFor({ timeout: 8000 });
        const sekmeler = page.getByRole('tablist', { name: 'Report' });
        await sekmeler.getByRole('tab', { name: 'Sales' }).click({ timeout: 5000 });
        await sekmeler.getByRole('tab', { name: 'Sales', selected: true }).waitFor({ timeout: 5000 });
      });
      // Seçim öbür sekmelerde de kalır: hepsi kıyas tablosuyla taranır
      await adim('karsilastir', async () => {
        await page.getByRole('combobox', { name: 'Compare', exact: true }).selectOption('hafta', { timeout: 5000 });
        await page.getByText(/up to the same time/).first().waitFor({ timeout: 5000 });
      });
      for (const [k, ad] of Object.entries(RAPOR_SEKMELERI)) {
        await adim(`rapor-${k}`, async () => {
          const sekmeler = page.getByRole('tablist', { name: 'Report' });
          await sekmeler.getByRole('tab', { name: ad }).click({ timeout: 5000 });
          await sekmeler.getByRole('tab', { name: ad, selected: true }).waitFor({ timeout: 5000 });
        });
      }
    } catch (e) {
      failures.push(`perakende · ${viewport} · raporlar İngilizce: ${String(e?.message ?? e).split('\n')[0]}`);
    } finally {
      await context.close();
    }
  }
}

/**
 * Denetim kaydı, Ağ ve uzaktan erişim, Hata kaydı, Bağlantı bilgileri ve komut paleti şubenin dilinde (KS37): seçimsiz
 * cihazda patron dört görünümde; sayfanın dili `en`, görünen metinde, erişilebilir adlarda ve ipuçlarında Türkçe harf ve
 * sözcük yok; denetim kaydının satırları da çevrilir. Veri ayıklanır: ağ bilgisinin ve hata kaydının yanıtındaki her metin, Bağlantı
 * bilgilerinde yalnız şube adı (kurulumun hatası, Merkez uyarısı ve buluttan çekimin hatası ekranın diline çevrilir; yanıtın
 * geri kalanı kimlik ve anahtar adı olduğundan ayıklanmaz), kişi ve ürün adları
 */
async function yonetimKalanIngilizce(browser, server, a, failures, denetle) {
  const boot = await a.call('patron', 'GET', '/bootstrap');
  const menu = await a.call('patron', 'GET', '/admin/menu');
  const metinleri = (x, out = []) => {
    if (typeof x === 'string') out.push(x);
    else if (Array.isArray(x)) for (const v of x) metinleri(v, out);
    else if (x && typeof x === 'object') for (const v of Object.values(x)) metinleri(v, out);
    return out;
  };
  const sunucu = async () => [
    ...metinleri(await a.call('patron', 'GET', '/admin/network')),
    ...metinleri(await a.call('patron', 'GET', '/admin/hata-kaydi')),
    ...(await a.call('patron', 'GET', '/admin/baglanti').then((b) => [b.kurulum?.subeAdi])).filter((x) => typeof x === 'string'),
  ];
  // Masaüstündeki kısayolun adı (özel ad)
  const veri = ['AsilPOS Kasa', ...boot.users.map((u) => u.name), ...menu.products.map((p) => p.name), ...menu.categories.map((c) => c.name)].filter(Boolean);
  const metinler = (kok) =>
    kok.evaluate((el) => {
      const out = [];
      const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let n = w.nextNode(); n; n = w.nextNode()) if (n.parentElement?.closest('script, style') == null) out.push(n.nodeValue ?? '');
      for (const e of el.querySelectorAll('[aria-label], [aria-description], [title], [placeholder]')) out.push(e.getAttribute('aria-label') ?? '', e.getAttribute('aria-description') ?? '', e.getAttribute('title') ?? '', e.getAttribute('placeholder') ?? '');
      return out.map((x) => x.trim()).filter(Boolean);
    });
  const kontrol = async (page, problems, ad) => {
    const ayikla = [...veri, ...(await sunucu())].filter((x) => x.trim().length > 2).sort((x, y) => y.length - x.length);
    const temizle = (s) => ayikla.reduce((t, v) => t.split(v).join(' '), s);
    if ((await page.evaluate(() => document.documentElement.lang)) !== 'en') problems.push(`${ad}: sayfanın dili İngilizce değil`);
    const turkce = (await metinler(page.locator('body')))
      .map(temizle)
      .filter((x) => TR_INGILIZCE.test(x));
    if (turkce.length) problems.push(`${ad}: İngilizcede Türkçe kaldı: ${[...new Set(turkce)].slice(0, 8).join(' | ')}`);
  };
  for (const viewport of GORUNUMLER) {
    const { context, page, problems } = await openContext(browser, viewport, a.tokens.patron, {});
    const adim = async (ad, sinif, fn) => {
      problems.length = 0;
      try {
        await fn();
        await settle(page);
        await kontrol(page, problems, ad);
      } catch (e) {
        problems.push(`durum kurulamadı (${ad}): ${String(e?.message ?? e).split('\n')[0]}`);
        await page.screenshot({ path: join(ROOT, `e2e/out/perakende-yonetim-en-${viewport}-${ad}-hata.png`) }).catch(() => undefined);
      }
      await denetle(page, [...problems], { viewport, role: 'patron', ad: `yönetim İngilizce › ${ad}`, sinif, slug: `yonetim-en-${ad}` });
    };
    try {
      await adim('ag', 'temiz', async () => {
        await page.goto(`${server.base}/yonetim/ag`, { waitUntil: 'domcontentloaded' });
        await page.getByRole('heading', { name: 'Network access', exact: true }).first().waitFor({ timeout: 8000 });
      });
      // Palet Ağ ekranının üstünde (taranan sayfa paletle birlikte bütün sayfa: altta veri olmasın diye Denetim kaydında değil)
      await adim('palet', 'temiz', async () => {
        await page.keyboard.press('Control+k');
        const palet = page.getByRole('dialog', { name: 'Command palette' });
        await palet.waitFor({ timeout: 5000 });
        await palet.getByRole('option').first().waitFor({ timeout: 5000 });
      });
      await page.keyboard.press('Escape');
      await adim('hata-kaydi', 'temiz', async () => {
        await page.goto(`${server.base}/yonetim/hata-kaydi`, { waitUntil: 'domcontentloaded' });
        await page.getByRole('heading', { name: 'Error log', exact: true }).first().waitFor({ timeout: 8000 });
      });
      await adim('baglanti', 'temiz', async () => {
        await page.goto(`${server.base}/yonetim/baglanti-bilgileri`, { waitUntil: 'domcontentloaded' });
        await page.getByRole('heading', { name: 'Connection details', exact: true }).first().waitFor({ timeout: 8000 });
        await page.getByText('Branch setup', { exact: true }).first().waitFor({ timeout: 8000 });
      });
      await adim('denetim', 'veri', async () => {
        await page.goto(`${server.base}/yonetim/denetim`, { waitUntil: 'domcontentloaded' });
        await page.getByRole('heading', { name: 'Audit log', exact: true }).first().waitFor({ timeout: 8000 });
      });
    } catch (e) {
      failures.push(`perakende · ${viewport} · yönetim İngilizce: ${String(e?.message ?? e).split('\n')[0]}`);
    } finally {
      await context.close();
    }
  }
}

/**
 * Yönetim › Stok: ürünü kasada olmayan belge ve "Ürünleri yenile" (yanıtlar benzetimle; işin kendisi
 * tests/stok-belgesi-urun-yenile.test.ts'te). Türkçe ve İngilizce, 320, 390 ve 1280 px: satır kaç ürünün eksik olduğunu ve
 * ne yapılacağını söyler; erken basışta kalan süre yazar ve düğme süre dolunca açılır; alınamayınca neden, ürün hâlâ yoksa
 * panelde bakılacak yer, işlenince belge uygulananlarda. "Panelden belgeleri al" aynı sonucu gösterir. Ürün listesi
 * yenilenmeyen kasada düğme yok
 */
const URUN_YENILE = {
  tr: {
    al: 'Panelden belgeleri al', yenile: 'Ürünleri yenile', yok: '3 ürün kasada yok', yap: 'Ürünler kendiliğinden gelir, ardından belge işlenir. Acele varsa ürünleri yenileyin', bekle: (n) => `Ürünler ${n} saniye sonra yeniden alınabilir`,
    hata: 'Ürünler yenilenemedi', neden: /^Asil yönetim paneline ulaşılamadı; /, hala: /^Ürünler yenilendi ama hâlâ gelmedi\. Asil yönetim panelinde bakın: /, kaldi: 'Ürünler yenilendi, bazıları hâlâ kasada yok', islendi: 'Ürünler yenilendi, 1 belge işlendi', kendi: 'Ürün kasaya gelince belge kendiliğinden işlenir', alindi: 'Belgeler alındı',
  },
  en: {
    al: 'Get panel documents', yenile: 'Refresh products', yok: '3 products aren’t on this till', yap: 'Products arrive on their own, then the document is posted. In a hurry? Refresh products', bekle: (n) => `Products can be refreshed again in ${n} second${n === 1 ? '' : 's'}`,
    hata: 'Products couldn’t be refreshed', neden: /^The Asil admin panel can’t be reached; /, hala: /^Products were refreshed but these still didn’t arrive\. Check them in the Asil admin panel: /, kaldi: 'Products refreshed, but some still aren’t on this till', islendi: 'Products refreshed, 1 document posted', kendi: 'The document is posted automatically once the products arrive', alindi: 'Documents received',
  },
};
async function urunYenileAkisi(browser, server, a, failures, denetle) {
  const at = Date.parse('2026-12-10T18:00:00Z');
  const bekleyen = [{ belge: 9, tur: 'mal_kabul', surum: 2, neden: 'urun_yok', sayi: 3, at }, { belge: 10, tur: 'sayim', surum: 1, neden: 'onceki_belge', sayi: 1, at }];
  const durum = { bagli: true, panelStok: true, sonDeneme: at, sonBasari: at, hata: null, elleKalan: 0, uygulananlar: [], bekleyenler: bekleyen, gidecek: 0, acik: [] };
  for (const [viewport, dil] of ['kucuk-telefon', 'telefon', 'bilgisayar'].flatMap((v) => [[v, 'tr'], [v, 'en']])) {
    const m = URUN_YENILE[dil];
    const { context, page, problems } = await openContext(browser, viewport, a.tokens.mudur, { dil });
    let adim = 'ekran';
    let kart = durum;
    let yanit = durum;
    let menuYenile = true;
    const denet = async (ad) => {
      await settle(page);
      const metin = await page.locator('section').filter({ has: page.getByRole('button', { name: m.al }) }).last().innerText();
      if (dil === 'en' && TURKCE.test(metin)) problems.push(`${ad}: İngilizcede Türkçe kaldı: ${metin.replace(/\s+/g, ' ').slice(0, 200)}`);
      await denetle(page, [...problems], { viewport, role: 'mudur', ad: `ürünü eksik belge (${dil}) › ${ad}`, sinif: 'temiz', slug: `stok-urun-yok-${dil}-${ad}` });
      problems.length = 0;
    };
    try {
      await page.route('**/api/bootstrap', async (route) => {
        const y = await route.fetch();
        const govde = await y.json();
        await route.fulfill({ response: y, json: { ...govde, integrations: { ...govde.integrations, menuYenile } } });
      });
      await page.route('**/api/stock/belgeler*', (route) => route.fulfill({ json: kart }));
      for (const yol of ['al', 'urunler']) {
        await page.route(`**/api/stock/belgeler/${yol}`, (route) => {
          const { urunler: _sonuc, ...kalan } = yanit;
          kart = kalan;
          return route.fulfill({ json: yanit });
        });
      }
      await page.goto(`${server.base}/yonetim/stok`, { waitUntil: 'domcontentloaded' });
      const dugme = page.getByRole('button', { name: m.yenile, exact: true });
      const bas = async (sonuc, ek = {}, hangisi = dugme) => {
        yanit = { ...durum, ...ek, urunler: sonuc };
        await hangisi.and(page.locator(':enabled')).click({ timeout: 8000 });
      };
      await page.getByText(m.yok, { exact: true }).waitFor({ timeout: 8000 });
      await page.getByText(m.yap, { exact: true }).waitFor({ timeout: 5000 });
      if ((await dugme.count()) !== 1) problems.push('ürünü eksik tek belgede bir düğme beklenirdi');
      await dugme.scrollIntoViewIfNeeded({ timeout: 5000 });
      await denet('bekliyor');
      adim = 'erken basış';
      await bas({ durum: 'bekle', bekleMs: 3000 });
      await page.getByText(m.bekle(3), { exact: true }).first().waitFor({ timeout: 5000 });
      if (await dugme.isEnabled()) problems.push('süre dolmadan düğme açık');
      // Ekrandaki süre azalır, dolunca satır kalkar
      await page.getByText(m.bekle(1), { exact: true }).waitFor({ timeout: 8000 });
      await page.getByText(m.bekle(3), { exact: true }).waitFor({ state: 'detached', timeout: 8000 });
      adim = 'alınamadı';
      await bas({ durum: 'hata', hata: 'Asil yönetim paneline ulaşılamadı; kasa son menüyle sürüyor, internet gelince yeniden alınacak' });
      await page.getByText(m.hata, { exact: true }).waitFor({ timeout: 5000 });
      await page.getByText(m.neden).waitFor({ timeout: 5000 });
      await denet('alinamadi');
      adim = 'hâlâ yok';
      await bas({ durum: 'yenilendi', islenen: [], kalan: [9] }, {}, page.getByRole('button', { name: m.al, exact: true }));
      await page.getByText(m.kaldi, { exact: true }).first().waitFor({ timeout: 5000 });
      await page.getByText(m.hala).waitFor({ timeout: 5000 });
      if (await page.getByText(m.hata, { exact: true }).count()) problems.push('önceki basışın hatası ekranda kaldı');
      await denet('hala-yok');
      adim = 'işlendi';
      await bas({ durum: 'yenilendi', islenen: [9], kalan: [] }, { bekleyenler: [], uygulananlar: [{ belge: 9, tur: 'mal_kabul', surum: 2, at, egitim: false, uygulanmayan: 0, bildirildi: true }] });
      await page.getByText(m.islendi, { exact: true }).first().waitFor({ timeout: 5000 });
      await dugme.waitFor({ state: 'detached', timeout: 5000 });
      await denet('islendi');
      adim = 'yenilenmeyen kasa';
      menuYenile = false;
      kart = durum;
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.getByText(m.kendi, { exact: true }).waitFor({ timeout: 8000 });
      if (await dugme.count()) problems.push('ürün listesi yenilenmeyen kasada düğme var');
      for (const p of problems) failures.push(`perakende · ${viewport} · ürünü eksik belge (${dil}) · ${adim}: ${p}`);
    } catch (e) {
      failures.push(`perakende · ${viewport} · ürünü eksik belge (${dil}) · ${adim}: ${String(e?.message ?? e).split('\n')[0]}`);
      await page.screenshot({ path: join(ROOT, `e2e/out/perakende-stok-urun-yok-${dil}-${viewport}-hata.png`) }).catch(() => undefined);
    } finally {
      await page.unrouteAll({ behavior: 'ignoreErrors' });
      await context.close();
    }
  }
}

/**
 * Yönetim › Stok'un durum sekmeleri ve CSV'si şubenin dilinde: seçimsiz cihazda (şubenin dili İngilizce) patron sekmeleri
 * (All, Out of stock, Negative, Low stock), az kalanın sınırını ("Low stock limit"), boş süzgecin iletisini, "Download
 * CSV"yi ve iç depoların "Location" seçimini (All locations, Shop floor, depo; geçmişte "By location", "Stock transfer",
 * "Location: …") İngilizce görür; ekranda Türkçe harf ve sözcük, ₺ ve "TL" yok (veri ayıklanır: ürün adları, panel belgesinin
 * onaylayanı). İndirilen dosya: adı İngilizce ("asilpos-stock-<gün>.csv", az kalanda "asilpos-stock-low-stock-<sınır>-<gün>.csv"),
 * başlığı "Product,Barcode,SKU,On hand,Last movement", virgül ayraçlı, tarih "2026-12-21 10:00", ₺, "TL" ve Türkçe yok, satır
 * sayısı listenin toplamı. Sınır cihazda kalır (sayfa yeniden açılınca aynı). 320 px telefon, telefon ve bilgisayar; taşma ve
 * 44 px kuralı `denetle` ile
 */
async function stokSuzgecIngilizce(browser, server, a, failures, denetle) {
  const menu = await a.call('patron', 'GET', '/admin/menu');
  const veri = [...menu.products.map((p) => p.name), 'Wanjiru'].filter((x) => x && x.trim().length > 2).sort((x, y) => y.length - x.length);
  const temizle = (s) => veri.reduce((t, v) => t.split(v).join(' '), s);
  const turkceMi = (x) => TR_INGILIZCE.test(x) || TURKCE.test(x) || /₺|(?<![\p{L}\d])TL(?![\p{L}\d])/u.test(x);
  const gun = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul' }).format(new Date());
  /** Sayfanın görünen metni, erişilebilir adları, ipuçları ve yer tutucuları (veri ayıklanmış); Türkçe kalanlar */
  const turkceKalan = async (page) => {
    const metin = await page.locator('main').evaluate((el) => {
      const out = [];
      const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let n = w.nextNode(); n; n = w.nextNode()) if (n.parentElement?.closest('script, style') == null) out.push(n.nodeValue ?? '');
      for (const e of el.querySelectorAll('[aria-label], [title], [placeholder]')) out.push(e.getAttribute('aria-label') ?? '', e.getAttribute('title') ?? '', e.getAttribute('placeholder') ?? '');
      return out.map((x) => x.trim()).filter(Boolean);
    });
    return [...new Set(metin.map(temizle).filter(turkceMi))];
  };
  /** "Download CSV" ile inen dosya: ad, başlık, satır sayısı, tarih biçimi, ₺ ve Türkçe yok */
  const dosya = async (page, problems, beklenenAd, toplam) => {
    const dugme = page.getByRole('button', { name: 'Download CSV', exact: true });
    const [indirme] = await Promise.all([page.waitForEvent('download', { timeout: 15_000 }), dugme.click({ timeout: 5000 })]);
    if (indirme.suggestedFilename() !== beklenenAd) problems.push(`CSV dosya adı ${indirme.suggestedFilename()} (${beklenenAd} beklenirdi)`);
    const ham = readFileSync(await indirme.path(), 'utf8');
    if (!ham.startsWith('\uFEFF')) problems.push('CSV BOM ile başlamıyor');
    const satirlar = ham.replace(/^\uFEFF/, '').replace(/\r\n$/, '').split('\r\n');
    if (satirlar[0] !== 'Product,Barcode,SKU,On hand,Last movement') problems.push(`CSV başlığı: ${satirlar[0]}`);
    if (satirlar.length - 1 !== toplam) problems.push(`CSV ${satirlar.length - 1} satır (listede ${toplam})`);
    const turkce = satirlar.map(temizle).filter(turkceMi);
    if (turkce.length) problems.push(`CSV'de Türkçe ya da ₺ kaldı: ${turkce.slice(0, 4).join(' | ')}`);
    const tarihler = satirlar.slice(1).map((x) => x.split(',').at(-1)).filter((x) => x && !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(x));
    if (tarihler.length) problems.push(`CSV'de tarih biçimi: ${tarihler.slice(0, 3).join(', ')}`);
  };
  for (const viewport of ['kucuk-telefon', 'telefon', 'bilgisayar']) {
    const { context, page, problems } = await openContext(browser, viewport, a.tokens.patron, {});
    let adim = 'ekran';
    try {
      const adimDenetimi = async (ad) => {
        await settle(page);
        if ((await page.evaluate(() => document.documentElement.lang)) !== 'en') problems.push(`${ad}: sayfanın dili İngilizce değil`);
        const kalan = await turkceKalan(page);
        if (kalan.length) problems.push(`${ad}: İngilizcede Türkçe kaldı: ${kalan.slice(0, 8).join(' | ')}`);
        await denetle(page, [...problems], { viewport, role: 'patron', ad: `stok İngilizce › ${ad}`, sinif: 'temiz', slug: `stok-en-${ad}` });
        problems.length = 0;
      };
      await page.goto(`${server.base}/yonetim/stok`, { waitUntil: 'domcontentloaded' });
      const sekmeler = page.getByRole('tablist', { name: 'Stock status' });
      await sekmeler.waitFor({ timeout: 8000 });
      const adlar = (await sekmeler.getByRole('tab').allTextContents()).map((x) => x.trim());
      if (adlar.join('|') !== 'All|Out of stock|Negative|Low stock') problems.push(`sekmeler: ${adlar.join(', ')}`);
      await page.getByText(/^\d+ products$/).first().waitFor({ timeout: 8000 });
      adim = 'tümü CSV';
      await dosya(page, problems, `asilpos-stock-${gun}.csv`, (await a.call('patron', 'GET', '/stock')).toplam);
      await adimDenetimi('tumu');
      // Biten ve Eksi: liste ya da boş süzgecin iletisi ("Show all" ile)
      for (const [sekme, durum, bos] of [['Out of stock', 'biten', 'Nothing is out of stock'], ['Negative', 'eksi', 'No products below zero']]) {
        adim = sekme;
        await sekmeler.getByRole('tab', { name: sekme, exact: true }).click({ timeout: 5000 });
        const toplam = (await a.call('patron', 'GET', `/stock?durum=${durum}`)).toplam;
        await page.getByText(toplam ? `${toplam} products found` : bos, { exact: true }).first().waitFor({ timeout: 8000 });
        if (!toplam && !(await page.getByRole('button', { name: 'Show all', exact: true }).count())) problems.push(`${sekme}: boş süzgeçte "Show all" yok`);
        await adimDenetimi(durum);
      }
      adim = 'az kalan';
      await sekmeler.getByRole('tab', { name: 'Low stock', exact: true }).click({ timeout: 5000 });
      const sinir = page.getByRole('textbox', { name: 'Low stock limit' });
      await sinir.fill('999', { timeout: 5000 });
      await sinir.blur();
      const az = (await a.call('patron', 'GET', '/stock?durum=az&esik=999')).toplam;
      await page.getByText(az ? `${az} products found` : 'No products with 999 or fewer left', { exact: true }).first().waitFor({ timeout: 8000 });
      if (az) await dosya(page, problems, `asilpos-stock-low-stock-999-${gun}.csv`, az);
      else if (await page.getByRole('button', { name: 'Download CSV' }).count()) problems.push('boş süzgeçte "Download CSV" var');
      await adimDenetimi('az-kalan');
      // Yer (iç depolar): "Location"da depo seçilince liste deponun adediyle; CSV o yerin satırları; geçmişte yerlere dağılım,
      // depo transferi ve hareketin yeri İngilizce
      adim = 'yer';
      await until(async () => (await a.call('patron', 'GET', '/stock/depolar')).depolar?.length > 0, 30_000, 'kasa panelin deposunu bilmiyor');
      await sekmeler.getByRole('tab', { name: 'All', exact: true }).click({ timeout: 5000 });
      const yer = page.getByRole('combobox', { name: 'Location', exact: true });
      await yer.waitFor({ timeout: 8000 });
      const secenekler = (await yer.locator('option').allTextContents()).map((x) => x.trim());
      if (secenekler.join('|') !== `All locations|Shop floor|${DEPO.ad}`) problems.push(`yer seçenekleri: ${secenekler.join(', ')}`);
      await yer.selectOption({ label: DEPO.ad });
      const depoda = (await a.call('patron', 'GET', `/stock?depo=${DEPO.id}`)).toplam;
      await page.getByText(`${depoda} products`, { exact: true }).first().waitFor({ timeout: 8000 });
      await dosya(page, problems, `asilpos-stock-${gun}.csv`, depoda);
      await adimDenetimi('yer');
      adim = 'yer geçmişi';
      await page.getByRole('button', { name: /Cotton Pillow/ }).first().click({ timeout: 5000 });
      const gecmis = page.getByRole('dialog', { name: 'Movement history' });
      await gecmis.getByText('By location', { exact: true }).waitFor({ timeout: 8000 });
      await gecmis.getByText('Stock transfer', { exact: true }).first().waitFor({ timeout: 5000 });
      await gecmis.getByText(`Location: ${DEPO.ad}`, { exact: true }).first().waitFor({ timeout: 5000 });
      if (!(await gecmis.getByText('Location: Shop floor', { exact: true }).count())) problems.push('geçmişte Mağaza\'daki hareketin yeri yok');
      await adimDenetimi('yer-gecmis');
      await page.keyboard.press('Escape');
      // Deneme satışları silinince düzeltilen satır: ilk adet ile şimdiki. "Get panel documents" 30 saniyelik ara dolunca sayfa
      // yenilenmeden açılır (yanıtlar değiştirilir: ara kısa, geçmişte bir satır düzeltilmiş)
      adim = 'düzeltilen satır';
      const degistir = (yol, fn) => page.route(yol, async (r) => {
        const y = await r.fetch();
        const govde = await y.json();
        fn(govde);
        await r.fulfill({ response: y, json: govde });
      });
      await degistir('**/api/stock/*/moves*', (g) => Object.assign(g.hareketler[0], { ilkAdet: 7, qty: 5 }));
      await degistir('**/api/stock/belgeler*', (g) => Object.assign(g, { elleKalan: 3000 }));
      await page.reload({ waitUntil: 'domcontentloaded' });
      const alDugmesi = page.getByRole('button', { name: 'Get panel documents', exact: true });
      await alDugmesi.and(page.locator(':disabled')).waitFor({ timeout: 8000 });
      await alDugmesi.and(page.locator(':enabled')).waitFor({ timeout: 8000 });
      await page.getByRole('button', { name: /Cotton Pillow/ }).first().click({ timeout: 5000 });
      await page.getByRole('dialog', { name: 'Movement history' }).getByText(/^Corrected when trial sales were removed: was \+?7, now \+?5$/).waitFor({ timeout: 8000 });
      await adimDenetimi('duzeltilen');
      await page.unrouteAll({ behavior: 'ignoreErrors' });
      await page.keyboard.press('Escape');
      // Sınır cihazda kalır
      adim = 'sınır cihazda';
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.getByRole('tablist', { name: 'Stock status' }).getByRole('tab', { name: 'Low stock', exact: true }).click({ timeout: 8000 });
      const deger = await page.getByRole('textbox', { name: 'Low stock limit' }).inputValue({ timeout: 5000 });
      if (deger !== '999') failures.push(`perakende · ${viewport} · stok İngilizce: sınır yeniden açılınca ${deger} (999 beklenirdi)`);
    } catch (e) {
      failures.push(`perakende · ${viewport} · stok İngilizce · ${adim}: ${String(e?.message ?? e).split('\n')[0]}`);
      await page.screenshot({ path: join(ROOT, `e2e/out/perakende-stok-en-${viewport}-hata.png`) }).catch(() => undefined);
    } finally {
      await context.close();
    }
  }
}

/**
 * Yönetim › Ürünler şubenin dilinde (KS25, KP-33a): seçimsiz cihazda İngilizce şubenin müdürü listeyi (başlık, açıklama,
 * süzgeçler, sayaç, tablo ya da kartlar, kurulum notu; bilgisayarda kenar çubuğu da), boş aramayı, ürünün çekmecesini, kayıt
 * bildirimini ve yeni ürünün boş alan uyarısını İngilizce görür; 320 px telefonda ve bilgisayarda taşma ve 44 px kuralı da.
 * Personel ve Roller ve yetkiler (KS26, KP-33b; personel yetkisi patronun): liste, kişinin çekmecesi (yetki adları, grupları,
 * Asil panelindeki personel bölümü), kayıt bildirimi, yeni kişinin boş alan uyarısı, rol matrisi (telefonda rol seçimi) ve
 * kaydedilmemiş değişiklik şeridi İngilizce; değişiklik kaydedilmez (Vazgeç). Ödeme türleri (KS27, KP-33c): liste, M-Pesa
 * ve kartın çekmecesi (işlem kodu "Required"), yeni türün boş alan uyarısı İngilizce. Ayarlar ve yedek (KS28, KP-33d):
 * sayfa ve mağazada açık kartları (fiş yazıcısı, iade süresi, yedek, sürüm, deneme modu), kaydedilmemiş değişiklik şeridi ve
 * kayıt bildirimi İngilizce; İngilizce ekranda kaydedilen ayar Türkçedekiyle aynı değeri yazar (anahtar, "SS:DD"), sonra geri
 * alınır. Veri (ürün, kategori, kişi adı, ayarlara yazılmış metinler) ayıklanır; denetlenen ekranın metni sayfanın tamamı
 * (kabuk dahil)
 */
async function yonetimIngilizce(browser, server, a, yastik, failures, denetle) {
  // Kurulumun yastığının adı (ürün ekleme yanıtı yalnız kimliği döner)
  const YASTIK = 'Cotton Pillow';
  const TR = /[çğıöşüÇĞİÖŞÜ]|(?<![\p{L}\d])(?:personel|rol|roller|yetki\p{L}*|etkin\p{L}*|patron|garson|kasiyer|kurye|mutfak|ad|hesap\p{L}*|ürün\p{L}*|kategori\p{L}*|fiyat\p{L}*|kaynak\p{L}*|tümü|kaydet|satışta|tükendi|gizli|gizle|göster|yerel|menü\p{L}*|kaldır\p{L}*|boy|porsiyon|istasyon|renk|sık|ekle|eşitle|site\p{L}*|ara|süzgeç\p{L}*|yönetim|kopuk|bağlan\p{L}*|kasa\p{L}*|hizmet|kısa|adı|gerekli|yeni|vazgeç|kapat|eylem\p{L}*|bakış|düzenle|sayfa|yükleniyor)(?![\p{L}\d])/iu;
  const boot = await a.call('mudur', 'GET', '/bootstrap');
  const menu = await a.call('mudur', 'GET', '/admin/menu');
  // Ayarlara yazılmış metinler (nedenler, fiş üstü ve altı, boy adları) veridir: sahibin yazdığı dilde kalır
  const ayarlar = await a.call('patron', 'GET', '/admin/settings');
  const ayarMetinleri = ['businessName', 'businessAddress', 'receiptHeader', 'receiptFooter', 'voidReasons', 'compReasons', 'odenmezReasons', 'zayiReasons', 'discountReasons'].flatMap((k) => [ayarlar[k]].flat()).flatMap((v) => (typeof v === 'string' ? v.split('\n') : []));
  const veri = [...boot.users.map((u) => u.name), ...menu.products.map((p) => p.name), ...menu.categories.map((c) => c.name), ...boot.paymentMethods.map((m) => m.name), ...ayarMetinleri].filter(Boolean).sort((x, y) => y.length - x.length);
  const temizle = (s) => veri.reduce((t, ad) => t.split(ad).join(' '), s);
  const metinler = (kok) =>
    kok.evaluate((el) => {
      const out = [];
      const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let n = w.nextNode(); n; n = w.nextNode()) if (n.parentElement?.closest('script, style') == null) out.push(n.nodeValue ?? '');
      for (const e of el.querySelectorAll('[aria-label], [aria-description], [title], [placeholder]')) out.push(e.getAttribute('aria-label') ?? '', e.getAttribute('aria-description') ?? '', e.getAttribute('title') ?? '', e.getAttribute('placeholder') ?? '');
      for (const o of el.querySelectorAll('option')) out.push(o.textContent ?? '');
      return out.map((x) => x.trim()).filter(Boolean);
    });
  // Personelin "Screen language" listesinde dil kendi adıyla yazar ("Türkçe"): her dilde aynı
  const kontrol = (problems, ad, liste) => {
    const turkce = liste.filter((x) => x !== 'Türkçe').map(temizle).filter((x) => TR.test(x));
    if (turkce.length) problems.push(`${ad}: İngilizcede Türkçe kaldı: ${[...new Set(turkce)].slice(0, 8).join(' | ')}`);
  };
  for (const viewport of ['kucuk-telefon', 'bilgisayar']) {
    const { context, page, problems } = await openContext(browser, viewport, a.tokens.mudur, {});
    const adim = async (ad, fn) => {
      problems.length = 0;
      try {
        await fn();
        await settle(page);
      } catch (e) {
        problems.push(`durum kurulamadı (${ad}): ${String(e?.message ?? e).split('\n')[0]}`);
        await page.screenshot({ path: join(ROOT, `e2e/out/perakende-yonetim-en-${viewport}-${ad}-hata.png`) }).catch(() => undefined);
      }
      await denetle(page, [...problems], { viewport, role: 'mudur', ad: `yönetim İngilizce › ${ad}`, sinif: 'temiz', slug: `yonetim-en-${ad}` });
    };
    try {
      await adim('urunler', async () => {
        await page.goto(`${server.base}/yonetim/menu`, { waitUntil: 'domcontentloaded' });
        await page.getByRole('heading', { name: 'Products', exact: true }).first().waitFor({ timeout: 8000 });
        await page.getByRole('searchbox', { name: 'Search products' }).waitFor({ timeout: 5000 });
        await page.getByText(/^\d+ products$/).filter({ visible: true }).first().waitFor({ timeout: 5000 });
        if ((await page.evaluate(() => document.documentElement.lang)) !== 'en') problems.push('sayfanın dili İngilizce değil');
        kontrol(problems, 'liste', await metinler(page.locator('body')));
      });
      await adim('urunler-bos-arama', async () => {
        await page.getByRole('searchbox', { name: 'Search products' }).fill('zzqq', { timeout: 5000 });
        await page.getByText('No products match “zzqq”', { exact: true }).waitFor({ timeout: 5000 });
        await page.getByRole('button', { name: 'Clear filters', exact: true }).waitFor({ timeout: 5000 });
        kontrol(problems, 'boş arama', await metinler(page.locator('body')));
      });
      await adim('urun-cekmece', async () => {
        await page.goto(`${server.base}/yonetim/menu?urun=${yastik.id}`, { waitUntil: 'domcontentloaded' });
        const d = page.getByRole('dialog', { name: `${YASTIK} details` });
        await d.getByRole('button', { name: 'Save', exact: true }).waitFor({ timeout: 8000 });
        kontrol(problems, 'çekmece', await metinler(d));
        await d.getByRole('button', { name: 'Save', exact: true }).click({ timeout: 5000 });
        const bildirim = page.getByText(`${YASTIK} saved`, { exact: true });
        await bildirim.waitFor({ timeout: 5000 });
        kontrol(problems, 'kayıt bildirimi', [await bildirim.textContent()]);
      });
      await adim('urun-yeni', async () => {
        await page.goto(`${server.base}/yonetim/menu?urun=yeni`, { waitUntil: 'domcontentloaded' });
        const d = page.getByRole('dialog', { name: 'New local product' });
        await d.getByRole('button', { name: 'Save', exact: true }).click({ timeout: 8000 });
        await d.getByText('Name is required', { exact: true }).waitFor({ timeout: 5000 });
        kontrol(problems, 'yeni ürün', await metinler(d));
      });
    } catch (e) {
      failures.push(`perakende · ${viewport} · yönetim İngilizce: ${String(e?.message ?? e).split('\n')[0]}`);
    } finally {
      await context.close();
    }
  }
  const kasiyer = boot.users.find((u) => u.role === 'kasiyer');
  for (const viewport of ['kucuk-telefon', 'bilgisayar']) {
    const { context, page, problems } = await openContext(browser, viewport, a.tokens.patron, {});
    const adim = async (ad, fn) => {
      problems.length = 0;
      try {
        await fn();
        await settle(page);
      } catch (e) {
        problems.push(`durum kurulamadı (${ad}): ${String(e?.message ?? e).split('\n')[0]}`);
        await page.screenshot({ path: join(ROOT, `e2e/out/perakende-yonetim-en-${viewport}-${ad}-hata.png`) }).catch(() => undefined);
      }
      await denetle(page, [...problems], { viewport, role: 'patron', ad: `yönetim İngilizce › ${ad}`, sinif: 'temiz', slug: `yonetim-en-${ad}` });
    };
    try {
      await adim('personel', async () => {
        await page.goto(`${server.base}/yonetim/personel`, { waitUntil: 'domcontentloaded' });
        await page.getByRole('heading', { name: 'Staff', exact: true }).first().waitFor({ timeout: 8000 });
        await page.getByRole('searchbox', { name: 'Search staff' }).waitFor({ timeout: 5000 });
        await page.getByRole('tab', { name: /^Active/ }).waitFor({ timeout: 5000 });
        kontrol(problems, 'personel', await metinler(page.locator('body')));
      });
      await adim('personel-cekmece', async () => {
        // Sahte panel personel listesini sunmuyor (404, kasa 503 döner): tarayıcıda örnek listeyle; Asil panelindeki
        // personel bölümünün seçim listesi ve rozetleri de İngilizce denetlenir
        await page.route('**/api/admin/ladmin-personel', (r) =>
          r.fulfill({ json: { at: Date.now(), sube: 'westlands', items: [{ ref: 'S-101', name: `${kasiyer.name} Otieno`, active: true, account: null, linkedUserId: null }, { ref: 'S-102', name: 'Brian Kamau', active: false, account: 'brian@example.com', linkedUserId: null }], missing: [] } }),
        );
        await page.goto(`${server.base}/yonetim/personel?kisi=${kasiyer.id}`, { waitUntil: 'domcontentloaded' });
        const d = page.getByRole('dialog', { name: `${kasiyer.name} details` });
        await d.getByRole('heading', { name: /^Permissions/ }).waitFor({ timeout: 8000 });
        await d.getByRole('heading', { name: 'Staff record in the Asil panel' }).waitFor({ timeout: 5000 });
        await d.getByText('Brian Kamau', { exact: true }).waitFor({ timeout: 5000 });
        kontrol(problems, 'personel çekmecesi', await metinler(d));
        await d.getByRole('button', { name: 'Save', exact: true }).click({ timeout: 5000 });
        const bildirim = page.getByText(`${kasiyer.name} saved`, { exact: true });
        await bildirim.waitFor({ timeout: 5000 });
        kontrol(problems, 'personel kayıt bildirimi', [await bildirim.textContent()]);
      });
      await adim('personel-yeni', async () => {
        await page.goto(`${server.base}/yonetim/personel?kisi=yeni`, { waitUntil: 'domcontentloaded' });
        const d = page.getByRole('dialog', { name: 'New staff member' });
        // Rol kasiyer olarak gelir; mağazada olmayan rol seçenekte yok
        const rol = await d.locator('select').first().evaluate((s) => [s.value, [...s.options].map((o) => o.textContent).join(', ')], undefined, { timeout: 8000 });
        if (rol[0] !== 'kasiyer' || rol[1] !== 'Owner, Manager, Cashier, Courier') problems.push(`yeni kişinin rolü: ${rol.join(' · ')}`);
        await d.getByRole('button', { name: 'Save', exact: true }).click({ timeout: 8000 });
        await d.getByText('Name is required', { exact: true }).waitFor({ timeout: 5000 });
        await d.getByText('PIN is required (4–6 digits)', { exact: true }).waitFor({ timeout: 5000 });
        kontrol(problems, 'yeni kişi', await metinler(d));
      });
      await adim('roller', async () => {
        await page.goto(`${server.base}/yonetim/roller`, { waitUntil: 'domcontentloaded' });
        await page.getByRole('heading', { name: 'Roles and permissions', exact: true }).first().waitFor({ timeout: 8000 });
        // Kasiyerin (telefonda seçili rol) ilk yetkisi değişir: kaydedilmemiş değişiklik şeridi; kaydedilmez
        const kutu = viewport === 'bilgisayar' ? page.getByRole('checkbox', { name: /^Cashier: / }).first() : page.locator('main input[type="checkbox"]:not([disabled])').filter({ visible: true }).first();
        await kutu.click({ timeout: 5000 });
        const serit = page.locator('[data-action-bar]');
        await serit.getByText(/^Unsaved changes/).first().waitFor({ state: 'attached', timeout: 5000 });
        kontrol(problems, 'roller', await metinler(page.locator('body')));
        await serit.getByRole('button', { name: 'Cancel', exact: true }).click({ timeout: 5000 });
        await serit.waitFor({ state: 'detached', timeout: 5000 });
      });
      await adim('odeme', async () => {
        await page.goto(`${server.base}/yonetim/odeme`, { waitUntil: 'domcontentloaded' });
        await page.getByRole('heading', { name: 'Payment methods', exact: true }).first().waitFor({ timeout: 8000 });
        await page.getByRole('button', { name: 'Add type' }).first().waitFor({ timeout: 5000 });
        kontrol(problems, 'ödeme türleri', await metinler(page.locator('body')));
      });
      for (const [ad, tur] of [['odeme-mpesa', /M-Pesa/], ['odeme-kart', /^Card/]]) {
        await adim(ad, async () => {
          await page.goto(`${server.base}/yonetim/odeme`, { waitUntil: 'domcontentloaded' });
          await page.getByRole('button', { name: tur }).filter({ visible: true }).first().click({ timeout: 8000 });
          const d = page.getByRole('dialog');
          const grup = d.getByRole('radiogroup', { name: 'Transaction code' });
          await grup.waitFor({ timeout: 5000 });
          const secili = (await grup.getByRole('radio', { checked: true }).textContent())?.trim();
          if (secili !== 'Required') problems.push(`işlem kodu "Required" değil: ${secili}`);
          kontrol(problems, `${ad} çekmecesi`, await metinler(d));
        });
      }
      await adim('odeme-yeni', async () => {
        await page.goto(`${server.base}/yonetim/odeme`, { waitUntil: 'domcontentloaded' });
        await page.getByRole('button', { name: 'Add type' }).first().click({ timeout: 8000 });
        // Çekmecenin adı "Payment method", başlığı "New payment method"
        const d = page.getByRole('dialog', { name: 'Payment method' });
        await d.getByRole('heading', { name: 'New payment method' }).waitFor({ timeout: 5000 });
        await d.getByRole('button', { name: 'Save', exact: true }).click({ timeout: 5000 });
        await d.getByText('Name is required', { exact: true }).waitFor({ timeout: 5000 });
        kontrol(problems, 'yeni ödeme türü', await metinler(d));
      });
      await adim('ayarlar', async () => {
        await page.goto(`${server.base}/yonetim/ayarlar`, { waitUntil: 'domcontentloaded' });
        await page.getByRole('heading', { name: 'Settings and backup', exact: true }).first().waitFor({ timeout: 8000 });
        await page.getByRole('switch', { name: /^Count by banknote/ }).waitFor({ timeout: 8000 });
        await page.getByRole('heading', { name: 'Receipt printer', exact: true }).waitFor({ timeout: 8000 });
        await page.getByRole('heading', { name: 'Version and updates', exact: true }).waitFor({ timeout: 8000 });
        kontrol(problems, 'ayarlar', await metinler(page.locator('body')));
        // KS34: sürüm seçme listesi (kasa güncelleme isteyebiliyorsa) ve "Denemeyi bitir" penceresi (deneme sürüyorsa) de
        // İngilizce; sunucudan gelen sürüm notu ve denetim iletileri veri sayılmaz, burada çıkmaz (liste boş ya da alınamadı)
        const surumSec = page.getByRole('button', { name: 'Choose version', exact: true }).and(page.locator(':visible'));
        if (await surumSec.count()) {
          await surumSec.first().click({ timeout: 5000 }).catch((e) => problems.push(`sürüm listesi açılamadı: ${String(e?.message ?? e).split('\n')[0]}`));
          await page.locator('#surum-secimi').waitFor({ timeout: 8000 }).catch(() => undefined);
          await settle(page);
          kontrol(problems, 'sürüm listesi', await metinler(page.locator('body')));
        }
        const bitir = page.getByRole('button', { name: 'Finish trial, start live use', exact: true }).and(page.locator(':visible'));
        // Bitirmenin engeli yoksa düğme gün açıkken kapalıdır (önce gün sonu). Burada panel seviye 3 konuşur: bitirmenin engeli
        // vardır, düğme gün açıkken de açıktır ve pencere nedenini yazar (bitirmenin kendisi: e2e/deneme-stoklu.mjs)
        if ((await bitir.count()) && (await bitir.first().isEnabled())) {
          await bitir.first().click({ timeout: 5000 });
          // Kapısı açık yeni kasada önce panelin giriş ve şube adımları gelir (başlık adımla değişir); neden o adımlarda da yazar
          const pencere = page.getByRole('dialog');
          await pencere.getByText('The trial can’t be finished right now', { exact: true }).waitFor({ timeout: 8000 });
          await settle(page);
          kontrol(problems, 'denemeyi bitir penceresi', await metinler(pencere));
          const giris = await pencere.getByText(/^Step [12] of 3/).count();
          if (!(await pencere.getByText(/^The Asil admin panel can’t take over the trial documents yet\. Nothing was deleted\./).count())) problems.push('denemeyi bitir penceresi bitirememenin nedenini söylemiyor');
          if ((await pencere.getByRole('button', { name: /^(Finish|Start|Delete)/ }).count()) || (!giris && (await pencere.locator('input').count()))) problems.push('denemeyi bitir penceresinde bitirme düğmesi ya da PIN alanı var');
          // Önizlemenin bilerek alınan reddi
          for (let i = problems.length - 1; i >= 0; i--) if (/^istek 409: GET \/api\/admin\/deneme\/bitir-stoklu$/.test(problems[i]) || /^konsol: Failed to load resource.*409/.test(problems[i])) problems.splice(i, 1);
          await pencere.getByRole('button', { name: /^(Close|Cancel|Vazgeç)$/ }).first().click({ timeout: 5000 });
          await pencere.waitFor({ state: 'hidden', timeout: 5000 });
        }
      });
      await adim('ayarlar-kaydet', async () => {
        // İngilizce ekranda değişen ayar Türkçedekiyle aynı değeri yazar: anahtar boolean, kapanış saati "SS:DD" (etiketi
        // "01:00 (night)"); sonra API'yle geri alınır
        const once = await a.call('patron', 'GET', '/admin/settings');
        await page.getByRole('switch', { name: /^Count by banknote/ }).click({ timeout: 5000 });
        if (once.closingTime == null) await page.getByRole('switch', { name: /^Closing time reminder/ }).click({ timeout: 5000 });
        const saat = page.getByRole('combobox', { name: 'Closing time', exact: true });
        await saat.selectOption('01:00', { timeout: 5000 });
        const etiket = (await saat.locator('option:checked').textContent())?.trim();
        if (etiket !== '01:00 (night)') problems.push(`kapanış saatinin etiketi "01:00 (night)" değil: ${etiket}`);
        await page.getByText('Unsaved changes', { exact: true }).waitFor({ state: 'attached', timeout: 5000 });
        kontrol(problems, 'kaydedilmemiş değişiklik', await metinler(page.locator('body')));
        // Kaydet şeridi sayfanın sonunda (iade süresinin kendi Save'i üstte)
        await page.getByRole('button', { name: 'Save', exact: true }).last().click({ timeout: 5000 });
        const bildirim = page.getByText('Settings saved', { exact: true });
        await bildirim.waitFor({ timeout: 5000 });
        kontrol(problems, 'ayar kayıt bildirimi', [await bildirim.textContent()]);
        const sonra = await a.call('patron', 'GET', '/admin/settings');
        if (sonra.banknoteCount !== !once.banknoteCount) problems.push(`banknot sayımı kaydedilmedi: ${once.banknoteCount} → ${sonra.banknoteCount}`);
        if (sonra.closingTime !== '01:00') problems.push(`kapanış saati "01:00" yazılmadı: ${sonra.closingTime}`);
        await a.call('patron', 'PUT', '/admin/settings', { banknoteCount: once.banknoteCount, closingTime: once.closingTime });
      });
    } catch (e) {
      failures.push(`perakende · ${viewport} · yönetim İngilizce (patron): ${String(e?.message ?? e).split('\n')[0]}`);
    } finally {
      await context.close();
    }
  }
  // Kasiyerin kaydı saklanınca açık oturumları kapanır (rol gövdede gider): sonraki akışlar için yeniden girilir
  await a.login('kasa');
}

/**
 * Siparişler ve bugünün iadesi şubenin dilinde (KS14; KP-32/5, KP-19/3): seçimsiz cihaz (şubenin dili İngilizce). Bugün
 * kapanan satış İade ekranında numarasıyla aranınca "No matching receipt" yerine "Today’s receipts" listesinde gelir; satırı
 * Siparişler › Closed'u o fişin dökümü açık ve Closed sekmesi seçili açar. Döküm, kalem iadesi penceresi ve satışın iptali
 * İngilizce; ilk görünümde bir adet müdürün PIN'iyle iade edilir (bildirim İngilizce) ve satış
 * iptal edilir (iptal sorusu ve bildirimi İngilizce). Açık sekmedeki satış kartı ve boş durum da taranır. Görünen metin,
 * erişilebilir adlar ve yer tutucularda Türkçe yok; veri (kişi ve ürün adları, yazılan nedenler) denetimin dışında. Telefonda,
 * en dar telefonda, bilgisayarda ve dokunmatik kasa bilgisayarında; taşma ve 44 px kuralı `denetle` ile
 */
async function siparislerIngilizce(browser, server, a, { yastik }, failures, denetle) {
  const TR = /[çğıöşüÇĞİÖŞÜ]|(?<![\p{L}\d])(?:adisyon\p{L}*|sipariş\p{L}*|kapanan|kapanış|açılış|ürün|ödendi|iade|iptal|ikram|neden|kalem\p{L}*|toplam|indirim|yazdır|bugün|gün|vazgeç|adet|liste|kasadan|kaldı|fiş|bulunamadı|aç)(?![\p{L}\d])/iu;
  const boot = await a.call('patron', 'GET', '/bootstrap');
  const cash = boot.paymentMethods.find((m) => m.name === 'Cash');
  const NEDEN = 'Customer changed mind';
  const veri = [...boot.users.map((u) => u.name), 'Cotton Pillow', 'Cash', NEDEN].sort((x, y) => y.length - x.length);
  const temizle = (s) => veri.reduce((t, ad) => t.split(ad).join(' '), s);
  const metinler = (kok) =>
    kok.evaluate((el) => {
      const out = [];
      const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let n = w.nextNode(); n; n = w.nextNode()) out.push(n.nodeValue ?? '');
      for (const e of el.querySelectorAll('[aria-label], [aria-description], [title], [placeholder]')) out.push(e.getAttribute('aria-label') ?? '', e.getAttribute('aria-description') ?? '', e.getAttribute('title') ?? '', e.getAttribute('placeholder') ?? '');
      return out.map((x) => x.trim()).filter(Boolean);
    });
  const kontrol = (problems, ad, liste) => {
    const turkce = liste.map(temizle).filter((x) => TR.test(x));
    if (turkce.length) problems.push(`${ad}: İngilizcede Türkçe kaldı: ${[...new Set(turkce)].slice(0, 8).join(' | ')}`);
  };
  // Onaysız ilk istek bilerek 403 alır (yetkili onayı açılır)
  const ONAY_403 = [/^istek 403: POST \/api\/orders\/[^/]+\/(refund-items|cancel-closed)$/, /^konsol: Failed to load resource.*403/];
  const GORUNUMLER = [['telefon', 'kasa'], ['kucuk-telefon', 'kasa'], ['bilgisayar', 'patron'], ['dokunmatik-pc', 'kasa']];
  for (const [i, [viewport, role]] of GORUNUMLER.entries()) {
    const yaz = i === 0;
    // Bugün kapanan satış (iki yastık, nakit) ve açık bir satış (Açık sekmesinin kartı)
    const s0 = await a.call('kasa', 'POST', '/orders', { type: 'tezgah' });
    const s1 = await a.call('kasa', 'POST', `/orders/${s0.id}/items`, { items: [{ productId: yastik.id, qty: 2 }] });
    await a.call('kasa', 'POST', `/orders/${s0.id}/payments`, { methodId: cash.id, amount: s1.total });
    const acik = await a.call('kasa', 'POST', '/orders', { type: 'tezgah' });
    await a.call('kasa', 'POST', `/orders/${acik.id}/items`, { items: [{ productId: yastik.id, qty: 1 }] });
    const { context, page, problems } = await openContext(browser, viewport, a.tokens[role], {});
    const adim = async (ad, fn, haric = []) => {
      problems.length = 0;
      try {
        await fn();
        await settle(page);
      } catch (e) {
        problems.push(`durum kurulamadı (${ad}): ${String(e?.message ?? e).split('\n')[0]}`);
        await page.screenshot({ path: join(ROOT, `e2e/out/perakende-siparisler-en-${viewport}-${role}-${ad}-hata.png`) }).catch(() => undefined);
      }
      await denetle(page, problems.filter((p) => !haric.some((r) => r.test(p))), { viewport, role, ad: `siparişler İngilizce › ${ad}`, sinif: 'temiz', slug: `siparisler-en-${ad}` });
    };
    const detay = page.getByRole('dialog', { name: `No ${s0.no}` });
    try {
      await adim('iade-bugun', async () => {
        await page.goto(`${server.base}/iade`, { waitUntil: 'domcontentloaded' });
        await page.getByRole('textbox', { name: 'Receipt no. or transaction code' }).fill(String(s0.no), { timeout: 8000 });
        await page.getByRole('button', { name: 'Search', exact: true }).click();
        const liste = page.locator('[data-iade-bugun]');
        await liste.getByRole('heading', { name: 'Today’s receipts', exact: true }).waitFor({ timeout: 8000 });
        if (await page.getByText('No matching receipt', { exact: true }).count()) problems.push('bugünün fişi varken "bulunamadı" görünüyor');
        if ((await page.evaluate(() => document.documentElement.lang)) !== 'en') problems.push('sayfanın dili İngilizce değil');
        await liste.getByRole('link', { name: new RegExp(`^Receipt #${s0.no} .*Open in Orders`) }).waitFor({ timeout: 5000 });
        kontrol(problems, 'iade araması', await metinler(page.locator('section.lp-leaf')));
      });
      await adim('kapanan-dokum', async () => {
        await page.locator('[data-iade-bugun]').getByRole('link', { name: new RegExp(`^Receipt #${s0.no} `) }).click({ timeout: 5000 });
        await page.waitForURL((u) => u.pathname === '/siparisler', { timeout: 8000 });
        await detay.waitFor({ timeout: 8000 });
        const secili = await page.getByRole('tab', { selected: true }).filter({ visible: true }).first().textContent();
        if (!/^Closed/.test(secili ?? '')) problems.push(`seçili sekme ${JSON.stringify(secili)} (Closed beklenirdi)`);
        for (const d of ['Return items', 'Void sale', 'Reprint receipt', 'Print gift receipt', 'Open sale']) await detay.getByRole('button', { name: d, exact: true }).waitFor({ timeout: 5000 });
        kontrol(problems, 'kapanan satışın dökümü', await metinler(detay));
      });
      await adim(
        'kalem-iade',
        async () => {
          await detay.getByRole('button', { name: 'Return items', exact: true }).click({ timeout: 5000 });
          const p = page.getByRole('dialog', { name: 'Return items' });
          await p.waitFor({ timeout: 5000 });
          await p.getByRole('button', { name: 'One more Cotton Pillow', exact: true }).click({ timeout: 5000 });
          await p.getByRole('textbox', { name: 'Return reason' }).fill(NEDEN);
          await p.getByText('To refund', { exact: true }).waitFor({ timeout: 5000 });
          kontrol(problems, 'kalem iadesi', await metinler(p));
          if (!yaz) return;
          await p.getByRole('button', { name: /^Refund / }).click({ timeout: 5000 });
          const onay = page.getByRole('dialog', { name: 'Manager approval' });
          await onay.waitFor({ timeout: 8000 });
          for (const d of PINS.mudur) await onay.getByRole('button', { name: d, exact: true }).click();
          await onay.getByRole('button', { name: 'Approve', exact: true }).click();
          // Kasiyer kör kasada: geri ödeme yolu yazılmaz, yalnız tutar
          await page.getByText(/^\D*[\d,]+ refunded/).first().waitFor({ timeout: 8000 });
          await p.waitFor({ state: 'hidden', timeout: 8000 });
          const sonuc = page.getByRole('dialog', { name: 'Return complete' });
          await sonuc.getByRole('button', { name: 'Print return slip', exact: true }).waitFor({ timeout: 5000 });
          kontrol(problems, 'biten iade', await metinler(sonuc));
        },
        ONAY_403,
      );
      if (yaz) {
        // Değişim: biten iadeden boş satış açılır, neyin geri verildiği satışın üstünde yazar
        await adim('degisim', async () => {
          await page.getByRole('dialog', { name: 'Return complete' }).getByRole('button', { name: 'New sale for the exchange', exact: true }).click({ timeout: 5000 });
          await page.waitForURL(/\/adisyon\//, { timeout: 8000 });
          const not = page.locator('[data-degisim]').filter({ visible: true });
          await not.getByText(/^Exchange: .*[\d,]+ was refunded \(Cash\)\. Scan the new item and take its full price$/).waitFor({ timeout: 8000 });
          kontrol(problems, 'değişim satışı', await metinler(not));
        });
        await adim(
          'satis-iptal',
          async () => {
            await page.goto(`${server.base}/siparisler`, { waitUntil: 'domcontentloaded' });
            await page.getByRole('tab', { name: /^Closed/ }).filter({ visible: true }).first().click({ timeout: 8000 });
            await page.locator(`[data-order-id="${s0.id}"]`).first().click({ timeout: 8000 });
            await detay.getByRole('button', { name: 'Void sale', exact: true }).click({ timeout: 8000 });
            const soru = page.getByRole('dialog', { name: 'Void sale' });
            await soru.waitFor({ timeout: 5000 });
            await soru.getByText(/Payments taken and items are voided/).waitFor({ timeout: 5000 });
            kontrol(problems, 'satışın iptali', await metinler(soru));
            await soru.getByRole('textbox').first().fill(NEDEN);
            await soru.getByRole('button', { name: 'Void sale', exact: true }).click();
            const onay = page.getByRole('dialog', { name: 'Manager approval' });
            await onay.waitFor({ timeout: 8000 });
            for (const d of PINS.mudur) await onay.getByRole('button', { name: d, exact: true }).click();
            await onay.getByRole('button', { name: 'Approve', exact: true }).click();
            await page.getByText('Sale voided', { exact: true }).first().waitFor({ timeout: 8000 });
            const o = await a.call('patron', 'GET', `/orders/${s0.id}`);
            if (o.status !== 'iptal') problems.push(`satış iptal edilmedi (${o.status})`);
          },
          ONAY_403,
        );
      } else {
        await page.keyboard.press('Escape');
        await page.keyboard.press('Escape');
      }
      await adim('acik', async () => {
        // Sayfa yenilenir: iade aramasından gelen döküm bir kez açılır, yenilenince yeniden açılmaz
        await page.goto(`${server.base}/siparisler`, { waitUntil: 'domcontentloaded' });
        await settle(page);
        if (await page.getByRole('dialog').count()) problems.push('yenilenen Siparişler iade aramasından gelen dökümü yeniden açtı');
        await page.getByRole('tab', { name: /^Open/ }).filter({ visible: true }).first().click({ timeout: 5000 });
        await page.locator('[data-order-card]').filter({ hasText: `No ${acik.no}` }).first().waitFor({ timeout: 8000 });
        kontrol(problems, 'açık siparişler', [...(await metinler(page.locator('section.lp-leaf'))), ...(await metinler(page.getByRole('tablist').filter({ visible: true }).first()))]);
      });
    } catch (e) {
      failures.push(`perakende · ${viewport} · ${role} · siparişler İngilizce: ${String(e?.message ?? e).split('\n')[0]}`);
    } finally {
      await context.close();
      if (!yaz) await a.call('patron', 'POST', `/orders/${s0.id}/cancel-closed`, { reason: 'Tarama' }).catch(() => undefined);
      await a.call('patron', 'POST', `/orders/${acik.id}/cancel`, { reason: 'Tarama' }).catch(() => undefined);
    }
  }
}

/**
 * Ekranın dili şubeden (KS04): cihazda seçim yokken giriş ekranı şubenin dilinde (İngilizce) açılır; dil cihazda ayrı
 * anahtarla saklanır, seçim yazılmaz, `<html lang>` İngilizce. Sunucuya ulaşılamayan yeniden açılış (giriş ekranı ve oturum
 * açıkken açılış ekranının hatası) son bilinen şube dilinde. Oturumu açık seçimsiz cihazda kabuk İngilizce; cihazda Türkçe
 * seçiliyse giriş ekranı Türkçe kalır. Gezilen ekran sayısını döner
 */
async function ekranDili(browser, server, a, failures) {
  const where = 'perakende · ekran dili';
  // Bilerek kesilen istekler (sunucu kapalı benzetimi) tarayıcının konsoluna düşer
  const kesilen = (x) => /^konsol: Failed to load resource: net::ERR_FAILED/.test(x);
  const depo = (page) => page.evaluate(() => ({ sube: localStorage.getItem('asilpos.pref.subeDili'), secim: localStorage.getItem('asilpos.pref.dil'), lang: document.documentElement.lang }));
  let n = 0;
  {
    const { context, page, problems } = await openContext(browser, 'telefon', null, {});
    try {
      await page.goto(`${server.base}/giris`, { waitUntil: 'domcontentloaded' });
      await page.getByRole('heading', { name: 'Welcome', exact: true }).waitFor({ timeout: 8000 });
      const d = await depo(page);
      if (d.sube !== '"en"' || d.secim !== null || d.lang !== 'en') problems.push(`seçimsiz cihazda giriş: depo ve dil ${JSON.stringify(d)}`);
      await page.screenshot({ path: join(ROOT, 'e2e/out/perakende-ekran-dili-giris.png') });
      n++;
      // Sunucu kapalı: giriş ekranının kodlu uyarısı İngilizce (dil cihazda saklanan şube dilinden)
      await page.route('**/api/auth/users', (r) => r.abort());
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.getByRole('alert').filter({ hasText: /This device can’t reach the till[\s\S]*K-201/ }).waitFor({ timeout: 8000 });
      await page.getByRole('heading', { name: 'Welcome', exact: true }).waitFor({ timeout: 2000 });
      if ((await depo(page)).lang !== 'en') problems.push('sunucu kapalıyken giriş ekranının dili İngilizce değil');
      await page.screenshot({ path: join(ROOT, 'e2e/out/perakende-ekran-dili-sunucu-yok.png') });
      n++;
    } catch (e) {
      problems.push(String(e?.message ?? e).split('\n')[0]);
      await page.screenshot({ path: join(ROOT, 'e2e/out/perakende-ekran-dili-hata.png') }).catch(() => undefined);
    } finally {
      for (const p of problems.filter((x) => !kesilen(x))) failures.push(`${where} · giriş: ${p}`);
      await context.close();
    }
  }
  {
    // Oturumu açık seçimsiz cihaz: dil açılış verisinin profilinden; açılış verisi alınamayınca hata ekranı da İngilizce
    const { context, page, problems } = await openContext(browser, 'bilgisayar', a.tokens.kasa, {});
    try {
      await page.goto(`${server.base}/kasa`, { waitUntil: 'domcontentloaded' });
      await page.getByRole('navigation', { name: 'Screens', exact: true }).first().waitFor({ timeout: 8000 });
      const d = await depo(page);
      if (d.sube !== '"en"' || d.secim !== null || d.lang !== 'en') problems.push(`seçimsiz cihazda kabuk: depo ve dil ${JSON.stringify(d)}`);
      n++;
      await page.route(/\/api\/bootstrap(\?|$)/, (r) => r.abort());
      await page.reload({ waitUntil: 'domcontentloaded' });
      // Kod ve Kopyala, uyarı bölgesinin altındaki satırda (KodSatiri)
      await page.getByRole('alert').filter({ hasText: 'This device can’t reach the till' }).waitFor({ timeout: 8000 });
      await page.getByText('K-201', { exact: true }).waitFor({ timeout: 2000 });
      await page.getByRole('button', { name: 'Copy', exact: true }).waitFor({ timeout: 2000 });
      await page.getByRole('button', { name: 'Try again', exact: true }).waitFor({ timeout: 2000 });
      await page.screenshot({ path: join(ROOT, 'e2e/out/perakende-ekran-dili-acilis-hatasi.png') });
      n++;
    } catch (e) {
      problems.push(String(e?.message ?? e).split('\n')[0]);
      await page.screenshot({ path: join(ROOT, 'e2e/out/perakende-ekran-dili-kabuk-hata.png') }).catch(() => undefined);
    } finally {
      for (const p of problems.filter((x) => !kesilen(x))) failures.push(`${where} · kabuk: ${p}`);
      await context.close();
    }
  }
  {
    // Cihazda Türkçe seçili: şubenin dili İngilizce olsa da Türkçe
    const { context, page, problems } = await openContext(browser, 'telefon', null, { dil: 'tr' });
    try {
      await page.goto(`${server.base}/giris`, { waitUntil: 'domcontentloaded' });
      await page.getByRole('heading', { name: 'Hoş geldiniz', exact: true }).waitFor({ timeout: 8000 });
      const d = await depo(page);
      if (d.sube !== '"en"' || d.secim !== '"tr"' || d.lang !== 'tr') problems.push(`Türkçe seçili cihazda giriş: depo ve dil ${JSON.stringify(d)}`);
      n++;
    } catch (e) {
      problems.push(String(e?.message ?? e).split('\n')[0]);
    } finally {
      for (const p of problems) failures.push(`${where} · Türkçe seçim: ${p}`);
      await context.close();
    }
  }
  return n;
}

/**
 * Okuyucuyla satış (KP-15a), bilgisayarda kasiyerle. Ürünler: Cotton Pillow (barkod 6001234500012), Linen Fabric (metre,
 * 6001234500029), Duvet Cover Set King (barkodsuz, aranarak), Gift Wrap. Birden çok ürünün barkodu (409) yönetimden
 * yazılamaz (aynı kod iki üründe olamaz; panelden ya da siteden gelen yinelenen kod): yanıt sunucunun biçimiyle tarayıcıda
 * verilir, uç testi tests/perakende-satis.test.ts
 */
async function satisAkisi(browser, server, a, { hediye, yastik }, failures, denetle) {
  const YASTIK = '6001234500012';
  const KUMAS = '6001234500029';
  const YOK = '0000000099999';
  const IKILI = '2000000000001';
  const { context, page, problems } = await openContext(browser, 'bilgisayar', a.tokens.kasa);
  // Beklenen yanıtlar: okunmayan barkod (404), birden çok ürün (409, benzetim), yetkili onayı isteyen ilk istek (403) ve
  // fiş yazıcısı kurulmamış kasada doğrudan basım (409; fiş tarayıcıdan basılır); tarayıcının konsol satırları da
  // ve yanıtı bilerek kesilen artırma ve azaltma (tarayıcı "ERR_FAILED" yazar)
  const beklenen = (x) =>
    /^istek (404|409): GET \/api\/urunler\/barkod$/.test(x) ||
    /^istek 409: POST \/api\/kasa\/fis$/.test(x) ||
    /^istek 409: POST \/api\/orders\/[^/]+\/items\/[^/]+\/adet$/.test(x) ||
    /^istek 403: POST \/api\/orders\/[^/]+\/items\/[^/]+\/void$/.test(x) ||
    /^konsol: Failed to load resource: (the server responded with a status of (403|404|409)|net::ERR_FAILED)/.test(x);
  let adim = 'açılış';
  const satirlar = page.locator('li[data-satir]');
  const satir = (ad) => satirlar.filter({ hasText: ad });
  const adetBekle = async (ad, n, kac = 1) =>
    until(async () => (await satir(ad).count()) === kac && (await satir(ad).last().getAttribute('data-adet')) === String(n), 8000, `${ad} satırı ${n} adet (${kac} satır) olmadı`);
  const arama = page.getByRole('searchbox', { name: 'Ürün ara' });
  try {
    await page.route(`**/api/urunler/barkod?kod=${IKILI}`, (route) =>
      route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ error: 'Bu barkod birden çok üründe', code: 'barcode_ambiguous', matches: [{ id: yastik.id, name: 'Cotton Pillow' }, { id: hediye.id, name: 'Gift Wrap' }] }) }),
    );
    await page.goto(`${server.base}/satis`, { waitUntil: 'domcontentloaded' });
    await settle(page);
    await page.waitForURL(/\/adisyon\//, { timeout: 8000 });
    await until(() => page.evaluate(() => document.documentElement.dataset.okuyucu === 'acik'), 8000, 'okuyucu dinleyicisi kurulmadı');
    const ilkAdres = page.url();
    // Benzetimin tuşları CDP'den sırayla gider: her biri sayfada işlenince sıradaki yollanır. Sayfanın ilk kullanıcı
    // etkileşimi (ses ve ekran kilidi hazırlığı) ilk tuşu geciktirip diziyi koparırdı; gerçek okuyucu işlenmeyi beklemez.
    // Önce başlığa bir dokunuş
    await page.getByRole('heading', { level: 1 }).click();
    await page.waitForTimeout(300);

    adim = 'odak hiçbir yerde değilken okutma';
    await page.evaluate(() => (document.activeElement instanceof HTMLElement ? document.activeElement.blur() : undefined));
    // Otomatik kilit okutmayı etkinlik sayar: yutulan her tuş etkinlik olayını yayar
    await page.evaluate(() => {
      window.__etkinlik = 0;
      window.addEventListener('asilpos:etkinlik', () => window.__etkinlik++);
    });
    await okut(page, YASTIK);
    await adetBekle('Cotton Pillow', 1);
    const etkinlik = await page.evaluate(() => window.__etkinlik);
    if (etkinlik < YASTIK.length + 1) failures.push(`perakende · satış akışı: okutma etkinlik sayılmadı (${etkinlik} olay; otomatik kilit sürekli okutan kasiyeri kilitler)`);

    adim = 'arama kutusundayken aynı ürün';
    await arama.click();
    await okut(page, YASTIK);
    await adetBekle('Cotton Pillow', 2);
    if ((await arama.inputValue()) !== '') failures.push('perakende · satış akışı: okutulan kod arama kutusuna düştü');

    adim = 'adet kutusundayken başka ürün';
    const yastikAdet = page.getByRole('textbox', { name: 'Adet: Cotton Pillow' });
    await yastikAdet.click();
    await okut(page, KUMAS);
    await adetBekle('Linen Fabric', 1);
    if ((await yastikAdet.inputValue()) !== '2') failures.push(`perakende · satış akışı: adet kutusuna okutulan kod düştü (${await yastikAdet.inputValue()})`);
    await page.keyboard.press('Escape');
    await adetBekle('Cotton Pillow', 2);
    if (!/metre/i.test(await satir('Linen Fabric').innerText())) failures.push('perakende · satış akışı: metreyle satılan ürünün birimi satırda yok');

    adim = 'adet kutusundayken aynı ürün, sonra kutudan çıkış';
    await yastikAdet.click();
    await okut(page, YASTIK);
    await adetBekle('Cotton Pillow', 3);
    await until(async () => (await yastikAdet.inputValue()) === '3', 3000, `odaktaki adet kutusu okutulan adedi göstermedi (${await yastikAdet.inputValue()})`);
    // Yazılmamış kutudan çıkmak hiçbir şey yapmaz: okutulan adet iptal edilmez, onay istenmez
    await page.getByRole('heading', { level: 1 }).click();
    await page.waitForTimeout(500);
    if (await page.getByRole('dialog', { name: 'Yetkili onayı' }).count()) failures.push('perakende · satış akışı: yazılmamış adet kutusundan çıkınca yetkili onayı açıldı');
    await adetBekle('Cotton Pillow', 3);
    {
      const o = await a.call('kasa', 'GET', `/orders/${new URL(page.url()).pathname.split('/').pop()}`);
      const voided = o.items.filter((i) => i.voided).length;
      if (voided) failures.push(`perakende · satış akışı: adet kutusundan çıkınca ${voided} kalem iptal edildi`);
    }

    adim = 'insanın yazdığı arama';
    await arama.click();
    await page.keyboard.type('Duvet', { delay: 120 });
    await until(async () => (await arama.inputValue()) === 'Duvet', 3000, 'yavaş yazı arama kutusuna düşmedi');
    await page.getByRole('button', { name: /Duvet Cover Set King/ }).first().waitFor({ timeout: 5000 });
    await page.keyboard.press('Enter');
    await adetBekle('Duvet Cover Set King', 1);
    if ((await arama.inputValue()) !== '') failures.push('perakende · satış akışı: aramadan eklenince kutu boşalmadı');

    // KS31 incelemesi: kesin sonuç yokken (yalnız yazım hatası benzeri) Enter hiçbir şey eklemez; benzer "Benzer"
    // başlığının altında, dokunarak seçilir
    adim = 'kesin sonuç yokken Enter';
    await arama.click();
    await page.keyboard.type('Duvwt', { delay: 60 });
    await page.getByRole('heading', { name: 'Benzer', exact: true }).waitFor({ timeout: 5000 });
    await page.getByRole('button', { name: /Duvet Cover Set King/ }).first().waitFor({ timeout: 5000 });
    await page.keyboard.press('Enter');
    await page.waitForTimeout(800);
    await adetBekle('Duvet Cover Set King', 1);
    if ((await arama.inputValue()) !== 'Duvwt') failures.push('perakende · satış akışı: kesin sonuç yokken Enter arama kutusunu boşalttı');
    await arama.fill('');

    adim = 'okunmayan barkod (404)';
    await page.evaluate(() => (document.activeElement instanceof HTMLElement ? document.activeElement.blur() : undefined));
    await okut(page, YOK);
    await page.getByText(`${YOK}: bu barkodla ürün yok`).first().waitFor({ timeout: 5000 });
    await page.getByRole('button', { name: 'Aramada aç' }).first().click({ timeout: 5000 });
    await until(async () => (await arama.inputValue()) === YOK, 3000, 'kod aramada açılmadı');
    await page.getByText(new RegExp(`“${YOK}” hiçbir ürünün`)).first().waitFor({ timeout: 5000 });
    await arama.press('Escape');

    adim = 'birden çok ürün (409)';
    await page.evaluate(() => (document.activeElement instanceof HTMLElement ? document.activeElement.blur() : undefined));
    await okut(page, IKILI);
    const secim = page.getByRole('dialog', { name: 'Ürünü seçin' });
    await secim.waitFor({ timeout: 5000 });
    await secim.getByRole('button', { name: /Gift Wrap/ }).click({ timeout: 5000 });
    await adetBekle('Gift Wrap', 1);

    adim = 'az önce okutulan satırı azaltma (onaysız)';
    await page.getByRole('button', { name: 'Artır: Gift Wrap' }).click();
    await adetBekle('Gift Wrap', 2);
    await page.getByRole('button', { name: 'Azalt: Gift Wrap' }).click();
    await adetBekle('Gift Wrap', 1);
    if (await page.getByRole('dialog', { name: 'Yetkili onayı' }).count()) failures.push('perakende · satış akışı: az önce okutulan satır azaltılırken yetkili onayı istendi');

    adim = 'art arda okutmalar';
    await page.evaluate(() => (document.activeElement instanceof HTMLElement ? document.activeElement.blur() : undefined));
    for (const kod of [YASTIK, YASTIK, KUMAS, YASTIK]) await okut(page, kod);
    await adetBekle('Cotton Pillow', 6);
    await adetBekle('Linen Fabric', 2);

    adim = 'yanıtı kaybolan artırma ve azaltma';
    // KS05: sunucu işler, yanıt tarayıcıya ulaşmaz (bağlantı koptu). Ekran aynı istek kimliğiyle yineler, sunucu ikinci kez
    // yazmaz: adet bir kez değişir. Yanıt gelene dek ödeme penceresi açılmaz
    {
      const satisId = new URL(page.url()).pathname.split('/').pop();
      const odemeDugmesi = page.getByRole('button', { name: 'Ödeme al', exact: true }).first();
      const sunucudaYastik = async () => (await a.call('kasa', 'GET', `/orders/${satisId}`)).items.filter((i) => !i.voided && i.name === 'Cotton Pillow').reduce((t, i) => t + i.qty, 0);
      for (const [yol, dugme, adetSonra] of [
        ['adet', 'Artır: Cotton Pillow', 7],
        ['void', 'Azalt: Cotton Pillow', 6],
      ]) {
        const govdeler = [];
        let birak = () => undefined;
        const tutuldu = new Promise((r) => (birak = r));
        await page.route(`**/api/orders/*/items/*/${yol}`, async (route) => {
          govdeler.push(route.request().postDataJSON());
          if (govdeler.length > 1) return route.continue();
          await tutuldu;
          await route.fetch();
          await route.abort('failed');
        });
        await page.getByRole('button', { name: dugme, exact: true }).click();
        await until(async () => govdeler.length === 1, 5000, `${yol} isteği gitmedi`);
        await page.waitForTimeout(200);
        await odemeDugmesi.click();
        await page.waitForTimeout(200);
        if ((await odemeDugmesi.getAttribute('aria-busy')) !== 'true' || (await page.getByRole('dialog').count())) failures.push(`perakende · satış akışı: ${yol} isteğinin yanıtı beklenirken Ödeme beklemedi`);
        birak();
        await page.getByText('Bağlantı koptu: işlem yeniden deneniyor. Yanıt gelene dek ödeme alınmaz').first().waitFor({ timeout: 5000 });
        await adetBekle('Cotton Pillow', adetSonra);
        // Basılan Ödeme yutulmaz: yanıt 5 sn içinde gelirse pencere kendiliğinden açılır, gelmezse düğme yeniden basılır olur
        await until(async () => (await page.getByRole('dialog').count()) > 0 || (await odemeDugmesi.getAttribute('aria-busy')) !== 'true', 8000, `${yol} yanıtı gelince Ödeme beklemede kaldı`);
        await page.waitForTimeout(150);
        if (await page.getByRole('dialog').count()) {
          await page.keyboard.press('Escape');
          await until(async () => (await page.getByRole('dialog').count()) === 0, 5000, 'ödeme penceresi kapanmadı');
        }
        await page.unroute(`**/api/orders/*/items/*/${yol}`);
        if (govdeler.length !== 2 || !/^[A-Za-z0-9_-]{8,64}$/.test(govdeler[0]?.istek ?? '') || govdeler[0].istek !== govdeler[1]?.istek)
          failures.push(`perakende · satış akışı: yanıtı kaybolan ${yol} isteği aynı kimlikle bir kez yinelenmedi (${JSON.stringify(govdeler)})`);
        const sunucuda = await sunucudaYastik();
        if (sunucuda !== adetSonra) failures.push(`perakende · satış akışı: yanıtı kaybolan ${yol} isteğinden sonra sunucuda ${sunucuda} yastık (${adetSonra} beklenirdi)`);
      }
      if (await page.getByRole('dialog', { name: 'Yetkili onayı' }).count()) failures.push('perakende · satış akışı: az önce okutulan satırın azaltması yetkili onayı istedi');
    }

    adim = 'adet: artı ve yazarak';
    await page.getByRole('button', { name: 'Artır: Linen Fabric' }).click();
    await adetBekle('Linen Fabric', 3);
    await page.getByRole('textbox', { name: 'Adet: Linen Fabric' }).fill('6');
    await page.keyboard.press('Enter');
    await adetBekle('Linen Fabric', 6);

    adim = 'yazılan adet: okutma ve Ödeme al önce onu uygular';
    // Kutudan çıkılmadan: 7 yazılır, sıradaki ürün okutulur; adet de okutulan ürün de satırda. Sonra 6 yazılıp tek dokunuşla
    // ödeme: istek geç yanıtlanır, düğme bekler, pencere kendiliğinden doğru tutarla açılır
    {
      const kutu = page.getByRole('textbox', { name: 'Adet: Linen Fabric' });
      await kutu.click();
      await page.keyboard.type('7', { delay: 60 });
      await until(async () => (await kutu.inputValue()) === '7', 3000, 'adet kutusuna 7 yazılmadı');
      await okut(page, YASTIK);
      await adetBekle('Linen Fabric', 7);
      await adetBekle('Cotton Pillow', 7);
      await page.getByRole('button', { name: 'Azalt: Cotton Pillow', exact: true }).click();
      await adetBekle('Cotton Pillow', 6);
      await page.route('**/api/orders/*/items/*/void', async (route) => {
        await new Promise((r) => setTimeout(r, 700));
        await route.continue();
      });
      await kutu.click();
      await page.keyboard.type('6', { delay: 60 });
      await until(async () => (await kutu.inputValue()) === '6', 3000, 'adet kutusuna 6 yazılmadı');
      await page.getByRole('button', { name: 'Ödeme al', exact: true }).first().click();
      const odeme = page.getByRole('dialog').first();
      await odeme.waitFor({ timeout: 8000 });
      await adetBekle('Linen Fabric', 6);
      const satis = await a.call('kasa', 'GET', `/orders/${new URL(page.url()).pathname.split('/').pop()}`);
      const tutar = String(Math.round(satis.total / 100)).replace(/\B(?=(\d{3})+$)/g, '[.,]');
      if (!new RegExp(tutar).test(await odeme.innerText())) failures.push(`perakende · satış akışı: yazılan adetten sonra ödeme penceresinin tutarı satışınki değil (${satis.total})`);
      await page.unroute('**/api/orders/*/items/*/void');
      await page.keyboard.press('Escape');
      await odeme.waitFor({ state: 'detached', timeout: 5000 });
    }

    adim = 'eklenemeyen ürün adıyla söylenir';
    await page.route('**/api/orders/*/items/*/adet', (route) => route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ error: 'Satır bu arada değişti', code: 'satir_degisti' }) }));
    await page.evaluate(() => (document.activeElement instanceof HTMLElement ? document.activeElement.blur() : undefined));
    await okut(page, YASTIK);
    await page.getByText('Eklenmedi: Cotton Pillow. Yeniden okutun').first().waitFor({ timeout: 5000 });
    await page.unroute('**/api/orders/*/items/*/adet');
    await adetBekle('Cotton Pillow', 6);

    adim = 'azaltma (yetkili onayı)';
    // Yanlış okutma penceresi (2 dakika) geçmiş satır: akış saatten bağımsız olsun diye satır kayıtta eskitilir
    {
      const sqlite = new Database(join(server.dataDir, 'lafpos.db'));
      try {
        sqlite.prepare("UPDATE order_items SET sent_at = sent_at - 130000 WHERE order_id = ? AND name = 'Linen Fabric'").run(new URL(page.url()).pathname.split('/').pop());
      } finally {
        sqlite.close();
      }
    }
    await page.getByRole('button', { name: 'Azalt: Linen Fabric' }).click();
    const onay = page.getByRole('dialog', { name: 'Yetkili onayı' });
    await onay.waitFor({ timeout: 5000 });
    // Yetkili PIN'i klavyeden hızlı (40 ms aralık; okuyucu eşiğinin altında, insan): haneler kaybolmaz
    await page.keyboard.type(PINS.mudur, { delay: 40 });
    const haneler = onay.locator('[role="status"][aria-label$="hane girildi"]');
    await until(async () => (await haneler.getAttribute('aria-label')) === '4 hane girildi', 3000, `40 ms aralıklı PIN'in haneleri kayboldu (${await haneler.getAttribute('aria-label')})`);
    await onay.getByRole('button', { name: 'Onayla', exact: true }).click();
    await adetBekle('Linen Fabric', 5);

    adim = 'satıra indirim';
    await satir('Duvet Cover Set King').getByRole('button').first().click();
    const sp = page.getByRole('dialog', { name: /Duvet Cover Set King/ });
    await sp.getByRole('button', { name: 'Satıra indirim' }).click({ timeout: 5000 });
    await sp.getByRole('textbox', { name: 'İndirim değeri' }).fill('10');
    // Kurulumun hazır nedenleri şubenin dilinde (KP-19)
    await sp.getByRole('button', { name: 'Student', exact: true }).click();
    await sp.getByRole('button', { name: 'Uygula', exact: true }).click();
    await until(async () => (await satir('Duvet Cover Set King').innerText()).includes('İndirim'), 5000, 'satır indirimi görünmedi');
    // İndirimli satıra yazılan büyük adet: eksik adet yeni satır olur (+ düğmesi gibi), indirimli satır değişmez
    adim = 'indirimli satıra adet yazma';
    await satir('Duvet Cover Set King').first().getByRole('textbox').fill('3');
    await page.keyboard.press('Enter');
    await until(async () => (await satir('Duvet Cover Set King').count()) === 2, 8000, 'indirimli satıra yazılan adet yeni satır olmadı');
    await adetBekle('Duvet Cover Set King', 2, 2);
    if ((await satir('Duvet Cover Set King').first().getAttribute('data-adet')) !== '1') failures.push('perakende · satış akışı: indirimli satırın adedi değişti');
    await page.evaluate(() => (document.activeElement instanceof HTMLElement ? document.activeElement.blur() : undefined));

    adim = 'satış indirimi';
    await page.getByRole('button', { name: 'İndirim', exact: true }).click();
    const si = page.getByRole('dialog', { name: 'Satış indirimi' });
    await si.waitFor({ timeout: 5000 });
    // Yüzde klavyeden hızlı (45 ms aralık, insan): "10" → %10, "0"a düşmez. Sonra silinir ve %5 seçilir (satır indirimiyle
    // birlikte kasiyerin sınırında kalır)
    const yuzde = si.locator('output[aria-label="İndirim yüzdesi"]');
    await page.keyboard.type('10', { delay: 45 });
    await until(async () => (await yuzde.innerText()).replace(/\s/g, '') === '%10', 3000, `45 ms aralıklı yüzde kayboldu (${await yuzde.innerText()})`);
    await page.keyboard.press('Delete');
    await until(async () => /^%0?$/.test((await yuzde.innerText()).replace(/\s/g, '')), 3000, `yüzde silinmedi (${await yuzde.innerText()})`);
    await si.getByRole('button', { name: '5', exact: true }).click();
    await si.getByPlaceholder('Ya da başka bir neden yazın').fill('Sadakat');
    await si.getByRole('button', { name: 'Uygula', exact: true }).click();
    await page.getByText('Satış indirimi', { exact: true }).first().waitFor({ timeout: 5000 });
    await si.waitFor({ state: 'detached', timeout: 5000 });
    {
      const o = await a.call('kasa', 'GET', `/orders/${new URL(page.url()).pathname.split('/').pop()}`);
      if (o.discountType !== 'percent' || o.discountValue !== 5) failures.push(`perakende · satış akışı: satış indirimi ${o.discountType} ${o.discountValue} (yüzde 5 beklenirdi)`);
    }

    adim = 'ödeme penceresi açıkken okutma';
    const satirSayisi = await satirlar.count();
    await page.getByRole('button', { name: 'Ödeme al', exact: true }).click();
    const od = page.getByRole('dialog', { name: /^Ödeme · / });
    await od.waitFor({ timeout: 5000 });
    await okut(page, YASTIK);
    await page.getByText('Okutulan ürün eklenmedi: önce açık pencereyi kapatın').first().waitFor({ timeout: 5000 });
    await page.waitForTimeout(400);
    if ((await satirlar.count()) !== satirSayisi || (await satir('Cotton Pillow').getAttribute('data-adet')) !== '6') failures.push('perakende · satış akışı: ödeme penceresi açıkken okutulan ürün eklendi');

    adim = 'ödeme tutarı klavyeden hızlı';
    // 45 ms aralıklı insan yazımı tutarın her hanesini yazar ("1500", "500" değil); sonra Tamamı
    await page.keyboard.type('1500', { delay: 45 });
    await until(async () => (await od.getByRole('button', { name: /^Alınacak tutar: / }).getAttribute('aria-label')) === 'Alınacak tutar: 1500', 3000, `45 ms aralıklı tutar kayboldu (${await od.getByRole('button', { name: /^Alınacak tutar: / }).getAttribute('aria-label')})`);
    await od.getByRole('button', { name: /^Tamamı/ }).first().click();

    adim = 'M-Pesa kodu okuyucuyla, ödeme';
    await od.getByRole('button', { name: /M-Pesa/ }).first().click();
    const kod = od.getByRole('textbox', { name: 'M-Pesa kodu' });
    await until(() => kod.evaluate((el) => el === document.activeElement), 3000, 'odak M-Pesa kodu alanına gelmedi');
    await okut(page, 'SLK4H7Q2XZ');
    const sonuc = page.getByRole('dialog', { name: 'Satış kapandı' });
    await sonuc.waitFor({ timeout: 8000 });
    problems.splice(0, problems.length, ...problems.filter((x) => !beklenen(x)));
    await denetle(page, problems, { viewport: 'bilgisayar', role: 'kasa', ad: '@satis › sonuc', sinif: 'satis', slug: 'satis-sonuc' });
    problems.length = 0;
    const kapanan = await a.call('kasa', 'GET', `/orders/${new URL(ilkAdres).pathname.split('/').pop()}`);
    if (kapanan.status !== 'kapali') failures.push(`perakende · satış akışı: satış kapanmadı (${kapanan.status})`);
    const sunucuSatir = kapanan.items.filter((i) => !i.voided).length;
    if (sunucuSatir !== satirSayisi) failures.push(`perakende · satış akışı: sunucuda ${sunucuSatir} satır, ekranda ${satirSayisi}`);

    adim = 'fiş';
    // Fiş şubenin dilinde (KP-19): cihaz Türkçe, Kenya şubesi İngilizce. Doğrudan basmanın ekran dışı kopyası ve (yazıcı
    // olmadığı için ardından) tarayıcının yazdırma alanı sayfaya eklendikleri anda okunur; ikisi de şubenin `lang`ini taşır
    await page.evaluate(() => {
      window.__fisler = [];
      new MutationObserver((kayitlar) => {
        for (const el of kayitlar.flatMap((k) => [...k.addedNodes])) {
          if (el instanceof HTMLElement && el.matches('.rc-raster, .print-area')) window.__fisler.push({ kap: el.classList[0], lang: el.lang, metin: el.textContent, pay: el.style.getPropertyValue('--rc-sag-pay'), sag: el.hasAttribute('data-sag-pay') });
        }
      }).observe(document.body, { childList: true, subtree: true });
    });
    await sonuc.getByRole('button', { name: 'Fiş yazdır' }).click({ timeout: 5000 });
    await until(() => page.evaluate(() => window.__fisler.length >= 2), 8000, 'fiş iki yoldan (doğrudan basma, sonra tarayıcı) çizilmedi');
    const fisler = await page.evaluate(() => ({ cihaz: document.documentElement.lang, hepsi: window.__fisler }));
    if (fisler.cihaz !== 'tr') failures.push(`perakende · satış akışı: cihazın dili Türkçe değil (${fisler.cihaz})`);
    // Satış fişinin bütün sözleri İngilizce, düzeni mağazanın (fiş no ve kasiyer; tezgâh, garson ve kişi sayısı yok). Kasiyer
    // kör kasada: kapanan satışın dökümü boş gelir, kodu ve kasiyeri fişe ödeme ekranı verir
    if (kapanan.payments.length) failures.push('perakende · satış akışı: kör kasada kapanan satışın ödeme dökümü geldi');
    const BEKLENEN = ['RECEIPT', 'Receipt no.', `Cashier: ${kapanan.waiterName}`, 'TOTAL', 'M-Pesa ref SLK4H7Q2XZ', 'THIS IS NOT A TAX INVOICE'];
    const TURKCE = /ADİSYON|NÜSHASI|TOPLAM|Ara toplam|İndirim|Tarih|Garson|Kasiyer|kişi|Tezgâh|KDV|Şube |MALİ/;
    for (const f of fisler.hepsi) {
      // Mağazanın hazır fişi (0.87.0): KDV dökümü yok, iki basım yolunda da sağdan 4 mm pay
      if (/VAT|Exempt/.test(f.metin) || f.pay !== '4mm' || !f.sag) failures.push(`perakende · satış akışı: mağazanın sade fişi değil (${f.kap}, sağ pay ${f.pay || 'yok'}): ${f.metin.slice(0, 300)}`);
      const eksik = BEKLENEN.filter((s) => !f.metin.includes(s));
      if (f.lang !== 'en' || eksik.length || TURKCE.test(f.metin)) failures.push(`perakende · satış akışı: fiş şubenin dilinde değil (${f.kap}, ${f.lang}; eksik: ${eksik.join(', ') || 'yok'}; Türkçe: ${TURKCE.exec(f.metin)?.[0] ?? 'yok'}): ${f.metin.slice(0, 300)}`);
    }
    await page.waitForTimeout(500);

    adim = 'hediye fişi (ödeme sonucu)';
    // Fiyatsız nüsha (KP-36): aynı iki yoldan, şubenin dilinde ve aynı sağ payla; tutar, ödeme, kod ve kasiyer yok
    await page.evaluate(() => (window.__fisler = []));
    await sonuc.getByRole('button', { name: 'Hediye fişi yazdır', exact: true }).click({ timeout: 5000 });
    // Sıradaki iş: önceki fişin tarayıcı yazdırması `afterprint`i en çok 6 sn bekletir. Yazdırma alanı önceki fişten açık
    // kalmış olabilir (düğüm eklenmez, içeriği değişir): doğrudan sayfadan okunur
    await until(() => page.evaluate(() => window.__fisler.some((f) => f.kap === 'rc-raster')), 15_000, 'hediye fişi doğrudan basma için çizilmedi');
    await until(() => page.evaluate(() => /GIFT RECEIPT/.test(document.querySelector('.print-area')?.textContent ?? '')), 15_000, 'hediye fişi yazdırma alanına çizilmedi');
    const hediyeler = await page.evaluate(() => {
      const el = document.querySelector('.print-area');
      return [window.__fisler.find((f) => f.kap === 'rc-raster'), { kap: 'print-area', lang: el.lang, metin: el.textContent, pay: el.style.getPropertyValue('--rc-sag-pay') }];
    });
    for (const f of hediyeler) {
      const eksik = ['GIFT RECEIPT', 'Receipt no.', 'Cotton Pillow', 'Returns code'].filter((s) => !f.metin.includes(s));
      const fazla = /TOTAL|M-Pesa|SLK4H7Q2XZ|Cashier|Discount|VAT|KES|KSh|\d,\d{3}/.exec(f.metin.replace(/Date\d{2}\/\d{2}\/\d{4}, \d{2}:\d{2}/, ''))?.[0];
      if (f.lang !== 'en' || f.pay !== '4mm' || eksik.length || fazla || TURKCE.test(f.metin)) failures.push(`perakende · satış akışı: hediye fişi (${f.kap}, ${f.lang}, sağ pay ${f.pay || 'yok'}; eksik: ${eksik.join(', ') || 'yok'}; fazla: ${fazla ?? 'yok'}): ${f.metin.slice(0, 300)}`);
    }
    await page.waitForTimeout(500);

    adim = 'sonuç ekranında aralıksız okutmalar: yeni satış';
    // Üç okutma aralıksız: yeni satışa geçerken biri kaybolmaz
    for (const k of [YASTIK, KUMAS, YASTIK]) await okut(page, k);
    await page.waitForURL((u) => u.href !== ilkAdres && /\/adisyon\//.test(u.pathname), { timeout: 8000 });
    await adetBekle('Cotton Pillow', 2);
    await adetBekle('Linen Fabric', 1);
    await until(() => page.evaluate(() => document.documentElement.dataset.okuyucu === 'acik'), 5000, 'yeni satışta okuyucu kurulmadı');
    await okut(page, YASTIK);
    await adetBekle('Cotton Pillow', 3);
    const yeniAdres = page.url();
    const yeniId = new URL(yeniAdres).pathname.split('/').pop();
    const sunucudaAdet = async () => {
      const o = await a.call('kasa', 'GET', `/orders/${yeniId}`);
      return o.items.filter((i) => !i.voided).map((i) => `${i.name}×${i.qty}`).sort().join(', ');
    };
    const beklenenAdet = await sunucudaAdet();

    adim = 'yenileme ve Geri: sonuç ekranında okutulan yeniden eklenmez';
    await page.reload({ waitUntil: 'domcontentloaded' });
    await settle(page);
    await adetBekle('Cotton Pillow', 3);
    await page.waitForTimeout(800);
    if ((await sunucudaAdet()) !== beklenenAdet) failures.push(`perakende · satış akışı: sayfa yenilenince ürün yeniden eklendi (${await sunucudaAdet()}; ${beklenenAdet} beklenirdi)`);
    await page.goto(`${server.base}/siparisler`, { waitUntil: 'domcontentloaded' });
    await settle(page);
    await page.goBack({ waitUntil: 'domcontentloaded' });
    await page.waitForURL(yeniAdres, { timeout: 8000 });
    await adetBekle('Cotton Pillow', 3);
    await page.waitForTimeout(800);
    if ((await sunucudaAdet()) !== beklenenAdet) failures.push(`perakende · satış akışı: Geri'yle dönünce ürün yeniden eklendi (${await sunucudaAdet()}; ${beklenenAdet} beklenirdi)`);
    // Temizlik: yeni satış iptal (gün sonu taraması açık satış istemez)
    await a.call('patron', 'POST', `/orders/${new URL(page.url()).pathname.split('/').pop()}/cancel`, { reason: 'Tarama' });
    for (const p of problems.filter((x) => !beklenen(x))) failures.push(`perakende · satış akışı: ${p}`);
  } catch (e) {
    failures.push(`perakende · satış akışı · ${adim}: ${String(e?.message ?? e).split('\n')[0]}`);
    await page.screenshot({ path: join(ROOT, 'e2e/out/perakende-satis-akisi-hata.png') }).catch(() => undefined);
  } finally {
    await context.close();
  }
}

/**
 * Başı görülmeyen okutma (src/lib/okuyucu/useOkuyucu.ts): ilk haneler ekran çizilmeden basılır, kalanı İade'nin dinleyicisi
 * kurulunca gelir. Kalan aranmaz, uyarı çıkar; sonraki okutma olağan aranır. Tuşların damgası elle verilir: açılış ne kadar
 * sürerse sürsün okuyucunun 5 ms'lik aralığıdır
 */
async function acilisOkutmasi(browser, server, a, failures) {
  const KOD = '6001234500012';
  const where = 'perakende · bilgisayar · iade açılırken okutma';
  const { context, page } = await openContext(browser, 'bilgisayar', a.tokens.patron);
  const aranan = [];
  page.on('request', (r) => {
    if (new URL(r.url()).pathname === '/api/iade/ara') aranan.push(r.postDataJSON()?.q);
  });
  try {
    let ac = () => {};
    const kapi = new Promise((r) => (ac = r));
    await page.route('**/api/bootstrap*', async (r) => {
      await kapi;
      await r.continue().catch(() => undefined);
    });
    await page.goto(`${server.base}/iade`, { waitUntil: 'commit' });
    await until(() => page.evaluate(() => !!window.__tusKosusu), 8000, 'tuş kaydı kurulmadı');
    const cdp = await context.newCDPSession(page);
    const t0 = Date.now() / 1000;
    const tuslar = [...KOD, 'Enter'].map((key, i) => ({ type: 'keyDown', key, text: key === 'Enter' ? '\r' : key, timestamp: t0 + i * 0.005 }));
    for (const t of tuslar.slice(0, 5)) await cdp.send('Input.dispatchKeyEvent', t);
    ac();
    await until(() => page.evaluate(() => document.documentElement.dataset.okuyucu === 'acik'), 15_000, 'okuyucu dinleyicisi kurulmadı');
    for (const t of tuslar.slice(5)) await cdp.send('Input.dispatchKeyEvent', t);
    await page.getByText('Barkod tam okunmadı. Yeniden okutun', { exact: true }).waitFor({ timeout: 5000 });
    await page.waitForTimeout(400);
    if (aranan.length) failures.push(`${where}: kesik kod arandı (${aranan.join(', ')})`);
    await okut(page, KOD);
    await until(async () => aranan.length > 0, 5000, 'sonraki okutma aranmadı');
    if (aranan.join() !== KOD) failures.push(`${where}: sonraki okutma bütün aranmadı (${aranan.join(', ')})`);
  } catch (e) {
    failures.push(`${where}: ${String(e?.message ?? e).split('\n')[0]}`);
    await page.screenshot({ path: join(ROOT, 'e2e/out/perakende-acilis-okutma-hata.png') }).catch(() => undefined);
  } finally {
    await context.close();
  }
}

/**
 * PIN istenirken okutulan barkod PIN denemesi sayılmaz. Giriş ekranında (en dar telefon ve bilgisayar) altı okutma Enter'lı,
 * biri Enter'sız: `POST /api/auth/login` hiç gitmez (eskiden ilk altı hane PIN olarak gidiyor, beşincide giriş kilitleniyordu),
 * PIN kutusu boş, uyarı görünür. Ardından 40 ms aralıklı PIN ve Enter girer; Kilitle'den sonra da aynı. Yetkili onayı:
 * kapanmış satışı kasiyer yeniden açmak ister (satış ekranının kendi dinleyicisi kapalı satışta yoktur); okutulan barkod
 * onay isteği atmaz, klavyeden yazılan PIN kutuya düşer. Vazgeçilir: satış kapalı kalır.
 * Düzenlenebilir satışın üstündeki onay (KS18; satış ekranı da dinler, onayın dinleyicisi sonra ama öncelikle kurulur):
 * 40 ms aralıklı 13 haneli kod PIN kutusuna düşmez, onay isteği atmaz, uyarı çıkar (eskiden ilk altı hanesi PIN diye
 * gidiyordu); 5 ms aralıklı PIN ve Enter onaya gider (eskiden okutma sayılıp kayboluyordu). Kayda geçen azaltma nedeni
 * şubenin dilinde ("Quantity reduced"; kasiyerin ekranı Türkçe)
 */
async function kilitliOkutma(browser, server, a, { kapanan, yastik }, failures, denetle) {
  const BARKOD = '6001234500012';
  const UYARI = 'Önce giriş yapın, sonra ürünü yeniden okutun';
  for (const viewport of ['kucuk-telefon', 'bilgisayar']) {
    const { context, page, problems } = await openContext(browser, viewport, null);
    const where = `perakende · ${viewport} · kilitliyken okutma`;
    const girisler = [];
    page.on('request', (r) => {
      if (r.method() === 'POST' && new URL(r.url()).pathname === '/api/auth/login') girisler.push(r.postDataJSON()?.pin?.length ?? 0);
    });
    const dinliyor = () => until(() => page.evaluate(() => document.documentElement.dataset.okuyucu === 'acik'), 8000, 'giriş ekranında okuyucu dinleyicisi kurulmadı');
    const hane = () => page.locator('[role="status"][aria-label$="hane girildi"]').getAttribute('aria-label');
    let adim = 'giriş ekranı';
    try {
      await page.goto(`${server.base}/giris`, { waitUntil: 'domcontentloaded' });
      await settle(page);
      await dinliyor();
      // Benzetimin ilk tuşu sayfanın ilk etkileşimini beklemesin (satisAkisi'ndeki gibi)
      await page.getByRole('heading', { level: 1 }).click();
      await page.waitForTimeout(300);

      adim = 'okutma ve Enter';
      for (let i = 0; i < 6; i++) await okut(page, BARKOD);
      await page.getByText(UYARI, { exact: true }).waitFor({ timeout: 5000 });
      await page.waitForTimeout(400);
      if (girisler.length) failures.push(`${where}: okutulan barkod ${girisler.length} giriş isteği attı`);
      if ((await hane()) !== '0 hane girildi') failures.push(`${where}: okutulan barkod PIN kutusuna düştü (${await hane()})`);
      await denetle(page, problems, { viewport, role: 'giris', ad: '/giris › kilitliyken okutma', sinif: 'temiz', slug: 'giris-okutma' });
      problems.length = 0;

      adim = "Enter'sız okuyucu, yarım yazılmış PIN'in üstüne";
      await page.keyboard.type('24', { delay: 120 });
      await until(async () => (await hane()) === '2 hane girildi', 3000, `elle yazılan haneler görünmedi (${await hane()})`);
      if (await page.getByText(UYARI, { exact: true }).count()) failures.push(`${where}: uyarı PIN yazılırken kalkmadı`);
      await okut(page, BARKOD, { enter: false });
      await page.getByText(UYARI, { exact: true }).waitFor({ timeout: 5000 });
      await page.waitForTimeout(400);
      if (girisler.length || (await hane()) !== '0 hane girildi') failures.push(`${where}: Enter'sız okutma PIN sayıldı (${girisler.length} istek, ${await hane()})`);

      adim = 'elle hızlı PIN';
      await page.keyboard.type(PINS.kasa, { delay: 40 });
      await page.keyboard.press('Enter');
      await page.waitForURL((u) => u.pathname !== '/giris', { timeout: 8000 });
      if (girisler.join() !== '4') failures.push(`${where}: elle yazılan PIN'in giriş istekleri ${girisler.join() || 'yok'} (4 haneli bir istek beklenirdi)`);
      // Kasiyerin ana ekranı yeni satış açar: istek yoldayken kilitlenirse oturumsuz kalıp 401 alırdı
      await page.waitForURL((u) => u.pathname.startsWith('/adisyon/'), { timeout: 8000 });
      await settle(page);

      if (viewport === 'bilgisayar') {
        adim = 'Kilitle, sonra okutma';
        await page.locator('nav.lp-rail').getByRole('button', { name: 'Kilitle' }).click({ timeout: 5000 });
        await page.waitForURL((u) => u.pathname === '/giris', { timeout: 8000 });
        await page.getByRole('heading', { level: 1, name: 'Hoş geldiniz' }).waitFor({ timeout: 8000 });
        await settle(page);
        await dinliyor();
        await okut(page, BARKOD);
        await page.getByText(UYARI, { exact: true }).waitFor({ timeout: 5000 });
        await page.waitForTimeout(400);
        if (girisler.length !== 1) failures.push(`${where}: kilitlenen ekranda okutulan barkod giriş isteği attı`);
      }
      for (const p of problems) failures.push(`${where}: ${p}`);
    } catch (e) {
      failures.push(`${where} · ${adim}: ${String(e?.message ?? e).split('\n')[0]}`);
      await page.screenshot({ path: join(ROOT, `e2e/out/perakende-kilitli-okutma-${viewport}-hata.png`) }).catch(() => undefined);
    } finally {
      await context.close();
    }
  }

  const { context, page } = await openContext(browser, 'bilgisayar', a.tokens.kasa);
  const where = 'perakende · bilgisayar · onay penceresinde okutma';
  let adim = 'kapanmış satış';
  const istekler = [];
  page.on('request', (r) => {
    if (r.method() === 'POST' && r.url().endsWith('/reopen')) istekler.push(r.postDataJSON()?.approverPin ?? null);
  });
  try {
    await page.goto(`${server.base}/adisyon/${kapanan.id}`, { waitUntil: 'domcontentloaded' });
    await settle(page);
    await page.getByRole('button', { name: 'İşlemler', exact: true }).first().click({ timeout: 8000 });
    await page.getByRole('dialog', { name: 'İşlemler' }).getByRole('button', { name: /^Yeniden aç/ }).click({ timeout: 5000 });
    adim = 'yeniden açma isteği';
    await page.getByRole('button', { name: 'Satış yanlış kapandı', exact: true }).click({ timeout: 5000 });
    if (await page.evaluate(() => document.documentElement.dataset.okuyucu)) failures.push(`${where}: kapanmış satışta satış ekranı dinliyor (deneme onayın dinleyicisini sınamıyor)`);
    await page.getByRole('dialog').getByRole('button', { name: 'Yeniden aç', exact: true }).click({ timeout: 5000 });
    const onay = page.getByRole('dialog', { name: 'Yetkili onayı' });
    await onay.waitFor({ timeout: 8000 });
    adim = 'onayda okutma';
    await until(() => page.evaluate(() => document.documentElement.dataset.okuyucu === 'acik'), 8000, 'onay penceresinde okuyucu dinleyicisi kurulmadı');
    for (let i = 0; i < 3; i++) await okut(page, BARKOD);
    await page.getByText('Okutulan ürün eklenmedi: önce açık pencereyi kapatın').first().waitFor({ timeout: 5000 });
    await page.waitForTimeout(400);
    const hane = onay.locator('[role="status"][aria-label$="hane girildi"]');
    if (istekler.length !== 1 || istekler[0] !== null) failures.push(`${where}: okutulan barkod yetkili PIN'i olarak gitti (${istekler.length - 1} istek)`);
    if ((await hane.getAttribute('aria-label')) !== '0 hane girildi') failures.push(`${where}: okutulan barkod PIN kutusuna düştü (${await hane.getAttribute('aria-label')})`);
    adim = 'onayda elle hızlı PIN';
    await page.keyboard.type(PINS.mudur, { delay: 40 });
    await until(async () => (await hane.getAttribute('aria-label')) === '4 hane girildi', 3000, `40 ms aralıklı PIN'in haneleri kayboldu (${await hane.getAttribute('aria-label')})`);
    await onay.getByRole('button', { name: 'Vazgeç', exact: true }).click();
    await onay.waitFor({ state: 'detached', timeout: 5000 });
    await until(() => page.evaluate(() => document.documentElement.dataset.okuyucu === undefined), 3000, 'onay kapanınca dinleyici kaldı');
    if ((await a.call('kasa', 'GET', `/orders/${kapanan.id}`)).status !== 'kapali') failures.push(`${where}: vazgeçilen onay satışı açtı`);
  } catch (e) {
    failures.push(`${where} · ${adim}: ${String(e?.message ?? e).split('\n')[0]}`);
    await page.screenshot({ path: join(ROOT, 'e2e/out/perakende-onayda-okutma-hata.png') }).catch(() => undefined);
  } finally {
    await context.close();
  }

  await onaySatisUstunde(browser, server, a, yastik, failures);
}

async function onaySatisUstunde(browser, server, a, yastik, failures) {
  const { context, page, problems } = await openContext(browser, 'bilgisayar', a.tokens.kasa);
  const where = 'perakende · bilgisayar · satışın üstündeki onayda okutma';
  const BARKOD = '6001234500012';
  let adim = 'satış';
  let satis = null;
  const istekler = [];
  page.on('request', (r) => {
    if (r.method() === 'POST' && r.url().endsWith('/void')) istekler.push(r.postDataJSON()?.approverPin ?? null);
  });
  try {
    satis = await a.call('kasa', 'POST', '/orders', { type: 'tezgah' });
    await a.call('kasa', 'POST', `/orders/${satis.id}/items`, { items: [{ productId: yastik.id, qty: 3 }] });
    // Yanlış okutma penceresi (2 dakika) geçmiş satır: azaltma yetkili onayı ister
    const sqlite = new Database(join(server.dataDir, 'lafpos.db'));
    try {
      sqlite.prepare('UPDATE order_items SET sent_at = sent_at - 130000 WHERE order_id = ?').run(satis.id);
    } finally {
      sqlite.close();
    }
    await page.goto(`${server.base}/adisyon/${satis.id}`, { waitUntil: 'domcontentloaded' });
    await settle(page);
    await until(() => page.evaluate(() => document.documentElement.dataset.okuyucu === 'acik'), 8000, 'satış ekranında okuyucu dinleyicisi kurulmadı');
    adim = 'azaltma onayı';
    await page.getByRole('button', { name: 'Azalt: Cotton Pillow' }).click({ timeout: 5000 });
    const onay = page.getByRole('dialog', { name: 'Yetkili onayı' });
    await onay.waitFor({ timeout: 8000 });
    const hane = onay.locator('[role="status"][aria-label$="hane girildi"]');
    // Onayın dinleyicisi tembel parçada (PinKorumasi): inip kurulsun
    await page.waitForTimeout(400);

    adim = '40 ms aralıklı okuyucu';
    await okut(page, BARKOD, { aralik: 40 });
    await page.getByText('Okutulan ürün eklenmedi: önce açık pencereyi kapatın').first().waitFor({ timeout: 5000 });
    await page.waitForTimeout(400);
    if (istekler.length !== 1 || istekler[0] !== null) failures.push(`${where}: 40 ms aralıklı okutma yetkili PIN'i olarak gitti (${istekler.slice(1).join(', ')})`);
    if ((await hane.getAttribute('aria-label')) !== '0 hane girildi') failures.push(`${where}: 40 ms aralıklı okutma PIN kutusuna düştü (${await hane.getAttribute('aria-label')})`);
    if (!(await onay.isVisible())) failures.push(`${where}: okutmadan sonra onay penceresi kapandı`);

    adim = '5 ms aralıklı PIN ve Enter';
    await okut(page, PINS.mudur);
    await onay.waitFor({ state: 'detached', timeout: 8000 });
    await until(async () => (await page.locator(`[data-satir]`).filter({ hasText: 'Cotton Pillow' }).first().getAttribute('data-adet')) === '2', 8000, 'onaylanan azaltma satıra yansımadı');
    if (istekler.length !== 2 || istekler[1] !== PINS.mudur) failures.push(`${where}: hızlı yazılan PIN onaya gitmedi (istekler: ${istekler.map((x) => x ?? 'pinsiz').join(', ')})`);

    adim = 'kayıttaki neden';
    const o = await a.call('kasa', 'GET', `/orders/${satis.id}`);
    const nedenler = o.items.filter((i) => i.voided).map((i) => i.voidReason);
    if (nedenler.join() !== 'Quantity reduced') failures.push(`${where}: azaltmanın kayıttaki nedeni şubenin dilinde değil (${nedenler.join(', ') || 'kayıt yok'})`);
    // Onay isteyen ilk deneme 403 döner (yetkili onayının yolu)
    const onayIstegi = (x) => (x.startsWith(`istek 403: POST /api/orders/${satis.id}/items/`) && x.endsWith('/void')) || x === 'konsol: Failed to load resource: the server responded with a status of 403 (Forbidden)';
    for (const p of problems.filter((x) => !onayIstegi(x))) failures.push(`${where}: ${p}`);
  } catch (e) {
    failures.push(`${where} · ${adim}: ${String(e?.message ?? e).split('\n')[0]}`);
    await page.screenshot({ path: join(ROOT, 'e2e/out/perakende-satis-ustunde-onay-hata.png') }).catch(() => undefined);
  } finally {
    await context.close();
    if (satis) await a.call('patron', 'POST', `/orders/${satis.id}/cancel`, { reason: 'Tarama' }).catch(() => undefined);
  }
}

/** Satışı Siparişler'deki kartından açar: geçmişte satıştan önce Siparişler durur */
async function siparislerdenAc(page, server, satis) {
  await page.goto(`${server.base}/siparisler`, { waitUntil: 'domcontentloaded' });
  await settle(page);
  await page.locator('[data-order-card]').filter({ has: page.getByText(`No ${satis.no}`, { exact: true }) }).getByRole('button').first().click({ timeout: 8000 });
  await page.waitForURL((u) => u.pathname === `/adisyon/${satis.id}`, { timeout: 8000 });
}

/** Satış ekranında İşlemler › İade; İade ekranının arama kutusu gelene dek bekler */
async function menudenIade(page) {
  await page.getByRole('button', { name: 'İşlemler', exact: true }).first().click({ timeout: 8000 });
  await page.getByRole('dialog', { name: 'İşlemler' }).getByRole('button', { name: /^İade/ }).click({ timeout: 5000 });
  await page.waitForURL((u) => u.pathname === '/iade', { timeout: 8000 });
  await page.getByRole('textbox', { name: 'Fiş no ya da işlem kodu' }).waitFor({ timeout: 8000 });
  await settle(page);
}

/** İade ekranındaki tek "Satışa dön" `adres`teki satışa döner; `cift`: çift dokunuş (ikincisi bir ekran daha geri gitmez) */
async function satisaDonBas(page, adres, { cift = false } = {}) {
  const don = page.getByRole('link', { name: 'Satışa dön', exact: true });
  if ((await don.count()) !== 1) throw new Error(`"Satışa dön" ${await don.count()} kez görünüyor`);
  if (cift) await don.evaluate((el) => [el.click(), el.click()]);
  else await don.click({ timeout: 5000 });
  await page.waitForURL((u) => u.pathname === adres, { timeout: 8000 });
}

/** Fişi numarasıyla bulur, bir paket kâğıdı ve nedeni seçer: "İadeyi yap" hazır */
async function iadeyiHazirla(page, satis) {
  await page.getByRole('textbox', { name: 'Fiş no ya da işlem kodu' }).fill(String(satis.no));
  await page.getByRole('button', { name: 'Ara', exact: true }).click();
  await page.locator('li', { hasText: 'Gift Wrap' }).getByRole('group', { name: 'İade adedi' }).getByRole('button', { name: 'Artır' }).click({ timeout: 8000 });
  await page.getByRole('button', { name: 'Müşteri vazgeçti', exact: true }).click();
}

/** Tarayıcının Geri'si; açılan adres */
async function geriyeBas(page) {
  await page.goBack();
  await page.waitForTimeout(500);
  return new URL(page.url()).pathname;
}

/**
 * Satıştan İade'nin geçmişi (KP-17), bilgisayarda kasiyerle: Siparişler'den açılan satışta iki kez İade'ye gidilip dönülür
 * (biri çift dokunuşla, biri İade ekranı yenilendikten sonra), satış ödenir, "Yeni satış"a geçilir. Geri kapanan satışı
 * değil Siparişler'i açar: kapanan satışta okuyucu dinlemez, orada okutulan ürün uyarısız kaybolurdu
 */
async function satistanIadeGecmis(browser, server, a, yastik, failures) {
  const satis = await a.call('kasa', 'POST', '/orders', { type: 'tezgah' });
  await a.call('kasa', 'POST', `/orders/${satis.id}/items`, { items: [{ productId: yastik.id, qty: 1 }] });
  const adres = `/adisyon/${satis.id}`;
  const { context, page } = await openContext(browser, 'bilgisayar', a.tokens.kasa);
  let adim = "Siparişler'den satış";
  try {
    await siparislerdenAc(page, server, satis);
    await settle(page);
    adim = 'çift dokunuşla dönüş';
    await menudenIade(page);
    await satisaDonBas(page, adres, { cift: true });
    await page.waitForTimeout(500);
    if (new URL(page.url()).pathname !== adres) throw new Error(`çift dokunuş ${new URL(page.url()).pathname} açtı`);
    adim = 'yenilenmiş İade ekranından dönüş';
    await menudenIade(page);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await settle(page);
    await satisaDonBas(page, adres);
    adim = 'ödeme';
    await page.getByRole('button', { name: 'Ödeme al', exact: true }).first().click({ timeout: 8000 });
    const od = page.getByRole('dialog', { name: /^Ödeme · / });
    await od.getByRole('button', { name: /M-Pesa/ }).first().click({ timeout: 5000 });
    const kod = od.getByRole('textbox', { name: 'M-Pesa kodu' });
    await until(() => kod.evaluate((el) => el === document.activeElement), 3000, 'odak M-Pesa kodu alanına gelmedi');
    await okut(page, 'SLK4H7Q2XW');
    const sonuc = page.getByRole('dialog', { name: 'Satış kapandı' });
    await sonuc.waitFor({ timeout: 8000 });
    adim = 'yeni satış';
    await sonuc.getByRole('button', { name: 'Yeni satış', exact: true }).click({ timeout: 5000 });
    await page.waitForURL((u) => u.pathname !== adres && u.pathname.startsWith('/adisyon/'), { timeout: 8000 });
    const yeni = new URL(page.url()).pathname.split('/').pop();
    await settle(page);
    adim = "yeni satıştan sonra Geri";
    const geri = await geriyeBas(page);
    if (geri !== '/siparisler') failures.push(`perakende · satıştan iade: ödeme ve yeni satıştan sonra Geri ${geri === adres ? 'kapanan satışı' : geri} açtı (/siparisler beklenirdi)`);
    await a.call('patron', 'POST', `/orders/${yeni}/cancel`, { reason: 'Tarama' });
  } catch (e) {
    failures.push(`perakende · satıştan iade geçmişi · ${adim}: ${String(e?.message ?? e).split('\n')[0]}`);
    await page.screenshot({ path: join(ROOT, 'e2e/out/perakende-satistan-iade-gecmis-hata.png') }).catch(() => undefined);
  } finally {
    await context.close();
  }
}

/**
 * Yoldaki iade isteği (KP-17): onayı kendinde olan müdür "İadeyi yap"a basıp yanıt gelmeden satışa döner. Yapılmayan iade
 * (409) nedeniyle, sonucu bilinmeyen (bağlantı koptu) ayrı metinle bildirilir; ekrandaki uyarı kapanan ekranla kaybolurdu.
 * Yanıtlar tarayıcıda verilir: sunucuya iade yazılmaz
 */
async function satistanIadeYolda(browser, server, a, { acik, satis }, failures) {
  const adres = `/adisyon/${acik.id}`;
  for (const [ad, yanit, beklenen] of [
    ['red', (route) => route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ error: 'Fiş değişti (başka bir iade yazılmış olabilir): dökümü yenileyip yeniden deneyin', code: 'iade_degisti' }) }), 'İade yapılmadı. Fiş değişti (başka bir iade yazılmış olabilir): dökümü yenileyip yeniden deneyin'],
    ['kopma', (route) => route.abort('connectionreset'), 'İadenin sonucu alınamadı. İade ekranında “Bugünün iadeleri”ne bakın'],
  ]) {
    const { context, page } = await openContext(browser, 'bilgisayar', a.tokens.mudur);
    try {
      let birak = () => undefined;
      const bekle = new Promise((r) => (birak = r));
      let istek = 0;
      await page.route('**/api/iade', async (route) => {
        istek++;
        await bekle;
        await yanit(route);
      });
      await page.goto(server.base + adres, { waitUntil: 'domcontentloaded' });
      await settle(page);
      await menudenIade(page);
      await iadeyiHazirla(page, satis);
      await page.getByRole('button', { name: 'İadeyi yap', exact: true }).click();
      await until(async () => istek === 1, 5000, 'iade isteği gitmedi');
      await satisaDonBas(page, adres);
      await settle(page);
      birak();
      await page.getByText(beklenen, { exact: true }).waitFor({ timeout: 5000 });
    } catch (e) {
      failures.push(`perakende · satıştan iade, yoldaki istek (${ad}): ${String(e?.message ?? e).split('\n')[0]}`);
      await page.screenshot({ path: join(ROOT, `e2e/out/perakende-satistan-iade-yolda-${ad}.png`) }).catch(() => undefined);
    } finally {
      await context.close();
    }
  }
}

/** Fiş kodunun gövdesine (ilk 20 hane) ISO 7064 MOD 97-10 sağlaması (shared/fis-kodu.ts `fisKoduSaglama`) */
const fisKoduTamamla = (govde) => govde + String(98n - ((BigInt(govde) * 100n) % 97n)).padStart(2, '0');

/**
 * Mağazanın bir günü uçtan uca (KS30, KP-25b; akış koşusunda da, akışların sonuncusu): seçimsiz cihazda (şubenin dili
 * İngilizce) patron Kasa'dan günü önerilen açılış nakdiyle açar, satış ekranında yastığı okutup nakitle satar, gün sonunu
 * üç adımda alır (sayılan beklenene eşit, sabahki kadar devreder, kalanı Bank'a teslim eder) ve günü kapatır; sonuç
 * ekranından Z fişi ve teslim fişi basılır: ikisi de şubenin dilinde (`lang="en"`, Türkçe yok). Gün geçmişe alınır,
 * ertesi gün devirle açılır; dünkü satış İade ekranında fiş koduyla bulunur, bir adet nakitle iade edilir; beklenen nakit
 * iade tutarı kadar düşer. Hazırlık: açık gün API'yle kapanır, kapanmış günler sırayla dün ve öncesine alınır (bugün
 * kapanmış gün yeni günü tutar)
 */
async function magazaninGunu(browser, server, a, { yastik: kayit }, failures) {
  let adim = 'hazırlık';
  const where = 'perakende · mağazanın bir günü';
  const TURKCE = /[çğıöşüÇĞİÖŞÜ]|(?<![\p{L}\d])(?:kasa|teslim|toplam|nakit|devir|sayılan|beklenen|fark|banka|gün|satış|iade)(?![\p{L}\d])/iu;
  /** Kapanmış günler z sırasıyla dün, evvelsi gün…: önceki akışların geçmişe aldığı günler de sırayı korur */
  const gecmiseAl = (bugun) => {
    const sqlite = new Database(join(server.dataDir, 'lafpos.db'));
    try {
      const gunler = sqlite.prepare('SELECT id FROM business_days WHERE closed_at IS NOT NULL ORDER BY z_no DESC').all();
      const yaz = sqlite.prepare('UPDATE business_days SET date = ? WHERE id = ?');
      gunler.forEach((g, i) => {
        const d = new Date(`${bugun}T12:00:00Z`);
        d.setUTCDate(d.getUTCDate() - i - 1);
        yaz.run(d.toISOString().slice(0, 10), g.id);
      });
    } finally {
      sqlite.close();
    }
  };
  const YAZICI_YOK = [/^istek 409: POST \/api\/kasa\/fis$/, /^konsol: Failed to load resource.*409/];
  const git = async (page, yol) => {
    await page.goto(`${server.base}${yol}`, { waitUntil: 'domcontentloaded' });
    await settle(page);
  };
  try {
    // Ürünün kaydı (ad, fiyat, barkod) Yönetim › Ürünler'in listesinden
    const yastik = (await a.call('patron', 'GET', '/admin/menu')).products.find((p) => p.id === kayit.id);
    if (!yastik?.barcode) throw new Error('yastık ürün listesinde barkoduyla yok');
    for (const o of (await a.call('patron', 'GET', '/cash/open-orders')).orders) await a.call('patron', 'POST', `/orders/${o.id}/cancel`, { reason: 'Tarama' });
    const acik = await a.call('mudur', 'GET', '/cash/day');
    if (!acik.day) throw new Error('hazırlıkta açık gün yok');
    const bugun = acik.day.date;
    await a.call('mudur', 'POST', '/cash/day/close', { countedCash: acik.summary.expectedCash });
    gecmiseAl(bugun);

    const { context, page, problems } = await openContext(browser, 'bilgisayar', a.tokens.patron, {});
    const fotoIstekleri = [];
    page.on('request', (r) => {
      if (/\/api\/sync\/lafmaliyet\/gun\/[^/]+\/fotograf$/.test(r.url())) fotoIstekleri.push(new URL(r.url()).pathname);
    });
    let gun;
    let satis;
    try {
      adim = 'günü aç';
      await git(page, '/kasa');
      if ((await page.evaluate(() => document.documentElement.lang)) !== 'en') failures.push(`${where}: sayfanın dili İngilizce değil`);
      await page.getByRole('heading', { name: 'Open the day', exact: true }).first().waitFor({ timeout: 8000 });
      // Dünün devri biliniyorsa ("Expected opening") tutar öneriden yazılır; bilinmiyorsa (deneme günü devretmez) sayılan
      // tutar tuş takımından
      const oneri = (await a.call('patron', 'GET', '/cash/day')).opening?.suggested ?? null;
      if (oneri != null) await page.getByRole('button', { name: 'Use this amount', exact: true }).click({ timeout: 5000 });
      else await page.keyboard.type('5000');
      const acilis = oneri ?? 500_000;
      const acilisKutusu = page.locator('output[aria-label="Opening cash"]');
      if ((await acilisKutusu.textContent()).replace(/^\D+/, '') !== (acilis / 100).toLocaleString('en-KE')) failures.push(`${where}: açılış tutarı ${JSON.stringify(await acilisKutusu.textContent())} (beklenen ${acilis / 100})`);
      await page.getByRole('button', { name: 'Open the day', exact: true }).click({ timeout: 5000 });
      gun = await until(async () => (await a.call('mudur', 'GET', '/cash/day')).day ?? null, 8000, 'gün açılmadı');
      if (gun.date !== bugun || gun.openingCash !== acilis) failures.push(`${where}: açılan gün ${gun.date}, açılış ${gun.openingCash} (beklenen ${bugun}, ${acilis})`);

      adim = 'okut ve sat';
      await git(page, '/satis');
      await page.getByRole('button', { name: 'Take payment', exact: true }).first().waitFor({ timeout: 8000 });
      await okut(page, yastik.barcode);
      await page.getByText(yastik.name, { exact: true }).first().waitFor({ timeout: 8000 });
      await page.getByRole('button', { name: 'Take payment', exact: true }).first().click();
      const odeme = page.getByRole('dialog', { name: /^Payment · / });
      await odeme.getByRole('button', { name: 'Cash', exact: true }).click({ timeout: 8000 });
      await odeme.getByRole('button', { name: 'Exact', exact: true }).click();
      await odeme.getByRole('button', { name: /^Take KES [\d,]+ · Cash$/ }).click();
      await page.getByRole('dialog').getByText('Sale closed', { exact: true }).waitFor({ timeout: 8000 });
      const son = (await a.call('patron', 'GET', '/history/orders?limit=1')).rows[0];
      satis = await a.call('patron', 'GET', `/orders/${son?.id}`);
      if (satis?.status !== 'kapali' || satis.dayId !== gun.id || satis.total !== yastik.price) throw new Error(`satış kapanmadı: ${JSON.stringify(satis).slice(0, 160)}`);

      adim = 'gün sonu';
      const x = await a.call('mudur', 'GET', '/cash/day');
      const beklenen = x.summary.expectedCash;
      if (beklenen !== gun.openingCash + yastik.price) failures.push(`${where}: gün sonunda beklenen nakit ${beklenen} (açılış ${gun.openingCash} + satış ${yastik.price})`);
      await git(page, '/kasa');
      await page.getByRole('button', { name: 'End of day (Z)' }).filter({ visible: true }).first().click({ timeout: 8000 });
      const pencere = page.getByRole('dialog').last();
      await pencere.getByRole('heading', { name: 'Count the till', exact: true }).waitFor({ timeout: 8000 });
      await page.keyboard.type(String(beklenen / 100));
      const kutu = pencere.locator('output[aria-label="Cash in the drawer"]');
      const sayilan = (await kutu.textContent()).replace(/^\D+/, '');
      if (sayilan !== (beklenen / 100).toLocaleString('en-KE')) failures.push(`${where}: sayılan ${JSON.stringify(sayilan)} (beklenen ${beklenen / 100})`);
      await pencere.getByRole('button', { name: 'Continue', exact: true }).click({ timeout: 5000 });
      await pencere.getByRole('heading', { name: 'Carry-over cash', exact: true }).waitFor({ timeout: 5000 });
      await pencere.getByRole('button', { name: /^Same as this morning/ }).click({ timeout: 5000 });
      await pencere.getByRole('button', { name: 'Continue', exact: true }).click({ timeout: 5000 });
      await pencere.getByRole('button', { name: 'Bank', exact: true }).click({ timeout: 5000 });
      await pencere.getByRole('button', { name: 'Continue', exact: true }).click({ timeout: 5000 });
      await pencere.getByRole('heading', { name: /^Close the day · Z \d+$/ }).waitFor({ timeout: 5000 });
      await pencere.getByText('To: Bank', { exact: true }).waitFor({ timeout: 5000 });
      await pencere.getByRole('button', { name: 'Close day', exact: true }).click({ timeout: 5000 });
      await page.getByText(new RegExp(`^Day closed · Z ${gun.zNo} · `)).first().waitFor({ timeout: 10_000 });

      adim = 'WhatsApp metni';
      // Fotoğraf kartı yok (yazarkasası olmayan şube); metin gerçek günden, İngilizce ve ödeme türünün adıyla (M-K2)
      if (fotoIstekleri.length) failures.push(`${where}: yazarkasa fişinin fotoğrafı soruldu (${fotoIstekleri[0]})`);
      const wa = (await a.call('patron', 'GET', `/cash/days/${gun.id}/whatsapp`)).text;
      const kisiler = (await a.call('patron', 'GET', '/bootstrap')).users.map((u) => u.name).sort((p, q) => q.length - p.length);
      const waTemiz = kisiler.reduce((t, ad) => t.split(ad).join(' '), wa);
      if (TURKCE.test(waTemiz) || /Diğer|Kredi/.test(waTemiz)) failures.push(`${where}: WhatsApp metninde Türkçe kaldı (${TURKCE.exec(waTemiz)?.[0]}): ${waTemiz.replace(/\s+/g, ' ').slice(0, 300)}`);
      for (const r of [/End-of-day cash report KR-\d{8}/, new RegExp(`Z no\\. ${gun.zNo} · Receipts: 1`), /• Cash: KES\s[\d,]+/, /Handover \(Bank\)/, /Cash matches/]) if (!r.test(wa)) failures.push(`${where}: WhatsApp metninde ${r} yok: ${wa.replace(/\s+/g, ' ').slice(0, 300)}`);
      writeFileSync(join(ROOT, 'e2e/out/perakende-magazanin-gunu-whatsapp.txt'), wa);
      const ayrinti = page.getByRole('dialog').last().locator('details');
      await ayrinti.locator('summary').first().click({ timeout: 5000 });
      await page.context().grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => undefined);
      await ayrinti.getByRole('button', { name: 'Copy for WhatsApp', exact: true }).click({ timeout: 5000 });
      await ayrinti.getByRole('button', { name: 'Copied', exact: true }).waitFor({ timeout: 5000 });

      adim = 'Z ve teslim fişi';
      // Basılanlar (doğrudan basmanın ekran dışı kopyası ve tarayıcının yazdırma alanı) sayfaya eklendikleri anda okunur;
      // çizilen kopyanın metni satırlarıyla (`innerText`), yazdırma alanınınki ekranda çizilmediği için bitişik
      await page.evaluate(() => {
        window.__fisler = [];
        new MutationObserver((kayitlar) => {
          for (const el of kayitlar.flatMap((k) => [...k.addedNodes])) {
            if (el instanceof HTMLElement && el.matches('.rc-raster, .print-area')) window.__fisler.push({ kap: el.classList[0], lang: el.lang, metin: el.innerText || el.textContent });
          }
        }).observe(document.body, { childList: true, subtree: true });
      });
      // Kişi adları veridir (tarama kasasının hesapları Türkçe adlı): fişin metninden ayıklanır
      const adlar = (await a.call('patron', 'GET', '/bootstrap')).users.map((u) => u.name).sort((x, y) => y.length - x.length);
      const temizle = (m) => adlar.reduce((t, ad) => t.split(ad).join(' '), m);
      // Banka teslimin alıcısı kayıtta Türkçe "Banka"dır (shared/teslim.ts BANK_RECIPIENT); ekran da iki fiş de dilin
      // karşılığını yazar (shared/teslim.ts `recipientShown`): Z fişinin "To: …" satırı ve teslim fişinin "To" satırı "Bank"
      const BANKA = /Banka/u;
      const BANK = /To: Bank(?!\p{L})/u;
      const tumFisler = [];
      for (const [dugme, ad, olmali] of [
        ['Print Z slip', 'Z fişi', new RegExp(`END OF DAY · Z ${gun.zNo}`)],
        ['Print cash drop slip', 'teslim fişi', new RegExp(`CASH HANDOVER · Z ${gun.zNo}`)],
      ]) {
        const n = await page.evaluate(() => window.__fisler.length);
        await page.getByRole('button', { name: dugme, exact: true }).click({ timeout: 5000 });
        await until(() => page.evaluate((k) => window.__fisler.length > k, n), 8000, `${ad} basılmadı`);
        await page.waitForTimeout(500);
        const fisler = (await page.evaluate(() => window.__fisler)).slice(n);
        tumFisler.push(...fisler.map((f) => ({ ad, ...f })));
        for (const f of fisler.map((x) => ({ ...x, metin: temizle(x.metin) }))) {
          if (BANKA.test(f.metin) || !BANK.test(f.metin)) failures.push(`${where}: ${ad} banka teslimin alıcısını "To: Bank" basmıyor (${f.kap}; Türkçe "Banka": ${BANKA.test(f.metin) ? 'var' : 'yok'}): ${f.metin.replace(/\s+/g, ' ').slice(0, 240)}`);
          if (f.lang !== 'en' || TURKCE.test(f.metin) || !olmali.test(f.metin)) failures.push(`${where}: ${ad} şubenin dilinde değil (${f.kap}, lang=${f.lang}; Türkçe: ${TURKCE.exec(f.metin)?.[0] ?? 'yok'}): ${f.metin.replace(/\s+/g, ' ').slice(0, 240)}`);
        }
      }
      writeFileSync(join(ROOT, 'e2e/out/perakende-magazanin-gunu-fisler.json'), JSON.stringify(tumFisler, null, 1));
    } catch (e) {
      await page.screenshot({ path: join(ROOT, 'e2e/out/perakende-magazanin-gunu-hata.png') }).catch(() => undefined);
      throw e;
    } finally {
      // Yazıcı yok: doğrudan basma 409 alır, fiş tarayıcının yazdırma alanına düşer (beklenen)
      for (const p of problems.filter((x) => !YAZICI_YOK.some((k) => k.test(x)))) failures.push(`${where} › ${adim}: ${p}`);
      await context.close();
    }

    adim = 'ertesi gün';
    gecmiseAl(bugun);
    // Ertesi gün dünün devriyle (bilinmiyorsa sabahki kadar) açılır
    const devir = (await a.call('patron', 'GET', '/cash/day')).opening?.suggested ?? gun.openingCash;
    await a.call('kasa', 'POST', '/cash/day/open', { openingCash: devir });

    const ikinci = await openContext(browser, 'bilgisayar', a.tokens.patron, {});
    try {
      adim = 'dünkü satışın iadesi';
      const once = (await a.call('mudur', 'GET', '/cash/day')).summary.expectedCash;
      await git(ikinci.page, '/iade');
      await ikinci.page.getByRole('textbox', { name: 'Receipt no. or transaction code' }).fill(satis.fisKodu, { timeout: 8000 });
      await ikinci.page.getByRole('button', { name: 'Search', exact: true }).click();
      const adet = ikinci.page.locator('li', { hasText: yastik.name }).getByRole('group', { name: 'Quantity to return' });
      await adet.waitFor({ timeout: 8000 });
      await adet.getByRole('button', { name: 'Increase' }).click();
      await ikinci.page.getByRole('button', { name: 'Changed mind', exact: true }).click();
      await ikinci.page.getByRole('button', { name: 'Complete return', exact: true }).click();
      const onay = ikinci.page.getByRole('dialog', { name: 'Manager approval' });
      const tamam = ikinci.page.getByText('Return complete', { exact: true });
      await tamam.or(onay).first().waitFor({ timeout: 8000 });
      if (await onay.isVisible()) {
        for (const d of PINS.mudur) await onay.getByRole('button', { name: d, exact: true }).click();
        await onay.getByRole('button', { name: 'Approve', exact: true }).click();
      }
      await tamam.waitFor({ timeout: 8000 });
      const sonra = (await a.call('mudur', 'GET', '/cash/day')).summary.expectedCash;
      if (sonra !== once - yastik.price) failures.push(`${where}: iadeden sonra beklenen nakit ${sonra} (önce ${once}, iade ${yastik.price})`);
    } catch (e) {
      await ikinci.page.screenshot({ path: join(ROOT, 'e2e/out/perakende-magazanin-gunu-iade-hata.png') }).catch(() => undefined);
      throw e;
    } finally {
      for (const p of ikinci.problems) failures.push(`${where} › ${adim}: ${p}`);
      await ikinci.context.close();
    }
  } catch (e) {
    failures.push(`${where} › ${adim}: ${String(e?.message ?? e).split('\n')[0]}`);
  }
}

/**
 * Satış fişinin iade kodu (KS21; KP-19/4, KP-19/5). Yastık satışı ödenir; kapanmış satış ekranında İşlemler › Fiş yazdır:
 * doğrudan basmanın yazıcıya giden 1 bitlik görüntüsü (`POST /api/kasa/fis`, html-to-image ile 576 noktaya çizilmiş fiş;
 * yanıt tarayıcıda verilir, yazıcı yok) çözülür, kod satışın `fisKodu`'dur; İşlemler › Hediye fişi yazdır'ınki de (KP-36). Gün kapanır, iki gün öncesinin iş günü olur, yeni
 * gün açılır. İade ekranında kutu odakta değilken kod okuyucu gibi okutulur: tek arama, o satışın dökümü açılır. Bozuk kod
 * (bir hane değişik) ve başka şubenin kodu şubenin değil cihazın dilinde net iletiyle döner. Satış ekranında okutulan kod ürün
 * değildir (404): kasiyere "İadeye git" çıkar, İade o kodla aranmış ve dökümü açık gelir, "Satışa dön" satışa bağlı;
 * `iade.yap`'sız kasiyerde bulunamayan ürün uyarısı, "İadeye git" yok
 */
async function iadeKoduAkisi(browser, server, a, { yastik, cash }, failures, denetle) {
  let adim = 'satış';
  const IADE_RET = [/^istek 40[09]: POST \/api\/iade\/ara$/, /^konsol: Failed to load resource.*40[09]/];
  const kimlik = { satis: null, acik: null };
  try {
    const satis = await a.call('kasa', 'POST', '/orders', { type: 'tezgah' });
    kimlik.satis = satis.id;
    const dolu = await a.call('kasa', 'POST', `/orders/${satis.id}/items`, { items: [{ productId: yastik.id, qty: 2 }] });
    await a.call('kasa', 'POST', `/orders/${satis.id}/payments`, { methodId: cash.id, amount: dolu.total });
    const kapanan = await a.call('kasa', 'GET', `/orders/${satis.id}`);
    const kod = kapanan.fisKodu;
    if (!/^\d{22}$/.test(kod ?? '')) throw new Error(`satışın fiş kodu yok ya da biçimsiz: ${kod}`);

    adim = 'fiş: doğrudan basmanın görüntüsü';
    {
      const { context, page } = await openContext(browser, 'bilgisayar', a.tokens.kasa);
      try {
        const gorseller = [];
        await page.route('**/api/kasa/fis', async (route) => {
          gorseller.push(route.request().postDataJSON());
          await route.fulfill({ json: { ok: true } });
        });
        await page.goto(`${server.base}/adisyon/${satis.id}`, { waitUntil: 'domcontentloaded' });
        await settle(page);
        await page.getByRole('button', { name: 'İşlemler', exact: true }).first().click({ timeout: 8000 });
        await page.getByRole('dialog', { name: 'İşlemler' }).getByRole('button', { name: /^Fiş yazdır/ }).click({ timeout: 5000 });
        await until(async () => gorseller.length >= 1, 10_000, 'fiş doğrudan basmaya gitmedi');
        const g = gorseller[0];
        const okunan = fisGorselindenCoz(g);
        // Çubukların boyu 12 mm ≈ 96 nokta: satırların çoğu okunmalı, hiçbiri başka metin okumamalı
        if (okunan.kod !== kod || okunan.farkli.length || okunan.satir < 60) failures.push(`perakende · iade kodu: basılan görüntüden okunan ${JSON.stringify(okunan)} (beklenen ${kod}; ${g.width}×${g.height})`);
        // Sağ güvenlik payı 4 mm = 32 nokta: görüntü yine 576 nokta, sağ şeridi beyaz; gövde payın dibinde biter
        const bayt = Buffer.from(g.data, 'base64');
        const sutun = (x) => Array.from({ length: g.height }, (_, y) => (bayt[y * 72 + (x >> 3)] >> (7 - (x & 7))) & 1).some(Boolean);
        const dolu = Array.from({ length: 576 }, (_, x) => x).filter(sutun);
        if (g.width !== 576 || dolu[0] !== 0 || dolu.at(-1) > 544 || dolu.at(-1) < 541) failures.push(`perakende · iade kodu: basılan görüntü ${g.width} nokta, yazı ${dolu[0]}–${dolu.at(-1)}. noktada (beklenen 0–543)`);
        // Hediye fişi (KP-36): kapanmış satışın İşlemler'inden, aynı yoldan; görüntüsündeki kod satış fişininki
        await page.waitForTimeout(500);
        await page.getByRole('button', { name: 'İşlemler', exact: true }).first().click({ timeout: 8000 });
        await page.getByRole('dialog', { name: 'İşlemler' }).getByRole('button', { name: /^Hediye fişi yazdır/ }).click({ timeout: 5000 });
        await until(async () => gorseller.length >= 2, 10_000, 'hediye fişi doğrudan basmaya gitmedi');
        const hediye = fisGorselindenCoz(gorseller[1]);
        if (hediye.kod !== kod || hediye.farkli.length || hediye.satir < 60) failures.push(`perakende · iade kodu: hediye fişinin görüntüsünden okunan ${JSON.stringify(hediye)} (beklenen ${kod})`);
        writeFileSync(join(ROOT, 'e2e/out/perakende-iade-kodu-fis.json'), JSON.stringify({ kod, okunan, width: g.width, height: g.height }));
      } finally {
        await context.close();
      }
    }

    adim = 'günü kapat, yeni gün';
    for (const o of (await a.call('patron', 'GET', '/cash/open-orders')).orders) await a.call('patron', 'POST', `/orders/${o.id}/cancel`, { reason: 'Tarama' });
    const x = await a.call('mudur', 'GET', '/cash/day');
    await a.call('mudur', 'POST', '/cash/day/close', { countedCash: x.summary.expectedCash });
    const once = new Date(`${x.day.date}T12:00:00Z`);
    once.setUTCDate(once.getUTCDate() - 2);
    const sqlite = new Database(join(server.dataDir, 'lafpos.db'));
    try {
      sqlite.prepare('UPDATE business_days SET date = ? WHERE id = ?').run(once.toISOString().slice(0, 10), x.day.id);
    } finally {
      sqlite.close();
    }
    await a.call('kasa', 'POST', '/cash/day/open', { openingCash: x.summary.expectedCash });

    const dokumAcik = (page) => page.locator('li', { hasText: 'Cotton Pillow' }).getByRole('group', { name: 'İade adedi' }).waitFor({ timeout: 8000 });
    {
      const { context, page, problems } = await openContext(browser, 'bilgisayar', a.tokens.kasa);
      try {
        adim = "İade'de okutma";
        const aramalar = [];
        page.on('request', (r) => {
          if (r.method() === 'POST' && new URL(r.url()).pathname === '/api/iade/ara') aramalar.push(r.postDataJSON().q);
        });
        await page.goto(`${server.base}/iade`, { waitUntil: 'domcontentloaded' });
        const kutu = page.getByRole('textbox', { name: 'Fiş no ya da işlem kodu' });
        await kutu.waitFor({ timeout: 8000 });
        await until(() => page.evaluate(() => document.documentElement.dataset.okuyucu === 'acik'), 8000, 'İade ekranında okuyucu kurulmadı');
        await page.getByRole('heading', { level: 1 }).first().click();
        const dokum = page.waitForResponse((r) => new URL(r.url()).pathname === `/api/iade/siparis/${satis.id}`, { timeout: 8000 });
        await okut(page, kod);
        await dokumAcik(page);
        if ((await dokum).status() !== 200) failures.push('perakende · iade kodu: dökümün isteği başarısız');
        if (aramalar.length !== 1 || aramalar[0] !== kod) failures.push(`perakende · iade kodu: okutmada aramalar ${JSON.stringify(aramalar)}`);

        adim = 'bozuk ve başka şubenin kodu';
        problems.length = 0;
        await page.goto(`${server.base}/iade`, { waitUntil: 'domcontentloaded' });
        await kutu.waitFor({ timeout: 8000 });
        await until(() => page.evaluate(() => document.documentElement.dataset.okuyucu === 'acik'), 8000, 'İade ekranında okuyucu kurulmadı');
        await page.getByRole('heading', { level: 1 }).first().click();
        const bozuk = `${kod.slice(0, 15)}${(Number(kod[15]) + 1) % 10}${kod.slice(16)}`;
        await okut(page, bozuk);
        await page.getByRole('alert').filter({ hasText: 'Fiş kodu okunamadı: yeniden okutun ya da fiş no ile arayın' }).waitFor({ timeout: 8000 });
        if ((await kutu.inputValue()) !== bozuk) failures.push(`perakende · iade kodu: okutulan bozuk kod kutuda değil (${await kutu.inputValue()})`);
        await settle(page);
        await denetle(page, problems.filter((p) => !IADE_RET.some((r) => r.test(p))), { viewport: 'bilgisayar', role: 'kasa', ad: '/iade › bozuk fiş kodu', sinif: 'temiz', slug: 'iade-kodu-bozuk' });
        const sube = String((Number(kod.slice(1, 4)) + 1) % 1000).padStart(3, '0');
        await page.getByRole('heading', { level: 1 }).first().click();
        await okut(page, fisKoduTamamla(`${kod[0]}${sube}${kod.slice(4, 20)}`));
        await page.getByRole('alert').filter({ hasText: 'Bu fiş başka bir şubenin; iadesi o şubede yapılır' }).waitFor({ timeout: 8000 });
      } finally {
        await context.close();
      }
    }

    adim = "satış ekranında okutma: İadeye git";
    const acik = await a.call('kasa', 'POST', '/orders', { type: 'tezgah' });
    kimlik.acik = acik.id;
    const adres = `/adisyon/${acik.id}`;
    const satisaGir = async (page) => {
      await page.goto(server.base + adres, { waitUntil: 'domcontentloaded' });
      await settle(page);
      await until(() => page.evaluate(() => document.documentElement.dataset.okuyucu === 'acik'), 8000, 'satış ekranında okuyucu kurulmadı');
      await page.getByRole('heading', { level: 1 }).first().click();
      await okut(page, kod);
    };
    {
      const { context, page } = await openContext(browser, 'bilgisayar', a.tokens.kasa);
      try {
        await satisaGir(page);
        await page.getByText('Okutulan kod bir satış fişinin iade kodu').first().waitFor({ timeout: 8000 });
        await page.getByRole('button', { name: 'İadeye git', exact: true }).first().click({ timeout: 5000 });
        await page.waitForURL((u) => u.pathname === '/iade', { timeout: 8000 });
        await dokumAcik(page);
        const don = page.getByRole('link', { name: 'Satışa dön', exact: true });
        if ((await don.getAttribute('href')) !== adres) failures.push(`perakende · iade kodu: "Satışa dön" ${await don.getAttribute('href')} (beklenen ${adres})`);
        if ((await page.locator('li[data-satir]').count()) !== 0) failures.push('perakende · iade kodu: İade ekranında satış satırı var');
      } finally {
        await context.close();
      }
    }

    adim = 'yetkisiz kasiyer';
    const pin = '640281';
    await a.call('patron', 'POST', '/admin/users', { name: 'Wambui', role: 'kasiyer', pin, permRevoke: ['iade.yap'] });
    {
      const { context, page } = await openContext(browser, 'bilgisayar', (await a.call('', 'POST', '/auth/login', { pin })).token);
      try {
        await satisaGir(page);
        await page.getByText(`${kod}: bu barkodla ürün yok`).first().waitFor({ timeout: 8000 });
        await page.waitForTimeout(300);
        if (await page.getByRole('button', { name: 'İadeye git', exact: true }).count()) failures.push("perakende · iade kodu: iade.yap'sız kasiyere \"İadeye git\" çıktı");
        if (await page.getByText('Okutulan kod bir satış fişinin iade kodu').count()) failures.push("perakende · iade kodu: iade.yap'sız kasiyere fiş kodu iletisi çıktı");
      } finally {
        await context.close();
      }
    }
    const son = await a.call('kasa', 'GET', `/orders/${acik.id}`);
    if (son.items.length) failures.push(`perakende · iade kodu: okutulan fiş kodu satışa satır ekledi (${son.items.length})`);
  } catch (e) {
    failures.push(`perakende · iade kodu · ${adim}: ${String(e?.message ?? e).split('\n')[0]}`);
  } finally {
    if (kimlik.acik) await a.call('patron', 'POST', `/orders/${kimlik.acik}/cancel`, { reason: 'Tarama' }).catch(() => undefined);
  }
  return kimlik.satis;
}

/** Yetkili onayında müdürün PIN'i klavyeyle */
async function klavyeyleOnayla(page, ad = 'Yetkili onayı') {
  await page.getByRole('dialog', { name: ad }).waitFor({ timeout: 8000 });
  await page.waitForTimeout(200);
  await page.keyboard.type(PINS.mudur, { delay: 150 });
  await page.keyboard.press('Enter');
}

/**
 * Tek akışta değişim (docs/kenya/iade-tasarim.md §9): kasiyerin açık satışında İşlemler › Değişim.
 * - Küçük kasa bilgisayarı (1093 × 614), bugünün fişi, yeni ürün pahalı, fark M-Pesa: getirilen ürün seçilir, ekrandan ayrılınca
 *   hiçbir şey yazılmamıştır ve "Satış" ürünsüz de olsa aynı satışa şeridiyle döner; yeni ürün okutulur, şerit ve büyük tutar
 *   farkı gösterir (üstünü bir şey örtmez), bitirme yalnız klavyeyle; sonuçta okutulan ürün yeni satışa eklenir.
 * - Telefon, bugünün fişi, yeni ürün ucuz: fark nakit geri verilir. İngilizce kasa, önceki günün fişi: metinler İngilizce,
 *   vazgeçince satış olağan satışa döner.
 * - Küçük kasa bilgisayarı, iki kalemli fiş: kalemlerden biri başka kasada iade edilince döküm yenilenir ve seçim düşer; bitirme
 *   penceresinde öbürü de iade edilince ürün yeniden seçilir, okutulan yeni ürünler satışta kalır. Bitirme yazılır ama yanıtı
 *   kaybolur, sonra bağlantı kopup gelir: girilenler kilitli, düğme açık durur, yineleme para üstünü gösterir, değişim
 *   bir kez yazılır. Farkın ödemesi iptal edilince satış ekrandan bütünüyle iptal edilir.
 * Ekranlar taşma, 44 px ve kafe sözü kurallarıyla denetlenir; tutarlar sunucunun kaydından doğrulanır
 */
async function degisimAkisi(browser, server, a, { yastik, hediye, cash, oncekiSatis }, failures, denetle) {
  const ONAY = [/^istek 403: POST \/api\/exchanges$/, /^konsol: Failed to load resource.*403/];
  const temizle = (problems) => problems.filter((p) => !ONAY.some((r) => r.test(p)));
  const acikKalan = new Set();
  const satisAc = async () => {
    const o = await a.call('kasa', 'POST', '/orders', { type: 'tezgah' });
    acikKalan.add(o.id);
    return o;
  };
  const odenmis = async (urun, odeme) => {
    const o = await satisAc();
    const dolu = await a.call('kasa', 'POST', `/orders/${o.id}/items`, { items: [{ productId: urun.id, qty: 1 }] });
    await a.call('kasa', 'POST', `/orders/${o.id}/payments`, { ...odeme, amount: dolu.total });
    acikKalan.delete(o.id);
    return a.call('kasa', 'GET', `/orders/${o.id}`);
  };
  const okuyucuHazir = (page) => until(() => page.evaluate(() => document.documentElement.dataset.okuyucu === 'acik'), 8000, 'okuyucu kurulmadı');
  const degisimeGec = async (page, { islemler = 'İşlemler', degisim = /^Değişim/, alan = 'Fiş no ya da işlem kodu' } = {}) => {
    await page.getByRole('button', { name: islemler, exact: true }).first().click({ timeout: 8000 });
    await page.getByRole('dialog', { name: islemler }).getByRole('button', { name: degisim }).click({ timeout: 5000 });
    await page.waitForURL((u) => u.pathname === '/iade', { timeout: 8000 });
    await page.getByRole('textbox', { name: alan }).waitFor({ timeout: 8000 });
    await okuyucuHazir(page);
    await page.getByRole('heading', { level: 1 }).first().click();
  };
  const serit = (page) => page.locator('[data-degisim-serit]');
  let adim = 'hazırlık';
  let nerede = 'kucuk-pc';
  let acikSayfa = null;
  try {
    const mpesa = (await a.call('kasa', 'GET', '/bootstrap')).paymentMethods.find((m) => m.name === 'M-Pesa');
    // Kataloğun kurulumdaki fiyatları: yastık 1.890, paket kâğıdı 100
    const YASTIK = { barkod: '6001234500012', fiyat: 189_000 };
    const HEDIYE_FIYATI = 10_000;
    const FARK = YASTIK.fiyat - HEDIYE_FIYATI;
    {
      const eski = await odenmis(hediye, { methodId: mpesa.id, reference: 'DGS4H7Q2XA' });
      const yeni = await satisAc();
      const { context, page, problems } = await openContext(browser, 'kucuk-pc', a.tokens.kasa);
      acikSayfa = page;
      try {
        adim = 'getirilen ürün';
        await page.goto(`${server.base}/adisyon/${yeni.id}`, { waitUntil: 'domcontentloaded' });
        await settle(page);
        await degisimeGec(page);
        await denetle(page, temizle(problems), { viewport: 'kucuk-pc', role: 'kasa', ad: '/iade › değişim', sinif: 'temiz', slug: 'degisim-arama' });
        await okut(page, eski.fisKodu);
        await page.locator('li', { hasText: 'Gift Wrap' }).getByRole('group', { name: 'İade adedi' }).getByRole('button', { name: 'Artır' }).click({ timeout: 8000 });
        const okutDugmesi = page.getByRole('button', { name: 'Yeni ürünü okut', exact: true });
        if (await okutDugmesi.isEnabled()) failures.push('perakende · değişim: neden seçilmeden "Yeni ürünü okut" açık');
        await page.getByRole('button', { name: 'Beden, ebat ya da renk uymadı', exact: true }).click();
        await until(() => okutDugmesi.isEnabled(), 8000, '"Yeni ürünü okut" açılmadı');
        await settle(page);
        await denetle(page, temizle(problems), { viewport: 'kucuk-pc', role: 'kasa', ad: '/iade › değişim dökümü', sinif: 'temiz', slug: 'degisim-dokum' });
        await okutDugmesi.click();
        await page.waitForURL((u) => u.pathname === `/adisyon/${yeni.id}`, { timeout: 8000 });
        await serit(page).waitFor({ timeout: 8000 });

        adim = 'yarıda bırak, geri dön';
        await page.goto(`${server.base}/kasa`, { waitUntil: 'domcontentloaded' });
        await settle(page);
        const durur = await a.call('kasa', 'GET', `/orders/${eski.id}`);
        if (durur.total !== eski.total || durur.items.length !== 1 || durur.payments.some((p) => p.refundedAt)) failures.push('perakende · değişim: yarıda bırakılan değişim eski satışı değiştirdi');
        await page.goto(`${server.base}/satis`, { waitUntil: 'domcontentloaded' });
        await page.waitForURL((u) => u.pathname === `/adisyon/${yeni.id}`, { timeout: 8000 });
        await serit(page).waitFor({ timeout: 8000 });

        adim = 'yeni ürünü okut';
        await okuyucuHazir(page);
        await page.getByRole('heading', { level: 1 }).first().click();
        await okut(page, YASTIK.barkod);
        await until(async () => (await page.locator('li[data-satir]').count()) === 1, 8000, 'okutulan ürün satışa girmedi');
        await serit(page).getByText('Ödenecek').waitFor({ timeout: 8000 });
        await settle(page);
        const metin = (await serit(page).innerText()).replaceAll('\u00a0', ' ');
        if (!/−KES 100(?!\d)/.test(metin) || !metin.includes('KES 1,890') || !metin.includes('KES 1,790')) failures.push(`perakende · değişim: şerit ${metin.replace(/\n/g, ' · ')}`);
        // Büyük tutar farktır, ekranın içindedir ve üstünü hiçbir şey örtmez
        const buyuk = await page.locator('.font-headline.text-3xl').last().evaluate((el) => {
          const k = el.getBoundingClientRect();
          const ust = document.elementFromPoint(k.left + k.width / 2, k.top + k.height / 2);
          return { metin: el.textContent.replaceAll('\u00a0', ' '), gorunur: k.top >= 0 && k.bottom <= innerHeight && (ust === el || el.contains(ust)) };
        });
        if (buyuk.metin !== 'KES 1,790' || !buyuk.gorunur) failures.push(`perakende · değişim: büyük tutar ${JSON.stringify(buyuk)}`);
        await denetle(page, temizle(problems), { viewport: 'kucuk-pc', role: 'kasa', ad: 'satış › değişim şeridi', sinif: 'satis', slug: 'degisim-serit' });

        adim = 'klavyeyle bitir';
        problems.length = 0;
        await page.getByRole('button', { name: 'Değişimi bitir', exact: true }).focus();
        await page.keyboard.press('Enter');
        const pencere = page.getByRole('dialog', { name: 'Değişimi bitir' });
        const tur = pencere.getByRole('button', { name: 'M-Pesa', exact: true });
        await tur.waitFor({ timeout: 8000 });
        await tur.focus();
        await page.keyboard.press('Enter');
        const kodAlani = pencere.getByRole('textbox', { name: 'M-Pesa kodu' });
        await until(() => kodAlani.evaluate((el) => el === document.activeElement), 5000, 'odak M-Pesa kodu alanında değil');
        await page.keyboard.type('DGS4H7Q2XB', { delay: 130 });
        await settle(page);
        await denetle(page, temizle(problems), { viewport: 'kucuk-pc', role: 'kasa', ad: 'satış › değişimi bitir', sinif: 'satis', slug: 'degisim-bitir' });
        await page.keyboard.press('Enter');
        await klavyeyleOnayla(page);
        await page.getByText('Değişim tamam', { exact: true }).waitFor({ timeout: 8000 });
        acikKalan.delete(yeni.id);
        await settle(page);
        await denetle(page, temizle(problems), { viewport: 'kucuk-pc', role: 'kasa', ad: 'satış › değişim tamam', sinif: 'satis', slug: 'degisim-tamam' });
        const d = await a.call('kasa', 'GET', `/exchanges/sale/${yeni.id}`);
        if (d.difference !== FARK || d.carried !== HEDIYE_FIYATI || d.payments[0]?.reference !== 'DGS4H7Q2XB' || !d.approverName) failures.push(`perakende · değişim: kayıt ${JSON.stringify([d.difference, d.carried, d.payments, d.approverName])}`);

        adim = 'sonuçta okutma yeni satışa';
        await okut(page, YASTIK.barkod);
        await page.waitForURL((u) => u.pathname.startsWith('/adisyon/') && u.pathname !== `/adisyon/${yeni.id}`, { timeout: 8000 });
        acikKalan.add(ekrandakiSatis(page));
        await until(async () => (await page.locator('li[data-satir]').count()) === 1, 8000, 'sonuçta okutulan ürün yeni satışa girmedi');
        if (await serit(page).count()) failures.push('perakende · değişim: bitmiş değişimin şeridi yeni satışta');

        adim = 'değişim fişi yeniden';
        await siparislerdekiDegisimFisi(page, server, yeni);
      } finally {
        await context.close();
      }
    }
    {
      nerede = 'telefon';
      adim = 'ucuz ürün, nakit geri';
      const eski = await odenmis(yastik, { methodId: cash.id });
      const yeni = await satisAc();
      await a.call('kasa', 'POST', `/orders/${yeni.id}/items`, { items: [{ productId: hediye.id, qty: 1 }] });
      const { context, page, problems } = await openContext(browser, 'telefon', a.tokens.kasa);
      acikSayfa = page;
      try {
        await page.goto(`${server.base}/adisyon/${yeni.id}`, { waitUntil: 'domcontentloaded' });
        await settle(page);
        await degisimeGec(page);
        await okut(page, eski.fisKodu);
        await page.locator('li', { hasText: 'Cotton Pillow' }).getByRole('group', { name: 'İade adedi' }).getByRole('button', { name: 'Artır' }).click({ timeout: 8000 });
        await page.getByRole('button', { name: 'Kusurlu', exact: true }).click();
        await page.getByRole('button', { name: 'Yeni ürünü okut', exact: true }).click({ timeout: 8000 });
        await serit(page).getByText('Geri verilecek').waitFor({ timeout: 8000 });
        await settle(page);
        await denetle(page, temizle(problems), { viewport: 'telefon', role: 'kasa', ad: 'satış › değişim şeridi', sinif: 'satis', slug: 'degisim-serit' });
        await page.getByRole('button', { name: 'Değişimi bitir', exact: true }).click();
        const ver = page.getByRole('dialog', { name: 'Değişimi bitir' }).getByRole('button', { name: /1,790 geri ver ve bitir$/ });
        await ver.waitFor({ timeout: 8000 });
        await settle(page);
        await denetle(page, temizle(problems), { viewport: 'telefon', role: 'kasa', ad: 'satış › değişimi bitir', sinif: 'satis', slug: 'degisim-bitir' });
        await ver.click();
        await klavyeyleOnayla(page);
        await page.getByText('Müşteriye geri verin · Nakit', { exact: true }).or(page.getByText('Müşteriye geri verin · Cash', { exact: true })).waitFor({ timeout: 8000 });
        acikKalan.delete(yeni.id);
        await settle(page);
        await denetle(page, temizle(problems), { viewport: 'telefon', role: 'kasa', ad: 'satış › değişim tamam', sinif: 'satis', slug: 'degisim-tamam' });
        const d = await a.call('kasa', 'GET', `/exchanges/sale/${yeni.id}`);
        if (d.difference !== -FARK || d.refunds[0]?.amount !== FARK || d.returned[0]?.restock !== false) failures.push(`perakende · değişim: ucuz ürünün kaydı ${JSON.stringify([d.difference, d.refunds, d.returned])}`);
      } finally {
        await context.close();
      }
    }
    {
      nerede = 'kucuk-pc (yanıt kaybı)';
      adim = 'başka kasada değişen fiş';
      const acik = await satisAc();
      const dolu = await a.call('kasa', 'POST', `/orders/${acik.id}/items`, { items: [{ productId: yastik.id, qty: 1 }, { productId: hediye.id, qty: 1 }] });
      await a.call('kasa', 'POST', `/orders/${acik.id}/payments`, { methodId: cash.id, amount: dolu.total });
      acikKalan.delete(acik.id);
      const eski = await a.call('kasa', 'GET', `/orders/${acik.id}`);
      const yeni = await satisAc();
      await a.call('kasa', 'POST', `/orders/${yeni.id}/items`, { items: [{ productId: yastik.id, qty: 2 }] });
      const { context, page } = await openContext(browser, 'kucuk-pc', a.tokens.kasa);
      acikSayfa = page;
      try {
        await page.goto(`${server.base}/adisyon/${yeni.id}`, { waitUntil: 'domcontentloaded' });
        await settle(page);
        await degisimeGec(page);
        await okut(page, eski.fisKodu);
        const adedi = (urun) => page.locator('li', { hasText: urun }).getByRole('group', { name: 'İade adedi' });
        await adedi('Gift Wrap').getByRole('button', { name: 'Artır' }).click({ timeout: 8000 });
        await a.call('mudur', 'POST', `/orders/${eski.id}/refund-items`, { items: [{ itemId: eski.items.find((i) => i.productId === hediye.id).id, qty: 1 }], reason: 'Tarama' });
        await page.getByRole('button', { name: 'Beden, ebat ya da renk uymadı', exact: true }).click();
        await until(async () => (await adedi('Gift Wrap').count()) === 0, 8000, 'başka kasada iade edilen kalem dökümde hâlâ seçilir');
        await page.getByRole('main').getByRole('alert').first().waitFor({ timeout: 8000 });
        await adedi('Cotton Pillow').getByRole('button', { name: 'Artır' }).click({ timeout: 8000 });
        await page.getByRole('button', { name: 'Yeni ürünü okut', exact: true }).click({ timeout: 8000 });
        await serit(page).waitFor({ timeout: 8000 });

        adim = 'bitirirken başka kasada değişen fiş';
        await page.getByRole('button', { name: 'Değişimi bitir', exact: true }).click();
        const ilk = page.getByRole('dialog', { name: 'Değişimi bitir' });
        await ilk.getByRole('button', { name: 'M-Pesa', exact: true }).click({ timeout: 8000 });
        await ilk.getByRole('textbox', { name: 'M-Pesa kodu' }).fill('DGS4H7Q2XC');
        await a.call('mudur', 'POST', `/orders/${eski.id}/refund-items`, { items: [{ itemId: eski.items.find((i) => i.productId === yastik.id).id, qty: 1 }], reason: 'Tarama' });
        await page.keyboard.press('Enter');
        const yenidenSec = ilk.getByRole('button', { name: 'Getirilen ürünü yeniden seç', exact: true });
        await yenidenSec.waitFor({ timeout: 8000 });
        if (await ilk.getByRole('button', { name: 'Yeniden dene' }).count()) failures.push('perakende · değişim: değişen fişte sonuç vermeyecek "Yeniden dene" var');
        if ((await ilk.getByRole('alert').count()) !== 1) failures.push('perakende · değişim: fişin neden değiştiği bir kez yazmıyor');
        await yenidenSec.click();
        await page.waitForURL((u) => u.pathname === '/iade', { timeout: 8000 });
        await page.getByRole('textbox', { name: 'Fiş no ya da işlem kodu' }).waitFor({ timeout: 8000 });
        await okuyucuHazir(page);
        await page.getByRole('heading', { level: 1 }).first().click();
        await okut(page, (await odenmis(yastik, { methodId: cash.id })).fisKodu);
        await adedi('Cotton Pillow').getByRole('button', { name: 'Artır' }).click({ timeout: 8000 });
        await page.getByRole('button', { name: 'Beden, ebat ya da renk uymadı', exact: true }).click();
        await page.getByRole('button', { name: 'Yeni ürünü okut', exact: true }).click({ timeout: 8000 });
        await page.waitForURL((u) => u.pathname === `/adisyon/${yeni.id}`, { timeout: 8000 });
        await serit(page).waitFor({ timeout: 8000 });

        adim = 'yanıt kaybolur';
        let kesik = true;
        let yazildi = false;
        await page.route('**/api/exchanges', async (route) => {
          if (!kesik) return route.continue();
          // Onaylı ilk istek sunucuya ulaşır ve yazılır, yanıtı ekrana gelmez; sonrakiler hiç ulaşmaz
          if (!yazildi) {
            const yanit = await route.fetch();
            if (yanit.status() !== 200) return route.fulfill({ response: yanit });
            yazildi = true;
          }
          return route.abort();
        });
        await page.getByRole('button', { name: 'Değişimi bitir', exact: true }).click();
        const pencere = page.getByRole('dialog', { name: 'Değişimi bitir' });
        await pencere.getByRole('button', { name: cash.name, exact: true }).or(pencere.getByRole('button', { name: 'Nakit', exact: true })).first().click({ timeout: 8000 });
        await pencere.getByRole('button', { name: /2,000$/ }).first().click();
        const al = pencere.getByRole('button', { name: /1,890 al ve bitir$/ });
        await al.click({ timeout: 8000 });
        await klavyeyleOnayla(page);
        await pencere.getByText('Değişim yazılmış olabilir', { exact: false }).waitFor({ timeout: 8000 });
        adim = 'bağlantı gelir';
        await page.evaluate(() => {
          window.dispatchEvent(new Event('offline'));
          window.dispatchEvent(new Event('online'));
        });
        await settle(page);
        await page.waitForTimeout(500);
        await until(() => al.isEnabled(), 8000, 'yanıtı kaybolan değişim yinelenemiyor');
        if (!(await pencere.getByRole('button', { name: 'M-Pesa', exact: true }).isDisabled())) failures.push('perakende · değişim: sonucu bilinmeyen istekte ödeme türü değiştirilebiliyor');
        kesik = false;
        await al.click();
        await page.getByText('Değişim tamam', { exact: true }).waitFor({ timeout: 8000 });
        acikKalan.delete(yeni.id);
        const sonuc = (await page.locator('[data-degisim-sonuc]').innerText()).replaceAll('\u00a0', ' ');
        if (!sonuc.includes('KES 110')) failures.push(`perakende · değişim: yinelenen istekte para üstü yok ${sonuc.replace(/\n/g, ' · ')}`);

        adim = 'açık kalan değişim satışının iptali';
        const farkOdemesi = (await a.call('mudur', 'GET', `/orders/${yeni.id}`)).payments.find((p) => !p.note?.startsWith('degisim:'));
        await a.call('mudur', 'POST', `/orders/${yeni.id}/payments/${farkOdemesi.id}/refund`, { reason: 'Tarama' });
        await page.goto(`${server.base}/adisyon/${yeni.id}`, { waitUntil: 'domcontentloaded' });
        await settle(page);
        await page.getByRole('button', { name: 'İşlemler', exact: true }).first().click({ timeout: 8000 });
        await page.getByRole('dialog', { name: 'İşlemler' }).getByRole('button', { name: /^Satışı iptal et/ }).click({ timeout: 5000 });
        const iptal = page.getByRole('dialog', { name: 'Satışı iptal et' });
        await iptal.getByText(/müşteriye geri verin: .*1,890/).waitFor({ timeout: 8000 });
        await a.call('mudur', 'POST', `/orders/${yeni.id}/cancel`, { reason: 'Tarama' });
        const son = await a.call('mudur', 'GET', `/orders/${yeni.id}`);
        if (son.status !== 'iptal' || son.payments.some((p) => !p.refundedAt)) failures.push(`perakende · değişim: iptal edilen satış ${JSON.stringify([son.status, son.payments.length])}`);
      } finally {
        await context.close();
      }
    }
    if (oncekiSatis) {
      nerede = 'bilgisayar (İngilizce)';
      adim = 'önceki günün fişi';
      const kod = (await a.call('mudur', 'GET', `/orders/${oncekiSatis}`)).fisKodu;
      const yeni = await satisAc();
      await a.call('kasa', 'POST', `/orders/${yeni.id}/items`, { items: [{ productId: yastik.id, qty: 1 }] });
      const { context, page, problems } = await openContext(browser, 'bilgisayar', a.tokens.kasa, { dil: 'en' });
      acikSayfa = page;
      const turkcesiz = async (yer, alan) => {
        const metin = await alan.innerText();
        const bulunan = metin.match(/[çğıöşüÇĞİÖŞÜ]\p{L}*/gu);
        if (bulunan) failures.push(`perakende · değişim · ${yer}: İngilizce kasada Türkçe ${[...new Set(bulunan)].slice(0, 5).join(', ')}`);
      };
      try {
        await page.goto(`${server.base}/adisyon/${yeni.id}`, { waitUntil: 'domcontentloaded' });
        await settle(page);
        const sec = async () => {
          await degisimeGec(page, { islemler: 'Actions', degisim: /^Exchange/, alan: 'Receipt no. or transaction code' });
          await okut(page, kod);
          await page.locator('li', { hasText: 'Cotton Pillow' }).locator('[data-iade-adet] button').last().click({ timeout: 8000 });
          await page.getByRole('group', { name: 'Reason' }).getByRole('button').nth(1).click();
          await turkcesiz('döküm', page.locator('main').first());
          await page.getByRole('button', { name: 'Scan the new item', exact: true }).click({ timeout: 8000 });
          await serit(page).waitFor({ timeout: 8000 });
        };
        await sec();
        adim = 'vazgeç';
        await serit(page).getByRole('button', { name: 'Drop the exchange' }).click();
        await page.getByRole('dialog', { name: 'Drop this exchange?' }).getByRole('button', { name: 'Drop the exchange', exact: true }).click({ timeout: 5000 });
        await page.getByRole('button', { name: 'Take payment', exact: true }).waitFor({ timeout: 8000 });
        adim = 'eşit tutar';
        await sec();
        await turkcesiz('şerit', serit(page));
        await page.getByRole('button', { name: 'Finish exchange', exact: true }).click();
        const pencere = page.getByRole('dialog', { name: 'Finish exchange' });
        await pencere.getByText('Both amounts are the same: nothing to pay or refund').waitFor({ timeout: 8000 });
        await turkcesiz('pencere', pencere);
        await denetle(page, temizle(problems), { viewport: 'bilgisayar', role: 'kasa', ad: 'satış › değişimi bitir (en)', sinif: 'satis', slug: 'degisim-bitir-en' });
        await pencere.getByRole('button', { name: 'Finish exchange', exact: true }).click();
        await klavyeyleOnayla(page, 'Manager approval');
        await page.getByText('Exchange complete', { exact: true }).waitFor({ timeout: 8000 });
        acikKalan.delete(yeni.id);
        await turkcesiz('sonuç', page.locator('[data-degisim-sonuc]'));
        const d = await a.call('kasa', 'GET', `/exchanges/sale/${yeni.id}`);
        if (d.difference !== 0 || !d.returnNo || d.carried !== YASTIK.fiyat) failures.push(`perakende · değişim: önceki günün kaydı ${JSON.stringify([d.difference, d.returnNo, d.carried])}`);
      } finally {
        await context.close();
      }
    }
    adim = 'günün sayısı';
    const gun = await a.call('mudur', 'GET', '/cash/day');
    const n = oncekiSatis ? 4 : 3;
    if (gun.day?.exchanges !== n) failures.push(`perakende · değişim: günün değişim sayısı ${gun.day?.exchanges} (beklenen ${n})`);
  } catch (e) {
    failures.push(`perakende · değişim · ${nerede} · ${adim}: ${String(e?.message ?? e).split('\n')[0]}`);
    await acikSayfa?.screenshot({ path: join(ROOT, 'e2e/out/perakende-degisim-hata.png') }).catch(() => undefined);
  } finally {
    for (const id of acikKalan) await a.call('patron', 'POST', `/orders/${id}/cancel`, { reason: 'Tarama' }).catch(() => undefined);
  }
}

/** Siparişler › Kapanan'da değişimin yeni satışı: "Değişim fişini yazdır" dökümde */
async function siparislerdekiDegisimFisi(page, server, satis) {
  await page.goto(`${server.base}/siparisler`, { waitUntil: 'domcontentloaded' });
  await settle(page);
  await page.getByRole('tab', { name: /^Kapanan/ }).click({ timeout: 8000 });
  await page.locator(`[data-order-card][data-order-id="${satis.id}"]`).click({ timeout: 8000 });
  await page.getByRole('button', { name: 'Değişim fişini yazdır', exact: true }).waitFor({ timeout: 8000 });
}

/**
 * Satış ekranından İade (KP-17): kasiyerin içinde iki yastık olan açık satışında İşlemler › İade. Her görünümde vazgeçme
 * ("Satışa dön" aynı satışa, satırlar durur); telefonda ve bilgisayarda ayrıca iade sonuna dek yapılır ve sonuç kartından
 * dönülür. Bilgisayarda satış Siparişler'den açılır: İade açıkken rayda Satış etkindir, dönünce okuyucu satışa ürün ekler,
 * tarayıcının ilk Geri'si Siparişler'e gider (ne bitmiş iade ne aynı satış). Sonra ayrı iki akış: ödemeden sonra Geri
 * (`satistanIadeGecmis`) ve yoldaki isteğin hatası (`satistanIadeYolda`). `iade.yap`'sız kasiyerin menüsünde İade yok.
 * Dönüş: yapılan iade sayısı
 */
async function satistanIade(browser, server, a, { yastik, satis }, gorunumler, failures, denetle, iade403) {
  const iadeli = ['telefon', 'bilgisayar'];
  const acik = await a.call('kasa', 'POST', '/orders', { type: 'tezgah' });
  await a.call('kasa', 'POST', `/orders/${acik.id}/items`, { items: [{ productId: yastik.id, qty: 2 }] });
  const adres = `/adisyon/${acik.id}`;
  let yapilan = 0;
  /** Satıştaki yastık: bilgisayarda dönünce bir tane daha okutulur */
  let adet = 2;
  const satisaDon = async (page) => {
    await satisaDonBas(page, adres);
    await until(async () => (await page.locator('li[data-satir]', { hasText: 'Cotton Pillow' }).getAttribute('data-adet')) === String(adet), 8000, `dönünce satışın satırı ${adet} adet değil`);
  };
  try {
    for (const viewport of gorunumler) {
      const { context, page, problems } = await openContext(browser, viewport, a.tokens.kasa);
      let adim = 'İşlemler › İade';
      try {
        if (viewport === 'bilgisayar') await siparislerdenAc(page, server, acik);
        else await page.goto(server.base + adres, { waitUntil: 'domcontentloaded' });
        await settle(page);
        await menudenIade(page);
        await denetle(page, [...problems], { viewport, role: 'kasa', ad: '/iade › satıştan', sinif: 'temiz', slug: 'iade-satistan' });
        if (viewport === 'bilgisayar') {
          const etkin = await page.locator('nav.lp-rail a[data-on]').evaluateAll((els) => els.map((el) => new URL(el.href).pathname));
          if (etkin.join() !== '/satis') failures.push(`perakende · ${viewport} · satıştan iade: rayda etkin ekran ${etkin.join(', ') || 'yok'} (/satis beklenirdi)`);
        }
        adim = 'vazgeç: Satışa dön';
        await satisaDon(page);
        if (!iadeli.includes(viewport)) continue;
        adim = 'iadeyi yap';
        problems.length = 0;
        await menudenIade(page);
        await iadeyiHazirla(page, satis);
        await page.getByRole('button', { name: 'İadeyi yap', exact: true }).click();
        const onay = page.getByRole('dialog', { name: 'Yetkili onayı' });
        await onay.waitFor({ timeout: 8000 });
        for (const d of PINS.mudur) await onay.getByRole('button', { name: d, exact: true }).click();
        await onay.getByRole('button', { name: 'Onayla', exact: true }).click();
        await page.getByText('İade tamam', { exact: true }).waitFor({ timeout: 8000 });
        yapilan++;
        await settle(page);
        await denetle(page, problems.filter((p) => !iade403.some((r) => r.test(p))), { viewport, role: 'kasa', ad: '/iade › satıştan sonuç', sinif: 'temiz', slug: 'iade-satistan-sonuc' });
        adim = 'iadeden sonra Satışa dön';
        await satisaDon(page);
        if (viewport === 'bilgisayar') {
          adim = 'dönünce okutma ve Geri';
          await until(() => page.evaluate(() => document.documentElement.dataset.okuyucu === 'acik'), 8000, 'dönünce okuyucu kurulmadı');
          await page.getByRole('heading', { level: 1 }).click();
          await okut(page, '6001234500012');
          await until(async () => (await page.locator('li[data-satir]', { hasText: 'Cotton Pillow' }).getAttribute('data-adet')) === String(adet + 1), 8000, 'dönünce okutulan ürün satışa eklenmedi');
          adet++;
          const geri = await geriyeBas(page);
          if (geri !== '/siparisler') failures.push(`perakende · ${viewport} · satıştan iade: dönüşten sonra tarayıcının Geri'si ${geri} açtı (/siparisler beklenirdi)`);
        }
      } catch (e) {
        failures.push(`perakende · ${viewport} · satıştan iade · ${adim}: ${String(e?.message ?? e).split('\n')[0]}`);
        await page.screenshot({ path: join(ROOT, `e2e/out/perakende-satistan-iade-hata-${viewport}.png`) }).catch(() => undefined);
      } finally {
        await context.close();
      }
    }
    const son = await a.call('kasa', 'GET', `/orders/${acik.id}`);
    if (son.status !== 'acik' || son.items.filter((i) => !i.voided).length !== 1) failures.push(`satıştan iade: açık satış değişti (${son.status}, ${son.items.length} kalem)`);
    await satistanIadeGecmis(browser, server, a, yastik, failures);
    await satistanIadeYolda(browser, server, a, { acik, satis }, failures);
    // Yetki: iade.yap'ı kaldırılmış kasiyer aynı satışı açar, İşlemler'de İade yok
    const pin = '730519';
    await a.call('patron', 'POST', '/admin/users', { name: 'Akinyi', role: 'kasiyer', pin, permRevoke: ['iade.yap'] });
    const { context, page } = await openContext(browser, 'bilgisayar', (await a.call('', 'POST', '/auth/login', { pin })).token);
    try {
      await page.goto(server.base + adres, { waitUntil: 'domcontentloaded' });
      await settle(page);
      await page.getByRole('button', { name: 'İşlemler', exact: true }).first().click({ timeout: 8000 });
      const menu = page.getByRole('dialog', { name: 'İşlemler' });
      await menu.getByRole('button', { name: /^Fiş yazdır/ }).waitFor({ timeout: 5000 });
      if (await menu.getByRole('button', { name: /^İade/ }).count()) failures.push("satıştan iade: iade.yap'sız kasiyerin menüsünde İade var");
    } finally {
      await context.close();
    }
  } catch (e) {
    failures.push(`satıştan iade: ${String(e?.message ?? e).split('\n')[0]}`);
  } finally {
    await a.call('patron', 'POST', `/orders/${acik.id}/cancel`, { reason: 'Tarama' }).catch(() => undefined);
  }
  return yapilan;
}

/**
 * Satış ekranının başlığındaki giriş ("Bekleyen satışlar (2)"). Sayı en az `n`: bekletilenlere, bekletilmeden açık duran
 * satışlar da (başka akışların bıraktığı, `yarim`) eklenir; bekletilenlerin tam sayısı açılan pencerede denetlenir
 */
const bekleyenGirisi = (page, n) => page.getByRole('button', { name: new RegExp(`^Bekleyen satışlar \\((${n}|[1-9]\\d*)\\)$`) });
/** Bekletilen satışlar: aynı listedeki yarım kalan satışlar (`yarim`) bekletilmemiştir, geri çağrılmaz */
const bekletilenler = async (a) => (await a.call('kasa', 'GET', '/orders/bekleyenler')).filter((o) => !o.yarim);
/** Satış ekranının adresindeki satış */
const ekrandakiSatis = (page) => new URL(page.url()).pathname.split('/').pop();

/**
 * Satış ekranının başlığı: "Satış" kırpılmaz; başlık satırının parçaları (ad, #no, durum rozeti) satırdan taşmaz ve yanındaki
 * öğelere (Geri, okuyucu yazısı, "Bekleyen satışlar") binmez. Sorunların listesi
 */
const basligiDenetle = (page) =>
  page.evaluate(() => {
    const h1 = document.querySelector('h1');
    if (!h1) return ['başlık yok'];
    const sorun = [];
    if (h1.scrollWidth > h1.clientWidth + 1) sorun.push(`"${h1.textContent}" kırpıldı (${h1.clientWidth}/${h1.scrollWidth} px)`);
    const satir = h1.parentElement;
    const baslik = satir.parentElement.parentElement;
    const kutu = (el) => el.getBoundingClientRect();
    const biner = (a, b) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
    const sinir = kutu(satir);
    const yanlar = [...baslik.children].filter((el) => !el.contains(h1)).map((el) => [el.getAttribute('aria-label') || el.textContent.trim(), kutu(el)]).filter(([, r]) => r.width > 1 && r.height > 1);
    for (const el of satir.children) {
      const r = kutu(el);
      const ad = el.textContent.trim();
      if (r.right > sinir.right + 1 || r.left < sinir.left - 1) sorun.push(`"${ad}" başlık satırından taştı`);
      for (const [yad, yr] of yanlar) if (biner(r, yr)) sorun.push(`"${ad}" "${yad}" üstüne biniyor`);
    }
    return sorun;
  });

/** İşlemler › Beklet: "Satışı beklet" penceresi açılır */
async function bekletPenceresi(page) {
  await page.getByRole('button', { name: 'İşlemler', exact: true }).first().click({ timeout: 8000 });
  await page.getByRole('dialog', { name: 'İşlemler' }).getByRole('button', { name: /^Beklet/ }).click({ timeout: 5000 });
  const pencere = page.getByRole('dialog', { name: 'Satışı beklet' });
  await pencere.waitFor({ timeout: 5000 });
  return pencere;
}

/** Başlıktaki girişten liste penceresi */
async function bekleyenlerPenceresi(page, n) {
  await bekleyenGirisi(page, n).click({ timeout: 8000 });
  const pencere = page.getByRole('dialog', { name: 'Bekleyen satışlar' });
  await pencere.waitFor({ timeout: 5000 });
  const geriCagir = pencere.getByRole('button', { name: /^Geri çağır: / });
  await until(async () => (await geriCagir.count()) === n, 8000, `listede ${n} bekletilen satış olmadı`);
  return pencere;
}

/**
 * Satışı bekletme ve geri çağırma (KP-15b). Bilgisayarda kasiyerle: Siparişler'den açılan satış bekletilir, istek yoldayken
 * okutulan ürünler yeni satışa eklenir; geri çağırınca ekrandaki dolu satış kendiliğinden bekler; ikinci kasa aynı satışta
 * anlaşılır ileti görür ve satışında kalır; geri çağrılan satış ödenir; ekrandaki boş satışla geri çağırırken okutulan ürün
 * çağrılan satışa eklenir ve boş satış sıradaki "Yeni satış" olur; tarayıcının Geri'si Siparişler'i açar. Ödemesi alınmış
 * satışta "Geri çağır" kapalı ve nedeni yazılı. Siparişler'den açılan bekleyen satış salt okunur: okutulan ürün uyarıyla
 * eklenmez, "Satışa devam et"ten sonra eklenir. İki kasa birlikte "Satışa devam et"e basınca 409 alanda arama kutusu ve
 * "Ödeme al" yok, okuttuğu ürün öbür satışa eklenmez; bekleyen satışı izleyen kasa, satış başka kasada geri çağrılınca
 * salt okunur kalır; o kasada "Satış" (başka ekrandayken de) yeni satış açar; yanıtı kaybolan geri çağırma yinelenip satışa geçer; aynı PIN'le öbür kasanın boş satışından geri
 * çağıran kasanın sıradaki yeni satışı o boş satış olmaz. Pencereler ve bekleyen satış telefonlarda, dikey tablette ve kasa
 * bilgisayarlarında gezilir; başlık her durumda denetlenir (`basligiDenetle`)
 */
async function bekletAkisi(browser, server, a, yastik, failures, denetle) {
  const YASTIK = '6001234500012';
  const KUMAS = '6001234500029';
  const acilan = [];
  const yeniSatis = async (qty) => {
    const o = await a.call('kasa', 'POST', '/orders', { type: 'tezgah' });
    acilan.push(o.id);
    return a.call('kasa', 'POST', `/orders/${o.id}/items`, { items: [{ productId: yastik.id, qty }] });
  };
  const satir = (page, ad) => page.locator('li[data-satir]').filter({ hasText: ad });
  const adetBekle = (page, ad, n) => until(async () => (await satir(page, ad).count()) === 1 && (await satir(page, ad).getAttribute('data-adet')) === String(n), 8000, `${ad} satırı ${n} adet olmadı`);
  const okuyucuHazir = async (page) => {
    await until(() => page.evaluate(() => document.documentElement.dataset.okuyucu === 'acik'), 8000, 'okuyucu dinleyicisi kurulmadı');
    await page.getByRole('heading', { level: 1 }).click();
    await page.waitForTimeout(300);
  };
  const satisaGec = (page, onceki) => page.waitForURL((u) => u.pathname.startsWith('/adisyon/') && u.pathname !== `/adisyon/${onceki}`, { timeout: 8000 });
  const canli = async (id) => (await a.call('kasa', 'GET', `/orders/${id}`)).items.filter((i) => !i.voided).map((i) => `${i.name}×${i.qty}`).sort().join(', ');
  /** İsteği `ms` geciktirir: geçiş sürerken okutma */
  const geciktir = (page, yol, ms) =>
    page.route(yol, async (route) => {
      await new Promise((r) => setTimeout(r, ms));
      await route.continue();
    });

  const { context, page, problems } = await openContext(browser, 'bilgisayar', a.tokens.kasa);
  const ikinci = await openContext(browser, 'bilgisayar', a.tokens.mudur);
  let adim = "Siparişler'den satış";
  try {
    const s1 = await yeniSatis(2);
    await siparislerdenAc(page, server, s1);
    await settle(page);
    await okuyucuHazir(page);
    if ((await bekleyenGirisi(page, 0).count()) !== 1) failures.push('perakende · beklet: bekleyen yokken başlıkta "Bekleyen satışlar (0)" yok');

    adim = 'beklet, istek yoldayken okutma';
    const pencere = await bekletPenceresi(page);
    await settle(page);
    await denetle(page, [...problems], { viewport: 'bilgisayar', role: 'kasa', ad: '@satis › beklet', sinif: 'satis', slug: 'satis-beklet' });
    // Fareli kasada odak adda: kasiyer doğrudan yazar
    await page.keyboard.type('mavi montlu', { delay: 90 });
    if ((await pencere.getByLabel('Kısa ad').inputValue()) !== 'mavi montlu') failures.push('perakende · beklet: pencere açılınca odak "Kısa ad"da değil');
    await geciktir(page, '**/api/orders/*/beklet', 900);
    await pencere.getByRole('button', { name: 'Beklet', exact: true }).click();
    for (const k of [KUMAS, YASTIK]) await okut(page, k);
    await satisaGec(page, s1.id);
    const s2 = ekrandakiSatis(page);
    acilan.push(s2);
    await adetBekle(page, 'Linen Fabric', 1);
    await adetBekle(page, 'Cotton Pillow', 1);
    if ((await canli(s1.id)) !== 'Cotton Pillow×2') failures.push(`perakende · beklet: bekletilen satış değişti (${await canli(s1.id)})`);
    await bekleyenGirisi(page, 1).waitFor({ timeout: 8000 });

    adim = 'ikinci kasa listeyi açar';
    const p2 = ikinci.page;
    await p2.goto(`${server.base}/satis`, { waitUntil: 'domcontentloaded' });
    await settle(p2);
    await p2.waitForURL(/\/adisyon\//, { timeout: 8000 });
    const ikincininSatisi = ekrandakiSatis(p2);
    acilan.push(ikincininSatisi);
    const geriCagirAdi = `Geri çağır: mavi montlu #${s1.no}`;
    const l2 = await bekleyenlerPenceresi(p2, 1);
    await l2.getByRole('button', { name: geriCagirAdi, exact: true }).waitFor({ timeout: 5000 });
    // İkinci kasanın listesi bayat kalır (yenilemesi yanıt almadan basıyor): canlı olayın yenilemesi eski listeyi görür
    const bayat = await a.call('kasa', 'GET', '/orders/bekleyenler');
    await p2.route('**/api/orders/bekleyenler', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(bayat) }));

    adim = 'geri çağır: ekrandaki dolu satış kendiliğinden bekler';
    const l1 = await bekleyenlerPenceresi(page, 1);
    await l1.getByText('Geri çağırınca ekrandaki satış bekletilir', { exact: true }).waitFor({ timeout: 5000 });
    await settle(page);
    await denetle(page, [...problems], { viewport: 'bilgisayar', role: 'kasa', ad: '@satis › bekleyenler', sinif: 'satis', slug: 'satis-bekleyenler' });
    await l1.getByRole('button', { name: geriCagirAdi, exact: true }).click();
    await page.waitForURL((u) => u.pathname === `/adisyon/${s1.id}`, { timeout: 8000 });
    await adetBekle(page, 'Cotton Pillow', 2);
    await bekleyenGirisi(page, 1).waitFor({ timeout: 8000 });
    const s2d = await a.call('kasa', 'GET', `/orders/${s2}`);
    if (!s2d.bekletme || s2d.status !== 'acik') failures.push('perakende · beklet: geri çağırınca ekrandaki dolu satış bekletilmedi');

    adim = 'ikinci kasadan aynı satış (409)';
    await p2.waitForTimeout(500);
    await p2.unroute('**/api/orders/bekleyenler');
    await l2.getByRole('button', { name: geriCagirAdi, exact: true }).click();
    await p2.getByText('Bu satış artık beklemiyor: başka bir kasada geri çağrıldı', { exact: true }).waitFor({ timeout: 5000 });
    // Liste güncellenir (öbür kasanın beklettiği satış), ikinci kasa kendi satışında kalır
    await l2.getByRole('button', { name: `Geri çağır: Satış #${s2d.no}`, exact: true }).waitFor({ timeout: 8000 });
    if (ekrandakiSatis(p2) !== ikincininSatisi) failures.push('perakende · beklet: 409 alan kasa satışından ayrıldı');
    for (const p of ikinci.problems.filter((x) => !/^istek 409: POST \/api\/orders\/[^/]+\/geri-cagir$/.test(x) && !/^konsol: Failed to load resource.*409/.test(x))) failures.push(`perakende · beklet, ikinci kasa: ${p}`);

    adim = 'geri çağrılan satış ödenir';
    await page.getByRole('button', { name: 'Ödeme al', exact: true }).first().click({ timeout: 8000 });
    const od = page.getByRole('dialog', { name: /^Ödeme · / });
    await od.getByRole('button', { name: /M-Pesa/ }).first().click({ timeout: 5000 });
    const kod = od.getByRole('textbox', { name: 'M-Pesa kodu' });
    await until(() => kod.evaluate((el) => el === document.activeElement), 3000, 'odak M-Pesa kodu alanına gelmedi');
    await okut(page, 'SLK4H7Q2XB');
    const sonuc = page.getByRole('dialog', { name: 'Satış kapandı' });
    await sonuc.waitFor({ timeout: 8000 });
    await sonuc.getByRole('button', { name: 'Yeni satış', exact: true }).click({ timeout: 5000 });
    await satisaGec(page, s1.id);
    const s3 = ekrandakiSatis(page);
    acilan.push(s3);
    await okuyucuHazir(page);

    adim = 'boş satıştan geri çağır, istek yoldayken okutma';
    await geciktir(page, '**/api/orders/*/geri-cagir', 900);
    const l3 = await bekleyenlerPenceresi(page, 1);
    await l3.getByRole('button', { name: `Geri çağır: Satış #${s2d.no}`, exact: true }).click();
    await okut(page, YASTIK);
    await page.waitForURL((u) => u.pathname === `/adisyon/${s2}`, { timeout: 8000 });
    await adetBekle(page, 'Cotton Pillow', 2);
    await adetBekle(page, 'Linen Fabric', 1);
    if ((await canli(s3)) !== '') failures.push(`perakende · beklet: geçişte okutulan ürün boş satışa eklendi (${await canli(s3)})`);
    await bekleyenGirisi(page, 0).waitFor({ timeout: 8000 });

    adim = 'boş satış sıradaki yeni satıştır';
    await (await bekletPenceresi(page)).getByRole('button', { name: 'Beklet', exact: true }).click();
    await satisaGec(page, s2);
    if (ekrandakiSatis(page) !== s3) failures.push('perakende · beklet: geri çağırmada boş kalan satış yeniden kullanılmadı, yeni numara açıldı');

    adim = "tarayıcının Geri'si";
    await settle(page);
    const geri = await geriyeBas(page);
    if (geri !== '/siparisler') failures.push(`perakende · beklet: Geri ${geri} açtı (/siparisler beklenirdi)`);

    adim = 'ekrandaki satışın ödemesi alınmış';
    const s4 = await yeniSatis(1);
    const cash = (await a.call('kasa', 'GET', '/bootstrap')).paymentMethods.find((m) => m.name === 'Cash');
    await a.call('kasa', 'POST', `/orders/${s4.id}/payments`, { methodId: cash.id, amount: 100_000 });
    await page.goto(`${server.base}/adisyon/${s4.id}`, { waitUntil: 'domcontentloaded' });
    await settle(page);
    const l4 = await bekleyenlerPenceresi(page, 1);
    await l4.getByText('Ekrandaki satışta ödeme alındı. Başka satışı geri çağırmak için önce bu satışı bitirin', { exact: true }).waitFor({ timeout: 5000 });
    if (await l4.getByRole('button', { name: `Geri çağır: Satış #${s2d.no}`, exact: true }).isEnabled()) failures.push('perakende · beklet: ödemesi alınmış satış ekrandayken "Geri çağır" açık');
    await settle(page);
    await denetle(page, [...problems], { viewport: 'bilgisayar', role: 'kasa', ad: '@satis › bekleyenler, ödemeli', sinif: 'satis', slug: 'satis-bekleyenler-odemeli' });
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'İşlemler', exact: true }).first().click();
    if (await page.getByRole('dialog', { name: 'İşlemler' }).getByRole('button', { name: /^Beklet/ }).count()) failures.push("perakende · beklet: ödemesi alınmış satışın menüsünde Beklet var");
    await a.call('kasa', 'POST', `/orders/${s4.id}/payments`, { methodId: cash.id, amount: s4.total - 100_000 });

    adim = "bekleyen satış Siparişler'den";
    await page.goto(`${server.base}/siparisler`, { waitUntil: 'domcontentloaded' });
    await settle(page);
    if (!(await page.locator('[data-order-card]').filter({ has: page.getByText(`No ${s2d.no}`, { exact: true }) }).getByText('Bekliyor', { exact: true }).count())) failures.push("perakende · beklet: Siparişler'deki kartta Bekliyor rozeti yok");
    await siparislerdenAc(page, server, { id: s2, no: s2d.no });
    await page.getByText('Bu satış bekliyor', { exact: true }).waitFor({ timeout: 8000 });
    if (await page.getByRole('searchbox', { name: 'Ürün ara' }).count()) failures.push('perakende · beklet: bekleyen satışta arama kutusu açık');
    await okuyucuHazir(page);
    const once = await canli(s2);
    await okut(page, YASTIK);
    await page.getByText('Okutulan ürün eklenmedi: bu satış bekliyor. Önce “Satışa devam et”e basın').first().waitFor({ timeout: 5000 });
    await page.waitForTimeout(400);
    if ((await canli(s2)) !== once) failures.push(`perakende · beklet: bekleyen satışa okutulan ürün eklendi (${await canli(s2)})`);
    adim = 'satışa devam et';
    await page.getByRole('button', { name: 'Satışa devam et', exact: true }).click();
    await page.getByRole('searchbox', { name: 'Ürün ara' }).waitFor({ timeout: 8000 });
    await page.waitForTimeout(300);
    await okut(page, YASTIK);
    await adetBekle(page, 'Cotton Pillow', 3);
    await bekleyenGirisi(page, 0).waitFor({ timeout: 8000 });
    for (const p of problems) failures.push(`perakende · beklet: ${p}`);
  } catch (e) {
    failures.push(`perakende · beklet · ${adim}: ${String(e?.message ?? e).split('\n')[0]}`);
    await page.screenshot({ path: join(ROOT, 'e2e/out/perakende-beklet-hata.png') }).catch(() => undefined);
  } finally {
    await context.close();
    await ikinci.context.close();
  }

  // İki kasa aynı satışta (bilgisayar): kasiyer (k1), aynı PIN'le ikinci kasa (k1b) ve müdür (k2)
  const k1 = await openContext(browser, 'bilgisayar', a.tokens.kasa);
  const k1b = await openContext(browser, 'bilgisayar', a.tokens.kasa);
  const k2 = await openContext(browser, 'bilgisayar', a.tokens.mudur);
  /** 409 alan kasanın beklenen izleri ve yanıtı kesilen isteğin konsol satırı dışında sorun yok */
  const beklenmeyen = (problems) => problems.filter((x) => !/^istek 409: POST \/api\/orders\/[^/]+\/geri-cagir$/.test(x) && !/^konsol: Failed to load resource.*(409|ERR_FAILED)/.test(x));
  const temizle = async () => {
    for (const o of await bekletilenler(a)) await a.call('kasa', 'POST', `/orders/${o.id}/geri-cagir`, {});
  };
  const sureklilik = async (p) =>
    (await p.getByRole('searchbox', { name: 'Ürün ara' }).count()) ? 'surduruyor' : (await p.getByText('Bu satış başka kasada sürüyor', { exact: true }).count()) ? 'baskada' : 'belirsiz';
  /** Cihazın ekrandaki satışı unutulur: "Satış" yarım kalan satışa dönmez, boş satış açar */
  const yeniSekmeGibi = (p) =>
    p.evaluate(() => {
      sessionStorage.clear();
      localStorage.removeItem('asilpos.counterDraft');
    });
  adim = 'iki kasa birlikte "Satışa devam et"';
  try {
    await temizle();
    const s5 = await yeniSatis(2);
    await a.call('kasa', 'POST', `/orders/${s5.id}/beklet`, {});
    for (const p of [k1.page, k2.page]) {
      await p.goto(`${server.base}/adisyon/${s5.id}`, { waitUntil: 'domcontentloaded' });
      await p.getByText('Bu satış bekliyor', { exact: true }).waitFor({ timeout: 8000 });
    }
    // İki istek de yola çıkana dek ikisi de bekler: biri önce işlenirse canlı olay öbür kasanın düğmesini tam basılırken "Yeni
    // satış"a çevirir, o kasa 409 almadan kendi satışına geçer (güvenli, ama burada denenen o değil)
    let yolda = 0;
    let ikisiDeYolda;
    const yolaCiktilar = new Promise((r) => (ikisiDeYolda = r));
    for (const k of [k1, k2])
      await k.page.route('**/api/orders/*/geri-cagir', async (route) => {
        if (++yolda === 2) ikisiDeYolda();
        await Promise.race([yolaCiktilar, new Promise((r) => setTimeout(r, 5000))]);
        await route.continue();
      });
    await Promise.all([k1, k2].map((k) => k.page.getByRole('button', { name: 'Satışa devam et', exact: true }).click()));
    // Biri sürdürür; 409 alan kasa salt okunur kalır: satış onun ekranında düzenlenmez, ödemesi alınmaz
    await until(async () => [await sureklilik(k1.page), await sureklilik(k2.page)].sort().join() === 'baskada,surduruyor', 8000, 'bir kasa sürdürüp öbürü "başka kasada" demedi');
    for (const k of [k1, k2]) await k.page.unroute('**/api/orders/*/geri-cagir');
    const kaybeden = (await sureklilik(k1.page)) === 'baskada' ? k1 : k2;
    if (await kaybeden.page.getByRole('button', { name: 'Ödeme al', exact: true }).count()) failures.push('perakende · beklet: 409 alan kasada "Ödeme al" var');
    await okuyucuHazir(kaybeden.page);
    const once = await canli(s5.id);
    await okut(kaybeden.page, KUMAS);
    await kaybeden.page.getByText('Okutulan ürün eklenmedi: bu satış başka kasada sürüyor. Yeni satışa geçin').first().waitFor({ timeout: 5000 });
    await kaybeden.page.waitForTimeout(400);
    if ((await canli(s5.id)) !== once) failures.push(`perakende · beklet: 409 alan kasanın okuttuğu ürün öbür kasanın satışına eklendi (${await canli(s5.id)})`);
    // "Yeni satış" kendi satışını açar
    await kaybeden.page.getByRole('button', { name: 'Yeni satış', exact: true }).click();
    await satisaGec(kaybeden.page, s5.id);
    acilan.push(ekrandakiSatis(kaybeden.page));

    adim = 'salt okunur izleyen kasa, satış başka kasada geri çağrılır';
    const s6 = await yeniSatis(1);
    await a.call('kasa', 'POST', `/orders/${s6.id}/beklet`, {});
    await k2.page.goto(`${server.base}/adisyon/${s6.id}`, { waitUntil: 'domcontentloaded' });
    await k2.page.getByText('Bu satış bekliyor', { exact: true }).waitFor({ timeout: 8000 });
    await a.call('kasa', 'POST', `/orders/${s6.id}/geri-cagir`, {});
    await k2.page.getByText('Bu satış başka kasada sürüyor', { exact: true }).waitFor({ timeout: 8000 });
    if (await k2.page.getByRole('searchbox', { name: 'Ürün ara' }).count()) failures.push('perakende · beklet: izleyen kasa, satış başka kasada geri çağrılınca düzenlenebilir oldu');
    await okuyucuHazir(k2.page);
    await okut(k2.page, KUMAS);
    await k2.page.getByText('Okutulan ürün eklenmedi: bu satış başka kasada sürüyor. Yeni satışa geçin').first().waitFor({ timeout: 5000 });
    await k2.page.waitForTimeout(400);
    if ((await canli(s6.id)) !== 'Cotton Pillow×1') failures.push(`perakende · beklet: izleyen kasanın okuttuğu ürün öbür kasanın satışına eklendi (${await canli(s6.id)})`);

    // Satışı burada açık olan kasa: satış başka kasada bekletilip geri çağrılınca "Satış" ona dönmez, yeni satış açar. Önce
    // kasa satışı gösterirken, sonra başka ekrandayken
    for (const baskaEkranda of [false, true]) {
      adim = `başka kasanın aldığı satış, "Satış"${baskaEkranda ? ' (başka ekrandan)' : ''}`;
      const alinan = await yeniSatis(1);
      await k2.page.goto(`${server.base}/adisyon/${alinan.id}`, { waitUntil: 'domcontentloaded' });
      await k2.page.getByRole('searchbox', { name: 'Ürün ara' }).waitFor({ timeout: 8000 });
      const cihazinSatisi = () => k2.page.evaluate(() => localStorage.getItem('asilpos.counterDraft'));
      await until(async () => (await cihazinSatisi()) === alinan.id, 8000, 'ekrandaki satış cihaza yazılmadı');
      const ray = k2.page.locator('nav.lp-rail');
      if (baskaEkranda) {
        await ray.locator('a[href="/kasa"]').first().click({ timeout: 5000 });
        await k2.page.waitForURL((u) => u.pathname === '/kasa', { timeout: 8000 });
      }
      await a.call('kasa', 'POST', `/orders/${alinan.id}/beklet`, {});
      if (!baskaEkranda) await k2.page.getByText('Bu satış bekliyor', { exact: true }).waitFor({ timeout: 8000 });
      await until(async () => (await cihazinSatisi()) !== alinan.id, 8000, 'bekletilen satış cihazın kaydında kaldı');
      await a.call('kasa', 'POST', `/orders/${alinan.id}/geri-cagir`, {});
      if (!baskaEkranda) await k2.page.getByText('Bu satış başka kasada sürüyor', { exact: true }).waitFor({ timeout: 8000 });
      await ray.locator('a[href="/satis"]').first().click({ timeout: 5000 });
      await satisaGec(k2.page, alinan.id);
      await k2.page.getByRole('searchbox', { name: 'Ürün ara' }).waitFor({ timeout: 8000 });
      acilan.push(ekrandakiSatis(k2.page));
      if (await k2.page.locator('li[data-satir]').count()) failures.push(`perakende · beklet: ${adim} boş satış açmadı`);
      if ((await canli(alinan.id)) !== 'Cotton Pillow×1') failures.push(`perakende · beklet: ${adim} öbür kasanın satışını değiştirdi`);
    }

    adim = 'geri çağırmanın yanıtı yolda kaybolur';
    const s7 = await yeniSatis(1);
    await a.call('kasa', 'POST', `/orders/${s7.id}/beklet`, {});
    await yeniSekmeGibi(k1.page);
    await k1.page.goto(`${server.base}/satis`, { waitUntil: 'domcontentloaded' });
    await k1.page.waitForURL(/\/adisyon\//, { timeout: 8000 });
    await settle(k1.page);
    const taslak = ekrandakiSatis(k1.page);
    acilan.push(taslak);
    // Sunucu işler, yanıt tarayıcıya ulaşmaz (bağlantı koptu); ekranın yinelemesi geçer
    let kesildi = 0;
    await k1.page.route('**/api/orders/*/geri-cagir', async (route) => {
      if (kesildi++) return route.continue();
      await route.fetch();
      await route.abort('failed');
    });
    const liste = await bekleyenlerPenceresi(k1.page, 1);
    await liste.getByRole('button', { name: `Geri çağır: Satış #${s7.no}`, exact: true }).click();
    await k1.page.waitForURL((u) => u.pathname === `/adisyon/${s7.id}`, { timeout: 8000 });
    await adetBekle(k1.page, 'Cotton Pillow', 1);
    await k1.page.getByRole('searchbox', { name: 'Ürün ara' }).waitFor({ timeout: 8000 });
    await bekleyenGirisi(k1.page, 0).waitFor({ timeout: 8000 });
    await k1.page.unroute('**/api/orders/*/geri-cagir');
    if (kesildi !== 2) failures.push(`perakende · beklet: yanıtı kaybolan geri çağırma ${kesildi} istek gönderdi (2 beklenirdi)`);
    const s7d = await a.call('kasa', 'GET', `/orders/${s7.id}`);
    if (s7d.bekletme || s7d.status !== 'acik') failures.push('perakende · beklet: yanıtı kaybolan geri çağırmadan sonra satış açık ve beklemesiz değil');
    if ((await a.call('kasa', 'GET', `/orders/${taslak}`)).status !== 'acik') failures.push('perakende · beklet: yanıtı kaybolan geri çağırmada ekrandaki boş satış kapandı');

    adim = "aynı PIN'le öbür kasanın boş satışından geri çağırma";
    const s8 = await yeniSatis(1);
    await a.call('kasa', 'POST', `/orders/${s8.id}/beklet`, {});
    // k1'in taslağı (boş) ikinci kasada açılır, oradan geri çağrılır, sonra yeniden bekletilir
    await yeniSekmeGibi(k1.page);
    await k1.page.goto(`${server.base}/satis`, { waitUntil: 'domcontentloaded' });
    await k1.page.waitForURL(/\/adisyon\//, { timeout: 8000 });
    const k1Taslak = ekrandakiSatis(k1.page);
    acilan.push(k1Taslak);
    await k1b.page.goto(`${server.base}/adisyon/${k1Taslak}`, { waitUntil: 'domcontentloaded' });
    await settle(k1b.page);
    const l = await bekleyenlerPenceresi(k1b.page, 1);
    await l.getByRole('button', { name: `Geri çağır: Satış #${s8.no}`, exact: true }).click();
    await k1b.page.waitForURL((u) => u.pathname === `/adisyon/${s8.id}`, { timeout: 8000 });
    await settle(k1b.page);
    await (await bekletPenceresi(k1b.page)).getByRole('button', { name: 'Beklet', exact: true }).click();
    await satisaGec(k1b.page, s8.id);
    acilan.push(ekrandakiSatis(k1b.page));
    if (ekrandakiSatis(k1b.page) === k1Taslak) failures.push('perakende · beklet: ikinci kasanın yeni satışı öbür kasanın boş satışı oldu (iki kasa aynı satışa okutur)');
    if ((await a.call('kasa', 'GET', `/orders/${k1Taslak}`)).status !== 'acik') failures.push('perakende · beklet: öbür kasanın boş satışı kapandı');

    for (const [ad, k] of [['kasa', k1], ['ikinci kasa', k1b], ['müdür', k2]]) for (const p of beklenmeyen(k.problems)) failures.push(`perakende · beklet, ${ad}: ${p}`);
  } catch (e) {
    failures.push(`perakende · beklet · ${adim}: ${String(e?.message ?? e).split('\n')[0]}`);
    await k1.page.screenshot({ path: join(ROOT, 'e2e/out/perakende-beklet-iki-kasa-hata.png') }).catch(() => undefined);
    await k2.page.screenshot({ path: join(ROOT, 'e2e/out/perakende-beklet-iki-kasa-hata-2.png') }).catch(() => undefined);
  } finally {
    await k1.context.close();
    await k1b.context.close();
    await k2.context.close();
  }

  // Pencereler ve bekleyen satış öbür görünümlerde; dokunarak: beklet (adsız), yeni satışa okutma, geri çağır, devam et.
  // Başlık her durumda denetlenir (kısmen ödenmiş satış ve bekleyen satış birlikte dahil)
  const nakit = (await a.call('kasa', 'GET', '/bootstrap')).paymentMethods.find((m) => m.name === 'Cash');
  for (const viewport of ['kucuk-telefon', 'telefon', 'koyu-telefon', 'tablet', 'kucuk-pc', 'dokunmatik-pc', 'koyu']) {
    const g = await openContext(browser, viewport, a.tokens.kasa);
    const gor = async (ad, slug) => {
      await settle(g.page);
      for (const p of await basligiDenetle(g.page)) g.problems.push(`başlık: ${p}`);
      await denetle(g.page, [...g.problems], { viewport, role: 'kasa', ad: `@satis › ${ad}`, sinif: 'satis', slug: `satis-${slug}` });
      g.problems.length = 0;
    };
    let asama = 'beklet';
    try {
      for (const o of await bekletilenler(a)) await a.call('kasa', 'POST', `/orders/${o.id}/geri-cagir`, {});
      const s = await yeniSatis(3);
      await g.page.goto(`${server.base}/adisyon/${s.id}`, { waitUntil: 'domcontentloaded' });
      await settle(g.page);
      const pencere = await bekletPenceresi(g.page);
      await gor('beklet', 'beklet');
      await pencere.getByRole('button', { name: 'Beklet', exact: true }).click();
      await satisaGec(g.page, s.id);
      const yeni = ekrandakiSatis(g.page);
      acilan.push(yeni);
      await okuyucuHazir(g.page);
      await okut(g.page, KUMAS);
      await adetBekle(g.page, 'Linen Fabric', 1);
      asama = 'geri çağır';
      const liste = await bekleyenlerPenceresi(g.page, 1);
      await gor('bekleyenler', 'bekleyenler');
      await liste.getByRole('button', { name: `Geri çağır: Satış #${s.no}`, exact: true }).click();
      await g.page.waitForURL((u) => u.pathname === `/adisyon/${s.id}`, { timeout: 8000 });
      await adetBekle(g.page, 'Cotton Pillow', 3);
      await bekleyenGirisi(g.page, 1).waitFor({ timeout: 8000 });
      await gor('bekleyen var', 'bekleyen-var');
      asama = 'kısmen ödenmiş satış, bekleyen var';
      await a.call('kasa', 'POST', `/orders/${s.id}/payments`, { methodId: nakit.id, amount: 100_000 });
      await g.page.getByText('Kısmen ödendi', { exact: true }).waitFor({ timeout: 8000 });
      await gor('kısmen ödendi, bekleyen var', 'kismen-bekleyen-var');
      await a.call('kasa', 'POST', `/orders/${s.id}/payments`, { methodId: nakit.id, amount: s.total - 100_000 });
      asama = 'bekleyen satış';
      await g.page.goto(`${server.base}/adisyon/${yeni}`, { waitUntil: 'domcontentloaded' });
      await g.page.getByText('Bu satış bekliyor', { exact: true }).waitFor({ timeout: 8000 });
      await gor('bekliyor', 'bekliyor');
      await g.page.getByRole('button', { name: 'Satışa devam et', exact: true }).click();
      await g.page.getByRole('searchbox', { name: 'Ürün ara' }).waitFor({ timeout: 8000 });
      asama = 'boş liste';
      await bekleyenGirisi(g.page, 0).waitFor({ timeout: 8000 });
      // Başka akışların açık satışları da listededir (`yarim`): boş liste benzetimle
      await g.page.route('**/api/orders/bekleyenler', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }));
      const bos = await bekleyenlerPenceresi(g.page, 0);
      await bos.getByText('Bekleyen satış yok', { exact: true }).waitFor({ timeout: 5000 });
      await gor('bekleyen yok', 'bekleyen-yok');
    } catch (e) {
      failures.push(`perakende · ${viewport} · beklet · ${asama}: ${String(e?.message ?? e).split('\n')[0]}`);
      await g.page.screenshot({ path: join(ROOT, `e2e/out/perakende-beklet-hata-${viewport}.png`) }).catch(() => undefined);
    } finally {
      await g.context.close();
    }
  }

  // İngilizce seçili kasa, 320 px telefon: bekleyen satış, liste ve bekletme penceresi İngilizce, taşma yok; indirim, iptal
  // ve yeniden açma pencereleri ve yetkili onayı da (KS07)
  const en = await openContext(browser, 'kucuk-telefon', a.tokens.kasa, { dil: 'en' });
  try {
    for (const o of await bekletilenler(a)) await a.call('kasa', 'POST', `/orders/${o.id}/geri-cagir`, {});
    const s = await yeniSatis(1);
    await a.call('kasa', 'POST', `/orders/${s.id}/beklet`, { ad: 'blue jacket' });
    const denetleEn = async (kok, slug) => {
      await settle(en.page);
      const metin = await kok.innerText();
      if (TURKCE.test(metin)) en.problems.push(`İngilizcede Türkçe kaldı: ${metin.replace(/\s+/g, ' ').slice(0, 160)}`);
      await denetle(en.page, [...en.problems], { viewport: 'kucuk-telefon', role: 'kasa', ad: `İngilizce › ${slug}`, sinif: 'satis', slug: `en-satis-${slug}` });
      en.problems.length = 0;
    };
    await en.page.goto(`${server.base}/adisyon/${s.id}`, { waitUntil: 'domcontentloaded' });
    await en.page.getByText('This sale is on hold', { exact: true }).waitFor({ timeout: 8000 });
    await denetleEn(en.page.getByRole('status').filter({ hasText: 'This sale is on hold' }), 'bekliyor');
    // Ekrandaki satış listeye girmez: liste başka satışın ekranından. Bekletilmeden bırakılan satış (KP-15b'nin yanında
    // "Unfinished") yalnız açılır, ekrandaki satış bekletilmez
    const yarimKalan = await yeniSatis(1);
    const bosSatis = await a.call('kasa', 'POST', '/orders', { type: 'tezgah' });
    acilan.push(bosSatis.id);
    await en.page.goto(`${server.base}/adisyon/${bosSatis.id}`, { waitUntil: 'domcontentloaded' });
    const heldAc = async () => {
      await en.page.getByRole('button', { name: /^Held sales \(\d+\)$/ }).click();
      const d = en.page.getByRole('dialog', { name: 'Held sales' });
      await d.waitFor({ timeout: 5000 });
      return d;
    };
    const liste = await heldAc();
    await liste.getByRole('button', { name: `Recall: blue jacket #${s.no}`, exact: true }).waitFor({ timeout: 5000 });
    await denetleEn(liste.getByRole('list'), 'bekleyenler');
    await liste.locator(`[data-bekleyen="${yarimKalan.id}"]`).getByText('Unfinished', { exact: true }).waitFor({ timeout: 5000 });
    await liste.getByRole('button', { name: `Open unfinished sale: Sale #${yarimKalan.no}`, exact: true }).click();
    await en.page.waitForURL((u) => u.pathname === `/adisyon/${yarimKalan.id}`, { timeout: 8000 });
    await en.page.getByRole('searchbox', { name: 'Search products' }).waitFor({ timeout: 8000 });
    const l2 = await heldAc();
    if (await l2.locator(`[data-bekleyen="${yarimKalan.id}"]`).count()) failures.push('perakende · beklet, İngilizce: ekrandaki satış listede');
    if ((await a.call('kasa', 'GET', `/orders/${yarimKalan.id}`)).bekletme) failures.push('perakende · beklet, İngilizce: yarım kalan satış açılınca bekletildi');
    await en.page.keyboard.press('Escape');
    await en.page.goto(`${server.base}/adisyon/${s.id}`, { waitUntil: 'domcontentloaded' });
    await en.page.getByRole('button', { name: 'Resume sale', exact: true }).click();
    await en.page.getByRole('searchbox', { name: 'Search products' }).waitFor({ timeout: 8000 });
    await en.page.getByRole('button', { name: 'Actions', exact: true }).click();
    await en.page.getByRole('dialog', { name: 'Actions' }).getByRole('button', { name: /^Hold sale/ }).click();
    const pencere = en.page.getByRole('dialog', { name: 'Hold sale' });
    await pencere.waitFor({ timeout: 5000 });
    await denetleEn(pencere, 'beklet');

    // Yetkili onayı, indirim ve neden pencereleri İngilizce (KS07): satış indirimi (nedensiz uygulamanın iletisiyle),
    // satışı iptal penceresi (vazgeçilir), kapanmış satışı yeniden açmanın nedeni ve yetkili onayı (vazgeçilir)
    const islem = async (ad) => {
      await en.page.getByRole('button', { name: 'Actions', exact: true }).click();
      await en.page.getByRole('dialog', { name: 'Actions' }).getByRole('button', { name: ad }).click();
    };
    await en.page.keyboard.press('Escape');
    await pencere.waitFor({ state: 'detached', timeout: 5000 });
    await islem(/^Sale discount/);
    const indirim = en.page.getByRole('dialog', { name: 'Sale discount' });
    await indirim.waitFor({ timeout: 5000 });
    await denetleEn(indirim, 'indirim');
    await indirim.getByRole('button', { name: '5', exact: true }).click();
    await indirim.getByRole('button', { name: 'Apply', exact: true }).click();
    await indirim.getByText('Pick or type a reason', { exact: true }).waitFor({ timeout: 5000 });
    await denetleEn(indirim, 'indirim-neden');
    // Hazır neden yazılan yüzdeyi değiştirmez; değer boşken ayardaki yüzdeyi yazar. Yüzde işareti rakamın ardında
    const nedenler = indirim.getByRole('group', { name: 'Preset reasons' });
    const deger = async () => (await indirim.locator('output').first().innerText()).replace(/\s/g, '');
    await nedenler.getByRole('button', { name: 'Staff', exact: true }).click();
    if ((await deger()) !== '5%') failures.push(`perakende · indirim: hazır neden yazılan yüzdeyi değiştirdi (${await deger()})`);
    await indirim.getByRole('button', { name: 'Delete', exact: true }).click();
    await nedenler.getByRole('button', { name: /^Student \d+%$/ }).click();
    if (!/^[1-9]\d*%$/.test(await deger())) failures.push(`perakende · indirim: boş değerde hazır yüzde yazılmadı (${await deger()})`);
    await indirim.getByRole('button', { name: 'Cancel', exact: true }).click();
    await indirim.waitFor({ state: 'detached', timeout: 5000 });

    // Reddedilen işlemin nedeni İngilizce (KS09): kasiyerin sınırını (%10) aşan satış indirimi yetkili onayını açar; ileti
    // kişinin sınırıyla, şubenin dilinde (sunucunun yanıtındaki anahtardan). Vazgeçilir: indirim yazılmaz
    await islem(/^Sale discount/);
    const asan = en.page.getByRole('dialog', { name: 'Sale discount' });
    await asan.waitFor({ timeout: 5000 });
    await asan.getByRole('button', { name: '5', exact: true }).click();
    await asan.getByRole('button', { name: '0', exact: true }).click();
    await asan.getByRole('textbox', { name: 'Reason' }).fill('Staff');
    await asan.getByRole('button', { name: 'Apply', exact: true }).click();
    const sinir = en.page.getByRole('dialog', { name: 'Manager approval' });
    await sinir.getByText(/^Your discount limit is 10%; more needs a manager’s approval\. Ask a manager to enter their PIN$/).waitFor({ timeout: 8000 });
    // Pencereyi açan isteğin 403'ü (approval_required) beklenir: bir kez, yalnız bu uçta
    await settle(en.page);
    for (const b of [`istek 403: POST /api/orders/${s.id}/discount`, 'konsol: Failed to load resource: the server responded with a status of 403 (Forbidden)']) {
      const i = en.problems.indexOf(b);
      if (i >= 0) en.problems.splice(i, 1);
    }
    await denetleEn(sinir, 'indirim-siniri');
    await sinir.getByRole('button', { name: 'Cancel', exact: true }).click();
    await sinir.waitFor({ state: 'detached', timeout: 5000 });
    if (await asan.count()) {
      await asan.getByRole('button', { name: 'Cancel', exact: true }).click();
      await asan.waitFor({ state: 'detached', timeout: 5000 });
    }
    if ((await a.call('kasa', 'GET', `/orders/${s.id}`)).discountType) failures.push('perakende · beklet, İngilizce: vazgeçilen onayla indirim yazıldı');
    // Ürünleri yenile: menüsü panelden gelen kasada var, gelmeyende yok; sık basmanın iletisi İngilizce ve ürün sözüyle
    // (yanıtlar benzetimle: istek kasanın dışına çıkmaz)
    let yenilenir = false;
    await en.page.route('**/api/bootstrap', async (route) => {
      const yanit = await route.fetch();
      const govde = await yanit.json();
      await route.fulfill({ response: yanit, json: { ...govde, integrations: { ...govde.integrations, menuYenile: yenilenir } } });
    });
    await en.page.route('**/api/sync/menu/refresh', (route) => route.fulfill({ status: 429, contentType: 'application/json', body: JSON.stringify({ error: 'Menü az önce yenilendi; 12 saniye sonra yeniden deneyin', code: 'menu_yenile_sik' }) }));
    for (yenilenir of [false, true]) {
      await en.page.reload({ waitUntil: 'domcontentloaded' });
      await en.page.getByRole('searchbox', { name: 'Search products' }).waitFor({ timeout: 8000 });
      await en.page.getByRole('button', { name: 'Actions', exact: true }).click();
      const d = en.page.getByRole('dialog', { name: 'Actions' });
      await d.waitFor({ timeout: 5000 });
      const dugme = d.getByRole('button', { name: /^Refresh products/ });
      if ((await dugme.count()) !== (yenilenir ? 1 : 0)) failures.push(`perakende · İngilizce: Refresh products ${yenilenir ? 'yok' : 'menüsü bağlı olmayan kasada var'}`);
      if (!yenilenir) {
        await en.page.keyboard.press('Escape');
        await d.waitFor({ state: 'detached', timeout: 5000 });
        continue;
      }
      await denetleEn(d, 'islemler');
      await dugme.click();
      await en.page.getByText('Products were refreshed a moment ago; try again in 12 s', { exact: true }).first().waitFor({ timeout: 5000 });
    }
    await settle(en.page);
    en.problems.splice(0, en.problems.length, ...en.problems.filter((x) => !/menu\/refresh|status of 429/.test(x)));
    await en.page.unroute('**/api/sync/menu/refresh');
    await en.page.unroute('**/api/bootstrap');
    await islem(/^Cancel sale/);
    const iptal = en.page.getByRole('dialog', { name: 'Cancel sale' });
    await iptal.waitFor({ timeout: 5000 });
    await denetleEn(iptal, 'iptal');
    await iptal.getByRole('button', { name: 'Cancel', exact: true }).click();
    await iptal.waitFor({ state: 'detached', timeout: 5000 });
    const kapanan = await yeniSatis(1);
    await a.call('kasa', 'POST', `/orders/${kapanan.id}/payments`, { methodId: nakit.id, amount: kapanan.total });
    await en.page.goto(`${server.base}/adisyon/${kapanan.id}`, { waitUntil: 'domcontentloaded' });
    await islem(/^Reopen/);
    const yenidenAc = en.page.getByRole('dialog', { name: 'Reopen sale' });
    await yenidenAc.waitFor({ timeout: 5000 });
    await denetleEn(yenidenAc, 'yeniden-ac');
    await yenidenAc.getByRole('button', { name: 'Sale closed by mistake', exact: true }).click();
    await yenidenAc.getByRole('button', { name: 'Reopen', exact: true }).click();
    const onay = en.page.getByRole('dialog', { name: 'Manager approval' });
    await onay.waitFor({ timeout: 8000 });
    // Pencereyi açan isteğin 403'ü (approval_required) beklenir: bir kez, yalnız bu uçta
    await settle(en.page);
    const beklenen = [`istek 403: POST /api/orders/${kapanan.id}/reopen`, 'konsol: Failed to load resource: the server responded with a status of 403 (Forbidden)'];
    for (const b of beklenen) {
      const i = en.problems.indexOf(b);
      if (i >= 0) en.problems.splice(i, 1);
    }
    await denetleEn(onay, 'onay');
    await onay.getByRole('button', { name: 'Cancel', exact: true }).click();
    await onay.waitFor({ state: 'detached', timeout: 5000 });
    if ((await a.call('kasa', 'GET', `/orders/${kapanan.id}`)).status !== 'kapali') failures.push('perakende · beklet, İngilizce: vazgeçilen onay satışı açtı');
  } catch (e) {
    failures.push(`perakende · beklet, İngilizce: ${String(e?.message ?? e).split('\n')[0]}`);
    await en.page.screenshot({ path: join(ROOT, 'e2e/out/perakende-beklet-en-hata.png') }).catch(() => undefined);
  } finally {
    await en.context.close();
    // Temizlik: açık kalan satışlar iptal (kapanan ya da boş satışın kendiliğinden kapananı geçilir)
    for (const id of new Set(acilan)) {
      const o = await a.call('patron', 'GET', `/orders/${id}`);
      if (o.status === 'acik') await a.call('patron', 'POST', `/orders/${id}/cancel`, { reason: 'Tarama' });
    }
  }
}

/**
 * Yarım kalan satış gözden kaybolmaz: iki ürün okutulup başka ekrana gidilince "Satış" aynı satışa, aynı satırlarla döner;
 * ödemesi yarım kalmış satışta da; başka kişi girince de. Ödeme tamamlanınca "Yeni satış" yeni numaradır
 */
async function yarimSatisAkisi(browser, server, a, yastik, failures) {
  const { context, page, problems } = await openContext(browser, 'bilgisayar', a.tokens.kasa);
  const satirlar = page.locator('li[data-satir]');
  const satisaGit = async () => {
    await page.goto(`${server.base}/satis`, { waitUntil: 'domcontentloaded' });
    await page.waitForURL(/\/adisyon\//, { timeout: 8000 });
    await settle(page);
    return ekrandakiSatis(page);
  };
  let adim = 'iki ürün okut, Kasa, Satış';
  try {
    await page.goto(`${server.base}/satis`, { waitUntil: 'domcontentloaded' });
    await page.waitForURL(/\/adisyon\//, { timeout: 8000 });
    await settle(page);
    const id = ekrandakiSatis(page);
    await until(() => page.evaluate(() => document.documentElement.dataset.okuyucu === 'acik'), 8000, 'okuyucu dinleyicisi kurulmadı');
    await page.getByRole('heading', { level: 1 }).click();
    await page.waitForTimeout(300);
    for (const k of ['6001234500012', '6001234500029']) await okut(page, k);
    await until(async () => (await satirlar.count()) === 2, 8000, 'iki ürün eklenmedi');
    const ray = page.locator('nav.lp-rail');
    await ray.locator('a[href="/kasa"]').first().click({ timeout: 5000 });
    await page.waitForURL((u) => u.pathname === '/kasa', { timeout: 8000 });
    await ray.locator('a[href="/satis"]').first().click({ timeout: 5000 });
    await page.waitForURL(/\/adisyon\//, { timeout: 8000 });
    if (ekrandakiSatis(page) !== id) failures.push('perakende · yarım satış: "Satış" okutulan satışa dönmedi');
    await until(async () => (await satirlar.count()) === 2, 8000, 'dönülen satışın satırları yok');

    adim = 'ödemesi yarım kalan satış';
    const cash = (await a.call('kasa', 'GET', '/bootstrap')).paymentMethods.find((m) => m.name === 'Cash');
    const o = await a.call('kasa', 'GET', `/orders/${id}`);
    await a.call('kasa', 'POST', `/orders/${id}/payments`, { methodId: cash.id, amount: 100_000 });
    if ((await satisaGit()) !== id) failures.push('perakende · yarım satış: ödemesi yarım kalan satışa dönülmedi');

    adim = 'başka kişi girince';
    // Aynı cihaz, öbür kişinin oturumu: kasiyer kasayı bıraktı, müdür sürdürüyor
    await context.addInitScript((t) => localStorage.setItem('asilpos.token', t), a.tokens.mudur);
    if ((await satisaGit()) !== id) failures.push('perakende · yarım satış: başka kişi girince satışa dönülmedi');

    adim = 'ödenince yeni satış';
    await a.call('kasa', 'POST', `/orders/${id}/payments`, { methodId: cash.id, amount: o.total - 100_000 });
    const yeni = await satisaGit();
    if (yeni === id) failures.push('perakende · yarım satış: kapanan satışa dönüldü');
    if ((await satirlar.count()) !== 0) failures.push('perakende · yarım satış: yeni satış boş değil');
    for (const p of problems) failures.push(`perakende · yarım satış: ${p}`);
  } catch (e) {
    failures.push(`perakende · yarım satış · ${adim}: ${String(e?.message ?? e).split('\n')[0]}`);
    await page.screenshot({ path: join(ROOT, 'e2e/out/perakende-yarim-satis-hata.png') }).catch(() => undefined);
  } finally {
    await context.close();
  }
}

/**
 * Ödeme penceresinde kalmaması gereken Türkçe (KS08): Türkçe harf ya da ödemenin Türkçe sözcükleri (shared/dil/tr.ts `odeme.*`)
 */
const ODEME_TURKCE = /[çğıöşüÇĞİÖŞÜ]|(?<![\p{L}\d])(?:tutar|kalan\p{L}*|kalem\p{L}*|seç\p{L}*|verilen|tam|nakit|kart|eksik|al|alındı|alınan|toplam|ödenen|adet|adedi|iptal\p{L}*|neden|tür\p{L}*|hesap|müşteri|sınır|yaz|pay\p{L}*ları)(?![\p{L}\d])/iu;
/**
 * Ödeme penceresinin içindeki ortak bileşenlerin metni (pencerenin Kapat'ı, adet seçicinin Azalt ve Artır'ı, sorunun
 * Vazgeç'i, boş alan iletisi ve zorunlu alanın "zorunlu" ipucu, src/components/ui/Field.tsx `requiredHint`): ortak
 * bileşenlerin çevirisi ayrı iştir (KS07), burada bilerek sorun sayılmaz
 */
const ORTAK_BILESEN = new Set(['Kapat', 'Azalt', 'Artır', 'Kaldır', 'Vazgeç', 'Bu alan boş bırakılamaz', 'zorunlu']);

/**
 * Ödeme penceresi İngilizce (KS08; KP-32/3): dil seçimi olmayan kasa şubenin dilinde (İngilizce) açılır. Satışın ödeme
 * penceresinde tutar, kalem seçimi, kalandan fazla tutar, kart (kısmi, kodlu; bildirimi, alınan ödemeler ve iptal sorusu),
 * nakit (eksik, para üstü, kısmi ödemenin sonucu) ve M-Pesa (kodlu, satışı kapatır; sonuç ekranı) taranır: görünen metinde,
 * ekran okuyucu metninde, erişilebilir adlarda, ipuçlarında ve yer tutucularda Türkçe harf ya da ödemenin Türkçe sözcükleri
 * yok. Ödeme istekleri bugünkü gövdeyle gider (alanlar ve tutarlar). Bilgisayar ve 320 px telefon; taşma, kırpılma ve 44 px
 * kuralı `denetle`'den
 */
async function odemeIngilizce(browser, server, a, { yastik, nevresim }, failures, denetle) {
  for (const [sira, viewport] of ['bilgisayar', 'kucuk-telefon'].entries()) {
    const { context, page, problems } = await openContext(browser, viewport, a.tokens.kasa, {});
    const where = `perakende · ${viewport} · ödeme İngilizce`;
    let adim = 'satış';
    let satis = null;
    /** Ödeme isteklerinin gövdeleri (sırayla) */
    const govdeler = [];
    page.on('request', (r) => {
      if (r.method() === 'POST' && /\/api\/orders\/[^/]+\/payments$/.test(new URL(r.url()).pathname)) govdeler.push(r.postDataJSON());
    });
    const tara = async (kok, slug) => {
      await settle(page);
      const metinler = await kok.evaluate((el) => {
        const out = [];
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        for (let n = walker.nextNode(); n; n = walker.nextNode()) out.push(n.nodeValue ?? '');
        for (const e of [el, ...el.querySelectorAll('[aria-label], [title], [placeholder]')]) out.push(e.getAttribute('aria-label') ?? '', e.getAttribute('title') ?? '', e.getAttribute('placeholder') ?? '');
        return out.map((x) => x.trim()).filter(Boolean);
      });
      const turkce = [...new Set(metinler.filter((x) => !ORTAK_BILESEN.has(x) && ODEME_TURKCE.test(x)))];
      if (turkce.length) problems.push(`İngilizcede Türkçe kaldı: ${turkce.slice(0, 8).join(' | ')}`);
      await denetle(page, [...problems], { viewport, role: 'kasa', ad: `İngilizce › ödeme › ${slug}`, sinif: 'satis', slug: `en-odeme-${slug}` });
      problems.length = 0;
    };
    // Ödeme penceresinde tuşlar elle yazılır gibi: tuşlar arası okuyucunun kopma süresinden (KOPMA_MS, 50 ms) uzun. Yavaş
    // makinede 30 ms'lik iki yazım arka arkaya gelince "50004000" barkod okutması sayılıp yutuluyordu (CI, bilgisayar)
    const ELLE_MS = 70;
    try {
      satis = await a.call('kasa', 'POST', '/orders', { type: 'tezgah' });
      // KES 1,890 × 2 + KES 12,490 = KES 16,270
      await a.call('kasa', 'POST', `/orders/${satis.id}/items`, { items: [{ productId: yastik.id, qty: 2 }, { productId: nevresim.id, qty: 1 }] });
      await page.goto(`${server.base}/adisyon/${satis.id}`, { waitUntil: 'domcontentloaded' });
      await settle(page);

      adim = 'pencere';
      await page.getByRole('button', { name: 'Take payment', exact: true }).first().click({ timeout: 8000 });
      const d = page.getByRole('dialog', { name: /^Payment · #\d+$/ });
      await d.waitFor({ timeout: 5000 });
      await d.getByText('Total KES 16,270', { exact: true }).waitFor({ timeout: 5000 });
      await d.getByRole('button', { name: 'Choose a payment type', exact: true }).waitFor({ timeout: 5000 });
      await tara(d, 'acilis');

      adim = 'kalem seçimi';
      await d.getByRole('group', { name: 'Pay by' }).getByRole('button', { name: 'Select items', exact: true }).click();
      await d.getByRole('button', { name: 'Select the items to pay', exact: true }).waitFor({ timeout: 5000 });
      await d.getByRole('button', { name: /^Cotton Pillow/ }).first().click();
      await d.getByRole('group', { name: 'Quantity of Cotton Pillow' }).waitFor({ timeout: 5000 });
      await d.getByRole('button', { name: 'Choose a payment type', exact: true }).waitFor({ timeout: 5000 });
      await tara(d, 'kalem');
      await d.getByRole('group', { name: 'Pay by' }).getByRole('button', { name: 'Amount', exact: true }).click();

      adim = 'kalandan fazla';
      await d.getByRole('button', { name: /^Amount to take: / }).click();
      await page.keyboard.type('99999', { delay: ELLE_MS });
      await d.getByRole('alert').filter({ hasText: 'More than what’s left: at most KES 16,270 can be taken' }).waitFor({ timeout: 5000 });
      await tara(d, 'fazla');
      await d.getByRole('button', { name: 'Half', exact: true }).click();

      adim = 'kart (kısmi, kodlu)';
      await d.getByRole('button', { name: 'Card', exact: true }).click();
      await d.getByRole('button', { name: 'Enter the transaction code', exact: true }).waitFor({ timeout: 5000 });
      await d.getByRole('textbox', { name: 'Transaction code' }).fill(`KS08-CRD-${sira}`);
      const kartAl = d.getByRole('button', { name: 'Take KES 8,135 · Card', exact: true });
      await kartAl.waitFor({ timeout: 5000 });
      await tara(d, 'kart');
      await kartAl.click();
      const bildirim = page.getByText('KES 8,135 received · Card', { exact: true }).first();
      await bildirim.waitFor({ timeout: 8000 });
      await d.getByText('Payments received', { exact: true }).waitFor({ timeout: 5000 });
      await d.getByText('Total KES 16,270 · paid KES 8,135', { exact: true }).waitFor({ timeout: 5000 });
      await tara(d, 'alinan');

      adim = 'ödeme iptali sorusu';
      await d.getByRole('button', { name: 'Cancel payment', exact: true }).first().click();
      const soru = page.getByRole('dialog', { name: 'Payment cancellation' });
      await soru.getByText('Card · KES 8,135. The cancellation is recorded in the audit log', { exact: true }).waitFor({ timeout: 5000 });
      await soru.getByPlaceholder('E.g. wrong amount entered').waitFor({ timeout: 5000 });
      await tara(soru, 'iptal');
      await page.keyboard.press('Escape');
      await soru.waitFor({ state: 'detached', timeout: 5000 });

      adim = 'nakit (eksik, para üstü)';
      await d.getByRole('button', { name: /^Amount to take: / }).click();
      await page.keyboard.type('5000', { delay: ELLE_MS });
      await d.getByRole('button', { name: 'Cash', exact: true }).click();
      await d.getByRole('button', { name: 'Cash given: 0', exact: true }).waitFor({ timeout: 5000 });
      await d.getByRole('button', { name: 'Exact', exact: true }).waitFor({ timeout: 5000 });
      await page.keyboard.type('4000', { delay: ELLE_MS });
      await d.getByText('Short KES 1,000', { exact: true }).waitFor({ timeout: 5000 });
      await tara(d, 'nakit-eksik');
      await d.getByRole('button', { name: 'Cash given: 4000', exact: true }).click();
      await page.keyboard.press('Delete');
      await page.keyboard.type('6000', { delay: ELLE_MS });
      await d.getByText('Change KES 1,000', { exact: true }).waitFor({ timeout: 5000 });
      await tara(d, 'nakit');
      await d.getByRole('button', { name: 'Take KES 5,000 · Cash', exact: true }).click();
      const kismi = page.getByRole('dialog', { name: 'Payment received' });
      await kismi.getByText('KES 1,000', { exact: true }).waitFor({ timeout: 8000 });
      await tara(kismi, 'nakit-sonuc');
      await kismi.getByRole('button', { name: 'Take the rest', exact: true }).click();

      adim = 'M-Pesa (satışı kapatır)';
      await d.getByRole('button', { name: 'M-Pesa', exact: true }).click();
      const kod = d.getByRole('textbox', { name: 'M-Pesa code' });
      await until(() => kod.evaluate((el) => el === document.activeElement), 3000, 'odak M-Pesa kodu alanına gelmedi');
      await d.getByRole('button', { name: 'Enter the transaction code', exact: true }).waitFor({ timeout: 5000 });
      await tara(d, 'mpesa');
      await kod.fill(`KSPAY08MP${sira}`);
      await d.getByRole('button', { name: 'Take KES 3,135 · M-Pesa', exact: true }).click();
      const sonuc = page.getByRole('dialog', { name: 'Sale closed' });
      await sonuc.waitFor({ timeout: 8000 });
      await tara(sonuc, 'mpesa-sonuc');

      adim = 'istek gövdeleri';
      const o = await a.call('kasa', 'GET', `/orders/${satis.id}`);
      if (o.status !== 'kapali') failures.push(`${where}: satış kapanmadı (${o.status})`);
      // Alanlar, tutar, verilen, bahşiş ve kod; nakitte kod sorulmaz, gövdede `reference` yok
      const KODLU = 'amount,given,items,methodId,reference,requestId,tip';
      const ozet = govdeler.map((g) => `${Object.keys(g).sort().join(',')}|${g.amount}|${g.given}|${g.items}|${g.tip}|${g.reference ?? ''}`);
      const beklenen = [`${KODLU}|813500|null|null|0|KS08-CRD-${sira}`, 'amount,given,items,methodId,requestId,tip|500000|600000|null|0|', `${KODLU}|313500|null|null|0|KSPAY08MP${sira}`];
      if (ozet.join(' ; ') !== beklenen.join(' ; ')) failures.push(`${where}: ödeme istekleri bugünkü gövdeyle gitmedi: ${ozet.join(' ; ')}`);
      for (const p of problems) failures.push(`${where}: ${p}`);
    } catch (e) {
      failures.push(`${where} · ${adim}: ${String(e?.message ?? e).split('\n')[0]}`);
      await page.screenshot({ path: join(ROOT, `e2e/out/perakende-en-odeme-hata-${viewport}.png`) }).catch(() => undefined);
    } finally {
      await context.close();
      if (satis) {
        const o = await a.call('patron', 'GET', `/orders/${satis.id}`);
        if (o.status === 'acik') await a.call('patron', 'POST', `/orders/${satis.id}/cancel`, { reason: 'Tarama' }).catch(() => undefined);
      }
    }
  }
}

/**
 * 320 px telefonda sunucu araması (KP-15a), iki dilde (cihazda Türkçe seçili ve seçimsiz cihaz, şubenin dili İngilizce):
 * uzun adlı ve nitelikli ürünün sonucu açılır kutunun içinde kalır; fiyat görünür, liste içten yatay taşmaz (belge
 * düzeyindeki taşma denetimi bunu görmez). KS37: her sonucun özeti (nitelik · stok kodu · barkod) kısaltılmaz ve satırın
 * içinde kalır; "daha fazla" satırı (`perakende.dahaFazla`) görünür, kesilmez, kutunun içinde kalır. Sonuç bölümünün
 * görünür başlığı ve sayısı yok (liste adı yalnız erişilebilir ad, `perakende.sonuclar`); "daha fazla" durumu için arama
 * yanıtının `more` alanı tarayıcıda açılır (tohumda 20'den çok eşleşen arama yok; çizim yalnız bu alana bakar)
 */
async function aramaDarEkranda(browser, server, a, failures) {
  const diller = [
    { ad: 'Türkçe', secenek: { dil: 'tr' }, ara: 'Ürün ara', liste: 'Arama sonuçları', dahaFazla: 'Daha fazlası var: aramayı daraltın' },
    { ad: 'İngilizce', secenek: {}, ara: 'Search products', liste: 'Search results', dahaFazla: 'More results: narrow the search' },
  ];
  for (const d of diller) {
    const { context, page } = await openContext(browser, 'kucuk-telefon', a.tokens.kasa, d.secenek);
    const where = `perakende · kucuk-telefon · ${d.ad} · arama sonucu`;
    try {
      await page.route('**/api/urunler/ara?**', async (route) => {
        const yanit = await route.fetch();
        await route.fulfill({ response: yanit, json: { ...(await yanit.json()), more: true } });
      });
      await page.goto(`${server.base}/satis`, { waitUntil: 'domcontentloaded' });
      await settle(page);
      await page.waitForURL(/\/adisyon\//, { timeout: 8000 });
      const arama = page.getByRole('searchbox', { name: d.ara });
      await arama.click();
      await page.keyboard.type('towel', { delay: 120 });
      const liste = page.getByRole('list', { name: d.liste });
      await liste.getByRole('button', { name: /Egyptian Cotton Bath Towel/ }).first().waitFor({ timeout: 8000 });
      const dahaFazla = page.getByText(d.dahaFazla, { exact: true });
      await dahaFazla.waitFor({ timeout: 5000 });
      await dahaFazla.scrollIntoViewIfNeeded();
      const olcu = await liste.evaluate((ul, metin) => {
        const kutu = ul.parentElement.getBoundingClientRect();
        const tasan = [...ul.querySelectorAll('button')].filter((b) => b.getBoundingClientRect().right > kutu.right + 1).length;
        const fiyat = [...ul.querySelectorAll('button > span:last-child')].map((x) => x.getBoundingClientRect()).filter((r) => r.right > kutu.right + 1 || r.left < kutu.left - 1).length;
        const kaydir = [ul, ul.parentElement].filter((el) => el.scrollWidth > el.clientWidth + 1).length;
        // Özet: düğmenin ilk kutusunun ikinci satırı (AramaSonucSatiri)
        const ozetler = [...ul.querySelectorAll('button')].map((b) => [b, b.querySelector(':scope > span:first-child > span:nth-child(2)')]).filter(([, o]) => o);
        const kesikOzet = ozetler.filter(([, o]) => o.scrollWidth > o.clientWidth + 1 || getComputedStyle(o).textOverflow === 'ellipsis').map(([, o]) => o.textContent);
        const disariOzet = ozetler.filter(([b, o]) => o.getBoundingClientRect().right > b.getBoundingClientRect().right + 1 || o.getBoundingClientRect().bottom > b.getBoundingClientRect().bottom + 1).map(([, o]) => o.textContent);
        const p = [...ul.parentElement.querySelectorAll(':scope > p')].find((x) => x.textContent === metin);
        let fazla = 'yok';
        if (p) {
          const r = p.getBoundingClientRect();
          const st = getComputedStyle(p);
          fazla = {
            gorunmez: r.width === 0 || r.height === 0 || st.visibility === 'hidden',
            kesik: p.scrollWidth > p.clientWidth + 1 || st.textOverflow === 'ellipsis',
            disari: r.right > kutu.right + 1 || r.left < kutu.left - 1 || r.bottom > kutu.bottom + 1 || r.top < kutu.top - 1,
          };
        }
        return { tasan, fiyat, kaydir, ozet: ozetler.length, kesikOzet, disariOzet, fazla };
      }, d.dahaFazla);
      if (olcu.tasan || olcu.fiyat || olcu.kaydir) failures.push(`${where}: sonuç kutudan taşıyor (taşan düğme ${olcu.tasan}, görünmeyen fiyat ${olcu.fiyat}, yatay kayan kapsayıcı ${olcu.kaydir})`);
      if (!olcu.ozet) failures.push(`${where}: hiçbir sonuçta ürün özeti yok`);
      for (const m of olcu.kesikOzet) failures.push(`${where}: ürün özeti kısaltılmış (${m})`);
      for (const m of olcu.disariOzet) failures.push(`${where}: ürün özeti satırın dışına taşıyor (${m})`);
      if (olcu.fazla === 'yok') failures.push(`${where}: "${d.dahaFazla}" satırı sonuç kutusunda yok`);
      else {
        if (olcu.fazla.gorunmez) failures.push(`${where}: "${d.dahaFazla}" satırı görünmüyor`);
        if (olcu.fazla.kesik) failures.push(`${where}: "${d.dahaFazla}" satırı kesilmiş`);
        if (olcu.fazla.disari) failures.push(`${where}: "${d.dahaFazla}" satırı kutunun dışına taşıyor`);
      }
      await arama.fill('');
    } catch (e) {
      failures.push(`${where}: ${String(e?.message ?? e).split('\n')[0]}`);
      await page.screenshot({ path: join(ROOT, `e2e/out/perakende-arama-dar-hata-${d.ad === 'Türkçe' ? 'tr' : 'en'}.png`) }).catch(() => undefined);
    } finally {
      await context.close();
    }
  }
}

/**
 * "Ürün bul"da stok adedi (KS35; sahibin kararı S-03): seçimsiz cihaz (şubenin dili İngilizce), 320 px telefon ve
 * bilgisayar. Aramada yastığın satırı fiyatın altında "On hand: n" gösterir; n Yönetim › Stok'un bakiyesi (aynı kaynak).
 * Ayar kapalıyken (`PUT /urunler/stok-adedi`) aynı arama adetsiz ve yanıtta `stock` yok; ayar geri açılır. Her adımda
 * Türkçe yok, taşma ve 44 px kuralı. Sonuç satırının ürün özeti (nitelik · stok kodu · barkod) 320 px'te de kısaltılmaz,
 * sığmazsa alt satıra iner (KS37; KS35'te `title`'sız kısaltılıyordu ve "BİLİNEN" diye ayrı yazılıyordu): özetin tamamı
 * satırın içinde görünür, kesilen etiket `denetle`'de sorun sayılır
 */
async function stokAdediAkisi(browser, server, a, yastik, failures, denetle) {
  for (const viewport of ['kucuk-telefon', 'bilgisayar']) {
    const { context, page, problems } = await openContext(browser, viewport, a.tokens.kasa, {});
    const where = `perakende · ${viewport} · stok adedi`;
    /**
     * Ürün özetinin tamamı görünür (KS37): metni yastığın niteliği, stok kodu ve barkodu; kendi kutusunda kısaltılmaz ve
     * satırın düğmesinin dışına taşmaz
     */
    const ozetTam = async (liste, ad) => {
      const o = await liste
        .getByRole('button', { name: /Cotton Pillow/ })
        .first()
        .evaluate((b) => {
          const s = b.querySelector(':scope > span:first-child > span:nth-child(2)');
          if (!s) return null;
          const r = s.getBoundingClientRect();
          const d = b.getBoundingClientRect();
          return { metin: s.textContent, kesik: s.scrollWidth > s.clientWidth + 1 || getComputedStyle(s).textOverflow === 'ellipsis', disari: r.right > d.right + 1 || r.bottom > d.bottom + 1 };
        });
      if (!o) failures.push(`${where} · ${ad}: ürün özeti yok`);
      else {
        if (o.metin !== 'White · 50x70 · PIL-WHT-5070 · 6001234500012') failures.push(`${where} · ${ad}: ürün özeti eksik ya da farklı (${o.metin})`);
        if (o.kesik) failures.push(`${where} · ${ad}: ürün özeti kısaltılmış (${o.metin})`);
        if (o.disari) failures.push(`${where} · ${ad}: ürün özeti satırın dışına taşıyor`);
      }
    };
    let adim = 'satış';
    /** Arama yanıtlarının `stock` alanı (sırayla) */
    const yanitlar = [];
    page.on('response', async (r) => {
      if (new URL(r.url()).pathname !== '/api/urunler/ara') return;
      yanitlar.push(await r.json().then((j) => j.stock ?? null, () => 'okunamadı'));
    });
    try {
      const bakiye = (await a.call('patron', 'GET', '/stock?q=Cotton%20Pillow')).satirlar?.find((r) => r.productId === yastik.id)?.qty;
      if (typeof bakiye !== 'number') throw new Error(`yastığın bakiyesi okunamadı (${bakiye})`);
      const satis = await a.call('kasa', 'POST', '/orders', { type: 'tezgah' });
      await page.goto(`${server.base}/adisyon/${satis.id}`, { waitUntil: 'domcontentloaded' });
      await settle(page);
      const arama = page.getByRole('searchbox', { name: 'Search products' });
      const liste = page.getByRole('list', { name: 'Search results' });
      const ara = async () => {
        await arama.fill('');
        await arama.click();
        await page.keyboard.type('pillow', { delay: 60 });
        await liste.getByRole('button', { name: /Cotton Pillow/ }).first().waitFor({ timeout: 8000 });
        await settle(page);
      };

      adim = 'adet görünür';
      await ara();
      const satir = liste.getByRole('button', { name: /Cotton Pillow/ }).first();
      const metin = (await satir.innerText()).replace(/\s+/g, ' ');
      const beklenen = `On hand: ${bakiye < 0 ? `−${-bakiye}` : bakiye}`;
      if (!metin.includes(beklenen)) failures.push(`${where}: satırda "${beklenen}" yok (${metin})`);
      if (/[çğıöşüÇĞİÖŞÜ]|Stok/.test(metin)) failures.push(`${where}: İngilizcede Türkçe kaldı: ${metin}`);
      if (yanitlar.at(-1)?.[yastik.id] !== bakiye) failures.push(`${where}: yanıtın adedi ${JSON.stringify(yanitlar.at(-1))}, bakiye ${bakiye}`);
      await ozetTam(liste, 'açık');
      await denetle(page, [...problems], { viewport, role: 'kasa', ad: 'İngilizce › stok adedi › açık', sinif: 'satis', slug: 'en-stok-adedi' });
      problems.length = 0;

      adim = 'ayar kapalı';
      await a.call('patron', 'PUT', '/urunler/stok-adedi', { goster: false });
      await ara();
      const kapali = (await liste.innerText()).replace(/\s+/g, ' ');
      if (/On hand/.test(kapali)) failures.push(`${where}: ayar kapalıyken adet görünüyor (${kapali.slice(0, 120)})`);
      if (yanitlar.at(-1) !== null) failures.push(`${where}: ayar kapalıyken yanıtta stock var (${JSON.stringify(yanitlar.at(-1))})`);
      await ozetTam(liste, 'kapalı');
      await denetle(page, [...problems], { viewport, role: 'kasa', ad: 'İngilizce › stok adedi › kapalı', sinif: 'satis', slug: 'en-stok-adedi-kapali' });
      problems.length = 0;
      await arama.fill('');
      await a.call('patron', 'POST', `/orders/${satis.id}/cancel`, { reason: 'Tarama' }).catch(() => undefined);
    } catch (e) {
      failures.push(`${where} · ${adim}: ${String(e?.message ?? e).split('\n')[0]}`);
      await page.screenshot({ path: join(ROOT, `e2e/out/perakende-stok-adedi-hata-${viewport}.png`) }).catch(() => undefined);
    } finally {
      await a.call('patron', 'PUT', '/urunler/stok-adedi', { goster: true }).catch(() => undefined);
      await context.close();
    }
  }
}

/**
 * Mağaza stoğu uyarısı ve kasadan depo transferi (docs/03 §4l "Kasadan depo transferi"): İngilizce 320 px telefonda Hayır,
 * Türkçe dokunmatik kasada müdür PIN'iyle transfer. Yastığın deposunda mal vardır (#3, #4). Pencere açıkken okutulan kod
 * sıraya girer; Hayır'dan sonra satış sürer ve aynı ürün pencereyle yeniden sorulmaz; transferde toplam değişmez
 */
async function stokUyarisiAkisi(browser, server, a, yastik, failures, denetle) {
  const YASTIK = '6001234500012';
  const KUMAS = '6001234500029';
  const metinler = {
    en: { baslik: 'Transfer from the stockroom?', hayir: 'No', evet: /^Transfer 1$/, uyari: /Not enough in the store/, aktar: 'Transfer', onay: 'Manager approval', onayla: 'Approve', oldu: /transferred to the store/, sirada: /1 scan/ },
    tr: { baslik: 'Depodan transfer edilsin mi?', hayir: 'Hayır', evet: /^1 adet aktar$/, uyari: /Mağazada yetmiyor/, aktar: 'Depodan aktar', onay: 'Yetkili onayı', onayla: 'Onayla', oldu: /depodan Mağaza’ya aktarıldı/, sirada: /1 okutma/ },
  };
  const adet = async (q) => (await a.call('patron', 'GET', `/stock?q=PIL-WHT-5070${q}`)).satirlar?.[0]?.qty ?? 0;
  // Transfer seviye 4 konuşan panel ve panelden gelmiş ürün ister; sahte panel 3 konuşur, yastık kasanın kendi ürünüdür:
  // ikisi de bu akış boyunca kasanın dosyasında değişir, sonda geri alınır
  const kur = (acik) => {
    const sqlite = new Database(join(server.dataDir, 'lafpos.db'));
    try {
      sqlite.prepare('UPDATE products SET ext_source = ?, ext_id = ? WHERE id = ?').run(acik ? 'panel' : null, acik ? 'r101' : null, yastik.id);
      sqlite.prepare("UPDATE sync_state SET value = json_set(value, '$.panelV', ?) WHERE key = 'stok.belgeler'").run(acik ? 4 : 3);
    } finally {
      sqlite.close();
    }
  };
  kur(true);
  for (const [viewport, dil] of [['kucuk-telefon', 'en'], ['dokunmatik-pc', 'tr']]) {
    const m = metinler[dil];
    const { context, page, problems } = await openContext(browser, viewport, a.tokens.kasa, { dil });
    const where = `perakende · ${viewport} · ${dil} · stok uyarısı`;
    let adim = 'satış';
    let satis = null;
    const tara = async (slug) => {
      await settle(page);
      await denetle(page, problems.filter((x) => !/403/.test(x)), { viewport, role: 'kasa', ad: `stok uyarısı › ${slug}`, sinif: 'satis', slug: `${dil}-stok-uyarisi-${slug}` });
      problems.length = 0;
    };
    try {
      const [magaza, depo] = [await adet('&depo=magaza'), await adet(`&depo=${DEPO.id}`)];
      if (depo < 1) throw new Error(`depoda yastık yok (${depo})`);
      satis = await a.call('kasa', 'POST', '/orders', { type: 'tezgah' });
      if (magaza > 0) await a.call('kasa', 'POST', `/orders/${satis.id}/items`, { items: [{ productId: yastik.id, qty: magaza }] });
      await page.goto(`${server.base}/adisyon/${satis.id}`, { waitUntil: 'domcontentloaded' });
      await settle(page);
      const pencere = page.getByRole('dialog', { name: m.baslik, exact: true });
      const satilan = async () => (await a.call('kasa', 'GET', `/orders/${satis.id}`)).items.filter((i) => !i.voided).reduce((n, i) => n + i.qty, 0);

      adim = 'soru';
      await okut(page, YASTIK);
      await pencere.waitFor({ timeout: 8000 });
      await tara('soru');
      await okut(page, KUMAS);
      await pencere.getByText(m.sirada).waitFor({ timeout: 5000 });

      adim = 'hayır';
      await pencere.getByRole('button', { name: m.hayir, exact: true }).click();
      await pencere.waitFor({ state: 'detached', timeout: 5000 });
      await until(async () => (await satilan()) === Math.max(0, magaza) + 2, 10_000, 'sıradaki ürün eklenmedi');

      adim = 'yeniden sorulmaz';
      await okut(page, YASTIK);
      const uyari = page.getByText(m.uyari).first();
      await uyari.waitFor({ timeout: 8000 });
      if (await pencere.count()) failures.push(`${where}: Hayır denen ürün yeniden pencereyle soruldu`);
      await tara('uyari');

      if (dil === 'tr') {
        adim = 'transfer';
        await page.getByRole('button', { name: m.aktar, exact: true }).click();
        await pencere.waitFor({ timeout: 8000 });
        const azalt = pencere.getByRole('button', { name: /azalt/i });
        for (let i = 0; i < 5 && !(await pencere.getByRole('button', { name: m.evet }).count()); i++) await azalt.click();
        await pencere.getByRole('button', { name: m.evet }).click();
        const onay = page.getByRole('dialog', { name: m.onay, exact: true });
        await onay.waitFor({ timeout: 8000 });
        await tara('onay');
        for (const d of PINS.mudur) await onay.getByRole('button', { name: d, exact: true }).click();
        await onay.getByRole('button', { name: m.onayla, exact: true }).click();
        await page.getByText(m.oldu).first().waitFor({ timeout: 8000 });
        const son = [await adet('&depo=magaza'), await adet(`&depo=${DEPO.id}`)];
        if (son[0] !== magaza + 1 || son[1] !== depo - 1) failures.push(`${where}: transferden sonra Mağaza ve depo ${JSON.stringify(son)} (önce ${JSON.stringify([magaza, depo])})`);
      }
    } catch (e) {
      failures.push(`${where} · ${adim}: ${String(e?.message ?? e).split('\n')[0]}`);
      await page.screenshot({ path: join(process.env.E2E_OUT ?? 'e2e/out', `hata-stok-uyarisi-${dil}.png`) }).catch(() => {});
    } finally {
      if (satis) await a.call('patron', 'POST', `/orders/${satis.id}/cancel`, { reason: 'Tarama' }).catch(() => undefined);
      await context.close();
    }
  }
  kur(false);
}

/**
 * Ürünün son bilinen yeri (docs/03 §4e `raf`). Yer panelden gelir, kasada girilmez: burada kasanın dosyasına yazılır ve sonunda
 * boşaltılır. Yastık 120 harflik, uzun adlı havlu kısa yer taşır, kumaşın yeri yok. Dört ekranda (320 px telefon, tablet, yatay
 * tablet, koyu bilgisayar; ikisi İngilizce, ikisi Türkçe): yer özetin altında ve kesilmeden, fiyat yersiz satırdakiyle aynı
 * hizada ve satırın içinde, dokunma alanı en az 44 px, dokununca ürün eklenir ve odak aramada kalır; okutulan satırın
 * penceresinde de yazar. Etiket aramasında ve Yönetim › Stok'un ürün penceresinde de görünür. Ortak denetim (`denetle`) yastık
 * tek sonuçken koşar: uzun ürün adı dar ekranda yerden bağımsız olarak kısalır (AramaSonucSatiri)
 */
async function sonYeriAkisi(browser, server, a, failures, denetle) {
  const YASTIK = { ad: 'Cotton Pillow', kod: '6001234500012', yer: 'Shelf 12 upper row, beside the fitting rooms · Back room: R1, R4, R7, R12 · Upstairs store: A2, A3, B1, B2, B3, C1, C12…' };
  const HAVLU = { ad: 'Egyptian Cotton Bath Towel Extra Large Charcoal', kod: '6001234500036', yer: 'Shelf 3 · Back room: R1, R4' };
  const KUMAS = { ad: 'Linen Fabric', kod: '6001234500029' };
  const yaz = (yerler) => {
    const sqlite = new Database(join(server.dataDir, 'lafpos.db'));
    try {
      const st = sqlite.prepare('UPDATE products SET shelf_text = ?, updated_at = ? WHERE barcode = ?');
      for (const [kod, yer] of yerler) if (st.run(yer, Date.now(), kod).changes !== 1) throw new Error(`${kod} barkodlu ürün yok`);
    } finally {
      sqlite.close();
    }
  };
  const diller = {
    en: { secenek: {}, ara: 'Search products', liste: 'Search results', yer: 'Last known location', etiketAra: 'Type a product name or barcode', stokAra: 'Search stock', gecmis: 'Movement history' },
    tr: { secenek: { dil: 'tr' }, ara: 'Ürün ara', liste: 'Arama sonuçları', yer: 'Son bilinen yeri', etiketAra: 'Ürün adı ya da barkod yazın', stokAra: 'Stokta ara', gecmis: 'Hareket geçmişi' },
  };
  try {
    if (YASTIK.yer.length !== 120) throw new Error(`uzun yer ${YASTIK.yer.length} harf`);
    yaz([[YASTIK.kod, YASTIK.yer], [HAVLU.kod, HAVLU.yer]]);
    for (const [viewport, dil] of [['kucuk-telefon', 'en'], ['tablet', 'tr'], ['yatay-tablet', 'en'], ['koyu', 'tr']]) {
      const d = diller[dil];
      const { context, page, problems } = await openContext(browser, viewport, a.tokens.kasa, d.secenek);
      const where = `perakende · ${viewport} · ${dil} · son bilinen yer`;
      const bak = async (ad, slug, sinif = 'satis') => {
        await settle(page);
        await denetle(page, [...problems], { viewport, role: 'kasa', ad: `son bilinen yer › ${ad}`, sinif, slug: `son-yeri-${slug}-${dil}` });
        problems.length = 0;
      };
      let adim = 'satış';
      let satis = null;
      try {
        satis = await a.call('kasa', 'POST', '/orders', { type: 'tezgah' });
        await page.goto(`${server.base}/adisyon/${satis.id}`, { waitUntil: 'domcontentloaded' });
        await settle(page);
        const arama = page.getByRole('searchbox', { name: d.ara });
        const liste = page.getByRole('list', { name: d.liste });
        const ara = async (soz, ad) => {
          await arama.fill('');
          await arama.click();
          await page.keyboard.type(soz, { delay: 60 });
          const satir = liste.getByRole('button', { name: new RegExp(ad) }).first();
          await satir.waitFor({ timeout: 8000 });
          return satir;
        };
        /** Sonuç satırı: metnin satırları, düğmenin boyu, fiyatın yeri; kesilen ya da düğmeden taşan parçalar */
        const olc = (satir) =>
          satir.evaluate((b) => {
            const k = b.getBoundingClientRect();
            const [sol, ...ust] = [...b.children];
            const fiyat = b.lastElementChild.getBoundingClientRect();
            const parcalar = [...sol.children].slice(1);
            return {
              metinler: [...sol.children].map((x) => x.textContent),
              boy: k.height,
              pay: Math.round(k.right - fiyat.right),
              fiyatIcerde: ust.length > 0 && fiyat.width > 0 && fiyat.left >= sol.getBoundingClientRect().right - 1 && fiyat.right <= k.right && fiyat.top >= k.top && fiyat.bottom <= k.bottom,
              kesik: parcalar.filter((x) => x.scrollWidth > x.clientWidth + 1 || getComputedStyle(x).textOverflow === 'ellipsis').map((x) => x.textContent),
              disari: parcalar.filter((x) => x.getBoundingClientRect().right > k.right + 1 || x.getBoundingClientRect().bottom > k.bottom + 1).map((x) => x.textContent),
              satirSayisi: parcalar.map((x) => Math.round(x.getBoundingClientRect().height / parseFloat(getComputedStyle(x).lineHeight))),
            };
          });

        adim = 'yeri bilinmeyen ürün';
        const yersiz = await olc(await ara('linen', KUMAS.ad));
        if (yersiz.metinler.join(' | ') !== `${KUMAS.ad} | ${KUMAS.kod}`) failures.push(`${where}: yeri bilinmeyen ürünün satırı ${yersiz.metinler.join(' | ')}`);

        adim = 'arama';
        for (const [urun, satir] of [[YASTIK, await ara('cotton', YASTIK.ad)], [HAVLU, liste.getByRole('button', { name: /Egyptian Cotton/ }).first()]]) {
          const o = await olc(satir);
          if (o.metinler[2] !== `${d.yer}: ${urun.yer}` || o.metinler.length !== 3) failures.push(`${where} · ${urun.ad}: satırın metinleri ${o.metinler.join(' | ')}`);
          for (const m of o.kesik) failures.push(`${where} · ${urun.ad}: kısaltılmış (${m})`);
          for (const m of o.disari) failures.push(`${where} · ${urun.ad}: satırın dışına taşıyor (${m})`);
          if (!o.fiyatIcerde || o.pay !== yersiz.pay) failures.push(`${where} · ${urun.ad}: fiyat yerinde değil (sağdan ${o.pay} px, yersiz satırda ${yersiz.pay})`);
          if (o.boy < 44) failures.push(`${where} · ${urun.ad}: satır ${o.boy} px`);
          if (viewport === 'kucuk-telefon' && urun === YASTIK && !(o.satirSayisi[1] > 1)) failures.push(`${where}: 120 harflik yer kırılmadı (${o.satirSayisi[1]} satır)`);
        }
        const yastikSatiri = await ara('pillow', YASTIK.ad);
        await bak('arama', 'arama');

        adim = 'dokununca eklenir';
        await yastikSatiri.click({ timeout: 5000 });
        const satirlar = page.locator('li[data-satir]');
        const satir = (ad) => satirlar.filter({ hasText: ad });
        await until(async () => (await satir(YASTIK.ad).count()) === 1, 8000, 'dokunulan ürün satışa girmedi');
        if (!(await arama.evaluate((x) => x === document.activeElement))) failures.push(`${where}: ürün eklenince odak aramadan çıktı`);

        adim = 'okutulan satırın penceresi';
        await until(() => page.evaluate(() => document.documentElement.dataset.okuyucu === 'acik'), 8000, 'okuyucu dinleyicisi kurulmadı');
        for (const [urun, adet] of [[HAVLU, 1], [KUMAS, 1], [YASTIK, 2]]) {
          await okut(page, urun.kod);
          await until(async () => (await satir(urun.ad).getAttribute('data-adet')) === String(adet), 8000, `okutulan ${urun.ad} ${adet} adet olmadı`);
          await satir(urun.ad).getByRole('button').first().click({ timeout: 5000 });
          const pencere = page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: new RegExp(`× ${urun.ad}`) }) });
          await pencere.waitFor({ timeout: 5000 });
          await settle(page);
          const yerler = await pencere.getByText(`${d.yer}:`).allTextContents();
          if (yerler.join(' | ') !== (urun.yer ? `${d.yer}: ${urun.yer}` : '')) failures.push(`${where} · ${urun.ad}: satır penceresinde yer "${yerler.join(' | ')}"`);
          if (urun === YASTIK) await bak('satır penceresi', 'satir');
          await page.keyboard.press('Escape');
          await pencere.waitFor({ state: 'detached', timeout: 5000 });
        }

        if (viewport === 'kucuk-telefon' || viewport === 'koyu') {
          adim = 'etiket araması';
          await page.goto(`${server.base}/etiket`, { waitUntil: 'domcontentloaded' });
          await settle(page);
          await page.getByRole('searchbox', { name: d.etiketAra }).click();
          await page.keyboard.type('pillow', { delay: 60 });
          await page.getByText(`${d.yer}: ${YASTIK.yer}`, { exact: true }).waitFor({ timeout: 8000 });
          await bak('etiket araması', 'etiket', 'temiz');
        }
      } catch (e) {
        failures.push(`${where} · ${adim}: ${String(e?.message ?? e).split('\n')[0]}`);
        await page.screenshot({ path: join(ROOT, `e2e/out/perakende-son-yeri-hata-${viewport}.png`) }).catch(() => undefined);
      } finally {
        if (satis) await a.call('patron', 'POST', `/orders/${satis.id}/cancel`, { reason: 'Tarama' }).catch(() => undefined);
        await context.close();
      }
    }
    for (const [viewport, dil] of [['kucuk-telefon', 'tr'], ['koyu', 'en']]) {
      const d = diller[dil];
      const { context, page, problems } = await openContext(browser, viewport, a.tokens.patron, d.secenek);
      const where = `perakende · ${viewport} · ${dil} · son bilinen yer · stok`;
      try {
        await page.goto(`${server.base}/yonetim/stok`, { waitUntil: 'domcontentloaded' });
        await settle(page);
        for (const urun of [YASTIK, KUMAS]) {
          const ara = page.getByRole('searchbox', { name: d.stokAra });
          await ara.fill(urun.kod, { timeout: 5000 });
          await ara.press('Enter');
          const pencere = page.getByRole('dialog', { name: d.gecmis });
          await pencere.getByText(urun.ad, { exact: true }).waitFor({ timeout: 8000 });
          await settle(page);
          if (urun.yer) await pencere.getByText(`${d.yer}: ${urun.yer}`, { exact: true }).waitFor({ timeout: 8000 });
          else if (await pencere.getByText(`${d.yer}:`).count()) failures.push(`${where}: yeri bilinmeyen üründe yer yazıyor`);
          if (urun.yer) {
            await denetle(page, [...problems], { viewport, role: 'patron', ad: 'son bilinen yer › ürün penceresi', sinif: 'temiz', slug: `son-yeri-stok-${dil}` });
            problems.length = 0;
          }
          await page.keyboard.press('Escape');
          await pencere.waitFor({ state: 'detached', timeout: 5000 });
        }
      } catch (e) {
        failures.push(`${where}: ${String(e?.message ?? e).split('\n')[0]}`);
        await page.screenshot({ path: join(ROOT, `e2e/out/perakende-son-yeri-stok-hata-${viewport}.png`) }).catch(() => undefined);
      } finally {
        await context.close();
      }
    }
  } catch (e) {
    failures.push(`perakende · son bilinen yer: ${String(e?.message ?? e).split('\n')[0]}`);
  } finally {
    yaz([[YASTIK.kod, null], [HAVLU.kod, null]]);
  }
}

/** İngilizce müşteri penceresinde kalmaması gereken Türkçe: Türkçe harf ya da pencerenin Türkçe sözcükleri */
const MUSTERI_TURKCE = /[çğıöşüÇĞİÖŞÜ]|(?<![\p{L}\d])(?:müşteri\p{L}*|telefon|ad|soyad|ziyaret|borç|alacak|damga|hediye|kaydet|ekle|geri|ara|henüz|yok|seç|değiştir)(?![\p{L}\d])/iu;

/**
 * Satışa müşteri (KS15; KP-15b): seçimsiz cihaz (şubenin dili İngilizce), 320 px telefon ve bilgisayar. İşlemler › Choose
 * customer penceresi, yeni müşteri formu (boş adın iletisi, kayıtlı telefonun reddi), kaydet ve ekle; müşteri tek PATCH
 * isteğiyle bağlanır, adı başlıkta ve İngilizce fişte (fişte müşteri adı ayarı kapalıyken de); İşlemler'de "Change customer"
 * ve adı; pencerede bağlı müşterinin kartı ve kaldırma. Her adımda Türkçe ve damga kartı yok, taşma ve 44 px kuralı
 */
async function musteriAkisi(browser, server, a, yastik, failures, denetle) {
  for (const [sira, viewport] of ['kucuk-telefon', 'bilgisayar'].entries()) {
    const { context, page, problems } = await openContext(browser, viewport, a.tokens.kasa, {});
    const where = `perakende · ${viewport} · müşteri`;
    let adim = 'satış';
    let satis = null;
    const ad = `Amina Otieno ${sira + 1}`;
    const telefon = `071234500${sira}`;
    /** Siparişe giden PATCH gövdeleri */
    const govdeler = [];
    page.on('request', (r) => {
      if (r.method() === 'PATCH' && /^\/api\/orders\/[^/]+$/.test(new URL(r.url()).pathname)) govdeler.push(r.postDataJSON());
    });
    const tara = async (kok, slug) => {
      await settle(page);
      const metinler = await kok.evaluate((el) => {
        const out = [];
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        for (let n = walker.nextNode(); n; n = walker.nextNode()) out.push(n.nodeValue ?? '');
        for (const e of [el, ...el.querySelectorAll('[aria-label], [title], [placeholder]')]) out.push(e.getAttribute('aria-label') ?? '', e.getAttribute('title') ?? '', e.getAttribute('placeholder') ?? '');
        return out.map((x) => x.trim()).filter(Boolean);
      });
      const turkce = [...new Set(metinler.filter((x) => MUSTERI_TURKCE.test(x)))];
      if (turkce.length) problems.push(`İngilizcede Türkçe kaldı: ${turkce.slice(0, 8).join(' | ')}`);
      const damga = metinler.filter((x) => /stamp|drink|bill/i.test(x));
      if (damga.length) problems.push(`mağazada kafe öğesi: ${damga.slice(0, 4).join(' | ')}`);
      await denetle(page, [...problems], { viewport, role: 'kasa', ad: `İngilizce › müşteri › ${slug}`, sinif: 'satis', slug: `en-musteri-${slug}` });
      problems.length = 0;
    };
    /** Beklenen isteğin (`istek`) 409'u ve tarayıcının konsoldaki satırı sorun sayılmaz; başka her şey kalır */
    const beklenenleriDusur = (istek) => {
      for (let i = problems.length - 1; i >= 0; i--) if (istek.test(problems[i]) || /^konsol: Failed to load resource: the server responded with a status of 409/.test(problems[i])) problems.splice(i, 1);
    };
    /** Satışın başlığı (adı, numarası ve müşterinin satırı): fişin gizli yazdırma alanı da "Customer: …" taşır */
    const baslik = () => page.getByRole('heading', { level: 1 }).first().locator('xpath=../..');
    const islemler = async () => {
      await page.getByRole('button', { name: 'Actions', exact: true }).first().click({ timeout: 5000 });
      const m = page.getByRole('dialog', { name: 'Actions' });
      await m.waitFor({ timeout: 5000 });
      return m;
    };
    try {
      satis = await a.call('kasa', 'POST', '/orders', { type: 'tezgah' });
      await a.call('kasa', 'POST', `/orders/${satis.id}/items`, { items: [{ productId: yastik.id, qty: 1 }] });
      await page.goto(`${server.base}/adisyon/${satis.id}`, { waitUntil: 'domcontentloaded' });
      await settle(page);

      adim = 'İşlemler';
      let menu = await islemler();
      const sec = menu.getByRole('button', { name: /^Choose customer/ });
      await sec.getByText('Find by phone or name, or add a new customer', { exact: true }).waitFor({ timeout: 5000 });
      await tara(menu, 'islemler');
      await sec.click();

      adim = 'pencere';
      const d = page.getByRole('dialog', { name: 'Customer', exact: true });
      await d.waitFor({ timeout: 5000 });
      await d.getByText('Find by phone or name; for account payments and purchase history', { exact: true }).waitFor({ timeout: 5000 });
      await d.getByRole('searchbox', { name: 'Search customers' }).waitFor({ timeout: 5000 });
      await tara(d, 'pencere');

      adim = 'yeni müşteri: boş ad';
      await d.getByRole('button', { name: 'New customer', exact: true }).click();
      const yeni = page.getByRole('dialog', { name: 'New customer', exact: true });
      await yeni.getByRole('textbox', { name: /^Full name/ }).waitFor({ timeout: 5000 });
      await yeni.getByRole('button', { name: 'Save and add', exact: true }).click();
      await yeni.getByText('Full name is required', { exact: true }).waitFor({ timeout: 5000 });
      await yeni.getByPlaceholder('Mobile number').waitFor({ timeout: 5000 });
      await tara(yeni, 'yeni');

      adim = 'yeni müşteri: kayıtlı telefon';
      // İlk görünümün müşterisinin telefonu: ret İngilizce, adıyla
      if (sira > 0) {
        await yeni.getByRole('textbox', { name: /^Full name/ }).fill('Someone Else');
        await yeni.getByRole('textbox', { name: 'Phone' }).fill('0712345000');
        await yeni.getByRole('button', { name: 'Save and add', exact: true }).click();
        await page.getByText('This phone number is registered to Amina Otieno 1', { exact: true }).first().waitFor({ timeout: 5000 });
        // Beklenen ret: isteğin 409'u ve konsoldaki kaydı sorun sayılmaz
        await settle(page);
        beklenenleriDusur(/^istek 409: POST \/api\/customers$/);
      }

      adim = 'yeni müşteri: kaydet ve ekle';
      await yeni.getByRole('textbox', { name: /^Full name/ }).fill(ad);
      await yeni.getByRole('textbox', { name: 'Phone' }).fill(telefon);
      await yeni.getByRole('button', { name: 'Save and add', exact: true }).click();
      await page.getByText('Customer saved and added to the sale', { exact: true }).first().waitFor({ timeout: 8000 });
      await yeni.waitFor({ state: 'detached', timeout: 5000 });
      await page.getByText(ad, { exact: true }).first().waitFor({ timeout: 5000 });
      await baslik().getByText(`Customer: ${ad}`, { exact: true }).waitFor({ state: 'attached', timeout: 5000 });
      await tara(baslik(), 'bagli');
      const o = await a.call('kasa', 'GET', `/orders/${satis.id}`);
      if (o.customer?.name !== ad) failures.push(`${where}: müşteri satışa bağlanmadı (${o.customer?.name ?? 'yok'})`);
      if (JSON.stringify(govdeler) !== JSON.stringify([{ customerId: o.customer?.id }])) failures.push(`${where}: müşteri tek PATCH isteğiyle bağlanmadı: ${JSON.stringify(govdeler)}`);

      adim = 'fiş';
      await page.evaluate(() => {
        window.__fisler = [];
        new MutationObserver((kayitlar) => {
          for (const el of kayitlar.flatMap((k) => [...k.addedNodes])) {
            if (el instanceof HTMLElement && el.matches('.rc-raster, .print-area')) window.__fisler.push({ lang: el.lang, metin: el.textContent });
          }
        }).observe(document.body, { childList: true, subtree: true });
      });
      menu = await islemler();
      await menu.getByRole('button', { name: /^Print receipt/ }).click();
      await until(() => page.evaluate(() => window.__fisler.length >= 1), 8000, 'fiş çizilmedi');
      const fisler = await page.evaluate(() => window.__fisler);
      // Fiş yazıcısı kurulmamış kasada doğrudan basım 409 alır, fiş tarayıcıdan basılır (satış akışındaki gibi)
      await settle(page);
      beklenenleriDusur(/^istek 409: POST \/api\/kasa\/fis$/);
      for (const f of fisler) if (f.lang !== 'en' || !f.metin.includes(`Customer: ${ad}`)) failures.push(`${where}: fişte müşteri yok ya da fiş İngilizce değil (${f.lang}): ${f.metin.slice(0, 300)}`);
      await page.waitForTimeout(500);

      adim = 'bağlı müşteri: İşlemler';
      menu = await islemler();
      const degistir = menu.getByRole('button', { name: /^Change customer/ });
      await degistir.getByText(ad, { exact: true }).waitFor({ timeout: 5000 });
      await degistir.click();
      adim = 'bağlı müşteri: kart';
      await d.waitFor({ timeout: 5000 });
      await d.getByText(telefon, { exact: false }).first().waitFor({ timeout: 5000 });
      const kaldir = d.getByRole('button', { name: 'Remove customer', exact: true });
      await kaldir.waitFor({ timeout: 5000 });
      await tara(d, 'kart');

      adim = 'kaldır';
      await kaldir.click();
      await page.getByText('Customer removed', { exact: true }).first().waitFor({ timeout: 8000 });
      await d.waitFor({ state: 'detached', timeout: 5000 });
      await baslik().getByText(`Customer: ${ad}`, { exact: true }).waitFor({ state: 'detached', timeout: 5000 });
      await baslik().getByText(ad, { exact: true }).waitFor({ state: 'detached', timeout: 5000 });
      const son = await a.call('kasa', 'GET', `/orders/${satis.id}`);
      if (son.customer) failures.push(`${where}: müşteri kaldırılmadı`);
      for (const p of problems) failures.push(`${where}: ${p}`);
    } catch (e) {
      failures.push(`${where} · ${adim}: ${String(e?.message ?? e).split('\n')[0]}`);
      await page.screenshot({ path: join(ROOT, `e2e/out/perakende-en-musteri-hata-${viewport}.png`) }).catch(() => undefined);
    } finally {
      await context.close();
      if (satis) {
        const o = await a.call('patron', 'GET', `/orders/${satis.id}`);
        if (o.status === 'acik') await a.call('patron', 'POST', `/orders/${satis.id}/cancel`, { reason: 'Tarama' }).catch(() => undefined);
      }
    }
  }
}

/**
 * Yanlış girilen açık hesap tahsilatının aynı gün iptali (KS33; önce yalnız mağazada): İngilizce mağazada, seçimsiz cihaz
 * (şubenin dili), 320 px telefon ve bilgisayar. Müşterinin açık hesaba satışı ve M-Pesa kodlu tahsilatı uçtan yazılır;
 * kasiyer Müşteriler'de bugünün tahsilatının satırında "Cancel"a basar: neden sorulur (boşken geçmez), müdürün PIN'iyle
 * onaylanır. Bakiye, beklenen nakit ve Z'nin tahsilat toplamı tahsilattan önceki hâline döner, satır "Cancelled", ekstrede
 * ters kayıt; Z'de iptal satırı; iptal edilen tahsilatın M-Pesa kodu yeni tahsilatta kullanılır. Pencereler İngilizce, taşma
 * ve 44 px kuralı. Kurulan "Account" türü sonunda kapatılır
 */
async function tahsilatIptaliAkisi(browser, server, a, yastik, failures, denetle) {
  const hesap = await a.call('patron', 'POST', '/admin/payment-methods', { name: 'Account', kind: 'cari', zField: 'other' });
  const boot = await a.call('kasa', 'GET', '/bootstrap');
  const mpesa = boot.paymentMethods.find((m) => m.name === 'M-Pesa');
  try {
    for (const [sira, viewport] of ['kucuk-telefon', 'bilgisayar'].entries()) {
      const { context, page, problems } = await openContext(browser, viewport, a.tokens.kasa, {});
      const where = `perakende · ${viewport} · tahsilat iptali`;
      const ad = `Faith Mutua ${sira + 1}`;
      const kod = `KS33E2E${sira}01`.padEnd(10, '0');
      let adim = 'kurulum';
      try {
        const musteri = await a.call('mudur', 'POST', '/customers', { name: ad, phone: `07123459${sira}0` });
        const satis = await a.call('kasa', 'POST', '/orders', { type: 'tezgah' });
        const dolu = await a.call('kasa', 'POST', `/orders/${satis.id}/items`, { items: [{ productId: yastik.id, qty: 1 }] });
        await a.call('kasa', 'PATCH', `/orders/${satis.id}`, { customerId: musteri.id });
        await a.call('kasa', 'POST', `/orders/${satis.id}/payments`, { methodId: hesap.id, amount: dolu.total });
        const once = (await a.call('mudur', 'GET', '/cash/day')).summary;
        await a.call('kasa', 'POST', '/cash/collect', { customerId: musteri.id, methodId: mpesa.id, amount: 50_000, reference: kod });
        const sonra = (await a.call('mudur', 'GET', '/cash/day')).summary;
        if (sonra.cariCollections - once.cariCollections !== 50_000) failures.push(`${where}: tahsilat Z'ye girmedi`);

        adim = 'Müşteriler';
        await page.goto(`${server.base}/musteriler`, { waitUntil: 'domcontentloaded' });
        await page.getByRole('button', { name: new RegExp(`^${ad}`) }).first().click({ timeout: 8000 });
        const iptalDugmesi = page.getByRole('button', { name: `Cancel the KES 500 account payment`, exact: true });
        await iptalDugmesi.waitFor({ timeout: 8000 });
        if ((await iptalDugmesi.innerText()).trim() !== 'Cancel') failures.push(`${where}: düğmenin metni "${(await iptalDugmesi.innerText()).trim()}"`);
        // Açık hesaba satışın satırında düğme yok (yalnız tahsilatta)
        if ((await page.getByRole('button', { name: /^Cancel the / }).count()) !== 1) failures.push(`${where}: birden çok iptal düğmesi`);
        await settle(page);
        await denetle(page, [...problems], { viewport, role: 'kasa', ad: 'müşteriler › tahsilat iptali düğmesi', sinif: 'temiz', slug: 'tahsilat-iptali-dugme' });
        problems.length = 0;

        // KS34: Müşteriler ekranının tamamı (liste, kart, hesap hareketleri; sunucunun "#N adisyon" açıklaması "Sale #N"),
        // tahsilat, adres ve yeni müşteri pencereleri İngilizce; Türkçe harf ya da pencerenin Türkçe sözcüğü kalmaz
        adim = 'Müşteriler İngilizce';
        const turkceMetinler = async (kok) =>
          [
            ...new Set(
              (
                await kok.evaluate((el) => {
                  const out = [];
                  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
                  for (let n = walker.nextNode(); n; n = walker.nextNode()) out.push(n.nodeValue ?? '');
                  for (const e of [el, ...el.querySelectorAll('[aria-label], [title], [placeholder]')]) out.push(e.getAttribute('aria-label') ?? '', e.getAttribute('title') ?? '', e.getAttribute('placeholder') ?? '');
                  return out.map((x) => x.trim()).filter(Boolean);
                })
              ).filter((x) => MUSTERI_TURKCE.test(x)),
            ),
          ];
        const sayfaTurkce = await turkceMetinler(page.locator('body'));
        if (sayfaTurkce.length) failures.push(`${where}: Müşteriler ekranında Türkçe: ${sayfaTurkce.slice(0, 8).join(' | ')}`);
        await page.getByText(`Sale #${satis.no}`, { exact: true }).first().waitFor({ timeout: 5000 });
        // Telefonda kart açıkken liste (ve "New customer") gizli: yeni müşteri penceresi bilgisayarda
        const pencereler = [
          ['Take payment', 'Account payment'],
          ['Add address', 'Add address'],
          ...(viewport === 'bilgisayar' ? [['New customer', 'New customer']] : []),
        ];
        for (const [dugme, baslik] of pencereler) {
          await page.getByRole('button', { name: dugme, exact: true }).first().click({ timeout: 5000 });
          const pencere = page.getByRole('dialog', { name: baslik });
          await pencere.waitFor({ timeout: 5000 });
          await settle(page);
          const pencereTurkce = await turkceMetinler(pencere);
          if (pencereTurkce.length) failures.push(`${where}: "${baslik}" penceresinde Türkçe: ${pencereTurkce.slice(0, 8).join(' | ')}`);
          await pencere.getByRole('button', { name: 'Cancel', exact: true }).first().click();
          await pencere.waitFor({ state: 'hidden', timeout: 5000 });
        }
        if (sira === 0) {
          await settle(page);
          await denetle(page, [...problems], { viewport, role: 'kasa', ad: 'müşteriler › İngilizce ekran', sinif: 'temiz', slug: 'musteriler-ingilizce' });
          problems.length = 0;
        }
        await iptalDugmesi.waitFor({ timeout: 8000 });

        adim = 'neden';
        await iptalDugmesi.click();
        const soru = page.getByRole('dialog', { name: 'Cancel account payment' });
        await soru.waitFor({ timeout: 5000 });
        await soru.getByText('M-Pesa · KES 500. The balance and the expected cash go back to what they were before; the cancellation is recorded in the audit log and the end of day', { exact: true }).waitFor({ timeout: 5000 });
        await soru.getByRole('button', { name: 'Cancel the payment', exact: true }).click();
        await soru.getByText('Enter the reason for the cancellation', { exact: true }).waitFor({ timeout: 5000 });
        const soruMetni = await soru.innerText();
        if (/[çğıöşüÇĞİÖŞÜ]|İptal|Neden|Vazgeç|tahsilat/i.test(soruMetni)) failures.push(`${where}: iptal sorusunda Türkçe: ${soruMetni.replace(/\s+/g, ' ').slice(0, 200)}`);
        await settle(page);
        await denetle(page, [...problems], { viewport, role: 'kasa', ad: 'müşteriler › tahsilat iptali sorusu', sinif: 'temiz', slug: 'tahsilat-iptali-soru' });
        problems.length = 0;
        await soru.getByRole('textbox').first().fill('Wrong customer');
        await soru.getByRole('button', { name: 'Cancel the payment', exact: true }).click();

        adim = 'yetkili onayı';
        const onay = page.getByRole('dialog', { name: 'Manager approval' });
        await onay.waitFor({ timeout: 8000 });
        await onay.getByText('Cancel account payment', { exact: true }).first().waitFor({ timeout: 5000 });
        // Pencereyi açan isteğin 403'ü (approval_required) beklenir: bir kez, yalnız bu uçta
        await settle(page);
        for (const b of [/^istek 403: POST \/api\/cash\/collections\/[^/]+\/void$/, /^konsol: Failed to load resource: the server responded with a status of 403/]) {
          const i = problems.findIndex((x) => b.test(x));
          if (i >= 0) problems.splice(i, 1);
        }
        for (const d of PINS.mudur) await onay.getByRole('button', { name: d, exact: true }).click();
        await onay.getByRole('button', { name: 'Approve', exact: true }).click();
        await page.getByText('Account payment cancelled', { exact: true }).first().waitFor({ timeout: 8000 });

        adim = 'sonuç';
        await page.getByText('Account payment cancelled: Wrong customer', { exact: true }).first().waitFor({ timeout: 8000 });
        await page.getByText('Cancelled', { exact: true }).first().waitFor({ timeout: 8000 });
        if (await page.getByRole('button', { name: /^Cancel the / }).count()) failures.push(`${where}: iptal edilen tahsilatta düğme kaldı`);
        const gun = await a.call('mudur', 'GET', '/cash/day');
        const geri = gun.summary;
        if (geri.expectedCash !== once.expectedCash || geri.cariCollections !== once.cariCollections) failures.push(`${where}: beklenen nakit ya da tahsilat toplamı geri gelmedi (${geri.expectedCash}/${once.expectedCash}, ${geri.cariCollections}/${once.cariCollections})`);
        if ((geri.cariIptalleri?.count ?? 0) !== sira + 1) failures.push(`${where}: Z'de iptal satırı yok ya da sayısı yanlış: ${JSON.stringify(geri.cariIptalleri)}`);
        const kart = await a.call('kasa', 'GET', `/customers/${musteri.id}`);
        if (kart.customer.balance !== dolu.total) failures.push(`${where}: bakiye geri gelmedi (${kart.customer.balance}, beklenen ${dolu.total})`);
        await settle(page);
        await denetle(page, [...problems], { viewport, role: 'kasa', ad: 'müşteriler › tahsilat iptal edildi', sinif: 'temiz', slug: 'tahsilat-iptali-sonuc' });
        problems.length = 0;

        adim = 'M-Pesa kodu yeniden';
        await a.call('kasa', 'POST', '/cash/collect', { customerId: musteri.id, methodId: mpesa.id, amount: 50_000, reference: kod });
        const ikinci = await fetch(`${server.base}/api/cash/collect`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${a.tokens.kasa}` }, body: JSON.stringify({ customerId: musteri.id, methodId: mpesa.id, amount: 10_000, reference: kod }) });
        const ikinciGovde = await ikinci.json();
        if (ikinci.status !== 409 || ikinciGovde.code !== 'reference_taken') failures.push(`${where}: iptal edilmemiş tahsilatın kodu yeniden kullanıldı (${ikinci.status} ${ikinciGovde.code})`);
        for (const p of problems) failures.push(`${where}: ${p}`);
      } catch (e) {
        failures.push(`${where} · ${adim}: ${String(e?.message ?? e).split('\n')[0]}`);
        await page.screenshot({ path: join(ROOT, `e2e/out/perakende-tahsilat-iptali-hata-${viewport}.png`) }).catch(() => undefined);
      } finally {
        await context.close();
      }
    }
  } finally {
    // Sonraki adımların ödeme penceresi bugünkü türlerle (Cash, Card, M-Pesa) kalsın
    await a.call('patron', 'PATCH', `/admin/payment-methods/${hesap.id}`, { active: false }).catch(() => undefined);
  }
}

/** Fiyat penceresinin iki dildeki metinleri (shared/dil `perakende.*`, `onay.*`) */
const FIYAT_METNI = {
  tr: { baslik: 'Fiyatını yazın', birim: 'Birim fiyat, vergi dahil', ekle: 'Satışa ekle', vazgec: 'Vazgeç', yok: 'Fiyat girilmemiş', pin: 'yetkili PIN’i istenir', sirada: (n) => `${n} okutma sırada`, eklenmedi: 'Fiyatı yazılmadı, eklenmedi: ', onay: 'Yetkili onayı', eksik: 'Barkod tam okunmadı. Yeniden okutun', satir: 'Glass Vase satırının fiyatı yok: satırı silin, ürünü yeniden okutup fiyatını yazın' },
  en: { baslik: 'Enter the price', birim: 'Unit price, tax included', ekle: 'Add to sale', vazgec: 'Cancel', yok: 'No price yet', pin: 'manager’s PIN comes next', sirada: (n) => (n === 1 ? '1 scan waiting' : `${n} scans waiting`), eklenmedi: 'Not added, no price entered: ', onay: 'Manager approval', eksik: 'The barcode was not read in full. Scan it again', satir: 'The Glass Vase line has no price. Remove the line, scan the item again and enter its price' },
};

/**
 * Fiyatı girilmemiş ürün (T04): sunucu fiyatsız satmaz, satış ekranı fiyatını sorar. Okutmalar ara verilmeden gönderilir
 * (gerçek okuyucu hızı): pencere açılırken ve açıkken gelenler kaybolmaz, sırası bozulmaz, fiyata ve PIN'e düşmez
 */
async function fiyatsizAkisi(browser, server, a, failures, denetle) {
  const YASTIK = '6001234500012';
  const VAZO = '6001234500906';
  const TABAK = '6001234500913';
  const KASE = '6001234500920';
  const KASE_ADI = 'Hand Painted Ceramic Serving Bowl Extra Large With Lid';
  let vazo, tabak, kase;
  try {
    const kat = (await a.call('patron', 'GET', '/admin/menu')).categories.find((c) => c.name === 'Bedding');
    const urun = (govde) => a.call('patron', 'POST', '/admin/products', { categoryId: kat.id, kdvRate: 16, ...govde });
    vazo = await urun({ name: 'Glass Vase', price: 0, barcode: VAZO, sku: 'VAS-CLR-01', attributes: [{ name: 'Colour', value: 'Clear' }] });
    // Uzun ad: 320 px'te pencere ve arama sonucu taşmaz
    kase = await urun({ name: KASE_ADI, price: 0, barcode: KASE, sku: 'BWL-CER-XL' });
    tabak = await urun({ name: 'Dinner Plate', price: 45_000, barcode: TABAK });
  } catch (e) {
    failures.push(`perakende · fiyatsız ürün · ürünler: ${String(e?.message ?? e).split('\n')[0]}`);
    return;
  }
  for (const [viewport, dil, kim] of [
    ['kucuk-telefon', 'en', 'kasa'],
    ['bilgisayar', 'tr', 'kasa'],
    ['dokunmatik-pc', 'en', 'mudur'],
  ]) {
    const m = FIYAT_METNI[dil];
    const { context, page, problems } = await openContext(browser, viewport, a.tokens[kim], { dil });
    const where = `perakende · ${viewport} · ${kim} · fiyatsız ürün`;
    let adim = 'satış';
    let satis = null;
    let odendi = false;
    // Fiyatı sorulan ürünün reddi (409) ve onay isteyen ilk deneme (403) yolun parçasıdır
    const beklenen = (x) => /^istek (409|403): POST \/api\/orders\/[^/]+\/items$/.test(x) || /^konsol: Failed to load resource: the server responded with a status of (409|403)/.test(x);
    const tara = async (slug) => {
      await denetle(page, problems.filter((x) => !beklenen(x)), { viewport, role: kim, ad: `fiyatsız ürün › ${slug}`, sinif: 'satis', slug: `${dil}-fiyatsiz-${slug}` });
      problems.length = 0;
    };
    const pencere = page.getByRole('dialog', { name: m.baslik, exact: true });
    const fiyat = pencere.locator('output');
    const yazilan = async () => (await fiyat.innerText()).replace(/\s+/g, ' ').trim();
    const onay = page.getByRole('dialog', { name: m.onay, exact: true });
    const kalemler = async () => (await a.call('kasa', 'GET', `/orders/${satis.id}`)).items.filter((i) => !i.voided).map((i) => `${i.qty}× ${i.name} ${i.unitPrice}`);
    const bekle = async (beklenenler, label) => {
      const son = await until(async () => (JSON.stringify(await kalemler()) === JSON.stringify(beklenenler) ? true : null), 10_000, label).catch(() => null);
      if (!son) throw new Error(`${label}: ${JSON.stringify(await kalemler())} (beklenen ${JSON.stringify(beklenenler)})`);
    };
    const ELLE_MS = 90;
    /** Bütün tuşlar kaydırmadan görünür ve en az 44 px: fiyatların çoğu son sıradaki 0'ı ister */
    const tuslarGorunur = async (ne) => {
      const kesik = await pencere.evaluate((d) => {
        const alan = d.querySelector('.scroll-thin').getBoundingClientRect();
        return [...d.querySelectorAll('[data-numpad-enter] button')].flatMap((b) => {
          const r = b.getBoundingClientRect();
          return r.top < alan.top - 0.5 || r.bottom > Math.min(alan.bottom, innerHeight) + 0.5 || r.height < 44 || r.width < 44 ? [`${b.textContent || '⌫'} (${Math.round(r.bottom - alan.bottom)} px taşıyor, ${Math.round(r.width)}×${Math.round(r.height)})`] : [];
        });
      });
      if (kesik.length) failures.push(`${where} · ${ne}: tuşlar kaydırmadan görünmüyor: ${kesik.join(', ')}`);
    };
    try {
      satis = await a.call(kim, 'POST', '/orders', { type: 'tezgah' });
      await page.goto(`${server.base}/adisyon/${satis.id}`, { waitUntil: 'domcontentloaded' });
      await settle(page);
      await until(() => page.evaluate(() => document.documentElement.dataset.okuyucu === 'acik'), 8000, 'okuyucu dinleyicisi kurulmadı');

      adim = 'on okutma, üçüncüsü fiyatsız';
      for (const kod of [YASTIK, TABAK, VAZO, YASTIK, TABAK, YASTIK, VAZO, TABAK, YASTIK, YASTIK]) await okut(page, kod);
      await pencere.waitFor({ timeout: 8000 });
      await pencere.getByText('Glass Vase', { exact: true }).waitFor({ timeout: 3000 });
      await pencere.getByText(m.sirada(7)).waitFor({ timeout: 5000 });
      await bekle(['1× Cotton Pillow 189000', '1× Dinner Plate 45000'], 'pencere açıkken yalnız önceki iki ürün satışta');
      if ((await pencere.getByText(m.pin).count()) !== (kim === 'kasa' ? 1 : 0)) failures.push(`${where}: yetkili PIN'inin isteneceği ${kim === 'kasa' ? 'söylenmedi' : 'yetkisi olana söylendi'}`);
      if (!(await pencere.getByRole('button', { name: m.ekle, exact: true }).isDisabled())) failures.push(`${where}: fiyat yazılmadan "${m.ekle}" açık`);

      adim = 'pencere açıkken okutma';
      const bos = await yazilan();
      await okut(page, YASTIK, { aralik: 45 });
      await pencere.getByText(m.sirada(8)).waitFor({ timeout: 5000 });
      if ((await yazilan()) !== bos) failures.push(`${where}: okutma fiyat kutusuna düştü (${await yazilan()})`);
      await page.keyboard.type('1160', { delay: ELLE_MS });
      await okut(page, TABAK);
      await pencere.getByText(m.sirada(9)).waitFor({ timeout: 5000 });
      if (!(await pencere.isVisible())) throw new Error('okuyucunun Enter’ı pencereyi onayladı');
      if ((await yazilan()) !== 'KES1,160') failures.push(`${where}: yazılan fiyat ${await yazilan()} (KES1,160 beklenirdi)`);
      await tara('pencere');

      adim = 'fiyatı ekle';
      await page.keyboard.press('Enter');
      if (kim === 'kasa') {
        await onay.waitFor({ timeout: 8000 });
        await pencere.waitFor({ state: 'detached', timeout: 5000 });
        await onay.getByText('Glass Vase · KES 1,160', { exact: true }).waitFor({ timeout: 5000 });
        // Onayın dinleyicisi tembel parçada (PinKorumasi): inip kurulsun
        await page.waitForTimeout(400);
        const hane = onay.locator('[role="status"]').first();
        const once = await hane.getAttribute('aria-label');
        adim = 'onay açıkken okutma';
        await okut(page, TABAK);
        await page.waitForTimeout(400);
        if (!(await onay.isVisible()) || (await hane.getAttribute('aria-label')) !== once) failures.push(`${where}: onay açıkken okutulan ürün PIN'e düştü (${await hane.getAttribute('aria-label')})`);
        await tara('onay');
        adim = 'onay açıkken tam okunmayan barkod';
        await page.keyboard.type(PINS.mudur.slice(0, 2), { delay: ELLE_MS });
        await page.waitForTimeout(200);
        const ikiHane = await hane.getAttribute('aria-label');
        // Okutmanın başı bu dinleyiciye gelmemiş gibi: sayfanın tuş sayacı (index.html `tusKosusu`) ilk tuştan öncesini bildirir
        await page.evaluate(() => {
          const an = performance.now();
          Object.defineProperty(window.__tusKosusu, 'once', { configurable: true, get: () => ({ sayi: 5, bas: an - 25, son: an }), set: () => undefined });
        });
        await okut(page, TABAK);
        await page.getByText(m.eksik).waitFor({ timeout: 5000 });
        await page.evaluate(() => {
          delete window.__tusKosusu.once;
          window.__tusKosusu.once = null;
        });
        if ((await hane.getAttribute('aria-label')) !== ikiHane || ikiHane === once) failures.push(`${where}: tam okunmayan barkod yazılan PIN'i değiştirdi (${ikiHane} → ${await hane.getAttribute('aria-label')})`);
        adim = 'müdürün PIN’i';
        await page.keyboard.type(PINS.mudur.slice(2), { delay: ELLE_MS });
        await page.keyboard.press('Enter');
        await onay.waitFor({ state: 'detached', timeout: 8000 });
      }
      adim = 'sıradakiler';
      const plaka = kim === 'kasa' ? 5 : 4;
      await bekle(['6× Cotton Pillow 189000', `${plaka}× Dinner Plate 45000`, '2× Glass Vase 116000'], 'okutulanların hepsi satışta, fiyat bir kez soruldu');
      if (await pencere.count()) throw new Error('aynı ürün için fiyat yeniden soruldu');
      const odak = await page.evaluate(() => (document.activeElement === document.body ? null : document.activeElement?.tagName));
      if (!odak) failures.push(`${where}: pencere kapanınca odak satış ekranına dönmedi`);
      await tara('satirlar');

      adim = 'vazgeç';
      for (const kod of [KASE, KASE, YASTIK, KASE]) await okut(page, kod);
      await pencere.waitFor({ timeout: 8000 });
      await pencere.getByText(m.sirada(3)).waitFor({ timeout: 5000 });
      await pencere.getByRole('button', { name: m.vazgec, exact: true }).click({ timeout: 5000 });
      const ekli = ['7× Cotton Pillow 189000', `${plaka}× Dinner Plate 45000`, '2× Glass Vase 116000'];
      await bekle(ekli, 'vazgeçilen ürün eklenmedi, sıradaki yastık eklendi');
      await page.getByText(`${m.eklenmedi}${KASE_ADI} × 3`, { exact: true }).waitFor({ timeout: 5000 });
      if (await pencere.count()) throw new Error('vazgeçilen ürünün sıradaki okutması yeniden sordu');

      adim = 'yeniden okutup Escape';
      await okut(page, KASE);
      await pencere.waitFor({ timeout: 8000 });
      await page.getByText(m.eklenmedi).waitFor({ state: 'detached', timeout: 3000 });
      await tuslarGorunur('uzun ad');
      await tara('uzun-ad');
      await page.keyboard.press('Escape');
      await pencere.waitFor({ state: 'detached', timeout: 5000 });
      await bekle(ekli, 'Escape hiçbir şey eklemez');

      adim = 'aramadan seçme';
      const arama = page.getByRole('searchbox').first();
      await arama.click({ timeout: 5000 });
      await page.keyboard.type('serving', { delay: ELLE_MS });
      const sonuc = page.getByRole('button', { name: /^Hand Painted Ceramic/ }).first();
      await sonuc.waitFor({ timeout: 8000 });
      if (!(await sonuc.innerText()).includes(m.yok)) failures.push(`${where}: arama sonucunda "${m.yok}" yazmıyor: ${(await sonuc.innerText()).replace(/\s+/g, ' ')}`);
      await tara('arama');
      await sonuc.click();
      await pencere.waitFor({ timeout: 8000 });
      if (kim === 'kasa') {
        // Fiyat yazıldı ama yetkili yok: onaydan vazgeçilince ürün eklenmez, satış sürer
        await page.keyboard.type('950', { delay: ELLE_MS });
        await pencere.getByRole('button', { name: m.ekle, exact: true }).click({ timeout: 5000 });
        await onay.waitFor({ timeout: 8000 });
        await onay.getByRole('button', { name: m.vazgec, exact: true }).click({ timeout: 5000 });
        await onay.waitFor({ state: 'detached', timeout: 5000 });
      } else {
        await pencere.getByRole('button', { name: m.vazgec, exact: true }).click({ timeout: 5000 });
      }
      await okut(page, TABAK);
      const kalan = ['7× Cotton Pillow 189000', `${plaka + 1}× Dinner Plate 45000`, '2× Glass Vase 116000'];
      await bekle(kalan, 'fiyatı yazılmayan ürün eklenmedi, sıradaki eklendi');

      adim = 'eski fiyatsız satır';
      const odemeAl = page.getByRole('button', { name: dil === 'en' ? 'Take payment' : 'Ödeme al', exact: true }).first();
      const eskiId = `eski-${viewport}`;
      const sqlite = new Database(join(server.dataDir, 'lafpos.db'));
      try {
        const ornek = sqlite.prepare("SELECT * FROM order_items WHERE order_id = ? AND name = 'Glass Vase'").get(satis.id);
        const eski = { ...ornek, id: eskiId, qty: 1, unit_price: 0, base_price: 0 };
        sqlite.prepare(`INSERT INTO order_items (${Object.keys(eski).join(', ')}) VALUES (${Object.keys(eski).map((k) => `@${k}`).join(', ')})`).run(eski);
      } finally {
        sqlite.close();
      }
      await page.reload({ waitUntil: 'domcontentloaded' });
      await settle(page);
      await odemeAl.click({ timeout: 8000 });
      // Para istenmeden söylenir: ödeme penceresi açılmaz
      await page.getByText(m.satir, { exact: true }).waitFor({ timeout: 5000 });
      if (await page.getByRole('dialog').count()) failures.push(`${where}: fiyatsız satır dururken ödeme penceresi açıldı`);
      await tara('eski-satir');
      await page.getByText(m.satir, { exact: true }).waitFor({ state: 'detached', timeout: 15_000 });

      adim = 'istek yoldayken Ödeme al';
      const od = page.getByRole('dialog', { name: dil === 'en' ? /^Payment · / : /^Ödeme · / });
      // Yastığın adedi yolda bekletilir; "Ödeme al" o sırada basılır, fiyatsız satır da o sırada silinir
      let birak;
      const kapi = new Promise((r) => (birak = r));
      const adetYolu = `**/api/orders/${satis.id}/items/*/adet`;
      let yolda = 0;
      await page.route(adetYolu, async (route) => {
        yolda++;
        await kapi;
        await route.continue();
      });
      try {
        await page.getByRole('button', { name: `${dil === 'en' ? 'Increase' : 'Artır'}: Cotton Pillow`, exact: true }).click({ timeout: 5000 });
        await until(async () => yolda === 1, 5000, 'adet isteği gitmedi');
        await odemeAl.click({ timeout: 5000 });
        await page.waitForTimeout(300);
        if ((await od.count()) || (await page.getByText(m.satir, { exact: true }).count())) failures.push(`${where}: istek yoldayken basılan "Ödeme al" beklemedi`);
        await a.call('mudur', 'POST', `/orders/${satis.id}/items/${eskiId}/void`, { reason: 'Fiyat girilecek' });
        birak();
        // İstek bitince pencere kendiliğinden açılır: satırların son hâline bakılır, silinen fiyatsız satır tutmaz
        await od.waitFor({ timeout: 5000 });
        if (await page.getByText(m.satir, { exact: true }).count()) failures.push(`${where}: silinmiş fiyatsız satır için uyarı çıktı`);
      } finally {
        birak();
        await page.unroute(adetYolu);
      }

      adim = 'ödeme';
      const toplam = 8 * 189_000 + (plaka + 1) * 45_000 + 2 * 116_000;
      await od.getByRole('button', { name: /M-Pesa/ }).first().click({ timeout: 5000 });
      const kod = od.getByRole('textbox', { name: /M-Pesa/ });
      await until(() => kod.evaluate((el) => el === document.activeElement), 3000, 'odak M-Pesa kodu alanına gelmedi');
      await okut(page, { 'kucuk-telefon': 'SLF1Y2A3T4', bilgisayar: 'SLF1Y2A3T5', 'dokunmatik-pc': 'SLF1Y2A3T6' }[viewport]);
      const kapanan = await until(async () => {
        const o = await a.call('patron', 'GET', `/orders/${satis.id}`);
        return o.status === 'kapali' ? o : null;
      }, 8000, 'satış ödenmedi');
      odendi = true;
      if (kapanan.total !== toplam) failures.push(`${where}: satışın toplamı ${kapanan.total} (${toplam} beklenirdi)`);

      adim = 'denetim kaydı';
      const kayitlar = (await a.call('patron', 'GET', '/admin/audit?limit=100')).filter((x) => x.action === 'item.price_override' && x.orderId === satis.id);
      if (kayitlar.length !== 1 || kayitlar[0].amount !== 116_000 || !kayitlar[0].message.includes('Glass Vase') || !!kayitlar[0].approverName !== (kim === 'kasa')) failures.push(`${where}: fiyatın denetim kaydı ${JSON.stringify(kayitlar)}`);
      for (const p of problems.filter((x) => !beklenen(x))) failures.push(`${where}: ${p}`);
    } catch (e) {
      failures.push(`${where} · ${adim}: ${String(e?.message ?? e).split('\n')[0]}`);
      await page.screenshot({ path: join(ROOT, `e2e/out/perakende-${viewport}-fiyatsiz-hata.png`) }).catch(() => undefined);
    } finally {
      await context.close();
      if (satis && !odendi) await a.call('patron', 'POST', `/orders/${satis.id}/cancel`, { reason: 'Tarama' }).catch(() => undefined);
    }
  }
  // Sonraki akışların aramasına ve listelerine karışmasın
  for (const u of [vazo, kase, tabak]) await a.call('patron', 'PATCH', `/admin/products/${u.id}`, { hidden: true }).catch(() => undefined);
}

/** İngilizce "öbür renk ve ebatlar" penceresinde kalmaması gereken Türkçe: Türkçe harf ya da pencerenin Türkçe sözcükleri */
const GRUP_TURKCE = /[çğıöşüÇĞİÖŞÜ]|(?<![\p{L}\d])(?:renk\p{L}*|ebat\p{L}*|satır\p{L}*|seçenek\p{L}*|ürün\p{L}*|indirim|sil|ara\p{L}*|daha|fazla\p{L}*)(?![\p{L}\d])/iu;

/**
 * Aynı grubun öbür renk ve ebatları (KS16; KP-15b): seçimsiz cihaz (şubenin dili İngilizce), 320 px telefon ve bilgisayar.
 * Grup kodu olan satırın penceresinde "Other colours and sizes"; pencere grubun satışta görünen ürünlerini niteliği, stok kodu
 * ve fiyatıyla listeler (kasada gizli olan yok, satırdaki ürün işaretli), tek GET /api/urunler/grup isteğiyle. Seçilen ürün
 * satışa yeni satır olarak eklenir, satırdaki ürün seçilirse adedi artar. Grupsuz ürünün satır penceresinde düğme yok; grubunda
 * başka ürün olmayanda pencere bunu söyler. Her adımda Türkçe yok, taşma ve 44 px kuralı
 */
async function grupAkisi(browser, server, a, { yastik, nevresim }, failures, denetle) {
  // Aynı grubun örnek ürünleri (bir kez yazılır; iki görünüm aynılarını kullanır). Yazılamazsa yalnız bu akış düşer
  let gri, hardal;
  try {
    const kat = (await a.call('patron', 'GET', '/admin/menu')).categories.find((c) => c.name === 'Bedding');
    const urun = (govde) => a.call('patron', 'POST', '/admin/products', { categoryId: kat.id, kdvRate: 16, groupCode: 'THR-WOOL', ...govde });
    gri = await urun({ name: 'Wool Throw Grey 130x170', price: 349_000, barcode: '6001234500043', sku: 'THR-GRY-130', attributes: [{ name: 'Colour', value: 'Grey' }, { name: 'Size', value: '130x170' }] });
    // Uzun adlı çeşit: 320 px'te fiyat pencerenin içinde kalır
    hardal = await urun({ name: 'Wool Throw Mustard 150x200 Extra Long Hand-Woven Edition', price: 429_000, sku: 'THR-MUS-150', attributes: [{ name: 'Colour', value: 'Mustard' }, { name: 'Size', value: '150x200' }] });
    const gizli = await urun({ name: 'Wool Throw Teal 130x170', price: 349_000, sku: 'THR-TEA-130', attributes: [{ name: 'Colour', value: 'Teal' }, { name: 'Size', value: '130x170' }] });
    await a.call('patron', 'PATCH', `/admin/products/${gizli.id}`, { hidden: true });
  } catch (e) {
    failures.push(`perakende · renk ve ebat · ürünler: ${String(e?.message ?? e).split('\n')[0]}`);
    return;
  }
  for (const viewport of ['kucuk-telefon', 'bilgisayar']) {
    const { context, page, problems } = await openContext(browser, viewport, a.tokens.kasa, {});
    const where = `perakende · ${viewport} · renk ve ebat`;
    let adim = 'satış';
    let satis = null;
    /** Grup ucuna giden isteklerin sorguları */
    const istekler = [];
    page.on('request', (r) => {
      const u = new URL(r.url());
      if (u.pathname === '/api/urunler/grup') istekler.push(u.search);
    });
    const tara = async (kok, slug) => {
      await settle(page);
      const metinler = await kok.evaluate((el) => {
        const out = [];
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        for (let n = walker.nextNode(); n; n = walker.nextNode()) out.push(n.nodeValue ?? '');
        for (const e of [el, ...el.querySelectorAll('[aria-label], [title], [placeholder]')]) out.push(e.getAttribute('aria-label') ?? '', e.getAttribute('title') ?? '', e.getAttribute('placeholder') ?? '');
        return out.map((x) => x.trim()).filter(Boolean);
      });
      const turkce = [...new Set(metinler.filter((x) => GRUP_TURKCE.test(x)))];
      if (turkce.length) problems.push(`İngilizcede Türkçe kaldı: ${turkce.slice(0, 8).join(' | ')}`);
      await denetle(page, [...problems], { viewport, role: 'kasa', ad: `İngilizce › renk ve ebat › ${slug}`, sinif: 'satis', slug: `en-grup-${slug}` });
      problems.length = 0;
    };
    const satir = (ad) => page.locator('[data-satir]').filter({ hasText: ad });
    /** Satırın penceresi (başlığı "<adet>× <ad>", niteliği olan üründe ardından " · <renk> · <ebat>") */
    const satirPenceresi = async (ad) => {
      await satir(ad).getByRole('button').first().click({ timeout: 5000 });
      const d = page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: new RegExp(`× ${ad}(?: · [^·]+)*$`) }) });
      await d.waitFor({ timeout: 5000 });
      return d;
    };
    const grupPenceresi = async (ad) => {
      const d = await satirPenceresi(ad);
      await d.getByRole('button', { name: /^Other colours and sizes/ }).click({ timeout: 5000 });
      const g = page.getByRole('dialog', { name: 'Other colours and sizes', exact: true });
      await g.waitFor({ timeout: 5000 });
      return g;
    };
    try {
      satis = await a.call('kasa', 'POST', '/orders', { type: 'tezgah' });
      await a.call('kasa', 'POST', `/orders/${satis.id}/items`, { items: [{ productId: gri.id, qty: 1 }, { productId: nevresim.id, qty: 1 }, { productId: yastik.id, qty: 1 }] });
      await page.goto(`${server.base}/adisyon/${satis.id}`, { waitUntil: 'domcontentloaded' });
      await settle(page);

      adim = 'grupsuz ürün';
      let d = await satirPenceresi('Duvet Cover Set King');
      await d.getByRole('button', { name: /^Remove line/ }).waitFor({ timeout: 5000 });
      if (await d.getByRole('button', { name: /^Other colours and sizes/ }).count()) failures.push(`${where}: grupsuz ürünün satır penceresinde renk ve ebat düğmesi var`);
      await page.keyboard.press('Escape');
      await d.waitFor({ state: 'detached', timeout: 5000 });

      adim = 'satır penceresi';
      d = await satirPenceresi('Wool Throw Grey 130x170');
      const dugme = d.getByRole('button', { name: /^Other colours and sizes/ });
      await dugme.getByText('Shows this product’s other options with their prices', { exact: true }).waitFor({ timeout: 5000 });
      await tara(d, 'satir');
      await dugme.click();

      adim = 'pencere';
      const g = page.getByRole('dialog', { name: 'Other colours and sizes', exact: true });
      await g.waitFor({ timeout: 5000 });
      await d.waitFor({ state: 'detached', timeout: 5000 });
      const secenekler = g.getByRole('list', { name: 'Other colours and sizes' }).getByRole('button');
      await secenekler.first().waitFor({ timeout: 8000 });
      const metinler = (await secenekler.allInnerTexts()).map((x) => x.replace(/\s+/g, ' ').trim());
      if (metinler.length !== 2) failures.push(`${where}: grubun iki ürünü bekleniyordu (kasada gizli olan çıkmaz): ${metinler.join(' || ')}`);
      const griMetni = metinler.find((x) => x.startsWith('Wool Throw Grey 130x170')) ?? '';
      const hardalMetni = metinler.find((x) => x.startsWith('Wool Throw Mustard')) ?? '';
      if (!/Grey · 130x170 · THR-GRY-130/.test(griMetni) || !/On this line/.test(griMetni) || !/3,490/.test(griMetni)) failures.push(`${where}: satırdaki ürün niteliği, stok kodu, işareti ya da fiyatıyla gelmedi: ${griMetni}`);
      if (!/Mustard · 150x200 · THR-MUS-150/.test(hardalMetni) || /On this line/.test(hardalMetni) || !/4,290/.test(hardalMetni)) failures.push(`${where}: öbür ürün niteliği, stok kodu ya da fiyatıyla gelmedi: ${hardalMetni}`);
      if ((await g.locator('button[aria-current="true"]').count()) !== 1) failures.push(`${where}: satırdaki ürün listede işaretli değil`);
      await tara(g, 'pencere');
      if (istekler.length !== 1 || new URLSearchParams(istekler[0]).get('kod') !== 'THR-WOOL') failures.push(`${where}: grup tek istekle ve ürünün grup koduyla sorulmadı: ${JSON.stringify(istekler)}`);

      adim = 'öbür ürünü seç';
      await secenekler.filter({ hasText: 'Wool Throw Mustard' }).click();
      await g.waitFor({ state: 'detached', timeout: 5000 });
      await satir('Wool Throw Mustard').waitFor({ timeout: 8000 });
      await until(async () => (await a.call('kasa', 'GET', `/orders/${satis.id}`)).items.some((i) => i.productId === hardal.id && !i.voided && i.qty === 1), 8000, 'seçilen ürün satışa eklenmedi');
      await tara(satir('Wool Throw Mustard'), 'eklendi');

      adim = 'satırdaki ürünü seç';
      const g2 = await grupPenceresi('Wool Throw Grey 130x170');
      await g2.locator('button[aria-current="true"]').click({ timeout: 8000 });
      await g2.waitFor({ state: 'detached', timeout: 5000 });
      await until(async () => (await a.call('kasa', 'GET', `/orders/${satis.id}`)).items.some((i) => i.productId === gri.id && !i.voided && i.qty === 2), 8000, 'satırdaki ürün seçilince adedi artmadı');
      const son = await a.call('kasa', 'GET', `/orders/${satis.id}`);
      if (son.items.filter((i) => !i.voided).length !== 4) failures.push(`${where}: satışta dört satır bekleniyordu: ${son.items.filter((i) => !i.voided).map((i) => `${i.qty}× ${i.name}`).join(', ')}`);

      adim = 'grubunda başka ürün yok';
      const g3 = await grupPenceresi('Cotton Pillow');
      await g3.getByText('No other colour or size of this product is on sale', { exact: true }).waitFor({ timeout: 8000 });
      if (await g3.getByRole('list').count()) failures.push(`${where}: tek ürünlü grupta liste çizildi`);
      await tara(g3, 'yok');
      await page.keyboard.press('Escape');
      await g3.waitFor({ state: 'detached', timeout: 5000 });
      for (const p of problems) failures.push(`${where}: ${p}`);
    } catch (e) {
      failures.push(`${where} · ${adim}: ${String(e?.message ?? e).split('\n')[0]}`);
      await page.screenshot({ path: join(ROOT, `e2e/out/perakende-en-grup-hata-${viewport}.png`) }).catch(() => undefined);
    } finally {
      await context.close();
      if (satis) {
        const o = await a.call('patron', 'GET', `/orders/${satis.id}`);
        if (o.status === 'acik') await a.call('patron', 'POST', `/orders/${satis.id}/cancel`, { reason: 'Tarama' }).catch(() => undefined);
      }
    }
  }
}

/** Müşteri ekranının satış görünümünde kalmaması gereken Türkçe: Türkçe harf ya da ekranın Türkçe sözcükleri */
const EKRAN_TURKCE = /[çğıöşüÇĞİÖŞÜ₺]|(?<![\p{L}\d])(?:toplam|servis|karekod|hesap|kalan\p{L}*|indirim)(?![\p{L}\d])/iu;

/**
 * Müşteri ekranı mağazada (KS17; KP-32/8, açık E): kasiyerin cihazı Türkçe seçili (bu dosyanın varsayılan bağlamı), müşteriye
 * dönük ikinci cihaz oturumsuz ve dil seçimsiz. İşlemler › Müşteri ekranı'ndan yansıtma açılır, "Kasa 2" seçilir; ikinci
 * cihazda `/musteri-ekrani?ekran=kasa-2` şubenin dilinde çizer (satışın adı da), tutar şubenin parasıyla. Yansıtma kapatılınca
 * ekran karşılamaya döner; yeniden açılınca son seçilen ekranda aynı satış yansır; ödeme sonrası durumunda ekran ödemeyi
 * şubenin dilinde söyler (ödeme alınmaz: durum uçtan gönderilir).
 * Pencere ve ekran taşma ve 44 px kuralından geçer
 */
async function musteriEkraniAkisi(browser, server, a, yastik, failures, denetle) {
  for (const viewport of ['kucuk-telefon', 'bilgisayar']) {
    const { context, page, problems } = await openContext(browser, viewport, a.tokens.kasa);
    const ekran = await baglamAc(browser, 'tablet', null, {});
    const where = `perakende · ${viewport} · müşteri ekranı`;
    let adim = 'satış';
    let satis = null;
    const ekranMetni = () => ekran.page.evaluate(() => document.body.innerText.replace(/\s+/g, ' ').trim());
    const baslik = ekran.page.getByRole('heading', { name: 'Your order', exact: true });
    // Ürün açma yanıtı yalnız kimliği verir (adı yok): yastığın adı kurulumdaki gibi
    const yastikAdi = 'Cotton Pillow';
    const pencereyiAc = async () => {
      await page.getByRole('button', { name: 'İşlemler', exact: true }).first().click({ timeout: 5000 });
      const oge = page.getByRole('dialog', { name: 'İşlemler' }).getByRole('button', { name: /^Müşteri ekranı/ });
      await oge.waitFor({ timeout: 5000 });
      const etiket = (await oge.innerText()).replace(/\s+/g, ' ').trim();
      await oge.click();
      const d = page.getByRole('dialog', { name: 'Müşteri ekranı', exact: true });
      await d.waitFor({ timeout: 5000 });
      return { d, etiket };
    };
    const kapat = async (d) => {
      await page.keyboard.press('Escape');
      await d.waitFor({ state: 'hidden', timeout: 5000 });
    };
    try {
      satis = await a.call('kasa', 'POST', '/orders', { type: 'tezgah' });
      await a.call('kasa', 'POST', `/orders/${satis.id}/items`, { items: [{ productId: yastik.id, qty: 2 }] });
      const o = await a.call('kasa', 'GET', `/orders/${satis.id}`);
      await agAdresiVer(page);
      await page.goto(`${server.base}/adisyon/${satis.id}`, { waitUntil: 'domcontentloaded' });
      await settle(page);

      adim = 'pencere';
      let { d, etiket } = await pencereyiAc();
      if (/açık/.test(etiket)) failures.push(`${where}: yansıtma açılmadan İşlemler öğesi "açık" diyor: ${etiket}`);
      await d.getByText('Bu cihazdaki satışlar müşteri ekranına yansısın', { exact: true }).waitFor({ timeout: 5000 });
      if (await d.getByRole('group', { name: 'Hangi müşteri ekranı' }).count()) failures.push(`${where}: yansıtma kapalıyken ekran seçici görünüyor`);
      await d.getByRole('switch').click({ timeout: 5000 });
      await d.getByRole('group', { name: 'Hangi müşteri ekranı' }).getByRole('button', { name: 'Kasa 2', exact: true }).click({ timeout: 5000 });
      await d.getByText(AG_ADRESI).and(d.getByText('?ekran=kasa-2')).waitFor({ timeout: 5000 });
      await settle(page);
      await denetle(page, [...problems], { viewport, role: 'kasa', ad: 'müşteri ekranı › pencere', sinif: 'satis', slug: 'musteri-ekrani-akis-pencere' });
      problems.length = 0;
      await kapat(d);

      adim = 'ekran: satış';
      await ekran.page.goto(`${server.base}/musteri-ekrani?ekran=kasa-2`, { waitUntil: 'domcontentloaded' });
      await baslik.waitFor({ timeout: 15000 });
      await ekran.page.getByText(yastikAdi, { exact: true }).waitFor({ timeout: 8000 });
      const metin = await ekranMetni();
      for (const b of [`Sale #${o.no}`, 'Order summary', 'Total', '2 items', new Intl.NumberFormat('en-US').format(o.total / 100)]) if (!metin.includes(b)) failures.push(`${where}: müşteri ekranında "${b}" yok: ${metin.slice(0, 240)}`);
      const turkce = metin.match(EKRAN_TURKCE);
      if (turkce || /Satış #/.test(metin)) failures.push(`${where}: kasiyer Türkçe seçmişken müşteri ekranında Türkçe: ${turkce?.[0] ?? 'Satış #'} · ${metin.slice(0, 240)}`);
      if ((await ekran.page.locator('[lang="en"]').count()) < 1) failures.push(`${where}: müşteri ekranı şubenin diliyle işaretli değil`);
      await denetle(ekran.page, [...ekran.problems], { viewport: 'tablet', role: 'musteri', ad: `müşteri ekranı › satış (${viewport})`, sinif: 'satis', slug: `musteri-ekrani-satis-${viewport}` });
      ekran.problems.length = 0;

      adim = 'yansıtmayı kapat';
      ({ d, etiket } = await pencereyiAc());
      if (!/açık/.test(etiket)) failures.push(`${where}: yansıtma açıkken İşlemler öğesi bunu söylemiyor: ${etiket}`);
      await d.getByRole('switch').click({ timeout: 5000 });
      await d.getByRole('group', { name: 'Hangi müşteri ekranı' }).waitFor({ state: 'hidden', timeout: 5000 });
      await baslik.waitFor({ state: 'hidden', timeout: 10000 });

      adim = 'yansıtmayı yeniden aç';
      await d.getByRole('switch').click({ timeout: 5000 });
      // Son seçilen ekran geri gelir: kasiyer "Kasa 2"yi yeniden seçmez, satış aynı ekranda yeniden yansır
      await d.getByText(AG_ADRESI).and(d.getByText('?ekran=kasa-2')).waitFor({ timeout: 5000 });
      await kapat(d);
      await baslik.waitFor({ timeout: 10000 });
      await ekran.page.getByText(yastikAdi, { exact: true }).waitFor({ timeout: 8000 });

      adim = 'ekran: teşekkür';
      // Ödeme alınmaz (günün satışlarına ve gün sonuna karışmasın): kasanın ödemeden sonra gönderdiği durum uçtan gönderilir,
      // ekranın onu şubenin dilinde çizdiği denetlenir. Kasa penceresi önce kapanır: açık satışı tazeleyip teşekkürü ezmesin
      for (const p of problems) failures.push(`${where}: ${p}`);
      problems.length = 0;
      await context.close();
      await a.call('kasa', 'PUT', '/display/kasa-2', { kind: 'thanks', total: o.total });
      await ekran.page.getByText('Payment received', { exact: true }).waitFor({ timeout: 15000 });
      const tesekkur = await ekranMetni();
      if (/Ödeme alındı/.test(tesekkur) || !tesekkur.includes(new Intl.NumberFormat('en-US').format(o.total / 100))) failures.push(`${where}: teşekkür ekranı şubenin dilinde ve tutarla değil: ${tesekkur.slice(0, 240)}`);
      await denetle(ekran.page, [...ekran.problems], { viewport: 'tablet', role: 'musteri', ad: `müşteri ekranı › teşekkür (${viewport})`, sinif: 'satis', slug: `musteri-ekrani-tesekkur-${viewport}` });
      ekran.problems.length = 0;
    } catch (e) {
      failures.push(`${where} · ${adim}: ${String(e?.message ?? e).split('\n')[0]}`);
      await page.screenshot({ path: join(ROOT, `e2e/out/perakende-musteri-ekrani-hata-${viewport}.png`) }).catch(() => undefined);
      await ekran.page.screenshot({ path: join(ROOT, `e2e/out/perakende-musteri-ekrani-hata-${viewport}-ekran.png`) }).catch(() => undefined);
    } finally {
      await context.close().catch(() => undefined);
      await ekran.context.close().catch(() => undefined);
      if (satis) {
        const son = await a.call('patron', 'GET', `/orders/${satis.id}`).catch(() => null);
        if (son?.status === 'acik') await a.call('patron', 'POST', `/orders/${satis.id}/cancel`, { reason: 'Tarama' }).catch(() => undefined);
      }
    }
  }
}

/**
 * Etiket bas (deneme yazıcısıyla; ASILPOS_ETIKET_SANAL): seçimsiz (İngilizce) kasada satışın İşlemler menüsünden açılır.
 * Odak adet kutusundayken okutulan ürün listeye girer, kutudaki sayı değişmez; pencere açıkken okutma ürün eklemez. İndirimdeki
 * ürüne hangi etiketin basılacağı seçilmeden basılmaz, o sırada iki etiketi de adıyla önizlenir; iki yanıt da kendi baytlarını
 * gönderir. "Print"ten hemen sonra okutulan ürün ikinci iş başlatmaz, sonraki listenin ilk ürünü
 * olur. Deneme yazıcısına giden baytlar ortak çizimin (shared/etiket-cizim.ts, etiket-dil.ts) aynısı, ekrandaki önizleme de
 * noktası noktasına o görüntüdür. 320 px ve öbür telefonda, bilgisayarda: boş listeye indirimli ürün okutulunca soru
 * kaydırmadan ekrandadır, son indirimli ürün listeden çıkınca yanıt unutulur. 38 indirimli ürünlük listede bildirim soruyu örtmez,
 * yanıttan sonra "Print" kaydırmadan ekrandadır, tek satır ürün etiketine çevrilince yalnız o eski fiyatsız basılır; dokunulan satırın önizlemesi ve okutulan ürünün
 * satırı ekrana gelir, "Print"in altındaki neden giderileceği yere götürür; telefonda "Print" kaydırmadan basılır, basınca ve
 * kâğıt bitince işin kartı ekranda kalır. Yanıtı kaybolan baskı, araya başka iş girse de ikinci kez basılmaz
 */
async function etiketAkisi(browser, server, a, yastik, failures, denetle) {
  const HAVLU = '6001234500063';
  // İndirimli ve barkodunun sağlaması tutan ürün: etikette barkod çizilir (öbür örnek kodlarda yalnız numarası basılır)
  let havlu;
  let kat;
  try {
    kat = (await a.call('patron', 'GET', '/admin/menu')).categories.find((c) => c.name === 'Bedding');
    havlu = await a.call('patron', 'POST', '/admin/products', { categoryId: kat.id, kdvRate: 16, name: 'Bath Towel', price: 99_000, listPrice: 129_000, barcode: HAVLU, sku: 'TWL-SND-70', attributes: [{ name: 'Colour', value: 'Sand' }, { name: 'Size', value: '70x140' }] });
  } catch (e) {
    failures.push(`perakende · etiket · ürün: ${String(e?.message ?? e).split('\n')[0]}`);
    return;
  }
  const KUMAS = '6001234500029';
  const [cizim, dil, etiket] = await Promise.all(['etiket-cizim', 'etiket-dil', 'etiket'].map((x) => tsImport(join(ROOT, `shared/${x}.ts`), import.meta.url)));
  const rulo = etiket.RULO_HAZIR['50x30'];
  const olcu = etiket.baskiOlcusu({ rulo: '50x30', enCok: null, nokta: etiket.NOKTA_203 });
  const para = { paraBirimi: 'KES', yerel: 'en-KE', kesir: 0 };
  const raster = {
    havlu: cizim.etiketCiz({ ad: 'Bath Towel', nitelik: 'Sand · 70x140', fiyat: 99_000, eskiFiyat: 129_000, birim: '', barkod: HAVLU, sku: 'TWL-SND-70', para }, olcu),
    havluUrun: cizim.etiketCiz({ ad: 'Bath Towel', nitelik: 'Sand · 70x140', fiyat: 99_000, eskiFiyat: null, birim: '', barkod: HAVLU, sku: 'TWL-SND-70', para }, olcu),
    kumas: cizim.etiketCiz({ ad: 'Linen Fabric', nitelik: '', fiyat: 120_000, eskiFiyat: null, birim: '/ m', barkod: KUMAS, sku: null, para }, olcu),
  };
  const dosya = join(server.dataDir, 'etiket-sanal.bin');
  const giden = () => {
    try {
      return readFileSync(dosya);
    } catch {
      return Buffer.alloc(0);
    }
  };
  /** Öğenin tamamı ekranda, üst ve alt ucunu bir şey örtmüyor (basma şeridi, bildirim, yaprağın kenarı) */
  const tamGorunur = (page, secici) =>
    page.evaluate((s) => {
      const el = document.querySelector(s);
      if (!el) return false;
      const k = el.getBoundingClientRect();
      const acik = (y) => {
        const ustte = document.elementFromPoint(k.left + k.width / 2, y);
        return !!ustte && el.contains(ustte);
      };
      return k.top >= 0 && k.bottom <= window.innerHeight && acik(k.top + 2) && acik(k.bottom - 2);
    }, secici);
  for (const viewport of ['kucuk-telefon', 'bilgisayar']) {
    const { context, page, problems } = await openContext(browser, viewport, a.tokens.kasa, {});
    const where = `perakende · ${viewport} · etiket`;
    /** Satıştan gelince başlıkta "Back to sale" de var, deneme şeridiyle en dar telefonda soruya az yer kalır: yanıt düğmeleri yine örtülmez */
    const soruEkranda = async (ne) => {
      await page.getByRole('img', { name: 'Bath Towel: Product label', exact: true }).waitFor({ timeout: 8000 });
      await page.waitForTimeout(400);
      if (!(await tamGorunur(page, '[data-etiket-soru]'))) failures.push(`${where}: satıştan gelip ${ne} yanıt düğmeleri örtülü`);
    };
    let adim = 'satış';
    let satis = null;
    const isler = [];
    page.on('request', (r) => {
      if (r.method() === 'POST' && new URL(r.url()).pathname === '/api/etiket/is') isler.push(r.postDataJSON());
    });
    const adet = (ad) => page.getByRole('textbox', { name: `${ad}: number of labels` });
    const bekle = (ad, n) => until(async () => (await adet(ad).inputValue()) === String(n), 8000, `${ad} için ${n} etiket yok`);
    const tara = async (ad) => {
      await settle(page);
      const metin = await page.evaluate(() => [document.querySelector('main')?.innerText ?? document.body.innerText, ...[...document.querySelectorAll('main [aria-label], main [placeholder]')].flatMap((e) => [e.getAttribute('aria-label') ?? '', e.getAttribute('placeholder') ?? ''])].join('\n'));
      const turkce = metin.split('\n').filter((x) => TR_INGILIZCE.test(x));
      if (turkce.length) failures.push(`${where} · ${ad}: İngilizce ekranda Türkçe: ${turkce.slice(0, 4).join(' | ')}`);
      await denetle(page, [...problems], { viewport, role: 'kasa', ad: `/etiket › ${ad}`, sinif: 'temiz', slug: `etiket-akis-${ad}` });
      problems.length = 0;
    };
    try {
      satis = await a.call('kasa', 'POST', '/orders', { type: 'tezgah' });
      await a.call('kasa', 'POST', `/orders/${satis.id}/items`, { items: [{ productId: yastik.id, qty: 1 }] });
      await page.goto(`${server.base}/adisyon/${satis.id}`, { waitUntil: 'domcontentloaded' });
      await settle(page);
      await page.getByRole('button', { name: 'Actions', exact: true }).first().click({ timeout: 5000 });
      await page.getByRole('dialog', { name: 'Actions' }).getByRole('button', { name: /^Print labels/ }).click({ timeout: 5000 });
      await page.waitForURL((u) => u.pathname === '/etiket', { timeout: 8000 });
      await page.getByRole('link', { name: 'Back to sale' }).waitFor({ timeout: 8000 });
      await until(() => page.evaluate(() => document.documentElement.dataset.okuyucu === 'acik'), 8000, 'okuyucu dinleyicisi kurulmadı');
      await page.getByRole('heading', { level: 1 }).click();

      adim = 'okutma';
      await okut(page, HAVLU);
      await bekle('Bath Towel', 1);
      await soruEkranda('indirimli ürün okutulunca');
      await adet('Bath Towel').click();
      await okut(page, KUMAS);
      await bekle('Linen Fabric', 1);
      await bekle('Bath Towel', 1);
      await okut(page, HAVLU);
      await bekle('Bath Towel', 2);
      await soruEkranda('aynı ürün yeniden okutulunca');

      adim = 'pencere açıkken okutma';
      await page.getByRole('button', { name: 'From a category', exact: true }).click({ timeout: 5000 });
      const pencere = page.getByRole('dialog', { name: 'Choose a category' });
      await pencere.waitFor({ timeout: 5000 });
      await okut(page, HAVLU);
      await page.getByText('The scanned product was not added: close the open window first').first().waitFor({ timeout: 5000 });
      await page.keyboard.press('Escape');
      await pencere.waitFor({ state: 'hidden', timeout: 5000 });
      await bekle('Bath Towel', 2);

      adim = 'etiket sorusu';
      const dugme = page.locator('[data-etiket-bas]');
      const soru = page.getByRole('group', { name: '1 product is discounted. Which label should print?' });
      const sec = (ad) => soru.getByRole('button', { name: ad, exact: true }).click({ timeout: 5000 });
      await soru.waitFor({ timeout: 5000 });
      if (await dugme.isEnabled()) failures.push(`${where}: etiket seçilmeden basılabiliyor`);
      await page.locator('[data-etiket-engel]').getByText('First choose the label', { exact: true }).waitFor({ timeout: 5000 });
      for (const ad of ['Discount label', 'Product label']) await page.getByRole('img', { name: `Bath Towel: ${ad}`, exact: true }).waitFor({ timeout: 5000 });
      await tara('soru');
      await sec('Discount label');
      await page.getByRole('img', { name: 'Bath Towel: Product label', exact: true }).waitFor({ state: 'hidden', timeout: 5000 });
      await page.getByRole('button', { name: 'Print 3 labels, 2 discounted', exact: true }).waitFor({ timeout: 5000 });
      if (await page.getByRole('group', { name: /: which label$/ }).count()) failures.push(`${where}: tek indirimli üründe satırda ikinci bir seçim var`);

      adim = 'indirimde olmayan ürün';
      await page.getByRole('button', { name: 'Linen Fabric: show in the preview', exact: true }).click({ timeout: 5000 });
      await page.getByRole('img', { name: 'Linen Fabric: Product label', exact: true }).waitFor({ timeout: 5000 });
      await page.getByText('A discount label prints only for a discounted product', { exact: true }).waitFor({ timeout: 5000 });
      if (await page.getByRole('link', { name: 'Set a sale price' }).count()) failures.push(`${where}: fiyat yetkisi olmayana "Set a sale price" bağlantısı görünüyor`);

      adim = 'önizleme';
      await page.getByRole('button', { name: 'Bath Towel: show in the preview', exact: true }).click({ timeout: 5000 });
      const gorunen = () =>
        page.locator('[data-etiket-onizleme]').evaluate((el) => {
          const { data } = el.getContext('2d').getImageData(0, 0, el.width, el.height);
          const out = new Array((el.width / 8) * el.height).fill(0);
          for (let i = 0; i < data.length / 4; i++) if (data[i * 4] < 128) out[i >> 3] |= 0x80 >> (i & 7);
          return out;
        });
      await until(async () => Buffer.from(await gorunen()).equals(Buffer.from(raster.havlu.bits)), 5000, 'önizleme yazıcıya giden görüntü değil');
      await tara('liste');

      adim = 'baskı ve hemen ardından okutma';
      const once = giden().length;
      const oncekiIs = (await a.call('kasa', 'GET', '/etiket')).is?.id;
      await page.route('**/api/etiket/is', async (route) => {
        await new Promise((r) => setTimeout(r, 700));
        await route.continue();
      });
      await dugme.click({ timeout: 5000 });
      await okut(page, KUMAS);
      await until(async () => {
        const { is } = await a.call('kasa', 'GET', '/etiket');
        return is && is.id !== oncekiIs && is.asama === 'bitti';
      }, 15000, 'baskı bitmedi');
      await page.locator('[data-etiket-is="bitti"]').getByText('3 labels sent to the printer', { exact: true }).waitFor({ timeout: 15000 });
      await bekle('Linen Fabric', 1);
      if (await adet('Bath Towel').count()) failures.push(`${where}: basılan ürün listede kaldı`);
      if (isler.length !== 1) failures.push(`${where}: ${isler.length} iş başladı (1 beklenirdi)`);
      const beklenen = Buffer.concat([dil.etiketBaytlari('tspl', raster.havlu, { ...olcu, kopya: 2, koyuluk: 'normal' }), dil.etiketBaytlari('tspl', raster.kumas, { ...olcu, kopya: 1, koyuluk: 'normal' })].map((x) => Buffer.from(x)));
      const bayt = giden().subarray(once);
      if (!bayt.equals(beklenen)) failures.push(`${where}: yazıcıya giden baytlar ortak çizimin aynısı değil (${bayt.length} bayt, beklenen ${beklenen.length})`);
      await tara('basıldı');

      adim = 'tekrar bas';
      await page.getByRole('button', { name: 'Print again', exact: true }).click({ timeout: 5000 });
      await bekle('Bath Towel', 2);
      if (await dugme.isEnabled()) failures.push(`${where}: yeni listede hangi etiket olduğu yeniden sorulmadı`);
      adim = 'ürün etiketiyle baskı';
      await sec('Product label');
      await page.getByRole('img', { name: 'Bath Towel: Product label', exact: true }).waitFor({ timeout: 5000 });
      const ikinci = giden().length;
      await page.getByRole('button', { name: 'Print 3 labels', exact: true }).click({ timeout: 5000 });
      await until(async () => {
        const { is } = await a.call('kasa', 'GET', '/etiket');
        return isler.length === 2 && is?.id === isler[1].id && is.asama === 'bitti';
      }, 15000, 'ikinci baskı bitmedi');
      const duz = Buffer.concat([dil.etiketBaytlari('tspl', raster.havluUrun, { ...olcu, kopya: 2, koyuluk: 'normal' }), dil.etiketBaytlari('tspl', raster.kumas, { ...olcu, kopya: 1, koyuluk: 'normal' })].map((x) => Buffer.from(x)));
      if (!giden().subarray(ikinci).equals(duz)) failures.push(`${where}: "Product label" seçiliyken giden baytlar eski fiyatsız etiketinki değil`);
      adim = 'satışa dönüş';
      await page.getByRole('link', { name: 'Back to sale' }).click({ timeout: 5000 });
      await page.waitForURL((u) => u.pathname === `/adisyon/${satis.id}`, { timeout: 8000 });
      for (const p of problems) failures.push(`${where}: ${p}`);
    } catch (e) {
      failures.push(`${where} · ${adim}: ${String(e?.message ?? e).split('\n')[0]}`);
      await page.screenshot({ path: join(ROOT, `e2e/out/perakende-etiket-hata-${viewport}.png`) }).catch(() => undefined);
    } finally {
      await context.close().catch(() => undefined);
      if (satis) await a.call('patron', 'POST', `/orders/${satis.id}/cancel`, { reason: 'Tarama' }).catch(() => undefined);
    }
  }
  const ekUrunler = [havlu.id];
  try {
    for (let n = 1; n <= 36; n++) ekUrunler.push((await a.call('patron', 'POST', '/admin/products', { categoryId: kat.id, kdvRate: 16, name: `Hand Towel ${n}`, price: 45_000, listPrice: 60_000 })).id);
  } catch (e) {
    failures.push(`perakende · etiket, uzun liste · ürünler: ${String(e?.message ?? e).split('\n')[0]}`);
  }
  for (const viewport of ['kucuk-telefon', 'telefon', 'bilgisayar']) {
    const { context, page, problems } = await openContext(browser, viewport, a.tokens.kasa, {});
    const where = `perakende · ${viewport} · etiket, uzun liste`;
    const gorunur = (secici) => tamGorunur(page, secici);
    const dibe = () => page.evaluate(() => { const el = document.querySelector('.lp-leaf'); el.scrollTop = el.scrollHeight; return el.scrollTop; });
    let adim = 'ürünler';
    try {
      await page.goto(`${server.base}/etiket`, { waitUntil: 'domcontentloaded' });
      await settle(page);
      adim = 'boş listede okutma';
      await until(() => page.evaluate(() => document.documentElement.dataset.okuyucu === 'acik'), 8000, 'okuyucu dinleyicisi kurulmadı');
      // Tek okutma: soru kaydırmadan ekranda (telefonda satırın iki önizlemesi onu yukarı itmez). Ürünün bilgisi gelip satır açıldıktan sonra bakılır
      const soruEkranda = async (ne) => {
        await page.getByRole('img', { name: 'Bath Towel: Product label', exact: true }).waitFor({ timeout: 8000 });
        await page.waitForTimeout(400);
        if (!(await gorunur('[data-etiket-soru]'))) failures.push(`${where}: ${ne} etiket sorusu ekranda değil`);
      };
      await okut(page, HAVLU);
      await soruEkranda('indirimli ürün okutulunca');
      adim = 'indirimli ürün listeden çıkınca';
      // Son indirimli ürün çıkınca yanıt unutulur: sonra okutulan indirimli ürün yanıtlanmış gelmez
      await okut(page, KUMAS);
      await page.getByRole('textbox', { name: 'Linen Fabric: number of labels' }).waitFor({ timeout: 8000 });
      await page.locator('[data-etiket-soru]').getByRole('button', { name: 'Discount label', exact: true }).click({ timeout: 5000 });
      await page.getByRole('button', { name: 'Bath Towel: remove from the list', exact: true }).click({ timeout: 5000 });
      await page.locator('[data-etiket-soru]').waitFor({ state: 'detached', timeout: 5000 });
      await okut(page, HAVLU);
      await soruEkranda('listeye yeniden giren indirimli üründe');
      if ((await page.locator('[data-etiket-soru] [aria-pressed="true"]').count()) || (await page.locator('[data-etiket-bas]').isEnabled())) failures.push(`${where}: indirimli ürün listeye yeniden girince soru yanıtlanmış geliyor`);
      adim = 'son satırın zemini';
      await page.getByRole('button', { name: 'Linen Fabric: show in the preview', exact: true }).click({ timeout: 5000 });
      const kose = await page.locator('[data-etiket-listesi]').evaluate((el) => {
        const [satir, kart] = [el.lastElementChild, el.closest('section')].map((x) => getComputedStyle(x));
        return [satir.backgroundColor, satir.borderBottomLeftRadius, satir.borderBottomRightRadius, kart.borderBottomLeftRadius].map((x) => (x.endsWith('px') ? parseFloat(x) : x));
      });
      if (kose[0] === 'rgba(0, 0, 0, 0)' || kose[1] !== kose[3] - 1 || kose[2] !== kose[1]) failures.push(`${where}: seçili son satırın zemini kartın köşesine oturmuyor (${kose.join(', ')})`);
      await page.getByRole('button', { name: 'Clear the list', exact: true }).click({ timeout: 5000 });
      await page.evaluate(() => document.querySelector('.lp-leaf').scrollTo({ top: 0, behavior: 'instant' }));
      adim = 'ürünler';
      await page.getByRole('button', { name: 'Discounted', exact: true }).click({ timeout: 5000 });
      await page.getByText('38 products are discounted. Which label should print?', { exact: true }).waitFor({ timeout: 8000 });
      if (viewport !== 'bilgisayar') {
        adim = 'bildirim ve soru';
        // Bildirim soruyu örtmez: ikisi aynı anda ekranda
        await until(async () => (await page.locator('[role="status"] [data-tone="ok"]').count()) && (await gorunur('[data-etiket-soru]')), 3000, 'ürünler eklenince bildirim sorunun üstünde duruyor');
      }
      adim = 'nedene gitme';
      if (!((await dibe()) > 300)) failures.push(`${where}: liste ekrandan uzun değil, deneme bir şey göstermiyor`);
      await page.locator('[data-etiket-engel]').click({ timeout: 5000 });
      await until(() => gorunur('[data-etiket-soru]'), 5000, 'neden soruya götürmedi');
      if (await page.getByRole('group', { name: /: which label$/ }).count()) failures.push(`${where}: soru yanıtlanmadan satırlarda seçim var`);
      await page.locator('[data-etiket-soru]').getByRole('button', { name: 'Discount label', exact: true }).click({ timeout: 5000 });
      adim = 'basma düğmesi';
      await until(() => page.locator('[data-etiket-bas]').isEnabled(), 5000, 'düğme açılmadı');
      if (!(await gorunur('[data-etiket-bas]'))) failures.push(`${where}: basma düğmesi soruya yanıt verince ekranda değil`);
      adim = 'satırın etiketi';
      const secimler = page.getByRole('group', { name: /: which label$/ });
      if ((await secimler.count()) !== 38) failures.push(`${where}: ${await secimler.count()} satırda seçim var (38 beklenirdi)`);
      const yedinci = secimler.nth(6);
      if (await yedinci.evaluate((el) => el.scrollWidth > el.clientWidth || new Set([...el.children].map((b) => b.getBoundingClientRect().top)).size > 1)) failures.push(`${where}: satırın seçimi tek satıra sığmıyor`);
      await yedinci.getByRole('button', { name: 'Product label', exact: true }).click({ timeout: 5000 });
      await page.getByRole('button', { name: 'Print 38 labels, 37 discounted', exact: true }).waitFor({ timeout: 5000 });
      if (viewport === 'kucuk-telefon') {
        await denetle(page, [...problems], { viewport, role: 'kasa', ad: '/etiket › satırın etiketi', sinif: 'temiz', slug: 'etiket-akis-satir' });
        adim = 'karışık baskı';
        const { satirlar } = await a.call('kasa', 'GET', '/etiket/urunler?kaynak=indirimli&sayfa=1');
        const { etiketler } = await a.call('kasa', 'POST', '/etiket/onizleme', { productIds: satirlar.map((s) => s.productId) });
        const beklenen = Buffer.concat(satirlar.map((s, n) => {
          const e = etiketler.find((x) => x.productId === s.productId).etiket;
          return Buffer.from(dil.etiketBaytlari('tspl', cizim.etiketCiz(n === 6 ? { ...e, eskiFiyat: null } : e, olcu), { ...olcu, kopya: 1, koyuluk: 'normal' }));
        }));
        const once = giden().length;
        await page.locator('[data-etiket-bas]').click({ timeout: 5000 });
        await page.locator('[data-etiket-is="bitti"]').getByText('38 labels sent to the printer', { exact: true }).waitFor({ timeout: 30000 });
        if (!giden().subarray(once).equals(beklenen)) failures.push(`${where}: ürün etiketine çevrilen satırdan başkası da eski fiyatsız basıldı ya da sıra değişti`);
        continue;
      }
      adim = 'dokunulan satırın önizlemesi';
      for (const sira of [3, 19, 8]) {
        const satir = page.locator('[data-etiket-listesi] > li').nth(sira);
        const ad = (await satir.locator('button[aria-pressed]').first().getAttribute('aria-label')).replace(/: show in the preview$/, '');
        await satir.locator('button[aria-pressed]').first().click({ timeout: 5000 });
        await page.getByRole('img', { name: `${ad}: ${sira === 6 ? 'Product' : 'Discount'} label`, exact: true }).waitFor({ timeout: 5000 });
        await until(() => gorunur('[data-etiket-onizleme]'), 5000, `${sira + 1}. satıra dokununca önizleme ekranda değil`);
      }
      await page.screenshot({ path: join(ROOT, `e2e/out/perakende-${viewport}-etiket-uzun-liste.png`) });
      adim = 'listedeki ürünü okutma';
      await dibe();
      await okut(page, HAVLU);
      await until(async () => (await page.getByRole('textbox', { name: 'Bath Towel: number of labels' }).inputValue()) === '2', 8000, 'okutulan ürünün sayısı artmadı');
      await until(() => gorunur(`[data-urun="${havlu.id}"] [data-satir-ust]`), 5000, 'okutulan ürünün satırı ekranda değil');
      if (viewport !== 'telefon') continue;
      adim = 'baskı';
      await dibe();
      await page.locator('[data-etiket-bas]').click({ timeout: 5000 });
      await page.locator('[data-etiket-is="bitti"]').waitFor({ timeout: 20000 });
      await until(() => gorunur('[data-etiket-is]'), 5000, 'basınca işin kartı ekranda değil');

      adim = 'kâğıt bitince';
      await page.getByRole('button', { name: 'Print again', exact: true }).click({ timeout: 5000 });
      await page.getByText(/^\d+ products are discounted\./).waitFor({ timeout: 8000 });
      let asama = 'suruyor';
      await page.route('**/api/etiket', async (route) => {
        const yanit = await route.fetch();
        const govde = await yanit.json();
        await route.fulfill({ response: yanit, json: { ...govde, is: { ...govde.is, asama, neden: asama === 'bekliyor' ? 'kagit' : null } } });
      });
      const haber = (koyuluk) => a.call('mudur', 'PATCH', '/etiket/yazici', { koyuluk });
      await haber('koyu');
      await page.locator('[data-etiket-is="suruyor"]').waitFor({ state: 'attached', timeout: 8000 });
      await dibe();
      asama = 'bekliyor';
      await haber('normal');
      await page.locator('[data-etiket-is="bekliyor"]').waitFor({ state: 'attached', timeout: 8000 });
      await until(() => gorunur('[data-etiket-is]'), 5000, 'kâğıt bitince işin kartı ekranda değil');
      await page.getByText(/ask someone with the settings permission/).waitFor({ timeout: 5000 });
      await denetle(page, [...problems], { viewport: 'telefon', role: 'kasa', ad: '/etiket › kâğıt bitti', sinif: 'temiz', slug: 'etiket-akis-kagit' });
      await page.unroute('**/api/etiket');
    } catch (e) {
      failures.push(`${where} · ${adim}: ${String(e?.message ?? e).split('\n')[0]}`);
      await page.screenshot({ path: join(ROOT, `e2e/out/perakende-etiket-hata-uzun-liste-${viewport}.png`) }).catch(() => undefined);
    } finally {
      await context.close().catch(() => undefined);
    }
  }
  // Yanıtı yolda kaybolan baskı: bu arada başka cihazın işi basıldı, listeye yeni ürün okutuldu
  {
    const { context, page } = await openContext(browser, 'bilgisayar', a.tokens.kasa, {});
    const where = 'perakende · bilgisayar · etiket, kaybolan yanıt';
    let adim = 'açılış';
    const isler = [];
    try {
      await page.goto(`${server.base}/etiket`, { waitUntil: 'domcontentloaded' });
      await until(() => page.evaluate(() => document.documentElement.dataset.okuyucu === 'acik'), 8000, 'okuyucu dinleyicisi kurulmadı');
      await settle(page);
      await okut(page, KUMAS);
      await page.getByRole('button', { name: 'Print 1 label', exact: true }).waitFor({ timeout: 5000 });
      adim = 'yanıtsız baskı';
      let kopuk = true;
      await page.route('**/api/etiket', (route) => (kopuk ? route.abort() : route.continue()));
      await page.route('**/api/etiket/is', async (route) => {
        isler.push(route.request().postDataJSON());
        if (!kopuk) return route.continue();
        await route.fetch();
        await route.abort();
      });
      await page.locator('[data-etiket-bas]').click({ timeout: 5000 });
      // Yanıt kayboldu: basılmış olabilir, "basılamadı" denmez
      await page.getByText(/^It’s not certain whether the labels were printed/).first().waitFor({ timeout: 8000 });
      const bitti = (id) => until(async () => {
        const { is } = await a.call('kasa', 'GET', '/etiket');
        return is?.id === id && is.asama === 'bitti';
      }, 15000, 'iş bitmedi');
      await bitti(isler[0].id);
      const baska = { ...isler[0], id: randomUUID() };
      await a.call('kasa', 'POST', '/etiket/is', baska);
      await bitti(baska.id);
      adim = 'yeniden basma';
      kopuk = false;
      await okut(page, '6001234500036');
      await page.getByRole('textbox', { name: /^Egyptian Cotton.*: number of labels$/ }).waitFor({ timeout: 5000 });
      await page.locator('[data-etiket-bas]').click({ timeout: 5000 });
      await until(async () => !(await page.getByRole('textbox', { name: 'Linen Fabric: number of labels' }).count()), 8000, 'basılan ürün listede kaldı');
      const kumas = isler[0].satirlar[0].productId;
      if (isler.slice(1).some((x) => x.satirlar.some((s) => s.productId === kumas))) failures.push(`${where}: basılan ürün ikinci kez yazıcıya gitti`);
    } catch (e) {
      failures.push(`${where} · ${adim}: ${String(e?.message ?? e).split('\n')[0]}`);
      await page.screenshot({ path: join(ROOT, 'e2e/out/perakende-etiket-hata-kaybolan-yanit.png') }).catch(() => undefined);
    } finally {
      await context.close().catch(() => undefined);
    }
  }
  for (const id of ekUrunler) await a.call('patron', 'PATCH', `/admin/products/${id}`, { hidden: true }).catch(() => undefined);
  await etiketRafi(browser, server, a, kat.id, failures, denetle, giden, (alan) => Buffer.from(dil.etiketBaytlari('tspl', cizim.etiketCiz({ nitelik: '', birim: '', sku: null, para, ...alan }, olcu), { ...olcu, kopya: 1, koyuluk: 'normal' })));
  await etiketStoktan(browser, server, a, yastik, kat.id, failures, denetle);
  // Müdür: deneme etiketi yazıcıya gider, ölçü değişince önizlemenin ölçüsü de değişir
  const { context, page, problems } = await openContext(browser, 'bilgisayar', a.tokens.mudur, {});
  const where = 'perakende · bilgisayar · etiket yazıcısı';
  try {
    await page.goto(`${server.base}/etiket`, { waitUntil: 'domcontentloaded' });
    await settle(page);
    const once = giden().length;
    await page.getByRole('button', { name: 'Print a test label', exact: true }).click({ timeout: 5000 });
    await page.getByText('Sent to the printer', { exact: true }).first().waitFor({ timeout: 8000 });
    const deneme = Buffer.from(dil.etiketBaytlari('tspl', cizim.denemeEtiketi(olcu, 'Test label'), { ...olcu, kopya: 1, koyuluk: 'normal' }));
    if (!giden().subarray(once).equals(deneme)) failures.push(`${where}: deneme etiketinin baytları beklenen değil`);
    await page.getByRole('button', { name: '40 x 30', exact: true }).click({ timeout: 5000 });
    await page.getByText('40 x 30 mm', { exact: true }).waitFor({ timeout: 5000 });
    await page.getByRole('button', { name: '50 x 30', exact: true }).click({ timeout: 5000 });
    await page.getByText('50 x 30 mm', { exact: true }).waitFor({ timeout: 5000 });
    // Fiyatı değiştirebilen, indirim etiketinin olmadığı yerden indirimin verildiği yere gider
    await okut(page, KUMAS);
    await page.getByRole('heading', { name: 'Preview: Product label', exact: true }).waitFor({ timeout: 8000 });
    await page.getByRole('link', { name: 'Set a sale price' }).waitFor({ timeout: 5000 });
    for (const p of problems) failures.push(`${where}: ${p}`);
  } catch (e) {
    failures.push(`${where}: ${String(e?.message ?? e).split('\n')[0]}`);
    await page.screenshot({ path: join(ROOT, 'e2e/out/perakende-etiket-yazici-hata.png') }).catch(() => undefined);
  } finally {
    await context.close().catch(() => undefined);
  }
}

/**
 * Raftaki etiketler: ürün etiketi basılır, ürün indirime girince "Prices changed"de görünür; indirim etiketi basılınca oradan
 * çıkar, "Discount labels out"a girer. İndirim bitince "Sale ended"de: "Print product labels" ürünün etiketini kendi baytlarıyla
 * basar ve ürün listeden çıkar; ikinci turda "The old label is still underneath" satırı yazıcıya bir şey göndermeden kapatır.
 * En dar telefonda ve bilgisayarda, İngilizce. `bayt`: ürünün tek etiketinin yazıcıya giden baytları
 */
async function etiketRafi(browser, server, a, categoryId, failures, denetle, giden, bayt) {
  const KOD = '6001234500995';
  const AD = 'Face Towel';
  for (const viewport of ['kucuk-telefon', 'bilgisayar']) {
    const { context, page, problems } = await openContext(browser, viewport, a.tokens.kasa, {});
    const where = `perakende · ${viewport} · etiket, raf`;
    let adim = 'ürün';
    let urun = null;
    const fiyat = (price, listPrice) => a.call('patron', 'PATCH', `/admin/products/${urun.id}`, { price, listPrice });
    /** Kasa ürünü o listede tutuyor mu; ekran değil sunucu */
    const listede = async (liste) => (await a.call('kasa', 'GET', `/etiket/raf/urunler?liste=${liste}`)).satirlar.some((s) => s.productId === urun.id);
    const pencere = (ad) => page.getByRole('dialog', { name: ad, exact: true });
    const satir = (ad) => pencere(ad).locator(`[data-raf-urun="${urun.id}"]`);
    const ac = async (ad) => {
      await page.getByRole('button', { name: new RegExp(`^${ad}( \\d+)?$`) }).click({ timeout: 8000 });
      await satir(ad).waitFor({ timeout: 8000 });
    };
    const kapat = async (ad) => {
      await page.keyboard.press('Escape');
      await pencere(ad).waitFor({ state: 'hidden', timeout: 5000 });
    };
    /** Listede başka ürün varsa seçimi kalkar: yalnız bu ürün işaretli */
    const yalnizBu = async (ad) => {
      await pencere(ad).getByRole('checkbox', { name: 'Select all', exact: true }).uncheck({ timeout: 5000 });
      await satir(ad).getByRole('checkbox').check({ timeout: 5000 });
    };
    const bitti = async (oncekiIs) =>
      until(async () => {
        const { is } = await a.call('kasa', 'GET', '/etiket');
        return is && is.id !== oncekiIs && is.asama === 'bitti';
      }, 15000, 'baskı bitmedi');
    const sonIs = async () => (await a.call('kasa', 'GET', '/etiket')).is?.id;
    const okutBas = async (tur) => {
      const once = await sonIs();
      await okut(page, KOD);
      await page.getByRole('textbox', { name: `${AD}: number of labels` }).waitFor({ timeout: 8000 });
      if (tur) await page.locator('[data-etiket-soru]').getByRole('button', { name: tur, exact: true }).click({ timeout: 5000 });
      await page.getByRole('button', { name: tur ? 'Print 1 label, 1 discounted' : 'Print 1 label', exact: true }).click({ timeout: 5000 });
      await bitti(once);
    };
    const tara = async (ad) => {
      await settle(page);
      const turkce = (await pencere(ad).innerText()).split('\n').filter((x) => TR_INGILIZCE.test(x));
      if (turkce.length) failures.push(`${where} · ${ad}: İngilizce ekranda Türkçe: ${turkce.slice(0, 4).join(' | ')}`);
      await denetle(page, [...problems], { viewport, role: 'kasa', ad: `/etiket › ${ad}`, sinif: 'temiz', slug: `etiket-raf-${ad.toLowerCase().replaceAll(' ', '-')}` });
      problems.length = 0;
    };
    try {
      urun = await a.call('patron', 'POST', '/admin/products', { categoryId, kdvRate: 16, name: AD, price: 80_000, barcode: KOD });
      await page.goto(`${server.base}/etiket`, { waitUntil: 'domcontentloaded' });
      await until(() => page.evaluate(() => document.documentElement.dataset.okuyucu === 'acik'), 8000, 'okuyucu dinleyicisi kurulmadı');
      await settle(page);

      adim = 'ürün etiketi';
      await okutBas(null);
      if (await listede('degisen')) failures.push(`${where}: etiketi yeni basılan ürün fiyatı değişmiş sayılıyor`);

      adim = 'indirim başlayınca';
      await fiyat(60_000, 80_000);
      await until(() => listede('degisen'), 8000, 'indirime giren ürün "Prices changed"de değil');
      await ac('Prices changed');
      await satir('Prices changed').getByText(/^On the shelf .*800/).waitFor({ timeout: 5000 });
      await satir('Prices changed').getByText(/^On the till .*600, old price .*800/).waitFor({ timeout: 5000 });
      await tara('Prices changed');
      await kapat('Prices changed');

      adim = 'indirim etiketi';
      await okutBas('Discount label');
      if (await listede('degisen')) failures.push(`${where}: indirim etiketi doğru olan ürün hâlâ "Prices changed"de`);
      await ac('Discount labels out');
      await tara('Discount labels out');
      await kapat('Discount labels out');

      adim = 'indirim bitince';
      await fiyat(80_000, null);
      await until(() => listede('biten'), 8000, 'indirimi biten ürün "Sale ended"de değil');
      await ac('Sale ended');
      await tara('Sale ended');
      await yalnizBu('Sale ended');
      const [once, is] = [giden().length, await sonIs()];
      await pencere('Sale ended').getByRole('button', { name: 'Print product labels', exact: true }).click({ timeout: 5000 });
      await pencere('Sale ended').waitFor({ state: 'hidden', timeout: 8000 });
      await bitti(is);
      await page.locator('[data-etiket-is="bitti"]').getByText('1 label sent to the printer', { exact: true }).waitFor({ timeout: 15000 });
      if (!giden().subarray(once).equals(bayt({ ad: AD, fiyat: 80_000, eskiFiyat: null, barkod: KOD }))) failures.push(`${where}: "Print product labels" ürünün etiketini basmadı`);
      if ((await listede('biten')) || (await listede('rafta'))) failures.push(`${where}: ürün etiketi basılınca ürün listelerden çıkmadı`);

      adim = 'alttaki etiket duruyor';
      await fiyat(60_000, 80_000);
      await until(() => listede('degisen'), 8000, 'ikinci indirim listeye gelmedi');
      await okutBas('Discount label');
      await fiyat(80_000, null);
      await until(() => listede('biten'), 8000, 'ikinci indirimin bitişi listeye gelmedi');
      await ac('Sale ended');
      await yalnizBu('Sale ended');
      const [bosluk, sonuncu] = [giden().length, await sonIs()];
      await pencere('Sale ended').getByRole('button', { name: 'The old label is still underneath', exact: true }).click({ timeout: 5000 });
      await page.getByText('1 product left the list, nothing was printed', { exact: true }).first().waitFor({ timeout: 8000 });
      if ((await listede('biten')) || (await listede('rafta')) || (await listede('degisen'))) failures.push(`${where}: alttaki etiketi duran ürün listelerde kaldı`);
      if (giden().length !== bosluk || (await sonIs()) !== sonuncu) failures.push(`${where}: "The old label is still underneath" yazıcıya bir şey gönderdi`);
      for (const p of problems) failures.push(`${where}: ${p}`);
    } catch (e) {
      failures.push(`${where} · ${adim}: ${String(e?.message ?? e).split('\n')[0]}`);
      await page.screenshot({ path: join(ROOT, `e2e/out/perakende-etiket-hata-raf-${viewport}.png`) }).catch(() => undefined);
    } finally {
      await context.close().catch(() => undefined);
      // Barkod sonraki genişlikte yeniden kullanılır
      if (urun) await a.call('patron', 'PATCH', `/admin/products/${urun.id}`, { hidden: true, barcode: null }).catch(() => undefined);
    }
  }
}

/** Hata satırına: sayfanın adresi ve ekrandaki bildirimler */
async function sayfaHali(page) {
  if (!page) return '';
  const bildirimler = await page.locator('[role="alert"]:visible, [role="status"]:visible').allInnerTexts().catch(() => []);
  const metin = bildirimler.map((x) => x.replace(/\s+/g, ' ').trim()).filter(Boolean);
  return ` (${new URL(page.url()).pathname}${metin.length ? `; ekranda: ${metin.join(' | ')}` : ''})`;
}

/**
 * Etiket sayısı stoktan: panelin uygulanan mal kabulünün (#1, 10 yastık) "Print labels"ı Etiket bas'ı 1 etiketle açar, gelen
 * adet satırda yazar; "As many as were received" ve "As many as on the shop floor" sayıyı doldurur (kasanın satış
 * alanındaki adediyle aynı), elle yazılan sayı seçim değişince kalır ve o kadar basılır. Stok yetkisi olmayan kasiyer seçimi de
 * işin sayısını da görmez; raf listesinde o etiketin sayısı boş gelir, kasiyer sayıp yazmadan listeye alamaz. En dar telefonda ve
 * bilgisayarda, İngilizce
 */
async function etiketStoktan(browser, server, a, yastik, kategori, failures, denetle) {
  // Ebadı (50x70) adında değil, altındaki satırda
  const AD = 'Cotton Pillow';
  const SAYILAN = 'Table Runner';
  for (const viewport of ['kucuk-telefon', 'bilgisayar']) {
    const where = `perakende · ${viewport} · etiket, stoktan`;
    let adim = 'belge';
    let sayilan = null;
    const acilan = [];
    const ac = async (kim) => {
      const y = await openContext(browser, viewport, a.tokens[kim], {});
      acilan.push(y);
      return y;
    };
    try {
      await until(async () => (await a.call('patron', 'GET', '/stock/belgeler')).uygulananlar.some((u) => u.belge === 1 && u.etiket), 90_000, 'mal kabul #1 etiketi basılacak belge değil');
      const { page, problems } = await ac('mudur');
      await page.goto(`${server.base}/yonetim/stok`, { waitUntil: 'domcontentloaded' });
      const dugme = page.getByRole('button', { name: /^Print labels: #1 / });
      await dugme.waitFor({ timeout: 15000 });
      await settle(page);
      await denetle(page, [...problems], { viewport, role: 'mudur', ad: '/yonetim/stok › Print labels', sinif: 'temiz', slug: 'etiket-belge' });
      problems.length = 0;
      await dugme.click({ timeout: 5000 });
      const adet = page.getByRole('textbox', { name: `${AD}: number of labels` });
      const bekle = (n) => until(async () => (await adet.inputValue()) === String(n), 8000, `${n} etiket yok`);
      await adet.waitFor({ timeout: 8000 });
      await bekle(1);
      await page.getByText('Received: 10', { exact: true }).waitFor({ timeout: 5000 });
      const secim = page.locator('[data-etiket-sayi]');
      const sec = (ad) => secim.getByRole('button', { name: ad, exact: true }).click({ timeout: 5000 });

      adim = 'gelen adet';
      await sec('As many as were received');
      await bekle(10);

      adim = 'satış alanındaki adet';
      const { sayilar } = await a.call('mudur', 'POST', '/etiket/sayilar', { productIds: [yastik.id] });
      await sec('As many as on the shop floor');
      await bekle(sayilar[yastik.id].kopya);
      await settle(page);
      await denetle(page, [...problems], { viewport, role: 'mudur', ad: '/etiket › shop floor', sinif: 'temiz', slug: 'etiket-stoktan' });
      problems.length = 0;

      adim = 'elle yazılan sayı';
      await adet.fill('3');
      await adet.press('Enter');
      await sec('1 label');
      await bekle(3);

      adim = 'baskı';
      const once = (await a.call('mudur', 'GET', '/etiket')).is?.id;
      const soru = page.locator('[data-etiket-soru]');
      if (await soru.count()) await soru.getByRole('button', { name: 'Product label', exact: true }).click({ timeout: 5000 });
      await page.locator('[data-etiket-bas]').click({ timeout: 5000 });
      await until(async () => {
        const { is } = await a.call('mudur', 'GET', '/etiket');
        return is && is.id !== once && is.asama === 'bitti' && is.toplam === 3 && is.stoktan;
      }, 15000, '3 etiketlik baskı bitmedi');
      for (const p of problems) failures.push(`${where}: ${p}`);

      adim = 'kasiyer';
      const { is } = await a.call('kasa', 'GET', '/etiket');
      if (!is?.sayiGizli || is.toplam !== 1 || is.satirlar.length) failures.push(`${where}: kasiyere işin sayısı gitti: ${JSON.stringify(is)}`);
      const kasiyer = await ac('kasa');
      await kasiyer.page.goto(`${server.base}/etiket`, { waitUntil: 'domcontentloaded' });
      await kasiyer.page.getByText('Only people with the stock permission see the number of labels', { exact: true }).waitFor({ timeout: 8000 });
      await until(() => kasiyer.page.evaluate(() => document.documentElement.dataset.okuyucu === 'acik'), 8000, 'okuyucu dinleyicisi kurulmadı');
      await okut(kasiyer.page, '6001234500012');
      await kasiyer.page.getByRole('textbox', { name: `${AD}: number of labels` }).waitFor({ timeout: 8000 });
      if (await kasiyer.page.locator('[data-etiket-sayi]').count()) failures.push(`${where}: stok yetkisi olmayan kasiyer sayı seçimini görüyor`);

      adim = 'kasiyer, raftaki sayı';
      sayilan = await a.call('patron', 'POST', '/admin/products', { categoryId: kategori, kdvRate: 16, name: SAYILAN, price: 80_000 });
      const { ayar } = await a.call('mudur', 'GET', '/etiket');
      const stoktan = await a.call('mudur', 'POST', '/etiket/is', { id: randomUUID(), ruloSurumu: ayar.surum, satirlar: [{ productId: sayilan.id, kopya: 3, fiyat: 80_000, eski: null, stoktan: true }] });
      await until(async () => {
        const son = (await a.call('mudur', 'GET', '/etiket')).is;
        return son?.id === stoktan.id && son.asama === 'bitti';
      }, 15000, '3 etiketlik baskı bitmedi');
      await a.call('patron', 'PATCH', `/admin/products/${sayilan.id}`, { price: 70_000 });
      await kasiyer.page.getByRole('button', { name: /^Prices changed \d+$/ }).click({ timeout: 8000 });
      const pencere = kasiyer.page.getByRole('dialog', { name: 'Prices changed', exact: true });
      const satir = pencere.locator(`[data-raf-urun="${sayilan.id}"]`);
      const sayi = satir.getByRole('textbox', { name: `${SAYILAN}: number of labels on the shelf` });
      await sayi.waitFor({ timeout: 8000 });
      if ((await sayi.inputValue()) !== '' || (await satir.getByRole('checkbox').isChecked())) failures.push(`${where}: kasiyere sayılmamış ürün sayısıyla ya da işaretli geldi`);
      await satir.getByRole('checkbox').check({ timeout: 5000 });
      const ekle = pencere.getByRole('button', { name: /^Add .*to the list$/ });
      if (!(await ekle.isDisabled())) failures.push(`${where}: kasiyer saymadığı ürünü listeye alabiliyor`);
      await settle(kasiyer.page);
      await denetle(kasiyer.page, [...kasiyer.problems], { viewport, role: 'kasa', ad: '/etiket › Prices changed, count', sinif: 'temiz', slug: 'etiket-raf-say' });
      kasiyer.problems.length = 0;
      await sayi.fill('2');
      await ekle.click({ timeout: 5000 });
      await pencere.waitFor({ state: 'hidden', timeout: 5000 });
      const listedeki = kasiyer.page.getByRole('textbox', { name: `${SAYILAN}: number of labels on the shelf` });
      await until(async () => (await listedeki.inputValue()) === '2', 8000, 'kasiyerin yazdığı sayı listeye gelmedi');
      for (const p of kasiyer.problems) failures.push(`${where}: ${p}`);
    } catch (e) {
      failures.push(`${where} · ${adim}: ${String(e?.message ?? e).split('\n')[0]}${await sayfaHali(acilan.at(-1)?.page)}`);
      await acilan.at(-1)?.page.screenshot({ path: join(ROOT, `e2e/out/perakende-etiket-hata-stoktan-${viewport}.png`) }).catch(() => undefined);
    } finally {
      for (const { context } of acilan) await context.close().catch(() => undefined);
      if (sayilan) await a.call('patron', 'PATCH', `/admin/products/${sayilan.id}`, { hidden: true }).catch(() => undefined);
    }
  }
}

/**
 * Kasada okuyucuyla mal kabul (KP-55a): panelde açık mal kabul #7 Yönetim › Stok'ta görünür; okuyucu gibi hızlı yazılan kod
 * (odak pencerenin başlığındayken de) Enter'la okutulur, adetli okutma da; olaylar 2 sn içinde toplu gider, panel her olayı
 * kimliğiyle bir kez alır (uuid, kişi, kasanın saati); satırlar "Panelde" olur. "Geri al" eksi adetli olayı asılın kimliğiyle
 * gönderir. Tarayıcı çevrimdışıyken (bilgisayarın ağı düştü, kasanın sunucusu yerinde) okutma beklemeden bir kez gider. Odak
 * adet kutusundayken okutulan barkod adede eklenmez: yazılı adetle okutulur, yavaş okuyucununki okutma olmaz. Kasaya yazılıp
 * yanıtı yolda kaybolan okutma "Sayıldığı doğrulanmadı" diye kalır, sayfa yenilense de aynı kimlikle gider ve panele bir kez
 * ulaşır. Pencere taranır
 */
async function malKabulAkisi(browser, server, a, fake, failures, denetle) {
  const viewport = 'bilgisayar';
  const where = `perakende · ${viewport} · mal kabul okutması`;
  const { context, page, problems } = await openContext(browser, viewport, a.tokens.patron);
  let adim = 'açık belge';
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
  const once = fake.olaylar.size;
  const yeni = () => [...fake.olaylar.values()].slice(once);
  /** Kasa kurulum (deneme) modundaydı: akış sonunda geri açılır (gerçek kullanım başlamadı) */
  let denemeyiAc = false;
  try {
    await until(async () => (await a.call('patron', 'GET', '/stock/belgeler')).acik?.some((b) => b.belge === 7), 90_000, 'açık mal kabul #7 kasaya gelmedi');
    const pencereyiAc = async () => {
      await page.goto(`${server.base}/yonetim/stok`, { waitUntil: 'domcontentloaded' });
      await settle(page);
      const bolum = page.getByRole('heading', { name: 'Açık belgeler' });
      await bolum.scrollIntoViewIfNeeded({ timeout: 10_000 });
      await page.getByRole('button', { name: 'Okut: Mal kabul #7', exact: true }).click({ timeout: 5000 });
      const d = page.getByRole('dialog', { name: 'Mal kabul okutması' });
      await d.getByRole('heading', { name: 'Mal kabul #7' }).waitFor({ timeout: 5000 });
      return d;
    };

    adim = 'deneme modu';
    // Deneme modunda okutma panelin gerçek belgesine yazılırdı: uç 409, pencerede uyarı ve kapalı alan, panele istek yok
    const ayar = await a.call('patron', 'GET', '/admin/settings');
    denemeyiAc = ayar.demoMode === true;
    if (denemeyiAc) {
      let d = await pencereyiAc();
      await d.getByText(/^Kasa deneme modunda/).waitFor({ timeout: 5000 });
      if (!(await d.getByRole('textbox', { name: 'Barkod ya da stok kodu' }).isDisabled())) failures.push(`${where}: deneme modunda kod alanı açık`);
      const r = await fetch(`${server.base}/api/stock/mal-kabul/7/okut`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${a.tokens.patron}` }, body: JSON.stringify({ kod: '6001234500012' }) });
      const j = await r.json().catch(() => ({}));
      if (r.status !== 409 || j.code !== 'training_mode') failures.push(`${where}: deneme modunda okutma ${r.status} ${j.code ?? ''} (409 training_mode beklenirdi)`);
      await a.call('patron', 'PUT', '/admin/settings', { demoMode: false });
    }
    const d = await pencereyiAc();

    adim = 'okuyucu';
    // Odak pencerenin başlığında: okuyucunun ilk karakteri kod alanına yönlenir, 5 ms aralıklı 13 hane ve Enter
    await d.getByRole('heading', { name: 'Mal kabul #7' }).click();
    await page.keyboard.type('6001234500012', { delay: 5 });
    await page.keyboard.press('Enter');
    // Adetli okutma: adet alanı, sonra kod
    await d.getByRole('textbox', { name: 'Adet' }).fill('3');
    await d.getByRole('textbox', { name: 'Barkod ya da stok kodu' }).fill('PIL-WHT-5070');
    await page.keyboard.press('Enter');
    await until(async () => yeni().length >= 2, 15_000, `panel iki okutma almadı (aldığı: ${yeni().length})`);
    const [o1, o2] = yeni();
    if (!UUID.test(o1.id) || !UUID.test(o2.id) || o1.id === o2.id) failures.push(`${where}: olay kimlikleri uuid değil ya da aynı: ${o1.id}, ${o2.id}`);
    if (o1.belge !== 7 || o1.adet !== 1 || o1.barkod !== '6001234500012' || o2.adet !== 3 || o2.barkod !== 'PIL-WHT-5070') failures.push(`${where}: olaylar beklenen gibi değil: ${JSON.stringify([o1, o2])}`);
    if (!o1.kisi || Number.isNaN(Date.parse(o1.zaman)) || o1.geriAlinan !== null) failures.push(`${where}: olayın kişisi, anı ya da geri alma alanı eksik: ${JSON.stringify(o1)}`);
    await until(async () => (await d.getByText('Panelde', { exact: true }).count()) >= 2, 10_000, 'okutmalar "Panelde" olmadı');
    if ((await d.getByText('Cotton Pillow', { exact: false }).count()) < 2) failures.push(`${where}: okutulan ürünün adı satırda yok`);
    await settle(page);
    await denetle(page, [...problems], { viewport, role: 'patron', ad: 'mal kabul okutması › okutmalar', sinif: 'temiz', slug: 'mal-kabul-akis' });
    problems.length = 0;

    adim = 'geri al';
    // En yeni satır (adet 3) geri alınır: eksi olay asılın kimliğiyle
    await d.getByRole('button', { name: 'Geri al', exact: true }).first().click({ timeout: 5000 });
    await until(async () => yeni().length >= 3, 15_000, 'geri alma panele gitmedi');
    const g = yeni()[2];
    if (g.adet !== -3 || g.geriAlinan !== o2.id) failures.push(`${where}: geri alma olayı ${JSON.stringify(g)} (adet −3, geri alınan ${o2.id} beklenirdi)`);
    await d.getByText('Geri alındı', { exact: true }).waitFor({ timeout: 10_000 });
    // Her olay panele bir kez gitti (yeniden gönderim yok)
    const gonderilen = fake.olayGovdeleri.flatMap((b) => b.olaylar).filter((o) => yeni().some((x) => x.id === o.id));
    if (gonderilen.length !== 3) failures.push(`${where}: üç olay ${gonderilen.length} kez gönderildi`);

    adim = 'tarayıcı çevrimdışı';
    await page.evaluate(() => window.dispatchEvent(new Event('offline')));
    await d.getByRole('heading', { name: 'Mal kabul #7' }).click();
    await okut(page, '6001234500012');
    await until(async () => yeni().length >= 4, 8000, 'çevrimdışı okutma panele gitmedi').catch((e) => failures.push(`${where} · ${adim}: ${e.message}`));
    await page.evaluate(() => window.dispatchEvent(new Event('online')));

    adim = 'adet kutusunda okutma';
    await until(async () => yeni().length >= 4, 15_000, 'çevrimdışı okutma ağ dönünce de gitmedi');
    const adetKutusu = d.getByRole('textbox', { name: 'Adet' });
    const kodAlani = d.getByRole('textbox', { name: 'Barkod ya da stok kodu' });
    await adetKutusu.click();
    await adetKutusu.selectText();
    await page.keyboard.type('12', { delay: 120 });
    await page.waitForTimeout(150);
    await okut(page, '6001234500012');
    await until(async () => yeni().length >= 5, 8000, `okutma gitmedi (adet kutusu: ${await adetKutusu.inputValue()})`).catch((e) => failures.push(`${where} · ${adim}: ${e.message}`));
    const o5 = yeni()[4];
    if (o5 && (o5.adet !== 12 || o5.barkod !== '6001234500012')) failures.push(`${where} · ${adim}: ${JSON.stringify(o5)} (12 adet beklenirdi)`);
    // Yavaş okuyucu (tuşları 90 ms arayla): rakamları kutuya düşer, adet 1'e döner, odak kod alanına geçer, okutma yok
    await adetKutusu.click();
    await page.keyboard.type('6001234500012', { delay: 90 });
    await page.keyboard.press('Enter');
    const kutular = [await adetKutusu.inputValue(), await kodAlani.inputValue(), await kodAlani.evaluate((el) => el === document.activeElement)];
    if (JSON.stringify(kutular) !== '["1","",true]') failures.push(`${where} · ${adim}: yavaş okuyucudan sonra adet, kod ve odak ${JSON.stringify(kutular)}`);
    // Elle yazılan adet Enter'la kod alanına geçince kalır
    await adetKutusu.click();
    await adetKutusu.selectText();
    await page.keyboard.type('7', { delay: 120 });
    await page.keyboard.press('Enter');
    await okut(page, 'PIL-WHT-5070');
    await until(async () => yeni().length >= 6, 8000, 'adetten sonra okutma gitmedi').catch((e) => failures.push(`${where} · ${adim}: ${e.message}`));
    const o6 = yeni()[5];
    if (o6 && (o6.adet !== 7 || o6.barkod !== 'PIL-WHT-5070')) failures.push(`${where} · ${adim}: ${JSON.stringify(o6)} (7 adet beklenirdi)`);
    if (yeni().length > 6) failures.push(`${where} · ${adim}: ${yeni().length} olay gitti (6 beklenirdi)`);

    adim = 'yanıtı kaybolan okutma';
    for (const p of problems.splice(0)) failures.push(`${where}: ${p}`);
    const okutmaYolu = '**/api/stock/belge/7/okut';
    const istekler = [];
    await page.route(okutmaYolu, async (route) => {
      istekler.push(route.request().postDataJSON());
      // Kasa yazar, yanıt sayfaya ulaşmaz
      if (istekler.length === 1) await route.fetch();
      await route.abort('connectionfailed');
    });
    await kodAlani.click();
    await okut(page, '6001234500012');
    await d.getByText('Sayıldığı doğrulanmadı', { exact: true }).waitFor({ timeout: 8000 });
    await d.getByText('Kasadan yanıt gelmedi', { exact: true }).waitFor({ timeout: 5000 });
    problems.length = 0;
    await denetle(page, [], { viewport, role: 'patron', ad: 'mal kabul okutması › yanıtsız okutma', sinif: 'temiz', slug: 'mal-kabul-yanitsiz' });
    await until(async () => istekler.length >= 2, 10_000, 'yanıtsız okutma kendiliğinden yeniden gitmedi');
    // Sayfa yenilenir: okutma kaybolmaz, stok ekranı açılınca aynı kimlikle gider ve sayıldığı söylenir
    await page.unroute(okutmaYolu);
    await page.route(okutmaYolu, async (route) => {
      istekler.push(route.request().postDataJSON());
      await route.continue();
    });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.getByText(/^Okutma sayıldı: /).first().waitFor({ timeout: 15_000 });
    await until(async () => yeni().length >= 7, 10_000, 'yanıtı kaybolan okutma panele gitmedi');
    await page.waitForTimeout(3000);
    if (new Set(istekler.map((i) => i.id)).size !== 1 || !UUID.test(istekler[0]?.id ?? '')) failures.push(`${where} · ${adim}: istekler ayrı kimlikle gitti: ${JSON.stringify(istekler)}`);
    if (yeni().length !== 7 || yeni()[6].id !== istekler[0].id || yeni()[6].adet !== 1) failures.push(`${where} · ${adim}: panele ${yeni().length} olay gitti (7 beklenirdi): ${JSON.stringify(yeni().slice(6))}`);
    if (await page.getByText('Sayıldığı doğrulanmadı', { exact: true }).count()) failures.push(`${where} · ${adim}: sayılan okutma ekranda bekliyor`);
    await page.unroute(okutmaYolu);
    problems.length = 0;
    for (const h of fake.olayHatalari) failures.push(`${where}: gövde panelin şemasına uymuyor: ${h}`);
    for (const p of problems) failures.push(`${where}: ${p}`);
  } catch (e) {
    failures.push(`${where} · ${adim}: ${String(e?.message ?? e).split('\n')[0]}`);
    await page.screenshot({ path: join(ROOT, 'e2e/out/perakende-mal-kabul-hata.png') }).catch(() => undefined);
  } finally {
    await context.close().catch(() => undefined);
    if (denemeyiAc) await a.call('patron', 'PUT', '/admin/settings', { demoMode: true }).catch((e) => failures.push(`${where}: deneme modu geri açılmadı: ${e?.message ?? e}`));
  }
}

/**
 * Kasada okuyucuyla sayım ve stok çıkışı (KP-55b, KP-55c): panelde iç depoda kategori sayımı #8 ve Mağaza'da çıkış #9 açılır
 * (#10 kasanın bilmediği türde: listede görünmez). Okuyucu gibi yazılan kod o belgeye bir kez gider. Kör sayım: pencere
 * açıkken arkadaki stok listesi görünmez, uç yalnız bu kasanın okuttuklarını verir. Sonra İngilizce kasada (320 px telefon ve
 * bilgisayar) liste ve iki pencere taranır, Türkçe söz yok. Sonunda belgeler panelde kapanır: açık sayım "Ürün bul"un stok
 * adedini gizler, sonraki akışlar adedi bekler
 */
async function sayimAkisi(browser, server, a, fake, failures, denetle) {
  const YASTIK = '6001234500012';
  const once = fake.olaylar.size;
  const yeni = () => [...fake.olaylar.values()].slice(once);
  /** Listeyi panelden alır (elle en sık 30 sn: 429 gelirse yeniden denenir) ve koşulu bekler */
  const listeyiAl = (kosul, ne) => until(async () => kosul((await a.call('patron', 'POST', '/stock/belgeler/al')).acik ?? []), 60_000, ne);
  const pencereyiAc = async (page, dugme, etiket, baslik) => {
    await page.goto(`${server.base}/yonetim/stok`, { waitUntil: 'domcontentloaded' });
    await settle(page);
    const b = page.getByRole('button', { name: dugme, exact: true });
    await b.scrollIntoViewIfNeeded({ timeout: 10_000 });
    await b.click({ timeout: 5000 });
    const d = page.getByRole('dialog', { name: etiket });
    await d.getByRole('heading', { name: baslik, exact: true }).waitFor({ timeout: 5000 });
    return d;
  };
  let where = 'perakende · bilgisayar · sayım okutması';
  let adim = 'açık belgeler';
  let denemeyiAc = false;
  let context;
  let page;
  let problems;
  try {
    const acildi = new Date(Date.now() - 2 * 60_000).toISOString();
    fake.ekAcik.push({ id: 8, tur: 'sayim', kapsam: 'bolum', yer: DEPO.ad, acildi }, { id: 9, tur: 'cikis', acildi }, { id: 10, tur: 'zimmet', acildi });
    await listeyiAl((acik) => acik.some((b) => b.belge === 8), 'açık sayım #8 kasaya gelmedi');
    const acik = (await a.call('patron', 'GET', '/stock/belgeler')).acik.map((b) => [b.belge, b.tur, b.kapsam ?? null, b.yer ?? null]);
    const beklenen = [[7, 'mal_kabul', null, null], [8, 'sayim', 'bolum', DEPO.ad], [9, 'cikis', null, null]];
    if (JSON.stringify(acik) !== JSON.stringify(beklenen)) failures.push(`${where}: açık belgeler ${JSON.stringify(acik)} (${JSON.stringify(beklenen)} beklenirdi)`);
    denemeyiAc = (await a.call('patron', 'GET', '/admin/settings')).demoMode === true;
    if (denemeyiAc) await a.call('patron', 'PUT', '/admin/settings', { demoMode: false });

    ({ context, page, problems } = await openContext(browser, 'bilgisayar', a.tokens.patron));
    for (const [belge, dugme, etiket, baslik] of [
      [8, `Okut: Sayım #8 · ${DEPO.ad}`, 'Sayım okutması', `Sayım #8 · ${DEPO.ad}`],
      [9, 'Okut: Stok çıkışı #9', 'Stok çıkışı okutması', 'Stok çıkışı #9'],
    ]) {
      adim = `belge ${belge}`;
      where = `perakende · bilgisayar · ${etiket.toLocaleLowerCase('tr')}`;
      const d = await pencereyiAc(page, dugme, etiket, baslik);
      const liste = page.locator('main').getByText('Cotton Pillow', { exact: true }).first();
      if (belge === 8) {
        await d.getByText(/^Kategori sayımı · /).waitFor({ timeout: 5000 });
        if (await liste.isVisible()) failures.push(`${where}: sayım penceresinin arkasında stok listesi görünüyor`);
      }
      const n = yeni().length;
      // Odak pencerenin başlığında: okuyucunun ilk karakteri kod alanına yönlenir
      await d.getByRole('heading', { name: baslik, exact: true }).click();
      await page.keyboard.type(YASTIK, { delay: 5 });
      await page.keyboard.press('Enter');
      await until(async () => yeni().length > n, 15_000, 'okutma panele gitmedi');
      await d.getByText('Panelde', { exact: true }).waitFor({ timeout: 10_000 });
      const olaylar = yeni().slice(n);
      if (olaylar.length !== 1 || olaylar[0].belge !== belge || olaylar[0].adet !== 1 || olaylar[0].barkod !== YASTIK) failures.push(`${where}: panele giden olaylar ${JSON.stringify(olaylar)}`);
      const gonderilen = fake.olayGovdeleri.flatMap((g) => g.olaylar).filter((o) => o.id === olaylar[0]?.id).length;
      if (gonderilen !== 1) failures.push(`${where}: olay ${gonderilen} kez gönderildi`);
      const yanit = await a.call('patron', 'GET', `/stock/belge/${belge}`);
      if (Object.keys(yanit).sort().join() !== 'acik,bekleyen,belge,egitim,eksik,okutmalar,toplam,yazilmadi' || yanit.toplam !== 1) failures.push(`${where}: pencerenin yanıtı ${JSON.stringify(yanit)}`);
      await settle(page);
      await denetle(page, [...problems], { viewport: 'bilgisayar', role: 'patron', ad: `${etiket.toLocaleLowerCase('tr')} › okutmalar`, sinif: 'temiz', slug: `okutma-${belge}` });
      problems.length = 0;
      await page.keyboard.press('Escape');
      await d.waitFor({ state: 'detached', timeout: 5000 });
      if (!(await liste.isVisible())) failures.push(`${where}: pencere kapanınca stok listesi geri gelmedi`);
    }
    await context.close();
    for (const h of fake.olayHatalari) failures.push(`${where}: gövde panelin şemasına uymuyor: ${h}`);

    // Seçimsiz cihaz şubenin dilinde: satırlar ve iki pencere; ürün ve kişi adı ile Asil panelinin adı dışında Türkçe yok
    const turkce = async (kok) => {
      const metin = await kok.evaluate((el) => [el.innerText, ...[...el.querySelectorAll('[aria-label], [title], [placeholder]')].flatMap((e) => ['aria-label', 'title', 'placeholder'].map((k) => e.getAttribute(k) ?? ''))].flatMap((x) => x.split('\n')));
      return [...new Set(metin.map((x) => x.trim()).filter((x) => x && TR_INGILIZCE.test(x)))];
    };
    for (const viewport of ['kucuk-telefon', 'bilgisayar']) {
      where = `perakende · ${viewport} · okutma İngilizce`;
      ({ context, page, problems } = await openContext(browser, viewport, a.tokens.patron, {}));
      for (const [belge, dugme, etiket, baslik] of [
        [8, `Scan: Stock count #8 · ${DEPO.ad}`, 'Stock count scanning', `Stock count #8 · ${DEPO.ad}`],
        [9, 'Scan: Write-off #9', 'Write-off scanning', 'Write-off #9'],
      ]) {
        adim = baslik;
        const d = await pencereyiAc(page, dugme, etiket, baslik);
        await d.getByText('In the panel', { exact: true }).waitFor({ timeout: 8000 });
        if (belge === 8) await d.getByText(/^Category count · /).waitFor({ timeout: 5000 });
        const kalan = [...(await turkce(page.locator('main'))), ...(await turkce(d))];
        if (kalan.length) problems.push(`İngilizcede Türkçe kaldı: ${kalan.slice(0, 6).join(' | ')}`);
        await denetle(page, [...problems], { viewport, role: 'patron', ad: `okutma İngilizce › ${baslik}`, sinif: 'temiz', slug: `okutma-en-${belge}` });
        problems.length = 0;
        if (belge !== 8) continue;
        // Yanıtsız kalan, sonra reddedilen okutma: ekranda nedeniyle kalır, kaldırılınca gider; kasaya hiçbir şey yazılmaz
        const yol = '**/api/stock/belge/8/okut';
        let kacinci = 0;
        await page.route(yol, (route) =>
          kacinci++ === 0
            ? route.abort('connectionfailed')
            : route.fulfill({ status: 409, json: { error: 'Belge #8 panelde açık değil', code: 'belge_kapali', anahtar: 'hata.belge_kapali', degerler: { belge: 8 } } }),
        );
        await d.getByRole('textbox', { name: 'Barcode or SKU' }).fill(YASTIK);
        await page.keyboard.press('Enter');
        await d.getByText('Not confirmed yet', { exact: true }).waitFor({ timeout: 8000 });
        const belirsiz = await turkce(d);
        await d.getByText('Not counted', { exact: true }).waitFor({ timeout: 15_000 });
        await d.getByText(/^Document #8 isn/).waitFor({ timeout: 5000 });
        const yanitsiz = [...belirsiz, ...(await turkce(d))];
        problems.length = 0;
        if (yanitsiz.length) problems.push(`İngilizcede Türkçe kaldı: ${yanitsiz.slice(0, 6).join(' | ')}`);
        await denetle(page, [...problems], { viewport, role: 'patron', ad: `okutma İngilizce › ${baslik} › sayılmayan`, sinif: 'temiz', slug: `okutma-en-sayilmayan` });
        problems.length = 0;
        await d.getByRole('button', { name: 'Remove', exact: true }).click({ timeout: 5000 });
        await d.getByText('Not counted', { exact: true }).waitFor({ state: 'detached', timeout: 5000 });
        await page.unroute(yol);
        // Kasanın yazıp panelin belgeye almadığı okutma: "sayılmadı" kalır, yeniden gönderme sunulmaz
        await page.route(yol, (route) => {
          const g = route.request().postDataJSON();
          return route.fulfill({ json: { id: g.id, ad: null, barkod: g.kod, adet: g.adet, at: Date.now(), durum: 'yazilmadi', geriAlinan: null, geriAlindi: false } });
        });
        await d.getByRole('textbox', { name: 'Barcode or SKU' }).fill(YASTIK);
        await page.keyboard.press('Enter');
        await d.getByText('Not counted', { exact: true }).waitFor({ timeout: 8000 });
        await d.getByText(/^The Asil admin panel didn’t record this scan/).waitFor({ timeout: 5000 });
        if (await d.getByRole('button', { name: 'Send again', exact: true }).count()) failures.push('panelin yazmadığı okutmada "Send again" düğmesi var');
        // Telefonda hata bildirimi (10 sn) düğmenin üstüne gelebilir
        await d.getByRole('button', { name: 'Remove', exact: true }).click({ timeout: 15_000 });
        await d.getByText('Not counted', { exact: true }).waitFor({ state: 'detached', timeout: 5000 });
        await page.unroute(yol);
      }
      await context.close();
    }
  } catch (e) {
    failures.push(`${where} · ${adim}: ${String(e?.message ?? e).split('\n')[0]}`);
    await page?.screenshot({ path: join(ROOT, 'e2e/out/perakende-sayim-hata.png') }).catch(() => undefined);
  } finally {
    await context?.close().catch(() => undefined);
    if (denemeyiAc) await a.call('patron', 'PUT', '/admin/settings', { demoMode: true }).catch((e) => failures.push(`${where}: deneme modu geri açılmadı: ${e?.message ?? e}`));
    fake.ekAcik.length = 0;
    await listeyiAl((acik) => !acik.some((b) => b.belge !== 7), 'kapanan belgeler kasanın listesinden düşmedi').catch((e) => failures.push(`${where}: ${e.message}`));
  }
}

/** Yalnız etiket yazıcısının denendiği mağaza kasası (`sanal`: ASILPOS_ETIKET_SANAL), içinde barkodlu tek ürünle */
async function etiketKasasi(sanal, barkod) {
  const port = await freePort();
  const fake = fakePanel(port);
  await fake.listen();
  const adres = `http://127.0.0.1:${port}`;
  let server = null;
  const kapat = async () => {
    await server?.stop();
    await fake.close();
  };
  try {
    server = await startServer({
      jobs: true,
      env: { LAFMALIYET_URL: adres, LAFMALIYET_SYNC_SECRET: 'p'.repeat(40), ASILPOS_ETIKET_SANAL: sanal },
      prepare: (dataDir) => writeFileSync(join(dataDir, 'kurulum-kodu.json'), JSON.stringify({ adres, kod: 'Magaza_kurulumu-'.repeat(2) })),
    });
    const a = api(server.base);
    await a.login('patron');
    await until(async () => {
      const b = await a.call('patron', 'GET', '/bootstrap');
      return b.profil?.isTuru === 'perakende' && b.paymentMethods.some((m) => m.name === 'M-Pesa');
    }, 20_000, 'mağaza profili uygulanmadı');
    await a.login('mudur');
    await a.login('kasa');
    const kat = await a.call('patron', 'POST', '/admin/categories', { name: 'Bedding', color: '#3f6b8a' });
    await a.call('patron', 'POST', '/admin/products', { categoryId: kat.id, kdvRate: 16, name: 'Bath Towel', price: 99_000, barcode: barkod });
    /** Yazıcıya giden baytlar */
    const giden = () => {
      try {
        return readFileSync(join(server.dataDir, 'etiket-sanal.bin'));
      } catch {
        return Buffer.alloc(0);
      }
    };
    return { server, a, giden, kapat };
  } catch (e) {
    await kapat();
    throw e;
  }
}

/** Son ZPL etiketinin görüntüsü, bayttan geri okunmuş */
function zplGorseli(bayt) {
  const m = [...bayt.toString('latin1').matchAll(/\^PW(\d+)\^LL(\d+)[^~]*?\^GFA,\d+,\d+,\d+,([0-9A-F]+)\^FS/g)].at(-1);
  return m ? { en: Number(m[1]), boy: Number(m[2]), bits: Buffer.from(m[3], 'hex') } : null;
}

/** Ekrandaki önizleme, yazıcıya gittiği gibi 1 bitlik */
const onizlemeBitleri = async (page, alan = '') =>
  Buffer.from(
    await page.locator(`${alan} [data-etiket-onizleme]`).evaluate((el) => {
      const { data } = el.getContext('2d').getImageData(0, 0, el.width, el.height);
      const out = new Array((el.width / 8) * el.height).fill(0);
      for (let i = 0; i < data.length / 4; i++) if (data[i * 4] < 128) out[i >> 3] |= 0x80 >> (i & 7);
      return out;
    }),
  );

/** Bas düğmesine basar, yeni işin bitmesini bekler (ekranda önceki görünümün biten işi de durur) */
async function etiketBasBitsin(page, a, soz = '1 label sent to the printer') {
  const oncekiIs = (await a.call('mudur', 'GET', '/etiket')).is?.id;
  await page.locator('[data-etiket-bas]').click({ timeout: 5000 });
  await until(async () => {
    const { is } = await a.call('mudur', 'GET', '/etiket');
    return is && is.id !== oncekiIs && is.asama === 'bitti';
  }, 15000, 'baskı bitmedi');
  await page.locator('[data-etiket-is="bitti"]').getByText(soz, { exact: true }).waitFor({ timeout: 15000 });
}

/**
 * Etiketin içeriği, kendi kasasında (deneme yazıcısı): müdür kartı açar, indirimde ürün seçili değilken kasanın örneği görünür
 * ve "Amount saved" açılınca örnek değişir. İndirimdeki ürün okutulup basılınca yazıcıya giden baytlar karttaki resmin
 * aynısıdır; barkod kapatılınca da öyle. Türkçe ekranda etiket yine şubenin dilinde ve aynı baytlarla çıkar. Kasiyer kartı
 * görmez. 320 px telefonda iki dilde, bilgisayarda İngilizce
 */
async function etiketIcerigi(browser, failures, denetle) {
  const [DUZ, INDIRIMLI] = ['6001234500063', '6001234500070'];
  const SOZ = {
    en: { kart: 'Label content', indirim: 'Discount label', ornek: 'Sample', degil: 'The selected product isn’t discounted', tutar: 'Amount saved', barkod: 'Barcode', bitti: '1 label sent to the printer', temizle: 'Clear the list' },
    tr: { kart: 'Etiketin içeriği', indirim: 'İndirim etiketi', ornek: 'Örnek', degil: 'Seçili ürün indirimde değil', tutar: 'İndirim tutarı', barkod: 'Barkod', bitti: '1 etiket yazıcıya gönderildi', temizle: 'Listeyi temizle' },
  };
  const [cizim, baski, etiket] = await Promise.all(['etiket-cizim', 'etiket-dil', 'etiket'].map((x) => tsImport(join(ROOT, `shared/${x}.ts`), import.meta.url)));
  const KART = '[data-etiket-icerik]';
  let kasa = null;
  let adim = 'kasa';
  try {
    kasa = await etiketKasasi('1', DUZ);
    const { server, a, giden } = kasa;
    const kat = (await a.call('patron', 'GET', '/admin/menu')).categories.find((c) => c.name === 'Bedding');
    await a.call('patron', 'POST', '/admin/products', { categoryId: kat.id, kdvRate: 16, name: 'Hand Towel', price: 99_000, listPrice: 129_000, barcode: INDIRIMLI, sku: 'TWL-SND-40' });
    const varsayilan = () => a.call('mudur', 'PATCH', '/etiket/yazici', { alanlar: { indirim: { tasarruf: false, barkod: true } } });
    /** İlk turun iki baskısı: sonraki turlar ekranın dili ve genişliği ne olursa olsun aynı baytları gönderir */
    let ilk = null;
    for (const [viewport, dil] of [['kucuk-telefon', 'en'], ['kucuk-telefon', 'tr'], ['bilgisayar', 'en']]) {
      const s = SOZ[dil];
      const where = `perakende · ${viewport} · etiketin içeriği, ${dil}`;
      await a.call('mudur', 'PATCH', '/auth/me/dil', { dil });
      const { context, page, problems } = await openContext(browser, viewport, a.tokens.mudur, { dil });
      try {
        adim = 'kapalı kart';
        await page.goto(`${server.base}/etiket`, { waitUntil: 'domcontentloaded' });
        await until(() => page.evaluate(() => document.documentElement.dataset.okuyucu === 'acik'), 8000, 'okuyucu dinleyicisi kurulmadı');
        await settle(page);
        const kart = page.locator(KART);
        await kart.getByRole('heading', { name: s.kart, exact: true }).waitFor({ timeout: 8000 });
        if (await kart.getByRole('switch').count()) failures.push(`${where}: kart açık geliyor`);

        adim = 'örnek';
        await kart.locator('summary').click({ timeout: 5000 });
        await kart.getByRole('button', { name: s.indirim, exact: true }).click({ timeout: 5000 });
        const resim = (ad) => kart.getByRole('img', { name: `${ad}: ${s.indirim}`, exact: true }).waitFor({ timeout: 8000 });
        await resim('Sample Duvet Cover Set');
        await kart.getByText(s.ornek, { exact: true }).waitFor({ timeout: 5000 });
        const { etiket: ornek } = await a.call('mudur', 'GET', '/etiket/yazici/ornek');
        const cizilen = (e, alanlar) => Buffer.from(cizim.etiketCiz(e, etiket.baskiOlcusu({ rulo: '50x30', enCok: null, nokta: etiket.NOKTA_203, alanlar })).bits);
        const kartta = (beklenen, ne) => until(async () => (await onizlemeBitleri(page, KART)).equals(beklenen), 5000, ne);
        await kartta(cizilen(ornek), 'örnek varsayılan etiket gibi çizilmiyor');

        adim = 'indirim tutarı';
        await kart.getByRole('switch', { name: s.tutar }).click({ timeout: 5000 });
        const tutarli = { indirim: { tasarruf: true } };
        if (cizilen(ornek).equals(cizilen(ornek, tutarli))) failures.push(`${where}: indirim tutarı örneği değiştirmiyor`);
        await kartta(cizilen(ornek, tutarli), 'indirim tutarı açılınca örnek değişmedi');
        await kart.scrollIntoViewIfNeeded();
        if (dil === 'en') {
          const turkce = (await kart.innerText()).split('\n').filter((x) => TR_INGILIZCE.test(x));
          if (turkce.length) failures.push(`${where}: İngilizce kartta Türkçe: ${turkce.join(' | ')}`);
        }
        await denetle(page, [...problems], { viewport, role: 'mudur', ad: `/etiket › içerik, ${dil}`, sinif: 'temiz', slug: `etiket-icerik-ornek-${dil}` });
        problems.length = 0;

        adim = 'indirimde olmayan ürün';
        await page.getByRole('heading', { level: 1 }).click();
        await okut(page, DUZ);
        await kart.getByText(s.degil, { exact: true }).waitFor({ timeout: 8000 });
        await resim('Sample Duvet Cover Set');
        await page.getByRole('button', { name: s.temizle, exact: true }).click({ timeout: 5000 });

        adim = 'baskı';
        await page.getByRole('heading', { level: 1 }).click();
        const baskilar = [];
        for (const barkodsuz of [false, true]) {
          await okut(page, INDIRIMLI);
          await resim('Hand Towel');
          if (await kart.getByText(s.ornek, { exact: true }).count()) failures.push(`${where}: indirimdeki ürün seçiliyken "${s.ornek}" yazıyor`);
          await page.locator('[data-etiket-soru]').getByRole('button', { name: s.indirim, exact: true }).click({ timeout: 5000 });
          if (barkodsuz) {
            const onceki = await onizlemeBitleri(page, KART);
            await kart.getByRole('switch', { name: s.barkod }).click({ timeout: 5000 });
            await until(async () => !(await onizlemeBitleri(page, KART)).equals(onceki), 5000, 'barkod kapatılınca resim değişmedi');
          }
          const gorunen = await onizlemeBitleri(page, KART);
          const once = giden().length;
          await etiketBasBitsin(page, a, s.bitti);
          const beklenen = Buffer.from(baski.etiketBaytlari('tspl', { width: 400, height: 240, bits: gorunen }, { rulo: etiket.RULO_HAZIR['50x30'], nokta: etiket.NOKTA_203, kopya: 1, koyuluk: 'normal' }));
          const cikan = Buffer.from(giden().subarray(once));
          if (!cikan.equals(beklenen)) failures.push(`${where}: yazıcıya giden baytlar karttaki resmin aynısı değil${barkodsuz ? ' (barkodsuz)' : ''}`);
          baskilar.push(cikan);
        }
        await kart.scrollIntoViewIfNeeded();
        await denetle(page, [...problems], { viewport, role: 'mudur', ad: `/etiket › içerik, barkodsuz, ${dil}`, sinif: 'temiz', slug: `etiket-icerik-barkodsuz-${dil}` });
        problems.length = 0;
        ilk ??= baskilar;
        if (baskilar.some((b, n) => !b.equals(ilk[n]))) failures.push(`${where}: etiket ekranın diliyle ya da genişliğiyle değişiyor`);
      } catch (e) {
        failures.push(`${where} · ${adim}: ${String(e?.message ?? e).split('\n')[0]}`);
        await page.screenshot({ path: join(ROOT, `e2e/out/perakende-etiket-icerik-hata-${viewport}-${dil}.png`) }).catch(() => undefined);
      } finally {
        await context.close().catch(() => undefined);
        await varsayilan();
      }
    }

    adim = 'kasiyer';
    const { context, page } = await openContext(browser, 'telefon', a.tokens.kasa, {});
    try {
      await page.goto(`${server.base}/etiket`, { waitUntil: 'domcontentloaded' });
      await settle(page);
      await page.getByRole('heading', { name: 'Label printer', exact: true }).waitFor({ timeout: 8000 });
      if (await page.locator(KART).count()) failures.push('perakende · telefon · etiketin içeriği: ayar yetkisi olmayan kartı görüyor');
    } finally {
      await context.close().catch(() => undefined);
    }
  } catch (e) {
    failures.push(`perakende · etiketin içeriği · ${adim}: ${String(e?.message ?? e).split('\n')[0]}`);
  } finally {
    await kasa?.kapat();
  }
}

/**
 * Etiket bas, ZPL konuşan deneme yazıcısıyla (ASILPOS_ETIKET_SANAL=zpl203) ve kendi kasasında: yazıcı kendiliğinden bağlanır,
 * kart adını yazar. Müdür Etiketi hizala'ya basınca deneme etiketi de çıkar; okutulan ürün basılır ve yazıcıya giden görüntü
 * geri okununca ekrandaki önizlemenin aynısıdır. "Another size": 200 x 50 aralığı yazar ve eski boy kalır; 70 x 50 yazılınca
 * önizleme o boya geçer, etiket o ölçüyle çıkar; yeniden 50 x 30 seçilince önizleme öncekidir. Yazıcının dili bilinmezse
 * kasiyere kimin deneme etiketi basacağı yazar
 */
async function etiketZebra(browser, failures, denetle) {
  const HAVLU = '6001234500063';
  const [cizim, dil, etiket] = await Promise.all(['etiket-cizim', 'etiket-dil', 'etiket'].map((x) => tsImport(join(ROOT, `shared/${x}.ts`), import.meta.url)));
  const olcu = etiket.baskiOlcusu({ rulo: '50x30', enCok: null, nokta: etiket.NOKTA_203 });
  let kasa = null;
  let adim = 'kasa';
  try {
    kasa = await etiketKasasi('zpl203', HAVLU);
    const { server, a, giden } = kasa;

    for (const viewport of ['kucuk-telefon', 'bilgisayar']) {
      const { context, page, problems } = await openContext(browser, viewport, a.tokens.mudur, {});
      const where = `perakende · ${viewport} · etiket, Zebra`;
      try {
        adim = 'yazıcı kartı';
        await page.goto(`${server.base}/etiket`, { waitUntil: 'domcontentloaded' });
        await until(() => page.evaluate(() => document.documentElement.dataset.okuyucu === 'acik'), 8000, 'okuyucu dinleyicisi kurulmadı');
        await settle(page);
        await page.getByText('Label printer connected: Zebra Technologies ZTC ZD421-203dpi ZPL', { exact: true }).waitFor({ timeout: 8000 });

        adim = 'hizalama';
        let once = giden().length;
        await page.getByRole('button', { name: 'Line up the labels', exact: true }).click({ timeout: 5000 });
        await page.getByText('Sent to the printer', { exact: true }).first().waitFor({ timeout: 8000 });
        const deneme = cizim.denemeEtiketi(olcu, 'Test label');
        const beklenen = Buffer.concat([dil.zplHizala(deneme, olcu), dil.etiketBaytlari('zpl', deneme, { ...olcu, kopya: 1, koyuluk: 'normal' })].map((x) => Buffer.from(x)));
        if (!giden().subarray(once).equals(beklenen)) failures.push(`${where}: hizalamanın baytları beklenen değil`);

        // Çözünürlüğünü kendisi söyleyen yazıcıda da çıkan etiket sorulur, düzgün değilse çaresi yazar
        adim = 'düzgün değil, çareler';
        once = giden().length;
        await page.getByText('Did the label come out right?', { exact: true }).waitFor({ timeout: 5000 });
        for (const [ad, care] of [['Letters and symbols', 'The printer is set to another language. Set it to ZPL with Zebra Setup Utilities'], ['Blank', 'Scratch the label with a fingernail. If it leaves no mark, the roll is upside down or the printer needs a ribbon']]) {
          await page.getByRole('button', { name: 'Not right', exact: true }).click({ timeout: 5000 });
          await page.getByRole('button', { name: ad, exact: true }).click({ timeout: 5000 });
          await page.getByText(care, { exact: true }).waitFor({ timeout: 5000 });
          if (giden().length !== once) failures.push(`${where}: "${ad}" yanıtı yazıcıya bir şey gönderdi`);
          if (ad === 'Blank') break;
          await page.getByRole('button', { name: 'Print a test label', exact: true }).click({ timeout: 5000 });
          await page.getByText('Did the label come out right?', { exact: true }).waitFor({ timeout: 8000 });
          once = giden().length;
        }

        adim = 'okutup basma';
        await page.getByRole('heading', { level: 1 }).click();
        await okut(page, HAVLU);
        await page.getByRole('button', { name: 'Print 1 label', exact: true }).waitFor({ timeout: 8000 });
        const gorunen = await onizlemeBitleri(page);
        await denetle(page, [...problems], { viewport, role: 'mudur', ad: '/etiket › Zebra', sinif: 'temiz', slug: 'etiket-zebra' });
        problems.length = 0;
        once = giden().length;
        await etiketBasBitsin(page, a);
        const cikan = zplGorseli(giden().subarray(once));
        if (!cikan || cikan.en !== 400 || cikan.boy !== 240 || !cikan.bits.equals(gorunen)) failures.push(`${where}: yazıcıya giden görüntü önizlemenin aynısı değil`);

        const urunuOkut = async () => {
          await page.getByRole('heading', { level: 1 }).click();
          await okut(page, HAVLU);
          await page.getByRole('button', { name: 'Print 1 label', exact: true }).waitFor({ timeout: 8000 });
        };
        const boylar = page.getByRole('group', { name: 'Size of the labels in the printer', exact: true });
        const kendi = page.locator('[data-etiket-kendi-boyu]');
        const boyYaz = async (en, boy) => {
          await kendi.getByRole('textbox', { name: 'Width (mm)' }).fill(String(en));
          await kendi.getByRole('textbox', { name: 'Height (mm)' }).fill(String(boy));
          await kendi.getByRole('button', { name: 'Save', exact: true }).click({ timeout: 5000 });
        };
        const kayitliBoy = async () => (await a.call('mudur', 'GET', '/etiket')).ayar.rulo;
        adim = 'kendi boyu, aralık dışı';
        await urunuOkut();
        await boylar.getByRole('button', { name: 'Another size', exact: true }).click({ timeout: 5000 });
        await kendi.getByText('50 x 30 mm stays in use until you press Save', { exact: true }).waitFor({ timeout: 5000 });
        await boyYaz(200, 50);
        await kendi.getByRole('alert').getByText('Enter whole numbers: width from 30 to 104 mm, height from 25 to 100 mm', { exact: true }).waitFor({ timeout: 5000 });
        if ((await kayitliBoy()) !== '50x30' || !(await onizlemeBitleri(page)).equals(gorunen)) failures.push(`${where}: aralık dışındaki boy eski boyu değiştirdi`);
        await kendi.scrollIntoViewIfNeeded();
        await denetle(page, [...problems], { viewport, role: 'mudur', ad: '/etiket › kendi boyu, aralık dışı', sinif: 'temiz', slug: 'etiket-kendi-boyu-hata' });
        problems.length = 0;

        adim = 'kendi boyu, 70 x 50';
        await boyYaz(70, 50);
        await until(async () => (await page.locator('[data-etiket-onizleme]').evaluate((el) => `${el.width}x${el.height}`)) === '560x400', 8000, 'önizleme 70 x 50 olmadı');
        if ((await kayitliBoy()) !== '70x50') failures.push(`${where}: yazılan boy saklanmadı`);
        if (await kendi.getByText('until you press Save').count()) failures.push(`${where}: kaydedilen boy hâlâ kaydedilmemiş görünüyor`);
        await settle(page);
        await denetle(page, [...problems], { viewport, role: 'mudur', ad: '/etiket › kendi boyu', sinif: 'temiz', slug: 'etiket-kendi-boyu' });
        problems.length = 0;
        const buyuk = await onizlemeBitleri(page);
        once = giden().length;
        await etiketBasBitsin(page, a);
        const kendiBoyunda = zplGorseli(giden().subarray(once));
        if (!kendiBoyunda || kendiBoyunda.en !== 560 || kendiBoyunda.boy !== 400 || !kendiBoyunda.bits.equals(buyuk)) failures.push(`${where}: 70 x 50 etiket önizlemedeki gibi çıkmıyor`);

        adim = 'yeniden 50 x 30';
        await urunuOkut();
        await boylar.getByRole('button', { name: '50 x 30', exact: true }).click({ timeout: 5000 });
        await until(async () => (await onizlemeBitleri(page)).equals(gorunen), 8000, 'yeniden 50 x 30 seçilince önizleme öncekiyle aynı değil');
        if (await kendi.count()) failures.push(`${where}: hazır boy seçiliyken kendi boyunun alanları açık`);
        for (const p of problems) failures.push(`${where}: ${p}`);
      } catch (e) {
        failures.push(`${where} · ${adim}: ${String(e?.message ?? e).split('\n')[0]}`);
        await page.screenshot({ path: join(ROOT, `e2e/out/perakende-etiket-zebra-hata-${viewport}.png`) }).catch(() => undefined);
      } finally {
        await context.close().catch(() => undefined);
        await a.call('mudur', 'PATCH', '/etiket/yazici', { rulo: '50x30' }).catch(() => undefined);
      }
    }

    adim = 'dili bilinmeyen yazıcı, kasiyer';
    const { context, page } = await openContext(browser, 'telefon', a.tokens.kasa, {});
    try {
      await page.route('**/api/etiket', async (route) => {
        const yanit = await route.fetch();
        const govde = await yanit.json();
        await route.fulfill({ response: yanit, json: { ...govde, yazici: { ...govde.yazici, dil: null, dpi: null, dilSorulur: true } } });
      });
      await page.goto(`${server.base}/etiket`, { waitUntil: 'domcontentloaded' });
      await settle(page);
      await page.getByText('The printer isn’t ready: someone with the settings permission must print a test label').first().waitFor({ timeout: 8000 });
      if (await page.getByRole('button', { name: 'Print a test label', exact: true }).count()) failures.push('perakende · telefon · etiket, Zebra: ayar yetkisi olmayan deneme etiketi basabiliyor');
      await denetle(page, [], { viewport: 'telefon', role: 'kasa', ad: '/etiket › Zebra, dili bilinmiyor', sinif: 'temiz', slug: 'etiket-zebra-dil' });
    } finally {
      await context.close().catch(() => undefined);
    }
  } catch (e) {
    failures.push(`perakende · etiket, Zebra · ${adim}: ${String(e?.message ?? e).split('\n')[0]}`);
  } finally {
    await kasa?.kapat();
  }
}

/**
 * Zebra'da kâğıt bitmesi, kendi kasasında: yüz etiketin yedincisinde rulo biter, kart nedenini yazar, sayı durur; rulo
 * takılınca iş kendiliğinden biter ve etiket eksilmez. Biten işin ardından ikinci iş beklemez. Rulo yokken fiyat değişince
 * bellek silinir: eski fiyatlı etiket çıkmaz, silinenler kartta yazar
 */
async function etiketBekleme(browser, failures, denetle) {
  let kasa = null;
  let page;
  let context;
  let adim = 'kasa';
  const yer = 'perakende · kucuk-telefon · etiket, Zebra kâğıdı';
  try {
    kasa = await etiketKasasi('zpl203', '6001234500063');
    const { server, a, giden } = kasa;
    const kagit = join(server.dataDir, 'etiket-sanal.bin.kagit');
    const havlu = (await a.call('patron', 'GET', '/admin/menu')).products.find((p) => p.name === 'Bath Towel');
    const yastik = await a.call('patron', 'POST', '/admin/products', { categoryId: havlu.categoryId, kdvRate: 16, name: 'Pillow', price: 50_000 });
    let sira = 0;
    const isi = async () => (await a.call('mudur', 'GET', '/etiket')).is;
    const basla = async (...satirlar) => {
      const { ayar } = await a.call('mudur', 'GET', '/etiket');
      const id = `00000000-0000-4000-8000-${String(++sira).padStart(12, '0')}`;
      return a.call('mudur', 'POST', '/etiket/is', { id, ruloSurumu: ayar.surum, satirlar: satirlar.map(([productId, kopya, fiyat]) => ({ productId, kopya, fiyat })) });
    };
    const bitti = (id) => until(async () => { const is = await isi(); return is.id === id && is.asama === 'bitti'; }, 15000, 'iş bitmedi');
    /** Kâğıda çıkan işlerin kopyaları */
    const kopyalar = (once) => [...giden().subarray(once).toString('latin1').matchAll(/\^PQ(\d+)/g)].reduce((n, m) => n + Number(m[1]), 0);

    const o = await openContext(browser, 'kucuk-telefon', a.tokens.mudur, {});
    ({ context, page } = o);
    await page.goto(`${server.base}/etiket`, { waitUntil: 'domcontentloaded' });
    await settle(page);
    await page.getByText('Resolution: 203 dpi', { exact: true }).waitFor({ timeout: 8000 });

    adim = 'yedinci etikette rulo bitti';
    writeFileSync(kagit, '7');
    const yuz = await basla([havlu.id, 100, 99_000]);
    await page.locator('[data-etiket-is="bekliyor"]').getByText('Labels ran out or jammed', { exact: false }).waitFor({ timeout: 10000 });
    const duran = (await isi()).gonderilen;
    if (duran > 16) failures.push(`${yer}: rulo bitince ${duran} etiket gönderilmiş`);
    await denetle(page, [...o.problems], { viewport: 'kucuk-telefon', role: 'mudur', ad: '/etiket › rulo bitti', sinif: 'temiz', slug: 'etiket-zebra-kagit' });
    o.problems.length = 0;
    await page.waitForTimeout(2500);
    if ((await isi()).gonderilen !== duran) failures.push(`${yer}: rulo yokken etiket gönderildi`);
    rmSync(kagit);
    await bitti(yuz.id);
    await page.locator('[data-etiket-is="bitti"]').getByText('100 labels sent to the printer', { exact: true }).waitFor({ timeout: 8000 });
    await until(async () => kopyalar(0) === 100, 8000, 'yüz etiket çıkmadı');

    adim = 'art arda iki iş';
    const ilk = await basla([havlu.id, 1, 99_000]);
    await bitti(ilk.id);
    const basi = Date.now();
    const ikinci = await basla([yastik.id, 1, 50_000]);
    await bitti(ikinci.id);
    if (Date.now() - basi > 3000) failures.push(`${yer}: ikinci iş ${Date.now() - basi} ms sürdü`);
    await until(async () => kopyalar(0) === 102, 5000, 'ikinci işin etiketi çıkmadı');

    adim = 'rulo yokken fiyat değişti';
    // Az önceki etiketin çıktığı bir saniyede kesinleşir; daha önce susan yazıcıda o da belirsiz sayılırdı
    await page.waitForTimeout(2500);
    // Kâğıt baştan yoksa hiçbir şey gönderilmez: ilk etiket çıkar, öbürleri yazıcıda bekler
    writeFileSync(kagit, '1');
    const son = await basla([havlu.id, 3, 99_000], [yastik.id, 1, 50_000]);
    await bitti(son.id);
    const once = giden().length;
    await page.locator('[data-etiket-is="bitti"]').getByText('Load the roll and the labels already in the printer come out by themselves', { exact: false }).waitFor({ timeout: 10000 });
    await a.call('patron', 'PATCH', `/admin/products/${havlu.id}`, { price: 120_000 });
    await page.getByText('Bath Towel: at most 3 labels came out with the old price. Throw away any that did', { exact: true }).waitFor({ timeout: 10000 });
    await page.getByText('Removed from the printer, print them again', { exact: true }).waitFor({ timeout: 5000 });
    await page.getByText('Pillow: 1 label', { exact: true }).waitFor({ timeout: 5000 });
    await denetle(page, [...o.problems], { viewport: 'kucuk-telefon', role: 'mudur', ad: '/etiket › yazıcıdan silinenler', sinif: 'temiz', slug: 'etiket-zebra-silinen' });
    rmSync(kagit);
    await until(async () => (await isi()).yazicida === 0 && (await isi()).neden === null, 10000, 'izleme bitmedi');
    if (giden().length !== once) failures.push(`${yer}: fiyatı değişen etiket rulo takılınca çıktı`);
  } catch (e) {
    failures.push(`${yer} · ${adim}: ${String(e?.message ?? e).split('\n')[0]}`);
    await page?.screenshot({ path: join(ROOT, 'e2e/out/perakende-etiket-bekleme-hata.png') }).catch(() => undefined);
  } finally {
    await context?.close().catch(() => undefined);
    await kasa?.kapat();
  }
}

/**
 * Çözünürlüğünü söylemeyen Zebra (ASILPOS_ETIKET_SANAL=zpl300), kendi kasasında: iş gitmez, nedeni yazar (kasiyere kimin
 * çözeceği). Müdür deneme etiketi basar, "çerçeve küçük kaldı" der, etiket 300 dpi yeniden basılır, "düzgün" der: kart
 * çözünürlüğü yazar, önizleme 300 dpi çizilir ve yazıcıya giden görüntü onun aynısıdır
 */
async function etiketCozunurluk(browser, failures, denetle) {
  const HAVLU = '6001234500063';
  const [cizim, dil, etiket] = await Promise.all(['etiket-cizim', 'etiket-dil', 'etiket'].map((x) => tsImport(join(ROOT, `shared/${x}.ts`), import.meta.url)));
  const olculer = Object.fromEntries([[203, etiket.NOKTA_203], [300, etiket.NOKTA_300]].map(([dpi, nokta]) => [dpi, etiket.baskiOlcusu({ rulo: '50x30', enCok: null, nokta })]));
  const deneme = (dpi, hizala) => {
    const olcu = olculer[dpi];
    const raster = cizim.denemeEtiketi(olcu, 'Test label');
    return Buffer.concat([...(hizala ? [dil.zplHizala(raster, olcu)] : []), dil.etiketBaytlari('zpl', raster, { ...olcu, kopya: 1, koyuluk: 'normal' })].map((x) => Buffer.from(x)));
  };
  const BILINMIYOR = 'Print a test label first: the printer’s resolution isn’t known yet';
  let kasa = null;
  let adim = 'kasa';
  let page;
  const acilan = [];
  const ac = async (viewport, kim) => {
    const o = await openContext(browser, viewport, kasa.a.tokens[kim], {});
    acilan.push(o.context);
    page = o.page;
    await page.goto(`${kasa.server.base}/etiket`, { waitUntil: 'domcontentloaded' });
    await until(() => page.evaluate(() => document.documentElement.dataset.okuyucu === 'acik'), 8000, 'okuyucu dinleyicisi kurulmadı');
    await settle(page);
    return o;
  };
  const dugme = (ad) => page.getByRole('button', { name: ad, exact: true });
  const soru = (dpi) => page.getByText(`Resolution: ${dpi} dpi. How did the label come out? The frame should be close to all four edges`, { exact: true });
  try {
    kasa = await etiketKasasi('zpl300', HAVLU);
    const { a, giden } = kasa;

    adim = 'kasiyer, çözünürlük bilinmiyor';
    await ac('telefon', 'kasa');
    await page.getByText('The printer isn’t ready: someone with the settings permission must print a test label').first().waitFor({ timeout: 8000 });
    if (await page.getByText(BILINMIYOR).count()) failures.push('perakende · telefon · etiket, çözünürlük: ayar yetkisi olmayana deneme etiketi basması söyleniyor');

    adim = 'müdür, çözünürlük bilinmiyor';
    const { problems } = await ac('kucuk-telefon', 'mudur');
    await page.getByText(BILINMIYOR, { exact: true }).first().waitFor({ timeout: 8000 });
    await page.getByRole('heading', { level: 1 }).click();
    await okut(page, HAVLU);
    await dugme('Print 1 label').waitFor({ timeout: 8000 });
    if (await page.locator('[data-etiket-bas]').isEnabled()) failures.push('perakende · kucuk-telefon · etiket, çözünürlük: çözünürlüğü bilinmeyen yazıcıya basılabiliyor');

    adim = 'deneme etiketi, 203 dpi';
    let once = giden().length;
    await dugme('Print a test label').click({ timeout: 5000 });
    await soru(203).waitFor({ timeout: 8000 });
    if (!giden().subarray(once).equals(deneme(203))) failures.push('perakende · kucuk-telefon · etiket, çözünürlük: 203 dpi deneme etiketinin baytları beklenen değil');
    if (await dugme('The frame is cut off').count()) failures.push('perakende · kucuk-telefon · etiket, çözünürlük: 203 dpi etikette "taştı" soruluyor');
    await denetle(page, [...problems], { viewport: 'kucuk-telefon', role: 'mudur', ad: '/etiket › çözünürlük sorusu', sinif: 'temiz', slug: 'etiket-cozunurluk' });
    problems.length = 0;

    // Soru açıkken aynı adlı başka yazıcı seçilirse yanıt ona sorulmaz
    adim = 'başka yazıcı, soru kalkar';
    const baskaYazici = async (route) => {
      const yanit = await route.fetch();
      const govde = await yanit.json();
      await route.fulfill({ response: yanit, json: { ...govde, yazici: { ...govde.yazici, cihazlar: govde.yazici.cihazlar.map((c) => ({ ...c, yol: `${c.yol}-2` })) } } });
    };
    await page.route('**/api/etiket', baskaYazici);
    await a.call('patron', 'PATCH', '/etiket/yazici', { koyuluk: 'koyu' });
    await soru(203).waitFor({ state: 'detached', timeout: 8000 });
    await page.unroute('**/api/etiket', baskaYazici);
    const tazelendi = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/etiket', { timeout: 8000 });
    await a.call('patron', 'PATCH', '/etiket/yazici', { koyuluk: 'normal' });
    await tazelendi;
    await settle(page);
    await dugme('Print a test label').click({ timeout: 5000 });
    await soru(203).waitFor({ timeout: 8000 });

    adim = 'çerçeve küçük kaldı, 300 dpi';
    once = giden().length;
    await dugme('The frame is too small').click({ timeout: 5000 });
    await soru(300).waitFor({ timeout: 8000 });
    if (!giden().subarray(once).equals(deneme(300))) failures.push('perakende · kucuk-telefon · etiket, çözünürlük: 300 dpi deneme etiketinin baytları beklenen değil');
    await dugme('The frame is cut off').waitFor({ timeout: 5000 });
    await dugme('Fine').click({ timeout: 5000 });
    await page.getByText('Resolution: 300 dpi', { exact: true }).waitFor({ timeout: 8000 });
    await soru(300).waitFor({ state: 'detached', timeout: 5000 });

    adim = '300 dpi önizleme ve baskı';
    await page.waitForFunction(() => document.querySelector('[data-etiket-onizleme]')?.width === 584, null, { timeout: 8000 });
    const gorunen = await onizlemeBitleri(page);
    once = giden().length;
    await etiketBasBitsin(page, a);
    const cikan = zplGorseli(giden().subarray(once));
    if (!cikan || cikan.en !== 584 || cikan.boy !== 354 || !cikan.bits.equals(gorunen)) failures.push('perakende · kucuk-telefon · etiket, çözünürlük: yazıcıya giden 300 dpi görüntü önizlemenin aynısı değil');
    for (const p of problems) failures.push(`perakende · kucuk-telefon · etiket, çözünürlük: ${p}`);

    adim = 'hizalama, düzgün değil';
    await ac('bilgisayar', 'mudur');
    once = giden().length;
    await dugme('Line up the labels').click({ timeout: 5000 });
    await soru(300).waitFor({ timeout: 8000 });
    if (!giden().subarray(once).equals(deneme(300, true))) failures.push('perakende · bilgisayar · etiket, çözünürlük: hizalamanın baytları beklenen değil');
    once = giden().length;
    await dugme('Not right').click({ timeout: 5000 });
    for (const ad of ['Blank', 'Letters and symbols', 'Shifted or split']) await dugme(ad).waitFor({ timeout: 5000 });
    await dugme('Shifted or split').click({ timeout: 5000 });
    await page.getByText('Press Line up the labels, then use Move the print', { exact: true }).waitFor({ timeout: 8000 });
    if (giden().length !== once) failures.push('perakende · bilgisayar · etiket, çözünürlük: "düzgün değil" yeniden bastı');
    await page.getByText('Resolution: 300 dpi', { exact: true }).waitFor({ timeout: 5000 });
  } catch (e) {
    failures.push(`perakende · etiket, çözünürlük · ${adim}: ${String(e?.message ?? e).split('\n')[0]}`);
    await page?.screenshot({ path: join(ROOT, 'e2e/out/perakende-etiket-cozunurluk-hata.png') }).catch(() => undefined);
  } finally {
    for (const c of acilan) await c.close().catch(() => undefined);
    await kasa?.kapat();
  }
}
