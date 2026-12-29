/**
 * AsilPOS uçtan uca denetimi. Önce `npm run build`, sonra `npm run e2e`.
 *
 * 1. Tarama: her rol, izinli her ekranı telefon (390 ve 320 px, dokunmatik), tablet (768 px dikey, 1024 px yatay,
 *    dokunmatik), bilgisayar (1280 px), dokunmatik kasa bilgisayarı (1366 × 768; Windows ölçeği %125 iken 1093 × 614)
 *    ve yatay telefon (844 × 390) boyutunda, patronun ekranlarını ayrıca koyu temada açar (lib.mjs SWEEP_VIEWPORTS).
 *    Konsol ve sayfa hatası, 4xx/5xx istek, yatay taşma, okunmayan yazı, kırpılan ya da ulaşılamayan düğme,
 *    dokunmatik ekranda 44 px'ten küçük hedef ve erişilebilirlik sorunu (adsız denetim, etiketsiz alan, klavyeyle
 *    ulaşılamayan rol, alt metni olmayan görsel, adsız pencere; bilgisayarda klavye odağının görünürlüğü) arar; her ekranın görüntüsünü e2e/out/ altına kaydeder.
 * 2. Akışlar: e2e/flows.mjs (telefonda sipariş, ödeme, yönetimde düzenleme) ve e2e/paket-asama.mjs (sahte Trendyol Go'nun
 *    reddettiği paket aşaması ve "Yeniden dene"), e2e/uyarilar.mjs (kodlu uyarılar: cihazda alınan ama yazılamayan ödeme,
 *    yanıtı kaybolan istek, Kopyala, bozulan ekran).
 * 3. Tarayıcı demosu: e2e/demo.mjs (dist/web/demo; tarama, PIN'siz akışlar, iki sekme).
 * 4. İnternet kesintisi: e2e/internet.mjs (sahte lafmaliyet ucu kapalıyken satış ve gün sonu, rozet, dönüşte tam bir kez).
 * 5. AsilPOS Uzaktan: e2e/uzaktan.mjs (Vercel derlemesi; patron paneli, raporlar ve İndir, girişten önce ve sonra).
 * 6. Personel bağlantısı: e2e/personel.mjs (sahte lafmaliyet personel listesi; önceden seçili aday yok, "Eminim", gün
 *    sonunda workedStaffRefs, Entegrasyon'da personel yanıtı, Kasa › Geçmiş günler › Bugün çalışanlar).
 * 7. Fişin kâğıttaki düzeni: e2e/fis.mjs (örnek fişler 80 mm'de iki basım yoluyla ve 58 mm'de; taşma, kırılan tutar,
 *    kırılmayan uzun ürün adı, ince kalan başlık ve tutar).
 * 8. Sitesiz kurulum: e2e/sitesiz.mjs (sahte panel `site: false` der: menüsüz, tek Salon, panel kipi; günlük ve yönetim
 *    ekranlarında ve Araçlar çekmecesinde "site", "uygulama", "web", "laffogato" sözü, Online sekmesi ve QR düğmeleri
 *    yok). Karşılaştırma: siteli kasada (LAFFOGATO_URL) Online sekmesi, masa QR'ı ve site kartları bugünkü gibi.
 *
 * 9. Kenya şilini profilli kasa: e2e/kenya.mjs (sahte panel KES profilini verir; ana ekranlar telefon ve bilgisayarda, açık
 *    ve koyu temada: "₺" ve "TL" yok, sayımda yalnız şilin küpürleri, uzun tutarla taşma ve 44 px). Türkiye taraması
 *    (1) bundan etkilenmez.
 * 10. Mağaza (perakende) profilli Kenya kasası: e2e/perakende.mjs (sahte panel kurulumda mağaza profilini verir: masa,
 *    bar, rezervasyon, yazarkasa, platformlar menüde yok ve adresle açılmaz; açık ekranlarda kafe sözü yok, satış ekranı
 *    KP-15'e dek raporlanır; taşma ve 44 px). Türkiye taraması (1) bundan etkilenmez.
 * 11. Kasa açılışı: e2e/acilis.mjs (sunucu testlerinin sahte paneli gerçek HTTP ile: asıl yönetici girişi, iki adımlı kod,
 *    şube seçimi, bağlantıların yazılması ve bekçinin yeniden başlatması, ilk personelin PIN'leri; internet yokken sonraya
 *    bırakma, şerit ve sonradan bağlama). Taramadaki açılış penceresi durumları (1) sahte yanıtla çizilir; bu bölüm zinciri dener.
 * 12. Kişinin ekran dili: e2e/dil.mjs (ortak tablette İngilizce ve Türkçe gören kişiler sırayla girer, fiş şubenin dilinde kalır;
 *    giriş ekranının düğmesi, hesaba yazma sorusu, cihazın dili, Personel, panelden gelen dil; Türkçe kafe ve Kenya mağazası).
 * 13. Mağazada denemeyi bitirme: e2e/deneme-stoklu.mjs (sahte panel; sayımı ve satışı olan deneme kasası Türkçe ve İngilizce:
 *    deneme gününü silme, bitirme penceresi, temiz başlangıç ve yedeğe dönünce kaybolan stok belgelerini geri getirme).
 *
 * Seçenekler: --only=tarama|akis|demo|internet|uzaktan|personel|fis|sitesiz|acilis|bitirme|kes|perakende|dil (virgülle birden çok; CI bölümleri
 *             paralel işlere böyle dağıtır: .github/workflows/ci.yml › e2e)  --viewports=telefon,tablet  --roles=patron  --routes=/yonetim/menu,/raporlar#urunler
 *             --targets=warn (küçük hedefleri yalnız raporla)  --out=klasör (görüntüler; varsayılan e2e/out)
 * Sorun varsa çıkış kodu 1'dir.
 */
import { mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { runDemo } from './demo.mjs';
import { runFlows } from './flows.mjs';
import { runPaketAsama } from './paket-asama.mjs';
import { runUyarilar } from './uyarilar.mjs';
import { runRemote } from './uzaktan.mjs';
import { runInternet } from './internet.mjs';
import { runStaffLink } from './personel.mjs';
import { runReceipts } from './fis.mjs';
import { runAcilis } from './acilis.mjs';
import { runSitesiz } from './sitesiz.mjs';
import { runKenya } from './kenya.mjs';
import { runPerakende } from './perakende.mjs';
import { runDil } from './dil.mjs';
import { runDenemeStoklu } from './deneme-stoklu.mjs';
import { a11yIssues, apiClient, focusIssues, launchBrowser, oldNameTexts, openContext, ornekLogo, overflowReport, ROOT, seedFloor, settle, smallTargets, startServer, SWEEP_VIEWPORTS, VIEWPORT_ROLES } from './lib.mjs';

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [k, v] = a.replace(/^--/, '').split('=');
    return [k, v ?? '1'];
  }),
);
const list = (v) => (v ? v.split(',').map((s) => s.trim()).filter(Boolean) : null);

/** Denetimin bölümleri (`--only=`): tests/ci-e2e.test.ts CI'daki parçaların hepsini, birer kez koştuğunu buradan denetler */
const BOLUMLER = ['tarama', 'akis', 'demo', 'internet', 'personel', 'fis', 'sitesiz', 'acilis', 'bitirme', 'kes', 'perakende', 'dil', 'uzaktan'];
const secili = list(args.only);
// Yanlış yazılan bölüm ya da ekran boyutu hiçbir şey koşmadan "geçti" demesin
const bilinmeyen = [...(secili ?? []).filter((b) => !BOLUMLER.includes(b)), ...(list(args.viewports) ?? []).filter((v) => !SWEEP_VIEWPORTS[v])];
if (bilinmeyen.length) {
  console.error(`Bilinmeyen bölüm ya da ekran boyutu: ${bilinmeyen.join(', ')}`);
  process.exit(1);
}
const kosar = (bolum) => !secili || secili.includes(bolum);
// Taramasız koşuda da klasör hazır olsun (tarama kendi klasörünü silip yeniden açar)
mkdirSync(join(ROOT, 'e2e/out'), { recursive: true });

/**
 * Varsayılan görünümde olmayan durum (seçili masa, açık pencere, ikinci sekme): adres açılır, `act` sayfayı o duruma
 * getirir, sonra aynı denetimler koşar (taşma, 44 px, konsol). Görüntü `…-<adres>-<ad>.png`; `--routes=` adresle
 * (adresin bütün durumları) ya da `adres#ad` ile seçer. Rapor sekmesi adreste değil cihazda saklanır
 * (`reports.key`): sekmeye basılır, aynı bağlamda sonraki ekranlar etkilenmesin diye durum adresinden sonra gelir.
 * `opts.settle: false`: durumdan sonra yüklemenin bitmesi beklenmez (açılış ekranı bilerek açık kalır); `opts.allow`:
 * durumun kendi kurduğu hatalar (bilerek düşürülen istek ve konsoldaki karşılığı) sorun sayılmaz
 */
const state = (path, name, act, opts = {}) => ({ path, name, act, ...opts });

/**
 * Adisyon › İşlemler › Müşteri ekranı: yansıtma açık ve "Kasa 2" seçili (ikinci kasanın kendi ekranı; sahibin onayı,
 * 14 Aralık 2026). Tercih cihazda kalır; tarama bağlamı kapanınca gider. Taramanın kasası yalnız kendini dinler, ağ adresi
 * yoktur: tabletin karekodu görünsün diye uydurma bir ağ adresi yanıtlanır, sonraki ekrana geçince bırakılır
 */
const musteriEkraniAdi = state('@s2', 'musteri-ekrani-adi', async (page) => {
  await page.route('**/api/ag/adres', (route) => route.fulfill({ json: { url: 'http://192.168.1.10:4000', degisim: null } }));
  await page.reload({ waitUntil: 'domcontentloaded' });
  page.once('framenavigated', () => void page.unrouteAll({ behavior: 'ignoreErrors' }));
  await page.getByRole('button', { name: 'İşlemler', exact: true }).click({ timeout: 5000 });
  await page.getByRole('dialog', { name: 'İşlemler' }).getByRole('button', { name: /^Müşteri ekranı/ }).click({ timeout: 5000 });
  const dialog = page.getByRole('dialog', { name: 'Müşteri ekranı', exact: true });
  await dialog.getByRole('switch').click({ timeout: 5000 });
  await dialog.getByRole('group', { name: 'Hangi müşteri ekranı' }).getByRole('button', { name: 'Kasa 2', exact: true }).click({ timeout: 5000 });
  await dialog.getByText('192.168.1.10:4000').and(dialog.getByText('?ekran=kasa-2')).waitFor({ timeout: 5000 });
});

/**
 * İşletmenin yüklediği logo (0.133.0; yüklemesi ve ölçüleri e2e/sitesiz.mjs'te). Taramanın kasasına yazılmaz: kasanın
 * yanıtına logo eklenir, sonraki ekrana geçince bırakılır
 */
const logolu = (path) =>
  state(path, 'logo', async (page) => {
    const kimlik = 'a1'.repeat(8);
    const gorsel = await ornekLogo(page, 'koyu');
    await page.route(/\/api\/public\/(display-config|board)$/, async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, json: { ...(await response.json()), isletmeLogosu: kimlik } });
    });
    await page.route(`**/api/public/display-image/${kimlik}`, (route) => route.fulfill({ contentType: 'image/png', body: gorsel }));
    await page.goto(new URL(path, page.url()).href, { waitUntil: 'domcontentloaded' });
    // En dar telefonda çağrı ekranının başlığında logo gizlidir (yerini ada bırakır)
    await page.locator('[data-isletme-logosu] img').first().waitFor({ state: 'attached', timeout: 8000 });
    page.once('framenavigated', () => void page.unrouteAll({ behavior: 'ignoreErrors' }));
  });

/**
 * Gün sonu penceresi (üç adım, 30 Kasım 2026): kapanış bildiriminin "Gün sonu al"ı gibi adresle açılır (/kasa?gunsonu=1);
 * açık adisyon varsa önce o listelenir, yoksa "Kasayı say" (kör kasada beklenen ve fark yok). Pencere açılınca parametre
 * silinir
 */
const dayCloseDialog = state('/kasa?gunsonu=1', 'pencere', (page) => page.getByRole('dialog', { name: /^Gün sonu · Z/ }).waitFor({ timeout: 8000 }));

/**
 * Gün sonu penceresinden gider (sahibin isteği, 28 Kasım 2026): "Harcama ekle" şeridin hareket penceresini gün sonu
 * penceresinin üstünde açar (kaydedilmez). Günün listesi dolu taransın diye sunucu başına bir kez uzun açıklamalı bir
 * harcama ve alıcılı bir teslim yazılır; pencere yeniden açılır. Kör kasada (kasiyer) ve rakam görende (patron)
 */
