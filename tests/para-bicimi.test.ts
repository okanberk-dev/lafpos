import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { createElement, type FC } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  allocate,
  paraAyarla,
  paraAyari,
  paraBicimi,
  paraKesri,
  parseTL,
  splitEven,
  tamBirimMi,
  tl,
  tlCompact,
  tlKesin,
  tlKesinPlain,
  tlPlain,
  tlParcala,
  tlShort,
  VARSAYILAN_PARA,
} from '@shared/money';
import { type CalcInput, calcOrder, happyHourUnit, itemPayLines, itemsBreakdown, refundCalc, splitAmountsError, splitState } from '@shared/order-calc';
import type { BootstrapDTO, DisplayConfigDTO, OrderDTO } from '@shared/types';
import { type Harness, startApp } from './harness';

/**
 * Para biçimi şube profilinden (KP-5a; docs/09-KENYA-PERAKENDE.md KP-5): biçimleyici profili alır, süreç ayarı kasa
 * sunucusunda ve kasa ekranında kurulur, Uzaktan ve bulut işlevleri kurmaz. Kesir 0'da (Kenya şilini) toplamlar tam
 * şilin, KDV dökümü kuruşta; sunucu kuruşlu tutarı yazmaz. Türkiye'nin çıktısı tests/para-sabit.test.ts'te kilitli
 */

const KES = { paraBirimi: 'KES', yerel: 'en-KE', kesir: 0 };
const NB = ' ';

describe('biçimleyici (saf, paraBicimi)', () => {
  const k = paraBicimi(KES);

  it('KES: kod önde, bölünmez boşluk, kesirsiz; kısa ve sade yazım aynı', () => {
    expect(k.tl(526000)).toBe(`KES${NB}5,260`);
    expect(k.tlPlain(526000)).toBe('5,260');
    expect(k.tlCompact(526000)).toBe('5,260');
    expect(k.tlShort(526000)).toBe(`KES${NB}5,260`);
    for (const v of [0, 9000, 526000, 123456700, -526000, 526049, 526050]) expect(k.tlShort(v)).toBe(k.tl(v));
    expect(k.tl(123456700)).toBe(`KES${NB}1,234,567`);
    expect(k.tl(-526000)).toBe(`-KES${NB}5,260`);
    expect(k.tl(0)).toBe(`KES${NB}0`);
    // Sıfıra yuvarlanan eksi tutar "-0" yazılmaz
    expect(k.tl(-40)).toBe(`KES${NB}0`);
    expect(k.tlPlain(526050)).toBe('5,261');
    expect(k.tl(526000)).not.toMatch(/₺|TL|Ksh/);
  });

  it('KES: KDV yolu iki ondalıklı (tlKesin, tlKesinPlain)', () => {
    expect(k.tlKesin(453448)).toBe(`KES${NB}4,534.48`);
    expect(k.tlKesinPlain(72552)).toBe('725.52');
    expect(k.tlKesinPlain(526000)).toBe('5,260.00');
    expect(k.tlKesin(-1)).toBe(`-KES${NB}0.01`);
  });

  it('KES ayrıştırma: kod ve simgeler, yerelin ayraçları, kesirli giriş tam şiline yarım-yukarı', () => {
    const cases: [string, number | null][] = [
      ['5260', 526000],
      ['5,260', 526000],
      ['KES 5,260', 526000],
      [`KES${NB}5,260`, 526000],
      ['KSh 5,260', 526000],
      ['Ksh5260', 526000],
      ['kes 10', 1000],
      ['1,234,567', 123456700],
      ['5,260.49', 526000],
      ['5,260.50', 526100],
      ['0.5', 100],
      ['0.49', 0],
      ['12,5', 1300],
      ['1.234,56', 123500],
      ['₺85', 8500],
      ['85 TL', 8500],
      ['-KES 5,260', -526000],
      ['', null],
      ['KES', null],
      ['abc', null],
      ['1,2,3', null],
    ];
    for (const [s, v] of cases) expect([s, k.parse(s)]).toEqual([s, v]);
  });

  it('TRY biçimi değişmez: varsayılan nesne bugünkü çıktıyı verir; tlKesin tl ile aynı', () => {
    const t = paraBicimi(VARSAYILAN_PARA);
    expect(paraBicimi(null)).toBe(t);
    expect(paraBicimi({ paraBirimi: 'TRY', yerel: 'tr-TR', kesir: 2 })).toBe(t);
    for (const v of [0, 1, 99, 8550, 123450, -150]) {
      expect(t.tlKesin(v)).toBe(t.tl(v));
      expect(t.tlKesinPlain(v)).toBe(t.tlPlain(v));
    }
    expect([t.tl(123450), t.tlShort(8500), t.parse('1.234,56')]).toEqual(['₺1.234,50', '₺85', 123456]);
  });

  it('tanınmayan para birimi ya da bozuk yerel fırlatmaz: varsayılana ya da para biriminin olağanına düşer', () => {
    expect(() => paraBicimi({ paraBirimi: 'USD', yerel: 'en-US', kesir: 2 })).not.toThrow();
    expect(paraBicimi({ paraBirimi: 'USD', yerel: 'en-US', kesir: 2 }).tl(123450)).toBe('₺1.234,50');
    expect(paraBicimi({ paraBirimi: 'KES', yerel: '!!bozuk', kesir: 0 }).tl(526000)).toBe(`KES${NB}5,260`);
    expect(paraBicimi({ paraBirimi: 'KES', yerel: 'en-KE', kesir: 9 }).kesir).toBe(0);
    expect(paraBicimi({ paraBirimi: 'KES' }).tl(526000)).toBe(`KES${NB}5,260`);
  });

  it('süreç ayarı: paraAyarla bütün dışa aktarımları çevirir; null bugünkü Türk lirasına döner', () => {
    try {
      paraAyarla(KES);
      expect([tl(526000), tlPlain(526000), tlCompact(526000), tlShort(526000), tlKesin(453448), tlKesinPlain(453448), parseTL('KES 5,260')]).toEqual([
        `KES${NB}5,260`,
        '5,260',
        '5,260',
        `KES${NB}5,260`,
        `KES${NB}4,534.48`,
        '4,534.48',
        526000,
      ]);
      expect(paraKesri()).toBe(0);
      expect(paraAyari().paraBirimi).toBe('KES');
    } finally {
      paraAyarla(null);
    }
    expect([tl(123450), parseTL('12,5'), paraKesri()]).toEqual(['₺1.234,50', 1250, 2]);
  });

  it('tlParcala (rakam iri, kuruş soluk): TRY bugünkü üç karakterlik kuyruk; kesir 0 kuyruksuz, kesir 1 iki karakter', () => {
    for (const k of [0, 1, -12345, 123450, 99999999]) expect(tlParcala(k)).toEqual([tl(k).slice(0, -3), tl(k).slice(-3)]);
    try {
      paraAyarla(KES);
      expect(tlParcala(526000)).toEqual([`KES${NB}5,260`, '']);
      paraAyarla({ ...KES, kesir: 1 });
      expect(tlParcala(526050)).toEqual([`KES${NB}5,260`, '.5']);
    } finally {
      paraAyarla(null);
    }
  });

  it('tam birim ve bölüş: kesir 0 ana birimin katı; kesir 2 her tam kuruş', () => {
    expect([tamBirimMi(526000, 0), tamBirimMi(526050, 0), tamBirimMi(1, 2), tamBirimMi(0.5, 2)]).toEqual([true, false, true, false]);
    expect(allocate(1000000, [1, 1, 1], 0)).toEqual([333400, 333300, 333300]);
    expect(splitEven(526000, 3, 0)).toEqual([175400, 175300, 175300]);
    // Katı olmayan toplamın artığı ilk parçaya
    expect(splitEven(526050, 2, 0)).toEqual([263050, 263000]);
    expect(splitEven(1000, 3)).toEqual([334, 333, 333]);
  });
});

