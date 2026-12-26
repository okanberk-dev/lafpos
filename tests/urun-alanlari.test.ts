import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ekAcik, PROFIL_EK_ANAHTARLARI, PROFIL_EKLERI, PROFIL_KAPI_ANAHTARLARI } from '@shared/profil-ekranlari';
import { type SubeProfili, VARSAYILAN_PROFIL } from '@shared/profil';
import type { BootstrapDTO, ProductDTO } from '@shared/types';
import {
  barkodYaz,
  listeFiyatiIndirimli,
  magazaDegisenAlanlar,
  NITELIK_ADI_EN_COK,
  NITELIK_DEGERI_EN_COK,
  NITELIK_EN_COK,
  nitelikAnahtari,
  niteliklerGecerli,
  niteliklerMetni,
  niteliklerOku,
  niteliklerOzeti,
  SATIS_BIRIMLERI,
  satisBirimiAdi,
  URUN_KODU_EN_COK,
  urunKoduYaz,
  urunMagazaAlanlari,
} from '@shared/urun-alanlari';
import { type Harness, PINS, startApp } from './harness';

/**
 * Mağaza ürün alanları (KP-13; shared/urun-alanlari.ts, server/routes/admin.ts ürün uçları): stok kodu, grup kodu,
 * nitelikler, satış birimi, liste fiyatı ve barkod dizini. Göç yalnız ekleme; kafe kasasında alanlar yazılamaz ve hiçbir
 * yanıtta görünmez (kilit: tests/urun-alanlari-sabit.test.ts); mağaza kasasında yazma, okuma, sınırlar, barkod ve stok
 * kodunun tekilliği, liste fiyatı (KES tam şilin, satış fiyatından küçük değil), denetim kaydı, bozuk nitelik metni ve panel
 * menü eşitlemesinin alanları koruması
 */

const KE_VERGI = { varsayilan: 'B', kodlar: [{ kod: 'B', oran: 16 }, { kod: 'C', oran: 0 }, { kod: 'A', oran: 0, muaf: true }] };
const PERAKENDE_KE = { v: 1, ulke: 'KE', isTuru: 'perakende', sektor: 'ev_yasam', paraBirimi: 'KES', yerel: 'en-KE', kesir: 0, dil: 'en', vergi: KE_VERGI, ozellikler: ['barkod', 'mobilpara'] } as const;
const PERAKENDE_TR = { v: 1, ulke: 'TR', isTuru: 'perakende', sektor: 'ev_yasam', paraBirimi: 'TRY', yerel: 'tr-TR', kesir: 2, dil: 'tr', ozellikler: ['barkod'] } as const;
const KAFE_KE = { v: 1, ulke: 'KE', isTuru: 'kafe', paraBirimi: 'KES', yerel: 'en-KE', kesir: 0, dil: 'en', vergi: KE_VERGI, ozellikler: [] } as const;
const profil = (p: unknown) => p as SubeProfili;
const src = (f: string) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');

