import { Minus, Plus, Trash2 } from 'lucide-react';
import { memo, type ReactNode, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { type BaskiOlcusu, type Etiket, etiketTuru, type EtiketTuru, KOPYA_EN_COK } from '@shared/etiket';
import type { CizilmemeNedeni } from '@shared/etiket-barkod';
import { barkodSorunu } from '@shared/etiket-cizim';
import type { EtiketOnizlemeDTO, EtiketUrunuDTO } from '@shared/etiket-ekrani';
import { tl } from '@shared/money';
import { panelUrunAdresi } from '@shared/urun-kaynagi';
import { Button, IconButton } from '@/components/ui/Button';
import { NumberInput, Segmented } from '@/components/ui/Field';
import { Badge } from '@/components/ui/misc';
import { useBoot } from '@/lib/boot';
import { cn } from '@/lib/cn';
import { basilir, etiketCikar, etiketEskisi, etiketKopyasi, type EtiketSatiri, etiketSayildi, eskiBasilir, sayilmali, sorulur, turuSecilir } from '@/lib/etiket-listesi';
import { joinMeta } from '@/lib/text';
import { onizlemeNotlari } from './EtiketResmi';
import { type EtiketAnahtari, useEtiketT } from './metin';
import { RaftakiSayi } from './RaftakiSayi';

/** Uzun listede bir kerede çizilen satır */
const PARCA = 100;

const BARKOD_NOTU: Record<CizilmemeNedeni, EtiketAnahtari> = { yok: 'etiket.barkodYok', saglama: 'etiket.barkodBozuk', karakter: 'etiket.barkodKarakter', uzun: 'etiket.barkodUzun' };

export type UrunBilgisi = EtiketOnizlemeDTO['etiketler'][number];

/** Satırın önizlenen etiketi: ürün etiketi ya da indirim etiketi. Hangisinin basılacağı sorulan ve seçilmeyen üründe ikisi */
export function satirinEtiketleri(s: EtiketSatiri, bilgi: UrunBilgisi | undefined, yanit: boolean | null): Etiket[] {
  if (!bilgi?.etiket) return [];
  const [indirim, urun] = [bilgi.etiket, { ...bilgi.etiket, eskiFiyat: null }];
  if (!bilgi.urun?.eski) return [urun];
  return s.eski === null && yanit === null && sorulur(bilgi.urun) ? [indirim, urun] : [eskiBasilir(s, bilgi.urun, yanit) ? indirim : urun];
}

const TURLER: readonly EtiketTuru[] = ['indirim', 'urun'];

/**
 * Basılacak etiketlerin satırları: ürün, fiyat, etiket sayısı, satırın kendi etiketi (`turuSecilir`) ve etikette eksik kalacak
 * olanın nedeni. Raftaki etiketinin sayısı kişiye gizli üründe sayı alanı boş gelir (`RaftakiSayi`). `onizleme`: dar ekranda seçili satırın içinde açılan resim
 */
export function EtiketSatirlari({ satirlar, bilgi, yanit, secili, olcu, onSec, onizleme }: { satirlar: EtiketSatiri[]; bilgi: Map<string, UrunBilgisi>; yanit: boolean | null; secili: string | null; olcu: BaskiOlcusu; onSec: (productId: string) => void; onizleme?: ReactNode }) {
  const t = useEtiketT();
  const [sinir, setSinir] = useState(PARCA);
  const cok = satirlar.filter((s) => basilir(bilgi.get(s.productId)?.urun) && sorulur(bilgi.get(s.productId)!.urun)).length > 1;
  return (
    <>
      {/* Son satır kartın dibi: seçili satırın zemini kartın yuvarlak köşesinden taşmaz */}
      <ul className={cn('divide-y divide-[var(--admin-divider)]', satirlar.length <= sinir && '[&>li:last-child]:rounded-b-[calc(var(--r-card)-1px)]')} data-etiket-listesi>
        {satirlar.slice(0, sinir).map((s) => (
          <Satir key={s.productId} s={s} bilgi={bilgi.get(s.productId)} yanit={yanit} turSecilir={turuSecilir(s, bilgi.get(s.productId)?.urun, yanit, cok)} secik={s.productId === secili} olcu={olcu} onSec={onSec} onizleme={s.productId === secili ? onizleme : undefined} />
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

const Satir = memo(function Satir({ s, bilgi, yanit, turSecilir, secik, olcu, onSec, onizleme }: { s: EtiketSatiri; bilgi: UrunBilgisi | undefined; yanit: boolean | null; turSecilir: boolean; secik: boolean; olcu: BaskiOlcusu; onSec: (productId: string) => void; onizleme?: ReactNode }) {
  const t = useEtiketT();
  const { productId: id, kopya } = s;
  const u = bilgi?.urun;
  const ad = u?.ad ?? '…';
  const eskiyle = eskiBasilir(s, u, yanit);
  const etiketler = useMemo(() => satirinEtiketleri(s, bilgi, yanit), [s, bilgi, yanit]);
  // Barkodu ayarla kaldırılan indirim etiketinde barkodun eksiği söylenmez
  const sorun = etiketler.map((e) => barkodSorunu(e.barkod, olcu, etiketTuru(e))).find((x) => x !== null);
  const eksikler = useMemo(() => (basilir(bilgi?.urun) ? onizlemeNotlari(etiketler, olcu, t) : []), [bilgi, etiketler, olcu, t]);
  const notlar = [sayilmali(s, u) && t('etiket.raf.sayiGizli'), bilgi && !u && t('etiket.liste.satistaDegil'), u && u.fiyat <= 0 && t('etiket.liste.fiyatSifir'), sorun && t(BARKOD_NOTU[sorun]), ...eksikler, s.dolu?.not ? t(`etiket.sayi.not.${s.dolu.not}`, { adet: s.dolu.adet ?? 0, n: KOPYA_EN_COK }) : kopya >= KOPYA_EN_COK && t('etiket.liste.enCok', { n: KOPYA_EN_COK })].filter((x): x is string => !!x);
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
            {s.gelen && <span className="tabular block text-xs text-muted">{t('etiket.sayi.gelenBilgi', { adet: `${s.gelen.adet}${u?.birim ? ` ${u.birim.replace('/', '').trim()}` : ''}` })}</span>}
            {u && (
              <span className="tabular mt-0.5 flex flex-wrap items-center gap-x-2 text-sm">
                <span className="font-semibold">
                  {tl(u.fiyat)}
                  {u.birim && ` ${u.birim}`}
                </span>
                {eskiyle && <s className="text-muted">{tl(u.eski!.tutar)}</s>}
                {eskiyle && u.eski!.kaynak === 'son' && <span className="text-xs text-muted">{t('etiket.liste.eskiSon')}</span>}
                {u.gizli && <Badge>{t('etiket.liste.gizli')}</Badge>}
              </span>
            )}
          </button>
          <div className="flex items-center gap-1">
            {u?.sayiGizli ? (
              <RaftakiSayi ad={ad} sayi={s.sayildi ? kopya : null} onSayi={(n) => etiketSayildi(id, n)} />
            ) : (
              <>
                <IconButton variant="secondary" size="lg" label={t('etiket.liste.azalt', { ad })} disabled={kopya <= 1} onClick={() => etiketKopyasi(id, kopya - 1)}>
                  <Minus className="size-4" />
                </IconButton>
                <NumberInput value={kopya} min={1} max={KOPYA_EN_COK} commitOnChange clampOnChange onCommit={(n) => etiketKopyasi(id, n)} aria-label={t('etiket.liste.adet', { ad })} className="h-12 w-16 text-center" />
                <IconButton variant="secondary" size="lg" label={t('etiket.liste.artir', { ad })} disabled={kopya >= KOPYA_EN_COK} onClick={() => etiketKopyasi(id, kopya + 1)}>
                  <Plus className="size-4" />
                </IconButton>
              </>
            )}
            <IconButton size="lg" label={t('etiket.liste.kaldir', { ad })} onClick={() => etiketCikar(id)}>
              <Trash2 className="size-4" />
            </IconButton>
          </div>
        </div>
        {onizleme && <div className="mt-3">{onizleme}</div>}
      </div>
      {turSecilir && (
        <div className="mt-2">
          <Segmented<EtiketTuru> value={eskiyle ? 'indirim' : 'urun'} onChange={(v) => etiketEskisi(id, v === 'indirim')} options={TURLER.map((value) => ({ value, label: t(`etiket.tur.${value}`) }))} label={t('etiket.liste.tur', { ad })} />
        </div>
      )}
      {notlar.map((n) => (
        <p key={n} className="mt-1 text-xs text-warning-ink">
          {n}
        </p>
      ))}
    </li>
  );
});

/**
 * İndirimde olmayan ürünün önizlemesinin altındaki satır: indirim etiketi neden yok ve (`fiyatVerir`) indirimin verildiği yer.
 * Etikete elle fiyat yazılmaz: fiyat ürünün kendi yerinde değişir (panel ya da kasada açılan üründe Yönetim › Ürünler)
 */
export function IndirimNotu({ u, fiyatVerir }: { u: EtiketUrunuDTO; fiyatVerir: boolean }) {
  const t = useEtiketT();
  const boot = useBoot();
  const adres = panelUrunAdresi(u, boot.integrations.panel);
  const sinif = 'inline-flex min-h-11 items-center font-medium underline underline-offset-2';
  return (
    <p className="flex flex-wrap items-center gap-x-3 text-[13px]">
      <span className="text-muted">{t('etiket.onizleme.yalnizIndirimde')}</span>
      {!fiyatVerir || (!adres && u.extSource) ? null : adres ? (
        <a href={adres} target="_blank" rel="noreferrer" className={sinif}>
          {t('etiket.liste.indirimliFiyat')}
        </a>
      ) : (
        <Link to={`/yonetim/menu?urun=${encodeURIComponent(u.productId)}`} className={sinif}>
          {t('etiket.liste.indirimliFiyat')}
        </Link>
      )}
    </p>
  );
}
