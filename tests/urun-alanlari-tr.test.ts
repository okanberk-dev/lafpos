import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { profilEkKapaliMetni } from '@shared/profil-ekranlari';
import { SATIS_BIRIMI_ADLARI, SATIS_BIRIMLERI, satisBirimiAdi } from '@shared/urun-alanlari';
import { type Harness, PINS, startApp } from './harness';

/**
 * Mağaza ürün alanlarının (KP-13) Türkçe metinleri sabit: çeviri sözlüğüne taşınırken (docs/KALANLAR.md, Kenya perakende
 * madde 1) Türkçe kasada hiçbir metin, durum kodu ve kafe yanıtı değişmez. Sunucunun hata gövdelerindeki Türkçe ileti
 * eski istemcilerin ve AsilPOS Uzaktan'ın gösterdiği metindir: bayt bayt aynı kalır. Kafe kasasının hata gövdeleri
 * alan alan aynı (yeni alan eklenmez); mağaza kasasının gövdesinde ileti, durum ve kod aynı
 */

const KE_VERGI = { varsayilan: 'B', kodlar: [{ kod: 'B', oran: 16 }, { kod: 'C', oran: 0 }, { kod: 'A', oran: 0, muaf: true }] };
const PERAKENDE_KE = { v: 1, ulke: 'KE', isTuru: 'perakende', sektor: 'ev_yasam', paraBirimi: 'KES', yerel: 'en-KE', kesir: 0, dil: 'en', vergi: KE_VERGI, ozellikler: ['barkod', 'mobilpara'] } as const;

describe('paylaşılan metinler', () => {
  it('satış birimi adları (Türkçe ve İngilizce) ve bilinmeyen kod', () => {
    expect(SATIS_BIRIMLERI.map((b) => satisBirimiAdi(b))).toEqual(['Adet', 'Çift', 'Takım', 'Paket', 'Metre', 'Kilogram']);
    expect(SATIS_BIRIMLERI.map((b) => satisBirimiAdi(b, 'tr'))).toEqual(['Adet', 'Çift', 'Takım', 'Paket', 'Metre', 'Kilogram']);
    expect(SATIS_BIRIMLERI.map((b) => satisBirimiAdi(b, 'en'))).toEqual(['Piece', 'Pair', 'Set', 'Pack', 'Metre', 'Kilogram']);
    expect(SATIS_BIRIMLERI.map((b) => SATIS_BIRIMI_ADLARI[b].tr)).toEqual(['Adet', 'Çift', 'Takım', 'Paket', 'Metre', 'Kilogram']);
    expect(satisBirimiAdi('litre')).toBe('litre');
    expect(satisBirimiAdi('litre', 'en')).toBe('litre');
  });

  it('kapalı ekin metni', () => {
    expect(profilEkKapaliMetni('magazaUrun')).toBe('Mağaza ürün bilgileri yalnız mağaza şubesinde kullanılır');
  });
});

let h: Harness;
let client: typeof import('../server/db/client');
beforeAll(async () => {
  h = await startApp();
  client = await import('../server/db/client');
}, 60_000);
afterAll(() => h?.cleanup());

const kategori = () => client.db.select().from(client.schema.categories).all().find((c) => !c.extSource)!.id;
const yeni = (govde: Record<string, unknown>) => h.call<Record<string, unknown>>('patron', 'POST', '/admin/products', { categoryId: kategori(), price: 100000, kdvRate: 16, ...govde });
const duzenle = (id: string, govde: Record<string, unknown>) => h.call<Record<string, unknown>>('patron', 'PATCH', `/admin/products/${id}`, govde);
const govdesi = (r: { status: number; json: Record<string, unknown> }) => ({ status: r.status, ...r.json });

describe('kafe kasasında hata gövdeleri alan alan aynı', () => {
  it('mağaza alanı yazılamaz: 403 profil_kapali', async () => {
    expect(govdesi(await yeni({ name: 'Kafe ürünü', kdvRate: 10, sku: 'K-1' }))).toEqual({
      status: 403,
      error: 'Mağaza ürün bilgileri yalnız mağaza şubesinde kullanılır',
      code: 'profil_kapali',
      ek: 'magazaUrun',
    });
  });

  it('alan sınırları kapıdan önce: 422 validation', async () => {
    expect(govdesi(await yeni({ name: 'Kafe ürünü', kdvRate: 10, sku: 'x'.repeat(41) }))).toEqual({ status: 422, error: 'Geçersiz alan: sku (En çok 40 harf olmalı)', code: 'validation' });
    expect(govdesi(await yeni({ name: 'Kafe ürünü', kdvRate: 10, groupCode: 'x'.repeat(41) }))).toEqual({ status: 422, error: 'Geçersiz alan: groupCode (En çok 40 harf olmalı)', code: 'validation' });
    expect(govdesi(await yeni({ name: 'Kafe ürünü', kdvRate: 10, attributes: [{ name: 'Renk', value: 'Bej' }, { name: 'RENK', value: 'Gri' }] }))).toEqual({
      status: 422,
      error: 'Geçersiz alan: attributes (Aynı nitelik adı iki kez yazılamaz)',
      code: 'validation',
    });
  });
});

