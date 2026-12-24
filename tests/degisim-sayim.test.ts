import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type DegisimDTO, type DegisimOnizleme, degisimPlani, gecenAsli, REFUND_REWRITE } from '@shared/degisim';
import type { SubeProfili } from '@shared/profil';
import { addDays, businessDate } from '@shared/time';
import type { OrderDTO, PaymentMethodDTO, ZSummary } from '@shared/types';
import { slipRows } from '../src/lib/cashCount';
import { type Harness, PINS, startApp } from './harness';

/**
 * Gün sonunun sayımında değişim ve önceki gün iadesi (docs/kenya/iade-tasarim.md §9): slipte beklenen tutar cihazın net
 * toplamıdır, beklenen nakit gibi: türün bugünkü tutarı eksi önceki günlerin fişlerine o türle yapılan iade (src/lib/cashCount.ts
 * `slipRows`). Değişimle geçen para iadenin de satışın da içindedir, birbirini götürür. Her senaryo cihazın gerçekten gösterdiği
 * net toplamla karşılaştırılır. Toplam, vergi, işlem kodu listesi ve panel gövdesi değişmez
 */

const MAGAZA = {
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
} as const;

type Tur = 'nakit' | 'kart' | 'mpesa' | 'havale';
type Para = [Tur, number][];
const FIYATLAR = [100, 300, 400, 500, 1000, 4300, 4500];

let h: Harness;
let client: typeof import('../server/db/client');
let turler: PaymentMethodDTO[];
let gun2 = '';
const ids = {} as Record<Tur, string>;
const urun: Record<number, string> = {};
const dun = {} as Record<'kucuk' | 'buyuk' | 'havale' | 'coklu' | 'ikiTur' | 'zincir' | 'karma' | 'iptal' | 'nakit' | 'iade' | 'net', OrderDTO>;
let sayac = 0;
const kod = (on: string) => `${on}${String(++sayac).padStart(10 - on.length, '0')}`;

const odeme = ([tur, tutar]: [Tur, number]) => ({ methodId: ids[tur], amount: tutar * 100, ...(tur === 'kart' || tur === 'mpesa' ? { reference: kod(tur === 'kart' ? 'KA' : 'MP') } : {}) });
async function sepet(fiyatlar: number[]) {
  const o = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah' });
  return h.ok<OrderDTO>('kasa', 'POST', `/orders/${o.id}/items`, { items: fiyatlar.map((f) => ({ productId: urun[f], qty: 1 })) });
}
async function satis(fiyatlar: number[], para: Para) {
  const o = await sepet(fiyatlar);
  for (const p of para) await h.ok('kasa', 'POST', `/orders/${o.id}/payments`, odeme(p));
  return oku(o.id);
}
const oku = (id: string) => h.ok<OrderDTO>('patron', 'GET', `/orders/${id}`);
/** Ekranın yaptığı gibi: ön izleme, plan, istek. `getirilen`: fişin getirilen satırlarının fiyatları (yoksa hepsi) */
async function degistir(eski: OrderDTO, yeni: number[], fark: Para = [], getirilen?: number[]) {
  const s = await sepet(yeni);
  const kalan = [...(getirilen ?? [])];
  const satirlar = eski.items.filter((i) => {
    if (i.voided) return false;
    if (!getirilen) return true;
    const n = kalan.indexOf(i.unitPrice / 100);
    if (n >= 0) kalan.splice(n, 1);
    return n >= 0;
  });
  const returnLines = satirlar.map((i) => ({ itemId: i.id, qty: 1, restock: true }));
  const on = await h.ok<DegisimOnizleme>('kasa', 'POST', '/exchanges/preview', { orderId: eski.id, returnLines, reason: 'beden' });
  const plan = degisimPlani(on.ways, on.returnTotal, s.total);
  const d = await h.ok<DegisimDTO>('kasa', 'POST', '/exchanges', {
    requestId: kod('istek-'),
    orderId: eski.id,
    returnLines,
    reason: 'beden',
    saleId: s.id,
    expectReturn: on.returnTotal,
    expectNew: s.total,
    payments: fark.map(odeme),
    refunds: plan.yollar.filter((y) => y.geri > 0).map((y) => ({ methodId: y.methodId, amount: y.geri, ...(y.reference ? { reference: kod('IA') } : {}) })),
    approverPin: PINS.mudur,
  });
  return { d, satis: await oku(s.id) };
}
const ozet = async () => (await h.ok<{ summary: ZSummary }>('mudur', 'GET', '/cash/day')).summary;
/** Sayım ekranının türe göre beklediği ("System") */
async function sistem() {
  const s = await ozet();
  const satirlar = slipRows(s, turler);
  const t = (tur: Tur) => (satirlar.find((r) => r.methodId === ids[tur])?.expected ?? 0) / 100;
  return { kart: t('kart'), mpesa: t('mpesa'), havale: t('havale'), nakit: s.expectedCash / 100 };
}
/** Senaryonun beklenenlere kattığı */
async function farki(is: () => Promise<unknown>) {
  const once = await sistem();
  await is();
  const sonra = await sistem();
  return { kart: sonra.kart - once.kart, mpesa: sonra.mpesa - once.mpesa, havale: sonra.havale - once.havale, nakit: sonra.nakit - once.nakit };
}
const YOK = { kart: 0, mpesa: 0, havale: 0, nakit: 0 };

