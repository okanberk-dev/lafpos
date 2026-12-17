import { Hono } from 'hono';
import { z } from 'zod';
import { IADE_NEDENLERI, IADE_SURESI_EN_AZ, IADE_SURESI_EN_COK } from '@shared/iade';
import { db, tx } from '../db/client';
import { type AppEnv, actorFrom, requirePermission } from '../lib/auth';
import { Effects } from '../lib/effects';
import { body, isoDate, kurus, tamBirim } from '../lib/http';
import { profilEkKapisi } from '../lib/profil-kapisi';
import { bugunkuIadeler, hijyenUrunleri, hijyenYaz, iadeAra, iadeAraBugun, iadeAyari, iadeAyariYaz, iadeBelgesi, iadeSiparisi, iadeYaz } from '../services/iade';

/**
 * Günler arası iade (KP-17a; docs/kenya/iade-tasarim.md, server/services/iade.ts). Hepsi önce mağaza kapısı (profil
 * `perakende` ve `iade` özelliği; kafe kasasında 403 `profil_kapali`, hiçbir şey okunmaz ve yazılmaz). İade uçları
 * `iade.yap` ister (iadenin kendisi ayrıca `iade.onay`, yoksa yetkili PIN'i); iade süresi `ayar.yonet`, hijyen işareti
 * `menu.yonet`. Yeni dönemsel istek yok: iade gün yüküyle gider
 */
export const iadeRoutes = new Hono<AppEnv>();

function write<T>(fn: (t: Parameters<Parameters<typeof tx>[0]>[0], fx: Effects) => T): T {
  const fx = new Effects();
  const result = tx((t) => fn(t, fx));
  fx.flush();
  return result;
}

const approver = { approverPin: z.string().max(6).optional().nullable() };

iadeRoutes.use('*', async (c, next) => {
  profilEkKapisi('magazaIade');
  return next();
});

/** İade süresi (Yönetim › Ayarlar'ın mağaza kartı) */
iadeRoutes.get('/ayar', (c) => {
  requirePermission(c.get('user'), 'ayar.yonet');
  return c.json(iadeAyari(db));
});

iadeRoutes.put('/ayar', async (c) => {
  const input = await body(c, z.object({ sureGun: z.number().int().min(IADE_SURESI_EN_AZ).max(IADE_SURESI_EN_COK) }));
  const actor = actorFrom(c);
  return c.json(write((t, fx) => iadeAyariYaz(t, actor, fx, input)));
});

/** "İade edilmez (hijyen)" işaretli ürünler (ürün düzenleme ekranı) */
iadeRoutes.get('/hijyen', (c) => {
  requirePermission(c.get('user'), 'menu.yonet');
  return c.json({ productIds: hijyenUrunleri(db) });
});

iadeRoutes.put('/hijyen/:productId', async (c) => {
  const input = await body(c, z.object({ noReturn: z.boolean() }));
  const actor = actorFrom(c);
  const id = c.req.param('productId');
  return c.json(write((t, fx) => hijyenYaz(t, actor, fx, id, input.noReturn)));
});

/**
 * Fişi bul: fiş no ya da işlem kodu (`q`), iş günü ve tutar aralığı; `sureDisi` yetkili onayıyla bütün geçmiş. Aranan
 * bugünün fişiyle de eşleşirse `todayRows` (KS14; burada iade edilmez, ekran Siparişler › kapanana götürür); eşleşme
 * yoksa alan yazılmaz, yanıt eskisi gibi
 */
iadeRoutes.post('/ara', async (c) => {
  requirePermission(c.get('user'), 'iade.yap');
  const input = await body(
    c,
    z.object({
      q: z.string().max(40).nullish(),
      from: isoDate.nullish(),
      to: isoDate.nullish(),
      min: kurus.nullish(),
      max: kurus.nullish(),
      sureDisi: z.boolean().optional(),
      ...approver,
    }),
  );
  const actor = actorFrom(c, input.approverPin);
  const rows = iadeAra(db, actor, input);
  const todayRows = iadeAraBugun(db, c.get('user'), input);
  return c.json(todayRows.length ? { rows, todayRows } : { rows });
});

/** Bugünün iade belgeleri */
iadeRoutes.get('/bugun', (c) => {
  requirePermission(c.get('user'), 'iade.yap');
  return c.json({ rows: bugunkuIadeler(db) });
});

/** Fişin iade dökümü: kalem başına iade edilebilir adet, yolların sınırı */
iadeRoutes.get('/siparis/:id', (c) => {
  requirePermission(c.get('user'), 'iade.yap');
  return c.json(iadeSiparisi(db, c.req.param('id')));
});

/** İade belgesini yazar (tek işlem). `expectTotal`: ekranın gördüğü tutar; `requestId`: yinelenen istek ikinci belge yazmaz */
iadeRoutes.post('/', async (c) => {
  requirePermission(c.get('user'), 'iade.yap');
  const input = await body(
    c,
    z.object({
      orderId: z.string().min(1).max(40),
      lines: z.array(z.object({ itemId: z.string().min(1).max(40), qty: z.number().int().min(1).max(100_000), restock: z.boolean().nullish() })).min(1).max(200),
      reason: z.enum(IADE_NEDENLERI),
      note: z.string().max(200).nullish(),
      buyerName: z.string().max(80).nullish(),
      buyerPhone: z.string().max(30).nullish(),
      payments: z.array(z.object({ methodId: z.string().min(1).max(40), amount: kurus, reference: z.string().max(200).nullish() })).min(1).max(10),
      expectTotal: kurus.nullish(),
      sureDisi: z.boolean().optional(),
      requestId: z.string().min(1).max(64).nullish(),
      ...approver,
    }),
  );
  tamBirim('hata.tutarAlani.iade', input.expectTotal, ...input.payments.map((p) => p.amount));
  const actor = actorFrom(c, input.approverPin);
  return c.json(write((t, fx) => iadeYaz(t, actor, fx, input)));
});

/** İade belgesi (fiş yeniden basımı) */
iadeRoutes.get('/:id', (c) => {
  requirePermission(c.get('user'), 'iade.yap');
  return c.json(iadeBelgesi(db, c.req.param('id')));
});
