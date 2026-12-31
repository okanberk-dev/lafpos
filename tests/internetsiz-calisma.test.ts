import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { LiveEvent } from '@shared/events';
import { TUKENDI_KASA } from '@shared/eski-adlar';
import { kisimYokMesaji } from '@shared/okc-kisim';
import { POS_YENIDEN_BASLAT, posIletisiBol, posYonlendirmesi } from '@shared/pos-yonlendirme';
import { addDays, businessDate } from '@shared/time';
import type { Compare } from '@shared/today-stats';
import type { OrderDTO } from '@shared/types';
import { emptyCompareText, saateKadar, untilNowEmptyText } from '../src/lib/compareText';
import { INTERNET_STRIP_TEXT, type InternetInfo, internetStripShown } from '../src/lib/internetStrip';
import { type FakeSite, startFakeSite } from './fake-site';
import { type Harness, startApp } from './harness';

/**
 * İnternetsiz çalışma (30 Kas 2026, sahibin isteği "internet yokken de çalışır sistem yap"): kasa satışı internetsiz
 * sürer; bu dosya kalan pürüzleri denetler.
 * 1. İnternet yokken ve site ya da paket platformu bağlıyken kalıcı, sakin şerit; internet gelince kalkar.
 * 2. Dış ağ hatası 503 ve anlaşılır metin; iç hata 500.
 * 3. Online siparişin aşaması internetsizken kasada uygulanır, kuyruğa girer, internet gelince bir kez ve son durumla gider;
 *    sitenin reddi kasada görünür.
 * 4. Saat son kapanıştan gerideyken gün açılmaz.
 * 5. İnternetsizken görsel indirilmez (404), porsiyonla açılan ürün kuyruğa girer, öncelikli patron bildirimi düşmez.
 * 6. Patron kıyası: o saate kadar boş ama gün sonunda satışı olan gün "satış yok" demez.
 * 7. POS cihazı yanıt vermiyorsa ileti "POS cihazını kapatıp açın" der; KDV kısmı koruması değişmez.
 */
const SECRET = 'n'.repeat(48);
let h: Harness;
let site: FakeSite;

beforeAll(async () => {
  site = await startFakeSite(SECRET);
  site.karaoke = [];
  h = await startApp({ LAFFOGATO_URL: site.url, LAFFOGATO_SYNC_SECRET: SECRET });
}, 60_000);
afterAll(async () => {
  (await import('../server/sync/catch-up')).resetCatchUp();
  h?.cleanup();
  await site?.close();
});

async function mods() {
  const { db, schema } = await import('../server/db/client');
  const drizzle = await import('drizzle-orm');
  const net = await import('../server/lib/internet');
  return { db, schema, ...drizzle, net };
}
async function audit(action: string) {
  return (await h.ok<{ action: string; message: string }[]>('patron', 'GET', '/admin/audit?severity=tum&limit=100')).filter((a) => a.action === action).map((a) => a.message);
}

