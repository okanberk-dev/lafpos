import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { OrderDTO } from '@shared/types';
import { type Harness, PINS, startApp } from './harness';

/**
 * Türkiye kilidi, panelden stok belgesi (KP-16b; docs/03-ENTEGRASYON.md §4l "Yokken", docs/09-KENYA-PERAKENDE.md §3.3
 * kural 1): profili varsayılan (kafe) kasanın panele sorduğu bağlantı sorusu bayt bayt aynıdır (sorguda `stok` yok), panelin
 * yanıtına bir gün `stok` alanı girse de kafe kasası onu okumaz, istek düzeni değişmez (stok belgesi, sonuç, durum,
 * uygulandı ve özet uçlarına hiç gidilmez) ve kasanın kalıcı durumu (`sync_state`, giden kutusu, stok tabloları) aynı kalır.
 * Beklenen dosya (tests/fixtures/stok-belgesi-kafe.golden.json) KP-16b'den ÖNCEKİ kodla (taban: `buyuk-katalog` ile
 * `stok-belgesi` sözleşmesinin birleşimi) üretildi; yalnız bilerek yeniden üretilir:
 * ASILPOS_GOLDEN=1 npx vitest run --project node tests/stok-belgesi-kafe-sabit.test.ts
 * Sonradan bilerek değişen tek satır: gün sonundaki maliyet isteği `v=2` söyler (§4.1, siteye bağlı olmayan panel ürünleri).
 *
 * Kurulu sürümün adı ve derleme numarası (`ksurum`, `kbuild`) yer tutucudur: sürüm artışı bu dosyayı değiştirmez.
 * Satış, iptal, iade ve gün sonunun stok etkisi ayrıca tests/stok-kafe-sabit.test.ts'te sabittir.
 */

const DOSYA = new URL('./fixtures/stok-belgesi-kafe.golden.json', import.meta.url);
const URET = process.env.ASILPOS_GOLDEN === '1';
const PANEL = 'https://ladmin.example.test';

let h: Harness;
const istekler: string[] = [];
const gercekFetch = globalThis.fetch;

/** Panelin bağlantı yanıtı: kafe şubesine bugün `stok` gitmez; gitse de kafe kasası okumamalı */
const BAGLANTI = {
  ok: true,
  surum: '0123456789abcdef',
  baglanti: {},
  stok: { isaret: '7', v: 1 },
};

beforeAll(async () => {
  h = await startApp();
  const { env } = await import('../server/env');
  Object.assign(env, { lafmaliyetUrl: PANEL, lafmaliyetToken: 'l'.repeat(40) });
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    const method = (init?.method ?? 'GET').toUpperCase();
    if (url.origin !== PANEL) {
      istekler.push(`${method} ${url.origin} (panel dışı)`);
      throw new TypeError('fetch failed');
    }
    // Sorgu bayt bayt; yalnız kurulu sürümün değerleri yer tutucu
    const q = new URLSearchParams(url.search);
    if (q.has('ksurum')) q.set('ksurum', 'KSURUM');
    if (q.has('kbuild')) q.set('kbuild', 'KBUILD');
    istekler.push(`${method} ${url.pathname}${[...q.keys()].length ? `?${q.toString()}` : ''}`);
    if (url.pathname === '/api/panel/pos/baglanti') return Response.json(BAGLANTI);
    return new Response(null, { status: 404 });
  }) as typeof fetch;
});
afterAll(() => {
  globalThis.fetch = gercekFetch;
  h.cleanup();
});

const bekle = async () => {
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 20));
};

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
      .replace(/\b1[6-9]\d{11}\b/g, 'AN');
  const gez = (x: unknown): unknown => {
    if (typeof x === 'string') return metin(x);
    if (typeof x === 'number' && Number.isInteger(x) && x > 1_600_000_000_000 && x < 2_200_000_000_000) return 'AN';
    if (Array.isArray(x)) return x.map(gez);
    if (x && typeof x === 'object') return Object.fromEntries(Object.entries(x).map(([k, y]) => [metin(k), gez(y)]));
    return x;
  };
  return gez(v);
}

