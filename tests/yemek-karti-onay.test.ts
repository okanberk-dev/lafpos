import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { collectConfirmFor, isPhoneMeal, PHONE_MEAL_TITLE, type PayConfirm, payConfirmFor, payConfirmGate } from '@shared/odeme-onay';
import type { OrderDTO } from '@shared/types';
import { AUTO_OFF_NOTE, mealPosCashierWarning, mealPosPlan, TAHSILAT_YOLU_KISA, tahsilatYolu } from '@shared/yemek-karti';
import { type Harness, startApp } from './harness';
import { turkceKaynak } from './turkce-kaynak';

/**
 * Telefondan alınan yemek kartında "Ödemeyi aldığınıza emin misiniz?" onayı ve POS'tan alınan yemek kartının yazarkasa
 * yolu (sahip, 30 Kas 2026). Saf kararlar, onay kapısı (vazgeçilirse ödeme yazılmaz), ödeme penceresinin kaynağı.
 * Sahte cihazla POS yolu `tests/yemek-karti-harici-pavo.test.ts` ve `tests/token-kablo.test.ts`'te. Ayrıntı:
 * docs/04-YAZARKASA.md §10.
 */

const phone = { kind: 'yemek', name: 'Multinet', collectVia: 'harici' };
const pos = { kind: 'yemek', name: 'Multinet', collectVia: 'cihaz' };
const base = { amount: 25000, tip: 0, withoutDevice: false, offDeviceConfirm: false, toDevice: false };

describe('onay kararı (saf)', () => {
  it('telefondan alınan yemek kartı: başlık, tutar (bahşiş dahil), türün adı, onay anlamı, mali fiş; Evet, aldım / Vazgeç', () => {
    const ask = payConfirmFor({ ...base, method: phone, tip: 1000 })!;
    expect(ask.title).toBe('Ödemeyi aldığınıza emin misiniz?');
    expect(ask.title).toBe(PHONE_MEAL_TITLE);
    expect(ask.body).toContain('₺260,00 · Multinet (₺10,00 bahşiş dahil)');
    expect(ask.body).toContain('Telefondaki uygulamadan alındıysa onaylayın; onaylayınca ödeme alınmış sayılır');
    expect(ask.body).toContain('Mali fiş: ödeme AsilPOS’a yazılır, fişi yazarkasadan ayrıca kesin');
    expect([ask.confirmLabel, ask.cancelLabel, ask.tone, ask.focus, ask.once]).toEqual(['Evet, aldım', 'Vazgeç', 'primary', 'cancel', true]);
    // Cihaz bilgi fişini kesiyorsa (Token kablolu, uygulama cihazda yok; eğitim cihazı) onu söyler
    expect(payConfirmFor({ ...base, method: phone, toDevice: true })!.body).toContain('yazarkasa yemek kartı bilgi fişini keser, cihazda kart işlemi başlamaz');
  });

  it('aynı ödemede tek pencere: telefon yemek kartında “Para yazarkasada alınmadı” onayı çıkmaz (cihaz reddinden sonra da)', () => {
    for (const extra of [{ withoutDevice: true }, { offDeviceConfirm: true }, { withoutDevice: true, toDevice: true }]) {
      const ask = payConfirmFor({ ...base, ...extra, method: phone })!;
      expect(ask.title).toBe(PHONE_MEAL_TITLE);
      expect(ask.body).toContain('fişi yazarkasadan ayrıca kesin');
    }
  });

  it('nakit, kredi kartı ve POS’tan yemek kartında bugünkü kural: yalnız cihaza gitmeyen kart ya da cihaz reddi sorulur', () => {
    expect(payConfirmFor({ ...base, method: { kind: 'nakit', name: 'Nakit' } })).toBeNull();
    expect(payConfirmFor({ ...base, method: { kind: 'kart', name: 'Kredi kartı', collectVia: 'cihaz' } })).toBeNull();
    expect(payConfirmFor({ ...base, method: pos, toDevice: true })).toBeNull();
    expect(payConfirmFor({ ...base, method: pos })).toBeNull();
    const card = payConfirmFor({ ...base, method: { kind: 'kart', name: 'Kredi kartı' }, offDeviceConfirm: true })!;
    expect([card.title, card.confirmLabel, card.once]).toEqual(['Para yazarkasada alınmadı', 'Başka yoldan alındı, kaydet', false]);
    expect(card.body).toBe('₺250,00 · Kredi kartı. Yalnız nakit ya da başka POS’tan aldıysanız kaydedin; mali fişi ayrıca kesin');
    expect(payConfirmFor({ ...base, method: pos, withoutDevice: true })!.title).toBe('Para yazarkasada alınmadı');
    expect(payConfirmFor({ ...base, method: null })).toBeNull();
  });

  it('açık hesap tahsilatı: telefondan alınan yemek kartında aynı soru (mali fiş satırı yok); öteki türlerde onay yok', () => {
    const ask = collectConfirmFor({ method: phone, amount: 12000 })!;
    expect([ask.title, ask.confirmLabel, ask.cancelLabel, ask.focus]).toEqual([PHONE_MEAL_TITLE, 'Evet, aldım', 'Vazgeç', 'cancel']);
    expect(ask.body).toBe('₺120,00 · Multinet. Telefondaki uygulamadan alındıysa onaylayın; onaylayınca tahsilat alınmış sayılır');
    expect(collectConfirmFor({ method: pos, amount: 12000 })).toBeNull();
    expect(collectConfirmFor({ method: { kind: 'nakit', name: 'Nakit' }, amount: 12000 })).toBeNull();
    expect(collectConfirmFor({ method: undefined, amount: 12000 })).toBeNull();
  });

  it('telefon yemek kartı: açılış verisinin yolu (boş kayıt yemek kartında Telefondan); segment adları Telefondan / POS’tan', () => {
    expect(isPhoneMeal(phone)).toBe(true);
    expect(isPhoneMeal(pos)).toBe(false);
    expect(isPhoneMeal({ kind: 'kart', collectVia: 'harici' })).toBe(false);
    expect(isPhoneMeal({ kind: 'yemek', collectVia: tahsilatYolu({ kind: 'yemek', collectVia: null }) })).toBe(true);
    expect(TAHSILAT_YOLU_KISA).toEqual({ harici: 'Telefondan', cihaz: 'POS’tan' });
  });
});

