import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createElement, type FC } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { type Dil, type DilAnahtari, DILLER, en, etkinDiliKur, tr } from '@shared/dil';
import { paraAyarla, tlFis, tlPlain } from '@shared/money';
import { profilOku, type SubeProfili, VARSAYILAN_PROFIL } from '@shared/profil';
import type { BootstrapDTO, IadeBelgesiDTO, OrderDTO, ZSummary } from '@shared/types';
import { vergiAyarla } from '@shared/vergi';

/**
 * Gün sonu (Z), ara rapor (X), teslim ve deneme fişinin İngilizcesi ve eğitim gününün damgası (KP-19/1, KP-19/2). Kenya
 * mağazasının fişleri dosyayla (tests/fixtures/fis-kenya-gun-sonu.golden.json) cihazın iki dilinde de aynı; yalnız bilerek
 * yeniden üretilir: ASILPOS_GOLDEN=1 npx vitest run --project node tests/fis-gun-sonu-en.test.ts. Türkiye'nin aynı fişleri
 * ayrı dosyalarda kilitli ve bu işle değişmez: tests/para-sabit.test.ts (fis-tr) ve tests/fis-dili.test.ts (fis-dili-tr).
 *
 * Damga: fişin ait olduğu gün eğitim günüyse (kapanmış günde `trainingDay`, açık günde açılış verisinin
 * `integrations.trainingDay`'i, sunucuda `trainingDayNow`) ve fişin dili Türkçe değilse. Canlıya geçmiş kasada ikisi de hep
 * false: deneme yeniden açılsa da gerçek günün fişine damga basılmaz
 */

const DOSYA = new URL('./fixtures/fis-kenya-gun-sonu.golden.json', import.meta.url);
const URET = process.env.ASILPOS_GOLDEN === '1';

type Props = Record<string, unknown>;
const PRINT = '../src/lib/print';
type Print = Record<'BillReceipt' | 'StoreCopyReceipt' | 'IadeFisi' | 'ZReceipt' | 'TeslimReceipt' | 'TestReceipt', FC<Props>>;

const AN = Date.parse('2026-12-15T22:40:00+03:00');
let simdi: ReturnType<typeof vi.spyOn>;
beforeAll(() => {
  simdi = vi.spyOn(Date, 'now').mockReturnValue(AN);
});
afterEach(() => {
  etkinDiliKur('tr');
  paraAyarla(null);
  vergiAyarla(null);
});
afterAll(() => simdi.mockRestore());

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
const KE_KAFE: SubeProfili = { ...KE, isTuru: 'kafe', sektor: undefined };
/** Dili İngilizce seçilmiş Türkiye mağazası: yazarkasa açık (Türkiye), masa kapalı (mağaza) */
const TR_EN: SubeProfili = { v: 1, ulke: 'TR', isTuru: 'perakende', sektor: 'ev_yasam', paraBirimi: 'TRY', yerel: 'tr-TR', kesir: 2, dil: 'en', ozellikler: ['barkod', 'stok', 'iade'] };
const TR_MAGAZA: SubeProfili = { ...TR_EN, dil: 'tr' };

const ACIK_GUN = { id: 'D9', date: '2026-12-15', zNo: 6, openedAt: AN - 12 * 3_600_000, openedByName: 'Grace Wanjiru', openingCash: 500_000, closedAt: null };

/** `integrations`: kasanın şimdiki kipi (sunucunun açılış verisi: `deneme` trainingMode, `trainingDay` trainingDayNow) */
const boot = (profil: SubeProfili | undefined, integrations: Props = {}) =>
  ({
    ...(profil ? { profil } : {}),
    branch: { name: 'Village Market', code: 'VMK' },
    day: ACIK_GUN,
    integrations,
    settings: {
      businessName: 'Casa Linen & Home',
      receiptHeader: 'Bedding · Kitchen · Fragrance',
      businessAddress: 'Limuru Road, Gigiri, Nairobi',
      businessPhone: '+254 700 000 000',
      receiptFooter: 'Thank you for shopping with us',
      sizeLabels: { M: 'Medium', L: 'Large' },
      receiptCustomerName: false,
      serviceMode: 'self',
    },
  }) as unknown as BootstrapDTO;

