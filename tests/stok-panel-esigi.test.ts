import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { en, etkinDiliKur, tr } from '@shared/dil';
import { paraAyarla } from '@shared/money';
import { PANEL_ESIK_EN_COK, panelEsigi, STOK_ESIK_VARSAYILAN } from '@shared/stok-listesi';
import type { StokListesiDTO } from '@shared/types';
import { vergiAyarla } from '@shared/vergi';
import { type Harness, PINS, startApp } from './harness';

/**
 * Yönetim › Stok › Az kalan, panelden gelen ürün eşiğiyle (`products.low_stock_limit`; docs/03-ENTEGRASYON.md §4e
 * "Mağaza kalemi" `azEsigi`): eşiği olan ürün onunla, olmayan ekranın sınırıyla süzülür; 0 hiç az kalan sayılmaz; biten ve
 * eksi aynı. Hiçbir üründe eşik yokken (eski panel) yanıt ve dosya adı eskisi gibi. Eşiğin menüden okunması
 * tests/panel-magaza-alanlari.test.ts'te
 */
const KE_VERGI = { varsayilan: 'B', kodlar: [{ kod: 'B', oran: 16 }, { kod: 'C', oran: 0 }, { kod: 'A', oran: 0, muaf: true }] };
const KE = { v: 1, ulke: 'KE', isTuru: 'perakende', sektor: 'ev_yasam', paraBirimi: 'KES', yerel: 'en-KE', kesir: 0, dil: 'en', vergi: KE_VERGI, ozellikler: ['barkod', 'stok'] };
const DEPO = 7;

let h: Harness;
let client: typeof import('../server/db/client');

beforeAll(async () => {
  h = await startApp();
  client = await import('../server/db/client');
  const { profilHaber } = await import('../server/sync/panel-profil');
  expect(profilHaber(KE)).toBe('uygulandi');
  for (const [who, pin] of Object.entries(PINS)) await h.login(who, pin);
  client.db.insert(client.schema.stockLocations).values({ id: DEPO, name: 'Back store', code: 'BACK', updatedAt: 1 }).run();
}, 60_000);
afterAll(() => {
  paraAyarla(null);
  vergiAyarla(null);
  etkinDiliKur('tr');
  h?.cleanup();
});

/** Ürün, bakiyesi ve panelden gelen eşiği (`esik` verilmezse alan gelmemiş); `depo`: bakiyenin iç depodaki payı */
function urun(name: string, qty: number, esik?: number, depo?: number) {
  const { db, schema } = client;
  const id = `esik-${name}`;
  const categoryId = db.select().from(schema.categories).all().find((c) => !c.extSource)!.id;
  db.insert(schema.products).values({ id, categoryId, name, price: 10_000, kdvRate: 16, lowStockLimit: esik ?? null }).run();
  db.insert(schema.stockBalances).values({ productId: id, qty, updatedAt: 1 }).run();
  if (depo !== undefined) db.insert(schema.stockLocationBalances).values({ productId: id, locationId: DEPO, qty: depo, updatedAt: 1 }).run();
}
const liste = (q: string) => h.ok<StokListesiDTO>('mudur', 'GET', `/stock?${q}`);
const adlar = async (q: string) => (await liste(q)).satirlar.map((s) => s.name);
const dosya = async (q: string) => {
  const r = await h.call<string>('mudur', 'GET', `/stock/export.csv?${q}`);
  const satirlar = r.json.replace(/^\uFEFF/, '').trim().split('\r\n').slice(1);
  return { ad: r.headers.get('content-disposition')!, urunler: satirlar.map((s) => s.split(',')[0]) };
};

beforeEach(() => {
  const { db, schema } = client;
  db.delete(schema.stockLocationBalances).run();
  db.delete(schema.stockBalances).run();
  db.delete(schema.productOptionGroups).run();
  db.delete(schema.products).run();
});