// ─── Adisyon hesabı: kesir 0 ────────────────────────────────────────────────────────────────────────────────

const L = (id: string, qty: number, unitPrice: number, kdvRate: number, extra: Partial<CalcInput['lines'][number]> = {}) => ({ id, qty, unitPrice, kdvRate, discount: 0, complimentary: false, voided: false, ...extra });

function tamMi(o: ReturnType<typeof calcOrder>) {
  expect(o.total % 100).toBe(0);
  expect((o.gross - o.lineDiscounts - o.orderDiscount + o.service) % 100).toBe(0);
  for (const v of Object.values(o.lineNet)) expect(v % 100).toBe(0);
  expect(o.service % 100).toBe(0);
  // KDV dökümü kuruşta: her oranda matrah + vergi = o oranın brütü, brütlerin toplamı = toplam
  for (const r of o.kdv) expect(r.base + r.kdv).toBe(r.gross);
  expect(o.kdv.reduce((a, r) => a + r.gross, 0)).toBe(o.total);
}

describe('adisyon hesabı kesir 0 (tam şilin)', () => {
  it('kesir 2 (Türk lirası): liste tutarı düzeltmesi hiç çalışmaz, brütü eksi bozuk satırda da hesap eskisiyle aynı', () => {
    // Fiyatlar uçlarda eksi olamaz (kurus şeması); yine de saklı bozuk bir satır Türk lirasının sonucunu değiştirmemeli:
    // eski hesap d = min(max(0, indirim), brüt) = brüt, satır 0, kalem indirimi = brüt
    for (const kesir of [undefined, 2]) {
      const o = calcOrder({ lines: [L('a', 1, -500, 10), L('b', 2, 12550, 10, { discount: 1 })], ...(kesir === undefined ? {} : { kesir }) });
      expect(o.lineNet.a).toBe(0);
      expect(o.lineNet.b).toBe(25099);
      expect(o.lineDiscounts).toBe(-500 + 1);
      expect(o.total).toBe(25099);
    }
  });

  it('yüzde kalem indirimi: satır tam şiline yarım-yukarı, indirim farkı taşır', () => {
    // 3 × KES 1,499 = 4,497; %10 indirim 449,70 → satır 4,047,30 → 4,047
    const o = calcOrder({ lines: [L('a', 3, 149900, 16, { discount: 44970 })], kesir: 0 });
    expect(o.lineNet.a).toBe(404700);
    expect(o.lineDiscounts).toBe(45000);
    expect(o.total).toBe(404700);
    tamMi(o);
    // Yarım tam yukarı: 4,047.50 → 4,048
    expect(calcOrder({ lines: [L('a', 1, 449700, 16, { discount: 44950 })], kesir: 0 }).total).toBe(404800);
  });

  it('adisyon yüzde ve tutar indirimi; ikram ve iptal; servis', () => {
    const lines = [L('a', 3, 526000, 16), L('b', 1, 129900, 0), L('c', 1, 99900, 16, { complimentary: true }), L('d', 1, 10000, 16, { voided: true })];
    const y = calcOrder({ lines, discount: { type: 'percent', value: 7 }, kesir: 0 });
    // Ara toplam 17,079; %7 = 1,195.53 → toplam 15,883.47 → 15,883
    expect(y.total).toBe(1588300);
    expect(y.orderDiscount).toBe(119600);
    expect(y.complimentary).toBe(99900);
    expect(y.voided).toBe(10000);
    tamMi(y);
    const t = calcOrder({ lines, discount: { type: 'amount', value: 25000 }, kesir: 0 });
    expect(t.total).toBe(1707900 - 25000);
    tamMi(t);
    const s = calcOrder({ lines, discount: { type: 'percent', value: 7 }, serviceRate: 10, kesir: 0 });
    // Servis %10 × 15,883 = 1,588.30 → 1,588
    expect(s.service).toBe(158800);
    expect(s.total).toBe(1588300 + 158800);
    tamMi(s);
  });

  it('karışık KDV (16, 0, muaf): toplam tam şilin, matrah + vergi = toplam', () => {
    const o = calcOrder({
      lines: [L('a', 2, 526000, 16), L('b', 3, 37900, 0), L('c', 1, 1999900, 16, { discount: 333333 }), L('d', 7, 12300, 8)],
      discount: { type: 'percent', value: 13 },
      kesir: 0,
    });
    tamMi(o);
    expect(o.kdv.map((r) => r.rate)).toEqual([0, 8, 16]);
    // KDV matrahı kuruşta kalır (tam şilin değil)
    expect(o.kdv.some((r) => r.kdv % 100 !== 0)).toBe(true);
  });

  it('kalem ödemesi, paylaşım, iade ve happy hour tam şilin', () => {
    const input: CalcInput = { lines: [L('a', 3, 526000, 16, { discount: 100000 }), L('b', 2, 129900, 16)], discount: { type: 'percent', value: 7 }, kesir: 0 };
    const o = calcOrder(input);
    const lines = itemPayLines(input.lines.map((l) => ({ id: l.id, qty: l.qty, paidQty: 0 })), []);
    for (const p of itemsBreakdown(o, lines, [{ lineId: 'a', qty: 1 }, { lineId: 'b', qty: 1 }], 0)) expect(p.amount % 100).toBe(0);
    const st = splitState(3, 0, o.total, null, 0);
    expect(st.shares.reduce((a, b) => a + b, 0)).toBe(o.total);
    for (const v of st.shares) expect(v % 100).toBe(0);
    expect(splitAmountsError([o.total - 150, 150], 2, o.total, 0)?.code).toBe('tam_birim');
    expect(splitAmountsError([o.total - 100, 100], 2, o.total, 2)).toBeNull();
    const r = refundCalc(input, [{ lineId: 'a', qty: 1 }]);
    expect(r.total % 100).toBe(0);
    expect(r.refund % 100).toBe(0);
    expect(happyHourUnit(526000, 15, 0)).toBe(447100);
    expect(happyHourUnit(149900, 15, 0) % 100).toBe(0);
  });

  it('kuruşlu birim fiyat (profilden önceki ürün, oda ücreti) liste tutarını aşmaz; kalem indirimi eksiye düşmez', () => {
    // KES 50.50: yarım-yukarı 51 olurdu (müşteri fazla öder, indirim -0.50); satır bir birim aşağı, 50
    const o = calcOrder({ lines: [L('a', 1, 5050, 16)], kesir: 0 });
    expect([o.gross, o.lineDiscounts, o.total]).toEqual([5050, 50, 5000]);
    tamMi(o);
    // Kuruşlu fiyatın indirimi aşağı yuvarlanan satırda yine tam şilin, liste tutarını aşmaz
    for (const [qty, unit, discount] of [[3, 1717, 0], [1, 5049, 0], [2, 5075, 20], [1, 99, 0]] as const) {
      const r = calcOrder({ lines: [L('a', qty, unit, 16, { discount })], kesir: 0 });
      expect(r.lineDiscounts).toBeGreaterThanOrEqual(0);
      expect(r.total).toBeLessThanOrEqual(qty * unit);
      tamMi(r);
    }
    // Tam şilin fiyatta yuvarlama aynı (yarım-yukarı)
    expect(calcOrder({ lines: [L('a', 1, 449700, 16, { discount: 44950 })], kesir: 0 }).total).toBe(404800);
  });

  it('kesir 2 (ya da yok): sonuç kesirsiz çağrıyla aynı (Türkiye)', () => {
    const input: CalcInput = { lines: [L('a', 3, 14550, 10, { discount: 1333 }), L('b', 1, 9999, 20)], discount: { type: 'percent', value: 7 }, serviceRate: 10 };
    expect(calcOrder({ ...input, kesir: 2 })).toEqual(calcOrder(input));
    expect(happyHourUnit(14550, 15, 2)).toBe(happyHourUnit(14550, 15));
  });
});

