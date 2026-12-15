import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { LiveEvent } from '@shared/events';
import { type Harness, startApp } from './harness';

/**
 * Türkiye kilidi, büyük katalog (KP-14; docs/09-KENYA-PERAKENDE.md §3.3 kural 1): koşullu ürün yükü, barkodla ürün ucu ve
 * sunucuda arama profili varsayılan (Türkiye kafesi) kasada hiçbir yanıtı değiştirmez. Beklenen dosya
 * (tests/fixtures/buyuk-katalog-tr.golden.json) bu işten ÖNCEKİ kodla (islem-kodu dalının ucu) üretildi; yalnız bilerek
 * yeniden üretilir: ASILPOS_GOLDEN=1 npx vitest run --project node tests/buyuk-katalog-tr-sabit.test.ts
 *
 * Sabitlenenler: açılış verisinin TAMAMI (ürün listesi dahil; maliyet gören patron ve görmeyen kasiyer) ve başlıkları
 * (ETag yok, önbellek yok), Yönetim › Ürünler'in okuduğu liste, ürün değişince yayılan canlı olay ve olaydan sonra yeniden
 * çekilen açılış verisi. Değişen tek alan sunucu saati (`serverTime`, 0 yazılır); kimlikler (ulid) görüldükleri sırayla `#n`
 */

const DOSYA = new URL('./fixtures/buyuk-katalog-tr.golden.json', import.meta.url);
const URET = process.env.ASILPOS_GOLDEN === '1';

let h: Harness;
beforeAll(async () => {
  h = await startApp();
});
afterAll(() => h.cleanup());

function kimliksiz(v: unknown): unknown {
  const ids = new Map<string, string>();
  const ulid = /^[0-9A-HJKMNP-TV-Z]{26}$/;
  const gez = (x: unknown): unknown => {
    if (typeof x === 'string' && ulid.test(x)) return ids.get(x) ?? ids.set(x, `#${ids.size}`).get(x);
    if (Array.isArray(x)) return x.map(gez);
    if (x && typeof x === 'object') return Object.fromEntries(Object.entries(x).map(([k, y]) => [k, k === 'serverTime' ? 0 : gez(y)]));
    return x;
  };
  return gez(v);
}

async function acilis(kim: string) {
  const r = await h.call<Record<string, unknown>>(kim, 'GET', '/bootstrap');
  return { status: r.status, etag: r.headers.get('etag'), cacheControl: r.headers.get('cache-control'), govde: r.json };
}

describe('profili varsayılan kasada büyük katalog işi hiçbir yanıtı değiştirmez', () => {
  it('açılış verisi (iki yetki), ürün listesi, menü olayı ve olaydan sonraki açılış verisi dosyayla aynı', async () => {
    const cikti: Record<string, unknown> = {};
    cikti.acilisPatron = await acilis('patron');
    cikti.acilisKasa = await acilis('kasa');
    cikti.yonetimListesi = (await h.ok<{ products: unknown[] }>('patron', 'GET', '/admin/menu')).products;

    // Ürün değişince yayılan olay (istemci `menu` konusunda açılış verisini yeniden çeker: src/lib/live.ts)
    const { bus } = await import('../server/lib/events');
    const olaylar: string[] = [];
    const dinle = (e: LiveEvent) => olaylar.push(`${e.topic}:${e.kind}`);
    bus.on('event', dinle);
    const kat = (await h.ok<{ categories: { id: string; extSource: string | null }[] }>('patron', 'GET', '/admin/menu')).categories.find((c) => !c.extSource)!.id;
    const yeni = await h.ok<{ id: string }>('patron', 'POST', '/admin/products', { categoryId: kat, name: 'Sabit katalog ürünü', price: 9000, kdvRate: 10, barcode: '8690000000031' });
    await h.ok('patron', 'PATCH', `/admin/products/${yeni.id}`, { price: 9500 });
    bus.off('event', dinle);
    cikti.olaylar = olaylar;
    cikti.olaydanSonraPatron = await acilis('patron');
    cikti.olaydanSonraKasa = await acilis('kasa');

    const metin = `${JSON.stringify(kimliksiz(cikti), null, 2)}\n`;
    // Dosya yalnız bilerek yazılır: kaybolan dosya o anki (belki bozuk) çıktıyla sessizce yeniden üretilmez (inceleme, 11 Ara 2026)
    if (URET) writeFileSync(DOSYA, metin);
    expect(existsSync(DOSYA), 'beklenen dosya yok: tests/fixtures/buyuk-katalog-tr.golden.json (yalnız ASILPOS_GOLDEN=1 ile üretilir)').toBe(true);
    expect(metin).toBe(readFileSync(DOSYA, 'utf8'));
  });
});
