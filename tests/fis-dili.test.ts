import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createElement, type FC } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { type Dil, DILLER, etkinDiliKur } from '@shared/dil';
import { paraAyarla } from '@shared/money';
import { calcOrder } from '@shared/order-calc';
import { fisDili, profilOku, type SubeProfili, VARSAYILAN_PROFIL } from '@shared/profil';
import type { BootstrapDTO, IadeBelgesiDTO, OrderDTO, ZSummary } from '@shared/types';
import { vergiAyarla } from '@shared/vergi';

/**
 * Fişin dili şube profilinden (KP-19; shared/profil.ts `fisDili`), cihazın arayüz dilinden değil. Bugün sözlükten gelen
 * metinler: satış fişlerinin (adisyon, müşteri ve işyeri nüshası; İngilizcesi tests/fis-kenya.test.ts) ve iade fişinin
 * tamamı, Z'nin önceki gün iadeleri, KDV dökümü ve şube satırı. Türkiye mağazasının fişleri dosyayla
 * (tests/fixtures/fis-dili-tr.golden.json) cihaz Türkçeyken de İngilizceyken de bayt bayt aynı: dosya bu işten ÖNCEKİ kodla
 * (0.58.1, cihaz dili Türkçe) üretildi; yalnız bilerek yeniden üretilir: ASILPOS_GOLDEN=1 npx vitest run --project node
 * tests/fis-dili.test.ts. Kafenin fişlerinin kilidi: tests/para-sabit.test.ts (o da iki cihaz diliyle)
 */

const DOSYA = new URL('./fixtures/fis-dili-tr.golden.json', import.meta.url);
const GIRDI = new URL('./fixtures/fis-girdileri.json', import.meta.url);
const URET = process.env.ASILPOS_GOLDEN === '1';

type Props = Record<string, unknown>;
// Değişkenle: sunucu tsconfig'i (jsx yok) .tsx'i çözmeye kalkmaz
const PRINT = '../src/lib/print';
type Print = Record<'BillReceipt' | 'StoreCopyReceipt' | 'ZReceipt' | 'IadeFisi', FC<Props>> & { fisKabiDili: (boot: Pick<BootstrapDTO, 'profil'> | undefined) => string };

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

