/**
 * Mağazada denemeyi bitirme (docs/03-ENTEGRASYON.md §4.3 "Stoğu koruyarak bitirme", "Temiz başlangıç"): mal kabulü, satışları,
 * tam sayımı, sayımdan sonra satışı ve iptali, damgalı müşterisi olan iki deneme kasası, her dilde bir kez (Türkçe telefonda,
 * İngilizce bilgisayarda). Panel sahtedir; kasa hiçbir gerçek adrese gitmez.
 *
 * 1. Deneme günü Kasa › Geçmiş günler'den silinir: sonuç penceresi rafta sayılacak ve panele yazılamayan ürünü söyler, sayım durur.
 * 2. İkinci günün ardından pencere açılır: kutuların sayıları kasadakiyle aynı, liste karar verilemeyen ürünle başlar, CSV iner,
 *    "Listeyi gördüm" olmadan ve pencere açıkken sayılar değişince bitmez; temiz başlangıç artık
 *    sunulmuyorsa pencere bu yola döner. Bitince satış yok, sayımlar ve müşteri duruyor, sayılan ürün sayıldığı adette, panel bir
 *    `gecis` alır.
 * 3. İkinci kasada panel devri bilmiyorken pencere nedenini yazar, bitirme düğmesi yok; temiz başlangıç yazılı söz olmadan
 *    çalışmaz, sonunda stok da boştur ve `gecis` gitmez.
 * 4. Üçüncü kasa yedeğe döner (docs/03-ENTEGRASYON.md §4k; Windows bekçisinin yerine koyma adımıyla): yedekten sonraki mal kabul
 *    ve sayım kırmızı uyarıda yazar, "Eksik stok belgelerini geri getir" penceresinde seçilir, önizlenir, yanlış PIN'le gelmez,
 *    doğru PIN'le gelir. Önce deneme sürerken, sonra gerçek kullanımda (orada yalnız seçilen gelir, panel `gecis` alır).
 */
import { createServer } from 'node:http';
import { copyFileSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { applyPendingRestore } from '../scripts/kasa/windows/kurulum/geri-yukle.mjs';
import { apiClient, freePort, openContext, overflowReport, PINS, ROOT, settle, smallTargets, startServer, SWEEP_VIEWPORTS } from './lib.mjs';

const YENI_PIN = '482915';
const PROFIL = { v: 1, ulke: 'KE', isTuru: 'perakende', sektor: 'ev_yasam', paraBirimi: 'KES', yerel: 'en-KE', kesir: 0, dil: 'en', vergi: { varsayilan: 'B', kodlar: [{ kod: 'B', oran: 16 }] }, ozellikler: ['barkod', 'mobilpara', 'stok', 'iade'] };
/** Panelin kimliği, barkodu, adı */
const URUNLER = [
  { k: 101, barkod: '6001234500012', ad: 'Cotton Pillow' },
  { k: 102, barkod: '6001234500029', ad: 'Bath Towel' },
  { k: 103, barkod: '6001234500036', ad: 'Gift Wrap' },
];
const [YASTIK, HAVLU, KAGIT] = URUNLER;

/** İngilizcede sayının yanındaki ad */
const say = (n, ad) => `${n} ${ad}${n === 1 ? '' : 's'}`;
const S = {
  tr: {
    ayar: 'Denemeyi bitir, gerçek kullanıma başla', pencere: 'Gerçek kullanıma başla', bitir: 'Yalnız satışları sil, gerçek kullanıma başla', kalir: 'Stok ve sayımlar KALIR', silinir: 'Yalnız deneme satışları SİLİNİR',
    kalan: (x) => `${x.sayim} sayım, ${x.malKabul} mal kabul, ${x.cikis} stok çıkışı, ${x.transfer} depo transferi · ${x.urun} üründe ${x.adet} adet`,
    silinen: (x) => `${x.satis} satış, ${x.odeme} ödeme, ${x.iade} iade, ${x.gun} iş günü ve Z raporu, ${x.kasaHareketi} kasa hareketi`,
    gordum: 'Listeyi gördüm', csv: 'CSV indir', belirsiz: 'Kasa karar veremedi, rafta sayın', liste: 'Adedi değişecek ürünler',
    pin: /^Onay için şu anki PIN’iniz/, yeni: /^Yeni PIN’iniz/, tekrar: /^Yeni PIN \(tekrar\)/, yenilendi: /Kasadaki sayılar değişti/, sonuc: 'Gerçek kullanım başladı, stok ve sayımlar kaldı', tamam: 'Tamam',
    engel: 'Deneme şimdi bitirilemez', engelMetni: /Panelden belgeleri al/, temiz: 'Stoku da sil (temiz başlangıç)', temizKutu: 'Stok ve sayımlar SİLİNİR', temizBitir: 'Stoku da sil, gerçek kullanıma başla', yaz: /^Onaylamak için STOKU SİL yazın/, soz: 'STOKU SİL', yanlis: /STOKU SİL yazın\. Hiçbir şey silinmedi/, basladi: 'Gerçek kullanım başladı',
    gecmis: 'Geçmiş günler', gunSil: 'Deneme gününü sil', gunOnay: 'Günü kalıcı olarak sil', gunSonuc: /silindi, sayımlar korundu$/, rafta: 'Şu ürünleri rafta bir kez sayın: Bath Towel', paneldeYok: 'panelin sayım raporunda eski fark kalır: Gift Wrap',
    geri: 'Eksik stok belgelerini geri getir', uyari: 'Bazı stok belgeleri bu kasada yok', uyariMetni: (l) => `Asil yönetim panelinde bu kasanın uyguladığı görünen şu sayım ve stok belgeleri kasada bulunmuyor: ${l}`,
    satisYok: 'Kasa bu belgeden sonra bir yedeğe döndü; yedekten sonra yapılan satışlar bu kasada yok', onizle: 'Önizle', degisecek: 'Geri gelince değişecekler', raf: 'Bunu raftakiyle karşılaştırdım',
    patronPini: /^Patronun PIN'i/, getir: 'Geri getir', pinHatali: /PIN hatalı/, geldi: (n) => `${n} belge geri geldi`, kapat: 'Kapat',
  },
  en: {
    ayar: 'Finish trial, start live use', pencere: 'Start live use', bitir: 'Delete only the sales, start live use', kalir: 'Stock and counts STAY', silinir: 'Only trial sales are DELETED',
    kalan: (x) => `${say(x.sayim, 'count')}, ${say(x.malKabul, 'goods receipt')}, ${say(x.cikis, 'stock exit')}, ${say(x.transfer, 'transfer')} · ${say(x.adet, 'piece')} in ${say(x.urun, 'product')}`,
    silinen: (x) => `${say(x.satis, 'sale')}, ${say(x.odeme, 'payment')}, ${say(x.iade, 'return')}, ${x.gun} business ${x.gun === 1 ? 'day and Z report' : 'days and Z reports'}, ${say(x.kasaHareketi, 'cash movement')}`,
    gordum: 'I have seen the list', csv: 'Download CSV', belirsiz: 'The till can’t decide, count it on the shelf', liste: 'Products with a changing quantity',
    pin: /^Your current PIN, to confirm/, yeni: /^Your new PIN/, tekrar: /^New PIN \(again\)/, yenilendi: /The numbers on the till changed/, sonuc: 'Live use started, stock and counts were kept', tamam: 'Done',
    engel: 'The trial can’t be finished right now', engelMetni: /Get panel documents/, temiz: 'Also delete stock (clean start)', temizKutu: 'Stock and counts are DELETED', temizBitir: 'Delete the stock too, start live use', yaz: /^Type DELETE STOCK to confirm/, soz: 'DELETE STOCK', yanlis: /type DELETE STOCK\. Nothing was deleted/, basladi: 'Live use has started',
    gecmis: 'Past days', gunSil: 'Delete trial day', gunOnay: 'Delete the day permanently', gunSonuc: /deleted, stock counts kept$/, rafta: 'Count these products on the shelf once: Bath Towel', paneldeYok: 'keeps the old difference: Gift Wrap',
    geri: 'Bring back missing stock documents', uyari: 'Some stock documents are missing on this till', uyariMetni: (l) => `The Asil admin panel shows that this till applied these counts and stock documents, but they are not on the till: ${l}`,
    satisYok: 'The till went back to a backup after this document; sales made after that backup are not on this till', onizle: 'Preview', degisecek: 'What will change', raf: 'I compared this with the shelf',
    patronPini: /^Owner’s PIN/, getir: 'Bring back', pinHatali: /Wrong PIN/, geldi: (n) => `${n} ${n === 1 ? 'document is' : 'documents are'} back`, kapat: 'Close',
  },
};

const bekle = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, timeoutMs, label) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > deadline) throw new Error(`${label}: ${Math.round(timeoutMs / 1000)} sn içinde olmadı`);
    await bekle(300);
  }
}
const esit = (gercek, beklenen, ne) => {
  if (JSON.stringify(gercek) !== JSON.stringify(beklenen)) throw new Error(`${ne}: ${JSON.stringify(gercek)} (beklenen ${JSON.stringify(beklenen)})`);
};

