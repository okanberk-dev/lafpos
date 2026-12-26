import { type CSSProperties, type ReactNode, useEffect, useMemo, useRef } from 'react';
import { type BaskiOlcusu, baskiOlcusu, type Etiket, etiketTuru } from '@shared/etiket';
import { ayarTasiyor, DUSENLER, etiketCiz, etiketYerlesimi, rasterAyarla } from '@shared/etiket-cizim';
import type { EtiketAyariDTO } from '@shared/etiket-ekrani';
import { Card, Notice } from '@/components/ui/misc';
import { type EtiketAnahtari, useEtiketT } from './metin';

/** Etikette kısalan ve sığmayan parçalar; listenin satırında da yazar. İki etiket önizleniyorsa ikisininki bir arada */
export function onizlemeNotlari(etiketler: readonly Etiket[], olcu: BaskiOlcusu, t: ReturnType<typeof useEtiketT>): string[] {
  const yerler = etiketler.map((e) => etiketYerlesimi(e, olcu));
  const dusen = DUSENLER.filter((p) => yerler.some((y) => y.dusen.includes(p)));
  return [
    yerler.some((y) => y.kisaldi) && t('etiket.onizleme.kisaldi'),
    yerler.some((y) => y.kodKisaldi) && t('etiket.onizleme.kodKisaldi'),
    dusen.length > 0 && t('etiket.onizleme.sigmadi', { liste: dusen.map((p) => t(`etiket.onizleme.parca.${p}`)).join(', ') }),
  ].filter((x): x is string => !!x);
}

const turAdi = (e: Etiket): EtiketAnahtari => `etiket.tur.${etiketTuru(e)}`;

/** Boyu eninden uzun etiket ekrana sığsın diye daralır; öbürlerinin en büyük eni (26rem) sınıftadır */
export const resimEni = (en: number, boy: number): CSSProperties | undefined => (boy > en ? { maxWidth: `${Math.round((260 * en) / boy) / 10}rem` } : undefined);

/** Etiketin resmi: yazıcıya giden görüntünün aynısı (shared/etiket-cizim.ts), kaydırma ve ters baskı da uygulanmış */
function EtiketTuvali({ etiket, ayar }: { etiket: Etiket; ayar: EtiketAyariDTO }) {
  const t = useEtiketT();
  const tuval = useRef<HTMLCanvasElement>(null);
  const raster = useMemo(() => rasterAyarla(etiketCiz(etiket, baskiOlcusu(ayar)), ayar, ayar), [etiket, ayar]);

  useEffect(() => {
    const el = tuval.current;
    const ctx = el?.getContext('2d');
    if (!el || !ctx) return;
    const { width, height, bits } = raster;
    el.width = width;
    el.height = height;
    const resim = ctx.createImageData(width, height);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const siyah = bits[y * (width / 8) + (x >> 3)]! & (0x80 >> (x & 7));
        const o = (y * width + x) * 4;
        resim.data.fill(siyah ? 0 : 255, o, o + 3);
        resim.data[o + 3] = 255;
      }
    }
    ctx.putImageData(resim, 0, 0);
  }, [raster]);

  // Oran baştan belli: resim çizilince altındakiler kaymaz
  return <canvas ref={tuval} width={raster.width} height={raster.height} role="img" aria-label={t('etiket.onizleme.resim', { ad: etiket.ad, tur: t(turAdi(etiket)) })} data-etiket-onizleme={etiketTuru(etiket)} style={resimEni(raster.width, raster.height)} className="mx-auto block h-auto w-full max-w-[26rem] rounded-md bg-white" />;
}

/** Basılacak etiketin resmi, adıyla; hangi etiketin basılacağı sorulurken indirimdeki ürünün iki etiketi alt alta. `adsiz`: tek etiketin adı kartın başlığında */
export function EtiketResimleri({ etiketler, ayar, adsiz = false }: { etiketler: readonly Etiket[]; ayar: EtiketAyariDTO; adsiz?: boolean }) {
  const t = useEtiketT();
  return (
    <div className="grid gap-5 rounded-xl bg-[var(--k-well)] p-4">
      {etiketler.map((e) => (
        <figure key={etiketTuru(e)} className="m-0 min-w-0">
          {!(adsiz && etiketler.length === 1) && <figcaption className="mx-auto mb-2 max-w-[26rem] text-[13px] font-semibold">{t(turAdi(e))}</figcaption>}
          <EtiketTuvali etiket={e} ayar={ayar} />
        </figure>
      ))}
    </div>
  );
}

/** Geniş ekranda listenin yanındaki önizleme; dar ekranda resim seçili satırın içindedir (EtiketSatirlari.tsx). `not_`: resmin altındaki satır */
export function EtiketOnizlemesi({ etiketler, ayar, not_ }: { etiketler: readonly Etiket[]; ayar: EtiketAyariDTO; not_?: ReactNode }) {
  const t = useEtiketT();
  const { rulo } = baskiOlcusu(ayar);
  const notlar = useMemo(() => onizlemeNotlari(etiketler, baskiOlcusu(ayar), t), [etiketler, ayar, t]);
  const [ilk, ikinci] = etiketler;
  return (
    <Card title={ilk && !ikinci ? `${t('etiket.onizleme.baslik')}: ${t(turAdi(ilk))}` : t('etiket.onizleme.baslik')} subtitle={t('etiket.yazici.boyDeger', { en: rulo.en, boy: rulo.boy })}>
      <div className="space-y-3 p-5">
        {ilk ? <EtiketResimleri etiketler={etiketler} ayar={ayar} adsiz /> : <p className="text-sm text-muted">{t('etiket.onizleme.bos')}</p>}
        {not_}
        {notlar.length > 0 && (
          <Notice tone="warn">
            <ul className="space-y-1">
              {notlar.map((n) => (
                <li key={n}>{n}</li>
              ))}
            </ul>
          </Notice>
        )}
      </div>
    </Card>
  );
}

/** Kaydırma önizlemedeki etiketin bir kenarını kesiyor mu */
export const kaydirmaTasiyor = (etiket: Etiket | null, ayar: EtiketAyariDTO): boolean => !!etiket && ayarTasiyor(etiketCiz(etiket, baskiOlcusu(ayar)), ayar, ayar);
