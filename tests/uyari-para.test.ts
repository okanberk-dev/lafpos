import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LiveEvent } from '@shared/events';
import type { OrderDTO } from '@shared/types';
import { type Harness, PINS, startApp } from './harness';

/**
 * Yazarkasada alınan ama adisyona yazılamayan ödeme (K-301) ve eksik ödemeyle kapanan fiş (K-302): uyarı bir yetkili
 * kapatana kadar durur, sayfa ve kasa programı yeniden açılınca kaybolmaz, ikinci kez para alınmaz. Cihaz eğitim cihazı;
 * adlar ve tutarlar uydurma
 */
let h: Harness;
let db: typeof import('../server/db/client');
let servis: typeof import('../server/okc/service');
const olaylar: Omit<LiveEvent, 'seq' | 'at'>[] = [];

type Uyari = { id: string; orderId: string; no: number | null; kod: string; at: number; tutar: number | null; kayit: number | null };
type Fis = { id: string; status: string; amount: number; error: string | null; uyari: { kod: string; acik: boolean; kayit: number | null } | null };

beforeAll(async () => {
  h = await startApp();
  db = await import('../server/db/client');
  servis = await import('../server/okc/service');
  const { bus } = await import('../server/lib/events');
  bus.on('event', (e: LiveEvent) => void olaylar.push(e));
  await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
  await h.ok('patron', 'PUT', '/okc/settings', { provider: 'simulator', mode: 'anlik' });
}, 60_000);
afterAll(() => h.cleanup());
beforeEach(() => {
  olaylar.length = 0;
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

const kos = (s: string) => db.db.run(sql.raw(s));
/** Ham veritabanı hatası: iletide ekrana çıkmaması gereken metin var */
const GIZLI = 'gizli ayrinti Ayşe Deneme 0532 000 00 00';
const bozuk = async (tablolar: Record<string, string>, is: () => unknown) => {
  for (const [ad, olay] of Object.entries(tablolar)) kos(`create trigger boz_${ad} before ${olay} on ${ad} begin select raise(abort, '${GIZLI}'); end`);
  try {
    await is();
  } finally {
    for (const ad of Object.keys(tablolar)) kos(`drop trigger boz_${ad}`);
  }
};

async function adisyon(ad = 'Türk Kahvesi', qty = 1) {
  const o = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah' });
  const p = h.boot.products.find((x) => x.name === ad)!;
  return h.ok<OrderDTO>('kasa', 'POST', `/orders/${o.id}/items`, { items: [{ productId: p.id, qty }] });
}
const gonder = async (orderId: string) => (await h.ok<{ receipt: Fis }>('kasa', 'POST', `/okc/orders/${orderId}/send`, {})).receipt;
const odendi = (f: Fis, amount = f.amount) => servis.applySale(f.id, { basketID: f.id, status: 0, zNo: 7, receiptNo: 41, paymentItems: [{ type: 3, amount }] }, 'simulator');
const uyarilar = (kim = 'garson') => h.ok<Uyari[]>(kim, 'GET', '/okc/para-uyarilari');
const fisler = (orderId: string) => h.ok<Fis[]>('kasa', 'GET', `/okc/orders/${orderId}/receipts`);
const denetim = () => h.ok<{ action: string; orderId: string | null; message: string; severity: string; approverName?: string | null }[]>('patron', 'GET', '/admin/audit?limit=1000');
const kart = () => h.boot.paymentMethods.find((m) => m.kind === 'kart')!.id;
const ode = (o: OrderDTO, ek: Record<string, unknown> = {}) => h.call<{ error?: string; code?: string; kod?: string }>('kasa', 'POST', `/orders/${o.id}/payments`, { methodId: kart(), amount: o.total, ...ek });

/** K-301'e düşmüş adisyon */
async function yazilamayan(ne: 'ham' | 'kural' = 'ham') {
  const o = await adisyon();
  const f = await gonder(o.id);
  if (ne === 'ham') await bozuk({ payments: 'insert' }, () => odendi(f));
  else {
    kos(`update orders set status = 'kapali' where id = '${o.id}'`);
    odendi(f);
    kos(`update orders set status = 'acik' where id = '${o.id}'`);
  }
  return { o, f };
}

describe('K-301: ödeme cihazda alındı, adisyona yazılamadı', () => {
  it('uyarı her ekrana gider: kod, adisyon no ve kayıt no; ham hata metni hiçbir yere sızmaz', async () => {
    const { o, f } = await yazilamayan();
    const u = (await uyarilar()).find((x) => x.id === f.id)!;
    expect(u).toMatchObject({ orderId: o.id, no: o.no, kod: 'K-301', tutar: o.total, kapali: false });
    expect(u.kayit).toEqual(expect.any(Number));

    const e = olaylar.filter((x) => x.kind === 'okc.error' && x.orderId === o.id);
    expect(e).toHaveLength(1);
    expect(e[0]).toMatchObject({ topic: 'okc', kod: 'K-301', no: o.no, kayit: u.kayit });
    expect(e[0].message).toBe(`Ödeme cihazda ALINDI, adisyona yazılamadı. Yeniden almayın; yöneticiyi çağırın. (K-301, kayıt ${u.kayit})`);

    const fis = (await fisler(o.id))[0];
    expect(fis).toMatchObject({ status: 'hata', uyari: { kod: 'K-301', acik: true, kayit: u.kayit }, error: "Ödeme alındı ama AsilPOS'a işlenemedi: kasa programında bir sorun oldu" });
    const satirlar = (await denetim()).filter((a) => a.orderId === o.id && a.action === 'okc.apply_failed');
    expect(satirlar).toHaveLength(1);
    expect(satirlar[0].severity).toBe('alarm');
    expect(JSON.stringify([olaylar, fis, satirlar, u])).not.toMatch(/gizli|Ayşe|0532|trigger/i);

    // Asıl neden hata kaydında, telefon numarası maskeli
    const kayitlar = (await h.ok<{ satirlar: { id: number; ileti: string; yer: string; ayrinti: string }[] }>('patron', 'GET', '/admin/hata-kaydi')).satirlar;
    const satir = kayitlar.find((s) => s.id === u.kayit)!;
    expect(satir.ayrinti).toMatch(/^K-301 · /);
    expect(satir.ileti).toContain('gizli ayrinti');
    expect(satir.ileti).not.toContain('0532 000');
  });

  it('iş kuralının nedeni olduğu gibi kalır', async () => {
    const { o } = await yazilamayan('kural');
    expect((await fisler(o.id))[0].error).toMatch(/^Ödeme alındı ama AsilPOS'a işlenemedi: .*açık değil/i);
  });

  it('aynı sonuç yeniden gelince ne ikinci uyarı ne ikinci ödeme olur', async () => {
    const { o, f } = await yazilamayan();
    odendi(f);
    odendi(f);
    expect(olaylar.filter((x) => x.kind === 'okc.error')).toHaveLength(1);
    expect((await uyarilar()).filter((x) => x.orderId === o.id)).toHaveLength(1);
    expect((await h.ok<OrderDTO>('kasa', 'GET', `/orders/${o.id}`)).payments.filter((p) => !p.refundedAt)).toHaveLength(0);
  });

  it('ikinci kez para alınmaz: elle ödeme, cihaza yeniden gönderme, ikramla kapama ve fişteki kalemi taşıma 409', async () => {
    const { o } = await yazilamayan();
    const r = await ode(o);
    expect(r).toMatchObject({ status: 409, json: { code: 'okc_alindi', kod: 'K-301', error: 'Bu adisyonun ödemesi cihazda ALINDI ama yazılamadı. Uyarısı kapatılmadan adisyon değişmez; yeniden almayın.' } });
    expect(await h.call('kasa', 'POST', `/okc/orders/${o.id}/send`, {})).toMatchObject({ status: 409, json: { code: 'okc_alindi', kod: 'K-301' } });
    expect(await h.call('patron', 'POST', `/orders/${o.id}/comp`, { kind: 'ikram', reason: 'Deneme' })).toMatchObject({ status: 409 });
    expect(await h.call('patron', 'POST', `/orders/${o.id}/transfer`, { items: [{ itemId: o.items[0].id, qty: 1 }] })).toMatchObject({ status: 409 });
    expect((await h.ok<OrderDTO>('kasa', 'GET', `/orders/${o.id}`)).payments).toHaveLength(0);
  });

  it('kasiyer tek başına kapatamaz; yetkili PIN’iyle kapanır, denetim kaydına yazılır ve ödeme elle işlenebilir', async () => {
    const { o, f } = await yazilamayan();
    const red = await h.call<{ code: string }>('kasa', 'POST', `/okc/para-uyarilari/${f.id}/onay`, {});
    expect(red).toMatchObject({ status: 403, json: { code: 'approval_required', permission: 'odeme.iade', konu: 'paraUyari.onayNedeni' } });
    expect((await uyarilar()).some((x) => x.id === f.id)).toBe(true);

    olaylar.length = 0;
    const kalan = await h.ok<Uyari[]>('kasa', 'POST', `/okc/para-uyarilari/${f.id}/onay`, { approverPin: PINS.mudur });
    expect(kalan.some((x) => x.id === f.id)).toBe(false);
    expect(olaylar.some((x) => x.topic === 'okc' && x.orderId === o.id)).toBe(true);
    const satir = (await denetim()).filter((a) => a.action === 'okc.uyari_onay' && a.orderId === o.id);
    expect(satir).toHaveLength(1);
    expect(satir[0].message).toBe(`#${o.no} adisyonun yazarkasa uyarısı (K-301) kapatıldı`);
    expect((await fisler(o.id))[0]).toMatchObject({ status: 'hata', uyari: { kod: 'K-301', acik: false } });

    // İkinci dokunuş (başka ekran): kayıt tekrarlanmaz
    await h.ok('mudur', 'POST', `/okc/para-uyarilari/${f.id}/onay`, {});
    expect((await denetim()).filter((a) => a.action === 'okc.uyari_onay' && a.orderId === o.id)).toHaveLength(1);

    expect((await ode(o, { elle: true })).status).toBe(200);
    expect(await h.ok<OrderDTO>('kasa', 'GET', `/orders/${o.id}`)).toMatchObject({ status: 'kapali', paid: o.total });
  });

  it('kasa programı yeniden açılınca uyarı durur', async (ctx) => {
    // Tarayıcı demosunun veritabanı bellekte
    if (ctx.task.file.projectName === 'sqljs') ctx.skip();
    const { f } = await yazilamayan();
    vi.resetModules();
    const { createApp } = await import('../server/app');
    const r = await createApp().request('/api/okc/para-uyarilari', { headers: { authorization: `Bearer ${h.tokens.garson}` } });
    expect(((await r.json()) as Uyari[]).some((x) => x.id === f.id && x.kod === 'K-301')).toBe(true);
  });

  it('fiş cihazda iptal edilince uyarı biter', async () => {
    const { o, f } = await yazilamayan();
    servis.applySale(f.id, { basketID: f.id, status: 99 }, 'simulator');
    expect((await uyarilar()).some((x) => x.id === f.id)).toBe(false);
    expect((await fisler(o.id))[0]).toMatchObject({ status: 'fis_iptal', uyari: null });
    expect((await ode(o)).status).toBe(200);
  });

  it('iptal sayılan sepete geç gelen "ödendi" de K-301: ödeme alınmaz, kalem taşınmaz', async () => {
    const o = await adisyon();
    const f = await gonder(o.id);
    await h.ok('kasa', 'POST', `/okc/receipts/${f.id}/cancel`, {});
    odendi(f);
    odendi(f);
    expect((await uyarilar()).filter((x) => x.orderId === o.id)).toMatchObject([{ kod: 'K-301', no: o.no }]);
    expect(olaylar.filter((x) => x.kind === 'okc.error' && x.orderId === o.id)).toMatchObject([{ kod: 'K-301', no: o.no }]);
    expect((await ode(o)).json).toMatchObject({ code: 'okc_alindi' });
    expect(await h.call('patron', 'POST', `/orders/${o.id}/transfer`, { items: [{ itemId: o.items[0].id, qty: 1 }] })).toMatchObject({ status: 409 });
  });

  it('adisyon başka adisyonla birleşmez: uyarısı kapatılmadan hesabı değişmez, uyarı yerinde kalır', async () => {
    const { o, f } = await yazilamayan();
    const hedef = await adisyon();
    expect(await h.call('patron', 'POST', `/orders/${hedef.id}/merge`, { sourceOrderId: o.id })).toMatchObject({ status: 409, json: { code: 'okc_alindi' } });
    expect((await uyarilar()).find((x) => x.id === f.id)).toMatchObject({ orderId: o.id, no: o.no });
  });
});

describe('Kayıt dosyasına yazılamıyorken', () => {
  it('uyarı bellekte tutulur, bir kez yayılır, kapatılamaz; dosya açılınca ödeme kendiliğinden yazılır ve uyarı biter', async () => {
    const o = await adisyon();
    const f = await gonder(o.id);
    const kayitOnce = db.db.get<{ n: number }>(sql.raw('select count(*) as n from audit_log'))!.n;
    await bozuk({ payments: 'insert', fiscal_receipts: 'update' }, async () => {
      odendi(f);
      odendi(f);
      odendi(f);
      expect(olaylar.filter((x) => x.kind === 'okc.error')).toMatchObject([{ kod: 'K-301', no: o.no }]);
      expect((await uyarilar()).filter((x) => x.id === f.id)).toHaveLength(1);
      expect((await fisler(o.id))[0].uyari).toMatchObject({ kod: 'K-301', acik: true });
      expect(await h.call('patron', 'POST', `/okc/para-uyarilari/${f.id}/onay`, {})).toMatchObject({ status: 409, json: { code: 'okc_uyari_yazilamiyor' } });
      // Fiş hâlâ bekliyor: ödeme alınmaz
      expect((await ode(o)).status).toBe(409);
      // Yarım kayıt kalmaz: işlem geri alındı
      expect(db.db.get<{ n: number }>(sql.raw('select count(*) as n from audit_log'))!.n).toBe(kayitOnce);
    });
    odendi(f);
    expect(await h.ok<OrderDTO>('kasa', 'GET', `/orders/${o.id}`)).toMatchObject({ status: 'kapali', paid: o.total });
    expect((await uyarilar()).some((x) => x.id === f.id)).toBe(false);
  });
});

describe('K-302: fiş eksik ödemeyle kapandı', () => {
  it('uyarı eksik tutarı söyler, kalanı almak engellenmez, adisyon kapanınca kendiliğinden biter', async () => {
    const o = await adisyon('Türk Kahvesi', 2);
    const f = await gonder(o.id);
    servis.applySale(f.id, { basketID: f.id, status: 0, zNo: 7, receiptNo: 42, paymentItems: [{ type: 3, amount: f.amount - 1000 }] }, 'simulator');
    expect((await uyarilar()).find((x) => x.id === f.id)).toMatchObject({ kod: 'K-302', no: o.no, tutar: 1000 });
    expect(olaylar.find((x) => x.kind === 'okc.error')).toMatchObject({ kod: 'K-302', no: o.no, message: expect.stringContaining('ödemesiz kapandı; adisyonu kontrol edin') });
    expect((await ode(o, { amount: 1000 })).status).toBe(200);
    expect((await uyarilar()).some((x) => x.id === f.id)).toBe(false);
  });

  it('kasiyer kendisi kapatabilir, garson yetkili ister', async () => {
    const o = await adisyon('Türk Kahvesi', 2);
    const f = await gonder(o.id);
    servis.applySale(f.id, { basketID: f.id, status: 0, zNo: 7, receiptNo: 43, paymentItems: [{ type: 3, amount: f.amount - 1000 }] }, 'simulator');
    expect(await h.call('garson', 'POST', `/okc/para-uyarilari/${f.id}/onay`, {})).toMatchObject({ status: 403, json: { code: 'approval_required' } });
    await h.ok('kasa', 'POST', `/okc/para-uyarilari/${f.id}/onay`, {});
    expect((await uyarilar()).some((x) => x.id === f.id)).toBe(false);
  });
});

describe('Uyumluluk', () => {
  it('eski sürümün yazdığı hata fişi (uyarı alanı yok) uyarı açmaz ve ödemeyi engellemez', async () => {
    const { o, f } = await yazilamayan();
    kos(`update fiscal_receipts set result = '${JSON.stringify({ status: 'paid', payments: [] })}' where id = '${f.id}'`);
    expect((await uyarilar()).some((x) => x.id === f.id)).toBe(false);
    expect((await fisler(o.id))[0].uyari).toBeNull();
    expect((await ode(o)).status).toBe(200);
  });

  it('oturumsuz ekran (müşteri ekranı) listeyi okuyamaz', async () => {
    expect((await h.call('', 'GET', '/okc/para-uyarilari')).status).toBe(401);
  });
});
