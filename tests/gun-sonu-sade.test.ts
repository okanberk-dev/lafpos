import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement, type FC } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type DilAnahtari, tr } from '@shared/dil';
import { tl } from '@shared/money';
import { businessDate } from '@shared/time';
import type { OrderDTO, ZSummary } from '@shared/types';
import { closeFlowBody, emptyCount, handoverFromKeep, keepFromHandover, splitError, suggestedKeep } from '../src/lib/cashCount';
import { type Harness, startApp } from './harness';

/**
 * Gün sonu üç adımda (sahibin onayladığı tasarım, 30 Kasım 2026): "Kasayı say → Devredecek nakit → Günü kapat". Teslim
 * sayılandan türetilir ve kapanışla aynı veritabanı işleminde yazılır (`POST /cash/day/close` `handover`): kapanış
 * reddedilirse teslim de yazılmaz. Büyük farkta neden istenir (`askReason`), kör kasiyere tutar söylenmez. Banknot
 * banknot sayım ayarı varsayılan kapalı: yalnız toplam, sunucu adet beklemez. Panele giden gövde değişmez (teslim var
 * olan `cashMoves` satırı, `counted_cash` kasada kalan)
 */
let h: Harness;
beforeAll(async () => {
  h = await startApp();
  const { updateSettings } = await import('../server/lib/settings');
  updateSettings({ demoMode: false });
  updateSettings({ okcProvider: 'kapali' });
});
afterAll(() => h.cleanup());

