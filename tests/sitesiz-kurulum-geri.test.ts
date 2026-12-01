import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Harness, startApp } from './harness';

/**
 * Sitesiz kurulumun temizliği geri alınırsa (DS-2): tohum ürününe bağlanmış bir kayıt (paket platformu eşlemesi,
 * yabancı anahtar) varken işlem geri döner, hiçbir satır silinmez; neden kayda ve denetime (uyarı) yazılır, kurulum sürer.
 */

let h: Harness;
beforeAll(async () => {
  h = await startApp({}, { branch: null });
});
afterAll(() => h.cleanup());

describe('temizlik geri alınırsa', () => {
  it('tohum yerinde kalır, neden denetime uyarı olarak yazılır', async () => {
    const { db, schema } = await import('../server/db/client');
    const urun = db.select().from(schema.products).all();
    const masa = db.select().from(schema.tables).all().length;
    db.insert(schema.platformProducts).values({ id: 'pp1', platform: 'getir', externalId: 'g1', name: urun[0]!.name, productId: urun[0]!.id, lastSeenAt: 1, createdAt: 1 }).run();
    const { kurulumuUygula } = await import('../server/sync/kurulum-kodu');
    const out = kurulumuUygula({ sube: { id: 'kadikoy', ad: 'Kadıköy' }, edits: {}, site: false, kip: 'panel' }, Date.now());
    expect(out).toMatchObject({ ok: true, site: false });
    expect(db.select().from(schema.products).all()).toHaveLength(urun.length);
    expect(db.select().from(schema.tables).all()).toHaveLength(masa);
    const { sitesizDurumu } = await import('../server/sync/sitesiz-kurulum');
    expect(sitesizDurumu()).toMatchObject({ temizlendi: false, neden: expect.stringContaining('kaldırılamadı'), panel: false });
    const kayit = db.select().from(schema.auditLog).all().filter((r) => r.action === 'kurulum.sitesiz');
    expect(kayit).toHaveLength(1);
    expect(kayit[0]).toMatchObject({ severity: 'uyari' });
    expect(kayit[0]!.message).toContain('kaldırılmadı');
  });
});
