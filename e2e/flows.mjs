/**
 * Uçtan uca akışlar: gerçek tarayıcıda (telefon, tablet, bilgisayar boyutunda), gerçek sunucuya karşı.
 * Her akış kendi bağlamını açar, sonucu API'den doğrular ve tarayıcıda konsol ya da ağ hatası bırakmaz.
 */
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { launchBrowser, okut, openContext, overflowReport, PINS, ROOT, settle, smallTargets } from './lib.mjs';

mkdirSync(`${ROOT}/e2e/out`, { recursive: true });

function assert(cond, message) {
  if (!cond) throw new Error(message);
}

/**
 * Tarayıcı bağlamını açar, akışı çalıştırır, konsol ve ağ hatası varsa akışı düşürür. `allow`: akışın bilerek
 * ürettiği hatalar (yetkili onayı isteyen ilk istek 403 `approval_required` döner, PIN'le tekrarlanır).
 */
async function withPage(ctx, viewport, role, fn, allow = []) {
  const { context, page, problems } = await openContext(ctx.browser, viewport, role ? ctx.api.tokens[role] : null);
  try {
    await fn(page).catch(async (e) => {
      // Düşen akışın son hâli: e2e/out/hata-<boyut>-<rol>.png
      await page.screenshot({ path: `${ROOT}/e2e/out/hata-${viewport}-${role ?? 'giris'}.png` }).catch(() => null);
      throw e;
    });
    const real = problems.filter((p) => ![/istek 4\d\d: GET \/api\/auth\/me/, ...allow].some((re) => re.test(p)));
    assert(real.length === 0, real.join(' | '));
  } finally {
    await context.close();
  }
}

const go = async (ctx, page, path) => {
  await page.goto(ctx.server.base + path, { waitUntil: 'domcontentloaded' });
  await settle(page);
};

