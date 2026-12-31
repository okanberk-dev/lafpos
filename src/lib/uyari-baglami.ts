import type { Role } from '@shared/permissions';
import { kopyaMetni, type UyariBilgisi } from '@shared/uyari-kopya';
import { sayfaYolu, UZAKTAN } from './ortam';

/**
 * "Kopyala"nın ekrandan bildiği alanlar (28 Aralık 2026): sekmenin kendi sürümü (derlemede yazılır, vite.config.ts
 * `surumSabiti`; sunucudaki daha yeni ya da eski olabilir), şube, cihaz ve kişinin rolü. Kişi ve şube `main.tsx`ten gelir
 * (oturum ve açılış verisi bu dosyayı içe aktarabilsin diye tersi değil). İstek atmaz
 */
export interface UyariBaglami {
  rol: Role | null;
  sube: string | null;
}
let oku: () => UyariBaglami = () => ({ rol: null, sube: null });
export function uyariBaglaminiKur(fn: () => UyariBaglami) {
  oku = fn;
}

/** Kişi yönetici mi (son cümle ona göre); bilinmiyorsa personel */
export const yoneticiMi = (): boolean => {
  const { rol } = oku();
  return rol === 'patron' || rol === 'mudur';
};

/** Sekmenin derlendiği sürüm ve commit; derlemede yazılmadıysa (test) boş */
export const SEKME_SURUMU: string = import.meta.env.VITE_ASILPOS_SURUM ?? '';
const SEKME_COMMIT: string = import.meta.env.VITE_ASILPOS_COMMIT ?? '';

/** Uyarının ekrandan bildiği alanları; kalanını bağlam doldurur */
export type EkranUyarisi = Pick<UyariBilgisi, 'kod' | 'kayit' | 'durum' | 'adisyonNo' | 'zNo' | 'isGunu' | 'yazarkasa' | 'panelKodu'> & {
  at?: number;
  /** Verilmezse açık sayfa; null ise bilinmiyor (satır yazılmaz) */
  yol?: string | null;
  /**
   * Geçmiş uyarı: `bu-cihaz` (Son uyarılar) ya da `baska` (Hata kaydının satırı: başka cihazda çıkmış olabilir). O anın
   * kişisi bilinmez, başka cihazınki de; sürüm yalnız kayıtta varsa yazılır
   */
  gecmis?: 'bu-cihaz' | 'baska';
  surum?: string | null;
};

export function uyariKopyasi(u: EkranUyarisi): string {
  const { rol, sube } = oku();
  return kopyaMetni({
    // Alanlar tek tek: nesnede başka alan (ör. bildirimin metni) olsa da geçmez
    kod: u.kod,
    kayit: u.kayit,
    durum: u.durum,
    adisyonNo: u.adisyonNo,
    zNo: u.zNo,
    isGunu: u.isGunu,
    yazarkasa: u.yazarkasa,
    panelKodu: u.panelKodu,
    at: u.at ?? Date.now(),
    yol: u.yol === undefined ? sayfaYolu() : u.yol,
    surum: u.gecmis ? u.surum : SEKME_SURUMU,
    commit: u.gecmis ? null : SEKME_COMMIT,
    sube,
    rol: u.gecmis ? null : rol,
    tarayici: u.gecmis === 'baska' || typeof navigator === 'undefined' ? null : navigator.userAgent,
    uzaktan: UZAKTAN,
  });
}

/** Hata kaydı sayfasının başlığı: şubenin adı ve sekmenin sürümü */
export const ekranBilgisi = (): { sube: string | null; surum: string; commit: string } => ({ sube: oku().sube, surum: SEKME_SURUMU, commit: SEKME_COMMIT });
