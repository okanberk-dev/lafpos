/**
 * Kenya şilini profilli kasa (KP-5b; docs/09-KENYA-PERAKENDE.md KP-5). Kasa kafe olarak kurulur (kurulum kodunun yanıtında
 * profil yok: tohum, yani menü ve masalar kalır); sahte Asil yönetim paneli şube profilini (kafe, KE, KES, en-KE, kesir 0)
 * bağlantı sorusunun yanıtında verir ("Panelden şimdi al"), gün kapalı olduğundan profil hemen uygulanır
 * (server/sync/panel-profil.ts, sync_state `panel.profil`'in `uygulanan` kaydı). Profil kafedir (KP-12'den sonra): bu
 * geçiş para birimini masa kartı ve masa adisyonu dahil dener; mağaza (perakende) profili kurulumda masasız ve menüsüz
 * açılır, onun taraması e2e/perakende.mjs.
 *
 * Ana ekranlar telefon ve bilgisayarda, açık ve koyu temada gezilir: giriş, masalar, satış ve adisyon, ödeme (nakit
 * önerileri dahil), kasa, vardiya devri ve gün sonu sayımı (banknot banknot), raporlar, Yönetim'de ürünler, ödeme
 * türleri ve ayarlar, patron paneli. Kurallar:
 *
 * - Görünen metinde (yazı, aria-label, title, yer tutucu) "₺" ve sözcük olarak "TL" yok.
 * - Banknot sayımında yalnız şilin küpürleri (1000, 500, 200, 100, 50; 40, 20, 10, 5, 1); lira banknotu ve kuruşlu
 *   küpür yok.
 * - Var olan kurallar: yatay taşma ve kırpılan öğe yok, dokunmatik ekranda 44 px altı hedef yok, sayfa hatası yok.
 *
 * Dar yerler uzun tutarla denenir: masa kartı ve ürün düğmesi "KES 1,234,560" ve "KES 5,260", sepet satırı, ödeme
 * tuş takımı. Türkiye'ye özel ekranlar (yazarkasa, paket platformları, yemek kartı) Türkiye dışındaki şubede kapalı
 * (KP-12; shared/profil-ekranlari.ts): ekranlar onların uçlarını hiç çağırmaz (her 4xx istek sorun sayılır). Görüntüler
 * e2e/out/kes-*.png.
 */
import { createServer } from 'node:http';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { apiClient, freePort, openContext as baglamAc, overflowReport, ROOT, seedFloor, settle, smallTargets, startServer, SWEEP_VIEWPORTS } from './lib.mjs';

/** Sahte panelin verdiği profil: Kenya kafesi (tests/para-bicimi.test.ts KE_PROFIL'i; vergi kodları tests/vergi-oranlari.test.ts'teki gibi) */
const KE_PROFIL = { v: 1, ulke: 'KE', isTuru: 'kafe', paraBirimi: 'KES', yerel: 'en-KE', kesir: 0, dil: 'en', vergi: { varsayilan: 'B', kodlar: [{ kod: 'B', oran: 16 }, { kod: 'C', oran: 0 }, { kod: 'A', oran: 0, muaf: true }] }, ozellikler: [] };
/**
 * Ekranlar cihazda Türkçe seçilmiş gibi açılır: profilin dili İngilizce, seçimsiz cihaz şubenin dilinde açılır (KS04),
 * denetimler Türkçe metinlerle yazıldı (seçimsiz cihazın İngilizcesi e2e/perakende.mjs `ekranDili`)
 */
const openContext = (browser, viewport, token) => baglamAc(browser, viewport, token, { dil: 'tr' });

const NB = ' ';
/** Sayımın beklenen küpür etiketleri (tlShort): "KES 1,000" … "KES 1" */
const KUPURLER = [1000, 500, 200, 100, 50, 40, 20, 10, 5, 1].map((n) => `KES${NB}${n.toLocaleString('en-KE')}`);

/**
 * Görünen metinde Türk lirasının simgesi (her yerde, süs öğesinde de) ya da sözcük olarak "TL" (yalnız süs öğesinde
 * tek başına duran adın baş harfleri sayılmaz: "Tiramisu Latte" → "TL"; aria-hidden tutar kopyası sayılır)
 */
