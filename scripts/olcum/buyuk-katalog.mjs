/**
 * Büyük katalog ölçümü (KP-14; sonuçlar ve hedefler docs/olcum/KP-14-buyuk-katalog.md). Her ürün sayısı için kendi geçici veri
 * klasörü ve boş portuyla mağaza kasası kurar (scripts/olcum/katalog.ts: Kenya ev ve yaşam mağazası, gerçekçi ürünler),
 * derlenmiş arayüzü sunan üretim sunucusunu başlatır ve ölçer:
 *
 * - Açılış verisi: ham ve gzip boyutu, sunucu süresi (yerel ağ arayüzünden 20 istek; p50 ve p95), ürün başına bayt
 * - Koşullu ürün yükü (uç varsa): ürün listesinin boyutu, 200 ve 304 süresi
 * - Tarayıcıda (Chrome, kasa ekranı ve 320 px telefon): satış ekranına giriş süresi (adresten ilk ürün kartına), JS belleği
 *   (çöp toplandıktan sonra), açılışta inen API baytı; yeniden yüklemede inen bayt; aramaya yazınca sonucun çizilme süresi
 * - İstemcinin bugünkü ürün araması (shared/urun-arama.ts `searchProducts`, aynı işlev Node'da): 300 sorgu
 * - Barkodla ürün ucu ve sunucuda arama (uç varsa): 1.000 istek, p50 ve p95
 * - Okutmadan satıra: barkod çözümü (önce istemcinin aramasıyla, sonra barkod ucuyla) + var olan kalem ekleme ucu
 *   (POST /orders/:id/items), 1.000 okutma (50 satışta 20'şer satır)
 * - KP-15a (mağazanın satış ekranı): satış ekranına giriş adresten okuyucunun kurulmasına ve arama kutusuna; ürün listesi
 *   olmadan da (GET /api/urunler tarayıcıda boş listeyle karşılanır: ilk açılışta tam liste gerekiyor mu); tarayıcıda
 *   okutmadan satırın çizilmesine (okuyucu benzetimi: 5 ms aralıklı tuşlar ve Enter; Enter'dan satırın çizildiği kareye,
 *   her dördüncü okutma önceki ürünün yinelenmesi: adet artışı), kasa ekranında ve 320 px telefonda 40'ar okutma
 *
 *   npm run build && node --import tsx scripts/olcum/buyuk-katalog.mjs [--n 3500,10000] [--etiket sonra] [--tarayicisiz]
 *
 * Sonuç e2e/out/olcum-kp14-<etiket>.json ve ekrana tablo. Süreler makineye bağlıdır: hedefin tutulması süreye değil
 * belirlenimci denetimlere bağlıdır (tests/buyuk-katalog.test.ts); bu betik hedefin bugünkü payını gösterir.
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { cpus, tmpdir, totalmem } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { chromium } from 'playwright-core';
import { PINS, ROOT, SWEEP_VIEWPORTS, startServer } from '../../e2e/lib.mjs';
import { katalogSatirlari } from './katalog.ts';
import { searchProducts } from '../../shared/urun-arama.ts';

const arg = (ad, varsayilan) => {
  const i = process.argv.indexOf(`--${ad}`);
  return i < 0 ? varsayilan : process.argv[i + 1];
};
const SAYILAR = String(arg('n', '3500,10000')).split(',').map(Number);
const ETIKET = arg('etiket', 'olcum');
const TARAYICI = !process.argv.includes('--tarayicisiz');

const yuzdelik = (xs, p) => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))];
};
const ms = (x) => Math.round(x * 10) / 10;
const ozet = (xs) => ({ p50: ms(yuzdelik(xs, 50)), p95: ms(yuzdelik(xs, 95)), n: xs.length });
const kb = (b) => Math.round(b / 102.4) / 10;

/** Belirlenimci karışık sorgular: ad sözcükleri, renk, ebat, stok kodu ve grup kodu başı, barkod */
function sorgular(satirlar, n = 1000) {
  const out = [];
  let a = 7;
  const r = () => ((a = (a * 1103515245 + 12345) % 2147483648) / 2147483648);
  for (let i = 0; i < n; i++) {
    const s = satirlar[Math.floor(r() * satirlar.length)];
    const tur = i % 6;
    if (tur === 0) out.push(s.name.split(' ')[0].toLowerCase());
    else if (tur === 1) out.push(s.name.split(' ').slice(0, 2).join(' ').toLowerCase());
    else if (tur === 2) out.push(s.attributes[0].value.toLowerCase());
    else if (tur === 3) out.push(s.sku.slice(0, 4).toLowerCase());
    else if (tur === 4) out.push(s.groupCode);
    else out.push(s.barcode);
  }
  return out;
}

