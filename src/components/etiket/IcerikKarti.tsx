import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronRight } from 'lucide-react';
import { useMemo, useState } from 'react';
import { alanAcik, baskiOlcusu, type Etiket, ETIKET_ALANLARI, type EtiketAlani, etiketTuru, type EtiketTuru } from '@shared/etiket';
import type { EtiketEkraniDTO, EtiketOrnegiDTO } from '@shared/etiket-ekrani';
import { Segmented, Toggle } from '@/components/ui/Field';
import { Badge, Card, ErrorState, Notice } from '@/components/ui/misc';
import { errorMessage, get, patch } from '@/lib/api';
import { toast } from '@/lib/toast';
import { EtiketResimleri, onizlemeNotlari, resimEni } from './EtiketResmi';
import type { UrunBilgisi } from './EtiketSatirlari';
import { ETIKET_DURUM_KEY } from './IsKarti';
import { useEtiketT } from './metin';

const TURLER = Object.keys(ETIKET_ALANLARI) as EtiketTuru[];
const alanlari = (tur: EtiketTuru) => Object.keys(ETIKET_ALANLARI[tur]) as EtiketAlani[];

/** Seçili ürünün bu türdeki etiketi; indirimde olmayan ürünün indirim etiketi yoktur */
const urununEtiketi = (etiket: Etiket | null | undefined, tur: EtiketTuru): Etiket | null => (!etiket ? null : tur === 'urun' ? { ...etiket, eskiFiyat: null } : etiketTuru(etiket) === 'indirim' ? etiket : null);

/**
 * Etiketin içeriği (`ayar.yonet`): her etikette nelerin yazacağı ve o etiketin resmi. Kart kapalı gelir; içi açılınca çizilir,
 * örnek de o zaman istenir
 */
export function IcerikKarti({ ekran, secili }: { ekran: EtiketEkraniDTO; secili: UrunBilgisi | undefined }) {
  const t = useEtiketT();
  const [acik, setAcik] = useState(false);
  return (
    <Card>
      <details className="group" data-etiket-icerik="" onToggle={(e) => setAcik(e.currentTarget.open)}>
        <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 rounded-[var(--r-card)] px-5 py-3 [&::-webkit-details-marker]:hidden">
          <h3 className="min-w-0 flex-1 text-base font-semibold leading-6 tracking-[-0.015em] text-[var(--admin-text)]">{t('etiket.icerik.baslik')}</h3>
          <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-muted transition-transform duration-150 group-open:rotate-90 motion-reduce:transition-none" />
        </summary>
        {acik && <EtiketIcerigi ekran={ekran} secili={secili} />}
      </details>
    </Card>
  );
}

/**
 * Resim seçili üründendir; ürün yoksa ya da indirim etiketi için indirimde değilse sunucunun kurduğu örnektir. Fiyatın
 * anahtarı yoktur: ad, fiyat ve indirim etiketinde eski fiyat her zaman yazar
 */
export function EtiketIcerigi({ ekran, secili, ilk = 'urun' }: { ekran: EtiketEkraniDTO; secili: UrunBilgisi | undefined; ilk?: EtiketTuru }) {
  const t = useEtiketT();
  const qc = useQueryClient();
  const { ayar } = ekran;
  const [tur, setTur] = useState<EtiketTuru>(ilk);
  const basiyor = ekran.is?.asama === 'suruyor' || ekran.is?.asama === 'bekliyor' || !!ekran.yazici.deneme;

  const urun = secili?.etiket;
  const kendi = useMemo(() => urununEtiketi(urun, tur), [urun, tur]);
  const ornek = useQuery({ queryKey: ['etiket', 'ornek'], queryFn: () => get<EtiketOrnegiDTO>('/etiket/yazici/ornek'), enabled: !kendi });
  const etiket = useMemo(() => kendi ?? urununEtiketi(ornek.data?.etiket, tur), [kendi, ornek.data, tur]);
  const notlar = useMemo(() => {
    if (!etiket) return [];
    const yazar = (alan: EtiketAlani) => alanAcik(ayar.alanlar, tur, alan);
    return [...onizlemeNotlari([etiket], baskiOlcusu(ayar), t), yazar('sku') && !etiket.sku && t('etiket.icerik.skuYok'), yazar('magaza') && !etiket.magaza?.trim() && t('etiket.icerik.magazaYok')].filter((x): x is string => !!x);
  }, [etiket, ayar, tur, t]);

  // Yalnız değişen anahtar gider: arka arkaya iki dokunuş birbirini ezmez
  const degistir = async (alan: EtiketAlani, v: boolean) => {
    try {
      qc.setQueryData(ETIKET_DURUM_KEY, await patch<EtiketEkraniDTO>('/etiket/yazici', { alanlar: { [tur]: { [alan]: v } } }));
    } catch (e) {
      toast.err(errorMessage(e));
      void qc.invalidateQueries({ queryKey: ETIKET_DURUM_KEY });
    }
  };

  const { rulo } = baskiOlcusu(ayar);
  return (
    <div className="space-y-4 px-5 pb-5 pt-1">
      <Segmented<EtiketTuru> label={t('etiket.icerik.hangi')} value={tur} onChange={setTur} options={TURLER.map((value) => ({ value, label: t(`etiket.tur.${value}`) }))} />
      {ornek.isError && !etiket ? (
        <ErrorState compact title={t('etiket.icerik.ornekYok')} error={ornek.error} onRetry={() => void ornek.refetch()} retrying={ornek.isFetching} />
      ) : (
        <div className="space-y-2">
          {!kendi && (
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
              <Badge>{t('etiket.icerik.ornek')}</Badge>
              {urun && <span>{t('etiket.icerik.indirimdeDegil')}</span>}
            </div>
          )}
          {etiket ? (
            <EtiketResimleri etiketler={[etiket]} ayar={ayar} adsiz />
          ) : (
            // Örnek gelene dek yeri ayrılır: altındaki anahtarlar kaymaz
            <div className="rounded-xl bg-[var(--k-well)] p-4">
              <div className="mx-auto w-full max-w-[26rem]" style={{ aspectRatio: `${rulo.en} / ${rulo.boy}`, ...resimEni(rulo.en, rulo.boy) }} />
            </div>
          )}
        </div>
      )}
      {notlar.length > 0 && (
        <Notice tone="warn">
          <ul className="space-y-1">
            {notlar.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        </Notice>
      )}
      <div>
        <p className="text-xs text-muted">{t(basiyor ? 'etiket.icerik.isBitince' : `etiket.icerik.hep.${tur}`)}</p>
        <div className="mt-2 space-y-1 pointer-fine:space-y-3">
          {alanlari(tur).map((alan) => (
            <Toggle
              key={alan}
              block
              checked={alanAcik(ayar.alanlar, tur, alan)}
              disabled={basiyor}
              onChange={(v) => void degistir(alan, v)}
              label={t(`etiket.icerik.${alan}`)}
              hint={alan === 'barkod' || alan === 'nitelik' ? t(`etiket.icerik.${alan}Ipucu`) : undefined}
            />
          ))}
        </div>
      </div>
    </div>
  );
}
