/**
 * Mağaza (perakende) profilli Kenya kasası (KP-12; docs/09-KENYA-PERAKENDE.md, shared/profil-ekranlari.ts). Sahte Asil
 * yönetim paneli kurulum kodunun yanıtında Kenya mağazasının profilini verir (perakende, KE, KES, en): kurulum temizliği
 * masa yazmaz, menüyü boşaltır, ödeme türlerini Cash, Card, M-Pesa yapar, garson ve bar ekranı örnek hesaplarını kapatır.
 * Ekranlar telefon ve bilgisayarda, açık ve koyu temada gezilir. Kurallar:
 *
 * - Kapalı ekranlar (masalar, bar ekranı, rezervasyon, eğitim cihazı, masa planı, seçenekler, Mal girişi, yazarkasa,
 *   paket platformları) menüde yok ve adresle açılmaz (kişi ana ekranına döner); çağrı ekranı nedenini söyler.
 * - Ekran kapalı bir ucu hiç çağırmaz: her 4xx/5xx istek sorun sayılır (çağrı ekranının bilerek aldığı 403 dışında).
 * - Açık ekranlarda "masa", "garson", "mutfak", "bar", "kafe", "karaoke", "süt", "şeker" sözcükleri ve kafe öğeleri
 *   görünmez (`temiz`); seçim kutularının seçenekleri ve kapalı açılır bölümler ("Menü nasıl çalışır") de okunur. Yalnız ilk
 *   görünüm değil: Raporlar'ın sekmeleri, Ürünler'in kategori çubuğu ve ürün çekmecesi, müşteri ekranının sipariş önizlemesi
 *   ve gün sonunun üç adımı (sayım, devir, özet; gün kapanmaz) da gezilir. Satış ekranları
 *   (tezgâh satışı, adisyon, ödeme, siparişler) mağazanın satış ekranı gelene dek (KP-15) kafe sözlüğüyle kalır: gezilir,
 *   bulunan sözcükler adıyla raporlanır, sorun sayılmaz (`kp15`). "Adisyon" satış belgesinin adıdır (kasa, raporlar ve
 *   patron panelinde de geçer): satış sözlüğüyle birlikte KP-15'te değişir, bulunduğu her ekran adıyla raporlanır. Denetim
 *   kaydı iletileri veridir (`veri`).
 * - Var olan kurallar: yatay taşma ve kırpılan öğe yok, dokunmatik ekranda 44 px altı hedef yok, sayfa hatası yok.
 * - İngilizce seçili kasada (cihazın dil tercihi) Ürünler listesinin ikincil satırı ve ürün çekmecesinin Mağaza bilgileri
 *   bölümü İngilizce: Türkçe harf ve sözcük yok (KP-13'ün çevirisi), yer tutucular kutusuna sığar; telefon, en dar
 *   telefon, küçük kasa bilgisayarı ve bilgisayarda.
 *
 * Türkiye taraması (e2e/run.mjs 1) bundan etkilenmez. Görüntüler e2e/out/perakende-*.png.
 */
import { createServer } from 'node:http';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { freePort, openContext, overflowReport, PINS, ROOT, settle, smallTargets, startServer, SWEEP_VIEWPORTS } from './lib.mjs';

const PROFIL = { v: 1, ulke: 'KE', isTuru: 'perakende', sektor: 'ev_yasam', paraBirimi: 'KES', yerel: 'en-KE', kesir: 0, dil: 'en', vergi: { varsayilan: 'B', kodlar: [{ kod: 'B', oran: 16 }, { kod: 'C', oran: 0 }, { kod: 'A', oran: 0, muaf: true }] }, ozellikler: ['barkod', 'mobilpara'] };

/** Telefon ve bilgisayar, açık ve koyu tema */
const GORUNUMLER = ['telefon', 'bilgisayar', 'koyu-telefon', 'koyu'];

/** Mağazada kapalı ekranlar (shared/profil-ekranlari.ts PROFIL_EKRANLARI; perakende + KE) */
const KAPALI = ['/masalar', '/mutfak', '/rezervasyon', '/cihaz', '/yonetim/masa-plani', '/yonetim/secenekler', '/yonetim/mal-girisi', '/yonetim/yazarkasa', '/yonetim/platformlar'];

