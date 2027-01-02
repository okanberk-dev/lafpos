import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { OrderDTO } from '@shared/types';
import { type Harness, startApp } from './harness';

/**
 * Kafe kasasında stok defteri kapalı (KP-16a): stok uçları her rolde 403 `profil_kapali`, hasarlı iade alanı yok sayılır
 * (iade bugünkü gibi yapılır), satış ve iade stok tablolarına yazmaz, panele istek gitmez. Mağaza tarafı
 * tests/stok-defteri.test.ts (ayrı veritabanı: kafe günü kapatınca aynı gün yeniden açılamaz), bayt bayt kilit
 * tests/stok-kafe-sabit.test.ts
 */

let h: Harness;
let client: typeof import('../server/db/client');
const fetchSpy = vi.spyOn(globalThis, 'fetch');
beforeAll(async () => {
  h = await startApp();
  client = await import('../server/db/client');
  fetchSpy.mockClear();
}, 60_000);
afterAll(() => {
  vi.restoreAllMocks();
  h?.cleanup();
});

const hareketler = () => client.db.select().from(client.schema.stockMoves).all();
const bakiyeler = () => client.db.select().from(client.schema.stockBalances).all();
const tur = (kind: string) => h.boot.paymentMethods.find((m) => m.kind === kind)!;

describe('kafe kasasında (profil varsayılan)', () => {
  it('stok uçları 403 profil_kapali (patronda da), hasarlı iade alanı yok sayılır; satış stok tablolarına yazmaz', async () => {
    for (const kim of ['patron', 'mudur', 'kasa']) {
      const r = await h.call<{ code: string; error: string; ek: string }>(kim, 'GET', '/stock');
      expect(r.status).toBe(403);
      expect(r.json).toMatchObject({ code: 'profil_kapali', ek: 'magazaStok', error: 'Stok yalnız mağaza şubesinde kullanılır' });
      expect((await h.call<{ code: string }>(kim, 'GET', '/stock/x/moves')).json.code).toBe('profil_kapali');
    }
    await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
    const latte = h.boot.products.find((p) => p.name === 'Latte')!;
    const o = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah' });
    const k = await h.ok<OrderDTO>('kasa', 'POST', `/orders/${o.id}/items`, { items: [{ productId: latte.id, qty: 2 }] });
    await h.ok('kasa', 'POST', `/orders/${o.id}/payments`, { methodId: tur('nakit').id, amount: k.total });
    // Hasarlı iade alanı kafede yok sayılır (önceki sürümde bilinmeyen alan atılıyordu): iade yapılır, yetki denetimi aynı
    const garson = await h.call<{ code: string }>('garson', 'POST', `/orders/${o.id}/refund-items`, { items: [{ itemId: k.items[0]!.id, qty: 1, damaged: true }], reason: 'Hasarlı' });
    expect(garson.status).toBe(403);
    expect(garson.json.code).not.toBe('profil_kapali');
    const r = await h.call<{ order: OrderDTO }>('mudur', 'POST', `/orders/${o.id}/refund-items`, { items: [{ itemId: k.items[0]!.id, qty: 1, damaged: true }], reason: 'Hasarlı' });
    expect(r.status).toBe(200);
    expect(r.json.order.total).toBeLessThan(k.total);
    const log = await h.ok<{ action: string }[]>('patron', 'GET', '/admin/audit?limit=50');
    expect(log.some((l) => l.action === 'stok.hasarli_iade')).toBe(false);
    // Satışta stok uyarısı ve kasadan depo transferi kafede yok
    expect((await h.call<{ code: string }>('kasa', 'GET', `/orders/${o.id}/stok-uyarisi?urun=${latte.id}`)).json.code).toBe('profil_kapali');
    expect((await h.call<{ code: string }>('mudur', 'POST', `/orders/${o.id}/depodan-aktar`, { urun: latte.id, depo: 1, adet: 1, islem: '3f0c9a52-5d0e-4c47-9a51-0b6f6a2b8a11' })).json.code).toBe('profil_kapali');
    expect(hareketler()).toEqual([]);
    expect(bakiyeler()).toEqual([]);
    expect(client.db.select().from(client.schema.stockDocsApplied).all()).toEqual([]);
    // İç depolar (stok sözleşmesi seviye 3): kafede iki tablo da boş
    expect(client.db.select().from(client.schema.stockLocations).all()).toEqual([]);
    expect(client.db.select().from(client.schema.stockLocationBalances).all()).toEqual([]);
    expect(fetchSpy).not.toHaveBeenCalled();
    const x = await h.ok<{ summary: { expectedCash: number } }>('mudur', 'GET', '/cash/day');
    await h.ok('mudur', 'POST', '/cash/day/close', { countedCash: x.summary.expectedCash });
  });
});