describe('mağaza kasasında (Kenya, KES) hata iletileri ve durumları aynı', () => {
  let yastik = '';
  let gizli = '';
  beforeAll(async () => {
    const { profilHaber } = await import('../server/sync/panel-profil');
    expect(['uygulandi', 'ayni']).toContain(profilHaber(PERAKENDE_KE));
    for (const [who, pin] of Object.entries(PINS)) await h.login(who, pin);
    const a = await yeni({ name: 'Cotton Pillow', price: 189000, barcode: '6001234500012', sku: 'PIL-WHT-5070', listPrice: 229000 });
    expect(a.status).toBe(200);
    yastik = a.json.id as string;
    const b = await yeni({ name: 'Duvet Cover', barcode: '6001234500029', sku: 'DUV-KING' });
    expect(b.status).toBe(200);
    gizli = b.json.id as string;
  });

  it('barkod ve stok kodu tekil: 409 barcode_taken / sku_taken, sahibi productId', async () => {
    const barkod = await yeni({ name: 'Başka', barcode: '6001234500012' });
    expect(govdesi(barkod)).toMatchObject({ status: 409, code: 'barcode_taken', productId: yastik, error: 'Barkod 6001234500012 Cotton Pillow ürününde kullanılıyor; aynı barkod iki üründe olamaz' });
    const stok = await yeni({ name: 'Başka', sku: 'pil-wht-5070' });
    expect(govdesi(stok)).toMatchObject({ status: 409, code: 'sku_taken', productId: yastik, error: 'Stok kodu PIL-WHT-5070 Cotton Pillow ürününde kullanılıyor; aynı stok kodu iki üründe olamaz' });
    const { eq } = await import('drizzle-orm');
    const P = client.schema.products;
    client.db.update(P).set({ hidden: true }).where(eq(P.id, gizli)).run();
    expect((await yeni({ name: 'Başka', barcode: '6001234500029' })).json.error).toBe('Barkod 6001234500029 Duvet Cover ürününde kullanılıyor (kasada gizli); aynı barkod iki üründe olamaz');
    client.db.update(P).set({ hidden: false, extRemovedAt: Date.now() }).where(eq(P.id, gizli)).run();
    expect((await yeni({ name: 'Başka', sku: 'DUV-KING' })).json.error).toBe('Stok kodu DUV-KING Duvet Cover ürününde kullanılıyor (şubenin menüsünden kaldırılmış); aynı stok kodu iki üründe olamaz');
    client.db.update(P).set({ extRemovedAt: null }).where(eq(P.id, gizli)).run();
  });

  it('liste fiyatı: 422 list_price_below_price ve 400 tam_birim', async () => {
    expect(govdesi(await duzenle(yastik, { listPrice: 150000 }))).toMatchObject({
      status: 422,
      code: 'list_price_below_price',
      error: 'Liste fiyatı (KES\u00a01,500) satış fiyatından (KES\u00a01,890) küçük olamaz: liste fiyatını yükseltin ya da boşaltın (eşitse indirim gösterilmez)',
    });
    expect(govdesi(await yeni({ name: 'Havlu', price: 120000, listPrice: 100000 }))).toMatchObject({
      status: 422,
      code: 'list_price_below_price',
      error: 'Liste fiyatı (KES\u00a01,000) satış fiyatından (KES\u00a01,200) küçük olamaz: liste fiyatını yükseltin ya da boşaltın (eşitse indirim gösterilmez)',
    });
    expect(govdesi(await duzenle(yastik, { listPrice: 229050 }))).toMatchObject({ status: 400, code: 'tam_birim', error: 'Liste fiyatı tam şilin olmalı (ör. KES\u00a05,260)' });
  });

  it('doğrulama: 422 validation, iletisi aynı', async () => {
    expect(govdesi(await duzenle(yastik, { saleUnit: 'galon' }))).toMatchObject({
      status: 422,
      code: 'validation',
      error: 'Geçersiz alan: saleUnit (bilinmeyen satış birimi “galon”; adet, cift, takim, paket, metre, kg olmalı)',
    });
    expect(govdesi(await duzenle(yastik, { sku: 'x'.repeat(41) }))).toMatchObject({ status: 422, code: 'validation', error: 'Geçersiz alan: sku (En çok 40 harf olmalı)' });
    expect(govdesi(await duzenle(yastik, { groupCode: 'x'.repeat(41) }))).toMatchObject({ status: 422, code: 'validation', error: 'Geçersiz alan: groupCode (En çok 40 harf olmalı)' });
    expect(govdesi(await duzenle(yastik, { attributes: [{ name: 'Size', value: 'S' }, { name: 'SIZE', value: 'M' }] }))).toMatchObject({
      status: 422,
      code: 'validation',
      error: 'Geçersiz alan: attributes (Aynı nitelik adı iki kez yazılamaz)',
    });
  });
});