describe('saf yardımcılar (shared/urun-alanlari.ts)', () => {
  it('nitelik sınırları: en çok 8 çift, ad 30 ve değer 60 harf, boş değil, ad tekil, fazla alan yok', () => {
    const cift = (i: number) => ({ name: `Ad ${i}`, value: `Değer ${i}` });
    expect(NITELIK_EN_COK).toBe(8);
    expect(NITELIK_ADI_EN_COK).toBe(30);
    expect(NITELIK_DEGERI_EN_COK).toBe(60);
    expect(URUN_KODU_EN_COK).toBe(40);
    expect(niteliklerGecerli([])).toBe(true);
    expect(niteliklerGecerli(Array.from({ length: 8 }, (_, i) => cift(i)))).toBe(true);
    expect(niteliklerGecerli(Array.from({ length: 9 }, (_, i) => cift(i)))).toBe(false);
    expect(niteliklerGecerli([{ name: 'a'.repeat(30), value: 'b'.repeat(60) }])).toBe(true);
    expect(niteliklerGecerli([{ name: 'a'.repeat(31), value: 'b' }])).toBe(false);
    expect(niteliklerGecerli([{ name: 'a', value: 'b'.repeat(61) }])).toBe(false);
    expect(niteliklerGecerli([{ name: ' ', value: 'b' }])).toBe(false);
    expect(niteliklerGecerli([{ name: 'a', value: '' }])).toBe(false);
    expect(niteliklerGecerli([{ name: 'Colour', value: 'Beige' }, { name: 'colour', value: 'Grey' }])).toBe(false);
    expect(niteliklerGecerli([{ name: 'a', value: 'b', fazla: 1 }])).toBe(false);
    expect(niteliklerGecerli([{ name: 1, value: 'b' }])).toBe(false);
    expect(niteliklerGecerli({ name: 'a', value: 'b' })).toBe(false);
  });

  it('nitelik adının anahtarı dilden bağımsız: I içeren İngilizce ad büyük ve küçük yazımıyla aynı ad (Türkçe I → ı tuzağı)', () => {
    // Türkçe kuralında 'SIZE' 'sıze' olur: anahtar ı'yı i sayar
    expect(nitelikAnahtari('SIZE')).toBe(nitelikAnahtari('Size'));
    expect(nitelikAnahtari('FABRIC')).toBe(nitelikAnahtari('Fabric'));
    expect(nitelikAnahtari('İpek')).toBe(nitelikAnahtari('ipek'));
    expect(nitelikAnahtari('IPEK')).toBe(nitelikAnahtari('ipek'));
    expect(nitelikAnahtari(' Colour ')).toBe(nitelikAnahtari('COLOUR'));
    expect(nitelikAnahtari('Size')).not.toBe(nitelikAnahtari('Colour'));
    expect(niteliklerGecerli([{ name: 'Size', value: '200x220' }, { name: 'SIZE', value: '50x70' }])).toBe(false);
    expect(niteliklerGecerli([{ name: 'Fabric', value: 'Cotton' }, { name: 'FABRIC', value: 'Linen' }])).toBe(false);
    expect(niteliklerGecerli([{ name: 'İpek', value: 'evet' }, { name: 'ipek', value: 'hayır' }])).toBe(false);
  });

  it('stok kodu ve grup kodu büyük harfle, tek boşluklu; mağaza barkodu boşluksuz ve büyük harfle saklanır', () => {
    expect(urunKoduYaz(' nv-bej-200 ')).toBe('NV-BEJ-200');
    expect(urunKoduYaz('NV  1')).toBe('NV 1');
    expect(urunKoduYaz('nv\t 1')).toBe('NV 1');
    expect(urunKoduYaz('   ')).toBeNull();
    expect(barkodYaz(' 6 001234 567890 ')).toBe('6001234567890');
    expect(barkodYaz('ab12')).toBe('AB12');
    expect(barkodYaz(' ')).toBeNull();
  });

  it('bozuk nitelik metni okunmaz (null), ürün listesi düşmez; boş liste saklanmaz', () => {
    expect(niteliklerOku(null)).toBeNull();
    expect(niteliklerOku('')).toBeNull();
    expect(niteliklerOku('{bozuk')).toBeNull();
    expect(niteliklerOku('"metin"')).toBeNull();
    expect(niteliklerOku('[]')).toBeNull();
    expect(niteliklerOku('[{"name":"a"}]')).toBeNull();
    expect(niteliklerOku('[{"name":"a","value":1}]')).toBeNull();
    expect(niteliklerOku('[null]')).toBeNull();
    expect(niteliklerOku('[{"name":"Colour","value":"Beige"},{"name":"Size","value":"200x220"}]')).toEqual([
      { name: 'Colour', value: 'Beige' },
      { name: 'Size', value: '200x220' },
    ]);
    expect(niteliklerMetni([])).toBeNull();
    expect(niteliklerMetni(null)).toBeNull();
    expect(niteliklerMetni([{ name: 'Colour', value: 'Beige' }])).toBe('[{"name":"Colour","value":"Beige"}]');
    expect(niteliklerOzeti([{ name: 'Colour', value: 'Beige' }, { name: 'Size', value: '200x220' }])).toBe('Beige · 200x220');
    expect(niteliklerOzeti(undefined)).toBe('');
  });

  it('okuma hoşgörülü (ileri uyum): sonraki sürümün sınır dışı listesi ve fazla alanı okunur, yazım sınırlara bakar', () => {
    const dokuz = Array.from({ length: 9 }, (_, i) => ({ name: `A${i}`, value: 'v' }));
    expect(niteliklerOku(JSON.stringify(dokuz))).toEqual(dokuz);
    expect(niteliklerGecerli(dokuz)).toBe(false);
    expect(niteliklerOku(JSON.stringify([{ name: 'a', value: 'b', kod: 'X1' }]))).toEqual([{ name: 'a', value: 'b' }]);
    expect(niteliklerOku(JSON.stringify([{ name: 'Size', value: 'S' }, { name: 'SIZE', value: 'M' }]))).toHaveLength(2);
    expect(niteliklerOku(JSON.stringify([{ name: 'a', value: 'b'.repeat(100) }]))).toEqual([{ name: 'a', value: 'b'.repeat(100) }]);
  });

  it('çekmece mağaza alanlarını yalnız değiştiyse gönderir (yeni üründe hepsi): sonraki sürümün değeri dokunulmadıkça gitmez', () => {
    const taslak = { sku: 'NV-1', groupCode: 'NV', attributes: [{ name: 'Colour', value: 'Beige' }], saleUnit: 'litre', listPrice: 650000 };
    expect(magazaDegisenAlanlar(taslak, null)).toEqual(taslak);
    const dokuz = Array.from({ length: 9 }, (_, i) => ({ name: `A${i}`, value: 'v' }));
    const kayitli = { sku: 'NV-1', groupCode: 'NV', attributes: dokuz, saleUnit: 'litre', listPrice: 650000 };
    // Hiçbiri değişmedi: hiçbiri gitmez (bilinmeyen birim, 9 çift, fiyatın aştığı liste fiyatı yerinde)
    expect(magazaDegisenAlanlar({ ...taslak, attributes: dokuz }, kayitli)).toEqual({});
    expect(magazaDegisenAlanlar({ ...taslak, attributes: dokuz, sku: 'NV-2' }, kayitli)).toEqual({ sku: 'NV-2' });
    expect(magazaDegisenAlanlar({ ...taslak, attributes: dokuz.slice(0, 8), listPrice: null }, kayitli)).toEqual({ attributes: dokuz.slice(0, 8), listPrice: null });
    // Kafe ürünü gibi boş kayıt: boş taslak hiçbir şey göndermez
    expect(magazaDegisenAlanlar({ sku: null, groupCode: null, attributes: [], saleUnit: null, listPrice: null }, {})).toEqual({});
    expect(magazaDegisenAlanlar({ sku: null, groupCode: null, attributes: [{ name: ' Size ', value: 'M' }], saleUnit: null, listPrice: null }, { attributes: [{ name: 'Size', value: 'M' }] })).toEqual({});
  });

  it('ürün kaydına yalnız dolu alanlar gider: kafe ürününde hiçbiri (null olarak da değil)', () => {
    expect(urunMagazaAlanlari({ sku: null, groupCode: null, attributes: null, saleUnit: null, listPrice: null, shelfText: null })).toEqual({});
    expect(Object.keys(urunMagazaAlanlari({ sku: '', groupCode: '', attributes: '{bozuk', saleUnit: null, listPrice: null, shelfText: '' }))).toEqual([]);
    expect(urunMagazaAlanlari({ sku: 'NV-01', groupCode: 'NV', attributes: '[{"name":"Colour","value":"Beige"}]', saleUnit: 'takim', listPrice: 0, shelfText: 'Raf 3' })).toEqual({
      sku: 'NV-01',
      groupCode: 'NV',
      attributes: [{ name: 'Colour', value: 'Beige' }],
      saleUnit: 'takim',
      listPrice: 0,
      shelf: 'Raf 3',
    });
  });

  it('satış birimi kodları kararlı (yeni birim sona eklenir); görünen ad tablodan, bilinmeyen kod olduğu gibi', () => {
    expect(SATIS_BIRIMLERI).toEqual(['adet', 'cift', 'takim', 'paket', 'metre', 'kg']);
    expect(satisBirimiAdi('cift')).toBe('Çift');
    expect(satisBirimiAdi('takim', 'en')).toBe('Set');
    expect(satisBirimiAdi('litre')).toBe('litre');
  });

  it('liste fiyatı yalnız satış fiyatından büyükse üstü çizili (eşit ya da boş: indirim yok)', () => {
    expect(listeFiyatiIndirimli({ price: 500000, listPrice: 650000 })).toBe(true);
    expect(listeFiyatiIndirimli({ price: 500000, listPrice: 500000 })).toBe(false);
    expect(listeFiyatiIndirimli({ price: 500000 })).toBe(false);
    expect(listeFiyatiIndirimli({ price: 500000, listPrice: null })).toBe(false);
  });

  it('ek (ters kapı) yalnız mağazada açık; kapı tablosuna girmez', () => {
    expect(PROFIL_EK_ANAHTARLARI).toEqual(['magazaUrun', 'magazaSatis', 'magazaStok', 'magazaIade', 'magazaEtiket']);
    expect(PROFIL_KAPI_ANAHTARLARI).not.toContain('magazaUrun');
    expect(PROFIL_EKLERI.magazaUrun.isTurleri).toEqual(['perakende']);
    expect(ekAcik('magazaUrun', null)).toBe(false);
    expect(ekAcik('magazaUrun', VARSAYILAN_PROFIL)).toBe(false);
    expect(ekAcik('magazaUrun', profil(KAFE_KE))).toBe(false);
    expect(ekAcik('magazaUrun', profil(PERAKENDE_TR))).toBe(true);
    expect(ekAcik('magazaUrun', profil(PERAKENDE_KE))).toBe(true);
  });
});

