import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { PlatformOrderDTO, PlatformStageRetryDTO } from '@shared/platforms';
import type { OrderDTO } from '@shared/types';
import type { GetirOrder } from '../server/delivery/getir';
import type { TrendyolPackage } from '../server/delivery/trendyol';
import { type FakeGetir, startFakeGetir } from './fake-getir';
import { type FakeTrendyol, startFakeTrendyol } from './fake-trendyol';
import { type Harness, startApp } from './harness';

/**
 * Platformun kalıcı reddettiği aşamanın kasadan yeniden denenmesi (`POST /platforms/orders/:id/stage-retry`,
 * docs/PAKET-PLATFORMLARI.md "Reddedilen aşamayı yeniden deneme"): paketi ilerleten yetki sunucuda denetlenir, aşamalar
 * sırayla ve birer kez, var olan tek koşunun içinden gider, yanıt olanı söyler. Bekletme ve patronun alarmı yalnız platform
 * kabul edince (ya da aşama platformda zaten geçilmişse) kalkar; yine ret ikinci alarm düşürmez; ulaşılamazsa kendiliğinden
 * sürer. İptal edilen, 48 saati geçen ve deneme siparişine istek gitmez. Trendyol ve Getir sahte sunucularıyla
 */
const TY = { supplierId: '777', apiKey: 'anahtar', apiSecret: 'gizli' };
const GETIR = { appSecretKey: 'uygulama-anahtari', restaurantSecretKey: 'restoran-anahtari' };
const CLOUD_SECRET = 'p'.repeat(40);
/** Testte Getir'in "aşamalar arasında 1 dk" kuralı kısaltılır */
const GAP_MS = 250;

let h: Harness;
let ty: FakeTrendyol;
let getir: FakeGetir;
let live: typeof import('../server/delivery/live');
let seq = 8000;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

beforeAll(async () => {
  ty = await startFakeTrendyol(TY);
  getir = await startFakeGetir(GETIR);
  h = await startApp({
    TRENDYOL_SUPPLIER_ID: TY.supplierId,
    TRENDYOL_API_KEY: TY.apiKey,
    TRENDYOL_API_SECRET: TY.apiSecret,
    TRENDYOL_API_URL: ty.url,
    GETIR_APP_SECRET_KEY: GETIR.appSecretKey,
    GETIR_RESTAURANT_SECRET_KEY: GETIR.restaurantSecretKey,
    GETIR_API_URL: getir.url,
    ASILPOS_CLOUD_URL: getir.url,
    ASILPOS_CLOUD_SECRET: CLOUD_SECRET,
  });
  live = await import('../server/delivery/live');
  const { getirAdapter } = await import('../server/delivery/getir');
  const { setAdapter } = await import('../server/delivery/registry');
  setAdapter('getir', getirAdapter({ ...GETIR, apiUrl: getir.url, cloudUrl: getir.url, cloudSecret: CLOUD_SECRET, stepGapMs: GAP_MS, backupEveryMs: 0 }));
  await h.login('bar', '3333');
  await h.ok('patron', 'POST', '/admin/users', { name: 'Kurye Ali', role: 'kurye', pin: '6161' });
  await h.login('kurye', '6161');
  await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
  await h.ok('patron', 'PUT', '/platforms/trendyol', { mode: 'canli' });
  await h.ok('patron', 'PUT', '/platforms/getir', { mode: 'canli' });
}, 60_000);
afterAll(async () => {
  h?.cleanup();
  await ty.close();
  await getir.close();
});
afterEach(() => {
  vi.restoreAllMocks();
  ty.statusFor = {};
  ty.delayFor = {};
  ty.before = {};
  getir.statusFor = {};
  getir.delayFor = {};
  getir.before = {};
});

type Alarm = { id: number; action: string; severity: string; orderId: string | null; message: string };
type Denetim = Alarm & { userId?: string | null; userName?: string | null };

const list = async () => (await h.ok<{ orders: PlatformOrderDTO[] }>('kasa', 'GET', '/platforms')).orders;
const byId = async (id: string) => (await list()).find((o) => o.id === id)!;
const byExt = async (ext: string | number) => (await list()).find((o) => o.payload.externalId === String(ext))!;
const audit = async (orderId: string, action?: string) =>
  (await h.ok<Denetim[]>('patron', 'GET', '/admin/audit?limit=1000')).filter((a) => a.orderId === orderId && (!action || a.action === action));
/** Patronun "Dikkat isteyenler" listesinde bu siparişin aşama alarmları */
const patronda = async (orderId: string) => (await h.ok<{ alerts: Alarm[] }>('patron', 'GET', '/reports/patron')).alerts.filter((a) => a.orderId === orderId && a.action.startsWith('platform.notify'));
const asama = (orderId: string, deliveryStatus: 'hazirlaniyor' | 'hazir' | 'yolda' | 'teslim') => h.ok<OrderDTO>('kasa', 'POST', `/orders/${orderId}/delivery`, { deliveryStatus });
const dene = (who: string, id: string) => h.call<PlatformStageRetryDTO & { code?: string; error?: string }>(who, 'POST', `/platforms/orders/${id}/stage-retry`);
/** Bu siparişe platforma giden yazma istekleri, sırayla */
const giden = (ext: string | number) => ty.calls.filter((c) => c.startsWith(`PUT ${ext} `)).map((c) => c.split(' ')[2]);
const getirGiden = (ext: string) => getir.calls.filter((c) => c.startsWith(`POST ${ext} `)).map((c) => c.split(' ')[2]);
/** Kasanın saatini ileri alır (iki deneme arasındaki bekleme) */
function saatiIleriAl(ms: number) {
  const gercek = Date.now.bind(Date);
  vi.spyOn(Date, 'now').mockImplementation(() => gercek() + ms);
}

/**
 * Trendyol'un aşama yanıtını yolda tutar: `yolda` ilk istek çıkınca biter, `birak` bekleyen yanıtları verir. Sıra saate değil
 * buna bağlı; `enCok` aynı anda yolda olan en çok istek
 */