const dayCloseExpense = state('/kasa?gunsonu=1', 'harcama-ekle', async (page) => {
  const close = page.getByRole('dialog', { name: /^Gün sonu · Z/ });
  await close.waitFor({ timeout: 8000 });
  const wrote = await page.evaluate(async () => {
    const call = async (method, path, body) => {
      const res = await fetch(`/api${path}`, { method, headers: { authorization: `Bearer ${localStorage.getItem('asilpos.token')}`, 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
      if (!res.ok) throw new Error(`${method} ${path} → ${res.status}`);
      return res.json();
    };
    const desc = 'Market: buz, süt ve temizlik malzemesi (fiş 4471, akşam vardiyası)';
    if ((await call('GET', '/cash/day')).movements.some((m) => m.description === desc)) return false;
    await call('POST', '/cash/movements', { kind: 'harcama', amount: 18_750, description: desc });
    await call('POST', '/cash/movements', { kind: 'teslim', amount: 50_000, description: 'Akşam teslimi', recipientName: 'Banka' });
    return true;
  });
  // Taramanın açık adisyonları (masalar, tezgâh) gün sonunu ilk adımda tutar: "Harcama ekle" "Kasayı say" adımında. Açık
  // adisyon listesi bu durumda boş verilir (pencere ilk açılışta boş listeyle "Kasayı say"a geçer), sonra gerçeğine döner
  await page.route('**/api/cash/open-orders', (route) => route.fulfill({ json: { blind: true, orders: [] } }));
  try {
    await page.goto(new URL('/kasa?gunsonu=1', page.url()).href, { waitUntil: 'domcontentloaded' });
    await settle(page);
    await close.waitFor({ timeout: 8000 });
    await close.getByRole('heading', { name: 'Kasayı say', exact: true }).waitFor({ timeout: 8000 });
  } finally {
    await page.unroute('**/api/cash/open-orders');
  }
  await close.getByRole('button', { name: 'Harcama ekle', exact: true }).click({ timeout: 5000 });
  await page.getByRole('dialog', { name: 'Harcama' }).waitFor({ timeout: 5000 });
});

/**
 * Gün sonunda açık adisyonlar (sahibin isteği, 29 Kasım 2026): gün sonu penceresinin başındaki liste ve "Hepsini kapat"
 * onayı (kapatılmaz: Vazgeç'e basılmadan bırakılır). Taramanın masaları garsonun, tezgâhı kasiyerin: başka kişinin iki
 * dakikada dokunduğu adisyon "başka cihazda açık olabilir" diye toplu kapatmaya girmez. Onay her rolde açılsın diye
 * sunucu başına bir kez rolün kendi ürünlü tezgâh adisyonu yazılır (onay penceresinde biçim seçimi ve neden de
 * taransın). Kör kasada (kasiyer) tutarsız, rakam görende (patron) tutarlı
 */
const dayCloseBulk = state('/kasa?gunsonu=1', 'hepsini-kapat', async (page) => {
  const close = page.getByRole('dialog', { name: /^Gün sonu · Z/ });
  await close.waitFor({ timeout: 8000 });
  await close.getByRole('region', { name: /^Açık adisyonlar/ }).waitFor({ timeout: 8000 });
  const wrote = await page.evaluate(async () => {
    const call = async (method, path, body) => {
      const res = await fetch(`/api${path}`, { method, headers: { authorization: `Bearer ${localStorage.getItem('asilpos.token')}`, 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
      if (!res.ok) throw new Error(`${method} ${path} → ${res.status}`);
      return res.json();
    };
    const note = 'Uçtan uca: gün sonunda toplu kapatma';
    const me = await call('GET', '/auth/me');
    if ((await call('GET', '/orders')).some((o) => o.note === note && o.waiterId === me.id)) return false;
    const boot = await call('GET', '/bootstrap');
    const latte = boot.products.find((p) => p.name === 'Latte');
    const o = await call('POST', '/orders', { type: 'tezgah', note });
    await call('POST', `/orders/${o.id}/items`, { items: [{ productId: latte.id, size: 'M', qty: 2 }] });
    return true;
  });
  if (wrote) {
    await page.goto(new URL('/kasa?gunsonu=1', page.url()).href, { waitUntil: 'domcontentloaded' });
    await settle(page);
    await close.waitFor({ timeout: 8000 });
  }
  await close.getByRole('button', { name: /^Hepsini kapat/ }).click({ timeout: 8000 });
  await page.getByRole('dialog', { name: /açık adisyonu kapatmak istediğinize emin misiniz\?$/ }).waitFor({ timeout: 5000 });
});

/**
 * Müşteriler › Borcu olanlar: sunucu başına bir kez üç müşteriye açık hesaba satış yazılır (biri uzun adlı ve telefonlu,
 * tutarlar farklı), sekmeye basılır; liste en çok borçlu önce. Rakamı gören (patron) başlıkta toplam açık hesabı görür,
 * kör kasada (kasiyer, `kasa.rakam` yok) toplam satırı yok, borçlu sayısı ve satır bakiyeleri var
 */
const musteriBorclu = state('/musteriler', 'borcu-olanlar', async (page) => {
  const wrote = await page.evaluate(async () => {
    const call = async (method, path, body) => {
      const res = await fetch(`/api${path}`, { method, headers: { authorization: `Bearer ${localStorage.getItem('asilpos.token')}`, 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
      if (!res.ok) throw new Error(`${method} ${path} → ${res.status}`);
      return res.json();
    };
    if ((await call('GET', '/customers?borclu=1&limit=1')).ozet.sayi > 0) return false;
    const boot = await call('GET', '/bootstrap');
    const hesap = boot.paymentMethods.find((m) => m.kind === 'cari');
    const urun = (name) => boot.products.find((p) => p.name === name).id;
    for (const [name, phone, items] of [
      ['Abdurrahman Karamustafaoğulları Yıldırımbeyazıt', '0532 123 45 67', [{ productId: urun('Türk Kahvesi'), qty: 3 }]],
      ['Zeynep Kaya', null, [{ productId: urun('Latte'), size: 'M', qty: 4 }]],
      ['Ali Demir', '0505 765 43 21', [{ productId: urun('Espresso'), qty: 1 }]],
    ]) {
      const musteri = await call('POST', '/customers', { name, phone });
      const o = await call('POST', '/orders', { type: 'tezgah' });
      const dolu = await call('POST', `/orders/${o.id}/items`, { items });
      await call('POST', `/orders/${o.id}/payments`, { methodId: hesap.id, amount: dolu.total, customerId: musteri.id });
    }
    return true;
  });
  if (wrote) {
    await page.reload({ waitUntil: 'domcontentloaded' });
    await settle(page);
  }
  await page.getByRole('tab', { name: /^Borcu olanlar/ }).click({ timeout: 5000 });
  await page.getByRole('button', { name: /^Zeynep Kaya/ }).waitFor({ timeout: 8000 });
});

/**
 * Açık hesap tahsilatından sonra (Müşteriler): kartın üstünde alınan tutar, tür, kalan bakiye ve "Fiş yazdır"; Hesap
 * hareketleri kartında "Yazdır". Uzun adlı müşteriye gerektiğinde sekiz haneli açık hesap satışı yazılır (sunucu başına bir
 * kez); her taramada 1,00 tahsil edilir. Fiş kendiliğinden basılmaz (basılırsa yazıcı ucu ağ hatası bırakırdı)
 */
const musteriTahsilat = state('/musteriler', 'tahsilat-fisi', async (page) => {
  const ad = 'Hacı Abdurrahman Karamustafaoğulları Yıldırımbeyazıt';
  await page.evaluate(async (ad) => {
    const call = async (method, path, body) => {
      const res = await fetch(`/api${path}`, { method, headers: { authorization: `Bearer ${localStorage.getItem('asilpos.token')}`, 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
      if (!res.ok) throw new Error(`${method} ${path} → ${res.status}`);
      return res.json();
    };
    const [kayitli] = (await call('GET', `/customers?q=${encodeURIComponent(ad)}&limit=1`)).filter((c) => c.name === ad);
    if (kayitli && kayitli.balance >= 10_000) return;
    const boot = await call('GET', '/bootstrap');
    const hesap = boot.paymentMethods.find((m) => m.kind === 'cari');
    const musteri = kayitli ?? (await call('POST', '/customers', { name: ad, phone: '0532 765 43 21' }));
    const o = await call('POST', '/orders', { type: 'tezgah' });
    const dolu = await call('POST', `/orders/${o.id}/items`, { items: [{ productId: boot.products.find((p) => p.name === 'Türk Kahvesi').id, qty: 40 }] });
    await call('POST', `/orders/${o.id}/payments`, { methodId: hesap.id, amount: dolu.total, customerId: musteri.id });
  }, ad);
  await page.getByRole('searchbox', { name: 'Müşteri ara' }).fill(ad);
  await page.getByRole('button', { name: new RegExp(`^${ad}`) }).first().click({ timeout: 8000 });
  await page.getByRole('button', { name: 'Tahsilat al', exact: true }).click({ timeout: 8000 });
  const pencere = page.getByRole('dialog', { name: 'Açık hesap tahsilatı' });
  await pencere.getByRole('textbox', { name: /^Tutar/ }).fill('1');
  await pencere.getByRole('button', { name: /tahsil et$/ }).click();
  await pencere.waitFor({ state: 'hidden', timeout: 8000 });
  await page.getByRole('button', { name: 'Fiş yazdır', exact: true }).waitFor({ timeout: 8000 });
  await page.getByRole('button', { name: 'Hesap hareketlerini yazdır', exact: true }).waitFor({ timeout: 5000 });
});

/**
 * Kapanış saati hatırlatması (sağ altta "Gün sonu al" kartı): sunucuya dokunmadan bootstrap'ın kapanış saati 10 dakika
 * sonraya çekilir. Listenin sonunda: yönlendirme bağlamın kalanında da durur
 */
const closingReminder = state('/kasa', 'kapanis-hatirlatmasi', async (page) => {
  const hm = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Istanbul', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(Date.now() + 10 * 60_000);
  await page.route('**/api/bootstrap', async (route) => {
    const res = await route.fetch();
    const json = await res.json();
    json.settings.closingTime = hm;
    await route.fulfill({ response: res, json });
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.getByRole('status', { name: 'Kapanış hatırlatması' }).waitFor({ timeout: 8000 });
});

/**
 * Sayımsız kapanan günün sayımı Kasa'dan (KT1-PR2): sunucuya dokunmadan GET /cash/day gün sonu alınmış ve sayımsız
 * kapanmış gibi döner ("Bugünün gün sonu alındı" kartında "Sayımı şimdi gir"); düğmeyle kör kasiyerin sayım penceresi
 * açılır. Kaydı uçtan uca akış dener (flows.mjs)
 */
const countNow = state('/kasa', 'sayimi-simdi-gir', async (page) => {
  await page.route('**/api/cash/day', async (route) => {
    const res = await route.fetch();
    const json = await res.json();
    const day = { ...(json.day ?? json.closedToday), closedAt: Date.now() };
    await route.fulfill({ response: res, json: { day: null, summary: null, movements: [], shiftCounts: [], blind: json.blind, closedToday: { ...day, needsCount: true }, countDue: day, opening: null } });
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: 'Sayımı şimdi gir', exact: true }).click({ timeout: 8000 });
  await page.getByRole('dialog', { name: /^Sayımı gir · Z/ }).waitFor({ timeout: 5000 });
});

/**
 * Tezgâh satışında gönderilmemiş beş San Sebastian (₺290): bekleyen satır ve dört haneli Öde (₺1.500'ü aşar). Yalnız
 * cihazın sepeti değişir (localStorage), sunucuya bir şey gitmez
 */
const pending = state('@tz', 'bekleyen', async (page) => {
  await page.getByPlaceholder('Ürün ara').fill('San Sebastian', { timeout: 5000 });
  const card = page.getByRole('button', { name: /^San Sebastian/ }).first();
  for (let i = 0; i < 5; i++) await card.click({ timeout: 5000 });
});

/**
 * Son eklenenler (sahibin onayı, 14 Aralık 2026): bir ürün eklenir, arama kutusu boşaltılınca altında bu cihazda son
 * eklenen ürünlerin şeridi açılır (odak kutuda kalır). Kendi başına çalışır: bekleyen'den sonra aynı adisyona bir adet
 */
const sonEklenenler = state('@tz', 'son-eklenenler', async (page) => {
  const search = page.getByPlaceholder('Ürün ara');
  await search.fill('San Sebastian', { timeout: 5000 });
  await page.getByRole('button', { name: /^San Sebastian/ }).first().click({ timeout: 5000 });
  await search.fill('', { timeout: 5000 });
  await page.getByRole('region', { name: 'Son eklenenler' }).getByRole('button').first().waitFor({ timeout: 5000 });
});

/**
 * Kasa bilgisayarı modu kartı (Yönetim › Ayarlar ve yedek): yalnız Windows kurulumunda (bekçi) görünür. e2e sunucusu
 * bekçisiz: kartın verisi sayfada taklit edilir (sunucuya yazma gitmez); uygulandı, bekliyor, uygulanamadı ve kapalı
 * satırları, son açılış süresi ve otomatik oturum yönergesi birlikte taranır
 */
const OGE = (id, bolum, ad, aciklama, durum, neden = null) => ({ id, bolum, ad, aciklama, istenen: durum !== 'kapali', durum, neden, at: '2026-11-28T09:00:00.000+03:00' });
const KASA_BILGISAYARI_ORNEK = {
  destek: true,
  acik: true,
  yeniKurulum: Date.parse('2026-11-28T08:00:00+03:00'),
  degisti: Date.parse('2026-11-28T08:00:00+03:00'),
  sonAcilis: { ms: 4200, at: Date.parse('2026-11-28T09:00:00+03:00') },
  ogeler: [
    OGE('guc', 'makine', 'Güç planı: AsilPOS Kasa', 'Prizdeyken ekran, uyku, hazırda bekletme ve disk kapanmaz; USB uykuya geçmez, kapak kapanınca bir şey olmaz, uyanınca parola sorulmaz', 'uygulandi'),
    OGE('ag', 'makine', 'Ağ kartı uyumaz', 'Windows ağ kartını kapatıp tablet ve yazarkasa bağlantısını koparmaz', 'uygulanamadi', 'Ağ kartları bu ayarı desteklemiyor'),
    OGE('etkinSaatler', 'makine', 'Windows Update çalışma saatleri', 'Kafe açıkken güncelleme için yeniden başlatmaz', 'uygulandi'),
    OGE('kenarKaydirma', 'makine', 'Kenardan kaydırma kapalı', 'Dokunmatik ekranın kenarından kaydırınca Windows menüleri açılmaz', 'bekliyor'),
    OGE('kilitEkrani', 'makine', 'Kilit ekranı AsilPOS', 'Kilit ekranında AsilPOS görseli; Windows Home sürümünde ayarlanamayabilir', 'uygulanamadi', 'Windows Home (Core) kilit ekranı görselinin ayarlanmasını desteklemiyor'),
    OGE('duvarKagidi', 'kullanici', 'AsilPOS duvar kâğıdı', 'Masaüstünde AsilPOS simgesi ve şubenin adı', 'uygulandi'),
    OGE('ekranKoruyucu', 'kullanici', 'Ekran koruyucu kapalı', 'Kasa boşta beklerken ekran koruyucu açılmaz', 'uygulandi'),
    OGE('baslangicGecikmesi', 'kullanici', 'Açılışta bekleme yok', 'Oturum açılınca Windows başlangıç programlarını bekletmez', 'uygulandi'),
    OGE('bildirimler', 'kullanici', 'Windows bildirimleri kapalı', 'Köşedeki bildirimler kasanın önüne çıkmaz', 'kapali'),
    OGE('dokunmatikKlavye', 'kullanici', 'Dokunmatik klavye', 'Fiziksel klavye takılı değilken ekran klavyesi açılır', 'uygulandi'),
    // En uzun neden: görülen ses çıkışlarının adları sayılır (kart taşmamalı)
    OGE(
      'hoparlor',
      'kullanici',
      'Uyarı sesleri yalnız bu bilgisayarın hoparlöründen',
      'Yeni sipariş ve zil sesleri müşteri ekranından ya da kulaklıktan çıkmaz: Windows’un varsayılan ses çıkışı dakikada bir denetlenir, bilgisayarın kendi hoparlörüne alınır',
      'uygulanamadi',
      'Bu bilgisayarda kendi hoparlörü bulunamadı; görülen ses çıkışları: PHL 243V7 (NVIDIA High Definition Audio), Kulaklık (USB PnP Sound Device), Hoparlör (Bluetooth JBL Go 3)',
    ),
  ],
};
/**
 * Paket servis anahtarları Asil yönetim panelinden (29 Kasım 2026): e2e sunucusu panele bağlı değil, platforma da
 * gitmez; bağlantı sınamasının sonucu sayfada taklit edilir (sunucunun yanıtına yalnız `panel` eklenir, sunucuya yazma
 * gitmez). En uzun cümleler (Yemeksepeti'nde eksik bilgi, Trendyol Go'da reddedilen bilgi) dar ekranda taşmamalı;
 * "Panelden şimdi al" dokunmatikte 44 px olmalı
 */
const PANEL_ORNEK = () => {
  const at = Date.parse('2026-11-29T15:42:00+03:00');
  return { bagli: true, otomatik: true, platformlar: { trendyol: { mod: 'kapali', sonuc: 'yetki', at }, yemeksepeti: { mod: 'kapali', sonuc: 'eksik', at } } };
};
const platformPanelDurumu = state('/yonetim/platformlar', 'panel-durumu', async (page) => {
  await page.route('**/api/platforms', async (route) => {
    if (route.request().method() !== 'GET') return route.continue();
    const res = await route.fetch();
    await route.fulfill({ response: res, json: { ...(await res.json()), panel: PANEL_ORNEK() } });
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.locator('[data-panel-durum]').first().waitFor({ timeout: 8000 });
});
/**
 * Gün açılınca restoranı açma (10 Aralık 2026): e2e sunucusunda Trendyol Go anahtarı yok, kart Kapalı görünür. Canlı
 * platformun kartı sayfada taklit edilir (sunucunun yanıtında yalnız Trendyol Go'nun ayarı ve canlı durumu değişir,
 * sunucuya yazma gitmez): "Gün açılınca restoranı aç" anahtarı dokunmatikte 44 px olmalı, en uzun durum cümlesi
 * (açılamadı, birden çok restoran) dar ekranda taşmamalı
 */
const platformRestoranAcilisi = state('/yonetim/platformlar', 'restoran-acilisi', async (page) => {
  await page.route('**/api/platforms', async (route) => {
    if (route.request().method() !== 'GET') return route.continue();
    const res = await route.fetch();
    const json = await res.json();
    const at = Date.parse('2026-12-10T09:02:00+03:00');
    const settings = { ...json.settings, trendyol: { ...json.settings.trendyol, mode: 'canli', openWithDay: true } };
    const storeOpen = { state: 'hata', at, error: 'bu satıcıda 2 restoran var, hangisinin bu kasanın restoranı olduğu bilinmiyor' };
    const live = { ...json.live, trendyol: { ...json.live.trendyol, supported: true, configured: true, lastPollAt: at, lastError: null, canOpenStore: true, storeOpen } };
    await route.fulfill({ response: res, json: { ...json, settings, live } });
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
  const line = page.locator('[data-store-open]').first();
  await line.waitFor({ timeout: 8000 });
  await line.scrollIntoViewIfNeeded();
});
/**
 * Platformun reddettiği aşama ve "Yeniden dene" (docs/PAKET-PLATFORMLARI.md "Reddedilen aşamayı yeniden deneme"): e2e
 * sunucusunda platform bağlantısı yok, ret sayfada taklit edilir (sunucuya yazma gitmez, sonraki ekrana geçince bırakılır):
 * Siparişler'de açık ve adisyonu kapanmış paketin kartı, adisyon, Paket platformları'nın son 12 saati. Gerçek ret ve basış
 * e2e/paket-asama.mjs'te
 */
async function reddedilenAsama(page, orderId, orderNo) {
  const at = Date.now() - 25 * 60_000;
  const ret = (id, code, name, step) => ({
    id: `ret-${id}`,
    platform: 'trendyol',
    status: 'kabul',
    receivedAt: at,
    expiresAt: null,
    orderId: id,
    orderNo,
    decidedBy: 'Kasa',
    reason: '20 dk',
    unmatched: [],
    soldOut: [],
    payload: { platform: 'trendyol', externalId: id, code, placedAt: at, scheduledFor: null, courier: 'isletme', platformCollects: true, paymentLabel: 'Online kart', customer: { name, phone: null, address: null }, note: null, lines: [{ externalId: null, name: 'Latte', qty: 2, unitPrice: 25_000, modifiers: [], note: null }], subtotal: 50_000, restaurantDiscount: 0, platformDiscount: 0, customerTotal: 50_000 },
    lastError: `Trendyol Go: "${step === 'hazir' ? 'Hazır' : 'Teslim edildi'}" bildirilemedi (sipariş bu aşamaya geçirilemez: paket platformda henüz onaylanmadı)`,
    stage: { step, auto: false },
  });
  await page.route('**/api/platforms', async (route) => {
    if (route.request().method() !== 'GET') return route.continue();
    const res = await route.fetch();
    await route.fulfill({ response: res, json: { ...(await res.json()), orders: [ret(orderId, 'K7PM', 'Mert Kaya', 'hazir'), ret('kapanmis', 'E2LF', 'Elif Nur Yıldızoğlu Karahasanoğlu', 'teslim')] } });
  });
}
/** Taklit sonraki ekranda sürmez */
const reddiBirak = (page) => page.once('framenavigated', () => void page.unrouteAll({ behavior: 'ignoreErrors' }));
/** Açık tezgâh satışı platformun paketi gibi (yalnız sayfada): kartı ve adisyonu rozeti ve aşamasıyla çizilir */
const PLATFORM_PAKETI = { type: 'paket', platform: 'trendyol', platformCode: 'K7PM', deliveryStatus: 'hazir', deliveryName: 'Mert Kaya', deliveryAddress: 'Örnek Mahallesi Deneme Caddesi No 4 Daire 12' };
const reddedilenKartlar = state('/siparisler', 'reddedilen-asama', async (page) => {
  await page.route('**/api/orders?status=acik*', async (route) => {
    const res = await route.fetch();
    const list = await res.json();
    await route.fulfill({ response: res, json: [{ ...list.find((o) => o.type === 'tezgah'), id: 'reddedilen', no: 12, ...PLATFORM_PAKETI }, ...list] });
  });
  await reddedilenAsama(page, 'reddedilen', 12);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.getByRole('tab', { name: /^Paket ve gel-al/ }).click({ timeout: 8000 });
  await page.getByRole('button', { name: /^Yeniden dene · / }).nth(1).waitFor({ timeout: 8000 });
  reddiBirak(page);
});
const reddedilenAdisyon = state('@tz', 'reddedilen-asama', async (page) => {
  const id = new URL(page.url()).pathname.split('/').pop();
  await page.route(`**/api/orders/${id}`, async (route) => {
    if (route.request().method() !== 'GET') return route.continue();
    const res = await route.fetch();
    await route.fulfill({ response: res, json: { ...(await res.json()), ...PLATFORM_PAKETI } });
  });
  await reddedilenAsama(page, id, 12);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await settle(page);
  // Telefonda sepet açılmadan, ürünlerin üstünde (sepetteki yeri e2e/paket-asama.mjs'te)
  const button = page.getByRole('button', { name: /^Yeniden dene · / }).first();
  await button.waitFor({ timeout: 8000 });
  await button.scrollIntoViewIfNeeded();
  reddiBirak(page);
});
const reddedilenYonetim = state('/yonetim/platformlar', 'reddedilen-asama', async (page) => {
  await reddedilenAsama(page, 'reddedilen', 12);
  await page.reload({ waitUntil: 'domcontentloaded' });
  const button = page.getByRole('button', { name: /^Yeniden dene · / }).first();
  await button.waitFor({ timeout: 8000 });
  await button.scrollIntoViewIfNeeded();
  reddiBirak(page);
});
const baglantiPanelden = state('/yonetim/baglanti-bilgileri', 'panelden', async (page) => {
  await page.route('**/api/admin/baglanti', async (route) => {
    if (route.request().method() !== 'GET') return route.continue();
    const res = await route.fetch();
    const json = await res.json();
    const panel = PANEL_ORNEK();
    // Değerler panelden gelmiş gibi: kaynak satırı ve alanların "Panelden · tanımlı" yazısı
    for (const g of json.groups) if (g.id in panel.platformlar) g.fields = g.fields.map((f) => ({ ...f, set: true, value: null, source: 'panel' }));
    await route.fulfill({ response: res, json: { ...json, bulut: { ...json.bulut, panelAt: panel.platformlar.trendyol.at }, panel } });
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
  const button = page.locator('[data-panelden-al]').first();
  await button.waitFor({ timeout: 8000 });
  await button.scrollIntoViewIfNeeded();
});

/**
 * Yönetim › Mal girişi panele bağlı kasada, fatura kalemi uyarısıyla (docs/03-ENTEGRASYON.md §4.14): taramanın sunucusunda
 * panel yok, açılış verisi ve malzeme listesi sayfada taklit edilir. İki malzeme seçilir: ilkinin fatura kalemi o gün deftere
 * girdi (satırın altında uyarı), ikincisininki girmedi. Uyarı varken "Panele yaz" açık. Gerçek zincir (sahte panel, iki dil,
 * giriş) e2e/dil.mjs'te
 */
const MALZEME_ORNEK = {
  at: Date.now(),
  sube: 'marina',
  faturali: true,
  items: [
    { id: 57, name: 'Örnek Çekirdek (uzun adlı, 1 kg paket)', category: 'Kahve', units: [{ unit: 'KG', factor: 1000 }, { unit: 'gr', factor: 1 }] },
    { id: 12, name: 'Örnek Süt', category: 'Süt ürünleri', units: [{ unit: 'LT', factor: 1000 }, { unit: 'ml', factor: 1 }] },
  ],
  faturaUyarisi: { gun: '2026-12-27', malzemeler: [57] },
};
const malGirisiFaturaUyarisi = state('/yonetim/mal-girisi', 'fatura-uyarisi', async (page) => {
  const acilis = async (route) => {
    const res = await route.fetch();
    const json = await res.json();
    json.integrations = { ...json.integrations, lafmaliyetPush: true, deneme: false };
    await route.fulfill({ response: res, json });
  };
  await page.route('**/api/bootstrap', acilis);
  await page.route('**/api/sync/lafmaliyet/stok/malzemeler', (route) => route.fulfill({ json: MALZEME_ORNEK }));
  await page.route('**/api/sync/lafmaliyet/stok/girisler', (route) => route.fulfill({ json: { girisler: [] } }));
  try {
    await page.reload({ waitUntil: 'domcontentloaded' });
    await settle(page);
    for (const m of MALZEME_ORNEK.items) {
      await page.getByRole('searchbox', { name: 'Malzeme ara' }).fill(m.name.slice(0, 9), { timeout: 8000 });
      await page.getByRole('button', { name: new RegExp(`^${m.name.slice(0, 9)}`) }).click({ timeout: 5000 });
      await page.getByRole('spinbutton', { name: `${m.name} miktarı` }).or(page.getByRole('textbox', { name: `${m.name} miktarı` })).fill('2', { timeout: 5000 });
    }
    const uyari = page.getByText('Bu gün bu malzemenin fatura kalemi deftere girdi', { exact: true });
    await uyari.first().waitFor({ timeout: 5000 });
    if ((await uyari.count()) !== 1) throw new Error('uyarı yalnız fatura kalemi olan satırda olmalı');
    if (await page.getByRole('button', { name: 'Panele yaz', exact: true }).isDisabled()) throw new Error('uyarı "Panele yaz"ı kapattı');
    await uyari.scrollIntoViewIfNeeded();
  } finally {
    await page.unroute('**/api/bootstrap');
    await page.unroute('**/api/sync/lafmaliyet/stok/malzemeler');
    await page.unroute('**/api/sync/lafmaliyet/stok/girisler');
  }
});

/** Taklit edilen yanıtlar ekran ölçülürken de sürsün (canlı bağlantı kurulunca sorgular yenilenir); sonraki ekrana geçince bırakılır */
const gecinceBirak = (page) => page.once('framenavigated', () => void page.unrouteAll({ behavior: 'ignoreErrors' }));

/**
 * Yönetim › Mal girişi, bekleyen ve panelin reddettiği giriş Son girişler'deyken (docs/03-ENTEGRASYON.md §4.14): nedeni
 * satırında, "Şimdi dene" ile "Reddedilenleri gördüm" kartın başlığında yan yana (telefonda alt alta). Yanıtlar sayfada taklit
 * edilir (kasada panel bağlantısı yok)
 */
const malGirisiRetli = (name, sonra) =>
  state('/yonetim/mal-girisi', name, async (page) => {
    const satir = (anahtar, ek) => ({ anahtar, at: Date.now() - 3600_000, gun: '2026-12-27', kisi: 'Örnek Kişi', tedarikci: 'Örnek Tedarik', not: null, kalemler: [{ ad: 'Süt 1 LT', miktar: 12, birim: 'LT' }], hata: null, sonraki: null, yeniRet: false, ...ek });
    const bekleyen = satir('ornek-giris-anahtari-1', { durum: 'bekliyor', hata: 'Asil yönetim paneli zamanında yanıt vermedi; bekleyen kayıtlar kasada durur, panel açılınca kendiliğinden gider' });
    let red = satir('ornek-giris-anahtari-2', { durum: 'reddedildi', yeniRet: true, hata: 'Giriş günü sayımla kapatılan stok dönemine düşüyor: sayımdan önce gelen mal o sayımda zaten sayıldı, yeniden girmeyin. Mal sayımdan sonra geldiyse Asil yönetim panelinde Stok sayımı › Mal girişi’nden bugünün tarihiyle girin' });
    await page.route('**/api/bootstrap', async (route) => {
      const res = await route.fetch();
      const json = await res.json();
      json.integrations = { ...json.integrations, lafmaliyetPush: true, deneme: false };
      await route.fulfill({ response: res, json });
    });
    await page.route('**/api/sync/lafmaliyet/stok/malzemeler', (route) => route.fulfill({ json: MALZEME_ORNEK }));
    await page.route('**/api/sync/lafmaliyet/stok/girisler', (route) => route.fulfill({ json: { girisler: [bekleyen, red] } }));
    await page.route('**/api/sync/lafmaliyet/stok/girisler/goruldu', (route) => {
      const { anahtarlar } = route.request().postDataJSON();
      if (anahtarlar.join() !== red.anahtar) return route.abort();
      red = { ...red, yeniRet: false };
      return route.fulfill({ json: { girisler: [bekleyen, red] } });
    });
    try {
      await page.reload({ waitUntil: 'domcontentloaded' });
      await settle(page);
      await page.getByRole('button', { name: 'Şimdi dene', exact: true }).waitFor({ timeout: 8000 });
      const gordum = page.getByRole('button', { name: 'Reddedilenleri gördüm', exact: true });
      await gordum.waitFor({ timeout: 5000 });
      await sonra(page, gordum);
    } finally {
      gecinceBirak(page);
    }
  });
const malGirisiReddedilen = malGirisiRetli('reddedilen', (page, gordum) => gordum.scrollIntoViewIfNeeded());
/** "Reddedilenleri gördüm" denince düğme kalkar (Genel bakış'taki uyarı kapanır); giriş ve nedeni listede kalır */
const malGirisiGoruldu = malGirisiRetli('reddedilen-goruldu', async (page, gordum) => {
  await gordum.click({ timeout: 5000 });
  await gordum.waitFor({ state: 'detached', timeout: 5000 });
  const neden = page.getByText('yeniden girmeyin', { exact: false }).first();
  await neden.waitFor({ timeout: 5000 });
  await neden.scrollIntoViewIfNeeded();
});

/**
 * Yönetim › Genel bakış, Asil yönetim paneli yanıt veremezken (docs/03-ENTEGRASYON.md §4.2a): bekleyen gün sonları ve mal
 * girişleri "İnternet" satırında, panelin reddettiği mal girişi "Dikkat"te. Durum yanıtı sayfada taklit edilir
 */
const genelBekleyen = state('/yonetim/genel', 'bekleyen', async (page) => {
  await page.route('**/api/sync/status', async (route) => {
    const res = await route.fetch();
    const json = await res.json();
    const pending = { lafmaliyet: 3, mal: 2, malRed: 1, site: 0, cloud: 0, reports: 0, total: 5 };
    await route.fulfill({ response: res, json: { ...json, internet: { ...json.internet, state: 'var', configured: true, lastOkAt: Date.now(), pending } } });
  });
  try {
    await page.reload({ waitUntil: 'domcontentloaded' });
    await settle(page);
    await page.getByText('Asil paneli 3 gün · mal girişi 2', { exact: true }).first().waitFor({ timeout: 8000 });
    const red = page.getByText('Asil yönetim panelinin kabul etmediği mal girişi: 1', { exact: true }).first();
    await red.waitFor({ timeout: 5000 });
    await red.scrollIntoViewIfNeeded();
  } finally {
    gecinceBirak(page);
  }
});

const kasaBilgisayari = state('/yonetim/ayarlar', 'kasa-bilgisayari', async (page) => {
  await page.route('**/api/admin/kasa-bilgisayari', (route) => (route.request().method() === 'GET' ? route.fulfill({ json: KASA_BILGISAYARI_ORNEK }) : route.abort()));
  await page.reload({ waitUntil: 'domcontentloaded' });
  const baslik = page.getByRole('heading', { name: 'Kasa bilgisayarı modu', exact: true });
  await baslik.waitFor({ timeout: 8000 });
  await baslik.scrollIntoViewIfNeeded();
});

/**
 * Yazarkasa POS › Kurulumu yap'ın sonucu, Fiş yazıcısı adımıyla (28 Kasım 2026): e2e sunucusu Windows'ta değil, kurulum
 * koşmaz; Token kablolu kartının son koşusu ve kasa programının bildirdiği yazıcılar sayfada taklit edilir (sunucuya
 * yazma gitmez). İki yazıcı var, hiçbiri seçilmedi: adım uyarı simgeli, altında "Deneme fişi yazdır", "Yazıcıyı seç" ve
 * listenin ne zaman yenilendiği
 */
const KURULUM_ADIMLARI = [
  ['vc', 'Visual C++ çalışma kitaplığı', 'atlandi', null],
  ['dll', 'Token kütüphanesi', 'atlandi', null],
  ['kopru', 'Token köprüsü', 'tamam', 'Çalışıyor'],
  ['cihaz', 'Cihaz kabloyla bağlı', 'tamam', '300TR · AT00012345'],
  ['ayar', 'Kısımlar, yemek kartları ve bağlantı', 'tamam', 'Ayarlar zaten uygun'],
  ['yazici', 'Fiş yazıcısı', 'uyari', 'Bilgisayarda 2 yazıcı var ve fişin çıkacağı seçilmedi: “Yazıcıyı seç”e basın'],
].map(([key, label, status, detail]) => ({ key, label, status, detail }));
const yazarkasaKurulum = state('/yonetim/yazarkasa', 'kurulum-yazici', async (page) => {
  const at = Date.parse('2026-11-28T09:00:00+03:00');
  await page.route('**/api/okc/status', async (route) => {
    const res = await route.fetch();
    const json = await res.json();
    json.tokenKablo = { ...json.tokenKablo, setup: { device: 'tokenkablo', running: false, ok: true, startedAt: at, finishedAt: at + 4000, steps: KURULUM_ADIMLARI } };
    await route.fulfill({ response: res, json });
  });
  const yazici = (name, port) => ({ name, port, driver: null, isDefault: false, offline: false });
  await page.route('**/api/admin/yazici', (route) =>
    route.request().method() === 'GET'
      ? route.fulfill({ json: { reportedAt: at, printers: [yazici('HP LaserJet Pro M404', 'USB001'), yazici('Canon Ofis', '192.168.1.40'), yazici('Microsoft Print to PDF', 'PORTPROMPT:')], chosen: null, effective: null, auto: false } })
      : route.abort(),
  );
  await page.reload({ waitUntil: 'domcontentloaded' });
  const deneme = page.getByRole('button', { name: 'Deneme fişi yazdır', exact: true });
  await deneme.waitFor({ timeout: 8000 });
  await page.getByRole('link', { name: 'Yazıcıyı seç', exact: true }).waitFor({ timeout: 5000 });
  await deneme.scrollIntoViewIfNeeded();
});

/**
 * KDV oranı → cihazdaki kısım kartı, Token kablolu ve cihazda %20 kısmı yokken (Tuzla, 29 Kasım 2026): cihazın
 * kısımları, menünün oranları ve uyarı; "Cihazdan yeniden oku" ile "Kurulumu yap" kartın dibinde. Durum taklit edilir
 * (cihaz yok), sunucuda bir şey değişmez
 */
const yazarkasaKisim = state('/yonetim/yazarkasa', 'kdv-kisim', async (page) => {
  const at = Date.parse('2026-11-29T09:00:00+03:00');
  await page.route('**/api/okc/status', async (route) => {
    const res = await route.fetch();
    const json = await res.json();
    const sections = [
      { sectionNo: 1, name: 'GIDA', taxPercent: 1000, rate: 10 },
      { sectionNo: 4, name: 'SU', taxPercent: 100, rate: 1 },
    ];
    const issue = {
      rate: 20,
      products: 3,
      sample: ['Karaoke kişi başı', 'Etkinlik ücreti', 'Karaoke odası'],
      service: false,
      section: null,
      sectionName: null,
      state: 'cihazda_yok',
      message: "Cihazda %20 KDV'li kısım yok: 3 ürün (Karaoke kişi başı, Etkinlik ücreti, Karaoke odası) yazarkasaya gönderilemez. Token yetkili servisine %20 KDV'li kısım tanımlatın; tanımlanınca kasa kendiliğinden eşler (o zamana dek bu hesapları AsilPOS’ta alıp fişi cihazdan elle kesin)",
    };
    json.provider = 'tokenkablo';
    json.mode = 'anlik';
    json.sectionMap = { 1: 4, 10: 1 };
    json.tokenKablo = { ...json.tokenKablo, phase: 'bagli', message: null, fiscalId: 'AT00012345', model: '300TR', sections, paymentApps: [67, 1002], connectedAt: at, setup: null, held: null };
    json.kisim = {
      provider: 'tokenkablo',
      source: 'kablo',
      readAt: at,
      sections,
      rates: [{ rate: 10, products: 40, sample: ['Türk Kahvesi', 'Latte', 'Çay'], service: true, section: 1, sectionName: 'GIDA', state: 'tamam', message: null }, issue],
      issues: [issue],
    };
    await route.fulfill({ response: res, json });
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
  const oku = page.getByRole('button', { name: 'Cihazdan yeniden oku', exact: true });
  await oku.waitFor({ timeout: 8000 });
  await page.getByText("Cihazda %20 KDV'li kısım yok", { exact: false }).first().waitFor({ timeout: 5000 });
  await oku.scrollIntoViewIfNeeded();
});

/** Eşleştirilmiş Pavo, ulaşılamıyor; `arama` kasanın onu ağda aramasının sonucu. Durum taklit edilir (gerçek cihaz yok) */
async function pavoUlasilamiyor(page, arama) {
  const at = Date.parse('2026-12-27T09:00:00+03:00');
  await page.route('**/api/okc/status', async (route) => {
    const res = await route.fetch();
    const json = await res.json();
    json.provider = 'pavo';
    json.mode = 'anlik';
    json.lastError = { at, message: 'Cihaza ulaşılamadı: 10 sn içinde bağlantı kurulamadı (cihaz açık ve aynı ağda mı, IP adresi değişmiş olabilir)' };
    json.pavo = {
      ...json.pavo,
      configured: true,
      source: 'panel',
      url: 'https://192.168.1.50:4567',
      serial: 'PAV860000001',
      paired: true,
      certificate: 'AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99',
      arama: { suruyor: false, at, sonrakiAt: at + 120_000, eski: 'https://192.168.1.50:4567', yeni: null, adaylar: [], ...arama },
    };
    await route.fulfill({ response: res, json });
  });
}

/**
 * Pavo'nun adresi değişmiş ve kasa hangisinin o olduğundan emin olamamış ("Bu adresi kullan"), cihazda sonucu beklenen iki
 * hesap var (biri uzun adlı, biri adisyonu kapanmış): satırların düğmeleri dar ekranda alta iner
 */
const yazarkasaPavoArama = state('/yonetim/yazarkasa', 'pavo-arama', async (page) => {
  const at = Date.parse('2026-12-27T09:00:00+03:00');
  await pavoUlasilamiyor(page, {
    sonuc: 'secim',
    adaylar: [
      { url: 'https://192.168.1.63:4567', ok: true, message: 'Pong', sertifika: 'ayni' },
      { url: 'https://192.168.1.71:4568', ok: false, message: null, sertifika: 'baska' },
    ],
  });
  await page.route('**/api/okc/bekleyenler', (route) =>
    route.fulfill({
      json: [
        { id: 'b1', orderId: 'x1', no: 41, type: 'paket', label: 'Paket · Ayşegül Karamanoğlu Yıldırımtürk', amount: 184250, createdAt: at, acik: true },
        { id: 'b2', orderId: 'x2', no: 38, type: 'tezgah', label: 'Tezgâh', amount: 13000, createdAt: at - 3600_000, acik: false },
      ],
    }),
  );
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.getByRole('heading', { name: 'Cihazda sonucu beklenen hesaplar', exact: true }).waitFor({ timeout: 8000 });
  const kullan = page.getByRole('button', { name: 'Bu adresi kullan', exact: true });
  await kullan.first().waitFor({ timeout: 5000 });
  if ((await kullan.count()) !== 2) throw new Error('bulunan iki adresin ikisinde de "Bu adresi kullan" olmalı');
  await page.getByRole('button', { name: /^Sepeti iptal et: #41/ }).scrollIntoViewIfNeeded();
});

/** Pavo'nun adresinde başka sertifika var (cihaz sıfırlanmış): kart "Eşleştirildi" demez, yeniden eşleştirme düğmesi görünür */
const yazarkasaPavoSertifika = state('/yonetim/yazarkasa', 'pavo-sertifika', async (page) => {
  await pavoUlasilamiyor(page, { sonuc: 'sertifika' });
  await page.reload({ waitUntil: 'domcontentloaded' });
  const yeniden = page.getByRole('button', { name: 'Yeniden eşleştir', exact: true });
  await yeniden.first().waitFor({ timeout: 8000 });
  await page.getByText('Yeniden eşleştirin', { exact: true }).first().waitFor({ timeout: 5000 });
  await yeniden.first().scrollIntoViewIfNeeded();
});

/** Pavo bir satışı reddetmiş: "Cihazın son yanıtları"nda yanıtın tamamı (uzun alan adlarıyla) ve kopyalama düğmesi */
const yazarkasaPavoYanit = state('/yonetim/yazarkasa', 'pavo-yanit', async (page) => {
  const at = Date.parse('2026-12-29T09:12:00+03:00');
  const yanit = JSON.stringify(
    { HasError: true, ErrorCode: '224', Message: 'NACE faaliyet kodunuza göre %10.0 KDV ile satış yapamazsınız.', Errors: [{ PropertyName: 'Sale.AddedSaleItems[0].UzunBirAlanAdiKiSatiraSigmasinVeKirilsin', ErrorMessage: 'Alan zorunlu' }], Data: null },
    null,
    2,
  );
  await page.route('**/api/okc/status', async (route) => {
    const res = await route.fetch();
    const json = await res.json();
    json.provider = 'pavo';
    json.pavo = {
      ...json.pavo,
      configured: true,
      source: 'panel',
      url: 'https://192.168.1.50:4567',
      serial: 'PAV860000001',
      paired: true,
      exchanges: [
        { at, path: '/CompleteSale', ok: false, errorCode: '224', message: 'NACE faaliyet kodunuza göre %10.0 KDV ile satış yapamazsınız.', dataKeys: [], yanit },
        { at: at - 60_000, path: '/PaymentMediators', ok: true, errorCode: null, message: null, dataKeys: ['Mediators'] },
      ],
    };
    await route.fulfill({ response: res, json });
  });
  const denenen = ['/TaxGroups', '/GetTaxGroups', '/TaxGroupList'].map((y) => `${y}: Cihazdan tanınmayan yanıt (HTTP 404)`).join('\n');
  await page.route('**/api/okc/pavo/kdv-gruplari', (route) => route.fulfill({ json: { at, yol: null, yanit: denenen } }));
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: 'KDV gruplarını cihazdan oku', exact: true }).click({ timeout: 8000 });
  await page.getByText('Cihaz bu isteği tanımadı', { exact: false }).waitFor({ timeout: 5000 });
  await page.getByText('Cihazın son yanıtları', { exact: true }).click({ timeout: 8000 });
  const kopyala = page.getByRole('button', { name: 'Yanıtı kopyala', exact: true });
  await kopyala.last().waitFor({ timeout: 5000 });
  if ((await kopyala.count()) !== 2) throw new Error('KDV gruplarının ve yalnız reddedilen satışın kopyalama düğmesi olmalı');
  await kopyala.last().scrollIntoViewIfNeeded();
});

/** Pavo %10 KDV'yi reddediyor (kod 224; docs/04-YAZARKASA.md §8.7): yönetim kartı, Genel bakış'ın Dikkat satırı */
const PAVO_KDV_RET = {
  oran: 10,
  suruyor: true,
  ilkRet: Date.parse('2026-12-29T09:12:00+03:00'),
  sonRet: Date.parse('2026-12-29T11:40:00+03:00'),
  sonBasarili: Date.parse('2026-12-28T22:41:00+03:00'),
  gecenOranlar: [20],
  cihazMesaji: 'NACE faaliyet kodunuza göre %10.0 KDV ile satış yapamazsınız. (kod 224)',
  urunSayisi: 42,
  cevrilen: [{ id: 'x1', name: 'Filtre Kahve (Kolombiya, büyük boy)', kdvRate: 20 }],
};
const kdvRetOkc = (okc) => ({ ...okc, provider: 'pavo', kdvRet: [PAVO_KDV_RET], lastError: { message: PAVO_KDV_RET.cihazMesaji, at: PAVO_KDV_RET.sonRet } });
const yazarkasaPavoKdvRet = state('/yonetim/yazarkasa', 'pavo-kdv-ret', async (page) => {
  await page.route('**/api/okc/status', async (route) => {
    const res = await route.fetch();
    const json = kdvRetOkc(await res.json());
    json.pavo = { ...json.pavo, configured: true, source: 'panel', url: 'https://192.168.1.50:4567', serial: 'PAV860000001', paired: true };
    await route.fulfill({ response: res, json });
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.getByRole('heading', { name: 'Pavo %10 KDV’li satışı reddetti', exact: true }).waitFor({ timeout: 8000 });
  if (await page.getByText('Son hata', { exact: false }).count()) throw new Error('süren ret "Son hata" olarak ikinci kez yazılmamalı');
});
const genelPavoKdvRet = state('/yonetim/genel', 'pavo-kdv-ret', async (page) => {
  await page.route('**/api/sync/status', async (route) => {
    const res = await route.fetch();
    const json = await res.json();
    await route.fulfill({ response: res, json: { ...json, okc: kdvRetOkc(json.okc) } });
  });
  try {
    await page.reload({ waitUntil: 'domcontentloaded' });
    await settle(page);
    const satir = page.getByText('Pavo %10 KDV’li satışı reddetti', { exact: true }).first();
    await satir.waitFor({ timeout: 8000 });
    await satir.scrollIntoViewIfNeeded();
  } finally {
    gecinceBirak(page);
  }
});

/** Telefonda adisyon ürünlerle açılır; hesap ve Öde şeridi alttaki sepet çubuğundan (tablet ve bilgisayarda yan yana) */
const checkTab = async (page) => {
  const bar = page.getByRole('button', { name: /^Sepet: / });
  if (await bar.isVisible()) await bar.click({ timeout: 5000 });
};

/**
 * Masa adisyonunun (@s2, hesap istendi) ödeme penceresi ve İşlemler'in pencereleri: yalnız açılır, hiçbir şey
 * onaylanmaz; sunucuda bir şey değişmez. Taranmayanlar: bölünmüş hesapta Paylaş ve yazarkasada bekleyen sepet
 * (seed.s2'yi değiştirir, flows.mjs onu sonra açar), yarı self Masa no (bütün tarama için başka servis modu ister)
 */
const checkDialogs = [
  // Pavo satışı reddetti (kod 224): kasiyerin cümlesi, altında ayrı satırda cihazın kendi sözü
  state(
    '@s2',
    'odeme-pavo-ret',
    async (page) => {
      await page.route('**/api/bootstrap', async (route) => {
        const res = await route.fetch();
        const json = await res.json();
        json.integrations = { ...json.integrations, okc: { ...json.integrations.okc, provider: 'pavo', mode: 'anlik', auto: true } };
        await route.fulfill({ response: res, json });
      });
      await page.route('**/api/okc/orders/*/send', (route) => route.fulfill({ status: 502, json: { error: `Pavo bu satışı reddetti; yöneticiye haber verin. Fiş kesilmedi, para çekilmedi. Cihazın yanıtı: ${PAVO_KDV_RET.cihazMesaji}`, code: 'okc_failed' } }));
      await page.reload({ waitUntil: 'domcontentloaded' });
      await settle(page);
      await checkTab(page);
      await page.getByRole('button', { name: /^Öde · / }).first().click({ timeout: 5000 });
      const dialog = page.getByRole('dialog', { name: /^Ödeme · / });
      await dialog.waitFor({ timeout: 5000 });
      await dialog.getByRole('button', { name: 'Kredi kartı', exact: true }).click({ timeout: 5000 });
      await dialog.getByRole('button', { name: /₺.* al$/ }).last().click({ timeout: 5000 });
      await dialog.getByText(`Cihazın yanıtı: ${PAVO_KDV_RET.cihazMesaji}`, { exact: true }).waitFor({ timeout: 5000 });
    },
    { allow: /\b502\b/ },
  ),
  ...[
    ['odeme', null],
    ['odeme-nakit', 'Nakit'],
    ['odeme-kalem', 'Kalem seç'],
    ['odeme-paylas', 'Paylaş'],
  ].map(([name, button]) =>
    state('@s2', name, async (page) => {
      await checkTab(page);
      await page.getByRole('button', { name: /^Öde · / }).first().click({ timeout: 5000 });
      const dialog = page.getByRole('dialog', { name: /^Ödeme · / });
      await dialog.waitFor({ timeout: 5000 });
      if (button) await dialog.getByRole('button', { name: button, exact: true }).click({ timeout: 5000 });
    }),
  ),
  ...[
    ['islem-tasi', /^Masa taşı/, 'Masa taşı / birleştir'],
    ['islem-bol', /^Hesabı böl/, 'Hesabı böl / kalem taşı'],
    ['islem-indirim', /^Adisyon indirimi/, 'Adisyon indirimi'],
    ['islem-kisi', /^Kişi sayısı/, 'Kişi sayısı'],
    ['islem-musteri', /^Müşteri ekle/, 'Müşteri'],
    // Ödenmez kişi seçicisi (personel ve müşteriler, neden): yalnız açılır
    ['islem-odenmez', /^Ödenmez kapat/, 'Ödenmez kapat · kimin adına?'],
  ].map(([name, item, title]) =>
    state('@s2', name, async (page) => {
      await page.getByRole('button', { name: 'İşlemler', exact: true }).click({ timeout: 5000 });
      await page.getByRole('dialog', { name: 'İşlemler' }).getByRole('button', { name: item }).click({ timeout: 5000 });
      await page.getByRole('dialog', { name: title, exact: true }).waitFor({ timeout: 5000 });
    }),
  ),
];

/**
 * Satış ekranında ürün kartına uzun basınca Tükendi / Satışa aç penceresi (sahibin onayı, 14 Aralık 2026): yalnız açılır,
 * yazılmaz. Kasiyerin "Tükenen ürünler" yetkisi var
 */
const urunUzunBas = state('@s2', 'urun-uzun-bas', async (page) => {
  const tile = page.locator('[data-product-tile]').first();
  await tile.waitFor({ timeout: 5000 });
  const box = await tile.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + Math.min(24, box.height / 2));
  await page.mouse.down();
  await page.waitForTimeout(800);
  await page.mouse.up();
  await page.getByRole('dialog').getByRole('button', { name: /^(Tükendi işaretle|Satışa aç)$/ }).waitFor({ timeout: 5000 });
});

/**
 * Bar ekranı açık temada (cihaz tercihi: cam önündeki tablet); telefon ve tablette Diğer penceresi açık (56 px
 * satırlar). Tercih tarayıcı bağlamında kalır: listede /mutfak'ın son durumu
 */
const barLight = state('/mutfak', 'acik-tema', async (page) => {
  await page.evaluate(() => localStorage.setItem('asilpos.pref.kds.tema', JSON.stringify('acik')));
  await page.reload({ waitUntil: 'domcontentloaded' });
  await settle(page);
  const more = page.getByRole('button', { name: 'Diğer', exact: true });
  if (await more.isVisible()) {
    await more.click({ timeout: 5000 });
    await page.getByRole('dialog', { name: 'Bar ekranı' }).waitFor({ timeout: 5000 });
  }
});

/**
 * Kasa açılışı (docs/03-ENTEGRASYON.md §4d): yeni kasada "Denemeyi bitir"in asıl yönetici girişi, şube seçimi (seçilebilir
 * iki şube ve kurulu, gri Marina), bağlanmış şubeyle PIN adımı (başlıkta şube, ilk personel) ve internet yokken sonraya
 * bırakılmış doğrulamanın şeridi ile giriş penceresi. Sunucuya dokunulmaz, panele gidilmez: açılış durumu ve açık gün
 * sayfada değiştirilir. Listenin sonunda: yönlendirmeler bağlamın kalanında durur
 */
const acilisDurum = (adim, extra = {}) => ({ gerekli: true, adim, adres: 'https://ladmin.laffogato.net', ertelenebilir: false, agHatasi: null, kisi: null, subeler: null, sube: null, yenidenBasliyor: false, canli: false, ...extra });
const acilisSube = (id, ad, kurulu = false) => ({ id, ad, durum: kurulu ? 'kurulu' : 'bos', sonGun: kurulu ? '2026-11-27' : null, buKasa: false, secilebilir: !kurulu, neden: kurulu ? 'Kurulu: değiştirmek için Yönetim konsolu' : null });
const acilisState = (name, durum, title) =>
  state('/yonetim/ayarlar', name, async (page) => {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await page.route('**/api/admin/deneme', async (route) => {
      const res = await route.fetch();
      await route.fulfill({ response: res, json: { ...(await res.json()), dayOpen: false } });
    });
    await page.route('**/api/admin/acilis', (route) => route.fulfill({ json: durum }));
    await page.reload({ waitUntil: 'domcontentloaded' });
    await settle(page);
    await page.getByRole('note').getByRole('button', { name: 'Denemeyi bitir', exact: true }).click({ timeout: 5000 });
    await page.getByRole('dialog', { name: title }).waitFor({ timeout: 8000 });
  });
const acilisStates = [
  acilisState('acilis-giris', acilisDurum('giris'), 'Asıl yönetici girişi'),
  acilisState('acilis-sube', acilisDurum('sube', { kisi: 'Okan', subeler: [acilisSube('tuzla', 'Tuzla'), acilisSube('kadikoy', 'Kadıköy'), acilisSube('marina', 'Marina', true)] }), 'Hangi şube açılacak'),
  acilisState(
    'acilis-hazir',
    acilisDurum('hazir', {
      kisi: 'Okan',
      sube: { id: 'tuzla', ad: 'Tuzla' },
      ilkPersonel: [
        { rol: 'patron', ad: 'Ayşe Kaya' },
        { rol: 'mudur', ad: 'Mehmet Demir' },
        { rol: 'kasiyer', ad: 'Zeynep Ak' },
      ],
    }),
    'Gerçek kullanıma başla · Tuzla',
  ),
  state('/yonetim/ayarlar', 'acilis-serit', async (page) => {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await page.route('**/api/bootstrap', async (route) => {
      const res = await route.fetch();
      const json = await res.json();
      json.integrations = { ...json.integrations, deneme: false, acilisBekliyor: true };
      await route.fulfill({ response: res, json });
    });
    await page.route('**/api/admin/acilis', (route) => route.fulfill({ json: acilisDurum('bekliyor', { canli: true }) }));
    await page.reload({ waitUntil: 'domcontentloaded' });
    await settle(page);
    await page.getByRole('note').getByRole('button', { name: 'Bağla', exact: true }).click({ timeout: 5000 });
    await page.getByRole('dialog', { name: 'Asıl yönetici girişi' }).waitFor({ timeout: 8000 });
  }),
];

/**
 * Açılış ekranı (DESIGN.md §3 "Açılış ekranı"): açılış verisi beklenirken ("Menü ve masalar alınıyor"), sunucuya
 * bağlanılamayınca (React'teki eşi, Yeniden dene), program dosyası yüklenemeyince (index.html'in kendi hata hâli) ve
 * yavaş bağlantıda (8 sn'de "Bağlantı yavaş, bekleniyor", 20 sn'de Yeniden dene; saat sahte, beklenmez). İstekler
 * sayfada bekletilir ya da düşürülür, sunucuya dokunulmaz. Listenin sonunda: sahte saat bağlamın kalanında durur
 */
const acilisHazirla = async (page, kur) => {
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await kur?.();
  await page.reload({ waitUntil: 'domcontentloaded' });
};
// Açılış verisi bir kez hiç yanıtlanmaz: açılış ekranı o aşamada kalır. Her yakalama sayılı (`times`): sonraki durumun
// ilk açılışına sızmaz
const acilisVeriBekler = (page) => page.route('**/api/bootstrap', () => {}, { times: 1 });
// Denetimler açılış ekranı tam görününce: içerik 140 ms sonra belirir (giriş hareketi bitmeden yazı saydam sayılır)
const acilisGorunur = (page, sel) =>
  page.waitForFunction((s) => {
    const el = document.querySelector(s);
    return !!el && [el, ...el.querySelectorAll('.acilis-marka, .acilis-ad, .acilis-alt')].every((e) => getComputedStyle(e).opacity === '1');
  }, sel, { timeout: 5000 });
const acilisEkrani = [
  state(
    '/masalar',
    'acilis',
    async (page) => {
      await acilisHazirla(page, () => acilisVeriBekler(page));
      await page.locator('#acilis[data-asama="veri"]').waitFor({ timeout: 8000 });
      await acilisGorunur(page, '#acilis');
    },
    { settle: false },
  ),
  state(
    '/masalar',
    'acilis-hata',
    async (page) => {
      // İlk istek ve sorgunun tek yeniden denemesi
      await acilisHazirla(page, () => page.route('**/api/bootstrap', (route) => route.fulfill({ status: 503, json: { error: 'Sunucu yanıt vermiyor' } }), { times: 2 }));
      await page.getByRole('alert').filter({ hasText: 'Kasa programında bir sorun oldu' }).waitFor({ timeout: 8000 });
      await acilisGorunur(page, '.acilis--sayfa');
    },
    { allow: /\b503\b/ },
  ),
  state(
    '/masalar',
    'acilis-yuklenemedi',
    async (page) => {
      await acilisHazirla(page, () => page.route('**/assets/index-*.js', (route) => route.abort(), { times: 1 }));
      await page.locator('#acilis[data-durum="hata"]').getByRole('alert').filter({ hasText: 'AsilPOS açılamadı' }).waitFor({ timeout: 8000 });
      await acilisGorunur(page, '#acilis');
    },
    { settle: false, allow: /ERR_FAILED/ },
  ),
  state(
    '/masalar',
    'acilis-yavas',
    async (page) => {
      await page.clock.install();
      await acilisHazirla(page, () => acilisVeriBekler(page));
      await page.locator('#acilis[data-asama="veri"]').waitFor({ timeout: 8000 });
      await page.clock.runFor(21_000);
      await page.locator('#acilis[data-yavas="2"]').waitFor({ timeout: 5000 });
      await page.clock.runFor(1000);
      await acilisGorunur(page, '#acilis');
      // Yavaş satırı saydamlıkla gelir (0,4 sn; hareket azaltmada hemen)
      await page.waitForFunction(() => getComputedStyle(document.querySelector('#acilis .acilis-yavas')).opacity === '1', null, { timeout: 5000 });
    },
    { settle: false },
  ),
];

/**
 * Patron paneli gece yarısından sonra, gün açıkken (17 Aralık 2026 gecesi bulundu): şimdiki saat grafiğin en sağdaki
 * çubuğudur, "bu saat" çipi ve saat hapı sağ kenardadır. Telefonda çip grafiğin sağından taşıyor, sayfa yana kayıyordu.
 * Taramanın saatinden bağımsız olsun diye patron özeti yolda gecenin 02:55'ine çevrilir: açık iş gününün ertesi
 * takvim günü (İstanbul UTC+3, iş günü 05:00'te başlar), satış 02:00 saatinde ve en yoğun saat o. Tarayıcının saati
 * değişmez (sonraki ekranlar etkilenmesin)
 */
const patronGece = state('/patron', 'gece', async (page) => {
  await page.route('**/api/reports/patron', async (route) => {
    const res = await route.fetch();
    const json = await res.json();
    const [y, m, d] = json.date.split('-').map(Number);
    json.now = Date.UTC(y, m - 1, d + 1, 2 - 3, 55);
    json.hourly = [...json.hourly];
    json.hourly[2] = Math.max(...json.hourly, 0) + 125000;
    json.netSales += 125000;
    await route.fulfill({ response: res, json });
  });
  try {
    await page.reload({ waitUntil: 'domcontentloaded' });
    await settle(page);
    await page.getByText('02:00 · bu saat, en yoğun').waitFor({ timeout: 8000 });
  } finally {
    await page.unroute('**/api/reports/patron');
  }
});

/**
 * Kasa bilgisayarının ağ adresi değişti (docs/05-KASA-BILGISAYARI.md §5): kabuğun üstündeki satır, sonra yeni karekodlu
 * pencere. Adres sayfada taklit edilir (belgelere ayrılmış ağ), sunucuya yazma gitmez
 */
const agAdresiDegisti = async (page) => {
  const degisim = { eski: '198.51.100.24', yeni: '198.51.100.31', at: Date.parse('2026-12-28T09:00:00+03:00') };
  await page.route('**/api/ag/adres', (route) => route.fulfill({ json: { url: `http://${degisim.yeni}:5180`, degisim } }));
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.locator('[data-ag-adresi]').waitFor({ timeout: 8000 });
};
const adresSeridi = state('/masalar', 'ag-adresi-degisti', agAdresiDegisti);
const adresPenceresi = state('/masalar', 'ag-adresi-karekod', async (page) => {
  await agAdresiDegisti(page);
  await page.locator('[data-ag-adresi]').click({ timeout: 5000 });
  const pencere = page.getByRole('dialog', { name: 'Tablet ve telefonları yeniden bağlayın' });
  await pencere.getByRole('img', { name: /198\.51\.100\.31.* karekodu$/ }).waitFor({ timeout: 5000 });
});

const ROUTES = {
  giris: ['/giris'],
  patron: [
    '/patron',
    patronGece,
    '/masalar',
    adresSeridi,
    adresPenceresi,
    // İki boylu üründe zorunlu seçim: Türk kahvesinin Büyük düğmesi seçenek penceresini açar (şeker seçilmedi, Ekle kapalı)
    state('@tz', 'zorunlu-secenek', async (page) => {
      await page.getByPlaceholder('Ürün ara').fill('Türk Kahvesi', { timeout: 5000 });
      await page.getByRole('button', { name: /^Büyük / }).first().click({ timeout: 5000 });
      await page.getByRole('dialog', { name: 'Türk Kahvesi' }).waitFor({ timeout: 5000 });
    }),
    pending,
    '/siparisler',
    reddedilenKartlar,
    // Kapanan: arama, gün seçici; ilk adisyonun dökümü (varsa)
    state('/siparisler', 'kapanan', async (page) => {
      await page.getByRole('tab', { name: /^Kapanan/ }).click({ timeout: 5000 });
      await page.getByRole('searchbox', { name: 'Kapanan adisyonlarda ara' }).waitFor({ timeout: 5000 });
    }),
    // Kapanan'da dönem seçimi (rapor yetkisiyle): Son 30 gün (kartta gün) ve Gün seç (tarih alanı); telefonda açılır liste
    state('/siparisler', 'kapanan-son-30-gun', async (page) => {
      await page.getByRole('tab', { name: /^Kapanan/ }).click({ timeout: 5000 });
      await page.getByRole('searchbox', { name: 'Kapanan adisyonlarda ara' }).waitFor({ timeout: 5000 });
      const secim = page.getByRole('combobox', { name: 'Dönem', exact: true });
      if (await secim.isVisible()) await secim.selectOption('son30', { timeout: 5000 });
      else await page.getByRole('group', { name: 'Dönem', exact: true }).getByRole('button', { name: 'Son 30 gün', exact: true }).click({ timeout: 5000 });
      await page.getByText(/ – /).first().waitFor({ timeout: 5000 });
    }),
    state('/siparisler', 'kapanan-gun-sec', async (page) => {
      await page.getByRole('tab', { name: /^Kapanan/ }).click({ timeout: 5000 });
      await page.getByRole('searchbox', { name: 'Kapanan adisyonlarda ara' }).waitFor({ timeout: 5000 });
      const secim = page.getByRole('combobox', { name: 'Dönem', exact: true });
      if (await secim.isVisible()) await secim.selectOption('gun', { timeout: 5000 });
      else await page.getByRole('group', { name: 'Dönem', exact: true }).getByRole('button', { name: 'Gün seç', exact: true }).click({ timeout: 5000 });
      await page.getByLabel('Gün', { exact: true }).waitFor({ timeout: 5000 });
    }),
    state('/siparisler', 'kapanan-detay', async (page) => {
      await page.getByRole('tab', { name: /^Kapanan/ }).click({ timeout: 5000 });
      await page.getByRole('searchbox', { name: 'Kapanan adisyonlarda ara' }).waitFor({ timeout: 5000 });
      const card = page.locator('[data-order-card]').first();
      if (await card.isVisible().catch(() => false)) {
        await card.click({ timeout: 5000 });
        await page.getByRole('button', { name: 'Hesabı yeniden yazdır', exact: true }).waitFor({ timeout: 5000 });
      }
    }),
    // Kalem iadesi penceresi (kapanmış siparişte): bir latte seçilince geri verilecek tutar ve ödeme yolu kutusu. Sunucu
    // başına bir kez indirimli, iki türle ödenmiş bir tezgâh satışı kapatılır (yalnız bu durum için; iade yapılmaz)
    state('/siparisler', 'kapanan-iade', async (page) => {
      const id = await page.evaluate(async () => {
        const call = async (method, path, body) => {
          const res = await fetch(`/api${path}`, { method, headers: { authorization: `Bearer ${localStorage.getItem('asilpos.token')}`, 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
          if (!res.ok) throw new Error(`${method} ${path} → ${res.status}`);
          return res.json();
        };
        const boot = await call('GET', '/bootstrap');
        const latte = boot.products.find((p) => p.name === 'Latte');
        // Üç orta latte, %10 indirim: önceki ekranlarda kapatılan aynı satış yeniden kullanılır (iade onaylanmaz)
        const total = Math.round(latte.price * 3 * 0.9);
        const found = (await call('GET', '/reports/checks')).rows.find((r) => r.status === 'kapali' && r.total === total);
        if (found) return found.id;
        const nakit = boot.paymentMethods.find((m) => m.kind === 'nakit');
        const kart = boot.paymentMethods.find((m) => m.zField === 'card');
        let o = await call('POST', '/orders', { type: 'tezgah', reuse: null });
        o = await call('POST', `/orders/${o.id}/items`, { items: [{ productId: latte.id, size: 'M', qty: 3 }] });
        o = await call('POST', `/orders/${o.id}/discount`, { type: 'percent', value: 10, reason: 'Kampanya' });
        const half = Math.floor(o.total / 2);
        await call('POST', `/orders/${o.id}/payments`, { methodId: nakit.id, amount: half });
        await call('POST', `/orders/${o.id}/payments`, { methodId: kart.id, amount: o.total - half });
        return o.id;
      });
      await page.reload({ waitUntil: 'domcontentloaded' });
      await settle(page);
      await page.getByRole('tab', { name: /^Kapanan/ }).click({ timeout: 5000 });
      await page.getByRole('searchbox', { name: 'Kapanan adisyonlarda ara' }).waitFor({ timeout: 5000 });
      await page.locator(`[data-order-card][data-order-id="${id}"]`).click({ timeout: 5000 });
      await page.getByRole('button', { name: 'Kalem iade et', exact: true }).click({ timeout: 5000 });
      const dialog = page.getByRole('dialog', { name: 'Kalem iade et' });
      await dialog.getByRole('button', { name: /bir artır$/ }).first().click({ timeout: 5000 });
      await dialog.getByText('Geri verilecek', { exact: true }).waitFor({ timeout: 5000 });
    }),
    '/mutfak',
    // Tükenen ürünler › Seçenekler (yulaf sütü bitti); telefon ve tablette araçlar "Diğer" penceresinde
    state('/mutfak', 'tukenen-secenekler', async (page) => {
      const more = page.getByRole('button', { name: 'Diğer', exact: true });
      if (await more.isVisible()) await more.click({ timeout: 5000 });
      await page.getByRole('button', { name: 'Tükendi', exact: true }).first().click({ timeout: 5000 });
      await page.getByRole('dialog', { name: 'Tükenen ürünler' }).getByRole('tab', { name: /Seçenekler/ }).click({ timeout: 5000 });
    }),
    state('/mutfak', 'hazir', (page) => page.getByRole('tab', { name: /^Hazır/ }).click({ timeout: 5000 })),
    state('/mutfak', 'gecmis', (page) => page.getByRole('tab', { name: /^Geçmiş/ }).click({ timeout: 5000 })),
    barLight,
    '/cagri',
    logolu('/cagri'),
    '/musteri-ekrani',
    state('/musteri-ekrani', 'uzun-masa', async (page) => {
      // Teşekkür ekranı uzun masa no ile (yarı self, harfli masa no): çağrı kutusu telefonda taşmasın
      await page.evaluate(async () => {
        const res = await fetch('/api/display/e2e-uzun', {
          method: 'PUT',
          headers: { authorization: `Bearer ${localStorage.getItem('asilpos.token')}`, 'content-type': 'application/json' },
          body: JSON.stringify({ kind: 'thanks', total: 12345, call: 'Masa WWWWWW' }),
        });
        if (!res.ok) throw new Error(`PUT /display → ${res.status}`);
      });
      await page.goto(new URL('/musteri-ekrani?ekran=e2e-uzun', page.url()).href, { waitUntil: 'domcontentloaded' });
      await page.getByText('Masa WWWWWW', { exact: true }).waitFor({ timeout: 5000 });
    }),
    state('/musteri-ekrani', 'odeme', async (page) => {
      // Sipariş görünümü en dolu hâliyle (uzun ad, indirim, servis, kısmi ödeme): tutar paneli hiçbir ekranda kesilmesin
      await page.evaluate(async () => {
        const res = await fetch('/api/display/e2e-odeme', {
          method: 'PUT',
          headers: { authorization: `Bearer ${localStorage.getItem('asilpos.token')}`, 'content-type': 'application/json' },
          body: JSON.stringify({
            kind: 'order',
            label: 'Masa WWWWWW',
            lines: [
              { name: 'Latte', size: 'Büyük', qty: 2, options: 'Yulaf sütü, ekstra shot', total: 49000 },
              { name: 'San Sebastian Cheesecake Frambuazlı', size: null, qty: 1, options: '', total: 29000 },
              { name: 'Su', size: null, qty: 1, options: '', total: 0 },
            ],
            discount: 5000,
            service: 7300,
            total: 80300,
            paid: 40000,
            due: 40300,
          }),
        });
        if (!res.ok) throw new Error(`PUT /display → ${res.status}`);
      });
      await page.goto(new URL('/musteri-ekrani?ekran=e2e-odeme', page.url()).href, { waitUntil: 'domcontentloaded' });
      await page.getByText('Ödeme alınıyor', { exact: true }).waitFor({ timeout: 5000 });
    }),
    logolu('/musteri-ekrani'),
    '/kasa',
    dayCloseDialog,
    dayCloseExpense,
    dayCloseBulk,
    '/cihaz',
    '/musteriler',
    musteriBorclu,
    musteriTahsilat,
    '/rezervasyon',
    '/raporlar',
    state('/raporlar', 'urunler', (page) => page.getByRole('tab', { name: 'Ürünler', exact: true }).click({ timeout: 5000 })),
    // Karşılaştır: Ciro'nun ve Ürünler'in tabloları kıyas sütunlarıyla (44 px, 320 px'te taşma, koyu tema taranır)
    state('/raporlar', 'karsilastir', async (page) => {
      const sec = page.getByRole('combobox', { name: 'Karşılaştır', exact: true });
      await sec.selectOption('hafta', { timeout: 5000 });
      await page.getByText(/Kıyas: .*aynı saate kadar/).first().waitFor({ timeout: 5000 });
    }),
    state('/raporlar', 'karsilastir-urunler', async (page) => {
      await page.getByRole('tab', { name: 'Ürünler', exact: true }).click({ timeout: 5000 });
      await page.getByRole('combobox', { name: 'Karşılaştır', exact: true }).selectOption('onceki', { timeout: 5000 });
      await page.getByText(/Kıyas: /).first().waitFor({ timeout: 5000 });
    }),
    state('/raporlar', 'platformlar', async (page) => {
      // Rapor boş görünmesin: sunucu başına bir kez deneme modunda bir Getir siparişi teslim edilir, biri reddedilir
      await page.evaluate(async () => {
        const call = async (method, path, body) => {
          const res = await fetch(`/api${path}`, { method, headers: { authorization: `Bearer ${localStorage.getItem('asilpos.token')}`, 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
          if (!res.ok) throw new Error(`${method} ${path} → ${res.status}`);
          return res.json();
        };
        if ((await call('GET', '/reports/platforms')).platforms.length) return;
        await call('PUT', '/platforms/getir', { mode: 'deneme', commissionPct: 25 });
        const sold = await call('POST', '/platforms/getir/test-order', { courier: 'platform' });
        const { orderId } = await call('POST', `/platforms/orders/${sold.id}/accept`, {});
        await call('POST', `/orders/${orderId}/delivery`, { deliveryStatus: 'teslim' });
        const missed = await call('POST', '/platforms/getir/test-order', { courier: 'platform' });
        await call('POST', `/platforms/orders/${missed.id}/reject`, { reason: 'Çok yoğunuz' });
        await call('PUT', '/platforms/getir', { mode: 'kapali' });
      });
      await page.reload({ waitUntil: 'domcontentloaded' });
      await settle(page);
      await page.getByRole('tab', { name: 'Paket platformları', exact: true }).click({ timeout: 5000 });
    }),
    // Raporun öteki sekmeleri de taranır (44 px, taşma; görüntüsü tasarım denetimi için)
    ...[
      ['saatlik', 'Saatlik'],
      ['hazirlama', 'Hazırlama süresi'],
      ['adisyon', 'Adisyonlar'],
      ['kayip', 'İptal ve indirim'],
      ['happy', 'Happy hour'],
      ['personel', 'Personel'],
      ['aktarim', 'Asil paneline aktarım'],
    ].map(([name, label]) => state('/raporlar', name, (page) => page.getByRole('tab', { name: label, exact: true }).click({ timeout: 5000 }))),
    '/yonetim',
    '/yonetim/genel',
    genelBekleyen,
    genelPavoKdvRet,
    '/yonetim/menu',
    state('/yonetim/menu', 'yeni-urun', async (page) => {
      await page.getByRole('button', { name: 'Yerel ürün', exact: true }).first().click({ timeout: 5000 });
      await page.getByRole('dialog', { name: 'Yeni yerel ürün' }).waitFor({ timeout: 5000 });
    }),
    state('/yonetim/menu', 'yeni-grup', async (page) => {
      await page.getByRole('button', { name: 'Yerel ürün', exact: true }).first().click({ timeout: 5000 });
      await page.getByRole('dialog', { name: 'Yeni yerel ürün' }).getByRole('button', { name: 'Yeni grup', exact: true }).click({ timeout: 5000 });
      await page.getByRole('dialog', { name: 'Yeni seçenek grubu' }).waitFor({ timeout: 5000 });
    }),
    '/yonetim/secenekler',
    state('/yonetim/secenekler', 'yeni-grup', async (page) => {
      await page.getByRole('button', { name: 'Grup ekle', exact: true }).first().click({ timeout: 5000 });
      await page.getByRole('dialog', { name: 'Yeni seçenek grubu' }).waitFor({ timeout: 5000 });
    }),
    '/yonetim/masa-plani',
    '/yonetim/musteri-ekrani',
    state('/yonetim/musteri-ekrani', 'siparis', (page) => page.getByRole('radio', { name: 'Sipariş', exact: true }).click({ timeout: 5000 })),
    logolu('/yonetim/musteri-ekrani'),
    state('/yonetim/masa-plani', 'secili-masa', (page) => page.locator('[data-table-id]').first().click({ timeout: 5000 })),
    '/yonetim/personel',
    // Kişi çekmecesi: lafmaliyet personeli bölümü (taramada bağlantı yok: sakin not; seçici e2e/personel.mjs'te)
    state('/yonetim/personel', 'kisi', async (page) => {
      // Telefonda tablo gizli, satır kartı görünür: görünen ilk "Kasa"
      await page.locator('main >> text="Kasa" >> visible=true').first().click({ timeout: 5000 });
      await page.getByRole('heading', { name: 'Asil panelindeki personel', exact: true }).waitFor({ timeout: 5000 });
    }),
    '/yonetim/roller',
    '/yonetim/odeme',
    // Yemek kartı çekmecesi: Tahsilat yolu bölümü (POS cihazından / telefon uygulaması; docs/04-YAZARKASA.md §10)
    state('/yonetim/odeme', 'yemek-karti', async (page) => {
      // Telefonda tablo gizli, satır kartı görünür: görünen ilk "Multinet"
      await page.locator('main >> text="Multinet" >> visible=true').first().click({ timeout: 5000 });
      await page.getByRole('radiogroup', { name: 'Tahsilat yolu', exact: true }).waitFor({ timeout: 5000 });
    }),
    '/yonetim/yazarkasa',
    yazarkasaKurulum,
    yazarkasaKisim,
    yazarkasaPavoArama,
    yazarkasaPavoSertifika,
    yazarkasaPavoYanit,
    yazarkasaPavoKdvRet,
    '/yonetim/entegrasyon',
    '/yonetim/platformlar',
    platformPanelDurumu,
    platformRestoranAcilisi,
    reddedilenYonetim,
    '/yonetim/baglanti-bilgileri',
    baglantiPanelden,
    '/yonetim/ag',
    '/yonetim/ayarlar',
    kasaBilgisayari,
    '/yonetim/denetim',
    // Denetim kaydında tarih seçimi: başlangıç ve bitiş alanları (telefonda açılır liste, daha geniş ekranda segment)
    state('/yonetim/denetim', 'tarih-sec', async (page) => {
      const radio = page.getByRole('radio', { name: 'Tarih seç', exact: true });
      if (await radio.isVisible()) await radio.click({ timeout: 5000 });
      else await page.getByRole('combobox', { name: 'Dönem', exact: true }).selectOption('ozel', { timeout: 5000 });
      await page.getByLabel('Başlangıç', { exact: true }).waitFor({ timeout: 5000 });
    }),
    '/yonetim/hata-kaydi',
    // Mal girişi menülerde yalnız Asil yönetim paneline bağlı kasada; taramanın sunucusunda bağlantı yok: "bağlı değil" notu
    '/yonetim/mal-girisi',
    malGirisiFaturaUyarisi,
    malGirisiReddedilen,
    malGirisiGoruldu,
    // Stok (KP-16a) yalnız mağaza kasasında: kafe kasasında menüde yok, adresle açılmaz, ana ekrana döner (LANDS). Mağazada
    // liste, okuyucuyla arama ve hareket geçmişi e2e/perakende.mjs'te gezilir
    '/yonetim/stok',
    // İade (KP-17a, önceki günlerin fişinden) yalnız mağazada ve iade özelliği açıkken: kafe kasasında adresle açılmaz,
    // ana ekrana döner (LANDS). Mağazada arama, döküm ve iade e2e/perakende.mjs'te
    '/iade',
    // Etiket bas yalnız etiket basımı açık mağazada: kafe kasasında adresle açılmaz, ana ekrana döner (LANDS). Mağazada
    // okutma, eski fiyat sorusu ve deneme yazıcısına baskı e2e/perakende.mjs'te
    '/etiket',
    // Sık sorulan sorular (sohbet balonları) ve açık bir yanıt: yanıt balonu, L'Af karosu, ekran adı etiketleri
    '/yardim',
    state('/yardim', 'yanit', async (page) => {
      await page.getByRole('button', { name: 'Gün sonunu (Z) nasıl alırım?', exact: true }).click({ timeout: 5000 });
      await page.getByRole('region', { name: 'Gün sonunu (Z) nasıl alırım?' }).waitFor({ timeout: 5000 });
    }),
    state('/yardim', 'arama', (page) => page.getByRole('searchbox', { name: 'Sorularda ara' }).fill('yazıcı', { timeout: 5000 })),
    ...acilisStates,
    ...acilisEkrani,
  ],
  garson: [
    '/masalar',
    // Bahçe: yuvarlak masalar
    state('/masalar', 'bahce', (page) => page.getByRole('tab', { name: /^Bahçe/ }).click({ timeout: 5000 })),
    '/siparisler',
    reddedilenKartlar,
    state('/siparisler', 'kapanan', async (page) => {
      await page.getByRole('tab', { name: /^Kapanan/ }).click({ timeout: 5000 });
      await page.getByRole('searchbox', { name: 'Kapanan adisyonlarda ara' }).waitFor({ timeout: 5000 });
    }),
    '/mutfak',
    '@s1',
    '/yardim',
  ],
  kasa: [
    '/kasa',
    // Kasayı devret (vardiya devri, KT1-PR2): toplam tutar, devralan çipleri
    state('/kasa', 'vardiya', (page) => page.getByRole('button', { name: 'Kasayı devret', exact: true }).click({ timeout: 5000 })),
    // Teslim penceresi: "Kime" (patron ve müdür hesapları, Banka, Başka)
    state('/kasa', 'teslim', async (page) => {
      await page.getByRole('button', { name: 'Teslim', exact: true }).click({ timeout: 5000 });
      await page.getByRole('group', { name: 'Kime' }).waitFor({ timeout: 5000 });
    }),
    dayCloseDialog,
    dayCloseExpense,
    dayCloseBulk,
    '/masalar',
    '/satis',
    '@s2',
    ...checkDialogs,
    urunUzunBas,
    '@tz',
    pending,
    sonEklenenler,
    reddedilenAdisyon,
    '/cihaz',
    musteriEkraniAdi,
    // Kör kasada Borcu olanlar: toplam satırı yok
    musteriBorclu,
    // Kör kasa da tahsilat fişini basar (alınan tutar ve kalan bakiye müşterinin kartında zaten görünür)
    musteriTahsilat,
    '/yardim',
    closingReminder,
    ...acilisEkrani,
    // Listenin sonunda: yönlendirme bağlamın kalanında da durur
    countNow,
  ],
  bar: ['/mutfak', state('/mutfak', 'hazir', (page) => page.getByRole('tab', { name: /^Hazır/ }).click({ timeout: 5000 })), state('/mutfak', 'gecmis', (page) => page.getByRole('tab', { name: /^Geçmiş/ }).click({ timeout: 5000 })), barLight],
};

/**
 * Açılış nakdini düzelt penceresi (KASA-24S): Kasa'daki "Düzelt" açar, kaydedilmez (kaydı, PIN'i ve nedeni akış dener:
 * flows.mjs). Tuş takımıyla şimdiki açılıştan farklı bir tutar yazılır. Rakam gören rolde (patron) GET /cash/day'in
 * beklenen açılışı yalnız sayfada şimdiki açılışa eşitlenir ki ₺1,00 ve üstü farkta açılan neden alanı ve ipucu da
 * taransın; kör kasiyerde alan sunucu sorunca açılır (yazma gitmesin diye burada sorulmaz). Kasiyerde dokunmatik
 * boyutlarda, patronda koyu temada da; iki rolde de gün sonu pencerelerinden hemen sonra
 */
const openingCorrect = state('/kasa', 'acilis-duzelt', async (page) => {
  let sees = false;
  await page.route('**/api/cash/day', async (route) => {
    const res = await route.fetch();
    const json = await res.json();
    sees = !json.blind;
    if (json.day && sees) json.openingExpected = json.day.openingCash;
    await route.fulfill({ response: res, json });
  });
  try {
    await page.reload({ waitUntil: 'domcontentloaded' });
    await settle(page);
    await page.getByRole('button', { name: 'Düzelt', exact: true }).click({ timeout: 8000 });
    const dialog = page.getByRole('dialog', { name: 'Açılış nakdini düzelt' });
    await dialog.waitFor({ timeout: 5000 });
    for (const d of '1234') await dialog.getByRole('button', { name: d, exact: true }).click({ timeout: 5000 });
    if (sees) await dialog.getByRole('textbox', { name: /^Farkın nedeni/ }).waitFor({ timeout: 5000 });
  } finally {
    await page.unroute('**/api/cash/day');
  }
});
for (const role of ['patron', 'kasa']) ROUTES[role].splice(ROUTES[role].indexOf(dayCloseBulk) + 1, 0, openingCorrect);

/** Kendiliğinden başka adrese geçen ekranlar: "/satis" boş tezgâh satışını açıp adisyona geçer */
// Kafe kasasında kapalı ekran (Stok, KP-16a; İade, KP-17a; Etiket bas) adresle açılmaz: kişi ana ekranına döner (taramanın patronu Masalar'a)
const LANDS = { '/satis': '/adisyon/', '/yonetim/stok': '/masalar', '/iade': '/masalar', '/etiket': '/masalar' };

const slug = (route) => route.replace(/^\/|^@/, '').replace(/[/?=&]+/g, '-') || 'kok';

async function sweep(server, api, seed, browser) {
  const outDir = args.out ?? join(ROOT, 'e2e/out');
  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });
  const viewports = list(args.viewports) ?? Object.keys(SWEEP_VIEWPORTS);
  const roles = list(args.roles) ?? Object.keys(ROUTES);
  const only = list(args.routes);
  const strictTargets = args.targets !== 'warn';
  const failures = [];
  const warnings = [];
  let pages = 0;

  for (const viewport of viewports) {
    for (const role of roles) {
      if (VIEWPORT_ROLES[viewport] && !VIEWPORT_ROLES[viewport].includes(role)) continue;
      const token = role === 'giris' ? null : api.tokens[role];
      const { context, page, problems } = await openContext(browser, viewport, token);
      // Kayma denetimi (sahibin isteği, 22 Kas 2026): tablette ve bilgisayarda marka rayı (sol menü) ve ekranlarının
      // yeri her ekranda aynı olmalı; üst çubuk, uyarı şeritleri ve sekmeler yalnız sağ sütunda açılıp kapanır
      let railAt = null;
      for (const entry of ROUTES[role]) {
        const route = typeof entry === 'string' ? entry : entry.path;
        const extra = typeof entry === 'string' ? null : entry;
        if (only && !only.includes(route) && !(extra && only.includes(`${route}#${extra.name}`))) continue;
        const target = route === '@s1' ? `/adisyon/${seed.s1.id}` : route === '@s2' ? `/adisyon/${seed.s2.id}` : route === '@tz' ? `/adisyon/${seed.tz.id}` : route;
        problems.length = 0;
        await page.goto(server.base + target, { waitUntil: 'domcontentloaded' });
        await settle(page);
        if (extra) {
          try {
            await extra.act(page);
            if (extra.settle !== false) await settle(page);
          } catch (e) {
            problems.push(`durum kurulamadı (${extra.name}): ${String(e?.message ?? e).split('\n')[0]}`);
          }
        }
        const where = `${viewport} · ${role} · ${route}${extra ? ` › ${extra.name}` : ''}`;
        const landed = new URL(page.url()).pathname;
        if (!landed.startsWith(LANDS[route] ?? target.split('?')[0])) problems.push(`yönlendirildi: ${landed}`);
        const rail = await page.evaluate(() => {
          const nav = document.querySelector('nav.lp-rail');
          if (!nav || !nav.offsetParent) return null;
          const r = nav.getBoundingClientRect();
          const first = nav.querySelector('.lp-rail-list > *')?.getBoundingClientRect();
          return { top: Math.round(r.top), left: Math.round(r.left), width: Math.round(r.width), height: Math.round(r.height), item: first ? Math.round(first.top) : null };
        });
        if (rail) {
          if (!railAt) railAt = { ...rail, route };
          else if (rail.top !== railAt.top || rail.left !== railAt.left || rail.width !== railAt.width || rail.height !== railAt.height || rail.item !== railAt.item) {
            problems.push(`sol ray kaydı (${railAt.route} → bu ekran): üst ${railAt.top}→${rail.top}, sol ${railAt.left}→${rail.left}, en ${railAt.width}→${rail.width}, boy ${railAt.height}→${rail.height}, ilk ekran ${railAt.item}→${rail.item}`);
          }
        }
        const overflow = await overflowReport(page);
        if (overflow.page > 1) problems.push(`sayfa ${overflow.page} px yatay taşıyor`);
        for (const o of overflow.items) problems.push(`${o.kind ?? 'taşan öğe'}: ${o.text} (sol ${o.left}, sağ ${o.right})`);
        // Panelin eski adı görünen metinde geçmez: "Asil yönetim paneli" (lib.mjs oldNameTexts)
        for (const t of await oldNameTexts(page)) problems.push(`eski ad görünüyor (lafmaliyet/ladmin yerine Asil yönetim paneli): "${t}"`);
        if (SWEEP_VIEWPORTS[viewport].hasTouch) {
          const small = await smallTargets(page);
          if (small.length) (strictTargets ? problems : warnings).push(...small.map((s) => `${where}: küçük hedef ${s}`).slice(0, strictTargets ? 0 : 50));
          if (small.length && strictTargets) problems.push(`44 px altı ${small.length} hedef: ${small.slice(0, 6).join(', ')}`);
        }
        // Erişilebilirlik (E1): adsız denetim, etiketsiz alan, klavyeyle ulaşılamayan rol, alt metni olmayan görsel; klavye
        // odağının görünürlüğü yalnız bilgisayarda (fareli ve klavyeli ekran), ekran başına bir kez
        for (const s of await a11yIssues(page)) problems.push(`erişilebilirlik: ${s}`);
        if (viewport === 'bilgisayar') for (const s of await focusIssues(page)) problems.push(`klavye: ${s}`);
        await page.screenshot({ path: join(outDir, `${viewport}-${role}-${slug(route)}${extra ? `-${extra.name}` : ''}.png`) });
        pages++;
        for (const p of problems) if (!extra?.allow?.test(p)) failures.push(`${where}: ${p}`);
      }
      await context.close();
    }
  }
  return { failures, warnings, pages };
}

const server = await startServer();
let exitCode = 0;
try {
  const api = apiClient(server.base);
  await api.loginAll();
  const seed = await seedFloor(api);
  const browser = await launchBrowser();
  try {
    if (kosar('tarama')) {
      const { failures, warnings, pages } = await sweep(server, api, seed, browser);
      for (const w of warnings) console.log(`  uyarı  ${w}`);
      for (const f of failures) console.log(`  HATA   ${f}`);
      console.log(`Tarama: ${pages} ekran, ${failures.length} sorun${warnings.length ? `, ${warnings.length} uyarı` : ''}`);
      if (failures.length) exitCode = 1;
    }
    if (kosar('akis')) {
      const results = [...(await runFlows({ server, api, seed, browser })), ...(await runPaketAsama(browser)), ...(await runUyarilar(browser))];
      for (const r of results) console.log(`  ${r.ok ? 'tamam' : 'HATA '}  ${r.name}${r.ok ? '' : `: ${r.error}`}`);
      const failed = results.filter((r) => !r.ok).length;
      console.log(`Akışlar: ${results.length - failed}/${results.length} geçti`);
      if (failed) exitCode = 1;
    }
    if (kosar('demo')) {
      const results = await runDemo(browser);
      for (const r of results) console.log(`  ${r.ok ? 'tamam' : 'HATA '}  ${r.name}${r.ok ? '' : `: ${r.error}`}`);
      const failed = results.filter((r) => !r.ok).length;
      console.log(`Demo: ${results.length - failed}/${results.length} geçti`);
      if (failed) exitCode = 1;
    }
    if (kosar('internet')) {
      const results = await runInternet(browser);
      for (const r of results) console.log(`  ${r.ok ? 'tamam' : 'HATA '}  ${r.name}${r.ok ? '' : `: ${r.error}`}`);
      const failed = results.filter((r) => !r.ok).length;
      console.log(`İnternet kesintisi: ${results.length - failed}/${results.length} geçti`);
      if (failed || results.length < 3) exitCode = 1;
    }
    if (kosar('personel')) {
      const results = await runStaffLink(browser);
      for (const r of results) console.log(`  ${r.ok ? 'tamam' : 'HATA '}  ${r.name}${r.ok ? '' : `: ${r.error}`}`);
      const failed = results.filter((r) => !r.ok).length;
      console.log(`Personel bağlantısı: ${results.length - failed}/${results.length} geçti`);
      if (failed || results.length < 4) exitCode = 1;
    }
    if (kosar('fis')) {
      const results = await runReceipts(browser);
      for (const r of results) console.log(`  ${r.ok ? 'tamam' : 'HATA '}  ${r.name}${r.ok ? '' : `: ${r.error}`}`);
      const failed = results.filter((r) => !r.ok).length;
      console.log(`Fişler: ${results.length - failed}/${results.length} geçti`);
      if (failed || !results.length) exitCode = 1;
    }
    if (kosar('sitesiz')) {
      const results = await runSitesiz(browser);
      for (const r of results) console.log(`  ${r.ok ? 'tamam' : 'HATA '}  ${r.name}${r.ok ? '' : `: ${r.error}`}`);
      const failed = results.filter((r) => !r.ok).length;
      console.log(`Sitesiz kurulum: ${results.length - failed}/${results.length} geçti`);
      if (failed || results.length < 3) exitCode = 1;
    }
    if (kosar('acilis')) {
      const results = await runAcilis(browser);
      for (const r of results) console.log(`  ${r.ok ? 'tamam' : 'HATA '}  ${r.name}${r.ok ? '' : `: ${r.error}`}`);
      const failed = results.filter((r) => !r.ok).length;
      console.log(`Kasa açılışı: ${results.length - failed}/${results.length} geçti`);
      if (failed || results.length < 6) exitCode = 1;
    }
    if (kosar('bitirme')) {
      const results = await runDenemeStoklu(browser);
      for (const r of results) console.log(`  ${r.ok ? 'tamam' : 'HATA '}  ${r.name}${r.ok ? '' : `: ${r.error}`}`);
      const failed = results.filter((r) => !r.ok).length;
      console.log(`Mağazada denemeyi bitirme: ${results.length - failed}/${results.length} geçti`);
      if (failed || results.length < 16) exitCode = 1;
    }
    if (kosar('kes')) {
      const { failures, pages } = await runKenya(browser);
      for (const f of failures) console.log(`  HATA   ${f}`);
      console.log(`Kenya şilini: ${pages} ekran, ${failures.length} sorun`);
      if (failures.length || !pages) exitCode = 1;
    }
    if (kosar('perakende')) {
      const { failures, pages, kp15 } = await runPerakende(browser);
      for (const f of failures) console.log(`  HATA   ${f}`);
      // Satış ekranı mağazanın satış ekranı gelene dek (KP-15) kafe sözlüğüyle: gezilen yer ve bulunan sözcükler
      for (const k of kp15) console.log(`  KP-15  ${k}`);
      console.log(`Mağaza (perakende): ${pages} ekran, ${failures.length} sorun, ${kp15.length} yer KP-15'e bırakıldı`);
      if (failures.length || !pages) exitCode = 1;
    }
    if (kosar('dil')) {
      const results = await runDil(browser);
      for (const r of results) console.log(`  ${r.ok ? 'tamam' : 'HATA '}  ${r.name}${r.ok ? '' : `: ${r.error}`}`);
      const failed = results.filter((r) => !r.ok).length;
      console.log(`Kişinin ekran dili: ${results.length - failed}/${results.length} geçti`);
      if (failed || results.length < 11) exitCode = 1;
    }
    if (kosar('uzaktan')) {
      const { failures, pages } = await runRemote(browser);
      for (const f of failures) console.log(`  HATA   ${f}`);
      console.log(`Uzaktan: ${pages} ekran, ${failures.length} sorun`);
      if (failures.length) exitCode = 1;
    }
  } finally {
    await browser.close();
  }
} catch (e) {
  console.error(e);
  console.error(server.log().slice(-2000));
  exitCode = 1;
} finally {
  await server.stop();
}
process.exit(exitCode);
