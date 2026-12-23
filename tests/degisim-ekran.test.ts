import { readFileSync } from 'node:fs';
import { createElement, type FC } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type DegisimDTO, degisimdenGecen, REFUND_REWRITE } from '@shared/degisim';
import { type Dil, DILLER, en, etkinDiliKur, tr } from '@shared/dil';
import { fisKoduUret } from '@shared/fis-kodu';
import { paraAyarla } from '@shared/money';
import type { SubeProfili } from '@shared/profil';
import type { BootstrapDTO, OrderDTO, ZSummary } from '@shared/types';
import { vergiAyarla } from '@shared/vergi';
import type { DegisimTaslagi } from '../src/lib/degisim-taslagi';

/**
 * Tek akışta değişimin ekranı ve kâğıdı (docs/kenya/iade-tasarim.md §9). Yarım değişim yalnız bu sekmede, satışın kimliğiyle
 * durur: "Satış" ona döner, "Yeni satış" taşımaz. Değişim fişi şubenin dilinde tek kâğıttır (cihazın dili değiştirmez). Gün
 * sonunun değişim satırı yalnız değişimi olan günde. Sunucu ve tutarlar: tests/degisim.test.ts; ekranda: e2e/perakende.mjs
 */

const src = (f: string) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
// Değişkenle: sunucu tsconfig'i (jsx yok) .tsx'i çözmeye kalkmaz
const KAGIT = '../src/lib/degisim-kagidi';
const PRINT = '../src/lib/print';
type Bilesen = FC<Record<string, unknown>>;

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

const boot = (profil: SubeProfili, settings: Record<string, unknown> = {}) =>
  ({
    profil,
    branch: { name: 'Örnek Şube', code: 'ORN' },
    integrations: {},
    settings: { businessName: 'Örnek Ev', receiptHeader: '', businessAddress: '', businessPhone: '', receiptFooter: 'Thank you', sizeLabels: {}, receiptVat: true, serviceMode: 'self', ...settings },
  }) as unknown as BootstrapDTO;

/** Önceki günün 2.000'lik fişi, 2.500'lük yeni ürün: 2.000 geçer, 500 M-Pesa alınır */
const BELGE: DegisimDTO = {
  id: 'D1',
  no: 7,
  at: AN,
  orderId: 'O1',
  orderNo: 12,
  originalDate: '2026-12-14',
  returnNo: 3,
  reason: 'beden',
  note: null,
  saleId: 'S1',
  saleNo: 41,
  returnTotal: 200_000,
  newTotal: 250_000,
  carried: 200_000,
  difference: 50_000,
  returned: [{ name: 'Deneme Yastık', qty: 1, amount: 200_000, kdvRate: 16, taxCode: 'B', restock: false }],
  returnedKdv: [{ rate: 16, code: 'B', gross: 200_000, base: 172_414, kdv: 27_586 }],
  sold: [{ name: 'Deneme Nevresim', qty: 1, amount: 250_000, kdvRate: 16, taxCode: 'B' }],
  soldKdv: [{ rate: 16, code: 'B', gross: 250_000, base: 215_517, kdv: 34_483 }],
  discount: 0,
  carriedBy: [{ name: 'M-Pesa', amount: 200_000 }],
  payments: [{ name: 'M-Pesa', amount: 50_000, given: null, change: 0, reference: 'DGS4H7Q2XB' }],
  refunds: [],
  training: false,
  userName: 'Grace Wanjiru',
  approverName: 'Örnek Müdür',
  fisKodu: KOD,
};

async function kagit(profil: SubeProfili, belge: DegisimDTO, cihaz: Dil = 'tr', settings = {}) {
  const { DegisimKagidi } = (await import(/* @vite-ignore */ KAGIT)) as { DegisimKagidi: Bilesen };
  paraAyarla(profil);
  vergiAyarla(profil);
  etkinDiliKur(cihaz);
  return renderToStaticMarkup(createElement(DegisimKagidi, { boot: boot(profil, settings), belge }));
}
const metni = (html: string) => html.replace(/<svg[\s\S]*?<\/svg>/g, '').replace(/<[^>]+>/g, '|').replace(/\|+/g, ' | ').replaceAll('&amp;', '&');

