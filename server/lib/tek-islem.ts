import { tx, type Tx } from '../db/client';
import { Effects } from './effects';
import { yazilmadiSay } from './uyari-sinifi';

/**
 * Ucun BÜTÜN yazması tek veritabanı işlemi, sonra canlı olaylar. İşlem hata verirse hiçbir şey yazılmamıştır; yanıt bunu
 * söyleyebilir (`yazilmadi`: "Kaydedilmedi", K-101). Önünde ya da ardında başka yazma, cihaza ya da siteye istek olan uç
 * bunu kullanmaz (`tx` ve kendi `Effects`'i): orada ne kadarının yapıldığı bilinmez, "kaydedilmedi" denmez
 */
export function tekIslem<T>(fn: (t: Tx, fx: Effects) => T): T {
  const fx = new Effects();
  let sonuc: T;
  try {
    sonuc = tx((t) => fn(t, fx));
  } catch (e) {
    yazilmadiSay(e);
    throw e;
  }
  fx.flush();
  return sonuc;
}
