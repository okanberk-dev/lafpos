import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { eq, is } from 'drizzle-orm';
import { SQLiteTable } from 'drizzle-orm/sqlite-core';
import { createElement, type FC } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cevir, type Dil, DILLER, etkinDiliKur } from '@shared/dil';
import { fisKoduGorunumu, fisKoduUret } from '@shared/fis-kodu';
import { hediyeFisiOlur } from '@shared/hediye-fisi';
import type { ClosedOrderDetailDTO } from '@shared/history';
import { paraAyarla } from '@shared/money';
import { profilOku, type SubeProfili } from '@shared/profil';
import { addDays, businessDate } from '@shared/time';
import type { BootstrapDTO, IadeAramaSatiri, IadeBugunSatiri, OrderDTO } from '@shared/types';
import { vergiAyarla } from '@shared/vergi';
import { type Harness, PINS, startApp } from './harness';

/**
 * Mağazanın fiyatsız hediye fişi (KP-36; M-K8; src/lib/print.tsx `HediyeFisi`, POST /api/orders/:id/hediye-fisi). Kâğıtta
 * tutar, toplam, ödeme, vergi, müşteri ve kasiyer yok; iade kodu satış fişinin aynısı. HTML dosyayla
 * (tests/fixtures/hediye-fisi.golden.json) cihazın iki dilinde aynıdır; yalnız bilerek yeniden üretilir: ASILPOS_GOLDEN=1 npx
 * vitest run --project node tests/hediye-fisi.test.ts. Basmak satışı, stoğu, günü ve panele giden gövdeyi değiştirmez, yalnız
 * denetim kaydı yazar; kafede uç kapalıdır. Kâğıtta genişlik ve kodun okunması: e2e/fis.mjs; ekranda: e2e/perakende.mjs
 */

const kok = join(__dirname, '..');
const src = (f: string) => readFileSync(join(kok, f), 'utf8');
const DOSYA = new URL('./fixtures/hediye-fisi.golden.json', import.meta.url);
const URET = process.env.ASILPOS_GOLDEN === '1';
// Değişkenle: sunucu tsconfig'i (jsx yok) .tsx'i çözmeye kalkmaz
const PRINT = '../src/lib/print';
const HEDIYE = '../src/lib/hediye-fisi';
type Print = Record<'BillReceipt' | 'HediyeFisi', FC<Record<string, unknown>>>;

const KE: SubeProfili = {
  v: 1,
  ulke: 'KE',
  isTuru: 'perakende',
  sektor: 'ev_yasam',
  paraBirimi: 'KES',
  yerel: 'en-KE',
  kesir: 0,
  dil: 'en',
  vergi: { varsayilan: 'B', kodlar: [{ kod: 'B', oran: 16 }, { kod: 'C', oran: 0 }, { kod: 'A', oran: 0, muaf: true }] },
  ozellikler: ['barkod', 'mobilpara', 'stok', 'iade'],
};
const TR_MAGAZA: SubeProfili = { v: 1, ulke: 'TR', isTuru: 'perakende', sektor: 'ev_yasam', paraBirimi: 'TRY', yerel: 'tr-TR', kesir: 2, dil: 'tr', ozellikler: ['barkod', 'stok', 'iade'] };
const AN = Date.parse('2026-12-15T18:30:00+03:00');
const KOD = fisKoduUret({ sube: '907', kasa: '314', zNo: 12, no: 41, dogrulama: '505' })!;

const boot = (profil: SubeProfili, ek: Record<string, unknown> = {}) =>
  ({
    profil,
    branch: { name: 'Örnek Şube', code: 'ORN' },
    settings: {
      businessName: 'Örnek Ev',
      receiptHeader: 'Bedding · Kitchen',
      businessAddress: 'Örnek Cad. 1',
      businessPhone: '+254 700 000 000',
      receiptFooter: 'Thank you for shopping with us',
      sizeLabels: { M: 'Medium', L: 'Large' },
      receiptCustomerName: true,
      receiptVat: true,
      serviceMode: 'self',
    },
    ...ek,
  }) as unknown as BootstrapDTO;

