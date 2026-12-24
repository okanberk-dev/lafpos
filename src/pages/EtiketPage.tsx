import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation } from 'react-router';
import { type Etiket, IS_ETIKET_EN_COK, KOPYA_EN_COK, RULO_HAZIR } from '@shared/etiket';
import type { EtiketEkraniDTO, EtiketIsiDTO, EtiketOnizlemeDTO } from '@shared/etiket-ekrani';
import { paraAyari } from '@shared/money';
import { fmtDateTimeYerel } from '@shared/time';
import type { ProductDTO } from '@shared/types';
import { menudenKaldirildi } from '@shared/urun-kaynagi';
import { EtiketOnizlemesi } from '@/components/etiket/EtiketResmi';
import { EtiketSatirlari, type UrunBilgisi } from '@/components/etiket/EtiketSatirlari';
import { ETIKET_DURUM_KEY, IsKarti, YarimUyarisi } from '@/components/etiket/IsKarti';
import { useEtiketT } from '@/components/etiket/metin';
import { UrunEkle } from '@/components/etiket/UrunEkle';
import { YaziciKarti } from '@/components/etiket/YaziciKarti';
import { SatisaDon } from '@/components/SatisaDon';
import { Button } from '@/components/ui/Button';
import { Card, EmptyState, ErrorState, Notice, PageHeader, PageLoading } from '@/components/ui/misc';
import { Stage } from '@/components/ui/Stage';
import { ApiError, errorMessage, get, post } from '@/lib/api';
import { useCan } from '@/lib/auth';
import { useBoot } from '@/lib/boot';
import {
  basilir,
  eskiBasilir,
  etiketEkle,
  etiketIstegi,
  etiketIstegiBirak,
  etiketIstegiKabul,
  etiketListesiniTemizle,
  etiketYaniti,
  useEtiketListesi,
  useKapatilanIs,
  yanitsizEtiketIstegi,
} from '@/lib/etiket-listesi';
import { menuyuYenile } from '@/lib/menuYenile';
import { iadeDonusu, useSetNavOrigin } from '@/lib/nav';
import { useOkuyucu } from '@/lib/okuyucu/useOkuyucu';
import { uyar } from '@/lib/okuyucu/uyari-sesi';
import { toast } from '@/lib/toast';

/**
 * Etiket bas (mağaza, `etiket` özelliği): ürün okutulur, aranır ya da toplu eklenir; rulo etiketi kasadaki USB yazıcıdan
 * çıkar. Etiketteki fiyat her zaman kasanın o anda aldığı fiyattır: ekran gördüğü fiyatı gönderir, sunucu kendi kaydıyla
 * karşılaştırır ve kendi kaydından basar. Basımı başlayan satırlar listeden düşer, iş kendi kartında sürer; o sırada okutulan
 * ürün sonraki listeyi başlatır. İki girişi var: satış ekranının İşlemler menüsü ve Yönetim › Etiket
 */
