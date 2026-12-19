import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closingAtMs, isGunuSaatleri } from '@shared/time';
import { tr } from '@shared/dil';
import { type Harness, PINS, startApp } from './harness';

/**
 * KASA-24S (sahibin isteği, 2 Aralık 2026): kapanış saati ve otomatik gün sonu iş günü sırasıyla açılır listeden seçilir
 * (gece saatleri işaretli, kayıt biçimi aynı); yanlış yazılan açılış nakdi açık günde düzeltilir (`POST
 * /api/cash/day/opening`, server/services/days.ts `correctOpening`): yalnız açık gün, eşzamanlılık (dayId, from), açan kişi
 * sayımsız doğrudan, aksi yetkili PIN'i, ₺1,00 ve üstü farkta neden (kör kasiyere tutar sızmaz), vardiya sayımları kayar,
 * denetim kaydı eski → yeni, panele giden gövde yalnız ekleme (`z.openingCorrection`, yalnız düzeltilmiş günde).
 * Uzaktan'ın komutları: tests/kontrol-sozlesme.test.ts, tests/kontrol-kasa.test.ts, tests/kontrol-bulut.test.ts
 */

describe('iş günü sırasıyla saat listesi (shared/time.ts isGunuSaatleri)', () => {
  it('48 yarım saat: 05:30 … 23:30, 00:00 (gece) … 04:30 (gece), 05:00 (gece)', () => {
    const l = isGunuSaatleri();
    expect(l).toHaveLength(48);
    expect(l[0]).toEqual({ dakika: 330, deger: '05:30', gece: false, etiket: '05:30' });
    expect(l[36]).toMatchObject({ deger: '23:30', gece: false, etiket: '23:30' });
    expect(l[37]).toMatchObject({ deger: '00:00', gece: true, etiket: '00:00 (gece)' });
    expect(l.find((s) => s.deger === '01:00')).toMatchObject({ dakika: 60, etiket: '01:00 (gece)' });
    expect(l.at(-2)).toMatchObject({ deger: '04:30', etiket: '04:30 (gece)' });
    expect(l.at(-1)).toMatchObject({ deger: '05:00', gece: true, etiket: '05:00 (gece)' });
    // Sıra kapanış anının sırasıyla aynı (01:00 o gecenin kapanışı, 05:00 günün sonu)
    const anlar = l.map((s) => closingAtMs('2026-12-02', s.deger));
    expect([...anlar].sort((a, b) => a - b)).toEqual(anlar);
    expect(new Set(l.map((s) => s.deger)).size).toBe(48);
  });

  it('ızgarada olmayan kayıtlı değer kendi yerinde listede kalır; ızgaradaki tekrar etmez', () => {
    const l = isGunuSaatleri(23 * 60 + 45);
    expect(l).toHaveLength(49);
    const i = l.findIndex((s) => s.deger === '23:45');
    expect([l[i - 1]!.deger, l[i + 1]!.deger]).toEqual(['23:30', '00:00']);
    expect(isGunuSaatleri(5 * 60 + 15)[0]!.deger).toBe('05:15');
    expect(isGunuSaatleri(1 * 60 + 10).find((s) => s.deger === '01:10')?.etiket).toBe('01:10 (gece)');
    expect(isGunuSaatleri(60)).toHaveLength(48);
    expect(isGunuSaatleri(null)).toHaveLength(48);
    // Bozuk değer listeyi bozmaz
    expect(isGunuSaatleri(-5)).toHaveLength(48);
    expect(isGunuSaatleri(1440)).toHaveLength(48);
  });
});

let h: Harness;
beforeAll(async () => {
  h = await startApp();
  // Gerçek günler: kurulum modu ve eğitim yazarkasası kapalı
  const { updateSettings } = await import('../server/lib/settings');
  updateSettings({ demoMode: false });
  updateSettings({ okcProvider: 'kapali' });
});
afterAll(() => h?.cleanup());

