import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DOGRULAMA_BEKLIYOR, ILK_PERSONEL_ETIKETI, ILK_PERSONEL_ROLLERI } from '@shared/acilis';
import { cevir, type DilAnahtari, en, tr } from '@shared/dil';
import { KASA_BILGISAYARI_ETIKET, KASA_BILGISAYARI_OGELERI } from '@shared/kasa-bilgisayari';
import { GRACE_DAYS, LISANS_NEDENLERI, licenseState, TRIAL_DAYS } from '@shared/lisans';
import { fmtDateTime } from '@shared/time';
import { hareketNotu } from '../src/lib/hesap-notu';
import { lisansMetni } from '../src/lib/lisans';
import { tarihSaat } from '../src/lib/rapor-bicim';

/**
 * İngilizce mağazada Türkçe kalan ekranlar ve iletiler (KS34): Müşteriler ekranı (liste, kart, yeni müşteri, tahsilat ve
 * adres pencereleri), lisans iletisi (kasanın şeridi ve Ayarlar › Sürüm ve güncelleme; yanıt değişmez, metin istemcide
 * durum alanlarından), sürüm seçme listesi ve onayları, kasa bilgisayarı modu kartı, "Denemeyi bitir" penceresi ve
 * tarayıcı demosunun hata ekranı. Türkçesi eski metnin harfi harfine aynısı (bu liste; Türkçe çizim önceki sürümle bayt
 * bayt aynı, geçici aynılık koşusu PR'da), İngilizcesinde Türkçe harf yok, yer tutucular aynı; kaynakta yorum dışında
 * Türkçe metin kalmadı. Bilerek Türkçe: panelin giriş ve şube adımları (AcilisAdimlari), sunucunun ve Windows betiğinin
 * nedenleri (sürüm denetimleri, öğenin uygulanamama nedeni, ilk personelin atlanma nedeni)
 */
const root = join(__dirname, '..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');
const TURKCE_HARF = /[çğıöşüÇĞİÖŞÜ]/;

