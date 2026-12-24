import { type DilAnahtari, tr } from '@shared/dil';
import { useT } from './dil';
import { useEk, useKapi } from './profilKapisi';
import { magazaAnahtari } from './sunucu-metni';

/** `useT`nin mağazayı bilen hâli: masasız şubede metin mağazanın sözüyle (`magaza.<anahtar>`), kafede `useT`nin aynısı */
export function useMagazaT(): ReturnType<typeof useT> {
  const t = useT();
  const magaza = !useKapi('masa');
  return (anahtar, degerler) => t(magazaAnahtari(anahtar, magaza), degerler);
}

/**
 * Mağazada Türkçesi de değişen metin ("adisyon" yerine "satış"): anahtarın mağazadaki hâli `<anahtar>Magaza` adıyla
 * sözlüktedir (docs/10-DIL.md §5); yoksa anahtarın kendisi geçerlidir
 */
export const satisAnahtari = (anahtar: DilAnahtari, magaza: boolean): DilAnahtari => (magaza && Object.hasOwn(tr, `${anahtar}Magaza`) ? (`${anahtar}Magaza` as DilAnahtari) : anahtar);

/** `useT`nin satış sözünü bilen hâli: perakende satışta `<anahtar>Magaza`, kafede `useT`nin aynısı */
export function useSatisT(): ReturnType<typeof useT> {
  const t = useT();
  const magaza = useEk('magazaSatis');
  return (anahtar, degerler) => t(satisAnahtari(anahtar, magaza), degerler);
}
