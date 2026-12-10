import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Harness, startApp } from './harness';

/**
 * Türkiye kilidi, ürün kaydı (KP-13; docs/09-KENYA-PERAKENDE.md §3.3 kural 1): mağaza ürün alanları (stok kodu, grup kodu,
 * nitelikler, satış birimi, liste fiyatı) profili varsayılan (Türkiye kafesi) kasada hiçbir yanıtı değiştirmez. Beklenen
 * dosya (tests/fixtures/urun-varsayilan.golden.json) alanlardan ÖNCEKİ kodla üretildi; yalnız bilerek yeniden üretilir:
 * ASILPOS_GOLDEN=1 npx vitest run --project node tests/urun-alanlari-sabit.test.ts
 *
 * Sabitlenenler: açılış verisindeki ürün kayıtları (maliyet gören ve görmeyen rol), Yönetim › Ürünler'in okuduğu liste,
 * ürün yazma uçlarının (POST ve PATCH /admin/products, ürün silme) yanıtı ve yazılan ürünün kaydı, barkodla iki ürün
 * (kafe kasasında barkod tekil değil), barkod doğrulamasının ret yanıtı. Kimlikler (ulid) görüldükleri sırayla `#n` olur
 */

const DOSYA = new URL('./fixtures/urun-varsayilan.golden.json', import.meta.url);
const URET = process.env.ASILPOS_GOLDEN === '1';

let h: Harness;
beforeAll(async () => {
  h = await startApp();
});
afterAll(() => h.cleanup());

/** ulid'leri görüldükleri sırayla `#n`'ye çevirir: dosya her koşuda aynı */
function kimliksiz(v: unknown): unknown {
  const ids = new Map<string, string>();
  const ulid = /^[0-9A-HJKMNP-TV-Z]{26}$/;
  const gez = (x: unknown): unknown => {
    if (typeof x === 'string' && ulid.test(x)) return ids.get(x) ?? ids.set(x, `#${ids.size}`).get(x);
    if (Array.isArray(x)) return x.map(gez);
    if (x && typeof x === 'object') return Object.fromEntries(Object.entries(x).map(([k, y]) => [k, gez(y)]));
    return x;
  };
  return gez(v);
}

describe('profili varsayılan kasada ürün kaydının biçimi değişmez', () => {
  it('açılış verisi, ürün listesi ve ürün yazma uçları dosyayla aynı', async () => {
    const cikti: Record<string, unknown> = {};
    const boot = async (kim: string) => (await h.ok<{ products: unknown[] }>(kim, 'GET', '/bootstrap')).products;
    cikti.acilisPatron = await boot('patron');
    cikti.acilisKasa = await boot('kasa');
    cikti.yonetimListesi = (await h.ok<{ products: unknown[] }>('patron', 'GET', '/admin/menu')).products;

    const kat = (await h.ok<{ categories: { id: string; extSource: string | null }[] }>('patron', 'GET', '/admin/menu')).categories.find((c) => !c.extSource)!.id;
    const yaz: Record<string, unknown> = {};
    const kayit = async (r: { status: number; json: unknown }) => ({ status: r.status, json: r.json });
    const yeni = await h.call<{ id: string }>('patron', 'POST', '/admin/products', { categoryId: kat, name: 'Sabit ürün', price: 12000, kdvRate: 10, barcode: '8690000000017', shortName: 'Sabit', posName: 'SABIT URUN' });
    yaz.post = await kayit(yeni);
    const ikinci = await h.call<{ id: string }>('patron', 'POST', '/admin/products', { categoryId: kat, name: 'Aynı barkodlu ürün', price: 5000, kdvRate: 10, barcode: '8690000000017' });
    yaz.postAyniBarkod = await kayit(ikinci);
    yaz.patch = await kayit(await h.call('patron', 'PATCH', `/admin/products/${yeni.json.id}`, { price: 13000, barcode: '8690000000024', favorite: true }));
    yaz.patchBarkodBosalt = await kayit(await h.call('patron', 'PATCH', `/admin/products/${ikinci.json.id}`, { barcode: null }));
    yaz.patchUzunBarkod = await kayit(await h.call('patron', 'PATCH', `/admin/products/${yeni.json.id}`, { barcode: 'x'.repeat(41) }));
    yaz.patchBos = await kayit(await h.call('patron', 'PATCH', `/admin/products/${yeni.json.id}`, {}));
    const sonra = (await h.ok<{ products: { id: string }[] }>('patron', 'GET', '/bootstrap')).products;
    yaz.yazilanUrunler = sonra.filter((p) => p.id === yeni.json.id || p.id === ikinci.json.id);
    yaz.sil = await kayit(await h.call('patron', 'DELETE', `/admin/products/${ikinci.json.id}`));
    cikti.yazma = yaz;

    const metin = `${JSON.stringify(kimliksiz(cikti), null, 2)}\n`;
    if (URET || !existsSync(DOSYA)) writeFileSync(DOSYA, metin);
    expect(metin).toBe(readFileSync(DOSYA, 'utf8'));
  });
});
