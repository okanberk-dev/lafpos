import { readFileSync } from 'node:fs';
import { createElement, type FC } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cevir, hataDegerleriniCoz } from '@shared/dil';
import { islemKoduBicimi, islemKoduNormal } from '@shared/islem-kodu';
import { paraAyarla } from '@shared/money';
import { islemKoduAcik, PROFIL_SEVIYESI, profilOku, type SubeProfili, VARSAYILAN_PROFIL } from '@shared/profil';
import type { BootstrapDTO, IslemKoduSatiri, KalemIadeFisiDTO, OrderDTO, PaymentMethodDTO } from '@shared/types';
import { vergiAyarla } from '@shared/vergi';
import { type Harness, PINS, startApp } from './harness';

/**
 * Ödemede işlem kodu (KP-18; docs/09-KENYA-PERAKENDE.md, server/services/islem-kodu.ts): profili varsayılan olmayan kasada
 * ödeme türünün kod ayarı (`zorunlu`, `istege`) ödemeyi kabul eder ya da reddeder; kod aynı cinste tekildir (mobil parada
 * bütün geçmiş, kartta aynı gün), ikinci kullanım 409 `reference_taken` ve yetkili onayıyla aşılır (denetim kaydı); gün
 * sonunda işlem listesi ve CSV'si (kör kasaya gitmez). Türkiye'de gelen kod yok sayılır ve hiçbir yanıtta anahtar yok
 * (ayrıca bütün çıktı: tests/islem-kodu-tr-sabit.test.ts)
 */

const KE = { v: 1, ulke: 'KE', isTuru: 'perakende', sektor: 'ev_yasam', paraBirimi: 'KES', yerel: 'en-KE', kesir: 0, dil: 'en', vergi: { varsayilan: 'B', kodlar: [{ kod: 'B', oran: 16 }, { kod: 'C', oran: 0 }] }, ozellikler: ['barkod'] };
const keProfili = (): SubeProfili => {
  const r = profilOku(KE);
  if (r.durum !== 'gecerli') throw new Error('KE profili okunamadı');
  return r.profil;
};

