import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { BootstrapDTO } from '@shared/types';
import { type Harness, startApp } from './harness';

/**
 * Kafe olarak kurulmuş kasaya gerçek kullanımdan önce mağaza profili gelince kafeden kalanlar (KP-12; inceleme bulgusu):
 * kafe iken açılmış happy hour ve yazılmış günlük porsiyon sayacı ile ürün ve kategori istasyonu kayıtta kalır ama mağazada
 * uygulanmaz. Happy hour fiyata binmez, porsiyon satışta sayılmaz (ürün tükenmez), açılış verisinde ikisi de yok; Yönetim ›
 * Ürünler formunun gizli alanları kayıtlı değeriyle gelirse kayıt yine yazılır (ad ve fiyat değişir), farklı değer 403
 * `profil_kapali`. Kurulum uyarısı ikisini sayar. Kafe iken kasada gizlenmiş ürün (sitede durabilir) mağazada satılmaz:
 * kalem eklemede 409 `gizli_urun`
 */

const PERAKENDE_TR = { v: 1, ulke: 'TR', isTuru: 'perakende', sektor: 'ev_yasam', paraBirimi: 'TRY', yerel: 'tr-TR', kesir: 2, dil: 'tr', ozellikler: ['barkod'] };

let h: Harness;
let urunId = '';
let porsiyonluId = '';
let gizliId = '';
let kategoriId = '';
let istasyonId = '';

beforeAll(async () => {
  h = await startApp();
}, 60_000);
afterAll(() => h?.cleanup());

