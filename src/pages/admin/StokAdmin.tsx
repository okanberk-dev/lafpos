import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { Boxes, ChevronRight, Download, History } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { STOK_ESIK_EN_AZ, STOK_ESIK_EN_COK, STOK_ESIK_VARSAYILAN, type StokDurumu, stokEsigi } from '@shared/stok-listesi';
import type { StokAcikBelgeDTO } from '@shared/stok-belgesi';
import type { StokBakiyeDTO, StokDepoDTO, StokHareketDTO, StokHareketleriDTO, StokListesiDTO } from '@shared/types';
import { Badge, Card, EmptyState, PageHeader, QuickLook, StatusTabs } from '@/components/admin/ui';
import { Button } from '@/components/ui/Button';
import { NumberInput, SearchInput, Select } from '@/components/ui/Field';
import { ErrorState, ListSkeleton } from '@/components/ui/misc';
import { ApiError, errorMessage, get, getToken } from '@/lib/api';
import { useDilDegeri, useT } from '@/lib/dil';
import { tarihSaat } from '@/lib/rapor-bicim';
import { useLocalPref } from '@/lib/hooks';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/cn';
import { BelgeOkutma } from './BelgeOkutma';
import { StokBelgeleri } from './StokBelgeleri';

/** Yazdıkça aramanın bekleyişi; okuyucunun Enter'ı beklemez */
const ARA_BEKLE = 300;

/** Durum sekmesi: hepsi ya da süzgeç (shared/stok-listesi.ts) */
type Sekme = 'tumu' | StokDurumu;
/** Az kalanın sınırı cihazın tercihi (şubeye yazılmaz): `asilpos.pref.stok.esik` */
export const STOK_ESIK_PREF = 'stok.esik';

/**
 * Yer (iç depolar; stok sözleşmesi seviye 3): bütün yerlerin toplamı (`tumu`), Mağaza (satış alanı: toplam eksi depolar)
 * ya da iç deponun kimliği. Cihazda saklanmaz
 */
export type StokYeri = 'tumu' | 'magaza' | number;

/** Listenin ve CSV'nin sorgusu: arama, durum, az kalanın sınırı (yalnız az kalanda) ve yer (yalnız Tümü değilken) */
export function stokSorgusu(aranan: string, sekme: Sekme, esik: number, yer: StokYeri = 'tumu'): Record<string, string> {
  return { ...(aranan ? { q: aranan } : {}), ...(sekme !== 'tumu' ? { durum: sekme } : {}), ...(sekme === 'az' ? { esik: String(esik) } : {}), ...(yer !== 'tumu' ? { depo: String(yer) } : {}) };
}

/**
 * "Yer" seçiminin depoları: etkin depolar ve ürünü olan arşivdekiler (seçili olan da), sunucunun sırasıyla (ada göre).
 * Kasa hiç depo bilmiyorsa boş: seçim çizilmez
 */
export function yerSecenekleri(depolar: readonly StokDepoDTO[], secili: StokYeri): StokDepoDTO[] {
  return depolar.filter((d) => d.active || d.urunSayisi > 0 || d.id === secili);
}

/** İşaretli adet: artı işaretli, eksi gerçek eksi imiyle (tire değil) */
const adet = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0');
/** Bakiye: eksi gerçek eksi imiyle */
const kalan = (n: number) => (n < 0 ? `−${-n}` : String(n));

/** Odak bir yazı alanında mı (okuyucu yakalaması o zaman karışmaz) */
function yaziAlaninda(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  return el.isContentEditable || el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement;
}