/**
 * Kafe sözlüğü: sözcük başında; "bar" yalnız tek başına ya da ekiyle ("Barkod", "Barista" değil), "masa" masaüstü değil,
 * "süt" sütun değil; kafe, karaoke ve şeker (seçenek örnekleri) de.
 * "adisyon" satış belgesinin adıdır: satış sözlüğü KP-15'in çeviri sözlüğüyle değişir, her yerde raporlanır
 */
const KAFE_SOZU = /(?<![\p{L}\d])(?:masa(?!üst)|adisyon|garson|mutfak|kafe|karaoke|şeker|süt(?!un))\p{L}*|(?<![\p{L}\d])bar(?:a|da|dan|ın|ı|lar)?(?![\p{L}\d])/giu;
const SATIS_SOZU = /^adisyon/u;
/**
 * İngilizce seçiliyken Mağaza bilgileri bölümünde ve liste satırında kalmaması gereken Türkçe: Türkçe harf ya da bölümün
 * Türkçe sözcükleri (shared/dil/tr.ts `magazaUrun.*`, `satisBirimi.*`)
 */
const TURKCE = /[çğıöşüÇĞİÖŞÜ]|(?<![\p{L}\d])(?:mağaza|barkod|stok|grup|kodu|satış|birimi|seçilmedi|liste|fiyatı|nitelik\p{L}*|ekle|sil|değer|ad|ör|adet|çift|takım|paket|kısa|yerel|siteden|panelden|paneli|üstü|indirim|yok|renk|bej)(?![\p{L}\d])/iu;

const state = (path, name, act) => ({ path, name, act });
const sinif = (entry, s) => (typeof entry === 'string' ? { path: entry, sinif: s } : { ...entry, sinif: s });

/** Ödeme penceresi (satış ekranının parçası, KP-15) */
const odeme = state('@satis', 'odeme', async (page) => {
  const bar = page.getByRole('button', { name: /^Sepet: / });
  if (await bar.isVisible()) await bar.click({ timeout: 5000 });
  await page.getByRole('button', { name: /^Öde · / }).first().click({ timeout: 5000 });
  await page.getByRole('dialog', { name: /^Ödeme · / }).waitFor({ timeout: 5000 });
});

/** Satışın İşlemler menüsü (masa taşıma, hesap bölme ve kişi sayısı yok) */
const islemler = state('@satis', 'islemler', async (page) => {
  await page.getByRole('button', { name: 'İşlemler', exact: true }).first().click({ timeout: 5000 });
  await page.getByRole('dialog', { name: 'İşlemler' }).waitFor({ timeout: 5000 });
});

/** Ürünler'de kategori seçimi: kategori çubuğu (renk, istasyon, görünürlük) */
const kategori = state('/yonetim/menu', 'kategori', async (page) => {
  await page.getByRole('combobox', { name: 'Kategori' }).selectOption({ label: 'Bedding' }, { timeout: 5000 });
  await page.getByText('POS’ta göster').first().waitFor({ timeout: 5000 });
});

/**
 * Ürün çekmecesi (var olan ürün ve yeni yerel ürün). Mağaza bilgileri bölümü (KP-13): var olan üründe dolu (barkod, stok
 * kodu, grup kodu, iki nitelik, satış birimi, liste fiyatı); yeni üründe bir nitelik satırı eklenir. Bölüm görünür olana
 * dek kaydırılır: taşma ve 44 px denetimi nitelik satırlarını da görür
 */
