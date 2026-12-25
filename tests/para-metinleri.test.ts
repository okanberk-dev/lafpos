import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement, type FC } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  birimeYuvarla,
  kupurler,
  paraAdi,
  paraAyarla,
  paraAyraclari,
  paraOndalikAyraci,
  paraSimgeOnu,
  paraSimgesi,
  paraYerTutucu,
  suggestCash,
  tl,
  tlFis,
  tlParcalari,
  tlPlain,
  parseTL,
  splitEven,
  tlKesinPlain,
  tutarIcerir,
} from '@shared/money';
import { calcOrder } from '@shared/order-calc';
import { money } from '@shared/kasa-raporu-metni';
import type { BootstrapDTO, OrderDTO, ZSummary } from '@shared/types';
import { denominations, savedCount } from '../src/lib/cashCount';
import { applyNumpadKey, groupTyped, numpadKeyOf, typeOverPrefill } from '../src/lib/numpad';

/**
 * Elle yazılmış para birimi metinleri şube profilinden (KP-5b; docs/09-KENYA-PERAKENDE.md KP-5): simge, ad, fişin son eki,
 * girdi yer tutucusu, sayımın banknotları ve nakit önerisi biçimleyiciden ve para biriminin tablosundan. Türk lirasında
 * her yazım bugünküyle bayt bayt aynı (fişlerin HTML'i tests/para-sabit.test.ts'te); Kenya şilini profilli kasada
 * hiçbir fişte "₺" ya da "TL" yok (fişlerin HTML'i tests/fixtures/fis-kes.golden.json'da). Kaynak taraması: kasanın
 * kaynağında elle "₺" ve "TL" yalnız Türkiye'ye özel dosyalarda
 */

const KES = { paraBirimi: 'KES', yerel: 'en-KE', kesir: 0 };
const NB = '\u00a0';
const URET = process.env.ASILPOS_GOLDEN === '1';

function altin(url: URL, deger: unknown) {
  const metin = `${JSON.stringify(deger, null, 2)}\n`;
  if (URET || !existsSync(url)) writeFileSync(url, metin);
  expect(metin).toBe(readFileSync(url, 'utf8'));
}

const DEGERLER = [0, 1, 5, 50, 99, 100, 101, 8500, 8550, 12345, 123450, 526000, 1000000, 123456000, -50, -150, -123450, 0.5];

afterEach(() => {
  paraAyarla(null);
});

describe('Türk lirası: yeni yardımcılar bugünkü elle yazımın aynısı', () => {
  it('simge, fiş son eki, yer tutucu, ayraçlar', () => {
    expect([paraSimgesi(), paraSimgeOnu(), paraYerTutucu(), paraOndalikAyraci()]).toEqual(['₺', '₺', '0,00', ',']);
    expect(paraAyraclari()).toEqual({ ondalik: ',', binlik: '.' });
    // Fişlerin bugünkü `${tlPlain(k)} TL` yazımı ve sabit "0,00 TL"
    for (const k of DEGERLER) expect(tlFis(k)).toBe(`${tlPlain(k)} TL`);
    expect(tlFis(0)).toBe('0,00 TL');
    expect(tlPlain(0)).toBe('0,00');
  });

  it('adlar: lira ve kuruş (Türkçe, İngilizce)', () => {
    expect(paraAdi()).toEqual({ ana: 'lira', alt: 'kuruş' });
    expect(paraAdi('en')).toEqual({ ana: 'lira', alt: 'kurus' });
  });

  it('parçalar tl() ile aynı metni kurar (rakam iri, kuruş soluk): ₺ / 1.234 / ,50', () => {
    expect(tlParcalari(123450)).toEqual({ simge: '₺', tam: '1.234', kesir: ',50' });
    for (const k of DEGERLER) {
      const { simge, tam, kesir } = tlParcalari(k);
      const eksi = tam.startsWith('-') ? '-' : '';
      expect(`${eksi}${simge}${tam.replace(/^-/, '')}${kesir}`).toBe(tl(k));
    }
  });

  it('sayım listesi ve nakit önerisi bugünkü liste ve sıra', () => {
    expect([...denominations()]).toEqual([20000, 10000, 5000, 2000, 1000, 500, 100, 50, 25, 10, 5]);
    expect([...kupurler()]).toEqual([20000, 10000, 5000, 2000, 1000, 500, 100, 50, 25, 10, 5]);
    expect(suggestCash(18750, [10000, 20000, 50000, 100000])).toEqual([19000, 20000, 50000, 100000]);
  });

  it('tuş takımıyla yazılan tutar: binlik nokta, ondalık virgül', () => {
    expect([groupTyped(''), groupTyped('1250'), groupTyped('1250,5'), groupTyped('45.9'), groupTyped('1234567')]).toEqual(['0', '1.250', '1.250,5', '45,9', '1.234.567']);
  });

  it('kör kasada tutar yazan ret iletisi tanınır', () => {
    expect(tutarIcerir('Ödenecek ₺5,00 kaldı')).toBe(true);
    expect(tutarIcerir('Kapatılamadı; adisyonu açıp bakın')).toBe(false);
  });

  it('WhatsApp gün sonu metni panelin biçiminde ("12.500 ₺")', () => {
    expect([money(12500), money(12500.5), money(0)]).toEqual([`12.500${NB}₺`, `12.500,50${NB}₺`, `0${NB}₺`]);
  });
});

