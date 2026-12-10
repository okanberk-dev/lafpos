import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { PlatformOrderDTO } from '@shared/platforms';
import { type FakeTrendyol, startFakeTrendyol } from './fake-trendyol';
import { startApp, type Harness } from './harness';
import type { PlatformAdapter } from '../server/delivery/adapter';
import type { TrendyolPackage } from '../server/delivery/trendyol';

/**
 * Yoklama hızı: kasa Trendyol Go'ya doğrudan sorar (aktarıcı ve bulut maliyeti yok; sınır uç başına 10 saniyede 50
 * istek), bu yüzden yeni sipariş 20 değil 10 saniyede bir sorulur: olağan turların (20 sn) ortasındaki ara tur yalnız
 * onu yoklar. Aktarıcıdan çekilen platformlar (Getir, Yemeksepeti: her çekim bulutta istek) 20 saniyede kalır. Hata
 * kuralı değişmez: başarısız denemeden sonra en az 20 sn beklenir (uyarı yine ≈40 sn'de). Yeni ve iptal listesi aynı
 * anda çekilir.
 */
const KEYS = { supplierId: '777', apiKey: 'anahtar', apiSecret: 'gizli' };
const SN = 1000;
let h: Harness;
let fake: FakeTrendyol;
let live: typeof import('../server/delivery/live');
let registry: typeof import('../server/delivery/registry');

/** Aktarıcıdan çekilen platformun yerine: yoklamayı sayar */
let relayPolls = 0;
const relay: PlatformAdapter = {
  platform: 'getir',
  label: 'Getir',
  configured: () => true,
  poll: async () => {
    relayPolls++;
    return { orders: [], cancelled: [] };
  },
  accept: async () => undefined,
  reject: async () => undefined,
  notify: async () => false,
};

const lists = () => fake.count('GET packages Created');
const orders = () => h.ok<{ orders: PlatformOrderDTO[] }>('kasa', 'GET', '/platforms').then((r) => r.orders);
type AuditRow = { action: string; severity: string; message: string };
const audits = (action: string) => h.ok<AuditRow[]>('patron', 'GET', '/admin/audit?limit=200').then((rows) => rows.filter((a) => a.action === action));

let seq = 5000;
function pkg(now: number): TrendyolPackage {
  const id = ++seq;
  return {
    id,
    orderNumber: `TY${id}`,
    orderCode: `K${String(id).slice(-2)}`,
    packageStatus: 'Created',
    deliveryType: 'GO',
    storePickupSelected: false,
    packageCreationDate: now - 5 * SN,
    packageModificationDate: now - 5 * SN,
    customer: { firstName: 'A***', lastName: 'K***' },
    address: { address1: 'TGO Yemek', phone: '0850 000 00 00' },
    callCenterPhone: '0850 210 7555',
    lines: [{ productId: 55, name: 'Latte', price: 200, unitSellingPrice: 200, items: [{ packageItemId: `pi-${id}`, isCancelled: false }], modifierProducts: [] }],
    payment: { paymentType: 'PAY_WITH_CARD', mealCard: null, onDelivery: null },
    totalPrice: 200,
  };
}

/** Her test kendi saat diliminde: önceki testin yoklama anı sonrakini etkilemesin */
let slot = 0;
const base = () => Date.now() + ++slot * 3600_000;

beforeAll(async () => {
  fake = await startFakeTrendyol(KEYS);
  h = await startApp({ TRENDYOL_SUPPLIER_ID: KEYS.supplierId, TRENDYOL_API_KEY: KEYS.apiKey, TRENDYOL_API_SECRET: KEYS.apiSecret, TRENDYOL_API_URL: fake.url });
  live = await import('../server/delivery/live');
  registry = await import('../server/delivery/registry');
  registry.setAdapter('getir', relay);
  await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
  await h.ok('patron', 'PUT', '/platforms/trendyol', { mode: 'canli' });
  await h.ok('patron', 'PUT', '/platforms/getir', { mode: 'canli' });
});
beforeEach(() => {
  fake.statusFor = {};
  fake.delayFor = {};
});
afterAll(async () => {
  h.cleanup();
  await fake.close();
});

