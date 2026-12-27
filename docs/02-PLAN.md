# Plan: mimari, veri modeli ve dalgalar

## 1. Mimari kararlar

| Karar | Seçim | Neden |
| --- | --- | --- |
| Çalışma biçimi | Kafedeki bir bilgisayarda yerel sunucu; cihazlar Wi-Fi'dan tarayıcıyla bağlanır | İnternet kesilince satış durmamalı (robotPOS'un hibrit yapısının karşılığı). Neon kotasına yük bindirmez |
| Sunucu | Node.js 22+, Hono, `tsx` ile TypeScript | Hafif, hızlı, tek süreç; Next.js'in bulut odaklı yapısı yerel POS'a gereksiz |
| Veritabanı | SQLite (WAL) + Drizzle ORM 0.45 | Kurulumsuz, tek dosya, günlük yedeği kopyalamak yeter; Drizzle ve Zod sürümleri lafmaliyet ile aynı |
| Arayüz | React 19 + Vite 6 + Tailwind 4, tek sayfa uygulama | Dokunmatik, hızlı; tablet ana ekrana eklenebilir |
| Gerçek zamanlı | Sunucu olayları (SSE, `fetch` akışıyla, başlıkta oturum) | WebSocket kütüphanesi gerektirmez, kopunca kendini yeniden bağlar; jeton adres satırına düşmez |
| Para | Kuruş tam sayı; ortak hesap çekirdeği (`shared/order-calc.ts`) hem sunucuda hem istemcide | Tek doğruluk kaynağı; indirim kalemlere en büyük kalan yöntemiyle dağıtılır, kuruş kaybolmaz |
| Kimlik | PIN (sunucu anahtarlı HMAC), süreli oturum, deneme sınırı | Kafede hızlı kullanıcı değişimi; veritabanı dosyası tek başına sızarsa PIN çözülemez |
| Kayıt kimlikleri | ULID (zamana göre sıralı) | Buluta senkronda çakışmaz |
| Node sürümü | 22.11 ile çalışacak paket sürümleri (Vite 6, React Router 7, Vitest 4) | Makinede Node 22.11 var; sistem Node'una dokunulmadı. Üretimde Node 24 LTS önerilir |

## 2. Klasör yapısı

```
asilpos/
  shared/        para, adisyon hesabı, yetkiler, olay tipleri (sunucu + istemci ortak)
  server/
    db/          şema, bağlantı, göç (migration), örnek veri
    lib/         kimlik, olay yayını, denetim, hata, imza (HMAC)
    services/    iş kuralları: adisyon, ödeme, kasa/Z, rapor, karaoke
    routes/      HTTP uçları (modül başına bir dosya)
    sync/        laffogato menü + online sipariş, lafmaliyet dışa aktarım + giden kutusu
    print/       ESC/POS üretici, ağ yazıcısı
  src/           React arayüzü (sayfalar modül başına)
  drizzle/       üretilen SQL göçleri
  tests/         birim ve uç testleri
  docs/          prompt, analiz, plan, entegrasyon sözleşmesi
  data/          (git dışında) veritabanı, gizli anahtar, yedekler
```

## 3. Veri modeli (özet)

| Tablo | Amaç | Not |
| --- | --- | --- |
| `settings` | anahtar → JSON ayar | işletme adı, fiş metinleri, servis oranı, otomatik kilit, senkron ayarları, servis modu (`serviceMode`) |
| `users`, `sessions` | personel, PIN, rol, kişi bazlı yetki; oturumlar | PIN `HMAC(secret, pin)` olarak tekil |
| `time_entries` | eski personel mesaisi (giriş-çıkış) | mesai 4 Kasım 2026'da kaldırıldı: tablo ve kayıtları durur, hiçbir kod okumaz ya da yazmaz (göç 0014; silinmedi, `db:generate` göç üretmez) |
| `sections`, `tables` | masa planı | `kind: masa | oda` (karaoke), `siteTableCode` (site QR masası eşlemesi), saatlik ücret |
| `stations`, `printers` | bar/mutfak yönlendirme, yazıcılar | ağ yazıcısı (IP:9100) ya da tarayıcı |
| `categories`, `products` | menü | `price` (M/tek), `priceL` (L), `kdvRate`, `extSource/extId` (`laffogato`/`mnu-0011`, ya da `panel`/kalem kimliği: `docs/03-ENTEGRASYON.md` §4e), `site_menu_id` (laffogato.net kimliği, kaynaktan bağımsız; `docs/03-ENTEGRASYON.md` §2.2), POS'a özel alanlar, porsiyon sayacı, `isService`; mağaza ürün alanları (KP-13, göç 0032; yalnız mağaza kasasında yazılır, kafede boş ve yanıtta yok): `sku` (stok kodu; büyük harfle, tek boşluklu), `group_code` (çeşitleri bağlayan grup kodu; aynı biçimde), `attributes` (nitelik çiftleri, JSON metni), `sale_unit` (satış birimi kodu), `list_price` (liste fiyatı, alt birim, KDV dahil); `barcode`, `sku` ve `group_code` kısmi okuma dizinli, tekil dizin yok (tekillik mağaza kasasında yazma anında, harf ve boşluk duyarsız: `docs/03-ENTEGRASYON.md` §4j); `tax_code` (vergi kodu, KP-6b, göç 0034; yalnız profilinde vergi bölümü olan kasada yazılır, kod oranı belirler, kodsuz ürünün kodu orandan çözülür: `shared/vergi.ts`) |
| `option_groups`, `option_items`, `product_option_groups` | süt, kavrum, şurup, ekstra shot, şeker | site kodlarıyla (`oat`, `vanilla`…); seçeneğin kasadaki Tükendi'si (`soldOut`, göç 0013; yalnız AsilPOS'ta, `docs/03-ENTEGRASYON.md` §2.3) |
| `happy_hours` | saat/gün/kategori indirim kuralı | |
| `payment_methods` | nakit, kart, yemek kartları, havale, cari | `zField` → lafmaliyet Z alanı (`cash`, `card`, `meal_card`, `online`, `other`), `channel` → komisyon kanalı (`pluxee`…), `collectVia` → yemek kartının tahsilat yolu (`cihaz` / `harici`, boşken yemek kartında `harici`; `docs/04-YAZARKASA.md` §10); `reference` → işlem kodu ayarı (KP-18, göç 0035; boş: sorulmaz, `istege`, `zorunlu`; yalnız profili varsayılan olmayan kasada okunur ve yanıtta görünür, nakit, açık hesap ve platform türünde olmaz) |
| `business_days` | iş günü (05:00 kuralı), açılış/sayım, Z özeti | `zNo`, `lastOrderNo` |
| `orders`, `order_items`, `payments` | adisyon, kalem, ödeme | kalemde KDV (oran ve vergi kodlu şubede kod, `tax_code`: satış anında donar, göç 0034), boy, seçenekler, iptal/ikram/indirim bilgisi (iptal anında bara gitmiş miydi, hesabı yazdırılmış mıydı: `voidAfterSend`, `voidAfterBill`, göç 0015), istasyon durumu, ödenen adet; online sipariş alanları (`extId`, `extPaid`); ödemede istemcinin deneme kimliği (`request_id`, adisyon başına tekil: yanıtı kaybolup yeniden gelen aynı istek ikinci kez yazılmaz, ilk sonuç döner; aynı kimlikle başka tür, tutar, pay ya da kalem gelirse ya da o ödeme iptal edildiyse 409 `request_reused` / `request_refunded`, göç 0004; açık hesap tahsilatı da kimlik gönderir ve bakiyeden fazlası tahsil edilmez: 409 `over_balance`); yarı self serviste masa no / numaratör (`numarator`, göç 0005); ödemede işlem kodu (`payments.reference`, KP-18, göç 0035, okuma dizinli, tekil dizin yok: M-Pesa kodu ya da kart onay kodu, boşluksuz büyük harf; aynı cinste iptal edilmemiş ödemeler arasında tekil, mobil parada bütün geçmişte, öbürlerinde aynı iş gününde; denetim yazma anında aynı işlemde, ikinci kullanım 409 `reference_taken`, `referenceOverride` ve `odeme.iade` ya da yetkili PIN'iyle aşılır ve `payment.reference_reuse` denetim kaydına yazılır; kodun sorulduğu ödemede `reference` boş değildir (kod girilmediyse boş metin; Türkiye'de hep null) ve türün cinsi ayrı tabloya donar, `payment_reference_kinds` (göç 0035; `payments`'a ikinci sütun SQLite'ın adisyon ödemelerini okuduğu dizini, böylece eşit saatli ödemelerin sırasını değiştiriyordu): tekillik ve gün sonu listesi bununla, türün cinsi ya da ayarı sonradan değişse de geçmiş ödeme taşınmaz; kod gün yüküyle panele gitmez, AsilPOS Uzaktan'ın canlı özetinde açık satışın ödemesiyle görünür) |
| `cash_movements` | harcama, teslim, giriş | lafmaliyet `cash_outs` türleriyle uyumlu |
| `shift_counts` | vardiya kasa sayımı (gün içinde kasiyer değişirken) | sayılan, o anki beklenen nakit ve fark, banknotlar (yalnız banknot banknot sayım açıkken), devralan ve PIN onayı; kasa hareketi değil, Z'yi değiştirmez; lafmaliyet'e gün sonu gövdesinde kişisiz gider (`shiftCounts`: an, sayılan, beklenen, fark, onaylı mı; `docs/03-ENTEGRASYON.md` §4) (göç 0014) |
| `room_sessions` | karaoke odası sayacı | `bookingId`, `booking`, `prepaidMinutes`: sitedeki rezervasyona bağlı sayaç (`docs/03-ENTEGRASYON.md` §2.4) |
| `customers`, `customer_addresses`, `customer_ledger` | müşteri, adres, açık hesap | damga kartı sayacı |
| `reservations` | rezervasyon | |
| `audit_log` | denetim ve patron uyarıları | `severity: info | uyari | alarm` |
| `label_prints` | mağazada ürünün yazıcıya giden son ürün ve indirim etiketi: fiyat, üstü çizili fiyat, sayı | ürün başına en çok iki satır; ürün silinince gider, "Denemeyi bitir" dokunmaz (docs/05 §3 "Raftaki etiketler") |
| `outbox`, `sync_state` | giden kutusu, senkron durumu (ETag, son çekim) | |

## 4. Dalgalar ve görevler

Her dalga: kod + birim testleri + tip denetimi + tarayıcıda deneme + GitHub'a push (dal ve PR).

### Dalga 0: plan ve iskelet

- [x] Ortam (Node 22.11 uyumu), repo, paketler
- [x] Para ve adisyon hesap çekirdeği, testleri
- [x] Geliştirilmiş prompt, analiz, plan, entegrasyon sözleşmesi

### Dalga 1: çekirdek POS (kafede bir gün satış yapılabilir)

