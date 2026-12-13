/**
 * Kasa açılışı (K5; docs/03-ENTEGRASYON.md §4d) uçtan uca, sahte Asil yönetim paneliyle. Panel, sunucu testlerinin sahte
 * panelidir (tests/sahte-ladmin.ts: açılışın üç ucu, panelle aynı durum kodları ve gövdeler); burada gerçek HTTP ile
 * konuşur. Kasa gerçek sunucu, pencere gerçek tarayıcı. Kasa Windows kurulumundaki gibi bekçi altında sayılır (bağlantılar
 * ayarlar dosyasına yazılınca yeniden başlar): bekçinin işini akış yapar (dosyayı okur, sunucuyu aynı veri klasörüyle
 * yeniden başlatır).
 *
 * 1. İnternet varken (küçük kasa bilgisayarı): "Denemeyi bitir" asıl yönetici girişini açar; yanlış parola ve asıl olmayan
 *    yönetici okunur cümleyle reddedilir, iki adımlı kod sorulur; şube adımında kurulu şube gri ve seçilemez, arada kurulan
 *    şube 409 ile griye döner ve kasa bağlanmaz; boş şube seçilince bağlantılar ayarlar dosyasına yazılır, ilk personelin
 *    PIN'leri kasanın açık anahtarıyla şifreli gelir, teslim onayı şubenin anahtarıyla imzalı gider. Pencere yeniden
 *    başlamayı bekler, sonra patronun PIN'iyle gerçek kullanım başlar: ilk personel panelde girilen PIN'leriyle girer, örnek
 *    PIN'ler kapanır. Parola ve belirteç günlüğe, ayarlar dosyasına ve veritabanına düşmez.
 * 2. İnternet yokken (tablet): panel yanıt vermez, giriş adımı "Sonraya bırak"ı gösterir; kasa yeni PIN'le gerçek
 *    kullanıma geçer, kabukta "doğrulama bekliyor" şeridi kalır. İnternet gelince şeridin "Bağla"sı giriş ve tek şube
 *    onayını açar; kasa şubesine bağlanır, şerit kalkar. Gerçek kullanımdaki kasaya ilk personel inmez.
 *
 * 3. Ayarlar'daki kartın yolu (telefon): bağlanmış kasada pencere 3. adımdan açılır; patron kendi PIN'ini seçince sonuç
 *    penceresi kimin yeni PIN'iyle girdiğini ve atlananı nedeniyle söyler. İki yolda da sonuç penceresi, gerçek kullanım
 *    başlayıp kart ve şerit kalktıktan sonra Tamam'a basılana dek durur.
 *
 * Bu akış gerçek Windows kasasını ve canlı paneli denemez: ikisi sahada bir kez görülmeli (docs/KALANLAR.md).
 * Görüntüler e2e/out/acilis-*.png.
 */
import { createServer } from 'node:http';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tsImport } from 'tsx/esm/api';
import { apiClient, freePort, openContext, PINS, ROOT, settle, startServer } from './lib.mjs';

/** Panelde şube açılırken girilen ilk personel (düz PIN yalnız burada ve panelde; kasaya şifreli gider) */
const PERSONEL = [
  { rol: 'patron', ad: 'Ayşe Kaya', pin: '4821' },
  { rol: 'mudur', ad: 'Mehmet Demir', pin: '5937' },
  { rol: 'kasiyer', ad: 'Zeynep Ak', pin: '6142' },
];
const ETIKET = { patron: 'Patron', mudur: 'Müdür', kasiyer: 'Barista' };
/** Asıl yöneticinin iki adımlı kodu (1. senaryo) */
const IKI_ADIM = '482917';
const BEKLIYOR = 'Yönetim konsolu doğrulaması bekliyor';
const YENIDEN = 'AsilPOS yeni bağlantılarla yeniden başlıyor';

const assert = (ok, msg) => {
  if (!ok) throw new Error(msg);
};

async function until(fn, timeoutMs, label) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const v = await fn().catch(() => null);
    if (v) return v;
    if (Date.now() > deadline) throw new Error(`${label}: ${Math.round(timeoutMs / 1000)} sn içinde olmadı`);
    await new Promise((r) => setTimeout(r, 300));
  }
}

/**
 * Sahte paneli gerçek HTTP ile sunar. `panel.mod = 'ag'` iken panel ağ hatası verir: bağlantı yanıtsız kesilir (kasa için
 * internet yok). `init(sube)` panelin başlangıç durumunu verir
 */