afterEach(() => {
  paraAyarla(null);
  vergiAyarla(null);
  etkinDiliKur('tr');
});

describe('değişim fişi', () => {
  it('Kenya mağazasında İngilizce tek kâğıt: eksili iade satırı ve asıl fiş, yeni ürün, fark, ödeme ve kodu, iki vergi dökümü, iade kodu', async () => {
    const [a, b] = await Promise.all(DILLER.map(async (d) => kagit(KE, BELGE, d)));
    expect(a).toBe(b);
    const m = metni(a!);
    const sira = ['EXCHANGE', 'X-000007', '#41', '#12', '2026-12-14 · R-000003', 'Returned items', '1 x Deneme Yastık', '-2,000', 'New items', '1 x Deneme Nevresim', '2,500', 'PAID', 'KES\u00a0500', 'M-Pesa', 'DGS4H7Q2XB', 'VAT · new items', '344.83', 'VAT · returned items', '275.86', 'Grace Wanjiru', 'Örnek Müdür'];
    let yer = -1;
    for (const s of sira) {
      const bu = m.indexOf(s, yer + 1);
      expect(bu, `${s} · ${m}`).toBeGreaterThan(yer);
      yer = bu;
    }
    expect(m).not.toMatch(/[ığşĞŞ]\p{L}* \| (?:ürün|fiş)|KDV|DEĞİŞİM/u);
    // Getirilenlerin toplamı geri verilen para değildir: iade fişinin sözü değişim kâğıdında yok
    expect(m).toContain('RETURN TOTAL');
    expect(m).not.toContain('REFUNDED');
    // Yeni satışın iade kodu: dörtlü öbekler ve çubuklar
    expect(m.replace(/\s/g, '')).toContain(KOD);
  });

  it('Türkçe mağazada Türkçe; geri verilen eksiyle, eşit tutarda fark sıfır ve ödeme satırı yok', async () => {
    const ucuz: DegisimDTO = { ...BELGE, returnNo: null, newTotal: 150_000, carried: 150_000, difference: -50_000, payments: [], refunds: [{ name: 'Nakit', kind: 'nakit', amount: 50_000, reference: null }], fisKodu: undefined };
    const m = metni(await kagit(TR_MAGAZA, ucuz, 'en'));
    for (const s of ['DEĞİŞİM', 'Getirilen ürünler', 'Yeni ürünler', 'GERİ VERİLEN', '-500,00', 'KDV · yeni ürünler', 'KDV · iade']) expect(m, s).toContain(s);
    expect(m).not.toContain('R-0');
    const esit = metni(await kagit(TR_MAGAZA, { ...ucuz, newTotal: 200_000, carried: 200_000, difference: 0, refunds: [] }));
    expect(esit).toContain('FARK');
    expect(esit).not.toMatch(/GERİ VERİLEN|ÖDENEN/);
  });

  it('nakit farkta verilen ve para üstü; KDV dökümü ayarı kapalıysa döküm yok; indirim bilgisi', async () => {
    const m = metni(await kagit(KE, { ...BELGE, discount: 10_000, payments: [{ name: 'Cash', amount: 50_000, given: 100_000, change: 50_000, reference: null }] }, 'tr', { receiptVat: false }));
    expect(m).toContain('1,000');
    expect(m).toContain('After 100 discount');
    expect(m).not.toContain('VAT ·');
  });
});

describe('değişim fişinin işaretleri', () => {
  it('deneme gününün fişi iki dilde de işaretli (iade fişindeki gibi); gerçek günde satır yok', async () => {
    for (const [profil, soz] of [[TR_MAGAZA, 'Deneme değişimi'], [KE, 'Training exchange']] as const) {
      expect(metni(await kagit(profil, { ...BELGE, training: true })), soz).toContain(`| ${soz} |`);
      expect(metni(await kagit(profil, BELGE)), soz).not.toContain(soz);
    }
  });

  it('iptal edilen satışın fişi başında ve sonunda iptali yazar, iade kodu basmaz', async () => {
    for (const [profil, soz] of [[TR_MAGAZA, 'SATIŞ İPTAL EDİLDİ'], [KE, 'SALE VOIDED']] as const) {
      const m = metni(await kagit(profil, { ...BELGE, iptal: true }));
      expect(m.split(soz).length - 1, soz).toBe(2);
      expect(m.replace(/\s/g, ''), soz).not.toContain(KOD);
      expect(metni(await kagit(profil, BELGE)), soz).not.toContain(soz);
    }
  });
});

