/**
 * Tarayıcı demosu (dist/web/demo, lafpos.vercel.app/demo): AsilPOS sunucusu sayfanın içinde çalışır. Derlenmiş
 * dosyalar Vercel'in yönlendirmeleriyle aynı statik sunucudan açılır. PIN ekranı yok; tarama (telefon, tablet,
 * bilgisayar, koyu), akışlar ve iki sekme. Site görselleri ağa çıkmaz, boş görselle yanıtlanır. Mağaza çeşidi (KP-25a):
 * şeritten seçilir, İngilizce açılır; okutup satış, bugünün fişinin iadesi ve gün sonu; kafeye dönünce kafe verisi yerinde.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize } from 'node:path';
import { ornekLogo, overflowReport, ROOT, settle, smallTargets, VIEWPORTS } from './lib.mjs';

const WEB = join(ROOT, 'dist/web');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2' };
/** 1×1 saydam PNG: laffogato.net görselleri yerine */
const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

/**
 * Demo her denetimde yeniden derlenir (kasa derlemesi `npm run build` onu silmiş olabilir, eski kalmış da olabilir).
 * vercel.json'daki gibi sunulur: dosya varsa o; /demo altında olmayan derleme dosyası 404 (yeni sürümde eski sekme
 * yenilensin), diğerleri demo sayfası; gerisi kasa sayfası.
 */
