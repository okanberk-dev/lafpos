import { type UseQueryResult, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronDown, Download, PackageCheck, RotateCcw, Trash2 } from 'lucide-react';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { TEMIZ_SOZLERI, temizSozuMu } from '@shared/deneme-temiz';
import type { DenemeGunleriDTO, DenemeStatusDTO, DenemeStokOnizlemeDTO, DenemeStokSatiriDTO, DenemeTemizOnizlemeDTO } from '@shared/types';
import { Button } from '@/components/ui/Button';
import { Field, Input, Toggle } from '@/components/ui/Field';
import { ListSkeleton, Notice } from '@/components/ui/misc';
import { ApiError, errorMessage, get, getToken } from '@/lib/api';
import { cn } from '@/lib/cn';
import { type Ceviri, useDilDegeri, useT } from '@/lib/dil';
import { sayi } from '@/lib/rapor-bicim';
import { toast } from '@/lib/toast';
import { adListesi } from './StokSonucu';

/**
 * "Denemeyi bitir" penceresinin stoğu korunan mağazadaki parçaları (docs/03-ENTEGRASYON.md §4.3; pencerenin kendisi
 * DenemeCard.tsx). Sayılar sunucunun önizlemesindendir ve bitirme isteği onların parmak izini taşır: pencerede yazan ile
 * olan ayrılamaz. Yalnız satışları silen yol ile stoğu da silen temiz başlangıç ayrı uçlara gider; temiz başlangıç kapalı
 * bir satırdır, açılınca yazılı söz ister, kapanınca söz unutulur; kasa onu artık sunmuyorsa kendiliğinden kapanır
 */
export const STOKLU_YOL = '/admin/deneme/bitir-stoklu';
export const TEMIZ_YOL = '/admin/deneme/temiz-baslangic';

/** Listede en çok bu kadar satır çizilir (karar verilemeyenlerin hepsi her zaman); tamamı dosyada */
const LISTE_EN_COK = 100;

/** "Denemeyi bitir"in durum sorgusu; önizlemeler onun altındadır */
const DURUM = ['admin', 'deneme'];

export interface StokluBitirme {
  temiz: boolean;
  /** Yarım kalmış geçişte gerçek görünen günler de siliniyor (önizleme onlarla) */
  purgeReal: boolean;
  setTemiz: (v: boolean) => void;
  /** Durum ve önizleme yeniden sorulur */
  yenile: () => void;
  onizleme: UseQueryResult<DenemeStokOnizlemeDTO>;
  temizlik: UseQueryResult<DenemeTemizOnizlemeDTO>;
  gordum: boolean;
  setGordum: (v: boolean) => void;
  soz: string;
  setSoz: (v: string) => void;
  /** Önizlemenin gün aralıkları; o gelmediyse durum yanıtındakiler geçerli */
  gunler?: DenemeGunleriDTO;
  /** Gösterilen sayılar duruyor: PIN ve düğme ancak o zaman */
  hazir: boolean;
  /** Listeye bakılmadı ya da söz yazılmadı */
  eksik: 'liste' | 'soz' | null;
  /** Seçilen yolun adresi ve gösterilen sayılarla gövdesi */
  istek: () => { yol: string; govde: Record<string, unknown> };
}

/** Sayfa yeni, kasanın sunucusu eski: önizleme silineceklerin hepsini saymaz, bitirilmez */
const eksikOnizleme = (o: Partial<DenemeStokOnizlemeDTO>) => !o.ek || !o.gunler;