const SIMGE = /₺/u;
const KOD = /(?<![\p{L}\d])TL(?![\p{L}\d])/u;

/** Telefon ve bilgisayar, açık ve koyu tema */
const GORUNUMLER = ['telefon', 'bilgisayar', 'koyu-telefon', 'koyu'];

const state = (path, name, act) => ({ path, name, act });

/** Adisyonun ödeme penceresi; `button` verilirse içinde o düğmeye basılır (Nakit: hızlı tutarlar) */
const odeme = (path, name, button) =>
  state(path, name, async (page) => {
    const bar = page.getByRole('button', { name: /^Sepet: / });
    if (await bar.isVisible()) await bar.click({ timeout: 5000 });
    await page.getByRole('button', { name: /^Öde · / }).first().click({ timeout: 5000 });
    const dialog = page.getByRole('dialog', { name: /^Ödeme · / });
    await dialog.waitFor({ timeout: 5000 });
    if (button) await dialog.getByRole('button', { name: button, exact: true }).click({ timeout: 5000 });
  });

/** Gün sonu penceresinin "Kasayı say" adımı (açık adisyon listesi boş verilir), banknot banknot sayım açık */
const gunSonuSayim = state('/kasa?gunsonu=1', 'gun-sonu-banknot', async (page) => {
  const close = page.getByRole('dialog', { name: /^Gün sonu · Z/ });
  await page.route('**/api/cash/open-orders', (route) => route.fulfill({ json: { blind: true, orders: [] } }));
  try {
    await page.goto(new URL('/kasa?gunsonu=1', page.url()).href, { waitUntil: 'domcontentloaded' });
    await settle(page);
    await close.waitFor({ timeout: 8000 });
    await close.getByRole('heading', { name: 'Kasayı say', exact: true }).waitFor({ timeout: 8000 });
  } finally {
    await page.unroute('**/api/cash/open-orders');
  }
  await close.getByRole('button', { name: 'Banknot banknot say', exact: true }).click({ timeout: 5000 });
  await close.getByRole('textbox', { name: `${KUPURLER[0]} adedi` }).waitFor({ timeout: 5000 });
});

/** Gün sonunun "Kasayı say" adımı, tuş takımıyla (tam şilinde virgül yerine 00) */
const gunSonuTuslar = state('/kasa?gunsonu=1', 'gun-sonu-tuslar', async (page) => {
  const close = page.getByRole('dialog', { name: /^Gün sonu · Z/ });
  await page.route('**/api/cash/open-orders', (route) => route.fulfill({ json: { blind: true, orders: [] } }));
  try {
    await page.goto(new URL('/kasa?gunsonu=1', page.url()).href, { waitUntil: 'domcontentloaded' });
    await settle(page);
    await close.getByRole('heading', { name: 'Kasayı say', exact: true }).waitFor({ timeout: 8000 });
  } finally {
    await page.unroute('**/api/cash/open-orders');
  }
  for (const k of ['1', '2', '3', '4', '5', '6', '00']) await close.getByRole('button', { name: k, exact: true }).first().click({ timeout: 5000 });
});

/** Vardiya devri: sayım penceresi adet adet (banknot banknot sayım ayarı açık) */
const vardiya = state('/kasa', 'vardiya', async (page) => {
  await page.getByRole('button', { name: 'Kasayı devret', exact: true }).click({ timeout: 5000 });
  await page.getByRole('button', { name: 'Adet adet', exact: true }).last().click({ timeout: 5000 });
  await page.getByRole('textbox', { name: `${KUPURLER[0]} adedi` }).last().waitFor({ timeout: 5000 });
});