describe('az kalan süzgeci', () => {
  it('ürünün eşiği: altında ve eşitken az kalan, üstünde değil; 0 ise hiç; eşiği olmayan ekranın sınırıyla', async () => {
    urun('Below', 9, 10);
    urun('Equal', 10, 10);
    urun('Above', 11, 10);
    urun('Never', 1, 0);
    urun('Tight', 3, 2);
    urun('Wide', 9999, 9999);
    urun('Plain low', 3);
    urun('Plain enough', 4);
    const r = await liste('durum=az');
    expect(r.satirlar.map((s) => s.name)).toEqual(['Below', 'Equal', 'Plain low', 'Wide']);
    expect([r.toplam, r.panelEsigi]).toEqual([4, true]);
    // Ekranın sınırı yalnız eşiği olmayan ürüne bakar
    expect(await adlar('durum=az&esik=4')).toEqual(['Below', 'Equal', 'Plain enough', 'Plain low', 'Wide']);
    expect(await adlar('durum=az&esik=1')).toEqual(['Below', 'Equal', 'Wide']);
    expect(await adlar('durum=az&esik=999&q=never')).toEqual([]);
  });

  it('biten ve eksi eşiğe bakmaz; sıfır ve eksi adet az kalan değildir', async () => {
    urun('Empty', 0, 10);
    urun('Empty zero', 0, 0);
    urun('Minus', -2, 10);
    expect(await adlar('durum=az')).toEqual([]);
    expect(await adlar('durum=biten')).toEqual(['Empty', 'Empty zero']);
    expect(await adlar('durum=eksi')).toEqual(['Minus']);
    for (const q of ['', 'durum=biten', 'durum=eksi']) expect(await liste(q), q).not.toHaveProperty('panelEsigi');
  });

  it('yer seçiliyken aynı kural o yerin adedine bakar', async () => {
    urun('Split', 20, 5, 16);
    urun('Never', 4, 0, 2);
    urun('Plain', 12, undefined, 2);
    expect(await adlar('durum=az')).toEqual([]);
    expect(await adlar('durum=az&depo=magaza')).toEqual(['Split']);
    expect(await adlar(`durum=az&depo=${DEPO}`)).toEqual(['Plain']);
    expect((await liste(`durum=az&depo=${DEPO}`)).panelEsigi).toBe(true);
  });

  it('CSV listenin aynısı; adında tek bir sınır yazmaz', async () => {
    urun('Below', 9, 10);
    urun('Never', 1, 0);
    urun('Plain low', 3);
    const r = await dosya('durum=az&esik=3');
    expect(r.urunler).toEqual(['Below', 'Plain low']);
    expect(r.ad).toMatch(/"asilpos-stock-low-stock-\d{4}-\d{2}-\d{2}\.csv"/);
  });
});

describe('eski panel (hiçbir üründe eşik yok)', () => {
  it('liste, yanıtın alanları ve dosya adı eskisi gibi', async () => {
    urun('Plain enough', 4);
    urun('Plain low', 3);
    const r = await liste('durum=az');
    expect(r.satirlar.map((s) => s.name)).toEqual(['Plain low']);
    expect(Object.keys(r)).toEqual(['satirlar', 'toplam', 'tam', 'sayfa', 'sayfaBoyu']);
    expect(Object.keys(await liste('durum=az&depo=magaza'))).toEqual(['satirlar', 'toplam', 'tam', 'sayfa', 'sayfaBoyu']);
    expect((await dosya('durum=az')).ad).toContain(`asilpos-stock-low-stock-${STOK_ESIK_VARSAYILAN}-`);
  });
});

describe('sınırlar ve metinler (saf)', () => {
  it('panelin eşiği: 0 … 9999 tam sayı, gerisi yok sayılır', () => {
    for (const v of [0, 1, 999, PANEL_ESIK_EN_COK]) expect(panelEsigi(v)).toBe(v);
    for (const v of [-1, 10_000, 1.5, NaN, '3', '', null, undefined, true, [3], {}]) expect(panelEsigi(v), String(v)).toBeNull();
  });

  it('ekranın cümlesi iki dilde; İngilizcesinde Türkçe harf yok', () => {
    for (const k of ['stok.esikPanel', 'stok.durumBosPanel'] as const) {
      expect(tr[k]).toBeTruthy();
      expect(en[k]).toBeTruthy();
      expect(en[k]).not.toMatch(/[çğıöşüÇĞİÖŞÜ₺]/);
    }
  });

  it('sınırın altındaki cümle eşiğin iki yerini de söyler: ürün ve mağazanın tamamı', () => {
    // Mağazanın eşiği seçiliyse panel onu her ürünle gönderir: yalnız ürünü anan cümle, ekrandaki sayının neden etkisiz
    // kaldığını açıklamaz
    expect(tr['stok.esikPanel']).toMatch(/ürüne ya da mağazaya/);
    expect(en['stok.esikPanel']).toMatch(/for a product or for the whole store/);
  });
});