// ─── Kasa sunucusu: ayar profil uygulanınca ve şube değişince; tam birim koruması ───────────────────────────

// Kafe ve Kenya (KP-12'den sonra): bu bölüm para korumasını masa ve hesap bölme dahil dener; mağaza şubesinde masa ve hesap
// bölme kapalı (tests/perakende-on-ayari.test.ts)
const KE_PROFIL = { v: 1, ulke: 'KE', isTuru: 'kafe', paraBirimi: 'KES', yerel: 'en-KE', kesir: 0, dil: 'en', vergi: { varsayilan: 'B', kodlar: [{ kod: 'B', oran: 16 }] }, ozellikler: ['barkod'] };

describe('kasa sunucusu (profil, koruma)', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startApp();
  });
  afterAll(() => {
    paraAyarla(null);
    h.cleanup();
  });
  const method = (name: string) => h.boot.paymentMethods.find((m) => m.name === name)!;
  const product = (name: string) => h.boot.products.find((p) => p.name === name)!;
  /** Bugünün deneme gününü yeniden açar (aynı gün ikinci açılış reddedilir; tests/panel-profil.test.ts gibi) */
  async function gunAc() {
    const { db, schema } = await import('../server/db/client');
    const { eq } = await import('drizzle-orm');
    const kapali = db.select().from(schema.businessDays).where(eq(schema.businessDays.trainingDay, true)).all().find((d) => d.closedAt);
    db.update(schema.businessDays).set({ closedAt: null }).where(eq(schema.businessDays.id, kapali!.id)).run();
  }

  it('profil yokken kesir 2: kuruşlu ödeme, fiyat ve sayım yazılır (koruma hiçbir şeyi engellemez)', async () => {
    expect(paraKesri()).toBe(2);
    await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 10050 });
    let o = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah' });
    o = await h.ok<OrderDTO>('kasa', 'POST', `/orders/${o.id}/items`, { items: [{ productId: product('Brownie').id, qty: 1 }] });
    const r = await h.ok<{ closed: boolean }>('kasa', 'POST', `/orders/${o.id}/payments`, { methodId: method('Nakit').id, amount: 1050 });
    expect(r.closed).toBe(false);
    await h.ok('mudur', 'POST', '/cash/movements', { kind: 'giris', amount: 1050, description: 'Bozuk' });
    await h.ok('mudur', 'POST', `/orders/${o.id}/payments`, { methodId: method('Nakit').id, amount: o.total - 1050 });
    await h.ok('mudur', 'POST', '/cash/day/close', { countedCash: null });
  });

  it('KES profili gün kapalıyken uygulanınca süreç ayarı kesir 0; açılış verisi profili taşır', async () => {
    const { profilHaber } = await import('../server/sync/panel-profil');
    expect(profilHaber(KE_PROFIL)).toBe('uygulandi');
    expect(paraKesri()).toBe(0);
    expect(tl(526000)).toBe(`KES${NB}5,260`);
    const boot = await h.ok<BootstrapDTO>('kasa', 'GET', '/bootstrap');
    expect(boot.profil?.paraBirimi).toBe('KES');
  });

  it('kesir 0: kuruşlu tutar 400 tam_birim; tam şilin yazılır; toplam tam şilin; denetim metni KES ile', async () => {
    const red = async (who: string, method: string, path: string, body: unknown) => {
      const r = await h.call<{ code: string; error: string }>(who, method, path, body);
      expect([path, r.status, r.json.code]).toEqual([path, 400, 'tam_birim']);
      expect(r.json.error).toMatch(/tam şilin olmalı/);
      expect(r.json.error).not.toMatch(/₺/);
      return r.json.error;
    };
    expect(await red('kasa', 'POST', '/cash/day/open', { openingCash: 10050 })).toBe(`Açılış nakiti tam şilin olmalı (ör. KES${NB}5,260)`);
    await gunAc();
    const cat = h.boot.categories[0]!;
    await red('patron', 'POST', '/admin/products', { categoryId: cat.id, name: 'Yastık kılıfı', price: 526050, kdvRate: 16 });
    await h.ok('patron', 'POST', '/admin/products', { categoryId: cat.id, name: 'Yastık kılıfı', price: 526000, kdvRate: 16 });
    await red('mudur', 'POST', '/cash/movements', { kind: 'giris', amount: 1050, description: 'Bozuk' });
    let o = await h.ok<OrderDTO>('mudur', 'POST', '/orders', { type: 'tezgah' });
    o = await h.ok<OrderDTO>('mudur', 'POST', `/orders/${o.id}/items`, { items: [{ productId: product('Brownie').id, qty: 3 }] });
    await red('mudur', 'POST', `/orders/${o.id}/items`, { items: [{ productId: product('Brownie').id, qty: 1, priceOverride: 12345 }] });
    await red('mudur', 'POST', `/orders/${o.id}/discount`, { type: 'amount', value: 1050, reason: 'Müdavim' });
    // Yüzde indirim kabul edilir; toplam tam şiline yuvarlanır, saklanan kalem indirimi de
    o = await h.ok<OrderDTO>('mudur', 'POST', `/orders/${o.id}/items/${o.items[0]!.id}/discount`, { type: 'percent', value: 7, reason: 'Müdavim' });
    expect(o.items[0]!.discount % 100).toBe(0);
    o = await h.ok<OrderDTO>('mudur', 'POST', `/orders/${o.id}/discount`, { type: 'percent', value: 13, reason: 'Müdavim' });
    expect(o.total % 100).toBe(0);
    for (const v of Object.values(o.totals.lineNet)) expect(v % 100).toBe(0);
    for (const r of o.totals.kdv) expect(r.base + r.kdv).toBe(r.gross);
    await red('mudur', 'POST', `/orders/${o.id}/payments`, { methodId: method('Nakit').id, amount: 1050 });
    await red('mudur', 'POST', `/orders/${o.id}/payments`, { methodId: method('Nakit').id, amount: 1000, given: 1050 });
    const split = await h.call<{ code: string }>('mudur', 'PUT', `/orders/${o.id}/split`, { people: 2, amounts: [o.total - 150, 150] });
    expect([split.status, split.json.code]).toEqual([400, 'tam_birim']);
    const paid = await h.ok<{ closed: boolean; change: number }>('mudur', 'POST', `/orders/${o.id}/payments`, { methodId: method('Nakit').id, amount: o.total, given: o.total + 10000 });
    expect(paid.closed).toBe(true);
    expect(paid.change % 100).toBe(0);
    // Sunucunun yazdığı denetim metni süreç ayarını izler
    const audit = await h.ok<{ action: string; message: string }[]>('patron', 'GET', '/admin/audit?limit=50');
    const indirim = audit.find((a) => a.action === 'order.discount')!;
    expect(indirim.message).toMatch(/KES \d/);
    expect(indirim.message).not.toMatch(/₺/);
    await red('mudur', 'POST', '/cash/day/close', { countedCash: 1050 });
    // Sayımda `m:<tür>` tutardır (kuruşlu reddedilir); `b:<küpür>` banknot adedidir, denetime girmez
    await red('mudur', 'POST', '/cash/day/close', { countedCash: 60000, cashCounts: { 'b:20000': 3, 'm:Kart': 1050 } });
  });

  it('müşteri ekranının ayarı para alanlarını taşır (açılış verisi almayan ekran); panel menüsünün kuruşlu fiyatı atlanır; oda ücreti tam şilin', async () => {
    const cfg = await h.call<DisplayConfigDTO>('kasa', 'GET', '/public/display-config');
    expect(cfg.json.para).toEqual({ paraBirimi: 'KES', yerel: 'en-KE', kesir: 0 });
    const pm = await import('../server/sync/panel-menu');
    const r = pm.panelMenuOku(
      {
        version: 1,
        kaynak: 'panel',
        isaret: '1.0',
        complete: true,
        categories: [{ key: 'pc-1', name: 'Yastık', sort: 0 }],
        items: [
          { id: '901', rev: 1, name: 'Kılıf', category: 'pc-1', kdv: 16, priceMinor: 526000, priceMinorL: 0, onMenu: true, siteMenuId: null },
          { id: '902', rev: 1, name: 'Örtü', category: 'pc-1', kdv: 16, priceMinor: 5050, priceMinorL: 0, onMenu: true, siteMenuId: null },
        ],
      },
      'marina',
    );
    if (!r.ok) throw new Error(r.hata);
    expect(r.liste.items.map((i) => i.id)).toEqual(['901']);
    expect(r.liste.atlanan).toEqual([{ id: '902', ad: 'Örtü', neden: `fiyatı tam birim değil (KES${NB}50.50)` }]);
    // Atlanan kalem görüldü sayılır: kasadaki ürünü menüden kaldırmaz
    expect(r.liste.gorulenler).toContain('902');
    const { roomBill, roomCharge } = await import('../server/services/rooms');
    // KES 1,000 / saat × 7 dk = 116.67 → 117; kesir 2'de bugünkü kuruş
    expect([roomCharge(100000, 7, 0), roomCharge(100000, 7, 2), roomCharge(100000, 7)]).toEqual([11700, 11667, 11667]);
    expect(roomBill(7 * 60_000, 100000, 1, 0, null, 0).charge).toBe(11700);
  });

  it('KES fişi: toplam kesirsiz ve ₺ yok (biçimleyiciden gelen yerler), KDV dökümü iki ondalık', async () => {
    const PRINT = '../src/lib/print';
    const { BillReceipt } = (await import(/* @vite-ignore */ PRINT)) as { BillReceipt: FC<Record<string, unknown>> };
    const boot = await h.ok<BootstrapDTO>('mudur', 'GET', '/bootstrap');
    let o = await h.ok<OrderDTO>('mudur', 'POST', '/orders', { type: 'tezgah' });
    o = await h.ok<OrderDTO>('mudur', 'POST', `/orders/${o.id}/items`, { items: [{ productId: product('Brownie').id, qty: 7 }] });
    o = await h.ok<OrderDTO>('mudur', 'POST', `/orders/${o.id}/discount`, { type: 'percent', value: 13, reason: 'Müdavim' });
    const html = renderToStaticMarkup(createElement(BillReceipt, { order: o, boot, sizeLabel: (s: string) => s }));
    expect(html).not.toContain('₺');
    expect(html).not.toMatch(/\bTL\b/);
    expect(html).toContain(`>KES${NB}${tlPlain(o.total)}<`);
    expect(tlPlain(o.total)).toMatch(/^[\d,]+$/);
    for (const r of o.totals.kdv) expect(html).toContain(tlKesinPlain(r.kdv));
    expect(tlKesinPlain(o.totals.kdv[0]!.kdv)).toMatch(/\.\d\d$/);
    await h.ok('mudur', 'POST', `/orders/${o.id}/cancel`, { reason: 'Deneme' });
  });

  it('gün açıkken gelen profil bekler (ayar değişmez), gün kapanınca uygulanır; şube değişimi varsayılana döndürür', async () => {
    const { profilHaber, applyPendingProfil, profilKurulumdan } = await import('../server/sync/panel-profil');
    expect(profilHaber({ ...KE_PROFIL, kesir: 1 })).toBe('bekliyor');
    expect(paraKesri()).toBe(0);
    // Banknot banknot sayım: 3 × KES 200 = 600 (adet 100'ün katı değil) gün sonunu engellemez
    await h.ok('mudur', 'POST', '/cash/day/close', { countedCash: 60000, cashCounts: { 'b:20000': 3, 'm:Kart': 0 } });
    expect(applyPendingProfil()).toBe(true);
    expect(paraKesri()).toBe(1);
    expect(tl(526050)).toBe(`KES${NB}5,260.5`);
    // Şube değişimi (gün kapalı, deneme günü: gerçek kullanım yok): yeni şubenin profili varsayılan, Türk lirası
    expect(profilKurulumdan({}, true)).toBe('uygulandi');
    expect([paraKesri(), tl(123450)]).toEqual([2, '₺1.234,50']);
  });
});