async function yoldaTut() {
  const { adapterFor, setAdapter } = await import('../server/delivery/registry');
  const a = adapterFor('trendyol')!;
  let cikti!: () => void;
  let birak!: () => void;
  const yolda = new Promise<void>((r) => (cikti = r));
  const kapi = new Promise<void>((r) => (birak = r));
  const say = { acik: 0, enCok: 0 };
  setAdapter('trendyol', {
    ...a,
    notify: async (...x) => {
      say.enCok = Math.max(say.enCok, ++say.acik);
      const yanit = a.notify(...x);
      yanit.catch(() => undefined);
      cikti();
      await kapi;
      return yanit.finally(() => void say.acik--);
    },
  });
  return { yolda, birak, say, bitir: () => setAdapter('trendyol', a) };
}

/** Kendi kuryemizle, kapıda nakit Trendyol siparişi: gelir, kabul edilir; kasa aşamayı söylenen yere getirir */
async function trendyolSiparisi(stage?: 'hazir' | 'yolda' | 'teslim', over: Partial<TrendyolPackage> = {}) {
  const id = ++seq;
  const now = Date.now();
  const p: TrendyolPackage = {
    id,
    orderNumber: `TY${id}`,
    orderCode: `R${String(id).slice(-2)}`,
    packageStatus: 'Created',
    deliveryType: 'STORE',
    storePickupSelected: false,
    packageCreationDate: now - 60_000,
    packageModificationDate: now - 30_000,
    customer: { firstName: 'A***', lastName: 'K***' },
    lines: [{ productId: 55, name: 'Latte', price: 200, items: [{ packageItemId: `pi-${id}` }] }],
    payment: { paymentType: 'PAY_WITH_ON_DELIVERY', onDelivery: 'CASH' },
    address: { address1: 'Örnek Mh.', phone: '0 5** *** ** 90' },
    totalPrice: 200,
    ...over,
  };
  ty.packages.push(p);
  await live.pollPlatform('trendyol');
  const row = await byExt(id);
  const { orderId } = await h.ok<{ orderId: string }>('kasa', 'POST', `/platforms/orders/${row.id}/accept`, {});
  if (stage) await asama(orderId, stage);
  return { p, ext: id, id: row.id, orderId };
}

/** "Hazır"ı platformun kalıcı reddettiği (bekletilen) Trendyol siparişi; `sonra`: paket kasada nereye ilerledi */
async function reddedilen(sonra?: 'yolda' | 'teslim') {
  const s = await trendyolSiparisi('hazir');
  ty.statusFor.invoiced = [400];
  await live.reconcileNotifications();
  expect(giden(s.ext)).toEqual(['picked', 'invoiced']);
  if (sonra) await asama(s.orderId, sonra);
  return s;
}

/** Getir siparişi (varsayılan: Getir kuryesi, tahsilat Getir'in); kabul edilir ve aşamalar arasındaki bekleme geçer */
async function getirSiparisi(over: Partial<GetirOrder> = {}) {
  const ext = `ord-${++seq}`;
  const o: GetirOrder = {
    id: ext,
    status: 400,
    isScheduled: false,
    confirmationId: String(seq),
    client: { id: 'cl-1', name: 'Deniz K.', contactPhoneNumber: '+90 (850) 000-00000 / 123456', clientPhoneNumber: '+90 (850) 000-00000 / 123456', deliveryAddress: { address: 'Örnek Sk. 4', city: 'İstanbul', district: 'Tuzla' } },
    products: [{ id: 'line-1', product: 'prd-latte', count: 1, name: { tr: 'Latte', en: 'Latte' }, price: 190, optionPrice: 0, priceWithOption: 190, totalPrice: 190, totalPriceWithOption: 190 }],
    totalPrice: 190,
    totalDiscountedPrice: 190,
    checkoutDate: new Date().toISOString(),
    deliveryType: 1,
    paymentMethod: 1,
    paymentMethodText: { tr: 'MasterPass', en: 'MasterPass' },
    restaurant: { id: 'rest-1', name: 'Örnek Kafe' },
    ...over,
  };
  getir.inbox.push({ id: `in-${ext}`, kind: 'order', receivedAt: Date.now(), order: o });
  await live.pollPlatform('getir');
  const row = await byExt(ext);
  const { orderId } = await h.ok<{ orderId: string }>('kasa', 'POST', `/platforms/orders/${row.id}/accept`, {});
  await sleep(GAP_MS + 50);
  return { o, ext, id: row.id, orderId };
}
const KENDI_KURYE: Partial<GetirOrder> = { deliveryType: 2, paymentMethod: 4, paymentMethodText: { tr: 'Nakit', en: 'Cash' } };

/** "Hazır"ı Getir'in kalıcı reddettiği (bekletilen) sipariş */
async function getirReddetti(over: Partial<GetirOrder> = {}) {
  const s = await getirSiparisi(over);
  await asama(s.orderId, 'hazir');
  getir.statusFor.prepare = [{ status: 400, code: 12 }];
  await live.reconcileNotifications();
  expect(getirGiden(s.ext)).toEqual(['verify', 'prepare']);
  expect(await patronda(s.orderId)).toHaveLength(1);
  return s;
}

