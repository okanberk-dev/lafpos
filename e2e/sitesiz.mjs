/**
 * Sitesiz kurulum (DS-2, Ş-E9 kabul ölçütü), sahte Asil yönetim paneliyle: kurucu veri klasörüne kurulum kodunu bırakır,
 * kasa ilk açılışta L'Affogato tohumuyla doğar, kodu panele verir; panelin yanıtı `site: false` ve `kip: 'panel'` der.
 * Sonra:
 *
 * 1. Kasada ürün yok, tek "Salon" bölümü, karaoke odası yok; menünün kaynağı Asil yönetim paneli; fiş altında site adresi
 *    yok, işletme adı franchise markası (panel işletme adı vermedi).
 * 2. Kasanın günlük ekranlarında (Masalar, Siparişler), Yönetim'in Genel bakış, Raporlar, Ürünler, Seçenek, Masa planı,
 *    Asil paneli ve Ayarlar ekranlarında ve Araçlar çekmecesinde "site", "uygulama", "web" ve "laffogato" sözü geçmez;
 *    Siparişler'de Online sekmesi, Masa planı'nda QR düğmeleri yok, oda ürünü yokken masa odaya çevrilmez.
 *
 * 3. Açılış ekranı (index.html'in ekranı ve React'teki eşi), sekme simgeleri ve manifest AsilPOS (KS32; vite.config.ts
 *    sitesizKimligi, server/app.ts): L'Af yolu yok, manifest'te işletme adı yok, kimlik dosyaları kasa derlemesinin
 *    dist/web/asilpos-kimligi/ klasöründekiler. Siteye bağlı kasada sayfa ve kimlik dosyaları dist/web'inkiler, bayt bayt.
 *
 * 4. Kasanın kendi ekranlarında da (giriş, ray, telefonun üst şeridi, yönetim, Yardım), Araçlar çekmecesinde, çağrı ekranında
 *    ve müşteri ekranında L'Af logosu yok (M-K3); siteye bağlı kasada hepsinde bugünkü gibi. Asil Pos'un köşe imzası müşteri
 *    ekranında iki kasada da, girişte yalnız sitesiz kasada.
 *
 * 5. Kenya mağaza profiliyle aynı kurulum (0.97.0, K1 ve K4): panel işletme adı vermez, kasada ad yazılmaz; ad her ekranda
 *    şubenin adıdır. Kafenin adı, sloganı ve eski fiş üstü hiçbir ekranda, sekme başlığında, form alanında ve ipucunda yok.
 *
 * Görüntüler e2e/out/sitesiz-*.png.
 */
import { createServer } from 'node:http';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { apiClient, freePort, openContext, ROOT, settle, startServer } from './lib.mjs';
import { loadMark, markProblems } from './uzaktan.mjs';

/** Ş-E9: sitesiz kasada görünmeyecek sözler (sözcük başında; "Uygula" düğmesi "uygulama" değildir) */
const YASAK = /(^|[^\p{L}])(site|uygulama|web|laffogato)/iu;

/**
 * Taranan ekranlar: kasanın günlük ekranları, patronun yönetimde ilk gördüğü Genel bakış ve Raporlar, site öğesi ya da
 * site sözü taşıyan yönetim bölümleri (sitesiz kasada hepsi site sözü olmadan çizilir)
 */
const EKRANLAR = ['/masalar', '/siparisler', '/yonetim/genel', '/raporlar', '/yonetim/menu', '/yonetim/secenekler', '/yonetim/masa-plani', '/yonetim/entegrasyon', '/yonetim/ayarlar'];

