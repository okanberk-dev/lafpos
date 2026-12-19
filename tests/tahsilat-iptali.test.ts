import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cevir, type DilAnahtari, en, tr } from '@shared/dil';
import { paraAyarla } from '@shared/money';
import { profilOku } from '@shared/profil';
import type { BootstrapDTO, PaymentMethodDTO, ZSummary } from '@shared/types';
import { vergiAyarla } from '@shared/vergi';
import { type Harness, PINS, startApp } from './harness';

/**
 * Yanlış girilen açık hesap tahsilatının aynı gün iptali (KS33; önce yalnız mağazada). İptal ödemeyi silmez, iptal olarak
 * işaretler: müşterinin bakiyesi, beklenen nakit ve Z'nin tahsilat toplamı tahsilat hiç olmamış gibi döner; cari ekstresine
 * ters kayıt, denetim kaydına neden ve onaylayan yazılır, Z iptali ayrı satırda gösterir. Yetkili onayı ve neden zorunlu; aynı
 * tahsilat iki kez (eşzamanlı da) iptal edilmez; yalnız tahsilatın iş günü açıkken. İptal edilen tahsilatın M-Pesa kodu
 * yeniden kullanılır. Kafede uç 403 `profil_kapali` (kafeye açılması sahibin kararı)
 */

const KE = { v: 1, ulke: 'KE', isTuru: 'perakende', sektor: 'ev_yasam', paraBirimi: 'KES', yerel: 'en-KE', kesir: 0, dil: 'en', vergi: { varsayilan: 'B', kodlar: [{ kod: 'B', oran: 16 }, { kod: 'C', oran: 0 }] }, ozellikler: ['barkod'] };