describe('Kenya şilini: simge, ad, son ek ve küpürler tablodan', () => {
  beforeAll(() => {
    paraAyarla(KES);
  });

  it('simge kod olarak; fişin son eki yok, simgeli tutar; yer tutucu kesirsiz', () => {
    paraAyarla(KES);
    expect([paraSimgesi(), paraSimgeOnu(), paraYerTutucu(), paraOndalikAyraci()]).toEqual(['KES', `KES${NB}`, '0', '']);
    expect(paraAyraclari()).toEqual({ ondalik: '.', binlik: ',' });
    expect([tlFis(526000), tlFis(123456000), tlFis(0)]).toEqual([`KES${NB}5,260`, `KES${NB}1,234,560`, `KES${NB}0`]);
    for (const k of DEGERLER) expect(tlFis(k)).not.toMatch(/₺|\bTL\b/);
  });

  it('adlar: şilin, alt birim yok (tam şilin); kesir 1 ise sent', () => {
    paraAyarla(KES);
    expect(paraAdi()).toEqual({ ana: 'şilin', alt: null });
    expect(paraAdi('en')).toEqual({ ana: 'shilling', alt: null });
    paraAyarla({ ...KES, kesir: 1 });
    expect(paraAdi()).toEqual({ ana: 'şilin', alt: 'sent' });
    expect(paraAdi('en')).toEqual({ ana: 'shilling', alt: 'cent' });
  });

  it('parçalar: kod ve sayı, kuruş kuyruğu yok', () => {
    paraAyarla(KES);
    expect(tlParcalari(526000)).toEqual({ simge: `KES${NB}`, tam: '5,260', kesir: '' });
    expect(tlParcalari(-526000)).toEqual({ simge: `KES${NB}`, tam: '-5,260', kesir: '' });
  });

  it('sayım: banknot 1000, 500, 200, 100, 50, madeni 40, 20, 10, 5, 1; kuruşlu küpür yok', () => {
    paraAyarla(KES);
    expect([...denominations()]).toEqual([100000, 50000, 20000, 10000, 5000, 4000, 2000, 1000, 500, 100]);
    for (const d of denominations()) expect(d % 100).toBe(0);
  });

  it('nakit önerisi mantıklı tutarlar: banknotun katına yukarı, tam şilin', () => {
    paraAyarla(KES);
    expect(suggestCash(526000)).toEqual([530000, 540000, 550000, 600000]);
    expect(suggestCash(18700)).toEqual([20000, 50000, 100000]);
    expect(suggestCash(5000)).toEqual([10000, 20000, 50000, 100000]);
    expect(suggestCash(526000, [1000000])).toEqual([530000, 540000, 550000, 600000]);
    for (const due of [100, 4900, 18700, 99900, 526000, 1234500]) {
      const s = suggestCash(due);
      expect(s.length).toBeGreaterThan(0);
      for (const v of s) {
        expect(v).toBeGreaterThan(due);
        expect(v % 5000).toBe(0);
      }
    }
  });

  it('tuş takımıyla yazılan tutar yerelin binliğiyle', () => {
    paraAyarla(KES);
    expect([groupTyped('5260'), groupTyped('1234560'), groupTyped('')]).toEqual(['5,260', '1,234,560', '0']);
  });

  it('klavyeyle yazılan tutar: en-KE alışkanlığıyla "1,000" ve "5.260" binliktir, kesir hanesi yok', () => {
    // Ödeme penceresi, açılış, kasa hareketi, sayım toplamı, indirim tutarı: hepsi tuş takımı kuralından geçer
    const yaz = (metin: string, onceden = false) => {
      let v = '';
      let doldurulmus = onceden;
      for (const key of metin) {
        const a = numpadKeyOf({ key }, true);
        if (a?.type !== 'key') continue;
        v = typeOverPrefill(v, a.key, doldurulmus, { decimal: true, maxLength: 9 });
        doldurulmus = false;
      }
      return v;
    };
    paraAyarla(KES);
    expect(numpadKeyOf({ key: ',' }, true)).toBeNull();
    expect(numpadKeyOf({ key: '.', code: 'NumpadDecimal' }, true)).toBeNull();
    expect([yaz('1,000'), yaz('5,260'), yaz('5.260'), yaz('1,234,560')]).toEqual(['1000', '5260', '5260', '1234560']);
    expect([parseTL(yaz('1,000')), parseTL(yaz('5,260'))]).toEqual([100000, 526000]);
    // Ekrandaki tuşlar da: "," metne girmez, "00" iki sıfır
    expect([applyNumpadKey('52', ',', { decimal: true }), applyNumpadKey('52', '00', { decimal: true })]).toEqual(['52', '5200']);
    // Türk lirasında bugünkü gibi: virgül ondalık, iki hane
    paraAyarla(null);
    expect([yaz('5,260'), yaz('45,90'), yaz('2.000')]).toEqual(['5,26', '45,90', '2000']);
    expect(numpadKeyOf({ key: ',' }, true)).toEqual({ type: 'key', key: ',' });
  });

  it('kör kasada KES kodlu ret iletisi tanınır; sözcük içindeki harfler sayılmaz', () => {
    paraAyarla(KES);
    expect(tutarIcerir(`Ödenecek KES${NB}5,260 kaldı`)).toBe(true);
    expect(tutarIcerir('KES 5,260')).toBe(true);
    expect(tutarIcerir('KESİM yapılamadı')).toBe(false);
    expect(tutarIcerir('Kapatılamadı')).toBe(false);
  });

  it('WhatsApp gün sonu metni kasanın para biçimiyle', () => {
    paraAyarla(KES);
    expect([money(5260), money(5260.4), money(0)]).toEqual([`KES${NB}5,260`, `KES${NB}5,260`, `KES${NB}0`]);
  });
});