describe('4. saat koruması: kasa saati geride görünürken gün açılmaz', () => {
  it('şimdiki an son kapanıştan önce ya da iş günü son günün tarihinden geride: açılmaz, anlaşılır uyarı', async () => {
    const { db, schema, eq } = await mods();
    const { assertClockAhead, CLOCK_BEHIND_TEXT } = await import('../server/services/days');
    const now = Date.now();
    const today = businessDate(now);
    const put = (date: string, closedAt: number) => {
      db.insert(schema.businessDays).values({ id: `saat-${date}-${closedAt}`, date, zNo: 9000 + (closedAt % 1000), openedAt: closedAt - 3600_000, openingCash: 0, closedAt }).run();
      return `saat-${date}-${closedAt}`;
    };
    // Son kapanış bir saat sonra görünüyor (saat geri alındı)
    let id = put(addDays(today, -1), now + 3600_000);
    expect(() => assertClockAhead(db, now)).toThrow(CLOCK_BEHIND_TEXT);
    const r = await h.call<{ error: string; code: string }>('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
    expect(r.status).toBe(409);
    expect(r.json).toMatchObject({ code: 'clock_behind', error: 'Kasa bilgisayarının tarihi ya da saati yanlış görünüyor; bilgisayarın saatini düzeltip yeniden deneyin' });
    db.delete(schema.businessDays).where(eq(schema.businessDays.id, id)).run();
    // Kapanış geçmişte ama son günün tarihi yarın (tarih geri alındı)
    id = put(addDays(today, 1), now - 3600_000);
    expect(() => assertClockAhead(db, now)).toThrow(CLOCK_BEHIND_TEXT);
    db.delete(schema.businessDays).where(eq(schema.businessDays.id, id)).run();
    // Saat doğru: dünün kapanmış günü engel değil, gün açılır
    put(addDays(today, -1), now - 3600_000);
    expect(() => assertClockAhead(db, now)).not.toThrow();
    await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
    // Açık gün varken kural değişmez
    expect((await h.call<{ code: string }>('kasa', 'POST', '/cash/day/open', { openingCash: 0 })).json.code).toBe('day_open');
  });
});

describe('1. "İnternet yok" şeridi', () => {
  it('şerit koşulu: internet yok ve dışarıdan sipariş gelen bağlantı kurulu; bekleyen kayıt sayısına bakmaz', () => {
    expect(INTERNET_STRIP_TEXT).toBe('İnternet yok: online ve paket siparişleri gelmiyor, satış sürüyor');
    expect(internetStripShown({ configured: true, state: 'yok', online: true })).toBe(true);
    // İnternet gelince kendiliğinden kalkar
    expect(internetStripShown({ configured: true, state: 'var', online: true })).toBe(false);
    expect(internetStripShown({ configured: true, state: 'bilinmiyor', online: true })).toBe(false);
    // Site ya da platform bağlı değilse hiç çıkmaz; eski sunucu alanı göndermez
    expect(internetStripShown({ configured: true, state: 'yok', online: false })).toBe(false);
    expect(internetStripShown({ configured: true, state: 'yok' })).toBe(false);
    expect(internetStripShown({ configured: false, state: 'yok', online: true })).toBe(false);
    expect(internetStripShown(undefined)).toBe(false);
  });

  it('sunucu: site bağlıyken `online`, internet yokken `yok`; online sipariş çekimi kapalı ve platform yoksa `online: false`', async () => {
    const { net } = await mods();
    net.noteUnreachable(new TypeError('fetch failed'));
    const d = await h.ok<InternetInfo>('garson', 'GET', '/sync/internet');
    expect(d).toMatchObject({ configured: true, state: 'yok', pending: 0, online: true });
    expect(internetStripShown(d)).toBe(true);
    net.noteReachable();
    expect(internetStripShown(await h.ok<InternetInfo>('garson', 'GET', '/sync/internet'))).toBe(false);
    const { updateSettings } = await import('../server/lib/settings');
    updateSettings({ onlineOrdersSync: false });
    try {
      expect((await h.ok<{ online: boolean }>('garson', 'GET', '/sync/internet')).online).toBe(false);
    } finally {
      updateSettings({ onlineOrdersSync: true });
    }
  });
});

describe('2. dış ağ hatası', () => {
  it('ağ hatası 503 ve "İnternet yok" metni; iç hata 500 kalır', async () => {
    const { createApp } = await import('../server/app');
    // Derlenmiş arayüz varken (`npm run build` sonrası dist/web) sunucu her yolu arayüz sayfasıyla karşılar; deneme
    // yolları ondan sonra eklendiği için 200 dönerdi. Uygulama derlemesiz kurulur: test dist klasörüne bakmaz
    const { env } = await import('../server/env');
    const eskiWebDist = env.webDist;
    env.webDist = join(eskiWebDist, 'yok');
    const app = (() => {
      try {
        return createApp();
      } finally {
        env.webDist = eskiWebDist;
      }
    })();
    app.get('/__dene/ag', () => {
      throw new TypeError('fetch failed', { cause: Object.assign(new Error('getaddrinfo ENOTFOUND laffogato.net'), { code: 'ENOTFOUND' }) });
    });
    app.get('/__dene/zaman', () => {
      throw new DOMException('The operation was aborted due to timeout', 'TimeoutError');
    });
    app.get('/__dene/ic', () => {
      throw new Error('disk dolu');
    });
    const err = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      for (const path of ['/__dene/ag', '/__dene/zaman']) {
        const r = await app.request(path);
        expect(r.status).toBe(503);
        expect(await r.json()).toEqual({ error: 'İnternet yok: siteye ulaşılamadı, satış sürüyor', code: 'internet', kod: 'K-501' });
      }
      const r = await app.request('/__dene/ic');
      expect(r.status).toBe(500);
      expect(await r.json()).toEqual({ error: 'Beklenmeyen bir hata oluştu', code: 'internal', kod: 'K-900', kayit: expect.any(Number) });
    } finally {
      err.mockRestore();
      warn.mockRestore();
    }
  });
});

