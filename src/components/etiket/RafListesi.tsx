import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ListPlus, Printer } from 'lucide-react';
import { useMemo, useState } from 'react';
import { IS_ETIKET_EN_COK } from '@shared/etiket';
import { RAF_LISTELERI, type RafListesiAdi, type RafListesiDTO, type RafSayilariDTO, type RafUrunuDTO } from '@shared/etiket-ekrani';
import { tl } from '@shared/money';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { Badge, EmptyState, ErrorState, ListSkeleton } from '@/components/ui/misc';
import { get, post } from '@/lib/api';
import { yazmaHatasi } from '@/lib/ekran-hatasi';
import { etiketleriTamamla, siganlar } from '@/lib/etiket-listesi';
import { joinMeta } from '@/lib/text';
import { toast } from '@/lib/toast';
import { useEtiketT } from './metin';
import { RaftakiSayi } from './RaftakiSayi';

/** Uzun listede bir kerede çizilen satır */
const PARCA = 100;
const KUTU = 'size-5 shrink-0 accent-[var(--admin-primary)]';

/** Raf listelerinin düğmeleri. "Fiyatı değişenler" boşken de durur (panel kişiyi ona yollar), öbürleri yalnız ürünü varken */
export function RafDugmeleri({ sayilar, onAc }: { sayilar: RafSayilariDTO | undefined; onAc: (ad: RafListesiAdi) => void }) {
  const t = useEtiketT();
  return RAF_LISTELERI.filter((ad) => ad === 'degisen' || !!sayilar?.[ad]).map((ad) => (
    <Button key={ad} size="lg" wrap data-raf={ad} onClick={() => onAc(ad)}>
      {t(`etiket.raf.${ad}`)}
      {!!sayilar?.[ad] && <span className="tabular text-muted"> {sayilar[ad]}</span>}
    </Button>
  ));
}

/** Listenin başı, bir işe sığabilecek kadar ürün: her üründen en az bir etiket çıkar, fazlası sonraki açılışta gelir */
async function listeyiAl(ad: RafListesiAdi): Promise<Pick<RafListesiDTO, 'satirlar' | 'toplam'>> {
  const satirlar: RafUrunuDTO[] = [];
  for (let sayfa = 1; ; sayfa++) {
    const r = await get<RafListesiDTO>(`/etiket/raf/urunler?liste=${ad}&sayfa=${sayfa}`);
    satirlar.push(...r.satirlar);
    if (!r.satirlar.length || satirlar.length >= r.toplam || satirlar.length >= IS_ETIKET_EN_COK) return { satirlar, toplam: r.toplam };
  }
}

/**
 * Raftaki etiketi eskimiş ürünlerin penceresi. Seçilenler basılacaklar listesine girer (hangi etiketin basılacağı orada
 * sorulur); indirimi bitenlerin ürün etiketi buradan basılır (`onBas`) ya da alttaki etiket duruyorsa basılmadan kapanır.
 * `basEngeli`: yazıcı şimdi neden basamıyor. Etiketinin sayısı kişiye gizli ürün (`sayiGizli`) işaretsiz gelir, rafta sayılan etiketler
 * yazılmadan basılmaz ve listeye girmez
 */