/**
 * Yönetim › Stok (KP-16a; server/routes/stok.ts): mağaza kasasının stok defteri, salt okunur. Ürünlerin kalan adedi,
 * adla, barkodla ya da stok koduyla arama, ürünün hareket geçmişi. Durum sekmeleri (Tümü, Biten, Eksi, Az kalan) listeyi
 * sunucuda süzer, aramayla birlikte de; az kalanın sınırı (1 … 999, varsayılan 3) cihazda saklanır, eşiği panelden gelen
 * ürüne bakmaz. "CSV indir" ekrandaki
 * süzgeçle bütün listeyi indirir (maliyet ve fiyat yok). Klavye gibi çalışan barkod okuyucu arama alanına yazar ve Enter
 * basar: tam eşleşen ürün varsa geçmişi hemen açılır (süzgeçte olmasa da). Odak başka yerdeyken okutulan ilk karakter
 * arama alanına yönlenir. Bölüm yalnız mağaza profilinde (perakende ve `stok` özelliği) görünür; kafe kasasında menüde yok,
 * uç 403 döner. Satış ekranı adet göstermez. Altta panelden gelen stok belgeleri (KP-16b, `StokBelgeleri`) ve panelde açık
 * sayım, mal kabul ya da stok çıkışına kasadan okutma penceresi (KP-55, `BelgeOkutma`; açıkken okuyucu o pencerenin kod
 * alanına yazar, sayımda arkadaki liste adetleriyle birlikte gizlenir). İç
 * depolar (stok sözleşmesi seviye 3): kasa panelin depolarını biliyorsa sekmelerin yanında "Yer" seçimi (Tümü, Mağaza,
 * depolar) listeyi ve CSV'yi o yerin adediyle süzer; geçmiş ürünün yerlere dağılımını ve hareketin yerini yazar. Depo
 * yokken ekran depolardan önceki gibi
 */