const urun = state('@urun', 'urun', async (page) => {
  const d = page.getByRole('dialog', { name: 'Cotton Pillow ayrıntısı' });
  await d.waitFor({ timeout: 5000 });
  await d.getByRole('heading', { name: 'Mağaza bilgileri' }).waitFor({ timeout: 5000 });
  const deger = d.getByRole('textbox', { name: '2. nitelik değeri' });
  if ((await deger.inputValue({ timeout: 5000 })) !== '50x70') throw new Error('nitelik satırı dolu gelmedi');
  if ((await d.getByRole('textbox', { name: 'Stok kodu' }).inputValue()) !== 'PIL-WHT-5070') throw new Error('stok kodu dolu gelmedi');
  await d.getByRole('button', { name: '2. niteliği sil' }).scrollIntoViewIfNeeded({ timeout: 5000 });
});
const yeniUrun = state('/yonetim/menu?urun=yeni', 'yeni-urun', async (page) => {
  const d = page.getByRole('dialog', { name: 'Yeni yerel ürün' });
  await d.waitFor({ timeout: 5000 });
  await d.getByRole('button', { name: 'Nitelik ekle' }).click({ timeout: 5000 });
  await d.getByRole('textbox', { name: '1. nitelik adı' }).fill('Colour', { timeout: 5000 });
  await d.getByRole('button', { name: '1. niteliği sil' }).scrollIntoViewIfNeeded({ timeout: 5000 });
});
/** Ürün listesinde barkodla arama: satırın ikincil satırında stok kodu ve nitelik özeti (KP-13) */
const urunArama = state('/yonetim/menu', 'urun-arama', async (page) => {
  await page.getByRole('searchbox', { name: 'Ürün ara' }).fill('6001234500012', { timeout: 5000 });
  // Telefonda tablo gizli, kart görünür: görünen kopya beklenir
  await page.getByText('PIL-WHT-5070 · White · 50x70', { exact: false }).filter({ visible: true }).first().waitFor({ timeout: 5000 });
  if (await page.getByText('Duvet Cover Set King').filter({ visible: true }).count()) throw new Error('barkod araması öbür ürünleri süzmedi');
});

/** Raporlar'ın sekmeleri (ilk görünüm Ciro; sekmeye dokunulur) */
const RAPOR_SEKMELERI = { urunler: 'Ürünler', saatlik: 'Saatlik', adisyon: 'Adisyonlar', kayip: 'İptal ve indirim', personel: 'Personel', aktarim: 'Asil paneline aktarım' };
const raporSekmesi = (k, ad) =>
  state('/raporlar', `rapor-${k}`, async (page) => {
    await page.getByRole('tablist', { name: 'Rapor' }).getByRole('tab', { name: ad }).click({ timeout: 5000 });
    await page.getByRole('tab', { name: ad, selected: true }).waitFor({ timeout: 5000 });
  });

/** Müşteri ekranının sipariş önizlemesi (mağazada tezgâh satışı) */
const musteriSiparisi = state('/yonetim/musteri-ekrani', 'siparis-onizleme', async (page) => {
  await page.getByRole('radiogroup', { name: 'Önizlenen durum' }).getByRole('radio', { name: 'Sipariş' }).click({ timeout: 5000 });
});

/**
 * Rol başına taranan ekranlar ve sınıfı: `temiz` (kafe sözü yok), `kp15` (satış ekranı, raporlanır), `veri` (kayıt metni).
 * `@satis`: içinde iki ürün olan açık tezgâh satışı
 */
const ROUTES = {
  giris: [sinif('/giris', 'temiz')],
  kasa: [sinif('/satis', 'kp15'), sinif('@satis', 'kp15'), sinif(islemler, 'kp15'), sinif(odeme, 'kp15'), sinif('/siparisler', 'kp15'), sinif('/kasa', 'temiz'), sinif('/musteriler', 'temiz'), sinif('/yardim', 'temiz')],
  patron: [
    sinif('/patron', 'temiz'),
    sinif('/kasa', 'temiz'),
    sinif('/raporlar', 'temiz'),
    ...Object.entries(RAPOR_SEKMELERI).map(([k, ad]) => sinif(raporSekmesi(k, ad), 'temiz')),
    sinif('/yonetim/genel', 'temiz'),
    sinif('/yonetim/menu', 'temiz'),
    sinif(kategori, 'temiz'),
    sinif(urunArama, 'temiz'),
    sinif(urun, 'temiz'),
    sinif(yeniUrun, 'temiz'),
    sinif('/yonetim/odeme', 'temiz'),
    sinif('/yonetim/personel', 'temiz'),
    sinif('/yonetim/roller', 'temiz'),
    sinif('/yonetim/ayarlar', 'temiz'),
    sinif('/yonetim/musteri-ekrani', 'temiz'),
    sinif(musteriSiparisi, 'temiz'),
    sinif('/yonetim/entegrasyon', 'temiz'),
    sinif('/yonetim/baglanti-bilgileri', 'temiz'),
    sinif('/yonetim/ag', 'temiz'),
    sinif('/yonetim/hata-kaydi', 'temiz'),
    sinif('/yonetim/denetim', 'veri'),
  ],
};

