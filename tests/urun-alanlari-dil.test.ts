import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement, type FC } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cevir, cevirisiVar, type DilAnahtari, en, etkinDiliKur, tr } from '@shared/dil';
import { PROFIL_EK_ANAHTARLARI, PROFIL_EKLERI, profilEkKapaliMetni } from '@shared/profil-ekranlari';
import type { ProductDTO } from '@shared/types';
import { SATIS_BIRIMI_ADLARI, SATIS_BIRIMLERI, satisBirimiAdi } from '@shared/urun-alanlari';
import { ApiError, errorMessage } from '../src/lib/api';
import { type Harness, PINS, startApp } from './harness';

/**
 * Mağaza ürün alanlarının (KP-13) dili: ürün çekmecesinin Mağaza bilgileri bölümü, listenin ikincil satırı, arama, istemcinin
 * doğrulama iletileri, satış birimi adları ve sunucunun hataları çeviri sözlüğünden (AGENTS.md kural 8). İngilizce seçili
 * mağaza kasasında bölümde Türkçe sözcük kalmaz; kafe kasası değişmez (Türkçesi: tests/urun-alanlari-tr.test.ts)
 */
const root = join(__dirname, '..');
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const load = (p: string): Promise<any> => import(/* @vite-ignore */ join(root, p));
const read = (p: string) => readFileSync(join(root, p), 'utf8');

type Taslak = { sku: string; groupCode: string; saleUnit: string; listPrice: string; attributes: { name: string; value: string }[] };
type Ceviri = (k: DilAnahtari, d?: Record<string, string | number>) => string;
interface Ekran {
  ProductSource: FC<{ p: ProductDTO; magaza?: boolean }>;
  MagazaBilgileri: FC<{ barcode: string; onBarcode: (v: string) => void; value: Taslak; onChange: (v: Taslak) => void; listError: string | null; attrError: string | null }>;
  magazaHatalari: (m: Taslak, salePrice: number, degisen: object, t?: Ceviri) => { listError: string | null; attrError: string | null };
}
const { useDil } = (await load('src/lib/dil.ts')) as { useDil: { setState: (s: { dil: string }) => void } };