describe('gün sonu', () => {
  it('değişim sayısı yalnız değişimi olan günde yazar; olmayan günün kâğıdı bayt bayt aynı', async () => {
    const { ZReceipt } = (await import(/* @vite-ignore */ PRINT)) as { ZReceipt: Bilesen };
    paraAyarla(KE);
    vergiAyarla(KE);
    const s = { receiptCount: 3, payments: [], kdv: [], categories: [], users: [], hours: [] } as unknown as ZSummary;
    const ciz = (ek: Record<string, unknown>) => renderToStaticMarkup(createElement(ZReceipt, { boot: boot(KE), date: '2026-12-15', zNo: 7, s, closedAt: AN, ...ek }));
    const yalin = ciz({});
    for (const exchanges of [undefined, 0]) expect(ciz({ exchanges })).toBe(yalin);
    expect(metni(ciz({ exchanges: 2 }))).toMatch(/Exchanges \| 2 \|/);
    expect(yalin).not.toContain('Exchanges');
  });
});

describe('sonucu bilinmeyen değişim isteği', () => {
  const yukle = async () => ({ ...(await import('../src/pages/order/perakende/degisimBitir')), ...(await import('../src/lib/api')) });

  it('yanıtı alınamayan istek ve sunucu hatası belirsizdir; sunucunun reddi değildir', async () => {
    const { sonucBilinmiyor, ApiError } = await yukle();
    for (const e of [new ApiError(0, '', 'network', {}), new TypeError('gövde kesildi'), new ApiError(500, '', null, {}), new ApiError(503, '', null, {})]) expect(sonucBilinmiyor(e)).toBe(true);
    for (const s of [400, 403, 409, 422]) expect(sonucBilinmiyor(new ApiError(s, '', null, {}))).toBe(false);
  });

  it('istek yoldayken ve sonucu bilinmezken eldeki ön izleme geçerli kalır: alanlar durur, aynı istek yinelenebilir', async () => {
    const { onizlemeDurumu } = await yukle();
    const data = { returnTotal: 1, ways: [] };
    const bos = { mesgul: false, belirsiz: false };
    // Bağlantı gelince yenilenen ön izleme, satırlar iade edildiği için reddedildi
    const ret = { data, isError: true, isFetching: false };
    expect(onizlemeDurumu(ret, { mesgul: false, belirsiz: true })).toEqual({ goster: true, hazir: true });
    expect(onizlemeDurumu({ ...ret, isFetching: true }, { mesgul: false, belirsiz: true })).toEqual({ goster: true, hazir: true });
    expect(onizlemeDurumu(ret, { mesgul: true, belirsiz: false }).goster).toBe(true);
    // Olağan durumda ret ekrana yazılır, yenilenirken bitirilmez
    expect(onizlemeDurumu(ret, bos)).toEqual({ goster: false, hazir: false });
    expect(onizlemeDurumu({ data, isError: false, isFetching: true }, bos)).toEqual({ goster: true, hazir: false });
    expect(onizlemeDurumu({ data, isError: false, isFetching: false }, bos)).toEqual({ goster: true, hazir: true });
    // Ön izleme hiç alınamadıysa belirsizlik onun yerine geçmez
    expect(onizlemeDurumu({ data: undefined, isError: true, isFetching: false }, { mesgul: false, belirsiz: true })).toEqual({ goster: false, hazir: false });
  });
});