describe('reddedilen aşama kasada görünür', () => {
  it('yanıtta hangi aşamanın beklediği yazar; reddi olmayan siparişte alan hiç yok, kendiliğinden yeniden denenmez', async () => {
    const saglam = await trendyolSiparisi('hazir');
    await live.reconcileNotifications();
    const s = await reddedilen();
    expect(await byId(s.id)).toMatchObject({ status: 'kabul', stage: { step: 'hazir', auto: false } });
    expect((await byId(s.id)).lastError).toMatch(/"Hazır" bildirilemedi/);
    expect(Object.keys(await byId(saglam.id))).toEqual([
      'id', 'platform', 'status', 'receivedAt', 'expiresAt', 'orderId', 'orderNo', 'decidedBy', 'reason', 'unmatched', 'soldOut', 'payload', 'lastError', 'announced', 'cancelPending',
    ]);
    await live.reconcileNotifications();
    await live.reconcileNotifications();
    expect(giden(s.ext)).toEqual(['picked', 'invoiced']);
  });

  it('12 saatten önce gelmiş (ileri tarihli) siparişin reddi de listede; 48 saati geçince ne düğme ne istek', async () => {
    const s = await reddedilen();
    const { db, schema } = await import('../server/db/client');
    const { eq } = await import('drizzle-orm');
    const yaz = (set: Partial<typeof schema.platformOrders.$inferInsert>) => db.update(schema.platformOrders).set(set).where(eq(schema.platformOrders.id, s.id)).run();
    yaz({ receivedAt: Date.now() - 20 * 3600_000 });
    expect((await byId(s.id)).stage).toEqual({ step: 'hazir', auto: false });
    // Yalnız denenebildiği sürece: aşama geri alınınca eski kayıt bugünkü gibi listede yok
    await asama(s.orderId, 'hazirlaniyor');
    expect(await byId(s.id)).toBeUndefined();
    await asama(s.orderId, 'hazir');
    yaz({ receivedAt: Date.now() - 60_000, decidedAt: Date.now() - 49 * 3600_000 });
    expect((await byId(s.id)).stage).toBeUndefined();
    const r = await dene('kasa', s.id);
    expect([r.status, r.json.result]).toEqual([200, 'old']);
    expect(giden(s.ext)).toEqual(['picked', 'invoiced']);
  });

  it('yoğun günde de listeden düşmez: ardından 100\'den çok yeni sipariş gelse de sırası, nedeni ve aşaması yerinde', async () => {
    const s = await reddedilen();
    const { db, schema } = await import('../server/db/client');
    const { eq, like } = await import('drizzle-orm');
    const { orderId: _, ...kayit } = db.select().from(schema.platformOrders).where(eq(schema.platformOrders.id, s.id)).get()!;
    const now = Date.now();
    db.insert(schema.platformOrders)
      .values(Array.from({ length: 101 }, (_, i) => ({ ...kayit, id: `yogun-${i}`, externalId: `yogun-${i}`, status: 'ret' as const, notifyParkedAt: null, lastError: null, receivedAt: now + i })))
      .run();
    try {
      const orders = await list();
      expect(orders).toHaveLength(orders.filter((o) => o.stage).length + 100);
      expect(orders.find((o) => o.id === s.id)).toMatchObject({ stage: { step: 'hazir', auto: false }, lastError: expect.stringMatching(/"Hazır" bildirilemedi/) });
      expect(orders.map((o) => o.receivedAt)).toEqual(orders.map((o) => o.receivedAt).sort((a, b) => b - a));
      expect(new Set(orders.map((o) => o.id)).size).toBe(orders.length);
    } finally {
      db.delete(schema.platformOrders).where(like(schema.platformOrders.id, 'yogun-%')).run();
    }
  });
});

