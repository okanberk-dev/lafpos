import { paraKesri, parseTL } from '@shared/money';
import { ApiError } from '../../../lib/api';
import { applyNumpadKey } from '../../../lib/numpad';

/** Satış ekranının fiyat sorusu: saf kurallar (pencere FiyatPenceresi.tsx'te, kural sunucuda: 409 `fiyat_yok`) */

/** Bir satırın en yüksek birim fiyatı (kuruş; sunucunun tutar sınırı, server/lib/http.ts `kurus`) */
export const FIYAT_EN_COK = 1_000_000_000;

/** Sunucu ürünün fiyatını istiyor: fiyatı girilmemiş ürün mağazada fiyatsız satılmaz */
export const fiyatIster = (e: unknown): boolean => e instanceof ApiError && e.status === 409 && e.code === 'fiyat_yok';

/** Tuşun yazılan fiyata uygulanması; sunucunun sınırını aşan tuş yazılmaz */
export function fiyatTusu(metin: string, tus: string): string {
  const yeni = applyNumpadKey(metin, tus, { decimal: true, maxLength: paraKesri() > 0 ? 11 : 8 });
  return (parseTL(yeni || '0') ?? 0) > FIYAT_EN_COK ? metin : yeni;
}

/** Yazılan fiyat (kuruş); yazılmadıysa ya da 0 ise null: 0 fiyat değildir */
export function yazilanFiyat(metin: string): number | null {
  const k = parseTL(metin || '0') ?? 0;
  return k > 0 ? k : null;
}

/**
 * Fiyatı yazılmadan kapatılan ürünler. Aynı üründen hızlıca üç tane okutan kasiyer pencereyi bir kez kapatır: kapanmadan
 * önce sıraya girmiş okutmaları (iş numarası `kadar`ı geçmeyen) yeniden sormaz, eklenmeyen adede sayılır. Sonradan okutulan
 * ürünün fiyatı yeniden sorulur
 */
export class Vazgecilenler {
  private readonly kayit = new Map<string, { kadar: number; adet: number }>();

  /** Pencere kapandı: `kadar` sıraya son giren işin numarası. Eklenmeyen adet döner */
  vazgec(urunId: string, kadar: number, adet: number): number {
    this.kayit.set(urunId, { kadar, adet });
    return adet;
  }

  /** İş kapanıştan önce mi sıraya girdi: eklenmeyen toplam adet; değilse null, fiyat sorulur */
  atla(urunId: string, no: number, adet: number): number | null {
    const k = this.kayit.get(urunId);
    if (!k || no > k.kadar) return null;
    k.adet += adet;
    return k.adet;
  }
}