export default function StokAdmin() {
  const t = useT();
  const [ara, setAra] = useState('');
  const [aranan, setAranan] = useState('');
  const [secili, setSecili] = useState<StokBakiyeDTO | null>(null);
  const [sekme, setSekme] = useState<Sekme>('tumu');
  const [yer, setYer] = useState<StokYeri>('tumu');
  const [esikTercihi, setEsik] = useLocalPref<number>(STOK_ESIK_PREF, STOK_ESIK_VARSAYILAN);
  // Bozuk ya da sınır dışı kayıtlı tercih varsayılana düşer
  const esik = stokEsigi(esikTercihi) ?? STOK_ESIK_VARSAYILAN;
  // Panelden eşiği gelen ürün var mı: yeni sınırın listesi yüklenirken son bilinen kalır (cümle yanıp sönmesin)
  const [panelEsigi, setPanelEsigi] = useState(false);
  /** Okutma penceresi açık belge */
  const [okutma, setOkutma] = useState<StokAcikBelgeDTO | null>(null);
  /** Enter ile gönderilen arama: sonucu tek ürünse o ürün açılır */
  const okutulan = useRef<string | null>(null);
  const alan = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const id = setTimeout(() => setAranan(ara.trim()), ARA_BEKLE);
    return () => clearTimeout(id);
  }, [ara]);

  // Okuyucu: odak yazı alanında değilken basılan karakter arama alanına gider (çekmece ya da okutma penceresi açıkken değil)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (secili || okutma || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.key.length !== 1 || yaziAlaninda(e.target)) return;
      alan.current?.focus();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [secili, okutma]);

  // Kasanın bildiği iç depolar (panelin belge listesinden): hiç yoksa "Yer" seçimi çizilmez, ekran depolardan önceki gibi.
  // `stock` olayıyla (depo listesi değişince de) yenilenir; panele istek gitmez
  const depolar = useQuery({ queryKey: ['stok-defteri', 'depolar'], queryFn: () => get<{ depolar: StokDepoDTO[] }>('/stock/depolar') });
  const tumDepolar = depolar.data?.depolar ?? [];

  const liste = useInfiniteQuery({
    // Yer anahtara yalnız Tümü değilken girer (Tümü'nün önbelleği depolardan önceki anahtarla aynı)
    queryKey: ['stok-defteri', 'liste', aranan, sekme, sekme === 'az' ? esik : null, ...(yer === 'tumu' ? [] : [yer])],
    queryFn: ({ pageParam }) => get<StokListesiDTO>(`/stock?${new URLSearchParams({ ...stokSorgusu(aranan, sekme, esik, yer), sayfa: String(pageParam) })}`),
    initialPageParam: 0,
    getNextPageParam: (son) => ((son.sayfa + 1) * son.sayfaBoyu < son.toplam ? son.sayfa + 1 : undefined),
  });

  // Okutulan kodun sonucu gelince: tam eşleşen ürün açılır, yoksa bildirim
  const ilk = liste.data?.pages[0];
  useEffect(() => {
    if (ilk && sekme === 'az') setPanelEsigi(!!ilk.panelEsigi);
  }, [ilk, sekme]);
  useEffect(() => {
    if (!ilk || okutulan.current === null || okutulan.current !== aranan) return;
    const kod = okutulan.current;
    okutulan.current = null;
    // Bulunan ürünün geçmişi açılır (ayrıca bildirim yok); hiçbir ürün yoksa okutulan kod söylenir
    if (ilk.tam) setSecili(ilk.tam);
    else if (ilk.toplam === 0) toast.warn(t('stok.okutulanYok', { kod }));
  }, [ilk, aranan, t]);

  const gonder = () => {
    const kod = ara.trim();
    if (!kod) return;
    okutulan.current = kod;
    if (kod === aranan && ilk) {
      // Aynı kod yeniden okutuldu: sorgu değişmez, sonuç hazır
      okutulan.current = null;
      if (ilk.tam) setSecili(ilk.tam);
      return;
    }
    setAranan(kod);
  };

  const satirlar = liste.data?.pages.flatMap((p) => p.satirlar) ?? [];
  const toplam = ilk?.toplam ?? 0;
  const suzuldu = !!aranan || sekme !== 'tumu';

  // CSV: ekrandaki süzgeçle bütün liste, sütun başlıkları ekranın dilinde. Hata (çok satır) dosya olarak inmez: sunucunun iletisi ekranın dilinde. İstek
  // sürerken düğme kilitli (çift dokunuş iki dosya)
  const [indiriliyor, setIndiriliyor] = useState(false);
  const dil = useDilDegeri();
  const csvIndir = async () => {
    if (indiriliyor) return;
    setIndiriliyor(true);
    try {
      const res = await fetch(`/api/stock/export.csv?${new URLSearchParams({ ...stokSorgusu(aranan, sekme, esik, yer), dil })}`, { headers: { authorization: `Bearer ${getToken()}` } }).catch(() => null);
      if (!res?.ok) {
        const body = (await res?.json().catch(() => null)) as Record<string, unknown> | null;
        toast.err(res && body?.error ? errorMessage(new ApiError(res.status, String(body.error), typeof body.code === 'string' ? body.code : null, body)) : t('rapor.csvAlinamadi'));
        return;
      }
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement('a');
      a.href = url;
      a.download = (res.headers.get('content-disposition') ?? '').match(/filename="([^"]+)"/)?.[1] ?? `asilpos-${t('stok.csv.dosya')}.csv`;
      // Belgeye bağlı bağlantı (Safari ve iOS bağsız bağlantının tıklamasını yok sayar); adres indirme başladıktan sonra bırakılır
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } finally {
      setIndiriliyor(false);
    }
  };
  const aramayiTemizle = () => {
    setAra('');
    setAranan('');
    alan.current?.focus();
  };

  return (
    <div className="space-y-4">
      <PageHeader title={t('stok.baslik')} description={t('stok.aciklama')} />
      <div>
        {/* Durum sekmeleri ve yanında "Yer" (iç depolar): telefonda yer sekmelerin altında kendi satırında */}
        <div className="flex flex-wrap items-start gap-x-3">
          <div className="w-full min-w-0 sm:w-auto sm:flex-1">
            <StatusTabs
              label={t('stok.durum')}
              value={sekme}
              onChange={setSekme}
              tabs={(['tumu', 'biten', 'eksi', 'az'] as const).map((k) => ({ value: k, label: t(`stok.durum.${k}`) }))}
            />
          </div>
          {tumDepolar.length > 0 && <YerSecimi depolar={yerSecenekleri(tumDepolar, yer)} value={yer} onChange={setYer} />}
        </div>
        {sekme === 'az' && (
          // Az kalanın sınırı: yazarken geçerli sayı hemen süzer, alandan çıkınca sınırın içine çekilir; cihazda kalır
          // Panelden eşiği gelen ürün onunla süzülür; o zaman altta sayının hangi ürünler için olduğu yazar
          <div className="-mt-1 mb-3 text-[13px] text-[var(--admin-text-soft)]">
            <label className="flex items-center gap-2">
              <span>{t('stok.esik')}</span>
              <NumberInput value={esik} onCommit={setEsik} min={STOK_ESIK_EN_AZ} max={STOK_ESIK_EN_COK} fallback={STOK_ESIK_VARSAYILAN} commitOnChange maxLength={3} className="w-20" />
            </label>
            {panelEsigi && <p className="mt-1.5 text-xs text-[var(--admin-text-mute)]">{t('stok.esikPanel')}</p>}
          </div>
        )}
        {/* Denetim kaydındaki gibi arama ve CSV kartın üstünde tek satır: telefonda da düğme görünür, arama kalan yeri alır */}
        <div className="flex items-center gap-2">
          <SearchInput
            ref={alan}
            value={ara}
            onChange={setAra}
            label={t('stok.ara')}
            placeholder={t('stok.araIpucu')}
            dense
            wrapperClassName="flex-1 sm:max-w-xs"
            // Fareli kasada okuyucu hemen yazabilsin; dokunmatikte klavye kendiliğinden açılmasın
            autoFocus={typeof window !== 'undefined' && window.matchMedia?.('(pointer: fine)').matches}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                gonder();
              }
            }}
          />
          {toplam > 0 && (
            // Ekrandaki süzgeçle bütün liste; telefonda yalnız simge, adı ipucunda ve okuyucuda
            <Button size="sm" icon={<Download className="size-4" />} loading={indiriliyor} onClick={() => void csvIndir()} aria-label={t('stok.csvIndir')} title={t('stok.csvIndir')} className="ml-auto shrink-0">
              <span className="max-sm:sr-only">{t('stok.csvIndir')}</span>
            </Button>
          )}
        </div>
      </div>
      {/* Kör sayım: okutma penceresi açıkken arkasında adetler görünmez (yer tutar, sayfa kaymaz) */}
      <Card flush divided className={okutma?.tur === 'sayim' ? 'invisible' : undefined} title={suzuldu ? t('stok.bulunan', { sayi: toplam }) : t('stok.urunSayisi', { sayi: toplam })}>
        {liste.isPending ? (
          <ListSkeleton rows={6} />
        ) : liste.isError ? (
          <ErrorState compact title={t('stok.alinamadi')} error={liste.error} onRetry={() => void liste.refetch()} retrying={liste.isFetching} className="m-4" />
        ) : satirlar.length === 0 ? (
          aranan ? (
            <EmptyState bare icon={<Boxes />} title={t('stok.aramaBosBaslik')} action={<Button onClick={aramayiTemizle}>{t('stok.aramayiTemizle')}</Button>}>
              {sekme === 'tumu' ? t('stok.aramaBosMetin', { ara: aranan }) : t('stok.durumAramaBos', { ara: aranan })}
            </EmptyState>
          ) : sekme !== 'tumu' ? (
            <EmptyState bare icon={<Boxes />} title={sekme === 'az' && ilk?.panelEsigi ? t('stok.durumBosPanel') : t(`stok.durumBos.${sekme}`, { esik })} action={<Button onClick={() => setSekme('tumu')}>{t('stok.tumunuGoster')}</Button>}>
              {sekme === 'az' && ilk?.panelEsigi ? null : t(`stok.durumBosMetin.${sekme}`)}
            </EmptyState>
          ) : typeof yer === 'number' ? (
            <EmptyState bare icon={<Boxes />} title={t('stok.yerBos')} action={<Button onClick={() => setYer('tumu')}>{t('stok.tumunuGoster')}</Button>}>
              {t('stok.yerBosMetin')}
            </EmptyState>
          ) : (
            <EmptyState bare icon={<Boxes />} title={t('stok.bosBaslik')}>
              {t('stok.bosMetin')}
            </EmptyState>
          )
        ) : (
          <>
            <ul className="divide-y divide-[var(--admin-divider)]" aria-busy={liste.isFetching || undefined}>
              {satirlar.map((s) => (
                <li key={s.productId}>
                  <StokSatiri s={s} onOpen={() => setSecili(s)} />
                </li>
              ))}
            </ul>
            {liste.hasNextPage && (
              <div className="flex justify-center border-t border-[var(--admin-divider)] p-3">
                <Button variant="ghost" loading={liste.isFetchingNextPage} onClick={() => void liste.fetchNextPage()}>
                  {t('stok.dahaFazla')}
                </Button>
              </div>
            )}
          </>
        )}
      </Card>
      <StokBelgeleri onOkut={setOkutma} />
      <HareketCekmecesi urun={secili} yerli={yer !== 'tumu'} onClose={() => setSecili(null)} />
      <BelgeOkutma acikBelge={okutma} onClose={() => setOkutma(null)} />
    </div>
  );
}

