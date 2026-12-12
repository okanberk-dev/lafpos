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
 * - Koşullu ürün yükü (KP-14): açılış verisinde ürün listesi yok, işaret var; satış ekranı listeyi GET /api/urunler'den bir
 *   kez alır, menü değişince bir kez yeniden; kasiyerin listesi sayfa yeniden açılınca tarayıcı önbelleğinden (304),
 *   maliyet gören patronunki `no-store` (yeniden açılışta 200, diske yazılmaz); Yönetim › Ürünler açılır.
 *   10.000 ürünlü ölçüm ayrı betikte (scripts/olcum/buyuk-katalog.mjs; tam koşuyu uzatmaz).
 * - İşlem kodu (KP-18): kurulumda M-Pesa ve Card kod ister; ödeme penceresinde M-Pesa seçilince odak kod alanında, kodsuz
 *   ve biçim dışı kodla ödeme alınmaz; ödeme türü çekmecesinde ayar "Zorunlu"; gün sonunun özet adımında işlem kodları
 *   listesi kodlu M-Pesa ödemesiyle.
 * - Günler arası iade (KP-17a): bir günün satışı kapanıp önceki iş günü olur; kasiyer dört görünümde Kasa'nın "İade"
 *   düğmesinden fişi numarasıyla bulur, bir adedi müdürün PIN'iyle iade eder; arama, döküm ve sonuç ekranları denetlenir,
 *   bugünün iadeleri ve Z'nin "Önceki gün iadeleri" bloğu doğrulanır.
 * - Panelden stok belgesi (KP-16b): sahte panelin bağlantı yanıtı stok işareti taşır; liste işaret başına bir kez çekilir
 *   (ötesi yalnız ekranın açılışı ve düğme, aralıklarıyla), yastığın mal
 *   kabulü stoğa işlenir, kasada olmayan ürünlü belge `urun_yok` ile bekler, uygulandı ve durum bildirimleri panele gider;
 *   Yönetim › Stok'un "Panelden gelen belgeler" kartı gezilir.
 *
 * Türkiye taraması (e2e/run.mjs 1) bundan etkilenmez. Görüntüler e2e/out/perakende-*.png.
 */
import Database from 'better-sqlite3';
import { createServer } from 'node:http';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { freePort, openContext, overflowReport, PINS, ROOT, settle, smallTargets, startServer, SWEEP_VIEWPORTS } from './lib.mjs';

const PROFIL = { v: 1, ulke: 'KE', isTuru: 'perakende', sektor: 'ev_yasam', paraBirimi: 'KES', yerel: 'en-KE', kesir: 0, dil: 'en', vergi: { varsayilan: 'B', kodlar: [{ kod: 'B', oran: 16 }, { kod: 'C', oran: 0 }, { kod: 'A', oran: 0, muaf: true }] }, ozellikler: ['barkod', 'mobilpara', 'stok', 'iade'] };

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

const state = (path, name, act) => ({ path, name, act });
const sinif = (entry, s) => (typeof entry === 'string' ? { path: entry, sinif: s } : { ...entry, sinif: s });

/** Ödeme penceresi (satış ekranının parçası, KP-15) */
const odeme = state('@satis', 'odeme', async (page) => {
  const bar = page.getByRole('button', { name: /^Sepet: / });
  if (await bar.isVisible()) await bar.click({ timeout: 5000 });
  await page.getByRole('button', { name: /^Öde · / }).first().click({ timeout: 5000 });
  await page.getByRole('dialog', { name: /^Ödeme · / }).waitFor({ timeout: 5000 });
});

/**
 * Ödeme penceresinde M-Pesa (KP-18): tür seçilince odak "M-Pesa kodu" alanında (okuyucu doğrudan yazar); kod yazılmadan
 * ödeme düğmesi "İşlem kodunu yazın" der, kısa kod biçim iletisiyle, doğru kod (küçük harfle ve boşlukla da) ödemeyi açar
 */