beforeAll(async () => {
  h = await startApp();
  client = await import('../server/db/client');
  const { profilHaber } = await import('../server/sync/panel-profil');
  expect(['uygulandi', 'ayni']).toContain(profilHaber(MAGAZA as unknown as SubeProfili));
  for (const [kim, pin] of Object.entries(PINS)) await h.login(kim, pin);
  const categoryId = client.db.select().from(client.schema.categories).all().find((c) => !c.extSource)!.id;
  for (const f of FIYATLAR) urun[f] = (await h.ok<{ id: string }>('patron', 'POST', '/admin/products', { categoryId, kdvRate: 16, name: `Deneme ${f}`, price: f * 100 })).id;
  const tur = async (name: string, kind: string, zField: string, reference?: string) => (await h.ok<{ id: string }>('patron', 'POST', '/admin/payment-methods', { name, kind, zField, ...(reference ? { reference } : {}) })).id;
  ids.kart = await tur('Card', 'kart', 'card', 'zorunlu');
  ids.mpesa = await tur('M-Pesa', 'mobil', 'other', 'zorunlu');
  ids.havale = await tur('Bank transfer', 'diger', 'other');
  ids.nakit = h.boot.paymentMethods.find((m) => m.kind === 'nakit')!.id;
  turler = (await h.acilis('patron')).paymentMethods;

  const gun1 = (await h.ok<{ id: string }>('kasa', 'POST', '/cash/day/open', { openingCash: 0 })).id;
  dun.kucuk = await satis([300], [['kart', 300]]);
  dun.buyuk = await satis([4500], [['kart', 4500]]);
  dun.havale = await satis([500], [['havale', 500]]);
  dun.coklu = await satis([500, 1000], [['mpesa', 1500]]);
  dun.ikiTur = await satis([1000], [['kart', 600], ['mpesa', 400]]);
  dun.zincir = await satis([500], [['kart', 500]]);
  dun.karma = await satis([300], [['kart', 300]]);
  dun.iptal = await satis([1000], [['mpesa', 1000]]);
  dun.nakit = await satis([500], [['nakit', 500]]);
  dun.iade = await satis([500, 1000], [['kart', 1500]]);
  dun.net = await satis([300], [['kart', 300]]);
  const x = await ozet();
  expect(x.payments.some((p) => 'oncekiGunden' in p)).toBe(false);
  await h.ok('mudur', 'POST', '/cash/day/close', { countedCash: x.expectedCash });
  await new Promise((r) => setTimeout(r, 200));
  const D = client.schema.businessDays;
  client.db.update(D).set({ date: addDays(businessDate(Date.now()), -1) }).where(eq(D.id, gun1)).run();
  // Çekmece dolu açılır: önceki günün iadesi nakitle geri verilebilir
  gun2 = (await h.ok<{ id: string }>('kasa', 'POST', '/cash/day/open', { openingCash: 1_000_000 })).id;
}, 120_000);
afterAll(() => h?.cleanup());

