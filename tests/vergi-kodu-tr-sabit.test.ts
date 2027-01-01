import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createElement, type FC } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TEL_KAYNAK } from '@shared/eski-adlar';
import type { BootstrapDTO, OrderDTO, ProductDTO, ZSummary } from '@shared/types';
import { type Harness, PINS, startApp } from './harness';

/**
 * Türkiye kilidi, vergi kodu (KP-6b; docs/09-KENYA-PERAKENDE.md §3.3 kural 1): kaleme vergi kodunun dondurulması ve kod
 * anahtarlı KDV dökümü profili varsayılan (Türkiye kafesi) kasada hiçbir çıktıyı değiştirmez. Üç farklı oranlı (%0, %10,
 * %20) kalemle satış, kalem ve adisyon indirimi, kalem iptali, ikram, başka masaya taşıma, birleştirme, kısmi iade, açık adisyon iptali,
 * ara rapor (X) ve gün sonu (Z): yanıtlar (ürün yazımı, açılış verisindeki ürünler, adisyonlar), adisyonların saklı
 * toplamları (`orders.totals`), Raporlar özeti, gün sonu verisi, fiş HTML'leri (adisyon, işyeri nüshası, X ve Z), Asil
 * yönetim paneline giden gün yükü (`z.vat[]` dahil) ve AsilPOS Uzaktan'a giden gün raporu. Beklenen dosya
 * (tests/fixtures/vergi-kodu-tr.golden.json) vergi kodundan ÖNCEKİ kodla (stok-defteri d9c3f20) üretildi; yalnız
 * bilerek yeniden üretilir: ASILPOS_GOLDEN=1 npx vitest run --project node tests/vergi-kodu-tr-sabit.test.ts.
 * Kimlikler (ulid) görüldükleri sırayla `#n`, anlar ve tarihler yer tutucu olur; telin kaynak değeri (`TEL_KAYNAK`, eski ad)
 * adıyla yazılır, dosya eski adı taşımaz (tests/asilpos-adi.test.ts)
 */

const DOSYA = new URL('./fixtures/vergi-kodu-tr.golden.json', import.meta.url);
const URET = process.env.ASILPOS_GOLDEN === '1';

let h: Harness;
beforeAll(async () => {
  h = await startApp();
});
afterAll(() => h.cleanup());

const ULID = /[0-9A-HJKMNP-TV-Z]{26}/g;

/** Kimlik, an ve tarihleri yer tutucuya çevirir: dosya her koşuda ve her gün aynı */
function sabitle(v: unknown): unknown {
  const ids = new Map<string, string>();
  const kimlik = (x: string) => ids.get(x) ?? ids.set(x, `#${ids.size}`).get(x)!;
  const metin = (s: string) =>
    s
      .replace(ULID, kimlik)
      .replace(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})?/g, 'ISO')
      .replace(/\d{4}-\d{2}-\d{2}/g, 'TARIH')
      .replace(/\d{1,2}\.\d{1,2}\.\d{4}/g, 'TARIH')
      .replace(/\b\d{2}:\d{2}(:\d{2})?\b/g, 'SAAT')
      .replace(/\b1[6-9]\d{11}\b/g, 'AN')
      // Ayın 1'inde bugünün kıyası geçen hafta değil önceki aydır (comparison): etiket koşunun gününe bağlı, KDV'yle ilgisiz
      .replace('önceki ayın aynı günleri', 'geçen haftanın aynı günleri');
  const gez = (x: unknown): unknown => {
    if (x === TEL_KAYNAK) return 'TEL_KAYNAK';
    if (typeof x === 'string') return metin(x);
    if (typeof x === 'number' && Number.isInteger(x) && x > 1_600_000_000_000 && x < 2_200_000_000_000) return 'AN';
    if (Array.isArray(x)) return x.map(gez);
    if (x && typeof x === 'object') return Object.fromEntries(Object.entries(x).map(([k, y]) => [metin(k), gez(y)]));
    return x;
  };
  return gez(v);
}

type Props = Record<string, unknown>;
const PRINT = '../src/lib/print';
type Print = Record<'BillReceipt' | 'StoreCopyReceipt' | 'ZReceipt', FC<Props>>;