describe('3. online sipariş aşaması internetsiz', () => {
  async function online(extId: string) {
    const { db, schema, and, eq } = await mods();
    return db.select().from(schema.orders).where(and(eq(schema.orders.source, 'laffogato'), eq(schema.orders.extId, extId))).get()!;
  }
  async function queued() {
    const { db, schema, and, eq, isNull } = await mods();
    return db.select().from(schema.outbox).where(and(eq(schema.outbox.target, 'laffogato'), eq(schema.outbox.kind, 'order.stage'), isNull(schema.outbox.sentAt))).all();
  }
  const stage = (orderId: string, action: string) => h.call<{ ok: boolean; kuyrukta?: boolean; code?: string }>('kasa', 'POST', `/sync/online/${orderId}/stage`, { action });
  const postsOf = (extId: string) => site.stagePosts.filter((p) => p.id === extId).map((p) => `${p.action}<${p.from}`);

  it('ağ hatası ve bilinen kesinti: aşama kasada uygulanır, giden kutusunda tek kayıt (son basılan); istek beklenmez', async () => {
    const { net } = await mods();
    const orders = await import('../server/sync/laffogato-orders');
    net.resetInternet();
    await orders.syncOnlineOrders();
    const pickup = await online('ord-0102');
    expect([pickup.extStage, pickup.extFulfillment, pickup.status]).toEqual(['preparing', 'pickup', 'acik']);
    const { bus } = await import('../server/lib/events');
    const seen: LiveEvent[] = [];
    const listen = (e: LiveEvent) => seen.push(e);
    bus.on('event', listen);
    site.offline = true;
    try {
      // İnternetin durumu bilinmiyor: istek denenir, yanıt gelmez → kasada uygulanır, kuyruğa girer
      const r = await stage(pickup.id, 'ready');
      expect(r.status).toBe(200);
      expect(r.json).toEqual({ ok: true, kuyrukta: true });
      expect(site.dropped).toContain('POST /api/panel/orders/stage');
      expect(net.internetState().state).toBe('yok');
      expect(await online('ord-0102')).toMatchObject({ extStage: 'ready', status: 'acik' });
      // İnternetin olmadığı biliniyor: siteye hiç denenmez; aynı siparişin sonraki aşaması öncekinin yerini alır
      const tried = site.dropped.length;
      expect((await stage(pickup.id, 'delivered')).json).toEqual({ ok: true, kuyrukta: true });
      expect(site.dropped).toHaveLength(tried);
      expect(await online('ord-0102')).toMatchObject({ extStage: 'done', status: 'kapali' });
      const rows = await queued();
      expect(rows).toHaveLength(1);
      expect(rows[0]!.payload).toMatchObject({ id: 'ord-0102', action: 'delivered', from: 'preparing', actor: 'Kasa', fulfillment: 'pickup' });
      // Masa siparişi: "Masaya götürüldü" ekrandan kaldırır
      const table = await online('ord-0104');
      expect((await stage(table.id, 'ready')).json).toEqual({ ok: true, kuyrukta: true });
      expect(await online('ord-0104')).toMatchObject({ extStage: 'done', status: 'kapali' });
      // Kasadaki aşamaya uymayan dokunuş reddedilir (kuyruğa girmez)
      expect((await stage(table.id, 'preparing')).status).toBe(409);
      expect(await queued()).toHaveLength(2);
    } finally {
      bus.off('event', listen);
    }
    // Üst çubuk bekleyeni sayar, cihazlar hemen yenilenir
    expect(await h.ok<{ state: string; pending: number }>('garson', 'GET', '/sync/internet')).toMatchObject({ state: 'yok', pending: 2 });
    expect(seen.some((e) => e.topic === 'sync' && e.kind === 'site.stage.queued')).toBe(true);
    expect(seen.some((e) => e.topic === 'kitchen' && e.kind === 'online.stage')).toBe(true);
    expect(await audit('online.stage')).toContain('Kasa: online sipariş #10102 → delivered (site: kuyrukta, internet gelince gider)');
  });

  it('kuyruk gitmeden gelen liste kasadaki aşamayı geri almaz; internet gelince catch-up bir kez ve son durumla gönderir', async () => {
    const { net } = await mods();
    const orders = await import('../server/sync/laffogato-orders');
    const cu = await import('../server/sync/catch-up');
    site.offline = false;
    // Site hâlâ eski aşamayı söylüyor: sipariş kasada kapalı kalır, yeniden açılmaz
    await orders.syncOnlineOrders();
    expect(await online('ord-0102')).toMatchObject({ extStage: 'done', status: 'kapali' });
    expect(await online('ord-0104')).toMatchObject({ extStage: 'done', status: 'kapali' });
    expect(postsOf('ord-0102')).toEqual([]);
    net.noteReachable();
    cu.resetCatchUp();
    await cu.catchUp();
    // Gel-al: site koşullu ilerler, önce hazır sonra teslim; her adım bir kez
    expect(postsOf('ord-0102')).toEqual(['ready<preparing', 'delivered<ready']);
    expect(postsOf('ord-0104')).toEqual(['ready<new']);
    expect(await queued()).toHaveLength(0);
    // İkinci tur (dakikalık gönderim, ikinci dönüş) yeniden göndermez
    const { flushSiteOutbox } = await import('../server/sync/site-outbox');
    await Promise.all([flushSiteOutbox(), cu.catchUp()]);
    expect(postsOf('ord-0102')).toHaveLength(2);
    expect(postsOf('ord-0104')).toHaveLength(1);
    expect(cu.internetStatus().pending.site).toBe(0);
  });

  it('istek ulaşmış ama yanıtı gelmemişse (site 409, sipariş zaten orada) gönderim tamam sayılır', async () => {
    const { net } = await mods();
    const { flushSiteOutbox } = await import('../server/sync/site-outbox');
    const o = await online('ord-0101');
    net.noteUnreachable(new TypeError('fetch failed'));
    expect((await stage(o.id, 'ready')).json).toEqual({ ok: true, kuyrukta: true });
    net.noteReachable();
    site.stageStatus.push(409);
    await flushSiteOutbox();
    expect(postsOf('ord-0101')).toEqual(['ready<new']);
    expect(await queued()).toHaveLength(0);
    expect(await audit('online.stage_rejected')).toEqual([]);
  });

  it('sitenin reddettiği aşama (sipariş sitede iptal edildi) kasada anlaşılır görünür, liste yeniden çekilir', async () => {
    const { net } = await mods();
    const { flushSiteOutbox } = await import('../server/sync/site-outbox');
    const o = await online('ord-0103');
    expect(o).toMatchObject({ extStage: 'new', status: 'acik', extFulfillment: 'delivery' });
    net.noteUnreachable(new TypeError('fetch failed'));
    expect((await stage(o.id, 'preparing')).json).toEqual({ ok: true, kuyrukta: true });
    expect(await online('ord-0103')).toMatchObject({ extStage: 'preparing' });
    net.noteReachable();
    // Sipariş bu arada sitede iptal edildi: listeden çıktı, aşama 404 alır
    site.orders = { complete: true, orders: site.orders.orders.filter((x) => x.id !== 'ord-0103') };
    site.stageStatus.push(404);
    const { bus } = await import('../server/lib/events');
    const seen: LiveEvent[] = [];
    const listen = (e: LiveEvent) => seen.push(e);
    bus.on('event', listen);
    try {
      await flushSiteOutbox();
      await new Promise((r) => setTimeout(r, 200));
    } finally {
      bus.off('event', listen);
    }
    expect(await queued()).toHaveLength(0);
    const text = 'Online sipariş #10103: "Hazırlanıyor" siteye yazılamadı (sipariş sitede bulunamadı; iptal ya da iade edilmiş olabilir); kasadaki aşama sitenin durumuna döndü';
    expect(seen.find((e) => e.topic === 'orders' && e.kind === 'online.stage_rejected')).toMatchObject({ topic: 'orders', message: text });
    expect((await audit('online.stage_rejected'))[0]).toBe(`${text}. Basan: Kasa`);
    // Yeniden çekilen liste siparişi kapatır ("siteden kalktı")
    expect(await online('ord-0103')).toMatchObject({ status: 'kapali', extStage: 'gone' });
    const { siteEventCue } = await import('../src/lib/siteAlerts');
    expect(siteEventCue({ topic: 'orders', kind: 'online.stage_rejected', message: text }, { sound: true, online: true, karaoke: true } as never, { online: true, karaoke: true } as never)).toEqual({
      refetch: true,
      sound: 'tek',
      toast: { tone: 'warn', text },
    });
  });

  /** Sitenin listesine yeni bir masa siparişi (ord-0104'ün kopyası, "yeni" aşamada) ekler, kasaya çeker */
  async function newTableOrder(extId: string, orderNo: number) {
    const orders = await import('../server/sync/laffogato-orders');
    const base = site.orders.orders.find((x) => x.id === 'ord-0104')!;
    site.orders = { complete: true, orders: [...site.orders.orders, { ...base, id: extId, orderNo, stage: 'new', path: `/admin/siparisler/${extId}` }] };
    await orders.syncOnlineOrders();
    const o = await online(extId);
    expect(o).toMatchObject({ status: 'acik', extStage: 'new', extFulfillment: 'table' });
    return o;
  }

  it('gönderim sürerken basılan aşama: ilerleme yeni kayda yazılır, ret yok, son aşama sitenin vardığı aşamadan gider', async () => {
    const { net } = await mods();
    const { flushSiteOutbox } = await import('../server/sync/site-outbox');
    const o = await newTableOrder('ord-0201', 10201);
    net.noteUnreachable(new TypeError('fetch failed'));
    expect((await stage(o.id, 'preparing')).json).toEqual({ ok: true, kuyrukta: true });
    net.noteReachable();
    // "Hazırlanıyor" yolda (site yanıtı bekletiyor) iken bar "Masaya götürüldü"ye basar
    let release!: () => void;
    site.stageGate = new Promise<void>((r) => (release = r));
    const flushing = flushSiteOutbox();
    try {
      await vi.waitFor(() => expect(postsOf('ord-0201')).toEqual(['preparing<new']));
      expect((await stage(o.id, 'ready')).json).toEqual({ ok: true, kuyrukta: true });
      expect(await online('ord-0201')).toMatchObject({ status: 'kapali', extStage: 'done' });
    } finally {
      site.stageGate = null;
      release();
    }
    await flushing;
    await flushSiteOutbox();
    // Site koşullu ilerler: "hazır" sitenin vardığı "hazırlanıyor"dan gider (eski `from: new` 409 stale alırdı)
    expect(postsOf('ord-0201')).toEqual(['preparing<new', 'ready<preparing']);
    expect(await queued()).toHaveLength(0);
    expect((await audit('online.stage_rejected')).filter((m) => m.includes('#10201'))).toEqual([]);
    expect(await online('ord-0201')).toMatchObject({ status: 'kapali', extStage: 'done' });
  });

  it('site 409 ile siparişin başka (ama adımın basılabildiği) aşamada olduğunu söylerse o aşamayla yeniden denenir', async () => {
    const { net } = await mods();
    const { flushSiteOutbox } = await import('../server/sync/site-outbox');
    const o = await newTableOrder('ord-0202', 10202);
    net.noteUnreachable(new TypeError('fetch failed'));
    expect((await stage(o.id, 'ready')).json).toEqual({ ok: true, kuyrukta: true });
    net.noteReachable();
    // Bu arada sitede "hazırlanıyor"a alınmış
    site.stageStatus.push(409);
    site.stageConflictStage.push('preparing');
    await flushSiteOutbox();
    expect(postsOf('ord-0202')).toEqual(['ready<new', 'ready<preparing']);
    expect(await queued()).toHaveLength(0);
    expect((await audit('online.stage_rejected')).filter((m) => m.includes('#10202'))).toEqual([]);
  });

  it('ekrandan kaldıran aşamada site 409 ve `order: null` derse: sitenin `closed` listesinde iptalse ret kasada görünür', async () => {
    const { net } = await mods();
    const { flushSiteOutbox } = await import('../server/sync/site-outbox');
    const o = await newTableOrder('ord-0203', 10203);
    net.noteUnreachable(new TypeError('fetch failed'));
    expect((await stage(o.id, 'ready')).json).toEqual({ ok: true, kuyrukta: true });
    expect(await online('ord-0203')).toMatchObject({ status: 'kapali', extStage: 'done' });
    net.noteReachable();
    // Gerçek site iptal edilmiş siparişe 404 değil `409 stale, order: null` döner; sonucu `closed` söyler
    site.orders = { complete: true, orders: site.orders.orders.filter((x) => x.id !== 'ord-0203') };
    site.closedOrders = [{ id: 'ord-0203', outcome: 'cancelled' }];
    site.stageStatus.push(409);
    const { bus } = await import('../server/lib/events');
    const seen: LiveEvent[] = [];
    const listen = (e: LiveEvent) => seen.push(e);
    bus.on('event', listen);
    try {
      await flushSiteOutbox();
      await vi.waitFor(async () => expect(await online('ord-0203')).toMatchObject({ extOutcome: 'cancelled' }));
    } finally {
      bus.off('event', listen);
      site.closedOrders = null;
    }
    expect(postsOf('ord-0203')).toEqual(['ready<new']);
    expect(await queued()).toHaveLength(0);
    const text = 'Online sipariş #10203: "Hazır" siteye yazılamadı (sipariş sitede iptal edilmiş); kasadaki aşama sitenin durumuna döndü';
    expect(seen.find((e) => e.topic === 'orders' && e.kind === 'online.stage_rejected')).toMatchObject({ message: text });
    expect(await audit('online.stage_rejected')).toContain(`${text}. Basan: Kasa`);
  });

  it('adımlar: sitenin bilinen aşamasından son basılana', async () => {
    const { stageSteps } = await import('../server/sync/laffogato-orders');
    expect(stageSteps('new', 'delivered', 'pickup')).toEqual(['ready', 'delivered']);
    expect(stageSteps('preparing', 'delivered', 'pickup')).toEqual(['ready', 'delivered']);
    expect(stageSteps('ready', 'delivered', 'pickup')).toEqual(['delivered']);
    expect(stageSteps('new', 'ready', 'table')).toEqual(['ready']);
    expect(stageSteps('new', 'preparing', 'table')).toEqual(['preparing']);
    expect(stageSteps('ready', 'preparing', 'pickup')).toEqual([]);
  });
});

