import type { QueryClient } from '@tanstack/react-query';
import { errorMessage, post } from './api';
import { toast } from './toast';

/** `POST /api/sync/menu/refresh` yanıtı (server/sync/menu-yenile.ts) */
interface MenuYenileSonucu {
  metin: string;
  site?: { durum: string; uyari?: string };
}

/**
 * "Menüyü yenile" (K8): satış ekranının İşlemler menüsü ve Yönetim › Ürünler. Her kullanıcı basabilir; sunucu 30 sn'de
 * bir kabul eder (429 metni Türkçe gelir). Bittiğinde menü ve yönetim listesi yeniden okunur
 */
export async function menuyuYenile(qc: QueryClient): Promise<void> {
  try {
    const r = await post<MenuYenileSonucu>('/sync/menu/refresh');
    if (r.site?.uyari) toast.warn(r.metin);
    else toast.ok(r.metin);
  } catch (e) {
    toast.err(errorMessage(e));
  } finally {
    await Promise.all([qc.invalidateQueries({ queryKey: ['bootstrap'] }), qc.invalidateQueries({ queryKey: ['admin', 'menu'] })]);
  }
}
