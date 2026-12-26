import { Hono } from 'hono';
import { z } from 'zod';
import { IS_ETIKET_EN_COK, KOPYA_EN_COK } from '@shared/etiket';
import { KOYULUKLAR } from '@shared/etiket-dil';
import { DENEME_YANITLARI, ESKI_FIYAT_KAYNAKLARI, KAYDIRMA_ADIMI, KAYDIRMA_EN_COK, RAF_LISTELERI } from '@shared/etiket-ekrani';
import { type AppEnv, type AuthUser, requirePermission } from '../lib/auth';
import { body, notFound, patchFields, query } from '../lib/http';
import { profilEkKapisi } from '../lib/profil-kapisi';
import { etiketListesi, etiketOnizleme, etiketOrnegi, rafListesiDTO, rafSayilari } from '../services/etiket';
import { etiketEkrani, etiketIsiBaslat, etiketIsiBul, etiketIsiGoruldu, etiketIsiniBitir, etiketIsiSurdur } from '../services/etiket-is';
import { rafKapat } from '../services/etiket-raf';
import { etiketBelgesi, gorulenIs, satisAlaniSayilari, stokAdediGorur } from '../services/etiket-stok';
import { denemeBas, denemeSonucu, etiketYaziciAyarla, yarimiTemizle } from '../services/etiket-yazici';

/**
 * Etiket bas ekranı (server/services/etiket*.ts). Hepsi önce mağaza kapısı (profil `perakende` ve `etiket` özelliği; kafe
 * kasasında 403 `profil_kapali`, hiçbir şey okunmaz ve yazılmaz). Baskı uçları `etiket.bas`, yazıcının ayarı ve deneme
 * etiketi `ayar.yonet` ister. Arama ve okutma GET /api/urunler/ara ve /barkod, ürünleri yenileme POST /api/sync/menu/refresh
 */
export const etiketRoutes = new Hono<AppEnv>();

etiketRoutes.use('*', async (c, next) => {
  profilEkKapisi('magazaEtiket');
  requirePermission(c.get('user'), /^\/api\/etiket\/yazici(?!\/acildi$)/.test(c.req.path) ? 'ayar.yonet' : 'etiket.bas');
  return next();
});

const kimlik = z.string().min(1).max(80);
const tutar = z.number().int().min(0).max(1_000_000_000);

etiketRoutes.get('/', (c) => c.json(etiketEkrani(c.get('user'))));

etiketRoutes.get('/urunler', (c) => {
  const q = query(c, z.object({ kaynak: z.enum(['kategori', 'indirimli']), kategori: kimlik.optional(), sayfa: z.coerce.number().int().min(1).max(1000).default(1) }));
  return c.json(etiketListesi(q));
});

/** Raftaki etiketler: listelerin sayıları, bir listenin ürünleri ve "Alttaki etiket duruyor" */
etiketRoutes.get('/raf', (c) => c.json(rafSayilari()));

etiketRoutes.get('/raf/urunler', (c) => {
  const q = query(c, z.object({ liste: z.enum(RAF_LISTELERI), sayfa: z.coerce.number().int().min(1).max(1000).default(1) }));
  return c.json(rafListesiDTO(q.liste, q.sayfa, stokAdediGorur(c.get('user'))));
});

etiketRoutes.post('/raf/kapat', async (c) => {
  const g = await body(c, z.object({ productIds: z.array(kimlik).min(1).max(IS_ETIKET_EN_COK * 5) }));
  return c.json(rafKapat(c.get('user'), g.productIds));
});

/**
 * Etiket sayısı stoktan: satış alanındaki adet ve panelin belgesinde gelen adet. Stok ekranının kapısı ve yetkisiyle
 * (`stok.yonet`): etiketi basabilen herkes adedi göremez
 */
const stokKapisi = (user: AuthUser) => {
  profilEkKapisi('magazaStok');
  requirePermission(user, 'stok.yonet');
};
etiketRoutes.post('/sayilar', async (c) => {
  stokKapisi(c.get('user'));
  const g = await body(c, z.object({ productIds: z.array(kimlik).min(1).max(IS_ETIKET_EN_COK) }));
  return c.json({ sayilar: satisAlaniSayilari(g.productIds) });
});
etiketRoutes.get('/belge/:belge', (c) => {
  stokKapisi(c.get('user'));
  const n = Number(c.req.param('belge'));
  if (!Number.isInteger(n) || n < 1 || n > 2_147_483_647) throw notFound('Belge');
  return c.json(etiketBelgesi(n));
});

etiketRoutes.post('/onizleme', async (c) => {
  const g = await body(c, z.object({ productIds: z.array(kimlik).max(IS_ETIKET_EN_COK) }));
  return c.json(etiketOnizleme(g.productIds, stokAdediGorur(c.get('user'))));
});

