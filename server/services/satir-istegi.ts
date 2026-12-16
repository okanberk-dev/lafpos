import { and, eq, like, lt } from 'drizzle-orm';
import { z } from 'zod';
import { schema, type Tx } from '../db/client';
import { HttpError } from '../lib/http';

/**
 * Satırın adet ve iptal isteğinin kimliği (KS05; istemcinin, src/lib/requestId.ts `newRequestId`). Mağazanın satış ekranı
 * her okutma ve azaltma için yeni kimlik üretir; yanıtı yolda kaybolan istek aynı kimlikle yinelenir. Sunucu ilk isteği
 * yazarken kimliği aynı işlemde kaydeder (yazımla birlikte ya hep ya hiç: reddedilen ya da onay isteyen deneme kimliği
 * harcamaz); yineleme hiçbir şey yazmaz, uç satışın güncel hâlini döner. Kimliksiz istek (kafe ekranı, eski istemci)
 * bugünkü gibi yazar. Kayıt `sync_state`'te 24 saat durur (kalem gönderiminin `gonderim:`, geri çağırmanın `geri-cagir:`
 * kaydı gibi).
 *
 * Aynı kimlik başka kişiden, başka satış ya da satırdan, başka işlemden ya da başka gövdeyle gelirse 409 `istek_kullanildi`
 * ve hiçbir şey yazılmaz: yeni istek sayılsaydı ilk isteğin kaydı ya ezilir (ilk istemcinin yinelemesi ikinci kez yazardı)
 * ya da yanlış işin sonucu dönerdi.
 */
const ONEK = 'satir-istek:';

/** İsteğin kimliği: geri çağırma ve kalem gönderimiyle aynı desen */
export const istekKimligi = z.string().regex(/^[A-Za-z0-9_-]{8,64}$/);

interface SatirIstegi {
  islem: 'adet' | 'iptal';
  orderId: string;
  itemId: string;
  userId: string;
  /** Gövdenin işi belirleyen alanları (adet; iptalde adet ve neden). Yetkili PIN'i değil: onaylı yineleme aynı istektir */
  govde: string;
}

/** Aynı kimlikli istek yazıldı mı: evetse true (çağıran yazmaz). Değilse kimliği kaydeder, false döner (çağıran yazar) */
export function satirIstegiYinelendi(t: Tx, istek: string, kayit: SatirIstegi): boolean {
  const key = ONEK + istek;
  const onceki = t.select({ value: schema.syncState.value }).from(schema.syncState).where(eq(schema.syncState.key, key)).get()?.value as SatirIstegi | undefined;
  if (onceki) {
    if (onceki.islem === kayit.islem && onceki.orderId === kayit.orderId && onceki.itemId === kayit.itemId && onceki.userId === kayit.userId && onceki.govde === kayit.govde) return true;
    throw new HttpError(409, 'Bu istek kimliği başka bir işte kullanıldı: ekranı yenileyip yeniden deneyin', 'istek_kullanildi');
  }
  const now = Date.now();
  t.insert(schema.syncState).values({ key, value: kayit, updatedAt: now }).run();
  t.delete(schema.syncState)
    .where(and(like(schema.syncState.key, `${ONEK}%`), lt(schema.syncState.updatedAt, now - 24 * 3600_000)))
    .run();
  return false;
}