/** Rol başına taranan ekranlar (`@buyuk` uzun tutarlı masa, `@orta` KES 5,260'lık tezgâh, `@s2` hesabı istenmiş masa) */
const ROUTES = {
  giris: ['/giris'],
  kasa: [
    '/masalar',
    '/satis',
    '@buyuk',
    '@orta',
    odeme('@buyuk', 'odeme'),
    odeme('@buyuk', 'odeme-nakit', 'Nakit'),
    odeme('@orta', 'odeme-nakit', 'Nakit'),
    odeme('@s2', 'odeme-kalem', 'Kalem seç'),
    '/kasa',
    vardiya,
    gunSonuTuslar,
    gunSonuSayim,
    '/siparisler',
  ],
  patron: [
    '/patron',
    '/masalar',
    '@buyuk',
    '/kasa',
    gunSonuSayim,
    '/raporlar',
    state('/raporlar', 'urunler', (page) => page.getByRole('tab', { name: 'Ürünler', exact: true }).click({ timeout: 5000 })),
    state('/raporlar', 'adisyon', (page) => page.getByRole('tab', { name: 'Adisyonlar', exact: true }).click({ timeout: 5000 })),
    // Kenya kafesinde de kapalı: adresle açılmaz, ana ekrana döner
    '/etiket',
    '/yonetim/genel',
    '/yonetim/menu',
    state('/yonetim/menu', 'yeni-urun', async (page) => {
      await page.getByRole('button', { name: 'Yerel ürün', exact: true }).first().click({ timeout: 5000 });
      const drawer = page.getByRole('dialog', { name: 'Yeni yerel ürün' });
      await drawer.waitFor({ timeout: 5000 });
      // Vergi kodlu şubede oran yerine vergi kodu seçilir (KP-6b): profilin kodları B %16, C %0, A muaf; yeni ürün
      // varsayılan kodla (B); oran seçimi yok. Cihazda Türkçe seçili (`openContext`): sözlüğün Türkçesi (seçim profilin
      // `dil`'inden üstündür, src/lib/dil.ts `dilOku`)
      const kod = drawer.getByRole('combobox', { name: 'Vergi kodu', exact: true });
      await kod.waitFor({ timeout: 5000 });
      const secenekler = await kod.locator('option').evaluateAll((os) => os.map((o) => `${o.value}=${o.textContent}`));
      if (JSON.stringify(secenekler) !== JSON.stringify(['B=B · %16', 'C=C · %0', 'A=A · muaf'])) throw new Error(`vergi kodu seçenekleri profilin kodları değil: ${JSON.stringify(secenekler)}`);
      if ((await kod.inputValue()) !== 'B') throw new Error(`yeni ürünün vergi kodu B değil: ${await kod.inputValue()}`);
      if (await drawer.getByRole('combobox', { name: 'KDV', exact: true }).count()) throw new Error('vergi kodlu şubede oran seçimi de görünüyor');
    }),
    '/yonetim/secenekler',
    '/yonetim/odeme',
    '/yonetim/ayarlar',
    '/musteriler',
  ],
};

/** Sahte panel: kurulum kodunu profilsiz (kafe olarak), bağlantı sorusunu KES profiliyle karşılar; başka her uca 404 */
function fakePanel(port) {
  const seen = [];
  const server = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      const url = new URL(req.url ?? '/', 'http://x');
      seen.push(`${req.method} ${url.pathname}`);
      const send = (status, body) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
      if (req.method === 'POST' && url.pathname === '/api/asilpos/kurulum') return send(200, { ok: true, sube: { id: 'nairobi', ad: 'Nairobi' }, baglanti: {} });
      if (req.method === 'GET' && url.pathname === '/api/panel/pos/baglanti') return send(200, { ok: true, profil: KE_PROFIL });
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

/** Sayfanın görünen metni ve erişilebilir adlarında "₺" ya da "TL" */
async function yasakMetinler(page) {
  const found = await page.evaluate(
    ([simge, kod]) => {
      const sx = new RegExp(simge, 'u');
      const kx = new RegExp(kod, 'u');
      const out = new Set();
      const skip = (el) => !el || !!el.closest('script, style, noscript, [hidden]');
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const text = node.nodeValue ?? '';
        const el = node.parentElement;
        if (skip(el)) continue;
        // Muaf olan yalnız baş harf avatarı: süs öğesinde (aria-hidden) tek başına duran iki harf ("Tiramisu Latte" → "TL").
        // Rakamlı ya da başka sözcüklü her "TL" (aria-hidden bir görsel tutar kopyası dahil) sayılır
        const basHarf = /^\s*TL\s*$/u.test(text) && !!el.closest('[aria-hidden="true"]');
        if (sx.test(text) || (kx.test(text) && !basHarf)) out.add(text.trim().replace(/\s+/g, ' ').slice(0, 80));
      }
      for (const el of document.querySelectorAll('[aria-label], [title], [placeholder]')) {
        if (skip(el)) continue;
        for (const v of [el.getAttribute('aria-label'), el.getAttribute('title'), el.getAttribute('placeholder')]) if (v && (sx.test(v) || kx.test(v))) out.add(v.slice(0, 80));
      }
      return [...out].slice(0, 6);
    },
    [SIMGE.source, KOD.source],
  );
  return found;
}

