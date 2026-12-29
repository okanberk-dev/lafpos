import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FileCheck2, History, RefreshCw, ScanBarcode, Tag } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { IS_ETIKET_EN_COK } from '@shared/etiket';
import type { EtiketBelgesiDTO } from '@shared/etiket-ekrani';
import type { StokAcikBelgeDTO, StokBekleyenBelgeDTO, StokBelgeDurumuDTO, StokDevirDurumuDTO, StokUrunYenilemeDTO, StokUygulananBelgeDTO } from '@shared/stok-belgesi';
import { Badge, Card, EmptyState } from '@/components/admin/ui';
import { Button } from '@/components/ui/Button';
import { ErrorState, ListSkeleton, Notice } from '@/components/ui/misc';
import { errorMessage, get, hataDegerleri, post } from '@/lib/api';
import { useAuth, useCan } from '@/lib/auth';
import { useBootQuery } from '@/lib/boot';
import { useDilDegeri, useT } from '@/lib/dil';
import { belgeUrunleriEkle } from '@/lib/etiket-listesi';
import { useTick } from '@/lib/hooks';
import { tarihSaat } from '@/lib/rapor-bicim';
import { type BekleyenOkutma, useBekleyenOkutmalar } from '@/lib/okutma-kuyrugu';
import { sunucuMetni } from '@/lib/sunucu-metni';
import { toast } from '@/lib/toast';
import { belgeAdi } from './BelgeOkutma';
import { EksikStokBelgeleri } from './EksikStokBelgeleri';

const BOLUM_BASLIGI = 'text-sm font-semibold text-[var(--admin-text)]';
/** Panelin bildirimiyle (`sync` konusu) yenilenir */
const ANAHTAR = ['sync', 'stok-belgeler'] as const;

/**
 * Yönetim › Stok › "Panelden gelen belgeler" (KP-16b; server/sync/stok-belgesi.ts): panelde onaylanan sayım, mal kabul,
 * stok çıkışı ve depo transferi kendiliğinden stoğa işlenir; kart son alımı ve hatasını, bekleyen belgeleri nedeniyle
 * (belgedeki depo kasada tanımlı değilse o da), son uygulananları gösterir. "Panelden belgeleri al" en sık 30 saniyede
 * bir (sunucu da denetler). Ekran açılınca liste arka planda en sık dakikada bir çekilir (ilk okumanın `ekran=1`'i).
 * Ürünü kasada olmayan belgenin satırı ne yapılacağını söyler; "Ürünleri yenile" (menüsü yenilenen kasada) ürün listesini
 * alıp belgeyi yeniden dener, "Panelden belgeleri al" da böyle belge kalınca aynısını yapar.
 * Panelde açık sayım, mal kabul ve stok çıkışları üstte, türü, sayımın kapsamı ve iç depodaysa yeriyle: "Okut" kasadan
 * okutma penceresini açar (KP-55, `BelgeOkutma`). Sayıldığı doğrulanmamış ya da sayılmamış okutması olan belgeler (kapanmış
 * olsa da) en üstte uyarıyla durur. Denemenin devri paneli beklerken ya da panel onu kabul etmeyince kart bunu söyler.
 * Panelde gerçek stok olup kasada bulunmayan belgeler kırmızı uyarıda; patron "Eksik stok belgelerini geri getir"i görür
 */