describe('onay kapısı', () => {
  const asker = (answers: boolean[]) => {
    const asked: PayConfirm[] = [];
    const confirm = (a: PayConfirm) => {
      asked.push(a);
      return Promise.resolve(answers.shift() ?? false);
    };
    return { asked, gate: payConfirmGate(confirm) };
  };
  const ask = payConfirmFor({ ...base, method: phone })!;

  it('Vazgeç: ödeme yapılmaz (ne ödeme isteği ne cihaza sepet); Evet, aldım: bir kez yapılır', async () => {
    const { asked, gate } = asker([false, true]);
    let paid = 0;
    expect(await gate.run(ask, 'k1', async () => ++paid)).toEqual({ ran: false, why: 'vazgecildi' });
    expect(paid).toBe(0);
    expect(await gate.run(ask, 'k1', async () => ++paid)).toEqual({ ran: true, value: 1 });
    expect(asked).toHaveLength(2);
  });

  it('onay açıkken ikinci basış (çift dokunuş, Enter) ikinci pencere açmaz ve ödemez', async () => {
    let release!: (v: boolean) => void;
    let opened = 0;
    const gate = payConfirmGate(() => {
      opened++;
      return new Promise<boolean>((r) => (release = r));
    });
    let paid = 0;
    const first = gate.run(ask, 'k', async () => ++paid);
    expect(await gate.run(ask, 'k', async () => ++paid)).toEqual({ ran: false, why: 'acik' });
    release(true);
    expect(await first).toEqual({ ran: true, value: 1 });
    expect([opened, paid]).toEqual([1, 1]);
  });

  it('Yeniden dene (cihaz hatası görünürken, aynı deneme ve metin) yeniden sormaz; yeni deneme ve yeniden açılan pencere sorar', async () => {
    const { asked, gate } = asker([true, true, true]);
    await gate.run(ask, 'k1', async () => 0);
    await gate.run(ask, 'k1', async () => 0, { retry: true });
    expect(asked).toHaveLength(1);
    await gate.run(ask, 'k2', async () => 0, { retry: true });
    expect(asked).toHaveLength(2);
    gate.reset();
    await gate.run(ask, 'k2', async () => 0, { retry: true });
    expect(asked).toHaveLength(3);
  });

  it('cihaz düşünce “Başka yoldan aldım” telefon onayını fişin ayrıca kesileceğini söyleyen metinle bir kez sorar (Tuzla, 502)', async () => {
    // Token kablolu: onay "bilgi fişini keser" dedi, sepet cihaza gitti, cihaz yanıt vermedi (cihaz hatası görünüyor)
    const toDevice = payConfirmFor({ ...base, method: phone, toDevice: true })!;
    expect(toDevice.body).toContain('yazarkasa yemek kartı bilgi fişini keser');
    const { asked, gate } = asker([true, false, true]);
    expect(await gate.run(toDevice, 'k1', async () => 'cihaz')).toEqual({ ran: true, value: 'cihaz' });
    const without = payConfirmFor({ ...base, method: phone, toDevice: true, withoutDevice: true })!;
    // Vazgeç: ödeme yazılmaz
    let written = 0;
    expect(await gate.run(without, 'k1', async () => ++written, { retry: true })).toEqual({ ran: false, why: 'vazgecildi' });
    expect(written).toBe(0);
    expect(await gate.run(without, 'k1', async () => ++written, { retry: true })).toEqual({ ran: true, value: 1 });
    expect(asked.map((a) => a.body.includes('fişi yazarkasadan ayrıca kesin'))).toEqual([false, true, true]);
    expect(asked.every((a) => a.title === PHONE_MEAL_TITLE)).toBe(true);
  });

  it('cihaz denemesi hatasız biterse (AsilPOS’tan sepet iptali, kayıt yazılamadı, PIN’den vazgeçildi) sonraki Öde yeniden sorar', async () => {
    const toDevice = payConfirmFor({ ...base, method: phone, toDevice: true })!;
    const { asked, gate } = asker([true, true]);
    await gate.run(toDevice, 'k1', async () => 0);
    // Ekranda cihaz hatası yok (retry yok): aynı tutar ve türle yeniden basış
    await gate.run(toDevice, 'k1', async () => 0);
    expect(asked).toHaveLength(2);
  });

  it('“Para yazarkasada alınmadı” bugünkü gibi her basışta sorulur; onaysız ödeme doğrudan yapılır', async () => {
    const card = payConfirmFor({ ...base, method: { kind: 'kart', name: 'Kart' }, offDeviceConfirm: true });
    const { asked, gate } = asker([true, true]);
    await gate.run(card, 'k', async () => 0);
    await gate.run(card, 'k', async () => 0);
    expect(asked).toHaveLength(2);
    expect(await gate.run(null, 'k', async () => 7)).toEqual({ ran: true, value: 7 });
    expect(asked).toHaveLength(2);
  });
});

