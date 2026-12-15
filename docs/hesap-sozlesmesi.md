# Hesap sözleşmesi: AsilPOS ve Asil yönetim paneli

Bu belge iki depoda bayt bayt aynıdır: AsilPOS `docs/hesap-sozlesmesi.md` ile lafmaliyet `docs/hesap-sozlesmesi.md`.
Her depodaki bir test belgenin SHA-256 özetini sabitler (AsilPOS `tests/hesap-sozlesmesi.test.ts`, lafmaliyet
`tests/hesap-sozlesmesi.test.ts`); belge değişince iki kopya ve iki test aynı PR serisinde güncellenir.

Belge yalnız formülleri, yuvarlamayı ve formüllerin hangi gövde alanına bağlandığını tanımlar. Gün sonu gövdesinin
(`POST /api/pos/gun`, sürüm 1) alan tanımı burada değil, AsilPOS `docs/03-ENTEGRASYON.md` §4 ve lafmaliyet
`docs/ASILPOS.md`'dedir.

## 1. Birimler

- Para AsilPOS'ta tam sayı kuruştur; hesap yalnız `shared/order-calc.ts` ve `shared/money.ts` ile yapılır.
- Gün sonu gövdesinde tutarlar şubenin para biriminin ana birimidir. Birim gövdenin `currency` alanıdır (ISO 4217);
  alan yoksa TRY'dir. TRY'de tutarlar TL'dir, iki ondalık (`toTL`). lafmaliyet TL saklar ve iki ondalığa yuvarlar
  (`kurus`, bkz. §12). TRY'de ekranda iki ondalık gösterilir. Kesri olmayan birimde (KES) tutarlar gövdede ve ekranda
  tam sayıdır; yalnız KDV dökümünün vergi tutarı (`z.vat[].vat`) iki ondalıktır.
- Saat dilimi Europe/Istanbul.
- Fiyatlar KDV dahildir. KDV oranı satış anında kaleme dondurulur; ürünün oranı sonradan değişse de eski kalem
  değişmez.
- Liste fiyatı, kaleme dondurulan birim fiyattır: mutlu saat indirimi bu fiyata işlenmiştir ve indirim sayılmaz.

## 2. İş günü

- İş günü gün açılışından Z'ye kadar sürer. Adisyon açıldığı iş gününe aittir.
- Gövdenin anahtarı (`sube`, `date`). Aynı tarihe tek Z gider (`z.zNo`); başka Z no ile gelen gövde `z_conflict`
  olur.
- Kurulum (eğitim) modunda kapanan gün hiç gönderilmez.
- Kapanan gün yalnız gerekçeyle yeniden açılır; aynı tarih ve Z no ile, artan `revision` ve `correction.reason`
  ile yeniden gönderilir.

## 3. Satır durumları

| Durum | Ciroya girer | Liste değerine girer | Tüketim (malzeme) |
| --- | --- | --- | --- |
| Satıldı | evet, `net` ile | evet | evet |
| İkram | hayır | evet | evet |
| Ödenmez | hayır | evet | evet |
| Zayi | hayır | hayır | evet |
| Hazırlanmadan iptal | hayır | hayır | hayır |
| Hazırlandıktan sonra iptal | hayır | hayır | evet (zayi sayılır) |

- Hazırlanmış sayılmak için kalemin bar ya da mutfak ekranında başlamış (`startedAt`) ya da hazır (`readyAt`)
  olması gerekir. "Bara gönderildi" (`voidAfterSend`) hazırlandı demek değildir.
- Ödenmezin kişisi gövdeye girmez; yalnız türü gider (`personKind`: personel, musteri, patron).

## 4. İndirim ve net

- Satır indirimi önce satıra uygulanır, satırın tutarını aşamaz.
- Adisyon indirimi satılan satırlara, satır indiriminden sonraki tutarları oranında dağıtılır. Kuruş artığı en
  büyük kalana gider (`money.ts` `allocate`); lafmaliyet de aynı kuralı kullanır.
- Satırın `net`'i = liste − indirim payı. Yalnız satılan satırda vardır; öteki durumlarda 0'dır.
- Gövdede `lines[].gross` satırın liste değeri (indirim öncesi), `lines[].revenue` net'idir.

## 5. Gün toplamları

| Toplam | Formül | Gövde alanı |
| --- | --- | --- |
| Liste değeri | Σ liste (satılan + ikram + ödenmez; servis ücreti dahil) | `z.listValue` |
| İndirim | Σ indirim payı | `z.discounts` |
| İkram | Σ liste (ikram) | `z.ikramTotal` |
| Ödenmez | Σ liste (ödenmez) | `z.odenmezTotal` |
| Zayi | Σ liste (zayi) | `z.zayiTotal` |
| Ciro dışı | ikram + ödenmez | `z.ikramTotal + z.odenmezTotal` |
| Ciro (KDV dahil) | liste değeri − indirim − ciro dışı | `z.zTotal` |

