import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createElement, type FC } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { DILLER, etkinDiliKur } from '@shared/dil';
import { allocate, changeDue, parseTL, percentOf, splitEven, splitKdv, suggestCash, tl, tlCompact, tlPlain, tlShort } from '@shared/money';
import {
  type CalcInput,
  calcOrder,
  happyHourUnit,
  itemPayLines,
  itemsBreakdown,
  refundCalc,
  splitAmountsError,
  splitLineDiscount,
  splitState,
  unpaidLineAmount,
} from '@shared/order-calc';
import type { BootstrapDTO, OrderDTO, ZSummary } from '@shared/types';

/**
 * Türkiye çıktısının kilidi (KP-5a, docs/09-KENYA-PERAKENDE.md §3.3 kural 1): para biçimi şube profiline bağlanırken
 * profili varsayılan (TR, TRY, tr-TR, kesir 2) kasada hiçbir tutar yazımı, ayrıştırma, adisyon hesabı ve fiş HTML'i
 * değişmez. Beklenen çıktılar dosyadadır (tests/fixtures/para-hesap-tr.golden.json, tests/fixtures/fis-tr.golden.json);
 * fişlerin girdisi gerçek bir günün sunucu DTO'larıdır (tests/fixtures/fis-girdileri.json, anları sabit). Dosyalar
 * yalnız bilerek yeniden üretilir: ASILPOS_GOLDEN=1 npx vitest run --project node tests/para-sabit.test.ts. Gün sonu
 * yükünün tutarları tests/lafmaliyet-gun.test.ts ve tests/kabul-gunu.test.ts'in bayt bayt altın dosyalarındadır. Fişler
 * cihazın arayüz dili Türkçeyken de İngilizceyken de aynı dosyayla karşılaştırılır (KP-19: fişin dili şubenindir).
 */

const HESAP = new URL('./fixtures/para-hesap-tr.golden.json', import.meta.url);
const FIS = new URL('./fixtures/fis-tr.golden.json', import.meta.url);
const GIRDI = new URL('./fixtures/fis-girdileri.json', import.meta.url);
const URET = process.env.ASILPOS_GOLDEN === '1';

function altin(url: URL, deger: unknown) {
  const metin = `${JSON.stringify(deger, null, 2)}\n`;
  if (URET || !existsSync(url)) writeFileSync(url, metin);
  expect(metin).toBe(readFileSync(url, 'utf8'));
}

// ─── (a) biçimleyiciler ve ayrıştırıcı ───────────────────────────────────────────────────────────────────────

const DEGERLER = [
  0, 1, -1, 5, 9, 10, 49, 50, 51, 99, 100, 101, 149, 150, 151, 199, 250, 999, 1000, 1001, 1050, 1099, 8500, 8505, 8550, 8599, 9999,
  10000, 12345, 99999, 100000, 100001, 123450, 123456, 999999, 1000000, 1234567, 99999999, 100000000, 123456789, 1000000000, -50,
  -99, -100, -150, -8550, -123450, -1234567,
  // Kesirli kuruş (yarım kuruş sınırları): gösterim yuvarlar
  0.4, 0.5, 0.6, 1.5, 2.5, 99.5, 149.5, -0.5, -1.5,
];

const YAZIMLAR = [
  '', ' ', '0', '00', '0,0', '0,00', '0.00', '1', '12', '012', '12,5', '12,50', '12,05', '12.5', '12.50', '12.05', '12,', '12.', ',5', '.5',
  '0,005', '0,004', '0,015', '0,025', '0,255', '0.255', '2,675', '2.675', '1,999', '1,995', '1,994', '0,999', '0,995',
  '1.234', '1.250', '0.250', '12.345', '1.234,56', '1,234.56', '1.234.567', '1.234.567,89', '1,234,567.89', '1 234,56', '1 234,56',
  '₺85', '₺ 85', '₺85,50', '85 TL', '85TL', '85 tl', '85 Tl', '₺ 1 234,56', '₺1.234,56', ' 12 ', '-5', '-5,50', '-₺5,50', '₺-5,50',
  '- 5', '--5', '5-', '+5', '1e3', 'abc', '12a', '12,5,5', '12.5.5', '1,2,3', 'TL', '₺', '٫5', '1_000', '0x10', 'Infinity', 'NaN',
  '99999999,99', '10000000', '1.000.000', '1,000,000',
];