describe('kasada: vazgeçilen telefon yemek kartı yazılmaz', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startApp();
    await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
  });
  afterAll(() => h.cleanup());

  it('Vazgeç: adisyonda ödeme yok, açık kalır; Evet, aldım: yemek kartı olarak yazılır, adisyon kapanır', async () => {
    const multinet = h.boot.paymentMethods.find((m) => m.channel === 'multinet')!;
    expect(multinet.collectVia).toBe('harici');
    const product = h.boot.products.find((p) => p.name === 'Türk Kahvesi')!;
    let o = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah' });
    o = await h.ok<OrderDTO>('kasa', 'POST', `/orders/${o.id}/items`, { items: [{ productId: product.id, qty: 1 }] });
    const ask = payConfirmFor({ ...base, method: multinet, amount: o.total });
    expect(ask?.title).toBe(PHONE_MEAL_TITLE);
    const answers = [false, true];
    const gate = payConfirmGate(() => Promise.resolve(answers.shift()!));
    const post = () => h.ok<{ closed: boolean }>('kasa', 'POST', `/orders/${o.id}/payments`, { methodId: multinet.id, amount: o.total, tip: 0 });

    expect(await gate.run(ask, 'k', post)).toEqual({ ran: false, why: 'vazgecildi' });
    const after = await h.ok<OrderDTO>('kasa', 'GET', `/orders/${o.id}`);
    expect([after.status, after.paid, after.payments.length]).toEqual(['acik', 0, 0]);

    expect(await gate.run(ask, 'k', post)).toMatchObject({ ran: true, value: { closed: true } });
    const done = await h.ok<OrderDTO>('patron', 'GET', `/orders/${o.id}`);
    expect(done.status).toBe('kapali');
    expect(done.payments.map((p) => p.methodId)).toEqual([multinet.id]);
  });

  it('Yönetim › Ödeme türleri: yemek kartı satırı telefondan (boş kayıt) ve POS’tan alınırsa yazarkasa yolunu taşır', async () => {
    type Row = { id: string; name: string; kind: string; collectVia: string; pos?: { send: boolean; warn: boolean; note: string }; phone?: { send: boolean }; deviceAuto?: boolean };
    const rows = () => h.ok<Row[]>('patron', 'GET', '/admin/payment-methods');
    // Testin kurulumunda eğitim cihazı; "Ödemeyi alınca cihaza gönder" eğitim cihazında varsayılan kapalı: Öde cihaza bir
    // şey göndermez, satır bunu söyler (POS'tan uyarı, telefondan fiş ayrıca)
    expect((await h.ok<{ provider: string; auto: boolean }>('patron', 'GET', '/okc/status')).auto).toBe(false);
    for (const m of await rows()) {
      if (m.kind !== 'yemek') {
        expect(m).not.toHaveProperty('pos');
        expect(m).not.toHaveProperty('deviceAuto');
        continue;
      }
      expect(m.collectVia).toBe('harici');
      expect(m.phone).toMatchObject({ send: true });
      expect(m.deviceAuto).toBe(false);
      expect(m.pos).toEqual({ send: false, warn: true, note: AUTO_OFF_NOTE });
    }
    // Açılınca iki yol da cihaza gider (gerçek işlem yok)
    await h.ok('patron', 'PUT', '/okc/settings', { auto: true });
    for (const m of (await rows()).filter((r) => r.kind === 'yemek')) {
      expect(m.deviceAuto).toBe(true);
      expect(m.pos).toEqual({ send: true, warn: false, note: 'Eğitim cihazına gider (gerçek işlem yok)' });
    }
    // Yazarkasa kapalıyken POS'tan alınacak kart uyarır, telefondan alınan AsilPOS'a yazılır
    await h.ok('patron', 'PUT', '/okc/settings', { provider: 'kapali' });
    const pluxee = (await rows()).find((m) => m.name === 'Pluxee')!;
    expect(pluxee.phone).toMatchObject({ send: false });
    expect(pluxee.pos).toMatchObject({ send: false, warn: true, note: expect.stringContaining('Yazarkasa POS bağlı değil') });
  });
});

