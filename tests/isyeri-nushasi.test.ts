import { isValidElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { LiveEvent } from '@shared/events';
import { afterPaymentParts, afterPaymentPrints, bankEodSlipHere } from '@shared/odeme-fisi';
import type { BootstrapDTO, OrderDTO } from '@shared/types';
import { type ClaimedStoreCopy, type StoreCopyApi, storeCopyQueue } from '../src/lib/store-copies';
import { type Harness, startApp } from './harness';

/**
 * Cihaz ödemesinin işyeri nüshası sunucuda bekler (docs/04-YAZARKASA.md §4.1, server/okc/store-copy.ts): kasa ekranı
 * ödeme anında kapalıysa ya da canlı bağlantı (SSE) kopuksa nüsha kaybolmaz; ekran açılınca ya da bağlantı yeniden
 * kurulunca bekleyenleri sorar ve her birini tam bir kez basar. Aynı nüshayı iki sekme ya da iki cihaz isterse yalnız
 * biri alır (sunucuda atomik alma)
 */

type Receipt = { id: string; status: string; amount: number; receiptNo: number | null; zNo: number | null; paymentIds?: string[] };
type Sent = { receipt: Receipt; order: OrderDTO };

let h: Harness;
// Kurulum (göçler, kurulum verisi, beş oturum) yoğun makinede 10 sn'yi aşabiliyor
beforeAll(async () => {
  h = await startApp();
  await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
  await h.ok('patron', 'PUT', '/okc/settings', { provider: 'simulator', mode: 'anlik' });
}, 60_000);
afterAll(() => h.cleanup());

const db = async () => {
  const { db, schema } = await import('../server/db/client');
  const { eq } = await import('drizzle-orm');
  return { db, schema, eq };
};

const newOrder = async (qty = 2) => {
  const product = h.boot.products.find((p) => p.name === 'Türk Kahvesi')!;
  const o = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah' });
  return h.ok<OrderDTO>('kasa', 'POST', `/orders/${o.id}/items`, { items: [{ productId: product.id, qty }] });
};

/** Kasa ekranından (nüsha basan ekran) sepeti gönderir ve eğitim cihazında öder; SSE dinleyen yok: olay kaçar */
const paidOnDevice = async (o: OrderDTO, opts: { storeCopy?: boolean; items?: { itemId: string; qty: number }[] | null; type?: number } = {}) => {
  const sent = await h.ok<Sent>('kasa', 'POST', `/okc/orders/${o.id}/send`, { items: opts.items ?? null, storeCopy: opts.storeCopy ?? true });
  const done = await h.ok<Receipt>('kasa', 'POST', `/okc/simulator/baskets/${sent.receipt.id}/pay`, { payments: [{ type: opts.type ?? 3, amount: sent.receipt.amount }] });
  expect(done.status).toBe('tamamlandi');
  return done;
};

const pending = (who = 'kasa') => h.ok<{ id: string; orderId: string }[]>(who, 'GET', '/okc/store-copies');

/** Ekranın uçları (src/lib/after-payment.tsx › storeCopyApi ile aynı kural): 409 copy_taken "başkası aldı" demektir */
const apiFor = (who: string, calls: string[] = []): StoreCopyApi => ({
  pending: () => pending(who),
  claim: async (id) => {
    calls.push(`claim:${id}`);
    const r = await h.call<ClaimedStoreCopy & { code?: string }>(who, 'POST', `/okc/store-copies/${id}/claim`, {});
    if (r.status === 409 && r.json.code === 'copy_taken') return null;
    if (r.status !== 200) throw new Error(`claim ${r.status}`);
    return r.json;
  },
  printed: async (id, claim) => {
    calls.push(`printed:${id}`);
    const r = await h.call<{ code?: string }>(who, 'POST', `/okc/store-copies/${id}/printed`, { claim });
    if (r.status === 409 && r.json.code === 'copy_taken') return;
    if (r.status !== 200) throw new Error(`printed ${r.status}`);
  },
  birak: async (id, claim) => {
    await h.ok(who, 'POST', `/okc/store-copies/${id}/birak`, { claim });
  },
});

/** Kasa ekranı: bastıklarını sayar (yazıcı) */
const screen = (who = 'kasa') => {
  const printed: ClaimedStoreCopy[] = [];
  const calls: string[] = [];
  const queue = storeCopyQueue(apiFor(who, calls), async (copies) => {
    printed.push(...copies);
  });
  return { queue, printed, calls };
};

/**
 * Ekranın modülü (src/lib/after-payment.tsx): kararı (`deviceCopyHere`, `eodSlipHere`) ve basılan kâğıtlar
 * (`printStoreCopies`, `printAfterPayment`) testte de kendisi. Arayüz modülü (DOM ve JSX; tsconfig'te yok) fis.test.ts
 * gibi çalışma anında yüklenir; `printEach` sahtesi her kâğıdı çizip başlığını `papers`a yazar, ekranın adresi `host`
 */
interface ScreenModule {
  deviceCopyHere: (boot: BootstrapDTO) => boolean;
  eodSlipHere: (boot: BootstrapDTO) => boolean;
  printStoreCopies: (boot: BootstrapDTO, copies: ClaimedStoreCopy[]) => Promise<void>;
  printAfterPayment: (opts: { key: string; boot: BootstrapDTO; order: OrderDTO; payments: { id: string; methodName: string; amount: number; tip: number }[] }) => void;
}
const AFTER_PAYMENT = '../src/lib/after-payment';
const papers: string[] = [];
/** Bu kâğıtta yazıcı yanıt vermez (başlığıyla) */
const susan = { baslik: null as string | null };
const host = { hostname: 'localhost' };
const paperTitle = (part: ReactNode) => {
  const html = isValidElement(part) ? renderToStaticMarkup(part) : '';
  return /<div class="rc-title">([^<]*)<\/div>/.exec(html)?.[1] ?? '?';
};
const screenModule = async (): Promise<ScreenModule> => {
  vi.stubGlobal('window', { location: host });
  vi.doMock('../src/lib/print', async (importOriginal) => ({
    ...(await importOriginal<Record<string, unknown>>()),
    printEach: async (parts: ReactNode[]) => {
      for (const ad of parts.map(paperTitle)) {
        if (susan.baslik === ad) throw new Error('yazıcı');
        papers.push(ad);
      }
    },
  }));
  return (await import(/* @vite-ignore */ AFTER_PAYMENT)) as ScreenModule;
};
/** Fiş yazıcılı kasa ekranının açılış verisi, nüsha ayarlarıyla */
const kasaBoot = (boot: BootstrapDTO, receiptStoreCopy = boot.settings.receiptStoreCopy, receiptInfoSlip = boot.settings.receiptInfoSlip): BootstrapDTO => ({
  ...boot,
  settings: { ...boot.settings, receiptStoreCopy, receiptInfoSlip },
  integrations: { ...boot.integrations, receiptPrinter: true },
});
afterEach(() => {
  vi.unstubAllGlobals();
  host.hostname = 'localhost';
  papers.length = 0;
  susan.baslik = null;
});

const audits = async (receiptId: string) => {
  const { db: d, schema, eq } = await db();
  return d.select().from(schema.auditLog).where(eq(schema.auditLog.entityId, receiptId)).all();
};

describe('işyeri nüshası sunucuda bekler', () => {
  it('okc.paid olayı fişin kimliğini taşır', async () => {
    const { bus } = await import('../server/lib/events');
    const events: LiveEvent[] = [];
    const on = (e: LiveEvent) => events.push(e);
    bus.on('event', on);
    const o = await newOrder();
    const r = await paidOnDevice(o);
    bus.off('event', on);
    expect(events.find((e) => e.kind === 'okc.paid' && e.orderId === o.id)?.receiptId).toBe(r.id);
    // Bu testin nüshası sonraki testlere kalmasın
    await screen().queue.sync();
  });

  it('SSE kopukken ödenen nüsha ekran açılınca tam bir kez basılır; yenilenen ekran ikinci kez basmaz', async () => {
    const o = await newOrder();
    const r = await paidOnDevice(o);
    expect((await pending()).map((p) => p.id)).toEqual([r.id]);

    const first = screen();
    await first.queue.sync();
    expect(first.printed).toHaveLength(1);
    const copy = first.printed[0]!;
    expect(copy.receiptId).toBe(r.id);
    expect(copy.order.no).toBe(o.no);
    expect(copy.device.receiptNo).toBe(r.receiptNo);
    expect(copy.payments.map((p) => p.amount)).toEqual([o.total]);
    expect(copy.at).toBeGreaterThan(0);

    // Aynı ekran yeniden sorar, sayfa yenilenir (yeni sıra), bağlantı yeniden kurulur: basılan nüsha bir daha gelmez
    await first.queue.sync();
    const reloaded = screen();
    await reloaded.queue.sync();
    await reloaded.queue.onEvent({ topic: 'okc', kind: 'okc.paid', receiptId: r.id });
    expect(first.printed).toHaveLength(1);
    expect(reloaded.printed).toHaveLength(0);
    expect(await pending()).toEqual([]);

    // Denetim kaydı: basıldı (kasiyerin adıyla)
    const log = await audits(r.id);
    const basilan = log.filter((a) => a.action !== 'okc.send');
    expect(basilan.map((a) => a.action)).toEqual(['okc.store_copy']);
    expect(basilan[0]!.message).toContain(`#${o.no} adisyonun işyeri nüshası`);
    expect(basilan[0]!.message).toContain('basıldı');
  });

  it('canlı olaydaki fiş doğrudan alınır (liste sorulmaz), basılır ve basıldı denir', async () => {
    const o = await newOrder();
    const r = await paidOnDevice(o);
    const s = screen();
    await s.queue.onEvent({ topic: 'okc', kind: 'okc.paid', receiptId: r.id });
    expect(s.printed.map((c) => c.receiptId)).toEqual([r.id]);
    expect(s.calls).toEqual([`claim:${r.id}`, `printed:${r.id}`]);
    // Aynı olay ikinci kez gelirse sunucuya bile gidilmez
    await s.queue.onEvent({ topic: 'okc', kind: 'okc.paid', receiptId: r.id });
    expect(s.calls).toHaveLength(2);
    expect(s.printed).toHaveLength(1);
  });

  it('iki istemci aynı anda sorunca yalnız biri alır (iki sekme, iki cihaz)', async () => {
    const o = await newOrder();
    const r = await paidOnDevice(o);
    const [a, b] = await Promise.all([
      h.call<{ code?: string }>('kasa', 'POST', `/okc/store-copies/${r.id}/claim`, {}),
      h.call<{ code?: string }>('mudur', 'POST', `/okc/store-copies/${r.id}/claim`, {}),
    ]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    expect((a.status === 409 ? a : b).json.code).toBe('copy_taken');
    // Alınan nüsha başkasına görünmez; alan basıp onaylar
    expect(await pending()).toEqual([]);
    const winner = (a.status === 200 ? a : b).json as unknown as ClaimedStoreCopy;
    await h.ok(a.status === 200 ? 'kasa' : 'mudur', 'POST', `/okc/store-copies/${r.id}/printed`, { claim: winner.claim });

    // Ekranlar bir arada: sekme, ikinci sekme ve öteki cihaz aynı anda açılıp sorar
    const o2 = await newOrder();
    const r2 = await paidOnDevice(o2);
    const screens = [screen('kasa'), screen('kasa'), screen('mudur')];
    await Promise.all(screens.map((s) => s.queue.sync()));
    expect(screens.flatMap((s) => s.printed.map((c) => c.receiptId))).toEqual([r2.id]);
  });

  it('basıldıktan sonra listede yok; yeniden alınamaz, onayın tekrarı kaydı tekrarlamaz', async () => {
    const o = await newOrder();
    const r = await paidOnDevice(o);
    const claimed = await h.ok<ClaimedStoreCopy>('kasa', 'POST', `/okc/store-copies/${r.id}/claim`, {});
    expect(await pending()).toEqual([]);
    await h.ok('kasa', 'POST', `/okc/store-copies/${r.id}/printed`, { claim: claimed.claim });
    await h.ok('kasa', 'POST', `/okc/store-copies/${r.id}/printed`, { claim: claimed.claim });
    expect(await pending()).toEqual([]);
    const again = await h.call<{ code: string }>('kasa', 'POST', `/okc/store-copies/${r.id}/claim`, {});
    expect(again.status).toBe(409);
    expect(again.json.code).toBe('copy_taken');
    // Başka anahtarla "basıldı" denmez
    expect((await h.call<{ code: string }>('kasa', 'POST', `/okc/store-copies/${r.id}/printed`, { claim: 'baskasi' })).json.code).toBe('copy_taken');
    expect((await audits(r.id)).filter((a) => a.action === 'okc.store_copy')).toHaveLength(1);
  });

  it('eski olay (receiptId’siz) sorun çıkarmaz: bekleyenler sorulur, basılan bir daha basılmaz', async () => {
    const o = await newOrder();
    const r = await paidOnDevice(o);
    const s = screen();
    const old: Pick<LiveEvent, 'topic' | 'kind' | 'orderId'> = { topic: 'okc', kind: 'okc.paid', orderId: o.id };
    await s.queue.onEvent(old);
    expect(s.printed.map((c) => c.receiptId)).toEqual([r.id]);
    await s.queue.onEvent(old);
    await s.queue.onEvent({ topic: 'okc', kind: 'okc.paid', receiptId: '' });
    expect(s.printed).toHaveLength(1);
    // Başka olaylar nüshaya dokunmaz
    expect(s.queue.onEvent({ topic: 'okc', kind: 'okc.sent' })).toBeNull();
    expect(s.queue.onEvent({ topic: 'orders', kind: 'okc.paid' })).toBeNull();
  });

  it('kalem kalem iki cihaz ödemesi: her fişin nüshası kendi ödemesiyle, birer kez', async () => {
    const o = await newOrder(2);
    const item = o.items[0]!;
    const first = await paidOnDevice(o, { items: [{ itemId: item.id, qty: 1 }], type: 1 });
    const second = await paidOnDevice(o, { items: [{ itemId: item.id, qty: 1 }], type: 3 });
    const s = screen();
    await s.queue.sync();
    expect(s.printed.map((c) => c.receiptId)).toEqual([first.id, second.id]);
    expect(s.printed.map((c) => c.payments.map((p) => p.amount))).toEqual([[first.amount], [second.amount]]);
    expect(s.printed.map((c) => c.payments.map((p) => p.methodName))).toEqual([['Nakit'], [expect.stringMatching(/kart/i)]]);
  });

  it('kör kasa: kasiyer kapanan adisyonun dökümünü görmez ama nüsha bu fişin ödemesini yazar', async () => {
    const o = await newOrder();
    const r = await paidOnDevice(o);
    const copy = await h.ok<ClaimedStoreCopy>('kasa', 'POST', `/okc/store-copies/${r.id}/claim`, {});
    expect(copy.order.status).toBe('kapali');
    expect(copy.order.payments).toEqual([]);
    expect(copy.payments.map((p) => p.amount)).toEqual([o.total]);
    await h.ok('kasa', 'POST', `/okc/store-copies/${r.id}/printed`, { claim: copy.claim });
  });

  it('alınıp basıldı denmeyen nüsha süresi dolunca yeniden verilir; eski anahtar artık geçmez', async () => {
    const { STORE_COPY_LEASE_MS } = await import('../server/okc/store-copy');
    const o = await newOrder();
    const r = await paidOnDevice(o);
    // Ekran nüshayı aldı ve basarken kapandı
    const lost = await h.ok<ClaimedStoreCopy>('kasa', 'POST', `/okc/store-copies/${r.id}/claim`, {});
    expect(await pending()).toEqual([]);
    const { db: d, schema, eq } = await db();
    d.update(schema.fiscalReceipts)
      .set({ storeCopyAt: Date.now() - STORE_COPY_LEASE_MS - 1000 })
      .where(eq(schema.fiscalReceipts.id, r.id))
      .run();
    expect((await pending()).map((p) => p.id)).toEqual([r.id]);
    const s = screen();
    await s.queue.sync();
    expect(s.printed.map((c) => c.receiptId)).toEqual([r.id]);
    expect((await h.call<{ code: string }>('kasa', 'POST', `/okc/store-copies/${r.id}/printed`, { claim: lost.claim })).json.code).toBe('copy_taken');
    const log = await audits(r.id);
    expect(log.map((a) => a.message).join('\n')).toMatch(/yeniden basılıyor/);
  });

  it('basamayan ekran nüshayı geri bırakır: hemen yeniden verilir, "basıldı" ve "iki kez basılmış olabilir" yazılmaz; eski anahtar geçmez', async () => {
    const o = await newOrder();
    const r = await paidOnDevice(o);
    const al = () => h.ok<ClaimedStoreCopy>('kasa', 'POST', `/okc/store-copies/${r.id}/claim`);
    const ilk = await al();
    expect((await h.call('kasa', 'POST', `/okc/store-copies/${r.id}/birak`, { claim: 'baska' })).status).toBe(200);
    expect(await pending(), 'başkasının anahtarı bırakmaz').toEqual([]);
    await h.ok('kasa', 'POST', `/okc/store-copies/${r.id}/birak`, { claim: ilk.claim });
    expect((await pending()).map((p) => p.id)).toEqual([r.id]);
    expect((await h.call('kasa', 'POST', `/okc/store-copies/${r.id}/printed`, { claim: ilk.claim })).status).toBe(409);
    const ikinci = await al();
    expect((await audits(r.id)).filter((a) => a.action === 'okc.store_copy')).toEqual([]);
    await h.ok('kasa', 'POST', `/okc/store-copies/${r.id}/printed`, { claim: ikinci.claim });
    // Basılmış nüsha geri bırakılamaz
    await h.ok('kasa', 'POST', `/okc/store-copies/${r.id}/birak`, { claim: ikinci.claim });
    expect(await pending()).toEqual([]);
    expect((await audits(r.id)).filter((a) => a.action === 'okc.store_copy')).toHaveLength(1);
  });

  it('yarıda kalan basım bırakılınca denetim kaydına yazılır ve öbür kasa ekranlarına haber gider', async () => {
    const o = await newOrder();
    const r = await paidOnDevice(o);
    const ilk = await h.ok<ClaimedStoreCopy>('kasa', 'POST', `/okc/store-copies/${r.id}/claim`);
    const { bus } = await import('../server/lib/events');
    const olaylar: string[] = [];
    const dinle = (e: LiveEvent) => void olaylar.push(e.kind);
    bus.on('event', dinle);
    // Tutmayan anahtar ne yazar ne haber verir
    await h.ok('kasa', 'POST', `/okc/store-copies/${r.id}/birak`, { claim: 'baska', yarim: true });
    expect(olaylar).toEqual([]);
    await h.ok('kasa', 'POST', `/okc/store-copies/${r.id}/birak`, { claim: ilk.claim, yarim: true });
    bus.off('event', dinle);
    expect(olaylar).toEqual(['okc.store_copy_bekliyor']);
    const kayit = (await audits(r.id)).filter((a) => a.action === 'okc.store_copy');
    expect(kayit).toHaveLength(1);
    expect(kayit[0]!.message).toContain('yarıda kaldı');
    await screen().queue.sync();
    expect(await pending()).toEqual([]);
  });

  it('istenmeyen nüsha beklemez: telefondan (nüsha basmayan ekrandan) giden sepet, fişi iptal edilen ödeme', async () => {
    const phone = await paidOnDevice(await newOrder(), { storeCopy: false });
    const voided = await paidOnDevice(await newOrder());
    await h.ok('mudur', 'POST', `/okc/simulator/baskets/${voided.id}/cancel`, { voidReceipt: true });
    const ids = (await pending()).map((p) => p.id);
    expect(ids).not.toContain(phone.id);
    expect(ids).not.toContain(voided.id);
    expect((await h.call<{ code: string }>('kasa', 'POST', `/okc/store-copies/${phone.id}/claim`, {})).json.code).toBe('copy_taken');
  });

  it('iki nüsha ayarı da kapalıysa ya da ödeme kapanmış güne aitse nüsha verilmez', async () => {
    const r = await paidOnDevice(await newOrder());
    await h.ok('patron', 'PUT', '/admin/settings', { receiptStoreCopy: false, receiptInfoSlip: false });
    // Denetim kaydı iki ayarı da Yönetim'deki adıyla yazar (Fiş yazıcısı kartı); müşteri nüshası eskiden "Müşteriye bilgi fişi"
    const changed = (await h.ok<{ message: string }[]>('patron', 'GET', '/admin/audit?limit=5')).find((a) => a.message.includes('ayarları değiştirdi'))?.message;
    expect(changed).toContain('Ödeme sonrası işyeri nüshası');
    expect(changed).toContain('Ödeme sonrası müşteri nüshası');
    expect(await pending()).toEqual([]);
    expect((await h.call<{ code: string }>('kasa', 'POST', `/okc/store-copies/${r.id}/claim`, {})).json.code).toBe('copy_taken');
    await h.ok('patron', 'PUT', '/admin/settings', { receiptStoreCopy: true, receiptInfoSlip: true });
    expect((await pending()).map((p) => p.id)).toEqual([r.id]);
    // Ödeme açık günden önceye düştü (gün kapanıp yenisi açıldı): eski günün nüshası basılmaz
    const { db: d, schema, eq } = await db();
    d.update(schema.fiscalReceipts).set({ completedAt: 1 }).where(eq(schema.fiscalReceipts.id, r.id)).run();
    expect(await pending()).toEqual([]);
  });

  it('işyeri nüshası kapalı, müşteri nüshası açık: nüsha yine bekler, ekran yalnız müşteri nüshasını basar', async () => {
    // Eskiden yalnız işyeri nüshası ayarına bakılıyordu: o kapalıyken cihaz ödemesinin müşteri nüshası hiç çıkmıyordu
    await h.ok('patron', 'PUT', '/admin/settings', { receiptStoreCopy: false, receiptInfoSlip: true });
    try {
      const o = await newOrder();
      const r = await paidOnDevice(o);
      expect((await pending()).map((p) => p.id)).toEqual([r.id]);
      // Ekran (src/lib/after-payment.tsx) açılış verisindeki ayarlarla karar verir: nüshayı alır, yalnız müşteri nüshasını basar
      const boot = kasaBoot(await h.ok<BootstrapDTO>('kasa', 'GET', '/bootstrap'));
      expect(boot.settings).toMatchObject({ receiptStoreCopy: false, receiptInfoSlip: true });
      const ekran = await screenModule();
      expect(ekran.deviceCopyHere(boot)).toBe(true);
      const queue = storeCopyQueue(apiFor('kasa'), (copies) => ekran.printStoreCopies(boot, copies));
      await queue.sync();
      expect(papers).toEqual(['MÜŞTERİ NÜSHASI']);
      expect(await pending()).toEqual([]);
      // Denetim kaydı basılan kâğıdın adıyla
      const log = await audits(r.id);
      expect(log.filter((a) => a.action !== 'okc.send').map((a) => a.message)).toEqual([expect.stringContaining(`#${o.no} adisyonun müşteri nüshası`)]);
    } finally {
      await h.ok('patron', 'PUT', '/admin/settings', { receiptStoreCopy: true, receiptInfoSlip: true });
    }
  });

  it('yetki sunucuda: ödeme alamayan kişi nüshayı göremez, alamaz', async () => {
    const r = await paidOnDevice(await newOrder());
    expect((await h.call('garson', 'GET', '/okc/store-copies')).status).toBe(403);
    expect((await h.call('garson', 'POST', `/okc/store-copies/${r.id}/claim`, {})).status).toBe(403);
    expect((await h.call('garson', 'POST', `/okc/store-copies/${r.id}/printed`, { claim: 'x' })).status).toBe(403);
    await screen().queue.sync();
  });
});

describe('ekran hangi kâğıdı basar (shared/odeme-fisi.ts)', () => {
  const kasa = { printer: true, kasaScreen: true };
  const parts = (receiptStoreCopy: boolean, receiptInfoSlip: boolean, at = kasa) => afterPaymentParts(afterPaymentPrints({ settings: { receiptStoreCopy, receiptInfoSlip }, ...at }));

  it('her kâğıt kendi ayarıyla, önce müşteri nüshası; cihaz nüshası ikisinden biri açıkken alınır', () => {
    expect(parts(true, true)).toEqual(['musteri', 'isyeri']);
    // İşyeri nüshası kapalı, müşteri nüshası açık: ekran cihaz ödemesinin nüshasını alır (`deviceCopyHere`), yalnız müşteri nüshasını basar
    expect(parts(false, true)).toEqual(['musteri']);
    expect(parts(true, false)).toEqual(['isyeri']);
    expect(parts(false, false)).toEqual([]);
    // Yazıcısız ya da kasa dışı ekran hiçbirini basmaz (nüsha almaz)
    expect(parts(true, true, { printer: false, kasaScreen: true })).toEqual([]);
    expect(parts(true, true, { printer: true, kasaScreen: false })).toEqual([]);
  });

  it('Pavo gün sonu kâğıdı nüsha ayarlarına bağlı değil: fiş yazıcılı kasa ekranında, Pavo bağlıyken', () => {
    // Eskiden işyeri nüshası kapalıyken gün sonu kâğıdı da hiç çıkmıyordu; kendi ayarını sunucu denetler (takeEodSlip)
    expect(bankEodSlipHere({ ...kasa, provider: 'pavo' })).toBe(true);
    expect(bankEodSlipHere({ ...kasa, provider: 'simulator' })).toBe(false);
    expect(bankEodSlipHere({ ...kasa, provider: 'kapali' })).toBe(false);
    expect(bankEodSlipHere({ printer: false, kasaScreen: true, provider: 'pavo' })).toBe(false);
    expect(bankEodSlipHere({ printer: true, kasaScreen: false, provider: 'pavo' })).toBe(false);
  });
});

describe('ekranın kararı ve kâğıtları (src/lib/after-payment.tsx)', () => {
  /** Alınmış iki cihaz ödemesi nüshası (sunucunun verdiği biçimde) */
  const claimed = async (): Promise<ClaimedStoreCopy[]> =>
    Promise.all(
      ['r1', 'r2'].map(async (receiptId, i) => {
        const order = await newOrder(1);
        return { receiptId, claim: `k-${receiptId}`, order, payments: [{ id: `p${i}`, methodName: 'Nakit', amount: order.total, tip: 0, userName: 'Kasa' }], device: { receiptNo: i + 1, zNo: 1, docKind: 'okc_fis', docId: null }, at: Date.now() };
      }),
    );

  it('cihaz ödemesinin nüshasını iki nüshadan biri açıkken alır, her kâğıdı kendi ayarıyla basar', async () => {
    // Eskiden yalnız işyeri nüshası ayarına bakılıyordu: o kapalıyken nüsha alınmıyor, açıkken işyeri nüshası hep basılıyordu
    const ekran = await screenModule();
    const copies = await claimed();
    const cases: [boolean, boolean, string[]][] = [
      [true, true, ['MÜŞTERİ NÜSHASI', 'İŞYERİ NÜSHASI', 'MÜŞTERİ NÜSHASI', 'İŞYERİ NÜSHASI']],
      [false, true, ['MÜŞTERİ NÜSHASI', 'MÜŞTERİ NÜSHASI']],
      [true, false, ['İŞYERİ NÜSHASI', 'İŞYERİ NÜSHASI']],
    ];
    for (const [storeCopy, infoSlip, want] of cases) {
      const boot = kasaBoot(h.boot, storeCopy, infoSlip);
      expect(ekran.deviceCopyHere(boot)).toBe(true);
      papers.length = 0;
      await ekran.printStoreCopies(boot, copies);
      expect(papers).toEqual(want);
    }
    expect(ekran.deviceCopyHere(kasaBoot(h.boot, false, false))).toBe(false);
    // Yazıcısız kasa ekranı ve kasa dışı ekran (telefon, LAN adresi) nüsha almaz
    expect(ekran.deviceCopyHere({ ...kasaBoot(h.boot, true, true), integrations: { ...h.boot.integrations, receiptPrinter: false } })).toBe(false);
    host.hostname = '192.168.1.20';
    expect(ekran.deviceCopyHere(kasaBoot(h.boot, true, true))).toBe(false);
  });

  it('müşteri nüshası çıktıktan sonra yazıcı susarsa yeniden denemede yalnız işyeri nüshası basılır', async () => {
    const ekran = await screenModule();
    const [bir] = await claimed();
    const nusha = { ...bir!, receiptId: 'r-yarim' };
    const boot = kasaBoot(h.boot, true, true);
    susan.baslik = 'İŞYERİ NÜSHASI';
    await expect(ekran.printStoreCopies(boot, [nusha])).rejects.toThrow('yazıcı');
    await expect(ekran.printStoreCopies(boot, [nusha])).rejects.toThrow('yazıcı');
    expect(papers).toEqual(['MÜŞTERİ NÜSHASI']);
    susan.baslik = null;
    await ekran.printStoreCopies(boot, [nusha]);
    expect(papers).toEqual(['MÜŞTERİ NÜSHASI', 'İŞYERİ NÜSHASI']);
  });

  it("AsilPOS'ta alınan ödemenin kâğıtları da kendi ayarıyla", async () => {
    const ekran = await screenModule();
    const order = await newOrder(1);
    const payments = [{ id: 'p-asilpos', methodName: 'Nakit', amount: order.total, tip: 0 }];
    ekran.printAfterPayment({ key: 'odeme-1', boot: kasaBoot(h.boot, false, true), order, payments });
    expect(papers).toEqual(['MÜŞTERİ NÜSHASI']);
    papers.length = 0;
    ekran.printAfterPayment({ key: 'odeme-2', boot: kasaBoot(h.boot, true, false), order, payments });
    expect(papers).toEqual(['İŞYERİ NÜSHASI']);
  });

  it('Pavo gün sonu kâğıdı nüsha ayarlarına bakmaz: fiş yazıcılı kasa ekranında, Pavo bağlıyken', async () => {
    // Eskiden işyeri nüshası kapalıyken gün sonu kâğıdı da hiç çıkmıyordu (`useBankEodSlip` bunu sorar)
    const ekran = await screenModule();
    const withProvider = (boot: BootstrapDTO, provider: BootstrapDTO['integrations']['okc']['provider']): BootstrapDTO => ({ ...boot, integrations: { ...boot.integrations, okc: { ...boot.integrations.okc, provider } } });
    expect(ekran.eodSlipHere(withProvider(kasaBoot(h.boot, false, false), 'pavo'))).toBe(true);
    expect(ekran.eodSlipHere(withProvider(kasaBoot(h.boot, true, true), 'simulator'))).toBe(false);
    expect(ekran.eodSlipHere(withProvider({ ...h.boot, integrations: { ...h.boot.integrations, receiptPrinter: false } }, 'pavo'))).toBe(false);
    host.hostname = '192.168.1.20';
    expect(ekran.eodSlipHere(withProvider(kasaBoot(h.boot, true, true), 'pavo'))).toBe(false);
  });
});

describe('ekranın nüsha sırası (sunucu sahtesiyle)', () => {
  /** Bekleyenler ve atomik alma; `grant` süresi dolan nüshayı yeniden verir */
  const fakeServer = () => {
    const waiting: string[] = [];
    const calls: string[] = [];
    let failConfirm = 0;
    let failRelease = 0;
    let failList = 0;
    const api: StoreCopyApi = {
      pending: async () => {
        calls.push('pending');
        if (failList > 0) {
          failList -= 1;
          throw new Error('ağ');
        }
        return waiting.map((id) => ({ id }));
      },
      claim: async (id) => {
        calls.push(`claim:${id}`);
        const i = waiting.indexOf(id);
        if (i < 0) return null;
        waiting.splice(i, 1);
        return { receiptId: id, claim: `k-${id}` } as ClaimedStoreCopy;
      },
      printed: async (id) => {
        calls.push(`printed:${id}`);
        if (failConfirm > 0) {
          failConfirm -= 1;
          throw new Error('ağ');
        }
      },
      birak: async (id) => {
        calls.push(`birak:${id}`);
        if (failRelease > 0) {
          failRelease -= 1;
          throw new Error('ağ');
        }
        waiting.push(id);
      },
    };
    return {
      api,
      calls,
      grant: (id: string) => waiting.push(id),
      failConfirmOnce: () => (failConfirm = 1),
      failRelease: (n: number) => (failRelease = n),
      failList: (n: number) => (failList = n),
    };
  };

  it('yazdırılamayan nüshanın onayı gitmez; sunucu yeniden verince basılır', async () => {
    const srv = fakeServer();
    let broken = true;
    const printed: string[] = [];
    const q = storeCopyQueue(srv.api, async (copies) => {
      if (broken) throw new Error('yazıcı');
      printed.push(...copies.map((c) => c.receiptId));
    });
    srv.grant('a');
    await q.sync();
    expect(srv.calls).not.toContain('printed:a');
    broken = false;
    srv.grant('a');
    await q.sync();
    expect(printed).toEqual(['a']);
    expect(srv.calls.filter((c) => c === 'printed:a')).toHaveLength(1);
  });

  it('yazıcıya ulaşılamıyorsa: nüsha geri bırakılır, kalanlar denenmez, bir dakika sonra kendiliğinden yeniden; yazıcı dönünce her biri bir kez', async () => {
    vi.useFakeTimers();
    try {
      const srv = fakeServer();
      let kapali = true;
      const denenen: string[] = [];
      const soylenen: string[] = [];
      const q = storeCopyQueue(
        srv.api,
        async ([c]) => {
          denenen.push(c!.receiptId);
          if (kapali) throw new Error('yazıcı kapalı');
        },
        { yaziciYok: () => true, yenidenMs: 60_000, hata: (id) => void soylenen.push(id) },
      );
      srv.grant('a');
      srv.grant('b');
      await q.sync();
      expect(denenen).toEqual(['a']);
      expect(srv.calls.filter((c) => /^(claim|birak|printed)/.test(c))).toEqual(['claim:a', 'birak:a']);
      await vi.advanceTimersByTimeAsync(60_000);
      expect(denenen).toEqual(['a', 'b']);
      kapali = false;
      await vi.advanceTimersByTimeAsync(60_000);
      expect(denenen.slice(2).sort()).toEqual(['a', 'b']);
      expect(srv.calls.filter((c) => c.startsWith('printed')).sort()).toEqual(['printed:a', 'printed:b']);
      expect(soylenen.sort()).toEqual(['a', 'b']);
      // Bekleyen kalmadı: ekran bir daha sormaz; kapatılan ekranın saati de durur
      const sayi = srv.calls.length;
      await vi.advanceTimersByTimeAsync(600_000);
      expect(srv.calls.length).toBe(sayi);
      kapali = true;
      srv.grant('c');
      await q.sync();
      q.dur();
      const son = srv.calls.length;
      await vi.advanceTimersByTimeAsync(600_000);
      expect(srv.calls.length).toBe(son);
    } finally {
      vi.useRealTimers();
    }
  });

  /** Dakikada bir yeniden deneyen ekran; `durum` yazıcının hatası (null: basıyor) */
  const denemeli = (srv: ReturnType<typeof fakeServer>, durum: { hata: string | null }, deneme?: Map<string, number>) => {
    const denenen: string[] = [];
    const soylenen: string[] = [];
    const q = storeCopyQueue(
      srv.api,
      async ([c]) => {
        denenen.push(c!.receiptId);
        if (durum.hata) throw new Error(durum.hata);
      },
      {
        yaziciYok: (e) => (e as Error).message !== 'çizim',
        kagitKesinCikmadi: (e) => (e as Error).message === 'kapalı',
        yenidenMs: 60_000,
        deneme,
        hata: (id, _e, birakti) => void soylenen.push(`${id}:${birakti ? 'bıraktı' : 'dener'}`),
      },
    );
    return { q, denenen, soylenen };
  };

  it('bırakma ya da liste isteği düşse de yeniden deneme durmaz; yazıcı dönünce nüsha bir kez basılır', async () => {
    vi.useFakeTimers();
    try {
      for (const dusen of ['bırakma', 'liste', 'alma'] as const) {
        const srv = fakeServer();
        const durum = { hata: 'kapalı' as string | null };
        const alma = srv.api.claim;
        const { q, denenen } = denemeli(srv, durum);
        srv.grant('a');
        if (dusen === 'bırakma') srv.failRelease(2);
        if (dusen === 'alma') srv.api.claim = () => Promise.reject(new Error('ağ'));
        await q.sync();
        srv.api.claim = alma;
        durum.hata = null;
        if (dusen === 'liste') srv.failList(2);
        await vi.advanceTimersByTimeAsync(5 * 60_000);
        expect(srv.calls.filter((c) => c.startsWith('printed')), dusen).toEqual(['printed:a']);
        expect(denenen.length, dusen).toBe(dusen === 'alma' ? 1 : 2);
        const sayi = srv.calls.length;
        await vi.advanceTimersByTimeAsync(10 * 60_000);
        expect(srv.calls.length, `${dusen}: iş bitince sormaz`).toBe(sayi);
        q.dur();
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it('yazıcı kâğıdı yarıda bırakıyorsa en çok üç kez denenir, sonra söylenip bırakılır; öbür nüshalar sürer', async () => {
    vi.useFakeTimers();
    try {
      const srv = fakeServer();
      const durum = { hata: 'yarım' as string | null };
      const sayac = new Map<string, number>();
      const { q, denenen, soylenen } = denemeli(srv, durum, sayac);
      srv.grant('a');
      await q.sync();
      await vi.advanceTimersByTimeAsync(60 * 60_000);
      expect(denenen).toEqual(['a', 'a', 'a']);
      expect(soylenen).toEqual(['a:dener', 'a:bıraktı']);
      durum.hata = null;
      srv.grant('b');
      await q.sync();
      expect(denenen.slice(3)).toEqual(['b']);
      q.dur();
      // Kilit açılınca kuyruk yeniden kurulur: bırakılan nüsha (kasiyer elle bastı) kendiliğinden bir daha çıkmaz
      const sonra = denemeli(srv, durum, sayac);
      await sonra.q.acilis();
      await vi.advanceTimersByTimeAsync(10 * 60_000);
      expect(sonra.denenen).toEqual([]);
      sonra.q.dur();
    } finally {
      vi.useRealTimers();
    }
  });

  it('yanıtı kaybolan alma: sunucunun iki dakikalık süresi dolunca nüsha yine sorulur; açılışta da', async () => {
    vi.useFakeTimers();
    try {
      for (const acilis of [false, true]) {
        const srv = fakeServer();
        const alma = srv.api.claim;
        const { q, denenen } = denemeli(srv, { hata: null });
        if (acilis) {
          // Önceki ekran aldı ve kapandı: süre bu ekran açıldıktan sonra dolar
          setTimeout(() => srv.grant('a'), 110_000);
          await q.acilis();
        } else {
          srv.grant('a');
          srv.api.claim = async (id) => {
            await alma(id);
            setTimeout(() => srv.grant(id), 120_000);
            throw new Error('ağ');
          };
          await q.sync();
          srv.api.claim = alma;
        }
        await vi.advanceTimersByTimeAsync(5 * 60_000);
        expect(denenen, String(acilis)).toEqual(['a']);
        const sayi = srv.calls.length;
        await vi.advanceTimersByTimeAsync(10 * 60_000);
        expect(srv.calls.length).toBe(sayi);
        q.dur();
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it('başka ekran nüshayı bıraktı: bu ekran da bir dakika sonra sorar (bırakan ekran kapanmış olabilir)', async () => {
    vi.useFakeTimers();
    try {
      const srv = fakeServer();
      const { q, denenen } = denemeli(srv, { hata: null });
      srv.grant('a');
      await q.onEvent({ topic: 'okc', kind: 'okc.store_copy_bekliyor' });
      expect(denenen).toEqual([]);
      await vi.advanceTimersByTimeAsync(60_000);
      expect(denenen).toEqual(['a']);
      q.dur();
    } finally {
      vi.useRealTimers();
    }
  });

  it('onayı ulaşmayan nüsha yeniden basılmaz, onay sonraki turda yeniden gider', async () => {
    const srv = fakeServer();
    const printed: string[] = [];
    const q = storeCopyQueue(srv.api, async (copies) => {
      printed.push(...copies.map((c) => c.receiptId));
    });
    srv.failConfirmOnce();
    srv.grant('a');
    await q.sync();
    // Sunucu süresi dolunca aynı nüshayı yeniden verse de bu sekme basmaz (zaten bastı), onayı yeniden gönderir
    srv.grant('a');
    await q.sync();
    expect(printed).toEqual(['a']);
    expect(srv.calls.filter((c) => c === 'printed:a')).toHaveLength(2);
    expect(srv.calls.filter((c) => c === 'claim:a')).toHaveLength(1);
  });

  it('görünmeyen sekme nüsha almaz (yazdıramaz); görünür olunca alır ve basar', async () => {
    const srv = fakeServer();
    let visible = false;
    const printed: string[] = [];
    const q = storeCopyQueue(
      srv.api,
      async (copies) => {
        printed.push(...copies.map((c) => c.receiptId));
      },
      { ready: () => visible },
    );
    srv.grant('a');
    await q.onEvent({ topic: 'okc', kind: 'okc.paid', receiptId: 'a' });
    await q.sync();
    expect(srv.calls.filter((c) => c.startsWith('claim'))).toEqual([]);
    expect(printed).toEqual([]);
    visible = true;
    await q.sync();
    expect(printed).toEqual(['a']);
  });

  it('işler sırayla: yazdırmalar üst üste binmez, art arda sorgular birleşir', async () => {
    const srv = fakeServer();
    let busy = false;
    let overlap = false;
    const printed: string[][] = [];
    const q = storeCopyQueue(srv.api, async (copies) => {
      if (busy) overlap = true;
      busy = true;
      await new Promise((ok) => setTimeout(ok, 5));
      printed.push(copies.map((c) => c.receiptId));
      busy = false;
    });
    srv.grant('a');
    srv.grant('b');
    // Açılış, bağlantının kurulması ve iki olay aynı anda
    await Promise.all([q.sync(), q.sync(), q.sync(), q.onEvent({ topic: 'okc', kind: 'okc.paid', receiptId: 'b' }), q.onEvent({ topic: 'okc', kind: 'okc.paid', receiptId: 'c' })]);
    expect(overlap).toBe(false);
    // Bekleyen iki nüsha tek sorguda, sırayla (basılan hemen onaylanır); b ikinci kez basılmaz, c'yi başka ekran almıştı
    expect(printed).toEqual([['a'], ['b']]);
    expect(srv.calls.filter((c) => c === 'pending')).toHaveLength(1);
  });
});
