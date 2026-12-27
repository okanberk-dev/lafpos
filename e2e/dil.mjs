/**
 * Kişinin ekran dili (docs/10-DIL.md): ekran giriş yapanın dilinde, kâğıt şubenin dilinde. Birim testlerin
 * (tests/kisi-dili*.test.ts, tests/giris-dili.test.ts, tests/panel-kisi-dilleri.test.ts) kurallarını gerçek tarayıcıda, ortak
 * cihazda, kişi değiştirerek dener:
 *
 * 1. Türkçe kafe, ortak tablet: İngilizce seçmiş kasiyer İngilizce kabuk, sipariş ve müşteri ekranı görür; hata iletisi de
 *    İngilizce; bastığı fiş Türkçe ve aynı kasiyerin Türkçe ekranda bastığıyla harfi harfine aynı. Kilitleyince giriş ekranı cihazın
 *    dilinde, seçmemiş müdür Türkçe.
 * 2. Giriş ekranındaki TR | EN yalnız o ekranı değiştirir: düğmeyi kullanan, dilini seçmemiş kişi oturumda cihazın dilini
 *    görür ve bir kez "Hesabınızda da…" sorulur; yanıtlamadan kilitlenirse soru kalkar, sonraki kişiye sorulmaz. Kabul edilirse
 *    ekran hemen çevrilir, seçim kişinin kaydına yazılır.
 * 3. Araçlar: ayar yetkisi olan kişide iki satır (kendi dili ve bu cihazın dili); kendi dili olan kişinin ekranını cihazınki
 *    değiştirmez, seçmemiş kişi cihazınkini görür. Yönetim › Personel'den seçilen dil "Varsayılan"a döner.
 * 4. Kenya mağazası (şubenin dili İngilizce): Türkçe seçmiş kasiyer Türkçe ekran görür, fişi İngilizce basılır; panelin verdiği
 *    dil bağlı müdürün ekranına gelir, müdürün kasadaki kendi seçimi öne geçer; seçmemiş patron şubenin dilinde.
 *
 * 5. Dar ekran ve koyu tema: Araçlar, personel çekmecesi ve girişteki soru İngilizce, iki telefon boyunda ve koyu temada
 *    (masaüstü ve telefon): uzun İngilizce etiket taşmaz, kırpılmaz.
 *
 * 6. Kafenin kendi ekranları: garson telefonda masa açar ve bara gönderir, bar ekranı fişi alır ve teslim eder, kasiyer
 *    hesabı böler ve telefondan alınan yemek kartını yazar; hepsi İngilizce, kayıttaki adlar (ödeme türü, masa) değişmez.
 * 7. Yönetim: Kenya mağazasında patronun menüsündeki her bölüm İngilizce (Genel bakış'taki Kurulum kartı mağazanın sözüyle),
 *    telefonda ve bilgisayarda; Türkçe kafede İngilizce seçmiş müdür yazarkasa, paket platformları, masa planı, seçenekler ve
 *    mal girişini İngilizce görür. Mağazanın denetim kaydı da İngilizce; kafeninkinde kafeye özgü cümleler Türkçe kalır.
 *    Mağazada iptal, indirim, iade ve harcamadan sonra Patron, Raporlar, Kasa, Siparişler, Müşteriler, İade, Yardım ve
 *    Denetim kaydı 320 px telefonda ve bilgisayarda: Türkçe ve kafe sözü yok.
 *    Panele bağlı kafede (sahte panel) mal girişinin fatura kalemi uyarısı iki dilde, 320 px telefonda, tablette ve bilgisayarda:
 *    yalnız fatura kalemi olan malzemenin satırında, "Panele yaz" açık kalır, giriş uyarısız girişin alanlarıyla gider.
 *    Açık gün değişince (form açıkken, ekrana dönünce, 05:00'te) uyarı girişin yeni gününü izler ve panele istek gitmez;
 *    ekran yeniden açılınca 5 dakikadan eski liste panelden yenilenir.
 * 8. Yardım (sorular ve terimler) İngilizce, telefonda ve bilgisayarda; Raporlar'dan inen CSV'nin sütun başlıkları ekranın
 *    dilinde, ürünlerin satırları Türkçe ekranınkiyle aynı.
 *
 * İngilizce ekranda Türkçe harf aranır (veri ayıklanır: kişi, ürün, müşteri ve ödeme türü adları); her durakta yatay taşma ve
 * dokunmatikte 44 px. AsilPOS Uzaktan'ın hesap dili e2e/uzaktan.mjs `hesapDiliFlow`'da. Görüntüler e2e/out/dil-*.png.
 */
import { createServer } from 'node:http';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { apiClient, freePort, openContext, overflowReport, PINS, ROOT, settle, smallTargets, startServer } from './lib.mjs';

/** Kenya mağazasının profili (e2e/perakende.mjs PROFIL ile aynı) */
const PROFIL = { v: 1, ulke: 'KE', isTuru: 'perakende', sektor: 'ev_yasam', paraBirimi: 'KES', yerel: 'en-KE', kesir: 0, dil: 'en', vergi: { varsayilan: 'B', kodlar: [{ kod: 'B', oran: 16 }, { kod: 'C', oran: 0 }, { kod: 'A', oran: 0, muaf: true }] }, ozellikler: ['barkod', 'mobilpara', 'stok', 'iade'] };

const TR_HARF = /[çğıöşüÇĞİÖŞÜ]/;
const KABUK = {
  tr: { giris: 'Hoş geldiniz', dil: 'Dil', cihaz: 'Bu cihazın dili', ekranlar: 'Ekranlar', siparisler: 'Siparişler', kapanan: /^Kapanan/, yazdir: 'Hesabı yeniden yazdır', araclar: 'Araçlar', kilitle: 'Kilitle' },
  en: { giris: 'Welcome', dil: 'Language', cihaz: 'This device’s language', ekranlar: 'Screens', siparisler: 'Orders', kapanan: /^Closed/, yazdir: 'Reprint receipt', araclar: 'Tools', kilitle: 'Lock' },
};
/** Girişten sonraki teklif: seçilen dilde yazılır */
const TEKLIF = { en: 'Use English for your account?', evet: 'Yes, save it' };

const bekle = (kosul, ileti) => {
  if (!kosul) throw new Error(ileti);
};

async function until(fn, timeoutMs, label) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const v = await fn().catch(() => null);
    if (v) return v;
    if (Date.now() > deadline) throw new Error(`${label}: ${Math.round(timeoutMs / 1000)} sn içinde olmadı`);
    await new Promise((r) => setTimeout(r, 200));
  }
}