async function panelSunucusu(init) {
  const { sahteLadmin, sube, ASIL } = await tsImport(join(ROOT, 'tests/sahte-ladmin.ts'), import.meta.url);
  const port = await freePort();
  const adres = `http://127.0.0.1:${port}`;
  const panel = sahteLadmin({ adres, ...init(sube) });
  const server = createServer((req, res) => {
    const parts = [];
    req.on('data', (c) => parts.push(c));
    req.on('end', async () => {
      try {
        const r = await panel.fetch(new URL(req.url ?? '/', adres), { method: req.method, headers: req.headers, body: Buffer.concat(parts).toString('utf8') });
        res.writeHead(r.status, { 'content-type': r.headers.get('content-type') ?? 'application/json' }).end(await r.text());
      } catch {
        req.socket.destroy();
      }
    });
  });
  await new Promise((ok) => server.listen(port, '127.0.0.1', ok));
  return {
    panel,
    adres,
    ASIL,
    close: () =>
      new Promise((ok) => {
        server.close(() => ok());
        server.closeAllConnections?.();
      }),
  };
}

/** Bekçinin okuyucusu gibi: ayarlar dosyasının ANAHTAR=değer satırları (# yorum, tırnak soyulur). Dosya yoksa boş */
function ayarlar(dataDir) {
  const file = join(dataDir, 'ayarlar.env');
  const out = {};
  if (!existsSync(file)) return out;
  for (const line of readFileSync(file, 'utf8').replace(/^﻿/, '').split(/\r?\n/)) {
    const m = /^\s*([A-Za-z0-9_]+)\s*=\s*(.*)$/.exec(line);
    if (m) out[m[1]] = m[2].trim().replace(/^(["'])(.*)\1$/, '$2');
  }
  return out;
}

/**
 * Yeni kasa, Windows kurulumundaki gibi: bekçi altında (ASILPOS_STDIN_CONTROL: ayarlar dosyası değişince yeniden başlar),
 * panelin adresi kurucunun bıraktığı (kullanılmış) kurulum kodu dosyasından. Kasada şube anahtarı yok
 */
const kasaAc = (adres) =>
  startServer({
    env: { ASILPOS_STDIN_CONTROL: '1' },
    prepare: (dataDir) => writeFileSync(join(dataDir, 'kurulum-kodu.json.kullanildi'), JSON.stringify({ adres, kod: 'Acilis_e2e-kullanilmis-kod-0001' })),
  });

/** PIN'le giriş: durum kodu ve giren kişi (belirteç döndürülmez) */
async function pinle(base, pin) {
  const res = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ pin }) });
  const json = await res.json().catch(() => null);
  return { status: res.status, me: json?.me ?? null, token: json?.token ?? null };
}

/** Parola ve belirteç kasanın günlüğünde, ayarlar dosyasında ve veritabanı dosyalarında geçmez */
function sizinti(server, gizliler) {
  const bulunan = [];
  const yerler = [['sunucu günlüğü', Buffer.from(server.log(), 'utf8')]];
  for (const ad of ['ayarlar.env', 'lafpos.db', 'lafpos.db-wal']) {
    const file = join(server.dataDir, ad);
    if (existsSync(file)) yerler.push([ad, readFileSync(file)]);
  }
  for (const [ad, icerik] of yerler) for (const [ne, deger] of gizliler) if (deger && icerik.includes(Buffer.from(deger, 'utf8'))) bulunan.push(`${ne} ${ad} içinde`);
  return bulunan;
}

const bitirDugmesi = (page) => page.getByRole('note').getByRole('button', { name: 'Denemeyi bitir', exact: true });

/** "Denemeyi bitir"den sonra deneme durumunun yeniden sorulması (gerçek kullanım başladı: kart ve şerit bununla kalkar) */
const durumYenilendi = (page) => page.waitForResponse((r) => r.request().method() === 'GET' && new URL(r.url()).pathname === '/api/admin/deneme' && r.ok(), { timeout: 30_000 });

/**
 * İlk personelin sonuç penceresi durum yenilendikten sonra da açık: kendiliğinden kapanmaz ve "Gerçek kullanım zaten
 * başlamış" uyarısı çıkmaz (pencere denemeyi kendisi bitirdi)
 */
async function sonucDurur(page, sonuc) {
  await page.waitForTimeout(600);
  assert(await sonuc.isVisible(), 'ilk personelin sonuç penceresi Tamam’a basılmadan kapandı');
  assert(!(await page.getByText('Gerçek kullanım zaten başlamış').count()), 'denemeyi bitiren pencereye "Gerçek kullanım zaten başlamış" uyarısı çıktı');
}
const sayfaHatalari = (problems) => problems.filter((p) => p.startsWith('sayfa hatası'));