const root = join(__dirname, '..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const load = (p: string): Promise<any> => import(/* @vite-ignore */ join(root, p));

type Move = { kind: string; amount: number; description: string; recipientName?: string | null; recipientUserId?: string | null };
type CashDay = { day: { id: string; openingCash: number } | null; summary: ZSummary | null; movements: Move[]; opening?: { suggested?: number; check?: boolean } | null };
type Audit = { action: string; severity: string; message: string; amount: number | null; approverId?: string | null };
const cashDay = (who: string) => h.ok<CashDay>(who, 'GET', '/cash/day');
const audits = async (action: string) => (await h.ok<Audit[]>('patron', 'GET', '/admin/audit?limit=300')).filter((a) => a.action === action);
const dayRow = async (id: string) => {
  const { db, schema } = await import('../server/db/client');
  const { eq } = await import('drizzle-orm');
  return db.select().from(schema.businessDays).where(eq(schema.businessDays.id, id)).get()!;
};

/** Kör kasada hiçbir yoldan dolu gitmemesi gereken kasa rakamları (tests/gun-sonu-gider.test.ts'teki kalıp) */
const CASH_NUMBERS = new Set(['summary', 'lafmaliyet', 'expectedCash', 'netSales', 'cashSales', 'byZField', 'payments', 'cashDiff', 'grossSales', 'expected', 'diff', 'shiftDiff']);
function cashNumbersIn(v: unknown, out: string[] = []): string[] {
  if (Array.isArray(v)) for (const x of v) cashNumbersIn(x, out);
  else if (v && typeof v === 'object') {
    for (const [k, x] of Object.entries(v)) {
      if (CASH_NUMBERS.has(k) && x != null) out.push(k);
      else cashNumbersIn(x, out);
    }
  }
  return out;
}

async function cashSale(qty = 2): Promise<number> {
  const cash = h.boot.paymentMethods.find((m) => m.name === 'Nakit')!;
  let o = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah' });
  o = await h.ok<OrderDTO>('kasa', 'POST', `/orders/${o.id}/items`, { items: [{ productId: h.boot.products.find((p) => p.name === 'Latte')!.id, size: 'M', qty }] });
  await h.ok('kasa', 'POST', `/orders/${o.id}/payments`, { methodId: cash.id, amount: o.total, given: o.total });
  return o.total;
}

/** Açık günü kapatır, bugünün günlerini geçmişe alır (bir tarihe tek Z), yeni gün açar */
async function nextDay(opening: number): Promise<string> {
  const { db, schema } = await import('../server/db/client');
  const { eq } = await import('drizzle-orm');
  if ((await cashDay('mudur')).day) await h.ok('mudur', 'POST', '/cash/day/close', { countedCash: null });
  const ymd = (n: number) => new Date(Date.now() + 3 * 3600_000 - 5 * 3600_000 - n * 86_400_000).toISOString().slice(0, 10);
  db.update(schema.businessDays).set({ date: ymd(back--) }).where(eq(schema.businessDays.date, businessDate(Date.now()))).run();
  return (await h.ok<{ id: string }>('mudur', 'POST', '/cash/day/open', { openingCash: opening, reason: 'Test' })).id;
}
/** Geçmişe alınan günlerin tarihi: her biri bir öncekinden yeni (son gün en yakın tarih), hepsi bugünden önce */
let back = 40;

const patronId = () => h.boot.users.find((u) => u.role === 'patron')!.id;

describe('Gün sonu teslimi kapanışla aynı işlemde', () => {
  it('kör kasiyer: toplam sayılır, kalan seçilir; teslim kalan dışı, kime yazılır; fark eski beklenene göre, yarının açılışı kalan', async () => {
    const opening = 2000;
    const dayId = await nextDay(opening);
    const sale = await cashSale();
    const expectedBefore = (await cashDay('mudur')).summary!.expectedCash;
    expect(expectedBefore).toBe(opening + sale);
    // Çekmecede ₺10 eksik (alarm eşiğinin altında): bütün nakit sayıldı, ₺20 kalacak, gerisi patrona
    const total = expectedBefore - 1000;
    const keep = 2000;
    const body = closeFlowBody({ total, keep, count: emptyCount(), banknotes: false, recipient: { recipientUserId: patronId() }, note: '' });
    expect(body).toMatchObject({ countedCash: keep, handover: { amount: total - keep, recipientUserId: patronId() }, askReason: true });
    const closed = await h.ok<{ summary: unknown; lafmaliyet: unknown; blind: boolean }>('kasa', 'POST', '/cash/day/close', body);
    expect(closed).toMatchObject({ summary: null, lafmaliyet: null, blind: true });
    expect(cashNumbersIn(closed)).toEqual([]);

    const z = await h.ok<{ summary: ZSummary; movements: Move[] }>('mudur', 'GET', `/cash/days/${dayId}`);
    const teslim = z.movements.filter((m) => m.kind === 'teslim');
    expect(teslim).toHaveLength(1);
    expect(teslim[0]).toMatchObject({ amount: total - keep, description: 'Gün sonu teslimi', recipientName: 'Patron', recipientUserId: patronId() });
    expect(z.summary.handedOver).toBe(total - keep);
    expect(z.summary.countedCash).toBe(keep);
    // Fark = sayılan bütün nakit − teslimden önceki beklenen (teslim iki tarafı da düşürür)
    expect(z.summary.cashDiff).toBe(total - expectedBefore);
    expect(z.summary.expectedCash).toBe(expectedBefore - (total - keep));
    expect((await dayRow(dayId)).countedCash).toBe(keep);
    // Denetimde teslim ve gün sonu ayrı satırlar
    expect((await audits('cash.teslim'))[0]?.message).toContain('→ Patron');
    expect((await audits('day.close'))[0]?.message).toContain('gün sonu aldı');

    // Panel gövdesi aynı alanlar: teslim var olan satırla (alıcısıyla), sayılan kasada kalan; banknot alanı yok
    const p = await h.ok<{ z: { countedCash: number | null; handedOver: number }; cashMoves: { kind: string; amount: number; recipient?: string }[] }>('mudur', 'GET', `/sync/lafmaliyet/gun/${dayId}`);
    expect(p.z.countedCash).toBe(keep / 100);
    expect(p.z.handedOver).toBe((total - keep) / 100);
    expect(p.cashMoves.filter((m) => m.kind === 'teslim')).toEqual([expect.objectContaining({ amount: (total - keep) / 100, recipient: 'Patron' })]);
    expect(JSON.stringify(p)).not.toMatch(/banknot|"b:/i);

    // Kasa zinciri: yarının beklenen açılışı kasada kalan
    const tomorrow = await cashDay('mudur');
    expect(tomorrow.day).toBeNull();
    expect(tomorrow.opening?.suggested).toBe(keep);
  });

  it('açık adisyon varken kapanış 409; teslim yazılmaz, denetime teslim düşmez', async () => {
    const dayId = await nextDay(5000);
    await cashSale();
    const o = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah' });
    await h.ok('kasa', 'POST', `/orders/${o.id}/items`, { items: [{ productId: h.boot.products.find((p) => p.name === 'Latte')!.id, size: 'M', qty: 1 }] });
    const before = (await audits('cash.teslim')).length;
    const r = await h.call<{ code: string }>('kasa', 'POST', '/cash/day/close', { countedCash: 5000, handover: { amount: 3000, recipientName: 'Banka' }, askReason: true });
    expect([r.status, r.json.code]).toEqual([409, 'open_orders']);
    expect((await cashDay('mudur')).movements.filter((m) => m.kind === 'teslim')).toEqual([]);
    expect((await audits('cash.teslim')).length).toBe(before);
    expect((await dayRow(dayId)).closedAt).toBeNull();
    await h.ok('mudur', 'POST', `/orders/${o.id}/cancel`, { reason: 'Test' });
  });

  it('alıcısız teslim 400 recipient_required; gün açık kalır', async () => {
    const { day } = await cashDay('mudur');
    const r = await h.call<{ code: string }>('kasa', 'POST', '/cash/day/close', { countedCash: 5000, handover: { amount: 3000 }, askReason: true });
    expect([r.status, r.json.code]).toEqual([400, 'recipient_required']);
    expect((await dayRow(day!.id)).closedAt).toBeNull();
    expect((await cashDay('mudur')).movements.filter((m) => m.kind === 'teslim')).toEqual([]);
  });

  it('uzaktan gün sonu teslim taşırsa 400; gün açık kalır', async () => {
    const { internalActors, remoteActor } = await import('../server/lib/auth');
    const { createApp } = await import('../server/app');
    const app = createApp();
    const req = new Request('http://kasa.local/api/cash/day/close', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ countedCash: null, handover: { amount: 1000, recipientName: 'Banka' } }),
    });
    internalActors.set(req, remoteActor('sahip@ornek.test'));
    try {
      const res = await app.fetch(req);
      expect(res.status).toBe(400);
      expect(((await res.json()) as { code: string }).code).toBe('handover_not_allowed');
    } finally {
      internalActors.delete(req);
    }
    const { day } = await cashDay('mudur');
    expect(day).not.toBeNull();
    expect((await dayRow(day!.id)).closedAt).toBeNull();
  });

  it('kasa.hareket yetkisi olmayan kasiyerin teslimi yetkili PIN’iyle geçer; PIN yoksa 403, gün açık', async () => {
    const { updateSettings } = await import('../server/lib/settings');
    const { ROLE_DEFAULTS } = await import('@shared/permissions');
    updateSettings({ rolePermissions: { kasiyer: ROLE_DEFAULTS.kasiyer.filter((p) => p !== 'kasa.hareket') } });
    try {
      const { day } = await cashDay('mudur');
      const exp = (await cashDay('mudur')).summary!.expectedCash;
      const body = { countedCash: exp - 3000, handover: { amount: 3000, recipientName: 'Banka' }, askReason: true };
      const denied = await h.call<{ code: string }>('kasa', 'POST', '/cash/day/close', body);
      expect([denied.status, denied.json.code]).toEqual([403, 'approval_required']);
      expect((await dayRow(day!.id)).closedAt).toBeNull();
      await h.ok('kasa', 'POST', '/cash/day/close', { ...body, approverPin: '2468' });
      const row = await dayRow(day!.id);
      expect(row.closedAt).not.toBeNull();
      expect(row.countedCash).toBe(exp - 3000);
      const a = (await audits('cash.teslim'))[0]!;
      expect(a.approverId).toBe(h.boot.users.find((u) => u.role === 'mudur')!.id);
      expect(a.message).toContain('→ Banka');
    } finally {
      updateSettings({ rolePermissions: {} });
    }
  });
});