/** Eski ekranın metinleri (KS34 öncesi): sözlüğün Türkçesi bunların aynısı */
const ESKI: [DilAnahtari, string][] = [
  // Müşteriler ekranı
  ['musteriler.baslik', 'Müşteriler'],
  ['musteriler.altBaslik', 'Açık hesap ve adresler'],
  ['musteriler.altBaslikDamga', 'Damga kartı, açık hesap ve adresler'],
  ['musteriler.araIpucu', 'Ad ya da telefon'],
  ['musteriler.bulunamadiMetin', 'Ad ya da telefonun bir bölümünü yazın'],
  ['musteriler.yokMetin', 'Açık hesap ve adres için müşteri kaydı açın'],
  ['musteriler.secin', 'Bir müşteri seçin'],
  ['musteriler.secinMetin', 'Açık hesap bakiyesi, tahsilat ve sipariş geçmişi burada görünür'],
  ['musteriler.secinMetinDamga', 'Açık hesap bakiyesi, tahsilat, damga kartı ve sipariş geçmişi burada görünür'],
  ['musteriler.yukleniyor', 'Müşteri yükleniyor…'],
  ['musteriler.bilgiAlinamadi', 'Müşteri bilgisi alınamadı'],
  ['musteriler.tahsilatAl', 'Tahsilat al'],
  ['musteriler.dogumGunu', 'doğum günü {tarih}'],
  ['musteriler.acikHesap', 'Açık hesap'],
  ['musteriler.sinirDeger', 'sınır {tutar}'],
  ['musteriler.sinirsiz', 'sınırsız'],
  ['musteriler.damga', 'Damga'],
  ['musteriler.toplamHarcama', 'Toplam harcama'],
  ['musteriler.ziyaret', 'Ziyaret'],
  ['musteriler.sonZiyaret', 'son {zaman}'],
  ['musteriler.hareketler', 'Hesap hareketleri'],
  ['musteriler.hareketYok', 'Hareket yok'],
  ['musteriler.hareketYokMetin', 'Açık hesaba yazılan satış ve tahsilat burada'],
  ['musteriler.adresler', 'Adresler'],
  ['musteriler.adresEkle', 'Adres ekle'],
  ['musteriler.adresVarsayilan', 'Ev'],
  ['musteriler.adresYok', 'Adres yok'],
  ['musteriler.adresYokMetin', 'Paket siparişte adres buradan seçilir'],
  ['musteriler.sonSiparisler', 'Son siparişler'],
  ['musteriler.siparisYok', 'Henüz sipariş yok'],
  ['musteriler.siparisYokMetin', 'Bu müşteri adisyona eklenince siparişleri burada görünür'],
  ['musteriler.kaydet', 'Müşteriyi kaydet'],
  ['musteriler.kaydedildi', 'Müşteri kaydedildi'],
  ['musteriler.eposta', 'E-posta'],
  ['musteriler.dogumGunuEtiket', 'Doğum günü'],
  ['musteriler.not', 'Not'],
  ['musteriler.kvkk', 'Kişisel veriler yalnız bu kafe bilgisayarında tutulur, başka sisteme gönderilmez (KVKK)'],
  ['musteriler.tutarIpucuKesirli', 'Tutarı ör. 500 ya da 1.250,50 biçiminde yazın'],
  ['musteriler.tutarIpucu', 'Tutarı ör. 500 ya da {ornek} biçiminde yazın'],
  ['musteriler.sinir.baslik', 'Açık hesap sınırı'],
  ['musteriler.sinir.etiket', 'Açık hesap sınırı ({simge})'],
  ['musteriler.sinir.ipucu', 'boşsa sınırsız'],
  ['musteriler.sinir.ornek', 'Ör. 500'],
  ['musteriler.sinir.kaydet', 'Sınırı kaydet'],
  ['musteriler.sinir.kaydedildi', 'Açık hesap sınırı kaydedildi'],
  ['musteriler.sinir.degistir', 'Sınırı değiştir'],
  ['musteriler.damga.soru', '{hedef} damga kullanılsın mı'],
  ['musteriler.damga.soruNot', 'Müşteriye bir içecek ikram edilir; kartta {kalan} damga kalır'],
  ['musteriler.damga.kullan', 'Damgaları kullan'],
  ['musteriler.damga.kullanildi', '{hedef} damga kullanıldı; bir içecek ikram edin'],
  ['musteriler.tahsilat.baslik', 'Açık hesap tahsilatı'],
  ['musteriler.tahsilat.altBaslik', '{ad} · bakiye {tutar}'],
  ['musteriler.tahsilat.tahsilEt', 'Tahsil et'],
  ['musteriler.tahsilat.tahsilEtTutar', '{tutar} tahsil et'],
  ['musteriler.tahsilat.not', 'Tahsilat ciroya girmez (satış zaten açık hesaba yazıldı); nakitse kasaya girer'],
  ['musteriler.tahsilat.tutar', 'Tutar ({simge})'],
  ['musteriler.tahsilat.tutarGirin', 'Tutarı girin'],
  ['musteriler.tahsilat.alindi', 'Tahsilat alındı'],
  ['musteriler.adres.kaydet', 'Adresi kaydet'],
  ['musteriler.adres.baslik', 'Başlık'],
  ['musteriler.adres.baslikOrnek', 'Ör. ev, iş'],
  ['musteriler.adres.etiket', 'Adres'],
  ['musteriler.adres.ornek', 'Mahalle, cadde, no, daire'],
  ['musteriler.adres.kisa', 'Adres en az 3 harf olmalı'],
  ['musteriler.adres.eklendi', 'Adres eklendi'],
  // Hesap hareketinin sunucunun yazdığı açıklaması (kayıttaki kalıp)
  ['musteriler.not.adisyon', '#{no} adisyon'],
  ['musteriler.not.adisyonYazarkasa', '#{no} adisyon (yazarkasa)'],
  ['musteriler.not.odemeIptali', 'Ödeme iptali: {neden}'],
  ['musteriler.not.fisIptali', 'Yazarkasa fiş iptali: {neden}'],
  // Lisans iletisi
  ['lisans.etkin', 'Lisans etkin'],
  ['lisans.etkinTarih', 'Lisans {tarih} tarihine kadar etkin'],
  ['lisans.bitiyor', 'Lisans {tarih} tarihinde bitiyor: {gun} gün kaldı'],
  ['lisans.bitiyorBir', 'Lisans {tarih} tarihinde bitiyor: {gun} gün kaldı'],
  ['lisans.deneme', 'Deneme süresi: {gun} gün kaldı'],
  ['lisans.denemeBir', 'Deneme süresi: {gun} gün kaldı'],
  ['lisans.neden.sure', 'Lisansın süresi doldu'],
  ['lisans.neden.pasif', 'Lisans pasif'],
  ['lisans.neden.deneme', 'Deneme süresi bitti'],
  ['lisans.uyari', '{neden}: {gun} gün sonra yeni satış kapanacak'],
  ['lisans.uyariBir', '{neden}: {gun} gün sonra yeni satış kapanacak'],
  ['lisans.cevrimdisi', '{neden}: kasa Merkez\'e ulaşamıyor, satış sürüyor. İnternet gelince lisans denetlenir'],
  ['lisans.kapali', '{neden}: yeni satış kapalı. Kayıtlar ve raporlar açık'],
  ['hata.license_blocked', 'Yeni satış kapalı. Lisans için işletme sahibiyle görüşün'],
  // Sürüm seçme listesi
  ['ayarlar.surum.buKasa', 'Bu kasa'],
  ['ayarlar.surum.gonderiliyor', 'Gönderiliyor'],
  ['ayarlar.surum.listeNot', '{kanal} son sürümler. Önceki sürüme dönüş yalnız gün kapalıyken yapılır; veritabanı ve menü kaynağı uyumu denetlenir, önce yedek alınır ve dönülen sürüm {sabit}. “Bu sürümde kalsın” kurulu ya da daha yeni bir sürümü sabitler: kasa ona gün kapalıyken geçer (“Şimdi güncelle” de gün açıkken kurmaz) ve orada kalır'],
  ['ayarlar.surum.listeKanal', 'Güncelleme kanalındaki'],
  ['ayarlar.surum.listeSabit', 'sabitlenir'],
  ['surumSecimi.gecti', ': geçti'],
  ['surumSecimi.gecmedi', ': geçmedi'],
  ['surumSecimi.donusBaslik', '{surum} sürümüne dönülsün mü'],
  ['surumSecimi.donusNot', '{kasa}: {surum} ({tarih}) kurulur. Önce veritabanının yedeği alınır; AsilPOS bir dakika kadar kapanıp bu sürümle açılır ve sürüm sabitlenir (otomatik güncelleme bu sürümde kalır, “Sabitlemeyi kaldır” ile açılır).'],
  ['surumSecimi.neden', 'Neden'],
  ['surumSecimi.nedenOrnek', 'Ör. yeni sürümde fiş yazdırma sorunu'],
  ['surumSecimi.nedenGerekli', 'Dönüşün nedenini yazın'],
  ['surumSecimi.donusOnay', 'Önceki sürüme dön'],
  ['surumSecimi.kalBaslik', '{surum} sürümünde kalınsın mı'],
  ['surumSecimi.kalKuruluNot', '{kasa}: kurulu sürüm ({surum}) sabitlenir; otomatik güncelleme yeni sürüm kurmaz. “Sabitlemeyi kaldır” ile yeniden açılır'],
  ['surumSecimi.kalYeniNot', '{kasa}: {surum} ({tarih}) seçilir. Kasa bu sürüme gün kapalıyken geçer (beklemek istemezseniz “Şimdi güncelle”; gün açıkken kurulmaz), önce veritabanının yedeği alınır; sonra bu sürümde kalır, daha yeni sürüm kurulmaz. “Sabitlemeyi kaldır” ile olağan güncellemeye döner'],
  ['surumSecimi.kal', 'Bu sürümde kalsın'],
  ['surumSecimi.don', 'Bu sürüme dön'],
  ['surumSecimi.yok', '{kanal} listelenen sürüm yok'],
  ['surumSecimi.yokKanal', 'Güncelleme kanalında'],
  ['surumSecimi.sonSurum', ' · son sürüm'],
  ['surumSecimi.kurulu', ' · kurulu'],
  ['surumSecimi.secili', ' · seçili (sabit)'],
  ['surumSecimi.donuluyor', ' · dönülüyor'],
  ['surumSecimi.donulemez', 'Dönülemez: {neden}'],
  ['surumSecimi.secilemez', 'Seçilemez: {neden}'],
  ['surumSecimi.sabit.donuluyor', '{surum} sürümüne dönülüyor'],
  ['surumSecimi.sabit.donuldu', '{surum} sürümüne dönüldü'],
  ['surumSecimi.sabit.secilen', 'Seçilen sürüm: {surum}'],
  ['surumSecimi.sabit.sabit', 'Sabit sürüm: {surum}'],
  ['surumSecimi.sabit.ileriSonu', 'Kasa bu sürüme gün kapalıyken geçer ve orada kalır'],
  ['surumSecimi.sabit.sonu', 'Otomatik güncelleme bu sürümde kalır'],
  ['surumSecimi.sabit.neden', '. Neden: {neden}'],
  // Demonun hata ekranı
  ['demo.acilamadi', 'Demo açılamadı'],
  ['demo.acilamadiDene', 'Sıfırla ve yeniden dene'],
  // Kasa bilgisayarı modu
  ['kasaBilgisayari.baslik', 'Kasa bilgisayarı modu'],
  ['kasaBilgisayari.altBaslik', 'Bu Windows bilgisayarı kasa bilgisayarı gibi görünür ve davranır; her ayar geri alınabilir'],
  ['kasaBilgisayari.alinamadi', 'Kasa bilgisayarı modu alınamadı'],
  ['kasaBilgisayari.acik', 'Açık'],
  ['kasaBilgisayari.kapali', 'Kapalı'],
  ['kasaBilgisayari.durum.uygulandi', 'Uygulandı'],
  ['kasaBilgisayari.durum.bekliyor', 'Bekliyor'],
  ['kasaBilgisayari.durum.uygulanamadi', 'Uygulanamadı'],
  ['kasaBilgisayari.durum.geriAlinamadi', 'Geri alınamadı'],
  ['kasaBilgisayari.durum.kapali', 'Kapalı'],
  ['kasaBilgisayari.acOnay', 'Kasa bilgisayarı modu açılsın mı'],
  ['kasaBilgisayari.acOnayNot', 'Seçili ayarlar bu bilgisayara uygulanır: AsilPOS duvar kâğıdı, güç planı, bildirimler. Önceki değerler saklanır; Eski hâline döndür ile geri gelir'],
  ['kasaBilgisayari.ac', 'Modu aç'],
  ['kasaBilgisayari.geriOnay', 'Eski hâline döndürülsün mü'],
  ['kasaBilgisayari.geriOnayNot', 'Windows ayarları moddan önceki değerlerine döner: duvar kâğıdı, güç planı, bildirimler ve öteki öğeler. Dosyalarınıza ve programlara dokunulmaz'],
  ['kasaBilgisayari.geri', 'Eski hâline döndür'],
  ['kasaBilgisayari.acildi', 'Kasa bilgisayarı modu açıldı; ayarlar birkaç saniyede uygulanır'],
  ['kasaBilgisayari.geriDonuyor', 'Eski hâline döndürülüyor'],
  ['kasaBilgisayari.ogeAcildi', 'Öğe açıldı; birkaç saniyede uygulanır'],
  ['kasaBilgisayari.ogeKapandi', 'Öğe kapandı; önceki hâline döner'],
  ['kasaBilgisayari.yeniKurulum', 'Yeni kurulumda açık başladı ({zaman}). Kapatırsanız Windows ayarları önceki hâline döner.'],
  ['kasaBilgisayari.sonDegisiklik', 'Son değişiklik {zaman}.'],
  ['kasaBilgisayari.varOlan', 'Var olan kurulumda kapalı başlar: güncelleme Windows ayarlarına dokunmaz. Açınca seçili ayarlar uygulanır.'],
  ['kasaBilgisayari.anahtarIpucu', 'açınca aşağıdaki seçili ayarlar uygulanır, kapatınca önceki hâline döner'],
  ['kasaBilgisayari.bilgisayar', 'Bilgisayar'],
  ['kasaBilgisayari.kullanici', 'Kasa ekranını açan Windows kullanıcısı'],
  ['kasaBilgisayari.uygulaniyor', 'Bilgisayar ayarları birkaç saniyede, kullanıcı ayarları kasa ekranı açıkken bir dakika içinde uygulanır'],
  ['kasaBilgisayari.sonAcilis', 'Son açılış süresi'],
  ['kasaBilgisayari.saniye', '{sure} sn'],
  ['kasaBilgisayari.otomatikOturum', 'Otomatik oturum (isteğe bağlı, elle)'],
  ['kasaBilgisayari.otomatikOturumNot', 'Bilgisayar açılınca kasa ekranının parola beklemeden gelmesi için: Windows’ta Başlat › netplwiz yazın, “Kullanıcılar bu bilgisayarı kullanmak için…” kutusunun işaretini kaldırın ve parolayı Windows’un kendi penceresine girin. Kutu görünmüyorsa Ayarlar › Hesaplar › Oturum açma seçenekleri’nde Windows Hello ile oturum açma zorunluluğunu kapatın. AsilPOS parolanızı görmez ve saklamaz.'],
  ['kasaBilgisayari.oge.guc.ad', 'Güç planı: AsilPOS Kasa'],
  ['kasaBilgisayari.oge.guc.aciklama', 'Prizdeyken ekran, uyku, hazırda bekletme ve disk kapanmaz; USB uykuya geçmez, kapak kapanınca bir şey olmaz, uyanınca parola sorulmaz'],
  ['kasaBilgisayari.oge.ag.ad', 'Ağ kartı uyumaz'],
  ['kasaBilgisayari.oge.ag.aciklama', 'Windows ağ kartını kapatıp tablet ve yazarkasa bağlantısını koparmaz; bilgisayar yeniden açılınca tam geçerli olur'],
  ['kasaBilgisayari.oge.etkinSaatler.ad', 'Windows Update çalışma saatleri'],
  ['kasaBilgisayari.oge.etkinSaatler.aciklama', 'Kafe açıkken güncelleme için yeniden başlatmaz: 07:00 ile kapanış saatinden bir saat sonrası arası (kapanış saati yoksa 01:00)'],
  ['kasaBilgisayari.oge.kenarKaydirma.ad', 'Kenardan kaydırma kapalı'],
  ['kasaBilgisayari.oge.kenarKaydirma.aciklama', 'Dokunmatik ekranın kenarından kaydırınca Windows menüleri açılmaz'],
  ['kasaBilgisayari.oge.kilitEkrani.ad', 'Kilit ekranı AsilPOS'],
  ['kasaBilgisayari.oge.kilitEkrani.aciklama', 'Kilit ekranında AsilPOS görseli; Windows Home sürümünde ayarlanamayabilir'],
  ['kasaBilgisayari.oge.duvarKagidi.ad', 'AsilPOS duvar kâğıdı'],
  ['kasaBilgisayari.oge.duvarKagidi.aciklama', 'Masaüstünde AsilPOS simgesi ve şubenin adı; ekranın çözünürlüğünde bu bilgisayarda çizilir'],
  ['kasaBilgisayari.oge.ekranKoruyucu.ad', 'Ekran koruyucu kapalı'],
  ['kasaBilgisayari.oge.ekranKoruyucu.aciklama', 'Kasa boşta beklerken ekran koruyucu açılmaz'],
  ['kasaBilgisayari.oge.baslangicGecikmesi.ad', 'Açılışta bekleme yok'],
  ['kasaBilgisayari.oge.baslangicGecikmesi.aciklama', 'Oturum açılınca Windows başlangıç programlarını bekletmez; kasa ekranı daha erken açılır'],
  ['kasaBilgisayari.oge.bildirimler.ad', 'Windows bildirimleri kapalı'],
  ['kasaBilgisayari.oge.bildirimler.aciklama', 'Köşedeki bildirimler ve güncellemeden sonraki tam ekran tanıtım kasanın önüne çıkmaz'],
  ['kasaBilgisayari.oge.dokunmatikKlavye.ad', 'Dokunmatik klavye'],
  ['kasaBilgisayari.oge.dokunmatikKlavye.aciklama', 'Fiziksel klavye takılı değilken yazı alanına dokununca ekran klavyesi açılır'],
  ['kasaBilgisayari.oge.hoparlor.ad', 'Uyarı sesleri yalnız bu bilgisayarın hoparlöründen'],
  ['kasaBilgisayari.oge.hoparlor.aciklama', 'Yeni sipariş ve zil sesleri müşteri ekranından ya da kulaklıktan çıkmaz: Windows’un varsayılan ses çıkışı dakikada bir denetlenir, bilgisayarın kendi hoparlörüne alınır'],
  // "Denemeyi bitir" penceresi
  ['deneme.gunSayisi', '{sayi} gün'],
  ['deneme.gunSayisiBir', '{sayi} gün'],
  ['deneme.rol.patron', 'Patron'],
  ['deneme.rol.mudur', 'Müdür'],
  ['deneme.rol.kasiyer', 'Barista'],
  ['deneme.zatenBasladi', 'Gerçek kullanım zaten başlamış'],
  ['deneme.baslik.gecis', 'Gerçek kullanıma geçişi tamamla'],
  ['deneme.baslik.basla', 'Gerçek kullanıma başla'],
  ['deneme.baslik.baslaSube', 'Gerçek kullanıma başla · {sube}'],
  ['deneme.basladi', 'Gerçek kullanım başladı'],
  ['deneme.ilkPersonel', 'Yönetim konsolundan gelen ilk personel'],
  ['deneme.ilkPersonelNot', 'PIN’leri Yönetim konsolunda girildiği gibi geçerli olur; kasada PIN’i elle değiştirilmiş hesap korunur.'],
  ['deneme.durumSoruluyor', 'Kasanın durumu soruluyor'],
  ['deneme.geriAlinmaz', 'Bu işlem geri alınmaz; öncesinde yedek alınır'],
  ['deneme.hicbirSilinmez', 'Hiçbir kayıt silinmez; öncesinde yedek alınır'],
  ['deneme.adim3', 'Adım 3 / 3 · '],
  ['deneme.bitir', 'Denemeyi bitir'],
  ['deneme.bitti.gecisSilindi', 'Geçiş tamamlandı: {sayi} deneme günü silindi'],
  ['deneme.bitti.gecis', 'Geçiş tamamlandı'],
  ['deneme.bitti.zaten', 'Gerçek kullanım zaten başlamış; hiçbir şey silinmedi'],
  ['deneme.bitti.kapatildi', '{sonuc}. Örnek PIN’li hesaplar kapatıldı: {kisiler}'],
  ['deneme.subeBaglandi', 'Şube bağlandı: {sube}'],
  ['deneme.baglandi', 'Bağlantı bilgileri kasaya yazıldı.'],
  ['deneme.baglandiKisi', '{kisi} hesabıyla. Bağlantı bilgileri kasaya yazıldı.'],
  ['deneme.yenidenBasliyor', 'AsilPOS yeni bağlantılarla yeniden başlıyor'],
  ['deneme.yenidenBasliyorNot', 'Birkaç saniye sürer; bitince düğme açılır'],
  ['deneme.dogrulamaBekliyor', 'Yönetim konsolu doğrulaması bekliyor'],
  ['deneme.simdiBagla', 'Şimdi bağla'],
  ['deneme.sonrayaBirakildi', 'İnternet yokken sonraya bıraktınız. Kasa açılır; internet gelince üstteki şeritten şubeye bağlayın'],
  ['deneme.inmeyenler', 'Kasaya inmeyen kişiler'],
  ['deneme.inmeyenlerNot', '{liste}. PIN’lerini Yönetim › Personel’den verin'],
  ['deneme.silinecekGunler', 'Silinecek günler'],
  ['deneme.silinecekGunlerNot', '{aralik} silinir: o günlerin adisyonları, ödemeleri, kasa hareketleri, vardiya sayımları, yazarkasa fişleri ve Z raporları. AsilPOS raporlarında görünmezler; Asil yönetim paneline gönderilmiş bir gün orada kalır.'],
  ['deneme.silinecekYok', 'Silinecek deneme günü yok.'],
  ['deneme.denemeGunleri', 'Deneme günleri: {aralik}'],
  ['deneme.erkenSil', 'Bugünden önceki gerçek görünen günler de denemeydi, onları da sil'],
  ['deneme.erkenSilIpucu', '{aralik} gerçek kaydedilmiş görünüyor ama Pavo fişi yok, Asil yönetim paneline de gitmemiş. Yalnız bu günlerde gerçek satış yapmadıysanız işaretleyin'],
  ['deneme.erkenSilKanitli', '. Pavo fişli ya da Asil yönetim paneline gitmiş {sayi} gün silinmez'],
  ['deneme.kalacaklar', 'Kalacaklar'],
  ['deneme.kalacaklarGecis', '{gercek}Menü ve fiyatlar, personel ve roller, {masa}ödeme türleri, yazıcılar, müşteriler ve bütün ayarlar.'],
  ['deneme.gercekGunler', 'Gerçek günler ({sayi}) ve kayıtları. '],
  ['deneme.masaPlani', 'masa planı, '],
  ['deneme.kalacaklarDeneme', 'Menü ve fiyatlar, personel ve roller, {masa}ödeme türleri, {istasyon}yazıcılar ve bütün ayarlar.'],
  ['deneme.masaPlaniQr', 'masa planı ve QR kodları, '],
  ['deneme.istasyonlar', 'istasyonlar, '],
  ['deneme.ornekPinKapanir', 'Örnek PIN’iyle duran hesaplar kapatılır: {kisiler}. Personel’den yeni PIN verip açabilirsiniz'],
  ['deneme.silinecekKayitlar', 'Silinecek deneme kayıtları'],
  ['deneme.sil.adisyonlar', 'Adisyonlar ve satırları ({adisyon}), ödemeler ({odeme}), yazarkasa fişleri ({fis})'],
  ['deneme.sil.gunler', 'İş günleri ve Z raporları ({gun}), kasa hareketleri ({hareket}) ve vardiya sayımları'],
  ['deneme.sil.rezervasyonlar', 'Rezervasyonlar ({rezervasyon}), paket platformu siparişleri ({platform})'],
  ['deneme.sil.musteriler', 'Müşteriler ve açık hesapları ({sayi})'],
  ['deneme.sil.denetim', 'Denetim kaydı ({sayi}); yerine bu işlemin kaydı yazılır'],
  ['deneme.ayrica', 'Ayrıca'],
  ['deneme.ayrica.yedek', 'Önce veritabanının yedeği alınır (Yedek listesinde “deneme-oncesi” adıyla durur, silinmez)'],
  ['deneme.ayrica.simulator', 'Yazarkasa eğitim simülatöründen “Kapalı”ya geçer; Pavo’yu Yönetim › Yazarkasa POS’tan seçin'],
  ['deneme.ayrica.gercek', 'Satışlar bundan sonra gerçektir ve gün sonları Asil yönetim paneline gider; Z numarası baştan (ya da İlk Z numarasından) başlar'],
  ['deneme.pin.ornek', 'PIN’iniz hâlâ örnek PIN'],
  ['deneme.pin.ornekNot', 'Herkesin bildiği PIN gerçek kullanımda kalamaz: yeni PIN’inizi seçin'],
  ['deneme.pin.kendi', 'Kendi yeni PIN’imi seçeceğim'],
  ['deneme.pin.kendiIpucu', 'Seçmezseniz PIN’iniz Yönetim konsolunda Patron için girilen PIN olur'],
  ['deneme.pin.yeni', 'Yeni PIN’iniz'],
  ['deneme.pin.hane', '4–6 hane'],
  ['deneme.pin.goster', 'PIN’i göster'],
  ['deneme.pin.gizle', 'PIN’i gizle'],
  ['deneme.pin.tekrar', 'Yeni PIN (tekrar)'],
  ['deneme.pin.tekrarYazin', 'Yeni PIN’i tekrar yazın'],
  ['deneme.pin.onay', 'Onay için şu anki PIN’iniz'],
  ['deneme.pin.bicim', 'Yeni PIN 4–6 hane rakam'],
  ['deneme.pin.ayni', 'Yeni PIN eskisinden farklı olmalı'],
  ['deneme.pin.eslesmiyor', 'İki PIN aynı değil'],
  ['deneme.pin.simdiki', 'Şu anki PIN’inizi yazın'],
  ['deneme.yedekteKalir', 'Deneme kayıtları yalnız yedekte kalır; gerekirse yedekten geri dönülebilir.'],
  ['deneme.tamam', 'Tamam'],
  ['deneme.girenler', 'Yeni PIN’iyle girenler'],
  ['deneme.atlananlar', 'Atlananlar'],
];
const ONEKLER = ['musteriler.', 'lisans.', 'surumSecimi.', 'kasaBilgisayari.', 'deneme.'];
/**
 * KS34'ten sonra aynı öneklerle eklenen anahtarlar (eski metni yok): Müşteriler › Borcu olanlar ve toplam açık hesap;
 * tahsilattan sonra fiş ve hesap hareketlerini yazdırma; yazarkasası olmayan şubede silinecek deneme kayıtları
 */
