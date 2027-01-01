import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { type DilAnahtari, en, tr } from '@shared/dil';
import { SERVICE_MODE_HINT, SERVICE_MODE_LABEL, SERVICE_MODES } from '@shared/service-mode';
import { SUBE_YOK_METNI } from '@shared/sube';
import { isGunuSaatleri } from '@shared/time';
import { zStartPlaceholder } from '@shared/z-no';

/**
 * Yönetim › Ayarlar ve yedek İngilizce (KS28, KP-33d): sayfanın ve kartlarının (fiş yazıcısı, bulut yedeği, sürüm ve
 * güncelleme, deneme modu ve yarım geçiş kartı) metinleri sözlükten (`ayarlar.*`). Türkçesi eski sabit metnin harfi harfine
 * aynısı, İngilizcesinde Türkçe yok; kaydedilen değerler (servis modu, seçenek sorma, saatler, nedenler) dile göre
 * değişmez, yalnız gösterilen ad değişir. Türkçe kasanın çizimi önceki sürümle bayt bayt aynı (geçici aynılık koşusu, PR'da);
 * İngilizce mağazanın ekranı tarayıcıda (`e2e/perakende.mjs` `yonetimIngilizce`). KS28'in bıraktığı "Denemeyi bitir"
 * penceresi, sürüm seçme listesi ve onayları, lisans iletisi ve kasa bilgisayarı modu kartı KS34'te çevrildi
 * (tests/ingilizce-artik.test.ts); sunucunun güncelleme iletileri ve sürüm denetimlerinin metni Türkçe
 */
const root = join(__dirname, '..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');
const TURKCE_HARF = /[çğıöşüÇĞİÖŞÜ]/;