export async function runAcilis(browser) {
  const results = [];
  const step = async (name, fn) => {
    try {
      await fn();
      results.push({ name, ok: true });
    } catch (e) {
      results.push({ name, ok: false, error: String(e?.message ?? e).split('\n')[0] });
    }
  };

  // 1. İnternet varken: giriş, şube, yeniden başlama, PIN adımı
  {
    const fake = await panelSunucusu((sube) => ({ subeler: [sube('tuzla', 'Tuzla'), sube('kadikoy', 'Kadıköy'), sube('moda', 'Moda'), sube('marina', 'Marina', true)], personel: PERSONEL, anahtar: 'e2e-sube-anahtari-'.padEnd(44, 'k') }));
    const { panel, ASIL } = fake;
    panel.hesaplar[0].kod = IKI_ADIM;
    let server = null;
    let ctx = null;
    try {
      server = await kasaAc(fake.adres);
      const api = apiClient(server.base);
      await api.loginAll();
      const once = await api.call('patron', 'GET', '/bootstrap');
      ctx = await openContext(browser, 'kucuk-pc', api.tokens.patron);
      const { page } = ctx;
      const dialog = (name) => page.getByRole('dialog', { name, exact: true });

      await step('yeni kasada "Denemeyi bitir" asıl yönetici girişini açar; yanlış parola, asıl olmayan yönetici ve yanlış iki adımlı kod okunur cümleyle reddedilir, doğru kodla şubeler gelir', async () => {
        await page.goto(server.base + '/yonetim/ayarlar', { waitUntil: 'domcontentloaded' });
        await settle(page);
        await bitirDugmesi(page).click({ timeout: 8000 });
        const giris = dialog('Asıl yönetici girişi');
        await giris.waitFor({ timeout: 8000 });
        assert((await giris.innerText()).includes('Adım 1 / 3'), 'giriş adımı "Adım 1 / 3" demiyor');
        assert(!(await giris.getByRole('alert').count()), `panel yanıt verirken giriş adımında uyarı var: ${await giris.getByRole('alert').first().innerText().catch(() => '')}`);
        await page.screenshot({ path: join(ROOT, 'e2e/out/acilis-giris.png') });
        const gir = async (eposta, parola) => {
          await giris.getByLabel('E-posta', { exact: true }).fill(eposta);
          await giris.getByLabel('Parola', { exact: true }).fill(parola);
          await giris.getByRole('button', { name: 'Giriş yap', exact: true }).click();
        };
        await gir(ASIL.eposta, 'Yanlis-Parola-000!');
        await giris.getByRole('alert').filter({ hasText: 'E-posta ya da parola hatalı' }).waitFor({ timeout: 8000 });
        await gir(panel.hesaplar[1].eposta, panel.hesaplar[1].parola);
        await giris.getByRole('alert').filter({ hasText: 'Kasayı yalnız asıl yönetici açar' }).waitFor({ timeout: 8000 });
        await gir(ASIL.eposta, ASIL.parola);
        const kod = giris.getByLabel(/^İki adımlı doğrulama kodu/);
        await kod.waitFor({ timeout: 8000 });
        await kod.fill('000000');
        await giris.getByRole('button', { name: 'Giriş yap', exact: true }).click();
        await giris.getByRole('alert').filter({ hasText: 'İki adımlı doğrulama kodu tutmadı' }).waitFor({ timeout: 8000 });
        await kod.fill(IKI_ADIM);
        await giris.getByRole('button', { name: 'Giriş yap', exact: true }).click();
        await dialog('Hangi şube açılacak').waitFor({ timeout: 8000 });
        // Giriş istekleri kasayı tanıtır; ilk personelin şifreleneceği açık anahtar girişte gitmez
        const girisler = panel.calls.filter((c) => c.path === '/api/asilpos/acilis/giris' && c.body?.eposta);
        assert(girisler.length === 5, `panele ${girisler.length} giriş isteği gitti (beklenen 5)`);
        assert(girisler.every((c) => typeof c.body.kasa?.kimlik === 'string' && !c.body.kasa.acikAnahtar), 'giriş isteği kasa kimliğini taşımıyor ya da açık anahtarı taşıyor');
      });

      await step('şube adımı: kurulu Marina gri ve seçilemez; arada kurulan Tuzla 409 ile griye döner ve kasa bağlanmaz; Kadıköy seçilince bağlantılar yazılır, ilk personel iner, teslim onayı imzalı gider', async () => {
        const sube = dialog('Hangi şube açılacak');
        assert((await sube.innerText()).includes(`Adım 2 / 3 · ${ASIL.ad} olarak girildi`), 'şube adımının alt yazısı giren kişiyi söylemiyor');
        const satir = (ad) => sube.getByRole('radio', { name: new RegExp(`^${ad}`) });
        const marina = satir('Marina');
        assert((await marina.getAttribute('aria-disabled')) === 'true', 'kurulu Marina seçilebilir görünüyor');
        const marinaYazi = await marina.innerText();
        assert(marinaYazi.includes('Kurulu: değiştirmek için Yönetim konsolu') && marinaYazi.includes('son gün 27 Kas'), `Marina satırı: ${marinaYazi.replace(/\s+/g, ' ')}`);
        // Gri satıra dokunmak (Playwright seçilemez saydığı için zorla) hiçbir şey seçmez
        await marina.click({ force: true });
        assert((await marina.getAttribute('aria-checked')) === 'false', 'kurulu Marina seçildi');
        assert(await sube.getByRole('button', { name: 'Şube seçin', exact: true }).isDisabled(), 'şube seçilmeden bağlama düğmesi açık');
        // Tuzla, pencere açıkken başka bir kasaya kuruldu: panel bağlamayı 409 ile reddeder. Seçilebilir iki şube kaldığı için
        // liste durur (tek şube kalsaydı pencere "<Şube> açılacak" onayına geçerdi: 2. senaryo)
        panel.subeler.find((s) => s.id === 'tuzla').kasa = { durum: 'kurulu', sonGun: '2026-12-11' };
        await satir('Tuzla').click();
        await sube.getByRole('button', { name: 'Tuzla şubesini aç', exact: true }).click();
        await sube.getByRole('alert').filter({ hasText: 'Tuzla şubesinde kurulu bir kasa var' }).waitFor({ timeout: 8000 });
        await until(async () => (await satir('Tuzla').getAttribute('aria-disabled')) === 'true', 5000, 'arada kurulan Tuzla satırı griye dönmedi');
        assert((await satir('Tuzla').innerText()).includes('son gün 11 Ara'), 'Tuzla satırı panelin verdiği son günü yazmıyor');
        assert(!ayarlar(server.dataDir).LAFMALIYET_SYNC_SECRET, 'reddedilen bağlamada ayarlar dosyasına anahtar yazıldı');
        assert((await api.call('patron', 'GET', '/bootstrap')).branchName === once.branchName, 'reddedilen bağlamada kasanın şubesi değişti');
        await page.screenshot({ path: join(ROOT, 'e2e/out/acilis-sube.png') });

        await satir('Kadıköy').click();
        await sube.getByRole('button', { name: 'Kadıköy şubesini aç', exact: true }).click();
        const hazir = dialog('Gerçek kullanıma başla · Kadıköy');
        await hazir.waitFor({ timeout: 10_000 });
        const yazi = await hazir.innerText();
        for (const beklenen of ['Adım 3 / 3', 'Şube bağlandı: Kadıköy', `${ASIL.ad} hesabıyla`, 'Yönetim konsolundan gelen ilk personel', ...PERSONEL.map((k) => `${ETIKET[k.rol]}: ${k.ad}`)])
          assert(yazi.includes(beklenen), `bağlanan şubenin penceresinde "${beklenen}" yok`);
        // Bekçi altında: bağlantılar yazıldı, sunucu yeniden başlayana dek düğme kapalı
        await hazir.getByRole('status').filter({ hasText: YENIDEN }).waitFor({ timeout: 5000 });
        assert(await hazir.getByRole('button', { name: 'Denemeyi bitir', exact: true }).isDisabled(), 'yeniden başlama beklenirken "Denemeyi bitir" açık');
        await page.screenshot({ path: join(ROOT, 'e2e/out/acilis-yeniden-basliyor.png') });
        const yazilan = ayarlar(server.dataDir);
        assert(yazilan.LAFMALIYET_URL === fake.adres, `ayarlar dosyasındaki panel adresi: ${yazilan.LAFMALIYET_URL}`);
        assert(yazilan.LAFMALIYET_SYNC_SECRET === panel.anahtar, 'ayarlar dosyasındaki anahtar panelin verdiği değil');
        const baglamalar = panel.calls.filter((c) => c.path === '/api/asilpos/acilis/bagla');
        assert(baglamalar.length === 2 && baglamalar[0].body.sube === 'tuzla' && baglamalar[1].body.sube === 'kadikoy', `bağlama istekleri: ${baglamalar.map((c) => c.body?.sube).join(', ')}`);
        assert(typeof baglamalar[1].body.kasa?.acikAnahtar === 'string' && baglamalar[1].body.kasa.acikAnahtar.length > 100, 'bağlama isteği kasanın açık anahtarını taşımıyor');
        assert(panel.sifreli.length === PERSONEL.length, `panel ${panel.sifreli.length} PIN şifreledi (beklenen ${PERSONEL.length})`);
        assert(panel.teslimler === 1, `teslim onayı ${panel.teslimler} kez kabul edildi (beklenen 1; imza şubenin anahtarıyla)`);
        assert((await api.call('patron', 'GET', '/bootstrap')).branchName === 'Kadıköy', 'kasanın şubesi Kadıköy olmadı');
      });

      await step('bekçi sunucuyu yeni bağlantılarla yeniden başlatınca pencere kaldığı adımda sürer; patronun PIN’iyle gerçek kullanım başlar, ilk personel panelde girilen PIN’leriyle girer, örnek PIN’ler kapanır', async () => {
        const hazir = dialog('Gerçek kullanıma başla · Kadıköy');
        const bitir = hazir.getByRole('button', { name: 'Denemeyi bitir', exact: true });
        await server.restart(ayarlar(server.dataDir));
        await until(async () => (await hazir.count()) === 1 && (await bitir.isEnabled()) && !(await hazir.getByText(YENIDEN).count()), 30_000, 'yeniden başlamadan sonra pencere açık kalıp düğmeyi açmadı');
        const durum = await api.call('patron', 'GET', '/admin/acilis');
        assert(durum.gerekli && durum.adim === 'hazir' && durum.sube?.id === 'kadikoy' && durum.yenidenBasliyor === false, `yeniden başlamadan sonra açılış durumu: ${JSON.stringify(durum).slice(0, 200)}`);
        // Patronun PIN'i panelden geliyor: yeni PIN zorunlu değil, isterse kendi seçer
        assert(!(await hazir.getByText('PIN’iniz hâlâ örnek PIN').count()), 'patronun PIN’i panelden gelirken yeni PIN isteniyor');
        await hazir.getByText('Kendi yeni PIN’imi seçeceğim').first().waitFor({ timeout: 5000 });
        await hazir.getByLabel(/^Onay için şu anki PIN/).fill(PINS.patron);
        const yenilendi = durumYenilendi(page);
        await bitir.click();
        const sonuc = dialog('Gerçek kullanım başladı');
        await sonuc.waitFor({ timeout: 20_000 });
        // Gerçek kullanım başlayınca durum yenilenir, deneme şeridi kalkar: sonuç penceresi Tamam'a basılana dek durur
        await yenilendi;
        await until(async () => (await bitirDugmesi(page).count()) === 0, 8000, 'gerçek kullanım başladı ama deneme şeridi duruyor');
        await sonucDurur(page, sonuc);
        const yazi = await sonuc.innerText();
        assert(yazi.includes('Yeni PIN’iyle girenler') && PERSONEL.every((k) => yazi.includes(`${ETIKET[k.rol]}: ${k.ad}`)) && !yazi.includes('Atlananlar'), `sonuç penceresi: ${yazi.replace(/\s+/g, ' ').slice(0, 300)}`);
        await page.screenshot({ path: join(ROOT, 'e2e/out/acilis-sonuc.png') });
        await sonuc.getByRole('button', { name: 'Tamam', exact: true }).click();
        await sonuc.waitFor({ state: 'hidden', timeout: 5000 });

        const rolu = { patron: 'patron', mudur: 'mudur', kasiyer: 'kasiyer' };
        let patron = null;
        for (const k of PERSONEL) {
          const r = await pinle(server.base, k.pin);
          assert(r.status === 200 && r.me?.name === k.ad && r.me?.role === rolu[k.rol], `${ETIKET[k.rol]} panelde girilen PIN’le giremedi: HTTP ${r.status} ${r.me?.name ?? ''} ${r.me?.role ?? ''}`);
          if (k.rol === 'patron') patron = r.token;
        }
        // Örnek PIN'li hesaplar kapandı: giriş ekranının listesinde yalnız ilk personel var, örnek PIN'ler gösterilmez
        const liste = await (await fetch(`${server.base}/api/auth/users`)).json();
        assert(liste.demoPins === null, 'gerçek kullanımda giriş ekranı örnek PIN’leri gösteriyor');
        assert(JSON.stringify(liste.users.map((u) => u.name).sort()) === JSON.stringify(PERSONEL.map((k) => k.ad).sort()), `gerçek kullanımda açık hesaplar: ${liste.users.map((u) => u.name).join(', ')}`);
        for (const kim of ['patron', 'garson']) assert((await pinle(server.base, PINS[kim])).status === 401, `${kim} örnek PIN’iyle hâlâ giriyor`);
        const call = async (path) => (await fetch(`${server.base}/api${path}`, { headers: { authorization: `Bearer ${patron}` } })).json();
        const boot = await call('/bootstrap');
        assert(boot.integrations.deneme === false && !boot.integrations.acilisBekliyor && boot.branchName === 'Kadıköy', `gerçek kullanımdaki kasa: deneme ${boot.integrations.deneme}, şube ${boot.branchName}`);
        assert((await call('/admin/acilis')).gerekli === false, 'gerçek kullanımdaki kasada açılış kapısı hâlâ açık');
        assert(panel.teslimler === 1, `teslim onayı ${panel.teslimler} kez gitti (beklenen 1)`);
        const sizan = sizinti(server, [['parola', ASIL.parola], ...panel.verilen.map((b) => ['belirteç', b])]);
        assert(!sizan.length, sizan.join(', '));
        const hatalar = sayfaHatalari(ctx.problems);
        assert(!hatalar.length, hatalar.join(' | '));
      });
    } catch (e) {
      results.push({ name: 'kasa açılışı (internet varken) kurulamadı', ok: false, error: String(e?.message ?? e).split('\n')[0] });
    } finally {
      await ctx?.context.close();
      await server?.stop();
      await fake.close();
    }
  }

  // 2. İnternet yokken: sonraya bırak, gerçek kullanım, şerit; internet gelince bağla
  {
    const fake = await panelSunucusu((sube) => ({ mod: 'ag', subeler: [sube('kadikoy', 'Kadıköy'), sube('marina', 'Marina', true)], personel: PERSONEL, anahtar: 'e2e-sube-anahtari-'.padEnd(44, 'm') }));
    const { panel, ASIL } = fake;
    const YENI_PIN = '7391';
    let server = null;
    let ctx = null;
    try {
      server = await kasaAc(fake.adres);
      const api = apiClient(server.base);
      await api.loginAll();
      ctx = await openContext(browser, 'tablet', api.tokens.patron);
      const { page } = ctx;
      const dialog = (name) => page.getByRole('dialog', { name, exact: true });
      const serit = page.getByRole('note').filter({ hasText: BEKLIYOR });

      await step('internet yokken giriş adımı "Sonraya bırak"ı gösterir; kasa yeni PIN’le gerçek kullanıma geçer, kabukta doğrulama şeridi kalır', async () => {
        await page.goto(server.base + '/yonetim/ayarlar', { waitUntil: 'domcontentloaded' });
        await settle(page);
        await bitirDugmesi(page).click({ timeout: 8000 });
        const giris = dialog('Asıl yönetici girişi');
        await giris.waitFor({ timeout: 15_000 });
        await giris.getByRole('alert').filter({ hasText: 'Yönetim konsoluna ulaşılamadı' }).waitFor({ timeout: 8000 });
        assert((await giris.innerText()).includes('İnternet yoksa sonraya bırakabilirsiniz'), 'ağ hatasında sonraya bırakma söylenmiyor');
        await giris.getByRole('button', { name: 'Yeniden dene', exact: true }).waitFor({ timeout: 5000 });
        await page.screenshot({ path: join(ROOT, 'e2e/out/acilis-internet-yok.png') });
        await giris.getByRole('button', { name: 'Sonraya bırak', exact: true }).click();
        const pin = dialog('Gerçek kullanıma başla');
        await pin.waitFor({ timeout: 8000 });
        await pin.getByText(BEKLIYOR).first().waitFor({ timeout: 5000 });
        await pin.getByRole('button', { name: 'Şimdi bağla', exact: true }).waitFor({ timeout: 5000 });
        // İlk personel yok: patronun örnek PIN'i gerçek kullanımda kalamaz
        await pin.getByText('PIN’iniz hâlâ örnek PIN').first().waitFor({ timeout: 5000 });
        await pin.getByLabel(/^Yeni PIN.iniz/).fill(YENI_PIN);
        await pin.getByLabel('Yeni PIN (tekrar)', { exact: true }).fill(YENI_PIN);
        await pin.getByLabel(/^Onay için şu anki PIN/).fill(PINS.patron);
        await pin.getByRole('button', { name: 'Denemeyi bitir', exact: true }).click();
        await pin.waitFor({ state: 'hidden', timeout: 20_000 });
        await serit.waitFor({ timeout: 8000 });
        assert((await serit.innerText()).includes('kasa şubesine bağlanmadı'), 'şerit kasanın şubesine bağlanmadığını söylemiyor');
        await page.screenshot({ path: join(ROOT, 'e2e/out/acilis-serit.png') });
        const boot = await api.call('patron', 'GET', '/bootstrap');
        assert(boot.integrations.deneme === false && boot.integrations.acilisBekliyor === true, `sonraya bırakılan kasa: deneme ${boot.integrations.deneme}, bekliyor ${boot.integrations.acilisBekliyor}`);
        assert((await pinle(server.base, YENI_PIN)).me?.role === 'patron', 'patron yeni PIN’iyle giremedi');
        assert((await pinle(server.base, PINS.patron)).status === 401, 'patronun örnek PIN’i hâlâ geçerli');
        assert(!ayarlar(server.dataDir).LAFMALIYET_SYNC_SECRET, 'bağlanmamış kasanın ayarlar dosyasında anahtar var');
        assert(!panel.calls.some((c) => c.path === '/api/asilpos/acilis/bagla'), 'internet yokken panele bağlama isteği gitti');
      });

      await step('internet gelince şeridin "Bağla"sı giriş ve tek şube onayını açar; kasa şubesine bağlanır, şerit kalkar, gerçek kullanımdaki kasaya ilk personel inmez', async () => {
        panel.mod = 'yeni';
        await serit.getByRole('button', { name: 'Bağla', exact: true }).click();
        const giris = dialog('Asıl yönetici girişi');
        await giris.waitFor({ timeout: 15_000 });
        const yazi = await giris.innerText();
        assert(yazi.includes('Adım 1 / 2') && yazi.includes('Kasa gerçek kullanımda ama şubesine bağlanmadı'), `şeritten açılan giriş adımı: ${yazi.replace(/\s+/g, ' ').slice(0, 200)}`);
        assert(!(await giris.getByRole('alert').count()), 'panel yanıt verirken giriş adımında uyarı var');
        await giris.getByLabel('E-posta', { exact: true }).fill(ASIL.eposta);
        await giris.getByLabel('Parola', { exact: true }).fill(ASIL.parola);
        await giris.getByRole('button', { name: 'Giriş yap', exact: true }).click();
        // Tek seçilebilir şube: liste çıkmaz, onay sorulur
        const tek = dialog('Kadıköy açılacak');
        await tek.waitFor({ timeout: 8000 });
        assert((await tek.innerText()).includes('Adım 2 / 2') && !(await tek.getByRole('radio').count()), 'tek şubede liste çıktı ya da adım sayısı yanlış');
        await page.screenshot({ path: join(ROOT, 'e2e/out/acilis-tek-sube.png') });
        await tek.getByRole('button', { name: 'Kadıköy şubesini aç', exact: true }).click();
        await tek.waitFor({ state: 'hidden', timeout: 10_000 });
        await page.getByText('Kasa Kadıköy şubesine bağlandı').first().waitFor({ timeout: 5000 });
        await serit.waitFor({ state: 'hidden', timeout: 8000 });
        const yazilan = ayarlar(server.dataDir);
        assert(yazilan.LAFMALIYET_URL === fake.adres && yazilan.LAFMALIYET_SYNC_SECRET === panel.anahtar, 'bağlantılar ayarlar dosyasına yazılmadı');
        const baglama = panel.calls.filter((c) => c.path === '/api/asilpos/acilis/bagla');
        assert(baglama.length === 1 && baglama[0].body.sube === 'kadikoy', `bağlama istekleri: ${baglama.map((c) => c.body?.sube).join(', ')}`);
        // Gerçek kullanımdaki kasa açık anahtar göndermez: PIN'ler kasada verilir, panelden inmez
        assert(!baglama[0].body.kasa?.acikAnahtar && panel.sifreli.length === 0 && panel.teslimler === 0, 'gerçek kullanımdaki kasaya ilk personel istendi ya da indi');
        // Bekçi yeni bağlantılarla yeniden başlatır: kasa şubesinde açılır, şerit dönmez
        await server.restart(ayarlar(server.dataDir));
        const patron = await pinle(server.base, YENI_PIN);
        assert(patron.status === 200, 'yeniden başlamadan sonra patron PIN’iyle giremedi');
        const call = async (path) => (await fetch(`${server.base}/api${path}`, { headers: { authorization: `Bearer ${patron.token}` } })).json();
        const boot = await call('/bootstrap');
        assert(boot.branchName === 'Kadıköy' && !boot.integrations.acilisBekliyor, `bağlanan kasa: şube ${boot.branchName}, bekliyor ${boot.integrations.acilisBekliyor}`);
        assert((await call('/admin/acilis')).gerekli === false, 'bağlanan kasada açılış kapısı hâlâ açık');
        for (const k of PERSONEL) assert((await pinle(server.base, k.pin)).status === 401, `${ETIKET[k.rol]} panelin PIN’iyle gerçek kullanımdaki kasaya girdi`);
        await page.reload({ waitUntil: 'domcontentloaded' });
        await settle(page);
        assert(!(await serit.count()), 'yeniden başlamadan sonra doğrulama şeridi geri geldi');
        const sizan = sizinti(server, [['parola', ASIL.parola], ...panel.verilen.map((b) => ['belirteç', b])]);
        assert(!sizan.length, sizan.join(', '));
        const hatalar = sayfaHatalari(ctx.problems);
        assert(!hatalar.length, hatalar.join(' | '));
      });
    } catch (e) {
      results.push({ name: 'kasa açılışı (internet yokken) kurulamadı', ok: false, error: String(e?.message ?? e).split('\n')[0] });
    } finally {
      await ctx?.context.close();
      await server?.stop();
      await fake.close();
    }
  }

  // 3. Ayarlar'daki kartın yolu (telefon): bağlanmış kasada pencere 3. adımdan açılır; patron kendi PIN'ini seçer
  {
    const fake = await panelSunucusu((sube) => ({ subeler: [sube('kadikoy', 'Kadıköy')], personel: PERSONEL, anahtar: 'e2e-sube-anahtari-'.padEnd(44, 'c') }));
    const { panel, ASIL } = fake;
    const KENDI_PIN = '8264';
    let server = null;
    let ctx = null;
    try {
      server = await kasaAc(fake.adres);
      const api = apiClient(server.base);
      await api.loginAll();
      // Giriş ve şube bu senaryoda arayüzsüz (1. senaryo pencereden dener): pencerenin sorduğu uçlar aynı sırayla
      await api.call('patron', 'GET', '/admin/acilis');
      await api.call('patron', 'POST', '/admin/acilis/giris', { eposta: ASIL.eposta, parola: ASIL.parola });
      await api.call('patron', 'POST', '/admin/acilis/bagla', { sube: 'kadikoy' });
      await server.restart(ayarlar(server.dataDir));
      ctx = await openContext(browser, 'telefon', api.tokens.patron);
      const { page } = ctx;
      const dialog = (name) => page.getByRole('dialog', { name, exact: true });

      await step('Ayarlar’daki kartın düğmesi bağlanmış kasada pencereyi 3. adımdan açar; patron kendi PIN’ini seçince sonuç penceresi kimin girdiğini ve atlananı nedeniyle söyler, Tamam’a basılana dek durur', async () => {
        await page.goto(server.base + '/yonetim/ayarlar', { waitUntil: 'domcontentloaded' });
        await settle(page);
        const kart = page.getByRole('button', { name: 'Denemeyi bitir, gerçek kullanıma başla', exact: true });
        await kart.scrollIntoViewIfNeeded();
        await kart.click({ timeout: 8000 });
        const hazir = dialog('Gerçek kullanıma başla · Kadıköy');
        await hazir.waitFor({ timeout: 10_000 });
        const once = await hazir.innerText();
        assert(once.includes('Adım 3 / 3') && once.includes('Şube bağlandı: Kadıköy') && !once.includes(YENIDEN), `yeniden açılan pencere 3. adımda değil: ${once.replace(/\s+/g, ' ').slice(0, 200)}`);
        await hazir.getByText('Kendi yeni PIN’imi seçeceğim').first().click();
        await hazir.getByLabel(/^Yeni PIN.iniz/).fill(KENDI_PIN);
        await hazir.getByLabel('Yeni PIN (tekrar)', { exact: true }).fill(KENDI_PIN);
        await hazir.getByLabel(/^Onay için şu anki PIN/).fill(PINS.patron);
        const yenilendi = durumYenilendi(page);
        await hazir.getByRole('button', { name: 'Denemeyi bitir', exact: true }).click();
        const sonuc = dialog('Gerçek kullanım başladı');
        await sonuc.waitFor({ timeout: 20_000 });
        // Durum yenilenince "Deneme modu" kartı kalkar; pencere kartla birlikte kapanmaz
        await yenilendi;
        await until(async () => (await kart.count()) === 0, 8000, 'gerçek kullanım başladı ama Deneme modu kartı duruyor');
        await sonucDurur(page, sonuc);
        const yazi = (await sonuc.innerText()).replace(/\s+/g, ' ');
        for (const beklenen of ['Yeni PIN’iyle girenler', 'Müdür: Mehmet Demir', 'Barista: Zeynep Ak', 'Atlananlar', 'Patron (Ayşe Kaya): Yazdığınız yeni PIN geçti']) assert(yazi.includes(beklenen), `sonuç penceresinde "${beklenen}" yok: ${yazi.slice(0, 300)}`);
        await page.screenshot({ path: join(ROOT, 'e2e/out/acilis-sonuc-atlanan.png') });
        await sonuc.getByRole('button', { name: 'Tamam', exact: true }).click();
        await sonuc.waitFor({ state: 'hidden', timeout: 5000 });
        const patron = await pinle(server.base, KENDI_PIN);
        assert(patron.status === 200 && patron.me?.role === 'patron', 'patron kendi seçtiği PIN’le giremedi');
        for (const k of PERSONEL.filter((x) => x.rol !== 'patron')) {
          const r = await pinle(server.base, k.pin);
          assert(r.status === 200 && r.me?.name === k.ad, `${ETIKET[k.rol]} panelde girilen PIN’le giremedi: HTTP ${r.status}`);
        }
        assert((await pinle(server.base, PERSONEL[0].pin)).status === 401, 'patron kendi PIN’ini seçti ama panelin Patron PIN’i de geçiyor');
        assert(panel.teslimler === 1, `teslim onayı ${panel.teslimler} kez gitti (beklenen 1)`);
        const hatalar = sayfaHatalari(ctx.problems);
        assert(!hatalar.length, hatalar.join(' | '));
      });
    } catch (e) {
      results.push({ name: 'kasa açılışı (kartın yolu) kurulamadı', ok: false, error: String(e?.message ?? e).split('\n')[0] });
    } finally {
      await ctx?.context.close();
      await server?.stop();
      await fake.close();
    }
  }
  return results;
}
