/**
 * Sitesiz kurulum (DS-2, Ş-E9 kabul ölçütü), sahte Asil yönetim paneliyle: kurucu veri klasörüne kurulum kodunu bırakır,
 * kasa ilk açılışta L'Affogato tohumuyla doğar, kodu panele verir; panelin yanıtı `site: false` ve `kip: 'panel'` der.
 * Sonra:
 *
 * 1. Kasada ürün yok, tek "Salon" bölümü, karaoke odası yok; menünün kaynağı Asil yönetim paneli; işletme adı şubenin.
 * 2. Kasanın günlük ekranlarında ve Yönetim'in menü, masa planı ve panel ekranlarında "site", "uygulama", "web" ve
 *    "laffogato" sözü geçmez; Siparişler'de Online sekmesi, Masa planı'nda QR düğmeleri yok.
 *
 * Görüntüler e2e/out/sitesiz-*.png.
 */
import { createServer } from 'node:http';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { apiClient, freePort, openContext, ROOT, settle, startServer } from './lib.mjs';

/** Ş-E9: sitesiz kasada görünmeyecek sözler (sözcük başında; "Uygula" düğmesi "uygulama" değildir) */
const YASAK = /(^|[^\p{L}])(site|uygulama|web|laffogato)/iu;

/** Taranan ekranlar: kasanın günlük ekranları ve site öğesi taşıyan yönetim bölümleri */
const EKRANLAR = ['/masalar', '/siparisler', '/yonetim/menu', '/yonetim/masa-plani', '/yonetim/entegrasyon'];

/** Sahte panel: kurulum kodunu sitesiz şube yanıtıyla karşılar; başka her uca 404 (kasa o uçlara bugünkü gibi davranır) */
function fakePanel(port) {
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
        return send(200, { ok: true, sube: { id: 'kadikoy', ad: 'Kadıköy' }, baglanti: {}, site: false, kip: 'panel' });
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
    await step('kurulum yanıtı site: false: kasa menüsüz, tek Salon, karaokesiz, panel kipinde, işletme adı şubenin', async () => {
      boot = await until(
        async () => {
          const b = await api.call('patron', 'GET', '/bootstrap');
          return b.products.length === 0 && b.sections.length === 1 ? b : null;
        },
        20_000,
        `kurulum kodu panele verilmedi ya da tohum kalktı mı (panelin gördüğü: ${fake.seen.join(', ')})`,
      );
      if (boot.sections[0].name !== 'Salon') throw new Error(`bölüm: ${boot.sections[0].name}`);
      const masalar = boot.tables.filter((t) => t.active);
      if (masalar.length !== 8 || masalar.some((t) => t.kind !== 'masa')) throw new Error(`masalar: ${masalar.map((t) => `${t.name}/${t.kind}`).join(', ')}`);
      if (boot.settings.businessName !== 'Kadıköy') throw new Error(`işletme adı: ${boot.settings.businessName}`);
      if (/laffogato/i.test(boot.settings.receiptFooter)) throw new Error(`fiş altı: ${boot.settings.receiptFooter}`);
      if (boot.integrations.laffogatoUrl) throw new Error('site adresi yazılmış');
      if (boot.integrations.menuKipi !== 'panel') throw new Error(`menünün kaynağı: ${boot.integrations.menuKipi}`);
    });

    await step(`bilgisayarda patron: ${EKRANLAR.join(', ')} ekranlarında site sözü yok; Online sekmesi ve QR düğmeleri yok`, async () => {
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
            const masa = boot?.tables.find((t) => t.active && t.kind === 'masa');
            if (masa) {
              await page.locator(`[data-table-id="${masa.id}"]`).click({ timeout: 5000 });
              await page.getByRole('heading', { name: masa.name, exact: true }).waitFor({ timeout: 5000 });
              const panel = await page.locator('main').first().innerText();
              for (const line of panel.split('\n')) if (YASAK.test(line)) bulunan.push(`${path} › ${masa.name}: "${line.trim().slice(0, 120)}"`);
              if (await page.getByRole('button', { name: 'QR üret', exact: true }).count()) bulunan.push('/yonetim/masa-plani: QR üret görünüyor');
            }
          }
        }
      } finally {
        await context.close();
      }
      const hatalar = problems.filter((p) => p.startsWith('sayfa hatası'));
      if (bulunan.length || hatalar.length) throw new Error([...new Set(bulunan)].concat(hatalar).join(' | '));
    });
  } finally {
    await server.stop();
    await fake.close();
  }
  return results;
}
