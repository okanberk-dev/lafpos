import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createElement, type FC, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { COMP_KINDS, COMP_LABEL } from '@shared/comp';
import { cevir, type Dil, type DilAnahtari, DILLER, en, etkinDiliKur, tr } from '@shared/dil';
import { paraAyarla, tlFis, tlKesinPlain, tlPlain } from '@shared/money';
import { calcOrder, lineGross } from '@shared/order-calc';
import { profilOku, type SubeProfili } from '@shared/profil';
import { callText, numaratorLabel } from '@shared/service-mode';
import { fmtDateTime, fmtDateTimeYerel } from '@shared/time';
import type { BootstrapDTO, OrderDTO } from '@shared/types';
import { vergiAyarla } from '@shared/vergi';

/**
 * Satış fişlerinin İngilizcesi (KP-19): adisyon, müşteri ve işyeri nüshası, gerçekçi bir Kenya mağazasının verisiyle (KES,
 * İngilizce ürün adları, vergi kodları, M-Pesa kodu). HTML dosyayla (tests/fixtures/fis-kenya.golden.json) cihazın iki
 * dilinde de aynıdır; yalnız bilerek yeniden üretilir: ASILPOS_GOLDEN=1 npx vitest run --project node
 * tests/fis-kenya.test.ts. Dil şube profilinden (`fisDili`). Türkiye'nin fişleri ayrı dosyalarda kilitli:
 * tests/para-sabit.test.ts (kafe) ve tests/fis-dili.test.ts (Türkçe mağaza)
 */

const DOSYA = new URL('./fixtures/fis-kenya.golden.json', import.meta.url);
const URET = process.env.ASILPOS_GOLDEN === '1';

type Props = Record<string, unknown>;
// Değişkenle: sunucu tsconfig'i (jsx yok) .tsx'i çözmeye kalkmaz
const PRINT = '../src/lib/print';
type Print = Record<'BillReceipt' | 'StoreCopyReceipt' | 'IadeFisi' | 'ZReceipt' | 'TeslimReceipt' | 'TestReceipt' | 'BankEodReceipt', FC<Props>>;

const AN = Date.parse('2026-12-15T18:30:00+03:00');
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
/** Dili İngilizce seçilmiş Türkiye mağazası: vergi kodu yok, oran tek başına */
const TR_EN: SubeProfili = { v: 1, ulke: 'TR', isTuru: 'perakende', sektor: 'ev_yasam', paraBirimi: 'TRY', yerel: 'tr-TR', kesir: 2, dil: 'en', ozellikler: ['barkod', 'stok', 'iade'] };

const boot = (profil: SubeProfili, serviceMode = 'self') =>
  ({
    profil,
    branch: { name: 'Village Market', code: 'VMK' },
    settings: {
      businessName: 'Casa Linen & Home',
      receiptHeader: 'Bedding · Kitchen · Fragrance',
      businessAddress: 'Limuru Road, Gigiri, Nairobi',
      businessPhone: '+254 700 000 000',
      // Dili İngilizce mağazanın kurulumundaki hazır metinler (server/sync/sitesiz-kurulum.ts `onAyarMetinleri`)
      receiptFooter: 'Thank you for shopping with us',
      sizeLabels: { M: 'Medium', L: 'Large' },
      receiptCustomerName: true,
      serviceMode,
    },
  }) as unknown as BootstrapDTO;

interface Kalem {
  ad: string;
  adet: number;
  /** Alt birim */
  fiyat: number;
  oran: number;
  kod?: string;
  ek?: Props;
}
const URUNLER: Kalem[] = [
  { ad: 'Cotton Pillow 50x70', adet: 2, fiyat: 145_000, oran: 16, kod: 'B' },
  { ad: 'Egyptian Cotton King Duvet Cover Set with Two Pillowcases', adet: 1, fiyat: 1_289_500, oran: 16, kod: 'B', ek: { discount: 193_500, discountReason: 'Student', nitelikOzeti: 'Ivory · 240x220' } },
  { ad: 'Scented Candle', adet: 1, fiyat: 98_000, oran: 16, kod: 'B', ek: { complimentary: true, compKind: 'ikram' } },
  { ad: 'Basmati Rice 2 kg', adet: 3, fiyat: 52_000, oran: 0, kod: 'C' },
  { ad: 'Cook Book', adet: 1, fiyat: 180_000, oran: 0, kod: 'A', ek: { note: 'Gift wrap' } },
  { ad: 'Glass Vase', adet: 1, fiyat: 210_000, oran: 16, kod: 'B', ek: { voided: true } },
];

/** Satışı açan ve ödemeyi alan ayrı kişiler: fişin "Cashier" satırı ödemeyi alanı yazar */
const ACAN = 'Grace Wanjiru';
const KASIYER = 'Brian Otieno';

/** Satış sunucunun hesabıyla (calcOrder): `odenen` alt birimde (tür, tutar, kod, verilen nakit), verilmezse tamamı */
function satis(profil: SubeProfili, { urunler = URUNLER, odenen, extra = {} }: { urunler?: Kalem[]; odenen?: (toplam: number) => [string, number, string?, number?][]; extra?: Props } = {}): OrderDTO {
  const items = urunler.map((u, n) => ({ id: `K${n}`, name: u.ad, size: 'TEK', qty: u.adet, unitPrice: u.fiyat, options: [], optionsText: '', note: null, discount: 0, discountReason: null, complimentary: false, compKind: null, voided: false, kdvRate: u.oran, ...(profil.vergi && u.kod ? { taxCode: u.kod } : {}), ...u.ek }));
  const totals = calcOrder({
    lines: items.map((i) => ({ id: i.id, qty: i.qty, unitPrice: i.unitPrice, kdvRate: i.kdvRate, taxCode: (i as { taxCode?: string }).taxCode, discount: i.discount, complimentary: i.complimentary, voided: i.voided })),
    discount: { type: 'percent', value: 5 },
    kesir: profil.kesir,
  });
  const odemeler = (odenen ?? ((t) => [['M-Pesa', t - 180_000, 'SLK4H7Q2XY'], ['Cash', 180_000, undefined, 200_000]]))(totals.total);
  const payments = odemeler.map(([methodName, amount, reference, given], n) => ({ id: `O${n}`, methodName, amount, tip: 0, given: given ?? null, change: given ? given - amount : null, userName: KASIYER, refundedAt: null, ...(reference ? { reference } : {}) }));
  const paid = payments.reduce((a, p) => a + p.amount, 0);
  const kapali = paid >= totals.total;
  return { id: 'S1', no: 41, type: 'tezgah', source: 'pos', status: kapali ? 'kapali' : 'acik', closedAt: kapali ? AN : null, tableName: null, numarator: null, waiterName: ACAN, guests: 1, customer: { name: 'Amina Otieno' }, discountReason: 'Staff', serviceRate: 0, items, totals, total: totals.total, paid, payments, ...extra } as unknown as OrderDTO;
}

