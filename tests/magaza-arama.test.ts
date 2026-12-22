import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ProductDTO } from '@shared/types';
import { aramaParcalari, magazaEslesir, magazaEsanlamlari, tekil } from '@shared/magaza-arama';
import { VARSAYILAN_PROFIL } from '@shared/profil';
import { fold, similarTokens, variants } from '@shared/urun-arama';
import { MAGAZA_PROFILI } from '../scripts/olcum/katalog';
import { type Harness, PINS, startApp } from './harness';

/**
 * Mağaza aramasının eşanlamlıları (shared/magaza-arama.ts): İngilizce yazan kasiyer Türkçe adlı ve Türkçe renkli ürünü bulur.
 * Tablo yalnız aramaya yardım eder (yanıttaki ad ve nitelik aynen); Türkçe mağazada ve kafede hiç çalışmaz
 */

const satir = (name: string, renk = '', kategori = '') => ({
  icerik: fold(`${name} ${renk}`),
  sozcukler: similarTokens(fold(name)),
  nitelikler: similarTokens(fold(renk)),
  kategori: similarTokens(fold(kategori)),
});
const bulur = (q: string, name: string, renk = '') => magazaEslesir(aramaParcalari(q), satir(name, renk), false);

describe('eşanlamlı eşleşmesi', () => {
  it('ürün türü: İngilizce sözcük ve ifade, tekil ve çoğul, Türkçe ekler ve yumuşama', () => {
    for (const [q, ad] of [
      ['towel', 'Deneme Yüz Havlusu'],
      ['Towels', 'Deneme Havlu 50x90'],
      ['duvet cover', 'Deneme Nevresim Takımı'],
      ['duvet covers', 'Deneme Nevresim Takımı'],
      ['pillowcase', 'Deneme Yastık Kılıfı'],
      ['bed sheets', 'Deneme Çarşaf'],
      ['plate', 'Deneme Yemek Tabağı'],
      ['plates', 'Deneme Tabak'],
      ['mug', 'Deneme Kupa'],
      ['glasses', 'Deneme Su Bardağı'],
      ['knives', 'Deneme Bıçak'],
      ['tea cup', 'Deneme Çay Fincanı'],
      ['candle', 'Deneme Kokulu Mum'],
      ['bath mat', 'Deneme Banyo Paspası'],
      ['cutting board', 'Deneme Kesme Tahtası'],
      ['6 piece set', 'Deneme 6 Parça Tabak Takımı'],
    ] as const) expect(bulur(q, ad), `${q} → ${ad}`).toBe(true);
  });

  it('renk: adda ve nitelikte; tür ile birlikte her sözcük tutmalı, sıra önemsiz', () => {
    for (const [q, renk] of [['blue', 'Mavi'], ['orange', 'Turuncu'], ['cream', 'Krem'], ['green', 'Yeşil'], ['navy blue', 'Lacivert'], ['grey', 'Gri'], ['light blue', 'Açık Mavi']] as const) {
      expect(bulur(q, 'Deneme Kupa', renk), q).toBe(true);
    }
    expect(bulur('blue mug', 'Deneme Kupa', 'Mavi')).toBe(true);
    expect(bulur('mug, blue', 'Deneme Kupa', 'Mavi')).toBe(true);
    expect(bulur('blue mug', 'Deneme Kupa', 'Sarı')).toBe(false);
    expect(bulur('blue mug', 'Deneme Tabak', 'Mavi')).toBe(false);
    expect(bulur('cover for sofa', 'Deneme Koltuk Örtüsü')).toBe(true);
    // Ad (dosyadaki koleksiyon adı) ile İngilizce tür birlikte
    expect(bulur('deneme towel', 'Deneme Havlu')).toBe(true);
  });

  it('gürültü yok: kısa kök yalnız aynen, tür sözcüğü nitelikte aranmaz, rakam barkodun içinde aranmaz', () => {
    expect(bulur('grey', 'Grill Izgara')).toBe(false);
    expect(bulur('purple', 'Morina Tabak')).toBe(false);
    expect(bulur('coffee', 'Deneme Kemer', 'Kahverengi')).toBe(false);
    expect(bulur('hand towel', 'Elma Desenli Havlu')).toBe(false);
    expect(bulur('blue bag', 'Deneme Tabağı', 'Mavi')).toBe(false);
    expect(magazaEslesir(aramaParcalari('6 mugs'), { ...satir('Deneme Kupa'), icerik: 'deneme kupa 6161000000017' }, false)).toBe(false);
    expect(bulur('sofa', 'Deneme Havlu')).toBe(false);
    expect(magazaEslesir(aramaParcalari('  '), satir('Deneme Havlu'), true)).toBe(false);
  });

  it('kategori yolu yalnız istenince, sözcük başında', () => {
    const u = satir('Deneme Pike', 'Bej', 'Bedroom > Bed Linen > Bedspreads');
    expect(magazaEslesir(aramaParcalari('bedroom'), u, false)).toBe(false);
    expect(magazaEslesir(aramaParcalari('bedroom'), u, true)).toBe(true);
    expect(magazaEslesir(aramaParcalari('beige bed linen'), u, true)).toBe(true);
    expect(magazaEslesir(aramaParcalari('spread'), u, true)).toBe(false);
  });

  it('tekil', () => {
    expect(['towels', 'glasses', 'glass', 'dishes', 'boxes', 'vases', 'pillowcases', 'pcs', 'mug'].map(tekil)).toEqual(['towel', 'glass', 'glass', 'dish', 'box', 'vase', 'pillowcase', 'pc', 'mug']);
  });

  it('yalnız dili Türkçe olmayan mağazada; kafenin sözlüğüne sözcük eklenmedi', () => {
    expect(magazaEsanlamlari(MAGAZA_PROFILI)).toBe(true);
    expect(magazaEsanlamlari({ isTuru: 'perakende', dil: 'tr' })).toBe(false);
    expect(magazaEsanlamlari(VARSAYILAN_PROFIL)).toBe(false);
    expect(magazaEsanlamlari({ isTuru: 'kafe', dil: 'en' })).toBe(false);
    for (const q of ['towel', 'plate', 'mug', 'blue', 'orange', 'havlu', 'mavi']) expect(variants(q), q).toEqual([q]);
  });
});