/** Ortak cihaz: tek tarayıcı bağlamında sırayla giren kişiler */
function cihaz(page, problems, base, viewport, ad) {
  const dokunmatik = !['bilgisayar', 'koyu'].includes(viewport);
  const sayfaDili = () => page.evaluate(() => document.documentElement.lang);
  const c = {
    async girisEkrani(dil) {
      await page.getByRole('heading', { name: KABUK[dil].giris, exact: true }).waitFor({ timeout: 15_000 });
      bekle((await sayfaDili()) === dil, `giriş ekranında sayfanın dili ${await sayfaDili()}, beklenen ${dil}`);
    },
    async gir(kim) {
      await page.keyboard.type(PINS[kim]);
      if (PINS[kim].length < 6) await page.keyboard.press('Enter');
      await page.waitForURL((u) => u.pathname !== '/giris', { timeout: 15_000 });
      await settle(page);
    },
    /** Kabuğun dili: sayfanın `lang`'i ve menünün adı */
    async kabuk(dil) {
      await page.getByRole('navigation', { name: KABUK[dil].ekranlar, exact: true }).first().waitFor({ timeout: 15_000 });
      bekle((await sayfaDili()) === dil, `sayfanın dili ${await sayfaDili()}, beklenen ${dil}`);
      const obur = KABUK[dil === 'tr' ? 'en' : 'tr'];
      bekle(!(await page.getByRole('navigation', { name: obur.ekranlar, exact: true }).count()), `menü ${dil} değil`);
    },
    async kilitle(dil) {
      await page.locator('nav.lp-rail').getByRole('button', { name: KABUK[dil].kilitle }).click({ timeout: 15_000 });
      await page.waitForURL((u) => u.pathname === '/giris', { timeout: 15_000 });
      await settle(page);
    },
    /** Önceki durak yarıda kaldıysa: açık pencereyi kapatır, kilitler; sonraki durak giriş ekranından başlar */
    async giriseDon() {
      if (new URL(page.url()).pathname === '/giris') return;
      await page.goto(`${base}/siparisler`, { waitUntil: 'domcontentloaded' });
      await settle(page);
      if (new URL(page.url()).pathname === '/giris') return;
      await c.kilitle(await sayfaDili());
    },
    async dilSec(ekran, yeni, grup = KABUK[ekran].dil) {
      await page.getByRole('group', { name: grup, exact: true }).getByRole('button', { name: new RegExp(`^${yeni.toUpperCase()}\\b`) }).click({ timeout: 15_000 });
    },
    /** Siparişler'den açılır: girişten sonra satış ekranı yeni satışı açıp sayfa değiştirir, o sırada açılan çekmece kapanır */
    async araclar(dil) {
      await page.goto(`${base}/siparisler`, { waitUntil: 'domcontentloaded' });
      await settle(page);
      await page.locator('nav.lp-rail').getByRole('button', { name: KABUK[dil].araclar }).first().click({ timeout: 15_000 });
      const cekmece = page.getByRole('dialog', { name: KABUK[dil].araclar });
      await cekmece.waitFor({ timeout: 15_000 });
      await page.waitForTimeout(400);
      return cekmece;
    },
    /** Kapanan satışın fişini Siparişler'den yeniden basar; sayfaya eklenen fişlerin dili ve metni */
    async fis(dil, satis, etiket) {
      await page.goto(`${base}/siparisler`, { waitUntil: 'domcontentloaded' });
      await settle(page);
      await page.getByRole('tab', { name: KABUK[dil].kapanan }).filter({ visible: true }).first().click({ timeout: 15_000 });
      await page.locator(`[data-order-id="${satis.id}"]`).filter({ visible: true }).first().click({ timeout: 15_000 });
      const dokum = page.getByRole('dialog').filter({ has: page.getByRole('button', { name: KABUK[dil].yazdir, exact: true }) });
      await dokum.waitFor({ timeout: 15_000 });
      await c.denetle(etiket);
      await page.evaluate(() => {
        window.__fisler = [];
        new MutationObserver((kayitlar) => {
          for (const el of kayitlar.flatMap((k) => [...k.addedNodes])) {
            if (el instanceof HTMLElement && el.matches('.rc-raster, .print-area')) window.__fisler.push({ kap: el.classList[0], lang: el.lang, html: el.innerHTML, metin: el.textContent });
          }
        }).observe(document.body, { childList: true, subtree: true });
      });
      await dokum.getByRole('button', { name: KABUK[dil].yazdir, exact: true }).click({ timeout: 15_000 });
      await until(() => page.evaluate(() => window.__fisler.length >= 1), 8000, 'fiş çizilmedi');
      await page.waitForTimeout(600);
      // Yazıcı tanımlı değil: doğrudan yazdırma 409 döner, fiş tarayıcıdan basılır
      problems.splice(0, problems.length, ...problems.filter((x) => !/\/api\/kasa\/fis|409/.test(x)));
      return page.evaluate(() => window.__fisler);
    },
    /** Görünen metin ve erişilebilir adlarda Türkçe harf; `veri` (kişi, ürün, müşteri adları) ayıklanır */
    async turkceKalan(kok, veri, kural = TR_HARF) {
      const metinler = await kok.evaluate((el) => {
        const out = [];
        const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        for (let n = w.nextNode(); n; n = w.nextNode()) if (!n.parentElement?.closest('script, style, noscript, [lang="tr"]')) out.push(n.nodeValue ?? '');
        for (const e of el.querySelectorAll('[aria-label], [title], [placeholder]')) for (const a of ['aria-label', 'title', 'placeholder']) out.push(e.getAttribute(a) ?? '');
        return out.map((x) => x.trim()).filter(Boolean);
      });
      const sirali = [...veri].sort((x, y) => y.length - x.length);
      return [...new Set(metinler.map((s) => sirali.reduce((t, v) => t.split(v).join(' '), s)).filter((s) => kural.test(s)))];
    },
    async denetle(isim) {
      // Kilitlenince yolda kalan istekler 401 alır; açık oturumda gelen 401 kişiyi zaten giriş ekranına atar, durak düşer
      const found = problems.filter((x) => !/\b401\b/.test(x));
      problems.length = 0;
      const overflow = await overflowReport(page);
      if (overflow.page > 1) found.push(`sayfa ${overflow.page} px yatay taşıyor`);
      for (const o of overflow.items) found.push(`${o.kind ?? 'taşan öğe'}: ${o.text}`);
      if (dokunmatik) {
        const small = await smallTargets(page);
        if (small.length) found.push(`44 px altı ${small.length} hedef: ${small.slice(0, 6).join(', ')}`);
      }
      await page.screenshot({ path: join(ROOT, `e2e/out/dil-${ad}-${isim}.png`) });
      if (found.length) throw new Error(`${isim}: ${found.join('; ')}`);
    },
  };
  return c;
}

/** İngilizcede özgün adıyla kalan terimler (yazarkasanın kendi menüsü, belge adları): tek liste tests/dil-terimleri.ts */
const OZGUN_TERIMLER = [...readFileSync(new URL('../tests/dil-terimleri.ts', import.meta.url), 'utf8').matchAll(/^ {2}'(.+)',$/gm)].map((m) => m[1]);
/** Boş alanın örneği müşterinin göreceği metindir: müşteri ekranı gibi şubenin dilinde */
const MUSTERI_EKRANI_METNI = ['Hoş geldiniz', 'Teşekkürler, afiyet olsun'];

/** Mağazanın İngilizce ekranında geçmeyen kafe sözleri (kişi menüsünün ve tarayıcı menüsünün adı doğrudur) */
const KAFE_SOZU = /\b(?:waiter|barista|latte|syrup|meal cards?|bills?|floor plan)\b|(?<!(?:browser|person) )(?<!^\s*)\bmenu\b/i;

/** Yönetim bölümleri İngilizce ekranda: yatay taşma, 44 px ve Türkçe kalan metin; bütün bölümler gezilir, eksikler birlikte söylenir */
async function yonetimGez(browser, base, token, viewport, ad, bolumler, veri, ek, magaza = false) {
  const { context, page, problems } = await openContext(browser, viewport, token);
  const c = cihaz(page, problems, base, viewport, ad);
  const eksik = [];
  try {
    await page.goto(`${base}/yonetim/genel`, { waitUntil: 'domcontentloaded' });
    await settle(page);
    bekle((await page.evaluate(() => document.documentElement.lang)) === 'en', 'yönetim İngilizce açılmadı');
    for (const yol of bolumler) {
      await page.goto(`${base}${yol}`, { waitUntil: 'domcontentloaded' });
      await settle(page);
      bekle(new URL(page.url()).pathname === yol, `${yol} açılmadı: ${page.url()}`);
      // Kapalı açıklama bölümleri de okunur
      await page.evaluate(() => document.querySelectorAll('main details:not([open])').forEach((d) => (d.open = true)));
      // Kafenin denetim kaydında yalnız kafeye özgü cümleler sunucunun yazdığı gibi kalır; mağazanınki bütünüyle çevrilir
      const kalan = yol === '/yonetim/denetim' && !magaza ? [] : await c.turkceKalan(page.locator('main').first(), veri);
      if (magaza) kalan.push(...(await c.turkceKalan(page.locator('main').first(), veri, KAFE_SOZU)));
      if (kalan.length) eksik.push(`${yol}: ${kalan.slice(0, 5).join(' | ')}`);
      await c.denetle(`yonetim-${yol.split('/').pop()}`).catch((e) => eksik.push(String(e.message)));
      await ek?.(yol, page);
    }
  } finally {
    await context.close();
  }
  bekle(!eksik.length, eksik.join(' ;; '));
}

/** Örnek hesap rolüyle bulunur: adları dili İngilizce mağazada İngilizce (server/db/seed.ts) */
const kisi = async (api, rol) => (await api.call('patron', 'GET', '/admin/users')).find((u) => u.role === rol);

export async function runDil(browser) {
  const results = [];
  // Hata anındaki ekran: dosyaya görüntüsü, iletiye adresi ve sayfanın dili
  let acik = null;
  const step = async (name, fn) => {
    const page = acik;
    try {
      await fn();
      results.push({ name, ok: true });
      return true;
    } catch (e) {
      const ekran = await page?.evaluate(() => `${location.pathname} lang=${document.documentElement.lang}: ${document.body.innerText.replace(/\s+/g, ' ').slice(0, 160)}`).catch(() => null);
      await page?.screenshot({ path: join(ROOT, `e2e/out/dil-hata-${results.length + 1}.png`) }).catch(() => null);
      results.push({ name, ok: false, error: `${String(e?.message ?? e).split('\n')[0]}${ekran ? ` [${ekran}]` : ''}` });
      return false;
    }
  };
  step.sayfa = (p) => (acik = p);
  await kafe(browser, step);
  await kafeMalGirisi(browser, step);
  await magaza(browser, step);
  return results;
}

