import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { tr } from '@shared/dil';
import { deviceRoute, type DeviceRouteInput, offDeviceLabel } from '@shared/odeme-fisi';
import type { OrderDTO, PaymentMethodDTO } from '@shared/types';
import { externalMealOperator, externalMealPlan, tahsilatYolu } from '@shared/yemek-karti';
import { slipRows } from '../src/lib/cashCount';
import { type Harness, startApp } from './harness';

/**
 * Yemek kartı tahsilatı cihaz dışında (telefondaki üye işyeri uygulaması; sahip, 29 Kas 2026): ödeme türü başına
 * "Tahsilat yolu", yemek kartında varsayılan cihaz dışı. Saf kararlar, var olan kurulumda güncelleme, Yönetim ›
 * Ödeme türleri (yetki, denetim), Pavo (sahte cihaz), Z ve lafmaliyet gün paketi, gün sonu satırları. Token kablolu akışı
 * sahte köprüyle `tests/token-kablo.test.ts`'te, Pavo `tests/yemek-karti-harici-pavo.test.ts`'te. Ayrıntı: docs/04-YAZARKASA.md §10.
 */

describe('tahsilat yolu (saf)', () => {
  it('yalnız yemek kartı cihaz dışı olabilir; kayıtta boşsa yemek kartında cihaz dışı, öteki türlerde hep cihaz', () => {
    expect(tahsilatYolu({ kind: 'yemek', collectVia: null })).toBe('harici');
    expect(tahsilatYolu({ kind: 'yemek' })).toBe('harici');
    expect(tahsilatYolu({ kind: 'yemek', collectVia: 'cihaz' })).toBe('cihaz');
    for (const kind of ['nakit', 'kart', 'havale', 'cari', 'online', 'diger']) {
      expect(tahsilatYolu({ kind, collectVia: null })).toBe('cihaz');
      expect(tahsilatYolu({ kind, collectVia: 'harici' })).toBe('cihaz');
    }
  });

  it('cihaz dışı kartın şirketi kanalından, yoksa adından; eşleme kullanılmaz', () => {
    expect(externalMealOperator({ channel: 'multinet', name: 'Multinet' })).toBe(1002);
    expect(externalMealOperator({ channel: null, name: 'Sodexo yemek' })).toBe(1004);
    expect(externalMealOperator({ channel: null, name: 'Ticket Restaurant' })).toBe(1001);
    expect(externalMealOperator({ channel: null, name: 'Yemek çeki' })).toBeNull();
  });

  it('yazarkasa yolu: Token kablolu yalnız uygulama cihazda yokken (tip 7 + operatör), eğitim cihazı gider; Pavo, Token bulut ve belirsizlikte gitmez', () => {
    const m = { channel: 'setcard', name: 'Setcard' };
    const plan = (provider: string, deviceApps: number[], tokenPreset = true, method: { channel: string | null; name: string } = m) => externalMealPlan({ provider, tokenPreset, method, deviceApps });
    expect(plan('tokenkablo', [67, 1002])).toEqual({ send: true, operatorId: 1003 });
    expect(plan('tokenkablo', [67, 1003])).toMatchObject({ send: false, why: 'uygulama_yuklu' });
    expect(plan('tokenkablo', [])).toMatchObject({ send: false, why: 'liste_yok' });
    expect(plan('tokenkablo', [67], false)).toMatchObject({ send: false, why: 'secili_degil' });
    expect(plan('tokenkablo', [67], true, { channel: null, name: 'Kurum kartı' })).toMatchObject({ send: false, why: 'karsilik_yok' });
    expect(plan('simulator', [])).toEqual({ send: true, operatorId: 1003 });
    for (const p of ['pavo', 'tokenx', 'kapali']) expect(plan(p, [67])).toMatchObject({ send: false, why: 'baglanti', reason: expect.stringContaining('AsilPOS’a yazılır') });
  });

  it('ödeme penceresi: cihaza gitmeyen cihaz dışı yemek kartı onaysız “AsilPOS’a yaz (fiş ayrıca)”; POS’tan alınan yemek kartı bugünkü gibi onaylı', () => {
    const base: DeviceRouteInput = { provider: 'pavo', mode: 'anlik', auto: true, canSend: true, methodKind: 'yemek', tip: 0, payMode: 'tutar', splitActive: false, amount: 1000, remaining: 1000, pickedCount: 0, amountPaidHere: false };
    const route = deviceRoute({ ...base, mealExternal: true, mealOnDevice: false });
    expect(route).toMatchObject({ on: true, send: false, reason: expect.stringContaining('telefondan alınıyor') });
    expect(offDeviceLabel(route, { kind: 'yemek', name: 'Multinet', collectVia: 'harici' }, 1000)).toEqual({ label: '₺10,00 Multinet: AsilPOS’a yaz (fiş ayrıca)', confirm: false });
    expect(offDeviceLabel(route, { kind: 'yemek', name: 'Multinet', collectVia: 'cihaz' }, 1000)).toMatchObject({ confirm: true });
    // Bahşişli cihaz dışı yemek kartı cihaza gitmediği için ödemeyi engellemez
    expect(deviceRoute({ ...base, tip: 500, mealExternal: true, mealOnDevice: false })).not.toHaveProperty('block');
    // Yazarkasa kapalıyken bugünkü gibi
    expect(deviceRoute({ ...base, provider: 'kapali', mealExternal: true })).toEqual({ on: false, send: false, reason: null });
  });

  it('yazarkasa takılıp çıkınca kasa ekranı açılış verisini yeniler (cihaz dışı yemek kartının kararı cihazın uygulama listesine bağlı)', () => {
    expect(readFileSync(join(process.cwd(), 'src/lib/live.ts'), 'utf8')).toMatch(/e\.topic === 'okc' && e\.kind === 'okc\.device'\) qc\.invalidateQueries\(\{ queryKey: \['bootstrap'\] \}\)/);
  });

  it('gün sonu: telefondan alınan yemek kartının satırı uygulamanın toplamını sorar, öteki satırlar slip', () => {
    const methods: PaymentMethodDTO[] = [
      { id: 'n', name: 'Nakit', kind: 'nakit', zField: 'cash', channel: null, color: '#000000', collectVia: 'cihaz' },
      { id: 'k', name: 'Kredi kartı', kind: 'kart', zField: 'card', channel: null, color: '#000000', collectVia: 'cihaz' },
      { id: 'm', name: 'Multinet', kind: 'yemek', zField: 'meal_card', channel: 'multinet', color: '#000000', collectVia: 'harici' },
      { id: 'p', name: 'Pluxee', kind: 'yemek', zField: 'meal_card', channel: 'pluxee', color: '#000000', collectVia: 'cihaz' },
    ];
    expect(slipRows(null, methods).map((r) => [r.methodId, !!r.phoneApp])).toEqual([
      ['k', false],
      ['m', true],
      ['p', false],
    ]);
    const src = readFileSync(join(process.cwd(), 'src/pages/cash/CashCount.tsx'), 'utf8');
    // Metinler sözlükten (KS12): ekran anahtarı kullanır, Türkçesi eski metnin aynısı
    expect(src).toContain("t('sayim.slip.telefonToplam')");
    expect(tr['sayim.slip.telefonToplam']).toBe('Telefondaki uygulamanın toplamı');
    expect(src).toMatch(/m\.phoneApp \? t\('sayim\.slip\.uygulama'\) : t\('sayim\.slip\.slip'\)/);
    expect([tr['sayim.slip.uygulama'], tr['sayim.slip.slip']]).toEqual(['Uygulama', 'Slip']);
  });

  it('gün sonu rehberinin yemek kartı adımı iki yolu da anlatır (basılı rehber aynı metinden)', async () => {
    // Bileşen dosyası (tsx) yol dizgisiyle yüklenir: sunucu testlerinin tsconfig'i JSX derlemez (gun-sonu-gider.test.ts gibi)
    const { DAY_CLOSE_STEPS } = (await import(/* @vite-ignore */ join(process.cwd(), 'src/pages/cash/DayCloseGuide.tsx'))) as { DAY_CLOSE_STEPS: { title: string; detail: string }[] };
    const step = DAY_CLOSE_STEPS.find((s) => s.title.includes('Yemek kart'))!;
    expect(step.detail).toMatch(/Telefondan alınanlarda/);
    expect(step.detail).toMatch(/uygulamadaki günün toplamını/);
    expect(step.detail).toMatch(/POS cihazından alınanlarda gün sonu slibindeki toplamı/);
  });
});