const sizeLabel = (s: string) => s;
async function cizer(profil: SubeProfili, cihaz: Dil = 'tr') {
  const p = (await import(/* @vite-ignore */ PRINT)) as Print;
  paraAyarla(profil);
  vergiAyarla(profil);
  etkinDiliKur(cihaz);
  return (c: keyof Print, props: Props) => renderToStaticMarkup(createElement(p[c], { boot: boot(profil), sizeLabel, ...props }));
}

/** Mağazanın satış fişleri: hepsi ödenmiş, kısmen ödenmiş ve hiç ödenmemiş satış; ciro dışı kapanış */
async function fisler(cihaz: Dil): Promise<Record<string, string>> {
  const ciz = await cizer(KE, cihaz);
  const odenmis = satis(KE);
  const kismi = satis(KE, { odenen: () => [['Card', 500_000, '402918']] });
  const acik = satis(KE, { odenen: () => [] });
  const personel = satis(KE, { urunler: URUNLER.slice(0, 1).map((u) => ({ ...u, ek: { complimentary: true, compKind: 'odenmez' } })), odenen: () => [] });
  return {
    fis: ciz('BillReceipt', { order: odenmis }),
    fisKismi: ciz('BillReceipt', { order: kismi }),
    fisOdenmemis: ciz('BillReceipt', { order: acik }),
    musteriNushasi: ciz('BillReceipt', { order: odenmis, copy: true }),
    isyeriNushasi: ciz('StoreCopyReceipt', { order: odenmis, payments: odenmis.payments, cashier: KASIYER, at: AN }),
    isyeriNushasiKalan: ciz('StoreCopyReceipt', { order: kismi, payments: kismi.payments, cashier: KASIYER, at: AN }),
    isyeriNushasiPersonel: ciz('StoreCopyReceipt', { order: personel, payments: [], cashier: KASIYER, at: AN, comp: cevir('en', 'fis.ciroDisi.odenmez') }),
  };
}

/** Kâğıttaki metin: etiketler arası " | " */
const metni = (html: string) => html.replace(/<[^>]+>/g, '|').replace(/\|+/g, ' | ').replaceAll('&amp;', '&');

/**
 * Fişe girebilecek Türkçe sözcükler: fişin sözlükteki Türkçe metinlerinin, İngilizcesinde geçmeyen bütün sözcükleri (yeni
 * fiş metni eklenince liste kendiliğinden büyür)
 */
const sozcukler = (s: string) => [...s.replace(/\{\w+\}/g, ' ').matchAll(/\p{L}+/gu)].map((m) => m[0].toLocaleLowerCase('tr-TR'));
const FIS_ANAHTARLARI = (Object.keys(tr) as DilAnahtari[]).filter((k) => /^(fis|vergi|iade\.fis|iade\.neden|islemKodu\.fisSatiri)(\.|$)/.test(k));
const INGILIZCE = new Set(FIS_ANAHTARLARI.flatMap((k) => sozcukler(en[k] ?? '')));
const TURKCE = new Set(FIS_ANAHTARLARI.flatMap((k) => sozcukler(tr[k])).filter((w) => !INGILIZCE.has(w)));
const turkceKalan = (html: string) => {
  const m = metni(html);
  return [...new Set([...(m.match(/[çğıöşüâîûÇĞİÖŞÜÂÎÛ]/g) ?? []), ...sozcukler(m).filter((w) => TURKCE.has(w))])];
};