/** Türkçe kafe: ortak tablet, giriş ekranının düğmesi, Araçlar ve Personel */
async function kafe(browser, step) {
  const server = await startServer();
  try {
    const api = apiClient(server.base);
    await api.loginAll();
    const boot = await api.call('kasa', 'GET', '/bootstrap');
    await api.call('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
    const MUSTERI = { name: 'Örnek Müşteri', phone: '05320000000' };
    await api.call('patron', 'POST', '/customers', MUSTERI);
    // Kapanmış masa dışı satış: fişi iki kişi de yeniden basar
    let satis = await api.call('kasa', 'POST', '/orders', { type: 'tezgah' });
    satis = await api.call('kasa', 'POST', `/orders/${satis.id}/items`, { items: [{ productId: boot.products.find((p) => p.name === 'Latte').id, size: 'M', qty: 2 }] });
    await api.call('kasa', 'POST', `/orders/${satis.id}/payments`, { methodId: boot.paymentMethods.find((m) => m.kind === 'nakit').id, amount: satis.total - satis.paid });
    await api.call('kasa', 'PATCH', '/auth/me/dil', { dil: 'en' });
    const veri = [...boot.users.map((u) => u.name), ...boot.products.map((p) => p.name), ...boot.categories.map((k) => k.name), ...boot.paymentMethods.map((m) => m.name), boot.settings.businessName, boot.branch?.name, MUSTERI.name].filter(Boolean);
    // Avatarda adın ilk iki harfi
    veri.push(...boot.users.map((u) => u.name.slice(0, 2).toLocaleUpperCase('tr-TR')));

    const { context, page, problems } = await openContext(browser, 'tablet', null);
    step.sayfa(page);
    const c = cihaz(page, problems, server.base, 'tablet', 'kafe');
    try {
      await step('kafe: İngilizce seçmiş kasiyer İngilizce kabuk ve sipariş görür, fişi Türkçe ve Türkçe ekranda bastığının aynısı', async () => {
        await page.goto(`${server.base}/giris`, { waitUntil: 'domcontentloaded' });
        await settle(page);
        await c.girisEkrani('tr');
        await c.gir('kasa');
        await c.kabuk('en');
        const fisler = await c.fis('en', satis, 'kasiyer-en-satis');
        const kalan = [...(await c.turkceKalan(page.locator('nav.lp-rail'), veri)), ...(await c.turkceKalan(page.getByRole('dialog').first(), veri))];
        bekle(!kalan.length, `İngilizcede Türkçe kaldı: ${kalan.slice(0, 6).join(' | ')}`);
        for (const f of fisler) bekle(f.lang === 'tr' && f.metin.includes('TOPLAM') && !/TOTAL|RECEIPT/.test(f.metin), `fiş şubenin dilinde değil (${f.kap}, lang=${f.lang}): ${f.metin.slice(0, 160)}`);
        // Aynı kişi, aynı satış, Türkçe ekran (müdürle karşılaştırılmaz: kapanmış satışın ödemelerini görmek role bağlı)
        await api.call('kasa', 'PATCH', '/auth/me/dil', { dil: null });
        const turkceEkran = await c.fis('tr', satis, 'kasiyer-tr-satis');
        await c.kabuk('tr');
        // Türkçe fişte tarih yazdırma anınındır: iki baskı arasında dakika ilerleyebilir, yalnız saat eşitlenir
        const saatsiz = (l) => l.map((f) => f.html.replace(/\b\d{2}:\d{2}\b/g, '00:00'));
        const [a, b] = [saatsiz(fisler), saatsiz(turkceEkran)];
        const fark = a.findIndex((x, k) => x !== b[k]);
        const yer = fark < 0 ? 0 : [...a[fark]].findIndex((h, k) => h !== b[fark]?.[k]);
        bekle(a.length === b.length && fark < 0, `İngilizce ve Türkçe ekrandan basılan fiş aynı değil (${a.length}/${b.length}): ${a[fark]?.slice(yer - 40, yer + 60)} ≠ ${b[fark]?.slice(yer - 40, yer + 60)}`);
        await api.call('kasa', 'PATCH', '/auth/me/dil', { dil: 'en' });
      });

      await step('kafe: kasiyerin hata iletisi de İngilizce (kayıtlı telefon)', async () => {
        await page.goto(`${server.base}/musteriler`, { waitUntil: 'domcontentloaded' });
        await settle(page);
        await page.getByRole('button', { name: 'New customer', exact: true }).first().click({ timeout: 15_000 });
        const pencere = page.getByRole('dialog', { name: 'New customer' });
        await pencere.waitFor({ timeout: 15_000 });
        const kalan = await c.turkceKalan(pencere, veri);
        bekle(!kalan.length, `pencerede Türkçe kaldı: ${kalan.slice(0, 6).join(' | ')}`);
        await pencere.getByRole('textbox', { name: 'Full name' }).fill('Second Guest');
        await pencere.getByRole('textbox', { name: 'Phone' }).fill(MUSTERI.phone);
        await pencere.getByRole('button', { name: 'Save customer', exact: true }).click({ timeout: 15_000 });
        await page.getByText(`This phone number is registered to ${MUSTERI.name}`, { exact: true }).first().waitFor({ timeout: 15_000 });
        // Bilerek alınan 409
        problems.splice(0, problems.length, ...problems.filter((x) => !/409/.test(x)));
        await c.denetle('hata-en');
        await page.keyboard.press('Escape');
        await pencere.waitFor({ state: 'detached', timeout: 15_000 });
      });

      await step('kafe: kilitleyince giriş ekranı Türkçe; seçmemiş müdür Türkçe görür', async () => {
        await c.kilitle('en');
        await c.girisEkrani('tr');
        await c.gir('mudur');
        await c.kabuk('tr');
        await c.denetle('mudur-tr');
        await page.keyboard.press('Escape');
        await page.waitForTimeout(300);
        await c.kilitle('tr');
      });

      await step('kafe: girişte EN seçen garson oturumda Türkçe görür ve bir kez sorulur; yanıtlamadan kilitleyince soru kalkar', async () => {
        await c.giriseDon();
        await c.dilSec('tr', 'en');
        await c.girisEkrani('en');
        await c.denetle('giris-en');
        await c.gir('garson');
        await c.kabuk('tr');
        await page.getByText(TEKLIF.en, { exact: true }).waitFor({ timeout: 15_000 });
        await c.denetle('teklif');
        await c.kilitle('tr');
        await c.girisEkrani('en');
        await page.getByText(TEKLIF.en, { exact: true }).waitFor({ state: 'detached', timeout: 3000 });
        bekle(!(await kisi(api, 'garson')).dil, 'yanıtlanmayan soru garsonun kaydına yazıldı');
        await c.gir('mudur');
        await c.kabuk('tr');
        await page.waitForTimeout(500);
        bekle(!(await page.getByText(TEKLIF.en, { exact: true }).count()), 'düğmeyi kullanmayan müdüre soruldu');
        await c.kilitle('tr');
      });

      await step('kafe: garson soruyu kabul edince ekran hemen İngilizce, seçim kaydında; müdürün ekranı Türkçe', async () => {
        await c.giriseDon();
        await c.dilSec('en', 'tr');
        await c.girisEkrani('tr');
        await c.dilSec('tr', 'en');
        await c.girisEkrani('en');
        await c.gir('garson');
        await page.getByRole('button', { name: TEKLIF.evet, exact: true }).click({ timeout: 15_000 });
        await c.kabuk('en');
        await until(async () => (await kisi(api, 'garson')).dil === 'en', 5000, 'seçim garsonun kaydına yazılmadı');
        await c.kilitle('en');
        await c.gir('mudur');
        await c.kabuk('tr');
        await c.kilitle('tr');
      });

      await step('kafe: Araçlar › "Bu cihazın dili" kendi dili olan patronun ekranını değiştirmez, seçmemiş müdür onu görür', async () => {
        await c.giriseDon();
        await c.gir('patron');
        await c.kabuk('tr');
        await c.araclar('tr');
        await c.dilSec('tr', 'tr');
        await until(async () => (await kisi(api, 'patron')).dil === 'tr', 5000, 'patronun seçimi kaydına yazılmadı');
        await c.dilSec('tr', 'en', KABUK.tr.cihaz);
        await page.waitForTimeout(300);
        await c.kabuk('tr');
        await c.denetle('araclar');
        await page.keyboard.press('Escape');
        await page.waitForTimeout(400);
        await c.kilitle('tr');
        await c.gir('mudur');
        await c.kabuk('en');
        const cekmece = await c.araclar('en');
        bekle((await kisi(api, 'mudur')).dil === undefined, 'cihazın dili müdürün kaydına yazıldı');
        const kalan = await c.turkceKalan(cekmece, veri);
        bekle(!kalan.length, `çekmecede Türkçe kaldı: ${kalan.slice(0, 6).join(' | ')}`);
      });
    } finally {
      step.sayfa(null);
      await context.close();
    }

    await kafeEkranlari(browser, step, { api, base: server.base, boot, veri });

    for (const viewport of ['telefon', 'kucuk-telefon']) {
      await step(`kafe: Yönetim › Personel'den garsonun dili (${viewport})`, async () => {
        const garson = await kisi(api, 'garson');
        const yeni = viewport === 'telefon' ? null : 'en';
        const ac = await openContext(browser, viewport, api.tokens.patron);
        const t = cihaz(ac.page, ac.problems, server.base, viewport, viewport);
        try {
          await ac.page.goto(`${server.base}/yonetim/personel?kisi=${garson.id}`, { waitUntil: 'domcontentloaded' });
          await settle(ac.page);
          const secim = ac.page.getByRole('combobox', { name: 'Ekran dili' });
          await secim.waitFor({ timeout: 15_000 });
          bekle((await secim.inputValue()) === (garson.dil ?? ''), `seçili dil ${await secim.inputValue()}, kayıtta ${garson.dil}`);
          await secim.scrollIntoViewIfNeeded();
          await t.denetle('personel');
          await secim.selectOption(yeni ?? '');
          await ac.page.getByRole('button', { name: 'Kaydet', exact: true }).last().click({ timeout: 15_000 });
          await until(async () => ((await kisi(api, 'garson')).dil ?? null) === yeni, 5000, 'dil kayda geçmedi');
        } finally {
          await ac.context.close();
        }
      });
    }
    // Uzun İngilizce etiketler dar ekranda ve koyu temada
    await api.call('patron', 'PATCH', '/auth/me/dil', { dil: 'en' });
    for (const viewport of ['telefon', 'kucuk-telefon', 'koyu', 'koyu-telefon']) {
      await step(`kafe: Araçlar, personel çekmecesi ve girişteki soru İngilizce (${viewport})`, async () => {
        const patron = await openContext(browser, viewport, api.tokens.patron);
        const c = cihaz(patron.page, patron.problems, server.base, viewport, `${viewport}-en`);
        try {
          const { page } = patron;
          await page.goto(`${server.base}/siparisler`, { waitUntil: 'domcontentloaded' });
          await settle(page);
          await page.getByRole('button', { name: /( menu$| menu · Tools$|^Tools$)/ }).filter({ visible: true }).first().click({ timeout: 15_000 });
          const araclar = page.getByRole('dialog', { name: KABUK.en.araclar, exact: true });
          await araclar.waitFor({ timeout: 15_000 });
          await page.waitForTimeout(400);
          await c.denetle('araclar');
          await araclar.getByRole('group', { name: KABUK.en.cihaz, exact: true }).scrollIntoViewIfNeeded();
          await c.denetle('araclar-dil');
          const kalan = await c.turkceKalan(araclar, veri);
          await page.goto(`${server.base}/yonetim/personel?kisi=${(await kisi(api, 'garson')).id}`, { waitUntil: 'domcontentloaded' });
          await settle(page);
          const secim = page.getByRole('combobox', { name: 'Screen language' });
          await secim.waitFor({ timeout: 15_000 });
          await c.denetle('personel');
          await secim.scrollIntoViewIfNeeded();
          await c.denetle('personel-dil');
          kalan.push(...(await c.turkceKalan(page.getByRole('dialog').filter({ has: secim }), veri)));
          bekle(!kalan.length, `İngilizcede Türkçe kaldı: ${kalan.slice(0, 6).join(' | ')}`);
        } finally {
          await patron.context.close();
        }
        const giris = await openContext(browser, viewport, null);
        const g = cihaz(giris.page, giris.problems, server.base, viewport, `${viewport}-en`);
        try {
          await giris.page.goto(`${server.base}/giris`, { waitUntil: 'domcontentloaded' });
          await settle(giris.page);
          await g.dilSec('tr', 'en');
          await g.girisEkrani('en');
          await g.denetle('giris');
          await g.gir('mudur');
          await giris.page.getByText(TEKLIF.en, { exact: true }).waitFor({ timeout: 15_000 });
          await g.denetle('teklif');
        } finally {
          await giris.context.close();
        }
      });
    }
    await step('kafe: İngilizce seçmiş patronun kafeye özgü yönetim ekranları İngilizce (yazarkasa, paket, masa planı, seçenekler, mal girişi)', async () => {
      await api.call('patron', 'PATCH', '/auth/me/dil', { dil: 'en' });
      const tam = await api.call('patron', 'GET', '/bootstrap');
      const adlar = [...veri, ...OZGUN_TERIMLER, ...MUSTERI_EKRANI_METNI, ...[...tam.sections, ...tam.tables, ...tam.stations].map((x) => x.name), ...tam.optionGroups.flatMap((g) => [g.name, ...g.items.map((o) => o.name)]), tam.branchName].filter(Boolean);
      const bolumler = ['yazarkasa', 'platformlar', 'masa-plani', 'secenekler', 'mal-girisi', 'musteri-ekrani', 'entegrasyon', 'baglanti-bilgileri'].map((x) => `/yonetim/${x}`);
      await yonetimGez(browser, server.base, api.tokens.patron, 'bilgisayar', 'kafe-en', bolumler, adlar);
    });
    for (const viewport of ['telefon', 'bilgisayar']) {
      await step(`kafe: Yardım İngilizce (${viewport})`, async () => {
        const { context, page, problems } = await openContext(browser, viewport, api.tokens.patron);
        const c = cihaz(page, problems, server.base, viewport, `${viewport}-en`);
        try {
          await page.goto(`${server.base}/yardim`, { waitUntil: 'domcontentloaded' });
          await settle(page);
          await page.getByRole('heading', { name: 'Terms', exact: true }).first().waitFor({ timeout: 15_000 });
          await page.getByRole('button', { name: 'How do I open the day?' }).click({ timeout: 15_000 });
          await page.waitForTimeout(400);
          await c.denetle('yardim');
          const kalan = await c.turkceKalan(page.locator('main').first(), veri);
          await page.getByRole('searchbox', { name: 'Search questions' }).fill('printer');
          await page.getByRole('button', { name: 'How do I set up the receipt printer?' }).waitFor({ timeout: 5000 });
          await c.denetle('yardim-arama');
          bekle(!kalan.length, `İngilizcede Türkçe kaldı: ${kalan.slice(0, 6).join(' | ')}`);
        } finally {
          await context.close();
        }
      });
    }
    await step("kafe: Raporlar'dan inen CSV'nin başlıkları ekranın dilinde, satırları aynı", async () => {
      const indir = async (dil) => {
        await api.call('patron', 'PATCH', '/auth/me/dil', { dil });
        const { context, page } = await openContext(browser, 'bilgisayar', api.tokens.patron);
        try {
          await page.goto(`${server.base}/raporlar`, { waitUntil: 'domcontentloaded' });
          await settle(page);
          await page.getByRole('tab', { name: dil === 'en' ? 'Products' : 'Ürünler', exact: true }).filter({ visible: true }).first().click({ timeout: 15_000 });
          const [dosya] = await Promise.all([page.waitForEvent('download', { timeout: 15_000 }), page.getByRole('button', { name: /CSV/ }).filter({ visible: true }).first().click({ timeout: 15_000 })]);
          return readFileSync(await dosya.path(), 'utf8').split('\r\n');
        } finally {
          await context.close();
        }
      };
      const [tr, en] = [await indir('tr'), await indir('en')];
      bekle(tr[0] === '\uFEFFÜrün;Boy;Kategori;Adet;Ciro;Pay %;İkram adet;İptal adet', `Türkçe başlık değişti: ${tr[0]}`);
      bekle(en[0] === '\uFEFFProduct;Size;Category;Qty;Sales;Share %;Free qty;Cancelled qty', `İngilizce başlık: ${en[0]}`);
      bekle(tr.length > 2 && JSON.stringify(tr.slice(1)) === JSON.stringify(en.slice(1)), 'satırlar iki dilde aynı değil');
    });
  } catch (e) {
    const ileti = String(e?.message ?? e).split('\n')[0];
    await step('kafe: kurulum', () => Promise.reject(new Error(ileti)));
  } finally {
    await server.stop();
  }
}

/** `geri` gün önceki iş günü; 05:00'te döner (shared/time.ts businessDate) */
const gun = (geri) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul' }).format(Date.now() - 5 * 3600_000 - geri * 86400_000);

/** Kafe şubesinin sahte paneli: malzeme listesi (`v=2` ile iki günün fatura kalemleri) ve mal girişi; gelen istekleri saklar */
function sahteKafePaneli(port) {
  const istekler = [];
  const items = [
    { id: 12, name: 'Örnek Süt', category: 'Süt ürünleri', units: [{ unit: 'LT', factor: 1000 }, { unit: 'ml', factor: 1 }] },
    { id: 57, name: 'Örnek Çekirdek', category: 'Kahve', units: [{ unit: 'KG', factor: 1000 }, { unit: 'gr', factor: 1 }] },
  ];
  /** Fatura kalemi deftere girmiş malzemeler: bugün ve dün */
  const fatura = [[57], [12]];
  const server = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      const url = new URL(req.url ?? '/', 'http://x');
      const send = (status, body) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
      istekler.push({ method: req.method, yol: `${url.pathname}${url.search}`, body: raw ? JSON.parse(raw) : null });
      if (url.pathname === '/api/panel/pos/stok/malzemeler') {
        const v2 = Number(url.searchParams.get('v')) >= 2;
        return send(200, { version: 1, now: new Date().toISOString(), faturali: false, items, ...(v2 ? { faturaKalemleri: fatura.map((malzemeler, geri) => ({ gun: gun(geri), malzemeler })) } : {}) });
      }
      if (url.pathname === '/api/panel/pos/stok/giris') return send(200, { ok: true, kayit: 1, tekrar: false });
      return send(404, { error: 'not_found' });
    });
  });
  return { istekler, fatura, adlar: items.flatMap((i) => [i.name, i.category]), listen: () => new Promise((ok) => server.listen(port, '127.0.0.1', ok)), close: () => new Promise((ok) => server.close(() => ok())) };
}

