import { type Context, Hono } from 'hono';
import { z } from 'zod';
import { STOK_OLAY_ADET_EN_COK, STOK_OLAY_KOD_EN_COK } from '@shared/stok-belgesi';
import { db } from '../db/client';
import { type AppEnv, requirePermission } from '../lib/auth';
import { body, notFound, query } from '../lib/http';
import { profilEkKapisi } from '../lib/profil-kapisi';
import { stokHareketleri, stokListesi } from '../services/stok';
import { malKabulDurumu, malKabulGeriAl, malKabulOkut, stokBelgeDurumu, stokBelgeEkranAcildi, stokBelgeleriElleAl } from '../sync/stok-belgesi';

/**
 * Mağaza kasasının stok defteri, salt okunur (KP-16a; Yönetim › Stok, server/services/stok.ts). İkisi de önce mağaza
 * kapısı (profil `perakende` ve `stok` özelliği; kafe kasasında 403 `profil_kapali`, hiçbir şey okunmaz), sonra `stok.yonet`
 * (patron ve müdür). Bakiye ve geçmiş kasa içidir; "Panelden gelen belgeler" (KP-16b) panelin stok belgelerinin durumu:
 * ekran açılınca liste en sık 60 sn'de bir arka planda çekilir, "Panelden belgeleri al" en sık 30 sn'de bir. Panelde açık
 * mal kabule kasadan okutma (KP-55a): okutmalar olay olarak giden kutusundan panelin aynı belgesine gider
 */
export const stokRoutes = new Hono<AppEnv>();

stokRoutes.use('*', async (c, next) => {
  profilEkKapisi('magazaStok');
  requirePermission(c.get('user'), 'stok.yonet');
  return next();
});

/** Bakiye listesi: `q` ad, kısa ad, barkod ya da stok kodunda geçen; okuyucunun yazdığı tam barkod `tam`'da tek ürün */
stokRoutes.get('/', (c) => {
  const q = query(c, z.object({ q: z.string().max(80).optional(), sayfa: z.coerce.number().int().min(0).max(10_000).default(0) }));
  return c.json(stokListesi(db, { ara: q.q, sayfa: q.sayfa }));
});

/** Panelden gelen belgeler: son çekim, hata, uygulanan ve bekleyen belgeler. `ekran=1`: ekran açıldı (liste en sık 60 sn) */
stokRoutes.get('/belgeler', (c) => {
  const q = query(c, z.object({ ekran: z.enum(['1']).optional() }));
  if (q.ekran) stokBelgeEkranAcildi();
  return c.json(stokBelgeDurumu());
});

/** "Panelden belgeleri al": listeyi hemen çeker ve işler (en sık 30 sn; 429) */
stokRoutes.post('/belgeler/al', async (c) => c.json(await stokBelgeleriElleAl()));

/** Mal kabul belgesinin kimliği (panelin `id`'si) */
function belgeNo(c: Context<AppEnv>): number {
  const n = Number(c.req.param('belge'));
  if (!Number.isInteger(n) || n < 1 || n > 2_147_483_647) throw notFound('Belge');
  return n;
}

/** Açık mal kabule bu kasadan okutulanlar */
stokRoutes.get('/mal-kabul/:belge', (c) => c.json(malKabulDurumu(belgeNo(c))));

/** Okutma: okunan kod (barkod ya da stok kodu) ve adet; belge açık değilse 409 `mal_kabul_kapali` */
stokRoutes.post('/mal-kabul/:belge/okut', async (c) => {
  const belge = belgeNo(c);
  const b = await body(c, z.object({ kod: z.string().trim().min(1).max(STOK_OLAY_KOD_EN_COK), adet: z.number().int().min(1).max(STOK_OLAY_ADET_EN_COK).default(1) }));
  return c.json(malKabulOkut(c.get('user'), belge, b));
});

/** Bu kasanın okuttuğu olayın geri alınması (eksi adetli yeni olay) */
stokRoutes.post('/mal-kabul/:belge/geri-al', async (c) => {
  const belge = belgeNo(c);
  const b = await body(c, z.object({ olay: z.string().uuid() }));
  return c.json(malKabulGeriAl(c.get('user'), belge, b.olay.toLowerCase()));
});

/** Ürünün hareket geçmişi, en yeni üstte; `once` önceki sayfanın `devami`'si */
stokRoutes.get('/:id/moves', (c) => {
  const q = query(c, z.object({ once: z.coerce.number().int().min(1).optional() }));
  const r = stokHareketleri(db, c.req.param('id'), { once: q.once });
  if (!r.urun) throw notFound('Ürün');
  return c.json(r);
});
