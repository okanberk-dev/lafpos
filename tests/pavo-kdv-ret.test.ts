import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cevir } from '@shared/dil';
import type { LiveEvent } from '@shared/events';
import { type PavoKdvRet, pavoyaOkunacak, retIletisiBol, retOrani } from '@shared/pavo-kdv-ret';
import type { OrderDTO } from '@shared/types';
import { pavoTiming, resetPavo } from '../server/okc/providers/pavo';
import { type FakePavo, naceRet, startFakePavo } from './fake-pavo';
import { type Harness, startApp } from './harness';
import { bekle, magaza, type Sepet } from './pavo-magaza';

/**
 * Pavo'nun kod 224'ü (Marina, 29 Aralık 2026): cihaz bir KDV oranlı satışı faaliyet kodu cümlesiyle reddediyor. Kasa yalnız
 * bildiğini söyler (satış reddedildi; "fiş kesilmedi" ancak cihaza sorulunca), yönetime ne yapılacağını yazar, patrona günde
 * bir haber verir, ilk başarılı satışta kendiliğinden susar. Satışın içeriği (KDV grubu dahil) değişmez
 */
const CIHAZ = (oran = 10) => `${naceRet(oran)} (kod 224)`;
const RET = `Pavo bu satışı reddetti; yöneticiye haber verin. Cihazın yanıtı: ${CIHAZ()}`;
const RET_KESILMEDI = `Pavo bu satışı reddetti; yöneticiye haber verin. Fiş kesilmedi, para çekilmedi. Cihazın yanıtı: ${CIHAZ()}`;

describe('cihazın cümlesinden oran', () => {
  it('oran cümleden okunur; yarım oran ve oransız cümle okunmaz', () => {
    expect(retOrani(CIHAZ(10))).toBe(10);
    expect(retOrani(CIHAZ(20))).toBe(20);
    expect(retOrani('NACE faaliyet kodunuza göre %1 KDV ile satış yapamazsınız.')).toBe(1);
    expect(retOrani('%10,5 KDV ile satış yapamazsınız')).toBeNull();
    expect(retOrani('NACE faaliyet kodunuza göre istisnalı satış yapamazsınız')).toBeNull();
  });

  it('Pavo’ya gönderilecek metin yalnız bilineni söyler, nedeni sorar: cihazda tanımlı faaliyet kodları, harici satışın denetimi, grup kodu', () => {
    const ret: PavoKdvRet = { oran: 10, suruyor: true, ilkRet: Date.UTC(2026, 11, 29, 6, 12), sonRet: Date.UTC(2026, 11, 29, 7), sonBasarili: Date.UTC(2026, 11, 28, 19, 41), gecenOranlar: [20], cihazMesaji: CIHAZ(), urunSayisi: 3, cevrilen: [] };
    const metin = pavoyaOkunacak(ret, 'PAV860000001');
    expect(metin).toContain('PAV860000001');
    expect(metin).toContain(CIHAZ());
    expect(metin).toContain('29.12.2026 09:12');
    expect(metin).toContain('28.12.2026 22:41');
    expect(metin).toContain('%20 KDV’li satış geçti');
    expect(metin).toContain('/CompleteSale');
    expect(metin).toMatch(/tanımlı faaliyet kodları/);
    expect(metin).toMatch(/yalnız ana faaliyet koduna mı/i);
    expect(metin).toContain('MainDocumentType');
    expect(metin).toContain('KDV10');
    expect(metin).not.toMatch(/şirket(in)? kayd/);
    // Cihazın kendi ekranındaki deneme kasanın bilmediği bir şey: metin onu yapılmış gibi yazmaz
    expect(metin).not.toMatch(/ekranından[^?]*(sat(tı|ıyor|abiliyor)|geçti)/);
    expect(pavoyaOkunacak({ ...ret, gecenOranlar: [], sonBasarili: null }, null)).not.toMatch(/geçti|null|undefined/);
  });

  it('cihazın sözü kasiyerin cümlesinden ayrılır; yalnız kod 224’te', () => {
    expect(retIletisiBol(RET, 'Cihazın yanıtı:')).toEqual({ ileti: 'Pavo bu satışı reddetti; yöneticiye haber verin.', cihaz: `Cihazın yanıtı: ${CIHAZ()}` });
    const baska = 'Yazarkasaya gönderilemedi. Cihazın yanıtı: Cihaz meşgul (kod 5)';
    expect(retIletisiBol(baska, 'Cihazın yanıtı:')).toEqual({ ileti: baska, cihaz: null });
    for (const [dil, etiket] of [['tr', 'Cihazın yanıtı:'], ['en', 'Device answer:']] as const) {
      expect(cevir(dil, 'odeme.cihazinYaniti')).toBe(etiket);
      for (const a of ['hata.yazarkasa.pavoRet', 'hata.yazarkasa.pavoRetKesilmedi'] as const) expect(cevir(dil, a, { cihaz: CIHAZ() })).toContain(`${etiket} ${CIHAZ()}`);
    }
  });
});