/**
 * Sahte panel: bağlantı sorusu, belge listesi, bildirimler; kasanın sayım sonucunu alınca sayımı onaylar (`v`: duyurulan seviye).
 * `arsivler` açıksa kasanın uyguladığı belge listeden çıkar, arşive (`uygulananlar`) girer; devir gelince orada gerçek stok olur
 */
function sahtePanel(port, v) {
  const p = { gelen: [], belgeler: [], arsiv: [], arsivler: false, isaret: 1 };
  const server = createServer((req, res) => {
    let metin = '';
    req.on('data', (c) => (metin += c));
    req.on('end', () => {
      const url = new URL(req.url ?? '/', 'http://x');
      const yol = url.pathname.replace('/api/panel/pos/', '');
      const simdi = new Date().toISOString();
      const send = (status, body) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
      if (url.pathname === '/api/asilpos/kurulum') return send(200, { ok: true, sube: { id: 'westlands', ad: 'Westlands' }, baglanti: {}, profil: PROFIL });
      if (yol === 'baglanti') return send(200, { ok: true, profil: PROFIL, stok: { isaret: String(p.isaret), v } });
      if (yol === 'stok/belgeler') return send(200, { v: Number(url.searchParams.get('v')), sube: url.searchParams.get('sube'), simdi, isaret: String(p.isaret), ...(v >= 3 ? { depolar: [] } : {}), belgeler: p.belgeler, acik: [] });
      // Arşivinde eski sayım yoksa kasa ayrıntısını alamaz, o sayımın ürününe karar veremez
      if (yol === 'stok/uygulananlar') {
        const istenen = url.searchParams.get('belge')?.split(',').map(Number);
        return send(200, { v: 4, sube: url.searchParams.get('sube'), simdi, belgeler: p.arsiv.filter((b) => !istenen || istenen.includes(b.id)) });
      }
      if (!yol.startsWith('stok/') || req.method !== 'POST') return send(404, { error: 'not_found' });
      const govde = JSON.parse(metin);
      p.gelen.push({ yol, govde });
      const sayim = yol === 'stok/belge/sonuc' && p.belgeler.find((b) => b.id === govde.belge && b.durum === 'kasada');
      if (sayim) {
        const fark = new Map(govde.satirlar.map((s) => [s[0], s[2]]));
        Object.assign(sayim, { surum: 2, durum: 'onaylandi', onaylandi: simdi, onaylayan: 'Onaylayan', egitim: govde.egitim, sayilmayanlar: sayim.kapsam === 'tam' ? 'sifirla' : 'degistirme', satirlar: sayim.satirlar.map(([k, b, kod, n, t]) => [k, b, kod, n, t, fark.get(k) ?? 0]) });
        if (sayim.kapsam === 'tam') sayim.sifirla = govde.sayilmayanlar.map(([k, n]) => [k, URUNLER.find((u) => u.k === k)?.barkod ?? null, null, n]);
        p.isaret++;
      }
      const uygulanan = p.arsivler && yol === 'stok/belge/uygulandi' && p.belgeler.find((b) => b.id === govde.belge);
      if (uygulanan) {
        p.arsiv.push({ ...uygulanan, durum: 'uygulandi', egitim: govde.egitim, uygulandi: govde.an, uygulanmayan: govde.uygulanmayan, ...(uygulanan.tur === 'sayim' ? { reddedilen: [] } : {}) });
        p.belgeler = p.belgeler.filter((b) => b !== uygulanan);
        p.isaret++;
      }
      if (yol === 'stok/gecis') for (const b of p.arsiv) if (govde.belgeler.some((x) => x[0] === b.id)) b.egitim = false;
      return send(200, { ok: true, simdi, tekrar: false, ...(yol === 'stok/gecis' ? { yok: [], baskaKasa: [] } : {}) });
    });
  });
  return Object.assign(p, { ac: () => new Promise((ok) => server.listen(port, '127.0.0.1', ok)), kapat: () => new Promise((ok) => server.close(() => ok())) });
}

