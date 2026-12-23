import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CirclePause } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { tl } from '@shared/money';
import { fmtTime } from '@shared/time';
import type { BekleyenSatisDTO } from '@shared/types';
import { Button } from '@/components/ui/Button';
import { Field, Input } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { Badge, EmptyState, ErrorState, ListSkeleton, Notice } from '@/components/ui/misc';
import { get } from '@/lib/api';
import { useT } from '@/lib/dil';
import { useFinePointer } from '@/lib/hooks';
import { onLive } from '@/lib/live';
import { joinMeta } from '@/lib/text';

/**
 * Mağazanın bekleyen satışları (KP-15b): satış ekranının başlığındaki giriş, liste penceresi ve "Satışı beklet" penceresi.
 * Liste sunucudan gelir, bütün kasalar aynısını görür. Geri çağırma ve bekletme PerakendeSatis'tedir (okutma geçişi orada).
 * Bekletilmeden bırakılan satışlar da (`yarim`) sonda durur: "Aç" yalnız o satışa gider, ekrandaki satışı bekletmez.
 */

export const BEKLEYENLER_KEY = ['bekleyen-satislar'] as const;
/** Kısa adın sınırı (sunucu: server/services/bekleyen-satis.ts `BEKLEYEN_AD_EN_COK`) */
const AD_EN_COK = 40;

/**
 * Bekleyen satışların sorgusu. `['orders']` altında değil: o konu her okutmada yenilenir, bu liste yalnız bekletme ve geri
 * çağırmada ya da listedeki bir satış değişince (başka yoldan kapandı, iptal edildi) yenilenir; yarım kalan satış yalnız
 * kapanınca ya da iptal edilince (öbür kasada okutma sürerken her ürün listeyi yenilemez). Satış ekranı açılınca da tazelenir
 */
export function useBekleyenSatislar(acik: boolean) {
  const qc = useQueryClient();
  useEffect(() => {
    if (!acik) return;
    return onLive((e) => {
      if (e.topic !== 'orders') return;
      const bitti = e.kind === 'order.closed' || e.kind === 'order.cancelled';
      const listede = !!e.orderId && !!qc.getQueryData<BekleyenSatisDTO[]>(BEKLEYENLER_KEY)?.some((x) => x.id === e.orderId && (bitti || !x.yarim));
      if (listede || e.kind === 'order.parked' || e.kind === 'order.recalled') void qc.invalidateQueries({ queryKey: BEKLEYENLER_KEY });
    });
  }, [acik, qc]);
  return useQuery({ queryKey: BEKLEYENLER_KEY, queryFn: () => get<BekleyenSatisDTO[]>('/orders/bekleyenler'), enabled: acik, refetchInterval: 60_000, refetchOnMount: 'always' });
}

/**
 * Sunucunun listesi ve yanıtı alınamamış geri çağırmanın satışı (`ek`; PerakendeSatis `yarim`): işlenip yanıtı kaybolan
 * geri çağırmada satış sunucunun listesinde bekletilmiş görünmez, yinelemek için listede kalır (en sonda). Ekrandaki satış
 * (`ekrandaki`) listeye ve başlıktaki sayıya girmez
 */
export function ekliListe(liste: BekleyenSatisDTO[] | undefined, ek: BekleyenSatisDTO | null | undefined, ekrandaki?: string): BekleyenSatisDTO[] {
  const l = (liste ?? []).filter((x) => x.id !== ekrandaki && !(x.yarim && x.id === ek?.id));
  return ek && !l.some((x) => x.id === ek.id) ? [...l, ek] : l;
}

/** Başlıktaki giriş: bekleyen yokken sessiz simge, varken vurgulu zemin ve sayı. Dar ekranda ad yalnız ekran okuyucuya */
export function BekleyenGirisi({ sayi, onClick }: { sayi: number; onClick: () => void }) {
  const t = useT();
  const ad = t('perakende.bekleyenlerSayi', { sayi });
  return (
    <Button size="sm" variant={sayi > 0 ? 'soft' : 'ghost'} icon={<CirclePause aria-hidden="true" className="size-[18px]" />} aria-label={ad} title={ad} onClick={onClick} className="mt-1 shrink-0 px-2.5 pointer-coarse:mt-0 pointer-coarse:px-3">
      <span className="max-lg:hidden">{t('perakende.bekleyenler')}</span>
      {sayi > 0 && <span className="tabular">{sayi}</span>}
    </Button>
  );
}

/**
 * Liste penceresi: en eski üstte, yarım kalanlar sonda. `engel`: ekrandaki satış bekletilemiyor, "Geri çağır" kapalı ve nedeni
 * üstte (yarım kalanın "Aç"ı her zaman açık); `bekletir`: ekrandaki satışta ürün var, geri çağırınca o bekler; `ek`: yanıtı
 * alınamamış geri çağırmanın satışı (`ekliListe`). Pencere açılınca liste tazelenir
 */
