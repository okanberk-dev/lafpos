import { Hono } from 'hono';
import { z } from 'zod';
import { db } from '../db/client';
import { type AppEnv, requirePermission } from '../lib/auth';
import { notFound, query } from '../lib/http';
import { profilEkKapisi } from '../lib/profil-kapisi';
import { stokHareketleri, stokListesi } from '../services/stok';

/**
 * Mağaza kasasının stok defteri, salt okunur (KP-16a; Yönetim › Stok, server/services/stok.ts). İkisi de önce mağaza
 * kapısı (profil `perakende` ve `stok` özelliği; kafe kasasında 403 `profil_kapali`, hiçbir şey okunmaz), sonra `stok.yonet`
 * (patron ve müdür). Kasa içidir: panele istek gitmez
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

/** Ürünün hareket geçmişi, en yeni üstte; `once` önceki sayfanın `devami`'si */
stokRoutes.get('/:id/moves', (c) => {
  const q = query(c, z.object({ once: z.coerce.number().int().min(1).optional() }));
  const r = stokHareketleri(db, c.req.param('id'), { once: q.once });
  if (!r.urun) throw notFound('Ürün');
  return c.json(r);
});