describe('göç (drizzle/0032_urun_alanlari.sql)', () => {
  it('yalnız ekleme: boş bırakılabilir varsayılansız sütunlar ve kısmi okuma dizinleri; tekil dizin yok', async () => {
    const sql = src('drizzle/0032_urun_alanlari.sql');
    const { gocUyumu } = (await import(/* @vite-ignore */ new URL('../scripts/kasa/windows/kurulum/surum-gecmisi.mjs', import.meta.url).href)) as { gocUyumu: (s: string) => { ileriUyumlu: boolean } };
    expect(gocUyumu(sql)).toEqual({ ileriUyumlu: true, neden: null });
    const satirlar = sql.split('--> statement-breakpoint').map((s) => s.trim());
    expect(satirlar).toEqual([
      'ALTER TABLE `products` ADD `sku` text;',
      'ALTER TABLE `products` ADD `group_code` text;',
      'ALTER TABLE `products` ADD `attributes` text;',
      'ALTER TABLE `products` ADD `sale_unit` text;',
      'ALTER TABLE `products` ADD `list_price` integer;',
      'CREATE INDEX `products_barcode_idx` ON `products` (`barcode`) WHERE barcode IS NOT NULL;',
      'CREATE INDEX `products_sku_idx` ON `products` (`sku`) WHERE sku IS NOT NULL;',
      'CREATE INDEX `products_group_code_idx` ON `products` (`group_code`) WHERE group_code IS NOT NULL;',
    ]);
    expect(sql).not.toMatch(/UNIQUE/i);
  });
});

let h: Harness;
let client: typeof import('../server/db/client');
beforeAll(async () => {
  h = await startApp();
  client = await import('../server/db/client');
}, 60_000);
afterAll(() => h?.cleanup());

const urunler = async (kim = 'patron') => (await h.acilis<BootstrapDTO>(kim)).products;
const urunu = async (id: string, kim = 'patron') => (await urunler(kim)).find((p) => p.id === id)!;
const kategori = () => client.db.select().from(client.schema.categories).all().find((c) => !c.extSource)!.id;
const satir = async (id: string) => {
  const { eq } = await import('drizzle-orm');
  return client.db.select().from(client.schema.products).where(eq(client.schema.products.id, id)).get()!;
};
const yaz = async (id: string, set: Record<string, unknown>) => {
  const { eq } = await import('drizzle-orm');
  client.db.update(client.schema.products).set(set).where(eq(client.schema.products.id, id)).run();
};
const MAGAZA_ANAHTARLARI = ['sku', 'groupCode', 'attributes', 'saleUnit', 'listPrice'];

