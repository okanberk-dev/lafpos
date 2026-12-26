import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { OrderDTO } from '@shared/types';
import { type Harness, PINS, startApp } from './harness';

/**
 * Türkiye kilidi, stok defteri (KP-16a; docs/09-KENYA-PERAKENDE.md §3.3 kural 1): mağaza kasasının stok defteri (satışta
 * düşme, iptalde, ödeme iptalinde, yeniden açmada ve iadede geri alma) profili varsayılan (Türkiye kafesi) kasada hiçbir
 * yanıtı ve hiçbir veritabanı kaydını değiştirmez; stok tablolarına tek satır yazılmaz. Beklenen dosya
 * (tests/fixtures/stok-kafe.golden.json) defterden ÖNCEKİ kodla (ana dal e0a82c4) üretildi; yalnız bilerek yeniden üretilir:
 * ASILPOS_GOLDEN=1 npx vitest run --project node tests/stok-kafe-sabit.test.ts
 *
 * Sabitlenenler: satış (tezgâh ve masa), parça parça ödeme ve kapanış, ödeme iptali (kapanmış adisyon açılır), kalem
 * iptali, ikram (kalem ve bütün adisyon), kalem iadesi (kısmi ve tam; kısmi iade mağazanın hasarlı iade alanıyla, kafede
 * yok sayılır), yeniden açma ve yeniden kapanış, kapanmış siparişi iptal, gün sonu: her isteğin durumu ve yanıtı, sonra
 * veritabanının boş olmayan bütün tabloları (göç kaydı, oturumlar ve PIN özetleri hariç). Ayrıca rol başına yönetim bölümleri ve profilsiz kasada açık ekranlar. Kimlikler (ulid) görüldükleri
 * sırayla `#n`, anlar ve tarihler yer tutucu olur
 */

const DOSYA = new URL('./fixtures/stok-kafe.golden.json', import.meta.url);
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

const urun = (ad: string) => h.boot.products.find((p) => p.name === ad)!;
const tur = (kind: string) => h.boot.paymentMethods.find((m) => m.kind === kind)!;