/** Önizleme, "Listeyi gördüm" ve temiz başlangıcın sözü. Sayılar değişince işaret ve söz düşer: yenisine yeniden bakılır */
export function useStokluBitirme(stoklu: boolean, purgeReal: boolean, temizSunulur: boolean): StokluBitirme {
  const qc = useQueryClient();
  const [secilen, setSecilen] = useState(false);
  // Pencere açıkken gerçek gün ya da belge gelmiş olabilir: satır kalkınca yol da stoğu koruyana döner
  const temiz = secilen && temizSunulur;
  const [gorulen, setGorulen] = useState<string | null>(null);
  const [yazilan, setYazilan] = useState({ parmak: '', soz: '' });
  const setTemiz = (v: boolean) => {
    setYazilan({ parmak: '', soz: '' });
    setSecilen(v);
  };
  if (secilen && !temizSunulur) setTemiz(false);
  // Durum yanıtı bellekte beklemiş olabilir
  useEffect(() => {
    if (stoklu) void qc.invalidateQueries({ queryKey: DURUM, exact: true });
  }, [qc, stoklu]);
  // Pencere her açılışta yeni sorar; eski sayı bellekte beklemez
  const taze = { gcTime: 0, staleTime: 0, retry: false } as const;
  const onizle = async () => {
    const o = await get<DenemeStokOnizlemeDTO>(`${STOKLU_YOL}${purgeReal ? '?purgeReal=1' : ''}`);
    qc.setQueryData<DenemeStatusDTO>(DURUM, (d) => d && { ...d, ...o.gunler });
    return o;
  };
  const onizleme = useQuery({ queryKey: ['admin', 'deneme', 'bitir-stoklu', purgeReal], queryFn: onizle, enabled: stoklu && !temiz, ...taze });
  const temizlik = useQuery({ queryKey: ['admin', 'deneme', 'temiz-baslangic'], queryFn: () => get<DenemeTemizOnizlemeDTO>(TEMIZ_YOL), enabled: stoklu && temiz, ...taze });
  // Yenilenemeyen önizlemenin eski sayıları gösterilmez
  const o = temiz || onizleme.isError || !onizleme.data || eksikOnizleme(onizleme.data) ? undefined : onizleme.data;
  const s = temizlik.isError ? undefined : temizlik.data;
  const gordum = !!o && gorulen === o.parmak;
  const soz = s && yazilan.parmak === s.parmak ? yazilan.soz : '';
  return {
    temiz,
    purgeReal,
    setTemiz,
    yenile: () => void qc.invalidateQueries({ queryKey: DURUM }),
    gunler: o?.gunler,
    onizleme,
    temizlik,
    gordum,
    setGordum: (v) => setGorulen(v && o ? o.parmak : null),
    soz,
    setSoz: (v) => s && setYazilan({ parmak: s.parmak, soz: v }),
    hazir: temiz ? !!s : !!o,
    eksik: temiz ? (temizSozuMu(soz) ? null : 'soz') : o?.listeGorulmeli && !gordum ? 'liste' : null,
    istek: () => (temiz ? { yol: TEMIZ_YOL, govde: { stokSil: true, soz, parmak: s?.parmak } } : { yol: STOKLU_YOL, govde: { parmak: o?.parmak, ...(gordum ? { gordum: true } : {}), ...(purgeReal ? { purgeReal: true } : {}) } }),
  };
}

/** Sayfa yeni, kasanın sunucusu eski: stoğu koruyan yol yok ya da eksik, bitirme düğmesi de yok. Kartlarda ve pencerede aynı söz */
export function StokKorunuyor() {
  const t = useT();
  return (
    <Notice tone="warn" title={t('deneme.stokKorunuyor')}>
      {t('hata.stok_korunuyor')}
    </Notice>
  );
}

