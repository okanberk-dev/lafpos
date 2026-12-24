import { readFileSync } from 'node:fs';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { type DegisimDTO, degisimNo, type DegisimOnizleme, degisimPlani, type DegisimYolu } from '@shared/degisim';
import type { SubeProfili } from '@shared/profil';
import { addDays, businessDate } from '@shared/time';
import type { IadeSiparisDTO, IslemKoduSatiri, OrderDTO, ZSummary } from '@shared/types';
import { type Harness, PINS, startApp } from './harness';

/**
 * Tek akışta değişim (docs/kenya/iade-tasarim.md §9; server/services/degisim.ts, server/routes/degisim.ts): bir iade ile bir
 * yeni satış tek işlemde. Plan (geçen kısım kod isteyen türden, geri verilen nakitten), göç, kafe kapısı ve veritabanıyla
 * dizey: bugünün ve önceki günün fişi × pahalı, eşit, ucuz × nakit, M-Pesa, kart, karışık; her tür gerçekte el değiştiren
 * paraya iner. Beklenen nakit, vergi dökümü, stok, kör kasa, yinelenen istek, yanlış kodda geri alma, tek başına iptal
 * edilemeyen ödeme, Z toplamları, panel gövdesi ve "Denemeyi bitir"
 */

const KE_VERGI = { varsayilan: 'B', kodlar: [{ kod: 'B', oran: 16 }, { kod: 'C', oran: 0 }, { kod: 'A', oran: 0, muaf: true }] };
const MAGAZA = { v: 1, ulke: 'KE', isTuru: 'perakende', sektor: 'ev_yasam', paraBirimi: 'KES', yerel: 'en-KE', kesir: 0, dil: 'en', vergi: KE_VERGI, ozellikler: ['barkod', 'mobilpara', 'stok', 'iade'] } as const;
const KAFE_KE = { ...MAGAZA, isTuru: 'kafe', sektor: undefined } as const;
const src = (f: string) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');

describe('plan', () => {
  const nakit = (left: number): DegisimYolu => ({ methodId: 'n', name: 'Cash', kind: 'nakit', left, reference: null });
  const mpesa = (left: number): DegisimYolu => ({ methodId: 'm', name: 'M-Pesa', kind: 'mobil', left, reference: 'zorunlu' });
  const havale = (left: number): DegisimYolu => ({ methodId: 'h', name: 'Bank', kind: 'diger', left, reference: null });
  const ozet = (yollar: DegisimYolu[], iade: number, yeni: number) => {
    const p = degisimPlani(yollar, iade, yeni);
    return { gecen: p.gecen, fark: p.fark, yeter: p.yeter, yollar: p.yollar.map((y) => [y.methodId, y.gecen, y.geri]) };
  };

  it('şartnamenin örneği: 2.000 M-Pesa; yeni ürün 2.500 ya da 1.500', () => {
    expect(ozet([mpesa(2000)], 2000, 2500)).toEqual({ gecen: 2000, fark: 500, yeter: true, yollar: [['m', 2000, 0]] });
    expect(ozet([mpesa(2000)], 2000, 1500)).toEqual({ gecen: 1500, fark: -500, yeter: true, yollar: [['m', 1500, 500]] });
  });

  it('geçen kısım kod isteyen türden başlar, nakit en son; geri verilen önce nakit', () => {
    expect(ozet([nakit(1000), havale(500), mpesa(1500)], 3000, 1800).yollar).toEqual([
      ['m', 1500, 0],
      ['h', 300, 200],
      ['n', 0, 1000],
    ]);
    expect(ozet([nakit(1000), mpesa(1500)], 2500, 2500).yollar).toEqual([
      ['m', 1500, 0],
      ['n', 1000, 0],
    ]);
    // Kalanı iadeden büyük yollar (önceki günün fişinden bir kalem): geri verilen yine nakitten
    expect(ozet([nakit(5000), mpesa(5000)], 2000, 1500).yollar).toEqual([
      ['m', 1500, 0],
      ['n', 0, 500],
    ]);
    expect(ozet([mpesa(5000), nakit(300)], 2000, 1500).yollar).toEqual([
      ['m', 1500, 200],
      ['n', 0, 300],
    ]);
  });

  it('yolların kalanı iadeyi karşılamıyorsa söyler; numara biçimi', () => {
    expect(ozet([nakit(100)], 500, 200).yeter).toBe(false);
    expect(degisimNo(12)).toBe('X-000012');
  });
});

describe('göç (drizzle/0041_degisim.sql)', () => {
  it('yalnız ekleme: tek yeni tablo ve dizinleri', () => {
    const komutlar = src('drizzle/0041_degisim.sql').split('--> statement-breakpoint').map((s) => s.trim().split('\n')[0]!);
    expect(komutlar.filter((k) => k.startsWith('CREATE TABLE'))).toEqual(['CREATE TABLE `exchanges` (']);
    for (const k of komutlar) expect(k).toMatch(/^CREATE (TABLE|INDEX|UNIQUE INDEX) /);
  });
});

let h: Harness;
let client: typeof import('../server/db/client');
const fetchSpy = vi.spyOn(globalThis, 'fetch');
beforeAll(async () => {
  h = await startApp();
  client = await import('../server/db/client');
}, 60_000);
afterAll(() => {
  vi.restoreAllMocks();
  h?.cleanup();
});

const FIYAT = { eski: 200_000, pahali: 250_000, esit: 200_000, ucuz: 150_000 } as const;
type Yeni = 'pahali' | 'esit' | 'ucuz';
type Odeme = 'nakit' | 'mpesa' | 'kart' | 'karisik';
const YENILER: Yeni[] = ['pahali', 'esit', 'ucuz'];
const ODEMELER: Odeme[] = ['nakit', 'mpesa', 'kart', 'karisik'];

const ids = { eski: '', pahali: '', esit: '', ucuz: '', nakit: '', kart: '', mpesa: '', gun1: '', gun2: '' };
let sayac = 0;
const kod = (on: string) => `${on}${String(++sayac).padStart(10 - on.length, '0')}`;

const db = () => client.db;
const say = () => db().select().from(client.schema.exchanges).all().length;