describe('Kenya mağazasının satış fişleri İngilizce', () => {
  it.each(DILLER)('her fişin HTML’i dosyayla bayt bayt aynı (cihazın dili: %s)', async (cihaz) => {
    expect(profilOku(KE)).toEqual({ durum: 'gecerli', profil: KE });
    const metin = `${JSON.stringify(await fisler(cihaz), null, 2)}\n`;
    if ((URET && cihaz === 'tr') || !existsSync(DOSYA)) writeFileSync(DOSYA, metin);
    expect(metin).toBe(readFileSync(DOSYA, 'utf8'));
  });

  it('fişte Türkçe harf ve Türkçe sözcük yok; mağazada kafe sözü yok', async () => {
    // Tarama gerçekten yakalar: Türkçe fişin sözcükleri listede
    for (const w of ['adisyon', 'kdv', 'matrah', 'garson', 'kişi', 'tarih', 'toplam', 'kasiyer', 'şube', 'ikram', 'alınan']) expect(TURKCE.has(w), w).toBe(true);
    expect(turkceKalan('<b>KDV</b><i>Toplam</i>')).toEqual(['kdv', 'toplam']);
    for (const [ad, html] of Object.entries(await fisler('tr'))) {
      expect([ad, turkceKalan(html)]).toEqual([ad, []]);
      expect([ad, metni(html).match(/waiter|guest|table|counter|order no|takeaway|delivery|bill|₺|\bTL\b/i)]).toEqual([ad, null]);
    }
  });

  it('adlar, başlıklar ve tutarlar: fiş no, kasiyer, ara toplam, indirim, toplam, ödemeler, vergi dökümü, alt yazı', async () => {
    const f = await fisler('tr');
    const o = satis(KE);
    paraAyarla(KE);
    const satir = (l: string, r: string) => `<span class="rc-l">${l}</span><span class="rc-r">${r}</span>`;
    expect(f.fis).toContain('<div class="rc-title">RECEIPT</div>');
    expect(f.musteriNushasi).toContain('<div class="rc-title">CUSTOMER COPY</div>');
    expect(f.isyeriNushasi).toContain('<div class="rc-title">MERCHANT COPY</div>');
    for (const ad of ['fis', 'musteriNushasi', 'isyeriNushasi'] as const) {
      const h = f[ad]!;
      expect(h, ad).toContain('>Branch: Village Market · VMK<');
      expect(h, ad).toContain(satir('Date', '15/12/2026, 18:30'));
      expect(h, ad).toContain(`<span class="rc-l">Cashier: ${KASIYER}</span></div>`);
      // Ürünün indirimi kendi satırının altında; alttaki iki satır yalnız satışın bütününe yapılan indirimi anlatır
      expect(h, ad).toContain(satir('Subtotal', tlPlain(o.totals.gross - o.totals.lineDiscounts)));
      expect(h, ad).toContain(satir('Discount (Staff)', `-${tlPlain(o.totals.orderDiscount)}`));
      expect(h, ad).toContain(`>Discount (Student)</span><span class="rc-r">-${tlPlain(193_500)}<`);
      expect(h, ad).toContain('>Scented Candle</span><span class="rc-r">FREE<');
      expect(h, ad).toContain('>Note: Gift wrap<');
      expect(h, ad).toContain('>M-Pesa ref SLK4H7Q2XY<');
      expect(h, ad).toContain(satir('Cash', tlPlain(180_000)));
      expect(h, ad).not.toContain('Glass Vase');
      expect(h, ad).not.toContain('Balance due');
    }
    for (const ad of ['fis', 'musteriNushasi'] as const) {
      const h = f[ad]!;
      expect(h, ad).toContain(`<span>TOTAL</span><span class="rc-r">${tlFis(o.total)}</span>`);
      expect(h, ad).toContain('>Customer: Amina Otieno<');
      expect(h, ad).toContain(satir('VAT rate / net', 'VAT'));
      expect(o.totals.kdv.map((k) => k.code)).toEqual(expect.arrayContaining(['A', 'B', 'C']));
      for (const k of o.totals.kdv) expect(h, ad).toContain(satir(`${k.code === 'A' ? 'Exempt' : `VAT ${k.code} ${k.rate}%`} / ${tlKesinPlain(k.base)}`, tlKesinPlain(k.kdv)));
      expect(h, ad).toContain('<div class="rc-strong">THIS IS NOT A TAX INVOICE</div><div class="rc-pre rc-foot-note">Thank you for shopping with us</div>');
    }
    // Nakitte verilen tutar ve para üstü, ödemenin hemen altında
    for (const ad of ['fis', 'musteriNushasi'] as const) expect(f[ad], ad).toMatch(new RegExp(['Cash</span><span class="rc-r">1,800', 'Cash tendered</span><span class="rc-r">2,000', 'Change</span><span class="rc-r">200'].join('<.{0,60}>')));
    // Fiş no bir kez: fişte ilk satırda, müşteri nüshasında büyük; çağrı numarası ("No. 41") basılmaz
    expect(f.fis).toContain(satir('Receipt no.', '41'));
    expect(f.musteriNushasi).toContain('<div class="rc-big-label">RECEIPT NO.</div><div class="rc-big-no">41</div>');
    expect(f.musteriNushasi).not.toContain('Receipt no.');
    expect(f.isyeriNushasi).toContain(satir('Receipt no.', '41'));
    for (const h of Object.values(f)) expect(h).not.toMatch(/rc-call|>No\. 41</);
    // İşyeri nüshası: satışın toplamı, alınan, alt yazı
    expect(f.isyeriNushasi).toContain(satir('Total', tlPlain(o.total)));
    expect(f.isyeriNushasi).toContain(`<span>RECEIVED</span><span class="rc-r">${tlFis(o.total)}</span>`);
    expect(f.isyeriNushasi).toContain('>MERCHANT COPY · NOT A TAX INVOICE<');
    expect(f.isyeriNushasiPersonel).toContain(`<span>NO CHARGE</span><span class="rc-r">${tlFis(0)}</span>`);
    // Kalemler toplamı tutar: ara toplam − indirim = toplam, matrah + vergi = toplam
    expect(o.totals.gross - o.totals.lineDiscounts - o.totals.orderDiscount).toBe(o.total);
    expect(o.items.filter((i) => !i.voided && !i.complimentary).reduce((a, i) => a + lineGross(i), 0)).toBe(o.totals.gross);
    expect(o.totals.kdv.reduce((a, k) => a + k.base + k.kdv, 0)).toBe(o.total);
  });

  it('yalnız ürüne indirim: ara toplam ve alttaki indirim satırı yok, ürünün altındaki indirim durur', async () => {
    const ciz = await cizer(KE);
    const o = satis(KE);
    const yalnizSatir = { ...o, discountReason: null, totals: { ...o.totals, orderDiscount: 0 } } as OrderDTO;
    for (const h of [ciz('BillReceipt', { order: yalnizSatir }), ciz('BillReceipt', { order: yalnizSatir, copy: true }), ciz('StoreCopyReceipt', { order: yalnizSatir, payments: o.payments, cashier: KASIYER, at: AN })]) {
      expect(h).not.toContain('>Subtotal<');
      expect(h.match(/>Discount/g)).toHaveLength(1);
      expect(h).toContain(`>Discount (Student)</span><span class="rc-r">-${tlPlain(193_500)}<`);
    }
  });

  it('renk ve beden adın yanında: satış fişi, iki nüsha; iki renk iki satır, niteliksiz ürün yalnız adıyla', async () => {
    const ciz = await cizer(KE);
    const tabak = (renk: string): Kalem => ({ ad: 'Deneme Tabak', adet: 2, fiyat: 45_000, oran: 16, kod: 'B', ek: { nitelikOzeti: renk } });
    const o = satis(KE, { urunler: [tabak('Mavi'), tabak('Turuncu · 28 cm'), { ad: 'Deneme Mum', adet: 1, fiyat: 98_000, oran: 16, kod: 'B' }], odenen: (t) => [['Cash', t]] });
    for (const h of [ciz('BillReceipt', { order: o }), ciz('BillReceipt', { order: o, copy: true }), ciz('StoreCopyReceipt', { order: o, payments: o.payments, cashier: KASIYER, at: AN })])
      expect([...h.matchAll(/<span class="rc-item-name">([^<]*)</g)].map((m) => m[1])).toEqual(['Deneme Tabak · Mavi', 'Deneme Tabak · Turuncu · 28 cm', 'Deneme Mum']);
  });

  it('kalan: kısmen ödenmişte ödenen ve kalan; hiç ödenmemiş açık satışta yalnız kalan ("RECEIPT" ödeme belgesi sanılmasın)', async () => {
    const f = await fisler('tr');
    const total = satis(KE).total;
    expect(f.fisKismi).toContain(`>Paid</span><span class="rc-r">${tlPlain(500_000)}<`);
    expect(f.fisKismi).toContain(`>Balance due</span><span class="rc-r">${tlFis(total - 500_000)}<`);
    expect(f.fisKismi!.match(/Balance due/g)).toHaveLength(1);
    expect(f.isyeriNushasiKalan).toContain(`>Balance due</span><span class="rc-r">${tlFis(total - 500_000)}<`);
    expect(f.fisOdenmemis).toContain(`>Balance due</span><span class="rc-r">${tlFis(total)}<`);
    expect(f.fisOdenmemis).not.toContain('>Paid<');
    // Kapanmış satışta (kör kasada ödeme dökümü boş gelir, ödenen tam) ve Türkçe fişte satır yok
    const kor = await cizer(KE);
    expect(kor('BillReceipt', { order: { ...satis(KE), payments: [] } })).not.toContain('Balance due');
    const trMagaza = await cizer({ ...KE, dil: 'tr' });
    expect(trMagaza('BillReceipt', { order: satis(KE, { odenen: () => [] }) })).not.toContain('Kalan');
  });

  it('kasiyer satışı açan değil ödemeyi alandır; iki nüsha aynı adı yazar', async () => {
    const ciz = await cizer(KE);
    const kasiyer = (html: string) => />(?:Cashier|Garson): ?([^<]+)</.exec(html)?.[1] ?? null;
    const o = satis(KE);
    expect(kasiyer(ciz('BillReceipt', { order: o, copy: true }))).toBe(KASIYER);
    expect(kasiyer(ciz('StoreCopyReceipt', { order: o, payments: o.payments, cashier: KASIYER, at: AN }))).toBe(KASIYER);
    // İptal edilen ödemenin kasiyeri yazılmaz: son geçerli ödemeninki
    const iptalli = { ...o, payments: [...o.payments, { ...o.payments[0]!, id: 'O9', userName: 'Faith Njeri', refundedAt: AN }] } as OrderDTO;
    expect(kasiyer(ciz('BillReceipt', { order: iptalli }))).toBe(KASIYER);
    // Henüz ödenmemiş satışta satışı açan
    expect(kasiyer(ciz('BillReceipt', { order: satis(KE, { odenen: () => [] }) }))).toBe(ACAN);
    // Kör kasada kapanan satışın dökümü boş gelir: ödemeyi alan bilinmiyorsa açanın adı onun yerine yazılmaz
    const kor = { ...o, payments: [] };
    expect(kasiyer(ciz('BillReceipt', { order: kor }))).toBeNull();
    expect(kasiyer(ciz('BillReceipt', { order: kor, cashier: KASIYER }))).toBe(KASIYER);
  });

  it('yeniden yazdırılan fişte tarih satışın kapandığı an, yazdırmanın anı değil; açık satışta ve Türkçe fişte şimdi', async () => {
    const DUN = AN - 24 * 3_600_000 - 25 * 60_000;
    const ciz = await cizer(KE);
    const dunku = satis(KE, { extra: { closedAt: DUN } });
    for (const copy of [false, true]) {
      const h = ciz('BillReceipt', { order: dunku, copy });
      expect(h).toContain('>Date</span><span class="rc-r">14/12/2026, 18:05<');
      expect(h).not.toContain('15/12/2026');
    }
    expect(ciz('BillReceipt', { order: satis(KE, { odenen: () => [] }) })).toContain('>Date</span><span class="rc-r">15/12/2026, 18:30<');
    const trMagaza = await cizer({ ...KE, dil: 'tr' });
    expect(trMagaza('BillReceipt', { order: dunku })).toContain('>Tarih</span><span class="rc-r">15.12.2026 18:30<');
  });

  it('para üstü yalnız para üstü verilen nakitte; kafede ve Türkçe fişte satır yok', async () => {
    const ciz = await cizer(KE);
    const tam = (t: number): [string, number, string?, number?][] => [['Cash', t, undefined, t]];
    for (const odenen of [tam, (t: number): [string, number, string?][] => [['Cash', t]]]) expect(ciz('BillReceipt', { order: satis(KE, { odenen }) })).not.toMatch(/tendered|Change/);
    for (const p of [KE_KAFE, { ...KE, dil: 'tr' }] as SubeProfili[]) {
      const h = (await cizer(p))('BillReceipt', { order: satis(p) });
      expect(h).toContain(`>Cash</span><span class="rc-r">1,800<`);
      expect(h).not.toMatch(/tendered|Change|Verilen|Para üstü/);
    }
  });
});