describe('var olan kurulumda güncelleme', () => {
  it('göç sütunu boş ekler: güncellemeden önceki yemek kartları cihaz dışı, kredi kartı cihaz olur', async () => {
    const dir = join(process.cwd(), 'drizzle');
    const files = readdirSync(dir)
      .filter((f) => /^\d{4}_.*\.sql$/.test(f))
      .sort();
    const last = files.findIndex((f) => f.startsWith('0027_'));
    expect(files[last]).toBe('0027_tahsilat_yolu.sql');
    const SQL = await initSqlJs();
    const db = new SQL.Database();
    const run = (f: string) => {
      for (const stmt of readFileSync(join(dir, f), 'utf8').split('--> statement-breakpoint')) if (stmt.trim()) db.run(stmt);
    };
    files.slice(0, last).forEach(run);
    db.run(`INSERT INTO payment_methods (id, name, kind, z_field, channel) VALUES ('m', 'Multinet', 'yemek', 'meal_card', 'multinet'), ('k', 'Kredi kartı', 'kart', 'card', NULL)`);
    run(files[last]!);
    const rows = db.exec('SELECT id, kind, collect_via FROM payment_methods ORDER BY id')[0]!.values as [string, string, string | null][];
    expect(rows).toEqual([
      ['k', 'kart', null],
      ['m', 'yemek', null],
    ]);
    expect(rows.map(([, kind, collectVia]) => tahsilatYolu({ kind, collectVia }))).toEqual(['cihaz', 'harici']);
    db.close();
  });
});

