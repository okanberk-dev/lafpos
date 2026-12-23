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
Kodu olmayan hatanın iletisi `sunucu.*` anahtarıyla çevrilir; çevrilmeyenler aynı testin ikinci listesinde (`KODSUZ_KALAN`).

Aynı kodu çok sayıda ayrı iletiyle atan yerlerde (yazarkasa, paket platformları, site ve panel eşitlemesi) ve kayıtlı durum
metinlerinde (son hata, kurulum adımı, geçiş raporunun satırı) çeviri istemcidedir, yanıt ve kayıt değişmez:

- `shared/dil`'deki `sunucu.*` anahtarının Türkçesi sunucunun metninin harfi harfine aynısıdır, `{ad}` değişken parçadır
  (boş da olabilir). `src/lib/sunucu-metni.ts` metni anahtarla baştan sona eşleştirir; değişken parça ve "ad: neden; ad:
  neden" listesinin nedenleri de biliniyorsa çevrilir, adlar ve sistemin iletisi olduğu gibi kalır.
- Birden çok kalıp uyarsa sabit metni en uzun olan seçilir: genel kalıp ("{tutar} eksik") özel cümlenin önüne geçmez.
- Denetim kaydı Türkçe yazılır ve Denetim kaydı ekranında öyle durur (veri). Aynı satırlar Genel bakış'ın ve patron
  panelinin dikkat isteyenler listesinde ekranın dilinde okunur: cümleler `uyari.*` anahtarlarında, yalnız `uyariMetni`
  (`src/lib/anomali-metni.ts`) bakar. "Uyarı" ya da "alarm" önemli yeni denetim satırı İngilizcesiyle gelir
  (`tests/uyari-dili.test.ts`; kafeye ve Türkiye'ye özgü yazarkasa, paket platformu ve site satırları Türkçe kalır).
- Hata iletisinde sıra (`errorMessage`): yanıttaki `anahtar`, kodun çeşidi (`kural`, `ek`), iletinin `sunucu.*` karşılığı,
  kodun genel karşılığı (`hata.<kod>`), sunucunun iletisi.
- Sunucudaki bir metni değiştiren PR `sunucu.*` anahtarını da değiştirir (`tests/yonetim-dil-ks37.test.ts` kaynakla
  karşılaştırır).

## 5. Yeni ekran metni nasıl yazılır

1. Metni `shared/dil/tr.ts` ve `en.ts`'e ekle; `t('ekran.ad')` ya da `useT()` ile oku.
2. Çeviri bileşenin ya da işlevin içinde yapılır. Modül gövdesinde `t()` yazılmaz: sayfa yüklenirken bir kez çalışır,
   ortak tablette ilk kişinin dilinde donar (`tests/kisi-dili-istemci.test.ts` denetler). Sabit listede anahtar tutulur.
3. Sunucunun hatası `hata.*` anahtarıyla atılır.
4. Çevrilen dosya `tests/dil.test.ts`'teki `CEVRILEN_DOSYALAR`'a, sözlük öneki `CEVRILEN` listesine girer.
5. İngilizce, İngiltere İngilizcesidir; resmî terimin aslı parantezde kalır ("VAT (KDV)"). Yazarkasanın kendi menüsündeki
   adlar Türkçe kalır, kişi cihazda o yazıyı arar; izinli terimler `tests/dil-terimleri.ts`'te.
   Ekrandaki düğmeyi, alanı ya da "A › B" yolunu anan metin o adın sözlükteki İngilizcesini kullanır; "Yönetim konsolu"
   "management console", "Yönetim paneli" "admin panel"dir. Sayı "Products: {n}" gibi yazılır, bir için de doğru kalır
   (üçünü `tests/ingilizce-etiketler.test.ts` denetler).
6. Mağazada menü ve adisyon yerine ürün ve satış denir: anahtarın mağazadaki hâli `magaza.<anahtar>` adıyla eklenir
   (Türkçesi aynısı), ekran `useMagazaT()` ile okunur. Sunucunun metni ve hata bildirimi (`sunucuMetni`, `errorMessage`)
   şubenin sözünü açılış verisinden bilir. Mağazada okunan metin düğmeyi mağazadaki adıyla anar
   (`tests/ingilizce-etiketler.test.ts`).
7. Metni kaynakta arayan test dosyayı `tests/turkce-kaynak.ts` ile okur: sözlük çağrılarının yerine Türkçesi konur, test
   Türkçe ekranın yazdığını denetlemeye devam eder.

## 6. Hangi ekran İngilizce

İngilizcesi olmayan metin Türkçe görünür.

| Alan | Durum |
| --- | --- |
| Giriş, kabuk, Araçlar, sipariş listesi, mağaza satışı, ödeme, iade, Kasa ve gün sonu, raporlar, müşteriler | İngilizce |
| Yönetim'in ortak bölümleri (ürünler, personel, roller, ayarlar, ödeme türleri, stok, denetim kaydı) | İngilizce |
| Uzaktan: mağaza ekranları, giriş sayfası, hesap ekranları (Ekip, Roller, Erişim, Geçmiş, Hesabım, Sürüm) | İngilizce |
| Kafe satışı (masalar, sipariş ekranı, sepet, seçenekler, bölme ve yemek kartı), mutfak ve bar, rezervasyon, site ve paket siparişi kutuları | Türkçe kalanlar var: K2 |
| Yönetim'in kalanı: Kurulum kartı, Site ve Asil paneli, bağlantı bilgileri, müşteri ekranı, yazarkasa, paket platformları, masa planı, seçenekler, mal girişi | İngilizce |
| Uzaktan: "Tümü", Merkez, İndir, ikizler, ayar farkı, asistan; Yardım ve kasa asistanı | Türkçe kalanlar var: K4 |

## 7. Testler

`tests/kisi-dili.test.ts` (kayıt, uçlar, hata anahtarı), `kisi-dili-istemci` (sıra, ortak tablet), `giris-dili` (giriş ekranı ve
teklif), `kisi-dili-kafe-sabit` ve `kisi-dili-kagit-sabit` (kafe ve kâğıt değişmez), `panel-kisi-dilleri` (panelden gelen dil),
`ingilizce-etiketler` (adlar, sayılar, terimler), `yonetim-dil-ks37`, `yonetim-dil-kafe`, `kurulum-dil` ve `uyari-dili`
(yönetim ekranları, sunucunun metinleri, Kurulum kartı, dikkat isteyenler),
`uzaktan-hesap-dili`, `uzaktan-hesap-ekranlari-dil`, `uzaktan-personel-imza-sabit`; uçtan uca `e2e/dil.mjs`
(`npm run e2e -- --only=dil`) ve `e2e/uzaktan.mjs` `hesapDiliFlow`.
