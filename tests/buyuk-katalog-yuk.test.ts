import { gzipSync } from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ProductDTO } from '@shared/types';
import { KATEGORILER, katalogSatirlari, MAGAZA_PROFILI } from '../scripts/olcum/katalog';
import { type Harness, PINS, startApp } from './harness';

/**
 * Büyük katalog, ilk açılış yükü (KP-14; ölçüm ve hedef docs/olcum/KP-14-buyuk-katalog.md). "10.000 üründe ilk açılışta
 * ≤ 400 KB gzip" hedefi ürün başına ham bayt sınırıyla tutulmuyordu: 10.000 × 760 bayt, ölçülen sıkıştırmayla ~421 KB eder
 * (inceleme, 11 Ara 2026). Bu yüzden hedefin kendisi ölçülür: ölçüm betiğinin katalog üreticisiyle (`katalogSatirlari`,
 * belirlenimci) 10.000 ürünlü mağaza kasası kurulur ve açılış verisiyle ürün listesinin gzip boyutu iki yetkide (maliyet
 * gören ve görmeyen) sınırlanır (`SINIR`). Süre ölçülmez (belirlenimci: aynı katalog, aynı bayt). Ürün kaydına alan eklenirse ve sınır
 * aşılırsa hedef bilerek yeniden ölçülür ve belge güncellenir
 */

/**
 * Sınırlar, 10.000 üründe, gzip. Kasiyer (maliyetsiz liste; satış ekranını her gün açan): ilk açılışta ≤ 400 KB ve ürün başına
 * ≤ 39 bayt (ölçüm ~378 KB ve ~38,0; 10.000 × 39 + açılış verisi ≈ 394 KB). Maliyet gören (patron, müdür; liste `no-store`,
 * her açılışta iner): maliyet alanı ürün başına ~5 bayt gzip ekler, ≤ 450 KB ve ≤ 45 bayt (ölçüm ~430 KB ve ~43,3)
 */
const SINIR = {
  kasa: { ilkAcilis: 400 * 1024, urunBasina: 39 },
  patron: { ilkAcilis: 450 * 1024, urunBasina: 45 },
} as const;
const N = 10_000;

let h: Harness;
beforeAll(async () => {
  h = await startApp();
  const { profilHaber } = await import('../server/sync/panel-profil');
  expect(['uygulandi', 'ayni']).toContain(profilHaber(MAGAZA_PROFILI));
  for (const [who, pin] of Object.entries(PINS)) await h.login(who, pin).catch(() => undefined);
  const { schema, tx } = await import('../server/db/client');
  const { ulid } = await import('../server/lib/ids');
  const satirlar = katalogSatirlari(N);
  tx((t) => {
    const kat = KATEGORILER.map((name, i) => ({ id: ulid(), name, sort: 100 + i, active: true }));
    t.insert(schema.categories).values(kat).run();
    for (let i = 0; i < satirlar.length; i += 500) {
      t.insert(schema.products)
        .values(
          satirlar.slice(i, i + 500).map((s, j) => ({
            id: ulid(),
            categoryId: kat[s.kategori]!.id,
            name: s.name,
            price: s.price,
            listPrice: s.listPrice,
            cost: s.cost,
            kdvRate: 16,
            barcode: s.barcode,
            sku: s.sku,
            groupCode: s.groupCode,
            attributes: JSON.stringify(s.attributes),
            saleUnit: s.saleUnit,
            sort: 1000 + i + j,
          })),
        )
        .run();
    }
  });
}, 60_000);
afterAll(() => h.cleanup());

const gzip = (metin: string) => gzipSync(metin).length;

describe('10.000 ürünlü mağaza kasasının ilk açılışı', () => {
  for (const kim of ['kasa', 'patron'] as const) {
    const sinir = SINIR[kim];
    it(`${kim}: açılış verisi + ürün listesi ≤ ${sinir.ilkAcilis / 1024} KB gzip, ürün başına ≤ ${sinir.urunBasina} bayt gzip`, async () => {
      const acilis = await h.call<Record<string, unknown>>(kim, 'GET', '/bootstrap');
      expect(acilis.json).not.toHaveProperty('products');
      const liste = await h.call<{ products: ProductDTO[] }>(kim, 'GET', '/urunler');
      expect(liste.status).toBe(200);
      const urunler = liste.json.products;
      expect(urunler.length).toBeGreaterThanOrEqual(N);
      expect(urunler.some((p) => 'cost' in p)).toBe(kim === 'patron');
      const listeMetni = JSON.stringify(liste.json);
      const toplam = gzip(JSON.stringify(acilis.json)) + gzip(listeMetni);
      expect(toplam, `ilk açılış ${(toplam / 1024).toFixed(1)} KB gzip`).toBeLessThanOrEqual(sinir.ilkAcilis);
      expect(gzip(listeMetni) / urunler.length).toBeLessThanOrEqual(sinir.urunBasina);
    });
  }
});