const MAL_GIRISI = {
  tr: { ara: 'Malzeme ara', miktar: (ad) => `${ad} miktarı`, yaz: 'Panele yaz', uyari: 'Bu gün bu malzemenin fatura kalemi deftere girdi', not: /^Giriş \d+ \S+ gününe yazılır\. Faturalı malı yeniden girmeyin, iki kez sayılır$/ },
  en: { ara: 'Search ingredients', miktar: (ad) => `${ad} quantity`, yaz: 'Write to the panel', uyari: 'An invoice line for this ingredient went into the ledger on this day', not: /^The entry is dated \d+ \S+\. Don’t enter invoiced goods again, they’d be counted twice$/ },
};

/** Panele bağlı kafede mal girişi: fatura kalemi uyarısı (docs/03-ENTEGRASYON.md §4.14) */
async function kafeMalGirisi(browser, step) {
  const port = await freePort();
  const panel = sahteKafePaneli(port);
  await panel.listen();
  const server = await startServer({ env: { LAFMALIYET_URL: `http://127.0.0.1:${port}`, LAFMALIYET_SYNC_SECRET: 'k'.repeat(40) } });
  try {
    const api = apiClient(server.base);
    await api.loginAll();
    // Kurulum modunda giriş gönderilmez; yeni kurulum şubesiz açılır
    await api.call('patron', 'PUT', '/admin/settings', { demoMode: false, branchId: 'marina' });
    await api.call('patron', 'PUT', '/okc/settings', { provider: 'kapali' });
    const girisler = () => panel.istekler.filter((i) => i.method === 'POST' && i.yol.startsWith('/api/panel/pos/stok/giris'));
    for (const [dil, viewport] of [['tr', 'kucuk-telefon'], ['en', 'kucuk-telefon'], ['tr', 'tablet'], ['en', 'tablet'], ['tr', 'bilgisayar'], ['en', 'bilgisayar']]) {
      await step(`kafe: mal girişinde fatura kalemi uyarısı (${dil}, ${viewport}); giriş yine yazılır`, async () => {
        const T = MAL_GIRISI[dil];
        await api.call('mudur', 'PATCH', '/auth/me/dil', { dil });
        const { context, page, problems } = await openContext(browser, viewport, api.tokens.mudur);
        step.sayfa(page);
        const c = cihaz(page, problems, server.base, viewport, `mal-girisi-${dil}-${viewport}`);
        const sec = async (ad) => {
          await page.getByRole('searchbox', { name: T.ara }).fill(ad, { timeout: 15_000 });
          await page.getByRole('button', { name: new RegExp(`^${ad}`) }).click({ timeout: 15_000 });
        };
        try {
          await page.goto(`${server.base}/yonetim/mal-girisi`, { waitUntil: 'domcontentloaded' });
          await settle(page);
          const uyari = page.getByText(T.uyari, { exact: true });
          await sec('Örnek Süt');
          await page.getByLabel(T.miktar('Örnek Süt'), { exact: true }).fill('3', { timeout: 15_000 });
          bekle((await uyari.count()) === 0, 'fatura kalemi olmayan malzemede uyarı çıktı');
          await c.denetle('uyarisiz');
          await sec('Örnek Çekirdek');
          // Malzeme seçilir seçilmez, miktar yazılmadan
          await uyari.first().waitFor({ timeout: 15_000 });
          bekle((await uyari.count()) === 1, 'uyarı yalnız kendi satırında olmalı');
          bekle(T.not.test(await uyari.locator('xpath=following-sibling::*[1]').innerText()), 'uyarının açıklaması beklenen metin değil');
          await page.getByLabel(T.miktar('Örnek Çekirdek'), { exact: true }).fill('2', { timeout: 15_000 });
          const yaz = page.getByRole('button', { name: T.yaz, exact: true });
          bekle(!(await yaz.isDisabled()), 'uyarı kaydı kapattı');
          await uyari.scrollIntoViewIfNeeded();
          if (dil === 'en') {
            // Kişinin adı ve ad rozetindeki baş harfleri veridir
            const kalan = await c.turkceKalan(page.locator('main').first(), [...panel.adlar, 'Müdür', 'MÜ']);
            bekle(!kalan.length, `İngilizcede Türkçe kaldı: ${kalan.slice(0, 6).join(' | ')}`);
          }
          await c.denetle('uyarili');
          const once = girisler().length;
          await yaz.click({ timeout: 15_000 });
          await until(async () => girisler().length === once + 1, 10_000, 'giriş panele gitmedi');
          const govde = girisler().at(-1).body;
          bekle(JSON.stringify(Object.keys(govde).sort()) === JSON.stringify(['anahtar', 'gun', 'kalemler', 'kisi', 'sube']), `girişin alanları değişti: ${Object.keys(govde).join(', ')}`);
          bekle(govde.kalemler.length === 2, 'girişin kalemleri eksik');
          await uyari.waitFor({ state: 'detached', timeout: 10_000 });
        } finally {
          step.sayfa(null);
          await context.close();
        }
      });
    }
    await step('kafe: malzeme listesi form açılışı başına en çok bir kez istenir, seviyesi sorguda', async () => {
      // Tam sayı tests/stok-girisi-fatura-uyarisi.test.ts'te: burada altı açılış 5 dakikayı aşarsa liste yenilenebilir
      const liste = panel.istekler.filter((i) => i.yol.startsWith('/api/panel/pos/stok/malzemeler'));
      bekle(liste.length >= 1 && liste.length <= 6 && liste.every((i) => i.yol.endsWith('?sube=marina&v=2')), `istekler: ${liste.map((i) => i.yol).join(', ')}`);
    });
    await malGirisiGunu(browser, step, server, api, panel);
  } catch (e) {
    const ileti = String(e?.message ?? e).split('\n')[0];
    await step('kafe mal girişi: kurulum', () => Promise.reject(new Error(ileti)));
  } finally {
    await server.stop();
    await panel.close();
  }
}