describe('saklanmış sayım (b:<küpür>)', () => {
  it('Türk lirası: bilinen anahtarlar sayımı açar; bilinmeyen anahtar ekranı bozmaz, sayım toplamla açılır', () => {
    expect(savedCount(70000, { 'b:20000': 3, 'b:10000': 1, 'm:Kart': 500 })).toEqual({ countedCash: 70000, banknotes: { '20000': 3, '10000': 1 }, methodCounts: { Kart: 500 }, touched: true });
    // KES küpürü (40 şilin) Türk lirası listesinde yok: alınmaz, toplam tutmaz, sayım toplamla
    expect(savedCount(70000, { 'b:20000': 3, 'b:4000': 25 })).toEqual({ countedCash: 70000, banknotes: {}, methodCounts: {}, touched: true });
    expect(savedCount(1000, { 'b:abc': 2, 'b:': 1, 'b:-5': 3 })).toEqual({ countedCash: 1000, banknotes: {}, methodCounts: {}, touched: true });
  });

  it('Kenya şilini: 40 şilinlik madeni para anahtarı tanınır; Türk lirasının 25 kuruşu tanınmaz', () => {
    paraAyarla(KES);
    expect(savedCount(208000, { 'b:100000': 2, 'b:4000': 2 })).toEqual({ countedCash: 208000, banknotes: { '100000': 2, '4000': 2 }, methodCounts: {}, touched: true });
    expect(savedCount(100, { 'b:25': 4 })).toEqual({ countedCash: 100, banknotes: {}, methodCounts: {}, touched: true });
  });
});

