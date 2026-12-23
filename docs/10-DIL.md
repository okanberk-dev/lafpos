# Ekranın dili: kişiye bağlı, kâğıt şubenin

Her kişi ekranını Türkçe ya da İngilizce görür (0.94.0). Kasada dil kişinin kaydında (`users.dil`), AsilPOS Uzaktan'da
üyenin kaydında durur; boş bırakılırsa bugüne kadarki kural geçer. Kimsenin dil seçmediği kafede hiçbir ekran, yanıt ve
fiş değişmez. Yalnız Türkçe ve İngilizce (`shared/dil`).

## 1. Hangi dil geçer

| Nerede | Sıra |
| --- | --- |
| Kasa, oturum açık | kişinin kendi seçimi › panel hesabındaki dili (kişi panele bağlıysa) › bu cihazın dili › şubenin dili › Türkçe |
| Kasa, giriş ekranı | giriş ekranında seçilen › bu cihazın dili › şubenin dili › Türkçe |
| Uzaktan, üye | hesabın dili › seçili mağaza şubesinin dili › Türkçe (hesap ekranları şubeye bakmaz) |
| Uzaktan, giriş sayfası ve ortak parola | bu cihazda giriş sayfasında seçilen › seçili mağaza şubesinin dili › Türkçe |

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
- **Kişiden önce çizilenler:** Windows kurulumu, güncelleyici, `index.html`'in açılış yazısı.
- **Uzaktan'ın imzalı personel komutları:** dil taşımaz; kasadaki kişinin dili kasada ya da panelden seçilir.
- **Şube profili ve seviyesi:** kişinin dili profile girmez, `PROFIL_SEVIYESI` artmaz; eski sürüm alanı okumaz.

## 4. Hata iletileri

Sunucu Türkçe metni hep gönderir. Kişinin ya da şubenin dili Türkçe değilse yanıta sözlük anahtarını ve değerlerini de
ekler, ekran iletiyi kendi dilinde kurar. Türkçe gören kişinin yanıtı Türkçe şubede bayt bayt aynıdır. İngilizcesi henüz
olmayanlar `tests/hata-kodlari-dil.test.ts`'teki listede; liste yalnız kısalır. Her çağrı kendi durumu ve çeşidiyle (`kural`)
sayılır: kodun bir çeşidinin çevrilmesi çeşitsiz çağrısını çevrilmiş yapmaz, o çağrı listede `kod.durum` adıyla durur.

## 5. Yeni ekran metni nasıl yazılır

1. Metni `shared/dil/tr.ts` ve `en.ts`'e ekle; `t('ekran.ad')` ya da `useT()` ile oku.
2. Çeviri bileşenin ya da işlevin içinde yapılır. Modül gövdesinde `t()` yazılmaz: sayfa yüklenirken bir kez çalışır,
   ortak tablette ilk kişinin dilinde donar (`tests/kisi-dili-istemci.test.ts` denetler). Sabit listede anahtar tutulur.
3. Sunucunun hatası `hata.*` anahtarıyla atılır.
4. Çevrilen dosya `tests/dil.test.ts`'teki `CEVRILEN_DOSYALAR`'a, sözlük öneki `CEVRILEN` listesine girer.
5. İngilizce, İngiltere İngilizcesidir; resmî terimin aslı parantezde kalır ("VAT (KDV)").

## 6. Hangi ekran İngilizce

İngilizcesi olmayan metin Türkçe görünür.

| Alan | Durum |
| --- | --- |
| Giriş, kabuk, Araçlar, sipariş listesi, mağaza satışı, ödeme, iade, Kasa ve gün sonu, raporlar, müşteriler | İngilizce |
| Yönetim'in ortak bölümleri (ürünler, personel, roller, ayarlar, ödeme türleri, stok, denetim kaydı) | İngilizce |
| Uzaktan: mağaza ekranları, giriş sayfası, hesap ekranları (Ekip, Roller, Erişim, Geçmiş, Hesabım, Sürüm) | İngilizce |
| Kafe satışı (masalar, sipariş ekranı, sepet, seçenekler, bölme, bahşiş, yemek kartı, ödenmez, yazarkasa kutusu), bar ekranı, eğitim cihazı, rezervasyon, site ve paket siparişi kutuları, gün sonunun çalışanları ve fotoğrafı | İngilizce (0.97.0) |
| Çağrı ekranı (müşterinin gördüğü) | Şubenin dilinde; kişinin dili sorulmaz |
| Gün sonu rehberi (yazdırılıp asılan sayfa) | Türkçe: kâğıttır, Türkiye kafesi için yazılmıştır |
| Kafe yönetimi (yazarkasa, bağlantı bilgileri, paket platformları, salonlar, müşteri ekranı, seçenekler, mal girişi) | Türkçe kalanlar var: K3 |
| Uzaktan: "Tümü", Merkez, İndir, ikizler, ayar farkı, asistan; Yardım ve kasa asistanı | Türkçe kalanlar var: K4 |

Kafe ekranlarında ekranın kendi metni olmayan beş şey de kişinin dilinde görünür, kayıttaki hâli değişmez (`src/lib/kafe-dil.ts`):

- **Hazır adlar** (`hazirAd.*`): kurulumun yazdığı ödeme türü, neden ve boy adı hâlâ aynıysa çevrilir ("Nakit" → "Cash").
  İşletmenin değiştirdiği ya da eklediği ad olduğu gibi kalır. Sunucuya, fişe, rapora ve CSV'ye hep kayıttaki ad gider;
  Raporlar'ın neden sütunu ekranda çevrilir. Kurulumun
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
- **Cihazın, sitenin ve platformun nedeni** (`sunucu.*`, `src/lib/sunucu-metni.ts`): hata yanıtının `neden` değeri sunucunun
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
`uzaktan-hesap-dili`, `uzaktan-hesap-ekranlari-dil`, `uzaktan-personel-imza-sabit`; uçtan uca `e2e/dil.mjs`
(`npm run e2e -- --only=dil`) ve `e2e/uzaktan.mjs` `hesapDiliFlow`.