/** Kimlik dosyaları (shared/kimlik.ts KIMLIK_DOSYALARI) ve sitesiz kasanın klasörü (SITESIZ_KIMLIK_KLASORU) */
const KIMLIK = ['favicon.ico', 'favicon.svg', 'manifest.webmanifest', 'icons/icon-32.png', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png', 'icons/apple-touch-icon.png'];
const KIMLIK_KLASORU = join(ROOT, 'dist/web/asilpos-kimligi');
const bayt = async (url) => Buffer.from(await (await fetch(url)).arrayBuffer());
/** Açılış ekranı tam görününce: içerik 140 ms sonra belirir (giriş hareketi bitmeden saydam sayılır) */
const acilisGorunur = (page, sel) =>
  page.waitForFunction((s) => {
    const el = document.querySelector(s);
    return !!el && [el, ...el.querySelectorAll('.acilis-marka, .acilis-ad, .acilis-alt')].every((e) => getComputedStyle(e).opacity === '1');
  }, sel, { timeout: 5000 });
/** Sayfadaki karonun çizim yolu (L'Af) ve nokta (AsilPOS) sayısı */
const karo = (html) => {
  const i = html.indexOf('<div class="acilis-marka"');
  const m = i < 0 ? '' : html.slice(i, html.indexOf('</div>', i));
  return { yol: (m.match(/<path /g) ?? []).length, nokta: (m.match(/<circle /g) ?? []).length };
};

/**
 * Sitesiz kasanın kimliği (KS32): sunucunun sayfası ve kimlik dosyaları AsilPOS'unkiler; tarayıcıda açılış ekranı
 * (index.html'in `#acilis`'i, açılış verisi beklenirken) ve React'teki eşi (açılış verisi alınamayınca) AsilPOS karosu;
 * sayfanın simge ve manifest bağlantıları AsilPOS dosyalarını verir
 */
async function sitesizKimlik(browser, base, token) {
  const bulunan = [];
  const mark = await loadMark();
  const sayfa = await (await fetch(`${base}/masalar`)).text();
  if (sayfa !== readFileSync(join(KIMLIK_KLASORU, 'index.html'), 'utf8')) bulunan.push('sayfa dist/web/asilpos-kimligi/index.html değil');
  const k = karo(sayfa);
  if (k.yol || k.nokta !== mark.ASILPOS_ISARET.length) bulunan.push(`sayfanın karosu AsilPOS değil: ${k.yol} yol, ${k.nokta} nokta`);
  if (/affogato/i.test(sayfa)) bulunan.push('sayfada işletme adı var');
  for (const f of KIMLIK) if (!(await bayt(`${base}/${f}`)).equals(readFileSync(join(KIMLIK_KLASORU, f)))) bulunan.push(`/${f} sitesiz kimliğin dosyası değil`);
  for (const f of KIMLIK.filter((x) => x !== 'manifest.webmanifest')) if (!readFileSync(join(KIMLIK_KLASORU, f)).equals(readFileSync(join(ROOT, 'public-uzaktan', f)))) bulunan.push(`${f} public-uzaktan/'ınkiyle aynı değil`);
  const manifest = await (await fetch(`${base}/manifest.webmanifest`)).json();
  if (manifest.name !== 'AsilPOS' || manifest.short_name !== 'AsilPOS' || /affogato/i.test(JSON.stringify(manifest))) bulunan.push(`manifest: ${manifest.name} / ${manifest.description}`);

  const { context, page, problems } = await openContext(browser, 'bilgisayar', token);
  try {
    // index.html'in ekranı: açılış verisi bir kez yanıtlanmaz, ekran "veri" aşamasında kalır
    await page.route('**/api/bootstrap', () => {}, { times: 1 });
    await page.goto(`${base}/masalar`, { waitUntil: 'domcontentloaded' });
    await page.locator('#acilis[data-asama="veri"]').waitFor({ timeout: 8000 });
    await acilisGorunur(page, '#acilis');
    const isaret = await page.evaluate(() => document.documentElement.dataset.kimlik ?? null);
    if (isaret !== 'asilpos') bulunan.push(`sayfanın işareti: ${isaret}`);
    for (const x of await markProblems(page, '#acilis', mark)) bulunan.push(`açılış ekranı: ${x}`);
    // Simge ve manifest bağlantıları sunucunun AsilPOS dosyalarını verir
    const baglantilar = await page.evaluate(() => [...document.querySelectorAll('link[rel="manifest"], link[rel~="icon"], link[rel="apple-touch-icon"]')].map((l) => new URL(l.href).pathname));
    if (baglantilar.length !== 6) bulunan.push(`sayfada ${baglantilar.length} kimlik bağlantısı`);
    for (const b of baglantilar) if (!(await bayt(base + b)).equals(readFileSync(join(KIMLIK_KLASORU, b.slice(1))))) bulunan.push(`${b} AsilPOS değil`);
    await page.screenshot({ path: join(ROOT, 'e2e/out/sitesiz-acilis.png') });
    // React'teki eş: açılış verisi alınamadı (ilk istek ve tek yeniden deneme)
    await page.route('**/api/bootstrap', (r) => r.fulfill({ status: 503, json: { error: 'Sunucu yanıt vermiyor' } }), { times: 2 });
    await page.goto(`${base}/masalar`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('alert').filter({ hasText: 'Sunucuya bağlanılamadı' }).waitFor({ timeout: 8000 });
    await acilisGorunur(page, '.acilis--sayfa');
    for (const x of await markProblems(page, '.acilis--sayfa', mark)) bulunan.push(`React'teki açılış ekranı: ${x}`);
    await page.screenshot({ path: join(ROOT, 'e2e/out/sitesiz-acilis-hata.png') });
  } finally {
    await context.close();
  }
  const hatalar = problems.filter((p) => p.startsWith('sayfa hatası'));
  return [...bulunan, ...hatalar];
}

/** Araçlar çekmecesini açar (cihazın dilinde: Türkçe ya da İngilizce) */
async function araclariAc(page) {
  await page.getByRole('button', { name: /Araçlar|Tools/ }).filter({ visible: true }).first().click();
  return page.getByRole('dialog', { name: /^(Araçlar|Tools)$/ });
}

/** Kenya mağazasının profili (e2e/perakende.mjs PROFIL ile aynı) */
const KE_MAGAZA = { v: 1, ulke: 'KE', isTuru: 'perakende', sektor: 'ev_yasam', paraBirimi: 'KES', yerel: 'en-KE', kesir: 0, dil: 'en', vergi: { varsayilan: 'B', kodlar: [{ kod: 'B', oran: 16 }, { kod: 'C', oran: 0 }, { kod: 'A', oran: 0, muaf: true }] }, ozellikler: ['barkod', 'mobilpara', 'stok', 'iade'] };
/** Kafenin adı, sloganı ve fiş üstü: kendi adı olmayan mağazada hiçbir yerde görünmez (K4) */
const KAFE_IZI = /l['’]?affogato|eat the cup|since 1897/i;

/**
 * Ad taraması (0.97.0, K1 ve K4): sayfanın metninde, sekme başlığında, form alanlarında, ipuçlarında ve öğe adlarında kafenin
 * izi aranır; `adli` ekranlarda işletmenin adı (şubeninki) okunur
 */
async function adTaramasi(browser, base, token, isletme) {
  const bulunan = [];
  for (const [ad, viewport, jeton, yol, adli, hazir] of [
    ['giriş', 'bilgisayar', null, '/', true],
    ['satış', 'bilgisayar', token, '/', true],
    ['araçlar', 'bilgisayar', token, '/', true, araclariAc],
    ['telefon', 'telefon', token, '/siparisler', false],
    ['siparişler', 'bilgisayar', token, '/siparisler', false],
    ['kasa', 'bilgisayar', token, '/kasa', false],
    ['yardım', 'bilgisayar', token, '/yardim', false],
    ['raporlar', 'bilgisayar', token, '/raporlar', false],
    ['yönetim', 'telefon', token, '/yonetim', false],
    ['genel bakış', 'bilgisayar', token, '/yonetim/genel', false],
    ['ürünler', 'bilgisayar', token, '/yonetim/menu', false],
    ['ayarlar', 'bilgisayar', token, '/yonetim/ayarlar', true],
    ['denetim', 'bilgisayar', token, '/yonetim/denetim', false],
    ['müşteri ekranı ayarı', 'bilgisayar', token, '/yonetim/musteri-ekrani', true],
    ['çağrı ekranı', 'bilgisayar', null, '/cagri', false],
    ['müşteri ekranı', 'bilgisayar', null, '/musteri-ekrani?ekran=ad', true],
    ['müşteri ekranı telefonda', 'telefon', null, '/musteri-ekrani?ekran=ad', true],
  ]) {
    const { context, page, problems } = await openContext(browser, viewport, jeton);
    try {
      await page.goto(base + yol, { waitUntil: 'domcontentloaded' });
      await settle(page);
      if (hazir) await (await hazir(page)).waitFor({ timeout: 8000 });
      const parcalar = await page.evaluate(() => [
        document.title,
        ...document.body.innerText.split('\n'),
        ...[...document.querySelectorAll('input, textarea')].flatMap((e) => [e.value, e.placeholder]),
        ...[...document.querySelectorAll('[aria-label], [title], [alt]')].flatMap((e) => ['aria-label', 'title', 'alt'].map((k) => e.getAttribute(k) ?? '')),
      ]);
      for (const x of new Set(parcalar)) if (KAFE_IZI.test(x)) bulunan.push(`${ad}: "${x.trim().slice(0, 80)}"`);
      if (adli && !parcalar.some((x) => x.includes(isletme))) bulunan.push(`${ad}: "${isletme}" yok`);
      if (await page.locator('svg[viewBox="0 0 1035.2 846"]').filter({ visible: true }).count()) bulunan.push(`${ad}: L'Af logosu`);
      await page.screenshot({ path: join(ROOT, `e2e/out/magaza-ad-${ad.replace(/[^\p{L}]+/gu, '-')}.png`) });
      bulunan.push(...problems.filter((p) => p.startsWith('sayfa hatası')).map((p) => `${ad}: ${p}`));
    } catch (e) {
      bulunan.push(`${ad}: ${String(e?.message ?? e).split('\n')[0]}`);
    } finally {
      await context.close();
    }
  }
  return bulunan;
}

/**
 * Marka taraması (M-K3): her ekranda görünen L'Af logosu (LafMark'ın çizim kutusu) sayılır. Siteye bağlı kasada her birinde
 * vardır, sitesiz kasada hiçbirinde yoktur: yerinde AsilPOS karosu, müşteri ekranında işletmenin adı
 */
async function markaTaramasi(browser, base, token, siteli) {
  const bulunan = [];
  const LAF = 'svg[viewBox="0 0 1035.2 846"]';
  for (const [ad, viewport, jeton, yol, hazir] of [
    ['giriş', 'bilgisayar', null, '/', (p) => p.getByRole('button', { name: '1', exact: true }).first()],
    ['ray', 'bilgisayar', token, '/masalar', (p) => p.locator('.lp-rail-brand')],
    ['telefon şeridi', 'telefon', token, '/masalar', (p) => p.locator('main').first()],
    ['yönetim', 'telefon', token, '/yonetim', (p) => p.locator('main').first()],
    ['yardım', 'bilgisayar', token, '/yardim', (p) => p.locator('main').first()],
    ['araçlar', 'bilgisayar', token, '/masalar', araclariAc],
    ['çağrı ekranı', 'bilgisayar', null, '/cagri', (p) => p.locator('h1').first()],
    ['müşteri ekranı', 'tablet', null, '/musteri-ekrani?ekran=marka', (p) => p.locator('h1').first()],
  ]) {
    const { context, page, problems } = await openContext(browser, viewport, jeton);
    try {
      await page.goto(base + yol, { waitUntil: 'domcontentloaded' });
      await settle(page);
      await (await hazir(page)).waitFor({ timeout: 8000 });
      const n = await page.locator(LAF).filter({ visible: true }).count();
      if (siteli && !n) bulunan.push(`${ad}: L'Af logosu yok`);
      if (!siteli && n) bulunan.push(`${ad}: ${n} L'Af logosu`);
      const imza = await page.locator('[data-asilpos-imza]').filter({ visible: true }).count();
      const beklenen = ad === 'müşteri ekranı' || (ad === 'giriş' && !siteli) ? 1 : 0;
      if (imza !== beklenen) bulunan.push(`${ad}: köşe imzası ${imza} kez`);
      const isim = await page.locator('[data-isletme-adi]').count();
      if (ad === 'müşteri ekranı' && isim !== (siteli ? 0 : 1)) bulunan.push(`${ad}: işletme adı ${isim} kez`);
      await page.screenshot({ path: join(ROOT, `e2e/out/${siteli ? 'siteli' : 'sitesiz'}-marka-${ad.replace(/\W+/g, '-')}.png`) });
      bulunan.push(...problems.filter((p) => p.startsWith('sayfa hatası')).map((p) => `${ad}: ${p}`));
    } finally {
      await context.close();
    }
  }
  return bulunan;
}

/**
 * Köşe imzasının yeri (K3): sayfada görünen hiçbir yazı, kart ya da düğme imzanın kutusuna değmez, imza pencerenin içindedir;
 * `okunan` öğesinin yazısı kesilmez. Döner: bulunan sorunlar
 */
async function imzaOlcumu(browser, base, yol, [width, height], okunan) {
  const { context, page, problems } = await openContext(browser, 'bilgisayar', null);
  const yer = `${yol.split('?')[0]} ${width}x${height}`;
  try {
    await page.setViewportSize({ width, height });
    await page.goto(base + yol, { waitUntil: 'domcontentloaded' });
    await settle(page);
    await page.locator('[data-asilpos-imza]').waitFor({ timeout: 8000 });
    if (okunan) await page.locator(okunan).first().waitFor({ timeout: 8000 });
    // Beliren öğelerin geçişi biter
    await page.waitForTimeout(400);
    const bulunan = await page.evaluate((sec) => {
      const out = [];
      const imza = document.querySelector('[data-asilpos-imza]');
      const i = imza.getBoundingClientRect();
      if (i.bottom > window.innerHeight + 1 || i.right > window.innerWidth + 1 || i.top < 0) out.push(`imza pencerenin dışında (${Math.round(i.top)}-${Math.round(i.bottom)})`);
      for (const e of document.querySelectorAll('p, h1, h2, span, button, section, svg, li')) {
        if (imza.contains(e) || e.closest('[aria-hidden="true"], #acilis') || !e.checkVisibility()) continue;
        const r = e.getBoundingClientRect();
        const [w, h] = [Math.min(r.right, i.right) - Math.max(r.left, i.left), Math.min(r.bottom, i.bottom) - Math.max(r.top, i.top)];
        if (r.width && w > 1 && h > 1) out.push(`imzaya değen ${e.tagName} "${(e.textContent ?? '').trim().slice(0, 30)}" ${Math.round(w)}x${Math.round(h)}`);
      }
      // Karşılama: yazının satırları karekod kartına ve duyuruya değmez, en büyük yazı mağazanın adı
      const satirlar = (e) => {
        const r = document.createRange();
        r.selectNodeContents(e);
        return [...r.getClientRects()];
      };
      const engeller = [...document.querySelectorAll('.d-kart')].map((e) => e.getBoundingClientRect()).concat([...document.querySelectorAll('.d-duyuru')].flatMap(satirlar));
      for (const e of document.querySelectorAll('.d-selam, .d-ad, .d-alt')) {
        for (const r of satirlar(e)) {
          const y = Math.max(0, ...engeller.filter((k) => Math.min(r.right, k.right) - Math.max(r.left, k.left) > 1).map((k) => Math.min(r.bottom, k.bottom) - Math.max(r.top, k.top)));
          if (y > 1) out.push(`"${e.textContent.slice(0, 30)}" karekoda ya da duyuruya ${Math.round(y)} px giriyor`);
        }
      }
      const boyu = (s) => parseFloat(getComputedStyle(document.querySelector(s)).fontSize);
      if (document.querySelector('.d-selam') && boyu('.d-selam') >= boyu('.d-ad')) out.push(`karşılama (${boyu('.d-selam')} px) mağazanın adından (${boyu('.d-ad')} px) küçük değil`);
      const o = sec && document.querySelector(sec);
      if (o && o.scrollWidth > o.clientWidth + 1) out.push(`"${o.textContent}" kesiliyor`);
      return out;
    }, okunan ?? null);
    await page.screenshot({ path: join(ROOT, `e2e/out/imza-${`${yol}-${width}x${height}`.replace(/\W+/g, '-').replace(/^-/, '')}.png`) });
    return [...bulunan, ...problems.filter((p) => p.startsWith('sayfa hatası'))].map((x) => `${yer}: ${x}`);
  } finally {
    await context.close();
  }
}
/** En uzun duyuru (90 karakter) ve imzanın sıkıştığı alçak ekranlar: küçük kasa bilgisayarı, yatay telefon */
const UZUN_DUYURU = 'Yeni sezon ürünlerinde bu hafta sonuna kadar ikinci üründe yüzde elli indirim sizi bekliyor'.slice(0, 90);
const UZUN_AD = 'ÖRNEK MOBİLYA VE EV TEKSTİLİ MAĞAZALAR';
const ALCAK = [
  [1093, 614],
  [844, 390],
];
/** Karşılamanın en dolu hâli: karekod kartı ve sınırdaki metinler */
const KAREKODLU = {
  welcomeTitle: 'Welcome to the new season of homeware, please take a look !',
  welcomeSubtitle: 'The widest range of porcelain, textiles and home decoration in town, all under one roof ok',
  messages: [],
  qrUrl: 'https://ornek.com',
  qrLabel: 'Scan the code to see the new season catalogue on our site ok',
};

/** Sahte panel: kurulum kodunu sitesiz şube yanıtıyla karşılar; başka her uca 404 (kasa o uçlara bugünkü gibi davranır) */
function fakePanel(port, yanit = { sube: { id: 'kadikoy', ad: 'Kadıköy' } }) {
  const seen = [];
  const server = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      const url = new URL(req.url ?? '/', 'http://x');
      seen.push(`${req.method} ${url.pathname}`);
      const send = (status, body) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
      if (req.method === 'POST' && url.pathname === '/api/asilpos/kurulum') {
        // Panel DS-1: üst düzeyde `site` ve `kip` (yalnız ekleme); bağlantılar ayarlar dosyasına yazılmasın diye boş
        return send(200, { ok: true, baglanti: {}, site: false, kip: 'panel', ...yanit });
      }
      return send(404, { ok: false, error: 'not_found' });
    });
  });
  return { seen, listen: () => new Promise((ok) => server.listen(port, '127.0.0.1', ok)), close: () => new Promise((ok) => server.close(() => ok())) };
}

