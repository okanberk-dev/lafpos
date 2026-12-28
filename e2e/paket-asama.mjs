/**
 * Paket platformunun reddettiği aşama ve "Yeniden dene" (docs/PAKET-PLATFORMLARI.md "Reddedilen aşamayı yeniden deneme"):
 * gerçek sunucu, karşısında sunucu testlerinin sahte Trendyol Go'su (tests/fake-trendyol.ts). Akışlarla koşar (run.mjs):
 *
 * 1. Ret paketin durduğu yerde yazar: Siparişler'de açık siparişin kartı ve adisyonu kapanmış siparişin kendi kartı, iki
 *    adisyon ekranı (telefonda sepet açılmadan, ürünlerin üstünde), patronda Yönetim › Paket platformları. İki dilde, dar
 *    telefonda ve koyu temada taşma, 44 px ve konsol.
 * 2. Kasiyer telefonda basar: platform yine reddeder ve nedeni yazar; hemen yeniden basınca kaç saniye kaldığı yazar.
 * 3. Kasiyer ve patron aynı siparişe aynı anda basar: platforma tek istek gider, ikisi de kabulü görür; kart ve patronun
 *    uyarısı kalkar, öteki siparişinki durur.
 * 4. Açık platform siparişi kalmayınca garson (`siparis.al`) Paket sekmesini açar: kapanmış siparişin reddi ve düğmesi orada.
 *
 * Görüntüler e2e/out/paket-asama-*.png.
 */
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { tsImport } from 'tsx/esm/api';
import { apiClient, openContext, overflowReport, ROOT, settle, smallTargets, startServer, SWEEP_VIEWPORTS } from './lib.mjs';

const TY = { supplierId: '777', apiKey: 'anahtar', apiSecret: 'gizli' };

/** Kendi kuryemizle Trendyol Go siparişi; `online`: tahsilatı platform yaptı (teslimde adisyon kendiliğinden kapanır) */
const siparis = (id, kod, online) => ({
  id,
  orderNumber: `TY${id}`,
  orderCode: kod,
  packageStatus: 'Created',
  deliveryType: 'STORE',
  storePickupSelected: false,
  packageCreationDate: Date.now() - 60_000,
  packageModificationDate: Date.now() - 30_000,
  customer: { firstName: online ? 'Elif' : 'Mert', lastName: 'K***' },
  lines: [{ productId: 55, name: 'Latte', price: 200, items: [{ packageItemId: `pi-${id}` }] }],
  payment: online ? { paymentType: 'PAY_WITH_CARD' } : { paymentType: 'PAY_WITH_ON_DELIVERY', onDelivery: 'CASH' },
  address: { address1: 'Örnek Mahallesi Deneme Caddesi No 4 Daire 12', phone: '0 5** *** ** 90' },
  totalPrice: 200,
});

async function until(fn, timeoutMs, label) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > deadline) throw new Error(`${label}: ${Math.round(timeoutMs / 1000)} sn içinde olmadı`);
    await new Promise((r) => setTimeout(r, 200));
  }
}
const assert = (ok, message) => {
  if (!ok) throw new Error(message);
};

const PAKET = /^(Paket ve gel-al|Delivery and pickup)/;
const dugme = (page, kod) => page.getByRole('button', { name: new RegExp(`^(Yeniden dene|Try again) · Trendyol Go ${kod}$`) });
/** Bildirimin metni: rengiyle (`ok`, `err`, `warn`, `info`) */
const bildirim = (page, ton, metin) => page.locator(`[data-tone="${ton}"]`, { hasText: metin }).first().waitFor({ timeout: 10_000 });

/** Görünen durumun denetimi (taşma, dokunmatikte 44 px, konsol ve istek) ve görüntüsü */
async function denetle(page, problems, viewport, ad, izin = []) {
  const found = problems.filter((p) => !izin.some((re) => re.test(p)));
  const overflow = await overflowReport(page);
  if (overflow.page > 1) found.push(`sayfa ${overflow.page} px yatay taşıyor`);
  for (const o of overflow.items) found.push(`${o.kind ?? 'taşan öğe'}: ${o.text}`);
  if (SWEEP_VIEWPORTS[viewport].hasTouch) {
    const small = await smallTargets(page);
    if (small.length) found.push(`44 px altı ${small.length} hedef: ${small.slice(0, 6).join(', ')}`);
  }
  await page.screenshot({ path: join(ROOT, `e2e/out/paket-asama-${viewport}-${ad}.png`) });
  assert(!found.length, `${viewport} › ${ad}: ${found.join('; ')}`);
}