export async function runFlows(ctx) {
  const { api, seed } = ctx;
  const simple = seed.boot.products.find((p) => p.active && !p.hidden && p.priceL == null && p.optionGroupIds.length === 0 && !p.isService);
  /** Ürünün fişinin düştüğü istasyon (ürünün ya da kategorisinin); yoksa bara gitmez */
  const stationOf = (p) => p.stationId ?? seed.boot.categories.find((c) => c.id === p.categoryId)?.stationId ?? null;
  /** Bara gitmeyen, seçeneksiz tek boy ürün (etkinlik ücreti gibi) */
  const noBar = seed.boot.products.find((p) => p.active && !p.hidden && p.priceL == null && p.optionGroupIds.length === 0 && !stationOf(p));
  /**
   * Müşteri ekranının `after`'dan sonra yazılmış teşekkür durumu (ödeme penceresi kapanırken gönderir; istek
   * beklenmez, birkaç kez okunur)
   */
  const thanksOn = async (code, after = 0) => {
    for (let i = 0; i < 50; i++) {
      const s = await api.call('', 'GET', `/public/display/${code}`);
      if (s.kind === 'thanks' && s.at > after) return s;
      await new Promise((r) => setTimeout(r, 100));
    }
    return null;
  };

  const flows = [
    [
      // Sahibin zorunlu testi (22 Kas 2026): masada sepet açıkken "Şimdi güncelle". Kasa yeni sürümle yeniden açılınca
      // (sağlık ucu yeni derleme numarası döner, canlı bağlantı kopup geri gelir) ekran kendiliğinden yenilenir; aynı
      // masanın adisyonu ve gönderilmemiş sepet yerinde durur (src/lib/buildWatch.ts)
      'Şimdi güncelle: kasa yeni sürümle açılınca aynı masa ve aynı sepetle devam eder',
      () =>
        withPage(
          ctx,
          'telefon',
          'garson',
          async (page) => {
            // Kasanın yeniden açılması taklit edilir: ilk canlı akış "kasa kapanana" dek tutulur, sonra biter (bağlantı
            // kopar); ekran yeniden bağlanınca sağlık ucu yeni derleme numarasını döner
            let closeServer;
            const serverUp = new Promise((r) => (closeServer = r));
            let streams = 0;
            await page.route('**/api/events', async (route) => {
              streams += 1;
              if (streams > 1) return route.continue();
              await serverUp;
              await route.fulfill({ status: 200, contentType: 'text/event-stream', body: ': kasa kapandi\n\n' });
            });
            let checks = 0;
            await page.route('**/api/health', (route) => {
              checks += 1;
              return checks === 1 ? route.continue() : route.fulfill({ json: { ok: true, time: Date.now(), build: 1795400000 } });
            });
            await go(ctx, page, `/adisyon/${seed.s1.id}`);
            await page.getByPlaceholder('Ürün ara').fill(simple.name);
            const tile = page.getByRole('button', { name: new RegExp(`^${simple.shortName || simple.name}`) }).first();
            await tile.click();
            await tile.click();
            await page.getByRole('button', { name: 'Bara gönder (2)', exact: true }).waitFor();
            const reloaded = page.waitForEvent('load', { timeout: 40_000 });
            closeServer();
            await reloaded;
            await settle(page);
            assert(new URL(page.url()).pathname === `/adisyon/${seed.s1.id}`, `aynı masanın adisyonu açılmadı: ${page.url()}`);
            await page.getByRole('button', { name: 'Bara gönder (2)', exact: true }).waitFor({ timeout: 8000 });
            await page.getByText('Yeni sürüm kuruldu').first().waitFor({ timeout: 8000 });
          },
          // Bağlantı bilerek kesildi: o sıradaki konsol ve istek hataları beklenir
          [/konsol:/, /istek/],
        ),
    ],
    [
      // 27 Kas 2026: otomatik güncellemeden sonra sahip kasayı ilk açtığında eski sürüm (eski yeşil kenar çubuğu)
      // görünüyordu, elle yenileyince düzeliyordu. Sunucu kökü (kasa penceresinin adresi) önbellek başlığı olmadan, yalnız
      // Last-Modified ile veriyordu; Chrome böyle yanıtı sezgisel olarak sunucuya sormadan önbellekten açar (kiosk
      // penceresi de: --app= adresi sıradan bir açılıştır). Gerçek Chrome önbelleğiyle denenir: ne yeni açılış ne geri
      // geliş arayüz sayfasını önbellekten açar (server/app.ts arayuzOnbellegi)
      'Güncellemeden sonra ilk açılış: kasa penceresi arayüz sayfasını önbellekten açmaz (yeni açılış ve geri geliş)',
      () =>
        withPage(ctx, 'dokunmatik-pc', 'kasa', async (page) => {
          const cdp = await page.context().newCDPSession(page);
          await cdp.send('Network.enable');
          const docs = [];
          const lower = (h) => Object.fromEntries(Object.entries(h ?? {}).map(([k, v]) => [k.toLowerCase(), v]));
          cdp.on('Network.responseReceived', (e) => {
            if (e.type !== 'Document' || new URL(e.response.url).pathname.startsWith('/api/')) return;
            docs.push({ path: new URL(e.response.url).pathname, cache: !!(e.response.fromDiskCache || e.response.fromMemoryCache || e.response.fromServiceWorker), cc: lower(e.response.headers)['cache-control'] ?? null });
          });
          await go(ctx, page, '/');
          // Başka bir adrese (aynı kaynak: oturum betiği orada da çalışır) gidip kasa yeniden açılır
          await page.goto(ctx.server.base + '/api/health');
          await go(ctx, page, '/');
          // Geri geliş (tarayıcının saklı sayfası; oturum geri yüklemesi de böyle açar)
          await page.goto(ctx.server.base + '/api/health');
          await page.goBack({ waitUntil: 'domcontentloaded' });
          await settle(page);
          assert(docs.length === 3, `üç açılış bekleniyordu: ${JSON.stringify(docs)}`);
          assert(docs.every((d) => d.cc === 'no-store'), `arayüz sayfasının önbellek başlığı: ${JSON.stringify(docs)}`);
          assert(docs.every((d) => !d.cache), `arayüz sayfası önbellekten geldi (güncellemeden sonra eski sürüm görünür): ${JSON.stringify(docs)}`);
          // Adında içerik özeti olan derleme dosyası kalıcı önbellekte
          const js = await page.evaluate(() => document.querySelector('script[type="module"][src]')?.getAttribute('src'));
          assert(js?.startsWith('/assets/'), `ana betik: ${js}`);
          const res = await page.request.get(ctx.server.base + js);
          assert(res.headers()['cache-control'] === 'public, max-age=31536000, immutable', `derleme dosyasının başlığı: ${res.headers()['cache-control']}`);
        }),
    ],
    [
      // Aynı olayın öbür yolu: sayfa eski derlemeden açıldıysa (önbellek ya da güncellemeden hemen önce eski sunucudan)
      // ilk derleme sorusu yeni sunucuya gidiyor, eski sayfa yeni derlemeyi "bu sürüm" sanıp hiç yenilenmiyordu. Artık
      // sayfa kendi ana betiğini sunucunun index.html'iyle karşılaştırır (src/lib/buildWatch.ts): başka bir derleme
      // gösteriyorsa sayfa bir kez yenilenir, aynı ekranla ve "Yeni sürüm kuruldu" ile; yenilemeden sonra da eskiyse
      // (ara önbellek) döngüye girmez
      'Eski sürümle açılan sayfa bir kez kendiliğinden yenilenir, aynı ekranla; döngüye girmez',
      () =>
        withPage(ctx, 'dokunmatik-pc', 'kasa', async (page) => {
          // Sunucunun verdiği index.html (sayfanın fetch('/') denetimi) başka bir derlemeyi gösterir: sayfa "eski"
          await page.route(
            (url) => url.pathname === '/',
            async (route) => {
              if (route.request().resourceType() !== 'fetch') return route.continue();
              const res = await route.fetch();
              const html = (await res.text()).replace(/(<script[^>]+type="module"[^>]+src=")[^"]+"/, '$1/assets/index-YeniSurum.js"');
              return route.fulfill({ response: res, body: html });
            },
          );
          let loads = 0;
          page.on('load', () => (loads += 1));
          await go(ctx, page, '/kasa');
          const until = async (ok, ms, what) => {
            const end = Date.now() + ms;
            while (!ok()) {
              assert(Date.now() < end, what);
              await page.waitForTimeout(100);
            }
          };
          await until(() => loads >= 2, 15_000, `eski sayfa yenilenmedi (açılış ${loads})`);
          await settle(page);
          await page.getByText('Yeni sürüm kuruldu').first().waitFor({ timeout: 8000 });
          assert(new URL(page.url()).pathname === '/kasa', `aynı ekran açılmadı: ${page.url()}`);
          // Yenilemeden sonra da "eski" (ara önbellek): ekrana dönüşte ve canlı bağlantıda ikinci kez yenilenmez
          await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
          await page.waitForTimeout(4000);
          assert(loads === 2, `sayfa döngüye girdi: ${loads} açılış`);
        }),
    ],
    [
      // Sabahki sıra: kasa açılır, sayfa eski sunucudan gelir (giriş ekranı); güncelleme iki dakika sonra kurulur. Giriş
      // ekranında canlı bağlantı yok: sayfa dakikada bir sunucunun index.html'ine bakar ve girişi beklemeden yeni sürüme
      // geçer (oturum yok: "Yeni sürüm kuruldu" denmez). Saat sayfada ileri alınır (dakikalık denetim)
      'Giriş ekranı güncellemeden sonra kendiliğinden yeni sürüme geçer (girişi beklemeden)',
      () =>
        withPage(ctx, 'dokunmatik-pc', null, async (page) => {
          let guncellendi = false;
          await page.route(
            (url) => url.pathname === '/',
            async (route) => {
              if (!guncellendi || route.request().resourceType() !== 'fetch') return route.continue();
              const res = await route.fetch();
              const html = (await res.text()).replace(/(<script[^>]+type="module"[^>]+src=")[^"]+"/, '$1/assets/index-YeniSurum.js"');
              return route.fulfill({ response: res, body: html });
            },
          );
          await page.clock.install();
          let loads = 0;
          page.on('load', () => (loads += 1));
          await go(ctx, page, '/');
          assert(new URL(page.url()).pathname === '/giris', `giriş ekranı açılmadı: ${page.url()}`);
          // Sunucu güncellenmeden geçen dakika: sayfa güncel, yenilenmez
          await page.clock.runFor(61_000);
          await page.waitForTimeout(500);
          assert(loads === 1, `güncel sayfa yenilendi: ${loads} açılış`);
          // Güncelleme kuruldu; bir dakika içinde sayfa kendiliğinden yenilenir
          guncellendi = true;
          await page.clock.runFor(61_000);
          const end = Date.now() + 10_000;
          while (loads < 2) {
            assert(Date.now() < end, 'giriş ekranı güncellemeden sonra yenilenmedi');
            await page.waitForTimeout(100);
          }
          await settle(page);
          assert(new URL(page.url()).pathname === '/giris', `giriş ekranına dönülmedi: ${page.url()}`);
          assert(!(await page.getByText('Yeni sürüm kuruldu').count()), 'oturumsuz ekranda "Yeni sürüm kuruldu" dendi');
          // Ara önbellek sayfayı yine eski verirse döngü yok
          await page.clock.runFor(125_000);
          await page.waitForTimeout(1000);
          assert(loads === 2, `giriş ekranı döngüye girdi: ${loads} açılış`);
        }),
    ],
    [
      'Telefonda giriş: tuş takımıyla PIN',
      () =>
        withPage(ctx, 'telefon', null, async (page) => {
          await go(ctx, page, '/giris');
          for (const d of '2222') await page.getByRole('button', { name: d, exact: true }).click();
          await page.getByRole('button', { name: 'Giriş', exact: true }).click();
          await page.waitForURL(/\/masalar$/, { timeout: 8000 });
          await page.getByRole('navigation').getByText('Masalar').first().waitFor();
        }),
    ],
    // Dil seçimi (KP-7): giriş ekranında EN seçilir, ekran yenilenmeden İngilizce olur (lang "en"), cihazda saklanır
    // (yeniden açılışta İngilizce); TR'ye dönülünce Türkçe geri gelir. Telefonda ve bilgisayarda; seçim hedefleri 44 px
    ...['telefon', 'bilgisayar'].map((boyut) => [
      `Dil seçimi (${boyut}): girişte EN İngilizce, TR Türkçe; seçim cihazda kalır`,
      () =>
        withPage(ctx, boyut, null, async (page) => {
          await go(ctx, page, '/giris');
          const lang = () => page.evaluate(() => document.documentElement.lang);
          await page.getByRole('heading', { name: 'Hoş geldiniz', exact: true }).waitFor();
          assert((await lang()) === 'tr', `ilk açılışta lang: ${await lang()}`);
          const secim = page.getByRole('group', { name: 'Dil', exact: true });
          await secim.getByRole('button', { name: /^EN\b/ }).click();
          await page.getByRole('heading', { name: 'Welcome', exact: true }).waitFor({ timeout: 4000 });
          await page.getByText('Enter your PIN to continue', { exact: true }).waitFor();
          await page.getByRole('button', { name: /^Enter\b/ }).waitFor();
          assert((await lang()) === 'en', `İngilizcede lang: ${await lang()}`);
          assert(!(await page.getByText('Hoş geldiniz', { exact: true }).count()), 'İngilizcede Türkçe başlık kaldı');
          // Seçimin iki düğmesi fareyle de en az 44 px (deneme PIN'lerinin çipleri yalnız dokunmatikte 44 px: taramanın işi)
          for (const b of await page.getByRole('group', { name: 'Language', exact: true }).getByRole('button').all()) {
            const box = await b.boundingBox();
            assert(box && box.width >= 44 && box.height >= 44, `dil düğmesi 44 px altı: ${JSON.stringify(box)}`);
          }
          if (boyut === 'telefon') {
            const small = await smallTargets(page);
            assert(!small.length, `44 px altı: ${small.join(', ')}`);
          }
          // Seçim cihazda: sayfa yeniden açılınca İngilizce
          await page.reload({ waitUntil: 'domcontentloaded' });
          await settle(page);
          await page.getByRole('heading', { name: 'Welcome', exact: true }).waitFor({ timeout: 4000 });
          assert((await lang()) === 'en', `yeniden açılışta lang: ${await lang()}`);
          await page.getByRole('group', { name: 'Language', exact: true }).getByRole('button', { name: /^TR\b/ }).click();
          await page.getByRole('heading', { name: 'Hoş geldiniz', exact: true }).waitFor({ timeout: 4000 });
          await page.getByText('Devam etmek için PIN kodunuzu girin', { exact: true }).waitFor();
          await page.getByRole('button', { name: /^Giriş/ }).waitFor();
          assert((await lang()) === 'tr', `Türkçeye dönünce lang: ${await lang()}`);
          // Fareyle seçilen dil düğmesi odakta kalmaz: klavyeyle yazılan PIN'in Enter'ı girişi yapar (düğmeye basmaz)
          await page.getByRole('group', { name: 'Dil', exact: true }).getByRole('button', { name: /^EN\b/ }).click();
          await page.getByRole('heading', { name: 'Welcome', exact: true }).waitFor({ timeout: 4000 });
          assert(await page.evaluate(() => !document.activeElement?.closest('[role=group]')), 'dil düğmesi odakta kaldı');
          await page.keyboard.type(PINS.garson);
          if (PINS.garson.length < 6) await page.keyboard.press('Enter');
          await page.waitForURL((u) => u.pathname !== '/giris', { timeout: 8000 });
          // Sonraki akışlar Türkçe: seçim bu tarayıcı bağlamında kalır, yine de Türkçeye dönülür
          await page.evaluate(() => localStorage.removeItem('asilpos.pref.dil'));
        }),
    ]),
    [
      'Telefonda garson: boş masayı açar, ürün ekler, bara gönderir',
      () =>
        withPage(ctx, 'telefon', 'garson', async (page) => {
          assert(simple, 'seçeneksiz tek boy ürün bulunamadı');
          await go(ctx, page, '/masalar');
          const table = seed.tables[2];
          await page.getByRole('button', { name: new RegExp(`^${table.name}\\b`) }).first().click();
          await page.waitForURL(/\/adisyon\//, { timeout: 8000 });
          const orderId = new URL(page.url()).pathname.split('/').pop();
          await page.getByPlaceholder('Ürün ara').fill(simple.name);
          await page.getByRole('button', { name: new RegExp(`^${simple.shortName || simple.name}`) }).first().click();
          await page.getByRole('button', { name: /^Bara gönder \(1\)/ }).click();
          await page.getByRole('button', { name: /^Bara gönder \(/ }).waitFor({ state: 'detached', timeout: 8000 });
          const order = await api.call('garson', 'GET', `/orders/${orderId}`);
          assert(order.items.length === 1 && order.items[0].productId === simple.id, `adisyonda beklenen kalem yok: ${JSON.stringify(order.items.map((i) => i.name))}`);
        }),
    ],
    [
      // SEC-4: çay, su gibi yinelenen siparişte tek dokunuş. Zorunlu seçimli üründe (Türk kahvesi, Sade) seçim sorulmadan
      // aynısı eklenir; adet hep birdir (iki adetlik kalemin "bir daha"sı bir adet)
      'Telefonda garson: gönderilmiş kalemde "Bir daha" aynı boy, seçenek ve notla bir adedi sepete ekler; gönderince bara aynısı gider',
      async () => {
        const kahve = seed.boot.products.find((p) => p.name === 'Türk Kahvesi');
        const sade = seed.boot.optionGroups.find((g) => g.name === 'Şeker' && g.required)?.items.find((i) => i.name === 'Sade');
        const table = seed.tables[3];
        assert(kahve && sade && table, 'Türk kahvesi, Sade seçeneği ya da boş masa yok');
        let o = await api.call('garson', 'POST', '/orders', { type: 'masa', tableId: table.id, guests: 2 });
        o = await api.call('garson', 'POST', `/orders/${o.id}/items`, { items: [{ productId: kahve.id, size: 'M', qty: 2, options: [{ itemId: sade.id }], note: 'yanında su' }] });
        const ilk = o.items[0];
        await withPage(ctx, 'telefon', 'garson', async (page) => {
          await go(ctx, page, `/adisyon/${o.id}`);
          await page.getByRole('button', { name: /^Sepet: 2 ürün/ }).click();
          await page.locator('[data-cart-panel]').getByRole('button', { name: new RegExp(ilk.name) }).first().click();
          const sheet = page.getByRole('dialog', { name: new RegExp(`^2× ${ilk.name}`) });
          await sheet.waitFor({ timeout: 8000 });
          const again = sheet.getByRole('button', { name: /^Bir daha/ });
          await again.waitFor();
          // En üstte: ilk düğme
          assert(/^Bir daha/.test((await sheet.locator('.grid > button').first().innerText()).trim()), '"Bir daha" kalem penceresinin ilk düğmesi değil');
          const small = await sheet.locator('button').evaluateAll((els) => els.filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && Math.min(r.width, r.height) + 0.5 < 44; }).map((e) => e.textContent.trim()));
          assert(!small.length, `44 px altı: ${small.join(', ')}`);
          const overflow = await overflowReport(page);
          assert(overflow.page <= 1 && !overflow.items.length, `yatay taşma: ${JSON.stringify(overflow)}`);
          await page.screenshot({ path: `${ROOT}/e2e/out/telefon-garson-bir-daha.png` });
          await again.click();
          await sheet.waitFor({ state: 'detached' });
          // Gönderilmemişlerde bir adet, seçeneği ve notuyla
          const pending = page.getByRole('region', { name: 'Gönderilmedi' });
          await pending.getByText(/Sade/).first().waitFor({ timeout: 8000 });
          await pending.getByText(/Not: yanında su/).first().waitFor();
          await page.getByRole('button', { name: /^Bara gönder \(1\)/ }).click();
          await page.getByRole('button', { name: /^Bara gönder \(/ }).waitFor({ state: 'detached', timeout: 8000 });
        });
        const son = await api.call('garson', 'GET', `/orders/${o.id}`);
        const yeni = son.items.find((i) => i.id !== ilk.id);
        assert(son.items.length === 2 && yeni, `adisyonda iki kalem bekleniyordu: ${JSON.stringify(son.items.map((i) => [i.name, i.qty]))}`);
        assert(yeni.qty === 1 && yeni.productId === kahve.id && yeni.size === ilk.size, `yeni kalem aynı ürün ve boy değil: ${JSON.stringify([yeni.name, yeni.size, yeni.qty])}`);
        assert(yeni.optionsText === ilk.optionsText && yeni.options.some((x) => x.itemId === sade.id), `yeni kalemin seçeneği farklı: ${yeni.optionsText} / ${ilk.optionsText}`);
        assert(yeni.note === 'yanında su' && yeni.unitPrice === ilk.unitPrice, `yeni kalemin notu ya da fiyatı farklı: ${JSON.stringify([yeni.note, yeni.unitPrice, ilk.unitPrice])}`);
      },
    ],
    [
      'Tablette garson: kasa yeniden başlarken gönderilen sipariş tablette bekler, kasa dönünce kendiliğinden ve tam bir kez gider',
      () =>
        withPage(
          ctx,
          'tablet',
          'garson',
          async (page) => {
            assert(simple, 'seçeneksiz tek boy ürün bulunamadı');
            const o = await api.call('garson', 'POST', '/orders', { type: 'tezgah' });
            await go(ctx, page, `/adisyon/${o.id}`);
            // Kasa düştü: ilk gönderim kasaya ulaşır ve yazılır ama yanıt tablete hiç dönmez; sağlık sorusu da yanıtsız
            let reached = 0;
            await page.route('**/api/health', (r) => r.abort('connectionrefused'));
            await page.route(`**/api/orders/${o.id}/items`, async (r) => {
              if (r.request().method() !== 'POST') return r.fallback();
              reached++;
              await r.fetch();
              await r.abort('connectionreset');
            });
            await page.getByPlaceholder('Ürün ara').fill(simple.name);
            await page.getByRole('button', { name: new RegExp(`^${simple.shortName || simple.name}`) }).first().click();
            await page.getByRole('button', { name: /^Bara gönder \(1\)/ }).first().click();
            await page.getByText(/^Kasaya ulaşılamıyor: 1 ürün bekliyor/).waitFor({ timeout: 8000 });
            await page.screenshot({ path: `${ROOT}/e2e/out/tablet-garson-kasaya-ulasilamiyor.png` });
            assert(reached === 1, `ilk gönderim kasaya ${reached} kez ulaştı`);
            // Kasa döndü: tablet 3 sn içinde aynı kimlikle yeniden gönderir; kasa kalemi ikinci kez yazmaz
            await page.unroute(`**/api/orders/${o.id}/items`);
            await page.unroute('**/api/health');
            await page.getByText(/^Kasaya ulaşılamıyor/).waitFor({ state: 'detached', timeout: 15_000 });
            const order = await api.call('garson', 'GET', `/orders/${o.id}`);
            const qty = order.items.reduce((a, i) => a + i.qty, 0);
            assert(qty === 1, `adisyonda ${qty} adet var (bir olmalı)`);
          },
          [/konsol: Failed to load resource/, /istek \d+: (GET \/api\/health|POST \/api\/orders\/[^/]+\/items)/],
        ),
    ],
    [
      'Telefonda garson: kalemsiz masada ve karaoke odasında sepet çubuğu durur, sepetten "Masayı boşalt" ve "Başlat"a ulaşılır; geçişte odak kaybolmaz; gönderilmemiş ürünle tutar kesilmez',
      async () => {
        const table = seed.tables[7];
        const room = seed.boot.tables.find((t) => t.kind === 'oda');
        assert(table && room, 'boş masa ya da karaoke odası yok');
        const blank = await api.call('garson', 'POST', '/orders', { type: 'masa', tableId: table.id, guests: 1 });
        const roomOrder = await api.call('garson', 'POST', '/orders', { type: 'masa', tableId: room.id, guests: 2 });
        await withPage(ctx, 'telefon', 'garson', async (page) => {
          // Odak etkiden sonra geçer: kısa süre beklenir
          const focused = async (loc) => {
            for (let i = 0; i < 40; i++) {
              if (await loc.evaluate((el) => el === document.activeElement)) return true;
              await page.waitForTimeout(50);
            }
            return false;
          };
          await go(ctx, page, `/adisyon/${blank.id}`);
          const bar = page.getByRole('button', { name: 'Sepet: 0 ürün, ₺0,00', exact: true });
          await bar.click();
          // Sepete geçince odak "Ürün ekle"de (basılan çubuk görünümle söküldü), dönüşte sepet çubuğunda
          const add = page.getByRole('button', { name: 'Ürün ekle', exact: true });
          await add.waitFor();
          assert(await focused(add), 'sepete geçince odak Ürün ekle\'de değil');
          await page.getByRole('button', { name: 'Masayı boşalt', exact: true }).waitFor();
          await page.screenshot({ path: `${ROOT}/e2e/out/telefon-garson-bos-masa-sepet.png` });
          await add.click();
          await bar.waitFor();
          assert(await focused(bar), 'ürünlere dönünce odak sepet çubuğunda değil');
          // Kendi adisyonu: tek dokunuşla boşalır
          await bar.click();
          await page.getByRole('button', { name: 'Masayı boşalt', exact: true }).click();
          await page.waitForURL((u) => !u.pathname.startsWith('/adisyon/'), { timeout: 8000 });

          // Karaoke odası: sayaç sepette, ürün eklenmeden başlatılabilir; boş oda boşaltılır
          await go(ctx, page, `/adisyon/${roomOrder.id}`);
          await page.getByRole('button', { name: 'Sepet: 0 ürün, ₺0,00', exact: true }).click();
          await page.getByRole('button', { name: 'Başlat', exact: true }).waitFor();
          await page.getByRole('button', { name: 'Odayı boşalt', exact: true }).click();
          await page.waitForURL((u) => !u.pathname.startsWith('/adisyon/'), { timeout: 8000 });

          // Gönderilmemiş beş ürünle sepet çubuğu: tutar 390 ve 360 px'te tam okunur, "Bara gönder"in adında adet var
          await go(ctx, page, `/adisyon/${seed.s1.id}`);
          await page.getByPlaceholder('Ürün ara').fill(simple.name);
          const tile = page.getByRole('button', { name: new RegExp(`^${simple.shortName || simple.name}`) }).first();
          for (let i = 0; i < 5; i++) await tile.click();
          const cart = page.getByRole('button', { name: /^Sepet: \d+ ürün, / });
          await page.getByRole('button', { name: 'Bara gönder (5)', exact: true }).waitFor();
          // Yalnız sepet çubuğu: 360 px'te sayfanın başka yerleri bu akışın konusu değil (tarama 390 px'te bakar)
          for (const width of [390, 360]) {
            await page.setViewportSize({ width, height: 844 });
            const bad = await cart.evaluate((btn) => {
              const total = btn.querySelector('.font-headline');
              const bar = btn.parentElement;
              const r = (el) => el.getBoundingClientRect();
              return [
                total.scrollWidth > total.clientWidth && 'tutar kesiliyor',
                r(total).right > r(btn).right && 'tutar düğmeden taşıyor',
                bar.scrollWidth > bar.clientWidth + 1 && 'çubuk taşıyor',
                r(bar).right > document.documentElement.clientWidth + 1 && 'çubuk ekrandan taşıyor',
              ].filter(Boolean);
            });
            assert(!bad.length, `${width} px sepet çubuğu: ${bad.join(', ')}`);
          }
          await page.screenshot({ path: `${ROOT}/e2e/out/telefon-garson-sepet-cubugu-bekleyen.png` });
        });
        for (const o of [blank, roomOrder]) {
          const after = await api.call('patron', 'GET', `/orders/${o.id}`);
          assert(after.status !== 'acik', `boş adisyon boşalmadı: ${after.status}`);
        }
      },
    ],
    [
      'Tablette kasiyer: tezgâh satışında Öde kalemleri ödeme bekletir (bar görmez, vazgeçince sepette "Ödeme bekliyor"); nakit alınınca fiş bara "Ödendi" düşer',
      async () => {
        const o = await api.call('kasa', 'POST', '/orders', { type: 'tezgah' });
        const atBar = async () => (await api.call('kasa', 'GET', '/kitchen')).find((t) => t.orderId === o.id);
        await withPage(ctx, 'tablet', 'kasa', async (page) => {
          await go(ctx, page, `/adisyon/${o.id}`);
          await page.getByPlaceholder('Ürün ara').fill(simple.name);
          await page.getByRole('button', { name: new RegExp(`^${simple.shortName || simple.name}`) }).first().click();
          await page.getByRole('button', { name: /^Öde · / }).click();
          const dialog = page.getByRole('dialog', { name: /^Ödeme · / });
          await dialog.waitFor({ timeout: 8000 });
          // Ödeme penceresi açıkken kalem ödeme bekliyor: bar ekranına düşmedi
          const held = await api.call('kasa', 'GET', `/orders/${o.id}`);
          assert(held.items.length === 1 && held.items[0].held, `kalem ödeme beklemiyor: ${JSON.stringify(held.items.map((i) => i.held))}`);
          assert(!(await atBar()), 'ödeme alınmadan fiş bara düştü');
          // Müşteri vazgeçer gibi pencere kapanır: sepette "Ödeme bekliyor" grubu, bar hâlâ görmez
          await dialog.getByRole('button', { name: 'Kapat', exact: true }).first().click();
          await dialog.waitFor({ state: 'detached', timeout: 8000 });
          await page.getByRole('region', { name: 'Ödeme bekliyor' }).waitFor({ timeout: 8000 });
          await page.screenshot({ path: `${ROOT}/e2e/out/tablet-kasa-odeme-bekliyor.png` });
          assert(!(await atBar()), 'pencere kapanınca fiş bara düştü');
          // Ödeme alınır: adisyon kapanır, kalemler kendiliğinden bara gider
          await page.getByRole('button', { name: /^Öde · / }).click();
          await dialog.getByRole('button', { name: 'Nakit', exact: true }).click();
          await dialog.getByRole('button', { name: 'Tam', exact: true }).click();
          await dialog.getByRole('button', { name: /Nakit al$/ }).click();
          await page.getByRole('heading', { name: 'Adisyon kapandı' }).waitFor({ timeout: 8000 });
        });
        const ticket = await atBar();
        assert(ticket && ticket.paid === true, `ödeme alınınca fiş bara düşmedi ya da ödendi değil: ${JSON.stringify(ticket)}`);
        await withPage(ctx, 'bilgisayar', 'bar', async (page) => {
          await go(ctx, page, '/mutfak');
          await page.getByText('Ödendi', { exact: true }).first().waitFor({ timeout: 8000 });
          await page.screenshot({ path: `${ROOT}/e2e/out/bilgisayar-bar-odendi.png` });
        });
      },
    ],
    [
      // Mağaza kasasının okuyucu katmanı (KP-15a) kafe kasasında kurulmaz: tuş olaylarına hiç dokunulmaz. Okuyucu hızında
      // (5 ms) yazılan kod ve Enter ürün aramasına olduğu gibi düşer, satır eklenmez; odak hiçbir kutuda değilken de
      'Kafe kasasında okuyucu dinleyicisi yok: hızlı tuş dizisi ve Enter ürün aramasına olduğu gibi düşer, satır eklenmez',
      async () => {
        const o = await api.call('kasa', 'POST', '/orders', { type: 'tezgah' });
        const kod = '8690000000017';
        await withPage(ctx, 'bilgisayar', 'kasa', async (page) => {
          await go(ctx, page, `/adisyon/${o.id}`);
          const ara = page.getByPlaceholder('Ürün ara');
          await ara.click();
          await okut(page, kod);
          await page.waitForTimeout(400);
          assert((await ara.inputValue()) === kod, `arama kutusu okuyucunun yazdığını almadı: "${await ara.inputValue()}"`);
          assert((await page.evaluate(() => document.documentElement.dataset.okuyucu ?? null)) === null, 'kafe kasasında okuyucu dinleyicisi kuruldu');
          // Odak hiçbir kutuda değilken
          await ara.fill('');
          await page.evaluate(() => (document.activeElement instanceof HTMLElement ? document.activeElement.blur() : undefined));
          await okut(page, kod);
          await page.waitForTimeout(400);
          assert((await page.getByRole('button', { name: /^Bara gönder|^Kaydet \(/ }).count()) === 0, 'okutma sepete satır ekledi');
        });
        const after = await api.call('kasa', 'GET', `/orders/${o.id}`);
        assert(after.items.length === 0, `okutma adisyona kalem yazdı: ${after.items.length}`);
        await api.call('kasa', 'POST', `/orders/${o.id}/cancel`, { reason: '' });
      },
    ],
    [
      'Yazarkasa tek dokunuşla (eğitim cihazı): "Ödemeyi al" sepeti cihaza yollar, ayrı gönder adımı yok; cihaz ödeyince adisyon kapanır',
      async () => {
        const card = seed.boot.paymentMethods.find((m) => m.kind === 'kart');
        assert(card, 'kart ödeme türü yok');
        const was = await api.call('patron', 'GET', '/okc/status');
        // Eğitim cihazında varsayılan kapalı: bu akış açar, sonunda önceki hâline döner
        await api.call('patron', 'PUT', '/okc/settings', { provider: 'simulator', mode: 'anlik', auto: true });
        try {
          const o0 = await api.call('kasa', 'POST', '/orders', { type: 'tezgah' });
          const o = await api.call('kasa', 'POST', `/orders/${o0.id}/items`, { items: [{ productId: simple.id, qty: 1 }] });
          await withPage(ctx, 'bilgisayar', 'kasa', async (page) => {
            await go(ctx, page, `/adisyon/${o.id}`);
            await page.getByRole('button', { name: /^Öde · / }).click();
            const dialog = page.getByRole('dialog', { name: /^Ödeme · / });
            await dialog.waitFor({ timeout: 8000 });
            // Ayrı "Yazarkasaya gönder" düğmesi yok
            assert((await dialog.getByRole('button', { name: /yazarkasaya gönder$/ }).count()) === 0, 'otomatik gönderimde ayrı gönder düğmesi görünüyor');
            await dialog.getByRole('button', { name: card.name, exact: true }).click();
            await dialog.getByText('Yazarkasaya gider; ödemeyi cihazdan alın').waitFor({ timeout: 8000 });
            await dialog.getByRole('button', { name: new RegExp(`${card.name} al$`) }).click();
            await dialog.getByText('Cihazda ödeme bekleniyor…').waitFor({ timeout: 8000 });
            await page.screenshot({ path: `${ROOT}/e2e/out/bilgisayar-kasa-cihazda-bekliyor.png` });
            const receipts = await api.call('kasa', 'GET', `/okc/orders/${o.id}/receipts`);
            assert(receipts.length === 1 && receipts[0].status === 'gonderildi', `tek sepet gitmedi: ${JSON.stringify(receipts.map((r) => r.status))}`);
            await api.call('kasa', 'POST', `/okc/simulator/baskets/${receipts[0].id}/pay`, { payments: [{ type: 3, amount: receipts[0].amount }] });
            await page.getByRole('heading', { name: 'Adisyon kapandı' }).waitFor({ timeout: 10000 });
          });
          const done = await api.call('patron', 'GET', `/orders/${o.id}`);
          assert(done.status === 'kapali' && done.payments.filter((p) => !p.refundedAt).length === 1, `cihaz ödemesi bir kez yazılmadı: ${done.status}`);
        } finally {
          await api.call('patron', 'PUT', '/okc/settings', { provider: was.provider, mode: was.mode, auto: null });
        }
      },
    ],
    [
      'Tablette kasiyer: hesabı nakit alır, adisyon kapanır',
      () =>
        withPage(ctx, 'tablet', 'kasa', async (page) => {
          await go(ctx, page, `/adisyon/${seed.s1.id}`);
          await page.getByRole('button', { name: /^Öde · / }).click();
          await page.getByRole('button', { name: 'Nakit', exact: true }).click();
          await page.getByRole('button', { name: 'Tam', exact: true }).click();
          await page.getByRole('button', { name: /Nakit al$/ }).click();
          await page.getByText('Adisyon kapandı').waitFor({ timeout: 8000 });
          const order = await api.call('kasa', 'GET', `/orders/${seed.s1.id}`);
          assert(order.status === 'kapali', `adisyon kapanmadı: ${order.status}`);
        }),
    ],
    [
      // YK1 (docs/04-YAZARKASA.md §10.1): yemek kartının parası telefondaki üye işyeri uygulamasından alınır, kasa bunu
      // göremez. Öde önce sorar; Vazgeç'te ne ödeme ne cihaza sepet gider, adisyon açık kalır; "Evet, aldım" ödemeyi yazar
      'Tablette kasiyer: telefondan alınan yemek kartında Öde "Ödemeyi aldığınıza emin misiniz?" diye sorar; Vazgeç\'te adisyon açık ve ödemesiz kalır, "Evet, aldım" yemek kartı olarak yazar ve adisyon kapanır',
      async () => {
        const multinet = seed.boot.paymentMethods.find((m) => m.channel === 'multinet');
        assert(multinet && multinet.kind === 'yemek' && multinet.collectVia === 'harici', `Multinet telefondan alınan yemek kartı değil: ${JSON.stringify(multinet)}`);
        assert(simple, 'seçeneksiz tek boy ürün bulunamadı');
        const o0 = await api.call('kasa', 'POST', '/orders', { type: 'tezgah' });
        const o = await api.call('kasa', 'POST', `/orders/${o0.id}/items`, { items: [{ productId: simple.id, qty: 1 }] });
        const sepetler = async () => (await api.call('kasa', 'GET', `/okc/orders/${o.id}/receipts`)).length;
        await withPage(ctx, 'tablet', 'kasa', async (page) => {
          await go(ctx, page, `/adisyon/${o.id}`);
          await page.getByRole('button', { name: /^Öde · / }).click();
          const dialog = page.getByRole('dialog', { name: /^Ödeme · / });
          await dialog.waitFor({ timeout: 8000 });
          await dialog.getByRole('button', { name: multinet.name, exact: true }).click();
          const pay = dialog.getByRole('button', { name: new RegExp(`${multinet.name} al$`) });
          await pay.click();
          const ask = page.getByRole('dialog', { name: 'Ödemeyi aldığınıza emin misiniz?', exact: true });
          await ask.waitFor({ timeout: 8000 });
          // Tutar ve türün adı gövdede; odak Vazgeç'te (Enter'a basılı tutmak ödemeyi onaylamasın)
          await ask.getByText(new RegExp(`· ${multinet.name}\\. Telefondaki uygulamadan alındıysa onaylayın`)).waitFor();
          const cancel = ask.getByRole('button', { name: 'Vazgeç', exact: true });
          let focused = false;
          for (let i = 0; i < 40 && !focused; i++) {
            focused = await cancel.evaluate((el) => el === document.activeElement);
            if (!focused) await page.waitForTimeout(50);
          }
          assert(focused, 'onay penceresinde odak Vazgeç\'te değil');
          const small = await ask.locator('button').evaluateAll((els) => els.filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && Math.min(r.width, r.height) + 0.5 < 44; }).map((e) => e.textContent.trim()));
          assert(!small.length, `44 px altı: ${small.join(', ')}`);
          const overflow = await overflowReport(page);
          assert(overflow.page <= 1 && !overflow.items.length, `yatay taşma: ${JSON.stringify(overflow)}`);
          await page.screenshot({ path: `${ROOT}/e2e/out/tablet-kasa-yemek-karti-onay.png` });

          // Vazgeç: hiçbir şey yazılmaz, ödeme penceresi yerinde
          await cancel.click();
          await ask.waitFor({ state: 'detached' });
          await pay.waitFor();
          const after = await api.call('kasa', 'GET', `/orders/${o.id}`);
          assert(after.status === 'acik' && after.paid === 0 && after.payments.length === 0, `vazgeçilen ödeme yazıldı: ${JSON.stringify([after.status, after.paid, after.payments.length])}`);
          assert((await sepetler()) === 0, 'vazgeçilen ödemede yazarkasaya sepet gitti');

          // Yeniden Öde yeniden sorar; "Evet, aldım" ödemeyi yazar
          await pay.click();
          await ask.waitFor({ timeout: 8000 });
          await ask.getByRole('button', { name: 'Evet, aldım', exact: true }).click();
          await page.getByRole('heading', { name: 'Adisyon kapandı' }).waitFor({ timeout: 10000 });
        });
        const done = await api.call('patron', 'GET', `/orders/${o.id}`);
        const live = done.payments.filter((p) => !p.refundedAt);
        assert(done.status === 'kapali' && live.length === 1 && live[0].methodId === multinet.id && live[0].amount === o.total, `yemek kartı ödemesi bir kez ve tam yazılmadı: ${JSON.stringify([done.status, live.map((p) => [p.methodName, p.amount])])}`);
      },
    ],
    [
      'Telefonda patron: Yönetim › Ürünler › kısa adı değiştirir',
      () =>
        withPage(ctx, 'telefon', 'patron', async (page) => {
          await go(ctx, page, '/yonetim');
          await page.getByRole('link', { name: /^Ürünler/ }).click();
          await page.waitForURL(/\/yonetim\/menu$/);
          await page.getByLabel('Ürün ara').fill('Latte');
          await page.getByRole('button', { name: /^Latte\b/ }).first().click();
          const drawer = page.getByRole('dialog', { name: /Latte ayrıntısı/ });
          await drawer.waitFor();
          await drawer.getByLabel('Kısa ad').fill('LATTE E2E');
          await drawer.getByRole('button', { name: 'Kaydet', exact: true }).click();
          await drawer.waitFor({ state: 'detached', timeout: 8000 });
          const boot = await api.call('patron', 'GET', '/bootstrap');
          assert(boot.products.find((p) => p.name === 'Latte')?.shortName === 'LATTE E2E', 'kısa ad kaydedilmedi');
        }),
    ],
    [
      'Telefonda patron: yerel ürün çekmecesinde yeni seçenek grubu açar, ürünle tek kayıtta bağlar',
      () =>
        withPage(ctx, 'telefon', 'patron', async (page) => {
          await go(ctx, page, '/yonetim/menu');
          await page.getByRole('button', { name: 'Yerel ürün', exact: true }).click();
          const drawer = page.getByRole('dialog', { name: 'Yeni yerel ürün' });
          await drawer.waitFor();
          // KDV seçenekleri ve sırası Türkiye'de bugünkü gibi: %0, %10, %20; yeni üründe %10 seçili (KP-6a sabitler)
          const kdv = drawer.getByRole('combobox', { name: 'KDV', exact: true });
          const kdvSecenekleri = await kdv.locator('option').evaluateAll((os) => os.map((o) => `${o.value}=${o.textContent}`));
          assert(JSON.stringify(kdvSecenekleri) === JSON.stringify(['0=%0', '10=%10', '20=%20']), `KDV seçenekleri değişti: ${JSON.stringify(kdvSecenekleri)}`);
          assert((await kdv.inputValue()) === '10', `yeni ürünün KDV'si %10 değil: ${await kdv.inputValue()}`);
          await drawer.getByRole('textbox', { name: /^Ad/ }).fill('E2E etkinlik');
          await drawer.getByRole('textbox', { name: /^Fiyat/ }).fill('150');
          await drawer.getByRole('button', { name: 'Yeni grup', exact: true }).click();
          const editor = page.getByRole('dialog', { name: 'Yeni seçenek grubu' });
          await editor.waitFor();
          // Çekmeceden açılan yeni grup hep açık: kapalı kaydedilse ürüne görünmeden bağlanır, çipi çıkmazdı
          assert((await editor.getByText('Grup açık', { exact: true }).count()) === 0, 'çekmecedeki yeni grup penceresinde "Grup açık" anahtarı var');
          await editor.getByRole('textbox', { name: /^Ad/ }).fill('E2E bilet');
          await editor.getByLabel('1. seçenek adı').fill('Ön sıra');
          await editor.getByLabel('1. seçenek ek fiyatı (₺)').fill('20');
          await editor.getByRole('button', { name: 'Kaydet', exact: true }).click();
          await editor.waitFor({ state: 'detached', timeout: 8000 });
          await drawer.getByRole('button', { name: /^E2E bilet/, pressed: true }).waitFor({ timeout: 8000 });
          await drawer.getByRole('button', { name: 'Kaydet', exact: true }).click();
          await drawer.waitFor({ state: 'detached', timeout: 8000 });
          const menu = await api.call('patron', 'GET', '/admin/menu');
          const group = menu.optionGroups.find((g) => g.name === 'E2E bilet');
          const product = menu.products.find((p) => p.name === 'E2E etkinlik');
          assert(group && product, 'grup ya da ürün oluşmadı');
          assert(product.kdvRate === 10, `yeni ürün %10 KDV ile kaydedilmedi: %${product.kdvRate}`);
          assert(JSON.stringify(product.optionGroupIds) === JSON.stringify([group.id]), `grup ürüne bağlanmadı: ${JSON.stringify(product.optionGroupIds)}`);
          assert(menu.optionItems.some((i) => i.groupId === group.id && i.price === 2000), 'seçeneğin ek fiyatı kaydedilmedi');
        }),
    ],
    [
      'Telefonda patron: deneme şeridindeki "Denemeyi bitir" gün açıkken önce gün sonunu ister, hiçbir şey silinmez',
      () =>
        withPage(ctx, 'telefon', 'patron', async (page) => {
          await go(ctx, page, '/yonetim/genel');
          const before = await api.call('patron', 'GET', '/admin/deneme');
          assert(before.deneme && before.dayOpen, 'e2e kurulumu deneme modunda ve gün açık olmalı');
          await page.getByRole('note').getByRole('button', { name: 'Denemeyi bitir', exact: true }).click();
          await page.getByText('Önce Kasa’dan gün sonunu alın, sonra denemeyi bitirin', { exact: true }).waitFor({ timeout: 8000 });
          assert((await page.getByRole('dialog', { name: 'Gerçek kullanıma başla' }).count()) === 0, 'gün açıkken bitirme penceresi açıldı');
          const after = await api.call('patron', 'GET', '/admin/deneme');
          assert(after.deneme && after.liveSince == null && after.counts.orders === before.counts.orders, 'deneme kayıtları değişti');
        }),
    ],
    [
      'Bilgisayarda patron: Bağlantı bilgileri’nde Asil yönetim panelinin adresini ve anahtarını kaydeder; anahtar ekrana geri gelmez',
      () =>
        withPage(ctx, 'bilgisayar', 'patron', async (page) => {
          await go(ctx, page, '/yonetim/baglanti-bilgileri');
          // İç kart (dış yaprak da başlığı içerir: sonuncusu kart)
          const card = page.locator('section', { has: page.getByRole('heading', { name: 'Asil yönetim paneli', exact: true }) }).last();
          // Yol yazılmış adres ve kısa anahtar kaydedilmez; alanların altında neden yazar
          await card.locator('input[name=LAFMALIYET_URL]').fill('https://ladmin.e2e.example/api/pos/gun');
          await card.locator('input[name=LAFMALIYET_SYNC_SECRET]').fill('e2e-anahtar-kisa');
          await card.getByRole('button', { name: 'Kaydet', exact: true }).click();
          await card.getByText('en az 32 karakter', { exact: true }).waitFor({ timeout: 5000 });
          await card.getByText(/yalnız site adresi yazın/).waitFor({ timeout: 5000 });
          await card.locator('input[name=LAFMALIYET_URL]').fill('https://ladmin.e2e.example');
          await card.locator('input[name=LAFMALIYET_SYNC_SECRET]').fill('e2e-anahtar-1234567890-abcdefghijkl');
          await card.getByRole('button', { name: 'Kaydet', exact: true }).click();
          await card.getByText('Tanımlı', { exact: true }).waitFor({ timeout: 8000 });
          const view = await api.call('patron', 'GET', '/admin/baglanti');
          const fields = view.groups.flatMap((g) => g.fields);
          assert(fields.find((f) => f.key === 'LAFMALIYET_URL')?.value === 'https://ladmin.e2e.example', 'adres kaydedilmedi');
          const secret = fields.find((f) => f.key === 'LAFMALIYET_SYNC_SECRET');
          assert(secret?.set === true && secret.value === null, 'anahtar kaydedilmedi ya da değeri geri döndü');
          assert((await card.locator('input[name=LAFMALIYET_SYNC_SECRET]').inputValue()) === '', 'anahtar alanda kaldı');
          const audit = await api.call('patron', 'GET', '/admin/audit?limit=5');
          assert(audit.some((a) => a.action === 'ayar.baglanti' && !a.message.includes('e2e-anahtar')), 'denetim kaydı yok ya da anahtarı içeriyor');
        }),
    ],
    [
      'Bilgisayarda patron: Personel çekmecesinde indirim sınırını değiştirir',
      () =>
        withPage(ctx, 'bilgisayar', 'patron', async (page) => {
          await go(ctx, page, '/yonetim/personel');
          await page.getByRole('button', { name: /^Garson\b/ }).first().click();
          const drawer = page.getByRole('dialog', { name: /Garson ayrıntısı/ });
          await drawer.waitFor();
          await drawer.getByLabel(/İndirim sınırı/).fill('15');
          await drawer.getByRole('button', { name: 'Kaydet', exact: true }).click();
          await drawer.waitFor({ state: 'detached', timeout: 8000 });
          const users = await api.call('patron', 'GET', '/admin/users');
          assert(users.find((u) => u.name === 'Garson')?.maxDiscountPct === 15, 'indirim sınırı kaydedilmedi');
        }),
    ],
    [
      'Tablette kasiyer: yönetim kapalı, kasa kör sayım, ürünü tükendi işaretler',
      () =>
        withPage(ctx, 'tablet', 'kasa', async (page) => {
          await go(ctx, page, '/masalar');
          // Ekranlar tablette ve bilgisayarda soldaki marka rayında (pano)
          const rail = await page.locator('nav.lp-rail[aria-label="Ekranlar"]').textContent();
          assert(!/Yönetim|Rapor|Patron/.test(rail), `kasiyer menüsünde olmaması gereken: ${rail.replace(/\s+/g, ' ')}`);
          await go(ctx, page, '/yonetim/menu');
          assert(!new URL(page.url()).pathname.startsWith('/yonetim'), 'kasiyer yönetime girebildi');
          await go(ctx, page, '/kasa');
          await page.getByText('Kör kasa', { exact: true }).waitFor();
          assert((await page.getByText('Beklenen nakit', { exact: true }).count()) === 0, 'kör kasada beklenen nakit görünüyor');
          await go(ctx, page, `/adisyon/${seed.s2.id}`);
          await page.getByRole('button', { name: 'İşlemler' }).click();
          await page.getByRole('button', { name: /Tükenen ürünler/ }).click();
          const dialog = page.getByRole('dialog', { name: /Tükenen ürünler/ });
          await dialog.getByPlaceholder('Ürün ara').fill('Americano');
          await dialog.getByRole('button', { name: 'Tükendi', exact: true }).first().click();
          await dialog.getByRole('button', { name: 'Satışa aç', exact: true }).first().waitFor({ timeout: 8000 });
          const boot = await api.call('kasa', 'GET', '/bootstrap');
          assert(boot.products.find((p) => p.name === 'Americano')?.active === false, 'Americano tükenmedi');
          await dialog.getByRole('button', { name: 'Satışa aç', exact: true }).first().click();
          await dialog.getByRole('button', { name: 'Tükendi', exact: true }).first().waitFor({ timeout: 8000 });
        }),
    ],
    [
      // Sahibin onayı (14 Aralık 2026): Toast ve Square'deki gibi karta uzun basış; kısa dokunuş eskisi gibi ekler
      'Tablette kasiyer: ürün kartına uzun basınca Tükendi işaretler, tükenen karta uzun basınca satışa açar; uzun basış ürünü sepete eklemez',
      () =>
        withPage(ctx, 'tablet', 'kasa', async (page) => {
          const active = async (id) => (await api.call('kasa', 'GET', '/bootstrap')).products.find((p) => p.id === id)?.active;
          const americano = (await api.call('kasa', 'GET', '/bootstrap')).products.find((p) => p.name === 'Americano');
          assert(americano?.active, 'Americano satışta değil');
          // Karta yarım saniyeden uzun basış (fare de dokunmatik gibi işaretçi olayı gönderir)
          const longPress = async (loc) => {
            const box = await loc.boundingBox();
            await page.mouse.move(box.x + box.width / 2, box.y + Math.min(24, box.height / 2));
            await page.mouse.down();
            await page.waitForTimeout(800);
            await page.mouse.up();
          };
          await go(ctx, page, `/adisyon/${seed.s2.id}`);
          await page.getByPlaceholder('Ürün ara').fill('Americano');
          const tile = page.locator(`[data-product-tile="${americano.id}"]`).first();
          await tile.waitFor({ timeout: 8000 });
          await longPress(tile);
          const dialog = page.getByRole('dialog', { name: 'Americano', exact: true });
          await dialog.getByText('Satışta', { exact: true }).waitFor({ timeout: 5000 });
          const small = await dialog.locator('button').evaluateAll((els) => els.filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && Math.min(r.width, r.height) + 0.5 < 44; }).map((e) => e.textContent.trim()));
          assert(!small.length, `44 px altı: ${small.join(', ')}`);
          await page.screenshot({ path: `${ROOT}/e2e/out/tablet-kasa-uzun-bas-tukendi.png` });
          assert((await page.getByRole('region', { name: 'Gönderilmedi' }).count()) === 0, 'uzun basış ürünü sepete ekledi');
          await dialog.getByRole('button', { name: 'Tükendi işaretle', exact: true }).click();
          await dialog.waitFor({ state: 'detached', timeout: 8000 });
          await tile.getByText('Tükendi', { exact: true }).waitFor({ timeout: 8000 });
          assert((await active(americano.id)) === false, 'Americano tükenmedi');
          // Tükenen kartın düğmeleri kapalı: uzun basış yine pencereyi açar
          await longPress(tile);
          await dialog.getByText('Tükendi', { exact: true }).waitFor({ timeout: 5000 });
          await page.screenshot({ path: `${ROOT}/e2e/out/tablet-kasa-uzun-bas-satisa-ac.png` });
          await dialog.getByRole('button', { name: 'Satışa aç', exact: true }).click();
          await dialog.waitFor({ state: 'detached', timeout: 8000 });
          await tile.getByText('Tükendi', { exact: true }).waitFor({ state: 'detached', timeout: 8000 });
          assert((await active(americano.id)) === true, 'Americano satışa açılmadı');
          assert((await page.getByRole('region', { name: 'Gönderilmedi' }).count()) === 0, 'uzun basış ürünü sepete ekledi');
          // Denetim kaydı: iki yazım da kasiyerin adıyla
          const audit = await api.call('patron', 'GET', '/admin/audit?limit=20');
          assert(audit.some((a) => a.action === 'product.sold_out' && a.entityId === americano.id) && audit.some((a) => a.action === 'product.available' && a.entityId === americano.id), 'tükendi ya da satışa açma denetim kaydına düşmedi');
          // Kısa dokunuş eskisi gibi ekler
          await tile.locator('button').first().click();
          await page.getByRole('region', { name: 'Gönderilmedi' }).waitFor({ timeout: 8000 });
        }),
    ],
    [
      'Telefonda kasiyer: yulaf sütü tükendi; açık pencerede (alt çubukta da) ve sepetteki satırda seçili Yulaf uyarır, seçenek penceresinde gri; normal süt bitince Latte süt sormadan eklenir, sepette seçili Normal işaretlenmez',
      () =>
        withPage(ctx, 'telefon', 'kasa', async (page) => {
          // Kısa adı önceki akışta değişti: güncel menüden
          const boot = await api.call('kasa', 'GET', '/bootstrap');
          const latte = boot.products.find((p) => p.name === 'Latte');
          const milk = boot.optionGroups.find((g) => g.name === 'Süt' && latte.optionGroupIds.includes(g.id));
          const item = (name) => milk.items.find((i) => i.name === name);
          const soldOut = async (name) => (await api.call('kasa', 'GET', '/bootstrap')).optionGroups.find((g) => g.id === milk.id).items.find((i) => i.name === name).soldOut;
          const label = latte.shortName?.trim() || latte.name;
          const modal = page.getByRole('dialog', { name: latte.name });
          // Grup başlığındaki ipucu (alt çubuktaki "Süt: ..." satırı ayrı); süt isteğe bağlı, bırakmak da olur
          const gone = modal.getByText('Yulaf tükendi, başka birini seçin ya da bırakın', { exact: true });
          const why = modal.locator('#secenek-eksik');
          const inView = (loc) => loc.evaluate((el) => {
            const r = el.getBoundingClientRect();
            return r.width > 0 && r.top >= 0 && r.bottom <= window.innerHeight;
          });
          const pressed = async (name) => (await modal.getByRole('button', { name: new RegExp(`^${name}`) }).getAttribute('aria-pressed')) === 'true';
          try {
            await go(ctx, page, `/adisyon/${seed.tz.id}`);
            // Sepette gönderilmemiş "Latte (Yulaf)": aşağıda yulaf bitince düzenlenecek
            await page.getByPlaceholder('Ürün ara').fill('Latte');
            await page.getByRole('button', { name: `${label} seçenekleri`, exact: true }).click();
            await modal.getByRole('button', { name: /^Yulaf/ }).click();
            await modal.getByRole('button', { name: /^Ekle/ }).click();
            await modal.waitFor({ state: 'detached' });
            // Pencere açıkken Yulaf seçili; bardan Yulaf tükendi (menü olayı açılış verisini yeniler): seçim, not ve adet
            // korunur, ipucu çıkar, Ekle kapanır
            await page.getByRole('button', { name: `${label} seçenekleri`, exact: true }).click();
            await modal.getByRole('button', { name: /^Yulaf/ }).click();
            await modal.getByLabel('Bara ve mutfağa not').fill('E2E notu');
            await modal.getByRole('button', { name: 'Artır', exact: true }).last().click();
            await api.call('kasa', 'POST', `/option-items/${item('Yulaf').id}/sold-out`, { soldOut: true });
            await gone.waitFor({ timeout: 8000 });
            // Pencere not alanına kaydırılmışken de Ekle'nin neden kapalı olduğu alt çubukta görünür (başlıktaki ipucu
            // telefonda ekranın dışında kalır)
            await modal.getByLabel('Bara ve mutfağa not').scrollIntoViewIfNeeded();
            await why.filter({ hasText: 'Süt: Yulaf tükendi, başka birini seçin ya da bırakın' }).waitFor({ timeout: 8000 });
            assert(await inView(why), 'alt çubuktaki neden ekranda değil');
            assert((await modal.getByRole('button', { name: /^Ekle/ }).getAttribute('aria-describedby')) === 'secenek-eksik', 'Ekle nedenine bağlı değil');
            await page.screenshot({ path: `${ROOT}/e2e/out/telefon-kasa-secenek-alt-cubuk.png` });
            assert(await pressed('Yulaf'), 'seçili Yulaf menü olayında bırakıldı');
            assert(!(await modal.getByRole('button', { name: /^Yulaf/ }).isDisabled()), 'seçiliyken tükenen Yulaf bırakılamıyor');
            assert(await modal.getByRole('button', { name: /^Ekle/ }).isDisabled(), 'tükenen Yulaf seçiliyken Ekle açık');
            assert((await modal.getByLabel('Bara ve mutfağa not').inputValue()) === 'E2E notu', 'not menü olayında silindi');
            const qty = (await modal.getByRole('button', { name: 'Azalt', exact: true }).last().locator('xpath=following-sibling::span[1]').textContent()).trim();
            assert(qty === '2', `adet menü olayında sıfırlandı: ${qty}`);
            await gone.scrollIntoViewIfNeeded();
            await page.screenshot({ path: `${ROOT}/e2e/out/telefon-kasa-secenek-secili-tukendi.png` });
            await modal.getByRole('button', { name: /^Laktozsuz/ }).click();
            assert((await gone.count()) === 0, 'başka süt seçildi ama ipucu duruyor');
            assert(((await why.textContent()) ?? '').trim() === '', 'başka süt seçildi ama alt çubukta neden duruyor');
            assert(!(await modal.getByRole('button', { name: /^Ekle/ }).isDisabled()), 'başka süt seçildi ama Ekle kapalı');
            await modal.getByRole('button', { name: /^Ekle/ }).click();
            await modal.waitFor({ state: 'detached' });
            // Sepetteki "Latte (Yulaf)" düzenlenir: Yulaf seçili kalır, ipucu var, Güncelle kapalı; seçili Yulaf'a dokununca
            // bırakılır, grup varsayılana (Normal) döner
            await page.getByRole('button', { name: /^Sepet: / }).click();
            await page.getByRole('button', { name: `${label} düzenle`, exact: true }).filter({ hasText: 'Yulaf' }).click();
            await gone.waitFor({ timeout: 8000 });
            assert(await pressed('Yulaf'), 'düzenlenen satırın tükenen Yulaf\'ı süzüldü');
            assert(await modal.getByRole('button', { name: /^Güncelle/ }).isDisabled(), 'tükenen Yulaf seçiliyken Güncelle açık');
            await page.screenshot({ path: `${ROOT}/e2e/out/telefon-kasa-secenek-duzenle-tukendi.png` });
            await modal.getByRole('button', { name: /^Yulaf/ }).click();
            assert((await gone.count()) === 0 && (await pressed('Normal')), 'seçili tükenen Yulaf bırakılınca varsayılan seçilmedi');
            assert(await modal.getByRole('button', { name: /^Yulaf/ }).isDisabled(), 'bırakılan tükenmiş Yulaf yeniden seçilebiliyor');
            await modal.getByRole('button', { name: /^Güncelle/ }).click();
            await modal.waitFor({ state: 'detached' });
            assert((await page.getByRole('button', { name: `${label} düzenle`, exact: true }).filter({ hasText: 'Yulaf' }).count()) === 0, 'sepette Yulaf kaldı');
            await page.getByRole('button', { name: 'Ürün ekle', exact: true }).click();
            // Aşağıdaki adım Yulaf'ı Tükenen ürünler penceresinden işaretler
            await api.call('kasa', 'POST', `/option-items/${item('Yulaf').id}/sold-out`, { soldOut: false });

            await page.getByRole('button', { name: 'İşlemler' }).click();
            await page.getByRole('button', { name: /Tükenen ürünler/ }).click();
            const dialog = page.getByRole('dialog', { name: /Tükenen ürünler/ });
            await dialog.getByRole('tab', { name: /Seçenekler/ }).click();
            await dialog.getByPlaceholder(/Seçenek ara/).fill('Yulaf');
            await dialog.getByRole('button', { name: 'Tükendi', exact: true }).first().click();
            await dialog.getByRole('button', { name: 'Satışa aç', exact: true }).first().waitFor({ timeout: 8000 });
            await page.screenshot({ path: `${ROOT}/e2e/out/telefon-kasa-secenek-tukendi.png` });
            assert((await soldOut('Yulaf')) === true, 'Yulaf tükenmedi');
            await page.keyboard.press('Escape');
            await dialog.waitFor({ state: 'detached' });
            // Normal süt de bitti (başka kasa). Süt isteğe bağlı: satış durmaz, boy düğmesi Latte'yi pencere açmadan ekler
            // (sunucu o grup için süt yazmaz; su ve espresso da böyle satılır)
            await api.call('kasa', 'POST', `/option-items/${item('Normal').id}/sold-out`, { soldOut: true });
            await page.getByPlaceholder('Ürün ara').fill('Latte');
            const tile = page.getByRole('button', { name: `${label} seçenekleri`, exact: true }).locator('xpath=..');
            const linesOf = () => page.evaluate((id) => JSON.parse(localStorage.getItem('asilpos.cart') ?? '{}')?.state?.byOrder?.[id] ?? [], seed.tz.id);
            const before = (await linesOf()).length;
            await tile.getByRole('button', { name: new RegExp(`^${boot.settings.sizeLabels.M}`) }).click();
            await page.waitForFunction(([id, n]) => (JSON.parse(localStorage.getItem('asilpos.cart') ?? '{}')?.state?.byOrder?.[id] ?? []).length > n, [seed.tz.id, before], { timeout: 8000 });
            assert((await modal.count()) === 0, 'isteğe bağlı grubun varsayılanı tükendi diye hızlı ekleme pencere açtı');
            const added = (await linesOf()).at(-1);
            assert(added.productId === latte.id && added.options.length === 0, `hızlı eklenen satır beklenen gibi değil: ${JSON.stringify(added)}`);
            // Pencerede Süt grubunda yalnız bilgi notu, önseçim yok, Ekle açık
            await page.getByRole('button', { name: `${label} seçenekleri`, exact: true }).click();
            await modal.getByText('Normal tükendi', { exact: true }).waitFor({ timeout: 8000 });
            assert(!(await pressed('Normal')) && !(await pressed('Laktozsuz')), 'tükenen varsayılanın yerine süt önseçili');
            assert(await modal.getByRole('button', { name: /^Yulaf/ }).isDisabled(), 'tükenen Yulaf seçilebiliyor');
            assert(!(await modal.getByRole('button', { name: /^Ekle/ }).isDisabled()), 'isteğe bağlı grubun varsayılanı tükendi diye Ekle kapalı');
            await page.screenshot({ path: `${ROOT}/e2e/out/telefon-kasa-secenek-penceresi.png` });
            const overflow = await overflowReport(page);
            assert(overflow.page <= 1 && !overflow.items.length, `yatay taşma: ${JSON.stringify(overflow)}`);
            // Yalnız pencerenin hedefleri: telefonda arkasında kalan ürün kartları da sayılırdı
            const small = await modal.locator('button').evaluateAll((els) => els.filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && Math.min(r.width, r.height) + 0.5 < 44; }).map((e) => e.textContent.trim()));
            assert(!small.length, `44 px altı: ${small.join(', ')}`);
            await modal.getByRole('button', { name: /^Laktozsuz/ }).click();
            await modal.getByRole('button', { name: /^Ekle/ }).click();
            await modal.waitFor({ state: 'detached' });
            // Sepette Yulaf bırakılınca varsayılana dönen, sonra tükenen Normal (düzenlenen satır) işaretlenmez: önseçili
            // varsayılan gibi gönderimde çıkar, Gönder 409 almaz (pencere yukarıda "Normal tükendi" dedi, menü güncel)
            await page.getByRole('button', { name: /^Sepet: / }).click();
            await page.getByRole('button', { name: `${label} düzenle`, exact: true }).first().waitFor({ timeout: 8000 });
            assert((await page.getByRole('button', { name: `${label} düzenle`, exact: true }).filter({ hasText: 'tükendi' }).count()) === 0, 'tükenen önseçili Normal yüzünden satır işaretli');
            await page.screenshot({ path: `${ROOT}/e2e/out/telefon-kasa-sepet-tukendi.png` });
          } finally {
            // Sonraki akışlar Latte'yi seçeneksiz ekler: düşse de sütler açılır
            for (const name of ['Yulaf', 'Normal']) await api.call('kasa', 'POST', `/option-items/${item(name).id}/sold-out`, { soldOut: false });
          }
        }),
    ],
    [
      'Tablette kasiyer: tek boylu Cortado penceresi açıkken ve Cortado sepetteyken önseçili Normal süt tükenir; Ekle açık, satır işaretsiz, Gönder süt yazmadan geçer; açıkça seçilen Yulaf tükenince uyarır',
      async () => {
        const boot = await api.call('kasa', 'GET', '/bootstrap');
        // Su'ya süt bağlanmaz (seçenek profili): isteğe bağlı Süt grubu olan tek boylu ürün Cortado
        const water = boot.products.find((p) => p.name === 'Cortado');
        const milk = boot.optionGroups.find((g) => g.name === 'Süt' && water.optionGroupIds.includes(g.id));
        assert(water && milk && !milk.required, 'Cortado ya da isteğe bağlı Süt grubu bulunamadı');
        const item = (name) => milk.items.find((i) => i.name === name);
        const mark = (name, soldOut) => api.call('kasa', 'POST', `/option-items/${item(name).id}/sold-out`, { soldOut });
        const label = water.shortName?.trim() || water.name;
        const o = await api.call('kasa', 'POST', '/orders', { type: 'tezgah' });
        try {
          await withPage(ctx, 'tablet', 'kasa', async (page) => {
            await go(ctx, page, `/adisyon/${o.id}`);
            const modal = page.getByRole('dialog', { name: water.name });
            const add = modal.getByRole('button', { name: /^Ekle/ });
            const why = modal.locator('#secenek-eksik');
            const chip = (name, pressed) => modal.getByRole('button', { name: new RegExp(`^${name}`), ...(pressed === undefined ? {} : { pressed }) });
            const open = async () => {
              await page.getByPlaceholder('Ürün ara').fill(water.name);
              await page.getByRole('button', { name: `${label} seçenekleri`, exact: true }).click();
              await modal.waitFor();
            };
            // Pencereyle eklenen Cortado: Normal süt önseçili, satıra yazılır
            await open();
            await chip('Normal', true).waitFor({ timeout: 8000 });
            await add.click();
            await modal.waitFor({ state: 'detached' });
            // Pencere yeniden açık, Normal önseçili; bardan Normal tükendi (menü olayı): seçim bırakılır, yalnız bilgi
            // notu, Ekle açık. Kasiyerden başka süt istenmez (yanlış ALTERNATIF SÜT satırı ya da +25 TL olurdu)
            await open();
            await chip('Normal', true).waitFor({ timeout: 8000 });
            await mark('Normal', true);
            await modal.getByText('Normal tükendi', { exact: true }).waitFor({ timeout: 8000 });
            await chip('Normal', false).waitFor({ timeout: 8000 });
            assert((await modal.getByText(/başka birini seçin/).count()) === 0, 'tükenen önseçili Normal için başka süt isteniyor');
            assert(((await why.textContent()) ?? '').trim() === '', `alt çubukta neden var: ${await why.textContent()}`);
            assert(!(await add.isDisabled()), 'önseçili Normal tükendi diye Ekle kapalı');
            assert((await chip('Laktozsuz').getAttribute('aria-pressed')) === 'false', 'tükenen Normal\'in yerine süt seçildi');
            await page.screenshot({ path: `${ROOT}/e2e/out/tablet-kasa-secenek-onsecili-tukendi.png` });
            await add.click();
            await modal.waitFor({ state: 'detached' });
            // Sepette ilk satırın seçeneğinde tükenen Normal var: işaretlenmez (Gönder onu çıkarır)
            const lines = page.getByRole('button', { name: `${label} düzenle`, exact: true });
            await lines.nth(1).waitFor({ timeout: 8000 });
            assert((await lines.count()) === 2, `sepette ${await lines.count()} Cortado satırı var`);
            assert((await lines.filter({ hasText: 'tükendi' }).count()) === 0, 'önseçili Normal tükenen Cortado satırı işaretli');
            await page.screenshot({ path: `${ROOT}/e2e/out/tablet-kasa-sepet-onsecili-tukendi.png` });
            // Açıkça seçilen Yulaf tükenince eskisi gibi: seçili kalır, uyarı, Ekle kapalı
            await open();
            await chip('Yulaf').click();
            await chip('Yulaf', true).waitFor();
            await mark('Yulaf', true);
            await modal.getByText('Yulaf tükendi, başka birini seçin ya da bırakın', { exact: true }).waitFor({ timeout: 8000 });
            await why.filter({ hasText: 'Süt: Yulaf tükendi, başka birini seçin ya da bırakın' }).waitFor({ timeout: 8000 });
            assert((await chip('Yulaf').getAttribute('aria-pressed')) === 'true', 'açıkça seçilen Yulaf tükenince bırakıldı');
            assert(await add.isDisabled(), 'tükenen Yulaf seçiliyken Ekle açık');
            await page.screenshot({ path: `${ROOT}/e2e/out/tablet-kasa-secenek-yulaf-tukendi.png` });
            await page.keyboard.press('Escape');
            await modal.waitFor({ state: 'detached' });
            // Gönder 409 almaz: iki Cortado bara gider (tezgâhta Öde'nin yanındaki Gönder)
            await page.getByRole('button', { name: /^Bara gönder \(/ }).click();
            await page.getByRole('button', { name: /^Bara gönder \(/ }).waitFor({ state: 'detached', timeout: 8000 });
          });
          const done = await api.call('kasa', 'GET', `/orders/${o.id}`);
          const sold = done.items.filter((i) => i.productId === water.id && !i.voided);
          assert(sold.reduce((a, i) => a + i.qty, 0) === 2, `adisyonda ${sold.length} Cortado kalemi var`);
          assert(sold.every((i) => !i.options.some((x) => x.groupId === milk.id)), `Cortado'ya süt yazıldı: ${JSON.stringify(sold.map((i) => i.options.map((x) => x.name)))}`);
          assert(sold.every((i) => i.unitPrice === water.price), `Cortado fiyatı değişti: ${sold.map((i) => i.unitPrice)}`);
        } finally {
          for (const name of ['Normal', 'Yulaf']) await mark(name, false);
        }
      },
    ],
    [
      'Tablette kasiyer: seçenek penceresi açıkken bağlı grup kapanır, ücretli varsayılanlı grup açılır; seçim uzlaşır, Ekle ve Gönder geçer',
      async () => {
        const menu = await api.call('patron', 'GET', '/admin/menu');
        const category = menu.categories.find((c) => !c.extSource) ?? menu.categories[0];
        const lid = await api.call('patron', 'POST', '/admin/option-groups', { name: 'E2E kapak', kind: 'single', items: [{ name: 'Kapaklı', isDefault: true }, { name: 'Kapaksız' }] });
        // Ücretli varsayılanlı grup kapalı başlar: seçeneksiz satışa yazılmaz
        const cup = await api.call('patron', 'POST', '/admin/option-groups', { name: 'E2E bardak', kind: 'single', active: false, items: [{ name: 'Karton', price: 500, isDefault: true }, { name: 'Kupa' }] });
        const product = await api.call('patron', 'POST', '/admin/products', { categoryId: category.id, name: 'E2E soğuk kahve', price: 19000, kdvRate: 10, groupIds: [lid.id, cup.id] });
        const items = (await api.call('patron', 'GET', '/admin/menu')).optionItems;
        const setOpen = (id, name, active) =>
          api.call('patron', 'PUT', `/admin/option-groups/${id}`, { name, kind: 'single', active, items: items.filter((i) => i.groupId === id && i.active).map((i) => ({ id: i.id, name: i.name, price: i.price, isDefault: i.isDefault })) });
        const o = await api.call('kasa', 'POST', '/orders', { type: 'tezgah' });
        await withPage(ctx, 'tablet', 'kasa', async (page) => {
          await go(ctx, page, `/adisyon/${o.id}`);
          await page.getByPlaceholder('Ürün ara').fill('E2E soğuk');
          await page.getByRole('button', { name: 'E2E soğuk kahve seçenekleri', exact: true }).click();
          const modal = page.getByRole('dialog', { name: 'E2E soğuk kahve' });
          await modal.getByRole('button', { name: /^Kapaklı/, pressed: true }).waitFor({ timeout: 8000 });
          // Pencere açıkken bağlı grup kapandı (başka cihazda Yönetim › Seçenekler): seçimi atılır, yoksa Gönder 400 alırdı
          await setOpen(lid.id, 'E2E kapak', false);
          await modal.getByText('E2E kapak', { exact: true }).waitFor({ state: 'detached', timeout: 8000 });
          // Ücretli varsayılanlı grup açıldı: çipi seçili gelir, Ekle tutarı onu içerir (₺195 gösterilip ₺200 alınmaz)
          await setOpen(cup.id, 'E2E bardak', true);
          await modal.getByRole('button', { name: /^Karton/, pressed: true }).waitFor({ timeout: 8000 });
          const add = modal.getByRole('button', { name: /^Ekle/ });
          const text = (await add.textContent()) ?? '';
          assert(/195,00/.test(text), `Ekle tutarı Karton'u içermiyor: ${text}`);
          await page.screenshot({ path: `${ROOT}/e2e/out/tablet-kasa-secenek-grup-acildi.png` });
          await add.click();
          await modal.waitFor({ state: 'detached' });
          await page.getByRole('button', { name: /^Bara gönder \(/ }).click();
          await page.getByRole('button', { name: /^Bara gönder \(/ }).waitFor({ state: 'detached', timeout: 8000 });
        });
        const done = await api.call('kasa', 'GET', `/orders/${o.id}`);
        const line = done.items.find((i) => i.productId === product.id);
        assert(line, 'kalem adisyona yazılmadı');
        assert(line.unitPrice === 19500 && JSON.stringify(line.options.map((x) => x.name)) === '["Karton"]', `kalem beklenen gibi değil: ${line.unitPrice} ${JSON.stringify(line.options.map((x) => x.name))}`);
        // Sonraki akışlar menüyü değişmemiş bilir: ürün kaldırılır (satıldığı için gizlenir), gruplar kapanır
        await api.call('patron', 'DELETE', `/admin/products/${product.id}`);
        await setOpen(cup.id, 'E2E bardak', false);
      },
    ],
    [
      'Bilgisayarda komut paleti: Ctrl K ile personel sayfasına gider',
      () =>
        withPage(ctx, 'bilgisayar', 'patron', async (page) => {
          await go(ctx, page, '/masalar');
          await page.keyboard.press('Control+k');
          const input = page.getByPlaceholder('Ekran, ürün ya da personel ara');
          await input.waitFor();
          await input.fill('personel');
          await page.keyboard.press('Enter');
          await page.waitForURL(/\/yonetim\/personel$/, { timeout: 8000 });
        }),
    ],
    [
      // Yan menü 17 Kas 2026'dan beri sade (shadcn düzeni) ve daraltılmaz; sıkı görünüm tercihi kalır
      'Bilgisayarda yönetim: sıkı görünüm yeniden açılışta kalır',
      () =>
        withPage(ctx, 'bilgisayar', 'patron', async (page) => {
          await go(ctx, page, '/yonetim/menu');
          await page.getByRole('button', { name: 'Sıkı görünüm' }).click();
          await page.reload({ waitUntil: 'domcontentloaded' });
          await settle(page);
          await page.getByRole('button', { name: 'Sıkı görünüm', pressed: true }).waitFor();
          const density = await page.evaluate(() => document.documentElement.dataset.density);
          assert(density === 'compact', `sıkı görünüm kalmadı: ${density}`);
        }),
    ],
    [
      'Tablette kasiyer: hesabı tek dokunuşla üç kişiye böler, ikinci payı elle değiştirir (son pay kalanı alır), payları nakit ve kartla ayrı ayrı alır',
      async () => {
        const product = (name) => seed.boot.products.find((p) => p.name === name);
        const o = await api.call('kasa', 'POST', '/orders', { type: 'tezgah' });
        await api.call('kasa', 'POST', `/orders/${o.id}/items`, { items: [{ productId: product('Latte').id, size: 'M', qty: 3 }, { productId: product('Türk Kahvesi').id, qty: 1 }] });
        await withPage(ctx, 'tablet', 'kasa', async (page) => {
          await go(ctx, page, `/adisyon/${o.id}`);
          await page.getByRole('button', { name: /^Öde · / }).click();
          await page.getByRole('button', { name: 'Paylaş', exact: true }).click();
          // "Kaç kişiye bölünsün?" çipleri: tek dokunuş bölüşü kurar
          await page.getByRole('button', { name: '3 kişi', exact: true }).click();
          await page.getByText('Pay 1 · sıradaki').waitFor();
          const cash = async () => {
            await page.getByRole('button', { name: 'Nakit', exact: true }).click();
            await page.getByRole('button', { name: 'Tam', exact: true }).click();
            await page.getByRole('button', { name: /Nakit al$/ }).click();
          };
          await cash();
          await page.getByRole('button', { name: 'Sıradaki pay' }).click();
          await page.getByText('Pay 2 · sıradaki').waitFor();
          await page.screenshot({ path: `${ROOT}/e2e/out/tablet-kasa-paylas.png` });
          // Elle: ikinci pay 100 TL, son pay kalanı kendisi gösterir; kaydedilmeden ödeme alınmaz
          await page.getByRole('button', { name: 'Elle', exact: true }).click();
          await page.getByRole('textbox', { name: 'Pay 2 tutarı' }).fill('100');
          await page.getByRole('button', { name: 'Önce payları kaydedin' }).waitFor();
          let small = await smallTargets(page);
          assert(!small.length, `44 px altı: ${small.join(', ')}`);
          await page.screenshot({ path: `${ROOT}/e2e/out/tablet-kasa-paylas-elle.png` });
          await page.getByRole('button', { name: 'Payları kaydet', exact: true }).click();
          await page.getByRole('button', { name: 'Kredi kartı', exact: true }).click();
          await page.getByRole('button', { name: '₺100,00 Kredi kartı al' }).click();
          // Kartta para üstü yok: pencere sonuç göstermeden sıradaki paya geçer
          await page.getByText('Pay 3 · sıradaki').waitFor();
          small = await smallTargets(page);
          assert(!small.length, `44 px altı: ${small.join(', ')}`);
          await cash();
          await page.getByRole('heading', { name: 'Adisyon kapandı' }).waitFor();
        });
        const done = await api.call('mudur', 'GET', `/orders/${o.id}`);
        const live = done.payments.filter((p) => !p.refundedAt);
        const shares = live.map((p) => `${p.shareNo}/${p.shareOf} ${p.methodName}`);
        assert(done.status === 'kapali', `adisyon kapanmadı: ${done.status}`);
        assert(shares.join(', ') === '1/3 Nakit, 2/3 Kredi kartı, 3/3 Nakit', `paylar beklenen gibi değil: ${shares.join(', ')}`);
        assert(live[1].amount === 10000, `ikinci pay elle girilen tutar değil: ${live[1].amount}`);
        assert(live[0].amount + live[1].amount + live[2].amount === done.total, 'paylar toplamı tutmuyor');
      },
    ],
    [
      'Self servis: patron modu seçer, yönetimden kasaya dönüş yeni satışa; kasiyer açılışta yeni satışta, Öde ile alır, numara sonuçta büyük; müşteri ekranının teşekkürü numarayı söyler (bara gitmeyen satışta söylemez)',
      async () => {
        assert(simple && stationOf(simple), 'bara giden seçeneksiz tek boy ürün bulunamadı');
        assert(noBar, 'bara gitmeyen seçeneksiz ürün bulunamadı');
        // Bu cihaz müşteri ekranını yansıtır (Adisyon › İşlemler › Müşteri ekranı'nın yazdığı tercih)
        const display = 'e2e-self';
        try {
          await withPage(ctx, 'bilgisayar', 'patron', async (page) => {
            await go(ctx, page, '/yonetim/ayarlar');
            await page.getByRole('radio', { name: /^Self servis/ }).click();
            await page.getByRole('radio', { name: /^Self servis/, checked: true }).waitFor({ timeout: 8000 });
            // Yönetimden kasaya dönüş servis modunun açılış sayfasına: masa planına değil yeni satışa
            await page.getByRole('link', { name: 'Kasa ekranlarına dön' }).click();
            await page.waitForURL(/\/adisyon\//, { timeout: 8000 });
          });
          const boot = await api.call('kasa', 'GET', '/bootstrap');
          assert(boot.settings.serviceMode === 'self', `servis modu kaydedilmedi: ${boot.settings.serviceMode}`);
          let orderId = '';
          let plainId = '';
          let thanks = null;
          let plainThanks = null;
          await withPage(ctx, 'tablet', 'kasa', async (page) => {
            await page.addInitScript((code) => localStorage.setItem('asilpos.pref.display.code', JSON.stringify(code)), display);
            await go(ctx, page, '/');
            await page.waitForURL(/\/adisyon\//, { timeout: 8000 });
            orderId = new URL(page.url()).pathname.split('/').pop();
            const rail = await page.locator('nav.lp-rail[aria-label="Ekranlar"]').textContent();
            assert(/Satış/.test(rail), `self serviste menüde Satış yok: ${rail.replace(/\s+/g, ' ')}`);
            await page.getByPlaceholder('Ürün ara').fill(simple.name);
            await page.getByRole('button', { name: new RegExp(`^${simple.shortName || simple.name}`) }).first().click();
            await page.getByRole('button', { name: /^Öde · / }).click();
            await page.getByRole('button', { name: 'Nakit', exact: true }).click();
            await page.getByRole('button', { name: 'Tam', exact: true }).click();
            await page.getByRole('button', { name: /Nakit al$/ }).click();
            await page.getByRole('heading', { name: 'Adisyon kapandı' }).waitFor({ timeout: 8000 });
            await page.getByText('Sipariş numarası', { exact: true }).waitFor();
            await page.screenshot({ path: `${ROOT}/e2e/out/tablet-kasa-self-servis.png` });
            await page.getByRole('button', { name: 'Yeni satış', exact: true }).click();
            await page.waitForURL((u) => u.pathname.startsWith('/adisyon/') && !u.pathname.endsWith(orderId), { timeout: 8000 });
            plainId = new URL(page.url()).pathname.split('/').pop();
            // Ödeme penceresinin gerçek gönderimi (kapanırken): teşekkür çağrı numarasıyla
            thanks = await thanksOn(display);

            // Müşteri ekranı numarayı büyük söyler (çağrı numaralı teşekkür 15 sn kalır)
            await go(ctx, page, `/musteri-ekrani?ekran=${display}`);
            await page.getByText('Numaranız', { exact: true }).waitFor({ timeout: 8000 });
            if (thanks?.call) await page.getByText(thanks.call.replace(/^No /, ''), { exact: true }).waitFor();
            await page.screenshot({ path: `${ROOT}/e2e/out/tablet-musteri-ekrani-numara.png` });
            const overflow = await overflowReport(page);
            assert(overflow.page <= 1 && !overflow.items.length, `yatay taşma: ${JSON.stringify(overflow)}`);

            // Bara gitmeyen satış: teşekkür numara söylemez (çağrı ekranında da görünmez)
            await go(ctx, page, `/adisyon/${plainId}`);
            await page.getByPlaceholder('Ürün ara').fill(noBar.name);
            await page.getByRole('button', { name: new RegExp(`^${noBar.shortName || noBar.name}`) }).first().click();
            await page.getByRole('button', { name: /^Öde · / }).click();
            await page.getByRole('button', { name: 'Nakit', exact: true }).click();
            await page.getByRole('button', { name: 'Tam', exact: true }).click();
            await page.getByRole('button', { name: /Nakit al$/ }).click();
            await page.getByRole('heading', { name: 'Adisyon kapandı' }).waitFor({ timeout: 8000 });
            await page.getByRole('button', { name: 'Yeni satış', exact: true }).click();
            await page.waitForURL((u) => u.pathname.startsWith('/adisyon/') && !u.pathname.endsWith(plainId), { timeout: 8000 });
            plainThanks = await thanksOn(display, thanks?.at ?? 0);
          });
          const order = await api.call('kasa', 'GET', `/orders/${orderId}`);
          assert(order.status === 'kapali' && order.type === 'tezgah', `tezgâh satışı kapanmadı: ${order.type} ${order.status}`);
          assert(thanks?.call === `No ${order.no}` && thanks.total === order.total, `müşteri ekranının teşekkürü numarasız: ${JSON.stringify(thanks)}`);
          const plain = await api.call('kasa', 'GET', `/orders/${plainId}`);
          assert(plain.status === 'kapali' && plain.items.every((i) => !i.stationId), `bara gitmeyen satış kapanmadı: ${plain.status}`);
          assert(plainThanks?.total === plain.total && plainThanks.call == null, `bara gitmeyen satışın teşekkürü yok ya da numara söyledi: ${JSON.stringify(plainThanks)}`);
          const board = await api.call('', 'GET', '/public/board');
          const entry = [...board.preparing, ...board.ready].find((e) => e.id === orderId);
          assert(entry && entry.no === order.no && !entry.table, `çağrı ekranında numara yok: ${JSON.stringify(entry)}`);

          // Önce ödenen satış hazır olunca Siparişler › Açık'ta teslim bekler: çağrı numarası, "Ödendi" ve Teslim edildi
          await api.call('bar', 'POST', '/kitchen/status', { itemIds: order.items.filter((i) => i.stationId).map((i) => i.id), status: 'hazir' });
          // Teslim yetkisi olmayan (kurye: yalnız paket) düğmesiz "Ödendi" kartı görmez
          const kurye = await api.call('patron', 'POST', '/admin/users', { name: 'Kurye E2E', role: 'kurye', pin: '5959' });
          api.tokens.kurye = (await api.call('', 'POST', '/auth/login', { pin: '5959' })).token;
          try {
            await withPage(ctx, 'telefon', 'kurye', async (page) => {
              await go(ctx, page, '/siparisler');
              await page.getByRole('tab', { name: /^Açık/ }).waitFor({ timeout: 8000 });
              assert((await page.getByText('Ödendi', { exact: true }).count()) === 0, 'kurye düğmesiz "Ödendi" kartı görüyor');
              assert((await page.getByText(`No ${order.no}`, { exact: true }).count()) === 0, 'kurye önce ödenen satışın kartını görüyor');
              await page.screenshot({ path: `${ROOT}/e2e/out/telefon-kurye-siparisler.png` });
            });
          } finally {
            await api.call('patron', 'PATCH', `/admin/users/${kurye.id}`, { active: false });
          }
          await withPage(ctx, 'tablet', 'kasa', async (page) => {
            await go(ctx, page, '/siparisler');
            const label = page.getByText(`No ${order.no}`, { exact: true });
            const card = page.locator('div').filter({ has: label }).filter({ hasText: 'Ödendi' }).last();
            await card.waitFor({ timeout: 8000 });
            await page.screenshot({ path: `${ROOT}/e2e/out/tablet-siparisler-self-odendi.png` });
            const overflow = await overflowReport(page);
            assert(overflow.page <= 1 && !overflow.items.length, `Siparişler yatay taşıyor: ${JSON.stringify(overflow)}`);
            await card.getByRole('button', { name: 'Teslim edildi', exact: true }).click();
            await label.waitFor({ state: 'detached', timeout: 8000 });
          });
          const handed = await api.call('kasa', 'GET', `/orders/${orderId}`);
          assert(handed.items.filter((i) => i.stationId).every((i) => i.status === 'servis'), `Siparişler'den teslim edilmedi: ${handed.items.map((i) => i.status)}`);
        } finally {
          await api.call('patron', 'PUT', '/admin/settings', { serviceMode: 'masa' });
          await api.call('kasa', 'PUT', `/display/${display}`, { kind: 'idle' });
        }
      },
    ],
    [
      // Adisyon › İşlemler › Müşteri ekranı'ndan açılan yansıtma o adisyonda başlar: eskiden pencerenin ve yansıtmanın
      // ayrı tercih durumu vardı, adisyon ancak adisyon ekranı yeniden açılınca yansıyordu (18 Aralık 2026). Ekran
      // değişince adisyon yeni ekrana taşınır, eskisi boşa döner; yansıtma kapanınca ekran boş kalır. Kalem
      // gönderilmez (sepette bekler): adisyon boş kalır, sonunda nedensiz kapatılır
      'Müşteri ekranı: adisyonda İşlemler\'den açılan yansıtma o adisyonu hemen gösterir, Kasa 2 seçilince oraya taşınır, kapatınca boşa döner',
      async () => {
        assert(simple, 'seçeneksiz tek boy ürün bulunamadı');
        const o = await api.call('kasa', 'POST', '/orders', { type: 'tezgah' });
        // Müşteriye dönük ikinci cihaz: oturumsuz, "Kasa" ekranı (adressiz açılır)
        const ekran = await openContext(ctx.browser, 'tablet', null);
        /** Ekranın sunucudaki durumu `ok` olana dek (en çok 5 sn) okunur; olmazsa son okunan döner */
        const durum = async (code, ok) => {
          let s = null;
          for (let i = 0; i < 50; i++) {
            s = await api.call('', 'GET', `/public/display/${code}`);
            if (ok(s)) return s;
            await new Promise((r) => setTimeout(r, 100));
          }
          return s;
        };
        const adisyonda = (s) => s?.kind === 'order' && s.lines.some((l) => l.name === simple.name);
        try {
          for (const code of ['kasa', 'kasa-2']) await api.call('kasa', 'PUT', `/display/${code}`, { kind: 'idle' });
          await withPage(ctx, 'tablet', 'kasa', async (page) => {
            await go(ctx, page, `/adisyon/${o.id}`);
            await page.getByPlaceholder('Ürün ara').fill(simple.name);
            await page.getByRole('button', { name: new RegExp(`^${simple.shortName || simple.name}`) }).first().click();
            await page.getByRole('region', { name: 'Gönderilmedi' }).waitFor({ timeout: 8000 });
            await ekran.page.goto(`${ctx.server.base}/musteri-ekrani`, { waitUntil: 'domcontentloaded' });
            await settle(ekran.page);
            const kalem = ekran.page.getByText(simple.name, { exact: true });
            assert((await kalem.count()) === 0, 'yansıtma açılmadan müşteri ekranında adisyon var');

            await page.getByRole('button', { name: 'İşlemler', exact: true }).click();
            await page.getByRole('dialog', { name: 'İşlemler' }).getByRole('button', { name: /^Müşteri ekranı/ }).click();
            const d = page.getByRole('dialog', { name: 'Müşteri ekranı', exact: true });
            await d.getByRole('switch').click();
            // Adisyon ekranı yeniden açılmadan, pencere açıkken: ikinci cihazda bu adisyon
            const acik = await durum('kasa', adisyonda);
            assert(adisyonda(acik), `yansıtma açılınca adisyon müşteri ekranına gitmedi: ${JSON.stringify(acik)}`);
            await kalem.waitFor({ timeout: 8000 });

            // Kasa 2 seçilir: adisyon oraya taşınır, Kasa ekranı boşa döner
            await d.getByRole('group', { name: 'Hangi müşteri ekranı' }).getByRole('button', { name: 'Kasa 2', exact: true }).click();
            const tasindi = await durum('kasa-2', adisyonda);
            assert(adisyonda(tasindi), `Kasa 2 seçilince adisyon oraya gitmedi: ${JSON.stringify(tasindi)}`);
            await kalem.waitFor({ state: 'hidden', timeout: 8000 });
            const eski = await api.call('', 'GET', '/public/display/kasa');
            assert(eski.kind === 'idle', `eski ekran boşa dönmedi: ${eski.kind}`);

            // Yansıtma kapanır: Kasa 2 boşa döner, toplama süresinden (300 ms) sonra da boş kalır
            await d.getByRole('switch').click();
            const kapali = await durum('kasa-2', (s) => s?.kind === 'idle');
            assert(kapali?.kind === 'idle', `yansıtma kapanınca Kasa 2 boşa dönmedi: ${kapali?.kind}`);
            await page.waitForTimeout(1000);
            for (const code of ['kasa', 'kasa-2']) {
              const s = await api.call('', 'GET', `/public/display/${code}`);
              assert(s.kind === 'idle', `yansıtma kapalıyken ${code} ekranına adisyon gitti: ${s.kind}`);
            }
            await page.keyboard.press('Escape');
            await d.waitFor({ state: 'hidden', timeout: 5000 });
          });
          for (const p of ekran.problems) throw new Error(`müşteri ekranı: ${p}`);
        } finally {
          await ekran.context.close();
          for (const code of ['kasa', 'kasa-2']) await api.call('kasa', 'PUT', `/display/${code}`, { kind: 'idle' });
          await api.call('kasa', 'POST', `/orders/${o.id}/cancel`, { reason: '' });
        }
      },
    ],
    [
      'Yarı self servis: Öde harfli masa no sorar, kayıt sürerken ikinci Öde kalemi yinelemez, bar fişi ve çağrı ekranı masayı gösterir',
      async () => {
        assert(simple, 'seçeneksiz tek boy ürün bulunamadı');
        await api.call('patron', 'PUT', '/admin/settings', { serviceMode: 'yari_self' });
        try {
          let orderId = '';
          await withPage(ctx, 'tablet', 'kasa', async (page) => {
            await go(ctx, page, '/satis');
            await page.waitForURL(/\/adisyon\//, { timeout: 8000 });
            orderId = new URL(page.url()).pathname.split('/').pop();
            await page.getByPlaceholder('Ürün ara').fill(simple.name);
            await page.getByRole('button', { name: new RegExp(`^${simple.shortName || simple.name}`) }).first().click();
            await page.getByRole('button', { name: /^Öde · / }).click();
            const dialog = page.getByRole('dialog', { name: 'Masa no / numaratör' });
            await dialog.waitFor();
            // Masa adlarında harf var: klavyeyle "b", tuş takımıyla 12
            await dialog.getByLabel('Masa no').fill('b');
            await dialog.getByRole('button', { name: '1', exact: true }).click();
            await dialog.getByRole('button', { name: '2', exact: true }).click();
            const typed = await dialog.getByLabel('Masa no').inputValue();
            assert(typed === 'B12', `masa no alanı: ${typed}`);
            // Masa no kaydedilirken "Öde"ye yeniden basmak kalemleri bara ikinci kez göndermez
            await page.route('**/api/orders/*/numarator', async (route) => {
              await new Promise((r) => setTimeout(r, 1500));
              await route.continue();
            });
            await dialog.getByRole('button', { name: 'Devam', exact: true }).click();
            await page.getByRole('button', { name: /^Öde · / }).click({ force: true, noWaitAfter: true, timeout: 2000 }).catch(() => {});
            await page.getByRole('button', { name: 'Nakit', exact: true }).click();
            await page.getByRole('button', { name: 'Tam', exact: true }).click();
            await page.getByRole('button', { name: /Nakit al$/ }).click();
            await page.getByRole('heading', { name: 'Adisyon kapandı' }).waitFor({ timeout: 8000 });
            await page.getByText('Masaya götürülecek', { exact: true }).waitFor();
            await page.getByText('Masa B12', { exact: true }).first().waitFor();
            await page.screenshot({ path: `${ROOT}/e2e/out/tablet-kasa-yari-self.png` });
          });
          const order = await api.call('kasa', 'GET', `/orders/${orderId}`);
          assert(order.numarator === 'B12' && order.status === 'kapali', `masa no kaydedilmedi: ${order.numarator} ${order.status}`);
          const sentQty = order.items.filter((i) => !i.voided).reduce((a, i) => a + i.qty, 0);
          assert(sentQty === 1, `kalem bara ${sentQty} kez gitti`);
          const tickets = await api.call('bar', 'GET', '/kitchen');
          const ticket = tickets.find((t) => t.orderId === orderId);
          assert(ticket?.label === 'Masa B12' && ticket.numarator === 'B12', `bar fişinde masa yok: ${ticket?.label}`);
          const board = await api.call('', 'GET', '/public/board');
          const entry = [...board.preparing, ...board.ready].find((e) => e.id === orderId);
          assert(entry?.table === 'B12', `çağrı ekranında masa yok: ${JSON.stringify(entry)}`);
          await withPage(ctx, 'tablet', 'bar', async (page) => {
            await go(ctx, page, '/mutfak');
            await page.getByText('Masa B12', { exact: true }).first().waitFor({ timeout: 8000 });
          });
        } finally {
          await api.call('patron', 'PUT', '/admin/settings', { serviceMode: 'masa' });
        }
      },
    ],
    [
      'Tablette kasiyer: personel yemeğini garsonun adına ödenmez kapatır (kişi seçilmeden olmaz, neden önerilir), müdür onaylar',
      async () => {
        const table = seed.tables[5];
        const o = await api.call('kasa', 'POST', '/orders', { type: 'masa', tableId: table.id, guests: 1 });
        await api.call('kasa', 'POST', `/orders/${o.id}/items`, { items: [{ productId: simple.id, qty: 2 }] });
        await withPage(ctx, 'tablet', 'kasa', async (page) => {
          await go(ctx, page, `/adisyon/${o.id}`);
          await page.getByRole('button', { name: 'İşlemler', exact: true }).click();
          await page.getByRole('button', { name: /^Ödenmez kapat/ }).click();
          const reason = page.getByRole('dialog', { name: 'Ödenmez kapat · kimin adına?' });
          // Kişi seçilmeden yazılmaz
          await reason.getByRole('button', { name: 'Ödenmez kapat', exact: true }).click();
          await reason.getByText('Kimin adına yazılacağını seçin').waitFor();
          await reason.getByRole('group', { name: 'Personel', exact: true }).getByRole('button', { name: /^Garson/ }).click();
          // Personel seçilince neden "Personel yemeği" önerilir
          await reason.getByRole('button', { name: 'Personel yemeği', exact: true, pressed: true }).waitFor();
          const small = await smallTargets(page);
          assert(!small.length, `44 px altı: ${small.join(', ')}`);
          await page.screenshot({ path: `${ROOT}/e2e/out/tablet-kasa-odenmez-kisi.png` });
          await reason.getByRole('button', { name: 'Ödenmez kapat', exact: true }).click();
          const approval = page.getByRole('dialog', { name: 'Yetkili onayı' });
          for (const d of PINS.mudur) await approval.getByRole('button', { name: d, exact: true }).click();
          await approval.getByRole('button', { name: 'Onayla', exact: true }).click();
          await page.waitForURL((u) => !u.pathname.startsWith('/adisyon/'), { timeout: 8000 });
        }, [/istek 403: POST \/api\/orders\/[^/]+\/comp/, /konsol: Failed to load resource: .*403/]);
        const closed = await api.call('mudur', 'GET', `/orders/${o.id}`);
        assert(closed.status === 'kapali' && closed.total === 0, `adisyon kapanmadı: ${closed.status} ${closed.total}`);
        assert(closed.items.every((i) => i.compKind === 'odenmez' && i.compReason === 'Personel yemeği'), 'kalemler ödenmez değil');
        assert(closed.compPerson?.name === 'Garson' && closed.items.every((i) => i.compPerson?.name === 'Garson'), `ödenmez garsona yazılmadı: ${JSON.stringify(closed.compPerson)}`);
      },
    ],
    [
      // İnceleme (23 Kas 2026): iade tutarı ekranda indirim düşülmüş görünür, sunucunun yazdığıyla aynı; son alınan
      // ödemeden (kart) geri verilir; kasiyerin yetkisi yok, müdür PIN'iyle onaylar
      'Telefonda kasiyer: kapanmış siparişte kalem iadesi, ekrandaki tutar ve ödeme yolu sunucununkiyle aynı',
      async () => {
        const latte = seed.boot.products.find((p) => p.name === 'Latte');
        const nakit = seed.boot.paymentMethods.find((m) => m.kind === 'nakit');
        const kart = seed.boot.paymentMethods.find((m) => m.zField === 'card');
        let o = await api.call('kasa', 'POST', '/orders', { type: 'tezgah', reuse: null });
        o = await api.call('kasa', 'POST', `/orders/${o.id}/items`, { items: [{ productId: latte.id, size: 'M', qty: 3 }] });
        o = await api.call('mudur', 'POST', `/orders/${o.id}/discount`, { type: 'percent', value: 10, reason: 'Kampanya' });
        const half = Math.floor(o.total / 2);
        await api.call('kasa', 'POST', `/orders/${o.id}/payments`, { methodId: nakit.id, amount: half });
        await api.call('kasa', 'POST', `/orders/${o.id}/payments`, { methodId: kart.id, amount: o.total - half });
        const expected = o.total - Math.round(latte.price * 2 * 0.9);
        const money = (k) => `₺${(k / 100).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
        await withPage(ctx, 'telefon', 'kasa', async (page) => {
          await go(ctx, page, '/siparisler');
          await page.getByRole('tab', { name: /^Kapanan/ }).click();
          await page.locator(`[data-order-card][data-order-id="${o.id}"]`).click();
          await page.getByRole('button', { name: 'Kalem iade et', exact: true }).click();
          const dialog = page.getByRole('dialog', { name: 'Kalem iade et' });
          await dialog.getByRole('button', { name: /bir artır$/ }).first().click();
          await dialog.getByText(money(expected), { exact: true }).first().waitFor();
          await dialog.getByRole('textbox', { name: 'İade nedeni' }).fill('Soğuk geldi');
          await dialog.getByRole('button', { name: `${money(expected)} iade et`, exact: true }).click();
          const approval = page.getByRole('dialog', { name: 'Yetkili onayı' });
          for (const d of PINS.mudur) await approval.getByRole('button', { name: d, exact: true }).click();
          await approval.getByRole('button', { name: 'Onayla', exact: true }).click();
          await page.getByText(`${money(expected)} iade edildi`, { exact: false }).first().waitFor({ timeout: 8000 });
        }, [/istek 403: POST \/api\/orders\/[^/]+\/refund-items/, /konsol: Failed to load resource: .*403/]);
        const done = await api.call('mudur', 'GET', `/orders/${o.id}`);
        assert(done.status === 'kapali' && done.total === o.total - expected, `iade yazılmadı: ${done.status} ${done.total}`);
        const live = done.payments.filter((p) => !p.refundedAt);
        const byField = Object.fromEntries(live.map((p) => [p.zField, p.amount]));
        assert(byField.cash === half && byField.card === o.total - half - expected, `geri verilen yol yanlış: ${JSON.stringify(byField)}`);
      },
    ],
    [
      'Tablette müdür: ödeme ekranından dökülen siparişi zayi kapatır',
      async () => {
        const o = await api.call('kasa', 'POST', '/orders', { type: 'tezgah' });
        await api.call('kasa', 'POST', `/orders/${o.id}/items`, { items: [{ productId: simple.id, qty: 1 }] });
        await withPage(ctx, 'tablet', 'mudur', async (page) => {
          await go(ctx, page, `/adisyon/${o.id}`);
          await page.getByRole('button', { name: /^Öde · / }).click();
          await page.getByRole('button', { name: 'Zayi', exact: true }).click();
          const reason = page.getByRole('dialog', { name: 'Zayi kapat' });
          await reason.getByRole('button', { name: 'Döküldü', exact: true }).click();
          await page.screenshot({ path: `${ROOT}/e2e/out/tablet-mudur-zayi.png` });
          await reason.getByRole('button', { name: 'Zayi kapat', exact: true }).click();
          await reason.waitFor({ state: 'detached', timeout: 8000 });
        });
        const closed = await api.call('kasa', 'GET', `/orders/${o.id}`);
        assert(closed.status === 'kapali' && closed.total === 0, `adisyon kapanmadı: ${closed.status} ${closed.total}`);
        assert(closed.items.every((i) => i.compKind === 'zayi' && i.compReason === 'Döküldü'), 'kalemler zayi değil');
      },
    ],
    [
      'Telefonda kasiyer: Türk kahvesinin Büyük düğmesi şekeri sorar (önseçim yok, seçilene kadar Ekle kapalı); Latte boy düğmesiyle hemen eklenir, "Seçenekli her üründe" ayarında o da sorar',
      async () => {
        const boot = await api.call('kasa', 'GET', '/bootstrap');
        const { M, L } = boot.settings.sizeLabels;
        const latte = boot.products.find((p) => p.name === 'Latte');
        // Kısa adı önceki akışta değişti: kart güncel adla, boy düğmeleri kartın içinden
        const latteTile = (page) => page.getByRole('button', { name: `${latte.shortName?.trim() || latte.name} seçenekleri`, exact: true }).locator('xpath=..');
        const o = await api.call('kasa', 'POST', '/orders', { type: 'tezgah' });
        try {
          await withPage(ctx, 'telefon', 'kasa', async (page) => {
            await go(ctx, page, `/adisyon/${o.id}`);
            await page.getByPlaceholder('Ürün ara').fill('Türk Kahvesi');
            await page.getByRole('button', { name: new RegExp(`^${L} `) }).first().click();
            const modal = page.getByRole('dialog', { name: 'Türk Kahvesi' });
            await modal.waitFor({ timeout: 8000 });
            assert((await modal.getByRole('button', { name: new RegExp(`^${L}`) }).getAttribute('aria-pressed')) === 'true', 'dokunulan boy seçili gelmedi');
            for (const name of ['Sade', 'Az şekerli', 'Orta', 'Şekerli']) assert((await modal.getByRole('button', { name, exact: true }).getAttribute('aria-pressed')) === 'false', `şekerde önseçim: ${name}`);
            await modal.getByText('Zorunlu', { exact: true }).waitFor();
            await modal.getByText('Şeker seçin', { exact: true }).waitFor();
            assert(await modal.getByRole('button', { name: /^Ekle/ }).isDisabled(), 'şeker seçilmeden Ekle açık');
            await page.screenshot({ path: `${ROOT}/e2e/out/telefon-kasa-zorunlu-secenek.png` });
            const overflow = await overflowReport(page);
            assert(overflow.page <= 1 && !overflow.items.length, `yatay taşma: ${JSON.stringify(overflow)}`);
            // Yalnız pencerenin hedefleri: telefonda arkasında kalan ürün kartları da sayılırdı
            const small = await modal.locator('button').evaluateAll((els) => els.filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && Math.min(r.width, r.height) + 0.5 < 44; }).map((e) => e.textContent.trim()));
            assert(!small.length, `44 px altı: ${small.join(', ')}`);
            await modal.getByRole('button', { name: 'Sade', exact: true }).click();
            assert((await modal.getByText('Şeker seçin', { exact: true }).count()) === 0, 'şeker seçildi ama uyarı duruyor');
            await modal.getByRole('button', { name: /^Ekle/ }).click();
            await modal.waitFor({ state: 'detached' });
            // Zorunlu seçimi olmayan iki boylu ürün: boy düğmesi pencere açmadan ekler
            await page.getByPlaceholder('Ürün ara').fill('Latte');
            await latteTile(page).getByRole('button', { name: new RegExp(`^${M} `) }).click();
            assert((await page.getByRole('dialog').count()) === 0, 'Latte için pencere açıldı');
            await page.getByRole('button', { name: /^Bara gönder \(/ }).click();
            await page.getByRole('button', { name: /^Bara gönder \(/ }).waitFor({ state: 'detached', timeout: 8000 });
          });
          const sent = await api.call('kasa', 'GET', `/orders/${o.id}`);
          const rows = sent.items.map((i) => `${i.name} ${i.size} ${i.optionsText}`.trim());
          assert(rows.includes('Türk Kahvesi L Sade') && sent.items.some((i) => i.productId === latte.id && i.size === 'M'), `adisyonda beklenen kalemler yok: ${rows.join(', ')}`);
          // Patron "Seçenekli her üründe"yi seçer: Latte'nin boy düğmesi de pencereyi açar
          await withPage(ctx, 'bilgisayar', 'patron', async (page) => {
            await go(ctx, page, '/yonetim/ayarlar');
            await page.getByRole('button', { name: 'Seçenekli her üründe', exact: true }).click();
            await page.getByRole('button', { name: 'Kaydet', exact: true }).first().click();
            await page.getByText('Ayarlar kaydedildi').waitFor({ timeout: 8000 });
          });
          const after = await api.call('kasa', 'GET', '/bootstrap');
          assert(after.settings.askOptions === 'hep', `ayar kaydedilmedi: ${after.settings.askOptions}`);
          await withPage(ctx, 'telefon', 'kasa', async (page) => {
            await go(ctx, page, `/adisyon/${o.id}`);
            await page.getByPlaceholder('Ürün ara').fill('Latte');
            await latteTile(page).getByRole('button', { name: new RegExp(`^${L} `) }).click();
            const modal = page.getByRole('dialog', { name: latte.name });
            await modal.waitFor({ timeout: 8000 });
            assert(!(await modal.getByRole('button', { name: /^Ekle/ }).isDisabled()), 'isteğe bağlı seçenekte Ekle kapalı');
            await page.keyboard.press('Escape');
            await modal.waitFor({ state: 'detached' });
          });
        } finally {
          await api.call('patron', 'PUT', '/admin/settings', { askOptions: 'zorunlu' });
        }
      },
    ],
    [
      // Taramanın kasası siteye bağlı değil (LAFFOGATO_URL yok): masa QR'ı sitenin masa adresini bastığı için Masa planı'nda
      // QR düğmeleri, sitedeki masa adı ve adres görünmez (DS-2, Ş-E9). Kod üretimi ve yenilemesi sunucuda aynı. Siteli
      // kasada QR üretimi, kart önizlemesi ve adres: e2e/sitesiz.mjs (siteli karşılaştırma)
      'Bilgisayarda patron: site bağı olmayan kasada Masa planı\'nda QR düğmesi, sitedeki masa adı ve sitenin adresi yok; masa kodu sunucuda üretilir ve yenilenir',
      async () => {
        // Plan ilk bölümle açılır: o bölümün ilk etkin masası
        const floor = await api.call('patron', 'GET', '/admin/floor');
        const table = floor.tables.find((x) => x.sectionId === floor.sections[0].id && x.active && x.kind === 'masa');
        assert(table, 'ilk bölümde masa yok');
        await withPage(ctx, 'bilgisayar', 'patron', async (page) => {
          await go(ctx, page, '/yonetim/masa-plani');
          await page.locator(`[data-table-id="${table.id}"]`).click();
          await page.getByRole('heading', { name: table.name, exact: true }).waitFor({ timeout: 8000 });
          for (const name of ['QR üret', 'Kartı yazdır', 'Masa kartlarını yazdır']) assert((await page.getByRole('button', { name, exact: true }).count()) === 0, `sitesiz kasada "${name}" görünüyor`);
          assert((await page.getByRole('button', { name: /^Eksik QR/ }).count()) === 0, 'sitesiz kasada "Eksik QR’ları üret" görünüyor');
          assert((await page.getByText('Sitedeki masa adı').count()) === 0, 'sitesiz kasada sitedeki masa adı görünüyor');
          assert(!/laffogato\.net/i.test(await page.locator('main').innerText()), 'sitesiz kasada sitenin adresi görünüyor');
          await page.screenshot({ path: `${ROOT}/e2e/out/bilgisayar-patron-masa-qr.png` });
        });
        await api.call('patron', 'POST', `/admin/tables/${table.id}/qr`, {});
        const boot = await api.call('kasa', 'GET', '/bootstrap');
        const row = boot.tables.find((t) => t.id === table.id);
        assert(/^[0-9A-HJKMNP-TV-Z]{10}$/.test(row?.qrCode ?? ''), `masa kodu üretilmedi: ${row?.qrCode}`);
        const rotated = await api.call('patron', 'POST', `/admin/tables/${table.id}/qr`, { rotate: true });
        assert(rotated.qrCode && rotated.qrCode !== row.qrCode, 'kod yenilenmedi');
      },
    ],
    [
      'Bilgisayarda kasiyer: Yemeksepeti deneme siparişini şeritten kabul eder; kuryeye verince platform ödemesiyle kapanır',
      async () => {
        await api.call('patron', 'PUT', '/platforms/yemeksepeti', { mode: 'deneme' });
        const { id } = await api.call('kasa', 'POST', '/platforms/yemeksepeti/test-order', { courier: 'platform' });
        await withPage(ctx, 'bilgisayar', 'kasa', async (page) => {
          await go(ctx, page, '/masalar');
          await page.getByRole('button', { name: /Platform siparişi onay bekliyor/ }).click();
          const dialog = page.getByRole('dialog', { name: 'Onay bekleyen platform siparişleri' });
          await dialog.getByRole('button', { name: /^Kabul et · \d+ dk$/ }).click();
          await dialog.waitFor({ state: 'detached', timeout: 8000 });
          await go(ctx, page, '/siparisler');
          await page.getByText('Yemeksepeti', { exact: false }).first().waitFor({ timeout: 8000 });
        });
        const row = (await api.call('kasa', 'GET', '/platforms')).orders.find((o) => o.id === id);
        assert(row?.status === 'kabul' && row.orderId, `kabul edilmedi: ${row?.status}`);
        await api.call('kasa', 'POST', `/orders/${row.orderId}/delivery`, { deliveryStatus: 'yolda' });
        const o = await api.call('patron', 'GET', `/orders/${row.orderId}`);
        assert(o.status === 'kapali' && o.payments[0]?.methodName === 'Yemeksepeti', `platform ödemesiyle kapanmadı: ${o.status}`);
        await api.call('patron', 'PUT', '/platforms/yemeksepeti', { mode: 'kapali' });
      },
    ],
    [
      'Tablette bar: Hazır sekmesinde siparişi teslim eder, çağrı ekranından düşer; Geri al geri getirir; Geçmiş\'ten yeniden teslim eder ve numarayla bulur',
      async () => {
        const latte = seed.boot.products.find((p) => p.name === 'Latte');
        const o = await api.call('kasa', 'POST', '/orders', { type: 'tezgah' });
        const sent = await api.call('kasa', 'POST', `/orders/${o.id}/items`, { items: [{ productId: latte.id, size: 'M', qty: 1 }] });
        await api.call('bar', 'POST', '/kitchen/status', { itemIds: sent.items.map((i) => i.id), status: 'hazir' });
        const onBoard = async () => {
          const board = await api.call('', 'GET', '/public/board');
          return board.ready.some((e) => e.id === o.id);
        };
        assert(await onBoard(), 'hazır sipariş çağrı ekranında yok');
        await withPage(ctx, 'tablet', 'bar', async (page) => {
          await go(ctx, page, '/mutfak');
          await page.getByRole('tab', { name: /^Hazır/ }).click();
          const card = page.locator('article', { hasText: `Tezgâh #${o.no}` });
          await card.waitFor({ timeout: 8000 });
          await page.screenshot({ path: `${ROOT}/e2e/out/tablet-bar-hazir-sekmesi.png` });
          const overflow = await overflowReport(page);
          assert(overflow.page <= 1 && !overflow.items.length, `yatay taşma: ${JSON.stringify(overflow)}`);
          const small = await smallTargets(page);
          assert(!small.length, `44 px altı: ${small.join(', ')}`);
          await card.getByRole('button', { name: 'Teslim edildi', exact: true }).click();
          await card.waitFor({ state: 'detached', timeout: 8000 });
          const toast = page.getByRole('status').filter({ hasText: `Tezgâh #${o.no} teslim edildi` });
          await toast.waitFor({ timeout: 5000 });
          assert(!(await onBoard()), 'teslim edilen sipariş çağrı ekranından düşmedi');
          await page.screenshot({ path: `${ROOT}/e2e/out/tablet-bar-teslim-geri-al.png` });
          await toast.getByRole('button', { name: 'Geri al', exact: true }).click();
          await card.waitFor({ timeout: 8000 });
          assert(await onBoard(), 'geri alınan sipariş çağrı ekranına dönmedi');
          const back = await api.call('kasa', 'GET', `/orders/${o.id}`);
          assert(back.items.every((i) => i.status === 'hazir'), `kalem hazıra dönmedi: ${back.items.map((i) => i.status).join(', ')}`);

          // Geçmiş'te hazır kalemli fiş Geri al'ın yanında Teslim edildi taşır: teslimi geri alınan eski sipariş (Hazır
          // sekmesinde 30 dakika) buradan yeniden teslim edilir
          await page.getByRole('tab', { name: /^Geçmiş/ }).click();
          const past = page.locator('article', { hasText: `Tezgâh #${o.no}` });
          await past.getByRole('button', { name: 'Teslim edildi', exact: true }).waitFor({ timeout: 8000 });
          assert((await past.getByRole('button', { name: 'Geri al', exact: true }).count()) === 1, 'Geçmiş fişinde Geri al yok');
          await past.scrollIntoViewIfNeeded();
          await page.screenshot({ path: `${ROOT}/e2e/out/tablet-bar-gecmis-teslim.png` });
          const smallPast = await smallTargets(page);
          assert(!smallPast.length, `44 px altı: ${smallPast.join(', ')}`);
          await past.getByRole('button', { name: 'Teslim edildi', exact: true }).click();
          await past.getByRole('button', { name: 'Teslim edildi', exact: true }).waitFor({ state: 'detached', timeout: 8000 });
          // Künye: hazırlayan ve teslim eden görünür; numarayla aranınca yalnız bu fiş kalır
          await past.getByText('Teslim', { exact: true }).waitFor({ timeout: 8000 });
          await page.getByRole('searchbox', { name: 'Bugünkü fişlerde ara' }).fill(`#${o.no}`);
          await page.getByRole('status').filter({ hasText: /fiş bulundu/ }).waitFor({ timeout: 8000 });
          assert((await page.locator('article', { hasText: `Tezgâh #${o.no}` }).count()) === 1, 'aranan fiş Geçmiş\'te yok');
        });
        assert(!(await onBoard()), 'Geçmiş\'ten teslim edilen sipariş çağrı ekranında');
        const handed = await api.call('kasa', 'GET', `/orders/${o.id}`);
        assert(handed.items.every((i) => i.status === 'servis'), `Geçmiş'ten teslim edilmedi: ${handed.items.map((i) => i.status).join(', ')}`);
      },
    ],
    [
      'Telefonda kasiyer: hazır gel-al siparişini Siparişler\'den, tezgâh satışını adisyondan teslim eder',
      async () => {
        const latte = seed.boot.products.find((p) => p.name === 'Latte');
        const pickup = await api.call('kasa', 'POST', '/orders', { type: 'gelal', deliveryName: 'Selin Bulut' });
        const p1 = await api.call('kasa', 'POST', `/orders/${pickup.id}/items`, { items: [{ productId: latte.id, size: 'M', qty: 1 }] });
        const counter = await api.call('kasa', 'POST', '/orders', { type: 'tezgah' });
        const c1 = await api.call('kasa', 'POST', `/orders/${counter.id}/items`, { items: [{ productId: latte.id, size: 'L', qty: 2 }] });
        await api.call('bar', 'POST', '/kitchen/status', { itemIds: [...p1.items, ...c1.items].map((i) => i.id), status: 'hazir' });
        await withPage(ctx, 'telefon', 'kasa', async (page) => {
          await go(ctx, page, '/siparisler');
          // Sipariş kartı kendi işaretinden bulunur (biçim sınıfı değişince akış bozulmasın)
          const card = page.locator('[data-order-card]', { hasText: `Selin Bulut #${pickup.no}` }).filter({ has: page.getByRole('button', { name: 'Teslim edildi' }) });
          await card.waitFor({ timeout: 8000 });
          // Kasanın gel-al siparişinde aşama düğmesi ("Hazır") o arada gizli: tek düğme
          assert((await card.getByRole('button', { name: 'Hazır', exact: true }).count()) === 0, 'gel-al kartında ikinci aşama düğmesi var');
          await card.scrollIntoViewIfNeeded();
          await page.screenshot({ path: `${ROOT}/e2e/out/telefon-kasa-siparisler-hazir.png` });
          let overflow = await overflowReport(page);
          assert(overflow.page <= 1 && !overflow.items.length, `yatay taşma: ${JSON.stringify(overflow)}`);
          let small = await smallTargets(page);
          assert(!small.length, `44 px altı: ${small.join(', ')}`);
          await card.getByRole('button', { name: 'Teslim edildi', exact: true }).click();
          await page.getByRole('status').filter({ hasText: `Selin Bulut #${pickup.no} teslim edildi` }).waitFor({ timeout: 5000 });

          await go(ctx, page, `/adisyon/${counter.id}`);
          await page.getByRole('button', { name: /^Sepet: / }).click();
          await page.getByText('2 ürün hazır', { exact: true }).waitFor({ timeout: 8000 });
          await page.screenshot({ path: `${ROOT}/e2e/out/telefon-kasa-adisyon-hazir.png` });
          overflow = await overflowReport(page);
          assert(overflow.page <= 1 && !overflow.items.length, `yatay taşma: ${JSON.stringify(overflow)}`);
          small = await smallTargets(page);
          assert(!small.length, `44 px altı: ${small.join(', ')}`);
          await page.getByRole('button', { name: 'Teslim edildi', exact: true }).click();
          await page.getByText('2 ürün hazır', { exact: true }).waitFor({ state: 'detached', timeout: 8000 });
        });
        const p = await api.call('kasa', 'GET', `/orders/${pickup.id}`);
        assert(p.deliveryStatus === 'teslim' && p.items.every((i) => i.status === 'servis'), `gel-al teslim edilmedi: ${p.deliveryStatus}`);
        const c = await api.call('kasa', 'GET', `/orders/${counter.id}`);
        assert(c.items.every((i) => i.status === 'servis'), `tezgâh satışı teslim edilmedi: ${c.items.map((i) => i.status).join(', ')}`);
      },
    ],
    [
      'Telefonda kilit ekranı: garson PIN’iyle oturum açar; mesai sekmesi ve satırı yok',
      async () => {
        await withPage(ctx, 'telefon', null, async (page) => {
          await go(ctx, page, '/giris');
          assert(!(await page.getByRole('button', { name: 'Mesai', exact: true }).count()), 'kilit ekranında Mesai sekmesi var');
          for (const d of PINS.garson) await page.getByRole('button', { name: d, exact: true }).click();
          if (PINS.garson.length < 6) await page.getByRole('button', { name: 'Giriş', exact: true }).click();
          // Kökten açılış ekranına yönlendirme (/ → /masalar) bitmeden açılan menü o geçişte kapanır: son adres beklenir
          await page.waitForURL((u) => u.pathname !== '/giris' && u.pathname !== '/', { timeout: 8000 });
          await page.getByRole('button', { name: /menüsü$/ }).first().click();
          await page.getByRole('button', { name: /^Ekranı kilitle/ }).waitFor({ timeout: 8000 });
          assert(!(await page.getByRole('button', { name: /^Mesaiyi/ }).count()), 'kullanıcı menüsünde mesai satırı var');
        });
        // Personel çekmecesindeki kayıt (önceki akış) garsonun oturumlarını kapatır: yeni oturum
        api.tokens.garson = (await api.call('', 'POST', '/auth/login', { pin: PINS.garson })).token;
      },
    ],
    [
      'Tablette kasiyer: kasayı devreder (toplam tutar, devralan çipi), garson PIN’iyle devralır',
      () =>
        withPage(ctx, 'tablet', 'kasa', async (page) => {
          await go(ctx, page, '/kasa');
          await page.getByRole('button', { name: 'Kasayı devret', exact: true }).click();
          const dialog = page.getByRole('dialog', { name: 'Kasayı devret' });
          // Banknot banknot sayım varsayılan kapalı: sayaç yalnız toplam tutar ("Adet adet" sekmesi yok)
          assert(!(await dialog.getByRole('button', { name: 'Adet adet', exact: true }).count()), 'banknot sayımı kapalıyken Adet adet göründü');
          await dialog.getByRole('textbox', { name: 'Çekmecedeki nakit' }).fill('1000');
          // Devralan seçilmeden ara sayım; seçilince düğme devir olur ve PIN alanı açılır
          await dialog.getByRole('button', { name: /^Ara sayımı kaydet/ }).waitFor({ timeout: 5000 });
          await dialog.getByRole('group', { name: 'Devralan' }).getByRole('button', { name: 'Garson', exact: true }).click();
          await dialog.getByLabel(/^Devralanın PIN/).fill(PINS.garson);
          await dialog.getByRole('button', { name: /^Kasayı devret ·/ }).click();
          await dialog.waitFor({ state: 'detached', timeout: 8000 });
          const counts = await api.call('kasa', 'GET', '/cash/shift-counts');
          const last = counts.at(-1);
          assert(last && last.toUserName === 'Garson' && last.confirmed && last.counted === 100000, `vardiya devri yazılmadı: ${JSON.stringify(last)}`);
          await page.getByText('Vardiya devirleri').waitFor({ timeout: 8000 });
        }),
    ],
    [
      // KASA-24S: yanlış yazılan açılış nakdi Kasa'dan düzeltilir. Günü açan kasiyer bile kasa devredildikten (vardiya
      // sayımı) sonra yetkili PIN'i ister; kör kasiyere beklenenden ₺1,00 ve üstü farkta sunucu nedeni sorar (tutar ve yön
      // söylemeden). Günü kasiyerin açtığı ve beklenen açılış veritabanında kurulur; akıştan sonra açılış (müdürün
      // düzeltmesiyle) ve bu alanlar eski hâline döner, sonraki akışların tutarları değişmez
      'Tablette kasiyer: kasa devredildikten sonra açılış nakdini düzeltir; müdürün PIN’i ve farkın nedeniyle yazılır, vardiya sayımı kayar',
      async () => {
        const kasaId = (await api.call('kasa', 'GET', '/auth/me')).id;
        const garsonId = (await api.call('garson', 'GET', '/auth/me')).id;
        const now = await api.call('mudur', 'GET', '/cash/day');
        assert(now.day && !now.day.closedAt, 'açık gün yok');
        const dayId = now.day.id;
        const from = now.day.openingCash;
        const to = Math.round(from / 100) * 100 + 5000;
        const sqlite = new Database(join(ctx.server.dataDir, 'lafpos.db'));
        const cols = 'opened_by, expected_opening, opening_diff, opening_reason, opening_entered, opening_corrected_at';
        const orig = sqlite.prepare(`SELECT ${cols} FROM business_days WHERE id = ?`).get(dayId);
        let handoverId = null;
        try {
          sqlite.prepare('UPDATE business_days SET opened_by = ?, expected_opening = ? WHERE id = ?').run(kasaId, from, dayId);
          // Devir: kasiyer kasayı garsona devreder (devralanın PIN'iyle)
          ({ id: handoverId } = await api.call('kasa', 'POST', '/cash/shift-counts', { countedCash: now.summary.expectedCash, toUserId: garsonId, approverPin: PINS.garson }));
          const countOf = async () => (await api.call('mudur', 'GET', '/cash/shift-counts')).find((s) => s.id === handoverId);
          const handover = await countOf();
          assert(handover?.toUserName === 'Garson' && handover.confirmed, `devir yazılmadı: ${JSON.stringify(handover)}`);
          await withPage(
            ctx,
            'tablet',
            'kasa',
            async (page) => {
              await go(ctx, page, '/kasa');
              await page.getByRole('button', { name: 'Düzelt', exact: true }).click();
              const dialog = page.getByRole('dialog', { name: 'Açılış nakdini düzelt' });
              await dialog.waitFor();
              // Kör kasiyer: neden alanı sunucu sorana dek yok (beklenen açılış ekrana gelmez)
              assert(!(await dialog.getByRole('textbox', { name: /^Farkın nedeni/ }).count()), 'kör kasiyerde neden alanı baştan açık');
              for (const d of String(to / 100)) await dialog.getByRole('button', { name: d, exact: true }).click();
              const pin = async () => {
                const approval = page.getByRole('dialog', { name: 'Yetkili onayı' });
                // Günü açan kişi de olsa devirden sonra yetkili onayı
                await approval.getByText(/Vardiya sayımından sonra açılış nakdini düzeltmek yetkili onayı gerektirir/).waitFor({ timeout: 8000 });
                for (const d of PINS.mudur) await approval.getByRole('button', { name: d, exact: true }).click();
                await approval.getByRole('button', { name: 'Onayla', exact: true }).click();
                await approval.waitFor({ state: 'detached', timeout: 8000 });
              };
              await dialog.getByRole('button', { name: 'Düzeltmeyi kaydet', exact: true }).click();
              await pin();
              // Onaylı istek nedeni sorar: pencere açık kalır, açılış değişmez
              const reason = dialog.getByRole('textbox', { name: /^Farkın nedeni/ });
              await reason.waitFor({ timeout: 8000 });
              await dialog.getByText('Sayımınız beklenenden farklı; nedenini yazın').first().waitFor();
              assert(!(await dialog.getByText(/₺50,00|fazla|eksik/).count()), 'kör kasiyere fark söylendi');
              assert((await api.call('mudur', 'GET', '/cash/day')).day.openingCash === from, 'nedensiz düzeltme yazıldı');
              await page.screenshot({ path: `${ROOT}/e2e/out/tablet-kasa-acilis-duzelt-neden.png` });
              const overflow = await overflowReport(page);
              assert(overflow.page <= 1 && !overflow.items.length, `yatay taşma: ${JSON.stringify(overflow)}`);
              const small = await smallTargets(page);
              assert(!small.length, `44 px altı: ${small.join(', ')}`);
              await reason.fill('Bozuk para için kasaya para kondu');
              await dialog.getByRole('button', { name: 'Düzeltmeyi kaydet', exact: true }).click();
              await pin();
              await dialog.waitFor({ state: 'detached', timeout: 8000 });
              // Kasa ekranı yeni tutarı gösterir
              const shown = `₺${new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 2 }).format(to / 100)}`;
              await page.getByText(shown, { exact: true }).first().waitFor({ timeout: 8000 });
            },
            [/istek 403: POST \/api\/cash\/day\/opening/, /istek 422: POST \/api\/cash\/day\/opening/, /konsol: Failed to load resource: .*(403|422)/],
          );
          const after = await api.call('mudur', 'GET', '/cash/day');
          assert(after.day.openingCash === to, `açılış düzeltilmedi: ${after.day.openingCash}`);
          const audit = await api.call('patron', 'GET', '/admin/audit?limit=100');
          const fixed = audit.find((a) => a.action === 'day.opening_correct' && a.data?.dayId === dayId && a.data.to === to);
          assert(
            fixed?.userName === 'Kasa' && fixed.approverName === 'Müdür' && fixed.amount === to,
            `denetim kaydı (kim, onaylayan): ${JSON.stringify(fixed && { userName: fixed.userName, approverName: fixed.approverName, amount: fixed.amount })}`,
          );
          const d = fixed.data;
          assert(
            d.from === from && d.expected === from && d.diff === to - from && d.reason === 'Bozuk para için kasaya para kondu' && d.approver === 'Müdür' && d.via === 'kasa' && d.shiftCountsAdjusted >= 1,
            `denetim kaydı: ${JSON.stringify(d)}`,
          );
          const tried = audit.find((a) => a.action === 'day.opening_correct_attempt' && a.amount === to);
          assert(tried?.data?.blind === true, `nedensiz deneme denetimde değil: ${JSON.stringify(tried?.data)}`);
          // Devrin beklenen nakdi düzeltme kadar kayar, sayılan aynı
          const count = await countOf();
          assert(count?.counted === handover.counted && count.expected === handover.expected + (to - from), `vardiya sayımı kaymadı: ${JSON.stringify(count)} ← ${JSON.stringify(handover)}`);
        } finally {
          // Eski hâl: müdür (rakam görür, kendi yetkisiyle) açılışı geri yazar; alanlar veritabanında geri konur
          const back = await api.call('mudur', 'GET', '/cash/day');
          if (back.day?.id === dayId && back.day.openingCash !== from) await api.call('mudur', 'POST', '/cash/day/opening', { dayId, from: back.day.openingCash, openingCash: from });
          sqlite.prepare(`UPDATE business_days SET ${cols.split(', ').map((c) => `${c} = @${c}`).join(', ')} WHERE id = @id`).run({ ...orig, id: dayId });
          // Akışın devri silinir: sonraki akışlar günün vardiya sayımlarını bu akıştan önceki gibi görür
          if (handoverId) sqlite.prepare('DELETE FROM shift_counts WHERE id = ?').run(handoverId);
          sqlite.close();
        }
      },
    ],
    [
      // Sahibin isteği (29 Kasım 2026): gün sonu "açık adisyon var" deyince açık adisyonlar pencerenin başında listelenir,
      // "Hepsini kapat" onayla topluca kapatır. Patron (koyu telefon) tutarları görür; kasiyerin az önce açtıkları onda
      // "başka cihazda açık olabilir" diye elle kalır. Kör kasiyer (telefon): tutarsız liste, satırdan adisyon açılır ve
      // "Geri" pencereye not yerinde döner; boş silinir, ürünlü müdürün PIN'iyle iptal edilir, kısmi ödemeli elle kalır.
      // Kalanı tahsil edilince gün kapanır, Z'de iptal; gün sonraki akışlar için yeniden açılır
      'Gün sonunda açık adisyonlar: patron tutarlı listeyi görür; kör kasiyer adisyonu açıp döner, Hepsini kapat (müdür PIN’i), kısmi ödemeli elle kalır; gün kapanır, Z\'de iptal',
      async () => {
        const tlText = (k) => new Intl.NumberFormat('tr-TR', { style: 'currency', currency: 'TRY', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(k / 100);
        for (const o of await api.call('mudur', 'GET', '/orders')) {
          if (o.source === 'pos') await api.call('mudur', 'POST', `/orders/${o.id}/cancel`, { reason: 'Uçtan uca test' });
        }
        const latte = seed.boot.products.find((p) => p.name === 'Latte');
        const cash = seed.boot.paymentMethods.find((m) => m.name === 'Nakit');
        const empty = await api.call('kasa', 'POST', '/orders', { type: 'tezgah', note: 'E2E boş' });
        let items = await api.call('kasa', 'POST', '/orders', { type: 'tezgah', note: 'E2E toplu kapatma' });
        items = await api.call('kasa', 'POST', `/orders/${items.id}/items`, { items: [{ productId: latte.id, size: 'M', qty: 2 }] });
        let part = await api.call('kasa', 'POST', '/orders', { type: 'masa', tableId: (seed.tables[2] ?? seed.tables[0]).id, newCheck: true });
        part = await api.call('kasa', 'POST', `/orders/${part.id}/items`, { items: [{ productId: latte.id, size: 'L', qty: 1 }] });
        await api.call('kasa', 'POST', `/orders/${part.id}/payments`, { methodId: cash.id, amount: 1000, given: 1000 });
        const dayId = (await api.call('mudur', 'GET', '/cash/day')).day.id;
        const closeDialog = (page) => page.getByRole('dialog', { name: /^Gün sonu · Z/ });
        const checks = (close, n) => close.getByRole('region', { name: n == null ? /^Açık adisyonlar/ : new RegExp(`^Açık adisyonlar · ${n}$`) });
        const fits = async (page) => {
          const small = await smallTargets(page);
          assert(!small.length, `44 px altı: ${small.join(', ')}`);
          const overflow = await overflowReport(page);
          assert(overflow.page <= 1 && !overflow.items.length, `yatay taşma: ${JSON.stringify(overflow)}`);
        };

        // Patron (koyu tema, telefon): tutarlar listede; kasiyerin az önce dokunduğu adisyonlar elle kapatılacaklarda
        await withPage(ctx, 'koyu-telefon', 'patron', async (page) => {
          await go(ctx, page, '/kasa?gunsonu=1');
          const close = closeDialog(page);
          await close.waitFor({ timeout: 8000 });
          const list = checks(close, 3);
          await list.waitFor({ timeout: 8000 });
          await list.getByText(tlText(items.total), { exact: true }).waitFor();
          await list.getByText('Kasa az önce ürün ekledi; başka bir cihazda açık olabilir', { exact: true }).waitFor();
          await fits(page);
          await page.screenshot({ path: `${ROOT}/e2e/out/koyu-telefon-patron-gun-sonu-acik-adisyonlar.png` });
        });

        // Gün sonundaki adisyonlar saatlerdir açıktır: açılış ve kalemler 5 dakika geriye alınır (kalemi giren kişinin
        // iki dakikalık onaysız iptal penceresi ve "başka cihazda açık olabilir" süresi geçer)
        const sqlite = new Database(join(ctx.server.dataDir, 'lafpos.db'));
        try {
          for (const id of [empty.id, items.id, part.id]) {
            sqlite.prepare('UPDATE orders SET opened_at = opened_at - 300000 WHERE id = ?').run(id);
            sqlite.prepare('UPDATE order_items SET created_at = created_at - 300000, sent_at = sent_at - 300000 WHERE order_id = ?').run(id);
          }
        } finally {
          sqlite.close();
        }

        // Kör kasiyer (telefon)
        await withPage(
          ctx,
          'telefon',
          'kasa',
          async (page) => {
            await go(ctx, page, '/kasa?gunsonu=1');
            const close = closeDialog(page);
            await close.waitFor({ timeout: 8000 });
            const list = checks(close, 3);
            await list.waitFor({ timeout: 8000 });
            assert(!(await list.getByText(/₺/).count()), 'kör kasada açık adisyon tutarı göründü');
            await list.getByText('Elle kapatılacaklar · 1', { exact: true }).waitFor();
            await list.getByText(/^Ödemesinin bir kısmı alındı/).waitFor();
            await fits(page);
            await page.screenshot({ path: `${ROOT}/e2e/out/telefon-kasa-gun-sonu-acik-adisyonlar.png` });

            // Açık adisyon varken akış ilk adımda kalır ("Devam" kapalı); satırdan adisyon açılır, "Geri" pencereye döner
            assert(await close.getByRole('button', { name: 'Devam', exact: true }).isDisabled(), 'açık adisyon varken Devam açık');
            await list.getByRole('button', { name: `Tezgâh (#${items.no}) adisyonunu aç`, exact: true }).click();
            await page.waitForURL(`**/adisyon/${items.id}`, { timeout: 8000 });
            await page.getByRole('button', { name: 'Geri', exact: true }).click();
            await close.waitFor({ timeout: 8000 });
            await checks(close, 3).waitFor({ timeout: 8000 });

            // Hepsini kapat: boş silinir, ürünlü iptal (varsayılan); kasiyerin iptal yetkisi yok, müdürün PIN'i
            await list.getByRole('button', { name: /^Hepsini kapat/ }).click();
            const confirm = page.getByRole('dialog', { name: '2 açık adisyonu kapatmak istediğinize emin misiniz?', exact: true });
            await confirm.waitFor({ timeout: 5000 });
            await confirm.getByText('1 boş adisyon silinir', { exact: true }).waitFor();
            assert((await confirm.getByRole('radio', { name: /^İptal et/ }).getAttribute('aria-checked')) === 'true', 'varsayılan biçim iptal değil');
            await confirm.getByRole('radio', { name: /^Ödenmez yap/ }).getByText('Yetkiniz yok: yetkili PIN’i sorulur', { exact: true }).waitFor();
            assert(!(await confirm.getByText(/₺/).count()), 'kör kasada onayda tutar göründü');
            await fits(page);
            await page.screenshot({ path: `${ROOT}/e2e/out/telefon-kasa-gun-sonu-hepsini-kapat.png` });
            await confirm.getByRole('button', { name: '2 adisyonu kapat', exact: true }).click();
            await confirm.getByText('Bir neden seçin ya da yazın', { exact: true }).waitFor();
            await confirm.getByRole('textbox', { name: 'İptal nedeni' }).fill('Deneme adisyonu (e2e)');
            await confirm.getByRole('button', { name: '2 adisyonu kapat', exact: true }).click();
            const approval = page.getByRole('dialog', { name: 'Yetkili onayı' });
            await approval.waitFor({ timeout: 8000 });
            for (const d of PINS.mudur) await approval.getByRole('button', { name: d, exact: true }).click();
            await approval.getByRole('button', { name: 'Onayla', exact: true }).click();
            await confirm.waitFor({ state: 'detached', timeout: 8000 });
            await checks(close, 1).waitFor({ timeout: 8000 });
            assert(!(await checks(close, 1).getByRole('button', { name: /^Hepsini kapat/ }).count()), 'yalnız elle kapatılacak kaldı ama Hepsini kapat görünüyor');
            await page.screenshot({ path: `${ROOT}/e2e/out/telefon-kasa-gun-sonu-kisa-liste.png` });
          },
          [/istek 403: POST \/api\/cash\/open-orders\/close/, /konsol: Failed to load resource: .*403/],
        );
        assert((await api.call('mudur', 'GET', `/orders/${empty.id}`)).status === 'iptal', 'boş adisyon kapanmadı');
        assert((await api.call('mudur', 'GET', `/orders/${items.id}`)).status === 'iptal', 'ürünlü adisyon iptal edilmedi');
        assert((await api.call('mudur', 'GET', `/orders/${part.id}`)).status === 'acik', 'kısmi ödemeli adisyon toplu kapandı');
        const mudurId = seed.boot.users.find((u) => u.role === 'mudur').id;
        const audit = await api.call('patron', 'GET', '/admin/audit?limit=100');
        const cancel = audit.find((a) => a.action === 'order.cancel' && a.orderId === items.id);
        assert(cancel?.approverId === mudurId && /Deneme adisyonu \(e2e\)\)$/.test(cancel.message), `iptal denetimi: ${JSON.stringify(cancel)}`);

        // Kalan kasada tahsil edilir; açık adisyon kalmayınca akış doğrudan "Kasayı say"dan başlar, gün sayımsız kapanır:
        // sarı uyarı ve "Sayımsız kapat", sonuçta kör kasiyere sayımın girilmediği yazar
        const rest = await api.call('kasa', 'GET', `/orders/${part.id}`);
        await api.call('kasa', 'POST', `/orders/${part.id}/payments`, { methodId: cash.id, amount: rest.total - rest.paid, given: rest.total - rest.paid });
        await withPage(ctx, 'telefon', 'kasa', async (page) => {
          await go(ctx, page, '/kasa?gunsonu=1');
          const close = closeDialog(page);
          await close.waitFor({ timeout: 8000 });
          await close.getByRole('heading', { name: 'Kasayı say', exact: true }).waitFor({ timeout: 8000 });
          assert(!(await checks(close).count()), 'açık adisyon bölümü kaldı');
          await close.getByRole('button', { name: 'Şimdi sayamıyorum', exact: true }).click();
          await close.getByText('Sayım girilmeden kapanacak', { exact: true }).waitFor({ timeout: 5000 });
          await fits(page);
          await page.screenshot({ path: `${ROOT}/e2e/out/telefon-kasa-gun-sonu-sayimsiz.png` });
          await close.getByRole('button', { name: 'Sayımsız kapat', exact: true }).click();
          const done = page.getByRole('dialog', { name: /^Gün kapandı · Z/ });
          await done.waitFor({ timeout: 8000 });
          await done.getByText('Sayım girilmedi; kasa föyünü yönetici girer.', { exact: true }).waitFor();
          assert(!(await done.getByText(/₺/).count()), 'kör kasiyerin sonuç ekranında tutar göründü');
          await done.getByRole('button', { name: 'Bitti', exact: true }).click();
          await done.waitFor({ state: 'detached', timeout: 8000 });
        });
        const z = await api.call('mudur', 'GET', `/cash/days/${dayId}`);
        assert(z.day.closedAt && z.summary.openOrdersAtClose === 0 && z.summary.voided >= items.total, `Z: ${JSON.stringify({ closed: z.day.closedAt, voided: z.summary.voided, open: z.summary.openOrdersAtClose })}`);
        // Z raporunda iptal satırı (müdür, tablet: Kasa › Geçmiş günler)
        await withPage(ctx, 'tablet', 'mudur', async (page) => {
          await go(ctx, page, '/kasa');
          await page.getByRole('tab', { name: 'Geçmiş günler' }).click();
          await page.getByRole('button', { name: new RegExp(`^Z ${z.day.zNo}\\b`) }).first().click();
          // "Satış ve kasa dökümü"nde İptal satırı ve tutarı
          const line = page.getByRole('listitem').filter({ has: page.getByText(/^İptal\b/) }).filter({ hasText: tlText(z.summary.voided) });
          await line.first().scrollIntoViewIfNeeded({ timeout: 8000 });
          await page.screenshot({ path: `${ROOT}/e2e/out/tablet-mudur-gun-sonu-z-iptal.png` });
        });
        await api.call('mudur', 'POST', `/cash/days/${dayId}/reopen`, { reason: 'Uçtan uca test: gün sonunda açık adisyonlar' });
      },
    ],
    [
      // Sahibin isteği (28 Kasım 2026): gün sonu penceresi kapanmadan unutulan gider girilir. Hareket penceresi gün sonu
      // penceresinin üstünde açılır (aynı kayıt); girilen sayım silinmez, fark yeni beklenen nakde göre yeniden hesaplanır.
      // Günü kapatır (Z'de satır), sonra yeniden açar: sonraki akışlar açık günle sürer
      'Gün sonu üç adımda: kör kasiyer teslim ekler (rakam yok); müdür kasayı sayar, harcamayı ekler, sayım durur, fark yenilenir; devirde teslim edilen nakit, kime; Z\'de satırlar',
      async () => {
        const tlText = (k) => new Intl.NumberFormat('tr-TR', { style: 'currency', currency: 'TRY', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(k / 100);
        const closeDialog = (page) => page.getByRole('dialog', { name: /^Gün sonu · Z/ });
        // Gün sonu açık adisyon bırakmaz (akış tek başına da koşar: ASILPOS_E2E_FLOW); açık adisyon yoksa akış "Kasayı say"dan başlar
        for (const o of await api.call('mudur', 'GET', '/orders')) {
          if (o.source === 'pos') await api.call('mudur', 'POST', `/orders/${o.id}/cancel`, { reason: 'Uçtan uca test' });
        }
        // Kör kasiyer (telefon): teslimi pencereden ekler; ne pencerede ne yanıtlarda beklenen nakit var
        await withPage(ctx, 'telefon', 'kasa', async (page) => {
          await go(ctx, page, '/kasa?gunsonu=1');
          const close = closeDialog(page);
          await close.waitFor({ timeout: 8000 });
          await close.getByRole('heading', { name: 'Kasayı say', exact: true }).waitFor({ timeout: 8000 });
          await close.getByRole('heading', { name: 'Kasa hareketleri', exact: true }).waitFor();
          const day = page.waitForResponse((r) => r.url().endsWith('/api/cash/day') && r.request().method() === 'GET', { timeout: 8000 });
          await close.getByRole('button', { name: 'Teslim ekle', exact: true }).click();
          const dialog = page.getByRole('dialog', { name: 'Teslim', exact: true });
          await dialog.waitFor({ timeout: 5000 });
          for (const d of '250') await dialog.getByRole('button', { name: d, exact: true }).click();
          await dialog.getByRole('button', { name: 'Banka', exact: true }).click();
          await dialog.getByRole('textbox', { name: /^Açıklama/ }).fill('Gün sonu teslimi (e2e)');
          await dialog.getByRole('button', { name: 'Teslimi kaydet', exact: true }).click();
          await dialog.waitFor({ state: 'detached', timeout: 8000 });
          const blindDay = await (await day).json();
          assert(blindDay.blind === true && blindDay.summary === null, `kör kasaya özet gitti: ${JSON.stringify(blindDay.summary)}`);
          await close.getByText('Gün sonu teslimi (e2e)', { exact: true }).waitFor({ timeout: 8000 });
          assert(await close.isVisible(), 'gider eklenince gün sonu penceresi kapandı');
          for (const t of ['Beklenen nakit', 'Beklenen', 'Fark', 'Net ciro']) assert(!(await close.getByText(t, { exact: true }).count()), `kör kasada "${t}" göründü`);
          const small = await smallTargets(page);
          assert(!small.length, `44 px altı: ${small.join(', ')}`);
          const overflow = await overflowReport(page);
          assert(overflow.page <= 1 && !overflow.items.length, `yatay taşma: ${JSON.stringify(overflow)}`);
          await page.screenshot({ path: `${ROOT}/e2e/out/telefon-kasa-gun-sonu-teslim-eklendi.png` });
          await close.getByRole('button', { name: 'Vazgeç', exact: true }).click();
          await close.waitFor({ state: 'detached', timeout: 8000 });
        });
        const teslim = (await api.call('mudur', 'GET', '/cash/day')).movements.find((m) => m.description === 'Gün sonu teslimi (e2e)');
        assert(teslim?.kind === 'teslim' && teslim.amount === 25000 && teslim.recipientName === 'Banka', `teslim: ${JSON.stringify(teslim)}`);

        // Müdür (tablet, rakam görür)
        const open = await api.call('mudur', 'GET', '/cash/day');
        const dayId = open.day.id;
        const exp0 = open.summary.expectedCash;
        // Çekmece sayıldı: unutulan ₺80 fiş çekmecede yok, henüz girilmedi
        const counted = exp0 - 8000;
        const typed = (counted / 100).toFixed(2).replace('.', ',');
        // Devir: sayılanın bir kısmı (en çok ₺100, tam lira) bankaya teslim edilir, gerisi kasada kalır
        const give = Math.min(10000, Math.floor(counted / 200) * 100);
        const amountOf = (text) => Math.round(Number(text.replace(/\./g, '').replace(',', '.')) * 100);
        await withPage(ctx, 'tablet', 'mudur', async (page) => {
          await go(ctx, page, '/kasa?gunsonu=1');
          const close = closeDialog(page);
          await close.waitFor({ timeout: 8000 });
          await close.getByRole('heading', { name: 'Kasayı say', exact: true }).waitFor({ timeout: 8000 });
          // Bütün nakit tuş takımıyla (banknot banknot sayım kapalı: "Banknot banknot say" yok)
          assert(!(await close.getByRole('button', { name: 'Banknot banknot say', exact: true }).count()), 'banknot sayımı kapalıyken sayaç bağlantısı göründü');
          for (const ch of typed) await close.getByRole('button', { name: ch, exact: true }).click();
          const field = close.getByLabel('Çekmecedeki nakit', { exact: true });
          const shown = async () => ((await field.textContent()) ?? '').replace(/\s/g, '');
          await close.getByText('Beklenen nakit', { exact: true }).locator('xpath=..').getByText(tlText(exp0), { exact: true }).waitFor();
          await close.getByText('Kasada eksik', { exact: true }).waitFor();
          await close.getByText(`−${tlText(8000)}`, { exact: true }).first().waitFor();
          // Unutulan harcama pencereden: hareket penceresi üstte, gün sonu penceresi altta açık kalır
          await close.getByRole('button', { name: 'Harcama ekle', exact: true }).click();
          const dialog = page.getByRole('dialog', { name: 'Harcama', exact: true });
          await dialog.waitFor({ timeout: 5000 });
          await page.screenshot({ path: `${ROOT}/e2e/out/tablet-kasa-gun-sonu-harcama-ekle.png` });
          for (const d of '80') await dialog.getByRole('button', { name: d, exact: true }).click();
          await dialog.getByRole('textbox', { name: /^Açıklama/ }).fill('Unutulan fiş: temizlik (e2e)');
          await dialog.getByRole('button', { name: 'Harcamayı kaydet', exact: true }).click();
          await dialog.waitFor({ state: 'detached', timeout: 8000 });
          // Sayım yerinde, fark yeni beklenen nakde göre; beklenen ve liste yenilendi
          await close.getByText('Kasa tuttu', { exact: true }).waitFor({ timeout: 8000 });
          assert((await shown()) === tlText(counted).replace(/\s/g, ''), `sayım silindi: ${await shown()}`);
          await close.getByText('Beklenen nakit', { exact: true }).locator('xpath=..').getByText(tlText(exp0 - 8000), { exact: true }).waitFor();
          await close.getByText('Unutulan fiş: temizlik (e2e)', { exact: true }).waitFor();
          const small = await smallTargets(page);
          assert(!small.length, `44 px altı: ${small.join(', ')}`);
          const overflow = await overflowReport(page);
          assert(overflow.page <= 1 && !overflow.items.length, `yatay taşma: ${JSON.stringify(overflow)}`);
          await page.screenshot({ path: `${ROOT}/e2e/out/tablet-kasa-gun-sonu-harcama-eklendi.png` });

          // Devredecek nakit: "Teslim edilen nakit" yazılınca "Kasada kalan" kendiliğinden dolar; teslimde "Kime" zorunlu
          await close.getByRole('button', { name: 'Devam', exact: true }).click();
          await close.getByRole('heading', { name: 'Devredecek nakit', exact: true }).waitFor({ timeout: 5000 });
          const keepBox = close.getByRole('textbox', { name: 'Kasada kalan (yarına devreden)' });
          if (give > 0) {
            await close.getByRole('textbox', { name: 'Teslim edilen nakit' }).fill(String(give / 100));
            assert(amountOf(await keepBox.inputValue()) === counted - give, `kasada kalan hesaplanmadı: ${await keepBox.inputValue()}`);
            await close.getByRole('button', { name: 'Devam', exact: true }).click();
            await close.getByText('Teslimi kime verdiğinizi seçin', { exact: true }).waitFor({ timeout: 5000 });
            await close.getByRole('button', { name: 'Banka', exact: true }).click();
          } else {
            await close.getByRole('button', { name: 'Teslim yok, hepsi kalsın', exact: true }).click();
          }
          const small2 = await smallTargets(page);
          assert(!small2.length, `44 px altı: ${small2.join(', ')}`);
          const overflow2 = await overflowReport(page);
          assert(overflow2.page <= 1 && !overflow2.items.length, `yatay taşma: ${JSON.stringify(overflow2)}`);
          await page.screenshot({ path: `${ROOT}/e2e/out/tablet-kasa-gun-sonu-devir.png` });
          await close.getByRole('button', { name: 'Devam', exact: true }).click();

          // Günü kapat: özet onaydır; fark yok, neden istenmez
          await close.getByText('Kasada kalan (yarın açılış)', { exact: true }).waitFor({ timeout: 5000 });
          if (give > 0) await close.getByText('Kime: Banka', { exact: true }).waitFor();
          await page.screenshot({ path: `${ROOT}/e2e/out/tablet-kasa-gun-sonu-ozet.png` });
          await close.getByRole('button', { name: 'Günü kapat', exact: true }).click();
          const done = page.getByRole('dialog', { name: /^Gün kapandı · Z/ });
          await done.waitFor({ timeout: 8000 });
          await done.getByText('Tuttu', { exact: true }).first().waitFor();
          if (give > 0) await done.getByRole('button', { name: 'Teslim fişini yazdır', exact: true }).waitFor();
          await done.getByRole('button', { name: 'Z fişini yazdır', exact: true }).waitFor();
          await page.screenshot({ path: `${ROOT}/e2e/out/tablet-kasa-gun-sonu-z-harcama.png` });
          await done.getByRole('button', { name: 'Bitti', exact: true }).click();
          await done.waitFor({ state: 'detached', timeout: 8000 });
        });
        const z = await api.call('mudur', 'GET', `/cash/days/${dayId}`);
        assert(
          z.day.closedAt && z.summary.cashDiff === 0 && z.summary.expectedCash === exp0 - 8000 - give && z.summary.countedCash === counted - give,
          `Z: ${JSON.stringify({ diff: z.summary.cashDiff, expected: z.summary.expectedCash, counted: z.summary.countedCash, give })}`,
        );
        assert(z.movements.some((m) => m.kind === 'harcama' && m.amount === 8000 && m.description === 'Unutulan fiş: temizlik (e2e)'), 'Z\'de harcama satırı yok');
        if (give > 0) assert(z.movements.some((m) => m.kind === 'teslim' && m.amount === give && m.description === 'Gün sonu teslimi' && m.recipientName === 'Banka'), 'Z\'de gün sonu teslimi yok');
        const body = await api.call('mudur', 'GET', `/sync/lafmaliyet/gun/${dayId}`);
        assert(body.cashMoves.some((m) => m.kind === 'harcama' && m.amount === 80 && m.description === 'Unutulan fiş: temizlik (e2e)'), 'ladmin gövdesinde harcama satırı yok');
        if (give > 0) assert(body.cashMoves.some((m) => m.kind === 'teslim' && m.amount === give / 100 && m.recipient === 'Banka'), 'ladmin gövdesinde gün sonu teslimi yok');
        // Kapalı güne gider yazılmaz; gün sonraki akışlar için yeniden açılır
        const late = await fetch(`${ctx.server.base}/api/cash/movements`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: `Bearer ${api.tokens.kasa}` },
          body: JSON.stringify({ kind: 'harcama', amount: 1000, description: 'Geç kalan fiş' }),
        });
        assert(late.status === 409, `kapalı güne gider yazıldı: ${late.status}`);
        await api.call('mudur', 'POST', `/cash/days/${dayId}/reopen`, { reason: 'Uçtan uca test: gün sonu penceresinden gider' });
      },
    ],
    [
      // Günü kapattığı için en sonda
      'Tablette kasiyer: sayımsız gün sonundan sonra sayımı Kasa’dan girer, günü müdürün PIN onayıyla yeniden açar',
      async () => {
        for (const o of await api.call('mudur', 'GET', '/orders')) {
          if (o.source === 'pos') await api.call('mudur', 'POST', `/orders/${o.id}/cancel`, { reason: 'Uçtan uca test' });
        }
        // Sayımsız kapanış (gün sonunda "Şimdi sayamıyorum", Uzaktan ya da otomatik gün sonu gibi): sayım Kasa'dan
        const closed = await api.call('mudur', 'POST', '/cash/day/close', { countedCash: null });
        await withPage(ctx, 'tablet', 'kasa', async (page) => {
          await go(ctx, page, '/kasa');
          await page.getByRole('heading', { name: 'Bugünün gün sonu alındı' }).waitFor();
          await page.getByRole('button', { name: 'Sayımı şimdi gir', exact: true }).click();
          const count = page.getByRole('dialog', { name: /^Sayımı gir · Z/ });
          // Kör kasiyer: beklenen ve fark yok
          assert(!(await count.getByText('Beklenen', { exact: true }).count()), 'kör kasada beklenen nakit göründü');
          await count.getByRole('textbox', { name: 'Çekmecedeki nakit' }).fill('1000');
          await count.getByRole('button', { name: 'Sayımı kaydet', exact: true }).click();
          await count.waitFor({ state: 'detached', timeout: 8000 });
          await page.getByRole('button', { name: 'Sayımı şimdi gir', exact: true }).waitFor({ state: 'detached', timeout: 8000 });
          const counted = await api.call('mudur', 'GET', `/cash/days/${closed.day.id}`);
          assert(counted.summary.countedCash === 100000, `sayım yazılmadı: ${counted.summary.countedCash}`);
          await page.screenshot({ path: `${ROOT}/e2e/out/tablet-kasa-gun-kapandi.png` });
          const overflow = await overflowReport(page);
          assert(overflow.page <= 1 && !overflow.items.length, `yatay taşma: ${JSON.stringify(overflow)}`);
          const small = await smallTargets(page);
          assert(!small.length, `44 px altı: ${small.join(', ')}`);
          await page.getByPlaceholder('Ör. kapanıştan sonra gelen müşteri').fill('Kapanıştan sonra gelen müşteri');
          await page.getByRole('button', { name: 'Günü yeniden aç', exact: true }).click();
          const dialog = page.getByRole('dialog', { name: 'Yetkili onayı' });
          for (const d of PINS.mudur) await dialog.getByRole('button', { name: d, exact: true }).click();
          await dialog.getByRole('button', { name: 'Onayla', exact: true }).click();
          await page.getByRole('button', { name: /Gün sonu \(Z\)/ }).waitFor({ timeout: 8000 });
        }, [/istek 403: POST \/api\/cash\/days\/[^/]+\/reopen/, /konsol: Failed to load resource: .*403/]);
        const now = await api.call('kasa', 'GET', '/cash/day');
        assert(now.day?.id === closed.day.id && now.day.zNo === closed.day.zNo, 'gün aynı Z ile yeniden açılmadı');
      },
    ],
    [
      // Kasa içi asistan (docs/ASISTAN-SES.md "Kasa içi asistan"): AsilPOS Uzaktan'ın oturum ucu ve ElevenLabs'in bağlantısı
      // tarayıcıda taklit edilir; araç (kasa_satis_yap) gerçek kasa sunucusunda kişinin yetkisiyle çalışır. "1 latte kredi kartı":
      // tezgâh satışı açılır, kartla ödenir, adisyon kapanır; sonuç kartı ekranda görünür, odak yazı alanına döner. Bilgisayarda,
      // telefonda ve en dar telefonda (üst çubuğa düğme eklenir). Kasa bilgisayarında ses de açılabilir (otomatik kilit 5 dk) ama
      // mikrofon izni yoktur: F8 yazılı görüşmeyi kapatmaz; yetkili PIN'i penceresi açıkken hiçbir şey yapmaz
      'Kasa asistanı: "1 latte kredi kartı" yazılınca tezgâh satışı açılır, kartla ödenir ve kapanır',
      async () => {
        await api.call('patron', 'PUT', '/okc/settings', { provider: 'kapali' });
        const latte = seed.boot.products.find((p) => p.name === 'Latte');
        assert(latte, 'kurulum menüsünde Latte yok');
        const adisyon = await api.call('kasa', 'POST', '/orders', { type: 'masa', tableId: seed.tables[6].id, guests: 1 });
        await api.call('kasa', 'POST', `/orders/${adisyon.id}/items`, { items: [{ productId: simple.id, qty: 1 }] });
        try {
          for (const viewport of ['dokunmatik-pc', 'telefon', 'kucuk-telefon']) {
            const sesAcilir = viewport === 'dokunmatik-pc';
            await api.call('patron', 'PUT', '/admin/settings', { asistan: true, autoLockMinutes: sesAcilir ? 5 : 0 });
            const once = new Set((await api.call('patron', 'GET', '/orders?status=tum&limit=200')).map((o) => o.id));
            const gelen = [];
            await withPage(ctx, viewport, 'kasa', async (page) => {
              await page.route('**/api/asistan/oturum', (route) =>
                route.fulfill({
                  json: {
                    signedUrl: 'wss://api.elevenlabs.io/v1/convai/conversation?agent_id=agent_e2e_pos&conversation_signature=e2e',
                    bitis: new Date(Date.now() + 900_000).toISOString(),
                    dinamikDegiskenler: { sube_turu: 'kafe', kullanici_rolu: 'Kasiyer / Barista', kaynak: 'kasa' },
                  },
                }),
              );
              // Sahte ajan: kişinin iletisine kasa_satis_yap aracıyla yanıt verir, aracın sonucunu tek cümleyle söyler
              await page.routeWebSocket(/^wss:\/\/api\.elevenlabs\.io\//, (ws) => {
                ws.onMessage((ham) => {
                  const m = JSON.parse(String(ham));
                  gelen.push(m);
                  if (m.type === 'conversation_initiation_client_data') {
                    ws.send(JSON.stringify({ type: 'conversation_initiation_metadata', conversation_initiation_metadata_event: { conversation_id: 'conv_e2e' } }));
                    // Ajanın kendiliğinden karşılaması kasada gösterilmez
                    ws.send(JSON.stringify({ type: 'agent_response', agent_response_event: { agent_response: 'Merhaba, raporlarınızı sorabilirsiniz' } }));
                  }
                  if (m.type === 'user_message')
                    ws.send(JSON.stringify({ type: 'client_tool_call', client_tool_call: { tool_name: 'kasa_satis_yap', tool_call_id: 'cagri_1', parameters: { kalemler: [{ urun: 'latte', adet: 1 }], odeme_turu: 'kredi kartı' } } }));
                  if (m.type === 'client_tool_result') {
                    const r = JSON.parse(m.result);
                    ws.send(JSON.stringify({ type: 'agent_response', agent_response_event: { agent_response: r.tamam ? `Latte satıldı: ${r.tutar}, ${r.odemeTuru}.` : `Yapılamadı: ${r.hata}` } }));
                  }
                });
              });
              await go(ctx, page, '/masalar');
              const dugme = page.getByRole('button', { name: 'Kasa asistanı', exact: true }).filter({ visible: true }).first();
              const ipucu = await dugme.getAttribute('title');
              assert(!ipucu || ipucu.includes('F8') === sesAcilir, `ses ${sesAcilir ? 'açılır' : 'açılmaz'}, ipucu: ${ipucu}`);
              await dugme.click();
              const pencere = page.getByRole('dialog', { name: 'Kasa asistanı' });
              await pencere.getByText('Hazır. Ne yapalım?').waitFor({ timeout: 8000 });
              await page.screenshot({ path: `${ROOT}/e2e/out/${viewport}-kasa-asistan.png` });
              const small = await pencere.locator('button, input').evaluateAll((els) =>
                els
                  .filter((e) => {
                    const r = e.getBoundingClientRect();
                    return r.width > 0 && Math.min(r.width, r.height) + 0.5 < 44;
                  })
                  .map((e) => e.textContent.trim() || e.getAttribute('aria-label') || e.id),
              );
              assert(!small.length, `44 px altı: ${small.join(', ')}`);
              await pencere.getByLabel('Asistana yazın').fill('1 latte kredi kartı');
              await pencere.getByRole('button', { name: 'Gönder', exact: true }).click();
              // İki aşamalı onay: tutar ekranda, iki dokunuş; ikincinin düğmesi ilk iki saniye kapalı, çift dokunuş almaz
              const soru = pencere.getByRole('group', { name: 'Bu ödeme alınsın mı' });
              await soru.waitFor({ timeout: 15_000 });
              await page.screenshot({ path: `${ROOT}/e2e/out/${viewport}-kasa-asistan-onay.png` });
              await page.waitForTimeout(600);
              await soru.getByRole('button', { name: 'Ödemeyi al', exact: true }).click();
              const onayla = soru.getByRole('button', { name: /^Onayla: ₺/ });
              await onayla.waitFor();
              assert(await onayla.isDisabled(), 'ikinci onay hemen açıldı');
              const odenen = async () => (await api.call('patron', 'GET', '/orders?status=tum&limit=200')).filter((o) => !once.has(o.id) && o.status === 'kapali').length;
              assert((await odenen()) === 0, 'ilk dokunuşta ödeme alındı');
              const olcu = await onayla.boundingBox();
              assert(olcu && olcu.height >= 44 && olcu.y + olcu.height <= page.viewportSize().height, `onay düğmesi ekranda değil: ${JSON.stringify(olcu)}`);
              await page.screenshot({ path: `${ROOT}/e2e/out/${viewport}-kasa-asistan-onay2.png` });
              const soruTasma = await overflowReport(page);
              assert(soruTasma.page <= 1 && !soruTasma.items.length, `soruda yatay taşma: ${JSON.stringify(soruTasma)}`);
              await onayla.click();
              await pencere.getByText(/^Latte satıldı: /).waitFor({ timeout: 15_000 });
              await pencere.getByText('Yapıldı', { exact: true }).waitFor();
              await pencere.getByText('Ödendi, kapandı', { exact: true }).waitFor();
              assert(!(await pencere.getByText('Merhaba, raporlarınızı sorabilirsiniz').count()), 'ajanın karşılaması kasada göründü');
              await page.screenshot({ path: `${ROOT}/e2e/out/${viewport}-kasa-asistan-satis.png` });
              const overflow = await overflowReport(page);
              assert(overflow.page <= 1 && !overflow.items.length, `yatay taşma: ${JSON.stringify(overflow)}`);
              // Soru kapanınca odak yazı alanına döner: sıradaki satış fareye dokunmadan yazılır
              const alan = pencere.getByLabel('Asistana yazın');
              await page.waitForFunction((e) => document.activeElement === e, await alan.elementHandle(), { timeout: 4000 });
              if (!sesAcilir) return;
              // Mikrofon izni yok: neden yazar, yazılı görüşme sürer (yeni görüşme hakkı harcanmaz)
              await page.keyboard.press('F8');
              await pencere.getByRole('alert').getByText(/^Mikrofon /).waitFor({ timeout: 8000 });
              await alan.waitFor();
              await page.screenshot({ path: `${ROOT}/e2e/out/${viewport}-kasa-asistan-mikrofon-yok.png` });
              const gorusmeler = () => gelen.filter((m) => m.type === 'conversation_initiation_client_data').length;
              assert(gorusmeler() === 1, `mikrofon açılamadı, ${gorusmeler()} görüşme açıldı`);
              await page.keyboard.press('Escape');
              await pencere.waitFor({ state: 'detached', timeout: 4000 });
              // Yetkili PIN'i penceresi açıkken F8 hiçbir şey yapmaz: asistan onun üstüne açılmaz
              await go(ctx, page, `/adisyon/${adisyon.id}`);
              await page.getByRole('button', { name: 'İşlemler', exact: true }).click();
              await page.getByRole('button', { name: /^Ödenmez kapat/ }).click();
              const neden = page.getByRole('dialog', { name: 'Ödenmez kapat · kimin adına?' });
              await neden.getByRole('group', { name: 'Personel', exact: true }).getByRole('button', { name: /^Garson/ }).click();
              await neden.getByRole('button', { name: 'Ödenmez kapat', exact: true }).click();
              const onay = page.getByRole('dialog', { name: 'Yetkili onayı' });
              await onay.waitFor({ timeout: 8000 });
              await page.keyboard.press('F8');
              await page.waitForTimeout(500);
              assert(!(await pencere.count()), 'PIN penceresi açıkken F8 asistanı açtı');
              assert(await onay.isVisible(), 'F8 PIN penceresini kapattı');
            }, sesAcilir ? [/istek 403: POST \/api\/orders\/[^/]+\/comp/, /konsol: Failed to load resource: .*403/] : undefined);
            const baslangic = gelen.find((m) => m.type === 'conversation_initiation_client_data');
            assert(baslangic?.conversation_config_override?.conversation?.text_only === true, 'görüşme yalnız metin kipinde başlamadı');
            // İstem ajanda durur: kasa istem göndermez, yalnız değişkenleri verir; kaynağı kasa (webhook saklamaz)
            assert(!baslangic?.conversation_config_override?.agent, 'kasa görüşmesi ajanın ayarını geçersiz kılmaya çalıştı');
            assert(baslangic?.dynamic_variables?.sube_turu === 'kafe' && baslangic?.dynamic_variables?.yanit_dili === 'Türkçe', 'kasa görüşmesinin değişkenleri eksik');
            assert(baslangic?.dynamic_variables?.kaynak === 'kasa', 'kasa görüşmesinin kaynağı yok');
            const yeni = (await api.call('patron', 'GET', '/orders?status=tum&limit=200')).filter((o) => !once.has(o.id));
            assert(yeni.length === 1, `asistan ${yeni.length} adisyon açtı`);
            const a = await api.call('patron', 'GET', `/orders/${yeni[0].id}`);
            assert(a.type === 'tezgah' && a.status === 'kapali', `satış kapanmadı: ${a.type} ${a.status}`);
            // Önceki akışlar ürünün adını değiştirebilir ("LATTE E2E"): kalem kurulum menüsünün Latte'si (kimliğiyle)
            assert(a.items.length === 1 && a.items[0].productId === latte.id && a.items[0].qty === 1 && !a.items[0].held, `kalem beklenen gibi değil: ${JSON.stringify(a.items.map((i) => [i.name, i.qty, i.held]))}`);
            assert(a.payments.length === 1 && a.payments[0].methodName === 'Kredi kartı' && a.payments[0].amount === a.total, `ödeme beklenen gibi değil: ${JSON.stringify(a.payments)}`);
          }
        } finally {
          await api.call('patron', 'PUT', '/admin/settings', { asistan: false, autoLockMinutes: seed.boot.settings.autoLockMinutes ?? 0 });
          await api.call('mudur', 'POST', `/orders/${adisyon.id}/cancel`, { reason: 'Uçtan uca test' });
        }
      },
    ],
    [
      // Sesle konuşma (docs/ASISTAN-SES.md "Sesle konuşma"): Chromium'un sahte mikrofonu, ElevenLabs'in gerçek paketi ve taklit
      // edilen bağlantı. Mikrofon yalnız basılıyken ses gönderir; ajan "onaylandı" dese de ödeme alınmaz; birinci evet soru
      // okunduktan sonraki yeni basışla sesle verilir, ikincisi ekrana dokunarak. İki temada, telefon (yatay da), tablet ve küçük kasada
      'Kasa asistanı sesle: basılı tutunca dinler, ödeme sesli evet ve ekrandaki ikinci onayla alınır',
      async () => {
        await api.call('patron', 'PUT', '/okc/settings', { provider: 'kapali' });
        await api.call('patron', 'PUT', '/admin/settings', { asistan: true, autoLockMinutes: 5 });
        const browser = await launchBrowser(['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream']);
        const hepsi = () => api.call('patron', 'GET', '/orders?status=tum&limit=200');
        /** Ajanın sorusunun sesi: bir saniyelik alçak ton (pcm 16 kHz) */
        const okunan = Buffer.from(Int16Array.from({ length: 16_000 }, (_, i) => Math.round(2000 * Math.sin(i / 8))).buffer).toString('base64');
        try {
          for (const [viewport, rol] of [['kucuk-pc', 'kasa'], ['kucuk-telefon', 'kasa'], ['tablet', 'kasa'], ['koyu', 'patron'], ['koyu-telefon', 'patron'], ['yatay-telefon', 'kasa']]) {
            const once = new Set((await hepsi()).map((o) => o.id));
            const yeniler = async () => (await hepsi()).filter((o) => !once.has(o.id));
            let ajan = null;
            let kanal = null;
            const sonuclar = [];
            const iletiler = [];
            let sesParcasi = 0;
            await withPage({ ...ctx, browser }, viewport, rol, async (page) => {
              await page.route('**/api/asistan/oturum', (route) => {
                kanal = route.request().postDataJSON()?.kanal ?? 'yazili';
                return route.fulfill({ json: { signedUrl: 'wss://api.elevenlabs.io/v1/convai/conversation?agent_id=agent_e2e_pos&conversation_signature=e2e', bitis: new Date(Date.now() + 900_000).toISOString(), dinamikDegiskenler: { sube_turu: 'kafe', kullanici_rolu: 'Kasiyer / Barista', kaynak: 'kasa' } } });
              });
              await page.routeWebSocket(/^wss:\/\/api\.elevenlabs\.io\//, (ws) => {
                ws.onMessage((ham) => {
                  const m = JSON.parse(String(ham));
                  if (m.user_audio_chunk) {
                    // Susturulan mikrofon boş (sıfır) parça gönderir: yalnız ses taşıyan parça sayılır
                    if (Buffer.from(m.user_audio_chunk, 'base64').some((b) => b !== 0)) sesParcasi++;
                    return;
                  }
                  if (m.type === 'conversation_initiation_client_data') {
                    ajan = (olay) => ws.send(JSON.stringify(olay));
                    ajan({ type: 'conversation_initiation_metadata', conversation_initiation_metadata_event: { conversation_id: 'conv_e2e', agent_output_audio_format: 'pcm_16000', user_input_audio_format: 'pcm_16000' } });
                  }
                  if (m.type === 'client_tool_result') sonuclar.push(JSON.parse(m.result));
                  if (m.type === 'user_message') iletiler.push(m.text);
                });
              });
              const soz = (metin) => ajan({ type: 'user_transcript', user_transcription_event: { user_transcript: metin } });
              const ajanDer = (metin) => ajan({ type: 'agent_response', agent_response_event: { agent_response: metin } });
              const bekle = async (kosul, ne) => {
                for (let i = 0; i < 100; i++) {
                  if (await kosul()) return;
                  await page.waitForTimeout(100);
                }
                assert(false, ne);
              };
              await go(ctx, page, '/masalar');
              await page.getByRole('button', { name: 'Kasa asistanı', exact: true }).filter({ visible: true }).first().click();
              const pencere = page.getByRole('dialog', { name: 'Kasa asistanı' });
              await pencere.getByText('Hazır. Ne yapalım?').waitFor({ timeout: 8000 });
              const mikrofon = pencere.getByRole('button', { name: /^(Basılı tutup konuşun|Dinliyor…|Bağlanıyor|Asistan konuşuyor)/ });
              const olcu = await mikrofon.boundingBox();
              assert(olcu && olcu.height >= 44 && olcu.y + olcu.height <= page.viewportSize().height, `mikrofon düğmesi ekranda değil: ${JSON.stringify(olcu)}`);
              // Fareli bilgisayarda (koyu) öbür düğmeler 44 px'in altında kalabilir
              const kucuk = viewport === 'koyu' ? [] : await smallTargets(page);
              assert(!kucuk.length, `44 px altı: ${kucuk.join(', ')}`);
              const tasma = await overflowReport(page);
              assert(tasma.page <= 1 && !tasma.items.length, `yatay taşma: ${JSON.stringify(tasma)}`);
              await page.screenshot({ path: `${ROOT}/e2e/out/${viewport}-kasa-asistan-ses.png` });

              const basili = async (is) => {
                const k = await mikrofon.boundingBox();
                await page.mouse.move(k.x + k.width / 2, k.y + k.height / 2);
                await page.mouse.down();
                await pencere.getByRole('button', { name: 'Dinliyor…' }).waitFor({ timeout: 15_000 });
                await page.waitForTimeout(600);
                await is?.();
                await page.mouse.up();
                await mikrofon.and(page.locator('[aria-pressed="false"]')).waitFor();
              };
              await basili(() => page.screenshot({ path: `${ROOT}/e2e/out/${viewport}-kasa-asistan-ses-dinliyor.png` }));
              assert(kanal === 'sesli', `oturum kanalı: ${kanal}`);
              assert(sesParcasi > 0, 'basılıyken ses gitmedi');
              // Bırakınca mikrofon kapanır: ses taşıyan parça gitmez
              await page.waitForTimeout(700);
              const biten = sesParcasi;
              await page.waitForTimeout(1000);
              assert(sesParcasi === biten, `basış bitince ${sesParcasi - biten} ses parçası gitti`);

              await page.waitForTimeout(1500);
              await basili();
              soz('1 latte kredi kartı');
              ajan({ type: 'client_tool_call', client_tool_call: { tool_name: 'kasa_satis_yap', tool_call_id: 'cagri_1', expects_response: true, parameters: { kalemler: [{ urun: 'latte', adet: 1 }], odeme_turu: 'kredi kartı' } } });
              const soru = pencere.getByRole('group', { name: 'Bu ödeme alınsın mı' });
              await soru.waitFor({ timeout: 15_000 });
              await bekle(() => sonuclar.length === 1, 'ajana yanıt gitmedi');
              assert(sonuclar[0].onayBekliyor === true && sonuclar[0].tamam === false && !('tutar' in sonuclar[0]), `soru yanıtı: ${JSON.stringify(sonuclar[0])}`);
              // Ajan soruyu okur, sonra kendiliğinden "onaylandı" der ve aracı yeniden çağırır: hiçbir şey alınmaz
              ajanDer('Ekrandaki ödemeyi alayım mı?');
              ajan({ type: 'audio', audio_event: { audio_base_64: okunan, event_id: 1 } });
              await pencere.getByRole('button', { name: 'Asistan konuşuyor' }).waitFor({ timeout: 8000 });
              ajanDer('Evet, onaylandı.');
              ajan({ type: 'client_tool_call', client_tool_call: { tool_name: 'kasa_satis_yap', tool_call_id: 'cagri_2', expects_response: true, parameters: { kalemler: [{ urun: 'latte', adet: 1 }], odeme_turu: 'kredi kartı' } } });
              await bekle(() => sonuclar.length === 2, 'ikinci çağrı yanıtsız kaldı');
              assert(sonuclar[1].bekleyenIslem === true, `ikinci çağrı: ${JSON.stringify(sonuclar[1])}`);
              await soru.getByRole('button', { name: 'Ödemeyi al', exact: true }).waitFor();
              const ekranda = async (d, ne) => {
                const k = await d.boundingBox();
                assert(k && k.height >= 44 && k.y >= 0 && k.y + k.height <= page.viewportSize().height, `${ne} ekranda değil: ${JSON.stringify(k)}`);
              };
              await ekranda(mikrofon, 'soru açıkken mikrofon düğmesi');
              await ekranda(soru.getByRole('button', { name: 'Ödemeyi al', exact: true }), 'Ödemeyi al');
              const soruTasma = await overflowReport(page);
              assert(soruTasma.page <= 1 && !soruTasma.items.length, `soruda yatay taşma: ${JSON.stringify(soruTasma)}`);
              await page.screenshot({ path: `${ROOT}/e2e/out/${viewport}-kasa-asistan-ses-soru.png` });
              await pencere.getByRole('button', { name: 'Basılı tutup konuşun' }).waitFor({ timeout: 8000 });
              await page.waitForTimeout(1500);
              await basili();
              soz('evet');
              const onayla = soru.getByRole('button', { name: /^Onayla: ₺/ });
              await onayla.waitFor({ timeout: 8000 });
              await ekranda(onayla, 'Onayla');
              // İkinci "evet" sesle verilemez
              await page.waitForTimeout(1600);
              await basili();
              soz('evet');
              await page.waitForTimeout(1500);
              const acilan = await yeniler();
              assert(acilan.length === 1 && acilan[0].status !== 'kapali', `dokunmadan: ${JSON.stringify(acilan.map((o) => o.status))}`);
              await onayla.click();
              await pencere.getByText('Ödendi, kapandı', { exact: true }).waitFor({ timeout: 15_000 });
              await bekle(() => iletiler.some((m) => m.startsWith('[KASA] ')), 'sonuç ajana söylenmedi');
              await page.screenshot({ path: `${ROOT}/e2e/out/${viewport}-kasa-asistan-ses-satis.png` });
              await pencere.getByRole('button', { name: 'Görüşmeyi bitir', exact: true }).click();
              await mikrofon.and(page.locator('[aria-pressed="false"]')).waitFor();
            });
            const yeni = await yeniler();
            assert(yeni.length === 1 && yeni[0].status === 'kapali', `satış: ${JSON.stringify(yeni.map((o) => o.status))}`);
            const a = await api.call('patron', 'GET', `/orders/${yeni[0].id}`);
            assert(a.payments.length === 1 && a.payments[0].amount === a.total, `ödeme: ${JSON.stringify(a.payments)}`);
            const iz = (await api.call('patron', 'GET', '/admin/audit?limit=50')).filter((x) => x.orderId === a.id && x.action === 'asistan.sesli').map((x) => x.message);
            assert(iz.includes('Asistanla ödeme alındı'), `denetim izi: ${JSON.stringify(iz)}`);
          }
        } finally {
          await browser.close();
          await api.call('patron', 'PUT', '/admin/settings', { asistan: false, autoLockMinutes: seed.boot.settings.autoLockMinutes ?? 0 });
        }
      },
    ],
    [
      // Kasa zinciri (docs/03-ENTEGRASYON.md §4.6): kurulum modundaki gün devir vermez, akış gerçek kullanıma geçer. Önceki
      // akışın yeniden açtığı gün sayılarak kapanır ve düne alınır (bir tarihe tek Z; saat değiştirilemediği için veritabanında)
      'Tablette günü aç: kör kasiyer farkta nedenini yazar, müdür beklenen açılışı görür; harcamaya kategori seçilir',
      async () => {
        // Gün sonu açık adisyon bırakmaz (akış tek başına da koşar: ASILPOS_E2E_FLOW)
        for (const o of await api.call('mudur', 'GET', '/orders')) {
          if (o.source === 'pos') await api.call('mudur', 'POST', `/orders/${o.id}/cancel`, { reason: 'Uçtan uca test' });
        }
        await api.call('patron', 'PUT', '/admin/settings', { demoMode: false });
        await api.call('patron', 'PUT', '/okc/settings', { provider: 'kapali' });
        const sqlite = new Database(join(ctx.server.dataDir, 'lafpos.db'));
        const ymd = (n) => new Date(Date.now() + 3 * 3600_000 - 5 * 3600_000 - n * 86_400_000).toISOString().slice(0, 10);
        /** Açık günü `counted` sayımıyla kapatır, `n` gün öncesine alır */
        const closeBack = async (counted, n) => {
          const closed = await api.call('mudur', 'POST', '/cash/day/close', { countedCash: counted });
          sqlite.prepare('UPDATE business_days SET date = ? WHERE id = ?').run(ymd(n), closed.day.id);
          return closed.day;
        };
        try {
          const first = await closeBack(127950, 2);
          // Kör kasiyer: beklenen tutarı görmez; farklı sayımda sunucu nedeni ister (tutar ve yön söylemeden)
          await withPage(
            ctx,
            'tablet',
            'kasa',
            async (page) => {
              await go(ctx, page, '/kasa');
              await page.getByRole('heading', { name: 'Günü aç', exact: true }).waitFor();
              await page.getByText('Çekmeceyi sayıp girin; önceki günün devriyle karşılaştırılır', { exact: true }).waitFor();
              assert(!(await page.getByText('₺1.279,50').count()), 'kör kasiyer beklenen açılışı görüyor');
              for (const d of '1200') await page.getByRole('button', { name: d, exact: true }).click();
              await page.getByRole('button', { name: 'Günü aç', exact: true }).click();
              await page.getByText('Sayımınız beklenenden farklı; nedenini yazın').first().waitFor({ timeout: 8000 });
              await page.screenshot({ path: `${ROOT}/e2e/out/tablet-kasa-acilis-neden.png` });
              const overflow = await overflowReport(page);
              assert(overflow.page <= 1 && !overflow.items.length, `yatay taşma: ${JSON.stringify(overflow)}`);
              const small = await smallTargets(page);
              assert(!small.length, `44 px altı: ${small.join(', ')}`);
              // Yeniden sayıp başka tutar yazdı: ekran farkı tahmin etmez, sunucuya sorar (ikinci deneme de denetimde)
              for (let i = 0; i < 4; i++) await page.getByRole('button', { name: 'Geri sil', exact: true }).click();
              for (const d of '1300') await page.getByRole('button', { name: d, exact: true }).click();
              const asked = page.waitForResponse((r) => r.url().endsWith('/api/cash/day/open') && r.status() === 422, { timeout: 8000 });
              await page.getByRole('button', { name: 'Günü aç', exact: true }).click();
              await asked;
              await page.getByRole('textbox', { name: /^Farkın nedeni/ }).fill('Bozuk para için 20,50 eklendi');
              await page.getByRole('button', { name: 'Günü aç', exact: true }).click();
              await page.getByRole('button', { name: /Gün sonu \(Z\)/ }).first().waitFor({ timeout: 8000 });
            },
            [/istek 422: POST \/api\/cash\/day\/open/, /konsol: Failed to load resource: .*422/],
          );
          const audit = await api.call('patron', 'GET', '/admin/audit?limit=50');
          const opened = audit.find((a) => a.action === 'day.open');
          const attempts = audit.filter((a) => a.action === 'day.open_attempt');
          assert(attempts.length === 2 && attempts.every((a) => a.severity === 'uyari'), `nedensiz denemeler denetimde: ${attempts.length}`);
          assert(opened?.data?.expected === 127950 && opened.data.diff === 2050 && opened.data.reason === 'Bozuk para için 20,50 eklendi', `açılış denetimi: ${JSON.stringify(opened?.data)}`);
          assert(first.zNo > 0, 'ilk gün kapanmadı');

          // Harcama penceresi: lafmaliyet'in son çekilen kategorileri (bağlantısız kasada önbellek elle yazılır) çip olarak
          sqlite
            .prepare('INSERT OR REPLACE INTO sync_state (key, value, updated_at) VALUES (?, ?, ?)')
            .run(
              'lafmaliyet.expenseCategories',
              JSON.stringify({ at: Date.now(), attemptAt: Date.now(), items: [{ id: 1, name: 'Nakit malzeme alımı', section: 'mal' }, { id: 3, name: 'Diğer fatura dışı', section: 'genel' }] }),
              Date.now(),
            );
          await withPage(ctx, 'telefon', 'kasa', async (page) => {
            await go(ctx, page, '/kasa');
            await page.getByRole('button', { name: 'Harcama', exact: true }).click();
            const dialog = page.getByRole('dialog', { name: 'Harcama' });
            const chip = dialog.getByRole('button', { name: 'Diğer fatura dışı', exact: true });
            await chip.waitFor({ timeout: 8000 });
            await chip.click();
            assert((await chip.getAttribute('aria-pressed')) === 'true', 'kategori seçilmedi');
            for (const d of '800') await dialog.getByRole('button', { name: d, exact: true }).click();
            await dialog.getByRole('textbox', { name: /^Açıklama/ }).fill('Fişsiz');
            const small = await smallTargets(page);
            assert(!small.length, `44 px altı: ${small.join(', ')}`);
            const overflow = await overflowReport(page);
            assert(overflow.page <= 1 && !overflow.items.length, `yatay taşma: ${JSON.stringify(overflow)}`);
            await page.screenshot({ path: `${ROOT}/e2e/out/telefon-kasa-harcama-kategori.png` });
            await dialog.getByRole('button', { name: 'Harcamayı kaydet', exact: true }).click();
            await dialog.waitFor({ state: 'detached', timeout: 8000 });
          });
          const day = await api.call('mudur', 'GET', '/cash/day');
          const move = day.movements.find((m) => m.kind === 'harcama');
          assert(move?.categoryId === 3 && move.categoryName === 'Diğer fatura dışı' && move.amount === 80000, `harcama kategorisi: ${JSON.stringify(move)}`);

          // Teslim: "Kime" zorunlu (patron ve müdür hesapları, Banka, Başka); listede ve gün sonu penceresinde alıcıyla.
          // Kapanış saati 10 dakika sonraya ayarlıyken sağ alttaki "Gün sonu al" Kasa'da ayrıntılı gün sonu penceresini açar
          const closeHm = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Istanbul', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(Date.now() + 10 * 60_000);
          await api.call('patron', 'PUT', '/admin/settings', { closingTime: closeHm });
          await withPage(ctx, 'telefon', 'kasa', async (page) => {
            await go(ctx, page, '/kasa');
            await page.getByRole('button', { name: 'Teslim', exact: true }).click();
            const dialog = page.getByRole('dialog', { name: 'Teslim' });
            for (const d of '500') await dialog.getByRole('button', { name: d, exact: true }).click();
            await dialog.getByRole('button', { name: 'Teslimi kaydet', exact: true }).click();
            await dialog.getByText('Kime teslim edildiğini seçin', { exact: true }).waitFor({ timeout: 5000 });
            await dialog.getByRole('button', { name: 'Patron', exact: true }).click();
            await page.screenshot({ path: `${ROOT}/e2e/out/telefon-kasa-teslim-kime.png` });
            const small = await smallTargets(page);
            assert(!small.length, `44 px altı: ${small.join(', ')}`);
            await dialog.getByRole('button', { name: 'Teslimi kaydet', exact: true }).click();
            await dialog.waitFor({ state: 'detached', timeout: 8000 });
            await page.getByText('Kime: Patron').first().waitFor({ timeout: 8000 });
            // Kapanış hatırlatması: başka ekrandan "Gün sonu al" → Kasa, ayrıntılı gün sonu penceresi, alıcılı teslim.
            // Sayfa yenilenmeden (alt sekmeyle) gidilir: Kasa'nın günü önbellekte tazeyken (15 sn) de pencere hemen açılır,
            // 60 sn'lik yoklamayı beklemez (inceleme, 26 Kasım 2026)
            await page.getByRole('link', { name: 'Masalar', exact: true }).first().click();
            await page.waitForURL(/\/masalar$/, { timeout: 8000 });
            const card = page.getByRole('status', { name: 'Kapanış hatırlatması' });
            await card.waitFor({ timeout: 8000 });
            await card.getByText(/^(Kapanışa \d+ dk kaldı|Kapanış saati geçti)$/).waitFor();
            await page.screenshot({ path: `${ROOT}/e2e/out/telefon-kasa-kapanis-hatirlatmasi.png` });
            // Kart akışta: ana alanın altında, ekranın hiçbir yerine binmez (son masa satırı örtülmez)
            const [cardBox, mainBox] = [await card.boundingBox(), await page.locator('main').boundingBox()];
            assert(cardBox && mainBox && cardBox.y >= mainBox.y + mainBox.height - 1, `kart ekranın üstüne biniyor: kart ${JSON.stringify(cardBox)}, ana alan ${JSON.stringify(mainBox)}`);
            await card.getByRole('button', { name: 'Gün sonu al' }).click();
            const close = page.getByRole('dialog', { name: /^Gün sonu · Z/ });
            await close.waitFor({ timeout: 5000 });
            await close.getByRole('heading', { name: 'Kasayı say' }).waitFor({ timeout: 8000 });
            await close.getByText(/Kime: Patron/).first().waitFor();
            assert(!new URL(page.url()).searchParams.has('gunsonu'), `parametre adreste kaldı: ${page.url()}`);
            await close.getByRole('button', { name: 'Vazgeç', exact: true }).click();
            await close.waitFor({ state: 'detached', timeout: 8000 });
            // "Sonra": bu cihazda kapanışa dek gizler, yenilemede de
            await page.getByRole('status', { name: 'Kapanış hatırlatması' }).getByRole('button', { name: 'Sonra', exact: true }).click();
            await page.getByRole('status', { name: 'Kapanış hatırlatması' }).waitFor({ state: 'detached', timeout: 5000 });
            await page.reload();
            await page.getByRole('button', { name: /Gün sonu \(Z\)/ }).first().waitFor({ timeout: 8000 });
            assert(!(await page.getByRole('status', { name: 'Kapanış hatırlatması' }).count()), '"Sonra"dan sonra kart yenilemede geri geldi');
          });
          // Bilgisayarda adisyon: kart sağ altta, hesap sütununun Toplam'ı ve Gönder / Öde şeridi açık kalır
          await withPage(ctx, 'bilgisayar', 'kasa', async (page) => {
            await go(ctx, page, '/satis');
            await page.waitForURL(/\/adisyon\//, { timeout: 8000 });
            const card = page.getByRole('status', { name: 'Kapanış hatırlatması' });
            await card.waitFor({ timeout: 8000 });
            const bar = page.locator('[data-action-bar]').first();
            await bar.waitFor({ timeout: 8000 });
            const [cardBox, barBox, mainBox] = [await card.boundingBox(), await bar.boundingBox(), await page.locator('main').boundingBox()];
            const overlaps = (a, b) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
            assert(cardBox && barBox && !overlaps(cardBox, barBox), `kart adisyonun eylem şeridini örtüyor: ${JSON.stringify({ cardBox, barBox })}`);
            assert(cardBox && mainBox && cardBox.y >= mainBox.y + mainBox.height - 1, `kart ekranın üstüne biniyor (bilgisayar): ${JSON.stringify({ cardBox, mainBox })}`);
            assert(cardBox.x + cardBox.width >= (page.viewportSize()?.width ?? 0) - 40, `kart sağ altta değil: ${JSON.stringify(cardBox)}`);
            await page.screenshot({ path: `${ROOT}/e2e/out/bilgisayar-kasa-kapanis-adisyon.png` });
          });
          // Yatay telefon (alçak ekran): kart tek satır; adisyonda da durur, hesap yaprağı kayar (toplamlar eylem şeridine binmez)
          await withPage(ctx, 'yatay-telefon', 'kasa', async (page) => {
            await go(ctx, page, '/masalar');
            const card = page.getByRole('status', { name: 'Kapanış hatırlatması' });
            await card.waitFor({ timeout: 8000 });
            const box = await card.boundingBox();
            assert(box && box.height <= 64, `yatay telefonda kart tek satır değil: ${JSON.stringify(box)}`);
            await page.screenshot({ path: `${ROOT}/e2e/out/yatay-telefon-kasa-kapanis-hatirlatmasi.png` });
            await go(ctx, page, '/satis');
            await page.waitForURL(/\/adisyon\//, { timeout: 8000 });
            const bar = page.locator('[data-action-bar]').first();
            await bar.waitFor({ timeout: 8000 });
            const onOrder = page.getByRole('status', { name: 'Kapanış hatırlatması' });
            await onOrder.waitFor({ timeout: 8000 });
            const [cart, barBox, cardBox, mainBox] = [await page.locator('[data-cart-panel]').boundingBox(), await bar.boundingBox(), await onOrder.boundingBox(), await page.locator('main').boundingBox()];
            assert(cart && barBox && cart.y + cart.height <= barBox.y + 1, `yatay telefonda sepet eylem şeridine biniyor: ${JSON.stringify({ cart, barBox })}`);
            assert(cardBox && mainBox && cardBox.y >= mainBox.y + mainBox.height - 1, `yatay telefonda kart adisyonun üstüne biniyor: ${JSON.stringify({ cardBox, mainBox })}`);
            await page.screenshot({ path: `${ROOT}/e2e/out/yatay-telefon-kasa-kapanis-adisyon.png` });
          });
          // Garson gün sonu almaz: kart yok
          await withPage(ctx, 'telefon', 'garson', async (page) => {
            await go(ctx, page, '/masalar');
            await page.getByRole('tab', { name: /^Salon/ }).waitFor({ timeout: 8000 });
            assert(!(await page.getByRole('status', { name: 'Kapanış hatırlatması' }).count()), 'garsonda kapanış kartı çıktı');
          });
          await api.call('patron', 'PUT', '/admin/settings', { closingTime: null });
          const teslim = (await api.call('mudur', 'GET', '/cash/day')).movements.find((m) => m.kind === 'teslim');
          assert(teslim?.recipientName === 'Patron' && teslim.amount === 50000 && teslim.recipientUserId, `teslim alıcısı: ${JSON.stringify(teslim)}`);

          // Müdür (rakam görür): beklenen açılış ve kaynağı kartta; farkta neden alanı istekten önce açılır
          await closeBack(150000, 1);
          await withPage(ctx, 'tablet', 'mudur', async (page) => {
            await go(ctx, page, '/kasa');
            await page.getByRole('heading', { name: 'Günü aç', exact: true }).waitFor();
            await page.getByText('₺1.500,00', { exact: true }).waitFor();
            // Kaynak: bağlantısız kasada kendi gün sonu sayımı (kasa raporu anılmaz)
            await page.getByText(/ gün sonu sayımı$/).waitFor();
            assert(!(await page.getByText(/kasa raporundan/).count()), 'yerel sayım kasa raporu diye gösteriliyor');
            for (const d of '1400') await page.getByRole('button', { name: d, exact: true }).click();
            const reason = page.getByRole('textbox', { name: /^Farkın nedeni/ });
            await reason.waitFor();
            await page.getByText(/Açılış beklenenden ₺100,00 eksik/).first().waitFor();
            await page.getByRole('button', { name: 'Günü aç', exact: true }).click();
            await page.getByText('Farkın nedeni gerekli', { exact: true }).waitFor();
            await page.screenshot({ path: `${ROOT}/e2e/out/tablet-kasa-acilis-beklenen.png` });
            const small = await smallTargets(page);
            assert(!small.length, `44 px altı: ${small.join(', ')}`);
            // "Bu tutarı yaz": beklenenle aynı açılış neden istemez
            await page.getByRole('button', { name: 'Bu tutarı yaz', exact: true }).click();
            await reason.waitFor({ state: 'detached' });
            await page.getByRole('button', { name: 'Günü aç', exact: true }).click();
            await page.getByRole('button', { name: /Gün sonu \(Z\)/ }).first().waitFor({ timeout: 8000 });
          });
          const after = await api.call('mudur', 'GET', '/cash/day');
          assert(after.day?.openingCash === 150000, `açılış önerilen tutarla yazılmadı: ${after.day?.openingCash}`);
        } finally {
          sqlite.close();
        }
      },
    ],
    [
      // Açık hesap tahsilatının fişi ve hesap hareketleri (Müşteriler): tahsilattan sonra kartın üstünde tahsilat ve "Fiş
      // yazdır"; fiş kendiliğinden basılmaz, düğmeyle basılır. Basılan, doğrudan basmanın ekran dışı kopyasından okunur
      // (yazıcı ucu taklit: 200). Kalan bakiye ve hareketler sunucunun kaydı. Dokunmatik tablette 44 px
      // Kâğıttaki ara başlık büyük harfle (rc-caption): "SON 2 HAREKET"
      'Müşteriler: tahsilattan sonra "Fiş yazdır" tahsilat fişini, "Yazdır" hesap hareketlerini basar; fiş kendiliğinden basılmaz',
      () =>
        withPage(ctx, 'tablet', 'kasa', async (page) => {
          const boot = await api.call('kasa', 'GET', '/bootstrap');
          const hesap = boot.paymentMethods.find((m) => m.kind === 'cari');
          // Tahsilat penceresinin ilk türü (açık hesap ve çevrim içi dışı)
          const tur = boot.paymentMethods.find((m) => m.kind !== 'cari' && m.kind !== 'online').name;
          const ad = `Fiş Deneme ${Date.now().toString(36).slice(-5)}`;
          const musteri = await api.call('mudur', 'POST', '/customers', { name: ad });
          const satis = await api.call('kasa', 'POST', '/orders', { type: 'tezgah' });
          const dolu = await api.call('kasa', 'POST', `/orders/${satis.id}/items`, { items: [{ productId: simple.id, qty: 3 }] });
          await api.call('kasa', 'POST', `/orders/${satis.id}/payments`, { methodId: hesap.id, amount: dolu.total, customerId: musteri.id });
          const para = (k) => new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(k / 100);
          const yazici = [];
          await page.route('**/api/kasa/fis', async (route) => {
            yazici.push(route.request().postDataJSON());
            await route.fulfill({ json: { ok: true } });
          });
          await go(ctx, page, '/musteriler');
          await page.evaluate(() => {
            window.__fisler = [];
            new MutationObserver((kayitlar) => {
              for (const el of kayitlar.flatMap((k) => [...k.addedNodes])) {
                if (el instanceof HTMLElement && el.matches('.rc-raster, .print-area')) window.__fisler.push({ lang: el.lang, metin: el.innerText || el.textContent });
              }
            }).observe(document.body, { childList: true, subtree: true });
          });
          const fisler = () => page.evaluate(() => window.__fisler);
          const bekle = async (n, what) => {
            for (let i = 0; i < 80 && (await fisler()).length < n; i++) await page.waitForTimeout(100);
            assert((await fisler()).length >= n, what);
          };
          await page.getByRole('searchbox', { name: 'Müşteri ara' }).fill(ad);
          await page.getByRole('button', { name: new RegExp(`^${ad}`) }).first().click({ timeout: 8000 });
          await page.getByRole('button', { name: 'Tahsilat al', exact: true }).click({ timeout: 8000 });
          const pencere = page.getByRole('dialog', { name: 'Açık hesap tahsilatı' });
          await pencere.waitFor();
          // Bir kısmı tahsil edilir: kalan bakiye fişte
          await pencere.getByRole('textbox', { name: /^Tutar/ }).fill('10');
          await pencere.getByRole('button', { name: '₺10,00 tahsil et', exact: true }).click();
          await pencere.waitFor({ state: 'hidden', timeout: 8000 });
          const dugme = page.getByRole('button', { name: 'Fiş yazdır', exact: true });
          await dugme.waitFor({ timeout: 8000 });
          const kart = await api.call('kasa', 'GET', `/customers/${musteri.id}`);
          const kalan = kart.customer.balance;
          assert(kalan === dolu.total - 1000, `bakiye ${kalan}, beklenen ${dolu.total - 1000}`);
          await page.getByText(`₺10,00 · ${tur} · kalan bakiye ₺${para(kalan)}`, { exact: true }).waitFor({ timeout: 5000 });
          // Kendiliğinden basılmaz
          await page.waitForTimeout(800);
          assert((await fisler()).length === 0 && yazici.length === 0, 'tahsilattan sonra fiş kendiliğinden basıldı');
          await settle(page);
          const small = await smallTargets(page);
          assert(!small.length, `44 px altı: ${small.join(', ')}`);
          await page.screenshot({ path: `${ROOT}/e2e/out/tablet-kasa-musteriler-tahsilat-fisi.png` });

          await dugme.click();
          await bekle(1, 'tahsilat fişi basılmadı');
          const [fis] = await fisler();
          const olmali = ['TAHSİLAT FİŞİ', `Müşteri ${ad}`, 'Tahsil eden', 'ALINAN', '10,00 TL', tur, 'Kalan bakiye', `${para(kalan)} TL`, 'BİLGİ FİŞİDİR · MALİ DEĞERİ YOKTUR'];
          const eksik = olmali.filter((x) => !fis.metin.includes(x));
          assert(fis.lang === 'tr' && !eksik.length, `tahsilat fişi: eksik ${eksik.join(', ')}; dil ${fis.lang}: ${fis.metin.slice(0, 300)}`);
          assert(!/ref |₺/.test(fis.metin), `tahsilat fişinde işlem kodu ya da ₺: ${fis.metin.slice(0, 300)}`);
          await page.waitForTimeout(400);
          assert(yazici.length === 1 && yazici[0].width === 576, `yazıcıya giden: ${yazici.length}`);

          await page.getByRole('button', { name: 'Hesap hareketlerini yazdır', exact: true }).click();
          await bekle(2, 'hesap hareketleri basılmadı');
          const dokum = (await fisler())[1].metin;
          const olmali2 = ['HESAP HAREKETLERİ', `Müşteri ${ad}`, 'SON 2 HAREKET', 'Tahsilat', '-10,00', `#${satis.no} adisyon`, `+${para(dolu.total)}`, 'BAKİYE', `${para(kalan)} TL`, 'BİLGİ FİŞİDİR · MALİ DEĞERİ YOKTUR'];
          const eksik2 = olmali2.filter((x) => !dokum.includes(x));
          assert(!eksik2.length, `hesap hareketleri: eksik ${eksik2.join(', ')}: ${dokum.slice(0, 400)}`);
        }),
    ],
  ];

  const results = [];
  // Tek akışı denemek için: ASILPOS_E2E_FLOW='Şimdi güncelle' node e2e/run.mjs --only=akis
  const wanted = process.env.ASILPOS_E2E_FLOW;
  for (const [name, fn] of flows) {
    if (wanted && !name.includes(wanted)) continue;
    try {
      await fn();
      results.push({ name, ok: true });
    } catch (e) {
      results.push({ name, ok: false, error: e instanceof Error ? e.message.split('\n')[0] : String(e) });
    }
  }
  return results;
}