describe('5. düşük öncelikli üç madde', () => {
  it('internet yokken önbellekte olmayan görsel indirilmeye çalışılmaz: hemen 404; internet gelince indirilir', async () => {
    const { net } = await mods();
    const { env } = await import('../server/env');
    const { thumbFor } = await import('../server/services/media');
    const saved = env.laffogatoUrl;
    env.laffogatoUrl = 'https://laffogato.net';
    const run = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    const spy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(new Uint8Array([1, 2, 3]), { headers: { 'content-type': 'image/webp' } }));
    try {
      net.noteUnreachable(new TypeError('fetch failed'));
      expect(await thumbFor(`https://laffogato.net/gorsel/menu/yok?v=${run}`)).toBeNull();
      expect(spy).not.toHaveBeenCalled();
      // Uç da hemen 404 (kart baş harflerle çizilir)
      const { db, schema, eq } = await mods();
      const p = h.boot.products.find((x) => x.siteMenuId)!;
      db.update(schema.products).set({ image: `https://laffogato.net/gorsel/menu/kart?v=${run}` }).where(eq(schema.products.id, p.id)).run();
      const { createApp } = await import('../server/app');
      expect((await createApp().request(`/media/products/${p.id}`)).status).toBe(404);
      expect(spy).not.toHaveBeenCalled();
      net.noteReachable();
      expect(await thumbFor(`https://laffogato.net/gorsel/menu/yok?v=${run}`)).not.toBeNull();
      expect(spy).toHaveBeenCalledTimes(1);
    } finally {
      spy.mockRestore();
      env.laffogatoUrl = saved;
      net.noteReachable();
    }
  });

  it('porsiyonla kapalı ürünü açma internetsizken kasada uygulanır, site yazımı kuyruğa girer ve internet gelince gider', async () => {
    const { db, schema, and, eq, isNull, net } = await mods();
    const p = db.select().from(schema.products).where(and(eq(schema.products.extSource, 'laffogato'), eq(schema.products.extId, 'mnu-0058'))).get()!;
    db.update(schema.products).set({ active: false, portionsLeft: 0, soldOutBy: TUKENDI_KASA }).where(eq(schema.products.id, p.id)).run();
    net.noteUnreachable(new TypeError('fetch failed'));
    const before = site.menuPosts.length;
    const r = await h.ok<{ site: string }>('mudur', 'PATCH', `/admin/products/${p.id}`, { portionsLeft: 6 });
    expect(r.site).toBe('kuyrukta');
    // İnternet yokken istek hiç denenmedi
    expect(site.menuPosts).toHaveLength(before);
    expect(db.select().from(schema.products).where(eq(schema.products.id, p.id)).get()).toMatchObject({ active: true, portionsLeft: 6, soldOutBy: null });
    const rows = db.select().from(schema.outbox).where(and(eq(schema.outbox.dedupeKey, `menu:${p.siteMenuId}`), isNull(schema.outbox.sentAt))).all();
    expect(rows.map((x) => x.payload)).toEqual([{ id: p.siteMenuId, isActive: true, actor: 'Müdür' }]);
    expect((await audit('product.available'))[0]).toMatch(/porsiyonu dolduruldu \(6\), satışa açıldı \(site: kuyrukta, internet gelince gider\)/);
    net.noteReachable();
    const { flushSiteOutbox } = await import('../server/sync/site-outbox');
    await flushSiteOutbox();
    expect(site.menuPosts.at(-1)).toMatchObject({ id: p.siteMenuId, isActive: true });
  });

  it('kasa farkı ve "gün sonu gitmedi" bildirimleri kuyrukta öncelikli: önce öbürleri düşer, düşerse denetim kaydına not', async () => {
    const { trimQueue, flushNotices } = await import('../server/sync/bildirim');
    const now = Date.now();
    type N = Parameters<typeof trimQueue>[0][number];
    const n = (i: number, kind: N['kind']): N => ({ id: `b${i}`, kind, title: `${kind} ${i}`, body: 'x', at: now - (30 - i) * 60_000 });
    // En eskiler öncelikli: 22 kayıt, 20'ye inince öncelikli olmayanların en eskisi düşer
    const queue = [n(0, 'kasa-farki'), n(1, 'lafmaliyet'), ...Array.from({ length: 20 }, (_, i) => n(i + 2, 'iptal'))];
    const { kept, dropped } = trimQueue(queue);
    expect(kept).toHaveLength(20);
    expect(kept.slice(0, 2).map((x) => x.kind)).toEqual(['kasa-farki', 'lafmaliyet']);
    expect(dropped.map((x) => x.id)).toEqual(['b2', 'b3']);
    // Yalnız öncelikliler: en eskisi düşer
    expect(trimQueue(Array.from({ length: 21 }, (_, i) => n(i, 'kasa-farki'))).dropped.map((x) => x.id)).toEqual(['b0']);
    // Bir günden eski sıradan bildirim düşer; öncelikli 7 gün bekler, sonra düşerken denetim kaydına not
    const { getSyncState, setSyncState } = await import('../server/lib/settings');
    setSyncState('bildirim.kuyruk', [
      { id: 'eski-fark', kind: 'kasa-farki', title: 'Kasa eksik: ₺120,00', body: 'Gün sonu (Z 7)', at: now - 8 * 86400_000 },
      { id: 'eski-iptal', kind: 'iptal', title: 'Büyük iptal: ₺600,00', body: 'Adisyon 3', at: now - 2 * 86400_000 },
      { id: 'fark', kind: 'kasa-farki', title: 'Kasa fazla: ₺200,00', body: 'Gün sonu (Z 9)', at: now - 3 * 86400_000 },
    ]);
    await flushNotices();
    expect((getSyncState<N[]>('bildirim.kuyruk') ?? []).map((x) => x.id)).toEqual(['fark']);
    expect(await audit('bildirim.dustu')).toEqual(['Telefon bildirimi gönderilemedi (internet uzun süre yoktu): Kasa eksik: ₺120,00. Gün sonu (Z 7)']);
  });
});

