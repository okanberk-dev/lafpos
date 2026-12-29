import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LiveEvent } from '@shared/events';
import { tl } from '@shared/money';
import type { BootstrapDTO, OrderDTO, ParaUyarisiDTO } from '@shared/types';
import { type Harness, PINS, startApp } from './harness';

/**
 * Para uyarısının akışı (K-301, K-302): uyarı açıkken hesap değişmez, "Anladım"dan sonra tutar yalnız elle işlenir, cihaza
 * ikinci kez gitmez; K-302 eksik tutar alınınca kendisi biter; kayıt dosyasına yazılamazken uyarı ve kilidi bellekte durur.
 * Cihaz eğitim cihazı; adlar ve tutarlar uydurma
 */
let h: Harness;
let db: typeof import('../server/db/client');
let servis: typeof import('../server/okc/service');
let para: typeof import('../server/okc/para-uyarisi');
let bus: (typeof import('../server/lib/events'))['bus'];
const olaylar: Omit<LiveEvent, 'seq' | 'at'>[] = [];

type Yanit = { error?: string; code?: string; kod?: string; yazilmadi?: boolean };
type Fis = { id: string; status: string; amount: number; error: string | null; uyari: { kod: string; acik: boolean; kayit: number | null; elle?: number } | null };

beforeAll(async () => {
  h = await startApp();
  db = await import('../server/db/client');
  servis = await import('../server/okc/service');
  para = await import('../server/okc/para-uyarisi');
  ({ bus } = await import('../server/lib/events'));
  bus.on('event', (e: LiveEvent) => void olaylar.push(e));
  await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
  await h.ok('patron', 'PUT', '/okc/settings', { provider: 'simulator', mode: 'anlik' });
}, 90_000);
afterAll(() => h.cleanup());
beforeEach(() => {
  olaylar.length = 0;
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

const kos = (s: string) => db.db.run(sql.raw(s));
/** Verilen tablolara yazma sürdükçe hata verir */
const bozuk = async (tablolar: Record<string, string>, is: () => unknown) => {
  for (const [ad, olay] of Object.entries(tablolar)) kos(`create trigger boz_${ad} before ${olay} on ${ad} begin select raise(abort, 'deneme hatasi'); end`);
  try {
    await is();
  } finally {
    for (const ad of Object.keys(tablolar)) kos(`drop trigger boz_${ad}`);
  }
};

async function adisyon(...kalemler: [string, number][]) {
  const o = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah' });
  let son = o;
  for (const [ad, qty] of kalemler.length ? kalemler : ([['Türk Kahvesi', 1]] as [string, number][])) {
    const p = h.boot.products.find((x) => x.name === ad)!;
    son = await h.ok<OrderDTO>('kasa', 'POST', `/orders/${o.id}/items`, { items: [{ productId: p.id, qty }] });
  }
  return son;
}
const gonder = async (orderId: string, ek: object = {}) => (await h.ok<{ receipt: Fis }>('kasa', 'POST', `/okc/orders/${orderId}/send`, ek)).receipt;
const odendi = (f: Fis, amount = f.amount) => servis.applySale(f.id, { basketID: f.id, status: 0, zNo: 7, receiptNo: 41, paymentItems: [{ type: 3, amount }] }, 'simulator');
/** Fiş cihazda iptal edildi */
const fisIptal = (f: Fis) => servis.applyResult(f.id, { status: 'voided', payments: [], zNo: 7, receiptNo: 41, docKind: 'okc_fis', docId: null }, 'cihaz');
const uyarilar = () => h.ok<ParaUyarisiDTO[]>('garson', 'GET', '/okc/para-uyarilari');
const uyarisi = async (id: string) => (await uyarilar()).find((u) => u.id === id);
const fis = async (orderId: string, id: string) => (await h.ok<Fis[]>('kasa', 'GET', `/okc/orders/${orderId}/receipts`)).find((f) => f.id === id)!;
const oku = (id: string) => h.ok<OrderDTO>('patron', 'GET', `/orders/${id}`);
const tur = (kind: string) => h.boot.paymentMethods.find((m) => m.kind === kind)!.id;
const ode = (id: string, amount: number, kind = 'kart', ek: object = {}) => h.call<Yanit>('kasa', 'POST', `/orders/${id}/payments`, { methodId: tur(kind), amount, ...ek });
const anladim = (id: string, kim = 'mudur') => h.call<Yanit>(kim, 'POST', `/okc/para-uyarilari/${id}/onay`, {});

/** Parası cihazda alınmış, adisyona yazılamamış */
async function k301(...kalemler: [string, number][]) {
  const o = await adisyon(...kalemler);
  const f = await gonder(o.id);
  await bozuk({ payments: 'insert' }, () => odendi(f));
  return { o, f };
}
/** Sepet AsilPOS'ta iptal edildi, "ödendi" sonradan geldi */
async function gecOdendi(...kalemler: [string, number][]) {
  const o = await adisyon(...kalemler);
  const f = await gonder(o.id);
  await h.ok('kasa', 'POST', `/okc/receipts/${f.id}/cancel`, {});
  return { o, f };
}

describe('K-301 açıkken hesap değişmez', () => {
  it('indirim, ikram, iptal, taşıma, birleştirme, bekletme, ödeme ve gönderim 409 okc_alindi; hiçbir şey yazılmaz', async () => {
    const { o } = await k301(['Türk Kahvesi', 2]);
    const baska = await adisyon();
    const kalem = o.items[0]!.id;
    const denemeler: [string, string, object][] = [
      ['POST', `/orders/${o.id}/discount`, { type: 'percent', value: 50, reason: 'Deneme' }],
      ['POST', `/orders/${o.id}/items/${kalem}/discount`, { type: 'percent', value: 50, reason: 'Deneme' }],
      ['POST', `/orders/${o.id}/items/${kalem}/void`, { qty: 1, reason: 'Deneme' }],
      ['POST', `/orders/${o.id}/items/${kalem}/comp`, { qty: 1, reason: 'Deneme' }],
      ['POST', `/orders/${o.id}/comp`, { kind: 'ikram', reason: 'Deneme' }],
      ['POST', `/orders/${o.id}/cancel`, { reason: 'Deneme' }],
      ['POST', `/orders/${o.id}/transfer`, { items: [{ itemId: kalem, qty: 1 }] }],
      ['POST', `/orders/${o.id}/merge`, { sourceOrderId: baska.id }],
      ['POST', `/orders/${baska.id}/merge`, { sourceOrderId: o.id }],
      ['POST', `/orders/${o.id}/payments`, { methodId: tur('nakit'), amount: o.total }],
      ['POST', `/okc/orders/${o.id}/send`, {}],
    ];
    const sonuc: Record<string, unknown> = {};
    for (const [y, yol, g] of denemeler) {
      const r = await h.call<Yanit>('patron', y, yol, g);
      sonuc[`${y} ${yol.replace(o.id, ':id').replace(baska.id, ':baska').replace(kalem, ':kalem')}`] = `${r.status} ${r.json.code}`;
    }
    expect(new Set(Object.values(sonuc)), JSON.stringify(sonuc, null, 1)).toEqual(new Set(['409 okc_alindi']));
    expect(await oku(o.id)).toMatchObject({ status: 'acik', total: o.total, paid: 0 });
  });

  it('uyarı fişin tutarını ve adisyonun açık olduğunu taşır; canlı olay da', async () => {
    const { o, f } = await k301();
    expect(await uyarisi(f.id)).toMatchObject({ kod: 'K-301', tutar: o.total, kapali: false });
    expect(olaylar.find((e) => e.kind === 'okc.error' && e.orderId === o.id)).toMatchObject({ kod: 'K-301', tutar: o.total, kapali: false });
  });

  it('ödeme iptali serbest: müşteriye para geri verilir, kalan yalnız büyür', async () => {
    const o = await adisyon(['Türk Kahvesi', 2]);
    await ode(o.id, 1000, 'nakit');
    const f = await gonder(o.id, { items: [{ itemId: o.items[0]!.id, qty: 1 }] });
    await bozuk({ payments: 'insert' }, () => odendi(f));
    const p = (await oku(o.id)).payments[0]!;
    expect((await h.call('patron', 'POST', `/orders/${o.id}/payments/${p.id}/refund`, { reason: 'Deneme' })).status).toBe(200);
  });
});

describe('K-301 kapatıldıktan sonra', () => {
  for (const [ad, hazirla] of [
    ['yazılamayan ödeme', () => k301(['Türk Kahvesi', 2])],
    ['iptal sayılan sepete geç gelen "ödendi"', async () => {
      const x = await gecOdendi(['Türk Kahvesi', 2]);
      odendi(x.f);
      return x;
    }],
  ] as const) {
    it(`${ad}: cihaza yeniden gitmez, neden "elle işleyin" der, "kalanı kasadan alın" demez; elle ödeme tamamlar`, async () => {
      const { o, f } = await hazirla();
      expect((await anladim(f.id)).status).toBe(200);
      expect(await fis(o.id, f.id)).toMatchObject({ uyari: { kod: 'K-301', acik: false, elle: o.total } });
      for (const g of [{}, { items: [{ itemId: o.items[0]!.id, qty: 1 }] }]) {
        const r = await h.call<Yanit>('kasa', 'POST', `/okc/orders/${o.id}/send`, g);
        expect(r).toMatchObject({ status: 409, json: { code: 'okc_unresolved' } });
        expect(r.json.error).toMatch(/cihazda alındı/i);
        expect(r.json.error).toContain('Başka yoldan aldım');
        expect(r.json.error).not.toMatch(/kalanı kasadan/i);
      }
      const iptal = await h.call<Yanit>('kasa', 'POST', `/okc/receipts/${f.id}/cancel`, {});
      expect(iptal.status).toBe(409);
      expect(iptal.json.error ?? '').not.toMatch(/kalanı kasadan/i);
      expect((await ode(o.id, o.total, 'kart', { elle: true })).status).toBe(200);
      expect(await oku(o.id)).toMatchObject({ status: 'kapali', paid: o.total });
    });
  }

  it('tutar elle işlenmeden indirim, iptal edilen kalem, ikram ve taşıma o tutarı sığmaz yapmaz (409 okc_elle)', async () => {
    const { o, f } = await k301(['Türk Kahvesi', 2]);
    await anladim(f.id);
    const kalem = o.items[0]!.id;
    for (const [y, yol, g] of [
      ['POST', `/orders/${o.id}/discount`, { type: 'percent', value: 50, reason: 'Deneme' }],
      ['POST', `/orders/${o.id}/items/${kalem}/void`, { qty: 1, reason: 'Deneme' }],
      ['POST', `/orders/${o.id}/items/${kalem}/comp`, { qty: 1, reason: 'Deneme' }],
      ['POST', `/orders/${o.id}/transfer`, { items: [{ itemId: kalem, qty: 1 }] }],
    ] as const) {
      const r = await h.call<Yanit>('patron', y, yol, g);
      expect(r, yol).toMatchObject({ status: 409, json: { code: 'okc_elle' } });
    }
    expect((await ode(o.id, o.total, 'kart', { elle: true })).status).toBe(200);
  });

  it('adisyonun geri kalanı: elle işlenen fişin kalemi cihaza gitmez, öbür kalem gider', async () => {
    const o = await adisyon(['Türk Kahvesi', 1], ['Türk Kahvesi', 1]);
    const [a, b] = o.items;
    const f = await gonder(o.id, { items: [{ itemId: a!.id, qty: 1 }] });
    await bozuk({ payments: 'insert' }, () => odendi(f));
    await anladim(f.id);
    expect((await ode(o.id, f.amount, 'kart', { elle: true })).status).toBe(200);
    expect((await fis(o.id, f.id)).uyari).toMatchObject({ elle: 0 });
    expect(await h.call('kasa', 'POST', `/okc/orders/${o.id}/send`, { items: [{ itemId: a!.id, qty: 1 }] })).toMatchObject({ status: 409, json: { code: 'okc_unresolved' } });
    const g = await gonder(o.id, { items: [{ itemId: b!.id, qty: 1 }] });
    odendi(g);
    expect(await oku(o.id)).toMatchObject({ status: 'kapali', paid: o.total });
  });

  it('hiçbir adisyon kilitli kalmaz: elle ödeme, iptal ve cihazın fiş iptali kilidi açar', async () => {
    const x = await k301();
    await anladim(x.f.id);
    expect((await h.call('patron', 'POST', `/orders/${x.o.id}/cancel`, { reason: 'Deneme' })).status).toBe(200);

    const y = await k301();
    await anladim(y.f.id);
    servis.applySale(y.f.id, { basketID: y.f.id, status: 99 }, 'simulator');
    const g = await gonder(y.o.id);
    odendi(g);
    expect(await oku(y.o.id)).toMatchObject({ status: 'kapali', paid: y.o.total });
  });
});

/** Hesapta iki ayrı kalem: ilki cihazda ödendi, yazılamadı, uyarısı kapatıldı */
async function ikiKalem() {
  const o = await adisyon(['Türk Kahvesi', 1], ['Türk Kahvesi', 1]);
  const [a, b] = o.items;
  const f = await gonder(o.id, { items: [{ itemId: a!.id, qty: 1 }] });
  await bozuk({ payments: 'insert' }, () => odendi(f));
  expect((await anladim(f.id)).status).toBe(200);
  return { o, f, a: { itemId: a!.id, qty: 1 }, b: { itemId: b!.id, qty: 1 } };
}

describe('Elle işlenecek tutar adisyonla birlikte gelir (ödeme penceresi onu ödenenle aynı yanıttan okur)', () => {
  it('uyarı yokken ve açıkken alan hiç yok; kapatılınca tutar ve kalemleri, işlenince yine yok', async () => {
    const bos = await adisyon();
    expect(bos).not.toHaveProperty('elle');
    const o = await adisyon(['Türk Kahvesi', 1], ['Türk Kahvesi', 1]);
    const a = o.items[0]!;
    const f = await gonder(o.id, { items: [{ itemId: a.id, qty: 1 }] });
    await bozuk({ payments: 'insert' }, () => odendi(f));
    expect(await oku(o.id)).not.toHaveProperty('elle');
    await anladim(f.id);
    expect(await oku(o.id)).toMatchObject({ paid: 0, elle: { tutar: f.amount, kalemler: [{ itemId: a.id, qty: 1 }] } });
    // Ödemenin yanıtındaki adisyon: ödenen ve elle işlenecek tutar aynı anda değişir
    const r = await h.call<{ order: OrderDTO }>('kasa', 'POST', `/orders/${o.id}/payments`, { methodId: tur('kart'), amount: f.amount, elle: true });
    expect(r.status).toBe(200);
    expect(r.json.order.paid).toBe(f.amount);
    expect(r.json.order).not.toHaveProperty('elle');
  });

  it('aynı tutar ikinci kez elle işlenmez (başka ekran işledi, ekran eski): 409, hiçbir şey yazılmaz', async () => {
    const { o, f } = await ikiKalem();
    expect((await ode(o.id, f.amount, 'kart', { elle: true, requestId: 'elle-odeme-1' })).status).toBe(200);
    expect(await ode(o.id, f.amount, 'kart', { elle: true })).toMatchObject({ status: 409, json: { code: 'okc_elle_yok' } });
    expect(await oku(o.id)).toMatchObject({ status: 'acik', paid: f.amount });
    // Yanıtı kaybolan elle ödeme aynı kimlikle yinelenirse ilk sonucu alır
    expect((await ode(o.id, f.amount, 'kart', { elle: true, requestId: 'elle-odeme-1' })).status).toBe(200);
    expect((await oku(o.id)).paid).toBe(f.amount);
  });

  it('elle ödeme iptal edilirse tutar yeniden beklenir; parça parça da işlenir', async () => {
    const { o, f } = await ikiKalem();
    expect((await ode(o.id, 1000, 'nakit', { elle: true })).status).toBe(200);
    expect((await oku(o.id)).elle).toMatchObject({ tutar: f.amount - 1000 });
    const p = (await oku(o.id)).payments[0]!;
    await h.ok('patron', 'POST', `/orders/${o.id}/payments/${p.id}/refund`, { reason: 'Deneme' });
    expect((await oku(o.id)).elle).toMatchObject({ tutar: f.amount });
  });

  it.each(['öbür', 'aynı'] as const)('elle işlenen adisyonun %s kalemi iade edilip adisyon yeniden açılınca tutar geri gelmez', async (hangi) => {
    const { o, f, a, b } = await ikiKalem();
    expect((await ode(o.id, f.amount, 'kart', { items: [a], elle: true })).status).toBe(200);
    expect((await ode(o.id, o.total - f.amount, 'nakit', { items: [b] })).status).toBe(200);
    expect((await oku(o.id)).status).toBe('kapali');
    await h.ok('patron', 'POST', `/orders/${o.id}/refund-items`, { items: [hangi === 'aynı' ? a : b], reason: 'Deneme' });
    await h.ok('patron', 'POST', `/orders/${o.id}/reopen`, { reason: 'Deneme' });
    expect(await oku(o.id)).toMatchObject({ status: 'acik' });
    expect(await oku(o.id)).not.toHaveProperty('elle');
  });
});

describe('Başka müşterinin ödemesi elle işlenen tutar sayılmaz', () => {
  it('öbür kalemin ödemesi alınır, tutar beklemede kalır: indirim 409 okc_elle; kendi kalemi ödenince biter', async () => {
    const { o, f, a, b } = await ikiKalem();
    expect((await ode(o.id, o.total - f.amount, 'nakit', { items: [b] })).status).toBe(200);
    expect((await fis(o.id, f.id)).uyari).toMatchObject({ elle: f.amount });
    expect(await oku(o.id)).toMatchObject({ status: 'acik', elle: { tutar: f.amount, kalemler: [a] } });
    expect(await h.call<Yanit>('patron', 'POST', `/orders/${o.id}/discount`, { type: 'percent', value: 50, reason: 'Deneme' })).toMatchObject({ status: 409, json: { code: 'okc_elle' } });
    expect((await ode(o.id, f.amount, 'kart', { items: [a] })).status).toBe(200);
    expect((await fis(o.id, f.id)).uyari).toMatchObject({ elle: 0 });
    expect((await oku(o.id)).status).toBe('kapali');
  });

  it('kalemi söylenmeyen ödeme hangi para olduğunu söylemeden yazılmaz: 409 okc_elle, tutar beklemede', async () => {
    const { o, f } = await ikiKalem();
    for (const tutar of [f.amount, o.total]) {
      const r = await ode(o.id, tutar, 'nakit');
      expect(r).toMatchObject({ status: 409, json: { code: 'okc_elle' } });
      expect(r.json.error).toContain('Başka yoldan aldım');
    }
    expect(await oku(o.id)).toMatchObject({ paid: 0, elle: { tutar: f.amount } });
    expect((await ode(o.id, f.amount, 'nakit', { elle: true })).status).toBe(200);
    // İşlendi: kalanı alışıldığı gibi
    expect((await ode(o.id, o.total - f.amount, 'nakit')).status).toBe(200);
    expect((await oku(o.id)).status).toBe('kapali');
  });

  it('iki kalemi birden ödeyen: yalnız fişin kalemine düşen kısım sayılır', async () => {
    const o = await adisyon(['Türk Kahvesi', 1], ['Türk Kahvesi', 1], ['Türk Kahvesi', 1]);
    const [a, b, c] = o.items.map((i) => ({ itemId: i.id, qty: 1 }));
    const f = await gonder(o.id, { items: [a, b] });
    await bozuk({ payments: 'insert' }, () => odendi(f));
    await anladim(f.id);
    expect((await ode(o.id, f.amount, 'nakit', { items: [b, c] })).status).toBe(200);
    expect((await oku(o.id)).elle).toMatchObject({ tutar: f.amount / 2, kalemler: [a] });
  });

  it('iki müşterinin malı aynı satırdaysa (adet 2) öbürünün ödemesi sayılmaz; fişin adedi ödenince biter', async () => {
    const o = await adisyon(['Türk Kahvesi', 2]);
    const bir = { itemId: o.items[0]!.id, qty: 1 };
    const f = await gonder(o.id, { items: [bir] });
    await bozuk({ payments: 'insert' }, () => odendi(f));
    await anladim(f.id);
    expect((await ode(o.id, o.total - f.amount, 'nakit', { items: [bir] })).status).toBe(200);
    expect(await oku(o.id)).toMatchObject({ status: 'acik', elle: { tutar: f.amount, kalemler: [bir] } });
    expect(await h.call<Yanit>('patron', 'POST', `/orders/${o.id}/discount`, { type: 'percent', value: 50, reason: 'Deneme' })).toMatchObject({ status: 409, json: { code: 'okc_elle' } });
    // Satırda fişin adedinden başkası kalmadı
    expect((await ode(o.id, f.amount, 'kart', { items: [bir] })).status).toBe(200);
    expect((await fis(o.id, f.id)).uyari).toMatchObject({ elle: 0 });
    expect((await oku(o.id)).status).toBe('kapali');
  });

  it('aynı satırın öbür adedinin ödemesi K-302 eksiğini de kapatmaz', async () => {
    const o = await adisyon(['Türk Kahvesi', 2], ['Türk Kahvesi', 1]);
    const bir = { itemId: o.items[0]!.id, qty: 1 };
    const f = await gonder(o.id, { items: [bir] });
    odendi(f, f.amount - 1000);
    expect((await ode(o.id, f.amount, 'nakit', { items: [bir] })).status).toBe(200);
    expect(await uyarisi(f.id)).toMatchObject({ kod: 'K-302', tutar: 1000 });
    expect((await ode(o.id, 1000, 'nakit')).status).toBe(200);
    expect(await uyarisi(f.id)).toBeUndefined();
  });
});

describe('"Başka yoldan aldım" yalnız cihazın aldığı parayı işler', () => {
  /** Üç müşteri: a cihazda ödedi (yazılamadı, "Anladım"), b kalemini nakit ödedi, c henüz ödemedi */
  async function ucMusteri() {
    const o = await adisyon(['Türk Kahvesi', 1], ['Türk Kahvesi', 1], ['Türk Kahvesi', 1]);
    const [a, b, c] = o.items.map((i) => ({ itemId: i.id, qty: 1 })) as [{ itemId: string; qty: number }, { itemId: string; qty: number }, { itemId: string; qty: number }];
    const f = await gonder(o.id, { items: [a] });
    await bozuk({ payments: 'insert' }, () => odendi(f));
    expect((await anladim(f.id)).status).toBe(200);
    expect((await ode(o.id, f.amount, 'nakit', { items: [b] })).status).toBe(200);
    return { o, f, a, b, c };
  }

  it('kalanın tamamı elle işlenmez: hesap toplanmayan parayla kapanmaz', async () => {
    const { o, f } = await ucMusteri();
    const r = await ode(o.id, o.total - f.amount, 'kart', { elle: true });
    expect(r).toMatchObject({ status: 409, json: { code: 'okc_elle' } });
    expect(r.json.error).toContain(tl(f.amount));
    expect(await oku(o.id)).toMatchObject({ status: 'acik', paid: f.amount, elle: { tutar: f.amount } });
    expect((await ode(o.id, f.amount, 'kart', { elle: true })).status).toBe(200);
    // Üçüncü müşterinin parası hâlâ istenir
    expect(await oku(o.id)).toMatchObject({ status: 'acik', paid: f.amount * 2 });
    expect((await ode(o.id, o.total - f.amount * 2, 'nakit')).status).toBe(200);
    expect((await oku(o.id)).status).toBe('kapali');
  });

  it('fişin dışındaki kalem elle işlenmez, cihazın kalemiyle birlikte seçilse de', async () => {
    const { o, f, a, c } = await ucMusteri();
    for (const items of [[c], [a, c]]) {
      expect(await ode(o.id, f.amount * items.length, 'kart', { items, elle: true }), JSON.stringify(items)).toMatchObject({ status: 409, json: { code: 'okc_elle' } });
    }
    expect(await oku(o.id)).toMatchObject({ paid: f.amount, elle: { tutar: f.amount } });
    // Geri alınan istek kalemi ödenmiş saymaz
    expect((await oku(o.id)).items.map((i) => i.paidQty)).toEqual([0, 1, 0]);
    expect((await ode(o.id, f.amount, 'kart', { items: [a], elle: true })).status).toBe(200);
    expect(await oku(o.id)).not.toHaveProperty('elle');
  });

  it('satırın fişteki adedinden fazlası elle işlenmez', async () => {
    const o = await adisyon(['Türk Kahvesi', 2]);
    const id = o.items[0]!.id;
    const f = await gonder(o.id, { items: [{ itemId: id, qty: 1 }] });
    await bozuk({ payments: 'insert' }, () => odendi(f));
    await anladim(f.id);
    expect(await ode(o.id, o.total, 'kart', { items: [{ itemId: id, qty: 2 }], elle: true })).toMatchObject({ status: 409, json: { code: 'okc_elle' } });
    expect((await ode(o.id, f.amount, 'kart', { items: [{ itemId: id, qty: 1 }], elle: true })).status).toBe(200);
    expect(await oku(o.id)).toMatchObject({ status: 'acik', paid: f.amount });
  });

  it('iki fişin parası beklerken bir kalem, kendi fişinde bekleyenden fazlasını işlemez', async () => {
    const o = await adisyon(['Türk Kahvesi', 1], ['Türk Kahvesi', 1], ['Türk Kahvesi', 1]);
    const [a, b] = o.items.map((i) => ({ itemId: i.id, qty: 1 }));
    for (const k of [a, b]) {
      const f = await gonder(o.id, { items: [k] });
      await bozuk({ payments: 'insert' }, () => odendi(f));
      await anladim(f.id);
    }
    const bir = o.total / 3;
    expect((await oku(o.id)).elle).toMatchObject({ tutar: bir * 2 });
    // Tutar yazılarak birinci fişin bir kısmı işlendi: kalemi seçilince ondan yalnız kalanı beklenir
    expect((await ode(o.id, 1000, 'kart', { elle: true })).status).toBe(200);
    expect(await ode(o.id, bir, 'kart', { items: [a], elle: true })).toMatchObject({ status: 409, json: { code: 'okc_elle' } });
    expect((await ode(o.id, bir * 2 - 1000, 'kart', { elle: true })).status).toBe(200);
    expect(await oku(o.id)).toMatchObject({ status: 'acik', paid: bir * 2 });
    expect(await oku(o.id)).not.toHaveProperty('elle');
  });
});

describe('Bölünmüş hesapta pay elle işleme sayılmaz', () => {
  const bol = (id: string, people: number, amounts?: number[]) => h.ok<OrderDTO>('kasa', 'PUT', `/orders/${id}/split`, { people, ...(amounts ? { amounts } : {}) });

  it.each(['eşit', 'elle'] as const)('%s paylar: cihazda alınan tutar beklerken pay 409 okc_elle; tutar işlenince paylar kalana bölünür', async (nasil) => {
    const { o, f } = await ikiKalem();
    const once = await bol(o.id, 2, nasil === 'elle' ? [1000, o.total - 1000] : undefined);
    const pay = once.split!.shares[0]!;
    for (const elle of [true, false]) {
      expect(await ode(o.id, pay, 'nakit', { share: true, shareNo: 1, elle })).toMatchObject({ status: 409, json: { code: 'okc_elle' } });
    }
    expect(await oku(o.id)).toMatchObject({ paid: 0, elle: { tutar: f.amount } });
    // Kasiyer kilitli kalmaz: cihazın tutarı paylardan ayrı işlenir
    expect((await ode(o.id, f.amount, 'kart', { elle: true })).status).toBe(200);
    const son = await oku(o.id);
    expect(son.split!.shares.reduce((x, y) => x + y, 0)).toBe(o.total - f.amount);
    expect(son.split!.shares).toHaveLength(2);
    for (const [i, tutar] of son.split!.shares.entries()) expect((await ode(o.id, tutar, 'nakit', { share: true, shareNo: i + 1 })).status).toBe(200);
    expect((await oku(o.id)).status).toBe('kapali');
  });

  it('fiş bütün hesabı kapsıyorsa paylar elle işlenir', async () => {
    const { o, f } = await k301(['Türk Kahvesi', 2]);
    await anladim(f.id);
    const paylar = (await bol(o.id, 2)).split!.shares;
    for (const [i, tutar] of paylar.entries()) expect((await ode(o.id, tutar, 'kart', { share: true, shareNo: i + 1, elle: true })).status).toBe(200);
    expect(await oku(o.id)).toMatchObject({ status: 'kapali', paid: o.total });
  });
});

describe('Elle işlendikten sonra fiş cihazda iptal edilir', () => {
  const denetim = (orderId: string) => db.db.all<{ message: string }>(sql`select message from audit_log where order_id = ${orderId} and action = 'okc.void'`).map((x) => x.message);

  it('elle yazılan ödeme geri alınır, kapanmış adisyon yeniden açılır; denetim kaydı bunu söyler', async () => {
    const { o, f } = await k301(['Türk Kahvesi', 2]);
    await anladim(f.id);
    expect((await ode(o.id, o.total, 'kart', { elle: true })).status).toBe(200);
    expect((await oku(o.id)).status).toBe('kapali');
    fisIptal(f);
    expect(await oku(o.id)).toMatchObject({ status: 'acik', paid: 0 });
    expect(await fis(o.id, f.id)).toMatchObject({ status: 'fis_iptal', uyari: null });
    expect(denetim(o.id)).toHaveLength(1);
    expect(denetim(o.id)[0]).toContain(`${tl(o.total)} ödeme geri alındı ve adisyon yeniden açıldı`);
    // Aynı iptal yinelenirse ikinci kayıt yok
    fisIptal(f);
    expect(denetim(o.id)).toHaveLength(1);
  });

  it('yalnız fişin parası geri alınır: öbür müşterinin ödemesi durur', async () => {
    const { o, f, a, b } = await ikiKalem();
    expect((await ode(o.id, f.amount, 'kart', { items: [a], elle: true })).status).toBe(200);
    expect((await ode(o.id, o.total - f.amount, 'nakit', { items: [b] })).status).toBe(200);
    fisIptal(f);
    const son = await oku(o.id);
    expect(son).toMatchObject({ status: 'acik', paid: o.total - f.amount });
    expect(son.items.map((i) => i.paidQty)).toEqual([0, 1]);
  });

  it('elle işlenen para başka parayla aynı ödemedeyse ödeme durur, denetim kaydı ne yapılacağını söyler', async () => {
    const { o, f, a, b } = await ikiKalem();
    expect((await ode(o.id, o.total, 'nakit', { items: [a, b] })).status).toBe(200);
    olaylar.length = 0;
    fisIptal(f);
    expect(await oku(o.id)).toMatchObject({ status: 'kapali', paid: o.total });
    expect(denetim(o.id)[0]).toContain(tl(f.amount));
    expect(denetim(o.id)[0]).toMatch(/geri alınmadı/);
    expect(denetim(o.id)[0]).not.toMatch(/işlenmiş ödemesi yoktu/);
  });

  it('elle yazılan ödeme AsilPOS\'ta zaten iptal edildiyse kayıt öyle der', async () => {
    const { o, f } = await k301(['Türk Kahvesi', 2]);
    await anladim(f.id);
    await ode(o.id, o.total, 'kart', { elle: true });
    const p = (await oku(o.id)).payments[0]!;
    await h.ok('patron', 'POST', `/orders/${o.id}/payments/${p.id}/refund`, { reason: 'Deneme' });
    fisIptal(f);
    expect(await oku(o.id)).toMatchObject({ status: 'acik', paid: 0 });
    expect(denetim(o.id)[0]).toMatch(/zaten iptal edilmişti/);
  });
});

describe('Adisyon kapandıktan sonra gelen "ödendi"', () => {
  it('uyarı adisyonun kapalı olduğunu söyler; kapatılınca elle işleme istenmez', async () => {
    const { o, f } = await gecOdendi();
    expect((await ode(o.id, o.total, 'nakit')).status).toBe(200);
    odendi(f);
    expect(await uyarisi(f.id)).toMatchObject({ kod: 'K-301', tutar: o.total, kapali: true });
    expect(olaylar.find((e) => e.kind === 'okc.error')).toMatchObject({ kapali: true });
    // Fazla ödeme kapatılmadan kapanmış adisyon iptal edilmez; neden "yöneticiyi çağırın" değil, sıradaki adımdır
    const r = await h.call<Yanit>('patron', 'POST', `/orders/${o.id}/cancel-closed`, { reason: 'Deneme' });
    if (r.status !== 404) expect(r).toMatchObject({ status: 409, json: { code: 'okc_alindi' } });
    expect((await anladim(f.id)).status).toBe(200);
    expect((await fis(o.id, f.id)).uyari).toMatchObject({ acik: false, elle: 0 });
  });
});

describe('K-302 kendiliğinden biter', () => {
  const eksik = async () => {
    const o = await adisyon(['Türk Kahvesi', 2]);
    const kalem = o.items[0]!.id;
    const f = await gonder(o.id, { items: [{ itemId: kalem, qty: 1 }] });
    odendi(f, f.amount - 1000);
    return { o, f };
  };

  it('uyarıdan sonra alınan ödemeler eksiği kapatınca; adisyon açık kalsa da', async () => {
    const { o, f } = await eksik();
    expect(await uyarisi(f.id)).toMatchObject({ kod: 'K-302', tutar: 1000 });
    expect((await ode(o.id, 400, 'nakit')).status).toBe(200);
    expect(await uyarisi(f.id)).toMatchObject({ kod: 'K-302' });
    olaylar.length = 0;
    expect((await ode(o.id, 600, 'nakit')).status).toBe(200);
    expect(await uyarisi(f.id)).toBeUndefined();
    expect((await oku(o.id)).status).toBe('acik');
    expect(olaylar.some((e) => e.topic === 'okc' && e.orderId === o.id)).toBe(true);
  });

  it('başka kalemin ödemesi eksiği kapatmaz: uyarı durur', async () => {
    const o = await adisyon(['Türk Kahvesi', 1], ['Türk Kahvesi', 1]);
    const [a, b] = o.items.map((i) => ({ itemId: i.id, qty: 1 }));
    const f = await gonder(o.id, { items: [a] });
    odendi(f, f.amount - 1000);
    expect((await ode(o.id, o.total - f.amount, 'nakit', { items: [b] })).status).toBe(200);
    expect(await oku(o.id)).toMatchObject({ status: 'acik', paid: o.total - 1000 });
    expect(await uyarisi(f.id)).toMatchObject({ kod: 'K-302', tutar: 1000 });
    expect((await ode(o.id, 1000, 'nakit')).status).toBe(200);
    expect(await uyarisi(f.id)).toBeUndefined();
  });

  it('kapanan adisyon yeniden açılınca dönmez', async () => {
    const { o, f } = await eksik();
    const kalan = (await oku(o.id)).total - (await oku(o.id)).paid;
    expect((await ode(o.id, kalan, 'nakit')).status).toBe(200);
    expect((await oku(o.id)).status).toBe('kapali');
    await h.ok('patron', 'POST', `/orders/${o.id}/reopen`, { reason: 'Deneme' });
    expect(await uyarisi(f.id)).toBeUndefined();
  });
});

describe('Sıra', () => {
  it('K-301 her zaman üstte: sonradan gelen K-302 onu örtmez', async () => {
    const a = await k301();
    const o = await adisyon(['Türk Kahvesi', 2]);
    const f = await gonder(o.id);
    odendi(f, f.amount - 1000);
    const l = await uyarilar();
    const son301 = l.map((u) => u.kod).lastIndexOf('K-301');
    expect(l.findIndex((u) => u.kod === 'K-302')).toBeGreaterThan(son301);
    expect(l.some((u) => u.id === a.f.id)).toBe(true);
  });
});

describe('Yazılan ödeme "yazılamadı" sayılmaz', () => {
  it('canlı olayı dinleyen hata verse de adisyon ödenir, K-301 çıkmaz', async () => {
    const o = await adisyon();
    const f = await gonder(o.id);
    const bozan = () => {
      throw new Error('dinleyici');
    };
    bus.on('event', bozan);
    try {
      odendi(f);
    } finally {
      bus.off('event', bozan);
    }
    expect(await oku(o.id)).toMatchObject({ status: 'kapali', paid: o.total });
    expect(await fis(o.id, f.id)).toMatchObject({ status: 'tamamlandi', uyari: null });
    expect(await uyarisi(f.id)).toBeUndefined();
  });
});

describe('Kayıt dosyasına yazılamıyorken', () => {
  it('iptal sayılan sepete gelen "ödendi" bellekte durur, ödeme alınmaz; dosya açılınca kendisi yazılır ve kapatılır', async () => {
    const { o, f } = await gecOdendi();
    await bozuk({ fiscal_receipts: 'update' }, async () => {
      odendi(f);
      expect(await uyarisi(f.id)).toMatchObject({ kod: 'K-301', tutar: o.total });
      expect(olaylar.filter((e) => e.kind === 'okc.error' && e.orderId === o.id)).toHaveLength(1);
      expect(await ode(o.id, o.total)).toMatchObject({ status: 409, json: { code: 'okc_alindi' } });
      expect(await anladim(f.id)).toMatchObject({ status: 409, json: { code: 'okc_uyari_yazilamiyor' } });
    });
    expect((await anladim(f.id)).status).toBe(200);
    expect(await uyarisi(f.id)).toBeUndefined();
    expect(await fis(o.id, f.id)).toMatchObject({ status: 'silindi', uyari: { kod: 'K-301', acik: false, elle: o.total } });
    expect((await ode(o.id, o.total, 'kart', { elle: true })).status).toBe(200);
  });

  it('bellekteki K-301 varken sepet iptal edilemez; dosya açılınca "Anladım" ödemeyi yazar', async () => {
    const o = await adisyon();
    const f = await gonder(o.id);
    await bozuk({ payments: 'insert', fiscal_receipts: 'update' }, async () => {
      odendi(f);
      expect(await h.call('kasa', 'POST', `/okc/receipts/${f.id}/cancel`, {})).toMatchObject({ status: 409, json: { code: 'okc_alindi' } });
    });
    expect((await anladim(f.id)).status).toBe(200);
    expect(await oku(o.id)).toMatchObject({ status: 'kapali', paid: o.total });
    expect(await uyarisi(f.id)).toBeUndefined();
  });

  it('bellekteyken sepet başka yoldan iptal sayıldıysa da "Anladım" çalışır, kilit kalkmaz', async () => {
    const o = await adisyon();
    const f = await gonder(o.id);
    await bozuk({ payments: 'insert', fiscal_receipts: 'update' }, () => odendi(f));
    kos(`update fiscal_receipts set status = 'silindi' where id = '${f.id}'`);
    expect(await ode(o.id, o.total)).toMatchObject({ status: 409, json: { code: 'okc_alindi' } });
    expect((await anladim(f.id)).status).toBe(200);
    expect(await uyarisi(f.id)).toBeUndefined();
    expect((await fis(o.id, f.id)).uyari).toMatchObject({ kod: 'K-301', acik: false });
  });

  // Parası bellekte bekleyen fiş cihazda iptal edildi: para müşteriye döndü. Uyarı bellekte kalsaydı yarım dakikada bir
  // yeniden işlenir, adisyon olmayan bir para için kilitlenirdi
  it.each([
    ['bekleyen sepet', async () => { const o = await adisyon(); return { o, f: await gonder(o.id) }; }],
    ['iptal sayılan sepet', () => gecOdendi()],
  ] as const)('%s: cihazda fişi iptal edilince uyarı bellekten de kalkar, geri dönmez, ödeme alınır', async (_ad, kur) => {
    const { o, f } = await kur();
    await bozuk({ payments: 'insert', fiscal_receipts: 'update' }, () => odendi(f));
    expect(await uyarisi(f.id)).toMatchObject({ kod: 'K-301' });
    olaylar.length = 0;
    fisIptal(f);
    expect(await uyarisi(f.id)).toBeUndefined();
    // Ekranlar listeyi bu olayla yeniler
    expect(olaylar.filter((e) => e.topic === 'okc' && e.orderId === o.id)).not.toHaveLength(0);
    // Zamanlayıcının ve "Anladım"ın yeniden işlemesi yanlış K-301 yazmaz
    para.bellegiYazdir();
    expect((await anladim(f.id)).status).toBe(200);
    expect(await fis(o.id, f.id)).toMatchObject({ status: 'fis_iptal', uyari: null });
    expect(await oku(o.id)).toMatchObject({ status: 'acik', paid: 0 });
    // Fiş kesilmişti: kayıt "fiş kesilmemişti" demez
    const satir = db.db.all<{ message: string }>(sql`select message from audit_log where order_id = ${o.id} and action in ('okc.void', 'okc.cancelled')`).map((x) => x.message).join('\n');
    expect(satir).toMatch(/fişi .*iptal edildi/);
    expect(satir).not.toMatch(/kesilmemişti|vazgeçilen/);
    expect((await ode(o.id, o.total)).status).toBe(200);
  });

  it('fişin sonucu bu arada başka yoldan yazıldıysa bellekteki uyarı kalkar; "Anladım" 409 demez', async () => {
    const { o, f } = await gecOdendi();
    await bozuk({ fiscal_receipts: 'update' }, () => odendi(f));
    kos(`update fiscal_receipts set status = 'fis_iptal' where id = '${f.id}'`);
    expect(await uyarisi(f.id)).toMatchObject({ kod: 'K-301' });
    expect((await anladim(f.id)).status).toBe(200);
    expect(await uyarisi(f.id)).toBeUndefined();
    expect((await ode(o.id, o.total)).status).toBe(200);
  });

  // Müşteriye geri verilen para "ödendi" diye yazılmasın: hatırlanan artık iptaldir, cihaz bir daha söylemese de o işlenir
  describe.each([
    ['bekleyen sepet', async () => { const o = await adisyon(); return { o, f: await gonder(o.id) }; }],
    ['iptal sayılan sepet', () => gecOdendi()],
  ] as const)('%s: fiş iptali de yazılamadı', (_ad, kur) => {
    const ikisiDe = async () => {
      const { o, f } = await kur();
      await bozuk({ payments: 'insert', fiscal_receipts: 'update' }, () => {
        odendi(f);
        expect(() => fisIptal(f)).toThrow();
      });
      expect(await ode(o.id, o.total)).toMatchObject({ status: 409, json: { code: 'okc_alindi' } });
      return { o, f };
    };
    const iptalYazildi = async (o: OrderDTO, f: Fis) => {
      expect(await uyarisi(f.id)).toBeUndefined();
      expect(await fis(o.id, f.id)).toMatchObject({ status: 'fis_iptal', uyari: null });
      expect(await oku(o.id)).toMatchObject({ status: 'acik', paid: 0 });
      odendi(await gonder(o.id));
      expect(await oku(o.id)).toMatchObject({ status: 'kapali', paid: o.total });
    };

    it('dosya açılınca iptal kendiliğinden yazılır; adisyon açık kalır, cihaza yeniden gider', async () => {
      const { o, f } = await ikisiDe();
      expect(para.bellegiYazdir()).toBe(true);
      await iptalYazildi(o, f);
    });

    it('o arada yinelenen "ödendi" iptalin önüne geçmez', async () => {
      const { o, f } = await ikisiDe();
      await bozuk({ payments: 'insert', fiscal_receipts: 'update' }, () => odendi(f));
      odendi(f);
      await iptalYazildi(o, f);
    });

    it('"Anladım" iptali yazar, elle işlenecek tutar bırakmaz', async () => {
      const { o, f } = await ikisiDe();
      await bozuk({ fiscal_receipts: 'update' }, async () => {
        expect(await anladim(f.id)).toMatchObject({ status: 409, json: { code: 'okc_uyari_yazilamiyor' } });
      });
      expect((await anladim(f.id)).status).toBe(200);
      await iptalYazildi(o, f);
    });
  });

  it('Token bulutunun bildirimi yalnız bellekteyse "alındı" denmez (503): bulut yeniden gönderince yazılır, uyarı o sırada da görünür', async () => {
    const once = process.env.TOKENX_WEBHOOK_SECRET;
    process.env.TOKENX_WEBHOOK_SECRET = 'deneme-gizli-anahtar-0001';
    try {
      const { o, f } = await gecOdendi();
      const bildir = () =>
        h.call('', 'POST', '/public/okc/tokenx/webhook', { operation: 'BASKET_COMPLETED', data: { basketID: f.id, status: 0, zNo: 7, receiptNo: 41, paymentItems: [{ type: 3, amount: f.amount }] } }, { authorization: `Bearer ${process.env.TOKENX_WEBHOOK_SECRET}` });
      await bozuk({ fiscal_receipts: 'update' }, async () => {
        for (let i = 0; i < 2; i++) expect((await bildir()).status).toBe(503);
        expect(await uyarisi(f.id)).toMatchObject({ kod: 'K-301' });
      });
      expect((await bildir()).status).toBe(200);
      expect(para.bellekteMi(f.id)).toBe(false);
      expect((await fis(o.id, f.id)).uyari).toMatchObject({ kod: 'K-301', acik: true });
      expect((await bildir()).status).toBe(200);
      await anladim(f.id);
    } finally {
      if (once == null) delete process.env.TOKENX_WEBHOOK_SECRET;
      else process.env.TOKENX_WEBHOOK_SECRET = once;
    }
  });

  // "Ödendi" yazılmıştı, bellekte bir şey yoktu: iptal unutulursa müşteriye dönen para adisyonda ödenmiş kalırdı
  it.each(['fis_iptal', 'odendi'] as const)('ödemesi yazılmış fişin iptali yazılamazsa hatırlanır (%s)', async (sonra) => {
    const o = await adisyon();
    const f = await gonder(o.id);
    odendi(f);
    expect((await oku(o.id)).status).toBe('kapali');
    await bozuk({ fiscal_receipts: 'update' }, async () => {
      expect(() => fisIptal(f)).toThrow();
      // Para alınmış ve yazılmıştı: "cihazda alındı, yazılamadı" (K-301) denmez
      expect(await uyarisi(f.id)).toBeUndefined();
      expect(para.bellegiYazdir()).toBe(false);
    });
    // O arada yinelenen "ödendi" iptalin önüne geçmez
    if (sonra === 'odendi') odendi(f);
    else expect(para.bellegiYazdir()).toBe(true);
    expect(await fis(o.id, f.id)).toMatchObject({ status: 'fis_iptal', uyari: null });
    expect(await oku(o.id)).toMatchObject({ status: 'acik', paid: 0 });
    expect(para.bellegiYazdir()).toBe(true);
  });

  it('kablolu Token: yazılamayan fiş iptali cihaz bir daha söylemese de işlenir', async () => {
    const { kabloSale } = await import('../server/okc/token-kablo-servis');
    const o = await adisyon();
    const f = await gonder(o.id);
    odendi(f);
    kos(`update fiscal_receipts set provider = 'tokenkablo' where id = '${f.id}'`);
    await bozuk({ fiscal_receipts: 'update' }, () => expect(() => kabloSale({ basketID: f.id, status: 99 })).toThrow());
    expect(para.bellegiYazdir()).toBe(true);
    expect(await oku(o.id)).toMatchObject({ status: 'acik', paid: 0 });
  });

  it('fiş iptali de yazılamıyorsa uyarı ve kilit durur (kişi bakar)', async () => {
    const { o, f } = await gecOdendi();
    await bozuk({ fiscal_receipts: 'update' }, async () => {
      odendi(f);
      expect(() => fisIptal(f)).toThrow();
      expect(await uyarisi(f.id)).toMatchObject({ kod: 'K-301' });
      expect(await ode(o.id, o.total)).toMatchObject({ status: 409, json: { code: 'okc_alindi' } });
    });
    fisIptal(f);
    expect(await uyarisi(f.id)).toBeUndefined();
  });
});

describe('Cihaza giden sepet "kaydedilmedi" denmez', () => {
  const doldur = async (is: () => Promise<void>) => {
    const sq = db.sqlite as unknown as { pragma: (s: string, o?: { simple: boolean }) => number };
    sq.pragma(`max_page_count = ${Number(sq.pragma('page_count', { simple: true }))}`);
    try {
      await is();
    } finally {
      sq.pragma('max_page_count = 1073741823');
    }
  };

  it('gönderimin denetim satırı sepetle aynı işlemde: biri yazılamazsa sepet de yazılmaz, cihaza gitmez', async () => {
    const o = await adisyon();
    await bozuk({ audit_log: 'insert' }, async () => {
      expect((await h.call('kasa', 'POST', `/okc/orders/${o.id}/send`, {})).status).toBe(500);
    });
    expect(await h.ok<Fis[]>('kasa', 'GET', `/okc/orders/${o.id}/receipts`)).toEqual([]);
  });

  it('disk dolduğunda "yazılmadı" yalnız bütün işi tek işlem olan uçta söylenir', async (ctx) => {
    // Tarayıcı demosunun veritabanı bellekte: dolmaz
    if (ctx.task.file.projectName === 'sqljs') ctx.skip();
    const o = await adisyon();
    await doldur(async () => {
      let satis: { status: number; json: Yanit } | null = null;
      for (let i = 0; i < 200 && !satis; i++) {
        const r = await h.call<Yanit>('kasa', 'POST', '/customers', { name: `Deneme ${i}`, note: 'x'.repeat(200) });
        if (r.status !== 200) satis = r;
      }
      expect(satis).toMatchObject({ status: 500, json: { kod: 'K-101', yazilmadi: true } });
      const g = await h.call<Yanit>('kasa', 'POST', `/okc/orders/${o.id}/send`, { requestId: 'deneme-kimlik-1' });
      if (g.status === 500) {
        expect(g.json).toMatchObject({ kod: 'K-101' });
        expect(g.json.yazilmadi).toBeUndefined();
      }
    });
  });
});

describe('Yazarkasası kapalı şube (Türkiye dışı mağaza)', () => {
  const MAGAZA = { v: 1, ulke: 'KE', isTuru: 'perakende', sektor: 'ev_yasam', paraBirimi: 'KES', yerel: 'en-KE', kesir: 0, dil: 'en', ozellikler: ['barkod', 'stok', 'iade'] };
  const boot = async () => (await h.ok<BootstrapDTO>('garson', 'GET', '/bootstrap')).integrations.okc;

  it('açık uyarı kaybolmaz: açılış verisi söyler, okunur ve kapatılır; uyarı yoksa alan gitmez, cihazın öbür uçları kapalı', async () => {
    const { f } = await k301();
    expect(await uyarisi(f.id)).toBeDefined();
    expect(await boot()).not.toHaveProperty('paraUyarisi');
    const ayar = await import('../server/lib/settings');
    ayar.setSyncState('panel.profil', { uygulanan: MAGAZA, bekleyen: null, at: Date.now() });
    try {
      expect((await h.call('garson', 'GET', '/okc/status')).status).toBe(403);
      expect(await boot()).toMatchObject({ paraUyarisi: true });
      for (const u of await uyarilar()) await anladim(u.id, 'patron');
      expect(await uyarilar()).toEqual([]);
      expect(await boot()).not.toHaveProperty('paraUyarisi');
    } finally {
      ayar.setSyncState('panel.profil', { uygulanan: null, bekleyen: null, at: Date.now() });
    }
  });
});

describe('Cihazın ham hata metni', () => {
  it('yanıta, olaya, fişe ve "Son hata"ya gövdesiz ve adressiz çıkar; hata numarası ve cümle kalır', async () => {
    const { providerFor } = await import('../server/okc/providers');
    const p = providerFor('simulator')! as unknown as { capabilities: { transport: string }; send: (r: unknown) => Promise<void> };
    const once = { transport: p.capabilities.transport, send: p.send };
    p.capabilities.transport = 'push';
    p.send = () => Promise.reject(new Error('Token isteği başarısız (HTTP 500): {"customer":"Deneme Kişi","phone":"0500 000 00 00"} https://ornek.invalid/api?token=abc123'));
    try {
      const o = await adisyon();
      const r = await h.call<Yanit>('kasa', 'POST', `/okc/orders/${o.id}/send`, {});
      expect(r.status).toBe(502);
      const [f] = await h.ok<Fis[]>('kasa', 'GET', `/okc/orders/${o.id}/receipts`);
      const son = (await h.ok<{ lastError: { message: string } | null }>('patron', 'GET', '/okc/status')).lastError;
      const metinler = [r.json.error, f!.error, son?.message, olaylar.find((e) => e.kind === 'okc.error')?.message];
      for (const m of metinler) {
        expect(m).toContain('Token isteği başarısız (HTTP 500)');
        expect(m).not.toMatch(/Deneme Kişi|0500|ornek\.invalid|abc123|[{}]/);
      }
    } finally {
      p.capabilities.transport = once.transport;
      p.send = once.send;
    }
  });

  it('kısa cümleler olduğu gibi, program hatası kasiyere gösterilmez', async () => {
    const { cihazMetni } = await import('../server/okc/cihaz-metni');
    for (const m of ['Cihaz 20 sn içinde yanıt vermedi', 'HATA 0x21', 'Cihazda gün sonu sürüyor', 'Token’a ulaşılamadı: connect ECONNREFUSED 10.0.0.5:4567'])
      expect(cihazMetni(m)).toBe(m);
    expect(cihazMetni('<html><body><h1>502 Bad Gateway</h1></body></html>')).toBe('502 Bad Gateway');
    expect(cihazMetni('Yanıt okunamadı\n    at parse (/opt/app/x.js:1:2)')).toBe('Yanıt okunamadı');
    expect(cihazMetni('{"a":1}')).toBe('cihaz nedenini bildirmedi');
    expect(cihazMetni('a'.repeat(20).concat(' ').repeat(40)).length).toBeLessThanOrEqual(240);
  });
});

it('yetkili PIN’iyle kasiyer kapatır (kayıtta onaylayan)', async () => {
  const { f } = await k301();
  expect((await h.call('kasa', 'POST', `/okc/para-uyarilari/${f.id}/onay`, { approverPin: PINS.mudur })).status).toBe(200);
});

describe('Gün sonunun açık adisyon listesi', () => {
  it('parası cihazda alınmış adisyonla da açılır: uyarı açıkken ve "Anladım"dan sonra nedeniyle elle kapatılacaklarda', async () => {
    const { o, f } = await k301();
    const satir = async () => (await h.ok<{ orders: { id: string; manual: { code: string } | null }[] }>('patron', 'GET', '/cash/open-orders')).orders.find((x) => x.id === o.id);
    expect((await satir())?.manual?.code).toBe('okc_alindi');
    expect((await anladim(f.id)).status).toBe(200);
    expect((await satir())?.manual?.code).toBe('okc_alindi');
    expect((await ode(o.id, o.total, 'kart', { elle: true })).status).toBe(200);
    expect(await satir()).toBeUndefined();
  });
});
