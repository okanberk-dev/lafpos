import { useEffect, useMemo, useRef } from 'react';
import { type BaskiOlcusu, baskiOlcusu, type Etiket, RULO_HAZIR } from '@shared/etiket';
import { ayarTasiyor, etiketCiz, etiketYerlesimi, rasterAyarla } from '@shared/etiket-cizim';
import type { EtiketAyariDTO } from '@shared/etiket-ekrani';
import { Card, Notice } from '@/components/ui/misc';
import { type EtiketAnahtari, useEtiketT } from './metin';

/** Etikette kısalan ve sığmayan parçalar; listenin satırında da yazar */
export function onizlemeNotlari(etiket: Etiket, olcu: BaskiOlcusu): EtiketAnahtari[] {
  const { kisaldi, kodKisaldi, dusen } = etiketYerlesimi(etiket, olcu);
  const notlar: [boolean, EtiketAnahtari][] = [
    [kisaldi, 'etiket.onizleme.kisaldi'],
    [kodKisaldi, 'etiket.onizleme.kodKisaldi'],
    [dusen.includes('nitelik'), 'etiket.onizleme.nitelikDustu'],
    [dusen.includes('rozet'), 'etiket.onizleme.rozetDustu'],
  ];
  return notlar.flatMap(([var_, anahtar]) => (var_ ? [anahtar] : []));
}

/** Etiketin resmi: yazıcıya giden görüntünün aynısı (shared/etiket-cizim.ts), kaydırma ve ters baskı da uygulanmış */
export function EtiketTuvali({ etiket, ayar }: { etiket: Etiket; ayar: EtiketAyariDTO }) {
  const t = useEtiketT();
  const tuval = useRef<HTMLCanvasElement>(null);
  const raster = useMemo(() => rasterAyarla(etiketCiz(etiket, baskiOlcusu(ayar)), ayar), [etiket, ayar]);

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
  return (
    <div className="rounded-xl bg-[var(--k-well)] p-4">
      <canvas ref={tuval} width={raster.width} height={raster.height} role="img" aria-label={t('etiket.onizleme.resim', { ad: etiket.ad })} data-etiket-onizleme className="mx-auto block h-auto w-full max-w-[26rem] rounded-md bg-white" />
    </div>
  );
}

/** Geniş ekranda listenin yanındaki önizleme; dar ekranda resim seçili satırın içindedir (EtiketSatirlari.tsx) */
export function EtiketOnizlemesi({ etiket, ayar }: { etiket: Etiket | null; ayar: EtiketAyariDTO }) {
  const t = useEtiketT();
  const rulo = RULO_HAZIR[ayar.rulo];
  const notlar = useMemo(() => (etiket ? onizlemeNotlari(etiket, baskiOlcusu(ayar)) : []), [etiket, ayar]);
  return (
    <Card title={t('etiket.onizleme.baslik')} subtitle={t('etiket.yazici.boyDeger', { en: rulo.en, boy: rulo.boy })}>
      <div className="space-y-3 p-5">
        {etiket ? <EtiketTuvali etiket={etiket} ayar={ayar} /> : <p className="text-sm text-muted">{t('etiket.onizleme.bos')}</p>}
        {notlar.length > 0 && (
          <Notice tone="warn">
            <ul className="space-y-1">
              {notlar.map((n) => (
                <li key={n}>{t(n)}</li>
              ))}
            </ul>
          </Notice>
        )}
      </div>
    </Card>
  );
}

/** Kaydırma önizlemedeki etiketin bir kenarını kesiyor mu */
export const kaydirmaTasiyor = (etiket: Etiket | null, ayar: EtiketAyariDTO): boolean => !!etiket && ayarTasiyor(etiketCiz(etiket, baskiOlcusu(ayar)), ayar);