describe('POS’tan alınan yemek kartının yazarkasa yolu (saf)', () => {
  const m = { id: 'mn', channel: 'multinet', name: 'Multinet' };
  const plan = (o: Partial<Parameters<typeof mealPosPlan>[0]>) => mealPosPlan({ provider: 'pavo', pavoPreset: true, tokenPreset: true, method: m, pavoMap: {}, tokenMap: {}, deviceApps: [], ...o });

  it('Pavo: eşlenen araçla gider; eşleme yoksa gitmez ve uyarır; hazır gelsin kapalıysa kasiyer seçer', () => {
    expect(plan({ pavoMap: { '5': 'mn' } })).toEqual({ send: true, warn: false, note: 'Pavo’ya gider, cihazda 5 no’lu ödeme aracıyla açılır' });
    expect(plan({})).toMatchObject({ send: false, warn: true, note: expect.stringContaining('eşlenmedi') });
    expect(plan({ pavoMap: { '5': 'mn' }, pavoPreset: false })).toMatchObject({ send: true, warn: false, note: expect.stringContaining('kasiyer yemek kartını cihazda seçer') });
  });

  it('Token kablolu (Beko): operatörle gider (eşleme, yoksa kanal); uygulama cihazda yoksa gitmez; operatör bilinmiyorsa uyarır', () => {
    expect(plan({ provider: 'tokenkablo', deviceApps: [1002, 1004] })).toEqual({ send: true, warn: false, note: 'Yazarkasaya gider, cihazda Multinet uygulaması açılır' });
    expect(plan({ provider: 'tokenkablo', tokenMap: { '1004': 'mn' }, deviceApps: [1004] })).toMatchObject({ send: true, note: expect.stringContaining('Pluxee') });
    expect(plan({ provider: 'tokenkablo', deviceApps: [1004] })).toMatchObject({ send: false, warn: true, note: expect.stringContaining('Multinet uygulaması cihazda yüklü değil') });
    // Liste okunamadıysa sunucu da göndermeyi engellemez (bugünkü kural)
    expect(plan({ provider: 'tokenkablo' })).toMatchObject({ send: true, warn: false });
    expect(plan({ provider: 'tokenkablo', method: { id: 'x', channel: null, name: 'Kurum kartı' } })).toMatchObject({ send: true, warn: true, note: expect.stringContaining('şirketi bilinmiyor') });
    expect(plan({ provider: 'tokenkablo', tokenPreset: false })).toMatchObject({ send: true, warn: false, note: expect.stringContaining('kasiyer yemek kartını cihazda seçer') });
  });

  it('“Ödemeyi alınca cihaza gönder” kapalıysa (ya da liste kipi) hiçbir bağlantıda gitmez ve uyarır; yazarkasa kapalı önce gelir', () => {
    for (const provider of ['pavo', 'tokenkablo', 'tokenx', 'simulator']) expect(plan({ provider, auto: false, pavoMap: { '5': 'mn' } })).toEqual({ send: false, warn: true, note: AUTO_OFF_NOTE });
    expect(plan({ provider: 'kapali', auto: false })).toMatchObject({ note: expect.stringContaining('Yazarkasa POS bağlı değil') });
    expect(plan({ pavoMap: { '5': 'mn' }, auto: true })).toMatchObject({ send: true, warn: false });
  });

  it('ödeme penceresinin uyarısı: yalnız Token kablolu’da, POS’tan, hazır gelsin açık ve şirket (eşleme ya da kanal) bilinmiyorsa', () => {
    const w = (o: Partial<Parameters<typeof mealPosCashierWarning>[0]>) =>
      mealPosCashierWarning({ provider: 'tokenkablo', tokenPreset: true, method: { id: 'x', kind: 'yemek', channel: null, collectVia: 'cihaz' }, tokenMap: {}, ...o });
    expect(w({})).toContain('şirketi bilinmiyor');
    expect(w({ tokenMap: { '1002': 'x' } })).toBeNull();
    expect(w({ method: { id: 'x', kind: 'yemek', channel: 'multinet', collectVia: 'cihaz' } })).toBeNull();
    expect(w({ tokenPreset: false })).toBeNull();
    expect(w({ provider: 'pavo' })).toBeNull();
    expect(w({ method: { id: 'x', kind: 'yemek', channel: null, collectVia: 'harici' } })).toBeNull();
    expect(w({ method: { id: 'x', kind: 'kart', channel: null, collectVia: 'cihaz' } })).toBeNull();
  });

  it('Token bulutta kasiyer cihazda seçer; eğitim cihazı gider; yazarkasa kapalıyken gitmez', () => {
    expect(plan({ provider: 'tokenx' })).toMatchObject({ send: true, warn: false, note: expect.stringContaining('Token bulutta') });
    expect(plan({ provider: 'simulator' })).toMatchObject({ send: true, warn: false });
    expect(plan({ provider: 'kapali' })).toMatchObject({ send: false, warn: true });
  });
});