/** Pencerenin üstü: kalanlar (yeşil), silinenler (kırmızı); temiz başlangıçta ikisi de kırmızı. Alınamazsa nedeni ve ne yapılacağı */
export function StokluKutular({ b, status, ayrica }: { b: StokluBitirme; status: DenemeStatusDTO; /** "Ayrıca" listesinin pencereden gelen satırları */ ayrica: ReactNode }) {
  const t = useT();
  const dil = useDilDegeri();
  const n = (v: number) => sayi(v, dil);
  const q = b.temiz ? b.temizlik : b.onizleme;
  const ust = useRef<HTMLDivElement>(null);
  // Temiz başlangıç alttan açılır: silinecek sayılar görülsün diye pencere başa döner
  const onceki = useRef(b.temiz);
  useEffect(() => {
    if (onceki.current === b.temiz) return;
    onceki.current = b.temiz;
    ust.current?.focus();
    ust.current?.scrollIntoView({ block: 'start' });
  }, [b.temiz]);
  const o = b.temiz ? undefined : b.onizleme.data;
  const s = b.temiz ? b.temizlik.data : undefined;
  return (
    <div ref={ust} tabIndex={-1} className="grid gap-3 outline-none">
      {q.isError ? (
        <Notice
          tone="warn"
          role="alert"
          title={t('deneme.stoklu.simdiOlmaz')}
          action={
            <Button size="sm" icon={<RotateCcw className="size-4" />} loading={q.isFetching} onClick={b.yenile}>
              {t('ui.yenidenDene')}
            </Button>
          }
        >
          {errorMessage(q.error, dil)}
        </Notice>
      ) : o && eksikOnizleme(o) ? (
        <StokKorunuyor />
      ) : o ? (
        <Kalanlar o={o} b={b} status={status} ayrica={ayrica} />
      ) : s ? (
        <>
          <Notice tone="danger" icon={<Trash2 />} title={t('deneme.temiz.stokSilinir')}>
            <p className="tabular">{stokCumlesi(t, n, s.stok)}</p>
            <p className="tabular mt-1">{t('deneme.temiz.oteki', { hareket: n(s.hareket), musteri: n(s.stok.musteri) })}</p>
            {s.rezervasyon > 0 && <p className="tabular mt-1">{t('deneme.temiz.rezervasyon', { sayi: n(s.rezervasyon) })}</p>}
          </Notice>
          <Notice tone="danger" icon={<Trash2 />} title={t('deneme.temiz.satisSilinir')}>
            <p className="tabular">{satisCumlesi(t, n, s.silinen)}</p>
            <FisVePlatform x={s} />
          </Notice>
          <section>
            <h3 className="font-semibold">{t('deneme.ayrica')}</h3>
            <ul className="mt-1.5 list-disc space-y-0.5 pl-5 text-ink-2">
              <li>{t('deneme.temiz.kalan')}</li>
              <li>{t('deneme.ayrica.stok')}</li>
              <li>{t('deneme.sil.denetim', { sayi: n(s.denetim) })}</li>
              {ayrica}
            </ul>
          </section>
        </>
      ) : (
        <ListSkeleton rows={3} className="p-0" />
      )}
    </div>
  );
}

type Sayi = (v: number) => string;
const stokCumlesi = (t: Ceviri, n: Sayi, k: DenemeStokOnizlemeDTO['kalan']) =>
  t('deneme.stoklu.kalan', { sayim: n(k.sayim), malKabul: n(k.malKabul), cikis: n(k.cikis), transfer: n(k.transfer), urun: n(k.urun), adet: n(k.adet) });
const satisCumlesi = (t: Ceviri, n: Sayi, x: DenemeStokOnizlemeDTO['silinen']) =>
  t('deneme.stoklu.silinen', { adisyon: n(x.satis), odeme: n(x.odeme), iade: n(x.iade), gun: n(x.gun), hareket: n(x.kasaHareketi) });

/** Bir ürünün Mağaza'da ve depolarda ayrı satırı olabilir */
const urunSayisi = (liste: DenemeStokSatiriDTO[]) => new Set(liste.map((x) => x.productId)).size;

/** Satışlarla giden yazarkasa fişleri ve paket siparişleri, varsa: iki yolun kırmızı kutusunda aynı */
function FisVePlatform({ x }: { x: { fis: number; platform: number } }) {
  const t = useT();
  const dil = useDilDegeri();
  return (
    <>
      {x.fis > 0 && <p className="tabular mt-1">{t('deneme.stoklu.fis', { sayi: sayi(x.fis, dil) })}</p>}
      {x.platform > 0 && <p className="tabular mt-1">{t('deneme.stoklu.platform', { sayi: sayi(x.platform, dil) })}</p>}
    </>
  );
}