const SONRAKI: DilAnahtari[] = [
  'deneme.stok.csv.dosya',
  'musteriler.sekme',
  'musteriler.sekme.tumu',
  'musteriler.sekme.borclu',
  'musteriler.toplamAcikHesap',
  'musteriler.borclu.yok',
  'musteriler.borclu.yokMetin',
  'musteriler.borclu.bulunamadi',
  'musteriler.borclu.sinir',
  'musteriler.tahsilat.sonuc',
  'musteriler.tahsilat.fisYazdir',
  'musteriler.hareketler.yazdir',
  'musteriler.hareketler.yazdirAdi',
  'deneme.sil.adisyonlarYalin',
  'deneme.sil.rezervasyonYalin',
  // Mağazada adisyon yerine satış, menü yerine ürünler
  'deneme.kalacaklarGecisMagaza',
  'deneme.kalacaklarDenemeMagaza',
  'deneme.silinecekGunlerNotMagaza',
  'deneme.sil.adisyonlarMagaza',
  'deneme.sil.adisyonlarYalinMagaza',
  'deneme.ayrica.stok',
  // Mağazanın stoğu korunuyorsa pencere silme yerine nedeni gösterir
  'deneme.stokKorunuyor',
  'deneme.stokKorunuyorAlt',
  'musteriler.cariKapali',
  // Stoğu koruyarak bitirmenin önizleme dosyası (0.111.0)
  'deneme.stok.csv.urun',
  'deneme.stok.csv.barkod',
  'deneme.stok.csv.kod',
  'deneme.stok.csv.yer',
  'deneme.stok.csv.once',
  'deneme.stok.csv.sonra',
  'deneme.stok.csv.neden',
  'deneme.stok.csv.not',
  'deneme.stok.neden.satis',
  'deneme.stok.neden.sayim',
  'deneme.stok.neden.sifirlandi',
  'deneme.stok.neden.degismedi',
  'deneme.stok.belirsiz',
  'deneme.stok.rafaBak',
  // Stoğu koruyarak bitirmenin penceresi ve temiz başlangıç
  'deneme.stoklu.simdiOlmaz',
  'deneme.stoklu.kalir',
  'deneme.stoklu.kalan',
  'deneme.stoklu.oteki',
  'deneme.stoklu.silinir',
  'deneme.stoklu.silinen',
  'deneme.stoklu.fis',
  'deneme.stoklu.platform',
  'deneme.stoklu.silinecekYok',
  'deneme.stoklu.degisecek',
  'deneme.stoklu.bakilacak',
  'deneme.stoklu.listeGor',
  'deneme.stoklu.listeGizle',
  'deneme.stoklu.liste',
  'deneme.stoklu.adet',
  'deneme.stoklu.dahasi',
  'deneme.stoklu.gordum',
  'deneme.stoklu.gordumIpucu',
  'deneme.stoklu.musteri',
  'deneme.stoklu.musteriGecis',
  'deneme.stoklu.rezervasyon',
  'deneme.stoklu.denetim',
  'deneme.stoklu.bitir',
  'deneme.stoklu.yedekteKalir',
  'deneme.stoklu.yenilendi',
  'deneme.stoklu.sonuc',
  'deneme.temiz.ac',
  'deneme.temiz.aciklama',
  'deneme.temiz.stokSilinir',
  'deneme.temiz.oteki',
  'deneme.temiz.rezervasyon',
  'deneme.temiz.satisSilinir',
  'deneme.temiz.kalan',
  'deneme.temiz.yaz',
  'deneme.temiz.bitir',
];

