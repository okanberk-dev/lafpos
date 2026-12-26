import { tl } from '@shared/money';
import type { ProductDTO } from '@shared/types';
import { niteliklerOzeti } from '@shared/urun-alanlari';
import { Badge } from '@/components/ui/misc';
import { cn } from '@/lib/cn';
import { useT } from '@/lib/dil';
import { joinMeta } from '@/lib/text';

/** Stok adedinin yazılışı: Yönetim › Stok'un "Kalan"ıyla aynı (eksi bakiye U+2212 ile) */
export const stokKalanMetni = (n: number) => (n < 0 ? `−${-n}` : String(n));

/** Listede ürünün fiyatı; fiyatı girilmemişse 0 değil, öyle yazar (seçilince satış ekranı fiyatını sorar) */
export function UrunFiyati({ p, yer = 'shrink-0' }: { p: Pick<ProductDTO, 'price'>; yer?: string }) {
  const t = useT();
  return p.price > 0 ? <span className={cn('tabular', yer, 'text-sm font-semibold')}>{tl(p.price)}</span> : <span className={cn(yer, 'text-xs font-medium text-muted')}>{t('perakende.fiyatYok')}</span>;
}

/**
 * Satış ekranının "Ürün bul" sonucundaki bir ürün (kesin ve "Benzer" bölümleri): ad, nitelik · stok kodu · barkod, Tükendi
 * durumu ve fiyat. Ad tek satırda kısalır (fiyatı girilmemiş üründe kırılır); özet kısaltılmaz, sığmazsa kırılır (KS37). `adet` (KS35; S-03): sunucunun yanıtındaki stok adedi (`stock`), fiyatın altında; yoksa (ayar kapalı,
 * kör sayım, stok takibi olmayan ürün, kafe) satır adetsiz çizimin aynısıdır. Ürünün son bilinen yeri (`shelf`) özetin altında,
 * o da kırılır; bilinmiyorsa satırı yoktur. Yer adede ve ayarına bakmaz
 */
export function AramaSonucSatiri({ p, secik, adet, onSec }: { p: ProductDTO; secik: boolean; adet?: number; onSec: (p: ProductDTO) => void }) {
  const t = useT();
  const ozet = joinMeta([niteliklerOzeti(p.attributes) || null, p.sku, p.barcode]);
  return (
    <li className="min-w-0">
      <button
        type="button"
        aria-current={secik || undefined}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => onSec(p)}
        className={cn('flex min-h-12 w-full items-center gap-3 rounded-xl px-3 py-1.5 text-left transition-colors duration-150 hover:bg-hover active:bg-press', secik && 'bg-hover')}
      >
        <span className="min-w-0 flex-1">
          {/* Fiyatı yazılacak ürünün adı kısalmaz: kasiyer hangi ürüne fiyat yazacağını görür */}
          <span className={p.price > 0 ? 'block truncate text-sm font-medium' : 'block text-sm font-medium [overflow-wrap:anywhere]'}>{p.name}</span>
          {/* Özet (nitelik · stok kodu · barkod) kısaltılmaz, satıra sığmazsa alt satıra iner: dar ekranda (320 px) da tamamı
              okunur, dokunmatikte görünmeyen bir ipucuna (title) kalmaz (KS37) */}
          {ozet && <span className="block text-xs text-muted [overflow-wrap:anywhere]">{ozet}</span>}
          {p.shelf && <span className="block text-xs text-muted [overflow-wrap:anywhere]">{t('perakende.sonYeri', { yer: p.shelf })}</span>}
        </span>
        {!p.active && <Badge tone="red">{t('perakende.tukendi')}</Badge>}
        {adet === undefined ? (
          <UrunFiyati p={p} />
        ) : (
          <span className="shrink-0 text-right">
            <UrunFiyati p={p} yer="block" />
            <span className={cn('tabular block text-xs', adet > 0 ? 'text-muted' : 'text-[var(--admin-danger-ink)]')}>{t('perakende.stokAdedi', { adet: stokKalanMetni(adet) })}</span>
          </span>
        )}
      </button>
    </li>
  );
}