describe('önceki günün fişi', () => {
  it('300 kartla alınmış ürün 400 ile değişir, 100 nakit alınır; başka kart satışı 4.500: cihaz 4.500 gösterir', async () => {
    await satis([4500], [['kart', 4500]]);
    expect((await ozet()).payments.some((p) => 'oncekiGunden' in p)).toBe(false);
    const f = await farki(() => degistir(dun.kucuk, [400], [['nakit', 100]]));
    expect(f).toEqual({ ...YOK, nakit: 100 });
    expect((await sistem()).kart).toBe(4500);
    // Tutar, toplam ve Z alanı satışın tamamını taşımaya devam eder
    const s = await ozet();
    const kart = s.payments.find((p) => p.methodId === ids.kart)!;
    expect(kart).toMatchObject({ amount: 480_000, count: 2, oncekiGunden: 30_000, oncekiGundenAdet: 1 });
    expect(s.byZField.card).toBe(480_000);
    expect(s.payments.reduce((a, p) => a + p.amount, 0)).toBe(s.netSales);
    expect(slipRows(s, turler).find((r) => r.methodId === ids.kart)).toMatchObject({ expected: 450_000, count: 1, oncekiGunden: 30_000 });
    expect(slipRows(s, turler).find((r) => r.methodId === ids.kart)).not.toHaveProperty('iade');
  });

  it('4.500 kartla alınmış ürün 4.300 ile değişir, 200 karta geri verilir: cihazın net toplamı 200 azalır', async () => {
    let geri: DegisimDTO['refunds'] = [];
    expect(
      await farki(async () => {
        geri = (await degistir(dun.buyuk, [4300])).d.refunds;
      }),
    ).toEqual({ ...YOK, kart: -200 });
    expect(geri).toMatchObject([{ name: 'Card', amount: 20_000 }]);
    expect(slipRows(await ozet(), turler).find((r) => r.methodId === ids.kart)).toMatchObject({ expected: 430_000, count: 1, oncekiGunden: 460_000, iade: 20_000 });
  });

  it('300 kart, 100 farkla 400 olur, aynı gün 100 ile değişir ve 300 karta döner: cihazda 100 satış, 300 iade', async () => {
    let ilk!: OrderDTO;
    expect(
      await farki(async () => {
        ilk = (await degistir(dun.net, [400], [['kart', 100]])).satis;
      }),
    ).toEqual({ ...YOK, kart: 100 });
    expect(await farki(() => degistir(ilk, [100]))).toEqual({ ...YOK, kart: -300 });
  });

  it('değişimsiz iade de düşülür: 500 karta geri verilir', async () => {
    const kalem = dun.iade.items.find((i) => i.unitPrice === 50_000)!;
    const iade = () => h.ok('kasa', 'POST', '/iade', { orderId: dun.iade.id, lines: [{ itemId: kalem.id, qty: 1, restock: true }], reason: 'vazgecti', payments: [{ methodId: ids.kart, amount: 50_000, reference: kod('IA') }], approverPin: PINS.mudur });
    expect(await farki(iade)).toEqual({ ...YOK, kart: -500 });
  });

  it('kodu olmayan tür (havale) ve nakit: geçen para beklenmez, nakdin hesabı aynı', async () => {
    expect(await farki(() => degistir(dun.havale, [500]))).toEqual(YOK);
    expect(await farki(() => degistir(dun.nakit, [500]))).toEqual(YOK);
    const s = await ozet();
    expect(s.payments.find((p) => p.methodId === ids.havale)).toMatchObject({ amount: 50_000, oncekiGunden: 50_000, oncekiGundenAdet: 1 });
    expect(slipRows(s, turler).find((r) => r.methodId === ids.havale)).toMatchObject({ expected: 0, count: 0 });
    expect(s.payments.find((p) => p.methodId === ids.nakit)).not.toHaveProperty('oncekiGunden');
  });

  it('fişin bir ürünü getirilir, sonra ötekisi: iki değişimde de yalnız fark beklenir', async () => {
    expect(await farki(() => degistir(dun.coklu, [1000], [['mpesa', 500]], [500]))).toEqual({ ...YOK, mpesa: 500 });
    expect(await farki(() => degistir(dun.coklu, [4300], [['kart', 3300]], [1000]))).toEqual({ ...YOK, kart: 3300 });
  });

  it('kart ve M-Pesa ile ödenmiş fiş: iki türün geçen kısmı da beklenmez', async () => {
    const f = await farki(() => degistir(dun.ikiTur, [1000, 100], [['kart', 100]]));
    expect(f).toEqual({ ...YOK, kart: 100 });
  });

  it('art arda iki değişim: önceki günün parası ikinci yeni satışta da beklenmez, bugün alınan fark beklenir', async () => {
    let ilk!: OrderDTO;
    expect(
      await farki(async () => {
        ilk = (await degistir(dun.zincir, [1000], [['mpesa', 500]])).satis;
      }),
    ).toEqual({ ...YOK, mpesa: 500 });
    expect(await farki(() => degistir(ilk, [1000, 100], [['nakit', 100]]))).toEqual({ ...YOK, nakit: 100 });
  });

  it('geçen kart ile aynı satışta bugün çekilen kart, kodları aynı görünse de ikinci değişimde ayrılır', async () => {
    let ilk!: OrderDTO;
    expect(
      await farki(async () => {
        ilk = (await degistir(dun.karma, [400], [['kart', 100]])).satis;
      }),
    ).toEqual({ ...YOK, kart: 100 });
    // Asıl fişin iki kart ödemesinin kodu aynıysa ayrım koddan değil, yazılan kaynaktan gelir
    const P = client.schema.payments;
    client.db.update(P).set({ reference: 'AYNIKOD001' }).where(eq(P.orderId, ilk.id)).run();
    expect(await farki(() => degistir(ilk, [400]))).toEqual(YOK);
  });

  it('değişimin yeni satışından kalem iadesi, sonra satışın iptali: geçen para da geri verilince o da düşülür', async () => {
    const eski = await oku(dun.iptal.id);
    let yeni!: OrderDTO;
    expect(
      await farki(async () => {
        yeni = (await degistir(eski, [500, 1000], [['mpesa', 500]])).satis;
      }),
    ).toEqual({ ...YOK, mpesa: 500 });
    // Sondan geri verilir: bugünün 500'ü çıkar, önceki günün 1.000'i kalır
    const kalem = yeni.items.find((i) => i.unitPrice === 50_000)!;
    expect(await farki(() => h.ok('mudur', 'POST', `/orders/${yeni.id}/refund-items`, { items: [{ itemId: kalem.id, qty: 1 }], reason: 'Test', references: [{ methodId: ids.mpesa, reference: kod('IA') }] }))).toEqual({ ...YOK, mpesa: -500 });
    // Satışın bütünü iptal: önceki günün 1.000'i de bugün geri verildi, cihazın net toplamı o kadar azalır
    const kalan = yeni.items.find((i) => i.unitPrice === 100_000)!;
    expect(await farki(() => h.ok('mudur', 'POST', `/orders/${yeni.id}/refund-items`, { items: [{ itemId: kalan.id, qty: 1 }], reason: 'Test' }))).toEqual({ ...YOK, mpesa: -1000 });
    expect((await oku(yeni.id)).status).toBe('iptal');
  });
});