describe('İngilizce fişin öbür şubeleri', () => {
  it('kafede (masa kapısı açık) masa, garson, kişi ve çağrı numarası İngilizce yazılır', async () => {
    const ciz = await cizer(KE_KAFE);
    const self = satis(KE_KAFE);
    const fis = ciz('BillReceipt', { order: self, share: { no: 2, of: 3, amount: 100_000 } });
    for (const s of ['<div class="rc-call">No. 41</div>', '>Counter</span><span class="rc-r">No. 41<', '>Waiter: Grace Wanjiru</span><span class="rc-r">Guests: 1<', '>YOUR SHARE (2/3)<', '>Bill split between 3 people<']) expect(fis).toContain(s);
    const nusha = ciz('BillReceipt', { order: self, copy: true });
    expect(nusha).toContain('<div class="rc-big-label">ORDER NO.</div><div class="rc-big-no">41</div>');
    const yari = ciz('BillReceipt', { order: satis(KE_KAFE, { extra: { numarator: 'B4' } }), boot: boot(KE_KAFE, 'yari_self'), copy: true });
    expect(yari).toContain('<div class="rc-big-label">ORDER NO.</div><div class="rc-big-no">Table B4</div>');
    const masa = ciz('BillReceipt', { order: satis(KE_KAFE, { extra: { type: 'masa', tableName: 'T7', serviceRate: 10, totals: { ...self.totals, service: 10_000 } } }), copy: true });
    for (const s of ['<div class="rc-big-label">TABLE</div><div class="rc-big-no">T7</div>', '>Service charge 10%<']) expect(masa).toContain(s);
    expect(ciz('StoreCopyReceipt', { order: satis(KE_KAFE, { extra: { type: 'gelal' } }), payments: [{ id: 'o', methodName: 'Card', amount: 100_000, tip: 5_000 }], cashier: null, at: AN })).toMatch(/>Takeaway<.*>Card \(tip 50\)</);
    for (const h of [fis, nusha, yari, masa]) expect(turkceKalan(h)).toEqual([]);
  });

  it('dili İngilizce Türkiye mağazasında: kodsuz oran "20%", tarih profilin yereliyle, yazarkasa satırları İngilizce', async () => {
    const ciz = await cizer(TR_EN);
    const o = satis(TR_EN, { urunler: [{ ad: 'Cotton Pillow', adet: 1, fiyat: 45_000, oran: 20 }], odenen: (t) => [['Card', t]] });
    const fis = ciz('BillReceipt', { order: o });
    expect(fis).toContain(`>20% / ${tlKesinPlain(o.totals.kdv[0]!.base)}<`);
    expect(fis).toContain('>15.12.2026 18:30<');
    expect(fis).toContain(`<span>TOTAL</span>`);
    // Kasiyerin adı Türkçe fiş sözü olmasın ("Kasa", gün sonunun bölüm başlığı): tarama adı da yakalardı
    const isyeri = ciz('StoreCopyReceipt', { order: o, payments: o.payments, cashier: 'Till 1', at: AN, device: { receiptNo: 12, zNo: 3, docId: null } });
    expect(isyeri).toContain('>Fiscal receipt no.</span><span class="rc-r">12<');
    expect(isyeri).toContain('>Z no.</span><span class="rc-r">3<');
    for (const h of [fis, isyeri]) expect(turkceKalan(h)).toEqual([]);
  });

  it('ortak başlıklı öteki fişlerde şube satırı fişin dilinde; iade fişinin tarihi profilin yereliyle, kodsuz oranı "20%"', async () => {
    const iadeBelgesi = (kdv: { rate: number; code?: string; gross: number; base: number; kdv: number }[]) => ({
      id: 'R1', no: 7, at: AN, orderId: 'S1', orderNo: 41, originalDate: '2026-12-10', originalZNo: 4, reason: 'kusurlu', note: null, buyerName: null, buyerPhone: null,
      total: 145_000, late: false, training: false, userName: KASIYER, approverName: null,
      lines: [{ itemId: 'K0', name: 'Cotton Pillow 50x70', qty: 1, amount: 145_000, kdvRate: kdv[0]!.rate, ...(kdv[0]!.code ? { taxCode: kdv[0]!.code } : {}), restock: true }],
      payments: [{ methodId: 'nakit', name: 'Cash', kind: 'nakit', amount: 145_000, reference: null }],
      kdv,
    });
    const oteki = (ciz: Awaited<ReturnType<typeof cizer>>) => [
      ciz('TeslimReceipt', { date: '2026-12-15', zNo: 3, closedAt: AN, by: KASIYER, to: 'Owner', amount: 500_000, keep: 100_000 }),
      ciz('TestReceipt', { printer: 'XP-80C' }),
      ciz('BankEodReceipt', { slip: { batchNo: '1', deviceDateTime: null, grandTotalKurus: null, acquirers: [], dayCardKurus: null, trigger: 'elle', at: AN } }),
    ];
    // Banka gün sonu fişinin öteki yazıları bilerek Türkçe (Pavo'nun kâğıdı, Kenya'da yazarkasa yok); ortak başlık değil.
    // Teslim ve deneme fişi bütünüyle İngilizce (tests/fis-gun-sonu-en.test.ts)
    const ke = await cizer(KE);
    const iade = ke('IadeFisi', { belge: iadeBelgesi([{ rate: 16, code: 'B', gross: 145_000, base: 125_000, kdv: 20_000 }]) });
    for (const h of [...oteki(ke), iade]) {
      expect(h).toContain('<div class="rc-sub">Branch: Village Market · VMK</div>');
      expect(h).not.toContain('Şube');
    }
    expect(iade).toContain('>Date</span><span class="rc-r">15/12/2026, 18:30<');
    for (const h of [...oteki(ke).slice(0, 2), iade]) expect(turkceKalan(h)).toEqual([]);
    const trEn = await cizer(TR_EN);
    const kodsuz = [{ rate: 20, gross: 145_000, base: 120_833, kdv: 24_167 }];
    expect(trEn('IadeFisi', { belge: iadeBelgesi(kodsuz) })).toContain(`>20% / ${tlKesinPlain(120_833)}<`);
    // Dili Türkçe şubede bugünkü metin: "Şube …", "15.12.2026 18:30", "%20"
    const tr = await cizer({ ...TR_EN, dil: 'tr' });
    const iadeTr = tr('IadeFisi', { belge: iadeBelgesi(kodsuz) });
    for (const h of [...oteki(tr), iadeTr]) expect(h).toContain('<div class="rc-sub">Şube Village Market · VMK</div>');
    expect(iadeTr).toContain('>15.12.2026 18:30<');
    expect(iadeTr).toContain(`>%20 / ${tlKesinPlain(120_833)}<`);
  });
});