describe('ön izlemenin reddi', () => {
  it('sunucu seçimi reddettiyse ürün yeniden seçilir; bağlantı, oturum ve sunucu hatasında yeniden denenir', async () => {
    const { secimReddedildi } = await import('../src/pages/order/perakende/degisimBitir');
    const { ApiError } = await import('../src/lib/api');
    for (const s of [400, 404, 409, 422]) expect(secimReddedildi(new ApiError(s, '', null, {})), String(s)).toBe(true);
    for (const s of [0, 401, 403, 408, 429, 500, 503]) expect(secimReddedildi(new ApiError(s, '', null, {})), String(s)).toBe(false);
    for (const e of [null, undefined, new TypeError('gövde kesildi')]) expect(secimReddedildi(e)).toBe(false);
  });
});

describe('değişimden geçen ödeme', () => {
  it('kalem iadesinin yeniden yazdığı kalan asıl ödemesine kadar izlenir; öbür notlar sayılmaz', () => {
    const p = [
      { id: 'A', note: 'degisim:7' },
      { id: 'B', note: `${REFUND_REWRITE}A` },
      { id: 'C', note: `${REFUND_REWRITE}B` },
      { id: 'D', note: null },
      { id: 'E', note: `${REFUND_REWRITE}D` },
      { id: 'F', note: `${REFUND_REWRITE}F` },
      { id: 'G', note: 'kapıda' },
    ];
    expect(p.filter((x) => degisimdenGecen(x, p)).map((x) => x.id)).toEqual(['A', 'B', 'C']);
  });
});

describe('metinler ve kapılar', () => {
  it('her değişim metni iki dilde, kısa ve kafe sözü olmadan', () => {
    const anahtarlar = (Object.keys(tr) as (keyof typeof tr)[]).filter((k) => k.startsWith('degisim.'));
    expect(anahtarlar.length).toBeGreaterThan(30);
    for (const k of anahtarlar) {
      expect(en[k], k).toBeTruthy();
      expect(en[k], k).not.toMatch(/[çğıöşüÇĞİÖŞÜ]|\b(order|table|bar|kitchen)\b/i);
      expect(tr[k], k).not.toMatch(/adisyon|masa|sipariş|mutfak/i);
      expect(`${tr[k]}${en[k]}`, k).not.toMatch(/!/);
      if (k !== 'degisim.fis.no') expect(`${tr[k]}|${en[k]}`, k).not.toMatch(/\.(\||$)/);
      expect((tr[k].match(/\{\w+\}/g) ?? []).sort(), k).toEqual((en[k]!.match(/\{\w+\}/g) ?? []).sort());
    }
  });

  it("İşlemler › Değişim yalnız İade'nin göründüğü kasada, ödemesi alınmamış açık satışta", () => {
    const ekran = src('src/pages/order/perakende/PerakendeSatis.tsx');
    const oge = ekran.slice(ekran.indexOf("key: 'degisim',")).split('\n').find((x) => x.trim().startsWith('show:'));
    expect(ekran).toContain("const iadeVar = useEk('magazaIade') && can('iade.yap');");
    expect(oge).toMatch(/show: iadeVar && odemeAlir && editable && .*order\.paid === 0/);
  });

  it('Yardım: "Ürün değişimi nasıl yapılır?" yeni akışı ekranın sözleriyle anlatır', async () => {
    const { faqFor } = await import('../src/lib/faq');
    const yanit = (dil: Dil) => faqFor({ profil: KE, dil, can: () => true, role: 'patron', settings: {} } as unknown as Parameters<typeof faqFor>[0]).find((f) => f.id === 'degisim')!.answer;
    for (const k of ['degisim.baslik', 'degisim.yeniUrun', 'degisim.bitir', 'degisim.yeniSatis'] as const) {
      expect(yanit('tr'), k).toContain(tr[k]);
      expect(yanit('en'), k).toContain(en[k]!);
    }
  });
});

