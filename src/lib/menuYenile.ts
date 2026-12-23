import type { QueryClient } from '@tanstack/react-query';
import { type Dil, etkinDil } from '@shared/dil';
import { errorMessage, post } from './api';
import { sunucuMetni } from './sunucu-metni';
import { toast } from './toast';

/** `POST /api/sync/menu/refresh` yanıtı (server/sync/menu-yenile.ts) */
export interface MenuYenileSonucu {
  metin: string;
  site?: { durum: string; uyari?: string };
}

/** Sonucun satırı ekranın dilinde: sunucu cümleleri Türkçe birleştirir, her cümle ve eşitlemenin uyarısı ayrı çevrilir */
export function menuYenileMetni(r: MenuYenileSonucu, dil: Dil = etkinDil()): string {
  const uyari = r.site?.uyari && r.metin.endsWith(r.site.uyari) ? r.site.uyari : '';
  const cumleler = r.metin.slice(0, r.metin.length - uyari.length).trim().split(/(?<=\.) /);
  return [...cumleler, uyari].filter(Boolean).map((x) => sunucuMetni(dil, x)).join(' ');
}

/**
 * "Menüyü yenile" (K8): satış ekranının İşlemler menüsü ve Yönetim › Ürünler. Her kullanıcı basabilir; sunucu 30 sn'de
 * bir kabul eder (429). Bittiğinde menü ve yönetim listesi yeniden okunur
 */
export async function menuyuYenile(qc: QueryClient): Promise<void> {
  try {
    const r = await post<MenuYenileSonucu>('/sync/menu/refresh');
    if (r.site?.uyari) toast.warn(menuYenileMetni(r));
    else toast.ok(menuYenileMetni(r));
  } catch (e) {
    toast.err(errorMessage(e));
  } finally {
    await Promise.all([qc.invalidateQueries({ queryKey: ['bootstrap'] }), qc.invalidateQueries({ queryKey: ['admin', 'menu'] })]);
  }
}