export function BekleyenSatislar({
  open,
  onClose,
  sorgu,
  ek,
  ekrandaki,
  engel,
  bekletir,
  mesgul,
  onGeriCagir,
  onAc,
}: {
  open: boolean;
  onClose: () => void;
  sorgu: ReturnType<typeof useBekleyenSatislar>;
  ek?: BekleyenSatisDTO | null;
  ekrandaki: string;
  engel: 'odeme' | 'tur' | null;
  bekletir: boolean;
  mesgul: boolean;
  onGeriCagir: (x: BekleyenSatisDTO) => void;
  onAc: (x: BekleyenSatisDTO) => void;
}) {
  const t = useT();
  const nedenId = useId();
  const [secilen, setSecilen] = useState<string | null>(null);
  const { refetch } = sorgu;
  useEffect(() => {
    if (open) void refetch();
  }, [open, refetch]);
  const liste = ekliListe(sorgu.data, ek, ekrandaki);
  const bekletilenVar = liste.some((x) => !x.yarim);
  return (
    <Modal open={open} onClose={onClose} title={t('perakende.bekleyenler')} size="md">
      {sorgu.isPending && !liste.length ? (
        <ListSkeleton rows={3} />
      ) : sorgu.isError && !sorgu.data && !liste.length ? (
        <ErrorState compact title={t('perakende.bekleyenAlinamadi')} error={sorgu.error} retrying={sorgu.isFetching} onRetry={() => void refetch()} />
      ) : liste.length === 0 ? (
        <EmptyState compact icon={<CirclePause />} title={t('perakende.bekleyenYok')}>
          {t('perakende.bekleyenYokMetin')}
        </EmptyState>
      ) : (
        <>
          {!bekletilenVar ? null : engel ? (
            <div id={nedenId} className="px-5 pt-4 sm:px-6">
              <Notice tone="warn">{engel === 'odeme' ? t('perakende.geriCagirOdeme') : t('perakende.geriCagirTur')}</Notice>
            </div>
          ) : (
            bekletir && <p className="px-5 pt-3 text-[13px] text-muted sm:px-6">{t('perakende.geriCagirBekletir')}</p>
          )}
          <ul className="divide-y divide-[var(--admin-divider)] py-1">
            {liste.map((x) => {
              const ad = x.label ?? t('perakende.no', { no: x.no });
              return (
                <li key={x.id} data-bekleyen={x.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 px-5 py-3 sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:px-6">
                  <div className="min-w-0">
                    <p className="flex min-w-0 items-baseline gap-2">
                      <span className="min-w-0 truncate text-[15px] font-medium">{ad}</span>
                      {x.yarim && (
                        <Badge tone="warn" className="shrink-0 self-center">
                          {t('perakende.yarim')}
                        </Badge>
                      )}
                      {x.label && <span className="tabular shrink-0 text-[13px] text-muted">#{x.no}</span>}
                    </p>
                    <p className="truncate text-xs text-muted">{joinMeta([fmtTime(x.parkedAt), t(x.items === 1 ? 'perakende.urunSayisiTek' : 'perakende.urunSayisi', { sayi: x.items }), x.parkedBy])}</p>
                  </div>
                  <span className="tabular text-right text-[15px] font-semibold">{tl(x.total)}</span>
                  <Button
                    size="sm"
                    className="max-sm:col-span-2"
                    aria-label={t(x.yarim ? 'perakende.yarimAcAdi' : 'perakende.geriCagirAdi', { ad: x.label ? `${x.label} #${x.no}` : ad })}
                    aria-describedby={engel && !x.yarim ? nedenId : undefined}
                    disabled={(!!engel && !x.yarim) || mesgul}
                    loading={mesgul && secilen === x.id}
                    onClick={() => {
                      setSecilen(x.id);
                      (x.yarim ? onAc : onGeriCagir)(x);
                    }}
                  >
                    {t(x.yarim ? 'perakende.yarimAc' : 'perakende.geriCagir')}
                  </Button>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </Modal>
  );
}

/** "Satışı beklet": isteğe bağlı kısa ad ve onay. Fareli kasada odak adda, Enter bekletir; dokunmatikte ekran klavyesi kendiliğinden açılmaz */
export function BekletPenceresi({ open, onClose, mesgul, onBeklet }: { open: boolean; onClose: () => void; mesgul: boolean; onBeklet: (ad: string) => void }) {
  const t = useT();
  const fareli = useFinePointer();
  const formId = useId();
  const [ad, setAd] = useState('');
  const alan = useRef<HTMLInputElement>(null);
  // Pencere İşlemler menüsünün yerine açılır: kapanan menü odağı kendi düğmesine geri verir ve `autoFocus` ezilir. Bu
  // etki pencerenin kendi odağından sonra koşar
  useEffect(() => {
    if (!open) return;
    setAd('');
    if (fareli) alan.current?.focus();
  }, [open, fareli]);
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('perakende.bekletBaslik')}
      subtitle={t('perakende.bekletAlt')}
      size="sm"
      footer={
        <Button type="submit" form={formId} variant="ink" block loading={mesgul}>
          {t('perakende.beklet')}
        </Button>
      }
    >
      <form
        id={formId}
        className="p-5 sm:px-6"
        onSubmit={(e) => {
          e.preventDefault();
          onBeklet(ad);
        }}
      >
        <Field label={t('perakende.bekletAd')} hint={t('perakende.bekletAdIpucu')}>
          <Input ref={alan} value={ad} onChange={(e) => setAd(e.target.value)} maxLength={AD_EN_COK} placeholder={t('perakende.bekletAdOrnek')} enterKeyHint="done" />
        </Field>
      </form>
    </Modal>
  );
}
