import { buildLabel } from '@/lib/text';
import { Terim } from './Terim';

/**
 * Kurulu sürümün etiketi (`buildLabel`: "Sürüm 0.2.0 · 21 Kas 19:42 derlemesi"): "derleme" sözcüğü üzerine gelince ya da
 * dokununca açıklanır (shared/terimler.ts). Metin `buildLabel` ile aynıdır, yalnız sözcük işaretlenir.
 */
export function SurumEtiketi({ surum, build }: { surum: string | null; build: number | null }) {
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
