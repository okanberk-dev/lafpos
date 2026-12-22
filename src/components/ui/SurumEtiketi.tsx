import type { Dil } from '@shared/dil';
import { buildLabel } from '@/lib/text';
import { Terim } from './Terim';

/**
 * Kurulu sürümün etiketi (`buildLabel`: "Sürüm 0.2.0 · 21 Kas 19:42 derlemesi"): "derleme" sözcüğü üzerine gelince ya da
 * dokununca açıklanır (shared/terimler.ts). Metin `buildLabel` ile aynıdır, yalnız sözcük işaretlenir.
 * Başka dilde düz metin (terimin balonu Türkçe sözlükten)
 */
export function SurumEtiketi({ surum, build, dil = 'tr' }: { surum: string | null; build: number | null; dil?: Dil }) {
  if (dil !== 'tr') return <>{buildLabel(surum, build, dil)}</>;
  const parcalar = buildLabel(surum, build).split(/(derlemesi|derleme)(?= |$)/);
  return (
    <>
      {parcalar.map((p, i) =>
        p === 'derlemesi' || p === 'derleme' ? (
          <Terim key={i} ad="derleme">
            {p}
          </Terim>
        ) : (
          p
        ),
      )}
    </>
  );
}