describe('platform kabul etti', () => {
  it('aşamalar sırayla ve birer kez gider; bekletme, kırmızı hata ve patronun alarmı kalkar, denetim kaydı durur', async () => {
    const s = await reddedilen('teslim');
    expect(await patronda(s.orderId)).toHaveLength(1);
    await live.reconcileNotifications();
    expect(giden(s.ext)).toEqual(['picked', 'invoiced']);
    const r = await dene('kasa', s.id);
    expect(r.status).toBe(200);
    expect(r.json).toEqual({ result: 'accepted', step: 'teslim', accepted: ['hazir', 'yolda', 'teslim'], next: null, reason: null });
    expect(giden(s.ext)).toEqual(['picked', 'invoiced', 'invoiced', 'manual-shipped', 'manual-delivered']);
    const o = await byId(s.id);
    expect([o.lastError, o.stage]).toEqual([null, undefined]);
    // Patronun listesinden kalkar; olan biten denetim kaydında: reddin alarmı ve kimin neyi yeniden denediği
    expect(await patronda(s.orderId)).toEqual([]);
    expect(await audit(s.orderId, 'platform.notify_rejected')).toHaveLength(1);
    const yeniden = await audit(s.orderId, 'platform.notify_retry');
    expect(yeniden).toHaveLength(1);
    expect(yeniden[0]).toMatchObject({ severity: 'info' });
    expect(yeniden[0]!.message).toMatch(/^Kasa Trendyol Go R\d\d siparişinde "Hazır" aşamasını yeniden denedi: platform kabul etti$/);
    // Sonraki turlar bir daha yazmaz; ikinci basış da istek atmaz
    await live.reconcileNotifications();
    expect((await dene('mudur', s.id)).json).toMatchObject({ result: 'nothing', step: null });
    expect(giden(s.ext)).toHaveLength(5);
    expect(await audit(s.orderId, 'platform.notify_retry')).toHaveLength(1);
  });

  it('alarm kalkınca patronun ekranı bildirimsiz yenilenir (iletisiz olay); Uzaktan özeti de alarmsız', async () => {
    const s = await reddedilen();
    const { buildSnapshot } = await import('../server/sync/cloud');
    const { bus } = await import('../server/lib/events');
    const uzakta = () => buildSnapshot().patron.alerts.filter((a) => a.orderId === s.orderId);
    expect(uzakta()).toHaveLength(1);
    const olaylar: { topic: string; message?: string }[] = [];
    const dinle = (e: { topic: string; message?: string }) => void olaylar.push(e);
    bus.on('event', dinle);
    await dene('kasa', s.id);
    bus.off('event', dinle);
    expect(olaylar.filter((e) => e.topic === 'alerts').map((e) => e.message)).toEqual([undefined]);
    expect(uzakta()).toEqual([]);
  });

  it('garson da (siparis.al) yeniden dener: paketi bir sonraki aşamaya geçiren yetki', async () => {
    const s = await reddedilen();
    const r = await dene('garson', s.id);
    expect([r.status, r.json.result]).toEqual([200, 'accepted']);
    expect((await audit(s.orderId, 'platform.notify_retry'))[0]!.message).toMatch(/^Garson /);
  });

  it('kurye de (yalnız paket.yonet) yeniden dener; denetim satırı basanın kimliğini taşır', async () => {
    const s = await reddedilen();
    const r = await dene('kurye', s.id);
    expect([r.status, r.json.result]).toEqual([200, 'accepted']);
    const kurye = h.tokens.kurye && (await h.ok<{ me: { id: string } }>('kurye', 'GET', '/bootstrap')).me.id;
    const [satir] = await audit(s.orderId, 'platform.notify_retry');
    expect([satir!.userId, satir!.userName]).toEqual([kurye, 'Kurye Ali']);
  });

  it('önce uzun süre ulaşılamayıp sonra reddedilen aşama kabul edilince bu siparişin bütün aşama uyarıları kalkar, komşununkiler durur', async () => {
    const s = await trendyolSiparisi('hazir');
    const komsu = await trendyolSiparisi('hazir');
    ty.statusFor.invoiced = [503, 503, 503, 503, 400, 400];
    await live.reconcileNotifications();
    await live.reconcileNotifications(Date.now() + 11 * 60_000);
    await live.reconcileNotifications();
    const ucu = ['platform.notify_rejected', 'platform.notify_failed', 'platform.notify_failed'];
    expect((await patronda(s.orderId)).map((a) => a.action)).toEqual(ucu);
    expect((await patronda(komsu.orderId)).map((a) => a.action)).toEqual(ucu);
    expect((await dene('kasa', s.id)).json.result).toBe('accepted');
    expect(await patronda(s.orderId)).toEqual([]);
    expect((await patronda(komsu.orderId)).map((a) => a.action)).toEqual(ucu);
    // Denetim kaydında hepsi durur
    expect(await audit(s.orderId, 'platform.notify_failed')).toHaveLength(2);
  });

  it('sonraki aşama reddedilirse yanıt onu söyler: önceki alarm kalkar, yalnız yeni aşamanın alarmı durur', async () => {
    const s = await reddedilen('teslim');
    ty.statusFor['manual-shipped'] = [409];
    const r = await dene('kasa', s.id);
    expect(r.json).toMatchObject({ result: 'refused', step: 'yolda', accepted: ['hazir'], next: null });
    expect(giden(s.ext)).toEqual(['picked', 'invoiced', 'invoiced', 'manual-shipped']);
    const alarmlar = await patronda(s.orderId);
    expect(alarmlar).toHaveLength(1);
    expect(alarmlar[0]!.message).toMatch(/"Yolda" bildirilemedi/);
    expect((await byId(s.id)).stage).toEqual({ step: 'yolda', auto: false });
    expect(await audit(s.orderId, 'platform.notify_rejected')).toHaveLength(2);
  });
});

describe('platform yine reddetti', () => {
  it('yeniden bekletilir: yanıtta platformun nedeni, tek denetim satırı, patronda ikinci alarm yok, kendiliğinden denenmez', async () => {
    const s = await reddedilen();
    ty.statusFor.invoiced = [409];
    const r = await dene('kasa', s.id);
    expect(r.status).toBe(200);
    expect(r.json).toMatchObject({ result: 'refused', step: 'hazir', accepted: [], next: null });
    expect(r.json.reason).toMatch(/forced 409/);
    const o = await byId(s.id);
    expect(o.stage).toEqual({ step: 'hazir', auto: false });
    expect(o.lastError).toContain(r.json.reason!);
    expect(await patronda(s.orderId)).toHaveLength(1);
    expect(await audit(s.orderId, 'platform.notify_rejected')).toHaveLength(1);
    const yeniden = await audit(s.orderId, 'platform.notify_retry');
    expect(yeniden).toHaveLength(1);
    expect(yeniden[0]!.message).toMatch(/"Hazır" aşamasını yeniden denedi: platform yine kabul etmedi \(.*forced 409.*\)$/);
    await live.reconcileNotifications();
    await live.reconcileNotifications();
    expect(giden(s.ext)).toEqual(['picked', 'invoiced', 'invoiced']);
  });
});

