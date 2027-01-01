import { existsSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import { compress } from 'hono/compress';
import { z } from 'zod';
import { env } from './env';
import { type AppEnv, authMiddleware, type AuthUser, can, clientKey } from './lib/auth';
import { escposRaster, RASTER_MAX_HEIGHT, RASTER_WIDTH, sendRaw, YaziciYaridaKaldi } from './lib/escpos';
import { kasaBakim } from './lib/kasa-bakim';
import { asciiJson, kasaBekcisiBildirimi, kasaBekcisiIstegi, kasaBilgisayariDestekli } from './lib/kasa-bilgisayari';
import { activityMiddleware, busyNow } from './lib/mesgul';
import { profilKapisiMiddleware } from './lib/profil-kapisi';
import { body, constraintError, HttpError, sozluAlanlar } from './lib/http';
import { kasaProfili } from './lib/profil';
import { fisDili } from '@shared/profil';
import { KIMLIK_DOSYALARI, SITESIZ_KIMLIK_KLASORU } from '@shared/kimlik';
import { isNetworkError, NETWORK_ERROR_TEXT } from './lib/internet';
import { adminRoutes } from './routes/admin';
import { authRoutes } from './routes/auth';
import { cashRoutes } from './routes/cash';
import { eventRoutes } from './routes/events';
import { customerRoutes } from './routes/customers';
import { displayPublicRoutes, displayRoutes } from './routes/display';
import { pavoEodRunning } from './okc/providers/pavo';
import { okcPublicRoutes, okcRoutes } from './routes/okc';
import { platformRoutes } from './routes/platforms';
import { adresKullanildi } from './lib/adres-takip';
import { agRoutes } from './routes/ag';
import { asistanRoutes } from './routes/asistan';
import { asistanIziMiddleware } from './lib/asistan-izi';
import { posRoutes } from './routes/pos';
import { reportRoutes } from './routes/reports';
import { reservationRoutes } from './routes/reservations';
import { stokRoutes } from './routes/stok';
import { degisimRoutes } from './routes/degisim';
import { etiketRoutes } from './routes/etiket';
import { iadeRoutes } from './routes/iade';
import { URUNLER_ONBELLEK, urunRoutes } from './routes/urunler';
import { syncRoutes } from './routes/sync';
import { bus } from './lib/events';
import { fisYazicisiDegisti } from './services/etiket-yazici';
import { fisYazicisi, yaziciYanitiniSakla } from './services/fis-yazicisi';
import { productImage, thumbFor } from './services/media';
import { getOpenDay } from './services/orders';
import { merkezTarget } from './sync/merkez';
import { siteLinked } from './sync/laffogato-link';
import { db } from './db/client';
import { ekranHatasi, sunucuHatasi } from './lib/hata-kaydi';
import { installedVersion, isLoopback } from './lib/surum';
import { getSettings, getSyncState, setSyncState } from './lib/settings';
import { parsePrinters, PRINTERS_KEY, type WinPrinter } from './lib/yazici';

/**
 * Arayüz dosyalarının önbellek kuralı (27 Kasım 2026: otomatik güncellemeden sonra sahip kasayı ilk açtığında eski sürümü,
 * ör. eski yeşil kenar çubuğunu görüyor, elle yenileyince düzeliyordu). Neden: serveStatic kökü (`/`, kasa penceresinin
 * adresi) ve /assets/ dosyalarını önbellek başlığı olmadan, yalnız Last-Modified ile veriyordu; tarayıcı böyle yanıtı
 * "sezgisel" olarak, son değişikliğin yaşının onda biri kadar (birkaç gün önce kurulmuş sürümde saatlerce) sunucuya
 * sormadan önbellekten açar. Güncellemeden sonraki ilk açılışta eski index.html eski betiği önbellekten yüklüyordu.
 * Artık:
 * - arayüz sayfası (index.html: kök, /index.html ve uzantısız arayüz yolları) hiç saklanmaz (`no-store`): `no-cache`
 *   yeni açılışta sunucuya sordururdu ama tarayıcı geri gelişte ve oturum geri yüklemesinde (sekmeleri geri açan
 *   tarayıcı, telefonda arka planda kapatılıp geri açılan sekme) saklı sayfayı sormadan açar;
 * - adı içerik özeti taşımayan öbür dosyalar (sw.js, manifest, simgeler) her açılışta sunucuya sorulur (`no-cache`);
 * - adına Vite'ın içerik özetini koyduğu /assets/ dosyaları değişmez, bir yıl önbellekte kalır (sayfa her seferinde
 *   sunucudan geldiği için hep doğru özeti ister)
 */
export function arayuzOnbellegi(path: string): string {
  if (path.startsWith('/assets/')) return 'public, max-age=31536000, immutable';
  const ad = path.slice(path.lastIndexOf('/') + 1);
  return ad.includes('.') && !ad.endsWith('.html') ? 'no-cache' : 'no-store';
}

/**
 * Yerel ağdaki cihaza sıkıştırma (10 Aralık 2026, kasa hız ölçümü): tablet ve telefon kasaya Wi-Fi'den bağlanır;
 * güncellemeden sonraki ilk açılışta arayüz (~1,5 MB) ve her açılışta açılış verisi sıkıştırılmadan iniyordu (gzip ile
 * üçte birin altı). Yalnız başka bir cihazdan gelen istek sıkıştırılır: kasa penceresi bu bilgisayardadır (sıkıştırma
 * yalnız işlemci harcardı), tarayıcı demosunda soket yoktur. Canlı olay akışı (/api/events) hiç sıkıştırılmaz: olaylar
 * bekletilmeden gitmeli (Hono'nun süzgeci `text/event-stream`'i zaten dışarıda bırakır, yol da ayrıca dışarıda)
 */
export function sikistirilir(path: string, adres: string | undefined): boolean {
  return !!adres && !isLoopback(adres) && path !== '/api/events';
}
const sikistir = compress({ encoding: 'gzip' });

/** Şubenin dili (profilin `dil`i; profilsiz kasada Türkçe). Okunamazsa Türkçe sayılır: hata yanıtı bugünkü gibi kalır */
function subeDili(): string {
  try {
    return fisDili(kasaProfili());
  } catch {
    return 'tr';
  }
}

/** Hata yanıtının dili: kişinin dili Türkçe değilse o, yoksa şubenin dili (oturumsuz istekte kişi yok) */
const iletiDili = (kisi: AuthUser | undefined): string => (kisi?.dil && kisi.dil !== 'tr' ? kisi.dil : subeDili());

/**
 * Sitesiz kasanın kimliği (KS32; vite.config.ts `sitesizKimligi`): kasa derlemesi dist/web/asilpos-kimligi/ altına
 * AsilPOS açılış sayfasını, manifest'i ve simgeleri yazar. Klasör yoksa (eski derleme, geliştirme) null: kasa bugünkü
 * gibi kendi kimliğiyle açılır
 */
function sitesizKimlikKlasoru(webDist: string): { sayfa: string; kok: string } | null {
  const klasor = join(webDist, SITESIZ_KIMLIK_KLASORU);
  if (!existsSync(join(klasor, 'index.html'))) return null;
  return { sayfa: readFileSync(join(klasor, 'index.html'), 'utf8'), kok: relative(process.cwd(), klasor) || '.' };
}

/**
 * Şube siteye bağlı değil mi (mağaza ya da Türkiye dışındaki şube, `LAFFOGATO_URL`'siz kasa): açılış sayfası ve
 * kimlik dosyaları AsilPOS'unkiler. Okunamazsa bağlı sayılır: kasa bugünkü kimliğiyle açılır
 */
function sitesizKasa(): boolean {
  try {
    return !siteLinked();
  } catch {
    return false;
  }
}

const KIMLIK_YOLLARI: ReadonlySet<string> = new Set(KIMLIK_DOSYALARI.map((f) => `/${f}`));

export function createApp() {
  const app = new Hono<AppEnv>();

  app.onError((err, c) => {
    if (err instanceof HttpError) {
      // Sözlükten gelen ileti, isteği yapan kişi ekranını İngilizce görüyorsa ya da şubenin dili Türkçe değilse anahtarıyla
      // gider (KS09); Türkçe kasada Türkçe gören ya da dil seçmemiş kişinin gövdesi bugünkü gibi
      return c.json({ error: err.message, code: err.code ?? null, ...(err.extra ?? {}), ...(err.soz ? sozluAlanlar(err, iletiDili(c.get('user'))) : {}) }, err.status);
    }
    const constraint = constraintError(err);
    if (constraint) {
      console.warn('[kısıt]', c.req.method, c.req.path, err.message);
      return c.json({ error: constraint.message, code: constraint.code ?? null }, constraint.status);
    }
    // Dışarıya giden istek yanıt almadı (ad çözülemedi, bağlantı kurulamadı, zaman aşımı): kasiyer "beklenmeyen hata"
    // değil nedenini görür. Satış yereldir, sürer. İç hatalar 500 kalır
    if (isNetworkError(err)) {
      console.warn('[internet]', c.req.method, c.req.path, err.message);
      return c.json({ error: NETWORK_ERROR_TEXT, code: 'internet', kod: 'K-501' }, 503);
    }
    console.error('[hata]', c.req.method, c.req.path, err);
    // `error` ve `code` değişmez (eski sekme onları okur); ekran metni `kod` ve `kayit`tan kurar (shared/uyari-kodlari.ts)
    const uyari = sunucuHatasi(c.req.method, c.req.path, err);
    return c.json({ error: 'Beklenmeyen bir hata oluştu', code: 'internal', ...uyari }, 500);
  });

  app.use('*', (c, next) => {
    const adres = (c.env as { incoming?: { socket?: { remoteAddress?: string } } } | undefined)?.incoming?.socket?.remoteAddress;
    return sikistirilir(c.req.path, adres) ? sikistir(c, next) : next();
  });

  app.use('/api/*', async (c, next) => {
    await next();
    // Müşteri ekranının görseli değişmez (adresi baytlarının özeti): kendi kalıcı önbellek başlığı kalır. /api altında
    // durur çünkü tarayıcı demosunda yalnız /api istekleri sunucuya gider
    if (c.req.path.startsWith('/api/public/display-image/') && c.res.status === 200) return;
    // Mağaza kasasının maliyetsiz ürün listesi (KP-14): tarayıcı önbelleğinde durur ve her açılışta ETag ile sorulur
    // (`private, no-cache`; server/routes/urunler.ts), değişmediyse 304 ve liste inmez. Maliyetli liste `no-store` kalır
    if (c.req.path === '/api/urunler' && (c.res.status === 200 || c.res.status === 304) && c.res.headers.get('cache-control') === URUNLER_ONBELLEK) return;
    c.header('cache-control', 'no-store');
  });
  // Ağdaki cihazın kasaya bağlandığı adres: kasanın adresi değişince tabletlerin bildiği adres budur (lib/adres-takip.ts).
  // Takip isteği düşürmez; tarayıcı demosunda soket yoktur
  app.use('/api/*', (c, next) => {
    const soket = (c.env as { incoming?: { socket?: { localAddress?: string; remoteAddress?: string } } } | undefined)?.incoming?.socket;
    try {
      adresKullanildi(soket?.localAddress, soket?.remoteAddress);
    } catch (e) {
      console.error('[ağ] adres kaydı', e);
    }
    return next();
  });
  app.use('/api/*', authMiddleware);
  // Satış/ödeme yazmaları sayılır: güncelleme satış sürerken kurulmaz (lib/mesgul.ts)
  app.use('/api/*', activityMiddleware);
  // Şube profilinin kapıları (KP-12; shared/profil-ekranlari.ts): mağaza ve yurt dışı kasada kapalı ekranın ucu 403
  // `profil_kapali`. Profil varsayılansa hiçbir uç kapanmaz
  app.use('/api/*', profilKapisiMiddleware);
  // Asistanın yaptığı iş denetim kaydına kanalıyla da düşer (lib/asistan-izi.ts)
  app.use('/api/*', asistanIziMiddleware);

  // Derleme numarası: güncelleyici yeni sürümün gerçekten açıldığını buradan anlar (guncelle.mjs)
  app.get('/api/health', (c) => c.json({ ok: true, time: Date.now(), build: installedVersion().build }));
  // Güncelleyicinin (bekçi) sorusu: açık iş günü var mı. Oturumsuz; yalnız bu bilgisayardan (yerel ağdaki ya da
  // Tailscale'deki cihaz 403 alır), yanıtta gün açık mı dışında bir şey yok
  app.get('/api/kasa/guncelleme-durumu', (c) => {
    if (!isLoopback(clientKey(c))) return c.json({ error: 'Yalnız bu bilgisayardan', code: 'forbidden' }, 403);
    // Merkez'in hedefi: güncelleyici yalnız bu derlemeye kadar kurar (Merkez kapalıysa kanalın son sürümü)
    // `mesgul`: satış ya da ödeme sürüyor; güncelleyici gün açıkken (Şimdi güncelle) kurmadan önce bunu bekler.
    // `eod`: cihazda banka gün sonu sürüyor (gün kapanınca arka planda, en çok 3 dk); gün kapalıyken güncelleyici
    // yalnız bunu bekler, sunucu yeniden başlayıp gün sonunu belirsiz bırakmasın (inceleme, 23 Kas 2026)
    return c.json({ dayOpen: !!getOpenDay(db), merkez: merkezTarget(), mesgul: busyNow(), eod: pavoEodRunning() });
  });

  // Kasa bekçisinin sorusu (app\kasa-yazici.ps1): kasa penceresinin bakım arası sürüyor mu (lib/kasa-bakim.ts). Oturumsuz;
  // yalnız bu bilgisayardan. `active` iken (`until`'e dek) bekçi kapatılan kasa penceresini yeniden açmaz
  app.get('/api/kasa/bakim', (c) => {
    if (!isLoopback(clientKey(c))) return c.json({ error: 'Yalnız bu bilgisayardan', code: 'forbidden' }, 403);
    const b = kasaBakim();
    // `active` sunucunun saatiyle: bekçi kendi saatini karşılaştırmaz
    return c.json({ until: b?.until ?? null, active: !!b });
  });

  // Kasa bekçisinin kasa bilgisayarı modu sorusu (app\kasa-yazici.ps1, oturumdaki kullanıcı; lib/kasa-bilgisayari.ts):
  // kullanıcı bölümünde uygulanacak sabit öğeler, isteğin numarası ve duvar kâğıdının alt satırı. Oturumsuz; yalnız bu
  // bilgisayardan. Windows kurulumu değilse `destek: false`. JSON ASCII (PowerShell 5.1 karakter kümesini UTF-8 okumayabilir)
  app.get('/api/kasa/bilgisayar-modu', (c) => {
    if (!isLoopback(clientKey(c))) return c.json({ error: 'Yalnız bu bilgisayardan', code: 'forbidden' }, 403);
    return c.body(asciiJson(kasaBekcisiIstegi()), 200, { 'content-type': 'application/json; charset=utf-8' });
  });

  // Kasa ekranlarının hata bildirimi (HK1, src/lib/hata-kaydi.ts): oturumsuz (giriş ekranında çöken ekran da bildirir),
  // gövde küçük, yalnız ileti, sayfa yolu ve yığın okunur; 10 dakikada en çok 30 kayıt (server/lib/hata-kaydi.ts)
  app.post('/api/hata', async (c) => {
    if (Number(c.req.header('content-length') ?? 0) > 8192) return c.json({ error: 'Bildirim çok büyük', code: 'too_large' }, 413);
    const text = await c.req.text().catch(() => '');
    if (text.length > 8192) return c.json({ error: 'Bildirim çok büyük', code: 'too_large' }, 413);
    let raw: unknown = null;
    try {
      raw = JSON.parse(text);
    } catch {
      raw = null;
    }
    const r = ekranHatasi(raw);
    if (r.durum === 'reddedildi') return c.json({ error: 'Bildirim anlaşılamadı', code: 'bad_body' }, 400);
    return c.json({ ok: true, yazildi: r.durum === 'yazildi', ...(r.kayit == null ? {} : { kayit: r.kayit }) });
  });

  // Kasa bekçisinin bildirimi: kullanıcı bölümünün durumu ve kasa programının son açılış süresi. Oturumsuz; yalnız bu
  // bilgisayardan; gövde küçük (sabit öğeler), fazlası okunmaz
  app.post('/api/kasa/bilgisayar-durumu', async (c) => {
    if (!isLoopback(clientKey(c))) return c.json({ error: 'Yalnız bu bilgisayardan', code: 'forbidden' }, 403);
    if (!kasaBilgisayariDestekli()) return c.json({ error: 'Kasa bilgisayarı modu bu sunucuda desteklenmiyor', code: 'not_installed' }, 409);
    if (Number(c.req.header('content-length') ?? 0) > 16_384) return c.json({ error: 'Bildirim çok büyük', code: 'too_large' }, 413);
    let raw: unknown = null;
    try {
      const text = await c.req.text();
      raw = text.length > 16_384 ? null : JSON.parse(text.replace(/^\uFEFF/, ''));
    } catch {
      raw = null;
    }
    return c.json({ ok: true, ...kasaBekcisiBildirimi(raw) });
  });

  // Kasa kısayolunun yazıcı betiği (app\kasa-yazici.ps1, oturumdaki kullanıcı): bilgisayardaki yazıcıları bildirir, yanıtta
  // varsayılan yapılacak fiş yazıcısının adı. Oturumsuz; yalnız bu bilgisayardan (lib/yazici.ts)
  app.post('/api/kasa/yazicilar', async (c) => {
    if (!isLoopback(clientKey(c))) return c.json({ error: 'Yalnız bu bilgisayardan', code: 'forbidden' }, 403);
    let raw: unknown = null;
    try {
      raw = await c.req.json();
    } catch {
      raw = null;
    }
    const reported = parsePrinters((raw as { printers?: unknown } | null)?.printers ?? raw);
    // Boş liste (Windows yazıcı sorgusu açılışta ya da kurulumda zaman aşımına uğradı) bilinen listeyi silmez: silseydi
    // seçili fiş yazıcısı "Seçilmedi"ye düşer, ödeme sonrası fişler basılmazdı (saha, 22 Kas 2026)
    const known = getSyncState<{ at: number; printers: WinPrinter[] }>(PRINTERS_KEY);
    const chosen = getSettings().receiptPrinter;
    const keep = known?.printers?.find((p) => p.name === chosen);
    // Seçili yazıcı bu bildirimde yoksa (ağ yazıcısı açılışta henüz bağlanmadı) listede kalır: seçim "Seçilmedi"ye düşmez
    const printers = !reported.length && known?.printers?.length ? known.printers : keep && !reported.some((p) => p.name === keep.name) ? [...reported, keep] : reported;
    const once = fisYazicisi();
    setSyncState(PRINTERS_KEY, { at: reported.length ? Date.now() : (known?.at ?? Date.now()), printers });
    const { name } = fisYazicisi().pick;
    yaziciYanitiniSakla(name, reported);
    // Kasa ekranı açılış verisini bu bildirimden önce aldı: kendiliğinden fişin durumu değiştiyse yeniden alsın
    // (yalnız etiket basımı açıkken; öbür kasalarda bugünkü gibi olay yok)
    const sonra = fisYazicisi();
    const degisti = sonra.otomatikFis !== once.otomatikFis || sonra.yenidenAc !== once.yenidenAc || sonra.yalnizDogrudan !== once.yalnizDogrudan;
    if (sonra.etiketAcik && degisti) bus.publish({ topic: 'settings', kind: 'ayar.yazici' });
    fisYazicisiDegisti();
    return c.json({ name });
  });

  // Fişi yazdırma penceresi açmadan basar (lib/escpos.ts): arayüzün çizdiği 1 bitlik görüntü seçili fiş yazıcısının ağ
  // adresine (portu IP'li Standard TCP/IP, RAW 9100) gider, her istek ayrı kesilir. Oturum gerekir; bu bilgisayardan ya
  // da ödeme alan veya ayar yöneten kişiden. Adres yoksa ya da yazıcıya ulaşılamazsa hata döner: arayüz tarayıcıdan basar
  app.post('/api/kasa/fis', async (c) => {
    const user = c.get('user');
    if (!isLoopback(clientKey(c)) && !can(user, 'odeme.al') && !can(user, 'ayar.yonet')) throw new HttpError(403, 'Bu işlem için yetkiniz yok', 'forbidden');
    const maxBytes = (RASTER_WIDTH / 8) * RASTER_MAX_HEIGHT;
    if (Number(c.req.header('content-length') ?? 0) > maxBytes * 1.4 + 1024) throw new HttpError(422, 'Fiş görüntüsü çok büyük', 'too_large');
    // Yazıcının ağ adresi gövdeden önce: adresi olmayan (USB) yazıcıda her fiş en çok ~200 KB'lik gövde okunup
    // çözüldükten sonra 409 alıyordu; arayüz zaten tarayıcıdan basar (inceleme, 23 Kas 2026)
    const { pick, address: addr } = fisYazicisi();
    const name = pick.name;
    if (!name || !addr) throw new HttpError(409, 'Fiş yazıcısının ağ adresi yok', 'no_printer_address');
    const input = await body(
      c,
      z.object({
        width: z.literal(RASTER_WIDTH),
        height: z.number().int().min(1).max(RASTER_MAX_HEIGHT),
        data: z.string().max(Math.ceil(maxBytes / 3) * 4).regex(/^[A-Za-z0-9+/]*={0,2}$/),
      }),
    );
    // Biçime uyan ama çözülemeyen base64 ("A" gibi: uzunluğu 4'e tamamlanamaz) 500 değil, geçersiz görüntüdür
    let bits: Uint8Array;
    try {
      bits = Uint8Array.from(atob(input.data), (ch) => ch.charCodeAt(0));
    } catch {
      throw new HttpError(422, 'Fiş görüntüsü çözülemedi', 'validation');
    }
    if (bits.length !== (input.width / 8) * input.height) throw new HttpError(422, 'Fiş görüntüsünün boyu tutmuyor', 'validation');
    try {
      await sendRaw(addr, escposRaster({ width: input.width, height: input.height, bits }));
    } catch (e) {
      console.warn('[fiş yazıcısı]', addr.host, e instanceof Error ? e.message : e);
      throw new HttpError(502, 'Fiş yazıcısına ulaşılamadı', 'printer_unreachable', { kod: 'K-401', yarim: e instanceof YaziciYaridaKaldi });
    }
    return c.json({ ok: true, printer: name });
  });

  // Ürün kartındaki görselin küçük kopyası. /api dışında: tarayıcı önbelleğe alır, <img> oturum taşımaz;
  // görseller sitede de herkese açık. Adres değişince arayüz ?v= ile yenisini ister
  app.get('/media/products/:id', async (c) => {
    const thumb = await thumbFor(productImage(c.req.param('id')) ?? '');
    if (!thumb) return c.body(null, 404);
    return c.body(new Uint8Array(thumb.body), 200, { 'content-type': thumb.type, 'cache-control': 'public, max-age=604800' });
  });
  app.route('/api/auth', authRoutes);
  app.route('/api/events', eventRoutes);
  app.route('/api/cash', cashRoutes);
  app.route('/api/okc', okcRoutes);
  app.route('/api/public/okc', okcPublicRoutes);
  app.route('/api/customers', customerRoutes);
  app.route('/api/sync', syncRoutes);
  app.route('/api/display', displayRoutes);
  app.route('/api/public', displayPublicRoutes);
  app.route('/api/reports', reportRoutes);
  app.route('/api/admin', adminRoutes);
  app.route('/api/reservations', reservationRoutes);
  app.route('/api/platforms', platformRoutes);
  app.route('/api/stock', stokRoutes);
  app.route('/api/iade', iadeRoutes);
  app.route('/api/etiket', etiketRoutes);
  app.route('/api/exchanges', degisimRoutes);
  app.route('/api/urunler', urunRoutes);
  app.route('/api/asistan', asistanRoutes);
  app.route('/api/ag', agRoutes);
  app.route('/api', posRoutes);
  // Sekme ile sunucu ayrı sürümde (güncelleme, önceki sürüme dönüş): ekran bunu kodundan anlar
  app.all('/api/*', (c) => c.json({ error: 'Böyle bir uç yok', code: 'not_found', kod: 'K-105' }, 404));

  // Üretimde derlenmiş arayüz aynı porttan sunulur (tek süreç)
  if (existsSync(env.webDist)) {
    const root = relative(process.cwd(), env.webDist) || '.';
    const indexHtml = readFileSync(resolve(env.webDist, 'index.html'), 'utf8');
    const kimlik = sitesizKimlikKlasoru(env.webDist);
    /** Arayüz sayfası: sitesiz kasada AsilPOS kimliğiyle, siteye bağlı kasada bugünkü index.html */
    const sayfa = () => (kimlik && sitesizKasa() ? kimlik.sayfa : indexHtml);
    // Önbellek başlığı dosya bulunmadan önce konur: serveStatic ve arayüz sayfası (index.html) onu taşır (arayuzOnbellegi)
    app.use('/*', async (c, next) => {
      c.header('cache-control', arayuzOnbellegi(c.req.path));
      await next();
    });
    if (kimlik) {
      // Sitesiz kasa: sayfa ve kimlik dosyaları (simgeler, manifest) kasanınkilerle aynı adreslerden, AsilPOS'unkiler.
      // Siteye bağlı kasada bu adımdan hiçbir yanıt değişmez. Kimlik klasörü adresle açılmaz: o yollar bugünkü gibi
      // arayüz sayfasına düşer (klasör yokken de öyleydi)
      const kimlikDosyasi = serveStatic({ root: kimlik.kok });
      const klasorYolu = `/${SITESIZ_KIMLIK_KLASORU}`;
      app.use('/*', async (c, next) => {
        if (c.req.method !== 'GET' && c.req.method !== 'HEAD') return next();
        const yol = c.req.path;
        if (yol === klasorYolu || yol.startsWith(`${klasorYolu}/`)) return c.html(sayfa());
        if (yol !== '/' && yol !== '/index.html' && !KIMLIK_YOLLARI.has(yol)) return next();
        if (!sitesizKasa()) return next();
        // Kök ve /index.html klasörün index.html'i: kasanınki gibi dosya olarak, aynı başlıklarla
        return kimlikDosyasi(c, next);
      });
    }
    app.use('/*', serveStatic({ root }));
    // Olmayan derleme dosyası 404'tür: arayüz sayfası JS yerine dönerse tarayıcı boş ekranda kalır (güncellemeden sonra).
    // 404 önbelleğe girmez (bir yıllık başlık yalnız bulunan dosyanın)
    app.get('/assets/*', (c) => c.text('Bulunamadı', 404, { 'cache-control': 'no-store' }));
    app.get('*', (c) => c.html(sayfa()));
  }
  return app;
}