const odemeMpesa = state('@satis', 'odeme-mpesa', async (page) => {
  await odeme.act(page);
  const d = page.getByRole('dialog', { name: /^Ödeme · / });
  await d.getByRole('button', { name: /M-Pesa/ }).first().click({ timeout: 5000 });
  const alan = d.getByRole('textbox', { name: 'M-Pesa kodu' });
  await alan.waitFor({ timeout: 5000 });
  await until(() => alan.evaluate((el) => el === document.activeElement), 3000, 'odak M-Pesa kodu alanına gelmedi');
  await d.getByRole('button', { name: 'İşlem kodunu yazın' }).waitFor({ timeout: 5000 });
  await alan.fill('slk4h7', { timeout: 5000 });
  await alan.blur();
  await d.getByText('M-Pesa kodu 10 harf ve rakamdan oluşur (ör. SLK4H7Q2XY)').first().waitFor({ timeout: 5000 });
  await alan.fill('slk4h7 q2xy', { timeout: 5000 });
  await d.getByRole('button', { name: /M-Pesa al$/ }).waitFor({ timeout: 5000 });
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

/**
 * Yönetim › Stok (KP-16a): okuyucu barkodu arama alanına yazıp Enter basar; tam eşleşen ürünün hareket geçmişi açılır.
 * Yastık kapanan satışta 2 adet düştü: bakiye eksi, geçmişte bir satış satırı
 */
const stokOkut = state('/yonetim/stok', 'okutma', async (page) => {
  const ara = page.getByRole('searchbox', { name: 'Stokta ara' });
  await ara.fill('6001234500012', { timeout: 5000 });
  await ara.press('Enter');
  const d = page.getByRole('dialog', { name: 'Hareket geçmişi' });
  await d.waitFor({ timeout: 5000 });
  await d.getByText('Cotton Pillow', { exact: true }).waitFor({ timeout: 5000 });
  // Geçmiş başlıktan sonra yüklenir: önce satır beklenir, sonra tek olduğu denetlenir
  await d.getByText('−2', { exact: true }).first().waitFor({ timeout: 10_000 }).catch(() => undefined);
  if ((await d.getByText('−2', { exact: true }).count()) !== 1) throw new Error('satış hareketi (−2) görünmedi');
});
/** Stokta eşleşmeyen arama: boş durum ve "Aramayı temizle" */
const stokBos = state('/yonetim/stok', 'arama-bos', async (page) => {
  await page.getByRole('searchbox', { name: 'Stokta ara' }).fill('zzz-yok', { timeout: 5000 });
  await page.getByRole('button', { name: 'Aramayı temizle' }).waitFor({ timeout: 5000 });
});

/**
 * Yönetim › Stok › Panelden gelen belgeler (KP-16b): kart (bağlantı sorusu taramanın ortasında gelir; önce "göndermiyor"
 * notu, sonra uygulanan ve bekleyen belge)
 */
const stokBelgeleri = state('/yonetim/stok', 'belgeler', async (page) => {
  const baslik = page.getByRole('heading', { name: 'Panelden gelen belgeler' });
  await baslik.scrollIntoViewIfNeeded({ timeout: 5000 });
  await page.getByRole('button', { name: 'Panelden belgeleri al' }).waitFor({ timeout: 5000 });
});

/** Ödeme türü çekmecesinde işlem kodu ayarı (KP-18): M-Pesa kurulumda "Zorunlu" */
const odemeKodAyari = state('/yonetim/odeme', 'kod-ayari', async (page) => {
  await page.getByRole('button', { name: /M-Pesa/ }).filter({ visible: true }).first().click({ timeout: 5000 });
  const grup = page.getByRole('radiogroup', { name: 'İşlem kodu' });
  await grup.waitFor({ timeout: 5000 });
  if ((await grup.getByRole('radio', { checked: true }).textContent())?.trim() !== 'Zorunlu') throw new Error('M-Pesa işlem kodu zorunlu gelmedi');
  await grup.scrollIntoViewIfNeeded();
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
  kasa: [sinif('/satis', 'kp15'), sinif('@satis', 'kp15'), sinif(islemler, 'kp15'), sinif(odeme, 'kp15'), sinif(odemeMpesa, 'kp15'), sinif('/siparisler', 'kp15'), sinif('/kasa', 'temiz'), sinif('/iade', 'temiz'), sinif('/musteriler', 'temiz'), sinif('/yardim', 'temiz')],
  patron: [
    sinif('/patron', 'temiz'),
    sinif('/kasa', 'temiz'),
    sinif('/raporlar', 'temiz'),
    sinif('/iade', 'temiz'),
    ...Object.entries(RAPOR_SEKMELERI).map(([k, ad]) => sinif(raporSekmesi(k, ad), 'temiz')),
    sinif('/yonetim/genel', 'temiz'),
    sinif('/yonetim/menu', 'temiz'),
    sinif(kategori, 'temiz'),
    sinif(urunArama, 'temiz'),
    sinif(urun, 'temiz'),
    sinif(yeniUrun, 'temiz'),
    sinif('/yonetim/stok', 'temiz'),
    sinif(stokOkut, 'temiz'),
    sinif(stokBos, 'temiz'),
    sinif(stokBelgeleri, 'temiz'),
    sinif('/yonetim/odeme', 'temiz'),
    sinif(odemeKodAyari, 'temiz'),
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
  /** Belge listesinin çekildiği anlar (ms) */
  const listeAnlari = [];
  const server = createServer((req, res) => {
    req.resume();
    req.on('end', () => {
      const url = new URL(req.url ?? '/', 'http://x');
      seen.push(`${req.method} ${url.pathname}`);
      if (req.method === 'GET' && url.pathname === '/api/panel/pos/stok/belgeler') listeAnlari.push(Date.now());
      const send = (status, body) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
      if (req.method === 'POST' && url.pathname === '/api/asilpos/kurulum') return send(200, { ok: true, sube: { id: 'westlands', ad: 'Westlands' }, baglanti: {}, profil: PROFIL });
      if (req.method === 'GET' && url.pathname === '/api/panel/pos/baglanti') return send(200, { ok: true, profil: PROFIL, stok: { isaret: '1', v: 1 } });
      // Stok belgeleri (KP-16b): yastığın mal kabulü uygulanır, kasada olmayan ürünlü mal kabul bekler (urun_yok)
      if (req.method === 'GET' && url.pathname === '/api/panel/pos/stok/belgeler') {
        const onay = new Date(Date.now() - 5 * 60_000).toISOString();
        const belge = (id, satir) => ({ id, surum: 1, tur: 'mal_kabul', durum: 'onaylandi', onaylandi: onay, onaylayan: 'Wanjiru', satirlar: [satir] });
        return send(200, { v: 1, sube: url.searchParams.get('sube'), simdi: new Date().toISOString(), isaret: '1', belgeler: [belge(1, [101, '6001234500012', 'PIL-WHT-5070', 10]), belge(2, [102, '6009999999994', null, 4])], acik: [] });
      }
      if (req.method === 'POST' && url.pathname.startsWith('/api/panel/pos/stok/belge/')) return send(200, { ok: true, simdi: new Date().toISOString(), tekrar: false });
      return send(404, { ok: false, error: 'not_found' });
    });
  });
  return { seen, listeAnlari, listen: () => new Promise((ok) => server.listen(port, '127.0.0.1', ok)), close: () => new Promise((ok) => server.close(() => ok())) };
}

/**
 * İade dökümünün satır düzeni (KP-17a): ad sütunu en az 150 px (dar telefonda adet grubu alt satıra iner) ve adet grubu
 * sütundaki hiçbir öğenin (ad, rozet) üstüne binmez. Sorunlar metin olarak
 */
async function dokumDuzeni(page) {
  return page.locator('[data-iade-adet]').evaluateAll((els) => {
    const out = [];
    for (const g of els) {
      const satir = g.parentElement;
      const sutun = satir?.firstElementChild;
      if (!sutun || sutun === g) continue;
      const ad = sutun.querySelector('p')?.textContent ?? '';
      const s = sutun.getBoundingClientRect();
      if (s.width < 150) out.push(`döküm: "${ad}" sütunu ${Math.round(s.width)} px`);
      const a = g.getBoundingClientRect();
      for (const el of sutun.querySelectorAll('p, span')) {
        const r = el.getBoundingClientRect();
        if (!r.width || !r.height) continue;
        const ust = a.left < r.right - 1 && r.left < a.right - 1 && a.top < r.bottom - 1 && r.top < a.bottom - 1;
        if (ust) {
          out.push(`döküm: "${ad}" adet grubu "${el.textContent}" üstüne biniyor`);
          break;
        }
      }
    }
    return out;
  });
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
    const paket = await a.call('patron', 'POST', '/admin/products', { categoryId: kat.id, name: 'Gift Wrap', price: 10_000, kdvRate: 0 });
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
    // Panelden stok belgesi (KP-16b): bağlantı sorusunun işaretiyle liste bir kez çekilir, yastığın mal kabulü uygulanır
    // (satılan 2'nin üstüne +10), kasada olmayan ürünlü belge bekler; panel uygulandı ve durum bildirimlerini alır
    try {
      const d = await until(
        async () => {
          const r = await a.call('patron', 'GET', '/stock/belgeler');
          return r.uygulananlar.some((u) => u.belge === 1) && r.bekleyenler.some((b) => b.belge === 2 && b.neden === 'urun_yok') ? r : null;
        },
        90_000,
        `stok belgesi uygulanmadı (panelin gördüğü: ${fake.seen.join(', ')})`,
      );
      if (d.hata) failures.push(`stok belgesi: hata ${d.hata}`);
      const st = await a.call('patron', 'GET', '/stock?q=PIL-WHT-5070');
      if (st.satirlar[0]?.qty !== 8) failures.push(`stok belgesi: yastığın bakiyesi ${st.satirlar[0]?.qty} (beklenen 8)`);
      await until(async () => fake.seen.includes('POST /api/panel/pos/stok/belge/uygulandi') && fake.seen.includes('POST /api/panel/pos/stok/belge/durum'), 30_000, 'stok belgesi bildirimleri panele gitmedi');
      // İşaret bir kez, `urun_yok` varken menü uygulanınca ve gün açılınca birer kez; ötesi yalnız Yönetim › Stok'un açılışı
      // (en sık 60 sn) ve "Panelden belgeleri al" (en sık 30 sn): taramanın süresine bağlı sayı değil, aralık denetlenir
      const anlar = fake.listeAnlari;
      if (!anlar.length) failures.push('stok belgesi: liste hiç çekilmedi');
      for (let i = 3; i < anlar.length; i++) {
        if (anlar[i] - anlar[i - 1] < 29_000) failures.push(`stok belgesi: liste ${anlar.length} kez çekildi, ${i + 1}. çekim öncekinden ${Math.round((anlar[i] - anlar[i - 1]) / 1000)} sn sonra`);
      }
    } catch (e) {
      failures.push(`stok belgesi: ${String(e?.message ?? e).split('\n')[0]}`);
    }
    // Koşullu ürün yükü (KP-14): açılış verisi ürün listesini taşımaz, işaretini taşır; satış ekranı listeyi ayrı uçtan bir
    // kez alır, menü değişince bir kez yeniden. Kasiyerin (maliyetsiz) listesi sayfa yeniden açılınca tarayıcı önbelleğinden
    // (304); maliyet gören patronun listesi `no-store`: diske yazılmaz, yeniden açılışta yine iner (200). Yönetim › Ürünler
    // aynı listeyle açılır
    {
      const ad = 'Cotton Pillow';
      for (const [viewport, rol] of [['bilgisayar', 'kasa'], ['telefon', 'kasa'], ['bilgisayar', 'patron']]) {
        const { context, page, problems } = await openContext(browser, viewport, a.tokens[rol]);
        // Teldeki durum kodu CDP'den: önbellekten doğrulanan yanıtı Chrome (ve Playwright) 200 diye bildirir, 304 ek bilgide
        const cdp = await context.newCDPSession(page);
        await cdp.send('Network.enable');
        const tel = new Map();
        const istekler = [];
        cdp.on('Network.responseReceivedExtraInfo', (e) => tel.set(e.requestId, e.statusCode));
        cdp.on('Network.responseReceived', (e) => {
          if (new URL(e.response.url).pathname !== '/api/urunler') return;
          const basliklar = Object.fromEntries(Object.entries(e.response.headers ?? {}).map(([k, v]) => [k.toLowerCase(), v]));
          istekler.push({ id: e.requestId, status: e.response.status, onbellek: basliklar['cache-control'] ?? '' });
        });
        const durumlar = async () => {
          await page.waitForTimeout(500);
          return istekler.map((x) => tel.get(x.id) ?? x.status);
        };
        const where = `perakende · ${viewport} · ${rol} · koşullu ürün yükü`;
        const kart = (metin) => page.locator('main button', { hasText: metin }).first();
        let adim = 'satış ekranı';
        try {
          await page.goto(`${server.base}/adisyon/${acik.id}`, { waitUntil: 'domcontentloaded' });
          await kart(ad).waitFor({ timeout: 10_000 });
          const govde = await a.call(rol, 'GET', '/bootstrap');
          if ('products' in govde || typeof govde.urunIsareti !== 'string') failures.push(`${where}: açılış verisi ürün listesini taşıyor ya da işaret yok`);
          const ilk = await durumlar();
          if (ilk.join() !== '200') failures.push(`${where}: ilk açılışta ürün listesi ${ilk.join(', ') || 'istenmedi'} (bir 200 beklenirdi)`);
          const beklenenOnbellek = rol === 'patron' ? 'no-store' : 'private, no-cache';
          if (istekler.some((x) => x.onbellek !== beklenenOnbellek)) failures.push(`${where}: ürün listesinin önbellek başlığı ${istekler.map((x) => x.onbellek).join(', ')} (${beklenenOnbellek} beklenirdi)`);
          if (rol === 'kasa') {
            // Menü değişikliği (canlı olay): yeni ad satış ekranında, liste bir kez yeniden iner
            adim = 'menü değişikliği';
            istekler.length = 0;
            await a.call('patron', 'PATCH', `/admin/products/${yastik.id}`, { name: `${ad} Soft` });
            await kart(`${ad} Soft`).waitFor({ timeout: 10_000 });
            const sonra = await durumlar();
            if (sonra.join() !== '200') failures.push(`${where}: menü değişince ürün listesi ${sonra.join(', ') || 'istenmedi'} (bir 200 beklenirdi)`);
            adim = 'eski ada dönüş';
            await a.call('patron', 'PATCH', `/admin/products/${yastik.id}`, { name: ad });
            await kart(`${ad} Soft`).waitFor({ state: 'detached', timeout: 10_000 });
            await page.waitForTimeout(500);
          }
          // Yeniden açılış: kasiyerin listesi tarayıcı önbelleğinden (304, gövde inmez); patronunki yeniden iner (200)
          adim = 'yeniden açılış';
          istekler.length = 0;
          await page.reload({ waitUntil: 'domcontentloaded' });
          await kart(ad).waitFor({ timeout: 10_000 });
          const yeniden = await durumlar();
          const beklenen = rol === 'patron' ? '200' : '304';
          if (yeniden.join() !== beklenen) failures.push(`${where}: yeniden açılışta ürün listesi ${yeniden.join(', ') || 'istenmedi'} (bir ${beklenen} beklenirdi)`);
          if (rol === 'patron') {
            // Yönetim › Ürünler aynı oturumda: ürün listede
            adim = 'Yönetim › Ürünler';
            await page.goto(`${server.base}/yonetim/menu`, { waitUntil: 'domcontentloaded' });
            await settle(page);
            await page.getByText(ad, { exact: true }).filter({ visible: true }).first().waitFor({ timeout: 10_000 });
          }
          for (const p of problems) failures.push(`${where}: ${p}`);
          pages++;
        } catch (e) {
          failures.push(`${where} · ${adim}: ${String(e?.message ?? e).split('\n')[0]}`);
          await page.screenshot({ path: join(ROOT, `e2e/out/perakende-kosullu-yuk-${viewport}-${rol}.png`) }).catch(() => undefined);
        } finally {
          await context.close();
        }
      }
    }
    // Gün sonunun adımları (Kasayı say, Devredecek nakit, Günü kapat): açık satış ödenir, gün kapanmaz. Sayım adımında
    // kart ve mobil para (yemek kartı yok), devir ve özet; dört görünümde
    {
      const s2 = await a.call('kasa', 'GET', `/orders/${acik.id}`);
      // Bir kısmı M-Pesa kodla (KP-18): gün sonunun özet adımında işlem kodları listesi dolu gelir
      const mpesa = boot.paymentMethods.find((m) => m.name === 'M-Pesa');
      if (mpesa?.reference !== 'zorunlu' || boot.paymentMethods.find((m) => m.name === 'Card')?.reference !== 'zorunlu') failures.push('kurulum: M-Pesa ve Card işlem kodu zorunlu değil');
      await a.call('kasa', 'POST', `/orders/${acik.id}/payments`, { methodId: mpesa.id, amount: 100_000, reference: 'SLK4H7Q2XY' });
      await a.call('kasa', 'POST', `/orders/${acik.id}/payments`, { methodId: cash.id, amount: s2.total - 100_000 });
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
              // İşlem kodları (KP-18): kodlu M-Pesa ödemesi listede
              const pencere = page.getByRole('dialog', { name: /^Gün sonu · Z/ });
              await pencere.getByRole('heading', { name: 'İşlem kodları' }).waitFor({ timeout: 8000 });
              await pencere.getByText('SLK4H7Q2XY', { exact: true }).waitFor({ timeout: 8000 });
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
    // Günler arası iade (KP-17a): bugün 10 paket kâğıdı nakitle satılır, gün kapanır ve üç gün öncesinin iş günü olur
    // (veritabanında), yeni gün açılır. Kasiyer dört görünümde Kasa'nın "İade" düğmesiyle İade'ye geçer, fiş numarasıyla
    // bulur (tek sonuç: döküm açılır), bir adet ve nedeni seçer, iadeyi müdürün PIN'iyle onaylatır; arama, döküm ve sonuç
    // ekranları denetlenir. Sonunda dört iade belgesi ve Z'nin "Önceki gün iadeleri" bloğu
    try {
      // Nevresim "iade edilmez (hijyen)": dökümde rozetiyle görünür (dar telefonda adet grubu rozetin üstüne binmesin)
      await a.call('patron', 'PUT', `/iade/hijyen/${nevresim.id}`, { noReturn: true });
      const satis = await a.call('kasa', 'POST', '/orders', { type: 'tezgah' });
      const dolu = await a.call('kasa', 'POST', `/orders/${satis.id}/items`, { items: [{ productId: paket.id, qty: 10 }, { productId: nevresim.id, qty: 1 }] });
      await a.call('kasa', 'POST', `/orders/${satis.id}/payments`, { methodId: cash.id, amount: dolu.total });
      for (const o of (await a.call('patron', 'GET', '/cash/open-orders')).orders) await a.call('patron', 'POST', `/orders/${o.id}/cancel`, { reason: 'Tarama' });
      const x = await a.call('mudur', 'GET', '/cash/day');
      await a.call('mudur', 'POST', '/cash/day/close', { countedCash: x.summary.expectedCash });
      const once = new Date(`${x.day.date}T12:00:00Z`);
      once.setUTCDate(once.getUTCDate() - 3);
      const sqlite = new Database(join(server.dataDir, 'lafpos.db'));
      try {
        sqlite.prepare('UPDATE business_days SET date = ? WHERE id = ?').run(once.toISOString().slice(0, 10), x.day.id);
      } finally {
        sqlite.close();
      }
      await a.call('kasa', 'POST', '/cash/day/open', { openingCash: x.summary.expectedCash });
      const IADE_403 = [/^istek 403: POST \/api\/iade$/, /^konsol: Failed to load resource.*403/];
      const IADE_GORUNUMLERI = ['kucuk-telefon', 'telefon', 'tablet', 'bilgisayar', 'koyu'];
      for (const viewport of IADE_GORUNUMLERI) {
        const { context, page, problems } = await openContext(browser, viewport, a.tokens.kasa);
        let adim = 'Kasa › İade';
        try {
          problems.length = 0;
          await page.goto(`${server.base}/kasa`, { waitUntil: 'domcontentloaded' });
          await settle(page);
          await page.getByRole('link', { name: 'İade', exact: true }).click({ timeout: 8000 });
          await page.waitForURL((u) => u.pathname === '/iade', { timeout: 8000 });
          await page.getByRole('textbox', { name: 'Fiş no ya da işlem kodu' }).waitFor({ timeout: 8000 });
          await settle(page);
          await denetle(page, [...problems], { viewport, role: 'kasa', ad: '/iade › arama', sinif: 'temiz', slug: 'iade-arama' });
          // Boş arama: süredeki bütün fişler (birden çok sonuç, ödemeleri ve işlem kodlarıyla); ödeme satırı kırpılmaz, sarar
          adim = 'sonuç listesi';
          problems.length = 0;
          await page.getByRole('button', { name: 'Ara', exact: true }).click();
          await page.getByText(/^\d+ fiş$/).waitFor({ timeout: 8000 });
          await settle(page);
          const kirpik = await page.locator('[data-iade-odemeler]').evaluateAll((els) =>
            els.filter((el) => el.scrollWidth > el.clientWidth + 1 || [...el.children].some((c) => c.getBoundingClientRect().right > el.getBoundingClientRect().right + 1)).map((el) => el.textContent),
          );
          if (!(await page.locator('[data-iade-odemeler]').count())) problems.push('sonuç listesinde ödeme satırı yok');
          for (const k of kirpik) problems.push(`ödeme satırı kırpılıyor: ${k}`);
          await denetle(page, [...problems], { viewport, role: 'kasa', ad: '/iade › sonuçlar', sinif: 'temiz', slug: 'iade-sonuclar' });
          adim = 'fişi bul';
          problems.length = 0;
          await page.getByRole('textbox', { name: 'Fiş no ya da işlem kodu' }).fill(String(satis.no));
          await page.getByRole('button', { name: 'Ara', exact: true }).click();
          const adet = page.locator('li', { hasText: 'Gift Wrap' }).getByRole('group', { name: 'İade adedi' });
          await adet.waitFor({ timeout: 8000 });
          // Neden seçilmeden önce hijyen ürününün satırında da adet grubu var (rozetle birlikte): üst üste binmez
          await settle(page);
          if (!(await page.locator('li', { hasText: 'Duvet Cover Set King' }).locator('[data-iade-adet]').count())) problems.push('döküm: hijyen ürününün adet grubu neden seçilmeden görünmüyor');
          for (const d of await dokumDuzeni(page)) problems.push(`neden seçilmeden ${d}`);
          await adet.getByRole('button', { name: 'Artır' }).click();
          await page.getByRole('button', { name: 'Müşteri vazgeçti', exact: true }).click();
          await settle(page);
          // Döküm satırı: ad sütunu dar telefonda da okunur genişlikte, adet grubu ve tutar hijyen rozetinin ya da adın
          // üstüne binmez (yatay taşma olmadığı için genel tarama bunu görmez)
          for (const d of await dokumDuzeni(page)) problems.push(d);
          await denetle(page, [...problems], { viewport, role: 'kasa', ad: '/iade › döküm', sinif: 'temiz', slug: 'iade-dokum' });
          adim = 'iadeyi yap';
          problems.length = 0;
          await page.getByRole('button', { name: 'İadeyi yap', exact: true }).click();
          const onay = page.getByRole('dialog', { name: 'Yetkili onayı' });
          await onay.waitFor({ timeout: 8000 });
          for (const d of PINS.mudur) await onay.getByRole('button', { name: d, exact: true }).click();
          await onay.getByRole('button', { name: 'Onayla', exact: true }).click();
          await page.getByText('İade tamam', { exact: true }).waitFor({ timeout: 8000 });
          await settle(page);
          await denetle(page, problems.filter((p) => !IADE_403.some((r) => r.test(p))), { viewport, role: 'kasa', ad: '/iade › sonuç', sinif: 'temiz', slug: 'iade-sonuc' });
        } catch (e) {
          failures.push(`perakende · ${viewport} · kasa · iade · ${adim}: ${String(e?.message ?? e).split('\n')[0]}`);
          await page.screenshot({ path: join(ROOT, `e2e/out/perakende-iade-hata-${viewport}.png`) }).catch(() => undefined);
        } finally {
          await context.close();
        }
      }
      const iadeler = (await a.call('kasa', 'GET', '/iade/bugun')).rows;
      const n = IADE_GORUNUMLERI.length;
      if (iadeler.length !== n || iadeler.some((r) => r.total !== 10_000 || r.approverName == null)) failures.push(`iade: bugünün iadeleri ${JSON.stringify(iadeler.map((r) => [r.no, r.total, r.approverName]))}`);
      const z = (await a.call('mudur', 'GET', '/cash/day')).summary;
      if (z.oncekiGunIadeleri?.count !== n || z.oncekiGunIadeleri?.cash !== n * 10_000) failures.push(`iade: Z'nin önceki gün iadeleri ${JSON.stringify(z.oncekiGunIadeleri ?? null)}`);
    } catch (e) {
      failures.push(`iade: ${String(e?.message ?? e).split('\n')[0]}`);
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