const HAPPY = [0, 5, 10, 15, 20, 33, 50, 100];

function hesapCiktisi() {
  const bicim = Object.fromEntries(DEGERLER.map((k) => [String(k), [tl(k), tlPlain(k), tlCompact(k), tlShort(k)]]));
  const ayristirma = Object.fromEntries(YAZIMLAR.map((s) => [JSON.stringify(s), parseTL(s)]));
  const yardimcilar = {
    percentOf: [0, 1, 99, 100, 12345, 99999].flatMap((a) => [1, 7, 10, 15, 33, 50].map((r) => percentOf(a, r))),
    splitKdv: [0, 1, 99, 4471, 8500, 12345, 99999, 100000].flatMap((g) => [0, 1, 8, 10, 16, 18, 20].map((r) => splitKdv(g, r))),
    allocate: [allocate(1000, [1, 1, 1]), allocate(9999, [3, 7, 11, 13]), allocate(-100, [1, 3]), allocate(7, [0, 0, 0]), allocate(100, [2, 1])],
    splitEven: [splitEven(1000, 3), splitEven(14316, 7), splitEven(1, 2), splitEven(0, 3)],
    changeDue: [changeDue(8500, 10000), changeDue(8500, 5000), changeDue(14316, 15000)],
    suggestCash: [suggestCash(18750, [10000, 20000, 50000]), suggestCash(4471), suggestCash(143164, [100000, 200000]), suggestCash(0)],
    happyHourUnit: [14500, 4471, 99, 12345].flatMap((u) => HAPPY.map((p) => happyHourUnit(u, p))),
  };
  return { bicim, ayristirma, yardimcilar };
}

// ─── (c) adisyon hesabı ────────────────────────────────────────────────────────────────────────────────────

const L = (id: string, qty: number, unitPrice: number, kdvRate: number, extra: Partial<CalcInput['lines'][number]> = {}) => ({ id, qty, unitPrice, kdvRate, discount: 0, complimentary: false, voided: false, ...extra });

const SIPARISLER: Record<string, CalcInput> = {
  bos: { lines: [] },
  tek: { lines: [L('a', 1, 14500, 10)] },
  karisikKdv: { lines: [L('a', 3, 14500, 10), L('b', 2, 9500, 20), L('c', 1, 4471, 1), L('d', 1, 2000, 0)] },
  kalemIndirimi: { lines: [L('a', 2, 9500, 10, { discount: 2850 }), L('b', 1, 14500, 20, { discount: 99999 }), L('c', 3, 3333, 10, { discount: 1 })] },
  ikramIptal: { lines: [L('a', 2, 14500, 10), L('b', 1, 6000, 10, { complimentary: true }), L('c', 1, 22000, 20, { voided: true }), L('d', 1, 1000, 10, { complimentary: true, voided: true })] },
  yuzdeIndirim: { lines: [L('a', 3, 14500, 10), L('b', 1, 9500, 20), L('c', 1, 4471, 1)], discount: { type: 'percent', value: 7 } },
  yuzdeIndirim33: { lines: [L('a', 1, 999, 10), L('b', 1, 1001, 20), L('c', 1, 3, 10)], discount: { type: 'percent', value: 33 } },
  yuzdeYuz: { lines: [L('a', 1, 14500, 10), L('b', 1, 9500, 20)], discount: { type: 'percent', value: 100 } },
  tutarIndirimi: { lines: [L('a', 2, 14500, 10), L('b', 1, 9500, 20, { discount: 950 })], discount: { type: 'amount', value: 1250 } },
  tutarIndirimiFazla: { lines: [L('a', 1, 14500, 10)], discount: { type: 'amount', value: 9_999_999 } },
  servis: { lines: [L('a', 3, 14500, 10), L('b', 2, 9500, 20), L('c', 1, 6000, 10, { complimentary: true })], discount: { type: 'percent', value: 7 }, serviceRate: 10 },
  servisKdv: { lines: [L('a', 1, 12345, 20)], serviceRate: 12, serviceKdvRate: 20 },
  hepsi: {
    lines: [
      L('a', 3, 14500, 10, { discount: 4350 }),
      L('b', 1, 9500, 20),
      L('c', 2, 4471, 1, { discount: 1341 }),
      L('d', 1, 6000, 10, { complimentary: true }),
      L('e', 1, 22000, 20, { voided: true }),
      L('f', 5, 1999, 0),
    ],
    discount: { type: 'amount', value: 3333 },
    serviceRate: 7,
  },
};