describe('bugünün fişi', () => {
  it('pahalı, eşit, ucuz: cihazın gösterdiği kadar; satırda alan yok', async () => {
    const once = (await ozet()).payments.find((p) => p.methodId === ids.kart)!.oncekiGunden;
    // 300 kart; değişince 100 nakit alınır: cihazda 300 satış durur
    expect(await farki(async () => degistir(await satis([300], [['kart', 300]]), [400], [['nakit', 100]]))).toEqual({ ...YOK, kart: 300, nakit: 100 });
    expect(await farki(async () => degistir(await satis([500], [['kart', 500]]), [500]))).toEqual({ ...YOK, kart: 500 });
    // 4.500 kart; 200 karta geri verilir
    expect(await farki(async () => degistir(await satis([4500], [['kart', 4500]]), [4300]))).toEqual({ ...YOK, kart: 4300 });
    expect((await ozet()).payments.find((p) => p.methodId === ids.kart)!.oncekiGunden).toBe(once);
  });

  it('bir ürünü getirilen iki türlü fiş, art arda iki değişim ve sonradan iptal', async () => {
    let yeni!: OrderDTO;
    expect(
      await farki(async () => {
        const eski = await satis([500, 1000], [['kart', 900], ['mpesa', 600]]);
        yeni = (await degistir(eski, [1000], [['nakit', 500]], [500])).satis;
        yeni = (await degistir(yeni, [1000, 100], [['kart', 100]])).satis;
      }),
    ).toEqual({ ...YOK, kart: 1000, mpesa: 600, nakit: 500 });
    // Satışın bütünü geri verilir: değişimden kalan 1.000'lik asıl ürünün parası durur
    const kalemler = yeni.items.filter((i) => !i.voided).map((i) => ({ itemId: i.id, qty: 1 }));
    const f = await farki(() => h.ok('mudur', 'POST', `/orders/${yeni.id}/refund-items`, { items: kalemler, reason: 'Test' }));
    expect(f.kart + f.mpesa + f.havale + f.nakit).toBe(-1100);
    expect((await oku(yeni.id)).payments.every((p) => p.refundedAt)).toBe(true);
  });
});