// ─── Fişler: Kenya şilini profilinin HTML'i ayrı dosyada ──────────────────────────────────────────────────────

type Props = Record<string, unknown>;
const PRINT = '../src/lib/print';
type Print = Record<'BillReceipt' | 'StoreCopyReceipt' | 'ZReceipt' | 'TeslimReceipt' | 'BankEodReceipt' | 'TestReceipt', FC<Props>>;
const FIS_KES = new URL('./fixtures/fis-kes.golden.json', import.meta.url);
const GIRDI = new URL('./fixtures/fis-girdileri.json', import.meta.url);
const AN = Date.parse('2026-10-26T23:45:00+03:00');

/**
 * Kenya şilini fişlerinin girdisi: Türkiye fişlerinin girdisinden (fis-girdileri.json) gerçek bir Kenya kasasının
 * yazacağı gibi türetilir. Birim fiyat, seçenek farkı, tutar indirimi, ödeme ve kasa tutarları tam şilin; adisyonun
 * toplamları order-calc'tan kesir 0 ile (sunucunun her yazmada yaptığı gibi); gün sonu raporu bu iki adisyondan toplanır
 * (net satış = brüt − indirim + servis, ödemeler ve KDV tablosu net satışa, beklenen nakit kasanın hareketlerine eşit)
 */
function kesGirdileri(g: { a: OrderDTO; b: OrderDTO; z: ZSummary }) {
  const birim = (k: number) => birimeYuvarla(k, 0);
  const siparis = (o: OrderDTO, tamOdendi: boolean): OrderDTO => {
    const items = o.items.map((i) => ({ ...i, unitPrice: birim(i.unitPrice), basePrice: birim(i.basePrice), discount: birim(i.discount), options: i.options.map((x) => ({ ...x, price: birim(x.price) })) }));
    const discountValue = o.discountType === 'amount' && o.discountValue != null ? birim(o.discountValue) : o.discountValue;
    const totals = calcOrder({
      lines: items.map((i) => ({ id: i.id, qty: i.qty, unitPrice: i.unitPrice, kdvRate: i.kdvRate, discount: i.discount, complimentary: i.complimentary, voided: i.voided })),
      discount: o.discountType && discountValue != null ? { type: o.discountType, value: discountValue } : null,
      serviceRate: o.serviceRate,
      kesir: 0,
    });
    const payments = o.payments.map((p) => ({ ...p, amount: tamOdendi ? totals.total : birim(p.amount), tip: birim(p.tip) }));
    const paid = payments.reduce((t, p) => t + p.amount, 0);
    return { ...o, items, discountValue, totals, total: totals.total, payments, paid };
  };
  const a = siparis(g.a, false);
  const b = siparis(g.b, true);
  const ikisi = [a, b];
  const topla = (f: (o: OrderDTO) => number) => ikisi.reduce((t, o) => t + f(o), 0);
  const netSales = topla((o) => o.total);
  const nakit = topla((o) => o.payments.filter((p) => p.zField === 'cash').reduce((t, p) => t + p.amount, 0));
  const kart = netSales - nakit;
  const kdvMap = new Map<number, { rate: number; gross: number; base: number; kdv: number }>();
  for (const r of ikisi.flatMap((o) => o.totals.kdv)) {
    const m = kdvMap.get(r.rate) ?? { rate: r.rate, gross: 0, base: 0, kdv: 0 };
    kdvMap.set(r.rate, { rate: r.rate, gross: m.gross + r.gross, base: m.base + r.base, kdv: m.kdv + r.kdv });
  }
  const urun = new Map<string, number>();
  for (const o of ikisi)
    for (const i of o.items) {
      const ad = i.size && i.size !== 'TEK' ? `${i.name} ${i.size}` : i.name;
      urun.set(ad, (urun.get(ad) ?? 0) + (o.totals.lineNet[i.id] ?? 0));
    }
  const z = g.z;
  const openingCash = birim(z.openingCash);
  const cashOut = birim(z.cashOut);
  const expectedCash = openingCash + nakit + z.cashIn - cashOut - z.handedOver;
  const countedCash = birim(z.countedCash ?? 0);
  const kes: ZSummary = {
    ...z,
    gross: topla((o) => o.totals.gross),
    discounts: topla((o) => o.totals.lineDiscounts + o.totals.orderDiscount),
    complimentary: topla((o) => o.totals.complimentary),
    voided: topla((o) => o.totals.voided),
    service: topla((o) => o.totals.service),
    netSales,
    payments: z.payments.map((p) => ({ ...p, amount: p.zField === 'cash' ? nakit : kart, tips: birim(p.tips) })),
    byZField: { ...z.byZField, cash: nakit, card: kart },
    offDevice: { ...z.offDevice, card: kart, cash: nakit },
    kdv: [...kdvMap.values()],
    openingCash,
    cashOut,
    expectedCash,
    countedCash,
    cashDiff: countedCash - expectedCash,
    topProducts: z.topProducts.map((t) => ({ ...t, amount: urun.get(t.name) ?? 0 })),
    byUser: z.byUser.map((u, i) => ({ ...u, amount: ikisi[i]!.total })),
  };
  return { a, b, z: kes };
}