describe('şube değişimi varsayılana döndürür (gerçek kullanım yokken)', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startApp();
  });
  afterAll(() => {
    paraAyarla(null);
    h.cleanup();
  });
  it('KES uygulanır, başka şubeye kurulum alansız yanıtla Türk lirasına döner', async () => {
    const { profilHaber, profilKurulumdan } = await import('../server/sync/panel-profil');
    expect(profilHaber(KE_PROFIL)).toBe('uygulandi');
    expect(tl(526000)).toBe(`KES${NB}5,260`);
    expect(profilKurulumdan({}, true)).toBe('uygulandi');
    expect([paraKesri(), tl(123450)]).toEqual([2, '₺1.234,50']);
    expect((await h.ok<BootstrapDTO>('kasa', 'GET', '/bootstrap')).profil).toBeUndefined();
    // Türk lirasında müşteri ekranının ayarında para alanı yok (yanıt bugünkü gibi)
    expect('para' in (await h.call<DisplayConfigDTO>('kasa', 'GET', '/public/display-config')).json).toBe(false);
  });
});

// ─── Ayarın kurulduğu yerler (tarama) ───────────────────────────────────────────────────────────────────────

function dosyalar(kok: string): string[] {
  return readdirSync(kok).flatMap((ad) => {
    const yol = join(kok, ad);
    return statSync(yol).isDirectory() ? dosyalar(yol) : /\.(ts|tsx|mjs|js)$/.test(ad) ? [yol] : [];
  });
}