describe('ödeme penceresinin kaynağı', () => {
  const src = readFileSync(join(process.cwd(), 'src/pages/order/PaymentModal.tsx'), 'utf8');

  it('Öde (düğme, Enter kısayolu, Başka yoldan aldım) tek yoldan geçer: önce onay, sonra cihaza gönderim ya da ödeme kaydı', () => {
    // Sonucu belirsiz ödemede (K-306) Enter yeni ödeme başlatmaz, aynı isteği yineler
    expect(src).toMatch(/onEnter: \(\) => \{\s*if \(odemeBelirsiz && !busy\) void odemeyiYinele\(\);\s*else if \(valid && !busy && !splitBusy\) void pay\(\);/);
    expect(src).toContain('onClick={() => void pay(true)}');
    expect(src).toContain('const ask = payConfirmFor({ method: gorunenTur, amount, tip, withoutDevice: withoutDevice || otherPos, offDeviceConfirm: !!offDevice?.confirm, toDevice: route.send, otherPos }, dil);');
    // "Başka POS'tan çekildi" (tests/kart-elle.test.ts) aynı kapıdan geçer: cihazsız kayıt, onay kodu notta
    expect(src).toContain('const go = () => (otherPos ? record({ cihazDisi: true, note: otherPosNote(otherPosCodeRef.current) }) : route.send && !withoutDevice ? payOnDevice() : record());');
    expect(src).toContain('await confirmGate.current.run(ask, confirmKey, go, { retry: !!deviceError && !withoutDevice && !otherPos });');
    // Ödeme kaydı ve cihaza gönderim yalnız kapının içinden çağrılır; pencere eski onayı ayrıca açmaz
    expect(src.match(/\brecord\(\)/g)).toHaveLength(1);
    expect(src.match(/\bpayOnDevice\(\)/g)).toHaveLength(1);
    expect(src).not.toContain("title: 'Para yazarkasada alınmadı'");
    expect(src).toContain('confirmGate.current.reset();');
  });

  it('Token kablolu’da şirketi bilinmeyen POS’tan yemek kartı pencerede uyarır', () => {
    expect(src).toContain("mealPosCashierWarning({ provider: 'tokenkablo'");
    expect(src).toMatch(/mealWarn \? \(\s*<p role="status"/);
  });

  it('Müşteriler › açık hesap tahsilatı telefondan alınan yemek kartında önce onay sorar, vazgeçilirse istek gitmez', () => {
    const cust = readFileSync(join(process.cwd(), 'src/pages/CustomersPage.tsx'), 'utf8');
    // Seçili tür; adı onayda kişinin dilinde
    expect(cust).toContain('const tur = boot.paymentMethods.find((m) => m.id === collect.methodId);');
    const i = cust.indexOf('const ask = collectConfirmFor(');
    expect(i).toBeGreaterThan(0);
    expect(cust.slice(i)).toMatch(/^const ask = collectConfirmFor\(\{ method: tur && \{ \.\.\.tur, name: hazirAd\('odeme', tur\.name\) \}, amount \}, dil\);\s*if \(ask && !\(await confirmDialog\(ask\)\)\) return;/);
    expect(i).toBeLessThan(cust.indexOf("post('/cash/collect'"));
  });

  it('Ödeme türleri: segment Telefondan / POS’tan, satırın altında yolun notu (uyarı rengi)', () => {
    const admin = turkceKaynak('src/pages/admin/PaymentsAdmin.tsx');
    expect(admin).toContain("{ value: 'harici', label: TAHSILAT_YOLU_KISA.harici }");
    expect(admin).toContain('<ViaNote m={m}');
    expect(admin).not.toMatch(/label: 'Telefon uygulamasından'|label: 'POS cihazından'/);
  });
});
