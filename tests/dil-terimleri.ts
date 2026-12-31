/**
 * İngilizce metinde özgün adıyla kalan Türkçe terimler: yazarkasanın kendi menüsündeki ve ekranındaki adlar (kişi cihazda bu
 * yazıyı arar) ve resmî belge adları (docs/10-DIL.md). Testler bunların dışında Türkçe harf kabul etmez
 */
export const OZGUN_TERIMLER = [
  'Menü › Ayarlar › Harici Cihaz Modu',
  'Ayarlar › Çevresel Donanımlar › Network Ayarları',
  'Terminal Ayarları › Seri Numarası',
  'TokenX Connect Uygulaması (Kablolu)',
  'Satış Uygulamaları',
  'Sepet ödemesini hemen al',
  'Sepet bekleniyor',
  'Network Ayarları',
  'mali fiş',
  'bilgi fişi',
  'yemek kartı ödeme belgesi',
  'e-Arşiv',
];

/** Metnin özgün terimler çıkarılmış hâli: kalanında Türkçe harf çeviri eksiğidir */
export const terimsiz = (metin: string): string => OZGUN_TERIMLER.reduce((s, terim) => s.replaceAll(terim, ''), metin);