export function StokBelgeleri({ onOkut }: { onOkut: (belge: StokAcikBelgeDTO) => void }) {
  const t = useT();
  const dil = useDilDegeri();
  const qc = useQueryClient();
  const ilk = useRef(true);
  const patron = useAuth((st) => st.me?.role === 'patron');
  const [geriGetir, setGeriGetir] = useState(false);
  const yenilenir = !!useBootQuery().data?.integrations.menuYenile;
  /** Son basışta ürünlerin yenilenmesinin sonucu: kart kendiliğinden tazelenince de kalır */
  const [urunler, setUrunler] = useState<{ sonuc: StokUrunYenilemeDTO; an: number } | null>(null);
  const q = useQuery({
    queryKey: ANAHTAR,
    queryFn: () => {
      const ekran = ilk.current;
      ilk.current = false;
      return get<StokBelgeDurumuDTO>(`/stock/belgeler${ekran ? '?ekran=1' : ''}`);
    },
  });
  const yaz = (d: StokBelgeDurumuDTO) => {
    qc.setQueryData(ANAHTAR, d);
    setUrunler(d.urunler ? { sonuc: d.urunler, an: Date.now() } : null);
  };
  /** Ürünler yenilendiyse belgenin sonucunu söyler; söylenecek yoksa false */
  const urunBildirimi = (u: StokUrunYenilemeDTO | undefined): boolean => {
    if (u?.durum !== 'yenilendi' || !(u.kalan.length || u.islenen.length)) return false;
    if (u.kalan.length) toast.warn(t('stok.belgeler.urunKaldi'));
    else toast.ok(t('stok.belgeler.urunGeldi', { sayi: u.islenen.length }));
    return true;
  };
  const al = useMutation({
    mutationFn: () => post<StokBelgeDurumuDTO>('/stock/belgeler/al'),
    onSuccess: (d) => {
      yaz(d);
      if (d.hata || d.arsiv) toast.ok(t('stok.belgeler.alinamadi'));
      else if (!urunBildirimi(d.urunler)) toast.ok(t('stok.belgeler.alindi'));
    },
    onError: (e) => toast.err(errorMessage(e)),
  });
  const yenile = useMutation({
    mutationFn: () => post<StokBelgeDurumuDTO>('/stock/belgeler/urunler'),
    onSuccess: (d) => {
      yaz(d);
      if (!urunBildirimi(d.urunler) && d.urunler?.durum === 'yenilendi' && d.hata) toast.warn(t('stok.belgeler.alinamadi'));
    },
    onError: (e) => toast.err(errorMessage(e)),
  });
  const d = q.data;
  const bekle = useKalanSure(d?.elleKalan ?? 0, q.dataUpdatedAt);
  const bekleMs = urunler?.sonuc.durum === 'bekle' ? urunler.sonuc.bekleMs : 0;
  const urunBekle = useKalanSure(bekleMs, urunler?.an ?? 0);
  const hazir = !!d?.bagli && d.panelStok;
  const durum = !d ? undefined : d.sonBasari ? t('stok.belgeler.sonAlim', { an: tarihSaat(d.sonBasari, dil) }) : t('stok.belgeler.hicAlinmadi');

  return (
    <Card
      title={t('stok.belgeler.baslik')}
      subtitle={durum}
      actions={
        <Button icon={<RefreshCw aria-hidden="true" />} loading={al.isPending} disabled={!hazir || bekle || yenile.isPending} onClick={() => al.mutate()}>
          {t('stok.belgeler.al')}
        </Button>
      }
    >
      {/* Kasaya ulaşılamazken de görünür: liste alınamasa bile bekleyen okutma kaybolmaz */}
      <div className="space-y-4">
        <SayilmayanOkutmalar onAc={onOkut} />
        {q.isPending ? (
          <ListSkeleton rows={3} className="p-0" />
        ) : q.isError ? (
          <ErrorState compact title={t('stok.belgeler.durumAlinamadi')} error={q.error} onRetry={() => void q.refetch()} retrying={q.isFetching} />
        ) : (
          <div className="space-y-4">
            <p className="text-sm text-[var(--admin-text-soft)]">{t('stok.belgeler.aciklama')}</p>
            {!d!.bagli ? (
              <Notice tone="info">{t('stok.belgeler.bagliDegil')}</Notice>
            ) : !d!.panelStok ? (
              <Notice tone="info">{t('stok.belgeler.panelGondermiyor')}</Notice>
            ) : null}
            {d!.hata && (
              <Notice tone="warn" title={t('stok.belgeler.hataBaslik')}>
                {d!.sonDeneme ? `${tarihSaat(d!.sonDeneme, dil)} · ` : ''}
                {sunucuMetni(dil, d!.hata)}
              </Notice>
            )}
            {d!.eksik && (
              <Notice tone="danger" title={t('stok.geri.uyariBaslik')}>
                <p className="[overflow-wrap:anywhere]">{t('stok.geri.uyari', { belgeler: d!.eksik.map((id) => `#${id}`).join(', ') })}</p>
                {!patron && <p className="mt-1">{t('stok.geri.uyariPatron')}</p>}
              </Notice>
            )}
            {patron && hazir && (
              <Button wrap icon={<History aria-hidden="true" />} onClick={() => setGeriGetir(true)}>
                {t('stok.geri.dugme')}
              </Button>
            )}
            {d!.devir && <DevirDurumu d={d!.devir} />}
            {d!.arsiv && <ArsivSorunu a={d!.arsiv} />}
            {d!.gidecek > 0 && <p className="text-xs text-[var(--admin-text-mute)]">{t('stok.belgeler.gidecek', { sayi: d!.gidecek })}</p>}
            {d!.acik.length > 0 && (
              <section>
                <h3 className={BOLUM_BASLIGI}>{t('stok.belgeler.acik')}</h3>
                <ul className="mt-1 divide-y divide-[var(--admin-divider)]">
                  {d!.acik.map((b) => (
                    <AcikSatiri key={b.belge} b={b} onOkut={() => onOkut(b)} />
                  ))}
                </ul>
              </section>
            )}
            {d!.bekleyenler.length > 0 && (
              <section>
                <h3 className={BOLUM_BASLIGI}>{t('stok.belgeler.bekleyenler')}</h3>
                {d!.bekleyenler.some((b) => b.neden === 'urun_yok') && (
                  <div role="status" className="mt-2 empty:hidden">
                    {urunler?.sonuc.durum === 'hata' && (
                      <Notice tone="warn" title={t('stok.belgeler.urunAlinamadi')}>
                        {sunucuMetni(dil, urunler.sonuc.hata)}
                      </Notice>
                    )}
                    {urunBekle && <UrunBekleme ms={bekleMs} an={urunler!.an} />}
                  </div>
                )}
                <ul className="mt-1 divide-y divide-[var(--admin-divider)]">
                  {d!.bekleyenler.map((b) => (
                    <BekleyenSatiri
                      key={b.belge}
                      b={b}
                      halaYok={urunler?.sonuc.durum === 'yenilendi' && urunler.sonuc.kalan.includes(b.belge)}
                      yenile={yenilenir ? { bas: () => yenile.mutate(), suruyor: yenile.isPending, kapali: !hazir || urunBekle || al.isPending } : null}
                    />
                  ))}
                </ul>
              </section>
            )}
            {d!.uygulananlar.length > 0 ? (
              <section>
                <h3 className={BOLUM_BASLIGI}>{t('stok.belgeler.uygulananlar')}</h3>
                <ul className="mt-1 divide-y divide-[var(--admin-divider)]">
                  {d!.uygulananlar.map((u) => (
                    <UygulananSatiri key={u.belge} u={u} />
                  ))}
                </ul>
              </section>
            ) : (
              d!.bekleyenler.length === 0 &&
              d!.acik.length === 0 && (
                <EmptyState bare icon={<FileCheck2 />} title={t('stok.belgeler.bos')}>
                  {t('stok.belgeler.bosMetin')}
                </EmptyState>
              )
            )}
          </div>
        )}
      </div>
      {geriGetir && <EksikStokBelgeleri onClose={() => setGeriGetir(false)} />}
    </Card>
  );
}