describe('sunucuda arama (GET /urunler/ara)', () => {
  type Ara = { products: ProductDTO[]; more: boolean; similarFrom: number };
  let h: Harness;
  const ara = (q: string) => h.ok<Ara>('kasa', 'GET', `/urunler/ara?q=${encodeURIComponent(q)}`);
  const adlar = async (q: string) => (await ara(q)).products.map((p) => p.name);
  const profil = async (p: unknown) => {
    const { profilHaber } = await import('../server/sync/panel-profil');
    expect(profilHaber(p)).toBe('uygulandi');
    for (const [who, pin] of Object.entries(PINS)) await h.login(who, pin).catch(() => undefined);
  };

  beforeAll(async () => {
    h = await startApp();
    await profil(MAGAZA_PROFILI);
    const { db, schema } = await import('../server/db/client');
    db.insert(schema.categories).values([
      { id: 'kat-banyo', name: 'Bathroom > Towels', extSource: 'panel', extKey: 'kat-banyo' },
      { id: 'kat-sofra', name: 'Tableware > Drinkware' },
    ]).run();
    const urun = (categoryId: string, name: string, renk: string, sku: string) =>
      h.ok('patron', 'POST', '/admin/products', { categoryId, name, sku, price: 100000, kdvRate: 16, attributes: [{ name: 'Colour', value: renk }] });
    await urun('kat-banyo', 'Deneme Yüz Havlusu', 'Mavi', 'DH-1');
    await urun('kat-banyo', 'Deneme Yüz Havlusu', 'Turuncu', 'DH-2');
    await urun('kat-banyo', 'Deneme Kese', 'Krem', 'DK-1');
    await urun('kat-sofra', 'Deneme Kupa', 'Mavi', 'DU-1');
    await urun('kat-sofra', 'Towel ring', 'Silver', 'TR-1');
  });
  afterAll(() => h.cleanup());

  it('İngilizce sorgu Türkçe adı ve rengi bulur; kesin sonuç önde, eşanlamlılar benzer olarak; ad ve renk aynen', async () => {
    const r = await ara('towel');
    expect(r.products.map((p) => p.name)).toEqual(['Towel ring', 'Deneme Yüz Havlusu', 'Deneme Yüz Havlusu', 'Deneme Kese']);
    // Enter yalnız kesin sonucu ekler: eşanlamlı ve kategori sonuçları benzer
    expect(r.similarFrom).toBe(1);
    expect(r.products[1]!.attributes).toEqual([{ name: 'Colour', value: 'Mavi' }]);
    expect(JSON.stringify(r)).not.toMatch(/nitelikler|sozcukler|kategori"/);
    expect((await ara('blue')).products.map((p) => p.sku).sort()).toEqual(['DH-1', 'DU-1']);
    expect((await ara('orange')).products.map((p) => p.sku)).toEqual(['DH-2']);
    expect((await ara('blue face towels')).products.map((p) => p.sku)).toEqual(['DH-1']);
    expect((await ara('blue mug')).products.map((p) => p.sku)).toEqual(['DU-1']);
    // Kategori yolu (İngilizce)
    expect(await adlar('drinkware')).toEqual(['Deneme Kupa', 'Towel ring']);
  });

  it('İngilizce sözcük Türkçe sözcüğün ortasına denk gelirse aranan ürün önde ("bag" → kese ve çanta, sonra "Tabağı")', async () => {
    await h.ok('patron', 'POST', '/admin/products', { categoryId: 'kat-sofra', name: 'Deneme Yemek Tabağı', sku: 'DT-1', price: 100000, kdvRate: 16 });
    await h.ok('patron', 'POST', '/admin/products', { categoryId: 'kat-banyo', name: 'Deneme Plaj Çantası', sku: 'DC-1', price: 100000, kdvRate: 16 });
    // Örnek menünün "Balkabağı"sı da sözcüğün ortasında taşır (stok kodu yok): o da çantadan sonra
    const r = await ara('bag');
    expect(r.products.slice(0, 2).map((p) => p.sku)).toEqual(['DK-1', 'DC-1']);
    expect(r.products.map((p) => p.sku).filter(Boolean)).toEqual(['DK-1', 'DC-1', 'DT-1']);
    expect(r.similarFrom).toBe(0);
    // Tabloda olmayan yazılışta kesin sonuç bugünkü gibi
    expect((await ara('abağı')).similarFrom).toBeGreaterThan(0);
  });

  it('Türkçe sorgu bugünkü gibi', async () => {
    const r = await ara('havlusu');
    expect(r.products.map((p) => p.sku)).toEqual(['DH-1', 'DH-2']);
    expect(r.similarFrom).toBe(2);
  });

  it('kategori adı değişince arama yeni adı bulur', async () => {
    await h.ok('patron', 'PATCH', '/admin/categories/kat-sofra', { name: 'Tableware > Barware' });
    expect(await adlar('drinkware')).toEqual([]);
    expect(await adlar('barware')).toEqual(['Deneme Kupa', 'Deneme Yemek Tabağı', 'Towel ring']);
  });

  it('dili Türkçe mağazada eşanlamlı ve kategori aranmaz', async () => {
    await profil({ ...MAGAZA_PROFILI, dil: 'tr' });
    expect(await adlar('towel')).toEqual(['Towel ring']);
    // Sözcüğün ortası Türkçe mağazada bugünkü gibi kesin sonuç
    const bag = await ara('bag');
    expect(bag.products.map((p) => p.sku).filter(Boolean)).toEqual(['DT-1']);
    expect(bag.similarFrom).toBe(bag.products.length);
    for (const q of ['blue', 'orange', 'mug', 'barware']) expect(await adlar(q), q).toEqual([]);
    expect(await adlar('havlusu')).toEqual(['Deneme Yüz Havlusu', 'Deneme Yüz Havlusu']);
  });

  it('noktalama taşıyan kod, renk ve ad aynen yazılınca kesin sonuç: eşanlamlılar önüne geçmez, listeden düşürmez', async () => {
    await profil(MAGAZA_PROFILI);
    const urun = (name: string, sku: string, ek: Record<string, unknown> = {}) =>
      h.ok('patron', 'POST', '/admin/products', { categoryId: 'kat-banyo', name, sku, price: 100000, kdvRate: 16, ...ek });
    const renk = (value: string) => ({ attributes: [{ name: 'Colour', value }] });
    // Eşanlamlısı tutan ürünler listenin sınırından (20) çok ve listede önce
    for (let i = 0; i < 22; i++) await urun(`Ada Kupa ${i}`, `AK-${i}`, renk('Mavi'));
    await urun('Ada Çay Tabağı ve Fincan', 'AF-1');
    await urun('Ada Nevresim', 'AN-1', renk('Ekru'));
    await urun('Ada Havlu', 'AH-1', renk('Mavi'));
    await urun('Zeytin Bardak', 'ZB-1', { groupCode: 'BLUE-MUG' });
    await urun('Zeytin Cup & Saucer', 'ZC-1');
    await urun('Zeytin Cup&Saucer', 'ZC-2');
    await urun('Zeytin Nevresim', 'ZN-1', renk('Off-White'));
    await urun('Zeytin Örtü', 'ZO-1', renk('Blue/White'));
    await urun('Zeytin Bez', 'TOWEL-BLUE-01');
    const kesinler = async (q: string) => {
      const r = await ara(q);
      return r.products.slice(0, r.similarFrom).map((p) => p.sku);
    };
    const beklenen = [
      ['blue-mug', ['ZB-1']],
      ['cup & saucer', ['ZC-1', 'ZC-2']],
      ['saucer & cup', ['ZC-1', 'ZC-2']],
      ['off-white', ['ZN-1']],
      ['blue/white', ['ZO-1']],
      ['towel-blue', ['TOWEL-BLUE-01']],
    ] as const;
    for (const [q, skular] of beklenen) expect(await kesinler(q), q).toEqual(skular);
    // Eşanlamlılar yine arkada; sözcüğün ortası noktalamalı yazılışta da kesin değil ("Tabağı-…" içinde "bag")
    expect((await ara('blue-mug')).more).toBe(true);
    expect((await ara('off-white')).products.map((p) => p.sku)).toContain('AN-1');
    await urun('Zeytin Tabağ-Mug', 'ZT-1');
    expect(await kesinler('bag-mug')).toEqual([]);
    expect(await adlar('bag-mug')).toContain('Zeytin Tabağ-Mug');
    // Türkçe mağazada aynı sorgular aynı kesin sonuçları verir
    await profil({ ...MAGAZA_PROFILI, dil: 'tr' });
    for (const [q, skular] of beklenen) expect(await kesinler(q), `tr ${q}`).toEqual(skular);
  });
});
