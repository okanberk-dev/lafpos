import { DEMO } from './demo';
import { REMOTE } from './remote';

/**
 * Kasa ekranının hata bildirimi (HK1; sunucu server/lib/hata-kaydi.ts, uç `POST /api/hata`): yakalanmamış hata ve sahipsiz
 * söz (Promise) reddi kasanın hata kaydına gider. Ekranda hiçbir şey değişmez; bildirim düşerse sessizce geçer.
 * Yalnız kasa sunucusuna bağlı ekranda (AsilPOS Uzaktan'da ve tarayıcı demosunda yok). Aynı ileti dakikada bir, bir
 * sayfa açılışında en çok 10 bildirim; tarayıcı eklentisinden ve başka kökenden gelen hata ile tarayıcının zararsız
 * "ResizeObserver" uyarısı gönderilmez. Sayfa yolu sorgusuz gider (adreste arama metni ya da kimlik olabilir)
 */
const EN_COK = 10;
const TEKRAR_MS = 60_000;
const son = new Map<string, number>();
let gonderilen = 0;

/** Gönderilmeyecek hata: zararsız tarayıcı uyarısı ya da başka kökenden (eklenti) gelen */
export function gormezden(ileti: string, dosya?: string | null, origin = typeof location !== 'undefined' ? location.origin : ''): boolean {
  if (/ResizeObserver loop/i.test(ileti)) return true;
  if (/^Script error\.?$/i.test(ileti.trim())) return true;
  if (dosya && origin && !dosya.startsWith(origin) && !dosya.startsWith('/')) return true;
  return false;
}

export function hataBildir(ileti: string, yigin?: string | null, now = Date.now()): boolean {
  const metin = ileti.trim().slice(0, 500);
  if (!metin || gonderilen >= EN_COK) return false;
  const onceki = son.get(metin);
  if (onceki != null && now - onceki < TEKRAR_MS) return false;
  son.set(metin, now);
  gonderilen++;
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
    if (gormezden(ileti, e.filename)) return;
    hataBildir(ileti, yigin);
  });
  window.addEventListener('unhandledrejection', (e) => {
    const { ileti, yigin } = mesajOf(e.reason);
    if (gormezden(ileti)) return;
    hataBildir(ileti, yigin);
  });
}