/** Eski ekranın metinleri (KS28 öncesi): sözlüğün Türkçesi bunların aynısı */
const ESKI: [DilAnahtari, string][] = [
  ['ayarlar.panelden', 'Asil yönetim panelindeki şube kaydından gelir; orada değişir'],
  // 0.97.0: kendi adı olmayan mağazada adın nereden geldiği (yeni metinler)
  ['ayarlar.subeden', 'Yazılmadı: şube adından gelir'],
  ['ayarlar.subedenYok', 'Yazılmadı; şubenin adı belli olunca o yazılır'],
  ['ayarlar.fisUstuAddan', 'Yazılmadı: fişte işletme adı yeter'],
  ['ayarlar.geceIpucu', 'gece saatleri o gecenin kapanışıdır (01:00: günün kapanışı ertesi gece 01:00)'],
  ['ayarlar.baslik', 'Ayarlar ve yedek'],
  ['ayarlar.aciklama', 'Fiş, kasa, uyarılar ve nedenler; değişiklik yapınca Kaydet altta çıkar'],
  ['ayarlar.gece', '{saat} (gece)'],
  ['ayarlar.cakisma.bir', 'Değiştirdiğiniz bir ayar başka cihazda da kaydedildi; kaydederseniz sizinki geçer'],
  ['ayarlar.cakisma.cok', 'Değiştirdiğiniz {sayi} ayar başka cihazda da kaydedildi; kaydederseniz sizinkiler geçer'],
  ['ayarlar.cakisma.al', 'Sunucudakini al'],
  ['ayarlar.alinamadi', 'Ayarlar alınamadı'],
  ['ayarlar.yukleniyor', 'Yükleniyor…'],
  ['ayarlar.uyari.bar', 'Bar ekranı'],
  ['ayarlar.uyari.karaoke', 'karaoke'],
  ['ayarlar.uyari.damga', 'damga'],
  ['ayarlar.uyari.uyarilar', 'uyarılar'],
  ['ayarlar.sube.hata', 'Harfle başlamalı; küçük harf, rakam ve tire (en az 2 karakter)'],
  ['ayarlar.z.enAz', 'Z numarası 1 ya da daha büyük olmalı'],
  ['ayarlar.z.geri', 'Z numarası geri alınamaz; son Z {son}'],
  ['ayarlar.bar.alarmHata', 'Alarm süresi uyarıdan uzun olmalı'],
  ['ayarlar.mod.masa.ad', 'Masaya servis'],
  ['ayarlar.mod.masa.ipucu', 'Garson masayı açar, sipariş masada alınır, hesap sonda ödenir'],
  ['ayarlar.mod.yari_self.ad', 'Yarı self servis'],
  ['ayarlar.mod.yari_self.ipucu', 'Sipariş ve ödeme kasada, masa no ya da numaratörle personel masaya götürür'],
  ['ayarlar.mod.self.ad', 'Self servis'],
  ['ayarlar.mod.self.ipucu', 'Sipariş ve ödeme kasada, müşteri numarası çağrılınca tezgâhtan alır'],
  ['ayarlar.mod.qr_self.ad', 'QR + self servis'],
  ['ayarlar.mod.qr_self.ipucu', 'Kasada self servis; masadaki QR ile uygulamadan verilen sipariş masaya düşer, masalar görünür'],
  ['ayarlar.mod.secildi', 'Servis modu: {mod}'],
  ['ayarlar.bar.alarmKayitHata', 'Bar fişi alarmı uyarıdan uzun olmalı'],
  ['ayarlar.sube.gecersiz', 'Şube kimliği geçersiz: harfle başlamalı, küçük harf, rakam ve tire'],
  ['ayarlar.sube.onay.baslik', 'Şube kimliği değişsin mi'],
  ['ayarlar.sube.onay.metinSubeli', 'Asil yönetim paneli bu kasanın günlerini “{sube}” şubesine kaydetti. Kaydederseniz bundan sonraki günler “{yeni}” şubesine gider; gönderilmiş günler yerinde kalır'],
  ['ayarlar.sube.onay.metin', 'Asil yönetim paneli bu kasanın günlerini kabul etti. Kaydederseniz bundan sonraki günler “{yeni}” şubesine gider; gönderilmiş günler yerinde kalır'],
  ['ayarlar.sube.onay.dugme', 'Şube kimliğini değiştir'],
  ['ayarlar.kaydedildi', 'Ayarlar kaydedildi'],
  ['ayarlar.yedek.alindi', 'Yedek alındı'],
  ['ayarlar.kurulum.acik', 'Kurulum modu açık'],
  ['ayarlar.kurulum.kapanir', 'Kurulum modu kaydedince kapanır'],
  ['ayarlar.kurulum.acikNot', 'Giriş ekranında örnek PIN’ler görünüyor. Canlıya geçmeden önce Personel’den PIN’leri değiştirip kurulum modunu kapatın'],
  ['ayarlar.kurulum.kapanirNot', 'Kaydedince örnek PIN’ler giriş ekranından kalkar; vazgeçmek için anahtarı yeniden açın'],
  ['ayarlar.kurulum.ad', 'Kurulum modu'],
  ['ayarlar.mod.baslik', 'Servis modu'],
  ['ayarlar.mod.altBaslik', 'Seçince hemen uygulanır; açılış ekranı, menü ve tezgâh satışı buna göre değişir'],
  ['ayarlar.isletme.baslik', 'İşletme ve fiş'],
  ['ayarlar.isletme.ad', 'İşletme adı'],
  ['ayarlar.isletme.adres', 'Adres'],
  ['ayarlar.isletme.telefon', 'Telefon'],
  ['ayarlar.isletme.telefonIpucu', 'fişte adresin altında'],
  ['ayarlar.isletme.fisUstu', 'Fiş üstü'],
  ['ayarlar.isletme.fisAlti', 'Fiş altı'],
  ['ayarlar.isletme.fisAltiIpucu', 'adisyona “mali değeri yoktur” kendiliğinden yazılır'],
  ['ayarlar.isletme.musteriAdi', 'Fişte müşteri adı'],
  ['ayarlar.isletme.musteriAdiIpucu', 'adisyona müşteri bağlıysa adı hesap fişine yazılır'],
  // 0.87.0'da eklendi (fişin sağ boşluğu da, aşağıda)
  ['ayarlar.isletme.kdv', 'Fişte KDV dökümü'],
  ['ayarlar.isletme.kdvIpucu', 'kapalıysa müşteriye verilen satış ve iade fişinde KDV satırları basılmaz; Z, X ve raporlarda kalır'],
  ['ayarlar.boy.baslik', 'Boylar'],
  ['ayarlar.boy.m', 'M boy adı'],
  ['ayarlar.boy.l', 'L boy adı'],
  ['ayarlar.boy.mEki', 'Asil panelinde M eki'],
  ['ayarlar.boy.lEki', 'Asil panelinde L eki'],
  ['ayarlar.kasa.baslik', 'Kasa ve gün'],
  ['ayarlar.kasa.gunAcik', 'Satış için gün açılmış olmalı'],
  ['ayarlar.kasa.uyanik', 'Ekran kararmasın'],
  ['ayarlar.kasa.uyanikBar', 'kasa bilgisayarı, bar ve tablet ekranları'],
  ['ayarlar.kasa.uyanikIpucu', 'kasa bilgisayarı ve tablet ekranları'],
  ['ayarlar.kasa.asistan', 'Kasa asistanı'],
  ['ayarlar.kasa.asistanIpucu', 'kasada yazarak ya da konuşarak kullanılan asistan: soruları yanıtlar, satış yapar ve ödeme alır; AsilPOS Uzaktan bağlıyken çalışır'],
  ['ayarlar.kasa.gorsel', 'Ürün kartlarında görsel'],
  ['ayarlar.kasa.gorselIpucu', 'sitedeki fotoğraf, kasa bilgisayarında saklanır'],
  ['ayarlar.secenek.baslik', 'Seçenekleri sor'],
  ['ayarlar.secenek.zorunlu', 'Zorunlu seçim varsa'],
  ['ayarlar.secenek.hep', 'Seçenekli her üründe'],
  ['ayarlar.secenek.hepNot', 'Seçeneği olan her ürün pencereyle eklenir; iki boyluda dokunulan boy seçili gelir'],
  ['ayarlar.secenek.zorunluNot', 'Ürün tek dokunuşla eklenir (süt gibi isteğe bağlı seçenek varsayılanıyla); şeker gibi zorunlu seçimi olan pencereyle açılır'],
  ['ayarlar.gunSonu.baslik', 'Gün sonu ve Z'],
  ['ayarlar.gunSonu.banknot', 'Banknot banknot sayım'],
  ['ayarlar.gunSonu.banknotIpucu', 'açıkken gün sonunda, kasa föyünde ve kasayı devrederken kaç tane 200’lük, 100’lük olduğu da sayılabilir; kapalıyken yalnız toplam nakit girilir'],
  ['ayarlar.kapanis.ad', 'Kapanış saati hatırlatması'],
  ['ayarlar.kapanis.ipucu', 'kapanışa 30 dakika kala kasada sağ altta “Gün sonu al” bildirimi çıkar; gün 05:00’te döner, {gece}'],
  ['ayarlar.kapanis.kisa', 'Kapanış'],
  ['ayarlar.kapanis.saat', 'Kapanış saati'],
  ['ayarlar.otoGunSonu.ipucu', 'açık adisyon varsa alınmaz; sayım sonra Kasa föyünden girilir; {gece}'],
  ['ayarlar.otoGunSonu.ad', 'Otomatik gün sonu'],
  ['ayarlar.otoGunSonu.kisa', 'Saat'],
  ['ayarlar.otoGunSonu.saat', 'Otomatik gün sonu saati'],
  ['ayarlar.sube.ad', 'Şube kimliği'],
  ['ayarlar.sube.konsol', 'Yönetim konsolundan bağlandı: {ad}. Değiştirmek için Yönetim konsolu'],
  ['ayarlar.sube.ipucuSite', 'Bu kasanın şubesi: gün sonu Asil yönetim panelinde bu şubenin cirosuna yazılır; sitenin online siparişleri, masa çağrıları ve Tükendi\'si bu şube adına okunur ve yazılır. Asil yönetim panelinin kurulum bağlantısıyla kurulan kasada kendiliğinden gelir; paneldeki kimliğin aynısı olmalı'],
  ['ayarlar.sube.ipucu', 'Bu kasanın şubesi: gün sonu Asil yönetim panelinde bu şubenin cirosuna yazılır. Asil yönetim panelinin kurulum bağlantısıyla kurulan kasada kendiliğinden gelir; paneldeki kimliğin aynısı olmalı'],
  ['ayarlar.sube.yok', 'Şube seçilmedi: gün sonu, devir, personel listesi, site ve platform anahtarları şube belli olunca başlar. Kasa şubesini Asil yönetim panelinin kurulum bağlantısından kendiliğinden alır; elle kurulan kasada patron Yönetim › Ayarlar ve yedek › Şube kimliği\'ne yazar'],
  ['ayarlar.sube.kilit.farkli', 'Kilitli: Asil yönetim paneli bu kasanın günlerini “{sube}” şubesine kaydetti; kayıtlı kimlik şu an “{kimlik}”. O şubeye dönmek onay istemez, başka kimlik patronun ayrıca onayını ister'],
  ['ayarlar.sube.kilit.ayni', 'Kilitli: Asil yönetim paneli bu kasanın günlerini “{sube}” şubesine kaydetti. Değiştirmek patronun ayrıca onayını ister'],
  ['ayarlar.sube.kilit.kabul', 'Kilitli: Asil yönetim paneli bu kasanın günlerini kabul etti. Değiştirmek patronun ayrıca onayını ister'],
  ['ayarlar.z.ilk', 'İlk Z numarası'],
  ['ayarlar.z.ilkIpucu', 'Önceki kasa programının son Z numarasının bir fazlası. Geçiş gününden önce bir kez girilir; sonraki gün sonları buradan devam eder'],
  ['ayarlar.z.bosSon', 'Boşsa son Z’den devam eder'],
  ['ayarlar.z.bosBir', 'Boşsa 1’den'],
  ['ayarlar.z.alinamadi', 'Son Z alınamadı'],
  ['ayarlar.z.son', 'Son Z: {z}'],
  ['ayarlar.z.gunYok', 'Henüz gün açılmadı'],
  ['ayarlar.z.siradaki', 'sıradaki gün: Z {z}'],
  ['ayarlar.odemeKilit.baslik', 'Ödeme ve kilit'],
  ['ayarlar.hizliNakit', 'Hızlı nakit düğmeleri ({simge}, satır satır)'],
  ['ayarlar.servisUcreti', 'Servis ücreti (%)'],
  ['ayarlar.servisUcretiIpucu', 'masa adisyonlarına eklenir'],
  ['ayarlar.kilit', 'Otomatik kilit (dk)'],
  ['ayarlar.kilitIpucu', '0 yazılırsa kilitlenmez'],
  ['ayarlar.bar.ad', 'Bar ekranı ve “Bara gönder”'],
  ['ayarlar.bar.ipucu', 'kapalıyken sipariş bara gitmez, adisyonda “Kaydet” çıkar ve Bar menüden kalkar'],
  ['ayarlar.bar.uyari', 'Bar fişi uyarısı (dk)'],
  ['ayarlar.bar.uyariIpucu', 'bu süreyi geçen fiş sarıya döner'],
  ['ayarlar.bar.alarm', 'Bar fişi alarmı (dk)'],
  ['ayarlar.bar.alarmIpucu', 'bu süreyi geçen fiş kırmızıya döner'],
  ['ayarlar.oda.baslik', 'Karaoke odası'],
  ['ayarlar.oda.adim', 'Oda ücret adımı (dk)'],
  ['ayarlar.oda.enAz', 'Oda en az süre (dk)'],
  ['ayarlar.uyari.damgali', 'Damga ve uyarılar'],
  ['ayarlar.uyari.baslik', 'Uyarılar'],
  ['ayarlar.uyari.damgaHedef', 'Hediye için damga'],
  ['ayarlar.uyari.indirim', 'İndirim uyarısı (%)'],
  ['ayarlar.uyari.indirimIpucu', 'bu oran ve üstü uyarı düşer'],
  ['ayarlar.uyari.kasaFarki', 'Kasa farkı alarmı ({simge})'],
  ['ayarlar.neden.baslik', 'Nedenler'],
  ['ayarlar.neden.altBaslik', 'Satır satır yazın; kasada bu sırayla çıkar'],
  ['ayarlar.neden.iptal', 'İptal'],
  ['ayarlar.neden.ikram', 'İkram'],
  ['ayarlar.neden.odenmez', 'Ödenmez'],
  ['ayarlar.neden.odenmezIpucu', 'ör. personel yemeği, patron hesabı'],
  ['ayarlar.neden.zayi', 'Zayi'],
  ['ayarlar.neden.zayiIpucu', 'ör. döküldü, yanlış hazırlandı'],
  ['ayarlar.neden.indirim', 'İndirim'],
  ['ayarlar.neden.indirimIpucu', 'nedene dokununca hazır yüzde yazılır'],
  ['ayarlar.neden.yuzde', 'Hazır indirim yüzdesi'],
  ['ayarlar.neden.yuzdeIpucu', '0 yazılırsa yüzde elle girilir'],
  ['ayarlar.yedek.baslik', 'Yedek'],
  ['ayarlar.yedek.altBaslik', 'Her gün kendiliğinden alınır, son {gun} gün tutulur'],
  ['ayarlar.yedek.simdi', 'Şimdi yedek al'],
  ['ayarlar.yedek.klasor', 'Klasör: {klasor}.'],
  ['ayarlar.yedek.kopyala', 'Bu klasörü haftada bir başka diske ya da buluta kopyalayın'],
  ['ayarlar.yedek.alinamadi', 'Yedek listesi alınamadı'],
  ['ayarlar.yedek.yok', 'Henüz yedek alınmadı'],
  ['ayarlar.yedek.yokNot', 'Yedek her gün kendiliğinden alınır; hemen almak için Şimdi yedek al’a basın'],
  ['ayarlar.yedek.son', 'Son yedek'],
  ['ayarlar.kaydedilmemis', 'Kaydedilmemiş değişiklik'],
  ['ayarlar.vazgec', 'Vazgeç'],
  ['ayarlar.kaydet', 'Kaydet'],
  ['ayarlar.yazici.secildiBildirim', 'Fiş yazıcısı: {ad}. Kasa ekranı bir sonraki açılışta buna basar'],
  ['ayarlar.yazici.otomatikBildirim', 'Fiş yazıcısı kendiliğinden seçilecek'],
  ['ayarlar.yazici.baslik', 'Fiş yazıcısı'],
  ['ayarlar.yazici.altBaslik', 'Kablolu (USB) ya da ağdaki yazıcı; fiş, Z ve X önizlemesiz buradan çıkar'],
  ['ayarlar.yazici.otomatik', 'Kendiliğinden seçildi'],
  ['ayarlar.yazici.secildi', 'Seçildi'],
  ['ayarlar.yazici.secilmedi', 'Seçilmedi'],
  ['ayarlar.yazici.alinamadi', 'Yazıcılar alınamadı'],
  ['ayarlar.yazici.bildirimYok', 'Kasa bilgisayarındaki yazıcılar kasa ekranı açılırken burada listelenir (masaüstündeki AsilPOS Kasa). Yazıcıyı USB ile takın; Windows sürücüsünü kurduktan sonra kasa ekranını kapatıp açın'],
  ['ayarlar.yazici.cevrimDisi', 'çevrim dışı'],
  ['ayarlar.yazici.kagitsiz', 'kâğıda basmaz'],
  ['ayarlar.yazici.buradan', 'Fiş buradan'],
  ['ayarlar.yazici.kullan', 'Bunu kullan'],
  ['ayarlar.yazici.sonBildirim', 'Son bildirim {zaman}.'],
  ['ayarlar.yazici.varsayilan', 'Kasa ekranı açılırken bu yazıcı Windows’un varsayılan yazıcısı yapılır.'],
  ['ayarlar.yazici.birdenCok', 'Birden çok yazıcı var: fişin çıkacağını seçin.'],
  ['ayarlar.yazici.yok', 'Kâğıda basan yazıcı yok: yazıcının USB kablosunu ve sürücüsünü kontrol edin.'],
  ['ayarlar.yazici.deneme', 'Deneme fişi yazdır'],
  ['ayarlar.yazici.otomatikSec', 'Kendiliğinden seçilsin'],
  ['ayarlar.yazici.dogrudanNot', 'Doğrudan basmada fiş hangi cihazdan istenirse istensin bu yazıcıdan çıkar; yazıcıya ulaşılamazsa o cihazın yazdırma penceresi açılır'],
  ['ayarlar.yazici.denemeNot', 'Deneme fişini kasa bilgisayarında basın: telefonda ya da tablette basılırsa o cihazın yazdırma penceresi açılır'],
  ['ayarlar.yazici.denemeGitti', 'Deneme fişi yazıcıya doğrudan gönderildi'],
  ['ayarlar.yazici.denemeTarayici', 'Kasa yazıcıya ulaşamadı; fiş tarayıcıdan gönderildi. Kâğıt çıkmadıysa yazıcının açık olduğuna ve ağ adresine bakın'],
  ['ayarlar.yazici.dogrudanAcildi', 'Fişler doğrudan yazıcıya gidecek'],
  ['ayarlar.yazici.dogrudanKapandi', 'Fişler tarayıcının yazdırmasıyla basılacak'],
  ['ayarlar.yazici.dogrudan', 'Fişi doğrudan yazıcıya gönder (yazdırma penceresi açılmaz)'],
  ['ayarlar.yazici.dogrudanIpucu', 'ağdaki fiş yazıcısına (IP adresli port); ulaşılamazsa kasa uyarır ve fişi tarayıcıdan dener{masa}'],
  ['ayarlar.yazici.dogrudanMasa', '. Masa kartları hep tarayıcıdan'],
  ['ayarlar.yazici.isyeriAcildi', 'Ödemeden sonra işyeri nüshası çıkacak'],
  ['ayarlar.yazici.isyeriKapandi', 'İşyeri nüshası çıkmayacak'],
  ['ayarlar.yazici.isyeri', 'Ödeme sonrası işyeri nüshası'],
  ['ayarlar.yazici.isyeriIpucu', '{dokum}, toplam, ödeme türleri{fisNo}'],
  ['ayarlar.yazici.isyeriMutfak', 'bar ve hazırlık için: adisyon no, kalemler ve seçenekler'],
  ['ayarlar.yazici.isyeriKalem', 'kalem dökümü: satış no, kalemler'],
  ['ayarlar.yazici.isyeriFisNo', ', yazarkasa fiş no'],
  ['ayarlar.yazici.musteriAcildi', 'Ödemeden sonra müşteri nüshası çıkacak'],
  ['ayarlar.yazici.musteriKapandi', 'Müşteri nüshası çıkmayacak'],
  ['ayarlar.yazici.musteri', 'Ödeme sonrası müşteri nüshası'],
  ['ayarlar.yazici.musteriIpucu', 'sipariş numarası çok büyük (çağrı için), kalemler; yazarkasa bağlıyken de basılır, “mali değeri yoktur” yazar'],
  ['ayarlar.yazici.sagBosluk', 'Fişin sağ boşluğu'],
  ['ayarlar.yazici.sagBoslukMm', '{mm} mm'],
  ['ayarlar.yazici.sagBoslukIpucu', 'Fişin sağ kenarı kesiliyorsa artırın, sonra deneme fişi yazdırıp bakın. Yazı küçülmez, satırlar daha erken alta kayar'],
  ['ayarlar.yazici.sagBoslukKaydedildi', 'Fişin sağ boşluğu {mm} mm'],
  ['ayarlar.bulut.indirildi', 'Yedek indirildi; AsilPOS yeniden açılıyor'],
  ['ayarlar.bulut.sec', 'Dönmek istediğiniz yedeği seçin'],
  ['ayarlar.bulut.geri', 'Geri'],
  ['ayarlar.bulut.don', 'Bu yedeğe dön'],
  ['ayarlar.bulut.alinamadi', 'Yedekler alınamadı'],
  ['ayarlar.bulut.kurulum', 'Kurulum'],
  ['ayarlar.bulut.kurulumIpucu', 'Bilgisayar değiştiyse eski kurulumun yedekleri'],
  ['ayarlar.bulut.buListe', '{kod} (bu liste)'],
  ['ayarlar.bulut.yok', 'Bu kurulumun bulutta yedeği yok'],
  ['ayarlar.bulut.uyari', 'Bu yedekten sonraki kayıtlar geri gelmez'],
  ['ayarlar.bulut.uyariNot', 'Şu anki veritabanının kopyası yedek klasörüne alınır, sonra seçtiğiniz yedek yerine konur ve AsilPOS yeniden açılır (yaklaşık yarım dakika)'],
  ['ayarlar.bulut.pin', 'Kendi PIN’iniz'],
  ['ayarlar.bulut.pinGoster', 'PIN’i göster'],
  ['ayarlar.bulut.pinGizle', 'PIN’i gizle'],
  ['ayarlar.bulut.yuklendi', 'Yedek buluta yüklendi ({boyut})'],
  ['ayarlar.bulut.baslik', 'Bulut yedeği'],
  ['ayarlar.bulut.altBaslik', 'Her gün şifrelenip buluta gider; bilgisayar bozulsa da veriler kaybolmaz'],
  ['ayarlar.bulut.gidemedi', 'Gidemedi'],
  ['ayarlar.bulut.acik', 'Açık'],
  ['ayarlar.bulut.bekliyor', 'Bekliyor'],
  // Kullanılabilir anahtar kalmayınca kart gizlenmez (M-K1); eski ekranda yoktu
  ['ayarlar.bulut.durdu', 'Durdu'],
  ['ayarlar.bulut.durduBaslik', 'Bulut yedeği gitmiyor'],
  ['ayarlar.bulut.durduNot', 'AsilPOS Uzaktan’ın adresi ya da kullanılabilir anahtarı eksik. Yönetim › Bağlantı bilgileri › AsilPOS Uzaktan kartında düzeltin'],
  ['ayarlar.henuzYok', 'Henüz yok'],
  ['ayarlar.bulut.sonHata', 'Son hata'],
  ['ayarlar.bulut.simdi', 'Şimdi yedekle'],
  ['ayarlar.bulut.geriYukle', 'Buluttan geri yükle'],
  ['ayarlar.surum.durum.guncel', 'Güncel'],
  ['ayarlar.surum.durum.indiriliyor', 'İndiriliyor'],
  ['ayarlar.surum.durum.bekliyor', 'Gün kapanınca kurulacak'],
  ['ayarlar.surum.durum.kuruluyor', 'Kuruluyor'],
  ['ayarlar.surum.durum.geriDondu', 'Eski sürüme dönüldü'],
  ['ayarlar.surum.durum.hata', 'Sorun var'],
  ['ayarlar.surum.durum.kapali', 'Kapalı'],
  ['ayarlar.surum.sabitlendi', 'Sürüm sabitlendi'],
  ['ayarlar.surum.secildi', '{surum} seçildi; kasa bu sürüme gün kapalıyken geçer'],
  ['ayarlar.surum.kaldirOnay', 'Sürüm sabitlemesi kaldırılsın mı'],
  ['ayarlar.surum.kaldirOnayNot', 'Otomatik güncelleme yeniden açılır: yeni sürüm gün kapalıyken kendiliğinden kurulur'],
  ['ayarlar.surum.kaldir', 'Sabitlemeyi kaldır'],
  ['ayarlar.surum.sabitleOnay', 'Bu sürüm sabitlensin mi'],
  ['ayarlar.surum.sabitleOnayNot', 'Otomatik güncelleme bu sürümde kalır; yeni sürüm “Sabitlemeyi kaldır”dan sonra kurulur'],
  ['ayarlar.surum.sabitle', 'Sürümü sabitle'],
  ['ayarlar.surum.kaldirildi', 'Sabitleme kaldırıldı; otomatik güncelleme yeniden açık'],
  ['ayarlar.surum.gunAcikOnay', 'Gün açık: şimdi mi güncellensin'],
  ['ayarlar.surum.gunAcikOnayNot', 'Yeni sürüm varsa hemen kurulur: AsilPOS bir dakika kadar kapanır, tabletler bekler, açık adisyonlar kaybolmaz. Vazgeçerseniz gün sonundan sonra kendiliğinden kurulur'],
  ['ayarlar.surum.simdi', 'Şimdi güncelle'],
  ['ayarlar.surum.seciliGunSonu', 'Seçilen sürüm {surum} gün sonunda kurulur'],
  ['ayarlar.surum.seciliKuruluyor', 'Seçilen sürüm {surum} kuruluyor'],
  ['ayarlar.surum.denetleniyorGunSonu', 'Yeni sürüm denetleniyor; varsa gün sonunda kurulur'],
  ['ayarlar.surum.denetleniyorHemen', 'Yeni sürüm denetleniyor; varsa hemen kurulur'],
  ['ayarlar.surum.baslik', 'Sürüm ve güncelleme'],
  ['ayarlar.surum.altBaslik', 'Yeni sürüm kendiliğinden iner, gün kapalıyken kurulur; beklemek istemezseniz Şimdi güncelle'],
  ['ayarlar.surum.alinamadi', 'Sürüm bilgisi alınamadı'],
  ['ayarlar.surum.kuruldu', 'Yeni sürüm kuruldu'],
  ['ayarlar.surum.yenile', 'Yenile'],
  ['ayarlar.surum.yenileNot', 'Bu ekran eski sürümde açık; yenileyince yeni sürüm gelir'],
  ['ayarlar.surum.kurulu', 'Kurulu sürüm'],
  ['ayarlar.surum.durumEtiketi', 'Durum'],
  ['ayarlar.surum.istek', 'İstek gönderildi; güncelleyici birkaç saniye içinde bakar'],
  ['ayarlar.surum.yeni', 'Yeni sürüm'],
  ['ayarlar.surum.sonDenetim', 'Son denetim'],
  ['ayarlar.surum.secilen', 'Seçilen sürüm'],
  ['ayarlar.surum.sabit', 'Sabit sürüm'],
  ['ayarlar.surum.sonGuncelleme', 'Son güncelleme'],
  ['ayarlar.surum.ilkDenetim', 'Güncelleyici ilk denetimini yapınca durum burada görünür'],
  ['ayarlar.surum.elle', 'Otomatik güncelleme yalnız Windows kurulumunda çalışır; bu sunucu elle güncellenir'],
  ['ayarlar.lisans.ad', 'Lisans'],
  ['ayarlar.lisans.sonGun', 'Lisans son günü'],
  ['ayarlar.lisans.kod', 'Şube kodu'],
  ['ayarlar.lisans.merkez', 'Merkez'],
  ['ayarlar.lisans.sonBaglanti', 'son bağlantı {zaman}'],
  ['ayarlar.lisans.baglanmadi', 'Henüz bağlanmadı; internet gelince kendini bildirir'],
  ['ayarlar.surum.sabitIpucu', 'Sürüm sabit: önce sabitlemeyi kaldırın'],
  ['ayarlar.surum.sec', 'Sürüm seç'],
  ['ayarlar.surum.kuruluyorNot', 'Kuruluyor; AsilPOS bir dakika içinde yeniden açılır'],
  ['ayarlar.surum.denetleniyor', 'Denetleniyor…'],
  ['ayarlar.surum.listeAlinamadi', 'Sürüm listesi alınamadı'],
  ['ayarlar.deneme.baslik', 'Deneme modu'],
  ['ayarlar.deneme.acik', 'Açık'],
  ['ayarlar.deneme.altBaslikKafe', 'Kafede her şeyi gönül rahatlığıyla deneyin: satışlar gerçek sayılmaz'],
  ['ayarlar.deneme.altBaslik', 'Mağazada her şeyi gönül rahatlığıyla deneyin: satışlar gerçek sayılmaz'],
  ['ayarlar.deneme.not', 'Deneme sırasında açılan adisyonlar, ödemeler ve gün sonları eğitimdir: Asil yönetim paneline gitmez, {yazarkasa}giriş ekranında örnek PIN’ler durur. Denemeniz bitince aşağıdaki düğmeyle gerçek kullanıma geçin; deneme kayıtları silinir, kurulumunuz ({kurulum}) kalır.'],
  ['ayarlar.deneme.yazarkasa', 'yazarkasa eğitim simülatöründedir, '],
  ['ayarlar.deneme.kurulumMasa', 'menü, personel, masalar, ayarlar'],
  ['ayarlar.deneme.kurulum', 'ürünler, personel, ayarlar'],
  ['ayarlar.deneme.sayac', 'Şu ana kadar: {adisyon} adisyon, {odeme} ödeme, {gun} gün'],
  ['ayarlar.deneme.gunAcik', 'Açık bir gün var'],
  ['ayarlar.deneme.gunAcikNot', 'Önce Kasa’dan gün sonunu alın, sonra denemeyi bitirin'],
  ['ayarlar.deneme.gecisGunAcikNot', 'Önce Kasa’dan gün sonunu alın, sonra geçişi tamamlayın'],
  ['ayarlar.deneme.bitir', 'Denemeyi bitir, gerçek kullanıma başla'],
  ['ayarlar.deneme.gecisBaslik', 'Gerçek kullanıma geçiş tamamlanmadı'],
  ['ayarlar.deneme.gecisAltBaslik', 'Gün açmadan önce geçişi tamamlayın'],
  ['ayarlar.deneme.gecisNot', 'Deneme modu kapanmış ama “gerçek kullanıma başla” adımı yapılmamış. Geçişi tamamlayınca deneme günleri silinir, başlangıç kaydedilir, örnek PIN’li hesaplar kapanır. Ne silineceğini açılan pencere tek tek yazar; önce yedek alınır.'],
  ['ayarlar.deneme.ornekPin', 'Örnek PIN’li hesaplar açık'],
  ['ayarlar.deneme.gecisTamamla', 'Geçişi tamamla'],
  // KS34: sürüm seçme listesinin açıklaması ve onaylara giden kasa adı (eski metin)
  ['ayarlar.surum.buKasa', 'Bu kasa'],
  ['ayarlar.surum.gonderiliyor', 'Gönderiliyor'],
  [
    'ayarlar.surum.listeNot',
    '{kanal} son sürümler. Önceki sürüme dönüş yalnız gün kapalıyken yapılır; veritabanı ve menü kaynağı uyumu denetlenir, önce yedek alınır ve dönülen sürüm {sabit}. “Bu sürümde kalsın” kurulu ya da daha yeni bir sürümü sabitler: kasa ona gün kapalıyken geçer (“Şimdi güncelle” de gün açıkken kurmaz) ve orada kalır',
  ],
  ['ayarlar.surum.listeKanal', 'Güncelleme kanalındaki'],
  ['ayarlar.surum.listeSabit', 'sabitlenir'],
  // 0.104.1: etiket yazıcısı takılı mağazada kartın notları (yeni metinler)
  ['ayarlar.yazici.etiketYazicisi', 'etiket yazıcısı'],
  ['ayarlar.yazici.yenidenAc', 'Fişler için kasa penceresini kapatıp açın'],
  ['ayarlar.yazici.yalnizEtiket', 'Fiş yazıcısı yok: etiket yazıcısına fiş gitmez.'],
  // 0.104.0: masası olmayan mağazada adisyon yerine satış ve fiş (yeni metinler)
  ['ayarlar.isletme.fisAltiIpucuMagaza', 'fişe “mali değeri yoktur” kendiliğinden yazılır'],
  ['ayarlar.isletme.musteriAdiIpucuMagaza', 'satışa müşteri bağlıysa adı fişe yazılır'],
  ['ayarlar.neden.zayiIpucuMagaza', 'ör. kırıldı, hasarlı'],
  ['ayarlar.neden.odenmezIpucuMagaza', 'ör. personel kullanımı, patron hesabı'],
  ['ayarlar.yazici.musteriIpucuMagaza', 'fiş numarası büyük, kalemler; “mali değeri yoktur” yazar'],
  ['ayarlar.otoGunSonu.ipucuMagaza', 'açık satış varsa alınmaz; sayım sonra Kasa föyünden girilir; {gece}'],
  ['ayarlar.surum.gunAcikOnayNotMagaza', 'Yeni sürüm varsa hemen kurulur: AsilPOS bir dakika kadar kapanır, tabletler bekler, açık satışlar kaybolmaz. Vazgeçerseniz gün sonundan sonra kendiliğinden kurulur'],
  ['ayarlar.deneme.notMagaza', 'Deneme sırasında açılan satışlar, ödemeler ve gün sonları eğitimdir: Asil yönetim paneline gitmez, {yazarkasa}giriş ekranında örnek PIN’ler durur. Denemeniz bitince aşağıdaki düğmeyle gerçek kullanıma geçin; deneme kayıtları silinir, kurulumunuz ({kurulum}) kalır.'],
  ['ayarlar.deneme.sayacMagaza', 'Şu ana kadar: {adisyon} satış, {odeme} ödeme, {gun} gün'],
  // 0.105.1: stoğu korunan mağazanın kartı (yeni metin)
  ['ayarlar.deneme.notKorunan', 'Deneme sırasında açılan satışlar, ödemeler ve gün sonları eğitimdir: Asil yönetim paneline gitmez, {yazarkasa}giriş ekranında örnek PIN’ler durur.'],  // Denemeyi stoğu koruyarak bitiren sürümün kartları
  ['ayarlar.deneme.notStoklu', 'Deneme sırasında açılan satışlar, ödemeler ve gün sonları eğitimdir: Asil yönetim paneline gitmez, {yazarkasa}giriş ekranında örnek PIN’ler durur. Denemeniz bitince aşağıdaki düğmeyle gerçek kullanıma geçin; yalnız deneme satışları silinir, stok, sayımlar, müşteriler ve kurulumunuz ({kurulum}) kalır.'],
  ['ayarlar.deneme.gecisStoklu', 'Stok ve sayımlar kalır.'],
];