/** Kapanmış satış, en dolu hâliyle: indirim, bedava kalem, tutar geçen not, silinmiş kalem, müşteri, açık hesap ve kodlu ödeme */
const satis = (ek: Record<string, unknown> = {}): OrderDTO => {
  const kalem = (id: string, name: string, qty: number, x: Record<string, unknown> = {}) => ({ id, name, size: 'TEK', qty, unitPrice: 145_000, options: [], optionsText: '', note: null, discount: 0, discountReason: null, complimentary: false, compKind: null, voided: false, kdvRate: 16, taxCode: 'B', ...x });
  return {
    id: 'S1',
    no: 41,
    type: 'tezgah',
    source: 'pos',
    platform: null,
    extPaid: false,
    status: 'kapali',
    closedAt: AN,
    tableName: null,
    numarator: null,
    waiterName: 'Grace Wanjiru',
    guests: 1,
    customer: { name: 'Amina Otieno', balance: 777_700 },
    discountReason: 'Staff',
    serviceRate: 0,
    items: [
      kalem('K1', 'Deneme Tabak', 2, { nitelikOzeti: 'Mavi · 28 cm', note: 'Etiketi 1.450' }),
      kalem('K2', 'Deneme Nevresim', 1, { discount: 19_300, discountReason: 'Student' }),
      kalem('K3', 'Deneme Mum', 1, { complimentary: true, compKind: 'ikram' }),
      kalem('K4', 'Silinen Vazo', 1, { voided: true }),
    ],
    totals: { gross: 435_000, lineDiscounts: 19_300, orderDiscount: 0, service: 0, total: 415_700, kdv: [{ rate: 16, code: 'B', gross: 415_700, base: 358_362, kdv: 57_338 }] },
    total: 415_700,
    paid: 415_700,
    payments: [
      { id: 'O1', methodName: 'M-Pesa', amount: 300_000, tip: 0, reference: 'SLK4H7Q2XY', userName: 'Brian Otieno', refundedAt: null },
      { id: 'O2', methodName: 'Açık hesap', amount: 115_700, tip: 0, userName: 'Brian Otieno', refundedAt: null },
    ],
    fisKodu: KOD,
    ...ek,
  } as unknown as OrderDTO;
};

const egitimBoot = boot(KE, { day: { id: 'G1' }, integrations: { deneme: true, trainingDay: true } });
async function fisler(cihaz: Dil): Promise<Record<string, string>> {
  const p = (await import(/* @vite-ignore */ PRINT)) as Print;
  const ciz = (profil: SubeProfili, props: Record<string, unknown>) => {
    paraAyarla(profil);
    vergiAyarla(profil);
    etkinDiliKur(cihaz);
    return renderToStaticMarkup(createElement(p.HediyeFisi, { boot: boot(profil), sizeLabel: (s: string) => s, ...props }));
  };
  // Türkçe mağazada satışın kodu ve kalemde çeşit yok (sunucu yazmaz)
  const trSatis = satis({ fisKodu: undefined, items: satis().items.map((i) => ({ ...i, nitelikOzeti: undefined })) });
  return {
    kenya: ciz(KE, { order: satis() }),
    kenyaEgitim: ciz(KE, { order: satis({ dayId: 'G1' }), boot: egitimBoot }),
    turkceMagaza: ciz(TR_MAGAZA, { order: trSatis }),
  };
}
const metni = (html: string) => html.replace(/<[^>]+>/g, '|').replace(/\|+/g, ' | ').replaceAll('&amp;', '&');