describe('Büyük farkta neden (askReason)', () => {
  it('kör kasiyer: 422 close_reason_required, iletide tutar yok; gün açık, teslim yazılmaz, deneme denetimde; notla kapanır', async () => {
    const dayId = await nextDay(10000);
    await cashSale();
    const exp = (await cashDay('mudur')).summary!.expectedCash;
    // ₺150 eksik (eşik ₺100)
    const body = { countedCash: exp - 15000 - 5000, handover: { amount: 5000, recipientName: 'Banka' }, askReason: true, note: '' };
    const attempts = (await audits('day.close_attempt')).length;
    const r = await h.call<{ code: string; error?: string; message?: string; expected?: number; diff?: number }>('kasa', 'POST', '/cash/day/close', body);
    expect([r.status, r.json.code]).toEqual([422, 'close_reason_required']);
    expect(JSON.stringify(r.json)).not.toMatch(/₺|\d+,\d{2}/);
    expect(r.json).not.toHaveProperty('expected');
    expect(r.json).not.toHaveProperty('diff');
    expect((await dayRow(dayId)).closedAt).toBeNull();
    expect((await cashDay('mudur')).movements.filter((m) => m.kind === 'teslim')).toEqual([]);
    const tried = await audits('day.close_attempt');
    expect(tried.length).toBe(attempts + 1);
    expect(tried[0]).toMatchObject({ severity: 'uyari' });
    // Nedenle kapanır; teslim de o zaman yazılır
    await h.ok('kasa', 'POST', '/cash/day/close', { ...body, note: 'Bozuk para müşteriye verildi' });
    const row = await dayRow(dayId);
    expect(row.closedAt).not.toBeNull();
    expect(row.note).toBe('Bozuk para müşteriye verildi');
    expect(row.cashDiff).toBe(-15000);
  });

  it('rakam gören: iletide fark ve yön; askReason gönderilmezse eski davranış (notsuz kapanır)', async () => {
    const dayId = await nextDay(10000);
    const exp = (await cashDay('mudur')).summary!.expectedCash;
    const r = await h.call<{ code: string; error: string; expected: number; diff: number }>('mudur', 'POST', '/cash/day/close', { countedCash: exp + 20000, askReason: true });
    expect([r.status, r.json.code]).toEqual([422, 'close_reason_required']);
    expect(r.json.error ?? JSON.stringify(r.json)).toContain(`${tl(20000)} fazla`);
    expect(r.json).toMatchObject({ expected: exp, diff: 20000 });
    expect((await audits('day.close_attempt'))[0]).toMatchObject({ severity: 'info' });
    // Eski istemci (askReason yok): fark büyük olsa da kapanır
    await h.ok('mudur', 'POST', '/cash/day/close', { countedCash: exp + 20000 });
    expect((await dayRow(dayId)).cashDiff).toBe(20000);
  });

  it('eşiğin altındaki farkta ve sayımsız kapanışta neden istenmez', async () => {
    let dayId = await nextDay(10000);
    const exp = (await cashDay('mudur')).summary!.expectedCash;
    await h.ok('kasa', 'POST', '/cash/day/close', { countedCash: exp - 9999, askReason: true });
    expect((await dayRow(dayId)).closedAt).not.toBeNull();
    dayId = await nextDay(10000);
    await h.ok('kasa', 'POST', '/cash/day/close', { countedCash: null, askReason: true });
    expect((await dayRow(dayId)).countedCash).toBeNull();
  });

  it('fark alarmı 0 yapılmışsa tutan kasada neden istenmez; en az ₺1 farkta istenir (açılıştaki alt sınır)', async () => {
    const { getSettings, updateSettings } = await import('../server/lib/settings');
    const before = getSettings().alertCashDiffKurus;
    updateSettings({ alertCashDiffKurus: 0 });
    try {
      let dayId = await nextDay(10000);
      let exp = (await cashDay('mudur')).summary!.expectedCash;
      await h.ok('kasa', 'POST', '/cash/day/close', { countedCash: exp, askReason: true, note: '' });
      expect((await dayRow(dayId)).cashDiff).toBe(0);
      dayId = await nextDay(10000);
      exp = (await cashDay('mudur')).summary!.expectedCash;
      await h.ok('kasa', 'POST', '/cash/day/close', { countedCash: exp - 50, askReason: true });
      expect((await dayRow(dayId)).closedAt).not.toBeNull();
      dayId = await nextDay(10000);
      exp = (await cashDay('mudur')).summary!.expectedCash;
      const r = await h.call<{ code: string }>('kasa', 'POST', '/cash/day/close', { countedCash: exp - 100, askReason: true });
      expect([r.status, r.json.code]).toEqual([422, 'close_reason_required']);
      expect((await dayRow(dayId)).closedAt).toBeNull();
    } finally {
      updateSettings({ alertCashDiffKurus: before });
    }
  });
});

