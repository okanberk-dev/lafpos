import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Harness, startApp } from './harness';

/**
 * Sitesiz kurulumun güvenliği (DS-2, tasarım R-1): kasada bir adisyon açılmışsa (deneme modunda bile) tohum kaldırılmaz,
 * kip değişmez; neden kayda ve denetime yazılır (DS-3'ün yolu). Deneme modu bitmiş kasada da aynı.
 */

let h: Harness;
beforeAll(async () => {
  h = await startApp({}, { branch: null });
});
afterAll(() => h.cleanup());

describe('satış yapmış kasa', () => {
  it('adisyon varken tohum yerinde kalır, kip site, neden yazılır', async () => {
    await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
    await h.ok('kasa', 'POST', '/orders', { type: 'tezgah' });
    const { db, schema } = await import('../server/db/client');
    const urun = db.select().from(schema.products).all().length;
    const masa = db.select().from(schema.tables).all().length;
    const { kurulumuUygula } = await import('../server/sync/kurulum-kodu');
    kurulumuUygula({ sube: { id: 'kadikoy', ad: 'Kadıköy' }, edits: {}, site: false, kip: 'panel' }, Date.now());
    expect(db.select().from(schema.products).all()).toHaveLength(urun);
    expect(db.select().from(schema.tables).all()).toHaveLength(masa);
    const { panelMenuKaydiKipi } = await import('../server/sync/panel-menu');
    expect(panelMenuKaydiKipi()).toBe('site');
    const { sitesizDurumu } = await import('../server/sync/sitesiz-kurulum');
    expect(sitesizDurumu()).toMatchObject({ temizlendi: false, neden: 'kasada adisyon var', panel: false });
    const { getSettings } = await import('../server/lib/settings');
    expect(getSettings()).toMatchObject({ branchId: 'kadikoy', businessName: "L'Affogato" });
    expect(db.select().from(schema.auditLog).all().some((r) => r.action === 'kurulum.sitesiz' && r.message.includes('kasada adisyon var'))).toBe(true);
  });

  it('deneme modu bitmişse de kaldırılmaz', async () => {
    const { sitesizKurulum } = await import('../server/sync/sitesiz-kurulum');
    const { updateSettings } = await import('../server/lib/settings');
    updateSettings({ demoMode: false });
    expect(sitesizKurulum({ sube: { id: 'kadikoy', ad: 'Kadıköy' } })).toMatchObject({ temizlendi: false, neden: expect.stringContaining('deneme modu') });
  });
});