describe('kâğıt', () => {
  let simdi: ReturnType<typeof vi.spyOn>;
  beforeAll(() => {
    simdi = vi.spyOn(Date, 'now').mockReturnValue(AN + 3 * 24 * 3_600_000);
  });
  afterEach(() => {
    paraAyarla(null);
    vergiAyarla(null);
    etkinDiliKur('tr');
  });
  afterAll(() => simdi.mockRestore());

  it.each(DILLER)('HTML dosyayla bayt bayt aynı (cihazın dili: %s)', async (cihaz) => {
    for (const p of [KE, TR_MAGAZA]) expect(profilOku(p)).toEqual({ durum: 'gecerli', profil: p });
    const metin = `${JSON.stringify(await fisler(cihaz), null, 2)}\n`;
    if ((URET && cihaz === 'tr') || !existsSync(DOSYA)) writeFileSync(DOSYA, metin);
    expect(metin).toBe(readFileSync(DOSYA, 'utf8'));
  });

  it('İngilizce mağazada başlık, satışın kapandığı an, fiş no, ad ile renk ve beden, adet, satış fişinin iade kodu', async () => {
    const { kenya } = await fisler('tr');
    const m = metni(kenya!);
    for (const s of ['Örnek Ev', 'Bedding · Kitchen', 'Örnek Cad. 1', 'Tel +254 700 000 000', 'Branch: Örnek Şube · ORN', '| GIFT RECEIPT |', '| Receipt no. | 41 |', '| Date | 15/12/2026, 18:30 |', '| Returns code |', 'THIS IS NOT A TAX INVOICE', 'Thank you for shopping with us']) expect(m).toContain(s);
    expect([...kenya!.matchAll(/<span class="rc-qty">([^<]*)<\/span><span class="rc-item-name">([^<]*)</g)].map((x) => [x[1], x[2]])).toEqual([
      ['2x', 'Deneme Tabak · Mavi · 28 cm'],
      ['1x', 'Deneme Nevresim'],
      ['1x', 'Deneme Mum'],
    ]);
    const p = (await import(/* @vite-ignore */ PRINT)) as Print;
    const kod = (html: string) => /<div class="rc-barkod".*?<\/svg><div class="rc-small rc-barkod-yazi">[^<]*<\/div><\/div>/.exec(html)?.[0];
    const satisFisi = renderToStaticMarkup(createElement(p.BillReceipt, { order: satis(), boot: boot(KE), sizeLabel: (s: string) => s, copy: true }));
    expect(kod(kenya!)).toBeTruthy();
    expect(kod(kenya!)).toBe(kod(satisFisi));
    expect(m).toContain(fisKoduGorunumu(KOD));
  });

  it('hiçbir fişte tutar, toplam, ödeme, işlem kodu, vergi, indirim, not, müşteri, borç ve kasiyer yok', async () => {
    for (const [ad, html] of Object.entries(await fisler('tr'))) {
      const m = metni(html);
      // Kâğıttaki rakamlar yalnız fiş no, tarih, adet, telefon, adres, ölçü ve iade kodu
      const kalan = [fisKoduGorunumu(KOD), '+254 700 000 000', '15/12/2026, 18:30', '15.12.2026 18:30', 'Örnek Cad. 1', '28 cm', '2x', '1x', '| 41 |'].reduce((a, s) => a.replaceAll(s, ' '), m);
      expect([ad, kalan.match(/\d/g)]).toEqual([ad, null]);
      expect([ad, m.match(/KES|KSh|₺|\bTL\b|total|toplam|subtotal|discount|indirim|free|ikram|M-Pesa|SLK4|hesap|account|balance|bakiye|VAT|KDV|matrah|note|Etiketi|Amina|Grace|Brian|cashier|kasiyer|customer|müşteri|Silinen/i)]).toEqual([ad, null]);
    }
  });

  it('Türkçe mağazada Türkçe ve kodsuz; eğitim gününde damga başta ve sonda, gerçek günde yok', async () => {
    const f = await fisler('en');
    const t = metni(f.turkceMagaza!);
    for (const s of ['| HEDİYE FİŞİ |', '| Fiş no | 41 |', '| Tarih | 15.12.2026 18:30 |', 'Şube Örnek Şube · ORN', 'BİLGİ FİŞİDİR · MALİ DEĞERİ YOKTUR']) expect(t).toContain(s);
    expect(f.turkceMagaza).not.toContain('rc-barkod');
    const damga = (h: string) => h.split(cevir('en', 'fis.egitimDamgasi')).length - 1;
    expect([damga(f.kenyaEgitim!), damga(f.kenya!)]).toEqual([2, 0]);
  });
});

