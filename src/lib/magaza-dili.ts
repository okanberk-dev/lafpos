import { useT } from './dil';
import { useKapi } from './profilKapisi';
import { magazaAnahtari } from './sunucu-metni';

/** `useT`nin mağazayı bilen hâli: masasız şubede metin mağazanın sözüyle (`magaza.<anahtar>`), kafede `useT`nin aynısı */
export function useMagazaT(): ReturnType<typeof useT> {
  const t = useT();
  const magaza = !useKapi('masa');
  return (anahtar, degerler) => t(magazaAnahtari(anahtar, magaza), degerler);
}