describe('platforma ulaşılamadı', () => {
  it('yanıt bunu söyler ve kasa kendiliğinden sürdürür; alarm kabul edilene dek durur, ikinci uyarı düşmez', async () => {
    const s = await reddedilen();
    ty.statusFor.invoiced = [503, 503, 503];
    const r = await dene('kasa', s.id);
    expect(r.json).toMatchObject({ result: 'unreachable', step: 'hazir', accepted: [], next: 'hazir' });
    expect(r.json.reason).toBeTruthy();
    expect((await byId(s.id)).stage).toEqual({ step: 'hazir', auto: true });
    // Kartta yazan neden de yenisi
    expect((await byId(s.id)).lastError).toContain(r.json.reason!);
    expect((await byId(s.id)).lastError).toMatch(/forced 503/);
    // Tek istek gitti: aynı basışın içinde ikinci kez denenmez
    expect(giden(s.ext)).toEqual(['picked', 'invoiced', 'invoiced']);
    // Kasa yeniden başlasa da sürsün: veritabanında durur
    const { db, schema } = await import('../server/db/client');
    const { like } = await import('drizzle-orm');
    const kayitli = () => db.select().from(schema.syncState).where(like(schema.syncState.key, 'platform.%')).all().some((x) => JSON.stringify(x.value).includes(s.id));
    expect(kayitli()).toBe(true);
    // Uzun sürse de (geçici hatanın 10 dakikalık alarmı) aynı şey için yeni uyarı yok
    await live.reconcileNotifications(Date.now() + 1_000);
    await live.reconcileNotifications(Date.now() + 15 * 60_000);
    expect(giden(s.ext)).toHaveLength(5);
    expect(await audit(s.orderId, 'platform.notify_failed')).toEqual([]);
    expect(await patronda(s.orderId)).toHaveLength(1);
    // Platform ayağa kalktı: olağan tur gönderir, alarm kalkar, sonucu bir denetim satırı yazar
    await live.reconcileNotifications();
    expect(giden(s.ext)).toHaveLength(6);
    const o = await byId(s.id);
    expect([o.lastError, o.stage]).toEqual([null, undefined]);
    expect(await patronda(s.orderId)).toEqual([]);
    expect(kayitli()).toBe(false);
    const yeniden = await audit(s.orderId, 'platform.notify_retry');
    expect(yeniden.map((a) => a.severity)).toEqual(['info', 'info']);
    expect(yeniden.some((a) => /^Kasa .* yeniden denedi: gönderilemedi \(.*\); kendiliğinden yeniden denenecek$/.test(a.message))).toBe(true);
    expect(yeniden.some((a) => /^Trendyol Go: "Hazır" kendiliğinden yeniden denendi: platform kabul etti/.test(a.message))).toBe(true);
    await live.reconcileNotifications();
    expect(giden(s.ext)).toHaveLength(6);
  });

  it('kendiliğinden denemede yine reddedilirse yeniden bekletilir: bir denetim satırı, ikinci alarm yok, tur durur', async () => {
    const s = await reddedilen();
    ty.statusFor.invoiced = [503, 400];
    await dene('kasa', s.id);
    await live.reconcileNotifications();
    expect((await byId(s.id)).stage).toEqual({ step: 'hazir', auto: false });
    expect(await patronda(s.orderId)).toHaveLength(1);
    expect(await audit(s.orderId, 'platform.notify_rejected')).toHaveLength(1);
    expect(await audit(s.orderId, 'platform.notify_retry')).toHaveLength(2);
    await live.reconcileNotifications();
    expect(giden(s.ext)).toEqual(['picked', 'invoiced', 'invoiced', 'invoiced']);
  });

  it('bağlantı düzeltilince (platform kapatılıp açılınca, anahtar değişince) bekletilen aşama kendiliğinden gitmez, düğmeyle gider', async () => {
    const s = await reddedilen();
    await h.ok('patron', 'PUT', '/platforms/trendyol', { mode: 'kapali' });
    await h.ok('patron', 'PUT', '/platforms/trendyol', { mode: 'canli' });
    const { rebuildCloudAdapters } = await import('../server/delivery/registry');
    rebuildCloudAdapters(['trendyol']);
    await live.liveTick(Date.now() + 60_000);
    expect(giden(s.ext)).toEqual(['picked', 'invoiced']);
    expect((await byId(s.id)).stage).toEqual({ step: 'hazir', auto: false });
    expect((await dene('kasa', s.id)).json.result).toBe('accepted');
  });

  it('platform Kapalı iken de denenir: yalnız yeni sipariş durur', async () => {
    const s = await reddedilen();
    await h.ok('patron', 'PUT', '/platforms/trendyol', { mode: 'kapali' });
    const r = await dene('kasa', s.id);
    await h.ok('patron', 'PUT', '/platforms/trendyol', { mode: 'canli' });
    expect([r.status, r.json.result]).toEqual([200, 'accepted']);
    expect(giden(s.ext)).toEqual(['picked', 'invoiced', 'invoiced']);
    expect(await patronda(s.orderId)).toEqual([]);
  });

  it('anahtarlar kaldırılmışsa istek gitmez: 409, platform uygulamasından yönetin', async () => {
    const s = await reddedilen();
    const { adapterFor, setAdapter } = await import('../server/delivery/registry');
    const a = adapterFor('trendyol')!;
    setAdapter('trendyol', { ...a, configured: () => false });
    const r = await dene('kasa', s.id);
    setAdapter('trendyol', a);
    expect([r.status, r.json.code]).toEqual([409, 'platform_off']);
    expect(giden(s.ext)).toEqual(['picked', 'invoiced']);
  });
});