const TR_MAGAZA: SubeProfili = { v: 1, ulke: 'TR', isTuru: 'perakende', sektor: 'ev_yasam', paraBirimi: 'TRY', yerel: 'tr-TR', kesir: 2, dil: 'tr', ozellikler: ['barkod', 'stok', 'iade'] };
const KE_MAGAZA: SubeProfili = {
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

/**
 * Mağazanın satışı, iade belgesi ve iadeli Z'si. Satış ve Z gerçek bir günün DTO'larından (fis-girdileri.json); kalemlerin
 * oranı ve kodu profilin listesinden, ödemelerde işlem kodu
 */
function girdiler(profil: SubeProfili) {
  const g = JSON.parse(readFileSync(GIRDI, 'utf8')) as { boot: Pick<BootstrapDTO, 'settings' | 'branch'>; b: OrderDTO; z: ZSummary };
  const boot = { ...g.boot, profil } as BootstrapDTO;
  const tur = profil.ulke === 'TR' ? 'Kredi kartı' : 'M-Pesa';
  const oranlar: { rate: number; code?: string }[] = profil.vergi ? profil.vergi.kodlar.map((k) => ({ rate: k.oran, code: k.kod })) : [{ rate: 10 }, { rate: 20 }];
  const items = oranlar.map((o, n) => ({ ...g.b.items[0]!, id: `K${n}`, name: ['Cotton Pillow', 'Linen Fabric', 'Cook Book'][n]!, size: 'TEK', qty: n + 1, unitPrice: 116_000, basePrice: 116_000, discount: 0, complimentary: false, compKind: null, voided: false, options: [], optionsText: '', note: null, kdvRate: o.rate, ...(o.code ? { taxCode: o.code } : {}) }));
  const totals = calcOrder({ lines: items.map((i) => ({ id: i.id, qty: i.qty, unitPrice: i.unitPrice, kdvRate: i.kdvRate, taxCode: i.taxCode, discount: 0, complimentary: false, voided: false })), kesir: profil.kesir });
  const order = { ...g.b, type: 'tezgah', items, totals, total: totals.total, paid: totals.total, discountType: null, discountValue: null, discountReason: null, serviceRate: 0, payments: [{ ...g.b.payments[0]!, methodName: tur, amount: totals.total, tip: 0, refundedAt: null, reference: 'SLK4H7Q2XY' }] } as unknown as OrderDTO;
  const kdv = totals.kdv.map((r) => ({ ...r }));
  const belge: IadeBelgesiDTO = {
    id: 'I1',
    no: 7,
    at: AN,
    orderId: 'S1',
    orderNo: 41,
    originalDate: '2026-12-12',
    originalZNo: 3,
    reason: 'kusurlu',
    note: 'Dikişi açık',
    buyerName: 'Ayşe',
    buyerPhone: '05320000000',
    total: totals.total,
    late: true,
    training: true,
    userName: 'Kasa',
    approverName: 'Müdür',
    lines: items.map((i, n) => ({ itemId: i.id, name: i.name, qty: i.qty, amount: i.qty * i.unitPrice, kdvRate: i.kdvRate, ...(i.taxCode ? { taxCode: i.taxCode } : {}), restock: n > 0 })),
    payments: [{ methodId: 'm', name: tur, kind: 'kart', amount: totals.total, reference: 'SLK4H7Q2XZ' }],
    kdv,
  };
  const z: ZSummary = {
    ...g.z,
    kdv,
    oncekiGunIadeleri: {
      count: 1,
      total: belge.total,
      cash: 116_000,
      payments: [{ methodId: 'm', name: tur, zField: 'card', kind: 'kart', channel: null, count: 1, amount: belge.total }],
      kdv,
      docs: [{ id: belge.id, no: belge.no, at: belge.at, orderNo: belge.orderNo, originalDate: belge.originalDate, originalZNo: belge.originalZNo, reason: belge.reason, late: true, total: belge.total, lines: [] }],
    },
  };
  return { boot, order, belge, z };
}

/** Profilin fişleri, cihazın arayüz dili `cihaz` iken (src/lib/para.ts'in açılış verisinden kurduğu para ve vergi ile) */
async function fisler(profil: SubeProfili, cihaz: Dil): Promise<Record<'musteri' | 'isyeri' | 'iade' | 'gunSonu', string>> {
  const p = (await import(/* @vite-ignore */ PRINT)) as Print;
  paraAyarla(profil);
  vergiAyarla(profil);
  etkinDiliKur(cihaz);
  const { boot, order, belge, z } = girdiler(profil);
  const html = (c: FC<Props>, props: Props) => renderToStaticMarkup(createElement(c, props));
  return {
    musteri: html(p.BillReceipt, { order, boot, sizeLabel: (s: string) => s, copy: true }),
    isyeri: html(p.StoreCopyReceipt, { order, boot, payments: order.payments, cashier: 'Kasa', at: AN }),
    iade: html(p.IadeFisi, { boot, belge }),
    gunSonu: html(p.ZReceipt, { boot, date: '2026-12-15', zNo: 6, s: z, closedAt: AN }),
  };
}

/**
 * Bölüm başlıkları kâğıttaki hâliyle: `.rc-caption` büyük harfe çevrilir (index.css `text-transform: uppercase`), tarayıcı
 * kuralı başlığın kendi `lang`inden, yoksa fişin kabından alır
 */
const kagittakiBasliklar = (html: string, kap: string) =>
  [...html.matchAll(/<div class="rc-caption"(?: lang="(\w+)")?>([^<]+)<\/div>/g)].map((m) => m[2]!.toLocaleUpperCase(m[1] ?? kap));

describe('fişin dili şube profilinden', () => {
  it.each(DILLER)('Türkiye mağazasının fişleri dosyayla bayt bayt aynı (cihazın dili: %s)', async (cihaz) => {
    const metin = `${JSON.stringify(await fisler(TR_MAGAZA, cihaz), null, 2)}\n`;
    if ((URET && cihaz === 'tr') || !existsSync(DOSYA)) writeFileSync(DOSYA, metin);
    expect(metin).toBe(readFileSync(DOSYA, 'utf8'));
    // Girdi sözlükten gelen satırları gerçekten taşıyor
    for (const s of ['İADE / RETURN', 'KDV oranı / matrah', 'Önceki gün iadeleri', 'Önceki gün nakit iadesi', 'Kredi kartı ref SLK4H7Q2XY', 'Kusurlu', 'hasarlı', 'Deneme iadesi']) expect(metin).toContain(s);
  });

  it('Kenya mağazasında fişin dili profilin dili: cihaz Türkçeyken de İngilizceyken de aynı fiş, sözlükten gelen satırlar İngilizce', async () => {
    const f = await fisler(KE_MAGAZA, 'tr');
    expect(await fisler(KE_MAGAZA, 'en')).toEqual(f);
    for (const ad of ['musteri', 'iade', 'gunSonu'] as const) {
      expect(f[ad], ad).toMatch(/>VAT B 16% \/ [\d,]+\.\d\d</);
      expect(f[ad], ad).toMatch(/>VAT C 0% \/ [\d,]+\.\d\d</);
      expect(f[ad], ad).toMatch(/>Exempt \/ [\d,]+\.\d\d</);
      expect(f[ad], ad).not.toMatch(/KDV [A-Z] %|Muaf/);
    }
    for (const ad of ['musteri', 'isyeri'] as const) expect(f[ad], ad).toContain('M-Pesa ref SLK4H7Q2XY');
    // Satış fişlerinin bütün metni sözlükten: ad, fiş no, kasiyer, toplam ve alt yazı İngilizce; kafe düzeni yok
    for (const s of ['>CUSTOMER COPY<', '>RECEIPT NO.<', '>Cashier: ', '>TOTAL<', '>THIS IS NOT A TAX INVOICE<']) expect(f.musteri).toContain(s);
    for (const s of ['>MERCHANT COPY<', '>Receipt no.<', '>Cashier: Kasa<', '>RECEIVED<', '>MERCHANT COPY · NOT A TAX INVOICE<']) expect(f.isyeri).toContain(s);
    for (const ad of ['musteri', 'isyeri'] as const) expect(f[ad], ad).not.toMatch(/ADİSYON|NÜSHASI|TOPLAM|ALINAN|Tarih|Garson|Kasiyer|kişi|Tezgâh|KDV|Şube|MALİ/);
    for (const ad of ['musteri', 'isyeri', 'iade', 'gunSonu'] as const) expect(f[ad], ad).toMatch(/>Branch: [^<]+</);
    for (const ad of ['musteri', 'iade', 'gunSonu'] as const) expect(f[ad], ad).not.toContain('KDV oranı / matrah');
    // İade fişinin bütün metni sözlükten: Türkçe harf yalnız verinin kendisinde (dükkânın adı, not, kişi adları)
    for (const s of ['>RETURN<', '>VAT rate / net<', '>Defective<', '>Training return<', '>Refunded to<', '>Customer (signature)<']) expect(f.iade).toContain(s);
    const metin = f.iade.replace(/<[^>]+>/g, '|').replace(/Dikişi açık|Ayşe|Müdür/g, '');
    expect(metin).not.toMatch(/[çğıöşüÇĞİÖŞÜ]/);
    for (const s of ['>Returns from earlier days<', '>Cash refunds for earlier days<', '>1 return documents<', '>VAT rate / net<']) expect(f.gunSonu).toContain(s);
  });

  it('gün sonunun bölüm başlıkları kâğıtta doğru büyük harfle: Türkçe fişte "CİRO DIŞI", İngilizce fişte sözlükten', async () => {
    const { fisKabiDili } = (await import(/* @vite-ignore */ PRINT)) as Print;
    for (const cihaz of DILLER) {
      const tr = await fisler(TR_MAGAZA, cihaz);
      expect(kagittakiBasliklar(tr.gunSonu, fisKabiDili({ profil: TR_MAGAZA }))).toEqual(['ÖDEMELER', 'YAZARKASADAN GEÇMEYEN', 'CİRO DIŞI', 'KASA', 'ÖNCEKİ GÜN İADELERİ']);
      // Başlık dilini kaptan alır: HTML'de öznitelik yok
      for (const html of Object.values(tr)) expect(html).not.toContain('lang=');
      const ke = await fisler(KE_MAGAZA, cihaz);
      // Kenya'da yazarkasa yok: "yazarkasadan geçmeyen" bloğu basılmaz
      expect(kagittakiBasliklar(ke.gunSonu, fisKabiDili({ profil: KE_MAGAZA }))).toEqual(['PAYMENTS', 'NOT IN SALES', 'CASH DRAWER', 'RETURNS FROM EARLIER DAYS']);
      for (const html of Object.values(ke)) expect(html).not.toContain('lang=');
      expect(kagittakiBasliklar(ke.iade, fisKabiDili({ profil: KE_MAGAZA }))).toEqual(['REFUNDED TO']);
    }
  });

  it('dili İngilizce seçilmiş Türkiye şubesinde fiş İngilizce: ayrım ülkeden değil profilin dilinden', async () => {
    const profil: SubeProfili = { ...TR_MAGAZA, dil: 'en' };
    expect(profilOku(profil)).toEqual({ durum: 'gecerli', profil });
    const f = await fisler(profil, 'tr');
    expect(await fisler(profil, 'en')).toEqual(f);
    expect(f.iade).toContain('>RETURN<');
    expect(f.iade).toContain('>VAT rate / net<');
    expect(f.iade).not.toMatch(/KDV|İADE/);
    expect(f.gunSonu).toContain('>Returns from earlier days<');
  });

  it('dili Türkçe seçilmiş Kenya şubesinde fiş Türkçe: cihaz İngilizceyken de ayrım profilin dilinden', async () => {
    const f = await fisler({ ...KE_MAGAZA, dil: 'tr' }, 'en');
    expect(await fisler({ ...KE_MAGAZA, dil: 'tr' }, 'tr')).toEqual(f);
    expect(f.musteri).toMatch(/>KDV B %16 \/ [\d,]+\.\d\d</);
    expect(f.iade).toContain('>İADE / RETURN<');
    expect(f.iade).not.toMatch(/VAT|Exempt/);
    for (const s of ['>MÜŞTERİ NÜSHASI<', '>TOPLAM<', '>KDV oranı / matrah<', '>BİLGİ FİŞİDİR · MALİ DEĞERİ YOKTUR<']) expect(f.musteri).toContain(s);
  });

  it('fisDili: profili gelmemiş kasa (kafe) Türkçe, yoksa profilin dili; fişin kabı da o dilde (bölüm başlığının büyük harfi cihazdan gelmesin)', async () => {
    const { fisKabiDili } = (await import(/* @vite-ignore */ PRINT)) as Print;
    for (const cihaz of DILLER) {
      etkinDiliKur(cihaz);
      expect([fisDili(undefined), fisDili(null), fisDili(VARSAYILAN_PROFIL), fisDili(TR_MAGAZA), fisDili({ ...TR_MAGAZA, dil: 'en' }), fisDili(KE_MAGAZA)]).toEqual(['tr', 'tr', 'tr', 'tr', 'en', 'en']);
      expect([fisKabiDili(undefined), fisKabiDili({}), fisKabiDili({ profil: TR_MAGAZA }), fisKabiDili({ profil: KE_MAGAZA })]).toEqual(['tr', 'tr', 'tr', 'en']);
    }
  });

  it('fişin kaynağı cihazın dilini okumaz; fişin çizildiği üç kap (doğrudan basma, yazdırma alanı, iade ekranındaki önizleme) şubenin dilini taşır', () => {
    const oku = (f: string) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
    const kaynak = oku('src/lib/print.tsx');
    expect(kaynak).not.toMatch(/import \{[^}]*\b(t|etkinDil)\b[^}]*\} from '@shared\/dil'|from '(\.|@\/lib)\/dil'/);
    expect(kaynak).not.toMatch(/vergiEtiketi\(\w+\)/);
    expect(kaynak).toContain('host.lang = fisKabiDili(acilisVerisi());');
    expect(kaynak).toMatch(/<div lang=\{fisKabiDili\([^\n]+\)\} className="print-area /);
    expect(oku('src/pages/IadePage.tsx')).toMatch(/<div lang=\{fisKabiDili\(boot\)\}[^>]*>\s*<IadeFisi /);
  });
});