- Ciro = Σ `lines[].revenue` = Σ ödeme (bahşiş hariç).
- AsilPOS'un `z.offRevenue`'su zayiyi de içerir: `offRevenue = ikramTotal + odenmezTotal + zayiTotal`.
- Ödeme kırılımı: `z.cash + z.card + z.mealCard + z.online + z.other = z.zTotal`.
- Mobil para (M-Pesa) yeni Z alanı açmaz: `z.other`'ın içindedir, ödeme satırı `zField: other`, `kind: mobil` ile gider.
- Online ödenmiş sipariş kasada tahsil edilmez ve satış listesine girmez.
- Önceki gün iadesi (mağaza kasası, KP-17a): önceki bir iş gününün fişinden yapılan iade ayrı belgedir, iadenin
  yapıldığı günün gövdesinde `iadeler` bloğuyla gider (`iadeler.total`, yol başına `iadeler.payments[]`, oran ve kod
  başına `iadeler.vat[]`, belgeler `iadeler.docs[]`). Ciro alanlarına (`z.*`, `lines[]`, `payments[]`, `vat[]`) girmez:
  asıl günün cirosu ve gövdesi değişmez, iade günü cirosu iadeden etkilenmez. Net ciro isteyen taraf
  `z.zTotal − iadeler.total` hesaplar. Tutarlar pozitiftir; blok yalnız iadesi olan günde vardır.

## 6. KDV

- Oran başına: matrah = round(Σnet_oran × 100 / (100 + oran)), KDV = Σnet_oran − matrah.
- AsilPOS KDV'yi adisyon başına yuvarlar (mali fişle aynı); gün toplamında oran başına kuruş farkı çıkabilir.
  **Günün KDV'si AsilPOS'un dökümüdür** (`z.vat[]`: oran, matrah, KDV); lafmaliyet onu yeniden hesaplamaz.
- Vergi kodlu şubede döküm oran ve kod başınadır (satırda kod); aynı orandaki iki kod ayrı satırdır. Oranı şubenin
  kodlarında olmayan satır (profilden önce açılmış ürün) kodsuzdur ve oranın satırı olarak okunur. Türkiye'de alan yoktur.
- Ayın KDV'si ve KDV hariç cirosu günlerin toplamıdır. Ay düzeyinde yeniden yuvarlamak kuruş farkı verebilir:
  Marina Kasım 2026'da günlerin toplamı 30.576,15, ay cirosunun tek seferde yuvarlanması 30.576,14'tür. Esas olan
  günlerin toplamıdır.
- ModPOS günlerinde KDV dökümü yoksa ciro günün tek oranıyla (%10) bölünür, aynı formülle.
- Türkiye dışındaki şubede KDV dökümü olmayan gün ülkenin standart oranıyla hesaplanır (Kenya %16), aynı formülle.

## 7. Fiş sayısı

- `z.receipts`: kapanmış ve tutarı 0'dan büyük adisyon. Tamamı iptal edilen ve 0 tutarla kapanan (tamamı ikram,
  ödenmez, zayi ya da %100 indirim) adisyon sayılmaz.
- Bu, adisyon sayısıdır; mali fiş sayısı değildir.

## 8. Z numaraları

- `z.zNo`: AsilPOS'un Z serisi (ModPOS günlerinde ModPOS'un Z'si, ör. "Z-2026-010").
- `z.okcZNo`: yazarkasanın (Pavo) mali Z'si. İki alan ayrıdır; lafmaliyet'te `z_no` ve `okc_z_no`.

## 9. Kasa

- Beklenen = açılış + nakit satış + nakitle cari tahsilatı + giren − harcama − gün içi teslim − önceki gün nakit
  iadesi (`iadeler.cash`; yalnız mağaza kasasında, iade varken). `z.cashIn` nakit iadeyi içermez.
- Fark = sayılan − beklenen.
- Devir = sayılan − gün sonu teslim. AsilPOS'ta gün sonu teslim yoktur (teslim gün içinde yazılır), devir sayılandır.
- Ertesi günün beklenen açılışı önceki gerçek günün devridir. lafmaliyet devri düzelttiyse ertesi açılışta o
  kullanılır (`nextOpening`); ulaşılamazsa yerel zincir geçerlidir. Açılış beklenenden en az 1 TL farklıysa neden
  zorunludur (`z.openingDiff`, `z.openingReason`).

## 10. Banka POS komisyonu