describe('ekranlar', () => {
  it('yalnız kasada satılıp kapanmış, ürünü kalan satış', () => {
    expect(hediyeFisiOlur(satis())).toBe(true);
    for (const ek of [{ status: 'acik' }, { status: 'iptal' }, { source: 'laffogato' }, { extPaid: true }, { platform: 'getir' }, { items: [] }, { items: [{ voided: true }] }]) expect([ek, hediyeFisiOlur(satis(ek))]).toEqual([ek, false]);
  });

  it('düğme mağaza ekine bağlı; kafenin adisyon ekranında yok; satış fişinin bileşenleri hediye fişini bilmez', () => {
    expect(src('src/pages/orders/ClosedOrders.tsx')).toContain('{magaza && hediyeFisiOlur(o) && <HediyeFisiDugmesi');
    expect(src('src/pages/order/PaymentModal.tsx')).toContain('{magaza && result.closed && order.items.some((i) => !i.voided) && <HediyeFisiDugmesi');
    for (const f of ['src/pages/orders/ClosedOrders.tsx', 'src/pages/order/PaymentModal.tsx']) expect(src(f), f).toContain("const magaza = useEk('magazaSatis');");
    expect(src('src/pages/order/OrderPage.tsx')).not.toMatch(/hediyeFisi/i);
  });
});