1. Şema, göç, örnek veri (L'Affogato menüsü sitenin yapısıyla, köşk masa planı, personel, ödeme türleri)
2. PIN girişi, oturum, yetki, yetkili onayı, denetim kaydı
3. Uygulama kabuğu: gezinme, gün durumu, bağlantı göstergesi, kilit, tema
4. Masa planı: bölümler, durum renkleri, süre/tutar/garson, tezgâh ve gel-al hızlı satış
5. Adisyon: ürün ızgarası, arama, boy ve seçenek penceresi, not, adet, gönder (istasyona yönlendirme), happy hour.
   Varyant (boy) eklerken seçenek (27 Eki 2026, kullanıcı: "varyant ekleme de seçenekli olsun"): iki boylu ürünün
   boy düğmesi hemen ekler; zorunlu seçimi olan üründe (Türk kahvesinde şeker) seçenek penceresini o boy seçili açar.
   Pencerede zorunlu grup boyun hemen altında, önseçimsiz, başlığında "Zorunlu" yazar; seçilene kadar Ekle kapalı,
   altında "Şeker seçin". İsteğe bağlı grupta varsayılan seçili gelir (Normal süt). Yönetim › Ayarlar › Seçenekleri sor
   (`askOptions`): "Zorunlu seçim varsa" (`zorunlu`, varsayılan) ya da "Seçenekli her üründe" (`hep`: Latte da
   pencereyle). Tek boylu seçenekli ürün eskiden her iki ayarda pencereyle eklenirdi; 4 Kasım 2026'dan beri yalnız
   isteğe bağlı seçeneği olan ürün (tek boylu da) "Zorunlu seçim varsa"da tek dokunuşla eklenir ("Seçenek profili",
   aşağıda). Sunucu değişmedi: kasa satışında (eski
   istemci) seçeneksiz gelen zorunlu tek seçimlik gruba sunucu varsayılanı yazar; varsayılan kasada tükendiyse 409
   `option_sold_out` ("Orta tükendi; Şeker seçin", `docs/03-ENTEGRASYON.md` §2.3). İsteğe bağlı grubun tükenen
   varsayılanı (Normal süt) satışı durdurmaz: sunucu o grup için seçenek yazmaz, pencerede yalnız "Normal tükendi"
   bilgisi çıkar (su ve espresso süt sormadan satılır). Paket platformu ve site satırına varsayılan yazılmaz, seçim notta
   ya da sitenin döküm metninde gelir. Sepetteki tahmini tutar ve satır metni sunucunun yazacağı seçeneklerle
   hesaplanır: hızlı eklenen satırda (seçimsiz tek seçimlik grup) tükenmemiş varsayılan ücretiyle ve adıyla girer
   (`menuUnit`, `pendingOptionsText`; `tests/secenek-tahmin.test.ts`). Kurallar `src/lib/boot.ts` (`needsChoice`,
   `asksOptions`, `defaultPicks`, `missingChoice`), testi `tests/varyant-secenek.test.ts`
6. Masa işlemleri: taşı, birleştir, kalem taşı (böl), kişi sayısı, garson değiştir
7. İptal, ikram, kalem ve adisyon indirimi: gerekçe, yetki, yetkili PIN onayı, uyarı
8. Ödeme: nakit (para üstü, hızlı banknot), kart, yemek kartı, havale, cari; parçalı, kalem bazlı, kişi başı;
   bahşiş; ödeme iptali; yeniden açma
9. Canlı olay yayını: bütün ekranlar anında güncellenir

Kabul: kabul ölçütlerinin ilk üçü (bkz. geliştirilmiş prompt).

### Dalga 2: bar/mutfak ekranı, kasa, çıktılar

1. Bar/mutfak ekranı: istasyon filtresi, süre renkleri, hazırlanıyor/hazır/servis, ses, iptal fişi, geçmiş
2. Kasa: gün aç, harcama/teslim/giriş, X raporu, Z (ödeme türü, yazarkasadan geçmeyen kart ve nakit, KDV, iptal/ikram/indirim, banknot sayımı, fark)
3. Çıktılar: adisyon, mutfak fişi, Z; 80 mm tarayıcı yazdırma ve ESC/POS ağ yazıcısı

### Dalga 3: entegrasyon

1. laffogato menü senkronu: herkese açık menü (ETag), eşleme, fark önizleme, uygula, POS alanlarını koru
2. İmzalı panel bağlantısı (anahtar varsa): Tükendi/Satışa aç siteye; Tükendi kalemleri görme
3. Online siparişler (anahtar varsa): bar ekranında ve masa planında; aşama düğmeleri; tekrar tahsil yok
4. lafmaliyet: günlük/aylık ürün satış listesi (Satışlar biçimi), Z özeti (Kasa raporu alan sırası),
   ikram listesi; imzalı uç için giden kutusu ve istemci (lafmaliyet tarafı yazılınca açılır)
5. İmza uyumu testi: iki projenin sabitlediği vektörler

### Dalga 4: müşteri, paket, rezervasyon, karaoke, porsiyon

1. Müşteri/cari: telefonla bul, adresler, açık hesap, tahsilat, geçmiş, damga kartı
2. Gel-al ve paket panosu: kurye, durumlar
3. Rezervasyon: gün görünümü, masa ataması, planda gösterim
4. Karaoke odası sayacı: başlat/durdur, saatlik ücret, HİZMET satırı; sitedeki rezervasyona bağlanır, sitede ödenen
   blok yeniden alınmaz (`docs/03-ENTEGRASYON.md` §2.4)
5. Porsiyon sayacı: günlük adet, sıfırda otomatik Tükendi (ve siteye bildirim); hazırlanmadan iptal edilen kalemin
   porsiyonu geri döner

### Dalga 5: raporlar, patron paneli, yönetim

1. Raporlar: özet, ürün/kategori, saatlik, ödeme türü, personel, iptal/ikram/indirim, KDV, CSV
2. Patron paneli: canlı ciro, geçen haftayla kıyas, saatlik grafik, en çok satanlar, açık masalar,
   uyarı akışı ve anomali kuralları
3. Yönetim: menü ve seçenekler, masa planı düzenleyici, personel ve yetkiler, ödeme türleri,
   istasyon/yazıcı, happy hour, fiş metinleri, entegrasyon ayarları, denetim kaydı, yedekleme

### Dalga 6: sağlamlaştırma

1. Uç testleri (adisyon akışı, ödeme, yetki, gün sonu)
2. Uçtan uca tarayıcı denemesi (tablet ve telefon genişliği)
3. Kurulum kılavuzu (kafe bilgisayarı, tabletler, uzaktan patron erişimi), otomatik yedek

### Durum (26 Ekim 2026)

Dalga 1-6 tamam ve birleşti (RiosenBeq/lafpos#1, 26 Ekim 2026; laffogato#263 ve lafmaliyet#34/#36 aynı gün canlıda). Planın üstüne yapılanlar: yazarkasa POS (TokenX Connect,
`docs/04-YAZARKASA.md`), Innex yönetim paneli ve telefon/tablet uyarlaması (`DESIGN.md`), düzenlenebilir
roller, kör kasa ve kasadan tükendi (Yönetim › Roller ve yetkiler), kasa bilgisayarı kurulumu
(`docs/05-KASA-BILGISAYARI.md`), tek sistem kararı (`docs/06-TEK-SISTEM.md`). Doğrulama (akşam turundan sonra): 107
birim ve API testi, gerçek Chrome'da 121 ekran ve 10 akış (`npm run e2e`, CI'da da).

Bağımsız inceleme (26 Ekim 2026) ve düzeltmeleri, her biri `tests/review-fixes.test.ts`'te bir testle:
yazarkasada sepeti bekleyen adisyonun tutarı ve ödemesi kilitli; indirim, ikram ve iptal ödenmiş tutarın altına
inemez; QR siparişine kalem taşınmaz; aynı kalem iki kez seçilince bir kez ücretlenir; yeniden açma ve ödeme
iptali müşterinin ziyaret, harcama ve damgasını geri alır; cihazda açık hesap müşterisiz ya da sınır aşınca
alarm, fiş iptali cari ekstresini düzeltir; iptal sayılan sepete geç gelen "ödendi" alarm verir; servis ücreti
cihaza ayrı satır; kör kasada kapanmış adisyonun ödeme dökümü gizli; fiş iptali ve kaydedilmiş sayımı
değiştirmek yetkili onayı ister; yetki yükseltme, kendi rolünü değiştirme ve son patronu kapatma yok; PIN
sınırı `X-Forwarded-For`'a bakmaz, ağ genelinde de sınır var; bir iş gününe tek Z, kapanıştan sonra "Günü
yeniden aç"; lafmaliyet'e `cashIn` ve `expectedCash` gider, 409 kalıcıdır. Ayrıca düzenleme uçları
`patchOf` kullanır: Zod 4'te `.partial()` varsayılanı uyguladığı için masanın adı değişince konumu ve türü,
rezervasyonun durumu değişince kişi sayısı ve süresi sıfırlanıyordu.

İkinci bağımsız inceleme (aynı gün, düzeltmelerin üstüne; `tests/review-round2*.test.ts`): patron olmayan yetkili
üstündekinin PIN'ini değiştiremez, onu kapatamaz, rolünü boşaltamaz, kendi indirim sınırının üstünde sınır
veremez; ağ geneli PIN kilidi kayan pencereyle sayar ve doğru PIN'le girmiş cihazları ve yetkili onayını durdurmaz
(alarm yazar); Token kesintisinde takılan sepet yetkili onayıyla AsilPOS'ta iptal sayılır; kör kasa süzgeci adisyon
döndüren bütün uçlarda; indirim kayması cihaza "Servis ücreti" diye gitmez; yeniden açılan gün öbür cihazlara
yayılır ve otomatik gün sonu onu hemen kapatmaz (`business_days.reopened_at`); oda sayacı çalışırken hesap cihaza
gitmez, kapanmış adisyona oda ücreti yazılmaz; lafmaliyet'e gönderim sürerken basılan "Gönder" gerçekten gönderir.

Denetim düzeltmeleri, adisyon ve oda (`tests/audit-adisyon-oda.test.ts`): çalışan oda sayacı faturalanacak ücrettir.
Sayacı çalışan adisyon iptal edilmez (`room_running`; önce durdurulur, oda ücretinin iptali yetkili onayı ister),
kalemlerinin hepsi başka masaya taşınınca kapanmaz (sayaç kaynakta kalır), yazarkasada ödenince kapanmaz (uyarı
düşer). Bir odada aynı anda tek sayaç çalışır: odanın öbür hesabında başlatılmaz (`room_running`, sayacı tutan
adisyonun numarasıyla); kalemlerin hepsi aynı odadaki başka hesaba taşınınca sayaç da oraya geçer, boşalan kaynak
kapanır. Sepet cihazda beklerken ve sitede ödenmiş siparişte sayaç başlamaz; sitede ödenmiş sipariş masaya taşınmaz,
kasadan kapatılmaz. Masayı açmak QR siparişini değil masadaki kasa adisyonunu döndürür (yoksa yenisini açar).
Adisyon iptali boş adisyonda da, adisyon ve kalem indirimini kaldırmak da `siparis.al` ister; kaldırılan indirim
denetime yazılır (`order.discount_removed`, `item.discount_removed`). Hazırlanmaya başlanmamış kalem iptal edilince
porsiyonu geri döner; sıfırdan dönen ürün yeniden satışa açılır, sitede de. Başlamış kalem bekleyene ("yeni")
çekilemez, başlama zamanı silinmez: hazırlanmış ya da servis edilmiş kalem "hiç başlanmamış" gösterilip porsiyonu
geri alınamaz.

Aynı gün akşam (RiosenBeq/lafpos `claude/kasa-sade-tasarim`): kasa ekranları da Innex'e geçti (`DESIGN.md` §1);
**paylaşımlı hesap**: hesap N kişiye kuruşu kuruşuna bölünür, her pay ayrı ödenir, sonradan eklenen kalem ya da
iptal edilen pay kalanlara dağılır (`orders.split_people`, `payments.share_no/share_of`, göç 0003;
`tests/split-bill.test.ts` ve e2e akışı); **Windows kurulum dosyası** (`npm run kurulum:windows`,
`docs/05-KASA-BILGISAYARI.md` §2); **uzaktan canlı erişim** Tailscale ile ve Yönetim › Ağ ve uzaktan erişim
(`docs/07-UZAKTAN-ERISIM.md`, `tests/network.test.ts`); logo laffogato.net'in L'Af vektörü.

Simpra ve robotPOS karşılaştırmasından (26 Ekim gece, `claude/ust-duzey-kasa`): tezgâhta tek ekran (Öde gönderir
ve ödemeyi açar, satış bitince yeni satış; boş tezgâh adisyonu yeniden kullanılır, gün sonunda boşlar kapanır), bar
ekranında Toplam görünümü, Hazır çağrı ekranı (`/cagri`), hazırlama süresi raporu, siparişi alana hazır bildirimi,
elle fiyat, müşteri ekranı (`/musteri-ekrani`), adisyonda görselli ürün kartları ve kategori listesi, AsilPOS Uzaktan
(Vercel, salt okunur; `docs/07-UZAKTAN-ERISIM.md` §4). Sırada: patronun telefonuna alarm bildirimi (lafmaliyet Web
Push), kampanya kuralları (fiyatın sahibi site; karar gerekir).

