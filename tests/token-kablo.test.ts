import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { amountForItems, itemPayLines } from '@shared/order-calc';
import type { OrderDTO } from '@shared/types';
import { deviceRoute, type DeviceRouteInput } from '@shared/odeme-fisi';
import { KOPRU_PS1 } from '../server/okc/token-kablo-kopru';
import { type BridgeProcess, commandLine, parseBridgeLine, parseFiscalInfo, TokenKablo, wireBasket } from '../server/okc/token-kablo';
import { NO_PRINTER_HINT } from '../server/lib/yazici';
import { type Harness, startApp } from './harness';

// "Kurulumu yap" testte indirme yapmaz: Visual C++ ve Token kütüphanesi kurulu sayılır (gerçek kurulum Windows'ta,
// token-surucu.yml); gerisi (köprü, cihaz, ayar, fiş yazıcısı) sahte köprüyle gerçek yoldan
vi.mock('../server/okc/token-kablo-kurulum', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../server/okc/token-kablo-kurulum')>()),
  ensureVcRuntime: async () => false,
  ensureDll: async () => false,
}));

/**
 * Token kablolu (TokenX Connect Wire): köprünün satır protokolü, cihaz durumu, sepet ve sonuç; sahte köprüyle uçtan uca
 * (kablo takılınca kendiliğinden kurulum, nakit ve yemek kartı ödemesi, cihazın sepeti işleyememesi). Gerçek köprü
 * PowerShell'de Token'ın DLL'iyle çalışır (Windows kasa); sahtesi aynı satırları konuşur.
 */

const FISCAL = JSON.stringify({
  businessMode: 0,
  sections: [
    { sectionNo: 1, name: 'GIDA', taxPercent: 1000, type: 0 },
    { sectionNo: 2, name: 'ICECEK', taxPercent: 2000, type: 0 },
    { sectionNo: 4, name: 'SU', taxPercent: 100, type: 0 },
  ],
  paymentAppInfo: [67, 1002, 1004],
});

/** Sahte köprü: komut satırlarını okur, Token kütüphanesi gibi yanıt verir */
class FakeBridge extends EventEmitter implements BridgeProcess {
  stdout = new PassThrough();
  stderr = new PassThrough();
  baskets: Record<string, unknown>[] = [];
  /** `basket` komutunun yanıtı: '1' gitti, '0' gitmedi; `reject` ardından 9 tipli paket */
  basketReply: '1' | '0' | 'reject' = '1';
  index = '1';
  fiscal: string | null = FISCAL;
  /** Cihazdan kısım okuma sayısı (satıştaki onarım en sık 60 sn'de bir okur) */
  fiscalCalls = 0;
  stdin = {
    write: (s: string) => {
      for (const line of s.split('\n').filter(Boolean)) {
        const [id, cmd, b64] = line.split('\t');
        const body = b64 ? Buffer.from(b64, 'base64').toString('utf8') : null;
        if (cmd === 'fiscal') {
          this.fiscalCalls++;
          this.res(id!, this.fiscal);
        }
        else if (cmd === 'index') this.res(id!, this.index);
        else if (cmd === 'basket') {
          this.baskets.push(JSON.parse(body!) as Record<string, unknown>);
          this.res(id!, this.basketReply === '0' ? '0' : '1');
          if (this.basketReply === 'reject') this.line({ t: 'serial', type: 9, value: '{}' });
        } else if (cmd === 'quit') {
          this.res(id!, '1');
          setTimeout(() => this.emit('exit', 0), 1);
        }
      }
      return true;
    },
  };
  line(o: unknown) {
    this.stdout.write(`${JSON.stringify(o)}\n`);
  }
  res(id: string, value: string | null) {
    this.line({ t: 'res', id, ok: true, value });
  }
  plug(id = 'AT00012345') {
    this.line({ t: 'device', connected: true, id });
  }
  unplug() {
    this.line({ t: 'device', connected: false, id: null });
  }
  sale(o: Record<string, unknown>) {
    this.line({ t: 'serial', type: 3, value: JSON.stringify(o) });
  }
  kill() {
    this.emit('exit', null);
  }
}

const wait = (ms = 20) => new Promise((r) => setTimeout(r, ms));
async function until(fn: () => boolean, ms = 2000) {
  const end = Date.now() + ms;
  while (!fn()) {
    if (Date.now() > end) throw new Error('beklenen durum gelmedi');
    await wait(10);
  }
}

describe('köprü satırları', () => {
  it('satırlar okunur; tanınmayan ve bozuk satır yok sayılır', () => {
    expect(parseBridgeLine('{"t":"ready"}')).toEqual({ t: 'ready' });
    expect(parseBridgeLine('{"t":"device","connected":true,"id":" AV123 "}')).toEqual({ t: 'device', connected: true, id: 'AV123' });
    expect(parseBridgeLine('{"t":"serial","type":3,"value":"{}"}')).toEqual({ t: 'serial', type: 3, value: '{}' });
    expect(parseBridgeLine('{"t":"res","id":"k1","ok":false,"message":"x"}')).toEqual({ t: 'res', id: 'k1', ok: false, value: null, message: 'x' });
    expect(parseBridgeLine('Uyarı: bir şey')).toBeNull();
    expect(parseBridgeLine('{bozuk')).toBeNull();
    expect(parseBridgeLine('{"t":"baska"}')).toBeNull();
  });

  it('komut satırı: kimlik, komut ve UTF-8 gövdenin base64’ü; sekme ve satır sonu gövdeyi bozmaz', () => {
    const line = commandLine('k7', 'basket', '{"name":"Çay\t\n"}');
    expect(line.endsWith('\n')).toBe(true);
    const [id, cmd, b64] = line.trimEnd().split('\t');
    expect([id, cmd]).toEqual(['k7', 'basket']);
    expect(Buffer.from(b64!, 'base64').toString('utf8')).toBe('{"name":"Çay\t\n"}');
    expect(commandLine('k1', 'fiscal')).toBe('k1\tfiscal\t\n');
  });

  it('cihaz bilgisi: kısımlar ve ödeme uygulamaları; boş ya da bozuk yanıt yok', () => {
    expect(parseFiscalInfo(FISCAL)).toEqual({
      sections: [
        { sectionNo: 1, name: 'GIDA', taxPercent: 1000 },
        { sectionNo: 2, name: 'ICECEK', taxPercent: 2000 },
        { sectionNo: 4, name: 'SU', taxPercent: 100 },
      ],
      paymentApps: [67, 1002, 1004],
    });
    expect(parseFiscalInfo('')).toBeNull();
    expect(parseFiscalInfo('null')).toBeNull();
    expect(parseFiscalInfo('{}')).toEqual({ sections: [], paymentApps: [] });
    expect(parseFiscalInfo('{x')).toBeNull();
  });

  it('kablolu sepet bulut alanlarını taşımaz (masa adı, filtre, webhook); ödeme ve indirim gider', () => {
    const w = wireBasket({
      basketID: 'b1',
      title: 'Masa 3',
      filter: 'Bahçe',
      callbackUrl: 'https://x',
      note: 'AsilPOS #12',
      items: [{ name: 'Latte', price: 12000, sectionNo: 1, taxPercent: 1000, quantity: 2000, adjust: { description: 'İndirim', discountOrSurcharge: 0, type: 0, totalValue: 1000 } }],
      paymentItems: [{ amount: 23000, type: 7, operatorId: 1002 }],
    });
    expect(w).toEqual({
      basketID: 'b1',
      documentType: 0,
      createInvoice: false,
      isVoid: false,
      items: [{ name: 'Latte', price: 12000, sectionNo: 1, taxPercent: 1000, quantity: 2000, unit: 'Adet', adjust: { description: 'İndirim', discountOrSurcharge: 0, type: 0, totalValue: 1000 } }],
      paymentItems: [{ amount: 23000, type: 7, operatorId: 1002 }],
      note: 'AsilPOS #12',
    });
  });

  it('köprü betiği ASCII (Windows PowerShell 5.1 BOM’suz dosyayı ANSI okur) ve iki sınıfı ayrı derler', () => {
    expect(/^[\x09\x0a\x0d\x20-\x7e]*$/.test(KOPRU_PS1)).toBe(true);
    expect(KOPRU_PS1).toContain('[AsilposKopruYukle]::Hazirla($Dll)');
    expect(KOPRU_PS1.indexOf('[AsilposKopruYukle]::Hazirla($Dll)')).toBeLessThan(KOPRU_PS1.indexOf('-ReferencedAssemblies @($Dll)'));
    for (const fn of ['sendBasket', 'sendPayment', 'getFiscalInfo', 'getActiveDeviceIndex', 'setSerialInCallback', 'setDeviceStateCallback', 'reConnect', 'deleteCommunication']) {
      expect(KOPRU_PS1).toContain(fn);
    }
  });
});