etiketRoutes.post('/is', async (c) => {
  const g = await body(
    c,
    z.object({
      id: z.string().regex(/^[0-9a-f-]{32,36}$/i),
      ruloSurumu: z.number().int(),
      satirlar: z
        .array(
          z.object({
            productId: kimlik,
            kopya: z.number().int().min(1).max(KOPYA_EN_COK),
            fiyat: tutar,
            eski: z.object({ kaynak: z.enum(ESKI_FIYAT_KAYNAKLARI), tutar }).nullish(),
            stoktan: z.boolean().optional(),
            sayildi: z.boolean().optional(),
          }),
        )
        .min(1)
        // Etiket sınırı işte denetlenir (`etiket_cok`): satır sınırı onun üstündedir
        .max(IS_ETIKET_EN_COK * 5)
        .refine((s) => new Set(s.map((x) => x.productId)).size === s.length, 'Ürün listede iki kez var'),
    }),
  );
  return c.json(gorulenIs(c.get('user'), await etiketIsiBaslat(c.get('user'), g)));
});

/** Yanıtı kaybolan isteğin işi: başladıysa durumu, başlamadıysa 404 */
etiketRoutes.get('/is/:id', (c) => c.json(gorulenIs(c.get('user'), etiketIsiBul(c.req.param('id')))));

etiketRoutes.post('/is/:id/devam', async (c) => {
  const g = await body(c, z.object({ sonEtiketCikti: z.boolean() }));
  return c.json(gorulenIs(c.get('user'), await etiketIsiSurdur(c.req.param('id'), g.sonEtiketCikti)));
});

etiketRoutes.post('/is/:id/iptal', async (c) => c.json(gorulenIs(c.get('user'), await etiketIsiniBitir(c.req.param('id')))));

/** Kapatılan kart ya da listeye geri alınan ürünler (`productIds`): silinen ve çıktığı bilinmeyen etiketleri sonraki işe taşınmaz */
etiketRoutes.post('/is/:id/goruldu', async (c) => {
  const g = await body(c, z.object({ productIds: z.array(kimlik).max(IS_ETIKET_EN_COK * 5).optional() }));
  return c.json(gorulenIs(c.get('user'), etiketIsiGoruldu(c.get('user'), c.req.param('id'), g.productIds)));
});

/** Yazıcıyı kapatıp açtım: yarım etiketten sonra baskı yeniden açılır (kapanınca USB'den düşmeyen yazıcı için) */
etiketRoutes.post('/yazici/acildi', (c) => {
  yarimiTemizle();
  return c.json(etiketEkrani(c.get('user')));
});

/** Etikette açılıp kapanan parçalar (shared/etiket.ts `ETIKET_ALANLARI`). Tanınmayan parça 422: ad, fiyat ve eski fiyat kapatılamaz */
const parca = z.boolean().optional();
const urunParcalari = { nitelik: parca, sku: parca, magaza: parca };
const alanlar = z.strictObject({ urun: z.strictObject(urunParcalari).optional(), indirim: z.strictObject({ ...urunParcalari, barkod: parca, yuzde: parca, tasarruf: parca }).optional() });
const kaydirma = z.number().min(-KAYDIRMA_EN_COK).max(KAYDIRMA_EN_COK).multipleOf(KAYDIRMA_ADIMI);

etiketRoutes.patch('/yazici', async (c) => {
  const g = await body(
    c,
    z.object({
      cihaz: z.string().min(1).max(600).nullable().optional(),
      onay: z.boolean().optional(),
      // Hazır boy ya da mağazanın kendi yazdığı; `etiketYaziciAyarla` denetler, aralığı söyler (`etiket_boyu`)
      rulo: z.string().max(40).optional(),
      sag: kaydirma.optional(),
      asagi: kaydirma.optional(),
      ters: z.boolean().optional(),
      koyuluk: z.enum(KOYULUKLAR).optional(),
      ustSifir: z.boolean().optional(),
      alanlar: alanlar.optional(),
    }),
  );
  etiketYaziciAyarla(c.get('user'), patchFields(g));
  return c.json(etiketEkrani(c.get('user')));
});

/** "Etiketin içeriği" kartının örneği (yalnız ayar yetkisiyle: kart da onlarda) */
etiketRoutes.get('/yazici/ornek', (c) => c.json(etiketOrnegi()));

etiketRoutes.post('/yazici/hizala', async (c) => c.json(await denemeBas({ hizala: true })));
etiketRoutes.post('/yazici/deneme', async (c) => c.json(await denemeBas()));
etiketRoutes.post('/yazici/deneme-sonucu', async (c) => {
  const g = await body(c, z.object({ dil: z.enum(['tspl', 'zpl']), dpi: z.union([z.literal(203), z.literal(300)]).nullish(), sonuc: z.enum(DENEME_YANITLARI) }));
  return c.json(await denemeSonucu(c.get('user'), g));
});