describe('kasa kod 224’ü tanır', () => {
  let h: Harness;
  let device: FakePavo;
  let m: ReturnType<typeof magaza>;
  let servis: typeof import('../server/okc/service');
  let veri: typeof import('../server/db/client');
  const olaylar: LiveEvent[] = [];
  const bildirimler: { kind: string; title: string; body: string }[] = [];
  let birak: () => void;
  const ON = 'Türk Kahvesi';
  const YIRMI = 'Latte';

  const urun = (name: string) => veri.db.select().from(veri.schema.products).where(eq(veri.schema.products.name, name)).get()!;
  const oranYaz = (name: string, kdvRate: number) => veri.db.update(veri.schema.products).set({ kdvRate }).where(eq(veri.schema.products.name, name)).run();
  const kdvRet = async () => (await h.ok<{ kdvRet: PavoKdvRet[] }>('patron', 'GET', '/okc/status')).kdvRet;
  const adisyon = async (...adlar: string[]) => {
    const o = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah' });
    return h.ok<OrderDTO>('kasa', 'POST', `/orders/${o.id}/items`, { items: adlar.map((n) => ({ productId: urun(n).id, qty: 1 })) });
  };
  const satis = () => [...device.sales.values()].at(-1)!;
  /** Cihazda ödenen satış */
  const sat = async (...adlar: string[]) => {
    const o = await adisyon(...adlar);
    const once = device.sales.size;
    const g = m.gonder(o.id);
    await bekle(() => device.sales.size, (n) => n > once);
    device.pay(satis().orderNo, [{ type: 2, amount: satis().body.TotalPrice as number }], { invoiceNo: `T${once}` });
    expect((await g).status).toBe(200);
    await bekle(async () => (await m.sepet(o.id)).status, (s) => s === 'tamamlandi');
    return o;
  };
  const yollar = (n: number) => device.requests.slice(n).map((r) => r.path);

  beforeAll(async () => {
    for (const k of ['PAVO_URL', 'PAVO_SERIAL', 'PAVO_FINGERPRINT']) delete process.env[k];
    device = await startFakePavo();
    h = await startApp();
    m = magaza(h, () => device);
    servis = await import('../server/okc/service');
    veri = await import('../server/db/client');
    const { env } = await import('../server/env');
    Object.assign(env, { cloudUrl: 'https://bildirim.test', cloudSecret: 'b'.repeat(40) });
    vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
      if (String(input instanceof Request ? input.url : input).endsWith('/uzaktan/bildirim')) bildirimler.push(JSON.parse(String(init!.body)));
      return new Response('{}', { status: 200 });
    });
    const { bus } = await import('../server/lib/events');
    const dinle = (e: LiveEvent) => void olaylar.push(e);
    bus.on('event', dinle);
    birak = () => void bus.off('event', dinle);
    // Bütün menü %20, yalnız bir ürün %10: etkilenen ürün sayısı belli olsun
    veri.db.update(veri.schema.products).set({ kdvRate: 20 }).run();
    // Kasada açılmış ürün: KDV'si kasada değişir (siteden ve panelden gelen üründe kilitli, eşitlemeyle değişir)
    veri.db.update(veri.schema.products).set({ kdvRate: 10, extSource: null, extId: null }).where(eq(veri.schema.products.name, ON)).run();
    await h.ok('patron', 'PUT', '/okc/settings', { provider: 'pavo' });
    await h.ok('patron', 'PUT', '/okc/pavo', { address: device.url, serial: device.serial });
    await h.ok('patron', 'POST', '/okc/pair');
    await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
  });
  beforeEach(() => {
    Object.assign(pavoTiming, { sendWaitMs: 400, askEveryMs: 0, failConfirmMs: 300, retSoruMs: 1500 });
    olaylar.length = 0;
    device.saleResultReply = null;
  });
  afterAll(async () => {
    vi.unstubAllGlobals();
    birak?.();
    resetPavo(null);
    h?.cleanup();
    await device?.close();
  });

  it('ret yokken satır yok; başka kodlu ret bugünkü iletisiyle kalır ve sayılmaz', async () => {
    await sat(ON);
    expect(await kdvRet()).toEqual([]);
    device.nextSaleReply = { HasError: true, HasAbondon: false, ErrorCode: 225, Message: 'Başka bir hata' };
    const r = await m.gonder((await adisyon(ON)).id);
    expect([r.status, r.json.error]).toEqual([502, 'Yazarkasaya gönderilemedi: Başka bir hata (kod 225)']);
    expect(await kdvRet()).toEqual([]);
    expect(bildirimler).toEqual([]);
  });

  it('kasiyer ne yapacağını görür; “fiş kesilmedi” cihaza sorulup görülünce yazılır; cihazın sözü altta kalır', async () => {
    device.kdvRed = { oran: 10 };
    const o = await adisyon(ON);
    const n = device.requests.length;
    const r = await m.gonder(o.id);
    expect([r.status, r.json.code, r.json.error]).toEqual([502, 'pavo_send', RET_KESILMEDI]);
    // Para yolu değişmedi: satış bir kez gider, sonrası yalnız sorudur
    expect(yollar(n)).toEqual(['/CompleteSale', '/GetSaleResult', '/PaymentMediators', '/GetSaleResult']);
    expect((satis().body.AddedSaleItems as { TaxGroupCode: string }[]).map((i) => i.TaxGroupCode)).toEqual(['KDV10']);
    expect(await m.sepet(o.id)).toMatchObject({ status: 'hata', error: CIHAZ() });
    expect(olaylar.find((e) => e.kind === 'okc.error')?.message).toBe(RET_KESILMEDI);
    const [ret] = await kdvRet();
    expect(ret).toMatchObject({ oran: 10, suruyor: true, cihazMesaji: CIHAZ(), urunSayisi: 1, gecenOranlar: [], cevrilen: [] });
    expect(ret!.sonBasarili).toBeLessThanOrEqual(ret!.ilkRet);
    expect(ret!.sonRet).toBe(ret!.ilkRet);
  });

  it.each([
    ['eşleştirme bozuk', { HasError: true, HasAbondon: false, ErrorCode: '73', Message: 'Sıra no hatası' }],
    ['cihaz satışı sürüyor diyor', { HasError: false, HasAbondon: false, ErrorCode: null, Data: {} }],
  ])('cihaz satışın düştüğünü söylemezse (%s) “fiş kesilmedi” yazılmaz', async (_ad, yanit) => {
    device.saleResultReply = yanit;
    const r = await m.gonder((await adisyon(ON)).id);
    expect(r.json.error).toBe(RET);
  });

  it('cihaz soruyu yanıtlamazsa kasiyer uzun beklemez, cümle yazılmaz; sıradaki satış da beklemez', async () => {
    pavoTiming.retSoruMs = 200;
    device.saleResultSilent = true;
    const basla = Date.now();
    expect((await m.gonder((await adisyon(ON)).id)).json.error).toBe(RET);
    device.saleResultSilent = false;
    expect((await m.gonder((await adisyon(ON)).id)).json.error).toBe(RET_KESILMEDI);
    expect(Date.now() - basla).toBeLessThan(3000);
  });

  it('cihaz reddetti ama sorunca belge kesilmiş diyorsa sepet düşmez: ödeme bir kez işlenir', async () => {
    const o = await adisyon(ON);
    device.saleResultReply = { HasError: false, HasAbondon: false, ErrorCode: null, Data: { StatusId: 3, SaleNumber: 'S-9', AddedPayments: [{ Id: 1, StatusId: 2, PaymentAmount: urun(ON).price / 100, PaymentTypeId: 2 }], FinancialDocuments: [{ Id: 1, InvoiceNo: 'BELGE1', Type: { Name: 'e-Arşiv Fatura' } }] } };
    const r = await m.gonder(o.id);
    expect(r.json.error).not.toContain('Fiş kesilmedi');
    expect(r.json.code).toBe('okc_unknown');
    expect((await bekle(() => m.sepet(o.id), (s) => s.status === 'tamamlandi')).status).toBe('tamamlandi');
  });

  it('kasiyer beklemeden sonra gelen ret de tanınır: “vazgeçildi” denmez', async () => {
    device.kdvRed = null;
    pavoTiming.sendWaitMs = 50;
    const o = await adisyon(ON);
    const once = device.sales.size;
    expect((await m.gonder(o.id)).status).toBe(200);
    await bekle(() => device.sales.size, (n) => n > once);
    device.reject(satis().orderNo, '224', naceRet(10));
    const s = await bekle(() => m.sepet(o.id), (x: Sepet) => x.status === 'iptal');
    expect(s.error).toBe(CIHAZ());
    const okc = olaylar.filter((e) => e.topic === 'okc' && e.orderId === o.id && e.message);
    expect(okc.map((e) => [e.kind, e.message])).toEqual([['okc.error', RET]]);
    device.kdvRed = { oran: 10, kod: '224' };
  });

  it('öbür oran geçer, ret sürer; karışık hesapta oran cihazın sözünden bilinir', async () => {
    await sat(YIRMI);
    expect(await kdvRet()).toMatchObject([{ oran: 10, suruyor: true, gecenOranlar: [20] }]);
    const r = await m.gonder((await adisyon(YIRMI, ON)).id);
    expect(r.json.error).toBe(RET_KESILMEDI);
    expect((await kdvRet()).map((x) => x.oran)).toEqual([10]);
  });

  it('patrona aynı gün bir haber gider: kesin neden söylemez, ilk adımı söyler', async () => {
    await bekle(() => bildirimler.length, (n) => n > 0);
    expect(bildirimler).toHaveLength(1);
    expect(bildirimler[0]).toMatchObject({ kind: 'pavo', title: 'Pavo %10 KDV’li satışı reddetti' });
    expect(bildirimler[0]!.body).toMatch(/^Kod 224\. Vergi kaydındaki faaliyet kodlarına bakın, sonra Pavo desteğini arayın/);
    const { bildirimMetni } = await import('@shared/sunucu-metni');
    for (const s of [bildirimler[0]!.title, bildirimler[0]!.body]) expect(bildirimMetni('en', s)).not.toMatch(/[ığşçöüİ]/);
  });

  it('KDV değişikliği engellenmez; ret sürerken değişen ürün (kasadan ya da eşitlemeyle) listede', async () => {
    const r = await h.call('patron', 'PATCH', `/admin/products/${urun(ON).id}`, { kdvRate: 20 });
    expect(r.status).toBe(200);
    expect(await kdvRet()).toMatchObject([{ suruyor: true, urunSayisi: 0, cevrilen: [{ name: ON, kdvRate: 20 }] }]);
    oranYaz(ON, 10);
    expect(await kdvRet()).toMatchObject([{ suruyor: true, urunSayisi: 1, cevrilen: [] }]);
  });

  it('ilk başarılı %10’luk satışta ret ve “Son hata” kendiliğinden kalkar; %20’de kalan ürün listede kalır, düzelince o da kalkar', async () => {
    const son = () => h.ok<{ lastError: { message: string } | null }>('patron', 'GET', '/okc/status').then((s) => s.lastError?.message ?? null);
    expect(await son()).toBe(CIHAZ());
    // Eşitlemeyle %20'ye dönen ürün: denetim kaydı yok, son satışındaki orandan bilinir
    veri.db.update(veri.schema.products).set({ kdvRate: 10 }).where(eq(veri.schema.products.name, YIRMI)).run();
    device.kdvRed = null;
    await sat(YIRMI);
    expect(await kdvRet()).toEqual([]);
    expect(await son()).toBeNull();
    oranYaz(ON, 20);
    expect(await kdvRet()).toMatchObject([{ oran: 10, suruyor: false, cevrilen: [{ name: ON }] }]);
    oranYaz(ON, 10);
    expect(await kdvRet()).toEqual([]);
    oranYaz(YIRMI, 20);
  });

  it('güncellemeden önceki retler de görünür (yalnız sepetin hata metni var); başka cihazınki görünmez', async () => {
    const ornek = veri.db.select().from(veri.schema.fiscalReceipts).where(eq(veri.schema.fiscalReceipts.status, 'hata')).all()[0]!;
    const yaz = (id: string, ek: object) => veri.db.insert(veri.schema.fiscalReceipts).values({ ...ornek, id, status: 'hata', result: null, error: CIHAZ(20), createdAt: Date.now(), updatedAt: Date.now(), ...ek }).run();
    yaz('eski-baska', { terminalId: 'PAV869999999' });
    expect(await kdvRet()).toEqual([]);
    yaz('eski-1', { createdAt: Date.now() + 1 });
    yaz('eski-2', { createdAt: Date.now() + 5 });
    const [ret] = await kdvRet();
    expect(ret).toMatchObject({ oran: 20, suruyor: true });
    expect(ret!.ilkRet).toBeLessThan(ret!.sonRet);
    // Sepet elle kaldırılsa da (iz silinirdi) yeni retlerin cihaz yanıtı sonuçta durur
    veri.db.delete(veri.schema.fiscalReceipts).where(eq(veri.schema.fiscalReceipts.id, 'eski-1')).run();
    veri.db.delete(veri.schema.fiscalReceipts).where(eq(veri.schema.fiscalReceipts.id, 'eski-2')).run();
    device.kdvRed = { oran: 10 };
    const o = await adisyon(ON);
    await m.gonder(o.id);
    await h.ok('kasa', 'POST', `/okc/receipts/${(await m.sepet(o.id)).id}/cancel`, {});
    expect((await m.sepet(o.id)).status).toBe('silindi');
    expect(await kdvRet()).toMatchObject([{ oran: 10, suruyor: true }]);
    device.kdvRed = null;
    await sat(ON);
  });

  it('yazarkasa bağlantısı Pavo değilken satır çıkmaz', async () => {
    device.kdvRed = { oran: 10 };
    await m.gonder((await adisyon(ON)).id);
    expect(await kdvRet()).toHaveLength(1);
    await h.ok('patron', 'PUT', '/okc/settings', { provider: 'simulator' });
    expect(await kdvRet()).toEqual([]);
    await h.ok('patron', 'PUT', '/okc/settings', { provider: 'pavo' });
    expect(servis.okcStatus().kdvRet).toHaveLength(1);
  });
});