/**
 * "Yer" seçimi (iç depolar; durum sekmelerinin yanında): Tümü, Mağaza ve depolar; arşivdeki depo "(arşiv)" ekiyle. Görünen
 * ve erişilebilir adı "Yer"
 */
function YerSecimi({ depolar, value, onChange }: { depolar: StokDepoDTO[]; value: StokYeri; onChange: (y: StokYeri) => void }) {
  const t = useT();
  return (
    <label className="mb-4 flex w-full items-center gap-2 text-[13px] text-[var(--admin-text-soft)] sm:w-auto">
      <span className="shrink-0">{t('stok.yer')}</span>
      <Select
        aria-label={t('stok.yer')}
        value={String(value)}
        onChange={(e) => {
          const v = e.target.value;
          onChange(v === 'tumu' || v === 'magaza' ? v : Number(v));
        }}
        className="min-w-0 flex-1 sm:w-56 sm:flex-none"
      >
        <option value="tumu">{t('stok.yer.tumu')}</option>
        <option value="magaza">{t('stok.yer.magaza')}</option>
        {depolar.map((d) => (
          <option key={d.id} value={String(d.id)}>
            {d.active ? d.name : t('stok.yer.arsiv', { ad: d.name })}
          </option>
        ))}
      </Select>
    </label>
  );
}