export async function startStatic() {
  if (!existsSync(join(WEB, 'index.html'))) throw new Error('Önce arayüzü derleyin: npm run build');
  execFileSync(process.execPath, [join(ROOT, 'node_modules/vite/bin/vite.js'), 'build', '--mode', 'demo', '--logLevel', 'warn'], { cwd: ROOT, stdio: 'inherit' });
  const server = createServer((req, res) => {
    const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '');
    let file = join(WEB, path);
    if (!existsSync(file) || statSync(file).isDirectory()) {
      if (path.startsWith('/demo/assets/')) {
        res.writeHead(404).end();
        return;
      }
      file = join(WEB, path.startsWith('/demo') ? 'demo/index.html' : 'index.html');
    }
    res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' });
    res.end(readFileSync(file));
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  return { base: `http://127.0.0.1:${server.address().port}`, stop: () => new Promise((ok) => server.close(ok)) };
}

async function openDemo(browser, viewport, role = 'patron') {
  const context = await browser.newContext({ ...VIEWPORTS[viewport], locale: 'tr-TR', timezoneId: 'Europe/Istanbul', reducedMotion: 'reduce' });
  await context.route(/^https:\/\/laffogato\.net\//, (r) => r.fulfill({ status: 200, contentType: 'image/png', body: PIXEL }));
  await context.addInitScript((r) => localStorage.setItem('asilpos.demo.rol', r), role);
  const problems = [];
  const watch = (page) => {
    page.on('console', (m) => m.type() === 'error' && problems.push(`konsol: ${m.text().slice(0, 200)}`));
    page.on('pageerror', (e) => problems.push(`sayfa hatası: ${e.message.slice(0, 200)}`));
    page.on('response', (r) => r.status() >= 400 && problems.push(`istek ${r.status()}: ${new URL(r.url()).pathname}`));
  };
  const page = await context.newPage();
  watch(page);
  return { context, page, problems, watch };
}

/** Demo açılana dek bekler (açılış ekranı "Demo kasa hazırlanıyor"): ilk açılışta sql.js yüklenir, kurulum ve örnek gün işlenir */
async function ready(page) {
  await page.locator('#acilis').waitFor({ state: 'detached', timeout: 20_000 });
  await settle(page);
  // Açılamayan demonun ekranı da düzgün çizilir: taraması "sorun yok" demesin
  if (await page.getByText('Demo açılamadı', { exact: true }).count()) throw new Error('demo açılamadı (nedeni sayfanın konsolunda)');
}

/** Demo self serviste açılır: satış ekranı (menü), bar, çağrı ve müşteri ekranı; masa planı şeritten açılan sürümde */
const SWEEP = {
  patron: ['/satis', '/masalar', '/patron', '/kasa', '/raporlar', '/siparisler', '/mutfak', '/cagri', '/yonetim', '/musteri-ekrani', '/giris'],
  garson: ['/satis'],
};

function assert(cond, message) {
  if (!cond) throw new Error(message);
}

async function sweep(base, browser) {
  const failures = [];
  let pages = 0;
  for (const viewport of Object.keys(VIEWPORTS)) {
    for (const [role, routes] of Object.entries(SWEEP)) {
      if (viewport.startsWith('koyu') && role !== 'patron') continue;
      const { context, page, problems } = await openDemo(browser, viewport, role);
      await page.goto(`${base}/demo/`, { waitUntil: 'domcontentloaded' });
      await ready(page);
      for (const route of routes) {
        problems.length = 0;
        // Yönlendirici içinden: tam sayfa yüklemesi demoyu her ekranda yeniden açardı
        await page.evaluate((to) => {
          history.pushState(null, '', to);
          dispatchEvent(new PopStateEvent('popstate'));
        }, `/demo${route}`);
        await settle(page);
        const where = `demo · ${viewport} · ${role} · ${route}`;
        if (route === '/giris') {
          // Çıkıştan sonra PIN değil rol seçimi
          if ((await page.getByText('Kimle devam edelim?').count()) === 0 && (await page.getByText("PIN kodunuzu girin").count()) > 0) problems.push('PIN ekranı göründü');
        }
        const overflow = await overflowReport(page);
        if (overflow.page > 1) problems.push(`sayfa ${overflow.page} px yatay taşıyor`);
        for (const o of overflow.items) problems.push(`${o.kind ?? 'taşan öğe'}: ${o.text} (sol ${o.left}, sağ ${o.right})`);
        if (VIEWPORTS[viewport].hasTouch) {
          const small = await smallTargets(page);
          if (small.length) problems.push(`44 px altı ${small.length} hedef: ${small.slice(0, 6).join(', ')}`);
        }
        await page.screenshot({ path: join(ROOT, 'e2e/out', `demo-${viewport}-${role}-${route.slice(1) || 'kok'}.png`) });
        pages++;
        for (const p of problems) failures.push(`${where}: ${p}`);
      }
      await context.close();
    }
  }
  return { failures, pages };
}

async function flow(browser, base, fn) {
  const { context, page, problems, watch } = await openDemo(browser, 'bilgisayar');
  try {
    await page.goto(`${base}/demo/`, { waitUntil: 'domcontentloaded' });
    await ready(page);
    await fn(page, context, watch);
    assert(problems.length === 0, problems.join(' | '));
  } catch (e) {
    await page.screenshot({ path: join(ROOT, 'e2e/out/hata-demo.png') }).catch(() => null);
    throw e;
  } finally {
    await context.close();
  }
}

/** Sayfanın içindeki sunucuya istek (demo oturumuyla) */
const api = (page, method, path, body) =>
  page.evaluate(
    async ([m, p, b]) => {
      const res = await fetch(`/api${p}`, { method: m, headers: { 'content-type': 'application/json', authorization: `Bearer ${localStorage.getItem('asilpos.demo.token')}` }, body: b === undefined ? undefined : JSON.stringify(b) });
      return res.json();
    },
    [method, path, body],
  );

export async function runDemo(browser) {
  const server = await startStatic();
  const results = [];
  try {
    const { failures, pages } = await sweep(server.base, browser);
    for (const f of failures) console.log(`  HATA   ${f}`);
    console.log(`Demo taraması: ${pages} ekran, ${failures.length} sorun`);
    if (failures.length) results.push({ name: 'Demo taraması', ok: false, error: `${failures.length} sorun` });

    const flows = [
      [
        'Demo PIN sormadan self servis satış ekranında açılır: menü var, masa planı yok',
        async (page) => {
          assert(/^\/demo\/adisyon\//.test(new URL(page.url()).pathname), `açılış adresi: ${page.url()}`);
          assert((await page.getByText('PIN kodunuzu girin').count()) === 0, 'PIN ekranı göründü');
          await page.getByPlaceholder('Ürün ara').waitFor();
          assert((await page.getByRole('link', { name: 'Masalar', exact: true }).count()) === 0, 'self serviste Masalar menüde');
          const boot = await api(page, 'GET', '/bootstrap');
          assert(boot.day?.zNo === 1 && boot.settings.serviceMode === 'self', `gün ya da mod: ${boot.day?.zNo} ${boot.settings.serviceMode}`);
        },
      ],
      [
        'Demo: tezgâhta ürün ekler, önce öder; numara çağrı ekranında; yenileyince veri kalır',
        async (page) => {
          const boot = await api(page, 'GET', '/bootstrap');
          const simple = boot.products.find((p) => p.active && !p.hidden && p.priceL == null && p.optionGroupIds.length === 0 && !p.isService);
          const orderId = new URL(page.url()).pathname.split('/').pop();
          await page.getByPlaceholder('Ürün ara').fill(simple.name);
          await page.getByRole('button', { name: new RegExp(`^${simple.shortName || simple.name}`) }).first().click();
          await page.getByRole('button', { name: /^Öde · / }).click();
          await page.getByRole('button', { name: 'Nakit', exact: true }).click();
          await page.getByRole('button', { name: 'Tam', exact: true }).click();
          await page.getByRole('button', { name: /Nakit al$/ }).click();
          await page.getByRole('heading', { name: 'Adisyon kapandı' }).waitFor({ timeout: 8000 });
          // Bekleme yok: yazan istek yanıtını kayıt bittikten sonra alır
          await page.reload({ waitUntil: 'domcontentloaded' });
          await ready(page);
          const order = await api(page, 'GET', `/orders/${orderId}`);
          assert(order.status === 'kapali' && order.items[0]?.productId === simple.id, `yenileyince adisyon: ${order.status}`);
          const board = await api(page, 'GET', '/public/board');
          assert([...board.preparing, ...board.ready].some((e) => e.id === orderId), 'numara çağrı ekranında yok');
        },
      ],
      [
        'Demo: Türk kahvesinin Büyük düğmesi şekeri sorar, seçilene kadar Ekle kapalı; Sade seçilince hesapta Sade',
        async (page) => {
          await page.getByPlaceholder('Ürün ara').fill('Türk Kahvesi');
          await page.getByRole('button', { name: /^Büyük / }).first().click();
          const modal = page.getByRole('dialog', { name: 'Türk Kahvesi' });
          await modal.waitFor({ timeout: 8000 });
          assert(await modal.getByRole('button', { name: /^Ekle/ }).isDisabled(), 'şeker seçilmeden Ekle açık');
          await modal.getByRole('button', { name: 'Sade', exact: true }).click();
          await modal.getByRole('button', { name: /^Ekle/ }).click();
          await modal.waitFor({ state: 'detached' });
          // Bilgisayarda hesap kartı yanda: gönderilmemiş satır seçtiği şekerle
          await page.getByText('Sade', { exact: true }).first().waitFor({ timeout: 8000 });
        },
      ],
      [
        'Demo: garsona geçer; indirim PIN yerine "Müdür onaylasın" ile',
        async (page) => {
          await page.getByLabel('Demo rolü').selectOption('garson');
          await page.waitForFunction(() => document.body.innerText.includes('GA'));
          const boot = await api(page, 'GET', '/bootstrap');
          const latte = boot.products.find((p) => p.name === 'Latte');
          const o = await api(page, 'POST', '/orders', { type: 'tezgah' });
          await api(page, 'POST', `/orders/${o.id}/items`, { items: [{ productId: latte.id, size: 'M', qty: 2 }] });
          await page.evaluate((to) => {
            history.pushState(null, '', to);
            dispatchEvent(new PopStateEvent('popstate'));
          }, `/demo/adisyon/${o.id}`);
          await settle(page);
          await page.getByRole('button', { name: 'İşlemler' }).click();
          await page.getByRole('button', { name: /^Adisyon indirimi/ }).click();
          // Hazır neden (Öğrenci %15) yüzdeyi kendisi yazar
          await page.getByRole('button', { name: 'Öğrenci %15', exact: true }).click();
          await page.getByRole('button', { name: 'Uygula', exact: true }).click();
          const approve = page.getByRole('button', { name: 'Müdür onaylasın' });
          await approve.waitFor({ timeout: 8000 });
          assert((await page.getByLabel('PIN').count()) === 0, 'onay penceresinde PIN alanı var');
          await approve.click();
          await page.getByText('İndirim uygulandı').waitFor({ timeout: 8000 });
          const after = await api(page, 'GET', `/orders/${o.id}`);
          assert(after.totals.orderDiscount > 0, 'indirim uygulanmadı');
        },
      ],
      [
        "Demo: işletme logosu Yönetim'den yüklenir, müşteri ekranında görünür, kaldırılınca bugünkü karşılamaya döner",
        async (page) => {
          const git = async (yol) => {
            await page.evaluate((to) => {
              history.pushState(null, '', to);
              dispatchEvent(new PopStateEvent('popstate'));
            }, `/demo${yol}`);
            await settle(page);
          };
          await git('/yonetim/musteri-ekrani');
          await page.getByRole('button', { name: 'Logo yükle', exact: true }).waitFor({ timeout: 8000 });
          await page.locator('[data-logo-dosyasi]').setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: await ornekLogo(page, 'genis') });
          await page.locator('[data-logo-onizleme="gece"] [data-isletme-logosu] img').waitFor({ timeout: 10_000 });
          await git('/musteri-ekrani');
          await page.locator('[data-isletme-logosu] img').first().waitFor({ timeout: 8000 });
          await page.screenshot({ path: join(ROOT, 'e2e/out/demo-logo.png') });
          await git('/yonetim/musteri-ekrani');
          await page.getByRole('button', { name: 'Logoyu kaldır', exact: true }).click();
          await page.getByRole('button', { name: 'Logo yükle', exact: true }).waitFor({ timeout: 8000 });
          await git('/musteri-ekrani');
          await page.locator('[data-asilpos-imza]').waitFor({ timeout: 8000 });
          assert((await page.locator('[data-isletme-logosu]').count()) === 0, 'kaldırılan logo duruyor');
        },
      ],
      [
        'Demo: ikinci sekme sunucuyu paylaşır; yazılan diğerinde canlı görünür',
        async (page, context, watch) => {
          await page.evaluate(() => {
            history.pushState(null, '', '/demo/siparisler');
            dispatchEvent(new PopStateEvent('popstate'));
          });
          await settle(page);
          const other = await context.newPage();
          watch(other);
          await other.goto(`${server.base}/demo/siparisler`, { waitUntil: 'domcontentloaded' });
          await ready(other);
          const boot = await api(other, 'GET', '/bootstrap');
          const latte = boot.products.find((p) => p.name === 'Latte');
          const o = await api(other, 'POST', '/orders', { type: 'tezgah' });
          await api(other, 'POST', `/orders/${o.id}/items`, { items: [{ productId: latte.id, size: 'M', qty: 1 }] });
          // Kart numarayla: self modlarda çağrı numarası ("No 34"), öteki modlarda "#34"
          await page.waitForFunction((no) => document.body.innerText.includes(`#${no}`) || document.body.innerText.includes(`No ${no}`), o.no, { timeout: 8000 });
          const locks = await page.evaluate(() => navigator.locks.query());
          assert(locks.held.length === 1 && locks.pending.length === 1, `kilit: ${JSON.stringify(locks)}`);
        },
      ],
      [
        'Demo: şeritten masaya servise geçer ve geri döner; platform siparişi gelir, şeritten kabul edilir',
        async (page) => {
          await page.getByLabel('Servis modu').selectOption('masa');
          await page.waitForURL(/\/demo\/masalar$/, { timeout: 8000 });
          await page.getByRole('link', { name: 'Masalar', exact: true }).first().waitFor();
          await page.getByRole('button', { name: 'Platform siparişi gönder' }).click();
          await page.getByRole('button', { name: /onay bekliyor/ }).click();
          const dialog = page.getByRole('dialog', { name: 'Onay bekleyen platform siparişleri' });
          await dialog.getByRole('button', { name: /^Kabul et · \d+ dk$/ }).first().click();
          await page.getByText(/kabul edildi/).first().waitFor({ timeout: 8000 });
          const accepted = (await api(page, 'GET', '/platforms')).orders.filter((o) => o.status === 'kabul');
          assert(accepted.length >= 2, `kabul edilen platform siparişi: ${accepted.length}`);
          await page.getByLabel('Servis modu').selectOption('self');
          await page.waitForURL(/\/demo\/adisyon\//, { timeout: 8000 });
        },
      ],
      [
        'Demo: sıfırla ilk güne döner',
        async (page) => {
          const extra = await api(page, 'POST', '/orders', { type: 'tezgah' });
          assert(extra.id, 'adisyon açılmadı');
          await page.getByRole('button', { name: 'Demoyu sıfırla' }).click();
          await page.getByRole('dialog', { name: 'Demoyu sıfırla' }).getByRole('button', { name: 'Sıfırla', exact: true }).click();
          await page.waitForEvent('load');
          await ready(page);
          const gone = await api(page, 'GET', `/orders/${extra.id}`);
          assert(gone.code === 'not_found', `sıfırlamadan sonra adisyon duruyor: ${JSON.stringify(gone).slice(0, 80)}`);
          const boot = await api(page, 'GET', '/bootstrap');
          assert(boot.day?.zNo === 1 && boot.settings.serviceMode === 'self', 'ilk gün değil');
        },
      ],
      [
        'Demo: şeritten mağaza çeşidine geçer; İngilizce mağazada okutup nakitle satar, satışı iade eder, gün sonunu açar ve günü kapatır; kafeye dönünce kafe verisi yerinde',
        async (page) => {
          const kafeSatisi = await api(page, 'POST', '/orders', { type: 'tezgah' });
          await page.getByLabel('Demo çeşidi').selectOption('magaza');
          await page.waitForEvent('load');
          await ready(page);
          const boot = await api(page, 'GET', '/bootstrap');
          assert(boot.profil?.isTuru === 'perakende' && boot.profil?.paraBirimi === 'KES' && boot.day?.zNo === 1, `mağaza açılmadı: ${JSON.stringify(boot.profil)} ${boot.day?.zNo}`);
          assert((await page.evaluate(() => document.documentElement.lang)) === 'en', 'sayfanın dili İngilizce değil');
          assert((await page.getByLabel('Demo type').inputValue()) === 'magaza', 'şeridin çeşidi mağaza değil');
          assert((await page.getByLabel('Service mode').count()) === 0, 'mağazada servis modu seçimi var');
          // Satış: okuyucuyla (hızlı tuşlar ve Enter), nakit tam tutar
          await page.evaluate(() => {
            history.pushState(null, '', '/demo/satis');
            dispatchEvent(new PopStateEvent('popstate'));
          });
          await settle(page);
          await page.getByRole('button', { name: 'Take payment', exact: true }).first().waitFor({ timeout: 8000 });
          await page.keyboard.type('2001234500012', { delay: 5 });
          await page.keyboard.press('Enter');
          // Ekran boyutun "x"ini "×" yazar
          await page.getByText(/^Cotton Pillow 50.70$/).first().waitFor({ timeout: 8000 });
          await page.getByRole('button', { name: 'Take payment', exact: true }).first().click();
          const odeme = page.getByRole('dialog', { name: /^Payment · / });
          await odeme.waitFor({ timeout: 8000 });
          await odeme.getByRole('button', { name: 'Cash', exact: true }).click();
          await odeme.getByRole('button', { name: 'Exact', exact: true }).click();
          await odeme.getByRole('button', { name: /^Take KES [\d,]+ · Cash$/ }).click();
          await page.getByRole('dialog').getByText('Sale closed', { exact: true }).waitFor({ timeout: 8000 });
          const son = (await api(page, 'GET', '/history/orders?limit=1')).rows[0];
          const satis = await api(page, 'GET', `/orders/${son?.id}`);
          assert(satis?.status === 'kapali' && satis.total === 189_000, `satış kapanmadı: ${JSON.stringify(satis).slice(0, 120)}`);
          // İade: İade ekranında bugünün fişleri, Siparişler'de satırın iadesi (patron onaysız)
          await page.evaluate(() => {
            history.pushState(null, '', '/demo/iade');
            dispatchEvent(new PopStateEvent('popstate'));
          });
          await settle(page);
          await page.getByRole('textbox', { name: 'Receipt no. or transaction code' }).fill(String(satis.no), { timeout: 8000 });
          await page.getByRole('button', { name: 'Search', exact: true }).click();
          await page.locator('[data-iade-bugun]').getByRole('link', { name: new RegExp(`^Receipt #${satis.no} `) }).click({ timeout: 8000 });
          const detay = page.getByRole('dialog', { name: `No ${satis.no}` });
          await detay.getByRole('button', { name: 'Return items', exact: true }).click({ timeout: 8000 });
          const iade = page.getByRole('dialog', { name: 'Return items' });
          await iade.getByRole('button', { name: /^One more Cotton Pillow 50.70$/ }).click({ timeout: 5000 });
          await iade.getByRole('textbox', { name: 'Return reason' }).fill('Customer changed mind');
          const once = await api(page, 'GET', '/cash/day');
          await iade.getByRole('button', { name: /^Refund / }).click();
          await page.getByText(/^\D*[\d,]+ refunded/).first().waitFor({ timeout: 8000 });
          const sonra = await api(page, 'GET', '/cash/day');
          assert(sonra.summary.expectedCash === once.summary.expectedCash - 189_000, `iade beklenen nakdi düşürmedi: ${once.summary.expectedCash} → ${sonra.summary.expectedCash}`);
          // Gün sonu: Kasa'dan penceresi İngilizce açılır; gün sayılan nakitle kapanır
          await page.evaluate(() => {
            history.pushState(null, '', '/demo/kasa');
            dispatchEvent(new PopStateEvent('popstate'));
          });
          await settle(page);
          await page.getByRole('button', { name: 'End of day (Z)', exact: true }).first().click({ timeout: 8000 });
          const gunSonu = page.getByRole('dialog', { name: 'End of day · Z 1' });
          await gunSonu.getByRole('heading', { name: 'Count the till', exact: true }).waitFor({ timeout: 8000 });
          await page.keyboard.press('Escape');
          await gunSonu.waitFor({ state: 'detached', timeout: 5000 });
          const kapanis = await api(page, 'POST', '/cash/day/close', { countedCash: sonra.summary.expectedCash });
          assert(kapanis.day?.zNo === 1 && kapanis.day.closedAt, `gün kapanmadı: ${JSON.stringify(kapanis).slice(0, 160)}`);
          assert(!(await api(page, 'GET', '/bootstrap')).day, 'gün kapandıktan sonra açılış verisinde açık gün var');
          // Kafeye dönüş: kafenin kaydı silinmedi
          await page.getByLabel('Demo type').selectOption('kafe');
          await page.waitForEvent('load');
          await ready(page);
          const kafe = await api(page, 'GET', '/bootstrap');
          assert(!kafe.profil && kafe.settings.serviceMode === 'self', 'kafe çeşidi açılmadı');
          const geri = await api(page, 'GET', `/orders/${kafeSatisi.id}`);
          assert(geri.id === kafeSatisi.id, 'kafeye dönünce kafenin satışı yok');
          assert((await page.evaluate(() => document.documentElement.lang)) === 'tr', 'kafe Türkçe açılmadı');
        },
      ],
    ];
    for (const [name, fn] of flows) {
      try {
        await flow(browser, server.base, fn);
        results.push({ name, ok: true });
      } catch (e) {
        results.push({ name, ok: false, error: e.message.split('\n')[0] });
      }
    }
  } finally {
    await server.stop();
  }
  return results;
}
