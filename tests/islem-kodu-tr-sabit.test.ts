import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createElement, type FC } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TEL_KAYNAK } from '@shared/eski-adlar';
import { paraKesri } from '@shared/money';
import { amountForItems, itemPayLines } from '@shared/order-calc';
import type { BootstrapDTO, OrderDTO, ZSummary } from '@shared/types';
import { type Harness, PINS, startApp } from './harness';

/**
 * Türkiye kilidi, ödemede işlem kodu (KP-18; docs/09-KENYA-PERAKENDE.md §3.3 kural 1): ödemenin işlem kodu (M-Pesa kodu,
 * kart onay kodu) profili varsayılan (Türkiye kafesi) kasada hiçbir çıktıyı değiştirmez. İstekler kod alanlarını
 * (`reference`, `referenceOverride`) taşır; Türkiye'de yok sayılır. Sabitlenenler: ödeme türleri ekranının uçları (liste,
 * ekleme, düzenleme; açılış verisindeki türler), nakit (para üstüyle), kart, yemek kartı, havale ve açık hesap ödemesi, parça
 * ödeme ve aynı isteğin yinelenmesi, kalem bazlı ödeme, paylaşımlı hesap (pay, pay iptali, yeniden pay), ödeme iptali, kalem
 * iadesi (kalanın yeniden yazımı), yeniden açma ve kapanış, açık hesap tahsilatı; gün sonu ekranının verisi (kör kasiyerin
 * ve rakam görenin gün durumu, ara rapor X, açık adisyon listesi, kapanış yanıtı), kapanmış günün dökümü, gün listesi,
 * WhatsApp metni, Asil yönetim paneline giden gün yükü; fiş HTML'leri (adisyon, müşteri nüshası, işyeri nüshası, X ve Z);
 * son olarak veritabanının boş olmayan bütün tabloları (göç kaydı, oturumlar ve PIN özetleri hariç). Yeni boş sütunlar
 * (`payments.reference`, `payment_methods.reference`) satırlarda boş olmalı; karşılaştırmada düşer.
 *
 * Beklenen dosya (tests/fixtures/islem-kodu-tr.golden.json) işlem kodundan ÖNCEKİ kodla (vergi-kodu 686062a) üretildi; yalnız
 * bilerek yeniden üretilir: ASILPOS_GOLDEN=1 npx vitest run --project node tests/islem-kodu-tr-sabit.test.ts. Kimlikler (ulid)
 * görüldükleri sırayla `#n`, anlar ve tarihler yer tutucu olur
 */

const DOSYA = new URL('./fixtures/islem-kodu-tr.golden.json', import.meta.url);
const URET = process.env.ASILPOS_GOLDEN === '1';

let h: Harness;
beforeAll(async () => {
  h = await startApp();
});
afterAll(() => h.cleanup());