function siparisCiktisi() {
  const sonuc: Record<string, unknown> = {};
  for (const [ad, input] of Object.entries(SIPARISLER)) {
    const totals = calcOrder(input);
    const lines = itemPayLines(
      input.lines.map((l) => ({ id: l.id, qty: l.qty, paidQty: 0 })),
      [],
    );
    sonuc[ad] = {
      totals,
      kalemler: itemsBreakdown(
        totals,
        lines,
        input.lines.map((l) => ({ lineId: l.id, qty: Math.max(1, l.qty - 1) })),
      ),
      kalan: lines.map((l) => unpaidLineAmount(totals, l, totals.total)),
      bolus: input.lines.filter((l) => l.qty > 1).map((l) => splitLineDiscount(input, lines, l.id, 1)),
      iade: input.lines.length ? refundCalc(input, [{ lineId: input.lines[0]!.id, qty: 1 }]) : null,
      paylasim: [2, 3, 7].map((n) => splitState(n, 1, totals.total)),
      elle: splitAmountsError([totals.total - 100, 100], 2, totals.total),
    };
  }
  // Kalem bazlı kısmi ödemeden sonra kalan (ödenmiş adet ve tutar bilinir)
  const input = SIPARISLER.hepsi!;
  const totals = calcOrder(input);
  const lines = itemPayLines(
    input.lines.map((l) => ({ id: l.id, qty: l.qty, paidQty: l.id === 'a' ? 1 : 0 })),
    [{ items: [{ itemId: 'a', qty: 1, amount: 3000 }] }],
  );
  sonuc.kismi = { lines, kalemler: itemsBreakdown(totals, lines, [{ lineId: 'a', qty: 2 }, { lineId: 'f', qty: 3 }]), bolus: splitLineDiscount(input, lines, 'a', 1) };
  return sonuc;
}

describe('Türkiye para çıktısı değişmez (profil varsayılan)', () => {
  it('tl, tlPlain, tlCompact, tlShort, parseTL ve para yardımcıları dosyayla aynı', () => {
    altin(HESAP, { ...hesapCiktisi(), siparisler: siparisCiktisi() });
  });

  it('elle seçilmiş örnekler (dosyanın okunur özeti)', () => {
    expect([tl(123450), tlPlain(123450), tlCompact(8550), tlShort(8500), tlShort(8550)]).toEqual(['₺1.234,50', '1.234,50', '85,5', '₺85', '₺85,50']);
    expect([tl(-150), tl(0.5), tlPlain(1000000000)]).toEqual(['-₺1,50', '₺0,01', '10.000.000,00']);
    expect([parseTL('1.234,56'), parseTL('1,234.56'), parseTL('0,005'), parseTL('85 TL'), parseTL('12,5,5')]).toEqual([123456, 123456, 1, 8500, null]);
  });
});

// ─── (b) fişler ─────────────────────────────────────────────────────────────────────────────────────────────

type Props = Record<string, unknown>;
const PRINT = '../src/lib/print';
type Print = Record<'BillReceipt' | 'StoreCopyReceipt' | 'ZReceipt' | 'TeslimReceipt' | 'BankEodReceipt' | 'TestReceipt', FC<Props>>;

/** Yazdırma anı (fişteki "Yazdırma" ve "Tarih" satırları) */
const AN = Date.parse('2026-10-26T23:45:00+03:00');
let simdi: ReturnType<typeof vi.spyOn>;
beforeAll(() => {
  simdi = vi.spyOn(Date, 'now').mockReturnValue(AN);
});
afterAll(() => simdi.mockRestore());