- Tek fonksiyon, iki sayfa (Satışlar ve Gelir-gider): komisyon = Σ şube (kart tutarı × şubenin POS oranı).
- Kart tutarı yemek kartını içermez: AsilPOS günlerinde `z.card`, ModPOS günlerinde kasa raporunun kartı.
- Satırlara ciro payıyla dağıtılır: satırın payı = komisyon × satır cirosu ÷ Σ satır cirosu.
- Süren ayda pencere farklıdır: Satışlar komisyonu satış listesinin günleri için sayar (o günlerin kasa kartı), Gelir-gider ayın bugüne kadarki bütün kasa raporlarıyla; liste kasa raporlarına yetişince iki tutar aynı olur.
- Marina Kasım 2026: 24.774,25 × %2 = 495,49.

## 11. Tutarlılık

- AsilPOS günü: Σ `lines[].revenue` = `z.zTotal`. İndirim satırlardan bir daha düşülmez.
- ModPOS günü: ModPOS ürün listesi indirimden öncedir; Σ liste − indirim = Z.
- Hiçbir kalem iki kez sayılmaz: "Tümü" şubelerin toplamı ve işletme geneli kalemlerin bir kez toplamıdır.

## 12. Yuvarlama yeri

- Panelde para yuvarlamasının tek yeri `src/lib/money.ts`'tir (kasada tam sayı kuruş: `shared/money.ts`). Yeni yerel
  yuvarlama yardımcısı yazılmaz; `tests/para-yuvarlama-yasagi.test.ts` bunu denetler.
- Birim kuruştur (2 ondalık). Yarım kuruş sıfırdan uzağa yuvarlanır: 1,005 → 1,01; −0,125 → −0,13 (bordro, GİB hesabı
  ve tablo programlarının ROUND'uyla aynı). −0 her zaman 0'dır.
- Kayan nokta artığı yarım kuruşu aşağı düşürmesin diye kuruş cinsinden `max(1e-6, |v| × 100 × 1e-14)` tolerans eklenir
  (işaret yönünde). 1 milyon TL'ye dek bu 1e-6'dır ve bordronun r2'siyle aynıdır; büyük tutarlarda göreli terim
  devreye girer.
- Kural ay bazlı **hesap kuralı sürümüyle** yürürlüğe girer; kapanmış ayların rakamı kapanıştaki kuralla kalır. Sürüm 1
  (bugünkü ve kapanmış aylar): motorun kart komisyonu (kasa kartı × şubenin oranı), bordronun yasal ara yuvarlama noktaları ve
  cari bakiye eşiği `money.ts`'ten yuvarlanır; kartsız ay POS komisyonu (ciro × Ayarlar'daki oran × şubenin banka kartı payı)
  ve Gelir-gider'in öteki hesaplanan hücreleri yuvarlanmaz, kasadan gelen pay 4 ondalıkla saklanıp o payla çarpılır: kapanmış
  aylar ve beyan edilmiş rakamlar bu tutarlara bağlıdır, bu davranış silinmez.
- Sürüm 2 (tek kuruş politikası, EX1 PR 9): motorun ürettiği çıktı tutarı kuruşa yuvarlanır: Gelir-gider hücresinin hesaplanan
  değeri, şube-ay POS komisyonu (kartsız ay dahil), ciro KDV hariç ve KDV ayrımı (KDV = ciro − net, her iki yolda). Elle girilen
  değer olduğu gibi kalır. Toplamlar (bölüm, gider, kâr, "Tümü" komisyonu) yuvarlanmış tutarlardan tamsayı kuruşta alınır
  (`sumKurus`): satırların toplamı toplama, bölümlerin toplamı kâra tam eşittir ve "Tümü" şubelerin kuruşlarının toplamıdır.
  Bir tutarı paylara bölmek en büyük kalan yöntemiyledir (`dagit`; §4'teki `allocate` ile aynı kural), payların toplamı
  toplama eşittir: Satışlar'ın kartsız ay komisyonu Gelir-gider'in tutarını satırlara ciro payıyla böler, iki sayfa aynı
  tutarı gösterir. Kasadan türeyen paylar tutarlardan türetilir (Σ banka kartı ÷ Σ ciro); 4 ondalık yalnız gösterimdedir,
  elle yazılan oran olduğu gibi kalır.
- Yuvarlanmayan yerler (her sürümde): ara hesaplar (stok, FIFO, ürün maliyeti, devir zinciri, maliyet oranı), oranlar ve paylar
  (yalnız gösterimde yuvarlanır) ve elle girilmiş değer.
- Paraşüt UBL ve e-fatura dosyaları kapsam dışıdır: dış sistemin hesabıyla eşleşmek zorundadır.
- Düz `Math.round` kopyaları sırayla `money.ts`'e taşınır. Rakamı değiştirebilecek her taşıma ay bazlı hesap kuralı
  sürümüyle yürürlüğe girer; kapanmış ayların rakamı kapanıştaki kuralla kalır.