/** Sayım satırlarının işlem sayısına (kart ve M-Pesa) senaryonun kattığı; satırın altındaki tutarlar değişmez */
async function sayilan(is: () => Promise<unknown>) {
  const oku = async () => {
    const satirlar = slipRows(await ozet(), turler);
    const n = (tur: Tur) => satirlar.find((r) => r.methodId === ids[tur])?.count ?? 0;
    return { kart: n('kart'), mpesa: n('mpesa') };
  };
  const once = await oku();
  await is();
  const sonra = await oku();
  return { kart: sonra.kart - once.kart, mpesa: sonra.mpesa - once.mpesa };
}

describe('işlem sayısı: bugün alınan bir ödeme değişimle bölünse de cihazda tek işlemdir', () => {
  it('1.500 kart, 500 ürün 500 ile değişir: 1 işlem; Z satırının sayısı ödeme satırlarını sayar', async () => {
    const z = async () => (await ozet()).payments.find((p) => p.methodId === ids.kart)!;
    const once = await z();
    let yeni!: OrderDTO;
    expect(
      await sayilan(async () => {
        yeni = (await degistir(await satis([500, 1000], [['kart', 1500]]), [500], [], [500])).satis;
      }),
    ).toEqual({ kart: 1, mpesa: 0 });
    const sonra = await z();
    expect([sonra.count - once.count, sonra.amount - once.amount]).toEqual([2, 150_000]);
    expect((sonra.ayniCekimAdet ?? 0) - (once.ayniCekimAdet ?? 0)).toBe(1);
    // Geçen ödeme yeniden değişince de aynı işlem; bugün çekilen fark ayrı işlemdir
    expect(await sayilan(async () => (yeni = (await degistir(yeni, [500])).satis))).toEqual({ kart: 0, mpesa: 0 });
    expect(await sayilan(() => degistir(yeni, [1000], [['kart', 500]]))).toEqual({ kart: 1, mpesa: 0 });
  });

  it('fişin tamamı değişir (300, 400): kalan ödeme olmadığından geçen 1 işlem sayılır', async () => {
    expect(await sayilan(async () => degistir(await satis([300], [['kart', 300]]), [400], [['nakit', 100]]))).toEqual({ kart: 1, mpesa: 0 });
  });

  it('fişin iki ürünü ayrı ayrı değişir, sonra satışlardan biri geri verilir: hep 1 işlem', async () => {
    let eski!: OrderDTO;
    let ilk!: OrderDTO;
    expect(
      await sayilan(async () => {
        eski = await satis([500, 1000], [['mpesa', 1500]]);
        ilk = (await degistir(eski, [500], [], [500])).satis;
      }),
    ).toEqual({ kart: 0, mpesa: 1 });
    expect(await sayilan(() => degistir(eski, [1000], [], [1000]))).toEqual({ kart: 0, mpesa: 0 });
    expect(await sayilan(() => h.ok('mudur', 'POST', `/orders/${ilk.id}/refund-items`, { items: [{ itemId: ilk.items[0]!.id, qty: 1 }], reason: 'Test' }))).toEqual({ kart: 0, mpesa: 0 });
  });

  it('iki kartla ödenmiş fiş: iki işlem; aynı fişte kalem iadesi sayıyı değiştirmez', async () => {
    let eski!: OrderDTO;
    expect(await sayilan(async () => (eski = await satis([500, 1000], [['kart', 700], ['kart', 800]])))).toEqual({ kart: 2, mpesa: 0 });
    expect(await sayilan(() => degistir(eski, [500], [], [500]))).toEqual({ kart: 0, mpesa: 0 });
    const kart = async () => (await ozet()).payments.find((p) => p.methodId === ids.kart)!.ayniCekimAdet;
    const once = await kart();
    expect(
      await sayilan(async () => {
        const o = await satis([500, 1000], [['kart', 1500]]);
        await h.ok('mudur', 'POST', `/orders/${o.id}/refund-items`, { items: [{ itemId: o.items[0]!.id, qty: 1 }], reason: 'Test' });
      }),
    ).toEqual({ kart: 1, mpesa: 0 });
    expect(await kart()).toBe(once);
  });
});

