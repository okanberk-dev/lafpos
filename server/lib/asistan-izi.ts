import type { MiddlewareHandler } from 'hono';
import { db } from '../db/client';
import type { AppEnv } from './auth';
import { Effects } from './effects';

/**
 * Kasa asistanının denetim izi (K3; docs/ASISTAN-SES.md "Kasa içi asistan"): asistanın yaptığı iş uçların kendi kaydına ek
 * olarak "Sesli asistan" ya da "Yazılı asistan" adıyla düşer. Kanalı tarayıcı `x-asistan` başlığıyla söyler
 * (src/lib/api.ts); yetki kararı buna dayanmaz, uçlar başlıksız istekte de aynı denetimi yapar. Yalnız başarılı yazma
 */
const ISLER: readonly { yol: RegExp; mesaj: string; adisyon?: boolean }[] = [
  { yol: /^\/api\/orders\/([^/]+)\/payments$/, mesaj: 'Asistanla ödeme alındı', adisyon: true },
  { yol: /^\/api\/okc\/orders\/([^/]+)\/send$/, mesaj: 'Asistanla ödeme yazarkasaya gönderildi', adisyon: true },
  { yol: /^\/api\/orders\/([^/]+)\/items$/, mesaj: 'Asistanla ürün eklendi', adisyon: true },
  { yol: /^\/api\/option-items\/([^/]+)\/sold-out$/, mesaj: 'Asistanla seçeneğin satışı değişti' },
  { yol: /^\/api\/sync\/products\/([^/]+)\/availability$/, mesaj: 'Asistanla ürünün satışı değişti' },
  { yol: /^\/api\/etiket\/is$/, mesaj: 'Asistanla etiket yazıcıya gönderildi' },
];
const EYLEMLER = { sesli: 'asistan.sesli', yazili: 'asistan.yazili' } as const;

export const asistanIziMiddleware: MiddlewareHandler<AppEnv> = async (c, next) => {
  await next();
  const kanal = c.req.method === 'POST' ? c.req.header('x-asistan') : undefined;
  if ((kanal !== 'sesli' && kanal !== 'yazili') || !c.res.ok) return;
  for (const { yol, mesaj, adisyon } of ISLER) {
    const uyan = yol.exec(c.req.path);
    if (!uyan) continue;
    const id = uyan[1] ?? null;
    try {
      const fx = new Effects();
      fx.audit(db, { userId: c.get('user')?.id ?? null, action: EYLEMLER[kanal], message: mesaj, ...(adisyon ? { orderId: id } : { entityId: id }) });
      fx.flush();
    } catch (e) {
      // İş yapıldı ve kendi kaydı yazıldı: iz düşmezse yanıt bozulmaz
      console.error('[asistan izi]', e);
    }
    return;
  }
};