/** Yanıttaki bekleme süresi (ms) dolana kadar true; süre yanıtın geldiği andan sayılır, dolunca düğme kendiliğinden açılır */
function useKalanSure(kalan: number, an: number): boolean {
  const [dolan, setDolan] = useState(0);
  useEffect(() => {
    if (kalan <= 0) return;
    const id = setTimeout(() => setDolan(an), Math.max(0, an + kalan - Date.now()));
    return () => clearTimeout(id);
  }, [kalan, an]);
  return kalan > 0 && dolan !== an;
}

/** Eski sayımların ayrıntısı panelden alınamadı: nedeni ve kaç sayımın eksik olduğu */
function ArsivSorunu({ a }: { a: NonNullable<StokBelgeDurumuDTO['arsiv']> }) {
  const t = useT();
  return (
    <Notice tone="warn" title={t('stok.arsiv.baslik')}>
      <p>{sunucuMetni(useDilDegeri(), a.hata)}</p>
      <p className="mt-1">
        {a.sayi > 0 && `${t('stok.arsiv.eksik', { sayi: a.sayi })}. `}
        {t('stok.arsiv.yeniden')}
      </p>
    </Notice>
  );
}

/**
 * Denemenin devri: panelin kabul etmediği mesaj, başka şubenin sayılan kasa ve gerçek stok sayılmayan belgeler kırmızı;
 * önceki şubenin gitmeyecek mesajları uyarı; sırada bekleyen yalnız yazı
 */