function StokSatiri({ s, onOpen }: { s: StokBakiyeDTO; onOpen: () => void }) {
  const t = useT();
  const dil = useDilDegeri();
  const kodlar = [s.barcode && [t('stok.barkod'), s.barcode], s.sku && [t('stok.stokKodu'), s.sku]].filter((k): k is [string, string] => !!k);
  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex min-h-14 w-full items-center gap-3 px-4 py-2.5 text-left transition-colors hover:bg-[var(--admin-panel)] focus-visible:bg-[var(--admin-panel)] focus-visible:outline-none sm:px-5"
    >
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="min-w-0 break-words text-sm font-semibold text-[var(--admin-text)]">{s.name}</span>
          {!s.onSale && <Badge>{t('stok.satistaDegil')}</Badge>}
        </span>
        {kodlar.length > 0 && (
          <span className="mt-0.5 flex flex-wrap gap-x-3 text-xs text-[var(--admin-text-mute)]">
            {kodlar.map(([ad, deger]) => (
              <span key={ad} className="min-w-0 [overflow-wrap:anywhere]">
                {ad} <span className="tabular-nums text-[var(--admin-text-soft)]">{deger}</span>
              </span>
            ))}
          </span>
        )}
      </span>
      <span className="shrink-0 text-right">
        {s.tracked ? (
          <span className={cn('block text-lg font-semibold tabular-nums', s.qty < 0 ? 'text-[var(--admin-danger-ink)]' : 'text-[var(--admin-text)]')} title={s.qty < 0 ? t('stok.eksiNot') : undefined}>
            {kalan(s.qty)}
          </span>
        ) : (
          <span className="block text-xs text-[var(--admin-text-mute)]">{t('stok.hareketYok')}</span>
        )}
        {s.tracked && s.updatedAt && <span className="block text-[11px] text-[var(--admin-text-mute)] tabular-nums">{tarihSaat(s.updatedAt, dil)}</span>}
      </span>
      <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-[var(--admin-text-mute)]" />
    </button>
  );
}

/** Ürün penceresinin başındaki kutu: adedin yerlere dağılımı ve son bilinen yer (adet taşımaz); ikisi de yoksa kutu da yok */
export function YerKutusu({ dagilim, yer }: { dagilim?: StokHareketleriDTO['dagilim']; yer?: string }) {
  const t = useT();
  if (!dagilim && !yer) return null;
  return (
    <div className="mb-4 rounded-xl bg-[var(--admin-panel)] px-3 py-2.5">
      {dagilim && (
        <>
          <p className="text-xs font-medium text-[var(--admin-text-mute)]">{t('stok.dagilim')}</p>
          <p className="mt-0.5 text-sm text-[var(--admin-text)] tabular-nums [overflow-wrap:anywhere]">
            {[`${t('stok.yer.magaza')} ${kalan(dagilim.magaza)}`, ...dagilim.depolar.map((d) => `${d.name} ${kalan(d.qty)}`)].join(' · ')}
          </p>
        </>
      )}
      {yer && <p className={cn('text-sm text-[var(--admin-text)] [overflow-wrap:anywhere]', dagilim && 'mt-1')}>{t('perakende.sonYeri', { yer })}</p>}
    </div>
  );
}

/**
 * Ürünün hareket geçmişi. Ürünün en az bir depo kaydı varsa başta yerlere dağılımı ("Mağaza 4 · Arka depo 12") ve her
 * hareketin yeri; biliniyorsa başta son yeri de (YerKutusu). `yerli`: liste bir yere süzülüydü; satırın adedi o yerin adedidir, başlığın "Kalan"ı (toplam) geçmiş
 * gelince yazılır
 */