export async function runPaketAsama(browser) {
  const results = [];
  const step = async (name, fn) => {
    try {
      await fn();
      results.push({ name, ok: true });
    } catch (e) {
      results.push({ name, ok: false, error: String(e?.message ?? e).split('\n')[0] });
    }
  };
  mkdirSync(join(ROOT, 'e2e/out'), { recursive: true });
  const { startFakeTrendyol } = await tsImport(join(ROOT, 'tests/fake-trendyol.ts'), import.meta.url);
  const ty = await startFakeTrendyol(TY);
  const server = await startServer({
    jobs: true,
    env: { TRENDYOL_SUPPLIER_ID: TY.supplierId, TRENDYOL_API_KEY: TY.apiKey, TRENDYOL_API_SECRET: TY.apiSecret, TRENDYOL_API_URL: ty.url },
  });
  const giden = (o, istek) => ty.calls.filter((c) => c === `PUT ${o.ext} ${istek}`).length;
  try {
    const api = apiClient(server.base);
    await api.loginAll();
    await api.call('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
    ty.packages.push(siparis(9001, 'K7PM', false), siparis(9002, 'E2LF', true));
    await api.call('patron', 'PUT', '/platforms/trendyol', { mode: 'canli' });
    const platformda = async () => (await api.call('kasa', 'GET', '/platforms')).orders;

    /** Açık adisyon ("Hazır" reddedildi) ve kapanmış adisyon ("Teslim edildi" reddedildi) */
    let acik;
    let kapanan;
    await step('platformun reddettiği aşama siparişin kartında, adisyonda ve Yönetim’de yazar: iki dilde, dar telefonda, koyu temada', async () => {
      await until(async () => (await platformda()).length === 2, 45_000, 'siparişler kasaya düşmedi');
      const kabul = async (kod) => {
        const o = (await platformda()).find((x) => x.payload.code === kod);
        const { orderId } = await api.call('kasa', 'POST', `/platforms/orders/${o.id}/accept`, {});
        return { id: o.id, ext: o.payload.externalId, orderId };
      };
      const asama = (o, deliveryStatus) => api.call('kasa', 'POST', `/orders/${o.orderId}/delivery`, { deliveryStatus });
      const ret = (o, ne) => until(async () => (await platformda()).find((x) => x.id === o.id)?.stage, 45_000, `"${ne}" reddi kasada görünmedi`);
      acik = await kabul('K7PM');
      kapanan = await kabul('E2LF');
      ty.statusFor.invoiced = [400];
      await asama(acik, 'hazir');
      await ret(acik, 'Hazır');
      ty.statusFor['manual-delivered'] = [409];
      await asama(kapanan, 'teslim');
      await ret(kapanan, 'Teslim edildi');
      assert((await api.call('kasa', 'GET', `/orders/${kapanan.orderId}`)).status === 'kapali', 'tahsilatı platformun yaptığı adisyon kapanmadı');

      for (const [viewport, dil, who] of [
        ['telefon', 'tr', 'kasa'],
        ['kucuk-telefon', 'en', 'kasa'],
        ['bilgisayar', 'tr', 'patron'],
        ['koyu-telefon', 'tr', 'patron'],
        ['koyu', 'en', 'patron'],
      ]) {
        const { context, page, problems } = await openContext(browser, viewport, api.tokens[who], { dil });
        const ac = async (path) => {
          await page.goto(server.base + path, { waitUntil: 'domcontentloaded' });
          await settle(page);
        };
        try {
          await ac('/siparisler');
          await page.getByRole('tab', { name: PAKET }).click({ timeout: 8000 });
          await dugme(page, 'K7PM').waitFor({ timeout: 8000 });
          await dugme(page, 'E2LF').waitFor({ timeout: 8000 });
          await denetle(page, problems, viewport, `${dil}-siparisler`);
          await ac(`/adisyon/${acik.orderId}`);
          await dugme(page, 'K7PM').scrollIntoViewIfNeeded({ timeout: 8000 });
          await denetle(page, problems, viewport, `${dil}-adisyon`);
          // Telefonda hesap ürünlerin altındaki sepette açılır: ret orada da
          const sepet = page.locator('[data-action-bar] button').first();
          if (SWEEP_VIEWPORTS[viewport].hasTouch) {
            await sepet.click({ timeout: 5000 });
            await page.getByRole('button', { name: /^(Ürün ekle|Add item)$/ }).first().waitFor({ timeout: 5000 });
            await dugme(page, 'K7PM').scrollIntoViewIfNeeded({ timeout: 8000 });
            await denetle(page, problems, viewport, `${dil}-adisyon-sepet`);
          }
          await ac(`/adisyon/${kapanan.orderId}`);
          await dugme(page, 'E2LF').scrollIntoViewIfNeeded({ timeout: 8000 });
          await denetle(page, problems, viewport, `${dil}-kapanan-adisyon`);
          if (who === 'patron') {
            await ac('/yonetim/platformlar');
            await dugme(page, 'K7PM').scrollIntoViewIfNeeded({ timeout: 8000 });
            await denetle(page, problems, viewport, `${dil}-yonetim`);
          }
        } finally {
          await context.close();
        }
      }
    });

    await step('telefonda kasiyer yeniden dener: yine ret nedeniyle yazar, hemen yeniden basınca kaç saniye kaldığı yazar ve istek gitmez', async () => {
      const { context, page, problems } = await openContext(browser, 'telefon', api.tokens.kasa);
      try {
        await page.goto(`${server.base}/siparisler`, { waitUntil: 'domcontentloaded' });
        await settle(page);
        ty.statusFor.invoiced = [422];
        await dugme(page, 'K7PM').click({ timeout: 8000 });
        await bildirim(page, 'err', /^Trendyol Go “Hazır” aşamasını kabul etmedi \(.+\): aşamayı platform uygulamasından işaretleyin$/);
        assert(giden(acik, 'invoiced') === 2, `platforma giden "Hazır": ${giden(acik, 'invoiced')} (2 beklenirdi)`);
        await dugme(page, 'K7PM').click({ timeout: 8000 });
        await bildirim(page, 'err', /^Bu aşama az önce denendi; \d+ saniye sonra yeniden deneyin$/);
        assert(giden(acik, 'invoiced') === 2, 'bir dakika geçmeden platforma yeni istek gitti');
        await denetle(page, problems, 'telefon', 'yeniden-ret', [/^istek 429: POST \/api\/platforms\/orders\/[^/]+\/stage-retry$/, /^konsol: Failed to load resource: .*\b429\b/]);
      } finally {
        await context.close();
      }
    });

    await step('kasiyer ve patron aynı anda dener: platforma tek istek gider, ikisi de kabulü görür; kart ve patronun uyarısı kalkar', async () => {
      const uyarilar = async () => (await api.call('patron', 'GET', '/reports/patron')).alerts.filter((a) => a.action === 'platform.notify_rejected').map((a) => a.orderId);
      assert((await uyarilar()).includes(kapanan.orderId), 'ret patronun listesinde yok');
      const kasiyer = await openContext(browser, 'telefon', api.tokens.kasa);
      const patron = await openContext(browser, 'bilgisayar', api.tokens.patron);
      try {
        await kasiyer.page.goto(`${server.base}/siparisler`, { waitUntil: 'domcontentloaded' });
        await kasiyer.page.getByRole('tab', { name: PAKET }).click({ timeout: 8000 });
        await patron.page.goto(`${server.base}/yonetim/platformlar`, { waitUntil: 'domcontentloaded' });
        await dugme(patron.page, 'E2LF').waitFor({ timeout: 8000 });
        // Platform yanıtı geç verir: ikinci basış birincisi yoldayken gelir
        ty.delayFor['manual-delivered'] = 4000;
        await dugme(kasiyer.page, 'E2LF').click({ timeout: 8000 });
        await until(() => giden(kapanan, 'manual-delivered') === 2, 8000, 'kasiyerin denemesi platforma gitmedi');
        await dugme(patron.page, 'E2LF').click({ timeout: 3000 });
        const kabul = /^Trendyol Go kabul etti: Teslim edildi$/;
        await Promise.all([bildirim(kasiyer.page, 'ok', kabul), bildirim(patron.page, 'ok', kabul)]);
        assert(giden(kapanan, 'manual-delivered') === 2, `platforma giden "Teslim edildi": ${giden(kapanan, 'manual-delivered')} (2 beklenirdi)`);
        await dugme(kasiyer.page, 'E2LF').waitFor({ state: 'detached', timeout: 8000 });
        await dugme(patron.page, 'E2LF').waitFor({ state: 'detached', timeout: 8000 });
        await denetle(kasiyer.page, kasiyer.problems, 'telefon', 'kabul');
        await denetle(patron.page, patron.problems, 'bilgisayar', 'kabul-yonetim');
        const kalan = await uyarilar();
        assert(!kalan.includes(kapanan.orderId) && kalan.includes(acik.orderId), `patronun listesinde kalan: ${kalan.length}`);
      } finally {
        delete ty.delayFor['manual-delivered'];
        await kasiyer.context.close();
        await patron.context.close();
      }
    });

    await step('açık platform siparişi kalmayınca garson Paket sekmesinde kapanmış siparişin reddini ve düğmesini görür; sekmeyi açmadan istek gitmez', async () => {
      const nakit = (await api.call('kasa', 'GET', '/bootstrap')).paymentMethods.find((m) => m.kind === 'nakit');
      const { total } = await api.call('kasa', 'GET', `/orders/${acik.orderId}`);
      await api.call('kasa', 'POST', `/orders/${acik.orderId}/payments`, { methodId: nakit.id, amount: total });
      assert((await api.call('kasa', 'GET', `/orders/${acik.orderId}`)).status === 'kapali', 'ödenen adisyon kapanmadı');
      const { context, page, problems } = await openContext(browser, 'telefon', api.tokens.garson);
      let sorulan = 0;
      page.on('request', (r) => void (new URL(r.url()).pathname === '/api/platforms' && sorulan++));
      try {
        await page.goto(`${server.base}/siparisler`, { waitUntil: 'domcontentloaded' });
        await settle(page);
        assert(sorulan === 0, `Paket sekmesi açılmadan ${sorulan} istek gitti`);
        await page.getByRole('tab', { name: PAKET }).click({ timeout: 8000 });
        await dugme(page, 'K7PM').waitFor({ timeout: 8000 });
        await denetle(page, problems, 'telefon', 'garson-kapanan');
      } finally {
        await context.close();
      }
    });
  } finally {
    await server.stop();
    await ty.close();
  }
  return results;
}