describe('Getir: aşama platformda zaten geçilmiş, henüz erken, kapanan adisyon', () => {
  it('zaten geçilmişse gönderilecek aşama kalmadı denir; bekletme ve alarm kalkar', async () => {
    const s = await getirReddetti(KENDI_KURYE);
    // Sipariş Getir'in uygulamasından hazır işaretlendi: Getir yine 3 der, durum aşamanın geçildiğini söyler
    getir.statusFor.prepare = [{ status: 400, code: 3 }];
    getir.details[s.ext] = { ...s.o, status: 550, prepareDate: new Date().toISOString() };
    const r = await dene('kasa', s.id);
    expect(r.json).toEqual({ result: 'passed', step: 'hazir', accepted: [], next: null, reason: null });
    const o = await byId(s.id);
    expect([o.lastError, o.stage]).toEqual([null, undefined]);
    expect(await patronda(s.orderId)).toEqual([]);
    expect((await audit(s.orderId, 'platform.notify_retry'))[0]!.message).toMatch(/yeniden denedi: platform bu aşamayı zaten geçmiş$/);
    await live.reconcileNotifications();
    expect(getirGiden(s.ext)).toEqual(['verify', 'prepare', 'prepare']);
  });

  it('zaten geçilen aşamanın ardındaki aşama bekliyorsa yanıt onun birazdan gideceğini söyler', async () => {
    const s = await getirReddetti(KENDI_KURYE);
    await asama(s.orderId, 'teslim');
    getir.statusFor.prepare = [{ status: 400, code: 3 }];
    getir.details[s.ext] = { ...s.o, status: 550, prepareDate: new Date().toISOString() };
    expect((await dene('kasa', s.id)).json).toEqual({ result: 'passed', step: 'hazir', accepted: [], next: 'teslim', reason: null });
    await sleep(GAP_MS + 50);
    await live.reconcileNotifications();
    expect(getirGiden(s.ext)).toEqual(['verify', 'prepare', 'prepare', 'deliver']);
  });

  it('kabul edilen aşamanın ardından bekleme isteyen aşama kendiliğinden gider; karşılığı olmayan aşama ("yolda") kabul diye yazılmaz', async () => {
    const s = await getirReddetti(KENDI_KURYE);
    await asama(s.orderId, 'yolda');
    await asama(s.orderId, 'teslim');
    const r = await dene('kasa', s.id);
    expect(r.json).toEqual({ result: 'accepted', step: 'hazir', accepted: ['hazir'], next: 'teslim', reason: null });
    expect(getirGiden(s.ext)).toEqual(['verify', 'prepare', 'prepare']);
    expect(await patronda(s.orderId)).toEqual([]);
    await sleep(GAP_MS + 50);
    await live.reconcileNotifications();
    expect(getirGiden(s.ext)).toEqual(['verify', 'prepare', 'prepare', 'deliver']);
  });

  it('Getir "henüz erken" derse yanıt bunu söyler, aşama kendiliğinden gider', async () => {
    const s = await getirReddetti(KENDI_KURYE);
    getir.statusFor.prepare = [{ status: 400, code: 74 }];
    const r = await dene('kasa', s.id);
    expect(r.json).toMatchObject({ result: 'early', step: 'hazir', accepted: [], next: 'hazir' });
    expect(r.json.reason).toMatch(/yeniden denenecek$/);
    expect((await byId(s.id)).stage).toEqual({ step: 'hazir', auto: true });
    expect(await patronda(s.orderId)).toHaveLength(1);
    await sleep(GAP_MS + 50);
    await live.reconcileNotifications();
    expect((await byId(s.id)).stage).toBeUndefined();
    expect(getirGiden(s.ext)).toEqual(['verify', 'prepare', 'prepare', 'prepare']);
    expect(await patronda(s.orderId)).toEqual([]);
  });

  it('Getir\'deki durum okunamazsa bekletilen aşama kabul sayılmaz (önceki denemenin yanıtı kaybolmuş olsa da): bekletme ve alarm durur, okununca karar verilir', async () => {
    const s = await getirSiparisi(KENDI_KURYE);
    await asama(s.orderId, 'hazir');
    await live.reconcileNotifications();
    await sleep(GAP_MS + 50);
    // Teslimin ilk isteği yanıtsız kaldı; ikincisine Getir 3 dedi, durumu teslim edilmediğini söylüyor
    getir.details[s.ext] = { ...s.o, status: 550, prepareDate: new Date().toISOString() };
    getir.statusFor.deliver = [503, { status: 400, code: 3 }];
    await asama(s.orderId, 'teslim');
    await live.reconcileNotifications();
    await live.reconcileNotifications();
    expect((await byId(s.id)).stage).toEqual({ step: 'teslim', auto: false });
    expect((await patronda(s.orderId)).filter((a) => a.action === 'platform.notify_rejected')).toHaveLength(1);
    // Getir yine 3 der, durum bu kez okunamaz: kabul değil
    getir.statusFor.deliver = [{ status: 400, code: 3 }];
    getir.statusFor.order = [500];
    const r = await dene('kasa', s.id);
    expect(r.json).toMatchObject({ result: 'unreachable', step: 'teslim', accepted: [], next: 'teslim' });
    expect(r.json.reason).toMatch(/durum okunamadı, yeniden denenecek$/);
    expect((await byId(s.id)).stage).toEqual({ step: 'teslim', auto: true });
    expect((await patronda(s.orderId)).filter((a) => a.action === 'platform.notify_rejected')).toHaveLength(1);
    // Durum okundu, hâlâ geride: yeniden bekletilir
    getir.statusFor.deliver = [{ status: 400, code: 3 }];
    await live.reconcileNotifications();
    expect((await byId(s.id)).stage).toEqual({ step: 'teslim', auto: false });
    expect(await audit(s.orderId, 'platform.notify_rejected')).toHaveLength(1);
  });

  it('denemenin kendi yanıtı kaybolunca da: sonraki turda 3 ve okunamayan durum kabul değil, Getir "geçildi" deyince kalkar', async () => {
    const s = await getirReddetti(KENDI_KURYE);
    getir.statusFor.prepare = [503, { status: 400, code: 3 }, { status: 400, code: 3 }];
    getir.details[s.ext] = { ...s.o, status: 550, prepareDate: new Date().toISOString() };
    expect((await dene('kasa', s.id)).json.result).toBe('unreachable');
    getir.statusFor.order = [500];
    await live.reconcileNotifications();
    expect((await byId(s.id)).stage).toEqual({ step: 'hazir', auto: true });
    expect(await patronda(s.orderId)).toHaveLength(1);
    await live.reconcileNotifications();
    expect((await byId(s.id)).stage).toBeUndefined();
    expect(await patronda(s.orderId)).toEqual([]);
    expect((await audit(s.orderId, 'platform.notify_retry')).some((a) => /kendiliğinden yeniden denendi: platform bu aşamayı zaten geçmiş/.test(a.message))).toBe(true);
  });

  it('Getir kuryesine verilince adisyon kapanır; reddedilen "Yolda" kapanmış adisyonda da yeniden denenir', async () => {
    const s = await getirSiparisi();
    await asama(s.orderId, 'hazir');
    await live.reconcileNotifications();
    getir.statusFor.handover = [{ status: 400, code: 3 }];
    getir.details[s.ext] = { ...s.o, status: 550, prepareDate: new Date().toISOString() };
    await asama(s.orderId, 'yolda');
    await live.reconcileNotifications();
    expect((await h.ok<OrderDTO>('kasa', 'GET', `/orders/${s.orderId}`)).status).toBe('kapali');
    expect((await byId(s.id)).stage).toEqual({ step: 'yolda', auto: false });
    const r = await dene('kasa', s.id);
    expect(r.json).toMatchObject({ result: 'accepted', step: 'yolda', accepted: ['yolda'] });
    expect(getirGiden(s.ext)).toEqual(['verify', 'prepare', 'handover', 'handover']);
    expect(await patronda(s.orderId)).toEqual([]);
    expect((await h.ok<OrderDTO>('kasa', 'GET', `/orders/${s.orderId}`)).status).toBe('kapali');
  });
});

