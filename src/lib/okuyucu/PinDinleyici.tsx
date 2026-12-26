import { type Okutma, PIN_AYARI } from './algilayici';
import { useOkuyucu } from './useOkuyucu';

/**
 * Takılı durduğu sürece PIN ayarıyla ve öncelikle dinler (./PinKorumasi.tsx yükler; satış ekranının dinleyicisi bu sürede tuşa
 * dokunmaz, ./useOkuyucu.ts); bir şey çizmez
 */
export default function PinDinleyici({ onOkutma }: { onOkutma: (o: Okutma) => void }) {
  useOkuyucu(true, onOkutma, PIN_AYARI, true);
  return null;
}
