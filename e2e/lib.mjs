/**
 * Uçtan uca testlerin ortak parçaları: sunucuyu geçici veriyle başlatma, API ile oturum ve örnek veri,
 * tarayıcı (sistemdeki Chrome, playwright-core) ve sayfa denetimleri.
 *
 * Yöntem anthropics/skills `webapp-testing` skill'inden uyarlandı (bkz. .claude/skills/webapp-testing):
 * sunucunun yaşam döngüsünü betik yönetir, sayfa yüklenince önce gözlenir, sonra eylem yapılır.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

export const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));

export const PINS = { patron: '1897', mudur: '2468', kasa: '1111', garson: '2222', bar: '3333' };

/** Telefon dokunmatik ve ince imleçsiz; tablet dokunmatik; bilgisayar fare */
export const VIEWPORTS = {
  telefon: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
  /** Küçük telefon (320 × 568: en dar ekran; WCAG 1.4.10'un yeniden akış eni) */
  'kucuk-telefon': { viewport: { width: 320, height: 568 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
  tablet: { viewport: { width: 768, height: 1024 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
  bilgisayar: { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 },
  /** Dokunmatik ekranlı kasa bilgisayarı (fare de bağlı: birincil giriş fare, ama dokunmatik): kasa ve garson ekranları, 44 px */
  'dokunmatik-pc': { viewport: { width: 1366, height: 768 }, deviceScaleFactor: 1, hasTouch: true },
  /** Koyu tema (sistem ayarı): yalnız patronun ekranları taranır */
  koyu: { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1, colorScheme: 'dark' },
  /** Koyu tema telefonda (patronun en sık baktığı yer): yalnız patronun ekranları */
  'koyu-telefon': { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, colorScheme: 'dark' },
};

/**
 * Kasa uygulamasının açıldığı küçük ve alçak ekranlar (sahip, 23 Kas 2026: "exe'deki butonlar her ekrana tam uyumlu
 * değil: tablet, küçük PC, laptop, mobil"). Yalnız kasa taraması (run.mjs) döner; demo ve Uzaktan taramaları
 * VIEWPORTS'la kalır (süre). Kiosk Chrome tam ekrandır: görünen alan ekranın çözünürlüğü bölü Windows ölçeği
 */
export const KASA_VIEWPORTS = {
  /** Yatay tablet ve 15" dokunmatik POS terminali */
  'yatay-tablet': { viewport: { width: 1024, height: 768 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
  /** Küçük kasa bilgisayarı: 1366 × 768 ekran, Windows ölçeği %125 (masa planı burada düğme olmaktan çıkıyordu) */
  'kucuk-pc': { viewport: { width: 1093, height: 614 }, deviceScaleFactor: 1.25, hasTouch: true },
  /** Alçak ekran: yatay telefon; sahne kendi içinde kayar (index.css). Yalnız kasa ve garson ekranları */
  'yatay-telefon': { viewport: { width: 844, height: 390 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
};

/** Kasa taramasının bütün ekranları */
export const SWEEP_VIEWPORTS = { ...VIEWPORTS, ...KASA_VIEWPORTS };

/** Bu boyutta yalnız bu roller taranır (yazılmayan boyutta bütün roller) */
export const VIEWPORT_ROLES = {
  'dokunmatik-pc': ['kasa', 'garson'],
  koyu: ['patron'],
  'koyu-telefon': ['patron'],
  'yatay-telefon': ['kasa', 'garson'],
};

export async function freePort() {
  return new Promise((ok, fail) => {
    const s = createServer();
    s.once('error', fail);
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => ok(port));
    });
  });
}

/**
 * Derlenmiş arayüzü sunan üretim sunucusunu boş bir veri klasörüyle başlatır (ilk açılışta örnek kurulum yüklenir).
 * `jobs`: arka plan işleri açık (internet kesintisi denemesi); `env`: ek ayarlar (ör. sahte lafmaliyet adresi);
 * `prepare(dataDir)`: sunucu açılmadan veri klasörüne yazılacaklar (ör. kurucunun bıraktığı kurulum kodu).
 * Dönen `restart(ek)`: sunucuyu aynı veri klasörü ve aynı kapıyla, verilen ek ayarlarla yeniden başlatır (Windows
 * kurulumunda ayarlar dosyası değişince bekçinin yaptığı; e2e/acilis.mjs). `arada(dataDir)`: sunucu kapalıyken koşar (ör.
 * bekçinin yedeği yerine koyması)
 */
export async function startServer({ jobs = false, env: extra = {}, prepare } = {}) {
  if (!existsSync(join(ROOT, 'dist/web/index.html'))) throw new Error('Önce arayüzü derleyin: npm run build');
  const dataDir = mkdtempSync(join(tmpdir(), 'asilpos-e2e-'));
  if (prepare) prepare(dataDir);
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  let log = '';
  let child = null;
  const open = async (more = {}) => {
    child = spawn(process.execPath, ['--import', 'tsx', 'server/index.ts'], {
      cwd: ROOT,
      // Ayarlar dosyası veri klasöründe (Windows kurulumundaki ayarlar.env gibi): Yönetim › Bağlantı bilgileri yazabilsin
      env: { ...process.env, NODE_ENV: 'production', ASILPOS_DATA_DIR: dataDir, ASILPOS_PORT: String(port), ASILPOS_HOST: '127.0.0.1', ASILPOS_AYAR_DOSYASI: join(dataDir, 'ayarlar.env'), ...(jobs ? {} : { ASILPOS_NO_JOBS: '1' }), ...extra, ...more },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const me = child;
    child.stdout.on('data', (d) => (log += d));
    child.stderr.on('data', (d) => (log += d));
    const deadline = Date.now() + 30_000;
    for (;;) {
      if (me.exitCode != null) throw new Error(`Sunucu açılamadı:\n${log}`);
      try {
        const r = await fetch(`${base}/api/health`);
        if (r.ok) break;
      } catch {
        /* henüz dinlemiyor */
      }
      if (Date.now() > deadline) throw new Error(`Sunucu 30 sn içinde hazır olmadı:\n${log}`);
      await new Promise((r) => setTimeout(r, 200));
    }
  };
  const close = async () => {
    const me = child;
    if (!me) return;
    me.kill('SIGTERM');
    await new Promise((r) => (me.exitCode != null ? r() : me.once('exit', r)));
  };
  await open();
  return {
    base,
    /** Veri klasörü (veritabanı `lafpos.db`): akışın saatten bağımsız kurulumu için (ör. kapanan günü düne almak) */
    dataDir,
    log: () => log,
    restart: async (more = {}, arada = null) => {
      await close();
      await arada?.(dataDir);
      await open(more);
    },
    stop: async () => {
      await close();
      rmSync(dataDir, { recursive: true, force: true });
    },
  };
}

export function apiClient(base) {
  const tokens = {};
  async function call(who, method, path, body) {
    const res = await fetch(`${base}/api${path}`, {
      method,
      headers: { 'content-type': 'application/json', ...(tokens[who] ? { authorization: `Bearer ${tokens[who]}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    const json = text && (text.startsWith('{') || text.startsWith('[')) ? JSON.parse(text) : text;
    if (!res.ok) throw new Error(`${method} ${path} → ${res.status} ${text.slice(0, 200)}`);
    return json;
  }
  return {
    tokens,
    call,
    async loginAll() {
      for (const [who, pin] of Object.entries(PINS)) tokens[who] = (await call('', 'POST', '/auth/login', { pin })).token;
    },
  };
}

/** Ekranlar boş görünmesin: gün açık, bir masada hazır kalem, bir masada hesap istenmiş, bir tezgâh siparişi */
export async function seedFloor(api) {
  const boot = await api.call('kasa', 'GET', '/bootstrap');
  await api.call('kasa', 'POST', '/cash/day/open', { openingCash: 100000 });
  // Kurulum self serviste açılır; kasa taraması ve akışlar masalı sürümü (masaya servis) dener, demo self servisi
  await api.call('patron', 'PUT', '/admin/settings', { serviceMode: 'masa' });
  const product = (name) => boot.products.find((p) => p.name === name);
  const tables = boot.tables.filter((t) => t.kind === 'masa');
  const s1 = await api.call('garson', 'POST', '/orders', { type: 'masa', tableId: tables[0].id, guests: 2 });
  // Kalem eklemek siparişi bara/mutfağa gönderir
  const filled = await api.call('garson', 'POST', `/orders/${s1.id}/items`, {
    items: [
      { productId: product('Latte').id, size: 'M', qty: 2 },
      { productId: product('Türk Kahvesi').id, qty: 1 },
    ],
  });
  await api.call('bar', 'POST', '/kitchen/status', { itemIds: [filled.items[0].id], status: 'hazir' });
  const s2 = await api.call('garson', 'POST', '/orders', { type: 'masa', tableId: tables[1].id, guests: 1 });
  await api.call('garson', 'POST', `/orders/${s2.id}/items`, { items: [{ productId: product('Espresso').id, qty: 1 }] });
  await api.call('kasa', 'POST', `/orders/${s2.id}/bill`, {});
  const tz = await api.call('kasa', 'POST', '/orders', { type: 'tezgah' });
  await api.call('kasa', 'POST', `/orders/${tz.id}/items`, { items: [{ productId: product('Latte').id, size: 'L', qty: 1 }] });
  return { boot, s1, s2, tz, tables };
}

/** `args`: bu tarayıcının ek bayrakları (sesli akışın sahte mikrofonu gibi) */
export async function launchBrowser(args = []) {
  const executablePath = process.env.ASILPOS_E2E_CHROME || undefined;
  return chromium.launch({ headless: process.env.ASILPOS_E2E_HEADED !== '1', args, ...(executablePath ? { executablePath } : { channel: 'chrome' }) });
}

/**
 * Bağlam kapanırken yarıda kalan istek yakalayıcıları susar. Sayfa sunucuyu aralıksız yoklarken kapanan bağlam, yanıtı
 * değiştiren yakalayıcıyı (`route.fetch`) işinin ortasında keser; o hatayı bekleyen kimse olmadığı için bütün koşu çökerdi.
 * Kapanmadan önceki hatalar bugünkü gibi görünür
 */
export function sessizKapanan(context) {
  const kapat = context.close.bind(context);
  context.close = async (secenek) => {
    await Promise.all([context, ...context.pages()].map((x) => x.unrouteAll({ behavior: 'ignoreErrors' }).catch(() => undefined)));
    return kapat(secenek);
  };
  return context;
}

/**
 * Rolün oturum jetonunu sayfa açılmadan yerleştirir; konsol ve ağ hatalarını toplar. `dil` verilirse cihazın dil seçimi
 * de yerleşir (`asilpos.pref.dil`, src/lib/dil.ts): seçimsiz cihaz şubenin dilinde açılır (KS04), Türkçe metinlerle yazılmış
 * denetimler İngilizce şubede `{ dil: 'tr' }` ile açar
 */
export async function openContext(browser, viewport, token, { dil } = {}) {
  const context = sessizKapanan(await browser.newContext({ ...SWEEP_VIEWPORTS[viewport], locale: 'tr-TR', timezoneId: 'Europe/Istanbul', reducedMotion: 'reduce' }));
  if (token) await context.addInitScript((t) => localStorage.setItem('asilpos.token', t), token);
  if (dil) await context.addInitScript((d) => localStorage.setItem('asilpos.pref.dil', JSON.stringify(d)), dil);
  const page = await context.newPage();
  const problems = [];
  page.on('console', (m) => {
    if (m.type() === 'error') problems.push(`konsol: ${m.text().slice(0, 200)}`);
  });
  page.on('pageerror', (e) => problems.push(`sayfa hatası: ${e.message.slice(0, 200)}`));
  page.on('response', (r) => {
    if (r.status() >= 400) problems.push(`istek ${r.status()}: ${r.request().method()} ${new URL(r.url()).pathname}`);
  });
  return { context, page, problems };
}

/**
 * Denemelerin uydurma işletme logoları (shared/isletme-logosu.ts): çok geniş, çok dik, küçük, koyu, beyaz (ikisi de saydam
 * zeminli), zemini dolu ve en yaygın düzen: renkli amblemin altında tek satır ad (koyu ve beyaz; saydam zeminli).
 * Tarayıcının tuvalinde çizilir: saydam PNG, gerçek harflerle. Döner: PNG'nin baytları
 */
export const ORNEK_LOGOLAR = {
  genis: { en: 1200, boy: 110, renk: '#c2410c', yazi: ['ORNEK HOMEWARE LTD'], punto: 112 },
  dik: { en: 240, boy: 760, renk: '#0f766e', yazi: ['O', 'R', 'N', 'E', 'K'], punto: 150 },
  kucuk: { en: 150, boy: 56, renk: '#b91c1c', yazi: ['ornek'], punto: 48 },
  koyu: { en: 560, boy: 250, renk: '#111111', yazi: ['ORNEK', 'MAGAZA'], punto: 116 },
  beyaz: { en: 560, boy: 250, renk: '#ffffff', yazi: ['ORNEK', 'MAGAZA'], punto: 116 },
  dolu: { en: 480, boy: 320, renk: '#f5d90a', zemin: '#1e3a8a', yazi: ['ORNEK'], punto: 120 },
  amblemKoyu: { en: 520, boy: 600, renk: '#111111', amblem: '#ff5a1f', yazi: ['ORNEK EVI'], punto: 84 },
  amblemBeyaz: { en: 520, boy: 600, renk: '#ffffff', amblem: '#1d4ed8', yazi: ['ORNEK EVI'], punto: 84 },
};
export async function ornekLogo(page, ad) {
  const b64 = await page.evaluate(({ en, boy, renk, zemin, amblem, yazi, punto }) => {
    const c = Object.assign(document.createElement('canvas'), { width: en, height: boy });
    const x = c.getContext('2d');
    if (zemin) {
      x.fillStyle = zemin;
      x.fillRect(0, 0, en, boy);
    }
    // Amblem: üstte daire, ad altındaki şeritte
    const ust = amblem ? boy - punto * 1.1 : 0;
    if (amblem) {
      x.fillStyle = amblem;
      x.beginPath();
      x.arc(en / 2, ust / 2, ust / 2 - punto * 0.15, 0, Math.PI * 2);
      x.fill();
    }
    x.fillStyle = renk;
    x.font = `800 ${punto}px sans-serif`;
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    yazi.forEach((s, i) => x.fillText(s, en / 2, ust + ((boy - ust) * (i + 0.5)) / yazi.length, en - 8));
    return c.toDataURL('image/png').split(',')[1];
  }, ORNEK_LOGOLAR[ad]);
  return Buffer.from(b64, 'base64');
}

const okuyucular = new WeakMap();
/** Tuşun Chrome'a gönderilen hâli: rakam, harf ve Enter kendi tuş koduyla, öteki im yalnız adıyla */
const okuyucuTusu = (c) =>
  c === 'Enter'
    ? { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' }
    : /^\d$/.test(c)
      ? { key: c, code: `Digit${c}`, windowsVirtualKeyCode: 48 + Number(c), text: c }
      : /^[a-z]$/i.test(c)
        ? { key: c, code: `Key${c.toUpperCase()}`, windowsVirtualKeyCode: c.toUpperCase().charCodeAt(0), text: c }
        : { key: c, text: c };

/**
 * Okuyucu benzetimi (klavye gibi çalışan okuyucu): kod ve ardından Enter, `aralik` ms aralıkla. Okuyucu ekranın çizilmesini
 * beklemez: tuşlar art arda gönderilir ve aralığı tuşun kendi damgası söyler. `keyboard.type` her tuşta sayfanın yanıtını
 * bekler; satır çizilirken araya 50 ms girince kasa haklı olarak "insan yazıyor" der ve deneme yanlış yere düşerdi
 */
export async function okut(page, kod, { aralik = 5, enter = true } = {}) {
  if (!okuyucular.has(page)) okuyucular.set(page, await page.context().newCDPSession(page));
  const cdp = okuyucular.get(page);
  const bas = Date.now();
  const tuslar = [...kod, ...(enter ? ['Enter'] : [])];
  const isler = tuslar.flatMap((c, i) => {
    const { text, ...tus } = okuyucuTusu(c);
    const timestamp = (bas + i * aralik) / 1000;
    return [cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', ...tus, text, timestamp }), cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', ...tus, timestamp })];
  });
  await Promise.all(isler);
  // Damgalar ileriye yazıldı: sonraki tıklama ve tuş okutmadan önce olmuş görünmesin
  const kalan = bas + tuslar.length * aralik - Date.now();
  if (kalan > 0) await new Promise((r) => setTimeout(r, kalan));
}

/**
 * Yükleme göstergeleri kaybolana dek bekler (SSE bağlantısı açık kaldığı için ağ sessizliği beklenmez): açılış ekranı
 * (index.html `#acilis`, uygulama hazır olunca kalkar; React'teki eşinin durum satırı ekranın dilinde) ve kabuktaki çark
 */
export async function settle(page) {
  await page.waitForLoadState('load');
  await page
    .waitForFunction(() => {
      if (document.getElementById('acilis')) return false;
      const main = document.querySelector('main') ?? document.querySelector('#root > *');
      if (!main) return false;
      const text = document.body.innerText;
      return !/AsilPOS (açılıyor|hazırlanıyor|is starting)/.test(text) && !document.querySelector('main .animate-spin');
    }, null, { timeout: 8000 })
    .catch(() => null);
  await page.waitForTimeout(250);
}

/**
 * Yatay taşma: ekran dışına uzanan ve yatay kaydırılabilir bir kabın içinde olmayan görünür öğeler, ayrıca yana da
 * kayan sayfa kabı (dikey kaydırma kabı). Tablo ve şerit gibi bilerek kayan kaplar sayılmaz; kırpılan içerik sayılır.
 */
export async function overflowReport(page) {
  // Süren renk geçişi varsa ve `yineDe` değilse null
  const olc = (yineDe) => page.evaluate((yineDe) => {
    if (!yineDe && document.getAnimations().some((a) => a instanceof CSSTransition && a.playState === 'running')) return null;
    const vw = document.documentElement.clientWidth;
    const inScroller = (el) => {
      for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
        const s = getComputedStyle(p);
        if (/(auto|scroll)/.test(s.overflowX) && p.scrollWidth > p.clientWidth + 1) return true;
      }
      return false;
    };
    const describe = (el) => {
      const id = el.id ? `#${el.id}` : '';
      const cls = typeof el.className === 'string' ? `.${el.className.split(/\s+/).filter(Boolean).slice(0, 3).join('.')}` : '';
      return `${el.tagName.toLowerCase()}${id}${cls} "${(el.textContent ?? '').trim().slice(0, 30)}"`;
    };
    const bad = [];
    // Sol menü (ray): içindeki hiçbir öğe rayın kutusundan taşmaz (sahibin bildirdiği üst üste binme, 22 Kas 2026)
    const rail = document.querySelector('nav.lp-rail');
    if (rail && rail.offsetParent) {
      const rr = rail.getBoundingClientRect();
      for (const el of rail.querySelectorAll('a, button, [role="status"]')) {
        const r = el.getBoundingClientRect();
        if (r.width < 1 || r.height < 1) continue;
        // Kayan ekran listesinin içindekiler dikeyde listeyle kırpılır; yatayda ve dipte (foot) taşma hata
        const inList = !!el.closest('.lp-rail-list');
        if (r.right > rr.right + 1 || r.left < rr.left - 1 || (!inList && (r.bottom > rr.bottom + 1 || r.top < rr.top - 1))) bad.push({ el, text: `rayda taşan ${describe(el)}`, right: Math.round(r.right), left: Math.round(r.left) });
      }
    }
    for (const el of document.querySelectorAll('body *')) {
      const r = el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) continue;
      if (r.right <= vw + 1 && r.left >= -1) continue;
      const st = getComputedStyle(el);
      if (st.visibility === 'hidden' || st.display === 'none') continue;
      if (el.closest('[aria-hidden="true"], .sr-only, [data-overflow-ok]')) continue;
      if (inScroller(el)) continue;
      // Taşan öğenin içindekileri ayrıca sayma: en dıştaki yeter
      if (bad.some((b) => b.el.contains(el))) continue;
      bad.push({ el, text: describe(el), right: Math.round(r.right), left: Math.round(r.left) });
    }
    // Sayfanın kaydırma kabı yana kaymamalı. overflow-y: auto, overflow-x'i de auto yapar: telefondan geniş sayfa yana
    // kayan bir sayfa olur, içindekileri de yukarıdaki inScroller muaf tuttuğu için taşma görünmezdi (Patron 390 px
    // telefonda 462 px genişti). Bilerek yana kayan kap (overflow-x-auto: ray, tablo) sayılmaz; kaydırma sınıfı
    // varyantlı da olabilir (max-md:overflow-y-auto). Sahnenin yaprağı (section.lp-leaf) kaydırmasını CSS'ten alır,
    // sınıfında overflow-y-auto yok: o da sayfanın kaydırma kabıdır (Uzaktan › Menü telefonda yana kayıyordu)
    for (const el of document.querySelectorAll('main [class*="overflow-y-auto"]:not([class*="overflow-x-auto"]), section.lp-leaf')) {
      if (el.closest('[aria-hidden="true"], [data-overflow-ok]')) continue;
      if (!/(auto|scroll)/.test(getComputedStyle(el).overflowX)) continue;
      if (el.scrollWidth <= el.clientWidth + 1) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) continue;
      if (bad.some((b) => b.el.contains(el))) continue;
      bad.push({ el, text: `${describe(el)} yatay kayıyor (${el.scrollWidth - el.clientWidth} px)`, right: Math.round(r.right), left: Math.round(r.left) });
    }
    /*
     * Okunmayan yazı (22 Kas 2026: ray beyaz olunca Araçlar çekmecesi, giriş kartı ve sepet çubuğunda beyaz zeminde
     * beyaz yazı kaldı; hiçbir denetim görmedi). Ekranda görünen her yazının rengi, altındaki gerçek zeminle
     * karşılaştırılır (yarı saydam katmanlar üst üste bindirilir); 3:1'in altı hata. Kapalı (disabled) denetimler,
     * fotoğraf üstü yazılar ve başka bir katmanın (pencere perdesi) altında kalanlar sayılmaz.
     */
    const cv = document.createElement('canvas');
    cv.width = cv.height = 1;
    const cx = cv.getContext('2d', { willReadFrequently: true });
    const memo = new Map();
    const rgba = (css) => {
      if (memo.has(css)) return memo.get(css);
      cx.clearRect(0, 0, 1, 1);
      cx.fillStyle = '#000';
      cx.fillStyle = css;
      cx.fillRect(0, 0, 1, 1);
      const d = cx.getImageData(0, 0, 1, 1).data;
      const a = d[3] / 255;
      // Tuval renkleri alfa ile çarpılmış saklar: geri böl
      const out = a ? [d[0], d[1], d[2], a] : [0, 0, 0, 0];
      memo.set(css, out);
      return out;
    };
    const over = (top, under) => {
      const a = top[3] + under[3] * (1 - top[3]);
      if (!a) return [0, 0, 0, 0];
      return [0, 1, 2].map((i) => (top[i] * top[3] + under[i] * under[3] * (1 - top[3])) / a).concat(a);
    };
    const lum = (c) => {
      const f = (v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
      return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
    };
    const STOP = /rgba?\([^)]*\)|color\([^)]*\)|oklab\([^)]*\)|oklch\([^)]*\)|#[0-9a-f]{3,8}\b/gi;
    /** Öğenin kendi zemin katmanı: düz renk, degradenin ortalama rengi; fotoğraf varsa null (bilinmez) */
    const layer = (st) => {
      let c = rgba(st.backgroundColor);
      const img = st.backgroundImage;
      if (img && img !== 'none') {
        if (img.includes('url(')) return null;
        const stops = (img.match(STOP) ?? []).map(rgba).filter((x) => x[3] > 0.5);
        if (stops.length) c = over([0, 1, 2].map((i) => stops.reduce((n, x) => n + x[i], 0) / stops.length).concat(1), c);
      }
      return c;
    };
    const faint = [];
    const seen = new Set();
    const vh = window.innerHeight;
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const el = node.parentElement;
      if (!el || seen.has(el) || !node.nodeValue.trim()) continue;
      if (el.closest('svg, .sr-only, [data-contrast-ok], :disabled, [aria-disabled="true"], option, script, style, noscript')) continue;
      range.selectNodeContents(node);
      const r = range.getBoundingClientRect();
      if (r.width < 2 || r.height < 2 || r.bottom < 0 || r.top > vh || r.right < 0 || r.left > vw) continue;
      const st = getComputedStyle(el);
      if (st.visibility === 'hidden' || st.display === 'none') continue;
      // Üstünde başka katman varsa (pencere perdesi, açık çekmece) bu yazı zaten görünmüyor
      const hit = document.elementFromPoint(Math.min(vw - 1, Math.max(0, r.left + r.width / 2)), Math.min(vh - 1, Math.max(0, r.top + r.height / 2)));
      if (!hit || !(hit === el || el.contains(hit) || hit.contains(el))) continue;
      seen.add(el);
      const fill = st.webkitTextFillColor && st.webkitTextFillColor !== 'currentcolor' ? st.webkitTextFillColor : st.color;
      let fg = rgba(fill);
      let bg = [0, 0, 0, 0];
      let unknown = false;
      const stack = [];
      for (let p = el; p; p = p.parentElement) {
        const ps = p === el ? st : getComputedStyle(p);
        const l = layer(ps);
        if (!l) {
          unknown = true;
          break;
        }
        stack.push({ l, o: Number(ps.opacity) });
        if (l[3] >= 0.999 && Number(ps.opacity) >= 0.999) break;
      }
      if (unknown) continue;
      // Katmanları alttan üste bindir; saydamlık (opacity) hem zemini hem yazıyı soldurur
      let alpha = 1;
      for (let i = stack.length - 1; i >= 0; i--) {
        const { l, o } = stack[i];
        alpha *= o;
        bg = over([l[0], l[1], l[2], l[3] * alpha], bg);
      }
      if (bg[3] < 0.999) bg = over(bg, [255, 255, 255, 1]);
      fg = over([fg[0], fg[1], fg[2], fg[3] * alpha], bg);
      const [hi, lo] = [lum(fg), lum(bg)].sort((a, b) => b - a);
      const ratio = (hi + 0.05) / (lo + 0.05);
      if (ratio >= 3) continue;
      const hex = (c) => `#${[0, 1, 2].map((i) => Math.round(c[i]).toString(16).padStart(2, '0')).join('')}`;
      faint.push({ kind: 'okunmayan yazı', text: `${describe(el)} ${ratio.toFixed(1)}:1 (yazı ${hex(fg)}, zemin ${hex(bg)})`, right: Math.round(r.right), left: Math.round(r.left) });
    }
    /*
     * Kırpılan düğme (22 Kas 2026, sahip: "birkaç buton bozuk, tam gözükmüyor"): düğmenin içeriği kutusuna sığmıyor
     * (yazı ya da ikon kenardan taşıyor/kesiliyor) ya da etiketi üç noktayla kısalmış ama tam adı title'da yok
     */
    const clipped = [];
    for (const el of document.querySelectorAll('button, [role="button"], [role="tab"], a[class*="--r-btn"]')) {
      const r = el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) continue;
      if (el.closest('[aria-hidden="true"], .sr-only, [data-overflow-ok], [inert]')) continue;
      const st = getComputedStyle(el);
      if (st.visibility === 'hidden' || st.display === 'none' || Number(st.opacity) === 0) continue;
      let why = null;
      // Yazı ya da ikon düğmenin kutusunun dışına uzanıyor (kırpılıyor ya da taşıyor); iç boşluğa girmesi sayılmaz
      const leaves = [...el.querySelectorAll('svg, *:not(:has(*))')];
      // Düğmenin doğrudan yazısı (öğesiz metin): aralıkla ölçülür
      for (const n of el.childNodes) {
        if (n.nodeType !== 3 || !n.textContent.trim()) continue;
        const range = document.createRange();
        range.selectNodeContents(n);
        leaves.push({ text: n.textContent, rect: range.getBoundingClientRect() });
      }
      for (const leaf of leaves) {
        if (!(leaf instanceof Element)) {
          const lr = leaf.rect;
          const dx = Math.max(r.left - lr.left, lr.right - r.right);
          const dy = Math.max(r.top - lr.top, lr.bottom - r.bottom);
          if (dx > 1 || dy > 1) {
            why = `"${leaf.text.trim().slice(0, 24)}" kutudan ${Math.round(Math.max(dx, dy))} px taşıyor`;
            break;
          }
          continue;
        }
        if (leaf.closest('svg') && leaf.closest('svg') !== leaf) continue;
        const lr = leaf.getBoundingClientRect();
        if (lr.width < 1 || lr.height < 1) continue;
        const ls = getComputedStyle(leaf);
        if (ls.visibility === 'hidden' || ls.position === 'absolute' || ls.position === 'fixed') continue;
        const dx = Math.max(r.left - lr.left, lr.right - r.right);
        const dy = Math.max(r.top - lr.top, lr.bottom - r.bottom);
        if (dx > 1 || dy > 1) {
          why = `${leaf.tagName.toLowerCase() === 'svg' ? 'ikon' : `"${(leaf.textContent ?? '').trim().slice(0, 24)}"`} kutudan ${Math.round(Math.max(dx, dy))} px taşıyor`;
          break;
        }
      }
      if (!why) {
        for (const t of [el, ...el.querySelectorAll('*')]) {
          if (t.scrollWidth <= t.clientWidth + 1) continue;
          if (getComputedStyle(t).textOverflow !== 'ellipsis') continue;
          if (t.closest('[title]') || el.getAttribute('title')) continue;
          why = `etiket kısaltılmış, title yok ("${(t.textContent ?? '').trim().slice(0, 30)}")`;
          break;
        }
      }
      if (why) clipped.push({ kind: 'kırpılan düğme', text: `${describe(el)}: ${why}`, right: Math.round(r.right), left: Math.round(r.left) });
    }
    /*
     * Ulaşılamayan düğme (22 Kas 2026, sahip: "butonlar her ekrana tam uyumlu değil"): düğmenin bir kısmı ya da tamamı
     * kaydırılamayan bir kabın (overflow hidden/clip) ya da ekranın dışında kalıyor, oraya kaydırmak da mümkün değil
     * (alçak ekranda pencerenin dibindeki eylem, dar sütunda satırın sonundaki düğme). Kayan kabın içindeki öğe o eksende
     * sayılmaz: kaydırınca görünür
     */
    const cut = [];
    const scrolls = (v) => /(auto|scroll)/.test(v);
    const clips = (v) => /(hidden|clip)/.test(v);
    for (const el of document.querySelectorAll('button, a[href], [role="button"], [role="tab"], [role="switch"], input:not([type="hidden"]), select, textarea')) {
      const r = el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) continue;
      if (el.closest('[aria-hidden="true"], .sr-only, [data-overflow-ok], [inert]')) continue;
      /*
       * Kapalı açılır bölümün (details) içi, başlığı (summary) hariç: tarayıcı düğmenin ölçüsünü bölüm açıkmış gibi verir,
       * kayan kabın scrollHeight'i ise gizli içeriği saymaz; bu yüzden dikey gerekçe ("altta/üstte kesiliyor", ekranın
       * altında ya da üstünde) yanlış alarm olur ve atlanır. Yatay ölçü gerçektir (dar kapta geniş düğme açınca da kesilir):
       * yan denetimi aynen kalır
       */
      const kapali = el.closest('details:not([open])');
      const gizliIc = !!kapali && !kapali.querySelector(':scope > summary')?.contains(el);
      const st = getComputedStyle(el);
      if (st.visibility === 'hidden' || st.display === 'none' || Number(st.opacity) === 0) continue;
      // Görünmez yerleşik denetim (onay kutusunun, dosya seçicinin gizli input'u): görünen etiketi ayrıca denetlenir
      if (st.position === 'absolute' && (st.clip !== 'auto' || st.clipPath !== 'none')) continue;
      let freeX = false;
      let freeY = false;
      let why = null;
      let fixed = st.position === 'fixed';
      for (let p = el.parentElement; p && p !== document.documentElement && !why; p = p.parentElement) {
        const ps = getComputedStyle(p);
        if (fixed) {
          // Sabit öğeyi yalnız kendi kapsayıcı bloğu kırpar (transform, filter, contain); ötekiler etkilemez
          if (ps.transform === 'none' && ps.filter === 'none' && ps.contain === 'none' && ps.perspective === 'none') continue;
          fixed = false;
        }
        const pr = p.getBoundingClientRect();
        if (scrolls(ps.overflowX) && p.scrollWidth > p.clientWidth + 1) freeX = true;
        else if (!freeX && (clips(ps.overflowX) || scrolls(ps.overflowX)) && (r.left < pr.left - 1.5 || r.right > pr.right + 1.5)) why = `yanda ${Math.round(Math.max(pr.left - r.left, r.right - pr.right))} px kesiliyor`;
        if (scrolls(ps.overflowY) && p.scrollHeight > p.clientHeight + 1) freeY = true;
        else if (!why && !freeY && !gizliIc && (clips(ps.overflowY) || scrolls(ps.overflowY)) && (r.top < pr.top - 1.5 || r.bottom > pr.bottom + 1.5)) why = `${r.top < pr.top - 1.5 ? 'üstte' : 'altta'} ${Math.round(Math.max(pr.top - r.top, r.bottom - pr.bottom))} px kesiliyor`;
        if (ps.position === 'fixed') fixed = true;
      }
      // Ekranın dışı: belge kaymıyorsa (kabuk ekrana oturur) oraya ulaşılamaz
      if (!why && !freeY && !gizliIc && (r.bottom > vh + 1.5 || r.top < -1.5) && (fixed || st.position === 'fixed' || document.documentElement.scrollHeight <= vh + 1)) why = `ekranın ${r.top < -1.5 ? 'üstünde' : 'altında'} ${Math.round(Math.max(-r.top, r.bottom - vh))} px dışarıda`;
      if (why) cut.push({ kind: 'ulaşılamayan düğme', text: `${describe(el)}: ${why}`, right: Math.round(r.right), left: Math.round(r.left) });
    }
    return {
      page: document.documentElement.scrollWidth - vw,
      items: [...bad.slice(0, 8).map(({ text, right, left }) => ({ text, right, left })), ...faint.slice(0, 8), ...clipped.slice(0, 8), ...cut.slice(0, 8)],
    };
  }, yineDe);
  /*
   * Renk geçişi sürerken ölçülen ton iki halin arasıdır (düğme açılırken 150 ms): geçiş bitince ölçülür. Denetim ve ölçüm
   * tarayıcıda aynı anda; bekleme burada, çünkü sayfanın saati testte durdurulmuş olabilir. Bir saniyede bitmeyen geçişte
   * olduğu gibi ölçülür
   */
  for (let i = 0; ; i++) {
    const rapor = await olc(i >= 20);
    if (rapor) return rapor;
    await page.waitForTimeout(50);
  }
}

/**
 * Görünen metinde panelin eski adları (plan M-A2, 30 Kas 2026): ürünün adı "Asil yönetim paneli", dar yerde "Asil
 * paneli"; program başka işletmelere de satılır. Yazılar, aria-label ve title taranır; `code` öğeleri (ortam
 * değişkeni adları), adres (https://ladmin…) ve LAFMALIYET_URL gibi kimlikler sayılmaz
 */
export async function oldNameTexts(page) {
  return page.evaluate(() => {
    const rx = /(?<![\w./@-])(lafmaliyet|ladmin)(?![\w-]|\.\w)/i;
    const skip = (el) => !el || !!el.closest('code, script, style, noscript, [hidden]');
    const out = new Set();
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.nodeValue ?? '';
      if (!rx.test(text) || skip(node.parentElement)) continue;
      out.add(text.trim().replace(/\s+/g, ' ').slice(0, 80));
    }
    for (const el of document.querySelectorAll('[aria-label], [title]')) {
      if (skip(el)) continue;
      for (const v of [el.getAttribute('aria-label'), el.getAttribute('title')]) if (v && rx.test(v)) out.add(v.slice(0, 80));
    }
    return [...out].slice(0, 6);
  });
}

/** Ekrandaki etkileşimli öğelerden 44 px'ten küçük olanlar (AGENTS.md kural 8) */
export async function smallTargets(page, min = 44) {
  return page.evaluate((min) => {
    const sel = 'button, a[href], input:not([type="hidden"]), select, textarea, [role="button"], [role="switch"], [role="tab"], summary';
    const out = [];
    const seen = new Set();
    for (const el of document.querySelectorAll(sel)) {
      if (el.closest('[aria-hidden="true"], [inert], [data-tap-ok]')) continue;
      let target = el;
      if (el.matches('input[type="checkbox"], input[type="radio"], input[type="color"]')) target = el.closest('label') ?? el;
      if (seen.has(target)) continue;
      seen.add(target);
      const r = target.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) continue;
      const st = getComputedStyle(target);
      if (st.visibility === 'hidden' || Number(st.opacity) === 0) continue;
      // Cümlenin içindeki bağlantı WCAG 2.5.8'in "satır içi" istisnası: metinle birlikte akar
      if (target.tagName === 'A' && st.display === 'inline') continue;
      if (r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth) continue;
      if (Math.min(r.width, r.height) + 0.5 < min) {
        const label = (target.getAttribute('aria-label') || target.textContent || target.getAttribute('placeholder') || target.tagName).trim().replace(/\s+/g, ' ');
        out.push(`${label.slice(0, 32)} (${Math.round(r.width)}×${Math.round(r.height)})`);
      }
    }
    return out;
  }, min);
}

/**
 * Erişilebilirlik denetimi (E1; WCAG 2.2 AA'nın sayfada ölçülebilen kısmı, okunmayan yazı `overflowReport`'ta): görünen
 * etkileşimli öğenin erişilebilir adı (4.1.2), etiketsiz form alanı (1.3.1, 3.3.2), alt metni olmayan görsel (1.1.1),
 * klavyeyle ulaşılamayan rol (`role="button"` gibi, tabindex'siz; 2.1.1), sıfırdan büyük tabindex (2.4.3), adsız
 * pencere (`role="dialog"`), ekran okuyucudan gizli ama odaklanabilen öğe (4.1.2). `[data-a11y-ok]` bilerek istisna
 */
export async function a11yIssues(page) {
  return page.evaluate(() => {
    const out = [];
    const visible = (el) => {
      if (el.closest('[inert], [data-a11y-ok]')) return false;
      const r = el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) return false;
      const st = getComputedStyle(el);
      return st.visibility !== 'hidden' && st.display !== 'none';
    };
    const text = (el) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim();
    const byIds = (ids) =>
      ids
        .split(/\s+/)
        .map((id) => text(document.getElementById(id)) || document.getElementById(id)?.getAttribute('aria-label') || '')
        .join(' ')
        .trim();
    const imgAlts = (el) => [...el.querySelectorAll('img[alt], svg[aria-label], [role="img"][aria-label]')].map((i) => i.getAttribute('alt') || i.getAttribute('aria-label') || '').join(' ').trim();
    const name = (el) => {
      const lb = el.getAttribute('aria-labelledby');
      if (lb && byIds(lb)) return byIds(lb);
      const al = el.getAttribute('aria-label');
      if (al && al.trim()) return al.trim();
      if (el.labels?.length) {
        const l = [...el.labels].map(text).join(' ').trim();
        if (l) return l;
      }
      if (el.matches('input[type="button"], input[type="submit"], input[type="reset"]')) return el.value;
      if (el.matches('input[type="image"]')) return el.getAttribute('alt') ?? '';
      if (!el.matches('input, select, textarea')) {
        const t = text(el) || imgAlts(el);
        if (t) return t;
      }
      return (el.getAttribute('title') || el.getAttribute('placeholder') || '').trim();
    };
    const describe = (el) => {
      const t = (el.getAttribute('aria-label') || text(el) || el.getAttribute('placeholder') || el.getAttribute('name') || el.className?.toString?.() || '').replace(/\s+/g, ' ').trim();
      return `<${el.tagName.toLowerCase()}${el.getAttribute('role') ? ` role=${el.getAttribute('role')}` : ''}${el.getAttribute('type') ? ` type=${el.getAttribute('type')}` : ''}> ${t.slice(0, 40)}`;
    };
    const add = (kind, el) => out.length < 12 && out.push(`${kind}: ${describe(el)}`);

    const controls = 'button, a[href], input:not([type="hidden"]), select, textarea, summary, [role="button"], [role="link"], [role="tab"], [role="switch"], [role="checkbox"], [role="radio"], [role="menuitem"], [role="option"], [role="combobox"], [role="slider"]';
    for (const el of document.querySelectorAll(controls)) {
      if (!visible(el) || el.closest('[aria-hidden="true"]')) continue;
      if (!name(el)) add(el.matches('input, select, textarea') ? 'etiketsiz alan' : 'adsız denetim', el);
      // Klavye: yerel olarak odaklanamayan rol tabindex ister (fareyle tıklanıp Tab'la ulaşılamayan "düğme")
      if (el.matches('[role]:not(button, a[href], input, select, textarea, summary)') && !el.hasAttribute('tabindex') && !el.closest('[role="listbox"], [role="menu"], [role="tablist"], [role="radiogroup"]')) add('klavyeyle ulaşılamaz', el);
    }
    for (const el of document.querySelectorAll('[tabindex]')) if (Number(el.getAttribute('tabindex')) > 0 && visible(el)) add('sıra bozan tabindex', el);
    for (const el of document.querySelectorAll('img')) if (visible(el) && !el.hasAttribute('alt') && !el.closest('[aria-hidden="true"]')) add('alt metni yok', el);
    for (const el of document.querySelectorAll('[role="dialog"], [role="alertdialog"], dialog[open]')) if (visible(el) && !name(el) && !el.getAttribute('aria-labelledby')) add('adsız pencere', el);
    for (const el of document.querySelectorAll('[aria-hidden="true"] :is(button, a[href], input, select, textarea, [tabindex]:not([tabindex="-1"]))')) {
      if (visible(el) && !el.disabled && !el.closest('[inert]')) add('gizli ama odaklanır', el);
    }
    return out;
  });
}

/**
 * Klavye odağı görünür mü (WCAG 2.4.7): ilk `n` Tab durağında odaklanan öğenin (ya da kapsayıcısının) çerçevesi, gölgesi ya
 * da zemini odaktan önceki hâlinden farklı olmalı. Yalnız klavyeli (dokunmatik olmayan) ekranda anlamlı
 */
export async function focusIssues(page, n = 12) {
  const out = [];
  // Geçişler kapalı: halka (gölge, çerçeve rengi) animasyonla gelirse ölçüm anında henüz çizilmemiş olurdu
  await page.evaluate(() => {
    const st = document.createElement('style');
    st.id = 'e2e-odak-olcumu';
    st.textContent = '*, *::before, *::after { transition: none !important; animation: none !important; }';
    document.head.append(st);
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  });
  for (let i = 0; i < n; i++) {
    await page.keyboard.press('Tab');
    const r = await page.evaluate(() => {
      const el = document.activeElement;
      // Pencerenin kabı (tabindex -1) açılışta ve Tab dışarı kaçınca odağı tutar; kendisi bir denetim değil (Modal.tsx)
      if (!el || el === document.body || el.closest('[data-a11y-ok]') || el.matches('[role="dialog"], [role="alertdialog"], [tabindex="-1"]')) return null;
      const box = el.getBoundingClientRect();
      if (box.width < 1 || box.height < 1) return { gizli: true, ad: el.tagName };
      const iz = (x) => {
        const s = getComputedStyle(x);
        return [s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0 ? `${s.outlineStyle}${s.outlineWidth}${s.outlineColor}` : '', s.boxShadow, s.backgroundColor, s.borderColor, s.color].join('|');
      };
      // Halka öğenin kendisinde, kapsayıcısında ya da kardeş bir katmanda olabilir (parola alanının çerçevesi ayrı katman):
      // iki üst kapsayıcının altındaki en çok 40 öğe karşılaştırılır
      const kok = el.parentElement?.parentElement ?? el.parentElement ?? el;
      const ogeler = [el, ...[kok, ...kok.querySelectorAll('*')].slice(0, 40)];
      const odak = ogeler.map(iz).join('#');
      el.blur();
      const once = ogeler.map(iz).join('#');
      el.focus({ focusVisible: true });
      const etiket = el.labels?.[0]?.textContent || el.getAttribute('aria-label') || el.textContent || el.getAttribute('placeholder') || el.getAttribute('name') || el.getAttribute('type') || el.tagName;
      const ad = `${el.tagName.toLowerCase()} ${etiket}`.replace(/\s+/g, ' ').trim().slice(0, 48);
      return { gorunur: odak !== once, ad };
    });
    if (!r) continue;
    if (r.gizli) out.push(`odak görünmeyen öğede: ${r.ad}`);
    else if (!r.gorunur) out.push(`odak görünmüyor: ${r.ad}`);
    if (out.length >= 6) break;
  }
  // Odak bırakılır: ekranın görüntüsünde (tasarım denetimi) son Tab durağının halkası kalmasın
  await page.evaluate(() => {
    document.getElementById('e2e-odak-olcumu')?.remove();
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  });
  return out;
}