/** Sahte panel: kurulum kodunu ve bağlantı sorusunu Kenya mağazasının profiliyle karşılar; başka her uca 404 */
function fakePanel(port) {
  const seen = [];
  const server = createServer((req, res) => {
    req.resume();
    req.on('end', () => {
      const url = new URL(req.url ?? '/', 'http://x');
      seen.push(`${req.method} ${url.pathname}`);
      const send = (status, body) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
      if (req.method === 'POST' && url.pathname === '/api/asilpos/kurulum') return send(200, { ok: true, sube: { id: 'westlands', ad: 'Westlands' }, baglanti: {}, profil: PROFIL });
      if (req.method === 'GET' && url.pathname === '/api/panel/pos/baglanti') return send(200, { ok: true, profil: PROFIL });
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

function api(base) {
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
  return { tokens, call, login: async (who) => (tokens[who] = (await call('', 'POST', '/auth/login', { pin: PINS[who] })).token) };
}

/** Görünen metinde ve erişilebilir adlarda kafe sözlüğü (bulunan sözcükler, tekil) */
async function kafeSozleri(page) {
  return page.evaluate((kaynak) => {
    const re = new RegExp(kaynak, 'giu');
    const out = new Set();
    // Kapalı açılır bölümler ("Menü nasıl çalışır") de okunur: açılıp taranır, sonra eski hâline döner
    const kapali = [...document.querySelectorAll('details:not([open])')];
    for (const d of kapali) d.open = true;
    const skip = (el) => !el || !!el.closest('script, style, noscript, [hidden], .sr-only') || el.getClientRects().length === 0;
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (skip(node.parentElement)) continue;
      for (const m of (node.nodeValue ?? '').matchAll(re)) out.add(m[0].toLocaleLowerCase('tr-TR'));
    }
    for (const el of document.querySelectorAll('[aria-label], [title], [placeholder]')) {
      if (el.closest('script, style, noscript, [hidden]')) continue;
      for (const v of [el.getAttribute('aria-label'), el.getAttribute('title'), el.getAttribute('placeholder')]) for (const m of (v ?? '').matchAll(re)) out.add(m[0].toLocaleLowerCase('tr-TR'));
    }
    // Seçim kutularının seçenekleri (seçili değer TreeWalker'a girmez; açılınca hepsi görünür)
    for (const sel of document.querySelectorAll('select')) {
      if (skip(sel)) continue;
      for (const o of sel.options) for (const m of (o.textContent ?? '').matchAll(re)) out.add(m[0].toLocaleLowerCase('tr-TR'));
    }
    for (const d of kapali) d.open = false;
    return [...out].sort();
  }, KAFE_SOZU.source);
}

/** Kafe öğeleri: mağazada olmaması gereken düğmeler (hesap bölme, masa taşıma, bara gönderme, bahşiş, kişi sayısı) */
const KAFE_DUGMESI = /^(Böl|Taşı|Masa taşı|Hesabı böl|Bara gönder|Bahşiş|Kişi sayısı|Paylaş)\b/u;

async function kafeDugmeleri(page) {
  return page.evaluate((kaynak) => {
    const re = new RegExp(kaynak, 'u');
    return [...document.querySelectorAll('button, a, [role="button"], [role="tab"], [role="radio"], [role="menuitem"]')]
      .filter((el) => el.getClientRects().length > 0 && !el.closest('[hidden]'))
      .map((el) => (el.getAttribute('aria-label') || el.textContent || '').trim().replace(/\s+/g, ' '))
      .filter((t) => re.test(t))
      .slice(0, 6);
  }, KAFE_DUGMESI.source);
}

/** Menüde kapalı ekrana bağlantı (ray, alt sekmeler, yönetim kenar çubuğu) */
async function kapaliBaglantilar(page) {
  return page.evaluate((kapali) => [...document.querySelectorAll('a[href]')].map((a) => new URL(a.href).pathname).filter((p) => kapali.some((k) => p === k || p.startsWith(`${k}/`))), KAPALI);
}

export async function runPerakende(browser) {
  const failures = [];
  /** KP-15'e bırakılan yerler: ekran → bulunan sözcükler */
  const kp15 = new Map();
  let pages = 0;
  const port = await freePort();
  const fake = fakePanel(port);
  await fake.listen();
  const adres = `http://127.0.0.1:${port}`;
  /**
   * Görünen ekranın denetimi: kafe sözlüğü (temiz ekranda sorun, satış sözü ve KP-15 ekranları raporlanır), menüde kapalı
   * ekran, kafe öğesi, yatay taşma, 44 px kuralı ve ekran görüntüsü
   */
  async function denetle(page, problems, { viewport, role, ad, sinif: tur, slug }) {
    const where = `perakende · ${viewport} · ${role} · ${ad}`;
    const sozler = await kafeSozleri(page);
    // Temiz ekranda masa, garson, mutfak ve bar hiç yok; satış sözlüğü (adisyon) ve satış ekranlarının bütün
    // sözleri KP-15'e bırakılır, adıyla raporlanır
    const kafe = tur === 'temiz' ? sozler.filter((w) => !SATIS_SOZU.test(w)) : [];
    if (kafe.length) problems.push(`kafe sözü: ${kafe.join(', ')}`);
    const birakilan = tur === 'kp15' ? sozler : tur === 'temiz' ? sozler.filter((w) => SATIS_SOZU.test(w)) : [];
    if (birakilan.length) kp15.set(ad, new Set([...(kp15.get(ad) ?? []), ...birakilan]));
    for (const k of await kapaliBaglantilar(page)) problems.push(`menüde kapalı ekran: ${k}`);
    for (const d of await kafeDugmeleri(page)) problems.push(`kafe öğesi: ${d}`);
    const overflow = await overflowReport(page);
    if (overflow.page > 1) problems.push(`sayfa ${overflow.page} px yatay taşıyor`);
    for (const o of overflow.items) problems.push(`${o.kind ?? 'taşan öğe'}: ${o.text} (sol ${o.left}, sağ ${o.right})`);
    if (SWEEP_VIEWPORTS[viewport].hasTouch) {
      const small = await smallTargets(page);
      if (small.length) problems.push(`44 px altı ${small.length} hedef: ${small.slice(0, 6).join(', ')}`);
    }
    const dosya = slug.replace(/^[/@]/, '').replace(/[^\p{L}\d]+/gu, '-');
    await page.screenshot({ path: join(ROOT, `e2e/out/perakende-${viewport}-${role}-${dosya}.png`) });
    pages++;
    for (const p of problems) failures.push(`${where}: ${p}`);
  }
  const server = await startServer({
    jobs: true,
    env: { LAFMALIYET_URL: adres, LAFMALIYET_SYNC_SECRET: 'p'.repeat(40) },
    prepare: (dataDir) => writeFileSync(join(dataDir, 'kurulum-kodu.json'), JSON.stringify({ adres, kod: 'Magaza_kurulumu-'.repeat(2) })),
  });
  try {
    const a = api(server.base);
    await a.login('patron');
    // Kurulum temizliği profille: menü boş, masa yok, ödeme türleri Cash, Card, M-Pesa
    const boot = await until(
      async () => {
        const b = await a.call('patron', 'GET', '/bootstrap');
        return b.profil?.isTuru === 'perakende' && b.paymentMethods.some((m) => m.name === 'M-Pesa') ? b : null;
      },
      20_000,
      `mağaza profili ve kurulum temizliği olmadı (panelin gördüğü: ${fake.seen.join(', ')})`,
    );
    if (boot.tables.length) failures.push(`kurulum: ${boot.tables.length} masa var`);
    if (boot.paymentMethods.map((m) => m.name).join(', ') !== 'Cash, Card, M-Pesa') failures.push(`kurulum: ödeme türleri ${boot.paymentMethods.map((m) => m.name).join(', ')}`);
    if (boot.settings.serviceMode !== 'self' || boot.settings.barEnabled !== false) failures.push('kurulum: servis modu self ve bar kapalı değil');
    for (const who of ['garson', 'bar']) {
      const r = await fetch(`${server.base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ pin: PINS[who] }) });
      if (r.ok) failures.push(`kurulum: ${who} örnek hesabı açık`);
    }
    await a.login('kasa');
    await a.login('mudur');
    // Mağazanın küçük kataloğu ve bir açık satış
    const kat = await a.call('patron', 'POST', '/admin/categories', { name: 'Bedding', color: '#3f6b8a' });
    // Yastığın mağaza bilgileri dolu (KP-13): çekmecenin bölümü ve listenin ikincil satırı onlarla gezilir
    const yastik = await a.call('patron', 'POST', '/admin/products', {
      categoryId: kat.id,
      name: 'Cotton Pillow',
      price: 189_000,
      kdvRate: 16,
      favorite: true,
      barcode: '6001234500012',
      sku: 'PIL-WHT-5070',
      groupCode: 'PIL-COTTON',
      attributes: [{ name: 'Colour', value: 'White' }, { name: 'Size', value: '50x70' }],
      saleUnit: 'adet',
      listPrice: 229_000,
    });
    const nevresim = await a.call('patron', 'POST', '/admin/products', { categoryId: kat.id, name: 'Duvet Cover Set King', price: 1_249_000, kdvRate: 16 });
    await a.call('patron', 'POST', '/admin/products', { categoryId: kat.id, name: 'Gift Wrap', price: 10_000, kdvRate: 0 });
    await a.call('kasa', 'POST', '/cash/day/open', { openingCash: 500_000 });
    const kapanan = await a.call('kasa', 'POST', '/orders', { type: 'tezgah' });
    const k2 = await a.call('kasa', 'POST', `/orders/${kapanan.id}/items`, { items: [{ productId: yastik.id, qty: 2 }] });
    const cash = boot.paymentMethods.find((m) => m.name === 'Cash');
    await a.call('kasa', 'POST', `/orders/${kapanan.id}/payments`, { methodId: cash.id, amount: k2.total });
    const acik = await a.call('kasa', 'POST', '/orders', { type: 'tezgah' });
    await a.call('kasa', 'POST', `/orders/${acik.id}/items`, { items: [{ productId: yastik.id, qty: 1 }, { productId: nevresim.id, qty: 1 }] });
    const yollar = { '@satis': `/adisyon/${acik.id}`, '@urun': `/yonetim/menu?urun=${yastik.id}` };

    for (const viewport of GORUNUMLER) {
      for (const role of Object.keys(ROUTES)) {
        const token = role === 'giris' ? null : a.tokens[role];
        const { context, page, problems } = await openContext(browser, viewport, token);
        try {
          for (const entry of ROUTES[role]) {
            const route = entry.path;
            const extra = entry.act ? entry : null;
            problems.length = 0;
            await page.goto(server.base + (yollar[route] ?? route), { waitUntil: 'domcontentloaded' });
            await settle(page);
            if (extra) {
              try {
                await extra.act(page);
                await settle(page);
              } catch (e) {
                problems.push(`durum kurulamadı (${extra.name}): ${String(e?.message ?? e).split('\n')[0]}`);
              }
            }
            await denetle(page, problems, { viewport, role, route, ad: `${route}${extra ? ` › ${extra.name}` : ''}`, sinif: entry.sinif, slug: `${route}${extra ? `-${extra.name}` : ''}` });
          }
          // Kapalı ekranlar adresle açılmaz: kişi ana ekranına döner (telefon ve bilgisayarda bir kez yeter)
          if (role !== 'giris' && (viewport === 'telefon' || viewport === 'bilgisayar')) {
            for (const kapali of KAPALI) {
              problems.length = 0;
              await page.goto(server.base + kapali, { waitUntil: 'domcontentloaded' });
              await settle(page);
              const yer = new URL(page.url()).pathname;
              if (yer === kapali || yer.startsWith(`${kapali}/`)) problems.push('kapalı ekran adresle açıldı');
              for (const p of problems) failures.push(`perakende · ${viewport} · ${role} · ${kapali}: ${p}`);
            }
          }
        } finally {
          await context.close();
        }
      }
    }
    // Gün sonunun adımları (Kasayı say, Devredecek nakit, Günü kapat): açık satış ödenir, gün kapanmaz. Sayım adımında
    // kart ve mobil para (yemek kartı yok), devir ve özet; dört görünümde
    {
      const s2 = await a.call('kasa', 'GET', `/orders/${acik.id}`);
      await a.call('kasa', 'POST', `/orders/${acik.id}/payments`, { methodId: cash.id, amount: s2.total });
      // Tezgâh satışı ekranının her açılışı boş bir satış açar: gün sonunu tutmasınlar
      for (const o of (await a.call('patron', 'GET', '/cash/open-orders')).orders) await a.call('patron', 'POST', `/orders/${o.id}/cancel`, { reason: 'Tarama' });
      for (const viewport of GORUNUMLER) {
        const { context, page, problems } = await openContext(browser, viewport, a.tokens.patron);
        try {
          problems.length = 0;
          await page.goto(`${server.base}/kasa`, { waitUntil: 'domcontentloaded' });
          await settle(page);
          const adimlar = [
            ['say', async () => {
              await page.getByRole('button', { name: 'Gün sonu (Z)' }).filter({ visible: true }).first().click({ timeout: 5000 });
              await page.getByText('Kasayı say', { exact: true }).first().waitFor({ timeout: 8000 });
            }],
            ['devir', async () => {
              const pencere = page.getByRole('dialog', { name: /^Gün sonu · Z/ });
              await pencere.getByRole('button', { name: '0', exact: true }).filter({ visible: true }).first().click({ timeout: 5000 });
              await pencere.getByRole('button', { name: 'Devam', exact: true }).click({ timeout: 5000 });
              await page.getByText('Devredecek nakit', { exact: true }).first().waitFor({ timeout: 5000 });
            }],
            ['ozet', async () => {
              await page.getByRole('dialog', { name: /^Gün sonu · Z/ }).getByRole('button', { name: 'Devam', exact: true }).click({ timeout: 5000 });
              await page.getByText(/^Günü kapat · Z/).first().waitFor({ timeout: 5000 });
            }],
          ];
          for (const [ad, act] of adimlar) {
            problems.length = 0;
            try {
              await act();
              await settle(page);
            } catch (e) {
              problems.push(`durum kurulamadı (gün sonu ${ad}): ${String(e?.message ?? e).split('\n')[0]}`);
            }
            await denetle(page, problems, { viewport, role: 'patron', ad: `/kasa › gün sonu ${ad}`, sinif: 'temiz', slug: `kasa-gun-sonu-${ad}` });
          }
        } finally {
          await context.close();
        }
      }
    }
    // İngilizce seçili kasa (KP-13 çevirisi): ürün listesinin ikincil satırı ve çekmecenin Mağaza bilgileri bölümü (başlık,
    // alanlar, ipuçları, satış birimleri, nitelik satırları, düğmeler, yer tutucular, erişilebilir adlar) İngilizce, Türkçe
    // sözcük ve harf yok; telefonda, en dar telefonda (320 px), küçük kasa bilgisayarında ve bilgisayarda taşma ve 44 px
    // kuralı da. Yer tutucusu kutusuna sığar (overflowReport yer tutucunun kırpılmasını görmez; Türkçesi ayrı iş: KALANLAR)
    for (const viewport of ['telefon', 'kucuk-telefon', 'kucuk-pc', 'bilgisayar']) {
      const { context, page, problems } = await openContext(browser, viewport, a.tokens.patron);
      await context.addInitScript(() => localStorage.setItem('asilpos.pref.dil', '"en"'));
      try {
        /** Kapsamdaki görünür, boş kutulardan yer tutucusu kutunun içine sığmayanlar ("metin: gereken>olan px") */
        const kirpikYerTutucular = (kapsam) =>
          page.evaluate((sec) => {
            const out = [];
            for (const el of document.querySelectorAll(sec)) {
              if (!(el instanceof HTMLInputElement) || !el.placeholder || el.value || !el.offsetParent) continue;
              const cs = getComputedStyle(el);
              const span = document.createElement('span');
              span.textContent = el.placeholder;
              Object.assign(span.style, { position: 'absolute', visibility: 'hidden', whiteSpace: 'pre', font: cs.font, letterSpacing: cs.letterSpacing });
              document.body.append(span);
              const gereken = span.getBoundingClientRect().width;
              span.remove();
              // İçerik kutusu (Chrome'da input'un clientWidth'i dolguyu zaten düşer: kutunun eninden hesaplanır)
              const olan = el.getBoundingClientRect().width - ['borderLeftWidth', 'borderRightWidth', 'paddingLeft', 'paddingRight'].reduce((t, k) => t + parseFloat(cs[k]), 0);
              if (gereken > olan + 0.5) out.push(`${el.placeholder}: ${Math.ceil(gereken)}>${Math.floor(olan)} px`);
            }
            return out;
          }, kapsam);
        const adimlar = [
          ['liste', '/yonetim/menu', 'input[type="search"]', async () => {
            await page.getByRole('searchbox', { name: 'Search products' }).fill('6001234500012', { timeout: 5000 });
            const satir = page.getByText('Local · PIL-WHT-5070 · White · 50x70', { exact: true }).filter({ visible: true }).first();
            await satir.waitFor({ timeout: 5000 });
            return [await satir.textContent()];
          }],
          ['urun', yollar['@urun'], 'section[aria-labelledby="magaza-bilgileri"] input', async () => {
            const d = page.getByRole('dialog').first();
            await d.getByRole('heading', { name: 'Store details' }).waitFor({ timeout: 5000 });
            await d.getByRole('button', { name: 'Add attribute' }).click({ timeout: 5000 });
            await d.getByRole('button', { name: 'Remove attribute 3' }).scrollIntoViewIfNeeded({ timeout: 5000 });
            return page.evaluate(() => {
              const bolum = document.querySelector('section[aria-labelledby="magaza-bilgileri"]');
              if (!bolum) return ['(bölüm yok)'];
              const out = [];
              const walker = document.createTreeWalker(bolum, NodeFilter.SHOW_TEXT);
              for (let n = walker.nextNode(); n; n = walker.nextNode()) out.push(n.nodeValue ?? '');
              for (const el of bolum.querySelectorAll('[aria-label], [title], [placeholder]')) out.push(el.getAttribute('aria-label') ?? '', el.getAttribute('title') ?? '', el.getAttribute('placeholder') ?? '');
              for (const o of bolum.querySelectorAll('option')) out.push(o.textContent ?? '');
              return out.map((x) => x.trim()).filter(Boolean);
            });
          }],
        ];
        for (const [ad, yol, kutular, act] of adimlar) {
          problems.length = 0;
          await page.goto(server.base + yol, { waitUntil: 'domcontentloaded' });
          await settle(page);
          try {
            const once = await kirpikYerTutucular(kutular);
            const metinler = await act();
            await settle(page);
            const turkce = metinler.filter((x) => TURKCE.test(x));
            if (turkce.length) problems.push(`İngilizcede Türkçe kaldı: ${turkce.slice(0, 6).join(' | ')}`);
            const kirpik = [...new Set([...once, ...(await kirpikYerTutucular(kutular))])];
            if (kirpik.length) problems.push(`yer tutucu kırpılıyor: ${kirpik.join(' | ')}`);
          } catch (e) {
            problems.push(`durum kurulamadı (İngilizce ${ad}): ${String(e?.message ?? e).split('\n')[0]}`);
          }
          await denetle(page, problems, { viewport, role: 'patron', ad: `İngilizce › ${ad}`, sinif: 'temiz', slug: `en-${ad}` });
        }
      } finally {
        await context.close();
      }
    }
    // Çağrı ekranı oturumsuz: sunucu 403 profil_kapali verir, ekran nedenini söyler
    {
      const { context, page, problems } = await openContext(browser, 'telefon', null);
      try {
        await page.goto(`${server.base}/cagri`, { waitUntil: 'domcontentloaded' });
        await page.getByText('Çağrı ekranı mağaza şubesinde kullanılmıyor', { exact: true }).waitFor({ timeout: 8000 });
        pages++;
        for (const p of problems.filter((x) => !/^istek 403: GET \/api\/public\/board$/.test(x) && !/^konsol: Failed to load resource.*403/.test(x))) failures.push(`perakende · telefon · /cagri: ${p}`);
      } catch (e) {
        failures.push(`perakende · telefon · /cagri: ${String(e?.message ?? e).split('\n')[0]}`);
      } finally {
        await context.close();
      }
    }
  } catch (e) {
    failures.push(`kurulum: ${String(e?.message ?? e).split('\n')[0]}`);
  } finally {
    await server.stop();
    await fake.close();
  }
  return { failures, pages, kp15: [...kp15].map(([ad, s]) => `${ad}: ${[...s].join(', ')}`) };
}