/** Kenya mağazasının bir günü (alt birim; tam şilin): M-Pesa, kart, nakit; teslim, şirket kartı, açık hesap tahsilatı, sayım */
const GUN: ZSummary = {
  orders: 64,
  receipts: 61,
  guests: 61,
  gross: 48_215_000,
  discounts: 1_215_000,
  complimentary: 310_000,
  odenmez: 145_000,
  zayi: 70_000,
  voided: 210_000,
  voidAfterSendCount: 0,
  service: 0,
  netSales: 47_000_000,
  payments: [
    { methodId: 'mpesa', name: 'M-Pesa', zField: 'other', channel: null, count: 38, amount: 29_500_000, tips: 0 },
    { methodId: 'kart', name: 'Card', zField: 'card', channel: null, count: 12, amount: 11_000_000, tips: 0 },
    { methodId: 'nakit', name: 'Cash', zField: 'cash', channel: null, count: 11, amount: 6_500_000, tips: 0 },
  ],
  byZField: { cash: 6_500_000, card: 11_000_000, meal_card: 0, online: 0, other: 29_500_000 },
  // Sunucu yazarkasasız kasada da gönderir: mağazanın fişinde blok yok
  offDevice: { card: 11_000_000, cash: 6_500_000 } as ZSummary['offDevice'],
  kdv: [
    { rate: 16, code: 'B', gross: 41_760_000, base: 36_000_000, kdv: 5_760_000 },
    { rate: 0, code: 'C', gross: 3_240_000, base: 3_240_000, kdv: 0 },
    { rate: 0, code: 'A', exempt: true, gross: 2_000_000, base: 2_000_000, kdv: 0 },
  ],
  tips: 0,
  cariSales: 0,
  cariCollections: 1_200_000,
  cashIn: 200_000,
  cashOut: 350_000,
  handedOver: 5_000_000,
  handedOverBy: [{ userId: 'u1', name: 'Faith Njeri', count: 1, amount: 5_000_000 }],
  companyCard: 450_000,
  openingCash: 500_000,
  expectedCash: 3_050_000,
  countedCash: 3_000_000,
  cashDiff: -50_000,
  onlineOrders: 0,
  onlineTotal: 0,
  topProducts: [],
  byUser: [],
  openOrdersAtClose: 0,
};
/** Gün açıkken ara rapor (X): sayım, teslim ve fark yok */
const ARA: ZSummary = { ...GUN, handedOver: 0, handedOverBy: undefined, countedCash: null, cashDiff: null, expectedCash: 8_050_000 };

const TESLIM = { date: '2026-12-15', zNo: 6, closedAt: AN - 10 * 60_000, by: 'Brian Otieno', to: 'Faith Njeri', amount: 5_000_000, keep: 500_000 };

async function cizer(profil: SubeProfili | undefined, cihaz: Dil = 'tr') {
  const p = (await import(/* @vite-ignore */ PRINT)) as Print;
  paraAyarla(profil ?? null);
  vergiAyarla(profil ?? null);
  etkinDiliKur(cihaz);
  return (c: keyof Print, props: Props, integrations: Props = {}) => renderToStaticMarkup(createElement(p[c], { boot: boot(profil, integrations), sizeLabel: (s: string) => s, ...props }));
}

/** Gün sonu fişleri: Z, X, teslim (kalanlı ve kalansız), deneme fişi; damgalı Z ve X (eğitim günü) */
async function fisler(profil: SubeProfili, cihaz: Dil): Promise<Record<string, string>> {
  const ciz = await cizer(profil, cihaz);
  return {
    gunSonu: ciz('ZReceipt', { date: '2026-12-15', zNo: 6, s: GUN, closedAt: AN - 10 * 60_000, trainingDay: false }),
    araRapor: ciz('ZReceipt', { date: '2026-12-15', zNo: 6, s: ARA, closedAt: null }),
    teslim: ciz('TeslimReceipt', { ...TESLIM, trainingDay: false }),
    teslimKalansiz: ciz('TeslimReceipt', { ...TESLIM, keep: null, trainingDay: false }),
    deneme: ciz('TestReceipt', { printer: 'XP-80C' }),
    egitimGunSonu: ciz('ZReceipt', { date: '2026-12-15', zNo: 6, s: GUN, closedAt: AN - 10 * 60_000, trainingDay: true }),
    egitimAraRapor: ciz('ZReceipt', { date: '2026-12-15', zNo: 6, s: ARA, closedAt: null }, { deneme: true, trainingDay: true }),
  };
}