function Kalanlar({ o, b, status, ayrica }: { o: DenemeStokOnizlemeDTO; b: StokluBitirme; status: DenemeStatusDTO; ayrica: ReactNode }) {
  const t = useT();
  const dil = useDilDegeri();
  const n = (v: number) => sayi(v, dil);
  const [acik, setAcik] = useState(false);
  // Rafta sayılması gereken ürün varsa liste kendiliğinden açıktır
  const listeAcik = acik || o.listeGorulmeli;
  const silinecek = Object.values(o.silinen).some((v) => v > 0);
  return (
    <>
      <Notice tone="success" icon={<PackageCheck />} title={t('deneme.stoklu.kalir')}>
        <p className="tabular">{stokCumlesi(t, n, o.kalan)}</p>
        <p className="tabular mt-1">{t('deneme.stoklu.oteki', { musteri: n(o.kalan.musteri) })}</p>
        {status.finalizeOnly && status.realDays > 0 && !b.purgeReal && <p className="tabular mt-1">{t('deneme.gercekGunler', { sayi: n(status.realDays) })}</p>}
      </Notice>
      {silinecek ? (
        <Notice tone="danger" icon={<Trash2 />} title={t('deneme.stoklu.silinir')}>
          <p className="tabular">{satisCumlesi(t, n, o.silinen)}</p>
          <FisVePlatform x={o.ek} />
        </Notice>
      ) : (
        <p className="text-ink-2">{t('deneme.stoklu.silinecekYok')}</p>
      )}
      {o.liste.length > 0 && (
        <section className="rounded-2xl border border-line px-4 py-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="tabular min-w-0 flex-1 basis-56">{o.degisen > 0 ? t('deneme.stoklu.degisecek', { n: n(o.degisen) }) : t('deneme.stoklu.bakilacak', { n: n(urunSayisi(o.liste)) })}</p>
            {!o.listeGorulmeli && (
              <Button size="sm" variant="secondary" aria-expanded={listeAcik} onClick={() => setAcik((v) => !v)}>
                {t(listeAcik ? 'deneme.stoklu.listeGizle' : 'deneme.stoklu.listeGor')}
              </Button>
            )}
          </div>
          {listeAcik && <DegisenUrunler o={o} purgeReal={b.purgeReal} />}
          {o.listeGorulmeli && (
            <div className="mt-3 border-t border-line pt-3">
              <Toggle block checked={b.gordum} onChange={b.setGordum} label={t('deneme.stoklu.gordum')} hint={t('deneme.stoklu.gordumIpucu')} />
            </div>
          )}
        </section>
      )}
      {o.panelDisi.length > 0 && <Notice tone="info">{t('denemeGunu.stok.panelDisi', { liste: adListesi(t, o.panelDisi) })}</Notice>}
      <section>
        <h3 className="font-semibold">{t('deneme.ayrica')}</h3>
        <ul className="mt-1.5 list-disc space-y-0.5 pl-5 text-ink-2">
          {o.ek.musteri > 0 && <li>{t(status.finalizeOnly ? 'deneme.stoklu.musteriGecis' : 'deneme.stoklu.musteri')}</li>}
          {o.ek.rezervasyon > 0 && <li>{t('deneme.stoklu.rezervasyon', { sayi: n(o.ek.rezervasyon) })}</li>}
          {o.ek.denetim > 0 && <li>{t('deneme.stoklu.denetim', { sayi: n(o.ek.denetim) })}</li>}
          {ayrica}
        </ul>
      </section>
    </>
  );
}

const notu = (t: Ceviri, x: DenemeStokSatiriDTO) => (x.belirsiz ? t('deneme.stok.belirsiz') : x.rafaBak ? t('deneme.stok.rafaBak') : t(`deneme.stok.neden.${x.neden}`));