/**
 * Mal girişi ekranı açıkken ya da başka ekrandan dönünce uyarı, girişin o an yazılacağı günü izler. Saat değiştirilemediği için
 * açık günün tarihi ve kasadaki listenin yaşı veritabanında yazılır; tarayıcının saati sayfada ilerletilir
 */
async function malGirisiGunu(browser, step, server, api, panel) {
  const T = MAL_GIRISI.tr;
  const sqlite = new Database(join(server.dataDir, 'lafpos.db'));
  const acikGununTarihi = (date) => bekle(sqlite.prepare('UPDATE business_days SET date = ? WHERE closed_at IS NULL').run(date).changes === 1, 'açık gün bulunamadı');
  const listeIstekleri = () => panel.istekler.filter((i) => i.yol.startsWith('/api/panel/pos/stok/malzemeler')).length;
  const gunMetni = (g) => new Intl.DateTimeFormat('tr-TR', { timeZone: 'UTC', day: 'numeric', month: 'long' }).format(new Date(`${g}T12:00:00Z`));
  /** Formda uyarı yalnız `ad`ın satırında ve `g` gününü söylüyor */
  const uyariBekle = async (page, ad, g, durum) => {
    const uyarili = page.getByRole('listitem').filter({ has: page.getByText(T.uyari, { exact: true }) });
    const oku = async () => (await uyarili.allInnerTexts()).map((m) => m.replace(/\s+/g, ' '));
    await until(async () => {
      const m = await oku();
      return m.length === 1 && m[0].startsWith(ad) && m[0].includes(`Giriş ${gunMetni(g)} gününe yazılır`);
    }, 8000, `${durum}: uyarı ${ad} satırında ${g} gününü söylemeli`).catch(async (e) => Promise.reject(new Error(`${e.message}; ekranda: ${(await oku()).join(' || ') || 'uyarı yok'}`)));
  };
  const ekran = async (page, yol) => {
    await page.locator(`a[href="${yol}"]`).filter({ visible: true }).first().click({ timeout: 15_000 });
    await page.waitForURL((u) => u.pathname === yol, { timeout: 15_000 });
    await settle(page);
  };
  const malzemeleriSec = async (page) => {
    for (const ad of ['Örnek Süt', 'Örnek Çekirdek']) {
      await page.getByRole('searchbox', { name: T.ara }).fill(ad, { timeout: 15_000 });
      await page.getByRole('button', { name: new RegExp(`^${ad}`) }).click({ timeout: 15_000 });
      await page.getByLabel(T.miktar(ad), { exact: true }).fill('2', { timeout: 15_000 });
    }
  };
  const durak = (ad, fn, saat = false) =>
    step(ad, async () => {
      const { context, page } = await openContext(browser, 'bilgisayar', api.tokens.mudur);
      step.sayfa(page);
      try {
        if (saat) await page.clock.install();
        await page.goto(`${server.base}/yonetim/mal-girisi`, { waitUntil: 'domcontentloaded' });
        await settle(page);
        await fn(page);
      } finally {
        step.sayfa(null);
        await context.close();
      }
    });
  try {
    await api.call('mudur', 'PATCH', '/auth/me/dil', { dil: 'tr' });
    await api.call('mudur', 'POST', '/cash/day/open', { openingCash: 0 });

    await durak('kafe: form açıkken gün kapanıp açılınca uyarı yeni günün malzemesine geçer, panele istek gitmez', async (page) => {
      acikGununTarihi(gun(1));
      await page.reload({ waitUntil: 'domcontentloaded' });
      await settle(page);
      await malzemeleriSec(page);
      await uyariBekle(page, 'Örnek Süt', gun(1), 'dünün günü açıkken');
      const n = listeIstekleri();
      await api.call('mudur', 'POST', '/cash/day/close', { countedCash: 0 });
      await api.call('mudur', 'POST', '/cash/day/open', { openingCash: 0 });
      await uyariBekle(page, 'Örnek Çekirdek', gun(0), 'yeni gün açılınca');
      bekle(listeIstekleri() === n, 'gün değişince panele istek gitti');
      // Uyarının söylediği gün girişin yazıldığı gündür
      await page.getByRole('button', { name: T.yaz, exact: true }).click({ timeout: 15_000 });
      await until(async () => panel.istekler.at(-1)?.body?.gun === gun(0), 10_000, 'giriş yeni güne yazılmadı');
    });

    await durak('kafe: başka ekrandayken gün değişince Mal girişi yeni günün uyarısıyla açılır, panele istek gitmez', async (page) => {
      await malzemeleriSec(page);
      await uyariBekle(page, 'Örnek Çekirdek', gun(0), 'bugünün günü açıkken');
      const n = listeIstekleri();
      await ekran(page, '/yonetim/genel');
      acikGununTarihi(gun(1));
      await ekran(page, '/yonetim/mal-girisi');
      await malzemeleriSec(page);
      await uyariBekle(page, 'Örnek Süt', gun(1), 'ekrana dönünce');
      bekle(listeIstekleri() === n, 'ekrana dönünce panele istek gitti');
    });

    await durak(
      "kafe: 05:00'te gün olayı olmadan değişen gün açık formda da izlenir",
      async (page) => {
        await malzemeleriSec(page);
        await uyariBekle(page, 'Örnek Süt', gun(1), 'dünün günü açıkken');
        const n = listeIstekleri();
        acikGununTarihi(gun(0));
        await page.clock.fastForward('24:00:00');
        await uyariBekle(page, 'Örnek Çekirdek', gun(0), '05:00 geçince');
        bekle(listeIstekleri() === n, 'gün dönünce panele istek gitti');
      },
      true,
    );

    await durak(
      'kafe: Mal girişi yeniden açılınca kasadaki 5 dakikadan eski liste panelden yenilenir, yeni fatura uyarır',
      async (page) => {
        const n = listeIstekleri();
        panel.fatura[0] = [12];
        sqlite.prepare("UPDATE sync_state SET value = json_set(value, '$.at', json_extract(value, '$.at') - 360000) WHERE key = 'stok.malzemeler'").run();
        await ekran(page, '/yonetim/genel');
        // Tarayıcıdaki kopya 5 dakikadan genç, kasadaki eski: kasaya yine sorulur
        await page.clock.fastForward('02:00');
        await ekran(page, '/yonetim/mal-girisi');
        await malzemeleriSec(page);
        await uyariBekle(page, 'Örnek Süt', gun(0), 'ekran yeniden açılınca');
        bekle(listeIstekleri() === n + 1, `panele ${listeIstekleri() - n} liste isteği gitti, beklenen 1`);
      },
      true,
    );
  } finally {
    sqlite.close();
  }
}

