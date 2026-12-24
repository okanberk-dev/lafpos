import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation } from 'react-router';
import { type Etiket, IS_ETIKET_EN_COK, RULO_HAZIR } from '@shared/etiket';
import type { EtiketEkraniDTO, EtiketIsiDTO, EtiketOnizlemeDTO } from '@shared/etiket-ekrani';
import { paraAyari } from '@shared/money';
import { fmtDateTimeYerel } from '@shared/time';
import type { ProductDTO } from '@shared/types';
import { menudenKaldirildi } from '@shared/urun-kaynagi';
import { EtiketOnizlemesi } from '@/components/etiket/EtiketResmi';
import { EtiketSatirlari, type UrunBilgisi } from '@/components/etiket/EtiketSatirlari';
import { ETIKET_DURUM_KEY, IsKarti } from '@/components/etiket/IsKarti';
import { UrunEkle } from '@/components/etiket/UrunEkle';
import { YaziciKarti } from '@/components/etiket/YaziciKarti';
import { SatisaDon } from '@/components/SatisaDon';
import { Button } from '@/components/ui/Button';
import { Card, EmptyState, ErrorState, Notice, PageHeader, PageLoading } from '@/components/ui/misc';
import { Stage } from '@/components/ui/Stage';
import { ApiError, errorMessage, get, post } from '@/lib/api';
import { useCan } from '@/lib/auth';
import { useBoot } from '@/lib/boot';
import { useT } from '@/lib/dil';
import { basilir, eskiBasilir, etiketEkle, etiketGonderildi, etiketListesiniTemizle, etiketYaniti, useEtiketListesi } from '@/lib/etiket-listesi';
import { menuyuYenile } from '@/lib/menuYenile';
import { iadeDonusu, useSetNavOrigin } from '@/lib/nav';
import { useOkuyucu } from '@/lib/okuyucu/useOkuyucu';
import { uyar } from '@/lib/okuyucu/uyari-sesi';
import { newRequestId } from '@/lib/requestId';
import { toast } from '@/lib/toast';

/**
 * Etiket bas (mağaza, `etiket` özelliği): ürün okutulur, aranır ya da toplu eklenir; rulo etiketi kasadaki USB yazıcıdan
 * çıkar. Etiketteki fiyat her zaman kasanın o anda aldığı fiyattır: ekran gördüğü fiyatı gönderir, sunucu kendi kaydıyla
 * karşılaştırır ve kendi kaydından basar. Basımı başlayan satırlar listeden düşer, iş kendi kartında sürer; o sırada okutulan
 * ürün sonraki listeyi başlatır. İki girişi var: satış ekranının İşlemler menüsü ve Yönetim › Etiket
 */