describe('yarım değişim', () => {
  const taslak = (saleId: string, over: Partial<DegisimTaslagi> = {}): DegisimTaslagi => ({ saleId, orderId: 'O1', orderNo: 12, bugun: true, returnLines: [{ itemId: 'K1', qty: 1, restock: true }], reason: 'beden', note: null, sureDisi: false, returnTotal: 200_000, requestId: `istek-${saleId}`, ...over });
  let sekme: Map<string, string>;
  const depo = (m: Map<string, string>) => ({ getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) });
  const yukle = async () => {
    vi.resetModules();
    return { t: await import('../src/lib/degisim-taslagi'), c: await import('../src/lib/counter') };
  };
  beforeEach(() => {
    sekme = new Map();
    vi.stubGlobal('sessionStorage', depo(sekme));
    vi.stubGlobal('localStorage', depo(new Map()));
  });
  // Modüller yeniden yüklenir: bu bölüm dosyanın sonunda durur
  afterEach(() => vi.unstubAllGlobals());

  it('satışın kimliğiyle sekmede durur, sayfa yenilenince geri gelir; bozuk kayıt yok sayılır, en çok on', async () => {
    const { t } = await yukle();
    t.degisimTaslaginiYaz(taslak('S1'));
    const yeni = await yukle();
    expect(yeni.t.degisimTaslagi('S1')).toEqual(taslak('S1'));
    expect(yeni.t.degisimTaslagi('S2')).toBeNull();
    for (let i = 2; i <= 12; i++) yeni.t.degisimTaslaginiYaz(taslak(`S${i}`));
    expect([yeni.t.degisimTaslagi('S1'), yeni.t.degisimTaslagi('S2')]).toEqual([null, null]);
    expect(yeni.t.degisimTaslagi('S12')).not.toBeNull();
    yeni.t.degisimTaslaginiSil('S12');
    expect(yeni.t.degisimTaslagi('S12')).toBeNull();
    for (const ham of ['bozuk', '[]', JSON.stringify({ S1: { saleId: 'S1' }, S3: taslak('S4') })]) {
      sekme.set('asilpos.degisim', ham);
      const { t: b } = await yukle();
      expect([b.degisimTaslagi('S1'), b.degisimTaslagi('S3')]).toEqual([null, null]);
    }
  });

  it('"Satış" yeni ürünü okutulmamış değişime de döner; "Yeni satış" yeniden kullanılan boş satışta eski seçimi taşımaz', async () => {
    const bos = { id: 'S1', status: 'acik', type: 'tezgah', source: 'pos', dayId: 'G1', items: [], payments: [] } as unknown as OrderDTO;
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(bos), { headers: { 'content-type': 'application/json' } })));
    const { t, c } = await yukle();
    c.ekrandakiSatisiYaz('S1');
    expect(await c.surenSatis('G1')).toBeNull();
    t.degisimTaslaginiYaz(taslak('S1'));
    expect((await c.surenSatis('G1'))?.id).toBe('S1');
    // Başka günün satışına dönülmez
    expect(await c.surenSatis('G2')).toBeNull();
    await c.openCounterSale();
    expect(t.degisimTaslagi('S1')).toBeNull();
  });

  it('geçiş durumu: seçim için açılan İade satışı taşır, olağan iade seçim sayılmaz', async () => {
    const { degisimSatisi, degisimSecimDurumu, iadeDonusu, iadeDurumu } = await import('../src/lib/nav');
    expect(degisimSatisi(degisimSecimDurumu('S1'))).toBe('S1');
    expect(iadeDonusu(degisimSecimDurumu('S1'))).toBe(iadeDonusu(iadeDurumu('S1')));
    for (const s of [null, undefined, {}, iadeDurumu('S1'), { kip: 'degisim' }, { kip: 'degisim', satis: 5 }]) expect(degisimSatisi(s)).toBeNull();
  });

  it('telefonun üst şeridi değişimde sayfanın adını yazar; olağan iadede ve öbür ekranlarda bugünkü ad', async () => {
    const { degisimSecimDurumu, ekBaslikAnahtari, iadeDurumu } = await import('../src/lib/nav');
    expect(ekBaslikAnahtari('/iade', degisimSecimDurumu('S1'))).toBe('degisim.baslik');
    for (const s of [null, iadeDurumu('S1')]) expect(ekBaslikAnahtari('/iade', s)).toBe('iade.baslik');
    expect(ekBaslikAnahtari('/yardim', degisimSecimDurumu('S1'))).toBe('cekmece.yardim');
    expect(ekBaslikAnahtari('/kasa', null)).toBeUndefined();
  });
});