**Servis modu** (27 Ekim 2026, `claude/servis-modu`): Yönetim › Ayarlar'da masaya servis (varsayılan, bugünkü
akış), yarı self ve self servis. Self modlarda açılış ve menünün ilk sekmesi yeni tezgâh satışı (`/satis`), "Öde"
birincil; yarı selfte "Öde" ve "Gönder" bir kez masa no / numaratör sorar (`PUT /orders/:id/numarator`; harfli masa
adı klavyeden; ödenmiş satışta da düzeltilir ve denetime yazılır, gün sonu alınmış günde değişmez `day_closed`;
masaya taşınınca kalkar, "Ayrı hesap"la bölünen kalemlere geçer; kayıt sürerken ikinci basış kalemi yinelemez), bar ekranı, çağrı ekranı, hazır uyarısı ve fiş numara yerine "Masa 12" yazar; self serviste
numara ödeme sonucunda, bar fişinde ve adisyonda büyük. Ödeme kuralları ve bara gidiş değişmez. Mod değişikliği
ayrı denetim kaydı (`settings.servis_modu`, eski ve yeni mod). Testler `tests/servis-modu.test.ts`, e2e'de mod başına
bir akış. **QR + self servis** (`qr_self`, `claude/qr-self-servis`): self gibi kasada sipariş ve ödeme, ama Masalar
menüde kalır çünkü masadaki QR'ı okutan müşteri uygulamadan masaya sipariş verir ve sipariş masaya düşer. QR'ı AsilPOS
üretir ve saklar (`tables.qrCode`, göç `0010_masa_qr`; sitenin 10 simgelik Crockford kuralı, içerik
`https://laffogato.net/masa/<kod>`, `shared/table-qr.ts`); Yönetim › Masa planı'nda masa başına QR, kod yenileme ve
A4 masa kartları (`printNow(…, { sheet: true })`). Sipariş eşlemesi önce `tableCode`, sonra etiket; sitenin kodu
tanıması için sözleşmeye eklenen `PUT /api/panel/tables` (giden kutusu `tables.sync`; site henüz almıyorsa
yeniden denenmez) `docs/03-ENTEGRASYON.md` §2.3. Benzerleri: Square'in hızlı servis (quick service) ve tam servis modları, Toast'un "service prompt"u
(gönderirken ya da öderken masa no sorar), tezgâhta numaratör veren kafeler.

**Seçenek grupları** (28 Ekim 2026, `claude/k-secenek`): kasaya özel (yerel) grup, ürün çekmecesindeki "Yeni grup"
ile orada açılır ve ürüne seçili gelir (orada "Grup açık" anahtarı yok: yeni grup hep açık); ürün ve grup bağları tek
istekte, tek işlemde yazılır (`POST /admin/products`
ve `PATCH /admin/products/:id` gövdesinde isteğe bağlı `groupIds`; gönderilmezse bağlar değişmez, eski
`PUT /admin/products/:id/groups` geriye uyum için yerinde). Grup penceresi (`src/components/admin/OptionGroupEditor.tsx`)
Seçenekler'de bağlı ürünleri de seçer (`productIds`, aynı işlem; yalnız bağlar için `PUT /admin/option-groups/:id/products`:
yeni bağ ürünün öteki gruplarının sonuna eklenir, bir ürüne en çok 12 grup) ve grubu kapatır ("Grup açık"; kapalı grup
kasada sorulmaz, bağlar durur). Denetim kaydı: seçenek ek fiyatı `menu.option_price` (eski → yeni, eklenen ve
kaldırılan seçenek, tek seçimlik grubun varsayılanı ücretli bir seçenekten ya da ücretli bir seçeneğe geçince
`defaultChange`: seçeneksiz kasa satışının tutarı değişir; etkin varsayılan grubun açıklığına bağlı, ücretli
varsayılanlı grubu kapatmak "grup kapatıldı; varsayılan Karton +₺5,00 → yok", açmak tersini yazar; yalnız ad,
ücretsizden ücretsize varsayılan ya da ücretsiz varsayılanlı grubun açılıp kapanması yazılmaz), ürün ↔ grup bağı
`menu.product_groups` (eklenen, çıkarılan);
ikisi de yazmayla aynı işlemde. Süt, şurup ve shot sitenin kod sabitinden gelir (laffogato
`src/lib/mobile/customization.ts`, mobil v1 sözleşmesi); AsilPOS'ta salt okunur, panelden düzenlenmez. Testler
`tests/secenek-grubu.test.ts`, e2e'de `/yonetim/menu` › `yeni-urun` ve `yeni-grup` durumları ve telefonda akış.