describe('sözlük', () => {
  it('Türkçe değerler eski metnin aynısı; anahtarların hepsi listede', () => {
    for (const [k, v] of ESKI) expect(tr[k], k).toBe(v);
    expect(Object.keys(tr).filter((k) => k.startsWith('ayarlar.')).sort()).toEqual(ESKI.map(([k]) => k).sort());
  });

  it('her anahtarın İngilizcesi var, Türkçe harf yok, yer tutucular aynı', () => {
    const yt = (x: string) => [...x.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
    for (const [k] of ESKI) {
      expect(en[k], k).toBeTruthy();
      expect(en[k]!, k).not.toMatch(TURKCE_HARF);
      expect(yt(en[k]!), k).toEqual(yt(tr[k]));
    }
  });

  it('ortak sabitlerin Türkçesiyle aynı: servis modu, şubesiz kasa notu, Z yer tutucusu, gece saati', () => {
    for (const m of SERVICE_MODES) {
      expect(tr[`ayarlar.mod.${m}.ad` as DilAnahtari], m).toBe(SERVICE_MODE_LABEL[m]);
      expect(tr[`ayarlar.mod.${m}.ipucu` as DilAnahtari], m).toBe(SERVICE_MODE_HINT[m]);
    }
    expect(tr['ayarlar.sube.yok']).toBe(SUBE_YOK_METNI);
    expect([tr['ayarlar.z.bosSon'], tr['ayarlar.z.bosBir']]).toEqual([zStartPlaceholder(3), zStartPlaceholder(0)]);
    for (const s of isGunuSaatleri()) expect(s.gece ? tr['ayarlar.gece'].replace('{saat}', s.deger) : s.deger).toBe(s.etiket);
  });
});

describe('ekran', () => {
  const sayfa = read('src/pages/admin/SettingsAdmin.tsx');

  it('kayıtta değer durur: yalnız gösterilen ad sözlükten', () => {
    // Seçenek sorma, saat listeleri ve servis modu kayıtta anahtarla; ad gösterimde
    expect(sayfa).toContain("{ value: 'zorunlu', label: t('ayarlar.secenek.zorunlu') }");
    expect(sayfa).toContain("{ value: 'hep', label: t('ayarlar.secenek.hep') }");
    expect(sayfa).toContain('<option key={o.deger} value={o.deger}>');
    expect(sayfa).toContain('<option key={o.dakika} value={String(o.dakika / 60)}>');
    expect(sayfa).toContain('onClick={() => void chooseMode(m)}');
    expect(sayfa).toContain("await put('/admin/settings', { serviceMode: next });");
    expect(sayfa).toMatch(/const modAdi = \(t: \(k: DilAnahtari\) => string, m: ServiceMode\) => t\(`ayarlar\.mod\.\$\{m\}\.ad` as DilAnahtari\);/);
    expect(sayfa).not.toMatch(/SERVICE_MODE_LABEL|SERVICE_MODE_HINT/);
  });

  it('sayılar ve büyük harf ekranın dilinde', () => {
    expect(sayfa).toContain("(f.size / 1048576).toLocaleString(dilEtiketi(dil), { maximumFractionDigits: 1 })");
    expect(sayfa).toContain('const buyukBas = (s: string, dil: Dil) => s.charAt(0).toLocaleUpperCase(dilEtiketi(dil)) + s.slice(1);');
    expect(read('src/components/admin/CloudBackupCard.tsx')).toContain("const mb = (b: number, dil: Dil) => `${(b / 1048576).toLocaleString(dilEtiketi(dil), { maximumFractionDigits: 1 })} MB`;");
  });

  /** Yorumlar ve ayıklanan satırlar dışında Türkçe harfli satır */
  const turkceSatirlar = (kod: string, haric: RegExp[] = []) =>
    kod
      .replace(/\{\/\*[\s\S]*?\*\/\}/g, '')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .split('\n')
      .map((l) => l.replace(/(^|[^:'"`])\/\/.*$/, '$1'))
      .filter((l) => TURKCE_HARF.test(l) && !haric.some((r) => r.test(l)));

  it('kaynakta yorum dışında Türkçe metin kalmadı', () => {
    for (const f of ['src/pages/admin/SettingsAdmin.tsx', 'src/components/admin/PrinterCard.tsx', 'src/components/admin/CloudBackupCard.tsx']) expect(turkceSatirlar(read(f)), f).toEqual([]);
    // Sürüm kartı: yalnız terimin kimliği (balonu Türkçe sözlükten; başka dilde düz metin). KS34'ten beri liste de sözlükten
    expect(turkceSatirlar(read('src/components/admin/UpdateCard.tsx'), [/<Terim ad="(güncelleme kanalı|sürüm sabitleme)">/])).toEqual([]);
    // Deneme kartı, yarım geçiş kartı ve KS34'ten beri "Denemeyi bitir" penceresi: dosyanın tamamı
    expect(turkceSatirlar(read('src/components/admin/DenemeCard.tsx'))).toEqual([]);
  });
});