describe('6. Patron kıyası: "o saate kadar" metni', () => {
  const sales = (netSales: number, receipts = netSales ? 3 : 0) => ({ netSales, receipts }) as Compare['value'] & object;
  const now = new Date('2026-11-30T11:30:00Z').getTime(); // İstanbul 14:30

  it('gün sürerken o saate kadar boş ama gün sonunda satışı olan gün "satış yok" demez', () => {
    const c = { value: sales(0), full: sales(425_000) };
    expect(emptyCompareText(c, 'live', now)).toBe("14:30'a kadar satış yoktu · gün sonu ₺4.250");
    expect(untilNowEmptyText(c, 'live', now)).toBe("14:30'a kadar satış yoktu · gün sonu ₺4.250");
    // "satış yok" yalnız gün sonu da boşken
    expect(emptyCompareText({ value: sales(0), full: sales(0) }, 'live', now)).toBe('satış yok');
    expect(emptyCompareText({ value: sales(0), full: null }, 'live', now)).toBe('satış yok');
    // Gün kapalıyken kıyas gün sonu tutarıdır: boşsa satış yok
    expect(emptyCompareText({ value: sales(0), full: sales(425_000) }, 'closed', now)).toBe('satış yok');
    expect(untilNowEmptyText({ value: sales(0), full: sales(425_000) }, 'closed', now)).toBeNull();
    // Satışı olan ya da verisi olmayan kıyas: not yok (tutar ya da "veri yok" yazılır)
    expect(emptyCompareText({ value: sales(1000), full: sales(5000) }, 'live', now)).toBeNull();
    expect(emptyCompareText({ value: null, full: null }, 'live', now)).toBeNull();
  });

  it('saat saat bilinen kıyas gününde not şimdiki saatin başını yazar (tutar yalnız biten saatleri sayar)', () => {
    // İlk satış 14:10'da: saat satışı 14:59'a yazılı, 14:30'da tutar 0. "14:30'a kadar satış yoktu" yanlış olurdu
    const c = { value: sales(0), full: sales(425_000), grain: 'saat' as const };
    expect(emptyCompareText(c, 'live', now)).toBe("14:00'e kadar satış yoktu · gün sonu ₺4.250");
    expect(untilNowEmptyText(c, 'live', now)).toBe("14:00'e kadar satış yoktu · gün sonu ₺4.250");
    // Dakika dakika bilinen gün şimdiki dakikayı yazar
    expect(untilNowEmptyText({ ...c, grain: 'dakika' }, 'live', now)).toBe("14:30'a kadar satış yoktu · gün sonu ₺4.250");
    expect(untilNowEmptyText({ ...c, grain: 'saat' }, 'live', new Date('2026-11-30T06:05:00Z').getTime())).toBe("09:00'a kadar satış yoktu · gün sonu ₺4.250");
  });

  it("saatin eki okunuşuna göre: 14:00'e, 14:30'a, 09:15'e, 16:00'ya, 19:00'a, 20:00'ye", () => {
    expect(['14:00', '14:30', '09:15', '16:00', '19:00', '20:00', '12:00', '10:40', '11:50'].map(saateKadar)).toEqual([
      "14:00'e kadar",
      "14:30'a kadar",
      "09:15'e kadar",
      "16:00'ya kadar",
      "19:00'a kadar",
      "20:00'ye kadar",
      "12:00'ye kadar",
      "10:40'a kadar",
      "11:50'ye kadar",
    ]);
  });
});