/**
 * Denemesi süren mağaza kasası. `gun`: mal kabulü, satışlar (kâğıdın hepsi satılır), kâğıdın sayılmadığı tam sayım, sayımdan
 * sonra bir iptal ve bir satış, gün sonu. `eskiSayim`: gün kapanmadan havlu bir daha sayılır, sayımın ayrıntısı eski sürümdeki
 * gibi saklanmamıştır (kasa havluya karar veremez)
 */
export async function kasaKur(v) {
  const port = await freePort();
  const panel = sahtePanel(port, v);
  await panel.ac();
  const adres = `http://127.0.0.1:${port}`;
  const server = await startServer({
    jobs: true,
    env: { LAFMALIYET_URL: adres, LAFMALIYET_SYNC_SECRET: 'p'.repeat(40) },
    prepare: (dataDir) => writeFileSync(join(dataDir, 'kurulum-kodu.json'), JSON.stringify({ adres, kod: 'Magaza_kurulumu-'.repeat(2) })),
  }).catch(async (e) => {
    await panel.kapat();
    throw e;
  });
  const kapat = async () => {
    await server.stop();
    await panel.kapat();
  };
  try {
    const db = (fn) => {
      const sqlite = new Database(join(server.dataDir, 'lafpos.db'));
      try {
        return fn(sqlite);
      } finally {
        sqlite.close();
      }
    };
    const sayi = (tablo) => db((d) => d.prepare(`SELECT count(*) AS n FROM ${tablo}`).get().n);
    const a = apiClient(server.base);
    const giris = async (kim, pin = PINS[kim]) => (a.tokens[kim] = (await a.call('', 'POST', '/auth/login', { pin })).token);
    await giris('patron');
    const boot = await until(
      async () => {
        const b = await a.call('patron', 'GET', '/bootstrap').catch(() => null);
        return b?.profil?.isTuru === 'perakende' && b.paymentMethods.some((m) => m.name === 'M-Pesa') ? b : null;
      },
      30_000,
      'mağaza profili uygulanmadı',
    );
    await giris('kasa');
    await giris('mudur');
    const nakit = boot.paymentMethods.find((m) => m.name === 'Cash').id;
    const kat = await a.call('patron', 'POST', '/admin/categories', { name: 'Bedding', color: '#3f6b8a' });
    const id = {};
    for (const u of URUNLER) id[u.k] = (await a.call('patron', 'POST', '/admin/products', { categoryId: kat.id, kdvRate: 16, name: u.ad, price: 100_000, barcode: u.barkod })).id;
    /** Ürünün panel ürünüyle bağı; `false`: bağ sayımdan sonra kopmuş (düzeltmesi panele yazılamaz) */
    const bagla = (u, var_) => db((d) => d.prepare('UPDATE products SET ext_source = ?, ext_id = ? WHERE id = ?').run(var_ ? 'panel' : null, var_ ? `r${u.k}` : null, id[u.k]));
    for (const u of URUNLER) bagla(u, true);
    /** Panelin yeni listesi hemen çekilir ("Panelden belgeleri al"; 30 saniyelik aralık bu denemenin konusu değil) */
    const belgeleriAl = async () => {
      db((d) => d.prepare("UPDATE sync_state SET value = json_remove(value, '$.sonElle', '$.sonraki') WHERE key = 'stok.belgeler'").run());
      await a.call('patron', 'POST', '/stock/belgeler/al');
    };
    const uygulandi = (belge) => db((d) => d.prepare('SELECT count(*) AS n FROM stock_docs_applied WHERE panel_doc_id = ?').get(belge).n === 1);
    // Bağlantı sorusu zamanlayıcısını beklemeden ("Panelden şimdi al"): panelin stok seviyesi öğrenilir
    await a.call('patron', 'POST', '/admin/baglanti/panelden-al');
    if (!db((d) => d.prepare("SELECT json_extract(value, '$.alan') AS alan FROM sync_state WHERE key = 'stok.belgeler'").get())?.alan) throw new Error('panelin stok seviyesi öğrenilmedi');
    const belgeIsle = async (belge) => {
      panel.belgeler.push(belge);
      panel.isaret++;
      await until(async () => (await belgeleriAl(), uygulandi(belge.id)), 30_000, `belge ${belge.id} uygulanmadı`);
    };
    const satis = async (satirlar) => {
      const o = await a.call('kasa', 'POST', '/orders', { type: 'tezgah' });
      const dolu = await a.call('kasa', 'POST', `/orders/${o.id}/items`, { items: satirlar.map(([u, qty]) => ({ productId: id[u.k], qty })) });
      await a.call('kasa', 'POST', `/orders/${o.id}/payments`, { methodId: nakit, amount: dolu.total });
      return o;
    };
    const bakiye = (u) => db((d) => d.prepare('SELECT qty FROM stock_balances WHERE product_id = ?').get(id[u.k])?.qty ?? 0);
    const say = async (no, urunler, ek) => {
      await bekle(50);
      const an = Date.now();
      const sayilan = Object.fromEntries(urunler.map((u) => [u.k, bakiye(u)]));
      await bekle(50);
      await belgeIsle({ id: no, surum: 1, tur: 'sayim', durum: 'kasada', ...ek, acilis: false, bitti: new Date(an + 1).toISOString(), satirlar: urunler.map((u) => [u.k, u.barkod, null, sayilan[u.k], an, an]) });
      return sayilan;
    };
    const gun = async (sayimNo, malKabul, eskiSayim) => {
      await a.call('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
      await belgeIsle({ id: malKabul, surum: 1, tur: 'mal_kabul', durum: 'onaylandi', onaylandi: new Date().toISOString(), onaylayan: 'Onaylayan', satirlar: [[YASTIK, 20], [HAVLU, 10], [KAGIT, 5]].map(([u, n]) => [u.k, u.barkod, null, n]) });
      await satis([[YASTIK, 2], [HAVLU, 1], [KAGIT, 5]]);
      const iptal = await satis([[HAVLU, 1]]);
      const sayilan = await say(sayimNo, [YASTIK, HAVLU], { kapsam: 'tam' });
      await a.call('mudur', 'POST', `/orders/${iptal.id}/cancel-closed`, { reason: 'Örnek' });
      await satis([[YASTIK, 1]]);
      if (eskiSayim) {
        await say(eskiSayim, [HAVLU], { kapsam: 'bolum', kapsamUrunler: [HAVLU.k] });
        db((d) => d.prepare('UPDATE stock_docs_applied SET detail = NULL WHERE panel_doc_id = ?').run(eskiSayim));
        await belgeleriAl();
      }
      const { summary } = await a.call('mudur', 'GET', '/cash/day');
      await a.call('mudur', 'POST', '/cash/day/close', { countedCash: summary.expectedCash });
      return sayilan;
    };
    const musteri = await a.call('kasa', 'POST', '/customers', { name: 'Sample Customer', phone: '0700000001' });
    const damgala = () => db((d) => d.prepare('UPDATE customers SET stamps = 3 WHERE id = ?').run(musteri.id));
    return { server, panel, a, db, sayi, bakiye, gun, bagla, damgala, giris, belgeleriAl, belgeIsle, satis, kapat };
  } catch (e) {
    await kapat();
    throw e;
  }
}

/**
 * Kasanın bugünkü veritabanının yedeği; dönen işlev kasayı kapatır, yedeği bekçinin adımıyla yerine koyar, kasayı açar. Kasa
 * belgelerini panelin arşiviyle açılıştan 45 sn sonraki bağlantı sorusunda karşılaştırır; `elle`: beklemeden, düğmeyle
 */
function yedekAl(k) {
  const yedek = join(k.server.dataDir, 'ornek-yedek.db');
  rmSync(yedek, { force: true });
  k.db((d) => d.prepare('VACUUM INTO ?').run(yedek));
  return async (elle) => {
    await k.server.restart({}, (dataDir) => {
      const klasor = join(dataDir, 'geri-yukle');
      mkdirSync(klasor, { recursive: true });
      writeFileSync(join(klasor, 'istek.json'), JSON.stringify({ pathname: 'ornek.db', byName: 'Owner', at: Date.now() }));
      copyFileSync(yedek, join(klasor, 'hazir.db'));
      const sonuc = applyPendingRestore(dataDir);
      if (!sonuc?.startsWith('buluttan geri yüklendi')) throw new Error(`yedek yerine konmadı: ${sonuc}`);
    });
    if (elle) await k.belgeleriAl();
    await until(async () => (await k.a.call('patron', 'GET', '/stock/belgeler')).eksik, 90_000, 'kasa eksik belgeleri bulmadı');
  };
}

/** Görünen pencerenin denetimi: taşma, dokunmatikte 44 px, İngilizcede Türkçe harf yok; ekran görüntüsü */
async function denetle(page, pencere, { dil, viewport, ad }) {
  const sorun = [];
  const o = await overflowReport(page);
  if (o.page > 1) sorun.push(`sayfa ${o.page} px yatay taşıyor`);
  for (const x of o.items) sorun.push(`${x.kind ?? 'taşan öğe'}: ${x.text}`);
  if (SWEEP_VIEWPORTS[viewport].hasTouch) for (const x of await smallTargets(page)) sorun.push(`44 px altı hedef: ${x}`);
  // Kapanacak örnek hesapların adları veridir
  if (dil === 'en') for (const x of (await pencere.innerText()).split('\n')) if (/[çğışöüÇĞİŞÖÜ]/.test(x.replace(/Müdür/g, ''))) sorun.push(`Türkçe kalmış: ${x.slice(0, 60)}`);
  await page.screenshot({ path: join(ROOT, 'e2e/out', `bitirme-${dil}-${ad}.png`) });
  if (sorun.length) throw new Error(`${ad}: ${sorun.join('; ')}`);
}

export async function runDenemeStoklu(browser) {
  const results = [];
  for (const [dil, viewport] of [['tr', 'telefon'], ['en', 'bilgisayar']]) {
    const s = S[dil];
    /** Bir kasanın adımları: ilki düşerse gerisi koşmaz, ekranı saklanır */
    const kosu = async (ad, v, adimlar) => {
      let k = null;
      let sayfa = null;
      let adim = 'kasa kurulur';
      try {
        k = await kasaKur(v);
        const ac = async (pin) => {
          if (pin) await k.giris('patron', pin);
          const c = await openContext(browser, viewport, k.a.tokens.patron, { dil });
          sayfa = c.page;
          return c;
        };
        for (const [isim, fn] of adimlar) {
          adim = isim;
          await fn(k, ac);
          results.push({ name: `${dil} · ${isim}`, ok: true });
        }
      } catch (e) {
        if (sayfa) await sayfa.screenshot({ path: join(ROOT, 'e2e/out', `hata-bitirme-${dil}-${ad}.png`) }).catch(() => null);
        results.push({ name: `${dil} · ${adim}`, ok: false, error: String(e?.message ?? e).split('\n').slice(0, 3).join(' ') });
      } finally {
        if (sayfa) await sayfa.context().close().catch(() => null);
        await k?.kapat();
      }
    };
    const pencereyiAc = async (page, base) => {
      await page.goto(`${base}/yonetim/ayarlar`, { waitUntil: 'domcontentloaded' });
      await page.getByRole('button', { name: s.ayar, exact: true }).and(page.locator(':visible')).first().click({ timeout: 10_000 });
      const pencere = page.getByRole('dialog', { name: s.pencere });
      await pencere.waitFor({ timeout: 10_000 });
      return pencere;
    };
    const pinYaz = async (pencere, simdiki = PINS.patron) => {
      await pencere.getByLabel(s.yeni).fill(YENI_PIN);
      await pencere.getByLabel(s.tekrar).fill(YENI_PIN);
      await pencere.getByLabel(s.pin).fill(simdiki);
    };
    const sorunsuz = (problems) => {
      if (problems.length) throw new Error(problems.slice(0, 4).join('; '));
    };

    let sayilan = null;
    await kosu('koruyan', 4, [
      [
        'Deneme günü silinir: sayımlar durur, sonuç penceresi rafta sayılacak ve panele yazılamayan ürünü söyler',
        async (k, ac) => {
          const ilk = await k.gun(11, 1);
          k.bagla(KAGIT, false);
          const { page, problems, context } = await ac();
          await page.goto(`${k.server.base}/kasa`, { waitUntil: 'domcontentloaded' });
          await settle(page);
          await page.getByRole('tab', { name: s.gecmis, exact: true }).first().click({ timeout: 10_000 });
          await page.getByRole('button', { name: /^Z \d/ }).first().click({ timeout: 10_000 });
          // Günün başlığı ve tarihi kendi düğmelerinin altında kalmaz (dar telefon)
          const ust = page.getByRole('heading', { level: 2, name: /^Z \d/ }).first();
          await ust.waitFor({ timeout: 10_000 });
          const altinda = await ust.evaluate((h) => {
            const r = document.createRange();
            r.selectNodeContents(h.parentElement);
            const yazi = [...r.getClientRects()];
            return [...h.parentElement.parentElement.querySelectorAll('button')].filter((b) => {
              const k = b.getBoundingClientRect();
              return yazi.some((q) => q.right > k.left && q.left < k.right && q.bottom > k.top && q.top < k.bottom);
            }).length;
          });
          if (altinda) throw new Error('geçmiş günün başlığı düğmenin altında kalıyor');
          await page.getByRole('button', { name: s.gunSil, exact: true }).click({ timeout: 10_000 });
          const onay = page.getByRole('dialog');
          const kutu = onay.getByRole('textbox');
          await kutu.waitFor({ timeout: 10_000 });
          await kutu.fill(await kutu.getAttribute('placeholder'));
          await onay.getByRole('button', { name: s.gunOnay, exact: true }).click();
          const sonuc = page.getByRole('dialog', { name: s.gunSonuc });
          await sonuc.waitFor({ timeout: 20_000 });
          const metin = (await sonuc.innerText()).replace(/\s+/g, ' ');
          for (const x of [s.rafta, s.paneldeYok]) if (!metin.includes(x)) throw new Error(`sonuç penceresinde yok: ${x} (${metin})`);
          await denetle(page, sonuc, { dil, viewport, ad: 'gun-silindi' });
          await sonuc.getByRole('button', { name: s.tamam, exact: true }).click();
          await sonuc.waitFor({ state: 'hidden' });
          esit([k.sayi('business_days'), k.sayi('orders'), k.sayi('stock_docs_applied'), k.bakiye(YASTIK), k.bakiye(KAGIT)], [0, 0, 2, ilk[YASTIK.k], 0], 'gün silindikten sonra gün, satış, belge, yastık ve kâğıt');
          // Açık duran sayfa silinen günü bir daha sormaz (404 yok)
          sorunsuz(problems);
          await context.close();
        },
      ],
      [
        'Bitirme penceresi: sayılar kasadakiyle aynı, liste karar verilemeyenle başlar, CSV iner, "gördüm" olmadan bitmez',
        async (k, ac) => {
          k.bagla(KAGIT, true);
          sayilan = await k.gun(12, 2, 13);
          k.damgala();
          const o = await k.a.call('patron', 'GET', '/admin/deneme/bitir-stoklu');
          esit([o.kalan.sayim, o.kalan.malKabul, o.kalan.urun, o.kalan.musteri, o.silinen.satis, o.silinen.gun, o.listeGorulmeli], [3, 2, 2, 1, 3, 1, true], 'önizleme');
          const { page, problems } = await ac();
          const pencere = await pencereyiAc(page, k.server.base);
          await pencere.getByText(s.kalir, { exact: true }).waitFor({ timeout: 10_000 });
          for (const x of [s.kalan(o.kalan), s.silinir, s.silinen(o.silinen)]) if (!(await pencere.getByText(x, { exact: true }).count())) throw new Error(`pencerede yok: ${x}`);
          const satirlar = await pencere.getByRole('list', { name: s.liste }).getByRole('listitem').allInnerTexts();
          esit(satirlar.length, o.liste.length, 'listenin satır sayısı');
          if (!satirlar[0].includes(HAVLU.ad) || !satirlar[0].includes(s.belirsiz)) throw new Error(`liste karar verilemeyen ürünle başlamıyor: ${satirlar[0]}`);
          const yastik = o.liste.find((x) => x.name === YASTIK.ad);
          if (!satirlar.some((x) => x.includes(YASTIK.ad) && x.includes(`${yastik.once} → ${yastik.sonra}`))) throw new Error('yastığın eski ve yeni adedi yazmıyor');
          // Temiz başlangıç kapalı durur
          esit(await pencere.getByRole('button', { name: s.temiz, exact: true }).getAttribute('aria-expanded'), 'false', 'temiz başlangıç satırı');
          await denetle(page, pencere, { dil, viewport, ad: 'pencere' });
          const [inen] = await Promise.all([page.waitForEvent('download', { timeout: 10_000 }), pencere.getByRole('button', { name: s.csv, exact: true }).click()]);
          const csv = readFileSync(await inen.path(), 'utf8');
          for (const x of o.liste) if (!csv.includes(x.name)) throw new Error(`CSV'de yok: ${x.name}`);
          await pinYaz(pencere);
          await pencere.getByRole('button', { name: s.bitir, exact: true }).click();
          await bekle(500);
          esit([k.sayi('orders'), await pencere.isVisible()], [3, true], '"gördüm" işaretlenmeden');
          sorunsuz(problems);
          await page.context().close();
        },
      ],
      [
        'Temiz başlangıç açıkken gerçek stok belgesi olursa pencere stoğu koruyan yola döner, PIN yeniden sorulur',
        async (k, ac) => {
          const belgeKipi = (egitim) => k.db((d) => d.prepare('UPDATE stock_docs_applied SET egitim = ? WHERE panel_doc_id = 1').run(egitim));
          const { page, problems } = await ac();
          const pencere = await pencereyiAc(page, k.server.base);
          const satir = pencere.getByRole('button', { name: s.temiz, exact: true });
          await satir.click({ timeout: 10_000 });
          await pencere.getByText(s.temizKutu, { exact: true }).waitFor({ timeout: 10_000 });
          await pinYaz(pencere);
          await pencere.getByLabel(s.yaz).fill(s.soz);
          belgeKipi(0);
          await pencere.getByRole('button', { name: s.temizBitir, exact: true }).click();
          await pencere.getByText(s.kalir, { exact: true }).waitFor({ timeout: 10_000 });
          await satir.waitFor({ state: 'detached', timeout: 10_000 });
          esit([k.sayi('orders'), await pencere.getByLabel(s.pin).inputValue(), await pencere.getByLabel(s.yeni).inputValue(), await pencere.getByLabel(s.yaz).count()], [3, '', '', 0], 'satış, PIN alanları ve yazılı söz');
          belgeKipi(1);
          // Bilerek alınan 409
          sorunsuz(problems.filter((x) => !/409/.test(x)));
          await page.context().close();
        },
      ],
      [
        'Pencere açıkken sayılar değişirse bitmez, yenileri gelir; sonra yalnız satışlar silinir, stok sayılan adettedir, panel bir devir mesajı alır',
        async (k, ac) => {
          const { page, problems } = await ac();
          const pencere = await pencereyiAc(page, k.server.base);
          const gordum = pencere.getByRole('switch', { name: s.gordum });
          await gordum.click({ timeout: 10_000 });
          // Bu arada kasaya bir belge daha iner
          k.panel.belgeler.push({ id: 3, surum: 1, tur: 'mal_kabul', durum: 'onaylandi', onaylandi: new Date().toISOString(), onaylayan: 'Onaylayan', satirlar: [[YASTIK.k, YASTIK.barkod, null, 4]] });
          k.panel.isaret++;
          await until(async () => (await k.belgeleriAl(), k.sayi('stock_docs_applied') === 6), 30_000, 'araya giren belge uygulanmadı');
          await pinYaz(pencere);
          const dugme = pencere.getByRole('button', { name: s.bitir, exact: true });
          if ((await gordum.getAttribute('aria-checked')) === 'true') {
            await dugme.click();
            await page.getByText(s.yenilendi).first().waitFor({ timeout: 10_000 });
            // Bilerek alınan 409
            problems.length = 0;
          }
          esit(k.sayi('orders'), 3, 'sayılar değişince');
          await pencere.getByText(s.kalan((await k.a.call('patron', 'GET', '/admin/deneme/bitir-stoklu')).kalan), { exact: true }).waitFor({ timeout: 10_000 });
          await until(async () => (await gordum.getAttribute('aria-checked')) === 'false', 5000, '"gördüm" işareti düşmedi');
          await gordum.click();
          await dugme.click();
          const sonuc = page.getByRole('dialog', { name: s.sonuc });
          await sonuc.waitFor({ timeout: 30_000 });
          await denetle(page, sonuc, { dil, viewport, ad: 'bitti' });
          await sonuc.getByRole('button', { name: s.tamam, exact: true }).click();
          esit(['orders', 'payments', 'business_days', 'cash_movements', 'stock_docs_applied', 'customers'].map(k.sayi), [0, 0, 0, 0, 6, 1], 'bitince satış, ödeme, gün, kasa hareketi, belge, müşteri');
          esit([k.bakiye(YASTIK), k.bakiye(KAGIT)], [sayilan[YASTIK.k] + 4, 0], 'yastık (sayılan ve sonraki mal kabul) ve kâğıt (sayımda bulunmadı)');
          esit(k.db((d) => d.prepare('SELECT name, stamps FROM customers').get()), { name: 'Sample Customer', stamps: 0 }, 'müşteri');
          const gecis = () => k.panel.gelen.filter((x) => x.yol === 'stok/gecis').map((x) => x.govde).filter((g) => g.neden === 'deneme_bitti');
          await until(async () => (await k.belgeleriAl(), gecis().length > 0), 60_000, 'panel devir mesajını almadı');
          await bekle(1000);
          esit(gecis().map((g) => [g.v, g.belgeler.map((b) => b[0]).sort((x, y) => x - y)]), [[4, [1, 2, 3, 11, 12, 13]]], 'panelin aldığı devir');
          sorunsuz(problems);
        },
      ],
    ]);

    await kosu('temiz', 3, [
      [
        'Panel devri bilmiyorken pencere nedenini ve ne yapılacağını yazar; bitirme düğmesi ve PIN alanı yok',
        async (k, ac) => {
          await k.gun(11, 1);
          const { page } = await ac();
          const pencere = await pencereyiAc(page, k.server.base);
          await pencere.getByText(s.engel, { exact: true }).waitFor({ timeout: 10_000 });
          if (!(await pencere.getByText(s.engelMetni).count())) throw new Error('neye basılacağı yazmıyor');
          if ((await pencere.locator('input').count()) || (await pencere.getByRole('button', { name: s.bitir, exact: true }).count()) || (await pencere.getByText(s.kalir, { exact: true }).count())) throw new Error('PIN alanı, düğme ya da yeşil kutu var');
          await denetle(page, pencere, { dil, viewport, ad: 'panel-eski' });
          await page.context().close();
        },
      ],
      [
        'Temiz başlangıç: söz yazılmadan çalışmaz; yazılınca satışlar ve stok silinir, devir mesajı gitmez',
        async (k, ac) => {
          const { page, problems } = await ac();
          const pencere = await pencereyiAc(page, k.server.base);
          await pencere.getByRole('button', { name: s.temiz, exact: true }).click({ timeout: 10_000 });
          await pencere.getByText(s.temizKutu, { exact: true }).waitFor({ timeout: 10_000 });
          const o = await k.a.call('patron', 'GET', '/admin/deneme/temiz-baslangic');
          esit([o.stok.sayim, o.stok.malKabul, o.silinen.satis], [1, 1, 3], 'temiz başlangıcın sayıları');
          for (const x of [s.kalan(o.stok), s.silinen(o.silinen)]) if (!(await pencere.getByText(x, { exact: true }).count())) throw new Error(`pencerede yok: ${x}`);
          // Bu noktaya kadar tek ret panelin eski olması (stoğu koruyan önizleme)
          problems.length = 0;
          await pinYaz(pencere);
          const dugme = pencere.getByRole('button', { name: s.temizBitir, exact: true });
          await pencere.getByLabel(s.yaz).fill('STOKU');
          await dugme.click();
          await pencere.getByText(s.yanlis).first().waitFor({ timeout: 5000 });
          await denetle(page, pencere, { dil, viewport, ad: 'temiz-baslangic' });
          esit([k.sayi('orders'), k.sayi('stock_docs_applied')], [3, 2], 'yanlış sözle');
          await pencere.getByLabel(s.yaz).fill(s.soz);
          await dugme.click();
          await page.getByText(s.basladi).first().waitFor({ timeout: 30_000 });
          await pencere.waitFor({ state: 'hidden', timeout: 10_000 });
          esit(['orders', 'business_days', 'customers', 'stock_moves', 'stock_balances', 'stock_docs_applied'].map(k.sayi), [0, 0, 0, 0, 0, 0], 'temiz başlangıçtan sonra');
          if (!k.db((d) => d.prepare('SELECT count(*) AS n FROM products WHERE barcode = ?').get(YASTIK.barkod).n)) throw new Error('ürün silinmiş');
          await until(async () => (await k.belgeleriAl(), k.panel.gelen.some((x) => x.yol === 'stok/ozet' && x.govde.neden === 'deneme_bitti')), 60_000, 'panel denemenin bittiğini duymadı');
          esit(k.panel.gelen.filter((x) => x.yol === 'stok/gecis').length, 0, 'devir mesajı');
          sorunsuz(problems);
        },
      ],
    ]);

    /** Onaylı mal kabul */
    const malKabul = (id, u, adet) => ({ id, surum: 1, tur: 'mal_kabul', durum: 'onaylandi', onaylandi: new Date().toISOString(), onaylayan: 'Onaylayan', satirlar: [[u.k, u.barkod, null, adet]] });
    /** Belge kasada uygulanır, panel arşivine girer */
    const isle = async (k, belge) => {
      await k.belgeIsle(belge);
      await until(async () => (await k.belgeleriAl(), k.panel.arsiv.some((b) => b.id === belge.id)), 30_000, `belge ${belge.id} panelin arşivine girmedi`);
    };
    /** Yalnız yazılan ürünlerin sayımı */
    const sayimIsle = async (k, id, sayilan) => {
      await bekle(50);
      const an = Date.now();
      await isle(k, { id, surum: 1, tur: 'sayim', durum: 'kasada', kapsam: 'bolum', kapsamUrunler: sayilan.map(([u]) => u.k), acilis: false, bitti: new Date(an + 1).toISOString(), satirlar: sayilan.map(([u, n]) => [u.k, u.barkod, null, n, an, an]) });
    };
    const belgeleri = (k) => k.db((d) => d.prepare('SELECT panel_doc_id AS id, egitim FROM stock_docs_applied ORDER BY panel_doc_id').all()).map((b) => [b.id, b.egitim]);
    const devirler = (k) => k.panel.gelen.filter((x) => x.yol === 'stok/gecis').map((x) => [x.govde.neden, x.govde.belgeler.map((b) => b[0]).sort((x, y) => x - y)]);
    /** Yönetim › Stok: uyarı `eksik` belgeleri sayar; pencerede hiçbiri seçili değildir, `sec` seçilir, önizleme `satirlar`dır */
    const geriGetir = async (k, page, problems, { eksik, sec, satirlar, pin, yanlisPin, ad }) => {
      await page.goto(`${k.server.base}/yonetim/stok`, { waitUntil: 'domcontentloaded' });
      await page.getByText(s.uyari, { exact: true }).waitFor({ timeout: 60_000 });
      await page.getByText(s.uyariMetni(eksik.map((id) => `#${id}`).join(', ')), { exact: true }).waitFor({ timeout: 5000 });
      await settle(page);
      await denetle(page, page.locator('main'), { dil, viewport, ad: `${ad}-uyari` });
      await page.getByRole('button', { name: s.geri, exact: true }).click();
      const liste = page.getByRole('dialog', { name: s.geri });
      const kutular = liste.getByRole('checkbox');
      await kutular.first().waitFor({ timeout: 10_000 });
      esit([await kutular.evaluateAll((l) => l.map((x) => x.checked)), await liste.getByText(s.satisYok, { exact: true }).count()], [eksik.map(() => false), eksik.length], 'penceredeki belgeler ve yedeğe dönüş notu');
      for (const id of sec) await liste.getByRole('checkbox', { name: new RegExp(`#${id}\\b`) }).check();
      await denetle(page, liste, { dil, viewport, ad: `${ad}-liste` });
      await liste.getByRole('button', { name: s.onizle, exact: true }).click();
      const pencere = page.getByRole('dialog', { name: s.degisecek });
      await pencere.locator('tbody tr').first().waitFor({ timeout: 10_000 });
      const gorunen = await pencere.locator('tbody tr').evaluateAll((l) => l.map((x) => [x.cells[0].querySelector('span').textContent, x.cells[1].textContent, x.cells[2].textContent]));
      esit(gorunen.sort(), satirlar.map(([u, once, sonra]) => [u.ad, String(once), String(sonra)]).sort(), 'önizlemenin satırları');
      const dugme = pencere.getByRole('button', { name: s.getir, exact: true });
      if (await dugme.isEnabled()) throw new Error('raftakiyle karşılaştırılmadan düğme açık');
      await pencere.getByRole('checkbox', { name: s.raf }).check();
      await denetle(page, pencere, { dil, viewport, ad: `${ad}-onizleme` });
      const [belgeler, adetler] = [belgeleri(k), URUNLER.map(k.bakiye)];
      sorunsuz(problems);
      await pencere.getByLabel(s.patronPini).fill(yanlisPin);
      await dugme.click();
      await page.getByText(s.pinHatali).first().waitFor({ timeout: 10_000 });
      esit([belgeleri(k), URUNLER.map(k.bakiye), await pencere.getByLabel(s.patronPini).inputValue()], [belgeler, adetler, ''], 'yanlış PIN\'den sonra belgeler, adetler ve PIN alanı');
      // Bilerek alınan 403
      problems.splice(0, problems.length, ...problems.filter((x) => !/403/.test(x)));
      await pencere.getByLabel(s.patronPini).fill(pin);
      await dugme.click();
      const sonuc = page.getByRole('dialog', { name: s.geri });
      await sonuc.getByText(s.geldi(sec.length), { exact: true }).waitFor({ timeout: 30_000 });
      await denetle(page, sonuc, { dil, viewport, ad: `${ad}-bitti` });
      await sonuc.getByRole('button', { name: s.kapat, exact: true }).last().click();
      await sonuc.waitFor({ state: 'hidden' });
      if (!readdirSync(join(k.server.dataDir, 'backups')).some((x) => x.includes('-stok-geri-oncesi-'))) throw new Error('geri getirmeden önce yedek alınmamış');
      const kalan = eksik.filter((id) => !sec.includes(id));
      if (kalan.length) await page.getByText(s.uyariMetni(kalan.map((id) => `#${id}`).join(', ')), { exact: true }).waitFor({ timeout: 10_000 });
      else await page.getByText(s.uyari, { exact: true }).waitFor({ state: 'detached', timeout: 10_000 });
      sorunsuz(problems);
    };

    await kosu('geri', 4, [
      [
        'Deneme sürerken yedeğe dönülür: kaybolan mal kabul ve sayım kırmızı uyarıda; yanlış PIN\'le gelmez, doğru PIN\'le gelir, satış durur, uyarı kalkar',
        async (k, ac) => {
          k.panel.arsivler = true;
          await k.a.call('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
          await isle(k, malKabul(1, YASTIK, 14));
          await k.satis([[YASTIK, 2]]);
          const don = yedekAl(k);
          await isle(k, malKabul(2, HAVLU, 9));
          await sayimIsle(k, 11, [[YASTIK, 11], [HAVLU, 9]]);
          await don(dil === 'en');
          esit([belgeleri(k), URUNLER.map(k.bakiye)], [[[1, 1]], [12, 0, 0]], 'yedeğe dönünce belgeler ve adetler');
          const { page, problems, context } = await ac();
          await geriGetir(k, page, problems, { eksik: [2, 11], sec: [2, 11], satirlar: [[YASTIK, 12, 11], [HAVLU, 0, 9]], pin: PINS.patron, yanlisPin: YENI_PIN, ad: 'geri-deneme' });
          esit([belgeleri(k), URUNLER.map(k.bakiye), k.sayi('orders'), k.sayi('payments')], [[[1, 1], [2, 1], [11, 1]], [11, 9, 0], 1, 1], 'geri gelince belgeler, adetler, satış ve ödeme');
          esit(devirler(k), [], 'denemede devir mesajı');
          await context.close();
        },
      ],
      [
        'Gerçek kullanımda yedeğe dönülür: yalnız seçilen belge gerçek stok olarak gelir, panel devrini alır, öbürü uyarıda kalır',
        async (k, ac) => {
          const { summary } = await k.a.call('mudur', 'GET', '/cash/day');
          await k.a.call('mudur', 'POST', '/cash/day/close', { countedCash: summary.expectedCash });
          const { parmak } = await k.a.call('patron', 'GET', '/admin/deneme/bitir-stoklu');
          await k.a.call('patron', 'POST', '/admin/deneme/bitir-stoklu', { pin: PINS.patron, newPin: YENI_PIN, parmak, gordum: true });
          await k.giris('patron', YENI_PIN);
          await until(async () => (await k.belgeleriAl(), devirler(k).length > 0), 60_000, 'panel denemenin devrini almadı');
          const bitince = URUNLER.map(k.bakiye);
          const don = yedekAl(k);
          await isle(k, malKabul(3, KAGIT, 6));
          await sayimIsle(k, 12, [[HAVLU, 7]]);
          await don(true);
          esit([belgeleri(k), URUNLER.map(k.bakiye)], [[[1, 0], [2, 0], [11, 0]], bitince], 'yedeğe dönünce belgeler ve adetler');
          const { page, problems, context } = await ac();
          await geriGetir(k, page, problems, { eksik: [3, 12], sec: [3], satirlar: [[KAGIT, 0, 6]], pin: YENI_PIN, yanlisPin: PINS.patron, ad: 'geri-gercek' });
          esit([belgeleri(k), URUNLER.map(k.bakiye)], [[[1, 0], [2, 0], [3, 0], [11, 0]], [bitince[0], bitince[1], 6]], 'geri gelince belgeler ve adetler');
          await until(async () => (await k.belgeleriAl(), devirler(k).length > 1), 60_000, 'panel geri gelen belgenin devrini almadı');
          esit(devirler(k), [['deneme_bitti', [1, 2, 11]], ['geri_yukle', [3]]], 'panelin aldığı devirler');
          await context.close();
        },
      ],
    ]);
  }
  return results;
}