describe('Kenya şilini fişleri (src/lib/print.tsx)', () => {
  let simdi: ReturnType<typeof vi.spyOn>;
  beforeAll(() => {
    simdi = vi.spyOn(Date, 'now').mockReturnValue(AN);
  });
  afterAll(() => simdi.mockRestore());

  it('her fişin HTML’i dosyayla aynı; "₺" ve "TL" yok, toplamlar "KES" önde ve kesirsiz', async () => {
    paraAyarla(KES);
    const p = (await import(/* @vite-ignore */ PRINT)) as Print;
    const tr = JSON.parse(readFileSync(GIRDI, 'utf8')) as { boot: Pick<BootstrapDTO, 'settings' | 'branch'>; a: OrderDTO; b: OrderDTO; x: ZSummary; z: ZSummary };
    const boot = tr.boot as BootstrapDTO;
    const g = kesGirdileri(tr);
    // Girdi gerçek bir Kenya kasasınınki gibi tutarlı: toplam tam şilin, matrah + KDV = toplam, ödenen + kalan = toplam,
    // ara toplam − indirim + servis = toplam; gün sonunda ödemeler ve KDV tablosu net satışa eşit
    for (const o of [g.a, g.b]) {
      const t = o.totals;
      expect(o.total % 100).toBe(0);
      expect(t.kdv.reduce((x, r) => x + r.base + r.kdv, 0)).toBe(o.total);
      expect(t.gross - t.lineDiscounts - t.orderDiscount + t.service).toBe(o.total);
      expect(o.payments.reduce((x, p) => x + p.amount, 0) + (o.total - o.paid)).toBe(o.total);
      for (const p of o.payments) expect(p.amount % 100).toBe(0);
    }
    expect(g.a.total - g.a.paid).toBeGreaterThan(0);
    expect(g.b.paid).toBe(g.b.total);
    expect(g.z.gross - g.z.discounts + g.z.service).toBe(g.z.netSales);
    expect(g.z.payments.reduce((x, p) => x + p.amount, 0)).toBe(g.z.netSales);
    expect(g.z.kdv.reduce((x, r) => x + r.base + r.kdv, 0)).toBe(g.z.netSales);
    expect(g.z.topProducts.reduce((x, t) => x + t.amount, 0)).toBe(g.z.netSales - g.z.service);
    const pay = splitEven(g.a.total - g.a.paid, 3, 0);
    const sizeLabel = (s: string) => boot.settings.sizeLabels[s as 'M' | 'L'] ?? s;
    const html = (c: FC<Props>, props: Props) => renderToStaticMarkup(createElement(c, props));
    const kapanis = Date.parse('2026-10-27T00:12:00+03:00');
    const slip = {
      batchNo: '000279',
      deviceDateTime: '27.10.2026 00:14',
      grandTotalKurus: 123456000,
      acquirers: [{ name: 'Equity', count: 12, totalKurus: 123456000 }],
      dayCardKurus: 123456000,
      trigger: 'otomatik',
      at: kapanis,
      z: null,
    };
    const f = {
      adisyon: html(p.BillReceipt, { order: g.a, boot, sizeLabel }),
      adisyonPay: html(p.BillReceipt, { order: g.a, boot, sizeLabel, share: { no: 2, of: 3, amount: pay[1]! } }),
      musteriNushasi: html(p.BillReceipt, { order: g.b, boot, sizeLabel, copy: true }),
      isyeriNushasi: html(p.StoreCopyReceipt, { order: g.b, boot, payments: g.b.payments, cashier: 'Kasa', at: AN }),
      isyeriNushasiKalan: html(p.StoreCopyReceipt, { order: g.a, boot, payments: g.a.payments, cashier: null, at: AN }),
      isyeriNushasiIkram: html(p.StoreCopyReceipt, { order: g.b, boot, payments: [], cashier: 'Kasa', at: AN, comp: 'İkram' }),
      gunSonu: html(p.ZReceipt, { boot, date: '2026-10-26', zNo: 7, s: g.z, closedAt: kapanis }),
      teslim: html(p.TeslimReceipt, { boot, date: '2026-10-26', zNo: 7, closedAt: kapanis, by: 'Müdür', to: 'Patron', amount: 123456000, keep: 526000 }),
      bankaGunSonu: html(p.BankEodReceipt, { boot, slip }),
      deneme: html(p.TestReceipt, { boot, printer: 'XP-80C' }),
    };
    altin(FIS_KES, f);
    for (const [ad, h] of Object.entries(f)) {
      expect([ad, /₺|\bTL\b/.test(h)]).toEqual([ad, false]);
    }
    expect(f.adisyon).toMatch(new RegExp(`class="rc-r">KES${NB}[\\d,]+</span>`));
    // Fişin rakamları girdinin tutarlı tutarları: TOPLAM, Ödenen, Kalan, PAYINIZ ve KDV tablosunun matrahı ve vergisi
    expect(f.adisyon).toContain(`class="rc-r">${tlFis(g.a.total)}</span>`);
    expect(f.adisyon).toContain(`>${tlPlain(g.a.paid)}<`);
    expect(f.adisyon).toContain(`>${tlFis(g.a.total - g.a.paid)}<`);
    expect(f.adisyonPay).toContain(tlFis(pay[1]!));
    for (const r of g.a.totals.kdv) {
      expect(f.adisyon).toContain(tlKesinPlain(r.base));
      expect(f.adisyon).toContain(tlKesinPlain(r.kdv));
    }
    expect(f.gunSonu).toContain(tlFis(g.z.netSales));
    expect(f.teslim).toContain(`KES${NB}1,234,560`);
    expect(f.isyeriNushasiIkram).toContain(`KES${NB}0`);
    expect(f.deneme).toContain(`>0<`);
    expect(f.deneme).toContain(`KES${NB}0`);
  });
});