function HareketCekmecesi({ urun, yerli, onClose }: { urun: StokBakiyeDTO | null; yerli: boolean; onClose: () => void }) {
  const t = useT();
  const q = useInfiniteQuery({
    queryKey: ['stok-defteri', 'hareketler', urun?.productId],
    queryFn: ({ pageParam }) => get<StokHareketleriDTO>(`/stock/${encodeURIComponent(urun!.productId)}/moves${pageParam ? `?once=${pageParam}` : ''}`),
    initialPageParam: 0,
    getNextPageParam: (son) => son.devami ?? undefined,
    enabled: !!urun,
  });
  const guncel = q.data?.pages[0]?.urun ?? (yerli ? null : urun);
  const hareketler = q.data?.pages.flatMap((p) => p.hareketler) ?? [];
  const dagilim = q.data?.pages[0]?.dagilim;
  return (
    <QuickLook
      open={!!urun}
      onClose={onClose}
      label={t('stok.gecmis')}
      title={(q.data?.pages[0]?.urun ?? urun)?.name ?? ''}
      subtitle={guncel ? `${t('stok.kalan')}: ${kalan(guncel.qty)}${guncel.qty < 0 ? ` · ${t('stok.eksiNot')}` : ''}` : undefined}
    >
      <YerKutusu dagilim={dagilim} yer={q.data?.pages[0]?.urun.shelf} />
      <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-[var(--admin-text)]">
        <History aria-hidden="true" className="size-4 text-[var(--admin-text-mute)]" />
        {t('stok.gecmis')}
      </h3>
      {q.isPending ? (
        <ListSkeleton rows={5} className="p-0" />
      ) : q.isError ? (
        <ErrorState compact title={t('stok.gecmisAlinamadi')} error={q.error} onRetry={() => void q.refetch()} retrying={q.isFetching} />
      ) : hareketler.length === 0 ? (
        <EmptyState bare icon={<History />} title={t('stok.gecmisBos')}>
          {t('stok.gecmisBosMetin')}
        </EmptyState>
      ) : (
        <>
          <ul className="divide-y divide-[var(--admin-divider)]">
            {hareketler.map((h) => (
              // Depolu üründe Mağaza'daki hareketin yeri de yazılır (depo transferinin iki yanı görünsün); deposuz üründe yer yok
              <HareketSatiri key={h.id} h={h} yer={h.depo?.name ?? (dagilim ? t('stok.yer.magaza') : null)} />
            ))}
          </ul>
          {q.hasNextPage && (
            <div className="mt-3 flex justify-center">
              <Button variant="ghost" loading={q.isFetchingNextPage} onClick={() => void q.fetchNextPage()}>
                {t('stok.dahaFazla')}
              </Button>
            </div>
          )}
        </>
      )}
    </QuickLook>
  );
}

function HareketSatiri({ h, yer }: { h: StokHareketDTO; yer: string | null }) {
  const t = useT();
  const dil = useDilDegeri();
  const kaynak = h.orderNo != null ? t('stok.siparis', { no: h.orderNo }) : h.ref ? t('stok.belge', { ref: h.ref }) : null;
  const alt = [tarihSaat(h.at, dil), kaynak, h.userName].filter(Boolean).join(' · ');
  return (
    <li className="flex items-start gap-3 py-2.5">
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium text-[var(--admin-text)]">{t(`stok.tur.${h.type}`)}</span>
        {yer != null && <span className="block text-xs text-[var(--admin-text-soft)] [overflow-wrap:anywhere]">{t('stok.hareketYeri', { ad: yer })}</span>}
        <span className="block text-xs text-[var(--admin-text-mute)] tabular-nums">{alt}</span>
        {h.effectiveAt != null && <span className="block text-xs text-[var(--admin-text-mute)] tabular-nums">{t('stok.etkin', { an: tarihSaat(h.effectiveAt, dil) })}</span>}
        {h.ilkAdet != null && <span className="block text-xs text-[var(--admin-text-mute)] tabular-nums">{t('stok.duzeltildi', { eski: adet(h.ilkAdet), yeni: adet(h.qty) })}</span>}
      </span>
      <span className={cn('shrink-0 text-base font-semibold tabular-nums', h.qty < 0 ? 'text-[var(--admin-text)]' : 'text-[var(--admin-success)]')}>{adet(h.qty)}</span>
    </li>
  );
}
