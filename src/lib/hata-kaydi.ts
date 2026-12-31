import { bildirimSuzgeci, gormezden } from '@shared/hata-suzgeci';
import { kayitNoOf, type UyariKod } from '@shared/uyari-kodlari';
import { taninmayanBildirimiKur } from './api';
import { DEMO } from './demo';
import { REMOTE } from './remote';
import { SEKME_SURUMU } from './uyari-baglami';
import { uyariSinifi } from './uyari-sinifi';

/**
 * Kasa ekranının hata bildirimi (HK1; sunucu server/lib/hata-kaydi.ts, uç `POST /api/hata`): yakalanmamış hata ve sahipsiz
 * söz (Promise) reddi kasanın hata kaydına gider. Ekranda hiçbir şey değişmez; bildirim düşerse sessizce geçer.
 * Yalnız kasa sunucusuna bağlı ekranda (AsilPOS Uzaktan'da ve tarayıcı demosunda yok). Aynı ileti dakikada bir, bir
 * sayfa açılışında en çok 10 bildirim; tarayıcı eklentisinden ve başka kökenden gelen hata ile tarayıcının zararsız
 * "ResizeObserver" uyarısı gönderilmez. Sayfa yolu sorgusuz gider (adreste arama metni ya da kimlik olabilir)
 */
const gecir = bildirimSuzgeci();

/** Hatayı kasanın kaydına yazar; döner: kaydın numarası (süzgece takıldıysa, ulaşılamadıysa ya da eski sunucuda null) */
export async function hataBildir(ileti: string, yigin?: string | null, kod?: UyariKod | null, now = Date.now()): Promise<number | null> {
  if (REMOTE || DEMO) return null;
  const metin = gecir(ileti, now);
  if (!metin) return null;
  const govde = JSON.stringify({ ileti: metin, yer: location.pathname, yigin: (yigin ?? '').slice(0, 3000) || undefined, kod: kod ?? undefined, surum: SEKME_SURUMU || undefined });
  try {
    const r = await fetch(`${import.meta.env.BASE_URL.replace(/\/$/, '')}/api/hata`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: govde, keepalive: true });
    return kayitNoOf(((await r.json()) as { kayit?: unknown }).kayit);
  } catch {
    return null;
  }
}

const mesajOf = (r: unknown): { ileti: string; yigin: string | null } =>
  r instanceof Error ? { ileti: `${r.name}: ${r.message}`, yigin: r.stack ?? null } : { ileti: typeof r === 'string' ? r : 'Sahipsiz söz reddi', yigin: null };

/** Hata nesnesinden bildirim: ileti, yığın ve kodu (sınıfı yoksa sunucu K-901 yazar) */
export function hatayiBildir(e: unknown): Promise<number | null> {
  const { ileti, yigin } = mesajOf(e);
  return hataBildir(ileti, yigin, uyariSinifi(e)?.kod);
}

/** Ekranda gösterilen tanınmayan hata: aynı nesne yeniden çizimde bir daha gitmez */
const bildirilen = new WeakSet<object>();
function gosterileniBildir(e: unknown): void {
  if (!e || typeof e !== 'object' || bildirilen.has(e)) return;
  bildirilen.add(e);
  void hatayiBildir(e);
}

/** Bir kez kurulur (main.tsx) */
export function hataKaydiniKur(): void {
  if (REMOTE || DEMO || typeof window === 'undefined') return;
  taninmayanBildirimiKur(gosterileniBildir);
  window.addEventListener('error', (e) => {
    const { ileti, yigin } = e.error ? mesajOf(e.error) : { ileti: e.message || 'Bilinmeyen hata', yigin: null };
    if (gormezden(ileti, e.filename, location.origin)) return;
    void hataBildir(ileti, yigin, e.error ? uyariSinifi(e.error)?.kod : null);
  });
  window.addEventListener('unhandledrejection', (e) => {
    const { ileti, yigin } = mesajOf(e.reason);
    if (gormezden(ileti, null, location.origin)) return;
    void hataBildir(ileti, yigin, uyariSinifi(e.reason)?.kod);
  });
}
