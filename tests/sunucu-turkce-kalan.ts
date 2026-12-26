/**
 * Sunucudaki İngilizcesi olmayan Türkçe metinler ve nedenleri (tests/sunucu-turkce.test.ts): hiçbiri İngilizce ekrana olduğu
 * gibi çıkmaz. Ekrana çıkan yeni metin buraya değil sözlüğe girer (docs/10-DIL.md §4); çevrilen metin listeden çıkar
 */
export const KALAN: Record<string, readonly string[]> = {
  // Sesli asistanın araçları: metni asistan okur, ekran çizmez; dili ajanın kendi ayarı (docs/KALANLAR.md)
  'api/_asistan-araclar.ts': [
    '[kırpıldı]',
    'YYYY-AA-GG biçiminde gerçek bir tarih',
    'Şubenin adı (ör. "Merkez"); tek şube varsa verilmez',
    'Dönem: bugun, dun, bu_hafta, gecen_hafta, bu_ay, gecen_ay, son_7_gun, son_30_gun (varsayılan bugun)',
    'Açık dönemin ilk günü (YYYY-AA-GG); verilirse dönem adının yerine geçer',
    'Açık dönemin son günü (YYYY-AA-GG)',
    'Şube',
    'Birden çok şube eşleşti; hangisini kastettiğinizi sorun.',
    'Bu adla bir şube bulunamadı.',
    'Kasadan henüz veri gelmedi; kasa bilgisayarı açık mı?',
    'Birden çok şube var; hangi şubeyi sorduğunu öğren.',
    'Rapor şu an okunamadı; biraz sonra yeniden deneyin.',
    'Uzakta yalnız ${r.availableFrom} ve sonrası saklanıyor',
    'Bugünkü ciro (KDV dahil net satış), fiş sayısı, ortalama sepet ve geçen haftanın aynı saatine göre değişim. Tek şubede şube verilmez.',
    'Dönemin fiş (adisyon) sayısı, ortalama sepet, misafir sayısı, masada kişi başı harcama ve satılan ürün adedi.',
    'Dönemin ödeme türlerine göre dağılımı (nakit, kart, yemek kartı...): tutar, adet ve pay.',
    'Şu an açık (ödenmemiş) adisyonların sayısı ve tutarı, şube şube. Şube verilirse yalnız o şube.',
    'Bu şubeden güncel özet gelmedi',
    'Dönemin indirim, ikram, iptal, ödenmez, zayi ve iade toplamları.',
    'Dönemde en çok satan ürünler: adet, ciro ve ciro payı. Maliyet ve kâr yoktur.',
    'Kaç ürün (1-20, varsayılan 10)',
    'Sıralama: ciro (varsayılan) ya da adet',
    'Dönemin saatlik yoğunluğu: en yoğun ve en sakin saat, gün dilimleri (sabah, öğle, akşam, gece) ve en yoğun beş saat.',
    'Şubelerin bugünkü cirosu, adisyon sayısı, ortalama sepeti ve açık hesabı yan yana; toplamla birlikte.',
    'Başka para birimiyle çalışıyor; tutarı toplama girmez',
    'Dönemin cirosu ve fiş sayısı ile önceki eşdeğer döneme göre değişim (bugün: geçen haftanın aynı günü aynı saate kadar).',
    'Dönemde online platformlardan (Yemeksepeti, Getir, Trendyol Go, Migros) gelen siparişler: adet, ciro, ortalama sepet, toplam satıştaki pay ve kaçan siparişler.',
    'Kök adres https:// ile başlamalı',
    '${a.name} aracının girdisi',
  ],
  // Kurulum hatası: işlevin günlüğü
  'api/_asistan-belirtec.ts': [
    'AGENT_SESSION_SECRET tanımsız ya da kısa',
    'Belirteç yükü geçersiz',
  ],
  // Sesli asistana giden yanıt; ekranın gördüğü hatalar koduyla çevrilir (`hata.`)
  'api/_asistan.ts': [
    'bu işlem için yetkin yok',
    'işletmeniz',
    'Örnek görünümde asistan yok',
    'Asistan yalnız üye girişiyle açılır',
    'Asistan kapalı: Uzaktan yönetim › Erişim’den panelin sahibi açar',
    'Bugünkü görüşme sınırınız doldu (${n}). Yarın yeniden deneyebilirsiniz',
    'İstek okunamadı',
    'imzalı adres biçimsiz',
    'Kasa asistanı kurulmadı (AsilPOS Uzaktan’da ElevenLabs anahtarı ya da asistanın ajanı yok)',
    'Bugünkü asistan görüşmesi sınırı doldu (${n}). Yarın yeniden açılır',
    'Kullanıcıya hangisini kastettiğini sor, tahmin etme.',
    'Yanıt çok uzun; daha dar bir dönem ya da daha az satır isteyin.',
    'Rapor zamanında yanıt vermedi; daha dar bir dönem deneyin.',
    'Rapor şu an okunamadı; biraz sonra yeniden deneyin.',
  ],
  // BILDIRIM
  'api/_bildirim.ts': [
    'Bu cihazda bildirimler durdu; sürmesi için AsilPOS Uzaktan’ı bir kez açın',
    'Bildirimler bu telefonda açık',
  ],
  // Koduyla çevrilir: `hata.rate_limited`, `hata.totp_unreadable`, `hata.sifirlama_acik`
  'api/_iki-adim.ts': [
    'Çok fazla deneme; 15 dakika sonra yeniden deneyin',
    'İki adımlı girişin sırrı okunamadı: AsilPOS Uzaktan’ın ortak anahtarı değişmiş olabilir (önceki değer ASILPOS_CLOUD_SECRET_ONCEKI’de tanımlıysa yeniden deneyin). Sahip Uzaktan yönetim › Erişim’den sıfırlar; sahip kendisi için Vercel’de ASILPOS_UYE_IKI_ADIM_SIFIRLA’ya e-postasını yazar',
    'Vercel’de ASILPOS_UYE_IKI_ADIM_SIFIRLA bu e-postayı gösteriyor: değer silinmeden iki adımlı giriş açılmaz (açılsaydı bir sonraki girişte yeniden silinirdi)',
  ],
  // Fiyat uçlarının ret metni kodu ve `kural`ıyla çevrilir; şube adı ve para birimi notu src/lib/uzaktan-metni.ts'te; gerisi demo verisi
  'api/_kontrol.ts': [
    'Tümü seçiliyken kasaya işlem gönderilmez: işlemin hangi şubenin kasasına gideceğini seçin',
    'Şube ${id.slice(0, 4)}',
    'başka para biriminde, karşılaştırılmaz',
    ': yalnız M yazıldı, L yazılamadı',
    'Art arda çok ürünün fiyatını (10 dakikada ${FIYAT_SERI_EN_COK} üründen fazla) yalnız sahip değiştirir; biraz sonra yeniden deneyin ya da sahibe sorun',
    'Fiyat bu arada değişti; güncel fiyata bakıp yeniden deneyin',
    'Fiyat yazılamadı; biraz sonra yeniden deneyin',
    'Asil yönetim panelinden fiyatlar okunamadı',
    'Asil yönetim panelinin yanıtı okunamadı',
    'Fiyat Asil yönetim paneline yazılamadı; biraz sonra yeniden deneyin',
    'Elif Yılmaz',
    'Can Öztürk',
    'Ayşe Şahin',
    'Ev yapımı limonata',
  ],
  // Güncelleme adımları src/lib/uzaktan-metni.ts'te çevrilir (tests/uzaktan-metni.test.ts); demo adı ve geçmişin kaynağı
  'api/_merkez.ts': [
    'Seçilen sürüm ${surumAdi(s)} kurulacak (son sürüm değil)',
    'Gün sonunda kurulacak',
    'Şimdi kuruluyor',
    'Kasada seçim bekliyor',
    'Kuruldu${at}${i.surum ? ` · sürüm ${i.surum}` : \'\'}',
    'Kurulamadı: ${g.mesaj || updateLabel(g.durum)}',
    'Kasa aldı · indiriliyor',
    'Kasa aldı · şimdi kurulacak',
    'Kasa aldı · gün sonunda kurulacak',
    'Kasa aldı · ${updateStatusLabel(g).toLocaleLowerCase(\'tr-TR\')}',
    'Gönderildi ${fmtTime(i.gonderildi)}',
    'Örnek dükkân',
    'Gün kapalıyken kurulur; olmazsa Merkez’de “Şimdi güncelle”',
    'Merkez’de güncelleme gönderilmedi',
    '${gerideGun(g, now)} gündür eski sürümde (${i.surum ?? \'bilinmiyor\'}; son sürüm ${g.sonSurum}). ${ne}',
    'Kasa eski sürümde',
    'Yeni sürüm kurulamadı; eski sürüm çalışıyor',
    'Güncelleme sorun çıkardı; ayrıntı Merkez’de',
    'Güncelleme sorunu',
    'Önceki kasa programı',
  ],
  // `bad_value`: ekran nedeni alanın kendi kuralından yazar (`paketDegerHatasi`)
  'api/_paket-anahtar.ts': [
    '${field.label}: çok uzun',
    '${field.label}: boş',
  ],
  // Kodu ve `kural`ıyla çevrilir (`hata.<kod>.fiyat`)
  'api/_panel-fiyat.ts': [
    'Asil yönetim paneliyle bağlantı kurulmamış (${PANEL_ANAHTARI_ENV} tanımlı değil)',
    '${PANEL_ANAHTARI_ENV} bir kasa anahtarıyla aynı olamaz',
    'Asil yönetim panelinin adresi geçersiz (${PANEL_ADRES_ENV}: yalnız https)',
    'Asil yönetim paneli zamanında yanıt vermedi; biraz sonra yeniden deneyin',
    'Asil yönetim panelinin adresi yönlendiriyor; adresi denetleyin',
  ],
  // Kıyas ve gün dilimi adları src/lib/reportLabels.ts'te çevrilir (kasadaki Raporlar ile aynı)
  'api/uzaktan.ts': [
    'önceki ayın aynı günleri',
    'geçen haftanın aynı günleri',
    '${back / 7} hafta önceki aynı günler',
    ', aynı saate kadar',
    'kıyas dönemi uzakta saklanmıyor',
    'Öğle',
    'Akşam',
  ],
  // Bilinmeyen adres: ekran bu adresleri çağırmaz
  'server/app.ts': [
    'Bulunamadı',
  ],
  // Hata kaydının kaynağı (HataKaydiAdmin kendi adıyla çizer)
  'server/index.ts': [
    'sahipsiz söz reddi',
    'yakalanmamış hata',
  ],
  // Bekleme süresi `rate_limited` koduyla; "parolalı giriş" kişi adının içinde (`kisiYazisi`)
  'server/lib/auth.ts': [
    'Çok fazla PIN değişikliği denendi',
    'Çok fazla hatalı PIN',
    'parolalı giriş',
  ],
  // Ayar dosyasının açıklama satırı
  'server/lib/ayar-dosyasi.ts': [
    '# Yönetim › Bağlantı bilgileri',
  ],
  // Günlüğe yazılır; ekran `printer_unreachable` kodunu görür
  'server/lib/escpos.ts': [
    'Görüntü genişliği 8’in katı olmalı',
    'Görüntü boyu tutmuyor',
    'Yazıcıya bağlanılamadı (zaman aşımı)',
    'Yazıcı veriyi almadı (zaman aşımı)',
  ],
  // Köprünün iç hatası; ekran `hata.etiket_*` iletilerini görür
  'server/lib/etiket-kopru.ts': [
    'Köprü kapandı${kod != null ? ` (kod ${kod})` : \'\'}${neden ? `: ${neden}` : \'\'}',
    'Etiket yazıcısı köprüsü çalışmıyor',
    'Etiket yazıcısı takılı değil',
    'Etiket yazıcısında süren yazım var',
    'Etiket yazıcısına yazılamadı',
    'Etiket yazıcısı köprüsü kapandı',
    'Etiket yazıcısı çıkarıldı',
    'Yazım bırakıldı',
  ],
  // `{ne} bulunamadı` iletisinin adı ve alan yolu (`hata.` anahtarıyla)
  'server/lib/http.ts': [
    'Kayıt',
    'gövde',
  ],
  // Günlük
  'server/lib/kafe-anahtari.ts': [
    '[uzaktan] şube anahtarı reddedildi (Vercel\'de ${subeAnahtarAdi(k.sube)} yok ya da farklı)',
  ],
  // Denetim cümlesinin eki (`uyari.parca.kasaPc.`), canlı olayın iletisi, günlük
  'server/lib/kasa-bilgisayari.ts': [
    '${acilan.length ? `; açılan: ${ad(acilan)}` : \'\'}${kapatilan.length ? `; kapatılan: ${ad(kapatilan)}` : \'\'}',
    'Kasa bilgisayarı modu değişti',
    '[kasa bilgisayarı] yeni kurulum işareti yok sayıldı: ayar zaten var',
    '[kasa bilgisayarı] yeni kurulum işareti yok sayıldı: kasanın geçmişi var',
    '[kasa bilgisayarı] yeni kurulum: mod açık başladı',
  ],
  // Kurulumun hazır nedenleri ve yazıları: ekran `hazirAd.` ile çizer, düzenlenen metin veri
  'server/lib/settings.ts': [
    'Bizi tercih ettiğiniz için teşekkürler\\nlaffogato.net',
    'Yanlış giriş',
    'Müşteri vazgeçti',
    'Ürün bitti',
    'Geç kaldı',
    'Hatalı hazırlandı',
    'Müdavim',
    'Doğum günü',
    'Gecikme özrü',
    'Tadım',
    'Personel yemeği',
    'Patron hesabı',
    'Müşteri şikâyeti',
    'Döküldü',
    'Yanlış hazırlandı',
    'Müşteri iade etti',
    'Öğrenci',
    'Çalışan',
    'Büyük',
    'Hoş geldiniz',
    'Teşekkürler, afiyet olsun',
    'Uygulamayı indirin, damga kazanın',
    'Müşteri ekranının alt yazısı boşaltıldı',
    'Tuzla, İstanbul',
  ],
  // Denetim cümlesinin parçaları (`uyari.parca.`), `{ne} bulunamadı` adları, canlı olayın iletisi (ekran çizmez)
  'server/routes/admin.ts': [
    'çıkarılan ${nameList(removed)}',
    'Ürün',
    'liste fiyatı ${money(p.listPrice)} → ${money(nextList)}',
    'panel satış adı korundu: ${keptPosName}',
    'sipariş fişinin yeri ${stationName(p.stationId)} → ${stationName(nextStation)}',
    'liste fiyatını değiştirdi',
    'fiyatını değiştirdi',
    'KDV oranını değiştirdi',
    'vergi kodunu değiştirdi',
    'ürününü düzenledi',
    'grup açıldı',
    'grup kapatıldı',
    'kaldırılan ${removed.map((i) => i.name).join(\', \')}',
    'varsayılan ${defaultChange.from ? priced(defaultChange.from) : \'yok\'} → ${defaultChange.to ? priced(defaultChange.to) : \'yok\'}',
    'Seçenek grubu',
    'Bölüm',
    'İstasyon',
    'rolü',
    'kaldırılan: ${removed.map((p) => PERMISSIONS[p]).join(\', \')}',
    'kişiyi',
    'PIN değişti',
    'ekran dili: ${input.dil ? DIL_ADI[input.dil] : \'varsayılan\'}',
    'Ödeme türü',
    'açık',
    'kapalı',
    'boş',
    'Güncelleme denetleniyor',
    'Güncelleme kuruluyor',
    'Güncelleme gün sonunda kurulacak',
    'Fiş yazıcısı değişti',
    '${k} kaldırıldı',
    '${k} değişti',
    'Bağlantı bilgileri değişti; AsilPOS yeniden başlıyor',
  ],
  // Kodla çevrilir (`hata.asistan_*`)
  'server/routes/asistan.ts': [
    'Asistan kapalı: Yönetim › Ayarlar › Kasa ve gün’den açılır',
    'Asistan için AsilPOS Uzaktan bağlantısı gerekir (Yönetim › Bağlantı bilgileri)',
    'işletmeniz',
  ],
  // `{ne} bulunamadı` adı
  'server/routes/stok.ts': [
    'Ürün',
  ],
  // Denetim cümlesinin parçaları (`uyari.parca.bildirim.`); telefon bildirimi ayrı işin konusu
  'server/routes/sync.ts': [
    'açık',
    'kapalı',
    'iptal eşiği ${tl(a.voidMin)} → ${tl(b.voidMin)}',
    'ikram eşiği ${tl(a.compMin)} → ${tl(b.compMin)}',
    'kasa farkı eşiği ${tl(a.cashDiffMin)} → ${tl(b.cashDiffMin)}',
    'kapanış saati ${onOff(a.kapanis)} → ${onOff(b.kapanis)}',
    'değişiklik yok',
    'Kasadan gönderildi; bu bildirimi görüyorsanız telefon hazır',
  ],
  // Ekran nedenin kodundan yazar (`acikSatis.elle.*`)
  'server/services/acik-adisyon.ts': [
    'Sitede ödendi (online); kasada tahsil edilmez, iptal edilmez',
    '${name} siparişi, ödemesi platformda (online); iptali platformdan gelir',
    '${name} siparişi; teslim edip ödemesini alın ya da platformdaki iptali bekleyin',
    'Sepeti yazarkasada bekliyor; cihazda ödeyin ya da sepeti iptal edin',
    'Yazarkasadan mali fişi kesildi; kalanını kasadan alın ya da fişi cihazdan iptal edin',
    'Oda sayacı çalışıyor; önce sayacı durdurun',
    'açtı',
    'ürün ekledi',
    '${names.get(last.by) ?? \'Başka biri\'} az önce ${last.what}; başka bir cihazda açık olabilir',
  ],
  // `{ne} bulunamadı` adı
  'server/services/bekleyen-satis.ts': [
    'Satış',
  ],
  // `{ne} bulunamadı` adı
  'server/services/customers.ts': [
    'Müşteri',
  ],
  // Hata kodla çevrilir; hareket ve neden `hazirAd.` ile; denetim cümlesinin parçaları
  'server/services/days.ts': [
    'Açılış beklenenden ${signedDiffText(diff)} (beklenen ${tl(expectation.amount)}, ${fmtDateShort(expectation.fromDate)} devri); nedenini yazın',
    'Kasa ${signedDiffText(diff)}; nedenini yazın',
    'Açılış beklenenden ${signedDiffText(diff)} (beklenen ${tl(expected)}); nedenini yazın',
    'Açılış ${tl(day.openingEntered)} yazılmıştı, ${tl(day.openingCash)} olarak düzeltildi',
    'şirket kartıyla harcama',
    'kasaya para girişi',
    'Müşteri',
    'Açık hesap tahsilatı',
    'Boş adisyon (gün sonu)',
    'Gün',
    '${actor.user.name} vardiyayı devretti, kasayı ${to.name} devraldı${confirmed ? \' (PIN ile onayladı)\' : \'\'}',
    '${actor.user.name} vardiya sayımı yaptı',
    'Kasa sayımı değiştirildi: ${tl(day.countedCash!)} → ${tl(counted)}',
  ],
  // Denetim cümlesinin parçası; belge adı ekranda sözlükten
  'server/services/degisim.ts': [
    '${tl(plan.fark)} alındı',
    'Değişim',
  ],
  // Kurulumdaki geçişin denetim kaydı (eski kasalarda bir kez)
  'server/services/deneme.ts': [
    '${purged.days} gün silindi (${dateTr(purged.from)}–${dateTr(purged.to)}${purged.realDays ? `; ${purged.realDays} tanesi gerçek görünen ama deneme olan gün` : \'\'}): ${purged.orders} adisyon, ${purged.payments} ödeme, ${purged.cashMovements} kasa hareketi${iadeSayisi(purged)}',
    'silinecek deneme günü yoktu, hiçbir kayıt silinmedi',
  ],
  // Denetim cümlesinin parçaları (`uyari.parca.etiket*`)
  'server/services/etiket-yazici.ts': [
    'Etiket yazıcısı köprüsü çalışmıyor',
    'çözünürlüğü ${dpi} dpi',
    'açık',
    'sağa kaydırma',
    'aşağı kaydırma',
  ],
  // `{ne} bulunamadı` adı
  'server/services/iade.ts': [
    'Ürün',
    'Fiş',
    'İade belgesi',
  ],
  // Kurulum adımları: ekran anahtarından yazar (src/lib/kurulum-adimlari.ts)
  'server/services/kurulum.ts': [
    'Menü siteden geldi',
    '${fromSite} ürün siteden',
    'Site bağlanınca menü ve fiyatlar kendiliğinden gelir',
    'Menü',
    '${menu} ürün',
    'Ürünler Asil yönetim panelinden gelir ya da Yönetim › Ürünler’de eklenir',
    'Masa planı',
    'Bölümleri ve masaları ekleyin',
    '${withSample} hesap hâlâ örnek PIN’le',
    '${users.length} kişi',
    'Fiş yazdırma',
    'Hesap yazdırıldı',
    'Deneme fişi yazdırıldı',
    'Bir adisyonda Hesap yazdır ile ya da Ayarlar ve yedek › Fiş yazıcısı’ndan deneyin',
    'Kullanılmıyor',
    'Pavo eşleşti',
    'Yazarkasa POS › Pavo › Eşleştir',
    'Deneme satışı',
    'Satış yapıldı',
    'Küçük bir satış yapıp ödemesini alın',
    'Gerçek kullanıma başla',
    'Başladı',
    'Ayarlar ve yedek › Geçişi tamamla',
  ],
  // `{ne} bulunamadı` adı; kafenin şeker seçeneği
  'server/services/menu.ts': [
    'Ürün',
    'Seçenek',
    '${o.qty} şeker',
  ],
  // Denetim cümlesinin parçaları, müşteri hareketinin notu (`hareketNotu`), kafenin bar ve yazarkasa satırları
  'server/services/orders.ts': [
    'Müşteri',
    '${p.compPersonName} adına (${p.compPersonKind === \'user\' ? \'personel\' : \'müşteri\'})',
    'ikramını',
    '${COMP_LABEL[was].toLocaleLowerCase(\'tr-TR\')} kaydını',
    'zayi yazdı',
    'ödenmez yazdı',
    'tamamını ikram etti',
    '${label.toLocaleLowerCase(\'tr-TR\')} kapattı${person ? `: ${personNote(person)}` : \'\'}',
    'İndirimli adisyona gelen kalemler de indirimli olur; yetkili onayı gerektirir',
    '#${source.no} adisyonu #${target.no} ile birleştirdi',
    '#${source.no} adisyondan taşınan kalem barda',
    '#${source.no} adisyondan #${dst.no} adisyona kalem taşıdı',
    ' (${paid} pay ödendi)',
    'Ödeme',
    'Ödeme iptali: ${reason}',
    'İade: ',
    'bar hazırı geri aldı',
    'aşama bardan izlenir',
    '${place} · ${ready} ürün hazır',
    'Ödeme türü',
    'Yazarkasa fiş iptali: ${reason}',
  ],
  // Raporun dönem ve gün dilimi adları: ekran anahtarından yazar (`rapor.`)
  'server/services/reports.ts': [
    'önceki ayın aynı günleri',
    'geçen haftanın aynı günleri',
    '${back / 7} hafta önceki aynı günler',
    ', aynı saate kadar',
    'Öğle',
    'Akşam',
    'Atanmamış',
  ],
  // İç denetim hatası
  'server/services/stok-belge-hesap.ts': [
    'boş sayım grubu',
  ],
  // Denetim cümlesinin parçaları; kişisi olmayan kaydın adı `kisiYazisi` ile
  'server/services/stok-belgesi.ts': [
    'sayım',
    'Mağaza',
    '${b.onaylayan ?? PANEL_ADI} onayladı, ${TUR_ADI[b.tur]} #${b.id} (sürüm ${b.surum}) stoğa işlendi${egitim ? \' (deneme kipi)\' : \'\'}',
    'Okutmanın kimliği geçersiz ya da kullanılmış',
  ],
  // İç tutarlılık hatası: işlem geri alınır, ekran genel hatayı görür
  'server/services/stok-sayim-duzelt.ts': [
    'Sayım ayrıntısı olmadan geri konamaz: ${belge.panelDocId}',
    'Sayım satırı eksik: belge ${k.belge}',
    'Sayım satırı sayılan adedi vermiyor: belge ${k.belge}',
    'Bakiye hareketlerin toplamını tutmuyor',
  ],
  // İç tutarlılık hatası: işlem geri alınır, ekran genel hatayı görür
  'server/services/stok-yeniden-kur.ts': [
    'Satış hareketi silinmedi: ${m.id}',
    'Korunan stok hareketi değişti: ${m.id}',
    'Stok hareketlerinin sayısı tutmuyor',
    'Uygulanmış stok belgeleri değişti',
    'Satış hareketlerinin hepsi silinemedi',
  ],
  // Kurulumda açılan hesabın adı: veri
  'server/sync/acilis-kasa.ts': [
    'Müdür',
  ],
  // Telefon bildirimi: alanın dili ayrı işin konusu (docs/KALANLAR.md). Telefona gidemeyenin denetim satırı ise çevrilir
  // (`uyari.parca.bildirimMetni.`; gerçek metinlerle tests/uyari-dili.test.ts)
  'server/sync/bildirim.ts': [
    'internet uzun süre yoktu',
    'Büyük iptal: ${tl(amount)}',
    'Büyük ikram: ${tl(amount)}',
    'Gün sonu${zNo ? ` (Z ${zNo})` : \'\'}: beklenen ${tl(summary.expectedCash)}, sayılan ${tl(summary.countedCash ?? 0)}',
    'Pavo gün sonu alınamadı',
    'Pavo gün sonu belirsiz',
    '${rec.message ?? \'Cihaz yanıt vermedi\'}. Yönetim › Yazarkasa POS\'tan yeniden deneyin',
    'Kapanışa ${phase.minutesLeft} dk kaldı',
    'Kapanış ${closingTime} · gün sonu henüz alınmadı (Z ${zNo})',
    'Kapanış saati geçti',
    'Kapanış ${closingTime} · gün hâlâ açık (Z ${zNo})',
    'İnternet ${minutes} dakika yoktu',
    '${fmtTime(downSince)} ile ${fmtTime(Date.now())} arası; satış sürdü, bekleyenler gönderiliyor',
  ],
  // `{ne} bulunamadı` adı
  'server/sync/cloud-reports.ts': [
    'Müşteri',
  ],
  // Para biriminin adına göre iki hâli de sözlükte (`sunucu.gunParasi.`); kaynaktan okunan örnek birimsiz
  'server/sync/gun-parasi.ts': [
    '${alan} tutarı (${kesirli} ${paraBirimi}) ${kesir === 1 ? \'en çok bir ondalıklı\' : `tam ${ad}`} değil; tutarlar yuvarlanmadan gönderilmez, gün sonu gövdesi kurulmadı',
  ],
  // Uzaktan işlemin parça parça kurulan sonucu: gerçek değerlerle tests/uzaktan-ingilizce.test.ts; "Uzaktan gün sonu" gün sonunun notu
  'server/sync/kontrol.ts': [
    'Uzaktan gün sonu${(veri as GunSonu).not ? `: ${(veri as GunSonu).not}` : \'\'}',
    'Geçildi: menü artık ${PANEL_ADI}nden geliyor (${g.urun} ürün eşlendi${g.yeni ? `, ${g.yeni} yeni ürün açıldı` : \'\'}); önce yedek alındı',
    '; ${PANEL_ADI} raporu henüz almıyor, kasada duruyor',
    '; rapor ${PANEL_ADI}ne gönderilemedi',
    'Rapor çıktı: ${r.engelleyen ? `${r.engelleyen} engel var, menü tamamen panelden alınamaz` : \'engel yok, menü tamamen panelden alınabilir\'}${panele}',
    'Uzaktan gün sonu${not ? `: ${not}` : \'\'}',
    '${r.json.closed.length} açık adisyon iptal edildi (${r.json.closed.map(ad).join(\', \')})',
    '${r.json.skipped.length} adisyon kapatılamadı: ${r.json.skipped.map((o) => `${ad(o)} (${tutarsiz(o.reason)})`).join(\'; \')}',
  ],
  // Panelin sözleşmesi ve telefon bildirimi; bağlantı hatası `sunucu.panel.` ile gerçek değeriyle tanınır
  'server/sync/lafmaliyet.ts': [
    'ALTERNATIF SÜT',
    'SERVİS ÜCRETİ',
    'Ürün',
    'Gün',
    'Kasa › Geçmiş günler › Z › Gönder',
    'HTTP 401${detail}: imza kabul edilmedi. AsilPOS\'taki LAFMALIYET_SYNC_SECRET paneldeki ${PANEL_ANAHTAR_METNI} ile aynı mı, kasa bilgisayarının saati doğru mu (±5 dk)',
    'HTTP 503${detail}: Asil yönetim panelinde ${PANEL_ANAHTAR_METNI} tanımlı değil, bağlantı panelde kapalı',
    'Asil yönetim paneli gün sonunu reddetti${typeof zNo === \'number\' ? ` (Z ${zNo})` : \'\'}',
    '${day}kasa "${clip(String(j.sube), 24)}" şubesinde, panel "${clip(String(j.expected), 24)}" bekliyor. Şube kimliğini ya da paneldeki anahtarı düzeltin (günde bir denenir) ya da ${RESEND} ile yeniden gönderin',
    'başka bir Z',
    '${day}Panelde bu güne ${known} kayıtlı (HTTP 409). Panelde günün kaydı silinince ${RESEND} ile yeniden gönderin',
    '${day}gövde kabul edilmedi (HTTP ${status}${code ? `, ${clip(code, 48)}` : \'\'}). AsilPOS\'u ve paneli güncelleyip ${RESEND} ile yeniden gönderin',
    'Gün sonu Asil yönetim paneline gitmedi${day ? ` (Z ${day.zNo})` : \'\'}',
    '${day ? `${fmtDateShort(day.date)}: ` : \'\'}gün kapandı ama gövde kurulamadı (${clip(reason, 60)}). ${RESEND} ile yeniden deneyin, sürerse destekle görüşün',
    'gövde',
  ],
  // Ekran cümle cümle çevirir (src/lib/menuYenile.ts)
  'server/sync/menu-yenile.ts': [
    ' Site menüsü alınamadı.',
    ' ${PANEL_ADI}nden menü alınamadı.',
    '${degisiklik ? `Menü yenilendi: ${degisiklik} değişiklik.` : \'Menü yenilendi; değişiklik yok.\'}${eksik}${uyari}',
  ],
  // Canlı olayın iletisi: ekran çizmez
  'server/sync/merkez.ts': [
    'Güncelleme denetleniyor',
    'Şube bilgisi değişti',
  ],
  // Uyarının parçaları gerçek değerle tanınır (`sunucu.panelMagaza.`; tests/panel-magaza-alanlari.test.ts)
  'server/sync/panel-magaza.ts': [
    '${ad} geçersiz (${kisa(v)})',
    '${ad} en çok ${URUN_KODU_EN_COK} harf olabilir',
    'satış birimi',
    'liste fiyatı ${tutar(once.listPrice)} → ${tutar(yeni.listPrice)}',
    '${c.ad}: ${c.alan} ${c.deger}, “${c.sahip}” ürününde${c.yer ? YER[c.yer] : \'\'}',
  ],
  // Eşitlemenin iç değişiklik listesi ve denetim cümlesinin parçaları (`uyari.parca.menu.`)
  'server/sync/panel-menu.ts': [
    '${b.ayrinti} (listeden düştü, kod başka üründe)',
    'Siteden gelen ürün ${PANEL_ADI}ne bağlandı',
    'laffogato.net’e bağlandı: ürün artık siteden geliyor',
    'Şubenin menüsünden kaldırıldı',
    'Yeniden şubenin menüsünde',
    '${PANEL_ADI}nin listesinde artık yok',
    'Menünün kaynağı değişti: ${menuKaynagiMetni(kip, siteLinked())} (${PANEL_ADI}nden geri dönüş, ${o.kim ?? PANEL_ADI}). ${geriDonusMetni(r)}${yedek ? ` (önce yedek alındı: ${yedek})` : \'\'}',
    '${say(\'magaza\')} mağaza bilgisi',
    '${r.baglananlar.length} ürün panele bağlandı',
    '${r.removed} menüden kaldırıldı',
    '${r.restored} yeniden menüde',
  ],
  // Kurulumun günlüğü ve denetim cümlesinin parçaları (`uyari.parca.kurulum.`)
  'server/sync/sitesiz-kurulum.ts': [
    'tohum kaydı yok',
    '; işletme adı ${input.isletme}',
    'mağaza',
    '${pr} üründeki porsiyon sayacı satışta sayılmaz',
    'Şube profili kurulumdan farklı',
  ],
  // Eşitlemenin iç durumu ve belge türünün adı (`uyari.stokBelgesi*`)
  'server/sync/stok-belgesi.ts': [
    'panel stok işareti göndermedi',
    'bekleme sürüyor',
    'bekleyen ürün yok',
    'bağlantı sorusunu bekler',
    'işaret işlendi',
    'hazır değil',
    'sayfa sınırı',
    'gün sonu',
    'Sayım',
  ],
  // Denetim cümlesinin parçaları, gerçek satırla denenir
  'server/sync/stok-devir.ts': [
    'panelde yok, iptal edilmiş ya da onaylı değil: ${liste(s.sorun.yok)}',
    'panelde başka bir kasaya ait: ${liste(s.sorun.baskaKasa)}',
  ],
  // Canlı olayın iletisi: ekran çizmez
  'server/sync/surum-donusu.ts': [
    'Önceki sürüme dönüş başlamadı',
    'Önceki sürüme dönülüyor',
    'Sürüm sabitlemesi kaldırıldı',
    'Sürüm sabitlendi',
    'Sürüm seçildi',
    'Önceki sürüme dönülmedi',
  ],
};