describe('köprü yöneticisi', () => {
  const make = () => {
    const fake = new FakeBridge();
    const k = new TokenKablo({ spawner: () => fake, ready: () => ({ ok: true }), dir: '/tmp', script: '/tmp/kopru.ps1', supported: true, rejectWaitMs: 50 });
    return { fake, k };
  };

  it('ön koşul eksikse köprü açılmaz, neden görünür', () => {
    const k = new TokenKablo({ ready: () => ({ ok: false, phase: 'kurulum', message: 'Token kütüphanesi kurulu değil' }), supported: true });
    expect(k.start()).toMatchObject({ phase: 'kurulum', message: 'Token kütüphanesi kurulu değil' });
    expect(k.running).toBe(false);
  });

  it('hazır → kablo bekleniyor → takılınca kısımlar okunur, model 300TR; çıkınca yeniden bekler', async () => {
    const { fake, k } = make();
    const connected: unknown[] = [];
    k.on('connected', (s) => connected.push(s));
    k.start();
    fake.line({ t: 'ready' });
    await until(() => k.state.phase === 'bekliyor');
    fake.plug('AT00012345');
    await until(() => k.connected);
    expect(k.state).toMatchObject({ phase: 'bagli', fiscalId: 'AT00012345', model: '300TR', paymentApps: [67, 1002, 1004] });
    expect(k.state.sections.map((s) => s.sectionNo)).toEqual([1, 2, 4]);
    expect(connected).toHaveLength(1);
    fake.unplug();
    await until(() => k.state.phase === 'bekliyor');
    expect(k.connected).toBe(false);
    k.stop();
  });

  it('kütüphane yüklenemezse (kurulum eksik) yeniden denenmez; neden ekranda kalır', async () => {
    const { fake, k } = make();
    k.start();
    fake.line({ t: 'fatal', message: 'DllNotFoundException' });
    fake.emit('exit', 2);
    await until(() => !k.running);
    expect(k.state.phase).toBe('kurulum');
    expect(k.state.message).toContain('DllNotFoundException');
  });

  it('sepet: gitti (1); gitmedi (0) ve cihaz işleyemedi (9) okunur hatayla; bağlı değilken gönderilmez', async () => {
    const { fake, k } = make();
    const basket = { basketID: 'b1', items: [{ name: 'Çay', price: 3000, sectionNo: 1, taxPercent: 1000, quantity: 1000 }] };
    await expect(k.sendBasket(basket)).rejects.toThrow('kabloyla bağlı değil');
    k.start();
    fake.line({ t: 'ready' });
    fake.plug();
    await until(() => k.connected);
    await k.sendBasket(basket);
    expect(fake.baskets[0]).toMatchObject({ basketID: 'b1', items: [{ name: 'Çay', price: 3000 }] });
    fake.basketReply = '0';
    await expect(k.sendBasket(basket)).rejects.toThrow('Cihaz sepeti almadı');
    fake.basketReply = 'reject';
    await expect(k.sendBasket(basket)).rejects.toThrow('Cihaz sepeti işleyemedi');
    k.stop();
  });

  it('satış sonucu (3) sepet kimliğiyle saklanır ve yayılır', async () => {
    const { fake, k } = make();
    const sales: unknown[] = [];
    k.on('sale', (s) => sales.push(s));
    k.start();
    fake.sale({ basketID: 'b9', status: 0, paymentItems: [{ type: 1, amount: 500 }] });
    await until(() => sales.length === 1);
    expect(k.sales.get('b9')).toMatchObject({ status: 0 });
    k.stop();
  });
});

describe('ödeme penceresi: yemek kartı cihaza', () => {
  const base: DeviceRouteInput = { provider: 'pavo', mode: 'anlik', auto: true, canSend: true, methodKind: 'yemek', tip: 0, payMode: 'tutar', splitActive: false, amount: 1000, remaining: 1000, pickedCount: 0, amountPaidHere: false };
  it('Pavo: eşlenmiş yemek kartı cihaza gider, eşlenmemiş AsilPOS’a yazılır (nedeniyle)', () => {
    expect(deviceRoute({ ...base, mealOnDevice: true })).toMatchObject({ send: true });
    expect(deviceRoute({ ...base, mealOnDevice: false })).toMatchObject({ send: false, reason: expect.stringContaining('eşlenmedi') });
    // Eski sunucu (bilgi yok): Pavo'da gitmez
    expect(deviceRoute(base)).toMatchObject({ send: false });
  });
  it('Token kablolu: yemek kartı, nakit ve kart cihaza gider', () => {
    for (const methodKind of ['yemek', 'nakit', 'kart'] as const) expect(deviceRoute({ ...base, provider: 'tokenkablo', methodKind, mealOnDevice: true })).toMatchObject({ send: true });
  });
  it('cihaz dışı yemek kartı: sunucu “fiş işlem başlatmadan kesilir” dediyse gider (yalnız fiş), demediyse AsilPOS’a yazılır', () => {
    expect(deviceRoute({ ...base, provider: 'tokenkablo', mealExternal: true, mealOnDevice: true })).toEqual({ on: true, send: true, reason: null, external: true });
    expect(deviceRoute({ ...base, provider: 'tokenkablo', mealExternal: true, mealOnDevice: false })).toMatchObject({ send: false, reason: expect.stringContaining('telefondan alınıyor') });
    // Bilgi yoksa (eski açılış verisi) gitmez
    expect(deviceRoute({ ...base, provider: 'tokenkablo', mealExternal: true })).toMatchObject({ send: false });
    expect(deviceRoute({ ...base, mealExternal: true, mealOnDevice: false })).toMatchObject({ send: false, reason: expect.stringContaining('telefondan alınıyor') });
  });
});

