import { cevir, type Dil } from '@shared/dil';
import { ApiError, errorMessage } from './api';

/**
 * AsilPOS Uzaktan'ın giriş sayfası ve Hesabım'ın iki adımı: ikisinin ortak deneme sınırı (15 dakika) süresini yanıtta
 * taşımaz, bu yüzden iletisi burada kurulur (Türkçesi sunucununkiyle aynı). Öteki hatalar `errorMessage`
 */
export const uyeHatasi = (e: unknown, dil: Dil): string => (e instanceof ApiError && e.code === 'rate_limited' ? cevir(dil, 'ikiAdim.cokDeneme') : errorMessage(e, dil));
