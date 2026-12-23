import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { OpenChecksDTO, OrderDTO } from '@shared/types';
import { MAGAZA_PROFILI } from '../scripts/olcum/katalog';
import { gunSonunuTutan } from '../src/lib/acik-satis';
import { type Harness, PINS, startApp } from './harness';

/**
 * Mağazada kasiyer değişince geride boş satış kalmaz: aynı kasanın boş satışı sıradaki kasiyerin olur, gün sonu boş satışı
 * saymaz (gün kapanırken kendisi kapatır). Kafede ikisi de bugünkü gibi
 */
let h: Harness;
beforeAll(async () => {
  h = await startApp();
  await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
});
afterAll(() => h.cleanup());

const yeni = (kim: string, reuse?: string) => h.ok<OrderDTO>(kim, 'POST', '/orders', { type: 'tezgah', ...(reuse ? { reuse } : {}) });
const acik = () => h.ok<OpenChecksDTO>('mudur', 'GET', '/cash/open-orders');

describe('boş satış', () => {
  it('kafede başka kişi boş adisyonu almaz; listede yeni alan yok, boş adisyon sayılır', async () => {
    const a = await yeni('kasa');
    expect((await yeni('garson', a.id)).id).not.toBe(a.id);
    const liste = (await acik()).orders;
    expect(liste.every((o) => !('kendiKapanir' in o))).toBe(true);
    expect(gunSonunuTutan(liste)).toHaveLength(liste.length);
  });

  it('mağazada boş satış sıradaki kasiyerin olur; ürünü ya da müşterisi olan satış el değiştirmez', async () => {
    const { profilHaber } = await import('../server/sync/panel-profil');
    const { db, schema } = await import('../server/db/client');
    // Profil gün açıkken değişmez
    await h.ok('mudur', 'POST', '/cash/day/close', { countedCash: 0 });
    db.update(schema.businessDays).set({ date: '2026-01-05' }).run();
    expect(['uygulandi', 'ayni']).toContain(profilHaber(MAGAZA_PROFILI));
    for (const kim of ['kasa', 'garson', 'mudur']) await h.login(kim, PINS[kim as keyof typeof PINS]);
    await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
    const a = await yeni('kasa');
    const b = await yeni('garson', a.id);
    expect(b.id).toBe(a.id);
    const { eq } = await import('drizzle-orm');
    const satir = db.select().from(schema.orders).where(eq(schema.orders.id, a.id)).get()!;
    expect(satir.openedBy).not.toBeNull();
    expect(satir.waiterId).toBe(satir.openedBy);
    expect((await yeni('garson', a.id)).id).toBe(a.id);
    // Kimliği verilmeyen satış başka kasanındır: alınmaz
    expect((await yeni('kasa')).id).not.toBe(a.id);

    const urun = h.boot.products.find((p) => p.name === 'Türk Kahvesi')!;
    const dolu = await yeni('kasa');
    await h.ok('kasa', 'POST', `/orders/${dolu.id}/items`, { items: [{ productId: urun.id, qty: 1 }] });
    expect((await yeni('garson', dolu.id)).id).not.toBe(dolu.id);

    // Gün sonunu yalnız ürünü olan satış tutar; satırı silinmiş satış da tutar (kapatırken sunucu da durur)
    const silinen = await yeni('kasa');
    const s = await h.ok<OrderDTO>('kasa', 'POST', `/orders/${silinen.id}/items`, { items: [{ productId: urun.id, qty: 1 }] });
    await h.ok('kasa', 'POST', `/orders/${silinen.id}/items/${s.items[0]!.id}/void`, { reason: 'Müşteri vazgeçti' });
    expect(gunSonunuTutan((await acik()).orders).map((o) => o.id).sort()).toEqual([dolu.id, silinen.id].sort());
    for (const id of [dolu.id, silinen.id]) await h.ok('mudur', 'POST', `/orders/${id}/cancel`, { reason: 'Müşteri vazgeçti' });
    const kalan = (await acik()).orders;
    expect(kalan.length).toBeGreaterThan(0);
    expect(gunSonunuTutan(kalan)).toEqual([]);
    expect((await h.call('mudur', 'POST', '/cash/day/close', { countedCash: 0 })).status).toBe(200);
  });
});
