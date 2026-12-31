import { etkinDil } from '@shared/dil';
import { kodluMetin } from '@shared/uyari-kodlari';
import { ApiError } from './api';
import { useToasts } from './toastStore';

/**
 * Ağdaki fiş yazıcısının uyarısı. Kâğıdın dosyasından (`print.tsx`) ayrı: uyarı ekrandaki kişinin dilinde, kâğıt şubenin
 * dilinde yazılır ve kâğıdın kaynağı kişinin dilini içe aktarmaz (tests/kisi-dili-kagit-sabit.test.ts)
 */

/** Ağdaki fiş yazıcısı yanıt vermedi (adresi var, kapalı ya da adresi değişmiş). USB yazıcıda (409, adresi yok) değil */
export const yaziciyaUlasilamadi = (e: unknown): boolean => e instanceof ApiError && e.code === 'printer_unreachable';

/** Yazıcı bağlandı ama veriyi alırken sustu ya da koptu: kâğıt yarım çıkmış olabilir */
export const yarimKalmisOlabilir = (e: unknown): boolean => yaziciyaUlasilamadi(e) && (e as ApiError).data.yarim === true;

/** Kendiliğinden basılan kâğıtların yazıcı uyarısı en sık bu arayla: yazıcı kapalıyken her ödemede yinelenmesin */
const YAZICI_UYARI_MS = 10 * 60_000;

/**
 * Ağ yazıcısı yanıt vermeyince kâğıt tarayıcıdan denenir, ama o da çoğu kasada aynı yazıcıya gider: kâğıt çıkmayabilir.
 * Eskiden sessizdi, kasiyer basıldı sanıyordu. Elle istenen kâğıtta her seferinde, kendiliğinden basılanda aralıklı söylenir
 */
export function yaziciUyarisi(goster: (metin: string) => void) {
  let son: number | null = null;
  return {
    ulasilamadi(elle: boolean, now = Date.now()) {
      if (!elle && son != null && now - son < YAZICI_UYARI_MS) return;
      if (!elle) son = now;
      goster(kodluMetin(etkinDil(), 'K-401', { anahtar: 'uyariKod.K401.tarayici' }));
    },
    basildi() {
      son = null;
    },
  };
}
export const yazici = yaziciUyarisi((text) => void useToasts.getState().push({ tone: 'warn', text }));