/**
 * KDV dökümü kapalı fiş (0.87.0; ayar `receiptVat`): müşteriye verilen satış fişinin (müşteri nüshası, yeniden yazdırma,
 * pay) ve iade fişinin döküm satırları basılmaz, kalan her şey aynı kalır. İşyeri nüshasında döküm zaten yok; Z ve X ayara
 * bakmaz
 */
describe('KDV dökümü kapalı fiş', () => {
  const ayarli = (profil: SubeProfili, receiptVat?: boolean) => {
    const b = boot(profil);
    return { ...b, settings: { ...b.settings, ...(receiptVat === undefined ? {} : { receiptVat }) } } as BootstrapDTO;
  };
  /** Döküm bloğu: başlık satırı ve oran satırları */
  const DOKUM = (dil: Dil) => new RegExp(`<div class="rc-block"><div class="rc-row rc-small"><span class="rc-l">${cevir(dil, 'fis.kdvBaslik')}</span>.*?</span></div></div>`);
  const IADE = {
    id: 'R1', no: 7, at: AN, orderId: 'S1', orderNo: 41, originalDate: '2026-12-10', originalZNo: 4, reason: 'kusurlu', note: null, buyerName: null, buyerPhone: null,
    total: 145_000, late: false, training: false, userName: KASIYER, approverName: null,
    lines: [{ itemId: 'K0', name: 'Cotton Pillow 50x70', qty: 1, amount: 145_000, kdvRate: 16, taxCode: 'B', restock: true }],
    payments: [{ methodId: 'nakit', name: 'Cash', kind: 'nakit', amount: 145_000, reference: null }],
    kdv: [{ rate: 16, code: 'B', gross: 145_000, base: 125_000, kdv: 20_000 }],
  };

  it.each([
    ['İngilizce mağaza', KE, 'en'],
    ['Türkçe mağaza', { ...KE, dil: 'tr' } as SubeProfili, 'tr'],
    ['İngilizce kafe', KE_KAFE, 'en'],
  ] as const)('%s: satış fişinin her çıktısından yalnız döküm bloğu düşer; alt yazı ve toplam yerinde', async (_ad, profil, dil) => {
    const ciz = await cizer(profil);
    const o = satis(profil);
    for (const ek of [{}, { copy: true }, { share: { no: 2, of: 3, amount: 100_000 } }, { copy: true, order: { ...o, fisKodu: '1907314000001000018' } }]) {
      const cizim = (receiptVat?: boolean) => ciz('BillReceipt', { order: o, ...ek, boot: ayarli(profil, receiptVat) });
      const acik = cizim();
      expect(acik).toMatch(DOKUM(dil));
      expect(cizim(true)).toBe(acik);
      const kapali = cizim(false);
      expect(kapali).toBe(acik.replace(DOKUM(dil), ''));
      expect(metni(kapali)).not.toMatch(/VAT|Exempt|KDV|Muaf/);
      expect(kapali).toContain(`<div class="rc-strong">${cevir(dil, 'fis.alt')}</div>`);
      expect(kapali).toContain(tlFis(o.total));
    }
  });

  it('eğitim gününün damgası KDV dökümüyle birlikte kalkmaz', async () => {
    const ciz = await cizer(KE);
    const b = { ...ayarli(KE, false), day: { id: 'G1' }, integrations: { deneme: true, trainingDay: true } } as unknown as BootstrapDTO;
    expect(ciz('BillReceipt', { order: { ...satis(KE), dayId: 'G1' }, boot: b, copy: true }).match(/THIS IS NOT AN OFFICIAL RECEIPT/g)).toHaveLength(2);
  });

  it('iade fişi: döküm ve ayıracı düşer, toplam ile geri ödeme yolu arasında çift çizgi kalmaz', async () => {
    const ciz = await cizer(KE);
    const cizim = (receiptVat?: boolean) => ciz('IadeFisi', { belge: IADE, boot: ayarli(KE, receiptVat) });
    const acik = cizim();
    expect(cizim(true)).toBe(acik);
    const kapali = cizim(false);
    const HR = '<div class="rc-hr" aria-hidden="true"></div>';
    expect(acik).toMatch(new RegExp(DOKUM('en').source + HR));
    expect(kapali).toBe(acik.replace(new RegExp(DOKUM('en').source + HR), ''));
    expect(kapali).toContain(`<span>TOTAL REFUNDED</span><span class="rc-r">${tlFis(145_000)}</span></div><div class="rc-caption">Refunded to</div>`);
    expect(metni(kapali)).not.toMatch(/VAT|KDV/);
  });

  it('iade fişinde kişiler etiketin yanında (uzun ad etiketi bölmez), asıl fişin günü kendi satırında; Türkçe iade fişinde bugünkü gibi sağ sütunda', async () => {
    const belge = { ...IADE, approverName: ACAN, buyerName: 'Amina Otieno', buyerPhone: '+254 700 000 001' };
    const en = (await cizer(KE))('IadeFisi', { belge });
    expect(en).toContain('<span class="rc-l">Original receipt</span><span class="rc-r">#41</span></div><div class="rc-row rc-small"><span class="rc-l">2026-12-10 · Z 4</span></div>');
    for (const s of [`Processed by: ${KASIYER}`, `Approved by: ${ACAN}`, 'Customer: Amina Otieno · +254 700 000 001']) expect(en).toContain(`<div class="rc-row"><span class="rc-l">${s}</span></div>`);
    expect((await cizer(KE))('IadeFisi', { belge: { ...belge, userName: null } })).toContain('<span class="rc-l">Processed by</span></div>');
    const turkce = (await cizer({ ...KE, dil: 'tr' }))('IadeFisi', { belge });
    for (const [l, r] of [['Asıl fiş', '#41 · 2026-12-10 · Z 4'], ['İadeyi yapan', KASIYER], ['Onaylayan', ACAN], ['Alıcı', 'Amina Otieno · +254 700 000 001']]) expect(turkce).toContain(`<span class="rc-l">${l}</span><span class="rc-r">${r}</span>`);
  });

  it('işyeri nüshası ayardan etkilenmez; gün sonu (Z) ve ara raporda (X) döküm kalır', async () => {
    const ciz = await cizer(KE);
    const o = satis(KE);
    const isyeri = (receiptVat?: boolean) => ciz('StoreCopyReceipt', { order: o, payments: o.payments, cashier: KASIYER, at: AN, boot: ayarli(KE, receiptVat) });
    expect(isyeri(false)).toBe(isyeri());
    const ozet = {
      gross: 145_000, discounts: 0, service: 0, netSales: 145_000, receipts: 1, guests: 1, payments: [], tips: 0, kdv: o.totals.kdv, complimentary: 0, voided: 0, voidAfterSendCount: 0,
      openingCash: 0, cashIn: 0, cashOut: 0, handedOver: 0, cariCollections: 0, expectedCash: 0, countedCash: null, cashDiff: null, onlineOrders: 0, onlineTotal: 0,
      oncekiGunIadeleri: { count: 1, total: 145_000, cash: 145_000, payments: [], kdv: IADE.kdv, docs: [] },
    };
    for (const closedAt of [AN, null]) {
      const z = (receiptVat?: boolean) => ciz('ZReceipt', { date: '2026-12-15', zNo: 3, s: ozet, closedAt, trainingDay: false, boot: ayarli(KE, receiptVat) });
      expect(z(false)).toBe(z());
      expect(z(false).match(/VAT rate \/ net/g)).toHaveLength(2);
    }
  });
});