describe('kafe kasasında (profil varsayılan)', () => {
  it('mağaza alanları yazılamaz (403 profil_kapali); boş değer ve gönderilmeyen alan bugünkü gibi', async () => {
    const r = await h.call<{ code: string; error: string; ek: string }>('patron', 'POST', '/admin/products', { categoryId: kategori(), name: 'Kafe ürünü', price: 1000, kdvRate: 10, sku: 'K-1' });
    expect(r.status).toBe(403);
    expect(r.json).toMatchObject({ code: 'profil_kapali', ek: 'magazaUrun', error: 'Mağaza ürün bilgileri yalnız mağaza şubesinde kullanılır' });
    for (const govde of [{ groupCode: 'G' }, { attributes: [{ name: 'Renk', value: 'Bej' }] }, { saleUnit: 'adet' }, { listPrice: 2000 }]) {
      expect((await h.call<{ code: string }>('patron', 'POST', '/admin/products', { categoryId: kategori(), name: 'Kafe ürünü', price: 1000, kdvRate: 10, ...govde })).json.code).toBe('profil_kapali');
    }
    const { id } = await h.ok<{ id: string }>('patron', 'POST', '/admin/products', { categoryId: kategori(), name: 'Kafe ürünü', price: 1000, kdvRate: 10, sku: null, attributes: [], listPrice: null });
    const p = await urunu(id);
    for (const k of MAGAZA_ANAHTARLARI) expect(p).not.toHaveProperty(k);
    const s = await satir(id);
    expect([s.sku, s.groupCode, s.attributes, s.saleUnit, s.listPrice]).toEqual([null, null, null, null, null]);
  });

  it('kayıtlı değerin aynısı geçer (yazılmaz), farklısı 403, boşaltmak serbest (KP-12 kapaliAlan kuralı)', async () => {
    const { id } = await h.ok<{ id: string }>('patron', 'POST', '/admin/products', { categoryId: kategori(), name: 'Mağazadan kalan', price: 1000, kdvRate: 10 });
    // Profili mağazadan kafeye dönmüş kasa: değerler yerinde
    await yaz(id, { sku: 'S-1', attributes: '[{"name":"Renk","value":"Bej"}]', listPrice: 1500 });
    expect(await urunu(id)).toMatchObject({ sku: 'S-1', attributes: [{ name: 'Renk', value: 'Bej' }], listPrice: 1500 });
    expect((await h.call('patron', 'PATCH', `/admin/products/${id}`, { name: 'Mağazadan kalan 2', sku: 'S-1', attributes: [{ name: 'Renk', value: 'Bej' }], listPrice: 1500 })).status).toBe(200);
    expect((await satir(id)).name).toBe('Mağazadan kalan 2');
    expect((await h.call<{ code: string }>('patron', 'PATCH', `/admin/products/${id}`, { sku: 'S-2' })).json.code).toBe('profil_kapali');
    expect((await h.call<{ code: string }>('patron', 'PATCH', `/admin/products/${id}`, { attributes: [{ name: 'Renk', value: 'Gri' }] })).json.code).toBe('profil_kapali');
    expect((await h.call('patron', 'PATCH', `/admin/products/${id}`, { sku: null, attributes: null, listPrice: null })).status).toBe(200);
    expect(await satir(id)).toMatchObject({ sku: null, attributes: null, listPrice: null });
  });

  it('barkod kuralı bugünkü gibi: tekil değil, boşluk korunur; liste fiyatı kuralı çalışmaz', async () => {
    const a = await h.ok<{ id: string }>('patron', 'POST', '/admin/products', { categoryId: kategori(), name: 'Barkod A', price: 1000, kdvRate: 10, barcode: ' 111 ' });
    const b = await h.call('patron', 'POST', '/admin/products', { categoryId: kategori(), name: 'Barkod B', price: 1000, kdvRate: 10, barcode: ' 111 ' });
    expect(b.status).toBe(200);
    expect((await satir(a.id)).barcode).toBe(' 111 ');
  });
});

