import { useQuery } from '@tanstack/react-query';
import { tl } from '@shared/money';
import type { ProductDTO } from '@shared/types';
import { niteliklerOzeti } from '@shared/urun-alanlari';
import { Modal } from '@/components/ui/Modal';
import { Badge, EmptyState, ErrorState, ListSkeleton } from '@/components/ui/misc';
import { get } from '@/lib/api';
import { cn } from '@/lib/cn';
import { useT } from '@/lib/dil';
import { joinMeta } from '@/lib/text';

/** Penceresi açılan grup: kodu ve satırdaki ürün (listede işaretlenir, adı alt başlıkta) */
export interface GrupSecimi {
  kod: string;
  urunId: string;
  ad: string;
}

/**
 * Mağaza satışında aynı grubun öbür renk ve ebatları (KS16; KP-15b): satırdaki ürünün grup kodunu taşıyan, satışta görünen
 * ürünler sunucudan (GET /api/urunler/grup) her açılışta yeniden gelir; her biri nitelikleri, stok kodu ve fiyatıyla. Seçilen
 * ürün satışa aramadan seçilmiş gibi eklenir (PerakendeSatis `sira`); satırdaki ürün listede işaretlidir, seçilirse adedi
 * artar. Tükendi ürün aramadaki gibi durumuyla görünür, kararı sunucu verir. Grupsuz üründe pencere hiç açılmaz. Liste
 * ekrandayken arka plandaki yenileme düşerse liste kalır (hata yalnız hiç veri yokken)
 */
export function GrupPenceresi({ grup, onClose, onSec }: { grup: GrupSecimi | null; onClose: () => void; onSec: (p: ProductDTO) => void }) {
  const t = useT();
  const kod = grup?.kod ?? '';
  const sorgu = useQuery({
    queryKey: ['urun-grubu', kod],
    queryFn: () => get<{ products: ProductDTO[]; more: boolean }>(`/urunler/grup?kod=${encodeURIComponent(kod)}`),
    enabled: !!grup,
    staleTime: 0,
    gcTime: 0,
  });
  if (!grup) return null;
  const urunler = sorgu.data?.products ?? [];
  // Yalnız satırdaki ürün geldiyse grubun başka üyesi yok (ya da öbürleri kasada gizli)
  const baskasiYok = !!sorgu.data && urunler.every((p) => p.id === grup.urunId);
  return (
    <Modal open onClose={onClose} title={t('perakende.grupBaslik')} subtitle={grup.ad} size="sm">
      {sorgu.isPending ? (
        <div className="p-3">
          <ListSkeleton rows={3} />
        </div>
      ) : sorgu.isError && !sorgu.data ? (
        <div className="p-3">
          <ErrorState title={t('perakende.grupHata')} error={sorgu.error} onRetry={() => void sorgu.refetch()} retrying={sorgu.isFetching} />
        </div>
      ) : baskasiYok ? (
        <div className="p-6">
          <EmptyState title={t('perakende.grupYok')} />
        </div>
      ) : (
        <ul aria-label={t('perakende.grupBaslik')} className="grid grid-cols-[minmax(0,1fr)] gap-1 p-3">
          {urunler.map((p) => {
            const ozet = joinMeta([niteliklerOzeti(p.attributes) || null, p.sku]);
            const satirdaki = p.id === grup.urunId;
            return (
              <li key={p.id} className="min-w-0">
                <button
                  type="button"
                  aria-current={satirdaki || undefined}
                  onClick={() => onSec(p)}
                  className={cn('flex min-h-12 w-full flex-wrap items-center gap-x-3 gap-y-1 rounded-xl px-3 py-2 text-left transition-colors duration-150 hover:bg-hover active:bg-press', satirdaki && 'bg-surface-3')}
                >
                  <span className="min-w-0 flex-1 basis-40">
                    <span className="block truncate text-sm font-medium" title={p.name}>{p.name}</span>
                    {ozet && <span className="block truncate text-xs text-muted" title={ozet}>{ozet}</span>}
                  </span>
                  {satirdaki && <Badge>{t('perakende.grupSatirdaki')}</Badge>}
                  {!p.active && <Badge tone="red">{t('perakende.tukendi')}</Badge>}
                  <span className="tabular ml-auto shrink-0 text-sm font-semibold">{tl(p.price)}</span>
                </button>
              </li>
            );
          })}
          {sorgu.data?.more && <li className="px-3 py-2 text-xs text-muted">{t('perakende.grupDahaFazla')}</li>}
        </ul>
      )}
    </Modal>
  );
}