async function until(fn, timeoutMs, label) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const v = await fn().catch(() => null);
    if (v) return v;
    if (Date.now() > deadline) throw new Error(`${label}: ${Math.round(timeoutMs / 1000)} sn içinde olmadı`);
    await new Promise((r) => setTimeout(r, 300));
  }
}

export async function runSitesiz(browser) {
  const results = [];
  const port = await freePort();
  const fake = fakePanel(port);
  await fake.listen();
  const adres = `http://127.0.0.1:${port}`;
  // Panel bağlantısı ortamdan (kurulumun yazdığı ayarlar dosyasını bekçi yeniden başlatınca okurdu): menü kartı bağlı
  const server = await startServer({
    jobs: true,
    env: { LAFMALIYET_URL: adres, LAFMALIYET_SYNC_SECRET: 'p'.repeat(40) },
    prepare: (dataDir) => writeFileSync(join(dataDir, 'kurulum-kodu.json'), JSON.stringify({ adres, kod: 'Sitesiz_kurulum-'.repeat(2) })),
  });
  const step = async (name, fn) => {
    try {
      await fn();
      results.push({ name, ok: true });
    } catch (e) {
      results.push({ name, ok: false, error: String(e?.message ?? e).split('\n')[0] });
    }
  };
  try {
    const api = apiClient(server.base);
    await api.loginAll();
    let boot;
    await step('kurulum yanıtı site: false: kasa menüsüz, tek Salon, karaokesiz, panel kipinde, fiş altında site adresi yok', async () => {
      boot = await until(
        async () => {
          const b = await api.call('patron', 'GET', '/bootstrap');
          return b.products.length === 0 && b.sections.length === 1 ? b : null;
        },
        20_000,
        `kurulum kodu panele verilmedi ya da tohum kalktı mı (panelin gördüğü: ${fake.seen.join(', ')})`,
      );
      if (boot.sections[0].name !== 'Salon') throw new Error(`bölüm: ${boot.sections[0].name}`);
      const masalar = boot.tables;
      if (masalar.length !== 8 || masalar.some((t) => t.kind !== 'masa')) throw new Error(`masalar: ${masalar.map((t) => `${t.name}/${t.kind}`).join(', ')}`);
      // Panel işletme adı vermedi: sitesiz şube franchise'tır, marka kalır (tasarım K-5, P-15)
      if (boot.settings.businessName !== "L'Affogato") throw new Error(`işletme adı: ${boot.settings.businessName}`);
      if (boot.branchName !== 'Kadıköy') throw new Error(`şube adı: ${boot.branchName}`);
      if (/laffogato/i.test(boot.settings.receiptFooter)) throw new Error(`fiş altı: ${boot.settings.receiptFooter}`);
      if (boot.integrations.laffogatoUrl) throw new Error('site adresi yazılmış');
      if (boot.integrations.menuKipi !== 'panel') throw new Error(`menünün kaynağı: ${boot.integrations.menuKipi}`);
    });

    await step(`bilgisayarda patron: ${EKRANLAR.join(', ')} ekranlarında ve Araçlar çekmecesinde site sözü yok; Online sekmesi, QR düğmeleri ve Online karosu yok`, async () => {
      // Masalar ekranı masaya serviste (kurulum self serviste açılır; taramadaki gibi)
      await api.call('patron', 'PUT', '/admin/settings', { serviceMode: 'masa' });
      const { context, page, problems } = await openContext(browser, 'bilgisayar', api.tokens.patron);
      const bulunan = [];
      try {
        for (const path of EKRANLAR) {
          await page.goto(server.base + path, { waitUntil: 'domcontentloaded' });
          await settle(page);
          await page.locator('main').first().waitFor({ timeout: 8000 });
          const text = await page.locator('main').first().innerText();
          for (const line of text.split('\n')) if (YASAK.test(line)) bulunan.push(`${path}: "${line.trim().slice(0, 120)}"`);
          await page.screenshot({ path: join(ROOT, `e2e/out/sitesiz-${path.replace(/\W+/g, '-').replace(/^-|-$/g, '')}.png`) });
          if (path === '/siparisler' && (await page.getByRole('tab', { name: /^Online/ }).count())) bulunan.push('/siparisler: Online sekmesi görünüyor');
          if (path === '/yonetim/masa-plani') {
            if (await page.getByRole('button', { name: /QR/ }).count()) bulunan.push('/yonetim/masa-plani: QR düğmesi görünüyor');
            const masa = boot?.tables.find((t) => t.kind === 'masa');
            if (masa) {
              await page.locator(`[data-table-id="${masa.id}"]`).click({ timeout: 5000 });
              await page.getByRole('heading', { name: masa.name, exact: true }).waitFor({ timeout: 5000 });
              const panel = await page.locator('main').first().innerText();
              for (const line of panel.split('\n')) if (YASAK.test(line)) bulunan.push(`${path} › ${masa.name}: "${line.trim().slice(0, 120)}"`);
              if (await page.getByRole('button', { name: 'QR üret', exact: true }).count()) bulunan.push('/yonetim/masa-plani: QR üret görünüyor');
              // Oda ücretinin yazılacağı gizli hizmet ürünü tohumla kalktı: masa odaya çevrilemez
              // (Playwright'ın isDisabled'ı etiketin içindeki seçeneği seçim kutusuna çevirir: özellik doğrudan okunur)
              if (!(await page.locator('option[value="oda"]').first().evaluate((o) => o.disabled))) bulunan.push('/yonetim/masa-plani: oda ürünü yokken masa odaya çevrilebiliyor');
            }
          }
          if ((path === '/yonetim/genel' || path === '/raporlar') && (await page.locator('main').first().getByText(/^Online( sipariş)?$/).count())) bulunan.push(`${path}: Online karosu görünüyor`);
        }
        // Araçlar çekmecesi (her ekranda aynı; sesli uyarıların ipucu site bağına göre)
        await page.goto(server.base + '/masalar', { waitUntil: 'domcontentloaded' });
        await settle(page);
        await page.getByRole('button', { name: /Araçlar/ }).filter({ visible: true }).first().click();
        const cekmece = page.getByRole('dialog', { name: 'Araçlar' });
        await cekmece.waitFor({ timeout: 5000 });
        await settle(page);
        for (const line of (await cekmece.innerText()).split('\n')) if (YASAK.test(line)) bulunan.push(`Araçlar: "${line.trim().slice(0, 120)}"`);
        await page.screenshot({ path: join(ROOT, 'e2e/out/sitesiz-araclar.png') });
        // Roller ve Bağlantı bilgileri: genel tarama yerine hedefli bakılır ("İndirim uygulama" yetkisi, Token ve Getir'in
        // "Uygulama kimliği" alanları sitenin sözü değil). Bağlantı yetkisinin adı ve site kartı site bağına göre
        await page.goto(server.base + '/yonetim/roller', { waitUntil: 'domcontentloaded' });
        await settle(page);
        await page.locator('main').first().getByText('Asil yönetim paneli bağlantısı').first().waitFor({ timeout: 8000 });
        if (/Site ve Asil yönetim paneli bağlantısı/.test(await page.locator('main').first().innerText())) bulunan.push('/yonetim/roller: site yetki adı görünüyor');
        await page.goto(server.base + '/yonetim/baglanti-bilgileri', { waitUntil: 'domcontentloaded' });
        await settle(page);
        await page.getByRole('heading', { name: 'Asil yönetim paneli', exact: true }).first().waitFor({ timeout: 8000 });
        if (await page.getByRole('heading', { name: 'Site', exact: true }).count()) bulunan.push('/yonetim/baglanti-bilgileri: Site kartı görünüyor');
        for (const line of (await page.locator('main').first().innerText()).split('\n')) if (/(^|[^\p{L}])(site|laffogato)/iu.test(line)) bulunan.push(`/yonetim/baglanti-bilgileri: "${line.trim().slice(0, 120)}"`);
        await page.screenshot({ path: join(ROOT, 'e2e/out/sitesiz-baglanti-bilgileri.png') });
      } finally {
        await context.close();
      }
      const hatalar = problems.filter((p) => p.startsWith('sayfa hatası'));
      if (bulunan.length || hatalar.length) throw new Error([...new Set(bulunan)].concat(hatalar).join(' | '));
    });

    await step("açılış ekranı (sayfanın ve React'in), sekme simgeleri ve manifest AsilPOS; işletmenin markası yok", async () => {
      const bulunan = await sitesizKimlik(browser, server.base, api.tokens.patron);
      if (bulunan.length) throw new Error(bulunan.join(' | '));
    });
    await step("giriş, ray, telefon şeridi, yönetim, Yardım, Araçlar, çağrı ekranı ve müşteri ekranı AsilPOS karosuyla ya da işletme adıyla; L'Af logosu yok (M-K3); köşe imzası girişte ve müşteri ekranında", async () => {
      const bulunan = await markaTaramasi(browser, server.base, api.tokens.patron, false);
      if (bulunan.length) throw new Error(bulunan.join(' | '));
    });
  } finally {
    await server.stop();
  }

  // Aynı kurulum Kenya mağaza profiliyle: panel işletme adı vermez, ad şubeninkidir (0.97.0)
  const magazaPort = await freePort();
  const magazaPanel = fakePanel(magazaPort, { sube: { id: 'ornek', ad: 'Ornek Magaza' }, profil: KE_MAGAZA });
  let magaza = null;
  try {
    await magazaPanel.listen();
    const magazaAdres = `http://127.0.0.1:${magazaPort}`;
    magaza = await startServer({
      jobs: true,
      env: { LAFMALIYET_URL: magazaAdres, LAFMALIYET_SYNC_SECRET: 'p'.repeat(40) },
      prepare: (dataDir) => writeFileSync(join(dataDir, 'kurulum-kodu.json'), JSON.stringify({ adres: magazaAdres, kod: 'Magaza_kurulumu-'.repeat(2) })),
    });
    // Oturumlar kurulumdan önce açılır (mağaza ön ayarı kafenin örnek hesaplarını kaldırır) ve iki adımda kullanılır
    const api = apiClient(magaza.base);
    await step('Kenya mağazası: ad şubeden gelir; giriş, satış, Araçlar, yönetim, çağrı ve müşteri ekranında kafenin adı, sloganı ve logosu yok (K1, K4)', async () => {
      await api.loginAll();
      await until(async () => (await api.call('patron', 'GET', '/bootstrap')).profil?.isTuru === 'perakende', 20_000, 'mağaza profili uygulanmadı');
      const ayar = await api.call('patron', 'GET', '/admin/settings');
      if (ayar.businessName !== 'Ornek Magaza' || !ayar.turetilen?.includes('businessName')) throw new Error(`işletme adı: ${ayar.businessName}`);
      // Eski sürümden gelen mağaza: kayıtta kafenin sloganı durur, açılışta bir kez boşalır; denetim kaydı da sloganı yazmaz
      await api.call('patron', 'PUT', '/admin/settings', { customerDisplay: { ...ayar.customerDisplay, welcomeSubtitle: 'Drink it. Eat the cup.' } });
      await magaza.restart();
      const denetim = await api.call('patron', 'GET', '/admin/audit?limit=100');
      if (!denetim.some((a) => a.message.startsWith('Müşteri ekranının alt yazısı boşaltıldı'))) throw new Error('slogan açılışta boşaltılmadı');
      const bulunan = await adTaramasi(browser, magaza.base, api.tokens.patron, 'Ornek Magaza');
      if (bulunan.length) throw new Error([...new Set(bulunan)].join(' | '));
    });
    await step('Kenya mağazası, 38 harfli ad: girişte ve müşteri ekranının her durumunda hiçbir şey köşe imzasına değmez, telefonda sipariş numarası okunur (K3)', async () => {
      const { customerDisplay } = await api.call('patron', 'GET', '/admin/settings');
      await api.call('patron', 'PUT', '/admin/settings', { businessName: UZUN_AD, customerDisplay: { ...customerDisplay, thanksTitle: 'Thank you for shopping with us, we hope to see you back soon', messages: [UZUN_DUYURU] } });
      // Teşekkür 15 saniye durur: durum her ölçümden önce yeniden gönderilir
      const siparis = { kind: 'order', label: 'Sale 1234', lines: [{ name: 'Pillow', size: null, qty: 1, options: '', total: 100 }], discount: 0, service: 0, total: 100, paid: 0, due: 100 };
      const bulunan = [];
      for (const boy of [...ALCAK, [1280, 800], [390, 844]]) {
        bulunan.push(...(await imzaOlcumu(browser, magaza.base, '/musteri-ekrani?ekran=olcu-bos', boy)));
        await api.call('kasa', 'PUT', '/display/olcu-siparis', siparis);
        await api.call('kasa', 'PUT', '/display/olcu-numara', { kind: 'thanks', total: 100, call: 'No 34' });
        bulunan.push(...(await imzaOlcumu(browser, magaza.base, '/musteri-ekrani?ekran=olcu-siparis', boy, '[data-siparis-no]')));
        bulunan.push(...(await imzaOlcumu(browser, magaza.base, '/musteri-ekrani?ekran=olcu-numara', boy, 'h1')));
      }
      // Karekod, en uzun başlık ve alt satır: 1000 px'ten alçak geniş ekran, kasa bilgisayarı, yatay ve kısa dikey telefon
      await api.call('patron', 'PUT', '/admin/settings', {
        businessName: 'Ornek Homeware and Furniture Store Ltd',
        customerDisplay: { ...customerDisplay, ...KAREKODLU },
      });
      for (const boy of [[1600, 900], [1600, 850], [1920, 1080], [1366, 768], [1280, 720], ...ALCAK, [800, 1280], [390, 844], [375, 553]]) {
        bulunan.push(...(await imzaOlcumu(browser, magaza.base, '/musteri-ekrani?ekran=olcu-karekod', boy)));
      }
      // Giriş canlı kipte (örnek PIN kutusu yokken) küçük kasa bilgisayarında kaydırmadan sığar
      await api.call('patron', 'PUT', '/admin/settings', { businessName: UZUN_AD, demoMode: false });
      for (const boy of [[1093, 614], [1280, 800], [390, 844]]) bulunan.push(...(await imzaOlcumu(browser, magaza.base, '/', boy)));
      if (bulunan.length) throw new Error([...new Set(bulunan)].join(' | '));
    });
  } catch (e) {
    results.push({ name: 'Kenya mağazası açılmadı', ok: false, error: String(e?.message ?? e).split('\n')[0] });
  } finally {
    await magaza?.stop();
    await magazaPanel.close();
  }

  // Karşılaştırma: siteye bağlı kasa (LAFFOGATO_URL; Tuzla ve Marina böyle) bugünkü gibi çizilir. Site adresi sahte
  // sunucudur (her uca 404): arka plan işleri kapalı, ekranlar site öğeleriyle açılır
  let siteli = null;
  try {
    siteli = await startServer({ env: { LAFFOGATO_URL: adres } });
    await step('siteli kasa: sayfa ve kimlik dosyaları kasa derlemesinin kendi dosyaları (bayt bayt), karo L\'Af', async () => {
      const bulunan = [];
      const kasa = readFileSync(join(ROOT, 'dist/web/index.html'), 'utf8');
      for (const p of ['/', '/masalar']) if ((await (await fetch(siteli.base + p)).text()) !== kasa) bulunan.push(`${p} dist/web/index.html değil`);
      if (karo(kasa).yol !== 2 || karo(kasa).nokta) bulunan.push("kasanın karosu L'Af değil");
      for (const f of KIMLIK) if (!(await bayt(`${siteli.base}/${f}`)).equals(readFileSync(join(ROOT, 'dist/web', f)))) bulunan.push(`/${f} kasanın dosyası değil`);
      if (bulunan.length) throw new Error(bulunan.join(' | '));
    });
    await step("siteli kasa: giriş, ray, telefon şeridi, yönetim, Yardım, Araçlar, çağrı ekranı ve müşteri ekranında L'Af logosu bugünkü gibi (M-K3); köşe imzası yalnız müşteri ekranında", async () => {
      const api = apiClient(siteli.base);
      await api.loginAll();
      const bulunan = await markaTaramasi(browser, siteli.base, api.tokens.patron, true);
      if (bulunan.length) throw new Error(bulunan.join(' | '));
    });
    await step('siteli kasa: 90 karakterlik duyuru ve uzun masa adlı teşekkür alçak ekranda köşe imzasına değmez (K3)', async () => {
      const api = apiClient(siteli.base);
      await api.loginAll();
      const { customerDisplay } = await api.call('patron', 'GET', '/admin/settings');
      await api.call('patron', 'PUT', '/admin/settings', { customerDisplay: { ...customerDisplay, messages: [UZUN_DUYURU] } });
      const bulunan = [];
      for (const boy of ALCAK) {
        await api.call('kasa', 'PUT', '/display/olcu-masa', { kind: 'thanks', total: 100, call: 'Masa WWWWWW' });
        for (const ekran of ['olcu-masa', 'olcu-bos']) bulunan.push(...(await imzaOlcumu(browser, siteli.base, `/musteri-ekrani?ekran=${ekran}`, boy)));
      }
      if (bulunan.length) throw new Error(bulunan.join(' | '));
    });
    await step('siteli kasa: Online sekmesi, Masa planı\'nda QR üretimi ve laffogato.net/masa adresi, Entegrasyon\'un site kartları, Genel bakış\'ın site satırları görünür', async () => {
      const api = apiClient(siteli.base);
      await api.loginAll();
      await api.call('patron', 'PUT', '/admin/settings', { serviceMode: 'masa' });
      const floor = await api.call('patron', 'GET', '/admin/floor');
      const table = floor.tables.find((x) => x.sectionId === floor.sections[0].id && x.active && x.kind === 'masa');
      if (!table) throw new Error('ilk bölümde masa yok');
      const { context, page, problems } = await openContext(browser, 'bilgisayar', api.tokens.patron);
      try {
        await page.goto(siteli.base + '/siparisler', { waitUntil: 'domcontentloaded' });
        await settle(page);
        await page.getByRole('tab', { name: /^Online/ }).first().waitFor({ timeout: 8000 });
        await page.goto(siteli.base + '/yonetim/masa-plani', { waitUntil: 'domcontentloaded' });
        await settle(page);
        await page.locator(`[data-table-id="${table.id}"]`).click({ timeout: 8000 });
        await page.getByRole('button', { name: 'QR üret', exact: true }).click();
        await page.getByRole('img', { name: `${table.name} QR kodu` }).waitFor({ timeout: 8000 });
        await page.getByText(/^https:\/\/laffogato\.net\/masa\/[0-9A-Z]{10}$/).waitFor({ timeout: 5000 });
        await page.getByText('Sitedeki masa adı').first().waitFor({ timeout: 5000 });
        await page.screenshot({ path: join(ROOT, 'e2e/out/siteli-masa-qr.png') });
        await page.goto(siteli.base + '/yonetim/entegrasyon', { waitUntil: 'domcontentloaded' });
        await settle(page);
        for (const title of ['Site · menü', 'Site · online siparişler ve Tükendi']) await page.getByText(title, { exact: true }).first().waitFor({ timeout: 8000 });
        await page.goto(siteli.base + '/yonetim/genel', { waitUntil: 'domcontentloaded' });
        await settle(page);
        await page.locator('main').first().getByText('Site menüsü', { exact: true }).waitFor({ timeout: 8000 });
      } finally {
        await context.close();
      }
      const hatalar = problems.filter((p) => p.startsWith('sayfa hatası'));
      if (hatalar.length) throw new Error(hatalar.join(' | '));
    });
  } catch (e) {
    results.push({ name: 'siteli kasa açılmadı', ok: false, error: String(e?.message ?? e).split('\n')[0] });
  } finally {
    await siteli?.stop();
    await fake.close();
  }
  return results;
}