async function profiliKur(p: unknown) {
  const { profilHaber } = await import('../server/sync/panel-profil');
  expect(['uygulandi', 'ayni']).toContain(profilHaber(p as SubeProfili));
  for (const [who, pin] of Object.entries(PINS)) await h.login(who, pin);
}
async function sepet(kalemler: [string, number][]) {
  const o = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah' });
  return h.ok<OrderDTO>('kasa', 'POST', `/orders/${o.id}/items`, { items: kalemler.map(([productId, qty]) => ({ productId, qty })) });
}
async function odenmis(kalemler: [string, number][], odeme: Odeme) {
  const o = await sepet(kalemler);
  const al = (methodId: string, amount: number, reference?: string) => h.ok('kasa', 'POST', `/orders/${o.id}/payments`, { methodId, amount, reference });
  if (odeme === 'nakit') await al(ids.nakit, o.total);
  if (odeme === 'mpesa') await al(ids.mpesa, o.total, kod('MP'));
  if (odeme === 'kart') await al(ids.kart, o.total, kod('KA'));
  if (odeme === 'karisik') {
    await al(ids.nakit, 50_000);
    await al(ids.mpesa, o.total - 50_000, kod('MP'));
  }
  return h.ok<OrderDTO>('patron', 'GET', `/orders/${o.id}`);
}
const xOzet = async () => (await h.ok<{ summary: ZSummary }>('mudur', 'GET', '/cash/day')).summary;
/** Tür başına günün gerçek hareketi: alınan ödemeler eksi önceki gün iadeleri */
async function hareket() {
  const s = await xOzet();
  const t = (id: string) => (s.payments.find((p) => p.methodId === id)?.amount ?? 0) - (s.oncekiGunIadeleri?.payments.find((p) => p.methodId === id)?.amount ?? 0);
  return { nakit: t(ids.nakit), mpesa: t(ids.mpesa), kart: t(ids.kart), beklenen: s.expectedCash, net: s.netSales - (s.oncekiGunIadeleri?.total ?? 0) };
}
const bakiye = (id: string) => db().select().from(client.schema.stockBalances).all().find((b) => b.productId === id)?.qty ?? 0;
const satirlari = (o: OrderDTO, restock = true) => o.items.filter((i) => !i.voided).map((i) => ({ itemId: i.id, qty: 1, restock }));

type Istek = Record<string, unknown> & { payments: { methodId: string; amount: number; given?: number; reference?: string }[]; refunds: { methodId: string; amount: number; reference?: string }[] };
/** Ekranın yaptığı: ön izleme, plan, istek */
async function istekKur(eski: OrderDTO, yeni: OrderDTO, over: { restock?: boolean; reason?: string } = {}): Promise<Istek> {
  const reason = over.reason ?? 'beden';
  const returnLines = satirlari(eski, over.restock ?? true);
  const on = await h.ok<DegisimOnizleme>('kasa', 'POST', '/exchanges/preview', { orderId: eski.id, returnLines, reason });
  const plan = degisimPlani(on.ways, on.returnTotal, yeni.total);
  return {
    requestId: kod('istek-'),
    orderId: eski.id,
    returnLines,
    reason,
    saleId: yeni.id,
    expectReturn: on.returnTotal,
    expectNew: yeni.total,
    payments: plan.fark > 0 ? [{ methodId: ids.mpesa, amount: plan.fark, reference: kod('MP') }] : [],
    refunds: plan.yollar.filter((y) => y.geri > 0).map((y) => ({ methodId: y.methodId, amount: y.geri, ...(y.reference ? { reference: kod('IA') } : {}) })),
    approverPin: PINS.mudur,
  };
}
const yap = (istek: Istek, kim = 'kasa') => h.ok<DegisimDTO>(kim, 'POST', '/exchanges', istek);
const dene = (istek: Istek, kim = 'kasa') => h.call<{ code: string }>(kim, 'POST', '/exchanges', istek);
/** Kitapların tamamı: reddedilen istek hiçbirini değiştirmez */
const kitaplar = () => {
  const S = client.schema;
  return JSON.stringify([S.orders, S.orderItems, S.payments, S.paymentReferenceKinds, S.returns, S.returnItems, S.returnPayments, S.exchanges, S.stockMoves, S.stockBalances, S.auditLog, S.customerLedger].map((x): unknown[] => db().select().from(x).all()).concat([db().select().from(S.syncState).all().filter((s) => s.key.endsWith('.no'))]));
};

describe('kafe kasası', () => {
  it('her uç 403 profil_kapali; tablo boş', async () => {
    for (const p of [null, KAFE_KE]) {
      if (p) await profiliKur(p);
      for (const [m, yol, govde] of [
        ['GET', '/exchanges/receipt/x', undefined],
        ['GET', '/exchanges/sale/x', undefined],
        ['POST', '/exchanges/preview', {}],
        ['POST', '/exchanges', {}],
      ] as const) {
        const r = await h.call<{ code: string }>('patron', m, yol, govde);
        expect([m, yol, r.status, r.json.code]).toEqual([m, yol, 403, 'profil_kapali']);
      }
    }
    expect(say()).toBe(0);
  });
});