describe('kurallar (saf)', () => {
  it('normal biçim: boşluklar atılır, büyük harf (Türkçe "i" de "I")', () => {
    expect(islemKoduNormal(' slk4 h7q2xy ')).toBe('SLK4H7Q2XY');
    expect(islemKoduNormal('ab-12\t')).toBe('AB-12');
    expect(islemKoduNormal('qi9k')).toBe('QI9K');
    expect([islemKoduNormal(null), islemKoduNormal(undefined), islemKoduNormal('   ')]).toEqual(['', '', '']);
  });

  it('biçim: mobil parada tam 10 harf ya da rakam; öbür cinslerde 4–20 harf, rakam ya da tire', () => {
    expect(islemKoduBicimi('SLK4H7Q2XY', 'mobil')).toBeNull();
    expect(['SLK4H7Q2X', 'SLK4H7Q2XYZ', 'SLK4H7Q2-Y'].map((k) => islemKoduBicimi(k, 'mobil'))).toEqual(['mobil', 'mobil', 'mobil']);
    expect(['1234', 'AB-12', 'A'.repeat(20)].map((k) => islemKoduBicimi(k, 'kart'))).toEqual([null, null, null]);
    expect(['123', 'A'.repeat(21), 'AB_12', 'AB.12'].map((k) => islemKoduBicimi(k, 'kart'))).toEqual(['diger', 'diger', 'diger', 'diger']);
  });

  it('denetim ekranında yeni kayıtların adı var (ayar değişikliği ve kodun yeniden kullanımı)', () => {
    const audit = readFileSync(new URL('../src/pages/admin/AuditAdmin.tsx', import.meta.url), 'utf8');
    const sunucu = readFileSync(new URL('../server/routes/admin.ts', import.meta.url), 'utf8') + readFileSync(new URL('../server/services/islem-kodu.ts', import.meta.url), 'utf8');
    for (const code of ['method.reference', 'payment.reference_reuse']) {
      expect(sunucu, code).toContain(`action: '${code}'`);
      expect(audit, code).toContain(`'${code}': '`);
    }
  });

  it('ödeme penceresi: nakitten kod soran türe geçince tuş takımının hedefi tutara döner (gizli verilen alanına yazılmaz)', () => {
    const src = readFileSync(new URL('../src/pages/order/PaymentModal.tsx', import.meta.url), 'utf8');
    const govde = src.slice(src.indexOf('const pickMethod = '), src.indexOf('const compNote = '));
    const kodlu = govde.slice(govde.indexOf('if (m.reference) {'), govde.indexOf('return;', govde.indexOf('if (m.reference) {')));
    expect(kodlu).toMatch(/if \(focus === 'verilen'\) setFocus\('tutar'\);/);
  });

  it('kodun önceki kullanımının yeri dile göre: sözlük anahtarıyla gelen değer çözülür, bilinmeyen anahtar düşer', () => {
    const d = { kod: 'SLK4H7Q2XY', saat: '15:52', tutar: 'KES 1,000', yer: { anahtar: 'islemKodu.yer.satis', degerler: { no: 7 } } };
    expect(cevir('en', 'hata.reference_taken', hataDegerleriniCoz('en', d))).toBe('Code SLK4H7Q2XY was already used (15:52, KES 1,000, sale #7). Check the code; if it is right, a manager can approve using it again');
    // Onay penceresi yalnız önceki kullanımı yazar (öğüt altındaki notta bir kez)
    expect(cevir('en', 'islemKodu.onceki', hataDegerleriniCoz('en', d))).toBe('Earlier use of SLK4H7Q2XY: 15:52, KES 1,000, sale #7');
    expect(cevir('tr', 'islemKodu.onceki', hataDegerleriniCoz('tr', d))).toBe('SLK4H7Q2XY kodunun önceki kullanımı: 15:52, KES 1,000, #7 satış');
    expect(hataDegerleriniCoz('tr', { yer: { anahtar: 'islemKodu.yer.tahsilat' } })).toEqual({ yer: 'açık hesap tahsilatı' });
    expect(hataDegerleriniCoz('en', { yer: { anahtar: 'yok.boyle' }, n: 3, x: [1] })).toEqual({ n: 3 });
  });

  it('kapı: yalnız profili varsayılan olmayan şubede; profil seviyesi en az 9', () => {
    expect([islemKoduAcik(null), islemKoduAcik(undefined), islemKoduAcik(VARSAYILAN_PROFIL), islemKoduAcik(keProfili())]).toEqual([false, false, false, true]);
    expect(PROFIL_SEVIYESI).toBeGreaterThanOrEqual(9);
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

type PayRes = { order: OrderDTO; closed: boolean; payment: { id: string; reference?: string }; error?: string; code?: string; degerler?: Record<string, unknown>; permission?: string; konu?: string };

async function db() {
  const { db, schema } = await import('../server/db/client');
  const { eq } = await import('drizzle-orm');
  return { db, schema, eq };
}
async function odemeSatiri(id: string) {
  const { db: d, schema, eq } = await db();
  return d.select().from(schema.payments).where(eq(schema.payments.id, id)).get()!;
}
/** Ödemeye donan cins (kodun sorulduğu ödemede; yoksa null) */
async function donanCins(id: string) {
  const { db: d, schema, eq } = await db();
  return d.select().from(schema.paymentReferenceKinds).where(eq(schema.paymentReferenceKinds.paymentId, id)).get()?.kind ?? null;
}
async function odemeSayisi() {
  const { db: d, schema } = await db();
  return d.select().from(schema.payments).all().length;
}
/** Kapanan günü geçmişe alır: aynı takvim gününde yeni gün açılabilsin (ertesi iş günü) */
async function gunuGeriAt(date: string) {
  const { db: d, schema } = await db();
  const { isNotNull } = await import('drizzle-orm');
  const kapali = d.select().from(schema.businessDays).where(isNotNull(schema.businessDays.closedAt)).all().filter((g) => !g.date.startsWith('2026-01'));
  for (const g of kapali) d.update(schema.businessDays).set({ date }).where((await db()).eq(schema.businessDays.id, g.id)).run();
}
/**
 * Çağrı sürerken hazırlanan SQL'ler (better-sqlite3 `prepare`; drizzle her sorguyu hazırlar). Tarayıcı demosunun sql.js
 * veritabanında (vitest "sqljs" projesi) bu kanca çalışmaz: iz null, testler yalnız sonucu denetler
 */
async function sqlIzi<T>(fn: () => Promise<T>): Promise<{ sonuc: T; sql: string[] | null }> {
  const { sqlite } = await import('../server/db/client');
  const asil = sqlite.prepare as typeof sqlite.prepare | undefined;
  if (typeof asil !== 'function') return { sonuc: await fn(), sql: null };
  const sql: string[] = [];
  sqlite.prepare = function (this: typeof sqlite, q: string) {
    sql.push(q);
    return asil.call(this, q);
  } as typeof sqlite.prepare;
  try {
    const sonuc = await fn();
    // sql.js'te `prepare` var ama drizzle onu kullanmaz: hiç SQL görülmediyse iz yok
    return { sonuc, sql: sql.length ? sql : null };
  } finally {
    sqlite.prepare = asil;
  }
}

async function denetim(action: string) {
  const { db: d, schema, eq } = await db();
  return d.select().from(schema.auditLog).where(eq(schema.auditLog.action, action)).all();
}

/** Satılan ürün: Türkiye'de Latte, Kenya'da %16'lık ürün (profil uygulanınca açılır) */
let urunId = '';
/** Yeni satış: bir ürün, adet kadar */
async function satis(qty = 1, kim = 'kasa'): Promise<OrderDTO> {
  const o = await h.ok<OrderDTO>(kim, 'POST', '/orders', { type: 'tezgah' });
  return h.ok<OrderDTO>(kim, 'POST', `/orders/${o.id}/items`, { items: [{ productId: urunId || h.boot.products.find((p) => p.name === 'Latte')!.id, qty }] });
}
/** Gün sonu: açık satışların kalanı nakitle alınır, ödemesizler iptal; sonra sayım beklenenle kapanır */
async function gunuKapat() {
  const nakit = (await h.ok<BootstrapDTO>('mudur', 'GET', '/bootstrap')).paymentMethods.find((m) => m.kind === 'nakit')!;
  const acik = await h.ok<{ orders: { id: string }[] }>('mudur', 'GET', '/cash/open-orders');
  for (const { id } of acik.orders) {
    const o = await h.ok<OrderDTO>('mudur', 'GET', `/orders/${id}`);
    if (o.paid > 0) await h.ok('mudur', 'POST', `/orders/${id}/payments`, { methodId: nakit.id, amount: o.total - o.paid });
    else await h.ok('mudur', 'POST', `/orders/${id}/cancel`, { reason: 'Test sonu' });
  }
  const x = await h.ok<{ summary: { expectedCash: number } }>('mudur', 'GET', '/cash/day');
  await h.ok('mudur', 'POST', '/cash/day/close', { countedCash: x.summary.expectedCash });
}
const ode = (kim: string, o: OrderDTO, body: Record<string, unknown>) => h.call<PayRes>(kim, 'POST', `/orders/${o.id}/payments`, { amount: o.total - o.paid, ...body });

describe('Türkiye kasası: kod yok sayılır, anahtar yok', () => {
  it('ödeme türü ayarı yazılmaz; ödemede gelen kod yazılmaz, yanıtlarda ve açılış verisinde anahtar yok; liste ucu 403', async () => {
    const tur = await h.call<{ id: string }>('patron', 'POST', '/admin/payment-methods', { name: 'TR POS', kind: 'kart', zField: 'card', reference: 'zorunlu' });
    expect(tur.status).toBe(200);
    expect((await h.call('patron', 'PATCH', `/admin/payment-methods/${tur.json.id}`, { reference: 'istege', name: 'TR POS 2' })).status).toBe(200);
    const { db: d, schema, eq } = await db();
    expect(d.select().from(schema.paymentMethods).where(eq(schema.paymentMethods.id, tur.json.id)).get()!.reference).toBeNull();
    const liste = await h.ok<Record<string, unknown>[]>('patron', 'GET', '/admin/payment-methods');
    expect(liste.some((m) => 'reference' in m)).toBe(false);
    const boot = await h.ok<BootstrapDTO>('kasa', 'GET', '/bootstrap');
    expect(boot.paymentMethods.some((m) => 'reference' in m)).toBe(false);

    const gun = await h.ok<{ id: string }>('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
    const o = await satis();
    const r = await ode('kasa', o, { methodId: tur.json.id, reference: 'SLK4H7Q2XY', referenceOverride: true });
    expect(r.status).toBe(200);
    expect('reference' in r.json.payment).toBe(false);
    expect(r.json.order.payments.some((p) => 'reference' in p)).toBe(false);
    expect((await odemeSatiri(r.json.payment.id)).reference).toBeNull();
    const o2 = await satis();
    // Yinelenen istek (ödeme ve tahsilat) Türkiye'de ödeme türünü ayrıca okumaz: SQL izi işlem kodundan öncekiyle aynı
    const oIz = await satis();
    const govde = { methodId: tur.json.id, amount: oIz.total, requestId: 'tr-kod-izi-1', reference: 'SLK4H7Q2XY' };
    expect((await h.call('kasa', 'POST', `/orders/${oIz.id}/payments`, govde)).status).toBe(200);
    const odemeIzi = await sqlIzi(() => h.call('kasa', 'POST', `/orders/${oIz.id}/payments`, govde));
    expect(odemeIzi.sonuc.status).toBe(200);
    // Tek okuma, öncekinden: uçtaki yemek kartı kapısının türün cinsine bakması (odemeTuruKapisi)
    if (odemeIzi.sql) expect(odemeIzi.sql.filter((q) => q.includes('"payment_methods"')), odemeIzi.sql.join('\n')).toEqual(['select "kind" from "payment_methods" where "payment_methods"."id" = ?']);
    const { ulid } = await import('../server/lib/ids');
    const musteri = ulid();
    d.insert(schema.customers).values({ id: musteri, name: 'İz Müşteri', phone: '05320000001', balance: 50000, createdAt: Date.now() } as typeof schema.customers.$inferInsert).run();
    const tahsilat = { customerId: musteri, methodId: tur.json.id, amount: 10000, requestId: 'tr-kod-izi-t1', reference: 'SLK4H7Q2XY' };
    expect((await h.call('kasa', 'POST', '/cash/collect', tahsilat)).status).toBe(200);
    const tahsilatIzi = await sqlIzi(() => h.call('kasa', 'POST', '/cash/collect', tahsilat));
    expect(tahsilatIzi.sonuc.status).toBe(200);
    if (tahsilatIzi.sql) expect(tahsilatIzi.sql.filter((q) => q.includes('"payment_methods"')), tahsilatIzi.sql.join('\n')).toEqual([]);
    // Kodun donan cinsi de okunmaz (Türkiye'de tablo boş kalır)
    expect([...(odemeIzi.sql ?? []), ...(tahsilatIzi.sql ?? [])].filter((q) => q.includes('payment_reference_kinds'))).toEqual([]);
    expect(d.select().from(schema.paymentReferenceKinds).all()).toEqual([]);
    // Uzaktan özetinde de anahtar yok
    const { buildSnapshot } = await import('../server/sync/cloud');
    expect(JSON.stringify(buildSnapshot())).not.toContain('"reference');
    // Aynı kod ikinci kez: Türkiye'de tekillik yok
    expect((await ode('kasa', o2, { methodId: tur.json.id, reference: 'SLK4H7Q2XY' })).status).toBe(200);
    const liste2 = await h.call<{ code: string }>('mudur', 'GET', `/cash/days/${gun.id}/islem-kodlari`);
    expect([liste2.status, liste2.json.code]).toEqual([403, 'profil_kapali']);
    await gunuKapat();
    await gunuGeriAt('2026-01-01');
  });
});

describe('Kenya kasası', () => {
  const tur: Record<'mpesa' | 'kart' | 'banka' | 'nakit', PaymentMethodDTO> = {} as never;
  let gunId = '';

  beforeAll(async () => {
    const { profilHaber } = await import('../server/sync/panel-profil');
    expect(profilHaber(KE)).toBe('uygulandi');
    // Kenya tohumunun türleri gibi: M-Pesa ve Kart zorunlu; isteğe bağlı bir banka türü
    const ekle = (body: Record<string, unknown>) => h.ok<{ id: string }>('patron', 'POST', '/admin/payment-methods', body);
    await ekle({ name: 'M-Pesa', kind: 'mobil', zField: 'other', reference: 'zorunlu' });
    await ekle({ name: 'Card', kind: 'kart', zField: 'card', reference: 'zorunlu' });
    await ekle({ name: 'Bank', kind: 'havale', zField: 'other', reference: 'istege' });
    urunId = (await h.ok<{ id: string }>('patron', 'POST', '/admin/products', { categoryId: h.boot.categories[0]!.id, name: 'Kikoy Throw', price: 250000, kdvRate: 16 })).id;
    const boot = await h.ok<BootstrapDTO>('kasa', 'GET', '/bootstrap');
    const ad = (n: string) => boot.paymentMethods.find((m) => m.name === n)!;
    Object.assign(tur, { mpesa: ad('M-Pesa'), kart: ad('Card'), banka: ad('Bank'), nakit: boot.paymentMethods.find((m) => m.kind === 'nakit')! });
    gunId = (await h.ok<{ id: string }>('kasa', 'POST', '/cash/day/open', { openingCash: 0 })).id;
  });

  it('ayar açılış verisinde ve yönetim listesinde; kodsuz türde anahtar yok; geçersiz ayar 400', async () => {
    expect([tur.mpesa.reference, tur.kart.reference, tur.banka.reference]).toEqual(['zorunlu', 'zorunlu', 'istege']);
    expect('reference' in tur.nakit).toBe(false);
    const liste = await h.ok<(PaymentMethodDTO & { reference?: string })[]>('patron', 'GET', '/admin/payment-methods');
    expect(liste.find((m) => m.id === tur.mpesa.id)!.reference).toBe('zorunlu');
    expect('reference' in liste.find((m) => m.id === tur.nakit.id)!).toBe(false);
    const kotu = await h.call<{ code: string }>('patron', 'PATCH', `/admin/payment-methods/${tur.banka.id}`, { reference: 'bazen' });
    expect([kotu.status, kotu.json.code]).toEqual([400, 'reference_setting']);
    // Nakitte, açık hesapta ve platformda kod sorulmaz; koda bağlı tür nakde çevrilince ayar kendiliğinden düşer
    const nakitKod = await h.call<{ code: string }>('patron', 'PATCH', `/admin/payment-methods/${tur.nakit.id}`, { reference: 'istege' });
    expect([nakitKod.status, nakitKod.json.code]).toEqual([400, 'reference_setting']);
    const gecici = await h.ok<{ id: string }>('patron', 'POST', '/admin/payment-methods', { name: 'Gecici', kind: 'diger', zField: 'other', reference: 'istege' });
    await h.ok('patron', 'PATCH', `/admin/payment-methods/${gecici.id}`, { kind: 'cari', zField: 'other' });
    const sonra = (await h.ok<(PaymentMethodDTO & { reference?: string })[]>('patron', 'GET', '/admin/payment-methods')).find((m) => m.id === gecici.id)!;
    expect('reference' in sonra).toBe(false);
    await h.ok('patron', 'PATCH', `/admin/payment-methods/${gecici.id}`, { active: false });
  });

  it('M-Pesa zorunlu kodla alınır: kod normal biçimde yazılır ve yanıtta döner; kodsuz ve biçim dışı ret (yazılmaz)', async () => {
    const o = await satis();
    const once = await odemeSayisi();
    const kodsuz = await ode('kasa', o, { methodId: tur.mpesa.id });
    expect([kodsuz.status, kodsuz.json.code]).toEqual([400, 'reference_required']);
    const kisa = await ode('kasa', o, { methodId: tur.mpesa.id, reference: 'SLK4H7Q2X' });
    expect([kisa.status, kisa.json.code, kisa.json.error]).toEqual([400, 'reference_format', 'M-Pesa kodu 10 harf ve rakamdan oluşur (ör. SLK4H7Q2XY)']);
    const kartKotu = await ode('kasa', o, { methodId: tur.kart.id, reference: 'A_1' });
    expect([kartKotu.status, kartKotu.json.code]).toEqual([400, 'reference_format']);
    expect(await odemeSayisi()).toBe(once);
    const r = await ode('kasa', o, { methodId: tur.mpesa.id, reference: ' slk4h7 q2xy ' });
    expect(r.status).toBe(200);
    expect(r.json.payment.reference).toBe('SLK4H7Q2XY');
    // Kör kasiyerde kapanan satışın dökümü gizli; rakamları gören müdürün dökümünde kod var
    expect((await h.ok<OrderDTO>('mudur', 'GET', `/orders/${o.id}`)).payments.find((p) => p.id === r.json.payment.id)!.reference).toBe('SLK4H7Q2XY');
    expect((await odemeSatiri(r.json.payment.id)).reference).toBe('SLK4H7Q2XY');
    // Kodsuz tür (nakit) anahtar taşımaz; gelen kod yok sayılır
    const o2 = await satis();
    const n = await ode('kasa', o2, { methodId: tur.nakit.id, reference: 'NAKITKODU1' });
    expect(n.status).toBe(200);
    expect('reference' in n.json.payment).toBe(false);
    expect((await odemeSatiri(n.json.payment.id)).reference).toBeNull();
    // İsteğe bağlı tür kodsuz alınır; kod gelirse biçimi denetlenir
    const o3 = await satis(2);
    expect((await ode('kasa', o3, { methodId: tur.banka.id, amount: 100 })).status).toBe(200);
    expect((await ode('kasa', o3, { methodId: tur.banka.id, amount: 100, reference: 'X' })).json.code).toBe('reference_format');
    expect((await ode('kasa', (await h.ok<OrderDTO>('mudur', 'GET', `/orders/${o3.id}`)), { methodId: tur.nakit.id })).status).toBe(200);
  });

  it('aynı M-Pesa kodu ikinci kez 409 (önceki kullanım cümlede, kasiyerin adı yok); kasiyerin aşması yetkili onayı ister, yanlış PIN yazmaz, yetkili PIN yazar ve denetimde', async () => {
    const o = await satis();
    const once = await odemeSayisi();
    const r = await ode('kasa', o, { methodId: tur.mpesa.id, reference: 'SLK4H7Q2XY' });
    expect([r.status, r.json.code]).toEqual([409, 'reference_taken']);
    expect(r.json.error).toMatch(/^SLK4H7Q2XY kodu zaten kullanıldı: \d{2}:\d{2}, .+, #\d+ satış\. Kodu denetleyin/);
    expect(r.json.error).not.toContain('Kasa');
    expect(Object.keys(r.json.degerler ?? {}).sort()).toEqual(['kod', 'saat', 'tutar', 'yer']);
    // İngilizce ekran da yeri söyler (satış numarası; sunucunun Türkçe cümlesindekiyle aynı numara)
    const no = /#(\d+) satış/.exec(r.json.error!)![1];
    expect(cevir('en', 'hata.reference_taken', hataDegerleriniCoz('en', r.json.degerler))).toMatch(new RegExp(`^Code SLK4H7Q2XY was already used \\(\\d{2}:\\d{2}, .+, sale #${no}\\)\\. Check the code`));
    const asKasiyer = await ode('kasa', o, { methodId: tur.mpesa.id, reference: 'SLK4H7Q2XY', referenceOverride: true });
    expect([asKasiyer.status, asKasiyer.json.code]).toEqual([403, 'approval_required']);
    // PIN penceresinin konusu ödeme iptali değil, kodun yeniden kullanımı (yetki yine odeme.iade)
    expect([asKasiyer.json.permission, asKasiyer.json.konu]).toEqual(['odeme.iade', 'islemKodu.onayKonusu']);
    const yanlis = await ode('kasa', o, { methodId: tur.mpesa.id, reference: 'SLK4H7Q2XY', referenceOverride: true, approverPin: '0000' });
    expect(yanlis.status).not.toBe(200);
    const garsonPin = await ode('kasa', o, { methodId: tur.mpesa.id, reference: 'SLK4H7Q2XY', referenceOverride: true, approverPin: PINS.garson });
    expect(garsonPin.status).not.toBe(200);
    expect(await odemeSayisi()).toBe(once);
    expect(await denetim('payment.reference_reuse')).toHaveLength(0);
    const ok = await ode('kasa', o, { methodId: tur.mpesa.id, reference: 'SLK4H7Q2XY', referenceOverride: true, approverPin: PINS.mudur });
    expect(ok.status).toBe(200);
    expect(ok.json.payment.reference).toBe('SLK4H7Q2XY');
    const kayit = await denetim('payment.reference_reuse');
    expect(kayit).toHaveLength(1);
    const { db: d, schema, eq } = await db();
    const mudur = d.select().from(schema.users).where(eq(schema.users.name, 'Müdür')).get();
    expect(kayit[0]!.approverId).toBe(mudur?.id ?? kayit[0]!.approverId);
    expect(kayit[0]!.approverId).not.toBeNull();
    expect(kayit[0]!.data).toMatchObject({ reference: 'SLK4H7Q2XY', kind: 'mobil', paymentId: ok.json.payment.id, methodId: tur.mpesa.id });
    expect((kayit[0]!.data as { previousPaymentId: string }).previousPaymentId).toBeTruthy();
    // Yetkisi olan (müdür) doğrudan aşar: PIN sorulmaz, onaylayan kendisi
    const o2 = await satis();
    const m = await ode('mudur', o2, { methodId: tur.mpesa.id, reference: 'SLK4H7Q2XY', referenceOverride: true });
    expect(m.status).toBe(200);
    expect(((await denetim('payment.reference_reuse')).at(-1)!.data as { approvedBy: string }).approvedBy).toBeTruthy();
  });

  it('iptal edilen ödemenin kodu yeniden kullanılır; kalem iadesinde kalan kodu taşır', async () => {
    const o = await satis();
    const a = await ode('kasa', o, { methodId: tur.mpesa.id, reference: 'QWE1234567' });
    expect(a.status).toBe(200);
    expect((await h.call('kasa', 'POST', `/orders/${o.id}/payments/${a.json.payment.id}/refund`, { reason: 'Yanlış satış', approverPin: PINS.mudur })).status).toBe(200);
    expect((await odemeSatiri(a.json.payment.id)).reference).toBe('QWE1234567');
    const b = await satis();
    const ikinci = await ode('kasa', b, { methodId: tur.mpesa.id, reference: 'QWE1234567' });
    expect(ikinci.status).toBe(200);
    // Kalem iadesi: ödeme iptal edilir, kalan aynı türle ve aynı kodla yeniden yazılır (409 yok)
    const c = await satis(3);
    const odendi = await ode('kasa', c, { methodId: tur.kart.id, reference: 'ONAY-9001' });
    expect(odendi.status).toBe(200);
    const iade = await h.call<{ order: OrderDTO }>('mudur', 'POST', `/orders/${c.id}/refund-items`, { items: [{ itemId: c.items[0]!.id, qty: 1 }], reason: 'Hasarlı' });
    expect(iade.status).toBe(200);
    const son = await h.ok<OrderDTO>('mudur', 'GET', `/orders/${c.id}`);
    expect(son.payments.map((p) => [p.reference, !!p.refundedAt])).toEqual([
      ['ONAY-9001', true],
      ['ONAY-9001', false],
    ]);
  });

  it('kalem iadesinde geri ödemenin kodu: isteğe bağlı, biçimi denetlenir, denetim kaydında ve iade fişinde', async () => {
    const o = await satis(3);
    expect((await ode('kasa', o, { methodId: tur.mpesa.id, reference: 'IAD1234567' })).status).toBe(200);
    const govde = { items: [{ itemId: o.items[0]!.id, qty: 1 }], reason: 'Renk uymadı' };
    const uc = `/orders/${o.id}/refund-items`;
    // Biçim onaydan önce denetlenir: kasiyer PIN istemeden düzeltir, satış değişmez
    const bozuk = await h.call<PayRes>('kasa', 'POST', uc, { ...govde, references: [{ methodId: tur.mpesa.id, reference: 'KISA' }] });
    expect([bozuk.status, bozuk.json.code]).toEqual([400, 'reference_format']);
    expect((await h.ok<OrderDTO>('mudur', 'GET', `/orders/${o.id}`)).total).toBe(o.total);

    type Iade = { order: OrderDTO; refunded: number; fis: KalemIadeFisiDTO };
    const r = await h.call<Iade>('kasa', 'POST', uc, { ...govde, references: [{ methodId: tur.mpesa.id, reference: 'rev 1234567' }, { methodId: tur.nakit.id, reference: 'YOK-1' }], approverPin: PINS.mudur });
    expect(r.status).toBe(200);
    const { fis } = r.json;
    expect(fis.lines.map((l) => [l.qty, l.amount, l.restock])).toEqual([[1, r.json.refunded, true]]);
    expect(fis.payments).toEqual([{ methodId: tur.mpesa.id, name: tur.mpesa.name, amount: r.json.refunded, reference: 'REV1234567' }]);
    expect([fis.orderNo, fis.total, fis.reason, !!fis.userName, !!fis.approverName]).toEqual([o.no, r.json.refunded, 'Renk uymadı', true, true]);
    expect((await denetim('order.refund_items')).at(-1)!.data).toMatchObject({ references: [{ methodId: tur.mpesa.id, name: tur.mpesa.name, reference: 'REV1234567' }] });
    // Kod satışın ödemesine geçmez: kalan ödeme asıl koduyla durur
    expect((await h.ok<OrderDTO>('mudur', 'GET', `/orders/${o.id}`)).payments.filter((p) => !p.refundedAt).map((p) => p.reference)).toEqual(['IAD1234567']);

    // Fiş, iade belgesinin düzeninde; numarası ve asıl günü yok
    const { IadeFisi } = (await import(/* @vite-ignore */ '../src/lib/print' as string)) as { IadeFisi: FC<Record<string, unknown>> };
    const html = renderToStaticMarkup(createElement(IadeFisi, { boot: { profil: keProfili(), settings: { businessName: 'Örnek Ev' }, integrations: {} }, belge: fis }));
    for (const s of ['RETURN', 'Original receipt', `#${o.no}`, 'Reason: Renk uymadı', 'REV1234567', `Processed by: ${fis.userName}`, `Approved by: ${fis.approverName}`]) expect(html, s).toContain(s);
    expect(html).not.toMatch(/Return no\.| · Z /);

    // Kodsuz iade de olur: iptal sonradan onaylanabilir
    const kodsuz = await h.ok<Iade>('mudur', 'POST', uc, govde);
    expect(kodsuz.fis.payments[0]!.reference).toBeNull();
    expect((await denetim('order.refund_items')).at(-1)!.data).not.toHaveProperty('references');
  });

  it('kart kodu aynı gün 409, farklı cinste aynı kod serbest; ertesi gün kart kodu serbest, M-Pesa kodu değil', async () => {
    const o = await satis();
    expect((await ode('kasa', o, { methodId: tur.kart.id, reference: '7788' })).status).toBe(200);
    const o2 = await satis();
    expect((await ode('kasa', o2, { methodId: tur.kart.id, reference: '7788' })).json.code).toBe('reference_taken');
    // M-Pesa ile aynı kodu taşıyan kart onayı (10 karakter): başka cins, serbest
    expect((await ode('kasa', o2, { methodId: tur.kart.id, reference: 'SLK4H7Q2XY' })).status).toBe(200);
    await gunuKapat();
    await gunuGeriAt('2026-01-02');
    const yeniGun = await h.ok<{ id: string }>('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
    expect(yeniGun.id).not.toBe(gunId);
    const o3 = await satis();
    expect((await ode('kasa', o3, { methodId: tur.kart.id, reference: '7788' })).status).toBe(200);
    const o4 = await satis();
    expect((await ode('kasa', o4, { methodId: tur.mpesa.id, reference: 'QWE1234567' })).json.code).toBe('reference_taken');
  });

  it('yinelenen istek (requestId) ikinci kayıt ve tekillik hatası üretmez, ilk sonucu döner; kodu değişmişse 409 request_reused', async () => {
    const o = await satis();
    const govde = { methodId: tur.mpesa.id, reference: 'REQ0000001', requestId: 'islem-kodu-r1' };
    const a = await ode('kasa', o, govde);
    expect(a.status).toBe(200);
    const once = await odemeSayisi();
    const b = await h.call<PayRes>('kasa', 'POST', `/orders/${o.id}/payments`, { amount: a.json.payment ? (await odemeSatiri(a.json.payment.id)).amount : 0, ...govde });
    expect(b.status).toBe(200);
    expect(b.json.payment).toEqual(a.json.payment);
    expect(await odemeSayisi()).toBe(once);
    // Ödeme penceresinde kod düzeltildi, aynı kimlik: yeni deneme sayılır
    const o2 = await satis(2);
    const p1 = await ode('kasa', o2, { methodId: tur.mpesa.id, amount: 100, reference: 'REQ0000002', requestId: 'islem-kodu-r2' });
    expect(p1.status).toBe(200);
    const p2 = await ode('kasa', o2, { methodId: tur.mpesa.id, amount: 100, reference: 'REQ0000003', requestId: 'islem-kodu-r2' });
    expect([p2.status, p2.json.code]).toEqual([409, 'request_reused']);
  });

  it('ödemenin parçaları: kalem bazlı ödeme kodu taşır; tekillik bir adisyonun iki parçasında da geçerli', async () => {
    const o = await satis(2);
    const secim = [{ itemId: o.items[0]!.id, qty: 1 }];
    const { amountForItems, itemPayLines } = await import('@shared/order-calc');
    const { paraKesri } = await import('@shared/money');
    const tutar = amountForItems(o.totals, itemPayLines(o.items, o.payments), secim.map((s) => ({ lineId: s.itemId, qty: s.qty })), paraKesri());
    const a = await ode('kasa', o, { methodId: tur.mpesa.id, amount: tutar, items: secim, reference: 'PART000001' });
    expect(a.status).toBe(200);
    const b = await ode('kasa', a.json.order, { methodId: tur.mpesa.id, reference: 'PART000001' });
    expect(b.json.code).toBe('reference_taken');
    expect((await ode('kasa', a.json.order, { methodId: tur.mpesa.id, reference: 'PART000002' })).json.closed).toBe(true);
  });

  it('açık hesap tahsilatı M-Pesa ile kod ister ve tekilliğe girer', async () => {
    const { db: d, schema } = await db();
    const { ulid } = await import('../server/lib/ids');
    const id = ulid();
    d.insert(schema.customers).values({ id, name: 'Wanjiru', phone: '0712000000', balance: 50000, createdAt: Date.now() } as typeof schema.customers.$inferInsert).run();
    const kodsuz = await h.call<{ code: string }>('kasa', 'POST', '/cash/collect', { customerId: id, methodId: tur.mpesa.id, amount: 10000 });
    expect([kodsuz.status, kodsuz.json.code]).toEqual([400, 'reference_required']);
    expect((await h.call('kasa', 'POST', '/cash/collect', { customerId: id, methodId: tur.mpesa.id, amount: 10000, reference: 'COLL000001', requestId: 'islem-kodu-t1' })).status).toBe(200);
    // Aynı istek yeniden: ikinci kez yazılmaz
    expect((await h.call('kasa', 'POST', '/cash/collect', { customerId: id, methodId: tur.mpesa.id, amount: 10000, reference: 'COLL000001', requestId: 'islem-kodu-t1' })).status).toBe(200);
    const tekrar = await h.call<{ code: string }>('kasa', 'POST', '/cash/collect', { customerId: id, methodId: tur.mpesa.id, amount: 10000, reference: 'COLL000001' });
    expect([tekrar.status, tekrar.json.code]).toEqual([409, 'reference_taken']);
    const o = await satis();
    const r = await ode('kasa', o, { methodId: tur.mpesa.id, reference: 'COLL000001' });
    expect(r.json.error).toContain('açık hesap tahsilatı');
  });

  it('günün işlem listesi: kod, tür, cins, tutar, saat, kasiyer, satış numarası, iptal; kör kasaya yok; CSV', async () => {
    const gun = await h.ok<{ day: { id: string } }>('mudur', 'GET', '/cash/day');
    const kor = await h.call<{ code: string }>('kasa', 'GET', `/cash/days/${gun.day.id}/islem-kodlari`);
    expect([kor.status, kor.json.code]).toEqual([403, 'forbidden']);
    expect((await h.call('kasa', 'GET', `/cash/days/${gun.day.id}/islem-kodlari.csv`)).status).toBe(403);
    const liste = await h.ok<{ rows: IslemKoduSatiri[] }>('mudur', 'GET', `/cash/days/${gun.day.id}/islem-kodlari`);
    expect(liste.rows.length).toBeGreaterThan(5);
    const r = liste.rows.find((x) => x.reference === 'REQ0000001')!;
    expect(r).toMatchObject({ methodName: 'M-Pesa', kind: 'mobil', cashier: 'Kasa', refunded: false });
    expect(typeof r.orderNo).toBe('number');
    expect(liste.rows.find((x) => x.reference === 'COLL000001')).toMatchObject({ orderNo: null });
    // Nakit ödemeleri listede yok; kod tutan türün kodsuz ödemesi yok (Bank isteğe bağlı: bu günde Bank ödemesi yok)
    expect(liste.rows.every((x) => x.kind !== 'nakit')).toBe(true);
    // Sıra: saat
    expect(liste.rows.map((x) => x.at)).toEqual([...liste.rows.map((x) => x.at)].sort((a, b) => a - b));
    // Önceki gün: iptal işaretli ve kodsuz isteğe bağlı satır
    const eski = await h.ok<{ rows: IslemKoduSatiri[] }>('mudur', 'GET', `/cash/days/${gunId}/islem-kodlari`);
    expect(eski.rows.some((x) => x.reference === 'QWE1234567' && x.refunded)).toBe(true);
    expect(eski.rows.some((x) => x.kind === 'havale' && x.reference === null), JSON.stringify(eski.rows.map((x) => [x.kind, x.reference]))).toBe(true);
    // Kod kasada kalır: Asil yönetim paneline giden gün yükünde kod da alan da yok (KP-18 karar 11)
    const yuk = JSON.stringify(await h.ok('patron', 'GET', `/sync/lafmaliyet/gun/${gunId}`));
    expect(yuk).not.toContain('QWE1234567');
    expect(yuk).not.toContain('reference');
    const csv = await h.call<string>('mudur', 'GET', `/cash/days/${gun.day.id}/islem-kodlari.csv`);
    expect(csv.status).toBe(200);
    expect(csv.headers.get('content-disposition')).toMatch(/asilpos-transaction-codes-\d{4}-\d{2}-\d{2}\.csv/);
    const satirlar = csv.json.replace(/^﻿/, '').trim().split('\r\n');
    // Başlık şubenin dilinde (Kenya: İngilizce); sayı ve tarih şubenin biçiminde: virgül ayraç, noktalı ondalık, binlik
    // ayraçsız, KES'te kesir yok, tarih "2026-12-11 19:20" (İngilizce Excel sayıyı sayı olarak okur)
    expect(satirlar[0]).toBe('Code,Method,Type,Amount,Time,Cashier,Sale,Status');
    const mpesa = satirlar.find((s) => s.startsWith('REQ0000001,M-Pesa,Mobile money,'));
    expect(mpesa).toBeDefined();
    expect(mpesa).toMatch(/^REQ0000001,M-Pesa,Mobile money,\d+,\d{4}-\d{2}-\d{2} \d{2}:\d{2},/);
    expect(satirlar).toHaveLength(liste.rows.length + 1);
    // Türkçe ekrana Türkçe başlık
    const turkce = await h.call<string>('mudur', 'GET', `/cash/days/${gun.day.id}/islem-kodlari.csv?dil=tr`);
    const satirlarTr = turkce.json.replace(/^\uFEFF/, '').trim().split('\r\n');
    expect(satirlarTr[0]).toBe('Kod,Tür,Cins,Tutar,Saat,Kasiyer,Satış,Durum');
    // Cins ve "Tahsilat" da indirenin dilinde; kod, tür adı, tutar, tarih ve sıra aynı
    const ingilizce = (s: string) => s.replace(',Kart,', ',Card,').replace(',Mobil para,', ',Mobile money,').replace(',Tahsilat,', ',Account payment,');
    expect(satirlarTr.slice(1).map(ingilizce)).toEqual(satirlar.slice(1));
    expect(satirlarTr.join()).toContain(',Mobil para,');
  });

  // Değişkenle: sunucu tsconfig'i (jsx yok) .tsx'i çözmeye kalkmaz
  const PRINT = '../src/lib/print';
  it('fiş: kodlu ödemenin altında kısa satır (müşteri ve işyeri nüshası); kodsuz ödemede yok', async () => {
    const o = await satis();
    const r = await ode('kasa', o, { methodId: tur.mpesa.id, reference: 'FIS0000001' });
    const boot = await h.ok<BootstrapDTO>('kasa', 'GET', '/bootstrap');
    const p = (await import(/* @vite-ignore */ PRINT)) as Record<'BillReceipt' | 'StoreCopyReceipt', FC<Record<string, unknown>>>;
    const html = (c: FC<Record<string, unknown>>, props: Record<string, unknown>) => renderToStaticMarkup(createElement(c, props));
    // Kör kasiyerde kapanan satışın dökümü gizli: müşteri nüshası müdürün gördüğü dökümle
    const musteri = html(p.BillReceipt, { order: await h.ok<OrderDTO>('mudur', 'GET', `/orders/${o.id}`), boot, sizeLabel: (s: string) => s, copy: true });
    const isyeri = html(p.StoreCopyReceipt, { order: r.json.order, boot, payments: [r.json.payment], cashier: 'Kasa', at: 0 });
    for (const f of [musteri, isyeri]) expect(f).toContain('M-Pesa ref FIS0000001');
    const o2 = await satis();
    const n = await ode('kasa', o2, { methodId: tur.nakit.id });
    const nakitFis = html(p.BillReceipt, { order: await h.ok<OrderDTO>('mudur', 'GET', `/orders/${o2.id}`), boot, sizeLabel: (s: string) => s });
    expect(nakitFis).toContain('Nakit');
    expect(nakitFis).not.toContain(' ref ');
  });

  it('yarış: aynı kodla art arda gelen iki ödemeden yalnız biri yazılır (yazım tek işlemde)', async () => {
    const a = await satis();
    const b = await satis();
    const [ra, rb] = await Promise.all([ode('kasa', a, { methodId: tur.mpesa.id, reference: 'RACE000001' }), ode('kasa', b, { methodId: tur.mpesa.id, reference: 'RACE000001' })]);
    expect([ra.status, rb.status].sort()).toEqual([200, 409]);
    const { db: d, schema, eq } = await db();
    expect(d.select().from(schema.payments).where(eq(schema.payments.reference, 'RACE000001')).all()).toHaveLength(1);
  });

  it('cins ve kodun sorulduğu ödemeye donar: türün cinsi ya da ayarı sonradan değişse de tekillik ve günün listesi aynı', async () => {
    const visa = await h.ok<{ id: string }>('patron', 'POST', '/admin/payment-methods', { name: 'Visa', kind: 'kart', zField: 'card', reference: 'zorunlu' });
    const o = await satis();
    const v = await ode('kasa', o, { methodId: visa.id, reference: 'V-7788' });
    expect(v.status).toBe(200);
    expect(await donanCins(v.json.payment.id)).toBe('kart');
    const o2 = await satis();
    expect((await ode('kasa', o2, { methodId: tur.kart.id, reference: 'V-7788' })).json.code).toBe('reference_taken');
    // İsteğe bağlı türün kodsuz ödemesi de kodun sorulduğu ödemedir: listede kalır
    const o3 = await satis();
    const kodsuz = await ode('kasa', o3, { methodId: tur.banka.id });
    expect(kodsuz.status).toBe(200);
    // Kod sorulmuş, girilmemiş: ödemede boş metin (Türkiye'de ve kod sorulmayan türde null), cins donar
    expect((await odemeSatiri(kodsuz.json.payment.id)).reference).toBe('');
    expect('reference' in kodsuz.json.payment).toBe(false);
    expect(await donanCins(kodsuz.json.payment.id)).toBe('havale');
    const gun = (await h.ok<{ day: { id: string } }>('mudur', 'GET', '/cash/day')).day.id;
    const liste = async () => (await h.ok<{ rows: IslemKoduSatiri[] }>('mudur', 'GET', `/cash/days/${gun}/islem-kodlari`)).rows.map((r) => [r.paymentId, r.methodName, r.kind, r.reference]);
    const once = await liste();
    expect(once).toContainEqual([v.json.payment.id, 'Visa', 'kart', 'V-7788']);
    expect(once).toContainEqual([kodsuz.json.payment.id, 'Bank', 'havale', null]);

    // Visa havaleye çevrilir: geçmiş ödemesi kart cinsinde kalır, kod Card'da yine 409 (onaysız ikinci kullanım yok)
    await h.ok('patron', 'PATCH', `/admin/payment-methods/${visa.id}`, { kind: 'havale', zField: 'other' });
    const tekrar = await ode('kasa', o2, { methodId: tur.kart.id, reference: 'V-7788' });
    expect([tekrar.status, tekrar.json.code]).toEqual([409, 'reference_taken']);
    // Kod soran türün cinsi değişikliği denetim kaydında (tekilliğin alanını değiştirir)
    const cinsKaydi = (await denetim('method.reference')).filter((a) => a.entityId === visa.id && a.data?.kindTo === 'havale');
    expect(cinsKaydi.map((a) => [a.severity, a.data?.kindFrom])).toEqual([['uyari', 'kart']]);
    // Ayarlar "Sorulmaz"a çekilir: kapanmamış günün listesi de değişmez
    await h.ok('patron', 'PATCH', `/admin/payment-methods/${tur.banka.id}`, { reference: null });
    await h.ok('patron', 'PATCH', `/admin/payment-methods/${tur.kart.id}`, { reference: null });
    expect(await liste()).toEqual(once);
    // Kod sorulmadan alınan ödeme listeye girmez ve cins taşımaz
    const o4 = await satis();
    const sorulmadan = await ode('kasa', o4, { methodId: tur.kart.id, reference: 'V-7788' });
    expect(sorulmadan.status).toBe(200);
    expect((await odemeSatiri(sorulmadan.json.payment.id)).reference).toBeNull();
    expect(await donanCins(sorulmadan.json.payment.id)).toBeNull();
    expect(await liste()).toEqual(once);

    // Geri alınır: Visa yeniden kart, ayarlar eski hâlinde; kod hâlâ tek kullanımlı
    await h.ok('patron', 'PATCH', `/admin/payment-methods/${visa.id}`, { kind: 'kart', zField: 'card' });
    await h.ok('patron', 'PATCH', `/admin/payment-methods/${tur.banka.id}`, { reference: 'istege' });
    await h.ok('patron', 'PATCH', `/admin/payment-methods/${tur.kart.id}`, { reference: 'zorunlu' });
    expect((await ode('kasa', o2, { methodId: tur.kart.id, reference: 'V-7788' })).json.code).toBe('reference_taken');
    const { db: d, schema } = await db();
    const { and, eq, isNull } = await import('drizzle-orm');
    const kartta = d
      .select({ id: schema.payments.id })
      .from(schema.payments)
      .innerJoin(schema.paymentReferenceKinds, eq(schema.paymentReferenceKinds.paymentId, schema.payments.id))
      .where(and(eq(schema.payments.reference, 'V-7788'), eq(schema.paymentReferenceKinds.kind, 'kart'), isNull(schema.payments.refundedAt)))
      .all();
    expect(kartta).toHaveLength(1);
    expect(await denetim('payment.reference_reuse')).toHaveLength(2);
    await h.ok('patron', 'PATCH', `/admin/payment-methods/${visa.id}`, { active: false });
  });

  it('AsilPOS Uzaktan özeti açık satışın ödemesindeki kodu ve türün ayarını taşır (Asil yönetim paneline gitmez)', async () => {
    const o = await satis(2);
    const r = await ode('kasa', o, { methodId: tur.mpesa.id, amount: 100, reference: 'UZAK000001' });
    expect(r.status).toBe(200);
    const { buildSnapshot } = await import('../server/sync/cloud');
    const snap = buildSnapshot();
    expect(snap.orders[o.id]!.payments.find((p) => p.id === r.json.payment.id)!.reference).toBe('UZAK000001');
    expect(snap.bootstrap.paymentMethods.find((m) => m.id === tur.mpesa.id)!.reference).toBe('zorunlu');
  });

  it('Kenya tohumu: M-Pesa ve Card zorunlu; Kenya dışı yurt dışı ve mağazada kod sorulmaz', async () => {
    const { onAyarOdemeTurleri } = await import('../server/sync/sitesiz-kurulum');
    expect(onAyarOdemeTurleri(keProfili()).map((m) => [m.name, m.reference ?? null])).toEqual([
      ['Cash', null],
      ['Card', 'zorunlu'],
      ['M-Pesa', 'zorunlu'],
      ['On account', null],
    ]);
    const trMagaza = profilOku({ ...KE, ulke: 'TR', paraBirimi: 'TRY', yerel: 'tr-TR', kesir: 2, dil: 'tr', vergi: undefined });
    if (trMagaza.durum !== 'gecerli') throw new Error('profil');
    expect(onAyarOdemeTurleri(trMagaza.profil).every((m) => m.reference == null)).toBe(true);
  });
});

describe('CSV biçimi (KP-18): Türkiye aynı kalır, şube biçimi ayrı', () => {
  it("varsayılan biçim Excel'in Türkçe ayarı; csvBicimi virgül ayraç ve noktalı ondalık", async () => {
    const { toCsv, money, csvBicimi, csvDateTime } = await import('@shared/report-csv');
    const at = Date.UTC(2026, 11, 11, 16, 20);
    expect(toCsv([['Ürün', 'a;b'], [money(123456), 3.5, csvDateTime(at)]])).toBe('﻿Ürün;"a;b"\r\n1.234,56;3,5;11.12.2026 19:20\r\n');
    const b = csvBicimi(0);
    expect(toCsv([['Code', 'a,b', 'a;b'], [money(123456), 3.5, b.tarih(at)]], b)).toBe('﻿Code,"a,b",a;b\r\n1235,3.5,2026-12-11 19:20\r\n');
    expect(toCsv([[money(100050)]], csvBicimi(2))).toBe('﻿1000.50\r\n');
    expect(toCsv([['=1+1']], b)).toBe("﻿'=1+1\r\n");
  });
});