/**
 * Kafenin satış ve bar ekranları İngilizce: garson telefonda sipariş alır, bar hazırlar, kasiyer hesabı böler ve yemek kartını
 * yazar. Her durakta görünen metinde Türkçe harf aranır (menü, masa ve kişi adları veridir) ve kayda giden ad denetlenir
 */
async function kafeEkranlari(browser, step, { api, base, boot, veri: ortak }) {
  const kisiler = ['garson', 'bar', 'kasa'];
  const eski = {};
  for (const kim of kisiler) {
    eski[kim] = (await api.call(kim, 'GET', '/auth/me')).dil ?? null;
    await api.call(kim, 'PATCH', '/auth/me/dil', { dil: 'en' });
  }
  const masa = boot.tables.filter((t) => t.kind !== 'oda')[3];
  // Bara düşen, tek boy, seçeneksiz ürün: tek dokunuşla sepete girer
  const istasyonu = (p) => p.stationId ?? boot.categories.find((k) => k.id === p.categoryId)?.stationId;
  const urun = boot.products.find((p) => p.active && !p.hidden && !p.isService && p.priceL == null && !p.optionGroupIds.length && istasyonu(p));
  const latte = boot.products.find((p) => p.name === 'Latte');
  const veri = [...ortak, ...boot.products.map((p) => p.shortName).filter(Boolean), ...[...boot.tables, ...boot.sections].map((x) => x.name), ...boot.optionGroups.flatMap((g) => [g.name, ...g.items.map((i) => i.name)])];
  const ekranda = async (viewport, kim, ad, fn) => {
    const { context, page, problems } = await openContext(browser, viewport, api.tokens[kim]);
    step.sayfa(page);
    const c = cihaz(page, problems, base, viewport, ad);
    const temiz = async (isim, kok = page.locator('body')) => {
      // Seçilen çip ve düğme rengini geçişle değiştirir: geçiş bitmeden okunurluk ölçülmez
      await page.waitForTimeout(400);
      const kalan = await c.turkceKalan(kok, veri);
      bekle(!kalan.length, `${isim}: İngilizcede Türkçe kaldı: ${kalan.slice(0, 8).join(' | ')}`);
      await c.denetle(isim);
    };
    const git = async (yol) => {
      await page.goto(`${base}${yol}`, { waitUntil: 'domcontentloaded' });
      await settle(page);
    };
    try {
      await fn({ page, temiz, git });
    } catch (e) {
      // Sayfa kapanmadan: düşen durağın ekranı ve yeri
      const yer = await page.evaluate(() => `${location.pathname}: ${document.body.innerText.replace(/\s+/g, ' ').slice(0, 200)}`).catch(() => '');
      await page.screenshot({ path: join(ROOT, `e2e/out/dil-${ad}-hata.png`) }).catch(() => null);
      throw new Error(`${String(e?.message ?? e).split('\n').slice(0, 3).join(' ')} [${yer}]`);
    } finally {
      step.sayfa(null);
      await context.close();
    }
  };
  let adisyon = null;

  await step('kafe: telefonda garson İngilizce masa açar, ürün ekler, bara gönderir', () =>
    ekranda('telefon', 'garson', 'garson-telefon', async ({ page, temiz, git }) => {
      await git('/masalar');
      await temiz('masalar');
      await page.getByRole('button', { name: new RegExp(`^${masa.name}\\b`) }).first().click({ timeout: 15_000 });
      await page.waitForURL(/\/adisyon\//, { timeout: 15_000 });
      const id = new URL(page.url()).pathname.split('/').pop();
      await page.getByPlaceholder('Search products').fill(urun.name);
      await page.getByRole('button', { name: new RegExp(`^${urun.shortName || urun.name}`) }).first().click({ timeout: 15_000 });
      await temiz('urunler');
      await page.getByRole('button', { name: 'Basket: 1 item', exact: false }).first().click({ timeout: 15_000 });
      await temiz('sepet');
      await page.getByRole('button', { name: /^Send to the bar \(1\)/ }).filter({ visible: true }).first().click({ timeout: 15_000 });
      await until(async () => (await api.call('garson', 'GET', `/orders/${id}`)).items.length === 1, 10_000, 'sipariş kasaya yazılmadı');
      adisyon = await api.call('garson', 'GET', `/orders/${id}`);
      bekle(adisyon.items[0].productId === urun.id, `beklenen ürün değil: ${adisyon.items[0].name}`);
    }),
  );

  await step('kafe: bar ekranı İngilizce; fiş başlar, hazır olur, teslim edilir', () =>
    ekranda('tablet', 'bar', 'bar', async ({ page, temiz, git }) => {
      bekle(adisyon, 'garsonun siparişi yok');
      await git('/mutfak');
      const fis = page.getByRole('article').filter({ hasText: masa.name }).first();
      await fis.waitFor({ timeout: 15_000 });
      await temiz('fisler');
      await fis.getByRole('button', { name: 'Start', exact: true }).click({ timeout: 15_000 });
      await fis.getByRole('button', { name: 'All ready', exact: true }).click({ timeout: 15_000 });
      await page.getByRole('radio', { name: /^Ready/ }).or(page.getByRole('tab', { name: /^Ready/ })).or(page.getByRole('button', { name: /^Ready/ })).filter({ visible: true }).first().click({ timeout: 15_000 });
      await temiz('hazir');
      await page.getByRole('button', { name: /Handed over/ }).filter({ visible: true }).first().click({ timeout: 15_000 });
      await until(async () => (await api.call('kasa', 'GET', `/orders/${adisyon.id}`)).items.every((i) => i.status === 'servis'), 10_000, 'kalem teslim edilmedi');
    }),
  );

  await step('kafe: kasiyer hesabı İngilizce böler, payları elle görür ve nakit alır; ödeme kayıtta kendi adıyla', () =>
    ekranda('tablet', 'kasa', 'bolme', async ({ page, temiz, git }) => {
      const o = await api.call('kasa', 'POST', '/orders', { type: 'tezgah' });
      await api.call('kasa', 'POST', `/orders/${o.id}/items`, { items: [{ productId: latte.id, size: 'M', qty: 2 }] });
      await git(`/adisyon/${o.id}`);
      await temiz('adisyon');
      await page.getByRole('button', { name: /^Pay · / }).first().click({ timeout: 15_000 });
      const pencere = page.getByRole('dialog', { name: /^Payment · / });
      await pencere.waitFor({ timeout: 15_000 });
      await pencere.getByRole('button', { name: 'Split', exact: true }).click({ timeout: 15_000 });
      await temiz('kac-kisi', pencere);
      await pencere.getByRole('button', { name: '2 people', exact: true }).click({ timeout: 15_000 });
      await pencere.getByText('Share 1 · next').waitFor({ timeout: 15_000 });
      await temiz('paylar', pencere);
      await pencere.getByRole('button', { name: 'Manual', exact: true }).click({ timeout: 15_000 });
      await pencere.getByRole('textbox', { name: 'Amount of share 1' }).waitFor({ timeout: 15_000 });
      await temiz('elle', pencere);
      await pencere.getByRole('button', { name: 'Equal', exact: true }).click({ timeout: 15_000 });
      await pencere.getByRole('button', { name: 'Cash', exact: true }).click({ timeout: 15_000 });
      await pencere.getByRole('button', { name: 'Exact', exact: true }).click({ timeout: 15_000 });
      await pencere.getByRole('button', { name: /^Take .* · Cash$/ }).click({ timeout: 15_000 });
      await page.getByRole('button', { name: 'Next share', exact: true }).waitFor({ timeout: 15_000 });
      await temiz('pay-sonucu');
      const odeme = (await api.call('kasa', 'GET', `/orders/${o.id}`)).payments[0];
      bekle(odeme?.methodName === 'Nakit' && odeme.shareNo === 1 && odeme.shareOf === 2, `pay kayda beklendiği gibi yazılmadı: ${JSON.stringify(odeme)}`);
    }),
  );

  await step('kafe: telefondan alınan yemek kartında onay İngilizce; "Yes, I have" ödemeyi yazar', () =>
    ekranda('tablet', 'kasa', 'yemek-karti', async ({ page, temiz, git }) => {
      const kart = boot.paymentMethods.find((m) => m.kind === 'yemek' && m.collectVia === 'harici');
      bekle(kart, 'telefondan alınan yemek kartı yok');
      const o = await api.call('kasa', 'POST', '/orders', { type: 'tezgah' });
      await api.call('kasa', 'POST', `/orders/${o.id}/items`, { items: [{ productId: latte.id, size: 'M', qty: 1 }] });
      await git(`/adisyon/${o.id}`);
      await page.getByRole('button', { name: /^Pay · / }).first().click({ timeout: 15_000 });
      const pencere = page.getByRole('dialog', { name: /^Payment · / });
      await pencere.getByRole('button', { name: kart.name, exact: true }).click({ timeout: 15_000 });
      await temiz('secildi', pencere);
      await pencere.getByRole('button', { name: new RegExp(`^Take .* · ${kart.name}$`) }).click({ timeout: 15_000 });
      const onay = page.getByRole('dialog', { name: 'Are you sure you’ve taken the payment?', exact: true });
      await onay.waitFor({ timeout: 15_000 });
      await temiz('onay', onay);
      await onay.getByRole('button', { name: 'Yes, I have', exact: true }).click({ timeout: 15_000 });
      await page.getByRole('heading', { name: 'Bill closed' }).waitFor({ timeout: 15_000 });
      // Kapanan satışın ödemelerini kör kasadaki kasiyer görmez: kaydı patron okur
      const son = await api.call('patron', 'GET', `/orders/${o.id}`);
      bekle(son.status === 'kapali' && son.payments[0]?.methodName === kart.name, `yemek kartı ödemesi yazılmadı: ${son.status} ${JSON.stringify(son.payments)}`);
    }),
  );

  for (const kim of kisiler) await api.call(kim, 'PATCH', '/auth/me/dil', { dil: eski[kim] });
}

/** Sahte panel: mağaza profili, personel listesi ve bağlı müdürün panel hesabının dili */
function fakePanel(port) {
  const sorular = [];
  const server = createServer((req, res) => {
    req.resume();
    req.on('end', () => {
      const url = new URL(req.url ?? '/', 'http://x');
      const send = (status, body) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
      if (req.method === 'POST' && url.pathname === '/api/asilpos/kurulum') return send(200, { ok: true, sube: { id: 'westlands', ad: 'Westlands' }, baglanti: {}, profil: PROFIL });
      if (req.method === 'GET' && url.pathname === '/api/panel/pos/baglanti') {
        sorular.push(url.searchParams.get('kdil'));
        return send(200, { ok: true, profil: PROFIL, kisiDilleri: { 's:7': 'tr' } });
      }
      if (req.method === 'GET' && url.pathname === '/api/panel/pos/personel') return send(200, { version: 1, now: new Date().toISOString(), sube: url.searchParams.get('sube'), items: [{ ref: 's:7', name: 'Store Manager', active: true, account: null }] });
      return send(404, { ok: false, error: 'not_found' });
    });
  });
  return { sorular, listen: () => new Promise((ok) => server.listen(port, '127.0.0.1', ok)), close: () => new Promise((ok) => server.close(() => ok())) };
}

/** Kenya mağazası: Türkçe gören kasiyer, İngilizce fiş; panelden gelen dil ve kasadaki seçimin önceliği */
async function magaza(browser, step) {
  const port = await freePort();
  const fake = fakePanel(port);
  await fake.listen();
  const adres = `http://127.0.0.1:${port}`;
  const server = await startServer({
    jobs: true,
    env: { LAFMALIYET_URL: adres, LAFMALIYET_SYNC_SECRET: 'd'.repeat(40) },
    prepare: (dataDir) => writeFileSync(join(dataDir, 'kurulum-kodu.json'), JSON.stringify({ adres, kod: 'Dil_kurulumu-'.repeat(3) })),
  });
  try {
    const api = apiClient(server.base);
    const gir = async (who) => (api.tokens[who] = (await api.call('', 'POST', '/auth/login', { pin: PINS[who] })).token);
    await gir('patron');
    const boot = await until(
      async () => {
        const b = await api.call('patron', 'GET', '/bootstrap');
        return b.profil?.isTuru === 'perakende' && b.paymentMethods.some((m) => m.name === 'M-Pesa') ? b : null;
      },
      20_000,
      'mağaza profili uygulanmadı',
    );
    await gir('kasa');
    await gir('mudur');
    const kat = await api.call('patron', 'POST', '/admin/categories', { name: 'Bedding', color: '#3f6b8a' });
    const yastik = await api.call('patron', 'POST', '/admin/products', { categoryId: kat.id, name: 'Cotton Pillow', price: 189_000, kdvRate: 16 });
    await api.call('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
    const satis = await api.call('kasa', 'POST', '/orders', { type: 'tezgah' });
    const dolu = await api.call('kasa', 'POST', `/orders/${satis.id}/items`, { items: [{ productId: yastik.id, qty: 1 }] });
    await api.call('kasa', 'POST', `/orders/${satis.id}/payments`, { methodId: boot.paymentMethods.find((m) => m.name === 'Cash').id, amount: dolu.total });
    await api.call('kasa', 'PATCH', '/auth/me/dil', { dil: 'tr' });
    await api.call('patron', 'PATCH', `/admin/users/${(await kisi(api, 'mudur')).id}`, { staffRef: 's:7' });
    await until(() => api.call('patron', 'POST', '/admin/baglanti/panelden-al'), 20_000, 'bağlantı sorusu yapılamadı');

    const { context, page, problems } = await openContext(browser, 'bilgisayar', null);
    step.sayfa(page);
    const c = cihaz(page, problems, server.base, 'bilgisayar', 'magaza');
    try {
      await step('mağaza: giriş ekranı şubenin dilinde; Türkçe seçmiş kasiyer Türkçe görür, fişi İngilizce basılır', async () => {
        await page.goto(`${server.base}/giris`, { waitUntil: 'domcontentloaded' });
        await settle(page);
        await c.girisEkrani('en');
        await c.gir('kasa');
        await c.kabuk('tr');
        const fisler = await c.fis('tr', satis, 'kasiyer-tr-satis');
        for (const f of fisler) bekle(f.lang === 'en' && f.metin.includes('TOTAL') && !/TOPLAM|FİŞ|Tarih/.test(f.metin), `fiş şubenin dilinde değil (${f.kap}, lang=${f.lang}): ${f.metin.slice(0, 160)}`);
        await page.keyboard.press('Escape');
        await page.waitForTimeout(300);
        await c.kilitle('tr');
        await c.girisEkrani('en');
      });

      await step('mağaza: panel hesabı Türkçe olan bağlı müdür Türkçe görür; kasada İngilizce seçince onunki geçer', async () => {
        await c.giriseDon();
        await until(async () => (await kisi(api, 'mudur')).panelDil === 'tr', 10_000, 'panelin dili müdüre gelmedi');
        await c.gir('mudur');
        await c.kabuk('tr');
        await c.araclar('tr');
        await c.dilSec('tr', 'en');
        await until(async () => (await kisi(api, 'mudur')).dil === 'en', 5000, 'müdürün seçimi yazılmadı');
        await page.keyboard.press('Escape');
        await page.waitForTimeout(400);
        await c.kabuk('en');
        await page.reload({ waitUntil: 'domcontentloaded' });
        await settle(page);
        await c.kabuk('en');
        // Panelin dilini öğrenen kasa sonraki soruda kaç kişide durduğunu söyler
        // Elle sorma en sık yarım dakikada bir: kurulumdakinin üstünden süre geçince yanıt verir
        await until(() => api.call('patron', 'POST', '/admin/baglanti/panelden-al'), 45_000, 'ikinci bağlantı sorusu yapılamadı');
        bekle(fake.sorular.at(-1) === '1', `sorudaki kdil ${fake.sorular.at(-1)}`);
        await c.denetle('mudur-en');
        await c.kilitle('en');
      });

      await step('mağaza: dilini seçmemiş patron şubenin dilinde; Personel panelden gelen dili söyler', async () => {
        await c.giriseDon();
        await c.gir('patron');
        await c.kabuk('en');
        await api.call('mudur', 'PATCH', '/auth/me/dil', { dil: null });
        await page.goto(`${server.base}/yonetim/personel?kisi=${(await kisi(api, 'mudur')).id}`, { waitUntil: 'domcontentloaded' });
        await settle(page);
        await page.getByText(/^From the panel account: Türkçe/).waitFor({ timeout: 15_000 });
        await c.denetle('personel-panelden');
      });

      await step('mağaza: patronun yönetim ekranlarının hepsi İngilizce; Kurulum kartı mağazanın sözüyle', async () => {
        await page.goto(`${server.base}/yonetim/genel`, { waitUntil: 'domcontentloaded' });
        await settle(page);
        const bolumler = [...new Set(await page.locator('a[href^="/yonetim/"]').evaluateAll((l) => l.map((a) => new URL(a.href).pathname)))];
        bekle(bolumler.length >= 10 && !bolumler.includes('/yonetim/yazarkasa') && !bolumler.includes('/yonetim/masa-plani'), `mağazanın bölümleri: ${bolumler.join(', ')}`);
        const veri = [...boot.users.map((u) => u.name), boot.settings.businessName, boot.branch?.name, 'Türkçe'].filter(Boolean);
        const kart = async (yol, sayfa) => {
          if (yol !== '/yonetim/genel') return;
          const metin = await sayfa.locator('main').first().innerText();
          for (const x of ['Setup', 'Staff and PINs', 'Receipt printing', 'Trial sale', 'Start live use']) bekle(metin.includes(x), `Kurulum kartında "${x}" yok`);
          bekle(!/\b(bill|table|floor plan|kitchen)\b/i.test(metin), `mağazanın Genel bakış'ında kafe sözü var: ${metin.match(/.{0,40}\b(bill|table|floor plan|kitchen)\b.{0,40}/i)?.[0]}`);
        };
        // İki boy da gezilir, eksikler birlikte söylenir
        const eksik = [];
        for (const v of ['bilgisayar', 'telefon']) await yonetimGez(browser, server.base, api.tokens.patron, v, `magaza-${v}`, bolumler, veri, kart, true).catch((e) => eksik.push(`${v}: ${e.message}`));
        bekle(!eksik.length, eksik.join(' ;; '));
      });

      // Uyarı ve denetim kaydı doğuran işlerle: ödenmez, indirim, kalem iptali, iade, kasadan harcama, satış iptali
      await step('mağaza: patronun, kasanın ve raporların ekranları 320 px telefonda ve bilgisayarda İngilizce', async () => {
        const sat = async (qty) => {
          const o = await api.call('kasa', 'POST', '/orders', { type: 'tezgah' });
          return api.call('kasa', 'POST', `/orders/${o.id}/items`, { items: [{ productId: yastik.id, qty }] });
        };
        const o = await sat(3);
        await api.call('mudur', 'POST', `/orders/${o.id}/discount`, { type: 'percent', value: 10, reason: 'Personel' });
        await api.call('mudur', 'POST', `/orders/${o.id}/items/${o.items[0].id}/void`, { reason: 'Yanlış giriş', qty: 1 });
        const kalan = await api.call('kasa', 'GET', `/orders/${o.id}`);
        await api.call('kasa', 'POST', `/orders/${o.id}/payments`, { methodId: boot.paymentMethods.find((m) => m.name === 'Cash').id, amount: kalan.total });
        const kapanan = await api.call('mudur', 'GET', `/orders/${o.id}`);
        await api.call('mudur', 'POST', `/orders/${o.id}/refund-items`, { items: [{ itemId: kapanan.items.find((i) => i.status !== 'iptal').id, qty: 1 }], reason: 'Müşteri iade etti' });
        await api.call('mudur', 'POST', `/orders/${(await sat(1)).id}/cancel`, { reason: 'Müşteri vazgeçti' });
        await api.call('mudur', 'POST', '/cash/movements', { kind: 'harcama', amount: 20_000, description: 'Tape' });
        const veri = [...boot.users.map((u) => u.name), boot.settings.businessName, boot.branch?.name, ...OZGUN_TERIMLER].filter(Boolean);
        const eksik = [];
        for (const v of ['kucuk-telefon', 'bilgisayar'])
          await yonetimGez(browser, server.base, api.tokens.patron, v, `magaza-kasa-${v}`, ['/patron', '/raporlar', '/kasa', '/siparisler', '/musteriler', '/iade', '/yardim', '/yonetim/denetim', '/yonetim/odeme', '/yonetim/menu'], veri, undefined, true).catch((e) => eksik.push(`${v}: ${e.message}`));
        bekle(!eksik.length, eksik.join(' ;; '));
      });
    } finally {
      step.sayfa(null);
      await context.close();
    }
  } catch (e) {
    const ileti = String(e?.message ?? e).split('\n')[0];
    await step('mağaza: kurulum', () => Promise.reject(new Error(ileti)));
  } finally {
    await server.stop();
    await fake.close();
  }
}
