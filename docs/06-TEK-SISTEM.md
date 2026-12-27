# Karar: tek sistem, iki yüz (26 Ekim 2026)

**Soru (operatör):** Ürün yüklemek ve kasa için iki ayrı sistem mi olmalı, tek sistem mi? NarPOS, robotPOS ve yurt
dışındaki muadillerine bakıp hangisi daha iyiyse onu yap.

## Bakılanlar

| Sistem | Ne gördük | Kaynak |
|---|---|---|
| ModPOS Integra | Tek hesap ve tek veri üstünde ayrı yüzler: web paneli (ürünler, varyantlar, stok, faturalar, masa, cihazlar, çalışanlar ve pozisyonlar, raporlar, entegrasyonlar), patron uygulaması ve kasa/POS cihaz uygulaması. Ürün panelde yüklenir, cihaza kendiliğinden iner | Panel ve patron uygulaması bizzat incelendi (`docs/01-ANALIZ.md` §1) |
| NarPOS | Adisyon, ödeme, muhasebe, garson el terminali, mutfak ekranı, kiosk ve yazarkasa entegrasyonu tek pakette; "parçalı yapıyı birleştirdik" | [Para dergisi](https://www.paradergi.com.tr/girisimcilik/2026/02/03/restoran-ekonomisinde-140-milyon-tllik-tasarruf-sagladi), [KobiTime](https://kobitime.com/narpos/) (firma anlatımı) |
| robotPOS | Bulut arka ofis ve POS; kaynakla doğrulanamadı | Arama sonuç vermedi |
| Lightspeed Restaurant | Arka ofiste menü, rapor, çok şube; POS internet giderken de çalışır | [Lightspeed](https://www.lightspeedhq.com/referrals/explore-lightspeed-restaurant) (firma anlatımı) |
| Toast, Square | Web arka ofis (Toast Web, Square Dashboard) ve kasa uygulaması aynı hesapta | Genel bilgi; resmi belgeyle ayrıca doğrulanmadı |

Hepsinde ortak olan **tek veri, iki yüz**: ürün, fiyat ve rapor için web arka ofis; tezgâhta kasa ekranı.
Verisi ayrı iki sistem (ürünü bir yerde yükleyip kasaya elle aktarmak) hiçbirinde yok; çift giriş ve
"kasadaki fiyat başka, sitedeki başka" hatası doğurur.

## AsilPOS'un kararı

1. **AsilPOS tek sistemdir, iki yüzü vardır.** Aynı sunucu ve veritabanı:
   - **Kasa:** kasa bilgisayarında Chrome kiosk (`docs/05-KASA-BILGISAYARI.md`), tezgâh tableti, garson
     telefonu, bar ekranı. Masalar, adisyon, ödeme, yazarkasa, kasa ve gün sonu.
   - **Yönetim:** AsilPOS Pano görünümünde (`DESIGN.md`), herhangi bir tarayıcıdan: ürünler, roller ve personel, masa
     planı, ödeme türleri, yazarkasa, bağlantılar, raporlar, denetim kaydı.
   Hangi yüzü kimin gördüğünü **rol ve yetki** belirler (Yönetim › Roller ve yetkiler); kasiyer yönetimi
   görmez, adresle girse de sunucu reddeder.
2. **Ürünün ana kaydı kasada değil, yönetim panelindedir.** 26 Ekim'in kararında bu, laffogato'nun yönetim paneliydi: site,
   uygulama ve kasa aynı menüyü okur; ad, fiyat, boy, KDV, fotoğraf orada değişir. 29 Kasım 2026 kararıyla şubenin
   **menü kipi** vardır (0.4.0, 1 Aralık 2026; `shared/panel-menu.ts`; `docs/03-ENTEGRASYON.md` §4e, §4f): `site` bu
   maddedeki gibi, `karma` siteye bağlı olmayan ürünleri Asil yönetim panelinden de alır, `panel` ürünü, adı, fiyatı ve
   KDV'yi yalnız Asil yönetim panelinden alır.
   AsilPOS site menüsünü kendisi çeker (gün açıkken 15 dakikada bir, ETag ile; arada sitenin değişiklik işaretiyle;
   `.env`'de `LAFFOGATO_URL` yoksa hiç). Otomatik senkron değişikliği doğrudan uygular ve denetim kaydına yazar;
   yalnız elle "Siteyle eşitle" uygulamadan önce önizler. Kasaya özgü alanları (istasyon, kısa ad, porsiyon, seçenek grubu,
   sık kullanılan) AsilPOS tutar. Siteye bağlı kasada Yönetim › Ürünler'deki **"Sitede ürün ekle"** laffogato panelinin yeni
   ürün sayfasını açar.
3. **Karaoke odasını site satar:** rezervasyon sitede (`/karaoke` ve uygulama) alınır ve çoğunlukla orada ödenir.
   AsilPOS bugünün rezervasyonlarını okur, oda sayacını rezervasyona bağlar, sitede ödenen saati yeniden almaz; kasada
   yalnız bloğu aşan süre ve köşkte ödenecek rezervasyonun tutarı alınır (`docs/03-ENTEGRASYON.md` §2.4). Odaya
   AsilPOS'ta yerel rezervasyon yazılmaz. **Yalnız kasada çalınan hizmetler** (odanın saatlik ücreti, etkinlik ücreti)
   AsilPOS'ta "yerel ürün"dür; laffogato'nun menüsüne girmez.
4. **Maliyet, reçete, stok ve muhasebenin kaynağı lafmaliyet'tir.** AsilPOS gün sonunu oraya gönderir,
   maliyeti oradan günde bir okur (`docs/03-ENTEGRASYON.md` §4); kopyalamaz. AsilPOS'taki `products.cost`
   yalnız gösterim için önbellektir (lafmaliyet'te olmayan ürününki boşalır); hangi günün hesaplara girdiğine de
   lafmaliyet'in "AsilPOS'a geçiş günü" karar verir, AsilPOS kendi tarihini tutmaz.
5. **Neden bulut değil kafedeki bilgisayar:** internet giderken de satış sürmeli (ModPOS ve Lightspeed'in
   çevrimdışı çalışma gereği). Patronun dışarıdan erişimi Tailscale ve AsilPOS Uzaktan ile: Uzaktan'da rakamlar ve
   adisyonlar salt okunur (`docs/07-UZAKTAN-ERISIM.md`); personel, Tükendi, kasa ürünü ve gün sonu gibi işlemler kasaya
   gönderilir ve kasada uygulanır (`docs/UZAKTAN-YONETIM.md`).

## Sonuçları

- Ürün yüklemek için ayrı bir "AsilPOS ürün paneli" yapılmadı; yerel ürün yalnız hizmetler için.
- laffogato'da şema değişikliği gerekmedi: imzalı `GET /api/panel/menu` menüdeki ve menü dışındaki her
  kalemi zaten veriyor; AsilPOS bağlantısı için ayrı imza anahtarı ve sipariş sürüm sinyali laffogato#263'te.
- lafmaliyet'te AsilPOS'un gün sonunu alan uç ve ürün maliyeti ucu lafmaliyet#34'te.