describe('kasada', () => {
  let h: Harness;
  let client: typeof import('../server/db/client');
  const ids = { kat: '', urun: '', nakit: '' };
  let fis: OrderDTO;
  beforeAll(async () => {
    h = await startApp();
    client = await import('../server/db/client');
    ids.nakit = h.boot.paymentMethods.find((m) => m.kind === 'nakit')!.id;
    ids.kat = client.db.select().from(client.schema.categories).all().find((c) => !c.extSource)!.id;
  }, 60_000);
  afterAll(() => h?.cleanup());

  const bas = (who: string, id: string) => h.call<ClosedOrderDetailDTO & { iadeEdilen?: Record<string, number>; code?: string; error?: string; anahtar?: string }>(who, 'POST', `/orders/${id}/hediye-fisi`);
  const kayitlar = () => client.db.select().from(client.schema.auditLog).all().filter((a) => a.action === 'order.gift_receipt');
  /** Denetim kaydı ve oturumlar (son görülme anı) dışında bütün tablolar */
  const veri = () =>
    Object.entries(client.schema)
      .filter(([ad, t]) => is(t, SQLiteTable) && !['auditLog', 'sessions'].includes(ad))
      .map(([ad, t]) => [ad, JSON.stringify(client.db.select().from(t as typeof client.schema.orders).all())]);
  async function satisYap(kapat = true) {
    const o = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah' });
    const k = await h.ok<OrderDTO>('kasa', 'POST', `/orders/${o.id}/items`, { items: [{ productId: ids.urun, qty: 2 }] });
    if (kapat) await h.ok('kasa', 'POST', `/orders/${o.id}/payments`, { methodId: ids.nakit, amount: k.total });
    return h.ok<OrderDTO>('kasa', 'GET', `/orders/${o.id}`);
  }
  async function gunuKapat(geri: number) {
    const x = await h.ok<{ day: { id: string }; summary: { expectedCash: number } }>('mudur', 'GET', '/cash/day');
    await h.ok('mudur', 'POST', '/cash/day/close', { countedCash: x.summary.expectedCash });
    client.db.update(client.schema.businessDays).set({ date: addDays(businessDate(Date.now()), -geri) }).where(eq(client.schema.businessDays.id, x.day.id)).run();
    return x.day.id;
  }

  it('kafede uç 403 profil_kapali; hiçbir şey yazılmaz', async () => {
    ids.urun = (await h.ok<{ id: string }>('patron', 'POST', '/admin/products', { categoryId: ids.kat, kdvRate: 10, name: 'Deneme Kurabiye', price: 5000 })).id;
    await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
    const o = await satisYap();
    const once = veri();
    const r = await bas('patron', o.id);
    expect([r.status, r.json.code]).toEqual([403, 'profil_kapali']);
    expect(veri()).toEqual(once);
    expect(kayitlar()).toEqual([]);
    await gunuKapat(5);
  });

  it('mağazada satış, stok, gün özeti ve panele giden gövde aynı kalır; yalnız kendi adıyla denetim kaydı', async () => {
    const { profilHaber } = await import('../server/sync/panel-profil');
    expect(profilHaber(KE)).toBe('uygulandi');
    for (const [who, pin] of Object.entries(PINS)) await h.login(who, pin);
    ids.urun = (await h.ok<{ id: string }>('patron', 'POST', '/admin/products', { categoryId: ids.kat, kdvRate: 16, name: 'Cotton Pillow', price: 145000, barcode: '6001234500012' })).id;
    await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
    fis = await satisYap();
    const { buildDayPayload } = await import('../server/sync/lafmaliyet');
    // Gövdenin kurulma anı dışında her şey
    const govde = () => JSON.stringify(buildDayPayload(fis.dayId!)).replace(/"(\w*At|at)":\d+/g, '"$1":0');
    const gun = async () => (await h.ok<{ summary: unknown }>('mudur', 'GET', '/cash/day')).summary;
    const once = { veri: veri(), govde: govde(), gun: await gun() };
    expect(once.veri.length).toBeGreaterThan(20);

    const r = await bas('kasa', fis.id);
    expect(r.status).toBe(200);
    // Yanıt kapanan satışın dökümü: kod satış fişininki, kör kasada ödeme dökümü yine gizli
    expect(r.json).toEqual(await h.ok('kasa', 'GET', `/history/orders/${fis.id}`));
    expect([r.json.order.fisKodu, r.json.paymentsHidden, r.json.order.payments]).toEqual([fis.fisKodu, true, []]);
    // Yeniden yazdırılan fişin ödeme satırları (K15): yalnız bugünün bu satışınınki, ayrı alanda; listede ve toplamda yok
    const nakit = (await h.ok<ClosedOrderDetailDTO>('mudur', 'GET', `/history/orders/${fis.id}`)).order.payments;
    expect(nakit).toHaveLength(1);
    const p = nakit[0]!;
    expect(r.json.fisOdemeleri).toEqual([{ id: p.id, methodId: p.methodId, methodName: p.methodName, zField: 'cash', amount: fis.total, tip: 0 }]);
    expect((await h.ok<ClosedOrderDetailDTO>('mudur', 'GET', `/history/orders/${fis.id}`)).fisOdemeleri).toBeUndefined();
    expect((await h.ok<{ rows: { methods: string[] }[] }>('kasa', 'GET', '/history/orders')).rows.every((x) => !x.methods.length)).toBe(true);
    const { BillReceipt } = (await import(/* @vite-ignore */ PRINT)) as Print;
    paraAyarla(KE);
    const kagit = renderToStaticMarkup(createElement(BillReceipt, { order: r.json.order, boot: boot(KE), sizeLabel: (s: string) => s, alinan: r.json.fisOdemeleri }));
    paraAyarla(null);
    expect(kagit).toContain(`<span class="rc-l">${p.methodName}</span>`);
    expect((await bas('garson', fis.id)).status).toBe(200);
    expect({ veri: veri(), govde: govde(), gun: await gun() }).toEqual(once);

    const k = kayitlar();
    expect(k.map((a) => [a.orderId, a.severity, a.message, a.amount])).toEqual([0, 1].map(() => [fis.id, 'info', `#${fis.no} hediye fişi yazdırıldı`, fis.total]));
    const adlar = k.map((a) => client.db.select().from(client.schema.users).where(eq(client.schema.users.id, a.userId!)).get()!.role);
    expect(adlar).toEqual(['kasiyer', 'garson']);
    const satir = (await h.ok<{ action: string }[] | { rows: { action: string }[] }>('patron', 'GET', `/admin/audit?limit=50`));
    expect((Array.isArray(satir) ? satir : satir.rows).some((a) => a.action === 'order.gift_receipt')).toBe(true);
    expect([cevir('tr', 'denetim.eylem.order.gift_receipt'), cevir('en', 'denetim.eylem.order.gift_receipt')]).toEqual(['Hediye fişi yazdırma', 'Gift receipt printed']);
  });

  it('açık ve iptal edilmiş satışta 409, olmayan satışta 404; oturumsuz 401; kayıt yazılmaz', async () => {
    const once = kayitlar().length;
    const acik = await satisYap(false);
    const r = await bas('kasa', acik.id);
    expect([r.status, r.json.code, r.json.anahtar]).toEqual([409, 'hediye_fisi', 'hata.hediye_fisi']);
    await h.ok('patron', 'POST', `/orders/${acik.id}/cancel`, { reason: 'Deneme' });
    expect((await bas('kasa', acik.id)).status).toBe(409);
    expect((await bas('kasa', '01HZZZZZZZZZZZZZZZZZZZZZZZ')).status).toBe(404);
    expect((await bas('', fis.id)).status).toBe(401);
    expect(kayitlar()).toHaveLength(once);
  });

  it('hediye fişinin kodu iadeyi başlatır; önceki günün satışında fişi yeniden yazdıranın yetkisi (rapor.gor) aranır', async () => {
    const ara = (q: string) => h.ok<{ rows: IadeAramaSatiri[]; todayRows?: IadeBugunSatiri[] }>('kasa', 'POST', '/iade/ara', { q });
    const kod = (await bas('kasa', fis.id)).json.order.fisKodu!;
    expect((await ara(kod)).todayRows!.map((x) => x.orderId)).toEqual([fis.id]);
    await gunuKapat(3);
    await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
    // Önceki günün satışında ödeme satırları gelmez
    expect((await h.call<ClosedOrderDetailDTO>('kasa', 'GET', `/history/orders/${fis.id}`)).json.fisOdemeleri).toBeUndefined();
    expect((await ara(kod)).rows.map((x) => x.orderId)).toEqual([fis.id]);
    const once = kayitlar().length;
    const yetkiler = async (who: string) => (await h.acilis<BootstrapDTO>(who)).me.permissions.includes('rapor.gor');
    for (const who of ['kasa', 'garson', 'mudur']) {
      const gorur = await yetkiler(who);
      expect([who, (await bas(who, fis.id)).status, (await h.call(who, 'GET', `/history/orders/${fis.id}`)).status]).toEqual([who, gorur ? 200 : 403, gorur ? 200 : 403]);
    }
    expect(kayitlar().length).toBeGreaterThan(once);
  });

  it('sonraki günlerde iade edilen adet düşer; hepsi iade edilince 409 ve kayıt yazılmaz', async () => {
    const havlu = (await h.ok<{ id: string }>('patron', 'POST', '/admin/products', { categoryId: ids.kat, kdvRate: 16, name: 'Bath Towel', price: 90000, barcode: '6001234500029' })).id;
    const o = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah' });
    const k = await h.ok<OrderDTO>('kasa', 'POST', `/orders/${o.id}/items`, { items: [{ productId: ids.urun, qty: 2 }, { productId: havlu, qty: 1 }] });
    await h.ok('kasa', 'POST', `/orders/${o.id}/payments`, { methodId: ids.nakit, amount: k.total });
    await gunuKapat(2);
    await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
    const [yastik, banyo] = [ids.urun, havlu].map((u) => k.items.find((i) => i.productId === u)!);
    const iadeEt = (satirlar: { itemId: string; qty: number }[], tutar: number) =>
      h.ok('mudur', 'POST', '/iade', { orderId: o.id, lines: satirlar, reason: 'vazgecti', payments: [{ methodId: ids.nakit, amount: tutar }] });
    const p = (await import(/* @vite-ignore */ PRINT)) as Print;
    const kagit = async () => {
      const r = await bas('mudur', o.id);
      expect(r.status).toBe(200);
      const html = renderToStaticMarkup(createElement(p.HediyeFisi, { order: r.json.order, iadeEdilen: r.json.iadeEdilen, boot: boot(KE), sizeLabel: (s: string) => s }));
      return [...html.matchAll(/<span class="rc-qty">([^<]*)<\/span><span class="rc-item-name">([^<]*)</g)].map((x) => `${x[1]} ${x[2]}`);
    };
    const satisHali = async () => (await h.ok<ClosedOrderDetailDTO>('mudur', 'GET', `/history/orders/${o.id}`)).order;
    const once = await satisHali();

    expect(await kagit()).toEqual(['2x Cotton Pillow', '1x Bath Towel']);
    expect((await bas('mudur', o.id)).json).not.toHaveProperty('iadeEdilen');
    await iadeEt([{ itemId: yastik!.id, qty: 1 }], 145000);
    expect(await kagit()).toEqual(['1x Cotton Pillow', '1x Bath Towel']);
    await iadeEt([{ itemId: banyo!.id, qty: 1 }], 90000);
    expect(await kagit()).toEqual(['1x Cotton Pillow']);
    await iadeEt([{ itemId: yastik!.id, qty: 1 }], 145000);
    const kayit = kayitlar().length;
    const r = await bas('mudur', o.id);
    expect([r.status, r.json.code, r.json.anahtar]).toEqual([409, 'hediye_fisi', 'hata.hediye_fisi.iade']);
    expect(kayitlar()).toHaveLength(kayit);
    // Satışın kendisi iadeyle de basmakla da değişmez: yeniden yazdırılan satış fişi asıl satıştır
    expect(await satisHali()).toEqual(once);
  });
});