/** Kâğıttaki metin: etiketler arası " | " */
const metni = (html: string) => html.replace(/<[^>]+>/g, '|').replace(/\|+/g, ' | ').replaceAll('&amp;', '&');

/** Fişin sözlükteki Türkçe metinlerinin, İngilizcesinde geçmeyen sözcükleri (fis-kenya.test.ts'teki tarama) */
const sozcukler = (s: string) => [...s.replace(/\{\w+\}/g, ' ').matchAll(/\p{L}+/gu)].map((m) => m[0].toLocaleLowerCase('tr-TR'));
const FIS_ANAHTARLARI = (Object.keys(tr) as DilAnahtari[]).filter((k) => /^(fis|vergi|iade\.z|iade\.fis|iade\.neden|islemKodu\.fisSatiri)(\.|$)/.test(k));
const INGILIZCE = new Set(FIS_ANAHTARLARI.flatMap((k) => sozcukler(en[k] ?? '')));
const TURKCE = new Set(FIS_ANAHTARLARI.flatMap((k) => sozcukler(tr[k])).filter((w) => !INGILIZCE.has(w)));
const turkceKalan = (html: string) => {
  const m = metni(html);
  return [...new Set([...(m.match(/[çğıöşüâîûÇĞİÖŞÜÂÎÛ]/g) ?? []), ...sozcukler(m).filter((w) => TURKCE.has(w))])];
};

const satir = (l: string, r: string) => `<span class="rc-l">${l}</span><span class="rc-r">${r}</span>`;
const DAMGA = '<div class="rc-stamp">THIS IS NOT AN OFFICIAL RECEIPT</div>';
const damgaSayisi = (html: string) => html.split(DAMGA).length - 1;