describe('sözlük', () => {
  it('Türkçe değerler eski metnin aynısı; öneklerin bütün anahtarları listede', () => {
    for (const [k, v] of ESKI) expect(tr[k], k).toBe(v);
    const liste = new Set([...ESKI.map(([k]) => k), ...SONRAKI]);
    expect(Object.keys(tr).filter((k) => ONEKLER.some((o) => k.startsWith(o)) && !liste.has(k as DilAnahtari))).toEqual([]);
  });

  it('her anahtarın İngilizcesi var, Türkçe harf yok, yer tutucular aynı', () => {
    const yt = (x: string) => [...x.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
    for (const k of [...ESKI.map(([k]) => k), ...SONRAKI]) {
      expect(en[k], k).toBeTruthy();
      expect(en[k]!, k).not.toMatch(TURKCE_HARF);
      expect(yt(en[k]!), k).toEqual(yt(tr[k]));
    }
  });

  it('ortak sabitlerle aynı: kasa bilgisayarı öğeleri, ilk personelin rolleri, doğrulama şeridi, lisansın nedenleri', () => {
    for (const o of KASA_BILGISAYARI_OGELERI) {
      expect(tr[`kasaBilgisayari.oge.${o}.ad`], o).toBe(KASA_BILGISAYARI_ETIKET[o].ad);
      expect(tr[`kasaBilgisayari.oge.${o}.aciklama`], o).toBe(KASA_BILGISAYARI_ETIKET[o].aciklama);
    }
    for (const r of ILK_PERSONEL_ROLLERI) expect(tr[`deneme.rol.${r}`], r).toBe(ILK_PERSONEL_ETIKETI[r]);
    expect(tr['deneme.dogrulamaBekliyor']).toBe(`${DOGRULAMA_BEKLIYOR.charAt(0).toUpperCase()}${DOGRULAMA_BEKLIYOR.slice(1)}`);
    for (const k of Object.keys(LISANS_NEDENLERI) as (keyof typeof LISANS_NEDENLERI)[]) expect(tr[`lisans.neden.${k}`], k).toBe(LISANS_NEDENLERI[k]);
  });
});

describe('lisans iletisi ekranın dilinde (yanıt değişmez)', () => {
  const GUN = 86_400_000;
  const kurulum = Date.UTC(2026, 11, 1, 9);
  const durumlar = () => {
    const now = Date.UTC(2026, 11, 19, 9);
    return [
      { ad: 'süresiz', v: licenseState({ durum: 'aktif' }, { installedAt: kurulum, now }), now },
      { ad: 'uzun', v: licenseState({ durum: 'aktif', bitis: '2027-06-30' }, { installedAt: kurulum, now }), now },
      { ad: 'yakında', v: licenseState({ durum: 'aktif', bitis: '2026-12-25' }, { installedAt: kurulum, now }), now },
      { ad: 'son gün', v: licenseState({ durum: 'aktif', bitis: '2026-12-19' }, { installedAt: kurulum, now }), now },
      { ad: 'deneme', v: licenseState(null, { installedAt: now - 3 * GUN, now }), now },
      { ad: 'pasif uyarı', v: licenseState({ durum: 'pasif', pasifAt: now - 2 * GUN }, { installedAt: kurulum, now }), now },
      { ad: 'süre uyarı', v: licenseState({ durum: 'aktif', bitis: '2026-12-15' }, { installedAt: kurulum, now }), now },
      { ad: 'deneme bitti', v: licenseState(null, { installedAt: now - (TRIAL_DAYS + 1) * GUN, now }), now },
      { ad: 'kapalı', v: licenseState({ durum: 'pasif', pasifAt: now - (GRACE_DAYS + 1) * GUN }, { installedAt: kurulum, now, confirmedAt: now }), now },
      { ad: 'çevrimdışı', v: licenseState({ durum: 'pasif', pasifAt: now - (GRACE_DAYS + 1) * GUN }, { installedAt: kurulum, now, confirmedAt: null }), now },
    ];
  };

  it('Türkçede sunucunun iletisi olduğu gibi; sözlüğün Türkçesi iletinin aynısı', () => {
    for (const { ad, v, now } of durumlar()) {
      expect(lisansMetni(v, 'tr', now), ad).toBe(v.message);
      // Sözlüğün Türkçesiyle kurulan metin de sunucunun iletisi (tarih Türkçe biçimiyle)
      const trTarih = (ms: number) => new Intl.DateTimeFormat('tr-TR', { timeZone: 'Europe/Istanbul', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(ms));
      const gun = v.until == null ? 0 : Math.max(1, Math.ceil((v.until - now) / GUN));
      const neden = (Object.keys(LISANS_NEDENLERI) as (keyof typeof LISANS_NEDENLERI)[]).find((k) => v.message.startsWith(`${LISANS_NEDENLERI[k]}:`));
      const beklenen =
        v.state === 'aktif'
          ? v.until == null
            ? cevir('tr', 'lisans.etkin')
            : v.soon
              ? cevir('tr', 'lisans.bitiyor', { tarih: trTarih(v.until), gun })
              : cevir('tr', 'lisans.etkinTarih', { tarih: trTarih(v.until) })
          : v.state === 'deneme'
            ? cevir('tr', 'lisans.deneme', { gun })
            : v.state === 'kapali'
              ? cevir('tr', 'lisans.kapali', { neden: tr[`lisans.neden.${neden!}`] })
              : v.offline
                ? cevir('tr', 'lisans.cevrimdisi', { neden: tr[`lisans.neden.${neden!}`] })
                : cevir('tr', 'lisans.uyari', { neden: tr[`lisans.neden.${neden!}`], gun });
      expect(beklenen, ad).toBe(v.message);
    }
  });

  it('İngilizcede durum alanlarından: kalan gün, tarih ve neden', () => {
    const m = Object.fromEntries(durumlar().map(({ ad, v, now }) => [ad, lisansMetni(v, 'en', now)]));
    expect(m).toEqual({
      süresiz: 'Licence active',
      uzun: 'Licence active until 30 June 2027',
      yakında: 'The licence ends on 25 December 2026: 7 days left',
      'son gün': 'The licence ends on 19 December 2026: 1 day left',
      deneme: 'Trial period: 11 days left',
      'pasif uyarı': 'The licence is inactive: new sales close in 5 days',
      'süre uyarı': 'The licence has expired: new sales close in 4 days',
      'deneme bitti': 'The trial period has ended: new sales close in 6 days',
      kapalı: 'The licence is inactive: new sales are closed. Records and reports stay open',
      çevrimdışı: 'The licence is inactive: the till can’t reach Merkez, so sales go on. The licence is checked when the internet is back',
    });
    for (const x of Object.values(m)) expect(x).not.toMatch(TURKCE_HARF);
    // Tanınmayan ileti (eski ya da yeni sunucu) olduğu gibi kalır
    expect(lisansMetni({ state: 'uyari', until: null, message: 'Başka bir ileti' }, 'en')).toBe('Başka bir ileti');
    // Satışı kapatan hatanın İngilizcesi koddan (Türkçe ekran sunucunun iletisini gösterir)
    expect(en['hata.license_blocked']).toBe('New sales are closed: the licence isn’t active. Speak to the business owner about the licence');
  });

  it('şerit ve Ayarlar aynı işlevle; sunucunun iletisi ekrana doğrudan yazılmaz', () => {
    const serit = read('src/components/LicenseStrip.tsx');
    expect(serit).toContain('{lisansMetni(d, dil)}');
    expect(serit).not.toContain('{d.message}');
    const kart = read('src/components/admin/UpdateCard.tsx');
    expect(kart).toContain("<DefRow label={t('ayarlar.lisans.ad')}>{lisansMetni(lic, dil)}</DefRow>");
    expect(kart).not.toContain('{lic.message}');
    // Sunucu nedenleri ortak sabitten yazar (iletinin Türkçesi değişmez)
    const lisans = read('shared/lisans.ts');
    expect(lisans.match(/reason = LISANS_NEDENLERI\.(sure|pasif|deneme);/g)?.length).toBe(3);
  });
});

describe('kaynak', () => {
  /** Yorumlar ve ayıklanan satırlar dışında Türkçe harfli satır */
  const turkceSatirlar = (kod: string, haric: RegExp[] = []) =>
    kod
      .replace(/\{\/\*[\s\S]*?\*\/\}/g, '')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .split('\n')
      .map((l) => l.replace(/(^|[^:'"`])\/\/.*$/, '$1'))
      .filter((l) => TURKCE_HARF.test(l) && !haric.some((r) => r.test(l)));

  it('çevrilen dosyalarda yorum dışında Türkçe metin kalmadı', () => {
    for (const f of ['src/pages/CustomersPage.tsx', 'src/components/admin/DenemeCard.tsx', 'src/components/admin/KasaBilgisayariCard.tsx', 'src/components/LicenseStrip.tsx', 'src/lib/lisans.ts']) {
      expect(turkceSatirlar(read(f)), f).toEqual([]);
    }
    // Sürüm listesi: yalnız terimin kimliği (balonu Türkçe sözlükten; başka dilde düz metin)
    expect(turkceSatirlar(read('src/components/admin/SurumSecimi.tsx'), [/<Terim ad="güncelleme kanalı">/])).toEqual([]);
    const demo = read('src/demo/DemoBar.tsx');
    expect(turkceSatirlar(demo.slice(demo.indexOf('export function DemoFailed(')))).toEqual([]);
  });

  it('Müşteriler: hesap hareketinin sunucu açıklaması kayıtta Türkçe kalır, ekranda dilde (kalıplar sunucunun kalıbı)', () => {
    const orders = read('server/services/orders.ts');
    for (const kalip of ['note: `#${o.no} adisyon`', 'note: `Ödeme iptali: ${reason}`', 'note: `#${o.no} adisyon (yazarkasa)`', 'note: `Yazarkasa fiş iptali: ${reason}`']) expect(orders, kalip).toContain(kalip);
    const en_ = (k: DilAnahtari, d?: Record<string, string | number>) => cevir('en', k, d);
    const tr_ = (k: DilAnahtari, d?: Record<string, string | number>) => cevir('tr', k, d);
    const ornekler: [string, string][] = [
      ['#12 adisyon', 'Sale #12'],
      ['#7 adisyon (yazarkasa)', 'Sale #7 (cash register)'],
      ['Ödeme iptali: Yanlış müşteri', 'Payment cancelled: Yanlış müşteri'],
      ['Yazarkasa fiş iptali: Hatalı fiş', 'Cash register receipt voided: Hatalı fiş'],
      ['Elle yazılan not', 'Elle yazılan not'],
      ['#12 adisyonu', '#12 adisyonu'],
    ];
    for (const [kayit, ingilizce] of ornekler) {
      expect(hareketNotu(kayit, 'tr', tr_), kayit).toBe(kayit);
      expect(hareketNotu(kayit, 'en', en_), kayit).toBe(ingilizce);
    }
    // Ekran içindeki nedeni de çevirir
    expect(hareketNotu('Ödeme iptali: Adisyon iptali', 'en', en_, () => 'Bill cancelled')).toBe('Payment cancelled: Bill cancelled');
    // Sözlüğün Türkçesi kaydın kalıbını kurar
    expect(tr_('musteriler.not.adisyon', { no: 12 })).toBe('#12 adisyon');
    expect(tr_('musteriler.not.fisIptali', { neden: 'x' })).toBe('Yazarkasa fiş iptali: x');
    expect(read('src/pages/CustomersPage.tsx')).toContain('{l.note ? hareketNotu(l.note, dil, tt, nedenAdi) : tt(LEDGER_LABEL[l.kind])}');
  });

  it('Müşteriler: tarih ve tutar ipucu ekranın dilinde; kayda giden değerler aynı', () => {
    const src = read('src/pages/CustomersPage.tsx');
    expect(src).toContain("const birthdayFmtEn = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'long' });");
    expect(src).toContain("{tt('musteriler.dogumGunu', { tarih: fmtBirthday(c.birthday, dil) })}");
    // Tahsilat ve sınır istekleri dile bakmaz
    expect(src).toContain("const send = (pin?: string) => post('/cash/collect', { customerId: selected, methodId: collect.methodId, amount, ...islemKoduGovdesi(ref, refOverride.current), requestId, approverPin: pin });");
    expect(src).toContain('await withApproval((pin) => patch(`/customers/${cust.id}`, { creditLimit: limit ? parseTL(limit) : null, approverPin: pin }));');
  });
});

describe('Müşteriler ekranının tarihleri', () => {
  it('son ziyaret, hesap hareketi ve son siparişler ekranın dilinde; Türkçesi bugünkü biçim', () => {
    const an = Date.parse('2026-12-04T14:05:00+03:00');
    expect(tarihSaat(an, 'tr')).toBe(fmtDateTime(an));
    expect(tarihSaat(an, 'en')).toBe('04/12/2026, 14:05');
    const kaynak = read('src/pages/CustomersPage.tsx');
    expect(kaynak).not.toMatch(/fmtDateTime\(/);
    expect(kaynak.match(/tarihSaat\([a-z.]+At, dil\)/gi)).toHaveLength(3);
  });
});