export default function EtiketPage() {
  const t = useEtiketT();
  const boot = useBoot();
  const can = useCan();
  const qc = useQueryClient();
  const donus = iadeDonusu(useLocation().state);
  useSetNavOrigin(donus ? '/satis' : null);
  const { satirlar, yanit, secili } = useEtiketListesi();
  const kapatilan = useKapatilanIs((s) => s.id);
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
    const sonuc = etiketEkle(id);
    if (sonuc === 'eklendi') return;
    uyar();
    toast.warn(sonuc === 'urunDolu' ? t('etiket.liste.enCok', { n: KOPYA_EN_COK }) : t('etiket.once.cok', { n: IS_ETIKET_EN_COK }));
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

  // Yanıtı kaybolan istek: iş sunucuda başladıysa satırları yine listeden düşer (ekrandan çıkıp dönünce de)
  const isId = ekran?.is?.id;
  const kabul = (id: string) => {
    const bizim = etiketIstegiKabul(id);
    if (bizim) setGosterilecek(id);
    return bizim;
  };
  useEffect(() => {
    if (isId) kabul(isId);
  }, [isId]);

  // Uzun listenin dibinden basılınca işin kartı ekranın üstünde kalırdı: basımı başlayan iş görünür yere gelir, odak da ona
  // geçer. Kişiden iş bekleyen baskı (kâğıt bitti, yarıda kaldı) da görünmüyorsa gelir; yazılan alanın odağı alınmaz
  const isAlani = useRef<HTMLDivElement>(null);
  const [gosterilecek, setGosterilecek] = useState<string | null>(null);
  const isAsamasi = ekran?.is?.asama;
  useEffect(() => {
    const el = isAlani.current;
    if (!el) return;
    const yeni = !!gosterilecek && gosterilecek === isId;
    if (!yeni) {
      if (isAsamasi !== 'bekliyor' && isAsamasi !== 'yarida') return;
      const kart = el.getBoundingClientRect();
      const kap = el.closest('.lp-leaf')?.getBoundingClientRect();
      if (kart.top >= Math.max(0, kap?.top ?? 0) && kart.bottom <= Math.min(window.innerHeight, kap?.bottom ?? Infinity)) return;
    }
    el.scrollIntoView({ block: 'start', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    if (!yeni) return;
    setGosterilecek(null);
    if (!(document.activeElement instanceof HTMLInputElement)) el.focus({ preventScroll: true });
  }, [gosterilecek, isId, isAsamasi]);

  // Telefonda bildirim yapışkan basma şeridinin üstünde durur: boyu html'de --action-bar-h (lib/toast.tsx). Sökülünce silinir
  const measureActionBar = useCallback((el: HTMLDivElement | null) => {
    if (!el || typeof ResizeObserver === 'undefined') return;
    const root = document.documentElement;
    const ro = new ResizeObserver(() => root.style.setProperty('--action-bar-h', `${Math.ceil(el.getBoundingClientRect().height)}px`));
    ro.observe(el);
    return () => {
      ro.disconnect();
      root.style.removeProperty('--action-bar-h');
    };
  }, []);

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
  const ayarlar = can('ayar.yonet');
  const engeller: [boolean, string][] = [
    [isAcik, t('etiket.once.is')],
    [yazici.yarim, t('etiket.yazici.yarim')],
    [is?.asama === 'yarida', t('etiket.once.yarida')],
    [!yazici.bagli, t('etiket.once.yazici')],
    [!yazici.dil, t(ayarlar ? 'etiket.yazici.dilBilinmiyor' : 'etiket.yazici.dilBilinmiyor.yetkisiz')],
    [soruBekliyor, t('etiket.once.soru')],
    [n > IS_ETIKET_EN_COK, t('etiket.once.cok', { n: IS_ETIKET_EN_COK })],
  ];
  const engel = engeller.find(([var_]) => var_)?.[1] ?? null;

  const gorunen = satirlar.find((s) => s.productId === secili) ?? satirlar[0];
  const kayit = gorunen && bilgi.get(gorunen.productId);
  const etiket: Etiket | null = kayit?.etiket ? { ...kayit.etiket, eskiFiyat: eskiBasilir(gorunen!, kayit.urun, yanit) ? kayit.etiket.eskiFiyat : null } : null;

  const bas = async () => {
    const giden = satirlar.map((s) => {
      const u = bilgi.get(s.productId)?.urun;
      return { productId: s.productId, kopya: s.kopya, fiyat: u?.fiyat ?? 0, eski: eskiBasilir(s, u, yanit) ? u!.eski : null };
    });
    const govde = JSON.stringify([ayar.surum, giden]);
    setGonderiliyor(true);
    try {
      // Önceki isteğin yanıtı gelmediyse önce sunucudaki işe bakılır: başladıysa bu liste zaten basılıyor
      if (yanitsizEtiketIstegi()) {
        const son = (await durum.refetch()).data?.is?.id;
        if (son && kabul(son)) return;
      }
      const id = etiketIstegi(govde, giden);
      const yeni = await post<EtiketIsiDTO>('/etiket/is', { id, ruloSurumu: ayar.surum, satirlar: giden });
      kabul(id);
      qc.setQueryData<EtiketEkraniDTO>(ETIKET_DURUM_KEY, (d) => d && { ...d, is: yeni });
    } catch (e) {
      if (e instanceof ApiError && e.status > 0) etiketIstegiBirak();
      if (e instanceof ApiError && (e.code === 'fiyat_degisti' || e.code === 'rulo_degisti')) toast.warn(errorMessage(e));
      else toast.err(`${t('etiket.basilamadi')}. ${errorMessage(e)}`);
      await qc.invalidateQueries({ queryKey: ['etiket', 'liste'] });
    } finally {
      setGonderiliyor(false);
      void qc.invalidateQueries({ queryKey: ETIKET_DURUM_KEY });
    }
  };

  return (
    <Stage float leafLabel={t('etiket.baslik')} leafClassName="scroll-pb-28">
      <div className="lp-leaf-pad mx-auto w-full max-w-6xl space-y-4">
        <PageHeader
          title={t('etiket.baslik')}
          subtitle={t(yazici.sanal ? 'etiket.demoNotu' : 'etiket.altBaslik')}
          actions={donus ? <SatisaDon donus={donus} /> : undefined}
        />
        <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <div className="min-w-0 space-y-4">
            {((is && is.id !== kapatilan) || yazici.yarim) && (
              <div ref={isAlani} tabIndex={-1} className="scroll-mt-4 space-y-4 rounded-[var(--r-card)]">
                {is && is.id !== kapatilan && <IsKarti is={is} yarim={yazici.yarim} ayarlar={ayarlar} />}
                {yazici.yarim && <YarimUyarisi />}
              </div>
            )}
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
              {/* Uzun listede düğme ve nedeni altta yapışık kalır */}
              <div ref={measureActionBar} data-action-bar="" className="sticky bottom-0 z-10 space-y-2 rounded-b-[var(--r-card)] border-t border-[var(--admin-divider)] bg-[var(--admin-surface)] px-5 py-3">
                <Button variant="primary" size="lg" block wrap data-etiket-bas loading={gonderiliyor} disabled={!n || !!engel || eksik} onClick={() => void bas()}>
                  {n ? t(m ? 'etiket.basIndirimli' : 'etiket.bas', { n, m }) : t('etiket.basBos')}
                </Button>
                {engel && satirlar.length > 0 && <p className="text-[13px] text-muted">{engel}</p>}
              </div>
            </Card>
          </div>
          <div className="min-w-0 space-y-4">
            <EtiketOnizlemesi etiket={etiket} ayar={ayar} />
            <YaziciKarti ekran={ekran} ayarlar={ayarlar} etiket={etiket} />
          </div>
        </div>
      </div>
    </Stage>
  );
}
