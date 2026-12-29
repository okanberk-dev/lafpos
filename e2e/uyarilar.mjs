/**
 * Uyarılar ne olduğunu söyler (28 Aralık 2026; docs/UYARILAR.md): gerçek sunucu, eğitim yazarkasası. Akışlarla koşar (run.mjs):
 *
 * 1. Cihazda alınan ama adisyona yazılamayan ödeme (K-301): açık ekranda kendiliğinden belirir, her ekranda durur, sayfa ve
 *    kasa programı yeniden açılınca kaybolmaz, müşteri ekranında görünmez; ödeme penceresi yeniden ödeme aldırmaz. İki
 *    dilde, telefon, dar telefon, tablet, kasa bilgisayarı ve koyu temada taşma ve 44 px. Kasiyer yetkili PIN'iyle kapatır.
 * 2. Yanıtı kaybolan cihaz gönderimi (K-303): kasiyer cihaza bakmaya yönlenir, "Yeniden dene" ikinci sepet yollamaz.
 *    Yanıtı kaybolan ödeme (K-306): "Yeniden dene" aynı isteği yollar, ödeme bir kez yazılır.
 * 3. Kodlu bildirim ve Kopyala: metin panoya gider, pano kapalıysa seçili kutuda çıkar; Yardım'da Son uyarılar ve kod araması.
 * 4. Çizimi bozulan ekran boş kalmaz (K-901), menü çalışır; müşteri ekranı nedensiz bekler. Hata kaydında kod ve Kopyala.
 * 5. Kasa kapalıyken açılan ekran oturumu düşürmez, kasa dönünce kaldığı yerden sürer.
 *
 * Görüntüler e2e/out/uyari-*.png.
 */
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { apiClient, openContext, overflowReport, PINS, ROOT, seedFloor, settle, smallTargets, startServer, SWEEP_VIEWPORTS } from './lib.mjs';

const assert = (ok, message) => {
  if (!ok) throw new Error(message);
};

/** Ödeme düğmesi: "₺120,00 Nakit al", "Take ₺120.00 · Cash" */
const NAKIT_AL = /(Nakit al|^Take .+ · Cash)$/;

/** Görünen durumun denetimi (taşma, dokunmatikte 44 px, beklenmeyen konsol ve istek) ve görüntüsü */
async function denetle(page, problems, viewport, ad, izin = []) {
  // Açılış ekranı sönerken bakılmaz: yeniden yüklenen sayfada kutu, adın yazısı solarken çizilmiş olabilir
  // (kasaya ulaşılamayan açılış ekranı kalıcıdır, kodu yazar)
  await page.waitForFunction(() => !document.querySelector('.acilis-ad') || !!document.querySelector('[data-kod="K-201"]'), null, { timeout: 15_000 });
  await settle(page);
  const found = problems.filter((p) => !izin.some((re) => re.test(p)));
  const overflow = await overflowReport(page);
  if (overflow.page > 1) found.push(`sayfa ${overflow.page} px yatay taşıyor`);
  for (const o of overflow.items) found.push(`${o.kind ?? 'taşan öğe'}: ${o.text}`);
  if (SWEEP_VIEWPORTS[viewport].hasTouch) {
    const small = await smallTargets(page);
    if (small.length) found.push(`44 px altı ${small.length} hedef: ${small.slice(0, 6).join(', ')}`);
  }
  await page.screenshot({ path: join(ROOT, `e2e/out/uyari-${ad}-${viewport}.png`) });
  assert(!found.length, `${viewport} › ${ad}: ${found.join('; ')}`);
}