/**
 * Tutar kutusundan taşıyor mu (dar yerler: karo, masa kartı, ürün düğmesi, sepet satırı): "KES" yazan her yazının
 * kutusu, zemini, çerçevesi ya da kırpması olan en yakın atasının içinde kalmalı (sayfa taşmasını overflowReport arar)
 */
async function tasanTutarlar(page) {
  return page.evaluate(() => {
    const out = new Set();
    const range = document.createRange();
    const kutu = (el) => {
      for (let p = el; p && p !== document.body; p = p.parentElement) {
        const st = getComputedStyle(p);
        if (st.overflowX !== 'visible' || st.backgroundColor !== 'rgba(0, 0, 0, 0)' || parseFloat(st.borderLeftWidth) > 0 || parseFloat(st.borderRightWidth) > 0 || st.boxShadow !== 'none') return p;
      }
      return null;
    };
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!/KES/.test(node.nodeValue ?? '')) continue;
      const el = node.parentElement;
      if (!el || el.closest('.sr-only, [hidden]')) continue;
      range.selectNodeContents(node);
      const rects = [...range.getClientRects()].filter((r) => r.width > 0.5);
      if (!rects.length) continue;
      const box = kutu(el);
      if (!box) continue;
      const b = box.getBoundingClientRect();
      // Kaydırılan kabın içindeki yazı kaydırılarak görünür (şerit, tablo): kırpma sayılmaz
      if (box.scrollWidth > box.clientWidth + 1 && /(auto|scroll)/.test(getComputedStyle(box).overflowX)) continue;
      const sol = Math.min(...rects.map((r) => r.left));
      const sag = Math.max(...rects.map((r) => r.right));
      if (sol < b.left - 1 || sag > b.right + 1) out.add(`"${(node.nodeValue ?? '').trim().slice(0, 40)}" kutusundan ${Math.round(Math.max(b.left - sol, sag - b.right))} px taşıyor`);
    }
    return [...out].slice(0, 6);
  });
}

/** Banknot sayımı görünüyorsa etiketleri yalnız şilin küpürleri mi */
async function kupurSorunlari(page) {
  const labels = await page.locator('input[aria-label$=" adedi"]').evaluateAll((els) => els.filter((e) => e.getBoundingClientRect().width > 0).map((e) => e.getAttribute('aria-label').replace(/ adedi$/, '')));
  if (!labels.length) return [];
  const out = [];
  const beklenen = new Set(KUPURLER);
  for (const l of labels) if (!beklenen.has(l)) out.push(`şilin olmayan küpür: ${l}`);
  if (new Set(labels).size !== KUPURLER.length) out.push(`küpürler: ${[...new Set(labels)].join(', ')}`);
  return out;
}