describe('yazılan ve gönderilen', () => {
  it('kaynak ödeme değişim kaydında, ekranın gördüğü değişimde yok; eski kayıtta tür ve kodla bulunur', async () => {
    const E = client.schema.exchanges;
    const P = client.schema.payments;
    const kayitlar = client.db.select().from(E).all();
    for (const x of kayitlar) {
      const gecen = client.db.select().from(P).where(eq(P.orderId, x.saleId)).all().filter((p) => p.note?.startsWith('degisim:'));
      expect(Object.keys(x.receipt.kaynaklar!).sort()).toEqual(gecen.map((p) => p.id).sort());
      for (const p of gecen) expect(client.db.select().from(P).where(eq(P.id, x.receipt.kaynaklar![p.id]!)).get()).toMatchObject({ orderId: x.orderId, methodId: p.methodId });
      const dto = await h.ok<Record<string, unknown>>('kasa', 'GET', `/exchanges/sale/${x.saleId}`);
      expect(dto).not.toHaveProperty('kaynaklar');
      expect(dto).not.toHaveProperty('istek');
    }
    // 0.103.0'ın yazdığı kayıt gibi: alan yok, tek ödemeli fişlerde sonuç aynı
    const once = await sistem();
    const sayilar = async () => slipRows(await ozet(), turler).map((r) => r.count);
    const onceSayi = await sayilar();
    const zincir = kayitlar.filter((x) => x.orderId === dun.zincir.id || kayitlar.some((y) => y.orderId === dun.zincir.id && y.saleId === x.orderId));
    expect(zincir).toHaveLength(2);
    for (const x of zincir) {
      const { kaynaklar: _, ...receipt } = x.receipt;
      client.db.update(E).set({ receipt }).where(eq(E.id, x.id)).run();
    }
    expect(await sistem()).toEqual(once);
    // Bugünün fişinde bölünen ödeme de tür ve kodla bulunur (iki ödemesinin kodu aynı yazılan fiş dışında)
    const ayniKodlu = new Set(client.db.select().from(P).where(eq(P.reference, 'AYNIKOD001')).all().map((p) => p.orderId));
    for (const x of kayitlar.filter((y) => !y.returnId && !ayniKodlu.has(y.orderId))) {
      const { kaynaklar: _, ...receipt } = x.receipt;
      client.db.update(E).set({ receipt }).where(eq(E.id, x.id)).run();
    }
    expect(await sayilar()).toEqual(onceSayi);
    for (const x of kayitlar) client.db.update(E).set({ receipt: x.receipt }).where(eq(E.id, x.id)).run();
  });

  it('işlem kodu listesinin işaretlediği tutar, kod sorulan türde beklenenden düşülenle aynı', async () => {
    const s = await ozet();
    const { islemKodlari } = await import('../server/services/islem-kodu');
    const liste = islemKodlari(client.db, gun2);
    for (const [ad, tur] of [['Card', 'kart'], ['M-Pesa', 'mpesa']] as const) {
      const isaretli = liste.filter((x) => x.methodName === ad && x.exchange && !x.refunded).reduce((a, x) => a + x.amount, 0);
      expect(isaretli, ad).toBe(s.payments.find((p) => p.methodId === ids[tur])!.oncekiGunden ?? 0);
      expect(isaretli, ad).toBeGreaterThan(0);
    }
  });

  it('panel gövdesinde alan yok, tutarlar satışın tamamı; kapanan günün Z özeti onu saklar', async () => {
    const { buildDayPayload } = await import('../server/sync/lafmaliyet');
    const s = await ozet();
    await h.ok('mudur', 'POST', '/cash/day/close', { countedCash: s.expectedCash });
    const govde = buildDayPayload(gun2) as unknown as { payments: { name: string; amount: number }[] };
    expect(JSON.stringify(govde)).not.toMatch(/oncekiGunden|ayniCekim|kaynaklar|exchange|degisim/i);
    expect(Object.fromEntries(govde.payments.map((p) => [p.name, p.amount]))).toMatchObject(Object.fromEntries(s.payments.map((p) => [p.name, p.amount / 100])));
    const gun = await h.ok<{ summary: ZSummary }>('patron', 'GET', `/cash/days/${gun2}`);
    expect(gun.summary.payments).toEqual(s.payments);
  });
});

