import { gunSatirlari, type SubeGunu } from '@shared/gun-durumu';
import { subeDurumu } from '@shared/uzaktan-sube';
import { cn } from '@/lib/cn';
import { useDilDegeri } from '@/lib/dil';
import { useTick } from '@/lib/hooks';
import { REMOTE } from '@/lib/remote';

/**
 * Şube satırının altındaki küçük satır (UZ2; shared/gun-durumu.ts): "Son sipariş 22:41 · Gün sonu: 30 Kas 23:12 · Z 3" ya
 * da "Son sipariş 22:41 · Gün açık · 19:05'ten beri" (altında önceki gün sonu). Saatler İstanbul saatiyle, bugünse yalnız
 * saat. Kasa uzun süredir veri göndermediyse bilginin hangi andan olduğu ayrı satırda ("Kafeden son veri 22:50 · bilgi
 * eski olabilir"). Bilgi yoksa (eski kasa) hiçbir şey çizilmez. Düğmenin ve paragrafın içinde de durabilsin diye `span`;
 * `at` kasanın son itmesi, `gunAcik` o itmedeki gün durumu
 */
export function GunSatiri({ gun, gunAcik, at, className }: { gun: SubeGunu | null | undefined; gunAcik: boolean; at: number; className?: string }) {
  const dil = useDilDegeri();
  const tick = useTick(30_000);
  const now = Math.max(tick, Date.now());
  // Kasanın kendi ekranında kafe ile bağlantı sorusu yok: yalnız uzaktaki görünümde eskilik söylenir
  const satirlar = gunSatirlari(gun, { gunAcik, now, at, bag: REMOTE ? subeDurumu({ at, gunAcik }, now) : 'canli', dil });
  if (!satirlar) return null;
  return (
    <span data-gun-satiri className={cn('block text-pretty text-xs leading-4 text-muted', className)}>
      <span className="block">{satirlar.ana}</span>
      {satirlar.onceki && <span className="block">{satirlar.onceki}</span>}
      {satirlar.eski && <span className="block text-warning-ink">{satirlar.eski}</span>}
    </span>
  );
}
