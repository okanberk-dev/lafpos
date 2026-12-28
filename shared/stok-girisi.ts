/**
 * Kasadan mal girişi (ST1-4k, 4 Aralık 2026): kasa sunucusu (server/sync/stok-girisi.ts) ile arayüzün
 * (src/pages/admin/MalGirisiAdmin.tsx) ortak türleri, sınırları ve metinleri. Sözleşme Asil yönetim panelinin
 * docs/ASILPOS.md › "Kasadan mal girişi (ST1-4b)"; kasada docs/03-ENTEGRASYON.md §4.14.
 *
 * Faturası panele gelmeyen şubede yetkili personel (`stok.yonet`) teslim aldığı malı malzeme ve miktarla panelin stok
 * defterine yazar. Tutar yok: panel girişi son alış fiyatıyla değerler. Panel bağlantısı olmayan kasada ekran görünmez.
 */

/** Panelin malzeme listesinin bir satırı: ilk birim sayım birimi (KG, LT…), sonra malzemenin kendi birimi (çarpan 1) */
export interface StokMalzeme {
  id: number;
  name: string;
  category: string;
  units: { unit: string; factor: number }[];
}

/** Bir günde fatura kalemi deftere girmiş malzemeler: yalnız kimlikler; miktar, tutar, tedarikçi ve fatura numarası yok */
export interface FaturaKalemiGunu {
  gun: string;
  malzemeler: number[];
}

export interface StokMalzemeListesi {
  /** Listenin panelden alındığı an */
  at: number;
  sube: string;
  /**
   * Şubenin malı stoğa faturayla giriyor (şubenin stok kipi; kip seçilmemişse son 62 günde fatura geldiyse): faturayla
   * gelen mal burada yeniden girilmez
   */
  faturali: boolean;
  items: StokMalzeme[];
  /**
   * Girişin yazılacağı gün (`gun`) deftere fatura kalemi girmiş malzemeler: satırın altında uyarı, giriş kapanmaz. Alan
   * yoksa bilinmiyor (eski panel, panel o an okuyamadı ya da saklanan liste o günü taşımıyor): uyarı yok
   */
  faturaUyarisi?: FaturaKalemiGunu;
  /** Panele şimdi ulaşılamadı, liste kasanın saklı kopyası; neden */
  hata?: string | null;
  /** Panel bu ucu henüz sunmuyor (404): ekran yalnız notu gösterir */
  eskiPanel?: boolean;
}

/** Bir girişin kasadaki durumu: panele yazıldı, kuyrukta (yeniden denenecek), panel kabul etmedi */
export type StokGirisDurumu = 'gonderildi' | 'bekliyor' | 'reddedildi';

export interface StokGirisSatiri {
  anahtar: string;
  at: number;
  gun: string;
  kisi: string | null;
  kalemler: { ad: string; miktar: number; birim: string }[];
  tedarikci: string | null;
  not: string | null;
  durum: StokGirisDurumu;
  /** Bekleyen ya da reddedilen girişin nedeni */
  hata: string | null;
  /** Bekleyen girişin bir sonraki denemesi */
  sonraki: number | null;
  /** Panelin reddettiği, henüz "gördüm" denmemiş giriş: Genel bakış › Dikkat bunları sayar */
  yeniRet: boolean;
}

/** Arayüzün gönderdiği kalem: malzeme ve panelin verdiği birim çiftlerinden biri */
export interface StokGirisKalemi {
  malzeme: number;
  miktar: number;
  birim: string;
  carpan: number;
}

/** Panelin sınırlarıyla aynı (src/lib/asilpos/stok-girisi.ts) */
export const STOK_SINIR = { kalem: 40, miktar: 1_000_000, tedarikci: 120, not: 300, kisi: 60 } as const;

/** Kasanın kaydının kimliği: arayüz formu açınca üretir, aynı formun yeniden gönderimi aynı kimliği taşır */
export const STOK_ANAHTAR = /^[A-Za-z0-9_-]{16,64}$/;

/** Rastgele kayıt kimliği (yerel ağdaki http sayfasında da çalışır: `crypto.randomUUID` güvenli bağlam ister) */
export function stokAnahtari(): string {
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  return `g${Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')}`;
}

export const STOK_METIN = {
  faturaliBaslik: 'Bu şubede mal girişi faturayla yapılır',
  faturali: 'Faturayla gelen malı burada yeniden girmeyin, stokta iki kez sayılır. Burayı yalnız faturasız gelen mal için kullanın',
  eskiPanel: 'Asil yönetim paneli bu ekranı henüz sunmuyor; panel güncellenince açılır. O zamana dek mal girişini Asil yönetim panelinden yapın',
  kuyrukta: 'Asil yönetim paneline şu an ulaşılamadı; giriş kasada bekliyor ve kendiliğinden yeniden gönderilecek',
  gonderildi: 'Mal girişi Asil yönetim paneline yazıldı',
  gunGecti: 'Giriş günü panelin kabul ettiği süreyi geçti: bu malı Asil yönetim panelinde Stok sayımı › Mal girişi’nden girin',
  /**
   * Panel 400 `field: "donem"`: giriş günü sayımla kapatılmış (mühürlü) stok dönemine düşüyor. Kasa girişi hep açık iş
   * gününe yazar, tarih seçtirmez: bugünün tarihiyle giriş panelden yapılır (panelin ret metniyle aynı anlam)
   */
  donem: 'Giriş günü sayımla kapatılan stok dönemine düşüyor: sayımdan önce gelen mal o sayımda zaten sayıldı, yeniden girmeyin. Mal sayımdan sonra geldiyse Asil yönetim panelinde Stok sayımı › Mal girişi’nden bugünün tarihiyle girin',
  malzeme: 'Malzeme panelde yok ya da kullanımdan kalktı: listeyi yenileyip yeniden girin',
  birim: 'Malzemenin birimi panelde değişti: listeyi yenileyip yeniden girin',
  eskiPanelKuyruk: 'Asil yönetim paneli bu ucu henüz sunmuyor (eski sürüm); panel güncellenince kendiliğinden gönderilir',
  hiz: 'Asil yönetim paneli kısa sürede çok giriş aldı; bir dakika sonra kendiliğinden yeniden gönderilir',
} as const;
