import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { OrderDTO } from '@shared/types';
import { type Harness, PINS, startApp } from './harness';

/**
 * Türkiye kilidi, günler arası iade (KP-17a; docs/kenya/iade-tasarim.md): mağaza kasasının önceki günlerin fişinden iadesi
 * profili varsayılan (Türkiye kafesi) kasada hiçbir yanıtı ve hiçbir veritabanı kaydını değiştirmez. Aynı günün ödeme
 * iptali, kalem iptali ve kalem iadesi bugünkü gibi; önceki günün siparişi bugünkü gibi reddedilir ("Önceki günün siparişi
 * iade edilemez"); kapanmış günün Z'si, Kasa raporu metni, Asil yönetim paneline giden gün sonu gövdesi (bayt bayt) ve
 * ertesi günün X ve Z'si değişmez; iade uçları kafede kapalıdır (403 ya da 404). Beklenen dosya
 * (tests/fixtures/iade-kafe.golden.json) iadeden ÖNCEKİ kodla (kasa-stok-belgesi 8d6ed99) üretildi; yalnız bilerek yeniden
 * üretilir: ASILPOS_GOLDEN=1 npx vitest run --project node tests/iade-kafe-sabit.test.ts
 */

const DOSYA = new URL('./fixtures/iade-kafe.golden.json', import.meta.url);
const URET = process.env.ASILPOS_GOLDEN === '1';

let h: Harness;
beforeAll(async () => {
  h = await startApp();
});
afterAll(() => h.cleanup());

const ULID = /[0-9A-HJKMNP-TV-Z]{26}/g;

const AYLAR = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];

/**
 * Koşulduğu güne bağlı yazılar: 2. gün testin koşulduğu gündür, Kasa raporu metninde raporun adı (`KR-yyyymmdd`) ve Türkçe
 * günü ("14 Aralık Pazartesi") o günle değişir. Yalnız o günün yazıları yer tutucu olur; 1. günün sabit tarihi (1 Mart) kalır
 * (`bugunuSabitle` yalnız 2. günün Kasa raporu metnine uygular: 1 Mart'ta koşulsa da 1. günün metni değişmez)
 */
function bugununYazilari(bugun: string): [RegExp, string][] {
  const [y, a, g] = bugun.split('-').map(Number) as [number, number, number];
  const gunAdi = new RegExp(`(?<![\\p{L}\\d])${g} ${AYLAR[a - 1]}(?: (?:Pazartesi|Salı|Çarşamba|Perşembe|Cumartesi|Cuma|Pazar))?(?!\\p{L})`, 'gu');
  return [
    [new RegExp(`\\bKR-${y}${String(a).padStart(2, '0')}${String(g).padStart(2, '0')}\\b`, 'g'), 'KR-BUGUN'],
    [gunAdi, 'BUGUN'],
  ];
}

/** Koşulduğu günün (2. gün) yazılarını taşıyan tek adım */
const BUGUNUN_ADIMI = '2. gün Kasa raporu metni';

/** 2. günün Kasa raporu metnindeki koşulan günün yazılarını yer tutucuya çevirir; öteki adımlar (1. gün dahil) olduğu gibi */
function bugunuSabitle<T extends { ad: string; json: unknown }>(adimlar: T[], bugun: string): T[] {
  const gunun = bugununYazilari(bugun);
  const gez = (x: unknown): unknown => {
    if (typeof x === 'string') return gunun.reduce((m, [re, yer]) => m.replace(re, yer), x);
    if (Array.isArray(x)) return x.map(gez);
    if (x && typeof x === 'object') return Object.fromEntries(Object.entries(x).map(([k, y]) => [k, gez(y)]));
    return x;
  };
  return adimlar.map((a) => (a.ad === BUGUNUN_ADIMI ? { ...a, json: gez(a.json) } : a));
}

/** Kimlik, an ve tarihleri yer tutucuya çevirir: dosya her koşuda ve her gün aynı (koşulan günün yazıları: `bugunuSabitle`) */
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

/** Günler arası iadenin uçları (mağaza kasasında açılır): kafede hiçbiri çalışmaz */
const IADE_UCLARI: [string, string, unknown?][] = [
  ['POST', '/iade/ara', { q: '1' }],
  ['GET', '/iade/siparis/01J0000000000000000000000Z'],
  ['POST', '/iade', { orderId: '01J0000000000000000000000Z', lines: [], payments: [], reason: 'kusurlu' }],
  ['GET', '/iade/bugun'],
  ['GET', '/iade/ayar'],
  ['PUT', '/iade/ayar', { sureGun: 30 }],
];