describe('profili varsayılan kasada satış, iptal, iade ve gün sonunun etkileri değişmez (stok defteri yok)', () => {
  it('yanıtlar ve veritabanı dosyayla aynı', async () => {
    const adimlar: { ad: string; status: number; json: unknown }[] = [];
    const yap = async <T = OrderDTO>(ad: string, kim: string, method: string, path: string, body?: unknown) => {
      const r = await h.call<T>(kim, method, path, body);
      adimlar.push({ ad, status: r.status, json: r.json });
      return r.json;
    };

    await yap('gün açılır', 'kasa', 'POST', '/cash/day/open', { openingCash: 50000 });
    const masa = h.boot.tables.find((t) => t.kind !== 'oda')!;

    // 1. Tezgâh satışı: iki ürün, iki ödeme (parça), kapanır; sonra kalem iadesi (kısmi) ve kalanın tam iadesi
    const a = await yap('A açılır', 'kasa', 'POST', '/orders', { type: 'tezgah' });
    const aK = await yap('A kalemler', 'kasa', 'POST', `/orders/${a.id}/items`, { items: [{ productId: urun('Latte').id, qty: 3 }, { productId: urun('Yenilebilir bardak').id, qty: 1 }] });
    await yap('A nakit parça', 'kasa', 'POST', `/orders/${a.id}/payments`, { methodId: tur('nakit').id, amount: 10000, requestId: 'sabit-odeme-a1' });
    await yap('A aynı istek yeniden', 'kasa', 'POST', `/orders/${a.id}/payments`, { methodId: tur('nakit').id, amount: 10000, requestId: 'sabit-odeme-a1' });
    await yap('A kart kalan', 'kasa', 'POST', `/orders/${a.id}/payments`, { methodId: tur('kart').id, amount: aK.total - 10000 });
    const latteA = aK.items.find((i) => i.name.includes('Latte'))!;
    // Hasarlı iade alanı (mağaza kasasının) kafede yok sayılır: yanıt ve etki alanın hiç gelmediği iadeyle aynı
    await yap('A kısmi iade', 'kasa', 'POST', `/orders/${a.id}/refund-items`, { items: [{ itemId: latteA.id, qty: 1, damaged: true }], reason: 'Soğuk geldi', approverPin: PINS.mudur });
    const aSonra = await yap('A döküm', 'patron', 'GET', `/orders/${a.id}`);
    await yap('A tam iade', 'mudur', 'POST', `/orders/${a.id}/refund-items`, { items: aSonra.items.filter((i) => !i.voided).map((i) => ({ itemId: i.id, qty: i.qty })), reason: 'Vazgeçti' });

    // 2. Masa siparişi: kalem iptali, kalem ikramı, ödeme, ödeme iptali (açılır), yeniden ödeme, yeniden açma, kapanış
    const b = await yap('B açılır', 'garson', 'POST', '/orders', { type: 'masa', tableId: masa.id, guests: 2 });
    const bK = await yap('B kalemler', 'garson', 'POST', `/orders/${b.id}/items`, { items: [{ productId: urun('Latte').id, qty: 2 }, { productId: urun('Yenilebilir bardak').id, qty: 2 }] });
    const bardakB = bK.items.find((i) => i.name.includes('bardak'))!;
    const latteB = bK.items.find((i) => i.name.includes('Latte'))!;
    await yap('B kalem iptali', 'mudur', 'POST', `/orders/${b.id}/items/${bardakB.id}/void`, { qty: 1, reason: 'Yanlış giriş' });
    await yap('B kalem ikramı', 'mudur', 'POST', `/orders/${b.id}/items/${latteB.id}/comp`, { qty: 1, reason: 'Doğum günü' });
    const bOde = await yap('B döküm', 'kasa', 'GET', `/orders/${b.id}`);
    const bPay = await yap<{ order: OrderDTO; payment: { id: string } }>('B nakit', 'kasa', 'POST', `/orders/${b.id}/payments`, { methodId: tur('nakit').id, amount: bOde.total - bOde.paid });
    await yap('B ödeme iptali', 'kasa', 'POST', `/orders/${b.id}/payments/${bPay.payment.id}/refund`, { reason: 'Yanlış tür', approverPin: PINS.mudur });
    const bAcik = await yap('B açık döküm', 'kasa', 'GET', `/orders/${b.id}`);
    await yap('B kart', 'kasa', 'POST', `/orders/${b.id}/payments`, { methodId: tur('kart').id, amount: bAcik.total - bAcik.paid });
    await yap('B yeniden açma', 'kasa', 'POST', `/orders/${b.id}/reopen`, { reason: 'Kalem eklenecek', approverPin: PINS.mudur });
    const bEk = await yap('B kalem eki', 'kasa', 'POST', `/orders/${b.id}/items`, { items: [{ productId: urun('Yenilebilir bardak').id, qty: 1 }] });
    await yap('B nakit kalan', 'kasa', 'POST', `/orders/${b.id}/payments`, { methodId: tur('nakit').id, amount: bEk.total - bEk.paid });

    // 3. Bütün adisyon ikram (ödenmeden kapanır), sonra kapanmış siparişi iptal
    const c = await yap('C açılır', 'kasa', 'POST', '/orders', { type: 'tezgah' });
    await yap('C kalemler', 'kasa', 'POST', `/orders/${c.id}/items`, { items: [{ productId: urun('Latte').id, qty: 1 }] });
    await yap('C ikram', 'mudur', 'POST', `/orders/${c.id}/comp`, { kind: 'ikram', reason: 'Tadım' });
    const d = await yap('D açılır', 'kasa', 'POST', '/orders', { type: 'tezgah' });
    const dK = await yap('D kalemler', 'kasa', 'POST', `/orders/${d.id}/items`, { items: [{ productId: urun('Latte').id, qty: 2 }] });
    await yap('D kart', 'kasa', 'POST', `/orders/${d.id}/payments`, { methodId: tur('kart').id, amount: dK.total });
    await yap('D kapanmış iptal', 'mudur', 'POST', `/orders/${d.id}/cancel-closed`, { reason: 'Müşteri vazgeçti' });

    // 4. Açık adisyonun iptali (ödemesiz)
    const e = await yap('E açılır', 'kasa', 'POST', '/orders', { type: 'tezgah' });
    await yap('E kalemler', 'kasa', 'POST', `/orders/${e.id}/items`, { items: [{ productId: urun('Latte').id, qty: 1 }] });
    await yap('E iptal', 'mudur', 'POST', `/orders/${e.id}/cancel`, { reason: 'Vazgeçti' });

    // 5. Gün sonu
    const x = await yap<{ summary: { expectedCash: number } }>('gün durumu', 'mudur', 'GET', '/cash/day');
    await yap('gün sonu', 'mudur', 'POST', '/cash/day/close', { countedCash: x.summary.expectedCash });
    // Gün sonunun arka plan işleri (panel gövdesi, yazarkasa gün sonu) bitsin
    await new Promise((r) => setTimeout(r, 300));

    const { db } = await import('../server/db/client');
    const { sql } = await import('drizzle-orm');
    const tablolar = db
      .all<{ name: string }>(sql.raw("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name"))
      .map((r) => r.name)
      .filter((n) => !['__drizzle_migrations', 'sessions'].includes(n));
    const veritabani: Record<string, unknown[]> = {};
    for (const ad of tablolar) {
      const satirlar = db.all<Record<string, unknown>>(sql.raw(`SELECT * FROM "${ad}" ORDER BY rowid`));
      if (!satirlar.length) continue;
      // Dosyadan sonra eklenen mağaza sütunu (çeşit satırları): kafede hep boş, dökümden çıkar; dosya yeniden üretilmez
      if (ad === 'order_items')
        for (const s of satirlar) {
          expect(s.nitelik_ozeti).toBeNull();
          delete s.nitelik_ozeti;
        }
      // Kişinin ekran dili de sonradan eklendi: kimse seçmediyse boş
      if (ad === 'users')
        for (const s of satirlar) {
          expect(s.dil).toBeNull();
          delete s.dil;
        }
      // Ürünün panelden gelen az kalan eşiği ve son bilinen yeri (mağaza) de sonradan eklendi: kafede hep boş
      if (ad === 'products')
        for (const s of satirlar) {
          expect(s.low_stock_limit).toBeNull();
          delete s.low_stock_limit;
          expect(s.shelf_text).toBeNull();
          delete s.shelf_text;
        }
      veritabani[ad] = satirlar.map((s) => (ad === 'users' ? { ...s, pin_hash: 'PIN' } : s));
    }

    const { visibleSections } = await import('../src/components/admin/sections');
    const { ROLES, ROLE_DEFAULTS } = await import('@shared/permissions');
    const { PROFIL_EKRANLARI, ekranAcik } = await import('@shared/profil-ekranlari');
    const yonetim = Object.fromEntries(
      ROLES.map((rol) => {
        const izin = new Set(ROLE_DEFAULTS[rol]);
        return [rol, visibleSections((p) => izin.has(p)).map((s) => s.to)];
      }),
    );
    const ekranlar = Object.keys(PROFIL_EKRANLARI).filter((k) => ekranAcik(k, null));

    const metin = `${JSON.stringify(sabitle({ adimlar, veritabani, yonetim, ekranlar }), null, 1)}\n`;
    if (URET || !existsSync(DOSYA)) writeFileSync(DOSYA, metin);
    expect(metin).toBe(readFileSync(DOSYA, 'utf8'));
  });
});
