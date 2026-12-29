import { type Context, Hono } from 'hono';
import { z } from 'zod';
import { cevir, type DilAnahtari } from '@shared/dil';
import { fisDili } from '@shared/profil';
import { csvBicimi, csvDili, type CsvValue, TR_CSV, toCsv } from '@shared/report-csv';
import { STOK_OLAY_ADET_EN_COK, STOK_OLAY_KOD_EN_COK } from '@shared/stok-belgesi';
import { STOK_CSV_SATIR, STOK_DURUMLARI, STOK_ESIK_EN_AZ, STOK_ESIK_EN_COK, STOK_ESIK_VARSAYILAN } from '@shared/stok-listesi';
import { istanbulParts } from '@shared/time';
import { subeParasi } from '@shared/uzaktan-sube';
import { db } from '../db/client';
import { dogrulanmisYedek } from '../jobs';
import { type AppEnv, requirePermission } from '../lib/auth';
import { body, HttpError, ileti, notFound, query } from '../lib/http';
import { kasaProfili } from '../lib/profil';
import { profilEkKapisi } from '../lib/profil-kapisi';
import { panelEsigiVar, stokDepolari, stokDokumu, stokHareketleri, stokListesi } from '../services/stok';
import { eksikBelgeleriGeriGetir, eksikBelgeListesi, geriGetirmeDenetimi, geriGetirmeOnizlemesi } from '../services/stok-geri-getir';
import { belgeOkutmaDurumu, belgeyeOkut, okutmayiGeriAl, stokBelgeDurumu, stokBelgeEkranAcildi, stokBelgeKuyrugunuGonder, stokBelgeleriElleAl, stokUrunleriniYenile } from '../sync/stok-belgesi';
import { patronPiniDogrula } from './admin';

/**
 * Mağaza kasasının stok defteri, salt okunur (KP-16a; Yönetim › Stok, server/services/stok.ts). Hepsi önce mağaza
 * kapısı (profil `perakende` ve `stok` özelliği; kafe kasasında 403 `profil_kapali`, hiçbir şey okunmaz), sonra `stok.yonet`
 * (patron ve müdür). Liste ve CSV'si biten, eksi ve az kalan süzgeçleriyle (shared/stok-listesi.ts). Bakiye ve geçmiş kasa
 * içidir; "Panelden gelen belgeler" (KP-16b) panelin stok belgelerinin durumu: ekran açılınca liste en sık 60 sn'de bir arka
 * planda çekilir, "Panelden belgeleri al" en sık 30 sn'de bir. Panelde açık sayım, mal kabul ve stok çıkışına kasadan
 * okutma (KP-55): okutmalar olay olarak giden kutusundan panelin aynı belgesine gider; kasada ayrı sayım yetkisi yok, hepsi
 * `stok.yonet`. İç depolar (stok sözleşmesi seviye 3, docs/03-ENTEGRASYON.md §4l): liste ve CSV'de isteğe bağlı yer (`depo`), kasanın bildiği depolar (`/depolar`), geçmişte hareketin yeri ve ürünün
 * yerlere dağılımı; depolar panelde açılır, kasada düzenlenmez. "Eksik stok belgelerini geri getir" yalnız patronun, kendi
 * PIN'iyle: panelde olup kasada olmayan belgeler (server/services/stok-geri-getir.ts)
 */
export const stokRoutes = new Hono<AppEnv>();

stokRoutes.use('*', async (c, next) => {
  profilEkKapisi('magazaStok');
  requirePermission(c.get('user'), 'stok.yonet');
  return next();
});

/**
 * Listenin ve CSV'nin süzgeci: `q` ad, kısa ad, barkod ya da stok kodunda geçen; `durum` biten, eksi ya da az kalan
 * (shared/stok-listesi.ts); `esik` az kalanın sınırı (tam sayı, 1 … 999; verilmezse 3, öbür durumlarda bakılmaz; panelden
 * eşiği gelen ürün kendi eşiğiyle); `depo`
 * yer: `magaza` (satış alanı: toplam eksi depolar) ya da iç deponun kimliği (1 … 2 147 483 647; yalnız o depoda kaydı olan
 * ürünler, deponun adediyle; bilinmeyen depo boş liste). `depo` yoksa bütün yerlerin toplamı: yanıt ve sorgu bugünkü
 */
const SUZGEC = {
  q: z.string().max(80).optional(),
  durum: z.enum(STOK_DURUMLARI).optional(),
  esik: z.coerce.number().int().min(STOK_ESIK_EN_AZ).max(STOK_ESIK_EN_COK).optional(),
  depo: z.union([z.literal('magaza'), z.coerce.number().int().min(1).max(2_147_483_647)]).optional(),
};

/**
 * Bakiye listesi: süzgeç (`q`, `durum`, `esik`, `depo`) ve 50'lik sayfa; okuyucunun yazdığı tam barkod `tam`'da tek ürün
 * (durumdan bağımsız, seçilen yerin adediyle). Süzgeçsiz yanıt önceki sürümle bayt bayt aynı
 */