**Hazır ve teslim** (28 Ekim 2026, `claude/k-hazir`): bar ekranında üç görünüm, Fişler, **Hazır** ve Geçmiş. Hazır
sekmesi son 30 dakikada hazır olup alınmamış siparişleri sipariş başına tek fişle, en uzun bekleyen üstte gösterir
(sekmede sayısı; `GET /kitchen?ready=1`); fişte tek dokunuşla **Teslim edildi** (`POST /kitchen/status` `servis`,
teslim zamanı `served_at`), bildirimde **Geri al** (`servis` → `hazir`: hazır anı korunur, hazır uyarısı yinelenmez).
Bar Geçmiş'inin Geri al'ı (ve Geçmiş'te kaleme dokunuş) bir adım geri gider: teslim edilmiş kalem "Hazır"a (teslimin
geri alınışı: hazır anı korunur, uyarı yok, sipariş kuyruğa dönmez), yalnız hazır kalem "Hazırlanıyor"a; sunucu da
teslim edilmiş kalemi "Hazırlanıyor"a götürmez, "Hazır"a indirir (gözden geçirme 2: iki adım geri giden sipariş
kuyruğa dönüyor, çağrı ekranında Hazırlanıyor oluyor, hazır uyarısı yeniden gidiyor ve hazırlama süresi şişiyordu).
Geçmiş fişinde hazır kalem varsa (kasanın siparişi; site ve platform değil) Geri al'ın yanında **Teslim edildi** de
durur (aynı uç): hazır anı korunduğu için teslimi geri alınan 30 dakikadan eski sipariş Hazır sekmesine, Fişler'e ve
çağrı ekranına dönmez, barista onu buradan yeniden teslim eder (`historyHandIds`; gözden geçirme son).
Kasada aynı düğme adisyonda (hazır tezgâh ve gel-al, kapanmış self servis satışı da) ve Siparişler kartında; önce
ödenip kapanmış tezgâh ve gel-al satışı hazır olunca Siparişler › Açık'ta da (sayıda da) görünür, "Ödendi" rozetiyle.
Bu kartlar bar Hazır sekmesiyle **aynı koşulla** süzülür (sunucuda tek koşul, `awaitingHandWhere`: son 30 dakikada
hazır olmuş, teslim edilmemiş bar kalemi, açık günün; açık gün yoksa hiç; `GET /orders?ready=1`, `kitchenTickets`
`ready`) ve yalnız teslim edebilene (`mutfak.ekran` ya da `siparis.al`) gelir: eskiden hazır kalemi teslim edilmemiş her
ödenmiş satış gün boyu ve gün sonundan sonra önceki günlerinki de görünüyor, yoğun günde gerçek açık adisyonları aşağı
itiyor, "son 100" sınırında taze sipariş düşebiliyor, kurye düğmesiz kart görüyordu. Self modlarda kartın adı çağrı
numarasıdır ("No 34"); paket platformunun gel-al'ında her modda platformun kısa kodu ("K9TX · Deniz Öztürk", çağrı
ekranı gibi; müşteri AsilPOS numarasını bilmez; `orderCardName`). Site ve
paket platformu siparişleri Hazır sekmesine gelmez, teslimleri kendi akışlarında. Kasanın gel-al siparişinin aşaması
bara giden kalemlerden türetilir (`pickupStageOf`): hepsi teslim edildiyse "Teslim edildi", hepsi hazırsa "Hazır",
değilse "Hazırlanıyor". Kalem durumu değişince, bara kalem gidince (teslim edilmiş, kapanıp yeniden açılmış siparişe
eklenen kalem de), bar kalemi iptal edilince, kalem başka hesaba taşınınca (kaynak ve hedef) ve adisyonlar
birleşince yeniden türetilir; barın Geri al'ı "Hazır"ı da geri alır (denetimde `delivery.done` / `delivery.undo`;
teslimden dönüşün nedeni yazılır: "bara yeni kalem gitti", "bar hazırı geri aldı", "#N adisyonun kalemi barda"). Bara
kalem giden kasa gel-al'ında Siparişler'in elle aşama düğmeleri (Hazır, Yola çıktı, Teslim edildi) yoktur, sunucu da
elle aşamayı 409 `stage_from_bar` ile reddeder (`pickupFromBar`): elle "Teslim edildi" bar kalemi beklerken verilir,
bar sonra Hazır deyince aşama geri döner ve teslimin geri alınışı barista adına denetime düşerdi. Teslim kalemin Teslim
edildi düğmesiyle; bara kalem gitmeyen gel-al'da elle aşama sürer. Çağrı ekranı, Hazır sekmesi ve kasadaki
Teslim edildi düğmesi kasanın siparişinde kalemin durumuna bakar (teslimden sonra eklenen kalem yeniden görünür),
platform siparişini teslim aşamasında düşürür; paket platformunun gel-al siparişini AsilPOS numarası yerine platformun
kısa koduyla ve adıyla gösterir. Platform siparişinin "N ürün hazır" uyarısı paket yetkili her cihazda çalar (kabul
eden, otomatik kabulde, kafede olmayabilir).
**Adisyon uçlarında geçmiş gün (1 Aralık 2026, genel denetim):** `GET /orders` ve `GET /orders/:id` eskiden yetki aramıyordu;
oturum açan her rol `?status=kapali&limit=500` ya da `?dayId=<eski gün>` ile geçmiş günlerin kapanan adisyonlarını kalem ve
toplamlarıyla alabiliyordu (kapanan adisyonların ayrı ucu `/history/orders` dünün kapananlarını `rapor.gor`'a bağlıyordu).
Şimdi iki uç aynı kuralı izler (`todayDays`, `server/services/history.ts`): bugün = açık gün, yoksa şu anın iş tarihini
taşıyan günler. Açık adisyonlar ve bugünün kapanan, iptal edilen adisyonları herkese (satış, mutfak, kurye ve garson
akışları aynen) açık; `dayId` bugünün dışındaysa `rapor.gor` ister (403); açık gün yokken durum süzgeci
(`status=kapali|iptal|tum`) rapor yetkisi olmayana yalnız bugünün iş tarihindeki günlerle sınırlanır (eskiden süzgeç hiç
eklenmiyordu: bütün geçmiş gelirdi); `rapor.gor`'lu kullanıcı geçmişi eskisi gibi alır. `/orders/:id`: kapanmış ya da iptal
adisyon bugünün dışındaki güne aitse `rapor.gor` (`closedOrderDetail` ile aynı kural); açık adisyon (satış sürüyor)
hangi güne yazılı olursa olsun okunur. AsilPOS Uzaktan bu uçları çağırmaz: `orders/:id`'yi kasanın gönderdiği özetten (yalnız aktif adisyonlar) kendisi verir.
Müşteri ekranının teşekkürü bara giden kalemi olan self servis satışında çağrı numarasını da söyler ("Numaranız 34",
yarı selfte "Masa 12"; `thanks.call`, eski kasa göndermezse ekran bugünkü gibi); uzun masa no ("Masa WWWWWW") kutuyu
390 px'te taşırmaz (yazı ekranla küçülür, kelime kırılır; e2e taramasında `/musteri-ekrani` › `uzun-masa`). Hazırlama süresi raporunda
**Hazırdan teslime** ortancası (her teslim dokunuşu bir kez). Testler `tests/pickup-board.test.ts`,
`tests/prep-report.test.ts`, `tests/display.test.ts`; e2e'de iki akış ve self servis akışında ödeme penceresinin
gerçek teşekkür gönderimi (bara giden satışta numara, gitmeyende numarasız) ve önce ödenen satışın Siparişler › Açık'ta
"Ödendi" ve çağrı numarasıyla teslim edilmesi. Teşekkür gidince 300 ms toplanan
adisyon görüntüsü iptal olur ve gönderimler sırayla gider (`src/lib/display.ts`): ödemeden hemen önce kurulan
zamanlayıcı teşekkürü ezip ekranı ödenmemiş adisyona döndürüyordu (bu akış buldu).

**Mesai ve vardiya kasa sayımı** (2 Kasım 2026, `claude/mesai-vardiya`; mesai kısmı 4 Kasım'da kaldırıldı, aşağıda
"Mesai kaldırıldı"; vardiya kasa sayımı yerinde): personel girişini
kasa oturumundan (`POST /api/time/clock-in`, `/clock-out`) ya da kilit ekranında oturum açmadan PIN'le yapar
(`POST /api/time/punch`: PIN giriş ekranıyla aynı denetim ve deneme sınırı; yön verilmezse durum değişir, bir dakika
içindeki ikinci basış yok sayılır). Kurallar her yazmada: çıkış girişten sonra, ileri tarih yok, mesai en çok 24 saat
(çıkışı unutulan mesai şimdiye uzatılmaz, yetkili düzeltir: önceki iş gününde başlayıp 8 saatten uzun süren açık
mesai unutulmuştur, `shiftForgotten`; ne kilit ekranındaki basış ne kullanıcı menüsü onu kapatır, 409 `stale_shift`;
raporda sayılmaz, CSV'de "Açık (çıkış girilmeli)"), kişi başına tek açık mesai, aynı kişide çakışma yok. Yeni
yetki `mesai.yonet` (Yönetim grubu; müdür ve patron): çizelge (`GET /api/time`, en çok 93 gün, kişi toplamları ve şu an
içeridekiler), elle mesai, düzeltme, açık mesaiyi kapatma, silme, CSV; kendi mesaisini yalnız patron düzeltir. Yöneticinin
her yazması denetime düşer (düzeltme ve silme uyarı), kişinin kendi basışı düşmez; canlı konu `time`. Vardiya kasa
sayımı (`POST /api/cash/shift-counts`, `kasa.gun`, açık ve bugünün günü): devreden kasayı sayar, o anki beklenen nakit
ve fark (günün başından) saklanır; uyarı ya da alarm gün sonu sayımının eşiğiyle ve vardiyanın kendi farkıyla
(`shiftDiff`: önceki sayımdan bu yana), önceki devirde bulunan eksik sonraki devirde yeniden alarm olmaz
(`cash.shift_count`); devralan kendi PIN'iyle
onaylayabilir. Kör kasada beklenen ve fark, başkasının sayımında sayılan da gitmez; sayımlar `GET /api/cash/day` ve
`/days/:id`'de. Kasa hareketi değildir, lafmaliyet'e gitmez. Testler `tests/mesai.test.ts`, `tests/vardiya-sayim.test.ts`.

**Ekranlar, müşteri ekranı ayarı ve görünüm** (2 Kasım 2026): giriş ekranında **Mesai** sekmesi (aynı PIN, oturum
açılmaz; sonuç kartı kişinin adıyla "Hoş geldiniz, …" ya da "Görüşmek üzere, …"), kullanıcı menüsünde mesai
satırı (avatarda yeşil nokta),
Yönetim › Mesai çizelgesi (`/yonetim/mesai`, `mesai.yonet`: dönem, kişi toplamları, düzeltme, şimdi kapatma, CSV);
Kasa'da **Vardiya devri** penceresi (banknotla sayım, devralanın PIN'i, not) ve günün sayımları kartı. Müşteri ekranı
ayarlanır: `settings.customerDisplay` (tema gece, porselen ya da ev yeşili; saat; karşılama, alt satır ve teşekkür
metni; 6 saniyede bir dönen en çok 6 duyuru; karekod adresi ve etiketi), Yönetim › Müşteri ekranı
(`/yonetim/musteri-ekrani`, `ayar.yonet`) birebir önizlemeyle. Ekran ayarı oturumsuz `GET /api/public/display-config`'ten
alır (yalnız bu alanlar, işletme adı ve ekran görselleriyle işletme logosunun kimlikleri), son görünümü cihazda saklar: sonraki açılışta ilk kare ayar gelmeden doğru temada, ayar ucu yanıt vermezse bu görünümle
çizilir (çevrimdışı açılış yok: sayfanın kendisi sunucudan gelir). Görünüm laffogato.net
kimliğindedir (`DESIGN.md`). Test `tests/musteri-ekrani-ayar.test.ts`; e2e taramasında yeni ekranlar ve durumları,
akışlarda mesai ve vardiya devri.

**Müşteri ekranı adı** (0.55.0, sahibin onayı 14 Aralık 2026): her cihaz `kasa` adlı tek ekrana yansıyordu, ikinci kasa
aynı ekranı eziyordu. Adisyon › İşlemler › Müşteri ekranı'nda yansıtma açıkken "Kasa" ya da "Kasa 2" seçilir
(`src/lib/display.ts` `EKRAN_ADLARI`, cihazda saklanır); "Ekranı yeni pencerede aç" ve tabletin adresi seçilen adla
(`/musteri-ekrani?ekran=kasa-2`). Ad değişince eski ekran "hoş geldiniz"e döner. Kasa bilgisayarı ikinci monitörüne
(`?ekran=kasa`) yansıtmaya devam eder, seçici orada yok. Yansıtma kapatılıp açılınca son seçilen ad geri gelir; her ekran
kendi penceresinde açılır (aynı cihazda Kasa 2 açık duran Kasa penceresini çevirmez). Yönetim › Müşteri ekranı'nın
yönergesi Kasa 2'nin adresini de gösterir. Sunucu her geçerli adı zaten kabul ediyordu; uç değişmedi.
Test `tests/musteri-ekrani-adi.test.ts`; e2e taramasında pencere "Kasa 2" seçiliyken.

**Mesai kaldırıldı** (4 Kasım 2026, operatör kararı): kilit ekranının Mesai sekmesi (yalnız "Oturum aç" kalır),
kullanıcı menüsündeki mesai satırı ve avatarın "mesaide" noktası, Yönetim › Mesai çizelgesi, patron panelindeki "Şu an
mesaide" karosu (kalan beş karo ızgarayı boşluksuz doldurur), `/api/time` uçları, `mesai.yonet` yetkisi, `time` canlı
konusu ve mesai yardımcıları (`shiftForgotten`) kalktı. **Vardiya devri** (2 Aralık 2026'dan beri "Kasayı devret"; banknotla sayım, devralanın PIN'i) olduğu
gibi kalır; kasa, gün ve Z değişmedi. `time_entries` tablosu ve kayıtları silinmedi (şemada not, yeni göç yok); eski
denetim kayıtları (`time.*`) "Mesai" adıyla okunur. Kayıtlı rol setlerinde ya da kişinin ek yetkilerinde kalan
`mesai.yonet` okurken düşer (`isPermission`): roller ve personel ekranı açılır, düzenleme "Bilinmeyen yetki"ye takılmaz.
Testi `tests/mesai-kaldirildi.test.ts`.

**Hesap bölme: hazır sayılar ve elle paylar** (4 Kasım 2026): ödeme penceresinin Paylaş'ı "Kaç kişiye bölünsün?" ile
açılır: 2-6 çipleri tek dokunuşla böler, daha fazlası adet seçiciyle (en çok 30). Eşit | Elle: elle tutarlar siparişte
saklanır (`orders.split_amounts`, ödenmemiş payların tutarları sırayla, kuruş; göç `0016_elle_paylar`). Bölüş ucu
(`PUT /orders/:id/split`) isteğe bağlı `amounts` alır ve sunucuda doğrular: adet ödenmemiş pay sayısı
(`split_amounts_count`), tam kuruş (`split_amount_kurus`), her biri sıfırdan büyük (`split_amount_positive`), toplam o
anki kalana eşit (`split_amounts_total`); kural `shared/order-calc.ts` `splitAmountsError`, `splitState` kayıtlı
tutarları yalnız geçerliyse kullanır. Pay ödenince baştaki tutar düşer; pay ödemesi sunucunun hesapladığı paya göre
doğrulanır (tutmazsa 409 `split_changed`). Hesap değişince toplamlar değişir ve `recalc` elle payları siler
(`split_reset_at`: pencere "Hesap değişti; elle girilen paylar silindi, kalan yeniden eşit bölündü" der, yeni bölüşte ya
da sıradaki payda kalkar); ödeme iptali de siler. Bölüş denetime yazılır: kim, kaç kişi, eşit ya da elle, payların
tutarları (`order.split`, `data`). Testler `tests/hesap-bolme-elle.test.ts`, e2e akışı çiple böler, ikinci payı elle
değiştirir.

**Ödenmez kayıtlı bir kişiye bağlı** (4 Kasım 2026): ödenmez kapatma (adisyonun tamamı ya da tek kalem; tek kalem
ödenmez yeni, kalem sayfasında "Ödenmez yaz") kayıtlı bir kişi seçilmeden yapılmaz: aranabilir liste, Personel (etkin
kullanıcılar, rolüyle) ve Müşteriler (telefonun son 4 hanesiyle); ikram ve zayide kişi sorulmaz; personel seçilince
"Personel yemeği", patron seçilince "Patron hesabı" önerilir (varsayılan ödenmez nedenleri de "Patron hesabı"). Sunucu:
`compOrder` ve `compItem` `person: { kind: 'user' | 'customer', id }` alır; ödenmezde zorunlu (400 `person_required`),
öteki türlerde reddedilir (400 `person_not_allowed`); kişinin var (404) ve etkin olduğu (409 `person_inactive`)
doğrulanır; siparişe ve kaleme tür, kimlik ve adın anlık kopyası yazılır (`comp_person_*`, göç `0017_odenmez_kisi`);
denetim iletisi kişiyi adlandırır ("Garson adına (personel)", `data.person`), geri alma kişiyi temizler (adisyonda
ödenmez kalem kalmadıysa adisyonunkini de). Raporlar: İptal ve indirim › ikram listesinde ödenmez satırı kişiyi
gösterir, aynı yerde "Kişi bazında ödenmez" (kişi, tür, adet, tutar; `shared/comp.ts` `odenmezByPerson`); Personel
raporunda "Adına ödenmez"; CSV'de Kişi sütunu; Z'de ödenmez satırının altında kişi kişi döküm (`odenmezPeople`). Kişi
bilgisi lafmaliyet'e ve siteye gitmez, müşteri ekranında görünmez; AsilPOS Uzaktan'a müşterinin yalnız ilk adı (açık
adisyon ve patron uyarısının denetim iletisi, `data.person`'dan; personelin adı, kaydı yapan kişinin adı gibi, olduğu
gibi). Personel adına yazılan ödenmez personel tutarıdır: maliyet yetkisi olmayana başkasınınki "Personel" diye gider
(adisyon uçları `blindOrder`, rapor, CSV, X ve Z); denetim kaydı ve patron uyarıları ayrıcalıklı yüzeydir, kişiyi
adlandırır (denetim kaydında etiket "Ödenmez", geri almada "Ödenmezi geri alma"). Testler
`tests/odenmez-kisi.test.ts`, e2e akışı garsonu seçer, tarama İşlemler › Ödenmez kapat penceresini açar.

**Seçenek profili: varyant ve seçenek gerektirmeyen ürünler** (4 Kasım 2026, operatör: _"bazı ürünlere varyant vs.
eklemeye gerek olmuyor onları da seç bul ve buna göre bir plan yap"_; araştırma `docs/08-POS-ARASTIRMA.md` §4). Bulgu:
site seçenek gruplarını (süt, kavrum, şurup, ekstra shot, şeker) seçenek alan her kategoriye sunuyor, AsilPOS da site
ürünü gelince beşini birden bağlıyordu: Su ve Soda'ya süt, Çay'a kavrum, frozen'a ekstra shot soruluyor, tek boylu
seçenekli ürün (Su, Soda, L'Af Limon, matcha'lar) her dokunuşta pencere açıyordu. Boylar (M/L) sitenin fiyatıdır,
doğru: Espresso, Türk kahvesi ve Çay'ın L'si duble; tek boylu üründe boy düğmesi zaten yok. Kural: yalnız cevabı
olmadan hazırlanamayan ve güvenli varsayılanı olmayan şey sorulur (L'Affogato'da Türk kahvesinin şekeri ve açık fiyatlı
kalemin tutarı); isteğe bağlı seçenek varsayılanla eklenir, değişiklik kartın köşesindeki seçenek düğmesinden.

| Ürünler | Bağlanan site grupları | Kasada |
|---|---|---|
| Su, Soda, L'Af Limon, Cool Lime, Sürpriz İçecek (soğuk içecekler) | yok | tek dokunuş |
| Çay | yok | tek dokunuş (L: duble) |
| Frozen (Çilek, Frambuaz…), soğuk çaylar, Matcha Affogato | yok | tek dokunuş |
| Tatlılar, atıştırmalıklar, ekstralar | yok (site de sunmaz) | tek dokunuş |
| Matcha Latte, Çilekli Matcha; sıcak çikolatalar | süt, şurup, şeker | tek dokunuş, seçenek düğmesiyle değişir |
| Salep, smoothie'ler, Protein Shake | süt | tek dokunuş |
| Frappe'ler | süt, şurup, ekstra shot | boy düğmesiyle tek dokunuş |
| Chai Latte, Buzlu Chai | süt, şurup, ekstra shot ("dirty"), şeker | boy düğmesiyle tek dokunuş |
| Espresso | kavrum, ekstra shot, şeker | boy düğmesi (L duble) |
| L'Affogato | kavrum, ekstra shot | tek dokunuş |
| Filtre kahve, Cold Brew | süt, şurup, şeker | boy düğmesi |
| Sütlü espresso içecekleri ve buzlu kahveler (Latte, Cappuccino, Flat White, Mocha, Cortado, Macchiato…) | hepsi | boy düğmesi; tek boylular (Cortado, Macchiato, Çıtır Latte) tek dokunuş |
| Türk kahvesi | yok (kasanın zorunlu Şeker grubu ve Bardak) | şekeri sorar |

Uygulama: kural `server/sync/option-profile.ts` (`siteGroupsFor`: kategori varsayılanı ve site kimliğiyle ürün
istisnası), menü eşitlemesi ürünü ilk kez alırken bunu bağlar (sonra yöneticinin seçimi korunur, Yönetim › Ürünler'den
ürün başına grup eklenir ya da çıkarılır). Var olan kurulumda bir kez (`upgradeOptionProfiles`, açılışta ve demoda):
yalnız yöneticinin hiç değiştirmediği ürünlerden (sitenin beş grubu birden bağlı; Türk kahvesinde kurulumun şekeri
yüzünden dördü) profilde olmayan bağlar kalkar, eklenmez; denetime tek bilgi kaydı (`menu.product_groups`, "Seçenek
profili: N üründen…"). Kasa kartı: "Zorunlu seçim varsa"da yalnız isteğe bağlı seçeneği olan ürün, tek boylu da, tek
dokunuşla eklenir (sunucu boş isteğe bağlı gruba varsayılanı yazar; varsayılanı tükendiyse pencere açılır);
"Seçenekli her üründe"de eskisi gibi pencere. Sitenin menüsüne ve mobil uygulamasına dokunulmaz. Testler
`tests/secenek-profili.test.ts`; e2e'de önseçili sütün tükenmesi akışı Su yerine tek boylu Cortado'yla.

Sonra (araştırmanın önerileri, karar gerekirse): tek zorunlu tek seçimlik grupta (Türk kahvesi şekeri) seçime dokunmak
ürünü eklesin (ikinci "Ekle" kalksın); grup başına "her seferinde göster" işareti (genel "hep" ayarının yerine).

Karta uzun basınca Tükendi (0.53.0, sahibin onayı 14 Aralık 2026): satış ekranında ürün kartına yarım saniye basılı tutmak
(farede sağ tık) küçük bir pencere açar: ürünün durumu ve tek eylem, "Tükendi işaretle" ya da "Satışa aç". Yetki ve yazım
"Tükenen ürünler" penceresininkiyle aynı (`urun.tukendi` ya da `menu.yonet`; `POST /api/sync/products/:id/availability`,
denetim kaydı ve internet yokken giden kutusu); sitenin kapattığını yalnız menü yetkisi olan açar. Uzun basıştan sonra
ürün sepete eklenmez, parmak kayarsa (ızgarayı kaydırma) pencere açılmaz; kısa dokunuş eskisi gibi ekler. Tükenen kartın
düğmeleri kapalı kalır, basışı kartın kabı alır (`src/lib/uzunBasis.ts`, `tests/urun-uzun-bas.test.ts`).

Gönderilmiş kalemde "Bir daha" (0.49.0): kalem penceresinin en üstündeki düğme aynı ürün, boy, seçenek ve notla bir adedi
gönderilmemişlere ekler; fiyatı sunucu bugünkü menüden yeniden hesaplar. Kural `src/lib/bir-daha.ts`'te: ürünsüz satır,
servis kalemi, gizli ya da menüden kalkmış ürün, açık fiyatlı ürün, fiyatı elle girilmiş kalem, boyu değişen ürün ve
seçeneği kalkan, seçimi grubun bugünkü sınırını aşan (en çok adet ya da seçim düştü, grup tek seçimliğe döndü) ya da
zorunlu seçimi eksik kalemde (sonradan bağlanan zorunlu grubun varsayılanı satışta olsa da: sunucu onu sorulmadan
yazardı) düğme yok; tükenen ürün ya da seçenekte kapalı, ipucu nedenini söyler ("Yulaf tükendi"). Seçenek kararı sepetin
`pendingIssue`'su (src/lib/boot.ts): sunucunun reddedeceği satır sepete girip bütün gönderimi takmaz. İkram ve indirim
yinelenmez. Testler `tests/bir-daha.test.ts`, e2e'de telefonda garson.

Arama boşken son eklenenler (0.56.0, sahibin onayı 14 Aralık 2026; araştırma §1 öneri 4, Toast): arama kutusuna dokununca
(ya da "/") kutu boşken altında bu cihazda son eklenen en çok altı ürün tek satır hap düğmelerle çıkar; dokunuş kartla aynı
kuralla ekler ya da seçenek penceresini açar (`productTap`). Liste sepet deposunda (`useCart.recent`, en yeni başta, en çok
sekiz, yineleme yok) tutulur, cihazdan çıkmaz; gizlenen ya da menüden kalkan ürün düşer, tükenen soluk kalır ve "Tükendi"
yazar. Şerit kutunun altında açılan bir karttır (ızgarayı itmez: kapanınca ızgara kaymaz, kutudan çıkan ilk dokunuş
kaybolmaz); açılırken sıra dondurulur, eklenen ürün parmağın altında yer değiştirmez; karta basmak kutunun odağını almaz,
kutu odağı bırakınca şerit kapanır. "Sık kullanılanlar" kategorisi ve en çok satanlar şeridi kalır (`src/lib/sonEklenen.ts`,
`tests/son-eklenenler.test.ts`, taramada `son-eklenenler`).

**Masa adisyon ekranı yeniden** (4 Kasım 2026; araştırma `docs/08-POS-ARASTIRMA.md` §1): sepet bir bakışta okunur
(Gabarito başlık, künye ve durum çipleri; kalemler Gönderilmedi, Barda, Hazır, Teslim ve İptal gruplarında, seçenek
çipleri ve sağa hizalı tutar), kalem işlemleri kalemden tek dokunuşta (ikram, ödenmez, zayi, indirim, taşı, not, iptal;
gönderilmiş kaleme not yeni uç `PUT /orders/:id/items/:itemId/note`, `siparis.al`, bar fişi canlı), tek birincil eylem
mürekkep "Öde · ₺X", gönderilmemiş varken ikincil "Bara gönder (N)", hızlı işlemler (Böl, İndirim, Taşı, Hesap yazdır,
İşlemler), telefonda önce ürünler ve yapışkan sepet çubuğu. Davranış, istekler ve yetki denetimleri aynı; e2e adları
"Öde · ", "Bara gönder (N)", "Sepet: …" ve "Ürün ekle"ye güncellendi. Test `tests/adisyon-ekrani.test.ts`.

**Ödeme alınınca bara** (4 Kasım 2026, operatör: "ödemesi alınınca bar tarafına gitsin"): tezgâh satışında
(`holdsUntilPaid`: kasanın tezgâh siparişi, her servis modunda) "Öde" kalemleri ödeme bekleyen olarak yazar
(`order_items.held`, göç `0018_odeme_bekleyen`; `POST /orders/:id/items` `hold: true`). Bekleyen kalem bar ekranına, çağrı
ekranına ve sipariş sayacına girmez, fiş sesi çalmaz. Adisyon kapanınca (ödeme, yazarkasanın bildirdiği ödeme, ciro dışı
ya da ₺0; `closeOrderRow` → `releaseHeld`) kendiliğinden bara gider: gönderim anı o an (bar süresi ve hazırlama raporu
oradan sayar), hepsi tek yeni fişte. Hesap açık kalırken kalemi seçilerek tamamen ödenen ("Kalem seç", yazarkasada
seçili kalemle sepet) bekleyen satır hemen gider (`releasePaidHeld`). Satır bölünmez: bölmek satır ve adisyon indirimini
yeniden yuvarlar, ödenen adedin yazılı tutarı yeni payını tutmaz (yazarkasa kalanı 1 kuruşla reddeder ya da 0,01 ₺ açık
kalır). Bir kısmı ödenen satır ve tutarla kısmi ödeme hesap kapanınca gider; hesabı kapatan ödemede bekleyenlerin hepsi
tek fişle gider. Ödeme dışı bir işlem (kalem iptali, ikram, kalem taşıma ya da bölme, indirim) ödeme alınmış hesapta
ödenecek bir şey bırakmazsa bekleyenler de tek fişle hemen gider, adisyon açık kalır ("Adisyonu kapat" kapatır, ikinci
fiş çıkmaz; `releaseSettledHeld`). Masaya taşınan ("Masa taşı") ya da masa veya gel-al adisyonuna aktarılan bekleyen kalem bara gider. "Ödemeden
gönder" (`POST /orders/:id/release`, `siparis.al`, denetimde `order.release`) bekleyenleri hemen yollar. Müşteri
vazgeçerse satış onaysız iptal edilir; bekleyen kalem bara hiç gitmediği için fire sayılmaz (`voidAfterSend` yok), bar
iptal sesi duymaz. "Bara gönder" eskisi gibi hemen gönderir. Bar fişinde tahsil edilecek bir şey yoksa "Ödendi"
(`KitchenTicket.paid`): hesap kapanmış (ödenmiş ya da ciro dışı) ya da tamamı ödenmiş, ya da fişin bütün canlı kalemleri
kalemi seçilerek ödenmiş ya da ikram; "Ödemeden gönder" ile gidende yok. Ödeme, iade, iptal, ikram, indirim ve
taşıma bar ekranını hemen tazeler (`kitchen` konusunda `ticket.payment`, zil çalmaz). Siparişler kartı bekleyen
kalemi "barda" saymaz, "Ödeme bekliyor" rozeti gösterir. Testler `tests/odeme-sonrasi-bar.test.ts` (sql.js ile de), e2e
akışı tablette.

**Bar ekranı ızgarası** (4 Kasım 2026, operatör: "daha grid dayalı düzenli"): fişler kabın genişliğine göre 1-5
sütunlu ızgarada, aynı satırdakiler eşit boyda ve düğmeleri dipte hizalı; sayaç şeridi (bekliyor, hazırlanıyor, teslim
bekliyor, geciken; geçerli tanım listesi, ikon kutusu yalnız geniş ekranda, veriye bağlı), fişin üstünde durum çizgisi,
künye ikinci satırda. Davranış ve e2e adları aynı. Test `tests/bar-ekrani.test.ts`.

**Yönetim ve raporlar: kurumsal yüzey** (4 Kasım 2026; araştırma `docs/08-POS-ARASTIRMA.md` §5): kasa ekranları
yumuşak kalır; yönetim ve raporlar küçük köşe (kart, tablo, alan, düğme, segment 6; çip ve rozet 4), gölge yerine 1 px
çizgi, kenar çubuğunda ince ayraç ve etkin öğede 2 px yeşil sol çizgi, zeminsiz tablo başlığı, köşesiz grafik çubuğu.
Belirteçler `src/index.css` `:root`'ta bugünkü değerlerle (`--r-card`, `--r-control`, `--r-btn`, `--r-chip`,
`--r-segment`, `--r-bar`, `--r-track`, `--table-head-bg`, `--shadow-card`), kurumsal değerler `.surface-corporate`
(AdminShell kökü) ve portal için `:root[data-area='admin']`; ortak kit köşeyi belirteçten okur, sayfaların yerel
köşeleri belirtece ya da Tailwind'in kapsamda küçülen köşe değişkenine taşındı. Ayrıntı `DESIGN.md` §4 "Kurumsal
yüzey"; test `tests/design-tokens.test.ts` "köşe ve gölge belirteçleri".

**Kalemle kısmen ödenen satırın bölünmesi** (4 Kasım 2026, inceleme: toplam 51985, ödenen 51984): "Kalem seç"le bir
kısmı ödenen satırın ödenmemiş adetleri iptal, ikram ya da başka adisyona taşımayla ayrılınca kalem indiriminin bölüşü
ortak hesapta (`splitLineDiscount`, `shared/order-calc.ts`; `splitItem` onu çağırır). Ödenmiş adetler kalem bazlı
ödemenin adet paylarındaki indirimi korur (`allocate`, en büyük kalan), ayrılan parça kalanını alır. Kalan adetlerin
hepsi ödenmişse adisyon indiriminin yeni dağılımının yuvarlaması da kapatılır: kalan parçanın indirimi en çok 2 kuruş
kaydırılarak ödenmiş satırların net payı ödenen tutara eşitlenir. Eskiden bölme indirimi yeniden yuvarlıyor, ödenmiş
satırın yeni payı yazılı ödemeyi 1 kuruşla tutmuyordu: adisyon ₺0,01 borçla, seçilecek kalem kalmadan açık kalıyor (gün
sonu alınmıyor) ya da işlem "ödenen yeni toplamı aşıyor" diye reddediliyordu. Ödenmiş adedi olmayan satır eskisi gibi
orantılı bölünür. Tutar indirimi kalan (ödenmiş) adetlere 2 kuruştan fazla binerse bu yuvarlama değildir, fazla ödeme
eskisi gibi reddedilir. Açık kalan: satırda geri verilecek kalem indirimi yoksa (0-3 kuruş) ve ödenecek kalem
kalmamışsa adisyon indiriminin 1-2 kuruşluk yuvarlaması yine fazla ödeme sayılır; kapatmak adisyon düzeyinde bir
yuvarlama alanı ister. Testler `tests/kalem-odeme-bolme.test.ts` (sql.js ile de) ve `tests/order-calc.test.ts`.

**Gün sonu penceresinden gider** (28 Kasım 2026, sahibin isteği: unutulan gider için pencereyi kapatıp Kasa'ya dönmek
gerekiyordu): ayrıntılı gün sonu penceresinin "Kayda geçecekler" bölümünde karoların altında günün kasa hareketleri
(`MovementList`, Kasa sayfasıyla aynı satır: ne, tür, kime, kategori, kim, saat, tutar) ve `kasa.hareket` yetkisi
olana "Harcama ekle" ile "Teslim ekle". Düğmeler şeridin hareket penceresini gün sonu penceresinin üstünde açar: aynı
pencere ve aynı kayıt (`POST /cash/movements`; yetki, denetim kaydı ve açık gün kuralı sunucuda, ikinci yol yok). Gün
sonu penceresi kapanmaz; sayım ve not sayfanın durumunda kalır, kayıttan sonra gün yeniden çekilir ve karolar, beklenen
nakit ve sayım farkı yeni hareketle hesaplanır. Hareket Z'ye ve lafmaliyet gövdesine var olan yoldan girer
(`cashMoves`, `z.cashOut`, `z.handedOver`; sözleşme değişmedi); gün kapandıktan sonra 409 `day_closed`. Kör kasada
ekleme çalışır, pencere ciro ve beklenen nakit göstermez, sunucu özet göndermez (hareketin kendi tutarı Kasa
sayfasındaki gibi görünür). Gün sonu rehberine sayımdan önce "Gün içindeki harcama ve teslimleri girin" adımı (7 adım).
Testler `tests/gun-sonu-gider.test.ts` (sql.js ile de); e2e taramasında `harcama-ekle` durumu (kasiyer ve patron),
akışta kör kasiyerin teslimi ve müdürün sayımdan sonra harcaması, kapanış ve Z.

**Gün sonunda açık adisyonlar** (29 Kasım 2026, sahibin isteği: "açık adisyon var" diyen gün sonu "hepsini kapatmak
istediğine emin misin" diye sorup kapatabilsin): ayrıntılı gün sonu penceresinin başında gün sonunu tutan adisyonlar
(`GET /cash/open-orders`, `kasa.gun`; `closeDay`'in ölçütü: açık günün açık kasa adisyonları): ad (masa, masa no, tür
ve ad), numara, kalem sayısı, ne zamandır açık, garson; tutar ve alınan yalnız rakam görene (kör kasada alan hiç
gelmez). Satıra dokununca adisyon açılır (`state.from = 'gunsonu'`): "Geri" ve ödeme sonrası dönüş `/kasa?gunsonu=1`,
tarayıcının geri tuşunda da pencere yeniden açılır (`src/lib/dayCloseDraft.ts`, yarım saat); sayım, "Sayımı sonra
gireceğim" ve not sayfanın dışında tutulur, kaldığı yerden sürer; yalnız aynı gün ve aynı kişi için (oturum bitince ve
kişi değişince silinir: sonraki kasiyer öncekinin sayımıyla gün sonu alamaz). "Hepsini kapat" onayı: "N açık adisyonu kapatmak
istediğinize emin misiniz?"; boşlar silinir (nedensiz, onaysız iptal: `cancelOrder`'ın boş adisyon kuralı), ürünlüler
için var olan iki yol: **İptal et (varsayılan)** ya da Ödenmez yap (kişi ve neden `OdenmezModal`'la). Varsayılan iptal:
"satış olmadı" demenin dürüst yolu, kişi gerektirmez, iptal raporunda, Z'de ve büyük iptal bildiriminde görünür; ödenmez
her adisyonu tek bir kişinin hesabına yazar, ancak bilerek seçilir. Toplu kapatma ikinci bir yol değildir (`POST
/cash/open-orders/close`): `kasa.gun` ve `siparis.al` doğrudan; ürünlü adisyon varsa `siparis.iptal` ya da
`siparis.odenmez` yetkisi, yoksa yetkili PIN'i hiçbir adisyona dokunmadan bir kez (tek adisyonun iptalinden sıkı: kalemi
giren kişinin 2 dakikalık onaysız penceresi toplu kapatmada PIN'siz geçmez); sonra her adisyon kendi işleminde
`closeOpenCheck` ile yeniden denetlenir ve `cancelOrder` ya da `compOrder` çağrılır (denetim, canlı olay, büyük iptal ve
ikram bildirimi tek tek; bildirim tek adisyonun uçlarıyla aynı kuralla: iptalde denetim kaydı `info` ise gitmez). Liste sürümüyle gider (`updatedAt`): listeden sonra değişen adisyon atlanır (`changed`).
Mağazada (0.101.0) hiç dokunulmamış satış listede ve sayıda yok: sunucu onu `kendiKapanir: true` ile işaretler (`closeDay`'in
ölçütü, `isEmptyOrder`), yalnız böyleleri kaldıysa akış sayımdan başlar. Boş satış birikmesin diye `POST /orders` `reuse` ile
gelen boş tezgâh satışı mağazada sıradaki kasiyerin olur (`openedBy`, `waiterId`); kafede yalnız açan kişinindir.
Toplu kapatmaya girmeyenler "Elle kapatılacaklar"da nedeniyle: sitede ödenmiş online sipariş ve paket platformu siparişi
(kural 7; platformun durumu platformdan), yazarkasada sepeti bekleyen ya da mali fişi kesilmiş (`tamamlandi`, ya da belgeli `hata`: sonucu "ödendi", fiş ya da Z no
yazılı; belgesiz `hata`, yani kesin ret ya da "sepet cihaza ulaşmadı", fiş kesilmemiştir ve toplu kapatmaya girer), ödemesi
kısmen alınmış, oda sayacı çalışan ve başka kişinin son 2 dakikada açtığı ya da ürün eklediği (sunucu kimin hangi
ekranda olduğunu bilmez; telefonunda gönderilmemiş ürün olabilir). Reddedilen atlanır, nedeni döner ("2 adisyon
kapanmadı"), kapananlar kapalı kalır, liste yenilenir; kör kasada ret iletisindeki tutar genel metne iner. Gün sonu yine
sunucuda reddedilir (409 `open_orders`); pencere listeyi yenileyip başına kayar. Rehberin ilk adımı bu yolu söyler.
Uzaktan'ın gün sonu (`gun.sonu`) aynı engeli görür; "Açık adisyon kaldıysa iptal edilsin" kutusu işaretliyse kasa açık
adisyonları önce tek tek iptal eder, biri kalırsa gün sonu alınmaz (UG1, 0.20.0; `docs/UZAKTAN-YONETIM.md`). Testler
`tests/gun-sonu-acik-adisyon.test.ts` (sql.js ile de); e2e taramasında `hepsini-kapat` durumu (kasiyer ve patron), akışta
koyu telefonda patron, telefonda kör kasiyerin müdür PIN'iyle toplu kapatması, gün sonu ve Z'de iptal.

**Gün sonu üç adımda** (30 Kasım 2026, sahibin onayladığı tasarım: "Kasayı say → Devredecek nakit → Günü kapat"): eski
pencerede personel patrona para vermeden önce teslimi yazmak, sonra kalanı saymak zorundaydı; sırayı karıştıran fark ve
yanlış devir görüyordu. Gün sonu penceresi (`src/pages/cash/DayCloseFlow.tsx`, yeni adres yok) adım çubuklu akıştır:
**Adım 0** açık adisyonlar (yalnız varsa; liste ve "Hepsini kapat" aynen, liste boşalmadan "Devam" kapalı). **Adım 1
Kasayı say:** çekmecedeki bütün nakit tek toplamla, "Günü aç" gibi büyük tutar kutusu ve tuş takımı (klavyeyle de);
banknot banknot sayım ayarı açıkken "Banknot banknot say" sayacı toplamı doldurur. Rakam görene canlı "Beklenen nakit"
ve fark (kör kasada yok); fark günün bilinen bir tutarıyla aynıysa (₺1 içinde) altında **"Farkın olası nedeni"** (sahibin
isteği, 7 Aralık 2026: "kasayı kapatırken açık az çıksın"; fark hesabı değişmez, `src/lib/cashCount.ts` `farkIpuclari`):
eksik kart ve yemek kartı bahşişiyle ya da nakit bahşişle aynıysa kasadan çıkan olarak girilmesi (gider değil: "Teslim
ekle", Kime: Başka), nakit eksik ve bir kart/yemek kartı toplamı aynı tutarda fazlaysa (ya da tersi) ödeme türünün yanlış
girildiği ve yetkiliyle düzeltme yolu (Yeniden aç › Ödeme türü yanlış girildi, sonra Alınan ödemeler'den iptal ve doğru
türle yeniden alma); ipucu tuş takımının altında (tuşlar kaymaz), Pavo'nun gizlediği kart satırı kıyaslanmaz; özet
adımında da "Sayıma dön"le (neden istendiyse yalnız "Yeniden say"); günün kasa hareketleri ve "Harcama ekle" / "Teslim ekle"; kart ve yemek kartı tutarları
(isteğe bağlı; Pavo bağlı kasada, sunucu gün kapanınca banka gün sonunu kendiliğinden alacağını söylüyorsa
(`integrations.okc.autoEod`) kart satırı yok, "Kart: Pavo banka gün sonunu kapanınca kendisi alır"; almayacaksa ya da karar
yoksa kart satırı görünür ve "Pavo gün sonunu bu gün kendiliğinden almayacak; cihazdan elle alın ve slibi yazın" ile nedeni
yazar); "Şimdi
sayamıyorum" doğrudan özete gider. **Adım 2 Devredecek nakit:** iki bağlı alan, "Kasada kalan (yarına devreden)" ve
"Teslim edilen nakit"; hangisi yazılırsa öteki sayılandan hesaplanır. Kalan öneri olarak sabahki açılış nakdiyle dolu
gelir (açılış sayılandan büyükse sayılan); çipler "Sabahki kadar", "Teslim yok, hepsi kalsın", "Hepsini teslim et".
Teslim varsa **Kime** zorunlu (patron ve müdür hesapları, Banka, Başka; Kasa'nın Teslim penceresiyle ortak
`RecipientPicker`). **Adım 3 Günü kapat:** özet onaydır (sayılan, teslim edilen nakit ve kime, kasada kalan; rakam
görene teslimden sonraki beklenen ve fark), günün hareketleri tek satırda, not. Büyük farkta neden sunucuda zorunlu
(`askReason`, 422 `close_reason_required`): kör kasiyere "Sayımınız beklenenden farklı; yeniden sayın ya da nedenini
yazın" (tutar ve yön yok), rakam görene "Kasa ₺X eksik; nedenini yazın"; "Yeniden say" adım 1'e döner. Sayımsızda sarı
uyarı ve "Sayımsız kapat". Token kablolu yazarkasada (Tuzla, Beko) "Beko yazarkasadan gün sonu (Z) raporunu alın ve
fotoğrafını Asil yönetim paneli › Kasa raporu'na yükleyin" (AsilPOS cihaza Z komutu göndermez; gün kapandıktan sonra
fotoğraf kartı altındayken "ve fotoğrafını aşağıdaki karttan ekleyin (ya da telefondan Asil yönetim panelinden)"); Pavo'da, yalnız
`autoEod` true iken "Banka gün sonunu Pavo alacak", değilse "Pavo gün sonunu bu gün kendiliğinden almayacak; cihazdan elle
alın ve slibi yazın" ve nedeni. **Adım 4 sonuç:** tek ekran özet (rakam görene net ciro, nakit, kart, kasa farkı; herkese teslim
edilen nakit, kime ve devreden; kör kasiyere sayılan ve "Sayımınız kaydedildi; fark yöneticinin ekranında"), "Teslim
fişini yazdır" (yalnız teslim varken; tarih, Z, teslim eden, kime, tutar, kasada kalan, iki imza satırı;
`src/lib/print.tsx` `TeslimReceipt`, var olan fiş yazıcısı ucuyla), "Z fişini yazdır" (yalnız rakam görene; Pavo ve
fiş yazıcılı kasada gizli, "Z fişi banka gün sonu kâğıdıyla basılacak"), katlı ayrıntılı Z raporu, "Bitti".

Sunucu (`server/routes/cash.ts` `POST /cash/day/close`, yalnız ekleme): gövdeye `handover { amount, recipientUserId?,
recipientName?, description? }`, `askReason`, `approverPin`. Teslim (`addCashMovement`, açıklama yoksa "Gün sonu
teslimi") ve kapanış (`closeDay`) aynı veritabanı işleminde: kapanış reddedilirse (açık adisyon, neden, yetki) teslim de
yazılmaz. `countedCash` kasada kalandır; fark sayılan bütün nakit − teslimden önceki beklenendir, yarının devri kalan.
Teslim yetkisi (`kasa.hareket`) olmayanın teslimi yetkili PIN'iyle. Uzaktan istek teslim taşırsa 400
`handover_not_allowed`. Nedensiz deneme ayrı işlemde denetime (`day.close_attempt`; kör kasiyerde uyarı). Eski istemci ve
uzaktan `askReason` göndermez: davranış eskisi gibi. Teslimde banknot dökümü gitmez (kalanla tutmaz).

**Banknot banknot sayım** ayarı (`banknoteCount`, Yönetim › Ayarlar › Kasa ve gün › Gün sonu ve Z; varsayılan kapalı:
Marina ve Tuzla kendiliğinden kapalı, göç yok): kapalıyken Gün sonu, Vardiya devri (Kasayı devret) ve Kasa föyü yalnız toplam nakit
sorar ("Adet adet" ve "Banknot banknot say" yok; Günü aç zaten toplamdır); sunucu banknot adedi beklemez, gelen adedi
denetlemez ve saklamaz (`checkBanknotes`, `closeCounts`, `recordCount`, `recordShiftCount`). Açıkken bugünkü kural.
Çıkanlar: pencere içindeki hiçbir şeye bağlı olmayan 7 maddelik rehber işaretleri (`DAY_CLOSE_STEPS` basılı rehberin
kaynağı olarak yeni sırayla kalır), "Sayımı sonra gireceğim" kutusu (yerine "Şimdi sayamıyorum"), "Kayda geçecekler"
karoları (özet adım 3'te), Marina'da elle kart slibi, ekrandaki sabit ₺50 fark tonu (alarm eşiği sunucunun ayarı).
Testler `tests/gun-sonu-sade.test.ts` (sql.js ile de), `tests/gun-sonu-gider.test.ts`, `tests/gun-sonu-taslak.test.ts`,
`tests/kasa-foy.test.ts`, `tests/vardiya-sayim.test.ts`; e2e akışlarında sayımsız kapanış, müdürün sayımı, devri,
teslimi ve sonucu; taramada `harcama-ekle` "Kasayı say" adımında.

**Sayımsız günün sayımı Kasa'da, Kasayı devret** (2 Aralık 2026, KT1-PR2; tasarım §5 PR2): gün sayımsız kapandıysa
(gün sonunda "Şimdi sayamıyorum", Uzaktan ya da otomatik gün sonu) Kasa'nın "Bugünün gün sonu alındı" kartı (gün
05:00'ten sonra kapandıysa "Günü aç" kartı) sarı bir kutuda "Sayımı şimdi gir" der. Rapor yetkisi olan föyü Z raporuyla
açar (beklenen ve fark); olmayan (kasiyer, kör kasa) yalnız nakdi toplam tutarla sayar, beklenen ve fark görmez,
kapanışta yazılan slip tutarları kalır. Girilen sayım zinciri tamamlar: sonraki açılışın beklenen tutarı bu sayımdır.
Sunucu (`GET /cash/day` yalnız ekleme: `closedToday.needsCount`, `countDue`; `recordCount`): rapor yetkisi olmayan
ilk föyü yalnız son kapanan güne girer, daha eskisi yetkili onayı ister (sorun 11). **Kasayı devret** (eski adı Vardiya
devri; alt satır "Kasiyer değişirken; gün sonu değil"): sayım toplam tutarla açılır, devralan tek dokunuşlu çiplerden
(seçiliye yeniden basmak kaldırır), PIN alanı yalnız devralan seçilince; devralan yoksa düğme "Ara sayımı kaydet".
Dünden açık kalan günde (05:00'ten sonra) devir yok, sunucu da reddeder (bilinçli kural). Göç yok, panel gövdesi ve
mali hesap değişmedi. Test `tests/kasa-sayim-devret.test.ts`; e2e taramasında `sayimi-simdi-gir`, akışta kör
kasiyerin sayımı ve "Kasayı devret".

**Denetim kaydında dönem, daha eski kayıtlar ve CSV** (21 Aralık 2026): Yönetim › Denetim kaydı açılışta bugünkü gibi
son 300 kaydı gösterir ("Son kayıtlar"); Raporlar'ın dönem seçimiyle (Bugün, Dün, Bu hafta, Geçen hafta, Bu ay, Geçen ay,
Tarih seç; telefonda açılır liste) o takvim günlerinin kayıtları gelir (İstanbul günü, ekrandaki gün başlıklarıyla aynı).
"Daha eski kayıtlar" sonraki 300'ü ekler: `GET /api/admin/audit` isteğe bağlı `before=<zaman>-<kimlik>` imleci alır, sıra
zaman, aynı anda kimlik (ikisi de yeniden eskiye), aynı milisaniyedeki kayıtlar sayfa sınırında atlanmaz ve yinelenmez.
Zaman dizini kimliği bu sırayla taşıdığından parametresiz yanıt ve var olan bütün çağrılar (önem, aralık, `uzaktan=1`)
önceki sorguyla bayt bayt aynı. Arama ve önem sekmeleri yüklenen kayıtlarda çalışır. "CSV indir" `GET /api/admin/audit.csv`
(`from`, `to` ms; `severity`): seçili dönemin (son kayıtlarda yüklenen en eski kayıttan bu ana) ve önemin bütün
kayıtları, eskiden yeniye; sütunlar tarih, önem, işlem, kişi, onaylayan, ileti. Yetki listeyle aynı (`patron.panel` ya da
`ayar.yonet`) ve maskeleme aynı (maliyeti görmeyene platform komisyon oranı yok; `server/delivery/commission.ts`). Başlık,
önem ve işlemin adı şubenin dilinde (ekrandaki adlar, `shared/denetim-eylem.ts`), ileti sunucunun yazdığı gibi (kod adıyla
yazılmış eski ayar kaydı Türkçe adlarla, `shared/settings-labels.ts` `ayarIletisi`). Biçim şubenin: ana para birimli
şubede Excel'in Türkçe ayarı, başka para birimli şubede virgül ayraç ve "2026-12-11 19:20" (`shared/report-csv.ts`;
formül koruması ikisinde de). Dönem en çok 92 gün, satır en çok 50.000: aşılınca dosya kesilmez, 422
`audit_range_too_long` ya da `audit_too_many_rows` (sözlükte, ekranın dilinde). Yalnız okuma: kayda yazım, silme ve
saklama süresi yok, göç yok; AsilPOS Uzaktan ve Ağ ekranının kendi sorgusu değişmedi. Testler
`tests/denetim-kaydi-tarih.test.ts` (sql.js ile de); e2e taramasında `/yonetim/denetim` ve `tarih-sec` durumu.

**Raporlar: Karşılaştır** (26 Aralık 2026, 0.130.0): geçen haftanın aynı günü, önceki dönem ya da geçen yıl; sayfa kapalı
açılır, seçimsiz ekran ve CSV değişmez. `GET /api/reports/kiyas?rapor=&kiyas=&from=&to=` iki dönemi de raporun kendi
fonksiyonuyla okur (`server/services/rapor-kiyas.ts`), satırları eşler, farkı yazar; ekran hesap yapmaz. Tarihler, kesim ve
yüzde `shared/rapor-kiyas.ts`'de: bugünü içeren dönemde kıyas dönemi son gününün aynı saatine kadar (iş gününün başından
geçen süreyle) o andaki hâliyle okunur (`Range.kesim`); ikram, ödenmez, zayi ve indirim
listelerinde kaydın saati olmadığından kıyas gününün tamamı sayılır ve not bunu söyler (`KIYAS_TUM_GUN`); kesimden sonra iptal
edilen kalem ve ödeme kıyasta ne satış ne iptaldir; 29 Şubat 28 Şubat'la; kıyas sıfırsa yüzde yok; iş günü yoksa "Veri
yok". AsilPOS öncesi günler Ciro'da toplamıyla kıyaslanır, satış saati bilinmeyen gün yarım günle kıyaslanmaz; öbür
raporlarda ayrıntı olmadığı söylenir. Kıyas raporun yetkisiyle görünür; Personel ve brüt kâr `rapor.maliyet` ister, komisyon
hiç gitmez. Canlı olayla yenilenmez, en sık 5 dakikada bir. En çok 92
gün (`KIYAS_EN_COK_GUN`; uzunda seçim kapalı, uç 422 `compare_too_long`); iki dönem ayrı turlarda okunur, ilki satırlarına
indirilip bırakılır, arada kasa istek yanıtlar. Uzaktan'da yoktur. CSV'de (Ürünler, Saatlik, Paket
platformları) eski sütunlar yerinde kalır, kıyas ve fark sağa eklenir. Ciro dışı listesinin onaylayanı denetim
kaydından okunur (`compApprovals`): kalemde sütunu yoktur, yeni kayıt satırın kimliğini taşır (`data.itemId`, `itemIds`),
eskisi yalnız tek onaylayana çıkıyorsa, adisyon kaydında kalem sayısı da tutuyorsa yazılır. Testler `tests/rapor-karsilastir.test.ts`,
`tests/rapor-karsilastir-sunucu.test.ts`.

**Kapanan adisyonlarda günler arası ve tutarla arama** (21 Aralık 2026): Siparişler › Kapanan'da rapor yetkilisi
(`rapor.gor`) dönemi seçer: Bugün, Son 7 gün, Son 30 gün (ikisi de bugün dahil, iş günü tarihleriyle) ya da Gün seç (tek
gün, önceki gibi); telefonda açılır liste, daha geniş ekranda segment. Personel bugünkü gibi yalnız bugünü görür, seçim
çizilmez. `GET /api/history/orders` isteğe bağlı `from` ve `to` alır (iş günü tarihleri, ikisi de dahil, birlikte;
from ≤ to ≤ bugün, en çok 31 gün): aralık her istekte `rapor.gor` ister (bugünün tek günü olsa da; yoksa 403), `date`
ile birlikte, tek ucu, ters, bugünü aşan ya da 31 günden uzun aralık 400 (`closed_range_with_date`, `_incomplete`,
`_reversed`, `_future`, `_too_long`; sözlükte, ekranın dilinde). Aramasız aralık aynı SQL imleciyle sayfalanır (zaman,
aynı anda kimlik: aynı milisaniyede kapanan adisyonlar kaybolmaz), aramalı aralık bugünkü bellek süzgeciyle aynı 31 gün
içinde. Yanıtta aralık (`from`, `to`; `date` aralığın son günü) ve satırın iş günü (`day`); kartta gün önde ("Dün · 3 ürün
· kapanış 14:05"). Tutar: sayı biçimindeki arama sözcüğü ("450", "450,00", "450.00", "1.250,00") var olan eşleşmelere
ek olarak satırda gösterilen toplamı (sitede ödenmiş online siparişte sitenin tutarı) kuruşu kuruşuna bulur; "450" 450
numaralı adisyonu da bulmaya devam eder. Ayraçtan sonra üç hane binlik, bir ya da iki hane kesir; şubenin biçimine
bakmaz, yuvarlanmaz (`shared/money.ts` `aramaTutari`). Tek günün listesinde de geçerli. Kör kasada ödeme türleri
bugünkü gibi gizli (rapor yetkilisi kasa rakamını zaten görür, `seesCashNumbers`); maliyet ve kâr bu uçta yok. Aralıksız
yanıt (alanlar, sıra, imleç, sayım) önceki sürümle bayt bayt aynı; sayı biçimindeki sözcükte eski eşleşmeler aynı sırayla
durur, tutar eşleşmesi eklenir. Uzun basışla iptal yalnız Bugün görünümünde; döküm ve "Hesabı yeniden yazdır" değişmedi.
Yalnız okuma, göç ve dizin yok (`orders_day_idx` var); İade ekranının araması değişmedi. Testler
`tests/kapanan-gunler-arasi.test.ts` (sql.js ile de); e2e taramasında `kapanan-son-30-gun` ve `kapanan-gun-sec` durumları.

**Mağaza stokunda biten, eksi ve az kalan süzgeci ve CSV** (21 Aralık 2026): Mağaza kasasının Yönetim › Stok'unda (profil
perakende ve `stok` özelliği; patron ve müdür, `stok.yonet`) liste durum sekmeleriyle süzülür: Tümü, Biten (izlenen ve kalanı
0; hiç hareketi olmayan ürün "biten" sayılmaz), Eksi (kalanı 0'dan küçük), Az kalan (kalanı 0'dan büyük ve sınırdan küçük ya
da eşit). Sınır tam sayı, 1 … 999, varsayılan 3; cihazın tercihidir (`asilpos.pref.stok.esik`), şubeye yazılmaz;
0.103.0'dan beri panelden az kalan eşiği gelen ürün kendi eşiğiyle süzülür (docs/03-ENTEGRASYON.md §4e `azEsigi`). Süzgeç
sunucuda: `GET /api/stock` isteğe bağlı `durum` ve `esik` alır (`shared/stok-listesi.ts`), aramayla birlikte çalışır, sıra
aynı (ad); okuyucunun tam kodu (`tam`) süzgeçten bağımsız, okutulan ürünün geçmişi süzgeçte olmasa da açılır. Süzgeçsiz
yanıt önceki sürümle bayt bayt aynı. "CSV indir" `GET /api/stock/export.csv`: ekrandaki süzgeç ve aramayla bütün liste;
sütunlar ürün, barkod, stok kodu, kalan, son hareket (maliyet, fiyat ve değer yok); başlık ve dosya adı şubenin dilinde
("asilpos-stock-low-stock-3-2026-12-21.csv"), biçim şubenin (Kenya: virgül ayraç, "2026-12-11 19:20"; Türkiye mağazası:
Excel'in Türkçe ayarı), formül koruması ortak yardımcıyla (`shared/report-csv.ts`). En çok 50.000 satır: aşılınca dosya
kesilmez, 422 `stock_too_many_rows` (sözlükte, ekranın dilinde). Kapı listeyle aynı (mağaza kapısı, `stok.yonet`); kafe
kasasında 403 `profil_kapali`. Ekranda arama ve "CSV indir" kartın üstünde tek satır (Denetim kaydındaki gibi; telefonda
düğme yalnız simge, arama kalan yeri alır). İngilizce mağazada "Panelden belgeleri al"ın karşılığı kısaldı ("Get panel
documents"): 320 px telefonda düğme kesiliyordu. Yalnız okuma: göç, panel sözleşmesi, profil ve menü kipi seviyesi, stok
defterine yazım yok; kafe kasası ve AsilPOS Uzaktan değişmedi. Testler `tests/stok-suzgec.test.ts` (sql.js ile de; kafe kilidi
`tests/stok-kafe-*` değişmedi); e2e taramasında `stok-biten`, `stok-az-kalan` durumları ve İngilizce mağazada ekran ve
indirilen dosya (`stokSuzgecIngilizce`).

**Müşteriler'de borcu olanlar ve toplam açık hesap** (21 Aralık 2026): Müşteriler ekranının listesinde (kafe ve mağaza;
ekran `cari.yonet` ister) iki sekme: Tümü (bugünkü liste, son gelen önce, 100 satır) ve Borcu olanlar (bakiyesi sıfırdan
büyük müşteriler, en çok borçlu önce, eşit borçta ada göre Türkçe alfabe sırasıyla; sıfır ve eksi bakiye, yani
müşterinin alacağı, girmez). Arama iki sekmede aynı koşulla (ad ya da telefon). Borcu olanlar sekmesinde borçlu müşteri
sayısı, listenin başında "Toplam açık hesap"; ikisi bütün borçlularındır (aramadan ve satır sınırından bağımsız). Liste
en çok 200 satır (ucun bugünkü üst sınırı): daha çok borçlu varsa altta "En çok borçlu 200 müşteri gösteriliyor" notu,
öbürleri aramayla bulunur. Uç `GET /api/customers` isteğe bağlı `borclu=1` alır (`debtorCustomers`): yanıt
`{ musteriler, ozet: { sayi, toplam } }`; bu parametre `cari.yonet` ister (sipariş alan personel borçlu dökümünü görmez,
403). Kör kasa: `kasa.rakam` yetkisi olmayana (varsayılan kasiyer; rapor yetkisi olsa da) `toplam` alanı hiç gitmez,
ekranda toplam satırı çizilmez; borçlu sayısı ve satır bakiyeleri bugünkü gibi. Parametresiz yanıt (dizi, son gelen
önce; sipariş ekranının müşteri seçicileri) önceki sürümle bayt bayt aynı. Listede uzun müşteri adı kısaltılır, tamamı
ipucunda (`title`). Yalnız okuma: göç, dizin, panel sözleşmesi, bakiye yazımı yok; müşteri kartı, tahsilat penceresi ve
fişler değişmedi. Metinler sözlükte (tr+en, `musteriler.sekme*`, `musteriler.toplamAcikHesap`, `musteriler.borclu.*`).
Testler `tests/borclu-musteriler.test.ts` (sql.js ile de); e2e taramasında `/musteriler` `borcu-olanlar` durumu (patron
toplamı görür, kasiyer görmez).

**Açık hesap tahsilatının fişi ve hesap hareketlerinin dökümü** (21 Aralık 2026): Müşteriler'de tahsilattan sonra kartın
üstünde "Tahsilat alındı" ve alınan tutar, tür, kalan bakiye; yanında "Fiş yazdır" (fiş kendiliğinden basılmaz). Hesap
hareketleri kartında "Yazdır" ekrandaki hareketleri basar. İki yeni bilgi fişi (`src/lib/print.tsx`): `TahsilatFisi`
(işletme başlığı, tarih ve saat, müşteri, tahsil eden, alınan tutar, ödeme türü, varsa işlem kodu satırı, kalan bakiye;
altta "BİLGİ FİŞİDİR · MALİ DEĞERİ YOKTUR", İngilizcede "THIS IS NOT A TAX INVOICE") ve `HesapHareketleriFisi` ("Son N
hareket": ekrandaki satırlar, en yeni üstte, tarih, tür ve tutarla; iptal edilen tahsilat "İptal edildi" işaretiyle ve ters
kaydıyla; altta güncel bakiye). Metinler fişin dilinde (`cevir`/`fisDili`, tr+en; sunucunun Türkçe kalıplı notu İngilizcede
`hareketNotu` ile), tutarlar şubenin para profiliyle. Yeni uç yok: `/cash/collect` yanıtı (`{ ok: true }`) değişmedi; fişin
tutarı, anı, alanı ve kalan bakiyesi tahsilattan sonra yenilenen `GET /api/customers/:id` kaydından (yeni tahsilat satırı
istekten önceki satırların dışında, aynı tür ve tutarla bulunur; istemci para hesabı yapmaz). Başka müşteri açılınca ya da
tahsilat iptal edilince düğme kalkar. Bilerek yok: tarih aralığı seçimi, açılış ve kapanış bakiyesi (ekran son 100 hareketi
gösterir), göç, panel sözleşmesi. Var olan fişler ve altın dosyaları bayt bayt aynı. Testler `tests/tahsilat-fisi.test.ts`
(iki fişin tr ve en altın dosyası `tests/fixtures/tahsilat-fisi.golden.json`, kodlu ve kodsuz, eğitim günü, iptalli döküm;
gerçek sunucuyla tahsilat satırının bulunması ve yinelenen isteğin yeni satır yazmaması; ekran; sql.js ile de),
`tests/fis-bicimi.test.ts` (başlık ve toplam genişliği); e2e'de fiş örnekleri (`e2e/fis.mjs`, 58 ve 80 mm, şilinli ve
İngilizce), taramada `/musteriler` `tahsilat-fisi` durumu ve "Müşteriler: tahsilattan sonra …" akışı (fiş yalnız düğmeyle
basılır, basılan kâğıdın metni).

Açık (12 Aralık 2026): Yemeksepeti ve Getir'in canlı denemesi (anahtar ve test restoranı bekler; Trendyol Go kafede
Canlı), kasada damga (laffogato M2M, Faz 2), kurulum dosyasının kod imzası (imzasız dosyada Windows SmartScreen uyarır;
sahibin kararı). İki şube canlıda çalışıyor; gerçek cihazda bir kez bakılacak kalan denetimler `docs/KALANLAR.md` §1'de.
Ağ yazıcısına doğrudan ESC/POS basım yapıldı (`server/lib/escpos.ts`, ayar `receiptDirect`; yazıcıya ulaşılamazsa
tarayıcıdan basılır), USB yazıcı Windows'un varsayılan yazıcısından önizlemesiz basar (`docs/05-KASA-BILGISAYARI.md`).

## 5. Diğer repolarda gereken işler (ayrı PR, kullanıcı onayıyla)

Durum 12 Aralık 2026: tablodaki işlerin damga dışında hepsi birleşti; sonraki sözleşmelerin (§4b ve sonrası) güncel
durum tablosu `docs/03-ENTEGRASYON.md` §6'da, burada yinelenmez. Sözleşme ve açılış sırası `docs/03-ENTEGRASYON.md` §6 ve §8. Bağlantıların hepsi varsayılan
kapalıdır: anahtar, `.env` ve lafmaliyet'teki geçiş günü yokken hiçbiri çalışmaz.

| Repo | İş | Neden | Durum |
| --- | --- | --- | --- |
| lafmaliyet | İmzalı `POST /api/pos/gun` ucu: günlük satış satırları + Z alanları + ikram; `pos_daily_sales`, Kasa raporunda "AsilPOS'tan doldur" | Elle Z ve aylık liste girişini bitirir; sözleşme `docs/03-ENTEGRASYON.md` §4 | Birleşti (lafmaliyet#34, #36); durum, onarım ve geçiş günü B07 (#44), günlük satışlar aylık modele B08 (#46); kasa uzlaşması, komisyon ve ikram, ModPOS metinleri B09-B11 (#49, #51, #54) |
| lafmaliyet | İmzalı `GET /api/panel/pos/urunler`: ürün, boy, reçete maliyeti | Patron panelinde ürün kârlılığı (yalnız `rapor.maliyet` yetkisi) | Birleşti (#34); AsilPOS günde bir, gün sonunda çeker (L2) |
| laffogato | Ayrı anahtarlı `/api/pos/*` (ortak `KARAOKE_SYNC_SECRET` yerine): RiosenBeq/laffogato#263 | Kafedeki makineye panel anahtarı koymamak, ayrı döndürülebilir anahtar | Birleşti (d1de10f) |
| laffogato | Online sipariş için ucuz "değişti mi" sinyali: `GET /api/pos/orders/version` (#263) | 5 dk sorgu sınırı varken siparişi saniyesinde görmek | Birleşti (#263) |
| laffogato | Bugünün karaoke rezervasyonları AsilPOS'a (F1; AsilPOS L4) | Sitede rezerve oda kasada boş görünmesin, ödenmiş saat yeniden ücretlenmesin | Birleşti (laffogato#264 cc0e40a, #265); AsilPOS tarafı L4 (`docs/03-ENTEGRASYON.md` §2.4) |
| laffogato | Kasada damga (M2M) | Uygulama üyesine kasada damga vermek | Faz 2 |

## 6. Riskler

| Risk | Önlem |
| --- | --- |
| Neon kotası (site) | Menü ucu (CDN) gün açıkken 15 dakikada bir, gece hiç; imzalı uçlar en sık 5 dakikada bir ya da elle; sipariş sürüm sinyali veritabanına gitmez; `LAFFOGATO_URL` yoksa hiç istek yok (`docs/03-ENTEGRASYON.md` §2, §5) |
| Ortak anahtarın kafe makinesinde durması | Opsiyonel; `.env`'de, dosya izinleri 600; site ucu ayrı, döndürülebilir anahtarla (laffogato#263, birleşti) |
| Mali mevzuat | Adisyon "mali değeri yoktur" bilgi fişi; mali fiş ÖKC'den (TokenX Connect bağlantısı, `docs/04-YAZARKASA.md`) |
| Tek makine arızası | Günlük otomatik SQLite yedeği; kurulum kılavuzunda yedeğin başka diske/buluta kopyası |
| Online siparişin çift sayımı | `extPaid` siparişler tahsil edilmez, lafmaliyet satış listesine girmez |