describe('slipRows', () => {
  const ode = (methodId: string, amount: number, o: object = {}) => ({ methodId, name: methodId, zField: 'other', channel: null, count: 1, amount, tips: 0, ...o });
  const gun = (payments: object[], iadeler?: object[]) => ({ payments, ...(iadeler ? { oncekiGunIadeleri: { payments: iadeler } } : {}) }) as unknown as ZSummary;

  it('bugün satışı olmayan türün iadesi kendi satırında, beklenen eksi; nakit iade satır açmaz', () => {
    expect(slipRows(gun([ode('mpesa', 10_000)], [ode('kart', 20_000, { zField: 'card' }), ode('nakit', 5000, { zField: 'cash' })]), [])).toEqual([
      { methodId: 'mpesa', name: 'mpesa', expected: 10_000, tips: 0, count: 1 },
      { methodId: 'kart', name: 'kart', expected: -20_000, tips: 0, count: 0, iade: 20_000 },
    ]);
  });

  it('bölünen ödemenin parçaları sayıdan düşer, beklenen tutar aynı', () => {
    expect(slipRows(gun([ode('kart', 200_000, { count: 4, oncekiGunden: 50_000, oncekiGundenAdet: 1, ayniCekimAdet: 2 })], [ode('kart', 50_000)]), [])).toEqual([
      { methodId: 'kart', name: 'kart', expected: 150_000, tips: 0, count: 1, oncekiGunden: 50_000 },
    ]);
  });

  it('geçen ve geri verilen ayrı yazılır, bahşiş beklenende kalır; iadesiz günde satır eskisi gibi', () => {
    expect(slipRows(gun([ode('kart', 530_000, { count: 2, tips: 1000, oncekiGunden: 430_000, oncekiGundenAdet: 1 })], [ode('kart', 450_000)]), [])).toEqual([
      { methodId: 'kart', name: 'kart', expected: 81_000, tips: 1000, count: 1, oncekiGunden: 430_000, iade: 20_000 },
    ]);
    expect(slipRows(gun([ode('kart', 5000)]), [])).toEqual([{ methodId: 'kart', name: 'kart', expected: 5000, tips: 0, count: 1 }]);
  });
});

describe('gecenAsli', () => {
  it('kalanı geçerken yazılan ödemeye kadar izler; öbürlerinde null', () => {
    const p = [
      { id: 'A', note: 'degisim:7' },
      { id: 'B', note: `${REFUND_REWRITE}A` },
      { id: 'C', note: `${REFUND_REWRITE}B` },
      { id: 'D', note: null },
      { id: 'E', note: `${REFUND_REWRITE}D` },
      { id: 'F', note: `${REFUND_REWRITE}F` },
      { id: 'G', note: `${REFUND_REWRITE}yok` },
    ];
    expect(p.map((x) => gecenAsli(x, p))).toEqual(['A', 'A', 'A', null, null, null, null]);
  });
});
