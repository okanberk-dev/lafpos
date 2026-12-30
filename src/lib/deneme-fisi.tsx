import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { errorMessage, get, post } from '@/lib/api';
import { useBoot } from '@/lib/boot';
import { useT } from '@/lib/dil';
import { printNow, TestReceipt } from '@/lib/print';
import { toast } from '@/lib/toast';

/**
 * Fiş yazıcısı ve deneme fişi, iki yerin ortak parçası: Yönetim › Ayarlar ve yedek › Fiş yazıcısı (PrinterCard) ve
 * Yazarkasa POS › Kurulumu yap'ın Fiş yazıcısı adımı (OkcKurulum). Sunucu: server/lib/yazici.ts, GET /admin/yazici
 */
export interface PrinterView {
  /** Kasa programının son bildirdiği an (hiç bildirmediyse null) */
  reportedAt: number | null;
  printers: { name: string; port: string | null; driver: string | null; isDefault: boolean; offline: boolean }[];
  chosen: string | null;
  /** Fişin çıkacağı yazıcı (seçilen ya da kendiliğinden); belli değilse null */
  effective: string | null;
  auto: boolean;
  /** Kendiliğinden fiş yazıcısı seçilmeyen etiket yazıcıları (yalnız etiket basan mağazada, varsa) */
  labelPrinters?: string[];
  /** Windows'un varsayılanı etiket yazıcısı: kasa penceresi yeniden açılana dek tarayıcıdan kendiliğinden fiş basılmaz */
  reopen?: true;
}

export const printerQuery = { queryKey: ['admin', 'yazici'], queryFn: () => get<PrinterView>('/admin/yazici') };

/** Fiş yazıcısı kartının adres işareti: "Kurulumu yap"ın "Yazıcıyı değiştir"i /yonetim/ayarlar#fis-yazicisi'ye götürür */
export const PRINTER_CARD_ID = 'fis-yazicisi';

/** Kâğıda basmayan Windows yazıcıları (sunucudaki `isVirtualPrinter` ile aynı kalıp) */
const VIRTUAL = /pdf|xps|onenote|fax|faks|send to|document writer|anydesk|teamviewer|microsoft print/i;
export const isVirtualPrinter = (p: { name: string; driver: string | null; port: string | null }) => VIRTUAL.test(`${p.name} ${p.driver ?? ''} ${p.port ?? ''}`);

/**
 * Deneme fişi: fişlerle aynı yoldan (ayar açıksa doğrudan ağdaki yazıcıya, değilse tarayıcının sessiz yazdırması).
 * Doğrudan basılamadıysa söylenir (tarayıcıdan basıldı). Yazdırma komutu yazıcıya gidince sunucuya bildirilir: karşılama
 * sihirbazının Fiş adımı tamamlanır (bildirim düşerse fiş yine basılmıştır, sessiz geçilir)
 */
export function useTestReceipt() {
  const t = useT();
  const boot = useBoot();
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const print = async (printer: string | null) => {
    if (busy) return;
    setBusy(true);
    try {
      const how = await printNow(<TestReceipt boot={boot} printer={printer} />, { uyarma: true });
      if (how === 'direct') toast.ok(t('ayarlar.yazici.denemeGitti'));
      else if (boot.settings.receiptDirect) toast.warn(t('ayarlar.yazici.denemeTarayici'));
      void post('/admin/yazici/deneme', { how })
        .then(() => qc.invalidateQueries({ queryKey: ['admin', 'kurulum'] }))
        .catch(() => undefined);
    } catch (e) {
      toast.err(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return { print, busy };
}
