import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { OrderDTO } from '@shared/types';
import { type Harness, startApp } from './harness';

/**
 * Karşılama sihirbazı (server/services/kurulum.ts): adımların durumu veritabanından; gizlenir; yetki. Fiş adımı deneme
 * fişiyle de, yazarkasa adımı Token kablolu kurulu ve çalışırken de tamamlanır (28 Kasım 2026)
 */
let h: Harness;
beforeAll(async () => {
  h = await startApp();
});
afterAll(() => h.cleanup());

type Steps = { steps: { key: string; title: string; detail: string; done: boolean; to: string }[]; hidden: boolean };
const step = async (key: string) => (await h.ok<Steps>('patron', 'GET', '/admin/kurulum')).steps.find((s) => s.key === key)!;
const state = async () => Object.fromEntries((await h.ok<Steps>('patron', 'GET', '/admin/kurulum')).steps.map((s) => [s.key, s.done]));

describe('karşılama sihirbazı', () => {
  it('yeni kurulum: deneme satışı ve gerçek kullanım yapılmadı; sıra ve bağlantılar', async () => {
    const r = await h.ok<Steps>('patron', 'GET', '/admin/kurulum');
    expect(r.steps.map((s) => s.key)).toEqual(['menu', 'masa', 'personel', 'fis', 'pavo', 'deneme', 'gercek']);
    expect(r.steps.every((s) => s.to.startsWith('/'))).toBe(true);
    const s = await state();
    expect(s.deneme).toBe(false);
    expect(s.masa).toBe(true);
    expect((await h.call('garson', 'GET', '/admin/kurulum')).status).toBe(403);
  });

  it('deneme fişi basılınca (Ayarlar ve yedek ya da Kurulumu yap) Fiş adımı tamamlanır', async () => {
    expect(await step('fis')).toMatchObject({ done: false });
    await h.ok('patron', 'POST', '/admin/yazici/deneme', { how: 'browser' });
    expect(await step('fis')).toMatchObject({ done: true, detail: 'Deneme fişi yazdırıldı' });
  });

  it('satış yapılınca ve hesap yazdırılınca ilgili adımlar tamamlanır', async () => {
    await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
    let o = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah' });
    o = await h.ok<OrderDTO>('kasa', 'POST', `/orders/${o.id}/items`, { items: [{ productId: h.boot.products.find((p) => p.name === 'Latte')!.id, qty: 1 }] });
    await h.ok('kasa', 'POST', `/orders/${o.id}/bill`);
    await h.ok('kasa', 'POST', `/orders/${o.id}/payments`, { methodId: h.boot.paymentMethods.find((m) => m.name === 'Nakit')!.id, amount: o.total });
    const s = await state();
    expect(s.deneme).toBe(true);
    expect(s.fis).toBe(true);
    expect((await step('fis')).detail).toBe('Hesap yazdırıldı');
  });

  it('yazarkasa adımı Token kablolu kurulu ve çalışırken de tamamlanır: cihaz bağlı ya da son Kurulumu yap tamam', async () => {
    const { setSyncState } = await import('../server/lib/settings');
    const { kablo } = await import('../server/okc/token-kablo');
    await h.ok('patron', 'PUT', '/okc/settings', { provider: 'tokenkablo' });
    expect(await step('pavo')).toMatchObject({ title: 'Yazarkasa', done: false, detail: 'Yazarkasa POS › Kurulumu yap', to: '/yonetim/yazarkasa' });
    // Kablo takılı, cihaz bağlı
    const was = kablo.state;
    kablo.state = { ...was, phase: 'bagli', model: '300TR', fiscalId: 'AT00012345' };
    try {
      expect(await step('pavo')).toMatchObject({ done: true, detail: 'Token kablolu kuruldu · 300TR' });
    } finally {
      kablo.state = was;
    }
    // Kablo çıkınca: son "Kurulumu yap" tamamlandıysa adım geri düşmez; yarım kaldıysa düşer
    const run = { device: 'tokenkablo', running: false, ok: false, startedAt: 1, finishedAt: 2, steps: [] };
    setSyncState('tokenkablo.kurulum', run);
    expect((await step('pavo')).done).toBe(false);
    setSyncState('tokenkablo.kurulum', { ...run, ok: true });
    expect(await step('pavo')).toMatchObject({ done: true, detail: 'Token kablolu kuruldu' });
    // Başka cihaz seçilince Token kurulumu sayılmaz; Pavo eşleşmeden tamamlanmaz; Kapalı'da geçilir (bugünkü gibi)
    await h.ok('patron', 'PUT', '/okc/settings', { provider: 'pavo' });
    expect(await step('pavo')).toMatchObject({ done: false, detail: 'Yazarkasa POS › Pavo › Eşleştir' });
    await h.ok('patron', 'PUT', '/okc/settings', { provider: 'kapali' });
    expect(await step('pavo')).toMatchObject({ done: true, detail: 'Kullanılmıyor' });
  });

  it('gizlenince kart kaybolur, yeniden açılır', async () => {
    expect((await h.ok<Steps>('patron', 'PUT', '/admin/kurulum', { hidden: true })).hidden).toBe(true);
    expect((await h.ok<Steps>('patron', 'PUT', '/admin/kurulum', { hidden: false })).hidden).toBe(false);
  });
});
