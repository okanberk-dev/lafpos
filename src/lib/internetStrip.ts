/** Durum alanının internet bilgisi (`GET /api/sync/internet`) */
export interface InternetInfo {
  configured: boolean;
  state: 'bilinmiyor' | 'var' | 'yok';
  pending: number;
  sent: { at: number; count: number } | null;
  /** Dışarıdan sipariş gelen bağlantı kurulu (site ya da canlı paket platformu); eski sunucu göndermez */
  online?: boolean;
}

/** İnternet yokken kasanın şeridi: satış sürer, yalnız dışarıdan gelen siparişler durur */
export const INTERNET_STRIP_TEXT = 'İnternet yok: online ve paket siparişleri gelmiyor, satış sürüyor';

/**
 * Şerit çıkar mı: internet "yok" ve dışarıdan sipariş gelen bir bağlantı (site ya da paket platformu) kurulu. Bekleyen
 * kayıt sayısına bakmaz; internet gelince (durum "var") kendiliğinden kalkar. Bağlantı yoksa şerit hiç çıkmaz
 */
export const internetStripShown = (d: Pick<InternetInfo, 'configured' | 'state' | 'online'> | null | undefined): boolean => !!d?.configured && d.state === 'yok' && d.online === true;