describe('aynı satışın fişi basılırken', () => {
  afterEach(() => {
    vi.doUnmock('../src/lib/api');
    vi.doUnmock('../src/lib/print');
    vi.resetModules();
  });

  it('yinelenen dokunuş ikinci fiş basmaz, başka satışınki beklemez; bitince ya da hata olunca yeniden basılır', async () => {
    const istekler: string[] = [];
    const isler: { bitir: () => void; hata: (e: Error) => void }[] = [];
    vi.resetModules();
    vi.doMock('../src/lib/api', () => ({ post: async (yol: string) => (istekler.push(yol), { order: {} }) }));
    vi.doMock('../src/lib/print', () => ({ HediyeFisi: () => null, printNow: () => new Promise<void>((bitir, hata) => isler.push({ bitir, hata })) }));
    const { hediyeFisiBas } = (await import(/* @vite-ignore */ HEDIYE)) as { hediyeFisiBas: (b: BootstrapDTO, id: string) => Promise<void> };
    const b = boot(KE);
    const ilk = [hediyeFisiBas(b, 'A'), hediyeFisiBas(b, 'A')];
    const oteki = hediyeFisiBas(b, 'B');
    await vi.waitFor(() => expect(isler).toHaveLength(2));
    expect(istekler).toEqual(['/orders/A/hediye-fisi', '/orders/B/hediye-fisi']);
    isler[0]!.bitir();
    await Promise.all(ilk);
    isler[1]!.hata(new Error('yazıcı yok'));
    await expect(oteki).rejects.toThrow('yazıcı yok');
    const yine = [hediyeFisiBas(b, 'A'), hediyeFisiBas(b, 'B')];
    await vi.waitFor(() => expect(isler).toHaveLength(4));
    for (const i of isler.slice(2)) i.bitir();
    await Promise.all(yine);
  });

  it("satışın İşlemler'inden basmak ekranı kilitlemez: bekleyen satış fiş yazıcıdayken de geri çağrılır", () => {
    const s = src('src/pages/order/perakende/PerakendeSatis.tsx');
    const govde = s.slice(s.indexOf('const hediyeFisi = '), s.indexOf('const bekletmeHatasi = '));
    expect(govde).toContain('hediyeFisiBas(boot, order.id)');
    expect(govde).not.toMatch(/\bonce\(|setMesgul/);
  });
});