function DevirDurumu({ d }: { d: StokDevirDurumuDTO }) {
  const t = useT();
  const hata = sunucuMetni(useDilDegeri(), d.hata);
  const belgeler = (ids: number[]) => ids.map((id) => `#${id}`).join(', ');
  return (
    <>
      {d.reddedildi && (
        <Notice tone="danger" title={t('stok.devir.retBaslik')}>
          <p>{t('stok.devir.ret')}</p>
          {hata && <p className="mt-1">{hata}</p>}
        </Notice>
      )}
      {d.yanlisSube && (
        <Notice tone="danger" title={t('stok.devir.subeBaslik')}>
          <p>{t('stok.devir.sube')}</p>
          {hata && <p className="mt-1">{hata}</p>}
        </Notice>
      )}
      {d.oncekiSube && (
        <Notice tone="warn" title={t('stok.devir.oncekiSubeBaslik')}>
          {t('stok.devir.oncekiSube', { sayi: d.oncekiSube.sayi, sube: d.oncekiSube.subeler.join(', ') })}
        </Notice>
      )}
      {d.yok.length + d.baskaKasa.length > 0 && (
        <Notice tone="danger" title={t('stok.devir.eksikBaslik')}>
          {d.yok.length > 0 && <p className="[overflow-wrap:anywhere]">{t('stok.devir.yok', { belgeler: belgeler(d.yok) })}</p>}
          {d.baskaKasa.length > 0 && <p className="[overflow-wrap:anywhere]">{t('stok.devir.baskaKasa', { belgeler: belgeler(d.baskaKasa) })}</p>}
          <p className="mt-1">{t('stok.devir.eksik')}</p>
        </Notice>
      )}
      {d.bekleyen > 0 && !d.reddedildi && !d.yanlisSube && (
        <p className="text-xs text-[var(--admin-text-mute)]">
          {t('stok.devir.bekliyor', { sayi: d.bekleyen })}
          {hata && ` · ${hata}`}
        </p>
      )}
    </>
  );
}

/** Kasanın yanıtlamadığı ya da reddettiği okutmalar, belge başına (src/lib/okutma-kuyrugu.ts) */
function SayilmayanOkutmalar({ onAc }: { onAc: (b: StokAcikBelgeDTO) => void }) {
  const t = useT();
  const belgeler = new Map<number, BekleyenOkutma[]>();
  for (const o of useBekleyenOkutmalar()) if (o.durum !== 'gidiyor') belgeler.set(o.belge.belge, [...(belgeler.get(o.belge.belge) ?? []), o]);
  return [...belgeler.values()].map((l) => {
    const b = l[0]!.belge;
    return (
      <Notice key={b.belge} tone="warn" title={belgeAdi(t, b)}>
        <p>{t('stok.okutma.dogrulanmayan', { sayi: l.length })}</p>
        <Button size="sm" className="mt-2" onClick={() => onAc(b)} aria-label={t('stok.okutma.gosterBelge', { belge: belgeAdi(t, b) })}>
          {t('stok.okutma.goster')}
        </Button>
      </Notice>
    );
  });
}

function AcikSatiri({ b, onOkut }: { b: StokAcikBelgeDTO; onOkut: () => void }) {
  const t = useT();
  const dil = useDilDegeri();
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5">
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium text-[var(--admin-text)] [overflow-wrap:anywhere]">
          {t(`stok.tur.${b.tur}`)} <span className="font-normal text-[var(--admin-text-mute)] tabular-nums">#{b.belge}</span>
          {b.yer && ` · ${b.yer}`}
        </span>
        <span className="block text-xs text-[var(--admin-text-mute)] tabular-nums">
          {[b.kapsam && t(`stok.kapsam.${b.kapsam}`), t('stok.belgeler.acildi', { an: tarihSaat(b.acildi, dil) })].filter(Boolean).join(' · ')}
        </span>
      </span>
      <Button icon={<ScanBarcode aria-hidden="true" />} onClick={onOkut} aria-label={t('stok.belgeler.okutBelge', { belge: belgeAdi(t, b) })} className="shrink-0">
        {t('stok.belgeler.okut')}
      </Button>
    </li>
  );
}

/** Ürünlerin yeniden alınabilmesine kalan süre, saniyede bir azalır; ekran okuyucu onu bir kez okur */
function UrunBekleme({ ms, an }: { ms: number; an: number }) {
  const t = useT();
  const dil = useDilDegeri();
  const now = useTick(1000);
  const cumle = (kalan: number) => t('stok.belgeler.urunSonra', { sure: hataDegerleri({ beklemeSn: Math.max(kalan, 1) / 1000 }, dil).sure! });
  return (
    <Notice tone="info">
      <span className="sr-only">{cumle(ms)}</span>
      <span aria-hidden="true">{cumle(an + ms - now)}</span>
    </Notice>
  );
}

