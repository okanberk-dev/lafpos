import { Hono } from 'hono';
import { z } from 'zod';
import { IADE_NEDENLERI } from '@shared/iade';
import { db, tx } from '../db/client';
import { type AppEnv, actorFrom, requirePermission } from '../lib/auth';
import { Effects } from '../lib/effects';
import { body, kurus, tamBirim } from '../lib/http';
import { odemeTuruKapisi, profilEkKapisi } from '../lib/profil-kapisi';
import { degisimFisDokumu, degisimOnizle, degisimYaz, satisinDegisimi } from '../services/degisim';
import { islemKoduGirdisi, islemKoduGovdesi } from '../services/islem-kodu';
import { afterLoss, lossOf } from '../sync/bildirim';

/**
 * Tek akışta değişim (docs/kenya/iade-tasarim.md §9, server/services/degisim.ts). Hepsi önce mağaza kapısı (kafe kasasında
 * 403 `profil_kapali`, hiçbir şey okunmaz ve yazılmaz) ve `iade.yap`; yazma ayrıca `odeme.al` ile iadenin yetkili onayını
 * ister. Yeni dönemsel istek yok: ekran yalnız değişim yapılırken sorar
 */
export const degisimRoutes = new Hono<AppEnv>();

const kimlik = z.string().min(1).max(40);
const satirlar = z.array(z.object({ itemId: kimlik, qty: z.number().int().min(1).max(100_000), restock: z.boolean().nullish() })).min(1).max(200);

degisimRoutes.use('*', async (c, next) => {
  profilEkKapisi('magazaIade');
  requirePermission(c.get('user'), 'iade.yap');
  return next();
});

/** Asıl fişin dökümü: önceki günün ya da bugünün kapanmış fişi */
degisimRoutes.get('/receipt/:orderId', (c) => c.json(degisimFisDokumu(db, c.req.param('orderId'))));

/** Seçilen satırların iade tutarı ve yolları; hiçbir şey yazmaz */
degisimRoutes.post('/preview', async (c) => {
  const input = await body(c, z.object({ orderId: kimlik, returnLines: satirlar, reason: z.enum(IADE_NEDENLERI) }));
  return c.json(degisimOnizle(db, input));
});

/** Yeni satışın değişim fişi (yeniden basım) */
degisimRoutes.get('/sale/:saleId', (c) => c.json(satisinDegisimi(db, c.req.param('saleId'))));

/** Değişimi yazar (tek işlem). Aynı `requestId` ilk sonucu döner */
degisimRoutes.post('/', async (c) => {
  const input = await body(
    c,
    z.object({
      requestId: z.string().min(1).max(64),
      orderId: kimlik,
      returnLines: satirlar,
      reason: z.enum(IADE_NEDENLERI),
      note: z.string().max(200).nullish(),
      saleId: kimlik,
      expectReturn: kurus,
      expectNew: kurus,
      payments: z
        .array(z.object({ methodId: kimlik, amount: kurus, given: kurus.nullish(), customerId: kimlik.nullish(), note: z.string().max(200).nullish(), ...islemKoduGovdesi }))
        .max(10)
        .default([]),
      refunds: z.array(z.object({ methodId: kimlik, amount: kurus, reference: z.string().max(200).nullish() })).max(10).default([]),
      sureDisi: z.boolean().optional(),
      approverPin: z.string().max(6).optional().nullable(),
    }),
  );
  tamBirim('hata.tutarAlani.odeme', ...input.payments.flatMap((p) => [p.amount, p.given]));
  tamBirim('hata.tutarAlani.iade', ...input.refunds.map((r) => r.amount));
  for (const p of input.payments) odemeTuruKapisi(p.methodId);
  const actor = actorFrom(c, input.approverPin);
  // Bugünün fişinden iade büyük iptal bildirimini kalem iadesindeki gibi verir
  const once = lossOf('iptal', input.orderId).value;
  const fx = new Effects();
  const sonuc = tx((t) => degisimYaz(t, actor, fx, { ...input, payments: input.payments.map((p) => ({ ...p, ...islemKoduGirdisi(p) })) }));
  fx.flush();
  afterLoss('iptal', input.orderId, once, actor.user.id);
  return c.json(sonuc);
});