export function RafListesi({ ad, onKapat, onToplu, onBas, basEngeli }: { ad: RafListesiAdi; onKapat: () => void; onToplu: () => void; onBas: (urunler: RafUrunuDTO[]) => Promise<void>; basEngeli: string | null }) {
  const t = useEtiketT();
  const qc = useQueryClient();
  const liste = useQuery({ queryKey: ['etiket', 'raf', 'liste', ad], queryFn: () => listeyiAl(ad) });
  // Dokunulmadıysa null: bir işe sığan ilk ürünler
  const [secim, setSecim] = useState<ReadonlySet<string> | null>(null);
  const [mesgul, setMesgul] = useState<'bas' | 'kapat' | null>(null);
  const [sayilan, setSayilan] = useState<ReadonlyMap<string, number>>(new Map());
  const satirlar = useMemo(() => (liste.data?.satirlar ?? []).map((s) => (s.sayiGizli ? { ...s, kopya: sayilan.get(s.productId) ?? 0 } : s)), [liste.data, sayilan]);
  const secilen = useMemo(() => (secim ? satirlar.filter((s) => secim.has(s.productId)) : siganlar(satirlar)), [secim, satirlar]);
  const secili = useMemo(() => new Set(secilen.map((s) => s.productId)), [secilen]);
  const cok = secilen.reduce((n, s) => n + s.kopya, 0) > IS_ETIKET_EN_COK;
  const alttakiler = secilen.filter((s) => s.alttaki);
  const sayilmayan = secilen.filter((s) => !s.kopya).length;
  // Sayı yazılan ürün seçilir de
  const say = (id: string, n: number | null) => {
    const yeni = new Map(sayilan);
    if (n) yeni.set(id, n);
    else yeni.delete(id);
    setSayilan(yeni);
    if (n) setSecim(new Set(secili).add(id));
  };

  const ekle = () => {
    const n = etiketleriTamamla(secilen.map(({ productId, kopya, stoktan, sayiGizli }) => ({ productId, kopya, eski: null, stoktan, ...(sayiGizli ? { elle: true as const, sayildi: true as const } : {}) })));
    // uyari-kodsuz: form
    if (n === null) return toast.err(t('etiket.once.cok', { n: IS_ETIKET_EN_COK }));
    if (n) toast.ok(t('etiket.ekle.eklendi', { n }));
    else toast.info(t('etiket.ekle.hepsiVar'));
    onKapat();
    if (n) onToplu();
  };
  const bas = async () => {
    setMesgul('bas');
    await onBas(secilen);
    setMesgul(null);
  };
  const kapat = async () => {
    setMesgul('kapat');
    try {
      const { kapanan } = await post<{ kapanan: string[] }>('/etiket/raf/kapat', { productIds: alttakiler.map((s) => s.productId) });
      toast.ok(t('etiket.raf.kapandi', { n: kapanan.length }));
      if (kapanan.length >= (liste.data?.toplam ?? 0)) onKapat();
    } catch (e) {
      toast.err(yazmaHatasi(e, t('etiket.raf.kapanamadi'), t('etiket.raf.kapanamadi.belirsiz')));
    } finally {
      setMesgul(null);
      void qc.invalidateQueries({ queryKey: ['etiket', 'raf'] });
      void qc.invalidateQueries({ queryKey: ['etiket', 'liste'] });
    }
  };

  const neden = sayilmayan ? t('etiket.raf.sayilmayan', { n: sayilmayan }) : cok ? t('etiket.once.cok', { n: IS_ETIKET_EN_COK }) : ad === 'biten' ? basEngeli : null;
  return (
    <Modal
      open
      onClose={onKapat}
      title={t(`etiket.raf.${ad}`)}
      subtitle={t(`etiket.raf.${ad}.alt`)}
      footer={
        satirlar.length > 0 ? (
          <div className="space-y-2">
            {ad === 'biten' && satirlar.some((s) => s.alttaki) && <p className="text-[13px] text-muted">{t('etiket.raf.duruyorIpucu')}</p>}
            {neden && <p className="text-[13px] text-warning-ink">{neden}</p>}
            <div className="flex flex-wrap justify-end gap-2">
              {ad === 'biten' ? (
                <>
                  <Button size="lg" wrap loading={mesgul === 'kapat'} disabled={!alttakiler.length || !!mesgul} onClick={() => void kapat()}>
                    {t('etiket.raf.duruyor')}
                  </Button>
                  <Button variant="primary" size="lg" wrap icon={<Printer className="size-4" />} loading={mesgul === 'bas'} disabled={!secilen.length || !!neden || !!mesgul} onClick={() => void bas()}>
                    {t('etiket.raf.bas')}
                  </Button>
                </>
              ) : (
                <Button variant="primary" size="lg" wrap icon={<ListPlus className="size-4" />} disabled={!secilen.length || !!neden} onClick={ekle}>
                  {secilen.length ? t('etiket.raf.ekle', { n: secilen.length }) : t('etiket.raf.ekleBos')}
                </Button>
              )}
            </div>
          </div>
        ) : undefined
      }
    >
      {liste.data ? (
        <RafIcerigi ad={ad} satirlar={satirlar} toplam={liste.data.toplam} secili={secili} onSecim={setSecim} onSayi={say} />
      ) : liste.isError ? (
        <ErrorState compact title={t('etiket.raf.yuklenemedi')} error={liste.error} onRetry={() => void liste.refetch()} retrying={liste.isFetching} />
      ) : (
        <ListSkeleton />
      )}
    </Modal>
  );
}

