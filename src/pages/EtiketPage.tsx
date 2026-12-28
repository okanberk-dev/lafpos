import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';
import { type RefObject, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation } from 'react-router';
import { baskiOlcusu, IS_ETIKET_EN_COK, KOPYA_EN_COK } from '@shared/etiket';
import type { EskiFiyat, EtiketEkraniDTO, EtiketIsiDTO, EtiketOnizlemeDTO, RafListesiAdi, RafSayilariDTO, RafUrunuDTO } from '@shared/etiket-ekrani';
import { paraAyari } from '@shared/money';
import { fmtDateTimeYerel } from '@shared/time';
import type { ProductDTO } from '@shared/types';
import { menudenKaldirildi } from '@shared/urun-kaynagi';
import { EtiketOnizlemesi, EtiketResimleri } from '@/components/etiket/EtiketResmi';
import { EtiketSatirlari, IndirimNotu, satirinEtiketleri, type UrunBilgisi } from '@/components/etiket/EtiketSatirlari';
import { IcerikKarti } from '@/components/etiket/IcerikKarti';
import { ETIKET_DURUM_KEY, IsKarti, YarimUyarisi } from '@/components/etiket/IsKarti';
import { denemeSozu, hazirlikSozu, useEtiketT } from '@/components/etiket/metin';
import { RafDugmeleri, RafListesi } from '@/components/etiket/RafListesi';
import { SayiSecimi } from '@/components/etiket/SayiSecimi';
import { UrunEkle } from '@/components/etiket/UrunEkle';
import { YaziciKarti } from '@/components/etiket/YaziciKarti';
import { SatisaDon } from '@/components/SatisaDon';
import { Button } from '@/components/ui/Button';
import { Card, EmptyState, ErrorState, Notice, PageHeader, PageLoading } from '@/components/ui/misc';
import { Stage } from '@/components/ui/Stage';
import { ApiError, errorMessage, get, post } from '@/lib/api';
import { yazmaHatasi } from '@/lib/ekran-hatasi';
import { useCan } from '@/lib/auth';
import { useBoot } from '@/lib/boot';
import {
  basilir,
  doldurulacaklar,
  eskiBasilir,
  type EtiketSatiri,
  etiketEkle,
  etiketIsiGizli,
  etiketIstegi,
  etiketIstegiBirak,
  etiketIstegiKabul,
  etiketListesiniTemizle,
  etiketSec,
  etiketYaniti,
  indirimliKalmadiysaUnut,
  sayilmali,
  sayisiStoktan,
  sorulur,
  useEtiketListesi,
  useKapatilanIs,
  yanitsizEtiketIstegi,
} from '@/lib/etiket-listesi';
import { useMediaQuery } from '@/lib/hooks';
import { menuyuYenile } from '@/lib/menuYenile';
import { iadeDonusu, useSetNavOrigin } from '@/lib/nav';
import { useOkuyucu } from '@/lib/okuyucu/useOkuyucu';
import { uyar } from '@/lib/okuyucu/uyari-sesi';
import { toast } from '@/lib/toast';

/** Basma şeridinin boyu html'de --action-bar-h (yaprağın scroll-pb'si): kaydırılan yer şeridin üstünde durur */
const seridiYaz = (serit: Element) => document.documentElement.style.setProperty('--action-bar-h', `${Math.ceil(serit.getBoundingClientRect().height)}px`);

/** Şeritteki neden satırı soruyla birlikte açılır, gözlemci onu bir kare sonra görür: kaydırma hesabından önce şerit yeniden ölçülür */
function seridiOlc(el: Element | null | undefined): Element | null {
  const yaprak = el?.closest('.lp-leaf') ?? null;
  const serit = yaprak?.querySelector('[data-action-bar]');
  if (serit) seridiYaz(serit);
  return yaprak;
}