async function fisler(): Promise<Record<string, string>> {
  const p = (await import(/* @vite-ignore */ PRINT)) as Print;
  const g = JSON.parse(readFileSync(GIRDI, 'utf8')) as { boot: Pick<BootstrapDTO, 'settings' | 'branch'>; a: OrderDTO; b: OrderDTO; x: ZSummary; z: ZSummary };
  const boot = g.boot as BootstrapDTO;
  const sade = { ...boot, branch: null, settings: { ...boot.settings, receiptCustomerName: false, receiptFooter: '', businessAddress: '', businessPhone: '' } } as BootstrapDTO;
  const sizeLabel = (s: string) => boot.settings.sizeLabels[s as 'M' | 'L'] ?? s;
  const html = (c: FC<Props>, props: Props) => renderToStaticMarkup(createElement(c, props));
  const kapanis = Date.parse('2026-10-27T00:12:00+03:00');
  const slip = {
    batchNo: '000279',
    deviceDateTime: '27.10.2026 00:14',
    grandTotalKurus: 1234567,
    acquirers: [
      { name: 'Garanti', count: 12, totalKurus: 1034567 },
      { name: 'Yapı Kredi', count: null, totalKurus: 200000 },
      { name: 'Akbank', count: 0, totalKurus: null },
    ],
    dayCardKurus: 1234517,
    trigger: 'otomatik',
    at: kapanis,
    z: null,
  };
  return {
    adisyon: html(p.BillReceipt, { order: g.a, boot, sizeLabel }),
    adisyonSade: html(p.BillReceipt, { order: g.a, boot: sade, sizeLabel }),
    adisyonPay: html(p.BillReceipt, { order: g.a, boot, sizeLabel, share: { no: 2, of: 3, amount: 36610 } }),
    musteriNushasi: html(p.BillReceipt, { order: g.b, boot, sizeLabel, copy: true }),
    odenmisAdisyon: html(p.BillReceipt, { order: g.b, boot, sizeLabel }),
    isyeriNushasi: html(p.StoreCopyReceipt, { order: g.b, boot, payments: g.b.payments, cashier: 'Kasa', at: AN, device: { receiptNo: 12, zNo: 3, docId: 'PAVO-0001', docLabel: 'fiş' } }),
    isyeriNushasiKalan: html(p.StoreCopyReceipt, { order: g.a, boot, payments: g.a.payments, cashier: null, at: AN }),
    isyeriNushasiIkram: html(p.StoreCopyReceipt, { order: g.b, boot, payments: [], cashier: 'Kasa', at: AN, comp: 'İkram' }),
    araRapor: html(p.ZReceipt, { boot, date: '2026-10-26', zNo: 7, s: g.x, closedAt: null }),
    gunSonu: html(p.ZReceipt, { boot, date: '2026-10-26', zNo: 7, s: g.z, closedAt: kapanis }),
    teslim: html(p.TeslimReceipt, { boot, date: '2026-10-26', zNo: 7, closedAt: kapanis, by: 'Müdür', to: 'Patron', amount: 20000, keep: 130075 }),
    teslimKalansiz: html(p.TeslimReceipt, { boot: sade, date: '2026-10-26', zNo: 7, closedAt: null, by: 'Müdür', to: 'Patron', amount: 1234567, keep: null }),
    bankaGunSonu: html(p.BankEodReceipt, { boot, slip }),
    bankaGunSonuUyumlu: html(p.BankEodReceipt, { boot, slip: { ...slip, dayCardKurus: 1234567, trigger: 'elle', deviceDateTime: null } }),
    bankaGunSonuBos: html(p.BankEodReceipt, { boot, slip: { ...slip, acquirers: [], grandTotalKurus: null, dayCardKurus: null } }),
    deneme: html(p.TestReceipt, { boot, printer: 'XP-80C' }),
  };
}

describe('Türkiye fişleri değişmez (src/lib/print.tsx)', () => {
  afterEach(() => etkinDiliKur('tr'));

  it.each(DILLER)('her fişin HTML’i dosyayla bayt bayt aynı (cihazın dili: %s)', async (cihaz) => {
    etkinDiliKur(cihaz);
    const f = await fisler();
    altin(FIS, f);
    // Girdi gerçekten tutar taşıyor: indirim, ikram, iptal, servis, kısmi ödeme, bahşiş, KDV dökümü
    expect(f.adisyon).toContain('Servis %10');
    expect(f.adisyon).toContain('İndirim (Öğrenci)');
    expect(f.adisyon).toContain('Kalan');
    expect(f.isyeriNushasi).toContain('bahşiş');
    expect(f.gunSonu).toContain('FARK');
  });
});