describe('Kenya mağazasının gün sonu, teslim ve deneme fişi İngilizce', () => {
  it.each(DILLER)('her fişin HTML’i dosyayla bayt bayt aynı (cihazın dili: %s)', async (cihaz) => {
    expect(profilOku(KE)).toEqual({ durum: 'gecerli', profil: KE });
    const metin = `${JSON.stringify(await fisler(KE, cihaz), null, 2)}\n`;
    if ((URET && cihaz === 'tr') || !existsSync(DOSYA)) writeFileSync(DOSYA, metin);
    expect(metin).toBe(readFileSync(DOSYA, 'utf8'));
  });

  it('fişte Türkçe harf ve Türkçe sözcük yok; mağazada kafe ve yazarkasa satırı yok', async () => {
    // Tarama gerçekten yakalar: gün sonunun Türkçe sözcükleri listede
    for (const w of ['brüt', 'ciro', 'kasa', 'teslim', 'beklenen', 'sayılan', 'fark', 'yazarkasadan', 'hazırlandıktan', 'yazıcı', 'imza', 'kime']) expect(TURKCE.has(w), w).toBe(true);
    for (const [ad, html] of Object.entries(await fisler(KE, 'tr'))) {
      expect([ad, turkceKalan(html)]).toEqual([ad, []]);
      expect([ad, metni(html).match(/fiscal device|after preparation|guest|bill|tip|waiter|table|online|₺|\bTL\b/i)]).toEqual([ad, null]);
    }
  });

  it('Z: başlık, tarihler, satış, ödemeler, vergi, ciro dışı, kasa ve alt yazı İngilizce; tutarlar aynı', async () => {
    const f = await fisler(KE, 'tr');
    paraAyarla(KE);
    const z = f.gunSonu!;
    expect(z).toContain('<div class="rc-title">END OF DAY · Z 6</div>');
    expect(z).toContain('<div class="rc-sub">Branch: Village Market · VMK</div>');
    expect(z).toContain(satir('Business day', '2026-12-15'));
    expect(z).toContain(satir('Closed', '15/12/2026, 22:30'));
    expect(z).toContain(satir('Printed', '15/12/2026, 22:40'));
    expect(z).toContain(satir('Gross sales', tlPlain(GUN.gross)));
    expect(z).toContain(satir('Discount', `-${tlPlain(GUN.discounts)}`));
    expect(z).toContain(`<span>NET SALES</span><span class="rc-r">${tlFis(GUN.netSales)}</span>`);
    expect(z).toContain(satir('Receipts', '61'));
    for (const c of ['Payments', 'Not in sales', 'Cash drawer']) expect(z).toContain(`<div class="rc-caption">${c}</div>`);
    expect(z).toContain(satir('M-Pesa (38)', tlPlain(29_500_000)));
    expect(z).toContain(satir('VAT rate / net', 'VAT'));
    expect(z).toContain(satir('Free', tlPlain(GUN.complimentary - 145_000 - 70_000)));
    expect(z).toContain(satir('No charge', tlPlain(145_000)));
    expect(z).toContain(satir('Write-off', tlPlain(70_000)));
    expect(z).toContain(satir('Voided', tlPlain(GUN.voided)));
    expect(z).toContain(satir('Opening cash', tlPlain(500_000)));
    expect(z).toContain(satir('Cash in', tlPlain(200_000)));
    expect(z).toContain(satir('Paid out', `-${tlPlain(350_000)}`));
    expect(z).toContain(satir('Handed over', `-${tlPlain(5_000_000)}`));
    expect(z).toContain(satir('· To: Faith Njeri', `-${tlPlain(5_000_000)}`));
    expect(z).toContain(satir('Company card expenses', tlPlain(450_000)));
    expect(z).toContain(satir('Account payments received', tlPlain(1_200_000)));
    expect(z).toContain(satir('Expected cash', tlPlain(GUN.expectedCash)));
    expect(z).toContain(satir('Counted cash', tlPlain(3_000_000)));
    expect(z).toContain(satir('DIFFERENCE', tlPlain(-50_000)));
    expect(z).toContain('<div class="rc-foot">AsilPOS management report, not a fiscal report</div>');
    // Mağazada kişi sayısı, yazarkasadan geçmeyen ve "hazırlandıktan sonra" yok
    expect(z).not.toMatch(/Bills|guests|Not through|after preparation/);
    // X: kapanış anı yok, başlık ara rapor
    expect(f.araRapor).toContain('<div class="rc-title">INTERIM REPORT (X)</div>');
    expect(f.araRapor).not.toContain('>Closed<');
  });

  it('teslim ve deneme fişi İngilizce', async () => {
    const f = await fisler(KE, 'tr');
    paraAyarla(KE);
    const t = f.teslim!;
    expect(t).toContain('<div class="rc-title">CASH HANDOVER · Z 6</div>');
    expect(t).toContain(satir('Business day', '2026-12-15'));
    expect(t).toContain(satir('Day closed', '15/12/2026, 22:30'));
    // Ad etiketin yanında (uzun ad alt satıra kayar), sağ sütunda değil
    expect(t).toContain('<span class="rc-l">Handed over by: Brian Otieno</span></div>');
    expect(t).toContain('<span class="rc-l">To: Faith Njeri</span></div>');
    expect(t).toContain(`<span>HANDED OVER</span><span class="rc-r">${tlFis(5_000_000)}</span>`);
    expect(t).toContain(satir('Left in drawer (carried to tomorrow)', tlPlain(500_000)));
    expect(t).toContain('>Handed over by (signature)<');
    expect(t).toContain('>Received by (signature)<');
    expect(t).toContain('<div class="rc-foot">AsilPOS handover slip, not a tax document</div>');
    expect(f.teslimKalansiz).not.toContain('Left in drawer');
    const d = f.deneme!;
    for (const s of ['<div class="rc-title">TEST PRINT</div>', satir('Date', '15/12/2026, 22:40'), '>Printer XP-80C<', '>Sample item<', '>Printer is working<']) expect(d).toContain(s);
  });

  it('İngilizce kafede kişi sayısı, bahşiş ve "hazırlandıktan sonra"; Türkiye’nin İngilizce mağazasında yazarkasadan geçmeyen', async () => {
    const kafe = await cizer(KE_KAFE);
    const z = kafe('ZReceipt', { date: '2026-12-15', zNo: 6, s: { ...GUN, guests: 140, tips: 120_000, voidAfterSendCount: 3 }, closedAt: AN });
    expect(z).toContain(satir('Bills / guests', '61 / 140'));
    expect(z).toContain(satir('Tips', tlPlain(120_000)));
    expect(z).toContain(satir('Voided (3 after preparation)', tlPlain(GUN.voided)));
    // Kenya'da yazarkasa yok: kafede de blok yok
    expect(z).not.toContain('Not through');
    expect(turkceKalan(z)).toEqual([]);
    const trEn = await cizer(TR_EN);
    const z2 = trEn('ZReceipt', { date: '2026-12-15', zNo: 6, s: GUN, closedAt: AN });
    expect(z2).toContain('<div class="rc-caption">Not through the fiscal device</div>');
    expect(z2).toContain(satir('Card', tlPlain(11_000_000)));
    expect(z2).toContain(satir('Closed', '15.12.2026 22:40'));
    expect(turkceKalan(z2)).toEqual([]);
  });

  it('bankaya ve alıcısız eski teslim fişte dilin karşılığıyla (ekranla aynı); Türkçe fişte kayıttaki ad', async () => {
    const s: ZSummary = {
      ...GUN,
      handedOverBy: [
        { userId: null, name: 'Banka', count: 1, amount: 3_000_000 },
        { userId: null, name: 'Belirtilmemiş', count: 1, amount: 1_500_000 },
        { userId: 'u1', name: 'Faith Njeri', count: 1, amount: 500_000 },
      ],
    };
    const ke = await cizer(KE);
    const z = ke('ZReceipt', { date: '2026-12-15', zNo: 6, s, closedAt: AN });
    const t = ke('TeslimReceipt', { ...TESLIM, to: 'Banka' });
    paraAyarla(KE);
    expect(z).toContain(satir('· To: Bank', `-${tlPlain(3_000_000)}`));
    expect(z).toContain(satir('· To: Not specified', `-${tlPlain(1_500_000)}`));
    expect(z).toContain(satir('· To: Faith Njeri', `-${tlPlain(500_000)}`));
    expect(t).toContain('<span class="rc-l">To: Bank</span></div>');
    for (const html of [z, t]) {
      expect(html).not.toMatch(/Banka|Belirtilmemiş/);
      expect(turkceKalan(html)).toEqual([]);
    }
    const trm = await cizer(TR_MAGAZA);
    const zTr = trm('ZReceipt', { date: '2026-12-15', zNo: 6, s, closedAt: AN });
    const tTr = trm('TeslimReceipt', { ...TESLIM, to: 'Banka' });
    paraAyarla(TR_MAGAZA);
    expect(zTr).toContain(satir('· Kime: Banka', `-${tlPlain(3_000_000)}`));
    expect(zTr).toContain(satir('· Kime: Belirtilmemiş', `-${tlPlain(1_500_000)}`));
    expect(tTr).toContain(satir('Kime', 'Banka'));
  });
});