describe('akış (sahte köprü)', () => {
  let h: Harness;
  let fake: FakeBridge;
  let kablo: TokenKablo;
  beforeAll(async () => {
    h = await startApp();
    ({ kablo } = await import('../server/okc/token-kablo'));
    const { syncTokenKablo } = await import('../server/okc/token-kablo-servis');
    kablo.configure({ spawner: () => (fake = new FakeBridge()), ready: () => ({ ok: true }), supported: true, rejectWaitMs: 50 });
    syncTokenKablo();
    fake!.line({ t: 'ready' });
    await until(() => kablo.state.phase === 'bekliyor');
  });
  afterAll(() => {
    kablo.stop();
    h.cleanup();
  });

  type Status = { provider: string; mode: string; sectionMap: Record<string, number>; operatorMethods: Record<string, string>; tokenKablo: { phase: string; model: string | null; fiscalId: string | null } };
  type Receipt = { id: string; status: string; amount: number; docKind: string | null; zNo: number | null; receiptNo: number | null };
  const product = (name: string) => h.boot.products.find((p) => p.name === name)!;
  const newOrder = async (qty = 1) => {
    const o = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah' });
    return h.ok<OrderDTO>('kasa', 'POST', `/orders/${o.id}/items`, { items: [{ productId: product('Türk Kahvesi').id, qty }] });
  };
  const methods = () => h.boot.paymentMethods;

  it('eğitim cihazında gün açıkken kablo takılırsa bağlantı geçmez (eğitim gününe gerçek fiş karışmaz), neden görünür', async () => {
    await h.ok('patron', 'PUT', '/okc/settings', { provider: 'simulator' });
    const open = await h.call('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
    expect([200, 409]).toContain(open.status);
    fake.plug('AT00099999');
    await until(() => kablo.connected);
    await wait(30);
    const s = await h.ok<Status & { tokenKablo: { held: string | null } }>('patron', 'GET', '/okc/status');
    expect(s.provider).toBe('simulator');
    expect(s.tokenKablo.held).toContain('Eğitim günü açık');
    fake.unplug();
    await until(() => !kablo.connected);
  });

  it('kablo takılınca: yazarkasa kapalıyken bağlantı Token kabloluya geçer, kısımlar ve yemek kartları eşlenir, denetime yazılır', async () => {
    await h.ok('patron', 'PUT', '/okc/settings', { provider: 'kapali' });
    expect((await h.ok<Status>('patron', 'GET', '/okc/status')).provider).toBe('kapali');
    fake.plug('AT00099999');
    await until(() => kablo.connected);
    await wait(30);
    const s = await h.ok<Status>('patron', 'GET', '/okc/status');
    expect(s).toMatchObject({ provider: 'tokenkablo', mode: 'anlik', tokenKablo: { phase: 'bagli', model: '300TR', fiscalId: 'AT00099999' } });
    // Varsayılan %10 → 1, %20 → 2 cihazda tutuyor; %1 → 3 cihazda yok, cihazdaki %1 kısmı (4) alınır
    expect(s.sectionMap).toEqual({ '1': 4, '10': 1, '20': 2 });
    const multinet = methods().find((m) => m.channel === 'multinet');
    const pluxee = methods().find((m) => m.channel === 'pluxee');
    if (multinet) expect(s.operatorMethods['1002']).toBe(multinet.id);
    if (pluxee) expect(s.operatorMethods['1004']).toBe(pluxee.id);
    const { db, schema } = await import('../server/db/client');
    const rows = db.select().from(schema.auditLog).all();
    expect(rows.some((r) => r.action === 'okc.settings' && r.message.includes('kabloyla bağlandı'))).toBe(true);
  });

  it('nakit: ödeme sepetle gider (tip 1), cihaz fişi keser, adisyon kapanır; Z ve fiş no kalır', async () => {
    const o = await newOrder(2);
    const nakit = methods().find((m) => m.kind === 'nakit')!;
    const r = await h.ok<{ receipt: Receipt }>('kasa', 'POST', `/okc/orders/${o.id}/send`, { odeme: 'nakit', methodId: nakit.id });
    expect(r.receipt.status).toBe('gonderildi');
    const sent = fake.baskets.at(-1)!;
    expect(sent).toMatchObject({ basketID: r.receipt.id, paymentItems: [{ type: 1, amount: o.total }] });
    expect(sent).not.toHaveProperty('title');
    fake.sale({ basketID: r.receipt.id, status: 0, zNo: 12, receiptNo: 7, paymentItems: [{ type: 1, amount: o.total, operatorId: 0, status: -1 }] });
    await until(() => true);
    await wait(50);
    const done = await h.ok<Receipt>('kasa', 'POST', `/okc/receipts/${r.receipt.id}/refresh`);
    expect(done).toMatchObject({ status: 'tamamlandi', zNo: 12, receiptNo: 7 });
    expect(await h.ok<OrderDTO>('kasa', 'GET', `/orders/${o.id}`)).toMatchObject({ status: 'kapali', paid: o.total });
  });

  it('yemek kartı POS cihazından alınıyorsa (tahsilat yolu “cihaz”): tip 7 ve kartın uygulaması gider; sonuç o yemek kartı türüne, bilgi fişi olarak yazılır', async () => {
    const multinet = methods().find((m) => m.kind === 'yemek' && m.channel === 'multinet');
    if (!multinet) return;
    // Yemek kartı varsayılan cihaz dışı (telefondan); POS'a geri alınınca bugünkü davranış
    await h.ok('patron', 'PATCH', `/admin/payment-methods/${multinet.id}`, { collectVia: 'cihaz' });
    const o = await newOrder(1);
    const r = await h.ok<{ receipt: Receipt }>('kasa', 'POST', `/okc/orders/${o.id}/send`, { odeme: 'yemek', methodId: multinet.id });
    expect(fake.baskets.at(-1)).toMatchObject({ paymentItems: [{ type: 7, amount: o.total, operatorId: 1002 }] });
    fake.sale({ basketID: r.receipt.id, status: 0, zNo: 12, receiptNo: 8, paymentItems: [{ type: 7, amount: o.total, operatorId: 1002 }] });
    await wait(50);
    const done = await h.ok<Receipt>('kasa', 'POST', `/okc/receipts/${r.receipt.id}/refresh`);
    expect(done).toMatchObject({ status: 'tamamlandi', docKind: 'bilgi_fisi' });
    const paid = await h.ok<OrderDTO>('mudur', 'GET', `/orders/${o.id}`);
    expect(paid.payments.map((p) => p.methodId)).toEqual([multinet.id]);
  });

  // ─── Cihaz dışında (telefondan) alınan yemek kartı: tahsilat yolu "harici" (docs/04-YAZARKASA.md §10) ───
  type Plan = { send: boolean; operatorId?: number | null; why?: string; reason?: string };
  const meal = (channel: string) => methods().find((m) => m.kind === 'yemek' && m.channel === channel)!;

  it('cihaz dışı yemek kartı, uygulaması cihazda yüklü (Pluxee 1004): cihaza hiçbir şey gitmez, ödeme AsilPOS’a yemek kartı olarak yazılır', async () => {
    const pluxee = meal('pluxee');
    const boot = await h.ok<{ paymentMethods: { id: string; collectVia?: string }[]; integrations: { okc: { mealMethods?: string[] } } }>('kasa', 'GET', '/bootstrap');
    expect(boot.paymentMethods.find((m) => m.id === pluxee.id)?.collectVia).toBe('harici');
    expect(boot.integrations.okc.mealMethods).not.toContain(pluxee.id);
    const st = await h.ok<{ mealExternal: Record<string, Plan> }>('patron', 'GET', '/okc/status');
    expect(st.mealExternal[pluxee.id]).toMatchObject({ send: false, why: 'uygulama_yuklu' });
    const o = await newOrder(1);
    const before = fake.baskets.length;
    const r = await h.call<{ code: string; error: string }>('kasa', 'POST', `/okc/orders/${o.id}/send`, { odeme: 'yemek', methodId: pluxee.id });
    expect(r.status).toBe(409);
    expect(r.json.code).toBe('okc_meal_external');
    expect(r.json.error).toContain('uygulaması cihazda yüklü');
    // Cihaza sepet gitmedi (kart işlemi başlamadı), sepet kaydı da yazılmadı, adisyon kilitli değil
    expect(fake.baskets.length).toBe(before);
    expect(await h.ok<unknown[]>('kasa', 'GET', `/okc/orders/${o.id}/receipts`)).toEqual([]);
    const paid = await h.ok<{ order: OrderDTO; closed: boolean }>('kasa', 'POST', `/orders/${o.id}/payments`, { methodId: pluxee.id, amount: o.total, tip: 0 });
    expect(paid.closed).toBe(true);
    const { db, schema } = await import('../server/db/client');
    const { eq } = await import('drizzle-orm');
    const rows = db.select().from(schema.payments).where(eq(schema.payments.orderId, o.id)).all();
    expect(rows.map((p) => [p.methodId, p.zField, p.amount])).toEqual([[pluxee.id, 'meal_card', o.total]]);
  });

  it('cihaz dışı yemek kartı, uygulaması cihazda yok (Setcard 1003): yalnız tip 7 ve şirketin operatör no’su gider, cihaz bilgi fişini keser; ödeme kasada seçilen türe', async () => {
    const setcard = meal('setcard');
    const boot = await h.ok<{ integrations: { okc: { mealMethods?: string[] } } }>('kasa', 'GET', '/bootstrap');
    expect(boot.integrations.okc.mealMethods).toContain(setcard.id);
    const o = await newOrder(2);
    const r = await h.ok<{ receipt: Receipt }>('kasa', 'POST', `/okc/orders/${o.id}/send`, { odeme: 'yemek', methodId: setcard.id });
    const sent = fake.baskets.at(-1)!;
    // Token'ın "ÖKC'nin dışında bir cihazdan yemek kartı ödemesi alındıysa" yolu: tek ödeme kalemi, tutar sepetin
    // toplamı; AsilPOS'un iç alanı (harici) cihaza gitmez, kalemler ve KDV bugünkü gibi
    expect(sent.paymentItems).toEqual([{ amount: o.total, type: 7, operatorId: 1003 }]);
    expect(sent).not.toHaveProperty('harici');
    expect((sent.items as { price: number; quantity: number; taxPercent: number }[]).reduce((a, i) => a + (i.price * i.quantity) / 1000, 0)).toBe(o.total);
    fake.sale({ basketID: r.receipt.id, status: 0, zNo: 12, receiptNo: 9, paymentItems: [{ type: 7, amount: o.total, operatorId: 1003 }] });
    await wait(50);
    const done = await h.ok<Receipt>('kasa', 'POST', `/okc/receipts/${r.receipt.id}/refresh`);
    expect(done).toMatchObject({ status: 'tamamlandi', docKind: 'bilgi_fisi', zNo: 12, receiptNo: 9 });
    const closed = await h.ok<OrderDTO>('mudur', 'GET', `/orders/${o.id}`);
    expect(closed.status).toBe('kapali');
    expect(closed.payments.map((p) => p.methodId)).toEqual([setcard.id]);
  });

  it('cihaz dışı sonuçta operatör no’su gelmese de ödeme seçilen yemek kartına yazılır (ilk yemek kartına değil)', async () => {
    const edenred = meal('edenred');
    const o = await newOrder(1);
    const r = await h.ok<{ receipt: Receipt }>('kasa', 'POST', `/okc/orders/${o.id}/send`, { odeme: 'yemek', methodId: edenred.id });
    expect(fake.baskets.at(-1)!.paymentItems).toEqual([{ amount: o.total, type: 7, operatorId: 1001 }]);
    fake.sale({ basketID: r.receipt.id, status: 0, zNo: 12, receiptNo: 10, paymentItems: [{ type: 7, amount: o.total }] });
    await wait(50);
    await h.ok('kasa', 'POST', `/okc/receipts/${r.receipt.id}/refresh`);
    expect((await h.ok<OrderDTO>('mudur', 'GET', `/orders/${o.id}`)).payments.map((p) => p.methodId)).toEqual([edenred.id]);
  });

  it('“Ödeme türü cihazda hazır gelsin” kapalıyken cihaz dışı yemek kartı cihaza gitmez (kasiyer cihazda seçerdi, uygulama açılabilirdi)', async () => {
    const setcard = meal('setcard');
    await h.ok('patron', 'PUT', '/okc/settings', { tokenOdemeSecili: false });
    const o = await newOrder(1);
    const before = fake.baskets.length;
    const r = await h.call<{ code: string; error: string }>('kasa', 'POST', `/okc/orders/${o.id}/send`, { odeme: 'yemek', methodId: setcard.id });
    expect(r.status).toBe(409);
    expect(r.json.error).toContain('hazır gelsin');
    expect(fake.baskets.length).toBe(before);
    await h.ok('patron', 'PUT', '/okc/settings', { tokenOdemeSecili: true });
  });

  it('cihaza geri alınan tür eski eşlemesiyle uygulamayı açar; yeniden telefona alınınca eşleme silinmez, cihaza gitmez', async () => {
    const multinet = meal('multinet');
    const before = (await h.ok<{ operatorMethods: Record<string, string> }>('patron', 'GET', '/okc/status')).operatorMethods;
    expect(before['1002']).toBe(multinet.id);
    await h.ok('patron', 'PATCH', `/admin/payment-methods/${multinet.id}`, { collectVia: 'harici' });
    const st = await h.ok<{ operatorMethods: Record<string, string>; mealExternal: Record<string, Plan> }>('patron', 'GET', '/okc/status');
    expect(st.operatorMethods).toEqual(before);
    expect(st.mealExternal[multinet.id]).toMatchObject({ send: false, why: 'uygulama_yuklu' });
    const o = await newOrder(1);
    expect((await h.call('kasa', 'POST', `/okc/orders/${o.id}/send`, { odeme: 'yemek', methodId: multinet.id })).status).toBe(409);
    await h.ok('patron', 'PATCH', `/admin/payment-methods/${multinet.id}`, { collectVia: 'cihaz' });
    const again = await h.ok<{ receipt: Receipt }>('kasa', 'POST', `/okc/orders/${o.id}/send`, { odeme: 'yemek', methodId: multinet.id });
    expect(fake.baskets.at(-1)!.paymentItems).toEqual([{ amount: o.total, type: 7, operatorId: 1002 }]);
    fake.sale({ basketID: again.receipt.id, status: -1, message: 'CANCELLED' });
    await wait(50);
    await h.ok('kasa', 'POST', `/okc/receipts/${again.receipt.id}/refresh`);
  });

  // ─── Kimliksiz ya da bilinmeyen yemek kartı isteği (docs/04-YAZARKASA.md §10) ───

  it('yemek kartı gönderimi kartın kimliği olmadan ya da bilinmeyen / yemek kartı olmayan türle 400 alır (cihaza sepet gitmez, sepet yazılmaz)', async () => {
    const o = await newOrder(1);
    const nakit = methods().find((m) => m.kind === 'nakit')!;
    const before = fake.baskets.length;
    const send = (body: object) => h.call<{ code: string; error: string }>('kasa', 'POST', `/okc/orders/${o.id}/send`, body);
    // Kimliksiz istek: telefondan alınan kartın cihazda uygulama açmaması kuralı atlanamaz
    const none = await send({ odeme: 'yemek' });
    expect(none.status).toBe(400);
    expect(none.json.code).toBe('okc_meal_method');
    expect(none.json.error).toContain('hangi yemek kartı olduğu belirtilmemiş');
    const unknown = await send({ odeme: 'yemek', methodId: 'yok-boyle-bir-kart' });
    expect(unknown.status).toBe(400);
    expect(unknown.json.code).toBe('okc_meal_method');
    expect(unknown.json.error).toContain('bulunamadı');
    const wrong = await send({ odeme: 'yemek', methodId: nakit.id });
    expect(wrong.status).toBe(400);
    expect(wrong.json.code).toBe('okc_meal_method');
    expect(wrong.json.error).toContain('yemek kartı türü değil');
    // Kapatılmış yemek kartı türü (eskimiş ekran): ödeme ucundaki gibi reddedilir
    const { db, schema } = await import('../server/db/client');
    const { eq } = await import('drizzle-orm');
    const yemek = methods().find((m) => m.kind === 'yemek')!;
    db.update(schema.paymentMethods).set({ active: false }).where(eq(schema.paymentMethods.id, yemek.id)).run();
    try {
      const kapali = await send({ odeme: 'yemek', methodId: yemek.id });
      expect(kapali.status).toBe(400);
      expect(kapali.json.error).toContain('kapatılmış');
    } finally {
      db.update(schema.paymentMethods).set({ active: true }).where(eq(schema.paymentMethods.id, yemek.id)).run();
    }
    expect(fake.baskets.length).toBe(before);
    expect(await h.ok<unknown[]>('kasa', 'GET', `/okc/orders/${o.id}/receipts`)).toEqual([]);
    // Nakit ve kartta kimlik zorunlu değil (bugünkü gibi): ödeme türsüz gider
    const cash = await h.ok<{ receipt: Receipt }>('kasa', 'POST', `/okc/orders/${o.id}/send`, { odeme: 'nakit' });
    fake.sale({ basketID: cash.receipt.id, status: -1, message: 'CANCELLED' });
    await wait(50);
    await h.ok('kasa', 'POST', `/okc/receipts/${cash.receipt.id}/refresh`);
  });

  // ─── Bölünmüş ödeme: yemek kartı payı ile nakit payı (kalem seçerek) ───

  /** Kahveden iki adetlik adisyon; bir adedi nakitle AsilPOS'ta alınır, öteki yemek kartıyla gönderilir */
  const splitOrder = async () => {
    const o = await newOrder(2);
    const line = o.items[0]!;
    const half = amountForItems(o.totals, itemPayLines(o.items, o.payments), [{ lineId: line.id, qty: 1 }]);
    const nakit = methods().find((m) => m.kind === 'nakit')!;
    const paid = await h.ok<{ order: OrderDTO }>('kasa', 'POST', `/orders/${o.id}/payments`, { methodId: nakit.id, amount: half, items: [{ itemId: line.id, qty: 1 }] });
    return { o: paid.order, line, half };
  };

  it('bölünmüş ödeme, POS’tan yemek kartı (Multinet): cihaza yalnız yemek kartı payı gider (tek adet, tip 7, operatör 1002); nakit payı AsilPOS’ta kalır', async () => {
    const multinet = meal('multinet');
    await h.ok('patron', 'PATCH', `/admin/payment-methods/${multinet.id}`, { collectVia: 'cihaz' });
    const { o, line, half } = await splitOrder();
    expect(o.paid).toBe(half);
    const before = fake.baskets.length;
    const r = await h.ok<{ receipt: Receipt }>('kasa', 'POST', `/okc/orders/${o.id}/send`, { items: [{ itemId: line.id, qty: 1 }], odeme: 'yemek', methodId: multinet.id });
    expect(fake.baskets.length).toBe(before + 1);
    const sent = fake.baskets.at(-1)! as { items: { quantity: number }[]; paymentItems: unknown[] };
    // Sepette yalnız kalan adet ve yalnız onun tutarı: nakit alınan adet cihaza ikinci kez gitmez
    expect(sent.items.map((i) => i.quantity)).toEqual([1000]);
    expect(sent.paymentItems).toEqual([{ amount: half, type: 7, operatorId: 1002 }]);
    expect(r.receipt.amount).toBe(half);
    fake.sale({ basketID: r.receipt.id, status: 0, zNo: 12, receiptNo: 11, paymentItems: [{ type: 7, amount: half, operatorId: 1002 }] });
    await wait(50);
    await h.ok('kasa', 'POST', `/okc/receipts/${r.receipt.id}/refresh`);
    const closed = await h.ok<OrderDTO>('mudur', 'GET', `/orders/${o.id}`);
    expect(closed.status).toBe('kapali');
    expect(closed.payments.map((p) => [p.methodName, p.amount])).toEqual([
      ['Nakit', half],
      ['Multinet', half],
    ]);
  });

  it('bölünmüş ödeme, telefondan yemek kartı (Pluxee, uygulaması cihazda yüklü): cihaza hiçbir şey gitmez; yemek kartı payı da AsilPOS’a yazılır', async () => {
    const pluxee = meal('pluxee');
    expect((await h.ok<{ mealExternal: Record<string, Plan> }>('patron', 'GET', '/okc/status')).mealExternal[pluxee.id]).toMatchObject({ send: false, why: 'uygulama_yuklu' });
    const { o, line, half } = await splitOrder();
    const before = fake.baskets.length;
    const r = await h.call<{ code: string }>('kasa', 'POST', `/okc/orders/${o.id}/send`, { items: [{ itemId: line.id, qty: 1 }], odeme: 'yemek', methodId: pluxee.id });
    expect(r.status).toBe(409);
    expect(r.json.code).toBe('okc_meal_external');
    expect(fake.baskets.length).toBe(before);
    expect(await h.ok<unknown[]>('kasa', 'GET', `/okc/orders/${o.id}/receipts`)).toEqual([]);
    const paid = await h.ok<{ closed: boolean }>('kasa', 'POST', `/orders/${o.id}/payments`, { methodId: pluxee.id, amount: half, items: [{ itemId: line.id, qty: 1 }] });
    expect(paid.closed).toBe(true);
    const closed = await h.ok<OrderDTO>('mudur', 'GET', `/orders/${o.id}`);
    expect(closed.payments.map((p) => [p.methodName, p.amount])).toEqual([
      ['Nakit', half],
      ['Pluxee', half],
    ]);
    expect(fake.baskets.length).toBe(before);
  });

  // ─── Operatörsüz POS yemek kartı: Ödeme türleri satırında önceden uyarı (docs/04-YAZARKASA.md §10.2) ───

  it('komisyon kanalı ve eşlemesi olmayan, POS’tan alınan yemek kartı: Ödeme türleri satırı ve Yazarkasa POS durumu önceden uyarır; kasa uygulamayı cihazda seçsin diye sepet operatörsüz gider', async () => {
    const created = await h.ok<{ id: string }>('patron', 'POST', '/admin/payment-methods', { name: 'Kurum kartı', kind: 'yemek', zField: 'meal_card', collectVia: 'cihaz' });
    const rows = await h.ok<{ id: string; collectVia: string; pos?: { send: boolean; warn: boolean; note: string } }[]>('patron', 'GET', '/admin/payment-methods');
    const row = rows.find((m) => m.id === created.id)!;
    expect(row.collectVia).toBe('cihaz');
    expect(row.pos).toMatchObject({ send: true, warn: true, note: expect.stringContaining('şirketi bilinmiyor') });
    // Yazarkasa POS sayfasının satır göstergesi aynı karardan beslenir (telefondan alınanlar orada yok)
    const st = await h.ok<{ operatorMethods: Record<string, string>; mealPos: Record<string, { send: boolean; warn: boolean; note: string }>; mealExternal: Record<string, Plan> }>('patron', 'GET', '/okc/status');
    expect(Object.values(st.operatorMethods)).not.toContain(created.id);
    expect(st.mealPos[created.id]).toEqual(row.pos);
    expect(st.mealPos[meal('multinet').id]).toEqual({ send: true, warn: false, note: 'Yazarkasaya gider, cihazda Multinet uygulaması açılır' });
    expect(st.mealPos[meal('pluxee').id]).toBeUndefined();
    expect(st.mealExternal[meal('pluxee').id]).toBeDefined();
    // Uyarının söylediği gibi: sepet operatörsüz tip 7 ile gider, kasiyer uygulamayı cihazda seçer
    const o = await newOrder(1);
    const r = await h.ok<{ receipt: Receipt }>('kasa', 'POST', `/okc/orders/${o.id}/send`, { odeme: 'yemek', methodId: created.id });
    expect(fake.baskets.at(-1)!.paymentItems).toEqual([{ amount: o.total, type: 7 }]);
    fake.sale({ basketID: r.receipt.id, status: -1, message: 'CANCELLED' });
    await wait(50);
    await h.ok('kasa', 'POST', `/okc/receipts/${r.receipt.id}/refresh`);
    // Telefondan alınınca Yazarkasa POS göstergesinde yok (orada cihaz dışı satırı kullanılır)
    await h.ok('patron', 'PATCH', `/admin/payment-methods/${created.id}`, { collectVia: 'harici' });
    expect((await h.ok<{ mealPos: Record<string, unknown> }>('patron', 'GET', '/okc/status')).mealPos[created.id]).toBeUndefined();
    await h.ok('patron', 'PATCH', `/admin/payment-methods/${created.id}`, { active: false });
  });

  it('cihaz satış ekranında değilse (9) sepet hataya düşer, adisyon kilitlenmez ve yeniden gönderilir', async () => {
    const o = await newOrder(1);
    fake.basketReply = 'reject';
    const r = await h.call<{ error: string; code: string }>('kasa', 'POST', `/okc/orders/${o.id}/send`, {});
    expect(r.status).toBe(502);
    expect(r.json.error).toContain('işleyemedi');
    fake.basketReply = '1';
    const again = await h.call<{ receipt: Receipt }>('kasa', 'POST', `/okc/orders/${o.id}/send`, {});
    expect(again.status).toBe(200);
    // Kasiyer cihazda vazgeçer: sonuç -1, adisyon açık kalır
    fake.sale({ basketID: again.json.receipt.id, status: -1, message: 'CANCELLED' });
    await wait(50);
    expect((await h.ok<Receipt>('kasa', 'POST', `/okc/receipts/${again.json.receipt.id}/refresh`)).status).toBe('iptal');
    expect((await h.ok<OrderDTO>('kasa', 'GET', `/orders/${o.id}`)).status).toBe('acik');
  });

  it('cihaz ekranındaki sepet AsilPOS’tan silinmez (cihazda vazgeçilir); kablo çıkınca yalnız yetkili onayıyla iptal sayılır', async () => {
    const o = await newOrder(1);
    const r = await h.ok<{ receipt: Receipt }>('kasa', 'POST', `/okc/orders/${o.id}/send`, {});
    const del = await h.call<{ error: string }>('kasa', 'POST', `/okc/receipts/${r.receipt.id}/cancel`, {});
    expect(del.status).toBe(502);
    expect(del.json.error).toContain('cihazda iptal tuşuyla');
    fake.unplug();
    await until(() => !kablo.connected);
    const status = await h.ok<Status>('patron', 'GET', '/okc/status');
    expect(status.tokenKablo.phase).toBe('bekliyor');
    // Kablo takılı değilken yeni sepet gitmez
    const o2 = await newOrder(1);
    const blocked = await h.call<{ code: string }>('kasa', 'POST', `/okc/orders/${o2.id}/send`, {});
    expect(blocked.status).toBe(409);
    expect(blocked.json.code).toBe('okc_not_configured');
  });

  it('kurulum düğmesi Windows dışında açık bir nedenle reddedilir; Token kablolu masada ödeme kabul etmez', async () => {
    kablo.configure({ supported: false });
    const r = await h.call<{ code: string; error: string }>('patron', 'POST', '/okc/token-kablo/kur');
    expect(r.status).toBe(409);
    expect(r.json.error).toContain('Windows');
    kablo.configure({ supported: true });
    expect((await h.call('patron', 'PUT', '/okc/settings', { mode: 'liste' })).status).toBe(409);
  });

  type Run = { running: boolean; ok: boolean | null; steps: { key: string; label: string; status: string; detail: string | null }[] };
  /** "Kurulumu yap"a basar, koşu bitene dek bekler (arka planda; durum sorgusunda) */
  const kur = async (): Promise<Run> => {
    await h.ok('patron', 'POST', '/okc/token-kablo/kur');
    let run: Run | null = null;
    for (let i = 0; i < 200; i++) {
      run = (await h.ok<{ tokenKablo: { setup: Run | null } }>('patron', 'GET', '/okc/status')).tokenKablo.setup;
      if (run && !run.running) return run;
      await wait(10);
    }
    throw new Error(`kurulum bitmedi: ${JSON.stringify(run)}`);
  };

  it('Kurulumu yap: yazarkasa adımlarından sonra Fiş yazıcısı; yazıcı yoksa kurulum yine tamamlanır, adım uyarı verir', async () => {
    const { setSyncState } = await import('../server/lib/settings');
    fake.plug('AT00099999');
    await until(() => kablo.connected);
    setSyncState('kasa.yazicilar', { at: Date.now(), printers: [] });
    const run = await kur();
    expect(run.steps.map((x) => x.key)).toEqual(['vc', 'dll', 'kopru', 'cihaz', 'ayar', 'yazici']);
    // Yazarkasa adımları ve sonucu bugünkü gibi; yazıcı yokluğu kurulumu düşürmez
    expect(run.ok).toBe(true);
    expect(run.steps.slice(0, 5).map((x) => x.status)).toEqual(['atlandi', 'atlandi', 'tamam', 'tamam', 'tamam']);
    expect(run.steps.at(-1)).toEqual({ key: 'yazici', label: 'Fiş yazıcısı', status: 'uyari', detail: NO_PRINTER_HINT });
    expect((await h.ok<{ provider: string }>('patron', 'GET', '/okc/status')).provider).toBe('tokenkablo');
  });

  it('Kurulumu yap: tek fiş yazıcısı kendiliğinden seçilir; birden çoksa seçilen söylenir', async () => {
    const { setSyncState } = await import('../server/lib/settings');
    const yazici = (Name: string, PortName = 'USB001') => ({ name: Name, port: PortName, driver: null, isDefault: false, offline: false });
    setSyncState('kasa.yazicilar', { at: Date.now(), printers: [yazici('Microsoft Print to PDF', 'PORTPROMPT:'), yazici('POS-80C')] });
    expect((await kur()).steps.at(-1)).toMatchObject({ status: 'tamam', detail: 'POS-80C · kendiliğinden seçildi' });
    setSyncState('kasa.yazicilar', { at: Date.now(), printers: [yazici('POS-80C'), yazici('HP LaserJet')] });
    await h.ok('patron', 'PUT', '/admin/yazici', { name: 'HP LaserJet' });
    const run = await kur();
    expect(run.ok).toBe(true);
    expect(run.steps.at(-1)).toMatchObject({ status: 'tamam', detail: 'HP LaserJet · seçildi · bilgisayarda 2 yazıcı var' });
    await h.ok('patron', 'PUT', '/admin/yazici', { name: null });
  });

  // ─── KDV kısımları: satışta kendini onarma (docs/04-YAZARKASA.md §9.4; Tuzla Köşk, 29 Kasım 2026) ───
  type KisimStatus = Status & { kisim: { sections: { sectionNo: number; rate: number | null }[] | null; issues: { rate: number; state: string; products: number; sample: string[]; message: string }[] } };
  const fiscalOf = (sections: Record<string, unknown>[]) => JSON.stringify({ businessMode: 0, sections, paymentAppInfo: [67, 1002, 1004] });
  const replug = async () => {
    fake.unplug();
    await until(() => !kablo.connected);
    fake.plug('AT00099999');
    await until(() => kablo.connected);
    await wait(30);
  };
  const order20 = async () => {
    const o = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah' });
    return h.ok<OrderDTO>('kasa', 'POST', `/orders/${o.id}/items`, { items: [{ productId: product('Türk Kahvesi').id, qty: 1 }, { productId: product('Karaoke kişi başı').id, qty: 1 }] });
  };

  it('cihazda %20 kısmı yok: satış gönderilmez, ileti cihazın kısımlarını sayar; yönetim ve Genel bakış önceden uyarır', async () => {
    const { kisimOkuma } = await import('../server/okc/kisim');
    fake.fiscal = fiscalOf([
      { sectionNo: 1, name: 'GIDA', taxPercent: 1000, type: 0 },
      { sectionNo: 4, name: 'SU', taxPercent: 100, type: 0 },
    ]);
    await replug();
    // Kablo takılınca plan %20'yi eşlemeden düşürür (cihazda yok): Tuzla'nın durumu
    expect((await h.ok<Status>('patron', 'GET', '/okc/status')).sectionMap).toEqual({ '1': 4, '10': 1 });
    kisimOkuma.lastAt = 0;
    const o = await order20();
    const before = { baskets: fake.baskets.length, fiscal: fake.fiscalCalls };
    const r = await h.call<{ code: string; error: string }>('kasa', 'POST', `/okc/orders/${o.id}/send`, { odeme: 'nakit', methodId: methods().find((m) => m.kind === 'nakit')!.id });
    expect(r.status).toBe(400);
    expect(r.json.code).toBe('okc_kisim');
    expect(r.json.error).toBe(
      "Cihazda %20 KDV'li kısım yok. Cihazdaki kısımlar: 1 · GIDA %10, 4 · SU %1. %20'li ürünü yazarkasadan geçirmek için Token yetkili servisine %20 KDV'li kısım tanımlatın; tanımlanınca kasa kendiliğinden eşler.",
    );
    // Önce cihaz bir kez okundu; sepet gitmedi, kaydı yazılmadı, adisyon kilitli değil
    expect(fake.fiscalCalls).toBe(before.fiscal + 1);
    expect(fake.baskets.length).toBe(before.baskets);
    expect(await h.ok<unknown[]>('kasa', 'GET', `/okc/orders/${o.id}/receipts`)).toEqual([]);
    // Önceden uyarı: Yazarkasa POS kartı ve Genel bakış'ın dikkat listesi aynı veriyi okur
    const st = await h.ok<KisimStatus>('patron', 'GET', '/okc/status');
    expect(st.kisim.sections?.map((x) => [x.sectionNo, x.rate])).toEqual([
      [1, 10],
      [4, 1],
    ]);
    const issue = st.kisim.issues.find((x) => x.rate === 20)!;
    expect(issue).toMatchObject({ state: 'cihazda_yok' });
    expect(issue.products).toBeGreaterThanOrEqual(1);
    expect(issue.sample).toContain('Karaoke kişi başı');
    const sync = await h.ok<{ okc: KisimStatus }>('patron', 'GET', '/sync/status');
    expect(sync.okc.kisim.issues.map((x) => x.rate)).toContain(20);
  });

  it('servis kısmı sonradan tanımladı: 60 sn içinde cihaz yeniden okunmaz; sonra okunur, eşlenir (ayara ve denetime) ve satış gider', async () => {
    const { kisimOkuma } = await import('../server/okc/kisim');
    fake.fiscal = fiscalOf([
      { sectionNo: 1, name: 'GIDA', taxPercent: 1000, type: 0 },
      { sectionNo: 3, name: 'ICECEK', taxPercent: 2000, type: 0 },
      { sectionNo: 4, name: 'SU', taxPercent: 100, type: 0 },
    ]);
    const o = await order20();
    const calls = fake.fiscalCalls;
    // Az önce okundu: sınırın içinde son bilinen kısımlarla karar verilir, cihaza yeniden gidilmez
    const early = await h.call<{ code: string }>('kasa', 'POST', `/okc/orders/${o.id}/send`, {});
    expect(early.json.code).toBe('okc_kisim');
    expect(fake.fiscalCalls).toBe(calls);
    kisimOkuma.lastAt = Date.now() - 61_000;
    const r = await h.ok<{ receipt: Receipt }>('kasa', 'POST', `/okc/orders/${o.id}/send`, {});
    expect(fake.fiscalCalls).toBe(calls + 1);
    expect((await h.ok<Status>('patron', 'GET', '/okc/status')).sectionMap).toEqual({ '1': 4, '10': 1, '20': 3 });
    const sent = fake.baskets.at(-1)! as { basketID: string; items: { name: string; sectionNo: number; taxPercent: number }[] };
    expect(sent.basketID).toBe(r.receipt.id);
    expect(sent.items.find((x) => x.name.startsWith('Karaoke'))).toMatchObject({ sectionNo: 3, taxPercent: 2000 });
    const { db, schema } = await import('../server/db/client');
    const row = db.select().from(schema.auditLog).all().find((x) => x.message === '%20 KDV → kısım 3, cihazın kısımlarından eşlendi');
    expect(row).toMatchObject({ action: 'okc.settings', amount: null });
    fake.sale({ basketID: r.receipt.id, status: -1, message: 'CANCELLED' });
    await wait(50);
    await h.ok('kasa', 'POST', `/okc/receipts/${r.receipt.id}/refresh`);
  });

  it('eşleme cihazdaki kısımla çelişiyorsa (elle yanlış girilmiş) sepet yanlış kısımla gitmez: cihazdaki doğru kısma eşlenir', async () => {
    const { kisimOkuma } = await import('../server/okc/kisim');
    await h.ok('patron', 'PUT', '/okc/settings', { sectionMap: { '1': 4, '10': 1, '20': 1 } });
    kisimOkuma.lastAt = 0;
    const o = await order20();
    const r = await h.ok<{ receipt: Receipt }>('kasa', 'POST', `/okc/orders/${o.id}/send`, {});
    expect((fake.baskets.at(-1)!.items as { name: string; sectionNo: number }[]).find((x) => x.name.startsWith('Karaoke'))?.sectionNo).toBe(3);
    expect((await h.ok<Status>('patron', 'GET', '/okc/status')).sectionMap['20']).toBe(3);
    fake.sale({ basketID: r.receipt.id, status: -1, message: 'CANCELLED' });
    await wait(50);
    await h.ok('kasa', 'POST', `/okc/receipts/${r.receipt.id}/refresh`);
  });

  it('Cihazdan yeniden oku: kısımlar şimdi okunur, plan uygulanır (oran tam yüzde ya da ondalıklı dizge gelse de)', async () => {
    fake.fiscal = fiscalOf([
      { sectionNo: 1, name: 'GIDA', taxPercent: '10.00', type: 0 },
      { sectionNo: 5, name: 'ICECEK', taxPercent: 20, type: 0 },
      { sectionNo: 4, name: 'SU', taxPercent: 1, type: 0 },
    ]);
    const calls = fake.fiscalCalls;
    const r = await h.ok<{ applied: string[]; status: KisimStatus }>('patron', 'POST', '/okc/kisimlar/oku');
    expect(fake.fiscalCalls).toBe(calls + 1);
    expect(r.status.sectionMap).toEqual({ '1': 4, '10': 1, '20': 5 });
    expect(r.status.kisim.issues).toEqual([]);
    expect((await h.call('kasa', 'POST', '/okc/kisimlar/oku')).status).toBe(403);
    fake.fiscal = FISCAL;
  });

  it('POS’tan alınan yemek kartının uygulaması cihazda yoksa sepet gitmez (cihaz kartı çekmeden fiş keserdi)', async () => {
    const setcard = meal('setcard');
    await h.ok('patron', 'PATCH', `/admin/payment-methods/${setcard.id}`, { collectVia: 'cihaz' });
    try {
      const o = await newOrder(1);
      const before = fake.baskets.length;
      const r = await h.call<{ code: string; error: string }>('kasa', 'POST', `/okc/orders/${o.id}/send`, { odeme: 'yemek', methodId: setcard.id });
      expect(r.status).toBe(400);
      expect(r.json.error).toContain('uygulaması cihazda yüklü değil');
      expect(fake.baskets.length).toBe(before);
      // Ödeme türleri satırı bunu önceden söyler; uygulaması yüklü kart (Multinet) operatörüyle gider
      const rows = await h.ok<{ id: string; pos?: { send: boolean; warn: boolean; note: string } }[]>('patron', 'GET', '/admin/payment-methods');
      expect(rows.find((m) => m.id === setcard.id)!.pos).toMatchObject({ send: false, warn: true, note: expect.stringContaining('Setcard uygulaması cihazda yüklü değil') });
      expect(rows.find((m) => m.id === meal('multinet').id)!.pos).toEqual({ send: true, warn: false, note: 'Yazarkasaya gider, cihazda Multinet uygulaması açılır' });
    } finally {
      await h.ok('patron', 'PATCH', `/admin/payment-methods/${setcard.id}`, { collectVia: 'harici' });
    }
  });
});
