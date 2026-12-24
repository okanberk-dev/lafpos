import { Minus, Plus, Trash2 } from 'lucide-react';
import { memo, type ReactNode, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { type Etiket, type EtiketRulosu, KOPYA_EN_COK } from '@shared/etiket';
import type { CizilmemeNedeni } from '@shared/etiket-barkod';
import { barkodSorunu } from '@shared/etiket-cizim';
import type { EtiketOnizlemeDTO, EtiketUrunuDTO } from '@shared/etiket-ekrani';
import { tl } from '@shared/money';
import { panelUrunAdresi } from '@shared/urun-kaynagi';
import { Button, IconButton } from '@/components/ui/Button';
import { NumberInput, Toggle } from '@/components/ui/Field';
import { Badge } from '@/components/ui/misc';
import { useBoot } from '@/lib/boot';
import { cn } from '@/lib/cn';
import { basilir, etiketCikar, etiketEskisi, etiketKopyasi, type EtiketSatiri, eskiBasilir } from '@/lib/etiket-listesi';
import { joinMeta } from '@/lib/text';
import { onizlemeNotlari } from './EtiketResmi';
import { type EtiketAnahtari, useEtiketT } from './metin';

/** Uzun listede bir kerede çizilen satır */
const PARCA = 100;

const BARKOD_NOTU: Record<CizilmemeNedeni, EtiketAnahtari> = { yok: 'etiket.barkodYok', saglama: 'etiket.barkodBozuk', karakter: 'etiket.barkodKarakter', uzun: 'etiket.barkodUzun' };

export type UrunBilgisi = EtiketOnizlemeDTO['etiketler'][number];

/** Satırın basılacak etiketi: eski fiyat yalnız basılacaksa durur */
export const satirinEtiketi = (s: EtiketSatiri, bilgi: UrunBilgisi | undefined, yanit: boolean | null): Etiket | null =>
  bilgi?.etiket ? { ...bilgi.etiket, eskiFiyat: eskiBasilir(s, bilgi.urun, yanit) ? bilgi.etiket.eskiFiyat : null } : null;

/**
 * Basılacak etiketlerin satırları: ürün, fiyat, etiket sayısı, eski fiyat anahtarı ve etikette eksik kalacak olanın nedeni.
 * `onizleme`: dar ekranda seçili satırın içinde açılan resim
 */
export function EtiketSatirlari({ satirlar, bilgi, yanit, secili, rulo, fiyatVerir, onSec, onizleme }: { satirlar: EtiketSatiri[]; bilgi: Map<string, UrunBilgisi>; yanit: boolean | null; secili: string | null; rulo: EtiketRulosu; fiyatVerir: boolean; onSec: (productId: string) => void; onizleme?: ReactNode }) {
  const t = useEtiketT();
  const [sinir, setSinir] = useState(PARCA);
  return (
    <>
      <ul className="divide-y divide-[var(--admin-divider)]" data-etiket-listesi>
        {satirlar.slice(0, sinir).map((s) => (
          <Satir key={s.productId} s={s} bilgi={bilgi.get(s.productId)} yanit={yanit} secik={s.productId === secili} rulo={rulo} fiyatVerir={fiyatVerir} onSec={onSec} onizleme={s.productId === secili ? onizleme : undefined} />
        ))}
      </ul>
      {satirlar.length > sinir && (
        <div className="p-3 text-center">
          <Button onClick={() => setSinir((n) => n + PARCA)}>{t('stok.dahaFazla')}</Button>
        </div>
      )}
    </>
  );
}

const Satir = memo(function Satir({ s, bilgi, yanit, secik, rulo, fiyatVerir, onSec, onizleme }: { s: EtiketSatiri; bilgi: UrunBilgisi | undefined; yanit: boolean | null; secik: boolean; rulo: EtiketRulosu; fiyatVerir: boolean; onSec: (productId: string) => void; onizleme?: ReactNode }) {
  const t = useEtiketT();
  const { productId: id, kopya } = s;
  const u = bilgi?.urun;
  const ad = u?.ad ?? '…';
  const eskiyle = eskiBasilir(s, u, yanit);
  const sorun = u ? barkodSorunu(u.barkod, rulo) : null;
  const eksikler = useMemo(() => {
    const etiket = basilir(bilgi?.urun) ? satirinEtiketi(s, bilgi, yanit) : null;
    return etiket ? onizlemeNotlari(etiket, rulo) : [];
  }, [s, bilgi, yanit, rulo]);
  const notlar = [bilgi && !u && t('etiket.liste.satistaDegil'), u && u.fiyat <= 0 && t('etiket.liste.fiyatSifir'), sorun && t(BARKOD_NOTU[sorun]), ...eksikler.map((k) => t(k)), kopya >= KOPYA_EN_COK && t('etiket.liste.enCok', { n: KOPYA_EN_COK })].filter((x): x is string => !!x);
  return (
    <li className={cn('px-5 py-3', secik && 'bg-hover')} data-urun={id}>
      <div data-satir-ust className="scroll-my-4">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <button type="button" onClick={() => onSec(id)} aria-label={t('etiket.liste.goster', { ad })} aria-pressed={secik} className="min-h-11 min-w-0 flex-[1_1_12rem] text-left">
            <span className="block text-sm font-medium [overflow-wrap:anywhere]">{ad}</span>
            {u && (
              <span className="block text-xs text-muted [overflow-wrap:anywhere]">
                {joinMeta([u.nitelik || null, u.barkod ?? u.sku])}
              </span>
            )}
            {u && (
              <span className="tabular mt-0.5 flex flex-wrap items-center gap-x-2 text-sm">
                <span className="font-semibold">
                  {tl(u.fiyat)}
                  {u.birim && ` ${u.birim}`}
                </span>
                {eskiyle && <s className="text-muted">{tl(u.eski!.tutar)}</s>}
                {u.gizli && <Badge>{t('etiket.liste.gizli')}</Badge>}
              </span>
            )}
          </button>
          <div className="flex items-center gap-1">
            <IconButton variant="secondary" size="lg" label={t('etiket.liste.azalt', { ad })} disabled={kopya <= 1} onClick={() => etiketKopyasi(id, kopya - 1)}>
              <Minus className="size-4" />
            </IconButton>
            <NumberInput value={kopya} min={1} max={KOPYA_EN_COK} commitOnChange clampOnChange onCommit={(n) => etiketKopyasi(id, n)} aria-label={t('etiket.liste.adet', { ad })} className="h-12 w-16 text-center" />
            <IconButton variant="secondary" size="lg" label={t('etiket.liste.artir', { ad })} disabled={kopya >= KOPYA_EN_COK} onClick={() => etiketKopyasi(id, kopya + 1)}>
              <Plus className="size-4" />
            </IconButton>
            <IconButton size="lg" label={t('etiket.liste.kaldir', { ad })} onClick={() => etiketCikar(id)}>
              <Trash2 className="size-4" />
            </IconButton>
          </div>
        </div>
        {onizleme && <div className="mt-3">{onizleme}</div>}
      </div>
      {basilir(u) && u.eski && yanit !== null && <Toggle checked={eskiyle} onChange={(v) => etiketEskisi(id, v)} label={t('etiket.liste.eskiFiyat', { tutar: tl(u.eski.tutar) })} className="mt-1 min-h-11" />}
      {basilir(u) && !u.eski && fiyatVerir && <IndirimliFiyat u={u} acikla={secik} />}
      {notlar.map((n) => (
        <p key={n} className="mt-1 text-xs text-warning-ink">
          {n}
        </p>
      ))}
    </li>
  );
});

/** Etikete elle fiyat yazılmaz: fiyat ürünün kendi yerinde değişir (panel ya da kasada açılan üründe Yönetim › Ürünler) */
function IndirimliFiyat({ u, acikla }: { u: EtiketUrunuDTO; acikla: boolean }) {
  const t = useEtiketT();
  const boot = useBoot();
  const adres = panelUrunAdresi(u, boot.integrations.panel);
  if (!adres && u.extSource) return null;
  const sinif = 'inline-flex min-h-11 items-center text-[13px] font-medium underline underline-offset-2';
  return (
    <p className="flex flex-wrap items-center gap-x-3">
      {adres ? (
        <a href={adres} target="_blank" rel="noreferrer" className={sinif}>
          {t('etiket.liste.indirimliFiyat')}
        </a>
      ) : (
        <Link to={`/yonetim/menu?urun=${encodeURIComponent(u.productId)}`} className={sinif}>
          {t('etiket.liste.indirimliFiyat')}
        </Link>
      )}
      {acikla && adres && <span className="text-xs text-muted">{t('etiket.liste.indirimliFiyatIpucu')}</span>}
    </p>
  );
}