describe('eğitim gününün damgası', () => {
  /** Satış: açık günün (açılış verisindeki gün) ya da başka bir günün */
  const satis = (dayId: string) =>
    ({
      id: 'S1', no: 41, dayId, type: 'tezgah', source: 'pos', status: 'kapali', closedAt: AN, tableName: null, numarator: null, waiterName: 'Grace', guests: 1, customer: null, discountReason: null, serviceRate: 0,
      items: [{ id: 'K1', name: 'Cotton Pillow', size: 'TEK', qty: 1, unitPrice: 145_000, options: [], optionsText: '', note: null, discount: 0, discountReason: null, complimentary: false, compKind: null, voided: false, kdvRate: 16, taxCode: 'B' }],
      totals: { gross: 145_000, lineDiscounts: 0, orderDiscount: 0, service: 0, total: 145_000, complimentary: 0, voided: 0, kdv: [{ rate: 16, code: 'B', gross: 145_000, base: 125_000, kdv: 20_000 }], lineNet: {} },
      total: 145_000, paid: 145_000,
      payments: [{ id: 'O1', methodName: 'Cash', amount: 145_000, tip: 0, given: null, change: null, userName: 'Brian', refundedAt: null }],
    }) as unknown as OrderDTO;
  const iade = (training: boolean) =>
    ({
      id: 'R1', no: 7, at: AN, orderId: 'S1', orderNo: 41, originalDate: '2026-12-10', originalZNo: 4, reason: 'kusurlu', note: null, buyerName: null, buyerPhone: null, total: 145_000, late: false, training, userName: 'Brian', approverName: null,
      lines: [{ itemId: 'K1', name: 'Cotton Pillow', qty: 1, amount: 145_000, kdvRate: 16, taxCode: 'B', restock: true }],
      payments: [{ methodId: 'nakit', name: 'Cash', kind: 'nakit', amount: 145_000, reference: null }],
      kdv: [{ rate: 16, code: 'B', gross: 145_000, base: 125_000, kdv: 20_000 }],
    }) as unknown as IadeBelgesiDTO;

  /** Bütün fişler, kasanın kipi `kip` iken; kapanmış günlerin işareti `gun` */
  async function hepsi(profil: SubeProfili | undefined, kip: Props, gun: boolean | null, egitimIadesi = gun === true) {
    const ciz = await cizer(profil);
    const bugun = satis(ACIK_GUN.id);
    return {
      fis: ciz('BillReceipt', { order: bugun }, kip),
      musteriNushasi: ciz('BillReceipt', { order: bugun, copy: true }, kip),
      isyeriNushasi: ciz('StoreCopyReceipt', { order: bugun, payments: bugun.payments, cashier: 'Brian', at: AN }, kip),
      eskiFis: ciz('BillReceipt', { order: satis('D3'), trainingDay: gun }, kip),
      iade: ciz('IadeFisi', { belge: iade(egitimIadesi) }, kip),
      gunSonu: ciz('ZReceipt', { date: '2026-12-15', zNo: 6, s: GUN, closedAt: AN, trainingDay: gun }, kip),
      araRapor: ciz('ZReceipt', { date: '2026-12-15', zNo: 6, s: ARA, closedAt: null }, kip),
      teslim: ciz('TeslimReceipt', { ...TESLIM, trainingDay: gun }, kip),
      deneme: ciz('TestReceipt', { printer: 'XP-80C' }, kip),
    };
  }

  it('eğitim gününde her fişte damga: başında ve sonunda', async () => {
    for (const [ad, html] of Object.entries(await hepsi(KE, { deneme: true, trainingDay: true }, true))) {
      expect([ad, damgaSayisi(html)]).toEqual([ad, 2]);
      // Başlığın hemen altında
      expect([ad, /<div class="rc-title">[^<]+<\/div><\/div><div class="rc-stamp">|<div class="rc-title">[^<]+<\/div><div class="rc-stamp">/.test(html)]).toEqual([ad, true]);
      expect([ad, turkceKalan(html)]).toEqual([ad, []]);
    }
  });

  it('gerçek günde damga yok; canlıya geçmiş kasada deneme yeniden açılsa da (açılış verisinde trainingDay false)', async () => {
    const yalin = await hepsi(KE, {}, false);
    for (const [ad, html] of Object.entries(yalin)) expect([ad, damgaSayisi(html)]).toEqual([ad, 0]);
    // Canlı kasada deneme yeniden açıldı: `deneme` true ama `trainingDay` (trainingDayNow, liveSince var) false; kapanmış gerçek
    // günün işareti false. Fişler gerçek günün fişiyle bayt bayt aynı
    expect(await hepsi(KE, { deneme: true, trainingDay: false }, false)).toEqual(yalin);
    // İşaretten önce kapanmış gün (null) gerçek sayılır: damga yok
    const eski = await hepsi(KE, {}, null);
    for (const ad of ['eskiFis', 'gunSonu', 'teslim'] as const) expect([ad, damgaSayisi(eski[ad])]).toEqual([ad, 0]);
  });

  it('gün fişin ait olduğu günden, yazdırma anının kipinden değil', async () => {
    // Eğitim gününün Z'si, teslimi ve eski satışı kasa sonradan canlıya geçmişken basılsa da damgalı
    const sonra = await hepsi(KE, {}, true);
    for (const ad of ['eskiFis', 'gunSonu', 'teslim', 'iade'] as const) expect([ad, damgaSayisi(sonra[ad])]).toEqual([ad, 2]);
    for (const ad of ['fis', 'araRapor', 'deneme'] as const) expect([ad, damgaSayisi(sonra[ad])]).toEqual([ad, 0]);
    // Gerçek günün Z'si, teslimi ve eski satışı eğitim kipindeyken basılsa da damgasız
    const once = await hepsi(KE, { deneme: true, trainingDay: true }, false);
    for (const ad of ['eskiFis', 'gunSonu', 'teslim', 'iade'] as const) expect([ad, damgaSayisi(once[ad])]).toEqual([ad, 0]);
    // Başka günün satışı, işareti bilinmiyorsa (gün listesinden gelmeyen) damgasız: gerçek günün fişine hiçbir zaman
    const ciz = await cizer(KE);
    expect(damgaSayisi(ciz('BillReceipt', { order: satis('D3') }, { deneme: true, trainingDay: true }))).toBe(0);
  });

  it('Türkiye’nin fişi eğitimde de damgasız ve bayt bayt aynı (kafe, Türkçe mağaza)', async () => {
    for (const profil of [undefined, VARSAYILAN_PROFIL, TR_MAGAZA]) {
      const egitim = await hepsi(profil, { deneme: true, trainingDay: true }, true);
      for (const [ad, html] of Object.entries(egitim)) expect([ad, html.includes('rc-stamp')]).toEqual([ad, false]);
      // İade belgesinin kendi işareti ("Deneme iadesi" satırı) bugünkü gibi; öbür fişler kipten bağımsız
      const { iade: _i, ...oteki } = egitim;
      const { iade: _j, ...gercek } = await hepsi(profil, {}, false);
      expect(oteki).toEqual(gercek);
    }
  });

  it('satış ekranından basılan başka günün satışı günün işaretini kapanmış satışın dökümünden alır; Türkiye kasası ve açık günün satışı sormaz', async () => {
    type Dokum = (id: string) => Promise<{ trainingDay?: true }>;
    const { satisGunuIsareti } = (await import(/* @vite-ignore */ PRINT)) as unknown as { satisGunuIsareti: (b: BootstrapDTO, o: OrderDTO, d: Dokum) => Promise<boolean | undefined> };
    const sorulan: string[] = [];
    const dokum =
      (trainingDay?: true): Dokum =>
      async (id) => {
        sorulan.push(id);
        return trainingDay ? { trainingDay } : {};
      };
    // Mağaza satış ekranında (ve kafenin adisyon ekranında) Siparişler'den açılan eğitim gününün satışı: damgalı, Siparişler'deki
    // "Hesabı yeniden yazdır" gibi
    const egitim = await satisGunuIsareti(boot(KE), satis('D3'), dokum(true));
    expect(egitim).toBe(true);
    const ciz = await cizer(KE);
    expect(damgaSayisi(ciz('BillReceipt', { order: satis('D3'), trainingDay: egitim }))).toBe(2);
    // Gerçek günün satışı, kasa şimdi eğitimde olsa da damgasız
    const gercek = await satisGunuIsareti(boot(KE, { deneme: true, trainingDay: true }), satis('D3'), dokum());
    expect(gercek).toBe(false);
    expect(damgaSayisi(ciz('BillReceipt', { order: satis('D3'), trainingDay: gercek }, { deneme: true, trainingDay: true }))).toBe(0);
    expect(sorulan).toEqual(['S1', 'S1']);
    // Açık günün satışı açılış verisinin işaretiyle: döküm sorulmaz
    expect(await satisGunuIsareti(boot(KE, { deneme: true, trainingDay: true }), satis(ACIK_GUN.id), dokum(true))).toBeUndefined();
    // Türkiye kasası (fiş Türkçe) hiç sormaz: istekleri ve fişi bugünkü gibi
    for (const profil of [undefined, VARSAYILAN_PROFIL, TR_MAGAZA]) expect(await satisGunuIsareti(boot(profil), satis('D3'), dokum(true))).toBeUndefined();
    expect(sorulan).toHaveLength(2);
  });

  it('mağaza satış ekranı ve kafenin adisyon ekranı yeniden basılan fişe günün işaretini geçirir', () => {
    for (const f of ['src/pages/order/perakende/PerakendeSatis.tsx', 'src/pages/order/OrderPage.tsx']) {
      const kaynak = readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
      expect([f, kaynak.includes('trainingDay = await satisGunuIsareti(boot, res);')]).toEqual([f, true]);
      expect([f, /<BillReceipt order=\{res\} boot=\{boot\} sizeLabel=\{[^}]+\} trainingDay=\{trainingDay\} \/>/.test(kaynak)]).toEqual([f, true]);
    }
  });
});