export async function runKenya(browser) {
  const failures = [];
  let pages = 0;
  const port = await freePort();
  const fake = fakePanel(port);
  await fake.listen();
  const adres = `http://127.0.0.1:${port}`;
  const server = await startServer({
    jobs: true,
    env: { LAFMALIYET_URL: adres, LAFMALIYET_SYNC_SECRET: 'k'.repeat(40) },
    prepare: (dataDir) => writeFileSync(join(dataDir, 'kurulum-kodu.json'), JSON.stringify({ adres, kod: 'Kenya_kurulumu-'.repeat(2) })),
  });
  try {
    const api = apiClient(server.base);
    await api.loginAll();
    // Kurulum şubeyi verince profil bağlantı sorusuyla ("Panelden şimdi al") gelir
    await until(() => api.call('patron', 'POST', '/admin/baglanti/panelden-al'), 20_000, `bağlantı sorusu yapılamadı (panelin gördüğü: ${fake.seen.join(', ')})`);
    const boot = await until(
      async () => {
        const b = await api.call('patron', 'GET', '/bootstrap');
        return b.profil?.paraBirimi === 'KES' && b.products.length ? b : null;
      },
      20_000,
      `profil uygulanmadı (panelin gördüğü: ${fake.seen.join(', ')})`,
    );
    await api.call('patron', 'PUT', '/admin/settings', { banknoteCount: true });
    const seed = await seedFloor(api);
    // Dar yerler için uzun tutarlar: KES 1,234,560 ve KES 5,260 (ürün düğmesi, masa kartı, sepet, ödeme)
    const categoryId = boot.products[0].categoryId;
    const buyukUrun = await api.call('patron', 'POST', '/admin/products', { categoryId, name: 'Jiko Deluxe', price: 123_456_000, kdvRate: 0, favorite: true });
    const ortaUrun = await api.call('patron', 'POST', '/admin/products', { categoryId, name: 'Kikoy Throw', price: 526_000, kdvRate: 0, favorite: true });
    const buyuk = await api.call('garson', 'POST', '/orders', { type: 'masa', tableId: seed.tables[2].id, guests: 2 });
    await api.call('garson', 'POST', `/orders/${buyuk.id}/items`, { items: [{ productId: buyukUrun.id, qty: 1 }] });
    const orta = await api.call('kasa', 'POST', '/orders', { type: 'tezgah' });
    await api.call('kasa', 'POST', `/orders/${orta.id}/items`, { items: [{ productId: ortaUrun.id, qty: 1 }] });
    const adres2 = { '@s2': `/adisyon/${seed.s2.id}`, '@buyuk': `/adisyon/${buyuk.id}`, '@orta': `/adisyon/${orta.id}` };

    for (const viewport of GORUNUMLER) {
      for (const role of Object.keys(ROUTES)) {
        const token = role === 'giris' ? null : api.tokens[role];
        const { context, page, problems } = await openContext(browser, viewport, token);
        try {
          for (const entry of ROUTES[role]) {
            const route = typeof entry === 'string' ? entry : entry.path;
            const extra = typeof entry === 'string' ? null : entry;
            problems.length = 0;
            await page.goto(server.base + (adres2[route] ?? route), { waitUntil: 'domcontentloaded' });
            await settle(page);
            if (extra) {
              try {
                await extra.act(page);
                await settle(page);
              } catch (e) {
                problems.push(`durum kurulamadı (${extra.name}): ${String(e?.message ?? e).split('\n')[0]}`);
              }
            }
            const where = `kes · ${viewport} · ${role} · ${route}${extra ? ` › ${extra.name}` : ''}`;
            for (const t of await yasakMetinler(page)) problems.push(`Türk lirası yazısı: "${t}"`);
            for (const k of await kupurSorunlari(page)) problems.push(k);
            for (const t of await tasanTutarlar(page)) problems.push(`taşan tutar: ${t}`);
            const overflow = await overflowReport(page);
            if (overflow.page > 1) problems.push(`sayfa ${overflow.page} px yatay taşıyor`);
            for (const o of overflow.items) problems.push(`${o.kind ?? 'taşan öğe'}: ${o.text} (sol ${o.left}, sağ ${o.right})`);
            if (SWEEP_VIEWPORTS[viewport].hasTouch) {
              const small = await smallTargets(page);
              if (small.length) problems.push(`44 px altı ${small.length} hedef: ${small.slice(0, 6).join(', ')}`);
            }
            const slug = `${route}${extra ? `-${extra.name}` : ''}`.replace(/^[/@]/, '').replace(/[^\p{L}\d]+/gu, '-');
            await page.screenshot({ path: join(ROOT, `e2e/out/kes-${viewport}-${role}-${slug}.png`) });
            pages++;
            for (const p of problems) failures.push(`${where}: ${p}`);
          }
        } finally {
          await context.close();
        }
      }
    }
  } catch (e) {
    failures.push(`kurulum: ${String(e?.message ?? e).split('\n')[0]}`);
  } finally {
    await server.stop();
    await fake.close();
  }
  return { failures, pages };
}
