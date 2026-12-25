import { type Tx, tx } from '../db/client';
import { HttpError } from '../lib/http';
import { ayarOnbelleginiBirak } from '../lib/settings';

/** Geri alınan işlemin sonucu: yalnız bu dosya fırlatır ve yakalar */
class GeriAl extends Error {}

/**
 * Önizleme: `fn`'i işlemde çalıştırır ve her durumda geri alır; işlemin ayarlardan önbelleğe düşen değerleri de bırakılır.
 * Beklenmeyen hata `hata` ile çevrilir, iş kuralı hatası olduğu gibi çıkar
 */
export function geriAlinan<T>(hata: (e: unknown) => HttpError, fn: (t: Tx) => T): T {
  let sonuc: { deger: T } | null = null;
  try {
    tx((t) => {
      sonuc = { deger: fn(t) };
      throw new GeriAl();
    });
  } catch (e) {
    if (!(e instanceof GeriAl)) throw e instanceof HttpError ? e : hata(e);
  } finally {
    ayarOnbelleginiBirak();
  }
  return sonuc!.deger;
}