type Audit = { action: string; severity: string; message: string; amount: number | null; data: Record<string, unknown> | null; userName: string | null; approverName: string | null };
const audits = async (action: string) => (await h.ok<Audit[]>('patron', 'GET', '/admin/audit?limit=300')).filter((a) => a.action === action);
async function mod() {
  const { db, schema } = await import('../server/db/client');
  const { eq } = await import('drizzle-orm');
  const dayRow = (id: string) => db.select().from(schema.businessDays).where(eq(schema.businessDays.id, id)).get()!;
  const counts = (id: string) => db.select().from(schema.shiftCounts).where(eq(schema.shiftCounts.dayId, id)).all();
  const setExpected = (id: string, expectedOpening: number | null) => db.update(schema.businessDays).set({ expectedOpening }).where(eq(schema.businessDays.id, id)).run();
  return { db, schema, eq, dayRow, counts, setExpected };
}
const fix = (who: string, body: Record<string, unknown>) => h.call<Record<string, unknown>>(who, 'POST', '/cash/day/opening', body);

describe('kapanış saati: kayıt biçimi aynı', () => {
  it('01:00 kaydedilir ("SS:DD"), otomatik gün sonu 01:00 sayı olarak (1); bootstrap aynı değeri verir', async () => {
    await h.ok('mudur', 'PUT', '/admin/settings', { closingTime: '01:00' });
    expect((await h.ok<{ closingTime: string | null }>('mudur', 'GET', '/admin/settings')).closingTime).toBe('01:00');
    await h.ok('patron', 'PUT', '/admin/settings', { autoDayEnd: false, autoDayEndHour: 1 });
    expect((await h.ok<{ autoDayEndHour: number }>('patron', 'GET', '/admin/settings')).autoDayEndHour).toBe(1);
    expect((await h.ok<{ settings: { closingTime: string | null } }>('kasa', 'GET', '/bootstrap')).settings.closingTime).toBe('01:00');
    await h.ok('mudur', 'PUT', '/admin/settings', { closingTime: null });
  });

  it('kasa ekranı liste kullanır (saat alanı değil); ipucu gece saatini söyler (kaynak)', async () => {
    const { readFileSync } = await import('node:fs');
    const src = readFileSync(new URL('../src/pages/admin/SettingsAdmin.tsx', import.meta.url), 'utf8');
    expect(src).not.toMatch(/type="time"/);
    expect(src).toMatch(/closingOptions\(s\.closingTime \?\? closingDraft\.current\)/);
    expect(src).toMatch(/autoHourOptions\(s\.autoDayEndHour\)/);
    // İpucu sözlükte (KS28): iki listenin ipucu gece saatini söyler; gece saatinin etiketi değerden kurulur (kayıt biçimi aynı)
    expect(tr['ayarlar.geceIpucu']).toBe('gece saatleri o gecenin kapanışıdır (01:00: günün kapanışı ertesi gece 01:00)');
    expect(src.match(/\{ gece: t\('ayarlar\.geceIpucu'\) \}/g)).toHaveLength(2);
    expect(src.match(/\{o\.gece \? t\('ayarlar\.gece', \{ saat: o\.deger \}\) : o\.deger\}/g)).toHaveLength(2);
    expect(tr['ayarlar.gece'].replace('{saat}', '01:00')).toBe(isGunuSaatleri().find((s) => s.deger === '01:00')!.etiket);
  });
});