describe('sipariş bu arada değişti', () => {
  it('kasada iptal edildiyse aşama gitmez, yalnız platforma iptal gider; reddin alarmı bugünkü gibi durur', async () => {
    const s = await reddedilen();
    await h.ok('patron', 'POST', `/orders/${s.orderId}/cancel`, { reason: 'Müşteri vazgeçti' });
    expect((await byId(s.id)).stage).toBeUndefined();
    const r = await dene('kasa', s.id);
    expect([r.status, r.json.result]).toEqual([200, 'cancelled']);
    await live.reconcileNotifications();
    expect(giden(s.ext)).toEqual(['picked', 'invoiced', 'unsupplied']);
    expect((await dene('kasa', s.id)).json.result).toBe('cancelled');
    expect(giden(s.ext)).toHaveLength(3);
    expect(await patronda(s.orderId)).toHaveLength(1);
    expect(await audit(s.orderId, 'platform.notify_retry')).toEqual([]);
  });

  it('platformun iptali kasadaki ödemeyi bekliyorsa düğme yok, aşama gitmez', async () => {
    const s = await reddedilen();
    const nakit = h.boot.paymentMethods.find((m) => m.kind === 'nakit')!;
    await h.ok('kasa', 'POST', `/orders/${s.orderId}/payments`, { methodId: nakit.id, amount: 100 });
    s.p.packageStatus = 'Cancelled';
    s.p.packageModificationDate = Date.now();
    await live.pollPlatform('trendyol');
    const o = await byId(s.id);
    expect(o).toMatchObject({ status: 'kabul', cancelPending: true });
    expect(o.stage).toBeUndefined();
    expect((await dene('kasa', s.id)).json).toMatchObject({ result: 'cancelled', step: null });
    await live.reconcileNotifications();
    expect(giden(s.ext)).toEqual(['picked', 'invoiced']);
  });

  it('istek yoldayken platform iptal ettiyse yanıt iptali söyler; iptal kaydına hata ve yeniden deneme yazılmaz', async () => {
    const s = await reddedilen();
    const tut = await yoldaTut();
    ty.statusFor.invoiced = [503];
    const istek = dene('kasa', s.id);
    await tut.yolda;
    s.p.packageStatus = 'Cancelled';
    s.p.packageModificationDate = Date.now();
    await live.pollPlatform('trendyol');
    tut.birak();
    const r = await istek;
    tut.bitir();
    expect(r.json).toMatchObject({ result: 'cancelled', step: 'hazir', next: null });
    expect(await byId(s.id)).toMatchObject({ status: 'iptal', lastError: null });
    expect((await byId(s.id)).stage).toBeUndefined();
    await live.reconcileNotifications();
    expect(giden(s.ext)).toEqual(['picked', 'invoiced', 'invoiced']);
    expect(await audit(s.orderId, 'platform.notify_retry')).toHaveLength(1);
  });

  it('istek yoldayken kasada iptal edildiyse sıradaki aşamalar gitmez; platforma yalnız iptal gider', async () => {
    const s = await reddedilen('teslim');
    const tut = await yoldaTut();
    const istek = dene('kasa', s.id);
    await tut.yolda;
    await h.ok('patron', 'POST', `/orders/${s.orderId}/cancel`, { reason: 'Müşteri vazgeçti' });
    tut.birak();
    expect((await istek).json).toMatchObject({ result: 'accepted', step: 'hazir', accepted: ['hazir'] });
    tut.bitir();
    await live.reconcileNotifications();
    expect(giden(s.ext)).toEqual(['picked', 'invoiced', 'invoiced', 'unsupplied']);
  });

  it('kasada aşama geri alındıysa gönderilecek aşama yok; alarm durur, aşama ilerleyince düğme geri gelir', async () => {
    const s = await reddedilen();
    await asama(s.orderId, 'hazirlaniyor');
    expect((await byId(s.id)).stage).toBeUndefined();
    expect((await dene('kasa', s.id)).json).toMatchObject({ result: 'nothing', step: null });
    expect(giden(s.ext)).toEqual(['picked', 'invoiced']);
    expect(await patronda(s.orderId)).toHaveLength(1);
    await asama(s.orderId, 'hazir');
    expect((await byId(s.id)).stage).toEqual({ step: 'hazir', auto: false });
  });
});