describe('mağaza kasasında değişim', () => {
  const dunku = new Map<string, OrderDTO>();
  const ek = { sinir: {} as OrderDTO, hijyen: {} as OrderDTO, kod: {} as OrderDTO, coklu: {} as OrderDTO, hasarli: {} as OrderDTO, liste: {} as OrderDTO, belge: {} as OrderDTO, duz: {} as OrderDTO };

  beforeAll(async () => {
    await profiliKur(MAGAZA);
    const categoryId = db().select().from(client.schema.categories).all().find((c) => !c.extSource)!.id;
    const urun = async (name: string, price: number, over: Record<string, unknown> = {}) => (await h.ok<{ id: string }>('patron', 'POST', '/admin/products', { categoryId, kdvRate: 16, name, price, ...over })).id;
    ids.eski = await urun('Gömlek M', FIYAT.eski);
    ids.pahali = await urun('Ceket', FIYAT.pahali);
    ids.esit = await urun('Gömlek L', FIYAT.esit);
    ids.ucuz = await urun('Defter seti', FIYAT.ucuz, { kdvRate: 0, taxCode: 'C' });
    ids.kart = (await h.ok<{ id: string }>('patron', 'POST', '/admin/payment-methods', { name: 'Card', kind: 'kart', zField: 'card', reference: 'zorunlu' })).id;
    ids.mpesa = (await h.ok<{ id: string }>('patron', 'POST', '/admin/payment-methods', { name: 'M-Pesa', kind: 'mobil', zField: 'other', reference: 'zorunlu' })).id;
    ids.nakit = h.boot.paymentMethods.find((m) => m.kind === 'nakit')!.id;
    ids.gun1 = (await h.ok<{ id: string }>('kasa', 'POST', '/cash/day/open', { openingCash: 0 })).id;
    for (const y of YENILER) for (const o of ODEMELER) dunku.set(`${y}-${o}`, await odenmis([[ids.eski, 1]], o));
    ek.sinir = await odenmis([[ids.eski, 1]], 'nakit');
    ek.hijyen = await odenmis([[ids.eski, 1]], 'nakit');
    ek.kod = await odenmis([[ids.eski, 1]], 'mpesa');
    ek.hasarli = await odenmis([[ids.eski, 1]], 'nakit');
    ek.liste = await odenmis([[ids.eski, 1]], 'mpesa');
    ek.belge = await odenmis([[ids.eski, 1]], 'nakit');
    ek.duz = await odenmis([[ids.eski, 1]], 'nakit');
    // Aynı türle iki ödeme: her kısım kendi koduyla geçer
    const o = await sepet([[ids.eski, 1]]);
    await h.ok('kasa', 'POST', `/orders/${o.id}/payments`, { methodId: ids.mpesa, amount: 120_000, reference: 'COKLU00001' });
    await h.ok('kasa', 'POST', `/orders/${o.id}/payments`, { methodId: ids.mpesa, amount: 80_000, reference: 'COKLU00002' });
    ek.coklu = await h.ok<OrderDTO>('patron', 'GET', `/orders/${o.id}`);
    const x = await xOzet();
    await h.ok('mudur', 'POST', '/cash/day/close', { countedCash: x.expectedCash });
    await new Promise((r) => setTimeout(r, 200));
    const D = client.schema.businessDays;
    db().update(D).set({ date: addDays(businessDate(Date.now()), -1) }).where(eq(D.id, ids.gun1)).run();
    ids.gun2 = (await h.ok<{ id: string }>('kasa', 'POST', '/cash/day/open', { openingCash: x.expectedCash })).id;
    fetchSpy.mockClear();
  }, 120_000);

  it('değişimi olmayan günde gün raporunda ve panel gövdesinde değişim alanı yok', async () => {
    const { buildDayPayload } = await import('../server/sync/lafmaliyet');
    for (const id of [ids.gun1, ids.gun2]) {
      expect((await h.ok<{ day: Record<string, unknown> }>('patron', 'GET', `/cash/days/${id}`)).day).not.toHaveProperty('exchanges');
      expect(JSON.stringify(buildDayPayload(id))).not.toMatch(/exchange|degisim/i);
    }
  });

  for (const gun of ['bugün', 'önceki gün'] as const) {
    for (const yeniTur of YENILER) {
      for (const odeme of ODEMELER) {
        it(`${gun}ün fişi, ${odeme}; yeni ürün ${yeniTur}: her tür gerçekte el değiştiren paraya iner`, async () => {
          const eski = gun === 'bugün' ? await odenmis([[ids.eski, 1]], odeme) : dunku.get(`${yeniTur}-${odeme}`)!;
          const yeni = await sepet([[ids[yeniTur], 1]]);
          const once = await hareket();
          const stok = [bakiye(ids.eski), bakiye(ids[yeniTur])];
          const istek = await istekKur(eski, yeni);
          const d = await yap(istek);
          const sonra = await hareket();
          const fark = FIYAT[yeniTur] - FIYAT.eski;
          // Fark M-Pesa ile alınır; geri verilen, fişte nakit varsa nakit, yoksa fişin türüyle
          const geriTuru = odeme === 'mpesa' ? 'mpesa' : odeme === 'kart' ? 'kart' : 'nakit';
          const bekle = { nakit: 0, mpesa: 0, kart: 0 };
          if (fark > 0) bekle.mpesa = fark;
          if (fark < 0) bekle[geriTuru] = fark;
          expect({ nakit: sonra.nakit - once.nakit, mpesa: sonra.mpesa - once.mpesa, kart: sonra.kart - once.kart }).toEqual(bekle);
          expect(sonra.beklenen - once.beklenen).toBe(bekle.nakit);
          expect(sonra.net - once.net).toBe(fark);

          expect(d).toMatchObject({ returnTotal: FIYAT.eski, newTotal: FIYAT[yeniTur], carried: Math.min(FIYAT.eski, FIYAT[yeniTur]), difference: fark, orderNo: eski.no, saleNo: yeni.no });
          expect(d.returnNo === null).toBe(gun === 'bugün');
          expect(d.refunds.reduce((a, r) => a + r.amount, 0)).toBe(Math.max(0, -fark));
          expect(d.payments.reduce((a, r) => a + r.amount, 0)).toBe(Math.max(0, fark));

          // Vergi: iade edilen satır B (%16), ucuz yeni ürün C (sıfır oranlı)
          expect(d.returnedKdv).toEqual([{ rate: 16, code: 'B', gross: 200_000, base: 172_414, kdv: 27_586 }]);
          expect(d.soldKdv.map((k) => [k.code, k.gross])).toEqual([[yeniTur === 'ucuz' ? 'C' : 'B', FIYAT[yeniTur]]]);

          // Stok: iade edilen geri gelir, yeni ürün düşer
          expect([bakiye(ids.eski), bakiye(ids[yeniTur])]).toEqual([stok[0]! + 1, stok[1]! - 1]);

          // Yeni satış kapanır; geçen ödeme asıl ödemenin koduyla, notunda değişim numarası
          const s = await h.ok<OrderDTO>('patron', 'GET', `/orders/${yeni.id}`);
          expect([s.status, s.paid]).toEqual(['kapali', FIYAT[yeniTur]]);
          const gecen = s.payments.filter((p) => p.note === `degisim:${d.no}`);
          expect(gecen.reduce((a, p) => a + p.amount, 0)).toBe(d.carried);
          for (const p of gecen) {
            const asil = eski.payments.find((x) => x.methodId === p.methodId)!;
            expect(p.reference ?? null).toBe(asil.reference ?? null);
          }
        });
      }
    }
  }

  it('gün raporu sayar; X ve Z toplamları tutar; panel gövdesinde yeni alan yok', async () => {
    const { buildDayPayload } = await import('../server/sync/lafmaliyet');
    const r = await h.ok<{ day: { exchanges?: number }; summary: ZSummary }>('mudur', 'GET', '/cash/day');
    expect(r.day.exchanges).toBe(24);
    expect(r.summary.payments.reduce((a, p) => a + p.amount, 0)).toBe(r.summary.netSales);
    expect(r.summary.oncekiGunIadeleri).toMatchObject({ count: 12, total: 12 * FIYAT.eski });
    expect(JSON.stringify(r.summary)).not.toMatch(/exchange|degisim/i);
    expect(JSON.stringify(buildDayPayload(ids.gun2))).not.toMatch(/exchange|degisim/i);
    // Kör kasiyer: gün özeti yine yok
    expect((await h.ok<{ summary: unknown; blind: boolean }>('kasa', 'GET', '/cash/day'))).toMatchObject({ summary: null, blind: true });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('kör kasada fişin dökümü: bugünün fişi açılır, yalnız o fişin yolları', async () => {
    const eski = await odenmis([[ids.eski, 1]], 'nakit');
    const d = await h.ok<IadeSiparisDTO>('kasa', 'GET', `/exchanges/receipt/${eski.id}`);
    expect(d.bugun).toBe(true);
    expect(d.lines.map((l) => [l.productId, l.qty, l.blocked])).toEqual([[ids.eski, 1, null]]);
    const dun = await h.ok<IadeSiparisDTO>('kasa', 'GET', `/exchanges/receipt/${ek.sinir.id}`);
    expect(dun).not.toHaveProperty('bugun');
    expect((await h.call('garson', 'GET', `/exchanges/receipt/${eski.id}`)).status).toBe(403);
  });

  it('yetkili onayı gerekir; onaysız istek hiçbir şey yazmaz', async () => {
    for (const eski of [await odenmis([[ids.eski, 1]], 'nakit'), ek.sinir]) {
      const istek = await istekKur(eski, await sepet([[ids.esit, 1]]));
      const once = kitaplar();
      const r = await dene({ ...istek, approverPin: null });
      expect([r.status, r.json.code]).toEqual([403, 'approval_required']);
      expect(kitaplar()).toBe(once);
    }
  });

  it('aynı istek yinelenirse ilk sonuç döner; aynı kimlikle başka satış reddedilir', async () => {
    const istek = await istekKur(await odenmis([[ids.eski, 1]], 'nakit'), await sepet([[ids.pahali, 1]]));
    const ilk = await yap(istek);
    const once = kitaplar();
    expect(await yap(istek)).toEqual(ilk);
    expect(await yap({ ...istek, approverPin: null })).toEqual(ilk);
    const baska = await dene({ ...istek, saleId: ek.sinir.id });
    expect([baska.status, baska.json.code]).toEqual([409, 'request_reused']);
    expect(kitaplar()).toBe(once);
  });

  it('aynı kimlik başka ödeme ya da geri ödemeyle gelirse ilk sonuç dönmez: 409, nasıl yazıldığını söyler', async () => {
    type Ret = { code: string; error: string; anahtar?: string; degerler?: { no?: string } };
    const reddedilir = async (istek: Istek, ilk: DegisimDTO, soz: RegExp) => {
      const once = kitaplar();
      const r = await h.call<Ret>('kasa', 'POST', '/exchanges', istek);
      expect([r.status, r.json.code, r.json.anahtar, r.json.degerler?.no]).toEqual([409, 'request_reused', 'hata.request_reused.degisim', degisimNo(ilk.no)]);
      expect(r.json.error).toMatch(soz);
      expect(kitaplar()).toBe(once);
    };
    const pahali = await istekKur(await odenmis([[ids.eski, 1]], 'nakit'), await sepet([[ids.pahali, 1]]));
    const nakitle: Istek = { ...pahali, payments: [{ methodId: ids.nakit, amount: 50_000, given: 100_000 }] };
    const ilk = await yap(nakitle);
    // Kod sormayan türde gelen kod yok sayılır: aynı istek aynı sonucu verir
    expect(await yap(nakitle)).toEqual(ilk);
    await reddedilir(pahali, ilk, /500.* alındı/);
    await reddedilir({ ...nakitle, payments: [{ methodId: ids.nakit, amount: 30_000 }, { methodId: ids.nakit, amount: 20_000 }] }, ilk, /500.* alındı/);
    await reddedilir({ ...nakitle, expectNew: nakitle.expectNew as number + 100 }, ilk, /500.* alındı/);

    const kodlu = await istekKur(await odenmis([[ids.eski, 1]], 'nakit'), await sepet([[ids.pahali, 1]]));
    const ikinci = await yap(kodlu);
    await reddedilir({ ...kodlu, payments: [{ ...kodlu.payments[0]!, reference: kod('MP') }] }, ikinci, /M-Pesa.*500.* alındı/);
    // Kodun yazılışı (boşluk, küçük harf) fark sayılmaz
    expect(await yap({ ...kodlu, payments: [{ ...kodlu.payments[0]!, reference: ` ${kodlu.payments[0]!.reference!.toLowerCase()} ` }] })).toEqual(ikinci);

    const ucuz = await istekKur(await odenmis([[ids.eski, 1]], 'mpesa'), await sepet([[ids.ucuz, 1]]));
    const ucuncu = await yap(ucuz);
    expect(await yap(ucuz)).toEqual(ucuncu);
    await reddedilir({ ...ucuz, refunds: [{ methodId: ids.nakit, amount: 50_000 }] }, ucuncu, /M-Pesa.*500.* geri verildi/);
    expect(ucuncu).not.toHaveProperty('istek');
  });

  it('yanlış ya da eksik kodda her şey geri alınır', async () => {
    const kullanilmis = (await odenmis([[ids.ucuz, 1]], 'mpesa')).payments[0]!.reference!;
    const bugunku = await odenmis([[ids.eski, 1]], 'mpesa');
    for (const eski of [bugunku, ek.kod]) {
      const yeni = await sepet([[ids.pahali, 1]]);
      const istek = await istekKur(eski, yeni);
      const once = kitaplar();
      for (const [reference, status, code] of [
        [undefined, 400, 'reference_required'],
        ['MP 1', 400, 'reference_format'],
        [kullanilmis, 409, 'reference_taken'],
      ] as const) {
        const r = await dene({ ...istek, payments: [{ ...istek.payments[0]!, reference }] });
        expect([reference, r.status, r.json.code]).toEqual([reference, status, code]);
        expect(kitaplar()).toBe(once);
      }
      await h.ok('kasa', 'POST', `/orders/${yeni.id}/cancel`, { reason: 'Test', approverPin: PINS.mudur });
    }
    // Önceki günün fişinde geri verilen kısım kod ister; geçen kısım istemez
    const ucuz = await istekKur(ek.kod, await sepet([[ids.ucuz, 1]]));
    const once = kitaplar();
    const kodsuz = await dene({ ...ucuz, refunds: ucuz.refunds.map((r) => ({ ...r, reference: undefined })) });
    expect([kodsuz.status, kodsuz.json.code]).toEqual([400, 'reference_required']);
    expect(kitaplar()).toBe(once);
    const d = await yap(ucuz);
    expect(d.refunds).toEqual([{ name: 'M-Pesa', kind: 'mobil', amount: 50_000, reference: ucuz.refunds[0]!.reference }]);
  });

  it('tutar değişmişse, ödeme farkı tutmuyorsa ya da satış uygun değilse yazılmaz', async () => {
    const eski = await odenmis([[ids.eski, 1]], 'nakit');
    const yeni = await sepet([[ids.pahali, 1]]);
    const istek = await istekKur(eski, yeni);
    const kapali = await odenmis([[ids.ucuz, 1]], 'nakit');
    const bos = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah' });
    const yarim = await sepet([[ids.pahali, 1]]);
    await h.ok('kasa', 'POST', `/orders/${yarim.id}/payments`, { methodId: ids.nakit, amount: 1000 });
    const once = kitaplar();
    const p = istek.payments[0]!;
    for (const [ad, over, code] of [
      ['iade tutarı', { expectReturn: 100_000 }, 'exchange_changed'],
      ['yeni tutar', { expectNew: 100_000 }, 'exchange_changed'],
      ['eksik ödeme', { payments: [] }, 'exchange_changed'],
      ['fazla ödeme', { payments: [{ ...p, amount: p.amount + 100 }] }, 'exchange_changed'],
      ['yersiz geri ödeme', { refunds: [{ methodId: ids.nakit, amount: 100 }] }, 'exchange_changed'],
      ['kapanmış satış', { saleId: kapali.id }, 'exchange_sale'],
      ['kendi satışı', { saleId: eski.id }, 'exchange_sale'],
      ['ödemesi başlamış satış', { saleId: yarim.id }, 'exchange_sale'],
      ['boş satış', { saleId: bos.id }, 'exchange_empty'],
      ['açıklamasız diğer', { reason: 'diger' }, 'note_required'],
      ['fazla adet', { returnLines: [{ itemId: eski.items[0]!.id, qty: 2 }] }, 'iade_adet'],
    ] as const) {
      const r = await dene({ ...istek, ...over } as Istek);
      expect([ad, r.json.code]).toEqual([ad, code]);
      expect(kitaplar(), ad).toBe(once);
    }
    // Bekletilen satışta önce satışa devam edilir
    await h.ok('kasa', 'POST', `/orders/${yeni.id}/beklet`, {});
    expect((await dene(istek)).json.code).toBe('bekleyen_satis');
  });

  it('hasarlı iade stoğa dönmez; hijyen ürünü iki günde de yalnız kusurlu ve hasarlı', async () => {
    const bugunku = await odenmis([[ids.eski, 1]], 'nakit');
    for (const eski of [bugunku, ek.hasarli]) {
      const yeni = await sepet([[ids.esit, 1]]);
      const once = bakiye(ids.eski);
      const d = await yap(await istekKur(eski, yeni, { restock: false, reason: 'kusurlu' }));
      expect(d.returned.map((l) => l.restock)).toEqual([false]);
      expect(bakiye(ids.eski)).toBe(once);
    }
    await h.ok('patron', 'PUT', `/iade/hijyen/${ids.eski}`, { noReturn: true });
    try {
      for (const eski of [await odenmis([[ids.eski, 1]], 'nakit'), ek.hijyen]) {
        const r = await h.call<{ code: string }>('kasa', 'POST', '/exchanges/preview', { orderId: eski.id, returnLines: satirlari(eski), reason: 'beden' });
        expect([r.status, r.json.code]).toEqual([422, 'iade_hijyen']);
        await yap(await istekKur(eski, await sepet([[ids.esit, 1]]), { restock: false, reason: 'kusurlu' }));
      }
    } finally {
      await h.ok('patron', 'PUT', `/iade/hijyen/${ids.eski}`, { noReturn: false });
    }
  });

  it('aynı türle iki ödemede her kısım kendi koduyla geçer; tür sonradan kapatılsa da', async () => {
    const yeni = await sepet([[ids.ucuz, 1]]);
    const istek = await istekKur(ek.coklu, yeni);
    const M = client.schema.paymentMethods;
    db().update(M).set({ active: false }).where(eq(M.id, ids.mpesa)).run();
    try {
      const d = await yap(istek);
      const s = await h.ok<OrderDTO>('patron', 'GET', `/orders/${yeni.id}`);
      expect(s.payments.map((p) => [p.reference, p.amount, p.note])).toEqual([
        ['COKLU00001', 120_000, `degisim:${d.no}`],
        ['COKLU00002', 30_000, `degisim:${d.no}`],
      ]);
    } finally {
      db().update(M).set({ active: true }).where(eq(M.id, ids.mpesa)).run();
    }
  });

  it('açık hesaba yazılmış fişte müşterinin borcu yalnız fark kadar azalır; yeni satış aynı müşterinin hesabında', async () => {
    const musteri = await h.ok<{ id: string }>('kasa', 'POST', '/customers', { name: 'Örnek Müşteri' });
    const cari = h.boot.paymentMethods.find((m) => m.kind === 'cari')!;
    const eski = await sepet([[ids.eski, 1]]);
    await h.ok('mudur', 'POST', `/orders/${eski.id}/payments`, { methodId: cari.id, amount: eski.total, customerId: musteri.id });
    const borc = () => db().select().from(client.schema.customers).where(eq(client.schema.customers.id, musteri.id)).get()!.balance;
    expect(borc()).toBe(FIYAT.eski);
    const yeni = await sepet([[ids.ucuz, 1]]);
    const once = await hareket();
    const d = await yap(await istekKur(await h.ok<OrderDTO>('patron', 'GET', `/orders/${eski.id}`), yeni));
    expect([d.carried, d.difference, borc()]).toEqual([FIYAT.ucuz, FIYAT.ucuz - FIYAT.eski, FIYAT.ucuz]);
    expect((await hareket()).beklenen).toBe(once.beklenen);
    const gecen = db().select().from(client.schema.payments).where(eq(client.schema.payments.orderId, yeni.id)).all();
    expect(gecen.map((p) => [p.methodId, p.amount, p.customerId])).toEqual([[cari.id, FIYAT.ucuz, musteri.id]]);
  });

  it('sınırı sonradan düşürülen müşterinin değişimi: geçen borç sınıra takılmaz, açık hesaba yazılan fark takılır', async () => {
    const C = client.schema.customers;
    const musteri = await h.ok<{ id: string }>('kasa', 'POST', '/customers', { name: 'Örnek Sınırlı' });
    const cari = h.boot.paymentMethods.find((m) => m.kind === 'cari')!;
    const hesaba = async (kalemler: [string, number][]) => {
      const o = await sepet(kalemler);
      await h.ok('mudur', 'POST', `/orders/${o.id}/payments`, { methodId: cari.id, amount: o.total, customerId: musteri.id });
      return h.ok<OrderDTO>('patron', 'GET', `/orders/${o.id}`);
    };
    const borc = () => db().select().from(C).where(eq(C.id, musteri.id)).get()!.balance;
    const ikili = await hesaba([[ids.eski, 1], [ids.ucuz, 1]]);
    const eski = await hesaba([[ids.eski, 1]]);
    const toplam = borc();
    db().update(C).set({ creditLimit: 120_000 }).where(eq(C.id, musteri.id)).run();
    // Eşit değişim: borç aynı yerde biter
    await yap(await istekKur(eski, await sepet([[ids.esit, 1]])));
    expect(borc()).toBe(toplam);
    // İki kalemli fişin bir kalemi: fişte kalanın borcu da yeniden sorulmaz
    const returnLines = [{ itemId: ikili.items.find((i) => i.productId === ids.eski)!.id, qty: 1, restock: true }];
    const yeni = await sepet([[ids.pahali, 1]]);
    await h.ok('kasa', 'PATCH', `/orders/${yeni.id}`, { customerId: musteri.id });
    const istek: Istek = { ...(await istekKur(ikili, yeni)), returnLines, expectReturn: FIYAT.eski, refunds: [], payments: [{ methodId: cari.id, amount: FIYAT.pahali - FIYAT.eski }] };
    const kitap = kitaplar();
    expect((await dene(istek)).json.code).toBe('credit_limit');
    expect(kitaplar()).toBe(kitap);
    await yap({ ...istek, payments: [{ methodId: ids.nakit, amount: FIYAT.pahali - FIYAT.eski }] });
    expect(borc()).toBe(toplam);
    // Olağan kalem iadesi de sınıra takılmaz: borç yalnız azalır
    await h.ok('mudur', 'POST', `/orders/${yeni.id}/refund-items`, { items: [{ itemId: (await h.ok<OrderDTO>('patron', 'GET', `/orders/${yeni.id}`)).items[0]!.id, qty: 1 }], reason: 'Test' });
    expect(borc()).toBe(toplam - FIYAT.eski);
  });

  it('gün sonunun işlem listesinde önceki günden geçen ödeme işaretli; bugün alınan ödemenin geçen kısmı değil', async () => {
    const liste = async () => (await h.ok<{ rows: IslemKoduSatiri[] }>('mudur', 'GET', `/cash/days/${ids.gun2}/islem-kodlari`)).rows;
    const kodlu = (rows: IslemKoduSatiri[], reference: string) => rows.filter((r) => r.reference === reference).map((r) => [r.amount, r.refunded, r.exchange ?? false]);
    // Değişimi olmayan günde alan hiç yok
    const oncekiGun = (await h.ok<{ rows: IslemKoduSatiri[] }>('mudur', 'GET', `/cash/days/${ids.gun1}/islem-kodlari`)).rows;
    expect(oncekiGun.length).toBeGreaterThan(0);
    for (const r of oncekiGun) expect(r).not.toHaveProperty('exchange');

    // Önceki gün M-Pesa: ekstrede bugün yok, işaretli. Farkın bugünkü ödemesi işaretsiz
    const yeni = await sepet([[ids.pahali, 1]]);
    const istek = await istekKur(ek.liste, yeni);
    await yap(istek);
    const eskiKod = ek.liste.payments[0]!.reference!;
    expect(kodlu(await liste(), eskiKod)).toEqual([[FIYAT.eski, false, true]]);
    expect(kodlu(await liste(), istek.payments[0]!.reference!)).toEqual([[50_000, false, false]]);
    const csv = (await h.call<string>('mudur', 'GET', `/cash/days/${ids.gun2}/islem-kodlari.csv`)).json;
    expect(csv.split(/\r?\n/).find((l) => l.includes(eskiKod))).toMatch(/From an exchange/);
    expect(csv.split(/\r?\n/).find((l) => l.includes(istek.payments[0]!.reference!))).not.toMatch(/exchange/);

    // Aynı satış bugün yeniden değiştirilir: önceki günden gelen para yine bugünün ekstresinde değil, bugünkü fark öyle
    const s = await h.ok<OrderDTO>('patron', 'GET', `/orders/${yeni.id}`);
    await yap(await istekKur(s, await sepet([[ids.pahali, 1]])));
    expect(kodlu(await liste(), eskiKod)).toEqual([[FIYAT.eski, true, true], [FIYAT.eski, false, true]]);
    expect(kodlu(await liste(), istek.payments[0]!.reference!)).toEqual([[50_000, true, false], [50_000, false, false]]);

    // Bugünün fişi: para bugünün ekstresinde; eski satır iptal, geçen satır olağan
    const bugunku = await odenmis([[ids.eski, 1]], 'mpesa');
    await yap(await istekKur(bugunku, await sepet([[ids.esit, 1]])));
    expect(kodlu(await liste(), bugunku.payments[0]!.reference!)).toEqual([[FIYAT.eski, true, false], [FIYAT.eski, false, false]]);
  });

  it('değişimin iade belgesi bugünün iadelerinde değişimiyle gelir; olağan iadede alan yok', async () => {
    type Satir = { no: number; exchange?: { no: number; saleId: string } };
    const yeni = await sepet([[ids.esit, 1]]);
    const d = await yap(await istekKur(ek.belge, yeni));
    const olagan = await h.ok<Satir>('kasa', 'POST', '/iade', { orderId: ek.duz.id, lines: satirlari(ek.duz), reason: 'beden', payments: [{ methodId: ids.nakit, amount: ek.duz.total }], approverPin: PINS.mudur });
    const rows = (await h.ok<{ rows: Satir[] }>('kasa', 'GET', '/iade/bugun')).rows;
    expect(rows.find((r) => r.no === d.returnNo)!.exchange).toEqual({ no: d.no, saleId: yeni.id });
    expect(olagan).not.toHaveProperty('exchange');
    expect(rows.find((r) => r.no === olagan.no)).not.toHaveProperty('exchange');
  });

  it('geçen ödeme tek başına iptal edilmez (kalem iadesinden sonra da); farkın ödemesi ve satışın bütünü edilir', async () => {
    const yeni = await sepet([
      [ids.pahali, 1],
      [ids.ucuz, 1],
    ]);
    const d = await yap(await istekKur(await odenmis([[ids.eski, 1]], 'mpesa'), yeni));
    const oku = async () => (await h.ok<OrderDTO>('patron', 'GET', `/orders/${yeni.id}`)).payments.filter((p) => !p.refundedAt);
    const iptal = (id: string) => h.call<{ code: string; error: string }>('mudur', 'POST', `/orders/${yeni.id}/payments/${id}/refund`, { reason: 'Test' });
    const gecen = (await oku()).find((p) => p.note === `degisim:${d.no}`)!;
    const r = await iptal(gecen.id);
    expect([r.status, r.json.code]).toEqual([409, 'exchange_payment']);
    // Yeni satıştan bir kalem iade edilir: kalan yeniden yazılır, koruma sürer
    const s = await h.ok<OrderDTO>('patron', 'GET', `/orders/${yeni.id}`);
    await h.ok('mudur', 'POST', `/orders/${yeni.id}/refund-items`, { items: [{ itemId: s.items.find((i) => i.productId === ids.ucuz)!.id, qty: 1 }], reason: 'Test' });
    const kalan = await oku();
    expect(kalan.reduce((a, p) => a + p.amount, 0)).toBe(FIYAT.pahali);
    const yeniden = kalan.find((p) => p.amount === FIYAT.eski)!;
    expect((await iptal(yeniden.id)).json.code).toBe('exchange_payment');
    // Satışın iptali her satıştaki gibi
    await h.ok('mudur', 'POST', `/orders/${yeni.id}/cancel-closed`, { reason: 'Test' });
    expect((await h.ok<OrderDTO>('patron', 'GET', `/orders/${yeni.id}`)).status).toBe('iptal');
    // Farkın olağan ödemesi tek başına iptal edilir
    const y2 = await sepet([[ids.pahali, 1]]);
    await yap(await istekKur(await odenmis([[ids.eski, 1]], 'nakit'), y2));
    const farkOdemesi = (await h.ok<OrderDTO>('patron', 'GET', `/orders/${y2.id}`)).payments.find((p) => p.methodId === ids.mpesa)!;
    expect((await h.call('mudur', 'POST', `/orders/${y2.id}/payments/${farkOdemesi.id}/refund`, { reason: 'Test' })).status).toBe(200);
    await h.ok('kasa', 'POST', `/orders/${y2.id}/payments`, { methodId: ids.nakit, amount: farkOdemesi.amount });
  });

  it('farkın ödemesi iptal edilen ya da yeniden açılan değişim satışı bütünüyle iptal edilir; başka ödemesi varken edilmez', async () => {
    const iptalEt = (id: string, over: Record<string, unknown> = {}, kim = 'mudur') => h.call<{ code: string }>(kim, 'POST', `/orders/${id}/cancel`, { reason: 'Test', ...over });
    const canli = async (id: string) => (await h.ok<OrderDTO>('patron', 'GET', `/orders/${id}`)).payments.filter((p) => !p.refundedAt);
    for (const odeme of ['nakit', 'mpesa'] as const) {
      const eski = await odenmis([[ids.eski, 1]], odeme);
      const yeni = await sepet([[ids.pahali, 1]]);
      const once = await hareket();
      const stok = bakiye(ids.pahali);
      const d = await yap(await istekKur(eski, yeni));
      // Yeniden açılan satışta farkın olağan ödemesi durdukça her satıştaki gibi önce o iptal edilir
      if (odeme === 'mpesa') {
        await h.ok('mudur', 'POST', `/orders/${yeni.id}/reopen`, { reason: 'Test' });
        const r = await iptalEt(yeni.id);
        expect([r.status, r.json.code]).toEqual([409, 'has_payments']);
      }
      const fark = (await canli(yeni.id)).find((p) => p.note !== `degisim:${d.no}`)!;
      await h.ok('mudur', 'POST', `/orders/${yeni.id}/payments/${fark.id}/refund`, { reason: 'Test' });
      expect((await canli(yeni.id)).map((p) => p.note)).toEqual([`degisim:${d.no}`]);
      // Geçen ödeme de geri verilir: ödeme iptalinin yetkili onayı gerekir, onaysız hiçbir şey yazılmaz
      const kitap = kitaplar();
      expect((await iptalEt(yeni.id, {}, 'kasa')).json.code).toBe('approval_required');
      expect(kitaplar()).toBe(kitap);
      expect((await iptalEt(yeni.id, { approverPin: PINS.mudur }, 'kasa')).status).toBe(200);
      expect((await h.ok<OrderDTO>('patron', 'GET', `/orders/${yeni.id}`)).status).toBe('iptal');
      expect(await canli(yeni.id)).toEqual([]);
      expect(bakiye(ids.pahali)).toBe(stok);
      // Müşteri getirdiğinin parasını aynı türle geri aldı: eski ödeme kadar eksik, öbür türler aynı
      const sonra = await hareket();
      const bekle = { nakit: 0, mpesa: 0, kart: 0, [odeme]: -FIYAT.eski };
      expect({ nakit: sonra.nakit - once.nakit, mpesa: sonra.mpesa - once.mpesa, kart: sonra.kart - once.kart }).toEqual(bekle);
    }
  });

  it('değişim fişi yeniden okunur; kapanan satışın dökümü numarayı verir, öbür satışta alan yok', async () => {
    const yeni = await sepet([[ids.pahali, 1]]);
    const istek = await istekKur(await odenmis([[ids.eski, 1]], 'nakit'), yeni);
    // Nakit farkta verilen ve para üstü fişte
    const d = await yap({ ...istek, payments: [{ methodId: ids.nakit, amount: 50_000, given: 100_000 }] });
    expect(d.payments).toEqual([{ name: expect.any(String), amount: 50_000, given: 100_000, change: 50_000, reference: null }]);
    expect(d.fisKodu).toMatch(/^\d{22}$/);
    expect(await h.ok('kasa', 'GET', `/exchanges/sale/${yeni.id}`)).toEqual(d);
    expect((await h.ok<{ exchangeNo?: number }>('kasa', 'GET', `/history/orders/${yeni.id}`)).exchangeNo).toBe(d.no);
    const duz = await odenmis([[ids.ucuz, 1]], 'nakit');
    expect(await h.ok('kasa', 'GET', `/history/orders/${duz.id}`)).not.toHaveProperty('exchangeNo');
    expect((await h.call('kasa', 'GET', `/exchanges/sale/${duz.id}`)).status).toBe(404);
  });

  it('yeni satışı iptal edilen değişimin fişi iptali taşır, iade kodu taşımaz; öbür değişimde alan yok', async () => {
    const yeni = await sepet([[ids.esit, 1]]);
    const d = await yap(await istekKur(await odenmis([[ids.eski, 1]], 'nakit'), yeni));
    expect(d).not.toHaveProperty('iptal');
    await h.ok('mudur', 'POST', `/orders/${yeni.id}/cancel-closed`, { reason: 'Test' });
    const { fisKodu, ...kalan } = d;
    expect(fisKodu).toBeTruthy();
    expect(await h.ok('kasa', 'GET', `/exchanges/sale/${yeni.id}`)).toEqual({ ...kalan, iptal: true });
  });

  it('değişim denetim kaydına yazılır: iki satış, tutarlar, onaylayan', async () => {
    const d = await yap(await istekKur(await odenmis([[ids.eski, 1]], 'nakit'), await sepet([[ids.ucuz, 1]])));
    const k = db().select().from(client.schema.auditLog).all().filter((a) => a.action === 'degisim.yap').at(-1)!;
    expect(k.amount).toBe(-50_000);
    expect(k.approverId).toBeTruthy();
    expect(k.message).toContain(degisimNo(d.no));
    expect(d.approverName).toBeTruthy();
    const row = db().select().from(client.schema.exchanges).all().at(-1)!;
    expect(row).toMatchObject({ no: d.no, carried: 150_000, difference: -50_000, dayId: ids.gun2, returnId: null, approverId: k.approverId });
  });

  it('gün kapanınca Z tutar; değişim sayısı yalnız kasanın raporunda', async () => {
    const acik = db().select().from(client.schema.orders).all().filter((o) => o.status === 'acik');
    for (const o of acik) {
      const p = await h.ok<OrderDTO>('patron', 'GET', `/orders/${o.id}`);
      for (const x of p.payments.filter((x) => !x.refundedAt && !x.note?.startsWith('degisim:'))) await h.ok('mudur', 'POST', `/orders/${o.id}/payments/${x.id}/refund`, { reason: 'Test' });
      await h.ok('mudur', 'POST', `/orders/${o.id}/cancel`, { reason: 'Test' });
    }
    const x = await xOzet();
    await h.ok('mudur', 'POST', '/cash/day/close', { countedCash: x.expectedCash });
    const z = await h.ok<{ day: { exchanges?: number }; summary: ZSummary }>('patron', 'GET', `/cash/days/${ids.gun2}`);
    expect(z.day.exchanges).toBe(say());
    expect(z.summary.cashDiff).toBe(0);
    expect(z.summary.payments.reduce((a, p) => a + p.amount, 0)).toBe(z.summary.netSales);
  });

  it('"Denemeyi bitir" değişim kayıtlarını satışlarla siler', async () => {
    expect(say()).toBeGreaterThan(24);
    // Stoğu açık mağazada bitirme reddedilir (tests/deneme-stok-bekcisi.test.ts); stoksuz mağaza bitirir
    expect((await h.call<{ code: string }>('patron', 'POST', '/admin/deneme/bitir', { pin: PINS.patron, newPin: '482915' })).json.code).toBe('stok_korunuyor');
    expect(say()).toBeGreaterThan(24);
    await profiliKur({ ...MAGAZA, ozellikler: ['barkod', 'mobilpara', 'iade'] });
    const r = await h.call('patron', 'POST', '/admin/deneme/bitir', { pin: PINS.patron, newPin: '482915' });
    expect(r.status).toBe(200);
    expect(say()).toBe(0);
    expect(db().select().from(client.schema.syncState).all().find((s) => s.key === 'degisim.no')).toBeUndefined();
  });
});
