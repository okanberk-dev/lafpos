/**
 * Gün sonu penceresinin güncelleme iletisi (KAPANIŞTA-GÜNCELLE, 4 Aralık 2026). Aşamayı sunucu belirler
 * (server/lib/surum.ts kapanisGuncellemesi), metni pencere gösterir (src/pages/cash/KapanisGuncellemesi.tsx).
 * - `desteklenmiyor`: Windows kurulumu değil (güncelleyici yok); eski not
 * - `denetleniyor`: banka gün sonu sürüyor, bekçi isteği henüz almadı ya da kanala henüz sorulmadı
 * - `kuruluyor`: yeni sürüm indiriliyor ya da kuruluyor (ya da indirilmiş ve gün kapalı: hemen kurulacak)
 * - `bitti`: gün sonundan sonra yeni sürüm kuruldu; `hata`: kurulamadı, eski sürüm çalışıyor
 * - `yok`: kurulacak sürüm yok (ya da otomatik güncelleme kapalı)
 */
export type KapanisAsamasi = 'desteklenmiyor' | 'denetleniyor' | 'kuruluyor' | 'bitti' | 'hata' | 'yok';
export interface KapanisGuncellemesi {
  asama: KapanisAsamasi;
  yeni: { surum: string; build: number } | null;
}

/** Eski not: güncelleyicisi olmayan kurulumda ya da durum okunamazken */
export const KAPANIS_ESKI_NOT = 'Bilgisayarı 10 dakika açık bırakın; güncellemeler kurulur';

export type KapanisTonu = 'not' | 'bekle' | 'kur' | 'tamam' | 'hata';

/** Saf: aşamadan pencerenin alt satırı (ton ve metin) */
export function kapanisMetni(asama: KapanisAsamasi | null, yeni: KapanisGuncellemesi['yeni'] = null): { ton: KapanisTonu; metin: string } {
  switch (asama) {
    case 'denetleniyor':
      return { ton: 'bekle', metin: 'Yeni sürüm var mı bakılıyor; bilgisayarı kapatmayın' };
    case 'kuruluyor':
      // İndirme de bu adıma sayılır (sahibin istediği tek ileti; indirme kafenin internetine göre biraz uzayabilir)
      return { ton: 'kur', metin: `Güncelleme kuruluyor${yeni ? ` (AsilPOS ${yeni.surum})` : ''}, bilgisayarı kapatmayın (1–2 dk)` };
    case 'bitti':
      return { ton: 'tamam', metin: 'Güncelleme kuruldu. Kapatabilirsiniz' };
    case 'hata':
      return { ton: 'hata', metin: 'Güncelleme şu an kurulamadı; eski sürüm çalışıyor. Kapatabilirsiniz, sonraki açılışta yeniden denenir' };
    case 'yok':
      return { ton: 'tamam', metin: 'Kapatabilirsiniz' };
    default:
      return { ton: 'not', metin: KAPANIS_ESKI_NOT };
  }
}
