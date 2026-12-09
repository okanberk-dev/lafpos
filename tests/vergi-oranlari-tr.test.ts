import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { komutDogrula } from '@shared/kontrol';
import { type Harness, startApp } from './harness';
import { kalem } from './sahte-panel-menu';

/**
 * Türkiye'nin KDV oranı listeleri, profil varsayılanken (KP-6a'nın sabitleyen testi; docs/09-KENYA-PERAKENDE.md KP-6).
 * Oran listeleri tek kaynağa taşınırken her yüzeyin bugünkü listesi, kabul ve ret davranışı ve ret metni bayt bayt aynı
 * kalmalı: kasanın ürün yazma ucu (0, 10, 20), Asil yönetim panelinin menü kalemi (0, 1, 10, 20) ve AsilPOS Uzaktan'ın
 * ürün komutları (0, 10, 20). Ürün ekranının seçenekleri ve sırası e2e/flows.mjs'de (yerel ürün çekmecesi); Z'nin ve
 * fişin KDV dökümü altın dosyalarda (tests/fixtures/para-hesap-tr.golden.json, fis-tr.golden.json).
 */

let h: Harness;
let categoryId: string;

beforeAll(async () => {
  h = await startApp();
  categoryId = h.boot.categories[0]!.id;
});

afterAll(() => h.cleanup());

describe('kasanın ürün yazma ucu (Türkiye)', () => {
  it('0, 10 ve 20 kabul; öteki oranlar 422 ve bugünkü metinle reddedilir (ekleme ve düzenleme)', async () => {
    const ids: string[] = [];
    for (const kdvRate of [0, 10, 20]) {
      const r = await h.call<{ id: string }>('patron', 'POST', '/admin/products', { categoryId, name: `Oran ${kdvRate}`, price: 5000, kdvRate });
      expect([kdvRate, r.status]).toEqual([kdvRate, 200]);
      ids.push(r.json.id);
    }
    for (const kdvRate of [1, 8, 16, 18, -10, 10.5]) {
      const r = await h.call<{ error: string; code: string }>('patron', 'POST', '/admin/products', { categoryId, name: `Ret ${kdvRate}`, price: 5000, kdvRate });
      expect([kdvRate, r.status, r.json.code]).toEqual([kdvRate, 422, 'validation']);
      if (Number.isInteger(kdvRate)) expect(r.json.error).toBe('Geçersiz alan: kdvRate (KDV 0, 10 ya da 20 olmalı)');
    }
    for (const kdvRate of [20, 0, 10]) expect((await h.call('patron', 'PATCH', `/admin/products/${ids[0]}`, { kdvRate })).status).toBe(200);
    for (const kdvRate of [1, 16]) {
      const r = await h.call<{ error: string }>('patron', 'PATCH', `/admin/products/${ids[0]}`, { kdvRate });
      expect([r.status, r.json.error]).toEqual([422, 'Geçersiz alan: kdvRate (KDV 0, 10 ya da 20 olmalı)']);
    }
  });
});

describe('Asil yönetim panelinin menü kalemi (Türkiye)', () => {
  it('0, 1, 10 ve 20 kabul; öteki oranlar kalemi "KDV oranı geçersiz (oran)" nedeniyle atlatır', async () => {
    const { panelMenuOku } = await import('../server/sync/panel-menu');
    const oranlar = [0, 1, 10, 20, 16, 18, 8, 5];
    const r = panelMenuOku(
      { version: 1, sube: 'marina', kaynak: 'karma', isaret: '1.1', complete: true, categories: [{ key: 'pc-14', name: 'Soğuk' }], items: oranlar.map((kdv, i) => kalem(String(400 + i), `Oran ${kdv}`, 5000, { kdv })) },
      'marina',
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.liste.items.map((i) => i.kdv)).toEqual([0, 1, 10, 20]);
    expect(r.liste.atlanan).toEqual([
      { id: '404', ad: 'Oran 16', neden: 'KDV oranı geçersiz (16)' },
      { id: '405', ad: 'Oran 18', neden: 'KDV oranı geçersiz (18)' },
      { id: '406', ad: 'Oran 8', neden: 'KDV oranı geçersiz (8)' },
      { id: '407', ad: 'Oran 5', neden: 'KDV oranı geçersiz (5)' },
    ]);
  });
});

describe('AsilPOS Uzaktan ürün komutları (Türkiye)', () => {
  it('urun.ekle: KDV 0, 10, 20; öteki oranlar "KDV 0, 10 ya da 20 olmalı"', () => {
    const veri = (kdv: unknown) => ({ ad: 'Meyveli Cup', kategori: 'c1', fiyat: 25000, kdv, gruplar: [] });
    for (const kdv of [0, 10, 20]) expect(komutDogrula('urun.ekle', veri(kdv))).toMatchObject({ ok: true, veri: { kdv } });
    for (const kdv of [1, 16, 18, '10', null, undefined]) expect(komutDogrula('urun.ekle', veri(kdv))).toEqual({ ok: false, hata: 'KDV 0, 10 ya da 20 olmalı' });
    // urun.duzenle: tests/kontrol-sozlesme.test.ts (1, 18, '10', null); %16 da aynı metinle
    expect(komutDogrula('urun.duzenle', { id: 'p1', kdv: 16 })).toEqual({ ok: false, hata: 'KDV 0, 10 ya da 20 olmalı' });
  });
});