describe('para ayarı yalnız kasa sunucusunda ve kasa ekranında kurulur', () => {
  it('paraAyarla yalnız server/lib/para.ts ve src/lib/para.ts çağırır; api/ ve src/pages/kontrol/ hiç anmaz', () => {
    const cagiranlar = ['api', 'server', 'src', 'shared', 'demo']
      .flatMap(dosyalar)
      .filter((f) => /\bparaAyarla\s*\(/.test(readFileSync(f, 'utf8').replace(/export function paraAyarla\(/, '')))
      .sort();
    expect(cagiranlar).toEqual(['server/lib/para.ts', 'src/lib/para.ts']);
    for (const f of [...dosyalar('api'), ...dosyalar('src/pages/kontrol')]) {
      const metin = readFileSync(f, 'utf8');
      expect([f, /paraAyarla|paraProfiliniKur/.test(metin)]).toEqual([f, false]);
    }
  });

  it('kasa ekranı açılış verisinin profilini kurar (Uzaktan derlemesinde yalnız isteğin kasası hâlâ seçiliyse); açılış verisinin her sorgusu fetchBoot ile kurar', () => {
    const para = readFileSync('src/lib/para.ts', 'utf8');
    expect(para).toMatch(/if \(REMOTE && sube !== storedShop\(\)\) return;\s*const profil = ekranProfili\(boot\.profil, sube\);\s*paraAyarla\(profil\);/);
    // İsteğin kasası istek anında tutulur: yanıt geldiğinde seçim değişmiş olabilir (davranışı aşağıda, kasa geçişi)
    expect(readFileSync('src/lib/boot.ts', 'utf8')).toMatch(/const sube = storedShop\(\);\s*const oturum = uzaktanOturumSirasi\(\);\s*return get<AcilisYaniti>\('\/bootstrap'\)\.then\(\(b\) => acilisiTamamla\(b, sube, oturum\)\);/);
    const sorgular = dosyalar('src').flatMap((f) => [...readFileSync(f, 'utf8').matchAll(/queryKey: \['bootstrap'\], queryFn: ([^,]+),/g)].map((m) => `${f}: ${m[1]}`));
    // Kasa ekranının sorguları kurar; Uzaktan'ın ekranları (src/pages/kontrol/) kurmaz
    const kasa = sorgular.filter((s) => !s.startsWith('src/pages/kontrol/'));
    expect(kasa.length).toBeGreaterThanOrEqual(3);
    for (const s of kasa) expect(s).toMatch(/: fetchBoot$/);
    for (const s of sorgular.filter((x) => x.startsWith('src/pages/kontrol/'))) expect(s).not.toMatch(/fetchBoot/);
  });

  it('müşteri ekranı (oturumsuz, açılış verisi yok) ayarı ekran ayarının para alanından, tutar çizilmeden önce kurar; Uzaktan kurmaz', () => {
    const para = readFileSync('src/lib/para.ts', 'utf8');
    expect(para).toMatch(/if \(REMOTE\) return;\s*paraAyarla\(config\.para \?\? null\);/);
    const sayfa = readFileSync('src/pages/CustomerDisplayPage.tsx', 'utf8');
    expect(sayfa).toContain('if (config.data) paraEkranProfiliniKur(config.data);');
    expect(sayfa.indexOf('paraEkranProfiliniKur(config.data)')).toBeLessThan(sayfa.indexOf('<CustomerDisplayView'));
    // Kuruş kuyruğu biçimleyiciden (kesir 0'da yok): tutar metni elle üç karakter kesilmez
    for (const f of ['src/components/display/CustomerDisplayView.tsx', 'src/pages/patron/KiyasDokum.tsx']) expect([f, /tl\([^)]*\)\.slice\(|amount\.slice\(/.test(readFileSync(f, 'utf8'))]).toEqual([f, false]);
  });

  it('sunucu açılışta (index ve demo) ve profil kaydı değişince kurar', () => {
    expect(readFileSync('server/index.ts', 'utf8')).toMatch(/\nparaProfiliniKur\(\);/);
    expect(readFileSync('demo/runtime.ts', 'utf8')).toContain("(await import('../server/lib/para')).paraProfiliniKur();");
    const profil = readFileSync('server/sync/panel-profil.ts', 'utf8');
    expect(profil).toContain("if (sonuc === 'uygulandi') paraProfiliniKur();");
    expect(profil).toContain('if (uygulandi) paraProfiliniKur();');
  });
});

// ─── AsilPOS Uzaktan: seçili kasanın para biçimi (KP-11/2) ──────────────────────────────────────────────────────

/**
 * Uzaktan derlemesi (VITE_ASILPOS_UZAKTAN=1) tek ekranda birçok kasaya bakar: biçim seçili kasanın açılış verisinden
 * (kasanın anlık görüntüsü) kurulur, kasa değişince yeniden kurulur, "Tümü"de kurulmaz. Modüller Uzaktan bayrağıyla
 * yeniden yüklenir (dosyanın öteki bölümleri kasa derlemesinin modülleriyle çalışır; bu bölüm en sonda)
 */
describe('AsilPOS Uzaktan: seçili kasanın para biçimi ve kasa geçişi (KP-11/2)', () => {
  const KENYA = '0a1b2c3d4e5f6a7b8c9d0e1f';
  const TUZLA = 'a1b2c3d4e5f6a7b8c9d0e1f2';
  const KE_VERGI = { varsayilan: 'B', kodlar: [{ kod: 'B', oran: 16 }, { kod: 'C', oran: 0 }, { kod: 'A', oran: 0, muaf: true as const }] };
  const KE_MAGAZA = { v: 1, ulke: 'KE', isTuru: 'perakende', sektor: 'ev_yasam', ...KES, dil: 'en', vergi: KE_VERGI, ozellikler: ['barkod'] } as BootstrapDTO['profil'];
  type Modul<T> = T extends () => Promise<infer M> ? M : never;
  const yukle = async () => ({
    remote: await import('../src/lib/remote'),
    para: await import('../src/lib/para'),
    boot: await import('../src/lib/boot'),
    money: await import('@shared/money'),
    vergi: await import('@shared/vergi'),
    sube: await import('@shared/uzaktan-sube'),
  });
  let u: Modul<typeof yukle>;
  const fetchAsil = globalThis.fetch;

  beforeAll(async () => {
    vi.stubEnv('VITE_ASILPOS_UZAKTAN', '1');
    vi.resetModules();
    u = await yukle();
    expect(u.remote.REMOTE).toBe(true);
  });
  afterAll(() => {
    globalThis.fetch = fetchAsil;
    u.remote.chooseShop(null);
    u.money.paraAyarla(null);
    u.vergi.vergiAyarla(null);
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it('Kenya kasası seçiliyken tutar şilinle ve profilin yereliyle; "5,000" beş bin şilin; vergi listesi profilden', () => {
    u.remote.chooseShop(KENYA);
    u.para.paraProfiliniKur({ profil: KE_MAGAZA }, KENYA);
    expect(u.money.tl(500_000)).toBe(`KES${NB}5,000`);
    expect(u.money.tlShort(526_000)).toBe(`KES${NB}5,260`);
    expect(u.money.parseTL('5,000')).toBe(500_000);
    expect(u.money.parseTL('5000')).toBe(500_000);
    expect(u.vergi.etkinVergiOranlari('urun')).toEqual([16, 0]);
  });

  it('Tuzla\'ya geçince Türk lirası (kasadaki nesnenin aynısı); Kenya\'nın biçimi ve vergi listesi sızmaz', () => {
    u.remote.chooseShop(KENYA);
    u.para.paraProfiliniKur({ profil: KE_MAGAZA }, KENYA);
    u.remote.chooseShop(TUZLA);
    u.para.paraProfiliniKur({}, TUZLA);
    expect(u.money.paraAyari()).toBe(u.money.paraBicimi(null));
    expect(u.money.tl(500_000)).toBe('₺5.000,00');
    expect(u.money.parseTL('5,000')).toBe(500);
    expect(u.vergi.etkinVergiOranlari('urun')).toEqual(u.vergi.vergiOranlari(null, 'urun'));
  });

  it('"Tümü"de profil kurulmaz: açılış verisi şilinli kasanınki olsa da Türk lirası', () => {
    u.remote.chooseShop(KENYA);
    u.para.paraProfiliniKur({ profil: KE_MAGAZA }, KENYA);
    u.remote.chooseShop(u.sube.TUMU);
    u.para.paraProfiliniKur({ profil: KE_MAGAZA }, u.sube.TUMU);
    expect(u.money.paraAyari()).toBe(u.money.paraBicimi(null));
    expect(u.vergi.etkinVergiOranlari('urun')).toEqual(u.vergi.vergiOranlari(null, 'urun'));
  });

  it('tek şubeli Uzaktan (seçim yok): kasanın profili kurulur', () => {
    u.remote.chooseShop(null);
    u.para.paraProfiliniKur({ profil: KE_MAGAZA }, null);
    expect(u.money.tl(526_000)).toBe(`KES${NB}5,260`);
    u.para.paraProfiliniKur({}, null);
    expect(u.money.paraAyari()).toBe(u.money.paraBicimi(null));
  });

  it('hızlı geçişte geç dönen önceki kasanın açılış verisi yeni kasanın biçimini ezmez (istek anındaki kasa tutulur)', async () => {
    let birak: () => void = () => {};
    const istekler: (string | undefined)[] = [];
    globalThis.fetch = (async (_adres: string, init?: RequestInit) => {
      const dukkan = (init?.headers as Record<string, string> | undefined)?.['x-laf-dukkan'];
      istekler.push(dukkan);
      if (dukkan === KENYA) await new Promise<void>((r) => (birak = r));
      const govde = { products: [], ...(dukkan === KENYA ? { profil: KE_MAGAZA } : {}) };
      return new Response(JSON.stringify(govde), { status: 200, headers: { 'content-type': 'application/json' } });
    }) as typeof fetch;
    u.remote.chooseShop(KENYA);
    const kenya = u.boot.fetchBoot();
    u.remote.chooseShop(TUZLA);
    await u.boot.fetchBoot();
    expect(u.money.tl(500_000)).toBe('₺5.000,00');
    birak();
    // Yanıt gelir (iptal edilen sorgunun sonucu) ama ekranın biçimi değişmez
    expect((await kenya).profil?.paraBirimi).toBe('KES');
    expect(u.money.paraAyari()).toBe(u.money.paraBicimi(null));
    expect(istekler).toEqual([KENYA, TUZLA]);
    // Kenya yeniden seçilince kendi yanıtı kurar
    u.remote.chooseShop(KENYA);
    const yeniden = u.boot.fetchBoot();
    birak();
    await yeniden;
    expect(u.money.tl(500_000)).toBe(`KES${NB}5,000`);
  });
});