const gorunureGetir = (el: Element | null | undefined, block: ScrollLogicalPosition) => {
  seridiOlc(el);
  el?.scrollIntoView({ block, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
};

/** Yaprağın şeridin üstünde kalan boyu; 16: kaydırılanın üst payı (scroll-mt-4) */
const acikBoy = (yaprak: Element) => yaprak.getBoundingClientRect().height - (parseFloat(getComputedStyle(yaprak).scrollPaddingBottom) || 0) - 16;

/** Satır görünür yere gelince soru yaprağın üstünde kalır mı: ikisi birlikte sığmıyor (dar ekranda satırın içinde önizleme var) ya da soru zaten yukarıda */
function soruyuGizler(satir: Element, soru: Element): boolean {
  const yaprak = seridiOlc(soru);
  if (!yaprak) return false;
  const ust = soru.getBoundingClientRect().top;
  // 16: satırın alt payı (scroll-my-4)
  return ust < yaprak.getBoundingClientRect().top || satir.getBoundingClientRect().bottom - ust + 16 > acikBoy(yaprak);
}

/** Etiket sorusunu görünür yere getirir. Şeridin üstüne sığmıyorsa (en dar telefon, satıştan gelince) sonu görünür: yanıt düğmeleri örtülmez */
function soruyaGit(soru: Element | null, block: ScrollLogicalPosition): void {
  const yaprak = seridiOlc(soru);
  gorunureGetir(soru, soru && yaprak && soru.getBoundingClientRect().height > acikBoy(yaprak) ? 'end' : block);
}

/**
 * Etiket bas (mağaza, `etiket` özelliği): ürün okutulur, aranır ya da toplu eklenir; rulo etiketi kasadaki USB yazıcıdan
 * çıkar. Etiketteki fiyat her zaman kasanın o anda aldığı fiyattır: ekran gördüğü fiyatı gönderir, sunucu kendi kaydıyla
 * karşılaştırır ve kendi kaydından basar. Basımı başlayan satırlar listeden düşer, iş kendi kartında sürer; o sırada okutulan
 * ürün sonraki listeyi başlatır. İki etiket var: ürün etiketi ve (yalnız indirimdeki ürüne) indirim etiketi; listede indirimli
 * ürün varsa hangisinin basılacağı bir kez sorulur, önceden yanıtlanmaz (eski fiyatı son etiketinden gelen ürün soruya girmez,
 * satırından seçilir). Etiket sayısı ürün başına 1'dir; stoğu görebilen kişi bütün listeye satış alanındaki adet kadarını
 * seçebilir (SayiSecimi). Raf listeleri (RafListesi) fiyatı değişen, rafta
 * indirim etiketi olan ve indirimi biten ürünleri gösterir. İki girişi var: satış ekranının İşlemler menüsü ve Yönetim › Etiket
 */
export default function EtiketPage() {
  const t = useEtiketT();
  const boot = useBoot();
  const can = useCan();
  const qc = useQueryClient();
  const donus = iadeDonusu(useLocation().state);
  useSetNavOrigin(donus ? '/satis' : null);
  const { satirlar, yanit, secili, mod } = useEtiketListesi();
  const kapatilan = useKapatilanIs();
  const [gonderiliyor, setGonderiliyor] = useState(false);
  const [yenileniyor, setYenileniyor] = useState(false);
  const [raf, setRaf] = useState<RafListesiAdi | null>(null);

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
  useEffect(() => indirimliKalmadiysaUnut(bilgi), [satirlar, bilgi, yanit]);
  // Raftaki etiketler: fiyat değişince (canlı `menu`), baskı durunca ya da bitince, yazıcının belleği silinince ve yazıcı kapanınca yenilenir.
  // Listedeki ürünler de: üstü çizili eski fiyat son etiketten gelebilir
  const raftakiler = useQuery({ queryKey: ['etiket', 'raf', 'sayi'], queryFn: () => get<RafSayilariDTO>('/etiket/raf') });
  const isHali = ekran?.is && [ekran.is.id, ekran.is.asama, ekran.is.silinen.length, ekran.is.bilinmeyen.length].join(' ');
  const oncekiHal = useRef(isHali);
  useEffect(() => {
    if (oncekiHal.current !== undefined && oncekiHal.current !== isHali) for (const k of ['raf', 'liste']) void qc.invalidateQueries({ queryKey: ['etiket', k] });
    oncekiHal.current = isHali;
  }, [isHali, qc]);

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
    if (sonuc !== 'listeDolu') setAranan({ id, eklendi: true });
    if (sonuc === 'eklendi') return;
    uyar();
    // uyari-kodsuz: form
    toast.warn(sonuc === 'urunDolu' ? t('etiket.liste.enCok', { n: KOPYA_EN_COK }) : t('etiket.once.cok', { n: IS_ETIKET_EN_COK }));
  };
  // Okutulan ya da dokunulan satır ve önizlemesi görünür yere gelir: uzun listede ekranın dışında kalırdı. Yeni ürünün
  // önizlemesi yanıtı gelince açılır, o zaman yeniden bakılır. Etiket sorusu yanıt beklerken eklenen ürünün satırı soruyu
  // ekrandan çıkaracaksa soru gelir, satır hemen altında başlar: okutup basmaya kaydırma eklenmez
  const genis = useMediaQuery('(min-width: 64rem)');
  const telefon = useMediaQuery('(max-width: 47.99rem)');
  const [aranan, setAranan] = useState<{ id: string; eklendi: boolean } | null>(null);
  const sec = useCallback((id: string) => {
    etiketSec(id);
    setAranan({ id, eklendi: false });
  }, []);
  const yanSutun = useRef<HTMLDivElement>(null);
  const soruAlani = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!aranan) return;
    const satir = document.querySelector(`[data-etiket-listesi] [data-urun="${CSS.escape(aranan.id)}"] [data-satir-ust]`);
    const soru = aranan.eklendi && yanit === null ? soruAlani.current : null;
    if (satir && soru && soruyuGizler(satir, soru)) soruyaGit(soru, 'start');
    else gorunureGetir(satir, 'nearest');
    yanSutun.current?.scrollTo({ top: 0 });
    if (bilgi.has(aranan.id)) setAranan(null);
  }, [aranan, bilgi, yanit]);
  // Toplu ekleme etiket sorusunu görünür yere getirir (telefonda yaprağın başına, listeyle birlikte). Ürünlerin bilgisi gelince bakılır (soru ondan sonra çizilir)
  const [topluEklendi, setTopluEklendi] = useState(false);
  useEffect(() => {
    if (!topluEklendi || !satirlar.every((s) => bilgi.has(s.productId))) return;
    setTopluEklendi(false);
    if (yanit === null) soruyaGit(soruAlani.current, telefon ? 'start' : 'nearest');
  }, [topluEklendi, satirlar, bilgi, telefon, yanit]);
  // Geniş ekranda önizleme ve yazıcı listenin yanında yapışık durur, sığmazsa kendi içinde kayar: boyu yaprağınki
  useEffect(() => {
    const el = yanSutun.current;
    const yaprak = el?.closest('.lp-leaf');
    if (!genis || !el || !yaprak || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => (el.style.maxHeight = `${yaprak.clientHeight}px`));
    ro.observe(yaprak);
    return () => {
      ro.disconnect();
      el.style.maxHeight = '';
    };
  }, [genis, !!ekran]);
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
    if (bizim) {
      setGosterilecek(id);
      // Raf listesinden basıldıysa pencere kapanır, iş kartı görünür
      setRaf(null);
    }
    return bizim;
  };
  /** Araya başka cihazın işi girdiyse ekrandaki iş bizimki değildir: istek kimliğiyle sorulur */
  const yanitsiziSor = async (): Promise<boolean> => {
    const id = yanitsizEtiketIstegi();
    if (!id) return false;
    try {
      const { gonderilen, toplam, sayiGizli } = await get<EtiketIsiDTO>(`/etiket/is/${id}`);
      if (!kabul(id)) return false;
      // Ortak kasada önceki kişinin isteği olabilir: sayısı bu kişiye gizliyse söylenmez
      toast.info(sayiGizli ? t('etiket.is.sayisiz.suruyor') : t('etiket.oncekiGitti', { n: gonderilen, toplam }));
      return true;
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) return false;
      throw e;
    }
  };
  useEffect(() => {
    if (isId && !kabul(isId)) void yanitsiziSor().catch(() => undefined);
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
    gorunureGetir(el, 'start');
    if (!yeni) return;
    setGosterilecek(null);
    if (!(document.activeElement instanceof HTMLInputElement)) el.focus({ preventScroll: true });
  }, [gosterilecek, isId, isAsamasi]);

  // Şeridin boyu değiştikçe yazılır, sökülünce silinir
  const measureActionBar = useCallback((el: HTMLDivElement | null) => {
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => seridiYaz(el));
    ro.observe(el);
    return () => {
      ro.disconnect();
      document.documentElement.style.removeProperty('--action-bar-h');
    };
  }, []);

  const gorunen = satirlar.find((s) => s.productId === secili) ?? satirlar[0];
  const kayit = gorunen && bilgi.get(gorunen.productId);
  const etiketler = useMemo(() => (gorunen ? satirinEtiketleri(gorunen, kayit, yanit) : []), [gorunen, kayit, yanit]);
  const basilanAyar = ekran?.ayar;
  const olcu = useMemo(() => basilanAyar && baskiOlcusu(basilanAyar), [basilanAyar]);
  const yaziciAlani = useRef<HTMLDivElement>(null);

  if (durum.isError && !ekran) return <ErrorState large title={t('etiket.yuklenemedi')} error={durum.error} onRetry={() => void durum.refetch()} retrying={durum.isFetching} />;
  if (!ekran || !olcu) return <PageLoading />;

  const { yazici, ayar, is } = ekran;
  const basilacak = satirlar.filter((s) => basilir(bilgi.get(s.productId)?.urun));
  // Raftaki etiketinin sayısı kişiye gizli, daha sayılmamış ürün: toplama girmez, sayısı yazılana dek basılmaz
  const sayilacak = basilacak.filter((s) => sayilmali(s, bilgi.get(s.productId)?.urun));
  const n = basilacak.reduce((x, s) => x + (sayilacak.includes(s) ? 0 : s.kopya), 0);
  const indirimde = basilacak.filter((s) => sorulur(bilgi.get(s.productId)!.urun));
  const eskiyle = (s: EtiketSatiri) => eskiBasilir(s, bilgi.get(s.productId)!.urun, yanit);
  const m = basilacak.filter((s) => eskiyle(s) && !sayilacak.includes(s)).reduce((x, s) => x + s.kopya, 0);
  // Soruya girmeyen ve satırından indirim etiketi de seçilmemiş ürünler
  const eskisiz = basilacak.filter((s) => !sorulur(bilgi.get(s.productId)!.urun) && !eskiyle(s)).length;
  const soruBekliyor = indirimde.length > 0 && yanit === null;
  const isAcik = is?.asama === 'suruyor' || is?.asama === 'bekliyor';
  const eksik = satirlar.some((s) => !bilgi.has(s.productId));
  const ayarlar = can('ayar.yonet');
  const hazirlik = hazirlikSozu(yazici, ayarlar);
  // Neden, giderileceği yere götürür: uzun listede o yer ekranın dışındadır
  const yaziciEngelleri: [boolean, string, RefObject<HTMLDivElement | null>?][] = [
    [isAcik, t('etiket.once.is'), isAlani],
    [yazici.yarim, t('etiket.yazici.yarim'), isAlani],
    [is?.asama === 'yarida', t('etiket.once.yarida'), isAlani],
    [!yazici.bagli, t('etiket.once.yazici'), yaziciAlani],
    [!!yazici.deneme, yazici.deneme ? t(denemeSozu(yazici.deneme, ayarlar)) : '', yaziciAlani],
    [!!hazirlik, hazirlik ? t(hazirlik) : '', yaziciAlani],
  ];
  const yaziciEngeli = yaziciEngelleri.find(([var_]) => var_);
  const sayilacakSatir: RefObject<HTMLDivElement | null> = {
    get current() {
      return sayilacak[0] ? document.querySelector<HTMLDivElement>(`[data-etiket-listesi] [data-urun="${CSS.escape(sayilacak[0].productId)}"] [data-satir-ust]`) : null;
    },
    set current(_) {},
  };
  const listeEngelleri: typeof yaziciEngelleri = [
    [soruBekliyor, t('etiket.once.soru'), soruAlani],
    [sayilacak.length > 0, t('etiket.once.sayi', { n: sayilacak.length }), sayilacakSatir],
    [doldurulacaklar({ mod, satirlar }).length > 0, t('etiket.sayi.aliniyor')],
    [n > IS_ETIKET_EN_COK, t('etiket.once.cok', { n: IS_ETIKET_EN_COK })],
  ];
  const engel = yaziciEngeli ?? listeEngelleri.find(([var_]) => var_);
  const gotur = (alan: RefObject<HTMLDivElement | null>) => {
    if (alan === soruAlani) soruyaGit(alan.current, 'start');
    else gorunureGetir(alan.current, 'start');
    alan.current?.focus({ preventScroll: true });
  };

  /** `dusecek`: iş başlayınca basılacaklar listesinden çıkacak satırlar */
  const gonder = async (giden: (Pick<EtiketSatiri, 'productId' | 'kopya' | 'stoktan' | 'sayildi'> & { fiyat: number; eski: EskiFiyat | null })[], dusecek: typeof giden) => {
    const govde = JSON.stringify([ayar.surum, giden]);
    setGonderiliyor(true);
    // Sonucu bilinmeyen istek (ağ, sunucu hatası) bırakılmaz: sonraki basışta sunucuya sorulur
    let gitti = false;
    try {
      // Önceki isteğin yanıtı gelmediyse önce o sorulur: iş sunucuda başladıysa bu listenin ürünleri zaten basılıyor
      if (await yanitsiziSor()) return;
      const id = etiketIstegi(govde, dusecek);
      gitti = true;
      const yeni = await post<EtiketIsiDTO>('/etiket/is', { id, ruloSurumu: ayar.surum, satirlar: giden });
      kabul(id);
      qc.setQueryData<EtiketEkraniDTO>(ETIKET_DURUM_KEY, (d) => d && { ...d, is: yeni });
    } catch (e) {
      if (gitti && e instanceof ApiError && e.status >= 400 && e.status < 500) etiketIstegiBirak();
      if (e instanceof ApiError && ['fiyat_degisti', 'rulo_degisti', 'etiket_sayilmali'].includes(e.code ?? '')) toast.warn(errorMessage(e));
      else toast.err(yazmaHatasi(e, t('etiket.basilamadi'), t('etiket.basilamadi.belirsiz')));
      void qc.invalidateQueries({ queryKey: ['etiket', 'raf'] });
      await qc.invalidateQueries({ queryKey: ['etiket', 'liste'] });
    } finally {
      setGonderiliyor(false);
      void qc.invalidateQueries({ queryKey: ETIKET_DURUM_KEY });
    }
  };
  const bas = () => {
    const giden = satirlar.map((s) => {
      const u = bilgi.get(s.productId)?.urun;
      return { productId: s.productId, kopya: s.kopya, fiyat: u?.fiyat ?? 0, eski: eskiBasilir(s, u, yanit) ? u!.eski : null, ...(sayisiStoktan(s) ? { stoktan: true as const } : {}), sayildi: s.sayildi };
    });
    return gonder(giden, giden);
  };
  // İndirimi bitenlerin ürün etiketi, raftaki indirim etiketi kadar: basılacaklar listesine dokunmadan. Sayısı gizli ürünün sayısı
  // pencerede yazılmıştır
  const bitenleriBas = (urunler: RafUrunuDTO[]) => gonder(urunler.map(({ productId, kopya, fiyat, stoktan, sayiGizli }) => ({ productId, kopya, fiyat, eski: null, stoktan, ...(sayiGizli ? { sayildi: true as const } : {}) })), []);

  const gorunenUrun = kayit?.urun;
  const indirimNotu = basilir(gorunenUrun) && !gorunenUrun.eski ? <IndirimNotu u={gorunenUrun} fiyatVerir={can('menu.yonet')} /> : undefined;

  // Dar ekranda önizleme seçili satırın içinde
  const onizleme = !genis && etiketler.length > 0 && (
    <>
      <EtiketResimleri etiketler={etiketler} ayar={ayar} />
      {indirimNotu}
    </>
  );

  // Basma düğmesi ve nedeni her genişlikte ekranın altında yapışık durur, zeminde yüzen kart (Roller ve yetkiler'in kaydetme
  // şeridi gibi): geniş ekranda listenin sütununda, dar ekranda sayfanın sonunda
  const serit = satirlar.length > 0 && (
    <div ref={measureActionBar} data-action-bar="" className="pointer-events-none sticky bottom-0 z-10 pb-3">
      <div className="pointer-events-auto rounded-[var(--r-card)] border border-[var(--card-line)] bg-[var(--admin-surface)] px-4 py-3 shadow-[var(--shadow-lift)] sm:px-5">
        <Button variant="primary" size="lg" block wrap data-etiket-bas loading={gonderiliyor} disabled={!n || !!engel || eksik} onClick={() => void bas()}>
          {n ? t(m ? 'etiket.basIndirimli' : 'etiket.bas', { n, m }) : t('etiket.basBos')}
        </Button>
        {engel &&
          (engel[2] ? (
            <button type="button" data-etiket-engel onClick={() => gotur(engel[2]!)} className="-mb-2 mt-1 flex min-h-11 w-full items-center text-left text-[13px] text-muted underline underline-offset-2">
              {engel[1]}
            </button>
          ) : (
            <p className="mt-2 text-[13px] text-muted">{engel[1]}</p>
          ))}
      </div>
    </div>
  );

  return (
    <Stage float leafLabel={t('etiket.baslik')} leafClassName="scroll-pb-[calc(var(--action-bar-h,0px)+1rem)]">
      <div data-toast-ust="" className="lp-leaf-pad mx-auto w-full max-w-6xl space-y-4">
        <PageHeader
          title={t('etiket.baslik')}
          subtitle={t(yazici.sanal ? 'etiket.demoNotu' : 'etiket.altBaslik')}
          actions={donus ? <SatisaDon donus={donus} /> : undefined}
        />
        <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <div className="min-w-0 space-y-4">
            {((is && !etiketIsiGizli(is, kapatilan)) || yazici.yarim) && (
              <div ref={isAlani} tabIndex={-1} className="scroll-mt-4 space-y-4 outline-none">
                {is && !etiketIsiGizli(is, kapatilan) && <IsKarti is={is} yazici={yazici} ayarlar={ayarlar} onListeye={() => setTopluEklendi(true)} />}
                {yazici.yarim && <YarimUyarisi />}
              </div>
            )}
            {!ekran.gunAcik && !!boot.integrations.menuYenile && <Notice tone="warn">{t('etiket.gunKapali')}</Notice>}
            <UrunEkle onEkle={ekle} onKod={(kod) => void okut(kod)} onToplu={() => setTopluEklendi(true)}>
              <RafDugmeleri sayilar={raftakiler.data} onAc={setRaf} />
            </UrunEkle>
            {raf && <RafListesi key={raf} ad={raf} onKapat={() => setRaf(null)} onToplu={() => setTopluEklendi(true)} onBas={bitenleriBas} basEngeli={gonderiliyor ? null : (yaziciEngeli?.[1] ?? null)} />}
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
                  <SayiSecimi acik={!!ekran.stokAdedi} />
                  {indirimde.length > 0 && (
                    <div ref={soruAlani} tabIndex={-1} className="scroll-mt-4 outline-none">
                      <Notice tone="info" className="mx-3 mt-4 sm:mx-5" title={t('etiket.soru', { n: indirimde.length })}>
                        <div role="group" data-etiket-soru aria-label={t('etiket.soru', { n: indirimde.length })} className="mt-2 grid grid-cols-2 gap-2 sm:flex">
                          {[true, false].map((v) => (
                            <Button key={String(v)} size="lg" wrap className="max-sm:px-2" aria-pressed={yanit === v} variant={yanit === v ? 'ink' : 'secondary'} ring={false} onClick={() => etiketYaniti(v, bilgi)}>
                              {t(v ? 'etiket.tur.indirim' : 'etiket.tur.urun')}
                            </Button>
                          ))}
                        </div>
                        {yanit && eskisiz > 0 && <p className="mt-2">{t('etiket.eskisiz', { n: eskisiz })}</p>}
                      </Notice>
                    </div>
                  )}
                  {urunler.isError && <ErrorState compact title={t('etiket.yuklenemedi')} error={urunler.error} onRetry={() => void urunler.refetch()} retrying={urunler.isFetching} />}
                  <EtiketSatirlari satirlar={satirlar} bilgi={bilgi} yanit={yanit} secili={gorunen?.productId ?? null} olcu={olcu} onSec={sec} onizleme={onizleme} />
                </>
              )}
            </Card>
            {genis && serit}
          </div>
          <div ref={yanSutun} className="min-w-0 space-y-4 lg:sticky lg:top-0 lg:-m-1 lg:overflow-y-auto lg:p-1">
            {genis && <EtiketOnizlemesi etiketler={etiketler} ayar={ayar} not_={indirimNotu} />}
            <div ref={yaziciAlani} tabIndex={-1} className="scroll-mt-4 outline-none">
              <YaziciKarti ekran={ekran} ayarlar={ayarlar} etiket={etiketler[0] ?? null} />
            </div>
            {ayarlar && <IcerikKarti ekran={ekran} secili={kayit} />}
          </div>
        </div>
        {!genis && serit}
      </div>
    </Stage>
  );
}