describe('7. POS cihazı yanıt vermiyor', () => {
  it('yanıtsız ve bağlı olmayan cihazda ileti yönlendirmeyle biter; öbür iletiler değişmez', () => {
    expect(POS_YENIDEN_BASLAT).toBe('POS cihazını kapatıp açın, sonra Yeniden dene');
    for (const m of ['Cihazdan yanıt alınamadı', 'Token cihazı bağlı değil', 'Token köprüsü çalışmıyor', 'Token köprüsü kapandı', 'Cihaza ulaşılamadı (aynı ağda mı, IP adresi değişmiş olabilir)', 'Yazarkasadan yanıt alınamadı; sepetin durumu sorgulanıyor']) {
      expect(posYonlendirmesi(m)).toBe(`${m}. POS cihazını kapatıp açın, sonra Yeniden dene`);
      // Bir kez
      expect(posYonlendirmesi(posYonlendirmesi(m))).toBe(posYonlendirmesi(m));
      expect(posIletisiBol(`Yazarkasaya gönderilemedi: ${posYonlendirmesi(m)}`)).toEqual({ ileti: `Yazarkasaya gönderilemedi: ${m}`, yonlendirme: POS_YENIDEN_BASLAT });
    }
    // Cihaz sepeti reddetti, KDV kısmı eksik, Pavo eşleşmesi: yönlendirme yok
    const kisim = kisimYokMesaji(20, null, { device: 'token' });
    for (const m of ['Cihaz sepeti almadı. 300TR satış ekranında olmalı', kisim, 'Müşteri cihazda ödemeden vazgeçti']) {
      expect(posYonlendirmesi(m)).toBe(m);
      expect(posIletisiBol(m)).toEqual({ ileti: m, yonlendirme: null });
    }
  });

  it('Token X bulutuna ulaşılamadı (internet): cihazı kapatıp açmak çözmez, yönlendirme yok', () => {
    for (const m of ["Token'a ulaşılamadı: fetch failed", "Token'dan yanıt alınamadı: The operation was aborted due to timeout"]) {
      expect(posYonlendirmesi(m)).toBe(m);
      expect(posYonlendirmesi(`Yazarkasaya gönderilemedi: ${m}`)).toBe(`Yazarkasaya gönderilemedi: ${m}`);
    }
    // "Yazarkasadan yanıt alınamadı" iletisinin nedeni Token X bulutunun internet hatasıysa yönlendirme yok; cihazsa var
    const base = 'Yazarkasadan yanıt alınamadı; sepetin durumu sorgulanıyor';
    expect(posYonlendirmesi(base, "Token'dan yanıt alınamadı: fetch failed")).toBe(base);
    expect(posYonlendirmesi(base, 'Cihazdan yanıt alınamadı')).toBe(`${base}. ${POS_YENIDEN_BASLAT}`);
  });

  it('Token kablolu cihaz bağlı değilken ödeme penceresinin iletisi yönlendirmeyi içerir', async () => {
    const { updateSettings } = await import('../server/lib/settings');
    const nakit = h.boot.paymentMethods.find((m) => m.name === 'Nakit')!;
    const latte = h.boot.products.find((p) => p.name === 'Latte')!;
    const o = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah' });
    await h.ok('kasa', 'POST', `/orders/${o.id}/items`, { items: [{ productId: latte.id, qty: 1, ...(latte.priceL != null ? { size: 'M' } : {}) }] });
    updateSettings({ okcProvider: 'tokenkablo', okcSectionMap: { '1': 3, '10': 1, '20': 2 } });
    try {
      const r = await h.call<{ code: string; error: string }>('kasa', 'POST', `/okc/orders/${o.id}/send`, { items: null, odeme: 'nakit', methodId: nakit.id });
      expect(r.status).toBe(409);
      expect(r.json.code).toBe('okc_not_configured');
      expect(r.json.error).toMatch(/^Token cihazı kabloyla bağlı değil\. .*\. POS cihazını kapatıp açın, sonra Yeniden dene$/);
      expect(posIletisiBol(r.json.error).yonlendirme).toBe(POS_YENIDEN_BASLAT);
    } finally {
      updateSettings({ okcProvider: 'kapali' });
    }
  });
});
