import { useEffect, useMemo, useRef } from 'react';
import { type Etiket, RULO_HAZIR } from '@shared/etiket';
import { ayarTasiyor, etiketCiz, etiketYerlesimi, rasterAyarla } from '@shared/etiket-cizim';
import type { EtiketAyariDTO } from '@shared/etiket-ekrani';
import { Card, Notice } from '@/components/ui/misc';
import { useEtiketT } from './metin';

/**
 * Etiketin önizlemesi: yazıcıya giden görüntünün aynısı (shared/etiket-cizim.ts), kaydırma ve ters baskı da uygulanmış.
 * Kısalan ve sığmayan parçalar altında yazar
 */
export function EtiketOnizlemesi({ etiket, ayar }: { etiket: Etiket | null; ayar: EtiketAyariDTO }) {
  const t = useEtiketT();
  const tuval = useRef<HTMLCanvasElement>(null);
  const cizim = useMemo(() => (etiket ? { yer: etiketYerlesimi(etiket, RULO_HAZIR[ayar.rulo]), raster: rasterAyarla(etiketCiz(etiket, RULO_HAZIR[ayar.rulo]), ayar) } : null), [etiket, ayar]);

  useEffect(() => {
    const el = tuval.current;
    const ctx = el?.getContext('2d');
    if (!cizim || !el || !ctx) return;
    const { width, height, bits } = cizim.raster;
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
  }, [cizim]);

  const notlar = cizim
    ? [
        cizim.yer.kisaldi && t('etiket.onizleme.kisaldi'),
        cizim.yer.kodKisaldi && t('etiket.onizleme.kodKisaldi'),
        cizim.yer.dusen.includes('nitelik') && t('etiket.onizleme.nitelikDustu'),
        cizim.yer.dusen.includes('rozet') && t('etiket.onizleme.rozetDustu'),
      ].filter((x): x is string => !!x)
    : [];
  const { en, boy } = RULO_HAZIR[ayar.rulo];
  return (
    <Card title={t('etiket.onizleme.baslik')} subtitle={t('etiket.yazici.boyDeger', { en, boy })}>
      <div className="space-y-3 p-5">
        {cizim ? (
          <div className="rounded-xl bg-[var(--k-well)] p-4">
            <canvas ref={tuval} role="img" aria-label={t('etiket.onizleme.resim', { ad: etiket!.ad })} data-etiket-onizleme className="mx-auto block h-auto w-full max-w-[26rem] rounded-md bg-white" />
          </div>
        ) : (
          <p className="text-sm text-muted">{t('etiket.onizleme.bos')}</p>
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
      </div>
    </Card>
  );
}

/** Kaydırma önizlemedeki etiketin bir kenarını kesiyor mu */
export const kaydirmaTasiyor = (etiket: Etiket | null, ayar: EtiketAyariDTO): boolean => !!etiket && ayarTasiyor(etiketCiz(etiket, RULO_HAZIR[ayar.rulo]), ayar);
