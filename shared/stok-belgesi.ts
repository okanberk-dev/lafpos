/**
 * Panelden stok belgesi (KP-16b; sözleşme docs/03-ENTEGRASYON.md §4l "Mağaza stok belgeleri"): sözleşmenin kasa tarafında
 * paylaşılan sabitleri ve Yönetim › Stok'un "Panelden gelen belgeler" kartının verisi. Kural ve hesap sunucudadır
 * (server/services/stok-belgesi.ts, server/sync/stok-belgesi.ts); burada yalnız adlar ve biçim.
 */

/** Kasanın bildiği sözleşme seviyesi (bağlantı sorgusundaki `stok`; konuşulan seviye bununla panelinkinin küçüğü) */
export const STOK_BELGE_SEVIYESI = 1;

export const STOK_BELGE_TURLERI = ['sayim', 'mal_kabul', 'cikis'] as const;
export type StokBelgeTuru = (typeof STOK_BELGE_TURLERI)[number];

/** `durum` bildiriminin nedenleri (sözleşme › Bildirimler, neden tablosu) */
export const STOK_BEKLEME_NEDENLERI = ['yeniden_hesap', 'egitim_degisti', 'urun_yok', 'onceki_belge', 'seviye', 'bicim'] as const;
export type StokBeklemeNedeni = (typeof STOK_BEKLEME_NEDENLERI)[number];

/** `uygulandi` bildiriminde uygulanmayan satırın nedeni */
export const STOK_UYGULANMAMA_NEDENLERI = ['urun_yok', 'hizmet'] as const;
export type StokUygulanmamaNedeni = (typeof STOK_UYGULANMAMA_NEDENLERI)[number];

/** Çıkış belgesinin nedenleri; tanınmayan değer `seviye` ile bekler */
export const STOK_CIKIS_NEDENLERI = ['hasar', 'kayip', 'tedarikciye_iade', 'ic_kullanim', 'diger'] as const;

/** Yönetim › Stok › "Panelden belgeleri al" en sık bu arayla (sunucu da denetler) */
export const STOK_BELGE_ELLE_MS = 30_000;
/** Yönetim › Stok açılınca liste en sık bu arayla çekilir */
export const STOK_BELGE_EKRAN_MS = 60_000;

/** Uygulanan belge (Yönetim › Stok) */
export interface StokUygulananBelgeDTO {
  belge: number;
  tur: StokBelgeTuru;
  surum: number;
  /** Kasada uygulandığı an */
  at: number;
  egitim: boolean;
  /** Uygulanmayan satır sayısı (kasada karşılığı yok ya da hizmet) */
  uygulanmayan: number;
  /** Panel uygulandı bildirimini aldı */
  bildirildi: boolean;
}

/** Kasada bekleyen belge ve nedeni */
export interface StokBekleyenBelgeDTO {
  belge: number;
  tur: StokBelgeTuru | null;
  surum: number;
  neden: StokBeklemeNedeni;
  /** Tutmayan satır, kasada olmayan ürün ya da önceki belge sayısı */
  sayi: number | null;
  at: number;
}

/** GET /api/stock/belgeler */
export interface StokBelgeDurumuDTO {
  /** Panel bağlantısı tanımlı ve şube seçili */
  bagli: boolean;
  /** Panelin son bağlantı yanıtı stok işaretini taşıdı */
  panelStok: boolean;
  /** Son çekim denemesi ve başarısı */
  sonDeneme: number | null;
  sonBasari: number | null;
  /** Son denemenin hatası (yoksa null) */
  hata: string | null;
  /** Elle çekime kalan süre (ms; 0: hemen) */
  elleKalan: number;
  uygulananlar: StokUygulananBelgeDTO[];
  bekleyenler: StokBekleyenBelgeDTO[];
  /** Panele gitmeyi bekleyen bildirim sayısı */
  gidecek: number;
}