stokRoutes.get('/', (c) => {
  const q = query(c, z.object({ ...SUZGEC, sayfa: z.coerce.number().int().min(0).max(10_000).default(0) }));
  return c.json(stokListesi(db, { ara: q.q, sayfa: q.sayfa, durum: q.durum, esik: q.esik, depo: q.depo }));
});

/**
 * Kasanın bildiği iç depolar (Yönetim › Stok'un "Yer" seçimi): panelin belge listesinden gelir, arşivdekiler dahil, ada göre;
 * bakiyesi sıfırdan farklı ürün sayısıyla. Depo yoksa boş liste (ekranda seçim çizilmez)
 */
stokRoutes.get('/depolar', (c) => c.json({ depolar: stokDepolari(db) }));

/**
 * Stok listesinin CSV'si (Yönetim › Stok › CSV indir): ekrandaki süzgeçle (`q`, `durum`, `esik`, `depo`) bütün ürünler, adla
 * sıralı; yer seçiliyse "Kalan" o yerin adedi (sütunlar ve dosya adı aynı).
 * Sütunlar ürün, barkod, stok kodu, kalan, son hareket; maliyet, fiyat ve değer yok. Başlık ve dosya adı indirenin ekranının dilinde (`dil`, yoksa şubenin); biçim şubenin:
 * ana para birimli şubede Excel'in Türkçe ayarı, başka para birimli şubede virgül ayraç ve "2026-12-11 19:20"
 * (shared/report-csv.ts; formül koruması ikisinde de). Hiç hareketi olmayan ürünün kalanı 0, son hareketi boş. Satır en
 * çok STOK_CSV_SATIR: aşılınca dosya kesilmez, 422 ile söylenir. Kapı listeyle aynı (mağaza kapısı ve `stok.yonet`)
 */
stokRoutes.get('/export.csv', (c) => {
  const q = query(c, z.object(SUZGEC));
  const satirlar = stokDokumu(db, { ara: q.q, durum: q.durum, esik: q.esik }, STOK_CSV_SATIR + 1, q.depo);
  if (satirlar.length > STOK_CSV_SATIR) throw new HttpError(422, ileti('hata.stock_too_many_rows'), 'stock_too_many_rows');
  const profil = kasaProfili();
  const para = subeParasi(profil);
  const bicim = para ? csvBicimi(para.kesir) : TR_CSV;
  const dil = csvDili(c.req.query('dil'), fisDili(profil));
  const b = (k: DilAnahtari) => cevir(dil, k);
  const tablo: CsvValue[][] = [
    [b('stok.csv.urun'), b('stok.csv.barkod'), b('stok.csv.stokKodu'), b('stok.csv.kalan'), b('stok.csv.sonHareket')],
    ...satirlar.map((s) => [s.name, s.barcode ?? '', s.sku ?? '', s.qty, s.tracked && s.updatedAt != null ? bicim.tarih(s.updatedAt) : '']),
  ];
  // Dosya adı indirenin dilinde ve ASCII: "asilpos-stok-az-kalan-3-2026-12-21.csv", "asilpos-stock-low-stock-3-2026-12-21.csv"
  // Panelden eşik geldiyse liste tek bir sayının listesi değildir: adda sayı yok
  const durum = q.durum ? `-${b(`stok.csv.dosyaDurum.${q.durum}`)}${q.durum === 'az' && !panelEsigiVar(db) ? `-${q.esik ?? STOK_ESIK_VARSAYILAN}` : ''}` : '';
  c.header('content-type', 'text/csv; charset=utf-8');
  c.header('content-disposition', `attachment; filename="asilpos-${b('stok.csv.dosya')}${durum}-${istanbulParts(Date.now()).date}.csv"`);
  return c.body(toCsv(tablo, bicim));
});

/** Panelden gelen belgeler: son çekim, hata, uygulanan ve bekleyen belgeler. `ekran=1`: ekran açıldı (liste en sık 60 sn) */
stokRoutes.get('/belgeler', (c) => {
  const q = query(c, z.object({ ekran: z.enum(['1']).optional() }));
  if (q.ekran) stokBelgeEkranAcildi();
  return c.json(stokBelgeDurumu());
});

/** "Panelden belgeleri al": listeyi hemen çeker ve işler (en sık 30 sn; 429); ürünü kasada olmayan belge kaldıysa ürünleri de yeniler */
stokRoutes.post('/belgeler/al', async (c) => c.json(await stokBelgeleriElleAl(c.get('user'))));

/**
 * "Ürünleri yenile": ürünü kasada olmayan belge için "Menüyü yenile"nin işi ve belgelerin yeniden denenmesi. Ayrı yetki
 * istemez: "Menüyü yenile" oturumdaki her kullanıcıya açıktır, buradaki `stok.yonet` ondan dardır
 */
