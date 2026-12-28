import type { UyariKod } from '@shared/uyari-kodlari';
import { isNetworkError } from './internet';

/**
 * Tanınmayan sunucu hatasının nedeni (28 Aralık 2026; server/app.ts `onError`, server/okc/service.ts): hatanın koduna, adına
 * ve türüne bakar, iletisine bakmaz ve onu taşımaz (iletide müşteri adı, sorgu parametresi olabilir). İlk tutan kazanır;
 * hiçbiri tutmazsa K-900. sql.js hata kodu vermez: tarayıcı demosunda hep K-900.
 */
export interface SunucuUyarisi {
  kod: UyariKod;
  /** Hata veren işlem kesin geri alındı: metin "Kaydedilmedi" diyebilir. Kesin değilse alan yok */
  yazilmadi?: true;
}

/** Hatanın ve sardığı nedenlerin (`cause`; Drizzle asıl hatayı sarar) kodları */
function kodlar(err: unknown): string[] {
  const out: string[] = [];
  let e: unknown = err;
  for (let i = 0; i < 6 && e && typeof e === 'object'; i++) {
    const { code, cause } = e as { code?: unknown; cause?: unknown };
    if (typeof code === 'string') out.push(code);
    if (cause === e) break;
    e = cause;
  }
  return out;
}

export function sunucuSinifi(err: unknown): SunucuUyarisi {
  const k = kodlar(err);
  const var_ = (...onekler: string[]) => k.some((c) => onekler.some((o) => c === o || c.startsWith(`${o}_`)));
  // SQLITE_FULL: SQLite işlemi geri alır, hiçbir satır yazılmaz. ENOSPC dosya yazımından gelir (yedek, fotoğraf): o ana
  // dek veritabanına yazılan kalır, "kaydedilmedi" denmez
  if (var_('SQLITE_FULL')) return { kod: 'K-101', yazilmadi: true };
  if (var_('ENOSPC')) return { kod: 'K-101' };
  if (var_('SQLITE_BUSY', 'SQLITE_READONLY')) return { kod: 'K-102' };
  if (var_('SQLITE_CORRUPT', 'SQLITE_NOTADB', 'SQLITE_IOERR')) return { kod: 'K-103' };
  if (isNetworkError(err)) return { kod: 'K-501' };
  return { kod: 'K-900' };
}