describe('ödemeden sonra basılan nüshalar (src/lib/after-payment.tsx)', () => {
  const AFTER_PAYMENT = '../src/lib/after-payment';
  interface Ekran {
    printAfterPayment: (o: { key: string; boot: BootstrapDTO; order: OrderDTO; payments: Props[] }) => void;
    printAfterComp: (o: { boot: BootstrapDTO; order: OrderDTO; kind: 'ikram' | 'odenmez' | 'zayi' }) => void;
    printStoreCopies: (boot: BootstrapDTO, copies: unknown[]) => Promise<void>;
  }
  const kagitlar: string[] = [];
  const ekran = async () => {
    vi.resetModules();
    vi.stubGlobal('window', { location: { hostname: 'localhost' } });
    vi.doMock('../src/lib/print', async (asil) => ({
      ...(await asil<Record<string, unknown>>()),
      printEach: async (parts: ReactElement[]) => {
        kagitlar.push(...parts.map((p) => renderToStaticMarkup(p)));
      },
    }));
    // Ekrandaki kişi (ödemeyi alan)
    const { useAuth } = await import('../src/lib/auth');
    useAuth.setState({ me: { name: KASIYER } as never });
    return (await import(/* @vite-ignore */ AFTER_PAYMENT)) as Ekran;
  };
  const kasaBoot = (profil: SubeProfili) => {
    const b = boot(profil);
    return { ...b, settings: { ...b.settings, receiptInfoSlip: true, receiptStoreCopy: true }, integrations: { receiptPrinter: true } } as unknown as BootstrapDTO;
  };
  afterEach(() => {
    vi.doUnmock('../src/lib/print');
    vi.unstubAllGlobals();
    vi.resetModules();
    kagitlar.length = 0;
  });

  it('satışı başka kasiyer açmışken iki nüsha da ödemeyi alanı yazar (kör kasa, ciro dışı kapanış ve cihaz ödemesi dahil)', async () => {
    const { printAfterPayment, printAfterComp, printStoreCopies } = await ekran();
    (await import('@shared/money')).paraAyarla(KE);
    const b = kasaBoot(KE);
    const o = satis(KE);
    const alinan = o.payments.slice(1);
    const bekle = async (n = 2) => {
      await vi.waitFor(() => expect(kagitlar).toHaveLength(n));
      expect(kagitlar.map((k) => />Cashier: ([^<]+)</.exec(k)?.[1])).toEqual(Array(n).fill(KASIYER));
      return kagitlar.splice(0);
    };
    printAfterPayment({ key: 'k1', boot: b, order: o, payments: alinan as never });
    await bekle();
    // Kör kasada kapanan satışın dökümü boş gelir; açan ekrandaki kişi değilse adı da gelmez
    for (const [n, waiterName] of [ACAN, null].entries()) {
      printAfterPayment({ key: `kor${n}`, boot: b, order: { ...o, waiterName, payments: [] }, payments: alinan as never });
      const [musteri] = await bekle();
      // Müşteri nüshasında bu ekranın aldığı ödeme: para üstü ve işlem kodu müşteride kalır
      expect(musteri).toContain('>Cash</span><span class="rc-r">1,800<');
      expect(musteri).toContain('>Change</span><span class="rc-r">200<');
    }
    printAfterPayment({ key: 'kod', boot: b, order: { ...o, payments: [] }, payments: o.payments.slice(0, 1) as never });
    expect((await bekle())[0]).toContain('>M-Pesa ref SLK4H7Q2XY<');
    printAfterComp({ boot: b, order: { ...satis(KE, { odenen: () => [] }), id: 'CD', status: 'kapali', closedAt: AN }, kind: 'odenmez' });
    await bekle();
    await printStoreCopies(b, [{ receiptId: 'R9', order: { ...o, payments: [] }, payments: [{ id: 'c', methodName: 'Card', amount: o.total, tip: 0, userName: KASIYER }], at: AN, device: { receiptNo: 1, zNo: 1, docId: null, docKind: null } }]);
    expect((await bekle())[0]).toContain('>Card</span>');
  });

  it('sade mağaza ayarıyla (işyeri nüshası ve KDV dökümü kapalı) ödemeden sonra tek kâğıt: döküm satırı olmayan müşteri nüshası', async () => {
    const { printAfterPayment } = await ekran();
    const b = kasaBoot(KE);
    const o = satis(KE);
    printAfterPayment({ key: 'sade', boot: { ...b, settings: { ...b.settings, receiptStoreCopy: false, receiptVat: false } } as BootstrapDTO, order: o, payments: o.payments.slice(1) as never });
    await vi.waitFor(() => expect(kagitlar.length).toBeGreaterThan(0));
    await new Promise((r) => setTimeout(r, 50));
    expect(kagitlar).toHaveLength(1);
    expect(kagitlar[0]).toContain('<div class="rc-title">CUSTOMER COPY</div>');
    expect(kagitlar[0]).not.toMatch(/VAT|Exempt/);
  });

  it('Türkçe müşteri nüshası bu bilgilerle değişmez: açan garson, kör kasada ödeme satırı yok', async () => {
    const { printAfterPayment } = await ekran();
    const TR = { ...KE, dil: 'tr' } as SubeProfili;
    const kor = { ...satis(TR), payments: [] };
    printAfterPayment({ key: 'tr1', boot: kasaBoot(TR), order: kor, payments: satis(TR).payments as never });
    await vi.waitFor(() => expect(kagitlar).toHaveLength(2));
    const p = (await import(/* @vite-ignore */ PRINT)) as Print;
    expect(kagitlar[0]).toBe(renderToStaticMarkup(createElement(p.BillReceipt, { boot: kasaBoot(TR), order: kor, sizeLabel, copy: true })));
    expect(kagitlar[0]).toContain(`>Garson ${ACAN}<`);
    expect(kagitlar[0]).not.toMatch(/>Cash<|>M-Pesa<|Para üstü|Kasiyer/);
  });

  it('ciro dışı kapanışın türü ve cihazın belge adı fişin dilinde; Türkçesi bugünkü metin', async () => {
    const { printAfterComp, printStoreCopies } = await ekran();
    const o = satis(KE, { urunler: URUNLER.slice(0, 1).map((u) => ({ ...u, ek: { complimentary: true, compKind: 'odenmez' } })), odenen: () => [] });
    for (const [profil, baslik, tur] of [
      [KE, 'MERCHANT COPY', 'NO CHARGE'],
      [{ ...KE, dil: 'tr' }, 'İŞYERİ NÜSHASI', 'ÖDENMEZ'],
    ] as const) {
      kagitlar.length = 0;
      printAfterComp({ boot: kasaBoot(profil), order: { ...o, id: `C-${baslik}` }, kind: 'odenmez' });
      await vi.waitFor(() => expect(kagitlar).toHaveLength(2));
      expect(kagitlar[1]).toContain(`<div class="rc-title">${baslik}</div>`);
      expect(kagitlar[1]).toContain(`<div class="rc-total"><span>${tur}</span>`);
    }
    const nusha = { receiptId: 'R1', order: satis(KE), payments: [], at: AN };
    for (const [profil, docKind, satir] of [
      [KE, 'okc_fis', 'Fiscal receipt no.'],
      [KE, 'bilgi_fisi', 'Fiscal information slip no.'],
      [KE, null, 'Fiscal receipt no.'],
      [{ ...KE, dil: 'tr' }, 'okc_fis', 'Yazarkasa fiş no'],
      [{ ...KE, dil: 'tr' }, 'bilgi_fisi', 'Yazarkasa bilgi fişi no'],
      [{ ...KE, dil: 'tr' }, 'e_arsiv', 'Yazarkasa e-Arşiv no'],
      [{ ...KE, dil: 'tr' }, 'e_fatura', 'Yazarkasa e-Fatura no'],
      [KE, 'tahsilat_belgesi', 'Fiscal collection document no.'],
      [KE, 'yemek_karti_belgesi', 'Fiscal meal card payment document no.'],
      [{ ...KE, dil: 'tr' }, 'tahsilat_belgesi', 'Yazarkasa tahsilat belgesi no'],
      [{ ...KE, dil: 'tr' }, 'yemek_karti_belgesi', 'Yazarkasa yemek kartı ödeme belgesi no'],
      [{ ...KE, dil: 'tr' }, 'belge', 'Yazarkasa belge no'],
    ] as const) {
      kagitlar.length = 0;
      await printStoreCopies(kasaBoot(profil), [{ ...nusha, device: { receiptNo: 12, zNo: 3, docId: null, docKind } }]);
      expect(kagitlar[1]).toContain(`<span class="rc-l">${satir}</span><span class="rc-r">12</span>`);
    }
  });
});