const ONEKLER = ['magazaUrun.', 'satisBirimi.', 'hata.barcode_taken', 'hata.sku_taken', 'hata.urunYeri.', 'hata.list_price_below_price', 'hata.profil_kapali.', 'hata.validation.'];
const anahtarlar = Object.keys(tr).filter((k) => ONEKLER.some((o) => k.startsWith(o))) as DilAnahtari[];
/** Görünen metin (etiketler atılır) ve öznitelikler (aria-label, title, placeholder) */
const metinleri = (html: string) => [...html.replace(/<[^>]+>/g, '\n').split('\n'), ...[...html.matchAll(/(?:aria-label|title|placeholder)="([^"]*)"/g)].map((m) => m[1])].map((s) => s.trim()).filter(Boolean);
/** Türkçe harf ya da bölümün Türkçe metni (yer tutucusuz parçası) */
const TURKCE_HARF = /[çğıöşüÇĞİÖŞÜ]/;
const turkceParcalar = anahtarlar
  .filter((k) => k.startsWith('magazaUrun.') && tr[k] !== en[k])
  .flatMap((k) => tr[k].split(/\{\w+\}/))
  .map((s) => s.trim())
  .filter((s) => s.length > 2);

describe('sözlük', () => {
  it('mağaza ürün alanlarının bütün anahtarlarının İngilizcesi var; yer tutucular aynı', () => {
    expect(anahtarlar.length).toBeGreaterThan(40);
    expect(anahtarlar.filter((k) => !en[k])).toEqual([]);
  });

  it('satış birimi adları sözlükten: her birimin iki dilde adı var, imza ve Türkçesi aynı', () => {
    for (const b of SATIS_BIRIMLERI) {
      expect(en[`satisBirimi.${b}`], b).toBeTruthy();
      expect(satisBirimiAdi(b)).toBe(tr[`satisBirimi.${b}`]);
      expect(satisBirimiAdi(b, 'en')).toBe(en[`satisBirimi.${b}`]);
      expect(SATIS_BIRIMI_ADLARI[b]).toEqual({ tr: tr[`satisBirimi.${b}`], en: en[`satisBirimi.${b}`] });
    }
    // Kendi tablosu yok: tek kaynak sözlük
    expect(read('shared/urun-alanlari.ts')).not.toMatch(/'Çift'|'Takım'|'Piece'|'Pair'/);
  });

  it('kapalı ekin metni sözlükten, iki dilde', () => {
    expect(profilEkKapaliMetni('magazaUrun')).toBe(tr['hata.profil_kapali.ek.magazaUrun']);
    expect(profilEkKapaliMetni('magazaUrun', null, 'en')).toBe('Store product details are only used in a store branch');
    // Tek kaynak sözlük: ek tablosunda adın ikinci (okunmayan) kopyası yok; her ekin iki dilde metni var
    for (const ek of PROFIL_EK_ANAHTARLARI) {
      expect(PROFIL_EKLERI[ek]).not.toHaveProperty('ad');
      expect([cevirisiVar('tr', `hata.profil_kapali.ek.${ek}`), cevirisiVar('en', `hata.profil_kapali.ek.${ek}`)]).toEqual([true, true]);
    }
  });

  it('ekran kaynağında bölümün Türkçe metni kalmadı: sözlükten geliyor', () => {
    const kaynak = read('src/pages/admin/MenuAdmin.tsx');
    const bolum = kaynak.slice(kaynak.indexOf('export function magazaHatalari'));
    for (const k of anahtarlar.filter((x) => x.startsWith('magazaUrun.') && !x.startsWith('magazaUrun.kaynak.') && x !== 'magazaUrun.araEtiket')) {
      for (const parca of tr[k].split(/\{\w+\}/).map((s) => s.trim()).filter((s) => s.length >= 8)) expect(bolum, `${k}: ${parca}`).not.toContain(parca);
    }
    expect(kaynak).not.toContain("'Ürün, barkod ya da stok kodu ara'");
    expect(kaynak).not.toContain('`kısa: ${');
    expect(kaynak).not.toContain('`Asil paneli: ${');
    expect(kaynak).not.toContain('SATIS_BIRIMI_ADLARI');
  });
});

describe('ekran (İngilizce)', () => {
  afterEach(() => {
    etkinDiliKur('tr');
    useDil.setState({ dil: 'tr' });
  });
  const dolu: Taslak = { sku: 'PIL-WHT-5070', groupCode: 'PIL-COTTON', saleUnit: 'adet', listPrice: '2290', attributes: [{ name: 'Colour', value: 'White' }, { name: 'Size', value: '50x70' }] };
  const urun = (x: Partial<ProductDTO>) => ({ id: 'p1', name: 'Cotton Pillow', price: 189000, kdvRate: 16, ...x }) as ProductDTO;

  it('Mağaza bilgileri bölümü İngilizce: başlık, alanlar, ipuçları, birimler, nitelik satırları ve iletiler; Türkçe sözcük yok', async () => {
    const { MagazaBilgileri, magazaHatalari } = (await load('src/pages/admin/MenuAdmin.tsx')) as Ekran;
    useDil.setState({ dil: 'en' });
    const enT: Ceviri = (k, d) => cevir('en', k, d);
    const hata = magazaHatalari({ ...dolu, listPrice: '1000', attributes: [...dolu.attributes, { name: 'size', value: '' }] }, 189000, { listPrice: 1, attributes: [] }, enT);
    expect(hata).toEqual({ listError: 'Can’t be lower than the price (if they are equal, no discount is shown)', attrError: 'Each attribute needs both a name and a value' });
    const ciz = (value: Taslak) => renderToStaticMarkup(createElement(MagazaBilgileri, { barcode: '6001234500012', onBarcode: () => {}, value, onChange: () => {}, listError: hata.listError, attrError: hata.attrError }));
    const html = ciz(dolu);
    for (const s of ['>Store details<', '>Barcode<', '>SKU<', 'the store’s product code', '>Group code<', 'links colour and size variants', '>Sales unit<', '>Not set<', '>Piece<', '>Pair<', '>Set<', '>Pack<', '>Metre<', '>Kilogram<', '>List price (₺)<', '>Attributes<', 'placeholder="e.g. Size"', 'placeholder="e.g. King"', 'aria-label="Attribute 2 name"', 'aria-label="Attribute 2 value"', 'aria-label="Remove attribute 2"', 'Add attribute</button>']) {
      expect(html, s).toContain(s);
    }
    const sekiz = ciz({ ...dolu, attributes: Array.from({ length: 8 }, (_, i) => ({ name: `A${i}`, value: 'v' })) });
    expect(sekiz).toContain('Up to 8 attributes</button>');
    for (const h of [html, sekiz]) {
      const metin = metinleri(h);
      expect(metin.filter((s) => TURKCE_HARF.test(s))).toEqual([]);
      expect(turkceParcalar.filter((p) => metin.some((s) => s.includes(p)))).toEqual([]);
    }
    // Türkçede eski metin (bayt bayt: tests/urun-alanlari-tr.test.ts)
    useDil.setState({ dil: 'tr' });
    expect(ciz(dolu)).toContain('>Mağaza bilgileri<');
  });

  it('istemcinin iletileri İngilizce', async () => {
    const { magazaHatalari } = (await load('src/pages/admin/MenuAdmin.tsx')) as Ekran;
    const enT: Ceviri = (k, d) => cevir('en', k, d);
    const hatalari = (listPrice: string, attributes: Taslak['attributes']) => magazaHatalari({ sku: '', groupCode: '', saleUnit: '', listPrice, attributes }, 189000, { listPrice: 1, attributes: [] }, enT);
    expect(hatalari('abc', []).listError).toBe('Couldn’t read the amount');
    expect(hatalari('', [{ name: 'Size', value: 'S' }, { name: 'SIZE', value: 'M' }]).attrError).toBe('The same attribute name can’t be used twice');
  });

  it('listenin ikincil satırı seçili dilde: mağaza kasasında ve (ekranın geri kalanı KS25\'te çevrildiği için) kafe kasasında', async () => {
    const { ProductSource } = (await load('src/pages/admin/MenuAdmin.tsx')) as Ekran;
    useDil.setState({ dil: 'en' });
    const p = urun({ sku: 'PIL-WHT-5070', attributes: [{ name: 'Colour', value: 'White' }], shortName: 'Pillow', posName: 'PILLOW' });
    expect(renderToStaticMarkup(createElement(ProductSource, { p, magaza: true }))).toContain('>Local · PIL-WHT-5070 · White · short: Pillow · Asil panel: PILLOW<');
    expect(renderToStaticMarkup(createElement(ProductSource, { p: urun({ extSource: 'panel' } as Partial<ProductDTO>), magaza: true }))).toContain('>From Asil panel<');
    expect(renderToStaticMarkup(createElement(ProductSource, { p: urun({ extSource: 'laffogato' } as Partial<ProductDTO>), magaza: true }))).toContain('>From website<');
    expect(renderToStaticMarkup(createElement(ProductSource, { p }))).toContain('>Local · short: Pillow · Asil panel: PILLOW<');
  });

  it('arama sözlükten: mağazada barkod ve stok kodu da, kafede ad ve kısa ad (KS25)', () => {
    const kaynak = read('src/pages/admin/MenuAdmin.tsx');
    expect(kaynak).toContain("placeholder={magaza ? t('magazaUrun.ara') : t('urunler.ara')} label={t('magazaUrun.araEtiket')}");
    expect([tr['urunler.ara'], tr['magazaUrun.araEtiket']]).toEqual(['Ürün ya da kısa ad ara', 'Ürün ara']);
    expect(en['urunler.ara']).toBe('Search name or short name');
    expect(tr['magazaUrun.ara']).toBe('Ürün, barkod ya da stok kodu ara');
    expect(en['magazaUrun.ara']).toBe('Name, barcode or SKU');
  });
});

// ─── Sunucunun hataları: Türkçe ileti aynı, istemci koddan çevirir ─────────────────────────────────────────────────────

const KE_VERGI = { varsayilan: 'B', kodlar: [{ kod: 'B', oran: 16 }, { kod: 'C', oran: 0 }, { kod: 'A', oran: 0, muaf: true }] };
const PERAKENDE_KE = { v: 1, ulke: 'KE', isTuru: 'perakende', sektor: 'ev_yasam', paraBirimi: 'KES', yerel: 'en-KE', kesir: 0, dil: 'en', vergi: KE_VERGI, ozellikler: ['barkod', 'mobilpara'] } as const;

let h: Harness;
let client: typeof import('../server/db/client');
beforeAll(async () => {
  h = await startApp();
  client = await import('../server/db/client');
}, 60_000);
afterAll(() => h?.cleanup());

const kategori = () => client.db.select().from(client.schema.categories).all().find((c) => !c.extSource)!.id;
const yeni = (govde: Record<string, unknown>) => h.call<Record<string, unknown>>('patron', 'POST', '/admin/products', { categoryId: kategori(), price: 100000, kdvRate: 16, ...govde });
/** Yanıtın istemcideki hata iletisi, verilen dilde */
const ileti = (r: { status: number; json: Record<string, unknown> }, dil: 'tr' | 'en') => {
  etkinDiliKur(dil);
  try {
    return errorMessage(new ApiError(r.status, r.json.error as string, (r.json.code as string) ?? null, r.json));
  } finally {
    etkinDiliKur('tr');
  }
};

describe('sunucunun hataları (kafe kasası)', () => {
  it('kapalı ek: İngilizcede çevrilir, gövdeye alan eklenmez', async () => {
    const r = await yeni({ name: 'Kafe ürünü', kdvRate: 10, sku: 'K-1' });
    expect(Object.keys(r.json).sort()).toEqual(['code', 'ek', 'error']);
    expect(ileti(r, 'tr')).toBe('Mağaza ürün bilgileri yalnız mağaza şubesinde kullanılır');
    expect(ileti(r, 'en')).toBe('Store product details are only used in a store branch');
  });

  it('doğrulama: kafede kural alanı yok; İngilizcesi iletinin kendisinden', async () => {
    const r = await yeni({ name: 'Kafe ürünü', kdvRate: 10, sku: 'x'.repeat(41) });
    expect(r.json).not.toHaveProperty('kural');
    expect(ileti(r, 'tr')).toBe('Geçersiz alan: sku (En çok 40 harf olmalı)');
    expect(ileti(r, 'en')).toBe('The SKU can be at most 40 characters');
  });
});

describe('sunucunun hataları (mağaza kasası, Kenya)', () => {
  let yastik = '';
  beforeAll(async () => {
    const { profilHaber } = await import('../server/sync/panel-profil');
    expect(['uygulandi', 'ayni']).toContain(profilHaber(PERAKENDE_KE));
    for (const [who, pin] of Object.entries(PINS)) await h.login(who, pin);
    const a = await yeni({ name: 'Cotton Pillow', price: 189000, barcode: '6001234500012', sku: 'PIL-WHT-5070', listPrice: 229000 });
    yastik = a.json.id as string;
    const b = await yeni({ name: 'Duvet Cover', barcode: '6001234500029', sku: 'DUV-KING' });
    const { eq } = await import('drizzle-orm');
    client.db.update(client.schema.products).set({ hidden: true }).where(eq(client.schema.products.id, b.json.id as string)).run();
  });

  it('tekillik: Türkçe ileti aynı, İngilizcesi değer, ürün ve yeriyle', async () => {
    const barkod = await yeni({ name: 'Başka', barcode: '6001234500012' });
    expect(barkod.json).toMatchObject({ code: 'barcode_taken', productId: yastik, deger: '6001234500012', urun: 'Cotton Pillow' });
    expect(barkod.json).not.toHaveProperty('yer');
    expect(ileti(barkod, 'tr')).toBe('Barkod 6001234500012 Cotton Pillow ürününde kullanılıyor; aynı barkod iki üründe olamaz');
    expect(ileti(barkod, 'en')).toBe('Barcode 6001234500012 is already used by Cotton Pillow; two products can’t share a barcode');
    const gizli = await yeni({ name: 'Başka', sku: 'duv-king' });
    expect(gizli.json).toMatchObject({ code: 'sku_taken', deger: 'DUV-KING', urun: 'Duvet Cover', yer: 'gizli' });
    expect(ileti(gizli, 'en')).toBe('SKU DUV-KING is already used by Duvet Cover (hidden on the till); two products can’t share an SKU');
    // Yer tutucusu dolmayan yanıt (alanları göndermeyen eski sunucu) çevrilmez: Türkçe ileti kalır
    expect(ileti({ status: 409, json: { error: 'Barkod 1 X ürününde kullanılıyor', code: 'barcode_taken' } }, 'en')).toBe('Barkod 1 X ürününde kullanılıyor');
    // Ürün adı ya da kod süslü parantez taşısa da çevrilir: eksik yer tutucu doldurulmuş metinde değil şablonda aranır
    await yeni({ name: 'Throw {XL}', barcode: '6001111', sku: 'RUG-{A}' });
    const suslu = await yeni({ name: 'Başka', barcode: '6001111' });
    expect(suslu.json).toMatchObject({ code: 'barcode_taken', deger: '6001111', urun: 'Throw {XL}' });
    expect(ileti(suslu, 'tr')).toBe('Barkod 6001111 Throw {XL} ürününde kullanılıyor; aynı barkod iki üründe olamaz');
    expect(ileti(suslu, 'en')).toBe('Barcode 6001111 is already used by Throw {XL}; two products can’t share a barcode');
    const susluKod = await yeni({ name: 'Başka', sku: 'rug-{a}' });
    expect(susluKod.json).toMatchObject({ code: 'sku_taken', deger: 'RUG-{A}' });
    expect(ileti(susluKod, 'en')).toBe('SKU RUG-{A} is already used by Throw {XL}; two products can’t share an SKU');
  });

  it('liste fiyatı: İngilizcede tutarlar şubenin parasıyla', async () => {
    const r = await h.call<Record<string, unknown>>('patron', 'PATCH', `/admin/products/${yastik}`, { listPrice: 150000 });
    expect(r.json).toMatchObject({ code: 'list_price_below_price', listPrice: 150000, price: 189000 });
    expect(ileti(r, 'en')).toBe('The list price (KES 1,500) can’t be lower than the price (KES 1,890): raise the list price or clear it (if they are equal, no discount is shown)');
  });

  it('doğrulama: kural alanı (validation çeşidi) çevrilir; Türkçesi sunucunun iletisiyle aynı', async () => {
    const vakalar: [Record<string, unknown>, DilAnahtari, string][] = [
      [{ sku: 'x'.repeat(41) }, 'hata.validation.stokKoduUzun', 'The SKU can be at most 40 characters'],
      [{ groupCode: 'x'.repeat(41) }, 'hata.validation.grupKoduUzun', 'The group code can be at most 40 characters'],
      [{ attributes: [{ name: 'Size', value: 'S' }, { name: 'SIZE', value: 'M' }] }, 'hata.validation.nitelikTekrar', 'The same attribute name can’t be used twice'],
      [{ saleUnit: 'galon' }, 'hata.validation.satisBirimi', 'Unknown sales unit “galon”; choose one from the list'],
    ];
    for (const [govde, anahtar, ingilizce] of vakalar) {
      const r = await h.call<Record<string, unknown>>('patron', 'PATCH', `/admin/products/${yastik}`, govde);
      expect([r.status, r.json.code, r.json.kural]).toEqual([422, 'validation', anahtar.split('.').pop()]);
      expect(r.json.error).toBe(cevir('tr', anahtar, { deger: 'galon' }));
      expect(ileti(r, 'en')).toBe(ingilizce);
    }
    // Kuralsız doğrulama (sınır Zod'un kendisinden): Türkçe metin aynı; İngilizcede cümle sözlükten, alanın yolu ve Zod'un
    // iletisiyle (KS09)
    const dokuz = await h.call<Record<string, unknown>>('patron', 'PATCH', `/admin/products/${yastik}`, { attributes: Array.from({ length: 9 }, (_, i) => ({ name: `A${i}`, value: 'v' })) });
    expect(dokuz.json).not.toHaveProperty('kural');
    expect(dokuz.json.error).toBe('Geçersiz alan: attributes (Too big: expected array to have <=8 items)');
    expect(ileti(dokuz, 'tr')).toBe(dokuz.json.error);
    expect(ileti(dokuz, 'en')).toBe('Invalid field: attributes (Too big: expected array to have <=8 items)');
  });
});