/** Listenin satırları ve "Hepsini seç" (bir işe sığdığı kadar, sayısı bilinenler) */
export function RafIcerigi({ ad, satirlar, toplam, secili, onSecim, onSayi }: { ad: RafListesiAdi; satirlar: RafUrunuDTO[]; toplam: number; secili: ReadonlySet<string>; onSecim: (s: ReadonlySet<string>) => void; onSayi: (id: string, n: number | null) => void }) {
  const t = useEtiketT();
  const [sinir, setSinir] = useState(PARCA);
  if (!satirlar.length) return <EmptyState compact title={t(`etiket.raf.${ad}.bos`)} />;
  const sigan = siganlar(satirlar);
  const hepsi = sigan.length > 0 && sigan.every((s) => secili.has(s.productId));
  const degistir = (id: string) => {
    const yeni = new Set(secili);
    if (!yeni.delete(id)) yeni.add(id);
    onSecim(yeni);
  };
  return (
    <div className="px-3 py-2 sm:px-5">
      <div className="flex flex-wrap items-center justify-between gap-x-3 border-b border-[var(--admin-divider)]">
        <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm font-medium">
          <input type="checkbox" checked={hepsi} disabled={!sigan.length} onChange={() => onSecim(new Set(hepsi ? [] : sigan.map((s) => s.productId)))} className={KUTU} />
          {t('etiket.raf.hepsi')}
        </label>
        <span className="tabular py-1 text-[13px] text-muted">{t('etiket.raf.secili', { n: secili.size, toplam })}</span>
      </div>
      <ul className="divide-y divide-[var(--admin-divider)]">
        {satirlar.slice(0, sinir).map((u) => (
          <li key={u.productId} data-raf-urun={u.productId}>
            <label className="flex min-h-11 cursor-pointer items-start gap-3 py-3">
              <input type="checkbox" checked={secili.has(u.productId)} onChange={() => degistir(u.productId)} className={KUTU} />
              <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                <span className="block text-sm font-medium">{u.ad}</span>
                <span className="block text-xs text-muted">{joinMeta([u.nitelik || null, u.barkod ?? u.sku])}</span>
                <span className="tabular mt-1 block text-[13px] text-muted">
                  {u.raftaki.eski === null ? t('etiket.raf.raftaki', { fiyat: tl(u.raftaki.fiyat) }) : t('etiket.raf.raftakiEski', { fiyat: tl(u.raftaki.fiyat), eski: tl(u.raftaki.eski) })}
                </span>
                <span className="tabular block text-sm font-semibold">
                  {u.eski ? t('etiket.raf.kasadakiEski', { fiyat: tl(u.fiyat), eski: tl(u.eski.tutar) }) : t('etiket.raf.kasadaki', { fiyat: tl(u.fiyat) })}
                </span>
                {ad === 'biten' && !u.alttaki && <span className="mt-1 block text-xs text-warning-ink">{t('etiket.raf.altiYok')}</span>}
              </span>
              {!u.sayiGizli && <Badge className="tabular shrink-0">{t('etiket.raf.kopya', { n: u.kopya })}</Badge>}
            </label>
            {u.sayiGizli && (
              <div className="flex items-center gap-3 pb-3 pl-8">
                <p className="min-w-0 flex-1 text-[13px] text-warning-ink">{t('etiket.raf.sayiGizli')}</p>
                <RaftakiSayi ad={u.ad} sayi={u.kopya} onSayi={(n) => onSayi(u.productId, n)} />
              </div>
            )}
          </li>
        ))}
      </ul>
      {satirlar.length > sinir && (
        <div className="p-3 text-center">
          <Button size="lg" onClick={() => setSinir((n) => n + PARCA)}>
            {t('stok.dahaFazla')}
          </Button>
        </div>
      )}
    </div>
  );
}
