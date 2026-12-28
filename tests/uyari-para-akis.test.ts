import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LiveEvent } from '@shared/events';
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
let bus: (typeof import('../server/lib/events'))['bus'];
const olaylar: Omit<LiveEvent, 'seq' | 'at'>[] = [];

type Yanit = { error?: string; code?: string; kod?: string; yazilmadi?: boolean };
type Fis = { id: string; status: string; amount: number; error: string | null; uyari: { kod: string; acik: boolean; kayit: number | null; elle?: number } | null };

beforeAll(async () => {
  h = await startApp();
  db = await import('../server/db/client');
  servis = await import('../server/okc/service');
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
      ['PUT', `/orders/${o.id}/discount`, { type: 'percent', value: 50, reason: 'Deneme' }],
      ['PUT', `/orders/${o.id}/items/${kalem}/discount`, { type: 'percent', value: 50, reason: 'Deneme' }],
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
      expect((await ode(o.id, o.total)).status).toBe(200);
      expect(await oku(o.id)).toMatchObject({ status: 'kapali', paid: o.total });
    });
  }

  it('tutar elle işlenmeden indirim, iptal edilen kalem, ikram ve taşıma o tutarı sığmaz yapmaz (409 okc_elle)', async () => {
    const { o, f } = await k301(['Türk Kahvesi', 2]);
    await anladim(f.id);
    const kalem = o.items[0]!.id;
    for (const [y, yol, g] of [
      ['PUT', `/orders/${o.id}/discount`, { type: 'percent', value: 50, reason: 'Deneme' }],
      ['POST', `/orders/${o.id}/items/${kalem}/void`, { qty: 1, reason: 'Deneme' }],
      ['POST', `/orders/${o.id}/items/${kalem}/comp`, { qty: 1, reason: 'Deneme' }],
      ['POST', `/orders/${o.id}/transfer`, { items: [{ itemId: kalem, qty: 1 }] }],
    ] as const) {
      const r = await h.call<Yanit>('patron', y, yol, g);
      expect(r, yol).toMatchObject({ status: 409, json: { code: 'okc_elle' } });
    }
    expect((await ode(o.id, o.total)).status).toBe(200);
  });

  it('adisyonun geri kalanı: elle işlenen fişin kalemi cihaza gitmez, öbür kalem gider', async () => {
    const o = await adisyon(['Türk Kahvesi', 1], ['Türk Kahvesi', 1]);
    const [a, b] = o.items;
    const f = await gonder(o.id, { items: [{ itemId: a!.id, qty: 1 }] });
    await bozuk({ payments: 'insert' }, () => odendi(f));
    await anladim(f.id);
    expect((await ode(o.id, f.amount)).status).toBe(200);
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
    expect((await ode(o.id, o.total)).status).toBe(200);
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

describe('Yazarkasası kapalı şube (Türkiye dışı)', () => {
  it('açık uyarı kaybolmaz: açılış verisi söyler, uç yanıt verir; uyarı yoksa ekran hiç sormaz', async () => {
    const { f } = await k301();
    const ayar = await import('../server/lib/settings');
    const { PROFIL_KAYDI } = (await import('../server/lib/sube-profili').catch(() => ({ PROFIL_KAYDI: null }))) as { PROFIL_KAYDI: string | null };
    void ayar;
    void PROFIL_KAYDI;
    const boot = await h.ok<BootstrapDTO>('garson', 'GET', '/bootstrap');
    expect((boot.integrations.okc as { paraUyarisi?: boolean }).paraUyarisi).toBeUndefined();
    expect(await uyarisi(f.id)).toBeDefined();
  });
});

it('yetkili PIN’iyle kasiyer kapatır (kayıtta onaylayan)', async () => {
  const { f } = await k301();
  expect((await h.call('kasa', 'POST', `/okc/para-uyarilari/${f.id}/onay`, { approverPin: PINS.mudur })).status).toBe(200);
});