/** `yalniz`: yalnız adı bu kalıba uyan adımlar (elle bakarken) */
export async function runUyarilar(browser, yalniz = null) {
  const results = [];
  const step = async (name, fn) => {
    if (yalniz && !yalniz.test(name)) return;
    try {
      await fn();
      results.push({ name, ok: true });
    } catch (e) {
      results.push({ name, ok: false, error: String(e?.message ?? e).split('\n')[0] });
    }
  };
  mkdirSync(join(ROOT, 'e2e/out'), { recursive: true });
  const server = await startServer();
  /** Sayfayı açar, işi koşar, kapatır; düşerse son hâli e2e/out/hata-uyari-*.png */
  const sayfada = async (viewport, who, dil, fn) => {
    const { context, page, problems } = await openContext(browser, viewport, who ? api.tokens[who] : null, { dil });
    const ac = async (path) => {
      await page.goto(server.base + path, { waitUntil: 'domcontentloaded' });
      await settle(page);
    };
    try {
      await fn({ page, problems, ac, context });
    } catch (e) {
      await page.screenshot({ path: join(ROOT, `e2e/out/hata-uyari-${viewport}-${who ?? 'giris'}.png`) }).catch(() => null);
      throw e;
    } finally {
      await context.close();
    }
  };
  const api = apiClient(server.base);
  try {
    await api.loginAll();
    const seed = await seedFloor(api);
    const urun = seed.boot.products.find((p) => p.active && !p.hidden && p.priceL == null && p.optionGroupIds.length === 0 && !p.isService);
    const kart = seed.boot.paymentMethods.find((m) => m.kind === 'kart');
    await api.call('patron', 'PUT', '/okc/settings', { provider: 'simulator', mode: 'anlik', auto: true });
    const adisyon = async () => {
      const o = await api.call('kasa', 'POST', '/orders', { type: 'tezgah' });
      return api.call('kasa', 'POST', `/orders/${o.id}/items`, { items: [{ productId: urun.id, qty: 1 }] });
    };
    const uyarilar = () => api.call('garson', 'GET', '/okc/para-uyarilari');
    const kutu = (page) => page.locator('[data-para-uyarisi="K-301"]');
    const odemeyiAc = async (page) => {
      // Telefonda Öde sepetin içinde
      const sepet = page.getByRole('button', { name: /^(Sepet|Basket): / });
      const ode = page.getByRole('button', { name: /^(Öde|Pay) · / });
      await sepet.or(ode).first().waitFor({ timeout: 8000 });
      if (await sepet.isVisible().catch(() => false)) await sepet.click();
      await ode.click();
      const dialog = page.getByRole('dialog', { name: /^(Ödeme|Payment) · / });
      await dialog.waitFor({ timeout: 8000 });
      return dialog;
    };

    const o1 = await adisyon();
    await step('Cihazda alınan ama adisyona yazılamayan ödeme açık ekranda kendiliğinden belirir; sayfa ve kasa programı yeniden açılınca da durur', async () => {
      await sayfada('bilgisayar', 'garson', 'tr', async ({ page, problems, ac }) => {
        await ac('/masalar');
        const { receipt } = await api.call('kasa', 'POST', `/okc/orders/${o1.id}/send`, {});
        // Kasanın kayıt işlemi hata verir: ödeme satırı yazılamaz (cihaz parayı almıştır)
        const dosya = () => new Database(join(server.dataDir, 'lafpos.db'));
        let d = dosya();
        d.exec("create trigger e2e_boz before insert on payments begin select raise(abort, 'deneme arizasi'); end");
        d.close();
        await api.call('kasa', 'POST', `/okc/simulator/baskets/${receipt.id}/pay`, { payments: [{ type: 3, amount: receipt.amount }] }).catch(() => null);
        d = dosya();
        d.exec('drop trigger e2e_boz');
        d.close();
        await kutu(page).waitFor({ timeout: 8000 });
        assert((await uyarilar()).length === 1, 'para uyarısı sunucuda yok');
        await page.reload({ waitUntil: 'domcontentloaded' });
        await kutu(page).waitFor({ timeout: 8000 });
        await server.restart();
        await page.reload({ waitUntil: 'domcontentloaded' });
        await kutu(page).waitFor({ timeout: 15_000 });
        await denetle(page, problems, 'bilgisayar', 'k301-masalar-tr', [/ERR_|50\d|WebSocket|events|Failed to load resource/]);
      });
    });

    await step('Uyarı her ekranda, iki dilde, bütün boyutlarda ve koyu temada; müşteri ekranlarında yok; ödeme penceresi yeniden ödeme aldırmaz', async () => {
      for (const [viewport, who, dil, path] of [
        ['telefon', 'garson', 'tr', '/masalar'],
        ['kucuk-telefon', 'kasa', 'en', '/siparisler'],
        ['tablet', 'bar', 'tr', '/mutfak'],
        ['dokunmatik-pc', 'kasa', 'tr', '/kasa'],
        ['yatay-telefon', 'garson', 'tr', '/masalar'],
        ['koyu', 'patron', 'en', '/raporlar'],
        ['koyu-telefon', 'patron', 'tr', '/yonetim'],
      ])
        await sayfada(viewport, who, dil, async ({ page, problems, ac }) => {
          await ac(path);
          await kutu(page).waitFor({ timeout: 8000 });
          await denetle(page, problems, viewport, `k301${path.replaceAll('/', '-')}-${dil}`);
        });
      for (const path of ['/musteri-ekrani', '/cagri'])
        await sayfada('tablet', 'kasa', 'tr', async ({ page, ac }) => {
          await ac(path);
          assert((await page.getByText(/K-301/).count()) === 0, `${path}: müşteri uyarıyı görüyor`);
        });
      for (const [viewport, who, dil] of [
        ['telefon', 'kasa', 'tr'],
        ['kucuk-telefon', 'kasa', 'en'],
        ['tablet', 'kasa', 'tr'],
        ['dokunmatik-pc', 'kasa', 'tr'],
        ['koyu', 'patron', 'en'],
      ])
        await sayfada(viewport, who, dil, async ({ page, problems, ac }) => {
          await ac(`/adisyon/${o1.id}`);
          const dialog = await odemeyiAc(page);
          await dialog.locator('[data-para-uyarisi="K-301"]').waitFor({ timeout: 8000 });
          assert(await dialog.getByRole('button', { name: /^(Cihazda alındı, yeniden almayın|Taken on the device, don’t take it again)$/ }).isDisabled(), 'ödeme düğmesi açık');
          await denetle(page, problems, viewport, `k301-odeme-${dil}`);
        });
    });

    await step('Kasiyer uyarıyı yetkili PIN’iyle kapatır; ödeme elle bir kez yazılır', async () => {
      await sayfada('tablet', 'kasa', 'tr', async ({ page, problems, ac }) => {
        await ac('/masalar');
        await kutu(page).getByRole('button', { name: 'Anladım', exact: true }).click();
        await page.getByRole('button', { name: 'Fişi gördüm', exact: true }).click();
        const onay = page.getByRole('dialog').filter({ hasText: 'Cihazda alınan ödeme adisyona elle işlenecek' });
        await onay.waitFor({ timeout: 8000 });
        await denetle(page, problems, 'tablet', 'k301-yetkili-onayi-tr', [/403/]);
        for (const r of PINS.mudur) await onay.getByRole('button', { name: r, exact: true }).click();
        await onay.getByRole('button', { name: 'Onayla' }).click();
        await kutu(page).waitFor({ state: 'detached', timeout: 8000 });
        await page.getByText(/^Uyarı kapatıldı; .+ tutarını "Başka yoldan aldım" ile işleyin/).waitFor({ timeout: 8000 });
        // Adisyonda tek yol elle işlemek: tutar dolu, düğme bunu söyler, cihaza gitmez
        await ac(`/adisyon/${o1.id}`);
        const dialog = await odemeyiAc(page);
        await dialog.getByText(/cihazda alındı, adisyona henüz yazılmadı/).first().waitFor({ timeout: 8000 });
        await dialog.getByRole('button', { name: /^(Kredi Kartı|Kart)$/i }).first().click();
        await denetle(page, problems, 'tablet', 'k301-elle-tr', [/403/]);
        await dialog.getByRole('button', { name: /^Başka yoldan aldım: / }).click();
        await page.getByRole('heading', { name: 'Adisyon kapandı' }).waitFor({ timeout: 8000 });
      });
      assert((await uyarilar()).length === 0, 'uyarı kapanmadı');
      // Kör kasada kapanan adisyonun ödemesi kasiyere gelmez: yönetici okur
      assert((await api.call('patron', 'GET', `/orders/${o1.id}`)).payments.length === 1, 'ödeme bir kez yazılmadı');
    });

    await step('İki kalemli hesap: biri cihazda alınıp yazılamadı, açık pencerede elle bir kez işlenir; öbür kalemin parası ayrıca istenir', async () => {
      const kalemli = await api.call('kasa', 'POST', '/orders', { type: 'tezgah' });
      for (let i = 0; i < 2; i++) await api.call('kasa', 'POST', `/orders/${kalemli.id}/items`, { items: [{ productId: urun.id, qty: 1 }] });
      const o = await api.call('kasa', 'GET', `/orders/${kalemli.id}`);
      const [a, b] = o.items;
      const oku = () => api.call('patron', 'GET', `/orders/${o.id}`);
      const dosya = (sql) => {
        const d = new Database(join(server.dataDir, 'lafpos.db'));
        d.exec(sql);
        d.close();
      };
      await sayfada('bilgisayar', 'mudur', 'tr', async ({ page, ac }) => {
        // Fişlerin listesi ödemeden sonra yanıt vermese de pencere tutarı adisyondan okur
        await ac(`/adisyon/${o.id}`);
        const dialog = await odemeyiAc(page);
        const { receipt } = await api.call('kasa', 'POST', `/okc/orders/${o.id}/send`, { items: [{ itemId: a.id, qty: 1 }] });
        dosya("create trigger e2e_boz before insert on payments begin select raise(abort, 'deneme arizasi'); end");
        await api.call('kasa', 'POST', `/okc/simulator/baskets/${receipt.id}/pay`, { payments: [{ type: 3, amount: receipt.amount }] }).catch(() => null);
        dosya('drop trigger e2e_boz');
        await dialog.locator('[data-para-uyarisi="K-301"]').getByRole('button', { name: 'Anladım', exact: true }).click();
        await page.getByRole('button', { name: 'Fişi gördüm', exact: true }).click();
        const bildirim = dialog.getByText(/cihazda alındı, adisyona henüz yazılmadı/).first();
        await bildirim.waitFor({ timeout: 8000 });
        // Öbür müşterinin kalemi seçilince düğme elle işlemeyi değil olağan ödemeyi söyler
        await dialog.getByRole('button', { name: 'Kalem seç', exact: true }).click();
        await dialog.locator('button[aria-pressed]').filter({ hasText: urun.name }).nth(1).click();
        await dialog.getByRole('button', { name: /^(Kredi Kartı|Kart)$/i }).first().click();
        assert((await dialog.getByRole('button', { name: /^Başka yoldan aldım: / }).count()) === 0, 'öbür kalemin ödemesi elle işleme sayıldı');
        await dialog.locator('button[aria-pressed]').filter({ hasText: urun.name }).nth(1).click();
        await dialog.getByRole('button', { name: 'Tutar', exact: true }).click();
        await page.route(`**/api/okc/orders/${o.id}/receipts`, (route) => route.abort());
        await dialog.getByRole('button', { name: /^Başka yoldan aldım: / }).click();
        await bildirim.waitFor({ state: 'detached', timeout: 8000 });
        const son = await oku();
        assert(son.status === 'acik' && son.payments.length === 1 && son.paid === receipt.amount, `elle ödeme bir kez yazılmadı: ${son.status} ${son.paid}`);
        assert((await dialog.getByRole('button', { name: /^Başka yoldan aldım: / }).count()) === 0, 'aynı tutar ikinci kez elle işletiliyor');
        await page.unroute(`**/api/okc/orders/${o.id}/receipts`);
      });
      // Başka ekranın eski hâlde kalmış penceresi de ikinci kez yazamaz
      const tekrar = await api.call('kasa', 'POST', `/orders/${o.id}/payments`, { methodId: kart.id, amount: a.unitPrice, elle: true }).then(() => 'yazıldı', (e) => String(e?.message ?? e));
      assert(/zaten işlendi/.test(tekrar), `ikinci elle ödeme reddedilmedi: ${tekrar}`);
      await api.call('kasa', 'POST', `/orders/${o.id}/payments`, { methodId: kart.id, amount: o.total - a.unitPrice, items: [{ itemId: b.id, qty: 1 }] });
      assert((await oku()).status === 'kapali', 'öbür kalem ödenince adisyon kapanmadı');
    });

    await step('"Geri verildi" denmiş cihaz parasının yeri açılınca kutu yerinde yenilenir ve sorar: Para bizde ya da Geri verildi; bir kısmı sığıyorsa iki tutar da yazar', async () => {
      const lira = (kurus) => `₺${(kurus / 100).toLocaleString('tr-TR', { minimumFractionDigits: 2 })}`;
      /** Sepet iptal sayıldı, müşteri nakit ödedi, cihazın "ödendi"si sonradan geldi */
      const ikiKezOdenen = async (nakit) => {
        const o = await adisyon();
        const { receipt } = await api.call('kasa', 'POST', `/okc/orders/${o.id}/send`, {});
        const d = new Database(join(server.dataDir, 'lafpos.db'));
        // Gönderimi hata görünen sepet adisyonu kilitlemez; cihaz yine de öder
        d.prepare("update fiscal_receipts set status = 'hata', error = 'Deneme' where id = ?").run(receipt.id);
        const { id: turu } = seed.boot.paymentMethods.find((m) => m.kind === 'nakit');
        await api.call('kasa', 'POST', `/orders/${o.id}/payments`, { methodId: turu, amount: nakit ?? o.total });
        d.prepare("update fiscal_receipts set status = 'gonderildi' where id = ?").run(receipt.id);
        d.close();
        await api.call('kasa', 'POST', `/okc/simulator/baskets/${receipt.id}/pay`, { payments: [{ type: 3, amount: receipt.amount }] }).catch(() => null);
        return { o, receipt };
      };
      for (const [viewport, cevap, onayi] of [
        ['telefon', 'Para bizde', 'Fişi gördüm'],
        ['dokunmatik-pc', 'Geri verildi', 'İptal ettim ya da geri verdim'],
      ]) {
        const { o, receipt } = await ikiKezOdenen();
        const oku = () => api.call('patron', 'GET', `/orders/${o.id}`);
        await sayfada(viewport, 'mudur', 'tr', async ({ page, problems, ac }) => {
          await ac('/masalar');
          await kutu(page).getByText(/adisyon artık açık değil/).waitFor({ timeout: 8000 });
          await kutu(page).getByRole('button', { name: 'Anladım', exact: true }).click();
          await page.getByRole('button', { name: 'İptal ettim ya da geri verdim', exact: true }).click();
          await kutu(page).waitFor({ state: 'detached', timeout: 8000 });
          // Nakit ödeme başka ekranda iptal edildi: kutu kendiliğinden gelir
          await api.call('patron', 'POST', `/orders/${o.id}/payments/${(await oku()).payments[0].id}/refund`, { reason: 'Deneme' });
          const dugme = kutu(page).getByRole('button', { name: cevap, exact: true });
          await dugme.waitFor({ timeout: 8000 });
          await denetle(page, problems, viewport, 'k301-geri-tr', [/403/]);
          await dugme.click();
          await page.getByRole('button', { name: onayi, exact: true }).last().click();
          await kutu(page).waitFor({ state: 'detached', timeout: 8000 });
        });
        const bizde = cevap === 'Para bizde';
        assert(((await oku()).elle?.tutar ?? 0) === (bizde ? receipt.amount : 0), `"${cevap}" sonrası elle işlenecek tutar yanlış`);
        await api.call('kasa', 'POST', `/orders/${o.id}/payments`, { methodId: kart.id, amount: receipt.amount, ...(bizde ? { elle: true } : {}) });
        assert((await oku()).status === 'kapali' && (await uyarilar()).length === 0, `"${cevap}" sonrası adisyon kapanmadı`);
      }
      // Kısmen sığan: 1 TL nakit alınmış hesaba cihazın bütün parası sonradan geldi
      const kismi = await ikiKezOdenen(100);
      await sayfada('kucuk-telefon', 'mudur', 'tr', async ({ page, problems, ac }) => {
        await ac('/siparisler');
        const m = kutu(page).filter({ hasText: lira(kismi.receipt.amount - 100) });
        await m.waitFor({ timeout: 8000 });
        assert((await m.innerText()).includes(lira(100)), 'geri verilecek tutar yazmıyor');
        await denetle(page, problems, 'kucuk-telefon', 'k301-kismi-tr', [/403/]);
      });
      for (const u of await uyarilar()) await api.call('mudur', 'POST', `/okc/para-uyarilari/${u.id}/onay`, u.geri ? { geri: true } : {});
      await api.call('kasa', 'POST', `/orders/${kismi.o.id}/payments`, { methodId: kart.id, amount: kismi.receipt.amount - 100, elle: true });
      for (const u of await uyarilar()) await api.call('mudur', 'POST', `/okc/para-uyarilari/${u.id}/onay`, {});
      assert((await uyarilar()).length === 0, 'uyarı kaldı');
    });

    await step('"Başka yoldan aldım" cihazın aldığından fazlasını yazmaz: üç müşteride ve bölünmüş hesapta üçüncünün parası istenir', async () => {
      const dosya = (sql) => {
        const d = new Database(join(server.dataDir, 'lafpos.db'));
        d.exec(sql);
        d.close();
      };
      /** Üç kalemli adisyon: ilk kalem cihazda ödendi, yazılamadı, uyarısı kapatıldı */
      const cihazdaAlinmis = async () => {
        const bos = await api.call('kasa', 'POST', '/orders', { type: 'tezgah' });
        for (let i = 0; i < 3; i++) await api.call('kasa', 'POST', `/orders/${bos.id}/items`, { items: [{ productId: urun.id, qty: 1 }] });
        const o = await api.call('kasa', 'GET', `/orders/${bos.id}`);
        const { receipt } = await api.call('kasa', 'POST', `/okc/orders/${o.id}/send`, { items: [{ itemId: o.items[0].id, qty: 1 }] });
        dosya("create trigger e2e_boz before insert on payments begin select raise(abort, 'deneme arizasi'); end");
        await api.call('kasa', 'POST', `/okc/simulator/baskets/${receipt.id}/pay`, { payments: [{ type: 3, amount: receipt.amount }] }).catch(() => null);
        dosya('drop trigger e2e_boz');
        await api.call('mudur', 'POST', `/okc/para-uyarilari/${receipt.id}/onay`, {});
        return { o, tutar: receipt.amount };
      };
      const lira = (kurus) => `₺${(kurus / 100).toLocaleString('tr-TR', { minimumFractionDigits: 2 })}`;
      const elleDugmesi = (dialog, kurus) => dialog.getByRole('button', { name: `Başka yoldan aldım: ${lira(kurus)}`, exact: true });
      const oku = (id) => api.call('patron', 'GET', `/orders/${id}`);
      const kartSec = (dialog) => dialog.getByRole('button', { name: /^(Kredi Kartı|Kart)$/i }).first().click();

      for (const viewport of ['dokunmatik-pc', 'telefon']) {
        const { o, tutar } = await cihazdaAlinmis();
        // İkinci müşteri kendi kalemini ödedi
        await api.call('kasa', 'POST', `/orders/${o.id}/payments`, { methodId: kart.id, amount: tutar, items: [{ itemId: o.items[1].id, qty: 1 }] });
        await sayfada(viewport, 'kasa', 'tr', async ({ page, problems, ac }) => {
          await ac(`/adisyon/${o.id}`);
          const dialog = await odemeyiAc(page);
          await kartSec(dialog);
          await elleDugmesi(dialog, tutar).waitFor({ timeout: 8000 });
          await dialog.getByRole('button', { name: 'Tamamı', exact: true }).click();
          await elleDugmesi(dialog, tutar).waitFor({ timeout: 3000 });
          // Kalanın tamamı elle yazılır: nedeni söylenir, düğme kapalı
          await page.waitForTimeout(200);
          for (const k of String((o.total - tutar) / 100)) await dialog.getByRole('button', { name: k === '.' ? ',' : k, exact: true }).first().click();
          await dialog.getByText(/yalnız onu yazar/).waitFor({ timeout: 3000 });
          assert(await elleDugmesi(dialog, o.total - tutar).isDisabled(), 'cihazın aldığından fazlası elle yazılabiliyor');
          await denetle(page, problems, viewport, 'elle-fazla');
          // Cihazın kalemiyle üçüncünün kalemi birlikte seçilir
          await dialog.getByRole('button', { name: 'Kalem seç', exact: true }).click();
          const satir = dialog.locator('button[aria-pressed]').filter({ hasText: urun.name });
          await satir.nth(0).click();
          await satir.nth(1).click();
          assert(await dialog.getByRole('button', { name: 'Cihazda alınanı ayrı işleyin', exact: true }).isDisabled(), 'cihazın kalemi başkasıyla birlikte alınabiliyor');
          await denetle(page, problems, viewport, 'elle-karisik');
          await satir.nth(1).click();
          await elleDugmesi(dialog, tutar).click();
          // Pencere açık kalır: üçüncünün parası istenir
          await dialog.getByText(/adisyona henüz yazılmadı/).first().waitFor({ state: 'detached', timeout: 8000 });
          const son = await oku(o.id);
          assert(son.status === 'acik' && son.paid === tutar * 2, `hesap eksik parayla kapandı: ${son.status} ${son.paid}`);
          await dialog.getByRole('button', { name: 'Tutar', exact: true }).click();
          await dialog.getByRole('button', { name: `Alınacak tutar: ${String(tutar / 100).replace('.', ',')}`, exact: true }).waitFor({ timeout: 3000 }).catch(() => null);
          await kartSec(dialog);
          assert((await dialog.getByRole('button', { name: /^Başka yoldan aldım: / }).count()) === 0, 'üçüncünün parası elle işleme sayılıyor');
        });
        await api.call('kasa', 'POST', `/orders/${o.id}/payments`, { methodId: kart.id, amount: tutar });
        assert((await oku(o.id)).status === 'kapali', 'üçüncünün parası alınınca adisyon kapanmadı');
      }

      const { o, tutar } = await cihazdaAlinmis();
      await api.call('kasa', 'PUT', `/orders/${o.id}/split`, { people: 2 });
      await sayfada('tablet', 'kasa', 'tr', async ({ page, problems, ac }) => {
        await ac(`/adisyon/${o.id}`);
        const dialog = await odemeyiAc(page);
        await kartSec(dialog);
        await elleDugmesi(dialog, tutar).waitFor({ timeout: 8000 });
        await dialog.getByRole('button', { name: 'Paylaş', exact: true }).click();
        assert(await dialog.getByRole('button', { name: 'Önce cihazda alınanı işleyin', exact: true }).isDisabled(), 'cihazın parası beklerken pay alınabiliyor');
        await denetle(page, problems, 'tablet', 'elle-paylas');
        await dialog.getByRole('button', { name: 'Tutar', exact: true }).click();
        await elleDugmesi(dialog, tutar).click();
        await dialog.getByText(/adisyona henüz yazılmadı/).first().waitFor({ state: 'detached', timeout: 8000 });
        // Paylara dönülür: kalan iki kişiye bölünür
        await kartSec(dialog);
        await dialog.getByRole('button', { name: new RegExp(`^${lira((o.total - tutar) / 2)} Kredi kartı`) }).waitFor({ timeout: 5000 });
        const son = await oku(o.id);
        assert(son.status === 'acik' && son.paid === tutar && son.split.shares.length === 2, `paylar kalana bölünmedi: ${son.paid} ${JSON.stringify(son.split)}`);
      });
    });

    await step('Yanıtı kaybolan cihaz gönderimi (K-303): önce cihaza baktırır, "Başka yoldan aldım" yok', async () => {
      for (const [viewport, who, dil] of [
        ['telefon', 'kasa', 'tr'],
        ['tablet', 'kasa', 'en'],
        ['koyu', 'patron', 'tr'],
      ]) {
        const o = await adisyon();
        await sayfada(viewport, who, dil, async ({ page, problems, ac }) => {
          await ac(`/adisyon/${o.id}`);
          const dialog = await odemeyiAc(page);
          await dialog.getByRole('button', { name: /^(Kredi Kartı|Card|Credit card|Kart)$/i }).first().click();
          await page.route(`**/api/okc/orders/${o.id}/send`, (route) => route.abort());
          await dialog.getByRole('button', { name: /( al|^Take .+)$/ }).last().click();
          await dialog.getByText(/K-303/).waitFor({ timeout: 8000 });
          assert((await dialog.getByRole('button', { name: /Başka yoldan|another way/i }).count()) === 0, 'belirsiz gönderimde cihazsız kayıt düğmesi var');
          await denetle(page, problems, viewport, `k303-${dil}`, [/ERR_FAILED/]);
        });
      }
    });

    await step('K-303\'ten sonra Yeniden dene kartı ikinci kez çekmez: iki aynı üründen biri cihazda ödendi, ikinci sepet gitmez', async () => {
      for (const [viewport, dil, yenidenAc] of [
        ['telefon', 'tr', false],
        ['dokunmatik-pc', 'en', true],
      ]) {
        const bos = await api.call('kasa', 'POST', '/orders', { type: 'tezgah' });
        const o = await api.call('kasa', 'POST', `/orders/${bos.id}/items`, { items: [{ productId: urun.id, qty: 2 }] });
        const fisler = () => api.call('kasa', 'GET', `/okc/orders/${o.id}/receipts`);
        await sayfada(viewport, 'kasa', dil, async ({ page, ac }) => {
          // Ekran sonucu öğrenemez: canlı olay ve fiş listesi de gelmiyor
          await page.route('**/api/events', (route) => route.abort());
          await page.route(`**/api/okc/orders/${o.id}/receipts`, (route) => route.abort());
          await ac(`/adisyon/${o.id}`);
          let dialog = await odemeyiAc(page);
          const sec = async () => {
            await dialog.getByText(/^(Kalem seç|Select items)$/).click();
            await dialog.getByRole('button', { name: /^(Artır|Increase)$/ }).first().click();
            await dialog.getByRole('button', { name: /^(Kredi Kartı|Card|Credit card|Kart)$/i }).first().click();
          };
          await sec();
          const kimlikler = [];
          let kes = true;
          await page.route(`**/api/okc/orders/${o.id}/send`, async (route) => {
            kimlikler.push(route.request().postDataJSON().requestId);
            const response = await route.fetch();
            return kes ? route.abort() : route.fulfill({ response });
          });
          await dialog.getByRole('button', { name: /( al|^Take .+)$/ }).last().click();
          await dialog.getByText(/K-303/).waitFor({ timeout: 8000 });
          await dialog.getByText(/^(Yeniden dene aynı tutarı ikinci kez çekmez\.|Try again won’t charge the same amount twice\.)$/).waitFor({ timeout: 3000 });
          const [ilk] = await fisler();
          await api.call('kasa', 'POST', `/okc/simulator/baskets/${ilk.id}/pay`, { payments: [{ type: 3, amount: ilk.amount }] });
          if (yenidenAc) {
            // Pencere kapanıp açılınca uyarı ve gönderimin kimliği durur
            await dialog.getByRole('button', { name: /^(Kapat|Close)$/ }).first().click();
            await dialog.waitFor({ state: 'detached', timeout: 5000 });
            dialog = await odemeyiAc(page);
            await sec();
            await dialog.getByText(/K-303/).waitFor({ timeout: 3000 });
          }
          kes = false;
          await dialog.getByRole('button', { name: /^(Yeniden dene|Try again)$/ }).click();
          await page.getByRole('heading', { name: /^(Ödeme alındı|Payment received)$/ }).waitFor({ timeout: 8000 });
          await page.screenshot({ path: join(ROOT, `e2e/out/uyari-k303-yineleme-${dil}-${viewport}.png`) });
          assert(kimlikler.length === 2 && kimlikler[0] && kimlikler[0] === kimlikler[1], `gönderim kimliği aynı değil: ${JSON.stringify(kimlikler)}`);
          assert((await fisler()).length === 1, 'cihaza ikinci sepet gitti');
          const son = await api.call('patron', 'GET', `/orders/${o.id}`);
          assert(son.payments.length === 1 && son.paid === ilk.amount && son.status === 'acik', `ödeme ${son.payments.length} kez yazıldı`);
        });
      }
    });

    await step('K-303\'ten sonra tür ya da verilen değişirse para üstü yeni girilenden; başka ekranın sepeti bu ekranın tutarıyla yazılmaz', async () => {
      for (const [viewport, ulasir, once, sonra] of [
        ['dokunmatik-pc', false, null, 5500],
        ['bilgisayar', false, 5500, 500],
        // İlk deneme kasaya ulaştı, yalnız yanıtı kayboldu: verilen yine son yazılan
        ['bilgisayar', true, 5500, 500],
      ]) {
        const o = await adisyon();
        const fisler = () => api.call('kasa', 'GET', `/okc/orders/${o.id}/receipts`);
        const lira = (kurus) => String(kurus / 100).replace('.', ',');
        const paraUstu = (kap) => kap.getByText(/^Para üstü/).first().locator('xpath=..').getByText(`₺${lira(sonra)},00`, { exact: true });
        await sayfada(viewport, 'kasa', 'tr', async ({ page, ac }) => {
          await ac(`/adisyon/${o.id}`);
          const dialog = await odemeyiAc(page);
          const nakit = async (ustu) => {
            await dialog.getByRole('button', { name: 'Nakit', exact: true }).click();
            await page.waitForTimeout(200);
            await page.keyboard.press('Delete');
            await page.keyboard.type(lira(o.total + ustu));
          };
          if (once == null) await dialog.getByRole('button', { name: /^(Kredi Kartı|Kart)$/i }).first().click();
          else await nakit(once);
          let kes = true;
          await page.route(`**/api/okc/orders/${o.id}/send`, async (route) => {
            if (kes && ulasir) await route.fetch();
            return kes ? route.abort() : route.continue();
          });
          if (ulasir) await page.route(`**/api/okc/orders/${o.id}/receipts`, (route) => route.abort());
          await dialog.getByRole('button', { name: / al$/ }).last().click();
          await dialog.getByText(/K-303/).waitFor({ timeout: 8000 });
          kes = false;
          await nakit(sonra);
          await paraUstu(dialog).waitFor({ timeout: 5000 });
          await dialog.getByRole('button', { name: 'Yeniden dene', exact: true }).click();
          let f;
          for (let i = 0; i < 40 && !f; i++, await page.waitForTimeout(100)) [f] = await fisler();
          assert((await fisler()).length === 1, 'ikinci sepet gitti');
          await page.waitForTimeout(400);
          await api.call('kasa', 'POST', `/okc/simulator/baskets/${f.id}/pay`, { payments: [{ type: 1, amount: f.amount }] });
          await page.getByRole('heading', { name: 'Adisyon kapandı' }).waitFor({ timeout: 8000 });
          await paraUstu(page.getByRole('dialog')).waitFor({ timeout: 3000 });
        });
      }
      // Pencere kapanıp açılınca verilen alanı boş gelir: "Yeniden dene" para üstünü unutmaz
      const yeniden = await adisyon();
      await sayfada('dokunmatik-pc', 'kasa', 'tr', async ({ page, ac }) => {
        await ac(`/adisyon/${yeniden.id}`);
        let dialog = await odemeyiAc(page);
        await dialog.getByRole('button', { name: 'Nakit', exact: true }).click();
        await page.waitForTimeout(200);
        await page.keyboard.type(String((yeniden.total + 5500) / 100).replace('.', ','));
        let kes = true;
        await page.route(`**/api/okc/orders/${yeniden.id}/send`, (route) => (kes ? route.abort() : route.continue()));
        await dialog.getByRole('button', { name: / al$/ }).last().click();
        await dialog.getByText(/K-303/).waitFor({ timeout: 8000 });
        await dialog.getByRole('button', { name: 'Kapat', exact: true }).first().click();
        await dialog.waitFor({ state: 'detached', timeout: 5000 });
        kes = false;
        dialog = await odemeyiAc(page);
        await dialog.getByRole('button', { name: 'Nakit', exact: true }).click();
        await dialog.getByRole('button', { name: 'Yeniden dene', exact: true }).click();
        let f;
        for (let i = 0; i < 40 && !f; i++, await page.waitForTimeout(100)) [f] = await api.call('kasa', 'GET', `/okc/orders/${yeniden.id}/receipts`);
        await page.waitForTimeout(400);
        await api.call('kasa', 'POST', `/okc/simulator/baskets/${f.id}/pay`, { payments: [{ type: 1, amount: f.amount }] });
        await page.getByRole('heading', { name: 'Adisyon kapandı' }).waitFor({ timeout: 8000 });
        await page.getByRole('dialog').getByText('₺55,00', { exact: true }).waitFor({ timeout: 3000 });
      });
      // Başka ekran adisyonun öbür kısmını cihazda aldı: bu ekran kendi tutarını "alındı" diye yazmaz, uyarısı durur
      const bos = await api.call('kasa', 'POST', '/orders', { type: 'tezgah' });
      const o = await api.call('kasa', 'POST', `/orders/${bos.id}/items`, { items: [{ productId: urun.id, qty: 3 }] });
      await sayfada('dokunmatik-pc', 'kasa', 'tr', async ({ page, ac }) => {
        await ac(`/adisyon/${o.id}`);
        const dialog = await odemeyiAc(page);
        await dialog.getByText('Kalem seç', { exact: true }).click();
        await dialog.getByRole('button', { name: 'Artır', exact: true }).first().click();
        await dialog.getByRole('button', { name: /^(Kredi Kartı|Kart)$/i }).first().click();
        await page.route(`**/api/okc/orders/${o.id}/send`, (route) => route.abort());
        await dialog.getByRole('button', { name: / al$/ }).last().click();
        await dialog.getByText(/K-303/).waitFor({ timeout: 8000 });
        const { receipt } = await api.call('patron', 'POST', `/okc/orders/${o.id}/send`, { items: [{ itemId: o.items[0].id, qty: 2 }] });
        await api.call('kasa', 'POST', `/okc/simulator/baskets/${receipt.id}/pay`, { payments: [{ type: 3, amount: receipt.amount }] });
        await page.locator('[data-tone="ok"]').filter({ hasText: 'Yazarkasada ödendi' }).waitFor({ timeout: 8000 });
        assert((await page.getByRole('heading', { name: 'Ödeme alındı' }).count()) === 0, 'başka ekranın ödemesi bu ekranın sonucu gibi yazıldı');
      });
    });

    await step('Wi-Fi koptu, cihaz ödemeyi aldı, bağlantı döndü: ilk dokunuş ikinci sepet yollamaz, "Ödeme alındı" görünür', async () => {
      // Kopma anı: `yanitsiz` sepetin yanıtı gelmeden (K-303 görünür), `sonra` sepet ekranda göründükten hemen sonra (uyarı yok)
      for (const [viewport, parca, an] of [
        ['dokunmatik-pc', false, 'yanitsiz'],
        ['dokunmatik-pc', true, 'sonra'],
        ['telefon', false, 'sonra'],
        ['telefon', true, 'yanitsiz'],
      ]) {
        const bos = await api.call('kasa', 'POST', '/orders', { type: 'tezgah' });
        const o = await api.call('kasa', 'POST', `/orders/${bos.id}/items`, { items: [{ productId: urun.id, qty: 2 }] });
        const fisler = () => api.call('kasa', 'GET', `/okc/orders/${o.id}/receipts`);
        await sayfada(viewport, 'kasa', 'tr', async ({ page, ac, context }) => {
          await ac(`/adisyon/${o.id}`);
          const dialog = await odemeyiAc(page);
          if (parca) {
            await dialog.getByText('Kalem seç', { exact: true }).click();
            await dialog.getByRole('button', { name: 'Artır', exact: true }).first().click();
          }
          await dialog.getByRole('button', { name: /^(Kredi Kartı|Kart)$/i }).first().click();
          await page.route(`**/api/okc/orders/${o.id}/send`, async (route) => {
            if (an === 'sonra') return route.continue();
            await route.fetch();
            await context.setOffline(true);
            return route.abort();
          });
          await dialog.getByRole('button', { name: / al$/ }).last().click();
          if (an === 'yanitsiz') await dialog.getByText(/K-303/).waitFor({ timeout: 8000 });
          else {
            await dialog.getByText('Cihazda ödeme bekleniyor…').waitFor({ timeout: 8000 });
            await context.setOffline(true);
          }
          const [ilk] = await fisler();
          await api.call('kasa', 'POST', `/okc/simulator/baskets/${ilk.id}/pay`, { payments: [{ type: 3, amount: ilk.amount }] });
          await page.waitForTimeout(6000);
          await context.setOffline(false);
          const alindi = page.getByRole('heading', { name: parca ? 'Ödeme alındı' : 'Adisyon kapandı' });
          // Ekran sonucu kendisi öğrenebilir; öğrenmeden dokunulursa da ikinci sepet gitmez
          const dugme = dialog.getByRole('button', { name: /( al|^Yeniden dene)$/ }).last();
          await alindi.or(dugme).first().waitFor({ timeout: 15_000 });
          if (!(await alindi.isVisible())) await dugme.click({ timeout: 2000 }).catch(() => null);
          await alindi.waitFor({ timeout: 15_000 });
          assert((await fisler()).length === 1, `${viewport}: cihaza ikinci sepet gitti`);
          const son = await api.call('patron', 'GET', `/orders/${o.id}`);
          assert(son.payments.length === 1 && son.paid === ilk.amount && son.status === (parca ? 'acik' : 'kapali'), `${viewport}: ödeme ${son.payments.length} kez yazıldı`);
        });
      }
    });

    await step('K-303 pencere kapanıp adisyondan çıkılınca kaybolmaz; başka türle almadan önce cihaz sorulur', async () => {
      const o = await adisyon();
      await sayfada('dokunmatik-pc', 'kasa', 'tr', async ({ page, ac }) => {
        await ac(`/adisyon/${o.id}`);
        let dialog = await odemeyiAc(page);
        await dialog.getByRole('button', { name: /^(Kredi Kartı|Kart)$/i }).first().click();
        await page.route(`**/api/okc/orders/${o.id}/send`, (route) => route.abort());
        await dialog.getByRole('button', { name: / al$/ }).last().click();
        await dialog.getByText(/K-303/).waitFor({ timeout: 8000 });
        await dialog.getByRole('button', { name: 'Kapat', exact: true }).first().click();
        // Sayfa yenilenmeden başka ekrana gidip dönülür
        const git = (yol) => page.evaluate((y) => (history.pushState({}, '', y), dispatchEvent(new PopStateEvent('popstate'))), yol);
        await git('/siparisler');
        await page.waitForTimeout(800);
        await git(`/adisyon/${o.id}`);
        dialog = await odemeyiAc(page);
        await dialog.getByText(/K-303/).waitFor({ timeout: 8000 });
        await dialog.getByRole('button', { name: /^(Havale|Havale \/ EFT|EFT|IBAN).*$/ }).first().click();
        await dialog.getByRole('button', { name: / al$/ }).last().click();
        await page.getByText('Cihaz bu parayı almış olabilir').waitFor({ timeout: 8000 });
        await page.getByRole('button', { name: 'Vazgeç', exact: true }).click();
        assert((await api.call('patron', 'GET', `/orders/${o.id}`)).payments.length === 0, 'sorulmadan ödeme yazıldı');
      });
    });

    // Nakit de yazarkasaya gitmesin: bundan sonraki ödemeler doğrudan kasaya yazılır
    await api.call('patron', 'PUT', '/okc/settings', { provider: 'kapali', auto: null });

    await step('Yanıtı kaybolan ödeme (K-306): Yeniden dene aynı isteği yollar, ödeme bir kez yazılır', async () => {
      for (const [viewport, dil] of [
        ['telefon', 'tr'],
        ['kucuk-telefon', 'en'],
        ['dokunmatik-pc', 'tr'],
      ]) {
        const o = await adisyon();
        await sayfada(viewport, 'kasa', dil, async ({ page, problems, ac }) => {
          await ac(`/adisyon/${o.id}`);
          const dialog = await odemeyiAc(page);
          await dialog.getByRole('button', { name: /^(Nakit|Cash)$/ }).click();
          await dialog.getByRole('button', { name: /^(Tam|Exact)$/ }).click();
          // İstek kasaya ulaşır ve yazılır, yanıtı ekrana dönmez
          const govdeler = [];
          let kes = true;
          await page.route(`**/api/orders/${o.id}/payments`, async (route) => {
            govdeler.push(route.request().postDataJSON());
            const response = await route.fetch();
            return kes ? route.abort() : route.fulfill({ response });
          });
          await dialog.getByRole('button', { name: NAKIT_AL }).click();
          await dialog.getByText(/K-306/).waitFor({ timeout: 8000 });
          assert((await dialog.getByRole('button', { name: NAKIT_AL }).count()) === 0, 'belirsiz ödemede yeni ödeme düğmesi var');
          // Kasa ödemeyi yazdı, canlı bağlantı kalanı sıfırladı: "kalandan fazla" hatası çıkmaz
          await dialog.getByText(/ödenen|paid/).first().waitFor({ timeout: 8000 });
          assert((await dialog.locator('#odeme-tutar-fazla').count()) === 0, 'belirsiz ödemede tutar hatası yazıyor');
          await denetle(page, problems, viewport, `k306-${dil}`, [/ERR_FAILED/]);
          kes = false;
          await dialog.getByRole('button', { name: /^(Yeniden dene|Try again)$/ }).click();
          await page.getByRole('heading', { name: /^(Adisyon kapandı|Bill closed)$/ }).waitFor({ timeout: 10_000 });
          assert(govdeler.length === 2 && govdeler[0].requestId && JSON.stringify(govdeler[0]) === JSON.stringify(govdeler[1]), `istek aynı değil: ${JSON.stringify(govdeler)}`);
        });
        const son = await api.call('patron', 'GET', `/orders/${o.id}`);
        assert(son.status === 'kapali' && son.payments.length === 1, `ödeme ${son.payments.length} kez yazıldı`);
      }
    });

    await step('Kodlu bildirim: kod metinde, Kopyala yalnız izinli alanları alır, pano kapalıysa kutu; Yardım’da Son uyarılar ve kod araması', async () => {
      for (const [viewport, who, dil] of [
        ['telefon', 'patron', 'tr'],
        ['kucuk-telefon', 'patron', 'en'],
        ['tablet', 'patron', 'tr'],
        ['dokunmatik-pc', 'patron', 'tr'],
        ['koyu-telefon', 'patron', 'tr'],
      ])
        await sayfada(viewport, who, dil, async ({ page, problems, ac, context }) => {
          await context.grantPermissions(['clipboard-read', 'clipboard-write']);
          const o = await adisyon();
          await ac(`/adisyon/${o.id}`);
          const dialog = await odemeyiAc(page);
          await dialog.getByRole('button', { name: /^(Nakit|Cash)$/ }).click();
          await dialog.getByRole('button', { name: /^(Tam|Exact)$/ }).click();
          await page.route(`**/api/orders/${o.id}/payments`, (route) => route.fulfill({ status: 500, json: { error: 'Beklenmeyen bir hata oluştu', code: 'internal', kod: 'K-900', kayit: 12 } }));
          await dialog.getByRole('button', { name: NAKIT_AL }).click();
          const bildirim = page.locator('[data-tone="err"]').filter({ hasText: 'K-900' });
          await bildirim.waitFor({ timeout: 8000 });
          await denetle(page, problems, viewport, `bildirim-${dil}`, [/\b500\b/]);
          await bildirim.getByRole('button', { name: /^(Kopyala|Copy)$/ }).click();
          await bildirim.getByText(/^(Kopyalandı|Copied)$/).waitFor({ timeout: 3000 });
          const metin = await page.evaluate(() => navigator.clipboard.readText());
          assert(/^AsilPOS uyarısı\nK-900 · .+\nKayıt no: 12\nEkran: \/adisyon\/…\nSaat: /.test(metin) && !metin.includes(o.id) && !/127\.0\.0\.1|Beklenmeyen/.test(metin), `kopyalanan metin: ${metin}`);
          // Pano kapalı (kafe ağında http): metin seçili kutuda
          await page.evaluate(() => {
            Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });
            document.execCommand = () => false;
          });
          await page.waitForTimeout(2100);
          await bildirim.getByRole('button', { name: /^(Kopyala|Copy)$/ }).click();
          await bildirim.locator('textarea[readonly]').waitFor({ timeout: 3000 });
          await denetle(page, problems, viewport, `kopya-kutusu-${dil}`, [/\b500\b/]);
          await ac('/yardim');
          await page.locator('[data-son-uyarilar] [data-kod="K-900"]').waitFor({ timeout: 8000 });
          await denetle(page, problems, viewport, `yardim-son-uyarilar-${dil}`, [/\b500\b/]);
          await page.getByRole('searchbox').or(page.locator('main input[type="search"], main input')).first().fill('k301');
          await page.locator('[data-kod-karti="K-301"]').waitFor({ timeout: 8000 });
          await denetle(page, problems, viewport, `yardim-kod-${dil}`, [/\b500\b/]);
        });
    });

    await step('Bekleyen siparişi reddedilen masaların hepsi adıyla söylenir; sırada bekleyen kodlu uyarı görünmeden bitmez', async () => {
      const [u1, u2] = seed.boot.products.filter((p) => p.id !== urun.id && p.active && !p.hidden && p.priceL == null && p.optionGroupIds.length === 0 && !p.isService);
      const satista = (p, active) => api.call('patron', 'POST', `/sync/products/${p.id}/availability`, { active });
      await satista(u1, false);
      await satista(u2, false);
      const bos = seed.tables.slice(-5);
      try {
        for (const [viewport, dil, urunler] of [
          ['dokunmatik-pc', 'en', [u1, u1, u1]],
          ['telefon', 'tr', [u1, u2]],
        ]) {
          const adisyonlar = [];
          for (const p of urunler) {
            const masa = bos.shift();
            adisyonlar.push({ ...(await api.call('garson', 'POST', '/orders', { type: 'masa', tableId: masa.id, guests: 1 })), masa: masa.name, p });
          }
          await sayfada(viewport, 'garson', dil, async ({ page, problems, ac }) => {
            // Kasaya ulaşılamıyor: garson her masaya ürün ekleyip gönderir, gönderim tablette bekler
            await page.route('**/api/health', (route) => route.abort());
            await page.route('**/api/orders/*/items', (route) => route.abort());
            for (const o of adisyonlar) {
              await ac(`/adisyon/${o.id}`);
              await page.evaluate(([id, productId]) => {
                const depo = JSON.parse(localStorage.getItem('asilpos.cart') ?? '{"state":{"byOrder":{},"batches":{},"recent":[]},"version":0}');
                depo.state.byOrder[id] = [{ key: `k-${id}`, productId, size: 'TEK', qty: 1, options: [], note: '' }];
                localStorage.setItem('asilpos.cart', JSON.stringify(depo));
              }, [o.id, o.p.id]);
              await ac(`/adisyon/${o.id}`);
              const sepet = page.getByRole('button', { name: /^(Sepet|Basket): / });
              const gonder = page.getByRole('button', { name: /^(Bara gönder|Gönder|Send)( |$)/ }).last();
              await sepet.or(gonder).first().waitFor({ timeout: 8000 });
              if (await sepet.isVisible().catch(() => false)) await sepet.click();
              await gonder.click();
              await page.waitForFunction((id) => !!JSON.parse(localStorage.getItem('asilpos.cart')).state.batches[id], o.id, { timeout: 8000 });
            }
            await ac('/masalar');
            await page.unroute('**/api/orders/*/items');
            await page.unroute('**/api/health');
            const kartlar = page.locator('[role="alert"][aria-live] > div[data-tone="err"]').filter({ hasText: 'K-205' });
            await kartlar.filter({ visible: true }).first().waitFor({ timeout: 10_000 });
            const metinler = () => kartlar.evaluateAll((els) => els.map((x) => x.textContent));
            const ad = (o) => `${o.masa} #${o.no}`;
            if (urunler[1] === u1) {
              const m = await metinler();
              assert(m.length === 1 && adisyonlar.every((o) => m[0].includes(ad(o))), `aynı nedenle reddedilen masalar: ${JSON.stringify(m)}`);
              await denetle(page, problems, viewport, `k205-ayni-neden-${dil}`, [/ERR_FAILED|409/]);
              return;
            }
            await page.locator('[data-uyari-daha]').waitFor({ timeout: 5000 });
            const gorunen = kartlar.filter({ visible: true });
            assert((await kartlar.count()) === 2 && (await gorunen.count()) === 1, 'telefonda bir uyarı görünmeli, biri sırada');
            const yazan = await gorunen.textContent();
            const [ilk, sonraki] = yazan.includes(ad(adisyonlar[0])) ? adisyonlar : [...adisyonlar].reverse();
            assert(yazan.includes(ad(ilk)), `uyarıda masa adı yok: ${yazan}`);
            // Kişi görünene dokundu: kart durur. Sıradakinin 20 saniyesi görünmeden işlemez
            await gorunen.getByRole('button', { name: 'Kopyala', exact: true }).click();
            await page.waitForTimeout(21_000);
            assert((await metinler()).length === 2, 'sıradaki uyarı hiç görünmeden kalktı');
            await gorunen.getByRole('button', { name: 'Kapat', exact: true }).click();
            await kartlar.filter({ hasText: ad(ilk) }).waitFor({ state: 'detached', timeout: 3000 });
            const siradaki = kartlar.filter({ hasText: ad(sonraki) });
            await siradaki.waitFor({ timeout: 3000 });
            await page.waitForTimeout(3000);
            assert(await siradaki.isVisible(), 'sırası gelen uyarı hemen kalktı');
            await denetle(page, problems, viewport, `k205-sirada-${dil}`, [/ERR_FAILED|409/]);
          });
        }
      } finally {
        await satista(u1, true);
        await satista(u2, true);
      }
    });

    await step('Çizimi bozulan ekran boş kalmaz (K-901) ve menü çalışır; müşteri ekranı nedensiz bekler; hata kaydında kod ve Kopyala', async () => {
      const izin = [/konsol|sayfa hatası/];
      for (const [viewport, dil] of [
        ['telefon', 'tr'],
        ['tablet', 'en'],
        ['dokunmatik-pc', 'tr'],
        ['koyu', 'tr'],
      ])
        await sayfada(viewport, 'patron', dil, async ({ page, problems, ac }) => {
          await page.route('**/api/orders?status=acik*', (route) => route.fulfill({ json: { liste: 'yok' } }));
          await ac('/siparisler');
          const hata = page.locator('main [data-kod="K-901"]');
          await hata.waitFor({ timeout: 8000 });
          await hata.getByText(/(kayıt|record) \d+/).waitFor({ timeout: 8000 });
          await denetle(page, problems, viewport, `ekran-bozuk-${dil}`, izin);
          // Menü çalışır: başka ekrana geçince hata kalkar
          await page.getByRole('link', { name: /^(Masalar|Tables)$/ }).first().click();
          await hata.waitFor({ state: 'detached', timeout: 8000 });
          await page.getByRole('heading', { name: /^(Masalar|Tables)$/ }).first().waitFor({ timeout: 8000 });
        });
      await sayfada('tablet', null, 'tr', async ({ page, problems, ac }) => {
        await page.route('**/api/public/display/**', (route) => route.fulfill({ json: { kind: 'order' } }));
        await ac('/musteri-ekrani');
        await page.getByText('Bu ekran birazdan yeniden açılacak').waitFor({ timeout: 8000 });
        const metin = await page.evaluate(() => document.body.innerText);
        assert(!/K-\d{3}|Kopyala|TypeError|undefined/.test(metin), `müşteri ekranı: ${metin}`);
        await denetle(page, problems, 'tablet', 'musteri-ekrani-bozuk', izin);
      });
      for (const [viewport, dil] of [
        ['telefon', 'tr'],
        ['bilgisayar', 'en'],
        ['koyu', 'tr'],
      ])
        await sayfada(viewport, 'patron', dil, async ({ page, problems, ac }) => {
          await ac('/yonetim/hata-kaydi');
          await page.locator('main [data-kod="K-901"]').first().waitFor({ timeout: 8000 });
          await denetle(page, problems, viewport, `hata-kaydi-${dil}`);
        });
    });

    await step('Kasa yanıt vermezken açılan ekran oturumu düşürmez; kasa dönünce kaldığı yerden sürer', async () => {
      for (const [viewport, dil] of [
        ['telefon', 'tr'],
        ['dokunmatik-pc', 'en'],
        ['koyu', 'tr'],
      ])
        await sayfada(viewport, 'patron', dil, async ({ page, problems, ac }) => {
          let kapali = true;
          await page.route('**/api/auth/me', (route) => (kapali ? route.abort() : route.continue()));
          await ac('/masalar');
          await page.locator('[data-kod="K-201"]').waitFor({ timeout: 8000 });
          await denetle(page, problems, viewport, `acilis-hata-${dil}`, [/ERR_FAILED/]);
          kapali = false;
          await page.locator('main').waitFor({ timeout: 12_000 });
          assert(!page.url().includes('/giris'), 'oturum düştü');
        });
      // Giriş ekranı: kasaya ulaşılamıyor, personel ne yapacağını okur
      await sayfada('tablet', null, 'tr', async ({ page, problems, ac }) => {
        await page.route('**/api/auth/users', (route) => route.abort());
        await ac('/giris');
        await page.locator('[data-kod="K-201"]').waitFor({ timeout: 15_000 });
        await denetle(page, problems, 'tablet', 'giris-ag-yok', [/ERR_FAILED/]);
      });
    });
  } catch (e) {
    results.push({ name: 'uyarılar (kurulum)', ok: false, error: String(e?.message ?? e).split('\n')[0] });
  } finally {
    await server.stop();
  }
  return results;
}