/** `halaYok`: son yenilemeden sonra da ürünü gelmedi. `yenile`: kasanın ürün listesi yenilenmiyorsa (menü panelden ya da siteden gelmiyor) null */
function BekleyenSatiri({ b, halaYok, yenile }: { b: StokBekleyenBelgeDTO; halaYok: boolean; yenile: { bas: () => void; suruyor: boolean; kapali: boolean } | null }) {
  const t = useT();
  const urunYok = b.neden === 'urun_yok';
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2.5">
      <span className="min-w-0 flex-[1_1_14rem]">
        <span className="block text-sm font-medium text-[var(--admin-text)]">
          {b.tur ? t(`stok.tur.${b.tur}`) : t('stok.belgeler.belge')} <span className="font-normal text-[var(--admin-text-mute)] tabular-nums">{t('stok.belgeler.kimlik', { belge: b.belge, surum: b.surum })}</span>
        </span>
        <span className="block text-xs text-[var(--admin-text-soft)]">{t(`stok.belgeler.neden.${b.neden}`, { sayi: b.sayi ?? 0 })}</span>
        {urunYok && <span className="block text-xs text-[var(--admin-text-soft)]">{t(halaYok ? 'stok.belgeler.urunHala' : yenile ? 'stok.belgeler.urunYenileyin' : 'stok.belgeler.urunBekle')}</span>}
      </span>
      {urunYok && yenile && (
        <Button icon={<RefreshCw aria-hidden="true" />} loading={yenile.suruyor} disabled={yenile.kapali} onClick={yenile.bas} className="shrink-0">
          {t('stok.belgeler.urunleriYenile')}
        </Button>
      )}
    </li>
  );
}

/** "Etiketleri bas" (etiket basımı açık mağaza): belgenin mağazaya getirdiği ürünler 1 etiketle Etiket bas'ın listesine girer, ekran açılır */
function UygulananSatiri({ u }: { u: StokUygulananBelgeDTO }) {
  const t = useT();
  const dil = useDilDegeri();
  const can = useCan();
  const navigate = useNavigate();
  const etiketle = useMutation({
    mutationFn: () => get<EtiketBelgesiDTO>(`/etiket/belge/${u.belge}`),
    onSuccess: (d) => {
      const eklenen = belgeUrunleriEkle(d.satirlar);
      if (eklenen) navigate('/etiket');
      else toast.warn(eklenen === null ? t('stok.belgeler.etiketCok', { n: IS_ETIKET_EN_COK }) : t('stok.belgeler.etiketYok'));
    },
    onError: (e) => toast.err(`${t('stok.belgeler.etiketAlinamadi')}. ${errorMessage(e)}`),
  });
  return (
    <li className="flex flex-wrap items-start gap-x-3 gap-y-1 py-2.5">
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium text-[var(--admin-text)]">
          {t(`stok.tur.${u.tur}`)} <span className="font-normal text-[var(--admin-text-mute)] tabular-nums">{t('stok.belgeler.kimlik', { belge: u.belge, surum: u.surum })}</span>
        </span>
        <span className="block text-xs text-[var(--admin-text-mute)] tabular-nums">{t('stok.belgeler.uygulandi', { an: tarihSaat(u.at, dil) })}</span>
      </span>
      <span className="flex flex-wrap gap-1.5">
        {u.egitim && <Badge>{t('stok.belgeler.deneme')}</Badge>}
        {u.uygulanmayan > 0 && <Badge tone="warning">{t('stok.belgeler.uygulanmayan', { sayi: u.uygulanmayan })}</Badge>}
        {!u.bildirildi && <Badge tone="info">{t('stok.belgeler.bildirilecek')}</Badge>}
      </span>
      {u.etiket && can('etiket.bas') && (
        <Button size="lg" loading={etiketle.isPending} icon={<Tag className="size-4" />} aria-label={t('stok.belgeler.etiketBelge', { belge: t('stok.belgeler.kimlik', { belge: u.belge, surum: u.surum }) })} onClick={() => etiketle.mutate()}>
          {t('stok.belgeler.etiket')}
        </Button>
      )}
    </li>
  );
}