describe('sıklık, eşzamanlılık ve yetki', () => {
  it('iki kişi aynı anda basarsa tek istek gider: ikisi de aynı yanıtı alır, denetimde bir satır', async () => {
    const s = await reddedilen();
    const tut = await yoldaTut();
    const ilk = dene('kasa', s.id);
    await tut.yolda;
    const ikinci = dene('mudur', s.id);
    await sleep(50);
    tut.birak();
    const [a, b] = await Promise.all([ilk, ikinci]);
    tut.bitir();
    expect([a.status, b.status]).toEqual([200, 200]);
    expect(a.json).toMatchObject({ result: 'accepted' });
    expect(b.json).toEqual(a.json);
    expect(giden(s.ext)).toEqual(['picked', 'invoiced', 'invoiced']);
    expect(await audit(s.orderId, 'platform.notify_retry')).toHaveLength(1);
  });

  it('süren tur varken yeni tur açılmaz: aynı koşuda, sırası gelmemiş siparişlerden önce gider', async () => {
    const s = await reddedilen();
    const ilk = await trendyolSiparisi('hazir');
    const son = await trendyolSiparisi('hazir');
    const once = ty.calls.length;
    const tut = await yoldaTut();
    const tur = live.reconcileNotifications();
    await tut.yolda;
    const istek = dene('kasa', s.id);
    await sleep(50);
    tut.birak();
    expect((await istek).json.result).toBe('accepted');
    await tur;
    tut.bitir();
    // Hiçbir an iki istek birden yolda olmadı ve sıra: süren sipariş, denenen, kalan
    expect(tut.say.enCok).toBe(1);
    expect(ty.calls.slice(once).filter((c) => c.endsWith(' invoiced'))).toEqual([`PUT ${ilk.ext} invoiced`, `PUT ${s.ext} invoiced`, `PUT ${son.ext} invoiced`]);
  });

  it('hemen yeniden basılırsa istek gitmez: ne zaman denenebileceği yazar; bir dakika sonra yeniden denenir', async () => {
    const s = await reddedilen();
    const baska = await reddedilen();
    ty.statusFor.invoiced = [400];
    expect((await dene('kasa', s.id)).json.result).toBe('refused');
    const erken = await dene('mudur', s.id);
    expect([erken.status, erken.json.code]).toEqual([429, 'rate_limited']);
    expect(erken.json.error).toMatch(/^Bu aşama az önce denendi; (?:[1-9]|[1-5]\d|60) saniye sonra yeniden deneyin$/);
    expect(giden(s.ext)).toHaveLength(3);
    // Sınır siparişe ayrı: öteki sipariş hemen denenir
    expect((await dene('kasa', baska.id)).json.result).toBe('accepted');
    saatiIleriAl(61_000);
    expect((await dene('kasa', s.id)).json.result).toBe('accepted');
    expect(giden(s.ext)).toHaveLength(4);
  });

  it('bir dakika kabul edilen ve ulaşılamayan denemeden sonra da geçerli', async () => {
    const s = await reddedilen();
    expect((await dene('kasa', s.id)).json.result).toBe('accepted');
    // Kabulün ardından sıradaki aşama reddedildi: düğme gelir ama dakika dolmadan istek gitmez
    await asama(s.orderId, 'yolda');
    ty.statusFor['manual-shipped'] = [409, 503];
    await live.reconcileNotifications();
    expect((await byId(s.id)).stage).toEqual({ step: 'yolda', auto: false });
    expect((await dene('kasa', s.id)).status).toBe(429);
    const once = giden(s.ext).length;
    saatiIleriAl(61_000);
    expect((await dene('kasa', s.id)).json.result).toBe('unreachable');
    expect((await dene('mudur', s.id)).status).toBe(429);
    expect(giden(s.ext)).toHaveLength(once + 1);
  });

  it('paketi ilerletemeyen kişi (bar ekranı) ve oturumsuz istek yeniden deneyemez; kayıtsız sipariş 404', async () => {
    const s = await reddedilen();
    const r = await dene('bar', s.id);
    expect([r.status, r.json.code]).toEqual([403, 'forbidden']);
    expect((await dene('oturumsuz', s.id)).status).toBe(401);
    expect((await dene('kasa', 'olmayan-kayit')).status).toBe(404);
    expect(giden(s.ext)).toEqual(['picked', 'invoiced']);
    expect(await audit(s.orderId, 'platform.notify_retry')).toEqual([]);
  });

  it('öteki siparişlere ve platformlara dokunulmaz: yalnız istenen siparişin aşaması gider', async () => {
    const g = await getirReddetti(KENDI_KURYE);
    const komsu = await reddedilen();
    const s = await reddedilen();
    const getirOnce = getir.calls.filter((c) => !c.includes('inbox') && !c.includes('ack')).length;
    expect((await dene('kasa', s.id)).json.result).toBe('accepted');
    expect(getir.calls.filter((c) => !c.includes('inbox') && !c.includes('ack'))).toHaveLength(getirOnce);
    expect(giden(komsu.ext)).toEqual(['picked', 'invoiced']);
    expect((await byId(komsu.id)).stage).toEqual({ step: 'hazir', auto: false });
    expect((await byId(g.id)).stage).toEqual({ step: 'hazir', auto: false });
    expect(await patronda(komsu.orderId)).toHaveLength(1);
    expect(await patronda(g.orderId)).toHaveLength(1);
  });
});

describe('deneme siparişi (demo ve kurulum modu)', () => {
  it('platforma hiç istek gitmez, düğme alanı yok; uç "yeniden denenecek aşama yok" der', async () => {
    await h.ok('patron', 'PUT', '/platforms/yemeksepeti', { mode: 'deneme' });
    const { id } = await h.ok<{ id: string }>('kasa', 'POST', '/platforms/yemeksepeti/test-order', { courier: 'restoran' });
    const { orderId } = await h.ok<{ orderId: string }>('kasa', 'POST', `/platforms/orders/${id}/accept`, {});
    const cagri = ty.calls.length + getir.calls.length;
    for (const a of ['hazir', 'yolda', 'teslim'] as const) await asama(orderId, a);
    await live.reconcileNotifications();
    const o = await byId(id);
    expect('stage' in o).toBe(false);
    const r = await dene('kasa', id);
    expect([r.status, r.json.result]).toEqual([200, 'nothing']);
    // Kaydında ret olsa bile (demodan taşınan veri): deneme siparişinin platformu yok
    const { db, schema } = await import('../server/db/client');
    const { eq } = await import('drizzle-orm');
    db.update(schema.platformOrders).set({ notifyParkedAt: Date.now(), lastError: 'Yemeksepeti: "Hazır" bildirilemedi (deneme)' }).where(eq(schema.platformOrders.id, id)).run();
    expect('stage' in (await byId(id))).toBe(false);
    expect((await dene('kasa', id)).json.result).toBe('nothing');
    expect(ty.calls.length + getir.calls.length).toBe(cagri);
    expect(await audit(orderId, 'platform.notify_retry')).toEqual([]);
  });
});
