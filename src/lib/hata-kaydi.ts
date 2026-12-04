import { bildirimSuzgeci, gormezden } from '@shared/hata-suzgeci';
import { DEMO } from './demo';
import { REMOTE } from './remote';

/**
 * Kasa ekranının hata bildirimi (HK1; sunucu server/lib/hata-kaydi.ts, uç `POST /api/hata`): yakalanmamış hata ve sahipsiz
 * söz (Promise) reddi kasanın hata kaydına gider. Ekranda hiçbir şey değişmez; bildirim düşerse sessizce geçer.
 * Yalnız kasa sunucusuna bağlı ekranda (AsilPOS Uzaktan'da ve tarayıcı demosunda yok). Aynı ileti dakikada bir, bir
 * sayfa açılışında en çok 10 bildirim; tarayıcı eklentisinden ve başka kökenden gelen hata ile tarayıcının zararsız
 * "ResizeObserver" uyarısı gönderilmez. Sayfa yolu sorgusuz gider (adreste arama metni ya da kimlik olabilir)
 */
const gecir = bildirimSuzgeci();

export function hataBildir(ileti: string, yigin?: string | null, now = Date.now()): boolean {
  const metin = gecir(ileti, now);
  if (!metin) return false;
  const govde = JSON.stringify({ ileti: metin, yer: location.pathname, yigin: (yigin ?? '').slice(0, 3000) || undefined });
  void fetch(`${import.meta.env.BASE_URL.replace(/\/$/, '')}/api/hata`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: govde, keepalive: true }).catch(() => undefined);
  return true;
}

const mesajOf = (r: unknown): { ileti: string; yigin: string | null } =>
  r instanceof Error ? { ileti: `${r.name}: ${r.message}`, yigin: r.stack ?? null } : { ileti: typeof r === 'string' ? r : 'Sahipsiz söz reddi', yigin: null };

/** Bir kez kurulur (main.tsx) */
export function hataKaydiniKur(): void {
  if (REMOTE || DEMO || typeof window === 'undefined') return;
  window.addEventListener('error', (e) => {
    const { ileti, yigin } = e.error ? mesajOf(e.error) : { ileti: e.message || 'Bilinmeyen hata', yigin: null };
    if (gormezden(ileti, e.filename, location.origin)) return;
    hataBildir(ileti, yigin);
  });
  window.addEventListener('unhandledrejection', (e) => {
    const { ileti, yigin } = mesajOf(e.reason);
    if (gormezden(ileti, null, location.origin)) return;
    hataBildir(ileti, yigin);
  });
}