describe('mağaza kasasında (Kenya, KES)', () => {
  let nevresim = '';
  beforeAll(async () => {
    const { profilHaber } = await import('../server/sync/panel-profil');
    expect(['uygulandi', 'ayni']).toContain(profilHaber(PERAKENDE_KE));
    for (const [who, pin] of Object.entries(PINS)) await h.login(who, pin);
  });

  it('bütün alanlar yazılır ve okunur (açılış verisi, Yönetim › Ürünler); boşluk atılır', async () => {
    const r = await h.ok<{ id: string }>('patron', 'POST', '/admin/products', {
      categoryId: kategori(),
      name: 'Nevresim takımı Bej 200x220',
      price: 500000,
      kdvRate: 16,
      barcode: ' 6001234567890 ',
      sku: ' NV-BEJ-200 ',
      groupCode: 'NV-200',
      attributes: [{ name: ' Colour ', value: 'Beige ' }, { name: 'Size', value: '200x220' }],
      saleUnit: 'takim',
      listPrice: 650000,
    });
    nevresim = r.id;
    const p = await urunu(nevresim);
    expect(p).toMatchObject({ barcode: '6001234567890', sku: 'NV-BEJ-200', groupCode: 'NV-200', attributes: [{ name: 'Colour', value: 'Beige' }, { name: 'Size', value: '200x220' }], saleUnit: 'takim', listPrice: 650000, price: 500000 });
    // Alanların yeri: posName'den sonra, maliyetten önce (maliyeti görmeyen rolde de aynı)
    const keys = Object.keys(p);
    expect(keys.slice(keys.indexOf('posName') + 1, keys.indexOf('posName') + 6)).toEqual(MAGAZA_ANAHTARLARI);
    expect(await urunu(nevresim, 'kasa')).toMatchObject({ sku: 'NV-BEJ-200', listPrice: 650000 });
    const liste = (await h.ok<{ products: ProductDTO[] }>('patron', 'GET', '/admin/menu')).products.find((x) => x.id === nevresim)!;
    expect(liste).toMatchObject({ sku: 'NV-BEJ-200', groupCode: 'NV-200', saleUnit: 'takim' });
    expect((await satir(nevresim)).attributes).toBe('[{"name":"Colour","value":"Beige"},{"name":"Size","value":"200x220"}]');
    // Gönderilmeyen alan düzenlemede yerinde kalır (patchOf; Uzaktan'ın ürün komutu bu alanları göndermez)
    await h.ok('patron', 'PATCH', `/admin/products/${nevresim}`, { favorite: true });
    expect(await urunu(nevresim)).toMatchObject({ sku: 'NV-BEJ-200', groupCode: 'NV-200', saleUnit: 'takim', listPrice: 650000 });
    // Boş metin ve boş liste alanı boşaltır
    await h.ok('patron', 'PATCH', `/admin/products/${nevresim}`, { groupCode: '  ', attributes: [] });
    const bos = await urunu(nevresim);
    expect(bos).not.toHaveProperty('groupCode');
    expect(bos).not.toHaveProperty('attributes');
    await h.ok('patron', 'PATCH', `/admin/products/${nevresim}`, { groupCode: 'NV-200', attributes: [{ name: 'Colour', value: 'Beige' }, { name: 'Size', value: '200x220' }] });
  });

  it('doğrulama sınırları: 422 validation', async () => {
    const kotu: Record<string, unknown>[] = [
      { sku: 'x'.repeat(41) },
      { groupCode: 'x'.repeat(41) },
      { attributes: Array.from({ length: 9 }, (_, i) => ({ name: `A${i}`, value: 'v' })) },
      { attributes: [{ name: 'x'.repeat(31), value: 'v' }] },
      { attributes: [{ name: 'Size', value: 'x'.repeat(61) }] },
      { attributes: [{ name: 'Size', value: ' ' }] },
      { attributes: [{ name: 'Size', value: 'S' }, { name: 'size', value: 'M' }] },
      // Türkçe I → ı tuzağı: 'SIZE' de 'Size' ile aynı ad
      { attributes: [{ name: 'Size', value: '200x220' }, { name: 'SIZE', value: '50x70' }] },
      { attributes: [{ name: 'Fabric', value: 'Cotton' }, { name: 'FABRIC', value: 'Linen' }] },
      { attributes: [{ name: 'İpek', value: 'evet' }, { name: 'ipek', value: 'hayır' }] },
      { attributes: [{ name: 'Size', value: 'S', fazla: 1 }] },
      { attributes: '[{"name":"Size","value":"S"}]' },
      { attributes: { name: 'Size', value: 'S' } },
      { saleUnit: 'litre' },
      { listPrice: 650000.5 },
      { listPrice: -100 },
    ];
    for (const govde of kotu) {
      const r = await h.call<{ code: string }>('patron', 'PATCH', `/admin/products/${nevresim}`, govde);
      expect([JSON.stringify(govde).slice(0, 60), r.status, r.json.code]).toEqual([JSON.stringify(govde).slice(0, 60), 422, 'validation']);
    }
    // Sınırın kendisi geçer
    const sekiz = Array.from({ length: 8 }, (_, i) => ({ name: `A${i}`.padEnd(30, 'a'), value: 'v'.repeat(60) }));
    expect((await h.call('patron', 'PATCH', `/admin/products/${nevresim}`, { attributes: sekiz, sku: 'x'.repeat(40) })).status).toBe(200);
    await h.ok('patron', 'PATCH', `/admin/products/${nevresim}`, { sku: 'NV-BEJ-200', attributes: [{ name: 'Colour', value: 'Beige' }, { name: 'Size', value: '200x220' }] });
  });

  it('liste fiyatı: KES tam şilin; satış fiyatından küçük olamaz (eşit ve boş serbest); kural yalnız liste fiyatı değişirken', async () => {
    const tam = await h.call<{ code: string }>('patron', 'PATCH', `/admin/products/${nevresim}`, { listPrice: 650050 });
    expect([tam.status, tam.json.code]).toEqual([400, 'tam_birim']);
    const kucuk = await h.call<{ code: string; error: string }>('patron', 'PATCH', `/admin/products/${nevresim}`, { listPrice: 400000 });
    expect([kucuk.status, kucuk.json.code]).toEqual([422, 'list_price_below_price']);
    expect(kucuk.json.error).toMatch(/^Liste fiyatı \(.+\) satış fiyatından \(.+\) küçük olamaz/);
    expect((await h.call('patron', 'PATCH', `/admin/products/${nevresim}`, { listPrice: 500000 })).status).toBe(200);
    expect((await h.call('patron', 'PATCH', `/admin/products/${nevresim}`, { listPrice: null })).status).toBe(200);
    expect(await urunu(nevresim)).not.toHaveProperty('listPrice');
    expect((await h.call('patron', 'PATCH', `/admin/products/${nevresim}`, { listPrice: 650000 })).status).toBe(200);
    // Satış fiyatını liste fiyatının üstüne çıkaran yazım engellenmez (AsilPOS Uzaktan'ın fiyat komutu da bu uçtan yalnız
    // `price` gönderir; panel ve site eşitlemesi de fiyatı değiştirir): indirim gösterilmez, liste fiyatı yerinde
    expect((await h.call('patron', 'PATCH', `/admin/products/${nevresim}`, { price: 700000 })).status).toBe(200);
    const asan = await urunu(nevresim);
    expect([asan.price, asan.listPrice, listeFiyatiIndirimli(asan)]).toEqual([700000, 650000, false]);
    // Kayıtlı liste fiyatını yeniden gönderen form (değişmedi) öbür alanlarla kaydedilir
    expect((await h.call('patron', 'PATCH', `/admin/products/${nevresim}`, { listPrice: 650000, groupCode: 'NV-200' })).status).toBe(200);
    // Liste fiyatı değişirken kayıtlı fiyatla; ikisi birlikte değişirse yeni değerlerle
    expect((await h.call<{ code: string }>('patron', 'PATCH', `/admin/products/${nevresim}`, { listPrice: 690000 })).json.code).toBe('list_price_below_price');
    expect((await h.call<{ code: string }>('patron', 'PATCH', `/admin/products/${nevresim}`, { price: 900000, listPrice: 800000 })).json.code).toBe('list_price_below_price');
    expect((await h.call('patron', 'PATCH', `/admin/products/${nevresim}`, { price: 700000, listPrice: 800000 })).status).toBe(200);
    expect((await h.call('patron', 'PATCH', `/admin/products/${nevresim}`, { price: 500000, listPrice: 650000 })).status).toBe(200);
    // Yeni üründe de
    const yeni = await h.call<{ code: string }>('patron', 'POST', '/admin/products', { categoryId: kategori(), name: 'Havlu', price: 120000, kdvRate: 16, listPrice: 100000 });
    expect(yeni.json.code).toBe('list_price_below_price');
  });

  it('liste fiyatı değişikliği denetim kaydında (fiyat değişikliği gibi, menu.price)', async () => {
    const once = client.db.select().from(client.schema.auditLog).all().length;
    await h.ok('patron', 'PATCH', `/admin/products/${nevresim}`, { listPrice: 700000 });
    const kayit = client.db.select().from(client.schema.auditLog).all().slice(once);
    const fiyat = kayit.filter((a) => a.action === 'menu.price');
    expect(fiyat).toHaveLength(1);
    expect(fiyat[0]!.message).toMatch(/Nevresim takımı Bej 200x220 liste fiyatını değiştirdi: liste fiyatı .*6,?500.* → .*7,?000/);
    expect(fiyat[0]!.data).toEqual({ from: { listPrice: 650000 }, to: { listPrice: 700000 } });
    // Değişmeyen liste fiyatı kayıt yazmaz
    const sonra = client.db.select().from(client.schema.auditLog).all().length;
    await h.ok('patron', 'PATCH', `/admin/products/${nevresim}`, { listPrice: 700000, sku: 'NV-BEJ-200' });
    expect(client.db.select().from(client.schema.auditLog).all().filter((a, i) => i >= sonra && a.action === 'menu.price')).toHaveLength(0);
  });

  it('barkod ve stok kodu ürünler arasında tekil (409); ürünün kendisi, gizli ve menüden kaldırılmış ürün; silinen ürün serbest bırakır', async () => {
    const ikinci = (govde: Record<string, unknown>) => h.call<{ code: string; error: string; productId: string }>('patron', 'POST', '/admin/products', { categoryId: kategori(), name: 'Nevresim takımı Gri 200x220', price: 500000, kdvRate: 16, ...govde });
    const b = await ikinci({ barcode: '6001234567890' });
    expect([b.status, b.json.code, b.json.productId]).toEqual([409, 'barcode_taken', nevresim]);
    expect(b.json.error).toBe('Barkod 6001234567890 Nevresim takımı Bej 200x220 ürününde kullanılıyor; aynı barkod iki üründe olamaz');
    const s = await ikinci({ sku: 'NV-BEJ-200' });
    expect([s.status, s.json.code]).toEqual([409, 'sku_taken']);
    expect(s.json.error).toBe('Stok kodu NV-BEJ-200 Nevresim takımı Bej 200x220 ürününde kullanılıyor; aynı stok kodu iki üründe olamaz');
    // Boşluklu okutma da aynı barkod
    expect((await ikinci({ barcode: '6001234567890 ' })).json.code).toBe('barcode_taken');
    // Ürünün kendisi: aynı değer yeniden gönderilir
    expect((await h.call('patron', 'PATCH', `/admin/products/${nevresim}`, { barcode: '6001234567890', sku: 'NV-BEJ-200' })).status).toBe(200);
    // Aynı grup kodu serbest (çeşitler)
    const gri = await ikinci({ barcode: '6001234567906', sku: 'NV-GRI-200', groupCode: 'NV-200', attributes: [{ name: 'Colour', value: 'Grey' }] });
    expect(gri.status).toBe(200);
    const griId = (gri.json as unknown as { id: string }).id;
    // Düzenlemede başkasının değeri
    expect((await h.call<{ code: string }>('patron', 'PATCH', `/admin/products/${griId}`, { barcode: '6001234567890' })).json.code).toBe('barcode_taken');
    expect((await h.call<{ code: string }>('patron', 'PATCH', `/admin/products/${griId}`, { sku: 'NV-BEJ-200' })).json.code).toBe('sku_taken');
    // Gizli ürün de sayılır (geri gelebilir); menüden kaldırılmış ürün de
    await yaz(griId, { hidden: true });
    const gizli = await ikinci({ barcode: '6001234567906' });
    expect(gizli.json.error).toBe('Barkod 6001234567906 Nevresim takımı Gri 200x220 ürününde kullanılıyor (kasada gizli); aynı barkod iki üründe olamaz');
    await yaz(griId, { hidden: false, extRemovedAt: Date.now() });
    expect((await ikinci({ sku: 'NV-GRI-200' })).json.error).toMatch(/\(şubenin menüsünden kaldırılmış\)/);
    await yaz(griId, { extRemovedAt: null });
    // Silinen (hiç satılmamış) ürün değeri serbest bırakır
    expect((await h.ok<{ deleted: boolean }>('patron', 'DELETE', `/admin/products/${griId}`)).deleted).toBe(true);
    expect((await ikinci({ barcode: '6001234567906', sku: 'NV-GRI-200' })).status).toBe(200);
    // Eski bir yinelenme (veride önceden kalmış) ilgisiz kaydı engellemez: tekillik yalnız değişen değer için
    const { id: eski } = await h.ok<{ id: string }>('patron', 'POST', '/admin/products', { categoryId: kategori(), name: 'Eski kayıt', price: 1000, kdvRate: 16 });
    await yaz(eski, { barcode: '6001234567890' });
    expect((await h.call('patron', 'PATCH', `/admin/products/${eski}`, { name: 'Eski kayıt 2', barcode: '6001234567890' })).status).toBe(200);
  });

  it('bilinmeyen satış birimi: kayıtlı kodun aynısı geçer (sonraki sürümün birimi, bilinçli dönüş), başka bilinmeyen kod 422', async () => {
    const { id } = await h.ok<{ id: string }>('patron', 'POST', '/admin/products', { categoryId: kategori(), name: 'Masa örtüsü', price: 90000, kdvRate: 16 });
    // Sonraki bir sürüm 'litre' birimini eklemiş ve ürünü onunla kaydetmiş; kasa bu derlemeye inmiş
    await yaz(id, { saleUnit: 'litre' });
    expect((await urunu(id)).saleUnit).toBe('litre');
    const r = await h.call('patron', 'PATCH', `/admin/products/${id}`, { saleUnit: 'litre', attributes: [{ name: 'Colour', value: 'Red' }] });
    expect(r.status).toBe(200);
    expect(await satir(id)).toMatchObject({ saleUnit: 'litre', attributes: '[{"name":"Colour","value":"Red"}]' });
    const kotu = await h.call<{ code: string; error: string }>('patron', 'PATCH', `/admin/products/${id}`, { saleUnit: 'galon' });
    expect([kotu.status, kotu.json.code]).toEqual([422, 'validation']);
    expect(kotu.json.error).toMatch(/^Geçersiz alan: saleUnit \(bilinmeyen satış birimi “galon”; adet, cift, takim, paket, metre, kg olmalı\)$/);
    expect((await h.call<{ code: string }>('patron', 'POST', '/admin/products', { categoryId: kategori(), name: 'Masa örtüsü 2', price: 90000, kdvRate: 16, saleUnit: 'litre' })).json.code).toBe('validation');
    // Bilinen koda geçmek ve boşaltmak serbest
    expect((await h.call('patron', 'PATCH', `/admin/products/${id}`, { saleUnit: 'adet' })).status).toBe(200);
    expect((await h.call('patron', 'PATCH', `/admin/products/${id}`, { saleUnit: null })).status).toBe(200);
    expect(await urunu(id)).not.toHaveProperty('saleUnit');
  });

  it('sonraki sürümün sınır dışı nitelik listesi okunur ve nitelik gönderilmeyen kayıtta yerinde kalır; değiştirilirken sınırlara bakılır', async () => {
    const { id } = await h.ok<{ id: string }>('patron', 'POST', '/admin/products', { categoryId: kategori(), name: 'Battaniye', price: 300000, kdvRate: 16 });
    const dokuz = Array.from({ length: 9 }, (_, i) => ({ name: `A${i}`, value: 'v' }));
    await yaz(id, { attributes: JSON.stringify(dokuz) });
    expect((await urunu(id)).attributes).toEqual(dokuz);
    expect((await h.call('patron', 'PATCH', `/admin/products/${id}`, { name: 'Battaniye Gri', sku: 'BTN-GRI' })).status).toBe(200);
    expect((await satir(id)).attributes).toBe(JSON.stringify(dokuz));
    expect((await h.call<{ code: string }>('patron', 'PATCH', `/admin/products/${id}`, { attributes: dokuz })).json.code).toBe('validation');
    expect((await h.call('patron', 'PATCH', `/admin/products/${id}`, { attributes: dokuz.slice(0, 8) })).status).toBe(200);
  });

  it('stok kodu ve barkod büyük / küçük harf ve boşluk farkı gözetmeden tekil; grup kodu da aynı biçimde saklanır', async () => {
    const yeni = (name: string, govde: Record<string, unknown>) => h.call<{ id: string; code: string; error: string }>('patron', 'POST', '/admin/products', { categoryId: kategori(), name, price: 100000, kdvRate: 16, ...govde });
    const a = await yeni('Havlu Mavi', { sku: ' hv-mavi  50 ', groupCode: 'hv-50', barcode: 'ab 12' });
    expect(a.status).toBe(200);
    expect(await urunu(a.json.id)).toMatchObject({ sku: 'HV-MAVI 50', groupCode: 'HV-50', barcode: 'AB12' });
    const sku = await yeni('Havlu Mavi 2', { sku: 'HV-MAVI 50' });
    expect([sku.status, sku.json.code]).toEqual([409, 'sku_taken']);
    expect(sku.json.error).toBe('Stok kodu HV-MAVI 50 Havlu Mavi ürününde kullanılıyor; aynı stok kodu iki üründe olamaz');
    expect((await yeni('Havlu Mavi 3', { sku: 'hv-mavi 50' })).json.code).toBe('sku_taken');
    expect((await yeni('Havlu Mavi 4', { barcode: 'AB12' })).json.code).toBe('barcode_taken');
    expect((await yeni('Havlu Mavi 5', { barcode: 'ab12' })).json.code).toBe('barcode_taken');
    // Ürünün kendisi: başka yazımla aynı kod yeniden gönderilir
    expect((await h.call('patron', 'PATCH', `/admin/products/${a.json.id}`, { sku: 'hv-mavi 50', barcode: ' ab12' })).status).toBe(200);
    // Aynı grup kodu başka yazımla: aynı grup
    const b = await yeni('Havlu Yeşil', { sku: 'HV-YESIL-50', groupCode: ' HV-50' });
    expect((await urunu(b.json.id)).groupCode).toBe('HV-50');
    // Çevrilmiş halin sınırı: 40 harf
    expect((await yeni('Uzun', { sku: ` ${'a'.repeat(40)} ` })).status).toBe(200);
    expect((await yeni('Uzun 2', { sku: 'b'.repeat(41) })).json.code).toBe('validation');
  });

  it('bozuk nitelik metni açılış verisini düşürmez: alan yazılmaz; ürün yeniden kaydedilebilir', async () => {
    await yaz(nevresim, { attributes: '[{"name":"Colour",' });
    const p = await urunu(nevresim);
    expect(p).not.toHaveProperty('attributes');
    expect(p.sku).toBe('NV-BEJ-200');
    expect((await h.call('patron', 'PATCH', `/admin/products/${nevresim}`, { attributes: [{ name: 'Colour', value: 'Beige' }] })).status).toBe(200);
    expect((await urunu(nevresim)).attributes).toEqual([{ name: 'Colour', value: 'Beige' }]);
  });

  it('alanları yalnız ürün yönetimi yetkisi yazar', async () => {
    const r = await h.call<{ code: string }>('kasa', 'PATCH', `/admin/products/${nevresim}`, { sku: 'X' });
    expect(r.status).toBe(403);
    expect(r.json.code).not.toBe('profil_kapali');
  });

  it('panel menü eşitlemesi alanları silmez (KP-22 gelene dek kasada girilen değer korunur); kalemdeki ek alanları yazmaz', async () => {
    const pm = await import('../server/sync/panel-menu');
    const { eq, and } = await import('drizzle-orm');
    const liste = (rev: number, priceMinor: number) => {
      const r = pm.panelMenuOku(
        {
          version: 1,
          sube: 'marina',
          kaynak: 'karma',
          isaret: `${rev}.0`,
          complete: true,
          categories: [{ key: 'pc-1', name: 'Bedding', sort: 0 }],
          // KP-22'nin alanları (barkod, stok kodu, nitelik, liste fiyatı) bugün yok sayılır
          items: [{ id: '901', rev, name: 'Towel White', category: 'pc-1', kdv: 16, priceMinor, priceMinorL: 0, onMenu: true, siteMenuId: null, barcode: '999', sku: 'PANEL-SKU', grup: 'PG', nitelikler: [{ ad: 'Colour', deger: 'Red' }], birim: 'paket', listPriceMinor: 999900 }],
        },
        'marina',
      );
      if (!r.ok) throw new Error(r.hata);
      return r.liste;
    };
    const uygula = (l: ReturnType<typeof liste>) => client.tx((t) => pm.applyPanelMenu(t, l, { now: Date.now(), oncekiEksik: [], barStationId: null }));
    uygula(liste(1, 150000));
    const P = client.schema.products;
    const havlu = client.db.select().from(P).where(and(eq(P.extSource, 'panel'), eq(P.extId, '901'))).get()!;
    expect([havlu.barcode, havlu.sku, havlu.groupCode, havlu.attributes, havlu.saleUnit, havlu.listPrice]).toEqual([null, null, null, null, null, null]);
    // Panelden gelen üründe mağaza alanları kasa alanıdır: yazılır
    await h.ok('patron', 'PATCH', `/admin/products/${havlu.id}`, { barcode: '6009876543210', sku: 'TW-WHT', groupCode: 'TW', attributes: [{ name: 'Colour', value: 'White' }], saleUnit: 'adet', listPrice: 180000 });
    // Panel fiyatı ve adı değiştirir: mağaza alanları yerinde
    const r = uygula(liste(2, 160000));
    expect(r.updated).toBe(1);
    const sonra = await satir(havlu.id);
    expect(sonra).toMatchObject({ price: 160000, barcode: '6009876543210', sku: 'TW-WHT', groupCode: 'TW', attributes: '[{"name":"Colour","value":"White"}]', saleUnit: 'adet', listPrice: 180000 });
    // Panelden gelen ürünün liste fiyatı panelin fiyatına göre denetlenir
    expect((await h.call<{ code: string }>('patron', 'PATCH', `/admin/products/${havlu.id}`, { listPrice: 150000 })).json.code).toBe('list_price_below_price');
    expect((await h.call('patron', 'PATCH', `/admin/products/${havlu.id}`, { listPrice: 200000 })).status).toBe(200);
  });
});