describe('profili varsayılan kasada aynı günün iadesi, önceki günün reddi, Z ve gün sonu gövdesi değişmez (günler arası iade yok)', () => {
  it('yanıtlar, gövde ve veritabanı dosyayla aynı', async () => {
    const adimlar: { ad: string; status: number; json: unknown }[] = [];
    const yap = async <T = OrderDTO>(ad: string, kim: string, method: string, path: string, body?: unknown) => {
      const r = await h.call<T>(kim, method, path, body);
      adimlar.push({ ad, status: r.status, json: r.json });
      return r.json;
    };
    const { db, schema } = await import('../server/db/client');
    const { eq, sql } = await import('drizzle-orm');
    const { buildDayPayload } = await import('../server/sync/lafmaliyet');

    // 1. gün: satışlar, aynı günün ödeme iptali, kalem iptali ve kalem iadesi, gün sonu
    const gun1 = await yap<{ id: string }>('1. gün açılır', 'kasa', 'POST', '/cash/day/open', { openingCash: 50000 });
    const a = await yap('A açılır', 'kasa', 'POST', '/orders', { type: 'tezgah' });
    const aK = await yap('A kalemler', 'kasa', 'POST', `/orders/${a.id}/items`, { items: [{ productId: urun('Latte').id, qty: 3 }, { productId: urun('Yenilebilir bardak').id, qty: 2 }] });
    await yap('A nakit parça', 'kasa', 'POST', `/orders/${a.id}/payments`, { methodId: tur('nakit').id, amount: 10000 });
    await yap('A kart kalan', 'kasa', 'POST', `/orders/${a.id}/payments`, { methodId: tur('kart').id, amount: aK.total - 10000 });
    const latteA = aK.items.find((i) => i.name.includes('Latte'))!;
    await yap('A aynı gün kısmi iade', 'kasa', 'POST', `/orders/${a.id}/refund-items`, { items: [{ itemId: latteA.id, qty: 1 }], reason: 'Soğuk geldi', approverPin: PINS.mudur });

    const b = await yap('B açılır', 'kasa', 'POST', '/orders', { type: 'tezgah' });
    const bK = await yap('B kalemler', 'kasa', 'POST', `/orders/${b.id}/items`, { items: [{ productId: urun('Latte').id, qty: 2 }, { productId: urun('Yenilebilir bardak').id, qty: 1 }] });
    const bardakB = bK.items.find((i) => i.name.includes('bardak'))!;
    await yap('B kalem iptali', 'mudur', 'POST', `/orders/${b.id}/items/${bardakB.id}/void`, { qty: 1, reason: 'Yanlış giriş' });
    const bOde = await yap('B döküm', 'kasa', 'GET', `/orders/${b.id}`);
    const bPay = await yap<{ order: OrderDTO; payment: { id: string } }>('B nakit', 'kasa', 'POST', `/orders/${b.id}/payments`, { methodId: tur('nakit').id, amount: bOde.total - bOde.paid });
    await yap('B aynı gün ödeme iptali', 'kasa', 'POST', `/orders/${b.id}/payments/${bPay.payment.id}/refund`, { reason: 'Yanlış tür', approverPin: PINS.mudur });
    const bAcik = await yap('B açık döküm', 'kasa', 'GET', `/orders/${b.id}`);
    await yap('B kart', 'kasa', 'POST', `/orders/${b.id}/payments`, { methodId: tur('kart').id, amount: bAcik.total - bAcik.paid });

    const c = await yap('C açılır', 'kasa', 'POST', '/orders', { type: 'tezgah' });
    const cK = await yap('C kalemler', 'kasa', 'POST', `/orders/${c.id}/items`, { items: [{ productId: urun('Latte').id, qty: 1 }] });
    await yap('C nakit', 'kasa', 'POST', `/orders/${c.id}/payments`, { methodId: tur('nakit').id, amount: cK.total });

    const x1 = await yap<{ summary: { expectedCash: number } }>('1. gün X', 'mudur', 'GET', '/cash/day');
    await yap('1. gün sonu', 'mudur', 'POST', '/cash/day/close', { countedCash: x1.summary.expectedCash });
    await new Promise((r) => setTimeout(r, 300));
    // 1. gün dünkü iş günü olur (bugünün gün sonu alınmışken yeni gün açılmaz); gövdenin tarihi de taşınır
    const dun = '2026-03-01';
    const eski = db.select().from(schema.businessDays).where(eq(schema.businessDays.id, gun1.id)).get()!;
    db.update(schema.businessDays).set({ date: dun }).where(eq(schema.businessDays.id, gun1.id)).run();
    for (const r of db.select().from(schema.outbox).where(eq(schema.outbox.dedupeKey, `gun:${eski.date}`)).all()) {
      db.update(schema.outbox).set({ dedupeKey: `gun:${dun}`, payload: { ...(r.payload as Record<string, unknown>), date: dun } }).where(eq(schema.outbox.id, r.id)).run();
    }
    const govde1Once = JSON.stringify(buildDayPayload(gun1.id));

    // 2. gün: önceki günün siparişi bugünkü yollarla iade edilemez; bugünün satışı ve gün sonu
    const gun2 = await yap<{ id: string }>('2. gün açılır', 'kasa', 'POST', '/cash/day/open', { openingCash: x1.summary.expectedCash });
    const cDun = await yap('C dünkü döküm', 'patron', 'GET', `/orders/${c.id}`);
    await yap('C dünkü kalem iadesi', 'patron', 'POST', `/orders/${c.id}/refund-items`, { items: [{ itemId: cDun.items[0]!.id, qty: 1 }], reason: 'Kusurlu' });
    await yap('C dünkü ödeme iptali', 'patron', 'POST', `/orders/${c.id}/payments/${cDun.payments[0]!.id}/refund`, { reason: 'Kusurlu' });
    await yap('C dünkü yeniden açma', 'patron', 'POST', `/orders/${c.id}/reopen`, { reason: 'Kusurlu' });
    await yap('C dünkü kapanmış iptal', 'patron', 'POST', `/orders/${c.id}/cancel-closed`, { reason: 'Kusurlu' });

    const d = await yap('D açılır', 'kasa', 'POST', '/orders', { type: 'tezgah' });
    const dK = await yap('D kalemler', 'kasa', 'POST', `/orders/${d.id}/items`, { items: [{ productId: urun('Latte').id, qty: 2 }] });
    await yap('D nakit', 'kasa', 'POST', `/orders/${d.id}/payments`, { methodId: tur('nakit').id, amount: dK.total });

    // İade uçları kafede kapalı: durumları dosyaya girmez (tabanda 404, iadeli kodda 403), yalnız kapalı oldukları denetlenir
    for (const [m, p, govde] of IADE_UCLARI) {
      for (const kim of ['kasa', 'mudur', 'patron']) {
        const r = await h.call(kim, m, p, govde);
        expect([403, 404], `${kim} ${m} ${p}`).toContain(r.status);
      }
    }

    const x2 = await yap<{ summary: { expectedCash: number } }>('2. gün X', 'mudur', 'GET', '/cash/day');
    await yap('2. gün sonu', 'mudur', 'POST', '/cash/day/close', { countedCash: x2.summary.expectedCash });
    await new Promise((r) => setTimeout(r, 300));

    await yap('1. gün Z', 'patron', 'GET', `/cash/days/${gun1.id}`);
    await yap('1. gün Z dosyası', 'patron', 'GET', `/cash/days/${gun1.id}/lafmaliyet.json`);
    await yap('1. gün Kasa raporu metni', 'patron', 'GET', `/cash/days/${gun1.id}/whatsapp`);
    await yap('2. gün Z', 'patron', 'GET', `/cash/days/${gun2.id}`);
    await yap('2. gün Kasa raporu metni', 'patron', 'GET', `/cash/days/${gun2.id}/whatsapp`);
    await yap('günler', 'patron', 'GET', '/cash/days');

    // 1. günün gövdesi 2. günün işlerinden sonra bayt bayt aynı
    const govde1 = JSON.stringify(buildDayPayload(gun1.id));
    expect(govde1).toBe(govde1Once);
    const govde2 = JSON.stringify(buildDayPayload(gun2.id));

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

    const bugun = db.select().from(schema.businessDays).where(eq(schema.businessDays.id, gun2.id)).get()!.date;
    const metin = `${JSON.stringify(sabitle({ adimlar: bugunuSabitle(adimlar, bugun), govde1, govde2, veritabani }), null, 1)}\n`;
    if (URET || !existsSync(DOSYA)) writeFileSync(DOSYA, metin);
    expect(metin).toBe(readFileSync(DOSYA, 'utf8'));
  });
});

describe('koşulan günün yazıları yalnız 2. günde yer tutucu olur', () => {
  it('1 Mart’ta koşulsa da 1. günün sabit tarihli metni değişmez', () => {
    const gun1 = "*Kasa raporu KR-20260301 · Marina*\n1 Mart Pazar · Müdür";
    const gun2 = "*Kasa raporu KR-20270301 · Marina*\n1 Mart Pazartesi · Müdür";
    const adimlar = [
      { ad: '1. gün Kasa raporu metni', json: { text: gun1 } },
      { ad: BUGUNUN_ADIMI, json: { text: gun2 } },
    ];
    expect(bugunuSabitle(adimlar, '2027-03-01')).toEqual([
      { ad: '1. gün Kasa raporu metni', json: { text: gun1 } },
      { ad: BUGUNUN_ADIMI, json: { text: '*Kasa raporu KR-BUGUN · Marina*\nBUGUN · Müdür' } },
    ]);
    // 11 Mart'ta "1 Mart" yazısı değişmez (sayının öncesi denetlenir)
    expect(bugunuSabitle([{ ad: BUGUNUN_ADIMI, json: { text: '1 Mart Pazar' } }], '2027-03-11')[0].json).toEqual({ text: '1 Mart Pazar' });
  });
});