describe('profili varsayılan kasada KDV dökümü, fiş, Z ve gün yükü değişmez (vergi kodu yok)', () => {
  it('yanıtlar, saklı toplamlar, raporlar, fişler ve yükler dosyayla aynı', async () => {
    const adimlar: { ad: string; status: number; json: unknown }[] = [];
    const yap = async <T = OrderDTO>(ad: string, kim: string, method: string, path: string, body?: unknown) => {
      const r = await h.call<T>(kim, method, path, body);
      adimlar.push({ ad, status: r.status, json: r.json });
      if (r.status !== 200) throw new Error(`${ad}: ${r.status} ${JSON.stringify(r.json)}`);
      return r.json;
    };
    const tur = (kind: string) => h.boot.paymentMethods.find((m) => m.kind === kind)!;
    const kategori = h.boot.categories[0]!;

    // Ürünler: %0 ve %20 (seed'in satılan ürünleri %10); yazım yanıtları da sabitlenir
    const su = await yap<ProductDTO>('%0 ürün', 'patron', 'POST', '/admin/products', { categoryId: kategori.id, name: 'Sabit su', price: 2500, kdvRate: 0 });
    const kek = await yap<ProductDTO>('%20 ürün', 'patron', 'POST', '/admin/products', { categoryId: kategori.id, name: 'Sabit kek', price: 9000, kdvRate: 20 });
    await yap('oran değişimi', 'patron', 'PATCH', `/admin/products/${kek.id}`, { kdvRate: 10 });
    await yap('oran geri', 'patron', 'PATCH', `/admin/products/${kek.id}`, { kdvRate: 20 });
    const boot = await yap<BootstrapDTO>('açılış verisi', 'kasa', 'GET', '/bootstrap');
    const latte = boot.products.find((p) => p.name === 'Latte')!;
    const urunler = boot.products.filter((p) => [su.id, kek.id, latte.id].includes(p.id));

    await yap('gün açılır', 'kasa', 'POST', '/cash/day/open', { openingCash: 50000 });
    const masalar = boot.tables.filter((t) => t.kind !== 'oda');

    // A: tezgâh, üç oran; kalem indirimi, adisyon indirimi, iki ödeme, kısmi iade
    const a = await yap('A açılır', 'kasa', 'POST', '/orders', { type: 'tezgah' });
    let aK = await yap('A kalemler', 'kasa', 'POST', `/orders/${a.id}/items`, { items: [{ productId: latte.id, qty: 2 }, { productId: su.id, qty: 3 }, { productId: kek.id, qty: 2 }] });
    const kekA = aK.items.find((i) => i.productId === kek.id)!;
    aK = await yap('A kalem indirimi', 'mudur', 'POST', `/orders/${a.id}/items/${kekA.id}/discount`, { type: 'amount', value: 1500, reason: 'Dünkü' });
    aK = await yap('A adisyon indirimi', 'mudur', 'POST', `/orders/${a.id}/discount`, { type: 'percent', value: 10, reason: 'Öğrenci' });
    await yap('A nakit parça', 'kasa', 'POST', `/orders/${a.id}/payments`, { methodId: tur('nakit').id, amount: 10000 });
    await yap('A kart kalan', 'kasa', 'POST', `/orders/${a.id}/payments`, { methodId: tur('kart').id, amount: aK.total - 10000 });
    await yap('A kısmi iade', 'kasa', 'POST', `/orders/${a.id}/refund-items`, { items: [{ itemId: kekA.id, qty: 1 }], reason: 'Bayat', approverPin: PINS.mudur });
    const aSon = await yap('A döküm', 'patron', 'GET', `/orders/${a.id}`);

    // B: masa; kalem iptali, ikram, başka masaya taşıma (kalem kopyalanır), ödeme ve kapanış
    const b = await yap('B açılır', 'garson', 'POST', '/orders', { type: 'masa', tableId: masalar[0]!.id, guests: 2 });
    const bK = await yap('B kalemler', 'garson', 'POST', `/orders/${b.id}/items`, { items: [{ productId: latte.id, qty: 2 }, { productId: su.id, qty: 2 }, { productId: kek.id, qty: 3 }] });
    await yap('B kalem iptali', 'mudur', 'POST', `/orders/${b.id}/items/${bK.items.find((i) => i.productId === su.id)!.id}/void`, { qty: 1, reason: 'Yanlış giriş' });
    await yap('B ikram', 'mudur', 'POST', `/orders/${b.id}/items/${bK.items.find((i) => i.productId === latte.id)!.id}/comp`, { qty: 1, reason: 'Doğum günü' });
    const tasi = await yap<{ source: OrderDTO; target: OrderDTO }>('B kek taşınır', 'kasa', 'POST', `/orders/${b.id}/transfer`, {
      items: [{ itemId: bK.items.find((i) => i.productId === kek.id)!.id, qty: 1 }],
      tableId: masalar[1]!.id,
      approverPin: PINS.mudur,
    });
    const bOde = await yap('B döküm', 'kasa', 'GET', `/orders/${b.id}`);
    await yap('B kart', 'kasa', 'POST', `/orders/${b.id}/payments`, { methodId: tur('kart').id, amount: bOde.total - bOde.paid });
    const bSon = await yap('B son', 'kasa', 'GET', `/orders/${b.id}`);
    // D: başka masa, taşınan adisyona birleştirilir
    const d = await yap('D açılır', 'garson', 'POST', '/orders', { type: 'masa', tableId: masalar[2]!.id, guests: 1 });
    await yap('D kalemler', 'garson', 'POST', `/orders/${d.id}/items`, { items: [{ productId: su.id, qty: 1 }, { productId: kek.id, qty: 1 }] });
    const t = await yap('D birleşir', 'mudur', 'POST', `/orders/${tasi.target.id}/merge`, { sourceOrderId: d.id, approverPin: PINS.mudur });
    await yap('T nakit', 'kasa', 'POST', `/orders/${t.id}/payments`, { methodId: tur('nakit').id, amount: t.total - t.paid });

    // C: açık adisyon iptali
    const c = await yap('C açılır', 'kasa', 'POST', '/orders', { type: 'tezgah' });
    await yap('C kalemler', 'kasa', 'POST', `/orders/${c.id}/items`, { items: [{ productId: kek.id, qty: 1 }, { productId: su.id, qty: 1 }] });
    await yap('C iptal', 'mudur', 'POST', `/orders/${c.id}/cancel`, { reason: 'Vazgeçti' });

    // Ürünün oranı satıştan sonra değişir: satılmış kalemin oranı ve döküm değişmez
    await yap('satış sonrası oran', 'patron', 'PATCH', `/admin/products/${su.id}`, { kdvRate: 10 });

    const x = await yap<{ summary: ZSummary }>('ara rapor (X)', 'mudur', 'GET', '/cash/day');
    const rapor = await yap('Raporlar özeti', 'patron', 'GET', '/reports/summary');
    const kapanis = await yap<{ summary?: ZSummary }>('gün sonu', 'mudur', 'POST', '/cash/day/close', { countedCash: x.summary.expectedCash });
    await new Promise((r) => setTimeout(r, 300));

    const { db, schema } = await import('../server/db/client');
    const toplamlar = db
      .select({ no: schema.orders.no, status: schema.orders.status, total: schema.orders.total, totals: schema.orders.totals })
      .from(schema.orders)
      .all()
      .sort((p, q) => p.no - q.no);
    const gun = db.select().from(schema.businessDays).all().at(-1)!;
    const gunYuku = await yap('panele gün yükü', 'patron', 'GET', `/sync/lafmaliyet/gun/${gun.id}`);
    const { buildDayReport } = await import('../server/sync/cloud-reports');
    // Uzaktan'ın gün raporu; saate bağlı alanlar (kapanış dakikası, saatlik dökümler, hazırlık süreleri) dışarıda: KDV'yle ilgisiz, koşunun saatiyle değişir
    const { closes: _c, hours: _h, clock: _k, x: _x, ...uzaktan } = buildDayReport(gun.date)!;
    const z = kapanis.summary!;

    const p = (await import(/* @vite-ignore */ PRINT)) as Print;
    const sizeLabel = (s: string) => boot.settings.sizeLabels[s as 'M' | 'L'] ?? s;
    const kapanisAni = Date.parse('2026-10-27T00:12:00+03:00');
    const html = (comp: FC<Props>, props: Props) => renderToStaticMarkup(createElement(comp, props));
    const fisler = {
      adisyonA: html(p.BillReceipt, { order: aSon, boot, sizeLabel }),
      adisyonB: html(p.BillReceipt, { order: bSon, boot, sizeLabel }),
      isyeriA: html(p.StoreCopyReceipt, { order: aSon, boot, payments: aSon.payments, cashier: 'Kasa', at: 0 }),
      araRapor: html(p.ZReceipt, { boot, date: '2026-10-26', zNo: 7, s: x.summary, closedAt: null }),
      gunSonu: html(p.ZReceipt, { boot, date: '2026-10-26', zNo: 7, s: z, closedAt: kapanisAni }),
    };

    // Girdi gerçekten üç oran taşıyor
    expect(x.summary.kdv.map((k) => k.rate)).toEqual([0, 10, 20]);
    expect(fisler.gunSonu).toContain('%20 /');

    const metin = `${JSON.stringify(sabitle({ urunler, adimlar, toplamlar, rapor, gunYuku, uzaktan, fisler }), null, 1)}\n`;
    if (URET || !existsSync(DOSYA)) writeFileSync(DOSYA, metin);
    expect(metin).toBe(readFileSync(DOSYA, 'utf8'));
  });
});