describe('Yönetim › Ödeme türleri ve gün paketi', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startApp();
  });
  afterAll(() => h.cleanup());
  type Row = { id: string; name: string; kind: string; collectVia: string };
  const list = () => h.ok<Row[]>('patron', 'GET', '/admin/payment-methods');
  const byName = async (name: string) => (await list()).find((m) => m.name === name)!;

  it('yeni kurulumda yemek kartları cihaz dışı, öteki türler cihaz; açılış verisi aynı yolu taşır', async () => {
    const rows = await list();
    for (const m of rows) expect(m.collectVia).toBe(m.kind === 'yemek' ? 'harici' : 'cihaz');
    const boot = await h.ok<{ paymentMethods: PaymentMethodDTO[] }>('kasa', 'GET', '/bootstrap');
    for (const m of boot.paymentMethods) expect(m.collectVia).toBe(m.kind === 'yemek' ? 'harici' : 'cihaz');
  });

  it('yolu yalnız ayar.yonet değiştirir (garson ve kasiyer değiştiremez); değişiklik denetim kaydına yazılır', async () => {
    const multinet = await byName('Multinet');
    for (const who of ['garson', 'kasa']) expect((await h.call(who, 'PATCH', `/admin/payment-methods/${multinet.id}`, { collectVia: 'cihaz' })).status).toBe(403);
    expect((await byName('Multinet')).collectVia).toBe('harici');
    await h.ok('patron', 'PATCH', `/admin/payment-methods/${multinet.id}`, { collectVia: 'cihaz' });
    expect((await byName('Multinet')).collectVia).toBe('cihaz');
    await h.ok('patron', 'PATCH', `/admin/payment-methods/${multinet.id}`, { collectVia: 'harici' });
    const { db, schema } = await import('../server/db/client');
    const rows = db
      .select()
      .from(schema.auditLog)
      .all()
      .filter((r) => r.action === 'method.collect_via');
    expect(rows.map((r) => r.message)).toEqual([
      'Patron Multinet tahsilat yolunu değiştirdi: Cihaz dışında (telefon uygulaması) → Yazarkasa POS cihazından',
      'Patron Multinet tahsilat yolunu değiştirdi: Yazarkasa POS cihazından → Cihaz dışında (telefon uygulaması)',
    ]);
    expect(rows.every((r) => r.severity === 'uyari' && r.entityId === multinet.id)).toBe(true);
    // Aynı yolu yeniden göndermek değişiklik değil: kayıt yok
    await h.ok('patron', 'PATCH', `/admin/payment-methods/${multinet.id}`, { collectVia: 'harici' });
    expect(db.select().from(schema.auditLog).all().filter((r) => r.action === 'method.collect_via')).toHaveLength(2);
  });

  it('kredi kartı ve nakit cihaz dışı yapılamaz; tür yemek kartından çıkınca yol silinir, yeni yemek kartı cihaz dışı başlar', async () => {
    const kart = await byName('Kredi kartı');
    const r = await h.call<{ code: string }>('patron', 'PATCH', `/admin/payment-methods/${kart.id}`, { collectVia: 'harici' });
    expect(r.status).toBe(400);
    expect(r.json.code).toBe('collect_via_kind');
    const { id } = await h.ok<{ id: string }>('patron', 'POST', '/admin/payment-methods', { name: 'Kurum kartı', kind: 'yemek', zField: 'meal_card' });
    expect((await byName('Kurum kartı')).collectVia).toBe('harici');
    await h.ok('patron', 'PATCH', `/admin/payment-methods/${id}`, { collectVia: 'cihaz' });
    await h.ok('patron', 'PATCH', `/admin/payment-methods/${id}`, { kind: 'diger', zField: 'other' });
    const { db, schema } = await import('../server/db/client');
    const { eq } = await import('drizzle-orm');
    expect(db.select().from(schema.paymentMethods).where(eq(schema.paymentMethods.id, id)).get()?.collectVia).toBeNull();
    expect((await byName('Kurum kartı')).collectVia).toBe('cihaz');
    // Kart türü kayıtta yolsuz kalır (POST'ta gönderilse de)
    const { id: kart2 } = await h.ok<{ id: string }>('patron', 'POST', '/admin/payment-methods', { name: 'Kart 2', kind: 'kart', zField: 'card', collectVia: 'harici' });
    expect(db.select().from(schema.paymentMethods).where(eq(schema.paymentMethods.id, kart2)).get()?.collectVia).toBeNull();
  });

  it('Z ve lafmaliyet gün paketi yoldan bağımsız: cihaz dışı yemek kartı ödemesi Z’nin yemek kartı alanında, yol değişince paket aynı kalır', async () => {
    await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
    const product = h.boot.products.find((p) => p.name === 'Türk Kahvesi')!;
    const multinet = await byName('Multinet');
    expect(multinet.collectVia).toBe('harici');
    let o = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah' });
    o = await h.ok<OrderDTO>('kasa', 'POST', `/orders/${o.id}/items`, { items: [{ productId: product.id, qty: 2 }] });
    await h.ok('kasa', 'POST', `/orders/${o.id}/payments`, { methodId: multinet.id, amount: o.total, tip: 0 });
    const closed = await h.ok<{ day: { id: string }; summary: { payments: { methodId: string; zField: string; amount: number }[] } }>('patron', 'POST', '/cash/day/close', { countedCash: 0 });
    expect(closed.summary.payments.find((p) => p.methodId === multinet.id)).toMatchObject({ zField: 'meal_card', amount: o.total });
    const { buildDayPayload } = await import('../server/sync/lafmaliyet');
    const before = JSON.parse(JSON.stringify(buildDayPayload(closed.day.id))) as { z: { mealCard: number } };
    expect(before.z.mealCard).toBe(o.total / 100);
    // Paket sözleşmesinde yeni alan yok: tahsilat yolu hiçbir yerde gitmez
    expect(JSON.stringify(before)).not.toMatch(/collectVia|collect_via|tahsilat|harici/i);
    await h.ok('patron', 'PATCH', `/admin/payment-methods/${multinet.id}`, { collectVia: 'cihaz' });
    expect(JSON.parse(JSON.stringify(buildDayPayload(closed.day.id)))).toEqual(before);
    await h.ok('patron', 'PATCH', `/admin/payment-methods/${multinet.id}`, { collectVia: 'harici' });
  });
});
