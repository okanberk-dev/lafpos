import type { DilAnahtari } from '@shared/dil';

/**
 * Asil yönetim panelinin fiyat yanıtında yazdığı ve Uzaktan'ın olduğu gibi gösterdiği (Geçmiş'e de yazdığı) cümleler: metin
 * bu deponun kaynağında yoktur, panelin yazdığı biçimiyle burada durur (panel deposunda src/lib/site-menu/push.ts,
 * src/lib/prices/branch.ts, src/lib/asilpos/uzaktan-fiyat.ts ve src/server/asilpos/uzaktan-fiyat.ts, 26 Aralık 2026; ad,
 * tutar, adres ve anahtar adı örnektir). tests/yonetim-dil-ks37.test.ts kaynak denetiminden yalnız bu anahtarları ayırır,
 * tests/uzaktan-ingilizce.test.ts her cümleyi İngilizcede dener. Panel cümlesini değiştirirse eski kayıt için eskisi de kalır.
 * Sitenin kendi iletisi ("Site kabul etmedi: …") cümlenin içinde yazıldığı gibi kalır
 */
export const PANELIN_CUMLELERI = {
  // Önceki sürümün yazdığı satır: güncellenen kasanın denetim kaydında ve giden kutusunda durur, bu sürüm artık yazmaz
  'sunucu.panel.yanitYok': 'HTTP 503 (maintenance): Asil yönetim paneli şu an yanıt vermiyor (bakım ya da sunucu hatası)',
  'sunucu.uzaktanSonuc.fiyatYarimNeden': 'M fiyatı yazıldı, L yazılamadı: Siteye ulaşılamadı; fiyat değişmedi. Tekrar dene.',
  'sunucu.fiyatSatiri.iptalDonus': 'Fiyat iptali: Sahil · Kikoy: 7 Aralık 05:00’ten bekleyen ana şubenin fiyatına dönüş iptal edildi',
  'sunucu.panelFiyat.degistiYuklendi': 'Bu ürün sitede bu arada değişti (sitede şimdi 135 ₺); fiyat değişmedi. Sitenin güncel değeri panele yüklendi: bakıp yeniden dene.',
  'sunucu.panelFiyat.degistiOkunuyor': 'Bu ürün sitede bu arada değişti; fiyat değişmedi. Panel siteyi yeniden okuyor: birazdan bakıp yeniden dene.',
  'sunucu.panelFiyat.paneldeDegisti': 'Fiyat panelde bu arada değişti; güncel fiyata bakıp yeniden deneyin',
  'sunucu.panelFiyat.siteYok': 'Siteye ulaşılamadı; fiyat değişmedi. Tekrar dene.',
  'sunucu.panelFiyat.siteYokKod': 'Siteye ulaşılamadı (HTTP 500); fiyat değişmedi. Tekrar dene.',
  'sunucu.panelFiyat.zamanAsimi': 'Siteye ulaşılamadı; değişiklik sitede yapılmış olabilir, panelde fiyat değişmedi. Site menüsünde kontrol et; panel siteyi hemen yeniden okuyor.',
  'sunucu.panelFiyat.siteKapali': 'Sitede bağlantı kapalı ya da veritabanı okunamadı; fiyat değişmedi. Tekrar dene.',
  'sunucu.panelFiyat.sitedeYok': 'Bu ürünün bağlı olduğu kalem sitede yok; bağlantıyı kaldır ya da yeniden bağla.',
  'sunucu.panelFiyat.lYok': 'Bu ürünün site bağlantısı kopuk: kalemin sitede L fiyatı yok; fiyat değişmedi. Bağlantıyı kaldır ya da ürünü kalemin M (tek) fiyatına bağla.',
  'sunucu.panelFiyat.lYokOnce': 'Bu ürünün site bağlantısı kopuk: kalemin sitede L fiyatı yok. Önce bağlantıyı kaldır ya da ürünü kalemin M (tek) fiyatına bağla.',
  'sunucu.panelFiyat.ustSinir': 'Fiyat sitenin üst sınırını (100.000 ₺) aşıyor',
  'sunucu.panelFiyat.ucYok': 'Sitede panel menü ucu yok (ornek.com güncel değil); fiyat değişmedi.',
  'sunucu.panelFiyat.kurulmamis': 'Site bağlantısı kurulmamış (ORNEK_ANAHTAR); siteye bağlı ürünün fiyatı ve menü durumu değiştirilemez, fiyat değişmedi. Bağlantıyı kaldır ya da anahtarı ekle.',
  'sunucu.panelFiyat.imza': 'Site isteği reddetti (imza: iki projedeki ORNEK_ANAHTAR aynı mı, sunucu saatleri doğru mu?); fiyat değişmedi.',
  'sunucu.panelFiyat.cokBuyuk': 'Site isteği çok büyük buldu; fiyat değişmedi.',
  'sunucu.panelFiyat.tamamlanamadi': 'İşlem tamamlanamadı',
  'sunucu.panelFiyat.siteRed': 'Site kabul etmedi: Bu kategoriye yazılamaz; fiyat değişmedi.',
  'sunucu.panelFiyat.siteDeger': "Site değeri kabul etmedi (M fiyatı 0'dan büyük, kuruşu tam ve sitenin üst sınırının altında olmalı); fiyat değişmedi.",
  'sunucu.panelFiyat.siteDegerKod': 'Site değeri kabul etmedi (priceMinorXl); fiyat değişmedi.',
  'sunucu.panelFiyat.sabitlendi': "Siteye ulaşılamadı; fiyat değişmedi. Tekrar dene. (Liman, İskele bugünkü fiyatında sabitlendi; fiyatı değişmedi, Fiyatlar › Sabitleme'den geri alınabilir)",
  'sunucu.panelFiyat.sabitlendiKesik': 'Siteye ulaşılamadı; fiyat değişmedi. Tekrar dene. (Liman, İskele bugünkü fiyatında sabitlendi',
} satisfies Partial<Record<DilAnahtari, string>>;