async function istek(base, token, yol, basliklar = {}) {
  const t0 = performance.now();
  const res = await fetch(`${base}/api${yol}`, { headers: { authorization: `Bearer ${token}`, ...basliklar } });
  const text = await res.text();
  return { ms: performance.now() - t0, status: res.status, text, etag: res.headers.get('etag') };
}

/** Okuyucu benzetimi: 5 ms aralıklı tuşlar ve Enter */
async function okut(page, kod) {
  await page.keyboard.type(kod, { delay: 5 });
  await page.keyboard.press('Enter');
}

/** Satış ekranı hazır: okuyucu kurulu, arama kutusu çizili (KP-15a; ürün karosu yok) */
const satisHazir = (page) => page.waitForFunction(() => document.documentElement.dataset.okuyucu === 'acik' && !!document.querySelector('input[type=search]'), null, { timeout: 60_000 });

/**
 * Tarayıcıda okutmadan satıra (KP-15a): her okutmada Enter'ın anından (sayfanın ilk dinleyicisi, okuyucu katmanından önce)
 * satırların adet toplamının beklenene ulaştığı değişikliğin çizildiği kareye. 20 okutmada bir yeni satış
 */
async function okutmaOlcumu(page, base, barkodlar, adet = 40) {
  const sureler = [];
  let satista = 0;
  let onceki = null;
  for (let i = 0; i < adet; i++) {
    if (i > 0 && i % 20 === 0) {
      const eski = page.url();
      await page.goto(`${base}/satis`);
      await page.waitForURL((u) => u.href !== eski && /\/adisyon\//.test(u.pathname), { timeout: 30_000 });
      await satisHazir(page);
      satista = 0;
    }
    if (satista === 0) {
      // Sayfanın ilk etkileşimi ilk tuşu geciktirmesin (benzetimin tuşları sırayla gider; gerçek okuyucu beklemez)
      await page.getByRole('heading', { level: 1 }).click();
      await page.waitForTimeout(300);
    }
    const kod = i % 4 === 3 && onceki ? onceki : barkodlar[i % barkodlar.length];
    onceki = kod;
    satista++;
    await page.evaluate((beklenen) => {
      const toplam = () => [...document.querySelectorAll('li[data-satir]')].reduce((n, el) => n + Number(el.getAttribute('data-adet') ?? 0), 0);
      window.__olcum = new Promise((ok) => {
        const mo = new MutationObserver(() => {
          if (toplam() < beklenen) return;
          mo.disconnect();
          requestAnimationFrame(() => ok(performance.now() - window.__enter));
        });
        mo.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-adet'] });
      });
    }, satista);
    await okut(page, kod);
    try {
      sureler.push(await page.evaluate(() => Promise.race([window.__olcum, new Promise((_, no) => setTimeout(() => no(new Error('satır 10 sn içinde çizilmedi')), 10_000))])));
    } catch (e) {
      await page.screenshot({ path: join(ROOT, 'e2e/out/olcum-kp15a-okutma-hata.png') });
      throw new Error(`${i}. okutma (${kod}): ${e.message}`);
    }
  }
  return ozet(sureler);
}

async function tarayiciOlcumu(base, token, siparis, barkodlar) {
  // Kasa penceresi kalıcı bir tarayıcı profiliyle açılır (scripts/kasa: `--user-data-dir`), önbelleği diskte: her koşu kendi
  // geçici profiliyle. Gizli pencerenin bellek önbelleği büyük yanıtı (10.000 üründe ~6,6 MB) saklamaz, ölçümü bozardı
  const out = {};
  const exe = process.env.ASILPOS_E2E_CHROME || undefined;
  const profiller = mkdtempSync(join(tmpdir(), 'asilpos-olcum-profil-'));
  try {
    // `kucuk-pc-listesiz`: ürün listesi uca boş listeyle karşılanır (ilk açılışta tam liste gerekli mi; KP-15a)
    for (const tur of ['kucuk-pc', 'kucuk-telefon', 'kucuk-pc-listesiz']) {
      const gorunum = tur.replace('-listesiz', '');
      const listesiz = tur.endsWith('-listesiz');
      const kosular = [];
      let okutma = null;
      for (let k = 0; k < 3; k++) {
        const context = await chromium.launchPersistentContext(join(profiller, `${gorunum}-${k}`), {
          headless: process.env.ASILPOS_E2E_HEADED !== '1',
          ...(exe ? { executablePath: exe } : { channel: 'chrome' }),
          ...SWEEP_VIEWPORTS[gorunum],
          locale: 'tr-TR',
          timezoneId: 'Europe/Istanbul',
          reducedMotion: 'reduce',
        });
        await context.addInitScript((t) => localStorage.setItem('asilpos.token', t), token);
        // Okutmanın başlangıcı: Enter'ın anı, uygulamanın dinleyicilerinden önce
        await context.addInitScript(() => window.addEventListener('keydown', (e) => e.key === 'Enter' && (window.__enter = performance.now()), true));
        if (listesiz) await context.route('**/api/urunler', (r) => r.fulfill({ status: 200, contentType: 'application/json', headers: { 'cache-control': 'no-store' }, body: '{"products":[]}' }));
        const page = await context.newPage();
        const cdp = await context.newCDPSession(page);
        await cdp.send('Network.enable');
        const api = new Map();
        cdp.on('Network.responseReceived', (e) => {
          if (e.response.url.includes('/api/')) api.set(e.requestId, { id: e.requestId, yol: new URL(e.response.url).pathname, status: e.response.status, bayt: 0 });
        });
        // Önbellekten doğrulanan yanıtı Chrome 200 diye bildirir; teldeki durum (304) ek bilgide
        const tel = new Map();
        cdp.on('Network.responseReceivedExtraInfo', (e) => tel.set(e.requestId, e.statusCode));
        cdp.on('Network.loadingFinished', (e) => {
          const x = api.get(e.requestId);
          if (x) x.bayt = e.encodedDataLength;
        });
        const t0 = Date.now();
        await page.goto(`${base}/adisyon/${siparis}`);
        await satisHazir(page).catch(async (e) => {
          await page.screenshot({ path: join(ROOT, `e2e/out/olcum-kp14-hata-${tur}.png`) });
          throw e;
        });
        const giris = Date.now() - t0;
        await cdp.send('HeapProfiler.collectGarbage');
        await cdp.send('Performance.enable');
        const m = await cdp.send('Performance.getMetrics');
        const heap = m.metrics.find((x) => x.name === 'JSHeapUsedSize')?.value ?? 0;
        const ilkBayt = [...api.values()].filter((x) => /\/api\/(bootstrap|urunler)$/.test(x.yol)).reduce((s, x) => s + x.bayt, 0);
        // Aramaya yazınca sonucun çizilmesi (KP-15a: sunucuda arama, son tuştan 150 ms sonra istek). Sonuç listesinde
        // beklenir: önceki koşuların okuttuğu satırlarda da "Beige" geçer
        const ara = page.getByLabel(/Ürün ara|Search products/).first();
        const t1 = Date.now();
        await ara.fill('beige');
        await page.locator('ul[aria-label="Arama sonuçları"] button', { hasText: 'Beige' }).first().waitFor({ timeout: 30_000 });
        const arama = Date.now() - t1;
        await ara.fill('');
        if (k === 0) okutma = await okutmaOlcumu(page, base, barkodlar);
        const yenidenAdres = page.url();
        // Yeniden yükleme: koşullu yükte ürün listesi tarayıcı önbelleğinden (304), bugün açılış verisi yeniden iner
        api.clear();
        const t2 = Date.now();
        await page.goto(yenidenAdres);
        await satisHazir(page);
        const yeniden = Date.now() - t2;
        await page.waitForTimeout(300);
        const yenidenBayt = [...api.values()].filter((x) => /\/api\/(bootstrap|urunler)$/.test(x.yol)).reduce((s, x) => s + x.bayt, 0);
        const durumlar = [...api.values()].filter((x) => /\/api\/(bootstrap|urunler)$/.test(x.yol)).map((x) => `${x.yol.replace('/api/', '')} ${tel.get(x.id) ?? x.status}`);
        kosular.push({ giris, heapMB: Math.round(heap / 1e5) / 10, ilkKB: kb(ilkBayt), arama, yeniden, yenidenKB: kb(yenidenBayt), durumlar });
        await context.close();
      }
      const orta = (k) => yuzdelik(kosular.map((x) => x[k]), 50);
      out[tur] = { okutmadanSatir: okutma, girisMs: orta('giris'), heapMB: orta('heapMB'), ilkApiKB: orta('ilkKB'), aramaMs: orta('arama'), yenidenMs: orta('yeniden'), yenidenApiKB: orta('yenidenKB'), yenidenIstekler: kosular[2].durumlar, kosular };
    }
  } finally {
    rmSync(profiller, { recursive: true, force: true });
  }
  return out;
}

async function olc(n) {
  console.log(`\n── ${n} ürün ──`);
  const srv = await startServer({
    prepare: (dir) => {
      const r = spawnSync(process.execPath, ['--import', 'tsx', 'scripts/olcum/katalog.ts', dir, String(n)], { cwd: ROOT, encoding: 'utf8' });
      if (r.status !== 0) throw new Error(`Katalog kurulamadı:\n${r.stderr}`);
    },
  });
  const sonuc = { n };
  try {
    const login = async (pin) => (await (await fetch(`${srv.base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ pin }) })).json()).token;
    const kasa = await login(PINS.kasa);
    const patron = await login(PINS.patron);
    const satirlar = katalogSatirlari(n);

    // Açılış verisi
    for (const [kim, token] of [['kasa', kasa], ['patron', patron]]) {
      const sureler = [];
      let son;
      for (let i = 0; i < 20; i++) {
        son = await istek(srv.base, token, '/bootstrap');
        sureler.push(son.ms);
      }
      const b = JSON.parse(son.text);
      sonuc[`acilis_${kim}`] = { hamKB: kb(son.text.length), gzipKB: kb(gzipSync(son.text).length), sure: ozet(sureler), urunIcinde: Array.isArray(b.products), urunIsareti: b.urunIsareti ?? null };
    }
    // Koşullu ürün yükü
    const liste = await istek(srv.base, kasa, '/urunler');
    let urunler;
    if (liste.status === 200) {
      urunler = JSON.parse(liste.text).products;
      const s200 = [];
      const s304 = [];
      for (let i = 0; i < 10; i++) s200.push((await istek(srv.base, kasa, '/urunler')).ms);
      for (let i = 0; i < 20; i++) {
        const r = await istek(srv.base, kasa, '/urunler', { 'if-none-match': liste.etag });
        if (r.status !== 304) throw new Error(`304 beklenirdi: ${r.status}`);
        s304.push(r.ms);
      }
      sonuc.urunListesi = { hamKB: kb(liste.text.length), gzipKB: kb(gzipSync(liste.text).length), sure200: ozet(s200), sure304: ozet(s304) };
    } else {
      urunler = JSON.parse((await istek(srv.base, kasa, '/bootstrap')).text).products;
      sonuc.urunListesi = null;
    }
    const urunJson = JSON.stringify(urunler);
    sonuc.urunBasinaBayt = Math.round(urunJson.length / urunler.length);
    sonuc.urunBasinaGzipBayt = Math.round((gzipSync(urunJson).length / urunler.length) * 10) / 10;
    sonuc.ilkAcilisGzipKB = kb(sonuc.acilis_kasa.gzipKB * 1024 + (sonuc.urunListesi ? sonuc.urunListesi.gzipKB * 1024 : 0));
    sonuc.yenidenCekimGzipKB = sonuc.acilis_kasa.gzipKB;

    // Gün ve bir satış (satış ekranı için)
    const post = async (token, yol, govde) => {
      const t0 = performance.now();
      const res = await fetch(`${srv.base}/api${yol}`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify(govde) });
      const text = await res.text();
      if (!res.ok) throw new Error(`${yol} → ${res.status} ${text.slice(0, 200)}`);
      return { ms: performance.now() - t0, json: JSON.parse(text) };
    };
    await post(kasa, '/cash/day/open', { openingCash: 0 });
    const ilkSatis = (await post(kasa, '/orders', { type: 'tezgah' })).json.id;

    // Tarayıcı: mağazanın satış ekranı (KP-15a; ürün karosu yok). Okutulan ürünler katalogdan seyrek seçilmiş 40 barkod
    if (TARAYICI) {
      console.log('  tarayıcı');
      sonuc.tarayici = await tarayiciOlcumu(srv.base, kasa, ilkSatis, satirlar.filter((_, i) => i % 97 === 0).slice(0, 40).map((x) => x.barcode));
    }

    // İstemcinin bugünkü araması (Node'da aynı işlev; satış ekranının listesi: gizli ve kaldırılmış hariç)
    const qs = sorgular(satirlar);
    console.log('  istemci araması');
    const gorunur = urunler.filter((p) => !p.hidden && !p.extRemovedAt).map((p) => ({ ...p, site: false }));
    const istemci = qs.slice(0, 300).map((q) => {
      const t0 = performance.now();
      searchProducts(gorunur, q);
      return performance.now() - t0;
    });
    sonuc.istemciArama = ozet(istemci);

    // Barkod ucu ve sunucu araması
    const barkodUcu = (await istek(srv.base, kasa, `/urunler/barkod?kod=${satirlar[0].barcode}`)).status === 200;
    if (barkodUcu) {
      const b = [];
      for (let i = 0; i < 1000; i++) {
        const s = satirlar[(i * 7919) % satirlar.length];
        const r = await istek(srv.base, kasa, `/urunler/barkod?kod=${encodeURIComponent(s.barcode)}`);
        if (r.status !== 200) throw new Error(`barkod ${s.barcode} → ${r.status}`);
        b.push(r.ms);
      }
      sonuc.barkodUcu = ozet(b);
      const a = [];
      for (const q of qs) {
        const r = await istek(srv.base, kasa, `/urunler/ara?q=${encodeURIComponent(q)}`);
        if (r.status !== 200) throw new Error(`ara ${q} → ${r.status}`);
        a.push(r.ms);
      }
      sonuc.sunucuArama = ozet(a);
    }

    // Okutmadan satıra: 50 satışta 20'şer satır
    console.log('  okutmadan satıra');
    const cozum = [];
    const ekleme = [];
    const toplam = [];
    for (let s = 0; s < 50; s++) {
      const siparis = s === 0 ? ilkSatis : (await post(kasa, '/orders', { type: 'tezgah' })).json.id;
      for (let i = 0; i < 20; i++) {
        const satir = satirlar[(s * 20 + i) * 31 % satirlar.length];
        const t0 = performance.now();
        let productId;
        if (barkodUcu) {
          const r = await istek(srv.base, kasa, `/urunler/barkod?kod=${satir.barcode}`);
          productId = JSON.parse(r.text).product.id;
        } else {
          productId = searchProducts(gorunur, satir.barcode).exact[0].id;
        }
        const t1 = performance.now();
        await post(kasa, `/orders/${siparis}/items`, { items: [{ productId, qty: 1 }] });
        const t2 = performance.now();
        cozum.push(t1 - t0);
        ekleme.push(t2 - t1);
        toplam.push(t2 - t0);
      }
    }
    sonuc.okutmadanSatira = { cozum: ozet(cozum), ekleme: ozet(ekleme), toplam: ozet(toplam), cozumYolu: barkodUcu ? 'barkod ucu' : 'istemci araması' };
  } finally {
    await srv.stop();
  }
  console.log(JSON.stringify(sonuc, null, 2));
  return sonuc;
}

const sonuclar = [];
for (const n of SAYILAR) sonuclar.push(await olc(n));
const makine = { cpu: cpus()[0]?.model, cekirdek: cpus().length, bellekGB: Math.round(totalmem() / 1e9), node: process.version, tarih: new Date().toISOString() };
mkdirSync(join(ROOT, 'e2e/out'), { recursive: true });
const dosya = join(ROOT, `e2e/out/olcum-kp14-${ETIKET}.json`);
writeFileSync(dosya, `${JSON.stringify({ etiket: ETIKET, makine, sonuclar }, null, 2)}\n`);
console.log(`\nyazıldı: ${dosya}`);