describe('sözlük ve ekran', () => {
  it('yeni metinlerin İngilizcesi var ve Türkçe değil; hareket türlerinin Türkçesi eski metin', () => {
    const anahtarlar = Object.keys(tr).filter((k) => k.startsWith('tahsilatIptali.') || k.startsWith('musteri.hareket.') || k.endsWith('ahsilatIptali') || k === 'hata.tahsilatZatenIptal' || k === 'hata.request_refunded.tahsilat' || k === 'fis.z.cariIptal') as DilAnahtari[];
    expect(anahtarlar.length).toBe(17);
    for (const k of anahtarlar) {
      expect(en[k], k).toBeTruthy();
      expect(en[k]!.replace(/\{\w+\}/g, ''), k).not.toMatch(/[çğıöşüÇĞİÖŞÜ]/);
    }
    expect(['borc', 'tahsilat', 'duzeltme'].map((k) => cevir('tr', `musteri.hareket.${k}` as DilAnahtari))).toEqual(['Borç', 'Tahsilat', 'Düzeltme']);
  });

  it('Müşteriler: iptal düğmesi yalnız mağazada (ek kapısı), bugünün iptal edilmemiş tahsilatında; uç tek yerden çağrılır', () => {
    const src = readFileSync(new URL('../src/pages/CustomersPage.tsx', import.meta.url), 'utf8');
    expect(src).toContain("const tahsilatIptali = useEk('magazaSatis');");
    const kosul = src.slice(src.indexOf('const iptalEdilebilir = '), src.indexOf(';', src.indexOf('const iptalEdilebilir = ')));
    for (const parca of ['tahsilatIptali &&', "can('cari.yonet')", "l.kind === 'tahsilat'", '!iptalEdilen.has(l.paymentId)', 'l.dayId === boot.day.id']) expect(kosul).toContain(parca);
    expect(src.match(/\/cash\/collections\//g)).toHaveLength(1);
    // Eski sabit Türkçe tür adları sözlüğe taşındı (Türkçesi aynı)
    expect(src).not.toMatch(/borc: 'Borç'/);
  });

  it('iptal edilen tahsilatın denemesi bırakılır: 409 `request_refunded` sonrası basış yeni kimlikle gider (ödeme penceresiyle aynı kural)', async () => {
    // Yanıtı kaybolan tahsilat iptal edildi, aynı müşteriye aynı tür ve tutar yeniden denendi: iptalle bakiye eski hâline
    // döndüğünden denemenin anahtarı aynı kalır; kimlik bırakılmazsa her basış eski kimlikle gidip 409 alıyordu
    const { denemeBirakilir } = await import('../src/lib/requestId');
    expect(['request_reused', 'request_refunded', 'over_balance', 'reference_taken', 'day_closed', null].map(denemeBirakilir)).toEqual([true, true, false, false, false, false]);
    for (const yol of ['../src/pages/CustomersPage.tsx', '../src/pages/order/PaymentModal.tsx']) {
      const src = readFileSync(new URL(yol, import.meta.url), 'utf8');
      expect(src.match(/denemeBirakilir\(e\.code\)\) attempt\.current = null;/g), yol).toHaveLength(1);
      expect(src, yol).not.toMatch(/code === 'request_(reused|refunded)'/);
    }
  });
});

let h: Harness;
beforeAll(async () => {
  h = await startApp();
}, 60_000);
afterAll(() => {
  paraAyarla(null);
  vergiAyarla(null);
  h?.cleanup();
});

async function db() {
  const { db, schema } = await import('../server/db/client');
  const { eq, and } = await import('drizzle-orm');
  return { db, schema, eq, and };
}

/** Bakiyesi olan müşteri (açık hesaba satış yazılmış gibi) */
async function musteri(ad: string, bakiye: number) {
  const { db: d, schema } = await db();
  const { ulid } = await import('../server/lib/ids');
  const id = ulid();
  d.insert(schema.customers).values({ id, name: ad, phone: null, balance: bakiye, createdAt: Date.now() } as typeof schema.customers.$inferInsert).run();
  return id;
}
async function bakiye(id: string) {
  const { db: d, schema, eq } = await db();
  return d.select().from(schema.customers).where(eq(schema.customers.id, id)).get()!.balance;
}
/** Müşterinin son tahsilat ödemesi (adisyonsuz) */
async function sonTahsilat(customerId: string) {
  const { db: d, schema, eq } = await db();
  const rows = d.select().from(schema.payments).where(eq(schema.payments.customerId, customerId)).all().filter((p) => !p.orderId);
  return rows.sort((a, b) => a.id.localeCompare(b.id)).at(-1)!;
}
async function odeme(id: string) {
  const { db: d, schema, eq } = await db();
  return d.select().from(schema.payments).where(eq(schema.payments.id, id)).get()!;
}
async function ekstre(customerId: string) {
  const { db: d, schema, eq } = await db();
  return d.select().from(schema.customerLedger).where(eq(schema.customerLedger.customerId, customerId)).all();
}
async function denetim(action: string) {
  const { db: d, schema, eq } = await db();
  return d.select().from(schema.auditLog).where(eq(schema.auditLog.action, action)).all();
}
const ozet = async () => (await h.ok<{ day: { id: string }; summary: ZSummary }>('mudur', 'GET', '/cash/day')).summary;
const iptal = (kim: string, paymentId: string, body: Record<string, unknown>) => h.call<{ code?: string; error?: string; permission?: string }>(kim, 'POST', `/cash/collections/${paymentId}/void`, body);

describe('kafe kasası (profil yok)', () => {
  it('uç 403 `profil_kapali`; tahsilat, bakiye ve ekstre yerinde kalır', async () => {
    await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
    const nakit = h.boot.paymentMethods.find((m) => m.kind === 'nakit')!;
    const id = await musteri('Kafe Müşterisi', 30000);
    await h.ok('kasa', 'POST', '/cash/collect', { customerId: id, methodId: nakit.id, amount: 10000 });
    const p = await sonTahsilat(id);
    try {
      const once = { bakiye: await bakiye(id), ekstre: await ekstre(id), odeme: await odeme(p.id), ozet: await ozet() };
      for (const kim of ['kasa', 'mudur', 'patron']) {
        const r = await iptal(kim, p.id, { reason: 'Yanlış tutar', approverPin: PINS.mudur });
        expect([kim, r.status, r.json.code]).toEqual([kim, 403, 'profil_kapali']);
      }
      expect({ bakiye: await bakiye(id), ekstre: await ekstre(id), odeme: await odeme(p.id), ozet: await ozet() }).toEqual(once);
      expect(await denetim('customer.collect_void')).toEqual([]);
    } finally {
      // Gün kapanır ve geçmişe alınır: profil yalnız gün kapalıyken uygulanır, Kenya bölümü aynı takvim gününde yeni gün açar
      const x = await h.ok<{ summary: { expectedCash: number } }>('mudur', 'GET', '/cash/day');
      await h.ok('mudur', 'POST', '/cash/day/close', { countedCash: x.summary.expectedCash });
      const { db: d, schema, eq } = await db();
      const { isNotNull } = await import('drizzle-orm');
      for (const g of d.select().from(schema.businessDays).where(isNotNull(schema.businessDays.closedAt)).all()) d.update(schema.businessDays).set({ date: '2026-01-02' }).where(eq(schema.businessDays.id, g.id)).run();
    }
  });
});

describe('mağaza kasası (Kenya profili)', () => {
  const tur: Record<'mpesa' | 'nakit', PaymentMethodDTO> = {} as never;

  beforeAll(async () => {
    const { profilHaber } = await import('../server/sync/panel-profil');
    expect(profilOku(KE).durum).toBe('gecerli');
    expect(profilHaber(KE)).toBe('uygulandi');
    await h.ok('patron', 'POST', '/admin/payment-methods', { name: 'M-Pesa', kind: 'mobil', zField: 'other', reference: 'zorunlu' });
    const boot = await h.ok<BootstrapDTO>('kasa', 'GET', '/bootstrap');
    Object.assign(tur, { mpesa: boot.paymentMethods.find((m) => m.name === 'M-Pesa')!, nakit: boot.paymentMethods.find((m) => m.kind === 'nakit')! });
    await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
  });

  it('yanlış nakit tahsilat bakiyeyi, beklenen nakdi ve Z\'yi değiştirir; iptal üçünü de tahsilat hiç olmamış gibi geri getirir', async () => {
    const id = await musteri('Wanjiru Kamau', 120000);
    const once = await ozet();
    // Kasiyer 1.000 yerine 10.000 yazdı
    await h.ok('kasa', 'POST', '/cash/collect', { customerId: id, methodId: tur.nakit.id, amount: 100000, requestId: 'ks33-yanlis-1' });
    const sonra = await ozet();
    expect(await bakiye(id)).toBe(20000);
    expect(sonra.expectedCash - once.expectedCash).toBe(100000);
    expect(sonra.cariCollections - once.cariCollections).toBe(100000);
    const p = await sonTahsilat(id);

    const r = await iptal('kasa', p.id, { reason: ' Yanlış tutar yazıldı ', approverPin: PINS.mudur });
    expect(r.status).toBe(200);
    const geri = await ozet();
    expect(await bakiye(id)).toBe(120000);
    expect(geri.expectedCash).toBe(once.expectedCash);
    expect(geri.cariCollections).toBe(once.cariCollections);
    expect(geri.byZField).toEqual(once.byZField);
    expect(geri.payments).toEqual(once.payments);
    // İptal Z'de görünür (ayrı satır; beklenen nakde ve tahsilat toplamına girmez); öbür her alan tahsilattan öncekiyle aynı
    expect(geri.cariIptalleri).toEqual({ count: 1, total: 100000 });
    const { cariIptalleri: _, ...kalan } = geri;
    expect(kalan).toEqual(once);

    // Kayıt silinmez: ödeme iptal olarak işaretli, ekstrede ters kayıt, denetimde neden ve onaylayan
    const sat = await odeme(p.id);
    expect([sat.amount, sat.refundReason, sat.refundedBy != null, sat.refundedAt != null]).toEqual([100000, 'Yanlış tutar yazıldı', true, true]);
    const hareketler = (await ekstre(id)).map((l) => [l.kind, l.amount, l.paymentId, l.note]);
    expect(hareketler).toEqual([
      ['tahsilat', -100000, p.id, null],
      ['duzeltme', 100000, p.id, 'Account payment cancelled: Yanlış tutar yazıldı'],
    ]);
    const [kayit] = await denetim('customer.collect_void');
    const { db: d, schema } = await db();
    const mudur = d.select().from(schema.users).all().find((u) => u.role === 'mudur')!;
    expect(kayit).toMatchObject({ amount: 100000, severity: 'uyari', entity: 'customer', entityId: id, approverId: mudur.id });
    expect(kayit!.message).toContain('Yanlış tutar yazıldı');
  });

  it('yetki: kasiyer tek başına iptal edemez (yetkili onayı ister, yetkisizin PIN\'i geçmez); neden boş olamaz', async () => {
    const id = await musteri('Otieno Ochieng', 50000);
    await h.ok('kasa', 'POST', '/cash/collect', { customerId: id, methodId: tur.nakit.id, amount: 20000 });
    const p = await sonTahsilat(id);
    const pinsiz = await iptal('kasa', p.id, { reason: 'Yanlış müşteri' });
    expect([pinsiz.status, pinsiz.json.code, pinsiz.json.permission]).toEqual([403, 'approval_required', 'odeme.iade']);
    const kendi = await iptal('kasa', p.id, { reason: 'Yanlış müşteri', approverPin: PINS.kasa });
    expect(kendi.status).toBe(403);
    for (const reason of ['', '   ']) {
      const bos = await iptal('mudur', p.id, { reason });
      expect([bos.status, bos.json.code]).toEqual([400, 'reason_required']);
    }
    // Neden alanı hiç yoksa gövde doğrulaması (422)
    expect((await iptal('mudur', p.id, {})).status).toBe(422);
    expect([await bakiye(id), (await odeme(p.id)).refundedAt]).toEqual([30000, null]);
    // Yetkisi olan (müdür) PIN'siz yapar
    expect((await iptal('mudur', p.id, { reason: 'Yanlış müşteri' })).status).toBe(200);
    expect(await bakiye(id)).toBe(50000);
  });

  it('aynı tahsilat iki kez iptal edilmez: ardışık ve eşzamanlı iki istekte bir kez', async () => {
    const id = await musteri('Achieng Atieno', 80000);
    await h.ok('kasa', 'POST', '/cash/collect', { customerId: id, methodId: tur.nakit.id, amount: 30000 });
    const p = await sonTahsilat(id);
    const once = await ozet();
    const ikisi = await Promise.all([iptal('mudur', p.id, { reason: 'Çift giriş' }), iptal('mudur', p.id, { reason: 'Çift giriş' })]);
    expect(ikisi.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(ikisi.find((r) => r.status === 409)!.json.code).toBe('collection_voided');
    const ucuncu = await iptal('patron', p.id, { reason: 'Yine' });
    expect([ucuncu.status, ucuncu.json.code]).toEqual([409, 'collection_voided']);
    expect(await bakiye(id)).toBe(80000);
    expect((await ekstre(id)).filter((l) => l.kind === 'duzeltme')).toHaveLength(1);
    expect((await denetim('customer.collect_void')).filter((a) => a.entityId === id)).toHaveLength(1);
    expect((await ozet()).expectedCash).toBe(once.expectedCash - 30000);
  });

  it('yanıtı kaybolan tahsilatın yinelemesi iptalden sonra yeniden yazılmaz (409 `request_refunded`)', async () => {
    const id = await musteri('Njeri Wambui', 40000);
    const govde = { customerId: id, methodId: tur.nakit.id, amount: 10000, requestId: 'ks33-yineleme-1' };
    await h.ok('kasa', 'POST', '/cash/collect', govde);
    const p = await sonTahsilat(id);
    expect((await iptal('mudur', p.id, { reason: 'Yanlış' })).status).toBe(200);
    const yine = await h.call<{ code: string }>('kasa', 'POST', '/cash/collect', govde);
    expect([yine.status, yine.json.code]).toEqual([409, 'request_refunded']);
    expect(await bakiye(id)).toBe(40000);
  });

  it('M-Pesa kodu: iptal edilen tahsilatın kodu yeni tahsilatta kullanılır; iptal edilmemiş tahsilatın kodu yine kullanılamaz', async () => {
    const id = await musteri('Mwangi Kariuki', 90000);
    const tahsil = (reference: string) => h.call<{ code?: string }>('kasa', 'POST', '/cash/collect', { customerId: id, methodId: tur.mpesa.id, amount: 20000, reference });
    expect((await tahsil('KS33COLL01')).status).toBe(200);
    const ilk = await sonTahsilat(id);
    const ikinci = await tahsil('KS33COLL01');
    expect([ikinci.status, ikinci.json.code]).toEqual([409, 'reference_taken']);
    expect((await iptal('mudur', ilk.id, { reason: 'Yanlış müşteriye yazıldı' })).status).toBe(200);
    // Kod serbest: aynı kodla yeni tahsilat (yetkili onayı gerekmez)
    expect((await tahsil('KS33COLL01')).status).toBe(200);
    const yeni = await sonTahsilat(id);
    expect(yeni.id).not.toBe(ilk.id);
    expect(yeni.reference).toBe('KS33COLL01');
    // Yeni (iptal edilmemiş) tahsilatın kodu yine tekil
    const ucuncu = await tahsil('KS33COLL01');
    expect([ucuncu.status, ucuncu.json.code]).toEqual([409, 'reference_taken']);
    expect(await bakiye(id)).toBe(70000);
    // Günün işlem listesi ikisini de gösterir, iptal edileni işaretli
    const gun = await h.ok<{ day: { id: string } }>('mudur', 'GET', '/cash/day');
    const liste = await h.ok<{ rows: { paymentId: string; refunded: boolean }[] }>('mudur', 'GET', `/cash/days/${gun.day.id}/islem-kodlari`);
    expect(liste.rows.filter((r) => r.paymentId === ilk.id || r.paymentId === yeni.id).map((r) => [r.paymentId, r.refunded])).toEqual([
      [ilk.id, true],
      [yeni.id, false],
    ]);
  });

  it('adisyonun ödemesi bu uçla iptal edilmez (404); bilinmeyen kimlik 404', async () => {
    const o = await h.ok<{ id: string }>('kasa', 'POST', '/orders', { type: 'tezgah' });
    const urun = await h.ok<{ id: string }>('patron', 'POST', '/admin/products', { categoryId: h.boot.categories[0]!.id, name: 'Kikoy Throw', price: 250000, kdvRate: 16 });
    const dolu = await h.ok<{ total: number }>('kasa', 'POST', `/orders/${o.id}/items`, { items: [{ productId: urun.id, qty: 1 }] });
    const r = await h.ok<{ payment: { id: string } }>('kasa', 'POST', `/orders/${o.id}/payments`, { methodId: tur.nakit.id, amount: dolu.total });
    expect((await iptal('mudur', r.payment.id, { reason: 'Deneme' })).status).toBe(404);
    expect((await odeme(r.payment.id)).refundedAt).toBeNull();
    expect((await iptal('mudur', 'yok-boyle-bir-odeme', { reason: 'Deneme' })).status).toBe(404);
  });

  it('yalnız aynı iş günü: gün kapanınca 409, yeni günde de 409; iptal Z\'de (kapanan günün saklı özetinde) görünür', async () => {
    const id = await musteri('Chebet Kiprono', 60000);
    await h.ok('kasa', 'POST', '/cash/collect', { customerId: id, methodId: tur.nakit.id, amount: 25000 });
    const p = await sonTahsilat(id);
    // Açık satış gün sonunu tutmasın
    for (const o of (await h.ok<{ orders: { id: string }[] }>('mudur', 'GET', '/cash/open-orders')).orders) await h.ok('mudur', 'POST', `/orders/${o.id}/cancel`, { reason: 'Test sonu' });
    const x = await h.ok<{ day: { id: string }; summary: ZSummary }>('mudur', 'GET', '/cash/day');
    await h.ok('mudur', 'POST', '/cash/day/close', { countedCash: x.summary.expectedCash });
    const kapali = await iptal('mudur', p.id, { reason: 'Geç fark edildi' });
    expect([kapali.status, kapali.json.code]).toEqual([409, 'day_closed']);
    // Kapanan günün Z'si önceki iptalleri taşır (bu günde dört iptal: 100.000 + 20.000 + 30.000 + 10.000 + 20.000)
    const { db: d, schema, eq } = await db();
    const z = d.select().from(schema.businessDays).where(eq(schema.businessDays.id, x.day.id)).get()!.summary!;
    expect(z.cariIptalleri).toEqual({ count: 5, total: 180000 });
    expect(z.expectedCash).toBe(x.summary.expectedCash);
    // Yeni gün: önceki günün tahsilatı iptal edilmez
    const { isNotNull } = await import('drizzle-orm');
    for (const g of d.select().from(schema.businessDays).where(isNotNull(schema.businessDays.closedAt)).all()) d.update(schema.businessDays).set({ date: '2026-01-03' }).where(eq(schema.businessDays.id, g.id)).run();
    await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: x.summary.expectedCash });
    const ertesi = await iptal('mudur', p.id, { reason: 'Geç fark edildi' });
    expect([ertesi.status, ertesi.json.code]).toEqual([409, 'day_closed']);
    expect([await bakiye(id), (await odeme(p.id)).refundedAt]).toEqual([35000, null]);
    // İptalsiz yeni günün özetinde alan yok
    expect('cariIptalleri' in (await ozet())).toBe(false);
  });

  describe('kart ve M-Pesa tahsilatının iptali, panel gövdesi ve yeniden açılan gün (inceleme düzeltmesi)', () => {
    // Önceki testin açtığı iptalsiz gün: kartla 30.000, M-Pesa ile 20.000, nakit 10.000 tahsil edilir; kart ve M-Pesa iptal
    let gunId = '';
    let kart: PaymentMethodDTO;
    let musteriId = '';
    let nakitTahsilat = '';
    let once: ZSummary;

    async function govde() {
      const { buildDayPayload } = await import('../server/sync/lafmaliyet');
      return buildDayPayload(gunId) as unknown as {
        z: { cardCollections: number; expectedCash: number; cashIn: number };
        collections: { name: string; zField: string; kind: string; count: number; amount: number }[];
        refunds: { amount: number; zField: string; name: string; channel: string | null; reason: string | null; kind?: string }[];
        correction?: { kind: string; reason: string };
      };
    }
    async function kartTabani() {
      const { cardBasis } = await import('../server/okc/card-basis');
      return cardBasis(gunId, []).dayCardKurus;
    }
    async function kapat() {
      const x = await h.ok<{ day: { id: string }; summary: ZSummary }>('mudur', 'GET', '/cash/day');
      await h.ok('mudur', 'POST', '/cash/day/close', { countedCash: x.summary.expectedCash });
      const { db: d, schema, eq } = await db();
      return d.select().from(schema.businessDays).where(eq(schema.businessDays.id, gunId)).get()!.summary!;
    }

    it('kart ve M-Pesa tahsilatı iptal edilince Z alanları, beklenen nakit ve bakiye yalnız nakdi taşır', async () => {
      const boot = await h.ok<BootstrapDTO>('kasa', 'GET', '/bootstrap');
      kart = boot.paymentMethods.find((m) => m.kind === 'kart' && m.zField === 'card')!;
      expect(kart).toBeTruthy();
      gunId = (await h.ok<{ day: { id: string } }>('mudur', 'GET', '/cash/day')).day.id;
      once = await ozet();
      musteriId = await musteri('Kamau Njoroge', 100000);
      await h.ok('kasa', 'POST', '/cash/collect', { customerId: musteriId, methodId: kart.id, amount: 30000, reference: 'KS33KART01' });
      const kartli = await sonTahsilat(musteriId);
      await h.ok('kasa', 'POST', '/cash/collect', { customerId: musteriId, methodId: tur.mpesa.id, amount: 20000, reference: 'KS33MPESA1' });
      const mpesali = await sonTahsilat(musteriId);
      await h.ok('kasa', 'POST', '/cash/collect', { customerId: musteriId, methodId: tur.nakit.id, amount: 10000 });
      nakitTahsilat = (await sonTahsilat(musteriId)).id;
      const tahsilli = await ozet();
      expect([tahsilli.cariCollections - once.cariCollections, tahsilli.expectedCash - once.expectedCash, await bakiye(musteriId)]).toEqual([60000, 10000, 40000]);

      expect((await iptal('mudur', kartli.id, { reason: 'Kart iki kez çekildi' })).status).toBe(200);
      expect((await iptal('mudur', mpesali.id, { reason: 'Yanlış müşteri' })).status).toBe(200);
      const x = await ozet();
      expect(x.cariCollections - once.cariCollections).toBe(10000);
      expect(x.expectedCash - once.expectedCash).toBe(10000);
      // Tahsilat satış değildir: Z'nin ödeme alanları tahsilatla da iptalle de değişmez
      expect(x.byZField).toEqual(once.byZField);
      expect(x.byZField).toEqual(tahsilli.byZField);
      expect(x.cariIptalleri).toEqual({ count: 2, total: 50000 });
      expect(await bakiye(musteriId)).toBe(90000);
    });

    it('panel gövdesi: `collections` yalnız nakdi, `refunds` iki iptali (tutar, tür, neden) taşır; kartla tahsilat ve kart tabanı 0', async () => {
      const z = await kapat();
      expect(z.cariIptalleri).toEqual({ count: 2, total: 50000 });
      expect(z.cariCollections - once.cariCollections).toBe(10000);
      expect(z.expectedCash - once.expectedCash).toBe(10000);
      const g = await govde();
      // KES kesirsiz: gövdede tutar ana birim (10.000 sent = 100)
      expect(g.collections).toEqual([{ name: tur.nakit.name, zField: 'cash', channel: null, kind: 'nakit', count: 1, amount: 100 }]);
      expect(g.refunds).toEqual([
        { amount: 300, zField: 'card', name: kart.name, channel: kart.channel ?? null, reason: 'Kart iki kez çekildi', kind: 'tahsilat' },
        { amount: 200, zField: 'other', name: 'M-Pesa', channel: tur.mpesa.channel ?? null, reason: 'Yanlış müşteri', kind: 'tahsilat' },
      ]);
      expect(g.z.cardCollections).toBe(0);
      expect(await kartTabani()).toBe(0);
      expect(g.correction).toBeUndefined();
    });

    it('yeniden açılan günde tahsilat iptal edilir (gün yeniden açık); yeniden kapanışta bakiye, beklenen nakit, Z ve gövde tutarlı', async () => {
      const kapanmis = await iptal('mudur', nakitTahsilat, { reason: 'Gün kapalıyken' });
      expect([kapanmis.status, kapanmis.json.code]).toEqual([409, 'day_closed']);
      const r = await h.call('mudur', 'POST', `/cash/days/${gunId}/reopen`, { reason: 'Geç gelen müşteri' });
      expect(r.status).toBe(200);
      expect((await iptal('mudur', nakitTahsilat, { reason: 'Nakit geri verildi' })).status).toBe(200);
      expect(await bakiye(musteriId)).toBe(100000);
      const x = await ozet();
      expect([x.cariCollections, x.expectedCash]).toEqual([once.cariCollections, once.expectedCash]);
      expect(x.cariIptalleri).toEqual({ count: 3, total: 60000 });

      const z = await kapat();
      expect([z.cariCollections, z.expectedCash, z.byZField]).toEqual([once.cariCollections, once.expectedCash, once.byZField]);
      expect(z.cariIptalleri).toEqual({ count: 3, total: 60000 });
      const g = await govde();
      // Gövde yeniden açmanın düzeltmesiyle yeniden gider (öncekinin yerine): tahsilat kalmadı, üç iptal
      expect(g.correction).toEqual({ kind: 'reopen', reason: 'Geç gelen müşteri' });
      expect(g.collections).toEqual([]);
      expect(g.refunds.map((s) => [s.amount, s.zField, s.reason, s.kind])).toEqual([
        [300, 'card', 'Kart iki kez çekildi', 'tahsilat'],
        [200, 'other', 'Yanlış müşteri', 'tahsilat'],
        [100, 'cash', 'Nakit geri verildi', 'tahsilat'],
      ]);
      expect(g.z.cardCollections).toBe(0);
      expect(g.z.expectedCash).toBe(once.expectedCash / 100);
      expect(await kartTabani()).toBe(0);
      expect((await ekstre(musteriId)).map((l) => [l.kind, l.amount])).toEqual([
        ['tahsilat', -30000],
        ['tahsilat', -20000],
        ['tahsilat', -10000],
        ['duzeltme', 30000],
        ['duzeltme', 20000],
        ['duzeltme', 10000],
      ]);
    });

    it('iptal edilen tahsilat yeni kimlikle yeniden denenince bir kez yazılır; yeni kimliğin yinelemesi ikinci kez yazmaz', async () => {
      // Yeni gün (önceki günler geçmişe): istemcinin 409 `request_refunded`'dan sonraki basışı
      const { db: d, schema, eq } = await db();
      const { isNotNull } = await import('drizzle-orm');
      for (const g of d.select().from(schema.businessDays).where(isNotNull(schema.businessDays.closedAt)).all()) d.update(schema.businessDays).set({ date: '2026-01-04' }).where(eq(schema.businessDays.id, g.id)).run();
      await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
      const id = await musteri('Wairimu Mwangi', 40000);
      const govdesi = (requestId: string) => ({ customerId: id, methodId: tur.nakit.id, amount: 10000, requestId });
      await h.ok('kasa', 'POST', '/cash/collect', govdesi('ks33-eski-kimlik'));
      const ilk = await sonTahsilat(id);
      expect((await iptal('mudur', ilk.id, { reason: 'Yanlış' })).status).toBe(200);
      const basla = await ozet();
      const eski = await h.call<{ code: string }>('kasa', 'POST', '/cash/collect', govdesi('ks33-eski-kimlik'));
      expect([eski.status, eski.json.code]).toEqual([409, 'request_refunded']);
      // Kimlik bırakıldı: sonraki basış yeni kimlikle; yanıtı yine kaybolursa aynı yeni kimlikle yinelenir
      for (let i = 0; i < 2; i++) expect((await h.call('kasa', 'POST', '/cash/collect', govdesi('ks33-yeni-kimlik'))).status).toBe(200);
      const canli = d.select().from(schema.payments).where(eq(schema.payments.customerId, id)).all().filter((p) => !p.orderId && p.refundedAt == null);
      expect(canli.map((p) => [p.amount, p.requestId])).toEqual([[10000, 'ks33-yeni-kimlik']]);
      expect(await bakiye(id)).toBe(30000);
      const son = await ozet();
      expect([son.cariCollections - basla.cariCollections, son.expectedCash - basla.expectedCash]).toEqual([10000, 10000]);
    });

    it('KS38: panel gövdesinde `refunds[].kind: "tahsilat"` yalnız tahsilat iptalinde; satış ödemesinin ve açık hesaba satışın iptali alansız', async () => {
      // Önceki testin açık günü: bir tahsilat iptali (Yanlış) var; aynı güne nakit satış ve açık hesaba satış, ikisinin de ödemesi iptal
      gunId = (await h.ok<{ day: { id: string } }>('mudur', 'GET', '/cash/day')).day.id;
      const boot = await h.ok<BootstrapDTO>('kasa', 'GET', '/bootstrap');
      const cari = boot.paymentMethods.find((m) => m.kind === 'cari')!;
      expect(cari).toBeTruthy();
      const urun = await h.ok<{ id: string }>('patron', 'POST', '/admin/products', { categoryId: h.boot.categories[0]!.id, name: 'Kiondo Basket', price: 120000, kdvRate: 16 });
      async function satisIptali(methodId: string, neden: string, customerId?: string) {
        const o = await h.ok<{ id: string }>('kasa', 'POST', '/orders', { type: 'tezgah' });
        const dolu = await h.ok<{ total: number }>('kasa', 'POST', `/orders/${o.id}/items`, { items: [{ productId: urun.id, qty: 1 }] });
        const r = await h.ok<{ payment: { id: string } }>('kasa', 'POST', `/orders/${o.id}/payments`, { methodId, amount: dolu.total, ...(customerId ? { customerId } : {}) });
        await h.ok('mudur', 'POST', `/orders/${o.id}/payments/${r.payment.id}/refund`, { reason: neden });
        const p = await odeme(r.payment.id);
        expect([p.orderId, p.refundedAt != null]).toEqual([o.id, true]);
        return p;
      }
      await satisIptali(tur.nakit.id, 'Nakit satış iptali');
      const cariSatis = await satisIptali(cari.id, 'Açık hesap satış iptali', await musteri('Achieng Otieno', 0));
      // Açık hesaba satışın ödemesi müşterilidir ama adisyonludur: tahsilat değil
      expect(cariSatis.customerId).not.toBeNull();
      const g = await govde();
      expect(g.refunds.map((r) => [r.reason, r.kind ?? null])).toEqual([
        ['Yanlış', 'tahsilat'],
        ['Nakit satış iptali', null],
        ['Açık hesap satış iptali', null],
      ]);
      // Alansız satırda anahtar hiç yok (JSON'da `kind` yalnız tahsilat satırında): kafenin gövdesi önceki sürümle aynı bayt
      expect(g.refunds.map((r) => Object.keys(r))).toEqual([
        ['amount', 'zField', 'name', 'channel', 'reason', 'kind'],
        ['amount', 'zField', 'name', 'channel', 'reason'],
        ['amount', 'zField', 'name', 'channel', 'reason'],
      ]);
      expect(JSON.stringify(g.refunds).match(/"kind"/g)).toHaveLength(1);
    });
  });
});
