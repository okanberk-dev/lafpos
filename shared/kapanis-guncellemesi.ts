import { cevir, type Dil, VARSAYILAN_DIL } from './dil/index.js';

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

export type KapanisTonu = 'not' | 'bekle' | 'kur' | 'tamam' | 'hata';

/** Saf: aşamadan pencerenin alt satırı (ton ve metin), ekrana bakan kişinin dilinde */
export function kapanisMetni(asama: KapanisAsamasi | null, yeni: KapanisGuncellemesi['yeni'] = null, dil: Dil = VARSAYILAN_DIL): { ton: KapanisTonu; metin: string } {
  switch (asama) {
    case 'denetleniyor':
      return { ton: 'bekle', metin: cevir(dil, 'gunSonu.guncelleme.bakiliyor') };
    case 'kuruluyor':
      // İndirme de bu adıma sayılır (sahibin istediği tek ileti; indirme kafenin internetine göre biraz uzayabilir)
      return { ton: 'kur', metin: yeni ? cevir(dil, 'gunSonu.guncelleme.kuruluyorSurum', { surum: yeni.surum }) : cevir(dil, 'gunSonu.guncelleme.kuruluyor') };
    case 'bitti':
      return { ton: 'tamam', metin: cevir(dil, 'gunSonu.guncelleme.kuruldu') };
    case 'hata':
      return { ton: 'hata', metin: cevir(dil, 'gunSonu.guncelleme.kurulamadi') };
    case 'yok':
      return { ton: 'tamam', metin: cevir(dil, 'gunSonu.guncelleme.kapatabilirsiniz') };
    default:
      // Eski not: güncelleyicisi olmayan kurulumda ya da durum okunamazken
      return { ton: 'not', metin: cevir(dil, 'gunSonu.guncelleme.acikBirakin') };
  }
}