describe('kafeden kalan happy hour, porsiyon ve istasyon mağazada uygulanmaz', () => {
  it('kafe iken: yüzde 50 happy hour, porsiyonlu ürün, istasyonlu kategori ve ürün', async () => {
    istasyonId = h.boot.stations[0]!.id;
    kategoriId = (await h.ok<{ id: string }>('patron', 'POST', '/admin/categories', { name: 'Ev', stationId: istasyonId })).id;
    urunId = (await h.ok<{ id: string }>('patron', 'POST', '/admin/products', { categoryId: kategoriId, name: 'Havlu', price: 21_500, kdvRate: 20, stationId: istasyonId })).id;
    porsiyonluId = (await h.ok<{ id: string }>('patron', 'POST', '/admin/products', { categoryId: kategoriId, name: 'Bardak', price: 5_000, kdvRate: 20, portionsLeft: 1 })).id;
    await h.ok('patron', 'POST', '/admin/happy-hours', { name: 'Gün boyu', days: [1, 2, 3, 4, 5, 6, 7], start: '00:00', end: '23:59', percent: 50, productIds: [urunId], active: true });
    const boot = await h.acilis<BootstrapDTO>('kasa');
    expect(boot.happyHours).toHaveLength(1);
    expect(boot.products.find((p) => p.id === porsiyonluId)?.portionsLeft).toBe(1);
  });

  it('kafe iken: kasada gizli ürün (sitede durur)', async () => {
    gizliId = (await h.ok<{ id: string }>('patron', 'POST', '/admin/products', { categoryId: kategoriId, name: 'Peçete', price: 1_500, kdvRate: 20, hidden: true })).id;
  });

  it('mağaza profili gelir (gün kapalı, satış yok); uyarı happy hour ve porsiyonu sayar', async () => {
    const { profilYanittanHaber } = await import('../server/sync/panel-profil');
    expect(profilYanittanHaber({ ok: true, profil: PERAKENDE_TR })).toBe('uygulandi');
    const { db, schema } = await import('../server/db/client');
    const uyari = db.select().from(schema.auditLog).all().filter((a) => a.action === 'kurulum.profil');
    expect(uyari).toHaveLength(1);
    expect(uyari[0]!.message).toContain('Kafeden kalanlar mağazada uygulanmaz, kayıtları yerinde: 1 etkin happy hour fiyata binmez, 1 üründeki porsiyon sayacı satışta sayılmaz');
    // Kayıtlar yerinde
    expect(db.select().from(schema.happyHours).all().filter((x) => x.active)).toHaveLength(1);
    const boot = await h.acilis<BootstrapDTO>('kasa');
    expect(boot.happyHours).toEqual([]);
    expect(boot.products.find((p) => p.id === porsiyonluId)?.portionsLeft).toBeNull();
    expect((await h.call<{ code: string }>('patron', 'GET', '/admin/happy-hours')).json.code).toBe('profil_kapali');
  });

  it('satış: happy hour fiyata binmez, porsiyon sayılmaz (ürün tükenmez)', async () => {
    await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
    const o = await h.ok<{ id: string }>('kasa', 'POST', '/orders', { type: 'tezgah' });
    const r = await h.ok<{ total: number; items: { productId: string; unitPrice: number; happyHour: boolean }[] }>('kasa', 'POST', `/orders/${o.id}/items`, {
      items: [
        { productId: urunId, qty: 1 },
        { productId: porsiyonluId, qty: 2 },
      ],
    });
    expect(r.total).toBe(21_500 + 2 * 5_000);
    expect(r.items.some((i) => i.happyHour)).toBe(false);
    const { db, schema } = await import('../server/db/client');
    const { eq } = await import('drizzle-orm');
    const p = db.select().from(schema.products).where(eq(schema.products.id, porsiyonluId)).get()!;
    expect([p.portionsLeft, p.active, p.soldOutBy]).toEqual([1, true, null]);
  });

  it('kafe iken gizlenen ürün mağazada satılmaz: 409 gizli_urun, kalem yazılmaz; gizleme kalkınca satılır', async () => {
    const o = await h.ok<{ id: string }>('kasa', 'POST', '/orders', { type: 'tezgah' });
    const r = await h.call<{ code: string; urun: string }>('kasa', 'POST', `/orders/${o.id}/items`, { items: [{ productId: gizliId, qty: 1 }] });
    expect([r.status, r.json.code, r.json.urun]).toEqual([409, 'gizli_urun', 'Peçete']);
    const { db, schema } = await import('../server/db/client');
    const { eq } = await import('drizzle-orm');
    expect(db.select().from(schema.orderItems).where(eq(schema.orderItems.orderId, o.id)).all()).toEqual([]);
    await h.ok('patron', 'PATCH', `/admin/products/${gizliId}`, { hidden: false });
    const d = await h.ok<{ total: number }>('kasa', 'POST', `/orders/${o.id}/items`, { items: [{ productId: gizliId, qty: 1 }] });
    expect(d.total).toBe(1_500);
  });

  it('Ürünler formu: gizli alanın kayıtlı değeri kaydı engellemez; farklı değer 403; boşaltmak serbest', async () => {
    // Eski form (ya da Uzaktan) porsiyonu ve istasyonu kayıtlı değeriyle gönderir: ad ve fiyat yazılır, ikisi yerinde
    await h.ok('patron', 'PATCH', `/admin/products/${porsiyonluId}`, { name: 'Bardak 2', price: 5_500, portionsLeft: 1, stationId: null });
    await h.ok('patron', 'PATCH', `/admin/products/${urunId}`, { name: 'Havlu 2', stationId: istasyonId });
    const { db, schema } = await import('../server/db/client');
    const { eq } = await import('drizzle-orm');
    const urun = (id: string) => db.select().from(schema.products).where(eq(schema.products.id, id)).get()!;
    expect([urun(porsiyonluId).name, urun(porsiyonluId).price, urun(porsiyonluId).portionsLeft]).toEqual(['Bardak 2', 5_500, 1]);
    expect([urun(urunId).name, urun(urunId).stationId]).toEqual(['Havlu 2', istasyonId]);
    // Farklı dolu değer reddedilir, hiçbir şey yazılmaz
    for (const [id, govde, kapi] of [
      [porsiyonluId, { name: 'X', portionsLeft: 5 }, 'porsiyon'],
      [urunId, { name: 'X', stationId: h.boot.stations[1]!.id }, 'mutfak'],
    ] as const) {
      const r = await h.call<{ code: string; kapi: string }>('patron', 'PATCH', `/admin/products/${id}`, govde);
      expect([r.status, r.json.code, r.json.kapi]).toEqual([403, 'profil_kapali', kapi]);
      expect(urun(id).name).not.toBe('X');
    }
    // Yeni üründe dolu porsiyon ve istasyon 403; boş istasyon serbest
    expect((await h.call<{ code: string }>('patron', 'POST', '/admin/products', { categoryId: kategoriId, name: 'Y', price: 100, kdvRate: 20, portionsLeft: 3 })).json.code).toBe('profil_kapali');
    expect((await h.call<{ code: string }>('patron', 'POST', '/admin/products', { categoryId: kategoriId, name: 'Y', price: 100, kdvRate: 20, stationId: istasyonId })).json.code).toBe('profil_kapali');
    await h.ok('patron', 'POST', '/admin/products', { categoryId: kategoriId, name: 'Y', price: 100, kdvRate: 20, stationId: null, portionsLeft: null });
    // Boşaltmak serbest: kafeden kalan sayaç kaldırılabilir
    await h.ok('patron', 'PATCH', `/admin/products/${porsiyonluId}`, { portionsLeft: null });
    expect(urun(porsiyonluId).portionsLeft).toBeNull();
  });

  it('kategori istasyonu: kayıtlı değer serbest, farklısı 403; yeni kategoride dolu istasyon 403', async () => {
    await h.ok('patron', 'PATCH', `/admin/categories/${kategoriId}`, { name: 'Ev tekstili', stationId: istasyonId });
    const r = await h.call<{ code: string }>('patron', 'PATCH', `/admin/categories/${kategoriId}`, { stationId: h.boot.stations[1]!.id });
    expect([r.status, r.json.code]).toEqual([403, 'profil_kapali']);
    expect((await h.call<{ code: string }>('patron', 'POST', '/admin/categories', { name: 'Banyo', stationId: istasyonId })).json.code).toBe('profil_kapali');
    await h.ok('patron', 'POST', '/admin/categories', { name: 'Banyo' });
    await h.ok('patron', 'PATCH', `/admin/categories/${kategoriId}`, { stationId: null });
  });

  it('Seçenekleri sor ayarı mağazada gizli: farklı değer 403, kayıtlı değer yerinde', async () => {
    const { getLocalSettings } = await import('../server/lib/settings');
    const once = getLocalSettings().askOptions;
    const r = await h.call<{ code: string }>('patron', 'PUT', '/admin/settings', { askOptions: once === 'hep' ? 'zorunlu' : 'hep' });
    expect([r.status, r.json.code]).toEqual([403, 'profil_kapali']);
    await h.ok('patron', 'PUT', '/admin/settings', { askOptions: once });
    expect(getLocalSettings().askOptions).toBe(once);
  });
});

describe('Türkiye’ye özel metinler (saf)', () => {
  it('SSS: mağazada ve yurt dışında hiçbir yanıt yemek kartını anmaz; Türkiye kafesinde gün sonu anar', async () => {
    const { faqFor } = await import('../src/lib/faq');
    const ctx = (profil: unknown) => ({ can: () => true, tips: true, bar: true, profil: profil as never });
    expect(faqFor(ctx(null)).find((f) => f.id === 'gun-sonu')!.answer).toContain('yemek kartı toplamlarını');
    for (const p of [PERAKENDE_TR, { ...PERAKENDE_TR, ulke: 'KE', paraBirimi: 'KES', yerel: 'en-KE', kesir: 0, dil: 'en' }]) {
      const yemek = faqFor(ctx(p)).filter((f) => /yemek kart/i.test(f.answer));
      expect(yemek.map((f) => f.id)).toEqual([]);
    }
  });
});