const ULID = /[0-9A-HJKMNP-TV-Z]{26}/g;
/** Türkçe yazılan gün: "11 Aralık", ardından varsa haftanın günü ("11 Aralık Cuma") */
const GUN_ADI = /\b\d{1,2} (?:Ocak|Şubat|Mart|Nisan|Mayıs|Haziran|Temmuz|Ağustos|Eylül|Ekim|Kasım|Aralık)(?: (?:Pazartesi|Salı|Çarşamba|Perşembe|Cumartesi|Cuma|Pazar))?(?!\p{L})/gu;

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
      // Gün sonu raporunun adı ve WhatsApp metninin tarihi (KR-yyyymmdd, "11 Aralık Cuma"): koşulduğu güne bağlı
      .replace(/\bKR-\d{8}\b/g, 'KR-TARIH')
      .replace(GUN_ADI, 'GUN');
  const gez = (x: unknown): unknown => {
    // Telin kaynak değeri (eski ad) adıyla: dosya eski adı taşımaz (tests/asilpos-adi.test.ts)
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

/** Türkiye istemcisi göndermez; elle yazılmış istek de bugünkü gibi karşılanmalı */
const KOD = { reference: 'SLK4H7Q2XY', referenceOverride: true };

describe('profili varsayılan kasada ödeme, ödeme türleri ve gün sonu değişmez (işlem kodu yok)', () => {
  it('yer tutucular koşulduğu güne bağlı değil (rapor adı ve Türkçe yazılan gün)', () => {
    const gun = (s: string) => JSON.stringify(sabitle({ text: s }));
    expect(gun('KR-20261211 · Marina\n11 Aralık Cuma · Müdür')).toBe(gun('KR-20270102 · Marina\n2 Ocak Cumartesi · Müdür'));
    expect(gun('12 Aralık Cumartesi')).toBe('{"text":"GUN"}');
  });
  it('yanıtlar, fişler, gün yükü ve veritabanı dosyayla aynı', async () => {
    const adimlar: { ad: string; status: number; json: unknown }[] = [];
    const yap = async <T = OrderDTO>(ad: string, kim: string, method: string, path: string, body?: unknown) => {
      const r = await h.call<T>(kim, method, path, body);
      adimlar.push({ ad, status: r.status, json: r.json });
      if (r.status !== 200) throw new Error(`${ad}: ${r.status} ${JSON.stringify(r.json)}`);
      return r.json;
    };
    const urun = (ad: string) => h.boot.products.find((p) => p.name === ad)!;
    const tur = (ad: string) => h.boot.paymentMethods.find((m) => m.name === ad)!;
    const latte = urun('Latte');
    const bardak = urun('Yenilebilir bardak');

    // 1. Ödeme türleri ekranı: liste, ekleme ve düzenleme (kod ayarıyla), sonra liste ve açılış verisindeki türler
    await yap('türler', 'patron', 'GET', '/admin/payment-methods');
    const yeni = await yap<{ id: string }>('tür ekle', 'patron', 'POST', '/admin/payment-methods', { name: 'Sabit POS', kind: 'kart', zField: 'card', reference: 'zorunlu' });
    await yap('tür düzenle', 'patron', 'PATCH', `/admin/payment-methods/${yeni.id}`, { name: 'Sabit POS 2', reference: 'istege' });
    await yap('tür kapat', 'patron', 'PATCH', `/admin/payment-methods/${yeni.id}`, { active: false, reference: null });
    await yap('tür aç', 'patron', 'PATCH', `/admin/payment-methods/${yeni.id}`, { active: true });
    await yap('türler sonra', 'patron', 'GET', '/admin/payment-methods');
    const boot = await h.ok<BootstrapDTO>('kasa', 'GET', '/bootstrap');
    adimlar.push({ ad: 'açılış verisinin türleri', status: 200, json: { paymentMethods: boot.paymentMethods, profil: 'profil' in boot } });
    const pos = boot.paymentMethods.find((m) => m.id === yeni.id)!;

    await yap('gün açılır', 'kasa', 'POST', '/cash/day/open', { openingCash: 50000 });
    const masa = boot.tables.find((t) => t.kind !== 'oda')!;

    // 2. A tezgâh: nakit parça (para üstüyle, aynı istek yeniden), yeni türle kalan; sonra kalem iadesi (kalan yeniden yazılır)
    const a = await yap('A açılır', 'kasa', 'POST', '/orders', { type: 'tezgah' });
    const aK = await yap('A kalemler', 'kasa', 'POST', `/orders/${a.id}/items`, { items: [{ productId: latte.id, qty: 3 }, { productId: bardak.id, qty: 1 }] });
    await yap('A nakit parça', 'kasa', 'POST', `/orders/${a.id}/payments`, { methodId: tur('Nakit').id, amount: 10000, given: 20000, requestId: 'sabit-kod-a1', ...KOD });
    await yap('A aynı istek yeniden', 'kasa', 'POST', `/orders/${a.id}/payments`, { methodId: tur('Nakit').id, amount: 10000, given: 20000, requestId: 'sabit-kod-a1', ...KOD });
    await yap('A yeni türle kalan', 'kasa', 'POST', `/orders/${a.id}/payments`, { methodId: pos.id, amount: aK.total - 10000, reference: ' ab 12 ' });
    const aOde = await yap('A ödenmiş', 'kasa', 'GET', `/orders/${a.id}`);
    await yap('A kısmi iade', 'kasa', 'POST', `/orders/${a.id}/refund-items`, { items: [{ itemId: aOde.items.find((i) => i.productId === latte.id)!.id, qty: 1 }], reason: 'Soğuk geldi', approverPin: PINS.mudur });
    const aSon = await yap('A döküm', 'patron', 'GET', `/orders/${a.id}`);

    // 3. B tezgâh: kalem bazlı kart, kalanı yemek kartı; yeniden açılır ve kapanır
    const b = await yap('B açılır', 'kasa', 'POST', '/orders', { type: 'tezgah' });
    const bK = await yap('B kalemler', 'kasa', 'POST', `/orders/${b.id}/items`, { items: [{ productId: latte.id, qty: 2 }, { productId: bardak.id, qty: 2 }] });
    const latteB = bK.items.find((i) => i.productId === latte.id)!;
    const secim = [{ itemId: latteB.id, qty: 1 }];
    const kalemTutari = amountForItems(bK.totals, itemPayLines(bK.items, bK.payments), secim.map((s) => ({ lineId: s.itemId, qty: s.qty })), paraKesri());
    await yap('B kalem bazlı kart', 'kasa', 'POST', `/orders/${b.id}/payments`, { methodId: tur('Kredi kartı').id, amount: kalemTutari, items: secim, reference: '123456' });
    const bAra = await yap('B ara döküm', 'kasa', 'GET', `/orders/${b.id}`);
    await yap('B yemek kartı kalan', 'kasa', 'POST', `/orders/${b.id}/payments`, { methodId: tur('Pluxee').id, amount: bAra.total - bAra.paid, ...KOD });
    await yap('B yeniden açma', 'kasa', 'POST', `/orders/${b.id}/reopen`, { reason: 'Fiş yeniden', approverPin: PINS.mudur });
    await yap('B kapanış', 'kasa', 'POST', `/orders/${b.id}/close`);
    const bSon = await yap('B döküm', 'patron', 'GET', `/orders/${b.id}`);

    // 4. C masa: hesap üç kişiye bölünür; pay 1 kart, pay 2 nakit, pay 1 iptal, yeniden kart, pay 3 havale
    const c = await yap('C açılır', 'garson', 'POST', '/orders', { type: 'masa', tableId: masa.id, guests: 3 });
    await yap('C kalemler', 'garson', 'POST', `/orders/${c.id}/items`, { items: [{ productId: latte.id, qty: 3 }] });
    let cS = await yap('C bölünür', 'kasa', 'PUT', `/orders/${c.id}/split`, { people: 3 });
    const pay1 = await yap<{ payment: { id: string } }>('C pay 1 kart', 'kasa', 'POST', `/orders/${c.id}/payments`, { methodId: tur('Kredi kartı').id, amount: cS.split!.shares[0], share: true, shareNo: 1, reference: 'ONAY77', requestId: 'sabit-kod-c1' });
    cS = await yap('C pay sonrası', 'kasa', 'GET', `/orders/${c.id}`);
    await yap('C pay 2 nakit', 'kasa', 'POST', `/orders/${c.id}/payments`, { methodId: tur('Nakit').id, amount: cS.split!.shares[0], share: true, shareNo: 2, ...KOD });
    await yap('C pay 1 iptal', 'kasa', 'POST', `/orders/${c.id}/payments/${pay1.payment.id}/refund`, { reason: 'Yanlış kart', approverPin: PINS.mudur });
    cS = await yap('C iptal sonrası', 'kasa', 'GET', `/orders/${c.id}`);
    await yap('C pay 1 yeniden', 'kasa', 'POST', `/orders/${c.id}/payments`, { methodId: tur('Kredi kartı').id, amount: cS.split!.shares[0], share: true, shareNo: 1, reference: 'ONAY77' });
    cS = await yap('C ikinci kart sonrası', 'kasa', 'GET', `/orders/${c.id}`);
    await yap('C pay 3 havale', 'kasa', 'POST', `/orders/${c.id}/payments`, { methodId: tur('Havale / EFT').id, amount: cS.split!.shares[0], share: true, shareNo: 3, ...KOD });
    const cSon = await yap('C döküm', 'patron', 'GET', `/orders/${c.id}`);

    // 5. D: açık hesaba yazılır, sonra tahsilat kartla (kodla)
    const musteri = await yap<{ id: string }>('müşteri', 'kasa', 'POST', '/customers', { name: 'Sabit Müşteri', phone: '05320000000' });
    const d = await yap('D açılır', 'kasa', 'POST', '/orders', { type: 'tezgah' });
    const dK = await yap('D kalemler', 'kasa', 'POST', `/orders/${d.id}/items`, { items: [{ productId: latte.id, qty: 1 }] });
    await yap('D açık hesap', 'kasa', 'POST', `/orders/${d.id}/payments`, { methodId: tur('Açık hesap').id, amount: dK.total, customerId: musteri.id, ...KOD });
    await yap('tahsilat', 'kasa', 'POST', '/cash/collect', { customerId: musteri.id, methodId: tur('Kredi kartı').id, amount: dK.total, requestId: 'sabit-kod-t1', ...KOD });
    await yap('tahsilat yeniden', 'kasa', 'POST', '/cash/collect', { customerId: musteri.id, methodId: tur('Kredi kartı').id, amount: dK.total, requestId: 'sabit-kod-t1', ...KOD });

    // 6. Gün sonu ekranının verisi: kör kasiyer ve rakam gören, açık adisyonlar (boş), kapanış
    await yap('gün durumu (kör kasa)', 'kasa', 'GET', '/cash/day');
    const x = await yap<{ summary: ZSummary }>('ara rapor (X)', 'mudur', 'GET', '/cash/day');
    await yap('açık adisyonlar', 'kasa', 'GET', '/cash/open-orders');
    const kapanis = await yap<{ day: { id: string }; summary?: ZSummary }>('gün sonu', 'mudur', 'POST', '/cash/day/close', { countedCash: x.summary.expectedCash });
    await new Promise((r) => setTimeout(r, 300));
    const gunId = kapanis.day.id;
    await yap('kapanmış gün', 'mudur', 'GET', `/cash/days/${gunId}`);
    await yap('gün listesi', 'patron', 'GET', '/cash/days');
    await yap('WhatsApp metni', 'mudur', 'GET', `/cash/days/${gunId}/whatsapp`);
    await yap('panele gün yükü', 'patron', 'GET', `/sync/lafmaliyet/gun/${gunId}`);
    await yap('gün durumu kapalı', 'kasa', 'GET', '/cash/day');

    // 7. Fişler
    const p = (await import(/* @vite-ignore */ PRINT)) as Print;
    const sizeLabel = (s: string) => boot.settings.sizeLabels[s as 'M' | 'L'] ?? s;
    const html = (comp: FC<Props>, props: Props) => renderToStaticMarkup(createElement(comp, props));
    const fisler = {
      adisyonA: html(p.BillReceipt, { order: aSon, boot, sizeLabel }),
      musteriB: html(p.BillReceipt, { order: bSon, boot, sizeLabel, copy: true }),
      adisyonC: html(p.BillReceipt, { order: cSon, boot, sizeLabel }),
      isyeriA: html(p.StoreCopyReceipt, { order: aSon, boot, payments: aSon.payments, cashier: 'Kasa', at: 0 }),
      isyeriC: html(p.StoreCopyReceipt, { order: cSon, boot, payments: cSon.payments.filter((x) => !x.refundedAt), cashier: 'Kasa', at: 0 }),
      araRapor: html(p.ZReceipt, { boot, date: '2026-10-26', zNo: 7, s: x.summary, closedAt: null }),
      gunSonu: html(p.ZReceipt, { boot, date: '2026-10-26', zNo: 7, s: kapanis.summary!, closedAt: 0 }),
    };

    // 8. Veritabanı: yeni boş sütunlar (varsa) boş, karşılaştırmada düşer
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
      veritabani[ad] = satirlar.map((s) => {
        if (ad === 'users') return { ...s, pin_hash: 'PIN' };
        if (ad !== 'payments' && ad !== 'payment_methods') return s;
        const { reference, ...kalan } = s;
        expect(reference ?? null).toBeNull();
        return kalan;
      });
    }
    // Girdi gerçekten her yolu taşıdı: kalem bazlı, pay, iptal, yeniden yazım, tahsilat
    const odemeler = veritabani.payments as { items: string | null; share_no: number | null; refunded_at: number | null; note: string | null; order_id: string | null }[];
    expect(odemeler.some((o) => o.items)).toBe(true);
    expect(odemeler.filter((o) => o.share_no != null).length).toBeGreaterThanOrEqual(4);
    expect(odemeler.some((o) => o.refunded_at != null)).toBe(true);
    expect(odemeler.some((o) => o.order_id == null)).toBe(true);

    const metin = `${JSON.stringify(sabitle({ adimlar, fisler, veritabani }), null, 1)}\n`;
    if (URET || !existsSync(DOSYA)) writeFileSync(DOSYA, metin);
    expect(metin).toBe(readFileSync(DOSYA, 'utf8'));
  });
});