describe('fiş sözlüğü', () => {
  it('Türkçesi ekranın ortak adlarıyla aynı: masa no, çağrı numarası, ciro dışı türleri', () => {
    expect(cevir('tr', 'fis.masaNo', { no: 'B4' })).toBe(numaratorLabel('B4'));
    expect(cevir('tr', 'fis.masaNo', { no: 'B4' })).toBe(callText({ kind: 'masa', value: 'B4' }));
    expect(cevir('tr', 'fis.no', { no: 34 })).toBe(callText({ kind: 'numara', value: '34' }));
    for (const k of COMP_KINDS) expect(tr[`fis.ciroDisi.${k}`]).toBe(COMP_LABEL[k].toLocaleUpperCase('tr-TR'));
  });

  it('kafenin kâğıdındaki yer sözleri: sabit dosyalarda geçmeyenler burada kilitli', () => {
    expect([tr['fis.masa'], tr['fis.yer.tezgah'], tr['fis.yer.gelal'], tr['fis.yer.paket']]).toEqual(['MASA', 'Tezgâh', 'Gel-al', 'Paket']);
  });

  it('yerel tarih: yalnız rakam, 24 saat, İstanbul (Nairobi ile aynı) saati; Türkçe biçim değişmedi', () => {
    expect(fmtDateTimeYerel(AN, 'en-KE')).toBe('15/12/2026, 18:30');
    expect(fmtDateTimeYerel(Date.parse('2026-12-15T00:05:00+03:00'), 'en-KE')).toBe('15/12/2026, 00:05');
    expect(fmtDateTimeYerel(AN, 'tr-TR')).toBe(fmtDateTime(AN));
    expect(fmtDateTime(AN)).toBe('15.12.2026 18:30');
  });
});
