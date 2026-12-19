import { Hono } from 'hono';
import { z } from 'zod';
import { db } from '../db/client';
import { type AppEnv, can } from '../lib/auth';
import { HttpError, query } from '../lib/http';
import { profilEkKapisi } from '../lib/profil-kapisi';
import { ARAMA_EN_COK, ARAMA_VARSAYILAN, barkodlaUrun, GRUP_EN_COK, grupUyeleri, isaretUyar, urunAra, urunGorunumu } from '../services/urun-katalogu';
import { URUN_KODU_EN_COK } from '@shared/urun-alanlari';

/**
 * Mağaza kasasının ürün uçları (KP-14; server/services/urun-katalogu.ts, ölçüm docs/olcum/KP-14-buyuk-katalog.md). Hepsi
 * önce mağaza kapısı (profil `perakende`, `magazaUrun` eki): kafe kasasında 403 `profil_kapali`, hiçbir şey okunmaz ve
 * açılış verisi bugünkü gibi ürün listesini taşır. Yetki açılış verisininkiyle aynı: oturumu olan herkes (satış ekranını
 * kullanan); maliyet yalnız `rapor.maliyet` ile. Kasa içidir: panele ve siteye istek gitmez
 *
 * - `GET /api/urunler`: koşullu ürün yükü. Liste açılış verisindeki biçimde, ETag ile; değişmeyen listede 304 (gövdesiz).
 *   Maliyetsiz listeyi tarayıcı önbelleğinde tutar ve her seferinde sorar (`private, no-cache`): yeniden açılışta liste
 *   inmez. Maliyetli liste (`rapor.maliyet`) `no-store`: diske yazılmaz, her açılışta iner
 * - `GET /api/urunler/barkod?kod=`: okunan barkod ya da stok kodu → ürün; 404 `barcode_not_found`, 409 `barcode_ambiguous`
 * - `GET /api/urunler/ara?q=&limit=`: sunucuda arama (en çok 50, varsayılan 20); kasa ekranının Türkçe ↔ İngilizce sözlüğü ve
 *   yazım hatası toleransı aynı işlevlerle, kesin sonuçlardan sonra (`urunAra`)
 * - `GET /api/urunler/grup?kod=&limit=`: aynı grup kodunu taşıyan, satışta görünen ürünler (KS16: öbür renk ve ebatlar; en çok 50)
 */
export const urunRoutes = new Hono<AppEnv>();

/** Maliyetsiz listenin önbellek başlığı: tarayıcı saklar, her seferinde ETag ile sorar (server/app.ts bunu ezmez) */
export const URUNLER_ONBELLEK = 'private, no-cache';

urunRoutes.use('*', async (_c, next) => {
  profilEkKapisi('magazaUrun');
  return next();
});

urunRoutes.get('/', (c) => {
  const maliyetli = can(c.get('user'), 'rapor.maliyet');
  const g = urunGorunumu(db, maliyetli);
  c.header('etag', g.etag);
  // Maliyetli liste diske yazılmaz (`no-store`) ve hep iner: oturum kapandıktan sonra tarayıcı önbelleğinden (kiosk
  // profili, `cache: 'only-if-cached'`) maliyet okunmasın (inceleme, 11 Ara 2026). Önceki sürümün önbelleğe yazdığı
  // maliyetli kayıt da böylece düşer (Chrome `no-store` yanıtta kaydı siler); patron ve müdürün listesi her açılışta iner
  if (maliyetli) {
    c.header('cache-control', 'no-store');
  } else {
    c.header('cache-control', URUNLER_ONBELLEK);
    if (isaretUyar(c.req.header('if-none-match'), g.etag)) return c.body(null, 304);
  }
  c.header('content-type', 'application/json; charset=UTF-8');
  return c.body(g.metin);
});

urunRoutes.get('/barkod', (c) => {
  const q = query(c, z.object({ kod: z.string().min(1).max(URUN_KODU_EN_COK * 2) }));
  const r = barkodlaUrun(db, q.kod, can(c.get('user'), 'rapor.maliyet'));
  if (r.durum === 'yok') throw new HttpError(404, 'Bu barkodla ürün yok', 'barcode_not_found', { kod: q.kod.trim() });
  if (r.durum === 'cok') {
    throw new HttpError(409, `Bu barkod birden çok üründe: ${r.eslesen.map((x) => x.name).join(', ')}. Ürünü listeden seçin; yinelenen barkodu Yönetim › Ürünler'de düzeltin`, 'barcode_ambiguous', {
      matches: r.eslesen,
    });
  }
  return c.json({ product: r.urun, via: r.yol });
});

urunRoutes.get('/ara', (c) => {
  const q = query(c, z.object({ q: z.string().max(80).default(''), limit: z.coerce.number().int().min(1).max(ARAMA_EN_COK).default(ARAMA_VARSAYILAN) }));
  return c.json(urunAra(db, q.q, q.limit, can(c.get('user'), 'rapor.maliyet')));
});

urunRoutes.get('/grup', (c) => {
  const q = query(c, z.object({ kod: z.string().min(1).max(URUN_KODU_EN_COK * 2), limit: z.coerce.number().int().min(1).max(GRUP_EN_COK).default(GRUP_EN_COK) }));
  return c.json(grupUyeleri(db, q.kod, q.limit, can(c.get('user'), 'rapor.maliyet')));
});
