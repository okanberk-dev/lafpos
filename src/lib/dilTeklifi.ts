import { cevir, type Dil } from '@shared/dil';
import { errorMessage } from './api';
import { onSessionEnd } from './sessionEnd';
import { useToasts } from './toastStore';

/** Teklif bu kadar kalır: kişi giriş yapıp ekranına bakarken okuyabilsin */
const TEKLIF_MS = 15_000;

let acikTeklif: number | null = null;

/**
 * Giriş ekranında dili değiştirip giren, kendi dili olmayan kişiye bir kez: "Hesabınızda da Türkçe kullanılsın mı?".
 * Seçtiği dilde yazılır (ekran cihazın dilinde açıldı). Dokunmazsa bir şey değişmez. Oturum kapanınca kalkar: sonraki
 * kişi ne görür ne de onun yerine basar
 */
export function dilTeklifEt(dil: Dil, kaydet: () => Promise<void>): void {
  const { push } = useToasts.getState();
  acikTeklif = push({
    tone: 'info',
    text: cevir(dil, 'dil.teklif'),
    duration: TEKLIF_MS,
    action: { label: cevir(dil, 'dil.teklifEvet'), run: () => void kaydet().catch((e) => push({ tone: 'err', text: errorMessage(e, dil) })) },
  });
}

onSessionEnd(() => {
  if (acikTeklif !== null) useToasts.getState().leave(acikTeklif);
  acikTeklif = null;
});