describe('Banknot banknot sayım ayarı', () => {
  it('varsayılan kapalı; kapalıyken adet beklenmez ve saklanmaz, toplamla çelişen döküm reddedilmez', async () => {
    expect(h.boot.settings.banknoteCount).toBe(false);
    const dayId = await nextDay(10000);
    const exp = (await cashDay('mudur')).summary!.expectedCash;
    // Eski sekmeden gelen, toplamı tutmayan döküm: ayar kapalıyken yok sayılır
    await h.ok('mudur', 'POST', '/cash/day/close', { countedCash: exp, cashCounts: { 'b:20000': 1, 'm:kart': 0 } });
    const row = await dayRow(dayId);
    expect(row.countedCash).toBe(exp);
    expect(Object.keys(row.cashCounts ?? {}).some((k) => k.startsWith('b:'))).toBe(false);
    const p = await h.ok<Record<string, unknown>>('mudur', 'GET', `/sync/lafmaliyet/gun/${dayId}`);
    expect(JSON.stringify(p)).not.toMatch(/banknot|"b:/i);
    // Kasa föyü ve vardiya devri de yalnız toplam
    await h.ok('mudur', 'POST', `/cash/days/${dayId}/count`, { countedCash: exp, banknotes: { '20000': 1 } });
    expect(Object.keys((await dayRow(dayId)).cashCounts ?? {}).some((k) => k.startsWith('b:'))).toBe(false);
    await nextDay(10000);
    const exp2 = (await cashDay('mudur')).summary!.expectedCash;
    const shift = await h.ok<{ banknotes: unknown }>('kasa', 'POST', '/cash/shift-counts', { countedCash: exp2, banknotes: { '20000': 7 } });
    expect(shift.banknotes).toBeNull();
  });

  it('açıkken eski davranış: döküm toplamı tutmalı (422), tutan döküm saklanır', async () => {
    await h.ok('patron', 'PUT', '/admin/settings', { banknoteCount: true });
    try {
      expect((await h.ok<{ settings: { banknoteCount: boolean } }>('kasa', 'GET', '/bootstrap')).settings.banknoteCount).toBe(true);
      const { day } = await cashDay('mudur');
      const exp = (await cashDay('mudur')).summary!.expectedCash;
      const bad = await h.call<{ code: string }>('mudur', 'POST', '/cash/day/close', { countedCash: exp, cashCounts: { 'b:20000': 1 } });
      expect(bad.status).toBe(422);
      expect((await dayRow(day!.id)).closedAt).toBeNull();
      const shiftBad = await h.call('kasa', 'POST', '/cash/shift-counts', { countedCash: 30000, banknotes: { '20000': 1 } });
      expect(shiftBad.status).toBe(422);
      await h.ok('mudur', 'POST', '/cash/day/close', { countedCash: 40000, cashCounts: { 'b:20000': 2 } });
      expect((await dayRow(day!.id)).cashCounts).toMatchObject({ 'b:20000': 2 });
    } finally {
      await h.ok('patron', 'PUT', '/admin/settings', { banknoteCount: false });
    }
  });
});

describe('Gün sonu akışı: saf hesap ve gövde', () => {
  /** Hatanın Türkçesi: anahtar sözlükten (M-K2), metin eskisinin aynısı */
  const hata = (...x: Parameters<typeof splitError>) => {
    const k = splitError(...x);
    return k && tr[k];
  };
  it('"Teslim edilen nakit" yazılınca "Kasada kalan" hesaplanır, tersi de; toplam hep sayılan', () => {
    expect(keepFromHandover(50000, 30000)).toBe(20000);
    expect(handoverFromKeep(50000, 20000)).toBe(30000);
    expect(keepFromHandover(50000, 0)).toBe(50000);
    expect(handoverFromKeep(50000, 50000)).toBe(0);
    // Sayılandan büyük yazılan: öteki 0, hata söylenir
    expect(keepFromHandover(50000, 60000)).toBe(0);
    expect(hata(50000, 60000, 0)).toBe('Kalacak tutar sayılandan fazla olamaz');
    expect(hata(50000, 0, 60000)).toBe('Teslim edilen nakit sayılandan fazla olamaz');
    expect(splitError(50000, 20000, 0)).toBeNull();
    // Eksi yazılan kalan ya da teslim: özet ile gövde ayrışmasın, adım geçilmez
    expect(hata(50000, -10000, 0)).toBe('Tutar eksi olamaz');
    expect(hata(50000, 0, -10000)).toBe('Tutar eksi olamaz');
    // Öneri sabahki açılış; açılış sayılandan büyükse sayılan
    expect(suggestedKeep(50000, 20000)).toBe(20000);
    expect(suggestedKeep(15000, 20000)).toBe(15000);
  });

  it('gövde: kalan countedCash, fark teslim; teslimde ve ayar kapalıyken banknot gitmez; sayımsızda teslim yok', () => {
    const count = { countedCash: 50000, banknotes: { '20000': 2, '10000': 1 }, methodCounts: { kart: 12000 }, touched: true };
    expect(closeFlowBody({ total: 50000, keep: 50000, count, banknotes: true, recipient: null, note: '' })).toEqual({
      countedCash: 50000,
      cashCounts: { 'b:20000': 2, 'b:10000': 1, 'm:kart': 12000 },
      note: null,
      askReason: true,
    });
    expect(closeFlowBody({ total: 50000, keep: 50000, count, banknotes: false, recipient: null, note: '' }).cashCounts).toEqual({ 'm:kart': 12000 });
    expect(closeFlowBody({ total: 50000, keep: 20000, count, banknotes: true, recipient: { recipientName: 'Banka' }, note: ' Not ' })).toEqual({
      countedCash: 20000,
      cashCounts: { 'm:kart': 12000 },
      note: 'Not',
      handover: { amount: 30000, recipientName: 'Banka' },
      askReason: true,
    });
    expect(closeFlowBody({ total: null, keep: 20000, count, banknotes: true, recipient: null, note: '' })).toEqual({ countedCash: null, cashCounts: { 'm:kart': 12000 }, note: null, askReason: true });
  });
});

describe('Gün sonu akışı: arayüz', () => {
  it('adımlar: Kasayı say, Devredecek nakit, Günü kapat; teslim ve kalan bağlı alanlar; sayımsız kapanış açık', () => {
    const flow = read('src/pages/cash/DayCloseFlow.tsx');
    // Metinler sözlükten (KS12): ekran anahtarı kullanır, Türkçesi eski metnin aynısı
    const metinler: [string, DilAnahtari, string][] = [
      ["label: 'gunSonu.adim.say'", 'gunSonu.adim.say', 'Kasayı say'],
      ["label: 'gunSonu.adim.devir'", 'gunSonu.adim.devir', 'Devredecek nakit'],
      ["label: 'gunSonu.adim.kapat'", 'gunSonu.adim.kapat', 'Günü kapat'],
      ["<Field label={t('gunSonu.teslim')}>", 'gunSonu.teslim', 'Teslim edilen nakit'],
      ["<Field label={t('gunSonu.kalan')}>", 'gunSonu.kalan', 'Kasada kalan (yarına devreden)'],
      ["{t('gunSonu.say.sonra')}", 'gunSonu.say.sonra', 'Şimdi sayamıyorum'],
      ["t('gunSonu.sayimsizKapat')", 'gunSonu.sayimsizKapat', 'Sayımsız kapat'],
      ["title={t('gunSonu.sayimsiz.baslik')}", 'gunSonu.sayimsiz.baslik', 'Sayım girilmeden kapanacak'],
      ["{t('gunSonu.sonuc.teslimFisi')}", 'gunSonu.sonuc.teslimFisi', 'Teslim fişini yazdır'],
      ["{t('gunSonu.sonuc.zFisi')}", 'gunSonu.sonuc.zFisi', 'Z fişini yazdır'],
    ];
    for (const [kod, k, s] of metinler) {
      expect(flow, kod).toContain(kod);
      expect(tr[k], k).toBe(s);
    }
    // Rehber işaretleri pencereden çıktı; sabit ₺50 eşiği yok (alarm eşiği sunucunun ayarı)
    expect(read('src/pages/cash/CashPage.tsx')).not.toMatch(/DayCloseGuide|Sayımı sonra gireceğim/);
    expect(read('src/pages/cash/CashCount.tsx')).not.toMatch(/5000/);
    // Tuzla (Beko): Z ve fotoğraf hatırlatması, ekranda panelin eski adı yok
    expect(flow).toContain("t('gunSonu.beko.z')");
    expect(flow).toContain("t('gunSonu.beko.panel')");
    expect(tr['gunSonu.beko.z']).toBe('Beko yazarkasadan gün sonu (Z) raporunu alın');
    expect(tr['gunSonu.beko.panel']).toContain('Asil yönetim paneli › Kasa raporu');
    expect(flow).not.toContain('ladmin ›');
    for (const k of Object.keys(tr).filter((a) => a.startsWith('gunSonu.'))) expect(tr[k as DilAnahtari], k).not.toContain('ladmin');
    // Kart yalnız sonuç ekranında ve fotoğraf kartı açıkken söylenir; kapanıştan önceki özette panelin yeri kalır
    expect(flow).toContain('<BekoNotice panel={ladminPush} kart={fotoKartiAcik(boot, r.day)} />');
    expect(flow).toContain('<BekoNotice panel={ladminPush} />');
    // Teslim fişi var olan yazdırma yoluyla (escpos.ts'e dokunmadan)
    expect(flow).toMatch(/printNow\(<TeslimReceipt /);
  });

  it('Beko Z hatırlatması: fotoğraf kartı ekrandaysa karttan eklemeyi, değilse panelin yerini söyler', async () => {
    const { bekoNoticeTitle } = (await load('src/pages/cash/DayCloseFlow.tsx')) as { bekoNoticeTitle: (o: { panel: boolean; kart?: boolean }) => string };
    const z = 'Beko yazarkasadan gün sonu (Z) raporunu alın';
    expect(bekoNoticeTitle({ panel: true, kart: true })).toBe(`${z} ve fotoğrafını aşağıdaki karttan ekleyin (ya da telefondan Asil yönetim panelinden)`);
    expect(bekoNoticeTitle({ panel: true, kart: false })).toBe(`${z} ve fotoğrafını Asil yönetim paneli › Kasa raporu’na yükleyin`);
    expect(bekoNoticeTitle({ panel: true })).toBe(`${z} ve fotoğrafını Asil yönetim paneli › Kasa raporu’na yükleyin`);
    expect(bekoNoticeTitle({ panel: false })).toBe(z);
    // Basılı rehber de kartı anar (panelin rehber üreticisi düz metni okur: `t()` yok)
    const guide = read('src/pages/cash/DayCloseGuide.tsx');
    expect(guide).toContain('fotoğrafını gün kapanınca ekrana gelen karttan ekleyin (ya da telefondan Asil yönetim paneli › Kasa raporu’na yükleyin)');
    expect(guide).not.toMatch(/\bt\(/);
  });

  it('teslim fişi: Z, teslim eden, kime, tutar, kalan ve iki imza satırı', async () => {
    const { TeslimReceipt } = (await load('src/lib/print.tsx')) as { TeslimReceipt: FC<Record<string, unknown>> };
    const html = renderToStaticMarkup(createElement(TeslimReceipt, { boot: h.boot, date: '2026-11-30', zNo: 42, closedAt: Date.UTC(2026, 10, 30, 20, 41), by: 'Kasa', to: 'Patron', amount: 300000, keep: 20000 }));
    for (const s of ['TESLİM FİŞİ · Z 42', 'Teslim eden', 'Kasa', 'Kime', 'Patron', 'TESLİM EDİLEN NAKİT', '3.000,00', 'Kasada kalan (yarına devreden)', '200,00', 'Teslim eden (imza)', 'Teslim alan (imza)', 'mali değeri yoktur']) {
      expect(html, s).toContain(s);
    }
  });

  it('Marina (Pavo): kart satırı elle istenmez, bilgi satırı; yemek kartı satırı kalır; Tuzla (Token): Beko slibi adıyla', async () => {
    const { SlipCounts, PAVO_CARD_TEXT, BEKO_SLIP_TEXT } = (await load('src/pages/cash/CashCount.tsx')) as { SlipCounts: FC<Record<string, unknown>>; PAVO_CARD_TEXT: string; BEKO_SLIP_TEXT: string };
    const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query');
    // Pavo'da kart satırını gizleyen sunucunun kararıdır (`autoEod`, tests/pavo-gun-sonu-karar.test.ts): burada gün sonu gidecek
    const render = (provider: string) => {
      const qc = new QueryClient();
      qc.setQueryData(['bootstrap'], { ...h.boot, integrations: { ...h.boot.integrations, okc: { ...h.boot.integrations.okc, provider, ...(provider === 'pavo' ? { autoEod: true } : {}) } } });
      return renderToStaticMarkup(createElement(QueryClientProvider, { client: qc }, createElement(SlipCounts, { summary: null, value: emptyCount(), onChange: () => {}, autoEod: provider === 'pavo' ? true : null })));
    };
    const card = h.boot.paymentMethods.find((m) => m.zField === 'card')!;
    const pavo = render('pavo');
    expect(pavo).toContain(PAVO_CARD_TEXT);
    expect(pavo).not.toContain(`${card.name} slip tutarı`);
    const token = render('tokenkablo');
    expect(token).not.toContain(PAVO_CARD_TEXT);
    expect(token).toContain(`${card.name} slip tutarı`);
    // Tuzla (Token kablolu Beko): kart toplamı Beko'nun banka gün sonu slibinden, metinde Beko adı
    expect(BEKO_SLIP_TEXT).toContain('Beko');
    expect(token).toContain(BEKO_SLIP_TEXT);
    expect(render('tokenx')).toContain(BEKO_SLIP_TEXT);
    expect(pavo).not.toContain('Beko');
    expect(render('kapali')).not.toContain('Beko');
  });

  it('ayar kapalıyken Kasa föyü ve Vardiya devri sayacı yalnız toplam; açıkken "Adet adet" de', async () => {
    const { CashCount } = (await load('src/pages/cash/CashCount.tsx')) as { CashCount: FC<Record<string, unknown>> };
    const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query');
    const render = (banknoteCount: boolean) => {
      const qc = new QueryClient();
      qc.setQueryData(['bootstrap'], { ...h.boot, settings: { ...h.boot.settings, banknoteCount } });
      return renderToStaticMarkup(createElement(QueryClientProvider, { client: qc }, createElement(CashCount, { summary: null, value: emptyCount(), onChange: () => {}, cashOnly: true })));
    };
    const off = render(false);
    expect(off).not.toContain('Adet adet');
    expect(off).not.toContain('adedi');
    expect(off).toContain('Çekmecedeki nakit');
    const on = render(true);
    expect(on).toContain('Adet adet');
    expect(on).toContain('adedi');
  });

  it('sonuç: kör kasiyere sayılan, teslim ve devreden; ciro ve fark yok', async () => {
    const { DayCloseDone } = (await load('src/pages/cash/DayCloseSummary.tsx')) as { DayCloseDone: FC<Record<string, unknown>> };
    const html = renderToStaticMarkup(createElement(DayCloseDone, { summary: null, closedAt: Date.UTC(2026, 10, 30, 20, 41), lafmaliyet: true, counted: 50000, keep: 20000, handover: { amount: 30000, to: 'Patron' } }));
    for (const s of ['Sayılan', tl(50000), 'Teslim edilen nakit', tl(30000), 'Kime: Patron', 'Devreden', tl(20000), 'Sayımınız kaydedildi; fark yöneticinin ekranında']) expect(html, s).toContain(s);
    for (const s of ['Net ciro', 'Kasa farkı']) expect(html, s).not.toContain(s);
  });
});