describe('profili varsayılan kasada panelden stok belgesi yok: bağlantı sorusu, istek düzeni ve durum aynı', () => {
  it('sorgu, istekler ve kalıcı durum dosyayla aynı', async () => {
    const adim: Record<string, string[]> = {};
    const kaydet = (ad: string) => {
      adim[ad] = istekler.splice(0);
    };
    const urun = (ad: string) => h.boot.products.find((p) => p.name === ad)!;
    const tur = (kind: string) => h.boot.paymentMethods.find((m) => m.kind === kind)!;
    const { connectionsTick } = await import('../server/sync/baglanti-dagitim');

    // 1. Bağlantı sorusu (gün kapalı): yanıtta `stok` var, kafe kasası okumaz, belge listesine gitmez
    await connectionsTick();
    await bekle();
    kaydet('bağlantı sorusu, gün kapalı');

    // 2. Gün açılır, satış, iade, gün sonu: panele giden yalnız bugünküler (gün yükü), stok ucu yok
    const ok = async <T = OrderDTO>(kim: string, method: string, path: string, body?: unknown) => {
      const r = await h.call<T>(kim, method, path, body);
      expect(r.status, `${method} ${path}`).toBe(200);
      return r.json;
    };
    await ok('kasa', 'POST', '/cash/day/open', { openingCash: 50000 });
    await bekle();
    kaydet('gün açılır');
    const a = await ok('kasa', 'POST', '/orders', { type: 'tezgah' });
    const aK = await ok('kasa', 'POST', `/orders/${a.id}/items`, { items: [{ productId: urun('Latte').id, qty: 2 }] });
    await ok('kasa', 'POST', `/orders/${a.id}/payments`, { methodId: tur('nakit').id, amount: aK.total });
    await ok('kasa', 'POST', `/orders/${a.id}/refund-items`, { items: [{ itemId: aK.items[0]!.id, qty: 1 }], reason: 'Soğuk geldi', approverPin: PINS.mudur });
    await bekle();
    kaydet('satış ve iade');

    // 3. Gün açıkken bağlantı sorusu
    await connectionsTick();
    await bekle();
    kaydet('bağlantı sorusu, gün açık');

    const x = await ok<{ summary: { expectedCash: number } }>('mudur', 'GET', '/cash/day');
    await ok('mudur', 'POST', '/cash/day/close', { countedCash: x.summary.expectedCash });
    await new Promise((r) => setTimeout(r, 300));
    await bekle();
    kaydet('gün sonu');

    // 4. Gün sonundan sonra bağlantı sorusu ve giden kutularının dakikalık gönderimi
    await connectionsTick();
    const { flushOutbox } = await import('../server/sync/lafmaliyet');
    const { stokKuyrugunuGonder } = await import('../server/sync/stok-girisi');
    await Promise.allSettled([flushOutbox(), stokKuyrugunuGonder()]);
    await bekle();
    kaydet('gün sonundan sonra');

    // Panele giden hiçbir istek stok belgesi uçlarına değil
    expect(Object.values(adim).flat().filter((s) => s.includes('/api/panel/pos/stok/'))).toEqual([]);

    const { db } = await import('../server/db/client');
    const { sql } = await import('drizzle-orm');
    const oku = (q: string) => db.all<Record<string, unknown>>(sql.raw(q));
    const durum = {
      syncState: oku('SELECT key, value FROM sync_state ORDER BY key'),
      outbox: oku('SELECT target, kind, dedupe_key, attempts, sent_at IS NOT NULL AS gitti FROM outbox ORDER BY id'),
      stockMoves: oku('SELECT * FROM stock_moves ORDER BY id'),
      stockBalances: oku('SELECT * FROM stock_balances'),
      stockDocsApplied: oku('SELECT * FROM stock_docs_applied'),
    };
    const metin = `${JSON.stringify(sabitle({ istekler: adim, durum }), null, 1)}\n`;
    if (URET || !existsSync(DOSYA)) writeFileSync(DOSYA, metin);
    expect(metin).toBe(readFileSync(DOSYA, 'utf8'));
  });

  it('kısa stok sorusu (server/sync/stok-sinyali.ts) kafe kasasından hiç çıkmaz: gün açık da kapalı da', async () => {
    const { stokSinyaliniSifirla, stokSinyaliTick } = await import('../server/sync/stok-sinyali');
    istekler.length = 0;
    const t = Date.now();
    const birSaat = async (bas: number) => {
      stokSinyaliniSifirla(bas);
      for (let sn = 0; sn <= 3600; sn += 20) expect(await stokSinyaliTick(bas + sn * 1000)).toBe('sorulmadi');
    };
    await birSaat(t);
    expect((await h.call('mudur', 'POST', '/cash/day/open', { openingCash: 0 })).status).toBeLessThan(500);
    await birSaat(t + 3600_000);
    await bekle();
    expect(istekler.filter((s) => s.includes('/api/panel/pos/stok/'))).toEqual([]);
  });
});