describe('açılış nakdi düzeltmesi (POST /cash/day/opening)', () => {
  let dayId = '';
  let uncorrectedBody: Record<string, unknown> = {};

  it('açık gün yokken 409 day_closed', async () => {
    const r = await fix('kasa', { dayId: 'yok', from: 0, openingCash: 100 });
    expect([r.status, r.json.code]).toEqual([409, 'day_closed']);
  });

  it('düzeltilmemiş günde panel gövdesi openingCorrection taşımaz', async () => {
    const opened = await h.ok<{ id: string }>('kasa', 'POST', '/cash/day/open', { openingCash: 150000 });
    dayId = opened.id;
    uncorrectedBody = await h.ok<Record<string, unknown>>('patron', 'GET', `/sync/lafmaliyet/gun/${dayId}`);
    expect(uncorrectedBody.z).not.toHaveProperty('openingCorrection');
    expect(JSON.stringify(uncorrectedBody)).not.toMatch(/openingCorrection/);
  });

  it('eşzamanlılık: başka gün 409 day_changed, eski tutar tutmazsa 409 opening_changed; aynı tutar 400; yetkisiz 403; bozuk tutar 422', async () => {
    const changed = await fix('kasa', { dayId: '01ZZZZZZZZZZZZZZZZZZZZZZZZ', from: 150000, openingCash: 15000 });
    expect([changed.status, changed.json.code]).toEqual([409, 'day_changed']);
    const stale = await fix('kasa', { dayId, from: 140000, openingCash: 15000 });
    expect([stale.status, stale.json.code, stale.json.error]).toEqual([409, 'opening_changed', 'Açılış nakdi bu arada değişti; yeniden bakın']);
    expect((await fix('kasa', { dayId, from: 150000, openingCash: 150000 })).status).toBe(400);
    expect((await fix('garson', { dayId, from: 150000, openingCash: 15000 })).status).toBe(403);
    for (const openingCash of [-1, 1.5, '15000', 2_000_000_000]) expect((await fix('kasa', { dayId, from: 150000, openingCash })).status, String(openingCash)).toBe(422);
    const { dayRow } = await mod();
    expect(dayRow(dayId)).toMatchObject({ openingCash: 150000, openingEntered: null, openingCorrectedAt: null });
    expect(await audits('day.opening_correct')).toHaveLength(0);
  });

  it('günü açan kişi sayım yokken doğrudan düzeltir; ilk yazılan tutar ve an saklanır; denetim kaydı eski → yeni', async () => {
    const r = await fix('kasa', { dayId, from: 150000, openingCash: 15000 });
    expect(r.status).toBe(200);
    expect(r.json).toMatchObject({ id: dayId, openingCash: 15000 });
    const { dayRow } = await mod();
    const d = dayRow(dayId);
    expect(d).toMatchObject({ openingCash: 15000, openingEntered: 150000, openingDiff: null, openingReason: null });
    expect(d.openingCorrectedAt).toBeTypeOf('number');
    const [a] = await audits('day.opening_correct');
    expect(a).toMatchObject({ severity: 'alarm', amount: 15000, userName: 'Kasa', approverName: null });
    expect(a!.message).toBe('Kasa açılış nakdini düzeltti (Z ' + d.zNo + '): ₺1.500,00 → ₺150,00');
    expect(a!.data).toEqual({ dayId, from: 150000, to: 15000, expected: null, diff: null, reason: null, via: 'kasa', approver: null, shiftCountsAdjusted: 0 });
    // Kasa ekranı yeni tutarı görür
    expect((await h.ok<{ day: { openingCash: number } }>('kasa', 'GET', '/cash/day')).day.openingCash).toBe(15000);
  });

  it('başka bir kasiyer yetkili onayı ister; onayla geçer, onaylayan kayıtta', async () => {
    await h.ok('patron', 'POST', '/admin/users', { name: 'Can', role: 'kasiyer', pin: '583194' });
    await h.login('can', '583194');
    const r = await fix('can', { dayId, from: 15000, openingCash: 16000 });
    expect([r.status, r.json.code]).toEqual([403, 'approval_required']);
    const bad = await fix('can', { dayId, from: 15000, openingCash: 16000, approverPin: PINS.kasa });
    expect([bad.status, bad.json.code]).toEqual([403, 'approval_invalid']);
    const ok = await fix('can', { dayId, from: 15000, openingCash: 16000, approverPin: PINS.mudur });
    expect(ok.status).toBe(200);
    const a = (await audits('day.opening_correct')).find((x) => x.amount === 16000)!;
    expect(a).toMatchObject({ userName: 'Can', approverName: 'Müdür', severity: 'uyari' });
    expect(a.message).toMatch(/₺150,00 → ₺160,00 \(onaylayan Müdür\)$/);
    // İlk yazılan tutar ilk düzeltmedeki gibi kalır
    const { dayRow } = await mod();
    expect(dayRow(dayId).openingEntered).toBe(150000);
  });

  it('neden kuralı: ₺1,00 ve üstü farkta zorunlu, kör kasiyer tutar görmez, deneme denetimde; altında nedensiz', async () => {
    const { setExpected, dayRow } = await mod();
    setExpected(dayId, 15000);
    const blind = await fix('kasa', { dayId, from: 16000, openingCash: 20000 });
    expect([blind.status, blind.json.code, blind.json.error]).toEqual([422, 'opening_reason_required', 'Sayımınız beklenenden farklı; nedenini yazın']);
    expect(JSON.stringify(blind.json)).not.toMatch(/15000|150,00|5000|50,00|expected|diff/);
    const tried = await audits('day.opening_correct_attempt');
    expect(tried).toHaveLength(1);
    expect(tried[0]).toMatchObject({ severity: 'uyari', amount: 20000 });
    expect(tried[0]!.data).toMatchObject({ openingCash: 20000, expected: 15000, diff: 5000, blind: true });
    // Rakam gören beklenen ve farkı görür
    const seen = await fix('mudur', { dayId, from: 16000, openingCash: 20000 });
    expect(seen.json).toMatchObject({ code: 'opening_reason_required', expected: 15000, diff: 5000 });
    expect(String(seen.json.error)).toMatch(/₺50,00 fazla.*₺150,00/);
    expect(dayRow(dayId).openingCash).toBe(16000);
    // Nedenle: fark ve neden yeniden yazılır (açan kişi, sayım yok: doğrudan)
    expect((await fix('kasa', { dayId, from: 16000, openingCash: 20000, reason: '  Bozuk para eklendi ' })).status).toBe(200);
    expect(dayRow(dayId)).toMatchObject({ openingCash: 20000, openingDiff: 5000, openingReason: 'Bozuk para eklendi' });
    // ₺1,00 altı fark nedensiz: neden silinir, fark saklanır
    expect((await fix('kasa', { dayId, from: 20000, openingCash: 15050 })).status).toBe(200);
    expect(dayRow(dayId)).toMatchObject({ openingCash: 15050, openingDiff: 50, openingReason: null, openingEntered: 150000 });
    // Açık günün yanıtı rakam görene beklenen açılışı verir, kör kasaya vermez
    expect((await h.ok<Record<string, unknown>>('mudur', 'GET', '/cash/day')).openingExpected).toBe(15000);
    expect(await h.ok<Record<string, unknown>>('kasa', 'GET', '/cash/day')).not.toHaveProperty('openingExpected');
  });

  it('vardiya sayımından sonra açan kişi de onay ister; sayımların beklenen ve farkı Δ kadar kayar, sayılan aynı', async () => {
    const { counts } = await mod();
    await h.ok('kasa', 'POST', '/cash/shift-counts', { countedCash: 15050 });
    const [before] = counts(dayId);
    expect(before).toMatchObject({ counted: 15050, expected: 15050, diff: 0 });
    const r = await fix('kasa', { dayId, from: 15050, openingCash: 15000 });
    expect([r.status, r.json.code]).toEqual([403, 'approval_required']);
    expect(String(r.json.error)).toMatch(/Vardiya sayımından sonra/);
    expect((await fix('kasa', { dayId, from: 15050, openingCash: 15000, approverPin: PINS.patron })).status).toBe(200);
    const [after] = counts(dayId);
    expect(after).toMatchObject({ counted: 15050, expected: 15000, diff: 50 });
    const a = (await audits('day.opening_correct')).find((x) => x.amount === 15000 && x.data?.from === 15050)!;
    expect(a).toMatchObject({ approverName: 'Patron' });
    expect(a.data).toMatchObject({ shiftCountsAdjusted: 1, via: 'kasa', approver: 'Patron', expected: 15000, diff: 0 });
    // Müdür ve patron kendi yetkileriyle geçer (PIN sorulmaz)
    expect((await fix('mudur', { dayId, from: 15000, openingCash: 15099 })).status).toBe(200);
    expect(counts(dayId)[0]).toMatchObject({ counted: 15050, expected: 15099, diff: -49 });
  });

  it('gün kapanınca Z ve panel gövdesi düzeltilmiş açılışla ve z.openingCorrection ile; kapanmış gün 409 day_closed', async () => {
    const { dayRow } = await mod();
    await h.ok('mudur', 'POST', '/cash/day/close', { countedCash: 15099 });
    const d = dayRow(dayId);
    expect(d.summary).toMatchObject({ openingCash: 15099, expectedCash: 15099 });
    const body = await h.ok<{ z: Record<string, unknown> }>('patron', 'GET', `/sync/lafmaliyet/gun/${dayId}`);
    expect(body.z).toMatchObject({ openingCash: 150.99, expectedOpening: 150, openingDiff: 0.99, openingCorrection: 'Açılış ₺1.500,00 yazılmıştı, ₺150,99 olarak düzeltildi' });
    // Gövdenin geri kalanı aynı anahtarlarla: yalnız ekleme
    const keys = (o: Record<string, unknown>) => Object.keys(o).sort();
    expect(keys(body.z).filter((k) => k !== 'openingCorrection')).toEqual(keys(uncorrectedBody.z as Record<string, unknown>));
    expect(keys(body as unknown as Record<string, unknown>)).toEqual(keys(uncorrectedBody));
    const r = await fix('patron', { dayId, from: 15099, openingCash: 15000 });
    expect([r.status, r.json.code]).toEqual([409, 'day_closed']);
    expect(String(r.json.error)).toMatch(/yeniden açıp düzeltin/);
  });

  it('yeni gün açılınca eski günün kimliğiyle gelen istek day_closed (kapanmış gün düzeltilmez)', async () => {
    const { db, schema, eq } = await mod();
    // Bir tarihe tek Z: kapanan günü geçmişe alıp yeni gün açılır
    db.update(schema.businessDays).set({ date: '2026-01-01' }).where(eq(schema.businessDays.id, dayId)).run();
    const next = await h.ok<{ id: string }>('kasa', 'POST', '/cash/day/open', { openingCash: 15099 });
    const r = await fix('kasa', { dayId, from: 15099, openingCash: 15000 });
    expect([r.status, r.json.code]).toEqual([409, 'day_closed']);
    expect((await fix('kasa', { dayId: next.id, from: 15099, openingCash: 15150 })).status).toBe(200);
    // İlk yazılan tutara geri dönülürse net düzeltme yok: panel gövdesinde z.openingCorrection da yok
    expect((await fix('kasa', { dayId: next.id, from: 15150, openingCash: 15099 })).status).toBe(200);
    await h.ok('mudur', 'POST', '/cash/day/close', { countedCash: 15099 });
    const body = await h.ok<{ z: Record<string, unknown> }>('patron', 'GET', `/sync/lafmaliyet/gun/${next.id}`);
    expect(body.z).toMatchObject({ openingCash: 150.99 });
    expect(body.z).not.toHaveProperty('openingCorrection');
  });

  it('openingCorrectionText: yalnız ilk yazılandan farklı açılışta metin', async () => {
    const { openingCorrectionText } = await import('../server/services/days');
    const at = Date.UTC(2026, 11, 2, 8);
    expect(openingCorrectionText({ openingEntered: 150000, openingCorrectedAt: at, openingCash: 15000 })).toBe('Açılış ₺1.500,00 yazılmıştı, ₺150,00 olarak düzeltildi');
    expect(openingCorrectionText({ openingEntered: 150000, openingCorrectedAt: at, openingCash: 150000 })).toBeNull();
    expect(openingCorrectionText({ openingEntered: null, openingCorrectedAt: null, openingCash: 150000 })).toBeNull();
  });
});
