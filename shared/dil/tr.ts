/**
 * Arayüzün Türkçe metinleri (kaynak dil). Anahtar "ekran.ad" biçiminde; değer ekrandaki metnin kendisi. `{ad}` yer
 * tutucudur (`t('numpad.hane', { sayi: 3 })`). İngilizcesi `en.ts`'te; orada olmayan anahtar Türkçe gösterilir.
 *
 * Yeni ekran metni burada yazılır (AGENTS.md kural 8). Türkçe metin değişirse ekran da değişir: kaynak metni sabitleyen
 * testler bu dosyayı okur.
 */
export const tr = {
  // Dil seçimi (giriş ekranı ve Araçlar çekmecesi)
  'dil.etiket': 'Dil',
  'dil.ipucu': 'Bu cihazda saklanır',

  // Giriş ekranı: sol bant
  'giris.selam.sabah': 'Günaydın',
  'giris.selam.gun': 'İyi günler',
  'giris.selam.aksam': 'İyi akşamlar',
  'giris.selam.gece': 'İyi geceler',
  'giris.urun': 'AsilPOS · kasa',
  'giris.ekip': 'Ekip',
  // Giriş ekranı: PIN kartı
  'giris.sunucuYok': 'Kasa sunucusuna ulaşılamıyor; AsilPOS bilgisayarının açık ve aynı ağda olduğunu kontrol edin',
  'giris.yenidenDene': 'Yeniden dene',
  'giris.hosgeldiniz': 'Hoş geldiniz',
  'giris.pinGirin': 'Devam etmek için PIN kodunuzu girin',
  'giris.giris': 'Giriş',
  'giris.demoBaslik': 'Deneme modu: örnek PIN’ler',
  'giris.demoNot': 'Deneme bitince patron Yönetim › Ayarlar ve yedek › “Denemeyi bitir, gerçek kullanıma başla” der; örnek PIN’ler kapanır',

  // Tuş takımı (PIN ve tutar)
  'numpad.geriSil': 'Geri sil',
  'numpad.temizle': 'Temizle',
  'numpad.hane': '{sayi} hane girildi',

  // Adisyon: gönderilmiş kalemin penceresi
  'adisyon.birDaha': 'Bir daha',
  'adisyon.birDaha.ipucu': 'Aynı seçeneklerle bir adet daha eklenir',
  'adisyon.birDaha.tukendi': 'Ürün tükendi',
  'adisyon.birDaha.secenekTukendi': '{ad} tükendi',
  // Adisyon: gönderilmemiş satırın altındaki kırmızı neden (src/lib/boot.ts `pendingProblem`): seçenek tükendi, zorunlu
  // seçim bekliyor (grup adı küçük harfle: "Orta tükendi, şeker seçin"), seçeneği kalktı ya da sınırı sonradan düştü
  'adisyon.sorun.tukendi': '{ad} tükendi',
  'adisyon.sorun.varsayilanTukendi': '{ad} tükendi, {grup} seçin',
  'adisyon.sorun.secin': '{grup} seçin',
  'adisyon.sorun.kalkti': 'Seçeneği kalktı, düzenleyin',
  'adisyon.sorun.enCokAdet': '{ad}: en çok {sinir}, düzenleyin',
  'adisyon.sorun.enCokSecim': '{grup}: en çok {sinir} seçim, düzenleyin',
  'adisyon.sorun.tekSecim': '{grup}: tek seçim, düzenleyin',

  // Ana menü (src/lib/nav.ts'teki adlarla aynı; tests/dil.test.ts denetler)
  'nav.masalar.ad': 'Masalar',
  'nav.masalar.baslik': 'Masalar',
  'nav.siparisler.ad': 'Siparişler',
  'nav.siparisler.baslik': 'Siparişler',
  'nav.mutfak.ad': 'Bar',
  'nav.mutfak.baslik': 'Bar ve mutfak ekranı',
  'nav.kasa.ad': 'Kasa',
  'nav.kasa.baslik': 'Kasa ve gün sonu',
  'nav.musteriler.ad': 'Müşteriler',
  'nav.musteriler.baslik': 'Müşteriler',
  'nav.rezervasyon.ad': 'Rezerv.',
  'nav.rezervasyon.baslik': 'Rezervasyonlar',
  'nav.raporlar.ad': 'Raporlar',
  'nav.raporlar.baslik': 'Raporlar',
  'nav.patron.ad': 'Patron',
  'nav.patron.baslik': 'Patron Paneli',
  'nav.yonetim.ad': 'Yönetim',
  'nav.yonetim.baslik': 'Yönetim paneli',
  'nav.satis.ad': 'Satış',
  'nav.satis.baslik': 'Tezgâh satışı',
  'nav.daha': 'Daha',
  'nav.ekranlar': 'Ekranlar',
  'nav.anaEkran': 'Ana ekran',

  // Marka rayının dibi
  'ray.yenile': 'Yenile',
  'ray.yenileIpucu': 'Ekranı yenile: sayfa yeniden yüklenir, gönderilmemiş kalemler kaybolmaz',
  'ray.araclar': 'Araçlar',
  'ray.araclarIpucu': 'Araçlar: tema, tam ekran, kilit',
  'ray.kilitle': 'Kilitle',
  'ray.cikis': 'Çıkış',

  // Rol adları (shared/permissions.ts ROLE_LABELS ile aynı)
  'rol.patron': 'Patron',
  'rol.mudur': 'Müdür',
  'rol.kasiyer': 'Kasiyer / Barista',
  'rol.garson': 'Garson',
  'rol.mutfak': 'Mutfak / Bar',
  'rol.kurye': 'Kurye',

  // Araçlar çekmecesi (kişinin menüsü)
  'cekmece.baslik': 'Araçlar',
  'cekmece.kapat': 'Kapat',
  'cekmece.menusu': '{ad} menüsü',
  'cekmece.yalnizGoruntuleme': 'Yalnız görüntüleme',
  'cekmece.cihazOturum': 'Bu cihaz ve oturum',
  'cekmece.kasaDene': 'Kasa ekranını dene',
  'cekmece.kasaDeneIpucu': 'Gerçek AsilPOS tarayıcıda çalışır; PIN yok, veriler yalnız bu tarayıcıda',
  'cekmece.kilitle': 'Ekranı kilitle',
  'cekmece.kilitleIpucu': 'Oturum kapanır; sıradaki kişi PIN’iyle girer',
  'cekmece.kilitleIpucuDemo': 'Oturum kapanır; başka bir rolle devam edilir',
  'cekmece.cikis': 'Çıkış yap',
  'cekmece.cikisIpucu': 'Bu tarayıcıdaki uzaktan oturum kapanır',
  'cekmece.yenile': 'Ekranı yenile',
  'cekmece.yenileIpucu': 'Sayfa yeniden yüklenir; gönderilmemiş kalemler kaybolmaz',
  'cekmece.tema': 'Tema',
  'cekmece.barTema': 'Bar teması',
  'cekmece.barTemaEtiket': 'Bar ekranı teması',
  'cekmece.cihazdaSaklanir': 'Bu cihazda saklanır',
  'cekmece.temaAcik': 'Açık',
  'cekmece.temaKoyu': 'Koyu',
  'cekmece.temaCihaz': 'Cihaz',
  'cekmece.tamEkran': 'Tam ekran',
  'cekmece.tamEkranIpucu': 'Tarayıcının sekme ve adres çubuğu gizlenir',
  'cekmece.tamEkrandanCik': 'Tam ekrandan çık',
  'cekmece.tamEkrandanCikIpucu': 'Tarayıcının sekme ve adres çubuğu geri gelir',
  'cekmece.anaEkranaEkle': 'Ana ekrana ekle',
  'cekmece.kur.prompt': 'AsilPOS bu cihazda adres çubuğu olmadan, kendi penceresinde açılır',
  'cekmece.kur.ios': 'Safari’de Paylaş düğmesi › Ana Ekrana Ekle',
  'cekmece.kur.android': 'Tarayıcı menüsü › Ana ekrana ekle; kısayol adres çubuğuyla açılır',
  'cekmece.yardim': 'Yardım',
  'cekmece.sss': 'Sık sorulan sorular',
  'cekmece.sssIpucu': 'Gün sonu, iade, yazıcı, PIN… yanıtlar ekrandaki adlarla',
  'cekmece.gunAcik': 'Z {no} açık',
  'cekmece.gunKapali': 'Gün kapalı',
  // Araçlar › Sesli uyarılar
  'ses.grup': 'Sesli uyarılar',
  'ses.uyariSesi': 'Uyarı sesi',
  'ses.uyariSesiIpucuSite': 'Sitenin ve uygulamanın siparişleri ve karaokesi; kapalıyken şerit ve bildirim kalır. Bu cihazda saklanır',
  'ses.uyariSesiIpucu': 'Kapanış hatırlatması; kapalıyken yalnız ekranda görünür. Bu cihazda saklanır',
  'ses.duzey': 'Ses düzeyi',
  'ses.duzeyIpucu': 'Masa siparişi her düzeyde biraz daha yüksek',
  'ses.kisik': 'Kısık',
  'ses.orta': 'Orta',
  'ses.yuksek': 'Yüksek',
  'ses.online': 'Online siparişler',
  'ses.onlineIpucu': "Gelince Gördüm diyene dek 3 sn'de bir zil; siteden kalkınca tek ses",
  'ses.karaoke': 'Karaoke rezervasyonları',
  'ses.karaokeIpucu': 'Sitede yeni, iptal edilen ya da saati değişen rezervasyon',
  'ses.dene': 'Sesi dene',
  'ses.deneIpucu': 'Zil bir kez çalar; tarayıcı sesi kapattıysa açar',
  'ses.tarayiciAcmadi': 'Tarayıcı sesi açmadı; ekrana bir kez dokunup yeniden deneyin',

  // Kabuğun durumu ve arama (üst şerit, ray, durum hapı)
  'kabuk.canli': 'Canlı bağlantı',
  'kabuk.baglaniyor': 'Bağlanıyor…',
  'kabuk.koptuDeneniyor': 'Bağlantı koptu; yeniden deneniyor',
  'kabuk.koptu': 'Bağlantı koptu',
  'kabuk.koptuKisa': 'Koptu',
  'kabuk.kapaliKisa': 'Kapalı',
  'kabuk.gunKapaliKucuk': 'gün kapalı',
  'kabuk.gunKapaliKasada': 'Gün kapalı; kasada açılır',
  'kabuk.kasaGunSonuKucuk': 'kasa ve gün sonu',
  'kabuk.ara': 'Ara ya da git',
  'kabuk.araKisa': 'Ara',
  'kabuk.anaEkranaEklendi': 'AsilPOS ana ekrana eklendi',
  'kabuk.tamEkranIzinYok': 'Tarayıcı tam ekrana izin vermedi',

  // Sunucu ve bağlantı hataları: anahtar `hata.<code>.<durum>` ya da `hata.<code>` (sunucunun HttpError kodu; aynı kod
  // başka işte başka anlamla geliyorsa durumla birlikte). Türkçede sunucunun kendi iletisi gösterilir; bu değerler yalnız
  // İngilizcenin karşılığını tutar ve sözlük denetimi için burada. `{sure}` PIN kilidinin `beklemeSn`'inden (src/lib/api.ts)
  'hata.pin_invalid.401': 'PIN hatalı',
  'hata.rate_limited.429': 'Çok fazla deneme. {sure} sonra yeniden deneyin',
  'hata.sure.saniye': '{sayi} saniye',
  'hata.sure.dakika': '{sayi} dakika',
  'hata.network': 'Sunucuya ulaşılamadı. Kafe ağı bağlantısını kontrol edin',
  'hata.internal': 'Beklenmeyen bir hata oluştu',
  'hata.beklenmeyen': 'Beklenmeyen bir sorun oldu. Yeniden deneyin',
  // Sunucu metin göndermediyse durum koduna göre ileti (src/lib/api.ts statusMessage; Türkçede de buradan)
  'hata.http.401': 'Oturum kapandı. Yeniden giriş yapın',
  'hata.http.403': 'Bu işlem için yetkiniz yok',
  'hata.http.404': 'Kayıt bulunamadı; ekranı yenileyin',
  'hata.http.409': 'Kayıt başka bir ekranda değişti; ekranı yenileyip yeniden deneyin',
  'hata.http.429': 'Çok sık denendi. Biraz bekleyip yeniden deneyin',
  'hata.http.500': "Kasa sunucusunda bir sorun oldu. Biraz sonra yeniden deneyin; sürerse AsilPOS'u yeniden başlatın",
  'hata.http': 'İşlem tamamlanamadı (hata {durum}). Yeniden deneyin',
} as const satisfies Record<string, string>;

export type DilAnahtari = keyof typeof tr;
