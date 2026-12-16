import { PIN_AYARI } from './algilayici';
import { useOkuyucu } from './useOkuyucu';

/** Takılı durduğu sürece PIN ayarıyla dinler (./PinKorumasi.tsx yükler); bir şey çizmez */
export default function PinDinleyici({ onOkutma }: { onOkutma: () => void }) {
  useOkuyucu(true, onOkutma, PIN_AYARI);
  return null;
}
