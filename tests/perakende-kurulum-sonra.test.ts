import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { BootstrapDTO } from '@shared/types';
import { type Harness, startApp } from './harness';

/**
 * Profil gerçek kullanımdan önce varsayılandan mağazaya geçerse (KP-12; server/sync/sitesiz-kurulum.ts `kurulumUyumu`):
 * kasa kafe olarak kuruldu (sitesiz kurulum: tek Salon, kafenin ödeme türleri), gün kapalı, satış yok. Bağlantı sorusu
 * mağaza profili getirir: profil uygulanır (kilit yalnız gerçek kullanımda), ekranlar ve uçlar profilin kapılarıyla kapanır,
 * ama kurulum temizliği bir kez yapıldığından masalar ve ödeme türleri kayıtta değişmez; yöneticiye uyarı düşer (denetim
 * kaydı, uyarı önemiyle). Açılış verisinde masa ve yemek kartı görünmez
 */

const PERAKENDE_TR = { v: 1, ulke: 'TR', isTuru: 'perakende', sektor: 'ev_yasam', paraBirimi: 'TRY', yerel: 'tr-TR', kesir: 2, dil: 'tr', ozellikler: ['barkod'] };

let h: Harness;
beforeAll(async () => {
  h = await startApp({}, { branch: null });
});
afterAll(() => h.cleanup());

describe('kafe olarak kurulmuş kasaya sonradan mağaza profili', () => {
  it('kafe kurulumu: Salon ve 8 masa, kafenin ödeme türleri; uyarı yok', async () => {
    const { kurulumuUygula } = await import('../server/sync/kurulum-kodu');
    kurulumuUygula({ sube: { id: 'moda', ad: 'Moda' }, edits: {}, site: false, kip: 'panel' }, Date.now());
    const { db, schema } = await import('../server/db/client');
    expect(db.select().from(schema.tables).all()).toHaveLength(8);
    expect(db.select().from(schema.paymentMethods).all()).toHaveLength(9);
    expect(db.select().from(schema.auditLog).all().filter((a) => a.action === 'kurulum.profil')).toHaveLength(0);
  });

  it('gün kapalı, satış yok: profil uygulanır; masalar ve ödeme türleri değişmez; yöneticiye uyarı; ekranlar kapanır', async () => {
    const { profilYanittanHaber } = await import('../server/sync/panel-profil');
    expect(profilYanittanHaber({ ok: true, profil: PERAKENDE_TR })).toBe('uygulandi');
    const { db, schema } = await import('../server/db/client');
    expect(db.select().from(schema.tables).all()).toHaveLength(8);
    expect(db.select().from(schema.paymentMethods).all()).toHaveLength(9);
    const uyari = db.select().from(schema.auditLog).all().filter((a) => a.action === 'kurulum.profil');
    expect(uyari).toHaveLength(1);
    expect(uyari[0]).toMatchObject({ severity: 'uyari' });
    expect(uyari[0]!.message).toBe('Şube profili kasanın kurulumundan farklı (kurulum: kafe, TR; şimdi: mağaza, TR). Masalar, ödeme türleri ve ürünler değişmedi: masa planı ve bar ekranı mağazada kullanılmıyor, ödeme türleri Yönetim › Ödeme türleri’nde düzenlenir');
    await h.login('patron', '1897');
    const boot = await h.ok<BootstrapDTO>('patron', 'GET', '/bootstrap');
    expect(boot.tables).toEqual([]);
    expect(boot.paymentMethods.some((m) => m.kind === 'yemek')).toBe(false);
    expect(boot.settings.serviceMode).toBe('self');
    expect((await h.call<{ code: string }>('patron', 'GET', '/floor')).json.code).toBe('profil_kapali');
    // Kurulum kodu yeniden verilse de temizlik yapılmaz (bir kez); uyarı yinelenmez
    const { kurulumuUygula } = await import('../server/sync/kurulum-kodu');
    kurulumuUygula({ sube: { id: 'moda', ad: 'Moda' }, edits: {}, site: false, profil: PERAKENDE_TR } as never, Date.now());
    expect(db.select().from(schema.tables).all()).toHaveLength(8);
    expect(db.select().from(schema.auditLog).all().filter((a) => a.action === 'kurulum.profil')).toHaveLength(1);
  });
});