stokRoutes.post('/belgeler/urunler', async (c) => c.json(await stokUrunleriniYenile(c.get('user'))));

/** Panelde olup kasada olmayan belgeler. Kasa ya da panel henüz bilmiyorsa `acik` false, panele istek gitmez */
stokRoutes.get('/geri-getir', async (c) => c.json(await eksikBelgeListesi(c.get('user'))));

const geriGetirBelgeleri = z.array(z.number().int().positive().max(Number.MAX_SAFE_INTEGER)).max(20_000);

/** Seçilen belgeler geri gelirse ürünlerin adedi; aynı işlev geri alınan işlemde çalışır, hiçbir şey yazılmaz */
stokRoutes.post('/geri-getir/onizle', async (c) => {
  const g = await body(c, z.object({ belgeler: geriGetirBelgeleri }));
  return c.json(await geriGetirmeOnizlemesi(c.get('user'), g.belgeler));
});

/** Önizlemenin parmak iziyle geri getirme: PIN, yeniden okunan arşiv ve bütün retler, doğrulanmış yedek, tek işlem */
stokRoutes.post('/geri-getir', async (c) => {
  const user = c.get('user');
  const g = await body(c, z.object({ pin: z.string().max(12), belgeler: geriGetirBelgeleri, parmak: z.string().max(64), gordum: z.boolean().optional() }));
  if (user.role === 'patron') patronPiniDogrula(c, user, g.pin);
  const arsiv = await geriGetirmeDenetimi(user, g);
  let backup: string;
  try {
    backup = await dogrulanmisYedek('stok-geri-oncesi');
  } catch (e) {
    console.error('[stok belgesi] yedek alınamadı', e);
    throw new HttpError(500, ileti('hata.geri_yedek'), 'geri_yedek');
  }
  const sonuc = eksikBelgeleriGeriGetir(user, g, arsiv, backup);
  void stokBelgeKuyrugunuGonder();
  return c.json(sonuc);
});

/** Panelin belgesinin kimliği (panelin `id`'si) */
function belgeNo(c: Context<AppEnv>): number {
  const n = Number(c.req.param('belge'));
  if (!Number.isInteger(n) || n < 1 || n > 2_147_483_647) throw notFound('Belge');
  return n;
}

/**
 * Panelde açık belgeye kasadan okutma (KP-55): sayım, mal kabul ve stok çıkışı aynı uçlarla. `/mal-kabul` KP-55a'nın yolu,
 * aynı işleyicinin takma adı: sayfası henüz yenilenmemiş cihaz onu çağırır, açık olmayan belgede eski kodu bekler
 */
for (const [yol, kapaliKodu] of [
  ['/belge', 'belge_kapali'],
  ['/mal-kabul', 'mal_kabul_kapali'],
] as const) {
  /** Belgeye bu kasadan okutulanlar; beklenen adet ve stok yok (kör sayım) */
  stokRoutes.get(`${yol}/:belge`, (c) => c.json(belgeOkutmaDurumu(belgeNo(c))));

  /**
   * Okutma: okunan kod (barkod ya da stok kodu) ve adet; belge açık değilse 409. `id` okutmanın sayfada bir kez üretilen
   * kimliği: aynı kimlikle yeniden gelen istek ikinci kez yazmaz, yazılmış okutmayı döner; başka ürün, adet ya da belgeyle
   * gelirse 409 `okutma_kimligi`. `gecikme` okutmadan bu isteğe geçen süre (ms). İkisi isteğe bağlı: sayfası henüz
   * yenilenmemiş cihaz göndermez, kimliği kasa üretir
   */
  stokRoutes.post(`${yol}/:belge/okut`, async (c) => {
    const belge = belgeNo(c);
    const b = await body(c, z.object({ kod: z.string().trim().min(1).max(STOK_OLAY_KOD_EN_COK), adet: z.number().int().min(1).max(STOK_OLAY_ADET_EN_COK).default(1), id: z.string().uuid().optional(), gecikme: z.number().int().min(0).optional() }));
    return c.json(belgeyeOkut(c.get('user'), belge, b, kapaliKodu));
  });

  /** Bu kasanın okuttuğu olayın geri alınması (eksi adetli yeni olay) */
  stokRoutes.post(`${yol}/:belge/geri-al`, async (c) => {
    const belge = belgeNo(c);
    const b = await body(c, z.object({ olay: z.string().uuid() }));
    return c.json(okutmayiGeriAl(c.get('user'), belge, b.olay.toLowerCase(), kapaliKodu));
  });
}

/** Ürünün hareket geçmişi, en yeni üstte; `once` önceki sayfanın `devami`'si */
stokRoutes.get('/:id/moves', (c) => {
  const q = query(c, z.object({ once: z.coerce.number().int().min(1).optional() }));
  const r = stokHareketleri(db, c.req.param('id'), { once: q.once });
  if (!r.urun) throw notFound('Ürün');
  return c.json(r);
});