describe('yoklama hızı: Trendyol Go 10 saniyede bir sorulur', () => {
  it('başarılı yoklamadan 10 sn sonra Trendyol Go yeniden sorulur; aktarıcıdan çekilen platform 20 saniyede kalır', async () => {
    const t0 = base();
    await live.liveTick(t0);
    expect(live.pollDue('trendyol', t0 + 5 * SN)).toBe(false);
    expect(live.pollDue('trendyol', t0 + 10 * SN)).toBe(true);
    expect(live.pollDue('getir', t0 + 10 * SN)).toBe(false);
    expect(live.pollDue('getir', t0 + 20 * SN)).toBe(true);
  });

  it('ara tur yalnız Trendyol Go\'yu yoklar: aktarıcıya istek gitmez, olağan tur ikisini de yoklar', async () => {
    const t0 = base();
    await live.liveTick(t0);
    const [ty, rl] = [lists(), relayPolls];
    await live.fastPollTick(t0 + 10 * SN);
    expect(lists()).toBe(ty + 1);
    expect(relayPolls).toBe(rl);
    await live.liveTick(t0 + 20 * SN);
    expect(lists()).toBe(ty + 2);
    expect(relayPolls).toBe(rl + 1);
  });

  it('aktarıcıdan çekilen platformun sırası gelmiş olsa da ara turda yoklanmaz', async () => {
    const t0 = base();
    await live.liveTick(t0);
    const [ty, rl] = [lists(), relayPolls];
    // 30 sn sonra iki platformun da sırası gelmiştir
    expect(live.pollDue('getir', t0 + 30 * SN)).toBe(true);
    await live.fastPollTick(t0 + 30 * SN);
    expect(lists()).toBe(ty + 1);
    expect(relayPolls).toBe(rl);
  });

  it('olağan turdan sonra gelen sipariş 10 sn sonraki ara turda kasaya düşer', async () => {
    const t0 = base();
    await live.liveTick(t0);
    const p = pkg(t0 + 3 * SN);
    p.packageModificationDate = t0 + 3 * SN;
    p.packageCreationDate = t0 + 3 * SN;
    fake.packages.push(p);
    expect((await orders()).some((o) => o.payload.externalId === String(p.id))).toBe(false);
    await live.fastPollTick(t0 + 10 * SN);
    expect((await orders()).some((o) => o.payload.externalId === String(p.id))).toBe(true);
  });

  it('başarısız yoklamadan sonra 10 sn\'de yeniden denenmez: en az 20 sn beklenir, uyarı eşiği kısalmaz', async () => {
    const t0 = base();
    await live.liveTick(t0);
    const warnedBefore = (await audits('platform.poll_failed')).length;
    fake.statusFor.packages = [503];
    const calls = lists();
    await live.fastPollTick(t0 + 10 * SN);
    expect(lists()).toBe(calls + 1);
    expect(live.pollDue('trendyol', t0 + 20 * SN)).toBe(false);
    // Ara tur da olağan tur da sırası gelmeden yoklamaz
    await live.liveTick(t0 + 20 * SN);
    expect(lists()).toBe(calls + 1);
    expect(live.pollDue('trendyol', t0 + 30 * SN)).toBe(true);
    await live.fastPollTick(t0 + 30 * SN);
    expect(lists()).toBe(calls + 2);
    // Tek başarısız deneme patrona uyarı değildir
    expect(await audits('platform.poll_failed')).toHaveLength(warnedBefore);
    expect(live.pollDue('trendyol', t0 + 40 * SN)).toBe(true);
  });

  it('yeni ve iptal listesi aynı anda çekilir (art arda değil)', async () => {
    const t0 = base();
    fake.delayFor.packages = 60;
    fake.peakLists = 0;
    try {
      await live.pollPlatform('trendyol', t0);
    } finally {
      delete fake.delayFor.packages;
    }
    expect(fake.peakLists).toBe(2);
  });

  it('listelerden biri düşerse yoklama o hatayla düşer ve öteki isteğin yanıtı beklenir (arkada istek kalmaz)', async () => {
    const t0 = base();
    fake.delayFor.packages = 40;
    fake.statusFor.packages = [503];
    const calls = fake.calls.length;
    try {
      await expect(live.pollPlatform('trendyol', t0)).rejects.toThrow(/503/);
    } finally {
      delete fake.delayFor.packages;
    }
    // İki istek de gitti ve ikisi de bitti: sıradaki durum kodu kuyruğu boş, sonraki yoklama temiz
    expect(fake.calls.length).toBe(calls + 2);
    expect(fake.statusFor.packages).toHaveLength(0);
    await live.pollPlatform('trendyol', t0 + 20 * SN);
  });

  it('süren ara tur olağan turu atlatmaz: olağan tur öteki platformları yoklar, Trendyol Go iki kez sorulmaz', async () => {
    const t0 = base();
    await live.liveTick(t0);
    const [ty, rl] = [lists(), relayPolls];
    fake.delayFor.packages = 150;
    try {
      const ara = live.fastPollTick(t0 + 20 * SN);
      await live.liveTick(t0 + 20 * SN + 5);
      expect(relayPolls).toBe(rl + 1);
      await ara;
    } finally {
      delete fake.delayFor.packages;
    }
    expect(lists()).toBe(ty + 1);
  });
});