export default function EtiketPage() {
  const t = useT();
  const boot = useBoot();
  const can = useCan();
  const qc = useQueryClient();
  const donus = iadeDonusu(useLocation().state);
  useSetNavOrigin(donus ? '/satis' : null);
  const { satirlar, yanit, secili } = useEtiketListesi();
  const [gonderiliyor, setGonderiliyor] = useState(false);
  const [yenileniyor, setYenileniyor] = useState(false);

  const durum = useQuery({ queryKey: ETIKET_DURUM_KEY, queryFn: () => get<EtiketEkraniDTO>('/etiket') });
  const ekran = durum.data;
  // Listedeki ürünlerin kasadaki son hali; sıra sorgunun anahtarını değiştirmez
  const idler = useMemo(() => satirlar.map((s) => s.productId).sort(), [satirlar]);
  const anahtar = idler.join(' ');
  const urunler = useQuery({
    queryKey: ['etiket', 'liste', anahtar],
    queryFn: () => post<EtiketOnizlemeDTO>('/etiket/onizleme', { productIds: idler }),
    enabled: idler.length > 0,
    placeholderData: keepPreviousData,
  });
  const bilgi = useMemo(() => new Map<string, UrunBilgisi>(urunler.data?.etiketler.map((e) => [e.productId, e])), [urunler.data]);

  // Okutma: pencere açıkken ürün eklenmez (kasiyer pencereye bakıyor), kısa bir sözle söylenir
  const okut = async (kod: string) => {
    try {
      const { product } = await get<{ product: ProductDTO }>(`/urunler/barkod?kod=${encodeURIComponent(kod)}`);
      if (menudenKaldirildi(product)) {
        uyar();
        toast.warn(t('etiket.ekle.kaldirilmis'));
      } else ekle(product.id);
    } catch (e) {
      uyar();
      if (e instanceof ApiError && e.status === 404) toast.warn(t('etiket.ekle.bulunamadi', { kod }));
      else if (e instanceof ApiError && e.status === 409) toast.warn(t('etiket.ekle.birdenCok', { kod }));
      else toast.err(`${t('etiket.ekle.eklenemedi')}. ${errorMessage(e)}`);
    }
  };
  const ekle = (id: string) => {
    // Odak adet kutusundaysa önce yazılan sayı kaydedilir; kutu açık kalsaydı okutulan ürünün artan sayısını eskisiyle ezerdi
    const odak = document.activeElement;
    if (odak instanceof HTMLInputElement && odak.closest('[data-etiket-listesi]')) odak.blur();
    if (!etiketEkle(id)) toast.err(t('etiket.once.cok', { n: IS_ETIKET_EN_COK }));
  };
  useOkuyucu(true, ({ kod }) => {
    if (document.querySelector('[role="dialog"]')) {
      uyar();
      toast.warn(t('etiket.ekle.pencereAcik'));
      return;
    }
    void okut(kod);
  });

  const yenile = async () => {
    setYenileniyor(true);
    await menuyuYenile(qc);
    await qc.invalidateQueries({ queryKey: ['etiket'] });
    setYenileniyor(false);
  };

  // Yanıtı kaybolan istek: iş sunucuda başladıysa satırları yine listeden düşer; aynı liste yeniden gönderilirse aynı kimlikle
  const bekleyen = useRef<{ id: string; govde: string; satirlar: { productId: string; kopya: number }[] } | null>(null);
  const kabul = (id: string) => {
    if (bekleyen.current?.id !== id) return;
    etiketGonderildi(bekleyen.current.satirlar);
    bekleyen.current = null;
  };
  const isId = ekran?.is?.id;
  useEffect(() => {
    if (isId) kabul(isId);
  }, [isId]);

  if (durum.isError && !ekran) return <ErrorState large title={t('etiket.yuklenemedi')} error={durum.error} onRetry={() => void durum.refetch()} retrying={durum.isFetching} />;
  if (!ekran) return <PageLoading />;

  const { yazici, ayar, is } = ekran;
  const rulo = RULO_HAZIR[ayar.rulo];
  const basilacak = satirlar.filter((s) => basilir(bilgi.get(s.productId)?.urun));
  const n = basilacak.reduce((x, s) => x + s.kopya, 0);
  const indirimde = basilacak.filter((s) => bilgi.get(s.productId)!.urun!.eski);
  const m = indirimde.filter((s) => eskiBasilir(s, bilgi.get(s.productId)!.urun, yanit)).reduce((x, s) => x + s.kopya, 0);
  const soruBekliyor = indirimde.length > 0 && yanit === null;
  const isAcik = is?.asama === 'suruyor' || is?.asama === 'bekliyor';
  const eksik = satirlar.some((s) => !bilgi.has(s.productId));
  const engel = isAcik ? t('etiket.once.is') : is?.asama === 'yarida' ? t('etiket.once.yarida') : soruBekliyor ? t('etiket.once.soru') : n > IS_ETIKET_EN_COK ? t('etiket.once.cok', { n: IS_ETIKET_EN_COK }) : null;

  const gorunen = satirlar.find((s) => s.productId === secili) ?? satirlar[0];
  const kayit = gorunen && bilgi.get(gorunen.productId);
  const etiket: Etiket | null = kayit?.etiket ? { ...kayit.etiket, eskiFiyat: eskiBasilir(gorunen!, kayit.urun, yanit) ? kayit.etiket.eskiFiyat : null } : null;

  const bas = async () => {
    const giden = satirlar.map((s) => {
      const u = bilgi.get(s.productId)?.urun;
      return { productId: s.productId, kopya: s.kopya, fiyat: u?.fiyat ?? 0, eski: eskiBasilir(s, u, yanit) ? u!.eski : null };
    });
    const govde = JSON.stringify([ayar.surum, giden]);
    if (bekleyen.current?.govde !== govde) bekleyen.current = { id: newRequestId(), govde, satirlar: giden };
    const { id } = bekleyen.current;
    setGonderiliyor(true);
    try {
      const yeni = await post<EtiketIsiDTO>('/etiket/is', { id, ruloSurumu: ayar.surum, satirlar: giden });
      kabul(id);
      qc.setQueryData<EtiketEkraniDTO>(ETIKET_DURUM_KEY, (d) => d && { ...d, is: yeni });
    } catch (e) {
      if (e instanceof ApiError && e.status > 0) bekleyen.current = null;
      if (e instanceof ApiError && (e.code === 'fiyat_degisti' || e.code === 'rulo_degisti')) toast.warn(errorMessage(e));
      else toast.err(`${t('etiket.basilamadi')}. ${errorMessage(e)}`);
      await qc.invalidateQueries({ queryKey: ['etiket', 'liste'] });
    } finally {
      setGonderiliyor(false);
      void qc.invalidateQueries({ queryKey: ETIKET_DURUM_KEY });
    }
  };

  return (
    <Stage float leafLabel={t('etiket.baslik')}>
      <div className="lp-leaf-pad mx-auto w-full max-w-6xl space-y-4">
        <PageHeader
          title={t('etiket.baslik')}
          subtitle={t(yazici.sanal ? 'etiket.demoNotu' : 'etiket.altBaslik')}
          actions={donus ? <SatisaDon donus={donus} /> : undefined}
        />
        <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <div className="min-w-0 space-y-4">
            {is && <IsKarti is={is} yarim={yazici.yarim} />}
            {!ekran.gunAcik && !!boot.integrations.menuYenile && <Notice tone="warn">{t('etiket.gunKapali')}</Notice>}
            <UrunEkle onEkle={ekle} onKod={(kod) => void okut(kod)} />
            {!!boot.integrations.menuYenile && (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-1">
                <Button size="lg" icon={<RefreshCw className="size-4" />} loading={yenileniyor} onClick={() => void yenile()}>
                  {t('etiket.yenile')}
                </Button>
                <div className="min-w-0 flex-1 text-xs text-muted">
                  {ekran.urunlerAlindi && <p>{t('etiket.yenilendi', { saat: fmtDateTimeYerel(ekran.urunlerAlindi, paraAyari().yerel) })}</p>}
                  {ekran.gunAcik && <p>{t('etiket.yenileIpucu')}</p>}
                </div>
              </div>
            )}
            <Card
              title={t('etiket.liste.baslik')}
              actions={
                satirlar.length > 0 ? (
                  <Button size="lg" variant="ghost" disabled={gonderiliyor} onClick={etiketListesiniTemizle}>
                    {t('etiket.liste.temizle')}
                  </Button>
                ) : undefined
              }
            >
              {satirlar.length === 0 ? (
                <EmptyState compact title={t('etiket.liste.bos')}>
                  {t('etiket.liste.bosMetin')}
                </EmptyState>
              ) : (
                <>
                  {indirimde.length > 0 && (
                    <Notice tone="info" className="mx-5 mt-4" title={t('etiket.soru', { n: indirimde.length })}>
                      <div className="mt-2 flex flex-wrap gap-2">
                        {[true, false].map((v) => (
                          <Button key={String(v)} size="lg" aria-pressed={yanit === v} variant={yanit === v ? 'ink' : 'secondary'} ring={false} onClick={() => etiketYaniti(v)}>
                            {t(v ? 'etiket.evet' : 'etiket.hayir')}
                          </Button>
                        ))}
                      </div>
                      {yanit && basilacak.length > indirimde.length && <p className="mt-2">{t('etiket.eskisiz', { n: basilacak.length - indirimde.length })}</p>}
                    </Notice>
                  )}
                  {urunler.isError && <ErrorState compact title={t('etiket.yuklenemedi')} error={urunler.error} onRetry={() => void urunler.refetch()} retrying={urunler.isFetching} />}
                  <EtiketSatirlari satirlar={satirlar} bilgi={bilgi} yanit={yanit} secili={gorunen?.productId ?? null} rulo={rulo} fiyatVerir={can('menu.yonet')} />
                </>
              )}
              <div className="space-y-2 border-t border-[var(--admin-divider)] p-5">
                <Button variant="primary" size="lg" block wrap data-etiket-bas loading={gonderiliyor} disabled={!n || !!engel || eksik} onClick={() => void bas()}>
                  {n ? t(m ? 'etiket.basIndirimli' : 'etiket.bas', { n, m }) : t('etiket.basBos')}
                </Button>
                {engel && satirlar.length > 0 && <p className="text-[13px] text-muted">{engel}</p>}
              </div>
            </Card>
          </div>
          <div className="min-w-0 space-y-4">
            <EtiketOnizlemesi etiket={etiket} ayar={ayar} />
            <YaziciKarti ekran={ekran} ayarlar={can('ayar.yonet')} etiket={etiket} />
          </div>
        </div>
      </div>
    </Stage>
  );
}