// ─── Kaynak taraması: elle "₺" ve "TL" yalnız Türkiye'ye özel dosyalarda ─────────────────────────────────────

/**
 * Yorum dışında "₺" ya da sözcük olarak "TL" yazabilen dosyalar ve her birinde kaç kez. Her biri Türkiye'ye özel
 * (gerekçe envanterde: yazarkasa, Uzaktan'ın kasa başına para birimi KP-11'de, panelin Türk lirası metni) ya da
 * biçimleyicinin tablosu ve ayrıştırıcısı (shared/money.ts: Türk lirasının simgesi ve fiş eki, bugünkü yazımı bayt bayt
 * koruyan Türk lirası biçimi, simge ayıklayıcı ve parseTL). Sayı dosya düzeyinde değil geçiş düzeyinde: izinli dosyaya
 * eklenen yeni elle yazım da bu testi düşürür; biçimleyiciden (shared/money.ts) yazın
 */
const IZINLI: Record<string, number> = {
  'server/okc/providers/pavo.ts': 1,
  // Kayıtlı cümledeki tutarı tanıyan kalıplar (denetim satırı gösterilirken): ekrana yazılmaz
  'shared/sunucu-metni.ts': 3,
  // Asistanın isteminde araç yanıtının okunur tutarına örnek (kurulum betiğinden buraya taşındı): ekrana yazılmaz
  'shared/asistan-istemci.ts': 1,
  'shared/ayar-farki.ts': 1,
  'shared/kasa-raporu-metni.ts': 1,
  // Yalnız varsayılan özet yazımı (`LIRA_OZETI`: Uzaktan ve Türkiye kasası); başka para birimli kasa kendi yazımını verir
  'shared/kontrol.ts': 1,
  'shared/menu-ikiz.ts': 2,
  'shared/money.ts': 10,
  'shared/panel-fiyat.ts': 1,
  'shared/surum-donusu.ts': 1,
  // Türk lirasında bugünkü sınır metinleri; başka para birimli kasa seçiliyken ekranın biçimiyle (KP-11/2). Uzaktan'ın
  // öteki yönetim ekranları etiketi biçimleyicinin simgesinden yazar (KP-11/4)
  'src/pages/kontrol/yardimci.ts': 2,
};