/** Adedi değişecek ürünler: önce karar verilemeyenler, sonra rafta bakılacaklar (sunucunun sırası); tamamı CSV olarak */
function DegisenUrunler({ o, purgeReal }: { o: DenemeStokOnizlemeDTO; purgeReal: boolean }) {
  const t = useT();
  const dil = useDilDegeri();
  const n = (v: number) => sayi(v, dil);
  const [indiriliyor, setIndiriliyor] = useState(false);
  const gorunen = o.liste.slice(0, Math.max(LISTE_EN_COK, o.liste.filter((x) => x.belirsiz).length));
  const indir = async () => {
    setIndiriliyor(true);
    try {
      const res = await fetch(`/api${STOKLU_YOL}.csv?${new URLSearchParams({ dil, ...(purgeReal ? { purgeReal: '1' } : {}) })}`, { headers: { authorization: `Bearer ${getToken()}` } }).catch(() => null);
      if (!res?.ok) {
        const g = (await res?.json().catch(() => null)) as Record<string, unknown> | null;
        toast.err(res && g?.error ? errorMessage(new ApiError(res.status, String(g.error), typeof g.code === 'string' ? g.code : null, g)) : t('rapor.csvAlinamadi'));
        return;
      }
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement('a');
      a.href = url;
      a.download = (res.headers.get('content-disposition') ?? '').match(/filename="([^"]+)"/)?.[1] ?? `asilpos-${t('deneme.stok.csv.dosya')}.csv`;
      // Belgeye bağlı bağlantı: Safari bağsız bağlantının tıklamasını yok sayar
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } finally {
      setIndiriliyor(false);
    }
  };
  return (
    <div className="mt-3">
      <ul aria-label={t('deneme.stoklu.liste')} tabIndex={0} className="max-h-72 divide-y divide-line overflow-y-auto border-y border-line">
        {gorunen.map((x) => (
          <li key={`${x.productId}:${x.depo?.id ?? ''}`} className="flex items-start justify-between gap-3 py-2">
            <div className="min-w-0">
              <p className="break-words font-medium">{x.name}</p>
              <p className="break-words text-[13px] text-muted">{[x.barcode ?? x.sku, x.depo?.name].filter(Boolean).join(' · ')}</p>
              <p className={cn('text-[13px]', x.belirsiz ? 'font-semibold text-[var(--admin-warning)]' : 'text-muted')}>{notu(t, x)}</p>
            </div>
            <p className="tabular shrink-0 whitespace-nowrap font-semibold">{t('deneme.stoklu.adet', { once: n(x.once), sonra: n(x.sonra) })}</p>
          </li>
        ))}
      </ul>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
        <p className="tabular text-[13px] text-muted">{gorunen.length < o.liste.length ? t('deneme.stoklu.dahasi', { n: n(urunSayisi(o.liste.slice(gorunen.length))) }) : ''}</p>
        <Button size="sm" variant="secondary" icon={<Download className="size-4" />} loading={indiriliyor} onClick={() => void indir()}>
          {t('stok.csvIndir')}
        </Button>
      </div>
    </div>
  );
}

/** En alttaki kapalı satır: temiz başlangıç. Açıkken yazılı söz istenir */
export function TemizSatiri({ b, tried, disabled }: { b: StokluBitirme; tried: boolean; disabled: boolean }) {
  const t = useT();
  const dil = useDilDegeri();
  const soz = TEMIZ_SOZLERI[dil === 'tr' ? 'tr' : 'en'];
  return (
    <section className={cn('rounded-2xl border', b.temiz ? 'border-[var(--admin-danger-line)]' : 'border-line')}>
      <button type="button" aria-expanded={b.temiz} disabled={disabled} onClick={() => b.setTemiz(!b.temiz)} className="flex min-h-12 w-full items-center justify-between gap-3 rounded-2xl px-4 py-3 text-left text-[13px] font-medium text-ink-2 hover:text-ink">
        {t('deneme.temiz.ac')}
        <ChevronDown aria-hidden="true" className={cn('size-4 shrink-0 transition-transform motion-reduce:transition-none', b.temiz && 'rotate-180')} />
      </button>
      {b.temiz && (
        <div className="grid gap-3 px-4 pb-4">
          <p className="text-ink-2">{t('deneme.temiz.aciklama')}</p>
          {b.hazir && (
            <Field label={t('deneme.temiz.yaz', { soz })} error={tried && b.eksik === 'soz' ? t('hata.soz_yanlis') : null}>
              <Input value={b.soz} onChange={(e) => b.setSoz(e.target.value)} maxLength={40} autoCapitalize="characters" autoCorrect="off" spellCheck={false} />
            </Field>
          )}
        </div>
      )}
    </section>
  );
}