function dosyalar(kok: string): string[] {
  return readdirSync(kok).flatMap((ad) => {
    const yol = join(kok, ad);
    return statSync(yol).isDirectory() ? dosyalar(yol) : /\.(ts|tsx|mjs|js)$/.test(ad) ? [yol] : [];
  });
}

/** Yorumlar (blok, satır ve JSX yorumu) silinir; dizedeki "//" (adres) satır yorumu sayılmaz */
const yorumsuz = (metin: string) => metin.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');

describe('kaynak taraması (kasa: src, server, shared)', () => {
  it('yorum dışında "₺" ve "TL" yalnız izinli dosyalarda ve izinli sayıda', () => {
    const bulunan = Object.fromEntries(
      ['src', 'server', 'shared']
        .flatMap(dosyalar)
        .map((f) => f.split('\\').join('/'))
        .sort()
        .map((f) => [f, (yorumsuz(readFileSync(f, 'utf8')).match(/₺|(?<![\p{L}\d_])TL(?![\p{L}\d_])/gu) ?? []).length] as const)
        .filter(([, n]) => n > 0),
    );
    expect(bulunan).toEqual(IZINLI);
  });

  it('sayaç geçişi sayar: izinli dosyaya eklenen ikinci elle yazım da yakalanır', () => {
    const say = (m: string) => (yorumsuz(m).match(/₺|(?<![\p{L}\d_])TL(?![\p{L}\d_])/gu) ?? []).length;
    expect(say("const a = `${x} ₺`;\nconst b = (k) => `${tlPlain(k)} TL`; // ₺ yorumda")).toBe(2);
    expect(say("const c = 'TLS ve KTL sayılmaz';")).toBe(0);
  });

  it('banknot listesi tek yerde (shared/money.ts PARA_SIMGELERI): sayım ve nakit önerisi elle liste tutmaz', () => {
    for (const f of ['src/lib/cashCount.ts', 'src/pages/cash/CashCount.tsx', 'src/pages/cash/DayCloseFlow.tsx', 'src/pages/cash/ShiftHandover.tsx', 'src/pages/cash/CashPage.tsx', 'src/pages/order/PaymentModal.tsx']) {
      const m = yorumsuz(readFileSync(f, 'utf8'));
      expect([f, /\[\s*20000\s*,\s*10000|\[\s*1000\s*,\s*2000\s*,\s*5000/.test(m)]).toEqual([f, false]);
    }
  });
});
